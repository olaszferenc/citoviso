// ADR-0405 — the automatic outreach go list (outreach_dispatch) and its timer.
//
//   tsx scripts/outreach-dispatch.mts tick [--now=ISO] [--force]   # queued leads back-to-back up to the cap (the send timer runs this; --now = one lead)
//   tsx scripts/outreach-dispatch.mts maintain                       # the heavy upkeep of the waiting plans (its own timer; sends nothing)
//   tsx scripts/outreach-dispatch.mts status                        # switch, cap, queue counts
//   tsx scripts/outreach-dispatch.mts add <leadId> <mockId> --by=<name>
//   tsx scripts/outreach-dispatch.mts import <file> --by=<name> [--dry-run]
//        file lines: lead_id|mock_id|Name   (the dispatcher's go-*.txt format)
//   tsx scripts/outreach-dispatch.mts requeue <leadId> --by=<name>
//   tsx scripts/outreach-dispatch.mts cancel <leadId> --by=<name> --reason="…"
//   tsx scripts/outreach-dispatch.mts on|off
//   tsx scripts/outreach-dispatch.mts cap <n> [--country=CZ]          # the country row's daily_quota (HU by default; 0155)
//   tsx scripts/outreach-dispatch.mts auto-approve dry|on|off          # 0155: the tick's automatic approval (autoApprove.ts)
//   tsx scripts/outreach-dispatch.mts ramp <startCap> [--growth=30] [--max=3000] [--start=YYYY-MM-DD]
//        the cold lane's ramp (coldRamp.ts): the day's total climbs from startCap by growth% per
//        working day up to max; each firing sends its even share; the brake judges yesterday
//   tsx scripts/outreach-dispatch.mts ramp release | ramp off        # lift the brake's hold / no ramp (static caps)
//   tsx scripts/outreach-dispatch.mts resend-spam --by=<name> [--dry-run] [--limit=n] [--since=ISO] [--until=ISO]
//        ADR-0459: the Gmail letters lost in the main domain's spam window go back on the list (requeueResend)
//   tsx scripts/outreach-dispatch.mts list [--status=held]
//   tsx scripts/outreach-dispatch.mts attach-second --sent [--dry-run]
//        owner 2026-10-26: the links the timer already SENT with one plan get the second
//        (Vera-PASSed) plan added, once, without any message to the lead
//
// `tick` sends nothing while the switch is off, outside weekday 9–16 Budapest, or over the
// daily cap. `--force` ignores ONLY the switch (a supervised first run).

import { readFile } from "node:fs/promises";
import { db } from "../src/db/client.js";
import { gateBacklogOver, markBarrenHeroPlans, markDeadPhotoPlans, markSignagePictures, markWeakHeroPlans, REFRESH_MAX_GATE_BACKLOG, refreshStaleQueue, regateStaleQueue, replanUnfitQueue, syncNoEmailHolds } from "../src/generator/mockRefresh.js";
import {
  cancelDispatch,
  DISPATCH_HOME_COUNTRY,
  dispatchStatus,
  getAutoDispatchSettings,
  attachSecondPlan,
  enqueueDispatch,
  requeueDispatch,
  requeueResend,
  lastSentTodayAt,
  openQuotaCountries,
  runDispatchTick,
  sentToday,
  setAutoDispatchSettings,
} from "../src/outreach/autoDispatch.js";
import { sql } from "kysely";
import { countryQuotaSum, parseColdRamp, tickAllowance } from "../src/outreach/coldRamp.js";
import { repairLabelledEmails } from "../src/scraper/emailLabelRepair.js";
import { flushOwnCopyDigest } from "../src/outreach/ownCopyDigest.js";
import { budapestIsoDay } from "../src/text/budapestTime.js";

const args = process.argv.slice(2);
const cmd = args[0];
const pos = args.filter((a) => !a.startsWith("--")).slice(1);
function opt(name: string): string | undefined {
  const p = args.find((a) => a.startsWith(`--${name}=`));
  return p?.slice(name.length + 3);
}
const flag = (name: string) => args.includes(`--${name}`);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DRAIN_BUDGET_MS = 8 * 60_000;
/** The refresh step's share of a firing, and the unit's whole budget (TimeoutStartSec=600, with air). */
const REFRESH_BUDGET_MS = 75_000;
/** REFRESH FIRST WHEN BEHIND (coordinator 12-07: after the 08:57 deploy the owner's page fell 109 → 40 while the refresh did
 *  12 plans a firing with 156 waiting — the six look-again sweeps took ~4 of the firing's 9 minutes before it). With more than
 *  REFRESH_BEHIND plans marked for the re-render, the re-render runs FIRST with the larger share, and every look-again sweep
 *  gets SWEEP_BEHIND_MS (they mark more plans for a queue that is already behind; their cursors carry on next firing). */
