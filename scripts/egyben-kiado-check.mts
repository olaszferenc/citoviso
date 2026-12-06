// egyben-kiado-check — „csak egyben kiadó” only on ONE letting unit; no booking button on a card that is no unit.
//
// Why this exists (QA blind benchmark 12-06, rooms.bookable: 55 wrong verdicts in the morning, 13 of 115 in the evening):
//   · Croatian „Apartmani Franić / Pečarević / Ćosić”, „Studio Apartments Bella”, „Apartments Kuljiš” pages stood
//     „Cijeli smještaj — samo u cijelosti”, though the name is plural and the source says „naši apartmani”, „u apartmanima”.
//     The unit-kind reader knew Hungarian words only; a lodging with no kind stated is shown as one place let only as one.
//   · Pásti Pincék: the source writes „2 lakás”. PK Szálló, Badacsony Camping: a hostel, a camping is never let as one.
//   · The parallax „Kiemelt” rows (Saját parkoló, Napozóterasz …) carried a „Foglalás” button each.
// The rule (one, general): the whole-only band stands only on a lodging that is ONE unit — not when (a) the name names
// several units (a lexicon per language), (b) the source lists or counts units or writes of them in plural, (c) the type
// is szálló / panzió / hotel / hostel / kemping / tábor (fogadó, motel). A feature, a space, a service card has no booking
// button and no price. Stored plans: the render gate's page-text rule (PAGE_TEXT_RULE 4) meets them, the chain's text step
// re-renders them with the sample hints recomputed from the source, the owner's Mehet carried.
//
// Deterministic: no AI, no DB, no browser.
// Run: npx tsx scripts/egyben-kiado-check.mts

import { readFileSync } from "node:fs";
import { sampleUnitKindOf, unitKindOf } from "../src/engine/sampleFromSource.js";
import { mockUnitsUnknown } from "../src/engine/templateKit.js";
import { renderSite } from "../src/engine/render.js";
import { TEMPLATES } from "../src/engine/templates.js";
import type { Recipe, SiteData } from "../src/engine/recipe.js";
import { featureBookingWhy, wholeOnlySeveralWhy } from "../src/outreach/mockRenderGate.js";

let failed = 0;
function check(label: string, ok: boolean, detail?: unknown): void {
  if (ok) console.log(`  ✅ ${label}`);
  else {
    failed++;
    console.log(`  ❌ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ""}`);
  }
}
const kind = (name: string, prose: readonly string[] = []) => sampleUnitKindOf(prose, name);

console.log("① (a) a név több egységet nevez — HU + HR + EN/DE/IT/SL lexikon");
for (const [name, want] of [
  ["Apartmani Franić", "apartments"],
  ["Apartmani Pečarević", "apartments"],
  ["Studio Apartments Bella", "apartments"],
  ["Apartments Kuljiš", "apartments"],
  ["Studio apartmani Drašković", "apartments"],
  ["Nautica Komiža Apartments", "apartments"],
  ["Mediterran - Apartmanok - Harkány", "apartments"],
  ["Napfény Vendégházak", "apartments"],
  ["Ferienwohnungen Huber", "apartments"],
  ["Appartamenti Rosa", "apartments"],
  ["Apartmaji Kos", "apartments"],
  ["Sobe Ana", "rooms"],
  ["Rooms Marija", "rooms"],
  ["Zimmer Gruber", "rooms"],
] as const)
  check(`„${name}” → ${want}`, kind(name) === want, kind(name));

console.log("② (b) a forrás több egységet sorol / számol / többes számban ír róluk");
check("HR „naši apartmani” → apartments", kind("Bella", ["Naši apartmani nalaze se 50 m od plaže."]) === "apartments");
check("HR „u apartmanima” → apartments", kind("Ćosić", ["U apartmanima je klima i WiFi."]) === "apartments");
check("HR „3 apartmana” → apartments", kind("Kuća Jović", ["Kuća ima 3 apartmana s pogledom na more."]) === "apartments");
check("HR „dvije sobe” / „tri dvokrevetne sobe” → rooms", kind("Kuća Dubrava", ["Nudimo tri dvokrevetne sobe."]) === "rooms" && kind("Dubrava", ["Imamo dvije sobe."]) === "rooms");
check("HU Pásti Pincék: „2 lakás” → apartments", kind("Pásti Pincék", ["A pincészet felett 2 lakás várja a vendégeket."]) === "apartments", kind("Pásti Pincék", ["A pincészet felett 2 lakás várja a vendégeket."]));
check("HU „vendégházaink” → apartments", kind("Fenyő", ["Vendégházaink a domboldalon állnak."]) === "apartments");
check("EN „our apartments” / „each apartment” → apartments", kind("Bila", ["Our apartments overlook the bay."]) === "apartments" && kind("Bila", ["Each apartment has a terrace."]) === "apartments");

