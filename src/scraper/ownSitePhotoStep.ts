// THE LEAD'S OWN WEBSITE INTO ITS PHOTO SET (coordinator 2026-11-29, owner: „HORVÁT leaden nem találunk képet?”).
//
// WHY: an OUTDATED-site lead had its own pictures on its own site (measured on prod 11-29: 196 of 328 HR and 681 of
// 1917 HU outdated leads with ≥ 5 site images), yet its mock got none — the site assessment only COUNTED them
// (material.websiteImages, rightly left out of the own-photo count on 11-27: the generator never received them), and
// the one reader that turns a site into photos (attachPhotoLinks → readOwnSitePhotos, ADR-0337) ran only on an
// operator's link. The owner's view: their own pictures in a modern page is the point („nézd oda, összehoztunk egy
// sokkal modernebbet”).
//
// WHAT: the chain's timer reads the lead's STORED website once, through the very same reader — identity check
// (§F.17b), robots + per-host politeness, the photo filters (size / aspect / logo / ad / site-builder media), the
// shared-set hold — and the photos join l.portalProfiles with provenance "website" (the lodging's own picture, not a
// portal's). The material is recomputed there, so they COUNT as own photos (mockPhotoGate.LEAD_OWN_PHOTOS_SQL) and
// the generator receives them like a listing's (generateEngine reads portalProfiles; its curation drops the
// lettered, the person, the repeat). An offer of such a lead that gained photos is regenerated (chainSupply
// regenerateRowOrHold: same words, the photos now its own) — held or owner-approved (queued) alike (coordinator 12-05:
// a library-stock plan of an own-site lead is not shown nor sent; the regenerated plan goes back to the owner's page).
//
// NEVER BLOCKS: the main plan does not wait for this step (coordinator 11-29, „ne lassíts a termelésen”) — but the owner's
// page and the send wait for it (mockPhotoGate.OWN_SITE_PENDING_SQL), so the rows there are read first. A read with no
// photo is marked „saját oldalról 0 kép”, and the plan goes by today's hero and region rules.
// One attempt per lead (raw.ownSiteRead), $0 (no search, no Places).

import { sql } from "kysely";
import { db } from "../db/client.js";
import { CLOSED_NAME_SQL_PATTERN } from "./closedPlace.js";
import { attachPhotoLinks, readOwnSitePhotos, site2 } from "./attachPhotoLinks.js";
import { FOUND_SITE_RULE } from "./foundSiteProof.js";
import { hostOf } from "./sources/portals/registry.js";
import { buildMaterial } from "./enrichMaterial.js";
import { qualificationOf } from "./persist.js";
import { classifyWebsite } from "./qualify.js";
import { getRegion, loadRegions } from "./regions.js";
import type { QualifiedLead, Region } from "./types.js";
import { assessWebsite } from "./website.js";
import { EVIDENCE_OWN_URL_SQL, LEAD_MIN_OWN_PHOTOS_SQL, LEAD_OWN_PHOTOS_SQL } from "../outreach/mockPhotoGate.js";
import { APPROVAL_PENDING_NOTE, CHAIN_WAIT_NOTES, QA_WAIT_NOTE } from "../outreach/mockQaReview.js";
import { FREEMAIL } from "./contactLedger.js";
import { RESERVED_TEST_DOMAIN_SOURCE } from "./foreignMailbox.js";

/** The ownSiteRead note of a read that brought no photo (the plan then goes by today's hero and region rules). */
export const OWN_SITE_NO_PHOTO = "saját oldalról 0 kép";
/** Rows whose plan predates the own site's photos, regenerated per firing at most (each is two renders). */
export const OWN_SITE_STALE_PER_FIRING = 4;

/** Leads read per firing at most (each is one site, a few pages, polite per host). */
export const OWN_SITE_READS_PER_FIRING = 12;

export interface OwnSiteStepResult {
  readonly read: number;
  readonly gained: number;
  readonly photos: number;
  readonly regenerated: number;
  /** Rows whose plan was older than the read's photos, regenerated this firing. */
  readonly stale: number;
}

