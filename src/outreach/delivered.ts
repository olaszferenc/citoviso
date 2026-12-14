// DELIVERED OUTREACH — the ONE definition every counter uses (owner 2026-11-30: „csak az minősüljön
// valós megkeresésnek, ahol nem tudunk arról, hogy nem kapta meg … ha visszapattan … vagy a
// Websupport levélszűrője spamnek minősít, akkor az ne kalkulálódjon bele”; earlier: „Ne vegyük már
// kiküldöttnek a kézbesítetlen feneket!”).
//
// An outreach letter counts as sent only when we sent it AND know of no delivery failure for it
// (a hard bounce, the sender-side spam refusal 554 5.7.1, any 5.x.x DSN). The failed ones may be
// shown on a line of their own („nem kézbesült: N”), never in a rate's denominator.
//
// Where the failure is recorded (no bounce table — the DSN collector reads the cold mailbox and the
// server acts at once, src/outreach/bounceResend.ts):
//   · since 2026-11-30 (afternoon): the failed send is TAKEN BACK — prospect.email_sent_at → NULL
//     (prospect.sent_at too when it was the only touch) and the dispatch row leaves 'sent'
//     ('queued' + „ÚJRAKÜLDÉS (nem kézbesült…” for a resend, 'held' + „VISSZAPATTANT …” without
//     another address). Every counter on email_sent_at / status='sent' drops it by itself.
//   · before that (the 2026-11-30 morning: 57 letters refused by the outbound spam filter): the
//     row stayed 'sent' with email_sent_at set and only its note says „VISSZAPATTANT …”. That is
//     the retroactive half below — read from the existing note, no DB write.
// A later successful resend stamps a fresh email_sent_at, puts the row back to 'sent' and its note
// no longer starts with the bounce prefix, so it counts again.
import { sql, type RawBuilder } from "kysely";

/** The dispatch note prefix of a failed send (= bounceResend.ts BOUNCE_NOTE_PREFIX; the self-test pins it). */
export const UNDELIVERED_NOTE_PREFIX = "VISSZAPATTANT";
/** The note of a row re-queued because its letter did not arrive (bounceResend.ts → requeueResend reason „nem kézbesült: …”). */
export const UNDELIVERED_RESEND_NOTE_PREFIX = "ÚJRAKÜLDÉS (nem kézbesült";
/** ADR-0555: a letter refused for our provider's IP, waiting for its daily retry (= bounceResend.ts LISTING_WAIT_PREFIX). */
export const UNDELIVERED_LISTING_NOTE_PREFIX = "VÁR (IP-tiltólista)";

type DispatchStatus = "queued" | "sending" | "sent" | "held" | "skipped" | "cancelled";

/** A dispatch row's delivery outcome: delivered = sent with no known failure. */
export function dispatchOutcome(status: DispatchStatus | string, note: string | null | undefined): "delivered" | "undelivered" | "open" {
  const n = note ?? "";
  if (n.startsWith(UNDELIVERED_NOTE_PREFIX)) return "undelivered";
  if (status === "sent") return "delivered";
  if (n.startsWith(UNDELIVERED_RESEND_NOTE_PREFIX) || n.startsWith(UNDELIVERED_LISTING_NOTE_PREFIX)) return "undelivered";
  return "open";
}

/** One prospect's e-mail: delivered when stamped and its dispatch row carries no failure note. */
export function isEmailDelivered(p: { emailSentAt: unknown; dispatchStatus?: string | null; dispatchNote?: string | null }): boolean {
  if (p.emailSentAt == null) return false;
  return !(p.dispatchStatus === "sent" && (p.dispatchNote ?? "").startsWith(UNDELIVERED_NOTE_PREFIX));
}

/**
 * One prospect's first touch (prospect.sent_at, any channel — the funnel base, ADR-0082): it
 * stands unless its only channel was an e-mail that did not arrive.
 */
export function isTouchDelivered(p: {
  sentAt: unknown;
  emailSentAt: unknown;
  smsSentAt: unknown;
  mmsSentAt: unknown;
  dispatchStatus?: string | null;
  dispatchNote?: string | null;
}): boolean {
  if (p.sentAt == null) return false;
  const emailFailed = p.emailSentAt != null && !isEmailDelivered(p);
  return !(emailFailed && p.smsSentAt == null && p.mmsSentAt == null);
}

const LIKE_UNDELIVERED = `${UNDELIVERED_NOTE_PREFIX}%`;
const LIKE_UNDELIVERED_RESEND = `${UNDELIVERED_RESEND_NOTE_PREFIX}%`;

