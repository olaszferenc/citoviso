// THE LEAD LIST, BUILT OFF THE CONSOLE'S ONE THREAD (owner 2026-11-29 „rohadt lassú … igen kérem!”).
//
// Measured on citoviso-2: /leads is ~11 000 rows / 18.9 MB of HTML, 4.8–5.8 s of pure JavaScript
// (row reading, sorting, rendering). The console serves every operator from ONE thread, so while the
// list was being built every other click — a hub card, an approval, a report — waited behind it.
//
// This worker runs exactly the same two calls the route ran — `listLeadPage(q)` and
// `leadsPage(rows, q)`, the same modules, the same database — inside the same per-request context
// the console sets (language, navigation numbers, today's AI spend). The page is therefore the same
// page, byte for byte; only the thread differs. leadListPool.ts owns the worker and falls back to
// building in-thread when the worker cannot answer, so the list never fails because of it.

import { parentPort } from "node:worker_threads";

import { loadPack } from "../i18n/packs.js";
import { DEFAULT_LANG } from "../i18n/lang.js";
import { listLeadPage, type LeadQuery } from "./data.js";
import { runWithConsoleLang } from "./i18nCtx.js";
import { leadFacetOptionsHtml, leadsPage } from "./views.js";
import type { LeadListForget, LeadListJob, LeadListReply } from "./leadListPool.js";
import { startSnapshotRefresher, swrForget } from "./swrCache.js";
import { LEAD_ROWS_SNAPSHOT_KEY } from "./data.js";

if (!parentPort) throw new Error("leadListWorker.ts runs only as a worker thread");
const port = parentPort;

// The handler returns the job's promise; it never rejects (every failure is answered as `error`),
// and the pool waits for that answer — nothing here runs unobserved.
// The lead rows are this thread's background snapshot (data.ts): its refresher keeps them fresh, a list only reads.
startSnapshotRefresher();
port.on("message", (msg: LeadListJob | LeadListForget) => {
  if ("forget" in msg) {
    swrForget(LEAD_ROWS_SNAPSHOT_KEY);
    return;
  }
  if ("warm" in msg) {
    void listLeadPage({}, { snapshot: true }).catch(() => undefined);
    return;
  }
  const job = msg;
  return runWithConsoleLang(async (ctx) => {
    try {
      ctx.lang = job.ctx.lang;
      if (job.ctx.nav) ctx.nav = job.ctx.nav;
      if (job.ctx.ai !== undefined) ctx.ai = job.ctx.ai;
      // The console thread already prepared this language for the request (prepareRenderLang);
      // here the pack is only LOADED into this thread's memory — no translation request is filed twice.
      if (ctx.lang !== DEFAULT_LANG) await loadPack(ctx.lang);
      const q = job.q as LeadQuery;
      const result = await listLeadPage(q, { snapshot: true });
      const html = job.facet ? leadFacetOptionsHtml(result, q, job.facet) : leadsPage(result, q);
      const reply: LeadListReply = { id: job.id, html };
      port.postMessage(reply);
    } catch (err) {
      const reply: LeadListReply = { id: job.id, error: (err as Error).stack ?? String(err) };
      port.postMessage(reply);
    }
  });
});
