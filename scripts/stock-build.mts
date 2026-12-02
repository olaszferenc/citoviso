// Builds the local stock-photo library the MOCK uses to fill missing image slots
// (owner ruling 2026-11-07: „ha már hero kép van, stock fotókkal töltsük fel a hiányzókat”).
//
//   npx tsx scripts/stock-build.mts [--authors <file.json>] [--only <category>] [--commons-only]
//
// Source: Pexels (Pexels License — free for commercial use, no attribution required), fetched
// straight from the images.pexels.com CDN, NO API key. Every file is:
//   ① cropped to 3:2 and scaled to 1600 px wide,
//   ② CLEAN — no watermark (owner „C”, 2026-11-09, ADR-0436, plan
//      assets/design-refs/tenant-site/varos-hero/; it overrides the 2026-11-07 burned-in
//      „MINTA” stamp). The mock marks them with ONE line under the gallery instead (render.ts).
//   ③ JPEG-encoded to ~200 KB.
// The manifest (public/assets/stock/manifest.json) records per file: source URL, page URL,
// author, licence, md5 of the published file and dHashes of the published AND the clean
// source picture. The md5/dHash list is the tenant uploader's blocklist (src/engine/stock.ts):
// a stock picture can never become a tenant asset. Fingerprints of files a rebuild replaced
// (e.g. the 2026-11-07 watermarked set) move to `retired` and stay on the blocklist.
//
// The selection below was reviewed by eye (no person, no text, no watermark, no brand, fits a
// Hungarian countryside lodging) on 2026-11-07. Re-running is idempotent per file.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import sharp from "sharp";

import { dHashFromBuffer } from "../src/generator/photoHash.js";
import { RETIRED_KINDS } from "../src/engine/stock.js";
import { markBarrenLandscapes } from "./stock-hero-regions.mjs";

const ROOT = path.resolve(process.cwd(), "public/assets/stock");
const MANIFEST = path.join(ROOT, "manifest.json");
const WIDTH = 1600;
const HEIGHT = 1067;
const TARGET_BYTES = 210_000;

/** Reviewed Pexels photo ids per category. */
const SELECTION: Record<string, readonly number[]> = {
  "bedroom-rustic": [14465274, 15692775, 262048, 5002329, 7765002, 1743229, 6510425, 6752295, 30708776, 5825584],
  "bedroom-modern": [19836844, 5998132, 19899089, 4177628, 5461582, 6186819, 6289053, 7031207, 12289356, 7055757, 8186507, 37192232],
  bathroom: [7005268, 7614405, 6316060, 7005460, 8089093, 30767882, 30708774, 3620234, 6957082, 35527001, 19776463, 10099090],
  kitchen: [10153052, 7167993, 4713242, 26571201, 19857237, 19345426, 7535076, 7031214],
  living: [5825398, 4846106, 12285892, 5998040, 6636320, 7746949, 7746106, 7174392, 17181934, 28345539],
  terrace: [17418139, 18023659, 32573453, 7487005, 5967865, 8559656, 26894082],
  breakfast: [38166921, 18762746, 25781659, 2930966, 18535645, 2662875, 6666647],
  "landscape-balaton": [15227988, 2091351, 29202983, 29006673, 15872275],
  "landscape-hills": [168066, 32578076, 25225795, 18312864],
  "landscape-plain": [1095831, 64102],
  "landscape-village": [20597613, 33943997],
};

/**
 * Reviewed Wikimedia Commons files per category — CC0 / public domain only (no attribution owed; the manifest still keeps
 * author and page). Owner 2026-11-29 („Meg több ilyen általános stock kép”, ADR-0519): the base hero's landscapes per
 * kind — sea coast and mountains (Croatia), Balaton, hills, plain, countryside — several each, so leads are spread.
 * Picked 2026-11-29: CC0 / PD search per kind, the local classifier's filter (no person, vehicle, lettering, dark
 * picture), then by eye on a contact sheet (a view of the land, no building close-up, no season extremes).
 */
const COMMONS: Record<string, readonly string[]> = {
  "landscape-coast": [
    "Antipaxos island from sea 20210603.jpg",
    "Muschelzucht in Ston.JPG",
    "Lighthouse Tajer.jpg",
    "20250921 110031 HDR.jpg",
    "Mala Proversa sur l'île de Dugi otok.jpg",
    "Brela BW 2024-10-02 17-52-04.jpg",
  ],
  "landscape-mountain": [
    "Komić and Borovnik in Velebit 20250915 HDR.jpg",
    "20250915 093011 HDR.jpg",
    "20250915 093018 HDR.jpg",
    "Vaganski vrh 20250915 160701 HDR.jpg",
    "Premuziceva staza.jpg",
    "Upper Kolpa Valley, view from Borovska gora's cliff 01.jpg",
    "Upper Kolpa Valley, view from Borovska gora's cliff 02.jpg",
    "Sveta Gora (Male Gospe), view from Osilnica.jpg",
  ],
  "landscape-balaton": ["Balaton (200922297).jpeg", "Mountain in the Badacsony mountain range.jpg"],
  "landscape-hills": ["Háromhuta, Óhuta látképe.JPG", "Háromhuta, Pálos-forrás 01.JPG"],
  "landscape-plain": ["Hungary In Tisza (170600219).jpeg"],
  "landscape-village": ["SZENTENDRE-SKANZEN001.JPG", "SZENTENDRE-SKANZEN004.JPG", "Vineyard in Hrvatsko Zagorje 2013.jpg"],
};