/** The leads whose own site is still to be read: outdated or modern site (coordinator 12-06: a modern site's photos too), e-mail, nothing sent, below the photo minimum. */
export async function ownSiteCandidates(limit: number): Promise<{ id: string; website: string; dispatchId: string | null; dispatchStatus: string | null }[]> {
  const r = await sql<{ id: string; website: string; dispatch_id: string | null; dispatch_status: string | null }>`
    select l.id, l.raw->>'website' as website, d.id as dispatch_id, d.status as dispatch_status
      from lead l
      left join outreach_dispatch d on d.lead_id = l.id
     where l.qualification in ('outdated', 'modern')
       and btrim(coalesce(l.raw->>'website', '')) <> ''
       and btrim(coalesce(l.raw->>'email', '')) <> ''
       and l.contact_block_at is null
       and l.lifecycle_status not in ('disqualified', 'terminated')
       and l.name !~* ${CLOSED_NAME_SQL_PATTERN}
       and l.raw->'ownSiteRead' is null
       and ${LEAD_OWN_PHOTOS_SQL} < ${LEAD_MIN_OWN_PHOTOS_SQL}
       and coalesce(d.status, '-') in ('-', 'held', 'queued')
       and not exists (select 1 from prospect p where p.lead_id = l.id
                        and (p.sent_at is not null or p.email_sent_at is not null or p.sms_sent_at is not null or p.mms_sent_at is not null))
     order by (d.status = 'queued' or d.note = ${APPROVAL_PENDING_NOTE}) desc nulls last, (d.id is not null) desc, l.created_at desc
     limit ${limit}`.execute(db);
  return r.rows.map((x) => ({ id: x.id, website: x.website, dispatchId: x.dispatch_id, dispatchStatus: x.dispatch_status }));
}

/**
 * The rows (on the owner's page or queued) whose plan was made before the own site's photos came — still the stock plan
 * (coordinator 12-05). One regeneration per read: raw.ownSiteRead.regenAt (a failed one is held with its reason).
 */
export async function ownSiteStaleRows(limit: number): Promise<{ dispatchId: string; leadId: string }[]> {
  const r = await sql<{ id: string; lead_id: string }>`
    select d.id, d.lead_id
      from outreach_dispatch d
      join lead l on l.id = d.lead_id
      join mock_artifact a on a.id = d.artifact_id
     where (d.status = 'queued' or (d.status = 'held' and d.note = ${APPROVAL_PENDING_NOTE}))
       and coalesce((l.raw->'ownSiteRead'->>'photos')::int, 0) > 0
       and l.raw->'ownSiteRead'->'regenAt' is null
       and a.generated_at < (l.raw->'ownSiteRead'->>'at')::timestamptz
     order by d.queued_at
     limit ${limit}`.execute(db);
  return r.rows.map((x) => ({ dispatchId: x.id, leadId: x.lead_id }));
}

async function markRegen(leadId: string): Promise<void> {
  await db
    .updateTable("lead as l")
    .set({ raw: sql`jsonb_set(l.raw, '{ownSiteRead,regenAt}', to_jsonb(${new Date().toISOString()}::text))` as never })
    .where("l.id", "=", leadId)
    .where(sql<boolean>`l.raw ? 'ownSiteRead'`)
    .execute();
}

/** Mark the lead's one attempt (what came of it), so the step never reads the same site twice. */
async function markRead(leadId: string, mark: { at: string; photos: number; note: string }): Promise<void> {
  await db
    .updateTable("lead as l")
    .set({ raw: sql`jsonb_set(coalesce(l.raw, '{}'::jsonb), '{ownSiteRead}', ${JSON.stringify(mark)}::jsonb)` as never })
    .where("l.id", "=", leadId)
    .execute();
}

/**
 * One firing: read the own sites of up to `limit` leads within `budgetMs`. A held offer whose lead gained photos is
 * regenerated by `regenerate` (chainSupply.regenerateRow — injected, so the scraper layer does not import the generator).
 */
