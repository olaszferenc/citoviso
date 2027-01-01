// THE BASE HERO'S DAILY CAP (12-03, coordinator: „azonos kép egy országban egy napon legfeljebb N leadnél nyithat, a többi a
// következő jelöltet kapja”). The renderer's callers (generateEngine, mockRefresh.refreshMock) read which library landscapes
// already opened BASE_HERO_DAILY_MAX other leads' plans in the lead's country today, hand them to the render as
// SiteData.baseHeroAvoid (stock.baseHeroPool puts them behind every other picture — when every candidate is at the cap the
// least-ordered one still opens: the cap spreads, it never leaves a page without its hero), and stamp the plan with the
// picture it opened on (inputs.baseHeroFile + baseHeroDay, Budapest day) so the next render counts it.
//
// THE LIVE-PLAN CEILING + THE OWNER'S REFUSED LIBRARY PICTURES (owner 12-06, Vitamin K73, Boldogkőváralja: „ez már
// 10000000000000000000000 jön a kép, majdnem olyan szar mint a balaton, a régióra ezt a települést adja be állandóan” — the QA
// count: one Zemplén valley picture opened ≥ 6 pages in 4 settlements, the Balaton the same). Two hard rules over the soft
// daily spread above (libraryHeroBan → SiteData.baseHeroBan, stock.baseHeroPool drops them):
//   1. one library picture opens at most LIBRARY_HERO_LIVE_MAX live plans at a time (the owner's page, the send queue, a
//      fresh plan), and never two leads of one settlement; above it the lead takes the next picture of its own landscape
//      unit — with none, it waits for a picture (never a weaker one, never another unit's);
//   2. a picture the owner refused as an opening picture on any lead (refusedHero.ownerRefusedLibraryHeroes) opens no lead.
// The stored plans meet both rules in markLibraryHeroPlans (the chain's barren-hero re-render path): the plans over the
// ceiling or on a refused picture leave the owner's page and are re-rendered. The owner's live Mehet stands (ADR-0549).
//
// A LEAD WHOSE ADDRESS MAY GO OUT TAKES A CEILING PLACE FIRST (Production coordinator 2027-01-01 — the .hu warm box sent 0 of
// its 20: the HU send queue held 24 rows, 22 of them below the house's source floor, so no letter could leave; measured the same
// day on prod, 20 rank-0 HU leads waited for a library picture on the ceiling, and 9 full HU town pictures held 21 places for
// leads below the floor). The ceiling's order (libraryHeroOverCap), the render's ban (libraryHeroBan, townHeroBan) and the
// wake order of a freed / new picture (markLibraryHeroPlans) put a lead within the source floor (sendableLeadSql — the claim's
// own source rank, autoDispatch.sourceRankSql, against app_setting outreach_source_max_rank; none set = every lead, the old
// order) before one below it: a lead below the floor never keeps a picture a sendable one waits for. Same rule as the chain's
// FAIR_ORDER (mockRefresh.SENDABLE_SOURCE_FIRST_SQL, 12-23). The owner's live Mehet still stands first.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { sql, type RawBuilder } from "kysely";
import { db } from "../db/client.js";
import type { SiteData } from "../engine/recipe.js";
import { renderedHeroUrl } from "../engine/render.js";
import { baseHeroPool, leadIsland, leadUnit, settlementKey, shoreRefusal } from "../engine/stock.js";
import { CHAIN_WAIT_NOTES, GATE_HOLD_PREFIX, QA_HOLD_PREFIX } from "../outreach/mockQaReview.js";
import { ownerRefusedLibraryHeroes } from "../outreach/refusedHero.js";
import { budapestIsoDay } from "../text/budapestTime.js";

/**
 * Whether the lead's address may go out now: its source rank (autoDispatch.sourceRankSql — the claim's own) within the
 * house's source floor (app_setting outreach_source_max_rank; missing / malformed = every source → true). Imported at call
 * time: autoDispatch is the send's module, this one is read by the engine (no load-order cycle).
 */
export async function sendableLeadSql(leadId: RawBuilder<unknown>): Promise<RawBuilder<boolean>> {
  const { SOURCE_MAX_RANK_SETTING, sourceRankSql } = await import("../outreach/autoDispatch.js");
  return sql<boolean>`(${sourceRankSql(leadId)} <= coalesce((select btrim(s.value)::int from app_setting s
    where s.key = ${SOURCE_MAX_RANK_SETTING} and btrim(s.value) ~ '^-?[0-2]$'), 2))`;
}

