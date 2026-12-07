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
 * Every language (blind run 12-07, Villa Dalmatian Dream: „Cijela kuća samo za Vas … tri smještajne jedinice … nisu
 * dijeljeni s drugim gostima” — three units, let only as one house; Vitorlás Vendégház „teljes háza kizárólagosan foglalható,
 * 7 apartmannal”): HR / DE / EN statements of the same. The whole-let statement is STRONGER than counted units: the band
 * stays, the rooms / flats it counts are the description's, never cards.
 */
export function wholeLetOnly(descriptions: readonly string[]): boolean {
  const WHOLE_ONLY =
    /(?<![a-z])(?:csak|kizarolag)\s+(?:egyben|egeszben)(?![a-z])|(?<![a-z])(?:egyben|egeszben)\s+(?:adjuk|adom|adjak|kiado|berelheto|foglalhato)(?![a-z])|(?<![a-z])(?:cijela|cijeli|cela|celi)\s+(?:kuca|vila|smjestaj|objekt|apartman)\s+(?:je\s+)?samo\s+za\s+(?:vas|vase)(?![a-z])|(?<![a-z])samo\s+za\s+vase\s+drustvo(?![a-z])|(?<![a-z])nisu\s+dijeljen[aei]?\s+s\s+drugim\s+gostima(?![a-z])|(?<![a-z])(?:iznajmljuje\s+se\s+)?samo\s+u\s+cijelosti(?![a-z])|(?<![a-z])nur\s+(?:komplett|als\s+ganzes|im\s+ganzen)(?![a-z])|(?<![a-z])das\s+ganze\s+haus\s+(?:nur\s+|ganz\s+)?fur\s+sie(?![a-z])|(?<![a-z])(?:the\s+)?(?:whole|entire)\s+(?:house|villa|property|place)\s+(?:is\s+)?(?:just|only|all)\s+for\s+you(?![a-z])|(?<![a-z])not\s+shared\s+with\s+other\s+guests(?![a-z])|(?<![a-z])(?:only\s+rented|rented\s+only)\s+as\s+a\s+whole(?![a-z])|(?<![a-z])kizarolag\s+az?\s+onok(?:e|\s+tarsasaga)(?![a-z])|(?<![a-z])(?:kizarolag(?:osan)?|csak)\s+(?:egyben\s+|egeszben\s+)?(?:foglalhato|berelheto|kiado)(?![a-z])|(?<![a-z])teljes\s+(?:egeszeben|egeszeben\s+egyben)\s+(?:foglalhato|berelheto|kiado)(?![a-z])|(?<![a-z])(?:nur|ausschliesslich)\s+(?:als\s+ganzes\s+)?(?:buchbar|zu\s+mieten)(?![a-z])|(?<![a-z])(?:iznajmljuje\s+se|rezervira\s+se)\s+(?:samo\s+)?(?:u\s+cijelosti|kao\s+cjelina)(?![a-z])/;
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
/**
 * THE OWN PAGE'S TEXT IS MARKED (writerSources.unitTextsOf): it feeds the language-general plural rules (multiFlatsOf /
 * multiRoomsOf) only — never the Hungarian ROOM heuristics below (a „hotel” / „panzió” word anywhere, „szobák … kiadó”) —
 * the Hungarian flat words and counts („két apartman”) read it as any source —, which on an own site's marketing English read „rather than split across three hotel rooms” as a hotel (blind run
 * 12-07, Villa Mare).
 */
export const OWN_PAGE_MARK = "\u2063own\u2063 ";
/** A source text without the own page's menu labels (a bare label decides nothing — multiFlatsOf). */
// its lines are separate statements: joined with a sentence end, so no count runs from one line's number into the next
// line's unit word („… 2” ⏎ „Apartman …” — blind run 12-07, Castle Apartman, Apartman Donat)
const ownProse = (d: string): string =>
  d.startsWith(OWN_PAGE_MARK) ? d.split("\n").filter((l) => !/^(?:\u2063own\u2063 )?menu:/.test(l)).join(" . ") : d;

export function unitKindOf(
  descriptions: readonly string[],
  leadName: string,
): "rooms" | "apartments" | "both" | "units" | null {
  // the own page's PROSE lines feed the flat words and counts; its menu labels decide nothing (ownProse)
  const hayAll = descriptions.map(ownProse).map(fold).join(" ");
  const hay = descriptions.filter((d) => !d.startsWith(OWN_PAGE_MARK)).map(fold).join(" ");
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
  const apts = APTS.test(hayAll) || APTS_COUNTED.test(hayAll) || APTS_NAME.test(name) || aptsElsewhere;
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

/*
 * THE OWN SITE'S WORDS (Terv-kép 12-07 — Apartment Bakarić „Dva apartmana … Oba apartmana”, Hajós Ház „Két apartman”, Villa
 * Dolores „unsere schönen Appartements”): the unit text of the own site (scraper/unitText.ts — the sentences naming a unit,
 * and „menu: <label>” lines) joins the descriptions, marked (OWN_PAGE_MARK). Measured blind (12-07, 13 runs, 3 000+ leads):
 * the own page decides FLATS from its prose only — a bare menu label and any room reading from it were wrong too often (a
 * villa's „Apartments” section, its bedrooms), they decide nothing. Both / each of them („oba apartmana”, „mindkét apartman”, „beide Ferienwohnungen”) and a numbered
 * second flat („Apartman 1 … Apartman 2”) count several (a numbered ROOM — „Soba 1, Soba 2” — may be the bedrooms of one flat: not counted). „2 hálószoba”, „dvije spavaće sobe”, „2 Zimmer” INSIDE a flat
 * („ima / with / mit / hat 2 rooms”, „Apartman 1: dvije sobe”) are the flat's rooms, never two units (FLAT_HAS_ROOMS).
 */
/** Both / each of the flats, and the German / French plural in prose. */
const FLATS_BOTH =
  /(?<![a-z])(?:oba|obadva|obje|mindket|mindharom|beide|both)\s+(?:a\s+)?(?:apartmana|apartmani|apartmanban|apartman|studija|apartments|appartements|ferienwohnungen|wohnungen|lakas|lakasban)(?![a-z])|(?<![a-z])(?:unsere|alle|die|nos|les|tous\s+les)\s+(?:[a-z]+\s+)?appartements(?![a-z])/;
/** A numbered SECOND unit next to the first („Apartman 1 … Apartman 2”) — never a capacity („Apartman 2+2”, „2 osobe”), and
 *  only as a heading: the number ends the phrase („Apartman 2:”, „Apartman 2 (4 fő)”, „Apartman 1 €73”), never a sentence
 *  going on („Az apartman 2 teljes értékű szobával” — blind run 12-07, Castle Apartman). */
const NUMBERED_UNIT = (n: number): RegExp =>
  new RegExp(`(?<![a-z])(?:apartman|apartment|appartement|studio|ferienwohnung|wohnung|lakas)\\s+(?:no\\.?\\s*|nr\\.?\\s*|br\\.?\\s*|#)?${n}(?![\\d+.,/x])(?!\\s*(?:\\+|osob|oseb|person|pax|fo|fos|agy|bed|km|m2|m\\b|sz))(?=\\s*(?:$|[.:;(\\-–—|,€$]|\\s\\.\\s))`);
const numberedUnits = (hay: string): boolean => NUMBERED_UNIT(1).test(hay) && NUMBERED_UNIT(2).test(hay);
/** The rooms OF a flat / house („ima 2 sobe”, „with 2 rooms”, „mit 2 Zimmer”): the counted-rooms match is no unit count. */
const FLAT_HAS_ROOMS =
  /(?<![a-z])(?:ima|imaju|sa|s|with|has|have|having|mit|hat|haben|con|ha|hanno|z|ma)\s+(?:[a-z]+\s+){0,2}$|(?<![a-z])(?:apartman|apartment|appartement|wohnung|studio|lakas|kuca|haus|house|villa)(?![a-z])[^.;!?]{0,25}$/;

/** Does the name or the source state several flats (any language, lexicon above)? */
export function multiFlatsOf(descriptions: readonly string[], leadName: string): boolean {
  const hay = descriptions.map(ownProse).map(fold).join(" ");
  // a bare menu label of the own page decides nothing (ownProse — blind runs 12-07: 5 of its readings were a one-villa site's
  // „Apartments” section, a real-estate site's or a directory's menu)
  return FLATS_NAME.test(fold(leadName)) || FLATS_PROSE.test(hay) || FLATS_COUNTED.test(hay) || FLATS_BOTH.test(hay) || numberedUnits(hay);
}

/** Counted rooms that are let as rooms — not the rooms a flat has (FLAT_HAS_ROOMS). */
function roomsCounted(hay: string): boolean {
  const re = new RegExp(ROOMS_COUNTED.source, "g");
  for (const m of hay.matchAll(re)) if (!FLAT_HAS_ROOMS.test(hay.slice(Math.max(0, (m.index ?? 0) - 40), m.index ?? 0))) return true;
  return false;
}

/** Does the name or the source state several rooms let as rooms, or a room-letting lodging type (szálló, hostel …)? */
/**
 * ONE HOUSE (blind runs 12-07 — Authentic Stone Villa „kuća za odmor … šest soba”; Villa Emmaus „Cijelo privatno imanje …
 * svaka soba vile”; Villa Altra „a family vacation home” under a menu „Apartments”; Kakukk „Privát vendégház akár 10 fő
 * részére” under „Apartmanok”): the source names the lodging one (holiday / private / whole) house — its rooms, counted or
 * in prose, are the house's, and a bare menu label alone does not make it several flats. A room-type NAME and the flats'
 * own prose / counts still count; „a teljes ház IS bérelhető” (also as a whole) is no such statement.
 */
const HOLIDAY_HOUSE =
  /(?<![a-z])(?:kuca\s+za\s+odmor|holiday\s+(?:house|home|villa)|(?:family\s+)?vacation\s+(?:house|home|rental)|ferienhaus|ferienvilla|casa\s+vacanze|nyaralohaz|nyaralo\s+kiado|hisa\s+za\s+pocitnice|(?:privat|teljes|egesz|onallo)\s+(?:vendeghaz|haz|villa|nyaralo)(?!\s+is)(?![a-z])|private\s+(?:villa|house|retreat)|(?:whole|entire)\s+(?:house|villa|property)|cijel[aoi]\s+(?:privatn[aoi]\s+)?(?:kuca|vila|imanje|objekt)|privatn[aoi]\s+(?:vila|kuca|imanje|utociste)|svaka\s+soba\s+(?:vile|kuce)|each\s+room\s+of\s+the\s+(?:villa|house))(?![a-z])/;

const BEDROOMS_COUNTED = new RegExp(
  `(?<![a-z\\d.,])${NUM}\\s+(?:[a-z]+\\s+)?(?:spavac[aeih]+\\s+sob[aeu]?|halo(?:szoba|szobas|szobaval|szobaja)?|bedrooms?|schlafzimmer|camer[ae]\\s+da\\s+letto|spaln[iac]+)(?![a-z])|(?<![a-z])(?:spavace\\s+sobe|bedrooms|schlafzimmer|halo\\s*szobak?)\\s*:\\s*\\d`,
);

const SINGLE_FLAT = /(?<![a-z])(?:apartmanunk|az\s+apartman(?:ban|t)?|a\s+lakas|our\s+apartment|the\s+apartment|this\s+apartment|nas\s+apartman|apartman\s+(?:ima|se\s+nalazi)|unser(?:e)?\s+(?:apartment|ferienwohnung|wohnung)|die\s+(?:ferien)?wohnung)(?![a-z])/;

export function multiRoomsOf(descriptions: readonly string[], leadName: string): boolean {
  // the own page's text never decides ROOMS (blind runs 12-07: 7 of its room readings were a house's or a flat's bedrooms —
  // „7 rooms, 9 bathrooms” on a villa, „each room” of a villa, „2 szoba” of one flat, a booking widget's „1 cameră”)
  const hay = descriptions.filter((d) => !d.startsWith(OWN_PAGE_MARK)).map(fold).join(" ");
  // a house's bedrooms counted („4 spavaće sobe”, „3 hálószoba”, „Schlafzimmer: 2” — blind run 12-07, White villa: „Svaka soba
  // ima kupaonicu … Četiri potpuno opremljene sobe za 10 osoba”): the house's rooms, the room prose and counts are its own
  if (ROOM_TYPE_NAME.test(fold(leadName))) return true;
  if (HOLIDAY_HOUSE.test(hay) || BEDROOMS_COUNTED.test(hay)) return false;
  // one flat described in the singular („Apartmanunk … az apartman 51 nm” over a line „2 szoba” — blind run 12-07, Velence
  // Sunset): a bare count of rooms is the flat's; „our rooms” prose and a room-type name still count
  return ROOMS_PROSE.test(hay) || (roomsCounted(hay) && !SINGLE_FLAT.test(hay));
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
