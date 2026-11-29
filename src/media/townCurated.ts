// THE CURATED TOWN LIBRARY (owner 2026-11-27, „becsületbeli ügy”, ADR-0508).
//
// The automatic picker (townPick.ts + the subscription judge) finds no „jó” hero for some towns: measured 11-27,
// Zalaegerszeg, Szarvas, Eszteregnye, Derekegyház and Vaszar — every candidate was a locomotive, a station, a plaque or
// a dull detail, and a lead with no own photo then gets only the typographic page (no second plan possible). The owner's
// answer: such towns get hand-picked, freely licensed pictures (Wikimedia Commons, author + licence kept), the town's
// own or — where the town has none — the landscape around it / its region, beautiful and characteristic.
//
// HOW IT JOINS: the committed library (townCurated.json, written by scripts/town-photo-curated-add.mts, which reads the
// author / licence / size from Commons) is merged into the town's set at READ time (readTownPhotoSet), so every reader —
// the generator, the chain's retry, the send gates — sees ONE set, and a deploy carries the library to prod without a
// database write. A curated picture is a „jó” judged pick of the current picker version; the town's own automatic
// „jó” pictures stay behind the curated ones.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { TownPick, TownStyle, TownTier } from "./townPick.js";
import { namesTown } from "../generator/townPhoto.js";

export interface CuratedTown {
  readonly country: string;
  /** The town's key (townPhotoSet.townKey: folded name). */
  readonly cityKey: string;
  readonly city: string;
  readonly style: TownStyle;
  readonly heroes: readonly TownPick[];
  readonly gallery: readonly TownPick[];
  /** Why it was curated (the owner's decision, the date). */
  readonly note: string;
}

let cache: readonly CuratedTown[] | null = null;

/** The committed library (empty when the file is missing or unreadable — never breaks a reader). */
export function curatedTowns(): readonly CuratedTown[] {
  if (cache) return cache;
  try {
    const raw = JSON.parse(readFileSync(fileURLToPath(new URL("./townCurated.json", import.meta.url)), "utf8")) as { towns?: CuratedTown[] };
    cache = Array.isArray(raw.towns) ? raw.towns : [];
  } catch {
    cache = [];
  }
  return cache;
}

/** Test hook: replace the library (null = reload from the file). */
export function setCuratedTownsForTest(towns: readonly CuratedTown[] | null): void {
  cache = towns;
}

export function curatedTown(country: string, cityKey: string): CuratedTown | null {
  const c = country.toUpperCase();
  return curatedTowns().find((t) => t.country === c && t.cityKey === cityKey) ?? null;
}

/** The best tier among the heroes (town > land > region) — what the set reports. */
export function bestTier(picks: readonly TownPick[]): TownTier | "none" {
  if (picks.some((p) => p.tier === "town")) return "town";
  if (picks.some((p) => p.tier === "land")) return "land";
  return picks.length ? "region" : "none";
}

/**
 * The curated pictures first, then the set's own ones not already among them (same url). Pure — the reader and the
 * check share it.
 */
export function mergeCurated(own: { heroes: readonly TownPick[]; gallery: readonly TownPick[] } | null, cur: CuratedTown): { heroes: TownPick[]; gallery: TownPick[] } {
  const seen = new Set<string>([...cur.heroes, ...cur.gallery].map((p) => p.url));
  // the automatic set's pictures join only with the judge's „jó” (a „gyenge” one was kept there as a filler; next to a
  // curated choice it would be the page's weakest picture — measured 11-27: Vaszar's street panorama failed the gate)
  const fresh = (p: TownPick) => !seen.has(p.url) && (p.judge?.verdict ?? "jó") === "jó";
  return {
    heroes: [...cur.heroes, ...(own?.heroes ?? []).filter(fresh)],
    gallery: [...cur.gallery, ...(own?.gallery ?? []).filter(fresh)],
  };
}