/** One lead's standing against the source floor (sendableLeadSql); true on a read error (the old order, never a lost place). */
export async function leadSendable(leadId: string): Promise<boolean> {
  try {
    const r = await sql<{ ok: boolean }>`select ${await sendableLeadSql(sql.ref("l.id"))} as ok from lead l where l.id = ${leadId}::uuid`.execute(db);
    return r.rows[0]?.ok !== false;
  } catch {
    return true;
  }
}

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

/**
 * One library picture opens at most this many LIVE plans at a time (owner 12-06 via the coordinator: „legfeljebb 3”;
 * owner 12-08: raised to 6 — 215 finished plans waited for a hero and only 11 reached the page in a day).
 */
export const LIBRARY_HERO_LIVE_MAX = 6;
/** A plan rendered within this many days counts as live even before the chain gave it a row (a fresh plan). */
export const LIBRARY_HERO_FRESH_DAYS = 3;

/** One live plan opening on a library picture. `tier`: 0 = the send queue, 1 = the owner's page / the chain, 2 = fresh. */
export interface LibraryHeroUse {
  readonly planId: string;
  readonly leadId: string;
  readonly file: string;
  readonly town: string;
  readonly tier: number;
  /** The owner's live Mehet on one of the lead's plans (ADR-0549): it keeps its picture, and it counts. */
  readonly kept: boolean;
  readonly at: number;
  /** The lead's address may go out (sendableLeadSql); unset = true (every lead alike, the old order). */
  readonly sendable?: boolean;
}

/** Whether `u` holds a place against a lead of standing `selfSendable` (the ban side of the ceiling). Pure. */
export function countsAgainst(u: Pick<LibraryHeroUse, "kept" | "sendable">, selfSendable: boolean): boolean {
  return u.kept || u.sendable !== false || !selfSendable;
}

/**
 * THE LIVE PLANS ON LIBRARY PICTURES: a plan not rejected, opening on a library landscape (inputs.baseHeroFile — the render's
 * stamp), not already marked for a new picture (inputs.barrenHero), of a lead not yet written to, and either in the chain
 * (the send queue, the owner's page, a chain hold) or rendered in the last LIBRARY_HERO_FRESH_DAYS days.
 */
export async function liveLibraryHeroUses(): Promise<LibraryHeroUse[]> {
  return liveHeroUses(sql`a.inputs->>'baseHeroFile'`);
}

/**
 * THE LIVE PLANS ON TOWN PICTURES (coordinator 12-06, QA-3: Komiža — 6 plans on one aerial view, Mezőkövesd 2): the same live
 * plans as liveLibraryHeroUses, keyed by the page's town hero (siteData.townPhoto — its Commons page, else its URL).
 */
export async function liveTownHeroUses(): Promise<LibraryHeroUse[]> {
  return liveHeroUses(sql`coalesce(a.inputs->'siteData'->'townPhoto'->>'pageUrl', a.inputs->'siteData'->'townPhoto'->>'url')`);
}

/** The key a town hero counts under (liveTownHeroUses): its Commons page, else its URL. */
export function townHeroKey(p: { readonly pageUrl?: string; readonly url: string }): string {
  return p.pageUrl || p.url;
}

async function liveHeroUses(fileExpr: ReturnType<typeof sql>): Promise<LibraryHeroUse[]> {
  const notes = sql.join([...CHAIN_WAIT_NOTES]);
  const sendable = await sendableLeadSql(sql.ref("a.lead_id"));
  const rows = await sql<{ id: string; lead_id: string; f: string; city: string | null; tier: number; kept: boolean; at: Date; sendable: boolean }>`
    select a.id, a.lead_id, ${fileExpr} as f, a.inputs->'siteData'->'place'->>'city' as city, ${sendable} as sendable,
      case when exists (select 1 from outreach_dispatch d where d.lead_id = a.lead_id and d.status = 'queued') then 0
           when exists (select 1 from outreach_dispatch d where d.lead_id = a.lead_id and d.status = 'held'
             and (d.note in (${notes}) or d.note like ${QA_HOLD_PREFIX + "%"} or d.note like ${GATE_HOLD_PREFIX + "%"} or d.note like 'FŐKÉP:%' or d.note like 'SZOBÁK:%')) then 1
           else 2 end as tier,
      exists (select 1 from mock_artifact oa where oa.lead_id = a.lead_id and oa.status <> 'rejected'
        and (oa.inputs->'ownerApproval'->>'mtime') is not null
        and (oa.inputs->'ownerApproval'->>'mtime')::numeric = coalesce(oa.inputs->>'fileMtime', oa.inputs->'renderGate'->>'mtime')::numeric) as kept,
      coalesce(to_timestamp((a.inputs->>'fileMtime')::numeric), a.generated_at) as at
    from mock_artifact a
    where a.status <> 'rejected' and ${fileExpr} is not null
      and not (coalesce(a.inputs, '{}'::jsonb) ? 'barrenHero')
      and not exists (select 1 from outreach_dispatch s where s.lead_id = a.lead_id and s.status = 'sent')
      and (exists (select 1 from outreach_dispatch d where d.lead_id = a.lead_id and (d.status = 'queued' or (d.status = 'held'
             and (d.note in (${notes}) or d.note like ${QA_HOLD_PREFIX + "%"} or d.note like ${GATE_HOLD_PREFIX + "%"} or d.note like 'FŐKÉP:%' or d.note like 'SZOBÁK:%'))))
        or coalesce(to_timestamp((a.inputs->>'fileMtime')::numeric), a.generated_at) > now() - make_interval(days => ${LIBRARY_HERO_FRESH_DAYS}))`.execute(db);
  return rows.rows.map((r) => ({ planId: r.id, leadId: r.lead_id, file: r.f, town: settlementKey(r.city), tier: Number(r.tier), kept: r.kept === true, at: new Date(r.at).getTime(), sendable: r.sendable !== false }));
}

