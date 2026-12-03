// KÖZVETLEN-VENDÉG GARANCIA (ADR-0560, tulaj 2026-12-03; a mérés: ADR-0556).
//
//   „ha egy év alatt nem kap direkt foglalást, akkor a következő 4 hónapot mi álljuk” ·
//   „mind a kettő ország adminban lehessen állítani adott országhoz: mennyi idő alatt, és mennyi az ingyen hónap” ·
//   „ÁSZF: mi mérjük. ha a rendszer azt mutatja hogy: elküldték az érdeklődést / foglalást” ·
//   „Nem jóváírás kell, hanem x darab hónap ingyen”.
//
// The life of one guarantee (table tenant_guarantee, 0176 — one row per tenant, so it is given ONCE):
//
//   ① ENROL  — when the paid subscription is born (ensureSubscriptionForOrder), the country's values THEN
//              (country.guarantee_months / guarantee_free_months, 0 = off) and the terms version are written down
//              with the window [anchor_date, anchor_date + months). A later admin change never rewrites what was
//              promised at purchase; a subscription born before this feature has no row = no guarantee.
//   ② DECIDE — at the first renewal whose period starts on/after the window's end (findOrCreateRenewalOrder, at
//              the T−3 mint): the guest contacts our measurement saw on the tenant's sites in the window —
//              booking_request (every booking request, also those from before 0175) + site_guest_contact
//              (ADR-0556: booking / enquiry). ≥1 → 'met' (the guarantee held, nothing free); 0 → 'free'.
//              The monthly window ends ON a renewal day, which is minted 3 days early — the decision counts up to
//              that moment, so a contact in the last 3 days still leaves the customer the free months (in their
//              favour, never against them).
//   ③ APPLY  — the same renewal, when 'free': the subscription period advances by `free_months` months with NO
//              order and NO charge (the period simply runs free — not a credit), the row records [free_from,
//              free_until), and the owner gets a letter. The next renewal bills the normal fee. Monthly and
//              annual alike: an annual subscriber whose window ended mid-year gets the free months after the
//              paid year, before the next annual fee.
//
// The pure part (window, decision, the renewal's action) lives in src/guaranteeRules.ts (scripts/guarantee-check.mts).
import { sql } from "kysely";

import { config } from "./config.js";
import { countryOfTenant } from "./tenant/siteCountry.js";
import { db } from "./db/client.js";
import { tenantTimeZone } from "./tenant/timeZone.js";

import { GUARANTEE_TERMS_VERSION } from "./legal.js";
import { decideGuarantee, guaranteeTermsOf, guaranteeWindow, renewalAction, type GuaranteeState } from "./guaranteeRules.js";

export { decideGuarantee, guaranteeTermsOf, guaranteeWindow, renewalAction, type GuaranteeState } from "./guaranteeRules.js";

// ── PURE (src/guaranteeRules.ts — no database, scripts/guarantee-check.mts runs it) ──────────────────────

/** The terms page of a country (absolute, on the public site; HU without the `?c=`). */
export function guaranteeTermsUrl(country: string): string {
  const cc = country.trim().toUpperCase();
  const base = (config.publicSiteUrl || "").replace(/\/+$/, "");
  return `${base}/garancia${cc && cc !== "HU" ? `?c=${encodeURIComponent(cc)}` : ""}`;
}

// ── DB ──────────────────────────────────────────────────────────────────────────────────────────

const day = (v: unknown): string => String(v).slice(0, 10);

/**
 * ① The paid subscription was just born: write down the guarantee its country offers NOW (none → no row).
 * Idempotent (one row per tenant). Never throws into the payment path — a failure is logged loudly.
 */
export async function enrollGuarantee(tenantId: string): Promise<boolean> {
  try {
    const cfg = await countryOfTenant(tenantId);
    const terms = guaranteeTermsOf(cfg);
    if (!cfg || !terms) return false;
    const sub = await db
      .selectFrom("subscription")
      .select(["id", "anchor_date"])
      .where("tenant_id", "=", tenantId)
      .executeTakeFirst();
    if (!sub) return false;
    const w = guaranteeWindow(day(sub.anchor_date), terms.windowMonths);
    const r = await db
      .insertInto("tenant_guarantee")
      .values({
        tenant_id: tenantId,
        subscription_id: sub.id,
        country: cfg.iso2,
        window_months: terms.windowMonths,
        free_months: terms.freeMonths,
        terms_version: GUARANTEE_TERMS_VERSION,
        window_start: w.start,
        window_end: w.end,
      })
      .onConflict((oc) => oc.column("tenant_id").doNothing())
      .returning("id")
      .executeTakeFirst();
    if (r) console.log(`[guarantee] felvéve · tenant ${tenantId} · ${cfg.iso2} · ${w.start} – ${w.end} · ${terms.freeMonths} ingyen hónap`); // i18n-exempt: operátori napló
    return !!r;
  } catch (e) {
    console.error(`[guarantee] felvétel HIBA · tenant ${tenantId}:`, (e as Error).message); // i18n-exempt: operátori napló
    return false;
  }
}

