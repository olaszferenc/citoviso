// BIG-PORTAL PAGE READER — the PURE part (owner 2026-12-14, ADR-0610: „oldjuk fel. sőt! … ha ott megtaláljuk a
// szállást annál erősebb nem is lenne szerintem mint az ott használt képeit raknánk be a tervbe”; the same day for
// Airbnb: „van arra mód, hogy a booking / airbnb értékelést is berakjuk a mockba?”).
//
// ONE read of the lead's OWN stored listing page (Booking /hotel/<cc>/<slug>, Airbnb /rooms/<id>) gives:
//   · the score  → raw.bookingRating (scale 10) / raw.airbnbRating (scale 5)   (StoredBookingRating shape)
//   · the photos → one PortalProfile (portal booking_com | airbnb) in raw.portalProfiles, provenance "portal"
//   · the guests' words → raw.bookingReviews / raw.airbnbReviews (GuestReview[]) — owner 12-16 (ADR-0614 amended): the
//     reviews the page itself shows, verbatim in their original language, for the plan's quote row. Booking: the page's
//     `featuredReviews` (in the HTML). Airbnb: the page's OWN reviews call, fired when its review section scrolls into
//     view in the same visit — no extra page is loaded for them.
// Fetching lives in scripts/portal-page-read.mts; everything that decides lives here, so the checks can run it.
//
// ⛔ IDENTITY (§B.17 — another lodging's photo on a plan is the worst error there is): nothing is stored unless the page
// is the lead's stored listing (same property key after redirects), the page's name covers the lead's brand
// (nameCoverage ≥ 0.8) AND the page names the lead's town. One failing → `miss: "identity"`, neither score nor photo.
import { deaccent } from "./enrichPresence.js";
import { BOOKING_RATING_SHOW_DAYS, bookingPropertyKey, bookingRatingForSite, leadBookingUrl, type StoredBookingRating } from "./bookingRating.js";
import type { GuestQuote } from "../engine/guestQuotes.js";
import { suggestBookingUrl } from "./bookingSuggest.js";
import { bigPortalPresence } from "./portalPresence.js";
import { hasLodgingRegister } from "./registers/list.js";
import { nameCoverage } from "./sources/portalListing.js";
import type { GuestReview, PortalPhoto, PortalProfile } from "./types.js";

export type PagePortal = "booking" | "airbnb";

/** The registry id the stored profile carries (portals/registry.ts `booking_com`; Airbnb has no reader adapter). */
export const PAGE_PORTAL_ID: Record<PagePortal, string> = { booking: "booking_com", airbnb: "airbnb" };
/** The lead field each portal's reading goes to. */
export const RATING_FIELD: Record<PagePortal, "bookingRating" | "airbnbRating"> = { booking: "bookingRating", airbnb: "airbnbRating" };
export const RATING_SCALE: Record<PagePortal, 10 | 5> = { booking: 10, airbnb: 5 };
/** The lead field each portal's guest reviews go to (read by src/reviews/guestQuotes.ts). */
export const REVIEWS_FIELD: Record<PagePortal, "bookingReviews" | "airbnbReviews"> = { booking: "bookingReviews", airbnb: "airbnbReviews" };
/** Most reviews kept per listing (the quote row shows at most 3 per source). */
export const MAX_PAGE_REVIEWS = 12;

/** Brand coverage the page's name must reach (the search-hit judge's `high` bar, portalPresence.judgeSearchHit). */
export const MIN_NAME_COVERAGE = 0.8;
/** A reading is due again after this long (a miss too — not asked again at once). */
export const REREAD_DAYS = 30;
/** Most photos one listing gives the lead (the generator caps the plan's set anyway). */
export const MAX_PAGE_PHOTOS = 40;

/** Airbnb listing key: /rooms/<id> on any airbnb.<tld> host; null for anything else. */
export function airbnbListingKey(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (!u.hostname.toLowerCase().split(".").includes("airbnb")) return null;
    const m = u.pathname.match(/^\/rooms\/(\d{4,})\/?$/);
    return m ? `/rooms/${m[1]}` : null;
  } catch {
    return null;
  }
}

/** The lead's own Airbnb listing URL: a medium-or-stronger stored signal (portalPresence.bigPortalPresence) on /rooms/<id>. */
export function leadAirbnbUrl(raw: Record<string, unknown> | null | undefined): string | null {
  const s = bigPortalPresence(raw).get("airbnb");
  if (!s || !s.url || s.strength === "weak") return null;
  const key = airbnbListingKey(s.url);
  return key ? `https://www.airbnb.com${key}` : null;
}

