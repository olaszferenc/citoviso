// Deterministic renderer: Recipe + SiteData → complete HTML page (ADR-0016). No AI,
// no randomness. The SAME (recipe) with demo vs. real data yields structurally
// identical HTML — the mock=live guarantee. The skin is named by the recipe.

import { withoutStarRating } from "../text/starRating.js";
import { ARCHETYPES, type RenderedSection } from "./archetypes.js";
import { CHROME_CSS, renderFooter, renderNav } from "./chrome.js";
import { EMPHASIS_CSS, PRIMITIVE_CSS, PRIMITIVES } from "./primitives.js";
import { isSampleOnly, type Photo, type Recipe, type RenderPhase, type SiteData } from "./recipe.js";
import { repeatsText } from "../text/textOverlap.js";
import { renderSeoHead, seoTitle } from "./seo.js";
import { stripTenantLegalLinks } from "./legalPages.js";
import { renderSkinFontLinks, renderSkinVars, SKINS } from "./skins.js";
import { headingKey } from "../text/headingKey.js";
export { headingKey };
import { localizeFonts } from "./fontScripts.js";
import { TEMPLATES } from "./templates.js";
import { amenityIconSvg } from "./amenityIcon.js";
import { MODULE_SLOTS, moduleSectionGroups, wholeBandBlock } from "./moduleSections.js";
import { bookingFirstOrder } from "./sectionOrder.js";
import { bookableUnits, copyOf, esc, firstSentence, galleryPhotos, hasOwnBedroomPhoto, heroPhoto, fullUnitRooms, mockUnitsUnknown, roomsAreSample, roomsForMock, roomTypeName, sampleRooms, showsSpaces, spaceRooms, T, withSpaceNamedUnits } from "./templateKit.js";
import { isStockPhoto, stockAttributionOf, stockBaseHero, stockGallery, stockHeroBackdrop, stockUrl, styledStockLibrary } from "./stock.js";
import { addressWithCity, addressWithoutOwnCountry } from "./displayAddress.js";
import { withoutFilenameAlts } from "./photoCaption.js";
import { onePhoneIn } from "../text/phoneCountry.js";
import { AMENITY_CATALOG } from "../tenant/amenityCatalog.js";
import { countryConfigSync } from "../country.js";
import { jsonForScript } from "../text/jsonForScript.js";
import { hungarianBedNote, localRoomName } from "./roomNames.js";
import { setHighlightSources } from "./copyFields.js";
import { mockRatingShown } from "./rating.js";
import { scoutReviewsUrl } from "../reviews/reviewsUrl.js";

