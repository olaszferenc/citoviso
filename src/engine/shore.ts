// THE SHORE (12-06, quality coordinator — a sea picture on a Balaton lead, a crowded beach on Trilj in the inland Cetina valley,
// a mainland Zadar view on an island house, a Balaton sailing picture on Hegymagas under the Szent György-hegy): offline
// distances on the OSM shore map (shoreData.json, scripts/shore-build.mts) — how far a point is from the Adriatic, which island
// it stands on, how far it is from a large lake's shore. The library picture's water rule (engine/stock.baseHeroInReach) reads
// both sides here: the lead's coordinate and the picture's own.
import { readFileSync } from "node:fs";

interface ShoreData {
  readonly mainland: readonly (readonly number[])[];
  readonly islands: readonly { readonly key: string; readonly km2: number; readonly ring: readonly number[] }[];
  readonly lakes: readonly { readonly key: string; readonly name: string; readonly km2: number; readonly rings: readonly (readonly number[])[] }[];
}

/** One straight piece of a shore: its two ends (lat/lon) and its owner (-1 = the mainland, i ≥ 0 = island i; lakes apart). */
interface Seg {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly owner: number;
}
interface Layer {
  readonly segs: Seg[];
  readonly grid: Map<number, number[]>;
}

/** The grid cell of the segment index (degrees). */
const CELL = 0.05;
const cellKey = (i: number, j: number): number => i * 100_000 + j;

function layerOf(lines: { pts: readonly number[]; owner: number }[]): Layer {
  const segs: Seg[] = [];
  const grid = new Map<number, number[]>();
  for (const { pts, owner } of lines) {
    for (let k = 0; k + 3 < pts.length; k += 2) {
      const s: Seg = { a: pts[k]!, b: pts[k + 1]!, c: pts[k + 2]!, d: pts[k + 3]!, owner };
      const idx = segs.push(s) - 1;
      const i0 = Math.floor(Math.min(s.a, s.c) / CELL);
      const i1 = Math.floor(Math.max(s.a, s.c) / CELL);
      const j0 = Math.floor(Math.min(s.b, s.d) / CELL);
      const j1 = Math.floor(Math.max(s.b, s.d) / CELL);
      for (let i = i0; i <= i1; i++) {
        for (let j = j0; j <= j1; j++) {
          const list = grid.get(cellKey(i, j));
          if (list) list.push(idx);
          else grid.set(cellKey(i, j), [idx]);
        }
      }
    }
  }
  return { segs, grid };
}

let data: ShoreData | null = null;
let sea: Layer | null = null;
const lakeLayers = new Map<string, Layer>();
let islandBoxes: { minLat: number; maxLat: number; minLon: number; maxLon: number }[] = [];

function load(): ShoreData {
  if (data) return data;
  try {
    data = JSON.parse(readFileSync(new URL("./shoreData.json", import.meta.url), "utf8")) as ShoreData;
  } catch {
    // no map on disk (a stripped checkout): no claim anywhere (every distance unknown)
    data = { mainland: [], islands: [], lakes: [] };
  }
  islandBoxes = data.islands.map((isl) => {
    let minLat = 90;
    let maxLat = -90;
    let minLon = 180;
    let maxLon = -180;
    for (let k = 0; k < isl.ring.length; k += 2) {
      minLat = Math.min(minLat, isl.ring[k]!);
      maxLat = Math.max(maxLat, isl.ring[k]!);
      minLon = Math.min(minLon, isl.ring[k + 1]!);
      maxLon = Math.max(maxLon, isl.ring[k + 1]!);
    }
    return { minLat, maxLat, minLon, maxLon };
  });
  return data;
}

function seaLayer(): Layer {
  if (sea) return sea;
  const d = load();
  sea = layerOf([...d.mainland.map((pts) => ({ pts, owner: -1 })), ...d.islands.map((isl, i) => ({ pts: isl.ring, owner: i }))]);
  return sea;
}

function lakeLayer(key: string): Layer | null {
  const hit = lakeLayers.get(key);
  if (hit) return hit;
  const lake = load().lakes.find((l) => l.key === key);
  if (!lake) return null;
  const layer = layerOf(lake.rings.map((pts) => ({ pts, owner: 0 })));
  lakeLayers.set(key, layer);
  return layer;
}

/** Point-to-segment distance in km (local equirectangular — the pieces are short). */
function segKm(lat: number, lon: number, s: Seg): number {
  const kx = 111.32 * Math.cos((lat * Math.PI) / 180);
  const ky = 110.54;
  const ax = (s.b - lon) * kx;
  const ay = (s.a - lat) * ky;
  const bx = (s.d - lon) * kx;
  const by = (s.c - lat) * ky;
  const dx = bx - ax;
  const dy = by - ay;
  const L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}

/** The nearest piece of a layer within maxKm: its distance and owner, or null. */
function nearest(layer: Layer, lat: number, lon: number, maxKm: number): { km: number; owner: number } | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const ri = Math.ceil(maxKm / (CELL * 110.54));
  const rj = Math.ceil(maxKm / (CELL * 111.32 * Math.max(0.2, Math.cos((lat * Math.PI) / 180))));
  const ci = Math.floor(lat / CELL);
  const cj = Math.floor(lon / CELL);
  let best: { km: number; owner: number } | null = null;
  const seen = new Set<number>();
  for (let i = ci - ri; i <= ci + ri; i++) {
    for (let j = cj - rj; j <= cj + rj; j++) {
      for (const idx of layer.grid.get(cellKey(i, j)) ?? []) {
        if (seen.has(idx)) continue;
        seen.add(idx);
        const s = layer.segs[idx]!;
        const km = segKm(lat, lon, s);
        if (km <= maxKm && (!best || km < best.km)) best = { km, owner: s.owner };
      }
    }
  }
  return best;
}

