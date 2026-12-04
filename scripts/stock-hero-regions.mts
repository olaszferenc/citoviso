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
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { clipImageEmbedding, photoKindAvailable } from "../src/media/photoKind.js";
import { scoreTownEmbedding, townJudgeInput } from "../src/media/townPick.js";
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