console.log("③ (c) a típus szobát ad ki, sosem egyben (szálló, hostel, panzió, hotel, kemping, tábor, fogadó, motel)");
for (const [name, want] of [
  ["PK Szálló", "rooms"],
  ["Turistaszálló Bakony", "rooms"],
  ["Hostel Split", "rooms"],
  ["Pansion Marko", "rooms"],
  ["Hotel Honti", "rooms"],
  ["Fogadó a Kerekeshez", "rooms"],
  ["Badacsony Camping", "units"],
  ["Autokamp Adria", "units"],
  ["Ifjúsági Tábor Zánka", "units"],
  ["OrfűFitt Jurtatábor", "units"],
  ["Balatoni Vízikemping", "units"],
] as const)
  check(`„${name}” → ${want}`, kind(name) === want, kind(name));

console.log("④ ⛔ PIROS IKER: egyes szám, egyetlen egység — egyben kiadó marad");
for (const name of ["Villa Ana", "Kuća Marija", "Szőlőhegyi Vendégház", "Apartman Mia", "Liliom Apartman", "Studio Luna", "Kuća za odmor Ivana"])
  check(`„${name}” (semleges szöveg) → null (helyiségek, csak egyben)`, kind(name, ["Mirno mjesto blizu mora."]) === null, kind(name, ["Mirno mjesto blizu mora."]));
check("„A ház három hálószobás, a szobák klimatizáltak” → null", kind("Szömörce Vendégház", ["A ház három hálószobás, a szobák klimatizáltak."]) === null);
check("HR „Kuća ima tri spavaće sobe” → null (hálószoba ≠ egység)", kind("Villa Marija", ["Kuća ima tri spavaće sobe i bazen."]) === null);
check("HU „3 db 2 ágyas szoba közös fürdővel” egy ház (Szabó) → null", unitKindOf(["Az épületben 3 db 2 ágyas szoba közös fürdőszobával."], "Szabó Vendégház") === null);
check("EN „2 bedroom apartment” egy egység → null", kind("Apartment Sunny", ["A 2 bedroom apartment with sea view."]) === null);
check("⛔ „Táborfalvi Vendégház” (településnév) nem tábor → null", kind("Táborfalvi Vendégház") === null);
check("„a közeli kemping” a szövegben nem kemping-típus → null", kind("Villa Zora", ["A közeli kemping 2 km-re van."]) === null);
check("a forrás saját „csak egyben” szava → whole, többes név mellett is", kind("Apartmani Lada", ["Csak egyben adjuk ki a házat."]) === "whole");

console.log("⑤ render: többes egység → egység-kártya, nem „csak egyben” sáv; egyes → a sáv marad");
const PIX = "data:image/svg+xml;base64," + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="900" height="600" fill="#8fa98c"/></svg>`).toString("base64");
const base: SiteData = {
  name: "Apartmani Franić",
  tagline: "",
  intro: "",
  highlights: ["Saját parkoló", "Napozóterasz", "Klíma"],
  photos: [1, 2, 3, 4, 5, 6].map((i) => ({ url: `${PIX}#${i}`, alt: `kép ${i}` })),
  contact: { address: "Fő u. 1", phone: "06 70 000 0000", email: "a@example.com" },
  place: { city: "Siófok", country: "HU" },
};
const plural: SiteData = { ...base, sampleUnitKind: "apartments" };
const single: SiteData = { ...base, name: "Villa Ana" };
check("mockUnitsUnknown: többes → false, egyes (nincs jel) → true", !mockUnitsUnknown(plural) && mockUnitsUnknown(single));
const badPlural: string[] = [];
const badSingle: string[] = [];
const badFeature: string[] = [];
for (const [id, tpl] of Object.entries(TEMPLATES)) {
  const recipe: Recipe = { template: id, skin: tpl.skins[0] ?? "editorial-warm", archetype: "stacked", sections: [] };
  const hp = renderSite(recipe, plural, { phase: "mock" });
  if (/<div class="cit-wholeband" data-cit-whole-mode="main"/.test(hp)) badPlural.push(id);
  const hs = renderSite(recipe, single, { phase: "mock" });
  if (!/<div class="cit-wholeband" data-cit-whole-mode="main"/.test(hs)) badSingle.push(id);
  for (const h of [hp, hs]) if (featureBookingWhy(h)) badFeature.push(`${id}: ${featureBookingWhy(h)}`);
}
check("minden sablon: „Apartmani …” (apartments) → nincs „csak egyben kiadó” sáv", badPlural.length === 0, badPlural);
check("minden sablon: egyes, jel nélküli szállás → a „csak egyben kiadó” sáv marad", badSingle.length === 0, badSingle);
check("minden sablon: kiemelt jellemző-kártyán nincs Foglalás gomb", badFeature.length === 0, badFeature);

