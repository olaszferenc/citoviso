// Composition engine — the RECIPE and content DATA types (ADR-0016).
//
// A Recipe is the structured, editable composition plan: which primitives, in what
// order, with which skin. The DATA is separate content that fills the primitives'
// slots. render(recipe, data) is deterministic → the SAME recipe with demo data
// (mock) vs. real data (live) yields a structurally identical page. That is the
// mock=live guarantee. The recipe is also what the tenant admin edits later.

export type SectionKind =
  | "hero"
  | "stats"
  | "features"
  | "gallery"
  | "rooms"
  | "reviews"
  | "faq"
  | "location"
  | "enquiry";

/** Render phase (ADR-0015 / §B.17). MOCK = cold-outreach preview: sample-capable modules
 *  (rooms/reviews) may show clearly-marked SAMPLE content to demo the module + create the wow.
 *  LIVE = public tenant page: a sample-capable module with NO real data is DROPPED — sample
 *  content never reaches a live page. */
export type RenderPhase = "mock" | "live";

/** Per-section EDITORIAL copy — the art-director/copywriter output of the AI planner
 *  (ADR-0016 `[AI-tervező]`). It carries brand-voice text (section eyebrow + heading, the
 *  hero's poetic lead line) so the engine renders bespoke-quality wording instead of generic
 *  hardcoded labels. Optional everywhere: absent → the primitive falls back to its generic
 *  heading (mock=live preserved; a tenant with no editorial still renders). This is MARKETING
 *  VOICE, not a hard fact — §B.17 (no fabricated numbers/amenities) still governs data slots. */
export interface SectionCopy {
  /** Small kicker above the heading (e.g. "Szállás" / "A lombkorona fölött"). */
  readonly eyebrow?: string;
  /** Section heading. A "\n" renders as a line break (two-line editorial headings). */
  readonly title?: string;
  /** A substring of `title` (or hero `lead`) rendered in the italic accent tone. */
  readonly accent?: string;
  /** Hero only: the poetic editorial headline that LEADS the hero as the H1 (the brand name
   *  moves to the eyebrow / nav). This is the single biggest "voice" lever for the wow. */
  readonly lead?: string;
}

export interface RecipeSection {
  readonly kind: SectionKind;
  /** Primitive variant id (see primitives.ts). Omitted → the kind's default variant.
   *  This is the section-render axis: same kind, different internal layout (cards vs
   *  table, plain hero vs photo-overlay, grid vs masonry). New variants are registry
   *  entries — no core change (ADR-0017 primitív-variáns passz). */
  readonly variant?: string;
  /** Editorial copy for this section (brand voice). Absent → generic fallback. */
  readonly copy?: SectionCopy;
  /** ADR-0025 ② page-level emphasis (art-director hierarchy). Exactly one non-spine section per
   *  page is "focal" — the property's strongest asset, a hero-moment that breaks the uniform band
   *  cadence; sample-demo / minor sections are "quiet". Absent → "normal". The deterministic
   *  renderer honors it (vertical space + scale only → no layout breakout), so mock=live holds.
   *  Never applies to hero/enquiry (the spine). Chosen by the planner; guaranteed by enforce(). */
  readonly emphasis?: "focal" | "normal" | "quiet";
}

export interface Recipe {
  /** Art-template id (see templates.ts, ADR-0027). When present, renderSite() renders the
   *  page through the COMPLETE, reference-fidelity page template (template-first path) and
   *  the archetype/primitive composition is bypassed. Optional and additive: recipes without
   *  it render through the composition path unchanged (old artifacts stay valid). */
  readonly template?: string;
  /** Skin id (see skins.ts). Chosen by the AI planner; switchable by the tenant. */
  readonly skin: string;
  /** Archetype id (see archetypes.ts) — the LAYOUT grammar that arranges the sections.
   *  Chosen by the AI planner; switchable by the tenant. New archetypes are added to the
   *  registry with no core change, so this stays a plain string keyed into ARCHETYPES. */
  readonly archetype: string;
  /** Ordered primitive sections — the AI planner picks and orders these. */
  readonly sections: readonly RecipeSection[];
}

/** §A.3 photo provenance classes. Live policy (photoPolicy.ts): owner/guest/portal
 *  (with the order-level §A declaration) may go live; places/streetview NEVER —
 *  they are demo-only and get replaced by the owner's own photos (A2). */
export type PhotoProvenance =
  | "owner"
  | "guest"
  | "portal"
  | "website"
  | "places"
  | "streetview"
  | "generated";

