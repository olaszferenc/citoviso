// A LODGING MAILBOX THAT NAMES ANOTHER PLACE IS ANOTHER LODGING'S (coordinator 2026-12-02, the
// quality colleague's 14:17 sample: „Klára Vendégház” in Somlóvásárhely carried
// klaravendeghazkisleta@gmail.com — the Klára Vendégház of Kisléta, ~300 km away; a namesake's
// address taken for this lead).
//
// The rule: strip from the mailbox's local part — and from its domain's own label — every lodging
// word (the countries' `typeWords`, `portalTypeWords`, `lodgingMailboxWords`) and every word of the
// lead's own name; what is left is a settlement's name of the lead's country (the gazetteer,
// settlementGazetteer.ts), and that settlement is not the lead's own place — not its city, and not
// within OWN_PLACE_KM of its pin or of its city → the address is not this lodging's: not offered,
// not mailed (foreignMailboxReason, read by the curator's save, the approval page and every send
// gate).
//
// Guards against false hits (each measured on prod 2026-12-02):
//   · the address must ALSO carry a lodging word: a place word with only names around it
//     with nothing else is a person's mailbox far more often (davor1304@, egyed66@, kokeny1949@ —
//     first names and surnames that are villages too: gyula.karika@, forizs.szabolcs@, nives.rajic@)
//     — and the town's own office (publicBodyMailbox ④);
//   · a piece of the lead's own compound city or name is its own (Karos ← Zalakaros, Tárkány ←
//     Felsőtárkány, Bodony ← Kétbodony);
//   · common words that are also villages (lexicon `commonPlaceWords`: Udvar, Lovas, Liget, Patak …);
//   · a settlement name shorter than MIN_TOWN_LEN letters is never read (Ság, Bér, Ete, Pula…);
//   · a landscape word (lexicon `landscapeWords`: Balaton, Mátra, Tisza, Istra, Dalmacija …) that is
//     also some village's name is not a settlement here;
//   · a town in the lead's own name is removed with the name („Hévízi Apartman” in Keszthely);
//   · a town within OTHER_TOWN_OWN_KM (35 km) is the lead's region (see the constant);
//   · no place on the lead (no city in the gazetteer and no pin) → not judged.
//
// ANOTHER COUNTRY'S PLACE (QA-1 2026-12-28: „Agave Suites Szeged” ← agavesuiteschania@gmail.com — the Agave Suites
// of Chania, Crete; the name alone matched): the same read against every OTHER country's TOWNS (OSM city|town,
// settlementGazetteer.townKeys — never its villages: Berek, Varos, Porti, Milina are words and surnames of ours; a
// name of FOREIGN_MIN_TOWN_LEN+ letters, beyond OTHER_TOWN_OWN_KM of the lead — a town over the border nearby stays
// the lead's region) and against every other country's landscape words (island, region: crete, dalmacija, algarve),
// unless the lead's own country lists the word too. The same guards hold (a lodging word must be there, the lead's
// own name and town are removed first, a common place word of either country is no place).
import { foldWord, lexList, allCountryLexicons } from "../countryLexicon.js";
import { FREEMAIL } from "./contactLedger.js";
import { hasGazetteer, nearestKm, placeKey, settlementByKey, townKeys, type Settlement } from "./settlementGazetteer.js";

/**
 * The lead's own place: its city, or within this distance of its pin / its city. Not 10 km: a
 * lodging names the riviera's or the lake's town nearby (measured 2026-12-02: makarska@ 11 km,
 * dubrovnikvilla@ 22, zadarvillas 23–31, villa…korcula@ 28–34 km — all the lodging's own).
 */
export const OTHER_TOWN_OWN_KM = 35;
/** Shorter settlement names are everyday syllables in a mailbox (Ság, Bér, Ete). */
export const MIN_TOWN_LEN = 5;
/** Another country's settlement is read from this length on (its short names are more often a word of ours). */
export const FOREIGN_MIN_TOWN_LEN = 5;

