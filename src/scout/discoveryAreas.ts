// PIACNYITÁS → FELDERÍTÉS, KÉZI LÉPÉS NÉLKÜL (2026-11-26, brief piacnyitas-kezi-lepes-nelkul-20261126).
//
// Owner: „Ha neked, mint koordinátornak külön fel kell derítened, hogyan van a térkép felosztva egy
// országnál, akkor nem működik a nemzetközi folyamat.” The HR opening needed three hand steps on prod:
// a `region` row for the county (bbox looked up by hand), `ensureTiles` run by hand (340 root tiles),
// and a second region-id spelling patched in the chain. This module makes all three DATA-driven:
//
//   · WHICH countries are walked = the OPEN markets (markets.ts marketGate: the owner approved it AND
//     countryReadiness is complete) that have a country lexicon and Maps keywords. Opening a market on
//     the console „Országok” lap is the only act; nothing else switches a country on.
//   · WHICH areas = every lexicon subdivision; in WHAT order = `chainFelderitoDiscoveryOrder` first, the rest after it.
//   · WHERE to start = the lexicon's `chainFelderitoStart` ({lat, lon}): the tiles nearest to it are
//     walked first (HR: the Makarska riviera, owner 2026-11-26). No env, no code.
//   · THE region id = discoveryRegionId() — ONE spelling for the repo (run.ts, osmAreaForRegion) and the
//     chain (it reads the id from this module's output; its Python twin is checked against `ids`).
//   · THE region row + root tiles appear by themselves when an area is first walked: the bbox is the OSM
//     ISO 3166-2 boundary's bounding box (public Overpass, $0), the tiles are store.ts ensureTiles.
//
// ⛔ HU is unchanged: its 20 `megye-xx` rows and their tiles exist, so ensure is a no-op there; the
//    walk order is the HU lexicon's, exactly what osszes.sh read before.
// ⛔ Fail closed: a country without a lexicon, keywords or an open market is not walked, and the
//    reason is printed (plan → `shut`). An area whose boundary Overpass cannot find gets NO row (never
//    a guessed box).
import { touchDeliveredSql } from "../outreach/delivered.js";
import { sql } from "kysely";
import { db } from "../db/client.js";
import { LEAD_COUNTRY_SQL } from "../db/leadCountrySql.js";
import { countryLexicon } from "../countryLexicon.js";
import { countryConfig } from "../country.js";
import { marketGate, type MarketGateVerdict } from "../markets.js";
import { subdivisionRegionId } from "../scraper/regions.js";
import { OVERPASS_ENDPOINTS } from "../scraper/sources/osm.js";
import { scoutKeywords } from "./rules.js";
import { ensureTiles, type ScoutRegion } from "./store.js";

export interface DiscoveryArea {
  /** ISO-2 country, upper case. */
  readonly iso2: string;
  /** ISO 3166-2 code without the country prefix ("17", "CS"). */
  readonly code: string;
  /** The lexicon's name of the unit (the region row's label). */
  readonly name: string;
  /** The scout region id (discoveryRegionId). */
  readonly region: string;
}

export interface LatLon {
  readonly lat: number;
  readonly lon: number;
}

export interface RootTile {
  readonly id: string;
  readonly region: string;
  readonly parent_id: null;
  readonly label: string;
  readonly south: number;
  readonly west: number;
  readonly north: number;
  readonly east: number;
  readonly state: string;
}

/**
 * THE region id of a discovery area. HU keeps its historic county ids (`megye-cs`, stored on runs and
 * tiles since 2026-10-07 — osmAreaForRegion reads them), every other country `terulet-<cc>-<code>`.
 */
export function discoveryRegionId(iso2: string, code: string): string {
  return iso2.toUpperCase() === "HU" ? `megye-${code.toLowerCase()}` : subdivisionRegionId(iso2, code);
}

/** The areas of a country in walk order: the lexicon's discovery order (codes it knows), else all
 *  of its subdivisions. No lexicon → []. */
