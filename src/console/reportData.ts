// Report data layer — the ONE object the Riport pages (Tölcsér, Viselkedés) render
// from (ADR „Riport-modul", frozen plan: assets/design-refs/console/riport/README.md).
//
// Shape of the computation: the pilot is hundreds of tracked links and a few thousand
// events, so we load the sent prospects + their visits/events/orders ONCE and fold in
// TypeScript — every panel (funnel, times, cohorts, device, exit map, reasons) reads the
// same per-prospect facts, so two panels can never disagree about who "opened" or
// "paid". When the volume outgrows this (tens of thousands of links) the fold moves to
// SQL; the facts and their definitions stay as written here.
//
// Definitions (README ③) — the lap shows them under the stage names:
//   sent     = prospect.sent_at (first touch on ANY channel, ADR-0082/0122)
//   opened   = at least one mock_view (a HUMAN signal: POST /p/:token/view, ADR-0291)
//   deep     = module/preset touched OR scroll ≥ 50 % in any visit
//   trialed  = free_trial.started_at (ADR-0342 „Mérés": the TABLE is the truth; the
//              mock_event 'trial_start' only marks the visit). Matched on free_trial.prospect_id
//              (startTrial always stamps the link the form was sent from); a row without one
//              falls back to the lead's latest send at/before the start. A trial counts once
//              it PROVISIONED (tenant_id set) or moved on (converted / lapsed / purged — a purged
//              row still started); a claim that never finished (crash, tenant_id NULL, active)
//              is not a trial.
//   ordered  = first order_intent.submitted_at
//   paid     = first payment.status='paid' — from the PAYMENT table, never prospect.status
//   mail opened = the cold letter's hero image was fetched by a PERSON (email_open kind='open',
//              own=false; ADR-0462, src/outreach/emailOpen.ts). Only letters sent since the image
//              rides remotely count (`mailTracked`: e-mail sent at/after the first send that ever
//              produced an email_open row — 2026-11-23 on prod); Apple's delivery prefetch and
//              scanners are counted apart and never as an open. A mail client that blocks images
//              hides a real open, so the measure UNDERCOUNTS outside Gmail. First round only: the
//              follow-up letter carries no remote image. An 'open' within 60 s of the send is the
//              Gmail scanner (emailOpen.ts MAIL_OPEN_MIN_DELAY_MS) and counts as a bot, old rows too.
// Conversion tree (ADR-0510, 07-CONVERSION-TREE.md §B; section on the Tölcsér page) — the e-mail cohort
// (an e-mail went out: mailDomain set), every state counted as „reached at least this far”, so the flow
// never runs uphill (a lead that touched the offer without scrolling half-way still passed 6):
//   5 tervet nyitott = opened · 6 végignézte = a visit with scroll ≥ 50 % (`halfViewedAt`) ·
//   7 ajánlathoz nyúlt = mock_event trial_open · plan_view_click · pkg_open · panel_open · checkout_step
//   (`offerAt`) · 8 próba / rendelés = trialed or ordered · 9 fizetett = paid · 4 levelet nyitott = the
//   letter-open measure above (partial) · visszatérő = visits on ≥ 2 different days (`visitDays`, the
//   lead's own calendar). 0, 2, 3 and 10 are blind spots: no number, never zero.
// trialed is a SIDE stage, not a rung between deep and ordered: a buyer may never trial, and
// a trialist who continues DOES submit an order_intent (/p/:token/folytatas posts to
// /p/:token/request), so it also counts as ordered/paid. `ordered`/`paid` keep their
// definitions — starting a trial is not an order.
// Only SENT links count (ADR-0139): own opens / tests on an unsent link are not interest.
// Our own TEST leads never count (owner, 2026-10-26: "most is torzítva van az éles tesztek
// alatt megvásárolt / látogatások miatt"): a [TESZT]-named lead or the Elek park lead is a
// live test sent to our own mailbox — measured that day, those 4 sent links carried EVERY
// trial, order and payment of the funnel (real: 0). Dropped here, before any join, so their
// visits, trials, orders and replies leave every panel at once.
// The funnel is the FIRST cold touch. A lead that later got the retroactive trial letter
// (trial_campaign, ADR-0348 — the second touch, same /p/ link) would otherwise credit its later
// visits, trial, order, reply and unsubscribe to the first letter (owner, 2026-10-26: „hogy
// lehetne … hogy ne torzítson?”). The second letter's sent_at is a per-lead CUT: nothing at
// or after it counts here.
// COUNTRY (ország-réteg 3/3, ADR-0437): every prospect carries its LEAD's country (raw.country
// → the scrape area's, the countryOf() order) and that country's zone. The page can be scoped
// to one country (`ctry`, like the lead-type filter) and broken down by it; the send hour and
// the „Mikor nyitják” grid are in the LEAD's local time — a Czech lodging opening at 9 is 9 in
// Prague, not a Budapest hour. A prospect whose country has no layer row reads the app zone.

import { emailBouncedSql, withoutUndeliveredEmail } from "../outreach/delivered.js";
import { db } from "../db/client.js";
import { isTestLeadName } from "../outreach/ownerTestPhone.js";
import { ELEK_LEAD_NAME } from "../elek/park.js";
import { sql } from "kysely";
import { swr } from "./swrCache.js";
import { partsIn, APP_TZ, addIsoDays, isoDayDiff, isoDayIn, midnightIn, todayIn } from "../text/zoneTime.js";
import { countryConfig, countryConfigSync, countryOf } from "../country.js";
import { tooSoonAfterSend } from "../outreach/emailOpen.js";
import { ownCopySuspect } from "../outreach/ownCopyViews.js";
import { BLIND_TRANSITIONS, TASK_AFTER_MIN_PARENT, TASK_AFTER_WAIT_DAYS } from "./conversionTree.js";
import {
  EXIT_REASONS,
  EXPECTED_STATED,
  STATED_REASONS,
  inferExitReason,
  signalsFromEvents,
  type ExitReason,
  type RawEvent,
  type StatedReason,
} from "../analytics/exitReason.js";

export type ReportDays = 0 | 7 | 30 | 90;
export type ReportDim = "segment" | "channel" | "device" | "style" | "hour" | "country" | "mailbox";
export const REPORT_DIMS: readonly ReportDim[] = ["segment", "channel", "device", "style", "hour", "country", "mailbox"];
/** Country filter: "all", or the lead's ISO-2 ("" = no known country). Scopes EVERY metric, like `seg`. */
export type ReportCountry = string;
/** One chip of the shared country strip: a country (ISO-2, "" = unknown) and the tab's rows in it. */
export interface CountryCount {
  readonly iso: string;
  readonly n: number;
}
/** The `ctry` query param → ReportCountry: an ISO-2 code, "" for "-" (unknown), else "all". */
export function parseReportCountry(raw: string | null | undefined): ReportCountry {
  const up = (raw ?? "all").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(up) ? up : up === "-" ? "" : "all";
}
/** True when a row of country `iso` (null/undefined = unknown) is inside the filter. */
export const inReportCountry = (filter: ReportCountry, iso: string | null | undefined): boolean => filter === "all" || (iso ?? "") === filter;
/** Rows per country, most first (the strip's chip numbers). */
export function countCountries<T>(rows: readonly T[], countryOfRow: (r: T) => string | null | undefined): CountryCount[] {
  const by = new Map<string, number>();
  for (const r of rows) {
    const k = countryOfRow(r) ?? "";
    by.set(k, (by.get(k) ?? 0) + 1);
  }
  return [...by.entries()].map(([iso, n]) => ({ iso, n })).sort((a, b) => b.n - a.n || a.iso.localeCompare(b.iso));
}
/** Lead-type filter (prospect.segment; NULL folds to "ismeretlen"): scopes EVERY metric on the page. */
export const REPORT_SEGS = ["nincs_honlap", "0_labnyom", "van_labnyom", "elavult", "ismeretlen"] as const;
export type ReportSeg = (typeof REPORT_SEGS)[number] | "all";
export const REPORT_RANGES: readonly ReportDays[] = [7, 30, 90, 0];

/** The funnel's period chips (Tölcsér + Viselkedés): „Ma” first and the default (owner, 2026-11-04). */
export type ReportPresetKey = "today" | "7" | "30" | "90" | "0";
export const REPORT_PRESETS: readonly ReportPresetKey[] = ["today", "7", "30", "90", "0"];

/**
 * The send-date window the funnel folds over. Presets keep their old rolling meaning (7/30/90
 * days back from now, 0 = all); „today” = Budapest midnight → now; „custom” = whole Budapest
 * calendar days from..to, both inclusive. The previous window (for the cards' delta) is the
 * same length right before `fromMs`.
 */
export interface ReportPeriod {
  readonly key: ReportPresetKey | "custom";
  /** "YYYY-MM-DD" (Budapest) — set for today and custom, null for the rolling presets. */
  readonly from: string | null;
  readonly to: string | null;
  readonly fromMs: number;
  /** Exclusive end; `now` for everything but a custom range that ends before today. */
  readonly toMs: number;
  /** Calendar days the window spans (0 = all time) — the label and the timeline read it. */
  readonly spanDays: number;
}

const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Builds the period from the query (`days` preset, or `from`+`to`); invalid input → `fallback`. */
export function reportPeriod(
  days: string | number | null,
  from: string | null = null,
  to: string | null = null,
  now = new Date(),
  fallback: ReportPresetKey = "today",
): ReportPeriod {
  const today = todayIn(APP_TZ, now);
  if (from && to && ISO_DAY_RE.test(from) && ISO_DAY_RE.test(to) && !Number.isNaN(Date.parse(from)) && !Number.isNaN(Date.parse(to))) {
    let [a, b] = from <= to ? [from, to] : [to, from];
    if (b > today) b = today;
    if (a > b) a = b;
    const fromMs = midnightIn(a, APP_TZ).getTime();
    const toMs = Math.min(now.getTime(), midnightIn(addIsoDays(b, 1), APP_TZ).getTime());
    return { key: "custom", from: a, to: b, fromMs, toMs, spanDays: isoDayDiff(a, b) + 1 };
  }
  const k = String(days ?? fallback) as ReportPresetKey;
  const key: ReportPresetKey = (REPORT_PRESETS as readonly string[]).includes(k) ? k : fallback;
  if (key === "today") return { key, from: today, to: today, fromMs: midnightIn(today, APP_TZ).getTime(), toMs: now.getTime(), spanDays: 1 };
  const n = Number(key);
  return { key, from: null, to: null, fromMs: n ? now.getTime() - n * DAY : -Infinity, toMs: now.getTime(), spanDays: n };
}

export type Device = "mobile" | "tablet" | "desktop" | "bot" | "unknown";
export type Channel = "email" | "sms" | "mms" | "email_sms" | "manual";

/** The mock page's sections in reading order — the exit map's rows (README ⑭). */
export const EXIT_SECTIONS = [
  "hero",
  "gallery",
  "rooms",
  // Owner 2026-12-11: the booking section moved up right after the rooms, the map and the
  // contact close the plan — and each of the three gets its own row (sectionOrder.ts).
  "booking",
  "amenities",
  "reviews",
  "map",
  "contact",
  // The Citoviso block after the plan (p-lap-vegleges „cit-pend”, owner 12-11: „nem a térkép a
  // vége!”): the seam, the plan picker, the price card, the questions — in the page's order.
  "seam",
  "plans",
  "price",
  "faq",
  "panel",
  "billing",
  "payment",
] as const;
export type ExitSection = (typeof EXIT_SECTIONS)[number];

/** ADR-XXXX: the offer video's funnel, one count per lead (not per play). */
export interface VideoStats {
  /** Leads who started the video at least once. */
  readonly opened: number;
  /** …of them, the FIRST start was the auto-open on scrolling / the „Mit kap?” button. */
  readonly auto: number;
  readonly button: number;
  /** Leads who watched it to the end at least once. */
  readonly ended: number;
  /** reached[i] = leads whose deepest scene was ≥ i+1 (6 scenes). */
  readonly reached: readonly number[];
  /** stopped[i] = leads who never finished and whose deepest scene was i+1 (where they gave up). */
  readonly stopped: readonly number[];
  /** How the non-finishers' LAST close happened (x / backdrop / esc / leave / cta). */
  readonly closeHow: Readonly<Record<string, number>>;
  /** Leads who pressed the trial / order button at the video's end. */
  readonly ctaTrial: number;
  readonly ctaOrder: number;
  /** Median seconds watched per lead (the longest play). */
  readonly secondsMedian: number;
}

/** ADR-XXXX: fold one lead's offer-video events (all visits, time order) into the funnel. */
export function videoStatsOf(eventsPerLead: readonly (readonly RawEvent[])[]): VideoStats {
  const scenes = 6;
  const reached = Array<number>(scenes).fill(0);
  const stopped = Array<number>(scenes).fill(0);
  const closeHow: Record<string, number> = {};
  const secs: number[] = [];
  let opened = 0, auto = 0, button = 0, ended = 0, ctaTrial = 0, ctaOrder = 0;
  const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  for (const evs of eventsPerLead) {
    const opens = evs.filter((e) => e.type === "video_open");
    if (!opens.length) continue;
    opened++;
    const via = (opens[0]!.payload as { via?: unknown } | null)?.via;
    if (via === "auto") auto++;
    else button++;
    let max = 1, done = false, best = 0, lastHow = "";
    for (const e of evs) {
      const p = (e.payload ?? {}) as Record<string, unknown>;
      if (e.type === "video_scene") max = Math.max(max, Math.min(scenes, num(p.n)));
      if (e.type === "video_end") { done = true; max = scenes; best = Math.max(best, num(p.s)); }
      if (e.type === "video_close") { lastHow = String(p.via ?? ""); best = Math.max(best, num(p.t)); if (p.ended === true) done = true; max = Math.max(max, Math.min(scenes, num(p.max))); }
      if (e.type === "video_cta") { if (p.kind === "trial") ctaTrial++; else ctaOrder++; }
    }
    for (let i = 0; i < max; i++) reached[i]!++;
    if (done) ended++;
    else {
      stopped[max - 1]!++;
      if (lastHow) closeHow[lastHow] = (closeHow[lastHow] ?? 0) + 1;
    }
    secs.push(best);
  }
  secs.sort((a, b) => a - b);
  const secondsMedian = secs.length ? secs[Math.floor((secs.length - 1) / 2)]! : 0;
  return { opened, auto, button, ended, reached, stopped, closeHow, ctaTrial, ctaOrder, secondsMedian };
}

