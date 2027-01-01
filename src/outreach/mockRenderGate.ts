// RENDERED-MOCK QUALITY GATE — the last look at the page before a lead gets the link (2026-11-24).
//
// WHY THIS EXISTS (owner, 2026-11-24): the week before, catastrophic mocks went out to leads
// under his name — a lead with 60 own photos got three town-church pictures, and the 78 new
// generator mocks of 11-24 ALL failed a manual look: the same photo 3–5 times on one page,
// attraction pictures from the portal (church tower, castle, house-rules scan, floor plan)
// shown as the lodging's own, mobile pages scrolling sideways on one long uppercase word, and
// a stock bedroom in the gallery. Every existing gate passed them: they read the DB inputs,
// none of them looked at the page the lead actually opens.
//
// WHAT IT DOES: renders the mock exactly as a phone does (390 px, motion off so every section
// is in its final state), scrolls the whole page so lazy images load, and fails it on:
//   repeat   — the same picture (same URL or same dHash, photoHash.ts) in two visible places
//   subject  — not a picture of the lodging: the local classifier (media/photoKind.ts) sees a
//              document, plan, ad, toilet, map, logo — or a sight of the area off the hero; also
//              a cached paid vision verdict of ad / sign-map / document / toilet
//   stock    — a sample picture (public/assets/stock or the styled library, engine/stock.ts) anywhere
//              but a MARKED gallery / room-card slot: in the hero, the opening, a band, the contact
//              picture, or without its „MINTA” mark (ADR-0479, plan kepnelkuli-hero ⑩; until
//              2026-11-25 any sample picture failed the page)
//   overflow — the page is wider than the phone (horizontal scroll)
//   broken   — an image that does not load
//   render   — the page could not be rendered at all (no render = no send)
//
// ⚠️ NOT A RULE: hovamenjek file names. "<town>-N.jpg" next to "<town>-<lodging>N.jpg" looked like
// the portal's attraction photos, but measured on Babarózsa (Gyenesdiás, 11-24) every "gyenesdias-N"
// was the lodging's own bedroom or house — the portal names only the first upload. Attraction
// pictures sit in the lodging's own portal folder; only a vision verdict can tell them apart.
//
// ⛔ NOT ACKNOWLEDGEABLE. The 11-24 incident's root cause was a bot that acknowledged the
// photo gate on all 318 queued mocks. This gate has no ack: a failing mock is regenerated.
// The verdict is cached in `mock_artifact.inputs.renderGate` against the file's mtime, so a
// rerender or regeneration is re-checked automatically.

import { existsSync, readFileSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { sql } from "kysely";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import sharp from "sharp";
import { config } from "../config.js";
import { DEPTH_TEMPLATES } from "../generator/depthArm.js";
import { db } from "../db/client.js";
import { countryConfigSync, countryOfLead, DISPATCH_DEFAULTS } from "../country.js";
import { isSamePicture, sizelessPhotoKey } from "../engine/samePicture.js";
import { repeatsText } from "../text/textOverlap.js";
import { dHashFromBuffer } from "../generator/photoHash.js";
import { readCachedScores, photoUrlKey } from "../generator/heroPick.js";
import { PORTAL_USER_AGENT } from "../scraper/sources/portals/politeness.js";
import { acquireRenderSlot } from "./heroShot.js";
import { classifyPhotoBuffer, peopleMass, PEOPLE_OFF_PAGE, fitsBand, fitsContact, fitsHero, ownHeroBarWhy, fitsOpening, isOffPagePhoto, isRoomHero, photoKindAvailable, photoOverlayLabels, photoTextOff, photoTextWhy, withLetters, type PhotoKind } from "../media/photoKind.js";
import { createPhotoCache } from "./photoCache.js";
import { STOCK_PREFIX, stockLandscapePlaced, stockLibraryHas, stockHeroOutOfReach, stockHeroRefusal, stockUrl } from "../engine/stock.js";
import { CITY_POPULATION_MIN, judgeTownPicture } from "../media/townPick.js";
import { barrenHeroWhy } from "../media/heroRegions.js";
import { townHeroRefusal, type TownHeroLike } from "../media/townCurated.js";
import { SHARED_HERO_TOWNS, townName, townsSharingHero } from "../media/townPhotoSet.js";
import { TEXT_MIN_CONTRAST } from "../engine/palette.js";
import { headingKey } from "../text/headingKey.js";
import { roomNameFault } from "../engine/roomNames.js";
import { sampleUnitKindOf, sampleUnitNounOf, type SampleUnitNoun } from "../engine/sampleFromSource.js";
import { T, unitsNounLabel } from "../engine/templateKit.js";
import { loadPack } from "../i18n/packs.js";
import { loadLead } from "../generator/persist.js";
import { collectWriterSources, unitTextsOf, type WriterSourceLead } from "../generator/writerSources.js";
import { outreachPrefill } from "../email/leadEmails.js";
import { cleanEmailAddress, validEmailSyntax } from "../scraper/contactEvidence.js";

/** Bump when the rules change: every cached verdict of an older version is re-checked. */
// 17 (11-27, HR approval chain): a town picture is judged at the picker's width (media/townPick.townJudgeInput) —
// the same input for the same rule; the page's 1280 px file had failed pictures the picker had passed at 330 px.
// 18 (11-27, ADR-0503 „Feltöltés elhagyás helyett”): the dim phone first screen, a room hero with an outside alternative,
// the hero title on its picture, the empty map box, a band caption that is no sentence.
// 19 (11-27, ADR-0505 ㉒): a hero with painted labels („A2(2+2)”).
// 20 (11-29): the lettering rule on EVERY photo slot (photoKind.photoTextOff: painted labels, a name graphic); a still
//    hero on a moving-hero template (depthArm.DEPTH_TEMPLATES).
// 21 (12-01, brief hero-kopar-szikla-vis): bare rock / a mountain face over a town strip never opens — own, town or base hero
//    (media/heroRegions.barrenHeroWhy, three views).
// 22 (12-01, ADR-0534 — the owner on /jovahagyas 17:00): a portrait strip, a scene flaw (laundry, a run-down / side / back
//    facade, a construction site, garbage, a water tower / statue), a cable across the view never opens (heroRegions); a
//    library picture showing a settlement is no base hero; a city opens on a townscape, never on a library landscape; a page
//    with no hero picture (a gradient cover) never goes out.
// 23 (12-03, owner via the coordinator): a library landscape of unknown place (no region tag) never opens (stockLandscapePlaced).
// 24 (12-03, owner via the coordinator): no library picture but a placed landscape opens a page (rooms, interiors, styled samples).
// 25 (12-03, owner „fürdőszoba foglalható? NEM MÁR!”): a sample unit no source states is never offered for booking
//    (sampleUnitBookingWhy).
// 26 (12-03, owner „teli-demó”): a unit's details window has ≥ 4 pictures and never the empty state (unitWindowWhy).
// 27 (12-03, owner — Beregi, Tiszaújváros): a placed library landscape of another landscape unit or beyond the distance
//    ceiling never opens (engine/stock.stockHeroOutOfReach — engine/landscapeUnit.ts); a build-marked one neither.
// 28 (12-06, QA-3 — Réti dc0453d1, Orgona d8bc3e8d): every hero title line (the accent too) against the ground behind it
//    on the phone AND the desktop, at three scroll positions (the Parallax's desktop photo is fixed: the title slides over
//    the sky); a faint line gets the accent switch, then a stronger veil (heroLinesContrast / heroLineFix).
// 29 (12-07, coordinator Terv-kép — deploy gate 1d, Linetta Vendégház: a booked calendar day 4.42:1 under load): every
//    measurement waits for the runtime widgets to hydrate and for every finite transition to end (SETTLED_JS); the
//    runtime's widgets never ease under data-cit-no-motion (cit-modules.css). A contrast fail read mid-transition re-judges.
// 30 (12-07, coordinator Terv-kép — 127 rows exhausted on „ismétlődő szöveg”): list cards (rooms, units, POI) name things and
//    stay out of the repeat rule; a word of the shorter line counts once (textOverlap).
// 31 (12-10, Gépi kapu áteresztés — 204 rows exhausted on „kevés kép a lapon”): an own-photo page with a town opening picture
//    meets the own-photo page's rule (the country's minimum of distinct own photos), not the few-photo town page's 12 pictures.
// 32 (12-28, Production — 105 Parallax rows held on „ismétlődő szöveg”): a guest-quote card's signature („Vendég” + „Teljes
//    vélemény a Google-on”, the owner's 12-14 quote row) is a card, out of the repeat rule like the room / unit / POI cards;
//    and a card in a swipe row (the quote carousel) past the screen edge is not „kilógó szöveg” unless its own box cuts it.
export const RENDER_GATE_VERSION = 32;
/**
 * The tallest ink-free vertical run a phone page may have (CSS px at 390). Above it a whole band rendered empty
 * (a background that never painted, a section whose content is missing — the §B no-JS empty-band case). The
 * templates' own rhythm stays under it (measured 11-26 on the 18 sample mocks: wordmark-grow's tallest run is
 * 286 px); a thin SECTION (two cards and padding) is not a band and is handled by the generator's own rules.
 */
export const PAGE_MAX_GAP_PX = 400;

/**
 * The opening screen's top part must carry a picture, not a near-blank band (coordinator 2026-11-25, Igal: an
 * almost white hero). Measured on 20 blind first screens: Igal 95 % of its pixels light (luma > 200), every page
 * with a picture ≤ 9 %. At or above this share the hero is blank.
 */
export const HERO_MAX_LIGHT_SHARE = 0.6;

/** The phone's first screen, photo band (ADR-0503 ⑫, measured 11-27 on 41 live pages + Castor): mean luma under this = dark… */
export const HERO_SCREEN_DARK = 55;
/** Reference only (not a rule): above this the screen is no longer dim. The 41-page measurement: Castor 46.8 fails; a dark but
 *  sharp forest (62.6), a dusk garden (67.1) and the fixture's shaded facade (59) pass. */
export const HERO_SCREEN_DIM = 70;


/** The hero title is large text: WCAG's 3:1 for large text, against the picture behind it (⑮). */
export const HERO_TITLE_MIN_CONTRAST = 3;

/** A computed CSS colour as [r,g,b] 0–255: „rgb(…)/rgba(…)” or the „color(srgb r g b / a)” a color-mix() resolves to. */
export function cssRgb(c: string): [number, number, number] | null {
  const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(c);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  const k = /color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)/.exec(c);
  return k ? [Number(k[1]) * 255, Number(k[2]) * 255, Number(k[3]) * 255] : null;
}

/**
 * A text colour against a clip of its GROUND (the letters made transparent): the ground is the clip's median grey —
 * typical of what most of the letters stand on. Grey luma → WCAG luminance (sRGB curve).
 */
export function groundContrast(rgb: readonly [number, number, number], ground: Uint8Array | Buffer, text: string): { ratio: number; text: string; groundLuma: number } | null {
  if (!ground.length) return null;
  const g = [...ground].sort((a, b) => a - b);
  const textLuma = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
  const median = g[Math.floor(g.length / 2)]!;
  // the part of the ground closest to the letters' own tone: the lighter quarter for a light line, the darker for a dark one
  const bg = textLuma >= median ? g[Math.floor(g.length * 0.75)]! : g[Math.floor(g.length * 0.25)]!;
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const lt = lin(textLuma);
  const lb = lin(bg);
  return { ratio: Math.round(((Math.max(lt, lb) + 0.05) / (Math.min(lt, lb) + 0.05)) * 100) / 100, text, groundLuma: median };
}

/** One part of the first-screen h1 (its accent <em>, or its plain text) at its worst measured place. */
export interface HeroLineContrast {
  readonly text: string;
  /** an <em> in its own accent tint (the Parallax): the tone switch can answer it; an <em> in its line's colour is plain */
  readonly accent: boolean;
  /** the line's own colour, the worst ratio over the measured scroll positions */
  readonly ratio: number;
  /** what white / the dark ink would read at their own worst position on the same grounds */
  readonly white: number;
  readonly dark: number;
  /** "390×844@0" — the viewport and scroll offset of the worst position */
  readonly where: string;
}

/**
 * EVERY LINE OF THE HERO TITLE ON ITS PICTURE, AS THE GUEST SCROLLS (QA-3, 12-06: Réti dc0453d1 „KISÁLLATTAL IS” beige,
 * Orgona d8bc3e8d „SZAUNÁS PIHENÉS” pale blue-grey — both on a light sky; the gate had passed both). The old ⑮ looked at
 * the phone's first screen only, at scroll 0; the desktop page loaded no images; and the Parallax's desktop photo is
 * background-attachment: fixed — the title slides up over the still picture while the guest scrolls, and the sky comes
 * under the accent line. Here: the letters are made transparent and their halo off (as the 11-28 calibration measured:
 * against the lighter quarter of the bare ground, Horizont 2.36 · Napfény 2.80 fail, six good pages 3.19–8.72), the ground under each part (the <em> accent and the plain text) is shot at scroll 0 and
 * at two offsets while the title is still well below the top bar, and the worst ratio is the line's. White and the dark ink
 * are measured on the same grounds, so the fix ladder can tell whether switching the colour answers it or a veil is needed.
 */
export async function heroLinesContrast(page: Page, tag: string): Promise<HeroLineContrast[]> {
  const FIND = `(() => { const h = [...document.querySelectorAll("h1")].find((e) => { const r = e.getBoundingClientRect(); return r.width > 20 && r.height > 10 && r.top < innerHeight && r.bottom > 0 && getComputedStyle(e).visibility !== "hidden"; }); return h || null; })()`;
  // the hero's accented lead line when it is not the h1 itself (Kapunyitás, Wordmark: a line under the name): its accent too
  const LEAD = `(() => { const h = ${FIND}; const l = document.querySelector('[data-cit-copy="hero.lead"]'); if (!l || !h || l === h || h.contains(l) || l.contains(h)) return null; const r = l.getBoundingClientRect(); return r.width > 20 && r.top < innerHeight && r.bottom > 0 && getComputedStyle(l).visibility !== "hidden" ? l : null; })()`;
  // owner 2026-12-10: a faint title gets a dark letter contour (heroContour.ts, data-cit-contour) instead of a darkening
  // veil — the contour carries the letters on any ground, so the contoured hero's lines are not measured against the photo
  if (await page.evaluate(`(() => { const h = ${FIND}; return !!(h && h.closest("[data-cit-contour]")); })()`)) return [];
  const top = (await page.evaluate(`(() => { const h = ${FIND}; return h ? h.getBoundingClientRect().top + scrollY : null; })()`)) as number | null;
  if (top == null) return [];
  // the title stays below a ~120 px top bar: at most that far up, in three steps (no step when the title already sits high)
  const room = Math.max(0, top - 120);
  const offsets = [0, ...(room > 60 ? [Math.round(room * 0.5), Math.round(room)] : [])];
  const worst = new Map<string, HeroLineContrast>();
  // the parts and their colours BEFORE the letters are hidden
  const PARTS = `(() => { const h = ${FIND}; if (!h) return []; const out = []; const box = (r) => ({ x: Math.max(0, r.left), y: Math.max(0, r.top), w: Math.min(innerWidth - Math.max(0, r.left), r.right - Math.max(0, r.left)), h: Math.min(innerHeight - Math.max(0, r.top), r.bottom - Math.max(0, r.top)) });
    const l = ${LEAD};
    for (const e of [...h.querySelectorAll("em"), ...(l ? l.querySelectorAll("em") : [])]) out.push({ ...box(e.getBoundingClientRect()), c: getComputedStyle(e).color, text: (e.textContent || "").trim().slice(0, 40), accent: getComputedStyle(e).color !== getComputedStyle(e.parentElement).color });
    for (const n of h.childNodes) { if (n.nodeType !== 3 || !(n.textContent || "").trim()) continue; const rg = document.createRange(); rg.selectNodeContents(n); out.push({ ...box(rg.getBoundingClientRect()), c: getComputedStyle(h).color, text: (n.textContent || "").trim().slice(0, 40), accent: false }); }
    if (!out.length) out.push({ ...box(h.getBoundingClientRect()), c: getComputedStyle(h).color, text: (h.textContent || "").trim().slice(0, 40), accent: false });
    return out.filter((b) => b.w >= 20 && b.h >= 10); })()`;
  const HIDE = `(() => { const h = ${FIND}; if (!h) return; const l = ${LEAD}; for (const e of [h, ...h.querySelectorAll("*"), ...(l ? [l, ...l.querySelectorAll("*")] : [])]) { e.dataset.citColor = e.style.color; e.dataset.citFill = e.style.webkitTextFillColor || ""; e.dataset.citShadow = e.style.textShadow || ""; e.style.setProperty("color", "transparent", "important"); e.style.setProperty("-webkit-text-fill-color", "transparent", "important"); e.style.setProperty("text-shadow", "none", "important"); } })()`;
  const SHOW = `(() => { const h = ${FIND}; if (!h) return; const l = ${LEAD}; for (const e of [h, ...h.querySelectorAll("*"), ...(l ? [l, ...l.querySelectorAll("*")] : [])]) { e.style.removeProperty("color"); e.style.removeProperty("-webkit-text-fill-color"); e.style.removeProperty("text-shadow"); if (e.dataset.citShadow) e.style.textShadow = e.dataset.citShadow; if (e.dataset.citColor) e.style.color = e.dataset.citColor; if (e.dataset.citFill) e.style.webkitTextFillColor = e.dataset.citFill; delete e.dataset.citColor; delete e.dataset.citFill; delete e.dataset.citShadow; } })()`;
  try {
    for (const y of offsets) {
      await page.evaluate(`window.scrollTo(0, ${y})`);
      await page.waitForTimeout(y ? 250 : 0);
      const parts = (await page.evaluate(PARTS)) as { x: number; y: number; w: number; h: number; c: string; text: string; accent: boolean }[];
      if (!parts.length) continue;
      await page.evaluate(HIDE);
      for (const p of parts) {
        const rgb = cssRgb(p.c);
        if (!rgb) continue;
        const clip = await page.screenshot({ clip: { x: Math.floor(p.x), y: Math.floor(p.y), width: Math.max(1, Math.floor(p.w)), height: Math.max(1, Math.floor(p.h)) } });
        const ground = await sharp(clip).greyscale().raw().toBuffer();
        const v = groundContrast(rgb, ground, p.text);
        if (!v) continue;
        const white = groundContrast([255, 255, 255], ground, p.text)?.ratio ?? 0;
        const dark = groundContrast([22, 24, 26], ground, p.text)?.ratio ?? 0;
        const key = `${p.accent ? "em" : "h1"}|${p.text}`;
        const prev = worst.get(key);
        if (!prev) worst.set(key, { text: p.text, accent: p.accent, ratio: v.ratio, white, dark, where: `${tag}@${y}` });
        else worst.set(key, { ...prev, ...(v.ratio < prev.ratio ? { ratio: v.ratio, where: `${tag}@${y}` } : {}), white: Math.min(prev.white, white), dark: Math.min(prev.dark, dark) });
      }
      await page.evaluate(SHOW);
    }
  } finally {
    await page.evaluate("window.scrollTo(0, 0)").catch(() => undefined);
  }
  return [...worst.values()];
}