/** The mark of a read that did not end in its time (ownSitePhotoStep): the lead is not read again. */
export const OWN_SITE_CUT_NOTE = "az olvasás nem ért véget időben";
/** One lead's read at most / at least (the step's budget left decides in between). */
const OWN_SITE_ITEM_MAX_MS = 120_000;
const OWN_SITE_ITEM_MIN_MS = 30_000;

export async function ownSitePhotoStep(
  budgetMs: number,
  regenerate: (dispatchId: string) => Promise<{ ok: boolean }>,
  limit = OWN_SITE_READS_PER_FIRING,
): Promise<OwnSiteStepResult> {
  const started = Date.now();
  let read = 0;
  let gained = 0;
  let photos = 0;
  let regenerated = 0;
  for (const c of await ownSiteCandidates(limit)) {
    if (Date.now() - started > budgetMs) break;
    read++;
    let note: string;
    let added = 0;
    // A READ CUT SHORT IS STILL A READ (12-29, measured on prod: one slow own site was read first in every firing, systemd killed
    // the firing before markRead, and the next firing started with the same site — 15 h, ~90 firings). The lead is marked before
    // the read (the read's own mark replaces it), and a read past its time is left behind: the step goes on with the next lead.
    await markRead(c.id, { at: new Date().toISOString(), photos: 0, note: `${OWN_SITE_NO_PHOTO} — ${OWN_SITE_CUT_NOTE}` });
    const itemMs = Math.min(OWN_SITE_ITEM_MAX_MS, Math.max(OWN_SITE_ITEM_MIN_MS, budgetMs - (Date.now() - started)));
    let timer: NodeJS.Timeout | undefined;
    try {
      const res = await Promise.race([
        attachPhotoLinks(c.id, c.website),
        new Promise<never>((_, rej) => {
          timer = setTimeout(() => rej(new Error(`${OWN_SITE_CUT_NOTE} (${Math.round(itemMs / 1000)} s)`)), itemMs);
        }),
      ]).finally(() => clearTimeout(timer));
      added = Math.max(0, res.after - res.before);
      note = res.links.map((l) => l.skipped ?? `${l.kind}: ${l.photos} kép`).join(" · ").slice(0, 300) || res.message.slice(0, 300);
    } catch (e) {
      note = `hiba: ${(e as Error).message.slice(0, 200)}`;
    }
    await markRead(c.id, { at: new Date().toISOString(), photos: added, note: added > 0 ? note : `${OWN_SITE_NO_PHOTO} — ${note}`.slice(0, 300) });
    if (added > 0) {
      gained++;
      photos += added;
      if (c.dispatchId && (c.dispatchStatus === "held" || c.dispatchStatus === "queued")) {
        await markRegen(c.id);
        const g = await regenerate(c.dispatchId).catch(() => ({ ok: false }));
        if (g.ok) regenerated++;
      }
    }
  }
  // a plan made before the read's photos (read earlier, regenerated never — the queued rows before 12-05)
  let stale = 0;
  for (const s of await ownSiteStaleRows(OWN_SITE_STALE_PER_FIRING)) {
    if (Date.now() - started > budgetMs) break;
    await markRegen(s.leadId);
    const g = await regenerate(s.dispatchId).catch(() => ({ ok: false }));
    if (g.ok) stale++;
  }
  return { read, gained, photos, regenerated, stale };
}