const REFRESH_BEHIND = 20;
const REFRESH_BEHIND_BUDGET_MS = 180_000;
const SWEEP_BEHIND_MS = 15_000;
/** THE GATE FIRST WHEN ITS QUEUE IS LONG (coordinator 12-07 13:2x: 545 waiting plans with no verdict after a gate-version bump
 *  and the new landscapes, ~40 verdicts a firing because the sweeps and the page-only refresh took ~4½ of the 9 minutes). With
 *  more than GATE_BEHIND plans waiting for a verdict, the sweeps get SWEEP_BEHIND_MS, the refresh only its first page-only pass,
 *  and the re-judging the rest of the firing (the plans the sweeps would mark go back through this same gate anyway). */
const GATE_BEHIND = 60;
/** The dead-photo look per firing (mockRefresh.markDeadPhotoPlans): one request per photo, three at a time. */
const ALIVE_BUDGET_MS = 60_000;
/** The opening-bar look per firing (mockRefresh.markWeakHeroPlans): the local classifier, cached per photo URL. */
const HERO_BAR_BUDGET_MS = 60_000;
/** Re-judging the waiting plans (mockRefresh.regateStaleQueue): ~30 s a plan. At least this much a firing, and since
 *  2026-11-27 (HR approval chain: 4 105 of 4 137 waiting plans had no current verdict, ~5 judged a firing) whatever
 *  the unit has left, minus room for the one render still running when the budget ends. */
const REGATE_BUDGET_MS = 150_000;
/** 11-29 (coordinator: „emeld a keretet, ahol a gép bírja”): 60 → 30 s. The step's hard deadline is budget + 15 s
 *  (REGATE_GRACE_MS), so the firing still ends ~45 s before UNIT_BUDGET_MS and ~105 s before TimeoutStartSec=600. */
const REGATE_TAIL_MS = 30_000;
const UNIT_BUDGET_MS = 9 * 60_000;

function needBy(): string {
  const by = opt("by")?.trim();
  if (!by) throw new Error("--by=<név> kötelező (ki tette a sorba)");
  return by;
}

