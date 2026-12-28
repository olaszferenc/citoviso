// Answering a reply from the dashboard (ADR-0340; approved plan
// assets/design-refs/console/valaszok-valasz/, variant A).
//
//   ① Poe (the copy curator, ADR-0326) leaves a SUGGESTION on the reply through a plain
//     console form with the `poe` account — no back-door API, no "AI" button.
//   ② The OPERATOR sends it (never a colleague, ADR-0325), on the channel the reply came
//     in: SMS to the sender's number, e-mail to the sender's address in the same thread
//     (In-Reply-To / References = the incoming Message-ID, already stored in source_key).
//   ③ The owner's mock window (weekday 8–16, ADR-0334) holds for the answer too (owner,
//     2026-10-08): outside it the send is 'scheduled' for the next window start and goes
//     out on the first settle after it. ADR-0455: the window is read in the LEAD's zone,
//     on the LEAD's country's working days (country.public_holidays) — HU = Budapest, no
//     holidays, exactly as before.
//   ④ Success marks the reply answered by the sending operator; a failure leaves it open.
//
// SMS states: sendSms() with SMS_PROVIDER=queue (prod) only enqueues into sms_outbox, the
// dev relay drives the modem lane and acks 'sent' only when gammu confirms every part
// (ADR-0332) — so the answer stays 'queued' until that row settles. With 'gammu' / 'mock'
// (dev) the inject IS the send. settleReplySends() runs on every replies read and on every
// collector ingest (once a minute), so the scheduled ones leave without a new timer.
//
// ADR-0430: a Viber / WhatsApp reply is answered on that messenger. Its send is only marked
// 'queued' here; the Debian box's messenger watcher (scripts/messenger-watch.mts) pulls it,
// types it into the chat on the S10 and acks it (src/mms/messenger.ts → settleMessengerAnswer).
//
// 0167 (owner 2026-11-30, plan valasz-visszaforditas A: „Csak a saját nyelvemen írok választ.”):
// in a conversation whose language differs from the operator's console language, the operator
// writes in their own language. Poe's draft unchanged (its original, or Bábel's translation of it
// into the console language) goes out as Poe wrote it, in the lead's language. Any other text is
// stored 'translating' (body '' — nothing can leave from it): Bábel gets a ticket, lays the
// lead-language text down (layAnswerTranslation), and the send moves on to the window like any
// other — no second approval. The code translates nothing (ADR-0412).

import { sql } from "kysely";
import { db } from "../db/client.js";
import { config } from "../config.js";
import { getEmailSender, type EmailMessage } from "../email/sender.js";
import { esc, mailPara, platformMail } from "../email/platformLayout.js";
import { bareMailbox, isColdDomainMailbox } from "../outreach/countryMailbox.js";
import { sendSms } from "../sms/sender.js";
import { hostBrandImages } from "../email/hostedBrandImages.js";
import { NEVER_COLD_DOMAIN, warmReplyBoxes } from "../outreach/warmSender.js";
import { warmLinkHost } from "../outreach/letterArm.js";
import { countryConfig, countryOfLead } from "../country.js";
import { answerWindowOpenIn, nextAnswerWindowStartIn, type ClockRules } from "../crm/countryClock.js";
import { loadTranslations, sourceHash, translationOf } from "./translation.js";

export { SMS_MAX_PARTS, SMS_SIGNATURE, answerTextError, incomingMessageId, nextWindowStart, replySubject, smsParts } from "./answerRules.js";
import { MAX_SUBJECT, MAX_TEXT, answerTextError, incomingMessageId, replySubject, smsParts } from "./answerRules.js";
const MAX_BASIS = 8;

const clean = (s: unknown, n: number): string => (typeof s === "string" ? s.replace(/\r\n/g, "\n").trim().slice(0, n) : "");

