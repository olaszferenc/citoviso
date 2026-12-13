// ORSZÁG-RÉTEG 3/6 (ADR-0457): Cyrillic / Greek → Latin transliteration for the ASCII labels a
// name becomes (preview host, tenant slug, domain suggestion, mock file name) and for every
// ASCII name comparison (Booking slug, name tokens, bare settlement name, buyer name match).
//
// ⛔ Until 2026-11-17 `slugify("Къща Мария")` returned "" — the NFD accent strip leaves Cyrillic
// alone and the `[^a-z0-9]` filter then deleted every letter, so a Bulgarian lead got the
// Hungarian placeholder host `oldalam.citoviso.com`, `mock--<id>.html`, and no domain suggestion.
//
// Tables:
//  · Cyrillic: the Bulgarian Streamlined System (Закон за транслитерацията, 2009 — what Bulgarian
//    passports and road signs use: щ→sht, ъ→a, ю→yu), with the letters of the other Cyrillic
//    alphabets added (ы, э, ё, є, ї, ґ, ђ, ј, љ, њ, ћ, џ, ѓ, ќ, ѕ) so a Russian / Ukrainian /
//    Serbian / Macedonian name never loses a letter either.
//  · Greek: ELOT 743:2001 (the Greek passport / road-sign standard, what Greek hosts write their
//    own names with on Booking and in their domains): single letters + the digraphs
//      ου → ou;  αυ / ευ / ηυ → av / ev / iv before a vowel or a voiced consonant, af / ef / if
//      before a voiceless consonant and at the end of the word;  μπ → b at the start of a word,
//      mp inside;  ντ → d at the start, nt inside;  γκ → g at the start, gk inside;  γγ → ng,
//      γξ → nx, γχ → nch;  θ → th, χ → ch, ψ → ps.
//    A diaeresis (ϊ, ϋ, ΐ, ΰ) breaks the digraph: „Λαϊκό” → laiko, not lafko. Accents are dropped.
//    (Until 2026-12-13 the Greek table was letter by letter: „Παπαδοπούλου” → papadopoyloy, so a
//    Greek name never matched its own Latin spelling — Booking slug, domain, buyer name.)
// Latin text passes through unchanged, so a Hungarian name's slug is byte for byte the old one.

const CYRILLIC: Readonly<Record<string, string>> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ж: "zh", з: "z", и: "i", й: "y",
  к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u",
  ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sht", ъ: "a", ь: "y", ю: "yu", я: "ya",
  // other Cyrillic alphabets
  ё: "yo", ы: "y", э: "e", є: "ye", і: "i", ї: "yi", ґ: "g",
  ђ: "dj", ј: "j", љ: "lj", њ: "nj", ћ: "c", џ: "dz", ѓ: "gj", ќ: "kj", ѕ: "dz",
};

const GREEK: Readonly<Record<string, string>> = {
  α: "a", β: "v", γ: "g", δ: "d", ε: "e", ζ: "z", η: "i", θ: "th", ι: "i", κ: "k",
  λ: "l", μ: "m", ν: "n", ξ: "x", ο: "o", π: "p", ρ: "r", σ: "s", ς: "s", τ: "t",
  υ: "y", φ: "f", χ: "ch", ψ: "ps", ω: "o",
};

/** ELOT 743: after αυ/ευ/ηυ these give v (vowels + voiced consonants); anything else gives f. */
const GREEK_VOICED_NEXT = new Set(["α", "ε", "η", "ι", "ο", "υ", "ω", "β", "γ", "δ", "ζ", "λ", "μ", "ν", "ρ"]);

const NON_LATIN = /[Ͱ-ϿЀ-ӿ]/;
const GREEK_LETTER = /[Ͱ-Ͽ]/;
const DIAERESIS = "̈";
const COMBINING = /\p{M}/u;

