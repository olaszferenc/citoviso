// ONE LEAD, ONE DAY, ONE COLD LETTER (coordinator 2026-12-01: the „Nyugi-lak, Tiszakécske” lead got 131 cold
// letters from 07:00 UTC, ~2 minutes apart, alternating nyugilak@gmail.hu and nyugilak@gmail.com).
//
// The loop, measured on prod (journal + outreach_dispatch notes): BOTH addresses bounce 5.1.1. A bounce of
// the .hu letter re-queued the outreach to the lead's „corrected” address (.com: the provider-typo fix), the
// .com letter bounced, and its bounce took the lead's OTHER address — the .hu one — as the corrected address
// (bounceResend.correctedAddress only knew the failures of the same ingest batch). The „already marked for a
// resend” mark (dispatch note ÚJRAKÜLDÉS) was overwritten by the send's own note, so every next bounce was a
// first one again; the taken-back letter (email_sent_at lifted) never counted in the day's cap, and the
// address one-shot (emailAlreadyMailed) reads that same lifted stamp. Same shape for a sender-side spam
// rejection (applySenderBlocks re-queues to the SAME address: Káma vendégház, citromail, 9 letters).
//
// Every cold letter now leaves a row in cold_mail_log that is never lifted (0172). Three rules read it:
//   1. a lead gets ONE resend (to a corrected address, or the same one after a sender-side rejection);
//      when that letter fails too, the row is finally „not delivered” — held, done (oneResendUsed);
//   2. at most ONE cold letter to a lead and to an address within COLD_DAY_MS, whatever the path — a hard
//      guard inside the send's atomic claim, right before sendMail (dayGuardReason); a trip alerts the house
//      at once and the letter does not leave; the dispatch claim defers such rows so the guard rarely trips;
//   3. a DSN answers ITS OWN letter: by Message-ID when the DSN carries the original's, else by address and
//      time; a DSN about an older letter of a lead that has been written to since does nothing, and one DSN
//      counts once (bounceLetter).
import { sql, type Kysely, type Transaction } from "kysely";
import { db } from "../db/client.js";
import type { Database } from "../db/schema.js";
import { recipientKey } from "../email/address.js";

/** The bounce_status mark of a DSN that refused our provider's outbound IP from a blocklist (not the address's fault). */
export const LISTING_STATUS_PREFIX = "listing";
/** The window of the one-letter rule: a rolling day. */
export const COLD_DAY_MS = 24 * 3600_000;
/**
 * The bounce_status mark (bounced_at stays NULL) of a letter that left from a fresh country mailbox Gmail put in
 * spam (ADR-0604, owner 2026-12-11: „A mai spamekkel kezdjük, azokat küldjük ki újra”). Such a letter blocks no
 * resend: neither the one-letter day rule nor the one-resend rule counts it (like a blocklist refusal, ADR-0555).
 */
export const SPAM_MAILBOX_STATUS = "spam-mailbox";
/** …once its replacement left from the lane's box (sendOutreachMail replaceSpamLetter): claimed, never replaced twice. */
export const SPAM_MAILBOX_REPLACED = "spam-mailbox ok";
/** A DSN without the original's Message-ID answers a letter sent at most this long before it arrived. */
export const BOUNCE_MATCH_MS = 6 * 3600_000;
/** One house alert per lead within this time (a console click repeated must not become an SMS burst). */
export const DUP_ALERT_EVERY_MS = 6 * 3600_000;
export const DUP_ALERT_KEY = "cold_dup_guard_alerts";

export interface ColdLetter {
  readonly id: string;
  readonly leadId: string;
  readonly prospectId: string;
  readonly addressKey: string;
  readonly messageId: string | null;
  readonly resend: boolean;
  readonly sentAt: Date;
  readonly bouncedAt: Date | null;
  /** The DSN's status; `listing …` = the receiving server refused our provider's IP (bounceResend.LISTING_STATUS_PREFIX). */
  readonly bounceStatus?: string | null;
}

