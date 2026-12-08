// THE LEAD'S OWN OPENING SEASON, FROM ITS REPLY (owner 2026-12-08, Leander Vendégház: „A vendégház csak
// 2027. április 01-től 2027. október 31-ig van nyitva” → „1. szerintem igen”: the plan shows it). A seasonal
// lodging often tells us its season when it answers; the portal listing rarely does. Read here as DATA — one
// month lexicon per language (a new language is a new entry, never a new `if`), no AI, no network.
//
// Deliberately narrow (§B.17 — a wrong season on the plan is worse than none):
//   - TWO dates in one sentence, each a month NAME with its day (either order: „április 01-től”, „1 April”,
//     „1. travnja”), at most 40 characters apart;
//   - the same sentence says it is OPEN (an open-word of any language we write in) — „we are closed from …”,
//     a booking period or a price season does not count;
//   - one answer only: two different seasons in one reply → null.
// A sentence ends at „. Nagy” but never at an ordinal's point („15. März”, „1. travnja”).
// The result is 'MM-DD' days (the year is dropped: a season repeats).

export interface OwnerSeason {
  readonly from: string;
  readonly until: string;
  /** The sentence the season was read from, as written (the plan's Forrás trace). */
  readonly evidence: string;
}

/** Month-name stems per language (lower-case; a stem matches its inflected forms: „április”, „áprilistól”). */
const MONTHS: Readonly<Record<string, readonly (readonly string[])[]>> = {
  hu: [["január"], ["február"], ["március"], ["április"], ["május"], ["június"], ["július"], ["augusztus"], ["szeptember"], ["október"], ["november"], ["december"]],
  en: [["january"], ["february"], ["march"], ["april"], ["may"], ["june"], ["july"], ["august"], ["september"], ["october"], ["november"], ["december"]],
  de: [["januar", "jänner"], ["februar"], ["märz"], ["april"], ["mai"], ["juni"], ["juli"], ["august"], ["september"], ["oktober"], ["november"], ["dezember"]],
  hr: [["siječ"], ["veljač"], ["ožuj"], ["trav"], ["svib"], ["lip"], ["srp"], ["kolovoz"], ["ruj"], ["listopad"], ["studen"], ["prosin"]],
  sl: [["januar"], ["februar"], ["marec", "marc"], ["april"], ["maj"], ["junij"], ["julij"], ["avgust"], ["september"], ["oktober"], ["november"], ["december"]],
  it: [["gennaio"], ["febbraio"], ["marzo"], ["aprile"], ["maggio"], ["giugno"], ["luglio"], ["agosto"], ["settembre"], ["ottobre"], ["novembre"], ["dicembre"]],
  es: [["enero"], ["febrero"], ["marzo"], ["abril"], ["mayo"], ["junio"], ["julio"], ["agosto"], ["septiembre", "setiembre"], ["octubre"], ["noviembre"], ["diciembre"]],
  fr: [["janvier"], ["février"], ["mars"], ["avril"], ["mai"], ["juin"], ["juillet"], ["août"], ["septembre"], ["octobre"], ["novembre"], ["décembre"]],
  pt: [["janeiro"], ["fevereiro"], ["março"], ["abril"], ["maio"], ["junho"], ["julho"], ["agosto"], ["setembro"], ["outubro"], ["novembro"], ["dezembro"]],
};

/** „It is open” words per language (lower-case stems). */
const OPEN_WORDS: readonly string[] = [
  "nyitva", "nyitvatart", "nyitunk", "üzemel", "működünk", // hu
  "open", // en
  "geöffnet", "offen", "saison", // de
  "otvoren", "radimo", "sezon", // hr
  "odprt", // sl
  "aperto", "aperti", // it
  "abierto", "abiertos", // es
  "ouvert", // fr
  "aberto", "abertos", // pt
];

/** A month stem → its number (1–12); the longest stem wins („marzo” before „mar”). */
const STEMS: readonly { readonly stem: string; readonly month: number }[] = Object.values(MONTHS)
  .flatMap((ms) => ms.flatMap((alts, i) => alts.map((stem) => ({ stem, month: i + 1 }))))
  .sort((a, b) => b.stem.length - a.stem.length);

const L = "\\p{L}";
const MONTH_RE = `(${STEMS.map((s) => s.stem).join("|")})${L}*`;
// „április 01-től”, „April 1st” (month first) or „1. travnja”, „1 April”, „1er avril” (day first).
const DATE_RE = new RegExp(`(?<![${L}\\d])(?:${MONTH_RE}\\.?\\s*(\\d{1,2})(?!\\d)|(\\d{1,2})(?:\\.|er|st|nd|rd|th|º)?\\s*(?:de\\s+)?${MONTH_RE})`, "giu");

function monthOf(word: string): number | null {
  const w = word.toLowerCase();
  return STEMS.find((s) => w.startsWith(s.stem))?.month ?? null;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** The opening season the reply states, or null. Pure. */
export function ownerSeasonOf(body: string): OwnerSeason | null {
  const found = new Map<string, OwnerSeason>();
  for (const sentence of body.split(/(?<=[^\d\s][.!?])\s+(?=\p{Lu})|\n+/u)) {
    const lower = sentence.toLowerCase();
    if (!OPEN_WORDS.some((w) => lower.includes(w))) continue;
    const dates: { md: string; at: number; end: number }[] = [];
    for (const m of sentence.matchAll(DATE_RE)) {
      const month = monthOf(m[1] ?? m[4] ?? "");
      const day = Number(m[2] ?? m[3]);
      if (!month || !(day >= 1 && day <= 31)) continue;
      dates.push({ md: `${pad(month)}-${pad(day)}`, at: m.index!, end: m.index! + m[0].length });
    }
    for (let i = 0; i + 1 < dates.length; i++) {
      const a = dates[i]!;
      const b = dates[i + 1]!;
      if (b.at - a.end > 40 || a.md === b.md) continue;
      found.set(`${a.md}|${b.md}`, { from: a.md, until: b.md, evidence: sentence.trim().slice(0, 300) });
      i++;
    }
  }
  return found.size === 1 ? [...found.values()][0]! : null;
}
