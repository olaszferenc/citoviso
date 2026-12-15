// Email delivery — build-behind-an-interface (ADR-0022), mirroring the payment/
// invoicing adapter pattern. 'mock' writes each message to outbox/ so the whole
// self-serve loop is testable locally with no credentials; 'smtp' sends for real
// once a sending domain + SMTP account exist (a tulaj-external prerequisite).

import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import type SMTPTransport from "nodemailer/lib/smtp-transport/index.js";
import { config } from "../config.js";
import { hasTrackedLink, markOwnViewLinks } from "../console/prospectPath.js";
import { hostBrandImages } from "./hostedBrandImages.js";
import { noteDeadKey } from "../console/keyDeath.js";
import { bareMailbox, countryMailbox, isColdDomainMailbox, mailboxMissingReason, mailboxRequired, mailboxSmtpOptions, noteMailboxFallback } from "../outreach/countryMailbox.js";
import { BRAND_SENDER_NAME, countrySenderName, isSenderArm, senderMissingReason, SENDER_HOME_COUNTRY, type SenderArm } from "../outreach/countrySender.js";

export interface EmailAttachment {
  readonly filename: string;
  /**
   * Absolute path of the file on disk. Optional when `content` is given — the
   * invoice PDF arrives base64 from the provider and lives in the DB, so
   * requiring a path would force a temp file with its own cleanup lifecycle.
   */
  readonly path?: string;
  /** In-memory bytes, as an alternative to `path` (nodemailer takes either). */
  readonly content?: Buffer;
  /** Content-ID for CID-inline embedding (referenced as cid:<cid> in the HTML). */
  readonly cid?: string;
  readonly contentType?: string;
}

/**
 * Who this mail belongs to — decides whether the pilot BCC copy may be taken.
 *
 * "platform": our own relationship with a lead or a tenant (cold outreach, mock
 *   request, login credentials, invoice, service notices). We are the controller,
 *   so copying ourselves is our own data.
 *
 * "guest": the mail is addressed to a TENANT'S GUEST, or carries that guest's
 *   personal data even though the tenant receives it (name, phone, dates, review
 *   text). Here the tenant is the controller and we are only the processor — a
 *   pilot BCC would siphon third-party personal data to us for a purpose nobody
 *   agreed to. NEVER BCC these, whatever EMAIL_BCC says.
 *
 * REQUIRED on purpose: this makes the compiler ask the question at every send
 * site, including ones written long after the pilot BCC is forgotten. A default
 * would silently classify tomorrow's guest mail as ours.
 */
export type EmailAudience = "platform" | "guest";

/**
 * Which sending identity carries the message. `cold` = the cold-outreach lane (own domain,
 * own SMTP, own DKIM — config.coldOutreach, src/outreach/coldLane.ts); absent = the platform
 * mailbox (customer mail: login, invoices, booking). Set by the letter BUILDERS, never by the
 * send sites, so a letter cannot leave on the wrong domain by a forgotten flag at one call.
 */
export type EmailLane = "cold";

export interface EmailMessage {
  readonly to: string;
  readonly audience: EmailAudience;
  readonly lane?: EmailLane;
  /**
   * ADR-0529 (owner 2026-11-30): the lead's country of a COLD letter — it picks the country's own mailbox
   * (src/outreach/countryMailbox.ts). Set by the cold-letter builders; on the cold lane a foreign country
   * without its mailbox REFUSES the send (never the shared box, never the owner's).
   */
  readonly country?: string | null;
  /**
   * Owner 2026-12-07 („jézusom ez micsoda” — a self-service preview letter left as „Citoviso <info@…>”): a mail
   * to US (house alerts, digests, operator notices, test samples to the owner) says so. Every other platform
   * mail whose recipient is a lead or a customer leaves as the recipient's COUNTRY's person from the country's
   * mailbox (personalizeMessage) — set nothing and a new letter type is covered too.
   */
  readonly party?: "house";
  readonly subject: string;
  /** Plain-text body (always present — the honest fallback). */
  readonly text: string;
  /** Optional HTML body. */
  readonly html?: string;
  /**
   * Display name for the From header (address stays ours — SPF/DKIM anchor).
   * Booking mail wears the TENANT'S name ("Vendégház X — Citoviso"): the guest
   * booked with the guesthouse, not with us (approved plan, 2026-09-06).
   */
  readonly fromName?: string;
  /**
   * The lead's sender-name arm on the cold lane (owner 2026-12-11, 50/50 measurement — countrySender.ts SENDER_ARMS):
   * "citoviso" → the From name is „Citoviso”; "orszag_nev" or absent → the country's person. The first letter carries
   * it from the experiment engine; every later letter to the lead gets the recorded arm at the send point
   * (personalizeMessage).
   */
  readonly senderArm?: SenderArm;
  /**
   * Cold lane only: the warm-up box this letter leaves from (src/outreach/warmSender.ts, Ferenc 2026-12-15 — HU from
   * ajanlat@citoviso.hu, the rest from ajanlat@citoviso.eu). The adapter logs in to the box (derived password) and
   * signs with the box's OWN domain; absent = the lane's box, as before.
   */
  readonly senderBox?: string;
  /**
   * Reply-To. For guest booking mail this is the TENANT's notify address, so the
   * guest's "Reply" reaches the host — the body says "válaszoljon erre a levélre",
   * and without this header that promise would route the answer to US.
   */
  readonly replyTo?: string;
  /**
   * From address override (e.g. foglalas@citoviso.com for booking traffic).
   * MUST be a verified alias of the sending account, else SMTP rejects it —
   * that is why it is opt-in per message, not a config-wide default.
   */
  readonly fromAddress?: string;
  /**
   * Optional extra headers (e.g. List-Unsubscribe / List-Unsubscribe-Post for
   * one-click unsubscribe — §C.1 at the mailbox-provider level).
   */
  readonly headers?: Readonly<Record<string, string>>;
  /** Optional attachments (CID-inline images: no remote fetch, no open-tracking). */
  readonly attachments?: readonly EmailAttachment[];
}

