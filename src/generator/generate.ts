// Mock generation as a service (Pillar 2). Takes a loaded lead, renders the
// standalone HTML mock, and records a mock_artifact row. Both the CLI (run.ts)
// and the operator console call this — one code path, clean boundary.

import { countryOf } from "../country.js";
import { transliterate } from "../text/translit.js";
import {
  currentAiUsage,
  formatUsage,
  usageForArtifact,
} from "../ai/usage.js";
import { withMockBudget } from "../ai/dailyCap.js";
import { writeFile } from "node:fs/promises";
import { config } from "../config.js";
import { ratingAttributable, scoreMatch } from "../scraper/confidence.js";
import { REGIONS as GEO_REGIONS } from "../scraper/regions.js";
import {
  placesDetailsMatch,
  placesLookup,
  PlacesUnavailableError,
  type PlacesFailure,
} from "../scraper/sources/googleMaps.js";
import { portalPhotoIdentity, usableProfiles, withoutNeighbourFolders } from "../scraper/portalPhotos.js";
import type { QualifiedLead } from "../scraper/types.js";
import type { PhotoProvenance } from "../engine/recipe.js";
import { isUsablePropertyPhoto } from "../scraper/sources/portals/photoQuality.js";
import { generateCopy } from "./copy.js";
import {
  classifyLead,
  generateFromCorpus,
  loadCorpus,
  selectCorpusDesign,
} from "./mockFromCorpus.js";
import { injectRuntime } from "./runtime.js";
import { sanitizeModelHtml } from "./modelHtml.js";
import { auditAiriness } from "./qaAiriness.js";
import { verifyFactuality, type FactCheckVerdict } from "./factCheck.js";
import { checkDemoFraming } from "./provenanceCheck.js";
import { checkDesign } from "./designCheck.js";
import { resolvePhotos, streetViewUrl } from "./images.js";
import { applyHeroPin, getHeroPin } from "./heroOverride.js";
import {
  dropNeverShown,
  judgeHero,
  healthAdjustCachedScores,
  orderPhotosForHero,
  packPortalPhotos,
  readCachedScores,
  scoreHeroCandidates,
  type HeroScores,
  type HeroVerdict,
} from "./heroPick.js";
import {
  loadLead,
  mockArtifactPath,
  newArtifactId,
  recordMockArtifact,
  usedArchetypesInRegion,
  type LoadedLead,
} from "./persist.js";
import { render, type MockData, type MockFeature } from "./render.js";
// A halott fotó ki sem kerül a halmazba (a kiküldés-kapu, ADR-0134, az AJTÓBAN fog —
// ez a réteg azt intézi, hogy ilyen lap elő se álljon). Ugyanaz a lekérő, ugyanaz a cache.
import { dropDeadPhotos } from "./photoLiveness.js";
import { secureMockPhotos } from "./photoTransport.js";
import {
  placesIdentityOf,
  readPlacesCache,
  sameIdentity,
  writePlacesCache,
  type CachedPlaces,
  type PlacesIdentity,
} from "./placesCache.js";

interface RegionContext {
  label: string;
  tagline: string;
  introBase: string;
  features: MockFeature[];
}

// Regional "mag" — the context that makes a mock feel local even when the lead's
// own data is thin. Hand-authored for Badacsony; the regional scraper is a later slice.
const REGIONS: Record<string, RegionContext> = {
  badacsony: {
    label: "Badacsony",
    tagline:
      "A Balaton partján, a Badacsonyi borvidék lábánál — panoráma, borpincék és nádfedeles nyugalom.",
    introBase:
      "a Badacsonyi borvidék szívében, néhány percre a Balaton partjától. Bortúrák, kilátás a tóra és csendes, otthonos pihenés várja a vendégeket.",
    features: [
      { icon: "wifi", label: "Ingyenes Wi-Fi" },
      { icon: "parking", label: "Parkolás a háznál" },
      { icon: "view", label: "Panoráma a Balatonra" },
      { icon: "coffee", label: "Reggeli / borkóstoló" },
      { icon: "location", label: "A borvidék szívében" },
      { icon: "key", label: "Önálló bejárat" },
    ],
  },
};

export function slugify(s: string): string {
  return (
    // ORSZÁG-RÉTEG 3/6: a Cyrillic/Greek name is transliterated first (a Latin name is untouched).
    transliterate(s)
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 50) || "mock"
  );
}

export interface GenerateResult {
  readonly artifactId: string;
  readonly path: string;
  readonly leadName: string;
  /** Which engine produced the mock: the grounded AI generator or the fallback template. */
  readonly engine: "ai" | "template";
  /** Structural archetype (AI engine only) — recorded for region anti-collision. */
  readonly archetype?: string;
  readonly photos: number;
  readonly heroType: PhotoProvenance | "streetview" | "none";
  readonly matchBand?: string;
  /** Factuality gate verdict (AI engine only) — pass | flag | error. */
  readonly factVerdict?: FactCheckVerdict["verdict"];
}

/**
 * Render a mock for a loaded lead and record the mock_artifact. Confidence-gated
 * photo use (A4). Preferred path: grounded AI generation (ADR-0007) — real photos,
 * no fabricated facts, structural variety, region anti-collision. Falls back to the
 * parametric template (keyless, no photos, or on AI failure).
 */
