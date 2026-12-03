// DIRECT-GUEST MEASURE ② (tulaj 2026-12-03, ADR-0550): what guests typed into Google before they reached a live
// site, how often the site showed up, how often it was clicked, and at which average position — read from
// Search Console (searchAnalytics.query, the free API of the service account that already owns every verified
// property, ADR-0415). The owner's hypothesis: a guest picks the lodging on a portal, then types
// "<name> <town>"; this table says whether that search finds OUR site, and in which place.
//
// Runs inside the 15-minute Search Console tick, but each site is read at most every PULL_EVERY_MS. Google
// finalizes a day after ~2 days, so every pull re-reads the last WINDOW_DAYS ending LAG_DAYS ago and upserts
// (a late correction overwrites the earlier figure).

import { sql } from "kysely";
import { db } from "../db/client.js";
import type { SearchConsoleClient } from "./googleSearchConsole.js";

export const PULL_EVERY_MS = 12 * 3600_000;
export const WINDOW_DAYS = 10;
export const LAG_DAYS = 2;

const isoDay = (d: Date): string => d.toISOString().slice(0, 10);

/** The [start, end] day window of one pull. Pure. */
export function pullWindow(now: Date): { start: string; end: string } {
  const end = new Date(now.getTime() - LAG_DAYS * 86_400_000);
  const start = new Date(end.getTime() - (WINDOW_DAYS - 1) * 86_400_000);
  return { start: isoDay(start), end: isoDay(end) };
}

export async function pullSearchQueries(client: SearchConsoleClient, now = new Date()): Promise<{ sites: number; rows: number; failed: string[] }> {
  const due = await db
    .selectFrom("search_console_target as t")
    .innerJoin("site as s", "s.id", "t.site_id")
    .select(["t.id", "t.site_id", "t.host", "t.property"])
    .where("s.status", "=", "live")
    .where("t.status", "=", "submitted")
    .where("t.property", "is not", null)
    .where(({ not, exists, selectFrom }) =>
      not(
        exists(
          // The last pull (success or failure) is a search_console_event row: a site with no search data yet
          // and a failing call are both asked again only after PULL_EVERY_MS, never every tick.
          selectFrom("search_console_event as e")
            .select("e.id")
            .whereRef("e.target_id", "=", "t.id")
            .where("e.action", "=", "queries")
            .where("e.at", ">", new Date(now.getTime() - PULL_EVERY_MS)),
        ),
      ),
    )
    .execute();
  const { start, end } = pullWindow(now);
  const res = { sites: 0, rows: 0, failed: [] as string[] };
  for (const t of due) {
    const r = await client.searchQueries(t.property!, t.host, start, end);
    await db
      .insertInto("search_console_event")
      .values({ target_id: t.id, property: t.property, action: "queries", ok: r.ok, http_status: r.status, detail: r.ok ? `${r.rows.length} sor (${start}…${end})` : r.detail, live: client.live })
      .execute();
    if (!r.ok) {
      res.failed.push(`${t.host}: ${r.status} ${r.detail}`);
      continue;
    }
    res.sites++;
    for (const row of r.rows) {
      await db
        .insertInto("search_console_query")
        .values({ site_id: t.site_id, property: t.property!, day: row.day, query: row.query.slice(0, 500), clicks: row.clicks, impressions: row.impressions, position: row.position })
        .onConflict((oc) =>
          oc.columns(["site_id", "day", "query"]).doUpdateSet({
            clicks: (eb) => eb.ref("excluded.clicks"),
            impressions: (eb) => eb.ref("excluded.impressions"),
            position: (eb) => eb.ref("excluded.position"),
            fetched_at: sql`now()`,
          }),
        )
        .execute();
      res.rows++;
    }
  }
  return res;
}