// ── THE SITE THE GATE FOUND (coordinator 11-29: „a VAN_HONLAP no_site leadek … továbbmennek-e?”) ──────────────────────
// The external own-site gate (honlapcheck) writes ownSiteCheck = VAN_HONLAP + the URL it found and stops there: the lead
// stays „no_site”, is never a main-plan candidate, and nobody asks whether that site is outdated (measured 11-29: HU
// 1031, HR 137 open such leads). But the found URL is often NOT the lodging's own site (a town's lodging list, the
// next business, a club page — 11-29 sample: orvenyes.hu/…/szallashelyek, celldomolk.hu, gammarus.es). So the URL
// becomes the lead's website ONLY when the own-site reader's identity check proves it (readOwnSitePhotos with no
// stored site: the brand in the domain + the town on the page, or the lead's phone on the page — §F.17b); then the
// site is assessed (outdated / modern, the scraper's own rule) and the lead re-qualified. Unproven → marked, left.
// Only leads without a row or with a held one (a cancelled offer stays cancelled). One attempt per lead (raw.foundSiteRead).
// THE ADDRESS'S DOMAIN TOO (coordinator 2026-12-05, Tenger-szem: recepcio@tenger-szem.hu on a „no site” lead, the gate said
// NINCS): a lead whose address is not a free mailbox has its domain read the same way (https://<domain>/, the same identity
// check — a provider's or another business's domain does not prove itself). The rows on the owner's page and in the queue
// are read first: those wait for it (mockPhotoGate.OWN_SITE_PENDING_SQL), queued ones included.

/** The old mark of a found site refused only because the lead's area id was unknown — such leads are read again. */
export const FOUND_REGION_RETRY_NOTE = "ismeretlen régió:";

export interface FoundSiteStepResult {
  readonly read: number;
  readonly proven: number;
  readonly outdated: number;
  readonly modern: number;
}

export async function foundSiteCandidates(limit: number): Promise<{ id: string; url: string }[]> {
  const r = await sql<{ id: string; url: string }>`
    select l.id,
           case when l.raw->'ownSiteCheck'->>'verdict' = 'VAN_HONLAP' and btrim(coalesce(l.raw->'ownSiteCheck'->>'url', '')) <> ''
                then l.raw->'ownSiteCheck'->>'url'
                when ${EVIDENCE_OWN_URL_SQL} is not null then ${EVIDENCE_OWN_URL_SQL}
                else 'https://' || split_part(lower(btrim(l.raw->>'email')), '@', 2) || '/' end as url
      from lead l
      left join outreach_dispatch d on d.lead_id = l.id
     where l.qualification = 'no_site'
       and ((l.raw->'ownSiteCheck'->>'verdict' = 'VAN_HONLAP' and btrim(coalesce(l.raw->'ownSiteCheck'->>'url', '')) <> '')
            or ${EVIDENCE_OWN_URL_SQL} is not null
            or (position('@' in coalesce(l.raw->>'email', '')) > 0 and lower(btrim(l.raw->>'email')) !~* ${FREEMAIL.source}
                and split_part(lower(btrim(l.raw->>'email')), '@', 2) !~* ${RESERVED_TEST_DOMAIN_SOURCE}))
       and btrim(coalesce(l.raw->>'email', '')) <> ''
       and l.contact_block_at is null
       and l.lifecycle_status not in ('disqualified', 'terminated')
       and l.name !~* ${CLOSED_NAME_SQL_PATTERN}
       -- unread, or read before the region fallback and refused only for the area id (FOUND_REGION_RETRY_NOTE)
       and (l.raw->'foundSiteRead' is null or l.raw->'foundSiteRead'->>'note' like ${`${FOUND_REGION_RETRY_NOTE}%`})
       and (coalesce(d.status, '-') in ('-', 'held', 'queued') or (d.status = 'cancelled' and d.note like ${`%${OWN_SITE_CANCEL_MARK}%`}))
       and not exists (select 1 from prospect p where p.lead_id = l.id
                        and (p.sent_at is not null or p.email_sent_at is not null or p.sms_sent_at is not null or p.mms_sent_at is not null))
     order by (d.status = 'queued' or d.note = ${APPROVAL_PENDING_NOTE}) desc nulls last, l.created_at desc
     limit ${limit}`.execute(db);
  return r.rows;
}

