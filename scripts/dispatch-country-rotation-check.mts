// The countries take turns in the outreach queue (coordinator 11-30: 22 owner-approved Croatian rows
// waited since 11-26 with Croatia's window open and 0 of its 50 sent — the older Hungarian rows won
// every claim). Proves, without DB or network, on the claim's own ordering (rotateByCountry):
//   ① two countries queued, the OLDER rows all one country's → the other country gets a send on the
//      same day, on the very first firing;
//   ② over a day bounded by the shared domain ramp (100) the countries share it in proportion to
//      their own caps (HU 100, HR 50 → ~2:1), neither starves, neither exceeds its cap;
//   ③ within a country the given order (rank → queued_at) holds; a test lead stays first;
//   ④ runDispatchTick claims through rotateByCountry with the per-country fill (structural).
//
//   npx tsx scripts/dispatch-country-rotation-check.mts
import { readFileSync } from "node:fs";
import { rotateByCountry } from "../src/outreach/autoDispatch.js";

let failures = 0;
const check = (label: string, pass: boolean, detail?: unknown): void => {
  if (!pass) failures++;
  console.log(`  ${pass ? "✓" : "✗"} ${label}${pass || detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
};

interface Row {
  readonly id: string;
  readonly c: string | null;
  readonly test?: boolean;
}

// The claim's SQL order: every HU row older than every HR row (HU queued since 11-12, HR since 11-26).
const queue: Row[] = [
  ...Array.from({ length: 289 }, (_, i) => ({ id: `hu${i}`, c: "HU" })),
  ...Array.from({ length: 22 }, (_, i) => ({ id: `hr${i}`, c: "HR" })),
];
const caps: Record<string, number> = { HU: 100, HR: 50 };
const RAMP = 100;

console.log("① a régebbi sor az egyik országé — a másik is kap küldést ugyanazon a napon");
{
  const fill = new Map([["HU", 4 / 100], ["HR", 0]]);
  const first = rotateByCountry(queue, (r) => r.c, (r) => Boolean(r.test), fill)[0];
  check("az első claim a lemaradt ország (HR 0/50) sora, nem a régebbi HU sor", first?.c === "HR", first);
}

console.log("② egy nap a közös domain-kereten (100): arányos osztás, egyik sem éhezik");
{
  const sent: Record<string, number> = { HU: 0, HR: 0 };
  const left = [...queue];
  for (let tick = 0; tick < 400 && sent.HU! + sent.HR! < RAMP; tick++) {
    const fill = new Map<string, number>();
    for (const c of Object.keys(caps)) if (sent[c]! < caps[c]!) fill.set(c, sent[c]! / caps[c]!);
    const pick = rotateByCountry(left, (r) => r.c, () => false, fill).find((r) => r.c && fill.has(r.c));
    if (!pick) break;
    left.splice(left.indexOf(pick), 1);
    sent[pick.c!]!++;
  }
  check("a HR a saját sorát (22) mind megkapja a napon", sent.HR === 22, sent);
  check("a HU a maradékot viszi, a keret (100) betelik", sent.HU === 78 && sent.HU! + sent.HR! === RAMP, sent);
  // With a longer HR queue the split follows the caps (2:1).
  const big: Row[] = [...Array.from({ length: 300 }, (_, i) => ({ id: `hu${i}`, c: "HU" })), ...Array.from({ length: 300 }, (_, i) => ({ id: `hr${i}`, c: "HR" }))];
  const s2: Record<string, number> = { HU: 0, HR: 0 };
  for (let tick = 0; tick < 400 && s2.HU! + s2.HR! < RAMP; tick++) {
    const fill = new Map<string, number>();
    for (const c of Object.keys(caps)) if (s2[c]! < caps[c]!) fill.set(c, s2[c]! / caps[c]!);
    const pick = rotateByCountry(big, (r) => r.c, () => false, fill).find((r) => r.c && fill.has(r.c));
    if (!pick) break;
    big.splice(big.indexOf(pick), 1);
    s2[pick.c!]!++;
  }
  check("hosszú HR-sorral a megosztás a keretek arányában (HU ~67, HR ~33)", Math.abs(s2.HU! - 67) <= 1 && Math.abs(s2.HR! - 33) <= 1, s2);
}

console.log("③ országon belül a sorrend marad, a teszt-lead elöl");
{
  const rows: Row[] = [{ id: "hu-a", c: "HU" }, { id: "hr-a", c: "HR" }, { id: "hu-b", c: "HU" }, { id: "hr-b", c: "HR" }, { id: "t", c: "HU", test: true }];
  const out = rotateByCountry(rows, (r) => r.c, (r) => Boolean(r.test), new Map([["HU", 0.5], ["HR", 0.1]])).map((r) => r.id);
  check("teszt → HR (rangsorban) → HU (rangsorban)", JSON.stringify(out) === JSON.stringify(["t", "hr-a", "hr-b", "hu-a", "hu-b"]), out);
}

console.log("④ bekötés");
{
  const src = readFileSync(new URL("../src/outreach/autoDispatch.ts", import.meta.url), "utf8");
  check("a tick a rotateByCountry-n át claimel, az országok kitöltöttségével (fill = sent / cap)",
    /for \(const cand of rotateByCountry\(rows, isoOf, \(r\) => isTestLeadName\(r\.lead_name\), fill\)\)/.test(src) && /fill\.set\(cfg\.iso2, sent \/ cap\)/.test(src));
}

if (failures) {
  console.error(`\n⛔ dispatch-country-rotation-check: ${failures} bukás — egy ország kiéheztetheti a másikat a kiküldési sorban.`);
  process.exit(1);
}
console.log("\n✅ dispatch-country-rotation-check: az országok felváltva kapnak sort, a lemaradt ország elöl, a keretek arányában.");
