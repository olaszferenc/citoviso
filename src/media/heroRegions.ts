// WHAT THE HERO IS MADE OF — the share of the shown picture that is PLACE, water, green, sky or bare ROCK (brief
// hero-kopar-szikla-vis, 2026-12-01).
//
// The owner on /jovahagyas: „Vis településnek a lead ormótlan nagy szikla a hőse. Egy kopár szikla.” — the base hero
// (stock coast, ADR-0519) was a barren karst hilltop; and „Makarska is még mindig egy hegy, és egy pici része a
// településből, ami látszik.” — the town picture's harbour was a strip under the Biokovo face: the full-screen desktop
// hero (Parallax, ~1.4 : 1) shows nearly the whole file, and the judge's two crops (ADR-0517) never measured how MUCH
// of the frame the mountain takes. A label for the whole picture („a sea coast with mountains”) reads both as good.
//
// So the frame is cut into ~12 near-square tiles per view, and every tile is scored by the local CLIP against five
// region classes (heroRegionLabels.json: place = houses / roofs / harbour / street; water; green; sky; rock = bare rock
// face / cliff / boulders / barren hilltop / stone wall). The class mass averaged over the tiles is the class's share of
// the view. Country-agnostic, local, $0 (~36 CLIP runs per picture).
//
// THE RULE (`barrenHeroWhy`, one place; the picker, the stock library and the render gate all call it):
//   · in ANY of the three views a guest sees the hero in (wide desktop band, full desktop screen, phone screen):
//     bare rock takes ≥ ROCK_MAX of the frame AND more than the place itself → never a hero, whatever its source
//     (own picture, town picture, stock base hero) — except a landscape's sea cliff: water ≥ COAST_WATER_MIN in every view;
//   · a TOWN picture must show its town: place share ≥ PLACE_MIN_TOWN in every view (a harbour strip under a mountain
//     face is not the town);
//   · a TOWN picture whose part above the title band is mountain face + bare rock over a town strip (MASSIF_MAX,
//     MASSIF_OVER_PLACE) — Makarska under the Biokovo — is no town hero either;
//   · a LANDSCAPE (stock base hero, the landscape around a town) must show something a guest recognises the area by:
//     place + water + green + mountain ≥ ANCHOR_MIN and less than SKY_MAX sky in every view; a COAST landscape (the base
//     hero's sea coast, a seaside town's landscape) shows the sea — water ≥ COAST_WATER_MIN in every view — unless it shows a
//     settlement (place ≥ PLACE_MIN_TOWN).
// Calibrated 2026-12-01 — see the ADR (`_planning/decisions/*-hero-kopar-szikla-*`).
//
// WHAT ELSE NEVER OPENS A PAGE (owner on /jovahagyas 12-01 17:00, coordinator cit96bd8170 — Hostel Cool, Postira,
// Arbanasic, Tino Pučišća, Siófok, Móricgát; ADR-0534). Measured on the same views, for every source:
//   · a PORTRAIT / narrow picture: the wide desktop band shows under FRAME_MIN of it — a strip of a facade, the empty
//     sky over a sunset (`frame`, pure geometry);
//   · a SCENE FLAW holding ≥ SCENE_FLAW_MIN of a view (heroSceneLabels.json against 18 good-scene labels): laundry,
//     a run-down / side / back facade or a back alley, a construction site or unfinished house, garbage, a utility
//     structure or monument (a water tower, a statue, a pylon) — `scene`;
//   · a CABLE across the picture: a thin dark line against a bright background spanning ≥ WIRE_MIN of the width in the
//     upper part (`wire` — CLIP does not see a cable, the pixels do);
//   · a LIBRARY picture (the base hero, „MINTA”) that shows a SETTLEMENT (place ≥ FOREIGN_PLACE_MAX in two views): it is
//     another place's sight under this place's name (`foreign` — Móricgát opened on a wine-cellar row from elsewhere).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { clipImageEmbedding } from "./photoKind.js";
import { DEFAULT_FOCUS_Y, heroCropRect, HERO_VIEWS, SCREEN_VIEW, type CropRect, type HeroView } from "./heroCrop.js";
import LABELS from "./heroRegionLabels.json" with { type: "json" };
import SCENE from "./heroSceneLabels.json" with { type: "json" };

