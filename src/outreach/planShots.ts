// THE PLAN CARDS' PICTURES (Production coordinator 12-14, owner: „a második tervnél sehol nincs
// mintakép”). The lead's page shows every plan of a multi-plan link as a card with its cached hero
// shot (planSwitcher.ts, plansForPage in console/server.ts) — and the shot was only ever made for
// the plan the SEND path took a picture of (plan 1, ensureHeroShot in sendBatch). Measured live
// 2026-12-14: of ~3400 second plans 18 had a shot (no shot ever: 3310), and 1300 first plans had
// lost theirs to a later re-render (the shot is keyed by the mock file's mtime).
//
// This walks the links a lead can open — sent, or waiting on the send queue — and renders the
// MISSING shots through the one existing path (heroShot.ensureHeroShotDetailed: cached, one
// Chromium at a time, first-screen images proven). The page only ever reads the cache (Elek
// FK-004 H1 stands: a page load never renders); the link and the letter do not change.
//
// A failed render (a portal photo down, …) is remembered on disk per artifact + mock mtime, so the
// next firing does not spend its budget on it again; a re-rendered mock (new mtime) is tried anew.

import { readFile, stat, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { sql } from "kysely";
import { db } from "../db/client.js";
import { ensureHeroShotDetailed, heroShotState, type HeroShotState } from "./heroShot.js";
import { listProspectPlans, type ProspectPlan } from "./planSet.js";

/** A sent link older than this is not looked after (its lead had their visit long ago). */
export const PLAN_SHOT_SENT_DAYS = 90;
/** A failed shot is retried after this long for the same mock file. */
export const PLAN_SHOT_RETRY_MS = 24 * 3600_000;

const MEMO_FILE = path.resolve(process.cwd(), "sites/_outreach-shots/.plan-shots-failed.json");

export interface FailMemo {
  [artifactId: string]: { mtime: number; at: number; code: string };
}

export interface PlanShotCandidate {
  readonly prospectId: string;
  readonly plan: ProspectPlan;
  /** The mock file's mtime in seconds (the shot's cache key); null = no file. */
  readonly mtime: number | null;
  readonly state: HeroShotState;
}

/**
 * Which plans need a render now — pure, so the check can feed it states. A plan is due when its
 * shot is not ready, nobody is rendering it, its mock file exists, and it has not failed for this
 * same file within the retry window. Order is kept (the caller sorts by priority) and an artifact
 * appears once even if two links share it.
 */
export function duePlanShots(cands: readonly PlanShotCandidate[], memo: FailMemo, now: number): PlanShotCandidate[] {
  const seen = new Set<string>();
  const out: PlanShotCandidate[] = [];
  for (const c of cands) {
    const id = c.plan.artifactId;
    if (seen.has(id)) continue;
    seen.add(id);
    if (c.state.kind === "ready" || c.state.kind === "running") continue;
    if (c.mtime == null) continue;
    if (c.state.kind === "failed" && (c.state.fail.code === "no-artifact" || c.state.fail.code === "no-mock-file")) continue;
    const m = memo[id];
    if (m && m.mtime === c.mtime && now - m.at < PLAN_SHOT_RETRY_MS) continue;
    out.push(c);
  }
  return out;
}

async function readMemo(): Promise<FailMemo> {
  try {
    return JSON.parse(await readFile(MEMO_FILE, "utf8")) as FailMemo;
  } catch {
    return {};
  }
}

async function writeMemo(memo: FailMemo, now: number): Promise<void> {
  // Old entries go: a memo older than the retry window decides nothing any more.
  for (const [k, v] of Object.entries(memo)) if (now - v.at >= PLAN_SHOT_RETRY_MS) delete memo[k];
  await mkdir(path.dirname(MEMO_FILE), { recursive: true });
  await writeFile(MEMO_FILE, JSON.stringify(memo));
}

async function mockMtime(artifactPath: string): Promise<number | null> {
  try {
    return Math.floor((await stat(path.resolve(process.cwd(), artifactPath))).mtimeMs / 1000);
  } catch {
    return null;
  }
}

/**
 * The links a lead can open, most urgent first: the send queue's rows (about to go out), then the
 * sent links, newest first. Every plan of a link counts — plan 1 too (its shot may be stale).
 */
async function openableLinks(): Promise<{ id: string; artifactId: string; artifactPath: string }[]> {
  const since = new Date(Date.now() - PLAN_SHOT_SENT_DAYS * 86_400_000);
  const rows = await db
    .selectFrom("prospect")
    .innerJoin("mock_artifact", "mock_artifact.id", "prospect.mock_artifact_id")
    .leftJoin("outreach_dispatch", (j) =>
      j.onRef("outreach_dispatch.prospect_id", "=", "prospect.id").on("outreach_dispatch.status", "in", ["queued", "sending", "held"]),
    )
    .select([
      "prospect.id as id",
      "mock_artifact.id as artifactId",
      "mock_artifact.path as artifactPath",
      sql<number>`case when ${sql.ref("outreach_dispatch.id")} is not null then 0 else 1 end`.as("rank"),
      sql<Date>`coalesce(prospect.sent_at, prospect.email_sent_at, prospect.sms_sent_at, prospect.mms_sent_at, prospect.created_at)`.as("at"),
    ])
    .where("mock_artifact.path", "is not", null)
    .where((eb) =>
      eb.or([
        eb("outreach_dispatch.id", "is not", null),
        eb(sql`coalesce(prospect.sent_at, prospect.email_sent_at, prospect.sms_sent_at, prospect.mms_sent_at)`, ">", since),
      ]),
    )
    .orderBy("rank")
    .orderBy("at", "desc")
    .execute();
  const seen = new Set<string>();
  const out: { id: string; artifactId: string; artifactPath: string }[] = [];
  for (const r of rows) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    out.push({ id: r.id, artifactId: r.artifactId, artifactPath: r.artifactPath! });
  }
  return out;
}

