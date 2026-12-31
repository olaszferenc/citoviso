// ADR-0405 — AUTOMATIC OUTREACH DISPATCH (owner, 2026-10-26: "SOS … hogy mielőbb elindulhasson
// az automata kiküldés … ezerszer kértem … ez a cél").
//
// The go list (MEHET) used to be text files on the dev machine and a Claude session clicked
// send-all lead by lead; when no session sat there, nothing went out (10-08 → 10-26). Now the
// go list is the `outreach_dispatch` table and a prod timer drains it.
//
// ⛔ EQUIVALENCE, NOT A SHORTCUT. One tick does what the console's send-all does, in the same
// order, with the same functions: photo gate → createProspect → guard/Vera confirm check →
// sendOutreachMail → activity log (no mobile pair since 2026-11-20). Every send gate (unsubscribe, one-shot,
// address lock, §C, language pack, photo health, verdicts, weekday 9–16 window) re-runs inside
// those functions. What the console solves with a human click (a confirmable guard finding, a
// photo-gate acknowledgement, a pending Vera review) the timer NEVER acknowledges: the row
// goes to `held` with the reason, and a person decides.
//
// Pacing: ONE lead per tick (the timer fires every few minutes), a daily cap from the
// `outreach_auto` setting, and the master switch in the same setting (off by default).

import { DISPATCH_DAY_FREE_SQL, leadResendUsed } from "./coldMailLog.js";
import { dispatchDeliveredSql, dispatchUndeliveredSql } from "./delivered.js";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql, type RawBuilder } from "kysely";
import { db } from "../db/client.js";
import { getSetting, setSetting } from "../console/appSettings.js";
import { createProspect, photoKeysOf, samePhotoPool, setProspectVariants } from "../console/data.js";
import { logLeadActivity, SYSTEM_ACTOR } from "../console/leadActivity.js";
import { assessMockPhotos, photoAcksOf, photoGateBlocks } from "./mockPhotoHealth.js";
import { ackCoversVerdicts, blockingVerdicts, hasPendingReview, verdictAckOf } from "./mockVerdictGate.js";
import { isEmailSuppressed, sendOutreachMail } from "./sendBatch.js";
import type { LetterArmChoice } from "./letterArm.js";
/** The c arm's own deliverer (sendOutreachMail's `deliver`) — derived, so this module stays off the mail adapter's import graph. */
type SplitDeliver = NonNullable<NonNullable<Parameters<typeof sendOutreachMail>[1]>["deliver"]>;
import { recipientKey } from "../email/address.js";
import { DISPATCH_PHOTOS_OK_SQL, MOCK_CURRENT_GENERATOR_SQL, OWN_SITE_PENDING_SQL } from "./mockPhotoGate.js";
import { SITE_UNCERTAIN_SQL } from "../scraper/foundSiteProof.js";
import { APPROVAL_PENDING_NOTE, GATE_HOLD_PREFIX, MOCK_OWNER_APPROVED_SQL, NO_EMAIL_HOLD_NOTE, OWNER_ADDRESS_CHANGED_NOTE, OWNER_ADDRESS_CHANGED_SQL, QA_WAIT_NOTE, ownerApprovalBlock, qaBlockReason, qaReviewState } from "./mockQaReview.js";
import { dailyCapFor, outreachHoursOf, outreachWindowBlocksIn } from "./countryOutreach.js";
import { minutesIn } from "../text/zoneTime.js";
import { planChainPassed, secondPlanBlock, secondPlanOf } from "./secondPlan.js";
import { emailLabelSuspect, leadEmails, outreachPrefill } from "../email/leadEmails.js";
import { ownSiteSightingIsForeign } from "../scraper/qualify.js";
import { ownCopySuspect } from "./ownCopyViews.js";
import { typoVerdict } from "../email/typoDomain.js";
import { contactedLeads, emailHoldsFor, OWNER_APPROVED_NOTE, phoneHoldsFor, sharedContactBlocks, twinAlreadyContacted } from "./sharedContactGate.js";
import { cleanEmailAddress, contradictionHold, hasContactEvidence, staleEvidenceWhy, validEmailSyntax } from "../scraper/contactEvidence.js";
import { contactMailtoWhy, preCacheFail } from "./mockRenderGate.js";
import { contactHoldNote, contactSendHold, type ContactHoldRow } from "./contactHold.js";
import { isReservedTestMailbox } from "../scraper/foreignMailbox.js";
import { lodgingMatchHold } from "../scraper/lodgingMatch.js";
import { isAllowlistedTestNumber } from "./sendOutreachSms.js";
import { isTestLeadName, ownerTestPhoneExempt } from "./ownerTestPhone.js";
import { normalizePhoneIn } from "../text/phoneCountry.js";
import { allCountriesSync, countryConfigSync, countryOf, countryOfLeads, planLeadOk, type CountryConfig } from "../country.js";
import { LEAD_COUNTRY_SQL } from "../db/leadCountrySql.js";
import { listMarkets } from "../markets.js";
import type { QualifiedLead } from "../scraper/types.js";
import { applyColdBrake, countryQuotaSum, cutQuota, openCutOf, parseColdRamp, rampCapOn, type ColdRamp } from "./coldRamp.js";
import { budapestIsoDay } from "../text/budapestTime.js";
import { ensureDailyPlan } from "./experiment.js";
import { resendFillTick, resendsToday, resendsTodayIn } from "./resendFill.js";
import { byExpectedOpen, estimateOpen, openTable } from "./openEstimate.js";
import { warmBoxFor, warmCapOn, warmPlan, warmSentToday, warmSentTodayIn, type WarmPlan } from "./warmSender.js";
import { retiredTemplateReason } from "./templateGate.js";

/** The site class of a lead (alias `l`): no_site · outdated · modern · unclassified (ADR-0409). */
export const LEAD_SITE_CLASS_SQL = sql<string>`(case
    when ${SITE_UNCERTAIN_SQL} then 'modern'
    when l.qualification = 'no_site' or l.raw->>'websiteStatus' in ('none', 'portal_only') then 'no_site'
    when l.qualification = 'outdated' then 'outdated'
    when l.qualification = 'modern' then 'modern'
    else 'unclassified'
  end)`;

/** The site class's place in the lead's country row's dispatch_sites (0-based), or NULL = not picked (alias `l`). */
const SITE_RANK_SQL = sql<number | null>`(
  select (e.ord - 1)::int from country c, jsonb_array_elements_text(c.dispatch_sites) with ordinality e(v, ord)
   where c.iso2 = ${LEAD_COUNTRY_SQL} and e.v = ${LEAD_SITE_CLASS_SQL} limit 1)`;

/**
 * ADR-0409 — the queue's ORDER (owner, 2026-10-27: „a honlap nélküliek mennek elsőként, és ha
 * elfogytak, jöhetnek a többiek”). „Országok / Árazás” 4. fázis (0155): the order of the site classes is
 * the lead's COUNTRY ROW's dispatch_sites (backfilled no_site → outdated → modern → unclassified, the old
 * fixed ranks 0–3); a class the row does not list is not claimed at all (DISPATCH_SITE_OK).
 * owner 2026-11-17 („Haladjunk azokkal, akiknek van e-mail-címük, de nincs honlapjuk. Aztán WhatsApp,
 * ahol nincs e-mail nincs honlap”): within a site rank a lead WITH an e-mail address (raw.email or
 * raw.otherEmails) goes before one without; within that the oldest queued row. A subquery, not a
 * join: the FOR UPDATE SKIP LOCKED claim keeps locking the dispatch row alone.
 */
export const DISPATCH_PRIORITY = sql<number>`(
  -- a homepage request's lead first, whatever its site class (owner 2026-12-07 — mockRefresh.REQUESTED_FIRST_SQL)
  select (case when coalesce(l.raw->'contactEvidence'->>'kind', '') = 'requested' then -1000 else 0 end)
    + coalesce(${SITE_RANK_SQL}, 99) * 2 + (case
    when btrim(coalesce(l.raw->>'email', '')) <> '' then 0
    when jsonb_typeof(l.raw->'otherEmails') = 'array' and exists (
      select 1 from jsonb_array_elements_text(l.raw->'otherEmails') e where btrim(e) <> ''
    ) then 0
    else 1
  end)
  from lead l where l.id = outreach_dispatch.lead_id
)`;

/** 0155: the lead's site class is one its country row picks (dispatch_sites) — else the row stays queued. */
/**
 * THE ADDRESS SOURCE ORDER (Ferenc 2026-12-15, Production: „a legjobb címforrás menjen elöl: saját honlap és névegyezéses
 * gmail, a portálos cím a végén”). Measured live the same day (first Gmail letters, 150-minute opens, 12-01..06): the
 * lead's own site 31%, a name-matched mailbox 33%, a portal 26% — and since 12-07 the portal address fell furthest (3%).
 * 0 = the lead's own site / own domain / the name-matched mailbox / the name on its site; 1 = the rest (web, maps, none
 * recorded); 2 = a portal's address. Ahead of DISPATCH_PRIORITY in the claim (the homepage request stays first in it).
 */
export function sourceRankSql(leadId: RawBuilder<unknown>): RawBuilder<number> {
  return sql<number>`(
  select case
    when coalesce(l.raw->'contactEvidence'->>'kind', '') = 'requested' then -1
    when coalesce(l.raw->'contactEvidence'->>'kind', '') in ('own_site', 'own_domain', 'named_mailbox', 'named_site') then 0
    when coalesce(l.raw->'contactEvidence'->>'kind', '') = 'portal' then 2
    else 1 end
  from lead l where l.id = ${leadId}
)`;
}
/** The rank of a dispatch row's lead (claim order); the owner's approval page orders by the same rank (sourceRankSql). */
export const DISPATCH_SOURCE_RANK = sourceRankSql(sql.ref("outreach_dispatch.lead_id"));

/**
 * THE DAY'S HOUSE LIMIT AND THE SOURCE FLOOR AS SETTINGS (Ferenc 2026-12-15 evening: „a getcitoviso.com-ról a hideg
 * kiküldés NAPI 10 levél összesen (HU+HR), csak a legjobb címforrásra … Portál nem megy”; Production: „ne legyen
 * beégetve … ha Ferenc 30-at mond, egy beállítás legyen”).
 *   app_setting `outreach_day_max` = a whole number → the day's total over every country is at most this (fresh +
 *     resend fill); the countries share it in proportion to their own caps (shareDayMax).
 *   app_setting `outreach_source_max_rank` = -1 | 0 | 1 | 2 → only rows whose DISPATCH_SOURCE_RANK is at most this are
 *     claimed (0 = requested + own site / own domain / name-matched mailbox / name on the site; 1 = all but the
 *     portal; 2 = every source). The others stay queued, untouched.
 * Missing / empty / malformed = no limit (the earlier behaviour).
 */
export const DAY_MAX_SETTING = "outreach_day_max";
export const SOURCE_MAX_RANK_SETTING = "outreach_source_max_rank";

/** A stored day limit → a non-negative whole number, else null (no limit). Pure. */
export function parseDayMax(v: string | null | undefined): number | null {
  const t = (v ?? "").trim();
  return /^\d{1,6}$/.test(t) ? Number(t) : null;
}

/** A stored source floor → -1..2, else null (every source). Pure. */
export function parseSourceMaxRank(v: string | null | undefined): number | null {
  const t = (v ?? "").trim();
  if (!/^-?\d$/.test(t)) return null;
  const n = Number(t);
  return n >= -1 && n <= 2 ? n : null;
}

/**
 * The house limit shared among the countries in proportion to their own caps (largest remainder: the shares sum to
 * exactly min(limit, Σ caps)); a country never gets more than its own cap. Pure. Keyed by iso2.
 */
export function shareDayMax(caps: ReadonlyMap<string, number>, limit: number): Map<string, number> {
  const out = new Map<string, number>();
  const total = [...caps.values()].reduce((a, b) => a + Math.max(0, b), 0);
  if (total <= limit) {
    for (const [k, v] of caps) out.set(k, Math.max(0, v));
    return out;
  }
  const parts = [...caps.entries()].map(([k, v]) => {
    const exact = (Math.max(0, v) * limit) / total;
    return { k, base: Math.floor(exact), rest: exact - Math.floor(exact) };
  });
  let left = limit - parts.reduce((a, q) => a + q.base, 0);
  for (const q of [...parts].sort((a, b) => b.rest - a.rest || a.k.localeCompare(b.k))) {
    if (left <= 0) break;
    q.base++;
    left--;
  }
  for (const q of parts) out.set(q.k, q.base);
  return out;
}

/**
 * EVEN PACE THROUGH THE WORKING WINDOW (Ferenc 2026-12-15: „egyenletes ütemben, munkaidőben”; measured the same day:
 * the 75 letters left between 08:00 and 11:00). How many of the country's day may have left by `now`: the cap spread
 * over the row's send window, the first letter at the window's start. Pure.
 */
export function pacedAllowance(cap: number, minuteOfDay: number, fromHour: number, toHour: number): number {
  const span = (toHour - fromHour) * 60;
  if (cap <= 0 || span <= 0) return 0;
  const elapsed = Math.min(span, Math.max(0, minuteOfDay - fromHour * 60 + 1));
  return Math.min(cap, Math.ceil((cap * elapsed) / span));
}

export const DISPATCH_SITE_OK = sql<boolean>`exists (
  select 1 from lead l where l.id = outreach_dispatch.lead_id and ${SITE_RANK_SQL} is not null)`;

export const AUTO_SETTING_KEY = "outreach_auto";
/**
 * ORSZÁG-RÉTEG 3/5: the home market — while the cold ramp runs, its cap is lifted to the ramp's day
 * ceiling (dailyCapFor). „Országok / Árazás” 4. fázis (0155): every country's cap is its row's
 * daily_quota — the old outreach_auto.dailyCap / .countryCaps were written into the rows and are not read.
 */
/** 0194: the owner's OWN „Mehet” on his page — not the site auto-approval, which writes the same prefix with its
 *  „automata jóváhagyás” signature (autoApprove.SITE_AUTO_NOTE as decideApproval's `by`). */
export const ownerOwnYes = (note: string | null | undefined): boolean =>
  String(note ?? "").startsWith(OWNER_APPROVED_NOTE) && !String(note ?? "").includes("automata jóváhagyás"); // i18n-exempt: operátori jegyzet-minta

export const DISPATCH_HOME_COUNTRY = "HU";

