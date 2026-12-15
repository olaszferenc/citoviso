// Stock ILLUSTRATION photos for the MOCK's missing image slots (owner rulings 2026-11-07,
// approved plan: assets/design-refs/mock/stock-fill/).
//
//   „ha már hero kép van, stock fotókkal töltsük fel a hiányzókat”
//
// The leads with few own photos (< 6) or no bedroom photo were dropped until now — and they are
// the ones who need a website most. Their mock now fills the gaps from a LOCAL library
// (public/assets/stock/, built by scripts/stock-build.mts from Pexels). Since 2026-11-09 the files
// are CLEAN (owner „C”, ADR-0436, plan assets/design-refs/tenant-site/varos-hero/): the mock
// prints one sample note under its gallery (render.ts withMockNotes) instead of a burned-in stamp.
//
// ⛔ THE HARD RULES (each enforced in code, guarded by scripts/stock-fill-check.mts):
//   ① Stock goes ONLY into the gallery and onto room cards — and, since 2026-11-29 (owner, ADR-0519), the BASE HERO of a
//      lead with no own photo and no good town picture (stockBaseHero: a landscape, „MINTA”-marked, moving). Never the about /
//      band / contact pictures: it is NOT added to `photos` (which every one of those slots reads)
//      but rides beside it in `stock` — render-time, mock phase only. A lead with no own photo gets
//      its TOWN's photo as the hero (SiteData.townPhoto, ADR-0436); without one, the TYPOGRAPHIC
//      hero (name + town over a faded regional landscape, `stock.backdrop`).
//   ② MOCK ONLY. Never stored in the siteData; the live/tenant paths strip anything stock-shaped
//      (photoPolicy.isLiveSafePhoto, tenant/editor.ts) and the tenant uploader refuses the
//      library's files by md5 / dHash (isStockBytes / isStockDhash).
//   ③ No text states anything about a stock photo (§B.17): its alt is „Illusztráció”, it carries
//      no `subject` and no `bedroom` verdict, so no caption logic can name what it shows.
//   ④ It never counts as the lodging's own photo — it is not in the stored photo list at all.
//   ⑤ Deterministic per lead (stockSeed = lead id), no picture twice on one page.

import { landscapeUnitAt } from "./landscapeUnit.js";
import { islandAt, lakeName, lakeShoreKm, nearestLake, seaKm, seaMapCovers, shoreMapLoaded } from "./shore.js";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { hashDistance } from "./samePicture.js";
import type { Photo, SiteData } from "./recipe.js";

/** Every stock file is served from here (public/assets/stock/<category>/<file>). */
export const STOCK_PREFIX = "/assets/stock/";

export type StockCategory =
  | "bedroom-rustic"
  | "bedroom-modern"
  | "bathroom"
  | "kitchen"
  | "living"
  | "terrace"
  | "breakfast"
  | "landscape-balaton"
  | "landscape-hills"
  | "landscape-upland"
  | "landscape-plain"
  | "landscape-village"
  | "landscape-coast"
  | "landscape-mountain";

export interface StockEntry {
  readonly file: string;
  readonly category: StockCategory;
  readonly md5: string;
  readonly dhash: string;
  readonly sourceDhash: string;
  /**
   * Brief hero-kopar-szikla-vis (2026-12-01, Vis: „egy kopár szikla” opened the page): the barren-hero rule's reason
   * (media/heroRegions.ts — bare rock, a mountain face, no recognisable landscape), written by scripts/stock-hero-regions.mts.
   * Such a landscape is never the base hero (it may still be the faded backdrop of the typographic hero).
   */
  readonly heroBarren?: string;
  /**
   * THE LANDSCAPE UNIT the picture shows (12-03, coordinator: „minden kép régió-címkét kap, a választó a régiót előbb nézi,
   * mint a fajtát”; owner: the unit, not the coarse kind): the key of engine/landscapeUnit.ts (HU-bukkalja, HR-kvarner-islands…),
   * computed from the picture's own coordinate by scripts/stock-build.mts. Without it the picture never opens a page.
   */
  readonly region?: string;
  /** Where the picture was taken (the Commons file's GPS), for the nearest-first order inside a region. */
  readonly lat?: number;
  readonly lon?: number;
  /**
   * A TOWNSCAPE, NOT A LANDSCAPE (12-04, owner via the coordinator: „Ez a kép is nagyon sokszor feljön úgy, hogy semmi köze adott
   * balatoni településhez” — the Tagore promenade of Balatonfüred opened Balatonszabadi, Balatonkeresztúr, Balatonlelle and
   * Keszthely): a picture of a recognisable place of one settlement (a promenade, a pier, a harbour, an old town, a castle, a
   * hotel) opens only the pages of that settlement's leads. The settlement nearest the picture's own coordinate, written by
   * scripts/stock-build.mts (stock-hero-regions.townscapeMass). A unit-level picture is a neutral landscape only.
   */
  readonly town?: string;
  /**
   * AN ATTRIBUTION LICENCE (12-05, owner „Ok nézzük rá tesztet” via the coordinator): a CC BY / CC BY-SA picture — the page
   * that opens on it prints its author and licence at the foot („Borítókép: Minta · Fotó: <author>, <licence>”, render.ts).
   * Written by scripts/stock-build.mts from the Commons licence. Behind a run-time switch (stockAttributionOn): off, the
   * picture is not in the library at all (stockLibrary) — no page opens on it, and a waiting plan that does is re-rendered.
   */
  readonly attributionRequired?: boolean;
  /**
   * HOW MUCH OF THE PICTURE IS WATER (12-06, quality coordinator — a sea picture on a Balaton lead, a crowded beach on inland
   * Trilj): the largest water share of the three hero views by the local CLIP region classes (media/heroRegions.ts), 0–1,
   * written by scripts/stock-water.mts. With the picture's own coordinate it makes the picture a sea / lake picture
   * (libraryWater) — the water rule of baseHeroInReach.
   */
  readonly waterShare?: number;
  readonly author?: string | null;
  readonly license?: string;
  readonly licenseUrl?: string;
  readonly pageUrl?: string;
}

