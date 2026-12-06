// THE BASE HERO'S LANDSCAPES UNDER THE BARREN-HERO RULE (brief hero-kopar-szikla-vis, 2026-12-01 — the owner on
// /jovahagyas: „Vis településnek a lead ormótlan nagy szikla a hőse. Egy kopár szikla.” — the library's coast landscape
// `landscape-coast-c83500ec984` was a barren karst hilltop). 12-01 17:00 (ADR-0534): + a settlement in a library picture
// (Móricgát opened on another village's wine-cellar row), the scene flaws, a cable, a portrait strip.
//
// Every landscape of the stock library (public/assets/stock/manifest.json, category landscape-*) is measured with the rule
// (src/media/heroRegions.ts, subject „landscape”: no bare rock, a landscape a guest recognises the area by) in the three
// hero views, and the refused ones carry the reason in `heroBarren` — the base hero (engine/stock.stockBaseHero) never
// takes them, the chain's barren-hero look (mockRefresh.markBarrenHeroPlans) re-renders the waiting plans that show one.
// scripts/stock-build.mts runs it after every build, so a new library picture is measured before it can open a page.
//
//   npx tsx scripts/stock-hero-regions.mts            write the marks (only `heroBarren` changes)
//   npx tsx scripts/stock-hero-regions.mts --check    list, write nothing; exit 1 when a mark is missing or stale
// Exit 2 when the CLIP model is missing (nothing can be measured).
import { LANDSCAPE_UNITS, landscapeUnitAt } from "../src/engine/landscapeUnit.js";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { classifyPhotoBuffer, clipImageEmbedding, photoKindAvailable } from "../src/media/photoKind.js";
import PHOTO_KIND_LABELS from "../src/media/photoKindLabels.json" with { type: "json" };
import { scoreTownEmbedding, townJudgeInput } from "../src/media/townPick.js";
import TOWN_LABELS from "../src/media/townPickLabels.json" with { type: "json" };
import { barrenHeroWhy } from "../src/media/heroRegions.js";
import { hazyHeroWhy } from "../src/media/ownHeroFit.js";
import { appealOfBuffer } from "../src/media/heroAppeal.js";
import sharp from "sharp";

const ROOT = path.resolve(process.cwd(), "public/assets/stock");
const MANIFEST = path.join(ROOT, "manifest.json");

interface Entry {
  file: string;
  category: string;
  heroBarren?: string;
  [k: string]: unknown;
}

/**
 * A library landscape's mean saturation under this is a grey / neutral picture (12-03, coordinator, two „Rossz főkép” marks —
 * the owner: „csak egy szürke háttér”). Measured 12-03 on the 29 library landscapes: the grey lake hazes and the washed-out
 * view sat at 0.06–0.13, every coloured landscape at 0.16 or more.
 */
export const LIBRARY_SAT_MIN = 0.15;
/**
 * A library landscape's aesthetic score (heroAppeal) under this never opens a page. Stricter than the own photo's floor
 * (APPEAL_AES_MIN 4.5): a sample picture stands in for the place and must be plainly good. Measured 12-03: the blurred
 * train-window view (Anonymus, Siófok — the second mark) 4.81, every other unmarked landscape 5.06 or more.
 */
export const LIBRARY_AES_MIN = 5.0;
/**
 * BLEAK — a library landscape whose „dull scene” mass (heroAppeal: an empty field, bare ground …) reaches this never opens a
 * page (12-06, coordinator: the Mecsek harvest's dried lake bed passed every rule and only the eye refused it — „gépi
 * szabály fogja meg, ne a szemed”). Measured 12-06: the dried bed 0.96 / 0.99, every opening library landscape 0.91 or less.
 */
export const LIBRARY_DULL_MAX = 0.95;

/** Mean HSV saturation of the picture (0–1), on a 200 px copy. */
export async function meanSaturation(buf: Buffer): Promise<number> {
  const { data } = await sharp(buf).resize(200).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let sat = 0;
  for (let i = 0; i < data.length; i += 3) {
    const mx = Math.max(data[i]!, data[i + 1]!, data[i + 2]!);
    const mn = Math.min(data[i]!, data[i + 1]!, data[i + 2]!);
    sat += mx ? (mx - mn) / mx : 0;
  }
  return sat / (data.length / 3);
}

