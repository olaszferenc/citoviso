// ATTACH PHOTOS FROM OPERATOR-SUPPLIED LINKS — $0, no search (ADR-0337).
//
// WHY: the operator (or the digital colleague Neo, browsing in its own Chrome)
// FINDS a lead's portal listing or its own website by hand — but until now the
// console had no way to tie those pictures to the lead. The only button,
// "Portál-fotók újragyűjtése" (rescrapePhotos), may start a PAID web search via
// enrichPortal when the lead has fewer than 6 known listings, and Places is paid
// too. Owner ruling 2026-10-07: "NEM FIZETEK. FEJLESSZÜNK".
//
// WHAT: read EXACTLY the given URLs and nothing else.
//   - A known portal listing → the existing reader (readPortalListing): the same
//     entity-match gate, band rules, photo filters and provenance "portal". A
//     human found the link, but a misattributed photo is still the worst error we
//     can make (§F.17b), so the operator's word does not bypass the gate.
//   - The business's OWN website → readOwnSitePhotos below: <img>/srcset/og:image/
//     inline background images, the same URL-deny / size / aspect / ad-size filters
//     (photoQuality.ts) and provenance "website" — not "portal" (it is not a
//     listing) and not "owner" (a scraped page is no licence; §A.1/b applies).
//
// COST: zero by construction — no webSearch, no Places, no Street View call (the
// material is recomputed from the stored Street View verdict). Pages are fetched
// through politeness.ts (robots, per-host serial gap).
//
// NO OVERWRITE: profiles merge by URL into l.portalProfiles (a fresh read wins over
// a stale one, the rest stay); curator edits on `raw` are carried across verbatim.

import { ownUnitTextOf } from "./unitText.js";
import { ownSiteTouristPortal, ownSiteUnitIdentity } from "./ownSiteUnitStep.js";
import { leadCountryConfig } from "../country.js";
import { lexList } from "../countryLexicon.js";
import type { PortalLocale } from "./sources/portals/politeness.js";
import { sql } from "kysely";
import { db } from "../db/client.js";
import { ENGINE_HOME_REDIRECT, brandTokens, captionBelongsToOther, phoneKey as listingPhoneKey, readPortalListing, twinBrands } from "./sources/portalListing.js";
import { deaccent, hasNameWord } from "./enrichPresence.js";
import { contactLinks, foundSiteUnproven, judgeFoundSite, type FoundSiteVerdict } from "./foundSiteProof.js";
import { mergeListings, mergeProfiles } from "./enrichPortal.js";
import { buildMaterial } from "./enrichMaterial.js";
import {
  heldForSharedPhotos,
  portalPhotoCount,
  portalPhotoIdentity,
  profilesAwaitingApproval,
  sameBrand,
  sharedPhotoCount,
} from "./portalPhotos.js";
import { qualificationOf } from "./persist.js";
import { classifyWebsite } from "./qualify.js";
import { getRegion, loadRegions } from "./regions.js";
import { IMAGE_EXT, NON_CONTENT_IMAGE, extractListing, ownContentOnly, tagAttr, textOf } from "./sources/portals/extract.js";
import { isSiteBuilderMedia, keepUsablePhotos } from "./sources/portals/photoQuality.js";
import { fetchPortalPage } from "./sources/portals/politeness.js";
import { hostOf, resolvePortal } from "./sources/portals/registry.js";
import type { PortalPhoto, PortalProfile, QualifiedLead, Region } from "./types.js";
import { largestFromSrcset } from "./srcset.js";
import { isTemplateImage } from "./templatePhotos.js";
import { isNonCaption } from "../engine/photoCaption.js";

/** One request may carry this many links — Neo batches leads, not 50 links per lead. */
export const MAX_LINKS = 10;
/** readOwnSitePhotos' identity refusal — attachPhotoLinks then tries the page as a listing (ADR-0511). */
export const OWN_SITE_UNPROVEN =
  "nem igazolható, hogy ez a szállás saját honlapja (nem a leadnél tárolt honlap; a domain nem a szállás nevét viseli, vagy az oldalon nincs a települése; a telefonszáma sincs rajta) — nem kötöttük a leadhez";
/** Own-site pages read per supplied link: the page itself + its gallery pages. */
const MAX_GALLERY_PAGES = 2;
/** Photos kept from one own site (a portal listing keeps its own cap in extract.ts). */
const MAX_OWN_SITE_PHOTOS = 40;

/**
 * Site-builder image CDNs. An own site built on Wix/Squarespace/Google Sites serves
 * its photos from the builder's CDN, so the cross-site rule (an image from another
 * domain is an ad) would drop the whole gallery. These hosts serve ONLY the site
 * owner's uploads, never third-party ads.
 */
// NOT listed on purpose: googleusercontent.com (also serves Google Places/Maps photos —
// an embedded review widget would be relabelled "website"), wp.com (the i0.wp.com proxy
// serves ANY site's images), cdninstagram.com (an embedded feed carries other accounts).
// The list itself lives in photoQuality.isSiteBuilderMedia (Wix, Squarespace, Webnode).

/** Shared-platform hosts: there "the same site" is the full host, not the registrable domain.
 *  Webnode serves every country's sites under its own ccTLD (x.webnode.hr, x.webnode.cz …). */
const SHARED_PLATFORM = [
  "webnode.hu", "webnode.page", "wixsite.com", "blogspot.com", "weebly.com", "business.site",
  "webnode.hr", "webnode.com", "webnode.cz", "webnode.sk", "webnode.si", "webnode.at", "webnode.it",
];

/**
 * Second-level PUBLIC SUFFIXES (a curated slice of the Public Suffix List — no PSL package is
 * installed, and these are the zones our countries' and their guests' sites live in): under
 * them the registrable domain is THREE labels (apartmani.com.hr, not com.hr — with "the last
 * two labels" every *.com.hr site was "the same site" as every other).
 * ⛔ No Hungarian second-level zone (co.hu, info.hu, hotel.hu …) is listed: the Hungarian own
 * sites keep exactly the site test they were measured with.
 */