/** The other countries' (iso2) with a gazetteer, and every country's landscape words (keyed) with their countries. */
function foreignPlaceSources(own: string): { readonly gaz: readonly string[]; readonly landscape: ReadonlyMap<string, string> } {
  const gaz: string[] = [];
  const landscape = new Map<string, string>();
  const ownLand = new Set(lexList(own, "landscapeWords").map(placeKey));
  for (const l of allCountryLexicons()) {
    const iso = l.iso2.toUpperCase();
    if (iso === own) continue;
    if (hasGazetteer(iso)) gaz.push(iso);
    for (const w of lexList(iso, "landscapeWords")) {
      const k = placeKey(w);
      if (k.length >= MIN_TOWN_LEN && !ownLand.has(k) && !landscape.has(k)) landscape.set(k, iso);
    }
  }
  return { gaz, landscape };
}

/** Every country's common place words (Marina, Petra, Monte …), keyed: a word anyone's mailbox may carry. */
let commonAllCache: Set<string> | null = null;
function commonPlaceWordsAll(): ReadonlySet<string> {
  if (commonAllCache) return commonAllCache;
  commonAllCache = new Set(allCountryLexicons().flatMap((l) => lexList(l.iso2, "commonPlaceWords").map(placeKey)));
  return commonAllCache;
}
export interface MailboxPlaceLead {
  readonly name?: string | null;
  readonly city?: string | null;
  readonly country?: string | null;
  readonly lat?: number | null;
  readonly lng?: number | null;
}

let lodgingCache: readonly string[] | null = null;
/** Every country's lodging words, keyed, longest first (removed before the rest is read). */
function lodgingWords(): readonly string[] {
  if (lodgingCache) return lodgingCache;
  const set = new Set<string>();
  for (const l of allCountryLexicons()) {
    for (const key of ["typeWords", "portalTypeWords", "lodgingMailboxWords"]) {
      for (const w of lexList(l.iso2, key)) {
        const k = placeKey(w);
        if (k.length >= 3) set.add(k);
      }
    }
  }
  lodgingCache = [...set].sort((a, b) => b.length - a.length);
  return lodgingCache;
}

/** The lead's name words, keyed, with the -i stem of a place adjective („Kakasvári” → kakasvar). */
function nameWords(name: string | null | undefined): string[] {
  if (!name) return [];
  const out = new Set<string>();
  for (const w of foldWord(name).split(/[^a-z0-9]+/)) {
    const k = placeKey(w);
    if (k.length < 3) continue;
    out.add(k);
    if (k.length >= 6 && k.endsWith("i")) out.add(k.slice(0, -1));
  }
  return [...out].sort((a, b) => b.length - a.length);
}

/** Remove every occurrence of `words` from `s`; the pieces left, and whether anything was removed. */
function strip(s: string, words: readonly string[]): { pieces: string[]; removed: boolean } {
  // `removed`: a word of `words` was found (the caller passes which list counts).
  let pieces = [s];
  let removed = false;
  for (const w of words) {
    const next: string[] = [];
    for (const p of pieces) {
      if (!p.includes(w)) {
        next.push(p);
        continue;
      }
      removed = true;
      next.push(...p.split(w).filter(Boolean));
    }
    pieces = next;
  }
  return { pieces, removed };
}

function ownPlaceOf(lead: MailboxPlaceLead, country: string): readonly (readonly [number, number])[] | null {
  const pts: (readonly [number, number])[] = [];
  if (lead.lat != null && lead.lng != null && Number.isFinite(lead.lat) && Number.isFinite(lead.lng)) {
    pts.push([lead.lat, lead.lng]);
  }
  const c = lead.city ? settlementByKey(country, placeKey(lead.city)) : null;
  if (c) pts.push(...c.points);
  return pts.length ? pts : null;
}

/**
 * The other settlement this mailbox names (and how far it lies from the lead's own place), or null.
 * Pure.
 */