export function discoveryAreas(iso2: string): DiscoveryArea[] {
  const lex = countryLexicon(iso2);
  if (!lex) return [];
  const byCode = new Map(lex.subdivisions.map((s) => [s.code.toUpperCase(), s]));
  const order = Array.isArray(lex.chainFelderitoDiscoveryOrder)
    ? (lex.chainFelderitoDiscoveryOrder as unknown[]).filter((c): c is string => typeof c === "string")
    : [];
  // The order list ORDERS, it never selects (2026-11-27: HU-CS was missing from the HU list and so from every walk —
  // its 1 495 cards of 11-06 never got their ELESITVE mark and the county was never walked again). A subdivision the
  // list does not name follows the listed ones, in the lexicon's own order.
  const listed = order.length ? order.map((c) => c.toUpperCase()).filter((c) => byCode.has(c)) : [];
  const codes = [...listed, ...[...byCode.keys()].filter((c) => !listed.includes(c))];
  return [...new Set(codes)].map((code) => ({
    iso2: lex.iso2,
    code,
    name: byCode.get(code)!.name,
    region: discoveryRegionId(lex.iso2, code),
  }));
}

/** The lexicon's start point of the walk (`chainFelderitoStart: {lat, lon}`); null when unset/invalid. */
export function discoveryStart(iso2: string): LatLon | null {
  const v = countryLexicon(iso2)?.chainFelderitoStart as { lat?: unknown; lon?: unknown } | undefined;
  const lat = Number(v?.lat);
  const lon = Number(v?.lon);
  return v && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
    ? { lat, lon }
    : null;
}

/**
 * The start of ONE area's walk: the lexicon's `chainFelderitoAreaStart[<code>]` ({lat, lon}) when set, else the
 * country's start (discoveryStart). The per-area starts and the area order are MEASURED where the country has a lodging
 * register (ops/lanc/kontakt-reg/reg-area-rank.mts --apply, coordinator 2026-12-16: the municipality with the most
 * private, reachable small lodgings first — a company-run town centre goes back; the PT dev-próba's Faro centre gave
 * 1 address in 36 leads).
 */
export function discoveryAreaStart(iso2: string, code: string): LatLon | null {
  const m = countryLexicon(iso2)?.chainFelderitoAreaStart as Record<string, { lat?: unknown; lon?: unknown }> | undefined;
  const v = m && typeof m === "object" ? m[code.toUpperCase()] ?? m[code] : undefined;
  const lat = Number(v?.lat);
  const lon = Number(v?.lon);
  return v && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
    ? { lat, lon }
    : discoveryStart(iso2);
}

/** Tiles nearest to the start first (equirectangular distance — fine within a country); no start →
 *  the given order unchanged. Stable for equal distances. */
export function orderFromStart<T extends { south: number; west: number; north: number; east: number }>(
  tiles: readonly T[],
  start: LatLon | null,
): T[] {
  if (!start) return [...tiles];
  const k = Math.cos((start.lat * Math.PI) / 180);
  const d = (t: T) => ((t.south + t.north) / 2 - start.lat) ** 2 + (((t.west + t.east) / 2 - start.lon) * k) ** 2;
  return tiles.map((t, i) => ({ t, i, d: d(t) })).sort((a, b) => a.d - b.d || a.i - b.i).map((x) => x.t);
}

export interface CountryVerdict {
  readonly iso2: string;
  readonly open: boolean;
  /** Hungarian operator reasons when not walked. */
  readonly reasons: readonly string[];
}

/** Every country the layer or the market table knows, with whether discovery walks it and why not. */
export async function discoveryCountries(): Promise<CountryVerdict[]> {
  const out: CountryVerdict[] = [];
  for (const iso2 of await knownCountries()) out.push(await countryVerdict(iso2));
  return out;
}

/** The ISO codes of the country ∪ market tables (HU first, then alphabetically). */
async function knownCountries(): Promise<string[]> {
  const rows = await db
    .selectFrom("country")
    .select("iso2 as c")
    .union(db.selectFrom("market").select("country as c"))
    .execute();
  return [...new Set(rows.map((r) => r.c.trim().toUpperCase()))].sort((a, b) =>
    a === "HU" ? -1 : b === "HU" ? 1 : a.localeCompare(b),
  );
}

