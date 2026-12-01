// THE LEAD'S OWN UNIT COUNT, FROM ITS REPLY (brief 2026-12-01, owner: „Szívesen küldünk Önnek új
// tervet, amelyben már mind az 5 apartman szerepel”). A lodging owner who answers our outreach often
// says how many units the place has („Jelenleg 5 apartmannal működő panzió vagyunk”) — a fact the
// portal listing did not give us (the mock showed one card). This reads that fact from the reply, in
// any language we write to, as DATA (one lexicon per language — a new language is a new entry, never
// a new `if`), with no AI and no network.
//
// The rule is deliberately narrow (§B.17 — a wrong count on the new plan is worse than none):
//   - a NUMBER (digits or a number word) directly before a UNIT NOUN (apartment / room), at most two
//     plain words between them („5 különálló apartman”, „five self-catering apartments”);
//   - not a capacity, a size or a bedroom count: the number must not carry a person / bed / m² /
//     „-szobás” suffix („4 fős apartman”, „2 hálószobás apartman”, „3-room apartment” count nothing);
//   - one answer only: two different counts (or a room AND an apartment count) → null, the plan stays.
// Range 2…MAX_OWNER_UNITS: „1 apartman” is the whole place, a bigger number is a hotel, not a sample.

/** The most cards an owner-stated plan shows (the source-read plans stop at 8; the owner's own count is a fact). */
export const MAX_OWNER_UNITS = 20;

export type OwnerUnitKind = "apartment" | "room";

export interface OwnerUnits {
  readonly count: number;
  readonly kind: OwnerUnitKind;
  /** The words the count was read from, as written (the Forrás trace of the new plan). */
  readonly evidence: string;
}

/** Number words per language (2…20 where the language writes them as one word). Lower-case. */
const NUMBER_WORDS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  hu: { két: 2, kettő: 2, három: 3, négy: 4, öt: 5, hat: 6, hét: 7, nyolc: 8, kilenc: 9, tíz: 10, tizenegy: 11, tizenkét: 12, tizenkettő: 12, tizenhárom: 13, tizennégy: 14, tizenöt: 15, húsz: 20 },
  en: { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20 },
  de: { zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12, fünfzehn: 15, zwanzig: 20 },
  hr: { dva: 2, dvije: 2, tri: 3, četiri: 4, pet: 5, šest: 6, sedam: 7, osam: 8, devet: 9, deset: 10, jedanaest: 11, dvanaest: 12, petnaest: 15, dvadeset: 20 },
  sl: { dva: 2, dve: 2, tri: 3, štiri: 4, pet: 5, šest: 6, sedem: 7, osem: 8, devet: 9, deset: 10, enajst: 11, dvanajst: 12, petnajst: 15, dvajset: 20 },
  it: { due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10, undici: 11, dodici: 12, quindici: 15, venti: 20 },
  sk: { dva: 2, dve: 2, tri: 3, štyri: 4, päť: 5, šesť: 6, sedem: 7, osem: 8, deväť: 9, desať: 10, dvanásť: 12, pätnásť: 15, dvadsať: 20 },
  cs: { dva: 2, dvě: 2, tři: 3, čtyři: 4, pět: 5, šest: 6, sedm: 7, osm: 8, devět: 9, deset: 10, dvanáct: 12, patnáct: 15, dvacet: 20 },
  pl: { dwa: 2, dwie: 2, trzy: 3, cztery: 4, pięć: 5, sześć: 6, siedem: 7, osiem: 8, dziewięć: 9, dziesięć: 10, dwanaście: 12, piętnaście: 15, dwadzieścia: 20 },
  ro: { două: 2, doua: 2, trei: 3, patru: 4, cinci: 5, șase: 6, sase: 6, șapte: 7, sapte: 7, opt: 8, nouă: 9, noua: 9, zece: 10, douăsprezece: 12 },
  fr: { deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, douze: 12, quinze: 15, vingt: 20 },
  es: { dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, doce: 12, quince: 15, veinte: 20 },
};

/**
 * Unit nouns per language: a stem regex (word start, any ending) → kind. `not` = the compounds that
 * name a PART of a unit (bedroom, bathroom) or a capacity — never a count of bookable units.
 */