export interface Photo {
  readonly url: string;
  readonly alt: string;
  /** §A.3 rights class. Absent (legacy artifacts) = unknown → NOT live-safe. */
  readonly provenance?: PhotoProvenance;
  /** Watermarked photos never go live regardless of provenance (§A.1/b). */
  readonly watermarked?: boolean;
  /**
   * What the photo SHOWS, from the purchased vision verdict (heroPick.ts `subject`:
   * exterior · pool_garden · view · dining · interior · bathroom · …). Attached at the
   * same single point as `watermarked` (dropNeverShown), so every render path carries it.
   * Absent = no verdict (owner upload, older snapshot) — a template must then not guess.
   * Read by the walk-through template's photo walk (ADR-0304); never rendered as text.
   */
  readonly subject?: string;
  /**
   * The vision verdict's reason names a BEDROOM („Hálószoba …”, „Szoba két ággyal”) — the only
   * photos a room card may wear (Délibáb 330d3c5a, Kákonyi 6841869e, 2026-10-27: kitchens,
   * a corridor and a door on „N. szoba” cards). From the cached verdict, set beside `subject`
   * (dropNeverShown) on every judged photo; absent = no verdict, or a snapshot from before
   * the flag (then the cards fall back to inside photos — `rerender-mock --resample` sets it).
   */
  readonly bedroom?: boolean;
  /**
   * SLOT FITNESS, POSITIVE (generator/photoCurate.ts, 2026-11-27): set on EVERY curated photo from the render
   * gate's own predicates (media/photoKind.ts fitsOpening / fitsBand / fitsContact), so a slot the generator
   * fills is a slot the gate passes. `false` = not fit, a photo without a verdict included. A template asks
   * templateKit.fitsSlot, never the field. Absent = the photo never went through the curation (an owner
   * upload on a live site, a snapshot from before 11-27): then the legacy negative marks below decide.
   */
  readonly okOpening?: boolean;
  /** The BASE HERO (stock.stockBaseHero, ADR-0519): a library landscape opening a page with no own photo and no town picture. */
  readonly baseHero?: boolean;
  readonly okBand?: boolean;
  readonly okContact?: boolean;
  /** LEGACY (before 11-27, read only when okOpening is absent): a kitchen, bathroom, dining or toilet shot. */
  readonly backstage?: boolean;
  /** LEGACY (before 11-27, read only when okBand is absent): not fit for a full-bleed band. */
  readonly notBand?: boolean;
  /** Band fitness (photoKind.bandScore, 0–1): the bands take the highest scorers. Absent = no verdict. */
  readonly bandScore?: number;
  /** A vehicle, a person or an animal in it (photoCurate): never a feature card's picture. */
  readonly notCard?: boolean;
  /** A sofa / armchairs in it (object detector, photoCurate): the lone room card's picture when there is no bed. */
  readonly lounge?: boolean;
  /** Portrait-crop focus (0–100, background-position x %), the hero only (photoKind.photoFocusX). */
  readonly focusX?: number;
  /** Vertical crop focus (0–100, object-position y %), the hero only — a town hero's (media/heroCrop.ts). Absent = 35 %. */
  readonly focusY?: number;
  /** The local classifier's best label (photoCurate): feature rows match it to their text. */
  readonly kindLabel?: string;
  /**
   * 64-bit perceptual fingerprint (16 hex, src/generator/photoHash.ts), set at generation
   * for the hero and the outdoor photos only. Answers "is this the SAME picture under
   * another URL?" (portals republish each other's photos) via engine/samePicture.ts.
   * Absent = not measured — never read as "different" or "same".
   */
  readonly dhash?: string;
  /**
   * A watermarked STOCK illustration from public/assets/stock (engine/stock.ts) — mock only,
   * gallery and room cards only, never the hero, never live. Every live gate keys on this flag
   * OR the /assets/stock/ URL (isStockPhoto), never on the provenance alone.
   */
  readonly stock?: boolean;
}

/** A town photo from Wikimedia Commons with what its licence asks us to print (SiteData.townPhoto). */
export interface TownPhoto {
  /** Hot-linked Wikimedia thumbnail (upload./thumb.wikimedia.org — its own CDN), 1600–1920 px wide. */
  readonly url: string;
  /** The town it shows (the lead's own town, as stored). */
  readonly city: string;
  /** Commons file page — the attribution link. */
  readonly pageUrl: string;
  /** The author as Commons names it (plain text). */
  readonly author: string;
  /** Licence short name, e.g. „CC BY-SA 4.0” or „Public domain”. */
  readonly license: string;
  readonly licenseUrl?: string;
  /**
   * The picker's stamp (media/townPick.ts, ADR-0479): which version and threshold judged it, from
   * which tier („town” = the town itself, „land” = the landscape around, „region”). The send gate
   * (mockPhotoGate) lets a no-/few-photo mock go only with the CURRENT stamp. Absent = the old
   * single Wikipedia lookup (generator/townPhoto.ts, before 2026-11-25) — never sent.
   */
  readonly pick?: {
    readonly version: number;
    readonly threshold: string;
    readonly tier: "town" | "land" | "region";
    readonly score?: number;
    readonly km?: number;
  };
  /** The hero crop's focus point the picker's judge saw (object-position x / y, 0–100; media/heroCrop.ts, pick v7). */
  readonly focusX?: number;
  readonly focusY?: number;
}

/** One amenity ON a unit: the owner's stored label plus the catalogue's icon markup. */
export interface RoomAmenity {
  /** The stored Hungarian label — also the i18n source key (amenityCatalog.ts). */
  readonly label: string;
  /** Inline `<svg>` from the 70-item catalogue. Absent → the label stands alone. */
  readonly icon?: string;
}

