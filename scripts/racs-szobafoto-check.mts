// gate-runner: land-blocking — felületi szöveg/tényhűség: a mock „Amit kínálunk” rácsa és helyiség-kártyái (QA 12-06)
// gate-scope: no-docs — kód-kapu: a kód-zárlata nem olvas MEMORY.md-t és _planning/-t
//
// racs-szobafoto-check — two generator rules from the QA blind benchmark (12-06: 470 verdicts, 386 failed;
// coordinator citbc687ce9, brief sub-racs-szobafoto):
//   ① text.invented (271): the Parallax „Amit kínálunk” / „Što nudimo” grid topped itself up with the standard four
//     (wifi, kitchen, parking, terrace) WITHOUT a sample mark — the guest read it as the house's offer. Now: a fill
//     tile always wears MINTA/UZORAK (+ the section note), a fill the lodging's TYPE contradicts (a fully equipped
//     kitchen at a hotel / panzió / inn / restaurant / camp site) or the source denies never shows — in the grid
//     and in the facilities module alike (standardFill.ts).
//   ② rooms.photo (91): the space cards (Hálószoba, Nappali, Konyha, Fürdőszoba, Terasz) wore stock while the page
//     showed more own inside photos — the kitchen / bathroom card read only the vision `subject`, which the new mocks
//     do not carry. Now: the own photo of the card's kind first (verdict or local label); the bedroom / living /
//     kitchen card then a generic own inside shot or a neighbouring space's surplus; only then the marked stock. A
//     photo pinned to another space (a bed, a WC) never goes on the wrong card; the terrace stays an illustration.
// Deterministic: no AI, no DB, no browser. `--self-test`: the old behaviour must fail here (red control).
//
// Run: npx tsx scripts/racs-szobafoto-check.mts [--self-test]

import { standardFillFor, typeDeniedFill } from "../src/engine/standardFill.js";
import { spaceRooms } from "../src/engine/templateKit.js";
import { renderSite } from "../src/engine/render.js";
import { readFileSync } from "node:fs";
import { installPack } from "../src/i18n/packs.js";
import type { Photo, Recipe, SiteData } from "../src/engine/recipe.js";

const SELF_TEST = process.argv.includes("--self-test");
let failures = 0;
function check(name: string, cond: boolean, detail?: unknown): void {
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.error(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
  }
}

const base: SiteData = { name: "Teszt", tagline: "", intro: "", highlights: [], photos: [], contact: { phone: "06 70 000 0000" } };

console.log("① a standard töltelék szállástípus és forrás szerint");
for (const name of ["Merlot Borhotel és Látványpince", "Réti Panzió, Vendéglő", "Hotel Garni", "Hubertus Fogadó", "Diana Turistaszálló", "Rolling Home Camper Stellplatz", "Autokamp Jezevac", "Pansion Ana", "Konoba Mate"]) {
  check(`${name}: „Teljesen felszerelt konyha” nem töltelék`, !standardFillFor({ name }).includes("full_kitchen"));
}
check("kemping: klíma, TV, hűtő, kávéfőző sem", ["air_conditioning", "flat_tv", "fridge", "coffee_maker"].every((k) => typeDeniedFill({ name: "Balaton Kemping" }).has(k)));
check("szobákat kiadó (sampleUnitKind rooms): konyha nem töltelék", !standardFillFor({ name: "Rózsa Vendégház", sampleUnitKind: "rooms" }).includes("full_kitchen"));
check("apartman: a konyha töltelék maradhat", standardFillFor({ name: "Hunor Apartman" }).includes("full_kitchen"));
check("„Hotelünk közelében” típusú szó a NÉVBEN nincs → vendégház konyhát kaphat", standardFillFor({ name: "Vendégház a diófához" }).includes("full_kitchen"));
check("tagadott parkolás / wifi / terasz kiesik", ((f) => !f.includes("free_parking") && !f.includes("wifi") && !f.includes("terrace") && !f.includes("garden"))(standardFillFor({ name: "X Apartman", sampleAmenityDeny: ["parking", "wifi", "terrace"] })));

