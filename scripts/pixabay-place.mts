// THE PLACE OF A PIXABAY PICTURE FROM ITS OWN TAGS (12-10 — shared by scripts/stock-harvest-pixabay.mts and the probe
// calibration scripts/stock-probe-calibrate.mts). See the harvester's header for the rule.
import { readFileSync } from "node:fs";
import { landscapeUnitAt } from "../src/engine/landscapeUnit.js";
import { asciiFold } from "../src/text/translit.js";

export const fold = (x: string): string => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

// ── ① THE GAZETTEER ──────────────────────────────────────────────────────────────────────────────────────────────────
/** The words that name the country on a tag (an island or a coast region of it counts). */
export const COUNTRY_WORDS: Record<string, readonly string[]> = {
  HU: ["hungary", "hungarian", "magyarorszag", "magyar", "ungarn", "hongrie", "ungheria", "wegry", "madarsko", "mad'arsko"],
  HR: ["croatia", "croatian", "hrvatska", "kroatien", "croatie", "croazia", "dalmatia", "dalmacija", "dalmatien", "istria", "istra", "kvarner"],
  // 12-14 GR library (coordinator: the GR landscape units get openers; Commons gave 0 of 80 judged „jó” in Aetolia / Arcadia)
  GR: ["greece", "greek", "hellas", "ellada", "griechenland", "grece", "grecia", "crete", "kreta", "cyclades", "dodecanese", "peloponnese", "ionian"],
};
/** A tag naming another country: the picture's place is unsure — never taken. */
const FOREIGN_WORDS = ["slovenia", "austria", "italy", "italia", "montenegro", "bosnia", "herzegovina", "serbia", "slovakia", "romania", "ukraine", "germany", "czech", "poland", "greece", "albania", "france", "spain", "portugal", "turkey", "switzerland", "malta", "cyprus"];
/** Named places that are no settlement (a lake, a national park, a range): the point the unit rule uses. */
export const LANDMARKS: Record<string, Record<string, [number, number]>> = {
  HU: { balaton: [46.85, 17.72], "lake balaton": [46.85, 17.72], "balaton lake": [46.85, 17.72], "lake tisza": [47.62, 20.7], "tisza-to": [47.62, 20.7], "danube bend": [47.79, 18.96], dunakanyar: [47.79, 18.96], hortobagy: [47.58, 21.15], "hortobagy national park": [47.58, 21.15], "lake velence": [47.21, 18.6], "velencei-to": [47.21, 18.6], pilis: [47.68, 18.88], matra: [47.87, 19.95], bukk: [48.07, 20.5], mecsek: [46.15, 18.2] },
  HR: { plitvice: [44.88, 15.62], "plitvice lakes": [44.88, 15.62], kornati: [43.82, 15.3], velebit: [44.53, 15.48], paklenica: [44.36, 15.47], biokovo: [43.32, 17.05], "krka national park": [43.8, 15.97], "krka waterfalls": [43.8, 15.97] },
  // the English names of islands and sights (the lexicon's transliteration gives Kerkyra, Rodos — a tag says Corfu, Rhodes);
  // Crete is two units and names none of them
  GR: { corfu: [39.62, 19.92], rhodes: [36.43, 28.22], mykonos: [37.45, 25.35], santorini: [36.42, 25.43], thira: [36.42, 25.43], naxos: [37.1, 25.38], paros: [37.08, 25.15], milos: [36.7, 24.42], zakynthos: [37.78, 20.9], zante: [37.78, 20.9], kefalonia: [38.2, 20.5], cephalonia: [38.2, 20.5], lefkada: [38.7, 20.65], ithaca: [38.37, 20.72], skiathos: [39.16, 23.49], skopelos: [39.12, 23.72], hydra: [37.35, 23.47], thassos: [40.68, 24.65], meteora: [39.72, 21.63], "mount olympus": [40.09, 22.36], olympus: [40.09, 22.36], "samaria gorge": [35.29, 23.96], "vikos gorge": [39.95, 20.73], navagio: [37.86, 20.62], "shipwreck beach": [37.86, 20.62], balos: [35.58, 23.59], elafonisi: [35.27, 23.54], myrtos: [38.34, 20.53], "lake kerkini": [41.21, 23.13], "lake plastira": [39.25, 21.75], zagori: [39.87, 20.8], mani: [36.65, 22.4], pelion: [39.4, 23.05], monemvasia: [36.69, 23.05], nafplio: [37.57, 22.8], nafplion: [37.57, 22.8] },
};
export const gazetteer = new Map<string, Map<string, [number, number]>>();
for (const cc of Object.keys(COUNTRY_WORDS)) {
  const g = new Map<string, [number, number]>();
  const dup = new Set<string>();
  try {
    for (const r of JSON.parse(readFileSync(`src/countryLexicon/settlements/${cc.toLowerCase()}.json`, "utf8")).settlements as (string | number)[][]) {
      // a Greek / Cyrillic name is matched in its Latin form (a Pixabay tag is Latin: „Πάργα” → parga)
      const n = /[^\u0000-\u024f]/.test(String(r[0])) ? asciiFold(String(r[0])) : fold(String(r[0]));
      // a short name is an ordinary word too often (Aba, Ős …); a name twice in the country names no one place
      if (n.length < 4) continue;
      // the same place written twice (GR: „Πάργα” and „Parga” both give parga) is ONE place — only a name at two spots
      // (≥ 0.05° apart, ~5 km) names no one place
      const at: [number, number] = [Number(r[1]), Number(r[2])];
      const was = g.get(n);
      if (was && (Math.abs(was[0] - at[0]) >= 0.05 || Math.abs(was[1] - at[1]) >= 0.05)) dup.add(n);
      if (!was) g.set(n, at);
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
  if (FOREIGN_WORDS.some((w) => words.has(w) && !COUNTRY_WORDS[cc]!.includes(w))) return "más ország a címkén";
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

