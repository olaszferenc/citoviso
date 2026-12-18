import type { WebsiteStatus } from "./types.js";
import { countryPortalDomains } from "../country.js";
import { lexListAll, wordSetAll } from "../countryLexicon.js";
import { asciiFold } from "../text/translit.js";

/** The whole catalogue: the global list ∪ every country row's own portal hosts (ADR-0437).
 *  Every row, not just the lead's: a Hungarian listing site is a portal for any lead. */
function portalDomains(): readonly string[] {
  return [...GLOBAL_PORTAL_DOMAINS, ...countryPortalDomains()];
}

// Known booking/listing/social portals: a website on one of these is NOT an own
// site — the player is still a prime lead (portal_only).
// ADR-0437: this is the CROSS-BORDER part (global aggregators, social, meta-search,
// generated subdomain farms). Each country's own listing sites and town directories live
// in its country-layer row (country.portal_domains — the Hungarian seed moved there WITH
// its measurement notes, migrations/0133_country.sql). A new country = a new row, not an
// edit here. List entries are read four ways (see isPortalHost below).
const GLOBAL_PORTAL_DOMAINS = [
  "booking.com",
  "airbnb.",
  "tripadvisor.",
  "expedia.",
  "hotels.com",
  "agoda.",
  "facebook.com",
  "instagram.com",
  "camping.info",
  // WHITE-LABEL SUBDOMAIN FARMS (2026-08-20 dry-run): the property name sits in the
  // SUBDOMAIN (hunguesthelios.com-hotel.website), so brand-in-domain corroboration passes
  // by construction. Only the registrable domain identifies these as portals.
  "com-hotel.website",
  // BOOKING AGGREGATORS / META-SEARCH (measured on prod, 2026-10-02, A1): Google
  // Places hands these out as the "website" of a lodging that has none, and every
  // one of them was stored as a MODERN own site — ~600 leads (bluepillow alone
  // 361) hidden from the funnel as "not a target", although they are the best
  // targets we have. Search/redirect links (bluepillow/freecancellations/vio) and
  // per-property listing pages alike: none of them is a page the business controls.
  "bluepillow.com",
  "freecancellations.com",
  // an affiliate travel guide's per-property cards (QA-1 2026-12-06: tripingguide.com/view-hotel?… as „Room Dioklecijan”'s website)
  "tripingguide.com",
  "vio.com",
  "vrbo.com",
  "holidu.",
  "hometogo.",
  "e-domizil.",
  "fewo-direkt.de",
  "fewobird.de",
  "ferienhausmiete.de",
  "traum-ferienwohnungen.de",
  "kleinanzeigen.de",
  "hotel-mix.de",
  "rentalsunited.com",
  "hotelmania.net",
  "checkinstay.eu",
  "availabilitycheck.eu",
  "travellone.eu",
  "ibooked.at",
  "happycamp.com",
  "dogfriendlyretreats.com",
  "incitytravel.eu",
  // Per-property SUBDOMAIN FARMS: the property name in the subdomain makes the URL look
  // like an own site. The .com.es / .org.es hosts are a generated farm of the same kind
  // (garbled slugs such as z-nka-v-zparti-d-l-h-zak.org.es); these second-level zones are
  // matched as a whole. hotel.hu / hotelizator.com are NOT listed anywhere — measured
  // under rules A+B (MEASURED_OWN_HOSTS below).
  "bedsandhotels.com",
  "worhot.com",
  "okhotel.top",
  "com-resort.com",
  "com.es",
  "org.es",
  // RULE A without a usable rule B (front page unreachable from dev AND prod):
  // 13 DIFFERENT lodgings with no common owner or brand, each on a garbled path
  // slug (visty.site/kagylkkk, /balatonapar3) — no chain explains that sharing.
  "visty.site",
  // Company registries: a firm-data page is not a website either.
  "197.eu",
  // Cross-border listing sites whose own mailbox the contact gate verified as the lodging's (coordinator 2026-12-07:
  // care@easemytrip.com on /hotels/art-deco-pape-999061/, info@chorvatske.cz on /ubytovani/villa-rosa-korcula-…);
  // the unlisted ones are caught from the lead table by catalogueSites (contactEvidence.ts).
  "easemytrip.com",
  "chorvatske.cz",
];

