// GUEST QUOTES on a SUBSCRIBER'S page (owner 12-14, design-refs/console/vendeg-idezetek, ADR-0614).
//
// ⛔ ONLY for a subscriber's site. The outreach plan (mock) never reads or shows a real review — it renders marked
// samples (engine/guestQuotes.ts). Owner 12-14: „addig ne terheljünk valós adattal és annak beszerzésével semmit
// amíg nem lesz előfizető… legyen minta aztán kész”.
//
// Sources, all stored on the lead (site → mock_artifact → lead.raw), nothing fetched at render time:
//   · Google  — raw.guestReviews (the guest-voice pass, ADR-0106), under the 30-day freshness rule: a stale set is
//               DROPPED, never shown stale; maintainGuestQuotes() below re-fetches it for live subscriber sites
//               before it lapses and re-renders the page. ADR-0614 lifts ADR-0106's „never verbatim” for this case.
//   · Booking — raw.bookingReviews, Airbnb — raw.airbnbReviews (GuestReview[]), when the portal reader stores them;
//               shown only while the same lead's score reading proves the listing is this property
//               (bookingRatingForSite / airbnbRatingForSite: listing key + name + town, fresh).

import { config } from "../config.js";
import { sql } from "kysely";
import { db } from "../db/client.js";
import { type GuestQuote } from "../engine/guestQuotes.js";
import { bookingRatingForSite } from "../scraper/bookingRating.js";
import { REVIEW_TTL_DAYS } from "../scraper/enrichGuestReviews.js";
import { airbnbRatingForSite } from "../scraper/portalPageRead.js";
import { fetchPlaceReviews } from "../scraper/sources/googleMaps.js";
import type { GuestReview } from "../scraper/types.js";
import { reviewsUrlFor } from "./reviewsUrl.js";

type Raw = Record<string, unknown>;

const placeIdOfRaw = (raw: Raw): string | null => {
  const id = (raw.sourceRefs as Record<string, unknown> | undefined)?.google_places;
  return typeof id === "string" && id.trim() ? id : null;
};

const portalReviews = (raw: Raw, key: "bookingReviews" | "airbnbReviews"): GuestReview[] => {
  const v = raw[key];
  return Array.isArray(v) ? (v as GuestReview[]).filter((r) => r && typeof r.text === "string") : [];
};

/** The quotes a subscriber's page may show, from the lead's stored readings. Pure (the clock is a parameter). */
export function guestQuotesFromRaw(raw: Raw | null | undefined, now: Date = new Date()): GuestQuote[] {
  if (!raw) return [];
  const out: GuestQuote[] = [];
  const placeId = placeIdOfRaw(raw);
  const stored = raw as { guestReviews?: readonly GuestReview[]; guestReviewsFetchedAt?: string };
  if (placeId && guestReviewsFreshAt(stored, now)) {
    const url = reviewsUrlFor(placeId);
    for (const r of stored.guestReviews ?? []) {
      out.push({ source: "google", scale: 5, text: r.text, rating: r.rating, author: r.author, at: r.publishedAt, url });
    }
  }
  const bk = bookingRatingForSite(raw, now);
  if (bk) {
    for (const r of portalReviews(raw, "bookingReviews")) {
      out.push({ source: "booking", scale: 10, text: r.text, rating: r.rating, author: r.author, at: r.publishedAt, url: bk.url });
    }
  }
  const ab = airbnbRatingForSite(raw, now);
  if (ab) {
    for (const r of portalReviews(raw, "airbnbReviews")) {
      out.push({ source: "airbnb", scale: 5, text: r.text, rating: r.rating, author: r.author, at: r.publishedAt, url: ab.url });
    }
  }
  return out;
}

/** guestReviewsFresh against an explicit clock (the render's own `now`). */
function guestReviewsFreshAt(
  stored: { guestReviews?: readonly GuestReview[]; guestReviewsFetchedAt?: string },
  now: Date,
): boolean {
  const fetched = stored.guestReviewsFetchedAt ?? stored.guestReviews?.[0]?.fetchedAt;
  if (!fetched) return false;
  const age = now.getTime() - Date.parse(fetched);
  return Number.isFinite(age) && age >= 0 && age < REVIEW_TTL_DAYS * 86_400_000;
}