/** A room/unit type (real data; usually absent for a cold lead → sample-marked in the mock). */
export interface Room {
  readonly name: string;
  readonly capacity?: string;
  /**
   * ⛔ A SINGLE concatenated line — the pre-contract shape, kept for SAMPLE rooms and
   * for the legacy archetype renderers that have no details popover. Real units no
   * longer set it: their description and amenities now arrive STRUCTURED (below),
   * because one line made the guest read "az hogy … · Ingyenes Wi‑Fi · Síkképernyős
   * TV" as a single indistinguishable sentence. Use roomNoteLine() to read it.
   * Contract: assets/design-refs/tenant-site/rooms-card/README.md §1.
   */
  readonly note?: string;
  readonly photo?: Photo;
  /** Price line (e.g. "42 500 Ft / éj"). REAL data only — sample rooms never carry one
   *  (§B.17: a number is the most trust-sensitive fact; the price slot stays empty). */
  readonly price?: string;

  // ── the details popover reads these; the CARD never renders them (contract §1) ──
  /** The unit's own description, on its own — never glued to the amenities. */
  readonly description?: string;
  /** The unit's own amenities with catalogue icons. */
  readonly amenities?: readonly RoomAmenity[];
  /**
   * EVERY photo assigned to this unit, cover first (`photo` is photos[0]). Drives the
   * popover gallery and the card badge's "N kép"; absent or 1-long → no gallery
   * controls at all (contract §2: a single photo is the BASE case, not the edge).
   */
  readonly photos?: readonly Photo[];
  /**
   * The unit's own subpage slug — set ONLY when `/apartman/<slug>.html` really exists
   * (thin-content gate, ADR-0044 §13). The card is a real <a> to it and the popover
   * must not cost us that: the subpage is the SEO entry point (ADR-0041).
   */
  readonly slug?: string;
  /** A SAMPLE unit of the mock (ADR-0061): the popover heads it MINTA and the details are
   *  illustrative placeholders, never a claim about the property (§B.17). */
  readonly sample?: boolean;
  /** ADR-0114 — this unit IS the whole place; the popover says so instead of "Apartman". */
  readonly wholeProperty?: boolean;
  /** ADR-0257 — the place is let ONLY as one and this (whole) unit is the single offer:
   *  it leads the rooms section as the main band (`data-cit-whole-mode="main"`). */
  readonly wholeOnly?: boolean;
  /** ADR-0257 — a room shown for PRESENTATION only (the place is let only as one): no
   *  price, no "Foglalás" — its button is "Részletek", and the popover books the house. */
  readonly presentation?: boolean;
  /** MOCK only (owner 12-03, „fürdőszoba foglalható? NEM MÁR!”): a SPACE of a lodging no source says lets separate
   *  units — bedroom, living room, kitchen, bathroom, terrace. Always `presentation` + `sample`: shown, never booked; the
   *  whole place („Az egész szállás”, csak egyben kiadó) is the one bookable unit (templateKit.spaceRooms). */
  readonly space?: boolean;
  /** MOCK only: a sample card whose EXISTENCE the source states (a unit name from the prose, a stated unit count or kind,
   *  the owner's own count) — it may be booked as a unit. A sample card without it is never offered for booking
   *  (the render gate's sample-unit-booking check). */
  readonly stated?: boolean;
  /** MOCK only: the space this presentation card shows (templateKit.spaceRooms) — its details window fills by it. */
  readonly spaceKind?: "bedroom" | "living" | "kitchen" | "bathroom" | "terrace";
  /** MOCK only (teli-demó, owner 12-03): the amenities are a SAMPLE list (no source gave the unit's own) — the details
   *  window heads them „Minta-felszereltség”, never „Amit ez az egység kínál”. */
  readonly sampleKit?: boolean;
  /** MOCK only (teli-demó): the description is the MINTA sentence, not the source's — marked as a sample block. */
  readonly sampleDesc?: boolean;
  /** MOCK only (teli-demó): the details window was filled (templateKit.fullUnitRooms) — the tenant admin's empty-state
   *  sentence („még nincs leírás és felszereltség megadva”) never shows, even where an untranslated line stayed out. */
  readonly filled?: boolean;
  /**
   * The `site_unit` id this card stands for — so the card's "Foglalás" can carry WHICH
   * room down to the booking widget. Measured 2026-09-22: it could not, and the guest
   * who clicked Foglalás on the second room landed on a form preset to the FIRST one —
   * wrong calendar, wrong quote, and `unit: currentUnit()` would submit the wrong unit.
   */
  readonly unitId?: string;
  /**
   * The price line is a FLOOR ("24 000 Ft-tól"), because this unit has several season
   * prices. The popover may then say the exact price depends on the dates — but only
   * where the page can actually quote one (§B.17: no promise the page cannot keep).
   */
  readonly priceFrom?: boolean;
}

/**
 * The one-line room note for renderers that have NO details popover (the legacy
 * archetype primitives). Real units carry `description` + `amenities` separately, so
 * without this helper those renderers would silently lose both — the exact
 * "one shared field widened, three of four consumers quietly worse" failure.
 */
