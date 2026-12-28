// Replies to our outreach (ADR-0339) — the SERVER side: match an incoming reply to a
// lead, store it idempotently, list it for the dashboard, and the „Megválaszoltam” mark.
//
// The data lives on the dev box (the GSM modem's gammu inbox + the Zoho mailbox); the
// collector there (scripts/replies-collect.mts) reads both READ-ONLY and posts the
// candidates to /api/replies/ingest. This module decides what is a reply:
//   ⛔ only a sender we actually reached out to (prospect.sent_at set, phone / e-mail
//      equal to the lead's) — the modem is shared with MineREAL and the inbox is full of
//      copies, DMARC reports and bounces; anything that does not match is DROPPED, not
//      stored (contract: assets/design-refs/console/valaszok/README.md, Adat-elvárások).
//   ⛔ a message older than our first touch is not a reply to it.
//   Owner 2026-11-30 („Figyeljük-e az összes e-mailt, amiről kiment?”): an e-mail from an
//      address we sent a PLATFORM mail to (tenant_message, the tenant's login, the trial form,
//      the order's buyer / billing addresses) is a reply too — to that lead, marked
//      context 'platform' with the mailbox it arrived in (0168). Until then a trialist's
//      „töröljön a névsorából” answer to a price-gap notice was dropped as „not a lead”.
//   ADR-0455 (ország-réteg 3/4): a number is read in the LEAD's country — a Czech lead's
//      "777 123 456" and a reply from "+420777123456" are the same number; the HU row keeps
//      the Hungarian plan, so a Hungarian match is exactly what it was.

import { isPageQuestion } from "./pageQuestion.js";
import { sql } from "kysely";
import { db } from "../db/client.js";
import { normalizePhoneIn, type PhoneRules } from "../text/phoneCountry.js";
import { countryConfig, countryConfigSync, countryOf, countryOfLead } from "../country.js";
import { T, langForLead } from "../i18n/mail.js";
import { loadPack } from "../i18n/packs.js";
import { leadEmails } from "../email/leadEmails.js";
import { FREEMAIL } from "../scraper/contactLedger.js";
import { isPortalHost } from "../scraper/qualify.js";
import { settleReplySends } from "./answer.js";
import { countryOfLeads } from "../country.js";
import { loadTranslations, needsTranslation, translationOf, type StoredTranslation, type TranslationPart } from "./translation.js";
import type { OwnerPlanStatus } from "../generator/ownerPlan.js";

/** 0171: the lead's owner plan, lazily (ownerPlan pulls the renderer in) — null when it has none or it fails. */
async function ownerPlanStatusOf(leadId: string): Promise<OwnerPlanStatus | null> {
  const { ownerPlanStatus } = await import("../generator/ownerPlan.js");
  return ownerPlanStatus(leadId).catch(() => null);
}

export type ReplyChannel = "sms" | "email" | "viber" | "whatsapp";
export const REPLY_CHANNELS: readonly ReplyChannel[] = ["sms", "email", "viber", "whatsapp"];

/** Channels whose sender is a phone number (ADR-0430: a Viber/WhatsApp chat is keyed by the number). */
export function isPhoneChannel(ch: ReplyChannel): boolean {
  return ch !== "email";
}

/** What the collector sends per reply. Times are ISO strings (UTC). */
export interface IncomingReply {
  readonly channel: ReplyChannel;
  /** 'sms:<lowest gammu ID>' | 'email:<Message-ID>' | 'viber:<mms_outbox id>:<text hash>' (same for whatsapp) */
  readonly key: string;
  /** Raw sender: a phone number (any format) or an e-mail address. */
  readonly from: string;
  readonly fromName?: string | null;
  readonly receivedAt: string;
  readonly subject?: string | null;
  readonly text: string;
  /** `to`: the recipients of OUR letter the reply answers (In-Reply-To in our Sent folder), when found. */
  readonly ours?: { readonly at?: string | null; readonly subject?: string | null; readonly text?: string | null; readonly to?: readonly string[] | null } | null;
  /** 0168: the address of OUR mailbox the reply arrived in (the collector's IMAP account); absent = unknown. */
  readonly mailbox?: string | null;
  /** 0168: true when that mailbox is the cold lane's (ADR-0459) — an answer there is an outreach answer. */
  readonly coldLane?: boolean;
  /** ADR-0555: the Message-IDs the reply names (In-Reply-To, References) — our cold letter's id when it answers one. */
  readonly refs?: readonly string[] | null;
}

/** One sent-to contact: who we reached, from which lead, since when. */
export interface SentContact {
  readonly leadId: string;
  /** null for a platform contact whose lead never got an outreach (0168). */
  readonly prospectId: string | null;
  readonly firstSentAt: Date;
  readonly phone: string | null;
  readonly emails: readonly string[];
  /** The lead's phone rules (its country row); null = no row → only a "+CC" number can match. */
  readonly phoneRules?: PhoneRules | null;
  /** 0168: set on a platform contact — the tenant we mailed (its system mails are „ours” for the reply). */
  readonly tenantId?: string | null;
  /** ADR-0555: the business's own mail domains (its non-freemail addresses, its own website) — a colleague's address there is the lead's. */
  readonly domains?: readonly string[];
}

export const AUTO_ANSWERER = "postafiók";

/**
 * The reply rule the ingest applies (0168): 2 = platform contacts match and the mailbox / context are
 * stored; 3 = ADR-0555: a reply naming one of our cold letters' Message-ID, or written from one of the lead's own
 * domains, is that lead's (the collector posts the refs, and re-reads 35 days once). The collector re-reads every folder 35 days back ONCE it sees a server at this rule — an older
 * server would drop the platform replies and the marks would have moved past them.
 */
export const REPLY_RULE = 3;

const MAX_BODY = 8000;
const MAX_OURS = 2000;

/**
 * The conversation's language (ADR-0455): the language the lead was written to (its mock),
 * else its country's — and null when the lead's country has no row (ADR-0437 ③: no
 * Hungarian fallback; Poe's ticket then says the language is unknown).
 */
export async function replyLang(leadId: string): Promise<string | null> {
  if (!(await countryConfig(await countryOfLead(leadId)))) return null;
  return langForLead(leadId);
}

/** The SMS sign-off of an answer in the conversation's language (the house, never a person). */
export function smsSignatureFor(lang: string | null): string {
  return T(lang ?? undefined, "A Citoviso csapata");
}

