// The SETTLEMENT GAZETTEER of a country: every settlement's name and point, as DATA
// (src/countryLexicon/settlements/<iso2>.json), read by the rules that ask "is this word a town?"
// and "is this town near that point?" (publicBodyMailbox.ts, lodgingMatch.ts).
//
// Why (coordinator 2026-12-02, quality colleague's report): the lead „Kocsér” — a bare town name
// out of Maps — had its plan on the owner's approval page with jegyzo@kocser.hu, the town clerk of
// another village, as its only contact. Neither "this name is a town, not a lodging" nor "this
// mailbox is the town hall's" could be decided without knowing the towns of the country.
//
// Sources (one file per country, the `source` field of each file says which):
//   · HU — Wikidata, every item with a KSH settlement code (P939), its Hungarian label and its
//     coordinate (P625): 3 177 settlements (fetched 2026-12-02);
//   · HR — OpenStreetMap (ODbL), place=city|town|village nodes inside ISO3166-1=HR: 6 021 names
//     (fetched 2026-12-02; one name may stand for several places, each point is kept).
// A new country = a new data file; no file → every rule that needs it stays silent for that
// country (it never invents a town). scripts/public-body-mailbox-check.mts asserts that every
// country lexicon has its gazetteer.
//
// File shape: { iso2, source, settlements: [[name, lat, lon, lat, lon, …], …] }.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { transliterate } from "../text/translit.js";

const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "countryLexicon", "settlements");

export interface Settlement {
  readonly name: string;
  readonly points: readonly (readonly [number, number])[];
}

interface Gazetteer {
  readonly byKey: ReadonlyMap<string, Settlement>;
}

const cache = new Map<string, Gazetteer | null>();

/**
 * The comparison key of a place word: folded (lower case, diacritics stripped, đ → d) and every
 * non-letter/digit dropped — "Biograd na Moru" → "biogradnamoru", "Nagy-börzsöny" → "nagyborzsony".
 * A domain label is keyed the same way ("biogradnamoru.hr", "nagy-borzsony.hu").
 * A Greek / Cyrillic name is transliterated first (ELOT 743 / BDS: "Χανιά" → "chania", the key of the
 * domain chania.gr too); a Latin name's key is byte for byte the old one.
 */
export function placeKey(s: string): string {
  return transliterate(s)
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/đ/g, "d")
    .replace(/ł/g, "l")
    .replace(/[^a-z0-9]/g, "");
}

function load(iso: string | null | undefined): Gazetteer | null {
  const cc = (iso ?? "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc)) return null;
  if (cache.has(cc)) return cache.get(cc) ?? null;
  const file = join(DIR, `${cc.toLowerCase()}.json`);
  let g: Gazetteer | null = null;
  if (existsSync(file)) {
    const raw = JSON.parse(readFileSync(file, "utf8")) as { iso2: string; settlements: (string | number)[][] };
    if (raw.iso2 !== cc) throw new Error(`[settlementGazetteer] ${file}: iso2 "${raw.iso2}" ≠ ${cc}`);
    const byKey = new Map<string, { name: string; points: [number, number][] }>();
    for (const row of raw.settlements) {
      const name = String(row[0] ?? "");
      const k = placeKey(name);
      if (!k) continue;
      const e = byKey.get(k) ?? byKey.set(k, { name, points: [] }).get(k)!;
      for (let i = 1; i + 1 < row.length; i += 2) e.points.push([Number(row[i]), Number(row[i + 1])]);
    }
    g = { byKey };
  }
  cache.set(cc, g);
  return g;
}

const TOWN_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "countryLexicon", "towns");
const townCache = new Map<string, ReadonlySet<string> | null>();

/**
 * The country's TOWNS (OpenStreetMap place=city|town, src/countryLexicon/towns/<iso2>.json — every name form, keyed):
 * the notable places, not the villages. Another country's place a mailbox names is read only from this list
 * (mailboxTownMismatch.ts, QA-1 12-28): its villages are too often a word or a surname of ours (Berek, Varos, Porti,
 * Milina — prod 2026-12-28). No file → an empty set (the rule stays silent for that country).
 */
export function townKeys(iso: string | null | undefined): ReadonlySet<string> {
  const cc = (iso ?? "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc)) return new Set();
  if (!townCache.has(cc)) {
    const file = join(TOWN_DIR, `${cc.toLowerCase()}.json`);
    let set: Set<string> | null = null;
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, "utf8")) as { iso2: string; towns: string[] };
      if (raw.iso2 !== cc) throw new Error(`[settlementGazetteer] ${file}: iso2 "${raw.iso2}" ≠ ${cc}`);
      set = new Set(raw.towns.map(placeKey).filter(Boolean));
    }
    townCache.set(cc, set);
  }
  return townCache.get(cc) ?? new Set();
}

/** Does this country have a gazetteer file? */
export function hasGazetteer(iso: string | null | undefined): boolean {
  return load(iso) !== null;
}

/** The settlement of the country whose key is `key` (placeKey), or null (or no gazetteer). */
export function settlementByKey(iso: string | null | undefined, key: string): Settlement | null {
  return load(iso)?.byKey.get(key) ?? null;
}

/** Great-circle distance in km. */
export function haversineKm(a: readonly [number, number], b: readonly [number, number]): number {
  const R = 6371;
  const rad = (d: number): number => (d * Math.PI) / 180;
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** The distance from `p` to the NEAREST place of that name (one name may be several villages). */
export function nearestKm(s: Settlement, p: readonly [number, number]): number {
  let best = Infinity;
  for (const q of s.points) best = Math.min(best, haversineKm(p, q));
  return best;
}
