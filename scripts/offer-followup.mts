// ADR-0287 — the escalation follow-up tick, HOURLY (citoviso-offer-followup.timer).
// It used to ride the daily 07:00 billing tick; with an operator-set delay from 1 hour
// (ADR-0286) a daily tick made the reminder late by up to a day and let it miss short
// offers entirely. Outside 8–20 Budapest the run sends nothing (followupWindowBlocks);
// a reminder due at night goes with the first run of the morning. One send per offer
// is guaranteed by the atomic claim (claimFollowup), not by the tick interval.
//
// ADR-0344 — the same hourly tick carries the free-trial T−3 / T−1 warnings (they must go
// weekdays 9–16, the daily 07:00 billing tick never runs inside that window). Both LIVE
// with the owner-approved wording (src/trial/notices.ts, trialNoticeDeps): the e-mail
// since C2, the accent-free SMS with the link since C2b (2026-10-09).
//
// ADR-0345 — and the purge warning 7 days before a lapsed trial's data is deleted (same
// weekday 9–16 window). LIVE with the owner-approved letter "A" (2026-10-09,
// assets/design-refs/console/proba-torles-level/); the daily purge itself stays DRY until
// it goes live with the big deploy (separate owner permission).
// The same tick runs the free-trial WATCH (src/trial/watch.ts, migration 0100): five stuck-
// trial states (lapse overdue, warning failed, site not live, paid continuation without
// invoice/subscription, login letter not sent) → operator e-mail + SMS, once per incident.
// HOURLY on purpose: it also catches the daily 07:00 billing tick being dead.
// EVERY step has its own try/catch (as billing-cycle.ts): one shared block let a throwing
// escalation follow-up skip the trial warnings and the purge warning every hour while the
// fault lasted (IT C6.1). A failed step → non-zero exit, the rest still run.
// ADR-0374 — and the STALL WATCH (src/console/stallWatch.ts): a payment the gateway never
// closed, a domain stuck before registration, an SMS queue not draining, an iCal link failing
// for a day, a dead Anthropic key → house mail (+ filtered SMS for the severe ones), once each.
// ADR-0442 — and the NON-OPENER FOLLOW-UP letter (src/outreach/nonOpenerFollowup.ts): a lead who
// never opened the link, 14 days after its last outreach on any channel, gets ONE letter that opens
// with the plan image; ≤ the country's share per tick, ≤ the daily cap, weekday 8–17 Budapest. It runs LAST, on its own
// time budget (2026-12-30 — see the step).
// 2026-11-30 (owner: „Ha egy próba lejár, a gép magától zárja le”) — and the trial LAPSE itself
// (src/trial/expiry.ts lapseExpiredTrials, the same code path as the daily billing tick): a trial
// that ended at 09:33 UTC stayed 'active' with its site up until the next 07:00 UTC billing run,
// up to ~22 h. Hourly here, ≤ 1 h late; the billing tick keeps its own call (idempotent: only
// 'active' rows move).
//   tsx scripts/offer-followup.mts [--now=2026-10-01T09:00:00+02:00]

import { sendEscalationFollowups } from "../src/outreach/escalationFollowup.js";
import { lapseExpiredTrials, runTrialNotices } from "../src/trial/expiry.js";
import { lapseNoticeDeps, purgeWarningDeps, trialNoticeDeps } from "../src/trial/notices.js";
import { runLapseNotices } from "../src/trial/lapseNotice.js";
import { loginReminderDeps, runLoginReminders } from "../src/trial/loginReminders.js";
import { escalationDeps, runTrialEscalation } from "../src/trial/escalation.js";
import { runPurgeWarnings } from "../src/trial/retention.js";
import { runTrialWatch } from "../src/trial/watch.js";
import { runStallWatch } from "../src/console/stallWatch.js";
import { runClientNotices } from "../src/console/clientNotify.js";
import { flushNightSmsDigest } from "../src/console/houseAlert.js";
import { flushRenewalPaymentDigest } from "../src/console/paymentAlert.js";
import { runNonOpenerFollowups } from "../src/outreach/nonOpenerFollowup.js";
import { db } from "../src/db/client.js";
import { runModuleTryTick } from "../src/tenant/moduleTry.js";
import { sendModuleTryReminder } from "../src/payment/accountMail.js";
import { rerenderTenantSnapshot } from "../src/tenant/editor.js";

const nowArg = process.argv.find((a) => a.startsWith("--now="));
const now = nowArg ? new Date(nowArg.slice("--now=".length)) : new Date();
if (Number.isNaN(now.getTime())) {
  console.error("invalid --now date");
  process.exit(1);
}

