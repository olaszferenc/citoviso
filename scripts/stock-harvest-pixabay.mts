// THE PIXABAY FALLBACK OF THE LANDSCAPE LIBRARY HARVEST (12-10, Production coordinator — brief nyitokep-utanpotlas-20261210:
// 1286 plans waited „nyitóképre vár”, the library held 5 openable landscapes; the Commons CC0 / PD harvest yields ~1 of 40).
// Coordinator ruling 12-08 23:00: Pixabay ON with the existing key, the 1280 px the API gives is enough (the ≥ 1600 px was a
// coordinator rule, not the owner's). Everything else is the Commons harvester's (scripts/stock-harvest-unit.mts):
//   ① THE PLACE: Pixabay has no GPS. A picture is placed only by its own tags — a settlement of the country (the country
//      lexicon, src/countryLexicon/settlements) or a named landmark (LANDMARKS) — and only when every named place lies in ONE
//      landscape unit (engine/landscapeUnit), the tags name the country (or a landmark of it) and no other country. No place,
//      two units, a foreign country: never taken (an unknown place is a far place).
//   ② the picture rules: a landscape (notLandscapeWhy), no close-up (closeUpWhy), no library flaw (libraryFlawWhy), not dull
//      (dullLandscapeWhy), excellent (notExcellentWhy — the CLIP probe), not barren / foreign (barrenHeroWhy), the water rule
//      (engine/stock.shoreRefusal against the unit's waiting leads, when given), then the hero judge + the defect scan (crane,
//      watermark, tower, lettering, wires — townJudge, the library's own bar, stock-hero-regions.markJudged).
//   ③ the survivors go to scripts/stock-harvest-pixabay.json (key „pixabay:<id>” → country, place, category, unit), which
//      stock-build.mts fetches and gates again (licence branch „Pixabay Content License”: no credit line owed).
// Per unit the harvest stops at its target: ceil(waiting / 3) openable pictures (LIBRARY_HERO_LIVE_MAX = 3 live plans per
// picture), minus the unit's openable library pictures. A unit that cannot be filled is reported with its count and reason.
//
//   nice npx tsx scripts/stock-harvest-pixabay.mts --wait <wait.json: { unit: n }> --out <dir> [--units HU-balaton,…]
//        [--leads <wait-units.json>] [--max-per-unit 150] [--picks scripts/stock-harvest-pixabay.json]
//
// The key: ~/.config/citoviso/pixabay (line „api_key: …”) or PIXABAY_KEY. API answers are cached in <dir>/api/ for 24 h
// (the Pixabay API terms ask for the cache); verdicts in <dir>/verdicts.json (a picture is never judged twice).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { shoreRefusal } from "../src/engine/stock.js";
import { LANDSCAPE_UNITS, landscapeUnitAt } from "../src/engine/landscapeUnit.js";
import { barrenHeroWhy } from "../src/media/heroRegions.js";
import { photoKindAvailable } from "../src/media/photoKind.js";
import { closeUpWhy, dullLandscapeWhy, libraryFlawWhy, notExcellentWhy, nearestSettlement, notLandscapeWhy, TONE_FIX_WHY, toneFix, townscapeMass } from "./stock-hero-regions.mjs";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const outDir = arg("--out");
const waitFile = arg("--wait");
if (!outDir || !waitFile) {
  console.error("használat: --wait <wait.json> --out <mappa> [--units …] [--leads …] [--max-per-unit n] [--picks …]"); // i18n-exempt: operator log
  process.exit(2);
}
const picksFile = arg("--picks") ?? "scripts/stock-harvest-pixabay.json";
const maxPerUnit = Number(arg("--max-per-unit") ?? 150);
const onlyUnits = new Set((arg("--units") ?? "").split(",").filter(Boolean));
// --api-cache <dir>: one API cache shared by parallel per-unit runs (12-10, coordinator: every unit at once)
const apiDir = arg("--api-cache") ?? path.join(outDir, "api");
mkdirSync(apiDir, { recursive: true });
mkdirSync(outDir, { recursive: true }); // 12-17: with --api-cache elsewhere the out dir was never made (the first verdict write died)