/** Templates escape their text, so compare against the escaped form. */
function escapeForCompare(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * ADR-0059 §1 — weave the module DATA into the template's native channel before
 * rendering. usp + amenities are the same content type as the highlights every
 * template already renders natively ("selling points"); appending them as separate
 * blocks was the "ugyanaz a tartalomtípus 2-3×" the owner rejected twice. The
 * merged list keeps the owner's usp first (they curated it), then the lead's real
 * highlights, then the amenities; duplicates collapse on a normalized key.
 * Deterministic — mock=live holds.
 */
function weaveSellingPoints(data: SiteData): SiteData {
  // ONLY the usp weaves in. usp = this property's UNIQUE strengths — the same
  // content type as the lead's highlights, so it belongs in the native section.
  // amenities = a general facilities CHECKLIST (wifi, parking, breakfast): a
  // different content type, so it keeps its own block. Merging both left the two
  // paid modules sharing one surface, where switching either off changed nothing
  // on the page — indistinguishable from a con (owner report 2026-08-23, §I).
  if (!data.usp?.length) return data;
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  const seen = new Set<string>();
  const tagged = [...data.usp.map((s) => [s, -1] as const), ...data.highlights.map((s, i) => [s, i] as const)].filter(
    ([s]) => !seen.has(norm(s)) && Boolean(seen.add(norm(s))),
  );
  const woven = { ...data, highlights: tagged.map(([s]) => s) };
  // The preview editor's highlight hooks must name the FIELD's index, not the list's.
  setHighlightSources(woven.highlights, tagged.map(([, i]) => i));
  return woven;
}

/**
 * The measured native-coverage stamp (ADR-0059 ①): which content types this page
 * demonstrates in the template's OWN sections. Read by the configurator so it never
 * appends a generic sample block next to a native section of the same type, and by
 * the inventory/dedup gate. Measured on the rendered page, never assumed — the
 * roomsAlreadyShown lesson generalized.
 */
function stampNativeCoverage(html: string, types: readonly string[]): string {
  if (!types.length) return html;
  return html.replace(/<body([^>]*)>/i, (m, attrs: string) =>
    attrs.includes("data-cit-native") ? m : `<body${attrs} data-cit-native="${types.join(" ")}">`,
  );
}

/**
 * A dead image URL must never surface as broken-icon-plus-alt-text (ADR-0058). Google Places
 * photo URLs expire, and a gallery photo's alt is "<name> — N. kép", so an expired image reads
 * on the page as a bare number (owner report 2026-08-23: "1,2,3,4 a galériánál — katasztrófa").
 * This framework-free runtime swaps any broken <img> for the SAME token-themed designed fill the
 * templates use for empty slots — never a false photo (§B.17). Injected once per rendered page.
 *
 * ⛔⛔ WHY IT PAINTS THE IMAGE INSTEAD OF REPLACING THE ELEMENT (measured, 2026-09-13).
 * The first version built a <div> with `position:absolute;inset:0;min-height:150px` and put it
 * into the image's PARENT. That parent is only an image frame in the templates that happen to
 * have one. On the shared room card (`li.cit-modsec__item`) — and on the transit table cell —
 * the parent IS THE WHOLE CARD, so the panel covered the room name and the description, and the
 * 150px floor pushed it out of a 110px card. Elek measured it from both sides: FK-004b H-2 (the
 * lead's eye: "a mondatból csak az »M« és a »k.« látszik") and FK-005a H-3 — i.e. the PAYING
 * customer's live page carried it too, because portal photo URLs rot there just the same.
 * The same class of bug the MINTAKÉP band already hit once and solved with a tight wrapper.
 *
 * The rule this encodes: a stand-in must inherit the layout contract of what it stands in for.
 * So the <img> STAYS — with every rule the template wrote for it (width, aspect-ratio,
 * object-fit, border-radius, grid placement, rotation) — and only its PIXELS are swapped for a
 * token-themed panel drawn as an inline SVG. A stand-in that occupies exactly the photo's box
 * cannot overflow the card or cover a sentence, on ANY template, at ANY width — it is not a
 * rule that has to be re-checked per template, it is a structural impossibility.
 * Guard: scripts/room-card-overflow-check.mts (19 templates × 3 scenarios × 2 widths).
 */
const IMG_FALLBACK_JS = `<script data-cit-imgfallback>(function(){
var cs=getComputedStyle(document.documentElement);
function tok(n,d){var v=cs.getPropertyValue(n);return (v&&v.trim())||d;}
function svg(){
var a=tok('--cit-accent','#8a8f7a'),s=tok('--cit-surface','#f3f1ec'),i=tok('--cit-ink','#2b2b2b');
return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 600" preserveAspectRatio="xMidYMid slice">'+
'<defs><radialGradient id="g1" cx="18%" cy="0%" r="95%"><stop offset="0" stop-color="'+a+'" stop-opacity=".30"/><stop offset=".6" stop-color="'+a+'" stop-opacity="0"/></radialGradient>'+
'<radialGradient id="g2" cx="100%" cy="100%" r="95%"><stop offset="0" stop-color="'+a+'" stop-opacity=".16"/><stop offset=".55" stop-color="'+a+'" stop-opacity="0"/></radialGradient></defs>'+
'<rect width="900" height="600" fill="'+s+'"/><rect width="900" height="600" fill="url(#g1)"/><rect width="900" height="600" fill="url(#g2)"/>'+
'<g transform="translate(450 300) scale(4.5) translate(-12 -12)" fill="none" stroke="'+i+'" stroke-opacity=".28" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">'+
'<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M21 15l-5-5L5 20"/></g></svg>';}
var uri=null;
function f(img){if(img.getAttribute('data-cit-filled'))return;img.setAttribute('data-cit-filled','1');
if(!uri)uri='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg());
img.removeAttribute('srcset');img.removeAttribute('sizes');img.setAttribute('src',uri);}
window.addEventListener('error',function(e){var t=e.target;if(t&&t.tagName==='IMG')f(t);},true);
document.addEventListener('DOMContentLoaded',function(){document.querySelectorAll('img').forEach(function(i){if(i.complete&&i.naturalWidth===0)f(i);});});
})();</script>`;

// ── Responsive Google photos (FK-009 E2/V4, 2026-09-26) ──────────────────────────
// The page we send out is opened on a PHONE, on mobile data: 8–17 <img> per page at
// `=s4800-w1200` (measured 553 KB for one Places photo) while a 390px screen needs 480–800px.
// The lh3 URL's size suffix is honoured by Google (measured: =w480 → 480px / 110 KB,
// =w800 → 302 KB, =w1200 → 553 KB), so the SAME photo is offered in three widths and the
// browser picks by viewport + DPR. The `-rw` flag asks for WebP: a 780×800 upload that
// Google re-encodes to a 2 034 KB JPEG comes back as 320 KB (=w780-rw) / 86 KB (=w480-rw);
// swept on the park's 34 Google photos × 3 widths: 102/102 answered 200 image/webp
// (2026-09-26). The `src` keeps the ORIGINAL URL — every consumer that reads it (liveness,
// provenance, the curator's proxy) sees the stored photo, and a browser without srcset
// support still gets the picture it always got. Nothing is stored or re-hosted (the provenance row keeps
// the original URL; memory: source portal photos die — we never write the photo store from
// here). Portal photos (hovamenjek, lake-balaton.com, apartman.hu) carry no size parameter
// and are left untouched — named in the session note, not silently "optimised".
//   <img src="…lh3…=s4800-w1200">           → + srcset (480/800/1200 w) + sizes
//   style="background-image:url('…lh3…')"  → data-cit-bg + --cit-bg-{s,m,l} custom props,
//                                             one <style data-cit-bgset> picks by width/DPR
// Pure and idempotent; the guard `scripts/photo-srcset-check.mts` measures it.
const LH3_SIZED = /^(https:\/\/lh3\.googleusercontent\.com\/[^"'\s=]+)=((?:s\d+-)?w(\d+))$/;
const LH3_WIDTHS: readonly number[] = [480, 800, 1200];
const BGSET_STYLE =
  `<style data-cit-bgset>[data-cit-bg]{background-image:var(--cit-bg-l)}` +
  `@media(max-width:480px){[data-cit-bg]{background-image:-webkit-image-set(var(--cit-bg-s) 1x,var(--cit-bg-m) 2x,var(--cit-bg-l) 3x);` +
  `background-image:image-set(var(--cit-bg-s) 1x,var(--cit-bg-m) 2x,var(--cit-bg-l) 3x)}}</style>`;

function lh3Candidates(url: string): { base: string; widths: number[] } | null {
  const m = LH3_SIZED.exec(url);
  if (!m) return null;
  const max = Number(m[3]);
  const widths = LH3_WIDTHS.filter((w) => w < max);
  widths.push(max);
  return { base: m[1]!, widths };
}

export function responsiveGooglePhotos(html: string): string {
  if (html.includes("data-cit-bgset")) return html;
  let heroSeen = false;
  let bgSeen = false;
  let out = html.replace(/<img\b([^>]*)>/gi, (tag, attrs: string) => {
    if (/\bsrcset\s*=/i.test(attrs)) return tag;
    const src = /\bsrc="([^"]+)"/i.exec(attrs);
    const c = src ? lh3Candidates(src[1]!) : null;
    if (!c) return tag;
    const lazy = /\bloading\s*=\s*"lazy"/i.test(attrs);
    // the hero: marked, or the first eager Google photo in document order — full width
    const hero = /\bdata-cit-hero-img\b/.test(attrs) || (!heroSeen && !lazy);
    if (hero) heroSeen = true;
    const srcset = c.widths.map((w) => `${c.base}=w${w}-rw ${w}w`).join(", ");
    // `auto` = the laid-out width for lazy images (Chromium); other engines fall through
    const sizes = hero ? "100vw" : "auto, (max-width: 560px) 100vw, 50vw";
    return `<img srcset="${srcset}" sizes="${sizes}"${attrs}>`;
  });
  out = out.replace(/style="background-image:url\('([^']+)'\)"/g, (decl, url: string) => {
    const c = lh3Candidates(url);
    if (!c) return decl;
    bgSeen = true;
    const at = (w: number): string => `${c.base}=w${Math.min(w, c.widths[c.widths.length - 1]!)}-rw`;
    return `data-cit-bg style="--cit-bg-s:url('${at(480)}');--cit-bg-m:url('${at(800)}');--cit-bg-l:url('${at(1200)}')"`;
  });
  if (bgSeen) out = /<\/head>/i.test(out) ? out.replace(/<\/head>/i, `${BGSET_STYLE}</head>`) : BGSET_STYLE + out;
  return out;
}

/** The lightbox's photo list (owner, 2026-11-05, Duna Vibe House „csak ötöt látok”): the
 *  template's gallery grid shows as many photos as its DESIGN holds (6 in parallax, 5 in the
 *  card-sidebar mosaic …) so the page keeps its look, but opening the gallery pages through
 *  EVERY photo of the site in the tenant's own order (Fotók tab; the gallery module's
 *  maxPhotos cap already applied upstream). One JSON island for every template — the
 *  runtime's mountGallery reads it; without it (old pages) it pages the slot's own <img>s. */
export function withGalleryPhotoList(html: string, data: SiteData): string {
  const photos = galleryPhotos(data);
  if (!photos.length || !html.includes('data-cit-module="gallery"') || !html.includes("</body>")) return html;
  const list = photos.map((p) => ({ src: p.url, alt: p.alt ?? "" }));
  return html.replace(
    "</body>",
    `<script type="application/json" data-cit-photos>${jsonForScript(list)}</script>\n</body>`,
  );
}

/**
 * A word longer than its box breaks at the box's edge instead of being cut by the section
 * (owner 2026-11-24: 20 of the 78 new mocks cut a hero headline on a phone — "KERÉKPÁRTÁROLÓVAL",
 * "BADACSONYTÖRDEMICEN", "KEDVEZMÉNYKÁRTYÁKRÓL" in an uppercase display face). `anywhere` only
 * breaks a word that cannot fit whole (a line that fits is untouched) and, unlike `break-word`,
 * also shrinks the min-content width, so a heading inside a flex item breaks too. NO automatic
 * hyphenation (owner 2026-11-24, second round): `hyphens:auto` broke ordinary words that would have
 * wrapped whole ("KÖR-NYÉKEN", "SZAU-NÁVAL", "APART-MAN" in the parallax headings) — a cut word on a
 * phone is the failure itself. The hero's longest word gets a width cap instead (templateKit.heroFit),
 * and the rendered send gate fails a heading that still breaks a word. Every template, both
 * phases — the last rule in <head>, so a template's own heading rule cannot undo it.
 */
const LONG_WORD_CSS =
  "<style data-cit-long-word>h1,h2,h3,h4,.t-quote,blockquote,figcaption{overflow-wrap:anywhere;hyphens:manual;-webkit-hyphens:manual}</style>";
// A heading whose word still breaks across two lines shrinks until it fits whole (11-26: Zalavölgye, Riva,
// Terézia, Laura, Mecsekgyöngye stood ⛔ at the render gate for „két sorba tört szó a címben” — the CSS
// above only keeps the word inside the screen, it cannot keep it in one piece). Step 6 %, floor 60 % (never under 16 px); on
// load, after fonts, and on resize. No word broken = nothing changes.
const FIT_WORDS_JS =
  "<script data-cit-fit-words>(function(){" +
  "function broken(el){var w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),n;while((n=w.nextNode())){var t=n.textContent||'',re=/\\S+/g,m;" +
  "while((m=re.exec(t))){if(m[0].length<4)continue;var r=document.createRange();r.setStart(n,m.index);r.setEnd(n,m.index+m[0].length);" +
  "var tops={},k=0,rs=r.getClientRects();for(var i=0;i<rs.length;i++){if(rs[i].width>1){var y=Math.round(rs[i].top);if(!tops[y]){tops[y]=1;k++;}}}if(k>1)return true;}}return false;}" +
  "function fit(){var els=document.querySelectorAll('h1,h2,h3,.t-quote');for(var i=0;i<els.length;i++){var el=els[i];el.style.fontSize='';" +
  "if(!el.offsetWidth||!broken(el))continue;var base=parseFloat(getComputedStyle(el).fontSize),f=1;" +
  "var lo=Math.max(0.6,16/base);while(f-0.06>=lo&&broken(el)){f-=0.06;el.style.fontSize=(base*f).toFixed(1)+'px';}}}" +
  "fit();addEventListener('load',fit);if(document.fonts&&document.fonts.ready)document.fonts.ready.then(fit);" +
  "var q;addEventListener('resize',function(){clearTimeout(q);q=setTimeout(fit,150);});})();</script>";

function withLongWordBreak(html: string): string {
  if (html.includes("data-cit-long-word")) return html;
  const withCss = html.includes("</head>") ? html.replace("</head>", `${LONG_WORD_CSS}</head>`) : html;
  return withCss.includes("</body>") ? withCss.replace("</body>", `${FIT_WORDS_JS}</body>`) : withCss;
}

function injectImgFallback(html: string): string {
  return html.includes("</body>")
    ? html.replace("</body>", `${IMG_FALLBACK_JS}</body>`)
    : html + IMG_FALLBACK_JS;
}

/**
 * A template may hand the closing booking section a one-line lead (walk-through: the
 * „Telefonon is kereshető” line): it marks a <p data-cit-booking-lead> anywhere, and the
 * line is moved right under the section's „Foglalás” heading, so it belongs to the booking
 * block instead of floating above it (owner: „ok javítsd.”, 2026-10-04). Without a booking
 * section the line stays where the template put it.
 */
function placeBookingLead(html: string): string {
  const lead = /<p [^>]*data-cit-booking-lead[^>]*>[\s\S]*?<\/p>/.exec(html);
  if (!lead) return html;
  const rest = html.replace(lead[0], "");
  const head = /<section class="cit-modsec" id="cit-booking"[^>]*><div class="cit-modsec__in"><h2>[\s\S]*?<\/h2>/.exec(rest);
  return head ? rest.replace(head[0], () => head[0] + lead[0]) : html;
}

/**
 * Weave the tenant-set module sections into a rendered page (ADR-0047).
 *
 * PREFERRED PATH — the template names the places: it plants `data-cit-slot` markers
 * where each GROUP of modules belongs, and each group is rendered there. This is why
 * a paid module reads as part of the site instead of an appendix.
 *
 * FALLBACK — a template with no markers gets the old single lump before its enquiry
 * slot. That path is measured, not assumed: scripts/module-slot-check.mts fails if a
 * template ships without markers, so the fallback cannot quietly become the norm.
 *
 * WHY THE OLD BEHAVIOUR WAS WRONG: "before the enquiry slot" sounds like "at the
 * end", but a template is free to put its CTA anywhere. On `editorial` the enquiry
 * IS the coupon near the top, so all ten module blocks landed ahead of the gallery
 * and the reviews — on live tenant pages too, not just mocks.
 */
/**
 * ADR-0061 — which modules the MOCK shows as marked, native-styled samples: every
 * module the lead could buy, wherever real data is absent. Real data always wins;
 * the live phase gets an empty set, so nothing sample-like can reach a tenant page.
 * The map is listed only when we hold REAL location data to feed it.
 */
function demoModuleSamples(
  data: SiteData,
  phase: RenderPhase,
  /**
   * ADR-0089 tenant-admin preview: the sample keys the caller EXPLICITLY allows.
   * When given it decides on its own (the phase no longer gates) — the tenant's
   * "how would this look" preview is neither a cold mock nor a live page, and it
   * must show exactly the modules currently in the cart, not every sellable one.
   * Absent, behaviour is unchanged: samples only on the mock, never on live.
   */
  allow?: ReadonlySet<string>,
  /**
   * Sample keys the caller FORBIDS (module-sales switch, owner decree 2026-09-06):
   * a not-sellable module must not appear as an ALL-IN sample in the mock (§I).
   * Subtract-only — unlike `allow` it never widens the phase gate, so it is safe
   * to pass on any phase.
   */
  deny?: ReadonlySet<string>,
): Set<string> {
  const s = new Set<string>();
  if (!allow && phase !== "mock") return s;
  const ok = (k: string) => (!allow || allow.has(k)) && !deny?.has(k);
  // Booking joins the samples on the PREVIEW path (`allow` present) even when
  // real config exists: the preview's question is "how would the calendar look",
  // and a tenant with zero bookings would get an all-free — blank — answer
  // (measured 2026-09-08 on the Dencs preview). The section then renders with
  // the tenant's own units but clearly-labelled minta-foglaltság; the live page
  // is untouched (no `allow` there).
  if ((!data.booking || !!allow) && ok("booking")) s.add("booking");
  if (!data.rooms?.length && ok("rooms")) s.add("rooms");
  if (!data.hours && ok("hours")) s.add("hours");
  if (!data.pricing && ok("pricing")) s.add("pricing");
  if (!data.poi?.length && ok("poi")) s.add("poi");
  if (!data.amenities?.length && ok("amenities")) s.add("amenities");
  if (!data.newsletter && ok("newsletter")) s.add("newsletter");
  if (!data.reviewForm && ok("review-form")) s.add("review-form");
  if (!data.location && (data.geo || data.contact.address) && ok("map")) s.add("map");
  return s;
}

/**
 * Anchor the template's NATIVE selling-points section as the amenities/usp module's
 * surface (owner report 2026-08-23, §I).
 *
 * ADR-0059 sends amenities + usp INTO the template's own highlights section, which
 * left those two modules with no anchor at all: switching them off in the
 * configurator changed nothing on the page, so the prospect would pay for something
 * they never saw move. Anchoring is measured, not assumed — we find where the first
 * highlight actually rendered and stamp the <section> containing it.
 */
function stampSellingPointsAnchor(html: string, data: SiteData): string {
  if (!data.highlights.length || /data-cit-module="usp"/.test(html)) return html;
  const needle = escapeForCompare(data.highlights[0]!);
  // Walk EVERY occurrence, not just the first (T-1 matrix, 2026-10-01): `dopamine`
  // prints the first highlight as a hero sticker outside any <section>, and stopping
  // there left the paid usp module without an anchor on every dopamine page. An
  // occurrence counts only when a <section> actually ENCLOSES it — the nearest
  // preceding one may already be closed, and stamping that would mark a stranger.
  for (let at = html.indexOf(needle); at >= 0; at = html.indexOf(needle, at + needle.length)) {
    const open = html.lastIndexOf("<section", at);
    if (open < 0) continue;
    if (html.lastIndexOf("</section", at) > open) continue; // that section ended before us
    const close = html.indexOf(">", open);
    if (close < 0 || close > at) continue;
    const tag = html.slice(open, close);
    if (tag.includes("data-cit-module=")) return html; // already a module's surface
    // The section may hold MORE than the highlights (LV-1, measured on wordmark-grow:
    // the about section carries the intro AND the highlight chips). Stamping it would
    // make the intro part of the paid usp surface — the configurator toggle hid it in
    // the mock, and the not-bought cut took it off the live page. Then the anchor goes
    // on the innermost element that holds every highlight and not the intro.
    const secEnd = elementEnd(html, open, "section");
    const lede = data.intro ? escapeForCompare(data.intro.slice(0, 30)) : "";
    if (lede && secEnd > 0 && html.slice(open, secEnd).includes(lede)) {
      return stampInnermostHighlightBox(html, data, open, at, secEnd, lede);
    }
    return html.slice(0, close) + ` data-cit-module="usp"` + html.slice(close);
  }
  return html;
}

/**
 * The amenities module's surface when the mock has no „Amit kínálunk” block of its own (owner
 * 2026-11-26, configurator-placement ② variant A). The sample block stays away when the page's highlights
 * already name the facilities (dfb45955, a24c3f50: the empty frame and the repeated list both failed the
 * quality review), which left the sellable module with no surface: its configurator switch moved nothing
 * (ADR-0061 all-in, §I). Now the native selling-points section („Egy pillantásra”) IS that surface: every
 * highlight the page dresses with a facility icon (amenityIconSvg, the templates' own icon rule) carries the
 * amenities anchor, cut on its own (`data-cit-cut="self"`), so switching amenities off takes exactly those
 * items out of the section and the rest stays. No new block, nothing printed twice.
 * Mock only (the sample set is empty on a live page); a page that already has an amenities surface is left alone.
 * An item never spans the intro, another highlight, a list or a section — only the one entry is cut.
 */
function stampAmenityItems(
  html: string,
  data: SiteData,
  phase: RenderPhase,
  opts: { sampleAllow?: ReadonlySet<string>; sampleDeny?: ReadonlySet<string> } = {},
): string {
  if (!demoModuleSamples(data, phase, opts.sampleAllow, opts.sampleDeny).has("amenities")) return html;
  // ELEMENT anchors only: the templates' CSS carries `[data-cit-module="amenities"]` selectors too.
  if (/<[a-zA-Z][a-zA-Z0-9]*\b[^>]*\sdata-cit-module="amenities"/.test(html)) return html;
  const body = /<body\b/i.exec(html)?.index ?? 0;
  // Every template marks each shown highlight with its copy hook (copyHook("highlights", { i }),
  // guarded by copy-hook-check) — the item is found by that hook, never by the words (a photo caption
  // „Kert” is not the „Kert” selling point).
  const hookOf = (i: number) => `data-cit-copy="highlights" data-cit-copy-i="${i}"`;
  const otherHook = (inner: string, i: number) =>
    /data-cit-copy="intro"/.test(inner) ||
    [...inner.matchAll(/data-cit-copy="highlights" data-cit-copy-i="(\d+)"/g)].some((m) => Number(m[1]) !== i);
  const stamps = new Set<number>();
  data.highlights.forEach((t, i) => {
    // A facility item = one the page dresses with a facility icon — the very function the templates draw
    // it with (catalogue label, translation map, keyword matcher), so „ikonos tétel” means what it shows.
    if (!amenityIconSvg(t, data.amenityIconMap)) return;
    const hook = hookOf(i);
    // A highlight can be shown twice (a hero sticker and the list): the SMALLEST item is the list entry.
    let best: { open: number; len: number } | null = null;
    for (let at = html.indexOf(hook, body); at >= 0; at = html.indexOf(hook, at + hook.length)) {
      const textEl = html.lastIndexOf("<", at);
      let item: { open: number; len: number } | null = null;
      // The item = the widest element around the hooked text holding no other highlight and not the intro.
      for (let cur = textEl; cur > body; cur = html.lastIndexOf("<", cur - 1)) {
        const name = /^<([a-zA-Z][a-zA-Z0-9]*)/.exec(html.slice(cur, cur + 40))?.[1];
        if (!name) continue; // a closing tag or a comment
        const end = elementEnd(html, cur, name);
        if (end <= at) continue; // closes before the hooked element
        if (/^(section|main|body|ul|ol)$/i.test(name) || otherHook(html.slice(cur, end), i)) break;
        item = { open: cur, len: end - cur };
      }
      if (item && (!best || item.len < best.len)) best = item;
    }
    if (best && !/^<[^>]*data-cit-module=/.test(html.slice(best.open, html.indexOf(">", best.open) + 1))) stamps.add(best.open);
  });
  if (!stamps.size) return html;
  let out = html;
  for (const at of [...stamps].sort((a, b) => b - a)) {
    const nameEnd = at + 1 + /^<([a-zA-Z][a-zA-Z0-9]*)/.exec(out.slice(at, at + 40))![1]!.length;
    out = out.slice(0, nameEnd) + ' data-cit-module="amenities" data-cit-cut="self"' + out.slice(nameEnd);
  }
  return out;
}

/** See stampSellingPointsAnchor: the narrowest element around all highlights inside
 *  [secOpen, secEnd) that does not also hold the intro. No such element → no anchor
 *  (an unanchored list is what the 5 templates without a section already have). */
function stampInnermostHighlightBox(
  html: string,
  data: SiteData,
  secOpen: number,
  first: number,
  secEnd: number,
  lede: string,
): string {
  const lastNeedle = escapeForCompare(data.highlights[data.highlights.length - 1]!);
  const last = html.indexOf(lastNeedle, first);
  if (last < 0 || last > secEnd) return html;
  const lastEnd = last + lastNeedle.length;
  for (let cur = html.lastIndexOf("<", first); cur > secOpen; cur = html.lastIndexOf("<", cur - 1)) {
    const name = /^<([a-zA-Z][a-zA-Z0-9]*)/.exec(html.slice(cur, cur + 40))?.[1];
    if (!name) continue; // a closing tag or a comment
    const end = elementEnd(html, cur, name);
    if (end < lastEnd) continue; // closes before the last highlight
    const box = html.slice(cur, end);
    if (box.includes(lede) || box.includes("data-cit-module=")) return html;
    const close = html.indexOf(">", cur);
    return html.slice(0, close) + ` data-cit-module="usp"` + html.slice(close);
  }
  return html;
}

/**
 * Mark the SAMPLE room photos so the runtime can watermark them (owner decree
 * 2026-08-23).
 *
 * The lead opens the mock, sees a room card with a photo of their own house and
 * reads it as a claim: "nálam nincs is apartman — ez nem az én szállásom". The alt
 * text says "Minta", but nobody reads alt text. A photo that stands for a room we
 * do not know about needs a marker you cannot miss — and it has to work in all 16
 * templates, whose room markup differs, so the flag is stamped here and the visual
 * band is drawn once by the runtime (O(1), not O(templates)).
 */
function stampSampleRoomPhotos(html: string, data: SiteData, phase: RenderPhase): string {
  if (phase !== "mock") return html;
  let out = html;
  // Covers both branches: numbered samples AND real rooms wearing a borrowed photo. The VALUE
  // tells them apart — the fact gate cuts a sample room's card, never a real room's (OP3-1).
  const kind = roomsAreSample(data) ? "sample" : "borrowed";
  // A sample card may now stand WITHOUT a photo (no bedroom photo known, 2026-10-27), and five
  // templates marked their sample rooms only through that photo's stamp — the fact gate then
  // read „Minta-leírás …” as page text. The rooms module itself carries the sample mark.
  if (kind === "sample") out = out.replaceAll('data-cit-module="rooms"', 'data-cit-module="rooms" data-cit-sample-photo="sample"');
  for (const r of roomsForMock(data)) {
    const alt = r.photo?.alt;
    if (!alt) continue;
    const needle = `alt="${escapeForCompare(alt).replace(/"/g, "&quot;")}"`;
    out = out.replaceAll(needle, `${needle} data-cit-sample-photo="${kind}"`);
  }
  return out;
}

/**
 * Page-level module coverage for the stamp (measured on the FINAL page): the
 * configurator must never inject a generic sample card for content the page
 * already carries as a real, native-styled section (ADR-0061).
 */
function measureModuleCoverage(html: string): string[] {
  const types: string[] = [];
  if (/data-cit-module="rooms"/.test(html)) types.push("rooms");
  if (/data-cit-module="hours"/.test(html)) types.push("hours");
  if (/data-cit-module="pricing"/.test(html)) types.push("pricing");
  if (/data-cit-module="poi"/.test(html)) types.push("poi");
  if (/data-cit-module="amenities"/.test(html)) types.push("amenities");
  if (/data-cit-module="usp"/.test(html)) types.push("usp");
  if (/data-cit-module="newsletter"/.test(html)) types.push("newsletter");
  if (/data-cit-module="map"/.test(html)) types.push("map");
  if (/data-cit-module="(reviews|reviews-pending|review-form)"/.test(html)) types.push("reviews");
  if (/data-cit-variant="request"/.test(html)) types.push("booking");
  return types;
}

function withModuleSections(
  html: string,
  data: SiteData,
  phase: RenderPhase,
  opts: { sampleAllow?: ReadonlySet<string>; sampleDeny?: ReadonlySet<string>; demoForms?: boolean } = {},
): string {
  // Only some templates render a rooms section of their own. Rather than editing the
  // others (and forgetting the next one), the shared block fills the gap — but only
  // when the template did NOT already show them, so nothing prints twice. On the
  // mock the probe is the SAMPLE rooms' first name (ADR-0061): the 9 native-rooms
  // templates render them in-template, the other 7 get the shared sample block.
  const samples = demoModuleSamples(data, phase, opts.sampleAllow, opts.sampleDeny);
  const firstRoom =
    data.rooms?.[0]?.name ?? (samples.has("rooms") ? sampleRooms(data)[0]?.name : undefined);
  // The probe is the room CARD (roomShell's data-cit-room-name), not the bare name: a
  // sample name is generic ("Apartmanok", "Szobák") and sits inside the lodging's own
  // name, so the text probe found "PENNY Apartmanok" in the header and dropped the only
  // rooms section of the parallax mock (measured 2026-10-27, 728499d5). The booking
  // widget's data-cit-units JSON is a different attribute and cannot satisfy it either.
  const roomsAlreadyShown = firstRoom ? html.includes(`data-cit-room-name="${esc(firstRoom)}"`) : true;
  // ADR-0059 §1: the usp/amenities items were woven into `highlights` before render;
  // whatever the template's native section did not fit (its own slice caps) goes into
  // ONE shared leftover block. Measured on the output — the module promise ("what you
  // type shows up", ADR-0044) survives any template cap without a second section.
  const sellingLeftover = (data.usp ?? []).filter(
    (item) => !html.includes(escapeForCompare(item)),
  );
  // One rating, stated once, with its source link (ADR-0046 ③ + ADR-0057 ②). A template
  // whose OWN review section already links the Google number (walk-through, gate-opening)
  // has said it — the shared badge right below it would be the same number a second
  // time. Measured on the template's output (an href to the reviews page), not a
  // template list, so template no. 22 is judged the same way.
  const ratingUrl = data.googleRating?.url ?? data.rating?.url;
  const ratingAlreadyLinked = ratingUrl ? html.includes(`href="${esc(ratingUrl)}"`) : false;
  const { css, groups } = moduleSectionGroups(data, {
    roomsAlreadyShown,
    ratingAlreadyLinked,
    sellingLeftover,
    // ADR-0061 mock all-in: absent module data renders as a MARKED native sample
    // section, and every mock form is try-able without submitting anywhere.
    samples,
    demo: opts.demoForms ?? phase === "mock",
    // Owner 12-14 (design-refs/console/vendeg-idezetek): the plan's quote cards are marked samples.
    sampleQuotes: phase === "mock",
  });
  if (!css) return html;

  // ADR-0062: with the full booking surface living in the closing section, every
  // "Foglalás" button on the page (nav, hero, sticky bar — they all target the
  // template slot) jumps straight to the decision point instead of the slim band.
  const retarget = (raw: string): string => {
    const h = placeBookingLead(raw);
    const jumped =
      data.booking || samples.has("booking")
        ? h.replaceAll('href="#cit-enquiry"', 'href="#cit-booking"')
        : h;
    // Owner 2026-12-11: on the plan the booking section follows the rooms (one unit: the
    // hero), the map and the contact close the page, and the menus follow (sectionOrder.ts).
    const ordered = phase === "mock" ? bookingFirstOrder(jumped, bookableUnits(data).length <= 1) : jumped;
    // Demo render (mock / tenant preview): the template-placed enquiry BAR must
    // not post a real enquiry — mark it so the runtime simulates the send, the
    // same contract the request widget and the other demo forms already follow.
    return (opts.demoForms ?? phase === "mock")
      ? ordered.replaceAll(
          'data-cit-module="booking" data-cit-variant="bar"',
          'data-cit-module="booking" data-cit-variant="bar" data-cit-demo="1"',
        )
      : ordered;
  };

  // Slot path: replace each marker with its group (an unfilled marker disappears).
  if (/data-cit-slot="/.test(html)) {
    let out = html;
    let placed = "";
    for (const slot of MODULE_SLOTS) {
      const marker = new RegExp(`<div data-cit-slot="${slot}"\\s*></div>`);
      const block = groups[slot] ?? "";
      if (marker.test(out)) {
        out = out.replace(marker, block);
        placed += block;
      }
    }
    // Anything whose slot the template does not define still has to reach the page —
    // the tenant paid for it. It goes where the fallback would have put it.
    const orphans = MODULE_SLOTS.map((s) => groups[s] ?? "")
      .filter((b) => b && !placed.includes(b))
      .join("");
    out = out.replace(/<\/head>/i, `${css}</head>`);
    if (!orphans) return retarget(out);
    const m = /<section id="cit-enquiry"/.exec(out);
    return retarget(m ? out.slice(0, m.index) + orphans + out.slice(m.index) : out + orphans);
  }

  const block = css + MODULE_SLOTS.map((s) => groups[s] ?? "").join("");
  const anchors = [/<section id="cit-enquiry"/, /<footer/i, /<\/body>/i];
  for (const re of anchors) {
    const m = re.exec(html);
    if (m) return retarget(html.slice(0, m.index) + block + html.slice(m.index));
  }
  return retarget(html + block);
}

/**
 * Which content types the page's OWN sections demonstrate (measured on the raw
 * template/composition output, BEFORE the shared module blocks are woven in — a
 * shared block must not count as native coverage of itself).
 */
function measureNativeCoverage(html: string, data: SiteData): string[] {
  const types: string[] = [];
  if (/data-cit-module="rooms"/.test(html)) types.push("rooms");
  if (data.highlights.some((h) => html.includes(escapeForCompare(h)))) types.push("selling-points");
  if (/data-cit-module="gallery"/.test(html)) types.push("gallery");
  if (/data-cit-module="reviews"/.test(html)) types.push("reviews");
  return types;
}

/** End index (exclusive) of the balanced `<tag …>…</tag>` that starts at `open`. */
function elementEnd(html: string, open: number, tag: string): number {
  const openRe = new RegExp(`<${tag}\\b`, "gi");
  const closeRe = new RegExp(`</${tag}\\s*>`, "gi");
  let depth = 0;
  let i = open;
  for (;;) {
    openRe.lastIndex = i;
    closeRe.lastIndex = i;
    const o = openRe.exec(html);
    const c = closeRe.exec(html);
    if (!c) return -1;
    if (o && o.index < c.index) {
      depth++;
      i = o.index + 1;
      continue;
    }
    depth--;
    if (depth === 0) return c.index + c[0].length;
    i = c.index + 1;
  }
}

/**
 * Does a section show the guest anything of its OWN once its module surfaces are gone?
 *
 * Headings, eyebrows, icons and a one-line lede deliberately do NOT count: "No. 1 —
 * Képes krónika" over nothing is the empty band the design doctrine forbids (measured
 * 2026-08-31), and so is "A szállás — Ahol megszállhat — <tagline>" over a cut room
 * list. Until 2026-10-04 any <p> or <svg> counted: organic and art-deco kept that very
 * heading (with the "Szobák" link pointing at it) on a live page without the rooms
 * module. Real content is media, a form, a list item, a table, the page's <h1>, or
 * a paragraph with something to say (≥ 60 characters — a tagline is ~30, an intro
 * is longer).
 */
const OWN_CONTENT_RE = /<(img|figure|iframe|form|input|video|table|li|dl|h1)\b/i;
const MODULE_TAG_RE = /<([a-zA-Z][a-zA-Z0-9]*)\b[^<>]*\sdata-cit-module="[^"]+"[^<>]*>/g;
function hasOwnContent(html: string): boolean {
  const body = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ");
  if (OWN_CONTENT_RE.test(body)) return true;
  for (const m of body.matchAll(/<(p|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    if (m[2]!.replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim().length >= 60) return true;
  }
  return false;
}

/** The section's markup with every module surface inside it taken out. */
function withoutModules(section: string): string {
  let out = section;
  for (let guard = 0; guard < 40; guard++) {
    MODULE_TAG_RE.lastIndex = 1; // never the section's own opening tag
    const m = MODULE_TAG_RE.exec(out);
    if (!m) break;
    const end = elementEnd(out, m.index, m[1]!);
    if (end < 0) break;
    out = out.slice(0, m.index) + out.slice(end);
  }
  return out;
}

/**
 * ONE cut rule for the live page AND the mock (owner 2026-10-04, „egységesítsd”): a
 * module surface nested in a <section> that has content of its OWN is stamped
 * `data-cit-cut="self"` — cutting the module then takes only that element, and the
 * section (and every link into it) stays. Unstamped surfaces take their section
 * along unless another module still lives in it. stripModuleAnchor (live) and the
 * configurator's toggle (cit-configurator.js cutSurface) both READ this stamp, so
 * neither carries its own copy of the content test. Measured before: the mock took
 * the whole about section on gate-opening / walk-through ("A ház" vanished with the
 * usp box), the live page kept it.
 */
function stampCutScope(html: string): string {
  const marks: number[] = [];
  for (const m of html.matchAll(MODULE_TAG_RE)) {
    const open = m.index!;
    if (/\sdata-cit-cut="/.test(m[0])) continue;
    const end = elementEnd(html, open, m[1]!);
    const secOpen = html.lastIndexOf("<section", open);
    if (end < 0 || secOpen < 0 || secOpen === open) continue;
    const secEnd = elementEnd(html, secOpen, "section");
    if (secEnd < end) continue;
    if (hasOwnContent(withoutModules(html.slice(secOpen, secEnd)))) marks.push(open + m[1]!.length + 1);
  }
  let out = html;
  for (const at of marks.reverse()) out = out.slice(0, at) + ` data-cit-cut="self"` + out.slice(at);
  return out;
}

/**
 * ADR-0089 ⑦ — the tenant does not pay for the gallery module: the photo GALLERY
 * section goes, the header photo stays. Owner ruling 2026-08-31; the module sells
 * "a large photo gallery", not "photos at all", and a picture-less page is barred
 * outright (§A photo policy).
 *
 * Done in ONE place on the rendered output, not in all 18 templates — and measured
 * rather than assumed: scripts/module-preview-check.mts renders every template both
 * ways and fails if a gallery anchor survives, if the page loses its last image, or
 * if anything but the gallery disappears.
 */
function stripGallerySections(html: string): string {
  return stripModuleAnchor(html, "gallery");
}

/**
 * Remove every element carrying `data-cit-module="<anchor>"` — and its enclosing
 * <section> when nothing else of substance is left in it — plus the nav links that
 * pointed into the removed markup. The gallery's ADR-0089 ⑦ cut, generalised for the
 * not-bought modules (LV-1): one measured cut, not a branch in every template.
 */
function stripModuleAnchor(html: string, anchor: string): string {
  let out = html;
  // The attribute INSIDE an opening tag — never the `[data-cit-module="usp"]` selector
  // in a <style> block, which a bare indexOf finds first and which would take the
  // whole stylesheet with it.
  const re = new RegExp(`<([a-zA-Z][a-zA-Z0-9]*)\\b[^<>]*\\sdata-cit-module="${anchor}"`);
  for (let guard = 0; guard < 12; guard++) {
    const hit = re.exec(out);
    if (!hit) break;
    const open = hit.index;
    const tag = hit[1]!;
    const end = elementEnd(out, open, tag);
    if (end < 0) break;
    // Would the enclosing <section> be left as a heading over nothing? Then it goes
    // too — an empty band is the very thing the design doctrine forbids. It stays when
    // it has content of its own (stamped by stampCutScope) or another module still
    // lives in it. On a collage hero the gallery lives INSIDE the header, not a
    // section, and the headline stays untouched.
    let start = open;
    let stop = end;
    const own = /\sdata-cit-cut="self"/.test(out.slice(open, out.indexOf(">", open)));
    const secOpen = own ? -1 : out.lastIndexOf("<section", open);
    if (secOpen >= 0) {
      const secEnd = elementEnd(out, secOpen, "section");
      if (secEnd >= end) {
        const rest = out.slice(secOpen, open) + out.slice(end, secEnd);
        if (!/\sdata-cit-module="/.test(rest.replace(/<style[\s\S]*?<\/style>/gi, ""))) {
          start = secOpen;
          stop = secEnd;
        }
      }
    }
    const removed = out.slice(start, stop);
    out = out.slice(0, start) + out.slice(stop);
    // A nav entry pointing at a section that no longer exists is a dead button —
    // the same "no control may target a missing section" rule ADR-0062 set for the
    // booking jump. Measured on the editorial template: the header kept "Képes
    // krónika" after the gallery went.
    for (const m of removed.matchAll(/\sid="([^"]+)"/g)) {
      const id = m[1]!.replace(/[^A-Za-z0-9_-]/g, "");
      if (!id) continue;
      out = out.replace(new RegExp(`<a\\b[^>]*href="#${id}"[^>]*>[\\s\\S]*?</a>`, "gi"), "");
    }
    out = out.replace(/<li\b[^>]*>\s*<\/li>/gi, "");
  }
  return out;
}

/**
 * whole-unit-band (contract `design-refs/tenant-site/whole-unit-band/`, owner: „C”):
 * with rooms beside it, the whole place is taken OUT of the room list. Measured
 * (FK-014, 2026-09-28): as the grid's first card it stood with no price and no capacity,
 * yet with a "Foglalás" button. A lone whole place stays in `rooms` — the one-unit
 * panel is already the right shape for it.
 */
function splitWholeBand(data: SiteData): SiteData {
  const rooms = data.rooms ?? [];
  if (rooms.length < 2) return data;
  const i = rooms.findIndex((r) => r.wholeProperty);
  if (i < 0) return data;
  return { ...data, rooms: rooms.filter((_, k) => k !== i), wholeBand: rooms[i] };
}

/**
 * Put the band next to a template's OWN rooms container: after it ("band"), or before it
 * ("main", ADR-0257). Templates without one get the shared fallback section, which
 * draws the band itself (moduleSections `roomsBlock`) — so nothing prints twice.
 * The container is found by its `data-cit-module="rooms"` marker and closed by
 * counting its own tag, so a nested <div> inside a card cannot end it early.
 */
function injectWholeBand(html: string, data: SiteData, phase: RenderPhase): string {
  if (!data.wholeBand) return html;
  const pos = html.indexOf('data-cit-module="rooms"');
  if (pos < 0) return html;
  const open = html.lastIndexOf("<", pos);
  const tag = /^<([a-z][a-z0-9]*)/i.exec(html.slice(open))?.[1]?.toLowerCase();
  if (!tag) return html;
  const re = new RegExp(`<${tag}\\b|</${tag}>`, "gi");
  re.lastIndex = open;
  let depth = 0;
  let end = -1;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    depth += m[0].startsWith("</") ? -1 : 1;
    if (depth === 0) {
      end = m.index + m[0].length;
      break;
    }
  }
  if (end < 0) return html;
  const band = wholeBandBlock(data, phase, { slot: true });
  // The spaces' whole place closes the section (plan szallas-helyisegek: first the spaces, then the one offer).
  return data.wholeBand.wholeOnly && !showsSpaces(data)
    ? html.slice(0, open) + band + html.slice(open)
    : html.slice(0, end) + band + html.slice(end);
}

/**
 * The mock's stock fill (engine/stock.ts): the gallery's illustrations after the own photos
 * (up to six in all, a bedroom only when the lodging shows none), room cards may wear one, and a
 * lead with NO own photo gets the faded regional landscape behind its typographic hero. Rides in
 * `data.stock`, never in `data.photos` — so no hero/about/band/contact slot can pick one up.
 */
/**
 * A lodging with this many own photos shows only its own pictures: no stock in the gallery, none
 * on a room card (owner 2026-11-24, after the 78-mock test: a stock bedroom in the gallery of a
 * lodging with 9 own photos). The outreach gate sends only such leads (mockPhotoGate.ts, ≥5).
 */
export const OWN_PHOTOS_NO_STOCK = 5;

/** The town's local pictures (siteData.townGallery, ADR-0479) as gallery photos — not on the page yet, each once. */
function localTownPhotos(data: SiteData): Photo[] {
  const on = new Set(data.photos.map((p) => p.url));
  const out: Photo[] = [];
  for (const t of data.townGallery ?? []) {
    if (on.has(t.url)) continue;
    on.add(t.url);
    out.push({ url: t.url, alt: townLabel(data, t), provenance: "generated", subject: "exterior", bedroom: false });
  }
  return out;
}

function withStockFill(data: SiteData): SiteData {
  // The town's hero is no own photo (withTownHero put it first): it never stops the fill.
  const own = data.photos.filter((p) => !isStockPhoto(p) && p.url !== data.townPhoto?.url).length;
  // 5+ own photos: no stock in the GALLERY (owner 11-24), but a room card the lodging shows no bedroom for wears a
  // watermarked MINTA bedroom illustration (owner 2026-11-26: „feltöltünk mindent stock képekkel, nem?” — instead of
  // a text-only „Szálláslehetőség” card or a dropped block).
  if (own >= OWN_PHOTOS_NO_STOCK) return { ...data, stock: { gallery: [], cards: true } };
  const alt = T(data, "Illusztráció");
  // Plan kepnelkuli-hero ③: the town's LOCAL pictures come first after the own photos, then the MINTA rooms.
  const local = localTownPhotos(data);
  // A town page is one whose hero or gallery is the town's (plan kepnelkuli-hero): it fills up to ~15 pictures
  // even when the town gave no picture besides its hero (blind run 2026-11-25: 3 pages of 7 pictures).
  const townPage = Boolean(data.townPhoto) || local.length > 0 || data.photos.some((p) => p.baseHero);
  const onRooms = (data.rooms ?? []).flatMap((r) => [r.photo, ...(r.photos ?? [])]).filter((p): p is Photo => !!p).map((p) => p.url);
  const gallery = [...local, ...stockGallery(data, !hasOwnBedroomPhoto(data), alt, local.length, townPage, onRooms)];
  const backdrop = data.photos.length === 0 ? stockHeroBackdrop(data, alt) : undefined;
  return { ...data, stock: { gallery, cards: true, ...(backdrop ? { backdrop } : {}) } };
}

/**
 * A lead with NO own photo and a resolved town photo (owner 2026-11-09, ADR-0436, plan
 * assets/design-refs/tenant-site/varos-hero/): on the MOCK the town photo is the hero — the
 * page's only `photos` entry for this render, so the template's own hero and the gallery pick it
 * up, and the stock fill counts one picture. The stored data never carries it in `photos`.
 */
/**
 * Page lines in reading order — H1, the intro's first sentence, the „Nálunk” heading, the band caption (tagline),
 * the gallery heading, the highlights — and the LATER of two repeating lines is dropped: the features title and
 * the gallery title leave the recipe copy, the tagline and the repeating highlights leave the data. The intro's
 * first sentence is never dropped (it is the intro); it only counts as an earlier line.
 */
function withoutRepeatedLines(recipe: Recipe, data: SiteData): { recipe: Recipe; data: SiteData } {
  // the render gate's own proper names (mockRenderGate: the name and the town) — never the street address: „Pihenés
  // Budapesten, a Promontor utcában” ↔ the tagline „Ha Budapestre érkezik, nálunk a Promontor utcában szállhat meg.” IS the
  // same statement twice (owner 11-26, Monos: „a Fő téren szállhat meg” three times); with the address stripped here the
  // tagline stayed and the gate failed the page (12-07: 46 of 127 rows exhausted on „ismétlődő szöveg”)
  const proper = [data.name, data.place?.city ?? ""].filter(Boolean);
  const heroLead = copyOf(recipe, "hero").lead ?? "";
  const h1 = heroLead || data.tagline || data.name;
  const kept: string[] = [h1];
  const sub = firstSentence(data.intro);
  if (sub) kept.push(sub);
  const repeats = (line: string): boolean => kept.some((k) => repeatsText(k, line, proper));
  const keep = (line: string | undefined): boolean => {
    if (!line || !line.trim()) return true;
    if (repeats(line)) return false;
    kept.push(line);
    return true;
  };
  let sections = recipe.sections;
  const dropCopy = (kind: string): void => {
    sections = sections.map((sec) => {
      if (sec.kind !== kind || !sec.copy?.title) return sec;
      const { title: _t, accent: _a, ...rest } = sec.copy;
      return { ...sec, copy: rest };
    });
  };
  if (!keep(copyOf(recipe, "features").title)) dropCopy("features");
  let out = data;
  // The band's caption is the tagline only when it is not the H1 already (the templates skip that case themselves).
  if (data.tagline && data.tagline !== h1 && !keep(data.tagline)) out = { ...out, tagline: "" };
  if (!keep(copyOf(recipe, "gallery").title)) dropCopy("gallery");
  const highlights = (data.highlights ?? []).filter((h) => keep(h));
  if (highlights.length !== (data.highlights ?? []).length) out = { ...out, highlights };
  return { recipe: sections === recipe.sections ? recipe : { ...recipe, sections }, data: out };
}

/**
 * TWO SECTIONS NEVER CARRY ONE HEADING (ADR-0500 ⑨, quality colleague 11-27, Anikó Szállás cc48fbb1: „Ami nálunk vár”
 * over the „Nálunk” section — the curator's title — and again over the „Kiemelt” rows — the template's own). The
 * sentence rule (withoutRepeatedLines / repeatsText) lets a three-word heading through by design. Here, on the final
 * page, every template: the LATER <h2> whose text equals an earlier one takes its section's own label (the eyebrow
 * right above it, which then leaves — it would stand twice), or leaves the page when the section has none.
 */
export function withUniqueSectionHeadings(html: string, proper: readonly string[] = []): string {
  const seen: string[] = [];
  // the same statement in other words is a repeat too — the render gate's own rule (textOverlap.repeatsText; ADR-0546 ⑤,
  // 12-02: ~30 HR rows held „Što nudi apartman” ↔ „Što nudimo” after every re-try, the pass compared the exact text only)
  const taken = (key: string): boolean => seen.some((k) => k === key || repeatsText(k, key, proper));
  return html.replace(
    /(<p class="[^"]*eyebrow[^"]*"[^>]*>([\s\S]{1,80}?)<\/p>\s*)?<h2(\b[^>]*)>([\s\S]*?)<\/h2>/g,
    (m, eyebrowBlock: string | undefined, eyebrowText: string | undefined, attrs: string, inner: string) => {
      const key = headingKey(inner);
      if (!key || !taken(key)) {
        if (key) seen.push(key);
        return m;
      }
      const label = eyebrowText ? headingKey(eyebrowText) : "";
      if (label && !taken(label)) {
        seen.push(label);
        return `<h2${attrs}>${eyebrowText!.trim()}</h2>`;
      }
      return eyebrowBlock ?? "";
    },
  );
}

/**
 * A HEADING NEVER BREAKS A WORD AT ITS HYPHEN (12-07, coordinator Terv-kép: 110 parallax rows held „két sorba tört szó a
 * címben” — „Istállós-kői-barlang”, „János-templomig”, „süthet-főzhet.”, „Híd-házban.”: the browser takes the hyphen as a
 * line-break opportunity, so the compound stood on two lines and the gate failed the page). In every h1–h3 and band quote a
 * WORD JOINER (U+2060) follows a hyphen between two letters: the compound moves to the next line as one word, and when it
 * cannot fit there either the heading fit (FIT_WORDS_JS) shrinks the font down to its floor. Text only, never a tag or
 * an attribute; every template, both phases.
 */
const WORD_JOINER = "\u2060";
export function withJoinedCompounds(html: string): string {
  const join = (text: string): string => text.replace(/(\p{L})-(?=\p{L})/gu, `$1-${WORD_JOINER}`);
  const inner = (body: string): string => body.replace(/(^|>)([^<]+)/g, (_m, gt: string, t: string) => gt + join(t));
  return html.replace(
    /(<(h[1-3])\b[^>]*>)([\s\S]*?)(<\/\2>)|(<(p|blockquote)\b[^>]*class="[^"]*\bt-quote\b[^"]*"[^>]*>)([\s\S]*?)(<\/\6>)/g,
    (m, hOpen?: string, _h?: string, hBody?: string, hClose?: string, qOpen?: string, _q?: string, qBody?: string, qClose?: string) =>
      hOpen ? hOpen + inner(hBody!) + hClose! : qOpen ? qOpen + inner(qBody!) + qClose! : m,
  );
}

/**
 * THE TAGLINE NEVER ECHOES A HEADING OF THE PAGE (12-07 blind sample, coordinator Terv-kép: „Cserépfaluban, az Arany János
 * úton talál meg minket.” under the band ↔ the template's own contact heading „Így talál meg minket” — the gate's repeat
 * rule held the page). The headings are fixed or already deduplicated; the tagline is the free line, so on the final page,
 * every template, a <p> carrying the tagline whose text repeats an h2/h3 (textOverlap.repeatsText, the gate's own rule)
 * leaves the page. The H1 is never touched.
 */
export function withTaglineNotEchoingHeadings(html: string, proper: readonly string[] = []): string {
  // a heading that IS the tagline (the templates set it as an h2 too) is not another heading
  const heads = [...html.matchAll(/<h[23]\b([^>]*)>([\s\S]*?)<\/h[23]>/g)]
    .filter((m) => !/data-cit-copy="tagline"/.test(m[1]!))
    .map((m) => headingKey(m[2]!))
    .filter(Boolean);
  if (!heads.length) return html;
  return html.replace(/<p\b[^>]*data-cit-copy="tagline"[^>]*>([\s\S]*?)<\/p>/g, (m, inner: string) => {
    const key = headingKey(inner);
    return key && heads.some((h) => repeatsText(h, key, proper)) ? "" : m;
  });
}

/** The lodging's own photos on the page (not stock, not the town's hero). */
function ownPhotoCount(data: SiteData): number {
  return data.photos.filter((p) => !isStockPhoto(p) && p.url !== data.townPhoto?.url).length;
}

/** No own photo → the gallery's editorial heading / eyebrow give way to the neutral „Galéria” (see renderSite). */
/**
 * Below this many own photos the gallery shows NONE of them (ADR-0505 ㉑, Marijan d1d0ecd9: one own photo, taken by the
 * opening / about; the gallery opened on Baška Voda and MINTA rooms under „Fotografije apartmana i obale”). The decision
 * reads the photo count, never the (translated) heading text; the neutral title is the translated „Galéria” key.
 */
const GALLERY_OWN_MIN = 3;

function withNeutralGalleryHeading(recipe: Recipe, data: SiteData): Recipe {
  if (ownPhotoCount(data) >= GALLERY_OWN_MIN) return recipe;
  const neutral = T(data, "Galéria");
  let changed = false;
  const sections = recipe.sections.map((s) => {
    if (s.kind !== "gallery" || (!s.copy?.title && !s.copy?.eyebrow)) return s;
    changed = true;
    const { title: _t, eyebrow: _e, accent: _a, ...rest } = s.copy ?? {};
    return { ...s, copy: { ...rest, title: neutral } };
  });
  return changed ? { ...recipe, sections } : recipe;
}

/**
 * The spaces of a house let only as one (templateKit.spaceRooms) stand under „A szállás” in EVERY template: the writer's
 * rooms heading („Szobáink”, „Apartmanjaink”) and its lead would promise units to choose from. One place, all templates.
 */
function withSpacesHeading(recipe: Recipe, data: SiteData): Recipe {
  const title = T(data, "A szállás");
  let changed = false;
  const sections = recipe.sections.map((s) => {
    if (s.kind !== "rooms") return s;
    changed = true;
    const { title: _t, eyebrow: _e, accent: _a, lead: _l, ...rest } = s.copy ?? {};
    return { ...s, copy: { ...rest, title } };
  });
  return changed ? { ...recipe, sections } : recipe;
}

/**
 * THE PICTURE THE PAGE OPENS ON (11-29): the hero the templates render (templateKit.heroPhoto) after renderSite's own
 * photo steps — stock out of `photos`, the town's picture first (withTownHero). The depth arm (generator/depthArm.ts)
 * builds the moving cover from exactly this photo; until 11-29 it read photos[0] and every town-picture page opened still.
 */
export function renderedHeroUrl(data: SiteData): string | undefined {
  const photos = data.photos.filter((p) => !isStockPhoto(p));
  return heroPhoto(withBaseHero(withTownHero({ ...data, photos })))?.url;
}

/**
 * THE BASE HERO (owner 2026-11-29, ADR-0519): no own photo and no town picture on the page → a landscape of the lead's
 * kind from the stock library opens it (stock.stockBaseHero: „MINTA”-marked, moving, no other slot). Mock phase only;
 * the typographic hero over the faded backdrop stays for a page whose library has no landscape at all.
 */
function withBaseHero(data: SiteData): SiteData {
  // …and a page whose own photos are all below the opening bar with no town picture (ownHeroBelowBar, owner 11-30): the
  // base hero opens, the own photos follow (gallery, rooms) — never the dark room on the first screen.
  const belowBar = data.ownHeroBelowBar === true && !data.townPhoto;
  if (data.photos.length && !belowBar) return data;
  const hero = stockBaseHero(data, T(data, "Illusztráció"));
  return hero ? { ...data, photos: [hero, ...data.photos] } : data;
}

function withTownHero(data: SiteData): SiteData {
  const t = data.townPhoto;
  if (!t || data.photos.some((p) => p.url === t.url)) return data;
  // Owner 2026-12-14 („nem lehet beállítani semmi képet”): once the owner has uploaded own photos, the page opens on
  // the owner's chosen first photo — the stored town picture of the mock never goes in front of it.
  if (data.photos.some((p) => p.provenance === "owner")) return data;
  // Plan kepnelkuli-hero ⑨ (ADR-0479): a few-photo lead whose own first photo does not show the lodging
  // from outside opens on the town too — the own photos follow, each once. (Before 2026-11-25 the
  // generator stored a town photo only for a lead with no own photo, so an older mock is unchanged.)
  return {
    ...data,
    // the crop the picker's judge ruled on (pick v7, media/heroCrop.ts) — the page covers from the same point
    photos: [{ url: t.url, alt: townLabel(data, t), provenance: "generated", subject: "exterior", bedroom: false, ...(typeof t.focusX === "number" ? { focusX: t.focusX } : {}), ...(typeof t.focusY === "number" ? { focusY: t.focusY } : {}) }, ...data.photos],
  };
}

/** End index of the element that carries `marker` (its own tag balanced), or -1. */
function markedElementEnd(html: string, marker: string): number {
  const pos = html.indexOf(marker);
  if (pos < 0) return -1;
  const open = html.lastIndexOf("<", pos);
  const tag = /^<([a-z][a-z0-9]*)/i.exec(html.slice(open))?.[1]?.toLowerCase();
  return tag ? elementEnd(html, open, tag) : -1;
}

/**
 * The mock's two notes (plan varos-hero, owner „C” 2026-11-09): ① the stock pictures are CLEAN,
 * so ONE line under the gallery says some pictures are samples; ② the town photo's licence asks
 * for its credit — a line at the page's foot names place, author, Wikimedia Commons, licence.
 */
function withMockNotes(html: string, data: SiteData): string {
  let out = html;
  if (data.stock?.gallery.length) {
    const end = markedElementEnd(out, 'data-cit-module="gallery"');
    if (end > 0) {
      const note =
        `<p class="cit-stock-note" style="max-width:60ch;margin:12px auto 0;padding:0 16px;font-size:.85rem;line-height:1.45;opacity:.75;text-align:center">` +
        `${T(data, "Néhány kép minta: a helyükre a szállás saját fotói kerülnek.")}</p>`;
      out = out.slice(0, end) + note + out.slice(end);
    }
  }
  const t = data.townPhoto;
  if (t && data.photos.some((p) => p.url === t.url)) {
    const license = t.licenseUrl
      ? `<a href="${esc(t.licenseUrl)}" target="_blank" rel="noopener license" style="color:inherit">${esc(t.license)}</a>`
      : esc(t.license);
    const credit =
      `<p class="cit-town-credit" style="margin:0;padding:10px 16px;font-size:.75rem;line-height:1.4;opacity:.7;text-align:center">` +
      `${T(data, "Borítókép")}: ${esc(townLabel(data, t))} · ${T(data, "Fotó")}: ` +
      `<a href="${esc(t.pageUrl)}" target="_blank" rel="noopener" style="color:inherit">${esc(t.author)}</a>, Wikimedia Commons, ${license}</p>`;
    const i = out.lastIndexOf("</body>");
    out = i >= 0 ? out.slice(0, i) + credit + out.slice(i) : out + credit;
  }
  // 12-05 (owner, test behind a switch): a base hero under an attribution licence (CC BY / BY-SA) prints its author and licence
  // at the page's foot, small, the licence linked — the town picture's credit line, with „Minta” for the place
  const hero = data.photos.find((p) => p.baseHero);
  const credit = hero ? stockAttributionOf(hero.url) : null;
  if (credit) {
    const author = credit.pageUrl ? `<a href="${esc(credit.pageUrl)}" target="_blank" rel="noopener" style="color:inherit">${esc(credit.author)}</a>` : esc(credit.author);
    const license = credit.licenseUrl ? `<a href="${esc(credit.licenseUrl)}" target="_blank" rel="noopener license" style="color:inherit">${esc(credit.license)}</a>` : esc(credit.license);
    const line =
      `<p class="cit-town-credit cit-stock-credit" style="margin:0;padding:10px 16px;font-size:.75rem;line-height:1.4;opacity:.7;text-align:center">` +
      `${T(data, "Borítókép")}: ${T(data, "Minta")} · ${T(data, "Fotó")}: ${author}, Wikimedia Commons, ${license}</p>`;
    const i = out.lastIndexOf("</body>");
    out = i >= 0 ? out.slice(0, i) + line + out.slice(i) : out + line;
  }
  return withSampleMarks(withPictureCredits(out, data), data);
}

/**
 * What a town picture shows, for its credit: the town itself, or — a fallback picture from the landscape
 * around or the region (plan kepnelkuli-hero ②) — „<town> környéke”, never the bare town name over a
 * picture of the next village (Garáb, 2026-11-25: a Hollókő view).
 */
function townLabel(data: SiteData, t: { readonly city: string; readonly pick?: { readonly tier: string } }): string {
  return t.pick && t.pick.tier !== "town" ? T(data, "{town} környéke", { town: t.city }) : t.city;
}

/**
 * Plan kepnelkuli-hero ③④ (ADR-0479): the town's local pictures and the styled MINTA rooms are free
 * licence pictures whose licence asks for the credit — one folded list at the page's foot names each
 * picture that is ON the page: place or „Minta”, author (linked to its source page) and licence.
 */
function withPictureCredits(html: string, data: SiteData): string {
  const rows: string[] = [];
  const seen = new Set<string>();
  const lic = (name: string, url?: string): string =>
    url ? `<a href="${esc(url)}" target="_blank" rel="noopener license" style="color:inherit">${esc(name)}</a>` : esc(name);
  for (const t of data.townGallery ?? []) {
    if (seen.has(t.url) || !html.includes(esc(t.url))) continue;
    seen.add(t.url);
    rows.push(
      `<li>${esc(townLabel(data, t))} · ${T(data, "Fotó")}: <a href="${esc(t.pageUrl)}" target="_blank" rel="noopener" style="color:inherit">${esc(t.author)}</a>, Wikimedia Commons, ${lic(t.license, t.licenseUrl)}</li>`,
    );
  }
  // The styled sample rooms on the page (self-served under /assets/stock/styled/, credited by their source).
  for (const e of styledStockLibrary()) {
    if (seen.has(e.url) || !html.includes(e.url.replace(/^\//, ""))) continue;
    seen.add(e.url);
    rows.push(
      `<li>${T(data, "Minta")} · ${T(data, "Fotó")}: <a href="${esc(e.page)}" target="_blank" rel="noopener" style="color:inherit">${esc(e.author)}</a>, ${lic(e.license, e.licenseUrl)}</li>`,
    );
  }
  if (!rows.length) return html;
  const block =
    `<details class="cit-picture-credits" style="margin:0;padding:8px 16px 14px;font-size:.75rem;line-height:1.45;opacity:.7;text-align:center">` +
    `<summary style="cursor:pointer">${T(data, "Képek forrása")}</summary>` +
    `<ul style="list-style:none;margin:6px 0 0;padding:0">${rows.join("")}</ul></details>`;
  const i = html.lastIndexOf("</body>");
  return i >= 0 ? html.slice(0, i) + block + html.slice(i) : html + block;
}

/**
 * Every sample picture on the page carries a small „MINTA” mark (plan kepnelkuli-hero ④, owner
 * 2026-11-25) besides the one line under the gallery: the <img> gets `data-cit-sample` (the render gate
 * reads it too) and a few lines of script pin the mark on its frame. Without script the gallery's
 * sentence still says it.
 */
function withSampleMarks(html: string, data: SiteData): string {
  let marked = 0;
  // The faded landscape behind the typographic hero is a backdrop, not a picture of the place: no mark.
  const backdrop = data.stock?.backdrop?.url;
  const out = html.replace(/<img\b([^>]*?)\ssrc="([^"]+)"/g, (m, pre: string, src: string) => {
    const u = src.replace(/&amp;/g, "&");
    if (/data-cit-sample/.test(pre) || !stockUrl(u) || (backdrop != null && u.endsWith(backdrop))) return m;
    marked++;
    return `<img${pre} data-cit-sample="1" src="${src}"`;
  });
  // A CSS-background cover with a library picture (the base hero on the Parallax, ADR-0519) carries the mark itself.
  const outBg = out.replace(/<(header|section|div)\b([^>]*?)\sstyle="background-image:url\('([^']+)'\)/g, (m, tag: string, pre: string, u: string) => {
    if (/data-cit-sample/.test(pre) || !stockUrl(u.replace(/&amp;/g, "&")) || (backdrop != null && u.endsWith(backdrop))) return m;
    marked++;
    return `<${tag}${pre} data-cit-sample="1" style="background-image:url('${u}')`;
  });
  return withSampleBadges(outBg, data, marked);
}