/** Lower-cased bare address, or "" when it is not one. */
export function emailKey(raw: string): string {
  const m = /<([^>]+)>/.exec(raw);
  const a = (m ? m[1]! : raw).trim().toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a) ? a : "";
}

/**
 * Pure matcher: the sent-to contact a reply belongs to, or null (→ dropped). Several
 * leads may share a number (a chain, the owner's test phone): the most recently
 * contacted one wins — that is the message the person is answering.
 */
export function matchReply(r: Pick<IncomingReply, "channel" | "from" | "receivedAt">, contacts: readonly SentContact[]): SentContact | null {
  const at = new Date(r.receivedAt).getTime();
  if (!Number.isFinite(at)) return null;
  let hit: SentContact | null = null;
  if (isPhoneChannel(r.channel)) {
    // The sender is read in each contact's own country: a national-format sender only
    // matches a lead of that country, a "+CC" one matches whichever lead holds it.
    for (const c of contacts) {
      if (!c.phone || normalizePhoneIn(r.from, c.phoneRules ?? null) !== c.phone || c.firstSentAt.getTime() > at) continue;
      if (!hit || c.firstSentAt > hit.firstSentAt) hit = c;
    }
  } else {
    const addr = emailKey(r.from);
    if (!addr) return null;
    for (const c of contacts) {
      if (!c.emails.includes(addr) || c.firstSentAt.getTime() > at) continue;
      if (!hit || c.firstSentAt > hit.firstSentAt) hit = c;
    }
  }
  return hit;
}

/** Every contact we reached out to — the only senders whose messages count. */
export async function loadSentContacts(): Promise<SentContact[]> {
  const rows = await db
    .selectFrom("prospect as p")
    .innerJoin("lead as l", "l.id", "p.lead_id")
    .leftJoin("scrape_run as sr", "sr.id", "l.scrape_run_id")
    .leftJoin("scraper_definition as sd", "sd.id", "sr.scraper_definition_id")
    .select(["p.id as prospect_id", "p.lead_id", "p.sent_at", "p.email_sent_at", "p.sms_sent_at", "p.mms_sent_at", "p.contact_email", "l.raw", "sd.country as area_country"])
    .where((eb) => eb.or([eb("p.sent_at", "is not", null), eb("p.email_sent_at", "is not", null), eb("p.sms_sent_at", "is not", null), eb("p.mms_sent_at", "is not", null)]))
    .execute();
  return rows.map((r) => {
    const raw = (r.raw ?? {}) as { phone?: string; email?: string; otherEmails?: string[]; country?: unknown };
    const phoneRules = countryConfigSync(countryOf(raw, r.area_country));
    const stamps = [r.sent_at, r.email_sent_at, r.sms_sent_at, r.mms_sent_at].filter((d): d is Date => !!d).map((d) => new Date(d));
    const emails = new Set<string>();
    if (r.contact_email) emails.add(emailKey(r.contact_email));
    for (const e of leadEmails(raw)) emails.add(emailKey(e));
    emails.delete("");
    return {
      leadId: r.lead_id,
      prospectId: r.prospect_id,
      firstSentAt: new Date(Math.min(...stamps.map((d) => d.getTime()))),
      phone: raw.phone ? normalizePhoneIn(raw.phone, phoneRules) : null,
      emails: [...emails],
      phoneRules,
      domains: businessDomains([...emails], (raw as { website?: unknown }).website),
    };
  });
}

/**
 * Every address we sent a PLATFORM mail to (owner 2026-11-30), as e-mail-only contacts of the lead
 * behind it: the tenant's system mails (tenant_message — notices, invoices, logins, trial letters),
 * the tenant's login address, the trial form's address and the order's buyer / billing addresses.
 * One contact per (lead, address), first touch = the earliest of those stamps. Guests are not here:
 * a guest mail's Reply-To is the host, and a guest is never our correspondent.
 */
export async function loadPlatformContacts(): Promise<SentContact[]> {
  const { rows } = await sql<{ lead_id: string; tenant_id: string | null; prospect_id: string | null; addr: string; first_at: Date }>`
    with a as (
      select t.lead_id, t.id as tenant_id, tm.recipient as raw, tm.sent_at as at
        from tenant_message tm join tenant t on t.id = tm.tenant_id
       where tm.channel = 'email' and t.lead_id is not null
      union all
      select t.lead_id, t.id, tu.contact_email, tu.created_at
        from tenant_user tu join tenant t on t.id = tu.tenant_id
       where t.lead_id is not null
      union all
      select ft.lead_id, ft.tenant_id, ft.contact_email, coalesce(ft.started_at, ft.created_at)
        from free_trial ft
       where ft.contact_email is not null
      union all
      select p.lead_id, oi.tenant_id, e, coalesce(oi.submitted_at, oi.created_at)
        from order_intent oi join prospect p on p.id = oi.prospect_id
        cross join lateral unnest(array_append(coalesce(oi.billing_emails, '{}'), oi.buyer_email)) as e
       where e is not null
    )
    select a.lead_id, (array_agg(a.tenant_id order by a.at desc) filter (where a.tenant_id is not null))[1] as tenant_id,
           (select p.id from prospect p where p.lead_id = a.lead_id order by p.created_at desc limit 1) as prospect_id,
           lower(btrim(a.raw)) as addr, min(a.at) as first_at
      from a
     where a.raw is not null and btrim(a.raw) <> ''
     group by a.lead_id, lower(btrim(a.raw))`.execute(db);
  const out: SentContact[] = [];
  for (const r of rows) {
    const addr = emailKey(r.addr);
    if (!addr) continue;
    out.push({ leadId: r.lead_id, prospectId: r.prospect_id, firstSentAt: new Date(r.first_at), phone: null, emails: [addr], tenantId: r.tenant_id });
  }
  return out;
}

/**
 * Which list a reply belongs to (pure; the guard walks it). The outreach match wins as before; a
 * reply that arrived in a NON-cold mailbox from an address we also sent platform mail to — for the
 * same lead — is an answer to that platform mail (a converted lead answering its invoice is not
 * answering the cold letter of weeks ago). No outreach match → the platform match, if any.
 */