/** Whether discovery walks ONE known country and why not (`gate`: an already computed market gate). */
async function countryVerdict(iso2: string, gate?: MarketGateVerdict): Promise<CountryVerdict> {
  const reasons: string[] = [];
  // „Országok / Árazás” 2. fázis (0157; README ⑧): discovery walks a LAUNCHED (approved) country that is not
  // paused — the SEND waits for completeness (the market gate), the collection chain does not.
  const g = gate ?? (await marketGate(iso2));
  const paused = !!(await countryConfig(iso2))?.pausedAt && iso2 !== "HU";
  if (!g.approved) reasons.push("a piac nincs elindítva (Indulás)"); // i18n-exempt: operátori napló
  if (paused) reasons.push("az ország szüneteltetve"); // i18n-exempt: operátori napló
  if (!countryLexicon(iso2)) reasons.push(`nincs országszótár (src/countryLexicon/${iso2.toLowerCase()}.json)`); // i18n-exempt: operátori napló
  else if (!discoveryAreas(iso2).length) reasons.push("a szótárban nincs terület (subdivisions)"); // i18n-exempt: operátori napló
  await countryConfig(iso2); // loads the snapshot scoutKeywords reads
  if (!scoutKeywords(iso2).length) reasons.push("az ország-sorban nincs szállás-keresőszó"); // i18n-exempt: operátori napló
  return { iso2, open: reasons.length === 0, reasons };
}

/** The bounding box [S, W, N, E] of an ISO 3166-2 boundary from public Overpass ($0); null = not found. */
export async function boundaryBbox(iso3166_2: string): Promise<[number, number, number, number] | null> {
  const ql = `[out:json][timeout:60];rel["ISO3166-2"="${iso3166_2}"]["boundary"="administrative"];out bb;`;
  const errors: string[] = [];
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
          "User-Agent": "citoviso-felderito/0.2 (+https://citoviso.com; discovery area boundary, 1 request per area)",
        },
        body: "data=" + encodeURIComponent(ql),
        signal: AbortSignal.timeout(90_000),
      });
      if (!res.ok) {
        errors.push(`${res.status} @ ${endpoint}`);
        continue;
      }
      const data = (await res.json()) as {
        elements?: { bounds?: { minlat: number; minlon: number; maxlat: number; maxlon: number } }[];
      };
      const b = (data.elements ?? []).find((e) => e.bounds)?.bounds;
      if (!b) {
        errors.push(`nincs határ @ ${endpoint}`); // an empty answer may be a busy mirror — try the next
        continue;
      }
      return [b.minlat, b.minlon, b.maxlat, b.maxlon];
    } catch (err) {
      errors.push(`${(err as Error).message} @ ${endpoint}`);
    }
  }
  if (errors.every((e) => e.startsWith("nincs határ"))) return null;
  throw new Error(`Overpass: ${errors.join(" · ")}`);
}

export interface EnsureResult {
  readonly area: DiscoveryArea;
  readonly regionCreated: boolean;
  readonly tilesCreated: boolean;
  /** Root tiles of the area, nearest to the lexicon start first. */
  readonly tiles: readonly RootTile[];
}

/**
 * Make an area walkable: its region row (OSM boundary bbox when missing) and its root tiles
 * (store.ts ensureTiles — a no-op when they exist). `dry` writes nothing and reports what would happen.
 */