const MULTI_LABEL_SUFFIXES = new Set([
  // Croatia (CARNet: com.hr, from.hr, iz.hr, name.hr)
  "com.hr", "from.hr", "iz.hr", "name.hr",
  // United Kingdom, Ireland-style and the Commonwealth
  "co.uk", "org.uk", "me.uk", "ltd.uk", "plc.uk", "ac.uk", "gov.uk",
  "com.au", "net.au", "org.au", "co.nz", "org.nz", "co.za",
  // Neighbours and the guests' markets
  "co.at", "or.at", "com.pl", "net.pl", "org.pl", "co.rs", "in.rs", "org.rs", "com.ro", "org.ro",
  "com.es", "org.es", "nom.es", "com.tr", "com.mt", "com.cy", "com.gr", "co.il", "co.jp", "com.br",
]);

/** Gallery-page link on an own site ("Galéria", "Képek", "Fotók", "Gallery"). */
const GALLERY_LINK = /(gal[eé]ri|gallery|fot[oó]k|k[eé]pek|photos|bilder)/i;

export interface LinkOutcome {
  readonly url: string;
  /** What was actually read (a szallas.hu link is read on its open booked.hu twin). */
  readonly readUrl?: string;
  readonly kind: "portal" | "website" | "invalid";
  readonly photos: number;
  /** Operator-facing Hungarian reason when nothing was attached. */
  readonly skipped?: string;
}

/**
 * The operator-facing reason for a portal link that gave no profile. A szallas.hu link is
 * read on its derived booked.hu twin, but not every szallas.hu property has one: the twin
 * then redirects to the booked.hu root, and the reader's "this listing does not exist"
 * blamed the szallas.hu listing, which is alive (Kakas-Dombi 2895a3ef, 33 photos, 2026-10-26;
 * 25/25 sampled live szallas.hu leads without a booked profile had no twin under their slug).
 */
export function twinSkipReason(portalLabel: string, url: string, readUrl: string, skipped: string | undefined): string {
  if (readUrl !== url && skipped === ENGINE_HOME_REDIRECT) {
    return `${portalLabel}: az adatlapot gépileg nem olvassuk (anti-bot kihívás), és nyílt booked.hu-ikre sincs ` +
      `(${readUrl} a booked.hu főoldalára irányít) — az adatlap ettől még élhet; a fotókat a saját honlapról vagy másik portálról lehet behúzni`;
  }
  return skipped ?? "az adatlap nem olvasható";
}

export interface AttachPhotoLinksResult {
  readonly ok: boolean;
  /** Operator-facing summary (Hungarian, shown as a flash on the lead page). */
  readonly message: string;
  readonly before: number;
  readonly after: number;
  readonly links: readonly LinkOutcome[];
}

/** Split a pasted blob (newlines, spaces, commas, semicolons) into candidate links. */
export function parseLinks(raw: string): { urls: string[]; invalid: string[] } {
  const urls: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  for (const token of raw.split(/[\s,;]+/).map((t) => t.trim()).filter(Boolean)) {
    const candidate = /^https?:\/\//i.test(token) ? token : `https://${token}`;
    let parsed: URL;
    try {
      parsed = new URL(candidate);
    } catch {
      invalid.push(token);
      continue;
    }
    if (!/^https?:$/.test(parsed.protocol) || !parsed.hostname.includes(".")) {
      invalid.push(token);
      continue;
    }
    parsed.hash = "";
    const key = parsed.toString();
    if (seen.has(key)) continue;
    seen.add(key);
    urls.push(key);
  }
  return { urls, invalid };
}

/**
 * The site a URL belongs to, for „is this the lead's stored website”: the host, and on Google
 * Sites (one host for every site) the /view/<name> path too — any other Sites page is someone else.
 */
function siteKey(raw: string): string | null {
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "sites.google.com") return host;
    const [kind, name] = u.pathname.split("/").filter(Boolean);
    return name ? `${host}/${kind}/${decodeURIComponent(name).toLowerCase()}` : null;
  } catch {
    return null;
  }
}

/** Is `url` on the same site as the lead's stored website (siteKey)? */
export function sameStoredSite(stored: string, url: string): boolean {
  const a = siteKey(stored);
  return a !== null && a === siteKey(url);
}

/** A Google Sites image: served without a file extension („…/sitesv-images-rt/…=w1280”). */
const GOOGLE_SITES_IMAGE = /^https:\/\/(?:sites\.google\.com\/sitesv-images-rt\/|lh\d\.googleusercontent\.com\/)/i;
/** A CMS theme's own stock picture (Drupal „themes/danland/images/slideshows/sea.jpg”), not the lodging's. */
const THEME_IMAGE = /\/themes\/[^/]+\/images\//i;

/** The registrable domain of a host: the last two labels, or three under a second-level
 *  public suffix (MULTI_LABEL_SUFFIXES); a shared platform's whole host. */
export function site2(host: string): string {
  const h = host.toLowerCase();
  if (SHARED_PLATFORM.some((p) => h === p || h.endsWith(`.${p}`))) return h.replace(/^www\./, "");
  const labels = h.split(".");
  const n = MULTI_LABEL_SUFFIXES.has(labels.slice(-2).join(".")) ? 3 : 2;
  return labels.slice(-n).join(".");
}