export type RegionClass = "place" | "water" | "green" | "mountain" | "sky" | "rock";
export const REGION_CLASSES: readonly RegionClass[] = ["place", "water", "green", "mountain", "sky", "rock"];
export type RegionShares = Readonly<Record<RegionClass, number>>;

interface RegionLabel {
  readonly label: string;
  readonly kind: RegionClass;
  readonly embed: readonly number[];
}
const RL = (LABELS as unknown as { labels: RegionLabel[] }).labels;

/** A scene flaw a hero must not show (heroSceneLabels.json; „ok” = the good-scene contrast labels). */
// (no „cable” class: CLIP read streaky clouds over a wheat field as telephone wires — the pixels decide that, wireOf)
export type SceneFlaw = "laundry" | "shabby" | "construction" | "clutter" | "structure";
export const SCENE_FLAWS: readonly SceneFlaw[] = ["laundry", "shabby", "construction", "clutter", "structure"];
const SL = (SCENE as unknown as { labels: { label: string; kind: SceneFlaw | "ok"; embed: readonly number[] }[] }).labels;

/** The three views a guest sees a hero in: the wide desktop band, the full desktop screen, the phone screen. */
export const REGION_VIEWS: readonly { readonly name: "wide" | "screen" | "phone"; readonly view: HeroView }[] = [
  { name: "wide", view: HERO_VIEWS[0]! },
  { name: "screen", view: SCREEN_VIEW },
  { name: "phone", view: HERO_VIEWS[1]! },
];

/** Bare rock at or above this share of a view (and more than the place) — no hero. */
export const ROCK_MAX = 0.3;
/** A town picture's town at least this share of every view… */
export const PLACE_MIN_TOWN = 0.15;
/** …or, for a bay / harbour picture, the houses at least this share and houses + water together BAY_MIN. */
export const PLACE_MIN_BAY = 0.1;
export const BAY_MIN = 0.4;
/** A landscape's recognisable part (place + water + green + mountain) at least this share of every view… */
export const ANCHOR_MIN = 0.4;
/** …and no view mostly empty sky. */
export const SKY_MAX = 0.5;
/** A coast landscape shows the sea: water at least this share of every view. */
export const COAST_WATER_MIN = 0.15;
/** A town picture: above the title band, mountain + rock at or above this share… */
export const MASSIF_MAX = 0.4;
/** …and more than this many times the town there — the town is a strip under a mountain face. */
export const MASSIF_OVER_PLACE = 1.5;
/** Tiles per view (near-square, about this many). */
const TILES = 12;
/** The wide desktop band shows at least this share of the picture (a 4 : 3 frame 55 %, 3 : 2 62 %, 1 : 1 41 %, 3 : 4 31 %). */
export const FRAME_MIN = 0.4;
/** A scene-flaw class at or above this mass in any view — no hero (good heroes ≤ 0.12, the flagged ones 0.58–0.96). */
export const SCENE_FLAW_MIN = 0.4;
/** A thin dark line across at least this share of the width, centred in the upper part (≤ WIRE_TOP) — a cable. */
export const WIRE_MIN = 0.75;
export const WIRE_TOP = 0.6;
/** A library (base hero) picture whose settlement takes at least this share of two of the three views is another place's
 *  sight (one view is not enough: the boats of a sailing picture read as „a harbour” in the wide band — 52 %). */
export const FOREIGN_PLACE_MAX = 0.4;

/** Score one CLIP embedding against the region classes (softmax over the labels, mass per class). Pure. */
export function regionMass(emb: Float32Array): RegionShares {
  const n = Math.hypot(...emb) || 1;
  const sim = RL.map((l) => {
    let s = 0;
    for (let i = 0; i < l.embed.length; i++) s += l.embed[i]! * (emb[i] ?? 0);
    return (100 * s) / n;
  });
  const mx = Math.max(...sim);
  const ex = sim.map((s) => Math.exp(s - mx));
  const sum = ex.reduce((a, b) => a + b, 0);
  const out: Record<RegionClass, number> = { place: 0, water: 0, green: 0, mountain: 0, sky: 0, rock: 0 };
  RL.forEach((l, i) => (out[l.kind] += ex[i]! / sum));
  return out;
}

