// THE QUALITY COLLEAGUES' QUEUE (ADR-0573, owner 2026-12-05): what would come to the owner's approval page — the same
// chain-passed list (approvalQueue.listPendingApprovals, the QA switch ignored) — minus the leads with a fresh verdict on
// their current plan pair. Two colleagues (qa1, qa2) share it without judging the same lead twice: a GET hands out a
// lead to ONE judge for CLAIM_MS (in memory — one console process), a verdict or the claim's end frees it.
// The queue never says what the owner did: an owner-decided lead is no longer waiting, so it is not listed (blind).

import { sql } from "kysely";
import { db } from "../db/client.js";
import { CHAIN_WAIT_NOTES } from "../outreach/mockQaReview.js";
import { sameJudgedFile } from "../outreach/qaVerdict.js";
import { isTestLeadName } from "../outreach/ownerTestPhone.js";
import { listPendingApprovals, type PendingApproval } from "./approvalQueue.js";

/** How long a handed-out lead stays with its judge (a shots run is ~40 s; a batch of 10 fits easily). */
export const QA_CLAIM_MS = 30 * 60_000;
/** The chain-passed list is 4–6 s on citoviso-2 (approvalQueue.ts): a snapshot younger than this is used as is. */
const SNAP_FRESH_MS = 60_000;
/** A snapshot query still running after this is given up, so the next ask starts a new one (a hung query must not
 *  freeze the queue on an old list — qa1 12-07: a lead the owner had approved kept coming back, the POST said 409). */
const SNAP_RUN_MAX_MS = 180_000;

let snap: { readonly at: number; readonly items: readonly PendingApproval[] } | null = null;
let run: Promise<readonly PendingApproval[]> | null = null;
let runAt = 0;
const claims = new Map<string, { readonly by: string; readonly until: number }>();
/** Leads judged since the snapshot was taken (dropped at once, before the next snapshot sees the verdict). */
const judged = new Map<string, number>();

function refresh(): Promise<readonly PendingApproval[]> {
  if (run && Date.now() - runAt < SNAP_RUN_MAX_MS) return run;
  const started = Date.now();
  runAt = started;
  const mine: Promise<readonly PendingApproval[]> = listPendingApprovals({ qa: "ignore" })
    .then((items) => {
      for (const [id, t] of judged) if (t < started - 120_000) judged.delete(id);
      if (!snap || snap.at < started) snap = { at: started, items };
      return items;
    })
    .catch((e: unknown) => {
      console.error(`[qa-queue] chain-passed snapshot failed: ${e instanceof Error ? e.message : String(e)}`);
      throw e;
    })
    .finally(() => {
      if (run === mine) run = null;
    });
  run = mine;
  return mine;
}

/**
 * The leads among `items` the verdict POST would still accept (recordQaVerdict: the dispatch row held with a chain-wait
 * note, on the same main plan) — the snapshot may be up to a minute old, and the owner may have decided meanwhile; a lead
 * handed out must never answer 409 not_waiting (qa1 12-07, Apartmani Esperansa: approved, queued, still offered).
 */
async function stillWaiting(items: readonly PendingApproval[]): Promise<Set<string>> {
  if (!items.length) return new Set();
  const r = await db
    .selectFrom("outreach_dispatch")
    .select(["lead_id", "artifact_id"])
    .where("lead_id", "in", items.map((i) => i.leadId))
    .where("status", "=", "held")
    .where("note", "in", [...CHAIN_WAIT_NOTES])
    .execute();
  const main = new Map(items.map((i) => [i.leadId, i.mainId]));
  return new Set(r.filter((x) => x.artifact_id != null && main.get(x.lead_id) === x.artifact_id).map((x) => x.lead_id));
}

async function chainPassed(): Promise<readonly PendingApproval[]> {
  if (!snap) return refresh();
  if (Date.now() - snap.at > SNAP_FRESH_MS) void refresh().catch(() => undefined);
  return snap.items;
}

