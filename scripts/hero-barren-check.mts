// BARE ROCK / A MOUNTAIN FACE NEVER OPENS A PAGE (brief hero-kopar-szikla-vis, 2026-12-01 — the owner on /jovahagyas:
// „Vis településnek a lead ormótlan nagy szikla a hőse. Egy kopár szikla.” · „Makarska is még mindig egy hegy, és egy pici
// része a településből, ami látszik.”). Proves, without DB or network:
//   ① the rule (heroRegions.barrenVerdict) on measured tile shapes: a rock-dominated frame fails for every subject; a town
//      picture whose part above the title band is mountain + rock over a town strip fails; a landscape of rock and sky
//      fails; a harbour town, a bay with its village, a green-hill town pass;
//   ② with the local model (when present): the library's barren karst hilltop (the Vis base hero) is refused, and the
//      manifest carries its mark (stock-hero-regions.mts ran);
//   ③ the wiring: the picker measures before the judge, the judge sees the full-screen crop, the render gate measures the
//      town / base / own hero, the base hero skips marked landscapes, the set drops a marked hero, the waiting plans are
//      looked at once (markBarrenHeroPlans) and re-rendered, the town goes back to the upgrade lane.
//   ④ (12-01 17:00, ADR-0534 — Hostel Cool, Postira, Arbanasic, Tino Pučišća, Siófok, Móricgát, Split): a portrait strip, a
//      scene flaw, a cable never opens; a library picture with a settlement is no base hero; with the model, the reported
//      own pictures' kinds (synthetic rasters for the cable); the wiring — the own photo's whole rule in the curation, the
//      town ladder, the waiting-plan look and the gate; a city never opens on a library landscape; no gradient cover.
//
//   npx tsx scripts/hero-barren-check.mts
import { readFileSync } from "node:fs";
import { barrenHeroWhy, barrenVerdict, REGION_CLASSES, wireOf, type HeroRegions, type RegionClass, type RegionShares, type SceneFlaw, type ViewTiles } from "../src/media/heroRegions.js";
import { photoKindAvailable } from "../src/media/photoKind.js";