export interface SendResult {
  readonly id: string;
  /**
   * 'blocked' = the recipient sits on an IANA-reserved test domain, so the
   * message was written to outbox/ instead of the wire (see ReservedRecipientGuard).
   * Kept distinct from 'mock' so a caller that records the outcome (outreach,
   * prospect log) never reports a wire send that did not happen.
   */
  readonly provider: "mock" | "smtp" | "blocked";
}

export interface EmailSender {
  send(msg: EmailMessage): Promise<SendResult>;
}

const OUTBOX_DIR = path.resolve(process.cwd(), "outbox");

function safeSlug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}

/**
 * The pilot BCC address for THIS message, or null.
 *
 * During the pilot the owner wants to see everything the machine actually sends
 * (EMAIL_BCC). The audience gate is not a nicety: the same adapter also carries a
 * tenant's guest confirmations and review mails, and blind-copying those would
 * hand us third-party personal data. One choke point, one rule, no exceptions.
 */
function pilotCopyAddress(msg: EmailMessage): string | null {
  if (msg.audience === "guest") return null;
  // EMAIL_BCC may list several addresses („a@x, b@y”). Owner 2026-11-27: „innentől a visszavonásig minden kimenő
  // levélre BCC-be az én Gmail-es címemet is” — the cold lane included.
  const to = msg.to.trim().toLowerCase();
  const list = (config.emailBcc ?? "")
    .split(/[,;\s]+/)
    .map((a) => a.trim())
    .filter(Boolean)
    // Cold lane (getcitoviso.com): never to a Zoho (citoviso.com) mailbox — Zoho rejects every mail of this sender
    // (554 5.7.7 policy violation): 341 copies bounced 2026-11-18..22, and each bounce counts against the cold
    // sender's reputation (owner 2026-11-22). Any other mailbox (the owner's Gmail) gets the cold copy too.
    .filter((a) => msg.lane !== "cold" || !/@citoviso\.com$/i.test(a))
    .filter((a) => a.toLowerCase() !== to); // no self-copy
  return list.length ? list.join(", ") : null;
}

/** True when the message carries a tracked /p/ link (cold outreach, reminders). */
function carriesTrackedLink(msg: EmailMessage): boolean {
  return hasTrackedLink(msg.text) || (msg.html ? hasTrackedLink(msg.html) : false);
}

/**
 * The pilot BCC for messages WITHOUT a tracked link. A message with one gets a
 * separate own-view copy instead (PilotOwnViewCopy below): a blind copy is the
 * lead's message byte for byte, so the owner opening it counted as the lead's visit
 * (measured live, 2026-10-05).
 */
function pilotBcc(msg: EmailMessage): string | null {
  const addr = pilotCopyAddress(msg);
  if (!addr || carriesTrackedLink(msg)) return null;
  return addr;
}

/**
 * The separate pilot copy of a message that carries a tracked link: every /p/ page
 * link own-view marked, so the owner's open measures nothing. The List-Unsubscribe
 * headers are dropped — the owner's mailbox offering one-click unsubscribe on the
 * copy would opt the LEAD out. Subject marker = internal operator text, outside the
 * §B.18 customer-facing i18n scope (twin of pilotCopySmsText).
 */
export function pilotOwnViewCopy(msg: EmailMessage): EmailMessage | null {
  const addr = pilotCopyAddress(msg);
  if (!addr || !carriesTrackedLink(msg)) return null;
  const headers = Object.fromEntries(
    Object.entries(msg.headers ?? {}).filter(([k]) => !/^list-unsubscribe/i.test(k)),
  );
  return {
    ...msg,
    to: addr,
    subject: `[Másolat → ${msg.to}] ${msg.subject}`,
    text: markOwnViewLinks(msg.text),
    ...(msg.html ? { html: markOwnViewLinks(msg.html) } : {}),
    headers,
  };
}

/**
 * Sends the own-view copy AFTER the lead's message went out (a 'blocked' send is
 * not "went out"). A copy failure is logged and swallowed: it must never fail the
 * real send.
 */