/** Pure: why one more cold letter to this lead / address must not leave now, or null. */
export function dayGuardReason(letters: readonly ColdLetter[], leadId: string, addressKey: string, now: Date): string | null {
  const recent = letters.filter((l) => !l.bounceStatus?.startsWith(SPAM_MAILBOX_STATUS) && now.getTime() - l.sentAt.getTime() < COLD_DAY_MS && l.sentAt.getTime() <= now.getTime() + 60_000);
  const sameLead = recent.find((l) => l.leadId === leadId);
  if (sameLead) {
    return `ez a lead 24 órán belül már kapott hideg levelet (${sameLead.sentAt.toISOString().slice(0, 16)} UTC) — naponta legfeljebb egy`; // i18n-exempt: operátori ok
  }
  const sameAddress = addressKey ? recent.find((l) => l.addressKey === addressKey) : undefined;
  if (sameAddress) {
    return `erre a címre 24 órán belül már ment hideg levél (${sameAddress.sentAt.toISOString().slice(0, 16)} UTC) — naponta legfeljebb egy`; // i18n-exempt: operátori ok
  }
  return null;
}

/** Pure: the lead already had its one resend (a resend row, or two letters at all) — the next failure is final. */
export function oneResendUsed(letters: readonly ColdLetter[], leadId: string): boolean {
  const own = letters.filter((l) => l.leadId === leadId);
  // ADR-0555 (coordinator 12-03): a letter the receiving server refused for our provider's IP (a blocklist) never reached the
  // address and says nothing of it — the daily retry of such a letter spends no resend.
  const real = own.filter((l) => !l.bounceStatus?.startsWith(LISTING_STATUS_PREFIX) && !l.bounceStatus?.startsWith(SPAM_MAILBOX_STATUS));
  return real.some((l) => l.resend) || real.length >= 2;
}

export type BounceMatch =
  | { readonly kind: "letter"; readonly letter: ColdLetter }
  | { readonly kind: "none" | "already" | "superseded"; readonly letter?: ColdLetter };

/**
 * Pure: the letter a permanent DSN answers. With the original's Message-ID: exactly that letter. Without:
 * the latest letter to the address sent within BOUNCE_MATCH_MS before the DSN. `already` = that letter's
 * bounce was handled; `superseded` = the lead got a later letter (a resend that may well have arrived) —
 * an old address's failure says nothing about it.
 */
export function bounceLetter(letters: readonly ColdLetter[], b: { address: string; at: Date; messageId?: string | null }): BounceMatch {
  const mid = normalizeMessageId(b.messageId);
  let hit: ColdLetter | undefined;
  if (mid) hit = letters.find((l) => normalizeMessageId(l.messageId) === mid);
  if (!hit) {
    const key = recipientKey(b.address);
    hit = letters
      .filter((l) => l.addressKey === key && l.sentAt.getTime() <= b.at.getTime() && b.at.getTime() - l.sentAt.getTime() <= BOUNCE_MATCH_MS)
      // a DSN naming a Message-ID we know belongs to that letter only — never to a sibling letter of the address
      .filter((l) => !mid || !l.messageId)
      .sort((x, y) => y.sentAt.getTime() - x.sentAt.getTime())[0];
  }
  if (!hit) return { kind: "none" };
  if (hit.bouncedAt) return { kind: "already", letter: hit };
  const later = letters.some((l) => l.leadId === hit!.leadId && l.id !== hit!.id && l.sentAt.getTime() > hit!.sentAt.getTime());
  if (later) return { kind: "superseded", letter: hit };
  return { kind: "letter", letter: hit };
}

export function normalizeMessageId(id: string | null | undefined): string | null {
  const s = (id ?? "").trim().toLowerCase().replace(/^<|>$/g, "");
  return s.includes("@") ? s : null;
}

