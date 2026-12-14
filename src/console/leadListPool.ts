// The lead-list worker's owner (see leadListWorker.ts for the why).
//
// Rules, in the order they protect the operator:
// 1. The page never fails because of the worker: an error from it, a crash, or a worker that cannot
//    start → the list is built in-thread exactly as before (and the reason is logged once per failure).
// 2. One worker, jobs in arrival order. A second operator's list waits for the first — but the
//    console thread stays free for every other click meanwhile, which is the point.
// 3. Off by `CIT_LEADS_WORKER=0` (and never started by scripts or checks: only the console route
//    calls this). The worker is started on the first list request, not at boot.

import { Worker } from "node:worker_threads";

import type { MockSpendToday } from "../ai/dailyCap.js";
import { LEAD_ROWS_SNAPSHOT_KEY, listLeadPage, type LeadQuery } from "./data.js";
import { swrForget } from "./swrCache.js";
import { consoleAi, consoleLang, consoleNav } from "./i18nCtx.js";
import type { NavNumbers } from "./nav.js";
import { leadFacetOptionsHtml, leadsPage, type LeadFacetKey } from "./views.js";

/** What the worker needs to render the page as this request would: the query and the request context. */
export interface LeadListJob {
  readonly id: number;
  readonly q: LeadQuery;
  /** ADR-0613: set → the reply is this header filter's option list (`/leads/options`), not the page. */
  readonly facet?: LeadFacetKey;
  readonly ctx: { readonly lang: string; readonly nav: NavNumbers | null; readonly ai: MockSpendToday | null };
}
/** A console write happened: the worker drops its lead-row snapshot (data.ts LEAD_ROWS_SNAPSHOT_KEY); `warm`: load it now (boot). */
export type LeadListForget = { readonly forget: true } | { readonly warm: true };
export type LeadListReply = { readonly id: number; readonly html: string } | { readonly id: number; readonly error: string };

let worker: Worker | null = null;
let nextId = 1;
/** After a worker failure the list is built in-thread for a while, so a broken worker is not
 *  restarted (and its start-up paid) on every request. */
const RETRY_AFTER_MS = 5 * 60_000;
let disabledUntil = 0;
const waiting = new Map<number, { resolve: (html: string) => void; reject: (err: Error) => void }>();

function failAll(err: Error): void {
  for (const w of waiting.values()) w.reject(err);
  waiting.clear();
}

function startWorker(): Worker {
  // The boot file registers tsx inside the thread, then loads leadListWorker.ts — the same sources
  // the console runs.
  const w = new Worker(new URL("./leadListWorker.boot.mjs", import.meta.url));
  w.on("message", (m: LeadListReply) => {
    const job = waiting.get(m.id);
    if (!job) return;
    waiting.delete(m.id);
    if (!waiting.size) w.unref();
    if ("html" in m) job.resolve(m.html);
    else job.reject(new Error(m.error));
  });
  w.on("error", (err) => {
    console.error(`[leads-worker] hiba, a lista ${RETRY_AFTER_MS / 60_000} percig a konzol szálán épül: ${err.message}`);
    if (worker === w) worker = null;
    disabledUntil = Date.now() + RETRY_AFTER_MS;
    failAll(err);
  });
  w.on("exit", (code) => {
    if (worker === w) worker = null;
    if (waiting.size) {
      disabledUntil = Date.now() + RETRY_AFTER_MS;
      failAll(new Error(`a lead-lista szála kilépett (${code})`));
    }
  });
  // An IDLE worker does not keep the process alive (a check or script that imports this exits);
  // while a list is being built it does (viaWorker refs it).
  w.unref();
  return w;
}

function viaWorker(q: LeadQuery, facet?: LeadFacetKey): Promise<string> {
  worker ??= startWorker();
  const id = nextId++;
  const job: LeadListJob = { id, q, ...(facet ? { facet } : {}), ctx: { lang: consoleLang(), nav: consoleNav(), ai: consoleAi() } };
  return new Promise<string>((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker!.ref();
    worker!.postMessage(job);
  });
}

/** The /leads page for `q` — built on the worker thread when it can be, else here. Same bytes either way. */
export async function renderLeadsPage(q: LeadQuery): Promise<string> {
  if (workerEnabled()) {
    try {
      return await viaWorker(q);
    } catch (err) {
      console.error(`[leads-worker] a lista a konzol szálán épül: ${(err as Error).message}`);
    }
  }
  return leadsPage(await listLeadPage(q, { snapshot: true }), q);
}

/** One header filter's full option list for `q` (ADR-0613) — same thread rules as the page. */
export async function renderLeadFacet(q: LeadQuery, facet: LeadFacetKey): Promise<string> {
  if (workerEnabled()) {
    try {
      return await viaWorker(q, facet);
    } catch (err) {
      console.error(`[leads-worker] a szűrő-lista a konzol szálán épül: ${(err as Error).message}`);
    }
  }
  return leadFacetOptionsHtml(await listLeadPage(q, { snapshot: true }), q, facet);
}

/**
 * A console write (any non-GET request) may change a lead the list shows: both copies of the row
 * snapshot — the worker's and this thread's fallback — are dropped, so the next list reads fresh rows.
 */
export function invalidateLeadRows(): void {
  swrForget(LEAD_ROWS_SNAPSHOT_KEY);
  if (worker) {
    const msg: LeadListForget = { forget: true };
    worker.postMessage(msg);
  }
}

function workerEnabled(): boolean {
  return process.env.CIT_LEADS_WORKER !== "0" && Date.now() >= disabledUntil;
}

/** Start the worker ahead of the first list (console boot): its module loading takes seconds, and
 *  the first operator to open /leads after a deploy should not wait for it. */
export function warmLeadListWorker(): void {
  if (!workerEnabled()) return;
  worker ??= startWorker();
  // …and its lead-row snapshot, so the first list after a deploy only reads.
  const msg: LeadListForget = { warm: true };
  worker.postMessage(msg);
}
