// The cold lane's RAMP and BRAKE (owner, 2026-11-18: "több ezer darabot akarok kiküldeni NAPONTA",
// on a sending domain that is one day old).
//
// A fresh domain has no sending history, and Gmail's guideline is explicit: "Avoid introducing
// sudden volume spikes if you do not have a history of sending large volumes." So the daily
// e-mail volume CLIMBS: `startCap` on the first working day, +`growthPct` every working day,
// never above `maxCap` (100 → +30%/day reaches 2 000 in ~12 working days). All countries count
// together — the reputation is the DOMAIN's, not a market's.
//
// The brake reads what the recipients did. The 24-hour view rate of the previous working day's
// e-mail sends (mock_view, bots excluded — the same measure that showed 21–39% healthy and
// 0–1% in spam on 2026-11-16..18) decides once per day, before the first send:
//   < STOP_BELOW   → the switch goes OFF and the house is alerted (mail + SMS);
//   < FREEZE_BELOW → the cap stops growing (holdCap = today's cap) and the house is alerted;
//   ≥ RELEASE_ABOVE with a hold in place → the hold is lifted.
// Fewer than MIN_SAMPLE sends → no verdict (a quiet day is not evidence). Gmail recipients are
// judged on their own when there are enough of them: that is where the reputation broke.
import { sql } from "kysely";
import { db } from "../db/client.js";
import { alertHouse } from "../console/houseAlert.js";
import { MOCK_OUTREACH_WINDOW } from "../sms/sendWindow.js";
import { ownCopySuspectSql } from "./ownCopyViews.js";
import { emailDeliveredSql } from "./delivered.js";
import { budapestDayEnd, budapestIsoDay, budapestMidnight, budapestMinutes } from "../text/budapestTime.js";

export interface ColdRamp {
  /** First working day of the ramp (Budapest calendar day, YYYY-MM-DD). */
  readonly startDay: string;
  /** Leads per day on the first day. */
  readonly startCap: number;
  /** Growth per WORKING day, percent (30 = ×1.3). */
  readonly growthPct: number;
  /** The ceiling the ramp never exceeds. */
  readonly maxCap: number;
  /** Brake: the ramp may not exceed this until released (null/absent = no hold). */
  readonly holdCap?: number | null;
  /** The Budapest day the brake last judged — one verdict per day. */
  readonly judgedDay?: string | null;
  /**
   * The OPEN brake's cut (judgeOpenTrend): the day's total — and every country's quota with it — is
   * multiplied by this factor (0 < cut < 1; null/absent = no cut). Never below the measurable floor
   * (OPEN_MIN_DAY letters a day), so the brake can see a recovery.
   */
  readonly openCut?: number | null;
  /** Consecutive healthy open verdicts while a cut is in place — OPEN_RECOVER_DAYS of them lift it one step. */
  readonly openOkStreak?: number | null;
}

export const RAMP_MIN_SAMPLE = 30;
export const RAMP_STOP_BELOW = 0.04;
export const RAMP_FREEZE_BELOW = 0.1;
export const RAMP_RELEASE_ABOVE = 0.15;
/**
 * THE OPEN BRAKE (brief kezbesites-fek-20261209, owner „mehet, mindhármat”). Cause-agnostic: a falling open
 * rate is a reason to send less whatever drives it — the 12-09 seed probe put every letter in the Primary tab of
 * two fresh Gmail accounts, while the Gmail drop lined up with letter/sender changes (control 54% → the kereses
 * letter for all 12-05: 36% → a personal sender name 12-07: 18%). The mock_view brake above
 * only fires on an absolute collapse (4% / 10%); the 24-hour MAIL OPEN rate (email_open kind='open', not
 * own) is judged the same way, on absolute thresholds only (owner 2026-12-09 „mehet”: the brake steps in only on
 * real trouble — the first version's 35% floor and 0.7 × weekly-mean rule would have halved the 19–23% days of
 * 12-07/08, which a seed probe showed to be Primary-tab deliveries, not spam):
 *   rate < OPEN_STOP_BELOW → the sender switch goes OFF (as the view brake's stop) and the house is alerted by SMS;
 *   rate < OPEN_FLOOR → the day's total is halved (openCut × 0.5, never under OPEN_CUT_MIN) and the house is alerted;
 *   OPEN_RECOVER_DAYS consecutive healthy verdicts (≥ OPEN_RECOVER_ABOVE) → the cut doubles back one step.
 * The baseline (mean of the OPEN_BASELINE_DAYS before) is still read, but only reported, never judged on.
 */