/**
 * Resolve region id + display label: explicit id wins, else the geo bbox that
 * contains the lead's coords (regions.ts), else a neutral fallback.
 *
 * ⛔ `known` IS THE POINT, not a convenience flag. The last branch's `?? id` echoes the
 * SCRAPE KEY back as if it were a place name, and nothing downstream could tell the two
 * apart — measured 2026-09-14: `resolveRegion("bs")` → label `"bs"`, `resolveRegion("_test")`
 * → `"_test"`. That string is handed to the COPYWRITER as the property's region and to the
 * FACT GATE as a verified truth about the lead, so an unregistered scrape definition could
 * put "_test" into guest-facing prose with the gate's blessing.
 *
 * `known: false` means "we have no region NAME for this lead" — and per the owner's rule
 * (2026-09-14) the answer is then to DROP THE REGION PHRASE entirely, not to substitute a
 * state word: "Otthonos pihenés, nincs besorolás szívében" is exactly as false as the key.
 * A missing fact is omitted, never paraphrased.
 */
export function resolveRegion(
  regionId: string | undefined,
  lat: number | null | undefined,
  lon: number | null | undefined,
): { id: string; label: string; known: boolean } {
  // ⛔ A COLLECTION AREA'S NAME IS NOT A FACT ABOUT THE LEAD (ADR-0143's rule, carried into the
  // generator — ADR-0324). A scrape area is a search circle; its name is true for the circle at
  // best. Measured 2026-10-04: "Balaton-Kelet" is a 32 km circle that reaches into the Bakony,
  // and Hárskút (Kerekerdő vendégház) was handed to the copywriter AND to the fact gate's
  // licence as a "Balaton-Kelet" property. So `known` is true only where a hand-authored
  // context vouches for the place (REGIONS below); the id still travels (language, anti-collision).
  const hasCoords = lat != null && lon != null;
  const inside = (bbox: readonly [number, number, number, number]) => {
    const [s, w, n, e] = bbox;
    return lat != null && lon != null && lat >= s && lat <= n && lon >= w && lon <= e;
  };
  if (regionId && GEO_REGIONS[regionId]) {
    // A hand-authored context vouches for the PLACE, so it holds only for a lead that is
    // in it: an explicit id is a caller's (or a stored artifact's) claim, not a measurement.
    const vouched = REGIONS[regionId] !== undefined && (!hasCoords || inside(GEO_REGIONS[regionId].bbox));
    return { id: regionId, label: GEO_REGIONS[regionId].label, known: vouched };
  }
  if (hasCoords) {
    for (const r of Object.values(GEO_REGIONS)) {
      if (inside(r.bbox)) {
        return { id: r.id, label: r.label, known: REGIONS[r.id] !== undefined };
      }
    }
  }
  // ⛔ A FALLBACK IS NOT A PLACE. Measured 2026-10-04 (Kerekerdő, Hárskút): the console had not
  // loaded the DB areas, no built-in box held the lead, and this line returned
  // `badacsony, known: true` — the copywriter and the fact gate's licence got Badacsony as a
  // verified fact about a Bakony guesthouse. The id still travels (language, anti-collision);
  // the name never does.
  const id = regionId ?? "badacsony";
  return { id, label: id, known: false };
}

/** Regional "mag" context for a resolved region, or a neutral fallback carrying the display
 *  label. An unvouched region (`known: false`) gets the neutral one even when its id has a
 *  context: the Badacsony tagline is not a fact about a lead outside Badacsony.
 *  Exported so the engine path (generateEngine.ts) shares the exact same context. */
export function getRegionContext(region: { id: string; label: string; known: boolean }): RegionContext {
  return (region.known ? REGIONS[region.id] : undefined) ?? { label: region.label, tagline: "", introBase: "", features: [] };
}

/**
 * One trust-gated photo with the rights class it was collected under (§A.3).
 *
 * The class travels WITH the URL because the sources differ in rights: a portal
 * listing image is `portal`, a Places Photo Media URL is `places`. Stamping the
 * whole set with one class (as the engine path used to) would make the §A live
 * photo policy decide on a fiction.
 */
export interface GatedPhoto {
  readonly url: string;
  readonly provenance: PhotoProvenance;
  /** Caption as PUBLISHED by the source, when there was one. Real text, never invented. */
  readonly caption?: string;
  /** The listing page the image was read from — the provenance trail (§A.3). */
  readonly sourceUrl?: string;
  /**
   * Long-edge pixels used to order the set best-first, so the sharpest image becomes
   * the hero (owner ruling, 2026-08-23). Portal photos carry their probed size; Places
   * photos are requested at maxWidthPx=1200 so that is their nominal long edge.
   */
  readonly longEdge?: number;
}

/**
 * How many portal images may reach the renderer. A listing carries up to 60
 * (extract.ts MAX_IMAGES) × 2 listings; the templates consume at most ~24 across
 * hero + gallery + mosaic + room slots, so anything beyond that is dead weight in
 * the artifact snapshot. The tenant reorders/prunes in the admin afterwards.
 */
const PORTAL_PHOTO_CAP = 24;

/** Places Photo Media resolutions per lead — each one is a paid API call. */
const PLACES_PHOTO_CAP = 6;

/** Places photos are fetched at maxWidthPx=1200 (images.ts) — their nominal long edge. */
const PLACES_NOMINAL_LONG_EDGE = 1200;

export interface GatedMedia {
  readonly photos: GatedPhoto[];
  /** What the vision pass saw on the photo that BECAME the hero (heroPick.ts). The
   *  caller records it on the artifact so the console can show — and the curator can
   *  overrule — why this picture ended up at the top of the page. */
  readonly heroVerdict: HeroVerdict;
  readonly matchBand?: string;
  /** Real Google rating of the matched place — only when the match clears the rating rule
   *  (`ratingAttributable`, §B.17: ≥ 0,7). Stricter than the photo gate on purpose: a medium
   *  match's photos go to the curator, its stars would go out as a fact. Never invented. */
  readonly rating?: number;
  readonly userRatingCount?: number;
  /** The MATCHED place's own rating, whatever its score (non-low band) — for the curator
   *  judging "is this really their place?" on the lead page (a 4,6★/5 next to a lead with
   *  1,0★/27 elsewhere is the tell). Never rendered on a page or a letter. */
  readonly matchRating?: { readonly value: number; readonly count?: number };
  /** Place id of the gated match, so the caller can record Places as a SOURCE of
   *  this lead's data. Without it the lead page claimed "Források: OpenStreetMap"
   *  while every photo beside it had come from Places. */
  readonly placeId?: string;
  /**
   * Set when the Places half could not be REACHED (quota, key, network) — so the caller
   * can say "we could not ask" instead of "this lead has no photos". Portal photos, which
   * need no API, are still returned alongside it: a partial answer stays a real answer.
   */
  readonly placesUnavailable?: PlacesFailure;
  /** Where the Places half stands for this lead (ADR-0293) — the console words it. */
  readonly places: PlacesStatus;
}