/**
 * Does this URL live on a known portal? Matched on HOST LABELS, never as a naive
 * substring of the whole URL — "danubiushotels.com" contains "hotels.com" but is
 * the hotel chain's OWN site, and misfiling it as a portal turns a real customer
 * into a "no website" lead (a credibility bug, see §F).
 *
 * List entries are read four ways:
 *   "booking.com"   exact domain → host is it, or a subdomain of it
 *   "airbnb."       any TLD      → the label "airbnb" followed by a dot
 *   "zimmerinfo"    brand word   → appears inside a host LABEL (not the whole URL)
 *   "marcali.hu/…"  host + path  → only that listing branch of the host
 */
/**
 * Listing PATHS: a directory entry on someone else's site (typically a town's
 * tourism portal, e.g. keszthely.hu/szallashelyek/gizella_haz) is not an own
 * website either — the business does not control that page.
 */
// SAFE DIRECTION: if this rule ever misfires on a business's OWN deep page, the
// lead lands in none/portal_only — exactly the set enrichPresence + enrichSiteSearch
// re-examine, and they reclassify it to has_own once the page corroborates the
// brand + region. A false "no site" therefore self-heals within the same run.
//
// Only DIRECTORY FOLDERS, and only when a concrete entry follows them
// (/szallashelyek/gizella_haz). A business's own site may well have a /szallas/
// page — that is its own content, not a listing under someone else's roof.
// The folder words are every country's (lexicon `listingPathWords`; HU verbatim): a URL has no
// lead country, and a Croatian town portal's /smjestaj/<entry> is a listing for any lead.
let listingEntryRe: RegExp | null = null;
function listingEntryRe_(): RegExp {
  if (!listingEntryRe) {
    // lexListAll, not wordSetAll: a country without the key adds no folder (its trade words
    // are not directory names — "/hotel/<x>" is an own site's page).
    const words = lexListAll("listingPathWords").map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    listingEntryRe = new RegExp(`/(${words.join("|")})/[^/]+`);
  }
  return listingEntryRe;
}

/**
 * Is a bare HOST (a stored referrer: "booking.com", "www.szallas.hu") one of the catalogue's
 * portals — the global list ∪ every country row's portal_domains? Host entries only: a
 * "host/path" listing branch needs the path, which a referrer host does not carry, so the
 * town directory itself is not called a portal from its host alone.
 */
export function isPortalReferrerHost(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^www\./, "");
  if (!host) return false;
  const labels = host.split(".");
  return portalDomains().some((entry) => {
    const d = entry.toLowerCase();
    if (d.includes("/")) return false;
    if (d.endsWith(".")) return labels.includes(d.slice(0, -1));
    if (d.includes(".")) return host === d || host.endsWith(`.${d}`);
    return labels.some((l) => l.includes(d));
  });
}

/**
 * Is this the domain of an E-MAIL address at a catalogued portal (2026-11-29, owner: „szemre
 * láthatóan nem jó e-mail cím” — Négyfenyő panzió carried info@bedsandhotels.com)? A portal's
 * mailbox is the portal's, never the lodging's. Only the catalogue entries that name a WHOLE
 * domain ("bedsandhotels.com") or a brand label ("airbnb.") count here: the bare-word entries
 * ("szallashely") match inside a host, and measured on prod they would call the lodging's own
 * kuckoszallashely.hu / kehidaszallashely.hu a portal. Path entries ("host/path") are listing
 * branches of a site whose other pages are someone's own — not the whole mail domain.
 */
export function isPortalMailDomain(rawDomain: string): boolean {
  const host = rawDomain.trim().toLowerCase().replace(/^www\./, "");
  if (!host || !host.includes(".")) return false;
  const labels = host.split(".");
  return portalDomains().some((entry) => {
    const d = entry.toLowerCase();
    if (d.includes("/")) return false;
    if (d.endsWith(".")) return labels.includes(d.slice(0, -1));
    if (d.includes(".")) return host === d || host.endsWith(`.${d}`);
    return false;
  });
}