class PilotOwnViewCopy implements EmailSender {
  constructor(private readonly inner: EmailSender) {}

  async send(msg: EmailMessage): Promise<SendResult> {
    const result = await this.inner.send(msg);
    // The digest itself (ownCopyDigest.ts) carries own-view links — it is never copied again.
    const isDigest = Boolean(msg.headers?.["X-Citoviso-Own-Copy-Digest"]);
    const copy = result.provider === "blocked" || isDigest ? null : pilotOwnViewCopy(msg);
    if (copy && msg.lane === "cold") {
      // 11-30 (coordinator): the cold lane's copy is a line of the hourly digest, not a second letter from the cold
      // account (the provider's spam filter refused letter and copy alike, 10:56 on) — ownCopyDigest.ts.
      try {
        const { ownCopyLine, queueOwnCopy } = await import("../outreach/ownCopyDigest.js");
        await queueOwnCopy(ownCopyLine(copy, msg));
      } catch (err) {
        console.error(`[pilot-copy] összesítő-sor hiba (${msg.to}):`, (err as Error).message);
      }
    } else if (copy) {
      try {
        await this.inner.send(copy);
      } catch (err) {
        console.error(`[pilot-copy] e-mail-másolat hiba (${msg.to}):`, (err as Error).message);
      }
    }
    return result;
  }
}

/**
 * The bare address out of a mailbox string: "Name <a@b>" → "a@b", "a@b" → "a@b".
 * OUTREACH_FROM may be a FULL mailbox; pairing that whole string with a display name
 * nests two mailboxes (Zoho: "553 Sender is not allowed to relay", FK-007).
 */
export function bareAddress(addr: string): string {
  return /<([^>]*)>/.exec(addr)?.[1]?.trim() ?? addr.trim();
}

/**
 * The From header line the mock outbox writes — the SAME mailbox the SMTP adapter
 * sends (Elek2 #24: the mock showed `"Citoviso" <Citoviso <x@y>>`).
 */
export function formatFrom(fromName: string | null | undefined, addr: string): string {
  return fromName ? `"${fromName}" <${bareAddress(addr)}>` : addr;
}

// ── Which mailbox a message leaves from (ADR-0529, owner 2026-11-30) ───────────────────────────────

const foldName = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Does this From (address or display name) carry the home sender's PERSONAL name (the owner's —
 * OUTREACH_FOLLOWUP_SENDER_NAME, never in the repo)? Each name word of ≥3 letters is looked for in the
 * local part and in the display name, accents and case aside.
 */
export function carriesHomePersonName(from: string, homeName: string = config.outreachFollowupSenderName): boolean {
  const words = foldName(homeName).split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  if (!words.length) return false;
  const addr = bareAddress(from);
  const local = foldName(addr.split("@")[0] ?? "");
  const display = foldName(from.replace(/<[^>]*>/, ""));
  return words.some((w) => local.includes(w) || (display !== foldName(addr) && display.includes(w)));
}

/**
 * The platform mailbox's From (customer mail, answers to replies): OUTREACH_FROM — but never a personal
 * mailbox of the owner (owner 2026-11-30: „a tulaj neve se a címben, se a kijelzett névben”): such a value
 * is replaced by the neutral support role, `Citoviso <SUPPORT_EMAIL>` (info@citoviso.com, an alias of the
 * same Zoho account — so the SMTP login may send as it).
 */
export function platformFrom(raw: string = config.outreachFrom): string {
  const v = (raw || "").trim();
  if (v && !carriesHomePersonName(v)) return v;
  return `Citoviso <${config.supportEmail}>`;
}

/** The resolved sending identity of one message. */
export interface SendFrom {
  /** The bare From address. */
  readonly address: string;
  /** country = the country's own cold mailbox · lane = the cold lane's box · fallback = the lane's box standing in for a country box not ready yet · platform = the platform mailbox. */
  readonly via: "country" | "lane" | "fallback" | "platform";
}

/**
 * THE rule of the From address (the SMTP adapter sends with it, the mock outbox writes it, the
 * country-mailbox-check guard measures it):
 *   · cold lane, From already a cold-domain mailbox (an answer leaving from where the reply came) → that box;
 *   · cold lane, the lead's country has its own mailbox → the LANE's seasoned box (COLD_OUTREACH_FROM, ajanlat@),
 *     the display name the country's person (coldDisplayName). ADR-0604, measured 2026-12-11 on a fresh Gmail with
 *     the same live letter, domain and IP: from nagy.judit@ (created 12-07, no history) → SPAM, text-only and with
 *     the brand name too; from ajanlat@ (live since 11-18) → Primary, with the country person's name too. The
 *     mailbox decides, not the name. The country boxes stay for reading replies and manual mail;
 *   · cold lane, a country (HU too; no country = HU) whose own box is not ready (not created / renamed /
 *     COLD_MAILBOX_* env missing) → NOT SENT: owner 2026-12-06 („Külön generált e-mail-címről, amit figyelünk
 *     megállás nélkül”) — the shared box never stands in. The house is alerted once per country per day and the
 *     machine tries to create the box (noteMailboxFallback), so the next letter goes;
 *   · cold lane, the country has no person's name of its own → NOT SENT (coldDisplayName);
 *   · everything else → the platform mailbox, neutral (platformFrom).
 */
