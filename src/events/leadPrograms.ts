// THE LEAD PLAN'S REAL PROGRAMS (coordinator 12-06, QA-2: Apartman Németh / Ulics Vendégház — every owner-page plan showed
// the ten program TYPES under a line promising "a következő két hét valós eseményei … dátummal és forrással", measured on
// prod 12-06: 146/146 plans, while 53 of them had real gathered events within 30 km).
//
// The rule: a lead's plan shows REAL programs when the weekly gather (scripts/gather-events.mts, settlement-keyed) holds
// dated, sourced events within RADIUS_KM of the lead in the next WINDOW_DAYS — the same approved A block a tenant gets
// (moduleSections.programsBlock), every row with its date and source (§B.17). With none, the marked sample stays.
//
// The gather runs for TENANT circles only (it is paid per settlement), so a lead sees real programs only where its circle
// overlaps one already gathered — this module reads, it never gathers.
//
// A plan is a snapshot the lead opens days or weeks later: each real row carries its last day (data-cit-ev-end), the
// shared runtime drops the expired ones on opening and falls back to the marked sample when none is left
// (cit-runtime.js dropExpiredPrograms). Render-only: the caller strips it before the plan's siteData is stored.
import { sql } from "kysely";
import { db } from "../db/client.js";
import type { SiteData } from "../engine/recipe.js";
import { budapestIsoDay } from "../text/budapestTime.js";
import { WINDOW_DAYS, addDays } from "./gates.js";
import { leadProgramRows, type NearEvent } from "./leadProgramRows.js";
import { PROGRAMS_ON_PAGE } from "./picks.js";
import { RADIUS_KM } from "./settlements.js";

/** The gathered events running on `today` or starting within the window, around a point (a bounding box, then the circle). */
export async function eventsAround(lat: number, lon: number, today: string): Promise<NearEvent[]> {
  const dLat = RADIUS_KM / 111;
  const dLon = RADIUS_KM / (111 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const r = await sql<{ id: string; name: string; start: string; end: string | null; settlement: string; lat: number; lon: number; source_url: string }>`
    select e.id, e.name, to_char(e.start_date, 'YYYY-MM-DD') as start, to_char(e.end_date, 'YYYY-MM-DD') as "end",
           s.name as settlement, s.lat, s.lon, e.source_url
      from local_event e join settlement s on s.osm_id = e.settlement_osm_id
     where coalesce(e.end_date, e.start_date) >= ${today}::date and e.start_date <= ${addDays(today, WINDOW_DAYS)}::date
       and s.lat between ${lat - dLat} and ${lat + dLat} and s.lon between ${lon - dLon} and ${lon + dLon}`.execute(db);
  return r.rows.map((x) => ({ ...x, sourceUrl: x.source_url }));
}

/** The plan render's site data with the real programs around the lead (unchanged when it has none or no coordinates). */
export async function withLeadPrograms(sd: SiteData, now = new Date()): Promise<SiteData> {
  const { poiSnapshot: _s, ...base } = sd;
  if (!sd.geo || sd.poi?.length) return base as SiteData;
  const events = await eventsAround(sd.geo.lat, sd.geo.lon, budapestIsoDay(now)).catch(() => [] as NearEvent[]);
  const { rows, area } = leadProgramRows(events, { lat: sd.geo.lat, lon: sd.geo.lon, city: sd.place?.city }, { radiusKm: RADIUS_KM, max: PROGRAMS_ON_PAGE });
  if (!rows.length) return base as SiteData;
  return { ...base, poi: rows, ...(area ? { poiArea: area } : {}), poiSnapshot: true } as SiteData;
}

/** The plan's stored site data: the render-only programs taken back out. */
export function withoutLeadPrograms(sd: SiteData): SiteData {
  if (!sd.poiSnapshot) return sd;
  const { poi: _p, poiArea: _a, poiSnapshot: _s, ...rest } = sd;
  return rest as SiteData;
}
