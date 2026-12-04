// THE DEPTH-HERO ARM of a new mock (ADR-0472, owner 2026-11-23: "először csak kísérlet"; since
// ADR-0476, 2026-11-24, after the live test: „mindenki kapja meg” — config.depthHero "all" is the
// default, every lead is in the depth arm and the coin only decides in "experiment" mode).
//
// WHY AT GENERATION, NOT AT SEND. The outreach experiment layer (outreach/experiment.ts) assigns
// its variants when the letter leaves — but the mock HTML is rendered, curator-approved and frozen
// long before that (and once a prospect points at it, it is never re-rendered). So the arm is
// decided HERE, deterministically from the lead id: a re-generation (curator round, re-copy,
// template swap) lands in the same arm, and the file always matches the arm it is counted in.
//
// THE ARMS (stored as inputs.heroDepthArm):
//   'depth'      — the cover moves: siteData.heroDepth is set (the map exists and is usable)
//   'control'    — the lead's coin said no (only in "experiment" mode): rendered exactly as before
//   'skip:<why>' — the coin said yes but the cover cannot carry it ('small', 'paid', 'fetch',
//                  'compute', 'no-model', 'template', 'no-photo', 'smear'). Rendered as before and
//                  EXCLUDED from the comparison: counting it as control would bias the control arm
//                  towards small / Places covers. Since 11-29 the render gate FAILS a still hero on a
//                  DEPTH_TEMPLATES plan (mockRenderGate depthTemplate): the retry puts the next picture first.
//   (absent)     — the switch (config.depthHero) is "off".
//
// THE TEXTURE URL. `img` is the mock's own photo route, RELATIVE (`/configure/<artifact>/photo/<h>`):
// that prefix reaches the console on every host the lead may open the page on (cold-lane host,
// preview host), so WebGL reads a same-origin image. The route serves only this artifact's stored
// photo sources and applies the curators' manual rotation — the map is computed from those exact
// bytes, so photo and map always line up.

import { config } from "../config.js";
import { fetchPhoto } from "../console/photoProxy.js";
import { DEPTH_DIR, depthMapUrl, ensureDepthMap, type DepthSkip } from "../media/depthMap.js";
import { cachedDepthSmearWhy } from "../media/depthSmear.js";
import type { SiteData } from "../engine/recipe.js";
import { renderedHeroUrl } from "../engine/render.js";
import { STOCK_PREFIX, stockUrl } from "../engine/stock.js";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { seedOf } from "../outreach/experiment.js";
import { leadPhotoRotations, photoSourceHash, rotatedPhoto } from "./photoTransport.js";

/** The templates whose hero carries the depth layer (ADR-0423's three outreach templates). */
export const DEPTH_TEMPLATES: ReadonlySet<string> = new Set(["parallax", "gate-opening", "wordmark-grow"]);

export type DepthArm = "depth" | "control" | `skip:${DepthSkip | "no-model" | "template" | "no-photo" | "smear"}`;

/** The lead's coin: half the leads, stable across re-generations. Salted so it is independent of
 *  any other seedOf(leadId) split in the house. */
export function depthCoin(leadId: string): boolean {
  return seedOf(`depth-hero:${leadId}`) % 2 === 0;
}

/** The relative, same-origin texture URL of a mock photo (the ADR-0341 route). */
export function mockTextureUrl(artifactId: string, source: string): string {
  return `/configure/${artifactId}/photo/${photoSourceHash(source)}`;
}

/**
 * Decide the arm and, for the depth arm, attach `heroDepth`. Never throws: any failure falls back
 * to the unchanged siteData (a mock must never fail because of the moving cover).
 */
