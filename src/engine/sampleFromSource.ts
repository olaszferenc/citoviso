// The mock's SAMPLE blocks, read against the lead's own source (§B.17, ADR-0338).
//
// A sample block is marked "Minta", but its ITEMS still read as statements about the
// house. Measured 2026-10-07 on the pilot dispatch (four leads held back):
//   · Partvilla — the services sample listed „Kisállat”; the verified listing says
//     „Háziállat nem engedélyezett”. A marked sample that contradicts the source is
//     still a false sentence about this property.
//   · Főnix — the rooms sample showed „1.–3. szoba”; the owner's own prose names two
//     apartments, „Family” and „Gold”. The count 3 came from nowhere.
// Pure, deterministic (mock=live safe): the generator computes the hints once, the
// renderer only reads them.

/** A generic service TYPE the services sample may show, with what names it in a source. */
export interface SampleAmenityType {
  readonly key: string;
  /** Hungarian source label (translated with T() at render time). */
  readonly hu: string;
  /** Matches the type in a deaccented, lowercased source text. */
  readonly re: RegExp;
}

// ⛔ The labels are the i18n catalogue keys of the services sample — the render side
// translates them through literal T() calls (moduleSections.ts), which the extractor reads.
export const SAMPLE_AMENITY_TYPES: readonly SampleAmenityType[] = [
  { key: "wifi", hu: "Ingyenes wifi", re: /wi-?fi|internet/ },
  { key: "parking", hu: "Parkolás", re: /parkol/ },
  { key: "breakfast", hu: "Reggeli", re: /reggeli|breakfast/ },
  { key: "ac", hu: "Klíma", re: /klima|legkondi|air.?condition/ },
  { key: "terrace", hu: "Terasz, kert", re: /terasz|(?<![a-z])kert(?!esz)|erkely|balcon|garden/ },
  { key: "pets", hu: "Kisállat", re: /allat|kutya|macska|(?<![a-z])pets?(?![a-z])|(?<![a-z])dogs?(?![a-z])/ },
];

/** A negation that turns a listing item or a prose sentence into a refusal. */
const NEGATION = /(?<![a-z])(?:nem|nincs|nincsen|nelkul|tilos|not|no)(?![a-z])/;

/**
 * Meals refused without the word „reggeli” (2026-10-21, live mocks): „Önellátó szálláshely”
 * (Dunapart Villa) and „Ellátást nem tudnak biztosítani a szállodában” (Hotel Garni). Both
 * deny the breakfast type; self-catering needs no negation word to say so.
 */
const SELF_CATERING = /onellat/;
const MEAL_SERVICE = /(?<![a-z])ellatas/;

function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The generic sample types the SOURCE contradicts: a listing item or a prose sentence
 * that names the type AND negates it („Háziállat nem engedélyezett”, „kisállatot nem
 * fogadunk”). Conservative by design — a false hit only DROPS a sample item, which
 * is the safe direction; it never adds a claim.
 */
export function deniedSampleTypes(
  listed: readonly string[],
  descriptions: readonly string[],
): string[] {
  const all = [
    ...listed.map(fold),
    ...descriptions.flatMap((d) => fold(d).split(/[.!?;\n]+/)),
  ];
  const units = all.filter((u) => NEGATION.test(u));
  const deny = SAMPLE_AMENITY_TYPES.filter((t) => units.some((u) => t.re.test(u))).map((t) => t.key);
  const noMeals =
    all.some((u) => SELF_CATERING.test(u) && !/(?<![a-z])nem onellat/.test(u)) ||
    units.some((u) => MEAL_SERVICE.test(u));
  if (noMeals && !deny.includes("breakfast")) deny.push("breakfast");
  return deny;
}

/** Is this listing item a refusal rather than an offer („Háziállat nem engedélyezett”)? */
export function isNegatedItem(label: string): boolean {
  return NEGATION.test(fold(label));
}

/** Which generic sample type (if any) a label names — one item per kind on the block. */
export function sampleTypeOf(label: string): string | null {
  const f = fold(label);
  return SAMPLE_AMENITY_TYPES.find((t) => t.re.test(f))?.key ?? null;
}