/** The phone's and the desktop's measure of one title: per line its worst place, and the worst white / dark of both. */
export function mergeHeroLines(a: readonly HeroLineContrast[], b: readonly HeroLineContrast[]): HeroLineContrast[] {
  const out = new Map<string, HeroLineContrast>();
  for (const l of [...a, ...b]) {
    const key = `${l.accent ? "em" : "h1"}|${l.text}`;
    const prev = out.get(key);
    out.set(key, !prev ? l : { ...(l.ratio < prev.ratio ? l : prev), white: Math.min(prev.white, l.white), dark: Math.min(prev.dark, l.dark) });
  }
  return [...out.values()];
}

/**
 * THE MACHINE'S OWN NEXT STEP for a faint title line (CLAUDE.md §2c — never a per-page fix): an accent line takes white or
 * the dark ink if one of them reads at every measured place (siteData.heroAccentTone, as since 11-28); otherwise the letters
 * get a contour (siteData.heroVeil — owner 2026-12-10: no darkening veil; heroContour.ts: dark under white copy, page-ground
 * coloured under the Kapunyitás's ink), and a contoured title counts as legible.
 */
export function heroLineFix(l: HeroLineContrast): "hero-accent-dark" | "hero-accent-light" | "hero-veil" {
  if (l.accent && Math.max(l.white, l.dark) >= HERO_TITLE_MIN_CONTRAST) return l.white >= l.dark ? "hero-accent-light" : "hero-accent-dark";
  return "hero-veil";
}

/** Mean luma and Laplacian variance of the band 25–70 % down a greyscale clip (w × h, 1 byte a pixel). */
export function heroScreenStats(g: Uint8Array | Buffer, w: number, h: number): { midMean: number; midLap: number } {
  const H = Math.floor(h);
  const y0 = Math.round(H * 0.25);
  const y1 = Math.round(H * 0.7);
  let n = 0;
  let sum = 0;
  let m = 0;
  let m2 = 0;
  for (let y = Math.max(1, y0); y < Math.min(H - 1, y1); y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      sum += g[i]!;
      const l = 4 * g[i]! - g[i - 1]! - g[i + 1]! - g[i - w]! - g[i + w]!;
      n++;
      m += l;
      m2 += l * l;
    }
  }
  return n ? { midMean: sum / n, midLap: m2 / n - (m / n) ** 2 } : { midMean: 255, midLap: 1e9 };
}

/** A town page (no / few own photos, plan kepnelkuli-hero) carries at least this many distinct pictures (coordinator 2026-11-25: „tele kell lennie képpel”). */
export const TOWN_PAGE_MIN_PICTURES = 12;

/** The only places a MARKED sample picture may stand (plan kepnelkuli-hero ⑩, ADR-0479). */
const SAMPLE_MODULES = new Set(["gallery", "rooms"]);

/** The mock's town pictures (siteData.townPhoto / townGallery) — judged by the town rule, not the lodging rule. */
export interface TownUrls {
  readonly hero?: string;
  /** The pick's tier of the hero (town / land / region): the gate re-judges it at that tier, as it was picked. */
  readonly heroTier?: "town" | "land" | "region";
  /** The town hero's focus point (TownPhoto.focusX / focusY): the page covers from it, the barren-hero rule measures there. */
  readonly heroFocus?: { readonly fx: number; readonly fy: number };
  /** The town is a coastal one (siteData.townStyle „mediterranean”): its landscape hero shows the sea. */
  readonly coast?: boolean;
  /** The town's population (town_photo_set.stats.population, Wikidata P1082): a city opens on a townscape. */
  readonly population?: number;
  readonly gallery: readonly string[];
  /** The lead's place (siteData.geo / place.country): a library landscape opens only in its own landscape unit (12-03). */
  /** The own photos all fell below the opening bar (siteData.ownHeroBelowBar): the page needs a town or region picture. */
  readonly belowBar?: boolean;
  readonly lead?: { readonly geo?: { readonly lat: number; readonly lon: number }; readonly country?: string; readonly city?: string };
  /** The town pictures that must not open the page (not the town itself — townCurated.townHeroRefusal): url → why. */
  readonly notTown?: Readonly<Record<string, string>>;
  /** rules 13: the town pictures PROVEN to be of the town (town_photo_set proven) — judged by the picker's proven rule (sizeless keys). */
  readonly proven?: ReadonlySet<string>;
}

/** The town's population from its picture set (town_photo_set.stats.population — the picker stores Wikidata P1082). */
async function townPopulationOf(country: string | undefined, city: string | undefined): Promise<{ population: number } | null> {
  if (!country || !city) return null;
  const r = await db
    .selectFrom("town_photo_set")
    .select(sql<string | null>`stats->>'population'`.as("p"))
    .where("country", "=", country)
    .where("city", "=", city)
    .executeTakeFirst()
    .catch(() => undefined);
  const n = Number(r?.p);
  return r?.p != null && Number.isFinite(n) && n > 0 ? { population: n } : null;
}

/**
 * rules 13 (coordinator 12-11: after the rules-13 deploy 48 of 65 woken plans failed the gate — the gate re-judged a PROVEN
 * picture of the town with the plain town rule, the one the picker no longer applies to it): the set's proven pictures, as
 * sizeless keys, so the gate judges them by the SAME rule that picked them (one rule, never two).
 */
async function townProvenOf(country: string | undefined, city: string | undefined): Promise<Set<string>> {
  if (!country || !city) return new Set();
  const r = await db
    .selectFrom("town_photo_set")
    .select(sql<string[] | null>`(select array_agg(e->>'url') from jsonb_array_elements(heroes || gallery) e where (e->>'proven')::boolean is true)`.as("u"))
    .where("country", "=", country)
    .where("city", "=", city)
    .executeTakeFirst()
    .catch(() => undefined);
  return new Set((r?.u ?? []).filter((u): u is string => typeof u === "string").map((u) => sizelessPhotoKey(u)));
}
const isProven = (town: TownUrls, u: string): boolean => town.proven?.has(sizelessPhotoKey(u)) === true;

/** A town hero that is a hero in SHARED_HERO_TOWNS or more towns' sets (owner 12-02, ADR-0541): url → why. */
async function sharedHeroRefusal(p: { url?: string; pageUrl?: string } | undefined): Promise<Record<string, string>> {
  if (typeof p?.url !== "string") return {};
  const n = await townsSharingHero(p.pageUrl);
  return n >= SHARED_HERO_TOWNS ? { [p.url]: `${n} különböző település közös nyitóképe — egyiknek sem jellemző` } : {};
}

/** The town-picture rule a verdict was judged by: 1 = the hero shows the town (11-29), 2 = the gallery too + people. */
/** 3 = rules 13 (12-11): a proven picture of the town is judged by the picker's proven rule. */
/** 4 = 12-15: a grave / tomb / cemetery picture (townCurated.GRAVE_SUBJECT) — a stored pass carrying one is judged again. */
/** 5 = 12-17: another lodging named in the title (townCurated.LODGING_SUBJECT) and the coordinate-less namesake landscape. */
export const TOWN_RULE_STAMP = 5;

/** A town picture whose main subject is a person (the people detector, photoKind.peopleMass — coordinator 11-29). */
async function townPictureShowsPerson(url: string, b: Buffer): Promise<boolean> {
  const v = await judgePhoto(url, b).catch(() => null);
  return v != null && peopleMass(v) >= PEOPLE_OFF_PAGE;
}

/** The page's town pictures that may not open it (townCurated.townHeroRefusal) — from the plan's inputs. */
export function townHeroRefusalsOf(inputs: unknown): Record<string, string> {
  const sd = (inputs as { siteData?: { city?: string; townPhoto?: TownHeroLike; townGallery?: TownHeroLike[] } } | null)?.siteData;
  const out: Record<string, string> = {};
  const city = townName(sd?.city ?? "");
  for (const p of [...(sd?.townPhoto ? [sd.townPhoto] : []), ...(sd?.townGallery ?? [])]) {
    if (typeof p?.url !== "string") continue;
    const why = townHeroRefusal(p, city);
    if (why) out[p.url] = why;
  }
  return out;
}

const VIEWPORT = { width: 390, height: 844 };
/** The letter's picture (heroShot.ts VIEWPORT): its first screen is measured too. */
const DESKTOP_VIEWPORT = { width: 1216, height: 760 };
/** An image smaller than this on screen is an icon / logo / avatar, not a photo slot. */
const MIN_SLOT_PX = 80;
const IMG_GAP_MS = 400;
/** Network quiet = no request in flight and none started or finished for this long (Playwright's networkidle uses 500 ms). */
const QUIET_MS = 500;

/** Vision subjects that never belong on a lodging page shown to its owner. */
const FORBIDDEN_SUBJECTS = new Set(["ad_banner", "sign_map", "people_doc", "toilet"]);

export type RenderFindingCode = "repeat" | "subject" | "stock" | "overflow" | "broken" | "render" | "thin" | "gap" | "contrast" | "text";

/**
 * Bump when the page-text rules (roomNamesWhy, contactMailtoWhy, sampleUnitBookingWhy) or the render steps answering them change: the chain's
 * retry re-renders a plan with a „text” finding once per rule (chainSupply, inputs.pageTextRule).
 */
// 4 (12-06, QA rooms.bookable): „csak egyben kiadó” on a lodging of several units, a booking button on a feature card
//   (wholeOnlySeveralWhy, featureBookingWhy) — the text step re-renders with the sample hints recomputed from the source.
// 5 (12-07, Terv-kép): the units section named „Szobák” on a camping / apartment house / hostel (unitsNounWhy).
// 6 (12-07, Terv-kép — Apartment Bakarić, Hajós Ház): the unit decision reads the own site's unit text and the listings'
//   whole prose (writerSources.unitTextsOf) — a plan already re-rendered for rule 4/5 with the name-only hints gets one more.
export const PAGE_TEXT_RULE = 6;
/** The detail prefix of the letting-unit findings — the text step (chainSupply.retryFailedPlan) recomputes the sample
 *  hints from the source for them, and the owner's Mehet is carried to the fixed file (refreshMock, inputs.unitsSwap). */
export const UNIT_RULE_PREFIX = "kiadó egység:";

/**
 * „CSAK EGYBEN KIADÓ” ON A LODGING OF SEVERAL UNITS (QA blind benchmark 12-06, rooms.bookable: „Apartmani Franić”, „Studio
 * Apartments Bella”, Pásti Pincék with „2 lakás” in its source, PK Szálló, Badacsony Camping — „Cijeli smještaj — samo u
 * cijelosti”). The page's whole-only band (data-cit-whole-mode="main") stands only on a lodging that is ONE unit: where its
 * name or its source states several (a plural unit word in any language, counted units, a room-letting type, a camping —
 * sampleFromSource.sampleUnitKindOf, the generator's own decision), the page fails. Pure: `unitKind` is that decision.
 */
/** The whole-only band ELEMENT (moduleSections.wholeBandBlock) — not the stylesheet's [data-cit-whole-mode="main"] selector. */
const WHOLE_ONLY_BAND = /<div class="cit-wholeband" data-cit-whole-mode="main"/;
export function wholeOnlySeveralWhy(html: string, unitKind: string | null | undefined): string | null {
  if (!WHOLE_ONLY_BAND.test(html)) return null;
  if (!unitKind || unitKind === "whole") return null;
  return `${UNIT_RULE_PREFIX} „csak egyben kiadó” sáv, pedig a név vagy a forrás több kiadó egységet mond (${unitKind}) — egység-kártyák kellenek`;
}

/**
 * A BOOKING BUTTON ON A CARD THAT IS NO UNIT (QA 12-06: „Saját parkoló”, „Napozóterasz” in the „Kiemelt” rows, each with a
 * „Foglalás” under it). A booking is a unit's or the whole place's: a feature card (its line is a highlight —
 * data-cit-copy="highlights") followed by a link to the booking box fails. Pure.
 */
export function featureBookingWhy(html: string): string | null {
  const m = /\bdata-cit-copy="highlights"[^>]*>([^<]{0,120})<\/(?:h3|h4|p|span|strong|li|div)>\s*<a\b[^>]*\bhref="#cit-(?:enquiry|booking)"/.exec(html);
  return m ? `${UNIT_RULE_PREFIX} foglalás-gomb nem kiadó egységen (kiemelt jellemző): „${unescHtml(m[1] ?? "").trim().slice(0, 40)}”` : null;
}

/**
 * THE UNITS SECTION NAMED „SZOBÁK” ON A LODGING OF ANOTHER KIND (Terv-kép 12-07, after QA 12-06: Badacsony Camping's
 * cards stood under „Szobák”). A template's link to its units section (href="#cit-rooms" / "#xx-rooms") reads the page
 * language's „Szobák” / „Szobáink”, while the lead's source names pitches, mobile homes, cabins, a hostel's beds or
 * apartments (sampleFromSource.sampleUnitNounOf) — the page fails; the re-render names them (templateKit.unitsNounLabel).
 * Pure: `noun` is that decision.
 */
const UNITS_LINK = /<a\b[^>]*\bhref="#(?:cit|[a-z]{2})-rooms"[^>]*>\s*([^<]{1,60}?)\s*<\/a>/g;
export function unitsNounWhy(html: string, noun: SampleUnitNoun | null | undefined): string | null {
  if (!noun) return null;
  const lang = /<html\b[^>]*\blang="([a-z]{2})/i.exec(html)?.[1]?.toLowerCase() ?? "hu";
  const roomWords = new Set([T({ lang }, "Szobák"), T({ lang }, "Szobáink")]);
  const want = unitsNounLabel({ sampleUnitNoun: noun, lang });
  for (const m of html.matchAll(UNITS_LINK)) {
    const label = unescHtml(m[1] ?? "");
    if (roomWords.has(label) && label !== want) return `${UNIT_RULE_PREFIX} az egység-szakasz címe „${label}”, pedig a szállás egységei: ${want ?? noun}`;
  }
  return null;
}

/** Cheap pre-check before the lead is read: does any units-section link read a room word at all? */
function unitsLinkSaysRooms(html: string): boolean {
  const lang = /<html\b[^>]*\blang="([a-z]{2})/i.exec(html)?.[1]?.toLowerCase() ?? "hu";
  const roomWords = new Set([T({ lang }, "Szobák"), T({ lang }, "Szobáink")]);
  for (const m of html.matchAll(UNITS_LINK)) if (roomWords.has(unescHtml(m[1] ?? ""))) return true;
  return false;
}

