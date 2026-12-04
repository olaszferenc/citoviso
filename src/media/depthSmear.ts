// MOTION SMEAR of the depth hero (owner 2026-12-04: „Ezt a típusú hírőképet se akarom egyesével visszaküldeni, hogy szar,
// elmosódott a mozgás miatt” — Gabriella Vendégház, a willow's branches against the sky melting into wavy stripes).
//
// WHAT GOES WRONG. The depth hero's shader (engine/depthHero.ts) finds, for each screen point c, the photo point q with
// q = c + off·(d(q) − 0.45) by four fixed-point steps. Where the depth map jumps within less than the motion's own reach
// (thin near things in front of far things: branches, leaves and railings against the sky or the sea, glasses on a table),
// the steps do not settle: neighbouring screen points land alternately on the near and the far layer, and the picture
// breaks into the owner's „hullámos csíkok”. A Laplacian / sharpness ratio does NOT see it (measured 12-04 on 318 live
// covers: 0.94–1.00 for all, the stripes are as sharp as the photo) — the failure is the INSTABILITY, so that is measured.
//
// THE MEASURE. A CPU replica of the shader at the motion's extremes (four phases, desktop 16:9 and mobile 390×844 crop, the
// focus point the page uses by default): the share of frame points where the last step still changes the colour by more than
// UNSTABLE_STEP. Measured 12-04 on the 318 depth covers live then (175 of them on the owner's page), by eye on the simulated
// frames: the owner's sample 0.138 (the library willow, landscape-balaton-15227988), a balcony railing 0.107, a railing with
// wine glasses 0.098 — all three visibly melted; 0.062 (beer glasses torn, a bottle doubled) and 0.066 (ghosted balusters)
// weak; 0.052 and below (a birch before a house, vine leaves) clean. SMEAR_MAX sits between.
//
// WHERE IT RUNS (one rule, three places): the depth arm (generator/depthArm — a smeared cover does not get the depth layer,
// and the depth template's still-hero rule sends the plan to the next picture), the render gate (outreach/mockRenderGate —
// a page already carrying a smeared depth cover fails with the picture's URL, the chain's retry takes the next one), and
// the library admission (scripts/stock-build via photoSmearWhy — a landscape that smears never enters the library).

import sharp from "sharp";

import { DEPTH_HERO_STRENGTH } from "../engine/depthHero.js";
import { depthPngOf } from "./depthMap.js";

/** The motion's constants, as engine/depthHero.ts's runtime has them (the runtime string is checked against these). */
export const SMEAR_MOTION = { cycle: 14, zoomCycle: 28, offX: 0.022, offY: 0.01, zoomBase: 0.04, zoomAmp: 0.03, zoomBreath: 0.04, pivot: 0.45, steps: 4 } as const;
/** A frame point is unstable when the last fixed-point step still moves its grey value by more than this (0–1). */
export const UNSTABLE_STEP = 0.12;
/** The share of unstable frame points from which the cover counts as „a mozgás miatt nagyon elmosódott”. */
export const SMEAR_MAX = 0.06;

interface Grey {
  readonly w: number;
  readonly h: number;
  readonly a: Float32Array;
}

async function grey(input: Buffer, w?: number, h?: number): Promise<Grey> {
  let s = sharp(input).rotate().greyscale();
  if (w && h) s = s.resize(w, h, { fit: "fill" });
  const r = await s.raw().toBuffer({ resolveWithObject: true });
  const a = new Float32Array(r.info.width * r.info.height);
  for (let i = 0; i < a.length; i++) a[i] = r.data[i * r.info.channels]! / 255;
  return { w: r.info.width, h: r.info.height, a };
}