console.log("⑥ a render-kapu szabályai (a tárolt, tulaj-lapon álló terveket is ezek érik)");
const band = `<div class="cit-wholeband" data-cit-whole-mode="main">`;
check("csak-egyben sáv + forrás többes → bukik", !!wholeOnlySeveralWhy(band, "apartments") && !!wholeOnlySeveralWhy(band, "units"));
check("⛔ csak-egyben sáv + nincs jel / a forrás „egyben” → átmegy", wholeOnlySeveralWhy(band, null) === null && wholeOnlySeveralWhy(band, "whole") === null);
check("⛔ nincs sáv → átmegy", wholeOnlySeveralWhy(`<div class="cit-wholeband" data-cit-whole-mode="band">`, "apartments") === null);
check("jellemző-kártya + Foglalás link → bukik",
  !!featureBookingWhy(`<div class="t-rowbody"><svg></svg><h3 data-cit-copy="highlights" data-cit-copy-i="0">Saját parkoló</h3>\n          <a href="#cit-enquiry">Foglalás</a></div>`));
check("élesi alak: a link #cit-booking-ra írva → bukik",
  !!featureBookingWhy(`<h3 data-cit-copy="highlights" data-cit-copy-i="0">Napozóterasz</h3>\n          <a href="#cit-booking">Foglalás</a>`));
check("⛔ egység-kártya Foglalás linkje → átmegy", featureBookingWhy(`<h3 data-cit-room-name="Apartman 1">Apartman 1</h3><a href="#cit-enquiry">Foglalás</a>`) === null);

console.log("⑦ bekötés: a generátor, a kapu, a lánc újrarenderelése és a Mehet átvitele");
const ge = readFileSync(new URL("../src/generator/generateEngine.ts", import.meta.url), "utf8");
const gate = readFileSync(new URL("../src/outreach/mockRenderGate.ts", import.meta.url), "utf8");
const cs = readFileSync(new URL("../src/generator/chainSupply.ts", import.meta.url), "utf8");
const mr = readFileSync(new URL("../src/generator/mockRefresh.ts", import.meta.url), "utf8");
check("generátor: sampleUnitKindOf dönt", /const sampleUnitKind = sampleUnitKindOf\(sources\.descriptions, lead\.name\)/.test(ge));
check("kapu: a két szabály az oldal-szöveg leletek közt, PAGE_TEXT_RULE ≥ 4",
  /const feature = featureBookingWhy\(html\)/.test(gate) && /wholeOnlySeveralWhy\(html, await leadUnitKind\(leadId\)/.test(gate) && /PAGE_TEXT_RULE = (?:[4-9]|\d\d);/.test(gate));
check("lánc: egységszabály-bukásnál a minta-jelek a forrásból újraszámolva, unitsSwap", /resampledSiteData\(plan\.lead_id/.test(cs) && /inputs\.unitsSwap = true/.test(cs));
check("frissítés: a Mehet az új fájlra száll (unitsSwap)", /inputs\.unitsSwap === true \? "kiadó egységek javítása/.test(mr) && /unitsSwap: undefined/.test(mr));

console.log(failed ? `\n❌ ${failed} hiba` : "\n✅ minden rendben");
process.exit(failed ? 1 : 0);