function pixabayKey(): string {
  if (process.env.PIXABAY_KEY) return process.env.PIXABAY_KEY.trim();
  const f = path.join(homedir(), ".config/citoviso/pixabay");
  const m = existsSync(f) ? /^api_key:\s*(\S+)/m.exec(readFileSync(f, "utf8")) : null;
  if (!m) throw new Error("nincs Pixabay-kulcs (~/.config/citoviso/pixabay „api_key:” sor vagy PIXABAY_KEY)");
  return m[1]!;
}
const KEY = pixabayKey();

const KIND_CATEGORY: Record<string, string> = { plain: "landscape-plain", hill: "landscape-upland", coast: "landscape-coast", mountain: "landscape-mountain", lake: "landscape-balaton" };
import { fold } from "./pixabay-place.mjs";

import { gazetteer, placeOf, type Hit, type Placed } from "./pixabay-place.mjs";

// ── THE API (cached 24 h, ≤ 100 requests / minute) ───────────────────────────────────────────────────────────────────
let lastCall = 0;
async function search(q: string, page = 1): Promise<{ totalHits: number; hits: Hit[] }> {
  const url = `https://pixabay.com/api/?key=${KEY}&q=${encodeURIComponent(q)}&image_type=photo&orientation=horizontal&min_width=1280&safesearch=true&per_page=200&page=${page}`;
  const cache = path.join(apiDir, createHash("sha1").update(`${q}|${page}`).digest("hex") + ".json");
  if (existsSync(cache) && Date.now() - statSync(cache).mtimeMs < 24 * 3600_000) return JSON.parse(readFileSync(cache, "utf8"));
  for (let n = 0; n < 6; n++) {
    const wait = lastCall + 700 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCall = Date.now();
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (res.status === 429) {
        await new Promise((r) => setTimeout(r, 30_000 * (n + 1)));
        continue;
      }
      if (res.status === 400) return { totalHits: 0, hits: [] }; // a page past the end
      if (!res.ok) throw new Error(String(res.status));
      const j = (await res.json()) as { totalHits: number; hits: Hit[] };
      writeFileSync(cache, JSON.stringify({ totalHits: j.totalHits, hits: j.hits }));
      return j;
    } catch {
      await new Promise((r) => setTimeout(r, 5_000 * (n + 1)));
    }
  }
  console.error(`Pixabay: nem válaszol: ${q}`); // i18n-exempt: operator log
  return { totalHits: 0, hits: [] };
}

// ── THE UNITS AND THEIR TARGETS ──────────────────────────────────────────────────────────────────────────────────────
const waiting = JSON.parse(readFileSync(waitFile, "utf8")) as Record<string, number>;
const manifest = JSON.parse(readFileSync("public/assets/stock/manifest.json", "utf8")).images as { region?: string; heroBarren?: string; category: string }[];
const openable = new Map<string, number>();
for (const e of manifest) if (e.category.startsWith("landscape-") && !e.heroBarren && e.region) openable.set(e.region, (openable.get(e.region) ?? 0) + 1);
const prevPicks: Record<string, { unit: string }> = existsSync(picksFile) ? JSON.parse(readFileSync(picksFile, "utf8")) : {};
const picked = new Map<string, number>();
for (const p of Object.values(prevPicks)) picked.set(p.unit, (picked.get(p.unit) ?? 0) + 1);
const units = Object.entries(waiting)
  .filter(([u]) => /^[A-Z]{2}-/.test(u) && gazetteer.has(u.slice(0, 2)) && (!onlyUnits.size || onlyUnits.has(u)))
  .sort((a, b) => b[1] - a[1]);
const leadsFile = arg("--leads");
const leads: { u: string; lat: number; lon: number }[] = leadsFile
  ? (JSON.parse(readFileSync(leadsFile, "utf8")) as { u: string; lat: number | null; lon: number | null }[]).filter((r) => r.lat != null && r.lon != null).map((r) => ({ u: r.u, lat: Number(r.lat), lon: Number(r.lon) }))
  : [];

// Scene words per unit kind (Pixabay tags are mostly English); SCENES_ANY for every unit (spa towns, parks, a town panorama).
const SCENES: Record<string, readonly string[]> = {
  lake: ["lake", "lakeshore", "pier", "reeds", "sailboat", "beach", "panorama"],
  coast: ["sea", "bay", "harbor", "coast", "old town", "beach", "panorama"],
  hill: ["hills", "vineyard", "valley", "panorama"],
  mountain: ["mountains", "valley", "panorama"],
  plain: ["river", "field", "panorama"],
};
const SCENES_ANY: readonly string[] = ["thermal bath", "spa", "park", "aerial"];