/**
 * WHO KEEPS A PICTURE (rule 1, the stored plans): per library picture its leads in order — the owner's live Mehet first (it
 * stands), then a lead whose address may go out (sendable, 2027-01-01), then the send queue, the owner's page / chain, the fresh
 * plans; the earlier first — and the first
 * LIBRARY_HERO_LIVE_MAX leads of distinct settlements keep it. Returns the leads over the ceiling, with the reason; a kept
 * (Mehet) lead is never among them.
 */
export function libraryHeroOverCap(
  uses: readonly LibraryHeroUse[],
  max = LIBRARY_HERO_LIVE_MAX,
  opts: { readonly oneLeadPerTown?: boolean; readonly label?: string } = {},
): Map<string, { file: string; why: string }> {
  const oneLeadPerTown = opts.oneLeadPerTown ?? true;
  const label = opts.label ?? "könyvtári nyitókép";
  const byFile = new Map<string, Map<string, LibraryHeroUse>>();
  for (const u of uses) {
    const leads = byFile.get(u.file) ?? new Map<string, LibraryHeroUse>();
    const had = leads.get(u.leadId);
    // a lead's best standing among its plans
    if (!had || Number(u.kept) > Number(had.kept) || u.tier < had.tier || (u.tier === had.tier && u.at < had.at)) leads.set(u.leadId, had ? { ...u, kept: u.kept || had.kept, tier: Math.min(u.tier, had.tier), at: Math.min(u.at, had.at), sendable: u.sendable !== false && had.sendable !== false } : u);
    byFile.set(u.file, leads);
  }
  const over = new Map<string, { file: string; why: string }>();
  for (const [file, leads] of byFile) {
    const order = [...leads.values()].sort((a, b) => Number(b.kept) - Number(a.kept) || Number(b.sendable !== false) - Number(a.sendable !== false) || a.tier - b.tier || a.at - b.at || a.leadId.localeCompare(b.leadId));
    const towns = new Set<string>();
    let kept = 0;
    for (const u of order) {
      const sameTown = oneLeadPerTown && u.town !== "" && towns.has(u.town);
      if (u.kept || (!sameTown && kept < max)) {
        kept++;
        if (u.town) towns.add(u.town);
        continue;
      }
      over.set(u.leadId, { file, why: sameTown ? `${label}: ugyanezen a településen már egy másik terv nyit vele (${file})` : `${label}: már ${max} élő terv nyit vele (${file})` });
    }
  }
  return over;
}

/**
 * THE LIBRARY PICTURES THIS LEAD'S RENDER MAY NOT TAKE (rules 1 + 2): the owner's refused ones, the ones LIBRARY_HERO_LIVE_MAX
 * other leads' live plans open on, and the ones another lead of the same settlement opens on. `uses`/`refused` may be given
 * (a batch reads them once). For a lead whose address may go out (`sendable`, read when not given) a lead below the source floor
 * holds no place (countsAgainst): the picture opens, and the sweep moves the other one on (libraryHeroOverCap's order).
 */
