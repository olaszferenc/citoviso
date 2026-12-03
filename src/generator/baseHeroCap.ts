// THE BASE HERO'S DAILY CAP (12-03, coordinator: „azonos kép egy országban egy napon legfeljebb N leadnél nyithat, a többi a
// következő jelöltet kapja”). The renderer's callers (generateEngine, mockRefresh.refreshMock) read which library landscapes
// already opened BASE_HERO_DAILY_MAX other leads' plans in the lead's country today, hand them to the render as
// SiteData.baseHeroAvoid (stock.baseHeroPool puts them behind every other picture — when every candidate is at the cap the
// least-ordered one still opens: the cap spreads, it never leaves a page without its hero), and stamp the plan with the
// picture it opened on (inputs.baseHeroFile + baseHeroDay, Budapest day) so the next render counts it.
import { sql } from "kysely";
import { db } from "../db/client.js";
import type { SiteData } from "../engine/recipe.js";
import { renderedHeroUrl } from "../engine/render.js";
import { budapestIsoDay } from "../text/budapestTime.js";

/** One library landscape opens at most this many leads' plans a day in one country. */
export const BASE_HERO_DAILY_MAX = 8;

/** The library landscape (StockEntry.file) an URL points at, or null. */
export function libraryLandscapeOf(url: string | undefined | null): string | null {
  const m = typeof url === "string" ? /(landscape-[a-z]+\/landscape-[a-z]+-[0-9a-f]+\.jpe?g)/.exec(url) : null;
  return m ? m[1]! : null;
}

/** The library landscapes at the day's cap in `country`, the lead's own plans not counted. */
export async function baseHeroDailyAvoid(country: string | null | undefined, leadId: string, now = new Date()): Promise<string[]> {
  const c = String(country ?? "").trim().toUpperCase();
  if (!c) return [];
  const rows = await sql<{ f: string }>`select a.inputs->>'baseHeroFile' as f from mock_artifact a
    where a.inputs->>'baseHeroDay' = ${budapestIsoDay(now)} and upper(a.inputs->'siteData'->'place'->>'country') = ${c}
      and a.status <> 'rejected' and a.lead_id <> ${leadId}::uuid and a.inputs->>'baseHeroFile' is not null
    group by 1 having count(distinct a.lead_id) >= ${BASE_HERO_DAILY_MAX}`.execute(db);
  return rows.rows.map((r) => r.f);
}

/** The render's site data with the day's cap (only for a plan that may open on a library landscape). */
export async function withBaseHeroCap(sd: SiteData, leadId: string): Promise<SiteData> {
  const { baseHeroAvoid: _old, ...rest } = sd;
  const avoid = await baseHeroDailyAvoid(sd.place?.country ?? sd.country, leadId).catch(() => [] as string[]);
  return (avoid.length ? { ...rest, baseHeroAvoid: avoid } : rest) as SiteData;
}

/** The stored plan's stamp: the library landscape it opened on today, or both keys cleared (JSON drops undefined). */
export function baseHeroStamp(sd: SiteData, now = new Date()): { baseHeroFile?: string; baseHeroDay?: string } {
  const f = libraryLandscapeOf(renderedHeroUrl(sd));
  return f ? { baseHeroFile: f, baseHeroDay: budapestIsoDay(now) } : { baseHeroFile: undefined, baseHeroDay: undefined };
}

/** The site data as stored: the render-only cap list stripped. */
export function withoutBaseHeroCap(sd: SiteData): SiteData {
  const { baseHeroAvoid: _a, ...rest } = sd;
  return rest as SiteData;
}