// ① search: per unit its landmarks, its name and its settlements; every hit is placed by its own tags (a hit found under one
// unit's query may belong to another — it joins that unit's pool)
const pool = new Map<string, Map<number, { h: Hit; p: Placed }>>();
const refusedPlace = new Map<string, number>();
const seen = new Set<number>();
for (const [unit] of units) {
  const cc = unit.slice(0, 2);
  const def = (LANDSCAPE_UNITS[cc] ?? []).find((u) => u.key === unit);
  const g = gazetteer.get(cc)!;
  const queries = new Set<string>();
  for (const [n, at] of g) if (landscapeUnitAt(at[0], at[1], cc)?.key === unit) queries.add(n);
  if (def) queries.add(fold(def.name));
  // 12-13 (Production: widen the pool, never the bar): every settlement and the unit's name ALSO with the scene words of the
  // unit's kind (a lakeside unit: shore panorama, pier, reeds, a sailboat from afar; a spa town: the bath from outside, a park).
  // The tags still place each hit (placeOf) — a scene word only surfaces more pictures of the same places.
  const scenes = [...(SCENES[def?.kind ?? ""] ?? []), ...SCENES_ANY];
  // 12-17 (PT: 1644 queries in 2.5 h, then 4365 pages in 75 min for the Alentejo, nearly all a hamlet's name with a scene
  // word — „monte beach” finds beaches anywhere): a name gets its scene queries only when its own query placed at least one
  // picture AT that name in the country (Pixabay knows it as a place here); otherwise its scene queries are skipped
  const bases = [...queries];
  const placedHere = new Set<string>(); // bases whose own query placed a picture at that very name
  for (const n of bases) for (const w of scenes) queries.add(`${n} ${w}`);
  let asked = 0;
  for (const q of queries) {
    const base = bases.find((b) => q.startsWith(`${b} `) && scenes.includes(q.slice(b.length + 1)));
    if (base !== undefined && !placedHere.has(base)) continue;
    asked++;
    for (let page = 1; page <= 3; page++) {
      const r = await search(q, page);
      for (const h of r.hits) {
        const p = placeOf(h, cc);
        if (typeof p !== "string" && p.place === q) placedHere.add(q);
        if (seen.has(h.id)) continue;
        seen.add(h.id);
        if (typeof p === "string") {
          refusedPlace.set(p.replace(/\(.*$/, "").trim(), (refusedPlace.get(p.replace(/\(.*$/, "").trim()) ?? 0) + 1);
          continue;
        }
        if (h.imageWidth < 1280 || h.imageWidth < h.imageHeight * 1.2) continue;
        if (!pool.has(p.unit)) pool.set(p.unit, new Map());
        pool.get(p.unit)!.set(h.id, { h, p });
      }
      if (page * 200 >= Math.min(r.totalHits, 600)) break;
    }
  }
  console.log(`${unit}: ${asked} keresés (${bases.length - placedHere.size} név jelenetek nélkül: nincs itt elhelyezett képe), ${pool.get(unit)?.size ?? 0} helyhez kötött jelölt`); // i18n-exempt: operator log
}
console.log(`hely nélkül elutasítva: ${[...refusedPlace].sort((a, b) => b[1] - a[1]).map(([r, n]) => `${r} ${n}`).join(" · ")}`); // i18n-exempt: operator log

if (!(await photoKindAvailable())) {
  console.error("a CLIP-modell hiányzik: a képszabályok nem futhatnak"); // i18n-exempt: operator log
  process.exit(2);
}

// ② the picture rules
const verdictFile = path.join(outDir, "verdicts.json");
const verdicts: Record<string, { why: string | null; rules: number; tone?: boolean }> = existsSync(verdictFile) ? JSON.parse(readFileSync(verdictFile, "utf8")) : {};
const HARVEST_RULES = 4; // the Commons harvester's rules 3 (12-08: the hero judge + the defect scan); 4 = 12-17 the sea-cliff exemption
const { JUDGE_VERSION, defectScan, judgeTownCandidates } = await import("../src/media/townJudge.js");
const { heroCrops, heroFocus } = await import("../src/media/heroCrop.js");
async function download(url: string): Promise<Buffer | null> {
  for (let n = 0; n <= 4; n++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (res.status === 429) {
        await new Promise((r) => setTimeout(r, 20_000 * (n + 1)));
        continue;
      }
      return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
    } catch {
      await new Promise((r) => setTimeout(r, 5_000 * (n + 1)));
    }
  }
  return null;
}
const LAND_WORD = /landscape|panorama|view|field|meadow|forest|river|lake|sunset|sunrise|vineyard|hill|valley|nature|sea|coast|beach|bay|island|mountain|water|sky|reed|shore/i;
const TOWN_WORD = /street|square|station|building|house|hotel|church|castle|city|architecture|car\b|road|bridge|statue|monument|interior|museum|people|woman|man\b|girl|boy|food|sign|tower|ship|boat/i;
const lookRank = (h: Hit): number => (LAND_WORD.test(h.tags) ? 0 : 1) + (TOWN_WORD.test(h.tags) ? 2 : 0);
/** The whole chain on one picture: the reason it is refused, null when it passes, „retry” when a judge did not answer. */
async function chainWhy(raw: Buffer, h: Hit, p: Placed, category: string, def: { name: string; kind: string } | undefined, cc: string, unit: string, unitLeads: { lat: number; lon: number }[]): Promise<string | null | "retry"> {
  const key = `pixabay:${h.id}`;
  const buf = await sharp(raw).rotate().resize(1280, 853, { fit: "cover", position: sharp.strategy.attention }).jpeg({ quality: 85 }).toBuffer();
  let why: string | null =
    (await notLandscapeWhy(buf)) ??
    (await closeUpWhy(buf)) ??
    (await libraryFlawWhy(buf)) ??
    (await dullLandscapeWhy(buf)) ??
    (await notExcellentWhy(buf, cc)) ??
    (await barrenHeroWhy(buf, "landscape", undefined, undefined, { foreign: true }).catch(() => null)) ??
    null;
  if (!why && unitLeads.length) {
    const e = { file: key, category, lat: p.lat, lon: p.lon } as never;
    if (!unitLeads.some((w) => shoreRefusal({ geo: w }, e) === null)) why = `egy várakozó leadet sem nyitna (${shoreRefusal({ geo: unitLeads[0]! }, e)})`;
  }
  if (why) return why;
  const f = await heroFocus(raw, "region").catch(() => null);
  const crops = f ? await heroCrops(raw, f.fx, f.fy).catch(() => null) : null;
  const style = def?.kind === "coast" ? "mediterranean" : def?.kind === "mountain" ? "alpine" : "rural";
  const town = (await townscapeMass(buf)) != null ? nearestSettlement(p.lat, p.lon, cc) : null;
  const r = await judgeTownCandidates(String(town ?? def?.name ?? unit), cc, `A régió: ${def?.name ?? unit}.`, [{ id: "k1", buf: raw, title: h.tags, ...(crops ? { crops } : {}) }], style as never, { landscape: true });
  const v = r.items[0];
  if (!v) {
    process.stdout.write(`… ${key}: bíró: nincs ítélet (${r.error ?? "?"})\n`);
    return "retry";
  }
  if (v.verdict !== "jó") return `bíró v${JUDGE_VERSION}: ${v.verdict} — ${v.reason.slice(0, 140)}`;
  const d = await defectScan(raw);
  if (d.error) {
    process.stdout.write(`… ${key}: hibakereső: ${d.error}\n`);
    return "retry";
  }
  return d.flaw ? `hibakereső: ${d.what.slice(0, 140)}` : null;
}
const picks = { ...prevPicks } as Record<string, unknown>;
const report: string[] = [];
for (const [unit, wait] of units) {
  const cc = unit.slice(0, 2);
  const def = (LANDSCAPE_UNITS[cc] ?? []).find((u) => u.key === unit);
  const category = KIND_CATEGORY[def?.kind ?? "plain"] ?? "landscape-plain";
  const target = Math.ceil(wait / 3);
  let have = (openable.get(unit) ?? 0) + (picked.get(unit) ?? 0);
  // THE LOOK ORDER (as the Commons harvester's): tags naming a landscape first, a town thing last, then the most liked —
  // only the order changes, every picture meets the same rules
  const cands = [...(pool.get(unit)?.values() ?? [])].sort((a, b) => lookRank(a.h) - lookRank(b.h) || (b.h.likes ?? 0) - (a.h.likes ?? 0));
  const reasons = new Map<string, number>();
  let looked = 0;
  const unitLeads = leads.filter((l) => l.u === unit);
  for (const { h, p } of cands) {
    if (have >= target || looked >= maxPerUnit) break;
    const key = `pixabay:${h.id}`;
    if (picks[key]) continue;
    const cached = verdicts[key];
    // a haze / grey refusal from before the tone fix is looked at again once (12-10, coordinator)
    const toneRetry = cached?.why != null && TONE_FIX_WHY.test(cached.why) && !cached.tone;
    // „nincs <CC> kiválóság-kalibráció” is no verdict on the picture: once the country has its probe it is looked at again
    const probeRetry = cached?.why != null && /kiválóság-kalibráció/.test(cached.why);
    // 12-17: the sea-cliff exemption (heroRegions.barrenVerdict) — a bare-rock refusal from before it is looked at again once
    const cliffRetry = cached?.why != null && /^kopár szikla uralja/.test(cached.why) && (cached.rules ?? 0) < HARVEST_RULES;
    if (cached && !toneRetry && !probeRetry && !cliffRetry && (cached.why || (cached.rules ?? 0) >= 3)) {
      if (cached.why) reasons.set(cached.why.replace(/[(—:].*$/, "").trim(), (reasons.get(cached.why.replace(/[(—:].*$/, "").trim()) ?? 0) + 1);
      continue;
    }
    looked++;
    const raw0 = await download(h.largeImageURL);
    if (!raw0) continue;
    const r = await chainWhy(toneRetry ? await toneFix(raw0) : raw0, h, p, category, def, cc, unit, unitLeads);
    if (r === "retry") continue;
    let why = r;
    let toned = toneRetry;
    // THE TONE FIX (12-10): refused only for haze / greyness → one automatic correction, then the whole chain again
    if (why && !toned && TONE_FIX_WHY.test(why)) {
      const again = await chainWhy(await toneFix(raw0), h, p, category, def, cc, unit, unitLeads);
      if (again === "retry") continue;
      why = again ? `${again} (tónusjavítva)` : null;
      toned = true;
    }
    verdicts[key] = { why, rules: HARVEST_RULES, ...(toned ? { tone: true } : {}) };
    writeFileSync(verdictFile, JSON.stringify(verdicts));
    if (why) {
      reasons.set(why.replace(/[(—:].*$/, "").trim(), (reasons.get(why.replace(/[(—:].*$/, "").trim()) ?? 0) + 1);
      continue;
    }
    have++;
    picks[key] = { country: cc, lat: Number(p.lat.toFixed(4)), lon: Number(p.lon.toFixed(4)), category, unit, place: p.place, page: h.pageURL, licence: "Pixabay Content License", ...(toned ? { toneFixed: true } : {}) };
    writeFileSync(picksFile, JSON.stringify(Object.fromEntries(Object.entries(picks).sort(([a], [b]) => a.localeCompare(b))), null, 1) + "\n");
    process.stdout.write(`✓ ${unit} ${key} (${p.place})${toned ? " tónusjavítva" : ""}\n`);
  }
  const line = `${unit}: ${have}/${target} nyitható (várakozó ${wait}; ${cands.length} jelölt, ${looked} most nézve)${have < target ? ` — HIÁNY ${target - have}: ${cands.length ? [...reasons].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([r, n]) => `${r} ${n}`).join(" · ") || "a jelöltek elfogytak" : "nincs helyhez kötött Pixabay-kép"}` : ""}`;
  report.push(line);
  console.log(line); // i18n-exempt: operator log
  // 12-17 (PT: a new country has no excellence probe): the unit's looked-at candidates in the Commons harvester's
  // candidates.json shape — scripts/excellence-calibrate.mts --runs <out>/cal-<unit> takes its sample from it
  const calDir = path.join(outDir, `cal-${unit}`);
  mkdirSync(calDir, { recursive: true });
  const calCands = cands
    .filter(({ h }) => verdicts[`pixabay:${h.id}`])
    .map(({ h, p }) => ({ title: `pixabay:${h.id}`, thumb: h.largeImageURL, lat: p.lat, lon: p.lon, why: verdicts[`pixabay:${h.id}`]!.why ?? undefined, settlement: p.place }));
  writeFileSync(path.join(calDir, "candidates.json"), JSON.stringify({ unit, country: cc, looked, kept: have, cands: calCands }, null, 1));
}
writeFileSync(path.join(outDir, "report.txt"), report.join("\n") + "\n");
process.exit(0);
