// gate-runner: land-blocking — kiküldési minőség (tulaj 2026-11-25: kép nélküli / kevés képes lead településképe, ADR-0479)
//
// The town-photo rules of plan assets/design-refs/console/kepnelkuli-hero/, checked without network or model:
//   ① the verdict (Laza + round 2): a forbidden subject, an interior, a road, a sports ground, a close-up,
//      a dusk shot, a namesake 15+ km away and a town-like fallback picture never pass; a good view does;
//   ② sharing out: two leads of one town get different heroes and different picture sequences, the hero
//      never in its own lead's gallery;
//   ③ the send gate: a <5-photo mock passes only with the CURRENT pick AND the owner's switch
//      (app_setting town_photo_dispatch = 'on', default OFF); the ≥5 rule is untouched;
//   ④ the render gate tolerates a sample picture only marked, in a gallery / room slot (wiring).
// ③ runs its SQL inside a transaction that is rolled back (dev DB; nothing is written).
import { readFileSync } from "node:fs";
import { sql } from "kysely";
import { db } from "../src/db/client.js";
import { BAD_FILE_NAME, BUSY_RETRIES, hilltopRefusal, namesElsewhere, titlePlacePhrases, HILLTOP_RISE_M, setBusyBackoffForTest, townPickJsonForTest, inTownCategory, namesTownInFile, personRefusal, townHillRefusal, townVerdict, TOWN_PICK_THRESHOLD, TOWN_PICK_VERSION, type TownPick, type TownScores } from "../src/media/townPick.js";
import { shareTownSet, townKey, townName, type TownPhotoSetRow } from "../src/media/townPhotoSet.js";
import { DISPATCH_PHOTOS_OK_SQL, MOCK_TOWN_PICK_OK_SQL } from "../src/outreach/mockPhotoGate.js";
import { graveSubject, lodgingSubject, personNamedTitle, titleNamesTownAsPlace, townHeroesOnly, townHeroRefusal, TOWN_HERO_LAND_MAX_KM } from "../src/media/townCurated.js";
import { townHeroRefusalsOf } from "../src/outreach/mockRenderGate.js";
import { cropBlamed } from "../src/media/heroCrop.js";

let failed = 0;
function check(label: string, ok: boolean): void {
  console.log(`${ok ? "✓" : "✗"}  ${label}`);
  if (!ok) failed++;
}
const src = (p: string): string => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ── ① the verdict ──
const good: TownScores = {
  town: 0.7, land: 0.2, bad: 0.1, q: 0.8, top: "a scenic panorama of a town", topKind: "town", topBad: "a map", topBadP: 0.02, bucket: "square",
  x: { outdoor: 0.95, wide: 0.9, view: 0.9, day: 0.95, sport: 0.9, sky: 0.95 },
};
const S = (o: Partial<TownScores>, x: Record<string, number> = {}): TownScores => ({ ...good, ...o, x: { ...good.x, ...x } });
check("jó látkép → elfogadva", townVerdict(good, "town") === null);
check("mozdony (legerősebb címke tiltott) → ki", townVerdict(S({ top: "a train or locomotive", topKind: "bad" }), "town") !== null);
check("tiltott téma ≥0,25 → ki", townVerdict(S({ topBadP: 0.3, topBad: "a car, bus or tram" }), "town") !== null);
check("belső tér → ki", townVerdict(S({}, { sky: 0.2 }), "town") !== null);
check("autós út / vezeték → ki", townVerdict(S({}, { view: 0.1 }), "town") !== null);
check("sportpálya → ki", townVerdict(S({}, { sport: 0.3 }), "town") !== null);
check("homlokzat-részlet → ki", townVerdict(S({}, { wide: 0.3 }), "town") !== null);
check("alkonyi / sötét → ki", townVerdict(S({}, { day: 0.2 }), "town") !== null);
check("névrokon 20 km-re (Cheb ≠ Eger) → ki", townVerdict(good, "town", 20) !== null);
check("15 km-en belül → marad", townVerdict(good, "town", 9) === null);
// 12-18 (coordinator, PT: 16 of 66 held plans showed another place): a lodging named in the title, the title's place phrases,
// and a title naming a far place Wikidata knows (a stubbed Wikidata — the check makes no network call)
check("szálláshely a fájlnévben (hostel / alojamento / pousada) → ki", ["File:48 Zambujeira do Mar Hostel (25925973514).jpg", "File:Alojamento Local Casa Azul.jpg", "File:Pousada de Évora.jpg"].every((x) => BAD_FILE_NAME.test(x)) && !BAD_FILE_NAME.test("File:Grândola - Portugal (54460951628).jpg"));
check("a fájlcím helynevei (szám, kiterjesztés, zárójel nélkül)", JSON.stringify(titlePlacePhrases("File:Praia da Ursa, Portugal (3639798682).jpg")) === JSON.stringify(["Praia da Ursa", "Portugal"]) && JSON.stringify(titlePlacePhrases("File:Lisboa (22538803755).jpg")) === JSON.stringify(["Lisboa"]));
{
  const items: Record<string, { label: string; lat: number; lon: number; extra?: Record<string, unknown[]> }[]> = {
    Lisboa: [{ label: "Lisboa", lat: 38.72, lon: -9.14 }],
    Estrela: [{ label: "Estrela", lat: 38.71, lon: -9.16 }, { label: "Estrela", lat: 40.32, lon: -7.61 }],
    "Guadiana river": [{ label: "Guadiana River", lat: 37.17, lon: -7.4, extra: { P403: [{ id: "Q1" }] } }],
    Zambujeira: [{ label: "Zambujeira", lat: 39.6, lon: -8.9 }, { label: "Zambujeira do Mar", lat: 37.52, lon: -8.78 }],
  };
  const stub = {
    async wikidata(p: Record<string, string>): Promise<any> {
      if (p.action === "wbsearchentities") return { search: (items[p.search!] ?? []).map((x, i) => ({ id: `${p.search}#${i}`, label: x.label })) };
      const entities: Record<string, unknown> = {};
      for (const id of p.ids!.split("|")) {
        if (id === "QPT") { entities[id] = { claims: { P297: [{ mainsnak: { datavalue: { value: "PT" } } }] } }; continue; }
        const [k, i] = id.split("#");
        const x = items[k!]![Number(i)]!;
        entities[id] = { claims: { P17: [{ mainsnak: { datavalue: { value: { id: "QPT" } } } }], P625: [{ mainsnak: { datavalue: { value: { latitude: x.lat, longitude: x.lon } } } }], ...Object.fromEntries(Object.entries(x.extra ?? {}).map(([pp, v]) => [pp, v.map((value) => ({ mainsnak: { datavalue: { value } } }))])) } };
      }
      return { entities };
    },
  };
  const grandola = { city: "Grândola", country: "PT", lat: 38.2, lon: -8.56, lang: "pt" };
  const moura = { city: "Moura", country: "PT", lat: 38.14, lon: -7.45, lang: "pt" };
  const zamb = { city: "Zambujeira do Mar", country: "PT", lat: 37.52, lon: -8.78, lang: "pt" };
  check("a fájlcím messzi helyet nevez meg (Lisboa Grândolánál, kategóriából is) → ki", (await namesElsewhere(stub as any, grandola, "File:Lisboa (22538803755).jpg", { placedNear: true })) === "Lisboa");
  check("több helyen ismert név (Estrela) a bizonyított képen → marad", (await namesElsewhere(stub as any, moura, "File:Estrela - Portugal (5693532277).jpg", { placedNear: true })) === null);
  check("folyónév (Guadiana) → marad", (await namesElsewhere(stub as any, moura, "File:Guadiana river.jpg", { placedNear: true })) === null);
  check("a település nevével kezdődő közeli hely (Zambujeira → Zambujeira do Mar) → marad", (await namesElsewhere(stub as any, zamb, "File:Zambujeira.jpg")) === null);
  check("a fájlcím a települést nevezi → nincs keresés, marad", (await namesElsewhere(stub as any, grandola, "File:Grândola - Lisboa road.jpg")) === null);
}
check("tartalékban település-jellegű kép → ki", townVerdict(S({ town: 0.5, land: 0.4 }), "land") !== null);
check("tartalékban tájkép → elfogadva", townVerdict(S({ town: 0.1, land: 0.8, topKind: "land", top: "a forest landscape" }), "land") === null);
check("gyenge téma (<0,50) → ki", townVerdict(S({ town: 0.3, land: 0.1 }), "town") !== null);
check("gyenge minőség (<0,40) → ki", townVerdict(S({ q: 0.3 }), "town") !== null);

