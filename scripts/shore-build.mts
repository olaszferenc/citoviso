// THE SHORE MAP (12-06, quality coordinator — a sea picture on a Balaton lead, a crowded beach on an inland Cetina-valley town,
// a mainland Zadar view on an island house, a Balaton sailing picture on Hegymagas under the Szent György-hegy): the Adriatic
// sea coastline (the mainland chain and every island ring) and the shores of the large lakes, from OpenStreetMap, simplified
// and stored in src/engine/shoreData.json. engine/shore.ts measures on it, offline: how far a point is from the sea, which
// island it is on, how far it is from a lake's shore — the library picture's water rule (engine/stock.baseHeroInReach) and
// the lead's side of the same rule read the same map, so the two can never drift apart.
//
//   npx tsx scripts/shore-build.mts                 fetch from Overpass (free, public instances) and write the map
//   npx tsx scripts/shore-build.mts --from <dir>    use <dir>/coast.json and <dir>/lakes.json (Overpass `out geom` answers)
//
// Source data © OpenStreetMap contributors, ODbL.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const OUT = path.resolve(process.cwd(), "src/engine/shoreData.json");
const HOSTS = ["https://overpass-api.de/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass.private.coffee/api/interpreter"];
const UA = "citoviso-shore/0.1 (+https://github.com/olaszferenc/citoviso)";

/** The Adriatic box the coastline is read in (Croatia's coast and islands, with Slovenia's and Neum's). */
const SEA_BOX = "42.3,13.4,45.65,19.6";
/** The lake box (Hungary and Croatia with their neighbours' border lakes). */
const LAKE_BOX = "42.3,13.4,48.6,22.95";
/** A lake enters the map from this bounding-box area (km²): Balaton, Velencei-tó, Tisza-tó, Fertő, Vransko jezero … */
const LAKE_MIN_KM2 = 15;
/** The simplification tolerance (m): the distances are read to about this much. */
const SIMPLIFY_M = 40;
/** An island ring smaller than this (km²) is an islet no lead stands on — dropped. */
const ISLAND_MIN_KM2 = 0.05;

type LL = [number, number];
interface OsmWay {
  type: "way";
  id: number;
  geometry?: { lat: number; lon: number }[];
  tags?: Record<string, string>;
}
interface OsmRel {
  type: "relation";
  id: number;
  tags?: Record<string, string>;
  members?: { type: string; role: string; geometry?: { lat: number; lon: number }[] }[];
}

async function overpass(q: string): Promise<{ elements: (OsmWay | OsmRel)[] }> {
  for (let round = 0; round < 4; round++) {
    for (const host of HOSTS) {
      try {
        const r = await fetch(host, {
          method: "POST",
          headers: { "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded" },
          body: "data=" + encodeURIComponent(q),
          signal: AbortSignal.timeout(300_000),
        });
        const t = await r.text();
        if (r.ok && t.trimStart().startsWith("{")) return JSON.parse(t) as { elements: (OsmWay | OsmRel)[] };
      } catch {
        // the next instance
      }
      await new Promise((res) => setTimeout(res, 15_000 * (round + 1)));
    }
  }
  throw new Error("Overpass: no answer");
}

/** Local metres around a reference latitude (equirectangular — the map's pieces are a few km long). */
function proj(p: LL, lat0: number): [number, number] {
  return [p[1] * 111_320 * Math.cos((lat0 * Math.PI) / 180), p[0] * 110_540];
}

/** Douglas–Peucker on a polyline (lat/lon), tolerance in metres. */
function simplify(pts: LL[], tol: number): LL[] {
  if (pts.length < 3) return pts;
  const lat0 = pts[0]![0];
  const xy = pts.map((p) => proj(p, lat0));
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = xy[a]!;
    const [bx, by] = xy[b]!;
    const dx = bx - ax;
    const dy = by - ay;
    const L = dx * dx + dy * dy;
    let best = -1;
    let bestD = tol;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = xy[i]!;
      let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0;
      t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d > bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best > 0) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Ring area in km² (shoelace on the local projection). */