/**
 * Unit NAMES the owner's own prose gives („Family nevű apartmanunk”, „A Gold
 * apartmanunk”). Only two shapes count, both of which can only be a name: the explicit
 * „X nevű …” and the possessive „X apartmanunk/szobánk/lakosztályunk” with a
 * capitalised X. A word of the property's own name is never a unit name („A Vitorlás
 * apartmanunk” is the house). Hungarian prose only — the type word is Hungarian.
 */
export function unitNamesFromProse(descriptions: readonly string[], leadName: string): string[] {
  const own = new Set(fold(leadName).split(/[^\p{L}\d]+/u).filter(Boolean));
  const NAME = "([A-ZÁÉÍÓÖŐÚÜŰ][\\p{L}\\d-]{1,24})";
  const shapes: readonly (readonly [RegExp, (m: RegExpMatchArray) => string])[] = [
    [new RegExp(`${NAME}\\s+nevű\\s+(apartman|szob|lakosztály|stúdió|faház)`, "gu"), (m) => m[2]!],
    [
      new RegExp(`(?<![\\p{L}])${NAME}\\s+(apartman|szob|lakosztály|stúdió|faház)(?:unk|ánk|ünk)(?![\\p{L}])`, "gu"),
      (m) => m[2]!,
    ],
  ];
  const out = new Map<string, string>();
  for (const text of descriptions) {
    for (const [re, typeOf] of shapes) {
      for (const m of text.matchAll(re)) {
        const name = m[1]!;
        const type = typeOf(m) === "szob" ? "szoba" : typeOf(m);
        const key = fold(name);
        // Sentence-initial articles and pronouns are capitalised too; they are not names.
        if (/^(a|az|egy|ez|ezen|minden|mindegyik|sajat|kedves|uj|felujitott)$/.test(key) || own.has(key)) continue;
        if (!out.has(key)) out.set(key, `${name} ${type}`);
      }
    }
  }
  return [...out.values()].slice(0, 8);
}

/**
 * The services sample's items: ONLY the source's own offers (strongest first), refusals
 * and denied types out, six at most — the block's approved size. No generic top-up
 * (2026-10-21, ADR-0404): „Reggeli” stood under „Amit kínálunk” on a self-catering villa
 * (Dunapart) and on a lead with no amenities at all (Hosszúhegyi), because the block was
 * padded with generic types the source never stated. The „Minta” pill does not unsay a
 * service the guest reads as this house's. Nothing sourced → no item (the block shows its
 * empty frame and says so).
 */
export function sampleAmenityItems(
  sourced: readonly string[],
  deny: readonly string[],
  max = 6,
): string[] {
  const items: string[] = [];
  // The source items arrive already one per facility kind (the generator's buckets are
  // finer than these six types — „Kerthelyiség” and „Erkély/terasz” are two facts).
  for (const s of sourced) {
    if (items.length >= max) break;
    if (isNegatedItem(s) || items.includes(s)) continue;
    const kind = sampleTypeOf(s);
    if (kind && deny.includes(kind)) continue;
    items.push(s);
  }
  return items;
}

/** The generic sample types the source AFFIRMS — read off its own offers on the mock. */
export function affirmedSampleTypes(sourced: readonly string[]): Set<string> {
  const kinds = new Set<string>();
  for (const s of sourced) {
    if (isNegatedItem(s)) continue;
    const kind = sampleTypeOf(s);
    if (kind) kinds.add(kind);
  }
  return kinds;
}

/**
 * Does the prose state a room number OTHER than `count`? Measured 2026-10-21, Hotel Garni:
 * the portal's room-count field caught „3 db szoba légkondicionált” (a subset), while the
 * same text says „9 szobában összesen 24 főt tudnak fogadni” — the mock showed „1.–3. szoba”.
 * Any differing number before a room word means the field is not THE count, so the caller
 * drops it (one „Az egész szállás” card) rather than picking a number. Conservative: a
 * false hit only removes a number, never adds one.
 */