interface GreekUnit {
  /** The source text of the unit (letter + its combining marks), kept for non-Greek units. */
  readonly raw: string;
  /** The lower-case base Greek letter ("" when the unit is not a Greek letter). */
  readonly g: string;
  readonly upper: boolean;
  readonly diaeresis: boolean;
}

/** Split an NFD string into letter units (a base character + its combining marks). */
function units(decomposed: string): GreekUnit[] {
  const out: GreekUnit[] = [];
  for (const ch of decomposed) {
    const last = out[out.length - 1];
    if (COMBINING.test(ch) && last) {
      out[out.length - 1] = { ...last, raw: last.raw + ch, diaeresis: last.diaeresis || ch === DIAERESIS };
      continue;
    }
    const lower = ch.toLowerCase();
    const isGreek = GREEK_LETTER.test(ch) && GREEK[lower] !== undefined;
    out.push({ raw: ch, g: isGreek ? lower : "", upper: isGreek && ch !== lower, diaeresis: false });
  }
  return out;
}

const cap = (s: string, upper: boolean): string => (upper && s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** One Greek word run (consecutive Greek letter units) in ELOT 743. */
function greekRun(run: readonly GreekUnit[]): string {
  let out = "";
  for (let i = 0; i < run.length; i++) {
    const u = run[i]!;
    const n = run[i + 1];
    const startOfWord = i === 0;
    const pair = n && !n.diaeresis ? u.g + n.g : "";
    let lat: string | null = null;
    let take = 1;
    if (pair === "ου") lat = "ou";
    else if (pair === "αυ" || pair === "ευ" || pair === "ηυ") {
      const after = run[i + 2];
      const v = after ? GREEK_VOICED_NEXT.has(after.g) : false;
      lat = (u.g === "α" ? "a" : u.g === "ε" ? "e" : "i") + (v ? "v" : "f");
    } else if (pair === "μπ") lat = startOfWord ? "b" : "mp";
    else if (pair === "ντ") lat = startOfWord ? "d" : "nt";
    else if (pair === "γκ") lat = startOfWord ? "g" : "gk";
    else if (pair === "γγ") lat = "ng";
    else if (pair === "γξ") lat = "nx";
    else if (pair === "γχ") lat = "nch";
    if (lat !== null) take = 2;
    else lat = GREEK[u.g]!;
    out += cap(lat, u.upper);
    i += take - 1;
  }
  return out;
}

/** The name with every Cyrillic / Greek letter written in Latin (case kept loosely: an
 *  upper-case source letter gives a capitalised transliteration). Latin text is untouched. */
export function transliterate(s: string): string {
  if (!NON_LATIN.test(s)) return s;
  // Accents (ά, ΐ, й) decompose; the base letter is then looked up.
  const all = units(s.normalize("NFD"));
  let out = "";
  for (let i = 0; i < all.length; ) {
    if (all[i]!.g) {
      let j = i;
      while (j < all.length && all[j]!.g) j++;
      out += greekRun(all.slice(i, j));
      i = j;
      continue;
    }
    const u = all[i]!;
    const base = u.raw[0]!;
    const lower = base.toLowerCase();
    const hit = CYRILLIC[lower];
    out += hit === undefined ? u.raw : cap(hit, base !== lower);
    i++;
  }
  return out.normalize("NFC");
}

/**
 * Fold for comparing Greek words in Greek script: lower case, accents and diaeresis off, final
 * sigma ς → σ (an upper-case „ΣΠΙΤΙΑ” lower-cases to „σπιτια” but the source may write „σπίτιας”).
 * Latin / Cyrillic text is only lower-cased and accent-stripped.
 */
export function foldGreek(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/ς/g, "σ").normalize("NFC");
}

/**
 * The ASCII comparison key of a name in ANY script: transliterated, lower case, accents off.
 * What a `[^a-z0-9]` split / slug needs first, so a Greek / Cyrillic name keeps its letters.
 */
export function asciiFold(s: string): string {
  return transliterate(s).toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}