type Row = { id: string; lead_id: string; prospect_id: string; address_key: string; message_id: string | null; resend: boolean; sent_at: Date | string; bounced_at: Date | string | null; bounce_status?: string | null };
// kysely reads a ColumnType column as its select type (Date); the rows are mapped through this one shape.
const toLetter = (r: Row | { sent_at: unknown; bounced_at: unknown; [k: string]: unknown }): ColdLetter => fromRow(r as Row);
const fromRow = (r: Row): ColdLetter => ({
  id: r.id,
  leadId: r.lead_id,
  prospectId: r.prospect_id,
  addressKey: r.address_key,
  messageId: r.message_id,
  resend: r.resend,
  sentAt: new Date(r.sent_at),
  bouncedAt: r.bounced_at ? new Date(r.bounced_at) : null,
  bounceStatus: r.bounce_status ?? null,
});
const COLS = ["id", "lead_id", "prospect_id", "address_key", "message_id", "resend", "sent_at", "bounced_at", "bounce_status"] as const;

/** Every logged letter of the lead, plus every letter to the address within the day window. */
export async function coldLettersFor(leadId: string, addressKey: string, q: Kysely<Database> | Transaction<Database> = db): Promise<ColdLetter[]> {
  const rows = await q
    .selectFrom("cold_mail_log")
    .select([...COLS])
    .where((eb) =>
      eb.or([
        eb("lead_id", "=", leadId),
        ...(addressKey ? [eb.and([eb("address_key", "=", addressKey), eb("sent_at", ">", new Date(Date.now() - COLD_DAY_MS))])] : []),
      ]),
    )
    .execute();
  return rows.map(toLetter);
}

/** The letters a DSN may answer: by Message-ID, or to the address within the match window — plus their leads' letters. */
export async function lettersForBounce(b: { address: string; at: Date; messageId?: string | null }): Promise<ColdLetter[]> {
  const key = recipientKey(b.address);
  const mid = normalizeMessageId(b.messageId);
  const direct = await db
    .selectFrom("cold_mail_log")
    .select([...COLS])
    .where((eb) =>
      eb.or([
        ...(mid ? [eb(sql<string>`lower(trim(both '<>' from message_id))`, "=", mid)] : []),
        eb.and([eb("address_key", "=", key), eb("sent_at", "<=", b.at), eb("sent_at", ">=", new Date(b.at.getTime() - BOUNCE_MATCH_MS))]),
      ]),
    )
    .execute();
  const leads = [...new Set(direct.map((r) => r.lead_id))];
  if (!leads.length) return [];
  const rows = await db.selectFrom("cold_mail_log").select([...COLS]).where("lead_id", "in", leads).execute();
  return rows.map(toLetter);
}

/** The addresses of the lead whose letters bounced (never a corrected address again). */
export async function bouncedAddressesOf(leadId: string): Promise<Set<string>> {
  const rows = await db.selectFrom("cold_mail_log").select("address_key").where("lead_id", "=", leadId).where("bounced_at", "is not", null).execute();
  return new Set(rows.map((r) => r.address_key));
}

/** The lead's one resend is used (read for the requeue paths). */
export async function leadResendUsed(leadId: string): Promise<boolean> {
  const rows = await db.selectFrom("cold_mail_log").select([...COLS]).where("lead_id", "=", leadId).execute();
  return oneResendUsed(rows.map(toLetter), leadId);
}

/** Stamp the DSN on its letter; false when another call got there first (one DSN counts once). */
export async function markLetterBounced(letterId: string, at: Date, status: string): Promise<boolean> {
  const r = await db
    .updateTable("cold_mail_log")
    .set({ bounced_at: at, bounce_status: status.slice(0, 16) })
    .where("id", "=", letterId)
    .where("bounced_at", "is", null)
    .executeTakeFirst();
  return Number(r.numUpdatedRows) > 0;
}

