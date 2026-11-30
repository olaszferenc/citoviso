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
}

/**
 * The wording of a content / sender-reputation rejection. Matched on the diagnostic only: the
 * address-type failures (5.1.x unknown user, 5.2.2 mailbox full, „Access denied”, relay refused)
 * never carry it. Covers eXpurgate („identified as spam”), Gmail („likely unsolicited mail”,
 * „low reputation”), Microsoft („blocked using …”), Spamhaus / blocklist answers.
 */
const SENDER_BLOCK_WORDS =
  /\b(?:spam|unsolicited|expurgate|bulk mail|(?:low|poor|bad) reputation|reputation of the (?:sender|domain|ip)|block ?list(?:ed)?|black ?list(?:ed)?|listed (?:at|on|in|by)|blocked using|content (?:rejected|policy)|message content rejected)\b/i;

/** True when a permanent failure's diagnostic says the SENDER / content was refused, not the address. */
export function isSenderBlock(status: string, diagnostic: string | null): boolean {
  if (!diagnostic || !status.startsWith("5.")) return false;
  return SENDER_BLOCK_WORDS.test(diagnostic);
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
  return { address: rcpt.toLowerCase(), status, at, senderBlock: isSenderBlock(status, diagnostic), diagnostic };
}