export async function libraryHeroBan(
  sd: Pick<SiteData, "place">,
  leadId: string,
  pre: { readonly uses?: readonly LibraryHeroUse[]; readonly refused?: ReadonlyMap<string, string>; readonly sendable?: boolean } = {},
): Promise<string[]> {
  const [uses, refused, self] = await Promise.all([pre.uses ?? liveLibraryHeroUses(), pre.refused ?? ownerRefusedLibraryHeroes(), pre.sendable ?? leadSendable(leadId)]);
  const town = settlementKey(sd.place?.city);
  const leads = new Map<string, Set<string>>();
  const townTaken = new Set<string>();
  for (const u of uses) {
    if (u.leadId === leadId || !countsAgainst(u, self)) continue;
    (leads.get(u.file) ?? leads.set(u.file, new Set()).get(u.file)!).add(u.leadId);
    if (town && u.town === town) townTaken.add(u.file);
  }
  const ban = new Set<string>(refused.keys());
  for (const [f, ls] of leads) if (ls.size >= LIBRARY_HERO_LIVE_MAX) ban.add(f);
  for (const f of townTaken) ban.add(f);
  return [...ban].sort();
}

/** The library pictures other leads' live plans already open on (the render puts them behind an unused one: the spread). */
export function libraryHeroUsed(uses: readonly LibraryHeroUse[], leadId: string): string[] {
  return [...new Set(uses.filter((u) => u.leadId !== leadId).map((u) => u.file))].sort();
}

/** The render's site data with the day's cap and the hard ban (only for a plan that may open on a library landscape). */
export async function withBaseHeroCap(sd: SiteData, leadId: string): Promise<SiteData> {
  const { baseHeroAvoid: _old, baseHeroBan: _oldBan, baseHeroRefused: _oldRef, ...rest } = sd;
  const [uses, refused, sendable] = await Promise.all([liveLibraryHeroUses().catch(() => null), ownerRefusedLibraryHeroes().catch(() => null), leadSendable(leadId)]);
  const [daily, ban] = await Promise.all([
    baseHeroDailyAvoid(sd.place?.country ?? sd.country, leadId).catch(() => [] as string[]),
    // no reading (a DB hiccup) → no ban this render; the stored-plan sweep (markLibraryHeroPlans) meets it afterwards
    uses ? libraryHeroBan(sd, leadId, { uses, sendable, ...(refused ? { refused } : {}) }).catch(() => [] as string[]) : Promise.resolve([] as string[]),
  ]);
  // the supply count's reason (baseHeroStamp): which of the banned ones the owner refused („ban”), the rest is the ceiling („cap”)
  const banRefused = refused ? ban.filter((f) => refused.has(f)) : [];
  // the spread: a picture another live plan opens on goes behind an unused one of the unit (it may still open, under the ceiling)
  const avoid = [...new Set([...daily, ...(uses ? libraryHeroUsed(uses, leadId) : [])])];
  return { ...rest, ...(avoid.length ? { baseHeroAvoid: avoid } : {}), ...(ban.length ? { baseHeroBan: ban } : {}), ...(banRefused.length ? { baseHeroRefused: banRefused } : {}) } as SiteData;
}

/** Why a plan waits for a library picture (the supply count — coordinator 12-06: „okkal együtt, tájegységenként és szigetenként”). */
export type BaseHeroWaitWhy = "ban" | "cap" | "shore" | "island" | "none";

/**
 * The stored plan's stamp: the library landscape it opened on today, or every key cleared (JSON drops undefined) — and, when the
 * plan has no hero of its own and no library picture may open it while some would without a rule, the wait:
 * `baseHeroWait` (the lead's landscape unit), `baseHeroWaitWhy` — „ban” (every picture in reach is one the owner refused),
 * „cap” (the live-plan ceiling took the rest), „shore” (the unit's pictures show water the lead is not by: a sea picture inland, a
 * lake picture off the shore — engine/stock.shoreRefusal), „island” (the unit's pictures are another island's or the mainland's,
 * or an island's on the mainland), „none” (the unit has no picture by any rule — the gatherer's first target) — and `baseHeroWaitIsland` (the lead's island on the shore map). The supply count per unit,
 * reason and island (libraryHeroWaitBreakdown → scripts/library-hero-cap.mts supply) tells the gatherer what to bring.
 */