function withSampleBadges(out: string, data: SiteData, marked: number): string {
  if (!marked || !out.includes("</body>")) return out;
  const label = jsonForScript(T(data, "MINTA"));
  const script =
    `<style data-cit-sample-css>.cit-sample-badge{position:absolute;top:8px;left:8px;z-index:2;padding:2px 7px;border-radius:4px;` +
    `background:color-mix(in srgb,var(--cit-ink,currentColor) 72%,transparent);color:var(--cit-bg,Canvas);font:600 11px/1.4 system-ui,sans-serif;letter-spacing:.06em;pointer-events:none;overflow:hidden;white-space:nowrap}` +
    `.cit-sample-badge--cover{top:auto;bottom:14px;left:14px;z-index:41}</style>` +
    `<script>(function(){var L=${label};function mark(){document.querySelectorAll('[data-cit-sample]:not(img)').forEach(function(h){` +
    `if(h.querySelector(':scope>.cit-sample-badge'))return;if(getComputedStyle(h).position==='static')h.style.position='relative';` +
    `var b=document.createElement('span');b.className='cit-sample-badge cit-sample-badge--cover';b.textContent=L;h.appendChild(b);});` +
    `document.querySelectorAll('img[data-cit-sample]').forEach(function(i){if(i.closest('[data-cit-module=rooms]'))return;var p=i.parentElement;` +
    `if(!p||p.querySelector(':scope>.cit-sample-badge'))return;if(getComputedStyle(p).position==='static')p.style.position='relative';` +
    `var b=document.createElement('span');b.className=i.hasAttribute('data-cit-hero-img')?'cit-sample-badge cit-sample-badge--cover':'cit-sample-badge';b.textContent=L;p.appendChild(b);});}` +
    `if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mark);else mark();})();</script>`;
  return out.replace("</body>", `${script}</body>`);
}