export function resolveSendFrom(msg: Pick<EmailMessage, "lane" | "country" | "fromAddress">, laneOn: boolean): SendFrom {
  if (msg.lane === "cold" && laneOn) {
    if (msg.fromAddress && isColdDomainMailbox(msg.fromAddress)) {
      const box = bareMailbox(msg.fromAddress);
      if (box === bareMailbox(config.coldOutreach.from)) return { address: box, via: "lane" };
      // A country box needs COLD_MAILBOX_KEY to log in; without it (a process started before the env was set)
      // the answer goes from the lane's box instead of failing — the fallback rule, with its alert.
      if (config.coldOutreach.mailboxKey) return { address: box, via: "country" };
      if (msg.country) noteMailboxFallback(msg.country);
      return { address: bareMailbox(config.coldOutreach.from), via: "fallback" };
    }
    const cc = msg.country || SENDER_HOME_COUNTRY;
    const own = countryMailbox(cc);
    if (own) return { address: bareMailbox(config.coldOutreach.from), via: "lane" };
    if (mailboxRequired(cc)) {
      noteMailboxFallback(cc);
      throw new Error(`[email] hideg levél NEM ment ki: ${mailboxMissingReason(cc)}`); // i18n-exempt: operátori hiba
    }
    return { address: bareMailbox(config.coldOutreach.from), via: "lane" };
  }
  // An explicit platform alias (foglalas@ booking mail) stays — unless it is the owner's own mailbox.
  const explicit = msg.fromAddress && !carriesHomePersonName(msg.fromAddress) ? msg.fromAddress : "";
  return { address: bareAddress(explicit || platformFrom()), via: "platform" };
}

/**
 * THE display name of a lead letter. Owner 2026-12-06 („Minden ország saját személynév-specifikus feladóként
 * szerepel, és úgy megy ki a levél”) — every cold-lane letter shows the lead's COUNTRY's person (countrySenderName),
 * whatever name the builder passed (never the owner) — and owner 2026-12-11 („mérjünk: mostantól fele - fele menjen
 * országos egyedi név és citoviso. Hátha van eltérés”): a lead drawn to the „citoviso” arm (msg.senderArm) gets
 * „Citoviso” instead. With the lane on, a country without a name of its own does not send on either arm (the
 * measurement opens no country). Off the cold lane: the builder's name.
 */
export function coldDisplayName(msg: Pick<EmailMessage, "lane" | "country" | "fromName" | "senderArm">, laneOn: boolean): string | undefined {
  if (msg.lane !== "cold") return msg.fromName;
  const cc = msg.country || SENDER_HOME_COUNTRY;
  const name = countrySenderName(cc);
  if (name) return msg.senderArm === "citoviso" ? BRAND_SENDER_NAME : name;
  if (laneOn) throw new Error(`[email] hideg levél NEM ment ki: ${senderMissingReason(cc)}`); // i18n-exempt: operátori hiba
  return msg.fromName;
}

// ── THE send-point rule for lead and customer mail (owner 2026-12-06/07, ADR-0580 + its extension) ──────────────

/** Finds the country of a recipient address that belongs to a lead or a customer; null = nobody of ours. */
export type RecipientCountryResolver = (address: string) => Promise<string | null>;

/** The lead a recipient address belongs to (prospect / trial / tenant user / preview request), or null. */
async function dbRecipientLead(address: string): Promise<string | null> {
  // A list („a@x, b@y” — the invoice copy) is the first recipient's.
  const key = bareAddress(address.split(",")[0] ?? "").toLowerCase();
  if (!key) return null;
  const { db } = await import("../db/client.js");
  const { sql } = await import("kysely");
  const r = await sql<{ lead_id: string }>`
    select lead_id from (
      select p.lead_id, 1 as o from prospect p where lower(p.contact_email) = ${key}
      union all select f.lead_id, 2 from free_trial f where lower(f.contact_email) = ${key}
      union all select t.lead_id, 3 from tenant_user u join tenant t on t.id = u.tenant_id where lower(u.contact_email) = ${key}
      union all select m.lead_id, 4 from mock_request m where lower(m.contact) = ${key} and m.lead_id is not null
    ) x order by o limit 1`.execute(db);
  return r.rows[0]?.lead_id ?? null;
}

const dbRecipientCountry: RecipientCountryResolver = async (address) => {
  const leadId = await dbRecipientLead(address);
  if (!leadId) return null;
  const { countryOfLead } = await import("../country.js");
  return (await countryOfLead(leadId)) ?? SENDER_HOME_COUNTRY;
};

/** Finds the sender-name arm recorded for the lead a recipient address belongs to; null = none recorded. */
export type RecipientSenderArmResolver = (address: string) => Promise<SenderArm | null>;

