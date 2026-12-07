// Shared kit for art templates (ADR-0027). Every template module imports its interface and
// the cross-cutting helpers from here (never from another template), so templates stay
// independent files and the registry (templates.ts) stays a plain import list.

import { quietFallbacks, selectPlural, tSync } from "../i18n/packs.js";
import { iconSvg, matchIcon, starIcon } from "./icons.js";
import { SAMPLE_ROOMS } from "./primitives.js";
import type { Photo, Recipe, RenderPhase, Room, SectionCopy, SiteData } from "./recipe.js";
import { amenityIconSvg } from "./amenityIcon.js";
import { honestStars } from "./rating.js";
import { isStockPhoto, stockCardPhoto, stockKindPhotos, stockRoomPhotos, type CardKind } from "./stock.js";
import { isSamePicture, sizelessPhotoKey } from "./samePicture.js";
// Copy hooks for the preview editor (ADR-0323) — every template marks the copy it shows.
import { copyHook } from "./copyFields.js";
export { copyHook, highlightHook, hookPick } from "./copyFields.js";

/** ADR-0036 UI-string translation: the KEY is the Hungarian source string itself. Templates
 *  wrap every static customer-facing literal: `T(d, "Galéria")`. Optional {var} interpolation
 *  AFTER translation (word order stays the translator's). The extractor (scripts/
 *  extract-i18n.mts) collects these calls into the pack catalog — always double-quote the
 *  literal. Hungarian renders the source unchanged. */