/** The near-square tile grid (~TILES tiles) of a rectangle. Pure. */
export function tileGrid(r: CropRect, tiles = TILES): CropRect[] {
  const side = Math.sqrt((r.width * r.height) / tiles);
  const cols = Math.max(1, Math.round(r.width / side));
  const rows = Math.max(1, Math.round(r.height / side));
  const out: CropRect[] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const left = r.left + Math.round((i * r.width) / cols);
      const top = r.top + Math.round((j * r.height) / rows);
      const right = r.left + Math.round(((i + 1) * r.width) / cols);
      const bottom = r.top + Math.round(((j + 1) * r.height) / rows);
      out.push({ left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) });
    }
  }
  return out;
}

/** One view's tile grid: `cols` × `rows` tiles, row by row, each the class masses of its tile. */
export interface ViewTiles {
  readonly cols: number;
  readonly rows: number;
  readonly tiles: readonly RegionShares[];
}

/** The tile masses of one rectangle of a (rotated) picture. Null = the model is missing or the bytes unreadable. */
async function tilesOf(img: Buffer, r: CropRect): Promise<ViewTiles | null> {
  const grid = tileGrid(r);
  const side = Math.sqrt((r.width * r.height) / TILES);
  const cols = Math.max(1, Math.round(r.width / side));
  const tiles: RegionShares[] = [];
  for (const t of grid) {
    let tile: Buffer;
    try {
      tile = await sharp(img, { failOn: "none" }).extract(t).resize({ width: 224, height: 224, fit: "fill" }).jpeg({ quality: 88 }).toBuffer();
    } catch {
      return null;
    }
    const emb = await clipImageEmbedding(tile);
    if (!emb) return null;
    const m = regionMass(emb);
    const o: Record<RegionClass, number> = { place: 0, water: 0, green: 0, mountain: 0, sky: 0, rock: 0 };
    for (const k of REGION_CLASSES) o[k] = +m[k].toFixed(3);
    tiles.push(o);
  }
  return { cols, rows: Math.round(grid.length / cols), tiles };
}

export type ViewName = "wide" | "screen" | "phone";
export type HeroRegions = Readonly<Record<ViewName, ViewTiles>> & {
  /** The share of the picture's area each view shows (pure geometry). Absent on an older measurement. */
  readonly frame?: Readonly<Record<ViewName, number>>;
  /** Scene-flaw masses of each view's whole crop (heroSceneLabels.json). */
  readonly scene?: Readonly<Record<ViewName, Readonly<Record<SceneFlaw, number>>>>;
  /** The best cable line: its coverage of the width (0–1) and its height in the picture (0 top – 1 bottom). */
  readonly wire?: { readonly cover: number; readonly y: number };
};

/** Score one CLIP embedding against the scene labels (softmax, mass per flaw class). Pure. */
export function sceneMass(emb: Float32Array): Record<SceneFlaw, number> {
  const n = Math.hypot(...emb) || 1;
  const sim = SL.map((l) => {
    let s = 0;
    for (let i = 0; i < l.embed.length; i++) s += l.embed[i]! * (emb[i] ?? 0);
    return (100 * s) / n;
  });
  const mx = Math.max(...sim);
  const ex = sim.map((s) => Math.exp(s - mx));
  const sum = ex.reduce((a, b) => a + b, 0);
  const out: Record<SceneFlaw, number> = { laundry: 0, shabby: 0, construction: 0, clutter: 0, structure: 0 };
  SL.forEach((l, i) => {
    if (l.kind !== "ok") out[l.kind] += ex[i]! / sum;
  });
  for (const k of SCENE_FLAWS) out[k] = +out[k].toFixed(3);
  return out;
}

/**
 * The best thin dark line against a bright background (a cable against the sky): its coverage of the width and its
 * height. A pixel is on a line when it is darker than the pixels 2–3 px above and below it, both bright and alike; the
 * lines are swept at ±30°. A roof edge or the horizon is a step (bright one side, darker the other), not a line. Pure
 * over the grey raster.
 */