export interface StockManifestEntry {
  readonly file: string;
  readonly category: string;
  readonly sourceUrl: string;
  readonly pageUrl: string;
  readonly author: string | null;
  readonly authorUrl: string | null;
  readonly license: string;
  readonly licenseUrl: string;
  readonly md5: string;
  readonly dhash: string;
  readonly sourceDhash: string;
  readonly bytes: number;
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

type AuthorRow = { photographer?: string | null; username?: string | null; pageUrl?: string | null };
const authorsFile = arg("--authors");
const authors: Record<string, AuthorRow> = authorsFile ? JSON.parse(readFileSync(authorsFile, "utf8")) : {};
const only = arg("--only");
const commonsOnly = process.argv.includes("--commons-only");

const previous: StockManifestEntry[] = existsSync(MANIFEST)
  ? (JSON.parse(readFileSync(MANIFEST, "utf8")).images as StockManifestEntry[])
  : [];
const prevByFile = new Map(previous.map((e) => [e.file, e]));
// 12-02 (owner, ADR-XXXX): a retired picture (manifest `retired[].file`) and a retired kind (stock.RETIRED_KINDS — the
// forest hillside) never come back with a rebuild: they are skipped before the download.
const retiredFiles = new Set(
  existsSync(MANIFEST) ? (((JSON.parse(readFileSync(MANIFEST, "utf8")).retired as { file?: string }[] | undefined) ?? []).map((r) => r.file).filter(Boolean) as string[]) : [],
);

async function encode(img: sharp.Sharp): Promise<Buffer> {
  let out = Buffer.alloc(0);
  for (const q of [80, 74, 68, 62, 56, 50, 44]) {
    out = await img.clone().jpeg({ quality: q, mozjpeg: true, progressive: true }).toBuffer();
    if (out.length <= TARGET_BYTES) break;
  }
  return out;
}

const entries: StockManifestEntry[] = [];
const categories = [...new Set([...Object.keys(SELECTION), ...Object.keys(COMMONS)])];
for (const category of categories) {
  if (RETIRED_KINDS.has(category as never)) continue;
  // --commons-only: the Pexels files of the category stay as built (no re-download), only the Commons list is (re)built
  const ids = commonsOnly ? [] : SELECTION[category] ?? [];
  if (commonsOnly && (!only || only === category)) entries.push(...previous.filter((e) => e.category === category && !e.pageUrl.includes("commons.wikimedia.org")));
  if (only && only !== category) {
    entries.push(...previous.filter((e) => e.category === category));
    continue;
  }
  mkdirSync(path.join(ROOT, category), { recursive: true });
  for (const id of ids) {
    const file = `${category}/${category}-${id}.jpg`;
    if (retiredFiles.has(file)) continue;
    const sourceUrl = `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=2400`;
    const res = await fetch(sourceUrl);
    if (!res.ok) throw new Error(`${file}: ${res.status} ${sourceUrl}`);
    const src = Buffer.from(await res.arrayBuffer());
    const framed = await sharp(src)
      .rotate()
      .resize(WIDTH, HEIGHT, { fit: "cover", position: sharp.strategy.attention })
      .toBuffer();
    const out = await encode(sharp(framed));
    writeFileSync(path.join(ROOT, file), out);
    const prev = prevByFile.get(file);
    const a = authors[String(id)] ?? {};
    const author = a.photographer ?? prev?.author ?? null;
    const username = a.username ?? null;
    entries.push({
      file,
      category,
      sourceUrl,
      pageUrl: a.pageUrl ?? prev?.pageUrl ?? `https://www.pexels.com/photo/${id}/`,
      author,
      authorUrl: username ? `https://www.pexels.com/@${username.replace(/^@/, "")}/` : (prev?.authorUrl ?? null),
      license: "Pexels License (free for commercial use, no attribution required)",
      licenseUrl: "https://www.pexels.com/license/",
      md5: createHash("md5").update(out).digest("hex"),
      dhash: await dHashFromBuffer(out),
      sourceDhash: await dHashFromBuffer(framed),
      bytes: out.length,
    });
    console.log(`${file}  ${(out.length / 1024).toFixed(0)} KB  ${author ?? "—"}`);
  }
  for (const title of COMMONS[category] ?? []) {
    if (retiredFiles.has(`${category}/${category}-c${createHash("sha1").update(title).digest("hex").slice(0, 10)}.jpg`)) continue;
    const api =
      `https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=2400` +
      `&titles=${encodeURIComponent(`File:${title}`)}`;
    const info = (await (await fetch(api, { headers: { "User-Agent": "citoviso-stock-build/1.0" } })).json()) as {
      query?: { pages?: Record<string, { imageinfo?: { thumburl?: string; url?: string; descriptionurl?: string; extmetadata?: Record<string, { value?: string }> }[] }> };
    };
    const ii = Object.values(info.query?.pages ?? {})[0]?.imageinfo?.[0];
    if (!ii?.thumburl) throw new Error(`Commons: nincs ilyen fájl: ${title}`);
    const licence = ii.extmetadata?.LicenseShortName?.value ?? "";
    // ⛔ CC0 / public domain only: a library picture prints no credit line
    if (!/^(CC0|Public domain)/i.test(licence)) throw new Error(`Commons: nem CC0 / közkincs (${licence}): ${title}`);
    // Wikimedia answers 429 to a burst: back off and try again (polite, one file at a time)
    let res = await fetch(ii.thumburl, { headers: { "User-Agent": "citoviso-stock-build/1.0" } });
    for (let n = 1; res.status === 429 && n <= 6; n++) {
      await new Promise((r) => setTimeout(r, 15_000 * n));
      res = await fetch(ii.thumburl, { headers: { "User-Agent": "citoviso-stock-build/1.0" } });
    }
    if (!res.ok) throw new Error(`${title}: ${res.status} ${ii.thumburl}`);
    await new Promise((r) => setTimeout(r, 3000));
    const src = Buffer.from(await res.arrayBuffer());
    const framed = await sharp(src).rotate().resize(WIDTH, HEIGHT, { fit: "cover", position: sharp.strategy.attention }).toBuffer();
    const out = await encode(sharp(framed));
    const slug = createHash("sha1").update(title).digest("hex").slice(0, 10);
    const file = `${category}/${category}-c${slug}.jpg`;
    writeFileSync(path.join(ROOT, file), out);
    const author = (ii.extmetadata?.Artist?.value ?? "").replace(/<[^>]+>/g, "").trim() || null;
    entries.push({
      file,
      category,
      sourceUrl: ii.url ?? ii.thumburl,
      pageUrl: ii.descriptionurl ?? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(title)}`,
      author,
      authorUrl: null,
      license: licence,
      licenseUrl: ii.extmetadata?.LicenseUrl?.value ?? "https://creativecommons.org/publicdomain/zero/1.0/",
      md5: createHash("md5").update(out).digest("hex"),
      dhash: await dHashFromBuffer(out),
      sourceDhash: await dHashFromBuffer(framed),
      bytes: out.length,
    });
    console.log(`${file}  ${(out.length / 1024).toFixed(0)} KB  ${author ?? "—"}  (${licence})`);
  }
}

// Replaced files keep their fingerprints on the uploader's blocklist (src/engine/stock.ts).
const previousRetired: { md5: string; dhash: string }[] = existsSync(MANIFEST)
  ? ((JSON.parse(readFileSync(MANIFEST, "utf8")).retired as { md5: string; dhash: string }[] | undefined) ?? [])
  : [];
const liveMd5 = new Set(entries.map((e) => e.md5));
const retired = [
  ...previousRetired,
  ...previous.filter((e) => !liveMd5.has(e.md5)).map((e) => ({ md5: e.md5, dhash: e.dhash })),
].filter((r, i, all) => all.findIndex((x) => x.md5 === r.md5) === i);

// Brief hero-kopar-szikla-vis (2026-12-01): every landscape is measured with the barren-hero rule before it can open a page
// (scripts/stock-hero-regions.mts — the refused ones carry `heroBarren`, the base hero never takes them).
const marked = (await markBarrenLandscapes(entries as never, (s) => console.log(s))).entries as unknown as typeof entries;
entries.splice(0, entries.length, ...marked);

writeFileSync(
  MANIFEST,
  JSON.stringify(
    {
      note:
        "Mock-only illustration photos (clean; the mock prints one sample note under the gallery). A hero ONLY as the " +
        "base hero's landscape (ADR-0519: „MINTA”-marked, moving, no own photo and no town picture). " +
        "NEVER on a live/tenant site (src/engine/stock.ts gates). `retired`: fingerprints of replaced files, still " +
        "refused by the tenant uploader. Built by scripts/stock-build.mts.",
      builtAt: new Date().toISOString().slice(0, 10),
      images: entries,
      retired,
    },
    null,
    2,
  ) + "\n",
);
console.log(`${entries.length} kép → ${path.relative(process.cwd(), MANIFEST)}`);