/**
 * THE OLD „HAS ITS OWN SITE” CANCELS GO BACK TO THE CHAIN (coordinator 2026-12-05): until 12-04 the own-site gate cancelled a
 * row („KIVÉVE: saját honlapja van (…)”) instead of only signalling — 17 such rows, a lead never told. Today's rule: the
 * site is read (foundSiteStep) and the lead re-qualified; then the row goes back to the chain (held, waiting for the
 * machine gate) and so to the owner's page for a new Mehet — an outdated lead like any other, a modern one ends up last in
 * the send order (autoDispatch SITE_RANK_SQL, ADR-0409). No row is approved here (only the owner's Mehet approves).
 * Released once the lead is no longer „no site” or its found site was read (proven or not); never a lead already mailed.
 */
export const OWN_SITE_CANCEL_MARK = "KIVÉVE: saját honlapja van (";

export async function releaseOwnSiteCancels(): Promise<number> {
  const u = await sql`
    update outreach_dispatch d set status = 'held', note = ${QA_WAIT_NOTE}
      from lead l
     where l.id = d.lead_id
       and d.status = 'cancelled'
       and d.note like ${`%${OWN_SITE_CANCEL_MARK}%`}
       and (l.qualification <> 'no_site' or l.raw->'foundSiteRead' is not null)
       and btrim(coalesce(l.raw->>'email', '')) <> ''
       and l.contact_block_at is null
       and l.lifecycle_status not in ('disqualified', 'terminated')
       and not exists (select 1 from prospect p where p.lead_id = l.id
                        and (p.sent_at is not null or p.email_sent_at is not null or p.sms_sent_at is not null or p.mms_sent_at is not null))`.execute(db);
  return Number(u.numAffectedRows ?? 0);
}

async function markFound(leadId: string, mark: Record<string, unknown>): Promise<void> {
  await db
    .updateTable("lead as l")
    .set({ raw: sql`jsonb_set(coalesce(l.raw, '{}'::jsonb), '{foundSiteRead}', ${JSON.stringify(mark)}::jsonb)` as never })
    .where("l.id", "=", leadId)
    .execute();
}

export async function foundSiteStep(budgetMs: number, limit = OWN_SITE_READS_PER_FIRING): Promise<FoundSiteStepResult> {
  const started = Date.now();
  let read = 0;
  let proven = 0;
  let outdated = 0;
  let modern = 0;
  const cands = await foundSiteCandidates(limit);
  if (cands.length) await loadRegions(true);
  for (const c of cands) {
    if (Date.now() - started > budgetMs) break;
    read++;
    const at = new Date().toISOString();
    const row = await db.selectFrom("lead").select(["raw"]).where("id", "=", c.id).executeTakeFirst();
    const raw = (typeof row?.raw === "string" ? JSON.parse(row.raw) : row?.raw) as QualifiedLead | undefined;
    if (!raw) continue;
    if (classifyWebsite(c.url) !== "has_own") {
      await markFound(c.id, { at, url: c.url, proven: false, note: "portál vagy fájl-link, nem saját honlap" });
      continue;
    }
    // The area only supplies the country fallback of the page's language (leadCountryConfig). A lead whose area id is no
    // registered area — a homepage request's lead carries its town there (12-07: Leander Vendégház, „Keszthely”) — is
    // read in its own country all the same; before this, such a lead was marked „ismeretlen régió” and never read again,
    // so its „no site” label and the found site contradicted each other for good.
    let region: Region;
    try {
      region = getRegion(raw.region);
    } catch {
      region = { id: String(raw.region ?? "lead"), label: String(raw.city ?? raw.region ?? ""), country: raw.country ?? undefined, bbox: [0, 0, 0, 0] };
    }
    // the identity check WITHOUT the found URL as the stored site (else it would vouch for itself)
    // found: only a hard identity proves it (foundSiteProof — lodging signal AND phone / street + number / full name)
    const probe = await readOwnSitePhotos(c.url, { ...raw, website: undefined, websiteStatus: "none" } as never, region, { found: true }).catch((e: Error) => ({ skipped: `hiba: ${e.message}` }));
    if (!("profile" in probe) || !probe.profile) {
      // BIZONYTALAN (a lodging page, not shown whose) is kept: the lead's letter must not claim „no site”, and it goes last
      const verdict = "foundVerdict" in probe ? probe.foundVerdict : undefined;
      await markFound(c.id, { at, url: c.url, proven: false, rule: FOUND_SITE_RULE, ...(verdict ? { verdict } : {}), note: String(probe.skipped ?? "nem igazolható").slice(0, 200) });
      continue;
    }
    proven++;
    const assessment = await assessWebsite(c.url);
    let after: QualifiedLead = { ...raw, website: c.url, websiteStatus: "has_own", assessment } as QualifiedLead;
    after = { ...after, material: buildMaterial(after, raw.material?.streetView ?? false) };
    const q = qualificationOf(after);
    if (q === "outdated") outdated++;
    else if (q === "modern") modern++;
    await db
      .updateTable("lead")
      .set({
        raw: sql`${JSON.stringify({
          ...after,
          // `before`: what the lead held, so a later rule that revokes the proof can put it back (rejudgeFoundSites)
          foundSiteRead: { at, url: c.url, proven: true, verdict: "VAN", rule: FOUND_SITE_RULE, qualification: q, before: { website: raw.website ?? null, websiteStatus: raw.websiteStatus ?? null, assessment: raw.assessment ?? null } },
        })}::jsonb` as never,
        qualification: q,
      })
      .where("id", "=", c.id)
      .execute();
  }
  return { read, proven, outdated, modern };
}