/**
 * SQL: the prospect (alias `p`) has a 'sent' dispatch row noted as not delivered (the retroactive half).
 *
 * UNCORRELATED on purpose (2026-12-14, the „Országok” lap stood ~20 s): the correlated form
 * `exists (… where prospect_id = p.id or (prospect_id is null and lead_id = p.lead_id) …)` has no index
 * to use for the OR, so Postgres re-read the whole outreach_dispatch table once PER PROSPECT — measured in
 * production 3.9 s for one count over 6.5k prospects × 12k dispatch rows, and every sent-count on the
 * console (dashboard, country lap, reports) paid it. As two `in (…)` sets each subquery runs ONCE and is
 * hashed: the same count took 6 ms, same result. coalesce: a NULL lead_id answers false, like the old form.
 */
export function emailBouncedSql(p = "p"): RawBuilder<boolean> {
  const a = sql.ref(p);
  return sql<boolean>`coalesce(
    ${a}.id in (select dlv_d.prospect_id from outreach_dispatch dlv_d
      where dlv_d.prospect_id is not null and dlv_d.status = 'sent' and dlv_d.note like ${LIKE_UNDELIVERED})
    or ${a}.lead_id in (select dlv_d.lead_id from outreach_dispatch dlv_d
      where dlv_d.prospect_id is null and dlv_d.lead_id is not null and dlv_d.status = 'sent' and dlv_d.note like ${LIKE_UNDELIVERED}),
    false)`;
}

/** SQL: the prospect's (alias `p`) e-mail counts as sent — stamped and not known to have failed. */
export function emailDeliveredSql(p = "p"): RawBuilder<boolean> {
  return sql<boolean>`(${sql.ref(`${p}.email_sent_at`)} is not null and not ${emailBouncedSql(p)})`;
}

/** SQL: the prospect's (alias `p`) e-mail was sent but is known not to have arrived (the separate line). */
export function emailUndeliveredSql(p = "p"): RawBuilder<boolean> {
  return sql<boolean>`(${sql.ref(`${p}.email_sent_at`)} is not null and ${emailBouncedSql(p)})`;
}

/** SQL: the prospect's (alias `p`) first touch counts — sent_at stands unless its only channel was a failed e-mail. */
export function touchDeliveredSql(p = "p"): RawBuilder<boolean> {
  const c = (f: string) => sql.ref(`${p}.${f}`);
  return sql<boolean>`(${c("sent_at")} is not null and not (
    ${c("email_sent_at")} is not null and ${emailBouncedSql(p)}
    and ${c("sms_sent_at")} is null and ${c("mms_sent_at")} is null
  ))`;
}

/** SQL: a dispatch row (alias `d`) counts as a sent outreach. */
export function dispatchDeliveredSql(d = "d"): RawBuilder<boolean> {
  return sql<boolean>`(${sql.ref(`${d}.status`)} = 'sent' and coalesce(${sql.ref(`${d}.note`)}, '') not like ${LIKE_UNDELIVERED})`;
}

/** SQL: a dispatch row (alias `d`) whose letter went out and is known not to have arrived (any later state but a successful resend). */
export function dispatchUndeliveredSql(d = "d"): RawBuilder<boolean> {
  const note = sql`coalesce(${sql.ref(`${d}.note`)}, '')`;
  return sql<boolean>`(${note} like ${LIKE_UNDELIVERED} or (${sql.ref(`${d}.status`)} <> 'sent' and ${note} like ${LIKE_UNDELIVERED_RESEND}))`;
}

/**
 * A loaded prospect row with its e-mail failure flag (`email_bounced`, from emailBouncedSql) →
 * the row as the counters must see it: the failed e-mail is no e-mail (email_sent_at null), and
 * a row whose only touch was that e-mail is no outreach at all (null — drop it).
 */
export function withoutUndeliveredEmail<T extends { email_sent_at: unknown; sms_sent_at: unknown; mms_sent_at: unknown; email_bounced?: boolean | null }>(r: T): T | null {
  if (!r.email_bounced || r.email_sent_at == null) return r;
  if (r.sms_sent_at == null && r.mms_sent_at == null) return null;
  return { ...r, email_sent_at: null };
}

/**
 * SQL: one experiment letter (outreach_send_variant alias `sv`, its prospect alias `p`) counts —
 * the prospect's e-mail is delivered and no later letter of the same dimension replaced this one
 * (a resend happens only because the earlier letter did not arrive: bounceResend.ts, requeueResend).
 */
export function variantSendDeliveredSql(sv = "sv", p = "p"): RawBuilder<boolean> {
  const s = (f: string) => sql.ref(`${sv}.${f}`);
  return sql<boolean>`(${emailDeliveredSql(p)} and not exists (
    select 1 from outreach_send_variant dlv_sv
    where dlv_sv.prospect_id = ${s("prospect_id")} and dlv_sv.dimension = ${s("dimension")} and dlv_sv.sent_at > ${s("sent_at")}
  ))`;
}
