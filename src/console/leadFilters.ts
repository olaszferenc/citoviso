// Lead-list COLUMNS and FILTERS — one registry, used by three places that used to
// drift apart: the data layer (which rows survive), the view (which header carries
// which control, and what the filter summary SAYS), and the guard.
//
// WHY a registry and not three hand-kept lists: the default filter used to be
// labelled "min. 1 kép" while the predicate actually ran on the MATERIAL column —
// so the operator read a promise about the FOTÓK column and saw 0 in it on 100 of
// the 260 listed rows (Elek FK-003, 2026-09-11). A label and a predicate that live
// in different files WILL drift. Here a filter cannot name a column it does not
// read: both its predicate and its summary are derived from the same `cell()`.

import { T } from "../i18n/mail.js";

import type { LeadListRow, LeadQuery } from "./data.js";
import { consoleLang } from "./i18nCtx.js";

export type LeadColumnKey =
  | "name"
  | "surveyed"
  | "region"
  | "country"
  | "city"
  | "qualification"
  | "photos"
  | "material"
  | "match"
  | "contact"
  | "mock";

export interface LeadColumnDef {
  readonly key: LeadColumnKey;
  /**
   * The value the COLUMN CELL stands for — the single comparable truth behind the
   * rendered cell. Filtering, sorting and the guard all read this, never the row
   * fields directly, so "what the column shows" and "what the filter tests" are the
   * same expression.
   */
  readonly cell: (r: LeadListRow) => string | number;
  /**
   * Override when the cell DISPLAYS something other than its filter value. Terület is
   * the only such column: it filters on the area id and shows the area's human name,
   * so sorting on `cell` would order by a string the operator never sees — the same
   * mistake as a label naming a column it does not read.
   */
  readonly sortBy?: (r: LeadListRow) => string | number;
  /** True where the column holds a number (the "legalább" filters live on these). */
  readonly numeric?: boolean;
  /**
   * Every value the cell DISPLAYS, where that is more than one. The MOCK cell shows the
   * mock state AND, below it, the "✓ kiküldve" mark — two facts, one cell. A multi
   * filter on such a column passes a row when ANY of these is selected, so the filter
   * can offer exactly the marks the cell prints and nothing it does not.
   */
  readonly tags?: (r: LeadListRow) => readonly string[];
}

export const LEAD_COLUMNS: Record<LeadColumnKey, LeadColumnDef> = {
  name: { key: "name", cell: (r) => r.name },
  // WHEN the scrape recorded this player. The list has always arrived in this order
  // ("legutóbb felmért elöl") while carrying no date anywhere, so the operator could
  // neither see the age of a lead nor check that the stated order was the real one
  // (Elek FK-003 Z1, 2026-09-13). ISO text: its lexical order IS its chronological
  // order, so the shown value and the sort key are the same string.
  surveyed: { key: "surveyed", cell: (r) => r.surveyedAt },
  // ⚠️ The cell value of an area WITHOUT a `region` record is the empty bucket, not
  // the raw id: `bs` / `_test` / `Balaton` are scrape-definition keys, and printing
  // them among human area names made the column read as if those were places
  // (Elek FK-003 H1). Empty = "nincs besorolás", exactly like country/city.
  region: {
    key: "region",
    cell: (r) => (r.regionKnown ? r.region : ""),
    // ⚠️ The sort key of the unclassified bucket is the PHRASE THE CELL PRINTS, not the
    // empty filter value. With "" the three unclassified rows sorted to the very front
    // while the screen showed "nincs besorolás" among the B-words — an order that
    // contradicts itself for anyone reading down the column, which is the same class of
    // defect as a label naming a column it does not read.
    sortBy: (r) => (r.regionKnown ? r.regionLabel : unknownRegionLabel(consoleLang())),
  },
  country: { key: "country", cell: (r) => r.country ?? "" },
  city: { key: "city", cell: (r) => r.city ?? "" },
  qualification: { key: "qualification", cell: (r) => r.qualification ?? "unknown" },
  photos: { key: "photos", cell: (r) => r.photos, numeric: true },
  material: { key: "material", cell: (r) => r.material, numeric: true },
  match: { key: "match", cell: (r) => r.matchConfidence ?? -1, numeric: true },
  contact: { key: "contact", cell: (r) => r.contact },
  // ⛔ NOT the newest mock's state: the cell stands for the mock the lead is BEST
  // served by (`pickShownMock`) — see there for the measured bug.
  mock: {
    key: "mock",
    cell: (r) => (r.mockArtifact ? r.mockArtifact.status : "none"),
    // Sorted by the WORD the cell prints, not the enum: `approved` < `none` < `rejected`
    // put „nincs” between „jóváhagyva” and „elutasítva” — an order nobody reading down
    // the column can follow (same class as the Terület sort above).
    // The „✓ kiküldve” mark is part of what the cell prints, so it is part of the key: without
    // it the sent and the not-yet-sent „jóváhagyva” rows tied and interleaved — the send
    // queue (`approved_unsent`) made that difference the one the operator scans for.
    sortBy: (r) =>
      mockStatusLabel(r.mockArtifact ? r.mockArtifact.status : "none", consoleLang()) +
      (r.outreachSentAt ? ` ${mockSentLabel(consoleLang())}` : ""),
    tags: (r) => [
      r.mockArtifact ? r.mockArtifact.status : "none",
      ...(r.outreachSentAt ? [MOCK_SENT_CODE] : []),
      ...(isApprovedUnsent(r) ? [MOCK_APPROVED_UNSENT_CODE] : []),
    ],
  },
};

