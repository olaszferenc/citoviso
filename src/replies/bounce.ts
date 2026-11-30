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
}

/**
 * The permanent failure a delivery-status notification reports, or null (a delay — 4.x.x — or not
 * a DSN). Reads the machine part (RFC 3464): Final-Recipient + Status, Action „failed” when given.
 */
export function parseBounce(raw: string, at: Date): Bounce | null {
  const rcpt = /^Final-Recipient:\s*rfc822;\s*<?([^\s<>;]+@[^\s<>;]+)>?/im.exec(raw)?.[1];
  const status = /^Status:\s*([245]\.\d{1,3}\.\d{1,3})/im.exec(raw)?.[1];
  const action = /^Action:\s*(\w+)/im.exec(raw)?.[1]?.toLowerCase();
  if (!rcpt || !status || !status.startsWith("5")) return null;
  if (action && action !== "failed") return null;
  return { address: rcpt.toLowerCase(), status, at };
}