export interface Visit {
  readonly id: string;
  readonly startedAt: Date;
  readonly device: Device;
  readonly dwellSeconds: number;
  readonly maxScroll: number;
  readonly moduleTouched: boolean;
  readonly presetChanges: number;
  readonly moduleChanges: number;
  readonly panelOpened: boolean;
  /** Deepest section reached (index into EXIT_SECTIONS), -1 = none reported. */
  readonly lastSection: number;
  readonly events: readonly RawEvent[];
  /** „Honnan nyitották” (0132): which message's link opened this visit — see attributeOpen(). */
  readonly openSource?: OpenSource;
  /** true = the link's own channel letter said it; false = inferred (send order / referrer). */
  readonly openSourceSure?: boolean;
}

/** Where a visit came from. `unknown` = an old, untagged link the lead got on 2+ channels. */
/** `followup` = the non-opener follow-up letter (`?f`, ADR-0442) — only ever a sure, tagged open. */
/** `behavior` = the behaviour message, the second contact (`?b`, ADR-0439) — only ever a sure, tagged open. */
export type OpenSource = "email" | "sms" | "viber" | "whatsapp" | "followup" | "behavior" | "unknown";
export const OPEN_SOURCES: readonly OpenSource[] = ["email", "sms", "viber", "whatsapp", "followup", "behavior", "unknown"];
/** The first send of the LINK per channel (before the second-touch cut). */
export type ChannelTouches = Readonly<Partial<Record<Exclude<OpenSource, "unknown">, Date>>>;

export interface OpenSourceLead {
  readonly prospectId: string;
  readonly leadId: string;
  readonly leadName: string;
  /** Visits of this lead from this source. */
  readonly visits: number;
  readonly lastVisitAt: Date;
  readonly sure: boolean;
  /** Seconds spent on the page over these visits (owner, 2026-12-02). */
  readonly dwellSeconds: number;
}

export interface OpenSourceRow {
  readonly source: OpenSource;
  /** Sent links that went out on this channel (null for `unknown`). */
  readonly got: number | null;
  /** Leads with at least one visit from this source (a lead may sit in two rows). */
  readonly openers: number;
  readonly views: number;
  /** Of `openers`: leads with at least one channel-tagged visit from here. */
  readonly sure: number;
  readonly inferred: number;
  /** Most recent visit first. */
  readonly leads: readonly OpenSourceLead[];
}

export interface ProspectFacts {
  readonly id: string;
  /** Visits left out as possibly the owner opening his unmarked copy (ownCopyViews.ts); absent = 0. */
  readonly ownCopyViews?: number;
  readonly leadId: string;
  readonly leadName: string;
  readonly segment: string;
  readonly channel: Channel;
  readonly style: string;
  /** The mock's art template id (`inputs.template`, src/engine/templates.ts), "ismeretlen" when absent. */
  readonly template: string;
  readonly sentAt: Date;
  /** Hour of the send in the LEAD's local time (its country's zone; ADR-0288 for HU). */
  readonly sentHour: number;
  /** The lead's country, ISO-2 ("" = unknown); absent in old fixtures = unknown. */
  readonly country?: string;
  /** The lead's country zone (IANA); absent = the app zone. */
  readonly timeZone?: string;
  readonly visits: readonly Visit[];
  readonly openedAt: Date | null;
  readonly deepAt: Date | null;
  /** free_trial.started_at of this send's trial (see the header definition), null = none. */
  readonly trialedAt: Date | null;
  readonly orderedAt: Date | null;
  /** „Honnan nyitották” (0132): when the link went out on each channel; absent = none known. */
  readonly touches?: ChannelTouches;
  readonly paidAt: Date | null;
  readonly unsubscribedAt: Date | null;
  readonly escalationShown: boolean;
  readonly escalationCta: boolean;
  readonly escalationDismiss: boolean;
  /** The device of the FIRST visit (the one the mail/SMS was opened on). */
  readonly device: Device;
  /** The exit verdict of the LAST non-paid visit, null when paid or never opened. */
  readonly exitReason: ExitReason | null;
  readonly exitConfidence: "sure" | "medium" | null;
  readonly stated: StatedReason | null;
  /** The lead answered the outreach (an `outreach_reply` row for this send). */
  readonly replied: boolean;
  /** The recipient's mailbox provider (from the address); null/absent = no e-mail went out. */
  readonly mailDomain?: MailDomain | null;
  /** The letter went out while the open measurement ran (see the header); absent = not measured. */
  readonly mailTracked?: boolean;
  /** First PERSON fetch of the letter's image (kind='open', own=false), in this round; null = none seen. */
  readonly mailOpenedAt?: Date | null;
  /** Apple Mail's delivery prefetch fetched the image (informational, not an open). */
  readonly mailPrefetch?: boolean;
  /** A scanner/bot fetched the image (informational, not an open). */
  readonly mailBot?: boolean;
  /** Conversion tree 6 (ADR-0510): first visit that scrolled ≥ 50 %; absent in old fixtures = none. */
  readonly halfViewedAt?: Date | null;
  /** Conversion tree 7: first offer event (TREE_OFFER_EVENTS); absent = none. */
  readonly offerAt?: Date | null;
  /** Distinct local days with a visit (the returner side exit: ≥ 2); absent = derived from visits. */
  readonly visitDays?: number;
}

/** Recipient mailbox group for the letter-open split: Gmail reports opens well, the rest less so. */
export type MailDomain = "gmail" | "other";
export const MAIL_DOMAINS: readonly MailDomain[] = ["gmail", "other"];

/** gmail.com / googlemail.com → "gmail"; any other address → "other"; no address → null. */
export function mailDomainOf(email: string | null | undefined): MailDomain | null {
  const at = (email ?? "").trim().toLowerCase().lastIndexOf("@");
  if (at < 0) return null;
  const host = (email ?? "").trim().toLowerCase().slice(at + 1);
  if (!host) return null;
  return host === "gmail.com" || host === "googlemail.com" ? "gmail" : "other";
}

export interface StageCounts {
  readonly sent: number;
  readonly opened: number;
  readonly deep: number;
  readonly trialed: number;
  readonly ordered: number;
  readonly paid: number;
  readonly returned: number;
  readonly unsubscribed: number;
  /** Letters sent while the open measurement ran (the letter-open denominator). */
  readonly mailSent: number;
  /** Of `mailSent`: the letter was opened by a person (image fetched). */
  readonly mailOpened: number;
  /** Of `mailOpened`: also opened the mock (clicked). */
  readonly mailClicked: number;
  /** Of `mailSent`: opened the mock although no letter open was seen (image blocked). */
  readonly mailClickedUnseen: number;
  /** Of `mailSent`: Apple prefetch / bot fetches (informational, never opens). */
  readonly mailPrefetch: number;
  readonly mailBot: number;
  /** Not opened, but a visit was left out as possibly the owner's own copy open (ownCopyViews.ts). */
  readonly openedUncertain: number;
}

export interface TimeStats {
  readonly n: number;
  /** Hours; NaN when n = 0. */
  readonly median: number;
  readonly p90: number;
}

export interface Hypothesis {
  readonly key: "mail_open_rate" | "open_rate" | "return_rate" | "deep_rate" | "trial_rate" | "order_rate" | "paid_rate" | "first_open_hours";
  /** Percent (0–100) or hours for first_open_hours; NaN = no data. */
  readonly value: number;
  /** The same measure over the previous, equally long window; null for "Összes". */
  readonly prevValue: number | null;
  readonly target: number;
  /** "lower" = smaller is better (hours). */
  readonly direction: "higher" | "lower";
  readonly verdict: "above" | "near" | "below" | "none";
  readonly num: number;
  readonly den: number;
  /** Six weekly values, oldest first (the sparkline). */
  readonly weekly: readonly number[];
}

export interface DimRow {
  readonly key: string;
  readonly counts: StageCounts;
}

export interface CohortRow {
  readonly weekStart: string; // ISO day (Budapest)
  readonly weekEnd: string;
  readonly sent: number;
  readonly opened7: number;
  readonly trialed14: number;
  readonly ordered14: number;
  readonly paid30: number;
  readonly firstOpenMedianHours: number;
  /** The 30-day window has not closed yet. */
  readonly open: boolean;
}

export interface DayPoint {
  readonly day: string; // ISO day (Budapest)
  readonly sent: number;
  readonly opened: number;
}

export interface ReportNote {
  readonly id: string;
  readonly day: string;
  readonly text: string;
}

/** One lead behind a Visszatérés bucket — the drill-down list (owner, 2026-11-04). */
export interface ReturnLead {
  readonly prospectId: string;
  readonly leadId: string;
  readonly leadName: string;
  readonly visits: number;
  readonly lastVisitAt: Date | null;
  readonly ordered: boolean;
  /** Seconds spent on the page over all visits (owner, 2026-12-02). */
  readonly dwellSeconds: number;
  /** Which message's link opened the visits (owner, 2026-11-12): source → visit count, first-opened first. */
  readonly sources: readonly { readonly source: OpenSource; readonly visits: number }[];
}

/** Per-source visit counts of one prospect, in order of the first visit from each source. */
export function visitSources(visits: readonly Pick<Visit, "openSource">[]): { source: OpenSource; visits: number }[] {
  const m = new Map<OpenSource, number>();
  for (const v of visits) {
    const k = v.openSource ?? "unknown";
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()].map(([source, n]) => ({ source, visits: n }));
}

export interface ReturnRow {
  readonly visits: "1" | "2" | "3" | "4+";
  readonly prospects: number;
  readonly ordered: number;
  /** The leads in this bucket, most recent visit first. */
  readonly leads: readonly ReturnLead[];
}

export interface ExitRow {
  readonly section: ExitSection;
  readonly reached: number;
  readonly exited: number;
}

export interface ReasonRow {
  readonly reason: ExitReason;
  readonly count: number;
  readonly sure: number;
}

export interface BuyerProfile {
  readonly n: number;
  readonly visitsAvg: number;
  readonly dwellMedian: number;
  readonly modulesAvg: number;
  readonly presetsAvg: number;
  readonly openToPaidMedianHours: number;
  readonly mobileShare: number;
}

/**
 * How the visitor first reached the offer in a visit — the „Hogyan” column and the chip filter.
 * The floating bar and the end block (p-lap-vegleges, kerdes-inditas README „Mérés”) replaced the
 * order pill on 2026-11-16: since then the offer is a question (ask_*), the price card (price_open),
 * the packages sheet (pkg_*), the plan picker (plan_*), the free trial (trial_open / launch_go) —
 * and the old order panel (panel_open, order_open, checkout_step, billing_step_open) only behind them.
 * The legacy events stay mapped, so the weeks before the bar keep their numbers.
 */
export type PanelVia = "ask" | "price" | "pkg" | "plan" | "trial" | "order";
export const PANEL_VIAS: readonly PanelVia[] = ["ask", "price", "pkg", "plan", "trial", "order"];
/** The offer block's chip filter (`pv` query param). */
export type PanelFilter = "all" | PanelVia;
export const PANEL_FILTERS: readonly PanelFilter[] = ["all", ...PANEL_VIAS];
/** Every mock event that counts as touching the offer, and the route it stands for. */
export const OFFER_EVENT_VIA: Readonly<Record<string, PanelVia>> = {
  ask_q: "ask",
  ask_free: "ask",
  ask_blocked: "ask",
  price_open: "price",
  pkg_open: "pkg",
  pkg_tier: "pkg",
  pkg_module: "pkg",
  pkg_reset: "pkg",
  plan_pick: "plan",
  plan_view_click: "plan",
  trial_open: "trial",
  trial_submit: "trial",
  launch_go: "trial",
  order_open: "order",
  panel_open: "order",
  checkout_step: "order",
  billing_step_open: "order",
};
/** What the visitor did meanwhile — the „Mit csinált közben” rows, in display order (new bar first, legacy panel after). */
export const PANEL_ACTS = [
  "ask",
  "ask_free",
  "price",
  "pkg_tier",
  "pkg_module",
  "plan_pick",
  "trial_invalid",
  "trial_send_failed",
  "preset",
  "module",
  "period",
  "info",
  "domain",
  "own_domain",
  "collapse",
  "billing_invalid",
  "order_send_failed",
] as const;
export type PanelAct = (typeof PANEL_ACTS)[number];
/** Error events of the offer (an error after the last submit means the order did not go out). */
export const PANEL_ERROR_EVENTS: readonly string[] = ["billing_invalid", "order_send_failed", "module_dependency_unmet", "trial_invalid", "trial_send_failed"];
/**
 * The funnel's rows: everybody who touched the offer, then the two branches it splits into —
 * the free trial (form → sent → started) and the order (price/package → billing → sent → payment → paid).
 */
export const PANEL_FUNNEL = ["opened", "trial_form", "trial_sent", "trial_started", "order_offer", "order_billing", "order_sent", "order_payment", "order_paid"] as const;
export type PanelFunnelRow = (typeof PANEL_FUNNEL)[number];

/**
 * One offer session = one human visit (mock_view) of a SENT prospect in range in which the visitor
 * touched the offer at least once (any OFFER_EVENT_VIA event). A lead who came back gives several rows.
 */
export interface PanelSession {
  readonly visitId: string;
  readonly prospectId: string;
  readonly leadName: string;
  /** The visit's start. */
  readonly startedAt: Date;
  /** The first offer event of the visit. */
  readonly openedAt: Date;
  readonly device: Device;
  readonly vias: readonly PanelVia[];
  /** Seconds from the first offer event to the end of the visit. */
  readonly seconds: number;
  /** Free-trial branch: 0 not touched · 1 opened the form · 2 sent it · 3 the trial started. */
  readonly trialStep: 0 | 1 | 2 | 3;
  /** Order branch: 0 not touched · 1 price / package / order panel · 2 billing · 3 order sent · 4 to payment · 5 paid. */
  readonly orderStep: 0 | 1 | 2 | 3 | 4 | 5;
  /** The order went out in this session (redirect, or a submit not followed by an error). */
  readonly ordered: boolean;
  readonly paid: boolean;
  readonly paidAt: Date | null;
  readonly trialStarted: boolean;
  /** Any error event (PANEL_ERROR_EVENTS). */
  readonly error: boolean;
  readonly acts: readonly PanelAct[];
  /** The visit's events from the first offer event on (the expanded timeline). */
  readonly events: readonly RawEvent[];
}

