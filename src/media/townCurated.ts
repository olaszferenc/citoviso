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

/** The file's own words, original case (its title, else the file name of its page / url). */
function rawTitleOf(p: TownHeroLike): string {
  const last = (u: string) => decodeURIComponent((u.split("?")[0] ?? "").split("/").pop() ?? "").replace(/^\d+px-/, "").replace(/^(?:File|Fájl):/i, "");
  const raw = p.title ?? (p.pageUrl ? last(p.pageUrl) : last(p.url));
  return raw.replace(/\.[a-z0-9]{3,4}$/i, "").replace(/[_]+/g, " ");
}

const unaccent = (x: string): string => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const escRe = (x: string): string => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The town's name glued to a following capital („GyulaTrebitsch”, „SzabolcsKiss”) — a person's name. */
function gluedName(city: string): RegExp {
  // a photographer's tag glued on is no name („NagymarosFotoThalerTamas5”, „GyulaIMG_0042”)
  return new RegExp(`${escRe(unaccent(city))}(?=[A-Z])(?!Fot[oó]|Photo|Kep|Img|IMG|DSC|Pano|View|Latkep|Kilatas|Panorama)`, "g");
}

/** Does the title carry the town's name only as part of a person's name (glued to another capitalised word)? */
export function personNamedTitle(title: string, city: string): boolean {
  const t = unaccent(title);
  if (!gluedName(city).test(t)) return false;
  return !namesTown(t.replace(gluedName(city), " "), city);
}

/** Does the title name the town AS A PLACE (an occurrence glued into a person's name does not count)? */
export function titleNamesTownAsPlace(title: string, city: string): boolean {
  return namesTown(unaccent(title).replace(gluedName(city), " "), city);
}

/**
 * A GRAVE / BURIAL subject named in a file title or a Commons category (coordinator 12-15: a Greek town gallery showed a
 * Mycenaean tholos tomb). Graves, cemeteries, tombs, burial chambers, mausoleums, necropolises, ossuaries — any country,
 * any language the uploaders name their files in (EN, HU, HR/SR/BS/SL, DE, IT, ES/PT, FR, CZ/SK/PL, RO, TR, EL).
 * Word edges are written out where a short stem is also a place or a word (Tombolo, Grobnik, Gravedona, Sir, Κοίμηση).
 */
export const GRAVE_SUBJECT = new RegExp(
  [
    // English / Latin-rooted
    String.raw`\btombs?\b`, String.raw`\btombstones?\b`, "tholo[si]", "burial", "necropol", "nekropol", "mausole", "mauzole", "mauzóle",
    "cemeter", "graveyard", String.raw`\bgraves?\b`, "gravestone", "headstone", "sepulch", "sepulcr", "sepolcr", "ossuar", "ossari",
    String.raw`\bcrypts?\b`, "catacomb", "katakomb", "tumul", "dolmen", "kurgan", "cenotaph",
    // German
    "friedhof", "grabmal", "grabstätte", "grabstein", String.raw`\bgruft\b`,
    // Hungarian (the bare „sír” only as a whole word — „sírja”, „sírok” — never „Sir” or „sírás”)
    "temető", "sírkert", "sírkő", "sírkövek", "sírbolt", "sírkamra", "sírhalom", "sírdomb", "síremlék", String.raw`\bsír(?:ja|juk|ok|hely)?(?![a-záéíóöőúüű])`, "kripta", "türb",
    // Croatian / Serbian / Bosnian / Slovene
    "groblj", String.raw`\bgrob\b`, "grobnic", "grobovi", "nadgrob", "stećak", "stećci", "pokopališč",
    // Italian / Spanish / Portuguese / French / Romanian
    "cimitero", String.raw`\btomb[ae]\b`, "tombeau", "cimeti[eè]re", "cementerio", "cemitério", "cemiterio", String.raw`\btumba\b`, "cimitir", "mormânt", "morminte",
    // Czech / Slovak / Polish / Turkish
    "hřbitov", "cintorín", "cmentarz", "grobowiec", "mezarlı",
    // Greek (with and without the accent)
    "τ[άα]φος", "τ[άα]φοι", "τ[άα]φων", "τ[άα]φου", "ταφικ", "ταφ[ήη]", "νεκροταφ", "νεκρ[οό]πολ", "μαυσωλ", "κοιμητ[ήη]ρ", "θολωτ[όο]ς τ[άα]φ",
  ].join("|"),
  "i",
);

/** Does this text (a file title, a Commons category list) name a grave / burial subject (GRAVE_SUBJECT)? */
export function graveSubject(text: string): boolean {
  return GRAVE_SUBJECT.test(text.replace(/[_]+/g, " ").normalize("NFC"));
}

