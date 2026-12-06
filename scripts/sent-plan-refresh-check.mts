// gate-runner: land-blocking — kiküldött tervek frissítése: semmi nem megy ki, a link marad, a hős-tartalék él (ADR-0570, tulaj 2026-12-05)
// gate-scope: no-docs — kód-kapu: a kód-zárlata nem olvas MEMORY.md-t és _planning/-t (gate-scope-check méri)
//
// The sent plans are refreshed by today's chain on the same link (src/generator/sentPlanRefresh.ts). Hermetic: the pure
// rule is run, the wiring is read from the files. No DB, no browser.
//   ① the step never writes a dispatch row, a prospect or a letter (nothing is sent, the link stays);
//   ② the hero test: a finding on the opening picture (its URL, a library landscape, the wording, the contrast) is the hero's;
//   ③ the ladder's hero fallback is wired (refreshMock heroFallback "base" → the base hero), the sent mode skips the owner's
//      old Mehet, a retired template is rebuilt on an allowed one, the backup is written once.
import { readFileSync } from "node:fs";
import { heroFindingOf } from "../src/generator/sentPlanRefresh.js";
import type { RenderFinding } from "../src/outreach/mockRenderGate.js";

let failed = 0;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "✅" : "❌"} ${what}`);
  if (!ok) failed++;
};
const f = (x: Partial<RenderFinding> & { detail: string }): RenderFinding => ({ code: "subject", ...x }) as RenderFinding;

const src = readFileSync(new URL("../src/generator/sentPlanRefresh.ts", import.meta.url), "utf8");
const code = src.replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
// ①
check(!/outreach_dispatch/.test(code), "① a frissítés nem ír kiküldési sort");
check(!/updateTable\("prospect"\)|insertInto\("prospect|sendOutreach|enqueueDispatch/.test(code), "① a frissítés nem ír prospectet és nem küld levelet");
// ②
const hero = "https://upload.wikimedia.org/wikipedia/commons/thumb/7/71/Afrika_M%C3%BAzeum.jpg/1920px-Afrika_M%C3%BAzeum.jpg";
check(heroFindingOf({ findings: [f({ detail: "feliratos település-nyitókép (AFRIKA): Afrika_Múzeum.jpg", url: hero })] }, hero), "② a nyitókép URL-jét nevező lelet a hősé");
check(heroFindingOf({ findings: [f({ detail: "az alap hős szürke", url: "/assets/stock/landscape-balaton/landscape-balaton-0a1b2c3d.jpg" })] }, null), "② a könyvtári tájkép lelete a hősé");
check(heroFindingOf({ findings: [f({ code: "contrast", detail: "a nyitókép címe halvány" })] }, null), "② a cím kontrasztja a hősé");
check(!heroFindingOf({ findings: [f({ detail: "nem szállás-kép (toilet): wc.jpg", url: "https://example.com/wc.jpg" })] }, hero), "② a galéria egy képe nem a hősé");
// ③
const refresh = readFileSync(new URL("../src/generator/mockRefresh.ts", import.meta.url), "utf8");
check(/opts\.heroFallback === "base"/.test(refresh) && /ownHeroBelowBar: true/.test(refresh), "③ a hős-tartalék a refreshMock-ban: a városkép ki, a könyvtári alap-hős nyit");
check(/!opts\.sentPlan && \(await ownerKeepsLive/.test(refresh) && /const approved = !opts\.sentPlan/.test(refresh), "③ kiküldött tervnél a régi jóváhagyás nem tartja meg a régi nyitóképet");
check(/heroFallback: "base"/.test(code) && /OWNER_ALLOWED_TEMPLATES\.has\(template\)/.test(code), "③ a létra hívja a hős-tartalékot és a kivezetett sablon újraépítését");
check(/if \(!existsSync\(b\.inputs\)\)/.test(code), "③ a mentés csak az első érintéskor készül (a régi változat nem íródik felül)");
// ④ the refreshed plan's new words get a verdict by themselves (coordinator 12-06, Gilice): the rebuild carries the old
//    review only on byte-equal words, the waiting pairs are listed for the chain's reviewer, the record writes the review only
const review = readFileSync(new URL("./sent-plan-review.mts", import.meta.url), "utf8");
check(/reviewStateOf\(old\) === "pass" && oldHash && oldHash === copyHashOf\(fresh\.inputs\)/.test(code), "④ az újraépítés a régi Vera-PASS-t csak bájtra azonos szövegre viszi át");
check(/export async function sentPlansAwaitingReview/.test(code) && /reviewStateOf\(p\.inputs\) === "pending"/.test(code), "④ a frissített, ítéletre váró terv-párok listája");
check(/--list/.test(review) && /recordSentPlanReview/.test(review) && !/outreach_dispatch|enqueueDispatch|sendOutreach|refreshMock/.test(review), "④ az átnéző rögzítője csak ítéletet ír (nincs sor, levél, újrarenderelés)");

if (failed) {
  console.error(`❌ ${failed} ellenőrzés bukott`);
  process.exit(1);
}
console.log("✅ sent-plan-refresh-check: minden rendben");