/**
 * WHO MAY PAY for a Places answer (ADR-0293, owner ruling 2026-10-01: "Places-fotót a
 * rendszer magától NEM kér"). A stored answer is always used, whatever the policy; the
 * policy only decides whether a MISSING (or stale) answer may be bought.
 *   · "cached"  — never pays. The console lead page: it is opened and reloaded at will
 *                 (every 6–8 s while a generation runs), so it may only READ.
 *   · "auto"    — the generation: NEVER pays Google (owner ruling 2026-10-31, ADR-0413 —
 *                 "ne hívjon fizetős cuccot"); it uses a stored answer if there is one, and
 *                 is the ONLY policy that may make a new (metered, capped) hero-scoring call:
 *                 a lead gets scored when a mock is made from it, not when a page shows it.
 *   · "curator" — the curator judged the portal photos weak and asked for Places on the
 *                 lead page (a paid action the surface says out loud).
 */
export type PlacesPolicy = "cached" | "auto" | "curator";

export interface PlacesStatus {
  /**
   * stored    — an answer is on file (paid earlier), used as is
   * fetched   — paid for in THIS call, and now on file
   * not_asked — nothing on file and this caller may not pay (or chose not to)
   * stale     — on file, but for a changed name/position/town or with a measured dead
   *             photo link; this caller may not re-ask, so it is not used
   * no_coords — the lead has no position: Places is never asked
   */
  readonly state: "stored" | "fetched" | "not_asked" | "stale" | "no_coords";
  readonly fetchedAt?: string;
  readonly staleReason?: "identity" | "dead_links";
  /** Who paid for the answer on file (stored | fetched); absent on rows older than the field. */
  readonly askedBy?: "auto" | "curator";
}

/**
 * A4 (trust alapkő): score the per-lead Places match and GATE photo usage by confidence.
 * low → no photos (safe fallback); medium → photos + curator hint; high → photos. This is
 * the SINGLE source of the confidence gate — used by BOTH the AI-HTML path (generateMock)
 * and the engine path (generateEngineMock), so the trust rule can never drift between them.
 */
/** Strip the query string so the same image under different CDN params dedupes. */
function photoKey(url: string): string {
  const q = url.indexOf("?");
  return (q === -1 ? url : url.slice(0, q)).toLowerCase();
}

/**
 * Portal-listing images already collected by the scraper (enrichPortal → lead.raw).
 *
 * These need NO confidence gate here: portalListing.ts applies it at ingest and
 * leaves `photos` EMPTY for anything below the high band (needsReview → []). The
 * `needsReview` skip below is a defensive restatement of that rule, not a second
 * gate — if the ingest rule ever regresses, the mock must not be what discovers it.
 */
function collectPortalPhotos(lead: QualifiedLead): GatedPhoto[] {
  const out: GatedPhoto[] = [];
  const seen = new Set<string>();
  for (const profile of usableProfiles(lead.portalProfiles)) {
    if (profile.needsReview) continue;
    // A neighbour listing's thumbnail stored as the lead's own (hovamenjek „Közeli szállások”)
    // stays off the page without a re-scrape.
    for (const p of withoutNeighbourFolders(profile.photos)) {
      // Host-independent: a portal network serves the same file from several hosts
      // (scraper/portalPhotos.ts) — a full-URL key put the same picture twice in the gallery.
      const key = portalPhotoIdentity(p.url);
      if (!p.url || seen.has(key)) continue;
      // Ingest filters and measures (portalListing.ts), but leads scraped BEFORE that
      // gate existed still carry flags, ad banners and article thumbnails. Re-applying
      // the cheap half of the rule here keeps a §B.17 misattribution off the page
      // without a re-scrape; freshly ingested photos simply pass it again.
      if (!isUsablePropertyPhoto(p)) continue;
      seen.add(key);
      const longEdge =
        p.width && p.height ? Math.max(p.width, p.height) : undefined;
      out.push({
        url: p.url,
        provenance: p.provenance,
        ...(p.caption ? { caption: p.caption } : {}),
        sourceUrl: p.sourceUrl,
        ...(longEdge ? { longEdge } : {}),
      });
    }
  }
  return out;
}

/** The lead's stored Google place id (sourceRefs.google_places), when the scraper kept one. */
function storedPlaceId(lead: QualifiedLead): string | null {
  const id = lead.sourceRefs?.google_places;
  return typeof id === "string" && id.trim() ? id : null;
}

/**
 * Buy ONE Places answer for the lead: by its stored place id when there is one (a Place
 * Details call — no search), else a box-restricted Text Search. The match is scored on
 * the spot and the photos are resolved only for a non-low band: we do not pay for photos
 * the A4 gate would throw away. Quota/key/network failures THROW (PlacesUnavailableError)
 * and are never stored — they are not a fact about the lead.
 */
