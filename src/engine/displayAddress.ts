// The address as a GUEST reads it: without the property's own country (ADR-0338).
//
// The Places scrape stores addresses in Google's international shape — „Balatonfenyves,
// Fenyvesi u. 3a, 8646 Hungary” — and the templates printed it verbatim, so a Hungarian
// page said „Hungary” in its hero, contact block and footer (pilot dispatch 2026-10-07:
// Kisvasút, Vitorlás, AQUA held back for it). The country of a local business is not
// information a guest needs on its own page, and the English name on a Hungarian page
// is a translation bug (§B.18). The stored lead keeps the raw value; only the rendered
// copy drops it. A FOREIGN country in the address stays — that one is information.

import { allCountryLexicons, countryLexicon, foldWord } from "../countryLexicon.js";
import { asciiFold } from "../text/translit.js";

const NAME_LANGS = ["en", "hu", "de", "fr", "it", "es", "pl", "cs", "sk", "ro", "hr", "sl", "nl"];

function countryNames(code: string, pageLang: string | undefined): string[] {
  const out = new Set<string>();
  for (const lang of [pageLang ?? "hu", ...NAME_LANGS]) {
    try {
      const name = new Intl.DisplayNames([lang], { type: "region" }).of(code);
      if (name && name !== code) out.add(name);
    } catch {
      // An unknown page language simply contributes no name.
    }
  }
  return [...out];
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** `address` without a trailing or bracketed name of `country` (ISO-2). Pure. */
export function addressWithoutOwnCountry(
  address: string,
  country: string | undefined,
  pageLang?: string,
): string {
  const code = country?.trim().toUpperCase();
  if (!code || !/^[A-Z]{2}$/.test(code)) return address;
  const names = countryNames(code, pageLang).map(escapeRe).join("|");
  if (!names) return address;
  const out = address
    // „…, 8646 Hungary” / „…, Magyarország” at the end
    .replace(new RegExp(`[\\s,]*\\b(?:${names})\\s*\\.?\\s*$`, "iu"), "")
    // „Fenyvesi utca 3/a. (Magyarország)” anywhere
    .replace(new RegExp(`\\s*\\((?:${names})\\)`, "giu"), "")
    .replace(/\s*,\s*$/u, "")
    .trim();
  return out || address;
}

/**
 * The place-name abbreviations of a country (lexicon key "placeNameAbbreviations", folded:
 * „αγ” → αγια / αγιοσ / …). Unknown country → the union of every lexicon (a Greek „Αγ.” is
 * no Hungarian word, so the union never invents a match in another script).
 */
function placeAbbreviations(country: string | undefined): ReadonlyMap<string, readonly string[]> {
  const out = new Map<string, string[]>();
  const lexicons = country ? [countryLexicon(country)] : allCountryLexicons();
  for (const lex of lexicons) {
    const table = lex?.["placeNameAbbreviations"];
    if (!table || typeof table !== "object" || Array.isArray(table)) continue;
    for (const [abbr, full] of Object.entries(table as Record<string, unknown>)) {
      if (!Array.isArray(full)) continue;
      const list = out.get(abbr) ?? [];
      for (const f of full) if (typeof f === "string" && !list.includes(f)) list.push(f);
      out.set(abbr, list);
    }
  }
  return out;
}

/** The comparison words of a text: folded (accents, case, final sigma), split on anything not a letter or digit. */
function tokens(s: string): string[] {
  return foldWord(s)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/**
 * Does the address already name the town? Beyond the plain accent- and case-blind substring
 * („Újudvaron”), the town's words are looked for as a word run in which a word may be written
 * ① abbreviated („Αγ. Μαρίνα” = „Αγία Μαρίνα”, „Ν. Μαρμαράς” = „Νέος Μαρμαράς”; the country
 * lexicon's placeNameAbbreviations), ② in the other script („Agia Marina” = „Αγία Μαρίνα”,
 * asciiFold), ③ inflected on its last word (prefix). Pure apart from the cached lexicon read.
 */
export function addressNamesCity(address: string, city: string, country?: string): boolean {
  const fold = (x: string) => x.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  if (fold(address).includes(fold(city))) return true;
  const abbr = placeAbbreviations(country);
  // every spelling a folded word may stand for: itself, its expansions, and their ASCII keys
  const forms = (w: string): Set<string> => {
    const out = new Set<string>([w, ...(abbr.get(w) ?? [])]);
    for (const f of [...out]) out.add(asciiFold(f).replace(/[^a-z0-9]/g, ""));
    return out;
  };
  const a = tokens(address).map(forms);
  const c = tokens(city).map(forms);
  if (!c.length || c.length > a.length) return false;
  const meets = (aw: Set<string>, cw: Set<string>, last: boolean): boolean => {
    for (const x of cw) {
      if (aw.has(x)) return true;
      // the last town word may carry an inflection („Újudvaron”); a 1-letter key is an abbreviation, never a prefix
      if (last && x.length >= 4) for (const y of aw) if (y.startsWith(x)) return true;
    }
    return false;
  };
  for (let i = 0; i + c.length <= a.length; i++) {
    if (c.every((cw, k) => meets(a[i + k]!, cw, k === c.length - 1))) return true;
  }
  return false;
}

/**
 * The address a guest reads names its town (2026-10-28, coordinator): „külterület (hrsz. 1269)”
 * says nothing on its own → „Újudvar, külterület (hrsz. 1269)”. Prepended only when the address
 * does not already name the town (addressNamesCity: accent- and case-blind, any inflection
 * „Újudvaron”, abbreviated „Αγ. Μαρίνα” for „Αγία Μαρίνα”, the other script „Agia Marina”).
 * GR 12-15: the reviewer held a plan on „Αγία Μαρίνα, Αγ. Μαρίνα 730 14” (duplicated address).
 */
export function addressWithCity(address: string, city: string | undefined, country?: string): string {
  const c = city?.trim();
  if (!c || !address.trim()) return address;
  if (addressNamesCity(address, c, country)) return address;
  return `${c}, ${address.trim()}`;
}