export function baseHeroStamp(
  sd: SiteData,
  now = new Date(),
): { baseHeroFile?: string; baseHeroDay?: string; baseHeroWait?: string; baseHeroWaitWhy?: BaseHeroWaitWhy; baseHeroWaitIsland?: string } {
  const clear = { baseHeroWait: undefined, baseHeroWaitWhy: undefined, baseHeroWaitIsland: undefined };
  const f = libraryLandscapeOf(renderedHeroUrl(sd));
  if (f) return { baseHeroFile: f, baseHeroDay: budapestIsoDay(now), ...clear };
  // no opening picture: none rendered, or only an own photo below the opening bar with no town picture (12-07, quality
  // coordinator: 153 rows held „nincs nyitókép: a saját képek a mérce alatt” were never in the count — the page rendered the
  // dim own photo, and a unit with no picture at all had no reason) → „none” when the unit has no picture by any rule
  const noOpening = !renderedHeroUrl(sd) || ((sd as { ownHeroBelowBar?: boolean }).ownHeroBelowBar === true && !sd.townPhoto);
  const why = noOpening && baseHeroPool(sd).length === 0 ? (baseHeroWaitWhyOf(sd) ?? "none") : null;
  if (!why) return { baseHeroFile: undefined, baseHeroDay: undefined, ...clear };
  const island = leadIsland(sd);
  return {
    baseHeroFile: undefined,
    baseHeroDay: undefined,
    baseHeroWait: leadUnit(sd) ?? String(sd.place?.country ?? sd.country ?? "?"),
    baseHeroWaitWhy: why,
    baseHeroWaitIsland: island ?? undefined,
  };
}

/** The reason an empty pool waits (null: the unit has no picture at all — nothing to wait for by these rules). */
function baseHeroWaitWhyOf(sd: SiteData): BaseHeroWaitWhy | null {
  const banned = sd.baseHeroBan ?? [];
  if (banned.length && baseHeroPool(sd, undefined, { ignoreBan: true }).length > 0) {
    const refused = new Set(sd.baseHeroRefused ?? []);
    // without the ceiling (only the owner's refusals kept) a picture would open → the ceiling is the reason
    return baseHeroPool({ ...sd, baseHeroBan: banned.filter((b) => refused.has(b)) } as SiteData).length > 0 ? "cap" : "ban";
  }
  const blocked = baseHeroPool(sd, undefined, { ignoreBan: true, ignoreShore: true });
  if (!blocked.length) return null;
  // the water rule took them: „island” when every refusal is the island part, else „shore”
  return blocked.every((e) => /sziget/.test(shoreRefusal(sd, e) ?? "")) ? "island" : "shore";
}

/** The site data as stored: the render-only cap lists stripped. */
export function withoutBaseHeroCap(sd: SiteData): SiteData {
  const { baseHeroAvoid: _a, baseHeroBan: _b, baseHeroRefused: _r, ...rest } = sd;
  return rest as SiteData;
}

/** How many plans one firing marks at most for a new picture (each is a re-render for the refresh). */
export const LIBRARY_MARK_BATCH = 200;

/**
 * THE STORED PLANS MEET BOTH RULES (owner 12-06; the chain's barren-hero re-render path — never a hand swap): every live
 * plan on a refused library picture, or of a lead over the ceiling (libraryHeroOverCap), gets inputs.barrenHero = the reason —
 * it is no longer current (mockPhotoGate.MOCK_CURRENT_GENERATOR_SQL: off the owner's page), the refresh re-renders it with
 * the ban (withBaseHeroCap: the unit's next picture, or none — it waits), and the gate judges it again. The owner's live
 * Mehet stands (ADR-0549): such a plan is neither marked nor moved. `dry`: count only.
 */
