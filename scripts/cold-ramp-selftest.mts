// Self-test of the cold ramp's pure rules (src/outreach/coldRamp.ts): the climb, the ceiling, the
// brake's hold, the per-firing allowance and the health verdict. No DB, no network.
//
//   npx tsx scripts/cold-ramp-selftest.mts
import assert from "node:assert/strict";
import {
  countryQuotaSum,
  cutQuota,
  judgeOpenTrend,
  openCutOf,
  OPEN_CUT_MIN,
  OPEN_MIN_DAY,
  judgeColdHealth,
  viewStopNeedsOpen,
  parseColdRamp,
  previousWorkingDay,
  rampCapOn,
  MAX_GAP_MINUTES,
  TICK_MINUTES,
  tickAllowance,
  workingDaysAfter,
  type ColdRamp,
} from "../src/outreach/coldRamp.js";
import { MOCK_OUTREACH_WINDOW } from "../src/sms/sendWindow.js";

// 2026-11-18 is a Wednesday.
assert.equal(workingDaysAfter("2026-11-18", "2026-11-18"), 0, "start day itself");
assert.equal(workingDaysAfter("2026-11-18", "2026-11-19"), 1, "next day");
assert.equal(workingDaysAfter("2026-11-18", "2026-11-23"), 3, "Thu, Fri, Mon — the weekend does not count");
assert.equal(workingDaysAfter("2026-11-18", "2026-11-17"), 0, "before the start");
assert.equal(previousWorkingDay("2026-11-23"), "2026-11-20", "Monday looks back to Friday");
assert.equal(previousWorkingDay("2026-11-19"), "2026-11-18");

const ramp: ColdRamp = { startDay: "2026-11-19", startCap: 100, growthPct: 30, maxCap: 3000 };
assert.equal(rampCapOn(ramp, "2026-11-19"), 100, "day 1");
assert.equal(rampCapOn(ramp, "2026-11-20"), 130, "day 2: ×1.3");
assert.equal(rampCapOn(ramp, "2026-11-23"), 169, "day 3 (Monday): ×1.3²");
assert.equal(rampCapOn(ramp, "2026-12-04"), 1792, "11 working days later: 100 × 1.3^11");
assert.equal(rampCapOn(ramp, "2026-12-07"), 2330, "12 working days later: 100 × 1.3^12 — past 2 000 in the 13th working day");
assert.equal(rampCapOn(ramp, "2026-12-09"), 3000, "the ceiling holds (100 × 1.3^14 = 3 937 → 3 000)");
assert.equal(rampCapOn({ ...ramp, holdCap: 169 }, "2026-12-07"), 169, "a brake hold caps the climb");
// Owner 2026-11-30 („Horvátországra 50, Magyarországra meg 100 van. Az nekem 150”): the day's total is
// at least the open countries' quotas summed — a hold (100) does not narrow it under that sum.
assert.equal(countryQuotaSum([{ dailyQuota: 100 }, { dailyQuota: 50 }]), 150, "HU 100 + HR 50");
assert.equal(countryQuotaSum([{ dailyQuota: 100 }, { dailyQuota: 0 }, { dailyQuota: null }, { dailyQuota: 1.5 }]), 100, "no / malformed quota adds nothing");
assert.equal(rampCapOn({ ...ramp, holdCap: 100 }, "2026-12-07", 150), 150, "11-30: the 100 hold lifts to the countries' 150");
assert.equal(rampCapOn({ ...ramp, holdCap: 0 }, "2026-12-07", 150), 150, "even a zero hold does not go under the sum (only the STOP switch halts the lane)");
assert.equal(rampCapOn(ramp, "2026-12-07", 150), 150, "12-01: a grown ramp (2 330) with the hold released does NOT lift the day above the sum");
assert.equal(rampCapOn({ ...ramp, holdCap: null }, "2026-12-01", 150), 150, "12-01 exactly: released brake, ramp 1 379 → still 150");
assert.equal(rampCapOn(ramp, "2026-11-19", 0), 100, "no floor → the ramp as before");
{
  const at = new Date("2026-11-30T09:00:00Z");
  const held: ColdRamp = { ...ramp, holdCap: 100 };
  assert.equal(tickAllowance(at, held, 100, null), 0, "without the floor a 100 hold is full at 100");
  assert.ok(tickAllowance(at, held, 100, null, 150) >= 1, "with the floor 150 the 101st letter still goes");
  assert.equal(tickAllowance(at, held, 150, null, 150), 0, "…and the 151st does not");
  // 12-01 08:28: the released ramp let a 2 330 day pace a letter every 30–40 s. On the 150 total the
  // pace is the even share of what is LEFT of the 150, never under one letter per 2-minute firing.
  const open = { ...ramp, holdCap: null };
  const at0828 = new Date("2026-12-01T07:28:00Z");
  const minsLeft = MOCK_OUTREACH_WINDOW.toHour * 60 - (8 * 60 + 28);
  assert.equal(tickAllowance(at0828, open, 37, new Date(at0828.getTime() - 2 * 60_000), 150), Math.max(1, Math.floor((113 * 2) / minsLeft)), "12-01: the share of the 113 left of 150, not of 2 330");
  assert.equal(tickAllowance(at0828, open, 37, new Date(at0828.getTime() - 2 * 60_000), 150), 1, "…which is one letter per 2-minute firing");
  // A whole day on the 2-minute timer never exceeds the 150 and never sends more than one a firing here.
  let sent = 0;
  let last: Date | null = null;
  let maxPerFiring = 0;
  for (let m = MOCK_OUTREACH_WINDOW.fromHour * 60; m < MOCK_OUTREACH_WINDOW.toHour * 60; m += TICK_MINUTES) {
    const now = new Date(Date.UTC(2026, 11, 1, Math.floor(m / 60) - 1, m % 60));
    const a = tickAllowance(now, open, sent, last, 150);
    if (a > 0) { sent += a; last = now; maxPerFiring = Math.max(maxPerFiring, a); }
  }
  assert.equal(sent, 150, "the day ends at the 150 total");
  assert.ok(maxPerFiring <= 2, `no burst: at most 2 a firing (got ${maxPerFiring})`);
}

