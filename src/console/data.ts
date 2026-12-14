// Operator console — data access. Thin query helpers over the shared Kysely
// instance; the console never opens its own pool. Small pilot volume, so
// "latest artifact/decision per lead" is stitched in JS rather than with
// window functions — clarity over cleverness.

import { touchDeliveredSql } from "../outreach/delivered.js";
import { siteUncertain } from "../scraper/foundSiteProof.js";
import { leadStockIds } from "./leadStock.js";
import { resolveCountryCode } from "../country.js";
import { reverseGeocode } from "../scraper/enrichGeo.js";
import { randomBytes } from "node:crypto";
import { unlink } from "node:fs/promises";

import { sql, type Kysely, type Transaction } from "kysely";

import { db } from "../db/client.js";
import type { Database } from "../db/schema.js";
import { isPlanSetOffered, MAX_PLANS } from "../outreach/planSet.js";
import type { BuyerDeclaration } from "../billing/buyer.js";
import {
  PHOTO_RIGHTS_DECLARATION_V1,
  RECURRING_MANDATE_V1,
  TERMS_ACCEPTANCE_V1,
  WITHDRAWAL_WAIVER_V1,
} from "../legal.js";
import { homeLegalPack, type LegalPack } from "../legalPack.js";
import { circleToBbox } from "../scraper/regions.js";
import { reapStaleScrapeRuns } from "../scraper/persist.js";
import { photoUrlKey } from "../generator/heroPick.js";
import { getHeroPin } from "../generator/heroOverride.js";
import {
  applyLeadFilters,
  compareSortKeys,
  effectiveLeadSort,
  isApprovedUnsent,
  isAwaitingApproval,
  pickShownMock,
  sortCell,
  summariseMocks,
} from "./leadFilters.js";
import { normalizeEmail, recipientKey, recipientKeySql } from "../email/address.js";
import { checkLeadContact, normalizeCountry } from "./leadContactRules.js";
import { leadEmails } from "../email/leadEmails.js";
import { outreachPercentForProspect, stampOutreachOffer } from "../payment/offers.js";
import { zonePickerDataFor } from "../tenant/timeZone.js";
import type { ZonePickerData } from "../tenant/zonePicker.js";
import { parseUserAgent, referrerHost } from "../analytics/userAgent.js";
import { isFastClock, isShadowOpen, SHADOW_MAX_GAP_S, SHADOW_WAIT_S } from "../analytics/fastClock.js";
import { logLeadActivity, OWNER_ACTOR } from "./leadActivity.js";
import { CLIENT_FILTERS, isClientFilter, loadLeadClients, passesClientFilter, trialNoLogin, type ClientFilter, type ClientKind } from "./leadClient.js";
import { isEngineArtifact } from "../conversion/provision.js";
import type { OpenVia } from "../outreach/openVia.js";
import { sizelessPhotoKey } from "../engine/samePicture.js";
import { swr } from "./swrCache.js";

/** timestamptz comes back as a Date at runtime; normalize to ISO for the views. */
function toIso(v: unknown): string {
  return new Date(v as string | number | Date).toISOString();
}

export interface ArtifactView {
  readonly id: string;
  readonly status: string;
  readonly path: string | null;
  readonly inputs: Record<string, unknown>;
  readonly generatedAt: string;
  readonly decisions: {
    readonly decision: string;
    readonly notes: string | null;
    readonly decidedBy: string | null;
    readonly decidedAt: string;
  }[];
}

// The country normalizer lives with the lead-contact rules (one alias table for the
// list facet AND the curator-edit check, ADR-0316); re-exported for existing callers.
export { normalizeCountry } from "./leadContactRules.js";

/** A channel a lead's outreach has left on (per-channel stamps, ADR-0082/0083). */
export type SentChannel = "email" | "sms" | "mms";

export interface LeadListRow {
  readonly id: string;
  readonly name: string;
  readonly qualification: string | null;
  readonly matchConfidence: number | null;
  /** Scrape-area id the lead came from (the filter value — stable, machine-side). */
  readonly region: string;
  /**
   * Human label of that area. The list used to print the id itself, so one column
   * showed four shapes side by side — `balaton-north`, `Balaton`, `bs`, `_test`
   * (Elek FK-003). Ids with no `region` row keep their raw text, flagged by
   * `regionKnown:false` so the view can say "nincs besorolás" instead of passing a
   * developer identifier off as a place name.
   */
  readonly regionLabel: string;
  readonly regionKnown: boolean;
  /** When the scrape recorded this player (ISO) — the list's default order. */
  readonly surveyedAt: string;
  /** ISO-2 country code from the scrape (raw.country), null if the scrape had none. */
  readonly country: string | null;
  /** City/locality from the scrape (raw.city), null if the scrape had none. */
  readonly city: string | null;
  /** Real property photos available (Places) — the key mock-readiness signal. */
  readonly photos: number;
  /** Street View baseline shot available (fallback hero). */
  readonly streetView: boolean;
  /** Total gathered images (Places + site + Street View). */
  readonly material: number;
  /** Best reachable outreach channel: email | sms | voice | none. */
  readonly contact: string;
  readonly lifecycle: string;
  /**
   * The mock the MOCK column stands for — the STRONGEST state among the lead's mocks
   * (`pickShownMock`), not the newest one. `byStatus` counts every mock of the lead, so
   * the cell can say what else exists ("4 mockból: 1 jóváhagyva, 3 elutasítva").
   */
  readonly mockArtifact: { id: string; status: string; byStatus?: Readonly<Record<string, number>> } | null;
  /**
   * FIRST outreach to any prospect of this lead, on ANY channel (`prospect.sent_at`, the
   * first-touch stamp — e-mail, SMS or MMS), ISO; null when nothing went out yet.
   */
  readonly outreachSentAt: string | null;
  /** The channels that carried it — read from the per-channel stamps (ADR-0082/0083),
   *  in the fixed order email → sms → mms; empty when only `sent_at` is set. */
  readonly outreachChannels: readonly SentChannel[];
  /** ADR-0386: trial / subscription / bookings — the badge under the name and the filter row. */
  readonly client?: LeadClientSummary | null;
}

/** What the list needs of the client state (`loadLeadClients`, without the booking rows). */
export interface LeadClientSummary {
  readonly kind: ClientKind | null;
  readonly daysLeft: number | null;
  /** ADR-0425: the trial day when the owner has not logged in from day 4 on (red badge), else null. */
  readonly noLoginDay?: number | null;
  readonly bookingTotal: number;
  readonly bookingPending: number;
}

export interface LeadDetail {
  readonly id: string;
  readonly name: string;
  readonly qualification: string | null;
  /** Lifecycle state (PROCESS.md); 'disqualified' = operator ruled it out. */
  readonly lifecycle: string;
  readonly matchConfidence: number | null;
  readonly address: string | null;
  /** Scrape-area id the lead came from — machine-side, NEVER a surface label. */
  readonly region: string;
  /**
   * Human label of that area, and whether a `region` record backs it — the SAME two
   * fields the list carries (`LeadListRow.regionLabel`/`regionKnown`).
   *
   * ⛔ WHY THE DETAIL PAGE NEEDS THEM TOO: ADR-0143 fixed the lead LIST and declared the
   * class closed, but `getLead()` kept returning only the raw id, so the lead PAGE went
   * on printing the scrape key under a "Régió" heading (Elek FK-003b L15).
   *
   * Measured on the dev corpus, and it is worse than "the 3 unclassified areas leak":
   * ALL 595 lead pages printed a raw key, because the page never looked at `region.label`
   * at all. So the source fix of ADR-0143 ① — relabelling `balaton-north` to the truthful
   * "Balaton" — NEVER REACHED THIS PAGE: a Balatonlelle lead (SOUTH shore) still had
   * "balaton-north" on its own page, which is the very false claim the ADR retired.
   * One meaning must not have two implementations — so the page reads the same resolution.
   */
  readonly regionLabel: string;
  readonly regionKnown: boolean;
  /** Mikor vette fel a gyűjtés ezt a szereplőt (ISO). A munkamenet-sáv első állomása
   *  ebből mond dátumot — a jóváhagyott terv ① szerint állomás nem állhat dátum nélkül. */
  readonly surveyedAt: string;
  readonly raw: Record<string, unknown>;
  readonly provenance: {
    readonly field: string;
    readonly value: string | null;
    readonly source: string;
    readonly confidence: number | null;
  }[];
  readonly artifacts: ArtifactView[];
  /** A legutóbbi mock fotóinak nyitókép-ítélete, query nélküli URL-kulcson (0060).
   *  Enélkül a panel csak sorrendet mutatna, indoklás nélkül — a jóváhagyott terv
   *  viszont KÖTI, hogy az operátor lássa, MIÉRT került előre vagy hátra egy kép. */
  readonly heroScores: Record<string, { subject: string; score: number; reason: string }>;
  /** Az operátor saját nyitókép-választása erre a leadre (0061), ha van. */
  readonly heroPin: { url: string; actor: string } | null;
  /** ADR-0405: the lead's row on the automatic outreach go list, if any. */
  readonly dispatch?: { artifactId: string; status: string; note: string | null; queuedBy: string } | null;
  /** True when any prospect of this lead was already contacted (no first contact again). */
  readonly contacted?: boolean;
}

/** Filter + sort options for the lead list (from the console query string). */
/** Column filters. The categorical ones are MULTI-select: an empty array means
 *  "no filter on this column", otherwise the row must match ANY listed value. */
export interface LeadQuery {
  sort?: string;
  dir?: "asc" | "desc";
  /** "1" → show the disqualified ones INSTEAD of the active list. */
  disqualified?: string;
  /** Free-text search on the lead name (autocomplete in the header). */
  name?: string;
  region?: string[];
  country?: string[];
  city?: string[];
  qualification?: string[];
  contact?: string[];
  mock?: string[];
  minPhotos?: number;
  minMaterial?: number;
  /** ADR-0386: the filter row — próbázik / foglalás érkezett / előfizető / próba lejárt. */
  client?: string;
  /** Minimum portal-match confidence (0–1). A lead with NO portal hit never passes:
   *  its match cell is -1, so it cannot reach any positive threshold. */
  minMatch?: number;
  /** True when the DEFAULT filter was injected (no explicit query) — the view labels it
   *  so the operator knows why the list is pre-filtered, and the clear button clears it. */
  defaulted?: boolean;
  /** "?all=1" — the operator EXPLICITLY asked for the unfiltered list. Kept in the
   *  query so a view switch can carry it back; without it the default filter silently
   *  reappeared and the cleared state was lost (Elek FK-003, 2026-09-11). */
  all?: boolean;
  /** Lead-állomány card number (`<cat>.<col>`, leadStock.ts) — the list shows exactly those leads. */
  stock?: string;
  /** The card's period chip the number was read in (today | 7 | 30 | 0). */
  stockDays?: string;
  /** 1-based page of the match set (ADR-XXXX): the page holds LEAD_PAGE_SIZE rows; past the end → the last page. */
  page?: number;
}

/**
 * Rows per /leads page (ADR-XXXX, owner 2026-12-14 „javítsd azt is mert így használhatatlan”):
 * with ~90 000 leads the one-page list was a 26 MB document the browser could not open. Filters,
 * search and sort still run over the WHOLE stock on the server; only the rows sent are one page.
 */
export const LEAD_PAGE_SIZE = 100;

/**
 * The DEFAULT filter of a bare `/leads` (owner decree): the ACTIONABLE leads — no or
 * outdated website, and at least one gathered image. Single-sourced HERE so the list,
 * the dashboard chip and the guard cannot count three different things.
 *
 * ⚠️ `minMaterial`, not `minPhotos`: "at least one photo" must mean ANY gathered image,
 * not Places-only — a lead whose 13 photos all came from a portal profile shows
 * photos=0 and silently fell out of the default view (2026-09-05). The LABEL now says
 * "Anyag" because that is the column it reads (Elek FK-003, 2026-09-11).
 */
export function defaultLeadQuery(): LeadQuery {
  return { qualification: ["no_site", "outdated"], minMaterial: 1, defaulted: true };
}

/**
 * Elek IT P-1 (2026-10-14): the default list's row count in ONE query — what the dashboard chip
 * links to. The SAME predicate as `defaultLeadQuery()` through `buildLeadListResult`: not
 * disqualified, qualification no_site/outdated, material (`raw.material.totalImages`, a number)
 * at least 1. Held equal to `listLeadPage(defaultLeadQuery()).counts.matching` by
 * scripts/lead-count-parity-check.mts — if the default filter changes, that guard goes red.
 */
export async function countWorkableLeads(): Promise<number> {
  const r = await db
    .selectFrom("lead")
    .innerJoin("scrape_run", "scrape_run.id", "lead.scrape_run_id")
    .innerJoin("scraper_definition", "scraper_definition.id", "scrape_run.scraper_definition_id")
    .select(db.fn.countAll<string>().as("n"))
    // `is distinct from`: a NULL lifecycle is active in the list (String(null) ≠ "disqualified").
    .where(sql<boolean>`lead.lifecycle_status is distinct from 'disqualified'`)
    .where("lead.qualification", "in", ["no_site", "outdated"])
    .where(
      sql<boolean>`(case when jsonb_typeof(lead.raw->'material'->'totalImages') = 'number'
        then (lead.raw->'material'->>'totalImages')::numeric else 0 end) >= 1`,
    )
    .executeTakeFirstOrThrow();
  return Number(r.n);
}

/**
 * Named row counts behind the lead list. Every number the console prints about leads
 * comes from HERE — five unreconciled totals used to sit on two screens (267 / 595 /
 * 260 / 593 / 2) with nothing saying what each one counted (Elek FK-003, 2026-09-11).
 */
export interface LeadCounts {
  /** Rows matching the CURRENT query (before paging). */
  readonly matching: number;
  /** Every lead not ruled out — the pool the active list filters. */
  readonly active: number;
  /** Leads the operator ruled out (hidden from the working list, not deleted). */
  readonly disqualified: number;
  /** Every scraped player, both lists together. */
  readonly all: number;
}

export interface LeadListResult {
  /**
   * The rows of the asked page (ADR-XXXX overrides ADR-0188 ①): at most LEAD_PAGE_SIZE rows of
   * the sorted match set.
   */
  readonly rows: LeadListRow[];
  /** ADR-XXXX: the Hungarian collation rank of every distinct value of a text column over the whole
   *  row set (cached per snapshot) — the header filter's option list is ordered through it. */
  readonly textRank?: (key: string) => ReadonlyMap<string, number>;
  /** The page the rows are (1-based, clamped into 1..pageCount), its size and the page count (≥ 1). */
  readonly paging: { readonly page: number; readonly pageSize: number; readonly pageCount: number };
  /** Every matching row — the header filters build their live option counts on this. */
  readonly matched: LeadListRow[];
  readonly counts: LeadCounts;
  /** ADR-0386: leads per filter-row value, over the WHOLE active list (not the filtered rows). */
  readonly clientCounts?: Readonly<Record<ClientFilter, number>>;
}

/**
 * Leads with region, quality signals (photos/material/contact) and latest artifact
 * status. Filtered + sorted per the query (small volume → done in JS). Default
 * order = newest first.
 */
export async function listLeads(q: LeadQuery = {}): Promise<LeadListRow[]> {
  return (await listLeadPage(q)).matched;
}

/** The lead list WITH its named counts. */
export async function listLeadPage(q: LeadQuery = {}, opts: { readonly snapshot?: boolean } = {}): Promise<LeadListResult> {
  const all = opts.snapshot ? await swr(LEAD_ROWS_SNAPSHOT_KEY, LEAD_ROWS_TTL_MS, allLeadRows) : await allLeadRows();
  if (q.stock) {
    const ids = await leadStockIds(q.stock, q.stockDays ?? "0");
    if (ids) return buildLeadListResult(all.filter((r) => ids.has(r.id)), q);
  }
  return buildLeadListResult(all, q);
}

/**
 * The /leads page reads its rows from a background snapshot (`snapshot: true`; owner 2026-12-14
 * „strukturálisan szar valami”): reading every lead (15 000 rows) took 3,2 s in production on every
 * list click. The list's thread keeps the rows ≤ LEAD_ROWS_TTL_MS old (swrCache.ts refresher), and any
 * console WRITE drops them (leadListPool.invalidateLeadRows) — the list after an action is read fresh,
 * so an operator never sees a lead in the state it had before their own click. The filter, the sort
 * and the stock selection run on every request.
 */
export const LEAD_ROWS_SNAPSHOT_KEY = "leads.rows";
const LEAD_ROWS_TTL_MS = 60_000;

