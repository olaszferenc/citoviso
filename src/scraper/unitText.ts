// THE LETTING UNITS AS THE OWN SITE STATES THEM (coordinator Terv-kép 12-07, after ADR-0584).
//
// WHY: the unit rule (engine/sampleFromSource.sampleUnitKindOf) read the lead's NAME and the stored portal descriptions only.
// A singular or neutral name whose own site says „Dva apartmana … Oba apartmana” (Apartment Bakarić), „Két apartman” /
// „2 APARTMAN” (Hajós Ház), or carries an „APARTMENTS” / „Appartements” menu item (Villa Simpatia, Villa Dolores) got the
// „Csak egyben kiadó / samo u cijelosti” card: the own-site reader stores photos only (attachPhotoLinks — an outdated
// site's prices and prose are never quoted), and a lead whose own site was never read had no text of it at all.
//
// WHAT: the unit-bearing part of a page, as text — the menu's bare unit labels („menu: Apartmanok”, never another lodging's name) and every sentence that names a
// unit word. Never a fact for the copy (the writer does not read it): only the unit decision does, with the same lexicon as
// the name and the portal prose. Pure: no DB, no network.

/** The stored unit text's ceiling (chars): a menu and a dozen sentences, never the whole page. */
export const UNIT_TEXT_MAX = 2000;

/** A unit word stem in any page language (folded: lowercase, no accents). */
export const UNIT_STEM =
  /(?<![a-z])(?:apartm|appartam|appartem|studi|szob|soba|sobe|lakas|wohnung|zimmer|room|camer|vendeghaz|ferienh|unit|jedinic|kuc[ae]|villa|bungal|mobil|fahaz|parcel)/;
/** A menu label is a short link text. */
const MENU_MAX_LEN = 32;
/**
 * A MENU ITEM COUNTS ONLY AS A BARE UNIT WORD (blind run 12-07: a directory's menu lists other lodgings — „Apartments
 * Vinko”, „Rivus Apartments”, „Ferienhäuser Murter”): an optional possessive / „view” word, the plural unit word, an
 * optional second one („Apartments & Rooms”). A label carrying any other word is no statement about this lodging.
 */
const MENU_BARE =
  /^(?:(?:nasi|nase|nas|our|unsere|nos|i\s+nostri|le\s+nostre|view|all|pogledajte|alle|osszes)\s+)?(?:apartmani|apartmane|apartmanok|apartmanjaink|apartments|appartements|appartamenti|apartmaji|apartmany|studios|studiok|lakasok|ferienwohnungen|wohnungen|suites|sobe|szobak|szobaink|rooms|zimmer|camere|vendeghazak|fahazak|bungalows|mobilhazak)(?:\s*(?:&|and|i|es|und|e)\s*(?:apartmani|apartmanok|apartments|appartements|studios|sobe|szobak|rooms|zimmer|camere))?$/;

function fold(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/gi, "&")
    .replace(/&[a-z]+;/gi, " ");
}