/** Every number of the Rendelés-panel, for one chip filter. */
export interface PanelSummary {
  readonly sessions: readonly PanelSession[];
  readonly n: number;
  /** Sessions per route (a session can count under more than one). */
  readonly byVia: Readonly<Record<PanelVia, number>>;
  readonly secondsMedian: number;
  readonly secondsP90: number;
  /** Left without a trial, an order or a payment. */
  readonly leftWithout: number;
  readonly leftWithError: number;
  /** reach[i] = sessions that reached PANEL_FUNNEL[i]. */
  readonly reach: readonly number[];
  /** stopped[i] = sessions that went no further than PANEL_FUNNEL[i] (0 on the two end rows). */
  readonly stopped: readonly number[];
  /** Index of the row losing the most sessions; -1 when nobody stopped. */
  readonly hottest: number;
  readonly acts: Readonly<Record<PanelAct, number>>;
  readonly trialStarted: number;
  readonly submitted: number;
  readonly paid: number;
}

/** The other round's headline, for the „Melyik kör?” switch counts and the follow-up cards' comparison. */
export interface ReportRoundPeer {
  readonly round: ReportRound;
  readonly counts: StageCounts;
  readonly hypotheses: readonly Hypothesis[];
}

export interface ReportData {
  /** Which round these numbers are (absent = first; the fixtures fold first-round facts). */
  readonly round?: ReportRound;
  /** The other round over the same window and lead type (the Tölcsér page asks for it). */
  readonly peer?: ReportRoundPeer;
  /** The window's span in days (0 = all time); see `period` for the exact window. */
  readonly days: number;
  readonly period: ReportPeriod;
  readonly dim: ReportDim;
  readonly seg: ReportSeg;
  /** The country filter ("all" = every country). */
  readonly country?: ReportCountry;
  /** Countries among the window's sends (before the country filter), most sends first. */
  readonly countries?: readonly { readonly iso: string; readonly sent: number }[];
  readonly now: Date;
  readonly prospects: readonly ProspectFacts[];
  readonly counts: StageCounts;
  readonly prevCounts: StageCounts | null;
  readonly times: {
    readonly sentToOpen: TimeStats;
    readonly openToDeep: TimeStats;
    readonly openToOrder: TimeStats;
    readonly orderToPaid: TimeStats;
    readonly sentToPaid: TimeStats;
    readonly prevSentToOpen: TimeStats | null;
  };
  readonly hypotheses: readonly Hypothesis[];
  /** The letter-open stage per recipient mailbox group (Gmail / other), in the window. */
  readonly mailByDomain: Readonly<Record<MailDomain, StageCounts>>;
  /** ISO day (app zone) the letter-open measurement started; null = no open measured yet. */
  readonly mailSince: string | null;
  /** Konverziós fa (ADR-0510) — first round only; absent = not folded (the follow-up round, fixtures). */
  readonly tree?: TreeData;
  readonly returns: readonly ReturnRow[];
  /** „Honnan nyitották” (0132, frozen plan design-refs/console/honnan-nyitottak/ B). */
  readonly openSources: readonly OpenSourceRow[];
  readonly escalation: { shown: number; cta: number; ordered: number; dismissed: number };
  readonly dims: readonly DimRow[];
  readonly cohorts: readonly CohortRow[];
  readonly timeline: readonly DayPoint[];
  readonly notes: readonly ReportNote[];
  readonly behaviour: {
    readonly openers: number;
    readonly nonBuyers: number;
    readonly dwellMedian: number;
    readonly dwellP90: number;
    readonly scrollMedian: number;
    readonly scrollBottomShare: number;
    readonly devices: readonly { device: Device; openers: number; paid: number }[];
    readonly panelReached: number;
    readonly paymentStalled: number;
    readonly statedCount: number;
    readonly exits: readonly ExitRow[];
    readonly reasons: readonly ReasonRow[];
    readonly stated: readonly { reason: StatedReason; count: number }[];
    /** stated × inferred counts for the calibration table. */
    readonly calibration: readonly { stated: StatedReason; inferred: ExitReason; count: number }[];
    readonly calibrationHits: number;
    readonly calibrationTotal: number;
    readonly fastBuyers: BuyerProfile;
    readonly deepBuyers: BuyerProfile;
    /** 7 × 17 (Mon…Sun × 07…23 h) open counts, each in its LEAD's local time. */
    readonly heat: readonly (readonly number[])[];
    /** The zones the grid's opens were read in (one = a single local clock). */
    readonly heatZones?: readonly string[];
    /** The busiest local slot PER COUNTRY (more than one country = one suggestion each). */
    readonly heatBest?: readonly { readonly country: string; readonly dow: number; readonly hour: number; readonly n: number }[];
    /** ADR-XXXX: the „Mit kap?” offer video — per lead (openers), across all their visits. */
    readonly video: VideoStats;
    /** The Rendelés-panel (README rendeles-panel ④–⑨): sessions newest first + the pill KPI. */
    readonly panel: {
      readonly sessions: readonly PanelSession[];
      /** Openers with at least one offer session (any OFFER_EVENT_VIA event) — never chip-filtered. */
      readonly touched: number;
    };
  };
  readonly targets: Readonly<Record<Hypothesis["key"], number>>;
}

const HOUR = 3_600_000;
const DAY = 86_400_000;
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const toDate = (v: unknown): Date | null => (v == null ? null : v instanceof Date ? v : new Date(String(v)));

export function median(values: readonly number[], q = 0.5): number {
  if (!values.length) return NaN;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
}
const timeStats = (hours: readonly number[]): TimeStats => ({ n: hours.length, median: median(hours), p90: median(hours, 0.9) });

/** Default targets (README ⑦) — overridden by report_target rows when present. */
export const DEFAULT_TARGETS: Readonly<Record<Hypothesis["key"], number>> = {
  // A person opened the cold letter (image fetched). No report_target row is seeded — this holds
  // until the operator writes one.
  mail_open_rate: 40,
  open_rate: 40,
  return_rate: 30,
  deep_rate: 20,
  // ADR-0342: no report_target row is seeded — this default holds until the operator writes one.
  trial_rate: 5,
  order_rate: 4,
  paid_rate: 75,
  first_open_hours: 24,
};

/** Which channel the first touch went out on (the stamps are per channel, ADR-0082). */
function channelOf(p: { email_sent_at: unknown; sms_sent_at: unknown; mms_sent_at: unknown }): Channel {
  const e = p.email_sent_at != null;
  const s = p.sms_sent_at != null;
  const m = p.mms_sent_at != null;
  if (e && (s || m)) return "email_sms";
  if (e) return "email";
  if (m) return "mms";
  if (s) return "sms";
  return "manual";
}

/** The mock's style = its skin id (`inputs.skin`, src/engine/skins.ts) — the label is the skin's. */
function styleOf(inputs: Record<string, unknown> | null | undefined): string {
  const t = inputs?.skin;
  return typeof t === "string" && t ? t : "ismeretlen";
}

/** The mock's art template = `inputs.template` (src/engine/templates.ts). */
function templateOf(inputs: Record<string, unknown> | null | undefined): string {
  const t = inputs?.template;
  return typeof t === "string" && t ? t : "ismeretlen";
}

/**
 * Template section ids → the exit map's rows. The templates name their sections freely
 * (`t-services`, `t-features`, `t-about`, `t-showcase`, `data-cit-module="map"`…; the
 * beacon strips the `t-`), so every id is folded onto one of the nine canonical rows.
 * An unknown id counts as nothing (-1), never as a wrong row.
 */
const SECTION_ALIAS: Readonly<Record<string, ExitSection>> = {
  hero: "hero",
  gallery: "gallery",
  showcase: "gallery",
  rooms: "rooms",
  about: "rooms",
  amenities: "amenities",
  services: "amenities",
  features: "amenities",
  fun: "amenities",
  usp: "amenities",
  hours: "amenities",
  poi: "amenities",
  pricing: "amenities",
  reviews: "reviews",
  map: "map",
  location: "map",
  contact: "contact",
  // The full booking section (calendar, portal sync) beacons as `booking-section`; a template's
  // own booking block as `t-book` / `t-enquiry`. The slim „free dates" bar (`booking`) is the
  // hero's call to action and sits wherever the template put it — it marks no place on the page.
  "booking-section": "booking",
  book: "booking",
  enquiry: "booking",
  // section_seen ids of the Citoviso end block (cit-configurator.js plapMount / the price card).
  terv_vege: "seam",
  tervek: "plans",
  ar: "price",
  kerdes: "faq",
  panel: "panel",
  billing: "billing",
  payment: "payment",
};
const sectionIndex = (id: unknown): number => {
  const canon = SECTION_ALIAS[String(id ?? "").replace(/^t-/, "")];
  return canon ? EXIT_SECTIONS.indexOf(canon) : -1;
};

/** Fold one view's events into a Visit. */
function foldVisit(id: string, startedAt: Date, device: Device, events: readonly RawEvent[]): Visit {
  let dwell = 0;
  let scroll = 0;
  let presets = 0;
  let modules = 0;
  let panel = false;
  let last = -1;
  for (const e of events) {
    const pl = (e.payload ?? {}) as Record<string, unknown>;
    switch (e.type) {
      case "scroll":
        scroll = Math.max(scroll, num(pl.pct));
        break;
      case "dwell":
      case "dwell_end":
        dwell = Math.max(dwell, num(pl.seconds));
        if (e.type === "dwell_end") last = Math.max(last, sectionIndex(pl.last_section));
        break;
      case "section_seen":
        last = Math.max(last, sectionIndex(pl.id));
        break;
      case "preset_select":
        presets++;
        break;
      case "module_add":
      case "module_remove":
        modules++;
        break;
      case "billing_step_open":
      case "checkout_step":
        panel = true;
        last = Math.max(last, sectionIndex("billing"));
        break;
      case "checkout_redirect":
        last = Math.max(last, sectionIndex("payment"));
        break;
      default:
        // Any touch of the offer (the old order panel or the bar / end block since 11-16) = the
        // offer row of the exit map.
        if (OFFER_EVENT_VIA[e.type]) {
          panel = true;
          last = Math.max(last, sectionIndex("panel"));
        }
        break;
    }
  }
  // Without section events (pre-measurement visits) the scroll depth stands in for the
  // section reached: 25 % ≈ gallery, 50 % ≈ rooms/amenities, 75 % ≈ reviews, 100 % ≈ map.
  if (last < 0 && scroll > 0) last = sectionIndex(scroll >= 100 ? "map" : scroll >= 75 ? "reviews" : scroll >= 50 ? "amenities" : "gallery");
  if (last < 0 && events.length) last = 0;
  return {
    id,
    startedAt,
    device,
    dwellSeconds: dwell,
    maxScroll: scroll,
    moduleTouched: presets + modules > 0,
    presetChanges: presets,
    moduleChanges: modules,
    panelOpened: panel,
    lastSection: last,
    events,
  };
}

/**
 * Which outreach round the facts describe (frozen plan: assets/design-refs/console/ujrakereses-meres/,
 * owner 2026-11-13: „az újra megkeresést külön kell mérni az első kiküldéstől”):
 *   first = the first outreach; everything after the lead's second touch (trial campaign or the
 *           non-opener follow-up letter, whichever came first) is cut off;
 *   re    = the non-opener follow-up letter (ADR-0442): the cohort is the leads it was SENT to, the
 *           send time is the letter's, and only what happened AFTER the letter counts.
 */
export type ReportRound = "first" | "re";
export const REPORT_ROUNDS: readonly ReportRound[] = ["first", "re"];

// CONSOLE-ONLY CACHE (owner 2026-11-29 „rákapcsolok a riportokra, megy a malmozás”, measured on
// citoviso-2: /report 4–6 s on every click). Every Tölcsér/Viselkedés/Mock view re-read ALL sent
// prospects with their visits twice (both rounds) and parsed them in the console's one thread. The
// running console turns on a stale-while-revalidate cache (swrCache.ts: ≤ ttl old, the click never
// waits, one refresh behind it); scripts and checks never call this, so they read fresh facts.
let factsTtlMs = 0;
export function cacheProspectFacts(ttlMs: number): void {
  factsTtlMs = ttlMs;
}
/** loadProspectFacts() through the console cache when it is on (`cacheProspectFacts`), else fresh. */
export function prospectFactsFor(round: ReportRound = "first"): Promise<ProspectFacts[]> {
  return factsTtlMs > 0 ? swr(`report.facts.${round}`, factsTtlMs, () => loadProspectFacts(round)) : loadProspectFacts(round);
}