function absoluteUrl(raw: string, base: string): string | null {
  try {
    const u = new URL(raw.trim(), base);
    return /^https?:$/.test(u.protocol) ? u.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Every candidate image on an own-site page, in page order: <img> (lazy-load
 * attributes and the LARGEST srcset entry — own sites ship real sizes there, and
 * the first entry is usually the thumbnail), linked image files (lightboxes),
 * inline background images (old slider markup) and og:image.
 */
/**
 * Jetpack's Photon CDN (i0–i3.wp.com) serves a WordPress site's uploads as
 * `https://i0.wp.com/<site host>/<path>?resize=…` — the picture is the site's OWN upload, but
 * the cross-site rule saw the host wp.com and dropped the whole gallery (Apartman Meiszter
 * 21e0e5a7, 2026-10-27: 26 own photos, 0 kept). The CDN serves ANY site's images, so wp.com is
 * NOT allowed as such: the URL is read back to its ORIGINAL (`https://<site host>/<path>`), and
 * the same-site rule then judges the original host — another site's image stays foreign.
 */
export function withoutPhotonCdn(url: string | null): string | null {
  if (!url) return url;
  const m = /^https?:\/\/i[0-3]\.wp\.com\/([a-z0-9.-]+\.[a-z]{2,}\/[^?#]+)/i.exec(url);
  return m ? `https://${m[1]}` : url;
}

/** Where a lightbox anchor keeps its full-size image. */
const LIGHTBOX_ATTRS = ["data-src", "data-href", "data-full", "data-large", "data-original", "data-image"];

export function ownSiteImages(html: string, pageUrl: string): { url: string; caption?: string }[] {
  const body = ownContentOnly(html);
  const out: { url: string; caption?: string }[] = [];
  const seen = new Set<string>();
  // A thumbnail inside a lightbox anchor whose data attribute holds the full image is the
  // same picture twice (Diviák: 320 × 200 inside <a data-src="…_1200x1200.webp">) — skip it.
  const thumbs = new Set<string>();
  for (const m of body.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const a = `<a ${m[1]}>`;
    const full = LIGHTBOX_ATTRS.map((n) => tagAttr(a, n)).find((v) => v && IMAGE_EXT.test(v));
    if (!full) continue;
    for (const im of m[2]!.matchAll(/<img\b[^>]*>/gi)) {
      const src = tagAttr(im[0], "src");
      const abs = src ? absoluteUrl(src, pageUrl) : null;
      if (abs) thumbs.add(abs.split("?")[0]!.toLowerCase());
    }
  }
  const add = (raw: string | undefined, caption?: string): void => {
    if (!raw || raw.startsWith("data:")) return;
    const abs = withoutPhotonCdn(absoluteUrl(raw, pageUrl));
    if (abs && thumbs.has(abs.split("?")[0]!.toLowerCase())) return;
    if (!abs || !(IMAGE_EXT.test(abs) || GOOGLE_SITES_IMAGE.test(abs)) || NON_CONTENT_IMAGE.test(abs) || THEME_IMAGE.test(abs)) return;
    // an offer / banner / promo picture is never the lodging's, not even on its own site (templatePhotos ①, 11-30);
    // the own site's slider IS usually its own photos, so ② does not apply here
    if (isTemplateImage(abs, true)) return;
    // Wix serves one media file under many transform paths („…~mv2.jpg/v1/fill/w_960,…/x.jpg”):
    // the media id is the picture, so the srcset's largest and the src's thumbnail are one.
    const key = abs.split("?")[0]!.toLowerCase().replace(/(wixstatic\.com\/media\/[^/]+)\/v1\/.*$/, "$1").replace(/=[swh]\d+[^/]*$/, "");
    if (seen.has(key)) return;
    seen.add(key);
    // A file name in the alt („kep_128.jpg”, hupont) is no caption — keep none rather than it.
    const cap = caption?.trim() && !isNonCaption(caption, abs) ? caption.trim().slice(0, 200) : "";
    out.push({ url: abs, ...(cap ? { caption: cap } : {}) });
  };
  for (const m of body.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0]!;
    const attr = (name: string): string | undefined => tagAttr(tag, name) || undefined;
    const alt = attr("alt");
    const srcset = attr("data-srcset") ?? attr("srcset");
    add(srcset ? largestFromSrcset(srcset) : undefined, alt);
    add(attr("data-lazy-src") ?? attr("data-src") ?? attr("data-original") ?? attr("src"), alt);
  }
  // A lightbox anchor carries the FULL image in a data attribute, not in href (Diviák Apartman
  // a377f54f, 2026-10-27: <a href="" data-src="…_1200x1200.webp"> around a 320 × 200 thumbnail —
  // 19 gallery photos missed, the header slider kept).
  for (const m of body.matchAll(/<a\b[^>]*>/gi)) {
    const tag = m[0]!;
    for (const name of ["href", ...LIGHTBOX_ATTRS]) add(tagAttr(tag, name));
  }
  for (const m of body.matchAll(/background(?:-image)?\s*:\s*url\(\s*['"]?([^'")]+)['"]?\s*\)/gi)) add(m[1]);
  const og = /<meta[^>]+property=["']og:image["'][^>]*content=["']([^"']+)["']/i.exec(html)?.[1];
  add(og);
  return out;
}

/** Same-site links that look like the site's gallery page. */
function galleryLinks(html: string, pageUrl: string): string[] {
  const host = hostOf(pageUrl);
  const out: string[] = [];
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    const abs = absoluteUrl(m[1]!, pageUrl);
    if (!abs || hostOf(abs) !== host || IMAGE_EXT.test(abs)) continue;
    if (!GALLERY_LINK.test(abs) && !GALLERY_LINK.test(deaccent(textOf(m[2] ?? "")))) continue;
    if (abs.split("#")[0] === pageUrl.split("#")[0] || out.includes(abs)) continue;
    out.push(abs);
    if (out.length >= MAX_GALLERY_PAGES) break;
  }
  return out;
}

type LeadFacts = Pick<QualifiedLead, "name" | "city" | "phone" | "website" | "websiteStatus" | "country" | "address">;

/**
 * Read the business's OWN website for photos. The identity check is lighter than a
 * portal's scoring — an own site has no listing structure to score — but it is not
 * absent: either the host IS the lead's stored website, or the page itself proves
 * brand-named domain + the lead's own town (§F.14), or brand + the lead's phone.
 */
export async function readOwnSitePhotos(
  url: string,
  lead: LeadFacts,
  region: Region,
  // found: the URL is a site the house FOUND (e-mail domain, honlapcheck, domain guess), not the lead's stored
  // website — only foundSiteProof's hard identity counts (coordinator 2026-12-05, pannonianyp.hu)
  opts: { readonly found?: boolean } = {},
): Promise<{ profile?: PortalProfile; skipped?: string; foundVerdict?: FoundSiteVerdict }> {
  const host = hostOf(url);
  if (!host) return { skipped: "értelmezhetetlen URL" };

  // ADR-0437: the page is requested in the lead's country's language; no layer row = not read.
  const loc = leadCountryConfig(lead, region);
  if (!loc) return { skipped: "a lead országa nincs az ország-rétegben" };
  let { page, reason } = await fetchPortalPage(url, { locale: loc });
  if (!page) return { skipped: readableFailure(reason) };

  // IDENTITY (§F.17b — jog-provenance review 2026-10-07): an unknown host is not
  // automatically the business's own site — it may be a town portal or an aggregator
  // listing several places, and every image of an accepted page is attributed. So a
  // brand word on the page is NOT enough; the site must be the lead's stored own site,
  // or be NAMED after the business (brand word / full name in the domain) with the lead's
  // own town on the page, or print the lead's phone number next to its brand.
  // The lead's STORED website, when it is an own site and not a portal — whatever the (possibly
  // stale) websiteStatus says (Strand Közeli Faház c5f603cc, Cuki apartman eb7b6ab6, 2026-10-27:
  // the stored website WAS this link, the status said „none”, the link was refused).
  const stored = lead.website && classifyWebsite(lead.website) === "has_own" ? lead.website : null;
  const knownOwn = stored !== null && (sameStoredSite(stored, url) || sameStoredSite(stored, page.finalUrl));

  // A PLACE NAME IS NO BRAND (ADR-0512) — ownSitePlaceRule below decides when only a HARD identifier may prove the site.
  const placeRule = ownSitePlaceRule(lead, url, page.finalUrl, loc.iso2);
  const brands = brandTokens(lead.name, loc.iso2);
  const nameInDomain = placeRule.nameInDomain;
  const addressOnPage = (hay: string): boolean => {
    const a = deaccent((lead.address ?? "").toLowerCase());
    const num = /\b(\d{1,4}[a-z]?)\b/.exec(a)?.[1];
    const street = a.replace(/\d.*$/, "").split(/[^a-z]+/).filter((w) => w.length >= 4).sort((x, y) => y.length - x.length)[0];
    return !!num && !!street && hay.includes(street) && new RegExp(`\\b${num}\\b`).test(hay);
  };
  const identityOf = (html: string): boolean => {
    if (opts.found) return foundSiteUnproven(html, lead, loc, page?.finalUrl ?? url) === null;
    if (knownOwn) return true;
    const hay = deaccent(textOf(html).toLowerCase());
    // The lead's number in ITS country's plan (the HU key is the historic last 9 digits).
    const key = listingPhoneKey(lead.phone ?? undefined, loc);
    const phoneOnPage = key !== undefined && textOf(html).replace(/\D/g, "").includes(key);
    if (placeRule.hardOnly) return phoneOnPage || addressOnPage(hay);
    // The lead's OWN town only (ADR-0043) — never the region fallback of geoTerms.
    const townTokens = deaccent((lead.city ?? "").toLowerCase()).split(/[^a-z0-9]+/).filter((t) => t.length >= 4);
    if (nameInDomain && townTokens.some((t) => hay.includes(t))) return true;
    return phoneOnPage && brands.some((t) => hasNameWord(hay, t));
  };

  let candidates = ownSiteImages(page.html, page.finalUrl);
  // A site built by JavaScript (Wix, booking-engine builders) ships an empty shell:
  // render it once (local headless Chromium — free) before calling it photo-less.
  if (!candidates.length || !identityOf(page.html)) {
    const rendered = await fetchPortalPage(url, { render: true, locale: loc });
    if (rendered.page) {
      page = rendered.page;
      candidates = ownSiteImages(page.html, page.finalUrl);
    }
  }
  if (opts.found && !identityOf(page.html)) {
    // the phone / address of a found site usually live on its contact page: read up to two, judged with the home page
    let joined = page.html;
    for (const link of contactLinks(page.html, page.finalUrl)) {
      const c = await fetchPortalPage(link, { locale: loc });
      if (c.page) joined += c.page.html;
    }
    const j = judgeFoundSite(joined, lead, loc, page.finalUrl);
    if (j.verdict !== "VAN") return { skipped: j.why, ...(j.verdict ? { foundVerdict: j.verdict } : {}) };
  } else if (!identityOf(page.html)) {
    return {
      skipped: brandTokens(lead.name, loc.iso2).length
        ? OWN_SITE_UNPROVEN
        : "a lead neve csupa általános szó, az oldal nem azonosítható vele — nem kötöttük a leadhez",
    };
  }

  // An Appartman.hu builder site lists its gallery in a public JSON (appartmanImages) — read
  // it instead of rendering the page: no browser, $0 (Fecske Kabin, 2026-10-28).
  {
    const seen = new Set(candidates.map((c) => c.url.split("?")[0]!.toLowerCase()));
    for (const img of await appartmanImages(page.html, page.finalUrl, loc)) {
      if (!seen.has(img.url.split("?")[0]!.toLowerCase())) candidates.push(img);
    }
  }

  for (const gallery of galleryLinks(page.html, page.finalUrl)) {
    const g = await fetchPortalPage(gallery, { locale: loc });
    if (!g.page) continue;
    const seen = new Set(candidates.map((c) => c.url.split("?")[0]!.toLowerCase()));
    for (const img of ownSiteImages(g.page.html, g.page.finalUrl)) {
      if (!seen.has(img.url.split("?")[0]!.toLowerCase())) candidates.push(img);
    }
  }

  const pageSite = site2(hostOf(page.finalUrl) ?? host);
  const dropped: string[] = [];
  const own = candidates.filter((img) => {
    const imgHost = hostOf(img.url) ?? "";
    const sameSite = site2(imgHost) === pageSite;
    // Google Sites keeps the site's uploads on googleusercontent.com — allowed ONLY on a Sites page
    // (elsewhere that host also serves Google Maps photos, see the note above).
    const builderCdn = isSiteBuilderMedia(imgHost) || (/(?:^|\.)sites\.google\.com$/.test(hostOf(page!.finalUrl) ?? host) && /\.googleusercontent\.com$/.test(imgHost));
    if (!sameSite && !builderCdn) {
      dropped.push(`idegen domain képe (${imgHost})`);
      return false;
    }
    if (captionBelongsToOther(img.caption, lead.name, [], loc.iso2)) {
      dropped.push("a felirat másik szálláshelyet nevez meg");
      return false;
    }
    return true;
  });
  // The page is verified to be this business's own site, so — like a high-band
  // listing — the relaxed size floor applies (older own sites rarely reach 800 px).
  const asPhotos: PortalPhoto[] = own.map((img) => ({
    url: img.url,
    provenance: "website",
    sourceUrl: page!.finalUrl,
    portalHost: hostOf(page!.finalUrl) ?? host,
    ...(img.caption ? { caption: img.caption } : {}),
    vouched: true,
  }));
  // portalHost is deliberately NOT passed to the size/shape judge: the cross-site
  // rule ran above with the site-builder CDN allowance.
  const kept = await keepUsablePhotos(
    asPhotos.map(({ portalHost: _h, ...p }) => p),
    (_p, why) => dropped.push(why),
  );
  // Largest first before the cap: site builders print a thumbnail AND link the
  // original, and the cap must not keep 40 thumbnails while dropping the originals.
  const longEdge = (p: { width?: number; height?: number }): number => Math.max(p.width ?? 0, p.height ?? 0);
  const photos = [...kept]
    .sort((a, b) => longEdge(b) - longEdge(a))
    .slice(0, MAX_OWN_SITE_PHOTOS)
    .map((p) => ({ ...p, portalHost: hostOf(page!.finalUrl) ?? host })) as PortalPhoto[];
  if (dropped.length) {
    console.log(`      saját honlap ${host}: ${photos.length}/${candidates.length} kép megtartva, ${dropped.length} eldobva`);
  }

  const extracted = extractListing(page.html, page.finalUrl, lead.name, loc);
  // a tourist portal's page names the town's lodgings: no unit text (ownSiteUnitStep's rule)
  const unitText = (loc && ownSiteTouristPortal(loc.iso2, url, page.finalUrl)) || !ownSiteUnitIdentity(lead, page.finalUrl) ? "" : ownUnitTextOf(page.html, lead.name);
  const profile: PortalProfile = {
    portal: "own_site",
    portalHost: hostOf(page.finalUrl) ?? host,
    url: page.finalUrl,
    ...(extracted.title ? { title: extracted.title } : {}),
    // Photos only: the own site's prose, prices and rooms are not read into facts
    // here (an outdated site's prices are the very thing we must not quote).
    // …but WHAT IT LETS is read (Terv-kép 12-07): the unit text feeds the letting-unit decision only, never the copy.
    ...(unitText ? { unitText } : {}),
    rooms: [],
    amenities: [],
    prices: [],
    photos,
    reviews: [],
    matchConfidence: 1,
    matchBand: "high",
    matchReasons: [
      knownOwn
        ? "operátor által megadott link — a leadnél tárolt saját honlap"
        : "operátor által megadott link — a domain a szállás nevét viseli és az oldal a települését, vagy az oldalon a neve és a telefonszáma áll",
    ],
    needsReview: false,
    extractor: "dom",
    fetchedAt: new Date().toISOString(),
  };
  return { profile };
}

/** The fetcher's terse reason, worded for the operator. */
function readableFailure(reason: string | undefined): string {
  if (!reason) return "az oldal nem olvasható";
  if (/^HTTP 40[13]$/.test(reason)) return `az oldal elutasította a gépi olvasást (${reason}) — nem kerüljük meg`;
  if (reason === "HTTP 404") return "az oldal nem létezik (HTTP 404) — ellenőrizd a linket";
  if (/^HTTP 5/.test(reason)) return `az oldal szervere hibát adott (${reason}) — később újrapróbálható`;
  return reason;
}

/**
 * A PLACE NAME IS NO BRAND (ADR-0512, 2026-11-28). „Insel Brac” ↔ bracinfo.com/de/sutivan and „Villa Lapis Hvar” ↔
 * hvar.com/hvar-beaches/… passed as own sites: a brand word in the domain + the town on the page — but the word was a
 * place. `hardOnly`: the site may be proven only by the lead's phone or its street + house number on the page — when
 * the page is shaped like a destination / tourist portal (lexicon touristPortalPatterns, host + path), or when every
 * brand word of the lead is a place (lexicon placeNameWords, or a word of its own town) and the domain does not carry
 * the lead's FULL name (villamorepucisca.se is „Villa More Pucisca”'s own). `nameInDomain` counts only the lead's
 * non-place brand words (or its full name). Pure — the recheck script asks the very same rule.
 */
export function ownSitePlaceRule(
  lead: Pick<QualifiedLead, "name" | "city">,
  url: string,
  finalUrl: string,
  iso: string | null,
): { hardOnly: boolean; nameInDomain: boolean; why: string | null } {
  const host = hostOf(url) ?? "";
  const hostCompact = host.replace(/[^a-z0-9]/g, "");
  const compactName = deaccent(lead.name.toLowerCase()).replace(/[^a-z0-9]/g, "");
  const fullNameInDomain = compactName.length >= 6 && hostCompact.includes(compactName);
  const townWords = deaccent((lead.city ?? "").toLowerCase()).split(/[^a-z0-9]+/).filter((t) => t.length >= 3);
  const placeWords = new Set([...lexList(iso, "placeNameWords").map((w) => deaccent(w.toLowerCase())), ...townWords]);
  const brands = brandTokens(lead.name, iso);
  const isPlace = (t: string) => placeWords.has(deaccent(t.toLowerCase()));
  const nameInDomain = fullNameInDomain || brands.some((t) => !isPlace(t) && hostCompact.includes(t.replace(/[^a-z0-9]/g, "")));
  const touristRe = lexList(iso, "touristPortalPatterns");
  const tourist = (u: string): boolean => {
    let hp = u;
    try { const x = new URL(u); hp = x.hostname + x.pathname; } catch { /* the raw string */ }
    return touristRe.some((p) => new RegExp(p, "i").test(deaccent(hp.toLowerCase())));
  };
  if (tourist(url) || tourist(finalUrl)) return { hardOnly: true, nameInDomain, why: "turisztikai/úti-portál alakú oldal" };
  if (brands.length > 0 && brands.every(isPlace) && !fullNameInDomain) return { hardOnly: true, nameInDomain, why: "a lead neve csupa helynév" };
  return { hardOnly: false, nameInDomain, why: null };
}

/** Portal or own site? The registry decides for known portals; qualify.ts for the rest. */
function linkKind(url: string, lead: LeadFacts): "portal" | "website" {
  const host = hostOf(url);
  if (lead.websiteStatus === "has_own" && lead.website && hostOf(lead.website) === host) return "website";
  if (resolvePortal(url).id !== "generic_portal") return "portal";
  return classifyWebsite(url) === "has_own" ? "website" : "portal";
}

/**
 * Attach the photos behind the given links to ONE persisted lead. Never searches,
 * never pays. Every link gets its own verdict, so a flash can say which one failed
 * and why instead of failing silently.
 */
/**
 * Appartman.hu builder sites (Next.js, „appartman.b-cdn.net”) ship an empty shell: the gallery
 * comes from a public JSON — `/x/hotels/<slug>/images` and, per unit, `/x/rooms/<id>/images`
 * (Fecske Kabin 30a461c4, 2026-10-28: static HTML 1 image, the JSON 21 + 12). The slug is the
 * page's own `__NEXT_DATA__` query. Same politeness as every page read (robots, one request per
 * host with a gap). Pure parse in `appartmanSlug`, the reads here.
 */
export function appartmanSlug(html: string): string | null {
  if (!html.includes("appartman.b-cdn.net")) return null;
  const m = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  if (!m) return null;
  try {
    const slug = (JSON.parse(m[1]!) as { query?: { slug?: unknown } }).query?.slug;
    return typeof slug === "string" && /^[a-z0-9-]{1,80}$/i.test(slug) ? slug : null;
  } catch {
    return null;
  }
}

const APPARTMAN_MAX_ROOMS = 8;
async function appartmanImages(html: string, pageUrl: string, locale: PortalLocale): Promise<{ url: string; caption?: string }[]> {
  const slug = appartmanSlug(html);
  if (!slug) return [];
  const origin = new URL(pageUrl).origin;
  const readJson = async (path: string): Promise<unknown> => {
    const r = await fetchPortalPage(`${origin}${path}`, { locale });
    if (!r.page) return null;
    try { return JSON.parse(r.page.html); } catch { return null; }
  };
  const urlsOf = (j: unknown): string[] =>
    Array.isArray(j)
      ? (j as { url?: unknown; order?: unknown }[])
          .filter((x) => typeof x?.url === "string" && /^https:\/\/appartman\.b-cdn\.net\//.test(x.url as string))
          .sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0))
          .map((x) => x.url as string)
      : [];
  const out = urlsOf(await readJson(`/x/hotels/${slug}/images`)).map((url) => ({ url }));
  const rooms = await readJson(`/x/hotels/${slug}/rooms`);
  if (Array.isArray(rooms)) {
    for (const room of rooms.slice(0, APPARTMAN_MAX_ROOMS) as { id?: unknown }[]) {
      if (typeof room?.id !== "number") continue;
      for (const url of urlsOf(await readJson(`/x/rooms/${room.id}/images`))) out.push({ url });
    }
  }
  return out;
}

export async function attachPhotoLinks(leadId: string, rawLinks: string): Promise<AttachPhotoLinksResult> {
  const { urls, invalid } = parseLinks(rawLinks);
  const invalidOutcomes: LinkOutcome[] = invalid.map((u) => ({
    url: u,
    kind: "invalid",
    photos: 0,
    skipped: "nem értelmezhető webcím",
  }));
  if (!urls.length) {
    return {
      ok: false,
      message: invalid.length
        ? `Nem értelmezhető webcím: ${invalid.join(", ")} — teljes címet adj meg (pl. https://…).`
        : "Nem adtál meg linket — illeszd be a portál-adatlap vagy a saját honlap címét.",
      before: 0,
      after: 0,
      links: invalidOutcomes,
    };
  }
  if (urls.length > MAX_LINKS) {
    return {
      ok: false,
      message: `Egyszerre legfeljebb ${MAX_LINKS} linket olvasunk be (most ${urls.length} jött) — oszd el több körre.`,
      before: 0,
      after: 0,
      links: invalidOutcomes,
    };
  }

  const row = await db.selectFrom("lead").select(["id", "raw"]).where("id", "=", leadId).executeTakeFirst();
  if (!row) return { ok: false, message: "Nincs ilyen lead.", before: 0, after: 0, links: invalidOutcomes };
  const before = (typeof row.raw === "string" ? JSON.parse(row.raw) : row.raw) as QualifiedLead;

  await loadRegions(true);
  let region: Region;
  try {
    region = getRegion(before.region);
  } catch {
    return {
      ok: false,
      message: `Ismeretlen régió: „${before.region}" — a régiónak léteznie kell a region táblában.`,
      before: 0,
      after: 0,
      links: invalidOutcomes,
    };
  }

  const outcomes: LinkOutcome[] = [...invalidOutcomes];
  const portalProfiles: PortalProfile[] = [];
  const siteProfiles: PortalProfile[] = [];
  for (const url of urls) {
    const kind = linkKind(url, before);
    let readUrl = url;
    try {
      if (kind === "portal") {
        const adapter = resolvePortal(url);
        if (adapter.access === "challenge_protected") {
          // Same rule as findPortalCandidates: never get around the anti-bot wall,
          // read the engine's OPEN twin when it has one (szallas.hu ↔ *.booked.hu).
          const twin = adapter.openTwin?.(url);
          if (!twin) {
            outcomes.push({ url, kind, photos: 0, skipped: `${adapter.label}: gépi olvasás elutasítva (anti-bot kihívás), és nincs nyílt ikeroldala` });
            continue;
          }
          readUrl = twin;
        }
        const r = await readPortalListing(readUrl, before, region);
        if (r.profile) portalProfiles.push(r.profile);
        outcomes.push({
          url,
          ...(readUrl !== url ? { readUrl } : {}),
          kind,
          photos: r.profile?.photos.length ?? 0,
          ...(r.profile
            ? r.profile.needsReview
              ? { skipped: "közepes egyezés — az adatlapot rögzítettük, de a fotóit kurátori jóváhagyásig nem tulajdonítjuk a leadnek" }
              : {}
            : { skipped: twinSkipReason(adapter.label, url, readUrl, r.skipped) }),
        });
      } else {
        const r = await readOwnSitePhotos(url, before, region);
        if (r.profile) siteProfiles.push(r.profile);
        // NOT THE OWN SITE → maybe SOMEONE ELSE'S PAGE ABOUT THIS LEAD (ADR-0511, 2026-11-28): prod,
        // 118 HR links refused here were travel agencies' / portals' listings the registry does not
        // know (ceskekormidlo.cz, geovita.cz, check24.de). Such a link goes through the portal
        // reader's entity gate (name, town, pin, phone, house number) like any listing — never as
        // an owner asset, and never the lead's stored website (that one is the own site by rule).
        if (!r.profile && r.skipped === OWN_SITE_UNPROVEN && !sameStoredSite(before.website ?? "", url)) {
          const p = await readPortalListing(url, before, region, { unknownHostAsListing: true });
          if (p.profile) {
            portalProfiles.push(p.profile);
            outcomes.push({
              url,
              kind: "portal",
              photos: p.profile.photos.length,
              ...(p.profile.needsReview ? { skipped: `nem saját honlap, adatlapként: ${p.profile.matchReasons?.slice(-1)[0] ?? "közepes egyezés"}` } : {}),
            });
            continue;
          }
          outcomes.push({ url, kind, photos: 0, skipped: `${OWN_SITE_UNPROVEN}; adatlapként sem: ${p.skipped ?? "nem azonosítható"}` });
          continue;
        }
        outcomes.push({
          url,
          kind,
          photos: r.profile?.photos.length ?? 0,
          ...(r.profile ? {} : { skipped: r.skipped ?? "az oldal nem olvasható" }),
        });
      }
    } catch (err) {
      outcomes.push({ url, kind, photos: 0, skipped: `hiba olvasás közben: ${(err as Error).message}` });
    }
  }

  // The batch's shared-photo-set guard (enrichPortal) sees one batch; a link pasted in the
  // console is checked against every OTHER stored lead instead (portalPhotos.SHARED_SET_MIN).
  const leadIso = leadCountryConfig(before, region)?.iso2 ?? null;
  for (let i = 0; i < portalProfiles.length; i++) {
    const p = portalProfiles[i]!;
    if (p.needsReview || !p.photos.length) continue;
    const { ids, leads } = await photosOnOtherLeads(leadId, p.photos.map((ph) => ph.url), twinBrands(before.name, before.city, leadIso), before, leadIso);
    const shared = sharedPhotoCount(p, ids);
    if (!shared) {
      // ③ (templatePhotos, 11-30): ONE picture a non-twin neighbour holds too is the portal's, not this lodging's
      if (ids.size) portalProfiles[i] = { ...p, photos: p.photos.filter((ph) => !ids.has(portalPhotoIdentity(ph.url))) };
      continue;
    }
    portalProfiles[i] = heldForSharedPhotos(p, shared, leads);
    const o = outcomes.find((x) => x.url === p.url || x.readUrl === p.url);
    if (o) Object.assign(o, { photos: 0, skipped: `ugyanez a fotókészlet ${leads} másik leadnél is szerepel — gyűjtőoldal gyanú, kurátori jóváhagyásig a fotók nem kerülnek a leadhez` });
  }

  // ③ on the own site too: a picture a non-twin neighbour's page holds is a theme's / a portal's, not this lodging's
  for (let i = 0; i < siteProfiles.length; i++) {
    const p = siteProfiles[i]!;
    if (!p.photos.length) continue;
    const { ids } = await photosOnOtherLeads(leadId, p.photos.map((ph) => ph.url), twinBrands(before.name, before.city, leadIso), before, leadIso);
    if (ids.size) siteProfiles[i] = { ...p, photos: p.photos.filter((ph) => !ids.has(portalPhotoIdentity(ph.url))) };
  }

  const beforeCount = portalPhotoCount(before);
  const found = [...portalProfiles, ...siteProfiles];
  const after = found.length ? await saveProfiles(leadId, before, found, portalProfiles) : before;
  const afterCount = portalPhotoCount(after);

  const failed = outcomes.filter((o) => o.skipped && o.photos === 0);
  const failText = failed.map((o) => `${o.url}: ${o.skipped}`).join(" · ");
  if (afterCount !== beforeCount || found.some((p) => p.photos.length)) {
    return {
      ok: true,
      message: photoCountMessage(beforeCount, afterCount) + (failed.length ? ` Nem sikerült: ${failText}` : ""),
      before: beforeCount,
      after: afterCount,
      links: outcomes,
    };
  }
  return {
    ok: false,
    message: `Egyik linkről sem lett fotó. ${failText || "Az oldalakon nem volt a szűrőkön átmenő kép."}`,
    before: beforeCount,
    after: afterCount,
    links: outcomes,
  };
}

/**
 * The flash line for a link pull that read something. The count can DROP: a re-read listing
 * replaces its stored profile, and photos that are gone or now fail the filters leave with
 * the old one — the line used to say „a fotószám nem változott” then (Neo, 2026-10-26).
 */
export function photoCountMessage(before: number, after: number): string {
  if (after > before) return `Fotók behúzva a megadott linkről — fotó: ${before} → ${after}.`;
  if (after < before) {
    return `A linkek beolvasva, a fotószám csökkent: ${before} → ${after} (a frissen olvasott adatlap a régi, ` +
      `már nem elérhető vagy a szűrőn fennakadó képeit lecserélte).`;
  }
  return `A linkek beolvasva, a fotószám nem változott (${after} fotó; a beolvasott adatlapok frissültek).`;
}

const NEIGHBOUR_BOX_DEG = 0.1;

/**
 * Which of these photos (by portalPhotoIdentity) sit on an accepted portal profile of ANOTHER
 * stored lead, and on how many leads. Path identities only (the short-path fallback keeps the
 * host and is too rare to be worth a second SQL shape).
 */
export async function photosOnOtherLeads(
  leadId: string,
  urls: readonly string[],
  /** This lead's brand words: a lead sharing one is its twin, not a list (portalPhotos.sameBrand). */
  brands: readonly string[],
  /** Where the lead is: only NEIGHBOURS are compared (a list page covers one town). */
  at: { readonly lat?: number; readonly lon?: number },
  /** The lead's country — its neighbours' brand words are read with the same trade words. */
  country?: string | null,
): Promise<{ ids: Set<string>; leads: number }> {
  const wanted = [...new Set(urls.filter(Boolean).map(portalPhotoIdentity))].filter((id) => id.startsWith("/"));
  if (!wanted.length || at.lat == null || at.lon == null) return { ids: new Set(), leads: 0 };
  // ⛔ PROD LOAD (2026-11-04): expanding every lead's profiles × photos held the 2-core VPS at
  // load 8 for 6.5 min (Neo's /photos 504s). The plain lat/lng columns narrow the set first —
  // the batch guard's own ~11 km cell (batchedRun.BATCH_CELL_DEG) — and the result is capped.
  const box = NEIGHBOUR_BOX_DEG;
  const found = await sql<{ id: string; name: string | null; city: string | null; ident: string }>`
    select distinct l.id, coalesce(nullif(trim(l.name), ''), l.raw->>'name') as name, l.raw->>'city' as city, lower(regexp_replace(split_part(ph->>'url', '?', 1), '^[a-z]+://[^/]+', '', 'i')) as ident
    from lead l
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(l.raw->'portalProfiles') = 'array' then l.raw->'portalProfiles' else '[]'::jsonb end) p
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(p->'photos') = 'array' then p->'photos' else '[]'::jsonb end) ph
    where l.id <> ${leadId}
      and l.lat between ${at.lat - box} and ${at.lat + box}
      and l.lng between ${at.lon - box} and ${at.lon + box}
      and coalesce(p->>'needsReview', 'false') <> 'true'
      and lower(regexp_replace(split_part(ph->>'url', '?', 1), '^[a-z]+://[^/]+', '', 'i')) = any(${wanted})
    limit 2000
  `.execute(db);
  const rows = found.rows.filter((r) => !sameBrand(brands, twinBrands(r.name ?? "", r.city ?? undefined, country)));
  return { ids: new Set(rows.map((r) => r.ident)), leads: new Set(rows.map((r) => r.id)).size };
}

/** Merge freshly read profiles into the lead and store it (photo count, qualification). */
async function saveProfiles(
  leadId: string,
  before: QualifiedLead,
  found: readonly PortalProfile[],
  listingProfiles: readonly PortalProfile[],
): Promise<QualifiedLead> {
  let after: QualifiedLead = {
    ...before,
    portalProfiles: mergeProfiles(before.portalProfiles, found),
    // A read portal listing is a verified footprint entry; the own site is not a listing.
    ...(listingProfiles.length ? { listings: mergeListings(before.listings, listingProfiles) } : {}),
  };
  // Recount from the stored Street View verdict — enrichMaterial would call the API.
  after = { ...after, material: buildMaterial(after, before.material?.streetView ?? false) };
  const merged = { ...(before as unknown as Record<string, unknown>), ...(after as unknown as Record<string, unknown>) };
  await db
    .updateTable("lead")
    .set({
      raw: sql`${JSON.stringify(merged)}::jsonb`,
      qualification: qualificationOf(after),
      match_confidence: after.matchConfidence ?? null,
    })
    .where("id", "=", leadId)
    .execute();
  return after;
}

/**
 * „Jóváhagyom az egyezést” (Vivien 1108db5a, 2026-10-26): a medium-band listing's photos
 * are never stored, so approving it means reading the listing AGAIN with the curator's
 * word — the same reader, the same photo filters, nothing else read, $0. A listing that
 * now scores low (the page changed) is refused, never forced through.
 */
export async function approvePortalMatch(
  leadId: string,
  profileUrl: string,
  read: typeof readPortalListing = readPortalListing,
): Promise<AttachPhotoLinksResult> {
  const fail = (message: string): AttachPhotoLinksResult => ({ ok: false, message, before: 0, after: 0, links: [] });
  const row = await db.selectFrom("lead").select(["id", "raw"]).where("id", "=", leadId).executeTakeFirst();
  if (!row) return fail("Nincs ilyen lead.");
  const before = (typeof row.raw === "string" ? JSON.parse(row.raw) : row.raw) as QualifiedLead;
  const held = profilesAwaitingApproval(before).find((p) => p.url === profileUrl);
  if (!held) return fail("Ez az adatlap nem vár jóváhagyásra (már jóváhagyták, vagy nincs a leadnél).");
  await loadRegions(true);
  let region: Region;
  try {
    region = getRegion(before.region);
  } catch {
    return fail(`Ismeretlen régió: „${before.region}" — a régiónak léteznie kell a region táblában.`);
  }
  // unknownHostAsListing: a held profile may be a foreign site read as a listing (ADR-0511) — the
  // re-read must take the same path, or every such approval dead-ends in „nem ismert portál-host".
  // The hard-identifier rule of that path still applies; the curator's word lifts only the medium band.
  const r = await read(held.url, before, region, { curatorApproved: true, unknownHostAsListing: true });
  if (!r.profile) return fail(`Az adatlap újraolvasása nem sikerült: ${r.skipped ?? "ismeretlen ok"} — a jóváhagyás nem történt meg.`);
  if (r.profile.needsReview) return fail("Az adatlap továbbra is jóváhagyásra vár — a jóváhagyás nem történt meg.");
  const beforeCount = portalPhotoCount(before);
  // The re-read may land on another final URL: replace the held profile, never keep both.
  const rest = { ...before, portalProfiles: (before.portalProfiles ?? []).filter((p) => p.url !== held.url) };
  const after = await saveProfiles(leadId, rest as QualifiedLead, [r.profile], [r.profile]);
  const afterCount = portalPhotoCount(after);
  return {
    ok: true,
    message: `Egyezés jóváhagyva (${held.portalHost}) — fotó: ${beforeCount} → ${afterCount}.`,
    before: beforeCount,
    after: afterCount,
    links: [{ url: held.url, kind: "portal", photos: r.profile.photos.length }],
  };
}