/** The leads among `items` whose latest verdict is on the same plan pair and both files are unchanged. */
async function freshlyJudged(items: readonly PendingApproval[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (!items.length) return out;
  const r = await sql<{ lead_id: string; artifact_id: string; alt_artifact_id: string | null; main_mtime: string; alt_mtime: string | null; main_sha: string | null; alt_sha: string | null }>`
    select distinct on (lead_id) lead_id, artifact_id, alt_artifact_id, main_mtime, alt_mtime, main_sha, alt_sha
      from qa_verdict where lead_id in (${sql.join(items.map((i) => i.leadId))})
     order by lead_id, created_at desc`.execute(db);
  const latest = new Map(r.rows.map((x) => [x.lead_id, x]));
  await Promise.all(
    items.map(async (i) => {
      const v = latest.get(i.leadId);
      if (!v || v.artifact_id !== i.mainId || v.alt_artifact_id !== i.altId) return;
      // the same file content as judged (mtime, or the bytes after a re-render that changed nothing — 0184)
      if (!(await sameJudgedFile(i.mainId, Number(v.main_mtime), v.main_sha))) return;
      if (i.altId && !(await sameJudgedFile(i.altId, v.alt_mtime == null ? null : Number(v.alt_mtime), v.alt_sha))) return;
      out.add(i.leadId);
    }),
  );
  return out;
}

export interface QaQueueItem {
  readonly leadId: string;
  readonly name: string;
  readonly city: string;
  readonly country: string;
  readonly qualification: string;
  readonly website: string;
  /** The address the letter would go to (the mock's mailto). */
  readonly email: string;
  readonly queuedAt: string;
  readonly plan1: { readonly id: string; readonly path: string | null; readonly url: string };
  readonly plan2: { readonly id: string; readonly path: string | null; readonly url: string };
}

export interface QaQueue {
  /** Leads still waiting for a verdict (all judges together), and how many are with another judge now. */
  readonly waiting: number;
  readonly claimedByOthers: number;
  /** Leads on the owner's list now (chain-passed, test leads left out), and how many of them have a fresh verdict. */
  readonly onOwnerList: number;
  readonly freshlyJudged: number;
  /** Every row the chain holds for approval (not all are on the owner's list yet: the render and contact gates still
   *  work on them) — so an empty batch never reads as "no more work" (coordinator 2026-12-06: qa1 stopped on one). */
  readonly chainHeld: number;
  /** Set when `items` is empty: why, and that the judge should ask again shortly instead of stopping. */
  readonly hint: string | null;
  readonly items: readonly QaQueueItem[];
}

async function chainHeldCount(): Promise<number> {
  const r = await db
    .selectFrom("outreach_dispatch")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("status", "=", "held")
    .where("note", "like", "JÓVÁHAGYÁSRA VÁR%")
    .executeTakeFirst();
  return Number(r?.n ?? 0);
}

/**
 * The next `limit` leads for `by`, in the owner page's order: first the ones this judge already holds, then free ones,
 * which are handed out to this judge (claimed) for QA_CLAIM_MS.
 */
export async function qaQueueFor(by: string, limit: number): Promise<QaQueue> {
  const now = Date.now();
  for (const [id, c] of claims) if (c.until < now) claims.delete(id);
  // the owner's own "[TESZT]" leads are no benchmark items: a verdict on them would skew the blind measurement
  const listed = (await chainPassed()).filter((i) => i.altId && !judged.has(i.leadId) && !isTestLeadName(i.name));
  const waitingNow = await stillWaiting(listed);
  const all = listed.filter((i) => waitingNow.has(i.leadId));
  const done = await freshlyJudged(all);
  const open = all.filter((i) => !done.has(i.leadId));
  const mine = open.filter((i) => claims.get(i.leadId)?.by === by);
  const free = open.filter((i) => !claims.has(i.leadId));
  const pick = [...mine, ...free].slice(0, Math.max(1, Math.min(50, limit)));
  // a claim runs from its FIRST hand-out: asking again does not extend it, so a lead a judge took but did not judge goes
  // back to the others after QA_CLAIM_MS (a large n would otherwise hold it as long as the judge keeps polling)
  for (const i of pick) if (claims.get(i.leadId)?.by !== by) claims.set(i.leadId, { by, until: now + QA_CLAIM_MS });
  const paths = new Map(
    pick.length
      ? (
          await db
            .selectFrom("mock_artifact")
            .select(["id", "path"])
            .where("id", "in", pick.flatMap((i) => [i.mainId, i.altId!]))
            .execute()
        ).map((r) => [r.id, r.path])
      : [],
  );
  const claimedByOthers = open.filter((i) => claims.has(i.leadId) && claims.get(i.leadId)!.by !== by).length;
  const chainHeld = await chainHeldCount();
  return {
    waiting: open.length,
    claimedByOthers,
    onOwnerList: all.length,
    freshlyJudged: done.size,
    chainHeld,
    hint: pick.length
      ? null
      : `Most nincs kiadható lead (${claimedByOthers} másik ítélőnél, ${done.size} friss ítélettel), de a lánc ${chainHeld} sort tart jóváhagyásra, és folyamatosan ad újat. Ne állj le: kérdezz újra 2 perc múlva.`,
    items: pick.map((i) => ({
      leadId: i.leadId,
      name: i.name,
      city: i.city,
      country: i.country,
      qualification: i.qualification,
      website: i.website,
      email: i.email,
      queuedAt: new Date(i.queuedAt).toISOString(),
      plan1: { id: i.mainId, path: paths.get(i.mainId) ?? null, url: `/mock/${i.mainId}` },
      plan2: { id: i.altId!, path: paths.get(i.altId!) ?? null, url: `/mock/${i.altId!}` },
    })),
  };
}

/** A verdict was recorded: the lead leaves the queue at once and its claim ends. */
export function qaJudged(leadId: string): void {
  judged.set(leadId, Date.now());
  claims.delete(leadId);
}
