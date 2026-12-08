// ANOTHER BUSINESS'S SIGN NEVER OPENS A PAGE (quality coordinator 12-07). Proves, without DB, network or model:
//   ① the judgement (media/foreignSign.foreignSignWhy) on the readings measured 12-07: the „CENTRAL ÉTTEREM” facade (read
//      „SHANLAL ETTEREM”) is foreign on the „Central …” apartment; a travel agency's watermark too; the lead's own café sign
//      („Cukrászda és Kávézó” on Füredi Kávézó és Apartman), its own lodging name, a welcome mat, a small plaque are not;
//      a lodging sign on a library picture (no lead name) is foreign;
//   ② the stored plan's opening (mockRefresh.signOpeningOf): the town picture, else the first own photo unless below the bar;
//   ③ the wiring: the curation refuses the opening to such a photo, the generator and the refresh pass the lead's name, the
//      render gate's pre-cache check reads the cached text only, the sweep marks the waiting and the sent plans (Mehet
//      carried), the library build marks its landscapes, the dispatcher runs the sweep, the model fetch is sha-pinned.
//
//   npx tsx scripts/foreign-sign-check.mts
// gate-runner: land-blocking
import { readFileSync } from "node:fs";
import { foreignSignWhy } from "../src/media/foreignSign.js";
import { signOpeningOf } from "../src/generator/mockRefresh.js";

let failures = 0;
const check = (label: string, pass: boolean): void => {
  if (!pass) failures++;
  console.log(`  ${pass ? "✓" : "✗"} ${label}`);
};
const L = (text: string, score = 0.9, h = 0.05) => ({ text, score, h, area: 0.01 });

console.log("① az ítélet");
check("„CENTRAL ÉTTEREM” homlokzat a „Central …” apartmanon → idegen", foreignSignWhy([L("SHANLAL ETTEREM", 0.447, 0.13), L("CENTRAL CENTRAY", 0.81, 0.099)], "Central - Balcony - Comfort & Calm Hidea") !== null);
check("utazási iroda vízjele → idegen", foreignSignWhy([L("AGENCUA", 0.981, 0.03)], "Villa Nera") !== null);
check("a lead saját kávézója („Cukrászda és Kávézó”) → nem", foreignSignWhy([L("Cukraszda", 0.995), L("es Kavezo", 0.976)], "Füredi Kávézó és Apartman") === null);
check("a saját szállásneve a homlokzaton („ENIKI PANZII”) → nem", foreignSignWhy([L("ENIKI PANZII", 0.885)], "Enikő Panzió") === null);
check("saját név + szállásszó („GOLDE VENDEGHAZ”) → nem", foreignSignWhy([L("GOLDEN VENDEGHAZ", 0.95)], "Golden vendégház") === null);
check("más szállás neve („HOTEL PLATAN”) egy villán → idegen", foreignSignWhy([L("HOTEL PLATAN", 0.95)], "Bella Villa") !== null);
check("csak szállásszó, név nélkül („panzio”) → nem", foreignSignWhy([L("panzio", 0.951)], "Péter Pál panzió") === null);
check("WELCOME → nem", foreignSignWhy([L("WELCOME", 0.997)], "Kisház Apartman") === null);
check("kis tábla (alacsony felirat) → nem", foreignSignWhy([L("RESTAURANT", 0.99, 0.008)], "Villa X") === null);
check("rövid szó csak biztos olvasással (BAR 0,6) → nem", foreignSignWhy([L("BAR", 0.6)], "Villa X") === null && foreignSignWhy([L("BAR", 0.95)], "Villa X") !== null);
check("a lead nevében lévő üzletszó („Konoba & Rooms”) → nem", foreignSignWhy([L("KONOBA MARIJA", 0.95)], "Konoba & Rooms Marija") === null);
check("portál-felirat leíró szavakkal („4 bedroom villa”) a saját villán → nem", foreignSignWhy([L("4 bedroom villa", 0.95)], "Holiday House Aurora Borealis") === null);
check("szálloda saját éttermének felirata („ETTEREM”) → nem", foreignSignWhy([L("ETTEREM", 0.95)], "István Király Szálloda") === null);
check("ugyanez egy apartmanon → idegen", foreignSignWhy([L("ETTEREM", 0.95)], "Kisház Apartman") !== null);
check("a név maga üzlet (Borbár) → a „WINE SHOP&BAR” felirat saját", foreignSignWhy([L("WINE SHOP&BAR", 0.95)], "Myrtus Borbár és Vendégház") === null);
check("…de más szállás neve ott is idegen", foreignSignWhy([L("HOTEL PLATAN", 0.95)], "Myrtus Borbár és Vendégház") !== null);
check("tárkép (nincs lead-név): szállás-felirat → idegen", foreignSignWhy([L("HOTEL CENTRAL", 0.95)], null) !== null);
check("tárkép felirat nélkül → nem", foreignSignWhy([], null) === null);