/**
 * Why a library landscape is too grey, hazy or poor to open a page (Hungarian, operator-facing), or null. The own hero's
 * haze rule (ownHeroFit.hazyHeroWhy), a grey / neutral rule and a library aesthetic floor. Not the appeal's „dull scene”
 * mass: tuned on lodging photos, it refuses a plain wheat field or a mountain meadow as „an empty field” (measured 12-03).
 */
export async function dullLandscapeWhy(buf: Buffer): Promise<string | null> {
  const sat = await meanSaturation(buf);
  if (sat < LIBRARY_SAT_MIN) return `szürke, semleges kép (telítettség ${sat.toFixed(2)} < ${LIBRARY_SAT_MIN})`;
  const hazy = await hazyHeroWhy(buf);
  if (hazy) return hazy;
  const a = await appealOfBuffer(buf);
  if (a && a.aes < LIBRARY_AES_MIN) return `kevéssé vonzó mintakép (esztétika ${a.aes.toFixed(2)} < ${LIBRARY_AES_MIN})`;
  if (a && a.dull >= LIBRARY_DULL_MAX) return `sivár kép (üres mező, csupasz talaj — sivárság ${a.dull.toFixed(2)} ≥ ${LIBRARY_DULL_MAX})`;
  return null;
}

/**
 * LIBRARY ADMISSION — ONLY A LANDSCAPE (12-04, coordinator, §2c: „a gép ítél, nem a szem”): a harvested picture that is not
 * an outdoor view (food, a plate, a bus or train, an interior, a group of people, a map, a postcard or painting, a spa
 * building) never enters the stock library. The judge is the town picker's subject round (media/townPick
 * scoreTownEmbedding: town / landscape / 29 forbidden subjects) on the same CLIP embedding. Not the outdoor pair: it
 * scored plain hill landscapes 0.30–0.43 (measured 12-04).
 * Measured 12-04: the 100 library landscapes (opening and gallery) — all taken (forbidden mass ≤ 0.47, no single forbidden
 * label above 0.18); 268 machine-screened harvest candidates by eye — every food, plate, bus, train, interior, spa hall,
 * crowd, map and coat of arms refused. Paintings and old postcards slip through (artwork mass 0.05–0.26, the library's
 * sunset photo 0.23): historicWorkWhy below refuses them by the file's categories.
 */
export const LIBRARY_BAD_MAX = 0.5;
export const LIBRARY_BAD_LABEL_MAX = 0.25;
const LIBRARY_REFUSED_TOP = new Set(["a thermal spa building"]);

/** Why a picture is not a landscape the library may take (Hungarian, operator-facing), or null. Null too without the model. */
export async function notLandscapeWhy(buf: Buffer): Promise<string | null> {
  const emb = await clipImageEmbedding(await townJudgeInput(buf));
  if (!emb) return null;
  const s = scoreTownEmbedding(emb);
  if (s.bad >= LIBRARY_BAD_MAX) return `nem tájkép: ${s.topBad} (tiltott tárgy ${s.bad.toFixed(2)} ≥ ${LIBRARY_BAD_MAX})`;
  if (s.topBadP >= LIBRARY_BAD_LABEL_MAX) return `nem tájkép: ${s.topBad} (${s.topBadP.toFixed(2)} ≥ ${LIBRARY_BAD_LABEL_MAX})`;
  if (LIBRARY_REFUSED_TOP.has(s.top)) return `nem tájkép: ${s.top}`;
  return null;
}

/**
 * NOT A CLOSE-UP (12-05, the attribution harvest's first unit: a single poppy among grasses, a stock site's mark in its corner,
 * passed every landscape rule): the lodging-photo judge (photoKind) names its subject; when that is one of its DETAIL labels
 * (a flower bed close-up, a potted plant, a vase, a plate …) the picture shows a thing, not the area — it never enters the
 * library. Measured 12-05 on the library's landscapes: none has a detail label on top (lake shore, castle, view, street …).
 */
const DETAIL_LABELS = new Set(((PHOTO_KIND_LABELS as unknown as { labels: { kind: string; label: string }[] }).labels ?? []).filter((l) => l.kind === "detail").map((l) => l.label));
export async function closeUpWhy(buf: Buffer): Promise<string | null> {
  const v = await classifyPhotoBuffer(buf).catch(() => null);
  return v && DETAIL_LABELS.has(v.label) ? `közeli részlet, nem tájkép: ${v.label}` : null;
}