/** Every lead as a list row (read-only, query-independent). */
async function allLeadRows(): Promise<LeadListRow[]> {
  const leads = await db
    .selectFrom("lead")
    .innerJoin("scrape_run", "scrape_run.id", "lead.scrape_run_id")
    .innerJoin(
      "scraper_definition",
      "scraper_definition.id",
      "scrape_run.scraper_definition_id",
    )
    .select([
      "lead.id as id",
      "lead.name as name",
      "lead.qualification as qualification",
      "lead.match_confidence as matchConfidence",
      "lead.lifecycle_status as lifecycle",
      "scraper_definition.region as region",
      // The survey stamp comes as the ISO text toIso() would print (UTC, milliseconds truncated —
      // checked equal on all 44 989 leads of a production copy, 2026-11-29): building a JS Date
      // for every lead and printing it back was ~0.6 s of the console's one thread per list load.
      sql<string>`to_char(lead.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`.as("surveyedAt"),
      // Elek IT P-1 (2026-10-14): the list read the WHOLE scrape payload of ~9000 leads to use
      // seven fields of it. Only those travel now — same keys, absent where absent (strip_nulls),
      // so the mapping below is unchanged.
      sql<Record<string, unknown>>`jsonb_strip_nulls(jsonb_build_object(
        'material', jsonb_build_object(
          'placesPhotos', lead.raw->'material'->'placesPhotos',
          'totalImages', lead.raw->'material'->'totalImages',
          'streetView', lead.raw->'material'->'streetView'),
        'contactChannel', lead.raw->'contactChannel',
        'photoCount', lead.raw->'photoCount',
        'country', lead.raw->'country',
        'city', lead.raw->'city'))`.as("raw"),
    ])
    .orderBy("lead.created_at", "desc")
    .execute();

  // generated_at orders the rows but is not read: selecting it made pg build a Date for every
  // mock of the stock (~25 000) on each list load (owner 2026-11-29 „rohadt lassú”).
  const artifacts = await db
    .selectFrom("mock_artifact")
    .select(["id", "lead_id", "status"])
    .orderBy("generated_at", "desc")
    .execute();
  // Grouped newest-first (the query order), then summarised per lead: the shown mock is
  // the strongest state, not the newest row (`pickShownMock`).
  const artifactsByLead = new Map<string, { id: string; status: string }[]>();
  for (const a of artifacts) {
    const list = artifactsByLead.get(a.lead_id) ?? [];
    list.push({ id: a.id, status: a.status });
    artifactsByLead.set(a.lead_id, list);
  }
  const mockByLead = new Map<string, NonNullable<LeadListRow["mockArtifact"]>>();
  for (const [leadId, list] of artifactsByLead) {
    const sum = summariseMocks(list);
    if (sum) mockByLead.set(leadId, { ...sum.shown, byStatus: sum.byStatus });
  }

  // Outreach-sent marker for the list: did ANY channel reach any prospect of the lead.
  // `sent_at` is the first touch on any channel (not the e-mail stamp), so the mark and
  // its legend say "bármelyik csatornán"; the channel list comes from the per-channel stamps.
  const sentRows = await db
    .selectFrom("prospect")
    .select(["lead_id", "sent_at", "email_sent_at", "sms_sent_at", "mms_sent_at"])
    .where("sent_at", "is not", null)
    .execute();
  const sentByLead = new Map<string, string>();
  const channelsByLead = new Map<string, Set<SentChannel>>();
  for (const s of sentRows) {
    if (!s.sent_at) continue;
    const at = toIso(s.sent_at);
    const prev = sentByLead.get(s.lead_id);
    if (!prev || at < prev) sentByLead.set(s.lead_id, at);
    const ch = channelsByLead.get(s.lead_id) ?? new Set<SentChannel>();
    if (s.email_sent_at) ch.add("email");
    if (s.sms_sent_at) ch.add("sms");
    if (s.mms_sent_at) ch.add("mms");
    channelsByLead.set(s.lead_id, ch);
  }
  const CHANNEL_ORDER: readonly SentChannel[] = ["email", "sms", "mms"];

  // ADR-0386: trial / subscription / booking counts per lead (badge + filter row).
  const clients = await loadLeadClients();

  // Scrape-area labels: the list shows the human name of the area, not its id.
  const areaLabels = new Map(
    (await db.selectFrom("region").select(["id", "label"]).execute()).map((a) => [
      String(a.id),
      String(a.label),
    ]),
  );

  const all: LeadListRow[] = leads.map((l) => {
    const raw = (l.raw ?? {}) as {
      material?: {
        placesPhotos?: number;
        totalImages?: number;
        streetView?: boolean;
      };
      contactChannel?: string;
      photoCount?: number;
      country?: string;
      city?: string;
    };
    const mat = raw.material ?? {};
    const areaLabel = areaLabels.get(String(l.region));
    return {
      id: l.id,
      name: l.name,
      qualification: l.qualification,
      matchConfidence: l.matchConfidence,
      region: l.region,
      regionLabel: areaLabel ?? String(l.region),
      regionKnown: areaLabel !== undefined,
      surveyedAt: toIso(l.surveyedAt),
      country: normalizeCountry(raw.country),
      city: raw.city ?? null,
      photos: mat.placesPhotos ?? raw.photoCount ?? 0,
      streetView: Boolean(mat.streetView),
      material: mat.totalImages ?? 0,
      contact: raw.contactChannel ?? "none",
      lifecycle: String(l.lifecycle),
      mockArtifact: mockByLead.get(l.id) ?? null,
      outreachSentAt: sentByLead.get(l.id) ?? null,
      outreachChannels: CHANNEL_ORDER.filter((c) => channelsByLead.get(l.id)?.has(c)),
      client: (() => {
        const c = clients.get(l.id);
        return c
          ? {
              kind: c.kind,
              daysLeft: c.trial?.daysLeft ?? null,
              noLoginDay: trialNoLogin(c.trial) ? c.trial!.day : null,
              bookingTotal: c.bookingTotal,
              bookingPending: c.bookingPending,
            }
          : null;
      })(),
    };
  });
  return all;
}

/**
 * The two mock queues of the ACTIVE lead list, counted per LEAD (navigation + CRM widget):
 * awaiting approval (`?mock=generated`) and approved-but-not-sent (`?mock=approved_unsent`).
 *
 * ⛔ Same pool and same predicates as `listLeadPage` + the MOCK column tags — the same
 * inner joins, disqualified leads left out, the shown mock picked by `pickShownMock`, the
 * sent mark read from `prospect.sent_at` — so the number beside the link and the list it
 * opens cannot disagree. Lean on purpose (no `lead.raw`): it runs on every console request
 * behind the nav-count cache.
 */
export async function countMockQueues(): Promise<{ awaitingApproval: number; approvedUnsent: number }> {
  const [leads, artifacts, sent] = await Promise.all([
    db
      .selectFrom("lead")
      .innerJoin("scrape_run", "scrape_run.id", "lead.scrape_run_id")
      .innerJoin("scraper_definition", "scraper_definition.id", "scrape_run.scraper_definition_id")
      .select(["lead.id as id"])
      .where("lead.lifecycle_status", "!=", "disqualified")
      .execute(),
    db.selectFrom("mock_artifact").select(["lead_id", "status"]).execute(),
    db.selectFrom("prospect").select(["lead_id"]).where("sent_at", "is not", null).distinct().execute(),
  ]);
  const byLead = new Map<string, { status: string }[]>();
  for (const a of artifacts) {
    const list = byLead.get(a.lead_id) ?? [];
    list.push({ status: a.status });
    byLead.set(a.lead_id, list);
  }
  const sentLeads = new Set(sent.map((s) => s.lead_id));
  let awaitingApproval = 0;
  let approvedUnsent = 0;
  for (const l of leads) {
    const shown = pickShownMock(byLead.get(l.id) ?? []);
    const row = { mockArtifact: shown, outreachSentAt: sentLeads.has(l.id) ? "sent" : null };
    if (isAwaitingApproval(row)) awaitingApproval++;
    if (isApprovedUnsent(row)) approvedUnsent++;
  }
  return { awaitingApproval, approvedUnsent };
}

/**
 * Filter + sort a loaded row set. Pure (no DB), because the label guard must be able to
 * run the REAL selection on a fixture it controls — a guard that reimplements the logic
 * it checks proves nothing.
 *
 * ⛔ NINCS LAPOZÁS (ADR-0188, tulajdonosi rendelet 2026-09-19). A korábbi 50-es lapozó
 * darabokra vágta a döntési készletet, és a „hányadik lapon vagyok" állapot minden
 * szűrő-linkben utazott. A lista a TELJES találati halmazt adja vissza; a képernyőn a
 * fejléc tapad, nem a lapozó szervezi a görgetést.
 */
/** Per row-set (the snapshot array) and column: every distinct text sort key → its collation rank. */
const TEXT_RANKS = new WeakMap<LeadListRow[], Map<string, Map<string, number>>>();
function textRanks(all: LeadListRow[], key: string): Map<string, number> {
  let byCol = TEXT_RANKS.get(all);
  if (!byCol) TEXT_RANKS.set(all, (byCol = new Map()));
  let rank = byCol.get(key);
  if (!rank) {
    const uniq = [...new Set(all.map((r) => String(sortCell(r, key))))].sort(compareSortKeys);
    rank = new Map();
    for (let i = 0; i < uniq.length; i++) {
      rank.set(uniq[i], i > 0 && compareSortKeys(uniq[i - 1], uniq[i]) === 0 ? rank.get(uniq[i - 1])! : i);
    }
    byCol.set(key, rank);
  }
  return rank;
}

export function buildLeadListResult(all: LeadListRow[], q: LeadQuery = {}): LeadListResult {
  // Disqualified leads are hidden from the working list by default — they are
  // ruled out, not deleted, and stay reachable behind the filter.
  const disqualified = all.filter((r) => r.lifecycle === "disqualified");
  const active = all.filter((r) => r.lifecycle !== "disqualified");
  const pool = q.disqualified === "1" ? disqualified : active;

  // Column filters — every one of them from the registry, so the predicate and the
  // label the view prints about it read the SAME column cell.
  let rows = applyLeadFilters(pool, q);
  // ADR-0386: the filter row (one value at a time) — the same rule as the badge.
  if (isClientFilter(q.client)) {
    const f = q.client;
    rows = rows.filter((r) => passesClientFilter(r.client, f));
  }
  const clientCounts = Object.fromEntries(
    CLIENT_FILTERS.map((f) => [f, pool.filter((r) => passesClientFilter(r.client, f)).length]),
  ) as Record<ClientFilter, number>;

  // Sort. ALWAYS explicit, even with nothing in the query: the default order is
  // "legutóbb felmért elöl", and while that lived only in the DB `order by`, the page
  // could name it in a sentence but no column could show it (Elek FK-003 Z1). Now the
  // same `effectiveLeadSort()` that orders the rows also lights up the header, so the
  // claim and the arrangement cannot drift apart.
  // Hungarian collation, never `<`/`>`: code-point order files every accent-initial
  // value after "Z" (see compareSortKeys).
  {
    const s = effectiveLeadSort(q);
    const d = s.dir === "asc" ? 1 : -1;
    // ADR-XXXX: the sort runs on every page request over the whole stock (~90 000 rows). Each row's
    // key is read once; a TEXT column is ordered through the rank of its value among the DISTINCT
    // values of the whole snapshot (`textRanks`, computed once per snapshot and column): Hungarian
    // collation of 16 000 settlements is ~0,3 s, and ~1,6 million collator compares per request
    // were ~1 s. Values the collator calls equal share a rank, so the order is compareSortKeys'.
    const dec = rows.map((r, i) => ({ r, i, k: sortCell(r, s.key) }));
    if (dec.length && dec.every((x) => typeof x.k === "string")) {
      const rank = textRanks(all, s.key);
      const nk = dec.map((x) => ({ r: x.r, i: x.i, k: rank.get(x.k as string) ?? 0 }));
      nk.sort((a, b) => d * (a.k - b.k) || a.i - b.i);
      rows = nk.map((x) => x.r);
    } else {
      dec.sort((a, b) => d * compareSortKeys(a.k, b.k) || a.i - b.i);
      rows = dec.map((x) => x.r);
    }
  }

  // ADR-XXXX: one page of the sorted match set goes out; a page past the end shows the last one.
  const pageSize = LEAD_PAGE_SIZE;
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const asked = Number.isFinite(q.page) && (q.page as number) >= 1 ? Math.floor(q.page as number) : 1;
  const page = Math.min(asked, pageCount);

  return {
    rows: rows.slice((page - 1) * pageSize, page * pageSize),
    paging: { page, pageSize, pageCount },
    textRank: (key) => textRanks(all, key),
    matched: rows,
    clientCounts,
    counts: {
      matching: rows.length,
      active: active.length,
      disqualified: disqualified.length,
      all: all.length,
    },
  };
}

/** Full lead detail: fields, provenance and all artifacts with their decisions. */
export async function getLead(id: string): Promise<LeadDetail | null> {
  const lead = await db
    .selectFrom("lead")
    .innerJoin("scrape_run", "scrape_run.id", "lead.scrape_run_id")
    .innerJoin(
      "scraper_definition",
      "scraper_definition.id",
      "scrape_run.scraper_definition_id",
    )
    // LEFT join on purpose: a scrape definition may reference an area that has no
    // `region` record (measured: `bs`, `Balaton`, `_test`). An inner join would drop
    // those leads' pages entirely; a missing classification is a STATE to be named,
    // not a reason to hide the lead (ADR-0143 ③).
    .leftJoin("region", "region.id", "scraper_definition.region")
    .select([
      "lead.id as id",
      "lead.name as name",
      "lead.qualification as qualification",
      "lead.lifecycle_status as lifecycle",
      "lead.match_confidence as matchConfidence",
      "lead.address as address",
      "lead.raw as raw",
      // ⛔ A MUNKAMENET-SÁV ELSŐ ÁLLOMÁSA („Begyűjtve”) VALÓDI DÁTUMOT mond — a
      // jóváhagyott terv ① kiköti, hogy minden állomás vagy dátumot ír, vagy „még nem”-et.
      // A listának ez eddig is megvolt (`LeadListRow.surveyedAt`), a lead-lapnak nem; egy
      // kitalált vagy elhagyott dátum ugyanaz a hibaosztály, mint a néma gondolatjel.
      "lead.created_at as surveyedAt",
      "scraper_definition.region as region",
      "region.label as areaLabel",
    ])
    .where("lead.id", "=", id)
    .executeTakeFirst();
  if (!lead) return null;

  const provenance = await db
    .selectFrom("lead_provenance")
    .select(["field", "value", "source", "confidence"])
    .where("lead_id", "=", id)
    .orderBy("observed_at", "asc")
    .execute();

  const artifactRows = await db
    .selectFrom("mock_artifact")
    .select(["id", "status", "path", "inputs", "generated_at"])
    .where("lead_id", "=", id)
    .orderBy("generated_at", "desc")
    .execute();

  // Only query decisions when there are artifacts — an empty IN () list would
  // pass '' to a uuid column and error (22P02).
  const decisionRows = artifactRows.length
    ? await db
        .selectFrom("curator_decision")
        .select([
          "mock_artifact_id",
          "decision",
          "notes",
          "decided_by",
          "decided_at",
        ])
        .where(
          "mock_artifact_id",
          "in",
          artifactRows.map((a) => a.id),
        )
        .orderBy("decided_at", "desc")
        .execute()
    : [];

  const artifacts: ArtifactView[] = artifactRows.map((a) => ({
    id: a.id,
    status: a.status,
    path: a.path,
    inputs: a.inputs,
    generatedAt: toIso(a.generated_at),
    decisions: decisionRows
      .filter((d) => d.mock_artifact_id === a.id)
      .map((d) => ({
        decision: d.decision,
        notes: d.notes,
        decidedBy: d.decided_by,
        decidedAt: toIso(d.decided_at),
      })),
  }));

  // A legfrissebb mock fotóinak ítélete + az operátor saját választása. Egy lekérdezés,
  // csak a ténylegesen megjelenített képekre — a cache-tábla globális, a panel nem az.
  const latestPhotos = (() => {
    const inputs = (artifacts[0]?.inputs ?? {}) as { siteData?: { photos?: { url?: string }[] } };
    return (inputs.siteData?.photos ?? []).map((p) => p.url ?? "").filter(Boolean);
  })();
  const scoreRows = latestPhotos.length
    ? await db
        .selectFrom("photo_hero_score")
        .select(["url_key", "subject", "score", "reason"])
        .where("url_key", "in", [...new Set(latestPhotos.map(photoUrlKey))])
        .execute()
    : [];
  const heroScores: Record<string, { subject: string; score: number; reason: string }> = {};
  for (const r of scoreRows) {
    heroScores[r.url_key] = { subject: r.subject, score: r.score, reason: r.reason ?? "" };
  }
  const heroPin = await getHeroPin(id);
  const dispatchRow = await db
    .selectFrom("outreach_dispatch")
    .select(["artifact_id", "status", "note", "queued_by"])
    .where("lead_id", "=", id)
    .executeTakeFirst();
  const contactedRow = await db
    .selectFrom("prospect")
    .select("id")
    .where("lead_id", "=", id)
    .where((eb) =>
      eb.or([
        eb("sent_at", "is not", null),
        eb("email_sent_at", "is not", null),
        eb("mms_sent_at", "is not", null),
        eb("sms_sent_at", "is not", null),
      ]),
    )
    .executeTakeFirst();

  return {
    id: lead.id,
    name: lead.name,
    qualification: lead.qualification,
    lifecycle: String(lead.lifecycle),
    matchConfidence: lead.matchConfidence,
    address: lead.address,
    region: lead.region,
    // Same resolution as the list (`regionLabel`/`regionKnown` above): the label when a
    // `region` record backs the area, `regionKnown:false` otherwise — and then the raw
    // id travels only so the view can put it in a tooltip, never in a label.
    regionLabel: lead.areaLabel ?? String(lead.region),
    regionKnown: lead.areaLabel != null,
    surveyedAt: toIso(lead.surveyedAt),
    raw: lead.raw,
    provenance,
    artifacts,
    heroScores,
    heroPin,
    dispatch: dispatchRow
      ? { artifactId: dispatchRow.artifact_id, status: dispatchRow.status, note: dispatchRow.note, queuedBy: dispatchRow.queued_by }
      : null,
    contacted: Boolean(contactedRow),
  };
}