/** Load the facts of every SENT prospect (the whole pilot; the range filter is applied in the fold). */
export async function loadProspectFacts(round: ReportRound = "first"): Promise<ProspectFacts[]> {
  const base = await db
    .selectFrom("prospect")
    .innerJoin("lead", "lead.id", "prospect.lead_id")
    .leftJoin("mock_artifact", "mock_artifact.id", "prospect.mock_artifact_id")
    .leftJoin("scrape_run", "scrape_run.id", "lead.scrape_run_id")
    .leftJoin("scraper_definition", "scraper_definition.id", "scrape_run.scraper_definition_id")
    .select([
      sql<string | null>`lead.raw->>'country'`.as("raw_country"),
      "scraper_definition.country as area_country",
      "prospect.id as id",
      "prospect.lead_id as lead_id",
      "prospect.segment as segment",
      "prospect.sent_at as sent_at",
      "prospect.email_sent_at as email_sent_at",
      "prospect.sms_sent_at as sms_sent_at",
      "prospect.mms_sent_at as mms_sent_at",
      "prospect.unsubscribed_at as unsubscribed_at",
      "prospect.contact_email as contact_email",
      "lead.name as lead_name",
      // Only the two keys styleOf/templateOf read — the whole `inputs` (≈6 KB of JSON a mock) was
      // shipped and parsed for every sent prospect, twice per dashboard click (measured 2026-11-26).
      sql<Record<string, unknown> | null>`case when mock_artifact.id is null then null else jsonb_build_object('skin', mock_artifact.inputs->'skin', 'template', mock_artifact.inputs->'template') end`.as("inputs"),
      emailBouncedSql("prospect").as("email_bounced"),
    ])
    .where("prospect.sent_at", "is not", null)
    .execute()
    // Only a DELIVERED outreach counts (owner 2026-11-30, delivered.ts): a letter known not to have
    // arrived is no e-mail, and a lead whose only touch it was is not in the report at all.
    .then((all) =>
      all
        .filter((r) => !isTestLeadName(r.lead_name) && r.lead_name !== ELEK_LEAD_NAME)
        .map(withoutUndeliveredEmail)
        .filter((r): r is NonNullable<typeof r> => r !== null),
    );
  // The follow-up round: only the prospects the letter went out for, timed by the letter.
  const reSent = round === "re" ? await loadFollowupSends(base.map((r) => r.id)) : null;
  const rows = reSent ? base.filter((r) => reSent.has(r.id)).map((r) => ({ ...r, sent_at: reSent.get(r.id)! as Date | string | null })) : base;
  if (!rows.length) return [];
  await countryConfig(null); // refresh the layer snapshot once; the per-row lookups are sync
  const ids = rows.map((r) => r.id);
  const cutByLead = round === "first" ? await loadSecondTouch([...new Set(rows.map((r) => r.lead_id))]) : new Map<string, Date>();
  const startByLead = new Map(rows.map((r) => [r.lead_id, round === "re" ? toDate(r.sent_at)!.getTime() : -Infinity]));
  const cutOf = (leadId: string): number => cutByLead.get(leadId)?.getTime() ?? Infinity;
  /** Does an event at `at` belong to this round? first: before the second touch; re: from the letter on. */
  const inRound = (leadId: string, at: Date): boolean => at.getTime() < cutOf(leadId) && at.getTime() >= (startByLead.get(leadId) ?? -Infinity);
  const before = (leadId: string, at: Date | null): Date | null => (at && inRound(leadId, at) ? at : null);
  const leadOfProspect = new Map(rows.map((r) => [r.id, r.lead_id]));

  const views = await db
    .selectFrom("mock_view")
    .select(["id", "prospect_id", "started_at", "user_agent", "device", "open_via", "referrer_host", "os", "browser"])
    .where("prospect_id", "in", ids)
    .orderBy("started_at", "asc")
    .execute();
  const messengerSends = await loadMessengerSends(ids);
  const viewIds = views.map((v) => v.id);
  const events = viewIds.length
    ? await db
        .selectFrom("mock_event")
        .select(["mock_view_id", "type", "payload", "occurred_at"])
        .where("mock_view_id", "in", viewIds)
        .orderBy("occurred_at", "asc")
        .execute()
    : [];
  const orders = await db
    .selectFrom("order_intent")
    .leftJoin("payment", "payment.order_intent_id", "order_intent.id")
    .select(["order_intent.prospect_id as prospect_id", "order_intent.submitted_at as submitted_at", "payment.status as pay_status", "payment.paid_at as paid_at"])
    .where("order_intent.prospect_id", "in", ids)
    .where("order_intent.kind", "=", "initial")
    .execute();
  const trialed = await loadTrialStarts(rows.map((r) => ({ id: r.id, leadId: r.lead_id, sentAt: toDate(r.sent_at)! })));
  const feedback = await loadFeedback(ids, (prospectId, at) => inRound(leadOfProspect.get(prospectId) ?? "", at));
  const replied = await loadReplied(
    rows.map((r) => ({ id: r.id, leadId: r.lead_id, sentAt: toDate(r.sent_at)! })),
    (leadId, at) => inRound(leadId, at),
  );
  // The letter's image fetches (first round only — the follow-up letter carries no remote image).
  const emailSentOf = new Map(rows.map((r) => [r.id, toDate(r.email_sent_at)]));
  const mail = round === "first" ? await loadMailOpens(ids, (prospectId, at) => inRound(leadOfProspect.get(prospectId) ?? "", at), emailSentOf) : null;

  const eventsByView = new Map<string, RawEvent[]>();
  for (const e of events) {
    const list = eventsByView.get(e.mock_view_id) ?? [];
    list.push({ type: e.type, payload: e.payload, occurredAt: toDate(e.occurred_at)! });
    eventsByView.set(e.mock_view_id, list);
  }
  const rowById = new Map(rows.map((r) => [r.id, r]));
  const viewsByProspect = new Map<string, Visit[]>();
  const ownCopyByProspect = new Map<string, number>();
  for (const v of views) {
    // A bot-classified view (headless test, link scanner that passed the human gate) is
    // kept in the table but never counted — ADR-0108's rule, applied to the mock side too.
    const device = deviceOf(v);
    if (device === "bot") continue;
    if (!before(leadOfProspect.get(v.prospect_id) ?? "", toDate(v.started_at))) continue;
    // Possibly the owner opening his unmarked copy (ownCopyViews.ts, 11-09..11-30): counted apart, never an open.
    if (ownCopySuspect({ ...v, started_at: toDate(v.started_at)! }, emailSentOf.get(v.prospect_id) ?? null)) {
      ownCopyByProspect.set(v.prospect_id, (ownCopyByProspect.get(v.prospect_id) ?? 0) + 1);
      continue;
    }
    const evs = eventsByView.get(v.id) ?? [];
    const r = rowById.get(v.prospect_id);
    const src = r
      ? attributeOpen(
          toDate(v.started_at)!,
          v.open_via,
          v.referrer_host,
          // The follow-up round keeps the first round's touches for an untagged (old-link) visit,
          // so it is named by the channel the old link came on; the letter's own link is `?f`.
          touchesOf(r, messengerSends.get(v.prospect_id) ?? [], (at) => (round === "re" ? at : before(r.lead_id, at))),
          messengerSends.get(v.prospect_id) ?? [],
        )
      : { source: "unknown" as const, sure: false };
    const visit = { ...foldVisit(v.id, toDate(v.started_at)!, device, evs), openSource: src.source, openSourceSure: src.sure };
    const list = viewsByProspect.get(v.prospect_id) ?? [];
    list.push(visit);
    viewsByProspect.set(v.prospect_id, list);
  }
  const firstOrder = new Map<string, Date>();
  const firstPaid = new Map<string, Date>();
  for (const o of orders) {
    const lead = leadOfProspect.get(o.prospect_id) ?? "";
    const s = before(lead, toDate(o.submitted_at));
    if (s && (!firstOrder.has(o.prospect_id) || s < firstOrder.get(o.prospect_id)!)) firstOrder.set(o.prospect_id, s);
    const p = o.pay_status === "paid" ? before(lead, toDate(o.paid_at)) : null;
    if (p && (!firstPaid.has(o.prospect_id) || p < firstPaid.get(o.prospect_id)!)) firstPaid.set(o.prospect_id, p);
  }

  return rows.map((r) => {
    const visits = viewsByProspect.get(r.id) ?? [];
    const sentAt = toDate(r.sent_at)!;
    const openedAt = visits[0]?.startedAt ?? null;
    let deepAt: Date | null = null;
    let escShown = false;
    let escCta = false;
    let escDismiss = false;
    for (const v of visits) {
      if (!deepAt && (v.moduleTouched || v.maxScroll >= 50)) deepAt = v.startedAt;
      for (const e of v.events) {
        if (e.type === "escalation_shown") escShown = true;
        if (e.type === "escalation_cta") escCta = true;
        if (e.type === "escalation_dismiss") escDismiss = true;
      }
    }
    const paidAt = firstPaid.get(r.id) ?? null;
    const tz = countryConfigSync(countryOf({ country: r.raw_country }, r.area_country) ?? "")?.timeZone ?? APP_TZ;
    const tree = treeVisitFacts(visits, tz);
    const lastVisit = visits[visits.length - 1];
    const verdict = paidAt || !lastVisit ? null : inferExitReason(signalsFromEvents(lastVisit.events, false));
    const country = countryOf({ country: r.raw_country }, r.area_country) ?? "";
    const timeZone = countryConfigSync(country)?.timeZone ?? APP_TZ;
    return {
      id: r.id,
      leadId: r.lead_id,
      leadName: r.lead_name,
      segment: r.segment ?? "ismeretlen",
      channel: channelOf(r),
      style: styleOf(r.inputs as Record<string, unknown> | null),
      template: templateOf(r.inputs as Record<string, unknown> | null),
      sentAt,
      sentHour: partsIn(sentAt, timeZone).hour,
      country,
      timeZone,
      visits,
      openedAt,
      deepAt,
      trialedAt: before(r.lead_id, trialed.get(r.id) ?? null),
      orderedAt: firstOrder.get(r.id) ?? null,
      touches: round === "re" ? { followup: sentAt } : touchesOf(r, messengerSends.get(r.id) ?? [], (at) => before(r.lead_id, at)),
      paidAt,
      unsubscribedAt: before(r.lead_id, toDate(r.unsubscribed_at)),
      escalationShown: escShown,
      escalationCta: escCta,
      escalationDismiss: escDismiss,
      device: visits[0]?.device ?? "unknown",
      exitReason: verdict?.reason ?? null,
      exitConfidence: verdict?.confidence ?? null,
      stated: feedback.get(r.id) ?? null,
      replied: replied.has(r.id),
      ...tree,
      ...mailFactsOf(r, mail),
      ownCopyViews: ownCopyByProspect.get(r.id) ?? 0,
    };
  });
}

interface MailOpens {
  /** Earliest e-mail send that ever produced a fetch: the measurement's start (null = none yet). */
  readonly sinceMs: number | null;
  readonly byProspect: ReadonlyMap<string, { openedAt: Date | null; prefetch: boolean; bot: boolean }>;
}

/**
 * email_open rows of the given prospects (own=false), folded per prospect, cut to the round.
 * An 'open' within MAIL_OPEN_MIN_DELAY_MS of the letter's send is Gmail's delivery scanner, not a
 * person — the rule the writer applies since 2026-11-23 14:32, applied here to EVERY row, so the
 * rows written before it (prod: 47 of the first morning's opens, 3–17 s after the send) count as
 * bots too.
 */
async function loadMailOpens(
  ids: readonly string[],
  counts: (prospectId: string, at: Date) => boolean,
  emailSentOf: ReadonlyMap<string, Date | null>,
): Promise<MailOpens> {
  const since = await db
    .selectFrom("prospect")
    .select(sql<Date | string | null>`min(prospect.email_sent_at)`.as("since"))
    .where(({ exists, selectFrom }) => exists(selectFrom("email_open").select("email_open.id").whereRef("email_open.prospect_id", "=", "prospect.id")))
    .executeTakeFirst();
  const rows = ids.length
    ? await db
        .selectFrom("email_open")
        .select(["prospect_id", "at", "kind"])
        .where("prospect_id", "in", ids)
        .where("own", "=", false)
        .orderBy("at", "asc")
        .execute()
    : [];
  const byProspect = new Map<string, { openedAt: Date | null; prefetch: boolean; bot: boolean }>();
  for (const r of rows) {
    const at = toDate(r.at)!;
    if (!counts(r.prospect_id, at)) continue;
    const m = byProspect.get(r.prospect_id) ?? { openedAt: null, prefetch: false, bot: false };
    const kind = r.kind === "open" && tooSoonAfterSend(emailSentOf.get(r.prospect_id) ?? null, at) ? "bot" : r.kind;
    if (kind === "open" && !m.openedAt) m.openedAt = at;
    if (kind === "proxy_prefetch") m.prefetch = true;
    if (kind === "bot") m.bot = true;
    byProspect.set(r.prospect_id, m);
  }
  const s = toDate(since?.since ?? null);
  return { sinceMs: s ? s.getTime() : null, byProspect };
}

/** The letter-open facts of one prospect row (pure; `mail` null = not measured in this round). */
export function mailFactsOf(
  r: { id: string; email_sent_at: unknown; contact_email: string | null },
  mail: MailOpens | null,
): Pick<ProspectFacts, "mailDomain" | "mailTracked" | "mailOpenedAt" | "mailPrefetch" | "mailBot"> {
  const emailAt = toDate(r.email_sent_at);
  const mailDomain = emailAt ? mailDomainOf(r.contact_email) : null;
  const mailTracked = !!(mail && emailAt && mailDomain && mail.sinceMs !== null && emailAt.getTime() >= mail.sinceMs);
  const m = mailTracked ? mail!.byProspect.get(r.id) : undefined;
  return { mailDomain, mailTracked, mailOpenedAt: m?.openedAt ?? null, mailPrefetch: m?.prefetch ?? false, mailBot: m?.bot ?? false };
}

// ── „Honnan nyitották” (0132) ──────────────────────────────────────────────────
// The link went out the same on every channel until 0132, so an old visit's channel is
// INFERRED — and the panel says so ("következtetett"). The rules, in order:
//   1. the visit's own channel letter (mock_view.open_via, openVia.ts) → sure. `messenger`
//      resolves to the app the phone actually used (the latest Viber/WhatsApp send before it);
//   2. a mail client as referrer (the Gmail app hands over `com.google.android.gm`) → e-mail;
//   3. only ONE channel had carried the link before the visit → that channel;
//   4. otherwise `unknown` — never a guess.
// ⛔ `prospect.sms_sent_at` is NOT "an SMS went out": a messenger send stamps it too (it means
// "the lead got the link", ADR-0430). The SMS touch is therefore the stamp only when no
// messenger send exists, else the owner's MMS+SMS fallback (mms_outbox.fallback_of, channel mms).

export interface MessengerSend {
  readonly channel: "viber" | "whatsapp" | "mms";
  readonly sentAt: Date;
  /** true = the owner's MMS+SMS fallback of a messenger send (its companion SMS carries the link). */
  readonly fallback: boolean;
}

async function loadMessengerSends(ids: readonly string[]): Promise<Map<string, MessengerSend[]>> {
  const out = new Map<string, MessengerSend[]>();
  if (!ids.length) return out;
  const rows = await db
    .selectFrom("mms_outbox")
    .select(["prospect_id", "channel", "sent_at", "fallback_of"])
    .where("prospect_id", "in", ids)
    .where("status", "=", "sent")
    .where("channel", "in", ["viber", "whatsapp", "mms"])
    .where("sent_at", "is not", null)
    .orderBy("sent_at", "asc")
    .execute();
  for (const r of rows) {
    if (!r.prospect_id || !r.channel) continue;
    const list = out.get(r.prospect_id) ?? [];
    list.push({ channel: r.channel, sentAt: toDate(r.sent_at)!, fallback: r.fallback_of !== null });
    out.set(r.prospect_id, list);
  }
  return out;
}

/** First send of the link per channel; `keep` drops what falls after the second-touch cut. */
export function touchesOf(
  p: { email_sent_at: unknown; sms_sent_at: unknown },
  sends: readonly MessengerSend[],
  keep: (at: Date | null) => Date | null = (at) => at,
): ChannelTouches {
  const first = (ch: MessengerSend["channel"], fallback?: boolean): Date | null =>
    sends.find((s) => s.channel === ch && (fallback === undefined || s.fallback === fallback))?.sentAt ?? null;
  const viber = keep(first("viber"));
  const whatsapp = keep(first("whatsapp"));
  const messenger = sends.some((s) => s.channel !== "mms");
  const sms = keep(messenger ? first("mms", true) : toDate(p.sms_sent_at));
  const email = keep(toDate(p.email_sent_at));
  return {
    ...(email ? { email } : {}),
    ...(sms ? { sms } : {}),
    ...(viber ? { viber } : {}),
    ...(whatsapp ? { whatsapp } : {}),
  };
}

