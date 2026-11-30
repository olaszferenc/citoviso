// A LETTER THAT NEVER ARRIVED GOES AGAIN, TO THE RIGHT ADDRESS (coordinator 11-30: the letter of
// 08:46 went to „e-mailaranyoroszlanpanzio@invitel.hu” and bounced — the lodging never got it).
// It is not a second contact: the recipient was never reached. Two signals say so:
//   · the address itself — a label glued in front (leadEmails.ts emailLabelSuspect), repaired by
//     the maintain tick (scraper/emailLabelRepair.ts);
//   · a permanent bounce (DSN Status 5.x.x) in the cold lane's mailbox, read by the replies
//     collector (scripts/replies-collect.mts) and posted to /api/replies/ingest.
// When the lead has a DIFFERENT usable address (the label cut off, or another address of the
// lead), the same outreach is re-queued (autoDispatch.ts requeueResend — every gate runs again,
// the contacted gate excepted for this row) with the prospect's recipient set to it. Without one,
// the sent row says so in its note; nothing is guessed.
import { db } from "../db/client.js";
import { sql } from "kysely";
import { recipientKey, recipientKeySql } from "../email/address.js";
import { isValidEmail, leadEmails, stripEmailLabel } from "../email/leadEmails.js";
import { typoFixedAddress } from "../email/typoDomain.js";
import { RESEND_NOTE_PREFIX, requeueResend } from "./autoDispatch.js";
import type { Bounce } from "../replies/bounce.js";

export const BOUNCE_NOTE_PREFIX = "VISSZAPATTANT";
export { parseBounce, type Bounce } from "../replies/bounce.js";

/** The lead's usable address other than the failed one: the label cut off, else another of its addresses. */
export function correctedAddress(failed: string, raw: Parameters<typeof leadEmails>[0], alsoFailed: ReadonlySet<string> = new Set()): string | null {
  const bad = recipientKey(failed);
  // A permanent bounce is the „does not deliver” proof the provider-typo rule waits for (typoDomain.ts).
  const label = stripEmailLabel(failed);
  const candidates = [label, typoFixedAddress(label) ?? label, ...leadEmails(raw).flatMap((e) => [e, typoFixedAddress(e) ?? e])];
  for (const c of candidates) {
    const k = recipientKey(c);
    if (k && k !== bad && !alsoFailed.has(k) && isValidEmail(c)) return c;
  }
  return null;
}

export interface ResendOutcome {
  readonly resent: number;
  readonly noAddress: number;
  readonly refused: number;
}

/**
 * The letter to `failed` did not reach the lead: re-queue the same outreach to the corrected
 * address, or note on the sent row that there is none. Idempotent: a row already marked for a
 * resend or already noted is left alone.
 */
export async function resendNotDelivered(prospectId: string, failed: string, why: string, alsoFailed: ReadonlySet<string> = new Set()): Promise<"resent" | "no-address" | "refused"> {
  const p = await db
    .selectFrom("prospect")
    .innerJoin("lead", "lead.id", "prospect.lead_id")
    .select(["prospect.id as id", "prospect.lead_id as leadId", "prospect.email_sent_at as sentAt", "lead.raw as raw"])
    .where("prospect.id", "=", prospectId)
    .executeTakeFirst();
  if (!p?.sentAt) return "refused";
  const row = await db.selectFrom("outreach_dispatch").select(["id", "status", "note"]).where("lead_id", "=", p.leadId).executeTakeFirst();
  if (!row || row.status !== "sent" || row.note?.startsWith(RESEND_NOTE_PREFIX) || row.note?.startsWith(BOUNCE_NOTE_PREFIX)) return "refused";
  const to = correctedAddress(failed, p.raw as Parameters<typeof leadEmails>[0], alsoFailed);
  if (!to) {
    await db
      .updateTable("outreach_dispatch")
      .set({ note: `${BOUNCE_NOTE_PREFIX} (${why}; ${failed}) — a leadnek nincs másik használható e-mail-címe`.slice(0, 1000) })
      .where("id", "=", row.id)
      .execute();
    return "no-address";
  }
  const r = await requeueResend(p.leadId, "gép", `nem kézbesült: ${why}; ${failed} → ${to}`);
  if (!r.ok) {
    console.log(`[bounce-resend] ${p.leadId}: nem küldjük újra — ${r.reason}`);
    return "refused";
  }
  await db.updateTable("prospect").set({ contact_email: to }).where("id", "=", r.prospectId).execute();
  return "resent";
}

/** The collector's bounces → the sent prospects they belong to → resend or note. */
export async function applyBounces(bounces: readonly Bounce[]): Promise<ResendOutcome> {
  let resent = 0;
  let noAddress = 0;
  let refused = 0;
  const failedKeys = new Set(bounces.map((b) => recipientKey(b.address)));
  for (const b of bounces) {
    const key = recipientKey(b.address);
    if (!key) continue;
    const ps = await db
      .selectFrom("prospect")
      .select(["id", "contact_email", "email_sent_at"])
      .where("email_sent_at", "is not", null)
      .where("email_sent_at", "<=", b.at)
      .where(sql<boolean>`${recipientKeySql("contact_email")} = ${key}`)
      .execute();
    for (const p of ps) {
      const o = await resendNotDelivered(p.id, p.contact_email!, `visszapattant ${b.status}`, failedKeys);
      if (o === "resent") resent++;
      else if (o === "no-address") noAddress++;
      else refused++;
    }
  }
  return { resent, noAddress, refused };
}