/**
 * Curation gate (A2): record the decision and reflect it on the artifact status.
 * approve → 'approved', reject → 'rejected'.
 *
 * ⛔ MÉRT HIBA (2026-09-11, Elek FK-003b ⑤): EGY leaden KÉT „approved" mock állt
 * egyszerre. A jóváhagyás eddig csak a saját sorát írta át, a korábbit nem — pedig a
 * lap fejléce, a nyitókép-panel és a megkeresés mind „a jóváhagyott mock" EGYES
 * számban gondolkodik, és `active[0]`-t vesz. Két approved mellett tehát a képernyő
 * egy tetszőlegesen kiválasztott mockot nevezett „A" jóváhagyottnak — a kurátor meg
 * nem tudhatta, melyiket küldi ki a megkeresés.
 *
 * Jóváhagyáskor ezért a lead TÖBBI approved mockja visszakerül `generated`-be:
 * „legenerálva, de nem ez a jóváhagyott". A visszaminősítés is DÖNTÉS, tehát
 * naplózódik (`curator_decision`, `superseded_by` jegyzettel) — a némán átírt státusz
 * ugyanaz a hiba lenne kisebben.
 *
 * ⚠️ AMIT SOHA NEM ÍR ÁT: amit MÁR KIKÜLDTÜNK. Amit megajánlottunk, az áll (§I) — a
 * fölérendelés a saját fiókunk rendrakása, nem avatkozhat bele abba, amit a lead lát.
 * A mérce a `prospect.sent_at`, nem a prospect-sor létezése: mérve (2026-09-11) mindkét
 * duplikátum alatt ült egy prospect-sor, de egyik sem ment ki — egy meg nem írt levél
 * nem „megajánlott ajánlat". Ugyanez a mérce él az `isArtifactDeletable`-ben.
 *
 * @returns hány korábbi jóváhagyott mock lett fölérendelve (a felület kimondja)
 */
export async function curateArtifact(
  artifactId: string,
  decision: "approve" | "reject",
  notes?: string,
  decidedBy = "console",
): Promise<{ superseded: number }> {
  return db.transaction().execute(async (trx) => {
    await trx
      .insertInto("curator_decision")
      .values({
        mock_artifact_id: artifactId,
        decision,
        notes: notes ?? null,
        decided_by: decidedBy,
      })
      .execute();
    await trx
      .updateTable("mock_artifact")
      .set({ status: decision === "approve" ? "approved" : "rejected" })
      .where("id", "=", artifactId)
      .execute();
    if (decision !== "approve") return { superseded: 0 };

    const row = await trx
      .selectFrom("mock_artifact")
      .select("lead_id")
      .where("id", "=", artifactId)
      .executeTakeFirst();
    if (!row) return { superseded: 0 };

    const stale = await trx
      .selectFrom("mock_artifact")
      .select("id")
      .where("lead_id", "=", row.lead_id)
      .where("id", "!=", artifactId)
      .where("status", "=", "approved")
      // §I: a MÁR KIKÜLDÖTT mock mögött élő ajánlat van — azt nem minősítjük vissza.
      .where(({ not, exists, selectFrom }) =>
        not(
          exists(
            selectFrom("prospect")
              .select("prospect.id")
              .whereRef("prospect.mock_artifact_id", "=", "mock_artifact.id")
              .where("prospect.sent_at", "is not", null),
          ),
        ),
      )
      .execute();
    if (!stale.length) return { superseded: 0 };

    const ids = stale.map((s) => s.id);
    await trx
      .insertInto("curator_decision")
      .values(
        ids.map((id) => ({
          mock_artifact_id: id,
          decision: "reject" as const,
          notes: `superseded_by:${artifactId}`,
          // The approver's own act took the old approval away — same name (lead-lastedit ⑤).
          decided_by: decidedBy,
        })),
      )
      .execute();
    await trx
      .updateTable("mock_artifact")
      .set({ status: "generated" })
      .where("id", "in", ids)
      .execute();
    return { superseded: ids.length };
  });
}

/**
 * A VEVŐ RENDELÉSE MAGA A JÓVÁHAGYÁS (tulajdonosi döntés, 2026-09-13).
 *
 * A kurátori kapu azt őrzi, hogy MIT KÜLDÜNK KI — mire a vevő a konfigurátorban a
 * számlázási adatait begépeli és a fizetés-gombot megnyomja, ezt a szerepét már
 * betöltötte: a vevő a saját szemével látta azt a mockot, és pont azt kérte.
 * Ha ilyenkor a `requestPayment` fulfilment-kapuja (payment/service.ts) megtagadja a
 * pay-linket, a vevő NÉMA ZSÁKUTCÁT kap, pénzzel a kezében — mérve 2026-09-13:
 * 3 beküldött `initial` rendelés ült egyetlen payment-sor nélkül, mind `generated`
 * mockon, és a képernyő közben e-mailt ígért, amit egyetlen kódsor sem küld ki.
 *
 * ⛔ A 'rejected' státuszt NEM írja felül: az a kurátor KIMONDOTT nemje a TARTALOMRA
 * (pl. §B.17 ténysértés). Egy visszautasított mockot élesíteni annyi lenne, mint a
 * hibát a mockból a vevő éles honlapjára emelni. Az az ág marad megtagadva — de nem
 * némán: a hívó riasztja az operátort és igazat mond a vevőnek.
 *
 * A fölérendelés/naplózás ugyanazon az EGY úton fut (`curateArtifact`), hogy a
 * „egy leaden egy jóváhagyott mock" invariáns ne kapjon második, eltérő példányt.
 *
 * @returns `promoted`: történt-e emelés; `status`: a művelet ELŐTTI státusz
 */
export async function approveArtifactForBuyerOrder(
  artifactId: string,
  orderIntentId: string,
): Promise<{ promoted: boolean; status: string | null }> {
  const row = await db
    .selectFrom("mock_artifact")
    .select("status")
    .where("id", "=", artifactId)
    .executeTakeFirst();
  const status = row?.status ?? null;
  if (status !== "generated") return { promoted: false, status };
  await curateArtifact(
    artifactId,
    "approve",
    `buyer_order:${orderIntentId}`,
    "buyer_order",
  );
  return { promoted: true, status };
}

/**
 * Site states that make a mock UNdeletable: the public, payment-gated go-live and
 * everything downstream of it. A 'provisioned'/'draft' site is only a PRIVATE preview
 * (not sent, not paid, not public) and does NOT protect the mock — the owner ruled it
 * deletable together with its preview (2026-08-29). 'live' onward is a real customer.
 */
const LIVE_SITE_STATES = ["live", "suspended", "deactivated"] as const;

/**
 * An approved mock is DELETABLE only while it is still house-side: it has NOT been
 * sent to the lead (no prospect with a real send timestamp) and it does NOT back a
 * PUBLICLY LIVE site (payment-gated go-live). A private preview (provisioned/draft)
 * is fine — deleting the mock tears that preview down too (see deleteArtifact). Once
 * the lead has seen it (§I no bait-and-switch) or it is publicly live, it is a
 * committed artifact and must not vanish.
 */
export async function isArtifactDeletable(artifactId: string): Promise<boolean> {
  const a = await db
    .selectFrom("mock_artifact")
    .select("status")
    .where("id", "=", artifactId)
    .executeTakeFirst();
  if (!a || a.status !== "approved") return false;
  const sent = await db
    .selectFrom("prospect")
    .select("id")
    .where("mock_artifact_id", "=", artifactId)
    .where("sent_at", "is not", null)
    .executeTakeFirst();
  if (sent) return false;
  // …nor as an ALTERNATIVE plan under a link that was already offered (plan-tabs; jog/
  // provenance-őr FLAG 2026-09-23): the prospect_variant row would cascade away with the
  // mock, and a letter that said "mindhármat" would open onto two. "Offered" is ANY
  // channel's claim — the same predicate that locks the plan set (isPlanSetOffered).
  const offeredAlt = await db
    .selectFrom("prospect_variant")
    .innerJoin("prospect", "prospect.id", "prospect_variant.prospect_id")
    .select("prospect.id")
    .where("prospect_variant.mock_artifact_id", "=", artifactId)
    .where((eb) =>
      eb.or([
        eb("prospect.sent_at", "is not", null),
        eb("prospect.email_sent_at", "is not", null),
        eb("prospect.sms_sent_at", "is not", null),
        eb("prospect.mms_sent_at", "is not", null),
      ]),
    )
    .executeTakeFirst();
  if (offeredAlt) return false;
  const live = await db
    .selectFrom("site")
    .select("id")
    .where("source_artifact_id", "=", artifactId)
    .where("status", "in", LIVE_SITE_STATES)
    .executeTakeFirst();
  return !live;
}

/**
 * Hard-delete an approved-but-not-yet-sent mock: the DB row (curator_decision
 * cascades), any un-sent prospect shells hanging off it (so no orphan token is
 * left behind), the PRIVATE PREVIEW it may have been provisioned into (the tenant —
 * cascading its site + module entitlements — since an unsent/unpaid preview is thrown
 * away with the mock, owner decree 2026-08-29), and the rendered HTML file on disk.
 * Guarded by isArtifactDeletable server-side — the UI button is a convenience, not the
 * gate. Returns false (a no-op) if the artifact is not in a deletable state.
 */
export async function deleteArtifact(artifactId: string): Promise<boolean> {
  if (!(await isArtifactDeletable(artifactId))) return false;
  const a = await db
    .selectFrom("mock_artifact")
    .select("path")
    .where("id", "=", artifactId)
    .executeTakeFirst();
  // Private-preview tenants provisioned from this mock (the guard already proved none
  // is publicly live). Capture the tenant ids BEFORE the mock goes (site→mock is SET
  // NULL, so the link would vanish); deleting the tenant cascades its site + entitlements.
  const previewTenants = await db
    .selectFrom("site")
    .select("tenant_id")
    .where("source_artifact_id", "=", artifactId)
    .execute();
  await db.transaction().execute(async (trx) => {
    for (const t of previewTenants) {
      await trx.deleteFrom("tenant").where("id", "=", t.tenant_id).execute();
    }
    // Only un-sent prospects can exist here (the guard rejected any sent one);
    // remove them so the ON DELETE SET NULL does not leave a dangling token.
    await trx.deleteFrom("prospect").where("mock_artifact_id", "=", artifactId).execute();
    await trx.deleteFrom("mock_artifact").where("id", "=", artifactId).execute();
  });
  // Best-effort file cleanup — the row is already gone; a missing/locked file
  // must not surface as an error to the operator.
  if (a?.path) await unlink(a.path).catch(() => {});
  return true;
}

/** Curator-editable lead contact/reachability fields (ADR-0029). The engine reads these off
 *  the lead's `raw` payload (loadLead → QualifiedLead), so correcting/adding them here flows
 *  straight into the next generation. Any field may be added (was missing) OR corrected. */
export interface LeadEdits {
  readonly name?: string;
  readonly phone?: string;
  /** The lead's e-mail addresses, PRIMARY FIRST (ADR-0321): [0] → `raw.email`, the rest →
   *  `raw.otherEmails`. An empty list clears both; omitted = untouched. */
  readonly emails?: readonly string[];
  /** Where the curator SAW the primary address (a portal profile, the lodging's Facebook page, its own site):
   *  kept as a ledger row (source „curator”) the evidence runner reads (ADR-0539, coordinator 2026-12-04: 390 of
   *  418 unproven waiting addresses were curated with no source). Omitted / empty = no source. */
  readonly emailSource?: string;
  readonly website?: string;
  readonly address?: string;
  /** ISO-2 country (ADR-0040 facet) — also the list filter, so a fix here fixes both. */
  readonly country?: string;
  /** City/town. The GEO-ANCHOR of website verification, so correcting it here
   *  directly improves what the next re-enrich finds (see enrichPresence.geoTerms). */
  readonly city?: string;
  /** The owner's own public self-introduction (e.g. copied from their Facebook
   *  page's About), pasted by the curator. Facebook's robots.txt refuses machine
   *  reading, so the HAND is the legitimate route — and this prose is often the
   *  only place the property's real hooks live (Pitypang: "dézsázni a csillagos
   *  ég alatt"). Flows into generation as a SOURCED description (§B.17: the
   *  source is the owner's own published words). */
  readonly ownerIntro?: string;
}

/** A curator's source URL, when it is one (http/https, a host): else null. Pure. */
export function curatorSourceUrl(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  if (!t) return null;
  try {
    const u = new URL(t);
    return (u.protocol === "https:" || u.protocol === "http:") && u.hostname.includes(".") ? u.href : null;
  } catch {
    return null;
  }
}

/**
 * Does saving `next` as the lead's primary address need a source URL (saveLeadEdits)? Yes when it is a NEW primary —
 * not the current one, not empty (clearing claims nothing) — and nothing on the lead already shows where it was seen:
 * no ledger row with a source page or a Maps card for it, no stored contact evidence for it. Pure.
 */
export function primaryNeedsSource(raw: Record<string, unknown>, next: string | null | undefined): boolean {
  const e = (next ?? "").trim().toLowerCase();
  if (!e) return false;
  if (typeof raw.email === "string" && raw.email.trim().toLowerCase() === e) return false;
  const ev = raw.contactEvidence as { email?: string } | null | undefined;
  if (ev && typeof ev.email === "string" && ev.email.trim().toLowerCase() === e) return false;
  const ledger = Array.isArray(raw.contacts) ? (raw.contacts as Record<string, unknown>[]) : [];
  return !ledger.some(
    (c) =>
      c.kind === "email" &&
      c.accepted !== false &&
      String(c.value ?? "").trim().toLowerCase() === e &&
      (c.source === "places" || (typeof c.sourceUrl === "string" && c.sourceUrl.trim() !== "")),
  );
}

/**
 * Persist curator edits onto the lead (ADR-0029). Merges the provided fields into `raw`
 * (empty string = clear the field), keeps a one-time snapshot of the ORIGINAL scraped
 * contact under `raw.scrapedContact` for audit, and stamps `raw.curatorEditedAt`. The
 * lead's `address`/`name` columns are kept in sync so the list/detail header matches.
 * Non-destructive to the rest of the scrape payload. `now` is passed in (no Date in engine).
 *
 * ⛔ ALL-OR-NOTHING against the lead-contact rules (ADR-0316): a billing id in the
 * address or a non-ISO country refuses the WHOLE save and nothing is written — these
 * fields are printed on every mock and site, and a half-applied autofill is still a
 * stranger's data on the property's page.
 */