/** Inside the send's claim transaction: the row that makes the letter count before it leaves. */
export async function recordColdLetter(trx: Transaction<Database>, v: { leadId: string; prospectId: string; addressKey: string; resend: boolean; at: Date; senderBox?: string | null }): Promise<string> {
  const r = await trx
    .insertInto("cold_mail_log")
    .values({ lead_id: v.leadId, prospect_id: v.prospectId, address_key: v.addressKey, resend: v.resend, sent_at: v.at, ...(v.senderBox ? { sender_box: v.senderBox } : {}) })
    .returning("id")
    .executeTakeFirstOrThrow();
  return r.id;
}

export async function setLetterMessageId(letterId: string, messageId: string): Promise<void> {
  await db.updateTable("cold_mail_log").set({ message_id: messageId.slice(0, 300) }).where("id", "=", letterId).execute();
}

/** The send failed after the claim: the letter never left, so it does not count. */
export async function dropColdLetter(letterId: string): Promise<void> {
  await db.deleteFrom("cold_mail_log").where("id", "=", letterId).execute();
}

/**
 * SQL for the dispatch claim: no cold letter to this dispatch row's lead, or to its prospect's address, within
 * the day window — such a row stays queued, untouched, and is claimed once the day has passed.
 */
export const DISPATCH_DAY_FREE_SQL = sql<boolean>`not exists (
  select 1 from cold_mail_log c
  where c.sent_at > now() - interval '24 hours'
    and (c.lead_id = outreach_dispatch.lead_id
         or c.address_key in (select regexp_replace(lower(trim(p.contact_email)), '\\+[^@]*@', '@')
                              from prospect p where p.lead_id = outreach_dispatch.lead_id and p.contact_email is not null)))`;

/**
 * The guard tripped: one more letter to a lead / address within a day was about to leave. The house is told
 * at once (mail + SMS), at most once per lead within DUP_ALERT_EVERY_MS. Never throws.
 */
export async function alertDayGuard(v: { leadId: string; leadName: string; address: string; reason: string }, now: Date = new Date()): Promise<boolean> {
  try {
    const { getSetting, setSetting } = await import("../console/appSettings.js");
    let seen: Record<string, string> = {};
    try {
      seen = JSON.parse((await getSetting(DUP_ALERT_KEY)) ?? "{}") as Record<string, string>;
    } catch {
      seen = {};
    }
    const last = seen[v.leadId];
    if (last && now.getTime() - Date.parse(last) < DUP_ALERT_EVERY_MS) return false;
    const kept = Object.fromEntries(Object.entries(seen).filter(([, at]) => now.getTime() - Date.parse(at) < COLD_DAY_MS));
    await setSetting(DUP_ALERT_KEY, JSON.stringify({ ...kept, [v.leadId]: now.toISOString() }));
    console.error(`[cold-day-guard] ${v.leadName} → ${v.address}: ${v.reason} — a levél NEM ment ki`); // i18n-exempt: operátori napló
    const { alertHouse } = await import("../console/houseAlert.js");
    await alertHouse({
      tag: "cold-day-guard",
      subject: `Hideg levél MEGÁLLÍTVA — ${v.leadName}: második levél egy napon belül`, // i18n-exempt: ház-riasztás
      text:
        `${v.leadName} (${v.address}): ${v.reason}.\n\n` +
        `A küldés előtti őr megállította, a levél nem ment ki. Egy leadre és egy címre 24 órán belül legfeljebb egy hideg levél mehet, ` +
        `bármilyen úton (kiküldő, újraküldés, konzol). Ha ez ismétlődik, a kiküldő vagy az újraküldés lánca hibás — nézd meg a ` +
        `citoviso-outreach-dispatch naplóját és a lead kiküldési sorát.`, // i18n-exempt: ház-riasztás
      sms: true,
    });
    return true;
  } catch (e) {
    console.error(`[cold-day-guard] riasztás hiba: ${(e as Error).message}`);
    return false;
  }
}
