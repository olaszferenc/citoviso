// BOOKING'S OWN NAME LOOKUP (coordinator 2026-12-16: "find the Booking page WITHOUT a search engine — the sitemap +
// Booking's own search by name + town"). A lead without a stored Booking page: its name goes to Booking's own
// destination autocomplete (the box on booking.com, a GraphQL call the page makes itself), which answers with
// properties (destType HOTEL) and their coordinates. A property is the lead's only when it stands where the lead
// stands (≤ NEAR_KM with a name sharing words, or ≤ NAME_KM with the name covered ≥ MIN_COVERAGE) — the coordinate is
// the identity, the name only keeps a neighbour out. The property's page address comes from Booking's own result list
// for that property (searchresults ?dest_type=hotel: its first card), never from a slug we build (measured 12-16: the
// title-derived slug was the page's own in 25 of 63 cases — "Monte da Choça" lives at /hotel/pt/monte-da-choassa).
// The page itself is read and identity-checked again by the page reader (portalPageRead.ts judgePageIdentity).
// Measured 2026-12-16 on the dev PT no-site / outdated set: 72 of 148 found (search engine 107, sitemap 35).
// Pure — the fetching lives in scripts/portal-booking-suggest.mts.
import { bookingPropertyKey } from "./bookingRating.js";
import { deaccent } from "./enrichPresence.js";
import { nameCoverage } from "./sources/portalListing.js";

/** Within this distance a property sharing a word with the lead's name is the lead's. */
export const NEAR_KM = 0.3;
/** Within this distance only a well-covered name is. */
export const NAME_KM = 2;
export const MIN_COVERAGE = 0.8;
/** Below NEAR_KM the name must still share this much (a neighbour in the same street is someone else). */
export const NEAR_MIN_COVERAGE = 0.5;
/** A lookup (hit or miss) is due again after this long. */
export const SUGGEST_REDO_DAYS = 30;

/** The autocomplete query: only the fields we use (Booking's own box asks for many more). */
export const AUTOCOMPLETE_QUERY =
  "query AutoComplete($input: AutoCompleteRequestInput!) { autoCompleteSuggestions(input: $input) { results { " +
  "destination { destId destType countryCode latitude longitude } displayInfo { title subTitle label } } } }";

/** The input the box sends (the same shape: Booking refuses a reduced one with VALIDATION_INVALID_TYPE_VARIABLE). */
export function autocompleteInput(prefix: string, pageviewId: string): Record<string, unknown> {
  return {
    prefixQuery: prefix,
    nbSuggestions: 8,
    requestConfig: { enableRequestContextBoost: true },
    requestContext: { pageviewId, location: null, page: "INDEX" },
    fallbackConfig: { mergeResults: true, nbMaxMergedResults: 6, nbMaxThirdPartyResults: 3, sources: ["GOOGLE", "HERE"] },
  };
}

export interface Suggestion {
  readonly destId: string;
  readonly title: string;
  readonly subTitle: string;
  readonly countryCode: string;
  readonly lat: number;
  readonly lon: number;
}

/** The properties (destType HOTEL) of one autocomplete answer; [] for anything else (an error, a city, a region). */
export function parseAutocomplete(json: unknown): Suggestion[] {
  const results = (json as { data?: { autoCompleteSuggestions?: { results?: unknown } } })?.data?.autoCompleteSuggestions?.results;
  if (!Array.isArray(results)) return [];
  const out: Suggestion[] = [];
  for (const r of results as { destination?: Record<string, unknown>; displayInfo?: Record<string, unknown> }[]) {
    const d = r?.destination;
    if (!d || d.destType !== "HOTEL") continue;
    const lat = Number(d.latitude), lon = Number(d.longitude);
    if (typeof d.destId !== "string" || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    out.push({
      destId: d.destId,
      title: String(r.displayInfo?.title ?? ""),
      subTitle: String(r.displayInfo?.subTitle ?? ""),
      countryCode: String(d.countryCode ?? "").toUpperCase(),
      lat,
      lon,
    });
  }
  return out;
}

export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const t = Math.PI / 180;
  const x = (lat2 - lat1) * t, y = (lon2 - lon1) * t;
  const h = Math.sin(x / 2) ** 2 + Math.cos(lat1 * t) * Math.cos(lat2 * t) * Math.sin(y / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export interface SuggestLead {
  readonly name: string;
  readonly lat: number | null;
  readonly lng: number | null;
  readonly country: string | null;
}

export interface SuggestPick {
  readonly s: Suggestion;
  readonly km: number;
  readonly coverage: number;
}

/**
 * The lead's property among the suggestions, or null: same country, and either ≤ NEAR_KM with the name covered ≥
 * NEAR_MIN_COVERAGE or ≤ NAME_KM with it covered ≥ MIN_COVERAGE. Two different properties passing = doubtful → null.
 * No coordinate on the lead → null (the coordinate is the identity).
 */
export function pickSuggestion(lead: SuggestLead, sugs: readonly Suggestion[]): SuggestPick | null {
  if (lead.lat == null || lead.lng == null) return null;
  const cc = (lead.country ?? "").toUpperCase();
  const ok: SuggestPick[] = [];
  for (const s of sugs) {
    if (cc && s.countryCode !== cc) continue;
    const km = distanceKm(lead.lat, lead.lng, s.lat, s.lon);
    const coverage = nameCoverage(lead.name, s.title);
    if ((km <= NEAR_KM && coverage >= NEAR_MIN_COVERAGE) || (km <= NAME_KM && coverage >= MIN_COVERAGE)) ok.push({ s, km, coverage });
  }
  const ids = new Set(ok.map((o) => o.s.destId));
  if (ids.size !== 1) return null;
  return ok.sort((a, b) => a.km - b.km)[0]!;
}

/** The two names say the same (accents, quotes and punctuation aside). */
export function sameTitle(a: string, b: string): boolean {
  const n = (s: string) => deaccent(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return !!n(a) && n(a) === n(b);
}

/**
 * The property's page from Booking's result list for it (?dest_type=hotel): the card whose title is the suggestion's
 * title — Booking lists the property first and its neighbours after it. null when no card carries that title.
 */
export function pageOfCards(cards: readonly { title: string; href: string }[], title: string): string | null {
  for (const c of cards) {
    if (!sameTitle(c.title, title)) continue;
    const key = bookingPropertyKey(c.href);
    if (key) return `https://www.booking.com${key}.html`;
  }
  return null;
}

/** What one lookup stores (raw.portalSuggest). */
export interface StoredSuggest {
  readonly booking: { readonly url: string; readonly destId: string; readonly title: string; readonly km: number; readonly coverage: number } | null;
  /** Why nothing was stored (a miss), for the log and the measurement. */
  readonly why?: string;
  readonly at: string;
}

/** The Booking page the lookup found for the lead (raw.portalSuggest.booking), or null. */
export function suggestBookingUrl(raw: Record<string, unknown> | null | undefined): string | null {
  const b = (raw?.portalSuggest as StoredSuggest | undefined)?.booking;
  return b && typeof b.url === "string" && bookingPropertyKey(b.url) ? b.url : null;
}

/** The lookup is due: never asked, or asked more than SUGGEST_REDO_DAYS ago. */
export function suggestDue(raw: Record<string, unknown> | null | undefined, now: Date = new Date()): boolean {
  const at = (raw?.portalSuggest as StoredSuggest | undefined)?.at;
  if (typeof at !== "string") return true;
  const t = Date.parse(at);
  return !Number.isFinite(t) || now.getTime() - t > SUGGEST_REDO_DAYS * 86_400_000;
}