export const OPEN_STOP_BELOW = 0.04;
export const OPEN_FLOOR = 0.1;
export const OPEN_RECOVER_ABOVE = 0.15;
export const OPEN_RECOVER_DAYS = 2;
export const OPEN_CUT_STEP = 0.5;
export const OPEN_CUT_MIN = 0.25;
/** The cut never takes the day under this many letters: fewer than RAMP_MIN_SAMPLE a day is no verdict, and a brake that cannot measure never releases. */
export const OPEN_MIN_DAY = RAMP_MIN_SAMPLE;
/** How many days before the judged one make the baseline. */
export const OPEN_BASELINE_DAYS = 7;
/** The send timer's cadence (citoviso-outreach-dispatch.timer: OnCalendar=*:0/2) — the SHORTEST gap a firing assumes. */
export const TICK_MINUTES = 2;
/** The longest gap a firing makes up for: a queue that was empty for hours does not leave in one burst. */
export const MAX_GAP_MINUTES = 30;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A stored ramp, validated; anything malformed → null (no ramp, the static caps hold). */
export function parseColdRamp(raw: unknown): ColdRamp | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const startDay = typeof r.startDay === "string" && ISO_DAY.test(r.startDay) ? r.startDay : null;
  const startCap = Number(r.startCap);
  const growthPct = Number(r.growthPct);
  const maxCap = Number(r.maxCap);
  if (!startDay || !Number.isInteger(startCap) || startCap < 1 || !Number.isFinite(growthPct) || growthPct < 0 || !Number.isInteger(maxCap) || maxCap < startCap) {
    return null;
  }
  const holdCap = Number.isInteger(r.holdCap) && (r.holdCap as number) >= 0 ? (r.holdCap as number) : null;
  const judgedDay = typeof r.judgedDay === "string" && ISO_DAY.test(r.judgedDay) ? r.judgedDay : null;
  const cut = Number(r.openCut);
  const openCut = r.openCut != null && Number.isFinite(cut) && cut > 0 && cut < 1 ? cut : null;
  const openOkStreak = openCut != null && Number.isInteger(r.openOkStreak) && (r.openOkStreak as number) > 0 ? (r.openOkStreak as number) : null;
  return { startDay, startCap, growthPct, maxCap, holdCap, judgedDay, openCut, openOkStreak };
}

function isWorkingDay(isoDay: string): boolean {
  const wd = new Date(`${isoDay}T00:00:00Z`).getUTCDay();
  return wd >= 1 && wd <= 5;
}