async function leadRawForSite(siteId: string): Promise<{ leadId: string; raw: Raw } | null> {
  const row = await db
    .selectFrom("site")
    .innerJoin("mock_artifact", "mock_artifact.id", "site.source_artifact_id")
    .innerJoin("lead", "lead.id", "mock_artifact.lead_id")
    .select(["lead.id as leadId", "lead.raw as raw"])
    .where("site.id", "=", siteId)
    .executeTakeFirst();
  return row ? { leadId: row.leadId, raw: (row.raw ?? {}) as Raw } : null;
}

/** The subscriber page's quotes (tenant/editor.ts moduleContentFor, reviews module on). */
export async function guestQuotesForSite(siteId: string): Promise<GuestQuote[]> {
  const r = await leadRawForSite(siteId);
  return r ? guestQuotesFromRaw(r.raw) : [];
}

/** Re-fetch a few days before the 30-day rule would drop the set, so a live page never loses its quotes. */
const REFRESH_AFTER_DAYS = REVIEW_TTL_DAYS - 3;
/** One Place Details (reviews) call per site per month; a bounded batch per run. */
const MAX_PER_RUN = 40;

/**
 * THE 30-DAY REFRESH (hourly booking-maintenance): every LIVE subscriber site whose reviews module is shown and whose
 * lead has a Google place id gets its stored Google reviews re-fetched before they lapse, then its page re-rendered.
 * The outreach plan is never touched — only subscribers' leads are read (owner 12-14).
 */
export async function maintainGuestQuotes(opts: { now?: Date; max?: number } = {}): Promise<{ checked: number; refreshed: number; failed: number }> {
  const apiKey = config.googleMapsApiKey;
  const now = opts.now ?? new Date();
  const res = { checked: 0, refreshed: 0, failed: 0 };
  if (!apiKey) return res;
  const { getTenantModules, shownModuleIds } = await import("../tenant/modules.js");
  const { rerenderTenantSnapshot } = await import("../tenant/editor.js");
  const sites = await db
    .selectFrom("site")
    .innerJoin("mock_artifact", "mock_artifact.id", "site.source_artifact_id")
    .innerJoin("lead", "lead.id", "mock_artifact.lead_id")
    .select(["site.tenant_id as tenantId", "lead.id as leadId", "lead.raw as raw"])
    .where("site.status", "=", "live")
    .execute();
  for (const s of sites) {
    if (res.refreshed + res.failed >= (opts.max ?? MAX_PER_RUN)) break;
    const raw = (s.raw ?? {}) as Raw;
    const placeId = placeIdOfRaw(raw);
    if (!placeId) continue;
    const fetched = (raw as { guestReviewsFetchedAt?: string }).guestReviewsFetchedAt;
    const age = fetched ? now.getTime() - Date.parse(fetched) : Infinity;
    if (Number.isFinite(age) && age < REFRESH_AFTER_DAYS * 86_400_000) continue;
    if (!shownModuleIds(await getTenantModules(s.tenantId)).has("reviews")) continue;
    res.checked++;
    try {
      const fetchedAt = new Date().toISOString();
      const reviews: GuestReview[] = (await fetchPlaceReviews(placeId, apiKey)).map((r) => ({
        source: "google_places",
        text: r.text,
        ...(r.rating !== undefined ? { rating: r.rating } : {}),
        ...(r.publishedAt ? { publishedAt: r.publishedAt } : {}),
        ...(r.author ? { author: r.author } : {}),
        fetchedAt,
      }));
      // A merge into lead.raw (jsonb ||): the two keys only, every other reading stays as it was.
      await sql`update lead set raw = raw || ${JSON.stringify({ guestReviews: reviews, guestReviewsFetchedAt: fetchedAt })}::jsonb
        where id = ${s.leadId}::uuid`.execute(db);
      await rerenderTenantSnapshot(s.tenantId, { quietStale: true });
      res.refreshed++;
    } catch (err) {
      res.failed++;
      console.warn(`[guest-quotes] ${s.tenantId}: a Google-vélemények frissítése nem sikerült:`, err);
    }
  }
  return res;
}