// Allowance: 10:00 Budapest on a day with 2 000 to go, the previous send 2 minutes ago → the
// remainder over the 2-minute slots left until the window closes (MOCK_OUTREACH_WINDOW.toHour —
// the owner may move it).
const { fromHour, toHour } = MOCK_OUTREACH_WINDOW;
const big = { ...ramp, startCap: 2000, maxCap: 2000 };
const at10 = new Date("2026-11-19T09:00:00Z"); // 10:00 CET
const minsAgo = (d: Date, m: number) => new Date(d.getTime() - m * 60_000);
const slots = Math.floor((toHour * 60 - 600) / TICK_MINUTES);
assert.equal(tickAllowance(at10, big, 0, minsAgo(at10, 2)), Math.floor((2000 * 2) / (toHour * 60 - 600)), `even share of 2 000 over ${slots} slots`);
assert.equal(tickAllowance(at10, ramp, 100, minsAgo(at10, 2)), 0, "cap reached → nothing");
assert.equal(tickAllowance(at10, ramp, 0, minsAgo(at10, 2)), 1, "owner 11-30: a 2-minute firing sends one even when the even share is under one");
const late = new Date(Date.UTC(2026, 10, 19, toHour - 2, 59)); // <toHour-1>:59 CET, one slot left
assert.equal(tickAllowance(late, big, 1990, minsAgo(late, 2)), 10, "the last slot takes the rest");
// The real gap counts, not the nominal cadence: 9 minutes since the last send → 9 minutes' share.
assert.equal(tickAllowance(at10, big, 0, minsAgo(at10, 9)), Math.floor((2000 * 9) / (toHour * 60 - 600)), "a 9-minute gap takes a 9-minute share");
// …but an idle queue does not burst: hours without a send → at most MAX_GAP_MINUTES' share.
assert.equal(tickAllowance(at10, big, 0, minsAgo(at10, 180)), Math.floor((2000 * MAX_GAP_MINUTES) / (toHour * 60 - 600)), "idle hours → capped catch-up");
// No send today yet → the gap is counted from the window's opening (same cap).
assert.equal(tickAllowance(at10, big, 0, null), Math.floor((2000 * MAX_GAP_MINUTES) / (toHour * 60 - 600)), "first send of the day");
assert.equal(tickAllowance(at10, big, 0, new Date("2026-11-18T15:00:00Z")), Math.floor((2000 * MAX_GAP_MINUTES) / (toHour * 60 - 600)), "yesterday's send is not today's gap");