async function askPlaces(lead: QualifiedLead, identity: PlacesIdentity): Promise<CachedPlaces> {
  const key = config.googleMapsGeneratorKey;
  const id = storedPlaceId(lead);
  let via: CachedPlaces["via"] = "text_search";
  let m = id
    ? await placesDetailsMatch(id, lead.name, identity.lat, identity.lon, key, lead.city, countryOf(lead))
    : null;
  if (m) via = "details";
  else m = await placesLookup(lead.name, identity.lat, identity.lon, key, lead.city, countryOf(lead));
  if (!m) return { v: 1, identity, via, match: null };
  const conf = scoreMatch({
    distanceMeters: m.distanceMeters,
    nameSimilarity: m.nameSimilarity,
    corroboratedByOsm: lead.sources.includes("osm"),
    placeKind: m.kind,
  });
  const low = conf.band === "low";
  const photoUrls = low ? [] : await resolvePhotos(m.photoRefs, PLACES_PHOTO_CAP);
  return {
    v: 1,
    identity,
    via,
    match: {
      ...(m.placeId ? { placeId: m.placeId } : {}),
      placeName: m.placeName,
      distanceMeters: Math.round(m.distanceMeters),
      nameSimilarity: Number(m.nameSimilarity.toFixed(2)),
      score: Number(conf.score.toFixed(3)),
      band: conf.band,
      reasons: conf.reasons,
      // Rating rides the SAME gate as photos — attributed only for a non-low match.
      ...(!low && m.rating != null ? { rating: m.rating } : {}),
      ...(!low && m.userRatingCount != null ? { userRatingCount: m.userRatingCount } : {}),
      photoUrls,
    },
  };
}

/**
 * The rating the PAGE may print for a stored Places match — §B.17's one rule
 * (`ratingAttributable`, ≥ 0,7), the same the live badge asks (reviews/placeRating.ts).
 * Until 2026-10-03 this rode the photo gate (band != low, ≥ 0,45): Lidó Wellness és Bor
 * Villa's 0,605 match put "4,8 · 25 vélemény" on the mock as the property's own.
 */
export function attributedRating(m: {
  readonly score: number;
  readonly rating?: number;
  readonly userRatingCount?: number;
}): { rating?: number; userRatingCount?: number } {
  if (m.rating == null || !ratingAttributable(m.score)) return {};
  return { rating: m.rating, ...(m.userRatingCount != null ? { userRatingCount: m.userRatingCount } : {}) };
}

/** One deadline for the photo-liveness probe of a read-only caller (source pack, lead page). */
const READONLY_PROBE_MS = 20_000;

/**
 * The rating the Magellan scout read off the place's own Maps card (ADR-0336, Q2) —
 * the fallback when Places gave no attributable number. Only a sane reading counts.
 */
export function scoutedRating(lead: QualifiedLead): { rating: number; userRatingCount: number | undefined } | null {
  const r = lead.mapsRating;
  if (!r || r.source !== "magellan") return null;
  if (!Number.isFinite(r.value) || r.value < 1 || r.value > 5) return null;
  // 11-27: the card may show no count (EU lodging cards since 11-09) — the stars stand alone (mockRatingShown decides).
  if (r.count == null) return { rating: r.value, userRatingCount: undefined };
  if (!Number.isInteger(r.count) || r.count < 1) return null;
  return { rating: r.value, userRatingCount: r.count };
}