export interface AutoDispatchSettings {
  /** Master switch — false = the timer sends nothing (the queue keeps filling). */
  readonly enabled: boolean;
  /**
   * 0155: the dispatch tick's automatic approval (autoApprove.ts) — off by default. On, it decides the
   * countries whose dispatch_approval is 'auto' (by their rules) before each send; 'owner' countries wait
   * for the owner's „Mehet”. ⛔ Never on together with the old Debian-cron auto-approve.mts (double approval).
   */
  readonly autoApprove?: boolean;
  /**
   * Owner 2026-12-12 („kétszázat átnézni úgy, hogy van honlapjuk, és jó is, teljesen felesleges”): a lead
   * that HAS a website (qualification outdated | modern) is approved automatically once it is on the owner's
   * page — i.e. after every machine gate; the owner reviews only the leads without a website. Any country.
   */
  readonly siteAuto?: boolean;
  /**
   * The cold lane's ramp (coldRamp.ts, owner 2026-11-18): while set, the day's TOTAL (all countries)
   * is bounded by the ramp's cap, the home country's cap is lifted to it, each timer firing sends
   * only its even share of the remainder, and the brake judges yesterday before the first send.
   */
  readonly ramp?: ColdRamp | null;
  /**
   * Who switched the sender off. "brake" = the midnight cold brake (coldRamp.ts) — it judges the getcitoviso.com LANE,
   * so it stops only the lane: the warm-up boxes (outreach_warm) keep sending (owner via Production 2026-12-16: „a fék a
   * getcitoviso-sáv mérése, a bemelegítő fiókokat nem állíthatja le”). Any other off (by hand, the spam / listing guard)
   * stops everything. A write of `enabled` without it clears it.
   */
  readonly stoppedBy?: "brake";
}

export async function getAutoDispatchSettings(): Promise<AutoDispatchSettings> {
  const raw = await getSetting(AUTO_SETTING_KEY);
  let parsed: Partial<AutoDispatchSettings> = {};
  try {
    parsed = raw ? (JSON.parse(raw) as Partial<AutoDispatchSettings>) : {};
  } catch {
    // A broken value must not send: treat it as "off".
    return { enabled: false };
  }
  const ramp = parseColdRamp(parsed.ramp);
  return {
    enabled: parsed.enabled === true,
    ...(parsed.autoApprove === true ? { autoApprove: true } : {}),
    ...(parsed.siteAuto === true ? { siteAuto: true } : {}),
    ...(ramp ? { ramp } : {}),
    ...(parsed.stoppedBy === "brake" ? { stoppedBy: "brake" as const } : {}),
  };
}

/** The settings after a write: setting `enabled` without naming `stoppedBy` clears it (an off by hand stops everything). Pure. */
export function mergeDispatchSettings(cur: AutoDispatchSettings, next: Partial<AutoDispatchSettings>): AutoDispatchSettings {
  const merged: AutoDispatchSettings = { ...cur, ...next };
  if ("enabled" in next && !("stoppedBy" in next)) {
    const { stoppedBy: _drop, ...rest } = merged;
    return rest;
  }
  return merged;
}

/** Only the lane is off: the brake switched it off and a warm-up plan is on — the warm-up boxes still send. Pure. */
export function brakeStopsLaneOnly(settings: AutoDispatchSettings, warmOn: boolean): boolean {
  return !settings.enabled && settings.stoppedBy === "brake" && warmOn;
}

export async function setAutoDispatchSettings(next: Partial<AutoDispatchSettings>): Promise<AutoDispatchSettings> {
  // The stored object keeps the keys this code no longer reads (the old dailyCap / countryCaps — a
  // rollback before 0155 finds them where they were).
  let stored: Record<string, unknown> = {};
  try {
    stored = JSON.parse((await getSetting(AUTO_SETTING_KEY)) ?? "{}") as Record<string, unknown>;
  } catch {
    stored = {};
  }
  const cur = await getAutoDispatchSettings();
  const merged = mergeDispatchSettings(cur, next);
  const { stoppedBy: _old, ...storedRest } = stored;
  await setSetting(AUTO_SETTING_KEY, JSON.stringify({ ...storedRest, ...merged }));
  return merged;
}

export type EnqueueResult =
  | { readonly ok: true; readonly id: string }
  | { readonly ok: false; readonly reason: string };

/**
 * Put one lead on the go list. Refuses a lead already on it (any status — a held or cancelled
 * row is put back with `requeue`, deliberately), a lead already contacted, and an artifact
 * that is not this lead's or not approved by the curator.
 */
export async function enqueueDispatch(input: {
  leadId: string;
  artifactId: string;
  by: string;
}): Promise<EnqueueResult> {
  const art = await db
    .selectFrom("mock_artifact")
    .select(["lead_id", "status", "inputs"])
    .where("id", "=", input.artifactId)
    .executeTakeFirst();
  if (!art) return { ok: false, reason: "nincs ilyen mock" };
  if (art.lead_id !== input.leadId) return { ok: false, reason: "a mock nem ehhez a leadhez tartozik" };
  if (art.status !== "approved") return { ok: false, reason: `a mock nincs jóváhagyva (állapot: ${art.status})` };
  // A ruled-out lead (a closed lodging, zart-check 2026-12-08, or the operator's ruling) never enters the queue again.
  const life = await db.selectFrom("lead").select("lifecycle_status").where("id", "=", input.leadId).executeTakeFirst();
  if (life?.lifecycle_status === "disqualified") return { ok: false, reason: "kizárt lead" };
  // ADR-0423: only the owner's three templates go out (templateGate.ts) — also via the queue.
  const retiredQ = retiredTemplateReason(art.inputs);
  if (retiredQ) return { ok: false, reason: retiredQ };
  // Vera's PASS on the CURRENT text is a precondition of the go decision (ADR-0329); the tick
  // re-checks it (a later text change makes it stale → held).
  if ((art.inputs as { reviewVerdict?: unknown } | null)?.reviewVerdict !== "pass") {
    return { ok: false, reason: "nincs rögzített Vera-PASS ezen a mockon" };
  }
  const contacted = await alreadyContacted(input.leadId);
  if (contacted) return { ok: false, reason: contacted.reason };
  // A homepage request is one more lead input (owner 2026-12-07): its lead gets the ordinary outreach like any other.
  const row = await db
    .insertInto("outreach_dispatch")
    .values({ lead_id: input.leadId, artifact_id: input.artifactId, queued_by: input.by })
    .onConflict((oc) => oc.column("lead_id").doNothing())
    .returning("id")
    .executeTakeFirst();
  if (!row) return { ok: false, reason: "már a kiküldési sorban van (ha tartva/visszavonva: requeue)" };
  return { ok: true, id: row.id };
}

/** Put a held / cancelled / skipped row back to the queue (a human decided). */
export async function requeueDispatch(leadId: string, by: string): Promise<boolean> {
  const set = await gatedQueueSet(leadId, `újra sorba: ${by}`);
  const r = await db
    .updateTable("outreach_dispatch")
    .set({ status: set.status, note: set.note })
    .where("lead_id", "=", leadId)
    .where("status", "in", ["held", "cancelled", "skipped"])
    .executeTakeFirst();
  return Number(r.numUpdatedRows) > 0;
}

/**
 * A WINDOW HOLD IS NEVER FINAL (Production 2026-12-15: „az ablakon kívül tartott sor magától menjen vissza a sorba a
 * következő küldési ablakban (eredeti hely, címforrás-rang szerint) … az ablak-tartás sosem végleges”). Measured the same
 * evening: the A/D split ran past 17:00 and set 33 fresh, owner-approved rows to `held` with the send-time window reason
 * (countryOutreach.outreachWindowBlocksIn / sendWindow.mockOutreachWindowBlocks) — they fell out of the next day's queue.
 * Such a result now leaves the row QUEUED (its queued_at untouched, so its place and rank stay), and every tick puts an
 * older window-held row back first.
 */
export function isWindowHoldNote(note: string | null | undefined): boolean {
  return /mock-megkeresés csak .+ között megy ki/.test(note ?? "");
}
const WINDOW_HOLD_LIKE = "%mock-megkeresés csak % között megy ki%";
export const WINDOW_REQUEUE_PREFIX = "ABLAKON KÍVÜL, visszatéve a sorba";

/** The row status a dispatch result writes: a window hold goes back to the queue (never final). Pure. */
export function dispatchRowStatus(status: "sent" | "held" | "skipped", note: string): "sent" | "held" | "skipped" | "queued" {
  return status !== "sent" && isWindowHoldNote(note) ? "queued" : status;
}

/** Every window-held row back to the queue (its original place). Returns how many. */
export async function requeueWindowHeld(): Promise<number> {
  const r = await db
    .updateTable("outreach_dispatch")
    .set({ status: "queued", note: sql<string>`left(${WINDOW_REQUEUE_PREFIX} || ' · ' || coalesce(note, ''), 1000)` })
    .where("status", "in", ["held", "skipped"])
    .where("note", "like", WINDOW_HOLD_LIKE)
    .where("sent_at", "is", null)
    .executeTakeFirst();
  return Number(r.numUpdatedRows);
}

/** The note prefix that marks a RESEND row (requeueResend); the tick reads it to lift the contacted gate. */
export const RESEND_NOTE_PREFIX = "ÚJRAKÜLDÉS";
/** Claim order key: a re-queued resend row (note ÚJRAKÜLDÉS…) sorts before every other row (false < true). */
export const RESEND_FIRST = sql<boolean>`(coalesce(outreach_dispatch.note, '') not like ${`${RESEND_NOTE_PREFIX}%`})`;

/**
 * ADR-0459 follow-up (owner 2026-11-18, „küldjük az elbukott gmaileseknek”): put an already-SENT
 * lead back on the go list because its letter is known to have been lost (the main domain's
 * Gmail spam window, 2026-11-16 11:05 → 11-18 12:30). The prospect's e-mail stamp is lifted so
 * sendOutreachMail's per-row one-shot opens, the dispatch row goes back to `queued` with its
 * ORIGINAL queued_at (it sorts before newer leads of the same rank) and a note the tick reads
 * (RESEND_NOTE_PREFIX → the contacted gate is skipped for this one row). Every other gate — §C,
 * window, cap, unsubscribe, reply, customer, address one-shot, photo, verdicts — runs again.
 * Refused when the lead answered, unsubscribed, viewed the plan (a human, not a bot), or is a
 * customer: those are not "lost" letters.
 */
export async function requeueResend(
  leadId: string,
  by: string,
  reason: string,
  opts: {
    /**
     * Owner 2026-11-30 („ami nem kézbesült, az soha nem számít kiküldöttnek”): a letter that bounced with
     * no other address to try is taken back the same way — e-mail stamp lifted, out of the day's count,
     * the report and the brake — but the row goes to `held` with THIS note instead of the queue.
     */
    readonly holdNote?: string;
  } = {},
): Promise<{ ok: true; prospectId: string; originalSentAt: Date } | { ok: false; reason: string }> {
  const row = await db
    .selectFrom("outreach_dispatch")
    .select(["id", "status", "prospect_id", "note"])
    .where("lead_id", "=", leadId)
    .executeTakeFirst();
  if (!row) return { ok: false, reason: "nincs a kiküldési sorban" };
  if (row.status !== "sent") return { ok: false, reason: `a sor állapota ${row.status}, nem 'sent'` };
  if (row.note?.startsWith(RESEND_NOTE_PREFIX)) return { ok: false, reason: "már újraküldésre jelölve" };
  // ONE resend per lead (coordinator 2026-12-01): the dispatch note is overwritten by the send, so the log
  // (coldMailLog.ts, never lifted) says whether the lead already had it. Taking the letter back (holdNote) stays
  // allowed — a failed resend is final „not delivered”, held.
  if (!opts.holdNote && (await leadResendUsed(leadId))) return { ok: false, reason: "a lead egyszeri újraküldése már elment" };
  const p = await db
    .selectFrom("prospect")
    .select(["id", "email_sent_at", "sms_sent_at", "mms_sent_at", "sent_at", "unsubscribed_at", "status"])
    .where("lead_id", "=", leadId)
    .where("email_sent_at", "is not", null)
    .where("archived_at", "is", null)
    .orderBy("email_sent_at", "desc")
    .executeTakeFirst();
  if (!p?.email_sent_at) return { ok: false, reason: "nincs kiküldött e-mailje" };
  if (p.unsubscribed_at) return { ok: false, reason: "leiratkozott" };
  if (p.status === "order_intent" || p.status === "converted") return { ok: false, reason: `a prospect állapota ${p.status}` };
  const replied = await db.selectFrom("outreach_reply").select("id").where("lead_id", "=", leadId).executeTakeFirst();
  if (replied) return { ok: false, reason: "válaszolt" };
  const original = new Date(p.email_sent_at as Date | string);
  // The owner opening his unmarked copy (ownCopyViews.ts, 11-09..11-30) is no proof the letter arrived.
  const views = await db
    .selectFrom("mock_view")
    .select(["id", "os", "browser", "referrer_host", "open_via", "started_at"])
    .where("prospect_id", "=", p.id)
    .where((eb) => eb.or([eb("device", "is", null), eb("device", "<>", "bot")]))
    .execute();
  const viewed = views.some((v) => !ownCopySuspect({ ...v, started_at: new Date(v.started_at as unknown as Date | string) }, original));
  if (viewed) return { ok: false, reason: "megnézte a tervet — a levél célba ért" };
  // The lost letter was no touch: when it was the prospect's ONLY channel (no SMS/MMS stamp, no
  // messenger send), the shared first-touch stamp (`sent_at`, H1 funnel base, ADR-0082) is lifted
  // too, so the resend becomes the first touch — otherwise the funnel report dates the lead by a
  // letter nobody saw and never shows the resend (owner 2026-11-19: „nem mutat a report ma
  // kiküldött linket”).
  const messengerSent = await db
    .selectFrom("mms_outbox")
    .select("id")
    .where("prospect_id", "=", p.id)
    .where("status", "=", "sent")
    .executeTakeFirst();
  const onlyTouch = p.sms_sent_at == null && p.mms_sent_at == null && !messengerSent;
  await db.transaction().execute(async (trx) => {
    await trx
      .updateTable("prospect")
      .set({ email_sent_at: null, ...(onlyTouch ? { sent_at: null } : {}) })
      .where("id", "=", p.id)
      .execute();
    await trx
      .updateTable("outreach_dispatch")
      .set(
        opts.holdNote
          ? { status: "held", note: opts.holdNote.slice(0, 1000) }
          : {
              status: "queued",
              attempts: 0,
              note: `${RESEND_NOTE_PREFIX} (${reason}; eredeti e-mail ${original.toISOString().slice(0, 16)}; ${by})`.slice(0, 1000),
            },
      )
      .where("id", "=", row.id)
      .execute();
  });
  return { ok: true, prospectId: p.id, originalSentAt: original };
}

export async function cancelDispatch(leadId: string, by: string, reason: string): Promise<boolean> {
  const r = await db
    .updateTable("outreach_dispatch")
    .set({ status: "cancelled", note: `visszavonta ${by}: ${reason}` })
    .where("lead_id", "=", leadId)
    .where("status", "in", ["queued", "held"])
    .executeTakeFirst();
  return Number(r.numUpdatedRows) > 0;
}

/**
 * Owner 2026-12-02 („a kiküldési sorban is, ami még nem kiküldött, azt lehessen visszavonni”): take an
 * approved row off the queue before the dispatcher claims it. Only `queued` is touched — a claimed row is
 * `sending`, so the withdrawal and the send can never both happen.
 */