export function wireOf(d: Uint8Array | Buffer, w: number, h: number): { cover: number; y: number } {
  const L = (x: number, y: number): number => d[y * w + x]!;
  const ridge = new Uint8Array(w * h);
  for (let y = 3; y < h - 3; y++) {
    for (let x = 0; x < w; x++) {
      const p = L(x, y);
      for (const k of [2, 3]) {
        const up = L(x, y - k);
        const dn = L(x, y + k);
        if (Math.min(up, dn) - p >= 14 && Math.min(up, dn) >= 105 && Math.abs(up - dn) < 40) {
          ridge[y * w + x] = 1;
          break;
        }
      }
    }
  }
  let best = { cover: 0, y: 0 };
  for (let a = -30; a <= 30; a += 1.5) {
    const t = Math.tan((a * Math.PI) / 180);
    for (let y0 = 0; y0 < h; y0++) {
      let hit = 0;
      let n = 0;
      for (let x = 0; x < w; x++) {
        const y = Math.round(y0 + (x - w / 2) * t);
        if (y < 3 || y >= h - 3) continue;
        n++;
        if (ridge[y * w + x] || ridge[(y - 1) * w + x] || ridge[(y + 1) * w + x]) hit++;
      }
      if (n < w * 0.6) continue;
      if (hit / w > best.cover) best = { cover: +(hit / w).toFixed(3), y: +(y0 / h).toFixed(3) };
    }
  }
  return best;
}

/**
 * The tile masses of a picture in the three hero views, covered from (fx, fy) — the page's own object-position (town
 * heroes carry their focus; others cover from 50 % / 35 %). Null = the model is missing or the picture unreadable.
 */
// TILE CACHE BY BYTES (the render gate measures the same town / library picture on every plan of a town; the chain's
// look and the gate re-measure after every re-render): the tile masses are a pure function of the picture bytes, the focus
// point, the labels and the tile grid — all in the key. Unreadable cache → measured fresh.
const CACHE_DIR = path.resolve(process.cwd(), "sites/_outreach-shots/_regions");
let labelsKey: string | null = null;
function cacheFile(buf: Buffer, fx: number, fy: number): string {
  labelsKey ??= createHash("sha256").update(JSON.stringify(LABELS)).update(JSON.stringify(SCENE)).update(`tiles${TILES}|views${JSON.stringify(REGION_VIEWS)}|frame|wire1`).digest("hex").slice(0, 16);
  return path.join(CACHE_DIR, `${createHash("sha256").update(buf).digest("hex").slice(0, 32)}-${fx}-${fy}-${labelsKey}.json`);
}

export async function heroRegions(buf: Buffer, fx = 50, fy = DEFAULT_FOCUS_Y): Promise<HeroRegions | null> {
  const cf = cacheFile(buf, fx, fy);
  try {
    if (existsSync(cf)) return JSON.parse(readFileSync(cf, "utf8")) as HeroRegions;
  } catch {
    // measured fresh below
  }
  const r = await measureRegions(buf, fx, fy);
  if (r) {
    try {
      mkdirSync(CACHE_DIR, { recursive: true });
      writeFileSync(cf, JSON.stringify(r));
    } catch {
      // no cache, the verdict stands
    }
  }
  return r;
}

