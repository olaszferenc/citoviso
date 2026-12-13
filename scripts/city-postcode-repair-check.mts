// GUARD: the town field's trailing postcode comes off only when the rest is exactly one known settlement
// (Production coordinator 2026-12-13: „Bol 21420”, „Gyula 5700” — scraper/cityPostcodeRepair.ts).
// Run: npx tsx scripts/city-postcode-repair-check.mts
//
// What it asserts (no DB, no network: the pure rule + source reading):
//   1. the measured prod values (2026-12-13, read only) of HR and HU are repaired to the bare town;
//   2. the rest is not exactly one settlement → untouched („Makád Gyála sor 2069”, „Promenádna 2480”);
//   3. a 0-led number (a parcel number, „Hercegszántó 0406”), a wrong length for the country (HU 5 digits,
//      HR 4 digits), a house number, a postcode in front, no country / no gazetteer → untouched;
//   4. the chain's upkeep (outreach-dispatch.mts maintain) runs the step.
import { readFileSync } from "node:fs";
import { townWithoutTrailingPostcode } from "../src/scraper/cityPostcodeRepair.js";

let fail = 0;
function check(name: string, ok: boolean): void {
  console.log(`${ok ? "✓" : "✗"} ${name}`);
  if (!ok) fail++;
}
const eq = (city: string, cc: string | null, want: string | null): void =>
  check(`${cc ?? "-"} ${JSON.stringify(city)} → ${JSON.stringify(want)}`, townWithoutTrailingPostcode(city, cc) === want);

// 1. measured prod values
eq("Bol 21420", "HR", "Bol");
eq("Biograd na Moru 23000", "HR", "Biograd na Moru");
eq("Rovinj 52210", "HR", "Rovinj");
eq("Split 21000", "HR", "Split");
eq("Gyula 5700", "HU", "Gyula");
eq("Orosháza 5900", "HU", "Orosháza");
eq("Monor 2200", "HU", "Monor");
eq("Pula, 52100", "HR", "Pula");
eq("Split 21000 ", "hr", "Split");

// 2. the rest is not exactly one settlement
eq("Makád Gyála sor 2069", "HU", null);
eq("Promenádna 2480", "HU", null);
eq("Promenádna 2480", "SK", null);

// 3. other shapes
eq("Hercegszántó 0406", "HU", null);
eq("Gyula 57000", "HU", null);
eq("Bol 2142", "HR", null);
eq("Egerszólát 47", "HU", null);
eq("22220 Bilice", "HR", null);
eq("Gyula", "HU", null);
eq("Gyula 5700", null, null);
eq("Gyula 5700", "XX", null);

// 4. wired into the chain's upkeep
const src = readFileSync(new URL("./outreach-dispatch.mts", import.meta.url), "utf8");
const maintain = src.slice(src.indexOf('case "maintain"'));
check("outreach-dispatch.mts maintain runs repairCityPostcodes", /repairCityPostcodes\(\)/.test(maintain.slice(0, 4000)));

if (fail) {
  console.error(`city-postcode-repair-check: ${fail} hiba`);
  process.exit(1);
}
console.log("city-postcode-repair-check: OK");