const dbRecipientSenderArm: RecipientSenderArmResolver = async (address) => {
  const leadId = await dbRecipientLead(address);
  if (!leadId) return null;
  const { db } = await import("../db/client.js");
  const { sql } = await import("kysely");
  const r = await sql<{ variant_key: string }>`
    select sv.variant_key from outreach_send_variant sv join prospect p on p.id = sv.prospect_id
     where p.lead_id = ${leadId} and sv.dimension = 'sender' and sv.variant_key in ('orszag_nev', 'citoviso')
     order by sv.sent_at desc limit 1`.execute(db);
  const k = r.rows[0]?.variant_key;
  return isSenderArm(k) ? k : null;
};

let recipientSenderArm: RecipientSenderArmResolver = dbRecipientSenderArm;

/** Swap the sender-arm lookup (null = the DB one) — the guard runs without a DB. */
export function setRecipientSenderArmResolver(r: RecipientSenderArmResolver | null): void {
  recipientSenderArm = r ?? dbRecipientSenderArm;
}

/**
 * A cold letter without its arm takes the one recorded for its lead (owner 12-11: the later letters wear the same
 * name as the first). Nothing recorded (a lead first written before the measurement, a failed lookup) → the
 * country's person, as before.
 */
async function withSenderArm(msg: EmailMessage): Promise<EmailMessage> {
  if (msg.lane !== "cold" || msg.senderArm) return msg;
  try {
    const arm = await recipientSenderArm(msg.to);
    return arm ? { ...msg, senderArm: arm } : msg;
  } catch (err) {
    console.error(`[email] a feladónév-ág nem olvasható (${(err as Error).message}) — az ország személyneve megy`); // i18n-exempt: operátori napló
    return msg;
  }
}

let recipientCountry: RecipientCountryResolver = dbRecipientCountry;

/** Swap the recipient lookup (null = the DB one) — the guard runs without a DB. */
export function setRecipientCountryResolver(r: RecipientCountryResolver | null): void {
  recipientCountry = r ?? dbRecipientCountry;
}

/**
 * Every platform mail to a lead or a customer → the country's person from the country's mailbox: the message
 * goes on the cold lane with the recipient's country (coldDisplayName + resolveSendFrom then give the name and
 * the box, and REFUSE without either). The builder's own country wins; else the recipient address is looked up
 * (prospect / trial / tenant user / preview request). Untouched: guest mail (a tenant's guests), mail to us
 * (`party: "house"`), and an address that belongs to no lead or customer. A failed lookup leaves the mail as it
 * is (a house alert must not die on a DB hiccup) and says so in the log.
 */
export async function personalizeMessage(msg: EmailMessage): Promise<EmailMessage> {
  if (msg.audience !== "platform" || msg.party === "house") return msg;
  if (msg.lane === "cold" && msg.country) return withSenderArm(msg);
  let cc = msg.country ?? null;
  if (!cc) {
    try {
      cc = await recipientCountry(msg.to);
    } catch (err) {
      console.error(`[email] a címzett országa nem olvasható (${(err as Error).message}) — a levél a beállított feladóval megy`); // i18n-exempt: operátori napló
      return msg;
    }
  }
  if (!cc) return msg;
  return withSenderArm({ ...msg, lane: "cold", country: cc });
}

/** The send point: personalizes, then hands over (wraps every adapter — getEmailSender). */
export class PersonalSender implements EmailSender {
  constructor(private readonly inner: EmailSender) {}
  async send(msg: EmailMessage): Promise<SendResult> {
    return this.inner.send(await personalizeMessage(msg));
  }
}

