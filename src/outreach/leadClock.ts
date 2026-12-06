// NEMZETKÖZI B (2026-11-22) — the FOLLOW-UP clocks in the LEAD's country.
//
// ORSZÁG-RÉTEG 3/5 (countryOutreach.ts) put the COLD outreach on the lead's clock. Every message
// that comes AFTER it — the escalation follow-up (8–20, any day, ADR-0287), the behaviour message
// (weekday 8–20, ADR-0439), the non-opener letter (the mock-outreach window, ADR-0334), the trial
// escalation (trial days on the start's calendar, ADR-0425) — still read the Budapest wall clock
// and ignored the lead's public holidays: a Croatian lead got its reminder at a Budapest hour, on
// a Croatian holiday. Here each of those windows takes the lead's COUNTRY ROW (time_zone,
// public_holidays). Unknown country → closed (fail closed; ADR-0437 ③ — "no row" is never HU).
//
// ⛔ The HU row (Europe/Budapest, no holidays — ADR-0455 ⑩) returns, byte for byte, what the
// Budapest-only function returned: the callers hand in that function as `home`, and a row with
// the Budapest clock gets exactly its answer (scripts/country-layer-check.mts sweeps it).
//
// Pure over the loaded snapshot, except leadCountryCfg (one indexed read).
import {
  countryConfigSync,
  countryOf,
  countryOfLead,
  DISPATCH_DEFAULTS,
  WEEKDAYS_ALL,
  WEEKDAYS_MON_FRI,
  type CountryConfig,
  type LetterDays,
  type LetterKind,
} from "../country.js";
import { normalizePhoneIn } from "../text/phoneCountry.js";
import { isHolidayDay, nextAnswerWindowStartIn, type WindowHours } from "../crm/countryClock.js";
import { SEND_WINDOW, SEND_WINDOW_TZ, behaviorWindowBlocks } from "../sms/sendWindow.js";
import { hhmmIn, isoDayIn, minutesIn } from "../text/zoneTime.js";
import { outreachWindowBlocksIn } from "./countryOutreach.js";

export type LeadClock = Pick<CountryConfig, "iso2" | "name" | "timeZone" | "publicHolidays"> & {
  /** 0185: the row's per-letter send days (a row literal without them reads the code's old days). */
  readonly dispatch?: { readonly letterDays?: Partial<LetterDays> };
};

/** The country row a stored lead is messaged by, or null (no country / no row → fail closed). */
export async function leadCountryCfg(leadId: string): Promise<CountryConfig | null> {
  return countryConfigSync(await countryOfLead(leadId));
}

/** Is the row's clock the Budapest-only clock (the HU row): same zone, no holidays? */
export function isBudapestClock(cfg: Pick<CountryConfig, "timeZone" | "publicHolidays">): boolean {
  return cfg.timeZone === SEND_WINDOW_TZ && cfg.publicHolidays.length === 0;
}

const CLOSED = "a lead országa nincs az ország-rétegben — az üzenet nem ütemezhető (zárva)"; // i18n-exempt: operátori ok, sosem éri el a leadet

interface LocalWindow {
  readonly hours: WindowHours;
  /** The letter's send days on the row (0185 — weekday bits, Mon=1 … Sun=64); holidays are always skipped. */
  readonly days: number;
  /** The days the Budapest-only `home` function encodes: on the Budapest clock with exactly these, its sentence stands. */
  readonly homeDays: number;
  /** Operator-facing name of the message, for the sentence. */
  readonly what: string;
}