/** The farthest distance the map is read to (km): farther than this from every shore = "far" (Infinity). */
export const SHORE_READ_KM = 40;

/** Does the map hold any shore (a stripped checkout: no — then no water rule claims anything)? */
export function shoreMapLoaded(): boolean {
  const d = load();
  return d.mainland.length > 0 || d.islands.length > 0;
}

/**
 * Does the sea map MEASURE this point (12-15, GR: every Cretan lead was „far from the sea” — the map holds only the Adriatic
 * box shore-build.mts reads, so Kalyves on the beach measured Infinity and no sea picture could ever open a Greek page)?
 * True within the box of the map's sea shores (mainland + islands) widened by SHORE_READ_KM; beyond it the distance is
 * UNKNOWN, not far — the water rule makes no sea / island claim there (stock.shoreRefusal). A stripped checkout: false.
 */
export function seaMapCovers(lat: number, lon: number): boolean {
  const b = seaBox();
  if (!b) return false;
  const padLat = SHORE_READ_KM / 111;
  const padLon = SHORE_READ_KM / (111 * Math.cos((lat * Math.PI) / 180));
  return lat >= b.minLat - padLat && lat <= b.maxLat + padLat && lon >= b.minLon - padLon && lon <= b.maxLon + padLon;
}
let seaBoxMemo: { minLat: number; maxLat: number; minLon: number; maxLon: number } | null | undefined;
function seaBox(): { minLat: number; maxLat: number; minLon: number; maxLon: number } | null {
  if (seaBoxMemo !== undefined) return seaBoxMemo;
  const d = load();
  let minLat = 90;
  let maxLat = -90;
  let minLon = 180;
  let maxLon = -180;
  for (const r of [...d.mainland, ...d.islands.map((i) => i.ring)]) {
    for (let k = 0; k + 1 < r.length; k += 2) {
      minLat = Math.min(minLat, r[k]!);
      maxLat = Math.max(maxLat, r[k]!);
      minLon = Math.min(minLon, r[k + 1]!);
      maxLon = Math.max(maxLon, r[k + 1]!);
    }
  }
  seaBoxMemo = minLat <= maxLat ? { minLat, maxLat, minLon, maxLon } : null;
  return seaBoxMemo;
}

/** The distance in km from the Adriatic coast (the mainland's or an island's), or Infinity beyond SHORE_READ_KM. */
export function seaKm(lat: number, lon: number): number {
  return nearest(seaLayer(), lat, lon, SHORE_READ_KM)?.km ?? Infinity;
}

function inRing(lat: number, lon: number, ring: readonly number[]): boolean {
  let inside = false;
  for (let k = 0, m = ring.length - 2; k < ring.length; m = k, k += 2) {
    const yi = ring[k]!;
    const xi = ring[k + 1]!;
    const yj = ring[m]!;
    const xj = ring[m + 1]!;
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A coordinate just off an island's shore (a geocoder's point on the quay, in the harbour) still counts as on it (km). */
export const ISLAND_SNAP_KM = 0.4;
/**
 * An island from this size (km²) is an island for the rule; a smaller ring is an islet joined to its coast — Trogir's old town
 * (0.11 km², the bridge to the mainland), a harbour breakwater. Measured 12-06 on the live leads: no lead stands on a ring under
 * 2 km² but the bridged Prežba (Pasadur, 2.8) and Prvić (2.4).
 */
export const ISLAND_RULE_MIN_KM2 = 1;

/**
 * The island a point stands on (the island ring's key, shoreData.json), or null — the mainland, or inland. A point inside no
 * ring but within ISLAND_SNAP_KM of an island's shore (and nearer to it than to the mainland's) is on that island. Islets under
 * `minKm2` (ISLAND_RULE_MIN_KM2) belong to their coast.
 */
export function islandAt(lat: number, lon: number, minKm2 = ISLAND_RULE_MIN_KM2): string | null {
  const d = load();
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  for (let i = 0; i < d.islands.length; i++) {
    if (d.islands[i]!.km2 < minKm2) continue;
    const b = islandBoxes[i]!;
    if (lat < b.minLat || lat > b.maxLat || lon < b.minLon || lon > b.maxLon) continue;
    if (inRing(lat, lon, d.islands[i]!.ring)) return d.islands[i]!.key;
  }
  const n = nearest(seaLayer(), lat, lon, ISLAND_SNAP_KM);
  return n && n.owner >= 0 && d.islands[n.owner]!.km2 >= minKm2 ? d.islands[n.owner]!.key : null;
}

/** The distance in km from the shore of one lake (its key), or Infinity beyond SHORE_READ_KM / no such lake. */
export function lakeShoreKm(lat: number, lon: number, lakeKey: string): number {
  const layer = lakeLayer(lakeKey);
  return layer ? (nearest(layer, lat, lon, SHORE_READ_KM)?.km ?? Infinity) : Infinity;
}

/** The nearest large lake within maxKm of a point: its key, name and the distance from its shore (km), or null. */
export function nearestLake(lat: number, lon: number, maxKm: number): { key: string; name: string; km: number } | null {
  let best: { key: string; name: string; km: number } | null = null;
  for (const l of load().lakes) {
    const km = lakeShoreKm(lat, lon, l.key);
    if (km <= maxKm && (!best || km < best.km)) best = { key: l.key, name: l.name, km };
  }
  return best;
}

/** A lake's name by its key ("" when unknown). */
export function lakeName(lakeKey: string): string {
  return load().lakes.find((l) => l.key === lakeKey)?.name ?? "";
}