/** Poe's suggestion (the form on the dashboard). Returns the error, or null when stored. */
export async function saveSuggestion(
  replyId: string,
  input: { readonly text: string; readonly subject?: string; readonly basis?: string },
  by: string,
): Promise<string | null> {
  const row = await db.selectFrom("outreach_reply").select(["channel"]).where("id", "=", replyId).executeTakeFirst();
  if (!row) return "Nincs ilyen válasz.";
  const text = clean(input.text, MAX_TEXT);
  const err = answerTextError(row.channel, text);
  if (err) return err;
  const basis = clean(input.basis, 2000)
    .split(/\n|;/)
    .map((b) => b.trim())
    .filter(Boolean)
    .slice(0, MAX_BASIS)
    .map((b) => b.slice(0, 160));
  await db
    .updateTable("outreach_reply")
    .set({
      suggestion_text: text,
      suggestion_subject: row.channel === "email" ? clean(input.subject, MAX_SUBJECT) || null : null,
      suggestion_by: by.slice(0, 200),
      suggestion_at: sql`now()`,
      suggestion_basis: basis,
      updated_at: sql`now()`,
    })
    .where("id", "=", replyId)
    .execute();
  return null;
}

export interface SendOutcome {
  readonly ok: boolean;
  readonly status: "translating" | "scheduled" | "queued" | "sent" | "failed";
  readonly message: string;
  readonly scheduledFor?: Date;
}

/** Mark the reply answered by the operator who sent it (never over an existing mark), and
 *  retire the suggestion it used: after a „Visszavonás” the same text must not stand there
 *  again behind a one-tap „Elküldöm” — the sent bubble keeps what went out. */
async function markAnsweredBySend(replyId: string, by: string): Promise<void> {
  await db
    .updateTable("outreach_reply")
    .set({ answered_at: sql`now()`, answered_by: by.slice(0, 200), updated_at: sql`now()` })
    .where("id", "=", replyId)
    .where("answered_at", "is", null)
    .execute();
  await db
    .updateTable("outreach_reply")
    .set({ suggestion_text: null, suggestion_subject: null, suggestion_by: null, suggestion_at: null, suggestion_basis: [], updated_at: sql`now()` })
    .where("id", "=", replyId)
    .execute();
}

/**
 * The mailbox an e-mail answer leaves from (ADR-0529): the reply's own mailbox when it is one of the cold
 * domain's (the lane's box or a country's — current or of an earlier name); null = the platform mailbox.
 */
export function answerMailbox(replyMailbox: string | null | undefined): string | null {
  const a = bareMailbox(replyMailbox);
  return a && isColdDomainMailbox(a) ? a : null;
}

/**
 * The WARM-UP box an e-mail answer leaves from (brief torles-keres-gomb, measured 2026-12-28 on prod): a reply that came to
 * a warm-up box (ajanlat@citoviso.hu / .eu, warmSender.ts) is answered from that box over its own login — not from the
 * neutral platform box, and never from the getcitoviso.com lane (switched off). The box counts when it is in today's
 * warm plan OR the lead's own cold letter left from it (cold_mail_log.sender_box) — a plan switched off later does not
 * move the conversation to another domain. Never a citoviso.com box (the platform's own domain). null = not a warm box.
 */
export async function warmAnswerBox(replyMailbox: string | null | undefined, leadId: string): Promise<string | null> {
  const a = bareMailbox(replyMailbox);
  if (!a || isColdDomainMailbox(a)) return null;
  const domain = a.split("@")[1] ?? "";
  if (!domain || domain === NEVER_COLD_DOMAIN || domain.endsWith(`.${NEVER_COLD_DOMAIN}`)) return null;
  if ((await warmReplyBoxes()).includes(a)) return a;
  const sent = await db
    .selectFrom("cold_mail_log")
    .select("lead_id")
    .where("lead_id", "=", leadId)
    .where(sql<string>`lower(sender_box)`, "=", a)
    .executeTakeFirst();
  return sent ? a : null;
}

