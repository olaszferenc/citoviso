// Lead-állomány (owner, 2026-11-12; frozen plan: assets/design-refs/console/lead-allomany/):
// every qualified lead sorted by PHOTO KIND × STATE, the sendable ones by CHANNEL, and the
// waiting ones by WHY they wait. One classifier feeds three surfaces — the dashboard card,
// the Riport „Lead-állomány” tab and the lead-list `?stock=` filter a number opens — so a
// number and the list behind it cannot disagree.
//
// Definitions (the plan's „Mit jelentenek az oszlopok?” box says the same, in words):
// - qualified   = no or outdated website, not disqualified, not blocked from contact.
//                 ⚠️ Wider than the CRM list default (`defaultLeadQuery`, ≥1 gathered image):
//                 the photo-less leads are shown in their own rows instead of hidden.
// - own photo   = ≥1 portal / Places / own-website image (Street View does not count).
// - town/stock  = no own photo, and the shown mock got a town photo (ADR-0436) — or there
//                 is no mock yet (the town photo is the default a new mock will get).
// - no image    = no own photo and the shown mock has no town photo either (nophoto gate).
// - sent        = any prospect of the lead has `sent_at` (any channel).
// - mock ready  = the shown mock is not rejected, it is made by the current generator (hero fix),
//                 the quality colleague passed it, and the owner did not refuse it on /jovahagyas
//                 (dispatch cancelled/skipped). Owner 2026-11-25: the old machine review's „pass”
//                 alone counted 1600+ old mocks as ready — only the whole chain counts.
// - contact ok  = an e-mail address, or a HU mobile whose Viber/WhatsApp check has run.
// - sendable    = not sent, mock ready, contact ok.
// - waiting     = not sent and not sendable; mock first, then contact (one bucket per lead).
// The period is a COHORT: leads first surveyed (`lead.created_at`) inside it, in their state now.

import { dispatchUndeliveredSql, emailUndeliveredSql, touchDeliveredSql } from "../outreach/delivered.js";
import { sql } from "kysely";

import { db } from "../db/client.js";
import { isHuMobileE164, normalizePhone } from "../text/phone.js";
import { MOCK_CURRENT_GENERATOR_SQL } from "../outreach/mockPhotoGate.js";
import { pickShownMock } from "./leadFilters.js";
import { swr } from "./swrCache.js";
import { countCountries, inReportCountry, reportPeriod, type CountryCount, type ReportCountry, type ReportPeriod } from "./reportData.js";
import { countryConfig, countryOf } from "../country.js";

export type StockCat = "own" | "town" | "none";
export const STOCK_CATS: readonly StockCat[] = ["own", "town", "none"];

/** The cell a number stands for — also the `?stock=<cat>.<col>` value of the list filter. */
export type StockCol =
  | "all"
  | "sent"
  | "wait"
  | "ready"
  | "wmock"
  | "wcontact"
  | "nomock"
  | "unreviewed"
  | "refused"
  | "email"
  | "messenger"
  | "mms"
  | "both";
export const STOCK_COLS: readonly StockCol[] = [
  "all", "sent", "wait", "ready", "wmock", "wcontact", "nomock", "unreviewed", "refused", "email", "messenger", "mms", "both",
];

export type StockCounts = Record<StockCol, number>;

export interface LeadStock {
  readonly period: ReportPeriod;
  /** Every lead surveyed in the period (qualified or not, disqualified included). */
  readonly total: number;
  readonly notQualified: number;
  readonly rows: Readonly<Record<StockCat, StockCounts>>;
  readonly sum: StockCounts;
  /** The shared country strip: the lead-country filter and the qualified leads per country. */
  readonly country?: ReportCountry;
  readonly countries?: readonly CountryCount[];
}

interface Classified {
  readonly id: string;
  readonly at: number;
  readonly cat: StockCat;
  readonly cols: ReadonlySet<StockCol>;
  /** The lead's country (countryOf: raw.country, else the scrape area's; "" = unknown). */
  readonly country: string;
}

const zero = (): StockCounts => Object.fromEntries(STOCK_COLS.map((c) => [c, 0])) as StockCounts;

const mobileOf = (raw: string | null): string | null => {
  const e = raw ? normalizePhone(raw) : null;
  return e && isHuMobileE164(e) ? e : null;
};

