// THE OWNER'S COPIES OF THE COLD LETTERS, ONCE AN HOUR (coordinator 2026-11-30).
//
// Until 11-30 every cold letter went out TWICE from the cold account within a second: the lead's
// letter and the owner's own-view copy (email/sender.ts pilotOwnViewCopy) — the same body, the same
// picture, to the owner's Gmail. That day, from 10:56, the provider's outbound filter (eleven
// eXpurgate) refused every letter as spam: 64 leads and 65 copies. The copies doubled the account's
// volume of near-identical mail, and the owner's mailbox received the same message dozens of times.
//
// So the cold lane's copy is no longer a letter: it is a line in a digest (subject, recipient, the
// own-view `?sajat=1` link — markOwnViewLinks stays), and the digest goes out once an hour on the
// PLATFORM lane (the cold account carries only the leads' letters). Storage: one app_setting row,
// a JSON array appended atomically; the flush takes the whole array in one transaction.

import { sql } from "kysely";
import { db } from "../db/client.js";
import { budapestHhmm } from "../text/budapestTime.js";
import type { EmailMessage } from "../email/sender.js";

export const OWN_COPY_DIGEST_KEY = "own_copy_digest";
/** The oldest waiting line goes out at most this late. */
export const OWN_COPY_DIGEST_EVERY_MS = 60 * 60_000;
/** The header that marks the digest itself — the copy wrapper never copies it again. */
export const OWN_COPY_DIGEST_HEADER = "X-Citoviso-Own-Copy-Digest";

export interface OwnCopyLine {
  /** When the lead's letter went out (ISO). */
  readonly at: string;
  /** The copy's recipient(s) — the EMAIL_BCC addresses the cold copy may go to. */
  readonly copyTo: string;
  /** The lead's address. */
  readonly leadTo: string;
  readonly subject: string;
  /** The letter's own-view page links (`?sajat=1`), images left out. */
  readonly links: readonly string[];
}

/** The own-view page links of a marked copy body: every `…sajat=1` URL, pictures and duplicates out. */
export function ownViewLinksOf(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/https?:\/\/[^\s"'<>]+[?&]sajat=1\b/g)) {
    const url = m[0];
    if (/\.(?:jpe?g|png|webp|gif|avif)\?/i.test(url)) continue;
    if (!out.includes(url)) out.push(url);
  }
  return out;
}

/** One digest line out of the marked copy (pilotOwnViewCopy's result) and the lead's original letter. */
export function ownCopyLine(copy: EmailMessage, lead: EmailMessage, at: Date = new Date()): OwnCopyLine {
  return { at: at.toISOString(), copyTo: copy.to, leadTo: lead.to, subject: lead.subject, links: ownViewLinksOf(copy.text) };
}

/** Appends one line, atomically (an upsert that concatenates the JSON arrays in the database). */
export async function queueOwnCopy(line: OwnCopyLine): Promise<void> {
  await db
    .insertInto("app_setting")
    .values({ key: OWN_COPY_DIGEST_KEY, value: JSON.stringify([line]) })
    .onConflict((oc) =>
      oc.column("key").doUpdateSet({
        value: sql<string>`(coalesce(nullif(app_setting.value, '')::jsonb, '[]'::jsonb) || excluded.value::jsonb)::text`,
        updated_at: sql<Date>`now()`,
      }),
    )
    .execute();
}

const hhmm = (iso: string): string => budapestHhmm(new Date(iso));

/** The digest letter of one copy address (operator text — outside the §B.18 customer scope). */
export function digestMessage(copyTo: string, lines: readonly OwnCopyLine[]): EmailMessage {
  const first = lines[0]!;
  const last = lines[lines.length - 1]!;
  const body = lines
    .map((l, i) => `${i + 1}. ${hhmm(l.at)} → ${l.leadTo}\n   ${l.subject}\n${l.links.map((u) => `   ${u}`).join("\n") || "   (nincs oldal-link)"}`)
    .join("\n\n");
  return {
    to: copyTo,
    audience: "platform",
    party: "house",
    subject: `[Másolat-összesítő] ${lines.length} hideg levél, ${hhmm(first.at)}–${hhmm(last.at)}`,
    text: `A hideg sávon kiment levelek (a linkek saját nézésként jelöltek, a lead mérését nem érintik):\n\n${body}\n`,
    headers: { [OWN_COPY_DIGEST_HEADER]: "1" },
  };
}

/**
 * Sends the waiting lines when the oldest is an hour old (or `force`). The lines are taken in one
 * transaction (row locked, then deleted), so two timers never send them twice; a failed send puts
 * them back. Returns how many lines went out.
 */
export async function flushOwnCopyDigest(now: Date = new Date(), opts: { force?: boolean } = {}): Promise<number> {
  const taken = await db.transaction().execute(async (trx) => {
    const row = await trx.selectFrom("app_setting").select("value").where("key", "=", OWN_COPY_DIGEST_KEY).forUpdate().executeTakeFirst();
    if (!row?.value) return null;
    let lines: OwnCopyLine[];
    try {
      lines = JSON.parse(row.value) as OwnCopyLine[];
    } catch {
      lines = [];
    }
    if (!Array.isArray(lines) || !lines.length) {
      await trx.deleteFrom("app_setting").where("key", "=", OWN_COPY_DIGEST_KEY).execute();
      return null;
    }
    const oldest = Math.min(...lines.map((l) => Date.parse(l.at)).filter((t) => !Number.isNaN(t)));
    if (!opts.force && now.getTime() - oldest < OWN_COPY_DIGEST_EVERY_MS) return null;
    await trx.deleteFrom("app_setting").where("key", "=", OWN_COPY_DIGEST_KEY).execute();
    return lines;
  });
  if (!taken) return 0;
  const byTo = new Map<string, OwnCopyLine[]>();
  const ordered = [...taken].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  for (const l of ordered) byTo.set(l.copyTo, [...(byTo.get(l.copyTo) ?? []), l]);
  const { getEmailSender } = await import("../email/sender.js");
  let sent = 0;
  for (const [to, lines] of byTo) {
    try {
      await getEmailSender().send(digestMessage(to, lines));
      sent += lines.length;
    } catch (e) {
      console.error(`[own-copy-digest] az összesítő nem ment ki (${to}): ${(e as Error).message} — a sorok visszakerülnek`); // i18n-exempt: operátori napló
      for (const l of lines) await queueOwnCopy(l);
    }
  }
  if (sent) console.log(`[own-copy-digest] ${sent} hideg levél másolata egy összesítőben`); // i18n-exempt: operátori napló
  return sent;
}
