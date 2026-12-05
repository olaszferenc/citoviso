// Room names a portal publishes in ENGLISH on a Hungarian page (booked.hu, 2026-10-26: Lunczer
// d86a6f11 — „Private Bathroom Twin Room”, „Family Private Bathroom Room” on the cards and in
// the alts). booked.hu's own Hungarian names keep the trade words it uses itself („Superior
// kétszemélyes szoba”, „Queen szoba”) — those are left as they are. Deterministic, no AI:
// a known English type → its Hungarian name with the listing's own qualifiers; an English
// name with no known type → a neutral „Szoba” rather than a foreign label.

/** Already Hungarian (or mixed the way booked.hu writes it) — never touched. */
const HUNGARIAN = /szob|apartman|stúdió|studio apartman|lakosztály|ház|villa|nyaraló|padlás|bérlakás|hálószobás/i;
/** Looks like an English unit name. */
const ENGLISH = /\b(?:room|suite|apartment|studio|house|home|cottage|chalet|bungalow|dorm(?:itory)?)\b/i;

const BEDROOMS: Record<string, string> = { one: "Egy", "1": "Egy", two: "Két", "2": "Két", three: "Három", "3": "Három", four: "Négy", "4": "Négy" };

/** Unit type, most specific first. */
const TYPES: readonly (readonly [RegExp, string])[] = [
  [/\bsuite\b/i, "lakosztály"],
  [/\bstudio\b/i, "stúdió"],
  [/\bapartment\b/i, "apartman"],
  [/\bholiday\s+(?:house|home)\b/i, "nyaraló"],
  [/\b(?:house|home|cottage|chalet)\b/i, "ház"],
  [/\bbungalow\b/i, "bungaló"],
  [/\bdorm(?:itory)?\b/i, "hálóterem"],
  [/\btwin\b/i, "ikerszoba"],
  [/\bdouble\b/i, "kétszemélyes szoba"],
  [/\btriple\b/i, "háromszemélyes szoba"],
  [/\bquadruple\b/i, "négyszemélyes szoba"],
  [/\bsingle\b/i, "egyszemélyes szoba"],
  [/\bqueen\b/i, "Queen szoba"],
  [/\bking\b/i, "King szoba"],
  [/\bfamily\b/i, "családi szoba"],
  [/\broom\b/i, "szoba"],
];

/** Qualifiers carried over (the listing's own words, in Hungarian where Hungarian has one). */
const QUALITY = /\b(deluxe|superior|standard|economy|comfort|classic|basic|budget|premium|executive)\b/i;
const MODIFIERS: readonly (readonly [RegExp, string])[] = [
  [/\bprivate\s+bathroom\b/i, "saját fürdőszobás"],
  [/\bshared\s+bathroom\b/i, "közös fürdőszobás"],
  [/\bbalcony\b/i, "erkélyes"],
  [/\bterrace\b/i, "teraszos"],
];

