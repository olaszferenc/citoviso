// THE SENT PLANS BY TODAY'S CHAIN — the runner (generator/sentPlanRefresh.ts; owner 2026-12-05, Villa Elisabeth).
//
// Re-renders every plan of a link that already went out through today's chain on the SAME link, returning leads first, and
// judges it with the machine render gate (the ladder: today's render → the failed pictures out → the base hero of the lead's
// landscape unit). Nothing is sent; the dispatch row and the prospect are not touched. Each plan's pre-refresh version is
// kept once in sites/_sent-refresh-backup/ (--restore puts it back).
//
// Dry run by default (the due set and its order, no write). Run from the tree whose cwd the servers use (the prod app dir).
//
//   npx tsx scripts/sent-plan-refresh.mts                       # dry run: how many sent plans are due, the first 30 in order
//   npx tsx scripts/sent-plan-refresh.mts --go [--limit N] [--budget-min M] [--lead <leadId,leadId,…>]
//   npx tsx scripts/sent-plan-refresh.mts --fails               # the coordinator's list: plans no rung passed
//   npx tsx scripts/sent-plan-refresh.mts --restore <artifactId|all>
//
// Resumable: a finished plan carries inputs.sentRefresh.stamp = SENT_REFRESH_STAMP and is skipped next time.
import { chromium } from "playwright-core";
import { config } from "../src/config.js";
import { db } from "../src/db/client.js";
import { acquireRenderSlot } from "../src/outreach/heroShot.js";
import { listSentRefreshFails, refreshSentPlan, restoreSentPlan, sentPlans, SENT_REFRESH_STAMP } from "../src/generator/sentPlanRefresh.js";

const argv = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const GO = argv.includes("--go");
const LIMIT = Number(flag("--limit") ?? 0) || undefined;
const BUDGET_MS = (Number(flag("--budget-min") ?? 0) || Infinity) * 60_000;
const LEADS = (flag("--lead") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const RESTORE = flag("--restore");

try {
  if (RESTORE) {
    const ids = RESTORE === "all" ? (await sentPlans()).map((r) => String(r.id)) : [RESTORE];
    let n = 0;
    for (const id of ids) if (await restoreSentPlan(id)) n++;
    console.log(`↩️  ${n} terv visszaállítva a mentésből`);
  } else if (argv.includes("--fails")) {
    const fails = await listSentRefreshFails();
    console.log(`A mai kapun a létra végén sem átment kiküldött tervek: ${fails.length}`);
    for (const f of fails) console.log(`  ${f.country ?? "??"} · ${f.name ?? "?"} · érdeklődés ${f.interest} · ${f.id}\n      ${f.reasons.join(" · ")}`);
  } else {
    const due = await sentPlans({ due: true, ...(LEADS.length ? { leadIds: LEADS } : {}), ...(LIMIT && !GO ? {} : LIMIT ? { limit: LIMIT } : {}) });
    const returning = due.filter((r) => r.returning > 0).length;
    console.log(`Frissítendő kiküldött terv (${SENT_REFRESH_STAMP}): ${due.length} · visszatérő leadé: ${returning}`);
    if (!GO) {
      for (const r of due.slice(0, 30)) {
        const name = ((r.inputs ?? {}) as { siteData?: { name?: string } }).siteData?.name ?? "?";
        console.log(`  ${r.country ?? "??"} · ${name} · visszatérő ${r.returning} · 7 napon belül ${r.recent} · érdeklődés ${r.interest} · ${r.id}`);
      }
      console.log("(száraz futás — a --go frissít)");
    } else {
      const started = Date.now();
      const release = await acquireRenderSlot();
      const browser = await chromium.launch({ executablePath: config.chromiumPath });
      const tally = { pass: 0, fail: 0, render: 0, error: 0 };
      try {
        for (const r of due) {
          if (Date.now() - started > BUDGET_MS) break;
          const name = ((r.inputs ?? {}) as { siteData?: { name?: string } }).siteData?.name ?? "?";
          try {
            const o = await refreshSentPlan(r, { browser });
            tally[o.verdict]++;
            console.log(`  ${o.verdict === "pass" ? "✅" : o.verdict === "fail" ? "⛔" : "↻"} ${r.country ?? "??"} · ${name} · ${o.steps.join("→")} · ${r.id}${o.reasons.length ? `\n      ${o.reasons.join(" · ")}` : ""}`);
          } catch (e) {
            tally.error++;
            console.warn(`  ⚠️ ${name} · ${r.id}: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
      } finally {
        await browser.close().catch(() => undefined);
        release();
      }
      console.log(`Kész: átment ${tally.pass} · listára (bukott) ${tally.fail} · render-hiba (újra) ${tally.render} · hiba ${tally.error}`);
    }
  }
} finally {
  await db.destroy();
}