/**
 * RETIRED LANDSCAPE KINDS (owner 12-02, ADR-0543 — Parád, Felsőtárkány: „Ebből a típusból is ez már a sokadik. Vedd ki!”;
 * the coordinator set aside 42 waiting plans on a forest-hill stock hero): the kind opens no page at all — its pictures are
 * out of the library, and a lead of the kind takes no other kind's landscape either. With no town or region picture of
 * its own such a lead stays off the owner's page (the render gate: no hero picture) rather than open on a stock hill.
 */
export const RETIRED_KINDS: ReadonlySet<StockCategory> = new Set<StockCategory>(["landscape-hills"]);
/** The gallery is filled up to this many photos (the old drop threshold was ≥6 own photos). */
export const STOCK_GALLERY_MIN = 6;

let cache: readonly StockEntry[] | null = null;
let openCache: { on: boolean; all: readonly StockEntry[]; list: readonly StockEntry[] } | null = null;
/** Fingerprints of library files a rebuild replaced (the 2026-11-07 watermarked set) — still refused. */
let retiredCache: readonly { md5: string; dhash: string }[] = [];

/**
 * THE ATTRIBUTION SWITCH (12-05, owner: a test first, not the owner's page): `CIT_STOCK_ATTRIBUTION=on` lets the library's
 * CC BY / BY-SA pictures (StockEntry.attributionRequired) open pages. Read at run time — no rebuild, no deploy; unset (prod
 * today) = off.
 */
export function stockAttributionOn(): boolean {
  return /^(?:on|1|true)$/i.test(String(process.env.CIT_STOCK_ATTRIBUTION ?? "").trim());
}

/**
 * The library the pages may use: the manifest without the attribution pictures while the switch is off. The uploader's
 * blocklist reads every entry (stockLibraryAll) — a library picture is never a tenant asset, switch or not.
 */
export function stockLibrary(): readonly StockEntry[] {
  const all = stockLibraryAll();
  const on = stockAttributionOn();
  if (openCache?.on !== on || openCache.all !== all) openCache = { on, all, list: on ? all : all.filter((e) => !e.attributionRequired) };
  return openCache.list;
}

/** Every manifest entry — read once, from the app root (both servers run from there). */
export function stockLibraryAll(): readonly StockEntry[] {
  if (cache) return cache;
  try {
    const raw = JSON.parse(readFileSync(path.resolve(process.cwd(), "public/assets/stock/manifest.json"), "utf8")) as {
      images?: StockEntry[];
      retired?: { md5: string; dhash: string }[];
    };
    cache = (raw.images ?? []).filter((e) => !RETIRED_KINDS.has(e.category));
    retiredCache = raw.retired ?? [];
  } catch {
    // No library on disk (a stripped checkout): nothing is filled, nothing breaks.
    cache = [];
  }
  return cache;
}

/**
 * Is this LANDSCAPE file still in the library (12-02, ADR-0541: a landscape taken out of the manifest opens no page any more —
 * the page that shows it is re-rendered with the next one)? Any other URL, or no library on disk: true (no claim).
 */
export function stockLibraryHas(url: string | undefined | null): boolean {
  const m = typeof url === "string" ? /(landscape-[a-z]+\/landscape-[a-z]+-[0-9a-f]+\.jpe?g)/.exec(url) : null;
  const lib = stockLibrary();
  return !m || !lib.length || lib.some((e) => e.file === m[1]);
}

/**
 * Does this library LANDSCAPE carry its place (StockEntry.region + lat/lon — 12-03, owner: „ez egy nagyon komoly strukturális
 * hiba”, a hill picture opened a Tisza-side town hundreds of km away)? A landscape of unknown place may open no page. Any other
 * URL: true (no claim).
 */
export function stockLandscapePlaced(url: string | undefined | null): boolean {
  const m = typeof url === "string" ? /(landscape-[a-z]+\/landscape-[a-z]+-[0-9a-f]+\.jpe?g)/.exec(url) : null;
  if (!m) return true;
  const e = stockLibrary().find((x) => x.file === m[1]);
  return !!e && !!e.region && e.lat != null && e.lon != null;
}

/** The reason a library landscape may never open a page (StockEntry.heroBarren: barren, grey, hazy, poor), or null. */
export function stockHeroRefusal(url: string | undefined | null): string | null {
  const m = typeof url === "string" ? /(landscape-[a-z]+\/landscape-[a-z]+-[0-9a-f]+\.jpe?g)/.exec(url) : null;
  return (m && stockLibrary().find((e) => e.file === m[1])?.heroBarren) || null;
}

/**
 * Why a library landscape may NOT open this lead's page by its place (12-03 — the landscape unit, then the distance ceiling:
 * baseHeroInReach), or null. Any other URL, or no library on disk: null (no claim).
 */
export function stockHeroOutOfReach(url: string | undefined | null, d: Pick<SiteData, "geo" | "place" | "country">): string | null {
  const m = typeof url === "string" ? /(landscape-[a-z]+\/landscape-[a-z]+-[0-9a-f]+\.jpe?g)/.exec(url) : null;
  const e = m ? stockLibrary().find((x) => x.file === m[1]) : undefined;
  if (!e) return null;
  const sd = d as SiteData;
  if (baseHeroInReach(sd, e)) return null;
  const shore = shoreRefusal(sd, e);
  if (shore) return shore;
  if (e.town) return `településhez kötött helyszín (${e.town}) — nem a lead települése`;
  if (!e.region || e.lat == null) return "ismeretlen helyű tájkép (nem a lead tájegysége)";
  if (!sd.geo) return "a leadnek nincs koordinátája, tájkép nem társítható";
  const dist = baseHeroDistanceKm(sd, e);
  const unit = leadUnit(sd);
  return `más tájegység tájképe (${e.region}${unit ? ` ≠ ${unit}` : ""}, ${dist != null ? Math.round(dist) : "?"} km)`;
}

