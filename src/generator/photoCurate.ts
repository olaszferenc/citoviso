// THE MOCK'S PHOTO SET, CURATED ONCE — the same steps for the generator, the photo-fix rerender
// and the land/deploy fixture check (2026-11-24), so what the check tests is what a lead gets:
//   ① republished copies of one picture dropped (photoHash.fingerprintAndDedupe)
//   ② pictures that are not the lodging dropped (media/photoKind.ts — local, no API)
//   ③ the best hero first (photoKind.withBestHeroFirst): never a bathroom, kitchen or banner
//   ④ then the showcase photos, the kitchen/bathroom ones last (photoKind.withShowcaseFirst): the
//      wordmark-grow intro cycles photos 2–5 in its big frame and gate-opening takes its leaf from
//      the front, so a bathtub there opens the page just as a bathtub hero would (11-24);
//      every photo carries the positive slot marks okOpening / okBand / okContact (11-27) — the
//      render gate's own predicates (photoKind fitsOpening / fitsBand / fitsContact), so a slot the
//      generator fills is a slot the gate passes

import { ownHeroViewWhy } from "../media/ownHeroFit.js";
import { appealRank, heroAppeal } from "../media/heroAppeal.js";
import { heroScore, ownHeroBarWhy, passesOwnHeroBar, bandScore, classifyPhotoUrl, fitsBand, fitsContact, fitsHero, fitsOpening, NOT_CARD_MASS, notCardMass, photoFocusX, isOffPagePhoto, isShowcase, withBestHeroFirst, withLetters, withShowcaseFirst, photoTextWhy, type PhotoKind } from "../media/photoKind.js";
import { fingerprintAndDedupe } from "./photoHash.js";
import { ownLetterPhotoUrls } from "../replies/ownLetterImage.js";
import { deadPhotoUrls } from "./photoAlive.js";
import { detectPhotoObjects, type DetectedObject, showsBathroomFixture, showsBed, showsPerson, showsSittingArea, showsVehicleOrAnimal } from "../media/photoObjects.js";
import { applyHeroPin } from "./heroOverride.js";
import { crossLeadPhotos, crossLeadWhy } from "./crossLeadPhoto.js";
import { foreignSignOfUrl } from "../media/foreignSign.js";
import { ownerRefusedHeroes, ownerRefusedPhotos, ownerRefusedSharedHeroes, pictureFileKey } from "../outreach/refusedHero.js";

export interface CuratedPhotos<T> {
  readonly photos: T[];
  /** File names + reasons, for the operator log. */
  readonly duplicates: string[];
  readonly offPage: string[];
  readonly heroMoved: boolean;
  /**
   * No own photo passes the opening bar (photoKind.ownHeroBarWhy — owner 11-30, Galagonya): the town's picture or the
   * base hero opens the page; the own photos stay for the gallery and the rooms. Only meaningful with photos.
   */
  readonly heroBelowBar: boolean;
  /** Why the first own photo is below the bar (operator log), or null. */
  readonly heroBarWhy: string | null;
  /**
   * The photos another lead's source carries too (crossLeadPhoto.ts, QA-3 12-06): URL → the other lead. Never the hero,
   * never a slot; the gallery may keep them. Empty without `leadId`.
   */
  readonly crossLead: ReadonlyMap<string, string>;
}

/**
 * A photo's slot marks (11-27) — each the render gate's OWN predicate (photoKind fitsOpening / fitsBand /
 * fitsContact), narrowed by what only the generator sees: the object detector's vehicle / animal (11-26: Jaja's
 * SUV, Pince's dog, Zalabéri's blue car). Stricter than the gate, never looser — scripts/qa-review-check.mts proves
 * it. No verdict (v null) → every mark false.
 */
export function slotMarks(v: PhotoKind | null, objs: readonly DetectedObject[] | null): { okOpening: boolean; okBand: boolean; okContact: boolean; notCard: boolean } {
  const vehicleSeen = objs != null && showsVehicleOrAnimal(objs);
  const notCard = (v != null && notCardMass(v) >= NOT_CARD_MASS) || vehicleSeen;
  return {
    okOpening: fitsOpening(v),
    // …nor a band / the gate leaf with a car, a dog or a person in it (11-26, round 4: Pince's band, Alfa's feature)
    okBand: fitsBand(v) && !notCard,
    okContact: fitsContact(v) && !notCard,
    notCard,
  };
}

