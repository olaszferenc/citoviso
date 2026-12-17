// THE HERO CROP of a town picture — what the guest actually sees of it on the page (brief hr-telepuleskep-minoseg, 2026-11-29).
//
// The owner on /jovahagyas (La Stella · Makarska, Névből növő): „egy óriási sziklatömb az, ami a javasolt hero”. The picked
// file was a good harbour view (the judge saw the whole picture: „kikötő, pálmák, városkép és a Biokovo”), but every hero
// template covers its box from a fixed point — 50 % across, 35 % down, the upper third where a LODGING stands — and the
// box is far wider (desktop ≈ 2.4 : 1) or far narrower (phone ≈ 0.46 : 1) than the picture. A waterfront under a mountain
// then shows the mountain: the town, the harbour and the sea fall under the fold and the title's dark veil.
//
// So, for a TOWN hero (country-agnostic, $0, local):
//   · `heroCropRect` — the visible part of a picture in a hero box, the CSS `object-fit: cover` + `object-position` maths
//     (the Névből növő photo box is 118 % tall with 9 % above the frame — its own parallax room);
//   · `HERO_VIEWS` — the two extremes the templates show a hero in: the WIDE desktop band of the Névből növő hero and the
//     full-height PHONE screen of the Kapunyitás / Parallax hero; every other box lies between them;
//   · `heroFocus` — the focus point (object-position x / y, 0–100) whose two crops show the most PLACE (CLIP town mass, a
//     frame filled with the place, not empty sky; local model, one embedding per tried window); the page then covers from
//     that point (--cit-hero-fx / --cit-hero-fy), so the judged crop is the shown crop;
//   · `heroCrops` — the two crops at that focus: the final judge (townJudge.ts) rules on THESE, not on the whole file;
//   · `framedPicture` — a picture with a passe-partout / scanned border (a uniform band along its edges), never a hero.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { clipCodeKey, clipImageEmbedding } from "./photoKind.js";
import { scoreTownEmbedding, type TownScores, type TownTier } from "./townPick.js";

/** One hero box: its CSS size and how much taller the photo box is than the frame (`over`, the rest split by `inset`). */
export interface HeroView {
  readonly key: "wide" | "phone";
  readonly w: number;
  readonly h: number;
  readonly over: number;
  readonly inset: number;
}

/** The two extremes (desktop Névből növő band 1440 × 66 vh of 900; phone 390 × 844 full-screen hero). */
export const HERO_VIEWS: readonly HeroView[] = [
  { key: "wide", w: 1440, h: 594, over: 1.18, inset: 0.09 },
  { key: "phone", w: 390, h: 844, over: 1, inset: 0 },
];

/**
 * The full desktop SCREEN a full-bleed hero covers (Parallax / Kapunyitás at 1280 × 800, ~1.6 : 1): nearly the whole
 * picture. Brief hero-kopar-szikla-vis (2026-12-01, Makarska: „még mindig egy hegy, és egy pici része a településből”):
 * the two extremes above never showed it — the wide band cut the harbour, the phone strip a corner, while the desktop
 * screen showed the mountain face over a town strip under the title. Judged as the third crop.
 */
export const SCREEN_VIEW: HeroView = { key: "wide", w: 1280, h: 800, over: 1, inset: 0 };

/** The templates' default vertical focus (the upper third — where a lodging stands). */
export const DEFAULT_FOCUS_Y = 35;

export interface CropRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The visible part (image pixels) of an `iw × ih` picture in a hero box, covered from `fx` / `fy` (0–100, the CSS
 * object-position percentages). Pure.
 */
export function heroCropRect(iw: number, ih: number, v: HeroView, fx = 50, fy = DEFAULT_FOCUS_Y): CropRect {
  const boxH = v.over * v.h;
  const s = Math.max(v.w / iw, boxH / ih);
  const ox = (v.w - iw * s) * (fx / 100);
  const oy = (boxH - ih * s) * (fy / 100);
  const width = Math.min(iw, Math.round(v.w / s));
  const height = Math.min(ih, Math.round(v.h / s));
  const left = Math.max(0, Math.min(iw - width, Math.round(-ox / s)));
  const top = Math.max(0, Math.min(ih - height, Math.round((v.inset * v.h - oy) / s)));
  return { left, top, width, height };
}