/** A text as the inside of a JSON string literal in an inline script (jsonForScript's escaping, quotes cut). */
function jsonStringBody(t: string): string {
  return jsonForScript(t).slice(1, -1);
}

/**
 * The generated alt „<név> — N. kép” (siteData.toSitePhotos / neutralAlt) in the PAGE's language, on the
 * finished HTML (HR dev-próba 2026-11-23, Elek: a Croatian mock's lightbox read „Hotel Palma Makarska — 2. kép”
 * under every photo). The stored alt and every rule that recognises it (photoCaption's GENERATED_ALT) stay as
 * they are; only the attribute values the visitor or a screen reader meets are translated, with the existing
 * „{n}. kép” key — and the map frame's „— térkép” title with „Térkép”. A Hungarian page is returned untouched.
 */
function localizedGeneratedAlts(page: string, data: SiteData): string {
  if (!data.lang || data.lang === "hu") return page;
  return page
    .replace(/((?:alt|aria-label|title|data-[a-z-]+)=")([^"<>]*?) — (\d+)\. kép"/g, (_m, attr: string, name: string, n: string) =>
      `${attr}${name} — ${esc(T(data, "{n}. kép", { n }))}"`,
    )
    // The gallery list the lightbox reads (withGalleryPhotoList: JSON `"alt":"<név> — N. kép"`).
    .replace(/("alt":")((?:[^"\\]|\\.)*?) — (\d+)\. kép"/g, (_m, head: string, name: string, n: string) =>
      `${head}${name} — ${jsonStringBody(T(data, "{n}. kép", { n }))}"`,
    )
    // The map frame's title (primitives.mapEmbed: „<név> — térkép”), read out by a screen reader.
    .replace(/(<iframe\b[^>]*\btitle=")([^"<>]*?) — térkép"/g, (_m, head: string, name: string) => `${head}${name} — ${esc(T(data, "Térkép"))}"`);
}

export function renderSite(
  recipe: Recipe,
  data: SiteData,
  opts: {
    phase?: RenderPhase;
    /** ADR-0089: sample keys the tenant-admin preview allows (see demoModuleSamples). */
    sampleAllow?: ReadonlySet<string>;
    /** Module-sales switch: sample keys to FORBID in the mock (see demoModuleSamples). */
    sampleDeny?: ReadonlySet<string>;
    /** ADR-0089: forms are try-able but never submit — a preview must not book a room. */
    demoForms?: boolean;
    /** ADR-0089 ⑦: the gallery module is not paid for — drop the gallery SECTION,
     *  keep the header photo (a picture-less page is barred outright). */
    hideGallery?: boolean;
    /** LV-1: `data-cit-module` anchors of modules the tenant has NOT bought — their
     *  sections are cut from the page (see unboughtPageAnchors in src/modules.ts). */
    hideAnchors?: readonly string[];
  } = {},
): string {
  const phase: RenderPhase = opts.phase ?? "mock";
  const modOpts = { sampleAllow: opts.sampleAllow, sampleDeny: opts.sampleDeny, demoForms: opts.demoForms };
  const finish = (page: string): string => {
    const bought = (opts.hideAnchors ?? []).reduce(stripModuleAnchor, stampCutScope(page));
    const out = responsiveGooglePhotos(
      opts.hideGallery ? withoutGallery(bought, recipe, data, opts) : withGalleryPhotoList(bought, data),
    );
    // ADR-0110 ⑦: the footer's /adatvedelem + /impresszum links are real on a live
    // tenant site and meaningless on a mock (no legal data about the lead, no such
    // page on the preview host). Cut here, once, for both render paths.
    // Owner 2026-11-16 („Ki mondta, hogy vegye ki bárki is a teszt fotókat!? … így hazudunk”): the
    // sample pictures and the town photo the mock showed stay on the trial / live page too, with
    // the same sample note and licence credit, until the owner's own photos replace them.
    // ADR-0500 ⑨: two sections never carry one heading (every template, on the final page)
    const noted = withJoinedCompounds(withTaglineNotEchoingHeadings(withUniqueSectionHeadings(withLongWordBreak(localizedGeneratedAlts(phase === "mock" ? withMockNotes(stripTenantLegalLinks(out), data) : withMockNotes(out, data), data)), [data.name, data.place?.city ?? ""].filter(Boolean)), [data.name, data.place?.city ?? ""].filter(Boolean)));
    // ORSZÁG-RÉTEG 3/6: a Cyrillic/Greek page gets fonts that carry its script (fontScripts.ts);
    // a Latin-script page — the Hungarian mock — is returned untouched.
    return localizeFonts(noted, data.lang);
  };
  // ADR-0059 §1: module data that has a native channel is woven into the data BEFORE
  // the template renders, so it lands inside the template's own sections.
  data = weaveSellingPoints(data);
  // The section copy may not promise pictures the page does not show (11-26, quality colleague, Kiskúti:
  // gallery title „…és az alaprajzokról” while floor plans never reach a page — photoKind „never”).
  recipe = withoutAbsentPictureClaims(recipe);
  // A highlight is a facility or a feature, never the ADDRESS (11-26, quality colleague, Riva: „Balatonbogláron, a
  // Fiumei utcában” stood among the feature labels) — off the mock, render-time; the contact block carries it.
  if (phase === "mock" && data.highlights?.some(isAddressLabel)) data = { ...data, highlights: data.highlights.filter((h) => !isAddressLabel(h)) };
  // A label cut mid-phrase („Napozóágyak és”, Judit 11-26) loses its dangling conjunction; nothing left → off.
  if (phase === "mock" && data.highlights?.some((h) => DANGLING_END.test(h))) {
    data = { ...data, highlights: data.highlights.map((h) => h.replace(DANGLING_END, "").trim()).filter((h) => h.length > 2) };
  }
  // A star classification in the name or an alt („Panoráma Faház****”, fd50391f, 2026-10-27)
  // is no sourced fact (§B.17) — off the MOCK, render-time, so a plain rerender fixes it. The
  // live site prints the owner's own name as they set it.
  if (phase === "mock") {
    const name = withoutStarRating(data.name);
    if (name !== data.name) data = { ...data, name };
    if (data.photos.some((p) => withoutStarRating(p.alt) !== p.alt)) {
      data = { ...data, photos: data.photos.map((p) => ({ ...p, alt: withoutStarRating(p.alt) })) };
    }
  }
  // A low or thin Google rating stays off the MOCK (rating.ts mockRatingShown) — every slot that
  // prints it (stats band, sticky bar, reviews block, JSON-LD) reads these fields, so one cut here
  // clears them all, and a plain rerender fixes an existing mock.
  if (phase === "mock" && data.rating && !mockRatingShown(data)) {
    data = { ...data, rating: undefined, googleRating: undefined, stats: (data.stats ?? []).filter((s) => s.icon !== "star") };
  }
  // The Booking score (owner 12-12) obeys the same floor on its own ten-point scale.
  if (phase === "mock" && data.bookingRating && !mockRatingShown({ rating: { ...data.bookingRating, scale: 10 } })) {
    data = { ...data, bookingRating: undefined };
  }
  // …and so does the Airbnb score (owner 12-14), on its five-point scale.
  if (phase === "mock" && data.airbnbRating && !mockRatingShown({ rating: { ...data.airbnbRating, scale: 5 } })) {
    data = { ...data, airbnbRating: undefined };
  }
  // Owner 12-10 (Zója: „miért nem nyílik meg a google vélemények?”): the scout stored the Google NUMBER of 8 700 of
  // 8 780 leads without the link it was read from, and a badge without a link renders no button. Every page with a
  // Google rating (no `scale` = Google's 1–5) and no link gets the Maps place card by name + address + town — the same
  // link a live site already gets (tenant/editor.ts scoutReviewsUrlForSite); render-time, so a rerender fixes a stored plan.
  if (data.rating && !data.rating.url && !data.rating.scale && !data.googleRating) {
    const url = scoutReviewsUrl({ name: data.name, address: data.contact.streetAddress ?? data.contact.address, city: data.place?.city });
    if (url) data = { ...data, rating: { ...data.rating, url } };
  }
  // Nemzetközi audit (2026-11-27): a page in another language carries the catalogue's facility
  // labels TRANSLATED („Besplatno parkiralište”), which the catalogue matcher (Hungarian labels +
  // HU/EN/DE keywords) does not know — on a Croatian page the standard fill came out short and a
  // ticked facility had no icon. Every catalogue label in the page's language maps to its id; a map
  // the translation already carries wins. Hungarian pages are untouched.
  if (data.lang && data.lang !== "hu") {
    const pageLabels: Record<string, string> = {};
    for (const a of AMENITY_CATALOG) pageLabels[T(data, a.label).trim()] = a.id;
    data = { ...data, amenityIconMap: { ...pageLabels, ...(data.amenityIconMap ?? {}) } };
  }
  // A file name is no alt („kep_128.jpg”, Dobos 2026-10-26): the neutral „<név> — N. kép”.
  if (data.photos.length) {
    const photos = withoutFilenameAlts(data.photos, data.name);
    if (photos !== data.photos) data = { ...data, photos: [...photos] };
  }
  // A phone field listing several numbers („+36 23 312 465;+36 30 505 7524”) prints ONE, the
  // mobile first; render-time, so a rerender fixes an existing mock (24 live, 2026-10-26).
  if (data.contact.phone) {
    const phone = onePhoneIn(data.contact.phone, countryConfigSync(data.place?.country));
    if (phone !== data.contact.phone) data = { ...data, contact: { ...data.contact, phone } };
  }
  // An icon glyph scraped with the address („Makarska, \uE0C8 Ul. Kralja Petra”, coordinator 2026-11-25 —
  // a portal's icon font in the Private Use Area) is no character of the address: off, every country.
  if (data.contact.address && /[\uE000-\uF8FF\uFFFD]/.test(data.contact.address)) {
    const address = data.contact.address.replace(/[\uE000-\uF8FF\uFFFD]/g, " ").replace(/\s+,/g, ",").replace(/\s{2,}/g, " ").trim();
    data = { ...data, contact: { ...data.contact, address } };
  }
  // ADR-0338: the guest-facing address drops the property's own country („… 8646 Hungary”).
  if (data.contact.address && data.place?.country) {
    const address = addressWithoutOwnCountry(data.contact.address, data.place.country, data.lang);
    if (address !== data.contact.address) data = { ...data, contact: { ...data.contact, address } };
  }
  // …and names its town (addressWithCity: „Újudvar, külterület (hrsz. 1269)”). The JSON-LD keeps
  // the stored street address (contact.streetAddress) — its locality has a field of its own.
  if (data.contact.address) {
    const address = addressWithCity(data.contact.address, data.place?.city, data.place?.country);
    if (address !== data.contact.address) data = { ...data, contact: { ...data.contact, address, streetAddress: data.contact.address } };
  }
  // An English portal unit name on a Hungarian MOCK („Private Bathroom Twin Room”, booked.hu)
  // → its Hungarian name; render-time, so a rerender fixes an existing mock. The live page
  // shows the owner's own unit names, so the live phase is left alone.
  // NEMZETKÖZI C: on a page in another language (not English) the English unit name gives way
  // to its TYPE in the page's language (roomNames.ts localRoomName); the bed note stays as
  // published there (no table translates it).
  if (phase === "mock" && data.rooms?.length) {
    const hu = (data.lang ?? "hu") === "hu";
    const d = data;
    const rooms = data.rooms.map((r) => {
      const name = localRoomName(r.name, d.lang, (t) => roomTypeName(d, t));
      const note = hu && r.note ? hungarianBedNote(r.note) : r.note;
      return name === r.name && note === r.note ? r : { ...r, name, ...(note ? { note } : {}) };
    });
    if (rooms.some((r, i) => r !== data.rooms![i])) data = { ...data, rooms };
  }
  // A stock illustration is never a stored photo of the lodging: whatever the phase, it leaves
  // `photos` here (a stale snapshot or a hand edit must not carry one to the hero or live).
  if (data.photos.some((p) => isStockPhoto(p))) data = { ...data, photos: data.photos.filter((p) => !isStockPhoto(p)) };
  // Owner 2026-11-07 (plan assets/design-refs/tenant-site/stock-fill/): on the MOCK the missing
  // image slots are filled with watermarked stock illustrations — gallery + room cards only.
  // Owner 2026-11-16: the same fill on the live page — what the mock promised is what the trial shows.
  data = withStockFill(phase === "mock" ? withBaseHero(withTownHero(data)) : withTownHero(data));
  // A gallery that opens with the TOWN's picture or a sample (no own photo of the lodging at all) must not carry
  // the writer's heading about the lodging's photos („Fotók az apartmanról” over the Balatonfüred fountain —
  // quality colleague 2026-11-26, plan kepnelkuli-hero: a neutral heading and the sample sentence). One place,
  // every template: the editorial gallery copy is replaced by the neutral „Galéria”.
  recipe = withNeutralGalleryHeading(recipe, data);
  // The same statement must not stand on the page twice (owner 2026-11-26, Monos): in page order the H1 keeps
  // its line, and a later heading / band caption / highlight that repeats an earlier one is dropped — one
  // place, every template, at render time (so the refresh fixes the stock too). text/textOverlap.ts measures.
  ({ recipe, data } = withoutRepeatedLines(recipe, data));
  // ADR-0059 ③ on the mock: real-but-photoless rooms borrow a gallery photo (marked),
  // so no card is left as a bare icon panel next to a page full of real imagery.
  // Owner 12-03 (Zöldsziget, „fürdőszoba foglalható? NEM MÁR!”): no source states separate units → the mock shows the
  // lodging's SPACES as presentation cards and the whole place as the one bookable unit, let only as one (spaceRooms) —
  // materialised HERE, once, so every template, the booking widget and the price table read the same list.
  if (phase === "mock" && mockUnitsUnknown(data)) {
    data = { ...data, rooms: spaceRooms(data) };
    recipe = withSpacesHeading(recipe, data);
  }
  if (phase === "mock" && data.rooms?.length) data = { ...data, rooms: roomsForMock(data) };
  if (phase === "mock" && data.rooms?.length) {
    const rooms = withSpaceNamedUnits(data);
    if (rooms !== data.rooms) {
      data = { ...data, rooms: [...rooms] };
      recipe = withSpacesHeading(recipe, data);
    }
  }
  // Teli-demó (owner 12-03: „hú bazmeg, itt mindent be lehet állítani”): every unit's details window full — ≥4 pictures,
  // a description, equipment; sample-marked where no source gave them (templateKit.fullUnitRooms).
  if (phase === "mock" && data.rooms?.length) data = { ...data, rooms: fullUnitRooms(data) };
  // ADR-0027 template-first: a recipe naming an art template renders through the COMPLETE
  // reference-fidelity page template — in BOTH phases (mock=live). Unknown id → composition.
  if (recipe.template && TEMPLATES[recipe.template]) {
    // ADR-0044: tenant-set module content (amenities/hours/pricing/POI/…) is woven
    // in HERE, once, for every template — writing it into all 16 would be the 100×N
    // trap the architecture forbids, and template no. 17 would silently ship without it.
    // whole-unit-band (owner: „C”): the whole place leaves the room grid for its own
    // band, in EVERY template — the templates only ever see the rooms.
    data = splitWholeBand(data);
    const raw = injectWholeBand(TEMPLATES[recipe.template]!.render(recipe, data, phase), data, phase);
    const page = stampSampleRoomPhotos(
      stampAmenityItems(stampSellingPointsAnchor(withModuleSections(raw, data, phase, modOpts), data), data, phase, modOpts),
      data,
      phase,
    );
    return finish(
      injectImgFallback(
        stampNativeCoverage(page, [
          ...new Set([...measureNativeCoverage(raw, data), ...measureModuleCoverage(page)]),
        ]),
      ),
    );
  }
  const skin = SKINS[recipe.skin];
  if (!skin) throw new Error(`unknown skin: ${recipe.skin}`);
  const archetype = ARCHETYPES[recipe.archetype];
  if (!archetype) throw new Error(`unknown archetype: ${recipe.archetype}`);

  const activeSections = recipe.sections.filter((s) => {
    // Data-only modules (stats): dropped without real data in BOTH phases (never fabricated).
    if (s.kind === "stats" && !(data.stats && data.stats.length)) return false;
    // §B.17 phase gate: on LIVE, drop sample-capable modules (rooms/reviews) that have no real
    // data — their marked sample content is mock-only. On MOCK, keep them (marked sample).
    if (phase === "live" && isSampleOnly(s.kind, data)) return false;
    return true;
  });

  // Each primitive renders a chosen VARIANT to a fixed HTML block; the archetype ARRANGES
  // the blocks (it never adds or drops one — that is enforce()'s job). This keeps mock=live:
  // same recipe (skin + archetype + sections/variants) + different data → identical structure.
  const variantCss = new Set<string>();
  const rendered: RenderedSection[] = activeSections.map((s) => {
    const prim = PRIMITIVES[s.kind];
    if (!prim) throw new Error(`unknown primitive: ${s.kind}`);
    const vid = s.variant && prim.variants[s.variant] ? s.variant : prim.default;
    const variant = prim.variants[vid]!;
    if (variant.css) variantCss.add(variant.css);
    let html = variant.render(data, s.copy);
    // ADR-0025 ② emphasis: stamp the section root so EMPHASIS_CSS can size it in the page
    // hierarchy. The spine (hero/enquiry) never carries emphasis. `.replace` hits the FIRST
    // `<section` = the primitive's root (each primitive renders exactly one).
    const emphasis = s.kind === "hero" || s.kind === "enquiry" ? undefined : s.emphasis;
    if (emphasis && emphasis !== "normal") {
      html = html.replace("<section", `<section data-cit-emphasis="${emphasis}"`);
    }
    return { kind: s.kind, html };
  });
  const body = archetype.arrange(rendered);
  const extraCss = [...variantCss].join("\n");

  // The composition path gets the same tenant-set sections as the template path —
  // a module must not depend on which rendering route the recipe happened to take.
  const rawPage = `<!doctype html>