/** Local adapter: writes an .eml-style file to outbox/ and logs it. */
class MockEmailSender implements EmailSender {
  async send(msg: EmailMessage): Promise<SendResult> {
    await mkdir(OUTBOX_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const id = `${stamp}-${safeSlug(msg.to)}`;
    // ADR-0529: the SAME From rule the SMTP adapter sends with (resolveSendFrom).
    const laneUp = Boolean(config.coldOutreach.smtpUrl && config.coldOutreach.from);
    const displayName = coldDisplayName(msg, laneUp);
    const resolved = resolveSendFrom(msg, laneUp);
    const fromAddr = resolved.address || "hello@citoviso.com";
    const from = displayName ? formatFrom(displayName, fromAddr) : resolved.via === "platform" && !msg.fromAddress ? platformFrom() : fromAddr;
    // Elek 10-12 N3: a header value is one line — the mock folds a stray CR/LF the way
    // nodemailer does in production, so a mock-based test never sees a forged header.
    const hv = (v: string): string => v.replace(/[\r\n]+/g, " ");
    const extra = Object.entries(msg.headers ?? {})
      .map(([k, v]) => `${k}: ${hv(String(v))}\n`)
      .join("");
    const attachNote = (msg.attachments ?? [])
      .map(
        (a) =>
          `X-Mock-Attachment: ${a.filename}${a.cid ? ` (cid:${a.cid})` : ""} ← ` +
          `${a.path ?? `${a.content?.length ?? 0} bájt memóriából`}\n`,
      )
      .join("");
    // For local eyeballing the mock adapter inlines CID images as file:// refs
    // (a real MIME multipart is the SMTP adapter's job).
    let body = msg.html ?? msg.text;
    for (const a of msg.attachments ?? []) {
      if (a.cid) body = body.replaceAll(`cid:${a.cid}`, `file://${a.path}`);
    }
    const bcc = pilotBcc(msg);
    const eml =
      `From: ${hv(from)}\n` +
      `To: ${hv(msg.to)}\n` +
      (msg.replyTo ? `Reply-To: ${hv(msg.replyTo)}\n` : "") +
      (bcc ? `Bcc: ${bcc}\n` : "") +
      `X-Citoviso-Audience: ${msg.audience}\n` +
      (msg.lane ? `X-Citoviso-Lane: ${msg.lane}\n` : "") +
      `Subject: ${hv(msg.subject)}\n` +
      extra +
      attachNote +
      `Content-Type: ${msg.html ? "text/html" : "text/plain"}; charset=utf-8\n\n` +
      body;
    await writeFile(path.join(OUTBOX_DIR, `${id}.eml`), eml, "utf8");
    console.log(`[email:mock] → ${hv(msg.to)} · "${hv(msg.subject)}" · outbox/${id}.eml`);
    return { id, provider: "mock" };
  }
}

/**
 * Real SMTP adapter (nodemailer). Requires SMTP_URL (smtp[s]://user:pass@host:port)
 * and OUTREACH_FROM on a verified sending domain (SPF/DKIM) — tulaj-external
 * prerequisites. Fails loudly at construction if either is missing, so a
 * misconfigured EMAIL_PROVIDER=smtp can never silently drop mail.
 */
class SmtpEmailSender implements EmailSender {
  private readonly transporter: Transporter;
  private readonly from: string;
  /** The cold-outreach lane's own transport + From (config.coldOutreach); null = no lane. */
  private readonly cold: { transporter: Transporter; from: string; dkim?: object } | null;
  /** ADR-0529: one transport per country mailbox (own login, the lane's host and DKIM key). */
  private readonly boxes = new Map<string, Transporter>();

  constructor() {
    if (!config.smtpUrl) {
      throw new Error(
        "EMAIL_PROVIDER=smtp but SMTP_URL is not set (smtp[s]://user:pass@host:port).",
      );
    }
    if (!config.outreachFrom) {
      throw new Error(
        "EMAIL_PROVIDER=smtp but OUTREACH_FROM is not set (sender address on the verified domain).",
      );
    }
    this.transporter = nodemailer.createTransport(config.smtpUrl);
    // ADR-0529: never the owner's personal mailbox as the visible sender (platformFrom).
    this.from = platformFrom();
    this.cold = SmtpEmailSender.coldTransport();
  }

  /**
   * The cold lane's transport, DKIM-signed with our own key when configured. Half a lane
   * (URL without From, selector without key file) fails LOUDLY at construction: a cold letter
   * silently falling back to the platform mailbox is the very thing the lane exists to prevent.
   */
  private static coldTransport(): { transporter: Transporter; from: string; dkim?: object } | null {
    const c = config.coldOutreach;
    if (!c.smtpUrl && !c.from) return null;
    if (!c.smtpUrl || !c.from) {
      throw new Error("COLD_OUTREACH_SMTP_URL and COLD_OUTREACH_FROM must be set together (the cold-outreach lane).");
    }
    if (Boolean(c.dkimSelector) !== Boolean(c.dkimKeyFile)) {
      throw new Error("COLD_OUTREACH_DKIM_SELECTOR and COLD_OUTREACH_DKIM_KEY_FILE must be set together.");
    }
    const domainName = bareAddress(c.from).split("@")[1] ?? "";
    if (!domainName) throw new Error("COLD_OUTREACH_FROM must be a mailbox on the cold domain (user@domain).");
    const dkim = c.dkimSelector
      ? { domainName, keySelector: c.dkimSelector, privateKey: readFileSync(c.dkimKeyFile, "utf8") }
      : undefined;
    // ⛔ NOT `createTransport({ url, dkim })`: when the object carries `url`, nodemailer (9.x,
    // lib/nodemailer.js) replaces the WHOLE object with the parsed URL and silently drops every
    // sibling key — the DKIM block included. Measured 2026-11-19: every cold letter of 11-18/19
    // left prod UNSIGNED (no DKIM-Signature in the bounced originals). The DKIM block rides as a
    // message DEFAULT instead (second argument), which the Mailer applies to every send.
    const transporter = nodemailer.createTransport(c.smtpUrl, dkim ? { dkim } : undefined);
    return { transporter, from: c.from, ...(dkim ? { dkim } : {}) };
  }