/** The crop of `buf` in view `v` from focus (fx, fy), as a JPEG at most `maxW` wide. */
export async function cropAt(buf: Buffer, v: HeroView, fx: number, fy: number, maxW = 768): Promise<Buffer> {
  const img = sharp(buf, { failOn: "none" }).rotate();
  const m = await img.metadata();
  const portrait = (m.orientation ?? 1) >= 5;
  const iw = (portrait ? m.height : m.width) ?? 0;
  const ih = (portrait ? m.width : m.height) ?? 0;
  if (!iw || !ih) throw new Error("no size");
  const r = heroCropRect(iw, ih, v, fx, fy);
  return sharp(buf, { failOn: "none" }).rotate().extract(r).resize({ width: Math.min(maxW, r.width) }).jpeg({ quality: 85 }).toBuffer();
}

export interface HeroFocus {
  /** object-position x (0–100). */
  readonly fx: number;
  /** object-position y (0–100). */
  readonly fy: number;
  /** How much PLACE the two crops show at that focus (the mean window score, see windowScore). */
  readonly score: number;
}

/**
 * How much of the PLACE a crop shows (CLIP, one embedding): the town's own mass (for a town picture — a landscape counts
 * half; for a landscape-of-the-area or a region picture the landscape counts fully), a frame filled with the place rather
 * than empty sky, never a forbidden subject. Pure over the scores.
 */
export function windowScore(s: TownScores, tier: TownTier): number {
  const subject = tier === "town" ? s.town + 0.5 * s.land : s.land + 0.5 * s.town;
  return subject + 0.3 * (s.x.skyfill ?? 1) + 0.2 * (s.x.view ?? 1) - s.bad;
}

/** The vertical focus points tried (object-position y). The default comes first: it wins a tie. */
const FY_TRY = [DEFAULT_FOCUS_Y, 0, 20, 50, 65, 80, 100];
/** The horizontal focus points tried for the phone crop (object-position x). */
const FX_TRY = [50, 0, 20, 35, 65, 80, 100];
/** A new focus must beat the default by this much — the crop does not wander on a near tie. */
const FOCUS_MARGIN = 0.04;

const embedScore = async (crop: Buffer, tier: TownTier): Promise<number | null> => {
  const emb = await clipImageEmbedding(crop);
  return emb ? windowScore(scoreTownEmbedding(emb), tier) : null;
};

/**
 * The focus point whose crops show the most place: first the vertical one on the WIDE crop (a wide picture's phone crop
 * moves sideways, its wide crop up and down), then the horizontal one on the PHONE crop at that height. ~14 CLIP runs.
 * Null = the model is missing or the picture unreadable (the caller keeps the template's default).
 */
export async function heroFocus(buf: Buffer, tier: TownTier): Promise<HeroFocus | null> {
  const cf = focusCacheFile(buf, tier);
  if (cf) {
    try {
      return JSON.parse(readFileSync(cf, "utf8")) as HeroFocus;
    } catch {
      // measured fresh below
    }
  }
  const f = await measureFocus(buf, tier);
  if (f && cf) {
    try {
      mkdirSync(FOCUS_CACHE_DIR, { recursive: true });
      writeFileSync(cf, JSON.stringify(f));
    } catch {
      // no cache, the focus stands
    }
  }
  return f;
}