/** All qualified leads, classified — `null` cat rows are the not-qualified ones (counted only). */
async function classifyAll(): Promise<{ qualified: Classified[]; all: { at: number; country: string }[] }> {
  const leads = await sql<{
    id: string;
    at: Date;
    q: boolean;
    own: number;
    email: string | null;
    phone: string | null;
    raw_country: string | null;
    area_country: string | null;
  }>`
    select l.id, l.created_at as at,
           (l.lifecycle_status is distinct from 'disqualified'
             and l.qualification in ('no_site','outdated')
             and l.contact_block_at is null) as q,
           (case when jsonb_typeof(l.raw->'material'->'placesPhotos') = 'number' then (l.raw->'material'->>'placesPhotos')::int else 0 end
          + case when jsonb_typeof(l.raw->'material'->'portalPhotos') = 'number' then (l.raw->'material'->>'portalPhotos')::int else 0 end) as own,
           nullif(trim(l.raw->>'email'), '') as email, l.raw->>'phone' as phone,
           l.raw->>'country' as raw_country, sd.country as area_country
      from lead l
      left join scrape_run sr on sr.id = l.scrape_run_id
      left join scraper_definition sd on sd.id = sr.scraper_definition_id`.execute(db);
  await countryConfig(null); // refresh the layer snapshot once; the per-row lookups are sync
  const countryOfRow = (l: { raw_country: string | null; area_country: string | null }): string =>
    countryOf({ country: l.raw_country }, l.area_country) ?? "";

  // TWO STEPS (2026-11-26, measured on the VPS): reading the review flags out of every mock's
  // `inputs` decompressed the whole JSON six times per row — 4.7–7.5 s for the 21 600 mocks, against
  // 0.07 s for the plain columns. The shown mock is chosen by STATUS alone (pickShownMock), so the
  // statuses come first, and the JSON is opened only for the one shown mock of each qualified lead,
  // once per row (the `|| '{}'` copy is the decompressed value the flags then read).
  const qualifiedIds = new Set(leads.rows.filter((l) => l.q).map((l) => l.id));
  const statuses = await sql<{ id: string; lead_id: string; status: string }>`
    select a.id, a.lead_id, a.status from mock_artifact a order by a.generated_at desc`.execute(db);
  const byLead = new Map<string, { id: string; status: string }[]>();
  for (const m of statuses.rows) {
    if (!qualifiedIds.has(m.lead_id)) continue;
    const list = byLead.get(m.lead_id) ?? [];
    list.push({ id: m.id, status: m.status });
    byLead.set(m.lead_id, list);
  }
  const shownIds: string[] = [];
  for (const list of byLead.values()) {
    const shown = pickShownMock(list);
    if (shown) shownIds.push(shown.id);
  }
  const flags = shownIds.length
    ? await sql<{ id: string; lead_id: string; status: string; pass: boolean; flag: boolean; town: boolean }>`
        select a.id, a.lead_id, a.status,
               coalesce(i->>'reviewVerdict' = 'pass' and i->'review'->>'verdict' = 'pass'
                        and i->'renderGate'->>'verdict' = 'pass' and ${MOCK_CURRENT_GENERATOR_SQL}, false) as pass,
               coalesce(i->>'reviewVerdict' = 'flag', false) as flag,
               coalesce(jsonb_typeof(i->'siteData'->'townPhoto') = 'object', false) as town
          from mock_artifact a
         cross join lateral (select a.inputs || '{}'::jsonb as i offset 0) x
         where a.id = any(${shownIds}::uuid[])`.execute(db)
    : { rows: [] };
  const mocksByLead = new Map<string, { status: string; pass: boolean; flag: boolean; town: boolean }[]>();
  for (const m of flags.rows) mocksByLead.set(m.lead_id, [{ status: m.status, pass: m.pass, flag: m.flag, town: m.town }]);

  const sent = new Set(
    (await db.selectFrom("prospect").select("lead_id").where(touchDeliveredSql("prospect")).execute()).map((r) => r.lead_id),
  );
  const refused = new Set(
    (await db.selectFrom("outreach_dispatch").select("lead_id").where("status", "in", ["cancelled", "skipped"]).execute()).map(
      (r) => r.lead_id,
    ),
  );
  const presence = new Map(
    (await db.selectFrom("messenger_presence").select(["phone", "viber", "whatsapp"]).execute()).map((p) => [p.phone, p]),
  );

  const qualified: Classified[] = [];
  for (const l of leads.rows) {
    if (!l.q) continue;
    const shown = pickShownMock(mocksByLead.get(l.id) ?? []);
    const own = Number(l.own) > 0;
    const cat: StockCat = own ? "own" : !shown || shown.town ? "town" : "none";
    const cols = new Set<StockCol>(["all"]);
    if (sent.has(l.id)) {
      cols.add("sent");
    } else {
      const mob = mobileOf(l.phone);
      const p = mob ? presence.get(mob) : undefined;
      const hasEmail = !!l.email;
      const messenger = !!p && (p.viber === "yes" || p.whatsapp === "yes");
      const mobileChecked = !!p;
      const contactOk = hasEmail || mobileChecked;
      const mockReady = !!shown && shown.status !== "rejected" && shown.pass && !refused.has(l.id);
      if (mockReady && contactOk) {
        cols.add("ready");
        if (hasEmail) cols.add("email");
        if (messenger) cols.add("messenger");
        if (mobileChecked) cols.add("mms");
        if (hasEmail && messenger) cols.add("both");
      } else {
        cols.add("wait");
        if (!mockReady) {
          cols.add("wmock");
          if (!shown) cols.add("nomock");
          else if (shown.status === "rejected" || shown.flag || refused.has(l.id)) cols.add("refused");
          else cols.add("unreviewed");
        } else {
          cols.add("wcontact");
        }
      }
    }
    qualified.push({ id: l.id, at: new Date(l.at).getTime(), cat, cols, country: countryOfRow(l) });
  }
  return { qualified, all: leads.rows.map((l) => ({ at: new Date(l.at).getTime(), country: countryOfRow(l) })) };
}

