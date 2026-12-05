// gate-runner: land-blocking
// Weekend send trial (owner 2026-12-05, ADR-0571): with Saturday and Sunday switched on in a country row,
// the first cold letter's window opens on the weekend (same hours, holidays still closed), while the
// non-opener letter / trial messages (leadClock.mockWindowBlocksIn) and the behaviour message stay on weekdays.
//   npx tsx scripts/weekend-trial-check.mts

import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import type { CountryConfig } from "../src/country.js";
import { outreachWindowBlocksIn } from "../src/outreach/countryOutreach.js";
import { behaviorWindowBlocksIn, mockWindowBlocksIn, weekdaysOnlyOf } from "../src/outreach/leadClock.js";
import { foldWeekendTrial, sendDayKind } from "../src/outreach/weekendTrial.js";

const base = {
  iso2: "HR", name: "Horvátország", timeZone: "Europe/Zagreb", publicHolidays: ["12-25", "12-26"],
  sendWindowFrom: 8, sendWindowTo: 17,
  dispatch: { weekdays: 127, skipHolidays: true },
} as unknown as CountryConfig;
const hu = { ...base, iso2: "HU", name: "Magyarország", timeZone: "Europe/Budapest", publicHolidays: [] } as unknown as CountryConfig;

const sat10 = new Date("2026-12-12T09:00:00Z"); // Saturday 10:00 Zagreb/Budapest
const sat18 = new Date("2026-12-12T17:30:00Z"); // Saturday 18:30
const mon10 = new Date("2026-12-14T09:00:00Z");
const xmasSat = new Date("2026-12-26T09:00:00Z"); // Saturday, HR holiday

for (const cfg of [base, hu]) {
  assert.equal(outreachWindowBlocksIn(sat10, cfg), null, `${cfg.iso2}: cold letter opens Saturday 10:00`);
  assert.ok(outreachWindowBlocksIn(sat18, cfg), `${cfg.iso2}: same hours on the weekend`);
  assert.equal(outreachWindowBlocksIn(mon10, cfg), null, `${cfg.iso2}: weekday unchanged`);
  assert.ok(mockWindowBlocksIn(sat10, cfg), `${cfg.iso2}: non-opener / trial messages stay off on Saturday`);
  assert.equal(mockWindowBlocksIn(mon10, cfg), null, `${cfg.iso2}: non-opener open on Monday`);
  assert.ok(behaviorWindowBlocksIn(sat10, cfg), `${cfg.iso2}: behaviour message stays off on Saturday`);
}
assert.ok(outreachWindowBlocksIn(xmasSat, base), "a holiday on a weekend day stays closed");
const off = { ...base, dispatch: { weekdays: 31, skipHolidays: true } } as unknown as CountryConfig;
assert.ok(outreachWindowBlocksIn(sat10, off), "without the weekend bits nothing changes");
assert.equal(weekdaysOnlyOf(off), off, "a Mon–Fri row is passed through untouched");
assert.equal(weekdaysOnlyOf(base).dispatch.weekdays, 31);

assert.equal(sendDayKind(new Date("2026-12-13T23:30:00Z"), "Europe/Budapest"), "hétköznap", "Sunday 23:30 UTC = Monday 00:30 local");
assert.equal(sendDayKind(new Date("2026-12-11T23:30:00Z"), "Europe/Budapest"), "hétvége", "Friday 23:30 UTC = Saturday 00:30 local");
assert.equal(sendDayKind(new Date("2026-12-14T09:00:00Z"), "Europe/Zagreb"), "hétköznap");
const f = foldWeekendTrial([
  { country: "HU", kind: "hétvége", mature: true, mail: true, link: false, reply: true, trial: false },
  { country: "HU", kind: "hétvége", mature: false, mail: true, link: true, reply: true, trial: true },
  { country: "HR", kind: "hétköznap", mature: true, mail: false, link: true, reply: false, trial: true },
]);
assert.deepEqual(f.byCountry.HU!["hétvége"], { sent: 2, mature: 1, mail: 1, link: 0, reply: 1, trial: 0 }, "an immature letter counts as sent only");
assert.equal(f.byCountry.ALL!["hétköznap"].trial, 1);

const mig = readFileSync(new URL("../migrations/0182_weekend_cold_trial.sql", import.meta.url), "utf8");
assert.match(mig, /SET send_weekdays = 127 WHERE iso2 IN \('HU', 'HR'\) AND send_weekdays = 31/, "the migration only widens an untouched Mon–Fri row");

// the non-opener letter: per country, the day's cap spread over the window's hourly ticks (owner 12-05 „országonként 50”)
const { nonOpenerTickShare } = await import("../src/outreach/nonOpenerFollowup.js");
const at = (h: number) => new Date(Date.UTC(2026, 11, 14, h - 1)); // Monday, local hour h (UTC+1)
let left = 50;
const per: number[] = [];
for (let h = 8; h < 17; h++) { const s = nonOpenerTickShare(left, at(h), base); per.push(s); left -= s; }
assert.equal(left, 0, `50 a day reach 0 by the window's end (${per.join(",")})`);
assert.ok(Math.max(...per) <= 6, `evenly spread, not in one tick (${per.join(",")})`);
assert.equal(nonOpenerTickShare(50, at(7), base), 0, "before the window: nothing");
assert.equal(nonOpenerTickShare(50, at(17), base), 0, "after the window: nothing");
assert.equal(nonOpenerTickShare(4, at(16), base), 4, "the last tick takes what is left");
const nm = readFileSync(new URL("../migrations/0183_nonopener_50_per_country.sql", import.meta.url), "utf8");
assert.match(nm, /SET nonopener_on = true, nonopener_daily_cap = 50\s+WHERE launched_at IS NOT NULL AND paused_at IS NULL/, "only the active dispatch countries");

console.log("weekend-trial-check: OK");