/**
 * ANOTHER LODGING named in a file title (PT launch 12-17, coordinator — the reviewer held two São Teotónio plans whose
 * gallery showed „48 Zambujeira do Mar Hostel”, another business's picture as the town): a hotel, hostel, resort,
 * guesthouse, apartment house … is a competitor, never a picture of the town — any tier, hero and gallery, any country.
 * Only the unambiguous business words (never „villa / vila / casa / quinta”, which are also places and street names).
 */
export const LODGING_SUBJECT = new RegExp(
  "(?:^|[^\\p{L}])(?:" +
    [
      "hotels?", "hostels?", "resorts?", "aparthotel", "apartments", "apartamentos", "apartmani", "apartmanok", "apartmanház",
      "guest ?house", "guesthouses", "pension", "pensão", "pensao", "pansion", "panzió", "vendégház", "alojamento", "b&b",
      "bed and breakfast", "motel", "airbnb", "ξενοδοχείο", "ξενοδοχεία",
    ].join("|") +
    ")(?![\\p{L}])",
  "iu",
);

export function lodgingSubject(text: string): boolean {
  return LODGING_SUBJECT.test(text.replace(/[_]+/g, " ").normalize("NFC"));
}

/**
 * Why this picture may NOT open the town's page — null when it shows the town. Pure: the picker, the set reader,
 * the chain's re-allotment and the render gate share it.
 */
export function townHeroRefusal(p: TownHeroLike, city: string): string | null {
  const tier = p.pick?.tier ?? p.tier ?? "town";
  const km = p.pick?.km ?? p.km;
  if (isCuratedPicture(p.url)) return null;
  // 12-15 (coordinator; a Greek gallery showed a tholos tomb): a grave, a cemetery, a tomb is no picture of a town — on any
  // tier, hero and gallery alike. Applied at read time, by the chain and by the render gate, so a stored set and a stored
  // pass meet it without a re-pick (mockRenderGate.TOWN_RULE_STAMP 4; another lodging and the coordinate-less namesake: 5).
  if (graveSubject(rawTitleOf(p))) return "sír / temető a képen (fájlcím)";
  if (lodgingSubject(rawTitleOf(p))) return "másik szállás képe (fájlcím)";
  // v7 (coordinator 11-29, Gyula: „GyulaTrebitschRapsfeld.jpg”, a film producer's portrait): the town's name glued to
  // another capitalised word is a person's name, not the place — on any tier.
  if (city && personNamedTitle(rawTitleOf(p), city)) return "a fájlcímben a település neve személynév része";
  if (tier === "town") return null;
  // 12-17 (PT launch, Salvada: three Spanish „Sierra Salvada” files, no coordinate, in the Portuguese Salvada's gallery):
  // a LANDSCAPE (a text-search hit the picker could not tie to the town) is proven by its title only together with a
  // coordinate — the title alone never proves the place (a namesake mountain / village across a border names it too; the
  // picker's own v7b rule for the town tier says the same). A region picture comes from the town's own region chain.
  if (city && (km !== undefined || tier !== "land") && titleNamesTownAsPlace(rawTitleOf(p), city)) return null;
  if (tier === "land") {
    if (km === undefined) return "a környék képe hely-adat nélkül";
    return km <= TOWN_HERO_LAND_MAX_KM ? null : `a környék képe ${km.toFixed(1)} km-re készült`;
  }
  return "régió- vagy megyekép, nem a település";
}

/** The set as a page may use it: only pictures that show the town (townHeroRefusal), heroes and gallery alike. */
export function townHeroesOnly<T extends TownPick>(set: { heroes: readonly T[]; gallery: readonly T[] }, city: string): { heroes: T[]; gallery: T[] } {
  // v7 (coordinator 11-29, Gyula: Doboz, the next village 12.5 km off, in the gallery): the gallery obeys the same
  // rule — a picture that does not show the town leaves the set, hero or gallery.
  // Brief hero-kopar-szikla-vis (2026-12-01): a hero the barren-hero look measured as bare rock / a mountain face over a
  // town strip (TownPick.barren) opens no page — it leaves the heroes, the next one (or the base hero) takes its place.
  // 12-06: a stored picture the chain's signage look marked (TownPick.sign — a campaign banner, a billboard, big lettering:
  // mockRefresh.markSignagePictures) leaves the set, hero and gallery alike.
  const heroes = set.heroes.filter((p) => !townHeroRefusal(p, city) && !(p as { barren?: string }).barren && !(p as { sign?: string }).sign);
  const seen = new Set(heroes.map((p) => p.url));
  const gallery: T[] = [];
  for (const p of set.gallery) {
    if (seen.has(p.url) || p.tier === "region" || townHeroRefusal(p, city) || (p as { sign?: string }).sign) continue;
    seen.add(p.url);
    gallery.push(p);
  }
  return { heroes, gallery };
}
