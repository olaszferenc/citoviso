// A PORTAL'S TEMPLATE, SLIDER AND BANNER PICTURES ARE NOT THE LODGING'S (quality colleague via the coordinator,
// 2026-11-30). Measured: a tourist portal's home page stored as a lead's website gave the own-site reader 14 images,
// among them the portal's offer slider (`/uploads/slide_offer/…`, also its og:image): an alpine lake opened the mock
// of a village on the Great Plain. The rule is general, never per lead:
//   ① ADVERTISING — a picture whose PATH carries an offer / banner / promo / sale / advert segment is never the
//      lodging's photo, on any page (own site too: measured 11-30 on prod, such own-site files were a pizza sale, a
//      bowling-cup poster, a chef's menu card);
//   ② TEMPLATE — on a portal page (not the lodging's own site) a slide / slider / slideshow / header picture, or an
//      <img> whose class / id says so, is the portal's frame, not the listing's gallery. On the lodging's OWN site
//      the slider usually IS its own photos, so ② does not apply there;
//   ③ REPEATED — a picture that appears on several different lodgings' pages is the portal's (or a theme's), not
//      one lodging's: the same file (host + path) on at least REPEAT_LEADS leads' REPEAT_PAGES different pages
//      anywhere (measured 11-30: the true templates sit on 8–43 leads — flags, placeholders —, while 3 can be one
//      house's apartments), or on one more lead nearby that is not this lead's twin (attachPhotoLinks.photosOnOtherLeads).
// The gatherers drop such pictures (extract.domImages, attachPhotoLinks.ownSiteImages / the shared-photo guard), and
// the chain's sweep (templatePhotoStep) takes the already stored ones off the leads and regenerates their plans.

import { portalPhotoIdentity } from "./portalPhotos.js";

/** Path segments of an advertising picture (① — every page). */
export const AD_IMAGE_WORDS = ["offers?", "banners?", "promos?", "hero[-_]?promo", "akcio", "akcija", "reklam", "reklama", "adverts?"] as const;
/** Path segments / class words of a portal's frame picture (② — not on the lodging's own site). */
export const SLIDER_IMAGE_WORDS = ["slides?", "sliders?", "slideshows?", "headers?"] as const;

/** One whole segment of a path: bounded by / _ . - or the ends (so „header” matches `/header/x.jpg`, not `/headerless`). */
const segment = (words: readonly string[]): string => `(^|[/_.-])(${words.join("|")})([/_.-]|$)`;

/** The same patterns as POSIX-compatible strings for SQL (`~*`), so the sweep's candidates match the gatherers' rule. */
export const AD_IMAGE_SQL = segment(AD_IMAGE_WORDS);
export const SLIDER_IMAGE_SQL = segment(SLIDER_IMAGE_WORDS);
const AD_RE = new RegExp(AD_IMAGE_SQL, "i");
const SLIDER_RE = new RegExp(SLIDER_IMAGE_SQL, "i");
const TAG_WORD_RE = new RegExp(`(^|[\\s_-])(${[...AD_IMAGE_WORDS, ...SLIDER_IMAGE_WORDS, "carousel", "swiper-slide"].join("|")})([\\s_-]|$)`, "i");

/** Repetition anywhere (③): this many different leads, on this many different pages. */
export const REPEAT_LEADS = 5;
export const REPEAT_PAGES = 5;

/** The key a repetition is counted by: host + path, lower case, no scheme / www / query (a bare path like
 *  „/images/4.jpg” is a different picture on every site — measured 11-30, it made three unrelated leads „repeat”). */
export function repeatKey(url: string): string {
  return url.toLowerCase().split("#")[0]!.split("?")[0]!.replace(/^[a-z]+:\/\//, "").replace(/^www\./, "");
}
/** repeatKey in SQL over a photo's `url`. */
export const REPEAT_KEY_SQL_OF = (col: string): string =>
  `regexp_replace(regexp_replace(lower(split_part(split_part(${col}, '#', 1), '?', 1)), '^[a-z]+://', ''), '^www\\.', '')`;

/** The picture's path (lower case, no host, no query) — the photo identity the shared-photo guard uses. */
export function imagePath(url: string): string {
  return portalPhotoIdentity(url);
}

/** ① / ② by the picture's path. `onOwnSite`: the page is the lodging's own website (② does not apply). */
export function isTemplateImage(url: string, onOwnSite: boolean): boolean {
  const p = imagePath(url);
  return AD_RE.test(p) || (!onOwnSite && SLIDER_RE.test(p));
}

/** ② by the <img> tag itself: its class or id names a slider / banner / promo (portal pages only). */
export function isTemplateImgTag(tag: string): boolean {
  const attr = (name: string): string => new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(tag)?.[1] ?? "";
  return TAG_WORD_RE.test(attr("class")) || TAG_WORD_RE.test(attr("id"));
}