export async function resolveGatedPhotos(
  lead: QualifiedLead,
  /** A lead sora — enélkül az operátori nyitókép-választás (0061) nem olvasható ki.
   *  A QualifiedLead a SCRAPER alakja, nincs benne id; a hívók viszont tudják. */
  leadId?: string,
  /**
   * `checkLiveness: false` — CSAK HERMETIKUS FIXTURE-NEK (ADR-0136). A fotó-élőség
   * mérése hálózatot használ, a `portal-photo-check` viszont a saját fejlécében mondja
   * ki, hogy offline és determinisztikus, „mert minden commitnál fut" — a kitalált
   * `cdn.booked.hu` URL-jeit az élőség-szűrő (helyesen) halottnak méri, és a fixture
   * nem az élőségről szól, hanem a jogállás/képaláírás útjáról.
   * ⛔ TERMÉK-HÍVÓ EZT SOSEM ADHATJA MEG: a `photo-liveness-check` szerkezeti állítása
   * megbukik, ha `src/**` alatt bárki kikapcsolja.
   */
  opts: { checkLiveness?: boolean; places?: PlacesPolicy } = {},
): Promise<GatedMedia> {
  // Collect BOTH sources, then order best-first so the SHARPEST image is the hero
  // (owner ruling, 2026-08-23): a 1200px Places shot beats a 574px portal thumbnail,
  // while a full-size portal photo (≥1200) still leads. Portal photos are the
  // property's OWN marketing set, so they win ties. Reversible: the tenant re-picks
  // the cover in the admin.
  // The pack keeps every ROOM photo (bedroom, room, bathroom — cached verdict or its own words)
  // and fills the rest in gallery order (packPortalPhotos; Nádas 1c221611, 2026-10-28).
  const collected = collectPortalPhotos(lead);
  const portal = packPortalPhotos(collected, await readCachedScores(collected.map((p) => p.url)), PORTAL_PHOTO_CAP);
  let photos: GatedPhoto[] = [...portal];
  let matchBand: string | undefined;
  let rating: number | undefined;
  let userRatingCount: number | undefined;
  let matchRating: GatedMedia["matchRating"];
  let placeId: string | undefined;
  let placesUnavailable: PlacesFailure | undefined;
  let places: PlacesStatus = { state: "no_coords" };
  const policy: PlacesPolicy = opts.places ?? "cached";
  const identity = placesIdentityOf(lead);
  if (identity) {
    // ① What is on file. A stored answer for a DIFFERENT identity is someone else's;
    //   one whose photo link is measured dead (permanent failure, photoLiveness) no
    //   longer delivers what it was paid for. Both may be re-asked — by a caller that
    //   may pay at all.
    const stored = leadId ? await readPlacesCache(leadId).catch(() => null) : null;
    let staleReason: PlacesStatus["staleReason"];
    if (stored && !sameIdentity(stored.identity, identity)) staleReason = "identity";
    else if (stored && opts.checkLiveness !== false && stored.match?.photoUrls.length) {
      const live = await livePhotosOnly(stored.match.photoUrls.map((url) => ({ url })));
      if (live.length < stored.match.photoUrls.length) staleReason = "dead_links";
    }
    let answer: CachedPlaces | null = stored && !staleReason ? stored : null;
    // A Maps-card or Maps-gallery answer (the scout read the card, $0) is no PAID answer: the
    // curator's explicit button may still buy one, which then replaces it.
    if ((answer?.via === "maps_card" || answer?.via === "maps_gallery") && policy === "curator") answer = null;
    if (answer) {
      places = {
        state: "stored",
        fetchedAt: stored!.fetchedAt.toISOString(),
        ...(stored!.askedBy ? { askedBy: stored!.askedBy } : {}),
      };
    } else {
      places = staleReason ? { state: "stale", staleReason } : { state: "not_asked" };
      // ② May THIS caller pay? (ADR-0293) The generation only when the lead has no
      //   live portal photo at all; the curator on request; the lead page never.
      //   Since ADR-0413 the generation never pays: only the curator's explicit button does.
      const mayPay = policy === "curator";
      if (mayPay && config.googleMapsGeneratorKey) {
        try {
          const askedBy = "curator";
          answer = { ...(await askPlaces(lead, identity)), askedBy };
          const at = leadId ? await writePlacesCache(leadId, answer) : new Date();
          places = { state: "fetched", fetchedAt: at.toISOString(), askedBy };
          console.log(
            `  Places lekérve és eltárolva (${answer.via === "details" ? "tárolt place id" : "Text Search"}, ${policy})`,
          );
        } catch (e) {
          // A generation must NOT die because Google is unreachable — the portal photos
          // we already hold are still a valid (partial) answer. But the caller is TOLD,
          // so the console can name the real reason instead of blaming the lead.
          if (!(e instanceof PlacesUnavailableError)) throw e;
          placesUnavailable = e.failure;
          console.warn(`  ⛔ Places nem elérhető [${e.failure}] — ${e.message}`);
        }
      }
    }
    const m = answer?.match;
    if (m) {
      matchBand = m.band;
      placeId = m.placeId;
      const stars = m.rating ? ` ${m.rating}★/${m.userRatingCount ?? "?"}` : "";
      console.log(
        `  match: "${m.placeName}"${stars} · konfidencia ${m.score.toFixed(2)} [${m.band}] · ${m.reasons.join(" · ")}`,
      );
      if (m.band === "low") {
        console.log("  ⛔ ALACSONY konfidencia → Places-fotók ELHAGYVA (biztonságos fallback)");
      } else {
        // Both sources stay in the set: the hero must be able to pick the sharpest
        // image, and Places serves ~1200px where the open portals cap near 574px.
        const seen = new Set(photos.map((p) => photoKey(p.url)));
        for (const url of m.photoUrls) {
          if (seen.has(photoKey(url))) continue;
          seen.add(photoKey(url));
          photos.push({ url, provenance: m.photoProvenance?.[url] ?? "places", longEdge: PLACES_NOMINAL_LONG_EDGE });
        }
        if (m.rating != null) {
          matchRating = { value: m.rating, ...(m.userRatingCount != null ? { count: m.userRatingCount } : {}) };
        }
        // The number rides its OWN rule, not the photo band (one rule with the live badge).
        ({ rating, userRatingCount } = attributedRating(m));
        if (rating == null && m.rating != null) {
          console.log(`  ⚠️ A Google-értékelés ELHAGYVA: a párosítás ${m.score.toFixed(2)} < 0,70 — más szállásé lehet`);
        }
        if (m.band === "medium") {
          console.log("  ⚠️ KÖZEPES konfidencia → kurátor-review ajánlott");
        }
      }
    }
  }
  // ADR-0336 (Q2): no attributable Places rating → the scout's own reading of the
  // place's Maps card. Its attribution is certain (the scout opened THAT place), so it
  // needs no match score; it is never written into lead_places_cache.
  if (rating == null) {
    const scouted = scoutedRating(lead);
    if (scouted) {
      ({ rating, userRatingCount } = scouted);
      console.log(`  Értékelés a felderítő Térkép-olvasatából: ${rating}★/${userRatingCount}`);
    }
  }
  // A hero SORRENDJE (heroPick.ts). A méret-szerinti "best-first" rendezés 2026-09-09-ig
  // itt állt, és a legnagyobb képet tette photos[0]-ba — csakhogy a pixelszám a MÉRETRŐL
  // szól, nem a TARTALOMRÓL: egy 1200 px-es külső illemhely-fotó lett így egy mock
  // nyitóképe. A rendezés innentől kétrétegű: az alap a portál saját galéria-sorrendje
  // (az első kép a tulaj borítója — mérve 35 leadből 16-nál mást emelt előre a méret),
  // erre ül rá a vision-pontszám. A méret élességi levonássá szelídül (heroPick).
  photos = photos.slice(0, PORTAL_PHOTO_CAP);
  // ⛔ A HALOTT KÉP NEM KÉP (2026-09-13). A tárolt fotó-URL elrohad: a hovamenjek.hu
  // átírta a fájlneveit (mérve 73 tárolt URL-ből 59 halott, 11 leadet érint), a
  // balaton.hu pedig a SAJÁT lapján hivatkozik 404-es i.szalas.hu képekre. Ezek eddig
  // végigmentek a láncon — a NYITÓKÉP is lehetett halott URL: a leadnek kiküldött lapon
  // törött-kép ikon, az MMS-előnézet pedig egyáltalán nem állt elő (Elek FK-004 H1).
  // A kiküldés-kapu (ADR-0134) az AJTÓBAN fog; itt az a dolgunk, hogy ilyen lap ELŐ SE
  // ÁLLJON. A mérés UGYANAZZAL a `fetchPhoto`-val (és cache-sel) megy, amit a kapu és a
  // kurátor csempéje használ — egy képernyőn egy igazság.
  //
  // ⚠️ CSAK a VÉGLEGES hiba ejt: egy 429/hálózati döccenés miatt fotót dobni fordítva
  // ugyanakkora kár (üres galéria egy élő szállásnak). A múlandót meghagyjuk — arra ott
  // a kiküldés-kapu, ami a KISZÁLLÍTOTT lapot méri.
  // A sorrend is szándékos: ez a szűrés a FIZETŐS vision-pontozás ELŐTT fut, tehát nem
  // fizetünk azért, hogy egy nem létező képet osztályozzunk.
  if (opts.checkLiveness !== false) {
    // A read-only caller (source pack, lead page: policy ≠ "auto") gets ONE deadline for the whole probe
    // (2026-11-30: two HR leads whose photo hosts do not answer the live server — every photo 8 s + retry,
    // one host at a time — never produced a source pack within the chain's 60 s). A probe that runs out is
    // a transient answer, and a transient answer keeps the photo (the rule above); generation is unchanged.
    const probe = dropDeadPhotos(photos);
    const live =
      policy === "auto"
        ? await probe
        : await Promise.race([
            probe,
            new Promise<Awaited<typeof probe>>((r) =>
              setTimeout(() => r({ kept: photos, dropped: [] }), READONLY_PROBE_MS).unref(),
            ),
          ]);
    if (live.dropped.length) {
      for (const d of live.dropped) {
        console.log(`  ⛔ halott fotó, kihagyva a lapról: ${d.photo.url} — ${d.reason}`);
      }
      console.log(`  fotó-élőség: ${live.dropped.length} halott kihagyva · ${live.kept.length} kép marad`);
    }
    photos = live.kept;
  }
  // A régi (képminőség előtti) cache-sorok utólagos levonása — ingyen, AI nélkül.
  // Generation only: it downloads every scored photo once more, one at a time (15 s each) — a read-only caller
  // reads the stored verdicts as they are, and the next generation does the adjustment.
  if (policy === "auto") await healthAdjustCachedScores(photos.map((p) => p.url)).catch(() => undefined);
  // Live (paid) scoring only for the generation (ADR-0413); every other caller — lead page,
  // source pack, Places button — reads the verdicts already bought.
  const heroScores = await (policy === "auto"
    ? scoreHeroCandidates(photos, lead.name)
    : readCachedScores(photos.map((p) => p.url))
  ).catch((e) => {
    // A pontozás bukása nem ölhet meg egy generálást: a nyers sorrend is valódi válasz.
    console.warn(`  ⚠️ nyitókép-pontozás kihagyva: ${(e as Error).message}`);
    return new Map() as HeroScores;
  });
  // ⓪ ELŐBB a kizárás, CSAK UTÁNA a sorrend: ami nem ezé a szállásé, azt nem hátrasorolni
  // kell, hanem kivenni. A hátrasorolás 2026-09-11-ig egy másik cég reklámbannerét vitte ki
  // a fizető ügyfél galériájába ÉS a JSON-LD `image` tömbjébe (a Google felé) — a látás
  // ítélete (`ad_banner`) megvolt, csak a rendezésre használtuk. Itt egy helyen dől el,
  // mi a fotó-halmaz, így minden lejjebbi felület (galéria, SEO, szoba-kártya, aloldal,
  // e-mail) ugyanazt a szűrt halmazt kapja.
  const shown = dropNeverShown(photos, heroScores);
  for (const d of shown.dropped) {
    console.log(`  ⛔ kihagyva a lapról [${d.verdict.subject}] ${d.photo.url} — ${d.verdict.reason}`);
  }
  photos = shown.kept;
  photos = orderPhotosForHero(photos, heroScores);
  // ③ Az OPERÁTOR választása felülír mindent, és túléli az újragenerálást (0061): egy
  // döntést, amit ember már meghozott, nem kérdezünk meg újra minden sablon-cserénél.
  const pin = leadId ? await getHeroPin(leadId).catch(() => null) : null;
  photos = applyHeroPin(photos, pin?.url ?? null);
  const heroVerdict = judgeHero(photos[0]?.url, heroScores);
  if (heroVerdict.verdict === "flag") {
    console.log(
      `  ⛔ nyitókép: FLAG → kurátor-sor · ${heroVerdict.subject} (${heroVerdict.score}) — ${heroVerdict.reason}`,
    );
  } else if (heroVerdict.verdict === "pass") {
    console.log(`  ✅ nyitókép: ${heroVerdict.subject} (${heroVerdict.score}) — ${heroVerdict.reason}`);
  }
  if (portal.length) {
    console.log(
      `  portál-fotók: ${portal.length} (jogállás: portal) · összesen ${photos.length} kép`,
    );
  }
  return {
    photos,
    heroVerdict,
    matchBand,
    rating,
    userRatingCount,
    ...(matchRating ? { matchRating } : {}),
    placeId,
    placesUnavailable,
    places,
  };
}

