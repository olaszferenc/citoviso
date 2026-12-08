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
import { recipientKey } from "../email/address.js";
import { isValidEmail, leadEmails, stripEmailLabel } from "../email/leadEmails.js";
import { typoFixedAddress } from "../email/typoDomain.js";
import { RESEND_NOTE_PREFIX, requeueResend } from "./autoDispatch.js";
import type { Bounce } from "../replies/bounce.js";
import { LISTING_STATUS_PREFIX, bounceLetter, bouncedAddressesOf, leadResendUsed, lettersForBounce, markLetterBounced, type BounceMatch } from "./coldMailLog.js";

export const BOUNCE_NOTE_PREFIX = "VISSZAPATTANT";
/**
 * The bounce rule this server applies, echoed to the replies collector on every ingest reply:
 * 2 = a sender-side spam rejection is told apart from the address's failure (applySenderBlocks).
 */
export const BOUNCE_RULE = 3;
/**
 * 3 = ADR-0555 (coordinator 12-03): the collector re-reads 14 days ONCE (the 11-30/12-01 DSNs read before the letter log
 * existed — 54 leads of the 11-30 eXpurgate window still counted as sent); a refusal of our provider's IP (listing) waits and
 * is retried daily (LISTING_WAIT_PREFIX); a sender-side refusal handled later than LATE_BLOCK_MS goes to the owner's page.
 */