/** Mail clients that name themselves as the referrer (host only, ADR-0108). */
const MAIL_REFERRERS: readonly RegExp[] = [/^com\.google\.android\.gm$/, /^mail\.google\.com$/, /^outlook\.(live|office)\.com$/, /(^|\.)mail\.yahoo\.com$/, /^(levelezo|webmail|posta|mail)\./];

export function attributeOpen(
  at: Date,
  openVia: string | null,
  referrerHost: string | null,
  touches: ChannelTouches,
  sends: readonly MessengerSend[] = [],
): { source: OpenSource; sure: boolean } {
  if (openVia === "email" || openVia === "sms" || openVia === "whatsapp" || openVia === "followup" || openVia === "behavior") return { source: openVia, sure: true };
  if (openVia === "messenger") {
    const last = [...sends].reverse().find((s) => s.channel !== "mms" && s.sentAt.getTime() <= at.getTime());
    if (last) return { source: last.channel as "viber" | "whatsapp", sure: true };
  }
  if (referrerHost && MAIL_REFERRERS.some((re) => re.test(referrerHost)) && touches.email && touches.email.getTime() <= at.getTime()) {
    return { source: "email", sure: false };
  }
  const before = (Object.entries(touches) as [Exclude<OpenSource, "unknown">, Date][]).filter(([, d]) => d.getTime() <= at.getTime());
  if (before.length === 1) return { source: before[0]![0], sure: false };
  return { source: "unknown", sure: false };
}

/** The panel's rows — every number the „Honnan nyitották” panel prints. */
export function foldOpenSources(inRange: readonly ProspectFacts[]): OpenSourceRow[] {
  return OPEN_SOURCES.map((source) => {
    const leads: OpenSourceLead[] = [];
    let views = 0;
    for (const p of inRange) {
      const vs = p.visits.filter((v) => (v.openSource ?? "unknown") === source);
      if (!vs.length) continue;
      views += vs.length;
      leads.push({
        prospectId: p.id,
        leadId: p.leadId,
        leadName: p.leadName,
        visits: vs.length,
        lastVisitAt: vs[vs.length - 1]!.startedAt,
        sure: vs.some((v) => v.openSourceSure === true),
        dwellSeconds: vs.reduce((a, v) => a + v.dwellSeconds, 0),
      });
    }
    leads.sort((a, b) => b.lastVisitAt.getTime() - a.lastVisitAt.getTime());
    const sure = leads.filter((l) => l.sure).length;
    return {
      source,
      got: source === "unknown" ? null : inRange.filter((p) => p.touches?.[source]).length,
      openers: leads.length,
      views,
      sure,
      inferred: leads.length - sure,
      leads,
    };
  });
}

/**
 * Device of a view: the extracted `mock_view.device` column (migration 0087). Rows the
 * backfill has not reached yet still carry a raw user agent — those are classified here
 * with the same coarse rule, so the report never shows "unknown" for a measurable visit.
 */
function deviceOf(v: { user_agent: string | null; device: string | null }): Device {
  if (v.device) return v.device as Device;
  const ua = v.user_agent ?? "";
  if (!ua) return "unknown";
  if (/bot|crawl|spider|slurp|preview|scanner|monitor/i.test(ua)) return "bot";
  if (/ipad|tablet|android(?!.*mobile)/i.test(ua)) return "tablet";
  if (/iphone|ipod|android.*mobile|windows phone|mobile/i.test(ua)) return "mobile";
  return "desktop";
}

/**
 * Trial starts per send (free_trial, ADR-0342 — the header's `trialed` definition). One
 * trial per lead (free_trial.lead_id UNIQUE), so a prospect gets at most one date.
 */
async function loadTrialStarts(ps: readonly { id: string; leadId: string; sentAt: Date }[]): Promise<Map<string, Date>> {
  const out = new Map<string, Date>();
  if (!ps.length) return out;
  const rows = await db
    .selectFrom("free_trial")
    .select(["prospect_id", "lead_id", "started_at"])
    .where("lead_id", "in", [...new Set(ps.map((p) => p.leadId))])
    // A trial = a claim that got its tenant (purged ones lose tenant_id, so purged_at keeps
    // them). Not the status: a tenant-less claim lapsed by an older expiry run is no trial (IT C5.3).
    .where((eb) => eb.or([eb("tenant_id", "is not", null), eb("purged_at", "is not", null)]))
    .execute();
  const sent = new Set(ps.map((p) => p.id));
  for (const r of rows) {
    const at = toDate(r.started_at)!;
    if (r.prospect_id) {
      // Only a SENT link counts (ADR-0139): a trial from an unsent link is not in the funnel.
      if (sent.has(r.prospect_id)) out.set(r.prospect_id, at);
      continue;
    }
    const own = ps
      .filter((p) => p.leadId === r.lead_id && p.sentAt.getTime() <= at.getTime())
      .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())[0];
    if (own) out.set(own.id, at);
  }
  return out;
}

/**
 * When the second touch (the retroactive trial letter or the non-opener follow-up letter) went out, per lead — the first-touch
 * funnel's cut. Only a SENT campaign row cuts; a claim or an operator exclusion did not reach
 * the person.
 */
async function loadSecondTouch(leadIds: readonly string[]): Promise<Map<string, Date>> {
  const out = new Map<string, Date>();
  if (!leadIds.length) return out;
  const camp = await db
    .selectFrom("trial_campaign")
    .select(["lead_id", "sent_at"])
    .where("lead_id", "in", leadIds)
    .where("status", "=", "sent")
    .where("sent_at", "is not", null)
    .execute();
  // The non-opener follow-up letter is a second touch too (ADR-0442, owner 2026-11-13: measured
  // apart from the first outreach) — the earlier of the two cuts.
  const letter = await db
    .selectFrom("nonopener_followup")
    .select(["lead_id", "sent_at"])
    .where("lead_id", "in", leadIds)
    .where("status", "=", "sent")
    .where("sent_at", "is not", null)
    .execute();
  for (const r of [...camp, ...letter]) {
    const at = toDate(r.sent_at)!;
    const cur = out.get(r.lead_id);
    if (!cur || at < cur) out.set(r.lead_id, at);
  }
  return out;
}

/** The follow-up round's send per prospect: when the non-opener letter went out (status sent). */
async function loadFollowupSends(prospectIds: readonly string[]): Promise<Map<string, Date>> {
  const out = new Map<string, Date>();
  if (!prospectIds.length) return out;
  const rows = await db
    .selectFrom("nonopener_followup")
    .select(["prospect_id", "sent_at"])
    .where("prospect_id", "in", prospectIds)
    .where("status", "=", "sent")
    .where("sent_at", "is not", null)
    .execute();
  for (const r of rows) if (r.prospect_id) out.set(r.prospect_id, toDate(r.sent_at)!);
  return out;
}

/** Stated reasons (prospect_feedback): the FIRST answer per prospect counts. */
async function loadFeedback(
  ids: readonly string[],
  counts: (prospectId: string, at: Date) => boolean,
): Promise<Map<string, StatedReason>> {
  const out = new Map<string, StatedReason>();
  const rows = await db
    .selectFrom("prospect_feedback")
    .select(["prospect_id", "reason", "created_at"])
    .where("prospect_id", "in", ids)
    .orderBy("created_at", "asc")
    .execute();
  for (const r of rows) {
    if (!counts(r.prospect_id, toDate(r.created_at)!)) continue;
    if (!out.has(r.prospect_id) && (STATED_REASONS as readonly string[]).includes(r.reason)) out.set(r.prospect_id, r.reason as StatedReason);
  }
  return out;
}

/**
 * Which sends got an answer (outreach_reply, ADR-0339): the reply names the prospect, or —
 * when the collector could only match the lead — it arrived after this send.
 */
async function loadReplied(
  ps: readonly { id: string; leadId: string; sentAt: Date }[],
  counts: (leadId: string, at: Date) => boolean,
): Promise<Set<string>> {
  const out = new Set<string>();
  const rows = await db
    .selectFrom("outreach_reply")
    .select(["prospect_id", "lead_id", "received_at"])
    .where("lead_id", "in", [...new Set(ps.map((p) => p.leadId))])
    // 0167: an answer to a system mail (a trialist / tenant) is not an answer to the outreach.
    .where("context", "=", "outreach")
    .execute();
  for (const r of rows) {
    const at = toDate(r.received_at)!;
    if (!counts(r.lead_id, at)) continue;
    if (r.prospect_id) {
      out.add(r.prospect_id);
      continue;
    }
    for (const p of ps) if (p.leadId === r.lead_id && p.sentAt.getTime() <= at.getTime()) out.add(p.id);
  }
  return out;
}

/** Operator-set targets (report_target); the defaults fill any missing metric. */
export async function loadTargets(): Promise<Record<Hypothesis["key"], number>> {
  const t = { ...DEFAULT_TARGETS };
  const rows = await db.selectFrom("report_target").select(["metric", "target"]).execute();
  for (const r of rows) if (r.metric in t) t[r.metric as Hypothesis["key"]] = Number(r.target);
  return t;
}

export async function loadNotes(): Promise<ReportNote[]> {
  const rows = await db.selectFrom("report_note").select(["id", "day", "text"]).orderBy("day", "asc").execute();
  return rows.map((r) => ({ id: r.id, day: String(r.day).slice(0, 10), text: r.text }));
}

export async function addNote(day: string, text: string, createdBy: string): Promise<void> {
  await db.insertInto("report_note").values({ day, text: text.slice(0, 80), created_by: createdBy }).execute();
}

// ── the fold ────────────────────────────────────────────────────────────────

function stageCounts(ps: readonly ProspectFacts[]): StageCounts {
  let opened = 0;
  let deep = 0;
  let trialed = 0;
  let ordered = 0;
  let paid = 0;
  let returned = 0;
  let unsub = 0;
  let mailSent = 0;
  let mailOpened = 0;
  let mailClicked = 0;
  let mailClickedUnseen = 0;
  let mailPrefetch = 0;
  let mailBot = 0;
  let openedUncertain = 0;
  for (const p of ps) {
    if (p.mailTracked) {
      mailSent++;
      if (p.mailOpenedAt) {
        mailOpened++;
        if (p.openedAt) mailClicked++;
      } else if (p.openedAt) mailClickedUnseen++;
      if (p.mailPrefetch) mailPrefetch++;
      if (p.mailBot) mailBot++;
    }
    if (p.openedAt) opened++;
    else if ((p.ownCopyViews ?? 0) > 0) openedUncertain++;
    if (p.deepAt) deep++;
    if (p.trialedAt) trialed++;
    if (p.orderedAt) ordered++;
    if (p.paidAt) paid++;
    if (p.visits.length > 1) returned++;
    if (p.unsubscribedAt) unsub++;
  }
  return { sent: ps.length, opened, deep, trialed, ordered, paid, returned, unsubscribed: unsub, mailSent, mailOpened, mailClicked, mailClickedUnseen, mailPrefetch, mailBot, openedUncertain };
}

const hours = (a: Date | null, b: Date | null): number | null => (a && b ? (b.getTime() - a.getTime()) / HOUR : null);
const collect = (ps: readonly ProspectFacts[], f: (p: ProspectFacts) => number | null): number[] =>
  ps.map(f).filter((x): x is number => x !== null && Number.isFinite(x));
const rate = (a: number, b: number): number => (b ? (a / b) * 100 : NaN);

export function dimKey(p: ProspectFacts, dim: ReportDim): string {
  switch (dim) {
    case "segment":
      return p.segment;
    case "channel":
      return p.channel;
    case "device":
      return p.device;
    case "style":
      return p.style;
    case "hour":
      return String(p.sentHour).padStart(2, "0") + ":00";
    case "country":
      return p.country ?? "";
    case "mailbox":
      // The recipient's mailbox group; "none" = no e-mail went out (SMS/MMS/messenger only).
      return p.mailDomain ?? "none";
  }
}

/** The first measured letter's day (app zone) among the facts; null = nothing measured. */
function mailSinceOf(ps: readonly ProspectFacts[]): string | null {
  let min = Infinity;
  for (const p of ps) if (p.mailTracked && p.sentAt.getTime() < min) min = p.sentAt.getTime();
  return Number.isFinite(min) ? isoDay(new Date(min)) : null;
}

function isoDay(d: Date): string {
  const z = partsIn(d, APP_TZ);
  return `${z.year}-${String(z.month).padStart(2, "0")}-${String(z.day).padStart(2, "0")}`;
}

function verdictOf(value: number, target: number, direction: "higher" | "lower"): Hypothesis["verdict"] {
  if (!Number.isFinite(value)) return "none";
  if (direction === "higher") return value >= target ? "above" : value >= target * 0.7 ? "near" : "below";
  return value <= target ? "above" : value <= target * 1.3 ? "near" : "below";
}

function buyerProfile(ps: readonly ProspectFacts[]): BuyerProfile {
  const n = ps.length;
  const avg = (f: (p: ProspectFacts) => number): number => (n ? ps.reduce((s, p) => s + f(p), 0) / n : NaN);
  return {
    n,
    visitsAvg: avg((p) => p.visits.length),
    dwellMedian: median(ps.map((p) => Math.max(0, ...p.visits.map((v) => v.dwellSeconds)))),
    modulesAvg: avg((p) => p.visits.reduce((s, v) => s + v.moduleChanges, 0)),
    presetsAvg: avg((p) => p.visits.reduce((s, v) => s + v.presetChanges, 0)),
    openToPaidMedianHours: median(collect(ps, (p) => hours(p.openedAt, p.paidAt))),
    mobileShare: rate(ps.filter((p) => p.device === "mobile").length, n),
  };
}

// ── the Rendelés-panel (assets/design-refs/console/rendeles-panel/README.md) ────

