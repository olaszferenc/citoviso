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
import { hilltopRefusal, HILLTOP_RISE_M, inTownCategory, namesTownInFile, personRefusal, townHillRefusal, townVerdict, TOWN_PICK_THRESHOLD, TOWN_PICK_VERSION, type TownPick, type TownScores } from "../src/media/townPick.js";
import { shareTownSet, townKey, townName, type TownPhotoSetRow } from "../src/media/townPhotoSet.js";
import { DISPATCH_PHOTOS_OK_SQL, MOCK_TOWN_PICK_OK_SQL } from "../src/outreach/mockPhotoGate.js";
import { personNamedTitle, titleNamesTownAsPlace, townHeroesOnly, townHeroRefusal, TOWN_HERO_LAND_MAX_KM } from "../src/media/townCurated.js";
import { townHeroRefusalsOf } from "../src/outreach/mockRenderGate.js";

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
  check("render-kapu: a régi „pass” elévül, ha a nyitókép nem a település (bekötve)", /\(g\.townHeroRule \?\? 0\) < TOWN_RULE_STAMP && Object\.keys\(townHeroRefusalsOf\(inputs\)\)\.length/.test(gate) && /notTown: townHeroRefusalsOf\(a\.inputs\)/.test(gate));
  check("választó: a bíró elé csak a települést mutató kép kerül (bekötve)", /heroSized\(a\)[^\n]*!townHeroRefusal\(/.test(src("src/media/townPick.ts")));
  check("lánc: újraosztáskor csak a települést mutató kép léphet nyitóképnek (bekötve)", /const next = pickFrom\(fresh\) \?\? pickFrom\(sd\.townGallery\)/.test(src("src/generator/chainSupply.ts")));
  check("tár olvasása bekötve (townHeroesOnly)", /townHeroesOnly\(stored, stored\.city\)/.test(src("src/media/townPhotoSet.ts")));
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
check("render-kapu: a település-hero a választó szabályával újraítélve", /judgeTownPicture\(await townJudgeBytes\(heroUrl, heroBytes\), town.heroTier \?\? "town", true\)/.test(gate) && /\/330px-/.test(gate));
check("render: minden mintakép „MINTA” jelölést kap", /data-cit-sample="1"/.test(src("src/engine/render.ts")) && /T\(data, "MINTA"\)/.test(src("src/engine/render.ts")));
check("csak e-mailes leadért gyűjt", /townHasEmailLeadInNeed/.test(src("src/media/townPhotoSet.ts")) && /hasEmail/.test(src("src/generator/townHero.ts")));

// ── ⑤ the chain step reads what the chain passes (coordinator 2026-11-29: „0 település” every run) ──
{
  const g = src("scripts/town-photo-gather.mts");
  const pick = src("src/media/townPick.ts");
  check("lánc: a gyűjtő a MÉRT képszámot nézi (mint a kapu és a fo-cand), a néma kimaradás riaszt", /usablePhotos'->'n'/.test(g) && /usablePhotos'->>'n'/.test(src("src/outreach/mockPhotoGate.ts")) && /RIASZTÁS: a lánc/.test(g));
  check("forrás-kiesés ≠ „nincs jó kép”: nem mentődik, nem tesz félre", /sourceError/.test(pick) && /r\.stats\.sourceError/.test(g) && /r\.stats\.sourceError\) return null/.test(src("src/media/townPhotoSet.ts")) && /if \(cc\) countryMemo\.set/.test(pick));
}

await db.destroy();
if (failed) {
  console.error(`\n❌ town-photo-check: ${failed} ellenőrzés elbukott`);
  process.exit(1);
}
console.log("\n✅ town-photo-check: a településkép-szabály, a szétosztás, a kapcsolós küldési kapu és a minta-szabály rendben.");
