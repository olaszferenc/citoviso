// THE QUALITY COLLEAGUE'S BLIND VERDICT — the benchmark of the owner's judgement against a person's and the machine's
// (owner 2026-12-05: „Egy minőségügyi szakértő kolléga emberi szemmel nézze meg a jóváhagyandó megkereséseket, és
// hasonlítsuk össze azzal, hogy én mit csinálok vele. … Csak azok jöhetnek hozzám, amelyeket így már megmértünk. …
// legyen egy összehasonlító, kvázi benchmarkunk” → „Igen, egyetértek, mehet!”; ADR-0573).
//
//   1. BLIND: the colleague judges what would come to the owner's page, before the owner; the colleague's queue holds only
//      undecided leads, and the owner's page never shows the colleague's verdict.
//   2. THE SAME LIST for both people: „Mehet” or „Hibás” with the parts and reason codes of the owner's own „Hibás” panel
//      (fixMark.ts FIX_PARTS) — checked by the same checkFixMark, so the two marks compare reason by reason.
//   3. A verdict is bound to BOTH plan files (mtime, like the owner's yes and the render gate's cache): a re-render or a
//      swapped second plan makes it stale, and the lead goes back to the colleague's queue.
//   4. A „Hibás” verdict holds nothing and goes to no fixer: the owner still gets the lead — the measurement needs both
//      judgements of the same item. Disagreements become machine rules or colleague calibration (the daily report).
//   5. The owner's page asks for a fresh verdict only behind a switch (QA_GATE_SETTING, a cut-off time; off by default),
//      so the page does not empty at once.
// The colleague records a verdict through the console's own endpoint (POST /qa-itelet), never by writing the DB.

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql, type Selectable } from "kysely";
import { db } from "../db/client.js";
import type { QaVerdictTable } from "../db/schema.js";
import { getSetting } from "../console/appSettings.js";
import { checkFixMark, type FixMarkCategory, type FixMarkInput, type FixSeenIn } from "./fixMark.js";
import { CHAIN_WAIT_NOTES, mockFileMtime } from "./mockQaReview.js";
import { secondPlanOf } from "./secondPlan.js";

/**
 * app_setting key: from this time on (ISO), a lead whose dispatch row was queued at or after it reaches the owner's page
 * only with a fresh colleague verdict. Empty / missing / unreadable = off. A time far in the past = every lead.
 */
export const QA_GATE_SETTING = "qa_gate_since";

export type QaVerdictKind = "go" | "fix";

export interface QaVerdict {
  readonly id: string;
  readonly leadId: string;
  readonly mainId: string;
  readonly altId: string | null;
  readonly mainMtime: number;
  readonly altMtime: number | null;
  readonly mainSha: string | null;
  readonly altSha: string | null;
  readonly verdict: QaVerdictKind;
  readonly seenIn: FixSeenIn;
  readonly categories: readonly FixMarkCategory[];
  readonly freeText: string;
  readonly by: string;
  readonly at: Date;
}

