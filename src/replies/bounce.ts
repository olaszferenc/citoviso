// A delivery-status notification (RFC 3464) read for its permanent failure — pure, no DB: the
// replies collector (scripts/replies-collect.mts) runs it on the Debian box, the server acts on the
// result (outreach/bounceResend.ts).

export interface Bounce {
  /** The recipient the DSN names (Final-Recipient). */
  readonly address: string;
  /** The DSN status („5.1.1”). */
  readonly status: string;
  /** When the bounce arrived. */
  readonly at: Date;
  /**
   * True when the failure is about the SENDER, not the address: the message was classified as spam
   * (by our own provider's outbound filter or by the receiving side). The address is fine — the
   * letter itself never arrived. 2026-11-30: from 10:56 the cold lane's provider (eleven eXpurgate
   * outbound filter) answered every letter with „554 5.7.1 This mail is identified as spam” — 64
   * leads and 65 owner copies; read as an address failure, each lead was marked bounced.
   */
  readonly senderBlock: boolean;
  /** The Diagnostic-Code text (one line, trimmed), when the DSN gives one. */
  readonly diagnostic: string | null;
  /**
   * Which sender block (null when none): `filter` = a spam / content verdict on OUR message (the provider's
   * outbound eXpurgate filter, 11-30 10:56) — every next letter fails the same way; `listing` = the RECEIVING
   * server refused the provider's outbound IP from a blocklist (11-30 16:48: „Client host 45.13.137.47 blocked
   * using cbl.mailcore.net”) — one receiver's view of a shared IP, not a verdict on us.
   */
  readonly blockKind: SenderBlockKind | null;
  /**
   * The Message-ID of OUR letter the DSN returns (its text/rfc822-headers or message/rfc822 part), when given —
   * never the DSN's own Message-ID. 2026-12-01: the server pairs the bounce with that very letter
   * (outreach/coldMailLog.ts), so an old address's failure never marks a later, delivered letter.
   */
  readonly messageId?: string | null;
}

export type SenderBlockKind = "filter" | "listing";

/**
 * An IP-blocklist answer (RBL / DNSBL: Spamhaus, CBL, Barracuda, SpamCop …) — checked FIRST: „spamhaus” is no spam verdict.
 * STRONG = the server names the list it used; that alone is a listing.
 */
const LISTING_STRONG = /\b(?:blocked using|dnsbl|rbl)\b|\b(?:cbl|spamhaus|barracuda|spamcop|sorbs|uceprotect)/i;
/**
 * WEAK = a word a listing answer uses, but so do other answers (12-04 08:20 / 08:24, the cold lane stopped on two of them):
 * „In case of abuse reports, use the inbox LISTED AT abuse.net” under a plain spam verdict, and a generic „550 … the account
 * or domain may not exist, they MAY BE BLACKLISTED, or missing the proper dns entries”. A weak word counts only when it is
 * not hedged (may / might / could / possibly) and not about the abuse-report inbox (abuseWeakSpan).
 */
const LISTING_WEAK = /\b(?:listed (?:at|on|in|by)|block ?list(?:ed)?|black ?list(?:ed)?)\b/gi;
const HEDGE_BEFORE = /\b(?:may|might|could|possibly|perhaps|or)\b[^.;]{0,25}$/i;
const ABUSE_INBOX = /\b(?:abuse|report|inbox|false.?positive)/i;

function weakListing(diagnostic: string): boolean {
  for (const m of diagnostic.matchAll(LISTING_WEAK)) {
    const at = m.index ?? 0;
    const before = diagnostic.slice(Math.max(0, at - 40), at);
    const around = diagnostic.slice(Math.max(0, at - 30), at + m[0].length + 30);
    if (HEDGE_BEFORE.test(before) || ABUSE_INBOX.test(around)) continue;
    return true;
  }
  return false;
}

/**
 * The wording of a content / sender-reputation rejection. Matched on the diagnostic only: the
 * address-type failures (5.1.x unknown user, 5.2.2 mailbox full, „Access denied”, relay refused)
 * never carry it. Covers eXpurgate („identified as spam”), Gmail („likely unsolicited mail”,
 * „low reputation”). The blocklist answers are LISTING_STRONG / weakListing (checked first).
 */
const SENDER_BLOCK_WORDS =
  /\b(?:spam|unsolicited|expurgate|bulk mail|(?:low|poor|bad) reputation|reputation of the (?:sender|domain|ip)|content (?:rejected|policy)|message content rejected)\b/i;

/** The sender block a permanent failure's diagnostic reports, or null (the address's own failure). */
export function senderBlockKind(status: string, diagnostic: string | null): SenderBlockKind | null {
  if (!diagnostic || !status.startsWith("5.")) return null;
  if (LISTING_STRONG.test(diagnostic)) return "listing";
  // An explicit spam verdict is the filter's, whatever weak word follows it.
  if (SENDER_BLOCK_WORDS.test(diagnostic)) return "filter";
  return weakListing(diagnostic) ? "listing" : null;
}

/** True when a permanent failure's diagnostic says the SENDER / content was refused, not the address. */
export function isSenderBlock(status: string, diagnostic: string | null): boolean {
  return senderBlockKind(status, diagnostic) !== null;
}

/**
 * The permanent failure a delivery-status notification reports, or null (a delay — 4.x.x — or not
 * a DSN). Reads the machine part (RFC 3464): Final-Recipient + Status, Action „failed” when given,
 * Diagnostic-Code (folded continuation lines joined).
 */
export function parseBounce(raw: string, at: Date): Bounce | null {
  const rcpt = /^Final-Recipient:\s*rfc822;\s*<?([^\s<>;]+@[^\s<>;]+)>?/im.exec(raw)?.[1];
  const status = /^Status:\s*([245]\.\d{1,3}\.\d{1,3})/im.exec(raw)?.[1];
  const action = /^Action:\s*(\w+)/im.exec(raw)?.[1]?.toLowerCase();
  if (!rcpt || !status || !status.startsWith("5")) return null;
  if (action && action !== "failed") return null;
  const diagRaw = /^Diagnostic-Code:[ \t]*(.*(?:\r?\n[ \t]+.*)*)/im.exec(raw)?.[1];
  const diagnostic = diagRaw ? diagRaw.replace(/\s+/g, " ").trim().slice(0, 300) || null : null;
  const blockKind = senderBlockKind(status, diagnostic);
  return { address: rcpt.toLowerCase(), status, at, senderBlock: blockKind !== null, diagnostic, blockKind, messageId: originalMessageId(raw) };
}

/** The returned original's Message-ID: the first one AFTER the returned-headers part starts, or null. */
export function originalMessageId(raw: string): string | null {
  const part = /^Content-Type:\s*(?:text\/rfc822-headers|message\/rfc822)\b/im.exec(raw);
  if (!part) return null;
  const m = /^Message-ID:[ \t]*(?:\r?\n[ \t]+)?(<[^<>\s]+@[^<>\s]+>)/im.exec(raw.slice(part.index + part[0].length));
  return m ? m[1]!.slice(0, 300) : null;
}
