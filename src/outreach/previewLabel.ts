// The lead's OWN preview subdomain — https://<label>.citoviso.com/<code> (ADR-0330, ADR-0578).
//
// Why the subdomain (owner, 2026-10-05): the outreach link
//   https://citoviso.com/p/vecsey-apartman/63cNoWfy448yNdmeietS2YWf
// carries the business name already, but the 24-character mixed-case token after it
// "might scare the lead off: what if it is a virus". The owner's ruling: the lead gets
// its own subdomain. If the buyer keeps that address at purchase it stays; if they
// choose another one, the reservation is released.
//
// ⛔ Why the CODE (owner, 2026-12-06, ADR-0578 overrides ADR-0330 ①): the bare
// https://<label>.citoviso.com link was guessable — anyone typing a business name opened
// that lead's plan, while our letters say nobody else sees it. „aldomain.citoviso.com,
// mert mögötte egy kitalálhatatlan egyedi kód." Every lead link is now
// https://<label>.citoviso.com/<prospect token> (144 random bits). The bare host opens a
// page ONLY when the lead owns a live site there (ordered or on trial — the tenant branch
// of the public server); otherwise it, and a wrong code, answer the same „nem érhető el"
// page, so nothing tells whether the label exists.
//
// The label lives on the LEAD, not the prospect: a lead may have several tracked links
// (archived ones, a regenerated mock), but one address. The code names the prospect.

import { sql } from "kysely";
import { db } from "../db/client.js";
import { PLATFORM_DOMAIN, RESERVED_SLUGS, isPlatformHosting, slugify } from "../domains.js";

/** Longest label we mint (DNS allows 63; a phone screen does not). */
const MAX_LABEL = 40;

/**
 * THE label shaper — the outreach preview label (here) and the site's platform slug
 * (conversion/provision.ts uniqueSiteSlug) both go through it (Elek IT K5 + A4, 2026-10-11).
 *
 * `slug` (+ an optional `suffix`: a city, a number, a random tail) is fitted into
 * MAX_LABEL: the suffix always survives whole, the BASE gives up the room — cut at a word
 * boundary (mid-word only when its first word alone is longer than the room), and never a
 * double, leading or trailing hyphen.
 *
 * Measured before (scratch DB): the site side appended "-2" AFTER clipping the base to
 * 40 → `…-csaladi-ve-2` (42 characters, mid-word); the outreach side cut mid-word too
 * (`…-csaladi-ve`) and its city candidate kept the cut's hyphen (`…-napfenyes--szigliget`).
 */
export function fitLabel(slug: string, suffix = ""): string {
  const tail = suffix.replace(/-{2,}/g, "-").replace(/^-+|-+$/g, "");
  const room = MAX_LABEL - (tail ? tail.length + 1 : 0);
  let base = slug.replace(/-{2,}/g, "-").replace(/^-+|-+$/g, "");
  if (base.length > room) {
    const cut = base.slice(0, room);
    const lastDash = cut.lastIndexOf("-");
    base = base[room] === "-" ? cut : lastDash > 0 ? cut.slice(0, lastDash) : cut;
    base = base.replace(/-+$/, "");
  }
  if (!base) return "";
  return tail ? `${base}-${tail}` : base;
}

/**
 * The settlement from a Hungarian address ("8600 Siófok, Vécsey u. 12." → "siofok"),
 * used only to tell two same-named businesses apart. null when the address does not
 * carry the usual "<4-digit postcode> <city>," shape — we never guess one.
 */
export function cityOfAddress(address: string | null | undefined): string | null {
  const m = /\b\d{4}\s+([^,\d]+?)\s*(?:,|$)/.exec(address ?? "");
  const city = m ? slugify(m[1]!) : "";
  return city.length >= 2 ? city : null;
}

/**
 * Candidate labels in preference order: the name, then name + city, then numbered.
 * Pure — the DB decides which is free.
 */
export function labelCandidates(name: string, address: string | null | undefined): string[] {
  const full = slugify(name);
  const base = fitLabel(full);
  if (base.length < 3) return [];
  const out = [base];
  const city = cityOfAddress(address);
  if (city) {
    // A name that already ends in the city gives up the city from its stem, so the
    // candidate reads "<name>-<city>", not "<name>-<city>-<city>".
    const stem = full.endsWith(`-${city}`) ? full.slice(0, -city.length - 1) : full;
    const withCity = fitLabel(stem, city);
    if (withCity && withCity !== base) out.push(withCity);
  }
  for (let i = 2; i <= 50; i++) out.push(fitLabel(full, String(i)));
  return [...new Set(out)].filter((l) => !RESERVED_SLUGS.has(l));
}