/** Every column the header offers as a sort — i.e. all of them. */
export const SORTABLE_COLUMNS: readonly LeadColumnKey[] = Object.keys(
  LEAD_COLUMNS,
) as LeadColumnKey[];

/** Column header text (UI copy → a function of the language, ADR-0067 ③). */
export function columnLabel(key: LeadColumnKey, lang = "hu"): string {
  switch (key) {
    case "name":
      return T(lang, "Név");
    case "surveyed":
      return T(lang, "Felmérve");
    // ⛔ NOT "Régió". The value is the SCRAPE AREA the lead came from, and under a
    // "Régió" header the operator reads it as the lead's own geographic region —
    // which it is not: 529 of 595 leads carried the same area name, Siófok and
    // Balatonlelle among them (Elek FK-003 H2). "Terület" is the console's own word
    // for this entity (▸ Területek), so the header names what it shows.
    case "region":
      return T(lang, "Terület");
    case "country":
      return T(lang, "Ország");
    case "city":
      return T(lang, "Város");
    case "qualification":
      return T(lang, "Kvalifikáció");
    case "photos":
      return T(lang, "Fotók");
    case "material":
      return T(lang, "Anyag");
    case "match":
      return T(lang, "Match");
    case "contact":
      return T(lang, "Kontakt");
    case "mock":
      return T(lang, "Mock");
  }
}

/**
 * What the column MEANS — rendered as the header tooltip and in the legend under
 * the table. "Fotók" and "Anyag" had the same one-sentence description in the
 * handbook, which is exactly why nobody could tell which one the default filter
 * was measuring.
 */
