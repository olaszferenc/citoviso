// PORTAL PRESENCE — "is this lodging listed on a big portal?" (ADR-0538, brief booking-port-l-20261202).
//
// WHY: the cold letter is the same for a lodging that lives off Booking/Szállás.hu/Airbnb and for
// one that has no online channel at all, although the first one's fear is different ("why would I
// replace a channel that works?"). Measured on prod 2026-12-02: of 2 453 e-mailed leads only 375
// (15 %) carried any big-portal signal — but among leads that were ever web-searched 27 % did, and
// among those never searched 0.5 % did. "No portal" mostly meant "never looked".
//
// This file is the PURE part: one reading of every stored signal (`bigPortalPresence`) and the
// Booking sitemap matcher (`matchBookingSlug`). The fetching lives in
// scripts/portal-presence-booking.mts; the per-country local-portal ranking in
// scripts/country-portal-rank.mts.
//
// Booking publishes every property URL in its public hotel sitemaps (robots.txt lists them:
// sitembk-hotel-<n>-index.xml → per-language .xml.gz files → /hotel/<cc>/<slug>.<lang>.html). The
// slug is the property name (sometimes + town). Reading the SITEMAP is not reading a listing page
// (those stay challenge_protected, registry.ts) — no challenge is met, none is solved.
// Measured 2026-12-02 (hu-language files, 77 files, ~3 min): 20 224 HU + 84 979 HR URLs; against
// the 1 680 leads whose Booking URL we already knew, an exact-name hit was the same URL in 89 %
// (1217/1367), a name+town hit in 97 % (303/313).
import { transliterate } from "../text/translit.js";

/** The big portals the letter strategy cares about (the cross-border ones + the HU giant). */
export const BIG_PORTALS = ["booking", "szallas", "airbnb"] as const;
export type BigPortal = (typeof BIG_PORTALS)[number];

/**
 * How sure the signal is:
 *  - confirmed: a read portal profile with matchBand high, or the Maps "website" IS the listing
 *  - strong:    a read-and-verified search hit, or a name+town sitemap match
 *  - medium:    an exact-name sitemap match whose name is unique among the country's leads
 *  - weak:      a search snippet that merely names the brand, or an exact-name sitemap match whose
 *               name several leads share (cannot tell which one is listed)
 */
export type PresenceStrength = "confirmed" | "strong" | "medium" | "weak";
const RANK: Record<PresenceStrength, number> = { confirmed: 4, strong: 3, medium: 2, weak: 1 };

export interface PresenceSignal {
  readonly portal: BigPortal;
  readonly strength: PresenceStrength;
  /** Where the signal came from: website | profile | listing | sitemap. */
  readonly via: "website" | "profile" | "listing" | "sitemap" | "search";
  readonly url: string | null;
}

/** One stored sitemap hit (raw.portalPresence.<portal>). */
export interface StoredPresence {
  readonly url: string;
  readonly band: "high" | "medium" | "ambiguous";
  readonly via: "sitemap";
  readonly at: string;
}

/** The big portal a host belongs to, or null. Host labels, never a substring of the URL. */
export function bigPortalOfHost(rawHost: string | null | undefined): BigPortal | null {
  const host = (rawHost ?? "").trim().toLowerCase().replace(/^www\./, "");
  if (!host) return null;
  if (host === "booking.com" || host.endsWith(".booking.com")) return "booking";
  if (host === "szallas.hu" || host.endsWith(".szallas.hu") || host.endsWith(".booked.hu")) return "szallas";
  if (host.split(".").includes("airbnb")) return "airbnb";
  return null;
}