export function roomCountContradicted(count: number, descriptions: readonly string[]): boolean {
  const ROOM_NUMBER =
    /(?<![\d.,])(\d{1,3})\s*(?:db\.?\s+|darab\s+)?(?:[a-z]+\s+){0,2}?(?:szoba|szobas|vendegszoba|apartman|lakosztaly)/g;
  for (const d of descriptions) {
    for (const m of fold(d).matchAll(ROOM_NUMBER)) {
      if (Number(m[1]) !== count) return true;
    }
  }
  return false;
}

/**
 * Is the stated count the ROOMS INSIDE apartments, not bookable units? Centrum 3d5e8bb1
 * (2026-10-27): „ez az 5 szobás … vendégház. A … apartmanok összesen 15 fő …”; Zöldike
 * f5230165: „2 db … apartmanunkban összesen 5 szoba található” — both mocks showed
 * „1.–5. szoba” cards. True when the count stands before a ROOM word in the prose and the
 * units are apartments (the prose's unit kind, or — kind unknown — „apartman” in that same
 * sentence). Rooms let as rooms (kind "rooms"/"both") keep their count.
 * A number before „apartman” is an apartment count and is never caught here.
 */
export function roomCountInsideApartments(
  count: number,
  descriptions: readonly string[],
  unitKind: "rooms" | "apartments" | "both" | null,
): boolean {
  const ROOMS_N = new RegExp(`(?<![\\d.,])${count}\\s*(?:db\\.?\\s+|darab\\s+)?(?:[a-z]+\\s+){0,2}?szob`);
  for (const d of descriptions) {
    for (const sentence of fold(d).split(/[.!?;\n]+/)) {
      if (ROOMS_N.test(sentence) && (unitKind === "apartments" || (unitKind === null && /apartman/.test(sentence)))) return true;
    }
  }
  return false;
}

/**
 * Is the property let ONLY as a whole? Measured 2026-10-21, Szömörce fe105370: „Csak egyben
 * adjuk ki, így a ház és a kert … csak a tiétek” — yet the mock showed four separately
 * bookable „1.–4. szoba” cards from the four bedrooms. A whole-only house has ONE bookable
 * unit, so the caller drops the numbered/named sample cards (one „Az egész szállás” card).
 * „Egyben is kiadó” (rooms AND whole) and „nem csak egyben” keep the rooms.
 */
export function wholeLetOnly(descriptions: readonly string[]): boolean {
  const WHOLE_ONLY =
    /(?<![a-z])(?:csak|kizarolag)\s+(?:egyben|egeszben)(?![a-z])|(?<![a-z])(?:egyben|egeszben)\s+(?:adjuk|adom|adjak|kiado|berelheto|foglalhato)(?![a-z])/;
  const NOT_ONLY = /(?<![a-z])nem\s+(?:csak|kizarolag)\s+(?:egyben|egeszben)(?![a-z])/g;
  return descriptions.some((d) => WHOLE_ONLY.test(fold(d).replace(NOT_ONLY, " ")));
}

/**
 * Does the source SAY the place can be let as a whole — only or also? The one sample card
 * may read „Az egész szállás” on this evidence alone (TARTVA ×30, 2026-10-26: it was the
 * default, and stood on panziók, hotels and apartment houses). „Csak egyben adjuk ki”,
 * „egyben is kiadó”, „a teljes ház kibérelhető”, „az egész nyaraló a vendégeké”,
 * „kizárólagos használat”. A house's description („a ház három hálószobás”) is no such
 * statement; „nem adjuk ki egyben” is the opposite.
 */