function shiftDay(isoDay: string, days: number): string {
  const d = new Date(`${isoDay}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Working days (Mon–Fri) strictly after `startDay` up to and including `today`; 0 on/before the start. */
export function workingDaysAfter(startDay: string, today: string): number {
  if (today <= startDay) return 0;
  let n = 0;
  for (let d = shiftDay(startDay, 1); d <= today; d = shiftDay(d, 1)) if (isWorkingDay(d)) n++;
  return n;
}

/** The previous working day before `today` (Budapest calendar). */
export function previousWorkingDay(today: string): string {
  let d = shiftDay(today, -1);
  while (!isWorkingDay(d)) d = shiftDay(d, -1);
  return d;
}

/**
 * The sum of the countries' own daily quotas (their rows' daily_quota) — the FLOOR of the shared
 * domain ramp (owner 2026-11-30: „Horvátországra 50, Magyarországra meg 100 van. Az nekem 150. Nem
 * tudom, miért állt meg 100-nál”). A country with no quota (0 / malformed) adds nothing.
 */
export function countryQuotaSum(cfgs: readonly { readonly dailyQuota?: number | null }[]): number {
  let sum = 0;
  for (const c of cfgs) if (Number.isInteger(c.dailyQuota) && (c.dailyQuota as number) > 0) sum += c.dailyQuota as number;
  return sum;
}

/**
 * Today's ceiling. With open countries (`countryTotal` = countryQuotaSum of the open countries
 * > 0) the day's total IS that sum (owner 2026-11-30: „Horvátországra 50, Magyarországra meg 100
 * van. Az nekem 150”): the ramp's growth and a released brake hold never lift it above the sum
 * (2026-12-01: the brake released the hold, the grown ramp allowed 2 330 and the pacing sent a
 * letter every 30–40 s; widening the day is the owner's call — through the country quotas), and a
 * hold never narrows it under the sum. The brake still STOPS the lane (enabled = false).
 * Without open countries: start × growth^(working days), capped by maxCap and by a brake hold.
 */
export function rampCapOn(ramp: ColdRamp, today: string, countryTotal = 0): number {
  if (Number.isFinite(countryTotal) && countryTotal > 0) return Math.round(Math.floor(countryTotal) * openCutOf(ramp, countryTotal));
  const grown = Math.round(ramp.startCap * Math.pow(1 + ramp.growthPct / 100, workingDaysAfter(ramp.startDay, today)));
  let cap = Math.min(ramp.maxCap, grown);
  if (ramp.holdCap != null) cap = Math.min(cap, ramp.holdCap);
  return Math.round(cap * openCutOf(ramp, cap));
}

/**
 * The open brake's effective factor on a day of `total` letters: the stored cut, lifted so the day keeps
 * OPEN_MIN_DAY letters (a smaller day is no verdict — the brake would never see the recovery); 1 = no cut.
 */
export function openCutOf(ramp: Pick<ColdRamp, "openCut"> | null | undefined, total: number): number {
  const cut = ramp?.openCut;
  if (cut == null || !(cut > 0 && cut < 1)) return 1;
  if (!(total > 0)) return cut;
  return Math.min(1, Math.max(cut, OPEN_MIN_DAY / total));
}

/** One country's quota under the open brake (`factor` = openCutOf of the day's total) — the cut hits every market alike. */
export function cutQuota(quota: number, factor: number): number {
  if (!(quota > 0)) return 0;
  return factor >= 1 ? quota : Math.round(quota * factor);
}

/**
 * How many leads THIS timer firing may send so the day's remainder spreads evenly over the
 * remaining window (Budapest 08:00–toHour) instead of leaving in one burst — measured
 * 2026-11-16: 180 Gmail letters in two morning hours preceded the collapse. 0 when the cap is
 * reached; the last slots take what is left.
 *
 * The share is measured on the REAL time since the previous send (`lastSentAt`, today's last
 * sent dispatch; none today → since the window opened), not on the timer's nominal cadence:
 * 2026-11-30 one firing took ~9 minutes (the gate re-judging and the mock refresh ran in the
 * same unit), every firing still took a 2-minute share, and 4 of the day's 100 had left by
 * 08:36. A firing now sends remaining × gap / minutesLeft, the gap clamped to
 * [TICK_MINUTES, MAX_GAP_MINUTES] — slow firings catch up, an idle queue does not burst.
 * Rounded DOWN, but never below ONE while the cap lasts (owner 2026-11-30: one letter every 2
 * minutes, no spreading — a day of 100 may leave by late morning; the cap, not the pacing, sets
 * the volume).
 */
export function tickAllowance(now: Date, ramp: ColdRamp, sentToday: number, lastSentAt: Date | null = null, countryTotal = 0): number {
  const remaining = rampCapOn(ramp, budapestIsoDay(now), countryTotal) - sentToday;
  if (remaining <= 0) return 0;
  const nowMin = budapestMinutes(now);
  const minutesLeft = Math.max(1, MOCK_OUTREACH_WINDOW.toHour * 60 - nowMin);
  const sinceOpen = nowMin - MOCK_OUTREACH_WINDOW.fromHour * 60;
  const sinceLast = lastSentAt && budapestIsoDay(lastSentAt) === budapestIsoDay(now) ? (now.getTime() - lastSentAt.getTime()) / 60_000 : sinceOpen;
  const gap = Math.min(MAX_GAP_MINUTES, Math.max(TICK_MINUTES, sinceLast));
  // Owner 2026-11-30: "akkor 2 percenként menjen a kibaszott levél" — no thinning below one letter
  // per firing: while the day's cap lasts, every firing (2-minute timer) sends at least one.
  return Math.min(remaining, Math.max(1, Math.floor((remaining * gap) / Math.max(gap, minutesLeft))));
}

export interface ColdHealth {
  readonly day: string;
  readonly sent: number;
  readonly viewed: number;
  readonly gmailSent: number;
  readonly gmailViewed: number;
  /** Opened within 24 hours (email_open kind='open', the owner's own copy excluded) — the open brake's measure. */
  readonly opened?: number;
  readonly gmailOpened?: number;
}

/** E-mail sends of one Budapest day and how many were viewed (non-bot) within 24 hours. */
// Only letters whose 24-hour view window has CLOSED are judged. 2026-12-09: the brake ran at 08:00 on the
// 08:00-sent letters of the day before (most of them minutes short of 24 h, the afternoon ones 16 h), read
// 2/55 Gmail views and switched the lane off, while the letter landed in the Primary inbox of two Gmail
// accounts. A matured letter of the previous working day after `day`'s end still counts; one sent less than
// 24 h before `asOf` waits for the next judgement.
export async function coldHealthOf(day: string, asOf: Date = new Date()): Promise<ColdHealth> {
  const from = budapestMidnight(day);
  const dayEnd = budapestDayEnd(day);
  const matured = new Date(asOf.getTime() - 24 * 3600 * 1000);
  // the window's start: the previous working day's start, but never later than 24 h before the matured edge,
  // so the morning letters of the day before (still unmatured at the morning judgement) are replaced by the
  // matured ones of the day before that
  const start = new Date(Math.min(from.getTime(), matured.getTime() - 24 * 3600 * 1000));
  const to = new Date(Math.min(dayEnd.getTime(), matured.getTime()));
  const r = await sql<{ sent: string; viewed: string; gsent: string; gviewed: string; opened: string; gopened: string }>`
    select count(*) as sent,
           count(*) filter (where v.seen) as viewed,
           count(*) filter (where p.gmail) as gsent,
           count(*) filter (where p.gmail and v.seen) as gviewed,
           count(*) filter (where v.opened) as opened,
           count(*) filter (where p.gmail and v.opened) as gopened
    from (
      select p.id, p.email_sent_at,
             lower(split_part(p.contact_email, '@', 2)) in ('gmail.com', 'googlemail.com') as gmail
      from prospect p
      where p.email_sent_at >= ${start} and p.email_sent_at <= ${to} and p.contact_email is not null
        -- a letter known not to have arrived (bounce, sender-side spam refusal) is no send (delivered.ts)
        and ${emailDeliveredSql("p")}
        and ${LANE_LETTER_SQL}
    ) p
    cross join lateral (
      select exists (
        select 1 from mock_view v
        where v.prospect_id = p.id and coalesce(v.device, '') <> 'bot'
          and v.started_at between p.email_sent_at and p.email_sent_at + interval '24 hours'
          -- the owner opening his unmarked copy (ownCopyViews.ts) is not the recipient's view
          and not ${ownCopySuspectSql(sql`p.email_sent_at`)}
      ) as seen,
      ${OPENED_24H_SQL} as opened
    ) v
  `.execute(db);
  const row = r.rows[0];
  return {
    day,
    sent: Number(row?.sent ?? 0),
    viewed: Number(row?.viewed ?? 0),
    gmailSent: Number(row?.gsent ?? 0),
    gmailViewed: Number(row?.gviewed ?? 0),
    opened: Number(row?.opened ?? 0),
    gmailOpened: Number(row?.gopened ?? 0),
  };
}

/** The letter (alias p, email_sent_at) was opened within 24 hours — the cold host's per-lead image fetch (emailOpen.ts). */
const OPENED_24H_SQL = sql<boolean>`exists (
  select 1 from email_open o
  where o.prospect_id = p.id and o.kind = 'open' and not o.own
    and o.at between p.email_sent_at and p.email_sent_at + interval '24 hours'
)`;

/**
 * The open brake's baseline: the 24-hour open rate of each of the OPEN_BASELINE_DAYS Budapest days
 * before `day`, on `basis` (Gmail recipients / everyone); a day under RAMP_MIN_SAMPLE letters on that
 * basis is left out (a quiet day is not evidence).
 */
/**
 * The brake judges the getcitoviso.com LANE only (owner via Production 2026-12-16): a letter that left from a warm-up box
 * (cold_mail_log.sender_box, warmSender.ts) is not the lane's, and neither its opens nor its silence move the brake.
 */
export const LANE_LETTER_SQL = sql<boolean>`not exists (select 1 from cold_mail_log wb where wb.prospect_id = p.id and wb.sender_box is not null)`;

export async function openBaselineOf(day: string, basis: "gmail" | "all"): Promise<number[]> {
  const from = budapestMidnight(shiftDay(day, -OPEN_BASELINE_DAYS));
  const to = budapestMidnight(day);
  const r = await sql<{ sent_at: Date | string; opened: boolean }>`
    select p.email_sent_at as sent_at, ${OPENED_24H_SQL} as opened
    from prospect p
    where p.email_sent_at >= ${from} and p.email_sent_at < ${to} and p.contact_email is not null
      and ${emailDeliveredSql("p")}
      and ${LANE_LETTER_SQL}
      and (${basis === "all"} or lower(split_part(p.contact_email, '@', 2)) in ('gmail.com', 'googlemail.com'))
  `.execute(db);
  // bucketed on the house (domain) day, as the ramp counts
  const days = new Map<string, { sent: number; opened: number }>();
  for (const x of r.rows) {
    const d = budapestIsoDay(new Date(x.sent_at));
    const b = days.get(d) ?? { sent: 0, opened: 0 };
    b.sent++;
    if (x.opened) b.opened++;
    days.set(d, b);
  }
  return [...days.values()].filter((x) => x.sent >= RAMP_MIN_SAMPLE).map((x) => x.opened / x.sent);
}

export type OpenVerdict =
  | { readonly kind: "no-data"; readonly sent: number }
  | {
      readonly kind: "stop" | "cut" | "hold" | "recover" | "ok";
      readonly basis: "gmail" | "all";
      readonly sent: number;
      readonly rate: number;
      /** Mean of the baseline days (null: none had enough letters). */
      readonly baseline: number | null;
      readonly openCut: number | null;
      readonly openOkStreak: number | null;
    };

/** The basis the open brake judges on: Gmail recipients when there are enough of them (that is where the reputation breaks). */
export function openBasisOf(h: ColdHealth): "gmail" | "all" | null {
  return h.gmailSent >= RAMP_MIN_SAMPLE ? "gmail" : h.sent >= RAMP_MIN_SAMPLE ? "all" : null;
}

/** The pure open verdict: today's matured open rate against the baseline days' rates (same basis) and the current cut. */
export function judgeOpenTrend(h: ColdHealth, baselineRates: readonly number[], ramp: Pick<ColdRamp, "openCut" | "openOkStreak">): OpenVerdict {
  const basis = openBasisOf(h);
  if (!basis) return { kind: "no-data", sent: h.sent };
  const sent = basis === "gmail" ? h.gmailSent : h.sent;
  const rate = (basis === "gmail" ? (h.gmailOpened ?? 0) : (h.opened ?? 0)) / sent;
  const baseline = baselineRates.length ? baselineRates.reduce((a, b) => a + b, 0) / baselineRates.length : null;
  const cur = ramp.openCut != null && ramp.openCut > 0 && ramp.openCut < 1 ? ramp.openCut : null;
  const base = { basis, sent, rate, baseline } as const;
  if (rate < OPEN_STOP_BELOW) return { kind: "stop", ...base, openCut: cur, openOkStreak: null };
  if (rate < OPEN_FLOOR) {
    const next = Math.max(OPEN_CUT_MIN, (cur ?? 1) * OPEN_CUT_STEP);
    return { kind: cur != null && next >= cur ? "hold" : "cut", ...base, openCut: Math.min(cur ?? 1, next), openOkStreak: null };
  }
  const healthy = rate >= OPEN_RECOVER_ABOVE;
  if (cur == null) return { kind: "ok", ...base, openCut: null, openOkStreak: null };
  if (!healthy) return { kind: "hold", ...base, openCut: cur, openOkStreak: null };
  const streak = (ramp.openOkStreak ?? 0) + 1;
  if (streak < OPEN_RECOVER_DAYS) return { kind: "hold", ...base, openCut: cur, openOkStreak: streak };
  const up = cur / OPEN_CUT_STEP;
  return { kind: "recover", ...base, openCut: up >= 1 ? null : up, openOkStreak: null };
}

export type BrakeVerdict =
  | { readonly kind: "no-data"; readonly sent: number }
  | { readonly kind: "ok" | "stop" | "freeze" | "release"; readonly basis: "gmail" | "all"; readonly sent: number; readonly rate: number };

/** The pure verdict on one day's health; `held` = a hold is currently in place. */
export function judgeColdHealth(h: ColdHealth, held: boolean): BrakeVerdict {
  const basis: "gmail" | "all" | null = h.gmailSent >= RAMP_MIN_SAMPLE ? "gmail" : h.sent >= RAMP_MIN_SAMPLE ? "all" : null;
  if (!basis) return { kind: "no-data", sent: h.sent };
  const sent = basis === "gmail" ? h.gmailSent : h.sent;
  const rate = (basis === "gmail" ? h.gmailViewed : h.viewed) / sent;
  if (rate < RAMP_STOP_BELOW) return { kind: "stop", basis, sent, rate };
  if (rate < RAMP_FREEZE_BELOW) return { kind: "freeze", basis, sent, rate };
  if (held && rate >= RAMP_RELEASE_ABOVE) return { kind: "release", basis, sent, rate };
  return { kind: "ok", basis, sent, rate };
}

/** A view "stop" stands only without an open measurement; with one, it becomes a freeze (the open brake judges delivery). */
export function viewStopNeedsOpen(v: BrakeVerdict, open: { readonly kind: string }): BrakeVerdict {
  return v.kind === "stop" && open.kind !== "no-data" ? { ...v, kind: "freeze" } : v;
}

const pct = (x: number): string => `${(x * 100).toFixed(1)}%`;

/**
 * Once per Budapest day, before the first send: judge the previous working day and apply the
 * verdict to the settings through `save`. `countryTotal` (countryQuotaSum) only shapes the logged
 * and alerted cap — with open countries the day's total is their quota sum whatever the verdict. Returns the settings to continue with (the switch
 * may have gone off). Alerts are best-effort: a failed alert never blocks the verdict.
 */
export async function applyColdBrake<S extends { readonly enabled: boolean; readonly ramp?: ColdRamp | null }>(
  now: Date,
  settings: S,
  save: (next: Partial<S>) => Promise<S>,
  countryTotal = 0,
): Promise<S> {
  const ramp = settings.ramp;
  if (!ramp) return settings;
  const today = budapestIsoDay(now);
  if (ramp.judgedDay === today) return settings;
  const day = previousWorkingDay(today);
  const health = await coldHealthOf(day, now);
  // The open brake (judgeOpenTrend) rides the same daily verdict: its cut is merged into whatever ramp the
  // view brake wrote. A failed baseline read never blocks the view verdict (the cut then stays as it was).
  const ob = openBasisOf(health);
  let open: OpenVerdict = { kind: "no-data", sent: health.sent };
  try {
    open = judgeOpenTrend(health, ob ? await openBaselineOf(day, ob) : [], ramp);
  } catch (e) {
    console.error(`[cold-ramp] megnyitási alap nem olvasható: ${(e as Error).message}`);
  }
  // Owner 2026-12-10 („javítsd ezt az egész fost”): spam shows in the OPEN rate, not in the plan views. The view
  // brake stopped the lane on 12-09 and 12-10 at 3.6% views while 14.5% opened (letters were delivered). So a view
  // collapse only switches the sender off when there is no open measurement to judge delivery by; with a measured
  // open rate the open brake alone stops, and a low view rate only holds the ramp (as a freeze).
  const verdict = viewStopNeedsOpen(judgeColdHealth(health, ramp.holdCap != null), open);
  const todayCap = rampCapOn({ ...ramp, holdCap: null }, today);
  let next: Partial<S>;
  let alert: { subject: string; text: string; sms: boolean } | null = null;
  const where = verdict.kind === "no-data" ? "" : ` (${verdict.basis === "gmail" ? "Gmail-címzettek" : "minden címzett"}: ${verdict.sent} levél, ${pct(verdict.rate)} nézte meg 24 órán belül)`;
  switch (verdict.kind) {
    case "stop":
      next = { enabled: false, stoppedBy: "brake" as const, ramp: { ...ramp, holdCap: Math.min(ramp.holdCap ?? Infinity, todayCap), judgedDay: today } } as unknown as Partial<S>;
      alert = {
        subject: `Hideg kiküldés LEÁLLÍTVA — ${day} nézési arány ${pct(verdict.rate)}`,
        text: `A ${day}-i e-mailek nézési aránya${where} a ${pct(RAMP_STOP_BELOW)} küszöb alatt van: a Gmail valószínűleg spambe teszi a leveleket. A getcitoviso.com-sáv kapcsolója KI (a bemelegítő fiókok, ha a terv be van kapcsolva, küldenek tovább). Döntés után: outreach-dispatch.mts on (és ramp release, ha a felfutás mehet tovább).`,
        sms: true,
      };
      break;
    case "freeze":
      next = { ramp: { ...ramp, holdCap: Math.min(ramp.holdCap ?? Infinity, todayCap), judgedDay: today } } as Partial<S>;
      alert = {
        subject: `Hideg felfutás BEFAGYASZTVA ${rampCapOn(ramp, today, countryTotal)}/nap — ${day} nézési arány ${pct(verdict.rate)}`,
        text: `A ${day}-i e-mailek nézési aránya${where} a ${pct(RAMP_FREEZE_BELOW)} küszöb alatt van. A napi keret ${rampCapOn(ramp, today, countryTotal)} (a nyitott országok kereteinek összege; a felfutás tartva), amíg az arány ${pct(RAMP_RELEASE_ABOVE)} fölé nem megy (akkor magától old), vagy: outreach-dispatch.mts ramp release.`,
        sms: false,
      };
      break;
    case "release":
      next = { ramp: { ...ramp, holdCap: null, judgedDay: today } } as Partial<S>;
      break;
    default:
      next = { ramp: { ...ramp, judgedDay: today } } as Partial<S>;
  }
  const baseRamp = ((next as { ramp?: ColdRamp }).ramp ?? ramp) as ColdRamp;
  if (open.kind !== "no-data") {
    next = { ...next, ramp: { ...baseRamp, openCut: open.openCut, openOkStreak: open.openOkStreak } } as Partial<S>;
    if (open.kind === "stop") next = { ...next, enabled: false, stoppedBy: "brake" as const } as unknown as Partial<S>;
  }
  const saved = await save(next);
  const capNow = rampCapOn(saved.ramp ?? ramp, today, countryTotal);
  const openWhere = open.kind === "no-data" ? "" : ` (${open.basis === "gmail" ? "Gmail-címzettek" : "minden címzett"}: ${open.sent} levél, ${pct(open.rate)} nyitotta meg 24 órán belül; előző ${OPEN_BASELINE_DAYS} nap átlaga ${open.baseline == null ? "—" : pct(open.baseline)})`;
  console.log(`[cold-ramp] ${today}: ${day} → ${verdict.kind}${where}; megnyitás → ${open.kind}${openWhere}; mai keret ${capNow}`);
  if (open.kind === "stop") {
    const alertStop = {
      subject: `Hideg kiküldés LEÁLLÍTVA — ${day} megnyitás ${pct(open.rate)}`,
      text: `A ${day}-i hideg levelek megnyitási aránya${openWhere} a ${pct(OPEN_STOP_BELOW)} küszöb alatt van: a levelek valószínűleg spambe kerülnek. A getcitoviso.com-sáv kapcsolója KI (a bemelegítő fiókok, ha a terv be van kapcsolva, küldenek tovább). Döntés után: outreach-dispatch.mts on.`,
      sms: true,
    };
    alert = alert ? { ...alert, text: `${alert.text}\n\n${alertStop.text}`, sms: true } : alertStop;
  }
  if (open.kind === "cut") {
    const before = rampCapOn(ramp, today, countryTotal);
    const alertCut = {
      subject: `Hideg napi keret CSÖKKENTVE ${before} → ${capNow}/nap — ${day} megnyitás ${pct(open.rate)}`,
      text: `A ${day}-i hideg levelek megnyitási aránya${openWhere} a ${pct(OPEN_FLOOR)} küszöb alatt van. Az ok nem biztos, hogy a kézbesítés: a levél-változat, a feladó vagy a címzett-összetétel váltása is lehet — a fék az okot nem ítéli meg, csak kevesebbet küld, amíg a megnyitás vissza nem jön. A napi teljes keret (minden ország kvótája arányosan) ${before} → ${capNow}. Magától nő vissza, ha ${OPEN_RECOVER_DAYS} egymást követő napon a megnyitás ≥ ${pct(OPEN_RECOVER_ABOVE)}.`,
      sms: false,
    };
    alert = alert ? { ...alert, text: `${alert.text}\n\n${alertCut.text}` } : alertCut;
  }
  if (alert) {
    try {
      await alertHouse({ tag: "cold-ramp", ...alert });
    } catch (e) {
      console.error(`[cold-ramp] riasztás nem ment ki: ${(e as Error).message}`);
    }
  }
  return saved;
}