/**
 * True when `label` is held by someone other than `leadId`: a site's platform slug of
 * another lead's tenant, a FORMER slug of such a site (ADR-0356: the old address 301s
 * forever, so it is never handed out again), or another lead's preview reservation.
 * A site of THIS lead does not block it (the buyer keeping, or returning to, their own
 * address).
 */
export async function labelHeldByOther(label: string, leadId: string | null): Promise<boolean> {
  const l = label.toLowerCase();
  const site = await db
    .selectFrom("site")
    .leftJoin("tenant", "tenant.id", "site.tenant_id")
    .select(["site.id as id", "tenant.lead_id as leadId"])
    .where(sql<boolean>`lower(site.slug) = ${l}`)
    .executeTakeFirst();
  if (site && site.leadId !== leadId) return true;
  const alias = await db
    .selectFrom("site_slug_alias")
    .innerJoin("site", "site.id", "site_slug_alias.site_id")
    .leftJoin("tenant", "tenant.id", "site.tenant_id")
    .select("tenant.lead_id as leadId")
    .where(sql<boolean>`lower(site_slug_alias.slug) = ${l}`)
    .executeTakeFirst();
  if (alias && alias.leadId !== leadId) return true;
  let q = db.selectFrom("lead").select("id").where(sql<boolean>`lower(preview_label) = ${l}`);
  if (leadId) q = q.where("id", "!=", leadId);
  return !!(await q.executeTakeFirst());
}

/**
 * The lead's preview label — the existing one, or a newly reserved one. Idempotent:
 * once assigned it never changes (it may already be in a sent message). Returns null
 * only when the name yields no usable label (fewer than 3 letters/digits).
 */
export async function ensurePreviewLabel(leadId: string): Promise<string | null> {
  const lead = await db
    .selectFrom("lead")
    .select(["name", "address", "preview_label"])
    .where("id", "=", leadId)
    .executeTakeFirst();
  if (!lead) return null;
  if (lead.preview_label) return lead.preview_label;
  for (const candidate of labelCandidates(lead.name, lead.address)) {
    if (await labelHeldByOther(candidate, leadId)) continue;
    try {
      // `preview_label IS NULL` keeps a concurrent first send from minting twice.
      const r = await db
        .updateTable("lead")
        .set({ preview_label: candidate })
        .where("id", "=", leadId)
        .where("preview_label", "is", null)
        .returning("preview_label")
        .executeTakeFirst();
      if (r?.preview_label) return r.preview_label;
      const again = await db.selectFrom("lead").select("preview_label").where("id", "=", leadId).executeTakeFirst();
      return again?.preview_label ?? null;
    } catch (err) {
      // Unique index (lead_preview_label_uq): another lead took it between the check
      // and the write — try the next candidate.
      if ((err as { code?: string }).code === "23505") continue;
      throw err;
    }
  }
  return null;
}

/**
 * The label ensurePreviewLabel WOULD return, without reserving it — for dry runs that must
 * not mutate (IT D-8k: a `--kapuk` preview minted 8 live preview subdomains). The existing
 * label, else the first free candidate; a later real send may still get another one if a
 * concurrent lead takes it first.
 */
export async function peekPreviewLabel(leadId: string): Promise<string | null> {
  const lead = await db
    .selectFrom("lead")
    .select(["name", "address", "preview_label"])
    .where("id", "=", leadId)
    .executeTakeFirst();
  if (!lead) return null;
  if (lead.preview_label) return lead.preview_label;
  for (const candidate of labelCandidates(lead.name, lead.address)) {
    if (!(await labelHeldByOther(candidate, leadId))) return candidate;
  }
  return null;
}

/**
 * Shape of a preview code in a link path: the prospect token (randomBytes(18) base64url =
 * 24 characters, 144 bits; fixtures are shorter but never under 16). ONE copy — the link
 * builder, the public server and the gate all use it.
 */
export const PREVIEW_CODE_RE = /^[A-Za-z0-9_-]{16,64}$/;

/**
 * THE lead link — the one function every outbound message (cold mail, SMS/MMS pair,
 * messenger caption, non-opener / behaviour / escalation / fix / trial letters, the
 * owner-plan reply) and the console preview take their link from (ADR-0578).
 *
 * On the real platform: https://<label>.<platform>/<token>. Off-platform (dev: no wildcard
 * DNS) or without a label: the /p/<slug>/<token> link, which has always carried the code.
 * A missing or malformed token gives NO subdomain link (null) — never the bare, guessable host
 * (the owner's 2026-12-06 stop); the caller's /p/ fallback then carries it, and the §C gate
 * (LINK_NO_CODE) refuses a link whose code is not a real one.
 */