/** The generator's units-noun decision for a lead, from its stored source (no network, no AI). */
async function leadUnitNoun(leadId: string): Promise<SampleUnitNoun | null> {
  const { lead } = await loadLead(leadId);
  const sources = collectWriterSources(lead as unknown as WriterSourceLead, []);
  // the generator's own texts: the descriptions + the own site's unit text and the listings' whole prose (12-07)
  return sampleUnitNounOf([...sources.descriptions, ...unitTextsOf(lead as unknown as WriterSourceLead)], lead.name);
}

/** The generator's unit-kind decision for a lead, from its stored source (no network, no AI). */
async function leadUnitKind(leadId: string): Promise<string | null> {
  const { lead } = await loadLead(leadId);
  const sources = collectWriterSources(lead as unknown as WriterSourceLead, []);
  // the generator's own texts: the descriptions + the own site's unit text and the listings' whole prose (12-07)
  return sampleUnitKindOf([...sources.descriptions, ...unitTextsOf(lead as unknown as WriterSourceLead)], lead.name);
}

const unescHtml = (v: string): string =>
  v.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/**
 * UNIT NAMES A GUEST CANNOT READ (coordinator 12-05: Diana 969c5195 / Rasin 07384af9 „A2+1 (ID: 13172)”, Pavlović 0b04006b Polish
 * names on a Croatian page). Every room card's name (data-cit-room-name) against the page's own language (<html lang>): a
 * portal id or code, or a name in another language (roomNames.roomNameFault). Pure; the reason or null. The render step
 * (render.ts → roomNames.localRoomName) answers each, so a re-render fixes the page.
 */
export function roomNamesWhy(html: string): string | null {
  const lang = /<html\b[^>]*\blang="([a-z]{2})/i.exec(html)?.[1]?.toLowerCase() ?? "hu";
  for (const m of html.matchAll(/\bdata-cit-room-name="([^"]*)"/g)) {
    const name = unescHtml(m[1] ?? "");
    const fault = name ? roomNameFault(name, lang) : null;
    if (fault) return `szobanév: ${fault} — „${name.slice(0, 60)}” (a lap nyelve: ${lang})`;
  }
  return null;
}

/**
 * NO E-MAIL ON THE PAGE (coordinator 12-05, Tenger-szem b368386d): the letter goes to an address, and the page it links to shows
 * no mailto at all — the guest's contact block must offer the address the owner is reached at. Pure: `recipient` is the address
 * the letter goes to (pageRecipientOf); the reason or null.
 */
export function contactMailtoWhy(html: string, recipient: string | null | undefined): string | null {
  if (!recipient) return null;
  const want = cleanEmailAddress(recipient);
  const mails = [...html.matchAll(/\bhref="mailto:([^"]*)"/gi)].map((m) => unescHtml(m[1] ?? "").split("?")[0]!.trim()).filter(Boolean);
  if (!mails.length) return `a kontakt-blokkban nincs e-mail (mailto), pedig a levél ide megy: ${want}`;
  // EVERY MAILTO IS THE LETTER'S CLEAN ADDRESS (coordinator 2026-12-05: Czanek „…freemail.hu%20n”, Peregi „…@gmail.com.” on the
  // page after the lead's address was cleaned): a link remnant on the page, or another address than the one the letter goes
  // to, sends the plan to its re-render — which writes the letter's address into the contact block (chainSupply.retryFailedPlan).
  for (const m of mails) {
    let raw = m;
    try {
      raw = decodeURIComponent(m);
    } catch {
      /* keep it as written */
    }
    const clean = cleanEmailAddress(raw);
    if (clean !== raw.trim() || !validEmailSyntax(clean)) return `a lap e-mail-címe hibás („${raw.slice(0, 80)}”) — a levél ide megy: ${want}`;
    if (clean.toLowerCase() !== want.toLowerCase()) return `a lap e-mail-címe (${clean}) nem az, amire a levél megy: ${want}`;
  }
  return null;
}

/** The address the lead's letter goes to: the prospect's chosen address, else the lead's only address (autoDispatch.dispatchRecipient). */
export async function pageRecipientOf(leadId: string): Promise<string | null> {
  const chosen = await db
    .selectFrom("prospect")
    .select("contact_email")
    .where("lead_id", "=", leadId)
    .where("contact_email", "is not", null)
    .orderBy("created_at", "desc")
    .executeTakeFirst();
  if (chosen?.contact_email) return chosen.contact_email;
  const lead = await db.selectFrom("lead").select("raw").where("id", "=", leadId).executeTakeFirst();
  return outreachPrefill((lead?.raw ?? null) as Parameters<typeof outreachPrefill>[0]) || null;
}

/** The page-text findings of a rendered page (no browser): unit names, the contact block's e-mail. */
async function pageTextFindings(leadId: string | null, html: string): Promise<RenderFinding[]> {
  const out: RenderFinding[] = [];
  const rooms = roomNamesWhy(html);
  if (rooms) out.push({ code: "text", detail: rooms, fix: "page-text" });
  // a sample unit offered for booking (ADR-0553) — here too, so a pass stored before gate v25 (and the owner's Mehet on
  // such a page, coordinator 12-05: a queued plan with a bookable bathroom) meets it; the chain re-renders the page
  const sample = sampleUnitBookingWhy(html);
  if (sample) out.push({ code: "text", detail: sample, fix: "page-text" });
  // a feature card with a booking button, and the whole-only band on a lodging of several units (QA 12-06, PAGE_TEXT_RULE 4)
  const feature = featureBookingWhy(html);
  if (feature) out.push({ code: "text", detail: feature, fix: "page-text" });
  if (leadId && WHOLE_ONLY_BAND.test(html)) {
    const several = wholeOnlySeveralWhy(html, await leadUnitKind(leadId).catch(() => null));
    if (several) out.push({ code: "text", detail: several, fix: "page-text" });
  }
  // the units section named „Szobák” on a camping / apartment house / hostel (Terv-kép 12-07, PAGE_TEXT_RULE 5)
  // the room words are read in the page's language: its pack in the cache first (T falls back to Hungarian without it)
  const pageLang = /<html\b[^>]*\blang="([a-z]{2})/i.exec(html)?.[1]?.toLowerCase();
  if (leadId && pageLang) await loadPack(pageLang).catch(() => null);
  if (leadId && unitsLinkSaysRooms(html)) {
    const noun = unitsNounWhy(html, await leadUnitNoun(leadId).catch(() => null));
    if (noun) out.push({ code: "text", detail: noun, fix: "page-text" });
  }
  if (leadId) {
    const mail = contactMailtoWhy(html, await pageRecipientOf(leadId));
    if (mail) out.push({ code: "text", detail: mail, fix: "page-text" });
  }
  return out;
}

/**
 * A SAMPLE UNIT OFFERED FOR BOOKING (owner 12-03, „fürdőszoba foglalható????? NEM MÁR!!!! … ILYENKOR NEM KÜLÖN FOGLALHATÓ
 * CSAK EGYBEN KIADHATÓ”; coordinator: 108 rows off the page). A room card the mock invented (data-cit-room-sample) whose
 * existence no source states (no data-cit-room-stated) must be a presentation card (data-cit-room-show) or the whole
 * place — never a unit of its own with a „Foglalás”; and the demo booking widget offers no presentation card as a unit.
 * Pure (reads the page's HTML): the reason, or null.
 */
export function sampleUnitBookingWhy(html: string): string | null {
  const unbookable = new Set<string>();
  for (const m of html.matchAll(/<(?:a|div)\b[^>]*\bdata-cit-room-name="([^"]*)"[^>]*>/g)) {
    const tag = m[0];
    const name = m[1] ?? "";
    if (/\bdata-cit-room-show="1"/.test(tag)) {
      unbookable.add(name);
      continue;
    }
    if (!/\bdata-cit-room-sample="1"/.test(tag) || /\bdata-cit-room-whole="1"/.test(tag) || /\bdata-cit-room-stated="1"/.test(tag)) continue;
    return `minta-egység külön foglalható: „${name.slice(0, 40)}” (nincs forrás külön kiadó egységről — csak egyben kiadó)`;
  }
  for (const m of html.matchAll(/\bdata-cit-demo="1" data-cit-units="([^"]*)"/g)) {
    let units: unknown;
    try {
      units = JSON.parse((m[1] ?? "").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
    } catch {
      continue;
    }
    for (const u of Array.isArray(units) ? units : []) {
      const name = typeof (u as { name?: unknown })?.name === "string" ? (u as { name: string }).name : "";
      if (name && unbookable.has(name)) return `a foglalási űrlap bemutató helyiséget kínál egységként: „${name.slice(0, 40)}”`;
    }
  }
  return null;
}

/** The fewest pictures a unit's details window may show (templateKit.UNIT_MIN_PHOTOS — kept here as a plain number so
 *  the gate reads the page, not the generator's constant: the generator may change, the bar may not silently). */
export const UNIT_WINDOW_MIN_PHOTOS = 4;

/**
 * TELI-DEMÓ (owner 12-03, Jáde Panzió: „ez még így nem techdemo… nincs feltöltve a szoba galéria”): a unit's details
 * window (`<details class="cit-rmore">`, its card picture + the gallery inside) with fewer than UNIT_WINDOW_MIN_PHOTOS
 * pictures, or the tenant admin's empty state („még nincs leírás és felszereltség megadva”) anywhere on the page, fails.
 */
export function unitWindowWhy(html: string): string | null {
  if (/class="cit-rmore__empty"/.test(html)) return "egység-ablak üres állapottal („még nincs leírás és felszereltség megadva”)";
  for (const m of html.matchAll(/<details class="cit-rmore"[^>]*>([\s\S]*?)<\/details>/g)) {
    const pics = 1 + (m[1]!.match(/<img\b/g) ?? []).length; // + the card's own picture (roomDetails: photos.slice(1))
    if (pics < UNIT_WINDOW_MIN_PHOTOS) return `egység-ablak ${pics} képpel (legalább ${UNIT_WINDOW_MIN_PHOTOS} kell)`;
  }
  return null;
}

export interface RenderFinding {
  readonly code: RenderFindingCode;
  /** Hungarian, operator-facing: what is wrong and where. */
  readonly detail: string;
  /** The picture the finding is about (photo findings): the retry step (gateRetry.ts) leaves it out of the next allotment. */
  readonly url?: string;
  /** A render switch that answers the finding without another picture or template (chainSupply.retryFailedPlan). */
  readonly fix?: "hero-accent-dark" | "hero-accent-light" | "hero-veil" | "page-text";
}

export interface RenderGateResult {
  readonly version: number;
  readonly mtime: number;
  readonly at: string;
  readonly verdict: "pass" | "fail";
  readonly findings: readonly RenderFinding[];
  /** Visible photo slots measured (for the report). */
  readonly slots: number;
  /** 0155: the country rule the verdict was judged by (dispatch_stock_ok); absent = true (older verdicts). */
  readonly stockOk?: boolean;
  /** The town-picture rule the verdict was judged by (TOWN_RULE_STAMP); an older pass of a refused picture is stale. */
  readonly townHeroRule?: number;
}

interface Slot {
  readonly u: string;
  /** The <img> carries the „MINTA” mark (render.ts withSampleMarks). */
  readonly sample?: boolean;
  /** The page's own cover element (data-cit-hero-img) — how a base hero is found where the cover sits below a top bar. */
  readonly cover?: boolean;
  readonly y: number;
  readonly x: number;
  readonly w: number;
  readonly h: number;
  readonly mod: string;
}

interface PageMeasure {
  readonly slots: Slot[];
  readonly broken: string[];
  readonly scrollWidth: number;
  readonly innerWidth: number;
  readonly wideText: string[];
  readonly brokenWords: string[];
  /**
   * Shown pictures the page's broken-image fallback filled with its placeholder (render.ts IMG_FALLBACK_JS sets
   * data-cit-filled and swaps the src for a data: SVG): the original never loaded, and the src no longer says which (12-03).
   */
  readonly filled?: { y: number; h: number }[];
  /** Texts on a fixed / sticky bar or in a heading / button under 4.5:1 against their painted ground (ADR-0500 ⑦). */
  readonly lowContrast?: { text: string; ratio: number; where: string }[];
  /** The desktop first screen = the letter's picture (filled by auditMockFile, not by MEASURE_JS). */
  readonly desktopBrokenWords?: string[];
  /** The tallest ink-free vertical run (CSS px) and where it starts. */
  readonly maxGap?: number;
  readonly gapAt?: number;
  /** Visible headings / captions in page order. */
  readonly texts?: { text: string; mod: string; y: number; tag?: string }[];
  /** The page title (the lodging's and the town's name): proper names for the text-repeat rule. */
  readonly title?: string;
}

const fileOf = (u: string): string => decodeURIComponent(photoUrlKey(u).split("/").pop() ?? u);

/** Two slots drawn on top of each other (a backdrop and its photo) are one place, not a repeat. */
function overlaps(a: Slot, b: Slot): boolean {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return ix * iy > 0.5 * Math.min(a.w * a.h, b.w * b.h);
}

