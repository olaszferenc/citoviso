// gate-runner: land-blocking — kiküldési minőség: tengeri / tavi / szigeti tárkép csak a part közelében, a saját tavánál, a saját szigetén (minőség-koordinátor 2026-12-06)
// THE WATER RULE OF THE LIBRARY PICTURE (12-06, quality coordinator — QA on the owner's page: a sea-like sunset on a Balaton lead,
// the crowded Kasjuni beach of Split on Trilj in the inland Cetina valley, the Zadar waterfront on island houses, the Balaton
// sailing picture on Hegymagas under the Szent György-hegy). Proves, without DB or network:
//   ① the shore map (engine/shore.ts on shoreData.json): the known places' distance from the sea / the lake, their island;
//   ② the picture's water (stock.libraryWater): a coast picture is a sea picture with its island, a Balaton picture a Balaton
//      picture, an upland picture with a large water share far from every shore (a river) no claim, a dry one no claim;
//   ③ the rule (stock.shoreRefusal → baseHeroInReach / stockHeroOutOfReach): coastal / inland / lake / island / other-lake cases;
//   ③b the supply count's reason (baseHeroStamp: ban / cap / shore / island, the lead's island);
//   ④ the wiring: the base hero's pool and the render gate read it, the waiting plans meet it (BARREN_RULES), the build
//      measures the water share (scripts/stock-water.mts).
//
//   npx tsx scripts/shore-check.mts
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { SiteData } from "../src/engine/recipe.js";
import { islandAt, lakeShoreKm, nearestLake, seaKm, seaMapCovers, shoreMapLoaded } from "../src/engine/shore.js";
import { BALATON_LAKE_KEY, LAKE_LEAD_MAX_KM, libraryWater, SEA_LEAD_MAX_KM, shoreRefusal, stockHeroOutOfReach, type StockEntry } from "../src/engine/stock.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let fails = 0;
function check(name: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`); // i18n-exempt: operator log
  if (!ok) fails++;
}

// ── ① the map ──
check("a part-térkép betöltve", shoreMapLoaded());
const P = {
  trilj: [43.6196, 16.7127],
  veliIz: [44.0473, 15.1098],
  kukljica: [44.0349, 15.2495],
  zadar: [44.115, 15.227],
  split: [43.508, 16.44],
  makarska: [43.296, 17.018],
  bast: [43.3417, 17.0217],
  hegymagas: [46.8352, 17.4327],
  gyorok: [46.7655, 17.3456],
  fuzfo: [47.0576, 18.0288],
  fokajar: [47.0167, 18.2167],
  velence: [47.24, 18.65],
  eger: [47.9025, 20.3772],
} as const satisfies Record<string, readonly [number, number]>;
const km = (p: readonly [number, number]): number => seaKm(p[0], p[1]);
check("Trilj (Cetina-völgy) messze a tengertől", km(P.trilj) > 10, km(P.trilj).toFixed(1));
check("Split, Makarska, Zadar a parton", [P.split, P.makarska, P.zadar].every((p) => km(p) < 1));
check("Bast (a Biokovo alatt) a hátországban", km(P.bast) > SEA_LEAD_MAX_KM, km(P.bast).toFixed(1));
const iz = islandAt(...P.veliIz);
const ugljan = islandAt(...P.kukljica);
check("Veli Iž szigeten, Kukljica szigeten, két külön sziget", !!iz && !!ugljan && iz !== ugljan);
check("Zadar és Split a szárazföldön", islandAt(...P.zadar) === null && islandAt(...P.split) === null);
const bal = (p: readonly [number, number]): number => lakeShoreKm(p[0], p[1], BALATON_LAKE_KEY);
check("Balatongyörök és Balatonfűzfő a Balaton partján", bal(P.gyorok) <= LAKE_LEAD_MAX_KM && bal(P.fuzfo) <= LAKE_LEAD_MAX_KM);
check("Hegymagas és Balatonfőkajár nem a parton", bal(P.hegymagas) > LAKE_LEAD_MAX_KM && bal(P.fokajar) > LAKE_LEAD_MAX_KM, `${bal(P.hegymagas).toFixed(1)} / ${bal(P.fokajar).toFixed(1)}`);
check("Velence a Velencei-tónál, nem a Balatonnál", nearestLake(...P.velence, 3)?.name === "Velencei-tó" && bal(P.velence) > 20);
check("Eger: se tenger, se nagy tó", !Number.isFinite(km(P.eger)) && nearestLake(...P.eger, 10) === null);

// ── ② the picture's water ──
const E = (o: Partial<StockEntry> & Pick<StockEntry, "file" | "category">): StockEntry => ({ md5: "x", dhash: "0", sourceDhash: "0", ...o }) as StockEntry;
const kasjuni = E({ file: "landscape-coast/t-kasjuni.jpg", category: "landscape-coast", region: "HR-central-dalmatia", lat: 43.497, lon: 16.47, waterShare: 0.3 });
const zadarView = E({ file: "landscape-coast/t-zadar.jpg", category: "landscape-coast", region: "HR-north-dalmatia", lat: 44.117, lon: 15.235, waterShare: 0.47 });
const izView = E({ file: "landscape-coast/t-iz.jpg", category: "landscape-coast", region: "HR-north-islands", lat: 44.05, lon: 15.11, waterShare: 0.4 });
const boglar = E({ file: "landscape-balaton/t-boglar.jpg", category: "landscape-balaton", region: "HU-balaton", lat: 46.7797, lon: 17.6483, waterShare: 0.47 });
const zagoraRiver = E({ file: "landscape-upland/t-river.jpg", category: "landscape-upland", region: "HR-zagora", lat: 43.75, lon: 16.7, waterShare: 0.76 });
const zagoraHill = E({ file: "landscape-upland/t-hill.jpg", category: "landscape-upland", region: "HR-zagora", lat: 43.75, lon: 16.7, waterShare: 0.02 });
const velenceLake = E({ file: "landscape-plain/t-velence.jpg", category: "landscape-plain", region: "HU-mezofold", lat: 47.225, lon: 18.62, waterShare: 0.5 });
check("strandkép = tengeri, szárazföldi", JSON.stringify(libraryWater(kasjuni)) === JSON.stringify({ kind: "sea", island: null }));
check("Iž-kép = tengeri, a saját szigetével", libraryWater(izView)?.kind === "sea" && (libraryWater(izView) as { island: string | null }).island === iz);
check("balatoni kép = Balaton", JSON.stringify(libraryWater(boglar)) === JSON.stringify({ kind: "lake", lake: BALATON_LAKE_KEY }));
check("vizes hegyvidéki kép messze minden parttól (folyó) = nincs igény", libraryWater(zagoraRiver) === null);
check("száraz hegyvidéki kép = nincs víz", libraryWater(zagoraHill) === null);
check("vizes alföldi kép a Velencei-tónál = Velencei-tó (a víz-arány dönt, nem a fajta)", libraryWater(velenceLake)?.kind === "lake" && (libraryWater(velenceLake) as { lake: string }).lake !== BALATON_LAKE_KEY);

// ── ③ the rule ──
const lead = (p: readonly [number, number], city = "", country = "HR"): SiteData => ({ geo: { lat: p[0], lon: p[1] }, place: { city, country }, country }) as unknown as SiteData;
check("parti lead (Split) kapja a strandképet", shoreRefusal(lead(P.split, "Split"), kasjuni) === null);
check("belső lead (Trilj) NEM kapja a strandképet", /tengeri kép/.test(shoreRefusal(lead(P.trilj, "Trilj"), kasjuni) ?? ""), shoreRefusal(lead(P.trilj, "Trilj"), kasjuni) ?? "");
check("hátországi lead (Bast) NEM kapja a strandképet", shoreRefusal(lead(P.bast, "Bast"), kasjuni) !== null);
check("szigeti lead (Veli Iž) NEM kapja a zadari látképet", /szigeti lead/.test(shoreRefusal(lead(P.veliIz, "Veli Iž"), zadarView) ?? ""));
check("szigeti lead (Kukljica) NEM kapja az Iž-képet", shoreRefusal(lead(P.kukljica, "Kukljica"), izView) !== null);
check("szigeti lead (Veli Iž) kapja a saját szigete képét", shoreRefusal(lead(P.veliIz, "Veli Iž"), izView) === null);
check("szárazföldi parti lead (Zadar) NEM kapja a szigeti képet", /szigeten készült/.test(shoreRefusal(lead(P.zadar, "Zadar"), izView) ?? ""));
check("tóparti lead (Balatongyörök) kapja a balatoni képet", shoreRefusal(lead(P.gyorok, "Balatongyörök", "HU"), boglar) === null);
check("nem tóparti lead (Hegymagas) NEM kapja a balatoni képet", /tavi kép \(Balaton\)/.test(shoreRefusal(lead(P.hegymagas, "Hegymagas", "HU"), boglar) ?? ""));
check("más tó leadje (Velence) NEM kapja a balatoni képet", shoreRefusal(lead(P.velence, "Velence", "HU"), boglar) !== null);
check("tengeri lead NEM kapja a balatoni képet és fordítva", shoreRefusal(lead(P.split, "Split"), boglar) !== null && shoreRefusal(lead(P.gyorok, "Balatongyörök", "HU"), kasjuni) !== null);
check("száraz kép belső leadnél: a víz-szabály nem szól bele", shoreRefusal(lead(P.trilj, "Trilj"), zagoraHill) === null);
check("koordináta nélküli lead: vizes tárkép soha", shoreRefusal({ geo: undefined } as unknown as SiteData, kasjuni) !== null);
// 12-15 (GR, Kalyves on the beach measured „far from the sea”): the sea map holds the Adriatic only — beyond its box the sea
// distance and the island are unknown, not far: the unit + distance decide; a covered picture or a lake picture keeps its rule
const kalyves: readonly [number, number] = [35.4495, 24.1846];
const balos = E({ file: "landscape-coast/t-balos.jpg", category: "landscape-coast", region: "GR-crete-west", lat: 35.58, lon: 23.59, waterShare: 0.61 });
check("a tengertérkép lefedi Splitet, Triljt, Veli Ižt, nem fedi le Krétát", [P.split, P.trilj, P.veliIz].every((p) => seaMapCovers(...p)) && !seaMapCovers(...kalyves));
check("lefedetlen parti lead (Kalyves, Kréta) kapja a saját tájegysége tengeri képét", shoreRefusal(lead(kalyves, "Kalyves", "GR"), balos) === null, shoreRefusal(lead(kalyves, "Kalyves", "GR"), balos) ?? "");
check("lefedetlen lead (Kalyves) NEM kapja a lefedett (horvát) strandképet", shoreRefusal(lead(kalyves, "Kalyves", "GR"), kasjuni) !== null);
check("lefedetlen lead tó-szabálya marad (Eger NEM kapja a balatoni képet)", !seaMapCovers(...P.eger) && shoreRefusal(lead(P.eger, "Eger", "HU"), boglar) !== null);
check("a render-kapu oka megnevezi a víz-szabályt", /tengeri kép/.test(stockHeroOutOfReach("/assets/stock/landscape-coast/landscape-coast-ccd33347968.jpg", lead(P.trilj, "Trilj")) ?? "") || !readFileSync(path.join(ROOT, "public/assets/stock/manifest.json"), "utf8").includes("ccd33347968"));

const src = (f: string): string => readFileSync(path.join(ROOT, f), "utf8");
// ── ③b the supply count's reason (baseHeroCap.baseHeroStamp — coordinator 12-06: ban / cap / shore / island, per unit and island) ──
{
  const { baseHeroStamp } = await import("../src/generator/baseHeroCap.js");
  const { baseHeroPool } = await import("../src/engine/stock.js");
  const L = (p: readonly [number, number], city: string, country = "HR"): SiteData => ({ geo: { lat: p[0], lon: p[1] }, place: { city, country }, country, stockSeed: "s", photos: [] }) as unknown as SiteData;
  const metk = L([43.054, 17.649], "Metković");
  if (baseHeroPool(metk, undefined, { ignoreShore: true }).length) {
    const st = baseHeroStamp(metk);
    check("belső lead, a tájegység csak tengeri képpel: vár, oka „shore”, a tájegységgel", st.baseHeroWaitWhy === "shore" && st.baseHeroWait === "HR-south-dalmatia" && !st.baseHeroWaitIsland, JSON.stringify(st));
  }
  const losinj = L([44.531, 14.468], "Mali Lošinj");
  if (baseHeroPool(losinj, undefined, { ignoreShore: true }).length && !baseHeroPool(losinj).length) {
    const st = baseHeroStamp(losinj);
    check("szigeti lead, a tájegység képe más szigetről: vár, oka „island”, a saját szigetével", st.baseHeroWaitWhy === "island" && st.baseHeroWaitIsland === islandAt(44.531, 14.468), JSON.stringify(st));
  }
  const hm = L(P.hegymagas, "Hegymagas", "HU");
  if (baseHeroPool(hm, undefined, { ignoreShore: true }).length) check("nem tóparti lead (Hegymagas): vár, oka „shore”", baseHeroStamp(hm).baseHeroWaitWhy === "shore");
  // 12-08 (rules 12: the hero judge + the defect scan left no Balaton landscape): a coast lead on the Dubrovnik riviera
  const split = L([42.6451, 18.0922], "Dubrovnik");
  const pool = baseHeroPool(split);
  check("a parti lead (Dubrovnik) medencéje nem üres (a ban/cap próba alapja)", pool.length > 0);
  if (pool.length) {
    const all = pool.map((e) => e.file);
    check("minden kép a tulaj elutasítása: oka „ban”", baseHeroStamp({ ...split, baseHeroBan: all, baseHeroRefused: all } as SiteData).baseHeroWaitWhy === "ban");
    check("minden kép a plafon: oka „cap”", baseHeroStamp({ ...split, baseHeroBan: all } as SiteData).baseHeroWaitWhy === "cap");
  }
  {
    // 12-07 (quality coordinator): a lead whose unit has no picture by any rule (here: a point far from every library place)
    // waits with the reason „none” — the gatherer's first target; before, it carried no stamp and the supply count missed it
    const far = L([60.17, 24.94], "Helsinki", "FI");
    if (!baseHeroPool(far, undefined, { ignoreBan: true, ignoreShore: true }).length) {
      const st = baseHeroStamp(far);
      check("kép nélküli tájegység: vár, oka „none”", st.baseHeroWaitWhy === "none" && !!st.baseHeroWait, JSON.stringify(st));
    }
    // …and a page on an own photo below the opening bar with no town picture counts the same (the 153 „nincs nyitókép: a saját
    // képek a mérce alatt” rows)
    const dim = { ...far, photos: [{ url: "https://example.org/a.jpg", alt: "", provenance: "portal" }], ownHeroBelowBar: true } as unknown as SiteData;
    if (!baseHeroPool(dim, undefined, { ignoreBan: true, ignoreShore: true }).length) check("mérce alatti saját kép, se település-, se tájkép: vár, oka „none”", baseHeroStamp(dim).baseHeroWaitWhy === "none", JSON.stringify(baseHeroStamp(dim)));
  }
  // a library picture opens (Siófok: the Balaton unit) → its file, no wait
  check("a nyitó terv bélyegén nincs várakozás", (() => { const st = baseHeroStamp(L([44.363, 15.531], "Lovinac") /* rules 12: a judge-passed CC0 view; the Balaton has none now */); return !!st.baseHeroFile && st.baseHeroWaitWhy === undefined; })());
  const cap = src("src/generator/baseHeroCap.ts");
  check("a kínálat-bontás tájegység × ok × sziget (libraryHeroWaitBreakdown), az óránkénti napló is írja", /export async function libraryHeroWaitBreakdown/.test(cap) && /detail = await libraryHeroWaitBreakdown\(\)/.test(cap) && /libraryHeroWaitBreakdown\(\)/.test(src("scripts/library-hero-cap.mts")));
  check("a render a tulaj-elutasítást külön adja (baseHeroRefused), a tárolt adat nem viszi", /baseHeroRefused: banRefused/.test(cap) && /baseHeroRefused: _r/.test(cap));
}

// ── ④ the wiring ──
const stock = src("src/engine/stock.ts");
check("baseHeroInReach a víz-szabállyal kezd (a településkép is alá esik)", /export function baseHeroInReach[\s\S]{0,600}if \(!opts\.ignoreShore && shoreRefusal\(d, e\)\) return false;[\s\S]{0,200}if \(e\.town\)/.test(stock));
check("stockHeroOutOfReach megnevezi a víz-szabály okát", /const shore = shoreRefusal\(sd, e\);\s*if \(shore\) return shore;/.test(stock));
check("a várakozó tervek újranézése a víz-szabállyal (BARREN_RULES ≥ 8)", Number(/export const BARREN_RULES = (\d+);/.exec(src("src/generator/mockRefresh.ts"))?.[1] ?? 0) >= 8);
check("a tár-építés méri a víz-arányt (stock-water.markWater)", /markWater\(/.test(src("scripts/stock-build.mts")));
const manifest = JSON.parse(src("public/assets/stock/manifest.json")) as { images: StockEntry[] };
const unmeasured = manifest.images.filter((e) => e.category.startsWith("landscape-") && e.waterShare == null);
check("minden tájképnek van víz-aránya a manifestben", unmeasured.length === 0, unmeasured.slice(0, 3).map((e) => e.file).join(", "));

if (fails) {
  console.error(`✗ shore-check: ${fails} hiba`); // i18n-exempt: operator log
  process.exit(1);
}
console.log("✓ shore-check: minden rendben"); // i18n-exempt: operator log