function hostOfUrl(url: unknown): string | null {
  if (typeof url !== "string" || !url) return null;
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

const asArray = (v: unknown): readonly Record<string, unknown>[] =>
  Array.isArray(v) ? (v.filter((x) => x && typeof x === "object") as Record<string, unknown>[]) : [];

/**
 * Every big-portal signal stored on a lead's raw, the strongest per portal. Reads:
 * raw.website (+ websiteStatus portal_only), raw.portalProfiles[] (matchBand), raw.listings[]
 * (verified), raw.portalPresence.<portal> (sitemap), raw.portalSearch.hits[] (search). Pure.
 */
export function bigPortalPresence(raw: Record<string, unknown> | null | undefined): ReadonlyMap<BigPortal, PresenceSignal> {
  const best = new Map<BigPortal, PresenceSignal>();
  const offer = (s: PresenceSignal): void => {
    const cur = best.get(s.portal);
    if (!cur || RANK[s.strength] > RANK[cur.strength]) best.set(s.portal, s);
  };
  if (!raw) return best;
  const site = typeof raw.website === "string" ? raw.website : null;
  const sitePortal = bigPortalOfHost(hostOfUrl(site));
  if (sitePortal) offer({ portal: sitePortal, strength: "confirmed", via: "website", url: site });
  for (const p of asArray(raw.portalProfiles)) {
    const url = typeof p.url === "string" ? p.url : null;
    const portal = bigPortalOfHost(typeof p.portalHost === "string" ? p.portalHost : hostOfUrl(url));
    if (!portal) continue;
    const band = p.matchBand;
    offer({ portal, strength: band === "high" ? "confirmed" : band === "medium" ? "medium" : "weak", via: "profile", url });
  }
  for (const l of asArray(raw.listings)) {
    const url = typeof l.url === "string" ? l.url : null;
    const portal = bigPortalOfHost(hostOfUrl(url));
    if (!portal) continue;
    offer({ portal, strength: l.verified === true ? "strong" : "weak", via: "listing", url });
  }
  const stored = raw.portalPresence && typeof raw.portalPresence === "object" ? (raw.portalPresence as Record<string, unknown>) : {};
  for (const portal of BIG_PORTALS) {
    const s = stored[portal] as Partial<StoredPresence> | undefined;
    if (!s || typeof s.url !== "string") continue;
    const strength: PresenceStrength = s.band === "high" ? "strong" : s.band === "medium" ? "medium" : "weak";
    offer({ portal, strength, via: "sitemap", url: s.url });
  }
  const search = raw.portalSearch && typeof raw.portalSearch === "object" ? (raw.portalSearch as { hits?: unknown }) : {};
  for (const h of asArray(search.hits)) {
    const portal = BIG_PORTALS.find((p) => p === h.portal);
    if (!portal || typeof h.url !== "string") continue;
    offer({ portal, strength: h.band === "high" ? "strong" : h.band === "medium" ? "medium" : "weak", via: "search", url: h.url });
  }
  return best;
}

/** True when the lead counts as "on a big portal" for the letter split (medium or stronger). */
export function onBigPortal(raw: Record<string, unknown> | null | undefined): boolean {
  for (const s of bigPortalPresence(raw).values()) if (RANK[s.strength] >= RANK.medium) return true;
  return false;
}

// ── Booking sitemap matcher ─────────────────────────────────────────────────────────────────

/** The slug Booking builds from a name: lower case, accents off, non-alnum runs → "-". */
export function bookingSlug(s: string): string {
  // A Greek / Cyrillic name first in Latin (ELOT 743 / BDS) — the [^a-z0-9] run below would delete it.
  return transliterate(s)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[đð]/g, "d")
    .replace(/ł/g, "l")
    .replace(/ø/g, "o")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** /hotel/<cc>/<slug>.<lang>.html → { cc (upper), slug }, else null. */
export function parseBookingHotelUrl(url: string): { cc: string; slug: string } | null {
  const m = /^https?:\/\/(?:www\.)?booking\.com\/hotel\/([a-z]{2})\/([a-z0-9-]+)(?:\.[a-z-]+)?\.html$/i.exec(url.trim());
  return m ? { cc: m[1]!.toUpperCase(), slug: m[2]!.toLowerCase() } : null;
}

/** Country → set of slugs, from the sitemap URLs (only the countries asked for). */
export function buildBookingIndex(urls: Iterable<string>, countries: ReadonlySet<string>): Map<string, Set<string>> {
  const idx = new Map<string, Set<string>>();
  for (const u of urls) {
    const p = parseBookingHotelUrl(u);
    if (!p || !countries.has(p.cc)) continue;
    let s = idx.get(p.cc);
    if (!s) idx.set(p.cc, (s = new Set()));
    s.add(p.slug);
  }
  return idx;
}

/** The canonical URL we store for a hit (the English page, no language suffix). */
export function bookingUrlOf(cc: string, slug: string): string {
  return `https://www.booking.com/hotel/${cc.toLowerCase()}/${slug}.html`;
}

/**
 * Match one lead against the country's slugs. `nameShared` = how many leads of the same country
 * carry the same name slug (a shared name cannot say WHICH lead is the listed one).
 *  - name+town slug present ("<name>-<town>" or "<town>-<name>")  → high
 *  - the bare name slug present, name unique, ≥ 2 words           → medium
 *  - the bare name slug present otherwise (shared or one-word)     → ambiguous
 * A name slug under 4 characters never matches.
 */
export function matchBookingSlug(
  lead: { name: string; city: string | null },
  slugs: ReadonlySet<string>,
  nameShared: number,
): { slug: string; band: StoredPresence["band"] } | null {
  const n = bookingSlug(lead.name);
  if (n.length < 4) return null;
  const t = bookingSlug(lead.city ?? "");
  if (t && !n.includes(t)) {
    for (const cand of [`${n}-${t}`, `${t}-${n}`]) if (slugs.has(cand)) return { slug: cand, band: "high" };
  }
  if (!slugs.has(n)) return null;
  // The name already carries the town ("szkita-panzio-balatonmariafurdo") → as good as name+town.
  if (t && n.includes(t) && nameShared <= 1) return { slug: n, band: "high" };
  const words = n.split("-").length;
  return { slug: n, band: nameShared <= 1 && words >= 2 ? "medium" : "ambiguous" };
}

// ── Search-hit judge ────────────────────────────────────────────────────────────────────────

/** One stored search hit (raw.portalSearch.hits[]). */
export interface SearchHit {
  readonly portal: BigPortal;
  readonly url: string;
  readonly band: "high" | "medium";
}

/**
 * Is one web-search result a big-portal listing OF THIS lead? The caller measures the name
 * (`coverage` = nameCoverage of the lead's brand words in title+snippet, 0..1) and whether the
 * lead's town appears in it — this stays pure. A portal's town/category page ("Szállások
 * Tokajban") names the town only and never passes: the brand must be there.
 *  - coverage ≥ 0.8 and the town named → high
 *  - coverage ≥ 0.5 (and ≥ 0.8 without the town)   → medium
 *  - anything less, or not a big portal, or a non-listing path → null
 */
export function judgeSearchHit(
  result: { link: string },
  m: { coverage: number; townInText: boolean },
): SearchHit | null {
  let u: URL;
  try {
    u = new URL(result.link);
  } catch {
    return null;
  }
  const portal = bigPortalOfHost(u.hostname);
  if (!portal) return null;
  const path = u.pathname.toLowerCase();
  // Listing shapes only: a Booking hotel page, an Airbnb room, a Szállás.hu property (one slug
  // under the root, never its search/list/city pages) or a booked.hu white-label property site.
  const listing =
    portal === "booking"
      ? /^\/hotel\/[a-z]{2}\/[a-z0-9-]+/.test(path)
      : portal === "airbnb"
        ? /^\/rooms\/(plus\/)?\d+/.test(path)
        : u.hostname.endsWith(".booked.hu") || /^\/[a-z0-9-]+-[a-z0-9-]+\/?$/.test(path);
  if (!listing) return null;
  if (m.coverage >= 0.8 && m.townInText) return { portal, url: result.link, band: "high" };
  if (m.coverage >= 0.8 || (m.coverage >= 0.5 && m.townInText)) return { portal, url: result.link, band: "medium" };
  return null;
}

// ── Search-result order: "who comes first when a guest types the lodging's name + town?" ─────
//
// Owner 2026-12-03: a guest picks a lodging on a portal, then types "<name> <town>" into Google to
// find it directly. Whoever comes FIRST for that search takes the booking — today, for a lodging
// without its own site, that is the portal (and its commission). The letter may state it only from
// a measured result page of a Google-backed engine (Startpage serves Google results); Brave is its
// own index and never backs a "Google" sentence.

/** One measured result page (raw.portalSearch.serp). */
export interface SerpSummary {
  /** google = Startpage (Google's results), brave = Brave's own index. */
  readonly engine: "google" | "brave";
  readonly query: string;
  /** The hosts of the results in order (www. off), at most 10. */
  readonly top: readonly string[];
  /** The first big-portal result, 1-based rank. */
  readonly firstBig: { readonly portal: BigPortal; readonly rank: number } | null;
  /** The rank of the lead's own site (only a has_own website counts), else null. */
  readonly ownRank: number | null;
}

const bareHost = (h: string): string => h.trim().toLowerCase().replace(/^www\./, "");

/**
 * Summarize a result page for the lead. `ownSite` = the lead's own website URL (a portal URL
 * passed here never counts as own). Pure.
 */
export function summarizeSerp(links: readonly string[], ownSite: string | null): Pick<SerpSummary, "top" | "firstBig" | "ownRank"> {
  const hosts = links
    .map((l) => hostOfUrl(l))
    .filter((h): h is string => !!h)
    .map(bareHost)
    .slice(0, 10);
  const ownHost = ownSite ? hostOfUrl(ownSite) : null;
  const own = ownHost && !bigPortalOfHost(ownHost) ? bareHost(ownHost) : null;
  let firstBig: SerpSummary["firstBig"] = null;
  let ownRank: number | null = null;
  hosts.forEach((h, i) => {
    const p = bigPortalOfHost(h);
    if (p && !firstBig) firstBig = { portal: p, rank: i + 1 };
    if (own && ownRank === null && (h === own || h.endsWith(`.${own}`))) ownRank = i + 1;
  });
  return { top: hosts, firstBig, ownRank };
}

/**
 * The letter's search sentence may run only when the page came from Google's results, a big portal
 * stands in the first three, and the lead's own site does not outrank it. Returns the portal and its
 * rank (the letter says "the first result" only at rank 1, "among the first results" otherwise).
 */
export function serpPortalAhead(s: SerpSummary | null | undefined): { portal: BigPortal; rank: number } | null {
  if (!s || s.engine !== "google" || !s.firstBig || s.firstBig.rank > 3) return null;
  if (s.ownRank !== null && s.ownRank < s.firstBig.rank) return null;
  return { portal: s.firstBig.portal, rank: s.firstBig.rank };
}