async function main(): Promise<void> {
  switch (cmd) {
    case "tick": {
      // THE SEND LANE (coordinator 11-30: one letter every ~9 minutes): this firing only sends. The
      // upkeep of the waiting plans (gate re-judging, mock refresh, dead photos, replanning) runs in
      // `maintain`, its own unit — a 9-minute upkeep firing no longer holds the next send.
      const nowArg = opt("now");
      const now = nowArg ? new Date(nowArg) : new Date();
      if (Number.isNaN(now.getTime())) throw new Error("hibás --now");
      // 11-30: the owner's copies of the cold letters go out as one digest an hour (ownCopyDigest.ts) — whatever the switch.
      if (!nowArg) await flushOwnCopyDigest().catch((e) => console.error(`[own-copy-digest] hiba: ${(e as Error).message}`));
      // Owner 2026-10-27: an approved lead goes out as soon as it is queued, not one per timer
      // tick — the modem queue paces the SMS/MMS half by itself. The tick drains back-to-back
      // until cap/empty/window/off, but stops within DRAIN_BUDGET_MS so the oneshot unit stays
      // under its TimeoutStartSec=600; the next timer firing carries on.
      // With a cold RAMP (coldRamp.ts, owner 2026-11-18) a firing sends only its even share of
      // the day's remainder, a few seconds apart — the volume spreads over the whole window.
      const started = Date.now();
      const settings = await getAutoDispatchSettings();
      const allowance = settings.ramp ? tickAllowance(now, settings.ramp, await sentToday(), nowArg ? null : await lastSentTodayAt(), countryQuotaSum(await openQuotaCountries())) : Number.POSITIVE_INFINITY;
      let done = 0;
      for (;;) {
        const at = nowArg ? now : new Date();
        if (done >= allowance) {
          console.log(`outreach-dispatch @ ${at.toISOString()}: {"kind":"paced","sent":${done},"allowance":${allowance}}`);
          return;
        }
        const r = await runDispatchTick(at, { force: flag("force") });
        console.log(`outreach-dispatch @ ${at.toISOString()}: ${JSON.stringify(r)}`);
        if (r.kind !== "done" || nowArg || Date.now() - started > DRAIN_BUDGET_MS) return;
        if (r.status === "sent") done++;
        if (settings.ramp) await new Promise((res) => setTimeout(res, 3000 + Math.floor(Math.random() * 6000)));
      }
    }
    case "maintain": {
      const tickStarted = Date.now();
      // The copy digest has a second clock here: the send unit may stand (window, switch) for hours.
      await flushOwnCopyDigest().catch((e) => console.error(`[own-copy-digest] hiba: ${(e as Error).message}`));
      // THE PIPELINE REFRESHES ITS OWN MOCKS (owner 2026-11-25): a waiting mock below the current
      // generator's bar is re-rendered here, a batch per firing, inside the unit's 600 s — then the
      // quality colleague looks at it again. Sends nothing.
      // A plan that cannot carry the lead's photos goes back to the chain's main plan (HR approval chain 11-27) —
      // SQL only, before the refresh, so the refresh and the gate do not spend time on it.
      // ⑭ a lead without an e-mail address leaves the chain (and comes back once it has one) — SQL only, first
      // An address a label got glued to („e-mailinfo@…”, 11-30) is repaired before anything reads it — SQL only.
      {
        const lr = await repairLabelledEmails();
        if (lr.leads || lr.prospects || lr.resent || lr.typoFixed) console.log(`címkés e-mail-címek javítva: ${JSON.stringify(lr)}`);
      }
      // Production coordinator 12-13: a town field the Maps postcode got glued to („Bol 21420”) loses it, when the rest is
      // exactly one known settlement of the country (scraper/cityPostcodeRepair.ts) — SQL pre-filter + one TypeScript rule.
      {
        const { repairCityPostcodes } = await import("../src/scraper/cityPostcodeRepair.js");
        const cp = await repairCityPostcodes().catch((e) => (console.error(`[település-irányítószám] ${(e as Error).message}`), null));
        if (cp && cp.fixed) console.log(`település-mező irányítószáma levéve: ${cp.fixed} (${cp.changes.slice(0, 5).map((c) => `${c.from} → ${c.to}`).join("; ")})`);
      }
      // ADR-0552: a row taken off the owner's page gets the moment of its take-down, so only a plan re-rendered since returns.
      {
        const { stampTakedownHolds } = await import("../src/generator/mockRefresh.js");
        const st = await stampTakedownHolds();
        if (st) console.log(`levett sorok időbélyeget kaptak: ${st}`);
      }
      {
        const ne = await syncNoEmailHolds();
        if (ne.held || ne.released) console.log(`e-mail nélküli sorok: ${JSON.stringify(ne)}`);
      }
      // ADR-0546: an owner-approved letter held only because the gate's re-try left its two plans one picture apart
      // goes back on the send queue (one photo set — console/data.samePhotoPool; the owner's yes on both files). SQL + a stat.
      {
        const { releaseAttachHolds } = await import("../src/outreach/autoDispatch.js");
        const ah = await releaseAttachHolds();
        if (ah.released) console.log(`második terv újracsatolható, vissza a sorba: ${JSON.stringify(ah)}`);
      }
      // ADR-0567 (coordinator 12-04): a row held on its shared phone is judged again under the „csoportból egy” rule.
      {
        const { releaseSharedPhoneHolds } = await import("../src/outreach/autoDispatch.js");
        const sp = await releaseSharedPhoneHolds();
        if (sp.released || sp.requeued) console.log(`közös telefonszám újraítélve: ${JSON.stringify(sp)}`);
      }
      // coordinator 12-06: the owner's yes covers the address it was given for — a changed / cleared address leaves the queue
      {
        const { recallAddressChangedApprovals } = await import("../src/outreach/autoDispatch.js");
        const ra = await recallAddressChangedApprovals();
        if (ra.toPage || ra.noAddress) console.log(`jóváhagyás után változott címzett, ki a sorból: ${JSON.stringify(ra)}`);
      }
      // ADR-0562 (coordinator 12-04): an owner-approved plan held on a photo-rule VERSION refusal goes back on the queue.
      {
        const { releaseOwnerApprovedPhotoHolds } = await import("../src/outreach/autoDispatch.js");
        const oy = await releaseOwnerApprovedPhotoHolds();
        if (oy) console.log(`tulaj-jóváhagyott, fotószabály-verzió miatt tartott terv vissza a sorba: ${oy}`);
      }
      // ADR-0555 (coordinator 12-03): a letter refused for our provider's IP (a blocklist) is retried once a day.
      {
        const { releaseListingWaits } = await import("../src/outreach/bounceResend.js");
        const lw = await releaseListingWaits();
        if (lw) console.log(`IP-tiltólista utáni napi újrapróba, vissza a sorba: ${lw}`);
      }
      // ADR-0551: a twin hold measured once at the claim is measured again; no twin today → back to the chain.
      {
        const { releaseStaleTwinHolds } = await import("../src/outreach/autoDispatch.js");
        const tw = await releaseStaleTwinHolds();
        if (tw.released) console.log(`iker-tartás újramérve, vissza a láncba: ${JSON.stringify(tw)}`);
      }
      // 12-13 (Production coordinator): a waiting row the send gate surely holds says so (no verdict is coming for it), and goes
      // back to the gate the firing its reason goes (pipeline/sendHolds.syncChainSendHolds).
      {
        const { syncChainSendHolds } = await import("../src/pipeline/sendHolds.js");
        const sh = await syncChainSendHolds().catch((e) => ({ held: 0, released: 0, updated: 0, error: (e as Error).message }));
        if (sh.held || sh.released || sh.updated || sh.error) console.log(`küldés-tartás a láncban: ${JSON.stringify(sh)}`);
      }
      // ADR-0551 (owner 2026-12-03): a resend held for the owner's decision goes to his page as a fresh offer, or is ruled out with its reason.
      {
        const { releaseResendDecisionHolds } = await import("../src/outreach/autoDispatch.js");
        const rd = await releaseResendDecisionHolds();
        if (rd.released || rd.excluded) console.log(`újraküldés a tulaj lapjára: ${JSON.stringify(rd)}`);
      }
      {
        const p = await replanUnfitQueue();
        if (p.replanned || p.setAside || p.measured || p.released) console.log(`újratervezés: ${JSON.stringify(p)}`);
      }
      // REFRESH FIRST WHEN BEHIND (12-07): the plans already marked for the re-render go before the sweeps mark more.
      let gateQueue = 0;
      const refreshOnce = async (want: number): Promise<number> => {
        const budget = Math.min(want, UNIT_BUDGET_MS - (Date.now() - tickStarted));
        if (budget <= 0) return -1;
        // THE REFRESH BRAKE (coordinator 11-29): the gate's own queue over the bar → only the page's offers are refreshed.
        gateQueue = await gateBacklogOver(Math.max(REFRESH_MAX_GATE_BACKLOG, GATE_BEHIND));
        const pageOnly = gateQueue > REFRESH_MAX_GATE_BACKLOG;
        const r = await refreshStaleQueue(budget, undefined, { pageOnly });
        if (pageOnly) console.log(`mock-frissítés: szünetel — a kapu sora > ${REFRESH_MAX_GATE_BACKLOG}, csak a lap és a félkész ajánlatok sorai: ${JSON.stringify(r)}`);
        else if (r.refreshed || r.failed) console.log(`mock-frissítés: ${JSON.stringify(r)}`);
        return r.left;
      };
      const firstLeft = await refreshOnce(REFRESH_BUDGET_MS);
      const behind = firstLeft > REFRESH_BEHIND;
      const gateBehind = gateQueue > GATE_BEHIND;
      const sweepMs = (ms: number) => Math.min(behind || gateBehind ? SWEEP_BEHIND_MS : ms, UNIT_BUDGET_MS - (Date.now() - tickStarted));
      if (behind) console.log(`mock-frissítés lemaradásban (${firstLeft} vár): a söprések ${SWEEP_BEHIND_MS / 1000} s-ot kapnak, a frissítés többet`);
      else if (gateBehind) console.log(`kapu lemaradásban (> ${GATE_BEHIND} ítéletre vár): a söprések ${SWEEP_BEHIND_MS / 1000} s-ot kapnak, a kapu a maradékot`);
      // A waiting plan whose photo the portal took down (404 / an HTML page) is no longer current: the refresh below
      // re-renders it without the dead photo (11-29, Bodzavirág — photoAlive.ts). Up to a minute per firing.
      {
        const a = await markDeadPhotoPlans(sweepMs(ALIVE_BUDGET_MS));
        if (a.dead) console.log(`halott képes tervek: ${JSON.stringify(a)}`);
      }
      // The opening bar (owner 11-30, Galagonya): a waiting plan that opens on a room / a dark photo is marked once, the
      // refresh below re-renders it with the ladder (passing own photo → town picture → base hero). Up to a minute.
      {
        const w = await markWeakHeroPlans(sweepMs(HERO_BAR_BUDGET_MS));
        if (w.weak || w.looked) console.log(`nyitókép-mérce: ${JSON.stringify(w)}`);
      }
      // Bare rock / a mountain face over a town strip (brief hero-kopar-szikla-vis, 12-01: Vis, Makarska): a waiting plan that
      // opens on such a town picture or library landscape is marked once, the refresh below takes the next one. Up to a minute.
      {
        const b = await markBarrenHeroPlans(sweepMs(HERO_BAR_BUDGET_MS));
        if (b.barren || b.looked) console.log(`kopár-szikla hős: ${JSON.stringify(b)}`);
      }
      // THE LIBRARY PICTURE'S CEILING + THE OWNER'S REFUSED LIBRARY PICTURES (owner 12-06, baseHeroCap.markLibraryHeroPlans): a
      // waiting plan over the 3-live-plan / one-per-settlement ceiling, or on a picture the owner refused on any lead, is marked —
      // the refresh below re-renders it with the unit's next picture, or it waits for one.
      {
        const { logLibraryHeroWaitHourly, markLibraryHeroPlans, markTownHeroPlans } = await import("../src/generator/baseHeroCap.js");
        const l = await markLibraryHeroPlans().catch((e) => (console.error(`[könyvtári hős] ${(e as Error).message}`), null));
        if (l && l.marked) console.log(`könyvtári hős plafon / tiltás: ${JSON.stringify(l)}`);
        // …and the same ceiling on a TOWN picture (coordinator 12-06, QA-3: Komiža — 6 plans on one aerial view): a plan past
        // the first 3 live ones is marked, the refresh takes the town's next excellent picture, else the unit's library one
        const tw = await markTownHeroPlans().catch((e) => (console.error(`[településkép plafon] ${(e as Error).message}`), null));
        if (tw && tw.marked) console.log(`településkép plafon: ${JSON.stringify(tw)}`);
        // the hourly count of the leads waiting for a picture, per unit (coordinator 12-06 — the 08/20 report reads it)
        const w = await logLibraryHeroWaitHourly().catch(() => null);
        if (w) console.log(`könyvtári hős — nyitóképre vár: ${JSON.stringify(w)}`);
      }
      // No campaign banner / billboard on a page (quality coordinator 12-06, Illaberek / Eger — mockRefresh.markSignagePictures):
      // the stored town pictures looked at once, a marked one leaves its set and the plans that show it. Up to a minute.
      {
        const g = await markSignagePictures(sweepMs(HERO_BAR_BUDGET_MS));
        if (g.looked || g.plans || g.sent) console.log(`molinós településkép: ${JSON.stringify(g)}`);
      }
      // The same „own” photo in another lead's source (QA-3, quality coordinator 12-06 — mockRefresh.markCrossLeadPlans): about
      // hourly the waiting and the sent plans showing such a photo as the opening or a section picture are marked for the re-render.
      {
        const { markCrossLeadPlans } = await import("../src/generator/mockRefresh.js");
        const x = await markCrossLeadPlans().catch((e) => (console.error(`[másik lead képe] ${(e as Error).message}`), null));
        if (x) console.log(`másik lead forrásában is szereplő kép: ${JSON.stringify(x)}`);
      }
      // An excellent own photo opens before the library (quality coordinator 12-07 — mockRefresh.markOwnHeroRestorePlans): the
      // waiting and the sent plans opening on a town / library picture while an own photo passes every opening rule today are
      // marked once for the re-render (the owner's Mehet carried). Up to a minute.
      {
        const { markOwnHeroRestorePlans } = await import("../src/generator/mockRefresh.js");
        const o = await markOwnHeroRestorePlans(sweepMs(HERO_BAR_BUDGET_MS)).catch((e) => (console.error(`[saját nyitókép vissza] ${(e as Error).message}`), null));
        if (o && (o.looked || o.restored)) console.log(`saját nyitókép vissza: ${JSON.stringify(o)}`);
      }
      // Another business's sign never opens a page (quality coordinator 12-07 — mockRefresh.markForeignSignPlans): the waiting
      // and the sent plans' opening pictures read once (scene text, cached), a restaurant / shop / bank sign or another
      // lodging's name puts the plan in the re-render (the owner's Mehet carried). Up to a minute.
      {
        const { markForeignSignPlans } = await import("../src/generator/mockRefresh.js");
        const f = await markForeignSignPlans(sweepMs(HERO_BAR_BUDGET_MS)).catch((e) => (console.error(`[idegen felirat] ${(e as Error).message}`), null));
        if (f && (f.looked || f.marked)) console.log(`idegen üzlet felirata a nyitóképen: ${JSON.stringify(f)}`);
      }
      // 0171 (brief 2026-12-01): a lead that told us its unit count / sent its own photos in its reply gets its plan
      // re-rendered with them (same link) — before the stock refresh, these are answers a person waits for. Up to 2 min.
      {
        const { backfillOwnerUnits, renderDueOwnerPlans, dropOwnLetterPhotos } = await import("../src/generator/ownerPlan.js");
        // our own letter picture quoted back as „the lead's photo” leaves first (brief sajat-kep-visszajon 12-28)
        const own = await dropOwnLetterPhotos().catch((e) => (console.error(`[owner-plan] saját levélkép levétele: ${(e as Error).message}`), null));
        if (own?.dropped) console.log(`saját levélkép levéve a lead képei közül: ${JSON.stringify(own)}`);
        const noted = await backfillOwnerUnits().catch((e) => (console.error(`[owner-plan] egységszám-visszaolvasás: ${(e as Error).message}`), 0));
        const o = await renderDueOwnerPlans(Math.min(120_000, UNIT_BUDGET_MS - (Date.now() - tickStarted)));
        if (noted || o.rendered || o.failed) console.log(`lead saját adataival újrarenderelt terv: ${JSON.stringify({ noted, ...o })}`);
      }
      // the second pass: what the sweeps just marked, and — when behind — the larger share of the firing
      if (firstLeft !== 0 && (behind || !gateBehind)) await refreshOnce(behind ? REFRESH_BEHIND_BUDGET_MS - REFRESH_BUDGET_MS : REFRESH_BUDGET_MS);
      // …and re-judges the waiting plans whose render-gate verdict is from an older rule version (11-26).
      const left = UNIT_BUDGET_MS - (Date.now() - tickStarted);
      const gateBudget = Math.min(left, Math.max(REGATE_BUDGET_MS, left - REGATE_TAIL_MS));
      if (gateBudget > 0) {
        const g = await regateStaleQueue(gateBudget, Number.POSITIVE_INFINITY);
        if (g.judged || g.held || g.released) console.log(`kapu-újramérés: ${JSON.stringify(g)}`);
      }
      return;
    }
    case "ramp": {
      // ramp <startCap> [--growth=30] [--max=3000] [--start=YYYY-MM-DD] | ramp off | ramp release
      const sub = pos[0];
      if (sub === "off") {
        console.log(JSON.stringify(await setAutoDispatchSettings({ ramp: null })));
        return;
      }
      if (sub === "release") {
        const cur = await getAutoDispatchSettings();
        if (!cur.ramp) throw new Error("nincs felfutás beállítva");
        console.log(JSON.stringify(await setAutoDispatchSettings({ ramp: { ...cur.ramp, holdCap: null } })));
        return;
      }
      const startCap = Number(sub);
      const growthPct = Number(opt("growth") ?? "30");
      const maxCap = Number(opt("max") ?? "3000");
      const startDay = opt("start") ?? budapestIsoDay(new Date());
      if (!Number.isInteger(startCap) || startCap < 1) throw new Error("ramp <induló napi darab ≥ 1> [--growth=%] [--max=n] [--start=YYYY-MM-DD] | off | release");
      const ramp = parseColdRamp({ startDay, startCap, growthPct, maxCap });
      if (!ramp) throw new Error("hibás felfutás: growth ≥ 0, max ≥ induló, start = ÉÉÉÉ-HH-NN");
      console.log(JSON.stringify(await setAutoDispatchSettings({ ramp })));
      return;
    }
    case "status": {
      console.log(JSON.stringify(await dispatchStatus(), null, 2));
      return;
    }
    case "add": {
      const [leadId, mockId] = pos;
      if (!leadId || !mockId || !UUID.test(leadId) || !UUID.test(mockId)) throw new Error("add <leadId> <mockId> (teljes UUID)");
      const r = await enqueueDispatch({ leadId, artifactId: mockId, by: needBy() });
      console.log(r.ok ? `OK sorba: ${leadId}` : `NEM: ${leadId} — ${r.reason}`);
      if (!r.ok) process.exitCode = 2;
      return;
    }
    case "import": {
      const file = pos[0];
      if (!file) throw new Error("import <fájl>");
      const by = needBy();
      const dry = flag("dry-run");
      let ok = 0;
      let refused = 0;
      for (const line of (await readFile(file, "utf8")).split("\n")) {
        const [leadId, mockId, name] = line.split("|").map((s) => s.trim());
        if (!leadId) continue;
        if (!UUID.test(leadId) || !mockId || !UUID.test(mockId)) {
          console.log(`SOR HIBÁS: ${line}`);
          refused++;
          continue;
        }
        if (dry) {
          console.log(`DRY ${leadId} ${mockId} ${name ?? ""}`);
          ok++;
          continue;
        }
        const r = await enqueueDispatch({ leadId, artifactId: mockId, by });
        console.log(r.ok ? `OK   ${name ?? leadId}` : `NEM  ${name ?? leadId} — ${r.reason}`);
        if (r.ok) ok++;
        else refused++;
      }
      console.log(`\nSorba: ${ok} · elutasítva: ${refused}${dry ? " (DRY-RUN — semmi nem változott)" : ""}`);
      return;
    }
    case "requeue": {
      const leadId = pos[0];
      if (!leadId || !UUID.test(leadId)) throw new Error("requeue <leadId>");
      console.log((await requeueDispatch(leadId, needBy())) ? "OK újra sorban" : "nincs tartott/visszavont sora");
      return;
    }
    case "resend-spam": {
      // ADR-0459 follow-up: the Gmail recipients whose letter fell into the main domain's spam window
      // (2026-11-16 11:05 → 11-18 12:30) go back on the go list for the cold lane. Only lost letters:
      // no human view, no reply, no unsubscribe, not a customer; requeueResend re-checks each one.
      const by = needBy();
      const dry = flag("dry-run");
      const limit = Number(opt("limit") ?? "1000");
      const since = opt("since") ?? "2026-11-16T11:05:00+01:00";
      const until = opt("until") ?? "2026-11-18T12:30:00+01:00";
      const rows = await db
        .selectFrom("prospect as p")
        .innerJoin("outreach_dispatch as d", "d.lead_id", "p.lead_id")
        .innerJoin("lead as l", "l.id", "p.lead_id")
        .select(["p.id as prospectId", "p.lead_id as leadId", "p.contact_email as email", "p.email_sent_at as sentAt", "l.name as name"])
        .where("d.status", "=", "sent")
        .where("p.email_sent_at", ">=", new Date(since))
        .where("p.email_sent_at", "<=", new Date(until))
        .where("p.archived_at", "is", null)
        .where(sql<boolean>`lower(split_part(p.contact_email, '@', 2)) in ('gmail.com', 'googlemail.com')`)
        .orderBy("p.email_sent_at")
        .limit(limit)
        .execute();
      let ok = 0;
      let refused = 0;
      for (const r of rows) {
        if (dry) {
          console.log(`DRY ${r.email} · ${r.name} · ${new Date(r.sentAt as Date).toISOString().slice(0, 16)}`);
          ok++;
          continue;
        }
        const res = await requeueResend(r.leadId, by, "Gmail-spam ablak 11-16 11:05 → 11-18 12:30, citoviso.com");
        if (res.ok) ok++;
        else refused++;
        console.log(res.ok ? `OK újra sorban: ${r.email} · ${r.name}` : `NEM: ${r.email} · ${r.name} — ${res.reason}`);
      }
      console.log(`${dry ? "DRY " : ""}összesen: ${ok} sorba, ${refused} elutasítva (${rows.length} jelölt)`);
      return;
    }
    case "cancel": {
      const leadId = pos[0];
      const reason = opt("reason")?.trim();
      if (!leadId || !UUID.test(leadId) || !reason) throw new Error('cancel <leadId> --by=<név> --reason="…"');
      console.log((await cancelDispatch(leadId, needBy(), reason)) ? "OK visszavonva" : "nincs várakozó/tartott sora");
      return;
    }
    case "auto-approve": {
      // 0155: the dispatch tick's automatic approval (autoApprove.ts). `dry` lists what it would approve now;
      // `on` / `off` flip outreach_auto.autoApprove. ⛔ `on` only after the Debian crontab's old auto-approve
      // line is commented out (the cutover step) — the two together approve twice.
      const sub = pos[0];
      if (sub === "on" || sub === "off") {
        console.log(JSON.stringify(await setAutoDispatchSettings({ autoApprove: sub === "on" })));
        return;
      }
      if (sub !== "dry") throw new Error("auto-approve dry|on|off");
      const { runAutoApprove } = await import("../src/outreach/autoApprove.js");
      const r = await runAutoApprove({ go: false });
      console.log(`pending=${r.pending} pick=${r.picks.length} ${JSON.stringify(r.by)} owner=${r.ownerLeft} dry`);
      for (const p of r.picks) console.log(`  ${p.item.leadId}  ${p.key}  ${p.item.country}  ${p.item.name}`);
      return;
    }
    case "on":
    case "off": {
      console.log(JSON.stringify(await setAutoDispatchSettings({ enabled: cmd === "on" })));
      return;
    }
    case "cap": {
      // „Országok / Árazás” 4. fázis (0155): the cap is the country row's daily_quota (the Kiküldés tab writes the same).
      const n = Number(pos[0]);
      if (!Number.isInteger(n) || n < 0) throw new Error("cap <egész szám ≥ 0> [--country=XX]");
      const cc = (opt("country")?.trim().toUpperCase() || DISPATCH_HOME_COUNTRY);
      if (!/^[A-Z]{2}$/.test(cc)) throw new Error("--country=<ISO-2>");
      const r = await db.updateTable("country").set({ daily_quota: n }).where("iso2", "=", cc).executeTakeFirst();
      if (!Number(r.numUpdatedRows)) throw new Error(`nincs ${cc} ország-sor`);
      console.log(`OK ${cc} napi keret = ${n}`);
      return;
    }
    case "list": {
      const status = opt("status");
      let q = db
        .selectFrom("outreach_dispatch as d")
        .innerJoin("lead as l", "l.id", "d.lead_id")
        .select(["d.lead_id", "d.status", "d.queued_by", "d.queued_at", "d.sent_at", "d.note", "l.name"])
        .orderBy("d.queued_at");
      if (status) q = q.where("d.status", "=", status as never);
      for (const r of await q.execute()) {
        console.log(`${r.status.padEnd(9)} ${r.lead_id} ${r.name} · ${r.queued_by}${r.note ? ` · ${r.note}` : ""}`);
      }
      return;
    }
    case "attach-second": {
      if (!flag("sent")) throw new Error("attach-second --sent [--dry-run]");
      const rows = await db
        .selectFrom("outreach_dispatch as d")
        .innerJoin("lead as l", "l.id", "d.lead_id")
        .select(["d.prospect_id", "l.name"])
        .where("d.status", "=", "sent")
        .where("d.prospect_id", "is not", null)
        .execute();
      let ok = 0;
      for (const r of rows) {
        if (flag("dry-run")) {
          console.log(`DRY ${r.name}`);
          continue;
        }
        const a = await attachSecondPlan(r.prospect_id!, { extendOffered: true });
        console.log(a.ok ? `OK   ${r.name}${a.attached ? "" : " (már volt)"}` : `NEM  ${r.name} — ${a.note}`);
        if (a.ok) ok++;
      }
      console.log(`\nmásodik terv: ${ok}/${rows.length}`);
      return;
    }
    default:
      throw new Error("parancs: tick | status | add | import | requeue | cancel | on | off | cap | ramp | list | attach-second");
  }
}

// The process ENDS when the command ends (coordinator 11-27): a render-gate audit cut at its deadline (an OCR worker,
// a page still loading) must not keep the oneshot unit alive until systemd kills it at TimeoutStartSec — stdout is
// drained first so the step's log line reaches the journal.
const drained = (): Promise<void> => new Promise((resolve) => process.stdout.write("", () => resolve()));
main()
  .catch((e) => {
    console.error((e as Error).message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.destroy().catch(() => undefined);
    await drained();
    process.exit(process.exitCode ?? 0);
  });