/**
 * The guest contacts our measurement saw on the tenant's sites in [start, end) — calendar days in the
 * lodging's zone — and before `now`. booking_request counts every booking request (also those from before
 * 0175); site_guest_contact adds the enquiries and any booking not tied to a booking_request row.
 */
export async function countGuestContacts(tenantId: string, start: string, end: string, now: Date): Promise<number> {
  const tz = await tenantTimeZone(tenantId);
  const r = await sql<{ n: string }>`
    with s as (select id from site where tenant_id = ${tenantId})
    select (
      (select count(*) from booking_request b
        where b.site_id in (select id from s)
          and (b.created_at at time zone ${tz})::date >= ${start}::date
          and (b.created_at at time zone ${tz})::date < ${end}::date
          and b.created_at < ${now})
      +
      (select count(*) from site_guest_contact g
        where g.site_id in (select id from s)
          and g.kind in ('booking', 'enquiry')
          and g.booking_request_id is null
          and (g.created_at at time zone ${tz})::date >= ${start}::date
          and (g.created_at at time zone ${tz})::date < ${end}::date
          and g.created_at < ${now})
    )::text as n`.execute(db);
  return Number(r.rows[0]?.n ?? 0);
}

export interface GuaranteeFreePeriod {
  readonly from: string;
  readonly until: string;
  readonly months: number;
  readonly windowStart: string;
  readonly windowEnd: string;
  readonly country: string;
}

/**
 * ②+③ — the renewal of the period starting on `periodStartDay` (ISO day) asks: decide the guarantee when its
 * window ended, and when it did not hold, TAKE the free months — the subscription period advances by them in
 * the same transaction as the row is stamped (so they are given once). Returns the free period, or null =
 * bill normally. The caller mints no order for a free period.
 */
export async function takeGuaranteeFreePeriod(tenantId: string, periodStartDay: string, now: Date): Promise<GuaranteeFreePeriod | null> {
  const row = await db.selectFrom("tenant_guarantee").selectAll().where("tenant_id", "=", tenantId).executeTakeFirst();
  if (!row) return null;
  let state: GuaranteeState = { status: row.status, windowEnd: day(row.window_end), freeMonths: row.free_months, appliedAt: row.applied_at };
  let act = renewalAction(state, periodStartDay);
  if (act.kind === "decide") {
    const contacts = await countGuestContacts(tenantId, day(row.window_start), day(row.window_end), now);
    const status = decideGuarantee(contacts);
    await db
      .updateTable("tenant_guarantee")
      .set({ status, contacts, decided_at: now })
      .where("id", "=", row.id)
      .where("status", "=", "pending")
      .execute();
    console.log(`[guarantee] döntés · tenant ${tenantId} · ${day(row.window_start)} – ${day(row.window_end)} · ${contacts} megkeresés → ${status}`); // i18n-exempt: operátori napló
    state = { ...state, status };
    act = renewalAction(state, periodStartDay);
  }
  if (act.kind !== "free") return null;
  const applied = await db.transaction().execute(async (trx) => {
    const g = await trx
      .updateTable("tenant_guarantee")
      .set({ free_from: act.from, free_until: act.until, applied_at: now })
      .where("id", "=", row.id)
      .where("status", "=", "free")
      .where("applied_at", "is", null)
      .returning("id")
      .executeTakeFirst();
    if (!g) return false;
    await trx
      .updateTable("subscription")
      .set({ current_period_start: act.from, current_period_end: act.until, updated_at: now as unknown as never })
      .where("tenant_id", "=", tenantId)
      .execute();
    return true;
  });
  if (!applied) return null;
  console.log(`[guarantee] ingyen hónapok · tenant ${tenantId} · ${act.from} – ${act.until} (${row.free_months} hónap, rendelés és terhelés nélkül)`); // i18n-exempt: operátori napló
  return {
    from: act.from,
    until: act.until,
    months: row.free_months,
    windowStart: day(row.window_start),
    windowEnd: day(row.window_end),
    country: row.country,
  };
}

/** The owner was told about the free months (the billing tick sets it after the letter). */
export async function markGuaranteeNotified(tenantId: string, at: Date): Promise<void> {
  await db.updateTable("tenant_guarantee").set({ notified_at: at }).where("tenant_id", "=", tenantId).execute();
}
