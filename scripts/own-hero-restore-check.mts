// AN EXCELLENT OWN PHOTO OPENS BEFORE THE LIBRARY (quality coordinator 12-07, QA bf48b136). Proves, without DB or network:
//   ① the decision (mockRefresh.ownOpeningRestores): the curated first photo passing every opening rule takes the opening
//      back from the town / library picture — not when it is below the bar, not when the gate's retry took it out before,
//      and on a few-photo town page only when it keeps the opening there (the generator's own few-photo rule);
//   ② the state key (mockRefresh.ownHeroRestoreKey): a plan is looked at again only when its opening changed;
//   ③ the wiring: townHero's few-photo rule is the one exported predicate, the sweep marks the waiting and the sent plans
//      (deadPhotos + ownHeroRestore, the retry record cleared, the sent stamp cleared), the refresh carries the owner's Mehet
//      and drops the base-hero mark on an approved plan too, the dispatcher runs the sweep.
//
//   npx tsx scripts/own-hero-restore-check.mts
// gate-runner: land-blocking
import { readFileSync } from "node:fs";
import { OWN_HERO_RESTORE_RULES, ownHeroRestoreKey, ownOpeningRestores } from "../src/generator/mockRefresh.js";
import { sizelessPhotoKey } from "../src/engine/samePicture.js";

let failures = 0;
const check = (label: string, pass: boolean): void => {
  if (!pass) failures++;
  console.log(`  ${pass ? "✓" : "✗"} ${label}`);
};

console.log("① a döntés");
const F = "https://lh3.googleusercontent.com/gps-cs-s/ABC=w1200";
const none = new Set<string>();
const base = { belowBar: false, first: F, excluded: none, town: true, count: 8, min: 5, keepsOpening: false };
check("átmenő saját kép, elég saját kép, településkép nyit → vissza a saját képnek", ownOpeningRestores(base));
check("alap hős nyit (nincs településkép) → vissza", ownOpeningRestores({ ...base, town: false, count: 2 }));
check("a mérce alatt → marad a tár", !ownOpeningRestores({ ...base, belowBar: true }));
check("nincs saját kép → marad", !ownOpeningRestores({ ...base, first: undefined }));
check("a kapu újrapróbája korábban kivette → marad", !ownOpeningRestores({ ...base, excluded: new Set([sizelessPhotoKey(F)]) }));
check("kevés saját kép a településlapon, és az első nem tartja a nyitóképet (kicsi / nézet) → marad", !ownOpeningRestores({ ...base, count: 2, keepsOpening: false }));
check("kevés saját kép, de az első megtartja → vissza", ownOpeningRestores({ ...base, count: 2, keepsOpening: true }));

console.log("② az állapot-kulcs");
check("verzió + a nyitó településkép", ownHeroRestoreKey("https://x/t.jpg") === `${OWN_HERO_RESTORE_RULES}|https://x/t.jpg`);
check("alap hősnél „base”", ownHeroRestoreKey(null) === `${OWN_HERO_RESTORE_RULES}|base`);
check("más településkép → más kulcs (újra megnézi)", ownHeroRestoreKey("a") !== ownHeroRestoreKey("b"));

console.log("③ a bekötés");
const town = readFileSync("src/generator/townHero.ts", "utf8");
check("a kevés-képes szabály egy exportált predikátum", /export async function ownHeroKeepsOpening\(/.test(town) && /await ownHeroKeepsOpening\(first\.url\)/.test(town));
const refresh = readFileSync("src/generator/mockRefresh.ts", "utf8");
check("a söprés a kurálással dönt", /const c = await curateMockPhotos\(photos, \{ pinnedUrl: pin\?\.url \?\? null, leadId: r\.lead_id(, leadName: r\.name)? \}\)/.test(refresh));
check("a söprés a várakozó és a kiküldött terveket nézi", /markOwnHeroRestorePlans/.test(refresh) && /ss\.aid is not null as sent/.test(refresh));
check("jelölés: deadPhotos + ownHeroRestore, az újrapróba törölve", /- 'gateRetry'\)/.test(refresh) && /'ownHeroRestore', true/.test(refresh));
check("kiküldöttnél a frissítő bélyege törölve", /case when \$\{r\.sent\} then jsonb_build_object\('sentRefresh'/.test(refresh));
check("a Mehet átmegy (ownHeroRestore a swapWhy-ban)", /inputs\.ownHeroRestore === true \? "a nyitókép vissza/.test(refresh) && /ownHeroRestore: undefined/.test(refresh));
check("jóváhagyott terven is lekerül az alap-hős jel", /sdb\.ownHeroBelowBar && \(!keepLive \|\| inputs\.ownHeroRestore === true\)/.test(refresh));
const disp = readFileSync("scripts/outreach-dispatch.mts", "utf8");
check("a diszpécser futtatja a söprést", /markOwnHeroRestorePlans\(/.test(disp));

if (failures) {
  console.error(`\n✗ own-hero-restore-check: ${failures} hiba`);
  process.exit(1);
}
console.log("\n✓ own-hero-restore-check: minden rendben");