/**
 * A Commons file whose categories mark a historical work — a painting, an old postcard or print, a scanned archive photo
 * (PD-old / PD-Art / PD US expiry, artworks, Library of Congress) — is not a present-day photograph of the place and never
 * enters the library. The picture judge cannot tell them apart (12-04: paintings scored 0.05–0.26 on the artwork labels,
 * the library's sunset photo 0.23); the file's categories can. Measured 12-04: the 91 Commons files of the library — 0
 * matches; the 6 paintings and postcards the picture rule let through — all 6 match.
 */
export const HISTORIC_WORK_CATEGORY = /PD-old|PD-Art|PD US|Artworks|paintings|Postcards|Library of Congress|lithograph|engraving|drawings|old maps|photochrom/i;

/** Why a Commons file's categories (extmetadata Categories, „|”-separated) refuse it from the library, or null. */
export function historicWorkWhy(categories: string): string | null {
  const m = HISTORIC_WORK_CATEGORY.exec(categories);
  return m ? `nem mai fénykép: történeti mű (kategória: ${m[0]})` : null;
}

/**
 * A TOWNSCAPE BINDS TO ITS SETTLEMENT (12-04, owner via the coordinator — the Balatonfüred Tagore promenade opened four other
 * Balaton towns' pages): the probability mass of the town picker's townscape labels (a promenade, a harbour with an old town,
 * a historic square, a church, a castle, a street, a skyline, a spa building, a town panorama — not „a beach”, which is open
 * shore). At or above TOWNSCAPE_MIN the picture shows a place of one settlement and opens only that settlement's pages
 * (StockEntry.town). Measured 12-04 on the 61 opening library landscapes: every promenade, pier, harbour, old town and the
 * hotel scored ≥ 0.33 (the hotel 0.332, the Tagore promenade 0.58); open riverbanks and bays scored up to 0.66 too — the
 * threshold binds those as well (a wrong place is worse than a picture fewer: the owner's call, 12-04).
 */
export const TOWNSCAPE_MIN = 0.33;
const TOWNSCAPE_OPEN = new Set(["a beach with clear sea water"]);

/** The townscape mass of a picture (0–1), or null without the model. */
export async function townscapeMass(buf: Buffer): Promise<number | null> {
  const emb = await clipImageEmbedding(await townJudgeInput(buf));
  if (!emb) return null;
  const labels = (TOWN_LABELS as unknown as { labels: { kind: string; label: string; embed: number[] }[] }).labels.filter((l) => !l.kind.startsWith("q"));
  const n = Math.hypot(...emb) || 1;
  const sim = labels.map((l) => (100 * l.embed.reduce((a, x, i) => a + x * (emb[i] ?? 0), 0)) / n);
  const mx = Math.max(...sim);
  const ex = sim.map((v) => Math.exp(v - mx));
  const sum = ex.reduce((a, b) => a + b, 0);
  return labels.reduce((a, l, i) => a + (l.kind === "town" && !TOWNSCAPE_OPEN.has(l.label) ? ex[i]! / sum : 0), 0);
}

/**
 * Does the file's TITLE name another place than its GPS? (12-06: „Balaton (200922297).jpeg” — a view over the lake — carried
 * the uploader's default GPS in the Kiskunság and opened six Kiskunság leads' pages.) The title's named places: the
 * landscape units' own names (Balaton, Bakony, Mátra …) and the country's settlements (5+ letters, one point, an unambiguous
 * name). When the title names any and none of them lies in the GPS's own unit, the file has no reliable place: the reason.
 */