/** The Hungarian name for an English unit name; anything else comes back unchanged. */
export function hungarianRoomName(name: string): string {
  const n = name.trim();
  if (!n || HUNGARIAN.test(n) || !ENGLISH.test(n)) return n;
  const type = TYPES.find(([re]) => re.test(n))?.[1] ?? "szoba";
  // „Family … Room” keeps „családi” even when the type word is the generic room.
  const family = /\bfamily\b/i.test(n) && type !== "családi szoba" ? "családi" : "";
  const bedrooms = /\b(one|two|three|four|[1-4])[-\s]bedroom\b/i.exec(n)?.[1]?.toLowerCase();
  const quality = QUALITY.exec(n)?.[1];
  const parts = [
    quality ? quality.charAt(0).toUpperCase() + quality.slice(1).toLowerCase() : "",
    family,
    ...MODIFIERS.filter(([re]) => re.test(n)).map(([, hu]) => hu),
    bedrooms ? `${BEDROOMS[bedrooms]!.toLowerCase()} hálószobás` : "",
    type,
  ].filter(Boolean);
  const out = parts.join(" ");
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/** booked.hu's bed line in English („2 Bunk beds”, „1 Single Bed or 1 Double Bed”, „King Size
 *  Beds”) → the Hungarian words booked.hu itself uses elsewhere; other text is left as is. */
const BEDS: readonly (readonly [RegExp, string])[] = [
  [/\bbunk\s+beds?\b/gi, "emeletes ágy"],
  [/\bsofa\s+beds?\b/gi, "kanapéágy"],
  [/\b(?:king|queen)\s+size\s+beds?\b/gi, "nagy franciaágy"],
  [/\bdouble\s+beds?\b/gi, "franciaágy"],
  [/\bsingle\s+beds?\b/gi, "egyszemélyes ágy"],
  [/\btwin\s+beds?\b/gi, "külön ágy"],
  [/\bbeds?\b/gi, "ágy"],
  [/\s+or\s+/gi, " vagy "],
  [/\s+and\s+/gi, " és "],
];
export function hungarianBedNote(note: string): string {
  if (!/\b(?:beds?|bunk)\b/i.test(note)) return note;
  return BEDS.reduce((s, [re, hu]) => s.replace(re, hu), note);
}

/**
 * NEMZETKÖZI C: an English portal unit name on a page in ANOTHER language (a Croatian page
 * showing „Apartment with Sea View”). Translating the composite name is Bábel's work, not a
 * table's — so the page names the unit by its TYPE, through the page's own pack (T with a
 * literal key per type, templateKit.ts). Hungarian keeps hungarianRoomName; an English page
 * and a name that is not English keep the name as published.
 */
export function localRoomName(name: string, lang: string | undefined, typeName: (hungarianType: string) => string): string {
  const l = lang ?? "hu";
  // (12-05) a portal's own reference never stands in the name; a bare portal code reads as its type + capacity
  const n = withoutPortalId(name.trim());
  const code = portalCodeOf(n);
  if (code) {
    const t = l === "hu" ? cap(code.type) : typeName(code.type);
    return code.capacity ? `${t} ${code.capacity}` : t;
  }
  if (l === "hu") {
    // a name in a third language (not English — hungarianRoomName answers that) gives way to its type
    if (n && !ENGLISH.test(n) && isForeignRoomName(n, l)) return cap(roomTypeOf(n));
    return hungarianRoomName(n);
  }
  if (l !== "en" && n && ENGLISH.test(n)) {
    const type = TYPES.find(([re]) => re.test(n))?.[1] ?? "szoba";
    return typeName(type);
  }
  if (n && isForeignRoomName(n, l)) return typeName(roomTypeOf(n));
  return n;
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * A PORTAL'S REFERENCE IN A UNIT NAME (coordinator 12-05, Diana 969c5195 „A2+1 (ID: 13172)”, Rasin 07384af9 „A5+1 (ID: 85395)”):
 * the listing's object number is the portal's bookkeeping, not a name a guest reads. Bracketed or labelled ids
 * („(ID: 13172)”, „[Ref. 2201]”, „šifra: 44”, „#12345”, „(123456)”) leave the name.
 */
const PORTAL_ID_RES: readonly RegExp[] = [
  /\s*[([]\s*(?:id|nr\.?|no\.?|ref\.?|šifra|sifra|kod|kód|code|obj(?:ekt)?\.?|object)\s*[:.#]?\s*[0-9][0-9-]*\s*[)\]]/giu,
  /\s*(?<!\p{L})(?:id|ref\.?|šifra|sifra|kod|kód|code|obj(?:ekt)?\.?)\s*[:#]\s*[0-9][0-9-]*/giu,
  /\s*(?<!\p{L})id\s+[0-9]{3,}/giu,
  /\s*#\s*[0-9]{3,}/gu,
  /\s*[([]\s*[0-9]{4,}\s*[)\]]/gu,
];
export function withoutPortalId(name: string): string {
  let n = name;
  for (const re of PORTAL_ID_RES) n = n.replace(re, " ");
  return n.replace(/\s{2,}/g, " ").replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, "").trim();
}
export function hasPortalId(name: string): boolean {
  return PORTAL_ID_RES.some((re) => {
    re.lastIndex = 0;
    const hit = re.test(name);
    re.lastIndex = 0;
    return hit;
  });
}

/** A bare portal unit code (the Adriatic listings' „A2+1”, „SA2”, „R3”): letter = type, digits = capacity. */
const PORTAL_CODE = /^(app|ap|a|sa|st|s|r)\s*-?\s*([0-9]{1,2})(?:\s*\+\s*([0-9]{1,2}))?$/i;
export function portalCodeOf(name: string): { readonly type: string; readonly capacity: string } | null {
  const m = PORTAL_CODE.exec(name.trim());
  if (!m) return null;
  const k = m[1]!.toLowerCase();
  const type = k.startsWith("a") ? "apartman" : k.startsWith("s") ? "stúdió" : "szoba";
  return { type, capacity: m[3] ? `${m[2]}+${m[3]}` : m[2]! };
}

/**
 * THE NAME'S LANGUAGE (coordinator 12-05, Pavlović 0b04006b: Polish unit names — „Apartament 4-osobowy Deluxe Standard z 2
 * pomieszczeniami sypialnianymi” — on a Croatian page). Unit-name words by language group; a name is FOREIGN on a page when
 * another group has more word hits than the page's own (shared words like „apartman” count for both, so a tie is no proof).
 */
const L = "(?<!\\p{L})";
const ROOM_WORDS: Readonly<Record<string, RegExp>> = {
  hu: new RegExp(`${L}(?:szob|apartman|lakosztály|stúdió|ház(?!\\p{L})|nyaraló|hálószob|személyes|franciaágy|erkély|terasz|kilátás|vendégház)`, "giu"),
  en: new RegExp(`${L}(?:rooms?|apartments?|house|home|cottage|bedrooms?|double|twin|single|family|view|with|sea|garden|suite)(?!\\p{L})`, "giu"),
  sh: new RegExp(`${L}(?:sob[aeiu]|sobom|apartman|apartma(?!\\p{L})|kuć|kuc[aei](?!\\p{L})|hiša|spavać|spavac|spalnic|pogled|obiteljsk|dvokrevetn|trokrevetn|jednokrevetn|krevet|balkon(?:om)|teras(?:om))`, "giu"),
  pl: new RegExp(`${L}(?:pokój|apartament|osobow|sypialn|pomieszcz|widokiem|domek|rodzinn|łazienk|łóżk|z balkonem)`, "giu"),
  cssk: new RegExp(`${L}(?:pokoj|apartmán|lůžk|lôžk|ložnic|spáln|izb[ay](?!\\p{L})|chat[ay](?!\\p{L}))`, "giu"),
  de: new RegExp(`${L}(?:zimmer|ferienwohnung|wohnung|ferienhaus|schlafzimmer|doppelzimmer|einzelzimmer|mit(?!\\p{L})|appartement)`, "giu"),
  it: new RegExp(`${L}(?:camer[ae](?!\\p{L})|appartament[oi]|matrimoniale|bilocale|trilocale|monolocale|vista(?!\\p{L}))`, "giu"),
  fr: new RegExp(`${L}(?:chambre|appartement|vue(?!\\p{L})|maison)`, "giu"),
  es: new RegExp(`${L}(?:habitaci[oó]n|apartamento|cama(?!\\p{L})|vistas)`, "giu"),
  ro: new RegExp(`${L}(?:cameră|camera(?!\\p{L})|apartament(?!o)|dublă|vedere)`, "giu"),
  nl: new RegExp(`${L}(?:kamer(?!\\p{L})|appartement|tweepersoons|vakantiehuis)`, "giu"),
};
/** The page language → its word group. */
const GROUP_OF: Readonly<Record<string, string>> = { hr: "sh", sr: "sh", bs: "sh", sl: "sh", me: "sh", cs: "cssk", sk: "cssk" };
export function isForeignRoomName(name: string, lang: string | undefined): boolean {
  const own = GROUP_OF[lang ?? "hu"] ?? lang ?? "hu";
  if (!ROOM_WORDS[own]) return false; // a page language without a word list: no judgement
  const hits = (re: RegExp) => new Set((name.match(re) ?? []).map((w) => w.toLowerCase())).size;
  const mine = hits(ROOM_WORDS[own]!);
  return Object.entries(ROOM_WORDS).some(([g, re]) => g !== own && hits(re) > mine);
}

/** The unit's type in any of the listed languages (the Hungarian key roomTypeName translates), most specific first. */
const ANY_TYPES: readonly (readonly [RegExp, string])[] = [
  [/suite|lakosztály/iu, "lakosztály"],
  [/studi[oó]|monolocale|garsonier/iu, "stúdió"],
  [/apartm|apartament|appartament|appartement|ferienwohnung|wohnung|bilocale|trilocale/iu, "apartman"],
  [/holiday\s+(?:house|home)|vakantiehuis|ferienhaus|nyaraló/iu, "nyaraló"],
  [/house|ház|kuć|kuca|hiša|haus|domek|casa|maison|chata|chalupa|cottage|chalet/iu, "ház"],
  [/bungalo/iu, "bungaló"],
  [/double|doppel|dvokrevet|dwuosobow|dvoulůžk|dvojlôžk|matrimoniale|kétszemélyes|tweepersoons/iu, "kétszemélyes szoba"],
  [/single|einzel|jednokrevet|jednoosobow|jednolůžk|egyszemélyes|singola/iu, "egyszemélyes szoba"],
  [/triple|trokrevet|trzyosobow|třílůžk|háromszemélyes|tripla/iu, "háromszemélyes szoba"],
  [/family|famili|obiteljsk|rodzinn|rodinn|családi/iu, "családi szoba"],
];
export function roomTypeOf(name: string): string {
  return ANY_TYPES.find(([re]) => re.test(name))?.[1] ?? "szoba";
}

/**
 * The page-text verdict on one unit name as it stands on a rendered page: a portal id or code, or a name in another
 * language than the page's. Null = fine. (The render step localRoomName answers each of them.)
 */
export function roomNameFault(name: string, lang: string | undefined): string | null {
  if (hasPortalId(name)) return "portál-azonosító";
  if (portalCodeOf(name)) return "portál-kód";
  if (isForeignRoomName(name, lang)) return "más nyelvű";
  return null;
}
