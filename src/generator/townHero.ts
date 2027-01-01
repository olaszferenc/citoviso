// The TOWN's pictures on the mock of a lead with no or few own photos (owner 2026-11-25, approved
// plan assets/design-refs/console/kepnelkuli-hero/ ⑨, ADR-0479). The generator's one call.
//
//   · 0 own photos → the town's hero (shared out among the town's e-mail leads) + 4–6 local pictures;
//   · 1–4 own photos → the own photos first, each once; the own first photo stays the hero only when
//     the local classifier sees the lodging from OUTSIDE or its view and it is ≥ 1200 px — else the
//     town's hero opens the page. The local pictures join the gallery either way;
//   · ≥ 5 own photos → nothing (the caller does not ask).
// ⛔ No gathering here: the chain picks the town (scripts/town-photo-gather.mts), only for e-mail leads; the
// generator reads the finished set (coordinator 2026-11-26).

import type { TownPhoto } from "../engine/recipe.js";
import { leadSendable, liveTownHeroUses, townHeroBan, TOWN_HERO_LIVE_MAX } from "./baseHeroCap.js";
import { refusedHeroKeysOf } from "./photoCurate.js";
import { pictureFileKey } from "../outreach/refusedHero.js";
import { ownHeroViewWhy } from "../media/ownHeroFit.js";
import { classifyPhotoUrl, passesOwnHeroBar, peopleMass, PEOPLE_OFF_PAGE, photoOverlayLabels } from "../media/photoKind.js";
import { isCurrentPick, leadSlotInTown, readTownPhotoSet, shareTownSet } from "../media/townPhotoSet.js";
import type { TownStyle } from "../media/townPick.js";

/** An own first photo opens the page only when it passes the opening bar (photoKind.passesOwnHeroBar) and has at least this long edge. */
const OWN_HERO_MIN_PX = 1200;

/**
 * Does a few-photo lead's own first photo keep the opening over the town's picture? The opening bar (photoKind.ownHeroBarWhy,
 * owner 11-30 Galagonya — the one rule the generator, the refresh and the render gate read), at least OWN_HERO_MIN_PX on its
 * long edge, and the hero views as the guest sees them (media/ownHeroFit, owner 12-01: a portrait strip, a scene flaw, a
 * cable). Read by townPhotosForMock and by the own-opening restore sweep (mockRefresh.markOwnHeroRestorePlans).
 */
export async function ownHeroKeepsOpening(url: string): Promise<boolean> {
  const v = await classifyPhotoUrl(url).catch(() => null);
  if (!(v && passesOwnHeroBar(v) && (v.quality?.long ?? 0) >= OWN_HERO_MIN_PX)) return false;
  return (await ownHeroViewWhy(url).catch(() => null)) === null;
}

export interface TownPhotosForMock {
  /** The page's hero when it is the town's picture; null = the own first photo stays the hero (or none). */
  readonly hero: TownPhoto | null;
  readonly gallery: readonly TownPhoto[];
  readonly style: TownStyle | null;
}