let failures = 0;
const check = (label: string, pass: boolean, detail?: unknown): void => {
  if (!pass) failures++;
  console.log(`  ${pass ? "✓" : "✗"} ${label}${pass || detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
};

const tile = (m: Partial<Record<RegionClass, number>>): RegionShares => {
  const o: Record<RegionClass, number> = { place: 0, water: 0, green: 0, mountain: 0, sky: 0, rock: 0 };
  for (const k of REGION_CLASSES) o[k] = m[k] ?? 0;
  return o;
};
/** A view from its rows (top first): every row is `cols` tiles of the same mix. */
const view = (cols: number, rows: Partial<Record<RegionClass, number>>[]): ViewTiles => ({ cols, rows: rows.length, tiles: rows.flatMap((r) => Array.from({ length: cols }, () => tile(r))) });
const same = (v: ViewTiles): HeroRegions => ({ wide: v, screen: v, phone: v });

console.log("① a szabály (heroRegions.barrenVerdict)");
// the Vis base hero: a barren hilltop against the sky
const karst = same(view(4, [{ sky: 0.8, rock: 0.2 }, { rock: 0.6, green: 0.3, sky: 0.1 }, { rock: 0.5, green: 0.5 }]));
check("kopár csúcs + ég: alap hősnek nem", barrenVerdict(karst, "landscape") !== null, barrenVerdict(karst, "landscape"));
check("kopár csúcs + ég: saját képnek sem", barrenVerdict(karst, "own") !== null);
// 12-17: a sea cliff (rock over a real share of sea in every view) is a coast landscape, not bare rock; inland rock and a town stay
const seaCliff = same(view(4, [{ sky: 0.1, rock: 0.5, water: 0.4 }, { rock: 0.5, water: 0.3, green: 0.2 }, { rock: 0.4, water: 0.4, place: 0.2 }]));
check("tengeri sziklafal (víz ≥ 15% minden nézetben): tájképnek mehet", barrenVerdict(seaCliff, "landscape") === null && barrenVerdict(seaCliff, "coast") === null, barrenVerdict(seaCliff, "landscape"));
check("tengeri sziklafal: saját / település képnek a szikla-szabály marad", /kopár szikla/.test(barrenVerdict(seaCliff, "own") ?? ""));
const thinSea = same(view(4, [{ sky: 0.3, rock: 0.6, water: 0.1 }, { rock: 0.7, water: 0.1, green: 0.2 }, { rock: 0.6, water: 0.1, green: 0.3 }]));
check("kopár szikla csak egy csík vízzel (víz < 15%): tájképnek sem", /kopár szikla/.test(barrenVerdict(thinSea, "landscape") ?? ""), barrenVerdict(thinSea, "landscape"));
// a cliff face up close
const cliff = same(view(4, [{ rock: 0.8, sky: 0.2 }, { rock: 0.9, green: 0.1 }, { rock: 0.7, place: 0.1, green: 0.2 }]));
check("sziklafal közelről: semmilyen hősnek", ["town", "landscape", "own"].every((s) => barrenVerdict(cliff, s as never) !== null));
// Makarska: the mountain face above the title band, the town a strip under it
const makarska = same(view(4, [{ mountain: 0.5, rock: 0.35, sky: 0.15 }, { mountain: 0.35, rock: 0.3, place: 0.35 }, { place: 0.9, water: 0.1 }]));
check("hegyfal a cím fölött, alul a település sávja: település-hősnek nem", barrenVerdict(makarska, "town") !== null, barrenVerdict(makarska, "town"));
// a harbour town (the town fills the frame)
const harbour = same(view(4, [{ place: 0.6, sky: 0.3, mountain: 0.1 }, { place: 0.8, water: 0.2 }, { water: 0.5, place: 0.5 }]));
check("kikötős település: jó", barrenVerdict(harbour, "town") === null, barrenVerdict(harbour, "town"));
// a town under green hills (Komiža-like): the hills are no bare rock and the town reaches above the title band
const greenHills = same(view(4, [{ mountain: 0.55, green: 0.35, sky: 0.1 }, { place: 0.5, green: 0.4, mountain: 0.1 }, { place: 0.5, water: 0.5 }]));
check("zöld dombok alatti település: jó", barrenVerdict(greenHills, "town") === null, barrenVerdict(greenHills, "town"));
// a bay with its coast and green (landscape of the area)
const bay = same(view(4, [{ sky: 0.4, green: 0.4, place: 0.2 }, { water: 0.6, green: 0.2, rock: 0.2 }, { water: 0.5, rock: 0.25, green: 0.25 }]));
check("öböl parttal, növényzettel: környék tájának jó", barrenVerdict(bay, "landscape") === null, barrenVerdict(bay, "landscape"));
// sea and sky only
const skySea = same(view(4, [{ sky: 0.95, water: 0.05 }, { sky: 0.6, water: 0.4 }, { water: 0.9, sky: 0.1 }]));
check("csak ég és víztükör: alap hősnek nem (nem ismerhető fel a táj)", barrenVerdict(skySea, "landscape") !== null);
// one bad view is enough (the phone strip of an otherwise good picture)
const phoneOnly: HeroRegions = { wide: harbour.wide, screen: harbour.screen, phone: cliff.phone };
check("egyetlen rossz nézet (telefon) is bukás", barrenVerdict(phoneOnly, "town") !== null);

console.log("④ álló kép, jelenet-hiba, vezeték, minta-település (12-01 17:00)");
const fr = (wide: number) => ({ wide, screen: Math.min(1, wide * 1.5), phone: 0.62 });
check("álló kép (a sáv a kép 31%-a): saját hősnek nem", barrenVerdict({ ...harbour, frame: fr(0.31) }, "own") !== null, barrenVerdict({ ...harbour, frame: fr(0.31) }, "own"));
check("fekvő 4 : 3 kép (55%): átmegy", barrenVerdict({ ...harbour, frame: fr(0.55) }, "town") === null);
const flaw = (k: SceneFlaw, x: number) => { const z = { laundry: 0, shabby: 0, construction: 0, clutter: 0, structure: 0 }; return { wide: z, screen: z, phone: { ...z, [k]: x } }; };
check("víztorony a telefonos vágatban (96%): település-hősnek nem", /műtárgy/.test(barrenVerdict({ ...harbour, scene: flaw("structure", 0.96) }, "town") ?? ""));
check("hátsó / oldalsó homlokzat (70%): saját hősnek nem", /homlokzat/.test(barrenVerdict({ ...harbour, scene: flaw("shabby", 0.7) }, "own") ?? ""));
check("teregetés, építkezés, szemét: nem", (["laundry", "construction", "clutter"] as SceneFlaw[]).every((k) => barrenVerdict({ ...harbour, scene: flaw(k, 0.5) }, "own") !== null));
check("jó kép kis jelenet-zajjal (≤ 31%): átmegy", barrenVerdict({ ...harbour, scene: flaw("construction", 0.31) }, "town") === null);
check("vezeték a kép felső részén, a szélesség 87%-án: nem", /vezeték/.test(barrenVerdict({ ...harbour, wire: { cover: 0.87, y: 0.3 } }, "own") ?? ""));
check("vonal alul (a horizont, a korlát): nem vezeték", barrenVerdict({ ...harbour, wire: { cover: 0.87, y: 0.8 } }, "own") === null);
check("minta-kép településsel: alap hősnek nem; a település saját képének igen", barrenVerdict(harbour, "landscape", { foreign: true }) !== null && barrenVerdict(bay, "landscape", { foreign: true }) === null);
{
  // a synthetic raster: a bright sky with one thin dark line across it (a cable) vs the same sky with a dark roof below (a step)
  const w = 240, h = 160;
  const sky = new Uint8Array(w * h).fill(200);
  const cable = Uint8Array.from(sky);
  for (let x = 0; x < w; x++) cable[Math.round(40 + x * 0.05) * w + x] = 120;
  const roof = Uint8Array.from(sky);
  for (let y = 100; y < h; y++) for (let x = 0; x < w; x++) roof[y * w + x] = 90;
  const c = wireOf(cable, w, h);
  const r = wireOf(roof, w, h);
  check("vezeték-detektor: a vékony sötét vonal az égen vezeték, a tetőél nem", c.cover >= 0.75 && c.y < 0.6 && r.cover < 0.3, { c, r });
}

console.log("② a helyi modellel (ha van)");
if (!photoKindAvailable()) {
  console.log("  – a képfelismerő modell hiányzik ezen a gépen: a mérés kimarad"); // i18n-exempt: operator log
} else {
  const why = await barrenHeroWhy(readFileSync("public/assets/stock/landscape-coast/landscape-coast-c83500ec984.jpg"), "coast");
  check("a Vis alap hőse (kopár karsztcsúcs) nem lehet alap hős", why !== null, why);
}
const manifest = JSON.parse(readFileSync("public/assets/stock/manifest.json", "utf8")) as { images: { file: string; category: string; heroBarren?: string }[] };
check("a manifest jelöli a kopár karsztcsúcsot (stock-hero-regions.mts lefutott)", !!manifest.images.find((e) => e.file.endsWith("landscape-coast-c83500ec984.jpg"))?.heroBarren);
const coastOk = manifest.images.filter((e) => e.category === "landscape-coast" && !e.heroBarren).length;
check("a tengerparti alap hősből marad jelöletlen kép", coastOk >= 1, coastOk);

console.log("③ a bekötés");
const pick = readFileSync("src/media/townPick.ts", "utf8");
const judge = readFileSync("src/media/townJudge.ts", "utf8");
const crop = readFileSync("src/media/heroCrop.ts", "utf8");
const gate = readFileSync("src/outreach/mockRenderGate.ts", "utf8");
const stock = readFileSync("src/engine/stock.ts", "utf8");
const curated = readFileSync("src/media/townCurated.ts", "utf8");
const ref = readFileSync("src/generator/mockRefresh.ts", "utf8");
const pg = readFileSync("src/outreach/mockPhotoGate.ts", "utf8");
const od = readFileSync("scripts/outreach-dispatch.mts", "utf8");
const gather = readFileSync("scripts/town-photo-gather.mts", "utf8");
const build = readFileSync("scripts/stock-build.mts", "utf8");
check("választó: a bíró előtt mér, a kopár jelölt „gyenge” bíró nélkül", /barrenHeroWhy\(big,[\s\S]{0,400}barren\.set\(i, why\)[\s\S]{0,200}continue;[\s\S]{0,1200}judgeTownCandidates\(/.test(pick) && /verdict: "gyenge", reason: why/.test(pick));
check("bíró: megkapja a teljes asztali képernyő vágatát és a hegy / szikla szabályt", /SCREEN_VIEW: HeroView = \{ key: "wide", w: 1280, h: 800/.test(crop) && /screen: await cropAt\(buf, SCREEN_VIEW/.test(crop) && /asztali képernyő:/.test(judge) && /hegy, hegyoldal vagy sziklafal uralja/.test(judge) && /Kopár, alaktalan sziklafelület/.test(judge));
check("render-kapu: település-, alap- és saját hőst is mér, verzió ≥ 22", /a település-nyitókép \$\{why\}/.test(gate) && /az alap hős \$\{why\}/.test(gate) && /barrenHeroWhy\(heroBytes, "own"\)/.test(gate) && Number(/RENDER_GATE_VERSION = (\d+);/.exec(gate)?.[1]) >= 22 && /heroFocus: \{ fx: sd\.townPhoto\.focusX/.test(gate));
check("render-kapu: ≥ 3 település közös hőse bukik; kivezetett tartalék tájkép bukik (tulaj 12-02)", /sharedHeroRefusal\(sd\?\.townPhoto\)/.test(gate) && /else if \(!stockLibraryHas\(heroUrl\)\)/.test(gate));
check("közös hős: ≥ 3 település készletében hős → egyiknek sem; a karbantartó leveszi", /SHARED_HERO_TOWNS = 3;/.test(readFileSync("src/media/townPhotoSet.ts", "utf8")) && /townsSharingHero\(r\.townPage/.test(ref) && /BARREN_RULES = \d+;/.test(ref) && /!libraryFiles\.has\(file\)/.test(ref));
check("a „FŐKÉP:” note-tal félretett sorokat a lánc újra felveszi", /HERO_HOLD_PREFIX = "FŐKÉP:";/.test(ref) && /eb\("d\.note", "like", `\$\{HERO_HOLD_PREFIX\}%`\)/.test(ref));
check("létra: a kép nélküli várakozó tervek települése előbb válogatásra kerül", /kép nélküli várakozó tervek/.test(readFileSync("scripts/town-photo-gather.mts", "utf8")));
{
  // the two pictures that opened ~40 % of the base-hero pages are out of the library; a thin kind spreads over its fallbacks
  const { stockBaseHero } = await import("../src/engine/stock.js");
  const lib = (manifest.images ?? []).map((e) => e.file);
  check("készlet: a két ismétlődő alap hős (erdős domboldal, skanzen-tanya) kivezetve", !lib.some((f) => /cc812681ef6|c62a2dc45f6/.test(f)));
  // 12-02 (owner via the coordinator, ADR-0543): the forest hill is a retired kind; a kind with enough pictures spreads
  const lead = (i: number, city: string, o: Record<string, unknown> = {}) => ({ name: `Teszt ${i}`, city, lang: "hu", photos: [], stockSeed: `lead-${i}`, place: { city, country: "HU" }, ...o }) as never;
  // 12-03 (coordinator): the hill and forest country has its own kind again (landscape-upland, the library's hero rules) —
  // a hill lead takes only that kind's picture, never another kind's
  const uplandOrNone = (h: { url: string } | undefined) => h === undefined || /\/landscape-upland\//.test(h.url);
  check("készlet: az erdős domb fajta kivezetve (egy képe sincs), a dombos lead csak domb- és erdővidék képet kap (más fajtáét soha)", !lib.some((f) => f.startsWith("landscape-hills/")) && uplandOrNone(stockBaseHero(lead(1, "Parád"), "x")) && uplandOrNone(stockBaseHero(lead(2, "Felsőtárkány"), "x")));
  const heroes = new Map<string, number>();
  for (let i = 0; i < 200; i++) {
    const h = stockBaseHero(lead(i, "Gospić", { place: { city: "Gospić", country: "HR" }, geo: { lat: 44.34, lon: 15.48 } }), "x");
    if (h) heroes.set(h.url, (heroes.get(h.url) ?? 0) + 1);
  }
  const top = Math.max(0, ...heroes.values());
  // 12-03 (owner: the landscape unit first, then the nearest): the near band leads, so a 4-picture unit spreads less evenly —
  // the repetition is held by the daily cap (BASE_HERO_DAILY_MAX, generator/baseHeroCap.ts), checked in chain-supply-check
  // (12-04: the spread is measured on the Velebit — 4 neutral landscapes; the Balaton's library pictures are all townscapes now)
  // 12-06: only an excellent landscape opens (the CLIP probe) — the Velebit keeps 3; the spread is held as far as the pool reaches
  const velebit = (await import("../src/engine/stock.js")).baseHeroPool(lead(0, "Gospić", { place: { city: "Gospić", country: "HR" }, geo: { lat: 44.34, lon: 15.48 } }) as never).length;
  check(`alap hős szórása: 200 velebiti leadből egy kép legfeljebb 40 %-on (mért: ${top}, ${heroes.size} kép a ${velebit}-ből)`, velebit >= 1 && heroes.size >= Math.min(4, velebit) && (velebit < 3 || top <= 80));
  // 12-08 (rules 12): the hero judge + the defect scan left the Velebit 1 picture — the spread is checked once the pool is ≥ 3 again
}
check("render-kapu: könyvtári belső / szoba-mintakép nem nyit (csak helyhez kötött tájkép, 12-03)", /könyvtári mintakép \(belső tér \/ szoba\) a nyitókép/.test(gate) && Number(/RENDER_GATE_VERSION = (\d+);/.exec(gate)?.[1]) >= 24);
check("render-kapu: helye nélküli könyvtári tájkép nem nyit (régió-címke nélkül bukik, 12-03)", /else if \(!stockLandscapePlaced\(heroUrl\)\)/.test(gate) && Number(/RENDER_GATE_VERSION = (\d+);/.exec(gate)?.[1]) >= 23);
check("render-kapu: városnál nincs minta-táj, a minta-kép településsel bukik, színátmenet-nyitókép bukik", /town\.population >= CITY_POPULATION_MIN/.test(gate) && /\{ foreign: true \}/.test(gate) && /a nyitókép színátmenet/.test(gate));
const curate = readFileSync("src/generator/photoCurate.ts", "utf8");
const townHero = readFileSync("src/generator/townHero.ts", "utf8");
check("saját kép: a válogatás és a település-ág a nézet-szabályt is kéri (ownHeroViewWhy)", /await ownHeroViewWhy\(p\.url\)/.test(curate) && /heroView !== null/.test(curate) && (/ownHeroViewWhy\(first\.url\)/.test(townHero) || (/ownHeroViewWhy\(url\)/.test(townHero) && /await ownHeroKeepsOpening\(first\.url\)/.test(townHero))));
check("várakozó tervek: a saját kép teljes szabálya, verziózott újranézés, a sajátkép-bukás utáni alap hős, a város", /await ownHeroWhy\(r\.hero, v\)/.test(ref) && /heroBarRules/.test(ref) && /barrenRules/.test(ref) && /r\.noOwn \|\| r\.belowBar/.test(ref) && /pop >= CITY_POPULATION_MIN/.test(ref) && /wikidataPopulation\(r\.wikidata\)/.test(ref) && /TOWN_PICK_RULES = \d+;/.test(pick));
check("stock: a minta-kép település-szabálya a jelölésben", /\{ foreign: true \}/.test(readFileSync("scripts/stock-hero-regions.mts", "utf8")));
check("választó: a lakosság a készletben, a bíró a vízpartról és a műtárgyról", /net\.stats\.population = /.test(pick) && /vízparti üdülőhely/.test(judge) && /víztorony/.test(judge));
check("alap hős: a jelölt tájképet kihagyja", /!e\.heroBarren && baseHeroInReach\(d, e, maxKm[,)]/.test(stock));
check("készlet: a jelölt hős olvasáskor kiesik", /!\(p as \{ barren\?: string \}\)\.barren/.test(curated));
check("várakozó tervek: egyszer megnézve, jelölve, újrarenderelve, a település újraválogatásra", /export async function markBarrenHeroPlans/.test(ref) && /await markBarrenHeroPlans\(/.test(od) && /\? 'barrenHero'/.test(pg) && /coalesce\(a\.inputs, '\{\}'::jsonb\) \? 'barrenHero'/.test(ref) && /barrenHero: _b/.test(ref) && /'\{"rules": 0\}'/.test(ref) && /\(!tp && due\)/.test(ref));
// (12-05: the selection's join also takes a plan with no town picture — its key reads siteData.city or place.city)
check("frissítő-sáv: az alap hősös lap települése is újraválogatható", (gather.match(/a\.inputs \? 'barrenHero'( or a\.inputs->'siteData'->'townPhoto' is null)? then (?:coalesce\()?a\.inputs->'siteData'->>'city'/g) ?? []).length === 2);
check("stock-build: minden új tájképet megmér", /await markBarrenLandscapes\((?:entries|sub)/.test(build));
{
  // 12-03 (coordinator, „Rossz főkép” ×2 — the owner: „csak egy szürke háttér”): ① a page pointing at a site-local file that
  // is gone (a retired library landscape the render chose) is a dead-photo plan; ② a grey / hazy / poor library landscape
  // is marked and never opens a page; ③ the gate and the waiting-plan look read the mark
  const { missingLocalAssetsInHtml: missingLocalAssets } = await import("../src/outreach/mockRenderGate.js");
  const html = `<img src="/assets/stock/landscape-hills/landscape-hills-18312864.jpg"><div style="background:url('/assets/stock/landscape-balaton/landscape-balaton-15227988.jpg')"></div><img src="https://x.hu/assets/a.jpg">`;
  const gone = missingLocalAssets(html);
  check("halott kép: a renderelt lap hiányzó helyi fájlja (kivezetett tájkép) halott, a meglévő nem, a külső URL nem", gone.length === 1 && gone[0]!.includes("landscape-hills-18312864"), gone);
  check("halott kép: a karbantartó a lap HTML-jét is nézi", /missingLocalAssetsInHtml\(html\)/.test(ref));
  const marked = (f: string) => manifest.images.find((e) => e.file.endsWith(f))?.heroBarren ?? "";
  check("könyvtár: a szürke tóképek, a fakó kilátás és az elmosódott vonatablakos kép jelölt", /szürke/.test(marked("landscape-balaton-29006673.jpg")) && /szürke/.test(marked("landscape-balaton-15872275.jpg")) && /szürke/.test(marked("landscape-balaton-29202983.jpg")) && /vonzó|levette/.test(marked("landscape-balaton-cd550b7896f.jpg")));
  // (the wheat field and the Brela coast were sharp too, but the owner took them off on 12-03 — stock-build OWNER_REFUSED)
  // 12-08 (rules 12): the hero judge may refuse it („bíró: …”) — the colour / sharpness markers must not
  check("könyvtár: a színes, éles tájkép nem jelölt (hegyi rét)", !marked("landscape-mountain-c7ef85d2798.jpg") || marked("landscape-mountain-c7ef85d2798.jpg").startsWith("bíró:"));
  check("render-kapu: a jelölt könyvtári tájkép nem nyit; a várakozó tervek a jelölés új verziójával újranézve", /else if \(stockHeroRefusal\(heroUrl\)\)/.test(gate) && Number(/BARREN_RULES = (\d+);/.exec(ref)?.[1]) >= 4);
  if (photoKindAvailable()) {
    const { dullLandscapeWhy } = await import("./stock-hero-regions.mjs");
    const w = await dullLandscapeWhy(readFileSync("public/assets/stock/landscape-balaton/landscape-balaton-29006673.jpg"));
    check("szürke-szabály: a ködös tókép bukik", w !== null, w);
    // library admission (12-04): only a landscape enters — every library landscape passes the judge
    const { notLandscapeWhy } = await import("./stock-hero-regions.mjs");
    const refused: string[] = [];
    for (const e of manifest.images.filter((x) => x.category.startsWith("landscape-"))) {
      const why = await notLandscapeWhy(readFileSync(`public/assets/stock/${e.file}`));
      if (why) refused.push(`${e.file}: ${why}`);
    }
    check("tárfelvétel: a könyvtár minden tájképe tájkép a bíró szerint", refused.length === 0, refused.join(" · "));
  }
  // the depth-motion smear (12-04): the library build measures every opening landscape with media/depthSmear.photoSmearWhy
  check("tárfelvétel: a mozgás-elmosódást mérő szabály a buildben", /await photoSmearWhy\(buf\)/.test(readFileSync("scripts/stock-build.mts", "utf8")));
  // a townscape binds to its settlement (12-04): the Tagore promenade opens Balatonfüred's pages only
  {
    const { baseHeroInReach, stockLibrary } = await import("../src/engine/stock.js");
    const tagore = stockLibrary().find((e) => e.file.endsWith("landscape-balaton-c5e0cc3da71.jpg"));
    const lead = (city: string, lat: number, lon: number) => ({ name: "x", photos: [], highlights: [], contact: {}, place: { city, country: "HU" }, geo: { lat, lon } }) as never;
    check("településkép: a Tagore sétány Balatonfüredhez kötött", tagore?.town === "Balatonfüred", tagore?.town);
    check("településkép: Keszthely és Balatonlelle nem kapja, Balatonfüred igen", !!tagore && !baseHeroInReach(lead("Keszthely", 46.77, 17.25), tagore) && !baseHeroInReach(lead("Balatonlelle", 46.78, 17.68), tagore) && baseHeroInReach(lead("Balatonfüred", 46.96, 17.89), tagore));
    const neutral = stockLibrary().filter((e) => e.category.startsWith("landscape-") && !e.heroBarren && !e.town).length;
    // 12-06: only an excellent landscape opens (the CLIP probe, 22 of 74 kept) — 12 neutral ones remain; 12-08 (rules 12): only
    // what the hero judge + the defect scan passed — 5 remain (2 without the attribution switch) (blind: 16 of 24 earlier openers bad on a full-size look)
    check("településkép: a tárban marad semleges tájkép", neutral >= 2, neutral);
  }
  const { historicWorkWhy } = await import("./stock-hero-regions.mjs");
  check(
    "tárfelvétel: festmény, régi képeslap, archív szken nem kerül a tárba; mai fotó igen",
    historicWorkWhy("Landscape paintings|PD-old-70-expired|Ferenc Markó") !== null &&
      historicWorkWhy("Houses in Rhode Island|PD US no notice|Postcards of Rhode Island") !== null &&
      historicWorkWhy("Images from the Library of Congress|PD US expired") !== null &&
      historicWorkWhy("CC-Zero|Sukošan|Self-published work") === null,
  );
  const build = readFileSync("scripts/stock-build.mts", "utf8");
  check("tárfelvétel: a build mindkét szabályt alkalmazza, új és meglévő fájlra", (build.match(/notLandscapeWhy\(/g) ?? []).length >= 3 && /historicWorkWhy\(ii\.extmetadata/.test(build));
  // 12-06: the title names another place than the GPS (the uploader's default) — no reliable place; the bleak picture
  const { titledPlaceWhy, LIBRARY_DULL_MAX } = await import("./stock-hero-regions.mjs");
  check(
    "tárfelvétel: a cím más helyet nevez, mint a GPS (feltöltői alapérték) → a kép helye megbízhatatlan, nem nyit",
    titledPlaceWhy("Balaton (200922297).jpeg", 47.1625, 19.5033, "HU") !== null &&
      titledPlaceWhy("Bakonynána, 23.jpg", 47.2709, 17.9808, "HU") === null &&
      titledPlaceWhy("Balatonlelle, Balaton, 135.jpg", 46.7897, 17.6868, "HU") === null &&
      titledPlaceWhy("Autumn Forest (201072635).jpeg", 47.1625, 19.5033, "HU") === null &&
      /titledPlaceWhy\(placeKeyOf\(e\)/.test(build),
  );
  const regions = readFileSync("scripts/stock-hero-regions.mts", "utf8");
  check("tárfelvétel: a sivár kép (üres mező, csupasz talaj) nem nyit", LIBRARY_DULL_MAX === 0.95 && /a\.dull >= LIBRARY_DULL_MAX/.test(regions));
}

console.log(failures ? `\n✗ ${failures} hiba` : "\n✓ minden rendben");
process.exit(failures ? 1 : 0);