export async function withdrawQueued(leadId: string, by: string): Promise<boolean> {
  const r = await db
    .updateTable("outreach_dispatch")
    .set({ status: "cancelled", note: `visszavonta ${by}: kiküldési sor (jóváhagyó lap)` })
    .where("lead_id", "=", leadId)
    .where("status", "=", "queued")
    .executeTakeFirst();
  return Number(r.numUpdatedRows) > 0;
}

/**
 * Why this lead must not get a FIRST contact anymore, or null. `twin`: the lead itself was not
 * contacted, but a lead sharing its e-mail or phone was (one owner, one outreach) → held.
 */
async function alreadyContacted(leadId: string, opts: { ignoreOwnStamps?: boolean } = {}): Promise<{ reason: string; twin: boolean } | null> {
  const p = opts.ignoreOwnStamps ? undefined : await db
    .selectFrom("prospect")
    .select(["id"])
    .where("lead_id", "=", leadId)
    .where((eb) =>
      eb.or([
        eb("sent_at", "is not", null),
        eb("email_sent_at", "is not", null),
        eb("mms_sent_at", "is not", null),
        eb("sms_sent_at", "is not", null),
      ]),
    )
    .executeTakeFirst();
  if (p) return { reason: "ez a lead már kapott megkeresést", twin: false };
  const lead = await db.selectFrom("lead").select(["raw"]).where("id", "=", leadId).executeTakeFirst();
  const raw = (typeof lead?.raw === "string" ? JSON.parse(lead.raw) : lead?.raw) as QualifiedLead | undefined;
  const twin = raw ? await twinAlreadyContacted(leadId, raw) : null;
  return twin ? { reason: twin, twin: true } : null;
}

/** The shared-contact reason for the lead's own phone, or null (no phone / the number is its alone). */
async function sharedPhoneHold(leadId: string): Promise<string | null> {
  const lead = await db.selectFrom("lead").select(["name", "raw"]).where("id", "=", leadId).executeTakeFirst();
  const raw = (typeof lead?.raw === "string" ? JSON.parse(lead.raw) : lead?.raw) as QualifiedLead | undefined;
  const phone = typeof raw?.phone === "string" ? raw.phone.trim() : "";
  if (!lead || !phone) return null;
  // ADR-0455: the number in the lead's own country (a Czech "777 123 456" is +420…); the HU
  // row keeps the Hungarian plan, so a Hungarian lead's key is what it always was.
  const e164 = normalizePhoneIn(phone, countryConfigSync(countryOf(raw))) ?? phone;
  return sharedContactBlocks(leadId, "phone", e164, isAllowlistedTestNumber(e164) || ownerTestPhoneExempt(lead.name, e164));
}

/**
 * ADR-0498 (owner 2026-11-26, „Végpróba”): a "[TESZT]" lead's letter goes to the OWNER's own address
 * (sendOutreachMail already exempts it from the window, the one-shot and the shared contact). It is
 * no market's letter, so it neither fills a country's daily cap nor the cold ramp's day total — and
 * the tick sends it outside the window and past a full cap (runDispatchTick). The real leads' window
 * and cap are untouched.
 */
const NOT_TEST_LEAD_SQL = sql<boolean>`not exists (select 1 from lead tl where tl.id = outreach_dispatch.lead_id and ltrim(tl.name) like '[TESZT]%')`; // the isTestLeadName() rule in SQL (LIKE: no escapes)

/**
 * ORSZÁG-RÉTEG 3/5: leads the timer contacted today in ONE country — that country's day, in its
 * zone. NEMZETKÖZI B: a row without a country is NOBODY's (fail closed — never counted as HU).
 * Only rows claimed before migration 0140 carry a NULL country, and those were all sent on
 * earlier days; since 0140 a row of an unknown country is held, never sent.
 */
export async function sentTodayIn(cfg: Pick<CountryConfig, "iso2" | "timeZone">): Promise<number> {
  const r = await db
    .selectFrom("outreach_dispatch")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("status", "=", "sent")
    // a letter known not to have arrived is no send (delivered.ts)
    .where(dispatchDeliveredSql("outreach_dispatch"))
    .where("country", "=", cfg.iso2)
    .where(NOT_TEST_LEAD_SQL)
    .where("sent_at", ">=", sql<Date>`(date_trunc('day', now() AT TIME ZONE ${cfg.timeZone}) AT TIME ZONE ${cfg.timeZone})`)
    .executeTakeFirstOrThrow();
  return Number(r.n);
}

/**
 * Leads the timer contacted today, every country together — the cold RAMP's day total. The ramp
 * is the sending DOMAIN's reputation, not a market's (coldRamp.ts), so it counts on the house day.
 * country-layer-check ALLOW: house (domain) day, not a lead's clock.
 */
export async function sentToday(): Promise<number> {
  const r = await db
    .selectFrom("outreach_dispatch")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("status", "=", "sent")
    // a letter known not to have arrived is no send (delivered.ts)
    .where(dispatchDeliveredSql("outreach_dispatch"))
    .where(NOT_TEST_LEAD_SQL)
    .where(
      "sent_at",
      ">=",
      sql<Date>`(date_trunc('day', now() AT TIME ZONE 'Europe/Budapest') AT TIME ZONE 'Europe/Budapest')`,
    )
    .executeTakeFirstOrThrow();
  return Number(r.n);
}

/** When the timer last contacted a lead today (house day, every country) — the cold ramp's real gap. */
export async function lastSentTodayAt(): Promise<Date | null> {
  const r = await db
    .selectFrom("outreach_dispatch")
    .select((eb) => eb.fn.max("sent_at").as("at"))
    .where("status", "=", "sent")
    .where(NOT_TEST_LEAD_SQL)
    .where(
      "sent_at",
      ">=",
      sql<Date>`(date_trunc('day', now() AT TIME ZONE 'Europe/Budapest') AT TIME ZONE 'Europe/Budapest')`,
    )
    .executeTakeFirst();
  const at = r?.at as Date | string | null | undefined;
  return at ? new Date(at) : null;
}

/**
 * The countries whose quotas set the day's floor: the OPEN ones — their market is approved
 * (listMarkets, the same gate the console calls „megy”) and the row is not paused.
 */
export async function openQuotaCountries(): Promise<readonly CountryConfig[]> {
  const approved = new Set((await listMarkets()).filter((m) => m.approved).map((m) => m.country.toUpperCase()));
  return allCountriesSync().filter((c) => approved.has(c.iso2) && !c.pausedAt);
}

/**
 * The day's shared ceiling: the sum of the OPEN countries' own quotas (owner 2026-11-30:
 * „Horvátországra 50, Magyarországra meg 100 van. Az nekem 150”) — the ramp neither lifts nor
 * narrows it (coldRamp.rampCapOn); with no open country, the ramp alone.
 */
export function dayCapOf(ramp: ColdRamp, now: Date, open: readonly CountryConfig[]): number {
  return rampCapOn(ramp, budapestIsoDay(now), countryQuotaSum(open));
}

/**
 * The home country's cap while the ramp runs: its own quota, lifted to what the ramp leaves after
 * the OTHER open countries' quotas (ramp 150, HR 50 → HU 100; ramp 1 000 → HU 950) — the floor
 * must not let the home market eat the others' share.
 */
export function homeRampCap(ramp: ColdRamp, now: Date, open: readonly CountryConfig[]): number {
  // the open brake's cut narrows the others' quotas as it narrows the day (coldRamp.openCutOf)
  const cut = openCutOf(ramp, countryQuotaSum(open));
  const others = countryQuotaSum(open.filter((c) => c.iso2 !== DISPATCH_HOME_COUNTRY).map((c) => ({ dailyQuota: cutQuota(c.dailyQuota, cut) })));
  return Math.max(0, dayCapOf(ramp, now, open) - others);
}

/** The open brake's factor on today's quotas (1 = none) — every country's own cap is narrowed by it. */
export function rampQuotaCut(ramp: ColdRamp | null | undefined, open: readonly CountryConfig[]): number {
  return ramp ? openCutOf(ramp, countryQuotaSum(open)) : 1;
}

export type TickOutcome =
  | { readonly kind: "off" }
  | { readonly kind: "window"; readonly reason: string }
  | { readonly kind: "cap"; readonly sent: number; readonly cap: number }
  | { readonly kind: "empty" }
  | { readonly kind: "done"; readonly leadId: string; readonly status: "sent" | "held" | "skipped"; readonly note: string };

/**
 * ORSZÁG-RÉTEG 3/5 — which countries may get a lead NOW: their window is open (the lead's zone,
 * working days) and their own daily cap has room. The home country's closed window / full cap
 * is what the tick reports when nothing is open — a Hungarian-only queue sees today's answers.
 */
async function openCountries(
  now: Date,
  settings: AutoDispatchSettings,
  quotaOpen: readonly CountryConfig[],
  dayMax: number | null = null,
  warm: { plan: WarmPlan; sent: ReadonlyMap<string, number> } | null = null,
): Promise<{ open: Set<string>; fill: Map<string, number>; homeWindow: string | null; homeCap: { sent: number; cap: number } | null; warmOpen: Map<string, string> }> {
  const open = new Set<string>();
  // warmSender.ts (Ferenc 2026-12-15): the countries whose warm-up box still has room now (iso2 → box)
  const warmOpen = new Map<string, string>();
  const fill = new Map<string, number>();
  let homeWindow: string | null = null;
  let homeCap: { sent: number; cap: number } | null = null;
  // The ramp governs the home market's cap (the row's static quota would stall the climb);
  // the day's total stays bounded by the ramp in runDispatchTick.
  const rampCap = settings.ramp ? homeRampCap(settings.ramp, now, quotaOpen) : null;
  const cut = rampQuotaCut(settings.ramp, quotaOpen);
  // DAY_MAX_SETTING: the house limit split over the APPROVED markets' caps (openQuotaCountries — window or not, so the
  // split does not move through the day as the windows open and close). Measured 2026-12-15 on prod: over every country
  // row the 10 went HU 3 + HR 1 + 1 each to BG / ES / PT / FR / IT (no approved market, no queue) — 4 letters a day.
  // A country outside the approved markets gets 0 while the limit is set.
  const shareBase = quotaOpen.length ? quotaOpen : allCountriesSync();
  const shares = dayMax == null ? null : shareDayMax(new Map(shareBase.map((c) => [c.iso2, dailyCapFor(c, DISPATCH_HOME_COUNTRY, rampCap, cut)])), dayMax);
  for (const cfg of allCountriesSync()) {
    const home = cfg.iso2 === DISPATCH_HOME_COUNTRY;
    const w = outreachWindowBlocksIn(now, cfg);
    if (w) {
      if (home) homeWindow = w;
      continue;
    }
    const hours = outreachHoursOf(cfg);
    // A warm-up box's own day, paced through this country's window (the .eu box serves several countries — its count is shared).
    // …only for an approved market (quotaOpen; GR and the other rows with no approval get nothing from the "*" box)
    const approved = !settings.ramp || quotaOpen.some((q) => q.iso2 === cfg.iso2);
    const box = warm && approved ? warmBoxFor(warm.plan, cfg.iso2) : null;
    if (warm && box && (warm.sent.get(box) ?? 0) < pacedAllowance(warmCapOn(warm.plan, budapestIsoDay(now)), minutesIn(now, cfg.timeZone), hours.fromHour, hours.toHour)) {
      warmOpen.set(cfg.iso2, box);
    }
    const cap = shares ? (shares.get(cfg.iso2) ?? 0) : dailyCapFor(cfg, DISPATCH_HOME_COUNTRY, rampCap, cut);
    // Ferenc 2026-12-15: the resend fill's letters (resendFill.ts) share the country's day — fresh + resend ≤ cap.
    // …and a warm-up box's letters are not the lane's: they leave from their own box, under its own day.
    const sent = (await sentTodayIn(cfg)) + (await resendsTodayIn(cfg)) - (warm ? await warmSentTodayIn(cfg) : 0);
    if (sent >= cap) {
      if (home) homeCap = { sent, cap };
      continue;
    }
    // even pace (pacedAllowance): ahead of the window's share → this country waits for a later tick
    if (sent >= pacedAllowance(cap, minutesIn(now, cfg.timeZone), hours.fromHour, hours.toHour)) continue;
    open.add(cfg.iso2);
    fill.set(cfg.iso2, sent / cap);
  }
  return { open, fill, homeWindow, homeCap, warmOpen };
}

/**
 * THE COUNTRIES TAKE TURNS (coordinator 11-30: 22 owner-approved Croatian rows waited since 11-26
 * with Croatia's window open and 0 of its 50 sent, because the claim order was rank → queued_at
 * across ALL countries and the ramp lets ~1 letter a firing — the older Hungarian rows always
 * won). The candidates are re-ordered so the open country FURTHEST behind its own day
 * (sent / cap, `fill`) goes first; within a country the given order (test lead → rank → queued_at)
 * holds — the sort is stable. A test lead stays in front; a lead of an unknown country keeps its
 * place among the furthest behind (it is claimed only to be held with the reason). The shared
 * domain ramp still bounds the day's total, so the countries share it in proportion to their caps.
 */
export function rotateByCountry<T>(
  rows: readonly T[],
  countryOf: (row: T) => string | null,
  isTest: (row: T) => boolean,
  fill: ReadonlyMap<string, number>,
): T[] {
  const key = (r: T): number => (isTest(r) ? -1 : (fill.get(countryOf(r) ?? "") ?? 0));
  return rows
    .map((r, i) => ({ r, i, k: key(r) }))
    .sort((a, b) => a.k - b.k || a.i - b.i)
    .map((x) => x.r);
}

/** How many queued rows one claim looks through for a lead of an open country. */
const CLAIM_SCAN = 500;

/** The warm-up boxes that have room in an open window but no candidate in any of their countries. Pure. */
export function starvedWarmBoxes(warmOpen: ReadonlyMap<string, string>, candIsos: ReadonlySet<string>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [iso, box] of warmOpen) out.set(box, [...(out.get(box) ?? []), iso]);
  for (const [box, isos] of [...out]) if (isos.some((i) => candIsos.has(i))) out.delete(box);
  return out;
}

export const WARM_STARVED_SETTING = "outreach_warm_starved";

/** How long a box must stay without candidates before the house hears of it (2026-12-24: at 07:00 only the GR window was
 * open, so the .eu box was "starved" for the hour until the other countries' windows opened — a false alarm). */
export const WARM_STARVED_AFTER_MS = 90 * 60_000;

/**
 * The starved-box state machine. Pure. State: `<box>` = the Budapest day it was alerted on; `<box>@since` = when its
 * current dry spell began. A box that has candidates again (or whose countries are all shut) drops its spell; one dry
 * for WARM_STARVED_AFTER_MS, not yet alerted today, is due.
 */