export async function saveLeadEdits(
  id: string,
  edits: LeadEdits,
  now: Date,
): Promise<{ readonly ok: true; readonly emailRefused?: "emailSource" } | { readonly ok: false; readonly problems: readonly string[] }> {
  const row = await db.selectFrom("lead").select(["raw", "name", "lat", "lng"]).where("id", "=", id).executeTakeFirst();
  if (!row) throw new Error(`no lead ${id}`);
  // The lead's name (as it will be stored) lets a hostel a town runs keep its own mailbox on the
  // town's domain (publicBodyMailbox.ts); the town clerk's mailbox is refused either way.
  const verdict = checkLeadContact({
    address: edits.address,
    country: edits.country,
    emails: edits.emails,
    name: edits.name?.trim() || row.name,
    // The lead's place: a town-named free mailbox of its own village is the town's (publicBodyMailbox ④).
    city: (row.raw as { city?: string | null } | null)?.city ?? null,
    lat: row.lat,
    lng: row.lng,
  });
  if (!verdict.ok) return { ok: false, problems: verdict.problems };
  const raw = { ...((row.raw ?? {}) as Record<string, unknown>) };

  // One-time audit snapshot of what the scrape originally had (before any curator edit).
  if (raw.scrapedContact === undefined) {
    raw.scrapedContact = {
      name: row.name,
      phone: raw.phone ?? null,
      email: raw.email ?? null,
      website: raw.website ?? null,
      address: raw.address ?? null,
      country: raw.country ?? null,
      city: raw.city ?? null,
    };
  }

  // Apply each provided field: a non-empty value sets it, an empty string clears it, and an
  // omitted field is left untouched (partial edits are fine).
  const apply = (key: Exclude<keyof LeadEdits, "emails">) => {
    const v = edits[key];
    if (v === undefined) return;
    const t = v.trim();
    if (t) raw[key] = t;
    else delete raw[key];
  };
  (["phone", "website", "address", "country", "city", "ownerIntro"] as const).forEach(apply);
  // E-mail list (ADR-0321): the primary stays in `raw.email` (every existing reader keeps
  // meaning "the" address), the rest go to `raw.otherEmails` — never the primary twice.
  // A NEW primary address needs the page the curator saw it on (emailSource; coordinator 2026-12-05: 359 of the 401
  // unproven waiting leads carried a curated address with no source, and nothing could ever prove them). Without one
  // the address is not written — every other field of the save is (emailRefused tells the caller).
  const src = curatorSourceUrl(edits.emailSource);
  const emailRefused = !!verdict.emails && !src && primaryNeedsSource(raw, verdict.emails[0]);
  if (verdict.emails && !emailRefused) {
    // A CHANGED list is a curator decision about e-mail — stamped, so a later re-enrich
    // never undoes it, not even a clearing on a lead the scrape never found an address for
    // (curatorEmail.ts). An untouched field is no decision: the gap stays fillable.
    if (JSON.stringify(verdict.emails) !== JSON.stringify(leadEmails(raw))) raw.emailCuratedAt = now.toISOString();
    // An address the save takes OFF the lead is revoked in the contact ledger (accepted: false + revokedAt): no
    // ledger reader (contact-discover-run) may put it back (coordinator 12-06: Apartman Škor's skorkomiza@ came back
    // two minutes after the clearing, „seenIn: contacts:curator”).
    {
      const kept = new Set(verdict.emails.map((e) => e.trim().toLowerCase()));
      const gone = new Set(leadEmails(raw).map((e) => e.trim().toLowerCase()).filter((e) => e && !kept.has(e)));
      if (gone.size && Array.isArray(raw.contacts)) {
        raw.contacts = (raw.contacts as Record<string, unknown>[]).map((c) =>
          c.kind === "email" && gone.has(String(c.value ?? "").trim().toLowerCase())
            ? { ...c, accepted: false, rejectedReason: "a kurátor levette a leadről", revokedAt: now.toISOString() }
            : c,
        );
      }
    }
    const [primary, ...rest] = verdict.emails;
    if (primary) raw.email = primary;
    else delete raw.email;
    if (rest.length) raw.otherEmails = rest;
    else delete raw.otherEmails;
  }
  // The curator's source of the primary address: a ledger row the evidence runner reads (curatorSourceEvidence).
  const primaryNow = typeof raw.email === "string" ? raw.email.trim().toLowerCase() : "";
  if (src && primaryNow) {
    const ledger = Array.isArray(raw.contacts) ? (raw.contacts as Record<string, unknown>[]) : [];
    const same = (c: Record<string, unknown>) =>
      c.kind === "email" && c.source === "curator" && String(c.value ?? "").trim().toLowerCase() === primaryNow && c.sourceUrl === src;
    if (!ledger.some(same)) {
      raw.contacts = [...ledger, { kind: "email", value: primaryNow, source: "curator", sourceUrl: src, accepted: true, firstSeen: now.toISOString() }];
    }
  }
  // ISO-2 is what the sources write and what the facet filter groups on.
  if (verdict.country) raw.country = verdict.country;
  else if (typeof raw.country === "string") raw.country = normalizeCountry(raw.country)?.toUpperCase() ?? raw.country;
  raw.curatorEditedAt = now.toISOString();

  // raw.name too: every generator reader takes the lead from raw (Fortuna, 2026-10-26).
  const nameEdit = edits.name?.trim();
  if (nameEdit) raw.name = nameEdit;
  // The contact channel follows the saved contact (HR dev-próba 2026-11-23: the colleague chain wrote 30
  // phone numbers through this form and every lead still listed „nincs” — the channel was computed only
  // at scrape time). Same rule as the scrape (enrichContact.resolveChannel), in the lead's country.
  {
    const { resolveChannel } = await import("../scraper/enrichContact.js");
    const { countryConfigSync } = await import("../country.js");
    const cc = typeof raw.country === "string" ? countryConfigSync(raw.country) : null;
    raw.contactChannel = resolveChannel(
      typeof raw.email === "string" && raw.email ? raw.email : undefined,
      typeof raw.phone === "string" && raw.phone ? raw.phone : undefined,
      cc,
    );
  }
  await db
    .updateTable("lead")
    .set({
      raw: sql`${JSON.stringify(raw)}::jsonb`,
      ...(edits.address !== undefined ? { address: edits.address.trim() || null } : {}),
      ...(nameEdit ? { name: nameEdit } : {}),
    })
    .where("id", "=", id)
    .execute();
  // ADR-0430: a newly typed mobile number is checked for Viber / WhatsApp before the backlog, so the
  // approval page shows its channel within 1–2 minutes (owner 2026-11-08: „ha beírom a mobilszámot,
  // mi triggereli, hogy frissüljön?”). Read only on the phone — no message goes out.
  if (edits.phone?.trim()) {
    // ORSZÁG-RÉTEG 3/5: the number read in the lead's country, checked only where the row lets
    // the mobile outreach go (the HU row: the Hungarian plan, as before).
    const { leadMobileIn, modemPairBlocks } = await import("../outreach/countryOutreach.js");
    const { countryConfig, countryOfLead } = await import("../country.js");
    const cc = await countryConfig(await countryOfLead(id));
    const m = modemPairBlocks(cc) ? null : leadMobileIn(edits.phone.trim(), cc);
    if (m) {
      const { requestPresence } = await import("../mms/messenger.js");
      await requestPresence(m);
    }
  }
  return emailRefused ? { ok: true, emailRefused: "emailSource" } : { ok: true };
}

// --- Conversion (ADR-0014): the Mock→Site provisioning read side. ---

export interface ConversionView {
  readonly tenantId: string;
  /** Site state machine: provisioned (private) | live (public) | … */
  readonly siteStatus: string;
  readonly previewToken: string;
  /** Private preview route (/site/<token>). */
  readonly previewUrl: string;
  /** Read-only tenant self-service route (/admin/<token>). */
  readonly adminUrl: string;
  /** Which approved artifact this site was provisioned from. */
  readonly sourceArtifactId: string | null;
  readonly modules: string[];
  /** The accounting partner behind this tenant (born at payment), if any —
   *  the two surfaces reference each other (partner decree #1). */
  readonly partnerId: string | null;
  /** ADR-0290: the accommodation's time zone (+ its country default) for the picker. */
  readonly zone: ZonePickerData;
  readonly leadId: string;
}

/** Conversion state for a lead, or null if it has not been converted yet. */
export async function getConversion(leadId: string): Promise<ConversionView | null> {
  const tenant = await db
    .selectFrom("tenant")
    .select("id")
    .where("lead_id", "=", leadId)
    .executeTakeFirst();
  if (!tenant) return null;
  const site = await db
    .selectFrom("site")
    .select(["status", "preview_token", "source_artifact_id"])
    .where("tenant_id", "=", tenant.id)
    .executeTakeFirst();
  const mods = await db
    .selectFrom("module_entitlement")
    .select("module")
    .where("tenant_id", "=", tenant.id)
    .where("active", "=", true)
    .orderBy("module")
    .execute();
  const partner = await db
    .selectFrom("partner")
    .select("id")
    .where("tenant_id", "=", tenant.id)
    .executeTakeFirst();
  const token = site?.preview_token ?? "";
  return {
    tenantId: tenant.id,
    siteStatus: site?.status ?? "draft",
    previewToken: token,
    previewUrl: token ? `/site/${token}` : "",
    adminUrl: token ? `/admin/${token}` : "",
    sourceArtifactId: site?.source_artifact_id ?? null,
    modules: mods.map((m) => m.module),
    partnerId: partner?.id ?? null,
    zone: await zonePickerDataFor(tenant.id),
    leadId,
  };
}

export interface OrderIntentView {
  readonly id: string;
  /** initial | upsell | renewal | … — K-1: a paid LATER order of the SAME kind
   *  closes an unpaid earlier one (the buyer came back and bought). */
  readonly kind: string;
  readonly price: number | null;
  /** ADR-0450: ISO 4217 of `price` (the order's own currency, ADR-0443). */
  readonly currency: string;
  readonly billingPeriod: string;
  readonly modules: string[];
  readonly status: string;
  readonly submittedAt: string | null;
  readonly createdAt: string;
  /** Domain choice (0008, ADR-0020): citoviso_sub | citoviso_registered | own. */
  readonly domainType: string;
  readonly domainName: string | null;
  readonly commitmentMonths: number | null;
}

/**
 * Record a prospect's SUBMITTED order intent (pricing slice). Get-or-creates a
 * prospect for the lead+artifact (the tracked-outreach /p/<token> prospect flow
 * is a later slice), inserts the order_intent (price + billing_period + modules),
 * and advances the prospect status. Returns the lead for operator logging.
 */
/**
 * ADR-0366 ⑥ (Elek 5. kör K2) — the lead's still-open FIRST purchase that is identical to the
 * one being submitted (same basket, cycle, price, address, buyer e-mail), from the last 30
 * minutes, with no settled payment. A second submit of the same order (two tabs, a double tap)
 * reuses it instead of opening a second payable order. Called under the per-lead order lock.
 */
export async function pendingTwinInitialOrder(input: {
  leadId: string;
  modules: string[];
  billingPeriod: "monthly" | "annual";
  price: number;
  domainType: "citoviso_sub" | "citoviso_registered" | "own";
  domainName: string | null;
  platformLabel: string | null;
  buyerEmail: string;
  /** tervvaltas A: the plan being ordered — an order on ANOTHER plan is not a twin. */
  planArtifactId: string;
}): Promise<{ leadId: string; leadName: string; orderIntentId: string } | null> {
  const rows = await db
    .selectFrom("order_intent")
    .innerJoin("prospect", "prospect.id", "order_intent.prospect_id")
    .innerJoin("lead", "lead.id", "prospect.lead_id")
    .select([
      "order_intent.id as id",
      "order_intent.modules as modules",
      "order_intent.domain_name as domainName",
      "order_intent.platform_label as platformLabel",
      "lead.name as leadName",
    ])
    .where("prospect.lead_id", "=", input.leadId)
    .where("order_intent.kind", "=", "initial")
    .where("order_intent.status", "=", "submitted")
    .where("order_intent.price", "=", input.price)
    .where("order_intent.billing_period", "=", input.billingPeriod)
    .where("order_intent.domain_type", "=", input.domainType)
    .where(sql<boolean>`coalesce(order_intent.plan_artifact_id, prospect.mock_artifact_id) = ${input.planArtifactId}`)
    .where(sql<boolean>`lower(order_intent.buyer_email) = ${input.buyerEmail.toLowerCase()}`)
    .where(sql<boolean>`order_intent.created_at > now() - interval '30 minutes'`)
    .where(({ not, exists, selectFrom }) =>
      not(
        exists(
          selectFrom("payment")
            .select("payment.id")
            .whereRef("payment.order_intent_id", "=", "order_intent.id")
            .where("payment.status", "!=", "pending"),
        ),
      ),
    )
    .orderBy("order_intent.created_at", "desc")
    .execute();
  const want = [...input.modules].sort().join(",");
  const hit = rows.find(
    (r) => [...(r.modules as unknown as string[])].sort().join(",") === want && (r.domainName ?? null) === input.domainName &&
      (r.platformLabel ?? null) === input.platformLabel,
  );
  return hit ? { leadId: input.leadId, leadName: hit.leadName, orderIntentId: hit.id } : null;
}

export async function recordOrderIntent(input: {
  artifactId: string;
  modules: string[];
  billingPeriod: "monthly" | "annual";
  /** Minor units of `money.currency`. */
  price: number | null;
  /** ADR-0443: the region + currency the price was computed in (resolved once, orderRegion.ts). */
  money: { readonly region: string; readonly currency: string };
  /** Domain choice (ADR-0020). */
  domainType: "citoviso_sub" | "citoviso_registered" | "own";
  domainName: string | null;
  /** Elek B5 (ADR-0360 ⑤): the platform label chosen NEXT TO a custom domain. */
  platformLabel?: string | null;
  commitmentMonths: number | null;
  /** ADR-0094 ④: package floor frozen at order for a free-domain commitment. */
  committedMinMonthly?: number | null;
  /** ADR-0100: the domain's first-year fee inside `price` (own invoice line). */
  domainFee?: number | null;
  /** §A photo-rights self-declaration accepted at submit (0015). */
  photoRightsDeclared?: boolean;
  /** ADR-0088 ⑨: the buyer ticked the recurring-card mandate at checkout. */
  recurringConsent?: boolean;
  /** ORSZÁG-RÉTEG 3/7: the legal pack the checkout showed (the lodging country's); HU when absent. */
  legalPack?: LegalPack;
  /**
   * Validated billing identity (0029) — WHO is buying and how we invoice them.
   * Already normalised by validateBuyer(); this function does not re-judge it.
   */
  buyer?: BuyerDeclaration;
  /** Tracked-outreach flow (/p/<token>): bind the order to THIS prospect. */
  prospectToken?: string;
  /** ADR-0322 ⑤: the preset the order is filed under (orderPresetId). */
  preset?: "alap" | "ajanlott" | "teljes" | "egyedi";
  /** ADR-0088: the offer this order's price was discounted by, and the
   *  undiscounted total it was measured against. Absent = list-price order. */
  offerId?: string;
  listPrice?: number;
}): Promise<{ leadId: string; leadName: string; orderIntentId: string } | null> {
  const artifact = await db
    .selectFrom("mock_artifact")
    .innerJoin("lead", "lead.id", "mock_artifact.lead_id")
    .select(["lead.id as leadId", "lead.name as leadName"])
    .where("mock_artifact.id", "=", input.artifactId)
    .executeTakeFirst();
  if (!artifact) return null;

  let prospect = input.prospectToken
    ? await db
        .selectFrom("prospect")
        .select("id")
        .where("token", "=", input.prospectToken)
        .executeTakeFirst()
    : undefined;
  if (!prospect) {
    prospect = await db
      .selectFrom("prospect")
      .select("id")
      .where("lead_id", "=", artifact.leadId)
      .where("mock_artifact_id", "=", input.artifactId)
      .executeTakeFirst();
  }
  if (!prospect) {
    prospect = await db
      .insertInto("prospect")
      .values({
        lead_id: artifact.leadId,
        mock_artifact_id: input.artifactId,
        token: randomBytes(18).toString("base64url"),
        status: "order_intent",
      })
      .returning("id")
      .executeTakeFirstOrThrow();
  } else {
    // The funnel never steps back (ADR-0167): a converted buyer's second order must not
    // demote them to "order_intent" (mérés-SUB lelet, 2026-10-04).
    await db
      .updateTable("prospect")
      .set({ status: "order_intent" })
      .where("id", "=", prospect.id)
      .where("status", "!=", "converted")
      .execute();
  }

  const lp = input.legalPack ?? homeLegalPack();
  const order = await db
    .insertInto("order_intent")
    .values({
      prospect_id: prospect.id,
      price: input.price,
      pricing_region: input.money.region,
      currency: input.money.currency,
      billing_period: input.billingPeriod,
      modules: JSON.stringify(input.modules),
      status: "submitted",
      submitted_at: new Date(),
      // tervvaltas A (0137): the plan this order buys — the artifact the configurator was on
      // (/p/<t>/v/<n>/request, /folytatas → the running trial plan). Activation converts it.
      plan_artifact_id: input.artifactId,
      domain_type: input.domainType,
      domain_name: input.domainName,
      platform_label: input.platformLabel ?? null,
      commitment_months: input.commitmentMonths,
      committed_min_monthly: input.committedMinMonthly ?? null,
      domain_fee: input.domainFee ?? null,
      preset: input.preset ?? null,
      ...(input.offerId
        ? { offer_id: input.offerId, list_price: input.listPrice ?? null }
        : {}),
      // ORSZÁG-RÉTEG 3/7: the pack the wordings below come from — country/language/version.
      legal_pack: lp.stamp,
      // §A: stamp the EXACT accepted wording, not a reference to it.
      ...(input.photoRightsDeclared
        ? { photo_rights_declared_at: new Date(), photo_rights_text: lp.t(PHOTO_RIGHTS_DECLARATION_V1) }
        : {}),
      // ADR-0088 ⑨: same stamping doctrine as §A above — the ACCEPTED WORDING is
      // recorded, so the mandate is evidenced by this row and not by today's code.
      ...(input.recurringConsent
        ? { recurring_consent_at: new Date(), recurring_consent_text: lp.t(RECURRING_MANDATE_V1) }
        : {}),
      // 0029 billing identity — the buyer as declared at purchase. Same doctrine
      // as §A above: the ACCEPTED WORDING is stamped, not referenced, so a later
      // dispute is answered from this row and not from today's legal.ts.
      ...(input.buyer
        ? {
            buyer_type: input.buyer.buyerType,
            buyer_name: input.buyer.buyerName,
            buyer_tax_number: input.buyer.buyerTaxNumber,
            buyer_eu_vat_number: input.buyer.buyerEuVatNumber,
            ...(input.buyer.buyerNationalTaxId ? { buyer_national_tax_id: input.buyer.buyerNationalTaxId } : {}),
            buyer_country: input.buyer.buyerCountry,
            buyer_zip: input.buyer.buyerZip,
            buyer_city: input.buyer.buyerCity,
            buyer_address: input.buyer.buyerAddress,
            buyer_email: input.buyer.buyerEmail,
            // Snapshot of the extra billing recipients as given at contract time
            // (0032); the live list becomes partner_contact rows at payment.
            billing_emails: input.buyer.billingEmails.length
              ? [...input.buyer.billingEmails]
              : null,
            vat_treatment: input.buyer.vatTreatment,
            buyer_vies_status: input.buyer.viesStatus,
            buyer_vies_checked_at: input.buyer.viesCheckedAt,
            buyer_vies_name: input.buyer.viesName,
            ...(input.buyer.termsAccepted
              ? { terms_accepted_at: new Date(), terms_text: lp.t(TERMS_ACCEPTANCE_V1) }
              : {}),
            ...(input.buyer.withdrawalWaived
              ? { withdrawal_waiver_at: new Date(), withdrawal_waiver_text: lp.t(WITHDRAWAL_WAIVER_V1) }
              : {}),
          }
        : {}),
    })
    .returning("id")
    .executeTakeFirstOrThrow();

  // The owner's own act on the lead page's „Csomag és fizetés" tab (lead-lastedit ③).
  await logLeadActivity({
    leadId: artifact.leadId,
    tab: "ls-orders",
    action: "order.request",
    actor: OWNER_ACTOR,
    subjectId: order.id,
  });
  // The order id goes back to the caller so the submit handler can issue the pay-link
  // in the SAME request — order→payment is automatic, not an operator action.
  return { leadId: artifact.leadId, leadName: artifact.leadName, orderIntentId: order.id };
}