export function wholeLetStated(descriptions: readonly string[]): boolean {
  if (wholeLetOnly(descriptions)) return true;
  const WHOLE =
    /(?<![a-z])(?:egyben|egeszben)\s+is\s+(?:kiado|berelheto|kiberelheto|foglalhato|kiadjuk|kiadom)(?![a-z])|(?<![a-z])(?:a\s+)?(?:teljes|egesz)\s+(?:haz|hazat|villa|villat|nyaralo|nyaralot|ingatlan|ingatlant|vendeghaz|vendeghazat|szallas|szallast|lakas|lakast|epulet|epuletet)\s+(?:[a-z]+\s+){0,3}?(?:kiado|berelheto|kiberelheto|foglalhato|a\s+vendegeke|az\s+onoke|a\s+tietek|a\s+tied|csak\s+az\s+onoke|kizarolag)|(?<![a-z])kizarolagos\s+hasznal/;
  const NEGATED = /(?<![a-z])nem\s+(?:adjuk|adom|adjak|kiado|berelheto|foglalhato)\s+(?:ki\s+)?(?:egyben|egeszben)(?![a-z])/g;
  return descriptions.some((d) => WHOLE.test(fold(d).replace(NEGATED, " ")));
}

/**
 * Which kinds of units does the source say it lets, when it gives no count and no names?
 * Measured 2026-10-26, Barackvirág Panzió 00660191: „Apartmanok és kétágyas szobák
 * igényelhetők … klímás szobáihoz” — the mock's one sample card read „Az egész szállás”,
 * a claim that the place is let as a whole. Several units only on evidence that SAYS so:
 * a room-letting lodging type (panzió, hotel, szálloda, fogadó, motel) in the name or the
 * prose; rooms let BY TYPE or offered („kétágyas szobák”, „szobák igényelhetők / kiadók”);
 * plural apartments („apartmanok”, „apartmanjaink”, „3 apartmanban”, an „Apartmanház” /
 * „Apartmanok” name). „A szobák klimatizáltak” alone is the
 * description of one house's rooms and changes nothing. Null = no kind stated (the caller then
 * asks wholeLetStated before the card may say „Az egész szállás”).
 */
export function unitKindOf(
  descriptions: readonly string[],
  leadName: string,
): "rooms" | "apartments" | "both" | "units" | null {
  const hay = descriptions.map(fold).join(" ");
  const name = fold(leadName);
  // A camping / camp names no rooms and no apartments: its pitches, mobile homes and cabins are several units of their own
  // kind (QA 12-06: Badacsony Camping stood „csak egyben kiadó”). The NAME only — „a közeli kemping” in prose is the area.
  const sitesByName = UNIT_SITE_NAME.test(name);
  const roomsElsewhere = multiRoomsOf(descriptions, leadName);
  const aptsElsewhere = multiFlatsOf(descriptions, leadName);
  const ROOM_TYPES = /(?<![a-z])(?:panzio|hotel|szalloda|fogado|motel)(?![a-z])/;
  const ROOMS_LET =
    /(?<![a-z])(?:egy|ket|harom|negy|tobb)agyas\s+(?:vendeg)?szob(?:ak|akat|akban)(?![a-z])|(?<![a-z])(?:vendeg)?szob(?:ak|akat)\s+(?:[a-z]+\s+)?(?:igenyelhet|kiado|foglalhat|berelhet)/;
  const APTS = /(?<![a-z])apartman(?:ok|okat|okban|okkal|okhoz|jaink|jainkat|jainkban)(?![a-z])/;
  // A number of apartments („3 apartmanban kínál 13 személynek” — Kalandor ad440016,
  // 2026-10-26). Only a neutral word may stand between: „2 hálószobás apartman”, „4 fős
  // apartman” describe ONE apartment.
  const APTS_COUNTED =
    /(?<![a-z\d.,])(?:[2-9]|[1-9]\d|ket|harom|negy|ot|hat|het|nyolc|kilenc|tiz)\s+(?:(?:db\.?|darab|kulon|kulonallo|onallo|kulonbejaratu|modern|felujitott|tagas|igenyes|kenyelmes|komfortos)\s+)?(?:studio)?apartman(?!os)[a-z]*/;
  // A name that is itself plural or a house OF apartments („EmZi Apartmanok”, „ALRO Stúdió
  // Apartmanház”, „Belvárosi Apartmanház”) — the owner's own word for several units.
  const APTS_NAME = /(?<![a-z])apartman(?:ok|haz)(?![a-z])/;
  const rooms = ROOM_TYPES.test(name) || ROOM_TYPES.test(hay) || ROOMS_LET.test(hay) || roomsElsewhere;
  const apts = APTS.test(hay) || APTS_COUNTED.test(hay) || APTS_NAME.test(name) || aptsElsewhere;
  return rooms && apts ? "both" : rooms ? "rooms" : apts ? "apartments" : sitesByName ? "units" : null;
}