export function roomNoteLine(r: Room): string {
  if (r.note) return r.note;
  return [r.description, (r.amenities ?? []).map((a) => a.label).join(" · ")]
    .filter(Boolean)
    .join(" · ");
}

/** A guest review (real data; usually absent for a cold lead → sample-marked in the mock). */
export interface Review {
  readonly quote: string;
  readonly author: string;
  readonly meta?: string;
}

/** A FAQ entry (real data; usually absent for a cold lead → sample-marked in the mock). Policy
 *  facts (check-in, pets, parking) are trust-sensitive → sample content is generic, never a
 *  fabricated claim about THIS property; the owner fills real answers before live. */
export interface Faq {
  readonly q: string;
  readonly a: string;
}

/** A headline stat (value + label). Data-only: renders only with REAL data — never fabricated,
 *  even as a marked sample (numbers are the most trust-sensitive fact). */
export interface Stat {
  readonly value: string;
  readonly label: string;
  /** Optional decorative SVG marker before the value: "star" (rating) or an amenity icon name.
   *  Decorative only — never a fabricated fact; the value/label carry the real data. */
  readonly icon?: string;
}

/** Content that fills the recipe's slots. Demo data → mock; real data → live. The optional
 *  rooms/reviews carry REAL data when we have it; absent → the module shows marked sample
 *  content in the MOCK, and is dropped on LIVE (see RenderPhase). */
/** One program of the weekly recommender, as the page shows it. */
export interface SiteProgram {
  readonly title: string;
  readonly start: string;
  readonly end: string | null;
  readonly settlement: string;
  /** null = "Helyben" (the tenant's own settlement) — unless `away`. */
  readonly distanceKm: number | null;
  /** Empty for an own program without a link. */
  readonly sourceUrl: string;
  readonly sourceHost: string;
  /** ADR-0238: the owner typed it in — the row says "A szállás ajánlja" instead of a source. */
  readonly own?: boolean;
  /** An own program at a place outside the known circle: no distance is shown. */
  readonly away?: boolean;
}

