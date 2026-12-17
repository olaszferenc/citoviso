// THE PLACE OF A PIXABAY PICTURE FROM ITS OWN TAGS (12-10 — shared by scripts/stock-harvest-pixabay.mts and the probe
// calibration scripts/stock-probe-calibrate.mts). See the harvester's header for the rule.
import { readFileSync } from "node:fs";
import { LANDSCAPE_UNITS, landscapeUnitAt } from "../src/engine/landscapeUnit.js";
import { asciiFold } from "../src/text/translit.js";

export const fold = (x: string): string => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

// ── ① THE GAZETTEER ──────────────────────────────────────────────────────────────────────────────────────────────────
/** The words that name the country on a tag (an island or a coast region of it counts). */
export const COUNTRY_WORDS: Record<string, readonly string[]> = {
  HU: ["hungary", "hungarian", "magyarorszag", "magyar", "ungarn", "hongrie", "ungheria", "wegry", "madarsko", "mad'arsko"],
  HR: ["croatia", "croatian", "hrvatska", "kroatien", "croatie", "croazia", "dalmatia", "dalmacija", "dalmatien", "istria", "istra", "kvarner"],
  // 12-14 GR library (coordinator: the GR landscape units get openers; Commons gave 0 of 80 judged „jó” in Aetolia / Arcadia)
  GR: ["greece", "greek", "hellas", "ellada", "griechenland", "grece", "grecia", "crete", "kreta", "cyclades", "dodecanese", "peloponnese", "ionian"],
  // 12-17 PT library (coordinator: Costa Vicentina + Alentejo first, the GR pattern; Commons CC0 gave 0 of 1338 near files)
  PT: ["portugal", "portuguese", "portugues", "portugal's", "portugiesisch", "portogallo", "algarve", "alentejo"],
};
/** A tag naming another country: the picture's place is unsure — never taken. */
const FOREIGN_WORDS = ["espana", "andalusia", "andalucia", "galicia", "brazil", "brasil", "slovenia", "austria", "italy", "italia", "montenegro", "bosnia", "herzegovina", "serbia", "slovakia", "romania", "ukraine", "germany", "czech", "poland", "greece", "albania", "france", "spain", "portugal", "turkey", "switzerland", "malta", "cyprus"];
/** Named places that are no settlement (a lake, a national park, a range): the point the unit rule uses. */
export const LANDMARKS: Record<string, Record<string, [number, number]>> = {
  HU: { balaton: [46.85, 17.72], "lake balaton": [46.85, 17.72], "balaton lake": [46.85, 17.72], "lake tisza": [47.62, 20.7], "tisza-to": [47.62, 20.7], "danube bend": [47.79, 18.96], dunakanyar: [47.79, 18.96], hortobagy: [47.58, 21.15], "hortobagy national park": [47.58, 21.15], "lake velence": [47.21, 18.6], "velencei-to": [47.21, 18.6], pilis: [47.68, 18.88], matra: [47.87, 19.95], bukk: [48.07, 20.5], mecsek: [46.15, 18.2] },
  HR: { plitvice: [44.88, 15.62], "plitvice lakes": [44.88, 15.62], kornati: [43.82, 15.3], velebit: [44.53, 15.48], paklenica: [44.36, 15.47], biokovo: [43.32, 17.05], "krka national park": [43.8, 15.97], "krka waterfalls": [43.8, 15.97] },
  // the English names of islands and sights (the lexicon's transliteration gives Kerkyra, Rodos — a tag says Corfu, Rhodes);
  // Crete is two units and names none of them
  // the coast and the plain of the south-west by their own names (a Pixabay tag says „Costa Vicentina”, „Ponta da Piedade”)
  PT: { "costa vicentina": [37.6, -8.79], "rota vicentina": [37.6, -8.79], "fishermans trail": [37.55, -8.79], "fisherman's trail": [37.55, -8.79], "cabo sardao": [37.6, -8.82], "cabo de sao vicente": [37.02, -8.99], "cape st vincent": [37.02, -8.99], "cabo sao vicente": [37.02, -8.99], "cape saint vincent": [37.02, -8.99], madeira: [32.75, -16.95], "porto santo": [33.07, -16.34], douro: [41.16, -7.79], "douro river": [41.16, -7.79], "river douro": [41.16, -7.79], "ponta da piedade": [37.08, -8.67], "benagil cave": [37.09, -8.43], "praia da marinha": [37.09, -8.41], "ria formosa": [37.02, -7.85], "serra de monchique": [37.31, -8.56], monchique: [37.32, -8.56], alqueva: [38.2, -7.49], "lake alqueva": [38.2, -7.49], "alqueva lake": [38.2, -7.49], monsaraz: [38.44, -7.38], arrabida: [38.48, -8.98], "serra da arrabida": [38.48, -8.98], comporta: [38.38, -8.78], "cabo da roca": [38.78, -9.5], "serra da estrela": [40.32, -7.61], "douro valley": [41.16, -7.79], "peneda-geres": [41.77, -8.15], geres: [41.73, -8.16] },
  GR: { corfu: [39.62, 19.92], rhodes: [36.43, 28.22], mykonos: [37.45, 25.35], santorini: [36.42, 25.43], thira: [36.42, 25.43], naxos: [37.1, 25.38], paros: [37.08, 25.15], milos: [36.7, 24.42], zakynthos: [37.78, 20.9], zante: [37.78, 20.9], kefalonia: [38.2, 20.5], cephalonia: [38.2, 20.5], lefkada: [38.7, 20.65], ithaca: [38.37, 20.72], skiathos: [39.16, 23.49], skopelos: [39.12, 23.72], hydra: [37.35, 23.47], thassos: [40.68, 24.65], meteora: [39.72, 21.63], "mount olympus": [40.09, 22.36], olympus: [40.09, 22.36], "samaria gorge": [35.29, 23.96], "vikos gorge": [39.95, 20.73], navagio: [37.86, 20.62], "shipwreck beach": [37.86, 20.62], balos: [35.58, 23.59], elafonisi: [35.27, 23.54], myrtos: [38.34, 20.53], "lake kerkini": [41.21, 23.13], "lake plastira": [39.25, 21.75], zagori: [39.87, 20.8], mani: [36.65, 22.4], pelion: [39.4, 23.05], monemvasia: [36.69, 23.05], nafplio: [37.57, 22.8], nafplion: [37.57, 22.8] },
};
export const gazetteer = new Map<string, Map<string, [number, number]>>();
for (const cc of Object.keys(COUNTRY_WORDS)) {
  const g = new Map<string, [number, number]>();
  const dup = new Set<string>();
  const spots = new Map<string, [number, number][]>();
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
      spots.set(n, [...(spots.get(n) ?? []), at]);
    }
  } catch {
    /* no lexicon: landmarks only */
  }
  // 12-17: a name at two spots stays when a landscape unit names it in its own title and exactly one spot lies in that unit —
  // the unit's title town is the famous one (PT: Évora and Porto were dropped for a hamlet namesake; every Évora picture
  // had no place)
  const unitTitles = (LANDSCAPE_UNITS[cc] ?? []).map((u) => ({ key: u.key, words: ` ${fold(u.name).replace(/[^a-z0-9]+/g, " ")} ` }));
  for (const d of dup) {
    const titled = unitTitles.filter((u) => u.words.includes(` ${d} `));
    const inside = titled.length === 1 ? (spots.get(d) ?? []).filter((at) => landscapeUnitAt(at[0], at[1], cc)?.key === titled[0]!.key) : [];
    if (inside.length === 1) g.set(d, inside[0]!);
    else g.delete(d);
  }
  for (const [n, p] of Object.entries(LANDMARKS[cc] ?? {})) g.set(n, p);
  gazetteer.set(cc, g);
}

