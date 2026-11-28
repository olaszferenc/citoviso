// The work queue of the separate worker (ADR-0497, migration 0159, tulaj 2026-11-26: „a deploy
// prioritást élvez”). The console ENQUEUES and READS; the worker (src/worker/main.ts, its own
// systemd service) claims and runs. A console restart never touches running work.
//
// A job is small and resumable by construction: a scout job is ONE tile, a scrape job one
// region whose batches are each committed (ADR-0331 checkpoint + store-dedup). Enqueueing the
// same work twice is one job (dedupe_key, unique among queued/running rows).

import { sql, type RawBuilder } from "kysely";
import { db } from "../db/client.js";
import { dedupeKeyOf, type WorkKind } from "./kinds.js";

export type { WorkKind } from "./kinds.js";

export interface ScrapePayload {
  readonly region: string;
  readonly cap?: number | null;
  readonly scout?: string | null;
  /** Set by the resumer: the interrupted scrape_run this job continues, and the attempt. */
  readonly resumeOf?: string | null;
  readonly attempt?: number;
}

/** A mock generation (ADR-0513): the lead, the picked templates, the run's options and who asked. */
export interface GeneratePayload {
  readonly lead: string;
  readonly templates: readonly (string | null)[];
  readonly curatorPrompt?: string | null;
  readonly curatorCopy?: Record<string, unknown> | null;
  readonly actor: Record<string, unknown>;
  /** Set only by the restart probe: its own worker takes it, a real worker never. */
  readonly probe?: string | null;
}

/** A mock's text rewrite (ADR-0513). */
export interface RecopyPayload {
  readonly artifact: string;
  readonly lead: string;
  readonly prompt?: string | null;
  readonly actor: Record<string, unknown>;
  readonly probe?: string | null;
}

export type AnyPayload = ScrapePayload | GeneratePayload | RecopyPayload;

export interface WorkJobView {
  readonly id: string;
  readonly kind: WorkKind;
  readonly payload: ScrapePayload;
  readonly status: "queued" | "running" | "done" | "failed" | "interrupted";
  readonly createdAt: Date;
  readonly startedAt: Date | null;
  readonly finishedAt: Date | null;
  readonly exitCode: number | null;
  readonly log: readonly string[];
}

/**
 * Enqueue; returns the job id, or null when the same work is already queued / running (the
 * unique live key) — a double click, a second tab, a resumer pass racing a click.
 */
export async function enqueueWork(kind: "scrape" | "scout", payload: ScrapePayload, by: string): Promise<string | null>;
export async function enqueueWork(kind: "generate", payload: GeneratePayload, by: string): Promise<string | null>;
export async function enqueueWork(kind: "recopy", payload: RecopyPayload, by: string): Promise<string | null>;
export async function enqueueWork(kind: WorkKind, payload: AnyPayload, by: string): Promise<string | null> {
  const p = payload as unknown as Record<string, unknown>;
  const row = await db
    .insertInto("work_job")
    .values({ kind, payload: JSON.stringify(payload), dedupe_key: dedupeKeyOf(kind, p), enqueued_by: by })
    .onConflict((oc) => oc.column("dedupe_key").where("status", "in", ["queued", "running"]).doNothing())
    .returning("id")
    .executeTakeFirst();
  return row?.id ?? null;
}

/** A worker limited to one probe scope (CIT_WORKER_ONLY_REGION — the restart probe's own worker,
 *  which must never take real work). Unset = every job. */
export function onlyRegion(): string | null {
  return process.env.CIT_WORKER_ONLY_REGION || null;
}

/**
 * Which jobs this worker owns: a probe worker only its scope (a scrape probe's region, or
 * payload.probe of a mock probe), a real worker everything else. `col` = the jsonb column
 * (work_job.payload / scrape_run.job).
 */