// FOCUS CACHE BY BYTES (12-17, telepkép — measured on Moura: the focus search was 2/3 of the judge stage, ~21 s a candidate
// under load, and a town the hard cap killed measured every candidate again next run): the focus is a pure function of the
// bytes, the tier, this file, the town labels and scoring (townPick.ts + townPickLabels.json) and the CLIP model / runtime
// (clipCodeKey) — all in the key. Any of them unreadable → no cache, measured fresh.
const FOCUS_CACHE_DIR = path.resolve(process.cwd(), "sites/_outreach-shots/_focus");
let focusKeyMemo: string | null | undefined;
function focusCacheFile(buf: Buffer, tier: TownTier): string | null {
  if (focusKeyMemo === undefined) {
    try {
      const here = fileURLToPath(import.meta.url);
      const ck = clipCodeKey();
      const h = createHash("sha256").update(ck ?? "");
      for (const f of [here, path.join(path.dirname(here), "townPick.ts"), path.join(path.dirname(here), "townPickLabels.json")]) h.update(readFileSync(f)).update("\0");
      focusKeyMemo = ck ? h.digest("hex").slice(0, 16) : null;
    } catch {
      focusKeyMemo = null;
    }
  }
  return focusKeyMemo ? path.join(FOCUS_CACHE_DIR, `${createHash("sha256").update(buf).digest("hex").slice(0, 32)}-${tier}-${focusKeyMemo}.json`) : null;
}

async function measureFocus(buf: Buffer, tier: TownTier): Promise<HeroFocus | null> {
  const wide = HERO_VIEWS[0]!;
  const phone = HERO_VIEWS[1]!;
  const best = async (tries: readonly number[], at: (p: number) => Promise<Buffer>): Promise<{ p: number; s: number } | null> => {
    let top: { p: number; s: number } | null = null;
    let base: number | null = null;
    const seen = new Set<string>();
    for (const p of tries) {
      let crop: Buffer;
      try {
        crop = await at(p);
      } catch {
        return null;
      }
      // a crop that does not move (the picture already fits that way) is not tried twice
      const key = (await sharp(crop).resize(8, 8, { fit: "fill" }).greyscale().raw().toBuffer()).toString("hex");
      if (seen.has(key)) continue;
      seen.add(key);
      const s = await embedScore(crop, tier);
      if (s === null) return null;
      if (base === null) base = s;
      if (!top || s > top.s) top = { p, s };
    }
    if (!top || base === null) return null;
    return top.s >= base + FOCUS_MARGIN ? top : { p: tries[0]!, s: base };
  };
  const y = await best(FY_TRY, (p) => cropAt(buf, wide, 50, p, 448));
  if (!y) return null;
  const x = await best(FX_TRY, (p) => cropAt(buf, phone, p, y.p, 448));
  if (!x) return null;
  return { fx: x.p, fy: y.p, score: +((x.s + y.s) / 2).toFixed(3) };
}

/** An alternative focus must move the wide crop at least this far (object-position y) from the refused one. */
export const ALT_FOCUS_MIN_DY = 30;

/**
 * THE CROP AS A CANDIDATE VARIANT (coordinator 12-06: „ha a teljes kép kiváló, de a vágatot az előtér uralja, próbáljon más
 * vágást, mielőtt elveti”): the best focus point whose wide crop lies at least ALT_FOCUS_MIN_DY away from the refused one
 * (`avoid`), then the phone crop's horizontal point at that height — the same place score as heroFocus. Null = no other
 * crop moves the frame (the picture already fits), or the model is missing.
 */