console.log("② a tárolt terv nyitóképe");
check("településkép nyit → az (nem saját)", JSON.stringify(signOpeningOf({ townPhoto: { url: "t" }, photos: [{ url: "a" }] })) === JSON.stringify({ url: "t", own: false }));
check("saját nyit → az első saját kép", JSON.stringify(signOpeningOf({ photos: [{ url: "a" }] })) === JSON.stringify({ url: "a", own: true }));
check("alap hős nyit (mérce alatt) → nincs (a tár jelöli magát)", signOpeningOf({ ownHeroBelowBar: true, photos: [{ url: "a" }] }) === null);

console.log("③ a bekötés");
const curate = readFileSync("src/generator/photoCurate.ts", "utf8");
check("a kurálás a nyitóképet a felirat-szabállyal is nézi", /return \(await signOf\(p\.url\)\) === null;/.test(curate) && /heroView0 \?\? /.test(curate));
check("a generátor és a frissítő átadja a lead nevét", /leadName: lead\.name \?\? null/.test(readFileSync("src/generator/generateEngine.ts", "utf8")) && /leadName: \(siteData as \{ name\?: string \}\)\.name \?\? null/.test(readFileSync("src/generator/mockRefresh.ts", "utf8")));
const gate = readFileSync("src/outreach/mockRenderGate.ts", "utf8");
check("a render-kapu a tárolt ítélet előtt, csak a gyorsítótárból", /await foreignSignHeroFinding\(a\.inputs\)/.test(gate) && /foreignSignOfUrl\(url, own \? \(sd\.name as string\) : null, undefined, true\)/.test(gate));
const refresh = readFileSync("src/generator/mockRefresh.ts", "utf8");
check("a söprés a várakozó és a kiküldött terveket jelöli (deadPhotos + foreignSignSwap)", /export async function markForeignSignPlans/.test(refresh) && /'foreignSignSwap', true/.test(refresh) && /case when \$\{r\.sent\} then jsonb_build_object\('sentRefresh'/.test(refresh));
check("a Mehet átmegy, a jóváhagyott feliratos nyitókép nem marad", /inputs\.foreignSignSwap === true \? "idegen üzlet/.test(refresh) && /foreignSignSwap: undefined/.test(refresh) && /inputs\.foreignSignSwap !== true \? keepHero : null/.test(refresh));
check("a tár építése jelöli a feliratos tájképet", /markForeignSigns\((?:entries|sub)/.test(readFileSync("scripts/stock-build.mts", "utf8")));
check("a diszpécser futtatja a söprést", /markForeignSignPlans\(/.test(readFileSync("scripts/outreach-dispatch.mts", "utf8")));
check("a modell-letöltés sha256-tal rögzített", (readFileSync("scripts/scene-text-model-fetch.mts", "utf8").match(/sha256: "[0-9a-f]{64}"/g) ?? []).length === 3);

if (failures) {
  console.error(`\n✗ foreign-sign-check: ${failures} hiba`);
  process.exit(1);
}
console.log("\n✓ foreign-sign-check: minden rendben");