<html lang="${data.lang ?? "hu"}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escText(seoTitle(data))}</title>
  ${renderSeoHead(data, phase)}
  ${renderSkinFontLinks(skin)}
  <style>
  ${renderSkinVars(skin, data.palette?.accent)}
${PRIMITIVE_CSS}
${CHROME_CSS}
${extraCss}
${archetype.css}
${EMPHASIS_CSS}
  </style>
</head>
<body class="cit-arch-${archetype.id}">
    ${renderNav(data, archetype.navLinks ? activeSections.map((s) => s.kind) : undefined)}
    ${body}
    ${renderFooter(data)}
</body>
</html>`;
  const page = stampSampleRoomPhotos(
    stampAmenityItems(stampSellingPointsAnchor(withModuleSections(rawPage, data, phase, modOpts), data), data, phase, modOpts),
    data,
    phase,
  );
  return finish(
    injectImgFallback(
      stampNativeCoverage(page, [
        ...new Set([...measureNativeCoverage(rawPage, data), ...measureModuleCoverage(page)]),
      ]),
    ),
  );
}

/**
 * ADR-0089 ⑦ — drop the gallery section, but never leave the page picture-less.
 * On a collage hero the gallery IS the header imagery: there, stripping would take
 * the last photo, so instead the page is re-rendered with a SINGLE photo. Same
 * deterministic renderer, no special-case markup.
 */
function withoutGallery(
  page: string,
  recipe: Recipe,
  data: SiteData,
  opts: Parameters<typeof renderSite>[2],
): string {
  const stripped = stripGallerySections(page);
  if (stripped !== page && /<img\b/i.test(stripped)) return stripped;
  if (data.photos.length > 1) {
    const heroOnly = renderSite(recipe, { ...data, photos: data.photos.slice(0, 1) }, {
      ...opts,
      hideGallery: false,
    });
    // One photo still opens the stock fill's gallery (owner 2026-11-07): the hidden gallery stays
    // hidden — cut it from the hero-only page too, when the page keeps a picture without it.
    // Art templates only (parallax keeps its hero as a background image); the composition
    // archetypes' hero-only page is left as it was (module-preview-check: their picture IS there).
    if (!recipe.template) return heroOnly;
    const cut = stripGallerySections(heroOnly);
    const heroUrl = data.photos[0]!.url;
    const shown = (h: string): boolean => new RegExp(`(?:src="|url\\(['"]?)${heroUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(h);
    return cut !== heroOnly && shown(cut) ? cut : heroOnly;
  }
  return page;
}