export function warmStarvedStep(
  state: Readonly<Record<string, string>>, starved: ReadonlySet<string>, warmOpen: ReadonlyMap<string, string>, day: string, now: Date,
): { next: Record<string, string>; due: string[] } {
  const next: Record<string, string> = { ...state };
  const due: string[] = [];
  const openBoxes = new Set(warmOpen.values());
  for (const k of Object.keys(next)) {
    if (!k.endsWith("@since")) continue;
    const box = k.slice(0, -"@since".length);
    if (!starved.has(box) || !openBoxes.has(box)) delete next[k];
  }
  for (const box of starved) {
    const since = next[`${box}@since`] ?? (next[`${box}@since`] = now.toISOString());
    if (next[box] !== day && now.getTime() - Date.parse(since) >= WARM_STARVED_AFTER_MS) {
      due.push(box);
      next[box] = day;
    }
  }
  return { next, due };
}

/**
 * A WARM-UP BOX THAT STOPS FOR WANT OF CANDIDATES SAYS SO (coordinator 2026-12-22: the .hu box sent 3 of its 10, then
 * nothing — the HU queue had no best-source fresh row left, while 1058 such rows sat held upstream; it was found by hand
 * in the evening). Once a Budapest day per box, the house gets the countries and what holds their best-source fresh rows.
 * The box itself keeps the rule (best source only, no address that had a letter) — this only makes the dry queue visible.
 */
async function warmStarvedAlert(now: Date, warmOpen: ReadonlyMap<string, string>, candIsos: ReadonlySet<string>): Promise<void> {
  const starved = starvedWarmBoxes(warmOpen, candIsos);
  const day = budapestIsoDay(now);
  let state: Record<string, string> = {};
  try {
    state = JSON.parse((await getSetting(WARM_STARVED_SETTING)) ?? "{}") as Record<string, string>;
  } catch {
    state = {};
  }
  const { next, due: dueBoxes } = warmStarvedStep(state, new Set(starved.keys()), warmOpen, day, now);
  if (JSON.stringify(next) !== JSON.stringify(state)) await setSetting(WARM_STARVED_SETTING, JSON.stringify(next));
  const due = [...starved].filter(([box]) => dueBoxes.includes(box));
  if (!due.length) return;
  const held = await db
    .selectFrom("outreach_dispatch")
    .select(["lead_id", "note"])
    .where("status", "=", "held")
    .where(sql<boolean>`${DISPATCH_SOURCE_RANK} <= 0`)
    .where(sql<boolean>`not exists (select 1 from cold_mail_log c where c.lead_id = outreach_dispatch.lead_id)`)
    .where(sql<boolean>`not exists (select 1 from outreach_reply r where r.lead_id = outreach_dispatch.lead_id)`)
    .execute();
  const cc = await countryOfLeads(held.map((r) => r.lead_id));
  const { alertHouse } = await import("../console/houseAlert.js");
  for (const [box, isos] of due) {
    const why = new Map<string, number>();
    for (const r of held) {
      if (!isos.includes(cc.get(r.lead_id) ?? "")) continue;
      const k = (r.note ?? "").replace(/\[[^\]]*\]/g, "").split(/[:(—]/)[0]!.trim().slice(0, 60) || "ok nélkül"; // i18n-exempt: operátori ok
      why.set(k, (why.get(k) ?? 0) + 1);
    }
    const lines = [...why].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `  ${n} × ${k}`);
    const total = [...why.values()].reduce((a, b) => a + b, 0);
    await alertHouse({
      tag: "warm-starved",
      subject: `Bemelegítő fiók jelölt nélkül: ${box} (${isos.join(", ")}) — ${(await warmSentToday()).get(box) ?? 0} levél ma`, // i18n-exempt: ház-riasztás
      text: `A ${box} fióknak van még mai kerete, de a sorban (${isos.join(", ")}) nincs legjobb forrású, friss jelölt, ezért nem küld. Tartásban ${total} ilyen sor vár:\n${lines.join("\n")}\nA fiók szabálya változatlan (csak a legjobb címforrás, levelet még nem kapott cím).`, // i18n-exempt: ház-riasztás
      sms: false,
    });
  }
}

/**
 * One tick: at most ONE lead. `force` skips only the master switch (for a supervised first
 * run); the window and the cap always hold.
 */

/** How many queued rows one tick may claim while the send holds or skips them, and for how long (runDispatchTick). */
export const TICK_MAX_CLAIMS = 6;
export const TICK_CLAIM_BUDGET_MS = 150_000;

export async function runDispatchTick(now: Date, opts: { force?: boolean } = {}): Promise<TickOutcome> {
  // A tick that died mid-send leaves `sending`: it may or may not have sent, so a person
  // looks (held), never an automatic retry.
  await db
    .updateTable("outreach_dispatch")
    .set({ status: "held", note: "megszakadt futás — nézd meg a lead lapján, kiment-e, mielőtt újra sorba teszed" })
    .where("status", "=", "sending")
    .where("last_attempt_at", "<", new Date(now.getTime() - 30 * 60_000))
    .execute();
  // A window hold is never final (isWindowHoldNote): such a row goes back to the queue, its place kept.
  await requeueWindowHeld().catch((e) => console.error(`[dispatch] ablak-tartás visszatétele hiba: ${(e as Error).message}`)); // i18n-exempt: operátori napló

  let settings = await getAutoDispatchSettings();
  // ADR-0498: a closed window / a full cap does not end the tick while a "[TESZT]" lead may still go
  // (to the owner's own address) — then only test leads are claimed, and the reason is reported when
  // none is waiting.
  let closed: Exclude<TickOutcome, { kind: "off" | "empty" | "done" }> | null = null;
  // 0155: the automatic approval (autoApprove.ts — replaces the Debian-cron auto-approve.mts) runs on this
  // timer, before the master switch: like the cron, it decides even while the sending is off. Off by default.
  if (settings.autoApprove) {
    const { autoApproveIfDue } = await import("./autoApprove.js");
    await autoApproveIfDue(now).catch((e) => console.error(`[auto-approve] hiba: ${(e as Error).message}`)); // i18n-exempt: operátori napló
  }
  // Owner 2026-12-12: a lead with a website does not wait for the owner's „Mehet” (autoApprove.ts runSiteAutoApprove).
  if (settings.siteAuto) {
    const { siteAutoApprove } = await import("./autoApprove.js");
    await siteAutoApprove(now).catch((e) => console.error(`[site-auto-approve] hiba: ${(e as Error).message}`)); // i18n-exempt: operátori napló
  }
  // warmSender.ts (Ferenc 2026-12-15): the warm-up boxes' plan (off = null) and what each sent today
  const warmP = await warmPlan();
  if (!settings.enabled && !opts.force && !brakeStopsLaneOnly(settings, warmP != null)) return { kind: "off" };
  // Owner 2026-11-30: the day's total is the open countries' quotas summed (HU 100 + HR 50 = 150).
  const quotaOpen = settings.ramp ? await openQuotaCountries() : [];
  const dayMax = parseDayMax(await getSetting(DAY_MAX_SETTING));
  const sourceMaxRank = parseSourceMaxRank(await getSetting(SOURCE_MAX_RANK_SETTING));
  const warm = warmP ? { plan: warmP, sent: await warmSentToday() } : null;
  const warmTotal = warm ? [...warm.sent.values()].reduce((a, b) => a + b, 0) : 0;
  if (settings.ramp) {
    // The brake first (once a day, before the first send), then the day's total against the ramp.
    settings = await applyColdBrake(now, settings, setAutoDispatchSettings, countryQuotaSum(quotaOpen));
    if (!settings.enabled && !opts.force && !brakeStopsLaneOnly(settings, warm != null)) return { kind: "off" };
    const rampDay = dayCapOf(settings.ramp!, now, quotaOpen);
    const cap = dayMax == null ? rampDay : Math.min(dayMax, rampDay);
    // the lane's own day: a warm-up box's letters leave under that box's day, not this one
    const sent = (await sentToday()) + (await resendsToday()) - warmTotal;
    if (sent >= cap) closed = { kind: "cap", sent, cap };
  }
  // the brake stopped the getcitoviso.com lane: only the warm-up boxes send (brakeStopsLaneOnly)
  if (!settings.enabled && !opts.force) closed = { kind: "window", reason: "a hideg-fék leállította a getcitoviso.com-sávot — csak a bemelegítő fiókok küldenek" }; // i18n-exempt: operátori ok
  // ORSZÁG-RÉTEG 3/5: the window and the cap are the LEAD's country's (zone, working days, its
  // own counter). Nothing open anywhere → the home country's reason, as before.
  const { open, fill, homeWindow, homeCap, warmOpen } = await openCountries(now, settings, quotaOpen, dayMax, warm);
  if (!open.size && !closed) {
    if (homeWindow) closed = { kind: "window", reason: homeWindow };
    else if (homeCap) closed = { kind: "cap", ...homeCap };
    else closed = { kind: "window", reason: "egyik ország küldési ablaka sincs nyitva, vagy mindegyik napi kvótája betelt" }; // i18n-exempt: operátori ok, sosem éri el a leadet
  }

  // KÍSÉRLET-MOTOR (experiment.ts): the day's split of the cap among the enabled variants — the
  // guard runs and the split is computed on the first tick of the day; later ticks refresh the cap.
  // A failure never stops the send (the letter then goes out as the control).
  await ensureDailyPlan(now, settings.ramp ? dayCapOf(settings.ramp, now, quotaOpen) : dailyCapFor(countryConfigSync(DISPATCH_HOME_COUNTRY) ?? { iso2: DISPATCH_HOME_COUNTRY, dailyQuota: 0 }, DISPATCH_HOME_COUNTRY)).catch((e) =>
    console.error(`[experiment] napi osztás hiba: ${(e as Error).message}`),
  );

  // Claim the best-placed queued row (DISPATCH_PRIORITY: no own site first, ADR-0409), the oldest
  // within its rank, among the leads of an OPEN country — the order holds within each country. A
  // lead whose country has no layer row is claimed too, and held with the reason (fail closed).
  // An overlapping tick finds nothing (SKIP LOCKED + status flip).
  // Production 2026-12-31 (the warm boxes sent 0 from 12-30 10:42: every tick claimed the same row, the send held it, and
  // the tick ended): a row the send HOLDS or SKIPS does not use up the tick — the next queued row is claimed, up to
  // TICK_MAX_CLAIMS rows and TICK_CLAIM_BUDGET_MS. A row put back in the queue (a window hold) ends the tick as before.
  let last: Extract<TickOutcome, { kind: "done" }> | null = null;
  const tickStarted = Date.now();
  for (let tries = 0; ; tries++) {
    // the warm-up countries that had a candidate this tick (warmStarvedAlert); null = the warm pass did not look
    let warmCandIsos: Set<string> | null = null;
    const claimed = await db.transaction().execute(async (trx) => {
      const rows = await trx
        .selectFrom("outreach_dispatch")
        .select(["id", "lead_id", "artifact_id", "note"])
        .select(sql<string>`(select name from lead where lead.id = outreach_dispatch.lead_id)`.as("lead_name"))
        .select(sql<string | null>`(select qualification from lead where lead.id = outreach_dispatch.lead_id)`.as("lead_q"))
        .select(DISPATCH_SOURCE_RANK.as("src_rank"))
        .where("status", "=", "queued")
        // Owner 2026-11-23: only leads with at least their country's minimum own photos (0155) go out, and the
        // mock that goes out actually shows them (2026-11-24); since 2026-11-25 (ADR-0479) a lead with
        // fewer goes too when its mock carries the CURRENT town pick (mockPhotoGate.DISPATCH_PHOTOS_OK_SQL).
        // The rest stay QUEUED, untouched, for a rerender (no hold churn, no lost place).
        .where(sql<boolean>`exists (select 1 from lead l, mock_artifact a where l.id = outreach_dispatch.lead_id and a.id = outreach_dispatch.artifact_id and ${DISPATCH_PHOTOS_OK_SQL} and ${MOCK_CURRENT_GENERATOR_SQL})`)
        // coordinator 12-05: not while the lead's own site is unread or its photos came after the plan (OWN_SITE_PENDING_SQL)
        .where(sql<boolean>`not exists (select 1 from lead l, mock_artifact a where l.id = outreach_dispatch.lead_id and a.id = outreach_dispatch.artifact_id and ${OWN_SITE_PENDING_SQL})`)
        // …and the OWNER approved it on his page (owner 2026-11-25). Owner 2026-11-26: the quality colleague's
        // pass is not asked here any more (mockQaReview.ts) — dispatchOne still holds a colleague-FAILED file.
        .where(sql<boolean>`exists (select 1 from mock_artifact a where a.id = outreach_dispatch.artifact_id and ${MOCK_OWNER_APPROVED_SQL})`)
        // 0155: only the site classes the lead's country row picks (dispatch_sites).
        .where(DISPATCH_SITE_OK)
        // 2026-12-01 (Nyugi-lak, 131 letters): a lead / address that got a cold letter within 24 hours stays queued,
        // untouched, until the day has passed — the send's own guard (sendBatch) would refuse it and alert.
        .where(DISPATCH_DAY_FREE_SQL)
        // SOURCE_MAX_RANK_SETTING (Ferenc 12-15): a worse source stays queued, untouched; a test lead goes whatever its source
        .$if(sourceMaxRank != null, (q) => q.where(sql<boolean>`(${DISPATCH_SOURCE_RANK} <= ${sourceMaxRank} or exists (select 1 from lead tl where tl.id = outreach_dispatch.lead_id and ltrim(tl.name) like '[TESZT]%'))`))
        // ADR-0498: an approved test lead (the owner's own walk, to his own address) goes on the next tick, ahead of
        // the real queue — it takes no real lead's place in the day's cap, only one tick's turn.
        .orderBy(sql`(not exists (select 1 from lead tl where tl.id = outreach_dispatch.lead_id and ltrim(tl.name) like '[TESZT]%'))`)
        // Owner 2026-11-30 („a visszapattantakkal kezdjük. Hogy azok menjenek el”): a re-queued bounced
        // row (ÚJRAKÜLDÉS) goes first within its country — rotateByCountry keeps this order per country.
        .orderBy(RESEND_FIRST)
        .orderBy(DISPATCH_SOURCE_RANK)
        .orderBy(DISPATCH_PRIORITY)
        .orderBy("queued_at")
        .limit(CLAIM_SCAN)
        .execute();
      const cc = await countryOfLeads(rows.map((r) => r.lead_id));
      const isoOf = (r: (typeof rows)[number]): string | null => {
        const iso = cc.get(r.lead_id) ?? null;
        return iso ? (countryConfigSync(iso)?.iso2 ?? iso) : null;
      };
      // warmSender.ts: a best-source row (rank ≤ 0) of a country whose warm-up box has room goes from that box —
      // whether the lane is open or not — in the order of its EXPECTED OPEN (openEstimate.ts, owner 2026-12-16), not
      // the queue's. Out: an address that ever bounced / was refused, a lead that answered or is blocked, and an
      // address or lead that already got a letter from us. What the boxes do not take goes the lane's way below.
      // ADR-0498: an approved test lead still goes first (the lane loop below takes it ahead of everything).
      if (warmOpen.size && !rows.some((r) => isTestLeadName(r.lead_name))) {
        const warmCands = rows.filter((r) => {
          const iso = isoOf(r);
          return !isTestLeadName(r.lead_name) && Number(r.src_rank) <= 0 && iso != null && warmOpen.has(iso) && (planLeadOk(cc.get(r.lead_id) ?? null, r.lead_q, r.lead_name) || ownerOwnYes(r.note));
        });
        warmCandIsos = new Set();
        if (warmCands.length) {
          const facts = await sql<{ id: string; address: string | null; kind: string | null; fresh: boolean }>`
            select d.id,
              coalesce((select p.contact_email from prospect p where p.lead_id = d.lead_id and p.contact_email is not null order by p.created_at desc limit 1),
                       l.raw->'contactEvidence'->>'email') as address,
              l.raw->'contactEvidence'->>'kind' as kind,
              (l.contact_block_at is null
               and not exists (select 1 from outreach_reply r where r.lead_id = d.lead_id)
               and not exists (select 1 from cold_mail_log c where c.lead_id = d.lead_id)) as fresh
            from outreach_dispatch d join lead l on l.id = d.lead_id
            where d.id in (${sql.join(warmCands.map((r) => r.id))})`.execute(trx);
          const byId = new Map(facts.rows.map((f) => [f.id, f]));
          const addrs = [...new Set(facts.rows.map((f) => recipientKey(f.address)).filter(Boolean))];
          const used = new Set(
            addrs.length
              ? (await trx.selectFrom("cold_mail_log").select("address_key").distinct().where("address_key", "in", addrs).execute()).map((r) => r.address_key)
              : [],
          );
          const table = await openTable(now);
          const ok = warmCands.filter((r) => {
            const f = byId.get(r.id);
            return f != null && f.fresh && f.address != null && !used.has(recipientKey(f.address));
          });
          for (const r of ok) warmCandIsos.add(isoOf(r)!);
          for (const cand of byExpectedOpen(ok, (r) => estimateOpen(table, byId.get(r.id)!.address, byId.get(r.id)!.kind))) {
            const iso = isoOf(cand)!;
            const row = await trx
              .selectFrom("outreach_dispatch")
              .select(["id", "lead_id", "artifact_id", "note"])
              .where("id", "=", cand.id)
              .where("status", "=", "queued")
              .forUpdate()
              .skipLocked()
              .executeTakeFirst();
            if (!row) continue;
            await trx
              .updateTable("outreach_dispatch")
              .set({ status: "sending", attempts: sql`attempts + 1`, last_attempt_at: now, country: iso })
              .where("id", "=", row.id)
              .execute();
            return { ...row, country: countryConfigSync(iso), senderBox: warmOpen.get(iso)! as string | null };
          }
        }
      }
      for (const cand of rotateByCountry(rows, isoOf, (r) => isTestLeadName(r.lead_name), fill)) {
        const iso = cc.get(cand.lead_id) ?? null;
        const known = iso ? countryConfigSync(iso) : null;
        const testRow = isTestLeadName(cand.lead_name);
        const box: string | null = null; // the warm boxes chose above (expected open); the lane sends the rest
        // ADR-0498: a test lead goes whatever its country's window / cap; with everything closed, only it.
        if (!testRow && !box && (closed || (known && !open.has(known.iso2)))) continue;
        // 0194 (owner 2026-12-14): a qualification the lead's country does not plan for (country.plan_qualifications) goes
        // only with the OWNER's own yes on his page; an automatic approval of it stays queued, untouched. 12-15: so does a
        // lead whose name is a type the country does not plan for (lexicon planExcludeNameWords — hotel, resort …).
        if (!isTestLeadName(cand.lead_name) && !planLeadOk(iso, cand.lead_q, cand.lead_name) && !ownerOwnYes(cand.note)) continue;
        const row = await trx
          .selectFrom("outreach_dispatch")
          .select(["id", "lead_id", "artifact_id", "note"])
          .where("id", "=", cand.id)
          .where("status", "=", "queued")
          .forUpdate()
          .skipLocked()
          .executeTakeFirst();
        if (!row) continue;
        await trx
          .updateTable("outreach_dispatch")
          .set({ status: "sending", attempts: sql`attempts + 1`, last_attempt_at: now, country: known?.iso2 ?? iso })
          .where("id", "=", row.id)
          .execute();
        return { ...row, country: known, senderBox: box };
      }
      return null;
    });
    if (warmCandIsos && tries === 0) await warmStarvedAlert(now, warmOpen, warmCandIsos).catch((e) => console.error(`[dispatch] bemelegítő-kifogyás riasztás hiba: ${(e as Error).message}`)); // i18n-exempt: operátori napló
    if (!claimed) {
      // Ferenc 2026-12-15: no fresh row to send → the day's leftover goes to a never-opened letter of the resend window
      // (resendFill.ts; off unless the app setting names the window). Fresh rows always go first: this runs only here.
      if (!closed && open.size) {
        const order = [...open].sort((a, b) => (fill.get(a) ?? 0) - (fill.get(b) ?? 0));
        const r = await resendFillTick(order).catch((e) => (console.error(`[resend-fill] hiba: ${(e as Error).message}`), null)); // i18n-exempt: operátori napló
        if (r) return { kind: "done", leadId: r.leadId, status: r.status, note: r.note };
      }
      return last ?? closed ?? { kind: "empty" };
    }

    let result: { status: "sent" | "held" | "skipped"; note: string; prospectId?: string };
    try {
      // Owner rule 2026-10-26 (again 11-09): whoever already answered (refusal, "not mine", closed) or
      // unsubscribed gets NOTHING more. In doubt we do not send — any reply or unsubscribe skips the lead.
      const answered = await db
        .selectFrom("outreach_reply")
        .select("id")
        .where("lead_id", "=", claimed.lead_id)
        .union(db.selectFrom("prospect").select("id").where("lead_id", "=", claimed.lead_id).where("unsubscribed_at", "is not", null))
        .limit(1)
        .executeTakeFirst();
      result = answered
        ? { status: "skipped", note: "nem küldjük: a lead már válaszolt vagy leiratkozott (tulaj-szabály 2026-10-26)" }
        : !claimed.country
          ? { status: "held", note: "a lead országa nincs az ország-rétegben — nem küldhető (zárva)" }
          : await dispatchOne(claimed.lead_id, claimed.artifact_id, { resend: Boolean(claimed.note?.startsWith(RESEND_NOTE_PREFIX)), earlierNote: claimed.note, ...(claimed.senderBox ? { senderBox: claimed.senderBox } : {}) });
    } catch (e) {
      result = { status: "held", note: `hiba: ${(e as Error).message}`.slice(0, 500) };
    }
    if (claimed.senderBox && result.status === "sent") result = { ...result, note: `${result.note} (${claimed.senderBox})` };
    const rowStatus = dispatchRowStatus(result.status, result.note);
    await db
      .updateTable("outreach_dispatch")
      .set({
        status: rowStatus,
        // a resend row keeps its mark (RESEND_NOTE_PREFIX) when the window sends it back
        note: (rowStatus === "queued" ? (claimed.note?.startsWith(RESEND_NOTE_PREFIX) ? claimed.note : `${WINDOW_REQUEUE_PREFIX} · ${result.note}`) : result.note).slice(0, 1000),
        ...(result.prospectId ? { prospect_id: result.prospectId } : {}),
        ...(result.status === "sent" ? { sent_at: new Date() } : {}),
      })
      .where("id", "=", claimed.id)
      .execute();
    const outcome = { kind: "done", leadId: claimed.lead_id, status: result.status, note: result.note } as const;
    if ((rowStatus === "held" || rowStatus === "skipped") && tries + 1 < TICK_MAX_CLAIMS && Date.now() - tickStarted < TICK_CLAIM_BUDGET_MS) {
      console.log(`outreach-dispatch @ ${now.toISOString()}: ${JSON.stringify(outcome)} · a kör a következő sorral folytatódik`); // i18n-exempt: operátori napló
      last = outcome;
      continue;
    }
    return outcome;
  }
}


