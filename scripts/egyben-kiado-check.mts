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
import { sampleUnitKindOf, sampleUnitNounOf, unitKindOf } from "../src/engine/sampleFromSource.js";
import { T, mockUnitsUnknown, unitsNounLabel } from "../src/engine/templateKit.js";
import { renderSite } from "../src/engine/render.js";
import { loadPack } from "../src/i18n/packs.js";
import { TEMPLATES } from "../src/engine/templates.js";
import type { Recipe, SiteData } from "../src/engine/recipe.js";
import { featureBookingWhy, unitsNounWhy, wholeOnlySeveralWhy } from "../src/outreach/mockRenderGate.js";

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

console.log("⑧ az egység-szakasz címe a típusból és az egységek fajtájából (Terv-kép 12-07): soha nem beégetett „Szobák”");
const noun = (name: string, desc: string[] = []) => sampleUnitNounOf(desc, name);
for (const [name, desc, want] of [
  ["Badacsony Camping", [], "pitches"],
  ["Balaton Kemping", ["Sátorhelyek és lakókocsi-parcellák árnyas fák alatt."], "pitches"],
  ["Autokamp Jadran", ["Mobilne kućice i kamp mjesta uz more."], "pitchesMobile"],
  ["Camping Polari", ["Pitches, mobile homes and bungalows by the sea."], "pitchesMobileCabins"],
  ["Vízikemping Tisza", ["Faházaink a folyóparton."], "cabins"],
  ["Kamp Soline", ["Nudimo mobilne kućice s terasom."], "mobilehomes"],
  ["Jurtatábor Erdő", [], "sites"],
  ["Bungalow Park Balatonboglár", [], "cabins"],
  ["Ceglédi Apartmanpark & Kemping", [], "pitchesApartments"],
  ["PK Szálló", [], "hostel"],
  ["Hostel Split", ["Dorms and private rooms."], "hostel"],
  ["Apartmani Franić", [], "apartments"],
  ["Belvárosi Apartmanház", [], "apartments"],
  ["Gála Panzió", ["Négy apartman, valamint további 3 szoba."], "both"],
] as const) check(`„${name}” → ${want}`, noun(name, [...desc]) === want, noun(name, [...desc]));
for (const [name, desc] of [["Bungalow mit Garten und Pool", []], ["Villa Ana", ["Mirno mjesto."]], ["Kuća Marija", []], ["Szömörce Vendégház", ["Csak egyben adjuk ki."]], ["Hotel Lux", []], ["Apartmani Lada", ["Csak egyben adjuk ki a házat."]]] as const)
  check(`⛔ „${name}” → nincs külön főnév (Szobák / A szállás marad)`, noun(name, [...desc]) === null, noun(name, [...desc]));