const ms = (v: string | Date): number => (v instanceof Date ? v.getTime() : new Date(v).getTime());
const ACT_OF: Readonly<Record<string, PanelAct>> = {
  ask_q: "ask",
  ask_free: "ask_free",
  price_open: "price",
  pkg_tier: "pkg_tier",
  pkg_module: "pkg_module",
  plan_pick: "plan_pick",
  trial_invalid: "trial_invalid",
  trial_send_failed: "trial_send_failed",
  preset_select: "preset",
  module_add: "module",
  module_remove: "module",
  period_select: "period",
  module_info: "info",
  domain_pick: "domain",
  domain_select: "domain",
  own_domain_check: "own_domain",
  own_domain_pick: "own_domain",
  panel_collapse: "collapse",
  billing_invalid: "billing_invalid",
  order_send_failed: "order_send_failed",
};
/** The order branch's steps (1 = price / package / order panel; 5 = paid comes from the payment table). */
const ORDER_STEP_OF: Readonly<Record<string, 1 | 2 | 3 | 4>> = {
  price_open: 1,
  pkg_open: 1,
  pkg_tier: 1,
  pkg_module: 1,
  order_open: 1,
  panel_open: 1,
  checkout_step: 2,
  billing_step_open: 2,
  order_intent_submitted: 3,
  checkout_redirect: 4,
};
/** The trial branch's steps (3 = started; the free_trial table confirms it in panelSessions). */
const TRIAL_STEP_OF: Readonly<Record<string, 1 | 2 | 3>> = {
  trial_open: 1,
  trial_submit: 2,
  launch_go: 2,
  trial_start: 3,
};

/** Fold one visit into an offer session; null when the offer was never touched in it. */
export function panelSessionOf(p: Pick<ProspectFacts, "id" | "leadName" | "paidAt">, v: Visit): PanelSession | null {
  // Stable sort by time — the DB already orders, synthetic fixtures may not.
  const evs = v.events.map((e, i) => ({ e, t: ms(e.occurredAt), i })).sort((a, b) => a.t - b.t || a.i - b.i);
  const first = evs.findIndex((x) => OFFER_EVENT_VIA[x.e.type] !== undefined);
  if (first < 0) return null;
  const vias = new Set<PanelVia>();
  const acts = new Set<PanelAct>();
  let trialStep = 0;
  let orderStep = 0;
  let error = false;
  let redirected = false;
  let lastSubmit = -1;
  let lastError = -1;
  for (let k = first; k < evs.length; k++) {
    const { e } = evs[k]!;
    const via = OFFER_EVENT_VIA[e.type];
    if (via) vias.add(via);
    const os = ORDER_STEP_OF[e.type];
    if (os && os > orderStep) orderStep = os;
    const ts = TRIAL_STEP_OF[e.type];
    if (ts && ts > trialStep) trialStep = ts;
    if (e.type === "checkout_redirect") redirected = true;
    if (e.type === "order_intent_submitted") lastSubmit = k;
    if (PANEL_ERROR_EVENTS.includes(e.type)) {
      error = true;
      lastError = k;
    }
    const a = ACT_OF[e.type];
    if (a) acts.add(a);
  }
  const ordered = redirected || (lastSubmit >= 0 && lastError < lastSubmit);
  // A sent order is at least „Elküldte”, even when the billing step was never reported.
  if (ordered && orderStep < 3) orderStep = 3;
  const openT = evs[first]!.t;
  const endT = evs[evs.length - 1]!.t;
  return {
    visitId: v.id,
    prospectId: p.id,
    leadName: p.leadName,
    startedAt: v.startedAt,
    openedAt: new Date(openT),
    device: v.device,
    vias: PANEL_VIAS.filter((x) => vias.has(x)),
    seconds: Math.round(Math.max(0, (endT - openT) / 1000)),
    trialStep: trialStep as PanelSession["trialStep"],
    orderStep: orderStep as PanelSession["orderStep"],
    ordered,
    paid: false,
    paidAt: null,
    trialStarted: trialStep === 3,
    error,
    acts: PANEL_ACTS.filter((x) => acts.has(x)),
    events: evs.slice(first).map((x) => x.e),
  };
}

/**
 * Every offer session of the given prospects, newest first. „Fizetett” comes from the PAYMENT
 * table (ProspectFacts.paidAt): the lead paid at/after the visit started, and that visit reached
 * at least „Elküldte” — the latest such visit before the payment owns it, so one payment never
 * counts twice. „Próba indult” likewise from free_trial.started_at (trialedAt) when no visit
 * carried the trial_start event: the latest visit that touched the trial before the start owns it.
 */
export function panelSessions(ps: readonly ProspectFacts[]): PanelSession[] {
  const out: PanelSession[] = [];
  for (const p of ps) {
    const own = p.visits.map((v) => panelSessionOf(p, v)).filter((s): s is PanelSession => s !== null);
    const latestBefore = (at: Date, ok: (s: PanelSession) => boolean): PanelSession | undefined =>
      own.filter((s) => ok(s) && s.startedAt.getTime() <= at.getTime()).sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())[0];
    const paidAt = p.paidAt;
    const payer = paidAt ? latestBefore(paidAt, (s) => s.orderStep >= 3) : undefined;
    const trialAt = p.trialedAt;
    const trialist = trialAt && !own.some((s) => s.trialStarted) ? latestBefore(trialAt, (s) => s.trialStep >= 1) : undefined;
    for (const s of own) {
      let x = s;
      if (x === payer) x = { ...x, orderStep: 5, paid: true, paidAt };
      if (s === trialist) x = { ...x, trialStep: 3, trialStarted: true };
      out.push(x);
    }
  }
  return out.sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
}

/** The offer block's numbers for one chip filter — pure, the view computes nothing itself. */
export function summarizePanel(all: readonly PanelSession[], via: PanelFilter): PanelSummary {
  const sessions = via === "all" ? all : all.filter((s) => s.vias.includes(via));
  const n = sessions.length;
  const secs = sessions.map((s) => s.seconds);
  const left = sessions.filter((s) => !s.ordered && !s.paid && !s.trialStarted);
  const count = (f: (s: PanelSession) => boolean): number => sessions.filter(f).length;
  // A trialist who stopped in the order branch did not stop — and the other way round.
  const reach = [
    n,
    count((s) => s.trialStep >= 1),
    count((s) => s.trialStep >= 2),
    count((s) => s.trialStep >= 3),
    count((s) => s.orderStep >= 1),
    count((s) => s.orderStep >= 2),
    count((s) => s.orderStep >= 3),
    count((s) => s.orderStep >= 4),
    count((s) => s.orderStep >= 5),
  ];
  const stopped = [
    count((s) => s.trialStep === 0 && s.orderStep === 0),
    count((s) => s.trialStep === 1 && s.orderStep < 3),
    count((s) => s.trialStep === 2 && s.orderStep < 3),
    0,
    count((s) => s.orderStep === 1 && s.trialStep < 3),
    count((s) => s.orderStep === 2 && s.trialStep < 3),
    count((s) => s.orderStep === 3 && s.trialStep < 3),
    count((s) => s.orderStep === 4 && s.trialStep < 3),
    0,
  ];
  const mx = Math.max(0, ...stopped);
  const acts = Object.fromEntries(PANEL_ACTS.map((a) => [a, sessions.filter((s) => s.acts.includes(a)).length])) as Record<PanelAct, number>;
  const byVia = Object.fromEntries(PANEL_VIAS.map((v) => [v, all.filter((s) => s.vias.includes(v)).length])) as Record<PanelVia, number>;
  return {
    sessions,
    n,
    byVia,
    secondsMedian: median(secs),
    secondsP90: median(secs, 0.9),
    leftWithout: left.length,
    leftWithError: left.filter((s) => s.error).length,
    reach,
    stopped,
    hottest: mx > 0 ? stopped.indexOf(mx) : -1,
    acts,
    trialStarted: count((s) => s.trialStarted),
    submitted: count((s) => s.orderStep >= 3),
    paid: count((s) => s.paid),
  };
}

/** Everything both pages render from, for one range + one breakdown dimension + one lead type. */
/**
 * `round` given (the Tölcsér page) → that round's numbers plus the other round's headline
 * (`peer`); omitted (Viselkedés) → the first round alone.
 */
// ── Konverziós fa (ADR-0510; frozen plan: assets/design-refs/console/konverzios-fa/) ──────────

/** The tree's own filter: the recipient's mailbox (Gmail reports letter opens well, the rest less). */
export type TreeMailbox = "all" | MailDomain;
export const TREE_MAILBOXES: readonly TreeMailbox[] = ["all", "gmail", "other"];
export const parseTreeMailbox = (raw: string | null | undefined): TreeMailbox =>
  raw === "gmail" ? "gmail" : raw === "other" || raw === "egyeb" ? "other" : "all";

/** State 7 · Ajánlathoz nyúlt — any of these mock events (README „Adat-definíciók”). */
export const TREE_OFFER_EVENTS: readonly string[] = ["trial_open", "plan_view_click", "pkg_open", "panel_open", "checkout_step"];

/** The tree facts of one prospect's visits (pure; the loader and the fixtures share it). */
export function treeVisitFacts(visits: readonly Visit[], timeZone: string): Pick<ProspectFacts, "halfViewedAt" | "offerAt" | "visitDays"> {
  let half: Date | null = null;
  let offer: Date | null = null;
  const days = new Set<string>();
  for (const v of visits) {
    days.add(isoDayIn(v.startedAt, timeZone));
    if (!half && v.maxScroll >= 50) half = v.startedAt;
    if (!offer) {
      const e = v.events.find((x) => TREE_OFFER_EVENTS.includes(x.type));
      if (e) offer = e.occurredAt ? new Date(e.occurredAt) : v.startedAt;
    }
  }
  return { halfViewedAt: half, offerAt: offer, visitDays: days.size };
}

/** The tree's numbers for one cohort. States are „reached at least this far” (see the header). */
export interface TreeCounts {
  /** 1 · Kiküldve: e-mails sent. */
  readonly sent: number;
  /** 4 · Levelet nyitott (partial): letters sent while the open measurement ran / opened by a person. */
  readonly mailTracked: number;
  readonly mailOpened: number;
  readonly s5: number;
  readonly s6: number;
  readonly s7: number;
  readonly s8: number;
  readonly s9: number;
  /** Of s8: started a trial / submitted an order (a lead may do both). */
  readonly trialed: number;
  readonly ordered: number;
  /** Side exits — any level. */
  readonly replied: number;
  readonly unsubscribed: number;
  /** Visited on ≥ 2 different days (of s5). */
  readonly returned: number;
}

/** Only the e-mail cohort is on the tree (07 §A: the other channels join at 5 later). */
export const inTreeCohort = (p: ProspectFacts, mb: TreeMailbox = "all"): boolean =>
  !!p.mailDomain && (mb === "all" || p.mailDomain === mb);

export function treeCounts(ps: readonly ProspectFacts[]): TreeCounts {
  let mailTracked = 0, mailOpened = 0, s5 = 0, s6 = 0, s7 = 0, s8 = 0, s9 = 0, trialed = 0, ordered = 0, replied = 0, unsub = 0, returned = 0;
  for (const p of ps) {
    if (p.mailTracked) {
      mailTracked++;
      if (p.mailOpenedAt) mailOpened++;
    }
    const r9 = !!p.paidAt;
    const r8 = r9 || !!p.trialedAt || !!p.orderedAt;
    const r7 = r8 || !!p.offerAt;
    const r6 = r7 || !!p.halfViewedAt;
    const r5 = r6 || !!p.openedAt;
    if (r5) s5++;
    if (r6) s6++;
    if (r7) s7++;
    if (r8) s8++;
    if (r9) s9++;
    if (p.trialedAt) trialed++;
    if (p.orderedAt) ordered++;
    if (p.replied) replied++;
    if (p.unsubscribedAt) unsub++;
    if (r5 && (p.visitDays ?? new Set(p.visits.map((v) => isoDayIn(v.startedAt, p.timeZone ?? APP_TZ))).size) >= 2) returned++;
  }
  return { sent: ps.length, mailTracked, mailOpened, s5, s6, s7, s8, s9, trialed, ordered, replied, unsubscribed: unsub, returned };
}

/** A spine state's count; null = blind spot (0, 2, 3, 10) or partial (4 — read mailTracked/mailOpened). */
export function treeStateCount(c: TreeCounts, n: number): number | null {
  switch (n) {
    case 1: return c.sent;
    case 5: return c.s5;
    case 6: return c.s6;
    case 7: return c.s7;
    case 8: return c.s8;
    case 9: return c.s9;
    default: return null;
  }
}

/**
 * The parent → child counts a transition's rate is read on. The flow's 1→5 and the tree's 4→5 both read
 * 1→5 (4 is only partly measured, so 4→5 is not computed — the panel says so); blind transitions → null.
 */
export function treeTransitionCounts(c: TreeCounts, key: string): { from: number; to: number } | null {
  if (key === "1-5" || key === "4-5") return { from: c.sent, to: c.s5 };
  const [a, b] = key.split("-").map(Number) as [number, number];
  const from = treeStateCount(c, a);
  const to = treeStateCount(c, b);
  return from === null || to === null ? null : { from, to };
}

/** One row of conversion_task, as the console shows it. */
export interface TreeTask {
  readonly id: string;
  readonly node: string;
  readonly leverId: string;
  readonly owner: string;
  readonly startedAt: Date;
  /** Parent rate before the lever, percent; null = blind spot. */
  readonly beforeRate: number | null;
  readonly note: string | null;
}
export interface TreeTaskRow extends TreeTask {
  /**
   * „Után”: the parent rate on the sends since the lever started — ONLY once that cohort is measured
   * (TASK_AFTER_WAIT_DAYS old, ≥ TASK_AFTER_MIN_PARENT at the parent). `wait` = runs, nothing yet;
   * `blind` = the transition has no rate today.
   */
  readonly after: { readonly rate: number; readonly from: number; readonly to: number } | "wait" | "blind";
}

export interface TreeWeek {
  /** Monday of the send week (app zone). */
  readonly week: string;
  readonly sent: number;
  readonly opened: number;
  /** The week is still running (or its sends are younger than 7 days): the rate will still grow. */
  readonly open: boolean;
}

export interface TreeData {
  readonly mailbox: TreeMailbox;
  readonly counts: TreeCounts;
  readonly tasks: readonly TreeTaskRow[];
  /** The task table could not be read (not migrated yet): the section says so instead of „no tasks”. */
  readonly tasksUnavailable: boolean;
  /** Mérési napló: plan opens / e-mails sent per send week, last 6 weeks, live from the fold. */
  readonly weekly: readonly TreeWeek[];
}

export interface TreeTasksLoad {
  readonly tasks: readonly TreeTask[];
  readonly unavailable: boolean;
}