/** A tag naming an administrative area (district, county, region …) — never the place itself. */
const ADMIN_AREA = /\b(district|distrito|county|zupanija|megye|region|regiao|province|provincia|municipality|concelho|regional unit|periphery|prefecture)$|^(district|distrito|county|zupanija|region|regiao|province|provincia|municipality|concelho|municipio|comune|prefecture) (de |do |da |of |di )?/;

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
  // a word naming the country or one of its regions is never a place, as a whole tag either (12-17: the PT lexicon has a
  // hamlet called „Portugal” — every „portugal” tag placed the picture at it, 104 pictures in the wrong unit, and every true
  // place named next to it became „több tájegység”)
  const countryWord = (w: string): boolean => COUNTRY_WORDS[cc]!.includes(w);
  for (const t of tags) {
    // 12-17 (PT: 1644 queries gave 1 placed picture)
    // „Faro District”, „Split-Dalmatia County”: Pixabay's geocoded place line names the town, the region and the country;
    // the region tag names an area, not its seat — the town tag next to it is the place
    if (ADMIN_AREA.test(t)) continue;
    const whole = t.replace(/-/g, " ").replace(/\s+/g, " ");
    if (g.has(whole) && !countryWord(whole)) named.push({ name: whole, at: g.get(whole)!, landmark: whole in (LANDMARKS[cc] ?? {}) });
    // a word inside a longer phrase („church of sao pedro dos clerigos”) is a hamlet's homonym too often: only a short tag
    // („lake bled”, „reguengos de monsaraz”) lends its words
    else if (t.split(/\s+/).length <= 3)
      for (const w of t.split(/\s+/)) if (g.has(w) && !countryWord(w)) named.push({ name: w, at: g.get(w)!, landmark: w in (LANDMARKS[cc] ?? {}) });
  }
  if (!named.length) return "nincs ismert hely a címkén";
  if (!named.some((n) => n.landmark) && !COUNTRY_WORDS[cc]!.some((w) => words.has(w))) return "az ország nincs a címkén";
  const units = new Set(named.map((n) => landscapeUnitAt(n.at[0], n.at[1], cc)?.key ?? "nincs"));
  if (units.size !== 1 || units.has("nincs")) return `a címke több tájegységet nevez (${[...units].join(", ")})`;
  // a settlement is the sharper point; a landmark only when it is the one place named
  const best = named.find((n) => !n.landmark) ?? named[0]!;
  return { unit: [...units][0]!, lat: best.at[0], lon: best.at[1], place: best.name };
}