const MEASURE_JS = `(() => {
  const MIN = ${MIN_SLOT_PX};
  const shown = (el) => {
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) < 0.05) return false;
    }
    return true;
  };
  const modOf = (el) => {
    const m = el.closest("[data-cit-module]");
    if (m) return m.getAttribute("data-cit-module") || m.tagName.toLowerCase();
    const s = el.closest("section[id],header[id],footer[id]");
    return s ? s.tagName.toLowerCase() + "#" + s.id : "page";
  };
  const slots = [];
  const broken = [];
  const push = (el, u) => {
    const r = el.getBoundingClientRect();
    if (r.width < MIN || r.height < MIN || !shown(el)) return;
    slots.push({ u, y: Math.round(r.top + scrollY), x: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height), mod: modOf(el), sample: el.hasAttribute("data-cit-sample"), cover: el.hasAttribute("data-cit-hero-img") });
  };
  const filled = [];
  for (const img of Array.from(document.images)) {
    const u = img.currentSrc || img.src;
    if (img.hasAttribute("data-cit-filled")) {
      const r = img.getBoundingClientRect();
      if (r.width >= MIN && r.height >= MIN && shown(img)) filled.push({ y: Math.round(r.top + scrollY), h: Math.round(r.height) });
      continue;
    }
    if (!u || u.startsWith("data:")) continue;
    const r = img.getBoundingClientRect();
    // complete && no pixels = a failed load; a lazy image off-screen (a swipe strip's later cards)
    // is simply not loaded yet — not broken (wordmark-grow, 11-24: 20 false alarms).
    if (r.width >= MIN && r.height >= MIN && shown(img) && img.complete && img.naturalWidth === 0) broken.push(u);
    push(img, u);
  }
  for (const el of Array.from(document.querySelectorAll("body *"))) {
    const bg = getComputedStyle(el).backgroundImage;
    if (!bg || bg === "none") continue;
    const re = /url\\(["']?([^"')]+)["']?\\)/g;
    let m;
    while ((m = re.exec(bg))) if (!m[1].startsWith("data:")) push(el, new URL(m[1], location.href).href);
  }
  // A long word wider than its own box (a hero headline's "KERÉKPÁRTÁROLÓVAL" on a phone) is cut by
  // the section edge even when the page itself does not scroll sideways — measure the text boxes.
  const iw = window.innerWidth;
  const wideText = [];
  for (const el of Array.from(document.querySelectorAll("h1,h2,h3,h4,p,li,a,span,blockquote,figcaption,button,label,dt,dd"))) {
    if (!shown(el) || !(el.textContent || "").trim()) continue;
    const cs = getComputedStyle(el);
    if (cs.overflowX !== "visible" || cs.whiteSpace === "nowrap" || cs.display === "inline") continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.bottom < 0) continue;
    // Past the SCREEN edge, not merely past its own box (a centred masthead name 6 px wider than
    // its box still sits inside the phone — Mecsekgyöngye, 11-24).
    // Inside a horizontal scroller (a swipe row of cards: the guest-quote carousel) the next card sits
    // past the screen edge by design and is reached by swiping — there only text cut by its OWN box counts.
    let scroller = null;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const ox = getComputedStyle(p).overflowX;
      if ((ox === "auto" || ox === "scroll") && p.scrollWidth > p.clientWidth + 1) { scroller = p; break; }
    }
    if (scroller) { if (el.scrollWidth > r.width + 1) wideText.push((el.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 40)); }
    else if (r.left + Math.max(el.scrollWidth, r.width) > iw + 1) wideText.push((el.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 40));
    if (wideText.length >= 5) break;
  }
  // A word broken across two lines in a heading ("BALATONBOGLÁRO / N", 11-24): the word's own
  // range has boxes on more than one line. A hyphenation break is the same failure here (the
  // phone shows it as a cut word too).
  const brokenWords = [];
  for (const el of Array.from(document.querySelectorAll("h1,h2,h3,.t-quote"))) {
    if (!shown(el)) continue;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent || "";
      const re = /[^\\s]+/g;
      let m;
      while ((m = re.exec(text))) {
        if (m[0].length < 4) continue;
        const range = document.createRange();
        range.setStart(n, m.index);
        range.setEnd(n, m.index + m[0].length);
        const tops = new Set(Array.from(range.getClientRects()).filter((r) => r.width > 1).map((r) => Math.round(r.top)));
        if (tops.size > 1) brokenWords.push(m[0]);
      }
    }
    if (brokenWords.length >= 5) break;
  }
  // THE LARGEST HOLE: the biggest vertical run of the page with no ink at all (no text, no picture, no
  // background image) — an empty band or a near-empty section (owner 2026-11-26, §B 6c: no dead bands).
  const ink = [];
  for (const el of Array.from(document.querySelectorAll("h1,h2,h3,h4,h5,h6,p,li,a,span,img,svg,figure,button,td,th,dt,dd,blockquote,figcaption,label,input,select,textarea,em,strong,small,time"))) {
    if (!shown(el)) continue;
    if (el.tagName !== "IMG" && el.tagName !== "SVG" && !(el.textContent || "").trim() && !["INPUT","SELECT","TEXTAREA"].includes(el.tagName)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    ink.push({ top: r.top + scrollY, bottom: r.bottom + scrollY });
  }
  for (const sl of slots) ink.push({ top: sl.y, bottom: sl.y + sl.h });
  ink.sort((a, b) => a.top - b.top);
  let reach = 0;
  let maxGap = 0;
  let gapAt = 0;
  for (const k of ink) {
    if (k.top - reach > maxGap) { maxGap = Math.round(k.top - reach); gapAt = Math.round(reach); }
    if (k.bottom > reach) reach = k.bottom;
  }
  // Visible headings and captions, in page order — the text-repeat rule reads them (text/textOverlap.ts).
  const texts = [];
  for (const el of Array.from(document.querySelectorAll("h1,h2,h3,.t-quote,figcaption,blockquote"))) {
    if (!shown(el)) continue;
    // ⚠️ double backslash (11-27): a single one in this template literal reached the page as /s+/g and took every „s” out of the
    // measured headings („Mono zlón” for „Monoszlón”) — the text-repeat rule compared mangled strings.
    const t = (el.textContent || "").trim().replace(/\\s+/g, " ");
    if (t.length < 8) continue;
    const r = el.getBoundingClientRect();
    // a guest-quote card ([data-cit-quote], the „Vendégek véleménye” quote row) is its own card: mod „quotes”
    texts.push({ text: t.slice(0, 160), mod: el.closest("[data-cit-quote]") ? "quotes" : modOf(el), y: Math.round(r.top + scrollY), tag: el.classList.contains("t-quote") ? "caption" : el.tagName.toLowerCase() });
    if (texts.length >= 40) break;
  }
  // CONTRAST (ADR-0500 ⑦): the text of every fixed / sticky bar on screen, and the h1 / h2 / buttons, against the
  // background actually painted behind it (the first ancestor with an opaque colour). A text over a picture (an
  // ancestor with a background image before any colour) is not measured: its legibility is the picture's.
  const lowContrast = [];
  {
    const rgb = (c) => {
      const m = /rgba?\\(([\\d.]+),\\s*([\\d.]+),\\s*([\\d.]+)(?:,\\s*([\\d.]+))?/.exec(c || "");
      if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] == null ? 1 : Number(m[4])];
      // color-mix() resolves to „color(srgb r g b / a)” with 0..1 channels
      const k = /color\\(srgb\\s+([\\d.e-]+)\\s+([\\d.e-]+)\\s+([\\d.e-]+)(?:\\s*\\/\\s*([\\d.e-]+))?/.exec(c || "");
      return k ? [Number(k[1]) * 255, Number(k[2]) * 255, Number(k[3]) * 255, k[4] == null ? 1 : Number(k[4])] : null;
    };
    const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    // What is painted UNDER the text's centre, top to bottom (siblings and positioned layers too, not only the
    // ancestors): a picture (img / video / svg image / a background image) first → not measured; else the first
    // opaque colour is the ground. A GRADIENT is a picture too (12-06, QA-3): its colour is not one value, and skipping
    // it measured a white title on the dark hero gradient of a photo-less page against the page's white (Furó, Fülöp
    // „1.13:1”; 777 stored fails). The hero title's lines over any picture or gradient are measured by their pixels
    // (heroLinesContrast). A fixed / sticky bar keeps its colour measurement (its gradient is a tint of its colour).
    const groundOf = (el, onBar) => {
      const r = el.getBoundingClientRect();
      const x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2));
      const y = Math.min(innerHeight - 1, Math.max(0, r.top + Math.min(r.height / 2, 20)));
      const stack = document.elementsFromPoint(x, y);
      const i = stack.indexOf(el);
      // the translucent layers above the ground, composited top-down (a 80 % charcoal header over a photo = charcoal)
      const layers = [];
      let cover = 0;
      const composite = (base) => { let c = base; for (let k = layers.length - 1; k >= 0; k--) { const L = layers[k]; c = [0, 1, 2].map((q) => L[q] * L[3] + c[q] * (1 - L[3])); } return c; };
      for (const e of i >= 0 ? stack.slice(i) : stack) {
        const cs = getComputedStyle(e);
        const pic = /^(IMG|VIDEO|PICTURE|CANVAS|IFRAME)$/.test(e.tagName) || e.tagName.toLowerCase() === "image" || (cs.backgroundImage && cs.backgroundImage !== "none" && (!onBar || !/^linear-gradient|^radial-gradient/.test(cs.backgroundImage)))
          || ["::before", "::after"].some((pe) => { const ps = getComputedStyle(e, pe); return ps.content && ps.content !== "none" && ps.backgroundImage && /url\\(/.test(ps.backgroundImage); });
        if (pic) {
          // over a picture: measured only when the layers above it already hide it (≥ 75 %), as their colour
          if (cover < 0.75 || !layers.length) return null;
          const sum = layers.reduce((s, L) => s + L[3], 0);
          return [0, 1, 2].map((q) => layers.reduce((s, L) => s + L[q] * L[3], 0) / sum);
        }
        const c = rgb(cs.backgroundColor);
        if (!c || c[3] <= 0.02) continue;
        if (c[3] >= 0.98) return composite(c);
        layers.push(c);
        cover = 1 - (1 - cover) * (1 - c[3]);
      }
      return composite([255, 255, 255]);
    };
    const fixedBar = (el) => { for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const p = getComputedStyle(e).position; if (p === "fixed" || p === "sticky") return e; } return null; };
    const seen = new Set();
    for (const el of document.querySelectorAll("body *")) {
      if (lowContrast.length >= 5) break;
      if (!shown(el)) continue;
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
      if (!own) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || r.bottom <= 0 || r.top >= innerHeight) continue;
      const bar = fixedBar(el);
      const key = el.matches("h1,h2,.cit-btn,a.cit-btn,button") || el.closest("h1,h2,.cit-btn,button");
      if (!bar && !key) continue;
      const fg = rgb(getComputedStyle(el).color);
      const bgc = groundOf(el, !!bar);
      if (!fg || !bgc) continue;
      // a semi-transparent text colour is painted over its ground
      const a = fg[3];
      const paint = [0, 1, 2].map((i) => fg[i] * a + bgc[i] * (1 - a));
      // an element (or ancestor) mid-fade is not measured: a bar sliding in / out runs a 0.3 s opacity transition, and
      // its half-way frame is no state of the page (measured 11-27: „Foglalás” 4.14:1 on a fading menu bar)
      let op = 1;
      for (let e = el; e && e.nodeType === 1; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
      if (op < 0.98) continue;
      const cr = ratio(paint, bgc);
      const text = el.textContent.trim().replace(/\\s+/g, " ").slice(0, 40);
      if (cr < ${TEXT_MIN_CONTRAST} && !seen.has(text)) { seen.add(text); lowContrast.push({ text, ratio: Math.round(cr * 100) / 100, where: bar ? "sáv" : el.tagName.toLowerCase() }); }
    }
  }
  return { slots, broken, filled, scrollWidth: document.documentElement.scrollWidth, innerWidth: iw, wideText, brokenWords, maxGap, gapAt, texts, title: document.title || "", lowContrast };
})()`;

/**
 * The bytes a town picture was PICKED on (media/townPick.ts judges the 330 px Wikimedia thumbnail): the
 * gate re-judges the very same input, so a borderline score cannot flip between the pick and the page
 * (Garáb, 2026-11-25: „sports ground” on the 1920 px file, a village view on the 330 px one). Falls back
 * to the page's own bytes when the thumbnail cannot be fetched.
 */
async function townJudgeBytes(url: string, pageBytes: Buffer): Promise<Buffer> {
  const small = url.replace(/\/(?:960|1280|1920)px-/, "/330px-");
  if (small === url) return pageBytes;
  const r = await fetch(small, { headers: { "user-agent": PORTAL_USER_AGENT }, signal: AbortSignal.timeout(15000) }).catch(() => null);
  return r?.ok ? Buffer.from(await r.arrayBuffer()) : pageBytes;
}

/**
 * Render one mock HTML file like a phone and judge it. Pure of the DB except for reading the
 * cached vision verdicts (no paid call). Throws only on a launch failure.
 */
/**
 * The cover picture: the top slot (header#top or the page's first 10 px) — or, only for a library picture (the base hero,
 * ADR-0519), the element marked as the cover (data-cit-hero-img): wordmark-grow's cover sits below its top bar (y ≈ 47,
 * module „page”), and the blind run 11-29 failed every wordmark base-hero page as a sample „in the opening”.
 */
function coverUrlOf(slots: readonly { readonly u: string; readonly y: number; readonly mod: string; readonly cover?: boolean }[]): string | undefined {
  return slots.find((s) => s.mod === "header#top" || s.y < 10)?.u ?? slots.find((s) => s.cover && stockUrl(s.u))?.u;
}