export function columnMeaning(key: LeadColumnKey, lang = "hu"): string {
  switch (key) {
    case "name":
      return T(lang, "A szereplő neve a gyűjtésből; a névre koppintva nyílik a lead-lap.");
    case "surveyed":
      return T(lang, "Mikor vette fel a gyűjtés ezt a szereplőt. Alapból ez a lista sorrendje: a legutóbb felmért áll elöl.");
    case "region":
      return T(
        lang,
        "MELYIK gyűjtési terület (kereső-doboz) hozta be a leadet — a terület neve, NEM a lead földrajzi besorolása. Hogy hol van a szállás, azt az Ország és a Város oszlop mondja meg.",
      );
    case "country":
      return T(lang, "A gyűjtés országa egységes kóddal; „–” = a gyűjtés nem hozott országot.");
    case "city":
      return T(lang, "A gyűjtés települése; „–” = a gyűjtés nem hozott települést.");
    case "qualification":
      return T(lang, "A honlap-helyzet: nincs honlap / elavult / modern / ismeretlen.");
    case "photos":
      // A PLAFON kimondva: a „10" nem darabszám, hanem felső korlát (mérve: 595 leadből 365).
      return T(
        lang,
        "CSAK a Google Places-ből letöltött szállás-fotók száma. A Google legfeljebb {cap}-et ad vissza, ezért a {cap} PLAFON: a „{cap}+” jelölés azt jelenti, hogy ennyinél több is lehet.",
        { cap: String(PLACES_PHOTO_CAP) },
      );
    case "material":
      return T(
        lang,
        "MINDEN összegyűjtött kép (Places + portál-profil + Street View) — ebből készül a mock.",
      );
    case "match":
      // ⛔ NEM „–": a hiányzó érték SZÖVEGESEN áll a cellában, és az ALAPÉRTÉK jelölve van
      // (jóváhagyott terv ⑥) — 54 lead pontosan 0,85, 109-nek nincs értéke.
      return T(
        lang,
        "0 és 1 közti pontszám: mennyire biztos, hogy a megtalált portál-profil tényleg EHHEZ a szálláshoz tartozik. A {base} a képlet ALAPÉRTÉKE (nem mért egyezés), a „nincs találat” pedig azt jelenti, hogy a gyűjtés nem talált portál-profilt.",
        { base: decimalText(MATCH_BASE_VALUE, lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) },
      );
    case "contact":
      return T(lang, "A legjobb elérhető megkeresési csatorna.");
    case "mock":
      // A szavak a REGISZTERBŐL — így a jelmagyarázat nem tud olyat felsorolni, amit a
      // cella vagy a szűrő másképp ír (jóváhagyott terv ③).
      return T(
        lang,
        "A lead mock-állapota: {approved}, ha van jóváhagyott mockja; különben {generated}, ha van döntésre váró; {rejected}, ha mind elutasított; {none}, ha még nincs mockja. A „{sent}” jel alatta: a megkeresés elment (bármelyik csatornán).",
        {
          approved: mockStatusLabel("approved", lang),
          generated: mockStatusLabel("generated", lang),
          rejected: mockStatusLabel("rejected", lang),
          none: mockStatusLabel("none", lang),
          sent: mockSentLabel(lang),
        },
      );
  }
}

/**
 * What the Terület column prints for a lead whose scrape area has no `region` record.
 *
 * ⛔ It used to print the raw key (`bs`, `_test`, `Balaton`) with a small `?` next to
 * it, so three rows carried a developer identifier in a column of human place names
 * (Elek FK-003 H1). A missing classification is a STATE, and the cell says the state.
 * The key itself stays reachable in the cell's tooltip — it is diagnostics, not the
 * operator's label.
 */
export function unknownRegionLabel(lang = "hu"): string {
  return T(lang, "nincs besorolás");
}

/**
 * A MOCK-ÁLLAPOT SZAVA — egy regiszter, amit MINDEN fogyasztó ebből vesz.
 *
 * ⛔ Mért hiba (Elek FK-003, 2026-09-13): a lista MOCK cellája, a szűrő-opció felirata és a
 * jelmagyarázat is a NYERS adatbázis-értéket írta ki (`approved` / `generated` / `rejected`)
 * egy egyébként végig magyar felületen — ugyanaz a hibaosztály, amit az ADR-0141 zárt le a
 * lead-lapon. Ráadásul HÁROM szó volt forgalomban ugyanarra a három állapotra: a nyers enum,
 * a lead-lap „mock: approved" pirulája és a mentés-visszaigazolás „legenerálva" szava.
 *
 * ⚠️ Ismeretlen értéket NEM találgatunk (ADR-0141 ①): olvashatóvá tesszük (alsó vonás →
 * szóköz), tehát egy ÚJ enum-érték csúnyán, de IGAZUL jelenik meg — nem tűnik el, és nem
 * kap kitalált magyar nevet.
 *
 * Jóváhagyott terv: `assets/design-refs/console/lead-list/` ③.
 */