/*
 * SEVERAL UNITS IN EVERY LANGUAGE (QA blind benchmark 12-06, rooms.bookable 55 → 13 of 115 wrong): Croatian „Apartmani
 * Franić”, „Studio Apartments Bella”, „Apartments Kuljiš” pages stood „Cijeli smještaj — samo u cijelosti”, though the
 * name and the source („naši apartmani”, „u apartmanima”) say several units — unitKindOf knew Hungarian words only, and a
 * lodging with no kind stated is shown as one place let only as a whole (templateKit.mockUnitsUnknown). Pásti Pincék:
 * „2 lakás” in the source. PK Szálló: a hostel is never let as one. One rule, one lexicon per language (folded: lowercase,
 * no accents). A SINGULAR name — Villa, Kuća, Vendégház, „Apartman Mia” — states nothing and keeps its old path.
 */

/** A lodging TYPE in the name that lets rooms, never the whole place: szálló, hostel, pension, inn … (HU/HR/EN/DE/IT/SL). */
const ROOM_TYPE_NAME =
  /(?<![a-z])(?:(?:turista|ifjusagi|vendeg|munkas)?szallo|hostel|hostal|pansion|pension|pensione|penzion|prenociste|gostionica|gasthof|gastehaus|gaestehaus|albergo|ostello|locanda|inn|guest\s?rooms|bed\s?(?:&|and)\s?breakfast|b\s?&\s?b|zimmer|gastezimmer|gaestezimmer|camere|affittacamere|rooms|sobe|szobak|vendegszobak)(?![a-z])/;
/** A camping / camp in the name: several units of their own kind (pitches, mobile homes, cabins). */
const UNIT_SITE_NAME =
  /(?<![a-z])(?:[a-z]*kemping|[a-z]*camping|campsite|campground|kamp|autokamp|campeggio|campingplatz|[a-z]*tabor|glamping|mobilhaz(?:ak|park)|fahazak|bungalow(?:s|ok)|bungalovi|kucice|holiday\s+park|ferienpark|villaggio|(?:bungalow|bungalo|mobilhaz|apartman|nyaralo|fahaz)\s?park|park\s+(?:bungalow|bungalo)[a-z]*)(?![a-z])/;
/** A plural flat word in the NAME (the owner's own word for several units). */
const FLATS_NAME =
  /(?<![a-z])(?:apartmani|apartmanok|apartmanhaz|apartments|appartements|appartamenti|apartmaji|apartmany|studios|studio\s+apartments|studio\s+apartmani|studiok|lakasok|vendeglakasok|ferienwohnungen|ferienapartments|residence\s+apartments|villas|vile|kuce|vendeghazak|nyaralok|holiday\s+homes|suites|lakosztalyok)(?![a-z])/;
/** The SOURCE says it lets several flats: plural forms that cannot describe one unit, and counted flats (2+). */
const FLATS_PROSE =
  /(?<![a-z])(?:apartmani|apartmanima|apartmane|apartmanskih\s+jedinica|smjestajne\s+jedinice|smjestajnih\s+jedinica|studio\s+apartmani|nasi\s+apartmani|our\s+apartments|the\s+apartments\s+(?:are|have|offer|feature)|apartments\s+(?:are|have|offer|for)|all\s+apartments|each\s+(?:apartment|studio|unit)|svaki\s+(?:apartman|studio)|svi\s+apartmani|lakasok|lakasaink|lakasainkban|vendeghazaink|vendeghazak|fahazaink|fahazak|studioink|studiok|ferienwohnungen|unsere\s+(?:apartments|ferienwohnungen|wohnungen)|appartamenti|i\s+nostri\s+appartamenti|apartmaji|nasi\s+apartmaji)(?![a-z])/;