// THE GATE (coordinator 11-30: one letter every ~9 minutes, 4 of 100 by 08:36): whatever the
// firing's real cadence, a full queue sends ≥ 95% of the day's cap inside the window — and never
// over it.
function simulateDay(cap: number, everyMin: number, midday?: { at: number; sent: number }): number {
  const r: ColdRamp = { ...ramp, startCap: cap, maxCap: cap };
  let sent = 0;
  let last: Date | null = null;
  for (let m = fromHour * 60 + 1; m < toHour * 60; m += everyMin) {
    const now = new Date(Date.UTC(2026, 10, 19, 0, m - 60)); // CET = UTC+1
    const a = tickAllowance(now, r, sent, last);
    assert.ok(a >= 0 && sent + a <= cap, `never over the cap (${everyMin}-min firings, ${m} min)`);
    if (a > 0) {
      sent += a;
      last = now;
    }
    if (midday && m <= midday.at) midday.sent = sent;
  }
  return sent;
}
for (const every of [2, 5, 9, 11, 15]) {
  for (const cap of [100, 130, 500, 2000]) {
    const sent = simulateDay(cap, every);
    assert.ok(sent >= 0.95 * cap, `${every}-min firings send ${sent} of ${cap} (≥ 95%)`);
    // Owner 2026-11-30: never thinner than one letter per firing — by midday at least the firings'
    // count (or the whole cap) has left.
    const mid = { at: Math.round(((fromHour + toHour) / 2) * 60), sent: 0 };
    simulateDay(cap, every, mid);
    const firingsByMid = Math.floor((mid.at - (fromHour * 60 + 1)) / every) + 1;
    assert.ok(mid.sent >= Math.min(cap, firingsByMid), `${every}-min firings: ${mid.sent} of ${cap} by midday (≥ one per firing)`);
  }
}

// Verdicts.
const h = (sent: number, viewed: number, gmailSent = 0, gmailViewed = 0) => ({ day: "2026-11-18", sent, viewed, gmailSent, gmailViewed });
assert.equal(judgeColdHealth(h(20, 0), false).kind, "no-data", "under the sample floor");
assert.equal(judgeColdHealth(h(200, 60, 120, 40), false).kind, "ok", "33% Gmail");
assert.equal(judgeColdHealth(h(200, 60, 120, 2), false).kind, "stop", "1.7% Gmail stops even if the rest looks fine");
assert.equal(judgeColdHealth(h(200, 14, 120, 9), false).kind, "freeze", "7.5% Gmail freezes");
assert.equal(judgeColdHealth(h(200, 40, 120, 24), true).kind, "release", "20% with a hold → release");
assert.equal(judgeColdHealth(h(200, 40, 120, 24), false).kind, "ok", "20% without a hold → ok");
assert.equal(judgeColdHealth(h(50, 1, 10, 0), false).kind, "stop", "too few Gmail → all recipients judged: 2%");
// owner 2026-12-10: a view stop switches off only without an open measurement (12-09: 3.6% views, 14.5% opens)
const vs = judgeColdHealth(h(200, 60, 55, 2), false);
assert.equal(viewStopNeedsOpen(vs, { kind: "ok" }).kind, "freeze", "low views + measured healthy opens → freeze, not off");
assert.equal(viewStopNeedsOpen(vs, { kind: "cut" }).kind, "freeze", "low views + open cut → the open brake cuts, no off");
assert.equal(viewStopNeedsOpen(vs, { kind: "no-data" }).kind, "stop", "no open measurement → the view stop stands");
assert.equal(viewStopNeedsOpen(judgeColdHealth(h(200, 60, 120, 40), false), { kind: "ok" }).kind, "ok", "non-stop verdicts unchanged");

// Parsing.
assert.equal(parseColdRamp(null), null);
assert.equal(parseColdRamp({ startDay: "2026-11-19", startCap: 100, growthPct: 30, maxCap: 50 }), null, "max under start");
assert.deepEqual(parseColdRamp({ startDay: "2026-11-19", startCap: 100, growthPct: 30, maxCap: 3000, holdCap: 169, judgedDay: "2026-11-20" }), {
  startDay: "2026-11-19",
  startCap: 100,
  growthPct: 30,
  maxCap: 3000,
  holdCap: 169,
  judgedDay: "2026-11-20",
  openCut: null,
  openOkStreak: null,
});
assert.equal(parseColdRamp({ startDay: "2026-11-19", startCap: 100, growthPct: 30, maxCap: 3000, openCut: 0.5, openOkStreak: 1 })?.openCut, 0.5, "the open cut survives a reload");
assert.equal(parseColdRamp({ startDay: "2026-11-19", startCap: 100, growthPct: 30, maxCap: 3000, openCut: 1 })?.openCut, null, "a cut of 1 is no cut");
assert.equal(parseColdRamp({ startDay: "2026-11-19", startCap: 100, growthPct: 30, maxCap: 3000, openCut: -1 })?.openCut, null, "a malformed cut is no cut");