export function leadListingUrl(portal: PagePortal, raw: Record<string, unknown> | null | undefined): string | null {
  // third: the page Booking's own name lookup found at the lead's coordinate (bookingSuggest.ts, portal-booking-suggest.mts)
  return portal === "booking" ? leadBookingUrl(raw) ?? searchBookingUrl(raw) ?? suggestBookingUrl(raw) : leadAirbnbUrl(raw);
}

/**
 * In a country with a lodging register (src/scraper/registers/list.ts) the Booking page found by the guest's own search
 * (raw.portalSearch.hits, band high/medium — portal-presence-search.mts) is read too: the page prints the licence
 * number that ties the lodging to its register record (coordinator 2026-12-16; PT: 42 → 68 of 111 no-site places have
 * a page). The identity gate of the read is unchanged. Elsewhere only the sitemap hit (leadBookingUrl), as before.
 */
export function searchBookingUrl(raw: Record<string, unknown> | null | undefined): string | null {
  if (!hasLodgingRegister(raw?.country)) return null;
  const hits = (raw?.portalSearch as { hits?: unknown } | undefined)?.hits;
  if (!Array.isArray(hits)) return null;
  const ok = (h: { portal?: unknown; url?: unknown; band?: unknown }) =>
    h?.portal === "booking" && typeof h.url === "string" && (h.band === "high" || h.band === "medium") && !!bookingPropertyKey(h.url);
  const best = hits.find((h) => ok(h) && h.band === "high") ?? hits.find(ok);
  return best ? String(best.url) : null;
}

export function listingKey(portal: PagePortal, url: string | null | undefined): string | null {
  return portal === "booking" ? bookingPropertyKey(url) : airbnbListingKey(url);
}

/** The canonical page we store and link: no language suffix, the visitor's portal picks the language. */
export function canonicalListingUrl(portal: PagePortal, key: string): string {
  return portal === "booking" ? `https://www.booking.com${key}.html` : `https://www.airbnb.com${key}`;
}

/** What one page gave. `challenge` = the page was a bot wall / empty shell: the run stops (never worked around). */
export interface PageReading {
  readonly portal: PagePortal;
  readonly challenge: boolean;
  /** Property key of the page itself (its canonical / JSON-LD url, else the final URL). */
  readonly key: string | null;
  readonly name: string | null;
  /** Every text on the page that states its place: address fields + title. */
  readonly placeText: string;
  readonly rating: { readonly value: number; readonly count: number } | null;
  readonly photos: readonly { readonly url: string; readonly width?: number; readonly height?: number }[];
  /** The guests' reviews the page shows, verbatim (original language). Airbnb's arrive with its reviews call. */
  readonly reviews: readonly PageReview[];
}

/** One guest review as the page shows it. `text` is the guest's own words in the original language — never a portal translation. */
export interface PageReview {
  readonly text: string;
  /** The guest's own score on the portal's scale (Booking 10, Airbnb 5). */
  readonly rating?: number;
  /** ISO date of the review. */
  readonly at?: string;
  /** The guest's public display name (first name on both portals). */
  readonly author?: string;
  /** ISO 3166 alpha-2, lower case (Booking prints the guest's country). */
  readonly country?: string;
  /** Language of `text`. */
  readonly lang?: string;
  /** Booking's own „what guests loved” pick (its featured reviews) — positive by Booking's selection. */
  readonly curated?: boolean;
}

/** Every JSON array that follows `"<key>":` in a text (the page's embedded state), parsed; broken ones skipped. */
function jsonArraysAfter(text: string, key: string): unknown[][] {
  const out: unknown[][] = [];
  const needle = `"${key}":`;
  for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + needle.length)) {
    const start = i + needle.length;
    if (text[start] !== "[") continue;
    // string-aware bracket match, then one JSON.parse of the slice
    let depth = 0;
    let inStr = false;
    let end = -1;
    for (let j = start; j < text.length && j < start + 400_000; j++) {
      const c = text[j];
      if (inStr) {
        if (c === "\\") j++;
        else if (c === '"') inStr = false;
      } else if (c === '"') inStr = true;
      else if (c === "[" || c === "{") depth++;
      else if (c === "]" || c === "}") {
        if (--depth === 0) { end = j + 1; break; }
      }
    }
    if (end < 0) continue;
    try {
      const v = JSON.parse(text.slice(start, end)) as unknown;
      if (Array.isArray(v)) out.push(v);
    } catch {
      /* a broken block says nothing */
    }
  }
  return out;
}