// The classification is the same for every period (state now) — one cache serves the card, the
// report and the list filter alike. Stale-while-revalidate (swrCache.ts, owner 2026-11-26 „kurva
// lassú”): a click is served the last classification at once and a refresh runs behind it; only the
// first call after a restart waits.
const TTL_MS = 60_000;
function classified(): Promise<Awaited<ReturnType<typeof classifyAll>>> {
  return swr("leadStock.classified", TTL_MS, classifyAll);
}

const inPeriod = (at: number, p: ReportPeriod): boolean => at >= p.fromMs && at <= p.toMs;

export async function getLeadStock(period: ReportPeriod, country: ReportCountry = "all"): Promise<LeadStock> {
  const { qualified, all } = await classified();
  const rows = { own: zero(), town: zero(), none: zero() } as Record<StockCat, StockCounts>;
  const sum = zero();
  let q = 0;
  // The shared country strip: the period's qualified leads per country (the page's big number).
  const countries = countCountries(qualified.filter((l) => inPeriod(l.at, period)), (l) => l.country);
  for (const l of qualified) {
    if (!inPeriod(l.at, period) || !inReportCountry(country, l.country)) continue;
    q++;
    for (const c of l.cols) {
      rows[l.cat][c]++;
      sum[c]++;
    }
  }
  const total = all.filter((l) => inPeriod(l.at, period) && inReportCountry(country, l.country)).length;
  return { period, total, notQualified: total - q, rows, sum, country, countries };
}

/** The `?stock=<cat>.<col>` list filter: `cat` may be "all" (every photo kind). */
export function parseStockFilter(v: string | null | undefined): { cat: StockCat | "all"; col: StockCol } | null {
  if (!v) return null;
  const [cat, col] = v.split(".");
  if (!(cat === "all" || (STOCK_CATS as readonly string[]).includes(cat ?? ""))) return null;
  if (!(STOCK_COLS as readonly string[]).includes(col ?? "")) return null;
  return { cat: cat as StockCat | "all", col: col as StockCol };
}

/** The lead ids behind one card number — the list filter reads exactly what the card counted. */
export async function leadStockIds(stock: string, days: string | null): Promise<Set<string> | null> {
  const f = parseStockFilter(stock);
  if (!f) return null;
  const period = reportPeriod(days, null, null, new Date(), "0");
  const { qualified } = await classified();
  return new Set(
    qualified.filter((l) => inPeriod(l.at, period) && (f.cat === "all" || l.cat === f.cat) && l.cols.has(f.col)).map((l) => l.id),
  );
}

/** The Megkeresések card in the chosen period: links sent, leads that replied, orders started. */
export async function outreachInPeriod(period: ReportPeriod): Promise<{ sent: number; undelivered: number; replied: number; orderIntent: number }> {
  const from = Number.isFinite(period.fromMs) ? new Date(period.fromMs) : new Date(0);
  const to = new Date(period.toMs);
  // Only a DELIVERED outreach is a send (owner 2026-11-30, outreach/delivered.ts); the ones known not to
  // have arrived are their own number, never in the total.
  const r = await sql<{ sent: string; undelivered: string; replied: string; order_intent: string }>`
    select (select count(*) from prospect p where p.sent_at >= ${from} and p.sent_at <= ${to} and ${touchDeliveredSql("p")}) as sent,
           (select count(*) from prospect p where p.email_sent_at >= ${from} and p.email_sent_at <= ${to} and ${emailUndeliveredSql("p")})
             + (select count(*) from outreach_dispatch d where d.sent_at >= ${from} and d.sent_at <= ${to} and d.status <> 'sent' and ${dispatchUndeliveredSql("d")}) as undelivered,
           (select count(distinct lead_id) from outreach_reply where context = 'outreach' and received_at >= ${from} and received_at <= ${to}) as replied,
           (select count(distinct prospect_id) from order_intent where created_at >= ${from} and created_at <= ${to}) as order_intent`.execute(db);
  const row = r.rows[0];
  return { sent: Number(row?.sent ?? 0), undelivered: Number(row?.undelivered ?? 0), replied: Number(row?.replied ?? 0), orderIntent: Number(row?.order_intent ?? 0) };
}