export async function townPhotosForMock(input: {
  readonly leadId: string;
  readonly city: string | null | undefined;
  readonly country: string | null | undefined;
  readonly lat: number | null | undefined;
  readonly lon: number | null | undefined;
  readonly email: string | null | undefined;
  readonly ownPhotos: readonly { readonly url: string }[];
}): Promise<TownPhotosForMock | null> {
  const city = (input.city ?? "").trim();
  const country = (input.country ?? "").trim().toUpperCase();
  if (!city || !country) return null;
  const hasEmail = Boolean((input.email ?? "").trim());
  const lat = Number(input.lat);
  const lon = Number(input.lon);
  // READ ONLY (coordinator 2026-11-26, decision „a”): the town's pictures are picked by the chain on the box that has
  // the subscription judge (scripts/town-photo-gather.mts, after the contact finder, before the main plan) and written
  // to town_photo_set; the generator only reads a finished, current set. None yet → no town pictures: the lead waits
  // for the chain (the send gates hold a page without a judged hero), the generation never fails on it.
  void hasEmail;
  void lat;
  void lon;
  let set = null;
  try {
    set = await readTownPhotoSet(country, city);
  } catch (e) {
    console.warn(`  ↳ a település képtára nem olvasható (${city}): ${(e as Error).message}`); // i18n-exempt: operator log
    return null;
  }
  if (!set || !isCurrentPick(set)) return null;
  // No good picture of the town, but its STYLE is known (sea coast, mountains…): the base hero's landscape reads it
  // (stock.landscapeCategory, owner 2026-11-29 „ha nincs jó település kép legyen valami alap hero”, ADR-0519).
  if (!set.heroes.length && !set.gallery.length) return { hero: null, gallery: [], style: set.style };
  // THE LETTERING RULE ON THE TOWN'S PICTURES TOO (11-29, Villa Naranca: „Samsung 64 MP Camera · Marko Galić” on two
  // Wikimedia pictures, the gallery's first large photo): a picture with a camera watermark or painted labels
  // (photoKind.photoOverlayLabels — the reader the lodging's own photos pass) leaves the set before it is shared.
  // …and a PERSON as the main subject (the render gate's own rule, photoKind.peopleMass ≥ PEOPLE_OFF_PAGE — blind run 11-29,
  // base hero: 3 of 60 plans failed the gate on a local gallery picture of people; the generator now leaves it out first).
  const lettered = async (u: string): Promise<boolean> => (await photoOverlayLabels(u).catch(() => [] as string[])).length > 0;
  const person = async (u: string): Promise<boolean> => {
    const v = await classifyPhotoUrl(u).catch(() => null);
    return v != null && peopleMass(v) >= PEOPLE_OFF_PAGE;
  };
  const offPage = async (u: string): Promise<boolean> => (await lettered(u)) || (await person(u));
  // the owner's refused opening pictures of this lead (ADR-0561): a town picture he refused never opens its page again — it
  // may stay in the gallery; the town's next judged hero opens (12-09: the refresh re-picked the refused Kis-Balaton view)
  const refusedKeys = await refusedHeroKeysOf(input.leadId);
  const refused = (u: string): boolean => refusedKeys.has(pictureFileKey(u));
  const heroes = [];
  for (const h of set.heroes) if (!refused(h.url) && !(await offPage(h.url))) heroes.push(h);
  const galleryPicks = [];
  for (const g of set.gallery) if (!(await offPage(g.url))) galleryPicks.push(g);
  set = { ...set, heroes, gallery: galleryPicks };
  if (!set.heroes.length && !set.gallery.length) return { hero: null, gallery: [], style: set.style };
  const slot = await leadSlotInTown(input.leadId, country, city);
  // THE TOWN PICTURE'S CEILING (coordinator 12-06, QA-3 — Komiža: 6 plans on one aerial view): a hero already opening
  // TOWN_HERO_LIVE_MAX other leads' live plans is passed over for the town's next excellent one; none left → no town hero
  // (the landscape unit's library picture, else the lead waits). No reading (a DB hiccup) → no ban this render; the stored-plan
  // sweep (baseHeroCap.markTownHeroPlans) meets it afterwards.
  const uses = await liveTownHeroUses().catch(() => null);
  // …a lead whose address may go out is not kept off by leads below the source floor (baseHeroCap.countsAgainst, 2027-01-01)
  const shared = shareTownSet(set, slot, 6, uses ? townHeroBan(uses, input.leadId, TOWN_HERO_LIVE_MAX, await leadSendable(input.leadId)) : new Set());

  const first = input.ownPhotos[0];
  const ownHeroStays = first && !refused(first.url) ? await ownHeroKeepsOpening(first.url) : false;
  if (ownHeroStays || !shared.hero) {
    // The own photo opens the page: the town's hero joins the local gallery instead (still once).
    const gallery = [...(shared.hero ? [shared.hero] : []), ...shared.gallery].slice(0, 6);
    return { hero: null, gallery, style: set.style };
  }
  return { hero: shared.hero, gallery: shared.gallery, style: set.style };
}
