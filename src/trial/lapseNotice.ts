// The free-trial LAPSE notice (owner request 2026-11-30: „Ha egy próba lejár, a gép magától zárja
// le, és értesítse a próbázót”). lapseExpiredTrials (expiry.ts) pauses the site; this tells the
// trialist, once, in the next weekday 9–16 window (ADR-0334), with the ledger row (free_trial_notice
// step 'x0', migration 0170) claimed BEFORE the send — two runs can never send it twice.
//
// ⛔ Until the owner approves the wording the letter does NOT go out: config.trialLapseNoticeLive
// is off by default, and then the hourly tick calls this with deps = null — it only LOGS who is
// due. A dry run writes no ledger row (a dry claim would burn the step for good).
//
// Who gets it: a trial lapsed within the last LAPSE_NOTICE_MAX_AGE_DAYS days (switching the letter
// on must not mail every trial that ended weeks ago — those already have, or will get, the p7 purge
// warning), not a [TESZT] trial, no p7 warning yet, and not a „ne keressük” lead (ADR-0421: that one
// is recorded as skipped).
import { db } from "../db/client.js";
import { sql } from "kysely";
import { budapestIsoDay } from "../text/budapestTime.js";
import { mockOutreachWindowOpen } from "../sms/sendWindow.js";
import { isTestLeadName } from "../outreach/ownerTestPhone.js";
import { CONTACT_BLOCK_DETAIL, trialContactBlocked } from "./contactBlock.js";
import { purgeDay } from "./retention.js";

/** A weekend lapse still gets its letter on Monday; older lapses are left to the p7 warning. */
export const LAPSE_NOTICE_MAX_AGE_DAYS = 4;

export interface LapseNoticeTarget {
  readonly trialId: string;
  readonly tenantId: string;
  readonly email: string;
  readonly trialUntil: Date;
  /** ISO day (Budapest) of the scheduled purge — the letter promises the data stays until then. */
  readonly purgeDay: string;
}

export interface LapseNoticeDeps {
  /** Sends the letter; throws on failure. The WORDING is the owner's (§2b gate). */
  readonly sendEmail: (t: LapseNoticeTarget) => Promise<void>;
}

export async function runLapseNotices(
  now: Date,
  deps: LapseNoticeDeps | null,
  opts: { readonly onlyTrialIds?: readonly string[]; readonly dryRun?: boolean } = {},
): Promise<{ sent: number; skipped: number; failed: number; due: number; windowClosed: boolean }> {
  const out = { sent: 0, skipped: 0, failed: 0, due: 0, windowClosed: false };
  const dry = opts.dryRun === true || deps === null;
  if (!mockOutreachWindowOpen(now)) return { ...out, windowClosed: true };
  if (opts.onlyTrialIds && opts.onlyTrialIds.length === 0) return out;
  const since = new Date(now.getTime() - LAPSE_NOTICE_MAX_AGE_DAYS * 86_400_000);
  let q = db
    .selectFrom("free_trial")
    .leftJoin("lead", "lead.id", "free_trial.lead_id")
    .select([
      "free_trial.id as id",
      "free_trial.tenant_id as tenant_id",
      "free_trial.contact_email as contact_email",
      "free_trial.trial_until as trial_until",
      "lead.name as lead_name",
    ])
    .where("free_trial.status", "=", "lapsed")
    .where("free_trial.tenant_id", "is not", null)
    .where(sql<boolean>`free_trial.lapsed_at >= ${since}`)
    .where(({ not, exists, selectFrom }) =>
      not(
        exists(
          selectFrom("free_trial_notice")
            .select("free_trial_notice.id")
            .whereRef("free_trial_notice.free_trial_id", "=", "free_trial.id")
            .where("free_trial_notice.step", "in", ["x0", "p7"]),
        ),
      ),
    );
  if (opts.onlyTrialIds) q = q.where("free_trial.id", "in", [...opts.onlyTrialIds]);

  for (const t of await q.execute()) {
    // Owner, 2026-10-26: our own [TESZT] trials do not message the owner from the hourly tick.
    if (!opts.onlyTrialIds && isTestLeadName(t.lead_name)) continue;
    const until = new Date(t.trial_until as unknown as string);
    if (!dry && (await trialContactBlocked(t.id))) {
      if (await claim(t.id, "skipped", CONTACT_BLOCK_DETAIL)) out.skipped++;
      continue;
    }
    out.due++;
    const target: LapseNoticeTarget = {
      trialId: t.id,
      tenantId: t.tenant_id!,
      email: t.contact_email,
      trialUntil: until,
      purgeDay: purgeDay(until),
    };
    if (dry) {
      console.log(`[trial] LEJÁRATI ÉRTESÍTŐ ESEDÉKES (száraz, nem küld, nem foglal) · próba ${t.id} · lejárt ${budapestIsoDay(until)}`); // i18n-exempt: operátori napló
      continue;
    }
    if (!(await claim(t.id, "claimed", null))) continue;
    try {
      await deps!.sendEmail(target);
      await mark(t.id, "sent", null);
      out.sent++;
    } catch (e) {
      await mark(t.id, "failed", (e as Error).message.slice(0, 500));
      out.failed++;
      console.error(`[trial] lejárati értesítő SIKERTELEN · próba ${t.id}: ${(e as Error).message}`); // i18n-exempt: operátori napló
    }
  }
  return out;
}

async function claim(trialId: string, status: "claimed" | "skipped", detail: string | null): Promise<boolean> {
  const r = await db
    .insertInto("free_trial_notice")
    .values({ free_trial_id: trialId, step: "x0", channel: "email", status, detail })
    .onConflict((oc) => oc.columns(["free_trial_id", "step", "channel"]).doNothing())
    .returning("id")
    .executeTakeFirst();
  return Boolean(r);
}

async function mark(trialId: string, status: "sent" | "failed", detail: string | null): Promise<void> {
  await db
    .updateTable("free_trial_notice")
    .set({ status, detail })
    .where("free_trial_id", "=", trialId)
    .where("step", "=", "x0")
    .where("channel", "=", "email")
    .execute();
}