export function classifyReply(
  r: Pick<IncomingReply, "channel" | "from" | "receivedAt" | "coldLane" | "ours" | "refs">,
  outreach: readonly SentContact[],
  platform: readonly SentContact[],
  /** ADR-0555: our cold letters' Message-IDs (normalizeRef) → their lead, for the refs this batch names. */
  byRef?: ReadonlyMap<string, string>,
): { contact: SentContact; context: "outreach" | "platform" } | null {
  const by = (from: string): { contact: SentContact; context: "outreach" | "platform" } | null => {
    const q = { channel: r.channel, from, receivedAt: r.receivedAt };
    const o = matchReply(q, outreach);
    const p = r.channel === "email" && !r.coldLane ? matchReply(q, platform) : null;
    if (o && p && p.leadId === o.leadId) return { contact: { ...o, tenantId: p.tenantId }, context: "platform" };
    if (o) return { contact: o, context: "outreach" };
    return p ? { contact: p, context: "platform" } : null;
  };
  // The sender first; then (e-mail only) the address OUR answered letter went to — the business
  // answering from another of its addresses (measured 11-30: a „nem kérem” and a question, both
  // „Re:” to our letter, from an address the lead did not carry, were dropped).
  const own = by(r.from);
  if (own || r.channel !== "email") return own;
  for (const to of r.ours?.to ?? []) {
    if (typeof to !== "string" || /@(get)?citoviso\.(com|hu)$/i.test(to.trim())) continue;
    const hit = by(to);
    if (hit) return hit;
  }
  // ADR-0555 (12-03, a HR reply from @perisic.com to our letter to pension-perisic.de, no In-Reply-To in reach of the Sent
  // folder, dropped as „not a lead”): the Message-ID the reply names is one of our cold letters → that letter's lead;
  // else the sender's domain is one of a contacted lead's OWN domains (never a freemail one) → that lead.
  const at = new Date(r.receivedAt).getTime();
  const reached = (c: SentContact) => c.firstSentAt.getTime() <= at;
  const latest = (cs: readonly SentContact[]) => cs.filter(reached).sort((x, y) => y.firstSentAt.getTime() - x.firstSentAt.getTime())[0] ?? null;
  for (const id of r.refs ?? []) {
    const lead = byRef?.get(normalizeRef(id));
    const c = lead ? latest(outreach.filter((x) => x.leadId === lead)) : null;
    if (c) return { contact: c, context: "outreach" };
  }
  const dom = mailDomain(r.from);
  if (dom && !FREEMAIL.test(`@${dom}`)) {
    const c = latest(outreach.filter((x) => x.domains?.includes(dom)));
    if (c) return { contact: c, context: "outreach" };
  }
  return null;
}

/** A Message-ID as the log compares it (coldMailLog.normalizeMessageId). */
export function normalizeRef(id: string): string {
  return id.trim().toLowerCase().replace(/^<|>$/g, "");
}

function mailDomain(addr: string): string | null {
  const a = emailKey(addr);
  const d = a.split("@")[1];
  return d ? d.replace(/^www\./, "") : null;
}