/** All order intents for a lead (operator view), newest first. */
export async function getOrderIntents(leadId: string): Promise<OrderIntentView[]> {
  const rows = await db
    .selectFrom("order_intent")
    .innerJoin("prospect", "prospect.id", "order_intent.prospect_id")
    .select([
      "order_intent.id as id",
      "order_intent.kind as kind",
      "order_intent.price as price",
      "order_intent.currency as currency",
      "order_intent.billing_period as billingPeriod",
      "order_intent.modules as modules",
      "order_intent.status as status",
      "order_intent.submitted_at as submittedAt",
      "order_intent.created_at as createdAt",
      "order_intent.domain_type as domainType",
      "order_intent.domain_name as domainName",
      "order_intent.commitment_months as commitmentMonths",
    ])
    .where("prospect.lead_id", "=", leadId)
    .orderBy("order_intent.created_at", "desc")
    .execute();
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    price: r.price,
    currency: r.currency,
    billingPeriod: r.billingPeriod,
    modules: (r.modules as unknown as string[]) ?? [],
    status: r.status,
    submittedAt: r.submittedAt ? toIso(r.submittedAt) : null,
    createdAt: toIso(r.createdAt),
    domainType: r.domainType,
    domainName: r.domainName,
    commitmentMonths: r.commitmentMonths,
  }));
}

export interface PaymentView {
  readonly paymentId: string;
  readonly orderIntentId: string;
  readonly status: string;
  readonly amount: number;
  readonly period: string;
  readonly payUrl: string | null;
  readonly paidAt: string | null;
  readonly createdAt: string;
  /** Issued invoice number for this payment, if any (AAM auto-invoice). */
  readonly invoiceNumber: string | null;
  /**
   * ADR-0283: no issued invoice, but failed attempts — the last error and how many.
   * The panel shows it with the „Számla újra” button.
   */
  readonly invoiceFailure: { readonly error: string; readonly attempts: number } | null;
}

/** Payments (+ issued invoice number) for a lead, newest first, via order_intent. */
export async function getPayments(leadId: string): Promise<PaymentView[]> {
  const rows = await db
    .selectFrom("payment")
    .innerJoin("order_intent", "order_intent.id", "payment.order_intent_id")
    .innerJoin("prospect", "prospect.id", "order_intent.prospect_id")
    .leftJoin("invoice", (join) =>
      join.onRef("invoice.payment_id", "=", "payment.id").on("invoice.status", "=", "issued"),
    )
    .select([
      "payment.id as paymentId",
      "payment.order_intent_id as orderIntentId",
      "payment.status as status",
      "payment.amount as amount",
      "payment.period as period",
      "payment.pay_url as payUrl",
      "payment.paid_at as paidAt",
      "payment.created_at as createdAt",
      "invoice.invoice_number as invoiceNumber",
    ])
    .where("prospect.lead_id", "=", leadId)
    .orderBy("payment.created_at", "desc")
    .execute();
  const failedRows = rows.length
    ? await db
        .selectFrom("invoice")
        .select(["payment_id", "error", "issued_at"])
        .where("status", "=", "failed")
        .where(
          "payment_id",
          "in",
          rows.map((r) => r.paymentId),
        )
        .orderBy("issued_at", "asc")
        .execute()
    : [];
  const failures = new Map<string, { error: string; attempts: number }>();
  for (const f of failedRows) {
    const prev = failures.get(f.payment_id);
    failures.set(f.payment_id, { error: f.error ?? "", attempts: (prev?.attempts ?? 0) + 1 });
  }
  return rows.map((r) => ({
    paymentId: r.paymentId,
    invoiceFailure: r.invoiceNumber ? null : (failures.get(r.paymentId) ?? null),
    orderIntentId: r.orderIntentId,
    status: r.status,
    amount: r.amount,
    period: r.period,
    payUrl: r.payUrl,
    paidAt: r.paidAt ? toIso(r.paidAt) : null,
    createdAt: toIso(r.createdAt),
    invoiceNumber: r.invoiceNumber ?? null,
  }));
}

/** Serve-side lookup: a site's snapshot path + status by its opaque token. */
export async function getSiteByToken(
  token: string,
): Promise<{ path: string | null; status: string } | null> {
  const s = await db
    .selectFrom("site")
    .select(["path", "status"])
    .where("preview_token", "=", token)
    .executeTakeFirst();
  return s ?? null;
}

export interface TenantAdminView {
  readonly displayName: string;
  readonly siteStatus: string;
  readonly previewToken: string;
  readonly modules: string[];
}

/** Read-only tenant self-service view, keyed by the same opaque preview token. */
export async function getTenantAdminByToken(
  token: string,
): Promise<TenantAdminView | null> {
  const row = await db
    .selectFrom("site")
    .innerJoin("tenant", "tenant.id", "site.tenant_id")
    .select([
      "tenant.id as tid",
      "tenant.display_name as displayName",
      "site.status as status",
      "site.preview_token as token",
    ])
    .where("site.preview_token", "=", token)
    .executeTakeFirst();
  if (!row) return null;
  const mods = await db
    .selectFrom("module_entitlement")
    .select("module")
    .where("tenant_id", "=", row.tid)
    .where("active", "=", true)
    .orderBy("module")
    .execute();
  return {
    displayName: row.displayName,
    siteStatus: row.status,
    previewToken: row.token,
    modules: mods.map((m) => m.module),
  };
}

// --- Tracked outreach (PILOT.md §2.5 + §3) — the /p/<token> instrumented flow. ---

/** Segment hypothesis label (PILOT.md §2.2), auto-mapped from lead.qualification. */
export type ProspectSegment = "nincs_honlap" | "0_labnyom" | "van_labnyom" | "elavult";

export function segmentFromQualification(q: string | null): ProspectSegment {
  if (q === "no_site") return "nincs_honlap";
  if (q === "outdated") return "elavult";
  if (q === "modern") return "van_labnyom";
  return "0_labnyom"; // unknown footprint — operator refines on the form
}

export interface ProspectView {
  readonly id: string;
  readonly token: string;
  readonly segment: string | null;
  readonly contactEmail: string | null;
  readonly status: string;
  /**
   * The CHANNEL-AGNOSTIC first-touch stamp: set by the mail path AND by the
   * MMS+SMS pair (sendOutreachPair). ⛔ It does NOT mean "the letter went out" —
   * the lead row used to print „✓ E-mail elküldve" from exactly this column, which
   * a mobile-only outreach makes false (Elek FK-004 Z3). Per-channel truth lives
   * in the three stamps below.
   */
  readonly sentAt: string | null;
  /** ADR-0082: the E-MAIL channel's own stamp — the only proof a letter went out. */
  readonly emailSentAt: string | null;
  readonly smsSentAt: string | null;
  readonly mmsSentAt: string | null;
  readonly unsubscribedAt: string | null;
  readonly createdAt: string;
  readonly artifactId: string | null;
  readonly views: number;
  readonly events: number;
  /** 0053 opt-out history, newest first. Empty for anything that predates the log. */
  readonly optoutLog: readonly OptoutLogEntry[];
  /** 0068: when the operator archived this link. NULL = not archived. */
  readonly archivedAt: string | null;
  /**
   * DERIVED, never stored: the lead's most recently created NOT-archived link — the
   * one that actually goes to the lead. Exactly one row per lead carries it (none if
   * every link is archived). A stored `is_live` flag would be a second truth to keep
   * in sync on every insert; this is computed from what is true.
   */
  readonly isLive: boolean;
}

/**
 * Get-or-create the tracked prospect for a lead+artifact (idempotent — one
 * tracked identity per lead+mock). Segment defaults from lead.qualification.
 */
export async function createProspect(input: {
  leadId: string;
  artifactId: string;
  segment?: string;
  contactEmail?: string;
}): Promise<ProspectView | null> {
  const lead = await db
    .selectFrom("lead")
    .select(["id", "qualification", "raw"])
    .where("id", "=", input.leadId)
    .executeTakeFirst();
  if (!lead) return null;
  // an UNCERTAIN own site (a lodging page found from the lead's own pointer, not shown whose) never gets the „no site”
  // observation — it is written like a lead with a site (coordinator 2026-12-06)
  const autoSegment = siteUncertain(lead.qualification, lead.raw) ? "van_labnyom" : segmentFromQualification(lead.qualification);

  const existing = await db
    .selectFrom("prospect")
    .select("id")
    .where("lead_id", "=", input.leadId)
    .where("mock_artifact_id", "=", input.artifactId)
    .executeTakeFirst();
  if (existing) {
    // Idempotent re-run: refresh the operator-editable fields only. A phone-only lead's
    // re-run has neither, and an empty SET is a SQL syntax error (prod 2026-10-27: every
    // requeued phone-only dispatch held with „syntax error at or near "where"”).
    const refresh = {
      ...(input.segment ? { segment: input.segment } : {}),
      ...(input.contactEmail ? { contact_email: input.contactEmail } : {}),
    };
    if (Object.keys(refresh).length) {
      await db.updateTable("prospect").set(refresh).where("id", "=", existing.id).execute();
    }
  } else {
    await db
      .insertInto("prospect")
      .values({
        lead_id: input.leadId,
        mock_artifact_id: input.artifactId,
        token: randomBytes(18).toString("base64url"),
        segment: input.segment ?? autoSegment,
        contact_email: input.contactEmail ?? null,
      })
      .execute();
  }
  const list = await getProspects(input.leadId);
  return list.find((p) => p.artifactId === input.artifactId) ?? null;
}

/** All tracked prospects of a lead with view/event counts (operator panel). */
export async function getProspects(leadId: string): Promise<ProspectView[]> {
  const rows = await db
    .selectFrom("prospect")
    .select([
      "id",
      "token",
      "segment",
      "contact_email as contactEmail",
      "status",
      "sent_at as sentAt",
      "email_sent_at as emailSentAt",
      "sms_sent_at as smsSentAt",
      "mms_sent_at as mmsSentAt",
      "unsubscribed_at as unsubscribedAt",
      "created_at as createdAt",
      "mock_artifact_id as artifactId",
      "archived_at as archivedAt",
    ])
    .where("lead_id", "=", leadId)
    .orderBy("created_at", "desc")
    .execute();
  // ⛔ AZ ÉLŐ LINK LEVEZETETT (0068): a legutóbb létrehozott, NEM archivált sor. A
  // lekérdezés már created_at DESC, tehát az első ilyen az élő — és ha minden archivált,
  // akkor NINCS élő, ami legitim állapot (a panel ezt ki is mondja).
  const liveId = rows.find((r) => !r.archivedAt)?.id ?? null;
  const optoutLog = await getProspectOptoutLog(rows.map((r) => r.id));
  const out: ProspectView[] = [];
  for (const r of rows) {
    // Human views only: a bot UA or a fast-clock scanner (fastClock.ts) is no "megnyitás".
    const views = await db
      .selectFrom("mock_view")
      .select(db.fn.countAll().as("n"))
      .where("prospect_id", "=", r.id)
      .where((eb) => eb.or([eb("device", "is", null), eb("device", "!=", "bot")]))
      .executeTakeFirst();
    const events = await db
      .selectFrom("mock_event")
      .innerJoin("mock_view", "mock_view.id", "mock_event.mock_view_id")
      .select(db.fn.countAll().as("n"))
      .where("mock_view.prospect_id", "=", r.id)
      .where((eb) => eb.or([eb("mock_view.device", "is", null), eb("mock_view.device", "!=", "bot")]))
      .executeTakeFirst();
    out.push({
      id: r.id,
      token: r.token,
      segment: r.segment,
      contactEmail: r.contactEmail,
      status: r.status,
      sentAt: r.sentAt ? toIso(r.sentAt) : null,
      emailSentAt: r.emailSentAt ? toIso(r.emailSentAt) : null,
      smsSentAt: r.smsSentAt ? toIso(r.smsSentAt) : null,
      mmsSentAt: r.mmsSentAt ? toIso(r.mmsSentAt) : null,
      unsubscribedAt: r.unsubscribedAt ? toIso(r.unsubscribedAt) : null,
      createdAt: toIso(r.createdAt),
      artifactId: r.artifactId,
      views: Number(views?.n ?? 0),
      events: Number(events?.n ?? 0),
      optoutLog: optoutLog.get(r.id) ?? [],
      archivedAt: r.archivedAt ? toIso(r.archivedAt) : null,
      isLive: r.id === liveId,
    });
  }
  return out;
}

// --- Prospect activity timeline (what the lead actually DID on the /p page). ---

export interface ActivityEvent {
  readonly at: string;
  readonly type: string;
  readonly payload: Record<string, unknown>;
}

/** One visit (mock_view) with its events + a human summary of what happened in it. */
export interface ActivitySession {
  readonly id: string;
  readonly startedAt: string;
  readonly referrer: string | null;
  readonly userAgent: string | null;
  /** A machine opened it (bot UA or fast-clock scanner, src/analytics/fastClock.ts). */
  readonly machine: boolean;
  /** Deepest scroll reached in this session (%), 0 if none. */
  readonly maxScroll: number;
  /** Longest dwell reported in this session (seconds), 0 if none. */
  readonly maxDwell: number;
  readonly events: ActivityEvent[];
}

export interface ProspectActivity {
  readonly prospectId: string;
  readonly leadId: string;
  readonly leadName: string;
  readonly token: string;
  readonly status: string;
  readonly sentAt: string | null;
  readonly sessions: ActivitySession[];
  /** Modules the buyer switched ON / OFF (last state per module), in click order. */
  readonly moduleToggles: { module: string; on: boolean }[];
  /** Chosen preset / billing period (last wins) — the strongest intent signals. */
  readonly preset: string | null;
  readonly period: string | null;
}

/**
 * Full activity of a prospect: every visit and its events, plus derived intent signals
 * (deepest scroll, longest dwell, module toggles, preset/period choice). Read-only —
 * this is the behavioral instrumentation the pilot's H-hypotheses are measured on.
 */