/**
 * THE LETTER SPLIT ON FRESH LEADS (Production 2026-12-15, Ferenc: „a teszt NE az újraküldésen fusson”): one queued row of
 * a never-contacted lead goes NOW in the given arm (letterArm.ts) — a, b from our lane, c through `deliver` (the Gmail
 * account) — ABOVE the day's cap (Ferenc's request): no window/cap/rotation of the tick; every gate of the row and of the
 * send runs as on a tick (answered / unsubscribed, country, dispatchOne, sendOutreachMail). The row ends as on a tick
 * (sent / held / skipped), its note saying it was the split's letter.
 */
export async function dispatchSplitLetter(
  dispatchId: string,
  choice: LetterArmChoice,
  deliver?: SplitDeliver,
): Promise<{ status: "sent" | "held" | "skipped" | "not-queued"; note: string; prospectId?: string }> {
  const claimed = await db
    .updateTable("outreach_dispatch")
    .set({ status: "sending", attempts: sql`attempts + 1`, last_attempt_at: new Date() })
    .where("id", "=", dispatchId)
    .where("status", "=", "queued")
    .returning(["id", "lead_id", "artifact_id", "note"])
    .executeTakeFirst();
  if (!claimed) return { status: "not-queued", note: "a sor már nincs a sorban (közben elment vagy tartva lett)" }; // i18n-exempt: operátori ok
  const iso = (await countryOfLeads([claimed.lead_id])).get(claimed.lead_id) ?? null;
  const known = iso ? countryConfigSync(iso) : null;
  let result: { status: "sent" | "held" | "skipped"; note: string; prospectId?: string };
  try {
    const answered = await db
      .selectFrom("outreach_reply")
      .select("id")
      .where("lead_id", "=", claimed.lead_id)
      .union(db.selectFrom("prospect").select("id").where("lead_id", "=", claimed.lead_id).where("unsubscribed_at", "is not", null))
      .limit(1)
      .executeTakeFirst();
    result = answered
      ? { status: "skipped", note: "nem küldjük: a lead már válaszolt vagy leiratkozott (tulaj-szabály 2026-10-26)" }
      : !known
        ? { status: "held", note: "a lead országa nincs az ország-rétegben — nem küldhető (zárva)" }
        : await dispatchOne(claimed.lead_id, claimed.artifact_id, { letterArm: choice, ...(deliver ? { deliver } : {}) });
  } catch (e) {
    result = { status: "held", note: `hiba: ${(e as Error).message}`.slice(0, 500) };
  }
  const note0 = `LEVÉL-FELEZÉS ${choice.arm.toUpperCase()}-ág (${choice.experiment}, a napi kereten felül) · ${result.note}`; // i18n-exempt: operátori napló
  // a window hold is never final: the row stays queued, its place kept (isWindowHoldNote)
  const rowStatus = dispatchRowStatus(result.status, result.note);
  const note = rowStatus === "queued" ? `${WINDOW_REQUEUE_PREFIX} · ${note0}` : note0;
  await db
    .updateTable("outreach_dispatch")
    .set({
      status: rowStatus,
      note: note.slice(0, 1000),
      country: known?.iso2 ?? iso,
      ...(result.prospectId ? { prospect_id: result.prospectId } : {}),
      ...(result.status === "sent" ? { sent_at: new Date() } : {}),
    })
    .where("id", "=", claimed.id)
    .execute();
  return { ...result, note };
}

/**
 * Owner rule 2026-11-16 („mehet ki whatsappon … de csak olyan ahol nincs email”, then „2: igen” to
 * „van e-mail → e-mail, nincs e-mail → WhatsApp”): a lead with a recipient address gets the e-mail,
 * never held for the phone's Viber / WhatsApp check. The mobile pair goes ONLY when no e-mail went out
 * (no address, or the address was refused by a guard). Replaces the 2026-11-11 rule (Viber or WhatsApp present →
 * messenger only, no e-mail), which held e-mail leads for the presence check.
 *
 * The console's send-all, step by step, without the human clicks (those → held).
 */