export const LISTING_WAIT_PREFIX = "VÁR (IP-tiltólista)"; // = delivered.ts UNDELIVERED_LISTING_NOTE_PREFIX
/** A sender-side refusal read this long after it arrived is no fresh lane event: the lead's resend goes to the owner's page. */
export const LATE_BLOCK_MS = 24 * 3600_000;
/** A listing-refused letter is retried this long after the refusal (coordinator 12-03: once a day). */
export const LISTING_RETRY_MS = 24 * 3600_000;
export { isSenderBlock, parseBounce, senderBlockKind, type Bounce } from "../replies/bounce.js";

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
 * THE IP-LISTING RULE (coordinator 11-30 16:48: ONE „554 5.7.1 Client host 45.13.137.47 blocked using
 * cbl.mailcore.net” switched the lane off — one receiving server's view of the provider's shared outbound
 * IP, not a verdict on us). A listing stops the lane only when it is wide: within the last hour at least
 * LISTING_STOP_DOMAINS different recipient domains refused us this way, or at least LISTING_STOP_SHARE of
 * the hour's cold letters (and never on a single one — LISTING_STOP_MIN_HITS).
 * The share rule also needs LISTING_STOP_SHARE_DOMAINS different domains (owner 12-08, „nem mennek ki az emailek”): at 11:15
 * two citromail.hu refusals out of 9 paced letters (22%, „blocked using cbl.mailcore.net” — that provider's own list) switched
 * the whole lane off for hours. One domain's own list is narrow by definition: its letters wait and retry daily (ADR-0555).
 */
export const LISTING_WINDOW_MS = 3600_000;
export const LISTING_STOP_DOMAINS = 3;
export const LISTING_STOP_SHARE = 0.1;
export const LISTING_STOP_MIN_HITS = 2;
export const LISTING_STOP_SHARE_DOMAINS = 2;
/** The listing hits of the last hour (+ when the house was last told without a stop), in app_setting. */
export const LISTING_LOG_KEY = "cold_listing_bounces";

export interface ListingHit {
  readonly at: string;
  readonly address: string;
  readonly domain: string;
}

export type ListingVerdict =
  | { readonly stop: true; readonly why: string }
  | { readonly stop: false; readonly why: string };

/** Pure: does the last hour's listing pattern stop the lane? `sentLastHour` = the cold letters of that hour. */
/**
 * A filter verdict on OUR sending, not on one recipient's taste: the provider's outbound filter (eXpurgate, 11-30 10:56) or a
 * reputation / unsolicited verdict of a large provider (Gmail). Every next letter fails the same way — the lane stops at once.
 */
export function wideFilter(diagnostic: string | null | undefined): boolean {
  return /\b(?:expurgate|identified as spam|unsolicited|(?:low|poor|bad) reputation|reputation of the (?:sender|domain|ip))\b/i.test(diagnostic ?? "");
}

export function judgeListing(hits: readonly ListingHit[], sentLastHour: number, now: Date): ListingVerdict {
  const recent = hits.filter((h) => now.getTime() - Date.parse(h.at) <= LISTING_WINDOW_MS);
  const addresses = new Set(recent.map((h) => h.address));
  const domains = new Set(recent.map((h) => h.domain));
  const share = sentLastHour > 0 ? addresses.size / sentLastHour : 0;
  const pct = `${Math.round(share * 100)}%`;
  const basis = `az utolsó órában ${addresses.size} cím, ${domains.size} címzett-domain (${[...domains].join(", ")}), a ${sentLastHour} hideg levél ${pct}-a`;
  if (domains.size >= LISTING_STOP_DOMAINS) return { stop: true, why: `${basis} — legalább ${LISTING_STOP_DOMAINS} különböző domain` };
  if (addresses.size >= LISTING_STOP_MIN_HITS && domains.size >= LISTING_STOP_SHARE_DOMAINS && share >= LISTING_STOP_SHARE) {
    return { stop: true, why: `${basis} — legalább ${LISTING_STOP_SHARE * 100}%, ${domains.size} domainen` };
  }
  return { stop: false, why: basis };
}

async function readListingLog(): Promise<{ hits: ListingHit[]; alertAt: string | null }> {
  const row = await db.selectFrom("app_setting").select("value").where("key", "=", LISTING_LOG_KEY).executeTakeFirst();
  try {
    const v = row?.value ? (JSON.parse(row.value) as { hits?: ListingHit[]; alertAt?: string | null }) : {};
    return { hits: Array.isArray(v.hits) ? v.hits : [], alertAt: v.alertAt ?? null };
  } catch {
    return { hits: [], alertAt: null };
  }
}

async function writeListingLog(v: { hits: ListingHit[]; alertAt: string | null }): Promise<void> {
  const { setSetting } = await import("../console/appSettings.js");
  await setSetting(LISTING_LOG_KEY, JSON.stringify(v));
}

/** The cold letters of the last hour: still sent, or taken back as not delivered (requeueResend keeps last_attempt_at). */
async function coldLettersSince(since: Date): Promise<number> {
  const r = await db
    .selectFrom("outreach_dispatch")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("last_attempt_at", ">=", since)
    .where((eb) => eb.or([eb("status", "=", "sent"), eb("note", "like", `${RESEND_NOTE_PREFIX} (nem kézbesült%`), eb("note", "like", `${BOUNCE_NOTE_PREFIX} (%`), eb("note", "like", `${LISTING_WAIT_PREFIX} (%`)]))
    .executeTakeFirstOrThrow();
  return Number(r.n);
}

/**
 * A SENDER-side rejection is no fault of the lead's address — the letter never arrived. Two kinds
 * (bounce.ts blockKind), told apart in the log line and the alert:
 *   · `filter` — a spam / content verdict on OUR message (2026-11-30 10:56, the provider's eXpurgate
 *     filter: „554 5.7.1 This mail is identified as spam”): every next letter fails the same way and each
 *     one lowers the account's standing, so a FRESH one turns the cold sending switch (outreach_auto.enabled,
 *     DB) OFF at once — mail + SMS alert; only a person turns it back on;
 *   · `listing` — the receiving server refused the provider's outbound IP from a blocklist (CBL, Spamhaus …):
 *     the lane stops only on the wide pattern (judgeListing); below it the house gets a mail (at most hourly)
 *     about the IP listing and the lane runs on.
 * Either way every lead the rejected letter was addressed to goes back on the list unsent (requeueResend:
 * queued, ÚJRAKÜLDÉS (nem kézbesült: …), the e-mail stamp lifted — not in the day's count).
 */
export async function applySenderBlocks(blocks: readonly Bounce[], now: Date = new Date()): Promise<SenderBlockOutcome> {
  if (!blocks.length) return { requeued: 0, refused: 0, switchedOff: false };
  const { getAutoDispatchSettings, setAutoDispatchSettings } = await import("./autoDispatch.js");
  // 12-04 08:20 (villa-pavlinka.com: one small host's „Spam message rejected”): one RECIPIENT's own filter says nothing
  // about the next recipient — it is judged by breadth with the listings; only a verdict on our sending itself (the provider's
  // outbound filter, a reputation verdict — wideFilter) stops the lane at once.
  const filters = blocks.filter((b) => b.blockKind !== "listing" && wideFilter(b.diagnostic));
  const listings = blocks.filter((b) => b.blockKind === "listing" || !wideFilter(b.diagnostic));

  // Requeue first: the listing share counts the taken-back letters too.
  let requeued = 0;
  let refused = 0;
  const done = new Set<string>();
  for (const b of blocks) {
    const key = recipientKey(b.address);
    if (!key) continue;
    // 2026-12-01: the DSN answers ITS OWN letter (coldMailLog.bounceLetter), once. A listing is marked as such: it spends no resend.
    const letter = await claimBouncedLetter(b, b.blockKind === "listing" ? `${LISTING_STATUS_PREFIX} ${b.status}` : b.status);
    if (!letter) {
      refused++;
      continue;
    }
    if (done.has(letter.leadId)) continue;
    done.add(letter.leadId);
    const why = b.blockKind === "listing" ? `a címzett szervere feketelistán látja a küldő IP-t (${b.status})` : `a küldő szolgáltató spamnek minősítette (${b.status})`;
    const late = now.getTime() - b.at.getTime() > LATE_BLOCK_MS;
    // ONE resend per lead: when it was already used, the letter is taken back for good (held), not re-queued.
    // ADR-0555: a listing waits and is retried daily (releaseListingWaits); a spam verdict read late goes to the owner's page
    // as a fresh offer (autoDispatch.releaseResendDecisionHolds: the „TARTVA: újraküldés” hold, its exclusions, his Mehet).
    const r = (await leadResendUsed(letter.leadId))
      ? await requeueResend(letter.leadId, "gép", why, { holdNote: finalHoldNote(why, b.address) })
      : b.blockKind === "listing"
        ? await requeueResend(letter.leadId, "gép", why, { holdNote: listingWaitNote(why, b.address, b.at) })
        : late
          ? await requeueResend(letter.leadId, "gép", why, { holdNote: `TARTVA: újraküldés (${why}; ${b.address}; ${b.at.toISOString().slice(0, 16)}, késve feldolgozva) — a tulaj lapján, friss ajánlatként` })
          : await requeueResend(letter.leadId, "gép", `nem kézbesült: ${why}; ${b.address}`);
    if (r.ok) requeued++;
    else refused++;
  }

  const freshFilters = filters.filter((b) => now.getTime() - b.at.getTime() <= SENDER_BLOCK_SWITCH_FRESH_MS);
  let listingVerdict: ListingVerdict | null = null;
  let listingAlertDue = false;
  const freshListings = listings.filter((b) => now.getTime() - b.at.getTime() <= LISTING_WINDOW_MS);
  if (freshListings.length) {
    const log = await readListingLog();
    const seen = new Set(log.hits.map((h) => `${h.address}|${h.at}`));
    const hits = [
      ...log.hits,
      ...freshListings
        .map((b) => ({ at: b.at.toISOString(), address: b.address, domain: b.address.split("@")[1] ?? "" }))
        .filter((h) => !seen.has(`${h.address}|${h.at}`)),
    ].filter((h) => now.getTime() - Date.parse(h.at) <= LISTING_WINDOW_MS);
    listingVerdict = judgeListing(hits, await coldLettersSince(new Date(now.getTime() - LISTING_WINDOW_MS)), now);
    listingAlertDue = !listingVerdict.stop && (!log.alertAt || now.getTime() - Date.parse(log.alertAt) >= LISTING_WINDOW_MS);
    await writeListingLog({ hits, alertAt: listingAlertDue ? now.toISOString() : log.alertAt });
  }

  const stopFor = freshFilters.length ? "filter" : listingVerdict?.stop ? "listing" : null;
  let switchedOff = false;
  if (stopFor && (await getAutoDispatchSettings()).enabled) {
    await setAutoDispatchSettings({ enabled: false });
    switchedOff = true;
  }

  const last = blocks.reduce((x, y) => (y.at > x.at ? y : x));
  const line =
    `${filters.length} spam-ítélet (a szolgáltató vagy a címzett szűrője) és ${listings.length} IP-feketelistás elutasítás ` +
    `(utolsó ${last.at.toISOString().slice(0, 16)}, ${last.status}: ${last.diagnostic ?? "—"}); ${requeued} lead vissza a sorba, ${refused} nem` +
    (listingVerdict ? `; feketelista: ${listingVerdict.why}` : "");
  console.log(`[sender-block] ${line}${switchedOff ? `; a hideg kiküldés KIKAPCSOLVA (${stopFor})` : ""}`); // i18n-exempt: operátori napló
  const { alertHouse } = await import("../console/houseAlert.js");
  if (switchedOff && stopFor === "filter") {
    await alertHouse({
      tag: "cold-sender-block",
      subject: "Hideg kiküldés LEÁLLÍTVA — a leveleinket spamnek minősítik", // i18n-exempt: ház-riasztás
      text:
        `${line}.

Eset: SPAM-ÍTÉLET a levelünkre (pl. a szolgáltató kimenő eXpurgate-szűrője: „identified as spam”). ` +
        `Minden további levél ugyanígy bukna, ezért a kiküldő kapcsolója KI. Az érintett leadek „ÚJRAKÜLDÉS” jelöléssel visszakerültek a sorba, ` +
        `a napi keretbe nem számítanak. Visszakapcsolás csak a tiltás feloldása után: outreach-dispatch.mts on.`, // i18n-exempt: ház-riasztás
      sms: true,
    });
  } else if (switchedOff && stopFor === "listing") {
    await alertHouse({
      tag: "cold-sender-block",
      subject: "Hideg kiküldés LEÁLLÍTVA — a küldő IP széles körben feketelistán", // i18n-exempt: ház-riasztás
      text:
        `${line}.

Eset: IP-FEKETELISTA, széles körben (${listingVerdict!.why}). A címzett szerverek a szolgáltató kimenő IP-jét listán látják ` +
        `(nem a levél tartalmát ítélik meg). A kiküldő kapcsolója KI; az érintett leadek visszakerültek a sorba. Teendő: a szolgáltatónál ` +
        `kérni az IP delistázását vagy másik kimenő IP-t. Visszakapcsolás: outreach-dispatch.mts on.`, // i18n-exempt: ház-riasztás
      sms: true,
    });
  } else if (listingAlertDue) {
    await alertHouse({
      tag: "cold-ip-listing",
      subject: "Hideg levél: a küldő IP egy címzettnél feketelistán — a kiküldés megy tovább", // i18n-exempt: ház-riasztás
      text:
        `${line}.

Eset: IP-FEKETELISTA, szűk körben (${listingVerdict!.why}). Egy-egy címzett szerver a szolgáltató kimenő IP-jét ` +
        `listán látja (pl. CBL); ez nem ítélet a levelünkre, a kiküldés NEM áll le. Az érintett lead „ÚJRAKÜLDÉS” jelöléssel visszakerült a sorba. ` +
        `Leáll, ha egy órán belül ${LISTING_STOP_DOMAINS} különböző domain, vagy legalább ${LISTING_STOP_SHARE_DOMAINS} domainen a levelek ${LISTING_STOP_SHARE * 100}%-a így bukik.`, // i18n-exempt: ház-riasztás
      sms: false,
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
  // ONE resend per lead (coordinator 2026-12-01, Nyugi-lak: .hu and .com both bounced and each was the
  // other's „corrected” address — 131 letters): once the lead had its resend, the next failure is final.
  if (await leadResendUsed(p.leadId)) {
    const r = await requeueResend(p.leadId, "gép", why, { holdNote: finalHoldNote(why, failed) });
    if (!r.ok) {
      console.log(`[bounce-resend] ${p.leadId}: nem vesszük vissza — ${r.reason}`);
      return "refused";
    }
    return "no-address";
  }
  // Every address of the lead that ever bounced is out, not only this batch's.
  const everFailed = new Set([...alsoFailed, ...(await bouncedAddressesOf(p.leadId))]);
  const to = correctedAddress(failed, p.raw as Parameters<typeof leadEmails>[0], everFailed);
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
    // 2026-12-01: the DSN answers ITS OWN letter — by Message-ID, else the latest letter to the address of the
    // last hours (never a much older one: a 14-day re-read) — and only while it is the lead's latest letter.
    const letter = await claimBouncedLetter(b);
    if (!letter) {
      refused++;
      continue;
    }
    const p = await db.selectFrom("prospect").select(["id", "email_sent_at"]).where("id", "=", letter.prospectId).executeTakeFirst();
    if (!p?.email_sent_at) {
      refused++;
      continue;
    }
    const o = await resendNotDelivered(p.id, b.address, `visszapattant ${b.status}`, failedKeys);
    if (o === "resent") resent++;
    else if (o === "no-address") noAddress++;
    else refused++;
  }
  return { resent, noAddress, refused, ...(senderBlock ? { senderBlock } : {}) };
}

/** The held note of a letter whose one resend was already used: final „not delivered”. */
export function finalHoldNote(why: string, address: string): string {
  return `${BOUNCE_NOTE_PREFIX} (${why}; ${address}) — VÉGLEG nem kézbesült: a lead egyszeri újraküldése már elment, több levél nem megy; nem számít kiküldöttnek`;
}

/**
 * The cold letter this DSN answers, stamped as bounced (one DSN counts once), or null: no such letter, its
 * bounce already handled, or the lead was written to since (an old address's failure says nothing about a
 * later letter that may well have arrived).
 */
async function claimBouncedLetter(b: Bounce, status: string = b.status): Promise<Extract<BounceMatch, { kind: "letter" }>["letter"] | null> {
  const m = bounceLetter(await lettersForBounce(b), b);
  if (m.kind !== "letter") {
    if (m.kind === "superseded") console.log(`[bounce-resend] ${b.address} (${b.status}): a leadnek azóta későbbi levele ment — ez a DSN nem érinti`); // i18n-exempt: operátori napló
    return null;
  }
  return (await markLetterBounced(m.letter.id, b.at, status)) ? m.letter : null;
}

/** ADR-0555: the held note of a letter our provider's IP was refused for; the ISO time is when the retry clock started. */
export function listingWaitNote(why: string, address: string, at: Date): string {
  return `${LISTING_WAIT_PREFIX} (${why}; ${address}) — nem kézbesült, nem számít kiküldöttnek; naponta egyszer újrapróbáljuk · ${at.toISOString()}`;
}

/**
 * ADR-0555 (coordinator 12-03: „a mailcore-domainekre menő levél a mai bukás után várjon, és naponta egyszer próbáljon”):
 * a letter held for a listing goes back on the send queue LISTING_RETRY_MS after the refusal, as the lead's resend
 * (RESEND_NOTE_PREFIX — the owner's yes already covers it); a listing never spends the one resend (coldMailLog.oneResendUsed).
 */
export async function releaseListingWaits(now: Date = new Date()): Promise<number> {
  const rows = await db.selectFrom("outreach_dispatch").select(["id", "note"]).where("status", "=", "held").where("note", "like", `${LISTING_WAIT_PREFIX}%`).execute();
  let n = 0;
  for (const r of rows) {
    const at = Date.parse((r.note ?? "").split(" · ").pop() ?? "");
    if (!Number.isFinite(at) || now.getTime() - at < LISTING_RETRY_MS) continue;
    const u = await db
      .updateTable("outreach_dispatch")
      .set({ status: "queued", attempts: 0, note: `${RESEND_NOTE_PREFIX} (nem kézbesült: IP-tiltólista utáni napi újrapróba; ${new Date(at).toISOString().slice(0, 16)})` })
      .where("id", "=", r.id)
      .where("status", "=", "held")
      .where("note", "=", r.note)
      .executeTakeFirst();
    n += Number(u.numUpdatedRows ?? 0);
  }
  return n;
}