export async function markLibraryHeroPlans(opts: { readonly dry?: boolean; readonly limit?: number } = {}): Promise<{ refused: number; overCap: number; wake: number; marked: number; keptOnRefused: number }> {
  const [uses, refused] = await Promise.all([liveLibraryHeroUses(), ownerRefusedLibraryHeroes()]);
  const live = uses.filter((u) => !refused.has(u.file));
  const over = libraryHeroOverCap(live);
  const marks = new Map<string, string>();
  let keptOnRefused = 0;
  for (const u of uses) {
    if (u.kept) {
      if (refused.has(u.file)) keptOnRefused++;
      continue;
    }
    const why = refused.get(u.file) ?? over.get(u.leadId)?.why;
    if (why && (refused.has(u.file) || over.get(u.leadId)?.file === u.file)) marks.set(u.planId, why);
  }
  const refusedN = uses.filter((u) => !u.kept && refused.has(u.file)).length;
  const overN = uses.filter((u) => !u.kept && !refused.has(u.file) && over.get(u.leadId)?.file === u.file).length;
  // THE WAITING LEADS GET A NEW PICTURE IN ORDER (coordinator 12-06: „tájegységenként az előrébb sorolt lead kapja meg elsőként
  // a frissen beérkező tárképet”): a plan waiting for a picture (inputs.baseHeroWait) whose unit has room again (a new library
  // picture, or a lead that left) is marked for the re-render — the send queue first, then the owner's page / the chain, then
  // the earlier — and only as many as the room takes (each one is counted as if it already opened), so a later lead never
  // takes the picture an earlier one waits for.
  const after = uses.filter((u) => !marks.has(u.planId));
  const woken = new Set<string>();
  let wake = 0;
  for (const w of await waitingLibraryHeroPlans()) {
    if (woken.has(w.leadId)) {
      marks.set(w.planId, LIBRARY_WAKE_WHY);
      continue;
    }
    const ban = await libraryHeroBan(w.sd, w.leadId, { uses: after, refused, sendable: w.sendable });
    const next = baseHeroPool({ ...w.sd, baseHeroBan: ban, baseHeroAvoid: libraryHeroUsed(after, w.leadId) } as SiteData)[0];
    if (!next) continue;
    woken.add(w.leadId);
    wake++;
    marks.set(w.planId, LIBRARY_WAKE_WHY);
    after.push({ planId: w.planId, leadId: w.leadId, file: next.file, town: settlementKey(w.sd.place?.city), tier: w.tier, kept: false, at: Date.now(), sendable: w.sendable });
  }
  let marked = 0;
  if (!opts.dry) {
    for (const [id, why] of [...marks].slice(0, opts.limit ?? LIBRARY_MARK_BATCH)) {
      await db
        .updateTable("mock_artifact")
        .set({ inputs: sql`coalesce(inputs, '{}'::jsonb) || ${JSON.stringify({ barrenHero: why })}::jsonb` as never })
        .where("id", "=", id)
        .where(sql<boolean>`not (coalesce(inputs, '{}'::jsonb) ? 'barrenHero')`)
        .execute();
      marked++;
    }
  }
  return { refused: refusedN, overCap: overN, wake, marked, keptOnRefused };
}

/** The mark of a waiting plan whose unit has room again (markLibraryHeroPlans). */
export const LIBRARY_WAKE_WHY = "nyitóképre várt — a tájegységben újra van szabad kiváló tárkép";

/** A plan waiting for a library picture: its lead, its stored site data, its standing. */
interface WaitingPlan {
  readonly planId: string;
  readonly leadId: string;
  readonly sd: SiteData;
  readonly tier: number;
  readonly sendable: boolean;
}

/**
 * The plans waiting for a library picture (inputs.baseHeroWait), in the order they get one: a lead whose address may go out
 * first (2027-01-01), then queue → page / chain → fresh, earlier first.
 */
async function waitingLibraryHeroPlans(): Promise<WaitingPlan[]> {
  const notes = sql.join([...CHAIN_WAIT_NOTES]);
  const chain = sql`(d.note in (${notes}) or d.note like ${QA_HOLD_PREFIX + "%"} or d.note like ${GATE_HOLD_PREFIX + "%"} or d.note like 'FŐKÉP:%' or d.note like 'SZOBÁK:%')`;
  const sendable = await sendableLeadSql(sql.ref("a.lead_id"));
  const rows = await sql<{ id: string; lead_id: string; sd: unknown; tier: number; sendable: boolean }>`
    select a.id, a.lead_id, a.inputs->'siteData' as sd, ${sendable} as sendable,
      case when exists (select 1 from outreach_dispatch d where d.lead_id = a.lead_id and d.status = 'queued') then 0
           when exists (select 1 from outreach_dispatch d where d.lead_id = a.lead_id and d.status = 'held' and ${chain}) then 1 else 2 end as tier
    from mock_artifact a
    where a.status <> 'rejected' and a.inputs->>'baseHeroWait' is not null
      and not (coalesce(a.inputs, '{}'::jsonb) ? 'barrenHero')
      and not exists (select 1 from outreach_dispatch s where s.lead_id = a.lead_id and s.status = 'sent')
      and exists (select 1 from outreach_dispatch d where d.lead_id = a.lead_id and (d.status = 'queued' or (d.status = 'held' and ${chain})))
    order by 4 desc, 5, coalesce(to_timestamp((a.inputs->>'fileMtime')::numeric), a.generated_at), a.lead_id`.execute(db);
  return rows.rows.filter((r) => r.sd && typeof r.sd === "object").map((r) => ({ planId: r.id, leadId: r.lead_id, sd: r.sd as SiteData, tier: Number(r.tier), sendable: r.sendable !== false }));
}

/**
 * THE HOURLY WAITING COUNT (coordinator 12-06, for the 08/20 report): per landscape unit, how many leads wait for an opening
 * picture because of the ceiling / the refusal — the leads of the chain (inputs.baseHeroWait). Appended to `file` at most once
 * an hour (the dispatcher calls it every firing); read with scripts/library-hero-cap.mts supply|history.
 */