/** The switch: the cut-off time, or null when the owner's page does not ask for a verdict. */
export async function qaGateSince(): Promise<Date | null> {
  const v = (await getSetting(QA_GATE_SETTING))?.trim();
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Does the switch ask this dispatch row (queued at `queuedAt`) for a verdict? */
export function qaGateApplies(since: Date | null, queuedAt: Date): boolean {
  return since != null && queuedAt.getTime() >= since.getTime();
}

export interface QaVerdictInput {
  readonly leadId: string;
  readonly mainId: string;
  readonly altId: string;
  readonly verdict: string;
  /** The „Hibás” half: the owner's form fields (w, cat, r.<part>, n.<part>, i.<part>) and free text. */
  readonly mark: FixMarkInput;
}

export type QaVerdictCheck =
  | { ok: true; verdict: QaVerdictKind; seenIn: FixSeenIn; categories: FixMarkCategory[]; freeText: string }
  | { ok: false; error: "verdict" | "none" | "other" | "reason" | "bad"; part?: string };

/** The server's check of a verdict: „Mehet” carries no parts (a free line is kept), „Hibás” is checked like the owner's mark. */
export function checkQaVerdict(input: QaVerdictInput): QaVerdictCheck {
  if (input.verdict === "go") {
    return { ok: true, verdict: "go", seenIn: "plan1", categories: [], freeText: input.mark.freeText.trim().slice(0, 2000) };
  }
  if (input.verdict !== "fix") return { ok: false, error: "verdict" };
  const chk = checkFixMark(input.mark);
  if (!chk.ok) return { ok: false, error: chk.error, ...(chk.part ? { part: chk.part } : {}) };
  return { ok: true, verdict: "fix", seenIn: chk.seenIn, categories: chk.categories, freeText: chk.freeText };
}

/** The POST form → QaVerdictInput (lead, plan1, plan2, verdict=go|fix, free=…, plus the owner's „Hibás” fields). */
export function qaVerdictFromForm(form: URLSearchParams): QaVerdictInput {
  return {
    leadId: (form.get("lead") ?? "").trim(),
    mainId: (form.get("plan1") ?? "").trim(),
    altId: (form.get("plan2") ?? "").trim(),
    verdict: (form.get("verdict") ?? "").trim(),
    mark: {
      seenIn: form.get("w") ?? "plan1",
      categories: form.getAll("cat").map((k) => ({ k, reasons: form.getAll(`r.${k}`), note: form.get(`n.${k}`) ?? "", items: form.getAll(`i.${k}`) })),
      freeText: form.get("free") ?? "",
    },
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type RecordQaResult = { ok: true; id: string } | { ok: false; error: "bad" | "not_waiting" | "plan_changed" | "nofile" };

/**
 * Record a checked verdict on the lead's plans AS THEY ARE NOW. Refused when the lead no longer waits for the owner, or
 * the plans the colleague named are not the ones the owner's page would show (the second plan was swapped meanwhile) —
 * the colleague takes the queue again.
 */
export async function recordQaVerdict(input: QaVerdictInput, chk: Extract<QaVerdictCheck, { ok: true }>, by: string): Promise<RecordQaResult> {
  if (!UUID.test(input.leadId) || !UUID.test(input.mainId) || !UUID.test(input.altId)) return { ok: false, error: "bad" };
  const row = await db
    .selectFrom("outreach_dispatch")
    .select("artifact_id")
    .where("lead_id", "=", input.leadId)
    .where("status", "=", "held")
    .where("note", "in", [...CHAIN_WAIT_NOTES])
    .executeTakeFirst();
  if (!row?.artifact_id) return { ok: false, error: "not_waiting" };
  if (row.artifact_id !== input.mainId) return { ok: false, error: "plan_changed" };
  const alt = await secondPlanOf(input.leadId, input.mainId);
  if (!alt || alt.id !== input.altId) return { ok: false, error: "plan_changed" };
  const [mainMtime, altMtime, mainSha, altSha] = await Promise.all([
    mockFileMtime(input.mainId),
    mockFileMtime(input.altId),
    mockFileSha(input.mainId),
    mockFileSha(input.altId),
  ]);
  if (mainMtime == null || altMtime == null || mainSha == null || altSha == null) return { ok: false, error: "nofile" };
  const r = await db
    .insertInto("qa_verdict")
    .values({
      lead_id: input.leadId,
      artifact_id: input.mainId,
      alt_artifact_id: input.altId,
      main_mtime: mainMtime,
      alt_mtime: altMtime,
      main_sha: mainSha,
      alt_sha: altSha,
      verdict: chk.verdict,
      seen_in: chk.seenIn,
      categories: JSON.stringify(chk.categories),
      free_text: chk.freeText,
      judged_by: by.slice(0, 200),
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  return { ok: true, id: r.id };
}

function rowToVerdict(r: Selectable<QaVerdictTable>): QaVerdict {
  return {
    id: r.id,
    leadId: r.lead_id,
    mainId: r.artifact_id,
    altId: r.alt_artifact_id,
    // bigint columns come back as strings from node-pg
    mainMtime: Number(r.main_mtime),
    altMtime: r.alt_mtime == null ? null : Number(r.alt_mtime),
    mainSha: r.main_sha,
    altSha: r.alt_sha,
    verdict: r.verdict === "fix" ? "fix" : "go",
    seenIn: (r.seen_in as FixSeenIn) ?? "plan1",
    categories: Array.isArray(r.categories) ? (r.categories as FixMarkCategory[]) : [],
    freeText: r.free_text,
    by: r.judged_by,
    at: new Date(r.created_at as unknown as string | Date),
  };
}

/** SHA-256 (hex) of a plan's current file, null when the file is missing — the content key of a verdict (0184). */
export async function mockFileSha(artifactId: string): Promise<string | null> {
  const a = await db.selectFrom("mock_artifact").select("path").where("id", "=", artifactId).executeTakeFirst();
  if (!a?.path) return null;
  try {
    return createHash("sha256").update(await readFile(path.resolve(process.cwd(), a.path))).digest("hex");
  } catch {
    return null;
  }
}

/**
 * Is a plan file still the one the colleague judged? The same mtime — or, when the file was written again since, the
 * same BYTES (coordinator 12-06: the chain re-renders waiting plans for a rule stamp, and a re-render that changes nothing
 * must not send the lead back to the queue). A verdict from before 0184 has no hash: only its mtime binds it.
 */
export async function sameJudgedFile(artifactId: string, mtime: number | null, sha: string | null): Promise<boolean> {
  const now = await mockFileMtime(artifactId);
  if (now == null) return false;
  if (mtime != null && now === mtime) return true;
  return sha != null && (await mockFileSha(artifactId)) === sha;
}

/**
 * The latest verdict on the lead's CURRENT plans, if it is still fresh: the same plan pair (main + second plan) and both
 * files unchanged in content since (sameJudgedFile). Null = no verdict, or a stale one (a changed page, a swapped second plan).
 */
export async function freshQaVerdict(leadId: string, mainId: string, altId: string | null): Promise<QaVerdict | null> {
  const r = await db
    .selectFrom("qa_verdict")
    .selectAll()
    .where("lead_id", "=", leadId)
    .where("artifact_id", "=", mainId)
    .orderBy("created_at", "desc")
    .executeTakeFirst();
  if (!r) return null;
  const v = rowToVerdict(r);
  if (v.altId !== altId) return null;
  if (!(await sameJudgedFile(mainId, v.mainMtime, v.mainSha))) return null;
  if (altId && !(await sameJudgedFile(altId, v.altMtime, v.altSha))) return null;
  return v;
}

/** Every verdict since `since`, oldest first — the benchmark's input. */
export async function qaVerdictsSince(since: Date): Promise<QaVerdict[]> {
  const rows = await db.selectFrom("qa_verdict").selectAll().where(sql<boolean>`created_at >= ${since.toISOString()}::timestamptz`).orderBy("created_at", "asc").execute();
  return rows.map(rowToVerdict);
}

/** Verdicts recorded per judge since `since` (the throughput the colleagues reach; ADR-0573 ④). */
export async function qaThroughput(since: Date): Promise<{ by: string; n: number }[]> {
  const r = await sql<{ by: string; n: string }>`
    select judged_by as by, count(*) as n from qa_verdict where created_at >= ${since.toISOString()}::timestamptz
     group by judged_by order by count(*) desc`.execute(db);
  return r.rows.map((x) => ({ by: x.by, n: Number(x.n) }));
}