// THE HERO SHOWS THE TOWN ITSELF (coordinator 2026-11-29: Tiszaújváros, a town of the Great Plain, opened with
// Boldogkő castle's wooded hills — the county's (Borsod-Abaúj-Zemplén) Wikidata picture, inherited by 15 towns of the
// county; measured on prod 11-29: 30 sets opened with a region picture, up to 254 km away, and 51 of 72 „landscape
// around” heroes were taken 5–21 km out — Győr for Rábaszentmihály, Tihany for Balatonszárszó). A town picture may
// open a town's page only when it shows THAT town: the town tier (its coordinate inside the settlement — townPick v4),
// a landscape taken within TOWN_HERO_LAND_MAX_KM of the town, or a file whose title names the town. A region picture
// never opens a page by inheritance; the owner's curated library (above) stays as the owner chose it.
export const TOWN_HERO_LAND_MAX_KM = 5;

/** A town picture as the set, the page (TownPhoto + pick) or the picker carries it. */
export interface TownHeroLike {
  readonly url: string;
  readonly title?: string;
  readonly pageUrl?: string;
  readonly tier?: TownTier;
  readonly km?: number;
  readonly pick?: { readonly tier?: TownTier; readonly km?: number };
}

const fileKey = (u: string): string => {
  const last = decodeURIComponent((u.split("?")[0] ?? "").split("/").pop() ?? "");
  return last.replace(/^\d+px-/, "").replace(/^(?:File|Fájl):/i, "").toLowerCase();
};

let curatedFiles: Set<string> | null = null;
let curatedFrom: readonly CuratedTown[] | null = null;
function isCuratedPicture(url: string): boolean {
  const towns = curatedTowns();
  if (!curatedFiles || curatedFrom !== towns) {
    curatedFiles = new Set(towns.flatMap((t) => [...t.heroes, ...t.gallery].map((p) => fileKey(p.url))));
    curatedFrom = towns;
  }
  return curatedFiles.has(fileKey(url));
}

/** The file's own words (its title, else the file name of its page / url) — for the „names the town” test. */
function titleOf(p: TownHeroLike): string {
  const raw = p.title ?? (p.pageUrl ? fileKey(p.pageUrl) : fileKey(p.url));
  return raw.replace(/\.[a-z0-9]{3,4}$/i, "").replace(/[_]+/g, " ");
}

/**
 * Why this picture may NOT open the town's page — null when it shows the town. Pure: the picker, the set reader,
 * the chain's re-allotment and the render gate share it.
 */
export function townHeroRefusal(p: TownHeroLike, city: string): string | null {
  const tier = p.pick?.tier ?? p.tier ?? "town";
  const km = p.pick?.km ?? p.km;
  if (tier === "town") return null;
  if (isCuratedPicture(p.url)) return null;
  if (city && namesTown(titleOf(p), city)) return null;
  if (tier === "land") {
    if (km === undefined) return "a környék képe hely-adat nélkül";
    return km <= TOWN_HERO_LAND_MAX_KM ? null : `a környék képe ${km.toFixed(1)} km-re készült`;
  }
  return "régió- vagy megyekép, nem a település";
}

/**
 * The set as a page may use it: heroes that show the town only. A refused „landscape around” picture stays in the
 * gallery (labelled „a környék tája” there); a refused region picture leaves the set.
 */
export function townHeroesOnly<T extends TownPick>(set: { heroes: readonly T[]; gallery: readonly T[] }, city: string): { heroes: T[]; gallery: T[] } {
  const heroes = set.heroes.filter((p) => !townHeroRefusal(p, city));
  const moved = set.heroes.filter((p) => townHeroRefusal(p, city) && p.tier === "land");
  const seen = new Set(heroes.map((p) => p.url));
  const gallery: T[] = [];
  for (const p of [...set.gallery, ...moved]) {
    if (seen.has(p.url) || p.tier === "region") continue;
    seen.add(p.url);
    gallery.push(p);
  }
  return { heroes, gallery };
}