// Non-zero exit → the unit's OnFailure= mails the house (ADR-0276).
try {
  const f = await sendEscalationFollowups(now);
  console.log(`offer-followup @ ${now.toISOString()}:`, JSON.stringify(f));
} catch (e) {
  console.error("offer-followup HIBA:", e);
  process.exitCode = 1;
}
// ADR-0515: 7-day module tries — switched off at their end (no charge), reminded a day before.
try {
  const mt = await runModuleTryTick(now, {
    rerender: (tenantId) => rerenderTenantSnapshot(tenantId, { as: "live" }),
    remind: sendModuleTryReminder,
  });
  console.log(`module-try @ ${now.toISOString()}:`, JSON.stringify(mt));
} catch (e) {
  console.error("module-try HIBA:", e);
  process.exitCode = 1;
}
// Before the notices: a trial whose time is up is paused first, never warned again.
try {
  const t = await lapseExpiredTrials(now);
  console.log(`trial-lapse @ ${now.toISOString()}:`, JSON.stringify(t));
} catch (e) {
  console.error("trial-lapse HIBA:", e);
  process.exitCode = 1;
}
// The lapse notice — DRY (logs only) until the owner approves the wording (TRIAL_LAPSE_NOTICE_LIVE).
try {
  const deps = lapseNoticeDeps(now);
  const x = await runLapseNotices(now, deps);
  console.log(`trial-lapse-notice (${deps ? "éles" : "száraz"}) @ ${now.toISOString()}:`, JSON.stringify(x));
} catch (e) {
  console.error("trial-lapse-notice HIBA:", e);
  process.exitCode = 1;
}
try {
  const n = await runTrialNotices(now, trialNoticeDeps(now));
  console.log(`trial-notices (e-mail + SMS éles) @ ${now.toISOString()}:`, JSON.stringify(n));
} catch (e) {
  console.error("trial-notices HIBA:", e);
  process.exitCode = 1;
}
try {
  // ADR-0417: a trialist who has not set a password yet — e-mail + SMS on trial day 2/4/6/8.
  const l = await runLoginReminders(now, loginReminderDeps());
  console.log(`trial-login-reminders (e-mail + SMS éles) @ ${now.toISOString()}:`, JSON.stringify(l));
} catch (e) {
  console.error("trial-login-reminders HIBA:", e);
  process.exitCode = 1;
}
try {
  // ADR-0425: still no login — day 4 red flag, day 5 live-site MMS, day 7 helper letter, day 10 stalled.
  const x = await runTrialEscalation(now, escalationDeps());
  console.log(`trial-escalation (MMS + e-mail éles) @ ${now.toISOString()}:`, JSON.stringify(x));
} catch (e) {
  console.error("trial-escalation HIBA:", e);
  process.exitCode = 1;
}
try {
  const w = await runPurgeWarnings(now, purgeWarningDeps(now));
  console.log(`trial-purge-warnings (éles) @ ${now.toISOString()}:`, JSON.stringify(w));
} catch (e) {
  console.error("trial-purge-warnings HIBA:", e);
  process.exitCode = 1;
}
try {
  // ADR-0374: stuck external processes (payment, domain, SMS queue, iCal, API key) → house alert.
  const st = await runStallWatch(now);
  console.log(`stall-watch @ ${now.toISOString()}:`, JSON.stringify(st));
  if (st.failedKinds.length > 0) process.exitCode = 1;
} catch (e) {
  console.error("stall-watch HIBA:", e);
  process.exitCode = 1;
}
try {
  // ADR-0386: a new trial the instant notice missed + a booking request silent for 24 h → house.
  const cn = await runClientNotices(now);
  console.log(`client-notices @ ${now.toISOString()}:`, JSON.stringify(cn));
  if (cn.failed > 0) process.exitCode = 1;
} catch (e) {
  console.error("client-notices HIBA:", e);
  process.exitCode = 1;
}
try {
  // ADR-0376: the alert SMS the 22–07 quiet hours held back → ONE morning digest SMS.
  const nd = await flushNightSmsDigest(now);
  console.log(`night-sms-digest @ ${now.toISOString()}:`, JSON.stringify(nd));
} catch (e) {
  console.error("night-sms-digest HIBA:", e);
  process.exitCode = 1;
}
try {
  // ADR-0414: the day's paid renewals → ONE mail + ONE SMS to the owner (after 18:00 Budapest).
  const rd = await flushRenewalPaymentDigest(now);
  console.log(`renewal-payment-digest @ ${now.toISOString()}:`, JSON.stringify(rd));
} catch (e) {
  console.error("renewal-payment-digest HIBA:", e);
  process.exitCode = 1;
}
try {
  const w = await runTrialWatch(now);
  console.log(`trial-watch @ ${now.toISOString()}:`, JSON.stringify(w));
  // An alert that could not go out is a failure of this tick too (OnFailure= mails the house).
  if (w.failedKinds.length > 0) process.exitCode = 1;
} catch (e) {
  console.error("trial-watch HIBA:", e);
  process.exitCode = 1;
}
// ADR-0442: the non-opener follow-up letter (one per lead, image first, from a person). LAST and on its own time
// budget (NONOPENER_TICK_BUDGET_MS, the walk stops and the rest waits for the next tick): production 2026-12-29/30 its
// unbounded walk over ~3000 candidates ran the tick into its 600 s limit every working hour, and every step after it
// (stall-watch, client-notices, trial-watch) never ran.
try {
  const no = await runNonOpenerFollowups(now);
  console.log(`nonopener-followup (e-mail éles) @ ${now.toISOString()}:`, JSON.stringify(no));
} catch (e) {
  console.error("nonopener-followup HIBA:", e);
  process.exitCode = 1;
} finally {
  await db.destroy();
}