export function previewLink(label: string | null | undefined, token: string, publicBaseUrl: string): string | null {
  if (!PREVIEW_CODE_RE.test(token ?? "")) return null;
  if (!label || !isPlatformHosting(publicBaseUrl)) return null;
  return `https://${label}.${PLATFORM_DOMAIN}/${token}`;
}

/**
 * THE 12-06 LETTER'S LINK (Production 2026-12-15, the a arm of the letter split — letterArm.ts): the bare label host
 * as the 12-06 code built it, `https://<label>.<platform>` with no code. ⛔ Only the split's a arm builds it; the
 * §C gate lets it through only for that arm, and the bare host opens the plan only for a lead recorded in that arm.
 */
export function bareLabelLink(label: string | null | undefined, publicBaseUrl: string): string | null {
  if (!label || !isPlatformHosting(publicBaseUrl)) return null;
  return `https://${label}.${PLATFORM_DOMAIN}`;
}

/**
 * The token a `<label>.<platform>/<code>` request opens: `code` itself when it is the token
 * of a prospect of the lead holding `label` (archived or not — archiving is not deletion,
 * an address already sent keeps opening). null for a wrong code, an unknown label, or a
 * code of ANOTHER lead — the caller answers all three with the same page.
 */
export async function prospectTokenForLabelCode(label: string, code: string): Promise<string | null> {
  if (!PREVIEW_CODE_RE.test(code)) return null;
  const row = await db
    .selectFrom("prospect")
    .innerJoin("lead", "lead.id", "prospect.lead_id")
    .select("prospect.token as token")
    .where("prospect.token", "=", code)
    .where(sql<boolean>`lower(lead.preview_label) = ${label.toLowerCase()}`)
    .executeTakeFirst();
  return row?.token ?? null;
}

/**
 * When every lead link started carrying the code (ADR-0578, b96b7f5c7 live 2026-12-07 08:57 UTC). Messages sent before it
 * linked the bare https://<label>.citoviso.com/ host.
 */
export const LEGACY_BARE_LINK_UNTIL = new Date("2026-12-07T09:00:00Z");

/**
 * THE OLD LETTERS KEEP OPENING (owner 2026-12-08: „jellemző, hogy vissza akarnak jönni régről… akkor azok elvesznek???”).
 * The bare `<label>.<platform>/` host opens the plan of the lead holding `label` ONLY when that lead was sent a message
 * before LEGACY_BARE_LINK_UNTIL — the link in that message never had a code — or (Production 2026-12-15) that was sent
 * the 12-06 letter as the a arm of the letter split (letter_ab_arm). It opens the newest such prospect. Any other label
 * still opens nothing bare (ADR-0578 stands for every new lead).
 */
export async function legacyProspectTokenForLabel(label: string): Promise<string | null> {
  if (!label) return null;
  const row = await db
    .selectFrom("prospect")
    .innerJoin("lead", "lead.id", "prospect.lead_id")
    .select("prospect.token as token")
    .where(sql<boolean>`lower(lead.preview_label) = ${label.toLowerCase()}`)
    // Production 2026-12-15: or the lead got the 12-06 letter (bare link) as the a or c arm of the letter split (letterArm.ts).
    .where(sql<boolean>`(least(prospect.email_sent_at, prospect.sms_sent_at, prospect.mms_sent_at, prospect.sent_at) < ${LEGACY_BARE_LINK_UNTIL}
      or exists (select 1 from letter_ab_arm x where x.prospect_id = prospect.id and x.arm in ('a', 'c')))`)
    .orderBy(sql`coalesce(prospect.email_sent_at, prospect.sent_at, prospect.mms_sent_at, prospect.sms_sent_at)`, "desc")
    .limit(1)
    .executeTakeFirst();
  return row && PREVIEW_CODE_RE.test(row.token) ? row.token : null;
}

/**
 * Purchase (owner's ruling): the address the buyer keeps stays, any other is released.
 * Called after provisioning with the site's final platform slug — when that IS the
 * label, the tenant's live site takes the host over; otherwise the label is freed.
 */
export async function releasePreviewLabelUnlessKept(leadId: string, siteSlug: string | null): Promise<void> {
  await db
    .updateTable("lead")
    .set({ preview_label: null })
    .where("id", "=", leadId)
    .where("preview_label", "is not", null)
    .where(sql<boolean>`lower(preview_label) <> ${(siteSlug ?? "").toLowerCase()}`)
    .execute();
}