const NUM = "(?:[2-9]|[1-9]\\d|ket|harom|negy|ot|hat|het|nyolc|kilenc|tiz|dva|dvije|tri|cetiri|pet|sest|sedam|osam|devet|deset|two|three|four|five|six|seven|eight|nine|ten|zwei|drei|vier|funf|fuenf|sechs|due|tre|quattro|cinque|sei)";
const FLATS_COUNTED = new RegExp(
  `(?<![a-z\\d.,])${NUM}\\s+(?:(?:db\\.?|darab|kulon|kulonallo|onallo|modern|felujitott|komforna|moderna|moderno|lijepa|odvojena|separate|modern|cozy|spacious|luxury|luksuzna|komfortna)\\s+)?(?:lakas|lakast|lakasban|lakasunk|vendeghaz|vendeghazat|vendeghazban|fahaz|fahazat|studio(?:t|ban)?|apartmana|apartmanu|apartmanom|studija|apartments|apartment\\s+units|units|studios|ferienwohnungen|wohnungen|appartamenti|apartmaja|apartmaji)(?![a-z])`,
);
/** Several ROOMS let by the source in another language: a plural room-letting word („sobe”, „guest rooms”, „our rooms”). */
const ROOMS_PROSE =
  /(?<![a-z])(?:nase\s+sobe|sobe\s+(?:su|imaju|nude)|sve\s+sobe|svaka\s+soba|our\s+rooms|guest\s+rooms|all\s+rooms|each\s+room|rooms\s+(?:for\s+rent|available)|unsere\s+zimmer|alle\s+zimmer|gastezimmer|gaestezimmer|le\s+nostre\s+camere|tutte\s+le\s+camere|nase\s+sobe)(?![a-z])/;
const ROOMS_COUNTED = new RegExp(
  `(?<![a-z\\d.,])${NUM}\\s+(?:(?:dvokrevetne|trokrevetne|jednokrevetne|double|twin|single|guest|modern|separate)\\s+)?(?:sobe|soba|rooms|zimmer|camere)(?![a-z])`,
);

/** Does the name or the source state several flats (any language, lexicon above)? */
export function multiFlatsOf(descriptions: readonly string[], leadName: string): boolean {
  const hay = descriptions.map(fold).join(" ");
  return FLATS_NAME.test(fold(leadName)) || FLATS_PROSE.test(hay) || FLATS_COUNTED.test(hay);
}

/** Does the name or the source state several rooms let as rooms, or a room-letting lodging type (szálló, hostel …)? */
export function multiRoomsOf(descriptions: readonly string[], leadName: string): boolean {
  const hay = descriptions.map(fold).join(" ");
  return ROOM_TYPE_NAME.test(fold(leadName)) || ROOMS_PROSE.test(hay) || ROOMS_COUNTED.test(hay);
}

/**
 * THE MOCK'S UNIT KIND from the source — one decision for the generator (generateEngine.sampleHintsOf) and the render gate
 * (mockRenderGate.wholeOnlySeveralWhy): the source's own „csak egyben” → "whole"; else the kind of several units its name
 * or prose states (unitKindOf, every language); else "whole" where it says the place can be let as a whole; else null
 * (nothing stated — the mock shows the place's spaces, let only as one: templateKit.mockUnitsUnknown).
 */
export function sampleUnitKindOf(
  descriptions: readonly string[],
  leadName: string,
): "rooms" | "apartments" | "both" | "units" | "whole" | null {
  if (wholeLetOnly(descriptions)) return "whole";
  return unitKindOf(descriptions, leadName) ?? (wholeLetStated(descriptions) ? "whole" : null);
}

/*
 * THE UNITS SECTION'S NOUN (Terv-kép 12-07, after QA rooms.bookable 12-06): a camping's sample cards stood under a
 * template's hard-wired „Szobák”, an apartment house's under „Szobáink”. The section names the units the lodging lets:
 * a camping its pitches / mobile homes / cabins as the source names them, a hostel „rooms and beds”, an apartment house
 * its apartments. One decision (here), the labels in templateKit.unitsNounLabel, the stored plans by the render gate.
 */