export interface SiteData {
  /** ADR-0036: target language (BCP-47 primary subtag, e.g. "pl"), derived from the lead's
   *  region country at generation time and persisted — the live re-render renders the same
   *  language (mock=live). Absent → Hungarian. */
  readonly lang?: string;
  /** ORSZÁG-RÉTEG 3/9: the lead country's currency (ISO 4217) on a FOREIGN mock — the sample
   *  booking widget prices its „minta-ár” in it. Absent → Hungarian (HUF), as before. */
  readonly currency?: string;
  /** ORSZÁG-RÉTEG 3/10: the lead's country (ISO 3166-1 alpha-2) on a FOREIGN mock — the sample
   *  widget names the calendar-sync portals of THAT country. Absent → Hungarian, as before. */
  readonly country?: string;
  readonly name: string;
  readonly tagline: string;
  readonly intro: string;
  readonly highlights: readonly string[];
  readonly photos: readonly Photo[];
  /**
   * The Kapunyitás (gate-opening) leaves' photo — its OWN field so the tenant admin can later
   * configure it (owner, 2026-11-04, ADR-0423). Generation sets it to the gallery's SECOND photo;
   * it is never the hero (gateOpening.gatePhotoOf). Absent on other templates / older mocks.
   */
  readonly gatePhoto?: Photo;
  /**
   * ADR-0472 depth hero ("térhatású borítókép"): the cover photo moves in depth (engine/depthHero.ts).
   * `source` = the photo URL the map was computed for — the renderer animates ONLY when it equals
   * the hero it is about to show (a stale map never moves a different cover). `img` = the same
   * photo on a same-origin / CORS-enabled URL (WebGL cannot read portal photos), `depth` = the
   * grayscale depth PNG. Absent → no animation, the page is byte-identical to before. Set by the
   * generator (experiment arm) or the live re-render (tenant switch on); never by a template.
   */
  readonly heroDepth?: {
    readonly source: string;
    readonly img: string;
    readonly depth: string;
  };
  readonly contact: {
    readonly email?: string;
    readonly phone?: string;
    readonly address?: string;
    /** The stored address as it was, for the JSON-LD streetAddress — set by render.ts only,
     *  when the guest-facing `address` gained the town in front (addressWithCity). */
    readonly streetAddress?: string;
  };
  readonly rooms?: readonly Room[];
  /**
   * design-refs/tenant-site/whole-unit-band (owner: „C”, 2026-09-28): the whole place,
   * taken OUT of `rooms` by the renderer when there are rooms beside it. The templates
   * draw only the rooms; the shared band (`wholeBandBlock`) carries the whole place.
   * Set by `splitWholeBand` in render.ts only — never by a data source.
   */
  readonly wholeBand?: Room;
  /**
   * How many rooms the property really has, when a verified listing states the COUNT
   * but not the names (measured 2026-08-24: 4 leads of 36). The mock then renders
   * that many numbered sample cards, so the shape of the property is true even
   * without names — the owner's point: a lead who has three rooms must not be shown
   * an invented "Apartman". Never rendered as a claim in text.
   */
  readonly sampleRoomCount?: number;
  /**
   * Unit names the owner's own prose gives („Family apartman”, „Gold apartman”) when the
   * listing has no structured room list (ADR-0338). The mock's sample cards then wear
   * these names, as many as there are — never numbered cards with an invented count.
   * Mock-only hint: the live page renders only `rooms`.
   */
  readonly sampleRoomNames?: readonly string[];
  /**
   * The source lets SEVERAL units but states neither their number nor their names
   * (Barackvirág Panzió 2026-10-26: „Apartmanok és kétágyas szobák igényelhetők”): the one
   * sample card then says what kind of units there are, never „Az egész szállás” (a claim
   * that the place is let as a whole) and never an invented count. "whole" = the source
   * SAYS the place is let as a whole („csak egyben adjuk ki”, „egyben is kiadó”, „a teljes
   * ház kibérelhető”) — the only case the card may read „Az egész szállás”. No hint at all
   * → a neutral „Szálláslehetőség” card (TARTVA ×30, 2026-10-26: the whole-place name was
   * the default, a letting-mode claim with no source). Mock-only hint.
   */
  readonly sampleUnitKind?: "rooms" | "apartments" | "both" | "units" | "whole";
  /** The units section's noun (sampleFromSource.sampleUnitNounOf): pitches, mobile homes, cabins, hostel, apartments … */
  readonly sampleUnitNoun?: import("./sampleFromSource.js").SampleUnitNoun;
  /**
   * 0171 (brief 2026-12-01): what the LEAD ITSELF told us in its reply — its unit count („5 apartmannal
   * működő panzió”) and, per card, the photo it sent for that unit (index = unit − 1, null = none: a
   * sample picture). Beats every source-read count: the mock shows exactly `count` numbered cards of
   * `kind`, never collapsed to one. Mock-only hint (generator/ownerPlan.ts).
   */
  readonly ownerUnits?: {
    readonly count: number;
    readonly kind: "apartment" | "room";
    readonly photos?: readonly (Photo | null)[];
  };
  /**
   * The mock's services SAMPLE, filled from the source (ADR-0338): the listing's own
   * offers, strongest first. Mock-only hint — the live page renders `amenities`.
   */
  readonly sampleAmenities?: readonly string[];
  /** Generic sample service types the source CONTRADICTS (keys of SAMPLE_AMENITY_TYPES,
   *  e.g. "pets" for „Háziállat nem engedélyezett”) — never shown on the mock. */
  readonly sampleAmenityDeny?: readonly string[];
  readonly reviews?: readonly Review[];
  readonly stats?: readonly Stat[];
  readonly faqs?: readonly Faq[];
  /** Structured facts for SEO/Schema.org (never rendered as visible text here; used by the
   *  JSON-LD + meta head). Optional: emitted only when real. */
  readonly geo?: { readonly lat: number; readonly lon: number };
  readonly rating?: {
    readonly value: number;
    readonly count?: number;
    /** Top of the SOURCE's scale (a ten-point portal → 10). Absent = Google's 1–5, which is
     *  every rating stored today. Templates read it via engine/rating.ts, never hard-code it. */
    readonly scale?: number;
    /** ADR-0046 — Google's own reviews page for THIS place (built from the place id).
     *  Makes the badge clickable so a visitor can verify the number at the source;
     *  it doubles as the attribution the Places policy requires. */
    readonly url?: string;
  };
  /** ADR-0046 — the Google rating as a VISIBLE badge linking to Google's own reviews.
   *  Distinct from `rating` above (which feeds JSON-LD + the hero stars): this is set
   *  only when the owner's `showGoogleRating` toggle is on AND the data layer cleared
   *  both gates (match confidence + freshness). Review TEXTS are never copied — Places
   *  content may not be stored, and per-view fetching costs more than the module sells for. */
  readonly googleRating?: {
    readonly value: number;
    readonly count: number;
    readonly url: string;
  };
  /** The lead's Booking.com score (owner 12-12, design-refs/console/booking-ertekeles, variant C): shown in the
   *  „Vendégek véleménye” card next to the Google number — the source with MORE reviews is the big number, the
   *  other a small linked pill. Set only when the stored reading proved it is THIS property (the lead's own
   *  stored Booking URL, name + town match — scraper/bookingRating.ts). Ten-point scale, never turned into stars. */
  readonly bookingRating?: {
    readonly value: number;
    readonly count: number;
    readonly url: string;
  };
  /** The lead's Airbnb score (owner 12-14, design-refs/console/booking-ertekeles, variant B for the third source): the
   *  same card, five-point scale with honest stars. Set only for a reading of the lead's own stored Airbnb listing that
   *  passed the identity (scraper/portalPageRead.ts airbnbRatingForSite). The url opens the listing's reviews. */
  readonly airbnbRating?: {
    readonly value: number;
    readonly count: number;
    readonly url: string;
  };
  /** Owner 12-14 (design-refs/console/vendeg-idezetek): the guests' REAL words for the swipeable quote row in the
   *  „Vendégek véleménye” card — set ONLY on a subscriber's page (tenant/editor.ts, from src/reviews/guestQuotes.ts:
   *  stored Google reviews under the 30-day rule, Booking / Airbnb reviews when the reader stored them). The outreach
   *  plan never carries it: the mock renders marked SAMPLE quotes instead (engine/guestQuotes.ts). */
  readonly guestQuotes?: readonly import("./guestQuotes.js").GuestQuote[];
  /** Owner 12-16 (ADR-0614 amended): the Booking / Airbnb guests' REAL words the OUTREACH PLAN may quote — the reviews
   *  the portal page reader stored off the lead's proven listing (scraper/portalPageRead.ts portalGuestQuotes). Only
   *  booking / airbnb sources; Google stays a marked sample on the plan. A subscriber's page uses `guestQuotes`. */
  readonly portalQuotes?: readonly import("./guestQuotes.js").GuestQuote[];
  /** ADR-0046 — present when the owner collects guest reviews; renders the form. The
   *  units let a guest say which apartment they stayed in. */
  readonly reviewForm?: {
    readonly units?: readonly { readonly id: string; readonly name: string }[];
  };
  /** ADR-0041 locality facets off the lead (ADR-0038/0040): NAP fields for the JSON-LD
   *  PostalAddress + the localized <title> pattern. Only real values — never fabricated. */
  readonly place?: { readonly city?: string; readonly country?: string };
  /** The lead id — the seed of the mock's deterministic stock-illustration pick (engine/stock.ts).
   *  Absent (older artifacts) → name + town. */
  readonly stockSeed?: string;
  /**
   * Library landscapes (StockEntry.file) the day's cap already took in this lead's country (12-03, coordinator: „azonos kép
   * egy országban egy napon legfeljebb N leadnél nyithat”) — set by the renderer's caller just for the render
   * (mockRefresh.baseHeroDailyAvoid), never stored. The base hero takes another picture first.
   */
  readonly baseHeroAvoid?: readonly string[];
  /**
   * Library landscapes (StockEntry.file) that may NOT open this page at all (owner 12-06, Vitamin K73, Boldogkőváralja: „ez már
   * 10000000000000000000000 jön a kép … a régióra ezt a települést adja be állandóan”): the ones the owner refused as an opening
   * picture on any lead, and the ones at the live-plan ceiling (generator/baseHeroCap.libraryHeroBan — 3 live plans, never two
   * in one settlement). Set by the renderer's caller just for the render, never stored. Nothing banned takes its place from a
   * weaker or farther pool: with no other picture in reach the plan waits for one.
   */
  readonly baseHeroBan?: readonly string[];
  /**
   * The owner's refused library pictures among baseHeroBan (12-06, quality coordinator: the supply count names its reason —
   * „ban” = the owner's refusal, „cap” = the live-plan ceiling). Render-only like baseHeroBan, never stored.
   */
  readonly baseHeroRefused?: readonly string[];
  /**
   * A lead with NO own photo: a free-licence photo of its TOWN (Wikimedia Commons; owner
   * 2026-11-09, ADR-0436, plan assets/design-refs/tenant-site/varos-hero/) — the MOCK's hero
   * (render.ts withTownHero), credited in the footer. Resolved once at generation
   * (generator/townPhoto.ts) and persisted, so a rerender keeps it. Never a photo of the lodging,
   * never in `photos`, never on the live site.
   */
  /** The render gate found the hero title's accent line too faint on this photo: dark on a light ground, white on a dark one. */
  readonly heroAccentTone?: "dark" | "light";
  /**
   * The render gate found a hero title line faint on this photo even in white / the dark ink (QA-3 12-06 — the sky under the
   * title): the template lays a darker veil under the title (mockRenderGate.heroLineFix → chainSupply / sentPlanRefresh).
   */
  readonly heroVeil?: boolean;
  readonly townPhoto?: TownPhoto;
  /**
   * No own photo passes the opening bar (photoKind.ownHeroBarWhy — owner 11-30, Galagonya: „van saját kép de fos a
   * begyűjtött alternatív hero-hoz képest”) and the town has no picture for it: the MOCK opens on the base hero
   * (render.withBaseHero, moving, „MINTA”), the own photos follow in the gallery and the rooms. Mock phase only.
   */
  readonly ownHeroBelowBar?: boolean;
  /**
   * LOCAL gallery pictures of the town (beach, main square, sight, landscape — media/townPick.ts,
   * ADR-0479): free licence, credited like the town photo, shown in the MOCK's gallery after the own
   * photos and before the sample rooms. Persisted with the mock; never in `photos`, never a hero.
   */
  readonly townGallery?: readonly TownPhoto[];
  /** The sample-room style of the place (coast / mountains / city / village) — picks the MINTA rooms. */
  readonly townStyle?: "mediterranean" | "alpine" | "rural" | "urban";
  /**
   * RENDER-TIME ONLY, mock phase (render.ts withStockFill) — never stored, never live.
   * `gallery`: watermarked illustrations the gallery shows AFTER the own photos (templates read
   * them through galleryPhotos()); `backdrop`: the faded regional landscape behind the
   * typographic hero of a lead with no own photo; `cards`: room cards may wear illustrations.
   */
  readonly stock?: {
    readonly gallery: readonly Photo[];
    readonly backdrop?: Photo;
    readonly cards: boolean;
  };
  /** ADR-0041 Schema.org business @type derived from the lead's INDUSTRY (the industry is a
   *  parameter, not baked-in code). Absent (legacy artifacts) → LodgingBusiness fallback. */
  readonly businessType?: string;
  /** ADR-0041 canonical public URL. Set ONLY by the LIVE re-render (tenant/editor.ts), where
   *  the slug/custom domain is known — a mock never asserts a URL. */
  readonly canonicalUrl?: string;
  /** Photo-derived accent (§B.6): a HEX color sampled from THIS property's photos by the AI
   *  brief. Harmonized into the skin's safe rails at render time (engine/palette.ts) — never
   *  overrides the skin's light/dark character, only the accent hue. Optional (needs a brief). */
  readonly palette?: { readonly accent: string };
  /**
   * ADR-0044: the PAID booking module is active, so the shared slot renders a real
   * booking form instead of the "write to us" CTA — "ha van foglalás, akkor nincs
   * érdeklődés". Set ONLY by the live/preview re-render, the only place entitlements
   * are known; a mock never asserts it.
   * Availability is deliberately NOT baked in: the snapshot is static, so a frozen
   * calendar would go stale and offer a night that is already gone. The page fetches
   * the free days at view time.
   */
  /**
   * ADR-0044 — TENANT-SET module content. Every one of these is typed by the owner
   * in the admin (MODULE_CONFIG_REGISTRY) and must REACH THE PAGE; the promise is
   * not "there is a settings form", it is "what you type shows up".
   * Enforced end-to-end by scripts/module-render-check.mts across all templates.
   * Absent → the module renders nothing (never a fabricated placeholder, §B.17).
   */
  readonly amenities?: readonly string[];
  /**
   * Translation bridge for amenity icons (2026-08-27): rendered-label → catalogue
   * item id. On a translated page the labels are foreign strings, so the exact
   * catalogue match in amenityIconSvg would miss; applyTranslationMap fills this
   * at the one point where source and translation are both in hand. Absent on
   * Hungarian pages — there the exact match resolves directly.
   */
  readonly amenityIconMap?: Readonly<Record<string, string>>;
  readonly usp?: readonly string[];
  /**
   * "Heti programajánló" (the `poi` module): the programs on the page, in the tenant's
   * order then auto-filled (approved contract: design-refs/public-site/programajanlo/).
   * Titles and settlement names are FACTS from the source and are not translated.
   */
  readonly poi?: readonly SiteProgram[];
  /** The tenant's own settlement — the "… 30 km-es körzetéből" line of the block. */
  readonly poiArea?: string;
  /**
   * The poi rows are a LEAD PLAN's render-time snapshot of the gathered events around it (src/events/leadPrograms.ts):
   * every row carries its last day for the runtime, and the marked sample rides along hidden — the runtime shows it
   * when every real row has expired by the day the lead opens the plan. Never set on a tenant page.
   */
  readonly poiSnapshot?: boolean;
  readonly hours?: {
    readonly checkInFrom?: string;
    readonly checkInTo?: string;
    readonly checkOutUntil?: string;
    readonly note?: string;
    /** 0186: the opening season ('MM-DD' – 'MM-DD'), as the lead itself stated it (generator/ownerPlan.ts). */
    readonly openFrom?: string;
    readonly openUntil?: string;
  };
  /**
   * Prices are per BOOKABLE UNIT, because that is what an owner actually prices —
   * "Kertre néző apartman, 28 000 Ft/éj főszezonban", not an abstract season. The
   * units here are the same site_unit rows the rooms and booking modules use, so the
   * three modules cannot disagree about what exists.
   */
  readonly pricing?: {
    readonly currency?: string;
    /** per_night | per_person_night | per_stay — how the amounts are meant. */
    readonly unit?: string;
    readonly note?: string;
    readonly units?: readonly {
      readonly name: string;
      /** Applies when no season matches; absent → only seasons are shown. */
      readonly base?: number;
      /** 0072: the base is a DATED one, in force until this day ('YYYY-MM-DD', inclusive). */
      readonly baseUntil?: string;
      /** ADR-0208 ⑥.2: the owner said "nem adok meg árat" — where no row prices a night
       *  the table reads "Egyedi ajánlat alapján" instead of dropping the unit. Only on
       *  a DECISION: a forgotten price stays off the table, because saying the owner
       *  quotes individually would then be untrue (§B.17). */
      readonly onRequest?: boolean;
      readonly seasons?: readonly {
        readonly label: string;
        /** Recurring 'MM-DD'. */
        readonly from: string;
        readonly to: string;
        readonly amount: number;
        /** Elek F-2: the season's own minimum stay (null/absent = the site-wide one). */
        readonly minNights?: number | null;
        /** 0074: ONE YEAR's occurrence ("2027", "2026/27" over the year end) with its
         *  full dates ('YYYY-MM-DD'). Present only when the season has a year price —
         *  then the table lists each year within the booking horizon, because a
         *  year-less row would promise this year's price for next year too. */
        readonly year?: string;
        readonly start?: string;
        readonly end?: string;
      }[];
    }[];
  };
  /**
   * ADR-0378 — meal plans (approved plan tenant-admin/ellatas). `plans` are the ones a
   * guest can choose, ascending, the base first (it is IN the price). Names are not here:
   * the renderer translates the plan id (moduleSections `mealName`). Present only
   * while the pricing module renders and the owner saved a setting.
   */
  readonly meals?: {
    readonly base: "none" | "bb" | "hb" | "fb";
    readonly plans: readonly {
      readonly id: "none" | "bb" | "hb" | "fb";
      /** Surcharge per night; absent on the base. */
      readonly price?: number;
      readonly per: "person" | "room";
      /** Child surcharge per person per night (0 = free); absent = adult price. */
      readonly child?: number;
      readonly desc?: string;
    }[];
    /** Children are under this age; absent = no child prices. */
    readonly childAge?: number;
    /** Units (site_unit ids) the owner took meals off. */
    readonly off: readonly string[];
    /** "Mi van még benne az árban?" — the booking module's `priceIncludes`. */
    readonly includes?: string;
    readonly currency: string;
  };
  readonly location?: {
    readonly showMap?: boolean;
    readonly approachNote?: string;
    readonly parkingNote?: string;
  };
  readonly newsletter?: { readonly title?: string; readonly subtitle?: string };
  readonly booking?: {
    readonly units: readonly {
      readonly id: string;
      readonly name: string;
      readonly capacity?: number;
      /**
       * No price row on this unit — the widget marks it in the picker and the stay
       * resolves to an ARAJÁNLAT (quote request) instead of a priced booking
       * (kontraktus: design-refs/tenant-site/quote-request ⑤). Absent = priced.
       * The flag is server-side because the availability endpoint answers for ONE
       * unit at a time, so the browser could not know about the others.
       */
      readonly unpriced?: boolean;
      /** ADR-0257 — the place is let ONLY as one and this is it: the widget names it
       *  ("Amit foglal") instead of a hidden field — the guest sees WHAT he books. */
      readonly wholeOnly?: boolean;
      /** Elek V-2 — this unit IS the whole place (ADR-0114). The price sentence says
       *  "a TELJES SZÁLLÁSRA" only for it; a room's price is the room's (approved plan
       *  design-refs/tenant-admin/m1-elek-javitasok ③). */
      readonly whole?: boolean;
    }[];
    readonly minNights: number;
    readonly maxNights: number;
    readonly horizonMonths: number;
    readonly leadTimeDays: number;
    /** What the owner promises about answering; shown under the form. */
    readonly responseNote?: string;
    /**
     * Tourist tax the guest pays ON SITE, Ft/person/night — the OWNER's number.
     *
     * ⛔ HÁROM ÁLLAPOT, és mind a három mást jelent (KB-őr FLAG, 2026-09-14):
     *   · a mező HIÁNYZIK  → nem tudjuk. A lap kimondja, hogy a helyszínen IFA
     *     fizetendő, de összeget NEM ír (§B.17: kitalált szám sehol).
     *   · `0`              → a tulaj KIMONDTA, hogy nincs idegenforgalmi adó. A lap
     *     ilyenkor nem is említi — különben az IFA-mentes szállásról állítanánk
     *     valótlant, kikapcsolhatatlanul.
     *   · `> 0`            → az összeg, tételesen kiszámolva.
     */
    readonly touristTaxPerPersonNight?: number;
    /** ADR-0450 (country row `tourist_tax_model`): set to "none" when the lodging's country has
     *  no tourist-tax rule we may state — the widget then says nothing the owner did not type
     *  (no "payable on site", no Hungarian under-18 exemption). Absent = the Hungarian rule,
     *  so every existing (Hungarian) page renders exactly as before. */
    readonly touristTaxRule?: "none";
    /** ADR-0450 (ADR-0290): the lodging's IANA zone — the widget's "today" (earliest arrival,
     *  calendar) is the accommodation's day, not UTC's. */
    readonly timeZone?: string;
    /** What the nightly price already covers ("takarítás, ágynemű") — owner's words. */
    readonly priceIncludes?: string;
  };
}

/** §B.17 sample-capable modules (rooms/reviews/faq) with NO real data → they may only show
 *  mock-only MARKED SAMPLE content and are dropped on the live render. Shared by the renderer
 *  (phase gate) and the planner (① restraint cap + ② emphasis guarantee) so the rule is one
 *  source of truth. */
export function isSampleOnly(kind: SectionKind, data: SiteData): boolean {
  if (kind === "rooms") return !(data.rooms && data.rooms.length);
  if (kind === "reviews") return !(data.reviews && data.reviews.length);
  if (kind === "faq") return !(data.faqs && data.faqs.length);
  return false;
}
