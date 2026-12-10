// THE PLACE OF A PIXABAY PICTURE FROM ITS OWN TAGS (12-10 — shared by scripts/stock-harvest-pixabay.mts and the probe
// calibration scripts/stock-probe-calibrate.mts). See the harvester's header for the rule.
import { readFileSync } from "node:fs";
import { landscapeUnitAt } from "../src/engine/landscapeUnit.js";

export const fold = (x: string): string => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

// ── ① THE GAZETTEER ──────────────────────────────────────────────────────────────────────────────────────────────────
/** The words that name the country on a tag (an island or a coast region of it counts). */
export const COUNTRY_WORDS: Record<string, readonly string[]> = {
  HU: ["hungary", "hungarian", "magyarorszag", "magyar", "ungarn", "hongrie", "ungheria", "wegry", "madarsko", "mad'arsko"],
  HR: ["croatia", "croatian", "hrvatska", "kroatien", "croatie", "croazia", "dalmatia", "dalmacija", "dalmatien", "istria", "istra", "kvarner"],
};
/** A tag naming another country: the picture's place is unsure — never taken. */
const FOREIGN_WORDS = ["slovenia", "austria", "italy", "italia", "montenegro", "bosnia", "herzegovina", "serbia", "slovakia", "romania", "ukraine", "germany", "czech", "poland", "greece", "albania", "france", "spain", "portugal", "turkey", "switzerland", "malta", "cyprus"];
/** Named places that are no settlement (a lake, a national park, a range): the point the unit rule uses. */
export const LANDMARKS: Record<string, Record<string, [number, number]>> = {
  HU: { balaton: [46.85, 17.72], "lake balaton": [46.85, 17.72], "balaton lake": [46.85, 17.72], "lake tisza": [47.62, 20.7], "tisza-to": [47.62, 20.7], "danube bend": [47.79, 18.96], dunakanyar: [47.79, 18.96], hortobagy: [47.58, 21.15], "hortobagy national park": [47.58, 21.15], "lake velence": [47.21, 18.6], "velencei-to": [47.21, 18.6], pilis: [47.68, 18.88], matra: [47.87, 19.95], bukk: [48.07, 20.5], mecsek: [46.15, 18.2] },
  HR: { plitvice: [44.88, 15.62], "plitvice lakes": [44.88, 15.62], kornati: [43.82, 15.3], velebit: [44.53, 15.48], paklenica: [44.36, 15.47], biokovo: [43.32, 17.05], "krka national park": [43.8, 15.97], "krka waterfalls": [43.8, 15.97] },
};
export const gazetteer = new Map<string, Map<string, [number, number]>>();
for (const cc of Object.keys(COUNTRY_WORDS)) {
  const g = new Map<string, [number, number]>();
  const dup = new Set<string>();
  try {
    for (const r of JSON.parse(readFileSync(`src/countryLexicon/settlements/${cc.toLowerCase()}.json`, "utf8")).settlements as (string | number)[][]) {
      const n = fold(String(r[0]));
      // a short name is an ordinary word too often (Aba, Ős …); a name twice in the country names no one place
      if (n.length < 4) continue;
      if (g.has(n)) dup.add(n);
      g.set(n, [Number(r[1]), Number(r[2])]);
    }
  } catch {
    /* no lexicon: landmarks only */
  }
  for (const d of dup) g.delete(d);
  for (const [n, p] of Object.entries(LANDMARKS[cc] ?? {})) g.set(n, p);
  gazetteer.set(cc, g);
}

export interface Hit {
  id: number;
  pageURL: string;
  tags: string;
  largeImageURL: string;
  imageWidth: number;
  imageHeight: number;
  user: string;
  user_id: number;
  likes?: number;
}
export interface Placed {
  unit: string;
  lat: number;
  lon: number;
  place: string;
}
/** The picture's place from its tags, or the reason it has none. */
export function placeOf(h: Hit, cc: string): Placed | string {
  const tags = h.tags.split(",").map(fold).filter(Boolean);
  const words = new Set(tags.flatMap((t) => [t, ...t.split(/[\s-]+/)]));
  if (FOREIGN_WORDS.some((w) => words.has(w))) return "más ország a címkén";
  const g = gazetteer.get(cc)!;
  const named: { name: string; at: [number, number]; landmark: boolean }[] = [];
  for (const t of tags) {
    if (g.has(t)) named.push({ name: t, at: g.get(t)!, landmark: t in (LANDMARKS[cc] ?? {}) });
    else for (const w of t.split(/\s+/)) if (g.has(w) && !COUNTRY_WORDS[cc]!.includes(w)) named.push({ name: w, at: g.get(w)!, landmark: w in (LANDMARKS[cc] ?? {}) });
  }
  if (!named.length) return "nincs ismert hely a címkén";
  if (!named.some((n) => n.landmark) && !COUNTRY_WORDS[cc]!.some((w) => words.has(w))) return "az ország nincs a címkén";
  const units = new Set(named.map((n) => landscapeUnitAt(n.at[0], n.at[1], cc)?.key ?? "nincs"));
  if (units.size !== 1 || units.has("nincs")) return `a címke több tájegységet nevez (${[...units].join(", ")})`;
  // a settlement is the sharper point; a landmark only when it is the one place named
  const best = named.find((n) => !n.landmark) ?? named[0]!;
  return { unit: [...units][0]!, lat: best.at[0], lon: best.at[1], place: best.name };
}