interface UnitNoun {
  readonly re: RegExp;
  readonly kind: OwnerUnitKind;
}
const UNIT_NOUNS: readonly UnitNoun[] = [
  // apartments — hu apartman(ok, -nal, -unk …), en/fr apartment/appartement, de (Ferien)wohnung/Apartment,
  // hr/sl/sk/cs apartman/apartma/apartmán, it appartamento, pl/ro apartament, es apartamento
  { re: /^(?:apartman|apartment|appartement|apartament|appartament|apartma|apartmán|ferienwohnung|ferienapartment|wohneinheit|apartamento)/u, kind: "apartment" },
  // rooms — hu (vendég)szoba, en room, de Zimmer/Gästezimmer, hr/sl/sr soba, it camera, sk/cs/pl izba/pokoj/pokój, fr chambre, es habitación, ro camer
  { re: /^(?:szob|vendégszob|room|guestroom|zimmer|gästezimmer|sob[aeiou]|camer[ae]|izb|pokoj|pokój|pokoi|chambre|habitaci|camer)/u, kind: "room" },
];
/** Compounds that are a PART of a unit or a capacity (hálószoba, bedroom, Schlafzimmer, spavaća soba …). */
const NOT_A_UNIT = /^(?:hálószob|fürdőszob|nappali|bedroom|bathroom|living|schlafzimmer|badezimmer|wohnzimmer|kupaonic|spavać|dnevn|kopalnic|bagn|sypialn|łazienk|spáln|kúpeľň|koupeln|ložnic|salle|dormitorio|baño|dormitor|baie)/u;
/** A suffix on the NUMBER (or the word after it) that makes it a capacity, a size or a room-of-unit count. */
// A leading „.” is an ordinal („az 5. apartman” = the fifth one), never a count.
const NOT_A_COUNT = /^(?:-?\s*(?:fő|személy|ágy|hálószob|szobás|person|people|guest|bed|personen|bett|osob|oseb|persone|letto|posteli|lôžk|lůžk|łóżk|m2|m²|nm|qm|sqm|éj|night|nacht|noć|notte|noc)|\.|[%€$])/u;

const tokenRe = /[\p{L}\p{N}²]+(?:[-–][\p{L}\p{N}]+)*/gu;

function numberOf(tok: string): number | null {
  if (/^\d{1,2}$/.test(tok)) return Number(tok);
  for (const words of Object.values(NUMBER_WORDS)) {
    const n = words[tok];
    if (n) return n;
  }
  return null;
}

/** The reply's own words: quoted history (our letter below it, „> …” lines) cut off. */
function ownText(body: string): string {
  const out: string[] = [];
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*>/.test(line)) continue;
    // An attribution line („… ezt írta:”, „On … wrote:”) starts the quoted part: stop there.
    if (/(?:írta|wrote|schrieb|napisao|napisala|napisal|scritto|napísal|napsal|napisał|a écrit|escribió|a scris)\s*(?:\(.*\))?\s*:\s*$/iu.test(line)) break;
    out.push(line);
  }
  return out.join("\n");
}

/**
 * The unit count the reply states, or null (none, ambiguous, or out of range).
 *   ownerUnitsOf("Jelenleg 5 apartmannal működő panzió vagyunk") → { count: 5, kind: "apartment", evidence: "5 apartmannal" }
 */
export function ownerUnitsOf(body: string): OwnerUnits | null {
  const text = ownText(body ?? "");
  const toks = [...text.matchAll(tokenRe)].map((m) => ({ t: m[0], low: m[0].toLowerCase(), at: m.index ?? 0 }));
  const found: OwnerUnits[] = [];
  for (let i = 0; i < toks.length; i++) {
    const n = numberOf(toks[i]!.low);
    if (n === null) continue;
    // a „-fős”, „-szobás”, „m²” glued to the number, or the next word a capacity → no count
    const glued = text.slice(toks[i]!.at + toks[i]!.t.length, toks[i]!.at + toks[i]!.t.length + 12).toLowerCase();
    if (NOT_A_COUNT.test(glued)) continue;
    if (/[-–]/.test(toks[i]!.t)) continue;
    for (let j = i + 1; j <= i + 3 && j < toks.length; j++) {
      const w = toks[j]!.low;
      if (NOT_A_COUNT.test(w) || numberOf(w) !== null) break;
      if (NOT_A_UNIT.test(w)) break;
      const noun = UNIT_NOUNS.find((u) => u.re.test(w));
      if (noun) {
        // „apartmanonként” (per apartment), „szobánként” — a distributive, not a count
        if (/(?:onként|enként|ánként|énként)$/u.test(w)) break;
        found.push({ count: n, kind: noun.kind, evidence: text.slice(toks[i]!.at, toks[j]!.at + toks[j]!.t.length) });
        break;
      }
      // between the number and the noun only plain adjectives (letters, short), never a sentence break
      if (/[.!?;:\n]/.test(text.slice(toks[j - 1]!.at + toks[j - 1]!.t.length, toks[j]!.at))) break;
    }
  }
  if (!found.length) return null;
  const first = found[0]!;
  if (found.some((f) => f.count !== first.count || f.kind !== first.kind)) return null;
  if (first.count < 2 || first.count > MAX_OWNER_UNITS) return null;
  return first;
}