/** Open conversion tasks; a missing table (migration not applied yet) is „unavailable”, not an error page. */
export async function loadTreeTasks(): Promise<TreeTasksLoad> {
  try {
    const rows = await db
      .selectFrom("conversion_task")
      .select(["id", "node", "lever_id", "owner", "started_at", "before_rate", "note"])
      .where("status", "=", "open")
      .orderBy("started_at", "asc")
      .execute();
    return {
      tasks: rows.map((r) => ({
        id: r.id,
        node: r.node,
        leverId: r.lever_id,
        owner: r.owner,
        startedAt: toDate(r.started_at)!,
        beforeRate: r.before_rate === null ? null : Number(r.before_rate),
        note: r.note,
      })),
      unavailable: false,
    };
  } catch (e) {
    if ((e as { code?: string }).code === "42P01") return { tasks: [], unavailable: true };
    throw e;
  }
}

const mondayOf = (d: Date): string => {
  const day = isoDayIn(d, APP_TZ);
  const dow = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
  return addIsoDays(day, -dow);
};

/** The tree section's data — the SAME fold facts as every other panel (README ②). */
export function foldTree(
  cohortAll: readonly ProspectFacts[],
  inRange: readonly ProspectFacts[],
  mailbox: TreeMailbox,
  tasks: TreeTasksLoad,
  now: Date,
): TreeData {
  const counts = treeCounts(inRange.filter((p) => inTreeCohort(p, mailbox)));
  const cohort = cohortAll.filter((p) => inTreeCohort(p, mailbox));
  const rows: TreeTaskRow[] = tasks.tasks.map((t) => {
    if (BLIND_TRANSITIONS.includes(t.node)) return { ...t, after: "blind" as const };
    const ripe = now.getTime() - TASK_AFTER_WAIT_DAYS * DAY;
    const since = cohort.filter((p) => p.sentAt.getTime() >= t.startedAt.getTime() && p.sentAt.getTime() <= ripe);
    const tc = treeTransitionCounts(treeCounts(since), t.node);
    if (!tc) return { ...t, after: "blind" as const };
    if (t.startedAt.getTime() > ripe || tc.from < TASK_AFTER_MIN_PARENT) return { ...t, after: "wait" as const };
    return { ...t, after: { rate: (tc.to / tc.from) * 100, from: tc.from, to: tc.to } };
  });
  const thisMonday = mondayOf(now);
  const weekly: TreeWeek[] = [];
  for (let w = 5; w >= 0; w--) {
    const week = addIsoDays(thisMonday, -7 * w);
    const ps = cohort.filter((p) => mondayOf(p.sentAt) === week);
    const end = midnightIn(addIsoDays(week, 7), APP_TZ).getTime();
    weekly.push({ week, sent: ps.length, opened: ps.filter((p) => p.openedAt).length, open: now.getTime() - end < 7 * DAY });
  }
  return { mailbox, counts, tasks: rows, tasksUnavailable: tasks.unavailable, weekly };
}

export async function getReportData(
  days: ReportDays | ReportPeriod,
  dim: ReportDim,
  seg: ReportSeg = "all",
  now = new Date(),
  round?: ReportRound,
  country: ReportCountry = "all",
  mailbox: TreeMailbox = "all",
): Promise<ReportData> {
  const cur = round ?? "first";
  // The tree reads the first cold touch only (its letter-open step is the first letter's).
  const [all, targets, notes, tasks] = await Promise.all([prospectFactsFor(cur), loadTargets(), loadNotes(), cur === "first" ? loadTreeTasks() : Promise.resolve(null)]);
  const main = foldReport(all, targets, notes, days, dim, now, seg, country, tasks ? { mailbox, tasks } : undefined);
  if (!round) return main;
  const other: ReportRound = round === "re" ? "first" : "re";
  const o = foldReport(await prospectFactsFor(other), targets, notes, days, dim, now, seg, country);
  return { ...main, round, peer: { round: other, counts: o.counts, hypotheses: o.hypotheses } };
}

/** The pure fold — the pages' fixtures (kb-shot) feed it synthetic facts. */
export function foldReport(
  everyone: readonly ProspectFacts[],
  targets: Readonly<Record<Hypothesis["key"], number>>,
  notes: readonly ReportNote[],
  range: ReportDays | ReportPeriod,
  dim: ReportDim,
  now: Date,
  seg: ReportSeg = "all",
  country: ReportCountry = "all",
  tree?: { readonly mailbox: TreeMailbox; readonly tasks: TreeTasksLoad },
): ReportData {
  const period = typeof range === "number" ? reportPeriod(range, null, null, now) : range;
  const days = period.spanDays;
  // The lead-type filter scopes the WHOLE fold (cards, previous window, sparklines, cohorts,
  // timeline, behaviour) — a segment's metrics compared with that segment's own past.
  const bySeg = seg === "all" ? everyone : everyone.filter((p) => p.segment === seg);
  // The country filter the same way (ország-réteg 3/3); the chooser lists the window's countries.
  const countryCount = new Map<string, number>();
  for (const p of bySeg)
    if (p.sentAt.getTime() >= period.fromMs && p.sentAt.getTime() < period.toMs)
      countryCount.set(p.country ?? "", (countryCount.get(p.country ?? "") ?? 0) + 1);
  const countries = [...countryCount.entries()].map(([iso, sent]) => ({ iso, sent })).sort((a, b) => b.sent - a.sent || a.iso.localeCompare(b.iso));
  const all = country === "all" ? bySeg : bySeg.filter((p) => (p.country ?? "") === country);
  const from = period.fromMs;
  const prevFrom = days ? from - (period.toMs - from) : -Infinity;
  const inRange = all.filter((p) => p.sentAt.getTime() >= from && p.sentAt.getTime() < period.toMs);
  const prev = days ? all.filter((p) => p.sentAt.getTime() >= prevFrom && p.sentAt.getTime() < from) : [];

  const counts = stageCounts(inRange);
  const prevCounts = days ? stageCounts(prev) : null;

  const sentToOpen = collect(inRange, (p) => hours(p.sentAt, p.openedAt));
  const times = {
    sentToOpen: timeStats(sentToOpen),
    openToDeep: timeStats(collect(inRange, (p) => hours(p.openedAt, p.deepAt))),
    openToOrder: timeStats(collect(inRange, (p) => hours(p.openedAt, p.orderedAt))),
    orderToPaid: timeStats(collect(inRange, (p) => hours(p.orderedAt, p.paidAt))),
    sentToPaid: timeStats(collect(inRange, (p) => hours(p.sentAt, p.paidAt))),
    prevSentToOpen: days ? timeStats(collect(prev, (p) => hours(p.sentAt, p.openedAt))) : null,
  };

  // Six weekly buckets (oldest first) for the sparklines — always the last 6 weeks.
  const weekly = (f: (ps: readonly ProspectFacts[]) => number): number[] => {
    const out: number[] = [];
    for (let w = 5; w >= 0; w--) {
      const a = now.getTime() - (w + 1) * 7 * DAY;
      const b = now.getTime() - w * 7 * DAY;
      const v = f(all.filter((p) => p.sentAt.getTime() >= a && p.sentAt.getTime() < b));
      out.push(Number.isFinite(v) ? v : 0);
    }
    return out;
  };
  const hyp = (
    key: Hypothesis["key"],
    numV: number,
    denV: number,
    direction: "higher" | "lower",
    weeklyF: (ps: readonly ProspectFacts[]) => number,
    valueOverride?: number,
  ): Hypothesis => {
    const value = valueOverride ?? rate(numV, denV);
    // The previous window through the SAME measure (README ⑤: every KPI shows its change).
    const prevValue = days ? weeklyF(prev) : null;
    return { key, value, prevValue, target: targets[key], direction, verdict: verdictOf(value, targets[key], direction), num: numV, den: denV, weekly: weekly(weeklyF) };
  };
  const hypotheses: Hypothesis[] = [
    // Between „kiküldött” and the mock open: did a person open the LETTER (measured letters only)?
    hyp("mail_open_rate", counts.mailOpened, counts.mailSent, "higher", (ps) => { const c = stageCounts(ps); return rate(c.mailOpened, c.mailSent); }),
    hyp("open_rate", counts.opened, counts.sent, "higher", (ps) => rate(stageCounts(ps).opened, ps.length)),
    hyp("return_rate", counts.returned, counts.opened, "higher", (ps) => { const c = stageCounts(ps); return rate(c.returned, c.opened); }),
    hyp("deep_rate", counts.deep, counts.opened, "higher", (ps) => { const c = stageCounts(ps); return rate(c.deep, c.opened); }),
    // Same denominator as order_rate (per SENT link): the two alternative paths read side by side.
    hyp("trial_rate", counts.trialed, counts.sent, "higher", (ps) => rate(stageCounts(ps).trialed, ps.length)),
    hyp("order_rate", counts.ordered, counts.sent, "higher", (ps) => rate(stageCounts(ps).ordered, ps.length)),
    hyp("paid_rate", counts.paid, counts.ordered, "higher", (ps) => { const c = stageCounts(ps); return rate(c.paid, c.ordered); }),
    hyp("first_open_hours", sentToOpen.length, counts.opened, "lower", (ps) => median(collect(ps, (p) => hours(p.sentAt, p.openedAt))), median(sentToOpen)),
  ];

  const openers = inRange.filter((p) => p.openedAt);
  const lastVisitAt = (p: ProspectFacts): Date | null => p.visits[p.visits.length - 1]?.startedAt ?? null;
  const returns: ReturnRow[] = (["1", "2", "3", "4+"] as const).map((k) => {
    const g = openers.filter((p) => (k === "4+" ? p.visits.length >= 4 : p.visits.length === Number(k)));
    const leads: ReturnLead[] = g
      .map((p) => ({ prospectId: p.id, leadId: p.leadId, leadName: p.leadName, visits: p.visits.length, lastVisitAt: lastVisitAt(p), ordered: p.orderedAt !== null, dwellSeconds: p.visits.reduce((a, v) => a + v.dwellSeconds, 0), sources: visitSources(p.visits) }))
      .sort((a, b) => (b.lastVisitAt?.getTime() ?? 0) - (a.lastVisitAt?.getTime() ?? 0));
    return { visits: k, prospects: g.length, ordered: g.filter((p) => p.orderedAt).length, leads };
  });
  const shown = inRange.filter((p) => p.escalationShown);
  const escalation = {
    shown: shown.length,
    cta: shown.filter((p) => p.escalationCta).length,
    ordered: shown.filter((p) => p.escalationCta && p.orderedAt).length,
    dismissed: shown.filter((p) => p.escalationDismiss).length,
  };

  const groups = new Map<string, ProspectFacts[]>();
  for (const p of inRange) {
    const k = dimKey(p, dim);
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  const dims: DimRow[] = [...groups.entries()]
    .map(([key, ps]) => ({ key, counts: stageCounts(ps) }))
    .sort((a, b) => (dim === "hour" ? a.key.localeCompare(b.key) : b.counts.sent - a.counts.sent));

  // Cohorts: the last 7 send-weeks of the whole pilot (not range-filtered — a cohort IS a range).
  const cohorts: CohortRow[] = [];
  for (let w = 6; w >= 0; w--) {
    const a = now.getTime() - (w + 1) * 7 * DAY;
    const b = now.getTime() - w * 7 * DAY;
    const ps = all.filter((p) => p.sentAt.getTime() >= a && p.sentAt.getTime() < b);
    if (!ps.length) continue;
    cohorts.push({
      weekStart: isoDay(new Date(a)),
      weekEnd: isoDay(new Date(b - DAY)),
      sent: ps.length,
      opened7: ps.filter((p) => p.openedAt && p.openedAt.getTime() - p.sentAt.getTime() <= 7 * DAY).length,
      trialed14: ps.filter((p) => p.trialedAt && p.trialedAt.getTime() - p.sentAt.getTime() <= 14 * DAY).length,
      ordered14: ps.filter((p) => p.orderedAt && p.orderedAt.getTime() - p.sentAt.getTime() <= 14 * DAY).length,
      paid30: ps.filter((p) => p.paidAt && p.paidAt.getTime() - p.sentAt.getTime() <= 30 * DAY).length,
      firstOpenMedianHours: median(collect(ps, (p) => hours(p.sentAt, p.openedAt))),
      open: now.getTime() - b < 30 * DAY,
    });
  }

  // Timeline: sends and opens per Budapest day over the range (49 days for "all"); a short
  // window (today, a few custom days) still shows a week, ending on the window's last day.
  const span = Math.min(370, Math.max(7, days || 49));
  const lastDay = period.to ?? isoDay(now);
  const byDay = new Map<string, { sent: number; opened: number }>();
  for (let i = span - 1; i >= 0; i--) byDay.set(addIsoDays(lastDay, -i), { sent: 0, opened: 0 });
  for (const p of all) {
    const ds = isoDay(p.sentAt);
    const s = byDay.get(ds);
    if (s) s.sent++;
    for (const v of p.visits) {
      const o = byDay.get(isoDay(v.startedAt));
      if (o) o.opened++;
    }
  }
  const timeline: DayPoint[] = [...byDay.entries()].map(([day, c]) => ({ day, ...c }));

  // ── behaviour ─────────────────────────────────────────────────────────────
  const offerSessions = panelSessions(inRange);
  const nonBuyers = openers.filter((p) => !p.paidAt);
  const bestVisit = (p: ProspectFacts, f: (v: Visit) => number): number => Math.max(0, ...p.visits.map(f));
  const dwells = openers.map((p) => bestVisit(p, (v) => v.dwellSeconds));
  const scrolls = openers.map((p) => bestVisit(p, (v) => v.maxScroll));
  const devices = (["mobile", "tablet", "desktop"] as const).map((device) => {
    const g = openers.filter((p) => p.device === device);
    return { device, openers: g.length, paid: g.filter((p) => p.paidAt).length };
  });
  const exits: ExitRow[] = EXIT_SECTIONS.map((section, i) => ({
    section,
    reached: openers.filter((p) => bestVisit(p, (v) => v.lastSection) >= i).length,
    exited: nonBuyers.filter((p) => (p.visits[p.visits.length - 1]?.lastSection ?? -1) === i).length,
  }));
  const reasons: ReasonRow[] = EXIT_REASONS.map((reason) => {
    const g = nonBuyers.filter((p) => p.exitReason === reason);
    return { reason, count: g.length, sure: g.filter((p) => p.exitConfidence === "sure").length };
  });
  const statedAll = inRange.filter((p) => p.stated);
  const stated = STATED_REASONS.map((reason) => ({ reason, count: statedAll.filter((p) => p.stated === reason).length }));
  const both = nonBuyers.filter((p) => p.stated && p.exitReason);
  const calibMap = new Map<string, number>();
  let hits = 0;
  for (const p of both) {
    const k = `${p.stated}|${p.exitReason}`;
    calibMap.set(k, (calibMap.get(k) ?? 0) + 1);
    if (EXPECTED_STATED[p.exitReason!] === p.stated) hits++;
  }
  const calibration = [...calibMap.entries()].map(([k, count]) => {
    const [s, r] = k.split("|") as [StatedReason, ExitReason];
    return { stated: s, inferred: r, count };
  });
  const buyers = inRange.filter((p) => p.paidAt && p.openedAt);
  const fast = buyers.filter((p) => hours(p.openedAt, p.paidAt)! <= 6);
  const deep = buyers.filter((p) => hours(p.openedAt, p.paidAt)! > 6);
  const heat: number[][] = Array.from({ length: 7 }, () => Array<number>(17).fill(0));
  const heatOf = new Map<string, number[][]>();
  const heatZones = new Set<string>();
  for (const p of openers) {
    const tz = p.timeZone ?? APP_TZ;
    const own = heatOf.get(p.country ?? "") ?? Array.from({ length: 7 }, () => Array<number>(17).fill(0));
    heatOf.set(p.country ?? "", own);
    for (const v of p.visits) {
      const z = partsIn(v.startedAt, tz);
      // Weekday of the LEAD's local calendar day (UTC noon of that day is safe from DST shifts);
      // getUTCDay gives 0 = Sunday, the grid is Monday-first.
      const dow = (new Date(`${isoDayIn(v.startedAt, tz)}T12:00:00Z`).getUTCDay() + 6) % 7;
      if (z.hour >= 7 && z.hour <= 23) {
        heat[dow]![z.hour - 7]!++;
        own[dow]![z.hour - 7]!++;
        heatZones.add(tz);
      }
    }
  }
  const heatBest = [...heatOf.entries()]
    .map(([c, grid]) => {
      let best = { country: c, dow: 0, hour: 0, n: 0 };
      grid.forEach((row, dow) => row.forEach((n, hi) => { if (n > best.n) best = { country: c, dow, hour: hi + 7, n }; }));
      return best;
    })
    .filter((b) => b.n > 0)
    .sort((a, b) => b.n - a.n || a.country.localeCompare(b.country));

  return {
    days,
    period,
    dim,
    seg,
    country,
    countries,
    now,
    prospects: inRange,
    counts,
    prevCounts,
    times,
    hypotheses,
    mailByDomain: { gmail: stageCounts(inRange.filter((p) => p.mailDomain === "gmail")), other: stageCounts(inRange.filter((p) => p.mailDomain === "other")) },
    mailSince: mailSinceOf(everyone),
    ...(tree ? { tree: foldTree(all, inRange, tree.mailbox, tree.tasks, now) } : {}),
    returns,
    openSources: foldOpenSources(inRange),
    escalation,
    dims,
    cohorts,
    timeline,
    notes,
    behaviour: {
      openers: openers.length,
      nonBuyers: nonBuyers.length,
      dwellMedian: median(dwells),
      dwellP90: median(dwells, 0.9),
      scrollMedian: median(scrolls),
      scrollBottomShare: rate(scrolls.filter((s) => s >= 75).length, scrolls.length),
      devices,
      panelReached: openers.filter((p) => bestVisit(p, (v) => v.lastSection) >= sectionIndex("panel")).length,
      paymentStalled: inRange.filter((p) => p.orderedAt && !p.paidAt).length,
      statedCount: statedAll.length,
      exits,
      reasons,
      stated,
      calibration,
      calibrationHits: hits,
      calibrationTotal: both.length,
      fastBuyers: buyerProfile(fast),
      deepBuyers: buyerProfile(deep),
      heat,
      heatZones: [...heatZones],
      heatBest,
      video: videoStatsOf(openers.map((p) => p.visits.flatMap((v) => v.events))),
      panel: {
        sessions: offerSessions,
        touched: new Set(offerSessions.map((s) => s.prospectId)).size,
      },
    },
    targets,
  };
}

// ── the Mock tab (frozen plan: assets/design-refs/console/mock-tab/README.md) ────

/** README ②: channel chip — „E-mail” = any mail touch, „MMS / SMS” = any mobile touch. */
export type MockChannelFilter = "all" | "email" | "mobile";
export const MOCK_CHANNELS: readonly MockChannelFilter[] = ["all", "email", "mobile"];
/** README ⑧: Legvonzóbb · Legutóbbi · Leghosszabb idő. */
export type MockSort = "score" | "sent" | "dwell";
export const MOCK_SORTS: readonly MockSort[] = ["score", "sent", "dwell"];
/** README ④/⑤: below this many sends a template is „kevés adat” and never named in the verdict. */
export const MOCK_MIN_SENDS = 10;
/** README ⑧: the list grows 25 at a time. */
export const MOCK_PAGE = 25;
/** README ⑦: the attractiveness weights (sum = 100). */
export const MOCK_WEIGHTS = { opened: 20, returned: 15, min1: 15, full: 15, panel: 15, replied: 10, ordered: 10 } as const;
/** README ⑤: the ladder, in the card's order. */
export const MOCK_STEPS = ["opened", "min1", "full", "returned", "engaged"] as const;
export type MockStep = (typeof MOCK_STEPS)[number];

/** The signals of ONE sent mock — everything the score and the ladder read. */
export interface MockSignals {
  readonly opened: boolean;
  /** ≥ 2 human visits. */
  readonly returned: boolean;
  /** ≥ 60 s summed over the visits. */
  readonly min1: boolean;
  /** ≥ 75 % scroll in any visit. */
  readonly full: boolean;
  readonly panel: boolean;
  readonly replied: boolean;
  readonly ordered: boolean;
  readonly unsubscribed: boolean;
}

export interface MockRow extends MockSignals {
  readonly prospectId: string;
  readonly leadId: string;
  readonly name: string;
  readonly template: string;
  readonly templateLabel: string;
  readonly skin: string;
  readonly channel: Channel;
  readonly sentAt: Date;
  readonly views: number;
  /** Seconds: the SUM of the visits' dwellSeconds (README: „Az idő = … ÖSSZEGE”). */
  readonly dwellSeconds: number;
  readonly maxScroll: number;
  /** Hours from the send to the first human visit; null = never opened. */
  readonly firstOpenHours: number | null;
  readonly score: number;
}

export interface MockCard {
  /** Template id; "" = the „Minden sablon” card. */
  readonly key: string;
  readonly label: string;
  readonly sent: number;
  readonly opened: number;
  /** README ⑤: fewer than MOCK_MIN_SENDS sends (never on the „Minden sablon” card). */
  readonly few: boolean;
  /** Whole percents of the SENT, in MOCK_STEPS order; NaN when sent = 0. */
  readonly steps: readonly number[];
  /** Open % minus the all-mock open % (whole points); NaN without data. */
  readonly openDelta: number;
  readonly avgScore: number;
  /** Wilson 95 % interval of the open rate, whole percents; null when sent = 0. */
  readonly ci: readonly [number, number] | null;
}

export type MockVerdict =
  | { readonly kind: "none" }
  | {
      readonly kind: "compare";
      readonly top: MockCard;
      readonly bottom: MockCard;
      readonly avgOpen: number;
      /** The two 95 % intervals overlap → the gap may still be chance. */
      readonly overlap: boolean;
    };

export interface MockReport {
  readonly days: ReportDays;
  readonly ch: MockChannelFilter;
  /** Every sent mock of the range + channel, in „Legvonzóbb” order. */
  readonly rows: readonly MockRow[];
  readonly all: MockCard;
  /** One card per template, most sends first. */
  readonly cards: readonly MockCard[];
  readonly verdict: MockVerdict;
  /** The shared country strip's filter ("all" = every country) and its per-country mock counts. */
  readonly country?: ReportCountry;
  readonly countries?: readonly CountryCount[];
}

/** README ⑦: 0–100; an unsubscribe zeroes it. */
export function mockScore(s: MockSignals): number {
  if (s.unsubscribed) return 0;
  const w = MOCK_WEIGHTS;
  return (
    (s.opened ? w.opened : 0) +
    (s.returned ? w.returned : 0) +
    (s.min1 ? w.min1 : 0) +
    (s.full ? w.full : 0) +
    (s.panel ? w.panel : 0) +
    (s.replied ? w.replied : 0) +
    (s.ordered ? w.ordered : 0)
  );
}

export function mockStepHit(s: MockSignals, step: MockStep): boolean {
  return step === "engaged" ? s.panel || s.replied || s.ordered : s[step];
}

/** Wilson score interval (95 %, z = 1.96) of k successes in n, as fractions; null when n = 0. */
export function wilson(k: number, n: number): readonly [number, number] | null {
  if (!n) return null;
  const z = 1.96;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const w = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - w) / d), Math.min(1, (c + w) / d)];
}

