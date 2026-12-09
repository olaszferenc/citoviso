// GUARD: the send gate's sure holds run at the chain's entry (Production coordinator 2026-12-09: „ne gyártsunk és ne
// ellenőrizzünk küldhetetlen leadnek tervet”) — src/pipeline/sendHolds.ts. Run: npx tsx scripts/chain-send-holds-check.mts
//
// What it asserts:
//   1. the `certain` twin rule holds a lead only when another member is already going or ruled on: a twin pair with
//      neither keeps BOTH (each gets its plans — which one the page offers depends on which plans pass), a pair whose
//      other half is going holds this one, the going member itself is not held, an agency's address (≥ 7) holds all;
//   2. a certain hold is always one the page (asked = any set) and the send (whole group) hold too — never a new rule;
//   3. the wiring: sendHolds uses the page's / send's own functions (emailHoldsFor, phoneHoldsFor, lodgingTwinHoldsFor
//      with `certain`, lodgingMatchHold) and NOT the contact evidence (owner 12-07: „Szarok a kontakt igazolásra”);
//      the render gate's rows, the exhausted re-judge and the refresh leave the held leads out (generator/mockRefresh.ts).
import { readFileSync } from "node:fs";
import { decideSharedEmailHolds, pickTwinKeeper, type TwinState } from "../src/outreach/sharedContactGate.js";

const ROOT = new URL("../", import.meta.url).pathname;
const fails: string[] = [];
const st = (going: boolean, order: string, extra: Partial<TwinState> = {}): TwinState => ({ going, order, ...extra });

// 1. the certain twin rule
{
  const asked = new Map([["pair-a", "p@x.hu"], ["pair-b", "p@x.hu"], ["late", "s@x.hu"], ["sent", "s@x.hu"], ["agency-1", "info@agency.hr"]]);
  const byKey = new Map<string, Map<string, TwinState>>([
    ["p@x.hu", new Map([["pair-a", st(false, "2026-12-01|pair-a")], ["pair-b", st(false, "2026-12-02|pair-b")]])],
    ["s@x.hu", new Map([["late", st(false, "2026-12-01|late")], ["sent", st(true, "2026-12-05|sent")]])],
    ["info@agency.hr", new Map(Array.from({ length: 8 }, (_, i) => [`agency-${i + 1}`, st(false, `a${i}`)] as [string, TwinState]))],
  ]);
  const sure = decideSharedEmailHolds(asked, byKey, { certain: true });
  if (sure.has("pair-a") || sure.has("pair-b")) fails.push("biztos tartás: két még nem ment iker közül valamelyik gépidő nélkül maradt");
  if (!sure.has("late")) fails.push("biztos tartás: a már kiment iker mellett a másik is tervet kapna");
  if (sure.has("sent")) fails.push("biztos tartás: a már menő tag maga is tartva");
  if (!sure.has("agency-1")) fails.push("biztos tartás: az ügynökség-cím (8 lead) nem tartva");
  // 2. a sure hold is a page hold and a send hold too
  const page = decideSharedEmailHolds(asked, byKey);
  for (const id of sure.keys()) if (!page.has(id)) fails.push(`biztos tartás a lapon kívül: ${id}`);
  for (const [id, k] of asked) {
    const members = byKey.get(k)!;
    if (sure.has(id) && members.size < 7 && pickTwinKeeper(members) === id) fails.push(`biztos tartás, de a küldés-kapu engedné: ${id}`);
  }
  // the member the owner ruled on (Mehet / Nem / Hibás) keeps the place over the whole group
  const ruled = new Map([["twin", st(false, "2026-12-01|twin")], ["ruled", st(false, "2026-12-03|ruled", { ruled: true })]]);
  if (pickTwinKeeper(ruled, ["twin"]) !== "ruled") fails.push("biztos tartás: a tulaj által már megítélt iker helyére a másik kerülne");
}

// 3. the wiring
const holds = readFileSync(`${ROOT}src/pipeline/sendHolds.ts`, "utf8");
const code = holds.replace(/^\s*\/\/.*$/gm, "");
for (const fn of ["emailHoldsFor", "phoneHoldsFor", "lodgingTwinHoldsFor"]) {
  if (!new RegExp(`${fn}\\([\\s\\S]{0,400}?\\{ certain: true \\}`).test(code)) fails.push(`sendHolds: a(z) ${fn} nem a biztos (certain) móddal fut`);
}
if (!/lodgingMatchHold\(/.test(code)) fails.push("sendHolds: a szállás-egyezés (lodgingMatchHold) hiányzik");
if (/contactEvidence|contradictionHold|hasContactEvidence|staleEvidenceWhy|contactSendHold/.test(code)) {
  fails.push("sendHolds: a kontakt-igazolás került a lánc elejére (tulaj 12-07: „Szarok a kontakt igazolásra”)");
}
const refresh = readFileSync(`${ROOT}src/generator/mockRefresh.ts`, "utf8");
const n = (refresh.match(/await withoutSendHolds\(/g) ?? []).length;
if (n < 3) fails.push(`mockRefresh: a render-kapu sora / a kimerült újramérés / a frissítés nem hagyja ki a tartott leadet (${n}/3 bekötés)`);
const doc = readFileSync(`${ROOT}src/pipeline/registry.ts`, "utf8");
if (!doc.includes("chain-holds.mts")) fails.push("registry.ts: a lánc leírása nem említi a küldés-tartás szűrőt (scripts/chain-holds.mts)");

if (fails.length) {
  console.error(`[chain-send-holds-check] PIROS (${fails.length}):\n  · ${fails.join("\n  · ")}`);
  process.exit(1);
}
console.log("[chain-send-holds-check] zöld: biztos iker-szabály, lap- és küldés-tartás részhalmaza, bekötés");