export function mockStatusLabel(status: string | null | undefined, lang = "hu"): string {
  switch (status) {
    case "none":
    case null:
    case undefined:
    case "":
      return T(lang, "nincs");
    case "generated":
      return T(lang, "legenerálva");
    case "approved":
      return T(lang, "jóváhagyva");
    case "rejected":
      return T(lang, "elutasítva");
    default:
      return status.replace(/_/g, " ");
  }
}

/** A MOCK oszlop szűrő-opciói — a kód és a felirat EGY helyen, a cella szavával. */
export const MOCK_STATUSES: readonly string[] = ["none", "generated", "approved", "rejected"];

/**
 * A „✓ kiküldve” jel KÓDJA a MOCK oszlop szűrőjében. Nem mock-állapot (a mock_artifact
 * `sent` értékével nem keverhető), hanem a cella második jelölése: a lead valamelyik
 * követett linkje már kiment.
 */
export const MOCK_SENT_CODE = "sent_out";

/** A „✓ kiküldve” jel szava — a cella, a jelmagyarázat és a szűrő-opció EZT írja. */
export function mockSentLabel(lang = "hu"): string {
  return T(lang, "✓ kiküldve");
}

/**
 * The „jóváhagyva, nincs kiküldve” code: the cell prints „jóváhagyva” WITHOUT the
 * „✓ kiküldve” mark — the two marks the cell already shows, read together. The multi
 * filter passes a row on ANY selected mark, so „approved AND not sent” cannot be built
 * from the two single marks; it is its own tag (tulaj, 2026-10-05: the send queue).
 */
export const MOCK_APPROVED_UNSENT_CODE = "approved_unsent";

/** The send queue: the lead's shown mock is approved and no outreach went out on any channel. */
export function isApprovedUnsent(r: { mockArtifact: { status: string } | null; outreachSentAt: string | null }): boolean {
  return r.mockArtifact?.status === "approved" && !r.outreachSentAt;
}

/** The approval queue: the lead's shown mock is still awaiting a decision (none approved yet). */
export function isAwaitingApproval(r: { mockArtifact: { status: string } | null }): boolean {
  return r.mockArtifact?.status === "generated";
}

/** A MOCK oszlop szűrőjének MINDEN opciója: a négy állapot + a „✓ kiküldve” jel + a küldési sor. */
export const MOCK_FILTER_OPTIONS: readonly string[] = [...MOCK_STATUSES, MOCK_SENT_CODE, MOCK_APPROVED_UNSENT_CODE];

/** A csatorna neve a „✓ kiküldve” jel elemleírásában. */
export function outreachChannelLabel(c: string, lang = "hu"): string {
  return c === "email" ? T(lang, "e-mail") : c === "sms" ? T(lang, "SMS") : c === "mms" ? T(lang, "MMS") : c;
}

/**
 * A „✓ kiküldve” jel elemleírása: az ELSŐ kiküldés ideje és a csatorna(k), valós adatból
 * (a csatornánkénti bélyegekből). Bélyeg nélkül csak az idő — nem talál ki csatornát.
 */
export function outreachSentTitle(sentAt: string, channels: readonly string[], lang = "hu"): string {
  const date = sentAt.slice(0, 16).replace("T", " ");
  return channels.length
    ? T(lang, "Első kiküldés {date} · csatorna: {list}", {
        date,
        list: channels.map((c) => outreachChannelLabel(c, lang)).join(", "),
      })
    : T(lang, "Első kiküldés {date}", { date });
}

/** A MOCK szűrő-opció felirata (állapot VAGY a kiküldve-jel). */
export function mockOptionLabel(code: string, lang = "hu"): string {
  if (code === MOCK_SENT_CODE) return mockSentLabel(lang);
  if (code === MOCK_APPROVED_UNSENT_CODE) return T(lang, "jóváhagyva, nincs kiküldve");
  return mockStatusLabel(code, lang);
}