export async function getProspectActivity(prospectId: string): Promise<ProspectActivity | null> {
  const p = await db
    .selectFrom("prospect")
    .innerJoin("lead", "lead.id", "prospect.lead_id")
    .select([
      "prospect.id as id",
      "prospect.token as token",
      "prospect.status as status",
      "prospect.sent_at as sentAt",
      "prospect.lead_id as leadId",
      "lead.name as leadName",
    ])
    .where("prospect.id", "=", prospectId)
    .executeTakeFirst();
  if (!p) return null;

  const views = await db
    .selectFrom("mock_view")
    .select(["id", "started_at", "referrer", "user_agent", "device"])
    .where("prospect_id", "=", prospectId)
    .orderBy("started_at", "asc")
    .execute();

  const events = views.length
    ? await db
        .selectFrom("mock_event")
        .select(["mock_view_id", "type", "payload", "occurred_at"])
        .where(
          "mock_view_id",
          "in",
          views.map((v) => v.id),
        )
        .orderBy("occurred_at", "asc")
        .execute()
    : [];

  const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const sessions: ActivitySession[] = views.map((v) => {
    const evs = events.filter((e) => e.mock_view_id === v.id);
    let maxScroll = 0;
    let maxDwell = 0;
    for (const e of evs) {
      const pl = (e.payload ?? {}) as Record<string, unknown>;
      if (e.type === "scroll") maxScroll = Math.max(maxScroll, num(pl.pct));
      if (e.type === "dwell" || e.type === "dwell_end") maxDwell = Math.max(maxDwell, num(pl.seconds));
    }
    return {
      id: v.id,
      startedAt: toIso(v.started_at),
      referrer: v.referrer,
      userAgent: v.user_agent,
      machine: v.device === "bot",
      maxScroll,
      maxDwell,
      events: evs.map((e) => ({
        at: toIso(e.occurred_at),
        type: e.type,
        payload: (e.payload ?? {}) as Record<string, unknown>,
      })),
    };
  });

  // Derived intent signals across all sessions (last state wins).
  const moduleState = new Map<string, boolean>();
  let preset: string | null = null;
  let period: string | null = null;
  for (const e of events) {
    const pl = (e.payload ?? {}) as Record<string, unknown>;
    if (e.type === "module_add" && typeof pl.module === "string") moduleState.set(pl.module, true);
    if (e.type === "module_remove" && typeof pl.module === "string") moduleState.set(pl.module, false);
    if (e.type === "preset_select" && typeof pl.preset === "string") preset = pl.preset;
    if (e.type === "period_select" && typeof pl.period === "string") period = pl.period;
  }

  return {
    prospectId: p.id,
    leadId: p.leadId,
    leadName: p.leadName,
    token: p.token,
    status: p.status,
    sentAt: p.sentAt ? toIso(p.sentAt) : null,
    sessions,
    moduleToggles: [...moduleState].map(([module, on]) => ({ module, on })),
    preset,
    period,
  };
}

/** Outreach channels that carry their OWN one-shot stamp (ADR-0082). */
export type OutreachChannel = "email" | "sms";

/**
 * Operator marked the outreach as actually sent ON ONE CHANNEL.
 *
 * ADR-0082: the channels are independent one-shots. Before this, everything
 * stamped the shared `sent_at`, and the e-mail gate keyed on that — so marking
 * an SMS permanently closed the e-mail channel ("már kiküldtük a levelet").
 * Now the channel stamp is what gates that channel; `sent_at` is only the FIRST
 * TOUCH (H1 funnel base) and is therefore never overwritten by a later channel.
 */
/**
 * Archive / un-archive a tracked link (0068, panel plan „A").
 *
 * ⛔ NOT deletion. The `/p/<token>` address keeps opening — the lead may already have
 * it in an e-mail — and every measurement already recorded stays. Archiving says one
 * thing only: this is no longer the LIVE link, so no outreach starts from it. Because
 * "live" is derived (newest non-archived), archiving the live one simply promotes the
 * next one, or leaves the lead with no live link at all.
 *
 * Reversible on purpose: a mis-click must not be a dead end. (The house pattern is the
 * opt-out's `resubscribe` — except this is not a legal state, so no reason is required.)
 */
export async function setProspectArchived(prospectId: string, archived: boolean): Promise<void> {
  await db
    .updateTable("prospect")
    .set({ archived_at: archived ? new Date() : null })
    .where("id", "=", prospectId)
    .execute();
}

export async function markProspectSent(
  prospectId: string,
  channel: OutreachChannel,
): Promise<void> {
  // ADR-0286: resolved BEFORE sent_at is stamped — the hand-sent draft quoted this
  // (an earlier message's percent, else the operator setting), and it binds.
  const percent = await outreachPercentForProspect(prospectId);
  const now = new Date();
  const q = db.updateTable("prospect").where("id", "=", prospectId);
  if (channel === "sms") {
    await q.set({ sms_sent_at: now }).where("sms_sent_at", "is", null).execute();
  } else {
    await q.set({ email_sent_at: now }).where("email_sent_at", "is", null).execute();
  }
  // First-touch funnel stamp: set once, by whichever channel got there first.
  await db
    .updateTable("prospect")
    .set({ sent_at: now })
    .where("id", "=", prospectId)
    .where("sent_at", "is", null)
    .execute();
  await stampOutreachOffer(prospectId, percent);
  // Only the created→sent edge counts; later statuses must not regress.
  await db
    .updateTable("prospect")
    .set({ status: "sent" })
    .where("id", "=", prospectId)
    .where("status", "=", "created")
    .execute();
}

/** Per-channel send state of a prospect — what the draft surface must show BEFORE
 *  the operator clicks (a channel that is already used says so, not after the fact). */
export async function getProspectChannelState(
  prospectId: string,
): Promise<{ emailSentAt: string | null; smsSentAt: string | null; mmsSentAt: string | null } | null> {
  const r = await db
    .selectFrom("prospect")
    .select(["email_sent_at as emailSentAt", "sms_sent_at as smsSentAt", "mms_sent_at as mmsSentAt"])
    .where("id", "=", prospectId)
    .executeTakeFirst();
  if (!r) return null;
  return {
    emailSentAt: r.emailSentAt ? toIso(r.emailSentAt) : null,
    smsSentAt: r.smsSentAt ? toIso(r.smsSentAt) : null,
    mmsSentAt: r.mmsSentAt ? toIso(r.mmsSentAt) : null,
  };
}

/** Set/replace the prospect's recipient e-mail (ADR-0031). Lets the operator add a contact to
 *  an existing tracked link so the pipeline send has a recipient — no need to recreate it. */
export async function setProspectContactEmail(prospectId: string, email: string): Promise<void> {
  // ⛔ STORE THE CANONICAL FORM (2026-09-12). This used to only `.trim()`, which made it
  // the ONE path able to produce a non-normalised address: every scraper path lowercases
  // what it extracts, but an operator typing `Info@Panzio.hu` here did not — and the
  // opt-out lookup compared raw strings, so that row would NOT have matched an opt-out
  // recorded as `info@panzio.hu`. The comparisons are normalised now too (belt and
  // braces: the read must not depend on the write having been clean), but there is no
  // reason to keep two spellings of one mailbox in the table.
  await db
    .updateTable("prospect")
    .set({ contact_email: normalizeEmail(email) || null })
    .where("id", "=", prospectId)
    .execute();
}

export interface ProspectPage {
  /** ADR-0036: the mock's persisted language (artifact siteData.lang), null = hu. */
  readonly lang: string | null;
  readonly id: string;
  readonly leadId: string;
  readonly leadName: string;
  readonly artifactId: string;
  readonly artifactPath: string;
  readonly unsubscribed: boolean;
  /** The link went out to the lead (any channel's send time). Before that only we can have it. */
  readonly sent: boolean;
  /** ADR-0364 (B2): an ENGINE mock (recipe + data) — only that can become a live trial site. */
  readonly engine: boolean;
  /** The artifact's generation inputs — the serve-time model-HTML gate reads them (ADR-0370). */
  readonly artifactInputs: unknown;
}

/** Resolve a tracked link's token to the prospect + its approved mock artifact. */
export async function getProspectByToken(token: string): Promise<ProspectPage | null> {
  const r = await db
    .selectFrom("prospect")
    .innerJoin("lead", "lead.id", "prospect.lead_id")
    .innerJoin("mock_artifact", "mock_artifact.id", "prospect.mock_artifact_id")
    .select([
      "prospect.id as id",
      "prospect.unsubscribed_at as unsubscribedAt",
      sql<string | null>`coalesce(prospect.sent_at, prospect.email_sent_at, prospect.sms_sent_at, prospect.mms_sent_at)`.as("sentAt"),
      "lead.id as leadId",
      "lead.name as leadName",
      "mock_artifact.id as artifactId",
      "mock_artifact.path as artifactPath",
      "mock_artifact.inputs as artifactInputs",
    ])
    .where("prospect.token", "=", token)
    .executeTakeFirst();
  if (!r || !r.artifactPath) return null;
  const lang = ((r.artifactInputs ?? {}) as { siteData?: { lang?: string } }).siteData?.lang ?? null;
  return {
    lang,
    id: r.id,
    leadId: r.leadId,
    leadName: r.leadName,
    artifactId: r.artifactId,
    artifactPath: r.artifactPath,
    unsubscribed: r.unsubscribedAt != null,
    sent: r.sentAt != null,
    engine: isEngineArtifact(r.artifactInputs),
    artifactInputs: r.artifactInputs,
  };
}

// ── SEVERAL PLANS ON ONE TRACKED LINK — the counting rules live in outreach/planSet.ts ──
export { listProspectPlans, planCountStill, MAX_PLANS, type ProspectPlan } from "../outreach/planSet.js";

/** Why attaching alternatives was refused — the console states it, it never guesses. */
export type SetVariantsRefusal =
  | "no-prospect"
  | "already-sent"
  | "too-many"
  | "duplicate"
  | "is-primary"
  | "foreign-lead"
  | "rejected"
  | "no-file"
  /** Same template as another plan — "háromféle kinézettel" would be false (§B.17). */
  | "same-look"
  /** Built from a different photo set — "ugyanazokból a képekből" would be false. */
  | "different-inputs"
  /** The artifact does not record its template or photos — the claims cannot be checked. */
  | "look-unknown";

/** The artifact's LOOK: its template (composition engine) or corpus entry (AI engine). */
function lookOf(inputs: unknown): string | null {
  const i = (inputs ?? {}) as { template?: unknown; corpusId?: unknown };
  if (typeof i.template === "string" && i.template) return `t:${i.template}`;
  if (typeof i.corpusId === "string" && i.corpusId) return `c:${i.corpusId}`;
  return null;
}

/** The artifact's PHOTO SET, order-free (a hero pin reorders, it does not change the set). */
function photoSetOf(inputs: unknown): string | null {
  const photos = ((inputs ?? {}) as { siteData?: { photos?: unknown } }).siteData?.photos;
  if (!Array.isArray(photos)) return null;
  return photos
    .map((ph) => (ph && typeof ph === "object" ? String((ph as { url?: unknown }).url ?? "") : ""))
    .sort()
    .join("\n");
}

/** The sizeless keys of a plan's own photos (engine/samePicture.sizelessPhotoKey: one picture in two sizes is one). */
export function photoKeysOf(inputs: unknown): string[] | null {
  const photos = ((inputs ?? {}) as { siteData?: { photos?: unknown } }).siteData?.photos;
  if (!Array.isArray(photos)) return null;
  return photos.map((ph) => sizelessPhotoKey(ph && typeof ph === "object" ? String((ph as { url?: unknown }).url ?? "") : ""));
}

/**
 * „Ugyanazokból a képekből” (§B.17): the plans are drawn from ONE photo set — the widest plan's set holds every picture of
 * the others. ADR-0546 (12-02): byte-equal sets were required, and the render gate's re-try takes its failed pictures off
 * the ONE plan it judged, so 55 owner-approved letters (measured on prod 12-02: in 51 the one plan a strict subset of the
 * other) were held at the send for good. A picture only one plan shows is not allowed; a picture one plan left out is.
 */
export function samePhotoPool(sets: readonly (readonly string[])[]): boolean {
  if (!sets.length) return true;
  const widest = sets.reduce((a, b) => (new Set(b).size > new Set(a).size ? b : a));
  const pool = new Set(widest);
  return sets.every((s) => s.every((k) => pool.has(k)));
}

/**
 * Attach (or clear) the alternative plans of a tracked link, replacing what was there.
 *
 * ⛔ LOCKED ONCE SENT (§I): what the lead was offered stands. The letter says "3 plans"
 * the moment it goes out, so adding, removing or swapping a plan afterwards would make
 * the letter and the link disagree. The measure is `sent_at` (any channel), the same
 * one `curateArtifact` uses for "already offered".
 *
 * Every alternative must be a mock OF THE SAME LEAD, not rejected, with a file on disk:
 * the switcher shows these to the lead verbatim.
 */
export async function setProspectVariants(
  prospectId: string,
  artifactIds: readonly string[],
  /**
   * Owner, 2026-10-26: „implementáljuk a már kiküldöttekbe, de nem kell külön értesítés. aki
   * megnyitja látja”. A link already offered with ONE plan may get alternatives ADDED — once,
   * never removed or swapped (the offered plan 1 stands), and no message announces it. The
   * letter that went out promised one plan and the link now gives more: an extension, not a
   * switch (§I).
   */
  opts: { extendOffered?: boolean } = {},
): Promise<{ ok: true } | { ok: false; reason: SetVariantsRefusal }> {
  if (artifactIds.length > MAX_PLANS - 1) return { ok: false, reason: "too-many" };
  if (new Set(artifactIds).size !== artifactIds.length) return { ok: false, reason: "duplicate" };
  return db.transaction().execute(async (trx) => {
    const p = await trx
      .selectFrom("prospect")
      .select(["lead_id", "mock_artifact_id", "sent_at"])
      .where("id", "=", prospectId)
      .forUpdate()
      .executeTakeFirst();
    if (!p) return { ok: false as const, reason: "no-prospect" as const };
    if (await isPlanSetOffered(prospectId, trx)) {
      const existing = await trx
        .selectFrom("prospect_variant")
        .select("mock_artifact_id")
        .where("prospect_id", "=", prospectId)
        .execute();
      if (!opts.extendOffered || existing.length > 0 || artifactIds.length === 0) {
        return { ok: false as const, reason: "already-sent" as const };
      }
    }
    if (artifactIds.includes(p.mock_artifact_id ?? "")) {
      return { ok: false as const, reason: "is-primary" as const };
    }
    if (artifactIds.length) {
      const rows = await trx
        .selectFrom("mock_artifact")
        .select(["id", "lead_id", "status", "path", "inputs"])
        .where("id", "in", [...artifactIds, ...(p.mock_artifact_id ? [p.mock_artifact_id] : [])])
        .execute();
      const alts = rows.filter((r) => artifactIds.includes(r.id));
      if (alts.length !== artifactIds.length) return { ok: false as const, reason: "foreign-lead" as const };
      for (const r of alts) {
        if (r.lead_id !== p.lead_id) return { ok: false as const, reason: "foreign-lead" as const };
        if (r.status === "rejected") return { ok: false as const, reason: "rejected" as const };
        if (!r.path) return { ok: false as const, reason: "no-file" as const };
      }
      // §B.17 — the copy says "háromféle kinézettel" and "ugyanazokból a képekből és
      // adatokból, más kinézettel": both are claims about US, so both are made TRUE here,
      // structurally: every plan a different template, all from the same photo set.
      const all = rows.filter((r) => r.id === p.mock_artifact_id || artifactIds.includes(r.id));
      const looks = all.map((r) => lookOf(r.inputs));
      const photos = all.map((r) => photoSetOf(r.inputs));
      if (looks.some((l) => l === null) || photos.some((s) => s === null)) {
        return { ok: false as const, reason: "look-unknown" as const };
      }
      if (new Set(looks).size !== looks.length) return { ok: false as const, reason: "same-look" as const };
      if (!samePhotoPool(all.map((r) => photoKeysOf(r.inputs) ?? []))) return { ok: false as const, reason: "different-inputs" as const };
    }
    await trx.deleteFrom("prospect_variant").where("prospect_id", "=", prospectId).execute();
    if (artifactIds.length) {
      await trx
        .insertInto("prospect_variant")
        .values(
          artifactIds.map((id, i) => ({ prospect_id: prospectId, mock_artifact_id: id, position: i + 2 })),
        )
        .execute();
    }
    return { ok: true as const };
  });
}

/** How long a plan switch may continue the view it came from. */
const PLAN_SWITCH_VIEW_MINUTES = 30;

/**
 * Continue the viewing session a PLAN SWITCH came from, instead of opening a new one.
 *
 * ⛔ WHY (plan-tabs contract): a switch is a full page load, and every load used to be
 * a new mock_view — while the ADR-0088 §4 escalation offer fires on the 3RD VIEW. A lead
 * clicking through three plans once would have minted the "3rd visit" discount in ten
 * seconds. The switcher's links carry the current view id; this accepts it only if it is
 * this prospect's own view and recent — anything else (a forwarded or bookmarked URL, a
 * foreign id) falls back to a fresh view, which is exactly today's behaviour.
 */
export async function continueView(prospectId: string, viewId: string): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(viewId)) return null;
  const v = await db
    .selectFrom("mock_view")
    .select("id")
    .where("id", "=", viewId)
    .where("prospect_id", "=", prospectId)
    .where(sql<boolean>`started_at > ${new Date(Date.now() - PLAN_SWITCH_VIEW_MINUTES * 60_000)}`)
    .executeTakeFirst();
  return v?.id ?? null;
}