/** Put one stored send on the wire. Updates its row; returns the new status. */
async function transmit(sendId: string): Promise<SendOutcome> {
  const s = await db
    .selectFrom("outreach_reply_send as s")
    .innerJoin("outreach_reply as r", "r.id", "s.reply_id")
    .select(["s.id", "s.reply_id", "s.channel", "s.to_addr", "s.subject", "s.body", "s.sent_by", "r.source_key", "r.mailbox", "r.lead_id"])
    .where("s.id", "=", sendId)
    .executeTakeFirst();
  if (!s) return { ok: false, status: "failed", message: "Nincs ilyen küldés." };
  const fail = async (error: string): Promise<SendOutcome> => {
    await db
      .updateTable("outreach_reply_send")
      .set({ status: "failed", error: error.slice(0, 500), updated_at: sql`now()` })
      .where("id", "=", s.id)
      .execute();
    return { ok: false, status: "failed", message: `Nem ment ki: ${error}` };
  };
  if (s.channel === "viber" || s.channel === "whatsapp") {
    await db
      .updateTable("outreach_reply_send")
      .set({ status: "queued", updated_at: sql`now()` })
      .where("id", "=", s.id)
      .execute();
    return { ok: true, status: "queued", message: "Sorban — az S10 küldi ki a csevegésbe." };
  }
  if (s.channel === "sms") {
    const r = await sendSms({ to: s.to_addr, text: s.body });
    if (r.provider === "blocked") return fail("a modem nem fogadta");
    if (r.provider === "queue") {
      await db
        .updateTable("outreach_reply_send")
        .set({ status: "queued", sms_outbox_id: r.id, updated_at: sql`now()` })
        .where("id", "=", s.id)
        .execute();
      return { ok: true, status: "queued", message: "Sorban — a modem-sáv viszi ki." };
    }
    await db
      .updateTable("outreach_reply_send")
      .set({ status: "sent", sent_at: sql`now()`, updated_at: sql`now()` })
      .where("id", "=", s.id)
      .execute();
    await markAnsweredBySend(s.reply_id, s.sent_by);
    return { ok: true, status: "sent", message: "Kiment." };
  }
  const inReplyTo = incomingMessageId(s.source_key);
  try {
    // ADR-0529 (owner 2026-11-30): the answer leaves from the mailbox the reply came to — a cold-domain box
    // (the country's own or the lane's) sends on the cold lane; anything else from the neutral platform box.
    const box = answerMailbox(s.mailbox);
    // A reply that came to a warm-up box is answered from that box (its login, its domain's DKIM, its pictures).
    const warm = box ? null : await warmAnswerBox(s.mailbox, s.lead_id);
    const mail = answerMail({ to: s.to_addr, subject: s.subject || replySubject(""), body: s.body });
    const out = warm
      ? hostBrandImages(
          { ...mail, lane: "cold" as const, senderBox: warm, fromAddress: warm, fromName: "Citoviso", country: await countryOfLead(s.lead_id) },
          warmLinkHost(warm),
        )
      : { ...mail, ...(box ? { lane: "cold" as const, fromAddress: box, fromName: "Citoviso" } : {}) };
    const r = await getEmailSender().send({
      ...out,
      headers: inReplyTo ? { "In-Reply-To": inReplyTo, References: inReplyTo } : undefined,
    });
    if (r.provider === "blocked") return fail("foglalt teszt-címre nem megy levél");
    await db
      .updateTable("outreach_reply_send")
      .set({ status: "sent", sent_at: sql`now()`, message_id: r.id.slice(0, 500), updated_at: sql`now()` })
      .where("id", "=", s.id)
      .execute();
    await markAnsweredBySend(s.reply_id, s.sent_by);
    return { ok: true, status: "sent", message: "Kiment." };
  } catch (err) {
    return fail(`a levélszerver elutasította (${(err as Error).message.slice(0, 160)})`);
  }
}