export function T(
  d: Pick<SiteData, "lang">,
  hu: string,
  vars?: Record<string, string | number>,
): string {
  // 3/10: a plural value picks its form by {n} (packs.ts selectPlural).
  let s = selectPlural(d.lang, tSync(d.lang, hu), vars?.n);
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

export interface ArtTemplate {
  readonly id: string;
  readonly label: string;
  /** Curated skins this template renders well with — the deterministic diversity rail.
   *  The generator spreads leads across this list (UUID-hash), killing the monoculture. */
  readonly skins: readonly string[];
  /** Retired by the owner: no longer offered for NEW mocks (picker + generate route), but
   *  still renders — existing mocks/sites built on it must keep working. */
  readonly retired?: true;
  render(recipe: Recipe, data: SiteData, phase: RenderPhase): string;
}

export function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Render text with the copy's accent substring in the italic accent tone ("\n" = break). */
export function accented(text: string, accent?: string): string {
  const brk = (s: string) => esc(s).replace(/\n/g, "<br>");
  if (accent && text.includes(accent)) {
    const at = text.indexOf(accent);
    return `${brk(text.slice(0, at))}<em>${brk(accent)}</em>${brk(text.slice(at + accent.length))}`;
  }
  return brk(text);
}

/** First sentence of a longer text (hero subtitle slot), capped for the hero measure. */
export function firstSentence(s: string, max = 180): string {
  const t = s.trim();
  // A sentence ends at [.!?] followed by the end of the text or by a space and a capital (or an
  // opening quote / bracket) — or by a space and a digit after a whole word („várjuk
  // vendégeinket. 23 szobánkban …”). Everything else is inside the sentence (2026-10-28):
  //   · a number's stop (house number, date, ordinal) before lowercase: „a Vágóhíd utca 5. alatt
  //     várja” (Chill and Relax a9b809ca), „az Április utca 21. alatt” (Agroping 84180509),
  //     „a 2. emeleten”, „2026. október 28.”;
  //   · a short abbreviation: „kb. 20 perc”, „Petőfi S. u. 15”;
  //   · an initial — a lone capital before the stop („S. Petőfi”).
  let cut = t.length;
  for (const end of t.matchAll(/[.!?]+(?=$|\s+["„»(]?(\p{Lu}|\d))/gu)) {
    const before = t.slice(0, end.index);
    if (end[0] === ".") {
      if (/(?:^|[^\p{L}])\p{Lu}$/u.test(before)) continue;
      // Before a digit only a whole word (5+ letters) closes a sentence; „kb.”, „u.”, „sz.”,
      // a number („21.”) do not.
      if (end[1] !== undefined && /\d/.test(end[1]) && !/\p{L}{5,}$/u.test(before)) continue;
    }
    cut = end.index + end[0].length;
    break;
  }
  const first = t.slice(0, cut).trim();
  return first.length <= max ? first : "";
}

/** The recipe's editorial copy for a section kind (baked in by the generator). */
export function copyOf(recipe: Recipe, kind: string): SectionCopy {
  return recipe.sections.find((s) => s.kind === kind)?.copy ?? {};
}

/**
 * ROOMS SECTION HEADINGS — "Szobáink" only when there really are several.
 *
 * Owner's decision (2026-09-08): a place that lets itself out AS A WHOLE has no
 * "rooms", and the page said otherwise — one lonely card under "Szobáink · minden
 * szoba a saját, valós adataival". His words: "ha nem ad meg szobát, akkor az egész
 * szállás a jó alapértelmezés". The card stays; only the label stops overclaiming.
 * ONE place decides it, so a template cannot drift from the rest (ADR-0113 rokona:
 * az „egész szállás" egység a modell alapja).
 */
function hasSeveralRooms(d: SiteData): boolean {
  // Spaces of one lodging let only as a whole (spaceRooms) are no rooms to choose from: the section is „A szállás”.
  if (showsSpaces(d)) return false;
  // With the whole place split into its own band, even ONE remaining card is a room,
  // not "A szállás" — the place as a whole is the band below it.
  // A lodging whose name or source states several units of a kind (camping, apartment house, hostel) lets several,
  // even where one sample card names their kind (sampleFromSource.sampleUnitNounOf).
  return (d.rooms?.length ?? 0) > 1 || Boolean(d.wholeBand) || Boolean(d.sampleUnitNoun);
}

/**
 * THE UNITS' NOUN (Terv-kép 12-07): the section names what the lodging lets — a camping's pitches / mobile homes /
 * cabins, a hostel's rooms and beds, an apartment house's apartments — never a hard-wired „Szobák”. Null = rooms.
 */
export function unitsNounLabel(d: Pick<SiteData, "sampleUnitNoun" | "lang">): string | null {
  if (!d.sampleUnitNoun) return null;
  // Not yet translated for the page's language (Bábel translates later): a Hungarian word would hold the plan at the
  // language gate, so the nearest translated label stands in — the camping's units „Szálláslehetőség”, a hostel's „Szobák”.
  const { value, fellBack } = quietFallbacks(() => unitsNounExact(d));
  if (!fellBack) return value;
  return d.sampleUnitNoun === "hostel" ? T(d, "Szobák") : d.sampleUnitNoun === "apartments" ? T(d, "Apartmanok") : d.sampleUnitNoun === "both" ? T(d, "Szobák és apartmanok") : T(d, "Szálláslehetőség");
}

function unitsNounExact(d: Pick<SiteData, "sampleUnitNoun" | "lang">): string | null {
  switch (d.sampleUnitNoun) {
    case "apartments": return T(d, "Apartmanok");
    case "both": return T(d, "Szobák és apartmanok");
    case "hostel": return T(d, "Szobák és ágyak");
    case "pitches": return T(d, "Parcellák");
    case "mobilehomes": return T(d, "Mobilházak");
    case "cabins": return T(d, "Faházak");
    case "pitchesMobile": return T(d, "Parcellák és mobilházak");
    case "pitchesCabins": return T(d, "Parcellák és faházak");
    case "mobileCabins": return T(d, "Mobilházak és faházak");
    case "pitchesMobileCabins": return T(d, "Parcellák, mobilházak és faházak");
    case "pitchesApartments": return T(d, "Parcellák és apartmanok");
    case "sites": return T(d, "Szálláshelyek");
    default: return null;
  }
}

/** A template's units-section title where it names several units outright: the units' noun, else „Szobák”. */
export function unitsTitle(d: SiteData): string {
  return unitsNounLabel(d) ?? T(d, "Szobák");
}

/** Nav link / eyebrow: "Szobák" (or the units' noun) vs "A szállás". */
export function roomsLabel(d: SiteData): string {
  return hasSeveralRooms(d) ? unitsTitle(d) : T(d, "A szállás");
}

/** Section heading: "Szobáink" (or the units' noun) vs "A szállás". */
export function roomsHeading(d: SiteData): string {
  return hasSeveralRooms(d) ? (unitsNounLabel(d) ?? T(d, "Szobáink")) : T(d, "A szállás");
}

/**
 * The lead line under the heading. With a single unit there is nothing to promise
 * about "every room" — and inventing a sentence to fill the gap is exactly the
 * placeholder habit §B.17 forbids, so it stays empty.
 */
export function roomsLead(d: SiteData): string {
  // The promise speaks of rooms: under another noun (pitches, apartments …) it would overclaim — it stays empty.
  return hasSeveralRooms(d) && (!unitsNounLabel(d) || d.sampleUnitNoun === "hostel")
    ? T(d, "Amit lát, azt kapja — minden szoba a saját, valós adataival.")
    : "";
}

/** §B.17: filled-star count mirroring the REAL rating (never a flattering 5-of-5 default).
 *  0 = no real rating → render no stars. The rule itself lives in engine/rating.ts. */
export function honestStarCount(data: SiteData): number {
  return honestStars(data);
}

/** Outdoor subjects (heroPick vision verdict) that may stand for „the surroundings”. */
const SURROUNDINGS_SUBJECTS = new Set(["exterior", "view", "pool_garden"]);
/** Never the contact / surroundings picture, whatever slot it falls into. */
const NEVER_SURROUNDINGS = new Set(["bathroom", "toilet"]);

/**
 * The outdoor contact picture's alt: neutral. „kívülről” claimed more than the verdict knows:
 * "exterior" also covers an entrance or a covered gateway seen from inside (Kákonyi 6841869e,
 * 2026-10-27: „Épület bejárata, keskeny folyosó” → „Kákonyi Vendégház kívülről”).
 */
function sceneAlt(d: SiteData): string {
  return T(d, "{name} – fotó", { name: d.name });
}

/**
 * The contact block's picture („<név> környezete”). Measured 2026-10-21 (Vera, 8 leads:
 * Germering, Balaton Panzió, Dinasztia, …): the templates took a FIXED slot (the last photo,
 * or photos[3]), and the gated set often ends in a bathroom — a shower captioned „the
 * surroundings”. Now: the last outdoor photo (exterior · view · pool_garden) other than the
 * hero wins; otherwise the fixed slot stays (a bathroom or toilet stepping aside) with the
 * plain name as alt — the caption claims nothing it cannot know. Photos without a vision
 * verdict count as unknown, never as outdoor. Deterministic.
 * The alt claims only what the verdict guarantees (Tomi d36898cc, 2026-10-26: a windowsill
 * shot, verdict "view", read „<név> környezete”). The vision categories are coarse — "view"
 * covers a street-facing balcony, "pool_garden" a covered indoor pool (2026-10-27) — so
 * those two get the neutral „<név> – fotó”; only "exterior" (the building from outside)
 * says „kívülről”.
 */
/**
 * May this photo fill the slot? THE question every template asks (2026-11-27): the generator's positive mark
 * (photoCurate okOpening / okBand / okContact — the render gate's own predicates), `false` and a missing
 * verdict both meaning NO, so a template never fills a slot with a photo the gate refuses; with no fitting
 * photo the slot drops. A photo that never went through the curation (no mark at all: an owner upload on a
 * live site, an old snapshot) keeps the legacy negative marks.
 */
export type PhotoSlot = "opening" | "band" | "contact";
export function fitsSlot(p: Photo | undefined, slot: PhotoSlot): boolean {
  if (!p) return false;
  const mark = slot === "opening" ? p.okOpening : slot === "band" ? p.okBand : p.okContact;
  if (mark !== undefined) return mark;
  if (p.okOpening !== undefined) return false; // curated, but this mark missing → not fit
  const bath = Boolean(p.backstage || (p.subject && NEVER_SURROUNDINGS.has(p.subject)));
  if (slot === "opening") return !bath;
  if (slot === "band") return !bath && !p.notBand;
  return !bath && !p.notCard;
}

export function contactPhotoOf(
  d: SiteData,
  slot: Photo | undefined,
): { readonly url: string; readonly alt: string } | null {
  const photos = d.photos;
  if (!photos.length) return null;
  // Only a contact-fit photo (fitsSlot, 11-27: the gate's fitsContact) — none → no contact picture.
  const ok = (p: Photo | undefined): p is Photo => fitsSlot(p, "contact");
  const outdoor = photos.filter((p) => p.subject && SURROUNDINGS_SUBJECTS.has(p.subject) && ok(p));
  const scene = outdoor.filter((p) => p.url !== photos[0]!.url).at(-1) ?? outdoor.at(-1);
  if (scene) return { url: scene.url, alt: sceneAlt(d) };
  const pick = ok(slot) ? slot : [...photos].reverse().find(ok);
  return pick ? { url: pick.url, alt: d.name } : null;
}

/**
 * Sample rooms for the MOCK, wearing the lead's REAL photos (ADR-0059 ③).
 *
 * The wow lives in imagery: a mock whose room cards show icon panels while the
 * SAME page has 5–14 real photos reads as unfinished (owner report, twice). The
 * cards stay clearly marked samples — the section-level "Minta" note every
 * template renders is the §B.17 label, and the alt says so too. The photos are
 * the property's own gallery, so nothing is misattributed to another business;
 * only the ROOM PAIRING is illustrative, which is exactly what the label states.
 *
 * The offset skips the first photos where the set allows: the hero already wears
 * photos[0..1], and repeating them directly below reads as a thin gallery. The
 * gated set is quality-ordered (ADR-0060, sharpest first), so the early-middle
 * photos are still strong. Deterministic — mock=live safe.
 */
export function sampleRooms(d: SiteData): readonly Room[] {
  // teli-demó (owner 12-03): every sample unit's details window is full — whichever path renders the cards.
  return fullUnitRooms({ ...d, rooms: [...sampleRoomCards(d)] });
}

function sampleRoomCards(d: SiteData): readonly Room[] {
  // 0171: the lead told us its unit count itself (its reply) — exactly that many cards, its own photo on
  // a card it sent one for, a sample picture on the rest (owner 12-01: „mintaképekkel … vagy a saját képeivel”).
  if (d.ownerUnits && d.ownerUnits.count > 1) return ownerUnitRooms(d, d.ownerUnits);
  // The COUNT follows the source (owner: "szoba egy, ha van szoba kettő, ha van…") — a
  // lead with three rooms must not meet a mock built for a different property.
  // ADR-0338: names the owner's prose gives → that many cards, by those names (Főnix:
  // „Family apartman”, „Gold apartman”, not „1.–3. szoba”); a stated count → numbered
  // cards; NOTHING stated → one card, never an invented count. That card says „Az egész
  // szállás" ONLY when the source says the place is let as a whole (sampleUnitKind
  // "whole"); otherwise it carries no letting-mode claim at all (TARTVA ×30, 2026-10-26:
  // the whole-place default stood on panziók, hotels and apartment houses — §B.17).
  // A place let as a WHOLE has no room cards (Délibáb 330d3c5a, 2026-10-27: „egészben kiadott
  // ikerház-fél”, yet „1.–3. szoba”): one „Az egész szállás” card, whatever count rode along.
  const whole = d.sampleUnitKind === "whole";
  const names = !whole && d.sampleRoomNames?.length ? d.sampleRoomNames.slice(0, 8) : null;
  const photos = roomCardPhotos(d);
  let n = names ? names.length : !whole && d.sampleRoomCount ? Math.max(1, Math.min(8, d.sampleRoomCount)) : 1;
  // Numbered cards stand only with a DIFFERENT bedroom photo each (Aranyhíd); fewer such photos
  // than cards → one card naming the kind (Tea aa69b4d0: cards 1 and 3 wore the same photo).
  const numbered = !names && n > 1;
  if (numbered && d.photos.length && photos.cards.length < n) n = 1;
  const base: Room[] = Array.from({ length: n }, (_, i) => {
    const proto = SAMPLE_ROOMS[Math.min(i, SAMPLE_ROOMS.length - 1)]!;
    const name = names
      ? names[i]!
      : n > 1
        ? T(d, "{n}. szoba", { n: i + 1 })
        : d.sampleUnitKind === "both"
          ? T(d, "Szobák és apartmanok")
          : d.sampleUnitKind === "rooms"
            ? T(d, "Szobák")
            : d.sampleUnitKind === "apartments"
              ? T(d, "Apartmanok")
              : d.sampleUnitKind === "units"
                ? (unitsNounLabel(d) ?? T(d, "Szálláslehetőség"))
                : whole
                ? T(d, "Az egész szállás")
                : T(d, "Szálláslehetőség");
    // No sample card carries amenity chips: a chip on a card is a claim about THAT unit
    // („Gold apartman: Erkély”, „2. szoba: Saját fürdőszoba”), and no source states one per
    // room — §B.17 (5). Fact-check 2026-10-07 took them off named and whole-place cards;
    // Aranyhíd f5887927 (2026-10-26, 77 live mocks) showed them on numbered cards too.
    const { amenities: _chips, ...card } = proto;
    // HR végpróba 2026-11-22: the sample card's description / note are buyer-visible text — they
    // reached a Croatian mock in Hungarian (SAMPLE_ROOMS carries the Hungarian source). Translated
    // HERE with literal keys (the catalog extractor reads literals); Hungarian byte-identical.
    return {
      ...card,
      name,
      ...(card.description ? { description: T(d, "Minta-leírás: ide kerül a szoba bemutatása a saját szavaival — hangulat, elrendezés, kilátás, kinek ajánlja. Az éles oldalon ezt Ön írja meg és cseréli.") } : {}),
      ...(card.note ? { note: T(d, "Ide kerül a szoba neve és rövid leírása.") } : {}),
      amenities: [],
      // The source states these units (names, a count, their kind) — they may be booked as units (render gate).
      ...(names || numbered || (d.sampleUnitKind && !whole) || (d.sampleRoomCount ?? 0) > 1 ? { stated: true } : {}),
    };
  });
  // One card stands for the whole place or a kind — any inside photo fits it.
  const pick = (i: number): Photo | undefined => (n === 1 ? photos.single : photos.cards[i]);
  const own = base.map((r, i) => {
    const photo = d.photos.length ? pick(i) : undefined;
    return photo ? { ...r, photo: { ...photo, alt: T(d, "Minta — {name}", { name: r.name }) } } : r;
  });
  return withStockCards(d, own);
}

/**
 * Does no source say the lodging lets SEPARATE units? (owner 12-03, Zöldsziget: „fürdőszoba foglalható????? NEM MÁR!!!!
 * HA NINCSENEK KÜLÖN KIADÓ SZOBÁK AKKOR LEHESSEN ÉS KELL IS KÜLÖN SZOBÁKAT FELTÖLTENI DE … NEM KÜLÖN FOGLALHATÓ CSAK
 * EGYBEN KIADHATÓ.”) No real room list, no owner count, no unit name or count in the prose, no stated kind of units
 * (or the source says it is let as a whole) → the mock shows the lodging's SPACES (spaceRooms), let only as one.
 */
export function mockUnitsUnknown(d: SiteData): boolean {
  if (d.rooms?.length) return false;
  if (d.ownerUnits && d.ownerUnits.count > 1) return false;
  if (d.sampleRoomNames?.length) return false;
  if ((d.sampleRoomCount ?? 0) > 1) return false;
  return !d.sampleUnitKind || d.sampleUnitKind === "whole";
}

const SPACE_KINDS: readonly CardKind[] = ["bedroom", "living", "kitchen", "bathroom", "terrace"];

/** Typical equipment of a space — catalogue labels (tenant/amenityCatalog.ts), translated with the catalogue, iconed by
 *  amenityIconSvg. Shown only under the MINTA heading (a sample list, never a claim about the lodging). */
function spaceKit(d: SiteData, kind: CardKind): readonly string[] {
  switch (kind) {
    case "bedroom":
      return [T(d, "Törölköző, ágynemű"), T(d, "Fűtés")];
    case "living":
      return [T(d, "Síkképernyős TV"), T(d, "Ingyenes Wi‑Fi")];
    case "kitchen":
      return [T(d, "Hűtőszekrény"), T(d, "Kávéfőző"), T(d, "Vízforraló"), T(d, "Mikrohullámú sütő")];
    case "bathroom":
      return [T(d, "Zuhanyzó"), T(d, "Hajszárító")];
    case "terrace":
      return [T(d, "Napozóágy, kerti bútor"), T(d, "Grillezési lehetőség")];
  }
}

/** Is this own photo of the lodging a picture of `kind` by the vision verdict (never the town's, a stock, a no-card one)? */
// The local classifier's labels (media/photoKindLabels.json, photoCurate `kindLabel`) per space — the new mocks carry no
// vision `subject` (11-25), so a kitchen or bathroom card read only the subject and never found an own photo (QA 12-06,
// rooms.photo: „a Konyha / Fürdőszoba közös stock” beside own kitchen shots in the gallery).
const KITCHEN_LABELS = new Set(["a kitchen", "a small kitchenette", "a dining table"]);
const BATH_LABELS = new Set(["a bathroom with a shower"]);
const LIVING_LABELS = new Set(["a living room"]);
/** A generic inside shot — a room no classifier pinned to one space. */
const INSIDE_LABELS = new Set(["a hotel room interior"]);

function ownPhotoFits(d: SiteData, p: Photo, kind: CardKind): boolean {
  if (isStockPhoto(p) || p.notCard || p.url === d.townPhoto?.url) return false;
  const label = p.kindLabel ?? "";
  if (kind === "bedroom") return p.bedroom === true;
  if (kind === "bathroom") return p.subject === "bathroom" || (!p.subject && BATH_LABELS.has(label));
  if (kind === "kitchen") return p.bedroom !== true && (p.subject === "dining" || (!p.subject && KITCHEN_LABELS.has(label)));
  if (kind === "living") return p.bedroom !== true && (p.lounge === true || (!p.subject && LIVING_LABELS.has(label)));
  // The terrace wears a sample picture: the lodging's garden / pool shot is the contact slot's scene (contactPhotoOf).
  return false;
}

/**
 * The FALLBACK of a space card with no photo of its own kind (QA 12-06, rooms.photo; brief: „a helyiséghez illő, ha a
 * besorolás megvan, különben bármely saját belső”), in tiers — the caller tries tier 0 for every card before tier 1:
 *   0 · a GENERIC own inside shot (the vision verdict's „interior”, or the local „a hotel room interior”), never one the
 *       verdict pins to a space (a bed, a sofa corner, a kitchen, a bathroom);
 *   1 · a SURPLUS photo of a neighbouring space (its own card already wears another): the living room ↔ the kitchen (an
 *       open-plan flat shows both), a sofa corner on the bedroom card.
 * Only the bedroom, living-room and kitchen cards borrow. Measured on the 12-06 blind run (Ardó f8c35616): a generic
 * room on the „Fürdőszoba” card was a dining room, and the local „a balcony with a table and chairs” label on the
 * „Terasz” card was an indoor dining corner — wrong pictures, not sample pictures. The bathroom card takes a photo the
 * classifier calls a bathroom, the terrace card a marked illustration (the outdoor shots are the contact's and the
 * bands'). A bed never goes on another card, a kitchen never on the bedroom card. Never a stock, the town's picture,
 * the base hero, the hero, a vehicle / person / animal shot. No verdict = unknown, never a guess.
 */
const SURPLUS_FROM: Readonly<Partial<Record<CardKind, readonly CardKind[]>>> = {
  bedroom: ["living"],
  living: ["kitchen"],
  kitchen: ["living"],
};
function ownSpaceFallbackFits(d: SiteData, p: Photo, kind: CardKind, tier: 0 | 1): boolean {
  const borrows = SURPLUS_FROM[kind];
  if (!borrows) return false;
  if (isStockPhoto(p) || p.notCard || p.baseHero || p.url === d.townPhoto?.url || p.url === d.photos[0]?.url) return false;
  if (tier === 1) return borrows.some((k) => ownPhotoFits(d, p, k));
  if (p.bedroom === true || p.lounge === true) return false;
  if (p.subject) return p.subject === "interior";
  return INSIDE_LABELS.has(p.kindLabel ?? "");
}

/**
 * The MOCK's rooms of a lodging whose units no source states (mockUnitsUnknown) — plan
 * assets/design-refs/tenant-site/szallas-helyisegek/ (owner 12-02 „a fő kategória nem az, hogy apartman, hanem hogy a
 * szállás”, approved 12-03): the classic spaces — bedroom, living room, kitchen, bathroom, terrace — each a PRESENTATION
 * card (picture, one general line, typical equipment under the MINTA heading; no „Foglalás”), and the whole place as the
 * ONE bookable unit, let only as one (the existing ADR-0257 model: wholeOnly band, „Csak egyben kiadó”). No count, no m²,
 * no price, no head count is stated anywhere (§B.17). The picture: the lodging's own photo of that kind of space when the
 * vision verdict says so (never the hero), else a marked stock illustration of the kind.
 */
export function spaceRooms(d: SiteData): Room[] {
  const label: Record<CardKind, string> = {
    bedroom: T(d, "Hálószoba"),
    living: T(d, "Nappali"),
    kitchen: T(d, "Konyha"),
    bathroom: T(d, "Fürdőszoba"),
    terrace: T(d, "Terasz"),
  };
  // A page in another language shows the line only once Bábel translated it (a Hungarian sentence on a Croatian page
  // would hold the plan at the language gate) — the card stands with its picture and name meanwhile.
  // (12-04: the lookup must not go through T() first — T records a missing string as a Hungarian fallback, and the
  // language gate held four owner-approved Croatian plans whose page carried no Hungarian word: the line was left out)
  const translatedOnly = (t: () => string): string | undefined => { const r = quietFallbacks(t); return r.fellBack ? undefined : r.value; };
  const line: Record<CardKind, string | undefined> = {
    bedroom: translatedOnly(() => T(d, "Nyugodt hálótér a pihenéshez — ide kerül az ágyak és az elrendezés leírása.")),
    living: translatedOnly(() => T(d, "Közös tér a beszélgetéshez, a pihenéshez és az esti társasághoz.")),
    kitchen: translatedOnly(() => T(d, "Konyha a saját étkezésekhez — ide kerül, mit talál benne a vendég.")),
    bathroom: translatedOnly(() => T(d, "Fürdőszoba — ide kerül a zuhany vagy kád, és amit a vendég készen talál.")),
    terrace: translatedOnly(() => T(d, "Szabadtéri pihenőhely a reggeli kávéhoz és az esti beszélgetésekhez.")),
  };
  const hero = d.photos[0]?.url;
  const used = new Set<string>(hero ? [hero] : []);
  const own = (kind: CardKind): Photo | undefined => {
    const p = d.photos.find((p) => !used.has(p.url) && ownPhotoFits(d, p, kind));
    if (p) used.add(p.url);
    return p;
  };
  // OWN INSIDE PHOTOS BEFORE STOCK (QA blind benchmark 12-06, rooms.photo 91 of 386: the Bedroom card wore an own photo,
  // Living room / Kitchen / Bathroom / Terrace were stock while the gallery showed more own inside photos). Every card
  // first takes the photo its kind fits (all kinds before any fallback, so a kitchen shot is not spent on the living
  // room); a card still without one then takes any other own inside photo, and only after those run out a marked stock.
  const fitting = new Map<CardKind, Photo | undefined>(SPACE_KINDS.map((kind) => [kind, own(kind)]));
  // The kitchen and the living room first: the bedroom card nearly always has a bed photo of its own.
  const FALLBACK_ORDER: readonly CardKind[] = ["kitchen", "living", "bedroom"];
  for (const tier of [0, 1] as const) {
    for (const kind of FALLBACK_ORDER) {
      if (fitting.get(kind)) continue;
      const p = d.photos.find((p) => !used.has(p.url) && ownSpaceFallbackFits(d, p, kind, tier));
      if (p) {
        used.add(p.url);
        fitting.set(kind, p);
      }
    }
  }
  const spaces: Room[] = SPACE_KINDS.map((kind) => {
    const name = label[kind];
    const mine = fitting.get(kind);
    const photo = mine
      ? { ...mine, alt: T(d, "Minta — {name}", { name }) }
      : stockCardPhoto(d, kind, T(d, "Illusztráció — {name}", { name }));
    return {
      name,
      ...(line[kind] ? { note: line[kind], description: line[kind] } : {}),
      amenities: spaceKit(d, kind).map((label) => ({ label })),
      sample: true,
      presentation: true,
      space: true,
      spaceKind: kind,
      ...(photo ? { photo } : {}),
    } as Room;
  });
  const whole: Room = {
    name: T(d, "Az egész szállás"),
    sample: true,
    wholeProperty: true,
    wholeOnly: true,
  };
  return [...spaces, whole];
}

/** A unit name that is a SPACE of a lodging, not a unit of its own (a portal listing's „Konyha”, marketCheck kitchen→Konyha). */
const SPACE_NAME = /^(?:konyha|konyhasarok|teakonyha|f\u00fcrd\u0151szoba|f\u00fcrd\u0151|nappali|\u00e9tkez\u0151|terasz|erk\u00e9ly|kert|h\u00e1l\u00f3szoba)(?:\s+\d+)?$/iu;

/**
 * MOCK: a REAL unit named as a space („Konyha” from a portal listing — coordinator 12-03, measured by cit36a0a5b8) is shown,
 * never booked: a presentation card. Nothing bookable left → the whole place is the one unit, let only as one (as spaceRooms).
 */
export function withSpaceNamedUnits(d: SiteData): readonly Room[] {
  const rooms = d.rooms ?? [];
  const isSpace = (r: Room): boolean => !r.wholeProperty && !r.space && SPACE_NAME.test(r.name.trim());
  if (!rooms.some(isSpace)) return rooms;
  const out: Room[] = rooms.map((r) => (isSpace(r) ? { ...r, presentation: true, space: true } : r));
  if (out.some((r) => !r.presentation)) return out;
  return [...out, { name: T(d, "Az egész szállás"), sample: true, wholeProperty: true, wholeOnly: true }];
}

/** The fewest pictures a unit's details window shows on the mock (owner 12-03 via the coordinator: „galéria ≥4 képpel”). */
export const UNIT_MIN_PHOTOS = 4;
/** The spaces a window borrows marked illustrations from when its own kinds ran out. */
const UNIT_FILL_KINDS = ["bedroom", "living", "kitchen", "bathroom", "terrace"] as const;

/** A unit name that lets a whole flat (its own kitchen and living room), not one room. */
const FLAT_NAME = /apartman|apartment|lak\u00e1s|st\u00fadi\u00f3|studio|lakoszt\u00e1ly|suite|nyaral\u00f3|vend\u00e9gh\u00e1z|h\u00e1z\b|ku\u0107a|stan\b/iu;

/** The spaces a unit's gallery and sample equipment are drawn from, its main space first. */
function unitKinds(r: Room): readonly CardKind[] {
  if (r.spaceKind) return [r.spaceKind];
  if (r.wholeProperty) return ["living", "bedroom", "kitchen", "bathroom", "terrace"];
  if (FLAT_NAME.test(r.name)) return ["bedroom", "living", "kitchen", "bathroom"];
  return ["bedroom", "bathroom"];
}

/**
 * MOCK — the TELI-DEMÓ (owner 12-03, Jáde Panzió: „ez még így nem techdemo… nincs feltöltve a szoba galéria”; 14:40:
 * „nem a valósághűség a lényeg, hanem hogy lásd, hogy hú bazmeg, itt mindent be lehet állítani”). Every unit's details
 * window is FULL:
 *   · a gallery of ≥ UNIT_MIN_PHOTOS pictures — the unit's own first, then the lodging's own photos that show the unit's
 *     kind of space (vision verdict; never the hero), the rest marked stock illustrations of those kinds;
 *   · a description — the source's, else a MINTA sentence;
 *   · equipment — the source's, else the typical list of its spaces under the „Minta-felszereltség” heading.
 * No HARD fact is invented (§B.17): no count, m², price or rating — the sample marks are the legal guard, not a reason to
 * leave a part out. A line Bábel has not translated stays out of a page in another language; the window then still
 * never shows the tenant admin's empty state (`filled`).
 */
export function fullUnitRooms(d: SiteData): Room[] {
  const rooms = d.rooms ?? [];
  const hero = d.photos[0]?.url;
  // only when translated — a pure lookup first, so a left-out line records no Hungarian fallback (12-04, see spaceRooms)
  const translatedOnly = (t: () => string): string | undefined => { const r = quietFallbacks(t); return r.fellBack ? undefined : r.value; };
  const unitLine = translatedOnly(() => T(d, "Minta — ide kerül az egység leírása: az elrendezés, az ágyak, a kilátás, és minden, amit a vendég itt készen talál."));
  const wholeLine = translatedOnly(() => T(d, "Minta — ide kerül a szállás leírása: a terek, az ágyak, a kert, és minden, amit a vendég itt készen talál."));
  // The gallery's illustrations (withStockFill ran first when a template builds its sample rooms) never come again in a
  // window — the render gate fails the page on one picture in two places (12-03).
  const onGallery = new Set((d.stock?.gallery ?? []).map((p) => p.url));
  return rooms.map((r, i) => {
    const kinds = unitKinds(r);
    // A card's own illustration the gallery already shows (spaceRooms picked it before the fill) gives way to another.
    const pics: Photo[] = roomPhotos(r).filter((p) => !(isStockPhoto(p) && onGallery.has(p.url)));
    const seen = new Set(pics.map((p) => p.url));
    const alt = T(d, "Illusztráció — {name}", { name: r.name });
    const pools = kinds.map((k) => stockKindPhotos(d, k, `${i}|${r.name}`, alt).filter((p) => !onGallery.has(p.url)));
    // The COVER (the card's own picture) keeps the card rule: a bed or a sofa of the lodging, else the main space's
    // marked illustration — never a bathroom, kitchen, garden or facade photo of the lodging (coordinator 10-27).
    if (!pics.length) {
      const main = kinds[0]!;
      const cover =
        main === "bedroom" || main === "living"
          ? (d.photos.find((p) => p.url !== hero && ownPhotoFits(d, p, main)) ?? pools[0]!.shift())
          : pools[0]!.shift();
      if (cover) {
        pics.push(cover);
        seen.add(cover.url);
      }
    }
    for (const kind of kinds) {
      for (const p of d.photos) {
        if (pics.length >= UNIT_MIN_PHOTOS) break;
        if (p.url === hero || seen.has(p.url) || !ownPhotoFits(d, p, kind)) continue;
        pics.push(p);
        seen.add(p.url);
      }
    }
    if (pics.length < UNIT_MIN_PHOTOS) {
      for (let n = 0; pics.length < UNIT_MIN_PHOTOS && pools.some((p) => p.length); n++) {
        const p = pools[n % pools.length]!.shift();
        if (p && !seen.has(p.url)) {
          pics.push(p);
          seen.add(p.url);
        }
      }
    }
    // A short library (its pictures already in the gallery): the window is topped up from the lodging's other spaces.
    if (pics.length < UNIT_MIN_PHOTOS) {
      const more = UNIT_FILL_KINDS.filter((k) => !kinds.includes(k)).flatMap((k) => stockKindPhotos(d, k, `${i}|${r.name}`, alt));
      for (const p of more) {
        if (pics.length >= UNIT_MIN_PHOTOS) break;
        if (seen.has(p.url) || onGallery.has(p.url)) continue;
        pics.push(p);
        seen.add(p.url);
      }
    }
    const ownDesc = !!r.description?.trim();
    const ownKit = !!r.amenities?.length;
    const line = r.wholeProperty ? wholeLine : unitLine;
    const kit = [...new Set(kinds.flatMap((k) => spaceKit(d, k)))].map((label) => ({ label }));
    return {
      ...r,
      ...(pics[0] ? { photo: pics[0], photos: pics } : {}),
      ...(!ownDesc && line ? { description: line, sampleDesc: true } : {}),
      ...(!ownKit ? { amenities: kit, sampleKit: true } : {}),
      filled: true,
    };
  });
}

/** Are the page's rooms the spaces of one lodging let only as a whole (spaceRooms)? */
export function showsSpaces(d: Pick<SiteData, "rooms" | "wholeBand">): boolean {
  return (d.rooms ?? []).some((r) => r.space === true);
}

/** Are the page's rooms all samples (none of them the lodging's real unit)? */
export function roomsAreSample(d: Pick<SiteData, "rooms">): boolean {
  return !d.rooms?.length || d.rooms.every((r) => r.sample === true);
}

/**
 * The units a guest can BOOK — the booking widget's and the price table's list. A presentation card is never one;
 * a house let only as one (wholeOnly band) is the single unit. Without presentation cards: the rooms, as before.
 */
export function bookableUnits(d: SiteData): readonly Room[] {
  const rooms = d.rooms?.length ? d.rooms : sampleRooms(d);
  if (d.wholeBand?.wholeOnly) return [d.wholeBand];
  const units = rooms.filter((r) => !r.presentation);
  return units.length ? units : d.wholeBand ? [d.wholeBand] : rooms;
}

/** The room count a page may STATE („3 szoba”): the source's count, else the real (non-sample) units — never a space. */
export function statedRoomCount(d: Pick<SiteData, "rooms" | "sampleRoomCount">): number {
  return d.sampleRoomCount ?? (d.rooms ?? []).filter((r) => !r.sample).length;
}

/** The cards of an owner-stated unit count (SiteData.ownerUnits): numbered, the lead's photo or a sample one. */
function ownerUnitRooms(d: SiteData, u: NonNullable<SiteData["ownerUnits"]>): Room[] {
  const n = Math.max(2, Math.min(20, u.count));
  const rooms: Room[] = Array.from({ length: n }, (_, i) => {
    const proto = SAMPLE_ROOMS[Math.min(i, SAMPLE_ROOMS.length - 1)]!;
    const name = u.kind === "apartment" ? T(d, "{n}. apartman", { n: i + 1 }) : T(d, "{n}. szoba", { n: i + 1 });
    const { amenities: _chips, ...card } = proto;
    const own = u.photos?.[i];
    return {
      ...card,
      name,
      ...(card.description ? { description: T(d, "Minta-leírás: ide kerül a szoba bemutatása a saját szavaival — hangulat, elrendezés, kilátás, kinek ajánlja. Az éles oldalon ezt Ön írja meg és cseréli.") } : {}),
      ...(card.note ? { note: T(d, "Ide kerül a szoba neve és rövid leírása.") } : {}),
      amenities: [],
      stated: true,
      // the lead's own photo of THIS unit: no „Minta” in its alt — it is the real unit
      ...(own ? { photo: { ...own, alt: name } } : {}),
    };
  });
  return withStockCards(d, rooms);
}

/**
 * Owner 2026-11-07 (plan assets/design-refs/tenant-site/stock-fill/): a MOCK room card the
 * lodging has no bedroom photo for wears a watermarked bedroom ILLUSTRATION (engine/stock.ts),
 * each card a different one. Only when the render opened the stock fill (`d.stock.cards`, mock
 * phase) — the live page never sees one. Also replaces a card photo whose verdict says it is
 * NOT a bedroom while the lodging shows no bedroom of its own (a kitchen on „1. szoba”).
 */
function withStockCards(d: SiteData, rooms: Room[]): Room[] {
  if (!d.stock?.cards) return rooms;
  const noOwnBedroom = roomCardPhotos(d).cards.length === 0;
  const needs = rooms.map((r) => !r.photo || (noOwnBedroom && r.photo.bedroom === false && !isStockPhoto(r.photo)));
  const wanted = needs.filter(Boolean).length;
  if (!wanted) return rooms;
  const names = rooms.filter((_, i) => needs[i]).map((r) => r.name);
  const pool = stockRoomPhotos(d, wanted, (i) => T(d, "Illusztráció — {name}", { name: names[i] ?? "" }));
  let k = 0;
  return rooms.map((r, i) => {
    if (!needs[i]) return r;
    const photo = pool[k++];
    return photo ? { ...r, photo } : r;
  });
}

/**
 * The gallery's photos: the lodging's own, then (MOCK only, when the lead has fewer than six)
 * the watermarked stock illustrations of `d.stock.gallery`. ⛔ Read this ONLY for the gallery
 * section and its lightbox — every other slot (hero, about, band, contact) reads `d.photos`,
 * which never holds a stock picture (owner 2026-11-07: stock only in the gallery and on cards).
 */
export function galleryPhotos(d: SiteData): readonly Photo[] {
  const extra = d.stock?.gallery ?? [];
  // the base hero (ADR-0519) opens the page only — never a gallery picture
  const own = d.photos.some((p) => p.baseHero) ? d.photos.filter((p) => !p.baseHero) : d.photos;
  return extra.length ? [...own, ...extra] : own;
}

export interface PhotoAllotment {
  readonly hero: Photo | undefined;
  readonly bandA: Photo | undefined;
  readonly bandB: Photo | undefined;
  readonly contact: Photo | undefined;
  readonly contactAlt: string;
  /** Own photos first, then (mock, few own photos) the stock fill — each picture once. */
  readonly gallery: readonly Photo[];
  readonly rows: readonly Photo[];
}

/**
 * ONE POOL, EACH PICTURE ONCE (owner 2026-11-24). Measured on the 78 new parallax mocks: the
 * template read fixed indexes for every slot (bands photos[2]/[4], rows (i+1)%n, gallery
 * photos[0..5], contact the last), so every page showed 2–5 photos two or three times; and a
 * portal serves one facade under several file names (Stéghouse udulohaz2–5), so URL-distinct
 * was not picture-distinct either. Here the photos are first made picture-distinct (URL, then
 * dHash when the generator stored one), the room cards' photos leave the pool (real rooms are
 * chosen before the template, sample cards by the same sampleRooms the rooms module calls), and the slots take in priority order:
 * hero → contact's outdoor scene → band A → band B → contact fallback (never a bathroom) → gallery
 * (`minGallery` reserved before the rows) → feature rows → the rest of the gallery.
 * A slot the pool cannot fill stays empty — the template drops or flattens it.
 */
/** Local photo labels (media/photoKindLabels.json) that fit a feature row's icon category. */
const ROW_LABELS: Readonly<Record<string, readonly string[]>> = {
  pool: ["a swimming pool", "an outdoor hot tub", "a sauna or jacuzzi", "a wooden barrel sauna"],
  view: ["a lake shore", "a balcony with a view"],
  boat: ["a lake shore"],
  garden: ["a garden with a terrace", "a courtyard"],
  child: ["a garden with a terrace", "a courtyard"],
  grill: ["a garden with a terrace", "a courtyard"],
  fire: ["a garden with a terrace", "a living room"],
  sun: ["a balcony with a view", "a balcony with a table and chairs", "a garden with a terrace"],
  bed: ["a bedroom with a bed", "a hotel room interior"],
  ac: ["a living room", "a bedroom with a bed", "a hotel room interior"],
  parking: ["the outside of a house", "a guesthouse building", "a courtyard"],
  key: ["the outside of a house", "a guesthouse building"],
  location: ["the outside of a house", "a guesthouse building", "a lake shore"],
  pet: ["a garden with a terrace", "a courtyard"],
  bike: ["the outside of a house", "a courtyard", "a garden with a terrace"],
};

export function allotPhotos(
  d: SiteData,
  opts: { readonly minGallery: number; readonly maxGallery: number; readonly maxRows: number },
): PhotoAllotment {
  const distinct: Photo[] = [];
  for (const p of d.photos) {
    if (isStockPhoto(p)) continue;
    // The sizeless key too (gate-opening's gatePhotoOf does the same): one portal photo at two sizes
    // is one picture — the band repeated the hero (Ági Apartman, 11-25).
    // (web addresses only: a data: URL has no path to compare)
    const sameFile = (q: Photo): boolean => /^https?:/i.test(p.url) && sizelessPhotoKey(q.url) === sizelessPhotoKey(p.url);
    if (distinct.some((q) => q.url === p.url || sameFile(q) || isSamePicture(q.dhash, p.dhash))) continue;
    distinct.push(p);
  }
  // the base hero (ADR-0519) is the one library picture that may open the page — never another slot
  // …and it opens a page with own photos too when it stands first (render.withBaseHero: no own photo passes the opening
  // bar — owner 11-30, Galagonya): then every own photo stays for the bands, the gallery and the rows.
  const baseFirst = d.photos[0]?.baseHero ? d.photos[0] : undefined;
  const hero = baseFirst ?? distinct[0];
  // The cards the page will show: the real rooms (render.ts roomsForMock) or, without any, the
  // sample cards moduleSections renders from the same data (sampleRooms is deterministic).
  const cards = d.rooms?.length ? d.rooms : sampleRooms(d);
  const cardUrls = new Set(cards.map((r) => r.photo?.url).filter((u): u is string => Boolean(u)));
  const cardPhotos = d.photos.filter((p) => cardUrls.has(p.url));
  const pool = (baseFirst ? distinct : distinct.slice(1)).filter((p) => !cardUrls.has(p.url) && !cardPhotos.some((c) => isSamePicture(c.dhash, p.dhash)));
  const take = (pick?: (p: Photo) => boolean): Photo | undefined => {
    const i = pick ? pool.findIndex(pick) : 0;
    return i >= 0 && pool.length ? pool.splice(i, 1)[0] : undefined;
  };
  const outdoor = (p: Photo): boolean => Boolean(p.subject && SURROUNDINGS_SUBJECTS.has(p.subject));
  // 11-25: the vision `subject` is absent on the new mocks — Linetta's parallax contact showed the bathroom
  // with its toilet; the slots read the generator's local marks (fitsSlot) instead.
  // 11-27: every slot asks fitsSlot — the render gate's own predicate per slot, a missing verdict = not fit.
  const notBath = (p: Photo): boolean => fitsSlot(p, "opening");
  // The contact's outdoor scene is chosen BEFORE the bands (contactPhotoOf's rule: the LAST outdoor
  // photo other than the hero) — a band must not take the only garden and leave the contact a room.
  // …and never a shot with a car, a person or an animal (11-26, Jaja: a blue SUV in the contact picture).
  const contactFit = (p: Photo): boolean => fitsSlot(p, "contact");
  const lastOutdoor = [...pool].reverse().find((p) => outdoor(p) && contactFit(p));
  const scene = lastOutdoor ? take((p) => p === lastOutdoor) : undefined;
  // The bands are full-bleed screens of their own — never a kitchen or a bathroom (an empty band drops).
  // …and never a close-up, a dark shot or a thing instead of a place (11-25; 11-27: the gate's fitsBand).
  const bandFit = (p: Photo): boolean => fitsSlot(p, "band");
  // The BEST band photos, not the next in line (11-25 evening): highest bandScore first; a photo
  // without a verdict keeps its old place behind the scored ones.
  const bestBand = (): Photo | undefined => {
    const fit = pool.filter(bandFit);
    if (!fit.length) return undefined;
    const top = fit.reduce((a, b) => ((b.bandScore ?? -1) > (a.bandScore ?? -1) ? b : a));
    return take((p) => p === top);
  };
  // A town page (no own photo besides the town's hero): the bands take the town's LOCAL pictures instead of
  // staying empty grey screens (coordinator 2026-11-25); the gallery then shows the rest of them.
  const local = (d.stock?.gallery ?? []).filter((p) => !isStockPhoto(p));
  const usedLocal = new Set<string>();
  const fromLocal = (): Photo | undefined => {
    const p = pool.length ? undefined : local.find((x) => !usedLocal.has(x.url));
    if (p) usedLocal.add(p.url);
    return p;
  };
  const bandA = bestBand() ?? fromLocal();
  const bandB = bestBand() ?? fromLocal();
  let contact = scene;
  let contactAlt = scene ? sceneAlt(d) : d.name;
  if (!contact) {
    // The fixed slot was the LAST photo: keep that taste, a bathroom or toilet stepping aside.
    const lastOk = [...pool].reverse().find(contactFit);
    contact = lastOk ? take((p) => p === lastOk) : undefined;
    contactAlt = d.name;
  }
  const reserve = Math.min(opts.minGallery, pool.length);
  const rowsN = Math.max(0, Math.min(opts.maxRows, pool.length - reserve));
  const rows: Photo[] = [];
  for (let i = 0; i < rowsN; i++) {
    // A feature card's picture is never a bathroom, toilet or kitchen (11-25: Afamado's „Erkély/terasz”
    // card showed a washbasin).
    // The row's picture fits its TEXT (11-26: „Játszótér csúszdával” showed a bed): the photo whose local
    // label matches the highlight's icon category first; else an outdoor/house shot — a bedroom only for a
    // bed highlight; else none (the row keeps its text, the template drops an image-less row's picture).
    const want = ROW_LABELS[matchIcon(d.highlights[i] ?? "")] ?? [];
    const ok = (x: Photo): boolean => notBath(x) && !x.notCard;
    // ONLY a photo whose label matches the text (11-26, round 4: „Biliárd és darts” over the front door, „Kert és
    // terasz” over a living room — the neutral / unlabelled fallbacks put a picture that is not the text's).
    const p = take((x) => ok(x) && !!x.kindLabel && want.includes(x.kindLabel));
    // rows[i] is paired with highlights[i] by the templates: no fitting photo → stop here (no shifting).
    if (!p) break;
    rows.push(p);
  }
  // A vehicle / person / animal shot never leads the gallery (11-26, Jaja: the strip opened on an SUV).
  pool.sort((a, b) => Number(!!a.notCard) - Number(!!b.notCard));
  const own = pool.splice(0, opts.maxGallery).filter((p, _i, all) => !p.notCard || all.filter((q) => !q.notCard).length < GALLERY_CLEAN_MIN);
  // The stock fill (mock, fewer than six own photos) completes the gallery, never another slot.
  const extra = (d.stock?.gallery ?? []).filter((p) => !usedLocal.has(p.url));
  // The town page carries 5–7 local pictures AND the MINTA rooms (plan kepnelkuli-hero): up to 12 there.
  const cap = d.townPhoto || d.townGallery?.length ? Math.max(own.length, opts.maxGallery, 12) : Math.max(own.length, opts.maxGallery);
  const gallery = [...own, ...extra].slice(0, cap);
  return { hero, bandA, bandB, contact, contactAlt, gallery, rows };
}

/** A photo's file name + caption, folded, for the no-verdict signal words. */
function photoWords(p: Photo): string {
  let file = p.url.split(/[?#]/)[0]!.split("/").pop() ?? "";
  try { file = decodeURIComponent(file); } catch { /* keep the raw name */ }
  return `${file} ${p.alt}`.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}
// „ágy” folded is „agy”: a word START is required, so „nagy” never reads as a bed (coordinator 2026-10-27:
// szoba, hálószoba, haloszoba, bedroom, ágy, franciaágy).
const NAMED_BEDROOM = /(?:^|[^a-z])(?:szoba[a-z]*|haloszoba[a-z]*|halo|bedroom|schlafzimmer|zimmer|room|agy(?:as|ak|akkal|gyal|ban)?|franciaagy[a-z]*|ketagyas|haromagyas)(?:$|[^a-z])/;
const NAMED_NOT_ROOM = /(?:^|[^a-z])(?:furdo[a-z]*|bath[a-z]*|bad|wc|toalett|toilet|konyha[a-z]*|kitchen|kuche|nappali|living|wohnzimmer|etkezo|dining|bejarat)(?:$|[^a-z])/;

/**
 * The photos room cards may wear (Délibáb 330d3c5a, Tea aa69b4d0, Kákonyi 6841869e,
 * 2026-10-27): BEDROOMS only, each photo ONCE — and none at all when no bedroom is known
 * (coordinator, 2026-10-27: Villa Eve, Szóládi, Kager, Kalandor, Ametiszt wore a living room, a
 * reception, a dining table and a garden; „ha nincs hálókép-ítéletű kép, ne legyen
 * kártyakép”). With a vision verdict: Photo.bedroom (a snapshot from before the flag knows
 * none — `rerender-mock --resample` sets it). No verdict at all: a bedroom the file name or
 * the caption names („Szoba2-scaled.jpg”), never a named bathroom, kitchen or living room.
 * `single`: the photo of a lone whole-place / kind card — the first such bedroom, or none.
 */
function roomCardPhotos(d: SiteData): { cards: readonly Photo[]; single: Photo | undefined } {
  // `rerender-mock --resample` sets the bedroom flag without the subject (Ametiszt ce2f06ec,
  // 2026-10-28): a flag alone is a verdict too, or the cards fall back to file names.
  const judged = d.photos.some((p) => p.subject !== undefined || p.bedroom !== undefined);
  const cards = judged
    ? d.photos.filter((p) => p.bedroom)
    : d.photos.filter((p) => NAMED_BEDROOM.test(photoWords(p)) && !NAMED_NOT_ROOM.test(photoWords(p)));
  // One card stands for the whole place or a kind — any showcase INSIDE photo fits it when the
  // lodging shows no bedroom (quality colleague 11-26, Sirató / T-Lak: the card was an empty bed
  // icon on a page with 5+ own photos, where the stock fill is off). Never the hero, a kitchen or
  // bathroom (fitsSlot opening), nor a photo with a vehicle / person / animal (notCard).
  // From the END of the set: the hero, the about picture (photos[1]) and the bands take the front ones —
  // the card must not repeat a picture the page already shows (Linetta fixture, wordmark-grow about).
  // …and never the same file under another size folder / URL (Linetta: „beds.jpeg” as about AND card).
  const fileKey = (u: string): string => (u.split(/[?#]/)[0] ?? u).split("/").pop()?.toLowerCase() ?? u;
  const sameShot = (a: Photo, b: Photo): boolean =>
    a.url === b.url || fileKey(a.url) === fileKey(b.url) || (/^https?:/i.test(a.url) && sizelessPhotoKey(a.url) === sizelessPhotoKey(b.url)) || isSamePicture(a.dhash, b.dhash);
  const front = d.photos.slice(0, 2);
  const inside = [...d.photos.entries()]
    .reverse()
    // a detected sofa (photoCurate `lounge`) — the label alone called a corridor „a hotel room interior” (BaBo)
    .find(([i, p]) => i > 1 && fitsSlot(p, "opening") && !p.notCard && p.lounge === true && !front.some((q) => sameShot(q, p)))?.[1];
  // A bedroom the hero / about frame already shows goes last (Linetta: after the vehicle shots moved to
  // the end, the bedroom became photos[1] — the about frame — and the card repeated it).
  const fresh = cards.filter((c) => !front.some((q) => sameShot(q, c)));
  const ordered = [...fresh, ...cards.filter((c) => !fresh.includes(c))];
  return { cards: ordered, single: fresh[0] ?? inside ?? ordered[0] };
}

/** Does the lodging show a bedroom photo of its own (the room cards' photo rule)? */
export function hasOwnBedroomPhoto(d: SiteData): boolean {
  return roomCardPhotos(d).cards.length > 0;
}

/**
 * The rooms the MOCK should render: the property's REAL rooms when a verified
 * listing named them, otherwise numbered samples — and in BOTH cases every card
 * wears a photo, because an icon panel next to a page full of real photos is the
 * "üres/ikonos szoba-kártya" the owner rejected (ADR-0059 ③).
 *
 * The photo is borrowed from the property's own gallery, so nothing is
 * misattributed to another business — but it is not necessarily THAT room, so the
 * alt marks it and the runtime paints the MINTAKÉP watermark over it.
 */
export function roomsForMock(d: SiteData): readonly Room[] {
  if (!d.rooms?.length) return sampleRooms(d);
  // Same-named rooms get a number (11-26, quality colleague: Anda's three „Kétszemélyes szoba” cards and price
  // tabs, Judit's two „Apartman”) — the guest must be able to tell which one he asks about.
  const seen = new Map<string, number>();
  for (const r of d.rooms) seen.set(r.name.trim().toLowerCase(), (seen.get(r.name.trim().toLowerCase()) ?? 0) + 1);
  if ([...seen.values()].some((n) => n > 1)) {
    const k = new Map<string, number>();
    d = { ...d, rooms: d.rooms.map((r) => {
      const key = r.name.trim().toLowerCase();
      if ((seen.get(key) ?? 0) < 2) return r;
      const i = (k.get(key) ?? 0) + 1;
      k.set(key, i);
      return { ...r, name: `${r.name.trim()} ${i}` };
    }) };
  }
  // A borrowed photo is a bedroom (with a verdict) and is borrowed ONCE; a room left without
  // one keeps its own panel rather than repeat a photo another card already wears — or, on the
  // mock with the stock fill open, a watermarked bedroom illustration (withStockCards).
  const rc = d.photos.length ? roomCardPhotos(d) : { cards: [] as readonly Photo[], single: undefined };
  // Never the hero (11-26, Kálvária: the colleague's hero was a bedroom, and the named room's
  // card took the same photo — the gate stopped both plans for „ugyanaz a kép 2 helyen”).
  // (Only the hero: the about frame steps aside for a card photo itself — wordmarkGrow aboutPic.)
  const frontUrls = new Set(d.photos.slice(0, 1).map((p) => p.url));
  const pool = rc.cards.filter((p) => !frontUrls.has(p.url));
  // Bedrooms run out → the lodging's sitting room / house / garden shots, each once (11-26, quality colleague,
  // Ildikó: a real room's card stood as a grey panel with a bed icon on a page full of photos).
  const spare = d.photos.length > 2
    ? [...d.photos.slice(2)].reverse().filter((p) => !p.notCard && !pool.includes(p) && p.lounge === true)
    : [];
  const borrowed = (d.rooms ?? []).map((r) => {
    if (r.photo) return r;
    const photo = pool.shift() ?? spare.shift();
    return photo ? { ...r, photo: { ...photo, alt: T(d, "Minta — {name}", { name: r.name }) } } : r;
  });
  return withStockCards(d, borrowed);
}

/**
 * The rooms a template renders, by phase — the ONE §B.17 phase gate for every template.
 *
 * MOCK: the real rooms wearing a marked, borrowed gallery photo where they have none,
 * or numbered samples when the lead named no rooms (roomsForMock). LIVE: the real rooms
 * exactly as the owner gave them — no "Minta —" photo, no sample room; a photoless room
 * gets the template's icon panel, like on every other template — and `null` when there
 * are none, which means "no rooms section, no rooms link".
 *
 * Measured 2026-09-28 (Myrna Haus, arch-frames, live): three templates called
 * roomsForMock() whatever the phase, so all three of the owner's rooms showed a gallery
 * photo labelled "Minta — <room>" on the published site.
 */
export function roomsFor(d: SiteData, phase: RenderPhase): readonly Room[] | null {
  if (phase === "mock") {
    // ⑱ (owner 11-27, „a mock terv, tölts, ne hagyj el”): the rooms block stays — a card without a room photo of the
    // lodging wears a marked stock bedroom (withStockCards; the render opens the stock cards for every mock, 5+ photos
    // included). The 11-26 „no rooms block” rule for a picture-less sample card is gone.
    return roomsForMock(d);
  }
  return d.rooms?.length ? d.rooms : null;
}

/**
 * The page's call-to-action wording (ADR-0048).
 *
 * ADR-0044 settled that booking and enquiry share ONE slot ("ha van foglalás, nincs
 * érdeklődés") — but only the SLOT followed. Every nav button, hero button and sticky
 * bar kept saying "Érdeklődés" with booking bought, while the slot's own heading said
 * "Foglalás". The guest was offered two different processes on one page, and the one
 * we do NOT want had all the buttons.
 *
 * One word, one source: with booking, the whole page says "Foglalás".
 */
export function ctaLabel(d: SiteData, phase: RenderPhase = "live"): string {
  return hasBookingSurface(d, phase) ? T(d, "Foglalás") : T(d, "Érdeklődés");
}

/**
 * Is the page offering a BOOKING (calendar + request) rather than an enquiry?
 *
 * ONE source for the whole page (ADR-0048). It has to know the PHASE too, because
 * the mock demos the booking module even without an entitlement (ADR-0061): with
 * the phase missing, every nav/hero/sticky button said "Érdeklődés" while the page
 * carried a full booking section — the exact two-processes-on-one-page bug ADR-0048
 * closed, re-opened by the demo path (measured on all 16 templates, 2026-08-23).
 */
export function hasBookingSurface(d: SiteData, phase: RenderPhase = "live"): boolean {
  return Boolean(d.booking) || phase === "mock";
}

/** The canonical booking slot (hydrated by the inline runtime into the interactive widget)
 *  with the no-JS fallback CTA ladder (mailto → tel → disabled). Templates place this inside
 *  their signature container (glass bar, dark dock, sticky card, coupon frame).
 *
 *  ADR-0059 ④ — in the MOCK the slot renders the REAL booking request widget in DEMO
 *  mode (clickable, never submits; MINTA-marked by the runtime): a module the lead
 *  cannot try is a module we cannot sell (ADR-0015). The demo's units come from the
 *  real rooms when we have them, else the sample rooms — the same set the room cards
 *  show, so the picker and the cards never disagree. */
export function bookingSlot(d: SiteData, phase: RenderPhase = "live"): string {
  const email = d.contact.email ?? "";
  const phone = d.contact.phone ?? "";
  const b = d.booking;
  const demo = !b && phase === "mock";
  // (hasBookingSurface() is the shared predicate — kept explicit here because the
  //  slot needs to distinguish the REAL entitlement from the demo below.)

  // ADR-0062 (konverziós dramaturgia): with booking active the template's signature
  // container carries only a SLIM band — a full form-with-calendar on the first
  // screen asks for the booking before any desire is built, which is exactly the
  // owner-rejected "foglalj, mielőtt bármit láttál" pattern. The FULL widget lives
  // in the closing "Foglalás" section (#cit-booking, moduleSections); this band's
  // one button jumps there. variant="cta" is a no-op for the runtime.
  if (b || demo) {
    return `<section id="cit-enquiry" class="cit-enquiry cit-enquiry--bar" data-cit-module="booking" data-cit-variant="cta" data-cit-name="${esc(d.name)}">
        <div class="cit-enquiry-bar-inner">
          <p class="cit-enquiry-bar-title">${T(d, "Foglalás")}</p>
          <a class="cit-btn" href="#cit-booking">${T(d, "Szabad időpontok megtekintése")}</a>
        </div>
      </section>`;
  }

  // Enquiry state (no booking module): the band hydrates into the compact enquiry
  // mini-form; the markup below is the NO-JS fallback CTA ladder — an empty band is
  // forbidden (§B), and a guest without JS must still be able to reach the owner.
  const cta = email
    ? `<a class="cit-btn" href="mailto:${esc(email)}">${T(d, "Érdeklődés küldése")}</a>`
    : phone
      ? `<a class="cit-btn" href="tel:${esc(phone.replace(/\s+/g, ""))}">${T(d, "Hívás: {phone}", { phone: esc(phone) })}</a>`
      : `<span class="cit-btn cit-btn-disabled">${T(d, "Kapcsolat hamarosan")}</span>`;

  return `<section id="cit-enquiry" class="cit-enquiry cit-enquiry--bar" data-cit-module="booking" data-cit-variant="bar" data-cit-name="${esc(d.name)}"${
    email ? ` data-cit-email="${esc(email)}"` : ""
  }${phone ? ` data-cit-phone="${esc(phone)}"` : ""}>
        <div class="cit-enquiry-bar-inner">
          <p class="cit-enquiry-bar-title">${T(d, "Foglalási igény")}</p>
          ${cta}
        </div>
      </section>`;
}

/**
 * Designed stand-in for a MISSING photo slot (owner decree 2026-08-23, ADR-0058: never an
 * empty grey box — "legyen dizájnos"). A token-themed decorative panel (soft accent gradient
 * + a faint line-icon), NOT a fake photograph: it fills the slot beautifully without making a
 * false claim about what a specific room looks like (§B.17 — the sample rooms are labelled as
 * samples). Used wherever a room / gallery / hero slot would otherwise render nothing. Every
 * colour comes from the --cit-* tokens, so it inherits whatever skin the template drew.
 *
 * Fills its container: absolute inset when the parent is positioned (the usual room-image
 * frame), and width/height:100% + a min-height floor so it is never a zero-height sliver.
 */

/**
 * Which photo opens the page: photos[0], in EVERY template.
 *
 * ⛔ Until 2026-09-28 this took a per-template OFFSET ("three mocks of the same lead
 * must not open with the same photo"), from the days when the list was the portal's
 * raw order. The order has since become an EDITORIAL decision — the vision hero pick
 * (heroPick.ts), the operator's pin (heroOverride.ts) and, on a live site, the owner's
 * own "Nyitókép" in the tenant admin all work by putting the chosen photo FIRST. The
 * offset overrode all three: measured on a live tenant (Myrna Haus, arch-frames) the
 * owner's cover was nowhere on the page and the 2nd upload was the hero. Templates
 * differ by layout and crop, not by skipping the chosen cover.
 * Guard: scripts/cover-photo-check.mts (all templates, rendered, both sizes).
 */
export function heroPhoto(d: SiteData): Photo | undefined {
  return d.photos[0];
}

/**
 * The hero's focus point as CSS custom properties (leading `;`, or ""): `--cit-hero-fx` (photoKind.photoFocusX, the phone
 * crop) and `--cit-hero-fy` (a town hero's vertical crop, media/heroCrop.ts — the crop the picker's judge saw). The hero
 * rules read them as `object-position: var(--cit-hero-fx,50%) var(--cit-hero-fy,35%)`.
 */
export function heroFocusVars(p: Pick<Photo, "focusX" | "focusY"> | undefined): string {
  const ok = (v: unknown): v is number => typeof v === "number" && v >= 0 && v <= 100;
  return `${ok(p?.focusX) ? `;--cit-hero-fx:${Math.round(p.focusX)}%` : ""}${ok(p?.focusY) ? `;--cit-hero-fy:${Math.round(p.focusY)}%` : ""}`;
}

/**
 * The gallery's photo ORDER (owner ruling 2026-09-29, contract:
 * assets/design-refs/tenant-site/gallery-cap/): „a még nem látott képekkel induljon a
 * galéria” — the photos the page does NOT already show elsewhere come first, in the
 * owner's order; the ones already on the page follow, so the lightbox still pages
 * through every photo and none is lost.
 *
 * `elsewhere` is the markup of the page's STANDING sections (hero, story, rooms,
 * contact…) — never the <head> (JSON-LD lists every photo) and never a one-shot intro
 * animation. Derived from the markup, not from fixed indices: which photo a section
 * shows changes with the data (a room with or without its own photo, a lead with 2 or
 * 24 photos), and a hard-coded "skip #1–#4" would be wrong on both ends.
 */
/** With this many clean pictures a vehicle / person / animal shot leaves the gallery. */
export const GALLERY_CLEAN_MIN = 5;

export function galleryOrder(photos: readonly Photo[], elsewhere: string): Photo[] {
  const shown = (p: Photo): boolean => {
    const u = esc(p.url);
    return elsewhere.includes(`${u}"`) || elsewhere.includes(`${u}'`) || elsewhere.includes(`${u})`);
  };
  // EACH PICTURE ONCE (owner 2026-11-24): a photo the page already shows elsewhere — or the same
  // picture under another URL (Photo.dhash) — no longer closes the gallery; it was the repeat the
  // 11-24 test found on every gate-opening and wordmark-grow page (the hero again in the strip).
  // A stock illustration (mock only) never leads: the lodging's unseen own photos first, then it.
  const own = photos.filter((p) => !isStockPhoto(p));
  const stock = photos.filter((p) => isStockPhoto(p));
  const shownOwn = own.filter(shown);
  const unseen = own.filter((p) => !shown(p) && !shownOwn.some((q) => isSamePicture(q.dhash, p.dhash)));
  // A vehicle / person / animal shot never leads the gallery (11-26, Jaja: the strip opened on an SUV).
  // …and with ≥ 5 other pictures it leaves the gallery altogether (11-26, round 7: Alfa's silver car on
  // thumbnail 2, Pince's black dog on thumbnail 1 — the most frequent last blocker of the day).
  const clean = unseen.filter((p) => !p.notCard);
  return [...clean, ...(clean.length >= GALLERY_CLEAN_MIN ? [] : unseen.filter((p) => p.notCard)), ...stock];
}

const GPAGER_PREV = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>`;
const GPAGER_NEXT = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>`;

/**
 * Prev · „1 / N” · next — the pager of a swipeable gallery strip (contract:
 * design-refs/tenant-site/gallery-cap). Born `hidden`: only the runtime that wires it takes
 * the attribute off, so a page without JS — or rendered without the runtime at all — never
 * shows dead arrows, and the strip stays a native swipe row.
 */
export function galleryPager(d: SiteData, n: number): string {
  if (n < 2) return "";
  return `<div class="cit-gpager" data-cit-gpager hidden>
    <button type="button" data-cit-gprev aria-label="${T(d, "Előző kép")}">${GPAGER_PREV}</button>
    <span data-cit-gcount aria-live="polite">1 / ${n}</span>
    <button type="button" data-cit-gnext aria-label="${T(d, "Következő kép")}">${GPAGER_NEXT}</button>
  </div>`;
}

export function photoFill(alt: string, opts: { icon?: string; compact?: boolean } = {}): string {
  // `compact` is for small image slots (a table thumbnail): the full panel's 76px
  // icon and 170px floor would blow a 66×46 cell apart.
  const size = opts.compact ? 22 : 76;
  const svg = iconSvg(opts.icon ?? "bed").replace("<svg ", `<svg width="${size}" height="${size}" `);
  // Block fill (not absolute): fills a container that has its own height (aspect-ratio
  // frames) and floors at min-height when the container relied on the image for height —
  // robust in every template's room frame without needing a positioned parent.
  return (
    `<div class="cit-fill" role="img" aria-label="${esc(alt)}" style="` +
    `width:100%;height:100%;min-height:${opts.compact ? "0" : "170px"};` +
    `display:flex;align-items:center;justify-content:center;overflow:hidden;` +
    `background:radial-gradient(135% 120% at 18% 0%, color-mix(in srgb, var(--cit-accent) 30%, var(--cit-surface)), transparent 60%),` +
    `radial-gradient(120% 120% at 100% 100%, color-mix(in srgb, var(--cit-accent) 16%, var(--cit-surface)), transparent 55%),` +
    `var(--cit-surface);color:color-mix(in srgb, var(--cit-accent) 60%, var(--cit-ink))">` +
    `<span aria-hidden="true" style="opacity:.55;display:flex">${svg}</span>` +
    `</div>`
  );
}

// ── the room card's shared layer (rooms-card contract, assets/design-refs/tenant-site) ──
//
// The card markup lives in 12 templates and the shared fallback — thirteen places. What
// the contract adds to it (the anchor, the badge, the no-JS <details>) is written HERE,
// ONCE, and spliced in, so a fix lands in all thirteen and a new template that forgets
// to call these is caught by scripts/room-anchor-check.mts rather than shipping the old
// glued-together sentence in silence.

/** The badge's magnifier — inline SVG, never an emoji (§B / design doctrine). */
const ROOM_HINT_SVG =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
  'stroke-width="2" stroke-linecap="round" aria-hidden="true">' +
  '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/><path d="M11 8v6M8 11h6"/></svg>';

/** Every photo of a room, cover first — the one place that answers "how many?". */
export function roomPhotos(r: Room): readonly Photo[] {
  if (r.photos?.length) return r.photos;
  return r.photo ? [r.photo] : [];
}

/**
 * The always-visible badge on the room's PHOTO (contract §1).
 *
 * ⛔ Never hover-only: the first draft appeared on hover and a phone has no hover, so on
 * the device most guests use it would never have existed.
 * ⛔ Never "1 kép": one photo is not a gallery, and the badge may not promise more than
 * the popover can keep (§B.17). One photo → "Részletek".
 */
export function roomHint(d: SiteData, r: Room, opts: { compact?: boolean } = {}): string {
  const n = roomPhotos(r).length;
  if (!n) return "";
  const label = n > 1 ? T(d, "{n} kép", { n }) : T(d, "Részletek");
  // `compact` is for a table-row thumbnail (transit's picture is 50×36 on a phone):
  // a padded pill there would be clipped to a stub, which is a defect, not a badge.
  // The magnifier alone still says "there is more inside"; the label rides the title.
  const cls = opts.compact ? "cit-rmhint cit-rmhint--sm" : "cit-rmhint";
  return `<span class="${cls}" title="${esc(label)}">${ROOM_HINT_SVG}<span>${esc(label)}</span></span>`;
}

/**
 * The card's clickable shell around `inner`.
 *
 * A REAL <a> to the unit's own page when that page exists — the subpage is an SEO entry
 * point (ADR-0041/0044 §12-13) and the popover must not cost us it; the runtime merely
 * intercepts the click. Where the thin-content gate left no subpage there is nothing to
 * link to, so the shell becomes a button (the runtime gives it Enter/Space).
 */
export function roomShell(d: SiteData, r: Room, i: number, cls: string, inner: string): string {
  const n = roomPhotos(r).length;
  const attrs =
    `class="${cls} cit-room__open" data-cit-room="${i}"` +
    ` data-cit-room-name="${esc(r.name)}"` +
    (r.capacity ? ` data-cit-room-cap="${esc(r.capacity)}"` : "") +
    (r.price ? ` data-cit-room-price="${esc(r.price)}"` : "") +
    (r.wholeProperty ? ` data-cit-room-whole="1"` : "") +
    // ADR-0257: a room shown for presentation (the place is let only as one) — the
    // popover says so and books the HOUSE, not this room.
    (r.presentation ? ` data-cit-room-show="1"` : "") +
    (r.sample ? ` data-cit-room-sample="1"` : "") +
    // the source states this sample unit (a name, a count, a kind) — the render gate lets it be booked
    (r.sample && r.stated ? ` data-cit-room-stated="1"` : "") +
    // A kártya „Foglalás"-a ebből tudja meg, MELYIK egységre ugrik le.
    (r.unitId ? ` data-cit-room-unit="${esc(r.unitId)}"` : "") +
    // ⛔ NO aria-label. The shell CONTAINS the room's name and capacity, so that text
    // already IS its accessible name — an aria-label would REPLACE the richer content
    // with a shorter sentence. It also printed the name a third time in the markup,
    // which tripped the module-render guard's duplicate-room-list detector (that guard
    // counts name occurrences, and it was right to notice a third one appearing).
    // `aria-haspopup="dialog"` is what actually announces the popover.
    ` aria-haspopup="dialog"`;
  // ADR-0257 (contract whole-only ⑨): the presentation card says, in one line, that it is
  // part of the house — without it an unpriced card with no button reads as a gap.
  // It goes INTO the card's last text block when there is one (measured on aurora: appended
  // after it, the line sat outside the card's padding, flush to the edge).
  // A space card (spaceRooms) carries its one general line on the card itself — the owner wants the section „feltöltve
  // képekkel, leírással” — before the „part of the house” line.
  const part =
    (r.space && r.note ? `<span class="cit-room__note">${esc(r.note)}</span>` : "") +
    `<span class="cit-room__part">${T(d, "A ház része — a házzal együtt foglalható.")}</span>`;
  const trimmed = inner.trimEnd();
  const body = !r.presentation
    ? inner
    : trimmed.endsWith("</div>")
      ? trimmed.slice(0, -"</div>".length) + part + "</div>"
      : inner + part;
  return r.slug
    ? `<a ${attrs} href="/apartman/${esc(r.slug)}">${body}</a>`
    : `<div ${attrs} role="button" tabindex="0">${body}</div>`;
}

/**
 * The no-JS fallback AND the popover's data source (contract §3).
 *
 * Without JS this <details> opens ON the card, so nothing the popover would have shown
 * is lost. With JS the runtime reads it and REMOVES it — deliberately: a collapsed
 * <details> leaves text nodes with zero line boxes on the card, which is exactly what
 * the room-card overflow guard calls a defect, and it would be right to.
 */
export function roomDetails(d: SiteData, r: Room, i: number): string {
  const photos = roomPhotos(r).slice(1); // [0] is already the card's own image
  const desc = r.description?.trim() ?? "";
  const ams = r.amenities ?? [];
  const shots = photos.length
    ? `<ul class="cit-rmore__ph">` +
      photos
        .map(
          (p) =>
            `<li><img src="${esc(p.url)}" alt="${esc(p.alt || r.name)}" loading="lazy"></li>`,
        )
        .join("") +
      `</ul>`
    : "";
  // A teli-demó's sample parts carry the sample-block mark: the fact gate cuts them like every other sample (§B.17).
  const mark = (on: boolean | undefined): string => (on ? " data-cit-sample-block" : "");
  const descP = desc ? `<p class="cit-rmore__desc"${mark(r.sampleDesc)}>${esc(desc)}</p>` : "";
  // ⛔ ADR-0181: no heading without items. An empty "Amit ez az egység kínál" box is a
  // claim about the unit, not a layout detail. A SAMPLE unit's heading says so out loud.
  const amL = ams.length
    ? `<p class="cit-rmore__h"${mark(r.sampleKit)}>${r.sample || r.sampleKit ? T(d, "Minta-felszereltség — az éles oldalon az Ön tényleges listája kerül ide") : T(d, "Amit ez az egység kínál")}</p>` +
      `<ul class="cit-rmore__am"${mark(r.sampleKit)}>` +
      ams
        .map((a) => `<li>${a.icon ?? amenityIconSvg(a.label)}<span>${esc(a.label)}</span></li>`)
        .join("") +
      `</ul>`
    : "";
  // ⛔ A mondat csak ott, ahol a lap BE IS TUDJA TARTANI. Mérve a runtime-ban:
  // `quoteFor()` NULL-t ad ár-sor nélkül, és a `renderQuote` ilyenkor ÜRESEN hagyja a
  // dobozt — vagyis foglalás-felület vagy ár nélkül a vendég dátumot választana, és nem
  // történne semmi. Egy felirat, ami másra mutat, mint ami van, rosszabb a semminél.
  const dateNote =
    r.priceFrom && d.booking
      ? `<p class="cit-rmore__pricenote">${T(d, "A pontos ár a dátumoktól függ.")}</p>`
      : "";
  // An honest sentence beats an empty box — the guest learns WHY there is nothing here.
  // ⛔ Never on the mock (teli-demó, owner 12-03): the tenant admin's empty state is no guest demo — a filled window
  // (fullUnitRooms) keeps it out even where an untranslated line stayed out.
  const empty =
    !desc && !ams.length && !r.filled
      ? `<p class="cit-rmore__empty">${T(d, "Ehhez az egységhez még nincs leírás és felszereltség megadva.")}</p>`
      : "";
  return (
    // The index pairs it with its shell EXPLICITLY. Matching by DOM order would work
    // until one template puts the details somewhere else, and then it would pair the
    // wrong unit's amenities to a room — silently, and only for that one template.
    `<details class="cit-rmore" data-cit-roomdata="${i}">` +
    `<summary>${T(d, "Részletek")}</summary>` +
    `<div class="cit-rmore__in">${shots}${dateNote}${descP}${amL}${empty}</div>` +
    `</details>`
  );
}

/** Deterministic skin pick for a template — stable per seed (lead UUID), spread across the
 *  curated list (djb2 hash). Kills the planner monoculture without randomness (mock=live safe). */
export function pickTemplateSkin(template: ArtTemplate, seed: string): string {
  let h = 5381;
  for (let i = 0; i < seed.length; i++) h = ((h << 5) + h + seed.charCodeAt(i)) >>> 0;
  return template.skins[h % template.skins.length]!;
}

// ── Masthead lockup (owner-approved contract, 2026-08-30) ───────────────────
// assets/design-refs/engine/name-masthead/ — the property NAME must own the
// first screen of every mock: a centered editorial masthead (name → place
// subline between hairline rules → link band), NOT a tiny corner brand and NOT
// an inflated font-size. Presence comes from position, spacing and the rules.
// The template's original slim nav stays for the scrolled state only (the
// masthead scrolls away with the hero).
//
// Theming: every colour/typeface reads a --mast-* custom property with a
// token-derived default, so each template can speak its own dialect by
// overriding a handful of props in its own CSS (e.g. brutalism squares the
// rules and goes uppercase) without touching this structure.

export interface MastheadLink {
  readonly label: string;
  readonly href: string;
  /** The booking CTA — the one link that survives the mobile collapse. */
  readonly hot?: boolean;
}

export function mastheadHtml(
  d: SiteData,
  o: {
    links: readonly MastheadLink[];
    place?: string;
    /** The template carries a FIXED booking bar on a phone (its own `*-mobcta`): the
     *  masthead's link band is then dropped ≤720px — the CTA survives in the bar, and
     *  the first screen stops showing the same button three times (FK-009 V2). */
    phoneBar?: boolean;
  },
): string {
  const links = o.links
    .map(
      (l) =>
        `<a${l.hot ? ` class="cit-mast-hot"` : ""} href="${esc(l.href)}">${esc(l.label)}</a>`,
    )
    .join("");
  // Every caller passes the hero eyebrow here (`place: heroCopy.eyebrow`) — so the span
  // carries that field's hook for the preview editor (copy-hook-check measures it).
  const place = o.place
    ? `<div class="cit-mast-place"><span${copyHook("hero.eyebrow")}>${esc(o.place)}</span></div>`
    : "";
  return `<header class="cit-mast"${o.phoneBar ? " data-cit-mast-bar" : ""}>
    <a class="cit-mast-name" href="#top">${esc(d.name)}</a>
    ${place}
    ${links ? `<nav class="cit-mast-links">${links}</nav>` : ""}
  </header>`;
}

/**
 * Shared module sections under a CENTRED section heading (owner call 2026-09-07,
 * variant "C").
 *
 * WHY: `--cit-modsec-head-align:center` only centred the H2 — the content below it
 * kept the shared block's left-packed grid, so on a wide screen the row sat off to
 * the left under a centred title (measured on the owner's 1900px view: the 3 POI
 * cards left a 284px phantom column, the 2-tile amenity tail a 568px one, and the
 * price tabs 849px). The three centred templates all showed the SAME five offenders,
 * so the rules live here ONCE rather than being copy-pasted into each template.
 *
 * The split is deliberate: content cards (rooms, POI) FILL the row — they carry
 * photos and text and look starved when narrow — while the small icon tiles keep a
 * uniform width and let the ragged tail centre itself. Left-aligned templates never
 * see any of this (the selector is scoped to the calling template's body class), so
 * the other 13 render byte-identically to before.
 */
export function centredModsecCss(tpl: string): string {
  const s = `.cit-tpl-${tpl}`;
  return `
  ${s} .cit-modsec__in > .cit-modsec__note{text-align:center;max-width:640px;margin-left:auto;margin-right:auto}
  ${s} .cit-modsec__badge{text-align:center}
  ${s} .cit-modsec__grid,${s} .cit-modsec__facts{display:flex;flex-wrap:wrap;gap:12px;justify-content:center}
  ${s} .cit-modsec__grid > *,${s} .cit-modsec__facts > *{flex:1 1 260px}
  ${s} [data-cit-module="amenities"] .cit-modsec__grid > *,
  ${s} [data-cit-module="usp"] .cit-modsec__grid > *{flex:0 1 264px}
  /* justify-content matters on a phone, where the button wraps under the field and
     would otherwise sit hard left under a centred heading (measured at 390px). */
  ${s} .cit-modsec__in > form.cit-news{max-width:560px;margin-left:auto;margin-right:auto;justify-content:center}
  ${s} .cit-modsec__in .cit-rev-f{max-width:780px;margin-left:auto;margin-right:auto}
  ${s} .cit-modsec__in .cit-rvc,${s} .cit-modsec__in .cit-rvc__wr{max-width:780px;margin-left:auto;margin-right:auto}
  ${s} .cit-modsec__in .cit-rvc__intro{text-align:center}
  ${s} .cit-modsec__in .cit-price__tabs{justify-content:center}
  ${s} .cit-modsec__in .cit-price__unit table{max-width:900px;margin-left:auto;margin-right:auto}
  /* On a phone a fixed-width tile would leave a dead margin on both sides — below the
     one-column threshold every tile takes the full width again. */
  @media (max-width:620px){
    ${s} [data-cit-module="amenities"] .cit-modsec__grid > *,
    ${s} [data-cit-module="usp"] .cit-modsec__grid > *{flex:1 1 100%}}`;
}

/**
 * The slim booking band ("cta" variant of bookingSlot) as a designed CARD — contract
 * assets/design-refs/tenant-site/booking-card/ (owner ruling „A”, 2026-10-04).
 *
 * The shared band style (ENQUIRY_BAR_CSS) only reaches the legacy primitive templates;
 * the art templates that place bookingSlot() bare got an unstyled title + button glued
 * to the left edge (measured on arch-frames and tilted-gallery, 390 + 1440). The card
 * was first designed in wordmark-grow (contract wordmark-grow-b); it lives here ONCE so
 * every template that needs it draws the same card in its own skin (tokens only).
 *
 * Only the "cta" band — the enquiry bar hydrates into a mini-form and keeps the shared
 * layout. `sectionPad` is the band's own spacing, which depends on what sits around it.
 */
export function bookingCardCss(tpl: string, sectionPad: string): string {
  const s = `.cit-tpl-${tpl}`;
  return `
  ${s} .cit-enquiry--bar[data-cit-variant="cta"]{padding:${sectionPad}}
  ${s} [data-cit-variant="cta"] .cit-enquiry-bar-inner{width:min(1140px,88vw);margin-inline:auto;display:flex;
    align-items:center;justify-content:space-between;gap:24px;padding:34px 40px;border-radius:20px;
    background:var(--cit-surface);border:1px solid var(--cit-line);
    box-shadow:0 30px 64px -44px color-mix(in srgb,var(--cit-ink) 66%,transparent)}
  ${s} [data-cit-variant="cta"] .cit-enquiry-bar-title{margin:0;font-family:var(--cit-font-display);
    font-size:clamp(24px,3vw,34px);color:var(--cit-ink)}
  ${s} [data-cit-variant="cta"] .cit-btn{flex:none}
  @media(max-width:640px){${s} [data-cit-variant="cta"] .cit-enquiry-bar-inner{flex-direction:column;
    align-items:stretch;text-align:center;padding:26px 22px}
    ${s} [data-cit-variant="cta"] .cit-btn{text-align:center}}`;
}

/** Base masthead CSS. `overlay` (default) floats over a photo hero in light ink;
 *  `flow` sits in the document flow above a solid-background top in page ink. */
export function mastheadCss(mode: "overlay" | "flow" = "overlay"): string {
  const overlay = mode === "overlay";
  return `
  .cit-mast{${overlay ? "position:absolute;inset:0 0 auto 0;" : "position:relative;"}z-index:40;text-align:center;
    color:var(--mast-ink,${overlay ? "#fff" : "var(--cit-ink)"});padding:30px 24px 0}
  .cit-mast-name{display:block;padding:8px 0;margin:-8px 0;font-family:var(--mast-font,var(--cit-font-display));
    font-weight:var(--mast-weight,400);font-size:clamp(28px,3vw,40px);
    letter-spacing:var(--mast-track,.5px);line-height:1.1;color:inherit;text-decoration:none}
  .cit-mast-place{display:flex;align-items:center;justify-content:center;gap:14px;margin-top:10px}
  .cit-mast-place::before,.cit-mast-place::after{content:"";height:1px;width:min(70px,9vw);
    background:var(--mast-rule,${overlay ? "rgba(255,255,255,.4)" : "color-mix(in srgb, var(--cit-ink) 30%, transparent)"})}
  .cit-mast-place span{font-size:10.5px;letter-spacing:4.5px;text-transform:uppercase;font-weight:500;
    color:var(--mast-sub,${overlay ? "rgba(255,255,255,.75)" : "color-mix(in srgb, var(--cit-ink) 70%, transparent)"})}
  .cit-mast-links{display:flex;justify-content:center;gap:30px;align-items:center;margin:16px auto 0;
    padding:0;max-width:640px;
    border-top:1px solid var(--mast-line,${overlay ? "rgba(255,255,255,.22)" : "color-mix(in srgb, var(--cit-ink) 18%, transparent)"});
    border-bottom:1px solid var(--mast-line,${overlay ? "rgba(255,255,255,.22)" : "color-mix(in srgb, var(--cit-ink) 18%, transparent)"})}
  /* The 12px row padding moved INTO the links (guest-mobile-check, 2026-09-26): the same
     look, but the booking link's tap target is a MEASURED 44px instead of 21px — the thumb
     hits the rule lines' whole band, not a hairline of text. min-height + inline-flex, not
     padding arithmetic: 13px+line-height+13px came to 43px where a template set a tighter
     line-height (brutalism, measured by the parent session) — a rule that passes by 1px
     is a dead rule. The hot underline is a text-decoration so it stays under the letters. */
  .cit-mast-links a{color:var(--mast-linkink,${overlay ? "rgba(255,255,255,.85)" : "var(--cit-ink)"});
    text-decoration:none;font-size:11px;letter-spacing:2.5px;text-transform:uppercase;font-weight:500;transition:.25s;
    padding:0 4px;min-height:44px;display:inline-flex;align-items:center;box-sizing:border-box}
  .cit-mast-links a:hover{color:var(--mast-hover,var(--cit-accent))}
  .cit-mast-links a.cit-mast-hot{font-weight:600;text-decoration:underline;text-underline-offset:4px;text-decoration-thickness:1px;
    text-decoration-color:var(--mast-hotline,${overlay ? "color-mix(in srgb, var(--cit-accent) 40%, #fff)" : "var(--cit-accent)"})}
  /* PHONE (≤720px) — contract amendment 2026-09-26 (design-refs/engine/name-masthead/phone,
     FK-009 V2): the structure stays (name → place → band) but the band collapses to the hot
     link as a CHIP in the template's shape (--mast-chip), the air tightens, and where the
     template carries a fixed booking bar the band is dropped altogether — the CTA lives in
     the bar. Measured: 148–200px → 69–96px on the bar templates, 155 → 140 with the chip;
     the desktop lockup is byte-identical. Overlay heads also drop the hairlines so the top
     of the photo belongs to the name and the picture, not to two rules. Orientation is
     not width (a landscape phone is 844px wide and 390px high): the same compact head
     applies under 500px of height, where the desktop lockup would take 45% of the screen. */
  @media(max-width:720px),(max-height:500px){
    /* .cit-mast.cit-mast (0,2,0): the templates' own dialect rule (body.cit-tpl-x .cit-mast, 0,1,1)
       sets padding-top 34–38px and would win over a plain .cit-mast here — measured on a
       landscape phone: claymorphism 180px, scrapbook 159px, dopamine 151px with the chip. */
    .cit-mast.cit-mast{padding-top:var(--mast-pad-m,${overlay ? "18px" : "22px"})}
    .cit-mast-name{font-size:26px}
    .cit-mast-place{margin-top:6px;gap:10px}
    .cit-mast-place span{letter-spacing:3px;font-size:10px}
    ${overlay ? ".cit-mast-place::before,.cit-mast-place::after{display:none}" : ""}
    .cit-mast-links{border:0;margin-top:8px;gap:0;max-width:none}
    .cit-mast-links a:not(.cit-mast-hot){display:none}
    .cit-mast-links a.cit-mast-hot{text-decoration:none;padding:0 18px;
      border:1px solid var(--mast-line,${overlay ? "rgba(255,255,255,.4)" : "color-mix(in srgb, var(--cit-ink) 30%, transparent)"});
      border-radius:var(--mast-chip,999px)}
  }
  /* The band is dropped ONLY where the template's fixed booking bar is actually shown — the
     bars live behind max-width:700px, so on a landscape phone (844 wide, 390 high) the
     compact CHIP stays: measured 2026-09-26, tying this to max-height too left 12 templates
     with no booking CTA on the landscape first screen. */
  @media(max-width:700px){
    .cit-mast[data-cit-mast-bar] .cit-mast-links{display:none}
  }
  /* landscape phone (390px high): the chip stays, the name steps down a size so the lockup
     holds ≤150px even where the template pads the head (measured 114–180 → ≤150) */
  @media(max-height:500px) and (min-width:701px){
    .cit-mast-name{font-size:22px}
    .cit-mast-links{margin-top:6px}
  }`;
}

/**
 * The fixed PHONE booking bar's left cell — the real Google rating (or the name) next to
 * the "Foglalás" button. ONE structure for every template (FK-009, 2026-09-26): the value
 * big with the star, the label small on ONE line with an ellipsis. The old inline
 * "<b>4,3</b> · Google-értékelés · 30 vélemény" wrapped to 2–3 lines at 390px (transit: a
 * 99px bar), and 12 templates each carried their own copy of it. The template's own
 * `.x-mobcta span` colour/size rules still dress the outer span; MOBCTA_CSS only fixes
 * the geometry.
 */
export function mobCtaStat(d: SiteData, stat?: { value: string; label: string } | null): string {
  return stat
    ? `<span class="cit-mobcta__t"><b>${esc(stat.value)} ${starIcon()}</b><small>${esc(stat.label)}</small></span>`
    : `<span class="cit-mobcta__t"><b>${esc(d.name)}</b></span>`;
}
export const MOBCTA_CSS = `
  .cit-mobcta__t{display:flex;flex-direction:column;min-width:0;line-height:1.25;gap:1px}
  .cit-mobcta__t b{font-size:17px;display:inline-flex;align-items:center;gap:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .cit-mobcta__t b svg{width:14px;height:14px;flex:none}
  .cit-mobcta__t small{font-size:12px;opacity:.8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:0;text-transform:none;font-family:var(--cit-font-body)}`;

/**
 * HERO TITLE FIT — the hero <h1> is the lead's UNIQUE sentence (8–12 words, 50–80 chars),
 * but every template sized it with a width-only clamp (`clamp(42px,7vw,86px)`), tuned for
 * a 3-word name. On a laptop with OS scaling (1920×1080 at 150% = a ~1320×570 CSS
 * viewport) the width term maxes out while the height is tiny: dark-luxury's 5-line title
 * rose above its 100vh hero into the masthead, horizontal's 8 lines left the viewport,
 * transit/brutalism filled the whole fold (owner, 2026-09-30: "a szöveg kinyírja az oldalt").
 *
 * ONE rule for every template: the length band of the title (s ≤ 28 · m ≤ 48 · l ≤ 72 ·
 * xl > 72 visible chars) sets a HEIGHT-bound ceiling, `--cit-hero-cap`, and each template's own
 * clamp is wrapped as `min(<own clamp>, var(--cit-hero-cap, 999px))`. The ceiling only
 * bites on short viewports — at 1920×1080 a long title keeps ~81px. The short bands (s, m)
 * are loose on purpose: the 28 older live mocks carry 20–41 character titles that fit their
 * 2–3 rows at 95px on the same laptop, and a tighter cap only shrank what was not broken. A long sentence also
 * gets a width term (9vw) that only a phone reaches: 42px stacked it into 6 rows at 390px,
 * 35px keeps it at ~4–5; shorter titles keep the template's own mobile size. The px floor
 * keeps a landscape phone legible (the templates' own max-height:500px rules still apply
 * underneath).
 *
 * A template that narrows its title to a few `ch` (dark-luxury 14ch, parallax/cinematic
 * 16ch) reads `max-width:var(--cit-hero-measure, <own>)`: a long sentence gets 22ch, so it
 * shrinks in lines instead of stacking 3-word rows up into the overlay masthead.
 */
export function heroFit(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const n = flat.length;
  // LONGEST WORD (owner 2026-11-24, „BALATONBOGLÁRO / N”): an uppercase display word of 15+
  // letters did not fit a phone line at the band's size; the browser cut or broke it mid-word.
  // The word's length now sets a WIDTH ceiling too, so the whole word always fits one line.
  const word = Math.max(0, ...flat.split(" ").map((w) => w.replace(/[^\p{L}\p{N}]/gu, "").length));
  const w = word >= HERO_WORD_MIN ? ` data-cit-hero-word="${Math.min(word, HERO_WORD_MAX)}"` : "";
  return `data-cit-hero-fit="${n <= 28 ? "s" : n <= 48 ? "m" : n <= 72 ? "l" : "xl"}"${w}`;
}
/**
 * The same width cap and floor for a MIXED-CASE display title (Névből növő: „Magánszálláshely”, ADR-0505 ⑳): a lowercase
 * serif letter measures ~.50–.58em, .62em leaves room for accents and bold. Inline, so it needs no stylesheet. The attribute
 * comes with its leading space (`<h1${heroWordFit(name)}>`): a short name leaves the tag untouched.
 */
export function heroWordFit(text: string): string {
  const word = Math.max(0, ...text.replace(/\s+/g, " ").trim().split(" ").map((w) => w.replace(/[^\p{L}\p{N}]/gu, "").length));
  if (word < HERO_WORD_MIN) return "";
  const n = Math.min(word, HERO_WORD_MAX);
  return ` style="--cit-hero-wcap:calc((100vw - 56px) / ${(n * 0.62).toFixed(2)});--cit-hero-wmeasure:${(n * 0.62 + 0.6).toFixed(2)}em"`;
}
/** Words shorter than this fit a phone line at every band's size; longer ones get a width cap. */
const HERO_WORD_MIN = 10;
const HERO_WORD_MAX = 30;
/**
 * The width cap of a long word: (phone width − 56px side padding) / (letters × .78em) — .78em is a
 * wide uppercase display letter (Playfair / Fraunces caps measured ~.70–.76em). `min()` with the
 * band's own cap, so on a laptop the word cap (100vw-based) never bites.
 */
const HERO_WORD_CSS = Array.from(
  { length: HERO_WORD_MAX - HERO_WORD_MIN + 1 },
  // …and a WIDTH FLOOR for the title box (ADR-0505 ⑳, 11-27: „Balatonszárszón,” broke at 18 px — the fitter shrank the
  // font, but the box was `16ch`, which shrinks with it; the word never fitted). In em, so it follows any font size.
  (_, i) => `h1[data-cit-hero-word="${HERO_WORD_MIN + i}"]{--cit-hero-wcap:calc((100vw - 56px) / ${((HERO_WORD_MIN + i) * 0.78).toFixed(2)});--cit-hero-wmeasure:${((HERO_WORD_MIN + i) * 0.78 + 0.6).toFixed(2)}em}`,
).join("\n  ");
export const HERO_FIT_CSS = `
  h1[data-cit-hero-fit="s"]{--cit-hero-cap:min(max(34px,16vh),var(--cit-hero-wcap,999px))}
  h1[data-cit-hero-fit="m"]{--cit-hero-cap:min(max(30px,12vh),var(--cit-hero-wcap,999px))}
  h1[data-cit-hero-fit="l"]{--cit-hero-cap:min(max(28px,7.5vh),max(30px,9vw),var(--cit-hero-wcap,999px));--cit-hero-measure:22ch}
  h1[data-cit-hero-fit="xl"]{--cit-hero-cap:min(max(26px,6vh),max(28px,8vw),var(--cit-hero-wcap,999px));--cit-hero-measure:24ch}
  ${HERO_WORD_CSS}`;

/**
 * NEMZETKÖZI C: a unit TYPE (roomNames.ts TYPES, Hungarian source) in the page language — one
 * literal T() per type so the catalogue (and Bábel) sees every key.
 */
export function roomTypeName(d: Pick<SiteData, "lang">, hungarianType: string): string {
  switch (hungarianType) {
    case "lakosztály": return T(d, "Lakosztály"); // i18n-exempt: the case key is roomNames.ts TYPES data, the label is T()
    case "stúdió": return T(d, "Stúdió"); // i18n-exempt: the case key is roomNames.ts TYPES data, the label is T()
    case "apartman": return T(d, "Apartman"); // i18n-exempt: the case key is roomNames.ts TYPES data, the label is T()
    case "nyaraló": return T(d, "Nyaraló"); // i18n-exempt: the case key is roomNames.ts TYPES data, the label is T()
    case "ház": return T(d, "Ház"); // i18n-exempt: the case key is roomNames.ts TYPES data, the label is T()
    case "bungaló": return T(d, "Bungaló"); // i18n-exempt: the case key is roomNames.ts TYPES data, the label is T()
    case "hálóterem": return T(d, "Hálóterem"); // i18n-exempt: the case key is roomNames.ts TYPES data, the label is T()
    case "ikerszoba": return T(d, "Ikerszoba"); // i18n-exempt: the case key is roomNames.ts TYPES data, the label is T()
    case "kétszemélyes szoba": return T(d, "Kétszemélyes szoba"); // i18n-exempt: the case key is roomNames.ts TYPES data, the label is T()
    case "háromszemélyes szoba": return T(d, "Háromszemélyes szoba"); // i18n-exempt: the case key is roomNames.ts TYPES data, the label is T()
    case "négyszemélyes szoba": return T(d, "Négyszemélyes szoba"); // i18n-exempt: the case key is roomNames.ts TYPES data, the label is T()
    case "egyszemélyes szoba": return T(d, "Egyszemélyes szoba"); // i18n-exempt: the case key is roomNames.ts TYPES data, the label is T()
    case "családi szoba": return T(d, "Családi szoba"); // i18n-exempt: the case key is roomNames.ts TYPES data, the label is T()
    default: return T(d, "Szoba");
  }
}