/**
 * Is this e-mail domain a catalogued portal's — or the same BRAND under another TLD (support@booked.net for the
 * booked.hu listings, cit97b73b2b 2026-12-06)? A portal's or listing service's mailbox is never the lodging's. The brand
 * is the registrable label of a WHOLE-domain catalogue entry ("booked.hu" → "booked"), five letters or more, so a short
 * label shared by unrelated sites does not count.
 */
export function isPortalBrandMailDomain(rawDomain: string): boolean {
  const host = rawDomain.trim().toLowerCase().replace(/^www\./, "");
  if (isPortalMailDomain(host)) return true;
  const parts = host.split(".");
  if (parts.length < 2) return false;
  const brand = parts[parts.length - 2]!;
  if (brand.length < 5) return false;
  return portalDomains().some((entry) => {
    const d = entry.toLowerCase();
    if (d.includes("/") || !d.includes(".") || d.endsWith(".")) return false;
    const ep = d.split(".");
    return ep.length >= 2 && ep[ep.length - 2] === brand;
  });
}

export function isPortalHost(url: string): boolean {
  let host: string;
  let pathname: string;
  try {
    const u = new URL(url);
    host = u.hostname.toLowerCase().replace(/^www\./, "");
    pathname = u.pathname.toLowerCase();
  } catch {
    return false; // unparsable → let the caller treat it as an own site candidate
  }
  // A directory ENTRY under someone else's domain is a portal entry, not an own site.
  if (listingEntryRe_().test(pathname)) return true;
  const labels = host.split(".");
  return portalDomains().some((entry) => {
    const d = entry.toLowerCase();
    // "host/path" → a listing BRANCH of a site whose other pages are someone's own.
    const slash = d.indexOf("/");
    if (slash > 0) {
      const h = d.slice(0, slash);
      return (host === h || host.endsWith(`.${h}`)) && pathname.startsWith(d.slice(slash));
    }
    if (d.endsWith(".")) {
      const brand = d.slice(0, -1);
      return labels.includes(brand);
    }
    if (d.includes(".")) return host === d || host.endsWith(`.${d}`);
    return labels.some((l) => l.includes(d));
  });
}

// FILE LINKS (A1, 2026-10-02): a shared document is not a website at all — the
// lead has no site of its own ("none", not a portal). sites.google.com is a real
// site builder and stays out of this list.
const FILE_LINK_HOSTS = ["drive.google.com", "docs.google.com", "dropbox.com", "onedrive.live.com"];

// BOT WALLS / CAPTCHA CHALLENGES (coordinator 2026-12-02): a scraper redirected to a bot-protection page saves THAT
// page's address — prod: „Vila Agneza”'s website was validate.perfdrive.com/…?ssc=…njuskalo.hr…&ssk=block@njuskalo.hr,
// and the URL's own parameter gave the lead its „contact”. Such a page is never anyone's website, and nothing read off
// it is a contact (foreignMailboxReason, contactEvidence). Cross-border vendors, not a country's: kept here.
const BOT_WALL_HOSTS = [
  "perfdrive.com",
  "captcha-delivery.com",
  "datadome.co",
  "challenges.cloudflare.com",
  "hcaptcha.com",
  "perimeterx.net",
  "px-cdn.net",
  "px-captcha.com",
  "arkoselabs.com",
  "funcaptcha.com",
  "kasada.io",
  "imperva.com",
];
const BOT_WALL_PATH_RE = /\/cdn-cgi\/challenge-platform|\/sorry\/|\/_incapsula_resource|\/captcha(\/|\.|\?|$)|[?&]__cf_chl_/i;

/** Is this URL a bot-protection / captcha challenge page (never a website, never a contact source)? Pure. */
export function isBotWallUrl(url: string | null | undefined): boolean {
  const raw = (url ?? "").trim();
  if (!raw) return false;
  let u: URL;
  try {
    u = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return false;
  }
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  return BOT_WALL_HOSTS.some((h) => host === h || host.endsWith(`.${h}`)) || BOT_WALL_PATH_RE.test(`${u.pathname}${u.search}`);
}

