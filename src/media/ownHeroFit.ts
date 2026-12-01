// THE OWN PHOTO'S OPENING RULE, WHOLE (owner on /jovahagyas 12-01, coordinator cit96bd8170 — Hostel Cool: a dark facade
// strip seen from below; Postira: the empty sky of a portrait sunset; Arbanasic: a cable across the view; Tino Pučišća:
// the side of a house with the washing out; ADR-XXXX).
//
// One async rule the generator (photoCurate, townHero), the waiting-plan look (mockRefresh.markWeakHeroPlans) and the
// render gate read: the bar on the classifier's verdict (photoKind.ownHeroBarWhy — outside, bright, sharp) and then the
// picture as the guest sees it in the three hero views (heroRegions.barrenHeroWhy, subject "own": a portrait strip, a
// scene flaw, a cable, bare rock). The verdict of the second part is cached per URL (the bytes behind a URL do not change
// for our sources; the regions cache is by bytes anyway).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { barrenHeroWhy, FRAME_MIN, ROCK_MAX, SCENE_FLAW_MIN, WIRE_MIN, WIRE_TOP } from "./heroRegions.js";
import { ownHeroBarWhy, photoKindAvailable, type PhotoKind } from "./photoKind.js";
import LABELS from "./heroSceneLabels.json" with { type: "json" };

const CACHE_DIR = path.resolve(process.cwd(), "sites/_outreach-shots/_regions");
/** Bump when the own-photo view rule changes: older cached verdicts are measured again. */
export const OWN_HERO_VIEW_RULES = 1;
let key: string | null = null;
function cacheFile(url: string): string {
  key ??= createHash("sha256").update(JSON.stringify(LABELS)).update(`own-view-v${OWN_HERO_VIEW_RULES}|${FRAME_MIN}|${SCENE_FLAW_MIN}|${WIRE_MIN}|${WIRE_TOP}|${ROCK_MAX}`).digest("hex").slice(0, 12);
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
  const why = await barrenHeroWhy(buf, "own").catch(() => undefined);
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