export type SampleUnitNoun =
  | "apartments"
  | "both"
  | "hostel"
  | "pitches"
  | "mobilehomes"
  | "cabins"
  | "pitchesMobile"
  | "pitchesCabins"
  | "mobileCabins"
  | "pitchesMobileCabins"
  | "pitchesApartments"
  | "sites";

/** Pitches named by the source (HU/HR/EN/DE/IT/SL, folded). */
const PITCH_PROSE =
  /(?<![a-z])(?:parcell[a-z]*|satorhely[a-z]*|lakokocsi[a-z]*|kamp(?:ing)?\s*mjest[a-z]*|kamp\s+parcel[a-z]*|parcel[aei]?|pitch(?:es)?|stellplatz[a-z]*|stellplaetze|stellplatze|standplatz[a-z]*|piazzol[ae]|kampirn[a-z]*\s+mest[a-z]*)(?![a-z])/;
/** Mobile homes named by the source. */
const MOBILE_PROSE =
  /(?<![a-z])(?:mobilhaz[a-z]*|mobil\s?homes?|mobile\s?homes?|mobiln[a-z]*\s+kucic[a-z]*|mobilheim[a-z]*|case\s+mobili|casa\s+mobile|mobiln[a-z]*\s+hisic[a-z]*)(?![a-z])/;
/** Cabins / bungalows named by the source. */
const CABIN_PROSE =
  /(?<![a-z])(?:fahaz[a-z]*|bungalo[a-z]*|chalets?|cabins?|drven[a-z]*\s+kucic[a-z]*|holzhaus[a-z]*|holzhutte[a-z]*|hutten|lesen[a-z]*\s+hisic[a-z]*)(?![a-z])/;
/** A camping proper (not a camp / tábor): its units are pitches even where the source names none. */
const CAMPING_NAME = /(?<![a-z])(?:[a-z]*kemping|[a-z]*camping|campsite|campground|kamp|autokamp|campeggio|campingplatz)(?![a-z])/;
/** A hostel-like lodging that lets rooms and beds. */
const HOSTEL_NAME = /(?<![a-z])(?:(?:turista|ifjusagi|munkas)?szallo|hostel|hostal|ostello|youth\s+hostel|jugendherberge)(?![a-z])/;

/**
 * The noun for the units section: null = the default („Szobák”, or „A szállás” for one place let as a whole).
 * Never for a lodging let only as a whole (sampleUnitKindOf → "whole").
 */
export function sampleUnitNounOf(descriptions: readonly string[], leadName: string): SampleUnitNoun | null {
  const kind = sampleUnitKindOf(descriptions, leadName);
  if (kind === "whole") return null;
  const name = fold(leadName);
  if (UNIT_SITE_NAME.test(name)) {
    const hay = [name, ...descriptions.map(fold)].join(" ");
    const p = PITCH_PROSE.test(hay), m = MOBILE_PROSE.test(hay), c = CABIN_PROSE.test(hay);
    if (p && m && c) return "pitchesMobileCabins";
    if (p && m) return "pitchesMobile";
    if (p && c) return "pitchesCabins";
    if (m && c) return "mobileCabins";
    if (m) return "mobilehomes";
    if (c) return "cabins";
    // a camping that also lets apartments („Ceglédi Apartmanpark & Kemping”): both kinds are named
    const apts = /(?<![a-z])(?:apartman(?:ok|okat|okban|park|haz|jaink)|apartmani|apartments|appartamenti)(?![a-z])/.test(hay);
    const pitches = p || CAMPING_NAME.test(name);
    if (apts) return pitches ? "pitchesApartments" : "apartments";
    return pitches ? "pitches" : "sites";
  }
  if (HOSTEL_NAME.test(name)) return "hostel";
  return kind === "apartments" ? "apartments" : kind === "both" ? "both" : null;
}
