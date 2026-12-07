// A ROW THE SEND GATE HELD COMES BACK (quality coordinator 12-07: 5 rows with the owner's Mehet held for good as „e-mail nem
// ment: a renderelt mock elbukott a minőségkapun: kiadó egység …”). Proves, without DB:
//   ① the note the send gate writes (autoDispatch „e-mail nem ment: ” + mockRenderGate.renderGateReason) starts with
//      chainSupply.SEND_GATE_FAIL_PREFIX;
//   ② the retry queue takes such rows, counts their stale fail, puts them first, and a row the ladder has no step for
//      leaves the mail note for a machine-gate hold with its reason;
//   ③ the page-text step re-renders an approved plan with the Mehet carried on a unit-rule fail (unitsSwap, sendBlockingFix).
//
//   npx tsx scripts/send-gate-retry-check.mts
// gate-runner: land-blocking
import { readFileSync } from "node:fs";
import { SEND_GATE_FAIL_PREFIX } from "../src/generator/chainSupply.js";
import { renderGateReason } from "../src/outreach/mockRenderGate.js";

let failures = 0;
const check = (label: string, pass: boolean): void => {
  if (!pass) failures++;
  console.log(`  ${pass ? "✓" : "✗"} ${label}`);
};

console.log("① a küldés-kapu jegyzete");
const note = `e-mail nem ment: ${renderGateReason({ verdict: "fail", findings: [{ code: "text", detail: "kiadó egység: „csak egyben kiadó” sáv" }] } as never)}`;
check("a jegyzet a SEND_GATE_FAIL_PREFIX-szel kezdődik", note.startsWith(SEND_GATE_FAIL_PREFIX));
check("az autoDispatch így írja („e-mail nem ment: ” + ok)", /`e-mail nem ment: \$\{mail\.outcome\.reason\}`/.test(readFileSync("src/outreach/autoDispatch.ts", "utf8")));

console.log("② az újrapróba-sor");
const cs = readFileSync("src/generator/chainSupply.ts", "utf8");
check("a sor bekerül a lekérdezésbe", /d\.note like \$\{`\$\{SEND_GATE_FAIL_PREFIX\}%`\}/.test(cs));
check("a régi verziójú bukás is számít", /failedNow\(r\.inputs, exhausted \|\| sendFail\)/.test(cs));
check("elsőként kerül sorra", /Number\(b\.sendFail\) - Number\(a\.sendFail\)/.test(cs));
check("lépés nélkül gépi-kapu tartás lesz belőle, nem marad „e-mail nem ment”", /if \(w\.sendFail && \(what === "tulaj jóváhagyta — nem tervezzük újra"/.test(cs) && /note: `\$\{GATE_HOLD_PREFIX\} \$\{why\}`/.test(cs));

console.log("③ a szöveg-lépés viszi a Mehet-et");
check("kiadó-egység bukásnál unitsSwap + sendBlockingFix", /inputs\.unitsSwap = true/.test(cs) && /sendBlockingFix: true/.test(cs));
check("a frissítő átviszi a Mehet-et unitsSwap-nél", /inputs\.unitsSwap === true \? "kiadó egységek javítása/.test(readFileSync("src/generator/mockRefresh.ts", "utf8")));

if (failures) {
  console.error(`\n✗ send-gate-retry-check: ${failures} hiba`);
  process.exit(1);
}
console.log("\n✓ send-gate-retry-check: minden rendben");