function escText(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Copy words naming a floor plan (hu · en · de · hr/sl · it): such drawings never stand on a page. */
const FLOOR_PLAN_WORDS = /alaprajz|floor ?plans?|grundriss|tlocrt|načrt|planimetri/i;

/** Drops a section copy field that names floor plans — the template then prints its default heading. */
export function withoutAbsentPictureClaims(recipe: Recipe): Recipe {
  if (!recipe.sections?.some((s) => s.copy && Object.values(s.copy).some((v) => typeof v === "string" && FLOOR_PLAN_WORDS.test(v)))) return recipe;
  return {
    ...recipe,
    sections: recipe.sections.map((s) => {
      if (!s.copy) return s;
      const copy = Object.fromEntries(Object.entries(s.copy).filter(([, v]) => !(typeof v === "string" && FLOOR_PLAN_WORDS.test(v))));
      return { ...s, copy };
    }),
  };
}

/** A street / square / promenade named in the label (hu · en · de · hr/sl): an address, not a feature. */
const ADDRESS_WORDS = /(?:^|[\s,])(?:\S*\s)?(?:utc[aáá]\S*|út(?:ja|on|nál)?|útján|tér(?:en|nél)?|köz(?:ben)?|sétány\S*|fasor\S*|körút\S*|street|road|avenue|straße|strasse|gasse|ulica|ulici|cesta|trg)(?=$|[\s,.])/i;
export function isAddressLabel(label: string): boolean {
  return ADDRESS_WORDS.test(label.trim());
}

/** A label ending on a conjunction / comma (hu · en · de · hr): the generator cut it mid-phrase. */
const DANGLING_END = /(?:[\s,;:–-]+(?:és|vagy|meg|valamint|illetve|and|or|und|oder|i|ili|te))+[\s,;:–-]*$|[\s,;:–-]+$/i;