async function dispatchOne(
  leadId: string,
  artifactId: string,
  opts: {
    resend?: boolean;
    earlierNote?: string | null;
    /** Production 2026-12-15: the letter split's arm (dispatchSplitLetter) and, for the c arm, its own deliverer. */
    letterArm?: LetterArmChoice;
    deliver?: SplitDeliver;
    /** warmSender.ts (Ferenc 2026-12-15): the warm-up box this letter leaves from. */
    senderBox?: string;
  } = {},
): Promise<{ status: "sent" | "held" | "skipped"; note: string; prospectId?: string }> {
  // A RESEND row (requeueResend) is contacted by definition — its own lost letter is why it is
  // here — so only the twin half of the gate applies; everything downstream runs unchanged.
  // ONE resend per lead (coordinator 2026-12-01): a queued resend row whose lead already had its resend (or two
  // letters) is final „not delivered” — held, never sent again.
  if (opts.resend && (await leadResendUsed(leadId))) {
    return { status: "held", note: "VISSZAPATTANT — VÉGLEG nem kézbesült: a lead egyszeri újraküldése már elment, több levél nem megy; nem számít kiküldöttnek" };
  }
  const contacted = await alreadyContacted(leadId, { ignoreOwnStamps: opts.resend === true });
  // A twin (another lead on the same contact got the outreach) is held: a person decides.
  if (contacted) return { status: contacted.twin ? "held" : "skipped", note: contacted.reason };

  const art = await db
    .selectFrom("mock_artifact")
    .select(["status", "inputs", "path"])
    .where("id", "=", artifactId)
    .executeTakeFirst();
  if (!art) return { status: "skipped", note: "a mock időközben törlődött" };
  if (art.status !== "approved") return { status: "held", note: `a mock nincs jóváhagyva (állapot: ${art.status})` };
  // ADR-0423: a retired-template mock never goes out (templateGate.ts); a fresh mock re-queues it.
  const retired = retiredTemplateReason(art.inputs);
  if (retired) return { status: "held", note: retired };
  // The quality colleague's look (owner 2026-11-25 / 11-26): only a FAIL on THIS file holds — a re-render
  // since clears it by mtime; no review or a pass lets the machine gate and the owner's yes decide.
  const qa = await qaReviewState(artifactId);
  const qaBlock = qaBlockReason(qa);
  if (qaBlock) return { status: "held", note: qaBlock };
  // The owner's yes on the approval page (owner 2026-11-25), on THIS file too.
  const ownerBlock = await ownerApprovalBlock(artifactId);
  // a changed address goes back on the owner's page (a new yes for the new address); a cleared one waits for an address
  if (ownerBlock === OWNER_ADDRESS_CHANGED_NOTE) return { status: "held", note: APPROVAL_PENDING_NOTE };
  if (ownerBlock) return { status: "held", note: ownerBlock };
  // The second plan is part of the offer (owner 2026-11-25): through the whole chain, and the owner's yes on it too.
  if (!opts.resend) {
    const altBlock = await secondPlanBlock(leadId, artifactId);
    if (altBlock) return { status: "held", note: altBlock };
    const alt = await secondPlanOf(leadId, artifactId);
    const altOwner = alt ? await ownerApprovalBlock(alt.id) : "nincs második terv";
    if (altOwner) return { status: "held", note: `2. terv — ${altOwner}` };
  }
  if (!(await planHasRooms(art.path))) {
    return { status: "held", note: "a mockból hiányzik a szobamodul — szobamodul nélküli terv nem megy ki" };
  }

  // Photo gate — the same check POST /lead/:id/prospect runs before createProspect.
  const health = await assessMockPhotos(artifactId);
  if (photoGateBlocks(health, photoAcksOf(art.inputs))) {
    return { status: "held", note: `kép-kapu: ${health.verdict} — a lead lapján kell dönteni` };
  }

  // Guard findings + Vera review — what heldForVerdictConfirm sends to the confirm dialog.
  const blocking = blockingVerdicts(art.inputs);
  if (blocking.length > 0 && (hasPendingReview(blocking) || !ackCoversVerdicts(verdictAckOf(art.inputs), blocking))) {
    return {
      status: "held",
      note: hasPendingReview(blocking)
        ? "Vera-ellenőrzés hiányzik vagy elavult (a szöveg változott)"
        : VERDICT_HOLD_NOTE,
    };
  }

  let rcpt = await dispatchRecipient(leadId, artifactId);
  if (rcpt.ambiguous) {
    return { status: "held", note: "több e-mail-cím — a lead lapján válaszd ki, kinek menjen, majd küldd kézzel vagy tedd újra sorba" };
  }
  // A label glued in front of the address (11-30, „e-mailaranyoroszlanpanzio@…”): the repair step
  // (repairLabelledEmails) fixes what it can; whatever still reads like one is not mailed.
  // A listed provider typo (typoDomain.ts: gmai.com, gnail.com … — squatters that accept mail) is fixed BEFORE the
  // letter goes; the repair step stores it, this is the last moment (coordinator 11-30).
  // ADR-0555 (coordinator 12-03): a listed typo domain (gmail.hu …) never gets the letter; its corrected pair only when another
  // source of the lead names it — else the row is held.
  // A LINK REMNANT ON THE ADDRESS (coordinator 2026-12-05: „…@gmail.com.”, „…freemail.hu%20n”): the letter goes to the clean
  // address — stored on the lead and the unsent prospect, as the evidence runner does (contact-evidence-run, normalized).
  {
    const clean = rcpt.contactEmail ? cleanEmailAddress(rcpt.contactEmail) : "";
    if (clean && clean !== rcpt.contactEmail && validEmailSyntax(clean)) {
      await db.updateTable("lead").set({ raw: sql`coalesce(raw, '{}'::jsonb) || ${JSON.stringify({ email: clean })}::jsonb` }).where("id", "=", leadId).where(sql<boolean>`raw->>'email' = ${rcpt.contactEmail ?? ""}`).execute();
      await db.updateTable("prospect").set({ contact_email: clean }).where("lead_id", "=", leadId).where("email_sent_at", "is", null).where("contact_email", "=", rcpt.contactEmail ?? "").execute();
      rcpt = { ...rcpt, contactEmail: clean };
    }
  }
  const typoFrom = rcpt.contactEmail;
  const typo = typoVerdict(rcpt.contactEmail, await knownEmailsOf(leadId));
  if (typo?.kind === "hold") {
    return { status: "held", note: `${TYPO_HOLD_PREFIX} (${typo.domain}): a javított címet (${typo.to}) a lead más forrása nem igazolja — elírt címre nem küldünk` };
  }
  const typoFixed = typo?.kind === "fix" ? typo.to : null;
  if (typoFixed) {
    await db.updateTable("lead").set({ raw: sql`coalesce(raw, '{}'::jsonb) || ${JSON.stringify({ email: typoFixed })}::jsonb` }).where("id", "=", leadId).where(sql<boolean>`lower(raw->>'email') = lower(${rcpt.contactEmail ?? ""})`).execute();
    await db.updateTable("prospect").set({ contact_email: typoFixed }).where("lead_id", "=", leadId).where("email_sent_at", "is", null).where(sql<boolean>`lower(contact_email) = lower(${rcpt.contactEmail ?? ""})`).execute();
    rcpt = { ...rcpt, contactEmail: typoFixed };
  }
  if (emailLabelSuspect(rcpt.contactEmail)) {
    return { status: "held", note: `gyanús e-mail-cím: címke a cím elején (${rcpt.contactEmail})` };
  }
  // THE CONTACT GATE AT THE MOMENT OF SENDING (coordinator 2026-12-05: the queue grew 112 → 178 in an hour with wrong
  // recipients among the owner's Mehets): today's rules, the address proven (contactSendHold). A row it stops goes the
  // hold way (KONTAKT-TARTÁS); the evidence runner puts it back once the address is proven. A listed typo corrected
  // above from another source of the lead (ADR-0555) carries the original's evidence.
  const gate = await contactSendHoldOf(leadId, rcpt.contactEmail, typoFixed ? { from: typoFrom ?? null } : undefined);
  if (gate) return { status: "held", note: contactHoldNote(gate, opts.earlierNote ?? null) };
  // A phone that also belongs to ANOTHER lodging means the whole contact set is suspect, not only
  // the mobile pair (owner 2026-11-09, Benó Balatongyörök ↔ BeNo Kőröshegy: the pair was held on
  // the shared number, the e-mail — attached by the same wrong match — still went to the other
  // business). So the collision holds the ENTIRE dispatch before anything is sent.
  // THE PAGE SHOWS THE LETTER'S ADDRESS (coordinator 2026-12-05): every mailto of the plan(s) the letter links is the clean
  // recipient (mockRenderGate.contactMailtoWhy). A page that differs is stored as the plan's fail and held the gate's way — the
  // chain re-renders it with the letter's address in the contact block (chainSupply.retryFailedPlan) and it comes back.
  for (const planId of [artifactId, ...(opts.resend ? [] : [(await secondPlanOf(leadId, artifactId))?.id].filter((x): x is string => !!x))]) {
    const p = planId === artifactId ? art : await db.selectFrom("mock_artifact").select(["path"]).where("id", "=", planId).executeTakeFirst();
    const html = p?.path ? await readFile(path.resolve(process.cwd(), p.path), "utf8").catch(() => "") : "";
    const why = html ? contactMailtoWhy(html, rcpt.contactEmail) : null;
    if (why) {
      await preCacheFail(planId).catch(() => null);
      return { status: "held", note: `${GATE_HOLD_PREFIX} ${planId === artifactId ? "fő terv" : "2. terv"}: ${why} — a gép újrarendereli a levél címével` };
    }
  }
  const phoneHold = await sharedPhoneHold(leadId);
  if (phoneHold) return { status: "held", note: `e-mail sem ment: ${phoneHold}` };
  const prepared = await prepareDispatchProspect(leadId, artifactId, rcpt.contactEmail);
  if (!prepared.ok) return { status: prepared.status, note: prepared.note, ...(prepared.prospectId ? { prospectId: prepared.prospectId } : {}) };
  const prospectId = prepared.prospectId;

  const mail: Pick<Awaited<ReturnType<typeof sendOutreachMail>>, "outcome"> = await sendOutreachMail(
    prospectId,
    {
      ...(opts.letterArm ? { letterArm: opts.letterArm, ...(opts.deliver ? { deliver: opts.deliver } : {}) } : {}),
      ...(opts.senderBox ? { senderBox: opts.senderBox } : {}),
    },
  );
  const mailNote =
    mail.outcome.kind === "sent"
      ? "e-mail kiment"
      : mail.outcome.kind === "flagged"
        ? `e-mail FLAG: ${mail.outcome.reasons.join(" · ")}`
        : mail.outcome.kind === "skipped"
          ? `e-mail nem ment: ${mail.outcome.reason}`
          : "e-mail: dry-run";
  // Owner 2026-11-16: e-mail out → no mobile message (WhatsApp / Viber / MMS) for this lead.
  // Owner 2026-11-20 („Email cím nélkül nem küldünk ki. Sms mms nem megy ki”, then „egyetértek”): when
  // the e-mail did not go out (no address, or a guard refused it) NO mobile pair is started either —
  // the row is held, so it neither counts as sent nor eats a slot of the day's cap. Measured 11-20:
  // 6 guard-refused e-mails were marked 'sent' because only an MMS (never delivered, cap 0) was queued.
  if (mail.outcome.kind !== "sent") {
    return { status: "held", note: `${mailNote} · mobilüzenet nem indul: e-mail nélkül nem küldünk (tulaj 2026-11-20)`, prospectId };
  }
  const note = `${mailNote} · mobil-pár nem ment: e-mail kiment, ezért mobilüzenet nem megy (tulaj 2026-11-16)`;
  await logLeadActivity({ leadId, tab: "ls-outreach", action: "prospect.send_all", actor: SYSTEM_ACTOR, subjectId: prospectId });
  return { status: "sent", note, prospectId };
}

/**
 * The recipient the console's „Követett link készítése” field starts with: the lead's ONLY
 * address, or the one an operator already chose on the lead page. With several and no choice,
 * `ambiguous` — the operator chooses there (owner decision 2026-10-04), the timer never picks
 * whom a cold mail reaches. (Measured 2026-10-26: without this the first automatic send went
 * out as a pair only, the lead's single address left out.) Shared with the approval page, so
 * its preview names the same recipient the send will use.
 */
export async function dispatchRecipient(
  leadId: string,
  artifactId: string,
): Promise<{ readonly contactEmail: string | undefined; readonly ambiguous: boolean }> {
  const lead = await db.selectFrom("lead").select("raw").where("id", "=", leadId).executeTakeFirst();
  const raw = (lead?.raw ?? null) as Parameters<typeof leadEmails>[0];
  const chosen = await db
    .selectFrom("prospect")
    .select(["contact_email", sql<boolean>`(sent_at is null and email_sent_at is null)`.as("unsent")])
    .where("lead_id", "=", leadId)
    .where("mock_artifact_id", "=", artifactId)
    .where("contact_email", "is not", null)
    .executeTakeFirst();
  // Production 2026-12-31: an unsent prospect made before the lead's address was replaced (the evidence runner proved
  // another one and dropped the old) kept the old address, so the send held the row on it while the runner — reading
  // the lead — released it again, every tick. An address the lead no longer carries is not the recipient any more.
  const current = leadEmails(raw);
  const stale = chosen?.contact_email != null && chosen.unsent && !current.some((e) => recipientKey(e) === recipientKey(chosen.contact_email));
  if ((!chosen || stale) && current.length > 1) return { contactEmail: undefined, ambiguous: true };
  if (stale) {
    const next = outreachPrefill(raw) || undefined;
    if (next) {
      await db.updateTable("prospect").set({ contact_email: next }).where("lead_id", "=", leadId).where("mock_artifact_id", "=", artifactId).where("email_sent_at", "is", null).where("sent_at", "is", null).execute();
      return { contactEmail: next, ambiguous: false };
    }
  }
  return { contactEmail: chosen?.contact_email ?? (outreachPrefill(raw) || undefined), ambiguous: false };
}

/**
 * The tracked link the send goes out on: createProspect (idempotent per lead + mock) and, when
 * the lead has one, the second plan (plan-tabs). The 2026-10-26 „minimum kettő mock” rule is
 * lifted by ADR-0433 (owner 2026-11-08): a missing second plan no longer holds the send. Shared with the approval page: its preview is rendered
 * from the very prospect the send will use, so the link and the plan count in the text are the
 * ones that go out.
 */
export async function prepareDispatchProspect(
  leadId: string,
  artifactId: string,
  contactEmail: string | undefined,
): Promise<
  | { readonly ok: true; readonly prospectId: string }
  | { readonly ok: false; readonly status: "held" | "skipped"; readonly note: string; readonly prospectId?: string }
> {
  const prospect = await createProspect({ leadId, artifactId, contactEmail });
  if (!prospect) return { ok: false, status: "skipped", note: "a lead nem található" };
  // ADR-0433 (owner 2026-11-08, „A”): one plan is enough. A reviewed second plan is attached
  // when the lead has one; its absence no longer holds the send (it held 1536 of 1885 approvals).
  // Owner 2026-11-25: no letter without its second plan — a failed attach holds the row.
  const att = await attachSecondPlan(prospect.id);
  if (!att.ok) return { ok: false, status: "held", note: att.note, prospectId: prospect.id };
  return { ok: true, prospectId: prospect.id };
}

export interface DispatchStatus {
  readonly settings: AutoDispatchSettings;
  readonly sentToday: number;
  readonly counts: Readonly<Record<string, number>>;
  /** ORSZÁG-RÉTEG 3/5: per country — sent today (its own day) against its own cap. */
  readonly byCountry: ReadonlyArray<{ readonly country: string; readonly sentToday: number; readonly cap: number }>;
  /** The cold ramp's day (coldRamp.ts): today's ceiling, the day's total, a brake hold if any. */
  readonly ramp?: { readonly capToday: number; readonly homeCap: number; readonly sentToday: number; readonly holdCap: number | null };
}

export async function dispatchStatus(): Promise<DispatchStatus> {
  const rows = await db
    .selectFrom("outreach_dispatch")
    // a 'sent' row known not to have arrived is its own bucket, never a send (delivered.ts)
    .select([
      sql<string>`case when status = 'sent' and ${dispatchUndeliveredSql("outreach_dispatch")} then 'undelivered' else status end`.as("status"),
      (eb) => eb.fn.countAll<string>().as("n"),
    ])
    .groupBy(sql`1`)
    .execute();
  const settings = await getAutoDispatchSettings();
  const quotaOpen = settings.ramp ? await openQuotaCountries() : [];
  const cut = rampQuotaCut(settings.ramp, quotaOpen);
  const byCountry: { country: string; sentToday: number; cap: number }[] = [];
  for (const cfg of allCountriesSync()) {
    byCountry.push({ country: cfg.iso2, sentToday: await sentTodayIn(cfg), cap: dailyCapFor(cfg, DISPATCH_HOME_COUNTRY, null, cut) });
  }
  const sent = await sentToday();
  return {
    settings,
    sentToday: sent,
    counts: Object.fromEntries(rows.map((r) => [r.status, Number(r.n)])),
    byCountry,
    ...(settings.ramp ? { ramp: { capToday: dayCapOf(settings.ramp, new Date(), quotaOpen), homeCap: homeRampCap(settings.ramp, new Date(), quotaOpen), sentToday: sent, holdCap: settings.ramp.holdCap ?? null } } : {}),
  };
}

/**
 * Attach a second plan to a tracked link: another mock of the same lead that Vera PASSed on
 * its CURRENT text (a stale review does not count), different template, same photo set
 * (setProspectVariants enforces the last two). Already has alternatives → nothing to do.
 * `extendOffered`: the link already went out — the owner's one-time extension (2026-10-26).
 */