/**
 * Which mock state wins when a lead has several. Earlier = stronger.
 *
 * ⛔ Mért hiba (tulaj, 2026-10-04, éles „The Boys apartman house”): négy változat készült
 * egy percen belül, a tulaj egyet jóváhagyott és KIKÜLDÖTT, hármat elutasított — a lista
 * mégis „elutasítva”-t írt, mert a LEGKÉSŐBB GENERÁLT mock állapotát mutatta, és az egy
 * elutasított volt. Élesen 13 mockos leadből 2-nél hazudott így (egy „elutasítva”, egy
 * „legenerálva” a meglévő jóváhagyott mellett). A kérdés, amit az operátor a cellától
 * kérdez, nem „mi készült utoljára”, hanem „van-e küldhető mockja”, ezért a jóváhagyott
 * nyer; döntésre váró még nyer az elutasított felett (van mit eldönteni).
 * `sent` (mock_artifact enum, ma 0 sor) a jóváhagyott mellett áll: kiküldésre került.
 */
export const MOCK_STATE_PRECEDENCE: readonly string[] = ["approved", "sent", "generated", "rejected"];

/**
 * The mock the MOCK column stands for: the strongest state per `MOCK_STATE_PRECEDENCE`,
 * newest within that state. `artifacts` must arrive NEWEST FIRST. An unknown state ranks
 * last (shown only when nothing else exists — truthfully, never renamed).
 */
export function pickShownMock<A extends { status: string }>(artifacts: readonly A[]): A | null {
  const rank = (s: string) => {
    const i = MOCK_STATE_PRECEDENCE.indexOf(s);
    return i === -1 ? MOCK_STATE_PRECEDENCE.length : i;
  };
  let best: A | null = null;
  for (const a of artifacts) if (best === null || rank(a.status) < rank(best.status)) best = a;
  return best;
}

/**
 * The ONE summary both mock surfaces print — the lead-list MOCK cell and the lead-page
 * "mock: …" pill: the shown mock (`pickShownMock`) plus how many mocks the lead has in each
 * state (for the "4 mockból: …" breakdown). ⛔ One function, not two copies: the page used
 * to show the NEWEST mock while the list showed the strongest, so the same lead read
 * „jóváhagyva” in the list and „elutasítva” on its own page (Boróka ház, 2026-10-04).
 * `artifacts` must arrive NEWEST FIRST.
 */
export function summariseMocks<A extends { status: string }>(
  artifacts: readonly A[],
): { shown: A; byStatus: Readonly<Record<string, number>> } | null {
  const shown = pickShownMock(artifacts);
  if (!shown) return null;
  const byStatus: Record<string, number> = {};
  for (const a of artifacts) byStatus[a.status] = (byStatus[a.status] ?? 0) + 1;
  return { shown, byStatus };
}

const NUMBER_FORMATS = new Map<string, Intl.NumberFormat | null>();

/**
 * A szám a felület NYELVÉN.
 *
 * ⛔ A Match-cella `0.85`-öt írt (`toFixed`), a szűrő-mondat pedig `legalább 0.8`-at — magyar
 * felületen mindkettő hibás alak (Elek FK-003). Mindkét hívási hely EZT olvassa, tehát a
 * cella és az őt leíró mondat nem tud szétcsúszni az elválasztón: egy szabály, egy példány.
 * Az elválasztó a LOCALE-ból jön, nem beégetett vesszőből — angol konzolon `0.85` marad.
 */
export function decimalText(
  value: number | string,
  lang = "hu",
  opts: Intl.NumberFormatOptions = {},
): string {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return String(value);
  // The formatter is cached per language + options (owner 2026-11-29 „rohadt lassú”): the lead
  // list called this for every row, and each call built a new Intl.NumberFormat. Same output.
  const key = `${lang}|${JSON.stringify(opts)}`;
  let f = NUMBER_FORMATS.get(key);
  if (f === undefined) {
    try {
      f = new Intl.NumberFormat(lang, opts);
    } catch {
      f = null;
    }
    NUMBER_FORMATS.set(key, f);
  }
  return f ? f.format(n) : String(n);
}