export async function ensureDiscoveryArea(
  area: DiscoveryArea,
  opts: { readonly dry?: boolean; readonly bbox?: (iso: string) => Promise<[number, number, number, number] | null> } = {},
): Promise<EnsureResult> {
  const lookup = opts.bbox ?? boundaryBbox;
  let row = await db
    .selectFrom("region")
    .select(["id", "label", "country", "south", "west", "north", "east", "center_lat", "center_lon", "radius_km"])
    .where("id", "=", area.region)
    .executeTakeFirst();
  let regionCreated = false;
  if (!row) {
    const bb = await lookup(`${area.iso2}-${area.code}`);
    if (!bb) throw new Error(`${area.iso2}-${area.code}: az OSM-ben nincs ilyen határ — régió-sor nem jön létre`); // i18n-exempt: operátori hiba
    const [south, west, north, east] = bb;
    row = { id: area.region, label: area.name, country: area.iso2, south, west, north, east, center_lat: null, center_lon: null, radius_km: null };
    if (!opts.dry) {
      await db
        .insertInto("region")
        .values({ id: area.region, label: area.name, country: area.iso2, south, west, north, east, active: true })
        .onConflict((oc) => oc.column("id").doNothing())
        .execute();
    }
    regionCreated = true;
  }
  const roots = () =>
    db
      .selectFrom("scout_tile")
      .select(["id", "region", "label", "south", "west", "north", "east", "state"])
      .where("region", "=", area.region)
      .where("parent_id", "is", null)
      .orderBy("idx")
      .execute();
  const before = await roots();
  let tilesCreated = false;
  if (!before.length && !opts.dry) {
    await countryConfig(area.iso2);
    const region: ScoutRegion = {
      id: row.id,
      label: row.label,
      country: row.country,
      keywords: scoutKeywords(row.country),
      south: row.south,
      west: row.west,
      north: row.north,
      east: row.east,
      circle:
        row.center_lat != null && row.center_lon != null && row.radius_km != null
          ? { lat: row.center_lat, lon: row.center_lon, radiusKm: row.radius_km }
          : null,
    };
    await ensureTiles(region);
    tilesCreated = true;
  } else if (!before.length) {
    tilesCreated = true;
  }
  const list = before.length || opts.dry ? before : await roots();
  const tiles: RootTile[] = list.map((t) => ({ ...t, parent_id: null }));
  return { area, regionCreated, tilesCreated, tiles: orderFromStart(tiles, discoveryAreaStart(area.iso2, area.code)) };
}

// ── THE LAUNCH STATUS of a market (koordinátor 2026-11-26: the new „Országok / Árazás” page lists it) ─────
// One function returns every launch step's numbers for a country — the page writes them out in its own
// words (no text here). Order = the chain's order: open → areas → tiles → walk → leads → contact → mock → send.

export type LaunchStepKey = "open" | "areas" | "tiles" | "walk" | "leads" | "contact" | "mock" | "sent";
/** ok = this step has reached its end · run = under way · wait = not started (an earlier step holds it). */
export type LaunchStepState = "ok" | "run" | "wait";

export interface LaunchStep {
  readonly key: LaunchStepKey;
  readonly state: LaunchStepState;
  /** How far: done of total where it is a count (areas, tiles); else the count itself in `done`. */
  readonly done: number;
  readonly total: number | null;
}

export interface LaunchStatus {
  readonly iso2: string;
  /** The market gate (approval + readiness + not paused) — what the SEND waits for. */
  readonly open: boolean;
  /** „Országok / Árazás” 2. fázis (0157): „Indulás” pressed and not paused — the collection chain walks it. */
  readonly launched: boolean;
  /** Why discovery does not walk it (discoveryCountries' reasons; empty when walked). */
  readonly reasons: readonly string[];
  /** The lexicon's start point of the walk. */
  readonly start: LatLon | null;
  readonly steps: readonly LaunchStep[];
}

// A lead's country: its own raw.country, else its scrape area's (src/db/leadCountrySql.ts).
export const LEAD_CC = LEAD_COUNTRY_SQL;

/** The chain numbers of one country's launch (regions, tiles, walk, leads → sent): DB counts only. */
export interface LaunchCounts {
  readonly areas: number;
  readonly regions: number;
  readonly tiledAreas: number;
  readonly tiles: number;
  readonly closed: number;
  readonly leads: number;
  readonly contact: number;
  readonly mock: number;
  readonly sent: number;
}