export async function withDepthArm(
  siteData: SiteData,
  o: { readonly leadId: string; readonly artifactId: string; readonly template: string | undefined },
): Promise<{ siteData: SiteData; arm: DepthArm | null }> {
  if (config.depthHero === "off") return { siteData, arm: null };
  if (config.depthHero === "experiment" && !depthCoin(o.leadId)) return { siteData, arm: "control" };
  if (!o.template || !DEPTH_TEMPLATES.has(o.template)) return { siteData, arm: "skip:template" };
  // The picture the page ACTUALLY opens on (engine/render.renderedHeroUrl — the town's picture on a town page, the own
  // hero otherwise), never photos[0] alone: 11-29 the approval page had 257 town-picture plans opening still („no-photo”).
  const first = renderedHeroUrl(siteData);
  if (!first) return { siteData, arm: "skip:no-photo" };
  try {
    const rotations = await leadPhotoRotations(o.leadId);
    const bytesOf = async (url: string, turnOf: string): Promise<Buffer | null> => {
      // the base hero (stock.stockBaseHero, ADR-0519): the library's own file on disk
      if (stockUrl(url)) return readFile(path.resolve(process.cwd(), "public", url.slice(url.indexOf(STOCK_PREFIX) + 1))).catch(() => null);
      const got = await fetchPhoto(url);
      if (!got.ok || !got.body) return null;
      const turn = rotations.get(turnOf);
      return turn ? rotatedPhoto(got.body, turn) : got.body;
    };
    const mapOf = (url: string, turnOf: string) => ensureDepthMap(url, () => bytesOf(url, turnOf));
    let hero = first;
    let result = await mapOf(hero, first);
    // A PLACES CDN HERO ASKED SMALL (11-29: a 16:9 Places photo at =w1200 is 1200×675 — under the 700 px floor): the same
    // photo at =w2048 from the same CDN, free of charge; the hero takes the larger address (lh3Upsized).
    const big = result && !result.ok && result.skip === "small" ? lh3Upsized(first) : null;
    if (big) {
      const again = await mapOf(big, first);
      if (again?.ok) {
        hero = big;
        result = again;
        siteData = { ...siteData, photos: siteData.photos.map((p) => (p.url === first ? { ...p, url: big } : p)) };
      }
    }
    if (!result) return { siteData, arm: "skip:no-model" };
    if (!result.ok) return { siteData, arm: `skip:${result.skip}` };
    // MOTION SMEAR (owner 12-04, media/depthSmear): a cover that melts under the motion gets no depth layer; on a depth
    // template the render gate's still-hero rule then names this picture, and the chain's retry takes the next one.
    const map = result.map;
    const smear = await cachedDepthSmearWhy(map.file, async () => {
      const [photo, depth] = await Promise.all([bytesOf(hero, first), readFile(path.join(DEPTH_DIR, map.file)).catch(() => null)]);
      return photo && depth ? { photo, depth } : null;
    });
    if (smear) {
      console.warn(`  ⚠️ térhatás-ág: ${smear} — a borítókép térhatás nélkül marad (${hero})`); // i18n-exempt: operator log
      return { siteData, arm: "skip:smear" };
    }
    return {
      // the base hero's texture is the library file itself (same origin as the page, like a tenant upload)
      siteData: { ...siteData, heroDepth: { source: hero, img: stockUrl(hero) ? hero : mockTextureUrl(o.artifactId, hero), depth: depthMapUrl(result.map.file) } },
      arm: "depth",
    };
  } catch (e) {
    console.warn(`  ⚠️ térhatás-ág: hiba, a mock térhatás nélkül készül (${e instanceof Error ? e.message : String(e)})`); // i18n-exempt: operator log
    return { siteData, arm: "skip:compute" };
  }
}

/** The width a Places CDN hero is asked at when its own size is under the depth floor (free: the CDN resizes). */
export const LH3_HERO_WIDTH = 2048;
/**
 * The same Google-hosted photo at LH3_HERO_WIDTH (lh3.googleusercontent.com/…=w1200 or =s4800-w1200 → …=w2048), or null
 * when the URL carries no size suffix or is already that wide. No key, no billing: the CDN serves every size.
 */
export function lh3Upsized(url: string): string | null {
  const m = /^(https:\/\/lh3\.googleusercontent\.com\/[^"'\s=]+)=(?:s\d+-)?w(\d+)$/.exec(url);
  if (!m || Number(m[2]) >= LH3_HERO_WIDTH) return null;
  return `${m[1]}=w${LH3_HERO_WIDTH}`;
}

/**
 * MOTION SMEAR OF A STORED PLAN (owner 12-04, render gate): the reason the plan's depth cover (inputs.siteData.heroDepth)
 * melts under the motion, null when clean or without a depth cover, undefined when not measurable now. The photo bytes come the way the arm
 * took them (the library file on disk, else the photo proxy with the lead's rotation); the map from DEPTH_DIR.
 */
export async function storedDepthSmearWhy(leadId: string | null, heroDepth: { source?: unknown; depth?: unknown } | null | undefined): Promise<string | null | undefined> {
  const source = typeof heroDepth?.source === "string" ? heroDepth.source : null;
  const file = typeof heroDepth?.depth === "string" ? /\/configure\/depth\/([0-9a-f]{24}\.png)$/i.exec(heroDepth.depth)?.[1] : undefined;
  if (!source || !file) return null;
  return cachedDepthSmearWhy(file, async () => {
    const depth = await readFile(path.join(DEPTH_DIR, file)).catch(() => null);
    if (!depth) return null;
    let photo: Buffer | null;
    if (stockUrl(source)) {
      photo = await readFile(path.resolve(process.cwd(), "public", source.slice(source.indexOf(STOCK_PREFIX) + 1))).catch(() => null);
    } else {
      const got = await fetchPhoto(source);
      const turn = got.ok && got.body ? (await leadPhotoRotations(leadId)).get(source) : undefined;
      photo = got.ok && got.body ? (turn ? await rotatedPhoto(got.body, turn) : got.body) : null;
    }
    return photo ? { photo, depth } : null;
  });
}
