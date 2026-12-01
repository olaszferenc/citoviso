// THE BASE HERO'S LANDSCAPES UNDER THE BARREN-HERO RULE (brief hero-kopar-szikla-vis, 2026-12-01 — the owner on
// /jovahagyas: „Vis településnek a lead ormótlan nagy szikla a hőse. Egy kopár szikla.” — the library's coast landscape
// `landscape-coast-c83500ec984` was a barren karst hilltop). 12-01 17:00 (ADR-XXXX): + a settlement in a library picture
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
import { photoKindAvailable } from "../src/media/photoKind.js";
import { barrenHeroWhy } from "../src/media/heroRegions.js";

const ROOT = path.resolve(process.cwd(), "public/assets/stock");
const MANIFEST = path.join(ROOT, "manifest.json");

interface Entry {
  file: string;
  category: string;
  heroBarren?: string;
  [k: string]: unknown;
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
    const why = await barrenHeroWhy(readFileSync(path.join(ROOT, e.file)), e.category === "landscape-coast" ? "coast" : "landscape", undefined, undefined, { foreign: true });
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