/**
 * THE ANSWER IN THE BRAND FRAME (owner 12-08, Leander: „a szokásos keret mehet”; memory „minden levél arculati keretben”):
 * the operator's text, paragraph by paragraph, in the platform frame (logo, company footer), no H1, no login line (a lead
 * has no login yet). Links in the text are clickable. The plain text is the operator's text as written. Pure.
 */
export function answerMail(input: { readonly to: string; readonly subject: string; readonly body: string; readonly lang?: string | null }): EmailMessage {
  const linkify = (h: string): string => h.replace(/https?:\/\/[^\s<>"]+[^\s<>".,;:!?)]/g, (u) => `<a href="${u}">${u}</a>`);
  const paras = input.body.replace(/\r\n/g, "\n").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  return platformMail({
    to: input.to,
    subject: input.subject,
    text: input.body,
    lang: input.lang ?? undefined,
    heading: "",
    ownerLogin: false,
    blocks: paras.map((p) => mailPara(linkify(esc(p)).replace(/\n/g, "<br>"))),
  });
}

/**
 * The operator's „Elküldöm”. The recipient is ALWAYS the reply's own sender on the
 * reply's own channel — the form cannot redirect it. Inside the window it goes now;
 * outside it is stored 'scheduled' for the next window start.
 */
export async function sendAnswer(
  replyId: string,
  input: { readonly text: string; readonly subject?: string },
  by: string,
  now: Date = new Date(),
  /** The operator's console language (0167): a conversation in another language is translated back. */
  opLang: string | null = null,
): Promise<SendOutcome> {
  const r = await db
    .selectFrom("outreach_reply")
    .select(["id", "channel", "sender", "subject", "ours_subject", "lead_id", "lang", "suggestion_text", "suggestion_subject", "suggestion_by", "suggestion_basis"])
    .where("id", "=", replyId)
    .executeTakeFirst();
  if (!r) return { ok: false, status: "failed", message: "Nincs ilyen válasz." };
  // ⛔ A rejecter / „not concerned” replier gets nothing more — not even an answer (ADR-0421).
  const { leadContactBlock } = await import("../console/partnerMessages.js");
  const blocked = await leadContactBlock(r.lead_id);
  // The one exception (brief torles-keres-gomb, 2026-12-28): the written confirmation of a „Törlés-kérés” done from THIS
  // reply — one answer, and only until it was created (erasureConfirmOpen). Nothing else ever passes the block.
  if (blocked && !(await (await import("./erasure.js")).erasureConfirmOpen(r.id))) return { ok: false, status: "failed", message: blocked };
  const busy = await db
    .selectFrom("outreach_reply_send")
    .select("id")
    .where("reply_id", "=", replyId)
    .where("status", "in", ["translating", "scheduled", "queued"])
    .executeTakeFirst();
  if (busy) return { ok: false, status: "failed", message: "Erre a válaszra már vár egy küldés a sorban." };
  let text = clean(input.text, MAX_TEXT);
  const err = answerTextError(r.channel, text);
  if (err) return { ok: false, status: "failed", message: err };
  // 0167: what the operator's text means in a conversation in another language.
  const source = await answerSource(r, text, opLang);
  if (source.kind === "translate") {
    const subjectT = r.channel === "email" ? clean(input.subject, MAX_SUBJECT) || replySubject(r.subject ?? r.ours_subject) : null;
    await db
      .insertInto("outreach_reply_send")
      .values({
        reply_id: r.id,
        channel: r.channel,
        to_addr: r.sender,
        subject: subjectT,
        body: "",
        status: "translating",
        scheduled_for: null,
        sent_by: by.slice(0, 200),
        parts: null,
        source_text: text,
        source_lang: opLang,
        suggestion_text: r.suggestion_text,
        suggestion_subject: r.suggestion_subject,
        suggestion_by: r.suggestion_by,
        suggestion_basis: r.suggestion_basis ?? [],
      })
      .execute();
    return { ok: true, status: "translating", message: "Bábel lefordítja — utána magától kimegy." };
  }
  text = source.text;
  const subject = r.channel === "email" ? clean(input.subject, MAX_SUBJECT) || replySubject(r.subject ?? r.ours_subject) : null;
  // ADR-0455: the window is the LEAD's — its zone, its weekdays, its public holidays. A lead
  // whose country has no row gets no answer scheduled (ADR-0437 ③: fail closed, no HU clock).
  const clock = await leadClock(r.lead_id);
  if (!clock) return { ok: false, status: "failed", message: "A lead országa nincs az ország-rétegben — a válasz nem ütemezhető." };
  const open = answerWindowOpenIn(now, clock);
  const when = open ? null : nextAnswerWindowStartIn(now, clock);
  const row = await db
    .insertInto("outreach_reply_send")
    .values({
      reply_id: r.id,
      channel: r.channel,
      to_addr: r.sender,
      subject,
      body: text,
      status: "scheduled",
      scheduled_for: when ?? now,
      sent_by: by.slice(0, 200),
      parts: r.channel === "sms" ? smsParts(text) : null,
      // 0167: only when a translation is reused — a plain send writes the same row as before the migration.
      ...(source.kind === "translated" ? { source_text: source.sourceText, source_lang: source.sourceLang } : {}),
      // 0162 (owner 2026-11-28): Poe's suggestion travels with the send — the reply's own copy is
      // retired once it goes out, and Poe learns from „what he proposed → what actually went out”.
      suggestion_text: r.suggestion_text,
      suggestion_subject: r.suggestion_subject,
      suggestion_by: r.suggestion_by,
      suggestion_basis: r.suggestion_basis ?? [],
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  if (!open) return { ok: true, status: "scheduled", message: "Sorba állítva — a küldés-ablak nyitásakor megy ki.", scheduledFor: when! };
  return transmit(row.id);
}

/**
 * 0167: what goes out for the operator's text. Same language / unknown language → the text itself.
 * In another language: Poe's draft unchanged (the original or Bábel's translation of it into the
 * console language) → Poe's original; the exact text of an earlier send Bábel already translated
 * (a resend after a failure) → that translation; anything else → Bábel translates it first.
 */
type AnswerSource =
  | { readonly kind: "as-is"; readonly text: string }
  | { readonly kind: "translated"; readonly text: string; readonly sourceText: string; readonly sourceLang: string | null }
  | { readonly kind: "translate" };

async function answerSource(
  r: { readonly id: string; readonly lang: string | null; readonly suggestion_text: string | null },
  text: string,
  opLang: string | null,
): Promise<AnswerSource> {
  const target = (opLang ?? "").toLowerCase();
  if (!target || !r.lang || r.lang === target) return { kind: "as-is", text };
  const same = (a: string | null | undefined) => !!a && a.trim() === text.trim();
  if (r.suggestion_text) {
    if (same(r.suggestion_text)) return { kind: "as-is", text: r.suggestion_text };
    const tr = translationOf((await loadTranslations([r.id])).get(r.id)?.suggestion, r.suggestion_text, r.lang, target);
    if (tr && same(tr.text)) return { kind: "as-is", text: r.suggestion_text };
  }
  const earlier = await db
    .selectFrom("outreach_reply_send")
    .select(["body", "source_text", "source_lang"])
    .where("reply_id", "=", r.id)
    .where("source_text", "is not", null)
    .where("body", "!=", "")
    .orderBy("created_at", "desc")
    .execute();
  const hit = earlier.find((e) => same(e.source_text) || same(e.body));
  if (hit) return { kind: "translated", text: hit.body, sourceText: hit.source_text!, sourceLang: hit.source_lang };
  return { kind: "translate" };
}

/**
 * Bábel lays the lead-language text of a 'translating' answer down (0167). Refuses (the reason,
 * in Hungarian — operator-facing toast) a wrong language, a stale fingerprint (the operator took
 * the text back), an empty or too long text; a good one goes on like any send: inside the lead's
 * window now, outside it at the next opening. No second approval (owner 2026-11-30).
 */
export async function layAnswerTranslation(
  replyId: string,
  input: { readonly lang: string; readonly hash: string; readonly text: string },
  now: Date = new Date(),
): Promise<string | null> {
  const s = await db
    .selectFrom("outreach_reply_send as s")
    .innerJoin("outreach_reply as r", "r.id", "s.reply_id")
    .select(["s.id", "s.channel", "s.source_text", "r.lang", "r.lead_id"])
    .where("s.reply_id", "=", replyId)
    .where("s.status", "=", "translating")
    .executeTakeFirst();
  if (!s || !s.source_text) return "erre a válaszra nem vár fordítás";
  if (!s.lang || input.lang.trim().toLowerCase() !== s.lang) return "a válasz a beszélgetés nyelvére fordítandó";
  if (input.hash.trim() !== sourceHash(s.source_text)) return "a forrás-szöveg közben megváltozott";
  const text = clean(input.text, MAX_TEXT);
  const err = answerTextError(s.channel, text);
  if (err) return err;
  const clock = await leadClock(s.lead_id);
  if (!clock) return "A lead országa nincs az ország-rétegben — a válasz nem ütemezhető.";
  const when = answerWindowOpenIn(now, clock) ? now : nextAnswerWindowStartIn(now, clock);
  const u = await db
    .updateTable("outreach_reply_send")
    .set({ body: text, parts: s.channel === "sms" ? smsParts(text) : null, status: "scheduled", scheduled_for: when, updated_at: sql`now()` })
    .where("id", "=", s.id)
    .where("status", "=", "translating")
    .executeTakeFirst();
  if (Number(u.numUpdatedRows ?? 0) === 0) return "erre a válaszra nem vár fordítás";
  await settleReplySends(now);
  return null;
}

/** The operator takes a 'translating' answer back before Bábel is done (0167) — it stays as a failed send with its text. */
export async function cancelAnswerTranslation(replyId: string): Promise<boolean> {
  const u = await db
    .updateTable("outreach_reply_send")
    .set({ status: "failed", error: "visszavonva, fordítás előtt", updated_at: sql`now()` })
    .where("reply_id", "=", replyId)
    .where("status", "=", "translating")
    .executeTakeFirst();
  return Number(u.numUpdatedRows ?? 0) > 0;
}

let settling: Promise<void> | null = null;

/** The clock rules of a lead's country (zone + public holidays); null = no country row. */
export async function leadClock(leadId: string): Promise<ClockRules | null> {
  const cfg = await countryConfig(await countryOfLead(leadId));
  return cfg ? { timeZone: cfg.timeZone, publicHolidays: cfg.publicHolidays } : null;
}

/**
 * Move the pending sends on: scheduled ones whose window opened go out; queued SMS
 * follow their sms_outbox row ('sent' → answered; 'failed' → failed). Single-flight —
 * a page load and an ingest arriving together never send one row twice.
 */
/** The messenger watcher's ack of one queued Viber/WhatsApp answer (ADR-0430). */
export async function settleMessengerAnswer(sendId: string, ok: boolean, error?: string): Promise<void> {
  const s = await db
    .selectFrom("outreach_reply_send")
    .select(["id", "reply_id", "sent_by", "status", "channel"])
    .where("id", "=", sendId)
    .executeTakeFirst();
  if (!s || s.status !== "queued" || (s.channel !== "viber" && s.channel !== "whatsapp")) return;
  if (ok) {
    await db
      .updateTable("outreach_reply_send")
      .set({ status: "sent", sent_at: sql`now()`, updated_at: sql`now()` })
      .where("id", "=", s.id)
      .execute();
    await markAnsweredBySend(s.reply_id, s.sent_by);
    return;
  }
  await db
    .updateTable("outreach_reply_send")
    .set({ status: "failed", error: (error ?? "az S10 nem küldte ki").slice(0, 500), updated_at: sql`now()` })
    .where("id", "=", s.id)
    .execute();
}

export function settleReplySends(now: Date = new Date()): Promise<void> {
  if (settling) return settling;
  settling = (async () => {
    {
      const due = await db
        .selectFrom("outreach_reply_send as s")
        .innerJoin("outreach_reply as r", "r.id", "s.reply_id")
        .select(["s.id as id", "r.lead_id as lead_id"])
        .where("s.status", "=", "scheduled")
        .where("s.scheduled_for", "<=", now)
        .orderBy("s.created_at")
        .execute();
      const clocks = new Map<string, ClockRules | null>();
      for (const d of due) {
        // Each send waits for ITS lead's window (zone + holidays); no row → it stays scheduled.
        if (!clocks.has(d.lead_id)) clocks.set(d.lead_id, await leadClock(d.lead_id));
        const clock = clocks.get(d.lead_id);
        if (!clock || !answerWindowOpenIn(now, clock)) continue;
        // Claim first: only the call that flips it to 'queued' transmits.
        const c = await db
          .updateTable("outreach_reply_send")
          .set({ status: "queued", updated_at: sql`now()` })
          .where("id", "=", d.id)
          .where("status", "=", "scheduled")
          .executeTakeFirst();
        if (Number(c.numUpdatedRows ?? 0) > 0) await transmit(d.id);
      }
    }
    const queued = await db
      .selectFrom("outreach_reply_send as s")
      .innerJoin("sms_outbox as o", "o.id", "s.sms_outbox_id")
      .select(["s.id", "s.reply_id", "s.sent_by", "o.status as o_status", "o.sent_at as o_sent_at", "o.last_error"])
      .where("s.status", "=", "queued")
      .where("o.status", "in", ["sent", "failed"])
      .execute();
    for (const q of queued) {
      if (q.o_status === "sent") {
        await db
          .updateTable("outreach_reply_send")
          .set({ status: "sent", sent_at: q.o_sent_at ?? sql`now()`, updated_at: sql`now()` })
          .where("id", "=", q.id)
          .execute();
        await markAnsweredBySend(q.reply_id, q.sent_by);
      } else {
        await db
          .updateTable("outreach_reply_send")
          .set({ status: "failed", error: (q.last_error ?? "a modem nem fogadta").slice(0, 500), updated_at: sql`now()` })
          .where("id", "=", q.id)
          .execute();
      }
    }
  })()
    .catch((err) => console.error("[replies] settle hiba:", (err as Error).message)) // i18n-exempt: operator log
    .finally(() => {
      settling = null;
    });
  return settling;
}

/**
 * Does this reply still have a send waiting (scheduled / queued)? The dashboard's poll
 * while it shows „Sorban”: the page was rendered at the send, and the queued SMS settles
 * a few seconds to minutes later — without this the operator kept looking at „Sorban”
 * long after the modem had delivered it (2026-10-09, Gemini Superior).
 */
export async function replyHasPendingSend(replyId: string): Promise<boolean> {
  await settleReplySends();
  const row = await db
    .selectFrom("outreach_reply_send")
    .select("id")
    .where("reply_id", "=", replyId)
    .where("status", "in", ["translating", "scheduled", "queued"])
    .executeTakeFirst();
  return !!row;
}

/** Console URL of one reply on the dashboard — what Poe's ticket links to. */
export function replyConsoleUrl(replyId: string): string {
  const base = (config.consoleUrl ?? "").replace(/\/$/, "");
  return `${base}/?reply=${encodeURIComponent(replyId)}#replies`;
}