console.log("② Parallax rács: a töltelék-csempe MINTA-jeles, ellentmondó töltelék nincs");
const PIX = (c: string): string => "data:image/svg+xml;base64," + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="900" height="600" fill="${c}"/></svg>`).toString("base64");
const recipe: Recipe = { template: "parallax", skin: "editorial-warm", archetype: "stacked", sections: [] };
const visibleOf = (html: string): string => html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "");
const gridOf = (html: string): string => /<section class="t-sec" id="t-services"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
const tiles = (grid: string): string[] => [...grid.matchAll(/<div class="t-am[^"]*"[^>]*>([\s\S]*?)<\/div>/g)].map((m) => m[1]!);
const photos3 = [1, 2, 3].map((i) => ({ url: `${PIX("#8fa98c")}#${i}`, alt: `kép ${i}` }));

// a lodging with NO sourced facility: the whole grid is the fill
{
  const html = renderSite(recipe, { ...base, name: "Hunor Apartman", photos: photos3 }, { phase: "mock" });
  const grid = gridOf(visibleOf(html));
  const t = tiles(grid);
  check("a rács megvan (nem marad el, tulaj 11-27)", t.length >= 4, t.length);
  const unmarked = t.filter((x) => !/t-am__minta/.test(x));
  check(SELF_TEST ? "önteszt: jel nélküli töltelék-csempe" : "minden töltelék-csempe MINTA-jeles", SELF_TEST ? unmarked.length > 0 : unmarked.length === 0, unmarked.length);
  check("a szakasz alján a minta-mondat", /Minta — a tényleges szolgáltatásait Ön jelöli be\./.test(grid));
}
// a hotel: no kitchen fill, marked or not
{
  const html = renderSite(recipe, { ...base, name: "Merlot Borhotel és Látványpince", photos: photos3 }, { phase: "mock" });
  const grid = gridOf(visibleOf(html));
  check("szálloda: nincs „Teljesen felszerelt konyha” a rácsban", !/Teljesen felszerelt konyha/.test(grid));
  check("szálloda: a rács mégis tele (≥4)", tiles(grid).length >= 4, tiles(grid).length);
}
// a sourced highlight stays unmarked; only the fill is marked
{
  const html = renderSite(recipe, { ...base, name: "Márti Vendégház", photos: photos3, highlights: ["Jakuzzi a kertben"] }, { phase: "mock" });
  const t = tiles(gridOf(visibleOf(html)));
  const own = t.filter((x) => /Jakuzzi/.test(x));
  check("a forrásbeli tétel jel nélkül marad", own.length === 0 || own.every((x) => !/t-am__minta/.test(x)), own);
}
// Croatian page: UZORAK
{
  // the committed Bábel seed (src/i18n/babel/packs/hr.json) — no DB
  installPack("hr", JSON.parse(readFileSync(new URL("../src/i18n/babel/packs/hr.json", import.meta.url), "utf8")) as Record<string, string>);
  const html = renderSite(recipe, { ...base, name: "Apartmani Cindric", lang: "hr", photos: photos3 }, { phase: "mock" });
  const grid = gridOf(visibleOf(html));
  check("horvát lap: UZORAK a töltelék-csempén", /UZORAK/.test(grid), grid.slice(0, 300));
}