export function otherTownInMailbox(
  email: string | null | undefined,
  lead: MailboxPlaceLead | undefined,
): { readonly town: string; readonly km: number | null; readonly country?: string } | null {
  const e = (email ?? "").trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at <= 0 || !lead) return null;
  const country = (lead.country ?? "").trim().toUpperCase();
  if (!country) return null;
  const own = ownPlaceOf(lead, country);
  if (!own) return null;
  const cityKey = lead.city ? placeKey(lead.city) : "";
  const landscape = new Set(lexList(country, "landscapeWords").map(placeKey));
  const domain = e.slice(at + 1);
  const labels = domain.split(".").filter(Boolean);
  // The parts that are the lodging's own words: the local part, and the domain's own label unless the
  // domain is a free provider's (gmail …) — the provider's name is no one's place.
  const parts = [e.slice(0, at)];
  if (labels.length >= 2 && !FREEMAIL.test(`@${domain}`)) parts.push(labels[labels.length - 2]!);
  const nameKeys = nameWords(lead.name);
  const leadNameKey = placeKey(lead.name ?? "");
  const common = new Set(lexList(country, "commonPlaceWords").map(placeKey));
  const foreign = foreignPlaceSources(country);
  const commonAll = commonPlaceWordsAll();
  for (const part of parts) {
    const key = placeKey(part).replace(/[0-9]+/g, " ");
    for (const chunk of key.split(" ").filter(Boolean)) {
      // A lodging word must be there: without one it is a person's mailbox (gyula.karika@, nives.rajic@).
      const lodging = strip(chunk, lodgingWords());
      if (!lodging.removed) continue;
      const pieces = lodging.pieces.flatMap((p) => strip(p, nameKeys).pieces);
      for (const piece of pieces) {
        for (const k of piece.length >= 7 && piece.endsWith("i") ? [piece, piece.slice(0, -1)] : [piece]) {
          if (k.length < MIN_TOWN_LEN || landscape.has(k) || common.has(k)) continue;
          // Part of the lead's own compound place or name: Karos ← Zalakaros, Tárkány ← Felsőtárkány.
          if (cityKey.includes(k) || leadNameKey.includes(k)) continue;
          const s: Settlement | null = settlementByKey(country, k);
          if (s) {
            let km = Infinity;
            for (const p of own) km = Math.min(km, nearestKm(s, p));
            if (km > OTHER_TOWN_OWN_KM) return { town: s.name, km: Math.round(km) };
            continue;
          }
          // Another country's place (QA-1 12-28): its island / region, or its settlement far from the lead.
          if (commonAll.has(k)) continue;
          const land = foreign.landscape.get(k);
          if (land) return { town: k, km: null, country: land };
          if (k.length < FOREIGN_MIN_TOWN_LEN) continue;
          for (const iso of foreign.gaz) {
            if (!townKeys(iso).has(k)) continue;
            const f = settlementByKey(iso, k);
            if (!f) continue;
            let km = Infinity;
            for (const p of own) km = Math.min(km, nearestKm(f, p));
            // A Greek / Cyrillic display name is shown in its Latin key (Χανιά → Chania): the operator reads Latin.
            const town = /^[\p{Script=Latin}\s'’.-]+$/u.test(f.name) ? f.name : k.charAt(0).toUpperCase() + k.slice(1);
            if (km > OTHER_TOWN_OWN_KM) return { town, km: Math.round(km), country: iso };
          }
        }
      }
    }
  }
  return null;
}

/** Why this address is another place's lodging's, not this lead's (Hungarian, operator-facing), or null. */
export function otherTownMailboxReason(
  email: string | null | undefined,
  lead: MailboxPlaceLead | undefined,
): string | null {
  const t = otherTownInMailbox(email, lead);
  if (!t) return null;
  const e = (email ?? "").trim().toLowerCase();
  if (t.country && t.km == null) return `a(z) ${e} egy másik ország tájának (${t.town}, ${t.country}) szállásának címe — nincs egyezés, nem a leadé`;
  if (t.country) return `a(z) ${e} egy másik ország településének (${t.town}, ${t.country}, ${t.km} km-re a lead helyétől) szállásának címe — nincs egyezés, nem a leadé`;
  return `a(z) ${e} egy másik település (${t.town}, ${t.km} km-re a lead helyétől) szállásának címe — nincs egyezés, nem a leadé`;
}