/** One library file whatever its address form (the page's raw "/assets/stock/…", the browser's resolved file:// or https URL). */
function sameStockFile(a: string, b: string): boolean {
  const key = (u: string): string => (u.includes(STOCK_PREFIX) ? u.slice(u.indexOf(STOCK_PREFIX)).replace(/[?#].*$/, "") : u);
  return key(a) === key(b);
}

/**
 * WHERE AN AUDIT'S TIME GOES (12-02, the re-judging step: 13–15 verdicts a firing with 8 in parallel, ~1 core used, the
 * OCR pool idle, the model ~0.1 s a photo on prod): the seconds spent since the previous mark, summed per phase — the page
 * load (images fetched host by host), the first screen, the scroll walk, the desktop load, the hero and the slot / gallery
 * verdicts. The step logs it per firing and resets it. Each mark names the phase it ENDS; „slot” / „photo” are the per-picture verdicts (each iteration ends the previous one).
 */
const PHASES = new Map<string, number>();
export function auditPhaseStats(reset = false): Record<string, number> {
  const out = Object.fromEntries([...PHASES].map(([k, v]) => [k, Math.round(v / 1000)]));
  if (reset) PHASES.clear();
  return out;
}

/**
 * THE PAGE STANDS STILL BEFORE A MEASUREMENT (coordinator Terv-kép 12-07: the deploy gate failed Linetta Vendégház twice on a
 * booked calendar day at 4.42:1 where the skin gives 5.95 — on a loaded machine the gate read the widget mid-transition or
 * before the runtime had built it). Waits until every runtime widget on the page is hydrated (data-cit-ready) and no finite
 * animation or transition runs; an endless one (a spinner, the moving hero) does not hold it. Never longer than `ms`.
 */
export const SETTLED_JS = `(function(){
  var reg=["booking","pricing","gallery","rooms","map","reviews"];
  var slots=document.querySelectorAll("[data-cit-module]");
  for(var i=0;i<slots.length;i++){var t=slots[i].getAttribute("data-cit-module");if(reg.indexOf(t)>=0&&window.CitModules&&!slots[i].hasAttribute("data-cit-ready"))return false;}
  var an=document.getAnimations?document.getAnimations():[];
  for(var j=0;j<an.length;j++){var a=an[j];var it=a.effect&&a.effect.getTiming?a.effect.getTiming().iterations:1;if(a.playState==="running"&&it!==Infinity)return false;}
  return true;})()`;

async function settled(page: Page, ms = 4000): Promise<void> {
  await page.waitForFunction(SETTLED_JS, undefined, { timeout: ms, polling: 100 }).catch(() => undefined);
}

export async function auditMockFile(
  mockAbs: string,
  town: TownUrls = { gallery: [] },
  /** 0155: the lead's country row's dispatch_stock_ok — false = a marked sample in a gallery / room slot fails too. */
  opts: {
    readonly stockOk?: boolean;
    /** The lodging's and the town's names: never a repeat by themselves. */
    readonly proper?: readonly string[];
    /**
     * A browser shared by a pool of audits (regateStaleQueue, 11-27): the caller owns its launch, its close and the
     * concurrency (one context per audit, so cookies / routes never leak between two mocks). Absent = own browser
     * behind the process-wide render slot, as before.
     */
    readonly browser?: Browser;
    /** The plan's template carries the moving hero (depthArm.DEPTH_TEMPLATES, depth switch on): a still hero fails. */
    readonly depthTemplate?: boolean;
    /**
     * The page's clock (12-03, coordinator — the fixture check failed once and passed once on one commit): the sample booking
     * calendar draws its taken nights relative to today, so the measured page changed with the date. A check renders at a fixed
     * time; the send gate renders today's page (absent).
     */
    readonly fixedNow?: Date;
  } = {},
): Promise<Omit<RenderGateResult, "mtime" | "at" | "version">> {
  // the measurement (12-02): the time since the previous mark, summed per phase over the firing (auditPhaseStats)
  let phaseAt = performance.now();
  const phase = (k: string): void => {
    const now = performance.now();
    PHASES.set(k, (PHASES.get(k) ?? 0) + (now - phaseAt));
    phaseAt = now;
  };
  const isTown = (u: string): boolean => (town.hero != null && sizelessPhotoKey(u) === sizelessPhotoKey(town.hero)) || town.gallery.some((g) => sizelessPhotoKey(g) === sizelessPhotoKey(u));
  const photos = createPhotoCache();
  const bodies = new Map<string, Buffer>();
  const failedNet = new Set<string>();
  const shared = opts.browser;
  const release = shared ? () => undefined : await acquireRenderSlot();
  const browser = shared ?? (await chromium.launch({ executablePath: config.chromiumPath }).catch((e) => {
    release();
    throw e;
  }));
  // On a shared browser every page gets its own context (the page options ARE the context's): two mocks share nothing.
  const contexts: BrowserContext[] = [];
  const newPage = async (o: Parameters<Browser["newPage"]>[0]) => {
    const p = shared ? await (async () => {
      const c = await shared.newContext(o);
      contexts.push(c);
      return c.newPage();
    })() : await browser.newPage(o);
    if (opts.fixedNow) await p.clock.setFixedTime(opts.fixedNow);
    return p;
  };
  let measure: PageMeasure;
  let opening: PageMeasure = { slots: [], broken: [], scrollWidth: 0, innerWidth: 0, wideText: [], brokenWords: [] };
  let heroLightShare = 0;
  let heroScreen: { midMean: number; midLap: number } | null = null;
  let heroLines: HeroLineContrast[] = [];
  let mapBlank = false;
  try {
    // The PAGE renders with the browser's own UA: Google Fonts answers a bot UA with another font
    // file, the headline then fits where a phone's Fraunces does not (measured 11-24, Crystal
    // Apartment: h1 420 px in a 334 px box on a phone, no overflow under the bot UA). The portal
    // images are fetched below with our honest bot UA (politeness doctrine, heroShot.ts).
    const page = await newPage({ viewport: VIEWPORT, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    // Final state of every section: no intro, no motion (same switches as the letter's hero shot).
    await page.addInitScript(
      "(function(){function set(){document.documentElement.setAttribute('data-cit-no-intro','');document.documentElement.setAttribute('data-cit-no-motion','');}if(document.documentElement){set();return;}new MutationObserver(function(_m,o){if(document.documentElement){set();o.disconnect();}}).observe(document,{childList:true});})();",
    );
    page.on("requestfailed", (r) => {
      if (r.resourceType() === "image") failedNet.add(r.url());
    });
    // OWN NETWORK-QUIET COUNTER (2026-11-25). Playwright's waitForLoadState("networkidle") after the
    // scroll walk NEVER resolved here (measured 2/2 mocks: the full 60 s timeout every time, no request
    // pending) — 60 s of idling per audited mock, 18 min per fixture gate, +60 s per lead in the send
    // gate. The condition the measurement needs is exactly this: every request the page started has
    // finished or failed, and nothing new started for QUIET_MS. Same 60 s upper bound as before.
    const inflight = new Set<object>();
    // Elapsed time on the MONOTONIC clock: a wall clock can be frozen or set (the send path runs under a
    // frozen Date in the test worlds, where this loop never ended — 2026-11-26), never an interval.
    let lastNet = performance.now();
    page.on("request", (r) => {
      inflight.add(r);
      lastNet = performance.now();
    });
    const settle = (r: object) => {
      inflight.delete(r);
      lastNet = performance.now();
    };
    page.on("requestfinished", settle);
    page.on("requestfailed", settle);
    const networkQuiet = async (timeoutMs: number): Promise<void> => {
      const end = performance.now() + timeoutMs;
      while (performance.now() < end) {
        if (inflight.size === 0 && performance.now() - lastNet >= QUIET_MS) return;
        await new Promise((r) => setTimeout(r, 100));
      }
    };
    const hostChain = new Map<string, Promise<void>>();
    // ⑯b SPEED (quantity, 11-27: the eager map frame added ~2.3 s a plan to every networkidle wait — 12.5 → 14.8 s measured):
    // the measuring browser never loads the third-party map; whether the box HAS a map is read from its frame below.
    await page.route(/^https:\/\/(?:maps\.google\.com|www\.google\.com\/maps)\//, (route) => route.abort());
    await page.route("**/*", async (route) => {
      if (route.request().resourceType() !== "image") return route.continue();
      const url = route.request().url();
      if (url.startsWith("file:///assets/")) {
        const pub = path.resolve(process.cwd(), "public") + path.sep;
        const abs = path.resolve(pub, decodeURIComponent(url.slice("file:///".length)));
        if (abs.startsWith(pub)) {
          try {
            const body = await readFile(abs);
            const ext = path.extname(abs).toLowerCase();
            const contentType = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : ext === ".svg" ? "image/svg+xml" : "image/jpeg";
            bodies.set(url, body);
            return route.fulfill({ status: 200, contentType, body });
          } catch {
            failedNet.add(url);
          }
        }
        return route.continue();
      }
      const cached = await photos.read(url);
      if (cached) {
        bodies.set(url, cached.body);
        return route.fulfill({ status: 200, contentType: cached.contentType, body: cached.body });
      }
      let host = "";
      try {
        host = new URL(url).host;
      } catch {
        return route.continue();
      }
      const prev = hostChain.get(host) ?? Promise.resolve();
      hostChain.set(host, prev.then(() => new Promise<void>((r) => setTimeout(r, IMG_GAP_MS))));
      await prev;
      try {
        const resp = await route.fetch({ headers: { ...route.request().headers(), "user-agent": PORTAL_USER_AGENT } });
        const body = await resp.body();
        const ct = resp.headers()["content-type"] ?? "";
        if (resp.status() === 200) {
          bodies.set(url, body);
          await photos.write(url, body, ct);
        } else failedNet.add(url);
        return route.fulfill({ response: resp, body });
      } catch {
        failedNet.add(url);
        return route.continue();
      }
    });
    phase("setup");
    await page.goto(`file://${mockAbs}`, { waitUntil: "networkidle", timeout: 60000 });
    // The first screen exactly as it opens (the hero's fitted headline can reflow after a scroll).
    await page.waitForTimeout(1200);
    await settled(page);
    opening = (await page.evaluate(MEASURE_JS)) as PageMeasure;
    // The hero's CONTENT, not only its presence: the top of the first screen, as pixels.
    phase("load");
    const top = await page.screenshot({ clip: { x: 0, y: 0, width: VIEWPORT.width, height: Math.round(VIEWPORT.height * 0.6) } });
    const g = await sharp(top).greyscale().raw().toBuffer();
    let light = 0;
    for (let i = 0; i < g.length; i++) if (g[i]! > 200) light++;
    heroLightShare = g.length ? light / g.length : 0;
    heroScreen = heroScreenStats(g, VIEWPORT.width, g.length / VIEWPORT.width);
    // ⑮ THE HERO TITLE ON ITS PICTURE (Natura c717f8a7: dark serif name on a dark lawn; quality colleague 11-28: Horizont
    // 1d0dd332, Káma f3b7293d, Napfény 8859b33c — the light accent tint on a light photo; QA-3 12-06: Réti dc0453d1, Orgona
    // d8bc3e8d — the accent on the sky once the title slid up the still desktop photo). Every part of the first-screen h1,
    // its colour against the ground actually behind it, at three scroll positions — here on the phone, below on the desktop.
    heroLines = await heroLinesContrast(page, `${VIEWPORT.width}×${VIEWPORT.height}`);
    // Walk the page so lazy images load, then measure from the top.
    const height = (await page.evaluate("document.documentElement.scrollHeight")) as number;
    for (let y = 0; y < height; y += VIEWPORT.height / 2) {
      await page.evaluate(`window.scrollTo(0, ${y})`);
      await page.waitForTimeout(120);
    }
    phase("firstScreen");
    await networkQuiet(60000);
    // THE BARS THAT APPEAR ONLY BELOW THE HERO (ADR-0500 ⑦): the phone's bottom booking bar turns on once the hero has
    // scrolled away (cit-mobbar--on), so at the top it is hidden and its text was never measured (Jaja, Hullám: the
    // faint bar passed). One look half-way down the page — its contrast findings join the rest.
    await page.evaluate(`window.scrollTo(0, ${Math.max(VIEWPORT.height * 1.5, Math.round(height * 0.5))})`);
    await page.waitForTimeout(700);
    await settled(page);
    const midway = (await page.evaluate(MEASURE_JS)) as PageMeasure;
    // ⑯ THE MAP BOX ACTUALLY SHOWS A MAP: after the walk (the frame had its chance to load) the box's pixels are measured
    // — a near-uniform box is the white pin card or a grey error page, not a map.
    // the map box carries its map frame (a real browser loads it — primitives.mapEmbed is eager); a box without one is empty
    if (await page.$(".cit-map-box")) mapBlank = !(await page.$(".cit-map-box iframe[src]"));
    await page.evaluate("window.scrollTo(0, 0)");
    phase("scroll");
    await page.waitForTimeout(300);
    await settled(page);
    const walkedTop = (await page.evaluate(MEASURE_JS)) as PageMeasure;
    const walked: PageMeasure = { ...walkedTop, lowContrast: [...(walkedTop.lowContrast ?? []), ...(midway.lowContrast ?? [])] };
    measure = {
      ...walked,
      wideText: [...new Set([...opening.wideText, ...walked.wideText])].slice(0, 5),
      brokenWords: [...new Set([...opening.brokenWords, ...walked.brokenWords])].slice(0, 5),
      lowContrast: [...(opening.lowContrast ?? []), ...(walked.lowContrast ?? [])].filter((c, i, all) => all.findIndex((x) => x.text === c.text) === i).slice(0, 5),
    };
    // THE LETTER'S PICTURE is the desktop first screen (heroShot.ts: 1216×760, our bot UA, finished
    // hero). Measured only on the phone, „BALATONBOGLÁRO / N” went into Villa Aquamarine's letter
    // image (quality colleague, 2026-11-25). Same switches and UA as the shot. The pictures come from what the
    // phone page already fetched (no second download): the title is measured on its desktop ground too (⑮, QA-3 12-06 —
    // the Parallax's desktop photo is fixed, the guest scrolls the title over the sky); an image the phone never
    // loaded is not fetched.
    const desk = await newPage({ viewport: DESKTOP_VIEWPORT, deviceScaleFactor: 1, userAgent: PORTAL_USER_AGENT });
    await desk.addInitScript(
      "(function(){function set(){document.documentElement.setAttribute('data-cit-no-intro','');document.documentElement.setAttribute('data-cit-no-motion','');}if(document.documentElement){set();return;}new MutationObserver(function(_m,o){if(document.documentElement){set();o.disconnect();}}).observe(document,{childList:true});})();",
    );
    await desk.route("**/*", (route) => {
      const u = route.request().url();
      if (/^https:\/\/(?:maps\.google\.com|www\.google\.com\/maps)\//.test(u)) return route.abort();
      if (route.request().resourceType() !== "image") return route.continue();
      const body = bodies.get(u);
      return body ? route.fulfill({ status: 200, body }) : route.abort();
    });
    phase("deskSetup");
    await desk.goto(`file://${mockAbs}`, { waitUntil: "networkidle", timeout: 60000 });
    await desk.waitForTimeout(1200);
    await settled(desk);
    measure = { ...measure, desktopBrokenWords: ((await desk.evaluate(MEASURE_JS)) as PageMeasure).brokenWords.slice(0, 5) };
    heroLines = mergeHeroLines(heroLines, await heroLinesContrast(desk, `${DESKTOP_VIEWPORT.width}×${DESKTOP_VIEWPORT.height}`));
  } finally {
    if (shared) for (const c of contexts) await c.close().catch(() => undefined);
    else await browser.close().catch(() => undefined);
    release();
  }

  const findings: RenderFinding[] = [];
  const slots = measure.slots;
  // The same statement twice on the page (owner 2026-11-26, Monos): any two visible headings / captions that
  // repeat each other — proper names stripped, the hero subtitle ↔ intro pair excepted by the templates' design.
  {
    const lines = (measure.texts ?? []).sort((a, b) => a.y - b.y);
    const proper = [...(opts.proper ?? []), measure.title ?? ""].filter(Boolean);
    const seen: { text: string; mod: string }[] = [];
    let reported = 0;
    // A CARD OF A LIST NAMES A THING, it states nothing about the lodging (12-07, 127 rows exhausted on „ismétlődő szöveg”:
    // 11 on a POI card „Családi nap” / „Obiteljski dan” — a nearby event's name — against the H1 or the intro; „Spavaća
    // soba” — a room card — against the gallery's caption). Room, unit and POI cards stay out of the rule on both sides.
    // …and a GUEST-QUOTE card (12-28, Production: 105 Parallax rows held on „Vendégek véleménye” ↔ „VendégTeljes vélemény a
    // Google-on” — the owner's 12-14 quote row signs every card „Vendég” + its source link; a signature, not our statement).
    const card = (mod: string): boolean => /^(?:rooms|poi|units|quotes)$/.test(mod);
    for (const l of lines) {
      if (card(l.mod)) continue;
      const dup = seen.find((k) => repeatsText(k.text, l.text, proper));
      if (dup && reported < 3) {
        findings.push({ code: "repeat", detail: `ismétlődő szöveg: „${dup.text.slice(0, 50)}” ↔ „${l.text.slice(0, 50)}” (${dup.mod}, ${l.mod})` });
        reported++;
      }
      seen.push({ text: l.text, mod: l.mod });
    }
  }
  // TWO SECTIONS, ONE HEADING (ADR-0500 ⑨, Anikó cc48fbb1: „Ami nálunk vár” twice): the sentence rule above lets a
  // short heading through; two visible <h2> with the same normalized text are a repeat, in any module.
  {
    const seenH2 = new Map<string, string>();
    // ADR-0503 ⑪: a band's caption is a sentence, never a section's title („GALERIJA”, „FOTÓK A HÁZRÓL” over a band)
    const h2keys = new Set((measure.texts ?? []).filter((l) => l.tag === "h2").map((l) => headingKey(l.text)));
    for (const c of (measure.texts ?? []).filter((l) => l.tag === "caption")) {
      const words = (c.text.match(/[\p{L}\p{N}]+/gu) ?? []).length;
      if (words < 4 || h2keys.has(headingKey(c.text))) {
        findings.push({ code: "repeat", detail: `a sáv felirata nem mondat, hanem cím: „${c.text.slice(0, 50)}”` });
        break;
      }
    }
    for (const l of measure.texts ?? []) {
      if (l.tag !== "h2") continue;
      const key = headingKey(l.text);
      if (!key) continue;
      const first = seenH2.get(key);
      if (first) {
        findings.push({ code: "repeat", detail: `két szakasz ugyanazzal a címmel: „${l.text.slice(0, 50)}” (${first}, ${l.mod})` });
        break;
      }
      seenH2.set(key, l.mod);
    }
  }
  if ((measure.maxGap ?? 0) > PAGE_MAX_GAP_PX) {
    findings.push({ code: "gap", detail: `üres sáv a lapon: ${measure.maxGap} px tartalom nélkül (${measure.gapAt} px-től; legfeljebb ${PAGE_MAX_GAP_PX})` });
  }
  // THE FIRST SCREEN AS THE PHONE SHOWS IT (ADR-0503 ⑫, Castor 6aa09dd6): the source photo measured fine (luma 107,
  // Laplace 2914) — the page cut a landscape into a portrait cover under a dark veil and it opened dim and soft. Measured
  // on the photo band of the rendered screen (25–70 % of the top clip: the title excluded): dark, or dark AND soft.
  // DARK only: the „dim and soft” branch (< 70 and Laplace < 400) failed the fixture's plain facade under the Kapunyitás's own
  // shade (Aranyforrás: 59 / 82, a fine hero) — a smooth wall is not a soft photo. The room close-up it also caught is the
  // room-hero rule's case (isRoomHero) since this round.
  const heroDim = heroScreen != null && heroScreen.midMean < HERO_SCREEN_DARK;
  if (mapBlank) findings.push({ code: "thin", detail: "a megközelítés-blokkban nem látszik térkép (üres doboz a tűvel)" });
  for (const l of heroLines) {
    if (l.ratio >= HERO_TITLE_MIN_CONTRAST) continue;
    findings.push({ code: "contrast", detail: `a nyitókép ${l.accent ? "címének kiemelt sora" : "címe"} halvány a képen: „${l.text}” ${l.ratio}:1 (${l.where}; legalább ${HERO_TITLE_MIN_CONTRAST}:1)`, fix: heroLineFix(l) });
  }
  if (heroLightShare >= HERO_MAX_LIGHT_SHARE) {
    findings.push({ code: "thin", detail: `a nyitóképernyő szinte üres (${Math.round(heroLightShare * 100)}% világos, kép nélkül)` });
  }

  // A TOWN PAGE, measured as a phone opens it (coordinator 2026-11-25): the first screen, unscrolled, shows a
  // real, loaded picture in the hero (a parallax layer that never paints = a grey band), and the page holds
  // at least TOWN_PAGE_MIN_PICTURES distinct pictures. A failing page is regenerated, never sent.
  if (town.hero || town.gallery.length) {
    const heroShown = opening.slots.some((sl) => sl.y < VIEWPORT.height && sl.h >= VIEWPORT.height * 0.3 && !opening.broken.includes(sl.u));
    if (!heroShown) findings.push({ code: "thin", detail: "mobilon az első képernyőn nincs betöltött nyitókép (szürke sáv)" });
    const distinct = new Set(slots.map((sl) => sizelessPhotoKey(sl.u))).size;
    // AN OWN-PHOTO PAGE WITH A TOWN OPENING IS NO TOWN PAGE (Gépi kapu áteresztés, 2026-12-10). The 12-picture minimum is the
    // few-photo page's („tele kell lennie képpel”: town pictures + MINTA rooms stand in for the photos the lead lacks). The
    // retry ladder's town step and the generator's opening bar also put a town picture over an own-photo page whose own
    // opening failed — it keeps its own photos and gets no town gallery — and the gate then held it to the town page's 12.
    // Measured on prod 12-10: 204 rows exhausted on „kevés kép a lapon”, 100 of them at 11 pictures, nearly all with
    // ≥ the country's minimum of own photos; the same page with its own opening picture has no picture minimum at all.
    // Such a page meets the own-photo page's rule: at least the country's minimum of distinct own photos on the page.
    const ownOnPage = new Set(slots.filter((sl) => !isTown(sl.u) && !stockUrl(sl.u)).map((sl) => sizelessPhotoKey(sl.u))).size;
    const ownMin = countryConfigSync(town.lead?.country)?.dispatch.minOwnPhotos ?? DISPATCH_DEFAULTS.minOwnPhotos;
    if (distinct < TOWN_PAGE_MIN_PICTURES && ownOnPage < ownMin) findings.push({ code: "thin", detail: `kevés kép a lapon: ${distinct} (legalább ${TOWN_PAGE_MIN_PICTURES} kell)` });
  }

  // repeat — group slots by picture (URL key, then dHash), ignore stacked layers of one place.
  const hashOf = new Map<string, string | undefined>();
  for (const s of slots) {
    if (hashOf.has(s.u)) continue;
    const b = bodies.get(s.u);
    hashOf.set(s.u, b ? await dHashFromBuffer(b).catch(() => undefined) : undefined);
  }
  const groups: Slot[][] = [];
  for (const s of slots) {
    const g = groups.find((gr) =>
      gr.some((o) => photoUrlKey(o.u) === photoUrlKey(s.u) || sizelessPhotoKey(o.u) === sizelessPhotoKey(s.u) || isSamePicture(hashOf.get(o.u), hashOf.get(s.u))),
    );
    if (g) g.push(s);
    else groups.push([s]);
  }
  for (const g of groups) {
    const places: Slot[] = [];
    for (const s of g) if (!places.some((p) => overlaps(p, s))) places.push(s);
    if (places.length >= 2) {
      findings.push({
        code: "repeat",
        detail: `ugyanaz a kép ${places.length} helyen: ${fileOf(places[0]!.u)} (${places.map((p) => p.mod).join(", ")})`,
        url: places[0]!.u,
      });
    }
  }

  const urls = [...new Set(slots.map((s) => s.u))];

  const scores = await readCachedScores(urls.filter((u) => /^https?:/i.test(u)));
  for (const u of urls) {
    const v = scores.get(photoUrlKey(u));
    if (v && FORBIDDEN_SUBJECTS.has(v.subject)) {
      findings.push({ code: "subject", detail: `nem szállás-kép (${v.subject}): ${fileOf(u)} — ${v.reason.slice(0, 80)}`, url: u });
    }
  }

  // The local classifier (media/photoKind.ts): a document, plan, ad, toilet, map or logo anywhere,
  // a sight of the area anywhere but the hero. Without the model the page is unchecked → fail.
  if (!photoKindAvailable()) {
    findings.push({ code: "render", detail: "a képfelismerő modell hiányzik ezen a gépen — ellenőrizetlen lap nem mehet ki" });
  } else {
    const heroUrl = coverUrlOf(slots);
    // THE HERO SHOWS THE LODGING AT ITS BEST (11-24: a bathroom mirror, a stove, a Booking award
    // banner opened 9 of 18 letters) — never a bathroom, toilet, kitchen or a non-lodging picture.
    const heroBytes = heroUrl ? bodies.get(heroUrl) : undefined;
    // 12-03 (coordinator — Fehér galamb, Gyál: „Csak szürke hero kép van”): the own photos all fell below the opening bar and
    // the ladder gave nothing (no town picture, no landscape of the lead's unit) — the plan waits for a picture, it never opens
    // on the dimmed room it was refused for
    if (town.belowBar && !town.hero && !(heroUrl && stockUrl(heroUrl)))
      findings.push({ code: "subject", detail: "nincs nyitókép: a saját képek a mérce alatt, se település-, se tájegység-kép (képre vár)" });
    if (heroUrl && town.notTown?.[heroUrl]) {
      // THE TOWN HERO SHOWS THE TOWN ITSELF (coordinator 11-29: a county picture opened Tiszaújváros) — the chain's
      // retry gives the town's next picture that does, else the page goes on without a town hero.
      findings.push({ code: "subject", detail: `a település-nyitókép nem magát a települést mutatja (${town.notTown[heroUrl]}): ${fileOf(heroUrl)}`, url: heroUrl });
    } else if (heroUrl && heroBytes && isTown(heroUrl)) {
      // The TOWN's picture opens the page (plan kepnelkuli-hero, ADR-0479): re-judged with the very rule
      // that picked it (media/townPick.ts) — a vehicle, an interior, a road, a dusk field never opens.
      phase("desktop");
      const tv = await judgeTownPicture(await townJudgeBytes(heroUrl, heroBytes), town.heroTier ?? "town", true, { proven: isProven(town, heroUrl) });
      const marks = await photoOverlayLabels(heroUrl, heroBytes).catch(() => [] as string[]);
      if (marks.length) findings.push({ code: "subject", detail: `feliratos település-nyitókép (${marks.slice(0, 2).join(" ")}): ${fileOf(heroUrl)}`, url: heroUrl });
      else if (!tv) findings.push({ code: "render", detail: "a településkép-szabály nem futtatható — ellenőrizetlen nyitókép nem mehet ki" });
      else if (!tv.ok) findings.push({ code: "subject", detail: `a település-nyitókép elbukik a szabályon (${tv.reason}): ${fileOf(heroUrl)}`, url: heroUrl });
      else if (await townPictureShowsPerson(heroUrl, heroBytes)) findings.push({ code: "subject", detail: `a település-nyitókép fő tárgya ember: ${fileOf(heroUrl)}`, url: heroUrl });
      else {
        // BARE ROCK / A MOUNTAIN FACE OVER A TOWN STRIP (brief hero-kopar-szikla-vis, 2026-12-01 — heroRegions.ts): measured
        // in the three views the page shows, from the page's own focus point. The chain's retry takes the next picture.
        const why = await barrenHeroWhy(heroBytes, (town.heroTier ?? "town") === "town" ? "town" : town.coast ? "coast" : "landscape", town.heroFocus?.fx, town.heroFocus?.fy, { proven: (town.heroTier ?? "town") === "town" && isProven(town, heroUrl) }).catch(() => null);
        if (why) findings.push({ code: "subject", detail: `a település-nyitókép ${why}: ${fileOf(heroUrl)}`, url: heroUrl });
      }
    } else if (heroUrl && stockUrl(heroUrl)) {
      // THE BASE HERO (owner 2026-11-29, ADR-0519): a library landscape may open a page with no own photo and no town
      // picture — „MINTA”-marked on the cover and moving (the still-hero rule above). Unmarked → never.
      const heroSlot = slots.find((sl) => sl.u === heroUrl && (sl.mod === "header#top" || sl.y < 10 || sl.cover));
      if (!heroSlot?.sample) findings.push({ code: "stock", detail: `jelöletlen mintakép a nyitóképen („MINTA” nélkül): ${fileOf(heroUrl)}`, url: heroUrl });
      // 12-02 (owner, ADR-0541): a library landscape taken OUT of the library (the two that opened ~40 % of the base-hero pages
      // — a forest hillside, a thatched farmhouse with a sweep well) opens no page any more; the re-render takes the next one
      // 12-03 (owner via the coordinator: 13 of 32 page offers opened on a library ROOM picture): only a library landscape of a
      // known place may open a page — a library interior / room / styled sample picture never does, the plan waits off the page
      else if (!/\/landscape-[a-z]+\/landscape-[a-z]+-[0-9a-f]+\.jpe?g/.test(heroUrl)) findings.push({ code: "subject", detail: `könyvtári mintakép (belső tér / szoba) a nyitókép — csak helyhez kötött tájkép nyithat: ${fileOf(heroUrl)}`, url: heroUrl });
      else if (!stockLibraryHas(heroUrl)) findings.push({ code: "stock", detail: `kivezetett tartalék tájkép a nyitókép (a készlet már nem tartalmazza): ${fileOf(heroUrl)}`, url: heroUrl });
      // 12-03 (owner via the coordinator — Beregi, Tiszaújváros; Villa Bonavia, Gornje Sitno: library landscapes from far away,
      // „ez egy nagyon komoly strukturális hiba”): a library landscape whose place is unknown never opens a page — the plan waits
      // off the page until its landscape-unit picture (or a town picture) is there
      else if (!stockLandscapePlaced(heroUrl)) findings.push({ code: "subject", detail: `könyvtári tájkép, régió-címke nélkül (ismeretlen hely): ${fileOf(heroUrl)}`, url: heroUrl });
      // 12-03 (coordinator, „Rossz főkép” ×2 — the owner: „csak egy szürke háttér”): a library landscape the build marked
      // (barren, grey / neutral, hazy, poor — scripts/stock-hero-regions.mts) opens no page; the re-render takes the next one
      else if (stockHeroRefusal(heroUrl)) findings.push({ code: "subject", detail: `az alap hős ${stockHeroRefusal(heroUrl)}: ${fileOf(heroUrl)}`, url: heroUrl });
      // 12-03 (owner, Beregi — Tiszaújváros on a hill picture from hundreds of km away): the landscape unit, then the ceiling
      // (the lead's settlement goes with it: a townscape of the library opens its own settlement's page — engine/stock.baseHeroInReach;
      // without the city every such page failed here, 12-05 blind sample, Villa Elisabeth on its own Balatonlelle)
      else if (town.lead && stockHeroOutOfReach(heroUrl, { ...(town.lead.geo ? { geo: town.lead.geo } : {}), place: { country: town.lead.country, ...(town.lead.city ? { city: town.lead.city } : {}) } }))
        findings.push({ code: "subject", detail: `az alap hős ${stockHeroOutOfReach(heroUrl, { ...(town.lead.geo ? { geo: town.lead.geo } : {}), place: { country: town.lead.country, ...(town.lead.city ? { city: town.lead.city } : {}) } })}: ${fileOf(heroUrl)}`, url: heroUrl });
      else if (heroBytes) {
        // Brief hero-kopar-szikla-vis (2026-12-01, Vis: a barren karst hilltop opened the page): the base hero shows a
        // landscape a guest recognises the area by — never bare rock or a rock-and-sky frame.
        // 12-01 (ADR-0534, Split: a bushy hillside over the sea opened a city of 160 000; Móricgát: another village's
        // wine-cellar row): a CITY opens on a townscape — a landscape never; and a library picture shows no settlement.
        if (town.population != null && town.population >= CITY_POPULATION_MIN) {
          findings.push({ code: "subject", detail: `városnál a nyitókép városkép legyen, tájkép (minta) nem lehet (lakosság ${town.population}): ${fileOf(heroUrl)}`, url: heroUrl });
        } else {
          const why = await barrenHeroWhy(heroBytes, /landscape-coast/.test(heroUrl) ? "coast" : "landscape", undefined, undefined, { foreign: true }).catch(() => null);
          if (why) findings.push({ code: "subject", detail: `az alap hős ${why}: ${fileOf(heroUrl)}`, url: heroUrl });
        }
      }
    } else if (heroUrl && heroBytes) {
      phase("desktop");
      const hv = await judgePhoto(heroUrl, heroBytes);
      // Brief hero-kopar-szikla-vis (2026-12-01): an own photo that passes every other rule is still no hero when bare rock
      // takes the frame (a cliff, a boulder, a stone wall) — measured only then (~36 local CLIP runs).
      const ownBarren = hv && fitsHero(hv) && !photoTextOff(hv) && !ownHeroBarWhy(hv) ? await barrenHeroWhy(heroBytes, "own").catch(() => null) : null;
      // The HARD no-gos only (kitchen, bathroom, non-lodging, person, vehicle, dark): which of the fit photos is the
      // wow is the quality colleague's pick (qa-review heroes, isHeroCandidate) — the gate must not overrule it
      // with the machine pick's score floor (11-26, BaBo: the chosen geranium terrace was blocked as „not a hero”).
      // 11-27: photoKind.fitsHero — the very predicate the generator's hero pick and the colleague's pin pass.
      // 11-29: the lettering rule (photoKind.photoTextOff — painted labels, a name graphic) is inside fitsHero; named first.
      if (photoTextOff(hv)) {
        findings.push({ code: "subject", detail: `feliratos nyitókép (${photoTextWhy(hv)}): ${fileOf(heroUrl)}`, url: heroUrl });
      } else if (!fitsHero(hv)) {
        findings.push({ code: "subject", detail: `a nyitókép nem való nyitóképnek (${hv?.label ?? "nincs ítélet"}): ${fileOf(heroUrl)}`, url: heroUrl });
      } else if (hv && ownHeroBarWhy(hv)) {
        // THE OPENING BAR (owner 11-30, Galagonya: a dark, lace-curtained room opened the page): the lodging's own photo
        // opens only from outside, bright and sharp — else the ladder steps on (retry: the town's picture; the generator
        // and the refresh: the town picture or the base hero, photoKind.passesOwnHeroBar).
        findings.push({ code: "subject", detail: `a saját nyitókép a nyitókép-mérce alatt (${ownHeroBarWhy(hv)}): ${fileOf(heroUrl)}`, url: heroUrl });
      } else if (ownBarren) {
        findings.push({ code: "subject", detail: `a saját nyitókép a nyitókép-mérce alatt (${ownBarren}): ${fileOf(heroUrl)}`, url: heroUrl });
      } else if (isRoomHero(hv)) {
        // ADR-0503 ⑫: a room opens the page while the page itself shows an outside / view picture the hero rule accepts
        // — named, so the retry puts that one first (photoKind.withBestHeroFirst makes the same choice at generation).
        const others = [...new Set(slots.map((sl) => sl.u))].filter((u) => u !== heroUrl && !isTown(u) && !stockUrl(u));
        for (const u of others.slice(0, 12)) {
          const b = bodies.get(u);
          const v = b ? await judgePhoto(u, b).catch(() => null) : null;
          if (fitsHero(v) && !isRoomHero(v)) {
            findings.push({ code: "subject", detail: `beltéri kép a nyitóképen, pedig van kültéri / kilátásos (${fileOf(u)}): ${fileOf(heroUrl)}`, url: heroUrl });
            break;
          }
        }
      }
    }
    // the dim first screen names its picture: the retry puts the next candidate in its place (never leaves the hero empty)
    if (heroDim && heroUrl && heroScreen) {
      findings.push({ code: "subject", detail: `a nyitóképernyő telefonon sötét / fakó (luma ${Math.round(heroScreen.midMean)}, élesség ${Math.round(heroScreen.midLap)}): ${fileOf(heroUrl)}`, url: heroUrl });
    }
    // THE OPENING SEQUENCE, TOO (11-24, second round): wordmark-grow cycles photos 2–5 in its big
    // frame before the hero fades in, and gate-opening's leaves carry their own photo — a toilet or a
    // bathtub there opens the page just as a bathtub hero would (Pirkadat, Mia). Read from the page
    // itself (the intro's SHOTS list, the leaf <img>), judged with the same local classifier.
    phase("hero");
    const html = await readFile(mockAbs, "utf8").catch(() => "");
    {
      const why = sampleUnitBookingWhy(html);
      if (why) findings.push({ code: "render", detail: why });
    }
    {
      const why = unitWindowWhy(html);
      if (why) findings.push({ code: "render", detail: why });
    }
    // A STILL HERO ON A MOVING-HERO TEMPLATE (owner rule 11-26: the moving cover is a must; 11-29 the approval page:
    // 259 of 623 plans opened still — the depth arm read photos[0], not the town picture the page shows). The page's
    // hero photo carries no depth layer → named with its URL: the retry puts the next picture first (a Places / small
    // cover cannot move, an own photo or the town's next picture can); without one the plan never reaches the owner.
    // No hero photo at all (no own photo, no town picture: the typographic cover) is a still hero too — no url, the
    // ladder finds no picture to swap and holds the row: it never reaches the owner's page (coordinator 11-29).
    if (opts.depthTemplate && !/\bdata-cit-depth="/.test(html)) {
      if (heroUrl) findings.push({ code: "subject", detail: `mozdulatlan nyitókép mozgó nyitóképes sablonon: ${fileOf(heroUrl)}`, url: heroUrl });
      else findings.push({ code: "subject", detail: "nincs nyitókép-fotó mozgó nyitóképes sablonon (sem saját kép, sem településkép)" });
    } else if (!heroUrl && !slots.some((s) => s.cover)) {
      // (a template whose hero fades in below the top — wordmark-grow, arch-frames, tilted-gallery — marks its hero
      // picture data-cit-hero-img: that is a hero picture, not a gradient)
      // NO HERO PICTURE ON ANY TEMPLATE (owner 12-01: „van itt még szürke-barna gradient”): the colour-gradient cover never
      // reaches the owner's page — the ladder (next own photo → town picture → base hero) or the row is held.
      findings.push({ code: "subject", detail: "nincs nyitókép-fotó: a nyitókép színátmenet (sem saját kép, sem településkép, sem alap hős)" });
    }
    // Each picture with the SLOT it fills (11-27): every slot is judged with its own photoKind predicate — the very
    // function the generator filled it with (photoCurate okOpening / okBand / okContact → templateKit.fitsSlot).
    const opening = new Set<string>();
    const contacts = new Set<string>();
    const shots = /var SHOTS=(\[[^\]]*\])/.exec(html)?.[1];
    if (shots) {
      try {
        for (const u of JSON.parse(shots.replace(/\\u003c/gi, "<")) as unknown[]) if (typeof u === "string") opening.add(u);
      } catch {
        findings.push({ code: "render", detail: "a nyitó-animáció képlistája nem olvasható — ellenőrizetlen nyitás nem mehet ki" });
      }
    }
    for (const m of html.matchAll(/class="ko-leaf [lr]"><img src="([^"]+)"/g)) opening.add(m[1]!.replace(/&amp;/g, "&"));
    // Parallax: the full-bleed bands and the contact picture are screens of their own (11-25: Linetta's
    // contact showed the bathroom with its toilet) — held to the opening's rule.
    const bands = new Set<string>();
    for (const m of html.matchAll(/class="t-par t-par--band"[^>]*background-image:url\('([^']+)'\)/g)) {
      opening.add(m[1]!.replace(/&amp;/g, "&"));
      bands.add(m[1]!.replace(/&amp;/g, "&"));
    }
    for (const m of html.matchAll(/class="t-conphoto"><img src="([^"]+)"/g)) {
      opening.add(m[1]!.replace(/&amp;/g, "&"));
      contacts.add(m[1]!.replace(/&amp;/g, "&"));
    }
    const heroHash = heroBytes ? await dHashFromBuffer(heroBytes).catch(() => undefined) : undefined;
    for (const u of opening) {
      if (stockUrl(u)) {
        // the page's own cover (the base hero — judged above; wordmark-grow's intro shows the hero itself when it has no
        // intro photos: motion.introJs SHOTS = [hero]) is not a second opening picture
        if (heroUrl && sameStockFile(u, heroUrl) && !bands.has(u) && !contacts.has(u)) continue;
        findings.push({ code: "stock", detail: `mintakép a nyitásban / sávban / kapcsolat-képen: ${fileOf(u)}`, url: u });
        continue;
      }
      let b = bodies.get(u) ?? (await photos.read(u))?.body;
      if (!b && /^https?:/.test(u)) {
        const r = await fetch(u, { headers: { "user-agent": PORTAL_USER_AGENT } }).catch(() => null);
        if (r?.ok) b = Buffer.from(await r.arrayBuffer());
      }
      // The opening must never show the picture that stays (Vörösmarty tér, 11-24: the leaf was the
      // hero at another size — the gate opened onto itself). Layered over the hero, so the repeat
      // rule above does not see it.
      const sameAsHero =
        heroUrl != null &&
        (u === heroUrl ||
          sizelessPhotoKey(u) === sizelessPhotoKey(heroUrl) ||
          (b != null && isSamePicture(heroHash, await dHashFromBuffer(b).catch(() => undefined))));
      if (sameAsHero) {
        findings.push({ code: "repeat", detail: `a nyitó-animáció a nyitóképet mutatja (önmagára nyílik): ${fileOf(u)}`, url: u });
        continue;
      }
      if (!b) continue; // not served → the broken-image rule speaks for it
      if (isTown(u)) {
        // A town page's band shows the town's LOCAL picture (templateKit.allotPhotos): the town rule judges it.
        const tv = await judgeTownPicture(await townJudgeBytes(u, b), "town", false, { proven: isProven(town, u) });
        const marks = await photoOverlayLabels(u, b).catch(() => [] as string[]);
        if (marks.length) findings.push({ code: "subject", detail: `feliratos helyi kép a sávban (${marks.slice(0, 2).join(" ")}): ${fileOf(u)}`, url: u });
        else if (tv && !tv.ok) findings.push({ code: "subject", detail: `a sávban lévő helyi kép elbukik a településkép-szabályon (${tv.reason}): ${fileOf(u)}`, url: u });
        continue;
      }
      phase("slot");
      const v = await judgePhoto(u, b);
      const label = v?.label ?? "nincs ítélet";
      if (photoTextOff(v)) {
        // the lettering rule, the same predicate on every slot (photoKind.photoTextOff, 11-29)
        findings.push({ code: "subject", detail: `${photoTextWhy(v)} a nyitásban / sávban / kapcsolat-képen: ${fileOf(u)}`, url: u });
      } else if (!fitsOpening(v)) {
        findings.push({ code: "subject", detail: `a nyitásban / sávban / kapcsolat-képen nem odavaló kép (${label}): ${fileOf(u)}`, url: u });
      } else if (bands.has(u) && !fitsBand(v)) {
        // A band is a screen of its own: a close-up, a dark shot or a thing instead of a place fails (11-25).
        findings.push({ code: "subject", detail: `a széles sávképen közelkép / sötét / nem a helyet mutató kép (${label}): ${fileOf(u)}`, url: u });
      } else if (contacts.has(u) && !fitsContact(v)) {
        findings.push({ code: "subject", detail: `a kapcsolat-képen jármű / ember / állat (${label}): ${fileOf(u)}`, url: u });
      }
    }
    for (const u of urls) {
      const b = bodies.get(u);
      if (!b || stockUrl(u)) continue;
      if (isTown(u)) {
        // A local picture of the town (gallery) is a sight by design: the town rule judges it.
        if (u === heroUrl) continue;
        // v7 (coordinator 11-29, Gyula): the gallery shows the town itself — not the next village, not a person.
        const notTown = town.notTown?.[u] ?? town.notTown?.[Object.keys(town.notTown ?? {}).find((k) => sizelessPhotoKey(k) === sizelessPhotoKey(u)) ?? ""];
        if (notTown) {
          findings.push({ code: "subject", detail: `a helyi kép nem magát a települést mutatja (${notTown}): ${fileOf(u)}`, url: u });
          continue;
        }
        const tv = await judgeTownPicture(await townJudgeBytes(u, b), "town", false, { proven: isProven(town, u) });
        const marks = await photoOverlayLabels(u, b).catch(() => [] as string[]);
        if (marks.length) findings.push({ code: "subject", detail: `feliratos helyi kép (${marks.slice(0, 2).join(" ")}): ${fileOf(u)}`, url: u });
        else if (tv && !tv.ok) findings.push({ code: "subject", detail: `a helyi kép elbukik a településkép-szabályon (${tv.reason}): ${fileOf(u)}`, url: u });
        else if (await townPictureShowsPerson(u, b)) findings.push({ code: "subject", detail: `a helyi kép fő tárgya ember: ${fileOf(u)}`, url: u });
        continue;
      }
      phase("photo");
      const v = await judgePhoto(u, b);
      if (isOffPagePhoto(v, u === heroUrl)) {
        findings.push({
          code: "subject",
          detail: photoTextWhy(v)
            ? `${photoTextWhy(v)}: ${fileOf(u)}`
            : v!.why
            ? `${v!.why}: ${fileOf(u)}`
            : `nem szállás-kép (${v!.label}, ${Math.round(Math.max(v!.never, v!.sight) * 100)}%): ${fileOf(u)}`,
          // the picture's URL (12-05, sentPlanRefresh blind sample — Vigadó: without it no retry could take the picture out,
          // and the same bathroom photos failed the page round after round)
          url: u,
        });
      }
    }
  }

  // A sample picture only in a MARKED gallery / room-card slot (plan kepnelkuli-hero ⑩).
  const heroSlotUrl = coverUrlOf(slots);
  for (const sl of slots.filter((x) => stockUrl(x.u))) {
    if (heroSlotUrl && sameStockFile(sl.u, heroSlotUrl)) continue; // reported above (the base hero also fills wordmark-grow's intro frame)
    if (!SAMPLE_MODULES.has(sl.mod)) findings.push({ code: "stock", detail: `mintakép nem galéria- / szobahelyen (${sl.mod}): ${fileOf(sl.u)}`, url: sl.u });
    else if (!sl.sample) findings.push({ code: "stock", detail: `jelöletlen mintakép („MINTA” nélkül): ${fileOf(sl.u)}`, url: sl.u });
    else if (opts.stockOk === false) findings.push({ code: "stock", detail: `mintakép az ország szabálya szerint nem mehet (galéria- / szobahely): ${fileOf(sl.u)}`, url: sl.u });
  }

  if (measure.scrollWidth > measure.innerWidth + 1) {
    findings.push({ code: "overflow", detail: `mobilon az oldal ${measure.scrollWidth - measure.innerWidth} px-szel szélesebb a képernyőnél` });
  }
  if (measure.lowContrast?.length) {
    findings.push({ code: "contrast", detail: `halvány szöveg (WCAG ${TEXT_MIN_CONTRAST}:1 alatt): ${measure.lowContrast.map((c) => `„${c.text}” ${c.ratio}:1 (${c.where})`).join(" · ")}` });
  }
  if (measure.brokenWords.length) {
    findings.push({ code: "overflow", detail: `mobilon két sorba tört szó a címben: ${measure.brokenWords.join(" · ")}` });
  }
  if (measure.desktopBrokenWords?.length) {
    findings.push({ code: "overflow", detail: `a levél képén (asztali nézet) két sorba tört szó a címben: ${measure.desktopBrokenWords.join(" · ")}` });
  }
  if (measure.wideText.length) {
    findings.push({ code: "overflow", detail: `mobilon kilógó, levágott szöveg: ${measure.wideText.join(" · ")}` });
  }

  // A picture that failed on the network counts when the page shows it (a slot) OR when the page's own source names it: the
  // broken-image fallback replaces a failed <img>'s src with its placeholder, so the slot list no longer carries the URL
  // (12-03, Homok Kincse: a retired library hero under the placeholder icon passed as a loaded picture).
  const source = await readFile(mockAbs, "utf8").catch(() => "");
  const named = (u: string): boolean => {
    if (urls.includes(u)) return true;
    const local = u.startsWith("file:///assets/") ? u.slice("file://".length) : null;
    let dec = local ?? u;
    try {
      dec = decodeURIComponent(dec);
    } catch {
      // as it is
    }
    return [local ?? u, dec, (local ?? u).replace(/&/g, "&amp;")].some((k) => k.length > 8 && source.includes(k));
  };
  const broken = [...new Set([...measure.broken, ...[...failedNet].filter(named)])];
  // THE EMPTY HERO (owner's „Hibás” marks 12-03: „Fekete a Hero kép”, „csak szürke hero kép”): the picture that should fill the
  // phone's first screen does not load — the screen shows the template's ground or the placeholder icon. Named as such (the
  // dispatch note / the chain's retry reason), and with the picture's URL where the page still names it.
  const firstScreen = (y: number, h: number): boolean => y < VIEWPORT.height * 0.6 && h >= VIEWPORT.height * 0.3;
  const emptyHero =
    (opening.filled ?? []).some((f) => firstScreen(f.y, f.h)) ||
    opening.slots.some((sl) => firstScreen(sl.y, sl.h) && broken.includes(sl.u));
  if (emptyHero) {
    const heroBroken = opening.slots.find((sl) => firstScreen(sl.y, sl.h) && broken.includes(sl.u))?.u ?? broken.find((u) => u.startsWith("file:///assets/")) ?? broken[0];
    findings.push({ code: "broken", detail: `üres nyitókép: a nyitóképernyő képe nem töltődik be${heroBroken ? ` (${fileOf(heroBroken)})` : ""}`, ...(heroBroken ? { url: heroBroken } : {}) });
  }
  for (const u of broken) findings.push({ code: "broken", detail: `nem töltődik be: ${fileOf(u)}`, url: u });
  if ((measure.filled ?? []).length && !broken.length) findings.push({ code: "broken", detail: `${(measure.filled ?? []).length} kép helyén a tartalék-ikon áll (a kép nem töltődött be)` });

  return { verdict: findings.length ? "fail" : "pass", findings, slots: slots.length };
}

/**
 * A page photo's verdict as the generator sees it (photoCurate): the classifier's, with the painted labels attached
 * (photoKind.withOverlay) — so the lettering rule judges every slot here exactly as it filled them (11-29).
 */
async function judgePhoto(url: string, bytes: Buffer): Promise<PhotoKind | null> {
  return withLetters(await classifyPhotoBuffer(bytes), url, bytes);
}

/** The cached verdict if it belongs to the current file and rule version. */
/**
 * A PASS STAYS A PASS (owner 2026-11-27 evening: „egész nap ezzel lett elbaszva érzékelhető eredmény nélkül … minket csak
 * egy dolog zavar, az a vevő”). Six rule bumps that day each threw every ready offer off the owner's page and re-rendered the
 * whole stock on a 2-core box. Since then a plan that PASSED the gate from this version on keeps its pass on the same file:
 * new rules judge new and failed plans, they do not take back a ready offer.
 */
export const MIN_ACCEPTED_PASS_VERSION = 15;

/**
 * THE PAGE'S OWN LOCAL PICTURES THAT ARE GONE (owner's „Hibás” marks 12-03 — Villa Lano „Fekete a Hero kép”, Fehér galamb /
 * Homok Kincse „csak szürke hero kép”): a plan rendered with a library picture (/assets/stock/…) passed the gate while the file
 * was there; a later deploy retired the picture kind and removed its files (a3e538f7, landscape-hills), and the cached pass —
 * bound to the PAGE's mtime only — stayed a pass on a page whose hero now paints the template's grey / black ground (or the
 * broken-image placeholder). Measured 12-03 on prod: 104 waiting plans pointed at a missing local picture, 19 on the owner's page.
 * The /assets/… paths the page references (src, srcset, url(), data-cit-depth-img) that no longer exist under public/; [] when
 * the file is unreadable (the caller's own missing-file rule speaks then). Memoised per page path + mtime.
 */
// root-relative only (12-03): an external URL whose path holds /assets/ (https://portal.hu/assets/x.jpg) is not a local file
const LOCAL_ASSET_RE = /(?<=["'(\s,=])\/assets\/[A-Za-z0-9._~%\/-]+\.(?:jpe?g|png|webp|avif|gif|svg)/gi;
const localAssetMemo = new Map<string, readonly string[]>();
/** The pure part: the page source's /assets/… references missing under `publicDir` (the one detector — the gate's cached-pass
 * check below and the plan-side dead-photo mark use it, coordinated with cit1d37b0be 12-03). */
export function missingLocalAssetsInHtml(html: string, publicDir = path.resolve(process.cwd(), "public")): string[] {
  return missingOf([...new Set(html.match(LOCAL_ASSET_RE) ?? [])], publicDir);
}
function missingOf(refs: readonly string[], publicDir: string): string[] {
  const pub = path.resolve(publicDir);
  return refs.filter((u) => {
    let rel = u;
    try {
      rel = decodeURIComponent(u);
    } catch {
      // the raw path
    }
    const abs = path.resolve(pub, "." + rel);
    return abs.startsWith(pub + path.sep) && !existsSync(abs);
  });
}
/** A copy of `s` that shares no memory with the string it was cut from (a substring / match keeps its parent alive). */
export function detachedString(s: string): string {
  return Buffer.from(s, "utf8").toString("utf8");
}
export function missingLocalAssets(mockAbs: string, mtime: number): string[] {
  const key = `${mockAbs}|${mtime}`;
  let refs = localAssetMemo.get(key);
  if (!refs) {
    let html = "";
    try {
      html = readFileSync(mockAbs, "utf8");
    } catch {
      return [];
    }
    // DETACHED COPIES, NOT MATCHES (Production 2027-01-01: the maintain unit died on the heap limit 421× since 12-30). A regex
    // match is a V8 sliced string that keeps its whole page alive (a plan is ~370 KB, ~740 KB as a two-byte string), so this
    // memo held every page of the re-gate walk: measured on prod, 2 500 pages kept 1 642 MB vs 23 MB with copies.
    refs = [...new Set(html.match(LOCAL_ASSET_RE) ?? [])].map(detachedString);
    if (localAssetMemo.size > 5000) localAssetMemo.clear();
    localAssetMemo.set(key, refs);
  }
  return missingOf(refs, path.resolve(process.cwd(), "public"));
}

/**
 * The cached verdict for the current file, or null (judge again). `mockPath` (the plan's path, relative to the app or
 * absolute): a PASS of a page whose local picture is gone is stale (missingLocalAssets) — the page leaves the owner's page at
 * once, and the gate's judgement names the empty hero / the picture that does not load.
 */
export function cachedRenderGate(inputs: unknown, mtime: number, stockOk = true, mockPath?: string | null): RenderGateResult | null {
  const g = (inputs as { renderGate?: RenderGateResult } | null)?.renderGate;
  // 0155: a verdict judged under another stock rule of the country is stale.
  if (!g || g.mtime !== mtime || (g.stockOk ?? true) !== stockOk) return null;
  if (g.verdict === "pass" && mockPath && missingLocalAssets(path.resolve(process.cwd(), mockPath), mtime).length) return null;
  // A pass of a page whose town hero does not show the town (the rule came 11-29, after the verdict) is no pass:
  // judged again, the gate's own finding sends it to the chain's retry.
  // A pass judged before the town-picture rule (TOWN_RULE_STAMP: the hero 11-29, then the gallery and the person's
  // name) is stale only when the page carries a picture the rule now refuses — no mass re-render of good pages.
  if (g.verdict === "pass" && (g.townHeroRule ?? 0) < TOWN_RULE_STAMP && Object.keys(townHeroRefusalsOf(inputs)).length) return null;
  // rules 13: a FAIL on the town rule judged before the proven rule (stamp < 3) is judged again — the picture may be proven
  if (g.verdict === "fail" && (g.townHeroRule ?? 0) < 3 && (g.findings ?? []).some((f) => f.code === "subject" && /településkép-szabályon|település-nyitókép elbukik|település-nyitókép közmű|település-nyitókép műtárgy/.test(f.detail))) return null;
  if (g.version === RENDER_GATE_VERSION) return g;
  return g.verdict === "pass" && g.version >= MIN_ACCEPTED_PASS_VERSION ? g : null;
}

/** The lead's country row's dispatch_stock_ok for an artifact (default true — the old fixed rule). */
export async function stockOkFor(artifactId: string): Promise<boolean> {
  const a = await db.selectFrom("mock_artifact").select("lead_id").where("id", "=", artifactId).executeTakeFirst();
  if (!a?.lead_id) return true;
  return countryConfigSync(await countryOfLead(a.lead_id))?.dispatch.stockOk ?? true;
}

/**
 * The gate for one artifact: cached verdict for the current file, else render, judge and store.
 * A render failure is a FAIL ("render"), never a pass.
 */
export async function renderGateFor(artifactId: string, opts: { readonly browser?: Browser } = {}): Promise<RenderGateResult> {
  const a = await db.selectFrom("mock_artifact").select(["path", "inputs", "lead_id"]).where("id", "=", artifactId).executeTakeFirst();
  const now = new Date().toISOString();
  if (!a?.path) {
    return { version: RENDER_GATE_VERSION, mtime: 0, at: now, verdict: "fail", slots: 0, findings: [{ code: "render", detail: "a mockhoz nincs fájl" }] };
  }
  const mockAbs = path.resolve(process.cwd(), a.path);
  let mtime = 0;
  try {
    mtime = Math.floor((await stat(mockAbs)).mtimeMs / 1000);
  } catch {
    return { version: RENDER_GATE_VERSION, mtime: 0, at: now, verdict: "fail", slots: 0, findings: [{ code: "render", detail: "a mock fájlja hiányzik" }] };
  }
  // THE OWNER'S REFUSED OPENING PICTURE (coordinator 12-03, fixMark.ownerRefusedHeroes): a picture the owner marked as the
  // bad „Főkép” of this lead never opens its page again. Checked before the cache — a mark comes after the plan's pass, and
  // the page file did not change. The fail names the plan's own picture URL, so the chain's retry drops it and takes the
  // next candidate through the opening bar. Stored like any verdict; the next render (new mtime) measures again.
  // THE MOTION SMEAR (owner 12-04, media/depthSmear): a page whose depth cover melts under the motion fails the same way.
  const pre = await preCacheFailOf(artifactId, a, mtime, now, false);
  if (pre) return pre;
  const stockOk = await stockOkFor(artifactId);
  const cached = cachedRenderGate(a.inputs, mtime, stockOk, a.path);
  if (cached) return cached;
  let result: RenderGateResult;
  try {
    const sd = (a.inputs as { siteData?: { name?: string; city?: string; place?: { city?: string; country?: string }; townPhoto?: { url?: string; focusX?: number; focusY?: number; pick?: { tier?: "town" | "land" | "region" } }; townGallery?: { url?: string }[]; townStyle?: string; geo?: { lat: number; lon: number }; ownHeroBelowBar?: boolean } } | null)?.siteData;
    const proper = [sd?.name ?? "", sd?.city ?? ""].filter(Boolean);
    const town: TownUrls = {
      ...(sd?.townPhoto?.url ? { hero: sd.townPhoto.url } : {}),
      ...(sd?.townPhoto?.pick?.tier ? { heroTier: sd.townPhoto.pick.tier } : {}),
      ...(sd?.townStyle === "mediterranean" ? { coast: true } : {}),
      ...((await townPopulationOf(sd?.place?.country, sd?.place?.city)) ?? {}),
      ...(typeof sd?.townPhoto?.focusX === "number" && typeof sd?.townPhoto?.focusY === "number" ? { heroFocus: { fx: sd.townPhoto.focusX, fy: sd.townPhoto.focusY } } : {}),
      gallery: (sd?.townGallery ?? []).map((t) => t.url).filter((u): u is string => typeof u === "string"),
      ...(sd?.ownHeroBelowBar === true ? { belowBar: true } : {}),
      lead: { ...(sd?.geo && Number.isFinite(sd.geo.lat) && Number.isFinite(sd.geo.lon) ? { geo: { lat: sd.geo.lat, lon: sd.geo.lon } } : {}), country: sd?.place?.country, ...(sd?.place?.city ? { city: sd.place.city } : {}) },
      notTown: { ...townHeroRefusalsOf(a.inputs), ...(await sharedHeroRefusal(sd?.townPhoto)) },
      proven: await townProvenOf(sd?.place?.country, sd?.place?.city),
    };
    const depthTemplate = config.depthHero === "all" && DEPTH_TEMPLATES.has(planTemplateOf(a.inputs) ?? "");
    const r = await auditMockFile(mockAbs, town, { stockOk, proper, depthTemplate, ...(opts.browser ? { browser: opts.browser } : {}) });
    result = { version: RENDER_GATE_VERSION, mtime, at: now, ...r, ...(stockOk ? {} : { stockOk }), townHeroRule: TOWN_RULE_STAMP };
  } catch (e) {
    // Not stored: a crashed browser is our gap, the next send attempt renders again.
    return {
      version: RENDER_GATE_VERSION,
      mtime,
      at: now,
      verdict: "fail",
      slots: 0,
      findings: [{ code: "render", detail: `a mock nem renderelhető: ${(e as Error).message.slice(0, 120)}` }],
    };
  }
  await db
    .updateTable("mock_artifact")
    .set({ inputs: sql`jsonb_set(coalesce(inputs, '{}'::jsonb), '{renderGate}', ${JSON.stringify(result)}::jsonb)` as never })
    .where("id", "=", artifactId)
    .execute();
  return result;
}

/** The owner's refused library pictures, read at most once a minute per process (a walk gates hundreds of plans). */
let refusedLibraryCache: { at: number; map: Map<string, string> } | null = null;
async function getRefusedLibrary(read: () => Promise<Map<string, string>>): Promise<Map<string, string>> {
  if (!refusedLibraryCache || Date.now() - refusedLibraryCache.at > 60_000) refusedLibraryCache = { at: Date.now(), map: await read() };
  return refusedLibraryCache.map;
}

/** The owner's refused shared pictures, read at most once a minute per process (like the library ones). */
let refusedSharedCache: { at: number; map: Map<string, string> } | null = null;
async function getRefusedShared(read: () => Promise<Map<string, string>>): Promise<Map<string, string>> {
  if (!refusedSharedCache || Date.now() - refusedSharedCache.at > 60_000) refusedSharedCache = { at: Date.now(), map: await read() };
  return refusedSharedCache.map;
}

/** The finding of a plan that opens with a picture the owner refused for its lead (null = it does not). */
async function refusedHeroFinding(leadId: string, inputs: unknown, mockAbs: string): Promise<RenderFinding | null> {
  const { ownerRefusedHeroes, ownerRefusedLibraryHeroes, ownerRefusedSharedHeroes, libraryFileIn, planHeroUrl, pictureFileKey, pageOpening } = await import("./refusedHero.js");
  const html = await readFile(mockAbs, "utf8").catch(() => "");
  // THE OWNER'S REFUSED LIBRARY PICTURE, FOR EVERY LEAD (owner 12-06, refusedHero.ownerRefusedLibraryHeroes): a plan opening on
  // a library landscape the owner refused on any lead fails — the chain re-renders it with the next picture of its unit, or it
  // waits. The owner's live Mehet on this plan stands (ADR-0549).
  const ap = (inputs as { ownerApproval?: { mtime?: unknown }; fileMtime?: unknown; renderGate?: { mtime?: unknown } } | null) ?? {};
  const kept = ap.ownerApproval?.mtime != null && Number(ap.ownerApproval.mtime) === Number(ap.fileMtime ?? ap.renderGate?.mtime);
  const lib =
    libraryFileIn((inputs as { baseHeroFile?: string } | null)?.baseHeroFile) ??
    libraryFileIn(/<img[^>]*data-cit-hero-img[^>]*>/.exec(html)?.[0] ?? /data-cit-depth-img="([^"]+)"/.exec(html)?.[1]);
  if (lib && !kept) {
    const why = (await getRefusedLibrary(ownerRefusedLibraryHeroes)).get(lib);
    if (why) return { code: "subject", detail: `nyitókép: ${why} (${lib})`, url: `/assets/stock/${lib}` };
  }
  const heroUrl = planHeroUrl(inputs);
  const pageHero = pageOpening(html).hero;
  // THE OWNER'S REFUSED SHARED PICTURE (owner 12-13, refusedHero.ownerRefusedSharedHeroes): a town picture refused on one lead
  // opens no other lead's plan either; the owner's live Mehet on this plan stands
  if (!kept) {
    const shared = await getRefusedShared(ownerRefusedSharedHeroes);
    for (const u of [heroUrl, pageHero]) {
      const why = u ? shared.get(pictureFileKey(u)) : undefined;
      if (why) return { code: "subject", detail: `nyitókép: ${why} (${pictureFileKey(u!)})`, ...(heroUrl ? { url: heroUrl } : {}) };
    }
  }
  const refused = await ownerRefusedHeroes(leadId);
  if (!refused.size) return null;
  for (const u of [heroUrl, pageHero]) {
    const why = u ? refused.get(pictureFileKey(u)) : undefined;
    if (why) return { code: "subject", detail: `nyitókép: ${why} — ennél a leadnél többé nem nyithat (${pictureFileKey(u!)})`, ...(heroUrl ? { url: heroUrl } : {}) };
  }
  return null;
}

/**
 * The finding of a plan that opens on its own photo while another lead's source carries the same picture (QA-3, quality
 * coordinator 12-06 — generator/crossLeadPhoto.ts: the attribution is doubtful, unless the two leads are proven one owner).
 * Null = it does not (a town picture or the base hero opens, or the photo is the lead's alone).
 */
async function crossLeadHeroFinding(leadId: string, inputs: unknown): Promise<RenderFinding | null> {
  const sd = (inputs as { siteData?: { townPhoto?: unknown; ownHeroBelowBar?: unknown; photos?: { url?: unknown; dhash?: unknown }[] } } | null)?.siteData;
  if (!sd || sd.townPhoto || sd.ownHeroBelowBar === true) return null;
  const h = sd.photos?.[0];
  if (!h || typeof h.url !== "string") return null;
  const { crossLeadPhotos, crossLeadWhy } = await import("../generator/crossLeadPhoto.js");
  const hit = (await crossLeadPhotos(leadId, [{ url: h.url, dhash: typeof h.dhash === "string" ? h.dhash : null }])).get(h.url);
  return hit ? { code: "subject", detail: `nyitókép: ${crossLeadWhy(hit)}: ${fileOf(h.url)}`, url: h.url } : null;
}

/**
 * ANOTHER BUSINESS'S SIGN ON THE OPENING (quality coordinator 12-07 — media/foreignSign.ts): the own opening photo judged
 * against the lead's name, the town's opening picture as nobody's. Only an already read picture (the scene-text cache, which
 * the curation and mockRefresh.markForeignSignPlans fill): the owner's page never waits on a model. The library landscapes
 * carry the rule as a manifest mark (stock-hero-regions.markForeignSigns).
 */
async function foreignSignHeroFinding(inputs: unknown): Promise<RenderFinding | null> {
  const sd = (inputs as { siteData?: { name?: unknown; townPhoto?: { url?: unknown }; ownHeroBelowBar?: unknown; photos?: { url?: unknown }[] } } | null)?.siteData;
  if (!sd) return null;
  const town = typeof sd.townPhoto?.url === "string" ? sd.townPhoto.url : null;
  const own = !town && sd.ownHeroBelowBar !== true && typeof sd.photos?.[0]?.url === "string" ? (sd.photos[0]!.url as string) : null;
  const url = town ?? own;
  if (!url || (own && typeof sd.name !== "string")) return null;
  const { foreignSignOfUrl } = await import("../media/foreignSign.js");
  const why = await foreignSignOfUrl(url, own ? (sd.name as string) : null, undefined, true);
  return why ? { code: "subject", detail: `nyitókép: ${why}: ${fileOf(url)}`, url } : null;
}

/**
 * THE CHECKS THAT RUN BEFORE THE CACHE (the owner's refused opening picture, the motion smear): a stored PASS does not
 * protect a plan from them — the mark / the rule came after the verdict and the page file did not change. A hit is stored
 * as the plan's verdict (fail, the picture's URL named), so the owner's page (cachedRenderGate) drops the plan and the
 * chain's retry takes the next picture. `budgeted`: the queue's re-gate walk (mockRefresh.currentVerdict) measures at
 * most SMEAR_MEASURES_PER_RUN new maps per process, the rest on the next firing (a measure is ~2–4 s on the loaded box).
 */
async function preCacheFailOf(
  artifactId: string,
  a: { readonly inputs: unknown; readonly lead_id: string | null; readonly path: string | null },
  mtime: number,
  now: string,
  budgeted: boolean,
): Promise<RenderGateResult | null> {
  const mockAbs = path.resolve(process.cwd(), a.path ?? "");
  const finding =
    (a.lead_id ? await refusedHeroFinding(a.lead_id, a.inputs, mockAbs).catch(() => null) : null) ??
    // the same „own” opening photo in another lead's source (QA-3, 12-06): a stored pass does not protect it
    (a.lead_id ? await crossLeadHeroFinding(a.lead_id, a.inputs).catch(() => null) : null) ??
    // another business's sign on the opening picture (12-07): a stored pass does not protect it
    (await foreignSignHeroFinding(a.inputs).catch(() => null)) ??
    (await depthSmearFinding(artifactId, a.lead_id, a.inputs, budgeted).catch(() => null));
  // THE PAGE'S TEXT (12-05: unit names, the contact block's e-mail) — read from the file, so a stored pass and a queued row meet it
  const findings = finding ? [finding] : await pageTextFindings(a.lead_id, await readFile(mockAbs, "utf8").catch(() => "")).catch(() => []);
  if (!findings.length) return null;
  const fail: RenderGateResult = { version: RENDER_GATE_VERSION, mtime, at: now, verdict: "fail", slots: 0, findings };
  await db
    .updateTable("mock_artifact")
    .set({ inputs: sql`jsonb_set(coalesce(inputs, '{}'::jsonb), '{renderGate}', ${JSON.stringify(fail)}::jsonb)` as never })
    .where("id", "=", artifactId)
    .execute();
  return fail;
}

/**
 * The pre-cache checks for a plan whose stored verdict is a PASS on its current file (the queue's re-gate walk): the fail
 * (stored) or null. No browser, no render.
 */
export async function preCacheFail(artifactId: string): Promise<RenderGateResult | null> {
  const a = await db.selectFrom("mock_artifact").select(["path", "inputs", "lead_id"]).where("id", "=", artifactId).executeTakeFirst();
  if (!a?.path) return null;
  const mtime = await stat(path.resolve(process.cwd(), a.path)).then((s) => Math.floor(s.mtimeMs / 1000)).catch(() => null);
  if (mtime == null) return null;
  return preCacheFailOf(artifactId, a, mtime, new Date().toISOString(), true);
}

/** Bump when the smear measure changes: the plans' stored results (inputs.heroSmear) are measured again. */
export const SMEAR_RULE = 1;
export const SMEAR_MEASURES_PER_RUN = 30;
let smearMeasures = 0;

/**
 * The finding of a plan whose depth cover smears under the motion (null = clean, no depth cover, or not measured yet).
 * The result is stored on the plan (inputs.heroSmear: the map file, the rule, the reason), so a later process reads it.
 */
async function depthSmearFinding(artifactId: string, leadId: string | null, inputs: unknown, budgeted: boolean): Promise<RenderFinding | null> {
  const i = inputs as { siteData?: { heroDepth?: { source?: unknown; depth?: unknown } }; heroSmear?: { map?: string; rule?: number; why?: string | null } } | null;
  const hd = i?.siteData?.heroDepth;
  if (!hd || typeof hd.source !== "string" || typeof hd.depth !== "string") return null;
  let why: string | null | undefined;
  if (i?.heroSmear?.map === hd.depth && i.heroSmear.rule === SMEAR_RULE) {
    why = i.heroSmear.why ?? null;
  } else {
    if (budgeted && smearMeasures >= SMEAR_MEASURES_PER_RUN) return null;
    smearMeasures++;
    const { storedDepthSmearWhy } = await import("../generator/depthArm.js");
    why = await storedDepthSmearWhy(leadId, hd);
    if (why === undefined) return null; // not measurable now (photo or map unreadable): nothing stored, tried again later
    const mark = { map: hd.depth, rule: SMEAR_RULE, why };
    await db
      .updateTable("mock_artifact")
      .set({ inputs: sql`jsonb_set(coalesce(inputs, '{}'::jsonb), '{heroSmear}', ${JSON.stringify(mark)}::jsonb)` as never })
      .where("id", "=", artifactId)
      .execute();
  }
  return why ? { code: "subject", detail: `nyitókép: ${why} — ez a kép térhatással nem nyithat`, url: hd.source } : null;
}

/** The template a stored plan was rendered with (inputs.recipe.template, older rows inputs.template). */
export function planTemplateOf(inputs: unknown): string | null {
  const i = (inputs ?? {}) as { recipe?: { template?: unknown }; template?: unknown };
  const t = i.recipe?.template ?? i.template;
  return typeof t === "string" ? t : null;
}

/** The head of renderGateReason: the send gate's mail note reads „e-mail nem ment: <head> …” (chainSupply.SEND_GATE_FAIL_PREFIX). */
export const RENDER_GATE_REASON_HEAD = "a renderelt mock elbukott a minőségkapun:";

/** One-line Hungarian reason for the send log / dispatch note. */
export function renderGateReason(r: RenderGateResult): string {
  const head = r.findings.slice(0, 4).map((f) => f.detail).join(" · ");
  const more = r.findings.length > 4 ? ` (+${r.findings.length - 4})` : "";
  return `${RENDER_GATE_REASON_HEAD} ${head}${more} — újragenerálandó, így nem mehet ki`;
}
