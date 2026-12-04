// THE `kereses` LETTER'S EVIDENCE (owner 2026-12-03, „A C levél jó.” — brief c-level-kereses-kiserlet-20261203).
//
// Three numbers feed the portal-search paragraph (experimentCopy.searchParagraph), each MEASURED, never typed in:
//   ① who stands ahead for the guest's search — the lead's stored Google result page (raw.portalSearch.serp,
//     ADR-0556 serpPortalAhead: Google-backed engine, a big portal in the first three, the own site not ahead).
//     No such page = the lead is not eligible: it gets today's letter.
//   ② „Legutóbbi ügyfelünk honlapján az első hónapban {n} vendég küldött foglalási kérést.” — the LATEST paying
//     site that has been live for at least 30 days: its booking requests + enquiries (site_guest_contact kind
//     enquiry; a booking is counted once, from booking_request) in its first 30 days. Under 3 → the sentence is
//     left out; an older client's bigger number is never used instead. No name, ever.
//   ③ the country's guarantee (country.guarantee_months / guarantee_free_months, the guarantee thread's fields):
//     the sentence only when both are > 0; a database or a config without them = no guarantee sentence.

import { sql } from "kysely";
import { db } from "../db/client.js";
import { countryConfigSync } from "../country.js";
import { isTestLeadName } from "./ownerTestPhone.js";
import { serpPortalAhead, type SerpSummary } from "../scraper/portalPresence.js";
import type { PartnerProof, SearchLetter } from "./experimentCopy.js";
import { isRankTestClient, promiseLevel, type LatestRank } from "../visibility/rankCheck.js";
import { getSetting } from "../console/appSettings.js";

/** The client's first-month window and the minimum age of its site (brief: „legalább 30 napja élő”). */
export const CLIENT_WINDOW_DAYS = 30;

/** The lead's measured search (raw.portalSearch.serp) when the letter may state it, else null. Pure. */
export function searchOfRaw(raw: Record<string, unknown> | null | undefined): { portal: SearchLetter["portal"]; rank: number; query: string } | null {
  const ps = raw?.portalSearch;
  const serp = ps && typeof ps === "object" ? ((ps as { serp?: unknown }).serp as SerpSummary | undefined) : undefined;
  if (!serp || typeof serp !== "object" || typeof serp.query !== "string" || !serp.query.trim()) return null;
  const ahead = serpPortalAhead(serp);
  return ahead ? { ...ahead, query: serp.query.replace(/\s+/g, " ").trim() } : null;
}

/** The country's guarantee, or null (fields absent before the guarantee migration, or either one 0). */
export function guaranteeOf(country: string | null | undefined): SearchLetter["guarantee"] {
  const cfg = countryConfigSync(country) as { guaranteeMonths?: unknown; guaranteeFreeMonths?: unknown } | null;
  const months = Number(cfg?.guaranteeMonths ?? 0);
  const freeMonths = Number(cfg?.guaranteeFreeMonths ?? 0);
  return months > 0 && freeMonths > 0 ? { months, freeMonths } : null;
}

/**
 * The latest paying client's first-30-day guest contacts (see ②), or null when there is no such site.
 * Paying = the tenant has a subscription (a trialling tenant has none, ADR-0342); test leads are skipped.
 */
export async function latestClientFirstMonthGuests(now: Date = new Date()): Promise<number | null> {
  const sites = await db
    .selectFrom("site")
    .innerJoin("tenant", "tenant.id", "site.tenant_id")
    .leftJoin("lead", "lead.id", "tenant.lead_id")
    .select(["site.id as siteId", "site.live_at as liveAt", "lead.name as leadName", "tenant.display_name as tenantName"])
    .where("site.status", "=", "live")
    .where("site.live_at", "is not", null)
    .where("site.live_at", "<=", new Date(now.getTime() - CLIENT_WINDOW_DAYS * 86_400_000))
    .where(sql<boolean>`exists(select 1 from subscription s where s.tenant_id = tenant.id)`)
    .orderBy("site.live_at", "desc")
    .limit(10)
    .execute();
  const site = sites.find((s) => !isTestLeadName(s.leadName ?? null) && !isTestLeadName(s.tenantName ?? null));
  if (!site?.liveAt) return null;
  const from = new Date(site.liveAt as unknown as string | Date);
  const to = new Date(from.getTime() + CLIENT_WINDOW_DAYS * 86_400_000);
  const r = await sql<{ n: string }>`
    select (select count(*) from booking_request b where b.site_id = ${site.siteId} and b.created_at >= ${from} and b.created_at < ${to})
         + (select count(*) from site_guest_contact g where g.site_id = ${site.siteId} and g.kind = 'enquiry' and g.created_at >= ${from} and g.created_at < ${to})
         as n`.execute(db);
  return Number(r.rows[0]?.n ?? 0);
}