const stripTags = (h: string): string => decodeEntities(h.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/**
 * The page's unit-bearing text: „menu: <label>” for each short link label that names a unit word, then each sentence of the
 * visible text that names one (≤ 300 chars a sentence), each once, at most UNIT_TEXT_MAX chars in all, one per line. Empty
 * when the page names no unit.
 */
/** A lodging word that, Capitalised beside another Capitalised name, makes a lodging's name („Apartmani Matuško”, „Villa Nora”, „Rivus Apartments”). */
// A BUSINESS's name only: a plural unit word or a house word. „Apartman Ana”, „Red Apartment”, „Studio Lavanda” are a
// lodging's OWN named units (blind run 12-07: Apartmani Eva, Apartments Lotos, Villa Biljana) and do not count.
const LODGING_WORD = /^(?:apartmani|apartmanok|apartments|apartmaji|appartements|apartmany|villa|vila|hotel|aparthotel|pension|panzio|guesthouse|residence|rezidencija|ferienhaus|camp|kamp)$/;
/** Words that make a room type, not a lodging's name („Standard Apartment”, „Family Studio”). */
const TYPE_WORD = /^(?:standard|deluxe|superior|family|familien|comfort|premium|junior|double|twin|single|classic|lux|luxury|economy|budget|sea|view|garden|pool|penthouse|studio|apartment|apartman|apartmani|apartments|rooms|room|central|old|town|the|and|with|by|za|odmor|our|nasi|nase|unsere|die|der|das|home|ponuda|holiday|private|boutique|resort|spa|beach|apartment|apartmana)$/;
/** Catalogue threshold: this many distinct OTHER lodgings' names on the page. */
export const CATALOGUE_MIN_NAMES = 3;

/**
 * OTHER LODGINGS NAMED ON THE PAGE (blind run 12-07: a tourist board's or a booking directory's page stored as the own
 * site — mljet.hr „Apartmani Matuško · Apartmani Pitarević · Kuća Nika · Studio Polače”, primorsko-goranska-hotels.com
 * „Apartments Del Molo · Hotel Admiral · Molo Longo”): a short line where a Capitalised lodging word stands beside a
 * Capitalised name, the name being no word of the lead's own name and no room-type word. Pure.
 */
export function otherLodgingNames(lines: readonly string[], leadName: string): string[] {
  const own = new Set(fold(leadName).split(/[^a-z0-9]+/).filter((w) => w.length >= 3));
  const names = new Set<string>();
  for (const raw of lines) {
    const line = raw.replace(/^menu:\s+/, "").trim();
    if (line.length > 60) continue;
    const words = line.split(/[\s,–—\-:|/&“”"„()]+/).filter(Boolean);
    for (let i = 0; i < words.length; i++) {
      const w = words[i]!;
      if (!/^\p{Lu}/u.test(w) || !LODGING_WORD.test(fold(w))) continue;
      for (const j of [i - 1, i + 1]) {
        const n = words[j];
        if (!n || !/^\p{Lu}\p{L}{2,}/u.test(n)) continue;
        const f = fold(n);
        if (own.has(f) || TYPE_WORD.test(f) || LODGING_WORD.test(f)) continue;
        names.add(f);
      }
    }
  }
  return [...names];
}

/**
 * THE LEAD IS ONE NUMBERED UNIT OF THE SITE (blind run 12-07, „LIZO 1*** apartman” on lizoapartman.hu: „A LIZO 2
 * apartmanunk …”, „A két apartman egymástól 200 méterre”): the lead's name carries a brand word and a number, the page names
 * the same brand with another number — the site is the owner's, the lead one of its units, let as one. Pure.
 */
export function leadIsOneNumberedUnit(lines: readonly string[], leadName: string): boolean {
  // the name ENDS on a unit's number („Kiss Apartman Békés 1.”, „Pusztakisfalu Vendégház 2.”, „Villa Hedera XVI” — blind
  // runs 12-07): one unit of a numbered set, whatever the site says of the set
  if (/(?:\s|^)(?:\d{1,2}\.?|[IVX]{1,5}\.?)\s*$/.test(leadName.trim()) && !/(?<![a-z])(?:apartmani|apartments|apartmanok|sobe|rooms)\s+\S+\s+\d{1,2}\.?\s*$/i.test(fold(leadName))) return true;
  const m = /(?<![a-z])([a-z]{3,})\s*(\d{1,2})(?!\d)/.exec(fold(leadName));
  if (!m || UNIT_STEM.test(m[1]!)) return false;
  const re = new RegExp(`(?<![a-z])${m[1]}\\s*(\\d{1,2})(?!\\d)`, "g");
  return lines.some((l) => [...fold(l).matchAll(re)].some((x) => x[1] !== m[2]));
}

/** Kinds of lodging a line may list; three different kinds in one line is an agency's / a portal's offer. */
const KIND_GROUPS: readonly RegExp[] = [
  /(?<![a-z])(?:vil[ae]|ville|villas?|villak?)(?![a-z])/,
  /(?<![a-z])(?:kuc[ae]\s+za\s+odmor|houses?|holiday\s+homes?|ferienhaus|ferienhauser|nyaralo(?:k|haz|hazak)?|hazak|vendeghazak)(?![a-z])/,
  /(?<![a-z])(?:apartman[a-z]*|apartments?|appartements?|ferienwohnungen|lakasok)(?![a-z])/,
  /(?<![a-z])(?:sob[ae]|rooms?|zimmer|szobak?|camere)(?![a-z])/,
  /(?<![a-z])(?:hostel[a-z]*|hotel[a-z]*|kamp[a-z]*|camping|kemping)(?![a-z])/,
];

/**
 * AN AGENCY'S OR ANOTHER LODGING'S TEXT (blind run 12-07: maranta.hr „Vile, kuće za odmor, apartmani i sobe za najam u
 * Hrvatskoj”, balatonpartihazak.hu „Nyaralók, Apartmanok és Apartmanházak”; belvarosiapartmanmiskolc.hu carrying „4 Seasons
 * Apartman …” — another house's booking copy): a line listing three different kinds of lodging, or a page naming another
 * named unit („<Name> Apartman”) while no word of the lead's own name appears. Pure.
 */
export function agencyOrOtherLodging(lines: readonly string[], leadName: string): boolean {
  if (lines.some((l) => KIND_GROUPS.filter((g) => g.test(fold(l))).length >= 3)) return true;
  const own = fold(leadName).split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !UNIT_STEM.test(w));
  const all = lines.map(fold).join(" ");
  if (own.length === 0 || own.some((w) => all.includes(w))) return false;
  return lines.some((l) => /(?:^|[\s(„"])(?:\p{Lu}[\p{L}\d]*\s+){1,3}(?:Apartman|Apartment|Appartement|Villa|Vila|Vendégház|Guesthouse|House|Haus)(?![\p{L}])/u.test(l));
}

/** The unit text — empty when the page is a catalogue of other lodgings (CATALOGUE_MIN_NAMES), the lead is one numbered
 *  unit of the site (leadIsOneNumberedUnit), or it is an agency's / another lodging's text (agencyOrOtherLodging): it then
 *  states nothing of this lead's units. */
export function ownUnitTextOf(html: string, leadName: string): string {
  const text = leadNameNumbersGlued(unitTextOf(html), leadName);
  const lines = text.split("\n");
  return otherLodgingNames(lines, leadName).length >= CATALOGUE_MIN_NAMES || leadIsOneNumberedUnit(lines, leadName) || agencyOrOtherLodging(lines, leadName) ? "" : text;
}

/**
 * THE LEAD'S OWN NAME CARRIES A NUMBER (blind run 12-07, „Petőfi 35 Vendégház” read as 35 guest houses): wherever the page
 * repeats that word and number, the number is glued to the word („Petőfi35”), so no count reads it. Pure.
 */
export function leadNameNumbersGlued(text: string, leadName: string): string {
  let out = text;
  for (const m of fold(leadName).matchAll(/(?<![a-z])([a-z]{3,})\s+(\d{1,4})(?!\d)/g)) {
    const [, word, num] = m as unknown as [string, string, string];
    out = out.replace(new RegExp(`(\\p{L}+)\\s+(${num})(?!\\d)`, "gu"), (all, w: string, n: string) => (fold(w) === word ? `${w}${n}` : all));
  }
  return out;
}

/**
 * A NAME, NOT A COUNT (blind run 12-07, royal27.hu: „Royal 27 apartman Keszthely”, „MARTINI 11 APARTMAN HÉVÍZ” — two
 * apartments' names, read as 27 and 11 apartments): a Capitalised word, a number, a unit word, a Capitalised word — the
 * number is glued to the name before it („Royal27”), so no count reads it.
 */
function nameNumbersGlued(line: string): string {
  return line.replace(/(\p{Lu}[\p{L}]+)\s+(\d{1,3})(?=\s+\p{L}+\s+\p{Lu})/gu, (all, w: string, n: string, off: number, str: string) => {
    const after = str.slice(off + all.length).trim().split(/\s+/);
    return UNIT_STEM.test(fold(after[0] ?? "")) && !UNIT_STEM.test(fold(w)) ? `${w}${n}` : all;
  });
}

export function unitTextOf(html: string): string {
  // the BODY only: the <title> and the meta tags are search-engine copy („apartmani Sibenik Blue House”, „Gyula apartman
  // Gyula apartmanok …” — blind run 12-07), no statement of what the lodging lets
  const body = html
    .replace(/^[\s\S]*?<body\b[^>]*>/i, " ")
    .replace(/<head\b[\s\S]*?<\/head>/gi, " ")
    .replace(/<title\b[\s\S]*?<\/title>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|iframe)\b[\s\S]*?<\/\1>/gi, " ");
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (line: string): void => {
    const k = fold(line);
    if (!k || seen.has(k)) return;
    seen.add(k);
    out.push(line);
  };
  for (const m of body.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
    const label = stripTags(m[1] ?? "");
    if (label && label.length <= MENU_MAX_LEN && MENU_BARE.test(fold(label).replace(/[^a-z& ]+/g, " ").replace(/\s+/g, " ").trim())) push(`menu: ${label}`);
  }
  // Block ends become sentence ends: a heading and the paragraph under it are two statements.
  const text = stripTags(body.replace(/<\/?(?:p|div|li|h[1-6]|br|section|article|header|footer|nav|td|tr|ul|ol|a)\b[^>]*>/gi, " ¶ "));
  for (const raw of text.split(/¶|(?<=[.!?])\s+|\s[•·|]\s/)) {
    const s = raw.trim();
    if (s.length < 3 || s.length > 300) continue;
    // a bare heading („Apartmanok, vendégházak” — a directory's category line) states nothing; a statement is a sentence
    // (≥ 4 words) or carries a number („2 APARTMAN”, „Apartman 1”) — bare unit words count only as the menu's labels
    if (s.split(/\s+/).length < 4 && !/\d/.test(s)) continue;
    // the copyright footer names the business („© 2016 Apartmani Marta – Sva prava pridržana” on a one-flat site — blind
    // run 12-07), it states nothing of the units
    // an enquiry / contact boilerplate („Za upite o apartmanima … kontaktirajte nas”, „contact us about our apartments” — a
    // one-flat site's template, blind run 12-07) states nothing of the units
    if (/kontaktir|(?<![a-z])upit[aei]?(?![a-z])|contact\s+us|inquir|enquir|anfrage|erdeklod|érdeklőd|whatsapp|viber/i.test(s)) continue;
    if (/©|\(c\)\s*\d{4}|copyright|all\s+rights\s+reserved|sva\s+prava|minden\s+jog|alle\s+rechte|tutti\s+i\s+diritti/i.test(s)) continue;
    if (UNIT_STEM.test(fold(s))) push(nameNumbersGlued(s));
  }
  let joined = "";
  for (const line of out) {
    const next = joined ? `${joined}\n${line}` : line;
    if (next.length > UNIT_TEXT_MAX) break;
    joined = next;
  }
  return joined;
}