/** The business's own mail domains: its non-freemail addresses' domains and its own website's host (never a portal's). */
export function businessDomains(emails: readonly string[], website: unknown): string[] {
  const out = new Set<string>();
  for (const e of emails) {
    const d = mailDomain(e);
    if (d && !FREEMAIL.test(`@${d}`)) out.add(d);
  }
  if (typeof website === "string" && website.trim() && !isPortalHost(website)) {
    try {
      const h = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`).hostname.toLowerCase().replace(/^www\./, "");
      if (h && !FREEMAIL.test(`@${h}`)) out.add(h);
    } catch {
      /* not a URL */
    }
  }
  return [...out];
}

/** The latest system mail we sent this tenant at this address before the reply — „ours” when the collector found none. */
async function lastPlatformMail(tenantId: string, addr: string, before: Date): Promise<{ at: Date; subject: string | null; text: string } | null> {
  const m = await db
    .selectFrom("tenant_message")
    .select(["sent_at", "subject", "body_text"])
    .where("tenant_id", "=", tenantId)
    .where("channel", "=", "email")
    .where(sql<boolean>`lower(btrim(recipient)) = ${addr}`)
    .where(sql<boolean>`sent_at <= ${before}`)
    .orderBy("sent_at", "desc")
    .limit(1)
    .executeTakeFirst();
  return m ? { at: new Date(m.sent_at as unknown as Date), subject: m.subject, text: m.body_text } : null;
}

const clip = (s: unknown, n: number): string | null => {
  const t = typeof s === "string" ? s.trim() : "";
  return t ? t.slice(0, n) : null;
};
const isoOrNull = (s: unknown): Date | null => {
  if (typeof s !== "string" || !s) return null;
  const d = new Date(s);
  return Number.isFinite(d.getTime()) ? d : null;
};

export interface IngestResult {
  /** Keys stored (new or refreshed) — the collector keeps watching these for an answer. */
  readonly accepted: readonly string[];
  readonly dropped: number;
}

/**
 * Store the replies that belong to a lead; drop the rest. Idempotent on `key`: a
 * re-sent reply refreshes its text (a multipart SMS whose last part arrived late) but
 * never touches the operator's answered mark.
 */
export async function ingestReplies(items: readonly IncomingReply[], checked?: readonly ReplyChannel[]): Promise<IngestResult> {
  const contacts = items.length ? await loadSentContacts() : [];
  // Loaded once, and only when an e-mail is in the batch (SMS / messenger never match a platform address).
  const platform = items.some((i) => i.channel === "email") ? await loadPlatformContacts() : [];
  // ADR-0555: the Message-IDs the batch's replies name, looked up once among our cold letters.
  const refs = [...new Set(items.flatMap((i) => (Array.isArray(i.refs) ? i.refs : [])).filter((x): x is string => typeof x === "string").map(normalizeRef).filter((x) => x.includes("@")))];
  const byRef = new Map<string, string>();
  if (refs.length) {
    const rows = await db
      .selectFrom("cold_mail_log")
      .select(["lead_id", sql<string>`lower(trim(both '<>' from message_id))`.as("mid")])
      .where(sql<boolean>`lower(trim(both '<>' from message_id)) in (${sql.join(refs.slice(0, 2000))})`)
      .execute();
    for (const x of rows) byRef.set(x.mid, x.lead_id);
  }
  const accepted: string[] = [];
  let dropped = 0;
  for (const r of items) {
    const key = String(r.key ?? "").slice(0, 500);
    const text = clip(r.text, MAX_BODY);
    const receivedAt = isoOrNull(r.receivedAt);
    if (!key || !text || !receivedAt || typeof r.from !== "string" || !REPLY_CHANNELS.includes(r.channel)) {
      dropped++;
      continue;
    }
    // ADR-0608: a letter in an own-domain connection thread (its subject carries [DC-xxxxxxxx])
    // joins THAT thread — whoever sends it; a password in it is hidden before storing.
    if (r.channel === "email") {
      const { deskTagOf } = await import("../email/domainDeskEmail.js");
      const tag = deskTagOf(r.subject);
      if (tag) {
        const { connectionByTag, tenantMessage } = await import("../domains/ownDomain.js");
        const { stripQuoted } = await import("./mime.js");
        const conn = await connectionByTag(tag);
        if (conn) {
          await tenantMessage(conn.id, stripQuoted(text), { via: "email", sourceKey: `email:${key}` });
          accepted.push(key);
          continue;
        }
      }
    }
    const hit = classifyReply(r, contacts, platform, byRef);
    const c = hit?.contact ?? null;
    if (!c && (r.channel === "viber" || r.channel === "whatsapp")) {
      // A messenger chat is only ever read for a number we sent to — no partner thread here.
      dropped++;
      continue;
    }
    if (!c) {
      // Not an outreach reply — but a partner's or a contact's own address joins that
      // partner's „Üzenetváltások” thread (ADR-0421). Lazy import: partnerMessages uses this module.
      const { ingestPartnerInbound } = await import("../console/partnerMessages.js");
      if (await ingestPartnerInbound({ key, channel: r.channel as "sms" | "email", from: r.from, subject: clip(r.subject, 500), text, receivedAt })) {
        accepted.push(key);
        continue;
      }
      dropped++;
      continue;
    }
    const sender = isPhoneChannel(r.channel) ? c.phone! : emailKey(r.from);
    // A platform reply the collector found no letter of ours for: the tenant's last system mail to that address.
    const fallback =
      hit?.context === "platform" && !r.ours?.subject && !r.ours?.text && c.tenantId ? await lastPlatformMail(c.tenantId, sender, receivedAt) : null;
    const mailbox = typeof r.mailbox === "string" ? emailKey(r.mailbox) || null : null;
    const row = {
      channel: r.channel,
      lead_id: c.leadId,
      prospect_id: c.prospectId,
      sender,
      sender_name: clip(r.fromName, 200),
      received_at: receivedAt,
      subject: clip(r.subject, 500),
      body: text,
      ours_at: isoOrNull(r.ours?.at) ?? fallback?.at ?? null,
      ours_subject: clip(r.ours?.subject, 500) ?? clip(fallback?.subject, 500),
      ours_text: clip(r.ours?.text, MAX_OURS) ?? clip(fallback?.text, MAX_OURS),
      lang: await replyLang(c.leadId),
      mailbox,
      context: hit!.context,
    };
    const saved = await db
      .insertInto("outreach_reply")
      .values({ source_key: key, ...row })
      .onConflict((oc) => oc.column("source_key").doUpdateSet({ ...row, updated_at: sql`now()` }))
      .returning("id")
      .executeTakeFirst();
    // 0171 (brief 2026-12-01): the lead states its unit count („5 apartmannal működő panzió”) → its plan
    // re-renders with that many units (generator/ownerPlan.ts). Only an outreach reply speaks of the place.
    if (saved && row.context === "outreach") {
      const { noteOwnerSeason, noteOwnerUnits } = await import("../generator/ownerPlan.js");
      await noteOwnerUnits(c.leadId, saved.id, text).catch((e) => console.error("[replies] egységszám-rögzítés elhasalt:", e));
      // 0186 (owner 12-08): its opening season („április 01-től október 31-ig van nyitva”) goes on the plan too.
      await noteOwnerSeason(c.leadId, saved.id, text).catch((e) => console.error("[replies] szezon-rögzítés elhasalt:", e));
    }
    accepted.push(key);
  }
  for (const ch of checked ?? []) {
    if (!REPLY_CHANNELS.includes(ch)) continue;
    await db
      .insertInto("outreach_reply_poll")
      .values({ channel: ch, checked_at: new Date() })
      .onConflict((oc) => oc.column("channel").doUpdateSet({ checked_at: new Date() }))
      .execute();
  }
  return { accepted, dropped };
}

/**
 * The Sent-folder automation: a mail went to this address after the reply → answered
 * by 'postafiók'. Never over a manual undo, never over an existing mark.
 */
export async function markAutoAnswered(items: readonly { readonly key: string; readonly at: string }[]): Promise<number> {
  let n = 0;
  for (const it of items) {
    const at = isoOrNull(it.at);
    if (!it.key || !at) continue;
    const r = await db
      .updateTable("outreach_reply")
      .set({ answered_at: at, answered_by: AUTO_ANSWERER, updated_at: sql`now()` })
      .where("source_key", "=", it.key)
      .where("answered_at", "is", null)
      .where("answer_undone_at", "is", null)
      .where("received_at", "<=", at)
      .executeTakeFirst();
    n += Number(r.numUpdatedRows ?? 0);
  }
  return n;
}

/** The operator's „Megválaszoltam”. Returns false for an unknown id. */
export async function markAnswered(id: string, by: string): Promise<boolean> {
  const r = await db
    .updateTable("outreach_reply")
    .set({ answered_at: sql`now()`, answered_by: by.slice(0, 200), updated_at: sql`now()` })
    .where("id", "=", id)
    .executeTakeFirst();
  return Number(r.numUpdatedRows ?? 0) > 0;
}

/** „Visszavonás” — back to open, and the automation stays off this reply from now on. */
export async function unmarkAnswered(id: string): Promise<boolean> {
  const r = await db
    .updateTable("outreach_reply")
    .set({ answered_at: null, answered_by: null, answer_undone_at: sql`now()`, updated_at: sql`now()` })
    .where("id", "=", id)
    .executeTakeFirst();
  return Number(r.numUpdatedRows ?? 0) > 0;
}

/** One reply as the dashboard renders it. */
export interface ReplyView {
  readonly id: string;
  readonly channel: ReplyChannel;
  readonly leadId: string;
  readonly leadName: string;
  readonly place: string | null;
  readonly sender: string;
  readonly senderName: string | null;
  readonly receivedAt: Date;
  readonly subject: string | null;
  readonly body: string;
  /** ADR-0440: an unmatched question typed on the lead page (source_key 'page:…') — no message of ours above it. */
  readonly pageQuestion?: boolean;
  /** 0168: 'platform' = an answer to a system mail we sent the tenant / trialist / buyer (not to an outreach). */
  readonly context?: "outreach" | "platform";
  /** 0168: our mailbox it arrived in; null = unknown / SMS. */
  readonly mailbox?: string | null;
  readonly oursAt: Date | null;
  readonly oursSubject: string | null;
  readonly oursText: string | null;
  /** Which outreach acts reached this lead — drives the „Kiküldött MMS + SMS / levél” label. */
  readonly sentMms: boolean;
  readonly sentSms: boolean;
  readonly answeredAt: Date | null;
  readonly answeredBy: string | null;
  /** „Elutasító / nem érintett — ne keressük” on the lead (ADR-0421), or null. */
  readonly block: { readonly at: Date; readonly reason: string; readonly by: string } | null;
  /** 0200: „Törlés-kérés” done from this reply (src/replies/erasure.ts), or null. `confirmOpen` = the one written
   *  confirmation may still go out through the block (no answer created since, a failed one aside). */
  readonly erasure?: { readonly at: Date; readonly by: string; readonly confirmOpen: boolean } | null;
  /** Poe's „Javasolt válasz” (ADR-0340), or null while it is still being written. */
  readonly suggestion: ReplySuggestion | null;
  /** 0170: when Poe's ticket was due — received or first collected, whichever is later (a re-scanned old reply counts from today). */
  readonly queuedAt?: Date;
  /** 0170: no suggestion and none will come in time (suggestionOverdue) — the console says „elakadt”, not „készül”. */
  readonly suggestionOverdue?: boolean;
  /** 0171: the new plan from what the lead told us (unit count / its photos) — the console shows its state + link. */
  readonly ownerPlan?: OwnerPlanStatus | null;
  /** The operator's sends on this reply, newest first (a failure, then its „Újraküldés”). */
  readonly sends: readonly ReplySendView[];
  /**
   * ADR-0430: the messenger outreach this reply answers (Viber / WhatsApp channel only) — the
   * image + caption at the top of the conversation, with its receipt. null otherwise.
   */
  readonly outreach?: ReplyOutreach | null;
  /** The lead's country, ISO-2 ("" = unknown) — the chip beside the reply (plan orszag-szuro-forditas ⑦). */
  readonly country?: string;
  /** The conversation's language (outreach_reply.lang); null = unknown (no country row). */
  readonly lang?: string | null;
  /** Bábel's stored translations of the conversation parts (plan ⑧ + ⑪); absent = none. */
  readonly translations?: Readonly<Partial<Record<TranslationPart, Readonly<Record<string, StoredTranslation>>>>>;
}

/** Our Viber / WhatsApp outreach message (mms_outbox row) as the conversation shows it. */
export interface ReplyOutreach {
  readonly outboxId: string;
  readonly channel: "viber" | "whatsapp";
  readonly sentAt: Date | null;
  readonly text: string | null;
  readonly receipt: "sent" | "delivered" | "read" | null;
  readonly deliveredAt: Date | null;
  readonly readAt: Date | null;
}

export interface ReplySuggestion {
  readonly text: string;
  readonly subject: string | null;
  readonly by: string;
  readonly at: Date;
  readonly basis: readonly string[];
}

export interface ReplySendView {
  readonly id: string;
  readonly channel: ReplyChannel;
  readonly to: string;
  readonly subject: string | null;
  readonly body: string;
  /** 0167: 'translating' = Bábel owes the lead-language text of the operator's own (sourceText). */
  readonly status: "translating" | "scheduled" | "queued" | "sent" | "failed";
  readonly scheduledFor: Date | null;
  readonly by: string;
  readonly parts: number | null;
  readonly error: string | null;
  readonly createdAt: Date;
  readonly sentAt: Date | null;
  /** 0167: the operator's own text in their console language when Bábel translated it into body. */
  readonly sourceText: string | null;
  readonly sourceLang: string | null;
}

export interface RepliesBlock {
  readonly replies: readonly ReplyView[];
  readonly open: number;
  /** Every reply ever received (the list is capped, this number is not) — the „Válaszolt" widget row. */
  readonly total: number;
  readonly checked: { readonly sms: Date | null; readonly email: Date | null };
}

/**
 * Display settlement from a lead address. Google's shape is "<city>, <street>, <zip>
 * Hungary"; the Hungarian one is "<zip> <city>, <street>". NEMZETKÖZI B: elsewhere the
 * postcode has 4–5 digits and usually follows the street ("Obala 5, 21000 Split, Croatia") —
 * the "<zip> <city>" segment is read when neither Hungarian shape fits. null when none fits.
 */
export function placeOf(address: string | null | undefined): string | null {
  const a = (address ?? "").trim();
  const hu = /^\d{4}\s+([^,\d]+?)\s*(?:,|$)/.exec(a);
  if (hu) return hu[1]!.trim();
  const first = a.split(",")[0]?.trim() ?? "";
  if (first && !/\d/.test(first)) return first;
  for (const seg of a.split(",").slice(1)) {
    const m = /^\s*(?:[A-Z]{1,3}[- ])?\d{4,5}\s+([^,\d]+?)\s*$/u.exec(seg);
    if (m) return m[1]!.trim();
  }
  return null;
}

/** Everything the dashboard block needs, newest first (the open/all filter is client-side). */
export async function getRepliesBlock(limit = 200): Promise<RepliesBlock> {
  // Scheduled answers whose window opened go out, queued SMS follow their outbox row.
  await settleReplySends();
  const [rows, polls, all] = await Promise.all([
    db
      .selectFrom("outreach_reply as r")
      .innerJoin("lead as l", "l.id", "r.lead_id")
      .leftJoin("prospect as p", "p.id", "r.prospect_id")
      .select([
        "r.id",
        "r.channel",
        "r.lead_id",
        "l.name as lead_name",
        "l.address",
        "r.sender",
        "r.sender_name",
        "r.prospect_id",
        "r.received_at",
        "r.subject",
        "r.body",
        "r.source_key",
        "r.ours_at",
        "r.ours_subject",
        "r.ours_text",
        "p.sent_at",
        "p.email_sent_at",
        "p.mms_sent_at",
        "p.sms_sent_at",
        "r.answered_at",
        "r.answered_by",
        "r.suggestion_text",
        "r.suggestion_subject",
        "r.suggestion_by",
        "r.suggestion_at",
        "r.suggestion_basis",
        "r.created_at",
        "r.lang",
        "r.context",
        "r.mailbox",
        "l.contact_block_at",
        "l.contact_block_reason",
        "l.contact_block_by",
        "r.erasure_at",
        "r.erasure_by",
      ])
      .orderBy("r.received_at", "desc")
      .limit(limit)
      .execute(),
    db.selectFrom("outreach_reply_poll").selectAll().execute(),
    db.selectFrom("outreach_reply").select(db.fn.countAll().as("n")).executeTakeFirst(),
  ]);
  // ADR-0430: the messenger outreach rows of the prospects behind messenger replies.
  const msgProspects = [...new Set(rows.filter((r) => r.channel === "viber" || r.channel === "whatsapp").map((r) => r.prospect_id).filter((x): x is string => !!x))];
  const outRows = msgProspects.length
    ? await db
        .selectFrom("mms_outbox")
        .select(["id", "prospect_id", "channel", "sent_at", "messenger_text", "receipt", "delivered_at", "read_at"])
        .where("prospect_id", "in", msgProspects)
        .where("channel", "in", ["viber", "whatsapp"])
        .where("status", "=", "sent")
        .orderBy("sent_at", "desc")
        .execute()
    : [];
  const sendRows = rows.length
    ? await db
        .selectFrom("outreach_reply_send")
        .selectAll()
        .where("reply_id", "in", rows.map((r) => r.id))
        .orderBy("created_at", "desc")
        .execute()
    : [];
  // Plan orszag-szuro-forditas ⑦⑧: the lead's country chip + Bábel's translations.
  const [countries, translations] = await Promise.all([
    countryOfLeads([...new Set(rows.map((r) => r.lead_id))]),
    loadTranslations(rows.map((r) => r.id)),
  ]);
  // 0171: the leads that told us their own facts — one query, then the status of those few only.
  const ownerLeads = rows.length
    ? await db.selectFrom("lead_owner_plan").select("lead_id").where("lead_id", "in", [...new Set(rows.map((r) => r.lead_id))]).execute()
    : [];
  const ownerPlans = new Map<string, OwnerPlanStatus | null>();
  for (const o of ownerLeads) ownerPlans.set(o.lead_id, await ownerPlanStatusOf(o.lead_id));
  const replies: ReplyView[] = rows.map((r) => ({
    ownerPlan: ownerPlans.get(r.lead_id) ?? null,
    country: countries.get(r.lead_id) ?? "",
    lang: r.lang,
    translations: translations.get(r.id) ?? {},
    id: r.id,
    channel: r.channel,
    leadId: r.lead_id,
    leadName: r.lead_name,
    place: placeOf(r.address),
    sender: r.sender,
    senderName: r.sender_name,
    receivedAt: new Date(r.received_at),
    subject: r.subject,
    body: r.body,
    pageQuestion: isPageQuestion(r.source_key),
    context: r.context,
    mailbox: r.mailbox,
    // No message of ours was found in the sent folder → the prospect's own stamp for that channel.
    oursAt: (() => {
      // A platform reply answers a system mail, never the outreach — the prospect's stamps are not its „ours”.
      const d = r.ours_at ?? (r.context === "platform" ? null : r.channel === "sms" ? (r.mms_sent_at ?? r.sms_sent_at) : (r.email_sent_at ?? r.sent_at));
      return d ? new Date(d) : null;
    })(),
    oursSubject: r.ours_subject,
    oursText: r.ours_text,
    sentMms: !!r.mms_sent_at,
    sentSms: !!r.sms_sent_at,
    answeredAt: r.answered_at ? new Date(r.answered_at) : null,
    answeredBy: r.answered_by,
    block: r.contact_block_at
      ? { at: new Date(r.contact_block_at), reason: r.contact_block_reason ?? "", by: r.contact_block_by ?? "—" }
      : null,
    erasure: r.erasure_at
      ? {
          at: new Date(r.erasure_at),
          by: r.erasure_by ?? "—",
          // Same rule as erasureConfirmOpen (the send path's check), on the rows already read.
          confirmOpen: !sendRows.some(
            (x) => x.reply_id === r.id && x.status !== "failed" && new Date(x.created_at as unknown as Date).getTime() >= new Date(r.erasure_at!).getTime(),
          ),
        }
      : null,
    suggestion:
      r.suggestion_text && r.suggestion_at
        ? { text: r.suggestion_text, subject: r.suggestion_subject, by: r.suggestion_by ?? "Poe", at: new Date(r.suggestion_at), basis: r.suggestion_basis ?? [] }
        : null,
    queuedAt: replyQueuedAt(new Date(r.received_at as unknown as Date), new Date(r.created_at as unknown as Date)),
    suggestionOverdue: suggestionOverdue({
      queuedAt: replyQueuedAt(new Date(r.received_at as unknown as Date), new Date(r.created_at as unknown as Date)),
      hasSuggestion: !!(r.suggestion_text && r.suggestion_at),
      answered: !!r.answered_at,
    }),
    sends: sendRows
      .filter((x) => x.reply_id === r.id)
      .map((x) => ({
        id: x.id,
        channel: x.channel,
        to: x.to_addr,
        subject: x.subject,
        body: x.body,
        status: x.status,
        scheduledFor: x.scheduled_for ? new Date(x.scheduled_for) : null,
        by: x.sent_by,
        parts: x.parts,
        error: x.error,
        createdAt: new Date(x.created_at as unknown as Date),
        sentAt: x.sent_at ? new Date(x.sent_at) : null,
        sourceText: x.source_text,
        sourceLang: x.source_lang,
      })),
    outreach: (() => {
      if (r.channel !== "viber" && r.channel !== "whatsapp") return null;
      const o = outRows.find((x) => x.prospect_id === r.prospect_id && x.channel === r.channel);
      return o
        ? {
            outboxId: o.id,
            channel: o.channel as "viber" | "whatsapp",
            sentAt: o.sent_at ? new Date(o.sent_at) : null,
            text: o.messenger_text,
            receipt: o.receipt,
            deliveredAt: o.delivered_at ? new Date(o.delivered_at) : null,
            readAt: o.read_at ? new Date(o.read_at) : null,
          }
        : null;
    })(),
  }));
  const at = (ch: ReplyChannel) => {
    const p = polls.find((x) => x.channel === ch);
    return p ? new Date(p.checked_at) : null;
  };
  return {
    replies,
    // The cap only trims the list; the badge counts every open reply (the same number the sidebar shows).
    open: rows.length < limit ? replies.filter((r) => !r.answeredAt).length : await countOpenReplies(),
    total: Number(all?.n ?? 0),
    checked: { sms: at("sms"), email: at("email") },
  };
}

/** Poe's ticket window: a reply received or first collected in the last this many days gets a ticket. */
export const SUGGESTION_TICKET_DAYS = 14;
/**
 * 0170 (brief 2026-12-01): Poe answers a ticket in 1–2 minutes (prod, 30 days to 12-01: p99 2.1 min).
 * No suggestion this long after the ticket was due = it is stuck (Poe down, ticket never written,
 * the reply outside the ticket window) — the console stops saying „készül”, the house is alerted once.
 */
export const SUGGESTION_OVERDUE_MINUTES = 60;

/** When Poe's ticket was due: received, or first collected when that is later (a mailbox re-scan). */
export function replyQueuedAt(receivedAt: Date, createdAt: Date): Date {
  return createdAt.getTime() > receivedAt.getTime() ? createdAt : receivedAt;
}

/** True when an open reply has waited for Poe's suggestion past SUGGESTION_OVERDUE_MINUTES. */
export function suggestionOverdue(r: { queuedAt: Date; hasSuggestion: boolean; answered: boolean }, now: Date = new Date()): boolean {
  if (r.hasSuggestion || r.answered) return false;
  return now.getTime() - r.queuedAt.getTime() > SUGGESTION_OVERDUE_MINUTES * 60_000;
}

/**
 * 0170: the overdue suggestions the house has not heard about yet — ONE alert mail lists them,
 * each reply stamped so it is never alerted again. Runs on the collector's once-a-minute clock.
 * A reply the operator already answered (or sent from the dashboard) owes nothing.
 */
export async function alertOverdueSuggestions(
  alert: (a: { tag: string; subject: string; text: string }) => Promise<boolean>,
  replyUrl: (id: string) => string | null,
): Promise<number> {
  const rows = await db
    .selectFrom("outreach_reply as r")
    .innerJoin("lead as l", "l.id", "r.lead_id")
    .select(["r.id", "l.name as lead", "r.channel", "r.received_at", "r.created_at"])
    .where("r.answered_at", "is", null)
    .where("r.suggestion_text", "is", null)
    .where("r.suggestion_overdue_alerted_at", "is", null)
    .where(({ not, exists, selectFrom }) => not(exists(selectFrom("outreach_reply_send as s").select("s.id").whereRef("s.reply_id", "=", "r.id").where("s.status", "=", "sent"))))
    .where(sql<Date>`greatest(r.received_at, r.created_at)`, "<", sql<Date>`now() - make_interval(mins => ${SUGGESTION_OVERDUE_MINUTES})`)
    // Older than the ticket window + a day: history from before this rule, not a stuck ticket.
    .where(sql<Date>`greatest(r.received_at, r.created_at)`, ">", sql<Date>`now() - make_interval(days => ${SUGGESTION_TICKET_DAYS + 1})`)
    .orderBy("r.received_at")
    .limit(50)
    .execute();
  if (!rows.length) return 0;
  const lines = rows.map((r) => {
    const q = replyQueuedAt(new Date(r.received_at as unknown as Date), new Date(r.created_at as unknown as Date));
    const url = replyUrl(r.id);
    return `- ${r.lead} (${r.channel}) — jegy: ${q.toISOString().slice(0, 16).replace("T", " ")} UTC${url ? ` — ${url}` : ""}`;
  });
  const ok = await alert({
    tag: "reply-suggestion",
    subject: `Citoviso: ${rows.length} válaszhoz Poe ${SUGGESTION_OVERDUE_MINUTES} perce nem adott javaslatot`,
    text:
      `Ezekre a válaszokra a jegy kiírása óta ${SUGGESTION_OVERDUE_MINUTES} percnél régebben nincs javaslat ` +
      `(Poe általában 1–2 perc alatt ad). A konzol „elakadt”-at mutat; az operátor maga is megírhatja.\n\n` +
      `${lines.join("\n")}\n\nEllenőrizd, fut-e Poe sessionje, és a ~/poe/beerkezo/ alatt ott van-e a jegy.`,
  });
  // Stamp only what the mail carried: a failed alert is tried again on the next tick.
  if (ok) await db.updateTable("outreach_reply").set({ suggestion_overdue_alerted_at: sql`now()` }).where("id", "in", rows.map((r) => r.id)).execute();
  return ok ? rows.length : 0;
}

/** Open replies Poe has not suggested an answer for yet — the collector writes his ticket
 *  for each (once: it skips a ticket file that already exists). ADR-0340. */
export async function repliesNeedingSuggestion(): Promise<
  readonly {
    readonly id: string;
    readonly lead: string;
    readonly leadId: string;
    readonly channel: ReplyChannel;
    readonly sender: string;
    readonly body: string;
    readonly receivedAt: string;
    /** ADR-0455: the conversation's language (null = the lead's country has no row). */
    readonly lang: string | null;
    /** The SMS sign-off in that language (the house, never a person). */
    readonly signature: string;
    /** NEMZETKÖZI B: the lead's zone (its country row), null = no row — the ticket's local time. */
    readonly timeZone: string | null;
    /** 0171: the new plan from the lead's own facts (unit count / photos) — its link goes into the answer. */
    readonly ownerPlan?: OwnerPlanStatus | null;
  }[]
> {
  const rows = await db
    .selectFrom("outreach_reply as r")
    .innerJoin("lead as l", "l.id", "r.lead_id")
    .select(["r.id", "l.name as lead", "r.lead_id", "r.channel", "r.sender", "r.body", "r.received_at", "r.lang"])
    .where("r.answered_at", "is", null)
    .where("r.suggestion_text", "is", null)
    // A reply already answered from the dashboard needs no ticket after a „Visszavonás”.
    .where(({ not, exists, selectFrom }) => not(exists(selectFrom("outreach_reply_send as s").select("s.id").whereRef("s.reply_id", "=", "r.id").where("s.status", "=", "sent"))))
    // Fresh = received OR first collected in the last 14 days: a mailbox re-scan (2026-11-30, 3209 mails)
    // stores weeks-old replies the collector never saw — they still owe Poe a suggestion.
    .where(sql<Date>`greatest(r.received_at, r.created_at)`, ">", sql<Date>`now() - make_interval(days => ${SUGGESTION_TICKET_DAYS})`)
    // 0170: newest first — the collector writes each ticket once, so an old reply Poe never
    // answered must not hold the 20 places forever and keep a new reply from getting its ticket.
    .orderBy(sql`greatest(r.received_at, r.created_at)`, "desc")
    .limit(20)
    .execute();
  const out = [];
  for (const r of rows) {
    // A reply stored before 0139 has no language yet: the lead's, read now.
    const lang = r.lang ?? (await replyLang(r.lead_id));
    if (lang) await loadPack(lang).catch(() => {});
    out.push({
      id: r.id,
      lead: r.lead,
      leadId: r.lead_id,
      channel: r.channel,
      sender: r.sender,
      body: r.body,
      receivedAt: new Date(r.received_at as unknown as Date).toISOString(),
      lang,
      signature: smsSignatureFor(lang),
      timeZone: (await countryConfig(await countryOfLead(r.lead_id)))?.timeZone ?? null,
      ownerPlan: await ownerPlanStatusOf(r.lead_id),
    });
  }
  return out;
}

/** One answer that actually went out, with what Poe had proposed for it — Poe's sample (owner 2026-11-28). */
export interface SentReplySample {
  readonly replyId: string;
  readonly lead: string;
  readonly channel: ReplyChannel;
  readonly lang: string | null;
  /** What the lodging owner wrote to us. */
  readonly incoming: string;
  readonly receivedAt: string;
  /** What went out (the operator's final text). */
  readonly sentSubject: string | null;
  readonly sentBody: string;
  readonly sentAt: string;
  readonly sentBy: string;
  /** Poe's suggestion as it stood at the send (null = none, or a send before 0162). */
  readonly suggestion: { readonly text: string; readonly subject: string | null; readonly by: string | null; readonly basis: readonly string[] } | null;
}

export const SENT_SAMPLES_LIMIT = 50;

/**
 * The last answers that went out (one per reply: its latest 'sent'), newest first, with Poe's
 * suggestion beside each. `mark` is the collector's last seen fingerprint: while nothing new went
 * out the answer is `items: null` (the call rides on the once-a-minute ingest — no 50-row payload
 * every minute).
 */
export async function sentReplySamples(mark: string | null, limit = SENT_SAMPLES_LIMIT): Promise<{ readonly mark: string; readonly items: readonly SentReplySample[] | null }> {
  const head = await db
    .selectFrom("outreach_reply_send")
    .select([db.fn.countAll<string>().as("n"), sql<string | null>`max(updated_at)::text`.as("at")])
    .where("status", "=", "sent")
    .executeTakeFirstOrThrow();
  const now = `${head.n}:${head.at ?? "-"}`;
  if (mark === now) return { mark: now, items: null };
  const rows = await db
    .selectFrom("outreach_reply_send as s")
    .innerJoin("outreach_reply as r", "r.id", "s.reply_id")
    .innerJoin("lead as l", "l.id", "r.lead_id")
    .distinctOn("s.reply_id")
    .select([
      "s.reply_id",
      "l.name as lead",
      "r.channel",
      "r.lang",
      "r.body as incoming",
      "r.received_at",
      "s.subject",
      "s.body",
      "s.sent_at",
      "s.created_at",
      "s.sent_by",
      "s.suggestion_text",
      "s.suggestion_subject",
      "s.suggestion_by",
      "s.suggestion_basis",
    ])
    .where("s.status", "=", "sent")
    .orderBy("s.reply_id")
    .orderBy("s.created_at", "desc")
    .execute();
  const iso = (v: unknown): string => new Date(v as Date).toISOString();
  const items = rows
    .map((r) => ({
      replyId: r.reply_id,
      lead: r.lead,
      channel: r.channel,
      lang: r.lang,
      incoming: r.incoming,
      receivedAt: iso(r.received_at),
      sentSubject: r.subject,
      sentBody: r.body,
      sentAt: iso(r.sent_at ?? r.created_at),
      sentBy: r.sent_by,
      suggestion: r.suggestion_text
        ? { text: r.suggestion_text, subject: r.suggestion_subject, by: r.suggestion_by, basis: r.suggestion_basis ?? [] }
        : null,
    }))
    .sort((a, b) => b.sentAt.localeCompare(a.sentAt))
    .slice(0, limit);
  return { mark: now, items };
}

/**
 * Poe's current suggestion on one reply (the editor's poll), or null while there is none. With the
 * operator's console language (0167): in a conversation in another language the editor holds the
 * operator's language, so it is offered as Bábel's translation — null until he laid it down.
 */
export async function getReplySuggestion(
  id: string,
  opLang: string | null = null,
): Promise<{ readonly text: string; readonly subject: string | null } | null> {
  const r = await db
    .selectFrom("outreach_reply")
    .select(["suggestion_text", "suggestion_subject", "lang"])
    .where("id", "=", id)
    .executeTakeFirst();
  if (!r?.suggestion_text) return null;
  const target = (opLang ?? "").toLowerCase();
  if (!target || !needsTranslation(r.suggestion_text, r.lang, target)) return { text: r.suggestion_text, subject: r.suggestion_subject };
  const t = translationOf((await loadTranslations([id])).get(id)?.suggestion, r.suggestion_text, r.lang, target);
  return t ? { text: t.text, subject: r.suggestion_subject } : null;
}

/** Open replies count — the sidebar / attention-row number. */
export async function countOpenReplies(): Promise<number> {
  await settleReplySends();
  const r = await db.selectFrom("outreach_reply").select(db.fn.countAll().as("n")).where("answered_at", "is", null).executeTakeFirst();
  return Number(r?.n ?? 0);
}