/** Does this URL point into the stock library (relative, absolute, or proxied) — or the styled one? */
export function stockUrl(url: string | undefined | null): boolean {
  return typeof url === "string" && (url.includes(STOCK_PREFIX) || styledUrlSet().has(url.replace(/[?#].*$/, "")));
}

// ── the STYLED sample-room library (owner 2026-11-25, ADR-0479, plan kepnelkuli-hero) ─────────
// free-licence room photos per style (mediterranean / alpine / rural / urban), chosen by the local CLIP
// model (scripts/stock-rooms-build.mts) from Wikimedia Commons and Rawpixel (CC0), SELF-SERVED under
// public/assets/stock/styled/ (coordinator 2026-11-25: no hot-linked sample picture) and credited on the page. Same hard rules as the local library: gallery and room cards
// only, mock phase, „MINTA”-marked, never stored, never live (stockUrl() knows every URL of it).

export type RoomStyle = "mediterranean" | "alpine" | "rural" | "urban";
export type StyledRoom = "bedroom" | "bathroom" | "living" | "kitchen" | "terrace" | "dining";

export interface StyledStockEntry {
  readonly url: string;
  readonly style: RoomStyle;
  readonly room: StyledRoom;
  readonly page: string;
  readonly author: string;
  readonly license: string;
  readonly licenseUrl?: string;
  readonly dhash?: string;
}

let styledCache: readonly StyledStockEntry[] | null = null;
let styledUrls: Set<string> | null = null;

/** The styled library manifest (src/engine/stockRooms.json) — read once, from the app root. */
export function styledStockLibrary(): readonly StyledStockEntry[] {
  if (styledCache) return styledCache;
  try {
    const raw = JSON.parse(readFileSync(path.resolve(process.cwd(), "src/engine/stockRooms.json"), "utf8")) as { images?: StyledStockEntry[] };
    styledCache = raw.images ?? [];
  } catch {
    styledCache = [];
  }
  return styledCache;
}

function styledUrlSet(): Set<string> {
  styledUrls ??= new Set(styledStockLibrary().map((e) => e.url));
  return styledUrls;
}

/** The styled entry of a URL (for the credit line), or undefined. */
export function styledStockEntry(url: string): StyledStockEntry | undefined {
  const u = url.replace(/[?#].*$/, "");
  return styledStockLibrary().find((e) => e.url === u);
}

const ROOM_OF: Partial<Record<StockCategory, StyledRoom>> = {
  "bedroom-rustic": "bedroom",
  "bedroom-modern": "bedroom",
  bathroom: "bathroom",
  kitchen: "kitchen",
  living: "living",
  terrace: "terrace",
  breakfast: "dining",
};

/** The styled pictures of one room in this lead's own deterministic order. */
function styledOrdered(seed: string, style: RoomStyle, room: StyledRoom): StyledStockEntry[] {
  return styledStockLibrary()
    .filter((e) => e.style === style && e.room === room)
    .map((e) => ({ e, k: hash(`${seed}|${e.url}`) }))
    .sort((a, b) => a.k - b.k || (a.e.url < b.e.url ? -1 : 1))
    .map((x) => x.e);
}

function styledPhoto(e: StyledStockEntry, alt: string): Photo {
  return { url: e.url, alt, provenance: "generated", stock: true };
}

/** Does the styled library carry this lead's style (else the local library serves it)? */
function styledStyleOf(d: SiteData): RoomStyle | null {
  const s = d.townStyle;
  return s && styledStockLibrary().some((e) => e.style === s) ? s : null;
}

/** Is this a stock illustration? By flag OR by URL — a stripped flag must not let one through. */
export function isStockPhoto(p: { readonly url: string; readonly stock?: boolean } | undefined | null): boolean {
  if (!p) return false;
  return p.stock === true || stockUrl(p.url);
}

/** The library's own bytes (md5 of a published file) — the tenant uploader's blocklist. */
export function isStockBytes(buf: Buffer): boolean {
  const md5 = createHash("md5").update(buf).digest("hex");
  return stockLibraryAll().some((e) => e.md5 === md5) || retiredCache.some((e) => e.md5 === md5);
}

/**
 * The uploader's dHash bar — tighter than samePicture's 12 bits: a re-encoded or resized copy
 * lands within a few bits, and an owner's real photo must never be refused by chance
 * (at 12 bits ≈ 0.2 % of uploads would hit one of the 158 library hashes; at 6, ≈ none).
 */
export const STOCK_DHASH_BITS = 6;

/** A picture that IS a library picture (watermarked, or the clean source), by dHash. */
export function isStockDhash(dhash: string | null | undefined): boolean {
  if (!dhash) return false;
  const near = (h: string): boolean => {
    const d = hashDistance(dhash, h);
    return d !== null && d <= STOCK_DHASH_BITS;
  };
  return (
    stockLibraryAll().some((e) => near(e.dhash) || near(e.sourceDhash)) ||
    retiredCache.some((e) => near(e.dhash)) ||
    styledStockLibrary().some((e) => e.dhash != null && near(e.dhash))
  );
}

function fold(s: string | undefined | null): string {
  return (s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
}

/** The lead's stable seed: the lead id when the generation stored it, else name + town. */
export function stockSeedOf(d: SiteData): string {
  return d.stockSeed ?? `${d.name}|${d.place?.city ?? ""}`;
}

/** The category's files in this lead's own deterministic order. */
function ordered(seed: string, category: StockCategory): StockEntry[] {
  return stockLibrary()
    .filter((e) => e.category === category)
    .map((e) => ({ e, k: hash(`${seed}|${e.file}`) }))
    .sort((a, b) => a.k - b.k || (a.e.file < b.e.file ? -1 : 1))
    .map((x) => x.e);
}

const MODERN =
  /(?:^|[^a-z])(?:apartman[a-z]*|apartment[a-z]*|appartement[a-z]*|studio[a-z]*|lakas[a-z]*|flat|suite[a-z]*|residence|loft|city|wellness|hotel|szalloda)(?:$|[^a-z])/;
const RUSTIC =
  /(?:^|[^a-z])(?:vendeghaz[a-z]*|tanya[a-z]*|porta[a-z]*|parasztha[a-z]*|kuria[a-z]*|pajta[a-z]*|preshaz[a-z]*|falusi|erdei|fahaz[a-z]*|kulcsoshaz[a-z]*|kemence[a-z]*|major[a-z]*|udvarhaz[a-z]*|haz|haziko|kunyho|panzio[a-z]*|vadaszhaz[a-z]*|fogado[a-z]*)(?:$|[^a-z])/;

/**
 * Rustic (guest house / farm / porta) or modern (apartment) — from the lead's own TYPE words.
 * The name decides first (a „… Vendégház” is rustic even if the portal lists apartments), then
 * the letting kind; the countryside default is rustic.
 */
export function stockStyle(d: SiteData): "rustic" | "modern" {
  const name = fold(d.name);
  if (RUSTIC.test(name)) return "rustic";
  if (MODERN.test(name)) return "modern";
  const kinds = fold((d.sampleRoomNames ?? []).join(" "));
  if (RUSTIC.test(kinds)) return "rustic";
  if (d.sampleUnitKind === "apartments" || MODERN.test(kinds)) return "modern";
  return "rustic";
}

/** Everything the page itself says about the place, folded — the signals for which rooms exist. */
function sourceText(d: SiteData): string {
  return fold(
    [
      d.name,
      d.intro,
      d.tagline,
      ...(d.highlights ?? []),
      ...(d.amenities ?? []),
      ...(d.sampleAmenities ?? []),
      ...(d.usp ?? []),
      ...(d.sampleRoomNames ?? []),
    ].join(" "),
  );
}

/**
 * The gallery's illustration categories, in order. A room the source gives no sign of is not
 * illustrated (a breakfast table on a place without breakfast would be a picture that lies):
 * bedroom (only when the lodging shows none of its own) + bathroom always, terrace for the
 * countryside style or on a signal, kitchen / living room for apartments or on a signal,
 * breakfast only on a signal.
 */
export function stockGalleryCategories(d: SiteData, needBedroom: boolean): StockCategory[] {
  const style = stockStyle(d);
  const text = sourceText(d);
  const out: StockCategory[] = [];
  if (needBedroom) out.push(style === "modern" ? "bedroom-modern" : "bedroom-rustic");
  out.push("bathroom");
  if (style === "rustic" || /terasz|kert|udvar|erkely|grill|bogracs|filagoria|tornac|veranda|garden|terrace/.test(text))
    out.push("terrace");
  if (style === "modern" || /konyha|fozes|fozni|kitchen|kuche/.test(text)) out.push("kitchen");
  if (style === "modern" || /nappali|kandallo|living|tarsalgo/.test(text)) out.push("living");
  if (/reggeli|breakfast|fruhstuck|felpanzio/.test(text)) out.push("breakfast");
  return out;
}

function toPhoto(e: StockEntry, alt: string): Photo {
  // provenance "generated": a stock picture is no portal/places photo of THIS lodging; the
  // `stock` flag (and the URL prefix) is what every live gate keys on — never the provenance alone.
  return { url: `${STOCK_PREFIX}${e.file}`, alt, provenance: "generated", stock: true };
}

/** The bedroom illustrations in this lead's order (the cards take from the front). */
function stockBedrooms(d: SiteData): StockEntry[] {
  return ordered(stockSeedOf(d), stockStyle(d) === "modern" ? "bedroom-modern" : "bedroom-rustic");
}

/**
 * Room-card illustrations, up to `n`, in this lead's order. The library's LAST bedroom is kept
 * back for the gallery, so a card and the gallery never wear the same picture.
 */
export function stockRoomPhotos(d: SiteData, n: number, alt: (i: number) => string): Photo[] {
  const style = styledStyleOf(d);
  const out: Photo[] = [];
  if (style) {
    const beds = styledOrdered(stockSeedOf(d), style, "bedroom");
    if (beds.length > 1) out.push(...beds.slice(0, Math.max(0, Math.min(n, beds.length - 1))).map((e, i) => styledPhoto(e, alt(i))));
  }
  // ⑱ (owner 11-27, „tölts, ne hagyj el”): a short styled library is topped up from the general one, so every card that
  // needs a picture gets one (a picture-less card no longer drops the rooms block).
  if (out.length < n) {
    const list = stockBedrooms(d);
    // (the styled and the general library are separate picture sets — no picture can come twice)
    const more = list.slice(0, Math.max(0, list.length - 1)).map((e, i) => toPhoto(e, alt(out.length + i)));
    const have = new Set(out.map((o) => o.url));
    out.push(...more.filter((p) => !have.has(p.url)).slice(0, n - out.length));
  }
  return out;
}

/**
 * The gallery's illustrations after the own photos: up to STOCK_GALLERY_MIN in all, round-robin
 * over the categories, each picture once. None when the lead has no own photo (its page has
 * the typographic hero and no gallery) or already has enough.
 */
/**
 * A page with the town's pictures (ADR-0479, plan kepnelkuli-hero): about 15 pictures in all — the hero,
 * 4–6 local pictures, the room cards — so the gallery is filled up to this many (own + local + MINTA).
 */
export const STOCK_GALLERY_TOWN_TARGET = 12;

export function stockGallery(
  d: SiteData,
  needBedroom: boolean,
  alt: string,
  localCount = 0,
  townPage = localCount > 0,
  onPage: readonly string[] = [],
): Photo[] {
  const own = d.photos.filter((p) => !isStockPhoto(p)).length;
  // No own photo: no fill (the typographic cover) — EXCEPT under the base hero (ADR-0519): that page fills like a town
  // page („tölts, ne hagyj el”; the 11-29 blind run: 5 pictures on a base-hero page, the gate's town-page floor is 12)
  if (own === 0 && !d.photos.some((p) => p.baseHero)) return [];
  const target = townPage ? STOCK_GALLERY_TOWN_TARGET : STOCK_GALLERY_MIN;
  if (own + localCount >= target) return [];
  const seed = stockSeedOf(d);
  const cats = stockGalleryCategories(d, needBedroom);
  const style = styledStyleOf(d);
  const want = target - own - localCount;
  const picks: Photo[] = [];
  // The town page's three sample cards wear their own pictures (townCardKinds): never again in the gallery,
  // however many rounds the gallery walks a short list (dev run 2026-11-25: the card's bedroom twice).
  const used = new Set<string>();
  // Pictures the page already shows elsewhere (room cards and their windows, 12-03 render gate: „ugyanaz a kép 2 helyen:
  // living-….jpg (rooms, gallery)”) are never picked again — both keys, as below.
  for (const u of onPage) {
    used.add(u);
    if (u.startsWith(STOCK_PREFIX)) used.add(u.slice(STOCK_PREFIX.length));
  }
  if (townPage) {
    for (const k of townCardKinds(d)) {
      const c = stockCardPhoto(d, k, alt);
      // Both keys: the local library is matched by file, the styled one by URL (both under STOCK_PREFIX now).
      if (c) {
        used.add(c.url);
        if (c.url.startsWith(STOCK_PREFIX)) used.add(c.url.slice(STOCK_PREFIX.length));
      }
    }
  }
  for (let round = 0; picks.length < want && round < 12; round++) {
    for (const cat of cats) {
      if (picks.length >= want) break;
      const room = ROOM_OF[cat];
      if (style && room) {
        // Bedrooms: ONLY the last one — stockRoomPhotos keeps it back for the gallery; every other bedroom may
        // stand on a room card (blind run 2026-11-25, Balatonszárszó: the gallery walked into a card's bedroom).
        const list = styledOrdered(seed, style, room);
        const e = (room === "bedroom" ? list.slice(-1) : list).find((x) => !used.has(x.url));
        if (e) {
          used.add(e.url);
          picks.push(styledPhoto(e, alt));
          continue;
        }
      }
      // Bedrooms: only the reserved last one (see above) — never a card's bedroom.
      const list = cat.startsWith("bedroom") ? stockBedrooms(d).slice(-1) : ordered(seed, cat);
      const e = list.find((x) => !used.has(x.file));
      if (!e) continue;
      used.add(e.file);
      picks.push(toPhoto(e, alt));
    }
  }
  return picks;
}

// ── the no-photo hero's regional landscape ───────────────────────────────────

const BALATON =
  /^(?:balaton[a-z]*|siofok|keszthely|tihany|fonyod|zamardi|revfulop|szigliget|badacsony[a-z]*|gyenesdias|vonyarcvashegy|csopak|paloznak|alsoors|felsoors|szantod|abrahamhegy|zanka|kovagoors|aszofo|orvenyes|udvari|boglarlelle|szarszo|szolad|kotcse|heviz|alsopahok|cserszegtomaj|lovas|vilonya|ordacsehi|kereki|szigliget)$/;
const HILLS =
  /^(?:eger|szilvasvarad|matrafured|matrahaza|matraszentimre|parad|paradsasvar|gyongyos|tokaj|sarospatak|satoraljaujhely|mad|tallya|erdobenye|telkibanya|regec|visegrad|nagymaros|zebegeny|kismaros|pecs|orfu|abaliget|bank|noszvaj|felsotarkany|miskolc|miskolctapolca|lillafured|sopron|koszeg|velem|bozsok|holloko|dobogoko|zirc|bakonybel|porva|szentgal|nagyvazsony|kali|koveskal|mindszentkalla|salfold|szentbekkalla|monoszlo|bernecebarati|kemence|nogradveroce|sirok|recsk|galyateto|bukkszentkereszt|szarvasko|pilisszentkereszt|pilismarot)$/;
const PLAIN =
  /^(?:hortobagy|kecskemet|szeged|debrecen|hajduszoboszlo|bugac|kiskunfelegyhaza|gyula|bekescsaba|morahalom|tiszafured|poroszlo|abadszalok|kiskoros|hajos|bocsa|kiskunhalas|kunszentmiklos|izsak|soltvadkert|cserkeszolo|kunszentmarton|szarvas|oroshaza|mako|csongrad|szentes|berekfurdo|tiszaigar|tiszaors|kenderes|karcag|nadudvar|balmazujvaros|egyek|tiszacsege|lakitelek|tiszakecske|jaszbereny|jaszapati|cegled|nagykoros|kalocsa|baja|tompa)$/;

/**
 * The lead's landscape: the town's own style first (town_photo_set.style — the sea coast, the mountains: townPick.townStyleOf,
 * Wikidata coast / elevation), then the Hungarian town lists (Balaton / hills / plain), then the country's coast by the
 * map (a Croatian lead with no style yet: the Adriatic rule; any other foreign country: its coast landscape units), else
 * the general countryside (village).
 */
export function landscapeCategory(d: SiteData): StockCategory {
  const city = fold(d.place?.city).replace(/[^a-z]/g, "");
  if (BALATON.test(city)) return "landscape-balaton";
  if (d.townStyle === "mediterranean") return "landscape-coast";
  // the hill and forest country (12-03, coordinator): its own pictures under the library's hero rules — the retired forest
  // hillside kind (landscape-hills, ADR-0543) stays retired
  if (d.townStyle === "alpine") return HU_COUNTRY.test(countryOf(d)) ? "landscape-upland" : "landscape-mountain";
  if (HILLS.test(city)) return "landscape-upland";
  if (PLAIN.test(city)) return "landscape-plain";
  if (countryOf(d) === "HR" && d.geo && adriaticSide(d.geo.lat, d.geo.lon)) return "landscape-coast";
  // Any other foreign country (GR first, 2026-12-13): its coast by the map is its landscape units of the coast kind —
  // a Cretan or Cycladic lead with no town style yet opens on the sea, an inland Thessaly or Zagori lead does not.
  // (HU keeps its town lists, HR its Adriatic rule above — both byte for byte the old.)
  const cc = countryOf(d);
  if (cc !== "HU" && cc !== "HR" && d.geo && landscapeUnitAt(d.geo.lat, d.geo.lon, cc)?.kind === "coast") return "landscape-coast";
  return "landscape-village";
}

const HU_COUNTRY = /^HU$/;
function countryOf(d: SiteData): string {
  return String(d.place?.country ?? d.country ?? "").trim().toUpperCase();
}
/** Croatia's Adriatic side by the map: Istria, Kvarner, Dalmatia (south of 44.9° N, or west of 15.1° E below 45.6° N). */
function adriaticSide(lat: number, lon: number): boolean {
  return lat < 44.9 || (lon < 15.1 && lat < 45.6);
}

/** A landscape kind needs this many usable pictures to stand alone for the base hero (ADR-0541). */
export const BASE_HERO_SPREAD_MIN = 4;
/** The entries in the lead's own deterministic order (a seeded shuffle, the same lead → the same order). */
function spreadBy(seed: string, es: StockEntry[]): StockEntry[] {
  const key = (e: StockEntry): number => {
    let h = 2166136261;
    for (const ch of `${seed}|${e.file}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
    return h;
  };
  return [...es].sort((a, b) => key(a) - key(b));
}

/** Great-circle distance in km. */
function km(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const r = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * r) / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLon - aLon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
/** Pictures in one such band count as equally near (the lead's own seeded order spreads them). */
export const BASE_HERO_BAND_KM = 20;
/**
 * THE REGION IS A HARD LIMIT (12-03, owner via the coordinator — Beregi Apartman, Tiszaújváros, opened on a hill picture taken
 * hundreds of km away: „ez azt jelenti, hogy nem jó a hero szerzési folyamatunk, mert ilyet nem lehetne”; „legalább a régiót
 * találja el”): a library landscape opens a page only if the place it shows (StockEntry.lat/lon — the source's GPS or the
 * place it names) lies within this distance of the lead, in the lead's own country. The kind (sea, plain, hill) only orders
 * the pictures in reach; it never lets a distant one through. No coordinate on either side → no landscape: the lead waits
 * for a picture (the render gate's no-hero rule), it never opens on a far one.
 */
export const BASE_HERO_MAX_KM = 60;

/** With no landscape unit on the lead's side (a country without a unit map), a picture must be this near. */
export const BASE_HERO_NO_UNIT_KM = 35;

/** The library picture's country (its unit key's prefix: "HR-istria" → "HR"), or "". */
function entryCountry(e: StockEntry): string {
  return /^([A-Z]{2})-/.exec(e.region ?? "")?.[1] ?? "";
}
/** The lead's landscape unit key (engine/landscapeUnit.ts — the lead's coordinate in its country), or null. */
export function leadUnit(d: SiteData): string | null {
  const g = d.geo;
  return g ? (landscapeUnitAt(g.lat, g.lon, countryOf(d))?.key ?? null) : null;
}
/** The distance in km between the lead and the place a library picture shows, or null when either has no coordinate. */
export function baseHeroDistanceKm(d: SiteData, e: StockEntry): number | null {
  const g = d.geo;
  if (!g || !Number.isFinite(g.lat) || !Number.isFinite(g.lon) || e.lat == null || e.lon == null) return null;
  return km(g.lat, g.lon, e.lat, e.lon);
}
/**
 * May this library landscape open the lead's page? THE LANDSCAPE UNIT FIRST (12-03, owner: „nem elég részletes a település
 * besorolás”): the picture's unit key (StockEntry.region, computed from its own coordinate by the same landscapeUnitAt) must
 * be the lead's, and then it must lie within the ceiling (maxKm). A lead with no unit (a country without a unit map) takes
 * only a picture of its country within BASE_HERO_NO_UNIT_KM.
 */
/** A settlement name compared across spelling: case, accents and spacing ignored. */
export function settlementKey(name: string | null | undefined): string {
  return (name ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function baseHeroInReach(d: SiteData, e: StockEntry, maxKm = BASE_HERO_MAX_KM, opts: { readonly ignoreShore?: boolean } = {}): boolean {
  // the water rule first (12-06): a sea picture only by the sea, a lake picture only on its lake's shore, an island's picture
  // only on that island — a townscape too (`ignoreShore`: the supply count's „what would be there without it”)
  if (!opts.ignoreShore && shoreRefusal(d, e)) return false;
  // a townscape opens only its own settlement's pages (StockEntry.town, 12-04)
  if (e.town) return settlementKey(d.place?.city) !== "" && settlementKey(d.place?.city) === settlementKey(e.town);
  const dist = baseHeroDistanceKm(d, e);
  if (dist === null || !e.region) return false;
  const unit = leadUnit(d);
  if (unit) return e.region === unit && dist <= maxKm;
  return entryCountry(e) === countryOf(d) && dist <= Math.min(maxKm, BASE_HERO_NO_UNIT_KM);
}

// ── THE WATER RULE (12-06, quality coordinator — QA on the owner's page: a sea-like sunset on a Balaton lead, the crowded
// Kasjuni beach of Split on Trilj in the inland Cetina valley, the Zadar waterfront on Kukljica (Ugljan) and Iž houses, the
// Balaton sailing picture on Hegymagas under the Szent György-hegy, the bathers on Balatonfőkajár): the landscape unit lets a
// coast unit's beach reach its hinterland and an island's houses take the mainland's view. The picture's water (its CLIP
// water share or its kind) and its own coordinate on the OSM shore map (engine/shore.ts) decide what it shows; the lead's
// coordinate on the same map decides whether it may open the lead's page. ──

/**
 * A SEA PICTURE opens only a lead this near the Adriatic (km). Measured 12-06 on the 1 636 live Croatian leads: 1 408 within
 * 1 km; the 1–2 km band is the coastal towns' upper streets (Zadar, Makarska, Kaštela, Šibenik), the 2–8 km band the
 * hinterland villages (Bast and Slime above the Makarska riviera, Žrnovnica, Solin, Bilice) — Trilj is 19 km away.
 */
export const SEA_LEAD_MAX_KM = 2;
/**
 * A LAKE PICTURE opens only a lead this near that lake's shore (km). Measured 12-06 on the 3 250 live leads by the Balaton:
 * the shore villages' leads lie within 2 km (Csopak ≤ 1.97, Balatonkeresztúr ≤ 1.99, Szigliget ≤ 1.49); the villages off the
 * shore from 2.4 km (Salföld 2.4–3.5, Balatonfőkajár 2.9–5.0, Hegymagas 4.2–5.8).
 */
export const LAKE_LEAD_MAX_KM = 2;
/** A picture shows water from this share of a hero view (heroRegions.COAST_WATER_MIN — the coast landscape's own floor). */
export const WATER_SHOW_MIN = 0.15;
/** A picture taken this near the sea or a large lake shows that water (a panorama from the hill above the shore, km). */
export const PICTURE_WATER_KM = 8;

/** What water a library picture shows: the sea (and the island it was taken on, null = the mainland), a lake, or none. */
export type LibraryWater = { readonly kind: "sea"; readonly island: string | null } | { readonly kind: "lake"; readonly lake: string } | null;

const waterMemo = new Map<string, LibraryWater>();
/**
 * THE PICTURE'S WATER (rule 4 — the picture's own data, no hand list): a coast or Balaton picture (its kind), or one whose
 * CLIP water share reaches WATER_SHOW_MIN, shows water; which water is the nearer of the sea and the large lakes to its own
 * coordinate (within PICTURE_WATER_KM — farther: a river or a pond, no claim). A coast / Balaton picture with no water near
 * its coordinate keeps its kind's water.
 */
export function libraryWater(e: StockEntry): LibraryWater {
  const hit = waterMemo.get(e.file);
  if (hit !== undefined) return hit;
  const sea = e.category === "landscape-coast";
  const lakeKind = e.category === "landscape-balaton";
  let w: LibraryWater = null;
  if (sea || lakeKind || (e.waterShare ?? 0) >= WATER_SHOW_MIN) {
    if (e.lat == null || e.lon == null) w = sea ? { kind: "sea", island: null } : lakeKind ? { kind: "lake", lake: BALATON_LAKE_KEY } : null;
    else {
      const s = seaKm(e.lat, e.lon);
      const lk = nearestLake(e.lat, e.lon, PICTURE_WATER_KM);
      if (lk && lk.km < s && !sea) w = { kind: "lake", lake: lk.key };
      else if (s <= PICTURE_WATER_KM || sea) w = { kind: "sea", island: islandAt(e.lat, e.lon) };
      else if (lakeKind) w = { kind: "lake", lake: BALATON_LAKE_KEY };
    }
  }
  waterMemo.set(e.file, w);
  return w;
}
/** The Balaton's key on the shore map (OSM relation 1638031). */
export const BALATON_LAKE_KEY = "lake-balaton-1638031";

const leadShoreMemo = new Map<string, { sea: number; island: string | null }>();
function leadShore(lat: number, lon: number): { sea: number; island: string | null } {
  const k = `${lat.toFixed(5)},${lon.toFixed(5)}`;
  let v = leadShoreMemo.get(k);
  if (!v) {
    if (leadShoreMemo.size > 20_000) leadShoreMemo.clear();
    v = { sea: seaKm(lat, lon), island: islandAt(lat, lon) };
    leadShoreMemo.set(k, v);
  }
  return v;
}

/** The island the lead stands on (the shore map's key), or null — the mainland, inland, or no coordinate. */
export function leadIsland(d: Pick<SiteData, "geo">): string | null {
  const g = d.geo;
  return g && Number.isFinite(g.lat) && Number.isFinite(g.lon) ? leadShore(g.lat, g.lon).island : null;
}

/**
 * Why the water rule refuses this library picture for this lead, or null (12-06):
 *   ① a sea picture: the lead within SEA_LEAD_MAX_KM of the Adriatic, never a lake's or an inland lead;
 *   ② a lake picture: the lead within LAKE_LEAD_MAX_KM of THAT lake's shore — another lake's or the sea's lead never;
 *   ③ an island: a picture taken on an island opens only that island's leads, an island lead takes only its own island's
 *      picture (the mainland's view of the Zadar waterfront is not Iž's).
 * No shore map on disk: no claim. No coordinate on the lead: a water picture never (it cannot be measured).
 * Neither the lead nor the picture inside the sea map's box (shore.seaMapCovers — 12-15, Greece: the map holds the Adriatic
 * only): the sea distance and the island are UNKNOWN there, so ① and ③ make no claim — the landscape unit and the distance
 * (baseHeroInReach) decide; a lake picture keeps ② (the lakes are measured on their own rings).
 */
export function shoreRefusal(d: Pick<SiteData, "geo">, e: StockEntry): string | null {
  if (!shoreMapLoaded()) return null;
  const w = libraryWater(e);
  const g = d.geo;
  const geo = g && Number.isFinite(g.lat) && Number.isFinite(g.lon) ? g : null;
  if (!geo) return w ? "vizes tárkép, de a leadnek nincs koordinátája (a part-távolság nem mérhető)" : null;
  if (!seaMapCovers(geo.lat, geo.lon) && !(e.lat != null && e.lon != null && seaMapCovers(e.lat, e.lon))) {
    if (w?.kind !== "lake") return null;
    const km = lakeShoreKm(geo.lat, geo.lon, w.lake);
    return km > LAKE_LEAD_MAX_KM ? `tavi kép (${lakeName(w.lake) || "tó"}), a lead ${Number.isFinite(km) ? `${km.toFixed(1)} km-re van a partjától` : "nem ennél a tónál van"} (> ${LAKE_LEAD_MAX_KM} km)` : null;
  }
  const lead = leadShore(geo.lat, geo.lon);
  const picIsland = e.lat != null && e.lon != null ? islandAt(e.lat, e.lon) : w?.kind === "sea" ? w.island : null;
  if (w?.kind === "sea") {
    if (lead.sea > SEA_LEAD_MAX_KM) return `tengeri kép, a lead ${Number.isFinite(lead.sea) ? `${lead.sea.toFixed(1)} km-re van a tengertől` : "messze van a tengertől"} (> ${SEA_LEAD_MAX_KM} km)`;
  } else if (w?.kind === "lake") {
    const km = lakeShoreKm(geo.lat, geo.lon, w.lake);
    if (km > LAKE_LEAD_MAX_KM) return `tavi kép (${lakeName(w.lake) || "tó"}), a lead ${Number.isFinite(km) ? `${km.toFixed(1)} km-re van a partjától` : "nem ennél a tónál van"} (> ${LAKE_LEAD_MAX_KM} km)`;
  }
  if (picIsland !== lead.island) {
    return lead.island ? "szigeti lead, a kép nem a szigetén készült" : "szigeten készült kép, a lead nem azon a szigeten van";
  }
  return null;
}

/**
 * The base hero's landscape pool (12-03): every usable library landscape in reach of the lead (baseHeroInReach), ordered —
 * a picture the day's cap already took in the lead's country (SiteData.baseHeroAvoid — baseHeroCap.ts) behind every other
 * one; then the lead's own kind (landscapeCategory); then the nearer
 * (BASE_HERO_BAND_KM bands); each band in the lead's own seeded order (two leads in one place take different pictures).
 */
/** A library picture from the Pixabay fallback (its source page is on pixabay.com). */
function isPixabayEntry(e: StockEntry): boolean {
  return /^https:\/\/pixabay\.com\//.test(String((e as { pageUrl?: string }).pageUrl ?? ""));
}

export function baseHeroPool(d: SiteData, maxKm = BASE_HERO_MAX_KM, opts: { readonly ignoreBan?: boolean; readonly ignoreShore?: boolean } = {}): StockEntry[] {
  const seed = stockSeedOf(d);
  const cat = landscapeCategory(d);
  const avoid = new Set(d.baseHeroAvoid ?? []);
  // the owner's refused library pictures and the ones at the live-plan ceiling (SiteData.baseHeroBan, 12-06) never open
  const ban = new Set(opts.ignoreBan ? [] : (d.baseHeroBan ?? []));
  // Brief hero-kopar-szikla-vis (2026-12-01): a landscape the hero rules refused (StockEntry.heroBarren) never opens.
  const reach = stockLibrary().filter((e) => e.category.startsWith("landscape-") && !e.heroBarren && baseHeroInReach(d, e, maxKm, { ignoreShore: opts.ignoreShore }) && !ban.has(e.file));
  const band = (e: StockEntry): number => Math.floor((baseHeroDistanceKm(d, e) ?? 1e9) / BASE_HERO_BAND_KM);
  const seeded = new Map(spreadBy(seed, reach).map((e, i) => [e.file, i] as const));
  return reach.sort(
    (a, b) =>
      Number(avoid.has(a.file)) - Number(avoid.has(b.file)) ||
      Number(a.category !== cat) - Number(b.category !== cat) ||
      // a Commons picture that passed goes before a Pixabay one (12-10, coordinator: the fallback only fills)
      Number(isPixabayEntry(a)) - Number(isPixabayEntry(b)) ||
      band(a) - band(b) ||
      seeded.get(a.file)! - seeded.get(b.file)!,
  );
}

/**
 * THE BASE HERO (owner 2026-11-29: „akkor ha nincs jó település kép legyen valami alap hero” · „Meg több ilyen általános
 * stock kép”, ADR-0519): a lead with no own photo and no good town picture opens on a landscape of its kind (sea coast,
 * mountains, Balaton, hills, plain, countryside) from the library — several per kind, spread per lead (the lead's own
 * deterministic order, like the town set's sharing: two leads in one place get different pictures as far as the pool
 * reaches). MOCK ONLY, „MINTA”-marked, moving (the depth arm maps it), never stored, never a slot but the hero.
 */
/** Does the library hold any landscape for the base hero (a stripped checkout: no)? */
export function hasBaseHeroLibrary(): boolean {
  return stockLibrary().some((e) => e.category.startsWith("landscape-"));
}

/**
 * THE LICENCE GATE: CC0 / public domain prints no credit line; CC BY / CC BY-SA (any version, ported or not — never NC or ND)
 * enters with `attributionRequired` (12-05, owner „Ok nézzük rá tesztet”): the page that opens on it prints the author and
 * licence (render.ts), and only while the run-time switch is on (engine/stock.stockAttributionOn).
 */
export function libraryLicence(licence: string): "free" | "attribution" | null {
  const l = licence.trim();
  if (/^(CC0|Public domain)/i.test(l)) return "free";
  // the Pixabay fallback (12-10, coordinator, brief nyitokep-utanpotlas-20261210): the Pixabay Content License owes no credit
  if (/^Pixabay Content License$/i.test(l)) return "free";
  if (/\b(NC|ND)\b/i.test(l)) return null;
  return /^CC[ -]BY(?:[ -]SA)?(?:[ -]\d(?:\.\d)?)?(?:[ -][a-z]{2,})?$/i.test(l) ? "attribution" : null;
}

/** The credit an attribution library picture asks for (StockEntry.attributionRequired), or null — any other URL: null. */
export function stockAttributionOf(url: string | undefined | null): { author: string; license: string; licenseUrl?: string; pageUrl?: string } | null {
  const m = typeof url === "string" ? /(landscape-[a-z]+\/landscape-[a-z]+-[0-9a-f]+\.jpe?g)/.exec(url) : null;
  const e = m ? stockLibraryAll().find((x) => x.file === m[1]) : undefined;
  if (!e?.attributionRequired || !e.license) return null;
  return { author: e.author?.trim() || "Wikimedia Commons", license: e.license, ...(e.licenseUrl ? { licenseUrl: e.licenseUrl } : {}), ...(e.pageUrl ? { pageUrl: e.pageUrl } : {}) };
}

export function stockBaseHero(d: SiteData, alt: string): Photo | undefined {
  const e = baseHeroPool(d)[0];
  return e ? { ...toPhoto(e, alt), okOpening: false, okBand: false, okContact: false, baseHero: true } : undefined;
}

/** The faded regional landscape behind the no-photo typographic hero. */
export function stockHeroBackdrop(d: SiteData, alt: string): Photo | undefined {
  // the region is a hard limit here too (12-03): a faded landscape from far away is still a far landscape — none in reach,
  // no backdrop (the typographic hero stands on its own colour)
  const e = baseHeroPool(d)[0];
  return e ? toPhoto(e, alt) : undefined;
}

// ── the town page's three MINTA room cards (plan kepnelkuli-hero, coordinator 2026-11-25) ─────
// A lead with no own photo and the town's pictures shows three sample cards instead of one: a bedroom,
// a bathroom and — by the same signals the gallery uses — a terrace, kitchen or living room. Each card a
// different picture, taken from the END of its category (the gallery takes from the front).

export type CardKind = "bedroom" | "bathroom" | "terrace" | "kitchen" | "living";

/** The three kinds of the town page's sample cards. */
export function townCardKinds(d: SiteData): CardKind[] {
  const cats = stockGalleryCategories(d, false);
  const third = (["terrace", "kitchen", "living"] as const).find((k) => cats.includes(k)) ?? "living";
  return ["bedroom", "bathroom", third];
}

/**
 * Every sample picture of `kind` in this unit's own order (teli-demó, owner 12-03 „hú bazmeg, itt mindent be lehet
 * állítani”): a unit's details window fills its gallery from here when the lodging's own fitting photos run out. Salted
 * per unit, so two units of one lodging open on different pictures.
 */
export function stockKindPhotos(d: SiteData, kind: CardKind, salt: string, alt: string): Photo[] {
  const cat: StockCategory = kind === "bedroom" ? (stockStyle(d) === "modern" ? "bedroom-modern" : "bedroom-rustic") : kind;
  return ordered(`${stockSeedOf(d)}|${salt}`, cat).map((e) => toPhoto(e, alt));
}

/** One sample picture for a card of `kind` (styled library first for a bedroom / living room). */
export function stockCardPhoto(d: SiteData, kind: CardKind, alt: string): Photo | undefined {
  const style = styledStyleOf(d);
  if (kind === "bedroom") return stockRoomPhotos(d, 1, () => alt)[0];
  if (style && kind === "living") {
    const list = styledOrdered(stockSeedOf(d), style, "living");
    const e = list[list.length - 1];
    if (e && list.length > 1) return styledPhoto(e, alt);
  }
  const list = ordered(stockSeedOf(d), kind);
  const e = list[list.length - 1];
  return e && list.length > 1 ? toPhoto(e, alt) : undefined;
}