const cleanText = (s: unknown): string =>
  typeof s === "string" ? s.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim() : "";

/**
 * Booking's featured reviews — its own pick under „Nézze meg, mit imádtak a legjobban a vendégek” (what guests loved).
 * Two page variants, measured 12-16: the larger one embeds the block's state (`featuredReviews`: score /10, date, first
 * name, country, language, the „liked” text); the smaller one renders only the cards (name, country flag, the text —
 * no score, no date). The state wins; the cards are read only when there is no state. Verbatim; an anonymous guest has
 * no name.
 */
export function parseBookingReviews(html: string): PageReview[] {
  const fromState = parseBookingReviewState(html);
  return fromState.length ? fromState : parseBookingReviewCards(html);
}

/** The rendered featured-review cards (the smaller page variant): name, country (flag file), the quoted text. */
function parseBookingReviewCards(html: string): PageReview[] {
  const out: PageReview[] = [];
  const seen = new Set<string>();
  const parts = html.split('data-testid="featuredreview"').slice(1);
  for (const part of parts) {
    const card = part.slice(0, 6_000);
    const block = /data-testid="featuredreview-text"[\s\S]*?<blockquote[^>]*>([\s\S]*?)<\/blockquote>/.exec(card)?.[1] ?? "";
    // the quote marks are their own spans („ … ”); the guest's words are the rest
    const text = cleanText(
      decodeEntities(block.replace(/<span[^>]*>\s*[„“”"]\s*<\/span>/g, " ")),
    );
    if (!text || seen.has(text)) continue;
    seen.add(text);
    // the card cuts a long review at ~250 characters with „...” — the house marks a cut „[…]” (ADR-0614 ②)
    const cut = /(?:\.\.\.|…)$/.test(text) ? `${text.replace(/(?:\.\.\.|…)$/, "").replace(/[\s,;:–-]+$/, "")} […]` : text;
    const name = cleanText(decodeEntities(/<h4[^>]*>([\s\S]*?)<\/h4>/.exec(card)?.[1] ?? ""));
    const flag = /images-flags\/([A-Za-z]{2})\.png/.exec(card)?.[1];
    out.push({ text: cut, curated: true, ...(name ? { author: name } : {}), ...(flag ? { country: flag.toLowerCase() } : {}) });
  }
  return out.slice(0, MAX_PAGE_REVIEWS);
}

const decodeEntities = (s: string): string =>
  s.replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");

/** The embedded `featuredReviews` state (the larger page variant). */
function parseBookingReviewState(html: string): PageReview[] {
  const seen = new Set<string>();
  const out: PageReview[] = [];
  for (const arr of jsonArraysAfter(html, "featuredReviews")) {
    for (const r of arr as Record<string, unknown>[]) {
      const td = r?.textDetails as Record<string, unknown> | undefined;
      const text = cleanText(td?.positiveText);
      const id = String(r?.reviewId ?? "");
      if (!td || !text || !id || seen.has(id)) continue;
      seen.add(id);
      const g = (r.guestDetails ?? {}) as Record<string, unknown>;
      const score = Number(r.reviewScore);
      const t = Number(r.reviewedDate);
      out.push({
        text,
        curated: true,
        ...(score > 0 && score <= 10 ? { rating: score } : {}),
        ...(t > 0 ? { at: new Date(t * 1000).toISOString() } : {}),
        ...(!g.anonymous && typeof g.username === "string" && g.username.trim() ? { author: g.username.trim() } : {}),
        ...(typeof g.countryCode === "string" && /^[a-z]{2}$/i.test(g.countryCode) ? { country: g.countryCode.toLowerCase() } : {}),
        ...(typeof td.lang === "string" && td.lang ? { lang: td.lang } : {}),
      });
    }
  }
  return out.slice(0, MAX_PAGE_REVIEWS);
}

/**
 * Airbnb's reviews (the listing page's own StaysPdpReviewsQuery answer). `comments` is the guest's original text —
 * `localizedReview` (Airbnb's machine translation into the visitor's language) is NEVER taken: it is not the guest's words.
 */
export function parseAirbnbReviews(json: unknown): PageReview[] {
  let node: unknown = json;
  for (const k of ["data", "presentation", "stayProductDetailPage", "reviews", "reviews"]) {
    node = node && typeof node === "object" ? (node as Record<string, unknown>)[k] : undefined;
  }
  const list = (Array.isArray(node) ? node : []) as Record<string, unknown>[];
  const out: PageReview[] = [];
  for (const r of list) {
    const text = cleanText(r?.comments);
    if (!text) continue;
    const score = Number(r.rating);
    const at = Date.parse(String(r.createdAt ?? ""));
    const who = (r.reviewer ?? {}) as Record<string, unknown>;
    out.push({
      text,
      ...(score > 0 && score <= 5 ? { rating: score } : {}),
      ...(Number.isFinite(at) ? { at: new Date(at).toISOString() } : {}),
      ...(!who.deleted && typeof who.firstName === "string" && who.firstName.trim() ? { author: who.firstName.trim() } : {}),
      ...(typeof r.language === "string" && r.language ? { lang: r.language } : {}),
    });
  }
  return out.slice(0, MAX_PAGE_REVIEWS);
}

/**
 * The reviews stored on the lead — ONLY off a page that passed the identity and is not one unit's page (its guests
 * reviewed that unit, and its score is not taken either). Anything else stores [] (a stale set never survives a miss).
 */
export function storedReviews(
  portal: PagePortal,
  page: PageReading | null,
  verdict: { ok: boolean; unit?: boolean } | null,
  at: Date,
): GuestReview[] {
  if (!page || !verdict?.ok || verdict.unit) return [];
  const host = portal === "booking" ? "booking.com" : "airbnb.com";
  return page.reviews.map((r) => ({
    source: host,
    text: r.text,
    ...(r.rating !== undefined ? { rating: r.rating } : {}),
    ...(r.at ? { publishedAt: r.at } : {}),
    ...(r.author ? { author: r.author } : {}),
    ...(r.country ? { country: r.country } : {}),
    ...(r.lang ? { lang: r.lang } : {}),
    ...(r.curated ? { curated: true } : {}),
    fetchedAt: at.toISOString(),
  }));
}

function jsonLdNodes(html: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const v = JSON.parse(m[1]!) as unknown;
      for (const n of Array.isArray(v) ? v : [v]) if (n && typeof n === "object") out.push(n as Record<string, unknown>);
    } catch {
      /* a broken block says nothing */
    }
  }
  return out;
}

function ratingOf(node: Record<string, unknown> | undefined, scale: number): { value: number; count: number } | null {
  const a = node?.aggregateRating as Record<string, unknown> | undefined;
  if (!a) return null;
  const value = Number(a.ratingValue);
  const count = Number(a.reviewCount ?? a.ratingCount);
  const best = a.bestRating == null ? scale : Number(a.bestRating);
  if (!(value > 0 && value <= scale) || !(count >= 1) || best !== scale) return null;
  return { value: Math.round(value * 10) / 10, count: Math.round(count) };
}

const titleOf = (html: string): string => (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").trim();

/** Fit (w, h) into the box a derivative is served in (Booking max1280x900). */
function fitInto(w: number, h: number, bw: number, bh: number): { width: number; height: number } {
  const k = Math.min(1, bw / w, bh / h);
  return { width: Math.round(w * k), height: Math.round(h * k) };
}

/**
 * A Booking property page. The gallery is the page's `hotelPhotos` array — the property's own uploads (guest photos are
 * not in it) — taken at `highres_url` (max1280x900); its originals' size gives the served size.
 */
export function parseBookingPage(html: string, finalUrl: string): PageReading {
  const hotel = jsonLdNodes(html).find((n) => /hotel|lodging|apartment|accommodation|bedandbreakfast|hostel|campground|resort/i.test(String(n["@type"] ?? "")));
  const photos: { url: string; width?: number; height?: number }[] = [];
  const start = html.indexOf("hotelPhotos:");
  if (start >= 0) {
    const end = html.indexOf("];", start);
    const block = html.slice(start, end > start ? end : start + 400_000);
    for (const entry of block.split(/\{\s*id:\s*'/).slice(1)) {
      const url = (entry.match(/highres_url:\s*'([^']+)'/) ?? entry.match(/large_url:\s*'([^']+)'/))?.[1];
      if (!url || !/^https:\/\/[a-z0-9.-]*bstatic\.com\/xdata\/images\/hotel\//.test(url)) continue;
      const w = Number(entry.match(/photo_width:\s*(\d+)/)?.[1] ?? 0);
      const h = Number(entry.match(/photo_height:\s*(\d+)/)?.[1] ?? 0);
      const box = /max1280x900/.test(url) ? [1280, 900] : /max1024x768/.test(url) ? [1024, 768] : null;
      photos.push({ url: url.replace(/&amp;/g, "&"), ...(w && h && box ? fitInto(w, h, box[0]!, box[1]!) : {}) });
    }
  }
  const addr = (hotel?.address ?? {}) as Record<string, unknown>;
  const placeText = [addr.streetAddress, addr.addressLocality, addr.postalCode, titleOf(html)].filter((x) => typeof x === "string").join(" · ");
  const key = bookingPropertyKey(typeof hotel?.url === "string" ? hotel.url : finalUrl) ?? bookingPropertyKey(finalUrl);
  return {
    portal: "booking",
    challenge: !hotel && photos.length === 0 && looksLikeWall(html),
    key,
    name: typeof hotel?.name === "string" ? hotel.name : null,
    placeText,
    rating: ratingOf(hotel, 10),
    photos: dedupe(photos).slice(0, MAX_PAGE_PHOTOS),
    reviews: parseBookingReviews(html),
  };
}

/**
 * An Airbnb /rooms/<id> page. JSON-LD VacationRental: name, addressLocality, aggregateRating (5-point, ratingCount) and
 * `image` (the host's own uploads, Hosting-<id>); the rest of the host's gallery on the page under the same Hosting-<id>
 * folder follows. Served at im_w=1200.
 */
export function parseAirbnbPage(html: string, finalUrl: string): PageReading {
  const nodes = jsonLdNodes(html);
  const rental = nodes.find((n) => /vacationrental|lodging|accommodation|house|apartment/i.test(String(n["@type"] ?? "")));
  const key = airbnbListingKey(finalUrl);
  const id = key?.split("/").pop() ?? "";
  const urls: string[] = [];
  for (const u of Array.isArray(rental?.image) ? (rental!.image as unknown[]) : []) if (typeof u === "string") urls.push(u);
  if (id) {
    const re = new RegExp(`https://a0\\.muscache\\.com/im/pictures/(?:hosting|miso)/Hosting-${id}/original/[a-z0-9-]+\\.(?:jpe?g|png|webp)`, "gi");
    for (const m of html.matchAll(re)) urls.push(m[0]);
  }
  const photos = urls
    .filter((u) => /^https:\/\/a0\.muscache\.com\/im\/pictures\//.test(u) && (!id || u.includes(`Hosting-${id}/`) || !/Hosting-\d+\//.test(u)))
    .map((u) => ({ url: `${u.split("?")[0]}?im_w=1200` }));
  const addr = (rental?.address ?? {}) as Record<string, unknown>;
  const placeText = [addr.streetAddress, addr.addressLocality, addr.addressRegion, titleOf(html)].filter((x) => typeof x === "string").join(" · ");
  return {
    portal: "airbnb",
    challenge: !rental && looksLikeWall(html),
    key,
    name: typeof rental?.name === "string" ? rental.name : null,
    placeText,
    rating: ratingOf(rental, 5),
    photos: dedupe(photos).slice(0, MAX_PAGE_PHOTOS),
    reviews: [], // they come with the page's reviews call (scripts/portal-page-read.mts → parseAirbnbReviews)
  };
}

/**
 * A bot wall instead of the page: a small document without the listing's data, or the AWS WAF / captcha markers. A
 * missing listing (removed property → a search page) is a big page without the data and is NOT a wall.
 */
export function looksLikeWall(html: string): boolean {
  return html.length < 30_000 || /awsWafCookieDomainList|AwsWafIntegration|challenge-container|captcha-delivery|px-captcha/i.test(html.slice(0, 60_000));
}

export function parseListingPage(portal: PagePortal, html: string, finalUrl: string): PageReading {
  return portal === "booking" ? parseBookingPage(html, finalUrl) : parseAirbnbPage(html, finalUrl);
}

function dedupe<T extends { url: string }>(photos: readonly T[]): T[] {
  const seen = new Set<string>();
  return photos.filter((p) => {
    const k = p.url.split("?")[0]!.replace(/\/(?:max|square)[0-9x]+\//, "/").toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Folded words of a text (accents off, lower case). */
function fold(s: string): string {
  return ` ${deaccent(s.toLowerCase()).replace(/[^a-z0-9]+/g, " ").trim()} `;
}

/**
 * Does the page's place text name the lead's town — every word of it as a whole word, in any order (blind sample 2,
 * 12-14: the lead's „Zemunik Gornji” is Booking's „Gornji Zemunik”)? A neighbouring town is not the town.
 */
export function townNamed(city: string | null | undefined, placeText: string): boolean {
  const words = fold(city ?? "").trim().split(" ").filter(Boolean);
  if (!words.length || words.join("").length < 2) return false;
  const hay = fold(placeText);
  return words.every((w) => hay.includes(` ${w} `));
}

export type IdentityMiss = "identity" | "unit" | "no-score" | "not-found";

/**
 * Is the page the lead's own listing? Key (after the redirect) = the lead's stored key, the page's name covers the
 * lead's brand, the page names the lead's town. Returns the failed part for the log; the stored miss is "identity".
 */
export function judgePageIdentity(
  lead: { readonly name: string; readonly city: string | null; readonly country?: string | null },
  page: PageReading,
  leadUrl: string,
): { ok: true; coverage: number } | { ok: false; why: string } {
  const want = listingKey(page.portal, leadUrl);
  if (!page.key) return { ok: false, why: "a lapnak nincs tétel-azonosítója (átirányítás listára?)" };
  if (!want || page.key !== want) return { ok: false, why: `más tétel: ${page.key} ≠ ${want}` };
  if (!page.name) return { ok: false, why: "a lapon nincs név" };
  if (!townNamed(lead.city, page.placeText)) return { ok: false, why: `a település (${lead.city ?? "—"}) nincs a lap címében` };
  const coverage = Math.max(
    nameCoverage(brandWithoutTown(lead.name, lead.city), page.name, [], lead.country ?? null),
    nameCoverage(brandWithoutTown(brandWithoutUnit(lead.name), lead.city), page.name, [], lead.country ?? null),
  );
  if (coverage < MIN_NAME_COVERAGE) return { ok: false, why: `név-fedés ${coverage.toFixed(2)} < ${MIN_NAME_COVERAGE} („${page.name}”)` };
  return { ok: true, coverage };
}

/**
 * The lead's name without its town's words — the town is proven on its own (townNamed), so it must not count twice
 * against the page's name (blind sample 12-14: „Viktória Vendégház Eplény” vs the page's „Viktória Vendégház”, 0,50).
 * A name that is nothing but the town stays whole.
 */
export function brandWithoutTown(name: string, city: string | null | undefined): string {
  const town = new Set(fold(city ?? "").trim().split(" ").filter((w) => w.length >= 3));
  if (!town.size) return name;
  const kept = name.split(/\s+/).filter((w) => !town.has(fold(w).trim()));
  return kept.length ? kept.join(" ") : name;
}

/**
 * The lead's name without a trailing ROOM-TYPE segment: a Maps card fed by a booking partner names the unit after the
 * house („Quinta da Galeira - Two-Bedroom House”, „Casa das Conchas - Double Room”, „Fonte do Norte - Two-Bedroom
 * Standard Apartment”), the listing page the house alone (PT blind sample 12-16: 7 of 42 own pages failed on this,
 * coverage 0,33–0,60). Only a segment that STARTS with a room-type or a count word goes; a brand's own second part
 * („Uba - Heritage and Wine”) stays.
 */
export function brandWithoutUnit(name: string): string {
  const m = /^(.+?)\s+[-–—|]\s+(?:standard|deluxe|superior|classic|comfort|economy|budget|double|twin|triple|quadruple|single|family|studio|apartment|apartamento|suite|room|quarto|holiday\s+home|vacation\s+home|house|villa|one|two|three|four|five|six|seven|eight|\d{1,2})\b[\s\S]*$/i.exec(name.trim());
  return m && m[1]!.trim().length >= 3 ? m[1]!.trim() : name;
}

const ROMAN = /^(?:i{1,3}|iv|v|vi{1,3}|ix|x)$/;
const UNIT_WORD = /^(?:szoba|room|rooms|soba|sobe|zimmer|apartman|apartment|apt|app|studio|unit|wohnung|lakas)$/;
/**
 * A page of ONE UNIT of the lead's lodging (blind sample 12-14: „Apartmani Rosanda 2”, „Matild Apartmanház IV.”,
 * „Habermayer Vendégház (2. szoba)” — the lead is the house): beyond the lead's name and town, the page's name ENDS in
 * a unit number (digits or a Roman numeral), or a number stands before a unit word („2. szoba”). A count or a rating
 * („8 fő”, „4 csillagos”) is not a unit (blind sample 2). Its photos are the lodging's, its score is that unit's only.
 */
export function unitPage(leadName: string, city: string | null | undefined, pageName: string | null): boolean {
  if (!pageName) return false;
  const known = new Set([...fold(leadName).trim().split(" "), ...fold(city ?? "").trim().split(" ")]);
  const words = fold(pageName).trim().split(" ").filter((w) => w && !(known.has(w) && !/^\d+$/.test(w)));
  const isNum = (w: string | undefined): boolean => !!w && !known.has(w) && (/^\d{1,3}$/.test(w) || ROMAN.test(w));
  if (isNum(words[words.length - 1])) return true;
  return words.some((w, i) => isNum(w) && UNIT_WORD.test(words[i + 1] ?? ""));
}

/** The reading stored on the lead (raw.bookingRating / raw.airbnbRating). */
export function storedReading(
  portal: PagePortal,
  leadUrl: string,
  page: PageReading | null,
  verdict: { ok: boolean; unit?: boolean } | null,
  at: Date,
): StoredBookingRating | (Omit<StoredBookingRating, "scale"> & { scale: 5 }) {
  const base = { scale: RATING_SCALE[portal], url: leadUrl, at: at.toISOString(), via: "page" } as const;
  if (!page) return { ...base, value: null, count: null, miss: "not-found" } as never;
  if (!verdict?.ok) return { ...base, value: null, count: null, miss: "identity" } as never;
  // one unit's score is not the lodging's (unitPage) — its photos still are
  if (verdict.unit) return { ...base, value: null, count: null, miss: "unit" } as never;
  if (!page.rating) return { ...base, value: null, count: null, miss: "no-score" } as never;
  return { ...base, value: page.rating.value, count: page.rating.count } as never;
}

/**
 * The listing as a PortalProfile — only for a page that passed the identity, so it is a HIGH-band profile whose photos
 * are vouched (§B.17 anchor = the page-level match). Null when the page carries no photo.
 */
export function profileOfPage(
  portal: PagePortal,
  page: PageReading,
  coverage: number,
  at: Date,
): PortalProfile | null {
  if (!page.key || !page.photos.length) return null;
  const url = canonicalListingUrl(portal, page.key);
  const host = portal === "booking" ? "booking.com" : "airbnb.com";
  const photos: PortalPhoto[] = page.photos.map((p) => ({
    url: p.url,
    provenance: "portal",
    sourceUrl: url,
    portalHost: host,
    ...(p.width ? { width: p.width } : {}),
    ...(p.height ? { height: p.height } : {}),
    vouched: true,
  }));
  return {
    portal: PAGE_PORTAL_ID[portal],
    portalHost: host,
    url,
    ...(page.name ? { title: page.name } : {}),
    rooms: [],
    amenities: [],
    prices: [],
    ...(page.rating ? { rating: page.rating.value, reviewCount: page.rating.count } : {}),
    photos,
    matchConfidence: Number(Math.min(1, coverage).toFixed(2)),
    matchBand: "high",
    matchReasons: ["saját tárolt hirdetés-URL (tétel-azonosító egyezik)", `név-fedés ${coverage.toFixed(2)}`, "a település a lap címében"],
    needsReview: false,
    extractor: "json_ld",
    fetchedAt: at.toISOString(),
  };
}

/** Is the lead's reading of this portal due (none, or older than REREAD_DAYS, or for another listing)? */
export function readingDue(portal: PagePortal, raw: Record<string, unknown> | null | undefined, now: Date = new Date()): boolean {
  const url = leadListingUrl(portal, raw);
  if (!url) return false;
  const r = raw?.[RATING_FIELD[portal]] as Partial<StoredBookingRating> | undefined;
  if (!r || listingKey(portal, r.url) !== listingKey(portal, url)) return true;
  // a proven reading from before the reviews were kept (owner 12-16) is read once more for its guests' words
  if (typeof r.value === "number" && !Array.isArray(raw?.[REVIEWS_FIELD[portal]])) return true;
  const at = Date.parse(String(r.at ?? ""));
  return !Number.isFinite(at) || now.getTime() - at > REREAD_DAYS * 86_400_000;
}

/** Airbnb opens the listing's reviews (desktop: the review dialog, phone: the review page) on /rooms/<id>/reviews —
 *  measured live 12-14 (ADR-0610; owner: „ha rákattint: tud nyitni mint a google értékelés?”). */
export function airbnbReviewsUrl(key: string): string {
  return `https://www.airbnb.com${key}/reviews`;
}

/**
 * The Airbnb score a page may show, or null — the twin of bookingRatingForSite: the stored reading belongs to the lead's
 * CURRENT Airbnb listing, carries a score, and is fresher than BOOKING_RATING_SHOW_DAYS. Five-point scale. Pure.
 * Rendered in the „Vendégek véleménye” card next to Google and Booking (owner 12-14, variant B: honest stars).
 */
export function airbnbRatingForSite(
  raw: Record<string, unknown> | null | undefined,
  now: Date = new Date(),
): { value: number; count: number; url: string } | null {
  const url = leadAirbnbUrl(raw);
  const r = raw?.airbnbRating as Partial<StoredBookingRating> | undefined;
  if (!url || !r || typeof r.value !== "number" || typeof r.count !== "number") return null;
  const key = airbnbListingKey(url);
  if (!key || airbnbListingKey(r.url) !== key) return null;
  if (!(r.value > 0 && r.value <= 5) || r.count < 1) return null;
  const at = Date.parse(String(r.at ?? ""));
  if (!Number.isFinite(at) || now.getTime() - at > BOOKING_RATING_SHOW_DAYS * 86_400_000) return null;
  return { value: r.value, count: r.count, url: airbnbReviewsUrl(key) };
}

/**
 * The reader's load ceiling (coordinator 12-14: on the 8-core prod box the fixed LOADMAX=6 stopped every hourly run
 * before its first page — the box sits at 7–9). Like the other chain brakes it scales with the cores: 2 × cores by
 * default; an explicit positive LOADMAX overrides. Pure.
 */
export function pageReadLoadMax(env: string | undefined, cores: number): number {
  const v = Number(env);
  if (env !== undefined && env.trim() !== "" && Number.isFinite(v) && v > 0) return v;
  return 2 * Math.max(1, cores);
}

/** MemAvailable from a /proc/meminfo text in MB (free + reclaimable cache), or null — MemFree alone undercounts. Pure. */
export function memAvailableMb(meminfo: string): number | null {
  const m = /^MemAvailable:\s+(\d+)\s*kB/m.exec(meminfo);
  return m ? Math.round(Number(m[1]) / 1024) : null;
}

/**
 * The Booking / Airbnb guest quotes a page may show — the outreach plan (owner 12-16, ADR-0614 amended) and the
 * subscriber's page alike: the stored reviews of a source only while that source's score reading proves the listing
 * is this property and is fresh (bookingRatingForSite / airbnbRatingForSite). Each quote links to the source's
 * reviews for THIS listing. Pure (the clock is a parameter).
 */
export function portalGuestQuotes(raw: Record<string, unknown> | null | undefined, now: Date = new Date()): GuestQuote[] {
  if (!raw) return [];
  const stored = (key: "bookingReviews" | "airbnbReviews"): GuestReview[] => {
    const v = raw[key];
    return Array.isArray(v) ? (v as GuestReview[]).filter((r) => r && typeof r.text === "string" && r.text.trim()) : [];
  };
  const out: GuestQuote[] = [];
  const bk = bookingRatingForSite(raw, now);
  if (bk) {
    for (const r of stored("bookingReviews")) {
      // Booking's own „guests loved” pick without its score: only beside a positive listing score (≥ 8 / 10)
      if (r.rating === undefined && !(r.curated && bk.value >= 8)) continue;
      out.push({
        source: "booking", scale: 10, text: r.text, rating: r.rating, author: r.author, at: r.publishedAt, url: bk.url,
        ...(r.curated && r.rating === undefined ? { curated: true } : {}),
      });
    }
  }
  const ab = airbnbRatingForSite(raw, now);
  if (ab) {
    for (const r of stored("airbnbReviews")) {
      out.push({ source: "airbnb", scale: 5, text: r.text, rating: r.rating, author: r.author, at: r.publishedAt, url: ab.url });
    }
  }
  return out;
}
