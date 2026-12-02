// THE OWN PHOTO'S OPENING RULE, WHOLE (owner on /jovahagyas 12-01, coordinator cit96bd8170 — Hostel Cool: a dark facade
// strip seen from below; Postira: the empty sky of a portrait sunset; Arbanasic: a cable across the view; Tino Pučišća:
// the side of a house with the washing out; ADR-0534).
//
// One async rule the generator (photoCurate, townHero), the waiting-plan look (mockRefresh.markWeakHeroPlans) and the
// render gate read: the bar on the classifier's verdict (photoKind.ownHeroBarWhy — outside, bright, sharp) and then the
// picture as the guest sees it: not hazy / flat (hazyHeroWhy, 12-02), not a dull scene or an unattractive photograph
// (heroAppeal.appealWhy, 12-02 — the owner's „nagyon gagyi lett a főkép”), and in the three hero views (heroRegions.barrenHeroWhy,
// subject "own": a portrait strip, a scene flaw, a cable, bare rock). The verdict of the second part is cached per URL (the bytes behind a URL do not change
// for our sources; the regions cache is by bytes anyway).
import { createHash } from "node:crypto";
import sharp from "sharp";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { barrenHeroWhy, FRAME_MIN, ROCK_MAX, SCENE_FLAW_MIN, WIRE_MIN, WIRE_TOP } from "./heroRegions.js";
import { ownHeroBarWhy, photoKindAvailable, type PhotoKind } from "./photoKind.js";
import { APPEAL_RULES, appealOfBuffer, appealWhy } from "./heroAppeal.js";
import LABELS from "./heroSceneLabels.json" with { type: "json" };

const CACHE_DIR = path.resolve(process.cwd(), "sites/_outreach-shots/_regions");
/**
 * Bump when the own-photo view rule changes: older cached verdicts are measured again. 2 = + the hazy / flat picture;
 * 3 = + the dull scene / unattractive photograph (heroAppeal).
 */
export const OWN_HERO_VIEW_RULES = 3;

/**
 * THE HAZY, FLAT PICTURE (owner's „Hibás” mark on /jovahagyas 12-02, „Rossz főkép: homályos, sötét” — a 2006 telephoto of
 * the forest from the lodging's „környék” page: bright enough (luma 147) and „sharp” by the Laplacian (343, the foliage), yet
 * a veil of haze over everything). What the eye reads as dull is that even the MOST contrasted parts of the picture are soft:
 * the 90th percentile of the 16 px block standard deviations (greyscale, 512 px) — `lc90`. Measured 12-02 on 577 own heroes
 * of waiting plans: median 47, 1st percentile 24; below 25 every picture was a dull, veiled shot (a hazy river, a misted
 * sunset, soft trees, flat rooms), a crisp sunny sea view sat at 28. The marked photo: 18.9.
 */
export const HAZE_LC90_MIN = 25;
const HAZE_BLOCK = 16;

/** The 90th percentile of the 16 px block standard deviations of the greyscale picture at 512 px (null: unreadable). */
export async function topLocalContrast(buf: Buffer): Promise<number | null> {
  try {
    const g = await sharp(buf).rotate().greyscale().resize(512, 512, { fit: "inside" }).raw().toBuffer({ resolveWithObject: true });
    const { width: w, height: h } = g.info;
    const d = g.data;
    const stds: number[] = [];
    for (let by = 0; by + HAZE_BLOCK <= h; by += HAZE_BLOCK) {
      for (let bx = 0; bx + HAZE_BLOCK <= w; bx += HAZE_BLOCK) {
        let s = 0;
        let s2 = 0;
        for (let y = by; y < by + HAZE_BLOCK; y++) {
          for (let x = bx; x < bx + HAZE_BLOCK; x++) {
            const v = d[y * w + x]!;
            s += v;
            s2 += v * v;
          }
        }
        const n = HAZE_BLOCK * HAZE_BLOCK;
        const m = s / n;
        stds.push(Math.sqrt(Math.max(0, s2 / n - m * m)));
      }
    }
    if (!stds.length) return null;
    stds.sort((a, b) => a - b);
    return stds[Math.floor(0.9 * (stds.length - 1))]!;
  } catch {
    return null;
  }
}

/** Why the picture is too hazy / flat to open the page (Hungarian, operator-facing), or null. */
export async function hazyHeroWhy(buf: Buffer): Promise<string | null> {
  const lc = await topLocalContrast(buf);
  return lc != null && lc < HAZE_LC90_MIN ? `fátyolos, lapos kép (helyi kontraszt ${lc.toFixed(1)} < ${HAZE_LC90_MIN})` : null;
}
let key: string | null = null;
function cacheFile(url: string): string {
  key ??= createHash("sha256").update(JSON.stringify(LABELS)).update(`own-view-v${OWN_HERO_VIEW_RULES}|a${APPEAL_RULES}|${HAZE_LC90_MIN}|${FRAME_MIN}|${SCENE_FLAW_MIN}|${WIRE_MIN}|${WIRE_TOP}|${ROCK_MAX}`).digest("hex").slice(0, 12);
  return path.join(CACHE_DIR, `url-${createHash("sha256").update(url).digest("hex").slice(0, 32)}-${key}.json`);
}

async function bytesOf(url: string): Promise<Buffer | null> {
  try {
    const r = await fetch(url, { headers: { "User-Agent": "citoviso-scraper/0.1 (+https://github.com/olaszferenc/citoviso)" }, signal: AbortSignal.timeout(20_000) });
    return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

/**
 * Why the picture at `url` may NOT open the page as the lodging's own photo, as the guest sees it in the hero views; null
 * = it may (or no claim: the model is missing, the picture unreadable — the caller's other rules stand). Cached per URL.
 */
export async function ownHeroViewWhy(url: string, bytes?: Buffer): Promise<string | null> {
  const cf = cacheFile(url);
  try {
    if (existsSync(cf)) return (JSON.parse(readFileSync(cf, "utf8")) as { why: string | null }).why;
  } catch {
    // measured fresh below
  }
  const buf = bytes ?? (await bytesOf(url));
  if (!buf) return null;
  // the haze first (local, no model needed), then the appeal (one CLIP embedding), then the views
  const why = (await hazyHeroWhy(buf)) ?? appealWhy(await appealOfBuffer(buf)) ?? (await barrenHeroWhy(buf, "own").catch(() => undefined));
  if (why === undefined) return null;
  // no model → barrenHeroWhy says null without measuring: cache only a real measurement (a verdict, or a pass with the model)
  if (why !== null || photoKindAvailable()) {
    try {
      mkdirSync(CACHE_DIR, { recursive: true });
      writeFileSync(cf, JSON.stringify({ why }));
    } catch {
      // no cache, the verdict stands
    }
  }
  return why;
}

/** The whole own-photo opening rule: the classifier's bar first (cheap, sync), then the views. Null = it may open the page. */
export async function ownHeroWhy(url: string, v: PhotoKind | null, bytes?: Buffer): Promise<string | null> {
  const bar = ownHeroBarWhy(v);
  if (bar) return bar;
  return ownHeroViewWhy(url, bytes);
}
