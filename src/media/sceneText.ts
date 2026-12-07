// SCENE TEXT ON A PHOTO — a shop sign, a restaurant's name across a facade, a bank's lettering (quality coordinator 12-07:
// a city apartment's opening would have been the ground-floor „CENTRAL ÉTTEREM” facade; the CLIP banner probe gave it 0.01
// and Tesseract — a document reader — read nothing of it, not even at 2400 px in sparse mode).
//
// HOW: PaddleOCR's PP-OCRv4 text DETECTOR (DB, 4.7 MB) finds the text regions, its PP-OCRv3 English RECOGNISER (9 MB, CTC)
// reads each — both ONNX, run here on the CPU through onnxruntime-node, Apache-2.0, no API, no cost. The English model
// reads Latin letters without accents („ÉTTEREM” → „ETTEREM”): the rule compares folded text. The models are not in git
// (models/ is ignored): scripts/scene-text-model-fetch.mts downloads them, sha256-pinned. Without them nothing is read and
// nothing is claimed.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import ort from "onnxruntime-node";
import sharp from "sharp";
import { config } from "../config.js";

export interface SceneTextLine {
  /** The text read (English recogniser: Latin letters without accents). */
  readonly text: string;
  /** The recogniser's mean confidence (0–1). */
  readonly score: number;
  /** The region's height as a share of the picture's height (big lettering is a sign, a small one a plaque). */
  readonly h: number;
  /** The region's area as a share of the picture. */
  readonly area: number;
}

const DET_MAX_SIDE = 1280;
const DET_THRESH = 0.3;
const DET_BOX_THRESH = 0.6;
/** Regions smaller than this many detector pixels are noise. */
const DET_MIN_PX = 40;
const REC_H = 48;
const REC_W = 320;

function dir(): string {
  return path.resolve(process.cwd(), path.dirname(config.photoKindModelPath));
}
export const SCENE_TEXT_FILES = { det: "ppocr-v4-det.onnx", rec: "ppocr-v3-en-rec.onnx", dict: "ppocr-en-dict.txt" } as const;
export function sceneTextAvailable(): boolean {
  return Object.values(SCENE_TEXT_FILES).every((f) => existsSync(path.join(dir(), f)));
}

let det: Promise<ort.InferenceSession> | null = null;
let rec: Promise<ort.InferenceSession> | null = null;
let dict: string[] | null = null;
const opts: ort.InferenceSession.SessionOptions = { intraOpNumThreads: 2, interOpNumThreads: 1 };

/** Connected regions of the thresholded probability map (4-neighbour), as boxes with their mean score. */
function regions(prob: Float32Array, w: number, h: number): { x0: number; y0: number; x1: number; y1: number; n: number; score: number }[] {
  const seen = new Uint8Array(w * h);
  const out: { x0: number; y0: number; x1: number; y1: number; n: number; score: number }[] = [];
  const stack: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (seen[i] || prob[i]! < DET_THRESH) continue;
    let x0 = w, y0 = h, x1 = 0, y1 = 0, n = 0, sum = 0;
    stack.push(i);
    seen[i] = 1;
    while (stack.length) {
      const j = stack.pop()!;
      const x = j % w;
      const y = (j - x) / w;
      n++;
      sum += prob[j]!;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (const k of [x > 0 ? j - 1 : -1, x < w - 1 ? j + 1 : -1, y > 0 ? j - w : -1, y < h - 1 ? j + w : -1]) {
        if (k >= 0 && !seen[k] && prob[k]! >= DET_THRESH) {
          seen[k] = 1;
          stack.push(k);
        }
      }
    }
    if (n >= DET_MIN_PX && sum / n >= DET_BOX_THRESH) out.push({ x0, y0, x1, y1, n, score: sum / n });
  }
  return out;
}