export function titledPlaceWhy(title: string, lat: number, lon: number, country: string): string | null {
  const cc = country.toUpperCase();
  const gpsUnit = landscapeUnitAt(lat, lon, cc)?.key;
  if (!gpsUnit) return null;
  const named = new Map<string, string>();
  for (const u of LANDSCAPE_UNITS[cc] ?? []) {
    for (const w of u.name.split(/[\s,()–-]+/)) if (/^\p{Lu}\p{Ll}{4,}$/u.test(w) && !/^(Alsó|Felső|Közép|Külső|Belső|Kis|Nagy)/.test(w)) named.set(w, u.key);
  }
  let rows: (string | number)[][] = [];
  try {
    rows = JSON.parse(readFileSync(`src/countryLexicon/settlements/${cc.toLowerCase()}.json`, "utf8")).settlements;
  } catch {
    rows = [];
  }
  const seen = new Map<string, number>();
  for (const r of rows) seen.set(r[0] as string, (seen.get(r[0] as string) ?? 0) + 1);
  for (const r of rows) {
    const n = r[0] as string;
    if (r.length !== 3 || n.length < 5 || seen.get(n) !== 1 || named.has(n)) continue;
    const k = landscapeUnitAt(r[1] as number, r[2] as number, cc)?.key;
    if (k) named.set(n, k);
  }
  const t = title.replace(/^File:/, "").replace(/\.[a-z]+$/i, "");
  const hits: [string, string][] = [];
  for (const [n, k] of named) if (new RegExp(`(^|[^\\p{L}])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^\\p{L}]|$)`, "u").test(t)) hits.push([n, k]);
  if (!hits.length || hits.some(([, k]) => k === gpsUnit)) return null;
  return `a fájl címe más helyet nevez (${hits.map(([n]) => n).join(", ")}), mint a GPS-e (${gpsUnit}) — a hely megbízhatatlan`;
}

/** The settlement nearest a point (the Wikidata settlement table of the country), within maxKm, or null. */
export function nearestSettlement(lat: number, lon: number, country: string, maxKm = 8): string | null {
  let rows: (string | number)[][];
  try {
    rows = JSON.parse(readFileSync(`src/countryLexicon/settlements/${country.toLowerCase()}.json`, "utf8")).settlements;
  } catch {
    return null;
  }
  let best: string | null = null;
  let bestKm = maxKm;
  const rad = Math.PI / 180;
  for (const r of rows) {
    for (let i = 1; i + 1 < r.length; i += 2) {
      const la = r[i] as number;
      const lo = r[i + 1] as number;
      const x = (lo - lon) * rad * Math.cos(((la + lat) / 2) * rad);
      const y = (la - lat) * rad;
      const km = Math.hypot(x, y) * 6371;
      if (km < bestKm) {
        bestKm = km;
        best = r[0] as string;
      }
    }
  }
  return best;
}

/** Measure the library's landscapes; returns the entries with `heroBarren` set or cleared, and how many changed. */
export async function markBarrenLandscapes(entries: Entry[], log: (s: string) => void = () => undefined): Promise<{ entries: Entry[]; changed: number; barren: number }> {
  let changed = 0;
  let barren = 0;
  const out: Entry[] = [];
  for (const e of entries) {
    if (!e.category.startsWith("landscape-")) {
      out.push(e);
      continue;
    }
    // a library picture is no place's own picture (`foreign`, 12-01 Móricgát): one that shows a settlement is never a base hero
    const buf = readFileSync(path.join(ROOT, e.file));
    // …and a grey, hazy or poor one (dullLandscapeWhy, 12-03) — the same mark: the base hero never takes it
    const why = (await barrenHeroWhy(buf, e.category === "landscape-coast" ? "coast" : "landscape", undefined, undefined, { foreign: true })) ?? (await dullLandscapeWhy(buf));
    const { heroBarren: was, ...rest } = e;
    const next: Entry = why ? { ...rest, heroBarren: why } : (rest as Entry);
    if ((was ?? null) !== (why ?? null)) changed++;
    if (why) barren++;
    log(`${why ? "✗" : "✓"} ${e.file}${why ? `  — ${why}` : ""}`); // i18n-exempt: operator log
    out.push(next);
  }
  return { entries: out, changed, barren };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  if (!photoKindAvailable()) {
    console.error("a képfelismerő modell hiányzik — nincs mérés"); // i18n-exempt: operator log
    process.exit(2);
  }
  const check = process.argv.includes("--check");
  const m = JSON.parse(readFileSync(MANIFEST, "utf8")) as { images: Entry[] } & Record<string, unknown>;
  const r = await markBarrenLandscapes(m.images, (s) => console.log(s));
  const total = m.images.filter((e) => e.category.startsWith("landscape-")).length;
  console.log(`${total} tájkép · ${r.barren} nem lehet alap hős · ${r.changed} jel változna`); // i18n-exempt: operator log
  if (check) process.exit(r.changed ? 1 : 0);
  if (r.changed) writeFileSync(MANIFEST, JSON.stringify({ ...m, images: r.entries }, null, 2) + "\n");
}