console.log("③ helyiség-kártyák: előbb a saját belső fotó, csak utána stock");
const own = (i: number, extra: Partial<Photo>): Photo => ({ url: `https://example.test/own-${i}.jpg`, alt: `saját ${i}`, ...extra });
const isOwn = (u: string | undefined): boolean => /example\.test/.test(u ?? "");
const cardOf = (rooms: ReturnType<typeof spaceRooms>, kind: string): string | undefined => rooms.find((r) => r.spaceKind === kind)?.photo?.url;
const lodging = (name: string, photos: Photo[]): SiteData => ({ ...base, name, stock: { gallery: [], cards: true }, photos });
// the 12-06 shape: no vision subject, only local labels (Márti / Dóra / Orgona)
{
  const r = spaceRooms(lodging("Márti Vendégház", [
    own(0, { kindLabel: "the outside of a house" }),
    own(1, { kindLabel: "a bedroom with a bed", bedroom: true }),
    own(2, { kindLabel: "a living room", lounge: true }),
    own(3, { kindLabel: "a small kitchenette" }),
    own(4, { kindLabel: "a bathroom with a shower" }),
    own(5, { kindLabel: "a balcony with a table and chairs", okContact: true, okOpening: true, okBand: true }),
  ]));
  check("Hálószoba = saját hálófotó", cardOf(r, "bedroom") === own(1, {}).url, cardOf(r, "bedroom"));
  check("Nappali = saját nappali", cardOf(r, "living") === own(2, {}).url, cardOf(r, "living"));
  check(SELF_TEST ? "önteszt: Konyha stock" : "Konyha = saját konyhafotó (helyi címke, subject nélkül)", SELF_TEST ? cardOf(r, "kitchen") !== own(3, {}).url : cardOf(r, "kitchen") === own(3, {}).url, cardOf(r, "kitchen"));
  check("Fürdőszoba = saját fürdőfotó (helyi címke)", cardOf(r, "bathroom") === own(4, {}).url, cardOf(r, "bathroom"));
  check("Terasz = jelölt illusztráció (a helyi „erkély” címke beltéri képre is ráillik — vak futás 12-06, Ardó)", !isOwn(cardOf(r, "terrace")), cardOf(r, "terrace"));
  check("a nyitókép soha nem kártyakép", !r.some((x) => x.photo?.url === own(0, {}).url));
}
// generic inside shots fill the bedroom / living / kitchen cards; a WC or a generic room never on the bathroom card
{
  const r = spaceRooms(lodging("Vándor Székely Vendégház", [
    own(0, { kindLabel: "the outside of a house" }),
    own(1, { kindLabel: "a hotel room interior", bedroom: true }),
    own(2, { kindLabel: "a hotel room interior" }),
    own(3, { kindLabel: "a hotel room interior" }),
    own(4, { kindLabel: "a toilet" }),
  ]));
  check("Hálószoba = a hálónak ítélt fotó", cardOf(r, "bedroom") === own(1, {}).url);
  check(SELF_TEST ? "önteszt: Nappali stock" : "Nappali és Konyha = a két általános saját belső (a stock előtt)", SELF_TEST ? !isOwn(cardOf(r, "living")) : [cardOf(r, "living"), cardOf(r, "kitchen")].sort().join() === [own(2, {}).url, own(3, {}).url].sort().join(), [cardOf(r, "living"), cardOf(r, "kitchen")]);
  check("WC-fotó semmilyen kártyára nem kerül", !r.some((x) => x.photo?.url === own(4, {}).url));
  check("Fürdőszoba fürdő-fotó nélkül: jelölt illusztráció, nem szoba", !isOwn(cardOf(r, "bathroom")), cardOf(r, "bathroom"));
}
// a bed never stands on another card
{
  const r = spaceRooms(lodging("Csak háló", [
    own(0, { kindLabel: "the outside of a house" }),
    own(1, { kindLabel: "a bedroom with a bed", bedroom: true }),
    own(2, { kindLabel: "a bedroom with a bed", bedroom: true }),
  ]));
  check("második hálófotó egyik más kártyára sem kerül", !r.some((x) => x.spaceKind !== "bedroom" && x.photo?.url === own(2, {}).url));
}
// an open-plan flat: the living room's surplus photo serves the kitchen card
{
  const r = spaceRooms(lodging("Egyterű", [
    own(0, { kindLabel: "the outside of a house" }),
    own(1, { kindLabel: "a bedroom with a bed", bedroom: true }),
    own(2, { kindLabel: "a living room" }),
    own(3, { kindLabel: "a living room" }),
  ]));
  check("Konyha = a nappali fölös fotója", cardOf(r, "kitchen") === own(3, {}).url, cardOf(r, "kitchen"));
}

if (SELF_TEST) {
  // The red control: the self-test flips three assertions to the OLD behaviour — with the new code both must fail.
  if (failures === 3) {
    console.log("\n✅ önteszt: a régi viselkedést várva pontosan 3 bukás — az őr él");
    process.exit(0);
  }
  console.error(`\n❌ önteszt: 3 bukás kellett volna, ${failures} lett`);
  process.exit(1);
}
if (failures) {
  console.error(`\n❌ racs-szobafoto-check: ${failures} bukás`);
  process.exit(1);
}
console.log("\n✅ racs-szobafoto-check: zöld");