// THE OPEN BRAKE (brief kezbesites-fek-20261209). The live Gmail 24-hour open rates (prospect × email_open):
// 12-01 69/120, 12-02 32/63, 12-03 63/113, 12-04 59/120, 12-06 43/118, 12-07 17/90, 12-08 8/55.
{
  const oh = (gmailSent: number, gmailOpened: number, sent = gmailSent + 30, opened = gmailOpened + 12) =>
    ({ day: "2026-12-07", sent, viewed: 0, gmailSent, gmailViewed: 0, opened, gmailOpened });
  const week = [69 / 120, 32 / 63, 63 / 113, 59 / 120];
  const none = { openCut: null, openOkStreak: null };
  // owner 2026-12-09: only real trouble — the 19–36% days of 12-06..08 are no cut any more
  assert.equal(judgeOpenTrend(oh(118, 43), week, none).kind, "ok", "12-06: 36% → ok (no relative rule)");
  assert.equal(judgeOpenTrend(oh(90, 17), [...week, 43 / 118], none).kind, "ok", "12-07: 19% → ok");
  assert.equal(judgeOpenTrend(oh(55, 8), [...week, 43 / 118, 17 / 90], none).kind, "ok", "12-08: 15% → ok");
  const c1 = judgeOpenTrend(oh(100, 8), week, none);
  assert.deepEqual([c1.kind, (c1 as { openCut: number }).openCut], ["cut", 0.5], "8% → cut to half");
  const c2 = judgeOpenTrend(oh(100, 8), week, { openCut: 0.5, openOkStreak: null });
  assert.deepEqual([c2.kind, (c2 as { openCut: number }).openCut], ["cut", OPEN_CUT_MIN], "8% again → the floor factor");
  assert.equal(judgeOpenTrend(oh(100, 8), week, { openCut: OPEN_CUT_MIN, openOkStreak: null }).kind, "hold", "8% at the floor → hold (no new alert)");
  assert.equal(judgeOpenTrend(oh(100, 3), week, none).kind, "stop", "3% → stop");
  assert.equal(judgeOpenTrend(oh(100, 3), week, { openCut: 0.5, openOkStreak: null }).kind, "stop", "3% with a cut → stop");
  assert.equal(judgeOpenTrend(oh(100, 10), [], none).kind, "ok", "exactly 10% → ok");
  assert.equal(judgeOpenTrend(oh(10, 0, 20, 0), week, none).kind, "no-data", "too few letters → no verdict");
  assert.equal(judgeOpenTrend(oh(10, 1, 60, 30), week, none).kind, "ok", "too few Gmail → everyone: 50%");
  // recovery: two healthy days (≥ 15%) in a row lift one step; an in-between day resets the count
  const r1 = judgeOpenTrend(oh(60, 30), week, { openCut: OPEN_CUT_MIN, openOkStreak: null });
  assert.deepEqual([r1.kind, (r1 as { openOkStreak: number }).openOkStreak], ["hold", 1], "1st healthy day → streak 1");
  const r2 = judgeOpenTrend(oh(60, 30), week, { openCut: OPEN_CUT_MIN, openOkStreak: 1 });
  assert.deepEqual([r2.kind, (r2 as { openCut: number }).openCut], ["recover", 0.5], "2nd healthy day → 0.25 → 0.5");
  const r3 = judgeOpenTrend(oh(60, 30), week, { openCut: 0.5, openOkStreak: 1 });
  assert.deepEqual([r3.kind, (r3 as { openCut: number | null }).openCut], ["recover", null], "0.5 → no cut");
  const mid = judgeOpenTrend(oh(100, 12), week, { openCut: 0.5, openOkStreak: 1 });
  assert.deepEqual([mid.kind, (mid as { openOkStreak: number | null }).openOkStreak], ["hold", null], "12% (≥ 10%, < 15%) → no recovery, the count restarts");
  // the cut on the day: HU 35 + HR 15 = 50; a 0.5 cut would be 25, under the measurable floor → 30
  assert.equal(openCutOf({ openCut: 0.5 }, 50), OPEN_MIN_DAY / 50, "the floor keeps 30 letters a day");
  assert.equal(rampCapOn({ ...ramp, openCut: 0.5 }, "2026-12-10", 50), 30, "50 → 30 (the floor)");
  assert.equal(rampCapOn({ ...ramp, openCut: 0.5 }, "2026-12-10", 150), 75, "150 → 75");
  assert.equal(rampCapOn({ ...ramp, openCut: OPEN_CUT_MIN }, "2026-12-10", 150), 38, "150 → ×0.25 = 38");
  assert.equal(rampCapOn({ ...ramp, openCut: 0.5 }, "2026-12-10", 20), 20, "a day already under the floor is not cut");
  assert.equal(rampCapOn({ ...ramp, openCut: null }, "2026-12-10", 150), 150, "no cut → the sum");
  assert.equal(rampCapOn({ ...ramp, openCut: 0.5 }, "2026-11-19"), 50, "no open countries: the ramp's 100 → 50");
  const f = openCutOf({ openCut: 0.5 }, 150);
  assert.equal(cutQuota(100, f) + cutQuota(50, f), 75, "the countries share the cut: HU 50 + HR 25");
  assert.equal(cutQuota(35, openCutOf({ openCut: 0.5 }, 50)) + cutQuota(15, openCutOf({ openCut: 0.5 }, 50)), 30, "HU 21 + HR 9 = 30");
}

console.log("cold-ramp-selftest: OK");