/**
 * A Places-fotók FELSŐ KORLÁTJA. A Google Places legfeljebb ennyi fotót ad vissza egy
 * helyre, tehát a 10 PLAFON, nem darabszám — mérve 2026-09-14: 595 leadből **365-nek**
 * pontosan 10 a `placesPhotos`-a, 168-nak 0, vagyis a készlet 90 %-a a két szélsőértéken ül.
 * A cella ezért kimondja, ha a korláton áll (jóváhagyott terv ⑤).
 */
export const PLACES_PHOTO_CAP = 10;

/**
 * A match-képlet ALAPÉRTÉKE. Nem mért egyezés: a pontszám a kiinduló súlyból jött, mérés
 * nélkül — 595 leadből **54** áll pontosan itt (`0.8500000000000001`, lebegőpontos
 * művelet eredménye, ezért tűréssel hasonlítunk). A cella jelöli (jóváhagyott terv ⑥).
 */
export const MATCH_BASE_VALUE = 0.85;
export function isMatchBaseValue(v: number | null | undefined): boolean {
  return v != null && Math.abs(v - MATCH_BASE_VALUE) < 1e-6;
}

/**
 * Extra marks that appear INSIDE a cell and need their own legend line. A mark whose
 * meaning lives only in a `title` tooltip is unreachable on a touch screen — that is
 * why they are listed in the open legend, not just hinted at.
 */
export function cellMarkMeanings(lang = "hu"): { mark: string; meaning: string }[] {
  return [
    {
      mark: "SV",
      meaning: T(
        lang,
        "Street View-felvétel is elérhető a címről (tartalék nyitókép, ha nincs jobb).",
      ),
    },
    {
      mark: mockSentLabel(lang),
      // ⛔ ANY channel, not "e-mail": the mark reads `prospect.sent_at`, the first touch on
      // e-mail, SMS or MMS alike (tulaj, 2026-10-04 — the legend used to say "e-mail").
      meaning: T(
        lang,
        "A megkeresés már elment a leadhez tartozó prospectnek — bármelyik csatornán (e-mail, SMS vagy MMS). Melyiken és mikor, azt a jel elemleírása mondja.",
      ),
    },
    {
      // Wrapped, like every other visible text: an unmarked literal would be the
      // one fragment of this surface that never passes through the language pack.
      mark: unknownRegionLabel(lang),
      meaning: T(
        lang,
        "A Terület oszlopban: a gyűjtési körhöz nincs felvett terület-rekord, ezért a területnek nincs neve. (A belső azonosító a cella elemleírásában.)",
      ),
    },
    // The list colour-codes two columns and prints "–" for an empty number. Both are
    // information the operator reads off the screen every day, and neither had a
    // definition anywhere (tudásbázis-őr, 2026-09-11).
    {
      mark: T(lang, "zöld / sárga / piros szám"),
      meaning: T(
        lang,
        "A Fotók és a Kontakt oszlop színe az erősséget jelzi: zöld = jó (3+ fotó, illetve e-mail), sárga = gyenge, piros = nincs.",
      ),
    },
    {
      mark: "–",
      meaning: T(lang, "Nincs adat: a gyűjtés nem hozott értéket ebbe az oszlopba (nulla anyagnál is ez áll)."),
    },
    // ADR-0386: the client badge under the name — what the operator never saw before (Elek O-2).
    {
      mark: T(lang, "próbázik · még {n} nap", { n: "N" }),
      meaning: T(
        lang,
        "A Név alatt: a lead ingyenes próbát futtat, ennyi nap van hátra. Legfeljebb 3 napnál sárga. A lapján a próba és az élő oldal részletei.",
      ),
    },
    {
      mark: T(lang, "előfizető"),
      meaning: T(lang, "A Név alatt: fizető ügyfél, élő oldallal."),
    },
    {
      mark: T(lang, "próba lejárt"),
      meaning: T(lang, "A Név alatt: a próba véget ért folytatás nélkül; az oldal szünetel, az adatok 90 nap után törlődnek."),
    },
    {
      mark: T(lang, "{n} foglalás", { n: "N" }),
      meaning: T(
        lang,
        "A Név alatt: ennyi foglalási kérés érkezett az élő oldalra. Ha sárgán „válaszra vár”, a tulaj ennyi kérésről még nem döntött — 24 óra után a Beállításokban megadott riasztási címre levél megy.",
      ),
    },
  ];
}