  /** The transport of one country mailbox: its own login (derived password), the lane's host and DKIM. */
  private boxTransport(address: string): Transporter {
    const hit = this.boxes.get(address);
    if (hit) return hit;
    const dkim = this.cold?.dkim;
    const t = nodemailer.createTransport(mailboxSmtpOptions(address) as SMTPTransport.Options, (dkim ? { dkim } : undefined) as SMTPTransport.Options | undefined);
    this.boxes.set(address, t);
    return t;
  }

  /**
   * The transport of one warm-up box (warmSender.ts): its own login (the derived password), the lane's host, and DKIM
   * signed with the BOX's domain (the lane's selector + key; the selector's TXT is on that zone). ⛔ Never citoviso.com.
   */
  private warmTransport(address: string): Transporter {
    const key = `warm:${address}`;
    const hit = this.boxes.get(key);
    if (hit) return hit;
    const domainName = address.split("@")[1] ?? "";
    if (!domainName || domainName === "citoviso.com" || domainName.endsWith(".citoviso.com")) {
      throw new Error(`[email] hideg levél NEM ment ki: a bemelegítő fiók (${address}) nem lehet a citoviso.com-on`); // i18n-exempt: operátori hiba
    }
    const dkim = this.cold?.dkim ? { ...(this.cold.dkim as Record<string, unknown>), domainName } : undefined;
    const t = nodemailer.createTransport(mailboxSmtpOptions(address) as SMTPTransport.Options, (dkim ? { dkim } : undefined) as SMTPTransport.Options | undefined);
    this.boxes.set(key, t);
    return t;
  }

  async send(original: EmailMessage): Promise<SendResult> {
    // Cold lane: the brand pictures as hosted images, no inline image part (Gmail spam, measured 2026-12-14 — hostedBrandImages.ts).
    const msg = hostBrandImages(original, config.coldOutreach.baseUrl || config.publicBaseUrl);
    const bcc = pilotBcc(msg);
    // ADR-0529: THE From rule (resolveSendFrom) — a country's own mailbox sends over its own login.
    const displayName = coldDisplayName(msg, Boolean(this.cold));
    const via = resolveSendFrom(msg, Boolean(this.cold));
    // Ferenc 2026-12-15: a warm-up box (warmSender.ts) sends this cold letter over its own login, signed with its domain.
    const warm = msg.lane === "cold" && this.cold && msg.senderBox ? bareMailbox(msg.senderBox) : "";
    const lane = warm
      ? { transporter: this.warmTransport(warm), from: warm }
      : via.via === "country"
        ? { transporter: this.boxTransport(via.address), from: via.address }
        : msg.lane === "cold" && this.cold
          ? this.cold
          : { transporter: this.transporter, from: this.from };
    const fromBare = warm ? warm : via.via === "platform" ? bareAddress(msg.fromAddress && via.address === bareAddress(msg.fromAddress) ? msg.fromAddress : lane.from) : via.address;
    // With a fromName only the BARE address may ride along (see bareAddress).
    const info = await lane.transporter
      .sendMail({
        from: displayName
          ? { name: displayName, address: fromBare }
          : via.via === "platform" && !msg.fromAddress ? lane.from : fromBare,
        to: msg.to,
        ...(msg.replyTo ? { replyTo: msg.replyTo } : {}),
        ...(bcc ? { bcc } : {}),
        subject: msg.subject,
        text: msg.text,
        ...(msg.html ? { html: msg.html } : {}),
        ...(msg.headers ? { headers: { ...msg.headers } } : {}),
        ...(msg.attachments?.length
          ? { attachments: msg.attachments.map((a) => ({ ...a })) }
          : {}),
      })
      .catch((e: { code?: string; responseCode?: number; message?: string }) => {
        // ADR-0374: a rejected login (EAUTH / 535) is a dead mail key, not one bad letter.
        // The alert's own mail then fails too — houseAlert falls back to the SMS.
        if (e?.code === "EAUTH" || e?.responseCode === 535) noteDeadKey("smtp", `${e.code ?? ""} ${e.responseCode ?? ""} ${e.message ?? ""}`.trim());
        throw e;
      });
    console.log(`[email:smtp${via.via === "country" ? `:${via.address}` : msg.lane === "cold" && this.cold ? ":cold" : ""}] → ${msg.to} · "${msg.subject}" · ${info.messageId}`);
    return { id: info.messageId ?? "smtp-sent", provider: "smtp" };
  }
}

// ── Reserved-recipient guard ──────────────────────────────────────────────────
//
// WHY THIS EXISTS (measured 2026-08-26): the local .env carries the real Zoho
// credentials, and the pre-commit gates run the REAL flows against the real DB
// (review-flow-check, module-config-check…). Their fixtures address fictional
// guests at example.com — a domain IANA publishes with a Null MX record (RFC
// 7505), i.e. one that can never accept mail. Every commit therefore posted a
// message that Zoho bounced back ("556 5.7.27 Null MX") into the owner's inbox.
// The cost is not the noise: a permanent-bounce rate on citoviso.com degrades
// the sending reputation of the very domain the cold outreach depends on.
//
// The guard lives HERE, in the one place every message passes, and not in the
// fixture scripts: a rule enforced per-file only covers the files someone
// remembered, and the next fixture would reopen the hole.
//
// Reserved per RFC 2606 (.test/.example/.invalid/.localhost + example.com/.net/.org),
// RFC 6761 and RFC 6762 (.local). NOT in scope: real-but-dead addresses and the
// scraped theme placeholders (info@domainem.hu, your@email.com) — those are
// scrub-contacts.mts's job.
const RESERVED_TLDS = new Set(["test", "example", "invalid", "localhost", "local"]);
const RESERVED_DOMAINS = new Set(["example.com", "example.net", "example.org", "localhost"]);

/** The domain part of one address, lowercased ('' when the address is malformed). */
function domainOf(address: string): string {
  const angled = /<([^>]*)>/.exec(address);
  const addr = (angled ? angled[1] : address).trim();
  const at = addr.lastIndexOf("@");
  if (at < 0) return "";
  return addr.slice(at + 1).trim().toLowerCase().replace(/\.$/, "");
}

/** True if this single address can never receive mail (IANA-reserved domain). */
export function isReservedAddress(address: string): boolean {
  const domain = domainOf(address);
  if (!domain) return false; // malformed → let SMTP reject it loudly, don't swallow
  if (RESERVED_DOMAINS.has(domain)) return true;
  for (const d of RESERVED_DOMAINS) {
    if (domain.endsWith(`.${d}`)) return true;
  }
  const tld = domain.slice(domain.lastIndexOf(".") + 1);
  return RESERVED_TLDS.has(tld);
}

/** Every reserved recipient in a To: header (comma-separated list included). */
export function reservedRecipients(to: string): string[] {
  return to
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && isReservedAddress(s));
}