export async function attachSecondPlan(
  prospectId: string,
  opts: { extendOffered?: boolean } = {},
): Promise<{ ok: true; attached: string | null } | { ok: false; note: string }> {
  const p = await db
    .selectFrom("prospect")
    .select(["lead_id", "mock_artifact_id"])
    .where("id", "=", prospectId)
    .executeTakeFirst();
  if (!p) return { ok: false, note: "nincs ilyen prospect" };
  const has = await db
    .selectFrom("prospect_variant")
    .select("mock_artifact_id")
    .where("prospect_id", "=", prospectId)
    .executeTakeFirst();
  if (has) return { ok: true, attached: null };
  const mocks = await db
    .selectFrom("mock_artifact")
    .select(["id", "inputs", "status", "path"])
    .where("lead_id", "=", p.lead_id)
    .where("id", "!=", p.mock_artifact_id ?? "")
    .where("status", "!=", "rejected")
    .where("path", "is not", null)
    .orderBy("generated_at", "desc")
    .execute();
  // Owner 2026-11-25: the second plan is the ONE that went through the whole chain (secondPlan.ts) —
  // refreshed, machine gate, quality colleague; Vera's copy review on the current text as before.
  const chosen = await secondPlanOf(p.lead_id, p.mock_artifact_id ?? "");
  const chainOk = chosen ? await planChainPassed(chosen) : false;
  // (the colleague reads the whole page, text included — Vera's separate copy verdict is not asked here)
  const reviewed = mocks.filter((m) => chainOk && m.id === chosen?.id);
  const passed: typeof reviewed = [];
  for (const m of reviewed) if (await planHasRooms(m.path)) passed.push(m);
  const refusals: string[] = [];
  for (const m of passed) {
    const r = await setProspectVariants(prospectId, [m.id], opts);
    if (r.ok) return { ok: true, attached: m.id };
    refusals.push(r.reason);
  }
  return {
    ok: false,
    note: passed.length
      ? `a második terv nem csatolható (${refusals.join(", ")}) — más sablon és azonos fotókészlet kell`
      : reviewed.length
        ? "a láncot megjárt második tervből hiányzik a szobamodul — más sablonú, szobamodulos terv kell"
        : "nincs második terv, ami végigjárta a láncot (frissítés → gépi kapu → minőségi kolléga)",
  };
}

/** The note prefix of a row the send held because its second plan's photo set was not the main plan's. */
export const ATTACH_DIFFERENT_INPUTS_PREFIX = "a második terv nem csatolható (different-inputs)";

/** The send step's hold for a guard finding not yet confirmed (its note, read back by releaseVerdictHolds). */
export const VERDICT_HOLD_NOTE = "őr-lelet megerősítésre vár (a konzol küldés-felugrójában)";

/**
 * A ROW HELD FOR A GUARD FINDING GOES BACK WHEN THE FINDING IS GONE (12-04: four owner-approved Croatian rows waited on a
 * language flag their file did not bear out — mockLanguage.recheckLanguageFlags clears such a flag, and nothing put the
 * rows back). Back on the queue with its original place; the send step measures every gate again (this step decides
 * nothing else). A finding still standing keeps the row as it is.
 */
export async function releaseVerdictHolds(): Promise<number> {
  const rows = await db
    .selectFrom("outreach_dispatch as d")
    .innerJoin("mock_artifact as a", "a.id", "d.artifact_id")
    .select(["d.id as id", "d.lead_id as lead_id", "a.inputs as inputs"])
    .where("d.status", "=", "held")
    .where("d.note", "=", VERDICT_HOLD_NOTE)
    .execute();
  let n = 0;
  for (const r of rows) {
    const blocking = blockingVerdicts(r.inputs);
    if (blocking.length > 0 && (hasPendingReview(blocking) || !ackCoversVerdicts(verdictAckOf(r.inputs), blocking))) continue;
    const u = await db
      .updateTable("outreach_dispatch")
      .set(await gatedQueueSet(r.lead_id, "újra sorba: az őr-lelet megszűnt (a kiküldés minden kaput újra mér)"))
      .where("id", "=", r.id)
      .where("status", "=", "held")
      .where("note", "=", VERDICT_HOLD_NOTE)
      .executeTakeFirst();
    n += Number(u.numUpdatedRows ?? 0);
  }
  return n;
}

/**
 * The contact gate (contactSendHold) for one lead and the address about to be mailed, read live. `typo.from`: the
 * misspelt address a listed typo was corrected from — its evidence stands for the corrected one (ADR-0555).
 */
export async function contactSendHoldOf(leadId: string, email: string | null | undefined, typo?: { from: string | null }): Promise<string | null> {
  const l = (
    await sql<{ name: string; city: string | null; country: string | null; area_country: string | null; ev: ContactHoldRow["evidence"]; tried: string | null }>`
      select coalesce(l.raw->>'name', l.name) as name, l.raw->>'city' as city, l.raw->>'country' as country,
             (select sd.country from scrape_run sr join scraper_definition sd on sd.id = sr.scraper_definition_id where sr.id = l.scrape_run_id) as area_country,
             l.raw->'contactEvidence' as ev, l.raw->'contactEvidenceTried'->>'email' as tried
        from lead l where l.id = ${leadId}`.execute(db)
  ).rows[0];
  if (!l) return "a lead nem található";
  const from = typo?.from ? typo.from.trim().toLowerCase() : null;
  const ev = from && l.ev && (l.ev.email ?? "").trim().toLowerCase() === from ? { ...l.ev, email } : l.ev;
  return contactSendHold({ name: l.name, city: l.city, country: countryOf({ country: l.country }, l.area_country), email: email ?? null, evidence: ev, triedEmail: l.tried });
}

/**
 * EVERY WAY ONTO THE SEND QUEUE goes through the contact gate (coordinator 2026-12-05: the Borostyán, held yesterday,
 * stood in the queue again): the row is queued with `queuedNote` only when contactSendHold lets the lead's address go;
 * otherwise it is held the contact-hold way with that note kept (the owner's Mehet lives on, the runner queues it once
 * the address is proven).
 */
export async function gatedQueueSet(leadId: string, queuedNote: string): Promise<{ status: "queued" | "held"; note: string }> {
  const email = (await sql<{ email: string | null }>`select raw->>'email' as email from lead where id = ${leadId}`.execute(db)).rows[0]?.email ?? null;
  const reason = await contactSendHoldOf(leadId, email);
  return reason ? { status: "held", note: contactHoldNote(reason, queuedNote) } : { status: "queued", note: queuedNote };
}

/**
 * ADR-0546 (12-02): the rows the send held for „different-inputs” before the one-photo-set rule (console/data.samePhotoPool)
 * go back on the send queue — ONLY with the owner's yes on BOTH current files (ownerApprovalBlock: his Mehet, the file he
 * saw), and only when the pair is one photo set now. Measured on prod 12-02: 55 such rows, every one approved by the owner.
 * …and only when it passes TODAY's pre-send gates (coordinator 12-02): no „ne keressük” mark (a rejecter, never again),
 * no unsubscribed address, no held mailbox (portal / role desk / public body / a twin's — sharedContactGate.emailHoldsFor),
 * the contact proven (ADR-0539) and the lodging match (lodgingMatch). Measured on prod 12-02: all 53 pass.
 * Anything else stays as it is (no approval is made here — the owner's Mehet is the only one).
 */
export async function releaseAttachHolds(): Promise<{ released: number; kept: number }> {
  const rows = await db
    .selectFrom("outreach_dispatch")
    .select(["id", "lead_id", "artifact_id"])
    .where("status", "=", "held")
    .where("note", "like", `${ATTACH_DIFFERENT_INPUTS_PREFIX}%`)
    .execute();
  let released = 0;
  let kept = 0;
  const leads = rows.length
    ? await sql<{ id: string; name: string; city: string | null; lat: number | null; lng: number | null; email: string | null; website: string | null; country: string | null; area_country: string | null; ev: string | null; ev_kind: string | null; ev_contra: string | null; ev_addr: string | null; ev_rule: string | null; ev_tie: string | null; ev_cross: string | null; ev_site: string | null; tried: string | null; blocked: boolean }>`
        select l.id, l.name, l.raw->>'city' as city, l.lat, l.lng, l.raw->>'email' as email, l.raw->>'website' as website,
               l.raw->>'country' as country,
               (select sd.country from scrape_run sr join scraper_definition sd on sd.id = sr.scraper_definition_id where sr.id = l.scrape_run_id) as area_country,
               l.raw->'contactEvidence'->>'email' as ev, l.raw->'contactEvidence'->>'kind' as ev_kind, l.raw->'contactEvidence'->>'contraRule' as ev_contra, l.raw->'contactEvidence'->>'addrRule' as ev_addr,
               l.raw->'contactEvidence'->>'rule' as ev_rule, l.raw->'contactEvidence'->>'tieRule' as ev_tie, l.raw->'contactEvidence'->>'crossRule' as ev_cross, l.raw->'contactEvidence'->>'siteRule' as ev_site,
               l.raw->'contactEvidenceTried'->>'email' as tried,
               (l.contact_block_at is not null) as blocked
          from lead l where l.id in (${sql.join(rows.map((r) => r.lead_id))})`.execute(db)
    : { rows: [] };
  const leadOf = new Map(leads.rows.map((l) => [l.id, l]));
  const ccOf = (l: { country: string | null; area_country: string | null }) => countryOf({ country: l.country }, l.area_country);
  const mailHolds = await emailHoldsFor(
    leads.rows.map((l) => ({ leadId: l.id, email: l.email, name: l.name, city: l.city, country: ccOf(l), lat: l.lat, lng: l.lng, website: l.website })),
  );
  const sendGateOk = async (leadId: string): Promise<boolean> => {
    const l = leadOf.get(leadId);
    if (!l || l.blocked || !l.email || mailHolds.has(leadId)) return false;
    if (await isEmailSuppressed(l.email)) return false;
    // proven by today's rules (staleEvidenceWhy), never-looked-at included (coordinator 2026-12-06)
    if ((!hasContactEvidence({ email: l.email, evidenceEmail: l.ev }) || staleEvidenceWhy(l.email, { email: l.ev, kind: l.ev_kind, rule: l.ev_rule, addrRule: l.ev_addr, tieRule: l.ev_tie, crossRule: l.ev_cross, siteRule: l.ev_site }, "send")) && !isReservedTestMailbox(l.email)) return false;
    if (contradictionHold(l.email, { name: l.name, city: l.city, country: ccOf(l) }, { email: l.ev, kind: l.ev_kind, contraRule: l.ev_contra, addrRule: l.ev_addr })) return false;
    return !lodgingMatchHold({ name: l.name, city: l.city, country: ccOf(l), lat: l.lat, lng: l.lng });
  };
  for (const r of rows) {
    if (!r.artifact_id || !(await sendGateOk(r.lead_id))) { kept++; continue; }
    const alt = await secondPlanOf(r.lead_id, r.artifact_id);
    if (!alt || (await ownerApprovalBlock(r.artifact_id)) || (await ownerApprovalBlock(alt.id))) { kept++; continue; }
    const plans = await db.selectFrom("mock_artifact").select("inputs").where("id", "in", [r.artifact_id, alt.id]).execute();
    if (plans.length !== 2 || !samePhotoPool(plans.map((p) => photoKeysOf(p.inputs) ?? []))) { kept++; continue; }
    const u = await db
      .updateTable("outreach_dispatch")
      .set({ status: "queued", note: "tulaj jóváhagyta (jóváhagyó lap) · a második terv egy fotókészletből (ADR-0546) — újra a sorban" })
      .where("id", "=", r.id)
      .where("status", "=", "held")
      .where("note", "like", `${ATTACH_DIFFERENT_INPUTS_PREFIX}%`)
      .executeTakeFirst();
    released += Number(u.numUpdatedRows ?? 0);
  }
  return { released, kept };
}

/** A resend held for the owner's separate decision (the 11-27 Gmail-spam round: „TARTVA: újraküldés (…) — csak a tulaj külön döntésére”). */
export const RESEND_DECISION_HOLD_PREFIX = "TARTVA: újraküldés";
/** The same hold, ruled out for good by ADR-0551 (a reason after the dash); never released again. */
export const RESEND_DECISION_EXCLUDED_PREFIX = "TARTVA: újraküldés kizárva";

/**
 * Why a held resend may NOT get its second letter (ADR-0551, owner 2026-12-03 08:23: „Igen, kapjanak második
 * levelet, ha nincs kockázat”), or null. Measured from code, never by hand: a reply, an opt-out (any prospect of
 * the lead or the address itself), a Poe „elutasító / nem érintett” reply, the lead's „ne keressük” mark, a
 * bounced letter, the lead's one resend already used (ADR-0532), an order, or ANY visit to its mock after its
 * first letter (the owner's own unmarked copy excepted) — a visitor saw the letter, so it was no spam case.
 */
export async function resendDecisionExclusion(leadId: string): Promise<string | null> {
  const lead = await db.selectFrom("lead").select(["contact_block_at", "lifecycle_status", sql<string | null>`raw->>'email'`.as("email")]).where("id", "=", leadId).executeTakeFirst();
  if (!lead) return "a lead nem létezik";
  if (lead.contact_block_at) return "„ne keressük” jel";
  if (lead.lifecycle_status === "disqualified") return "kizárt lead";
  if (!lead.email) return "nincs e-mail-címe";
  if (await isEmailSuppressed(lead.email)) return "leiratkozott";
  const prospects = await db.selectFrom("prospect").select(["id", "status", "unsubscribed_at", "created_at"]).where("lead_id", "=", leadId).execute();
  if (prospects.some((p) => p.unsubscribed_at)) return "leiratkozott";
  if (prospects.some((p) => p.status === "order_intent" || p.status === "converted")) return "rendelés";
  const reply = await db.selectFrom("outreach_reply").select("id").where("lead_id", "=", leadId).executeTakeFirst();
  if (reply) return "válaszolt";
  const letters = await db.selectFrom("cold_mail_log").select(["sent_at", "bounced_at"]).where("lead_id", "=", leadId).orderBy("sent_at").execute();
  // A letter whose stamp requeueResend lifted BEFORE the log's backfill (live 12-03: all 84 Gmail-spam rows, 11-17/18) is in
  // no log row — its prospect still says `sent`, and was made when the letter went (the first letter's time, for the views).
  const sentProspects = prospects.filter((p) => p.status === "sent");
  if (!letters.length && !sentProspects.length) return "nincs kiküldött levele";
  if (letters.some((l) => l.bounced_at != null)) return "visszapattant";
  if (await leadResendUsed(leadId)) return "az egyszeri újraküldés már elment";
  const first = new Date(
    Math.min(
      ...letters.map((l) => new Date(l.sent_at as Date | string).getTime()),
      ...sentProspects.map((p) => new Date(p.created_at as unknown as Date | string).getTime()),
    ),
  );
  if (prospects.length) {
    const views = await db
      .selectFrom("mock_view")
      .select(["os", "browser", "referrer_host", "open_via", "started_at"])
      .where("prospect_id", "in", prospects.map((p) => p.id))
      .where((eb) => eb.or([eb("device", "is", null), eb("device", "<>", "bot")]))
      .execute();
    const seen = views.some((v) => {
      const at = new Date(v.started_at as unknown as Date | string);
      return at.getTime() >= first.getTime() && !ownCopySuspect({ ...v, started_at: at }, first);
    });
    if (seen) return "megnyitotta a tervet / a linkre kattintott";
  }
  return null;
}