/** One viewing session per page load (return visit = new view, PILOT.md §3). */
export async function recordView(
  prospectId: string,
  userAgent: string | null,
  referrer: string | null,
  openVia: OpenVia | null = null,
): Promise<string> {
  // ADR-0322 ③ (ADR-0108 shape): only what the report needs is stored — the device
  // class, OS, browser and the referrer HOST. The raw UA and the full referrer are not.
  const ua = parseUserAgent(userAgent);
  const view = await db
    .insertInto("mock_view")
    .values({
      prospect_id: prospectId,
      device: ua.device,
      os: ua.os,
      browser: ua.browser,
      referrer_host: referrerHost(referrer),
      open_via: openVia,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  await db
    .insertInto("mock_event")
    .values({ mock_view_id: view.id, type: "open", payload: JSON.stringify({}) })
    .execute();
  // First open advances the funnel status (never regress a later status).
  await db
    .updateTable("prospect")
    .set({ status: "opened" })
    .where("id", "=", prospectId)
    .where("status", "in", ["created", "sent"])
    .execute();
  // A desktop view may be the link checker's silent twin (fastClock.ts) — judged once the
  // silence is long enough. In-process timer: a restart in between leaves it to the backfill.
  if (ua.device === "desktop") {
    const t = setTimeout(() => {
      void checkShadowView(view.id).catch((e) => console.error("[shadow-view]", (e as Error).message));
    }, SHADOW_WAIT_S * 1000);
    t.unref?.();
  }
  return view.id;
}

/**
 * Re-class the view as a machine view if it is a SHADOW open (src/analytics/fastClock.ts):
 * desktop, no signal at all, begun ≤ SHADOW_MAX_GAP_S after another view of the same
 * prospect. Returns true when it marked the view. Used by recordView's timer and the backfill.
 */
export async function checkShadowView(viewId: string): Promise<boolean> {
  const v = await db
    .selectFrom("mock_view")
    .select(["id", "prospect_id", "started_at", "device"])
    .where("id", "=", viewId)
    .executeTakeFirst();
  if (!v || v.device !== "desktop") return false;
  const startedAt = new Date(v.started_at as unknown as string);
  if (Date.now() - startedAt.getTime() < SHADOW_WAIT_S * 1000) return false;
  const sig = await db
    .selectFrom("mock_event")
    .select(db.fn.countAll().as("n"))
    .where("mock_view_id", "=", viewId)
    .where("type", "not in", ["open", "section_seen"])
    .executeTakeFirstOrThrow();
  const prev = await db
    .selectFrom("mock_view")
    .select("started_at")
    .where("prospect_id", "=", v.prospect_id)
    .where("id", "!=", viewId)
    .where(sql<boolean>`started_at <= ${startedAt} and started_at >= ${new Date(startedAt.getTime() - SHADOW_MAX_GAP_S * 1000)}`)
    .orderBy("started_at", "desc")
    .limit(1)
    .executeTakeFirst();
  const gap = prev ? (startedAt.getTime() - new Date(prev.started_at as unknown as string).getTime()) / 1000 : null;
  if (!isShadowOpen(v.device, Number(sig.n), gap)) return false;
  await markViewAsMachine(v.prospect_id, viewId, startedAt);
  return true;
}

/** Engagement/configurator event within a view; advances opened→engaged. */
export async function recordEvent(
  prospectId: string,
  viewId: string,
  type: string,
  payload: Record<string, unknown>,
): Promise<boolean> {
  // The view must belong to the token's prospect — no cross-prospect writes.
  const view = await db
    .selectFrom("mock_view")
    .select(["id", "started_at", "device"])
    .where("id", "=", viewId)
    .where("prospect_id", "=", prospectId)
    .executeTakeFirst();
  if (!view) return false;
  await db
    .insertInto("mock_event")
    .values({ mock_view_id: viewId, type, payload: JSON.stringify(payload) })
    .execute();
  // Fast-clock scanner (src/analytics/fastClock.ts): the page claims more reading time
  // than could have passed. The view becomes a machine view, like a bot UA's.
  if ((type === "dwell" || type === "dwell_end") && view.device !== "bot") {
    const claimed = typeof payload.seconds === "number" ? payload.seconds : Number.NaN;
    const startedAt = new Date(view.started_at as unknown as string);
    if (isFastClock(claimed, (Date.now() - startedAt.getTime()) / 1000)) {
      await markViewAsMachine(prospectId, viewId, startedAt);
      return true;
    }
  }
  // A machine view's clicks advance nothing (a scanner "opens" panels too).
  if (view.device !== "bot" && (type === "module_add" || type === "module_remove" || type === "panel_open")) {
    await db
      .updateTable("prospect")
      .set({ status: "engaged" })
      .where("id", "=", prospectId)
      .where("status", "in", ["created", "sent", "opened"])
      .execute();
  }
  return true;
}

/**
 * Re-class a view as a MACHINE view (device 'bot') after the fact — today: the fast-clock
 * scanner, detected only once its dwell beats arrive. Undoes what the view did when it
 * was still taken for a person:
 *  · the funnel 'opened' it set falls back to 'sent' when no human view remains;
 *  · the escalation offer it minted on arrival (ADR-0088 §4: the visit-count trigger) is
 *    expired before anyone sees it — the 2026-11-04 scanner visit minted a −30% "visit #2"
 *    offer and armed its reminder mail for a lead who had not looked at all.
 * Exported for the backfill (scripts/fast-clock-backfill.mts). Idempotent.
 */
export async function markViewAsMachine(prospectId: string, viewId: string, startedAt: Date): Promise<void> {
  await db.updateTable("mock_view").set({ device: "bot" }).where("id", "=", viewId).execute();
  const human = await db
    .selectFrom("mock_view")
    .select("id")
    .where("prospect_id", "=", prospectId)
    .where((eb) => eb.or([eb("device", "is", null), eb("device", "!=", "bot")]))
    .limit(1)
    .executeTakeFirst();
  if (!human) {
    await db
      .updateTable("prospect")
      .set({ status: "sent" })
      .where("id", "=", prospectId)
      .where("status", "=", "opened")
      .execute();
  }
  // The view endpoint mints the offer right after inserting the view — within seconds.
  await db
    .updateTable("offer")
    .set({ expires_at: new Date() })
    .where("prospect_id", "=", prospectId)
    .where("kind", "=", "escalation")
    .where("used_count", "=", 0)
    .where(sql<boolean>`created_at between ${new Date(startedAt.getTime() - 5_000)} and ${new Date(startedAt.getTime() + 60_000)}`)
    .where((eb) => eb.or([eb("expires_at", "is", null), eb("expires_at", ">", new Date())]))
    .execute();
}

/** GDPR/Grt. opt-out: no further outreach, no further tracking. Idempotent. */
export async function unsubscribeProspect(token: string): Promise<boolean> {
  const r = await db
    .updateTable("prospect")
    .set({ unsubscribed_at: new Date() })
    .where("token", "=", token)
    .where("unsubscribed_at", "is", null)
    .returning("id")
    .executeTakeFirst();
  if (!r) return false;
  // 0053: log the movement, not just the timestamp. Idempotent by construction —
  // the guarded UPDATE above only returns a row on the transition, so a second
  // click adds no second entry.
  await db
    .insertInto("prospect_optout_log")
    .values({ prospect_id: r.id, action: "unsubscribe", actor: "lead", reason: null })
    .execute();
  // ADR-0322 ②: the funnel status follows the opt-out — 'lost', unless they already bought.
  await db
    .updateTable("prospect")
    .set({ status: "lost" })
    .where("id", "=", r.id)
    .where("status", "!=", "converted")
    .execute();
  return true;
}

/** One entry of a prospect's opt-out history, newest first (lead page). */
export interface OptoutLogEntry {
  readonly action: "unsubscribe" | "resubscribe";
  readonly actor: string;
  readonly reason: string | null;
  readonly createdAt: string;
}

export async function getProspectOptoutLog(prospectIds: string[]): Promise<Map<string, OptoutLogEntry[]>> {
  const out = new Map<string, OptoutLogEntry[]>();
  if (!prospectIds.length) return out;
  const rows = await db
    .selectFrom("prospect_optout_log")
    .select(["prospect_id", "action", "actor", "reason", "created_at"])
    .where("prospect_id", "in", prospectIds)
    .orderBy("created_at", "desc")
    .execute();
  for (const r of rows) {
    const list = out.get(r.prospect_id) ?? [];
    list.push({
      action: r.action,
      actor: r.actor,
      reason: r.reason,
      createdAt: toIso(r.created_at),
    });
    out.set(r.prospect_id, list);
  }
  return out;
}

/**
 * Operator revocation of an opt-out (owner request, 2026-09-06). The opt-out belongs
 * to the PERSON, so this is ONLY lawful when the person asked for it — the mandatory
 * reason is what makes the act defensible, and the 0053 log is its evidence.
 *
 * ⛔ THE REVOCATION MUST REACH AS FAR AS THE SUPPRESSION DOES (measured 2026-09-12).
 * It used to clear ONE row, while the suppression is ADDRESS-level: with two tracked
 * links to the same person, clearing one left the other still blocking — and the
 * surface cheerfully reported „a megkeresés újra küldhető" while the send stayed
 * refused. Measured end to end: revoke → ok:true → isEmailSuppressed STILL true. A
 * message that names an outcome which did not happen is the same class of defect as
 * the counter that claimed two sent mails for one.
 *
 * So: every row carrying the SAME normalised address is lifted (each one logged — the
 * 0053 log is the evidence of the act, and an act on five rows is five facts), and the
 * result is then RE-MEASURED against the real suppression predicates. If something
 * still blocks — typically the PHONE key, which can reach rows under a different
 * address — the message says so instead of promising a send that will not happen.
 *
 * ⚠️ The phone-keyed rows are deliberately NOT lifted here. Over-revoking is the
 * dangerous direction: it would un-block a person who said stop, under an address the
 * operator never looked at. Naming the obstacle is honest; silently removing it is not.
 *
 * Idempotent: revoking an already active prospect is a no-op and writes no log entry
 * (an audit line for a state that did not change later reads as a real revocation).
 */
export async function resubscribeProspect(
  prospectId: string,
  actor: string,
  reason: string,
): Promise<{ ok: boolean; message: string }> {
  const ground = reason.trim();
  if (ground.length < 3) {
    return { ok: false, message: "Indoklás nélkül a leiratkozás nem vonható vissza — írd le, mire hivatkozva." };
  }
  const target = await db
    .selectFrom("prospect")
    .select(["id", "contact_email", "unsubscribed_at"])
    .where("id", "=", prospectId)
    .executeTakeFirst();
  if (!target || !target.unsubscribed_at) {
    return { ok: false, message: "Ez a prospect nem leiratkozott — nincs mit visszavonni." };
  }
  // The same PERSON key the opt-out check reads (plus-tag folded) — or a lifted row would
  // stay blocked by its own `+tag` twin.
  const key = recipientKey(target.contact_email);
  // No address on the row → there is no person-level key to follow; lift just this row.
  const lifted = await db
    .updateTable("prospect")
    .set({ unsubscribed_at: null })
    .where("unsubscribed_at", "is not", null)
    .where((eb) =>
      key
        ? eb.or([
            eb("id", "=", prospectId),
            sql<boolean>`${recipientKeySql("contact_email")} = ${key}`,
          ])
        : eb("id", "=", prospectId),
    )
    .returning("id")
    .execute();
  if (!lifted.length) return { ok: false, message: "Ez a prospect nem leiratkozott — nincs mit visszavonni." };
  await db
    .insertInto("prospect_optout_log")
    .values(lifted.map((row) => ({ prospect_id: row.id, action: "resubscribe", actor, reason: ground })))
    .execute();

  // ⛔ RE-MEASURE, don't assume. The claim "újra küldhető" is only true if the real
  // gates say so — and they read a phone key too. Imported lazily so this module keeps
  // no load-time dependency on the send pipeline.
  const [{ isEmailSuppressed }, { isPhoneSuppressed }, { normalizePhone }] = await Promise.all([
    import("../outreach/sendBatch.js"),
    import("../outreach/sendOutreachSms.js"),
    import("../sms/sender.js"),
  ]);
  const phoneRow = await db
    .selectFrom("prospect")
    .innerJoin("lead", "lead.id", "prospect.lead_id")
    .select("lead.raw as raw")
    .where("prospect.id", "=", prospectId)
    .executeTakeFirst();
  const rawPhone = ((phoneRow?.raw ?? {}) as { phone?: string }).phone;
  const phoneE164 = rawPhone ? normalizePhone(rawPhone) : null;
  const stillEmail = key ? await isEmailSuppressed(key) : false;
  const stillPhone = phoneE164 ? await isPhoneSuppressed(phoneE164) : false;

  const rows = lifted.length === 1 ? "1 követett linken" : `${lifted.length} követett linken`;
  if (!stillEmail && !stillPhone) {
    return { ok: true, message: `Leiratkozás visszavonva ${rows} — a megkeresés újra küldhető.` };
  }
  const why = stillEmail
    ? "ugyanerre a címre egy másik sor még leiratkozottként áll"
    : "ehhez a személyhez tartozó TELEFONSZÁM egy másik lead során még leiratkozottként áll";
  return {
    ok: true,
    message: `Leiratkozás visszavonva ${rows} — de a megkeresés MÉG NEM küldhető: ${why}. Keresd meg azt a sort is.`,
  };
}

// ── Scrape history + pilot funnel report (PILOT.md §7d ① — internal UI) ────────

export interface ScrapeRunView {
  readonly id: string;
  readonly regionLabel: string;
  readonly status: string;
  readonly startedAt: Date | null;
  readonly finishedAt: Date | null;
  /** Last life sign (0066) — NULL on runs that predate the heartbeat. */
  readonly heartbeatAt: Date | null;
  readonly stats: Record<string, unknown>;
  readonly error: string | null;
}

/**
 * Recent scrape runs with their definition labels (newest first).
 *
 * Reaps the runs that stopped breathing FIRST: a scrape killed from the outside
 * (deploy restarts the console → systemd kills the whole cgroup, the spawned CLI
 * with it) cannot close its own row, so without this the list would keep showing
 * a days-dead process as 'running'. The reap happens on the read path on purpose
 * — the screen that makes the claim is the one that must earn it; a timer could
 * be down exactly when the claim is displayed.
 */
export async function getScrapeRuns(limit = 15): Promise<ScrapeRunView[]> {
  await reapStaleScrapeRuns().catch((e) => {
    console.error(`[scrape] megszakadt-futás zárás hiba: ${(e as Error).message}`);
  });
  const rows = await db
    .selectFrom("scrape_run")
    .innerJoin("scraper_definition", "scraper_definition.id", "scrape_run.scraper_definition_id")
    .select([
      "scrape_run.id as id",
      "scraper_definition.label as regionLabel",
      "scrape_run.status as status",
      "scrape_run.started_at as startedAt",
      "scrape_run.finished_at as finishedAt",
      "scrape_run.heartbeat_at as heartbeatAt",
      "scrape_run.stats as stats",
      "scrape_run.error as error",
    ])
    .orderBy("scrape_run.created_at", "desc")
    .limit(limit)
    .execute();
  return rows.map((r) => ({ ...r, stats: (r.stats ?? {}) as Record<string, unknown> }));
}

export interface FunnelCounts {
  readonly prospects: number;
  readonly sent: number;
  readonly opened: number;
  readonly returned: number;
  readonly moduleTouched: number;
  readonly orderIntent: number;
  readonly converted: number;
  readonly unsubscribed: number;
  /** H1 numerator: opened AND actually sent (dev-era prospects can open unsent). */
  readonly openedOfSent: number;
  /** H5 numerator: order-intent AND actually sent. */
  readonly orderIntentOfSent: number;
}

export interface SegmentFunnelRow extends FunnelCounts {
  readonly segment: string;
}

export interface FunnelReport {
  readonly total: FunnelCounts;
  readonly segments: SegmentFunnelRow[];
  readonly leadTotals: { readonly players: number; readonly leads: number; readonly mocks: number; readonly approved: number };
}

/** Ordinal prospect statuses — never regress (0009), so >= threshold counts work. */
const STATUS_ORDER = ["created", "sent", "opened", "engaged", "order_intent", "converted"];

function atLeast(status: string, threshold: string): boolean {
  return STATUS_ORDER.indexOf(status) >= STATUS_ORDER.indexOf(threshold);
}

/**
 * H1–H5 funnel report (PILOT.md §4). Counts are prospect-based:
 *  sent      = outreach actually sent (sent_at, the H1 base)
 *  opened    = at least one tracked pageload (H1 numerator)
 *  returned  = >1 tracked view (H2)
 *  moduleTouched = any module_add event (H3)
 *  orderIntent / converted = funnel tail (H4, H5)
 */
export async function getFunnelReport(): Promise<FunnelReport> {
  const prospects = await db
    .selectFrom("prospect")
    .leftJoin(
      db
        .selectFrom("mock_view")
        .select(["prospect_id", db.fn.countAll().as("views")])
        .where((eb) => eb.or([eb("device", "is", null), eb("device", "!=", "bot")]))
        .groupBy("prospect_id")
        .as("v"),
      (join) => join.onRef("v.prospect_id", "=", "prospect.id"),
    )
    .leftJoin(
      db
        .selectFrom("mock_event")
        .innerJoin("mock_view", "mock_view.id", "mock_event.mock_view_id")
        .select(["mock_view.prospect_id as pid", db.fn.countAll().as("adds")])
        .where("mock_event.type", "=", "module_add")
        .groupBy("mock_view.prospect_id")
        .as("e"),
      (join) => join.onRef("e.pid", "=", "prospect.id"),
    )
    .select([
      "prospect.segment as segment",
      "prospect.status as status",
      // only a DELIVERED outreach is a send (owner 2026-11-30, outreach/delivered.ts)
      sql<Date | string | null>`case when ${touchDeliveredSql("prospect")} then prospect.sent_at end`.as("sentAt"),
      "prospect.unsubscribed_at as unsubscribedAt",
      "v.views as views",
      "e.adds as adds",
    ])
    .execute();

  const empty = (): FunnelCounts => ({
    prospects: 0,
    sent: 0,
    opened: 0,
    returned: 0,
    moduleTouched: 0,
    orderIntent: 0,
    converted: 0,
    unsubscribed: 0,
    openedOfSent: 0,
    orderIntentOfSent: 0,
  });
  const acc = (c: FunnelCounts, p: (typeof prospects)[number]): FunnelCounts => {
    const opened = Number(p.views ?? 0) > 0 || atLeast(p.status, "opened");
    const intent = atLeast(p.status, "order_intent");
    return {
      prospects: c.prospects + 1,
      sent: c.sent + (p.sentAt ? 1 : 0),
      opened: c.opened + (opened ? 1 : 0),
      returned: c.returned + (Number(p.views ?? 0) > 1 ? 1 : 0),
      moduleTouched: c.moduleTouched + (Number(p.adds ?? 0) > 0 ? 1 : 0),
      orderIntent: c.orderIntent + (intent ? 1 : 0),
      converted: c.converted + (atLeast(p.status, "converted") ? 1 : 0),
      unsubscribed: c.unsubscribed + (p.unsubscribedAt ? 1 : 0),
      openedOfSent: c.openedOfSent + (opened && p.sentAt ? 1 : 0),
      orderIntentOfSent: c.orderIntentOfSent + (intent && p.sentAt ? 1 : 0),
    };
  };

  let total = empty();
  const bySeg = new Map<string, FunnelCounts>();
  for (const p of prospects) {
    total = acc(total, p);
    const seg = p.segment ?? "ismeretlen";
    bySeg.set(seg, acc(bySeg.get(seg) ?? empty(), p));
  }

  const players = await db.selectFrom("lead").select(db.fn.countAll().as("n")).executeTakeFirst();
  // The dashboard chip must count EXACTLY what `/leads` shows when the operator clicks
  // it — the old SQL counted qualification alone (disqualified rows and zero-material
  // rows included), so the chip said 267 and the list it linked to said 260, with
  // nothing explaining the gap (Elek FK-003, 2026-09-11).
  // Elek IT P-1: one COUNT with the default query's predicate — the dashboard loaded the whole
  // lead list (every row, every mock, every prospect) for this one number.
  // scripts/lead-count-parity-check.mts holds it equal to listLeadPage(defaultLeadQuery()).
  const workableCount = await countWorkableLeads();
  const mocks = await db.selectFrom("mock_artifact").select(db.fn.countAll().as("n")).executeTakeFirst();
  const approved = await db
    .selectFrom("mock_artifact")
    .select(db.fn.countAll().as("n"))
    .where("status", "=", "approved")
    .executeTakeFirst();

  return {
    total,
    segments: [...bySeg.entries()]
      .map(([segment, c]) => ({ segment, ...c }))
      .sort((a, b) => b.prospects - a.prospects),
    leadTotals: {
      players: Number(players?.n ?? 0),
      leads: workableCount,
      mocks: Number(mocks?.n ?? 0),
      approved: Number(approved?.n ?? 0),
    },
  };
}

// ── Scrape areas (0018) + map view ──────────────────────────────────────────

export interface RegionRow {
  readonly id: string;
  readonly label: string;
  readonly south: number;
  readonly west: number;
  readonly north: number;
  readonly east: number;
  /** Circle model (0019): what the operator actually set. */
  readonly centerLat: number | null;
  readonly centerLon: number | null;
  readonly radiusKm: number | null;
  readonly active: boolean;
  /** How many leads have been scraped in runs of this region (coverage signal). */
  readonly leadCount: number;
}

/** All scrape areas (including inactive) with their lead counts, for the admin UI. */
export async function listRegions(): Promise<RegionRow[]> {
  const rows = await db
    .selectFrom("region")
    .select([
      "id", "label", "south", "west", "north", "east", "active",
      "center_lat as centerLat", "center_lon as centerLon", "radius_km as radiusKm",
    ])
    .orderBy("label")
    .execute();
  // Lead counts per region id: scrape_run rows carry the region through the
  // scraper_definition query (region id is the definition's region field).
  const counts = await db
    .selectFrom("lead")
    .innerJoin("scrape_run", "scrape_run.id", "lead.scrape_run_id")
    .innerJoin("scraper_definition", "scraper_definition.id", "scrape_run.scraper_definition_id")
    .select(["scraper_definition.region as region", sql<string>`count(*)`.as("n")])
    .groupBy("scraper_definition.region")
    .execute();
  const byRegion = new Map(counts.map((c) => [c.region, Number(c.n)]));
  return rows.map((r) => ({ ...r, leadCount: byRegion.get(r.id) ?? 0 }));
}

/**
 * Create or update a CIRCULAR scrape area (0019). The operator sets a center and a
 * radius; the enclosing bbox is derived here so the sources (which query rectangles)
 * need no change, and the scraper filters back to the circle.
 *
 * The area's COUNTRY comes from its center coordinate (ADR-0437 ②, the ADR-0040 rule for
 * leads applied to the area): reverse-geocoded on every save. Until 2026-11-11 the form had
 * no country and every area — Makarska and Nesebar too — was stored as the column default
 * "HU". ⛔ A NEW area whose center cannot be located is refused (thrown), not defaulted; an
 * existing one keeps the country it had.
 */
export async function saveRegion(input: {
  id: string;
  label: string;
  centerLat: number;
  centerLon: number;
  radiusKm: number;
  active: boolean;
}): Promise<void> {
  const now = new Date();
  const [south, west, north, east] = circleToBbox(
    input.centerLat,
    input.centerLon,
    input.radiusKm,
  );
  const geo = await reverseGeocode(input.centerLat, input.centerLon).catch(() => ({ country: undefined }));
  const country = resolveCountryCode(geo.country);
  if (!country) {
    const existing = await db.selectFrom("region").select("id").where("id", "=", input.id).executeTakeFirst();
    if (!existing) throw new Error(`A terület (${input.id}) országa nem állapítható meg a középpontból — nem mentettem`); // i18n-exempt: operátori hiba
    console.error(`[region] ${input.id}: a középpont országa most nem állapítható meg — a tárolt ország marad`); // i18n-exempt: operátori napló
  }
  const values = {
    id: input.id,
    label: input.label,
    south, west, north, east,
    center_lat: input.centerLat,
    center_lon: input.centerLon,
    radius_km: input.radiusKm,
    active: input.active,
    ...(country ? { country } : {}),
  };
  await db
    .insertInto("region")
    .values({ ...values, updated_at: now as unknown as never })
    .onConflict((oc) =>
      oc.column("id").doUpdateSet({
        ...values,
        updated_at: now as unknown as never,
      }),
    )
    .execute();
}

/** Retire an area: kept for history (runs reference it), hidden from the launcher. */
export async function deactivateRegion(id: string): Promise<void> {
  await db
    .updateTable("region")
    .set({ active: false, updated_at: new Date() as unknown as never })
    .where("id", "=", id)
    .execute();
}

export interface MapLead {
  readonly id: string;
  readonly name: string;
  readonly lat: number;
  readonly lon: number;
  readonly qualification: string | null;
  readonly lifecycle: string;
  readonly address: string | null;
}

/** Geo-located leads for the map view (only rows that actually have coordinates). */
export async function listLeadsForMap(): Promise<MapLead[]> {
  const rows = await db
    .selectFrom("lead")
    .select(["id", "name", "lat", "lng", "qualification", "lifecycle_status as lifecycle", "address"])
    .where("lat", "is not", null)
    .where("lng", "is not", null)
    .execute();
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    lat: Number(r.lat),
    lon: Number(r.lng),
    qualification: r.qualification,
    lifecycle: String(r.lifecycle),
    address: r.address,
  }));
}