export type LeadFilterKind = "text" | "multi" | "min";

export interface LeadFilterDef {
  /** Query-string parameter AND form field name. */
  readonly param:
    | "name"
    | "region"
    | "country"
    | "city"
    | "qualification"
    | "contact"
    | "mock"
    | "minPhotos"
    | "minMaterial"
    | "minMatch";
  readonly column: LeadColumnKey;
  readonly kind: LeadFilterKind;
}

/**
 * Every filter the list offers. `column` is not documentation: the predicate below
 * reads THAT column's `cell()`, and the summary names THAT column's label. There is
 * no way to write a filter here that measures one column and advertises another.
 */
export const LEAD_FILTERS: readonly LeadFilterDef[] = [
  { param: "name", column: "name", kind: "text" },
  { param: "region", column: "region", kind: "multi" },
  { param: "country", column: "country", kind: "multi" },
  { param: "city", column: "city", kind: "multi" },
  { param: "qualification", column: "qualification", kind: "multi" },
  { param: "minPhotos", column: "photos", kind: "min" },
  { param: "minMaterial", column: "material", kind: "min" },
  // Match is a 0–1 score, and a lead with NO portal hit carries -1 as its cell value
  // (see LEAD_COLUMNS.match), so "legalább 0,8" excludes the "–" rows by arithmetic —
  // which is what the sentence promises: a row with no match does not reach 0,8.
  { param: "minMatch", column: "match", kind: "min" },
  { param: "contact", column: "contact", kind: "multi" },
  { param: "mock", column: "mock", kind: "multi" },
];

export function filterFor(param: LeadFilterDef["param"]): LeadFilterDef {
  const f = LEAD_FILTERS.find((x) => x.param === param);
  if (!f) throw new Error(`unknown lead filter: ${param}`);
  return f;
}

