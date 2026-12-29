// THE CHAIN FEEDS ITSELF (ADR-0500, owner „Mehet” 2026-11-27) — the timer of src/generator/chainSupply.ts.
//
//   tsx scripts/chain-supply.mts tick                 # ③ ready mocks → rows · ⑤ failed plans retry · correction letters · ① old stock regenerated
//   tsx scripts/chain-supply.mts regen <dispatchId>   # ① one row (a measurement / the blind sample)
//   tsx scripts/chain-supply.mts retry <dispatchId> <planId>
//   tsx scripts/chain-supply.mts status               # what is left of each kind
//
// CHAIN_SUPPLY=off stops the tick (the unit then does nothing). Own unit (citoviso-chain-supply), low CPU weight:
// the send tick, the console and the scrapers come first, and the heavy steps skip a firing on a loaded box.
import { cpus, loadavg } from "node:os";
import { sql } from "kysely";
import { db } from "../src/db/client.js";
import { chainSupplyEnabled, enqueueReadyWithoutRow, regenerateLeadPlans, regenerateOldQueue, releaseFailedRegenerations, regenerateRow, regenerateRowOrHold, restoreParallaxQueue, retryFailedPlan, retryFailedQueue, RETRY_LIMIT_FAST, RETRY_PARALLEL } from "../src/generator/chainSupply.js";
import { MOCK_MIN_GENERATED_AT } from "../src/outreach/mockPhotoGate.js";
import { memoryHasRoom, pageRejudgePending, syncNoEmailHolds, gateWorkBacklog, REGEN_MAX_GATE_BACKLOG } from "../src/generator/mockRefresh.js";

/** One firing's budget (TimeoutStartSec=600, with air): the retry first (a half-done offer), then the old stock. */
const RETRY_BUDGET_MS = 150_000;
const REGEN_BUDGET_MS = 300_000;
/** …while offers that were on the owner's page wait for their new verdict (mockRefresh.pageRejudgePending): one lead. */
const REGEN_YIELD_BUDGET_MS = 90_000;
/** Above this CPU busy share (%) the old stock moves one row a firing (coordinator 12-04: „CPU 70% alatt”). */
const REGEN_CPU_MAX = 70;
/** Rows regenerated at once while the gate's queue is empty and the box is cool (12-04). */
const REGEN_PARALLEL = 3;
/**
 * The retry ladder's load guard (12-28): above this CPU busy share (%) or load average per core it walks one row at a time.
 * Not the old stock's 70: measured 12-28 the box sits at 48–83 % with a quarter of it niced work, and the unit itself runs at
 * CPUWeight=10 / Nice=15 — it only takes the cycles the send, the console and the scouts leave.
 */
const RETRY_CPU_MAX = 85;
const RETRY_LOAD_PER_CORE = 1.25;

/** The box's CPU busy share over one second (all cores, /proc/stat via os.cpus). */
async function cpuBusyPct(): Promise<number> {
  const snap = () => cpus().reduce((a, c) => { const t = c.times; return { idle: a.idle + t.idle, all: a.all + t.user + t.nice + t.sys + t.idle + t.irq }; }, { idle: 0, all: 0 });
  const a = snap();
  await new Promise((r) => setTimeout(r, 1000));
  const b = snap();
  const all = b.all - a.all;
  return all > 0 ? Math.round((100 * (all - (b.idle - a.idle))) / all) : 0;
}
/** The lead's own website read into its photo set (src/scraper/ownSitePhotoStep.ts): a dozen sites at most. */
const OWN_SITE_BUDGET_MS = 90_000;
/** What the own site lets, read once for the letting-unit decision (src/scraper/ownSiteUnitStep.ts): one page a lead. */
const OWN_SITE_UNIT_BUDGET_MS = 60_000;
/** Plans made before the lead's own photos, made again with them (regenerateGainedPhotoPlans): a few leads. */
const GAINED_PHOTO_BUDGET_MS = 2 * 60_000;
/** …and the site the own-site gate found, identity-checked and assessed (foundSiteStep). */
const FOUND_SITE_BUDGET_MS = 90_000;
/** A portal's template / slider / banner pictures off the stored leads (src/scraper/templatePhotoStep.ts): a few leads. */
const TEMPLATE_SWEEP_BUDGET_MS = 120_000;
/** The correction letters' plans (src/outreach/fixLetter.ts) — a handful of leads, before the old stock. */
const FIX_BUDGET_MS = 120_000;
/**
 * THE FIRING'S OWN DEADLINE (12-08, Leander): the steps' budgets add up to well over the unit's TimeoutStartSec=600, and every
 * firing from 02:01 to 10:41 was killed by systemd before its last step (the old stock's regeneration, which also lets the
 * rows waiting for a picture step back). Each step after the first ones gets min(its budget, what is left of this deadline).
 */