/**
 * Is a contact-ledger sighting „read off the own site” really from someone else's page? The stored website
 * can be an aggregator's search page or a portal entry (Places hands those out as a lodging's „website”) or a
 * bot wall: every address on it is a stranger's — prod 2026-12-03: four guests' gmail addresses ledgered as
 * accepted own_site contacts of „Tamás Apartmanház” off a freecancellations.com/search page, 98 dispatch rows
 * held as „twins”. Such a sighting is never an accepted contact, whenever it was written. Pure.
 */
export function ownSiteSightingIsForeign(c: { readonly source?: string | null; readonly sourceUrl?: string | null }): boolean {
  if (c.source !== "own_site") return false;
  const url = (c.sourceUrl ?? "").trim();
  if (!url) return false;
  return isBotWallUrl(url) || isPortalHost(/^[a-z]+:\/\//i.test(url) ? url : `https://${url}`);
}

// URL SHORTENERS / redirectors: the host says nothing about whose page it is — the
// redirect TARGET does. classifyWebsite cannot fetch (it is pure), so callers that
// can follow redirects do so first (resolveShortLink in requalify-websites.mts);
// unresolved, a short link stays a has_own candidate (the safe direction, see above).
const SHORTENER_HOSTS = ["tinyurl.com", "bit.ly", "goo.gl", "t.ly", "rb.gy", "is.gd", "cutt.ly", "redirect.viglink.com"];

export function hostMatches(host: string, list: readonly string[]): boolean {
  return list.some((d) => host === d || host.endsWith(`.${d}`));
}

export function hostOfUrl(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** Is this a link shortener / redirector whose target decides the verdict? */
export function isShortLink(website: string): boolean {
  const host = hostOfUrl(website);
  return host !== null && hostMatches(host, SHORTENER_HOSTS);
}

/**
 * RULE A — SHARED HOST, a CANDIDATE detector (A1, measured on prod 2026-10-02; owner
 * rule via the coordinator: "a host is a portal if several DIFFERENT leads point at
 * it, or its front page lists several lodgings / is a booking intermediary").
 *
 * Measured, rule A cannot DECIDE on its own: over the 2 360 prod leads it flagged ~70
 * hosts, and about 25 of them are one owner's or one chain's OWN site with several
 * units (danubiushotels.com, hunguesthotels.hu, balatontourist.hu, honvedudulo.hu,
 * lschotel.hu = "Luxury Spa Conference", tihanyiapatsag.hu, two "Princess" records on
 * szallassiofokon.hu …). Auto-flipping them would tell a chain hotel "we found no
 * site of yours" — the credibility bug in the other direction. So rule A only names
 * the CANDIDATES (requalify-websites.mts lists them); rule B — the front page,
 * measured — decides, and its verdict is recorded in the portal catalogue with evidence.
 *
 * Name test: a lead's link is FOREIGN when no distinctive word of its name appears
 * in the host (abbazia-clubhotel.hu carries 7 buildings, all named "Abbázia" → not
 * foreign); a host is a candidate when ≥2 different businesses reach it that way.
 */
// The generic words are every country's (lexicon `foreignLinkGenericWords`; HU verbatim): the
// stock this runs over has no single country, and a trade word of any language is no brand.
let genericNameWords: ReadonlySet<string> | null = null;
export function nameTokens(name: string): string[] {
  genericNameWords ??= wordSetAll("foreignLinkGenericWords");
  const generic = genericNameWords;
  // A Greek / Cyrillic name in Latin first: hosts are ASCII, and the split would drop every letter.
  return asciiFold(name)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !generic.has(t));
}

/** Does a distinctive word of the business name appear in the host? */
export function nameInHost(name: string, website: string): boolean {
  const host = hostOfUrl(website);
  if (!host) return false;
  const labels = host.split(".");
  const flat = labels.join("").replace(/-/g, "");
  return nameTokens(name).some((t) =>
    t.length >= 3 ? flat.includes(t) : labels.some((l) => l.startsWith(t)),
  );
}

/**
 * MEASURED OWN under rule B (2026-10-02): rule-A candidates whose front page is the
 * business's OWN — a single lodging, or one operator's / chain's / institution's own
 * units (Hunguest, Danubius, Balatontourist, the Honvéd resort, an abbey, a national
 * park, a forestry, "Családias panzióink" …). Rule B's measured line: a page that lists
 * OTHER PEOPLE's lodgings (a town, a tourism body, an agency "Szállást ad ki? Legyen a
 * partnerünk!") is a portal; a page listing the owner's own units is not. Recorded so
 * the candidate detector stops re-raising a settled host; NOT a classification input
 * (classifyWebsite already says has_own for them — the guard checks that stays so).
 */
export const MEASURED_OWN_HOSTS: readonly string[] = [
  "bakonyerdo.hu", "balatonbereny.hu", "balatonfoldvariszallas.hu", "balatonhotelsiofok.hu",
  "balatontourist.hu", "bfnp.hu", "danubiushotels.com", "danubiushotels.hu", "famkovacs1.hu",
  "furedikiadohazak.hu", "h-r-camping-balaton.de", "honvedudulo.hu", "hunguesthotels.hu",
  "kksz.hu", "kristalyfurdo.hu", "lambert.hu", "linktr.ee", "lschotel.hu", "mgapartmanok.hu",
  "olcsoszallasbalatonzamardi.com", "panzioheviz.hu", "siofokpanzio.hu", "sites.google.com",
  "szallassiofokon.hu", "tengerdi.hu", "tihanyiapatsag.hu", "tutelakft.hu", "vadoctanya.hu",
  "wellnesskastely.hu",
  // Unreachable from dev AND prod — no rule-B evidence, so the safe verdict (has_own):
  // a false "no site" insults a real customer, a missed portal only delays a target.
  "balatonlelleapartment.com",
  // Round 1 (see the RULE B notes of the HU row, migrations/0133_country.sql).
  "hotelizator.com", "marcaliszallas.hu", "humtour.com", "hotel.hu",
];

/**
 * Rule-A CANDIDATES of a lead stock: hosts that ≥2 different businesses reach through a
 * foreign link and that the catalogue does not already call a portal. To be verified by
 * rule B (front page), never auto-applied — see the measurement above.
 */
export function sharedHostCandidates(
  stock: readonly { readonly name: string; readonly website?: string | null }[],
  minBusinesses = 2,
): Set<string> {
  const byHost = new Map<string, Set<string>>();
  for (const l of stock) {
    if (!l.website || nameInHost(l.name, l.website)) continue;
    const host = hostOfUrl(l.website);
    if (!host) continue;
    // A name made only of generic words ("Family" / "Hotel Family") carries no
    // identity, so such records cannot prove two DIFFERENT businesses — one key.
    const business = nameTokens(l.name).join(" ") || "(generic name)";
    if (!byHost.has(host)) byHost.set(host, new Set());
    byHost.get(host)!.add(business);
  }
  return new Set(
    [...byHost]
      .filter(
        ([h, b]) =>
          b.size >= minBusinesses &&
          !isPortalHost(`https://${h}/`) &&
          // a host with a measured listing BRANCH is settled too (its other pages are own)
          !portalDomains().some((d) => d.includes("/") && hostMatches(h, [d.slice(0, d.indexOf("/"))])) &&
          !hostMatches(h, MEASURED_OWN_HOSTS) &&
          !hostMatches(h, SHORTENER_HOSTS) &&
          !hostMatches(h, FILE_LINK_HOSTS),
      )
      .map(([h]) => h),
  );
}

export function classifyWebsite(website?: string): WebsiteStatus {
  if (!website) return "none";
  const url = website.toLowerCase();
  const host = hostOfUrl(url);
  if (host && hostMatches(host, FILE_LINK_HOSTS)) return "none";
  if (isBotWallUrl(website)) return "none";
  if (isPortalHost(url)) return "portal_only";
  return "has_own";
}

// MVP lead rule: focus on players with no own site (none | portal_only).
// "Outdated own site" qualification is a later slice (HTTP fetch + heuristics).
export function isMvpLead(status: WebsiteStatus): boolean {
  return status === "none" || status === "portal_only";
}