/** Bilinear sample at texture coordinates (u, v) ∈ [0, 1], clamped like CLAMP_TO_EDGE. */
function sample(g: Grey, u: number, v: number): number {
  const x = Math.min(g.w - 1, Math.max(0, u * g.w - 0.5));
  const y = Math.min(g.h - 1, Math.max(0, v * g.h - 0.5));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(g.w - 1, x0 + 1);
  const y1 = Math.min(g.h - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  const a = g.a;
  const w = g.w;
  return (a[y0 * w + x0]! * (1 - fx) + a[y0 * w + x1]! * fx) * (1 - fy) + (a[y1 * w + x0]! * (1 - fx) + a[y1 * w + x1]! * fx) * fy;
}

const VIEWPORTS: readonly (readonly [number, number])[] = [
  [1440, 810],
  [390, 844],
];
const PHASES = [3.5, 0, 1.75, 5.25] as const;
const FRAME_W = 320;

/** The worst share (0–1) of unstable frame points over the motion's extremes and both page sizes. */
export async function depthSmear(photo: Buffer, depthPng: Buffer): Promise<number> {
  const meta = await sharp(photo).metadata();
  const turned = (meta.orientation ?? 1) >= 5;
  const iw = (turned ? meta.height : meta.width) ?? 0;
  const ih = (turned ? meta.width : meta.height) ?? 0;
  if (!iw || !ih) return 0;
  const L = await grey(photo, 640, Math.max(1, Math.round((640 * ih) / iw)));
  const D = await grey(depthPng);
  const M = SMEAR_MOTION;
  const amp = DEPTH_HERO_STRENGTH;
  let worst = 0;
  for (const [vw, vh] of VIEWPORTS) {
    const ca = vw / vh;
    const ia = iw / ih;
    const cx = ca > ia ? 1 : ca / ia;
    const cy = ca > ia ? ia / ca : 1;
    // the runtime's default focus (no --cit-hero-fx / -fy): centre, upper third
    const shy = (0.35 - 0.5) * (1 - cy);
    const fh = Math.round((FRAME_W * vh) / vw);
    for (const t of PHASES) {
      const offx = Math.sin((t * 2 * Math.PI) / M.cycle) * M.offX * amp;
      const offy = Math.cos((t * 2 * Math.PI) / M.cycle) * M.offY * amp;
      const zoom = 1 + (M.zoomBase + M.zoomAmp * amp + M.zoomBreath * amp * (0.5 + 0.5 * Math.sin((t * 2 * Math.PI) / M.zoomCycle)));
      let bad = 0;
      for (let j = 0; j < fh; j++) {
        for (let i = 0; i < FRAME_W; i++) {
          const c0 = (((i + 0.5) / FRAME_W - 0.5) * cx) / zoom + 0.5;
          const c1 = (((j + 0.5) / fh - 0.5) * cy) / zoom + 0.5 + shy;
          let q0 = c0;
          let q1 = c1;
          let p0 = c0;
          let p1 = c1;
          for (let k = 0; k < M.steps; k++) {
            p0 = q0;
            p1 = q1;
            const d = sample(D, q0, q1);
            q0 = c0 + offx * (d - M.pivot);
            q1 = c1 + offy * (d - M.pivot);
          }
          if (Math.abs(sample(L, q0, q1) - sample(L, p0, p1)) > UNSTABLE_STEP) bad++;
        }
      }
      worst = Math.max(worst, bad / (FRAME_W * fh));
    }
  }
  return worst;
}

/** The Hungarian reason a depth cover smears under the motion, or null (clean / unmeasurable). */
export async function depthSmearWhy(photo: Buffer, depthPng: Buffer): Promise<string | null> {
  const s = await depthSmear(photo, depthPng).catch(() => 0);
  return s >= SMEAR_MAX ? `a mozgás miatt nagyon elmosódott (instabil képpont ${(s * 100).toFixed(1)}% ≥ ${SMEAR_MAX * 100}%)` : null; // i18n-exempt: operator / gate text
}

/** The same for a picture without a stored map (library admission): the map is computed now, nothing is stored. */
export async function photoSmearWhy(photo: Buffer): Promise<string | null> {
  const map = await depthPngOf(photo).catch(() => null);
  return map ? depthSmearWhy(photo, map) : null;
}

/**
 * Memo for the gate and the arm: one measure per depth map file per process (the maps are content-addressed).
 * undefined = not measurable now (photo or map unreadable): not remembered, the next call tries again.
 */
const memo = new Map<string, string | null>();
export async function cachedDepthSmearWhy(key: string, load: () => Promise<{ photo: Buffer; depth: Buffer } | null>): Promise<string | null | undefined> {
  if (memo.has(key)) return memo.get(key)!;
  const got = await load().catch(() => null);
  if (!got) return undefined;
  const why = await depthSmearWhy(got.photo, got.depth);
  if (memo.size > 5000) memo.clear();
  memo.set(key, why);
  return why;
}