const fileOf = (u: string): string => u.split(/[?#]/)[0]!.split("/").pop() ?? u;

/**
 * The file keys of the pictures that may not open this lead's page: the owner's refusals for this lead
 * (refusedHero.ownerRefusedHeroes) AND the shared pictures he refused on any lead (refusedHero.ownerRefusedSharedHeroes — a town
 * picture refused on one lead opens no lead). The render gate fails a page opening on either (mockRenderGate.refusedHeroFinding);
 * the picker must leave out the same set. 12-29, measured on prod: with only the lead's own refusals here, ~40 plans whose town
 * picture the owner refused on a neighbour were re-picked onto that picture again, failed the gate again, and took a ladder place
 * in every firing (84 re-renders each in 15 h). None on a read error.
 */
export async function refusedHeroKeysOf(leadId: string): Promise<Set<string>> {
  const [own, shared] = await Promise.all([
    ownerRefusedHeroes(leadId).catch(() => new Map<string, string>()),
    ownerRefusedSharedHeroes().catch(() => new Map<string, string>()),
  ]);
  return new Set([...own.keys(), ...shared.keys()]);
}

export async function curateMockPhotos<T extends { url: string }>(
  input: readonly T[],
  /** The quality colleague's hero choice (lead_hero_override, owner 2026-11-25: „wow-hatás”) — it wins. */
  opts: {
    readonly pinnedUrl?: string | null;
    /** The lead the photos belong to: its photos another lead's source carries too lose the hero and every slot (QA-3). */
    readonly leadId?: string | null;
    /** The lead's name: a photo whose lettering is another business's (foreignSign.ts) never opens the page. Unset → not looked at. */
    readonly leadName?: string | null;
  } = {},
): Promise<CuratedPhotos<T & { dhash?: string }>> {
  // A DEAD PHOTO NEVER REACHES A SLOT (11-29, Bodzavirág: 6 empty gallery frames, the portal had taken them down):
  // 404 / 410 / an HTML page instead of the picture — out before anything is picked (photoAlive.ts).
  const dead = new Set(await deadPhotoUrls(input.map((p) => p.url)).catch(() => [] as string[]));
  // …nor a picture the owner refused in a „Többi kép” mark of this lead (refusedHero.ownerRefusedPhotos, 12-09)
  const ownerGone = new Set<string>();
  if (opts.leadId) {
    const gone = await ownerRefusedPhotos(opts.leadId).catch(() => new Set<string>());
    for (const p of input) if (gone.has(pictureFileKey(p.url))) ownerGone.add(p.url), dead.add(p.url);
  }
  const dd = await fingerprintAndDedupe(dead.size ? input.filter((p) => !dead.has(p.url)) : input);
  // OUR OWN LETTER PICTURE NEVER OPENS THE PAGE, NOR TAKES A SLOT (brief sajat-kep-visszajon, owner 12-28 „wtf”): a photo
  // that is the screenshot of this lead's plan we mailed it (quoted back in its reply — replies/ownLetterImage.ts: name,
  // bytes or pixels) leaves before anything is picked; the next candidate opens.
  if (opts.leadId && dd.photos.length) {
    const ownLetter = await ownLetterPhotoUrls(opts.leadId, dd.photos).catch(() => new Set<string>());
    for (let i = dd.photos.length - 1; i >= 0; i--) if (ownLetter.has(dd.photos[i]!.url)) dd.photos.splice(i, 1);
  }
  // THE SAME PHOTO IN ANOTHER LEAD'S SOURCE (QA-3, 12-06 — crossLeadPhoto.ts): attribution doubtful → no hero, no slot.
  const cross = opts.leadId ? await crossLeadPhotos(opts.leadId, dd.photos).catch(() => new Map<string, string>()) : new Map<string, string>();
  // THE OWNER'S REFUSED OPENING PICTURE (ADR-0561 — measured on prod 12-09: 58 marked leads held „kimerült — a tulaj „Rossz
  // főkép”-nek jelölte”, because the generator and the refresh put the refused picture back on top and the retry spent its
  // tries on it): a photo the owner refused as this lead's opening never becomes a hero candidate here, whatever the
  // machine thinks of it; it may stay in the gallery. Still first (no other candidate) → below the bar: town / base hero.
  const refusedKeys = opts.leadId ? await refusedHeroKeysOf(opts.leadId) : new Set<string>();
  const refused = (url: string): boolean => refusedKeys.size > 0 && refusedKeys.has(pictureFileKey(url));
  const judged = await Promise.all(dd.photos.map((p) => classifyPhotoUrl(p.url)));
  // ㉒ LETTERING ON EVERY PHOTO (11-29, until then the hero only — the band picker put the labelled photo back): the camera
  // watermark and painted labels (photoKind.withLetters, the gate's own read) attached to the verdict, so isOffPagePhoto
  // — every slot predicate and the gallery cut — sees them. One at a time (one OCR worker), cached per URL.
  const kinds: (PhotoKind | null)[] = [];
  for (const [i, v] of judged.entries()) kinds.push(await withLetters(v, dd.photos[i]!.url));
  // The object detector sees the DETAILS the whole-image classifier misses (11-26): a WC, a washbasin, a person.
  const objects = await Promise.all(dd.photos.map((p) => detectPhotoObjects(p.url).catch(() => null)));
  const mass = (i: number, labels: readonly string[]): number => labels.reduce((a, l) => a + (kinds[i]?.probs?.[l] ?? 0), 0);
  const detailOff = (i: number): boolean => {
    const o = objects[i];
    if (!o) return false;
    return showsPerson(o) || showsBathroomFixture(o, mass(i, ["a bathroom with a shower", "a toilet"]), mass(i, ["a kitchen", "a small kitchenette"]));
  };
  // THE HERO FIRST, THEN THE OFF-PAGE CUT (11-27): the off-page exemption („a sight may open the page”) belongs to
  // the FINAL hero. Until then it went to the ORIGINAL first photo before the hero swap — a church that lost the
  // hero place stayed on the page and filled the contact picture, which the render gate then refused.
  // Hero candidates: no person / WC detail (the object detector), the hero no-gos of photoKind (fitsHero).
  // (a snowy / night / people shot is off the page even as the hero: never a candidate)
  const heroKinds = dd.photos.map((p, i) => (detailOff(i) || cross.has(p.url) || refused(p.url) || isOffPagePhoto(kinds[i] ?? null, true) ? null : kinds[i] ?? null));
  const machine = withBestHeroFirst(dd.photos, heroKinds);
  // The colleague's pick wins — only when it passes the gate's hero rule (fitsHero: sized for the moving cover
  // 11-26 Badacsony, no person / vehicle, not dark, not a kitchen / bathroom); else the machine's hero stands.
  const pinnedAt = opts.pinnedUrl ? dd.photos.findIndex((p) => p.url === opts.pinnedUrl) : -1;
  const pinned = pinnedAt >= 0 && fitsHero(heroKinds[pinnedAt] ?? null) ? applyHeroPin(machine, opts.pinnedUrl!) : machine;
  // THE OPENING BAR (owner 11-30, Galagonya): when the chosen first photo is below it but another own photo passes, the
  // best passing one (heroScore) opens the page — a room never opens it while an outside view could. None passes →
  // heroBelowBar: the ladder (town picture → base hero) takes the opening, the photos stay on the page.
  const kindAt = (p: T): PhotoKind | null => heroKinds[dd.photos.indexOf(p)] ?? null;
  // …AND AS THE GUEST SEES IT (owner 12-01, ADR-0534 — Hostel Cool, Postira, Arbanasic, Tino Pučišća): the bar's photo must
  // also pass the hero views (media/ownHeroFit.ownHeroViewWhy: no portrait strip, no scene flaw, no cable). The best photo
  // (heroScore) passing both opens the page; looked at in that order and only until one passes (cached per URL).
  const viewWhy = new Map<string, string | null>();
  // …AND NO OTHER BUSINESS'S SIGN ON IT (quality coordinator 12-07 — a restaurant's, shop's, bank's lettering or another
  // lodging's name across it: media/foreignSign.ts, the scene text read once per URL, judged against the lead's name)
  const signWhy = new Map<string, string | null>();
  const signOf = async (url: string): Promise<string | null> => {
    if (opts.leadName == null) return null;
    if (!signWhy.has(url)) signWhy.set(url, await foreignSignOfUrl(url, opts.leadName).catch(() => null));
    return signWhy.get(url)!;
  };
  const passesAll = async (p: T): Promise<boolean> => {
    if (refused(p.url) || !passesOwnHeroBar(kindAt(p))) return false;
    if (!viewWhy.has(p.url)) viewWhy.set(p.url, await ownHeroViewWhy(p.url).catch(() => null));
    if (viewWhy.get(p.url) !== null) return false;
    return (await signOf(p.url)) === null;
  };
  // THE MOST INVITING ONE OPENS (owner 12-02, 24 „Rossz főkép” marks: „nagyon gagyi lett a főkép” — a street facade, a
  // side wall over a lawn, an overgrown garden corner opened while a sunny terrace waited): the machine's photos passing
  // the bar are ranked by their appeal (media/heroAppeal: the aesthetic score + the inviting-scene mass), not by the
  // portal's order or the label mass; the first one passing every rule (passesAll, which includes the appeal bar) opens.
  // The colleague's pin stays first when it passes. No appeal measured (no model) → heroScore, as before.
  const colleaguePin = pinned !== machine;
  const rank = new Map<string, number>();
  const rankOf = async (p: T): Promise<number> => {
    if (!rank.has(p.url)) {
      const a = await heroAppeal(p.url).catch(() => null);
      rank.set(p.url, a ? appealRank(a) : heroScore(kindAt(p)!));
    }
    return rank.get(p.url)!;
  };
  let heroFirst = pinned;
  if (pinned[0] && !(colleaguePin && (await passesAll(pinned[0])))) {
    const bar = pinned.filter((p) => (!colleaguePin || p !== pinned[0]) && passesOwnHeroBar(kindAt(p)));
    for (const p of bar) await rankOf(p);
    const byAppeal = [...bar].sort((a, b) => rank.get(b.url)! - rank.get(a.url)!);
    for (const p of byAppeal) {
      if (await passesAll(p)) {
        heroFirst = [p, ...pinned.filter((x) => x !== p)];
        break;
      }
    }
  }
  const idxOf = new Map(dd.photos.map((p, i) => [p, i] as const));
  const kept = heroFirst.filter((p, at) => {
    const i = idxOf.get(p)!;
    return !isOffPagePhoto(kinds[i] ?? null, at === 0) && !detailOff(i);
  });
  const keep = kept.map((p) => idxOf.get(p)!);
  const objOf = new Map(dd.photos.map((p, i) => [p, objects[i] ?? null] as const));
  /** The hero verdict of a photo of the set (null: off-page detail / no verdict) — the bar's input. */
  const heroOf = (p: { url: string }): PhotoKind | null => heroKinds[dd.photos.findIndex((x) => x.url === p.url)] ?? null;
  /** The classifier's verdict of a photo of the set, by URL (null: no model / unreadable — no claim). */
  const verdictOf = (p: { url: string }): PhotoKind | null => kinds[dd.photos.findIndex((x) => x.url === p.url)] ?? null;
  const kindOf = (p: T & { dhash?: string }) => kinds[idxOf.get(p) ?? -1] ?? null;
  const ordered = withShowcaseFirst(kept, kept.map(kindOf)).map((p) => {
    // POSITIVE slot marks (11-27), each from the render gate's own predicate (photoKind fitsOpening / fitsBand /
    // fitsContact): a photo fills a slot only when the gate will pass it there. No verdict → false (no slot).
    const v = kindOf(p);
    // Band fitness (bandScore): the bands and the gate leaf take the highest scorers.
    const bs = v != null ? bandScore(v) : undefined;
    // A feature card shows the PLACE: no vehicle, person or animal (11-26: Jaja's „Balatoni panoráma” card
    // was a blue SUV with its number plate; Gyékényes a fisherman).
    const pr = v?.probs ?? {};
    // A real bedroom for the room cards (11-26: plan 2's „Szálláslehetőség” card showed a bed icon while the
    // gallery had the twin room): the local classifier's best label, clearly a bedroom and showcase-fit.
    const bedroomClip = v != null && v.label === "a bedroom with a bed" && (pr["a bedroom with a bed"] ?? 0) >= 0.35 && isShowcase(v);
    const objs = objOf.get(p as never) ?? null;
    // …and a photo another lead's source carries too fills no slot at all (QA-3): the gallery's end, like a vehicle shot
    const { okOpening, okBand, okContact, notCard } = cross.has(p.url) ? { okOpening: false, okBand: false, okContact: false, notCard: true } : slotMarks(v, objs);
    // a sofa / armchairs (the lone card's picture when there is no bed — never a corridor, BaBo 11-26)
    // …INDOOR only (11-26: a garden sofa and a swing passed): the classifier's best label is a room
    const lounge = objs != null && showsSittingArea(objs) && v != null && isShowcase(v) && ["a living room", "a hotel room interior", "a bedroom with a bed"].includes(v.label);
    const bedSeen = objs != null && showsBed(objs) && v != null && isShowcase(v);
    const bedroom = bedroomClip || bedSeen;
    const { backstage: _old, notBand: _oldBand, bandScore: _oldScore, notCard: _oldCard, kindLabel: _oldLabel, lounge: _oldLounge, okOpening: _oo, okBand: _ob, okContact: _oc, ...rest } = p as typeof p & { backstage?: boolean; notBand?: boolean; bandScore?: number; notCard?: boolean; kindLabel?: string; lounge?: boolean; okOpening?: boolean; okBand?: boolean; okContact?: boolean };
    return { ...rest, okOpening, okBand, okContact, ...(bs ? { bandScore: bs } : {}), ...(notCard ? { notCard: true } : {}), ...(bedroom && !(rest as { bedroom?: boolean }).bedroom ? { bedroom: true } : {}), ...(v ? { kindLabel: v.label } : {}), ...(lounge ? { lounge: true } : {}) } as T & { dhash?: string };
  });
  // A vehicle / person / animal shot goes to the END of the set (11-26, quality colleague: Jaja's gallery
  // OPENED on the blue SUV) — it may stay in the gallery, never lead it. The hero (index 0) stays put.
  const curated: typeof ordered = ordered.length > 1
    ? [ordered[0]!, ...ordered.slice(1).filter((p) => !(p as { notCard?: boolean }).notCard), ...ordered.slice(1).filter((p) => (p as { notCard?: boolean }).notCard)]
    : ordered;
  // The hero's portrait-crop focus point (11-26): the phone shows the photo's busiest column window.
  if (curated[0]) {
    const { focusX: _oldFx, ...h } = curated[0] as typeof curated[0] & { focusX?: number };
    const fx = await photoFocusX(curated[0].url).catch(() => null);
    curated[0] = (fx == null ? h : { ...h, focusX: fx }) as typeof curated[0];
  }
  // the opening's view verdict (cached: the hero was looked at above, or is looked at now)
  const heroView0 = curated[0] && verdictOf(curated[0]) != null && passesOwnHeroBar(heroOf(curated[0])) ? await ownHeroViewWhy(curated[0].url).catch(() => null) : null;
  // another business's sign on the opening sends it down the ladder too (foreignSign.ts)
  const heroView = heroView0 ?? (curated[0] && verdictOf(curated[0]) != null && passesOwnHeroBar(heroOf(curated[0])) ? await signOf(curated[0].url) : null);
  return {
    photos: curated,
    duplicates: dd.dropped.map((p) => fileOf(p.url)),
    offPage: [...[...dead].map((u) => `${fileOf(u)} (${ownerGone.has(u) ? "a tulaj elutasította (Többi kép)" : "halott kép: a forrás már nem adja"})`), ...dd.photos.filter((_, i) => !keep.includes(i)).map((p) => `${fileOf(p.url)} (${detailOff(dd.photos.indexOf(p)) ? "tárgy: ember/WC/mosdó" : (photoTextWhy(kinds[dd.photos.indexOf(p)] ?? null) ?? kinds[dd.photos.indexOf(p)]?.label ?? "?")})`)],
    heroMoved: curated[0]?.url !== dd.photos.find((_, i) => !isOffPagePhoto(kinds[i] ?? null, false) && !detailOff(i))?.url,
    // no verdict at all (no model on the box, an unreadable image) makes no claim — the own hero stays, as before
    // by URL: the curated photos are new objects (slot marks), the verdict map is keyed by the input's URL
    // a first photo another lead's source carries too is below the bar whatever its verdict (QA-3): the ladder opens
    heroBelowBar: curated.length > 0 && (cross.has(curated[0]!.url) || refused(curated[0]!.url) || (verdictOf(curated[0]!) != null && (!passesOwnHeroBar(heroOf(curated[0]!)) || heroView !== null))),
    heroBarWhy: curated.length > 0 && cross.has(curated[0]!.url) ? crossLeadWhy(cross.get(curated[0]!.url)!) : curated.length > 0 && refused(curated[0]!.url) ? "a tulaj ennél a leadnél elutasította nyitóképnek (ADR-0561)" : curated.length > 0 && verdictOf(curated[0]!) != null ? ownHeroBarWhy(heroOf(curated[0]!)) ?? heroView : null,
    crossLead: cross,
  };
}
