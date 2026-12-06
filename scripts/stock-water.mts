// THE LIBRARY PICTURE'S WATER (12-06, quality coordinator — a sea picture on a Balaton lead, a crowded beach on an inland
// Cetina-valley town, a Balaton sailing picture on Hegymagas): how much of each library landscape is water, measured by the
// local CLIP region classes (media/heroRegions.ts — the same tiles the barren-hero rule reads), the largest share of the three
// hero views. Written as `waterShare` (0–1, two decimals) into public/assets/stock/manifest.json; engine/stock.libraryWater
// turns it, with the picture's own coordinate on the shore map (engine/shore.ts), into sea / lake / no water — and the water
// rule (engine/stock.baseHeroInReach) lets a sea picture open only a coastal lead, a lake picture only its own lake's shore.
// scripts/stock-build.mts runs it after every build (markWater), so a new library picture is measured before it opens a page.
//
//   npx tsx scripts/stock-water.mts            write the shares (only `waterShare` changes)
//   npx tsx scripts/stock-water.mts --check    list, write nothing; exit 1 when a share is missing or stale
// Exit 2 when the CLIP model is missing (nothing can be measured).
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { heroRegions, REGION_VIEWS, viewShares } from "../src/media/heroRegions.js";
import { photoKindAvailable } from "../src/media/photoKind.js";

const ROOT = path.resolve(process.cwd(), "public/assets/stock");
const MANIFEST = path.join(ROOT, "manifest.json");

interface Entry {
  file: string;
  category: string;
  waterShare?: number;
  [k: string]: unknown;
}

/** The water share of a picture: the largest of the three hero views' (0–1, two decimals), or null (not measurable). */
export async function waterShareOf(buf: Buffer): Promise<number | null> {
  const r = await heroRegions(buf);
  if (!r) return null;
  const share = Math.max(...REGION_VIEWS.map((v) => viewShares(r[v.name]).water));
  return Math.round(share * 100) / 100;
}

/** Every library landscape's water share (only `waterShare` changes). */
export async function markWater(entries: Entry[], log: (s: string) => void = () => undefined): Promise<{ entries: Entry[]; changed: number }> {
  const out = [...entries];
  let changed = 0;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!;
    if (!e.category.startsWith("landscape-")) continue;
    const share = await waterShareOf(readFileSync(path.join(ROOT, e.file)));
    if (share == null || share === e.waterShare) continue;
    out[i] = { ...e, waterShare: share };
    changed++;
    log(`≋ ${e.file} — víz ${share.toFixed(2)}`); // i18n-exempt: operator log
  }
  return { entries: out, changed };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  if (!photoKindAvailable()) {
    console.error("a képfelismerő modell hiányzik — nincs mérés"); // i18n-exempt: operator log
    process.exit(2);
  }
  const check = process.argv.includes("--check");
  const m = JSON.parse(readFileSync(MANIFEST, "utf8")) as { images: Entry[] } & Record<string, unknown>;
  const r = await markWater(m.images, (s) => console.log(s));
  const total = m.images.filter((e) => e.category.startsWith("landscape-")).length;
  console.log(`${total} tájkép · ${r.changed} víz-arány változna`); // i18n-exempt: operator log
  if (check) process.exit(r.changed ? 1 : 0);
  if (r.changed) writeFileSync(MANIFEST, JSON.stringify({ ...m, images: r.entries }, null, 2) + "\n");
}
