// HOW INVITING IS AN OWN PHOTO AS THE OPENING? (javító kolléga, 2026-12-02 — the owner's 24 „Rossz főkép” marks)
//
// The owner: „nem a stílusra vonatkozik, hanem hogy rossz főkép lett kiválasztva. Nagyon gagyi lett a főkép.” The picker
// ranked the lead's own photos by WHAT they show (photoKind.heroScore: the probability mass of „the outside of a house”,
// „a garden with a terrace” …) and kept the portal's first photo within 0.15 of the best. A street facade with a garage
// door, the plain side wall over a lawn, a panel block behind trees, an overgrown corner of the garden all score as
// „outside of a house / garden” — and opened the page while the same lead had a sunny terrace or a flowered garden.
//
// Two local, free measurements over the CLIP ViT-B/32 image embedding the classifier already computes ($0, no API):
//   · DULL — the softmax mass of „dull scene” prompts (a plain wall, a garage door, a street with parked cars, the
//     corner of a building, a tree in front of the building, an empty field …) against „inviting lodging” prompts
//     (heroAppealLabels.json, built with the CLIP text encoder like the other label files). A dull scene never opens.
//   · AESTHETIC — the LAION aesthetic predictor (MIT; a linear head over the normalised ViT-B/32 embedding,
//     heroAppealHead.json): how well-made and attractive the photograph is, on a ~1–10 scale.
// The picker RANKS the photos passing the bar by aesthetic + half the inviting mass (the best one opens the page) — this
// is where the gain is. The bar itself only takes the extremes (a plainly dull scene, a poor photograph): none left → the
// town / base hero ladder. A strict bar (dull 0.3, aesthetic 5.8) scored 17 of 22 on the marked leads but would have
// thrown 69 % of the waiting plans' own heroes to the ladder, mostly fine houses — the extremes-only bar keeps them.
//
// Tuned on the 22 marked leads (an acceptable pick 6 → 13 of 22 with this bar); measured blind on new leads (ADR-0548).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import HEAD from "./heroAppealHead.json" with { type: "json" };
import LABELS from "./heroAppealLabels.json" with { type: "json" };
import { clipImageEmbedding, photoKindAvailable } from "./photoKind.js";

/**
 * A dull-scene mass at or above this is no opening. Measured 12-02 on 147 heroes of waiting plans: at 0.3 a third of them
 * (45) fell, most of them fine sunny houses; from 0.8 up only the plainly dull ones (a lawn by a garage side, a fence and a
 * gate, a reception door) — the marked heroes sat at 0.98–1.00 (a street facade, a wall over a lawn, a panel block).
 */
export const APPEAL_DULL_MAX = 0.8;
/**
 * An aesthetic score under this is no opening. The waiting heroes: median 5.59, 10th percentile 4.84 — the fine plain
 * houses sit at 4.7–5.1, so the floor only takes the clearly poor ones (a collage 3.1, a dark night jacuzzi 3.4).
 */
export const APPEAL_AES_MIN = 4.5;
/** The inviting mass's weight in the rank (aesthetic + WOW_WEIGHT × wow). */
export const APPEAL_WOW_WEIGHT = 0.5;
/** Bump when the rule or the label set changes: the per-URL cache is keyed by it. */
export const APPEAL_RULES = 3;

export interface HeroAppeal {
  /** LAION aesthetic score (~1–10). */
  readonly aes: number;
  /** Softmax mass of the „inviting lodging” prompts. */
  readonly wow: number;
  /** Softmax mass of the „dull scene” prompts. */
  readonly dull: number;
  /** The best-matching prompt (for the operator log). */
  readonly top: string;
}

const L = (LABELS as unknown as { labels: { label: string; kind: "wow" | "room" | "dull"; embed: readonly number[] }[] }).labels;
const W = (HEAD as unknown as { w: readonly number[]; b: number }).w;
const B = (HEAD as unknown as { w: readonly number[]; b: number }).b;

/** The appeal of one CLIP image embedding (unnormalised, as clipImageEmbedding gives it). Pure. */
export function appealOfEmbedding(emb: ArrayLike<number>): HeroAppeal {
  let n = 0;
  for (let i = 0; i < emb.length; i++) n += emb[i]! * emb[i]!;
  n = Math.sqrt(n) || 1;
  let aes = B;
  for (let i = 0; i < W.length; i++) aes += W[i]! * ((emb[i] ?? 0) / n);
  const logits = L.map((l) => {
    let s = 0;
    for (let i = 0; i < l.embed.length; i++) s += l.embed[i]! * ((emb[i] ?? 0) / n);
    return 100 * s;
  });
  const m = Math.max(...logits);
  const ex = logits.map((x) => Math.exp(x - m));
  const z = ex.reduce((a, b) => a + b, 0);
  const mass = (k: string): number => L.reduce((a, l, i) => a + (l.kind === k ? ex[i]! / z : 0), 0);
  return { aes: +aes.toFixed(3), wow: +mass("wow").toFixed(3), dull: +mass("dull").toFixed(3), top: L[logits.indexOf(m)]!.label };
}

/** Why the photo is too dull / unattractive to open the page (Hungarian, operator-facing), or null. Pure. */
export function appealWhy(a: HeroAppeal | null): string | null {
  if (!a) return null;
  if (a.dull >= APPEAL_DULL_MAX) return `gagyi, semmitmondó látvány (${a.top}; ${a.dull.toFixed(2)} ≥ ${APPEAL_DULL_MAX})`;
  if (a.aes < APPEAL_AES_MIN) return `kevéssé vonzó fotó (esztétika ${a.aes.toFixed(2)} < ${APPEAL_AES_MIN})`;
  return null;
}

/** The rank of a photo among the opening candidates (higher = opens the page first). Pure. */
export function appealRank(a: HeroAppeal): number {
  return a.aes + APPEAL_WOW_WEIGHT * a.wow;
}

/** The appeal of image bytes; null when the model is missing or the bytes are not an image. */
export async function appealOfBuffer(buf: Buffer): Promise<HeroAppeal | null> {
  const emb = await clipImageEmbedding(buf).catch(() => null);
  return emb ? appealOfEmbedding(emb) : null;
}

const CACHE_DIR = path.resolve(process.cwd(), "sites/_outreach-shots/_appeal");
let key: string | null = null;
function cacheFile(url: string): string {
  key ??= createHash("sha256").update(JSON.stringify(LABELS)).update(JSON.stringify(HEAD)).update(`appeal-v${APPEAL_RULES}`).digest("hex").slice(0, 12);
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

/** The appeal of the photo at `url`, cached per URL; null = no claim (no model, unreadable picture). */
export async function heroAppeal(url: string, bytes?: Buffer): Promise<HeroAppeal | null> {
  if (!photoKindAvailable()) return null;
  const cf = cacheFile(url);
  try {
    if (existsSync(cf)) return JSON.parse(readFileSync(cf, "utf8")) as HeroAppeal;
  } catch {
    // measured fresh below
  }
  const buf = bytes ?? (await bytesOf(url));
  if (!buf) return null;
  const a = await appealOfBuffer(buf);
  if (a) {
    try {
      mkdirSync(CACHE_DIR, { recursive: true });
      writeFileSync(cf, JSON.stringify(a));
    } catch {
      // no cache, the measurement stands
    }
  }
  return a;
}