export interface PlanShotRun {
  links: number;
  plans: number;
  ready: number;
  due: number;
  rendered: number;
  failed: number;
  left: number;
}

/**
 * One firing: measure every plan of every openable link, then render the due ones in priority
 * order until the budget runs out. Returns the counts the unit's log line carries.
 */
export async function fillPlanShots(budgetMs: number, opts: { dryRun?: boolean } = {}): Promise<PlanShotRun> {
  const started = Date.now();
  const links = await openableLinks();
  const cands: PlanShotCandidate[] = [];
  for (const l of links) {
    const plans = await listProspectPlans(l.id, { artifactId: l.artifactId, artifactPath: l.artifactPath });
    if (plans.length < 2) continue; // a one-plan link shows no cards
    for (const plan of plans) {
      cands.push({ prospectId: l.id, plan, mtime: await mockMtime(plan.artifactPath), state: await heroShotState(plan.artifactId) });
    }
  }
  const memo = await readMemo();
  const due = duePlanShots(cands, memo, Date.now());
  const run: PlanShotRun = {
    links: new Set(cands.map((c) => c.prospectId)).size,
    plans: cands.length,
    ready: cands.filter((c) => c.state.kind === "ready").length,
    due: due.length,
    rendered: 0,
    failed: 0,
    left: due.length,
  };
  if (opts.dryRun) return run;
  for (const c of due) {
    if (Date.now() - started >= budgetMs) break;
    const r = await ensureHeroShotDetailed(c.plan.artifactId);
    run.left--;
    if (r.path) {
      run.rendered++;
      delete memo[c.plan.artifactId];
    } else {
      run.failed++;
      memo[c.plan.artifactId] = { mtime: c.mtime!, at: Date.now(), code: r.fail?.code ?? "error" };
      console.error(`[plan-shots] ${c.plan.artifactId} (${c.prospectId.slice(0, 8)} ${c.plan.n}. terv): ${r.fail?.code ?? "?"} ${"detail" in (r.fail ?? {}) ? (r.fail as { detail: string }).detail : ""}`); // i18n-exempt: operator log
    }
  }
  await writeMemo(memo, Date.now());
  return run;
}