const TICK_DEADLINE_MS = 570_000;
/**
 * …and a step's budget ends this long before it: a step checks its budget between items, and one item (a regeneration under
 * load) took over 2 minutes (12-08 11:19: the own-site step started a lead at 448 s and systemd killed the firing at 600 s).
 */
const ITEM_RESERVE_MS = 180_000;

async function main(): Promise<void> {
  const [cmd, a, b] = process.argv.slice(2);
  switch (cmd) {
    case "tick": {
      if (!chainSupplyEnabled()) {
        console.log("lánc-utánpótlás: kikapcsolva (CHAIN_SUPPLY=off)");
        return;
      }
      const started = Date.now();
      const left = (ms: number): number => Math.max(0, Math.min(ms, TICK_DEADLINE_MS - ITEM_RESERVE_MS - (Date.now() - started)));
      // ⑭ no e-mail → out of the chain first (the regeneration must not spend the box on such a row)
      const ne = await syncNoEmailHolds();
      if (ne.held || ne.released) console.log(`e-mail nélküli sorok: ${JSON.stringify(ne)}`);
      // the owner's „Hibás” marks that a standing rule covers are re-queued by the machine (12-05: 115 marks stood)
      const { autoRouteFixMarks, settleStuckFixMarks } = await import("../src/outreach/fixMark.js");
      const fm = await autoRouteFixMarks();
      if (fm.requeued || fm.joined || fm.closed) console.log(`hibás-jelölések álló szabállyal: ${JSON.stringify(fm)}`);
      // a fix the chain could not bring to the owner's page leaves the „Javítás alatt” list with its reason (12-09)
      const st = await settleStuckFixMarks();
      if (st) console.log(`elakadt javítás lezárva indokkal: ${st}`);
      // homepage requests still waiting on the retired curated branch → lead inputs of the ordinary chain (owner 12-07)
      const { handOverPendingRequests } = await import("../src/intake/mockRequest.js");
      const ho = await handOverPendingRequests();
      if (ho) console.log(`főoldali kérés a rendes láncra: ${ho}`);
      const q = await enqueueReadyWithoutRow();
      if (q.queued || q.refused) console.log(`sor nélküli kész mock: ${JSON.stringify(q)}`);
      // ① THE OLD STOCK RUNS ALONGSIDE THE OTHER STEPS (Gépi kapu áteresztés, 2026-12-10). Measured on prod 12-09/10: in 187
      // firings over 24 h it regenerated 0 rows („done”:0, „left” 119–121) — it ran last, at ~420–460 s, when the firing's
      // deadline (TICK_DEADLINE_MS − ITEM_RESERVE_MS = 390 s) had nothing left for it, so the waiting rows whose plan was
      // made before the generator fix (5 with own photos, 114 town pages) never reached the gate („24 órája nincs ítélet”).
      // The box has room (8 vCPU, 16 GB free): it starts at the firing's start, with its own budget, and is awaited at the end.
      const oldStock = async (): Promise<void> => {
        // The offers that were on the owner's page come back first (coordinator 11-27): while some of them wait for their
        // new verdict, the old stock gets one lead a firing at most — the gate (outreach-dispatch tick) gets the box.
        const pending = await pageRejudgePending();
        // QUANTITY (11-27 evening): with work queued for the gate (refresh / verdict), the regeneration does not run at all —
        // one lead a firing still cost ~3 min of the 2 vCPU the gate needs; it resumes when the gate has caught up.
        const backlog = await gateWorkBacklog();
        // AS MUCH AS THE GATE TAKES (owner doctrine „felesleges várakozás nincs”, coordinator 12-04). Measured on prod 12-04
        // 01:55: the gate's queue 0, CPU 64 %, yet one row a firing — the brake (30, set for the 2-vCPU box) and the page
        // yield (164 offers „waiting” for a verdict, none of them in the gate's queue) both cut it to 1. Now:
        //   · the page yield holds only while those offers' verdicts really queue at the gate (pending AND a queue);
        //   · above the brake, or with a hot box (CPU ≥ REGEN_CPU_MAX), one row a firing (12-04 morning rule);
        //   · else as many rows as keep the gate's queue under the brake (each row brings its two plans), REGEN_PARALLEL at once
        //     while the queue is empty — the box's room (memoryHasRoom) still stops a firing.
        const busy = await cpuBusyPct();
        const pageYield = pending > 0 && backlog > 0;
        const slow = backlog > REGEN_MAX_GATE_BACKLOG || busy >= REGEN_CPU_MAX || pageYield;
        const limit = slow ? 1 : Math.max(1, Math.floor((REGEN_MAX_GATE_BACKLOG - backlog) / 2));
        const parallel = !slow && backlog === 0 ? REGEN_PARALLEL : 1;
        const g = await regenerateOldQueue(
          slow ? left(Math.min(REGEN_YIELD_BUDGET_MS, Math.max(0, REGEN_BUDGET_MS - (Date.now() - started)))) : left(Math.max(0, REGEN_BUDGET_MS - (Date.now() - started))),
          limit,
          parallel,
        );
        console.log(`régi mock újragenerálás: ${JSON.stringify({ ...g, backlog, cpu: busy, limit, parallel, ...(pageYield ? { yield: pending } : {}) })} · ${Math.round((Date.now() - started) / 1000)} s (párhuzamosan)`);
      };
      const oldStockRun = oldStock().catch((e) => console.error(`[régi mock újragenerálás] ${(e as Error).message}`));
      // ⑰ a pair without a Parallax gets one first (a handful of leads; then the retry and the regeneration)
      const px = await restoreParallaxQueue(60_000);
      if (px.restored || px.failed) console.log(`Parallax-pótlás: ${JSON.stringify(px)}`);
      // rows waiting for a picture whose lead got one (a source's fingerprint changed) and failed regenerations of an older
      // generator step back to the waiting note FIRST — cheap, and the retry below takes them in the same firing
      const rl = await releaseFailedRegenerations();
      if (rl) console.log(`visszalépett várakozó sor: ${rl}`);
      // the load guard (Production 12-28, the ladder's throughput — chainSupply.RETRY_LIMIT_FAST): a cool box takes more rows,
      // several at once; a hot one keeps the old one-at-a-time step, and a box that gets hot mid-step stops the extra workers
      const retryBusy = await cpuBusyPct();
      const cool = retryBusy < RETRY_CPU_MAX && loadavg()[0]! < RETRY_LOAD_PER_CORE * cpus().length && memoryHasRoom();
      const r = await retryFailedQueue(
        left(RETRY_BUDGET_MS),
        cool ? RETRY_LIMIT_FAST : 20,
        cool ? RETRY_PARALLEL : 1,
        () => loadavg()[0]! < RETRY_LOAD_PER_CORE * cpus().length && memoryHasRoom(),
      );
      if (r.tried || r.held) console.log(`render-kapu újrapróba: ${JSON.stringify({ ...r, cpu: retryBusy, load: Math.round(loadavg()[0]! * 10) / 10 })}`);
      // the lead's OWN website into its photo set (11-29, owner: „HORVÁT leaden nem találunk képet?”) — one read per lead,
      // never blocking the main plan; a held offer that gained photos is regenerated with them
      const { foundSiteStep, ownSitePhotoStep } = await import("../src/scraper/ownSitePhotoStep.js");
      // the site the own-site gate found (VAN_HONLAP): the lead's website only when its identity is proven, then
      // re-qualified (outdated → a main-plan candidate, its photos read by the step below on the next firing)
      const fs = await foundSiteStep(left(FOUND_SITE_BUDGET_MS));
      if (fs.read) console.log(`talált honlap: ${JSON.stringify(fs)}`);
      // ⑱ plans made before the lead's own photos are made again with them (coordinator 12-07, Leander)
      const { regenerateGainedPhotoPlans } = await import("../src/generator/chainSupply.js");
      const gp = await regenerateGainedPhotoPlans(left(GAINED_PHOTO_BUDGET_MS));
      if (gp.done || gp.failed) console.log(`saját képpel újra: ${JSON.stringify(gp)}`);
      // the old „has its own site” cancels (until 12-04) back to the chain once the site was read (coordinator 12-05)
      const { releaseOwnSiteCancels, rejudgeFoundSites } = await import("../src/scraper/ownSitePhotoStep.js");
      // stored found-site proofs of an older rule, judged again with today's hard identity (coordinator 12-05)
      const rj = await rejudgeFoundSites(left(FOUND_SITE_BUDGET_MS), (id) => regenerateRowOrHold(id));
      if (rj.read) console.log(`talált honlap újraítélve: ${JSON.stringify(rj)}`);
      const oc = await releaseOwnSiteCancels();
      if (oc) console.log(`régi „saját honlapja van” törlés vissza a láncba: ${oc}`);
      const os = await ownSitePhotoStep(left(OWN_SITE_BUDGET_MS), (id) => regenerateRowOrHold(id));
      if (os.read) console.log(`saját honlap képei: ${JSON.stringify(os)}`);
      // what the own site LETS (Terv-kép 12-07: „Dva apartmana” / „Két apartman” on the own site, „csak egyben kiadó” on the
      // plan): its home page read once for the letting-unit decision; the render gate's page-text rule meets the stored plan
      const { ownSiteUnitStep } = await import("../src/scraper/ownSiteUnitStep.js");
      const ou = await ownSiteUnitStep(left(OWN_SITE_UNIT_BUDGET_MS));
      if (ou.read) console.log(`saját honlap egységei: ${JSON.stringify(ou)}`);
      // a portal's offer slider / banner / header frame, or a picture repeated over several lodgings' pages, is not the
      // lodging's (quality colleague 11-30): off the stored leads, and the plans that showed one are made again
      const { templatePhotoStep } = await import("../src/scraper/templatePhotoStep.js");
      const tp = await templatePhotoStep(left(TEMPLATE_SWEEP_BUDGET_MS), (id) => regenerateRow(id), (id) => regenerateLeadPlans(id));
      if (tp.looked) console.log(`sablonképek: ${JSON.stringify(tp)}`);
      // the correction letter (ADR-0508): select by the rule, make both plans, retry a held one, send the approved —
      // before the gate-backlog pause below (a handful of leads; the owner's „Mehet” must not wait for the old stock)
      const { fixLetterStep } = await import("../src/outreach/fixLetter.js");
      // A language flag that the plan's file does not bear out is cleared first (12-04, mockLanguage.ts): no
      // re-render, the owner's Mehet stands — four approved Croatian plans waited on it with no Hungarian word on the page.
      const { recheckLanguageFlags } = await import("../src/generator/mockLanguage.js");
      const lf = await recheckLanguageFlags();
      const { releaseVerdictHolds } = await import("../src/outreach/autoDispatch.js");
      const vh = await releaseVerdictHolds();
      if (lf.checked || vh) console.log(`nyelvi kapu újramérése a fájlon: ${JSON.stringify({ ...lf, requeued: vh })}`);
      const fx = await fixLetterStep(left(FIX_BUDGET_MS));
      if (fx.selected || fx.prepared || fx.failed) console.log(`javító levél: ${JSON.stringify(fx)}`);
      await oldStockRun;
      return;
    }
    case "regen": {
      if (!a) throw new Error("regen <dispatchId>");
      console.log(JSON.stringify(await regenerateRow(a)));
      return;
    }
    case "retry": {
      if (!a || !b) throw new Error("retry <dispatchId> <planId>");
      console.log(await retryFailedPlan(a, b));
      return;
    }
    case "status": {
      const r = await sql<{ k: string; n: number }>`
        select case when a.generated_at < ${MOCK_MIN_GENERATED_AT}::timestamptz then 'régi generátor' else 'mai generátor' end
               || ' · ' || coalesce(a.inputs->'renderGate'->>'verdict', 'nincs kapu') as k, count(*)::int as n
        from outreach_dispatch d join mock_artifact a on a.id = d.artifact_id
        where d.status in ('queued', 'held') group by 1 order by 1`.execute(db);
      for (const x of r.rows) console.log(`${String(x.n).padStart(6)}  ${x.k}`);
      return;
    }
    default:
      throw new Error("parancs: tick | regen <dispatchId> | retry <dispatchId> <planId> | status");
  }
}

main()
  .catch((e) => {
    console.error((e as Error).message);
    process.exitCode = 1;
  })
  // the process ends with main: a read left behind past its time (ownSitePhotoStep's cut) must not hold the firing open until
  // systemd's TimeoutStartSec kills it (12-29) — the firing then counts as failed and fires the alert
  .finally(async () => {
    await db.destroy().catch(() => {});
    process.exit(process.exitCode ?? 0);
  });