/**
 * Count them (read-only). The lead count is a full pass over `lead` (its country is an expression with a
 * per-row subquery, ~1–6 s a country in production, 2026-12-14): a console page does not call this on a
 * click — it reads the background snapshot (src/console/countryData.ts) and passes it as `counts`.
 */
export async function launchCounts(iso: string): Promise<LaunchCounts> {
  const iso2 = iso.trim().toUpperCase();
  const areas = discoveryAreas(iso2);
  const ids = areas.map((a) => a.region);
  const regions = ids.length
    ? Number((await db.selectFrom("region").select((e) => e.fn.countAll<string>().as("n")).where("id", "in", ids).executeTakeFirst())?.n ?? 0)
    : 0;
  const tiles = ids.length
    ? await db
        .selectFrom("scout_tile")
        .select(["region", "state"])
        .where("region", "in", ids)
        .where("parent_id", "is", null)
        .execute()
    : [];
  const c = await sql<{ leads: string; contact: string; mock: string; sent: string }>`
    select count(*) as leads,
           count(*) filter (where coalesce(l.raw->>'email','') <> '') as contact,
           count(*) filter (where exists (select 1 from mock_artifact m where m.lead_id = l.id)) as mock,
           count(*) filter (where exists (select 1 from prospect p where p.lead_id = l.id and ${touchDeliveredSql("p")})) as sent
      from lead l where ${LEAD_CC} = ${iso2}`.execute(db);
  const n = c.rows[0] ?? { leads: "0", contact: "0", mock: "0", sent: "0" };
  return {
    areas: areas.length,
    regions,
    tiledAreas: new Set(tiles.map((t) => t.region)).size,
    tiles: tiles.length,
    closed: tiles.filter((t) => t.state === "done" || t.state === "out").length,
    leads: Number(n.leads),
    contact: Number(n.contact),
    mock: Number(n.mock),
    sent: Number(n.sent),
  };
}

export interface LaunchStatusOpts {
  /** The country's market gate when the caller already has it (the overview: from the row's readiness). */
  readonly gate?: MarketGateVerdict;
  /** The chain numbers when the caller already has them (the console: its background snapshot); default: counted now. */
  readonly counts?: LaunchCounts;
}

/** The launch status of one country (read-only). */
export async function marketLaunchStatus(iso: string, opts: LaunchStatusOpts = {}): Promise<LaunchStatus> {
  const iso2 = iso.trim().toUpperCase();
  const gate = opts.gate ?? (await marketGate(iso2));
  const verdict = (await knownCountries()).includes(iso2)
    ? await countryVerdict(iso2, gate)
    : { iso2, open: false, reasons: ["nincs ország-sor"] }; // i18n-exempt: operátori napló
  const launched = gate.approved && !(await countryConfig(iso2))?.pausedAt;
  const k = opts.counts ?? (await launchCounts(iso2));
  const st = (done: number, total: number | null, started: boolean): LaunchStepState =>
    total != null && total > 0 && done >= total ? "ok" : started ? "run" : "wait";
  const steps: LaunchStep[] = [
    { key: "open", state: launched ? "ok" : "wait", done: launched ? 1 : 0, total: 1 },
    { key: "areas", state: st(k.regions, k.areas, k.regions > 0), done: k.regions, total: k.areas },
    { key: "tiles", state: st(k.tiledAreas, k.areas, k.tiledAreas > 0), done: k.tiledAreas, total: k.areas },
    { key: "walk", state: st(k.closed, k.tiles || null, k.closed > 0), done: k.closed, total: k.tiles },
    { key: "leads", state: k.leads > 0 ? "run" : "wait", done: k.leads, total: null },
    { key: "contact", state: k.contact > 0 ? "run" : "wait", done: k.contact, total: k.leads },
    { key: "mock", state: k.mock > 0 ? "run" : "wait", done: k.mock, total: k.leads },
    { key: "sent", state: k.sent > 0 ? "run" : "wait", done: k.sent, total: k.leads },
  ];
  return { iso2, open: gate.open, launched, reasons: verdict.reasons, start: discoveryStart(iso2), steps };
}