/**
 * STORED FOUND-SITE PROOFS JUDGED AGAIN (coordinator 2026-12-05, pannonianyp.hu): a proof of an older rule
 * (foundSiteRead.rule < FOUND_SITE_RULE) is read again with today's hard identity. Holds → the rule is stamped.
 * Fails → the lead gets back what it held before the proof (foundSiteRead.before; a proof older than that field
 * came from a no-site lead: no website, status „none”), the photos read from that site leave its profiles, the
 * qualification is computed again, and its waiting row (queued or in the chain) is regenerated by `regen` — the
 * plan may carry the wrong site's photos. A site that cannot be read today keeps its proof until the next round
 * (no revoke on a network failure). Page and queue rows first; budgeted.
 */
export const FOUND_REJUDGE_PER_FIRING = 12;

/** A re-judge that reached no verdict (an unreadable site) is tried again this much later, this many times at most. */
export const FOUND_REJUDGE_RETRY_HOURS = 6;
export const FOUND_REJUDGE_MAX_TRIES = 3;

export async function rejudgeFoundSites(
  budgetMs: number,
  regen?: (dispatchId: string) => Promise<unknown>,
  limit = FOUND_REJUDGE_PER_FIRING,
): Promise<{ read: number; kept: number; revoked: number; regenerated: number }> {
  const started = Date.now();
  const rows = await sql<{ id: string; url: string }>`
    select l.id, l.raw->'foundSiteRead'->>'url' as url
      from lead l
      left join lateral (select d.status, d.note from outreach_dispatch d where d.lead_id = l.id
                          order by (d.status = 'queued' or d.note = ${APPROVAL_PENDING_NOTE}) desc nulls last limit 1) d on true
     where (l.raw->'foundSiteRead'->>'proven')::boolean
       and coalesce((l.raw->'foundSiteRead'->>'rule')::int, 1) < ${FOUND_SITE_RULE}
       and coalesce((l.raw->'foundSiteRead'->>'rejudgeTries')::int, 0) < ${FOUND_REJUDGE_MAX_TRIES}
       and coalesce((l.raw->'foundSiteRead'->>'rejudgeAt')::timestamptz, '-infinity'::timestamptz) < now() - make_interval(hours => ${FOUND_REJUDGE_RETRY_HOURS})
     order by (d.status = 'queued' or d.note = ${APPROVAL_PENDING_NOTE}) desc nulls last, (d.status is not null) desc, l.created_at desc
     limit ${limit}`.execute(db);
  let read = 0;
  let kept = 0;
  let revoked = 0;
  let regenerated = 0;
  if (rows.rows.length) await loadRegions(true);
  for (const r of rows.rows) {
    if (Date.now() - started > budgetMs) break;
    read++;
    const row = await db.selectFrom("lead").select(["raw"]).where("id", "=", r.id).executeTakeFirst();
    const raw = (typeof row?.raw === "string" ? JSON.parse(row.raw) : row?.raw) as (QualifiedLead & { foundSiteRead?: Record<string, unknown> }) | undefined;
    if (!raw?.foundSiteRead) continue;
    let region;
    try {
      region = getRegion(raw.region);
    } catch {
      continue;
    }
    const probe = await readOwnSitePhotos(r.url, { ...raw, website: undefined, websiteStatus: "none" } as never, region, { found: true }).catch((e: Error) => ({ skipped: `hiba: ${e.message}` }));
    const at = new Date().toISOString();
    if ("profile" in probe && probe.profile) {
      kept++;
      await db.updateTable("lead as l")
        .set({ raw: sql`jsonb_set(jsonb_set(l.raw, '{foundSiteRead,rule}', to_jsonb(${FOUND_SITE_RULE}::int)), '{foundSiteRead,verdict}', '"VAN"'::jsonb)` as never })
        .where("l.id", "=", r.id).execute();
      continue;
    }
    const why = String(probe.skipped ?? "nem igazolható");
    // a read failure is no verdict on the site: the proof waits for the next round
    const verdict = "foundVerdict" in probe ? probe.foundVerdict : undefined;
    if (!verdict) {
      // …but the try is stamped (12-29, measured on prod: the same 12 unreadable sites were read again in every firing, ~40 s each
      // time, nothing ever settled): the next try after FOUND_REJUDGE_RETRY_HOURS, FOUND_REJUDGE_MAX_TRIES at most
      await db.updateTable("lead as l")
        .set({ raw: sql`jsonb_set(jsonb_set(l.raw, '{foundSiteRead,rejudgeTries}', to_jsonb(coalesce((l.raw->'foundSiteRead'->>'rejudgeTries')::int, 0) + 1)), '{foundSiteRead,rejudgeAt}', to_jsonb(${at}::text))` as never })
        .where("l.id", "=", r.id).execute();
      continue;
    }
    revoked++;
    const before = (raw.foundSiteRead.before ?? {}) as { website?: string | null; websiteStatus?: string | null; assessment?: unknown };
    const site = site2(hostOf(r.url) ?? "");
    const profiles = (raw.portalProfiles ?? []).filter((p) => !(p.photos ?? []).some((ph) => ph.provenance === "website" && site2(ph.portalHost ?? hostOf(ph.sourceUrl ?? "") ?? "") === site));
    const m: Record<string, unknown> = { ...raw, portalProfiles: profiles, websiteStatus: before.websiteStatus ?? "none" };
    if (before.website) m.website = before.website;
    else delete m.website;
    if (before.assessment) m.assessment = before.assessment;
    else delete m.assessment;
    let after = m as unknown as QualifiedLead;
    after = { ...after, material: buildMaterial(after, raw.material?.streetView ?? false) };
    const q = qualificationOf(after);
    const out = { ...after, foundSiteRead: { ...raw.foundSiteRead, proven: false, verdict, rule: FOUND_SITE_RULE, revokedAt: at, note: why.slice(0, 200) } };
    await db.updateTable("lead").set({ raw: sql`${JSON.stringify(out)}::jsonb` as never, qualification: q }).where("id", "=", r.id).execute();
    if (!regen) continue;
    // only a row on its way out (queued, or waiting in the chain / on the page) — a row held for another reason keeps it
    const ds = await db.selectFrom("outreach_dispatch").select(["id"]).where("lead_id", "=", r.id)
      .where((eb) => eb.or([eb("status", "=", "queued"), eb.and([eb("status", "=", "held"), eb("note", "in", [...CHAIN_WAIT_NOTES])])])).execute();
    for (const d of ds) {
      if (Date.now() - started > budgetMs) break;
      await regen(d.id);
      regenerated++;
    }
  }
  return { read, kept, revoked, regenerated };
}