export async function heroFocusAlternative(buf: Buffer, tier: TownTier, avoid: { fx: number; fy: number }): Promise<HeroFocus | null> {
  const wide = HERO_VIEWS[0]!;
  const phone = HERO_VIEWS[1]!;
  let top: { p: number; s: number } | null = null;
  const seen = new Set<string>();
  const avoidKey = (await sharp(await cropAt(buf, wide, 50, avoid.fy, 448)).resize(8, 8, { fit: "fill" }).greyscale().raw().toBuffer()).toString("hex");
  seen.add(avoidKey);
  for (const p of FY_TRY) {
    if (Math.abs(p - avoid.fy) < ALT_FOCUS_MIN_DY) continue;
    const crop = await cropAt(buf, wide, 50, p, 448).catch(() => null);
    if (!crop) return null;
    const key = (await sharp(crop).resize(8, 8, { fit: "fill" }).greyscale().raw().toBuffer()).toString("hex");
    if (seen.has(key)) continue;
    seen.add(key);
    const s = await embedScore(crop, tier);
    if (s === null) return null;
    if (!top || s > top.s) top = { p, s };
  }
  if (!top) return null;
  let x: { p: number; s: number } | null = null;
  for (const p of FX_TRY) {
    const crop = await cropAt(buf, phone, p, top.p, 448).catch(() => null);
    if (!crop) return null;
    const s = await embedScore(crop, tier);
    if (s === null) return null;
    if (!x || s > x.s + (p === FX_TRY[0] ? 0 : FOCUS_MARGIN)) x = x === null || s > x.s + FOCUS_MARGIN ? { p, s } : x;
  }
  return x ? { fx: x.p, fy: top.p, score: +((x.s + top.s) / 2).toFixed(3) } : null;
}

/** Does a judge's „gyenge” reason blame the CROP (the band or phone frame, the foreground) rather than the picture? */
export function cropBlamed(reason: string): boolean {
  return /v[áa]gat|v[áa]g[áa]s|kiv[áa]g|\bs[áa]v|mobil|telefon|el[őo]t[ée]r|crop|foreground/i.test(reason);
}

/** The three crops a guest sees at a focus point (wide desktop band, full desktop screen, phone screen). */
export async function heroCrops(buf: Buffer, fx: number, fy: number): Promise<{ wide: Buffer; screen: Buffer; phone: Buffer }> {
  return {
    wide: await cropAt(buf, HERO_VIEWS[0]!, fx, fy, 768),
    screen: await cropAt(buf, SCREEN_VIEW, fx, fy, 640),
    phone: await cropAt(buf, HERO_VIEWS[1]!, fx, fy, 360),
  };
}

/**
 * A FRAMED picture (a passe-partout, a scanned print's white margin, a black letterbox): on at least two sides a band of
 * ≥ 2 % of the side is one flat colour (low spread across and along the band) and differs from the picture inside.
 * Measured 2026-11-29: „Zavalatica - panoramio.jpg” (a white mount) was the hero of two HR towns. Pure pixel rule, $0.
 */
export async function framedPicture(buf: Buffer): Promise<boolean> {
  try {
    const g = await sharp(buf, { failOn: "none" }).rotate().greyscale().resize(200, 200, { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
    const { width: w, height: h } = g.info;
    const d = g.data;
    const px = (x: number, y: number): number => d[y * w + x]!;
    const band = (cells: (i: number, j: number) => number, len: number, depth: number): { mean: number; sd: number } => {
      let n = 0;
      let sum = 0;
      let sq = 0;
      for (let j = 0; j < depth; j++) {
        for (let i = 0; i < len; i++) {
          const v = cells(i, j);
          n++;
          sum += v;
          sq += v * v;
        }
      }
      const mean = sum / n;
      return { mean, sd: Math.sqrt(Math.max(0, sq / n - mean * mean)) };
    };
    const depth = Math.max(2, Math.round(0.02 * w));
    const inner = 0.12;
    const sides = [
      { edge: band((i, j) => px(i, j), w, depth), in: band((i, j) => px(i, Math.round(h * inner) + j), w, depth) },
      { edge: band((i, j) => px(i, h - 1 - j), w, depth), in: band((i, j) => px(i, h - 1 - Math.round(h * inner) - j), w, depth) },
      { edge: band((i, j) => px(j, i), h, depth), in: band((i, j) => px(Math.round(w * inner) + j, i), h, depth) },
      { edge: band((i, j) => px(w - 1 - j, i), h, depth), in: band((i, j) => px(w - 1 - Math.round(w * inner) - j, i), h, depth) },
    ];
    const flat = sides.filter((s) => s.edge.sd < 6 && (s.edge.mean > 225 || s.edge.mean < 25) && Math.abs(s.edge.mean - s.in.mean) > 18);
    return flat.length >= 2;
  } catch {
    return false;
  }
}