/** Is `isoDay` one of the mask's weekdays (Mon=1 … Sun=64)? */
function onMaskDay(isoDay: string, days: number): boolean {
  const wd = new Date(`${isoDay}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  return (days & (1 << ((wd + 6) % 7))) !== 0;
}

/** Is the window open at `now` in the row's zone, on its calendar? */
export function localWindowOpenIn(now: Date, cfg: LeadClock, w: LocalWindow): boolean {
  const day = isoDayIn(now, cfg.timeZone);
  if (!onMaskDay(day, w.days) || isHolidayDay(day, cfg.publicHolidays)) return false;
  const m = minutesIn(now, cfg.timeZone);
  return m >= w.hours.fromHour * 60 && m < w.hours.toHour * 60;
}

/** The next start of the window after `now` (null: no day of the week is on). */
function nextLocalStart(now: Date, cfg: LeadClock, w: LocalWindow): Date | null {
  if (!w.days) return null;
  return nextAnswerWindowStartIn(now, { ...cfg, weekdays: w.days, skipHolidays: true }, w.hours);
}

/** Why the window is shut at `now` for `cfg` (operator-facing), or null when it is open. */
function localWindowBlocks(now: Date, cfg: LeadClock | null, w: LocalWindow, home: (now: Date) => string | null): string | null {
  if (!cfg) return CLOSED;
  if (isBudapestClock(cfg) && w.days === w.homeDays) return home(now);
  if (!w.days) return `${w.what} kiküldési napjai közül ${cfg.name} során egy sincs bekapcsolva — nem ütemezhető`; // i18n-exempt: operátori ok, sosem éri el a leadet
  if (localWindowOpenIn(now, cfg, w)) return null;
  const days = w.days === WEEKDAYS_MON_FRI ? "munkanapjain" : w.days === WEEKDAYS_ALL ? "nem ünnepnapjain" : "beállított kiküldési napjain";
  const next = w.days === WEEKDAYS_ALL ? null : nextLocalStart(now, cfg, w)?.toISOString();
  return `${w.what} csak ${cfg.name} ${days} ${w.hours.fromHour}:00–${w.hours.toHour}:00 (${cfg.timeZone}) között megy ki (ott most ${hhmmIn(now, cfg.timeZone)})${next ? ` — legközelebb ${next}` : ""}`; // i18n-exempt: operátori ok, sosem éri el a leadet
}

/** The row's send days of a later letter (0185); a row object without them (a test's literal) reads the code's old days. */
export function letterDaysOf(cfg: { readonly dispatch?: { readonly letterDays?: Partial<LetterDays> } }, kind: LetterKind): number {
  const v = cfg.dispatch?.letterDays?.[kind];
  return Number.isInteger(v) ? (v as number) : DISPATCH_DEFAULTS.letterDays[kind];
}

/** The escalation follow-up letter (ADR-0287): 8–20 local, on the row's reminder days (0185; every day by default), never on its holidays. */
export function followupWindowBlocksIn(now: Date, cfg: LeadClock | null, home: (now: Date) => string | null): string | null {
  const days = cfg ? letterDaysOf(cfg, "escalation") : WEEKDAYS_ALL;
  return localWindowBlocks(now, cfg, { hours: SEND_WINDOW, days, homeDays: WEEKDAYS_ALL, what: "az emlékeztető" }, home);
}

/** The behaviour message (ADR-0439): 8–20 local, on the row's behaviour-message days (0185; Mon–Fri by default), never on its holidays. */
export function behaviorWindowBlocksIn(now: Date, cfg: LeadClock | null): string | null {
  const days = cfg ? letterDaysOf(cfg, "behavior") : WEEKDAYS_MON_FRI;
  return localWindowBlocks(now, cfg, { hours: SEND_WINDOW, days, homeDays: WEEKDAYS_MON_FRI, what: "viselkedés-üzenet" }, behaviorWindowBlocks);
}

/**
 * The non-opener letter: the mock-outreach window in the lead's country (countryOutreach.ts — the row's
 * send window, zone, holiday switch), on the row's NON-OPENER days (0185, ADR-0576). Until 0185 the
 * row's one mask was cut to Monday–Friday here (weekend trial, owner 2026-12-05: the weekend days are
 * for the first cold letter alone); 0185 wrote that cut into nonopener_weekdays, so nothing moved. The
 * HU row with its Mon–Fri days → mockOutreachWindowBlocks' sentence, as before.
 */
export function nonOpenerWindowBlocksIn(now: Date, cfg: CountryConfig | null): string | null {
  return outreachWindowBlocksIn(now, cfg && withSendDays(cfg, letterDaysOf(cfg, "nonOpener")));
}

/** The trial messages (ADR-0425): as the non-opener letter, on the row's TRIAL days (0185). */
export function trialWindowBlocksIn(now: Date, cfg: CountryConfig | null): string | null {
  return outreachWindowBlocksIn(now, cfg && withSendDays(cfg, letterDaysOf(cfg, "trial")));
}

/** The country row with the cold window's days replaced by a letter's own days (the row is not touched). */
export function withSendDays(cfg: CountryConfig, weekdays: number): CountryConfig {
  return weekdays === cfg.dispatch.weekdays ? cfg : { ...cfg, dispatch: { ...cfg.dispatch, weekdays } };
}

/** The calendar day `d` falls on in the row's zone (the HU row: the Budapest day). */
export function leadDayOf(d: Date, cfg: Pick<CountryConfig, "timeZone">): string {
  return isoDayIn(d, cfg.timeZone);
}

/**
 * The lead's phone as E.164 in ITS country (A SUB's normalizePhoneIn; the HU row = the full
 * Hungarian plan, so a Hungarian lead's key is what normalizePhone gave). `areaCountry` is the
 * scrape area's country, for a lead without its own raw.country. No row → only an
 * internationally written number is read (a national one has no country to belong to).
 */
export function leadPhoneE164(
  raw: { readonly phone?: unknown; readonly country?: unknown } | null | undefined,
  areaCountry?: string | null,
): string | null {
  const phone = typeof raw?.phone === "string" ? raw.phone.trim() : "";
  if (!phone) return null;
  return normalizePhoneIn(phone, countryConfigSync(countryOf(raw, areaCountry)));
}