const camp: SiteData = { ...base, name: "Balaton Kemping", sampleUnitKind: "units", sampleUnitNoun: "pitches" };
const hrCamp: SiteData = { ...camp, name: "Autokamp Jadran", lang: "hr", place: { city: "Zadar", country: "HR" }, sampleUnitNoun: "pitchesMobile" };
const aptHouse: SiteData = { ...base, sampleUnitKind: "apartments", sampleUnitNoun: "apartments" };
const roomsPlain: SiteData = { ...base, name: "Kis Panzió", sampleUnitKind: "rooms", sampleRoomCount: 3 };
const badCamp: string[] = [];
const badRooms: string[] = [];
const roomWordLink = /<a\b[^>]*href="#(?:cit|[a-z]{2})-rooms"[^>]*>\s*(?:Szobák|Szobáink|Sobe|Naše sobe)\s*<\/a>/;
for (const [id, tpl] of Object.entries(TEMPLATES)) {
  const recipe: Recipe = { template: id, skin: tpl.skins[0] ?? "editorial-warm", archetype: "stacked", sections: [] };
  for (const [d, want] of [[camp, "Parcellák"], [aptHouse, "Apartmanok"]] as const) {
    const h = renderSite(recipe, d, { phase: "mock" });
    if (roomWordLink.test(h) || unitsNounWhy(h, d.sampleUnitNoun)) badCamp.push(`${id}/${d.name}: „Szobák” link`);
    if (/-rooms"/.test(h) && !h.includes(want)) badCamp.push(`${id}/${d.name}: nincs „${want}”`);
  }
  const hr = renderSite(recipe, hrCamp, { phase: "mock" });
  if (unitsNounWhy(hr, "pitchesMobile")) badCamp.push(`${id}/hr: ${unitsNounWhy(hr, "pitchesMobile")}`);
  const hrp = renderSite(recipe, roomsPlain, { phase: "mock" });
  if (/href="#(?:cit|[a-z]{2})-rooms"/.test(hrp) && !/>\s*Szob(?:ák|áink)\s*</.test(hrp)) badRooms.push(id);
}
check("minden sablon: kemping → „Parcellák”, apartmanház → „Apartmanok”, HR kemping sem „Sobe”", badCamp.length === 0, badCamp);
check("⛔ minden sablon: sima többszobás panzió → „Szobák” / „Szobáink” marad", badRooms.length === 0, badRooms);
await loadPack("hr");
check("HR kemping, a „Parcellák” még fordítatlan → a lefordított „Szálláslehetőség” (nincs magyar szó a horvát lapon)",
  unitsNounLabel({ lang: "hr", sampleUnitNoun: "pitches" }) === T({ lang: "hr" }, "Szálláslehetőség") || T({ lang: "hr" }, "Parcellák") !== "Parcellák", unitsNounLabel({ lang: "hr", sampleUnitNoun: "pitches" }));
check("HR apartmanház → „Apartmani”", unitsNounLabel({ lang: "hr", sampleUnitNoun: "apartments" }) === T({ lang: "hr" }, "Apartmanok"));
// the gate reads the page language's room words (pageTextFindings loads the pack the same way)
const link = (label: string, lang = "hu") => `<html lang="${lang}"><nav><a href="#cit-rooms">${label}</a></nav>`;
check("kapu: kemping „Szobák” linkkel → bukik; HR „Sobe” → bukik", !!unitsNounWhy(link("Szobák"), "pitches") && !!unitsNounWhy(link("Sobe", "hr"), "pitchesMobile"));
check("kapu: apartmanház „Szobáink” → bukik; hostel „Szobák” → bukik", !!unitsNounWhy(link("Szobáink"), "apartments") && !!unitsNounWhy(link("Szobák"), "hostel"));
check("⛔ kapu: nincs főnév (sima szobák) → átmegy; „Parcellák” → átmegy; „A szállás” → átmegy",
  unitsNounWhy(link("Szobák"), null) === null && unitsNounWhy(link("Parcellák"), "pitches") === null && unitsNounWhy(link("A szállás"), "pitches") === null);
check("kapu: a lelet „kiadó egység:” előtagú (a lánc újraszámol, a Mehet marad)", /^kiadó egység:/.test(unitsNounWhy(link("Szobák"), "pitches") ?? ""));

console.log("⑦ bekötés: a generátor, a kapu, a lánc újrarenderelése és a Mehet átvitele");
const ge = readFileSync(new URL("../src/generator/generateEngine.ts", import.meta.url), "utf8");
const gate = readFileSync(new URL("../src/outreach/mockRenderGate.ts", import.meta.url), "utf8");
const cs = readFileSync(new URL("../src/generator/chainSupply.ts", import.meta.url), "utf8");
const mr = readFileSync(new URL("../src/generator/mockRefresh.ts", import.meta.url), "utf8");
check("generátor: sampleUnitKindOf dönt (a leírások + a saját oldal egység-szövege)", /const sampleUnitKind = sampleUnitKindOf\(unitHay, lead\.name\)/.test(ge) && /const unitHay = \[\.\.\.sources\.descriptions, \.\.\.unitTextsOf\(/.test(ge));
check("kapu: a két szabály az oldal-szöveg leletek közt, PAGE_TEXT_RULE ≥ 4",
  /const feature = featureBookingWhy\(html\)/.test(gate) && /wholeOnlySeveralWhy\(html, await leadUnitKind\(leadId\)/.test(gate) && /PAGE_TEXT_RULE = (?:[4-9]|\d\d);/.test(gate));
check("lánc: egységszabály-bukásnál a minta-jelek a forrásból újraszámolva, unitsSwap", /resampledSiteData\(plan\.lead_id/.test(cs) && /inputs\.unitsSwap = true/.test(cs));
check("generátor: sampleUnitNounOf dönt, és az újraszámolás is cseréli", /const sampleUnitNoun = sampleUnitNounOf\(unitHay, lead\.name\)/.test(ge) && /sampleUnitNoun: _u/.test(ge));
check("kapu: a főnév-szabály az oldal-szöveg leletek közt, PAGE_TEXT_RULE ≥ 5", /unitsNounWhy\(html, await leadUnitNoun\(leadId\)/.test(gate) && /PAGE_TEXT_RULE = (?:[5-9]|\d\d);/.test(gate));
check("frissítés: a Mehet az új fájlra száll (unitsSwap)", /inputs\.unitsSwap === true \? "kiadó egységek javítása/.test(mr) && /unitsSwap: undefined/.test(mr));

console.log("⑨ a saját oldal szövege is számít (Terv-kép 12-07 — Bakarić, Hajós Ház, Villa Simpatia, Villa Dolores)");
{
  const { unitTextOf } = await import("../src/scraper/unitText.js");
  const { OWN_PAGE_MARK: M } = await import("../src/engine/sampleFromSource.js");
  const own = (t: string): string => `${M}${t}`;
  const { unitTextsOf } = await import("../src/generator/writerSources.js");
  const { ownSiteUnitUrl } = await import("../src/scraper/ownSiteUnitStep.js");
  // the five measured shapes (rule extraction only — never in a blind sample)
  const bakaric = unitTextOf(`<nav><a href="/">Početna</a><a href="#ap">Apartmani</a></nav><h1>Apartman Bakarić</h1><p>Dva apartmana u tihoj ulici iznad rive, pedeset koraka od mora.</p><p>Oba apartmana imaju 40 m², dvije spavaće sobe i vlastitu terasu.</p><h3>Apartman 1</h3><p>2 spavaće sobe &middot; kupaonica</p><h3>Apartman 2</h3>`);
  check("unitTextOf: menü + a mondatok egységszóval, entitás nélkül", /^menu: Apartmani$/m.test(bakaric) && /Dva apartmana u tihoj/.test(bakaric) && !/&middot;/.test(bakaric), bakaric);
  check("Apartment Bakarić (egyes számú név) + saját oldal „Dva apartmana … Oba apartmana” → apartments", kind("Apartment Bakarić", [own(bakaric)]) === "apartments");
  const hajos = unitTextOf(`<ul class="menu"><li><a href="/apartmanok">Apartmanok</a></li><li><a href="/galeria">Galéria</a></li></ul><p>Két apartman a Tisza partján álló, 220 éves klasszicista hajósházban.</p><div>2 APARTMAN</div>`);
  check("Hajós Ház (semleges név) + saját oldal „Két apartman” → apartments", kind("Hajós Ház", [own(hajos)]) === "apartments");
  check("⛔ menü magában („APARTMENTS”, Villa Simpatia) → nem dönt (vak mérés 12-07: egy villa „Apartments” szakasza, ingatlan- és gyűjtőoldal menüje)", kind("Villa Simpatia", [own(unitTextOf(`<body><nav><a>HOUSE &amp; BEACH</a><a href="/apartments">APARTMENTS</a></nav></body>`))]) === null);
  check("⛔ a saját oldal szoba-olvasata nem dönt („7 rooms, 9 bathrooms” egy villán; „each room” egy villán)", kind("Miolin Beach House", [own("Luxury seaside villa - 14 beds, 7 rooms, 9 bathrooms, 450 sqm")]) === null && kind("Villa Diego", [own("King size bed in each room of the villa, AC in each room")]) === null);
  check("Villa Dolores + „unsere schönen Appartements” → apartments", kind("Villa Dolores", [own("Aber am Besten, Sie sehen sich ersteinmal hier ein wenig um, und entdecken unsere schönen Appartements.")]) === "apartments");
  check("„mindkét apartmanban” / „beide Ferienwohnungen” / „both apartments” → apartments",
    kind("Nyaraló", ["A kert mindkét apartmanban elérhető."]) === "apartments" && kind("Haus Sonne", ["Beide Ferienwohnungen haben einen Balkon."]) === "apartments" && kind("Casa Mare", ["Both apartments have sea view."]) === "apartments");
  check("„Apartman 1” + „Apartman 2” → apartments; csak „Apartman 1” → nem", kind("Kuća Ana", ["Apartman 1: dvije sobe", "Apartman 2: jedna soba"]) === "apartments" && kind("Kuća Ana", ["Apartman 1: dvije sobe"]) === null);
  // ⛔ the false plural: the rooms OF one flat are no units
  check("⛔ „2 hálószobás apartman” / „a ház 2 hálószobás” → nincs egység-többes", kind("Napfény Apartman", ["Az apartman 2 hálószobás, nappalival."]) === null && kind("Vendégház", ["A ház 2 hálószoba, nappali, konyha."]) === null);
  check("⛔ „Apartman ima 2 sobe” / „apartment with 2 rooms” / „Wohnung mit 2 Zimmer” → nem több egység",
    kind("Apartman Mia", ["Apartman ima 2 sobe i kupaonicu."]) === null && kind("Apartment Mia", ["A cosy apartment with 2 rooms and a terrace."]) === null && kind("Ferienwohnung Mia", ["Die Wohnung mit 2 Zimmer und Balkon."]) === null);
  check("⛔ „Apartman 2+2” (befogadás) / „Soba 1, Soba 2” (egy lakás hálói) → nem több egység",
    kind("Apartman Lea", ["Apartman 1 je za 2+2 osobe.", "Apartman 2+2"]) === null && kind("Apartman Lea", ["Soba 1: bračni krevet. Soba 2: dva kreveta."]) === null);
  check("de: „3 sobe” önmagában (kiadó szobák) → rooms", kind("Kuća Ivo", ["Nudimo 3 sobe s kupaonicom."]) === "rooms");
  check("a forrás „csak egyben” szava a saját oldalon is erősebb", kind("Apartmani Sunce", ["Csak egyben kiadó."]) === "whole");
  // the source of the texts
  const lead = { name: "Apartment Bakarić", ownSiteUnits: { text: "Dva apartmana" }, portalProfiles: [{ portal: "own_site", matchBand: "high", unitText: "menu: Apartmani", photos: [], rooms: [], amenities: [], prices: [], reviews: [] }] } as never;
  const { OWN_PAGE_MARK } = await import("../src/engine/sampleFromSource.js");
  check("unitTextsOf: a profil egység-szövege + a lánc által olvasott saját oldal, megjelölve", JSON.stringify(unitTextsOf(lead)) === JSON.stringify([`${OWN_PAGE_MARK}menu: Apartmani`, `${OWN_PAGE_MARK}Dva apartmana`]), unitTextsOf(lead));
  check("a megjelölt saját oldali „Két apartman” / „Jelenleg két apartmant” → apartments", kind("Hajós Ház", [`${OWN_PAGE_MARK}Két apartman a Tisza partján.`]) === "apartments" && kind("Szemes Apartman", [`${OWN_PAGE_MARK}Jelenleg két apartmant tudunk vendégeink részére biztosítani.`]) === "apartments");
  check("⛔ menü „Apartmanok” + „Privát vendégház akár 10 fő részére” → nem több lakás", kind("Kakukk Vendégház", [`${OWN_PAGE_MARK}menu: Apartmanok\nPrivát vendégház akár 10 fő részére, tágas közösségi terekkel.`]) === null);
  check("az egész ház egyben foglalása erősebb a megszámolt többesnél („teljes háza kizárólagosan foglalható, 7 apartmannal”) → whole", kind("Vitorlás Vendégház", [own("A Vitorlás Vendégház teljes háza kizárólagosan foglalható, 7 apartmannal, akár 22 fő részére.")]) === "whole");
  {
    const { agencyOrOtherLodging, ownUnitTextOf } = await import("../src/scraper/unitText.js");
    check("ügynökség: három szállásfajta egy sorban → nincs egység-szöveg; két fajta („Rooms and Apartments”) → marad",
      agencyOrOtherLodging(["Vile, kuće za odmor, apartmani i sobe za najam u Hrvatskoj"], "Villa Maranta") && !agencyOrOtherLodging(["Rooms and Apartments for your holidays"], "Villa Andreja"));
    check("más szállás szövege (a lead neve sehol, „4 Seasons Apartman …”) → nincs egység-szöveg; a saját név mellett marad",
      ownUnitTextOf("<body><p>4 Seasons Apartman provides accommodation with patio. Each unit is fitted with air conditioning.</p></body>", "Belvárosi Vendégház") === "" &&
      ownUnitTextOf("<body><p>A Villa Leda nudi apartmane Limone Apartman i Oliva Apartman, svaki s terasom.</p></body>", "Villa Leda") !== "");
  }
  check("⛔ a saját oldal szövege a magyar portál-heurisztikát nem táplálja („three hotel rooms” ≠ hotel)", kind("Villa Mare", [`${OWN_PAGE_MARK}Groups who would rather not split across three hotel rooms.`]) === null);
  check("ownSiteUnitUrl: a saját-oldal profil url-je; ha már olvasva → nincs; portál-honlap → nincs",
    ownSiteUnitUrl({ portalProfiles: [{ portal: "own_site", url: "https://apartmani-bakaric.info/" }] } as never) === "https://apartmani-bakaric.info/" &&
    ownSiteUnitUrl({ website: "http://www.hajoshaz.eu/", ownSiteUnits: { at: "x", url: "y" } } as never) === null &&
    ownSiteUnitUrl({ portalProfiles: [{ portal: "own_site", url: "https://a.hr/", unitText: "" }] } as never) === null &&
    ownSiteUnitUrl({ website: "http://www.hajoshaz.eu/" } as never) === "http://www.hajoshaz.eu/");
  const cs2 = readFileSync(new URL("./chain-supply.mts", import.meta.url), "utf8");
  check("bekötés: az időzítő olvassa a saját oldal egységeit, a kapu a profil + saját oldal szövegét is nézi, PAGE_TEXT_RULE ≥ 6",
    /await ownSiteUnitStep\(left\(OWN_SITE_UNIT_BUDGET_MS\)\)/.test(cs2) && (gate.match(/unitTextsOf\(lead as unknown as WriterSourceLead\)/g) ?? []).length >= 2 && /PAGE_TEXT_RULE = (?:[6-9]|\d\d);/.test(gate));
}

console.log(failed ? `\n❌ ${failed} hiba` : "\n✅ minden rendben");
process.exit(failed ? 1 : 0);
