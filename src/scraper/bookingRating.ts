// BOOKING SCORE next to the Google number (owner 12-10 idea, 12-12 „Oké, mehet”, variant C —
// assets/design-refs/console/booking-ertekeles/). PURE part: the gate a stored reading must pass before a page shows it.
//
// THE SOURCE (owner 2026-12-14, ADR-XXXX — ADR-0298 point 3 lifted for this reader only): scripts/portal-page-read.mts
// reads the lead's OWN stored Booking page once (src/scraper/portalPageRead.ts) and writes raw.bookingRating together with
// the property's own photos. The portal reader still skips booking.com (registry.ts `challenge_protected`).
//
// IDENTITY (§B.17 — a score is a factual claim about THIS business): a reading counts only for the lead's own stored
// Booking URL (raw.portalPresence.booking, band high|medium — the ambiguous band never), compared on the property path.
// Whatever writes a reading must also prove name + town before it stores a score.

/** What a reader stores on the lead (raw.bookingRating). */
export interface StoredBookingRating {
  /** The score on Booking's ten-point scale; null when the read found none (or failed the identity). */
  readonly value: number | null;
  readonly count: number | null;
  readonly scale: 10;
  /** The lead's Booking URL the reading belongs to (raw.portalPresence.booking.url at read time). */
  readonly url: string;
  readonly at: string;
  /** Where the reading came from (decided with the source). */
  readonly via: string;
  /** Why no score was stored (e.g. the identity check failed). */
  readonly miss?: string;
}

/** A page stops showing a reading after this long without a fresh one. */
export const BOOKING_RATING_SHOW_DAYS = 90;

/** The property path of a Booking URL: /hotel/<cc>/<slug> (language suffix, query and hash dropped). */
export function bookingPropertyKey(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    if (host !== "booking.com" && !host.endsWith(".booking.com")) return null;
    const m = u.pathname.toLowerCase().match(/^\/hotel\/([a-z]{2})\/([a-z0-9-]+?)(?:\.[a-z]{2}(?:-[a-z]{2})?)?\.html?$/);
    return m ? `/hotel/${m[1]}/${m[2]}` : null;
  } catch {
    return null;
  }
}

/** Booking's property page opens its guest-reviews tab on this fragment (measured live, ADR-XXXX). */
export const BOOKING_REVIEWS_ANCHOR = "#tab-reviews";
/** The link the page gives the visitor: the property's canonical page, on its reviews. */
export function bookingReviewsUrl(key: string): string {
  return `https://www.booking.com${key}.html${BOOKING_REVIEWS_ANCHOR}`;
}

/** The lead's own Booking URL, when its stored sitemap match is trusted enough to carry a score (high | medium). */
export function leadBookingUrl(raw: Record<string, unknown> | null | undefined): string | null {
  const pp = raw?.portalPresence as Record<string, unknown> | undefined;
  const b = pp?.booking as { url?: unknown; band?: unknown } | undefined;
  if (!b || typeof b.url !== "string") return null;
  if (b.band !== "high" && b.band !== "medium") return null;
  return bookingPropertyKey(b.url) ? b.url : null;
}

/**
 * The score a page may show, or null — the stored reading must belong to the lead's CURRENT Booking URL, carry a
 * score, and be fresher than BOOKING_RATING_SHOW_DAYS. Pure.
 */
export function bookingRatingForSite(
  raw: Record<string, unknown> | null | undefined,
  now: Date = new Date(),
): { value: number; count: number; url: string } | null {
  const url = leadBookingUrl(raw);
  const r = raw?.bookingRating as Partial<StoredBookingRating> | undefined;
  if (!url || !r || typeof r.value !== "number" || typeof r.count !== "number") return null;
  if (bookingPropertyKey(r.url) !== bookingPropertyKey(url)) return null;
  if (!(r.value > 0 && r.value <= 10) || r.count < 1) return null;
  const at = Date.parse(String(r.at ?? ""));
  if (!Number.isFinite(at) || now.getTime() - at > BOOKING_RATING_SHOW_DAYS * 86_400_000) return null;
  // the canonical property page, no language suffix (the visitor's Booking picks the language), opened ON ITS REVIEWS
  // (owner 12-14: „ha rákattint: tud nyitni mint a google értékelés?” — BOOKING_REVIEWS_ANCHOR)
  const key = bookingPropertyKey(url)!;
  return { value: r.value, count: r.count, url: bookingReviewsUrl(key) };
}
