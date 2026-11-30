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
/**
 * The bounce rule this server applies, echoed to the replies collector on every ingest reply:
 * 2 = a sender-side spam rejection is told apart from the address's failure (applySenderBlocks).
 */
export const BOUNCE_RULE = 2;
export { isSenderBlock, parseBounce, type Bounce } from "../replies/bounce.js";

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
  /** Sender-side spam rejections (bounce.ts senderBlock): the letters put back on the list, unsent. */
  readonly senderBlock?: SenderBlockOutcome;
}

export interface SenderBlockOutcome {
  /** Dispatch rows put back to queued („nem kézbesült, újraküldhető”). */
  readonly requeued: number;
  /** Rows requeueResend refused (answered, viewed, customer, already marked …) or no sent letter matched. */
  readonly refused: number;
  /** True when THIS call turned the cold sending switch off. */
  readonly switchedOff: boolean;
}

/**
 * How old a sender-block may be and still turn the sending off. A rescan of the mailbox (the
 * collector re-reads 14 days when its rule changes) must not switch the lane off on yesterday's
 * blocks after the owner turned it back on; the requeue itself has no age limit.
 */
export const SENDER_BLOCK_SWITCH_FRESH_MS = 12 * 3600_000;
/** The letter a sender-block DSN answers was sent at most this long before the DSN arrived. */
export const SENDER_BLOCK_MATCH_MS = 6 * 3600_000;

/**
 * A SENDER-side spam rejection (2026-11-30, the provider's eXpurgate filter: „554 5.7.1 This mail
 * is identified as spam”) is no fault of the lead's address — the letter never arrived and every
 * next letter would fail the same way, and each one lowers the sending account's standing further.
 * So: (1) the cold sending switch (outreach_auto.enabled, in the DB) goes OFF, with a log line and a
 * house alert (mail + SMS) — only a person turns it back on, after the provider lifted the block;
 * (2) every lead the rejected letters were addressed to goes back on the list unsent
 * (requeueResend: status queued, the e-mail stamp lifted — so it is not in the day's count — and
 * the ÚJRAKÜLDÉS note), waiting behind the switch. The owner's copies trip the switch the same way
 * (no lead matches them, nothing to requeue).
 */
export async function applySenderBlocks(blocks: readonly Bounce[], now: Date = new Date()): Promise<SenderBlockOutcome> {
  if (!blocks.length) return { requeued: 0, refused: 0, switchedOff: false };
  const { getAutoDispatchSettings, setAutoDispatchSettings } = await import("./autoDispatch.js");
  const fresh = blocks.filter((b) => now.getTime() - b.at.getTime() <= SENDER_BLOCK_SWITCH_FRESH_MS);
  let switchedOff = false;
  if (fresh.length && (await getAutoDispatchSettings()).enabled) {
    await setAutoDispatchSettings({ enabled: false });
    switchedOff = true;
  }
  let requeued = 0;
  let refused = 0;
  const done = new Set<string>();
  for (const b of blocks) {
    const key = recipientKey(b.address);
    if (!key) continue;
    const ps = await db
      .selectFrom("prospect")
      .select(["id", "lead_id"])
      .where("email_sent_at", "is not", null)
      .where("email_sent_at", "<=", b.at)
      .where("email_sent_at", ">=", new Date(b.at.getTime() - SENDER_BLOCK_MATCH_MS))
      .where(sql<boolean>`${recipientKeySql("contact_email")} = ${key}`)
      .execute();
    for (const p of ps) {
      if (done.has(p.lead_id)) continue;
      done.add(p.lead_id);
      const r = await requeueResend(p.lead_id, "gép", `nem kézbesült: a küldő szolgáltató spamnek minősítette (${b.status}); ${b.address}`);
      if (r.ok) requeued++;
      else refused++;
    }
  }
  const last = blocks.reduce((a, b) => (b.at > a.at ? b : a));
  const line = `${blocks.length} feladó-oldali spam-elutasítás (utolsó ${last.at.toISOString().slice(0, 16)}, ${last.status}: ${last.diagnostic ?? "—"}); ${requeued} lead vissza a sorba, ${refused} nem`;
  console.log(`[sender-block] ${line}${switchedOff ? "; a hideg kiküldés KIKAPCSOLVA" : ""}`); // i18n-exempt: operátori napló
  if (switchedOff) {
    const { alertHouse } = await import("../console/houseAlert.js");
    await alertHouse({
      tag: "cold-sender-block",
      subject: "Hideg kiküldés LEÁLLÍTVA — a küldő szolgáltató spamnek minősíti a leveleket", // i18n-exempt: ház-riasztás
      text:
        `${line}.\n\nA levelek nem jutottak el a címzettekhez: a kimenő szűrő a levelet (vagy a feladót) spamnek minősítette, ` +
        `nem a címzett címe a hibás. Az érintett leadek „ÚJRAKÜLDÉS” jelöléssel visszakerültek a sorba, és a napi keretbe nem számítanak. ` +
        `A kiküldő kapcsolója KI: amíg a szolgáltató nem oldja fel a tiltást, ne kapcsold vissza. Visszakapcsolás: outreach-dispatch.mts on.`, // i18n-exempt: ház-riasztás
      sms: true,
    });
  }
  return { requeued, refused, switchedOff };
}