export function scopeSql(col = "payload"): RawBuilder<boolean> {
  const only = onlyRegion();
  const c = sql.raw(col);
  return only
    ? sql<boolean>`(${c}->>'region' = ${only} or ${c}->>'probe' = ${only})`
    : sql<boolean>`(coalesce(${c}->>'region', '') not like 'zz-restart-%' and ${c}->>'probe' is null)`;
}

export interface ClaimedJob {
  readonly id: string;
  readonly kind: WorkKind;
  readonly payload: ScrapePayload & Record<string, unknown>;
  readonly attempts: number;
}

/** Claim the oldest queued job of the given kinds (SKIP LOCKED: two workers never take the same row). */
export async function claimNextWork(kinds: readonly WorkKind[]): Promise<ClaimedJob | null> {
  if (!kinds.length) return null;
  return db.transaction().execute(async (trx) => {
    const next = await trx
      .selectFrom("work_job")
      .select(["id", "kind", "payload", "attempts"])
      .where("status", "=", "queued")
      .where("kind", "in", [...kinds])
      .where(scopeSql())
      .orderBy("created_at")
      .limit(1)
      .forUpdate()
      .skipLocked()
      .executeTakeFirst();
    if (!next) return null;
    const now = new Date();
    await trx
      .updateTable("work_job")
      .set({ status: "running", started_at: now, heartbeat_at: now, attempts: next.attempts + 1, finished_at: null, exit_code: null, error: null })
      .where("id", "=", next.id)
      .execute();
    return { id: next.id, kind: next.kind, payload: next.payload as unknown as ClaimedJob["payload"], attempts: next.attempts + 1 };
  });
}

export async function beatWork(id: string, log: readonly string[]): Promise<void> {
  await db.updateTable("work_job").set({ heartbeat_at: new Date(), log: JSON.stringify(log) }).where("id", "=", id).execute();
}

export async function finishWork(
  id: string,
  status: "done" | "failed" | "interrupted",
  exitCode: number | null,
  log: readonly string[],
  error: string | null = null,
): Promise<void> {
  await db
    .updateTable("work_job")
    .set({ status, exit_code: exitCode, finished_at: new Date(), heartbeat_at: new Date(), log: JSON.stringify(log), error })
    .where("id", "=", id)
    .execute();
}

/** A worker that died with a job `running` (kill -9, power loss) left it orphaned: its child
 *  died with it (same cgroup). Called by the next worker at start, before claiming. */
export async function releaseOrphanedWork(): Promise<number> {
  const orphans = await db
    .updateTable("work_job")
    .set({ status: "interrupted", finished_at: new Date(), error: "a dolgozó leállt a futás közben — a megszakadt futást a dolgozó folytatja" })
    .where("status", "=", "running")
    .where(scopeSql())
    .returning("id")
    .execute();
  // Their runs died with the old worker (kill -9 never let run.ts close its row): close them now
  // as interrupted, instead of letting them look „running” until the stale-heartbeat reaper.
  for (const o of orphans) {
    await db
      .updateTable("scrape_run")
      .set({
        status: "failed",
        finished_at: new Date(),
        stats: sql`stats || '{"interrupted": true}'::jsonb`,
        error: "Megszakadt — a dolgozó a futás közben leállt (kill / áramszünet). A dolgozó a futást magától folytatja.",
      })
      .where(sql<boolean>`job->>'workJob' = ${o.id}`)
      .where("status", "=", "running")
      .execute();
  }
  return orphans.length;
}

function view(r: {
  id: string;
  kind: WorkKind;
  payload: unknown;
  status: WorkJobView["status"];
  created_at: unknown;
  started_at: unknown;
  finished_at: unknown;
  exit_code: number | null;
  log: unknown;
}): WorkJobView {
  return {
    id: r.id,
    kind: r.kind,
    payload: r.payload as ScrapePayload,
    status: r.status,
    createdAt: new Date(r.created_at as string),
    startedAt: r.started_at ? new Date(r.started_at as string) : null,
    finishedAt: r.finished_at ? new Date(r.finished_at as string) : null,
    exitCode: r.exit_code,
    log: Array.isArray(r.log) ? (r.log as string[]) : [],
  };
}