/** Operator ruling: this player is NOT a target (wrong segment, closed, chain, bad data).
 *  Kept in the DB (never deleted) so the same lead is not re-worked after a re-scrape;
 *  the reason is recorded on the lead's raw payload for later segment analysis. */
export async function disqualifyLead(id: string, reason: string): Promise<void> {
  const row = await db
    .selectFrom("lead")
    .select("raw")
    .where("id", "=", id)
    .executeTakeFirst();
  if (!row) return;
  const raw = { ...(row.raw as Record<string, unknown>), disqualifiedReason: reason };
  // A ruled-out lead is never sent (zart-check, 2026-12-08): its rows still waiting in the chain — on the owner's page
  // (held) or in the send queue (queued) — are cancelled with the reason, as excludeFixMark does; a sent row stays.
  await db.transaction().execute(async (tx) => {
    await tx
      .updateTable("lead")
      .set({ lifecycle_status: "disqualified", raw: JSON.stringify(raw) })
      .where("id", "=", id)
      .execute();
    await tx
      .updateTable("outreach_dispatch")
      .set({ status: "cancelled", note: `kizárva — ${reason}`.slice(0, 1000) })
      .where("lead_id", "=", id)
      .where("status", "in", ["held", "queued"])
      .execute();
  });
}

/** The dev-side contact searchers' names (raw.contactSearchTried.sources keys): Google e-mail pool, mass contact search,
 *  the HU accommodation register, the HR tourist-board lists. */
export const CONTACT_SEARCH_SOURCES = ["google", "tomeges", "ft", "tz"] as const;

/** A dev-side contact searcher looked at this lead and found no provable address (futószalag 2nd station, 2026-12-10).
 *  Merged atomically into raw.contactSearchTried = {at, sources: {<source>: at}}: the run sheet then tells a lead nobody
 *  searched from one every source already tried (the dev searchers write through the console, never the DB directly).
 *  Returns false for an unknown source or lead. */
export async function markContactSearchTried(id: string, source: string, at: Date = new Date()): Promise<boolean> {
  if (!(CONTACT_SEARCH_SOURCES as readonly string[]).includes(source)) return false;
  const ts = at.toISOString();
  const r = await sql`update lead set raw = jsonb_set(
        raw || jsonb_build_object('contactSearchTried', coalesce(raw->'contactSearchTried', '{}'::jsonb) || jsonb_build_object('at', ${ts}::text)),
        '{contactSearchTried,sources}',
        coalesce(raw->'contactSearchTried'->'sources', '{}'::jsonb) || jsonb_build_object(${source}::text, ${ts}::text))
      where id = ${id}::uuid`.execute(db);
  return Number(r.numAffectedRows ?? 0) > 0;
}

/** Undo a disqualification (back to the entry state). */
export async function requalifyLead(id: string): Promise<void> {
  const row = await db
    .selectFrom("lead")
    .select("raw")
    .where("id", "=", id)
    .executeTakeFirst();
  if (!row) return;
  const raw = { ...(row.raw as Record<string, unknown>) };
  delete raw.disqualifiedReason;
  await db
    .updateTable("lead")
    .set({ lifecycle_status: "qualified", raw: JSON.stringify(raw) })
    .where("id", "=", id)
    .where("lifecycle_status", "=", "disqualified")
    .execute();
}

/**
 * Record Google Places as a SOURCE of this lead's data, from the on-demand photo
 * lookup that just ran.
 *
 * WHY: enrichPlaces skips leads that already have a phone AND photos (a Places
 * call costs money), so their `sources` stayed at the discovery-time value — the lead
 * page showed "Források: OpenStreetMap" while every photo next to it had come
 * from Places. The photo route performs the lookup anyway, so recording it here
 * is free and makes the provenance line honest.
 *
 * Only for a non-low confidence match: a low-band match is not attributed to the
 * lead at all (A4 gate), so it must not appear as a source either.
 */
export async function markPlacesSource(
  leadId: string,
  placeId: string,
): Promise<void> {
  const row = await db
    .selectFrom("lead")
    .select("raw")
    .where("id", "=", leadId)
    .executeTakeFirst();
  if (!row) return;
  const raw = { ...(row.raw as Record<string, unknown>) };
  const sources = Array.isArray(raw.sources) ? [...(raw.sources as string[])] : [];
  const refs = { ...((raw.sourceRefs as Record<string, string>) ?? {}) };
  if (sources.includes("google_places") && refs.google_places === placeId) return;
  if (!sources.includes("google_places")) sources.push("google_places");
  refs.google_places = placeId;
  await db
    .updateTable("lead")
    .set({ raw: JSON.stringify({ ...raw, sources, sourceRefs: refs }) })
    .where("id", "=", leadId)
    .execute();
}

// ── ADR-0430: the lead page's messenger card (approved plan design-refs/console/messenger-meres) ──

export interface MessengerOutreachView {
  readonly outboxId: string;
  /** Where it went; null while queued / failed. */
  readonly channel: "mms" | "viber" | "whatsapp" | null;
  readonly status: "queued" | "sending" | "sent" | "failed" | "unknown";
  readonly lastError: string | null;
  readonly createdAt: Date;
  readonly sentAt: Date | null;
  readonly receipt: "sent" | "delivered" | "read" | null;
  readonly deliveredAt: Date | null;
  readonly readAt: Date | null;
  readonly peerSeenBefore: string | null;
  readonly peerSeenLast: string | null;
  readonly checkedAt: Date | null;
  /** The caption that went (or goes) with the image on a messenger; null = MMS only. */
  readonly text: string | null;
  /** The owner's MMS+SMS fallback of an unseen messenger send, if queued / sent. */
  readonly fallback: { readonly status: string; readonly sentAt: Date | null } | null;
  /** The lead's first reply after the send, if any. */
  readonly reply: { readonly id: string; readonly at: Date; readonly body: string; readonly channel: string } | null;
  /** The phone's Viber / WhatsApp read of the number (approval-time presence), if any. */
  readonly presence: { readonly whatsapp: string; readonly viber: string; readonly viberSeen: string | null; readonly checkedAt: Date } | null;
}

/** The prospect's mobile outreach row (the newest non-fallback queue row) with its measurements. */
export async function messengerOutreachOf(prospectId: string, phoneE164: string | null): Promise<MessengerOutreachView | null> {
  const row = await db
    .selectFrom("mms_outbox")
    .select([
      "id",
      "channel",
      "status",
      "last_error",
      "created_at",
      "sent_at",
      "receipt",
      "delivered_at",
      "read_at",
      "peer_seen_before",
      "peer_seen_last",
      "checked_at",
      "messenger_text",
    ])
    .where("prospect_id", "=", prospectId)
    .where("fallback_of", "is", null)
    .orderBy("created_at", "desc")
    .executeTakeFirst();
  if (!row) return null;
  const fb = await db
    .selectFrom("mms_outbox")
    .select(["status", "sent_at"])
    .where("fallback_of", "=", row.id)
    .orderBy("created_at", "desc")
    .executeTakeFirst();
  const rep = await db
    .selectFrom("outreach_reply as r")
    .innerJoin("prospect as p", "p.lead_id", "r.lead_id")
    .select(["r.id", "r.received_at", "r.body", "r.channel"])
    .where("p.id", "=", prospectId)
    .orderBy("r.received_at", "asc")
    .executeTakeFirst();
  const pres = phoneE164
    ? await db.selectFrom("messenger_presence").selectAll().where("phone", "=", phoneE164).executeTakeFirst()
    : undefined;
  const d = (v: unknown): Date | null => (v ? new Date(v as string) : null);
  return {
    outboxId: row.id,
    channel: row.channel,
    status: row.status,
    lastError: row.last_error,
    createdAt: new Date(row.created_at as unknown as string),
    sentAt: d(row.sent_at),
    receipt: row.receipt,
    deliveredAt: d(row.delivered_at),
    readAt: d(row.read_at),
    peerSeenBefore: row.peer_seen_before,
    peerSeenLast: row.peer_seen_last,
    checkedAt: d(row.checked_at),
    text: row.messenger_text,
    fallback: fb ? { status: fb.status, sentAt: d(fb.sent_at) } : null,
    reply: rep ? { id: rep.id, at: new Date(rep.received_at as unknown as string), body: rep.body, channel: rep.channel } : null,
    presence: pres ? { whatsapp: pres.whatsapp, viber: pres.viber, viberSeen: pres.viber_seen, checkedAt: new Date(pres.checked_at as unknown as string) } : null,
  };
}

/** The raw JPEG of a queue row — the conversation / lead card show the image that went out. */
export async function mmsOutboxImage(outboxId: string): Promise<Buffer | null> {
  const r = await db.selectFrom("mms_outbox").select("image").where("id", "=", outboxId).executeTakeFirst();
  return r ? Buffer.from(r.image) : null;
}