/**
 * The letter to `failed` did not reach the lead: re-queue the same outreach to the corrected
 * address; without one, take the letter back all the same (owner 11-30: what was not delivered is
 * never counted as sent) — the prospect's e-mail stamp lifted, the row `held` with the bounce note,
 * so neither the day's count, nor the report, nor the brake counts it. Idempotent: a row no longer
 * `sent`, or already marked for a resend, is left alone. A row an earlier rule only NOTED
 * (VISSZAPATTANT, still `sent`) is taken back now.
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
  if (!row || row.status !== "sent" || row.note?.startsWith(RESEND_NOTE_PREFIX)) return "refused";
  const to = correctedAddress(failed, p.raw as Parameters<typeof leadEmails>[0], alsoFailed);
  if (!to) {
    const r = await requeueResend(p.leadId, "gép", why, {
      holdNote: `${BOUNCE_NOTE_PREFIX} (${why}; ${failed}) — nem kézbesült, nem számít kiküldöttnek; a leadnek nincs másik használható e-mail-címe`,
    });
    if (!r.ok) {
      console.log(`[bounce-resend] ${p.leadId}: nem vesszük vissza — ${r.reason}`);
      return "refused";
    }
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
  // A sender-side rejection is not the address's failure: its own path, never a corrected address.
  const blocks = bounces.filter((b) => b.senderBlock);
  const recipientBounces = bounces.filter((b) => !b.senderBlock);
  const senderBlock = blocks.length ? await applySenderBlocks(blocks) : undefined;
  const failedKeys = new Set(recipientBounces.map((b) => recipientKey(b.address)));
  for (const b of recipientBounces) {
    const key = recipientKey(b.address);
    if (!key) continue;
    const ps = await db
      .selectFrom("prospect")
      .select(["id", "contact_email", "email_sent_at"])
      .where("email_sent_at", "is not", null)
      .where("email_sent_at", "<=", b.at)
      // the DSN answers a letter of the last hours — never a much older one to the same address (a 14-day re-read)
      .where("email_sent_at", ">=", new Date(b.at.getTime() - SENDER_BLOCK_MATCH_MS))
      .where(sql<boolean>`${recipientKeySql("contact_email")} = ${key}`)
      .execute();
    for (const p of ps) {
      const o = await resendNotDelivered(p.id, p.contact_email!, `visszapattant ${b.status}`, failedKeys);
      if (o === "resent") resent++;
      else if (o === "no-address") noAddress++;
      else refused++;
    }
  }
  return { resent, noAddress, refused, ...(senderBlock ? { senderBlock } : {}) };
}