async function measureRegions(buf: Buffer, fx: number, fy: number): Promise<HeroRegions | null> {
  let img: Buffer;
  let iw = 0;
  let ih = 0;
  try {
    const r = await sharp(buf, { failOn: "none" }).rotate().resize({ width: 960, height: 960, fit: "inside", withoutEnlargement: true }).toBuffer({ resolveWithObject: true });
    img = r.data;
    iw = r.info.width;
    ih = r.info.height;
  } catch {
    return null;
  }
  if (!iw || !ih) return null;
  const out: Partial<Record<ViewName, ViewTiles>> = {};
  const frame: Partial<Record<ViewName, number>> = {};
  const scene: Partial<Record<ViewName, Record<SceneFlaw, number>>> = {};
  for (const v of REGION_VIEWS) {
    const rect = heroCropRect(iw, ih, v.view, fx, fy);
    const t = await tilesOf(img, rect);
    if (!t) return null;
    out[v.name] = t;
    frame[v.name] = +((rect.width * rect.height) / (iw * ih)).toFixed(3);
    let crop: Buffer;
    try {
      crop = await sharp(img, { failOn: "none" }).extract(rect).resize({ width: 224, height: 224, fit: "fill" }).jpeg({ quality: 88 }).toBuffer();
    } catch {
      return null;
    }
    const emb = await clipImageEmbedding(crop);
    if (!emb) return null;
    scene[v.name] = sceneMass(emb);
  }
  let wire: { cover: number; y: number };
  try {
    const g = await sharp(img, { failOn: "none" }).greyscale().resize({ width: 480 }).raw().toBuffer({ resolveWithObject: true });
    wire = wireOf(g.data, g.info.width, g.info.height);
  } catch {
    return null;
  }
  return { ...(out as Record<ViewName, ViewTiles>), frame: frame as Record<ViewName, number>, scene: scene as Record<ViewName, Record<SceneFlaw, number>>, wire };
}

/** The mean class masses of a view's tiles — all of them, or only the rows above the title band (`top`). Pure. */
export function viewShares(v: ViewTiles, part: "all" | "top" = "all"): RegionShares {
  const acc: Record<RegionClass, number> = { place: 0, water: 0, green: 0, mountain: 0, sky: 0, rock: 0 };
  const lastRow = part === "top" ? Math.max(1, Math.ceil((v.rows * 2) / 3)) : v.rows;
  const picked = v.tiles.filter((_, i) => Math.floor(i / v.cols) < lastRow);
  for (const t of picked) for (const k of REGION_CLASSES) acc[k] += t[k] / picked.length;
  return acc;
}

/**
 * What the hero is meant to show: a TOWN picture its town (or its bay / harbour with the houses), a LANDSCAPE the area,
 * a COAST landscape (a coastal place's landscape — the base hero's sea coast, a seaside town's landscape-around) the sea,
 * an OWN picture the lodging (only the bare-rock rule: the other own-photo rules are photoKind's).
 */
export type HeroSubject = "town" | "landscape" | "coast" | "own";

const VIEW_HU: Record<"wide" | "screen" | "phone", string> = { wide: "asztali sáv", screen: "asztali képernyő", phone: "telefon" };
const pct = (x: number): string => `${Math.round(100 * x)}%`;

const WIRE_HU = "vezeték / kábel fut át a képen";
/** The structure flaw's text (mockRefresh lifts it from a proven town picture's set mark). */
export const FLAW_STRUCTURE_HU = "műtárgy vagy közmű uralja (víztorony, szobor, oszlop)";
const FLAW_HU: Record<SceneFlaw, string> = {
  laundry: "teregetett ruha",
  shabby: "elhanyagolt, oldalsó vagy hátsó homlokzat / hátsó sikátor",
  construction: "építkezés / félkész épület",
  clutter: "szemét / lom",
  structure: FLAW_STRUCTURE_HU,
};

/** What the hero may be: a LIBRARY picture (the base hero, `foreign`) is no place's own picture. */
export interface HeroRuleOpts {
  readonly foreign?: boolean;
  /** rules 13: a PROVEN picture of the town — its bridge or landmark is not a „structure”; the judge rules on a statue / tower */
  readonly proven?: boolean;
}