/** The raw value of a filter in a query (undefined / empty array = not active). */
export function filterValue(q: LeadQuery, f: LeadFilterDef): string | string[] | number | undefined {
  const v = (q as Record<string, unknown>)[f.param];
  if (f.kind === "multi") return Array.isArray(v) && v.length ? (v as string[]) : undefined;
  if (f.kind === "min") return typeof v === "number" && v > 0 ? v : undefined;
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

/** Does a row pass this filter? Reads the COLUMN CELL — never the row field. */
export function passes(f: LeadFilterDef, value: string | string[] | number, r: LeadListRow): boolean {
  const col = LEAD_COLUMNS[f.column];
  const cell = col.cell(r);
  if (f.kind === "min") return Number(cell) >= Number(value);
  if (f.kind === "multi") {
    const shown = col.tags ? col.tags(r) : [String(cell)];
    return shown.some((t) => (value as string[]).includes(t));
  }
  return String(cell).toLowerCase().includes(String(value).toLowerCase());
}

/** Apply every active filter of a query to a row set. */
export function applyLeadFilters(rows: LeadListRow[], q: LeadQuery): LeadListRow[] {
  let out = rows;
  for (const f of LEAD_FILTERS) {
    const v = filterValue(q, f);
    if (v === undefined) continue;
    out = out.filter((r) => passes(f, v, r));
  }
  return out;
}

/** Is any column filter active in this query? (View switching / default injection.) */
export function anyLeadFilter(q: LeadQuery): boolean {
  // ADR-0386: the client filter row counts too — "Próbázik" must not be narrowed by the
  // default (no-website + photos) filter, or a trying lead with a website would vanish.
  if (q.client) return true;
  return LEAD_FILTERS.some((f) => filterValue(q, f) !== undefined);
}

/**
 * Human summary of ONE active filter, in the shape `<Oszlop-felirat>: <feltétel>`.
 * The column name comes from the registry, so the sentence cannot advertise a
 * column the predicate does not read. `labelValue` renders the option codes the way
 * the cells do (e.g. `no_site` → „nincs honlap”).
 */
export function filterSummary(
  f: LeadFilterDef,
  value: string | string[] | number,
  labelValue: (column: LeadColumnKey, code: string) => string,
  lang = "hu",
): string {
  const col = columnLabel(f.column, lang);
  // A szám a felület nyelvén — UGYANABBÓL a formázóból, mint a cella (jóváhagyott terv ④).
  // A `min` szűrő értéke szerkezetileg szám (`filterValue` így adja vissza), a típus viszont
  // az uniót hordozza — a `Number()` a formázó saját ellenőrzésébe fut bele, nem takar el hibát.
  if (f.kind === "min") return T(lang, "{col}: legalább {n}", { col, n: decimalText(Number(value), lang) });
  if (f.kind === "multi") {
    const list = (value as string[]).map((v) => labelValue(f.column, v)).join(T(lang, " vagy "));
    return `${col}: ${list}`;
  }
  return T(lang, "{col}: tartalmazza „{q}”", { col, q: String(value) });
}

/**
 * The order the list ARRIVES in when the operator has not picked one. It is not "no
 * order": the rows come back newest-survey-first. Naming it here (instead of leaving
 * it implicit in a DB `order by`) is what lets the header of that column light up and
 * the sort line name it — until now all ten arrows stood neutral while the page
 * claimed "Sorrend: legutóbb felmért elöl" (Elek FK-003 Z1).
 */
export const DEFAULT_LEAD_SORT: { key: LeadColumnKey; dir: "asc" | "desc" } = {
  key: "surveyed",
  dir: "desc",
};

/** The sort ACTUALLY in force: the operator's pick, else the default above. */
export function effectiveLeadSort(q: LeadQuery): { key: LeadColumnKey; dir: "asc" | "desc"; explicit: boolean } {
  const picked = q.sort && q.sort in LEAD_COLUMNS ? (q.sort as LeadColumnKey) : null;
  if (!picked) return { ...DEFAULT_LEAD_SORT, explicit: false };
  return { key: picked, dir: q.dir === "asc" ? "asc" : "desc", explicit: true };
}

/** Sort key for a column — the same value the column DISPLAYS. */
export function sortCell(r: LeadListRow, key: string): number | string {
  const col = LEAD_COLUMNS[key as LeadColumnKey];
  if (!col) return 0;
  return (col.sortBy ?? col.cell)(r);
}

/**
 * Compare two sort keys. Text goes through Hungarian collation, NOT `<`/`>`.
 *
 * ⛔ MÉRVE 2026-09-12, a régió/ország/város rendezés bekötése közben: the old
 * code-point comparison put every accent-initial value AFTER "Z" — on the live
 * corpus `Ábrahámhegy`, `Óbudavár` and `Örvényes` sat past `Zánka`, and the
 * already-shipped NAME sort buried `Éva Vendégház`, `Óbester Panzió`, `Öreghegy
 * fogadó` and `Üdülő tábor` at the very bottom. `Vállus` also landed after
 * `Vonyarcvashegy`. An operator scanning alphabetically would conclude those leads
 * are not in the list.
 */
// ONE collator, built once (owner 2026-11-29 „rohadt lassú”): `localeCompare(…, "hu", opts)`
// builds a fresh collator on EVERY call — sorting the ~45 000-row list by name took 16 s on a copy
// of the production data. Intl.Collator#compare with the same locale and options is the same
// ordering by definition (ECMA-402: localeCompare = a new Collator(locales, options).compare).
const HU_SORT = new Intl.Collator("hu", { sensitivity: "base", numeric: true });

export function compareSortKeys(a: number | string, b: number | string): number {
  if (typeof a === "number" || typeof b === "number") {
    return Number(a) < Number(b) ? -1 : Number(a) > Number(b) ? 1 : 0;
  }
  return HU_SORT.compare(String(a), String(b));
}
