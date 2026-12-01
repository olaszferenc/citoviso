// Self-test of the cold ramp's pure rules (src/outreach/coldRamp.ts): the climb, the ceiling, the
// brake's hold, the per-firing allowance and the health verdict. No DB, no network.
//
//   npx tsx scripts/cold-ramp-selftest.mts
import assert from "node:assert/strict";
import {
  countryQuotaSum,
  judgeColdHealth,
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
});

console.log("cold-ramp-selftest: OK");