/** Read the scene text of a photo. Null: no model, or not an image. */
export async function readSceneText(buf: Buffer): Promise<SceneTextLine[] | null> {
  if (!sceneTextAvailable()) return null;
  det ??= ort.InferenceSession.create(path.join(dir(), SCENE_TEXT_FILES.det), opts);
  rec ??= ort.InferenceSession.create(path.join(dir(), SCENE_TEXT_FILES.rec), opts);
  dict ??= ["", ...readFileSync(path.join(dir(), SCENE_TEXT_FILES.dict), "utf8").split("\n").filter((l) => l.length > 0), " "];
  let img: { data: Buffer; info: { width: number; height: number } };
  try {
    img = await sharp(buf).rotate().removeAlpha().raw().toBuffer({ resolveWithObject: true });
  } catch {
    return null;
  }
  const W = img.info.width;
  const H = img.info.height;
  const s = Math.min(1, DET_MAX_SIDE / Math.max(W, H));
  const dw = Math.max(32, Math.round((W * s) / 32) * 32);
  const dh = Math.max(32, Math.round((H * s) / 32) * 32);
  const small = await sharp(img.data, { raw: { width: W, height: H, channels: 3 } }).resize(dw, dh, { fit: "fill" }).raw().toBuffer();
  const mean = [0.485, 0.456, 0.406];
  const std = [0.229, 0.224, 0.225];
  const x = new Float32Array(3 * dw * dh);
  for (let i = 0; i < dw * dh; i++) for (let c = 0; c < 3; c++) x[c * dw * dh + i] = (small[i * 3 + c]! / 255 - mean[c]!) / std[c]!;
  const d = await det;
  const dout = await d.run({ [d.inputNames[0]!]: new ort.Tensor("float32", x, [1, 3, dh, dw]) });
  const prob = dout[d.outputNames[0]!]!.data as Float32Array;
  const boxes = regions(prob, dw, dh);
  const r = await rec;
  const lines: SceneTextLine[] = [];
  for (const b of boxes) {
    // the DB map shrinks a text region: grow it back (unclip, ~ area × 1.5 / perimeter on each side)
    const bw = b.x1 - b.x0 + 1;
    const bh = b.y1 - b.y0 + 1;
    const grow = (b.n * 1.5) / (2 * (bw + bh));
    const sx = W / dw;
    const sy = H / dh;
    const left = Math.max(0, Math.floor((b.x0 - grow) * sx));
    const top = Math.max(0, Math.floor((b.y0 - grow) * sy));
    const right = Math.min(W, Math.ceil((b.x1 + 1 + grow) * sx));
    const bottom = Math.min(H, Math.ceil((b.y1 + 1 + grow) * sy));
    const cw = right - left;
    const ch = bottom - top;
    if (cw < 8 || ch < 8) continue;
    const tw = Math.min(REC_W, Math.max(8, Math.round((REC_H * cw) / ch)));
    const crop = await sharp(img.data, { raw: { width: W, height: H, channels: 3 } })
      .extract({ left, top, width: cw, height: ch })
      .resize(tw, REC_H, { fit: "fill" })
      .raw()
      .toBuffer();
    const t = new Float32Array(3 * REC_H * REC_W);
    for (let yy = 0; yy < REC_H; yy++) for (let xx = 0; xx < tw; xx++) for (let c = 0; c < 3; c++) t[c * REC_H * REC_W + yy * REC_W + xx] = (crop[(yy * tw + xx) * 3 + c]! / 255 - 0.5) / 0.5;
    const ro = await r.run({ [r.inputNames[0]!]: new ort.Tensor("float32", t, [1, 3, REC_H, REC_W]) });
    const out = ro[r.outputNames[0]!]!;
    const [, T, C] = out.dims as number[];
    const p = out.data as Float32Array;
    let text = "";
    let last = 0;
    let conf = 0;
    let k = 0;
    for (let i = 0; i < T!; i++) {
      let best = 0;
      let bv = -Infinity;
      for (let c = 0; c < C!; c++) if (p[i * C! + c]! > bv) (bv = p[i * C! + c]!), (best = c);
      if (best !== 0 && best !== last) {
        text += dict[best] ?? "";
        conf += bv;
        k++;
      }
      last = best;
    }
    text = text.trim();
    if (!text) continue;
    lines.push({ text, score: +(k ? conf / k : 0).toFixed(3), h: +(ch / H).toFixed(4), area: +((cw * ch) / (W * H)).toFixed(4) });
  }
  return lines;
}