/** Per send batch: the client count is the same for every letter — read once, kept 10 minutes. */
let cached: { at: number; n: number | null } | null = null;
export async function cachedClientGuests(): Promise<number | null> {
  if (cached && Date.now() - cached.at < 10 * 60_000) return cached.n;
  try {
    cached = { at: Date.now(), n: await latestClientFirstMonthGuests() };
  } catch (e) {
    // A failed read omits the sentence (null), never invents a number.
    console.error(`[kereses] a legutóbbi ügyfél vendég-száma nem olvasható: ${(e as Error).message}`);
    cached = { at: Date.now(), n: null };
  }
  return cached.n;
}

// ── ADR-0563: the partners' Google rank promise + the dated AI sentence ─────────────────────────────────────

/**
 * THE AI SENTENCE (coordinator citbc5ac2c7, owner 2026-12-04: „MINDENKÉPP, de nem kell dömsöd-re fókuszálni”):
 * „2026 decemberében a mesterséges intelligencia is elsőként ügyfelünket ajánlotta a településén, a saját honlapjával,
 * nem a portál oldalával.” (owner: no product name in it — „ChatGPT-t vegyük ki, nem kell”). NOT a machine measurement — the owner's screenshot of 2026-12-04 (ChatGPT, „szállás Dömsöd” → the
 * Duna Vibe House first, with the dunavibehouse.hu link ahead of Szállás.hu). So the sentence keeps its date and
 * states no present-tense general truth. Switch: `enabled` here; the MACHINE off-switch is the app setting
 * AI_PROOF_SETTING = "off" (`npx tsx scripts/rank-check-tick.mts --ai-proof off`), no deploy needed.
 */
export const AI_PROOF = {
  enabled: true,
  sourceDate: "2026-12-04",
  source: "a tulaj képernyőképe 2026-12-04: ChatGPT „szállás Dömsöd” → Duna Vibe House (dunavibehouse.hu) a Szállás.hu előtt",
} as const;
export const AI_PROOF_SETTING = "ai_proof_sentence";

/** Is the AI sentence on? The constant AND the app setting (anything but "off"); a failed read = off. */
export async function aiProofOn(): Promise<boolean> {
  if (!AI_PROOF.enabled) return false;
  try {
    return (await getSetting(AI_PROOF_SETTING))?.trim().toLowerCase() !== "off";
  } catch {
    return false;
  }
}

/**
 * The live paying non-test clients the rank promise speaks for (paying = a subscription, as for ②), each with its
 * latest stored rank measurement (null = never measured → the promise is left out).
 */
export async function latestClientRanks(): Promise<(LatestRank | null)[]> {
  const rows = await sql<{ siteId: string; leadName: string | null; tenantName: string | null; ownRank: number | null; checkedAt: Date | null }>`
    select s.id as "siteId", l.name as "leadName", t.display_name as "tenantName", r.own_rank as "ownRank", r.checked_at as "checkedAt"
      from site s
      join tenant t on t.id = s.tenant_id
      left join lead l on l.id = t.lead_id
      left join lateral (select own_rank, checked_at from site_rank_check c where c.site_id = s.id order by c.checked_at desc limit 1) r on true
     where s.status = 'live' and exists(select 1 from subscription x where x.tenant_id = t.id)`.execute(db);
  return rows.rows
    .filter((r) => !isRankTestClient(r.leadName, r.tenantName))
    .map((r) => (r.checkedAt ? { ownRank: r.ownRank, checkedAt: new Date(r.checkedAt) } : null));
}

/** The partner proof for every letter / offer — read once, kept 10 minutes; a failed read says nothing. */
let proofCache: { at: number; v: PartnerProof } | null = null;
export async function cachedPartnerProof(): Promise<PartnerProof> {
  if (proofCache && Date.now() - proofCache.at < 10 * 60_000) return proofCache.v;
  let rank: PartnerProof["rank"] = null;
  try {
    rank = promiseLevel(await latestClientRanks());
  } catch (e) {
    console.error(`[rank-proof] az ügyfelek Google-helyezése nem olvasható: ${(e as Error).message}`);
  }
  proofCache = { at: Date.now(), v: { rank, ai: await aiProofOn() } };
  return proofCache.v;
}

/** The `kereses` letter's evidence for one lead, or null (not eligible → today's letter). */
export async function searchLetterFor(raw: Record<string, unknown> | null | undefined, country: string | null | undefined): Promise<SearchLetter | null> {
  const s = searchOfRaw(raw);
  if (!s) return null;
  return { ...s, clientGuests: await cachedClientGuests(), guarantee: guaranteeOf(country), proof: await cachedPartnerProof() };
}