export async function libraryHeroWaitCounts(): Promise<Record<string, number>> {
  const rows = await sql<{ unit: string; n: number }>`select a.inputs->>'baseHeroWait' as unit, count(distinct a.lead_id)::int as n from mock_artifact a
    where a.status <> 'rejected' and a.inputs->>'baseHeroWait' is not null
      and not exists (select 1 from outreach_dispatch s where s.lead_id = a.lead_id and s.status = 'sent')
    group by 1 order by 2 desc, 1`.execute(db);
  return Object.fromEntries(rows.rows.map((r) => [r.unit, Number(r.n)]));
}

/**
 * One line of the supply breakdown: the unit, the reason, the island (the shore map's key, "" = the mainland) and the leads;
 * `sendable` = those of them whose address may go out now (sendableLeadSql, 2027-01-01 — the gatherer's first target: a picture
 * there is a letter the warm-up box can send).
 */
export interface LibraryWaitRow {
  readonly unit: string;
  readonly why: string;
  readonly island: string;
  readonly n: number;
  readonly sendable: number;
}

/**
 * THE SUPPLY BREAKDOWN (coordinator 12-06: „okkal együtt (ban, cap, shore, island), tájegységenként és szigetenként” — the gatherer
 * brings pictures by it): the waiting leads per unit × reason × island. A plan stamped before the reason existed counts as
 * „ban” (the only reason then was the ceiling / the refusal together).
 */
export async function libraryHeroWaitBreakdown(): Promise<LibraryWaitRow[]> {
  const sendable = await sendableLeadSql(sql.ref("a.lead_id"));
  const rows = await sql<{ unit: string; why: string; island: string; n: number; sendable: number }>`select a.inputs->>'baseHeroWait' as unit,
      coalesce(a.inputs->>'baseHeroWaitWhy', 'ban') as why, coalesce(a.inputs->>'baseHeroWaitIsland', '') as island,
      count(distinct a.lead_id)::int as n, count(distinct a.lead_id) filter (where ${sendable})::int as sendable from mock_artifact a
    where a.status <> 'rejected' and a.inputs->>'baseHeroWait' is not null
      and not exists (select 1 from outreach_dispatch s where s.lead_id = a.lead_id and s.status = 'sent')
    group by 1, 2, 3 order by 5 desc, 4 desc, 1, 2, 3`.execute(db);
  return rows.rows.map((r) => ({ unit: r.unit, why: r.why, island: r.island, n: Number(r.n), sendable: Number(r.sendable) }));
}

/** The sendable waiting leads per unit (the breakdown summed; most first). Pure. */
export function sendableWaitByUnit(detail: readonly LibraryWaitRow[]): Record<string, number> {
  const by = new Map<string, number>();
  for (const r of detail) if (r.sendable > 0) by.set(r.unit, (by.get(r.unit) ?? 0) + r.sendable);
  return Object.fromEntries([...by].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
}

/**
 * The time of the log's last WHOLE line, or NaN. A line cut short (a firing killed mid-append — prod 12-26 07:34: the maintain
 * unit ran out of memory inside the write) is passed over, never a reason to stop: before 2027-01-01 the JSON.parse threw on it,
 * the caller's catch swallowed it, and the count was never written again (six days dark while 2 700 rows waited). Pure.
 */
export function lastLogAt(text: string): number {
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i]!.trim();
    if (!l) continue;
    try {
      const at = Date.parse((JSON.parse(l) as { at?: string }).at ?? "");
      if (Number.isFinite(at)) return at;
    } catch {
      // a torn line: look at the one before it
    }
  }
  return NaN;
}

export const LIBRARY_WAIT_LOG = "out/library-hero-wait.jsonl";

/** Append the hourly count (once an hour); returns the line written, or null when the last one is under an hour old. */
export async function logLibraryHeroWaitHourly(file = LIBRARY_WAIT_LOG, now = new Date()): Promise<{ at: string; total: number; units: Record<string, number>; sendable: Record<string, number>; detail: LibraryWaitRow[] } | null> {
  const abs = path.resolve(process.cwd(), file);
  let torn = false;
  if (existsSync(abs)) {
    const text = readFileSync(abs, "utf8");
    const at = lastLogAt(text);
    if (Number.isFinite(at) && now.getTime() - at < 55 * 60_000) return null;
    // a torn last line ends without its newline: the new line starts on a line of its own
    torn = text.length > 0 && !text.endsWith("\n");
  }
  const units = await libraryHeroWaitCounts();
  const detail = await libraryHeroWaitBreakdown().catch(() => [] as LibraryWaitRow[]);
  const line = { at: now.toISOString(), total: Object.values(units).reduce((a, b) => a + b, 0), units, sendable: sendableWaitByUnit(detail), detail };
  mkdirSync(path.dirname(abs), { recursive: true });
  appendFileSync(abs, `${torn ? "\n" : ""}${JSON.stringify(line)}\n`);
  return line;
}