/**
 * Wraps the real sender: a message addressed to a reserved test domain is
 * diverted to outbox/ instead of the wire. Loud on stdout — a diverted message
 * must never look like a delivered one.
 */
export class ReservedRecipientGuard implements EmailSender {
  constructor(
    private readonly inner: EmailSender,
    private readonly fallback: EmailSender = new MockEmailSender(),
  ) {}

  async send(msg: EmailMessage): Promise<SendResult> {
    const reserved = reservedRecipients(msg.to);
    if (reserved.length === 0) return this.inner.send(msg);
    console.warn(
      `[email:blocked] ${reserved.join(", ")} — foglalt teszt-domain (RFC 2606/6761), ` +
        `nem megy ki a hálózatra. Levél: "${msg.subject}" → outbox/`,
    );
    const result = await this.fallback.send(msg);
    return { id: result.id, provider: "blocked" };
  }
}

// ── Elek-guard (ADR-0095 ④) ──────────────────────────────────────────────────
//
// The machine tester presses REAL send buttons against the REAL local SMTP.
// The owner's rule ("minden esetben a saját emailcímére érkezzen") must be
// MECHANICAL, not procedural: under ELEK_RUN=1 (set by elek/bin/runner.mts for
// its in-process server) this layer REFUSES any recipient other than Elek's own
// address — a wrong scenario or a mislabeled surface cannot leak a mail.

/** Elek's own mailbox — the ONLY recipient allowed under ELEK_RUN. */
export const ELEK_ADDRESS = "elek@citoviso.com";

export function elekForbiddenRecipients(to: string): string[] {
  return to
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.toLowerCase() !== ELEK_ADDRESS);
}

/** Fail-closed wrapper: under ELEK_RUN only elek@citoviso.com may receive. */
export class ElekRecipientGuard implements EmailSender {
  constructor(private readonly inner: EmailSender) {}

  async send(msg: EmailMessage): Promise<SendResult> {
    const forbidden = elekForbiddenRecipients(msg.to);
    if (forbidden.length > 0) {
      throw new Error(
        `[email:elek-guard] TILTOTT címzett Elek-futás alatt: ${forbidden.join(", ")} — ` +
          `csak ${ELEK_ADDRESS} engedett (ADR-0095 ④). A levél NEM ment ki.`,
      );
    }
    return this.inner.send(msg);
  }
}

let cached: EmailSender | null = null;

/** The configured sender (env EMAIL_PROVIDER; defaults to the mock adapter). */
export function getEmailSender(): EmailSender {
  if (cached) return cached;
  // The own-view copy sits INSIDE the reserved-recipient guard: a diverted lead
  // message never reaches it, so no copy announces a mail that did not leave.
  // PersonalSender before the copy and the provider: they see the mail as it will leave (owner 2026-12-07). The
  // reserved-recipient guard stays outermost — it reads only the recipient, which personalizing never changes.
  const base: EmailSender =
    config.emailProvider === "smtp"
      ? new ReservedRecipientGuard(new PersonalSender(new PilotOwnViewCopy(new SmtpEmailSender())))
      : new PersonalSender(new PilotOwnViewCopy(new MockEmailSender()));
  // Outermost on purpose: the Elek rule wins over every provider, mock included.
  cached = process.env.ELEK_RUN === "1" ? new ElekRecipientGuard(base) : base;
  return cached;
}