/** The send's shared-PHONE holds (sharedPhoneHold): the old all-members hold (before ADR-0567) and the group's twins. */
export const SHARED_PHONE_HOLD_LIKES = ["e-mail sem ment: ez a telefonszám (%) egy másik szálláshoz is tartozik%", "e-mail sem ment: TARTVA iker: ez a telefonszám%", "e-mail sem ment: TARTVA: ezen a telefonszámon%"] as const;
/** How long a run may spend confirming releases with the send's own gate (~3.5 s each on prod — a whole-stock read). */
const SHARED_PHONE_CONFIRM_BUDGET_MS = 90_000;
/** The note of an owner-approved row put back on the send queue by releaseSharedPhoneHolds. */
export const SHARED_PHONE_REQUEUE_NOTE = "tulaj jóváhagyta (jóváhagyó lap) — újra a sorba: a közös telefonszám csoportjából ő kapja az egy megkeresést";

/**
 * ADR-0567 (coordinator 12-04, „csoportból egy” on a shared phone): a row the send held on its shared phone is judged again
 (one read of the stock for the batch, phoneHoldsFor): when the gate now lets it through (it is the group's one
 * outreach), an owner-approved plan goes back on the send queue, any other back to the chain (the owner's page); when it
 * is still held, its note is brought up to the current reason. 12-04: 14 owner-approved rows stood on shared numbers
 * because the old rule held EVERY member and asked for a manual Duplikátumok ruling.
 */
export async function releaseSharedPhoneHolds(): Promise<{ released: number; requeued: number; kept: number }> {
  const rows = await db
    .selectFrom("outreach_dispatch as d")
    .innerJoin("lead as l", "l.id", "d.lead_id")
    .select(["d.id", "d.lead_id", "d.artifact_id", "d.note", "l.name"])
    .where("d.status", "=", "held")
    .where((eb) => eb.or(SHARED_PHONE_HOLD_LIKES.map((l) => eb("d.note", "like", l))))
    .execute();
  if (!rows.length) return { released: 0, requeued: 0, kept: 0 };
  // ONE read of the stock for the whole batch (phoneHoldsFor — the page's view of the same gate), not a whole-table scan
  // per row: 12-04 916 rows stood on the old all-members hold.
  const holds = await phoneHoldsFor(rows.map((r) => ({ leadId: r.lead_id, name: r.name })), { wholeGroup: true });
  let released = 0;
  let requeued = 0;
  let kept = 0;
  const started = Date.now();
  for (const r of rows) {
    // The batch view picks the keeper among the held rows; a release is confirmed by the send's own gate (a handful a run —
    // one per group), so a row the send would hold again never bounces between the queue and the hold.
    // Confirmations only within SHARED_PHONE_CONFIRM_BUDGET_MS a run (each reads the whole stock): the rest wait.
    // 12-04: an unbounded confirmation per row ran the maintenance unit into its 600 s timeout every firing.
    let hold = holds.get(r.lead_id) ?? null;
    if (hold === null) {
      if (Date.now() - started > SHARED_PHONE_CONFIRM_BUDGET_MS) { kept++; continue; }
      hold = await sharedPhoneHold(r.lead_id);
    }
    if (hold && r.note === `e-mail sem ment: ${hold}`) { kept++; continue; }
    const ownerYes = hold === null && r.artifact_id ? (await ownerApprovalBlock(r.artifact_id)) === null : false;
    const set = hold
      ? { note: `e-mail sem ment: ${hold}`, last_attempt_at: new Date() }
      : ownerYes
        ? { ...(await gatedQueueSet(r.lead_id, SHARED_PHONE_REQUEUE_NOTE)), attempts: 0 }
        : { note: QA_WAIT_NOTE };
    if (!Object.keys(set).length) continue;
    const u = await db.updateTable("outreach_dispatch").set(set).where("id", "=", r.id).where("status", "=", "held").where("note", "=", r.note).executeTakeFirst();
    const n = Number(u.numUpdatedRows ?? 0);
    if (hold) kept += n;
    else if (ownerYes) requeued += n;
    else released += n;
  }
  return { released, requeued, kept };
}

/** The send-time photo rule's version refusals (sendBatch.ts) a row was held with before ADR-0562. */
export const PHOTO_VERSION_HOLD_LIKES = ["e-mail nem ment: a leadnek % saját képe van%újragenerálandó%", "e-mail nem ment: a mock a 2026-11-23-i generátor-javítás előtt készült%"] as const;
/** The note of a row put back on the send queue by releaseOwnerApprovedPhotoHolds. */
export const OWNER_YES_REQUEUE_NOTE = "tulaj jóváhagyta (jóváhagyó lap) — újra a sorba: a fotószabály verziója a tulaj Mehet-jét nem vétózza";

/**
 * ADR-0562 (coordinator 12-04): a row the send held on a photo-rule VERSION refusal (PHOTO_VERSION_HOLD_LIKES) whose plan
 * carries the owner's Mehet on THIS file goes back on the send queue — the send no longer vetoes it (sendBatch ownerYes).
 * A plan without the owner's yes on its current file stays held: the chain's refresh / re-plan is its way.
 */
export async function releaseOwnerApprovedPhotoHolds(): Promise<number> {
  const rows = await db
    .selectFrom("outreach_dispatch")
    .select(["id", "lead_id", "note", "artifact_id"])
    .where("status", "=", "held")
    .where("artifact_id", "is not", null)
    .where((eb) => eb.or(PHOTO_VERSION_HOLD_LIKES.map((l) => eb("note", "like", l))))
    .execute();
  let n = 0;
  for (const r of rows) {
    if ((await ownerApprovalBlock(r.artifact_id!)) !== null) continue;
    const u = await db
      .updateTable("outreach_dispatch")
      .set({ ...(await gatedQueueSet(r.lead_id, OWNER_YES_REQUEUE_NOTE)), attempts: 0 })
      .where("id", "=", r.id)
      .where("status", "=", "held")
      .where("note", "=", r.note)
      .executeTakeFirst();
    n += Number(u.numUpdatedRows ?? 0);
  }
  return n;
}

/**
 * ADR-0551: a resend held for the owner's decision is no longer parked. Ruled out (resendDecisionExclusion) → held for
 * good with the reason; otherwise it joins the chain as a FRESH offer (QA_WAIT_NOTE): plan refresh, contact proof,
 * contradiction, render gate, then the owner's page — it goes out only on his Mehet. Its prospect stamp was lifted
 * by requeueResend, so the send path takes it as a new letter, and cold_mail_log marks it `resend` (the lead had a
 * letter before), which also spends the lead's one resend (ADR-0532).
 */
export async function releaseResendDecisionHolds(): Promise<{ released: number; excluded: number }> {
  const rows = await db
    .selectFrom("outreach_dispatch")
    .select(["id", "lead_id"])
    .where("status", "=", "held")
    .where("note", "like", `${RESEND_DECISION_HOLD_PREFIX}%`)
    .select("note")
    .execute();
  let released = 0;
  let excluded = 0;
  for (const r of rows) {
    // An exclusion is MEASURED, so it is measured again: every real reason (a reply, an opt-out, a bounce, a visit, a used
    // resend) only ever stays true — a row leaves the exclusion only when the measure itself was wrong (12-03: the letters
    // the log never held counted as „no letter”).
    const why = await resendDecisionExclusion(r.lead_id);
    const note = why ? `${RESEND_DECISION_EXCLUDED_PREFIX} — ${why}` : QA_WAIT_NOTE;
    if (note === r.note) continue;
    const done = await db.transaction().execute(async (trx) => {
      const u = await trx
        .updateTable("outreach_dispatch")
        .set({ note })
        .where("id", "=", r.id)
        .where("status", "=", "held")
        .where("note", "=", r.note)
        .executeTakeFirst();
      if (!Number(u.numUpdatedRows ?? 0)) return false;
      // The letter the log never held is written into it now (source 'backfill', its prospect's address and time — as the
      // 0172 backfill did), so the coming letter is logged as the lead's resend and spends it (ADR-0532).
      if (!why) {
        const logged = await trx.selectFrom("cold_mail_log").select("id").where("lead_id", "=", r.lead_id).executeTakeFirst();
        const p = logged
          ? undefined
          : await trx
              .selectFrom("prospect")
              .select(["id", "contact_email", "created_at"])
              .where("lead_id", "=", r.lead_id)
              .where("status", "=", "sent")
              .orderBy("created_at")
              .executeTakeFirst();
        const key = p?.contact_email ? recipientKey(p.contact_email) : null;
        if (p && key) {
          await trx
            .insertInto("cold_mail_log")
            .values({ lead_id: r.lead_id, prospect_id: p.id, address_key: key, sent_at: p.created_at as unknown as Date, source: "backfill" } as never)
            .execute();
        }
      }
      return true;
    });
    if (!done) continue;
    if (why) excluded++;
    else released++;
  }
  return { released, excluded };
}

/** ADR-0555: the held note of a letter to a listed misspelt provider domain with no corroborated correction. */
export const TYPO_HOLD_PREFIX = "elírt e-mail-domain";

/**
 * Every address the lead is known by — its e-mails and the ACCEPTED ledger entries (a sighting on a portal or
 * aggregator page is no evidence: qualify.ownSiteSightingIsForeign) — the evidence a corrected typo needs (typoVerdict).
 */
export async function knownEmailsOf(leadId: string): Promise<string[]> {
  const l = await db.selectFrom("lead").select("raw").where("id", "=", leadId).executeTakeFirst();
  const raw = (typeof l?.raw === "string" ? JSON.parse(l.raw) : l?.raw) as QualifiedLead | undefined;
  if (!raw) return [];
  const contacts = ((raw as { contacts?: { kind?: string; value?: string; accepted?: boolean; source?: string | null; sourceUrl?: string | null }[] }).contacts ?? [])
    .filter((c) => c.kind === "email" && c.accepted && typeof c.value === "string" && !ownSiteSightingIsForeign(c))
    .map((c) => c.value!);
  return [...leadEmails(raw), ...contacts];
}

/** The twin hold's note (alreadyContacted → twinAlreadyContacted). */
export const TWIN_HOLD_PREFIX = "TARTVA iker:";

/**
 * ADR-0551 (twin re-measure, coordinator 2026-12-03): a „TARTVA iker” hold was measured ONCE, when the row was claimed,
 * and nothing measured it again — live on 12-03, 84 of the 98 rows held on „Tamás Apartmanház” had no twin any
 * more (a portal page's foreign addresses had been taken as that lead's own contacts). Every firing the hold is
 * measured again with the same rule; a row whose lead has no twin today goes back to the chain (QA_WAIT_NOTE): the
 * no-e-mail sweep (syncNoEmailHolds) parks it if it has no address, the chain's gates and the owner's Mehet decide
 * the rest, and the send path measures the twin once more at the claim.
 */
export async function releaseStaleTwinHolds(): Promise<{ released: number; kept: number }> {
  const rows = await db
    .selectFrom("outreach_dispatch as d")
    .innerJoin("lead as l", "l.id", "d.lead_id")
    // Only the fields twinAlreadyContacted reads — the whole raw of every held lead is not needed. Production 2026-12-31:
    // without the website and the town the same-site / name-in-town twin was never seen here, so a „TARTVA iker” row of
    // that kind went back to the page, was approved again and held again by the send on every tick (276× in a day).
    .select(["d.id", "d.lead_id", sql<QualifiedLead>`jsonb_build_object('email', l.raw->'email', 'otherEmails', l.raw->'otherEmails', 'phone', l.raw->'phone', 'contacts', l.raw->'contacts', 'country', l.raw->'country', 'website', l.raw->'website', 'city', l.raw->'city', 'contactEvidence', l.raw->'contactEvidence')`.as("raw")])
    .where("d.status", "=", "held")
    .where("d.note", "like", `${TWIN_HOLD_PREFIX}%`)
    .execute();
  let released = 0;
  let kept = 0;
  const contacted = rows.length ? await contactedLeads() : [];
  for (const r of rows) {
    const raw = (typeof r.raw === "string" ? JSON.parse(r.raw) : r.raw) as QualifiedLead;
    if (await twinAlreadyContacted(r.lead_id, raw, db, contacted)) { kept++; continue; }
    const u = await db
      .updateTable("outreach_dispatch")
      .set({ note: QA_WAIT_NOTE })
      .where("id", "=", r.id)
      .where("status", "=", "held")
      .where("note", "like", `${TWIN_HOLD_PREFIX}%`)
      .executeTakeFirst();
    released += Number(u.numUpdatedRows ?? 0);
  }
  return { released, kept };
}

/**
 * Coordinator rule 2026-10-27 (Relax Balaton, PENNY): a plan whose rendered page has no rooms
 * module never goes out — as the main plan the row is held, as a second plan it is skipped.
 * A missing or unreadable file counts as no rooms module.
 */
export async function planHasRooms(mockPath: string | null | undefined): Promise<boolean> {
  if (!mockPath) return false;
  try {
    const html = await readFile(path.resolve(process.cwd(), mockPath), "utf8");
    return html.includes('data-cit-module="rooms"');
  } catch {
    return false;
  }
}

/**
 * THE OWNER'S YES COVERS THE ADDRESS IT WAS GIVEN FOR (coordinator 2026-12-06: Apartmani Marić — the HR prover cleared a
 * wrong address after the owner's Mehet, the row stayed approved). A queued row whose plan's approval stamp names another
 * address than the lead's today leaves the approved queue: a new address → back on the owner's page (a new Mehet), no
 * address → the no-address hold. The send path refuses the same (ownerApprovalBlock), this only moves the row where it
 * belongs. Stamps before 12-06 carry no address and are judged on the file only.
 */
export async function recallAddressChangedApprovals(): Promise<{ toPage: number; noAddress: number }> {
  const rows = await db
    .selectFrom("outreach_dispatch as d")
    .innerJoin("lead as l", "l.id", "d.lead_id")
    .innerJoin("mock_artifact as a", "a.id", "d.artifact_id")
    .select(["d.id", sql<string>`lower(btrim(coalesce(l.raw->>'email', '')))`.as("email")])
    .where("d.status", "=", "queued")
    .where(OWNER_ADDRESS_CHANGED_SQL)
    .execute();
  let toPage = 0;
  let noAddress = 0;
  for (const r of rows) {
    const note = r.email ? APPROVAL_PENDING_NOTE : NO_EMAIL_HOLD_NOTE;
    const u = await db.updateTable("outreach_dispatch").set({ status: "held", note }).where("id", "=", r.id).where("status", "=", "queued").executeTakeFirst();
    const n = Number(u.numUpdatedRows ?? 0);
    if (r.email) toPage += n;
    else noAddress += n;
  }
  return { toPage, noAddress };
}