/** The template's console label: the part before „ — ” (src/engine/templates/*.ts `label`). */
export function templateLabelOf(id: string, labels: Readonly<Record<string, string>>): string {
  const l = labels[id];
  return l ? l.split(" — ")[0]!.trim() : id;
}

export function mockRowOf(p: ProspectFacts, labels: Readonly<Record<string, string>>): MockRow {
  const dwell = p.visits.reduce((s, v) => s + v.dwellSeconds, 0);
  const scroll = Math.max(0, ...p.visits.map((v) => v.maxScroll));
  const sig: MockSignals = {
    opened: p.visits.length > 0,
    returned: p.visits.length >= 2,
    min1: dwell >= 60,
    full: scroll >= 75,
    panel: p.visits.some((v) => v.panelOpened),
    replied: p.replied,
    ordered: p.orderedAt !== null,
    unsubscribed: p.unsubscribedAt !== null,
  };
  return {
    ...sig,
    prospectId: p.id,
    leadId: p.leadId,
    name: p.leadName,
    template: p.template,
    templateLabel: templateLabelOf(p.template, labels),
    skin: p.style,
    channel: p.channel,
    sentAt: p.sentAt,
    views: p.visits.length,
    dwellSeconds: dwell,
    maxScroll: scroll,
    firstOpenHours: p.openedAt ? (p.openedAt.getTime() - p.sentAt.getTime()) / HOUR : null,
    score: mockScore(sig),
  };
}

const pctWhole = (a: number, b: number): number => (b ? Math.round((a / b) * 100) : NaN);

function mockCard(key: string, label: string, rows: readonly MockRow[], avgOpen: number, isAll: boolean): MockCard {
  const n = rows.length;
  const opened = rows.filter((r) => r.opened).length;
  const steps = MOCK_STEPS.map((s) => pctWhole(rows.filter((r) => mockStepHit(r, s)).length, n));
  const ci = wilson(opened, n);
  return {
    key,
    label,
    sent: n,
    opened,
    few: !isAll && n < MOCK_MIN_SENDS,
    steps,
    openDelta: Number.isFinite(steps[0]!) && Number.isFinite(avgOpen) ? steps[0]! - avgOpen : NaN,
    avgScore: n ? Math.round(rows.reduce((s, r) => s + r.score, 0) / n) : 0,
    ci: ci ? [Math.round(ci[0] * 100), Math.round(ci[1] * 100)] : null,
  };
}

/** README ④: name the most- and least-opened template among those with ≥ 10 sends. */
export function mockVerdict(cards: readonly MockCard[], avgOpen: number): MockVerdict {
  const big = cards.filter((c) => c.sent >= MOCK_MIN_SENDS).sort((a, b) => b.opened / b.sent - a.opened / a.sent);
  if (big.length < 2) return { kind: "none" };
  const top = big[0]!;
  const bottom = big[big.length - 1]!;
  const a = wilson(top.opened, top.sent)!;
  const b = wilson(bottom.opened, bottom.sent)!;
  return { kind: "compare", top, bottom, avgOpen, overlap: a[0] <= b[1] };
}

export function inMockChannel(c: Channel, ch: MockChannelFilter): boolean {
  if (ch === "email") return c === "email" || c === "email_sms";
  if (ch === "mobile") return c === "sms" || c === "mms" || c === "email_sms";
  return true;
}

/** README ⑧ ordering — the view and the client script sort by the same keys. */
export function sortMockRows(rows: readonly MockRow[], sort: MockSort): MockRow[] {
  const by =
    sort === "sent"
      ? (a: MockRow, b: MockRow) => b.sentAt.getTime() - a.sentAt.getTime()
      : sort === "dwell"
        ? (a: MockRow, b: MockRow) => b.dwellSeconds - a.dwellSeconds || b.sentAt.getTime() - a.sentAt.getTime()
        : (a: MockRow, b: MockRow) => b.score - a.score || b.dwellSeconds - a.dwellSeconds || b.sentAt.getTime() - a.sentAt.getTime();
  return [...rows].sort(by);
}

/** README ⑥/⑧: the list filter — template card + name search (case-insensitive substring). */
export function mockRowMatches(r: MockRow, tpl: string | null, q: string): boolean {
  return (!tpl || r.template === tpl) && (!q || r.name.toLowerCase().includes(q.toLowerCase()));
}

/** The pure fold of the Mock tab — the kb-shot fixtures and the check feed it synthetic facts. */
export function foldMockReport(
  all: readonly ProspectFacts[],
  labels: Readonly<Record<string, string>>,
  days: ReportDays,
  ch: MockChannelFilter,
  now: Date,
  country: ReportCountry = "all",
): MockReport {
  const from = days ? now.getTime() - days * DAY : -Infinity;
  const inWindow = all.filter((p) => p.sentAt.getTime() >= from && inMockChannel(p.channel, ch));
  // The shared country strip: mocks per lead country in the range + channel, before the country filter.
  const countries = countCountries(inWindow, (p) => p.country);
  const rows = sortMockRows(
    inWindow.filter((p) => inReportCountry(country, p.country)).map((p) => mockRowOf(p, labels)),
    "score",
  );
  const allCard = mockCard("", "", rows, NaN, true);
  const avgOpen = allCard.steps[0]!;
  const groups = new Map<string, MockRow[]>();
  for (const r of rows) groups.set(r.template, [...(groups.get(r.template) ?? []), r]);
  const cards = [...groups.entries()]
    .map(([k, rs]) => mockCard(k, rs[0]!.templateLabel, rs, avgOpen, false))
    .sort((a, b) => b.sent - a.sent || a.label.localeCompare(b.label, "hu"));
  return { days, ch, rows, all: allCard, cards, verdict: mockVerdict(cards, avgOpen), country, countries };
}

export async function getMockReport(
  days: ReportDays,
  ch: MockChannelFilter,
  labels: Readonly<Record<string, string>>,
  now = new Date(),
  country: ReportCountry = "all",
): Promise<MockReport> {
  return foldMockReport(await prospectFactsFor(), labels, days, ch, now, country);
}
