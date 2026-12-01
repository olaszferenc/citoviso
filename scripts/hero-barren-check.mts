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
//
//   npx tsx scripts/hero-barren-check.mts
import { readFileSync } from "node:fs";
import { barrenHeroWhy, barrenVerdict, REGION_CLASSES, type HeroRegions, type RegionClass, type RegionShares, type ViewTiles } from "../src/media/heroRegions.js";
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
check("render-kapu: település-, alap- és saját hőst is mér, verzió 21", /a település-nyitókép \$\{why\}/.test(gate) && /az alap hős \$\{why\}/.test(gate) && /barrenHeroWhy\(heroBytes, "own"\)/.test(gate) && /RENDER_GATE_VERSION = 21;/.test(gate) && /heroFocus: \{ fx: sd\.townPhoto\.focusX/.test(gate));
check("alap hős: a jelölt tájképet kihagyja", /filter\(\(e\) => !e\.heroBarren\)/.test(stock));
check("készlet: a jelölt hős olvasáskor kiesik", /!\(p as \{ barren\?: string \}\)\.barren/.test(curated));
check("várakozó tervek: egyszer megnézve, jelölve, újrarenderelve, a település újraválogatásra", /export async function markBarrenHeroPlans/.test(ref) && /await markBarrenHeroPlans\(/.test(od) && /\? 'barrenHero'/.test(pg) && /coalesce\(a\.inputs, '\{\}'::jsonb\) \? 'barrenHero'/.test(ref) && /barrenHero: _b/.test(ref) && /'\{"rules": 0\}'/.test(ref) && /\(!tp && due\)/.test(ref));
check("frissítő-sáv: az alap hősös lap települése is újraválogatható", (gather.match(/a\.inputs \? 'barrenHero' then a\.inputs->'siteData'->>'city'/g) ?? []).length === 2);
check("stock-build: minden új tájképet megmér", /await markBarrenLandscapes\(entries/.test(build));

console.log(failures ? `\n✗ ${failures} hiba` : "\n✓ minden rendben");
process.exit(failures ? 1 : 0);