/** One town picture opens at most this many LIVE plans at a time (coordinator 12-06, QA-3: the library's ceiling, the same 3). */
/** The town picture keeps the owner's 12-06 ceiling (the 12-08 raise was for the library picture only). */
export const TOWN_HERO_LIVE_MAX = 3;

/**
 * THE TOWN PICTURES THIS LEAD'S PAGE MAY NOT OPEN ON (townHeroKey): the ones TOWN_HERO_LIVE_MAX other leads' live plans open on.
 * (Every lead of a town shares its set, so the library's „one lead per settlement” rule does not apply here.) For a lead whose
 * address may go out (`selfSendable`) a lead below the source floor holds no place (countsAgainst — 2027-01-01).
 */
export function townHeroBan(uses: readonly LibraryHeroUse[], leadId: string, max = TOWN_HERO_LIVE_MAX, selfSendable = false): Set<string> {
  const leads = new Map<string, Set<string>>();
  for (const u of uses) {
    if (u.leadId === leadId || !countsAgainst(u, selfSendable)) continue;
    (leads.get(u.file) ?? leads.set(u.file, new Set()).get(u.file)!).add(u.leadId);
  }
  return new Set([...leads].filter(([, ls]) => ls.size >= max).map(([f]) => f));
}

/** The mark's reason prefix of a plan over the town picture's ceiling. */
export const TOWN_HERO_CAP_LABEL = "településkép-nyitókép";

/**
 * THE STORED PLANS MEET THE TOWN PICTURE'S CEILING (coordinator 12-06, QA-3; the chain's barren-hero re-render path, never a
 * hand swap): per town picture its leads in order (the owner's live Mehet first — it stands, ADR-0549 —, then the send queue,
 * the owner's page / chain, the fresh plans, the earlier first); a lead past the first TOWN_HERO_LIVE_MAX gets inputs.barrenHero
 * + townRepickDue — the refresh takes the town's next excellent picture under the ceiling (townHero.townPhotosForMock), else
 * the landscape unit's library picture (withBaseHeroCap), else the plan waits. `dry`: count only.
 */
export async function markTownHeroPlans(opts: { readonly dry?: boolean; readonly limit?: number } = {}): Promise<{ overCap: number; byTier: Record<string, number>; marked: number }> {
  // rules 13 (12-10, owner): a PROVEN picture of the town (town_photo_set hero with proven) has no ceiling — its uses do not count
  const provenRows = await sql<{ k: string }>`
    select coalesce(h->>'pageUrl', h->>'url') as k from town_photo_set, jsonb_array_elements(heroes) h where (h->>'proven')::boolean is true`.execute(db);
  const provenKeys = new Set(provenRows.rows.map((r) => r.k));
  const uses = (await liveTownHeroUses()).filter((u) => !provenKeys.has(u.file));
  const over = libraryHeroOverCap(uses, TOWN_HERO_LIVE_MAX, { oneLeadPerTown: false, label: TOWN_HERO_CAP_LABEL });
  const marks = new Map<string, string>();
  const byTier: Record<string, number> = {};
  for (const u of uses) {
    const o = over.get(u.leadId);
    if (u.kept || !o || o.file !== u.file) continue;
    marks.set(u.planId, o.why);
    const t = u.tier === 0 ? "kiküldési sor" : u.tier === 1 ? "tulaj lapja / lánc" : "friss";
    byTier[t] = (byTier[t] ?? 0) + 1;
  }
  let marked = 0;
  if (!opts.dry) {
    for (const [id, why] of [...marks].slice(0, opts.limit ?? LIBRARY_MARK_BATCH)) {
      await db
        .updateTable("mock_artifact")
        .set({ inputs: sql`coalesce(inputs, '{}'::jsonb) || ${JSON.stringify({ barrenHero: why, townRepickDue: true })}::jsonb` as never })
        .where("id", "=", id)
        .where(sql<boolean>`not (coalesce(inputs, '{}'::jsonb) ? 'barrenHero')`)
        .execute();
      marked++;
    }
  }
  return { overCap: marks.size, byTier, marked };
}
