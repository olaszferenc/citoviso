// ONE LIBRARY LANDSCAPE, MANY WAITING PLANS (owner 12-02 via coordinator cit96bd8170, ADR-XXXX — after the forest hill the
// owner said yes to taking EVERY repeated stock landscape hero off the approval page: „szórás ide vagy oda, a tulaj az
// ismétlődést látja”). A library landscape that opens STOCK_HERO_PLANS_MAX or more waiting plans opens none of them:
//   · the generator (generateEngine) passes the files already at the cap to the base-hero pick (SiteData.baseHeroAvoid) —
//     the next landscape of the kind, else no base hero (the render gate holds a page with no hero picture);
//   · the render gate and the waiting-plan look (mockRefresh.markBarrenHeroPlans) refuse a page whose base hero is one.
// A waiting plan = a current mock of a queued / held dispatch with no town picture (the base hero opens it). Its base hero
// file is the generator's stamp (inputs.baseHeroFile), for an older plan the landscape its page file shows.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "kysely";
import { db } from "../db/client.js";
import { MOCK_CURRENT_GENERATOR_SQL } from "./mockPhotoGate.js";

/** A library landscape may open at most this many waiting plans minus one; at this many it opens none of them. */
export const STOCK_HERO_PLANS_MAX = 5;

/** The library landscape a path / URL / page names (`landscape-<kind>/landscape-<kind>-<id>.jpg`), or null. */
export function stockLandscapeFile(s: string | null | undefined): string | null {
  return typeof s === "string" ? (/(landscape-[a-z]+\/landscape-[a-z]+-[0-9a-f]+\.jpe?g)/.exec(s)?.[1] ?? null) : null;
}

async function pageLandscape(rel: string | null): Promise<string | null> {
  if (!rel) return null;
  try {
    return stockLandscapeFile(await readFile(path.resolve(process.cwd(), rel), "utf8"));
  } catch {
    return null;
  }
}

const CACHE_MS = 120_000;
let cached: { at: number; byFile: Map<string, Set<string>> } | null = null;

/** Library landscape file → the leads whose waiting plan it opens (cached for two minutes). */
export async function stockHeroLeads(): Promise<Map<string, Set<string>>> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.byFile;
  const rows = await db
    .selectFrom("outreach_dispatch as d")
    .innerJoin("mock_artifact as a", "a.lead_id", "d.lead_id")
    .select(["a.lead_id as lead", "a.path as path", sql<string | null>`a.inputs->>'baseHeroFile'`.as("file")])
    .where("d.status", "in", ["queued", "held"])
    .where(sql<boolean>`a.status <> 'rejected'`)
    .where(MOCK_CURRENT_GENERATOR_SQL)
    .where(sql<boolean>`a.inputs->'siteData'->'townPhoto' is null`)
    .where(sql<boolean>`(a.inputs->>'baseHero' = 'true' or coalesce(a.inputs->'siteData'->>'ownHeroBelowBar', '') = 'true' or a.inputs ? 'baseHeroFile')`)
    .execute()
    .catch(() => [] as { lead: string; path: string | null; file: string | null }[]);
  const byFile = new Map<string, Set<string>>();
  for (const r of rows) {
    const f = r.file ?? (await pageLandscape(r.path));
    if (!f) continue;
    if (!byFile.has(f)) byFile.set(f, new Set());
    byFile.get(f)!.add(String(r.lead));
  }
  cached = { at: Date.now(), byFile };
  return byFile;
}

/** The library landscapes that may NOT open this lead's page: already at the cap without it (file → why). */
export async function stockHeroesAtCap(leadId: string | null | undefined): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const [f, leads] of await stockHeroLeads()) {
    const others = leads.size - (leadId && leads.has(leadId) ? 1 : 0);
    if (others + 1 >= STOCK_HERO_PLANS_MAX) out.set(f, `ismétlődő tartalék tájkép: ${others + 1} várakozó terv nyitóképe lenne (legfeljebb ${STOCK_HERO_PLANS_MAX - 1})`);
  }
  return out;
}

/** Forget the cached tally (a fresh plan was stored). */
export function forgetStockHeroLeads(): void {
  cached = null;
}