// ── ①b the hero shows the town itself (coordinator 11-29: a county picture opened Tiszaújváros) ──
{
  const B = "https://upload.wikimedia.org/wikipedia/commons/thumb/c/ce/Boldogk%C5%91_Castle_-_view_from_the_castle_-_Hungary.jpg/1920px-Boldogk%C5%91_Castle_-_view_from_the_castle_-_Hungary.jpg";
  check("megyekép (régió-szint) → nem nyitókép", townHeroRefusal({ url: B, tier: "region" }, "Tiszaújváros") !== null);
  check("a TownPhoto pick-je is számít (régió)", townHeroRefusal({ url: B, pick: { tier: "region" } }, "Miskolc") !== null);
  check("környék 16,7 km-re → nem nyitókép", townHeroRefusal({ url: "https://x/Gy%C5%91r_l%C3%A1tv%C3%A1nya.jpg", tier: "land", km: 16.7 }, "Rábaszentmihály") !== null);
  check("környék hely-adat nélkül → nem nyitókép", townHeroRefusal({ url: "https://x/Gorice_Goronci1.JPG", tier: "land" }, "Felsőszölnök") !== null);
  check(`környék ≤ ${TOWN_HERO_LAND_MAX_KM} km → mehet`, townHeroRefusal({ url: "https://x/a.jpg", tier: "land", km: 3.2 }, "Bükkszentkereszt") === null);
  check("a fájl címe megnevezi a települést → mehet (régió is)", townHeroRefusal({ url: "https://x/1920px-Tisza%C3%BAjv%C3%A1ros_l%C3%A1tk%C3%A9p.jpg", tier: "region" }, "Tiszaújváros") === null);
  check("a település saját képe → mehet", townHeroRefusal({ url: B, tier: "town" }, "Boldogkőváralja") === null);
  const set = { heroes: [{ url: B, tier: "region" }, { url: "https://x/far.jpg", tier: "land", km: 12 }, { url: "https://x/own.jpg", tier: "town" }], gallery: [{ url: "https://x/g.jpg", tier: "town" }] } as unknown as { heroes: TownPick[]; gallery: TownPick[] };
  const only = townHeroesOnly(set, "Tiszaújváros");
  check("tár olvasása: csak a települést mutató nyitókép marad", only.heroes.length === 1 && only.heroes[0]!.url === "https://x/own.jpg");
  check("tár olvasása: a távoli tájkép és a megyekép a galériából is kiesik", !only.gallery.some((p) => p.url === "https://x/far.jpg") && !only.gallery.some((p) => p.url === B) && only.gallery.some((p) => p.url === "https://x/g.jpg"));
  check("render-kapu: a lap bemenetéből a hibás nyitókép jelölve", townHeroRefusalsOf({ siteData: { city: "Tiszaújváros", townPhoto: { url: B, pick: { tier: "region" } } } })[B] !== undefined);
  const gate = src("src/outreach/mockRenderGate.ts");
  check("render-kapu: a régi „pass” elévül, ha a nyitókép nem a település (bekötve)", /\(g\.townHeroRule \?\? 0\) < TOWN_RULE_STAMP && Object\.keys\(townHeroRefusalsOf\(inputs\)\)\.length/.test(gate) && /notTown: \{ \.\.\.townHeroRefusalsOf\(a\.inputs\), \.\.\.\(await sharedHeroRefusal\(sd\?\.townPhoto\)\) \}/.test(gate));
  check("választó: a bíró elé csak a települést mutató kép kerül (bekötve)", /heroSized\(a\)[^\n]*!townHeroRefusal\(/.test(src("src/media/townPick.ts")));
  check("lánc: újraosztáskor csak a települést mutató kép léphet nyitóképnek (bekötve)", /const next = pickFrom\(fresh\) \?\? pickFrom\(sd\.townGallery\)/.test(src("src/generator/chainSupply.ts")));
  check("tár olvasása bekötve (townHeroesOnly)", /townHeroesOnly\(stored, stored\.city\)/.test(src("src/media/townPhotoSet.ts")));
}

// ── ①c graves / tombs / cemeteries never show a town (coordinator 12-15: a tholos tomb in a Greek town gallery) ──
{
  const graves = [
    "Tholos tomb of Maleme 04.jpg", "Tholos 01.jpg", "Mycenaean burial chamber.jpg", "Necropolis of Pantalica.jpg", "Mausoleum of Diocletian.jpg",
    "Old cemetery on the hill.jpg", "War graves 1918.jpg", "Grave of the poet.jpg", "Medieval tombstones.jpg", "Roman sarcophagus in the crypt.jpg",
    "Ancient tumulus.jpg", "Dolmen near the village.jpg", "Ossuary chapel.jpg", "Catacombs entrance.jpg",
    "Református temető.jpg", "Gül baba türbéje.jpg", "Kossuth sírja.jpg", "Régi sírkövek.jpg", "Sírbolt a templom mellett.jpg", "Kripta bejárata.jpg",
    "Gradsko groblje Mirogoj.jpg", "Grobnica obitelji.jpg", "Stari grob.jpg", "Stećci kod sela.jpg", "Pokopališče Žale.jpg",
    "Friedhof Ost.jpg", "Grabmal am Hang.jpg", "Cimitero monumentale.jpg", "Tomba etrusca.jpg", "Cementerio municipal.jpg", "Cimetière du Père-Lachaise.jpg",
    "Hřbitov ve vsi.jpg", "Cmentarz wojskowy.jpg", "Cimitirul vesel.jpg",
    "Θολωτός τάφος Μαλεμε.jpg", "Βασιλικός Τάφος.jpg", "ΤΑΦΟΣ ΑΓΑΜΕΜΝΟΝΑ.jpg", "Νεκροταφείο Χανίων.jpg", "Μαυσωλείο.jpg", "Ταφικός τύμβος.jpg",
  ];
  const missed = graves.filter((t) => !graveSubject(t));
  check(`sír / temető / régészeti sírhely a fájlcímben → felismerve (${graves.length - missed.length}/${graves.length}${missed.length ? `, kimaradt: ${missed.join(", ")}` : ""})`, missed.length === 0);
  const towns = [
    "Sunrise in Maleme.jpg", "Maleme church.jpg", "Tombolo of Trpanj.jpg", "Grobnik castle.jpg", "Grobničko polje panorama.jpg", "Gravedona waterfront.jpg",
    "Sir Lancelot street.jpg", "Sirok panorama.jpg", "Siroki Brijeg view.jpg", "Szekszárd látkép.jpg", "Ναός Κοιμήσεως της Θεοτόκου.jpg", "Τάφρος του φρουρίου.jpg",
    "Θολωτή γέφυρα.jpg", "Graveson village.jpg", "Grabovac lake.jpg", "Grabarje.jpg", "Grab Puricani.JPG", "Grab (94931).jpg", "Hvar harbour.jpg", "Baška Voda beach.jpg",
    "Eger castle from the minaret.jpg", "Chania old harbour.jpg", "Templom tér.jpg", "Temple of Apollo, Delphi.jpg",
  ];
  const wrong = towns.filter((t) => graveSubject(t));
  check(`településkép a szóhatár-csapdákkal (Tombolo, Grobnik, Grab falu, Gravedona, Sir, Κοίμηση, Τάφρος…) → marad (${wrong.length ? `elvitt: ${wrong.join(", ")}` : "0 elvitt"})`, wrong.length === 0);
  check("sír a fájlcímben → nem lehet a lapon (bármely szint, nyitókép és galéria)",
    townHeroRefusal({ url: "https://upload.wikimedia.org/x/1280px-Tholos_tomb_of_Maleme_04.jpg", title: "Tholos tomb of Maleme 04.jpg", tier: "town" }, "Μάλεμε") !== null
      && townHeroRefusal({ url: "https://x/1280px-Sunrise_in_Maleme.jpg", title: "Sunrise in Maleme.jpg", tier: "town" }, "Μάλεμε") === null);
  const stored = { heroes: [{ url: "https://x/Maleme_church.jpg", title: "Maleme church.jpg", tier: "town" }], gallery: [{ url: "https://x/Sunrise_in_Maleme.jpg", title: "Sunrise in Maleme.jpg", tier: "town" }, { url: "https://x/Tholos_tomb_of_Maleme_01.jpg", title: "Tholos tomb of Maleme 01.jpg", tier: "town" }] } as unknown as { heroes: TownPick[]; gallery: TownPick[] };
  const kept = townHeroesOnly(stored, "Μάλεμε");
  check("tárolt készlet: a sír-kép olvasáskor kiesik a galériából, a többi marad", kept.gallery.length === 1 && kept.gallery[0]!.title === "Sunrise in Maleme.jpg" && kept.heroes.length === 1);
  const tomb = "https://x/1280px-Tholos_tomb_of_Maleme_01.jpg";
  check("tárolt lap: a render-kapu a galéria sír-képét jelöli (régi pass elévül)", townHeroRefusalsOf({ siteData: { city: "Μάλεμε", townGallery: [{ url: tomb, title: "Tholos tomb of Maleme 01.jpg", tier: "town" }] } })[tomb] !== undefined);
  check("render-kapu: a sír-szabály új bélyeg (TOWN_RULE_STAMP ≥ 4 — a tárolt pass újraítélve)", /export const TOWN_RULE_STAMP = [4-9];/.test(src("src/outreach/mockRenderGate.ts")));
  const pick = src("src/media/townPick.ts");
  check("választó: a forrásnál fájlcím és Commons-kategória szerint is kiszűri (bekötve)", /graveSubject\(p\.title\)\) return fail\(/.test(pick) && /graveSubject\(\(p\.categories \?\? \[\]\)/.test(pick) && /BAD_FILE_NAME\.test\(`File:\$\{p\.title\}`\) \|\| graveSubject\(p\.title\)/.test(pick));
  check("bíró: a sír / sírkamra / mauzóleum a „rossz” listán", /sírkamra, kupolasír/.test(src("src/media/townJudge.ts")));
}

// ── ①d another lodging in the title, the coordinate-less namesake (PT launch 12-17: „48 Zambujeira do Mar Hostel” in São Teotónio,
// the Spanish „Sierra salvada.jpg” in the Portuguese Salvada) ──
{
  const lodgings = ["48 Zambujeira do Mar Hostel (25925973514).jpg", "Egerszalók, Saliris Resort, 2.jpg", "Hotel Ondazul.jpg", "Apartmani Ivo, Pag.jpg",
    "Guest house in Tihany.jpg", "Pensão Central.jpg", "Panzió a főtéren.jpg", "Ξενοδοχείο Χανιά.jpg", "Alojamento local na vila.jpg", "Bed and breakfast sign.jpg"];
  const missed = lodgings.filter((t) => !lodgingSubject(t));
  check(`másik szállás a fájlcímben → felismerve (${lodgings.length - missed.length}/${lodgings.length}${missed.length ? `, kimaradt: ${missed.join(", ")}` : ""})`, missed.length === 0);
  const places = ["Vila Nova de Milfontes.jpg", "Hotelska ulica.jpg", "Villa Borghese.jpg", "Casa da Moagem.jpg", "Quinta da Regaleira.jpg", "Hostelling sign.jpg", "Pensionati park.jpg", "Motelnica.jpg"];
  const wrong = places.filter((t) => lodgingSubject(t));
  check(`helynév / szóhatár-csapda (Vila, Villa, Casa, Quinta, Hotelska…) → marad (${wrong.length ? `elvitt: ${wrong.join(", ")}` : "0 elvitt"})`, wrong.length === 0);
  check("másik szállás képe: bármely szinten (a település szintjén is) kiesik",
    townHeroRefusal({ url: "https://x/48_Zambujeira_do_Mar_Hostel.jpg", title: "48 Zambujeira do Mar Hostel (25925973514).jpg", tier: "town", km: 13.9 }, "São Teotónio") !== null);
  check("névrokon: koordináta nélküli környék-kép a fájlcím alapján NEM a település (Sierra salvada ≠ Salvada)",
    townHeroRefusal({ url: "https://x/Sierra_salvada.jpg", title: "Sierra salvada.jpg", tier: "land" }, "Salvada") !== null);
  check("koordinátával a fájlcím továbbra is igazol (távoli látkép a településről)",
    townHeroRefusal({ url: "https://x/Tihany_panorama.jpg", title: "Tihany panorama.jpg", tier: "land", km: 22 }, "Tihany") === null);
  check("render-kapu: az új szabály új bélyeg (TOWN_RULE_STAMP 5 — a tárolt pass újraítélve)", /export const TOWN_RULE_STAMP = 5;/.test(src("src/outreach/mockRenderGate.ts")));
}

// ── ①c v7: the lead's country and the view from a hill (coordinator 11-29: Kamensko → Ohrid, Rakamaz → Zemplén) ──
check("koordináta nélkül a névrokon templom-kategória nem a település (Kamensko ≠ Ohrid)", !namesTownInFile("File:Ohrid - downtown - P1100780.JPG", "Dormition of the Theotokos Kamensko Church | Urban squares in Ohrid", "Kamensko"));
check("a településsel egyező kategória igen (zárójeles megyével is)", namesTownInFile("File:IMG_1.jpg", "Kamensko (Split-Dalmatia County)", "Kamensko"));
check("a fájlcím megnevezi a települést → igen", namesTownInFile("File:Szendrő látképe 2020.jpg", "", "Szendrő"));
check("hegyről készült környékkép (394 m-rel fölötte) → nem nyitókép", hilltopRefusal(93, 487) !== null);
check(`${HILLTOP_RISE_M} m alatt → mehet`, hilltopRefusal(93, 160) === null);
check("ismeretlen magasság → nem tilt", hilltopRefusal(null, 487) === null);
check("síkvidéki településen hegyi CLIP-kép → nem nyitókép", townHillRefusal({ hill: 0.6 }, true) !== null && townHillRefusal({ hill: 0.6 }, false) === null && townHillRefusal({ hill: 0.2 }, true) === null);
{
  const pick = src("src/media/townPick.ts");
  check("választó: a település-szintű kép országa a leadé (bekötve)", /cc && cc !== t\.country\.toUpperCase\(\)/.test(pick));
  check("választó: hegyi kép és hegyről készült kép a bíró elé sem kerül (bekötve)", /!townHillRefusal\(a\.s, flat \?\? null\)/.test(pick) && /hilltopRefusal\(hs\[0\]/.test(pick));
}

// ── ①d v7: a person is no town picture; the gallery shows the town too (coordinator 11-29: Gyula) ──
{
  check("„GyulaTrebitschRapsfeld” → a cím személynév, nem a település", personNamedTitle("GyulaTrebitschRapsfeld", "Gyula") && townHeroRefusal({ url: "https://x/GyulaTrebitschRapsfeld.jpg", tier: "town" }, "Gyula") !== null);
  check("„Várkastély 2011, Gyula, Óváros” → a település", !personNamedTitle("Várkastély 2011, Gyula, Óváros", "Gyula") && townHeroRefusal({ url: "https://x/a.jpg", title: "Várkastély 2011, Gyula, Óváros", tier: "town" }, "Gyula") === null);
  check("„SzabolcsKiss portré” → személynév; „Szabolcs, templom” → a település", personNamedTitle("SzabolcsKiss portré", "Szabolcs") && !personNamedTitle("Szabolcs, templom", "Szabolcs"));
  check("Kálmánháza ékezetesen is (KálmánházaNagy → személynév)", personNamedTitle("KálmánházaNagy", "Kálmánháza") && titleNamesTownAsPlace("Kálmánháza látképe", "Kálmánháza"));
  check("személy-kategória („1985 portrait photographs of men”) → nem településkép", personRefusal("File:x.jpg", "1985 portrait photographs of men | Gyula Trebitsch", "Gyula") !== null && personRefusal("File:Gyula vár.jpg", "Castles in Gyula", "Gyula") === null);
  const g = townHeroesOnly({ heroes: [], gallery: [{ url: "https://x/Doboz_nyugatr%C3%B3l.jpg", title: "Doboz nyugatról nézve 300 m magasból - panoramio.jpg", tier: "land", km: 12.5 }, { url: "https://x/GyulaTrebitschRapsfeld.jpg", title: "GyulaTrebitschRapsfeld.jpg", tier: "town" }, { url: "https://x/Burg.jpg", title: "Burg, See, 2022 Gyula.jpg", tier: "town", km: 0 }] } as unknown as { heroes: TownPick[]; gallery: TownPick[] }, "Gyula");
  check("Gyula galériája: Doboz (12,5 km) és a portré kiesik, a vár marad", g.gallery.length === 1 && g.gallery[0]!.url === "https://x/Burg.jpg");
  check("CLIP személy-tömeg ≥ küszöb (portré a repcemezőn) → ki", townVerdict({ ...good, people: 0.033 }, "town") !== null && townVerdict({ ...good, people: 0.004 }, "town") === null);
  const pick = src("src/media/townPick.ts");
  check("választó: személy-szabály + ember-detektor + galéria-szabály (bekötve)", /personRefusal\(a\.c\.title, a\.c\.cats, t\.city\)/.test(pick) && /const heroPool = await withoutPeople\(good\)/.test(pick) && /const rest = await withoutPeople\(/.test(pick));
  const gate = src("src/outreach/mockRenderGate.ts");
  check("render-kapu: galéria-kép szabálya és ember-detektor (bekötve)", /a helyi kép nem magát a települést mutatja/.test(gate) && /townPictureShowsPerson\(u, b\)/.test(gate) && /townPictureShowsPerson\(heroUrl, heroBytes\)/.test(gate));
}

// ── ①e v7b: the town's own Commons category without a coordinate; another settlement's landscape (blind run 11-29) ──
check("koordináta nélkül: a település saját Commons-kategóriája dönt (Ohrid-templom ≠ Kamensko)", !inTownCategory("Dormition of the Theotokos Kamensko Church | Urban squares in Ohrid", ["Kamensko"]));
check("a település kategóriája / „… in <település>” / „<település> in 2011” → igen", inTownCategory("Gyula", ["Gyula"]) && inTownCategory("Churches in Gyula", ["Gyula"]) && inTownCategory("Gyula in 2011", ["Gyula"]) && !inTownCategory("Gyula Trebitsch", ["Gyula"]));
{
  const pick = src("src/media/townPick.ts");
  check("választó: P373-kategória és másik település nevét viselő / hegyről készült galériakép (bekötve)", /inTownCategory\(a\.c\.cats, townCats\)/.test(pick) && /másik település nevét viseli/.test(pick) && /!\(await namesOtherSettlement\(a\)\)/.test(pick));
}

// ── ② sharing out ──
const P = (i: number): TownPick => ({
  url: `https://upload.wikimedia.org/x/${i}.jpg`, title: `${i}.jpg`, pageUrl: "https://commons.wikimedia.org/x", author: "A", license: "CC BY-SA 4.0",
  tier: "town", score: 1 - i / 100, bucket: "square", heroOk: i < 4,
});
const set: TownPhotoSetRow = {
  country: "HU", cityKey: "teszt", city: "Teszt", version: TOWN_PICK_VERSION, threshold: TOWN_PICK_THRESHOLD, tier: "town", style: "rural",
  heroes: [P(0), P(1), P(2), P(3)], gallery: [P(10), P(11), P(12), P(13), P(14)],
};
const a = shareTownSet(set, 0);
const b = shareTownSet(set, 1);
check("két lead ugyanott → más hero", a.hero?.url !== b.hero?.url);
check("két lead ugyanott → más képsor", JSON.stringify(a.gallery.map((g) => g.url)) !== JSON.stringify(b.gallery.map((g) => g.url)));
check("a hero sosem a saját galériájában", !a.gallery.some((g) => g.url === a.hero?.url) && !b.gallery.some((g) => g.url === b.hero?.url));
check("a galéria legfeljebb 6 kép", a.gallery.length <= 6);
check("a hero viseli a választás bélyegét", a.hero?.pick?.version === TOWN_PICK_VERSION && a.hero?.pick?.threshold === TOWN_PICK_THRESHOLD);
check("településnév utca/házszám nélkül", townName("Mátraderecske Arany János utca 66") === "Mátraderecske" && townKey("Baška Voda") === "baska voda");

// ── ③ the send gate ──
const mock = (sd: unknown) => JSON.stringify({ siteData: sd });
const stamp = { version: TOWN_PICK_VERSION, threshold: TOWN_PICK_THRESHOLD, tier: "town" };
const cur = mock({ photos: [], townPhoto: { url: "u", pick: stamp } });
const old = mock({ photos: [], townPhoto: { url: "u" } });
const few = mock({ photos: [{ url: "o1" }, { url: "o2" }], townGallery: [{ url: "g", pick: stamp }] });
const five = mock({ photos: [1, 2, 3, 4, 5].map((i) => ({ url: `o${i}` })) });
const ok = async (inputs: string, leadPhotos: number, on: boolean): Promise<boolean> =>
  db.transaction().execute(async (trx) => {
    // 0155: the switch is the lead's country row (dispatch_photo_mode) — set inside the rolled-back transaction.
    await sql`update country set dispatch_photo_mode = ${on ? "own_town" : "own"}, dispatch_min_own_photos = 5 where iso2 = 'HU'`.execute(trx);
    const r = await sql<{ ok: boolean }>`
      select ${DISPATCH_PHOTOS_OK_SQL} as ok
        from (select jsonb_build_object('country', 'HU', 'material', jsonb_build_object('placesPhotos', ${leadPhotos}::int)) as raw,
                     null::uuid as scrape_run_id) l,
             (select ${inputs}::jsonb as inputs) a`.execute(trx);
    const v = Boolean(r.rows[0]?.ok);
    throw Object.assign(new Error("rollback"), { v });
  }).catch((e: { v?: boolean }) => Boolean(e.v));
check("KI kapcsolónál a <5 képes ág zárva (aktuális választással is)", !(await ok(cur, 0, false)));
check("BE kapcsolónál a kép nélküli mock aktuális választással mehet", await ok(cur, 0, true));
check("BE kapcsolónál a régi (bélyeg nélküli) településkép nem mehet", !(await ok(old, 0, true)));
check("BE kapcsolónál a kevés képes mock a helyi galéria bélyegével mehet", await ok(few, 2, true));
check("≥5 saját képes lead: a régi szabály (5 kép, nincs településkép) — kapcsolótól függetlenül", (await ok(five, 7, false)) && !(await ok(cur, 7, true)));
check("a kapcsoló az ország sorában él (0155), a régi globális kulcs nincs a kapuban",
  src("src/outreach/mockPhotoGate.ts").includes("dispatch_photo_mode = 'own_town'") && !src("src/outreach/mockPhotoGate.ts").includes("app_setting"));
void MOCK_TOWN_PICK_OK_SQL;

// ── ④ the render gate wiring ──
const gate = src("src/outreach/mockRenderGate.ts");
check("render-kapu: minta csak galéria-/szobahelyen", /SAMPLE_MODULES = new Set\(\["gallery", "rooms"\]\)/.test(gate));
check("render-kapu: jelöletlen minta bukik", /jelöletlen mintakép/.test(gate) && /data-cit-sample/.test(gate));
check("render-kapu: minta a nyitóképen / nyitásban bukik", /mintakép a nyitóképen/.test(gate) && /mintakép a nyitásban/.test(gate));
check("render-kapu: a település-hero a választó szabályával újraítélve", /judgeTownPicture\(await townJudgeBytes\(heroUrl, heroBytes\), town.heroTier \?\? "town", true, \{ proven: isProven\(town, heroUrl\) \}\)/.test(gate) && /proven: await townProvenOf\(/.test(gate) && /\/330px-/.test(gate));
check("render: minden mintakép „MINTA” jelölést kap", /data-cit-sample="1"/.test(src("src/engine/render.ts")) && /T\(data, "MINTA"\)/.test(src("src/engine/render.ts")));
check("csak e-mailes leadért gyűjt", /townHasEmailLeadInNeed/.test(src("src/media/townPhotoSet.ts")) && /hasEmail/.test(src("src/generator/townHero.ts")));

// ── ⑤ the hero crop (brief hr-telepuleskep-minoseg, 2026-11-29: Makarska's crop was the Biokovo rock face) ──
{
  const { heroCropRect, HERO_VIEWS, framedPicture, windowScore, DEFAULT_FOCUS_Y } = await import("../src/media/heroCrop.js");
  const { heroFocusVars } = await import("../src/engine/templateKit.js");
  const sharp = (await import("sharp")).default;
  const [wide, phone] = HERO_VIEWS;
  // a 3:2 picture in the wide desktop band: the full width, ~0.52 of the height (the 118 % box, 9 % above the frame)
  const w0 = heroCropRect(960, 640, wide!, 50, DEFAULT_FOCUS_Y);
  check("vágat: széles sáv = teljes szélesség, a magasság töredéke", w0.width === 960 && w0.height < 400 && w0.top > 0);
  const wBottom = heroCropRect(960, 640, wide!, 50, 100);
  check("vágat: fy=100 a kép aljáig ér (a város a hegy alatt)", wBottom.top + wBottom.height >= 600 && wBottom.top > w0.top);
  const p0 = heroCropRect(960, 640, phone!, 50, 35);
  const pRight = heroCropRect(960, 640, phone!, 100, 35);
  check("vágat: mobil = teljes magasság, keskeny oszlop, fx szerint mozog", p0.height === 640 && p0.width < 320 && pRight.left + pRight.width === 960);
  check("fókusz: a lap CSS-változói (fx és fy)", heroFocusVars({ focusX: 80, focusY: 100 }) === ";--cit-hero-fx:80%;--cit-hero-fy:100%" && heroFocusVars({}) === "" && heroFocusVars({ focusY: 140 }) === "");
  for (const t of ["src/engine/templates/wordmarkGrow.ts", "src/engine/templates/gateOpening.ts", "src/engine/templates/parallax.ts"]) {
    check(`fókusz: ${t.split("/").pop()} a függőleges fókuszt is olvassa`, src(t).includes("var(--cit-hero-fy,35%)") && src(t).includes("heroFocusVars("));
  }
  check("fókusz: a mélység-hero ugyanott vág (--cit-hero-fy)", src("src/engine/depthHero.ts").includes("--cit-hero-fy"));
  check("fókusz: a település-hero a vágatot viszi a lapra", /focusY: t\.focusY/.test(src("src/engine/render.ts")) && /focusY: p\.focusY/.test(src("src/media/townPhotoSet.ts")));
  // window score: the place beats a frame of rock / sky
  const town = S({ town: 0.8, land: 0.1, bad: 0.02 }, { skyfill: 0.9, view: 0.9 });
  const rock = S({ town: 0.1, land: 0.8, bad: 0.02 }, { skyfill: 0.9, view: 0.8 });
  check("vágat-pont: a település a sziklafal előtt (település-kép)", windowScore(town, "town") > windowScore(rock, "town"));
  // a passe-partout: a white margin around a picture
  const inner = await sharp({ create: { width: 360, height: 240, channels: 3, background: { r: 40, g: 110, b: 170 } } }).png().toBuffer();
  const noisy = await sharp(inner).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="360" height="240"><rect x="40" y="40" width="120" height="90" fill="#c84"/><rect x="200" y="120" width="100" height="80" fill="#2a2"/></svg>`) }]).png().toBuffer();
  const framed = await sharp({ create: { width: 400, height: 280, channels: 3, background: "#fff" } }).composite([{ input: noisy, left: 20, top: 20 }]).jpeg().toBuffer();
  check("keret: paszpartus kép → keretezett", await framedPicture(framed));
  check("keret: keret nélküli kép → nem keretezett", !(await framedPicture(await sharp(noisy).jpeg().toBuffer())));
  const pick = src("src/media/townPick.ts");
  check("választó: keretezett kép ki", /framedPicture\(b\)/.test(pick) && /keretezett kép/.test(pick));
  check("választó: a környék ≤ 15 km, a régió ≤ 60 km", /LAND_MAX_KM = 15/.test(pick) && /REGION_MAX_KM = 60/.test(pick) && /km > LAND_MAX_KM/.test(pick) && /km > REGION_MAX_KM/.test(pick));
  check("választó: a bíró a vágatokat kapja + a hely jellegét", /heroCrops\(big, f\.fx, f\.fy\)/.test(pick) && /judgeTownCandidates\(t\.city, t\.country, note, items, style(, \{ proven: provenCall \})?\)/.test(pick));
  const judge = src("src/media/townJudge.ts");
  check("bíró: vágat-szabály + jelleg minden stílusra", /CROP_RULE/.test(judge) && /asztali (vágat|sáv)/.test(judge) && /mobil vágat/.test(judge) && /mediterranean:/.test(judge) && /alpine:/.test(judge) && /urban:/.test(judge) && /rural:/.test(judge));
  check("választó: a verzió marad (a kapu nem állítja meg a várakozó lapokat), a szabály a készletben", /TOWN_PICK_VERSION = 6;/.test(pick) && /rules: TOWN_PICK_RULES/.test(pick));
  const mr = src("src/generator/mockRefresh.ts");
  check("frissítés: a felújított település tervei újraválasztanak, a rossz hero lekerül", /townRepickDue/.test(mr) && /else if \(due\)/.test(mr) && /townRepickDue: undefined/.test(mr) && /alt\.townRepickDue/.test(mr));
  const g = src("scripts/town-photo-gather.mts");
  {
    // ONE TOWN A RUN for the chain's rows waiting for an opening picture (12-25): the first place, the rest in the chain's order,
    // and the gatherer's source ranks are autoDispatch.sourceRankSql's (the house's source floor decides „sendable” in both)
    const ad = src("src/outreach/autoDispatch.ts");
    const kinds = (t: string, re: RegExp): string => (t.match(re)?.[1] ?? "?").replace(/\s+/g, "");
    const kind0 = /= 'requested' then -1\s+when coalesce\(l\.raw->'contactEvidence'->>'kind', ''\) in \(([^)]*)\) then 0/;
    check("lánc: a nyitóképre váró, küldhető forrású lánc-sorok települése futásonként az első helyet kapja, a többi a lánc sorrendjében, ugyanazokkal a forrás-rangokkal, mint a kiküldés",
      /note like 'lánc-utánpótlás: nyitóképre vár%' and \$\{SOURCE_RANK_OF_LEAD\} <= \$\{SOURCE_FLOOR\}/.test(g)
        && /key = 'outreach_source_max_rank'/.test(g) && /SOURCE_MAX_RANK_SETTING = "outreach_source_max_rank"/.test(ad)
        && kinds(g, kind0) === kinds(ad, kind0) && kinds(g, kind0) !== "?"
        && /const inChain = chainIds \? waiting\.filter/.test(g) && /fairOrder\(inChain\)/.test(g)
        && /const todo = \[\.\.\.\(heroWaitTown \? \[heroWaitTown\] : \[\]\)/.test(g));
  }
  check("lánc: --upgrade a várakozó tervek településeit választja újra és jelöli", /--upgrade/.test(g) && /stats->>'rules'/.test(g) && /townRepickDue/.test(g));
  check("lánc: a gyűjtő a MÉRT képszámot nézi (mint a kapu és a fo-cand), a néma kimaradás riaszt", /usablePhotos'->'n'/.test(g) && /usablePhotos'->>'n'/.test(src("src/outreach/mockPhotoGate.ts")) && /RIASZTÁS: a lánc/.test(g));
  // rules 8 (12-05: owner-approved Kaposvár / Debrecen / Szeged / Miskolc plans waited with an empty city set): more town
  // passes when the judge refused all, the town core of the coordinate search competes as the town, the upgrade lane re-picks
  // only an empty set with pictures left unscored
  check("8-as szabály: a bíró után újabb városkép-körök, a magban készült kép a település jelöltje, a frissítő az üres készletet választja újra",
    /TOWN_PICK_RULES = 1[234];/.test(pick) && /calls < budget\(\) && !enough\(\)/.test(pick) && /g\.length < PROVEN_GOOD_MIN \? TOWN_JUDGE_CALLS_GROWN : TOWN_JUDGE_CALLS_MAX \+ Math\.ceil\(want \/ 2\)/.test(pick) && /if \(!unjudgedLeft\(tier\)\)/.test(pick) && /good = await exhaust\("land"\)/.test(pick) && /good = await exhaust\("region"\)/.test(pick) && /<= TOWN_CORE_KM \? \{ \.\.\.c, tier: "town" \}/.test(pick)
      && /await ownTown\(before\)/.test(pick) && /\(rules < 9 && heroes === 0\)/.test(g));
  // 12-13: the judge runs on the subscription, never on API credit (ANTHROPIC_API_KEY billed it until „Credit balance is too low”)
  check("bíró: előfizetésből fut, az API-kulcs kikerül a hívás környezetéből",
    /delete env\.ANTHROPIC_API_KEY;/.test(src("src/media/townJudge.ts")) && /spawn\(CLI, args, \{ cwd, env: judgeEnv\(\)/.test(src("src/media/townJudge.ts")));
  // rules 13 (12-10, owner: a proven picture of the town opens every lead of it; Szeged / Debrecen / Siófok had none)
  {
    const sc = { sign: 0, topKind: "ok", top: "a historic town center", people: 0, topBadP: 0, topBad: "", land: 0.1, town: 0.6, q: 0.8, bucket: "town", x: { sky: 1, view: 0.1, sport: 1, wide: 1, day: 1, facade: 0.2, house: 1, aerial: 0.1, roof: 1, bright: 0.5 } } as unknown as Parameters<typeof townVerdict>[0];
    check("13-as szabály: bizonyított városképnél a homlokzat és a „nem látkép” nem kiesési ok, névtelennél igen",
      townVerdict(sc, "town", 1, { proven: true }) === null && /homlokzat|látkép/.test(townVerdict(sc, "town", 1) ?? ""));
    check("13-as szabály: tartalék képre a bizonyítás nem hat", townVerdict(sc, "land", 1, { proven: true }) !== null);
    check("13-as szabály: forrás a kategóriafa (500-ig, minősítettek elöl) + a Wikipédia-cikkek képei + P18, a bizonyított hősnek nincs plafonja",
      /TOWN_PICK_RULES = 1[34];/.test(pick) && /articlePictures\(net, wd\.it\)/.test(pick) && /off < 500/.test(pick) && /proven: false/.test(pick) && /c: \{ ...a.c, proven: true \}/.test(pick) && /rules < 14 && heroes === 0/.test(g)
        && /h\.proven \|\| !heroBan\.has/.test(src("src/media/townPhotoSet.ts")) && /provenKeys\.has\(u\.file\)/.test(src("src/generator/baseHeroCap.ts")) && /rules < 13/.test(g));
  }
  // rules 11 (12-07, coordinator: more excellent town heroes for the ceiling — the searches' next pages and targeted searches)
  check("11-es szabály: kevés kiváló városképnél a keresések további oldalai és célzott (látkép, légifotó, minősített) keresések, ugyanazzal a mércével",
    /gsroffset: String\(offset\)/.test(pick) && /const moreTown = async/.test(pick) && /tier === "town" && \(await moreTown\(\)\)/.test(pick) && /Valued_images/.test(pick)
      && /if \(upright && ii\.width < HERO_MIN_W\) return fail\("nem fekvő"\)/.test(pick) && /a\.c\.upright === true\) && heroView/.test(pick) && /!a\.c\.upright && a\.c\.tier !== "region"/.test(pick));
  // rules 12 (12-08: 7 of 20 rules 11 heroes bad on a full-size look, 4 with cranes / scaffolding)
  const judgeSrc = src("src/media/townJudge.ts");
  check("12-es szabály: daru / állvány / nagy felirat bárhol a vágatban „rossz”, nagyobb vágatok a bírónak, a régebbi mércével elfogadott hős újra a bíró elé",
    /JUDGE_VERSION = [89]/.test(judgeSrc) && /építési daru, állványzat vagy építkezés BÁRHOL/.test(judgeSrc) && /imageBlock\(c\.crops\.wide, 1152\)/.test(judgeSrc)
      && /const JUDGE_SRC_PX = 1280/.test(pick) && /judgeV: JUDGE_VERSION/.test(pick) && /byTitles\(net, priorOf\("town"\), "town", PRIOR_ORIGIN\)/.test(pick)
      && /const d = big \? await defectScan\(big(, \{ town: [^)]*\})?\)/.test(pick) && /DEFECT_RULE_TOWN/.test(judgeSrc) && /export async function defectScan/.test(judgeSrc) && /LANDSCAPE_RULE/.test(judgeSrc)
      && /markJudged\(entries as never, previous as never/.test(src("scripts/stock-build.mts")) && /\{ landscape: true \}/.test(src("scripts/stock-hero-regions.mts"))
      && /rules < 12 && Number\(r\.stale \?\? 0\) > 0/.test(g) && /before\.filter\(\(h\) => Number\(h\.judgeV \?\? 0\) >= JUDGE_VERSION\)/.test(g));
  // rules 10 (12-06, coordinator: the town picture's ceiling — ⌈live leads / 3⌉ excellent heroes; the island rule on the file's GPS)
  check("10-es szabály: a bíró a K-adik kiválóig megy (K = ⌈élő lead / 3⌉), a frissítő a kevés hősű és a szigeti készletet választja újra; szigeti szabály",
    /const want = Math\.max\(1, Math\.floor\(t\.heroesWant \?\? 1\)\)/.test(pick) && /heroes\.length >= Math\.max\(HEROES_MAX, want\)/.test(pick)
      && /heroesWant: Math\.ceil\(t\.leads \/ 3\)/.test(g) && /heroes < Math\.ceil\(Number\(r\.leads \?\? 0\) \/ 3\)/.test(g) && /islandAt\(Number\(r\.lat\), Number\(r\.lon\)\) !== null/.test(g)
      && /islandAt\(a\.c\.lat, a\.c\.lon\) !== townIsland/.test(pick) && /lat: \+a\.c\.lat\.toFixed\(5\)/.test(pick));
  // rules 9 (12-06, coordinator: every scored town picture is judged before a town stays empty; a crop the judge blamed is
  // tried at another focus point once — the judge's bar unchanged)
  check("9-es szabály: a vágatot hibáztató „gyenge” más fókusszal még egyszer a bíró elé, egyszer; a vágat-ok felismerése",
    /cropBlamed\(a\.verdict\.reason\)/.test(pick) && /a\.altTried = true/.test(pick) && /heroFocusAlternative\(big, a\.c\.tier, a\.focus\)/.test(pick)
      && cropBlamed("A mobil és a sáv vágatban viszont az előtér uralja a képet") && !cropBlamed("szürke, párás, fakó kép") && !cropBlamed("sima erdő részlete"));
  // 12-05 (coordinator: „vágat-szabállyal frissítve 0/6” every round): reserved places before the just-in-time towns, the
  // towns of owner-approved plans held for an opening picture first, one join key (an OR made it time out on prod)
  // 12-17 (coordinator: „miért 0 készült PT-re?”): the reserved upgrades took the whole budget, 11 of 12 runs made 0 new
  // towns — the first JIT_RESERVED waiting towns go BEFORE the reserved upgrades, the new market's (< NEW_MARKET_SETS sets) first
  check("frissítő sáv: 3 új település fix helye a frissítések előtt, új piac elöl, a frissítések fix helye a többi új előtt, elöl a nyitóképre váró jóváhagyott tervek városa, egy join-kulcs",
    /const jitNow = inBudget\(\) \? todo\.slice\(0, JIT_RESERVED\) : \[\];\njit = jitNow\.length;\nawait inParallel\(jitNow, \(t\) => marked\(t\.country, t\.city, \(\) => pickTown\(t\)\)\);\nawait inParallel\(inBudget\(\) \? upgrades\.slice\(0, UPGRADE_RESERVED\) : \[\], \(u\) => marked\(u\.country, u\.city, \(\) => upgradeOne\(u\)\)\);\nawait inParallel\(todo\.slice\(jit\)/.test(g)
      && /const JIT_RESERVED = [1-9];/.test(g) && /const NEW_MARKET_SETS = 30;/.test(g)
      && /\[\.\.\.ordered\.filter\(\(t\) => newMarket\(t\.country\)\), \.\.\.ordered\.filter\(\(t\) => !newMarket\(t\.country\)\)\]/.test(g) && /Number\(b\.blocked \?\? 0\) - Number\(a\.blocked \?\? 0\)/.test(g)
      && !/\n\s+or \(jsonb_array_length\(tps\.heroes\) = 0 and/.test(g));
  // 12-17 (coordinator — PT: no town finished 14:40–19:00): a town the hard cap killed early in the run goes last next run
  // (in-flight mark next to the skip file); towns run in parallel (the time is the judge's answer); the 1 req/s services
  // reserve their slot before sleeping, so parallel towns never wake for the same moment
  check("időkorlát-ölte település a sor végére, települések párhuzamosan, 1 kérés/mp foglalt réssel",
    /inflight\.json/.test(g) && /if \(into >= STRIKE_STARTED_WITHIN_S\) continue;/.test(g) && /todo\.sort\(\(a, b\) => strikesOf\(a\.country, a\.city\) - strikesOf\(b\.country, b\.city\)\)/.test(g)
      && /upgrades\.sort\(\(a, b\) => strikesOf/.test(g) && /delete inflight\.strikes\[key\]/.test(g) && /Number\(val\("--parallel"\) \?\? 2\)/.test(g)
      && /slot\.last = at;/.test(pick) && !/lastGeocode = Date\.now\(\)|lastTopo = Date\.now\(\)/.test(pick));
  // 12-18 (PT: 7 struck towns, none finished — Vila Nova de Milfontes 27 leads: alone 1957 s, beside another town > 2700 s):
  // the town with exactly one strike and the most waiting leads runs FIRST in the next run, ALONE; a second strike sends it last as before
  check("egyszer kifutott település a következő kör elején egyedül, a második kifutás után a sor végére",
    /const solo = todo\.filter\(\(t\) => strikesOf\(t\.country, t\.city\) === 1\)\.sort\(\(a, b\) => b\.leads - a\.leads\)\[0\];/.test(g) && /await marked\(solo\.country, solo\.city, \(\) => pickTown\(solo\)\);\n\}\nconst inBudget = /.test(g)
      && g.indexOf("const solo = ") < g.indexOf("const jitNow = "));
  // 12-18 (coordinator — VNM 28 leads: 0 heroes on prod, 1 on dev, the same pick): a „none” town with ≥ 10 set-aside leads is
  // judged ONCE more the next day (stats.noneRetry); a town whose current set has a hero keeps none of its leads aside
  check("hős nélküli nagy település másnap egyszer újra (≥10 félretett lead, ≥20 óra, noneRetry-jel), hőssel bíró település leadjei vissza",
    /const NONE_RETRY_MIN_LEADS = 10;/.test(g) && /const NONE_RETRY_AFTER_H = 20;/.test(g) && /!s\.h && !s\.retried && s\.age >= NONE_RETRY_AFTER_H/.test(g)
      && /stats: \{ \.\.\.picked\.stats, noneRetry:/.test(g) && /stats \? 'noneRetry'/.test(g)
      && /if \(t\.retry\) for \(const id of t\.ids\) skipLines\.delete\(id\);/.test(g) && /if \(!t\.retry\) for \(const id of t\.ids\) setAside/.test(g)
      && /if \(f\[3\] === REASON_NONE && current\.has\(k\) && !noHero\.has\(k\)\)/.test(g)
      && g.indexOf("await marked(noneRetry.country") < g.indexOf("const solo = "));
  // 12-17 (telepkép, Moura: the focus search 2/3 of the judge stage, measured again for every candidate of a killed town):
  // the focus and the thumbnail embedding are cached by bytes, the model / code / labels in the key
  check("fókuszpont és bélyegkép-CLIP gyorstárban a bájtok szerint (modell, kód, címkék a kulcsban)",
    /const f = await measureFocus\(buf, tier\);/.test(src("src/media/heroCrop.ts")) && /clipCodeKey\(\)/.test(src("src/media/heroCrop.ts")) && /townPickLabels\.json/.test(src("src/media/heroCrop.ts"))
      && /const emb = await clipImageEmbeddingCached\(b\);/.test(pick) && /export async function clipImageEmbeddingCached/.test(src("src/media/photoKind.ts")));
  check("forrás-kiesés ≠ „nincs jó kép”: nem mentődik, nem tesz félre", /sourceError/.test(pick) && /r\.stats\.sourceError/.test(g) && /r\.stats\.sourceError\) return null/.test(src("src/media/townPhotoSet.ts")) && /if \(cc\) countryMemo\.set/.test(pick));
}

// 12-05 (telepkep.log: Commons' „cirrussearch-too-busy-error” dropped about half the towns of every run): a BUSY MediaWiki
// answer (200 with an error object) is asked again with a back-off; a real error answer stays one request and a source error
{
  const realFetch = globalThis.fetch;
  setBusyBackoffForTest(0);
  try {
    let calls = 0;
    const busy = JSON.stringify({ error: { code: "cirrussearch-too-busy-error" } });
    globalThis.fetch = (async () => new Response(++calls <= 2 ? busy : JSON.stringify({ query: { pages: {} } }), { status: 200 })) as typeof fetch;
    const a = await townPickJsonForTest("https://commons.wikimedia.org/w/api.php?x");
    calls = 0;
    globalThis.fetch = (async () => (calls++, new Response(busy, { status: 200 }))) as typeof fetch;
    const b = await townPickJsonForTest("https://commons.wikimedia.org/w/api.php?x");
    const busyCalls = calls;
    calls = 0;
    globalThis.fetch = (async () => (calls++, new Response(JSON.stringify({ error: { code: "badvalue" } }), { status: 200 }))) as typeof fetch;
    const c = await townPickJsonForTest("https://commons.wikimedia.org/w/api.php?x");
    check("forrás „túl elfoglalt”: újrapróba visszalépéssel, a valódi hibaüzenet egy kérés marad",
      a.answer != null && !a.stats.sourceError
        && b.answer === null && busyCalls === BUSY_RETRIES + 1 && /too-busy/.test(b.stats.sourceError ?? "")
        && c.answer === null && calls === 1 && /badvalue/.test(c.stats.sourceError ?? ""));
  } finally {
    globalThis.fetch = realFetch;
    setBusyBackoffForTest(4000);
  }
}

await db.destroy();
if (failed) {
  console.error(`\n❌ town-photo-check: ${failed} ellenőrzés elbukott`);
  process.exit(1);
}
console.log("\n✅ town-photo-check: a településkép-szabály, a szétosztás, a kapcsolós küldési kapu és a minta-szabály rendben.");