/** The rule over measured tiles (pure — the calibration and the self-test run it without the model). Null = fine. */
export function barrenVerdict(r: HeroRegions, subject: HeroSubject, opts: HeroRuleOpts = {}): string | null {
  // the geometry first: a portrait picture's band is a strip of it, whatever it shows
  if (r.frame && r.frame.wide < FRAME_MIN) return `álló / keskeny kép: az asztali sáv csak a kép ${pct(r.frame.wide)}-át mutatja (részlet)`;
  if (r.scene) {
    for (const v of REGION_VIEWS) {
      const sc = r.scene[v.name];
      const flaws = opts.proven ? SCENE_FLAWS.filter((k) => k !== "structure") : SCENE_FLAWS;
      const worst = flaws.reduce((a, k) => (sc[k] > sc[a] ? k : a), flaws[0]!);
      if (sc[worst] >= SCENE_FLAW_MIN) return `${FLAW_HU[worst]} (${VIEW_HU[v.name]}: ${pct(sc[worst])})`;
    }
  }
  if (r.wire && r.wire.cover >= WIRE_MIN && r.wire.y <= WIRE_TOP) return `${WIRE_HU} (a kép szélességének ${pct(r.wire.cover)}-án)`;
  if (opts.foreign && (subject === "landscape" || subject === "coast")) {
    const places = REGION_VIEWS.map((v) => viewShares(r[v.name]).place);
    if (places.filter((x) => x >= FOREIGN_PLACE_MAX).length >= 2)
      return `minta-képen település látszik — egy másik hely képe lenne a hely neve alatt (település ${places.map(pct).join(" / ")})`;
  }
  // A SEA CLIFF IS NO BARREN ROCK (12-17, coordinator — PT library: 6 of 22 judge-„jó” Algarve / Costa Vicentina cliffs fell
  // here): a landscape whose sea takes a real part of EVERY view (water ≥ COAST_WATER_MIN, the coast landscape's own bar)
  // is a rocky coast, not a bare hilltop — the Vis karst hero shows 3–7 % water. Bare inland rock, a town / own picture and
  // every other rule (scene flaw, the sky, the defect scan) stay.
  const seaCliff = (subject === "landscape" || subject === "coast") && REGION_VIEWS.every((v) => viewShares(r[v.name]).water >= COAST_WATER_MIN);
  for (const v of REGION_VIEWS) {
    const s = viewShares(r[v.name]);
    if (!seaCliff && s.rock >= ROCK_MAX && s.rock > s.place) return `kopár szikla uralja (${VIEW_HU[v.name]}: szikla ${pct(s.rock)}, település ${pct(s.place)})`;
  }
  for (const v of REGION_VIEWS) {
    const s = viewShares(r[v.name]);
    if (subject === "town") {
      const t = viewShares(r[v.name], "top");
      const massif = t.rock + t.mountain;
      if (massif >= MASSIF_MAX && massif > MASSIF_OVER_PLACE * t.place)
        return `hegy / sziklafal uralja, a település a kép kis része (${VIEW_HU[v.name]}, a cím fölött: hegy+szikla ${pct(massif)}, település ${pct(t.place)})`;
      if (s.place < PLACE_MIN_TOWN && !(s.place >= PLACE_MIN_BAY && s.place + s.water >= BAY_MIN))
        return `a település a kép kis része (${VIEW_HU[v.name]}: település ${pct(s.place)}, víz ${pct(s.water)}, hegy+szikla ${pct(s.rock + s.mountain)}, ég ${pct(s.sky)})`;
    }
    if (subject === "landscape" || subject === "coast") {
      if (s.place + s.water + s.green + s.mountain < ANCHOR_MIN || s.sky >= SKY_MAX)
        return `nem felismerhető táj (${VIEW_HU[v.name]}: ég ${pct(s.sky)}, szikla ${pct(s.rock)})`;
      // a coastal place's landscape that shows no settlement shows the sea (a village view of it may stand without)
      if (subject === "coast" && s.water < COAST_WATER_MIN && s.place < PLACE_MIN_TOWN)
        return `tengerparti tájon nem látszik a tenger (${VIEW_HU[v.name]}: víz ${pct(s.water)}, hegy+szikla ${pct(s.rock + s.mountain)}, ég ${pct(s.sky)})`;
    }
  }
  return null;
}

/**
 * May this picture open the page as `subject`? Null = yes (or the model is missing — the caller's other rules stand;
 * the send gate refuses without the model anyway). Else the Hungarian, operator-facing reason.
 */
export async function barrenHeroWhy(buf: Buffer, subject: HeroSubject, fx = 50, fy = DEFAULT_FOCUS_Y, opts: HeroRuleOpts = {}): Promise<string | null> {
  const r = await heroRegions(buf, fx, fy);
  return r ? barrenVerdict(r, subject, opts) : null;
}