function areaKm2(ring: LL[]): number {
  const lat0 = ring[0]![0];
  const xy = ring.map((p) => proj(p, lat0));
  let s = 0;
  for (let i = 0; i < xy.length; i++) {
    const [x1, y1] = xy[i]!;
    const [x2, y2] = xy[(i + 1) % xy.length]!;
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2 / 1e6;
}

const key = (p: LL): string => `${p[0].toFixed(7)},${p[1].toFixed(7)}`;

/** Join line pieces whose ends meet into chains (a lake relation's members may run either way: `reverse`); closed chains are rings. */
function chains(pieces: LL[][], reverse = false): { rings: LL[][]; open: LL[][] } {
  const ends = new Map<string, number[]>();
  const add = (k: string, i: number): void => void ends.set(k, [...(ends.get(k) ?? []), i]);
  pieces.forEach((p, i) => {
    add(`s${key(p[0]!)}`, i);
    add(`e${key(p[p.length - 1]!)}`, i);
  });
  const used = new Uint8Array(pieces.length);
  const take = (k: string): number | undefined => (ends.get(k) ?? []).find((j) => !used[j]);
  const rings: LL[][] = [];
  const open: LL[][] = [];
  for (let i = 0; i < pieces.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const c = [...pieces[i]!];
    for (;;) {
      const tail = key(c[c.length - 1]!);
      if (tail === key(c[0]!) && c.length > 3) break;
      let j = take(`s${tail}`);
      if (j !== undefined) {
        used[j] = 1;
        c.push(...pieces[j]!.slice(1));
        continue;
      }
      j = reverse ? take(`e${tail}`) : undefined;
      if (j === undefined) break;
      used[j] = 1;
      c.push(...[...pieces[j]!].reverse().slice(1));
    }
    for (;;) {
      const head = key(c[0]!);
      if (head === key(c[c.length - 1]!) && c.length > 3) break;
      let j = take(`e${head}`);
      if (j !== undefined) {
        used[j] = 1;
        c.unshift(...pieces[j]!.slice(0, -1));
        continue;
      }
      j = reverse ? take(`s${head}`) : undefined;
      if (j === undefined) break;
      used[j] = 1;
      c.unshift(...[...pieces[j]!].reverse().slice(0, -1));
    }
    if (c.length > 3 && key(c[0]!) === key(c[c.length - 1]!)) rings.push(c);
    else open.push(c);
  }
  return { rings, open };
}

/** The Italian coast across the sea (read in the box, never a Croatian lead's shore). */
function italian(p: LL): boolean {
  return p[0] < 44.0 && p[1] < 14.3 + (44.0 - p[0]) * 0.6;
}

const r5 = (x: number): number => Math.round(x * 1e5) / 1e5;
const flat = (pts: LL[]): number[] => pts.flatMap((p) => [r5(p[0]), r5(p[1])]);

const fromIdx = process.argv.indexOf("--from");
const from = fromIdx > 0 ? process.argv[fromIdx + 1] : null;
const read = (f: string): { elements: (OsmWay | OsmRel)[] } | null => (from && existsSync(path.join(from, f)) ? (JSON.parse(readFileSync(path.join(from, f), "utf8")) as { elements: (OsmWay | OsmRel)[] }) : null);

const coast = read("coast.json") ?? (await overpass(`[out:json][timeout:280];way["natural"="coastline"](${SEA_BOX});out geom;`));
let lakes = read("lakes.json");
if (!lakes) {
  const bb = await overpass(
    `[out:json][timeout:280];(way["natural"="water"]["water"~"^(lake|reservoir)$"]["name"](${LAKE_BOX});relation["natural"="water"]["water"~"^(lake|reservoir)$"]["name"](${LAKE_BOX}););out bb tags;`,
  );
  const big = (bb.elements as (OsmWay & { bounds?: { minlat: number; maxlat: number; minlon: number; maxlon: number } })[]).filter((e) => {
    const b = e.bounds;
    if (!b) return false;
    return (b.maxlat - b.minlat) * 111 * (b.maxlon - b.minlon) * 111 * Math.cos((b.minlat * Math.PI) / 180) >= LAKE_MIN_KM2;
  });
  const ways = big.filter((e) => e.type === "way").map((e) => e.id);
  const rels = big.filter((e) => (e.type as string) === "relation").map((e) => e.id);
  lakes = await overpass(`[out:json][timeout:280];(way(id:${ways.join(",") || 0});relation(id:${rels.join(",") || 0}););out geom;`);
}

// ── the sea ──
const pieces: LL[][] = [];
for (const e of coast.elements) {
  if (e.type !== "way" || !e.geometry?.length) continue;
  pieces.push(e.geometry.map((g) => [g.lat, g.lon] as LL));
}
const { rings, open } = chains(pieces);
const islands = rings
  .filter((r) => !r.every(italian))
  .map((r) => ({ ring: r, km2: areaKm2(r) }))
  .filter((x) => x.km2 >= ISLAND_MIN_KM2)
  .map((x) => {
    const ring = simplify(x.ring, SIMPLIFY_M);
    const c = ring.reduce((a, p) => [a[0] + p[0] / ring.length, a[1] + p[1] / ring.length] as LL, [0, 0] as LL);
    return { key: `isl-${c[0].toFixed(3)}-${c[1].toFixed(3)}`, km2: Math.round(x.km2 * 100) / 100, ring: flat(ring) };
  })
  .sort((a, b) => b.km2 - a.km2);
// the mainland chain(s): the open pieces, Italy's dropped, plus the dropped islets (still the sea's edge for the distance)
const mainland = open.filter((c) => !c.every(italian)).map((c) => flat(simplify(c, SIMPLIFY_M)));

// ── the lakes ──
const lakeOut: { key: string; name: string; km2: number; rings: number[][] }[] = [];
for (const e of lakes.elements) {
  const name = e.tags?.name ?? "";
  let outer: LL[][] = [];
  if (e.type === "way" && e.geometry?.length) outer = [e.geometry.map((g) => [g.lat, g.lon] as LL)];
  else if (e.type === "relation") {
    const parts = (e.members ?? []).filter((m) => m.type === "way" && m.role !== "inner" && m.geometry?.length).map((m) => m.geometry!.map((g) => [g.lat, g.lon] as LL));
    const c = chains(parts, true);
    outer = [...c.rings, ...c.open];
  }
  if (!outer.length) continue;
  const km2 = outer.filter((r) => key(r[0]!) === key(r[r.length - 1]!)).reduce((s, r) => s + areaKm2(r), 0);
  const slug = name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  lakeOut.push({ key: `lake-${slug || e.id}-${e.id}`, name, km2: Math.round(km2 * 10) / 10, rings: outer.map((r) => flat(simplify(r, SIMPLIFY_M))) });
}
lakeOut.sort((a, b) => b.km2 - a.km2);

writeFileSync(
  OUT,
  JSON.stringify({
    note: "Adriatic coastline (mainland chains + island rings) and large lake shores, simplified. © OpenStreetMap contributors, ODbL. Built by scripts/shore-build.mts.",
    builtAt: new Date().toISOString().slice(0, 10),
    simplifyM: SIMPLIFY_M,
    mainland,
    islands,
    lakes: lakeOut,
  }) + "\n",
);
const pts = mainland.reduce((s, c) => s + c.length / 2, 0) + islands.reduce((s, i) => s + i.ring.length / 2, 0) + lakeOut.reduce((s, l) => s + l.rings.reduce((t, r) => t + r.length / 2, 0), 0);
console.log(`${mainland.length} parti lánc · ${islands.length} sziget · ${lakeOut.length} tó · ${pts} pont → ${path.relative(process.cwd(), OUT)}`); // i18n-exempt: operator log