/**
 * The photos that are not MEASURED permanently dead — the same probe (and cache) as the
 * main liveness pass. Used by the Places rules (ADR-0293) before the main pass runs:
 * "does the lead have a live portal photo at all?" and "is a stored Places link dead?".
 * Defined after resolveGatedPhotos on purpose: photo-liveness-check pins the FIRST
 * dropDeadPhotos call in this file as the main pass.
 */
async function livePhotosOnly<T extends { url: string }>(photos: readonly T[]): Promise<T[]> {
  return (await dropDeadPhotos(photos)).kept;
}

/**
 * Meters the AI spend of one mock generation. The real numbers (not `max_tokens` ceilings)
 * land in `mock_artifact.inputs.aiUsage` next to the artifact they paid for, so "what does
 * a mock cost?" is a query, not an estimate.
 */
export async function generateMock(
  loaded: LoadedLead,
  regionId?: string,
): Promise<GenerateResult> {
  const { result, usage } = await withMockBudget(() =>
    generateMockInner(loaded, regionId),
  );
  console.log(`  ${formatUsage(usage)}`); // i18n-exempt: operator log
  return result;
}

async function generateMockInner(
  loaded: LoadedLead,
  regionId?: string,
): Promise<GenerateResult> {
  const { id: leadId, lead } = loaded;
  const region = resolveRegion(regionId, lead.lat, lead.lon);
  const resolvedRegionId = region.id;
  const ctx = REGIONS[resolvedRegionId] ?? {
    label: region.label,
    tagline: "",
    introBase: "",
    features: [],
  };

  // A4 confidence-gated photos (trust alapkő) — shared with the engine path.
  const { photos, matchBand, heroVerdict } = await resolveGatedPhotos(lead, leadId, { places: "auto" });

  const hero =
    photos[0]?.url ??
    (lead.lat != null && lead.lon != null
      ? streetViewUrl(lead.lat, lead.lon)
      : "");
  // The hero's own rights class, not the set's — the first photo decides it.
  const heroType: GenerateResult["heroType"] = hero
    ? ((photos[0]?.provenance as GenerateResult["heroType"]) ?? "streetview")
    : "none";
  const mapUrl =
    lead.lat != null && lead.lon != null
      ? `https://www.google.com/maps/search/?api=1&query=${lead.lat},${lead.lon}`
      : undefined;
  const contact = {
    phone: lead.phone,
    email: lead.email,
    address: lead.address,
    mapUrl,
  };
  // EGY ARTEFAKTUM = EGY FÁJL (ADR-0140): az azonosítót a render ELŐTT kérjük el,
  // különben az újragenerálás felülírná a korábbi artefaktum lemezen lévő lapját —
  // és a régi artefaktum linkje (/mock/<id>, /p/<token>) az ÚJ tartalmat szolgálná ki.
  // Mindkét ág (korpusz-AI és sablon-tartalék) EGYET állít elő, ezért egy azonosító.
  const artifactIdPre = newArtifactId();
  const path = mockArtifactPath(lead.name, "", artifactIdPre);
  // The parametric template renders bare URLs; the rights classes stay on `photos`
  // for the engine path, which is what the §A live policy reads.
  const photoUrls = photos.map((p) => p.url);
  // Photos the AI can ground on: the real portal/Places set, or a Street View baseline.
  const aiPhotos = photoUrls.length ? photoUrls : hero ? [hero] : [];

  // 1) Grounded generation via the CORPUS pipeline (agent-2, ADR-0008/0009/0011):
  //    classify → select a tier-corpus design (region anti-collision) → ground on
  //    real photos/facts → inline the module runtime. Needs a key + ≥1 photo.
  if (config.anthropicApiKey && aiPhotos.length) {
    try {
      const forMock = {
        name: lead.name,
        region: region.label,
        photos: aiPhotos,
        contact,
      };
      const cls = await classifyLead(forMock);
      const corpus = cls ? await loadCorpus() : [];
      const avoid = await usedArchetypesInRegion(resolvedRegionId);
      const sel =
        cls && corpus.length
          ? await selectCorpusDesign(corpus, cls, { avoidArchetypes: avoid })
          : null;
      const ai =
        cls && sel ? await generateFromCorpus(forMock, cls, sel) : null;
      if (ai && sel && /<html/i.test(ai.html)) {
        // ADR-0370: the model read scraped text anyone can write — its HTML is untrusted.
        // Every executable construct goes BEFORE our runtime is injected, so ours stays intact.
        const clean = sanitizeModelHtml(ai.html);
        const cut = clean.removed;
        if (cut.scripts + cut.handlers + cut.urls + cut.embeds) {
          console.log(
            `  ⛔ modell-HTML szűrve: ${cut.scripts} szkript · ${cut.handlers} eseménykezelő · ${cut.urls} URL · ${cut.embeds} beágyazás`,
          );
        }
        // http-s fotó a https-es mockon nem jelenik meg (ADR-0341): https-emelés vagy saját proxy.
        const securedAi = await secureMockPhotos(await injectRuntime(clean.html), artifactIdPre, aiPhotos, leadId);
        await writeFile(path, securedAi.html, "utf8");
        // QA-gate (ADR-0011): measure vertical-rhythm dead space at mobile width.
        // Best-effort + non-blocking — a headless-render hiccup must never fail a
        // generation. Recorded as a quality metric (no auto-regeneration yet).
        let airinessDeadPct: number | null = null;
        try {
          const qa = await auditAiriness(path, { widths: [390] });
          airinessDeadPct = qa.worstDeadPct;
          const flag = airinessDeadPct > 22 ? " ⚠️ levegős (>22%)" : "";
          console.log(
            `  QA airiness: ${airinessDeadPct}% holt függőleges sáv (mobil)${flag}`,
          );
        } catch (qaErr) {
          console.warn(
            `  [generate] QA airiness kihagyva: ${(qaErr as Error).message}`,
          );
        }
        // Factuality gate (DOMAIN §B.17): verify no HARD fact was fabricated. A FLAG
        // (or verifier error) keeps the mock in curation — never auto-outreach (§G.20).
        let factCheck: FactCheckVerdict | null = null;
        try {
          factCheck = await verifyFactuality({
            html: ai.html,
            lead: {
              name: lead.name,
              region: region.label,
              address: lead.address,
              phone: lead.phone,
              email: lead.email,
            },
            photos: aiPhotos,
          });
          if (factCheck.verdict === "pass") {
            console.log(
              `  ✅ tényhűség: PASS (${factCheck.candidates.length} jelölt ellenőrizve)`,
            );
          } else if (factCheck.verdict === "flag") {
            const bad = factCheck.facts
              .filter((f) => !f.sourced)
              .map((f) => `"${f.fact}"`)
              .join(", ");
            console.log(
              `  ⛔ tényhűség: FLAG → kurátor-sor · forrástalan: ${bad || factCheck.reason}`,
            );
          } else {
            console.log(
              `  ⚠️ tényhűség: nem verifikálható (${factCheck.reason}) → kurátor-sor`,
            );
          }
        } catch (fcErr) {
          console.warn(
            `  [generate] tényhűség-ellenőrzés kihagyva: ${(fcErr as Error).message}`,
          );
        }
        // Provenance / demo-framing gate (DOMAIN §A, MOCK/DEMO phase): the mock must
        // declare itself a preliminary plan, never pose as the owner's live site.
        const framing = checkDemoFraming(ai.html);
        if (framing.verdict === "pass") {
          console.log("  ✅ demo-framing: PASS");
        } else {
          console.log(
            `  ⛔ demo-framing: FLAG → kurátor-sor · ${framing.reason}`,
          );
        }
        // Design-doctrine gate (DOMAIN §B + 06-UI-CONTRACT): emoji-free, all 11
        // theme tokens present, interest/booking backbone hook exists.
        const design = checkDesign(ai.html);
        if (design.verdict === "pass") {
          console.log("  ✅ dizájn-doktrína: PASS");
        } else {
          console.log(
            `  ⛔ dizájn-doktrína: FLAG → kurátor-sor · ${design.reason}`,
          );
        }
        const artifactId = await recordMockArtifact({
          id: artifactIdPre,
          leadId,
          path,
          inputs: {
            engine: "ai",
            archetype: ai.archetype,
            environment: ai.environment,
            tier: ai.tier,
            corpusId: ai.corpusId,
            style: sel.entry.style,
            leadName: lead.name,
            region: region.label,
            regionId: resolvedRegionId,
            photos: photos.length,
            heroType,
            heroVerdict: heroVerdict.verdict,
            heroReason: heroVerdict.reason,
            heroSubject: heroVerdict.subject,
            heroScore: heroVerdict.score,
            matchBand: matchBand ?? null,
            airinessDeadPct,
            factVerdict: factCheck?.verdict ?? null,
            factUnsourced: factCheck
              ? factCheck.facts.filter((f) => !f.sourced).map((f) => f.fact)
              : [],
            factCandidates: factCheck?.candidates.length ?? 0,
            demoFraming: framing.verdict,
            demoFramingReason: framing.reason ?? null,
            designVerdict: design.verdict,
            designReason: design.reason ?? null,
            ...(securedAi.transport.length ? { photoTransport: securedAi.transport } : {}),
            aiUsage: usageForArtifact(currentAiUsage()),
          },
        });
        console.log(
          `  korpusz-mock: ${ai.archetype} · ${ai.environment}-${ai.tier} (corpus=${ai.corpusId}; régióban kerülve: ${avoid.length})`,
        );
        return {
          artifactId,
          path,
          leadName: lead.name,
          engine: "ai",
          archetype: ai.archetype,
          photos: photos.length,
          heroType,
          matchBand,
          factVerdict: factCheck?.verdict,
        };
      }
    } catch (err) {
      console.warn(
        `  [generate] korpusz-generálás hiba → template fallback: ${(err as Error).message}`,
      );
    }
  }

  // 2) Fallback — parametric template render (keyless, no photos, or AI failure).
  const copy = await generateCopy({
    name: lead.name,
    region: ctx.label,
    regionContext: ctx.tagline,
    imageUrls: photoUrls,
  });
  const data: MockData = {
    name: lead.name,
    region: ctx.label,
    regionTagline: copy?.tagline ?? ctx.tagline,
    heroImage: hero,
    photos: photoUrls,
    intro: copy?.intro ?? `A ${lead.name} ${ctx.introBase}`,
    features: ctx.features,
    phone: lead.phone,
    email: lead.email,
    address: lead.address,
    mapUrl,
  };
  const secured = await secureMockPhotos(render(data), artifactIdPre, [...(hero ? [hero] : []), ...photoUrls], leadId);
  await writeFile(path, secured.html, "utf8");
  const artifactId = await recordMockArtifact({
    id: artifactIdPre,
    leadId,
    path,
    inputs: {
      engine: "template",
      leadName: lead.name,
      region: ctx.label,
      regionId: resolvedRegionId,
      photos: photos.length,
      heroType,
      matchBand: matchBand ?? null,
      copySource: copy ? "ai" : "template",
      ...(secured.transport.length ? { photoTransport: secured.transport } : {}),
      aiUsage: usageForArtifact(currentAiUsage()),
    },
  });

  return {
    artifactId,
    path,
    leadName: lead.name,
    engine: "template",
    photos: photos.length,
    heroType,
    matchBand,
  };
}

/** Convenience for the CLI: resolve a lead by id/name/most-recent, then generate. */
export async function generateMockFor(
  idOrName?: string,
  regionId = "badacsony",
): Promise<GenerateResult> {
  const loaded = await loadLead(idOrName);
  console.log(`lead ${loaded.id} · ${loaded.lead.name}`);
  return generateMock(loaded, regionId);
}