/** The job the console's scrape page shows: the running one, else the latest. */
export async function currentScrapeWork(): Promise<WorkJobView | null> {
  const r = await db
    .selectFrom("work_job")
    .selectAll()
    .where("kind", "in", ["scrape", "scout"])
    .orderBy(sql`case when status = 'running' then 0 when status = 'queued' then 1 else 2 end`)
    .orderBy("created_at", "desc")
    .limit(1)
    .executeTakeFirst();
  return r ? view(r) : null;
}

/** Is any scrape / scout job queued or running? (the console's „Már fut egy scrape” answer) */
export async function liveWorkCount(): Promise<number> {
  const r = await db
    .selectFrom("work_job")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("kind", "in", ["scrape", "scout"])
    .where("status", "in", ["queued", "running"])
    .executeTakeFirstOrThrow();
  return Number(r.n);
}

/** Tiles a queued / running scout job owns — the stuck-tile reaper must not reopen them. */
export async function liveScoutTiles(): Promise<string[]> {
  const rows = await db
    .selectFrom("work_job")
    .select(sql<string>`payload->>'scout'`.as("tile"))
    .where("kind", "=", "scout")
    .where("status", "in", ["queued", "running"])
    .execute();
  return rows.map((r) => r.tile).filter(Boolean);
}

/** The child's live state for the console (merged: a stage update does not erase the counts). */
export async function setProgress(id: string, patch: Record<string, unknown>): Promise<void> {
  await db
    .updateTable("work_job")
    .set({ progress: sql`coalesce(progress, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb` as never })
    .where("id", "=", id)
    .execute();
}

export interface SubjectJob {
  readonly id: string;
  readonly status: WorkJobView["status"];
  readonly createdAt: Date;
  readonly startedAt: Date | null;
  readonly finishedAt: Date | null;
  readonly error: string | null;
  readonly payload: Record<string, unknown>;
  readonly progress: Record<string, unknown>;
}

/**
 * The latest job of a kind about one subject (a lead's generation: field `lead`; a mock's
 * rewrite: field `artifact`) — what the console shows: queued / running / done / failed.
 */
export async function latestJobFor(kind: "generate" | "recopy", field: "lead" | "artifact", value: string): Promise<SubjectJob | null> {
  const r = await db
    .selectFrom("work_job")
    .select(["id", "status", "created_at", "started_at", "finished_at", "error", "payload", "progress"])
    .where("kind", "=", kind)
    .where(sql<boolean>`payload->>${field} = ${value}`)
    .orderBy("created_at", "desc")
    .limit(1)
    .executeTakeFirst();
  if (!r) return null;
  return {
    id: r.id,
    status: r.status,
    createdAt: new Date(r.created_at as unknown as string),
    startedAt: r.started_at ? new Date(r.started_at as unknown as string) : null,
    finishedAt: r.finished_at ? new Date(r.finished_at as unknown as string) : null,
    error: r.error,
    payload: r.payload as unknown as Record<string, unknown>,
    progress: (r.progress ?? {}) as Record<string, unknown>,
  };
}

/** Not finished yet: queued, running, or interrupted (the worker continues it by itself). */
export function isLive(status: WorkJobView["status"]): boolean {
  return status === "queued" || status === "running" || status === "interrupted";
}

/** The mocks of a lead whose text rewrite is queued / running / about to be continued. */
export async function liveRecopyArtifacts(leadId: string): Promise<Set<string>> {
  const rows = await db
    .selectFrom("work_job")
    .select(sql<string>`payload->>'artifact'`.as("a"))
    .where("kind", "=", "recopy")
    .where(sql<boolean>`payload->>'lead' = ${leadId}`)
    .where("status", "in", ["queued", "running", "interrupted"])
    .execute();
  return new Set(rows.map((r) => r.a).filter(Boolean));
}
