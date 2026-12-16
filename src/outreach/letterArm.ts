// THE LETTER SPLIT ON REAL RECIPIENTS (Production 2026-12-15, Ferenc's decision: „FELEZÉS valódi címzetteken”).
//
// The rest of the 12-14 resend goes out in two arms, alternating lead by lead, and every letter's arm is recorded
// (letter_ab_arm, migration 0195):
//   a — the letter that left on 2026-12-06, byte for byte as the 12-06 code built it (measured 2026-12-15: the 12-06
//       build 360496b0 and today's build of the same lead differ in exactly two things): the bare label link
//       https://<label>.citoviso.com (no code, ADR-0578 came on 12-07) and no trial-login block (ADR-0593, 12-08).
//       The From name is always the country's person; the address stays the lane's box (ajanlat@); the brand
//       pictures stay hosted (no CID part — the 12-14 finding stands).
//   b — today's letter, unchanged.
//   c — (Production 2026-12-15, 0196) the a letter's TEXT part sent by hand-free browser from the citoviso@gmail.com
//       account (Gmail web, a new message): the bare label link, no trial login, the subject the same, the From the
//       account's name. No open pixel in it — its measure is the plan view. Sent and recorded outside the send path
//       (the operator script); the send path itself only ever builds a or b.
//   d — (Production 2026-12-15 afternoon, 0197) the a letter, from the same box (ajanlat@), with ONE change: no
//       *.citoviso.com address in it. The plan link moves to https://getcitoviso.com/p/<label>/<token> (the lead's own
//       code, so the plan view stays measured; the channel tag kept), every other citoviso.com address (open pixel,
//       unsubscribe, privacy, footer) to the same path on getcitoviso.com — the same server answers both hosts. Why:
//       after 12-07 every contact source's opens fell at once, and the *.citoviso.com link is the one element the
//       arms still share. (The c arm went to Spam in the seed boxes, 2026-12-15 16:35, and was stopped.)
// The measure is the arm's real recipients only: Gmail and non-Gmail opens, plan views within 150 minutes. A test
// box is no evidence. The a arm's bare link opens the plan only for a lead recorded here (legacyProspectTokenForLabel).

import type { Transaction } from "kysely";
import type { Database } from "../db/schema.js";

/** The one split this module serves so far: the 12-06 letter against today's, on the 12-14 resend. */
export const LETTER_1206_EXPERIMENT = "level1206-20261215";

/** The arms the send path builds (sendOutreachMail). */
export type LetterArm = "a" | "b";
/** Every recorded arm: c is sent from the Gmail account, d is the a letter on getcitoviso.com (see above). */
export type RecordedLetterArm = LetterArm | "c" | "d";

export interface LetterArmChoice {
  readonly experiment: string;
  readonly arm: RecordedLetterArm;
}

export function isLetterArm(v: unknown): v is LetterArm {
  return v === "a" || v === "b";
}

export function isRecordedLetterArm(v: unknown): v is RecordedLetterArm {
  return v === "a" || v === "b" || v === "c" || v === "d";
}

/** The arm sent through the operator's own deliverer (the Gmail account), never our SMTP. */
export function armNeedsDeliverer(arm: RecordedLetterArm): boolean {
  return arm === "c";
}

/** The host the d arm's links move to (the marketing host: no *.citoviso.com in the letter). */
export const D_ARM_HOST = "https://getcitoviso.com";

/**
 * The d arm's body (text or HTML): the a letter with every citoviso.com address moved to getcitoviso.com. The bare
 * label link (with its channel tag, if any) becomes the lead's coded page `…/p/<label>/<token>[?e]`; every other
 * `https://citoviso.com/…` address keeps its path on the other host, and the visible „citoviso.com” text reads
 * „getcitoviso.com”. The brand pictures are hosted on the same host by the send path (hostBrandImages). Pure.
 */
export function dArmText(body: string, v: { label: string; token: string }, host: string = D_ARM_HOST): string {
  const esc = (x: string): string => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const label = esc(v.label);
  // the bare label link and (Production 2026-12-16) the coded one `<label>.citoviso.com/<token>` alike
  return body
    .replace(new RegExp(`https?://${label}\\.citoviso\\.com/?(?:${esc(v.token)}/?)?(\\?(?:[a-z]|sajat=1)(?![A-Za-z0-9_=&%-]))?(?![A-Za-z0-9_/?#.-])`, "g"), (_m, tag: string | undefined) => `${host}/p/${v.label}/${v.token}${tag ?? ""}`)
    .replace(/https?:\/\/(?:www\.)?citoviso\.com(?![a-z0-9.-])/g, host)
    // the visible brand address (the footer link's text) too: no citoviso.com anywhere in the letter
    .replace(/(?<![a-z0-9.@\/-])citoviso\.com(?![a-z0-9.-])/gi, host.replace(/^https?:\/\//, ""));
}

/**
 * The host a warm-up box's letter links to (owner 2026-12-16 evening: „A bemelegítő levél minden linkje a SAJÁT küldő
 * domainjén legyen … 0 citoviso.com és 0 getcitoviso.com a levélben”): `https://<the box's domain>`. Pure.
 */
export function warmLinkHost(box: string): string {
  return `https://${box.trim().toLowerCase().split("@")[1] ?? ""}`;
}

/** A citoviso.com OR getcitoviso.com address left in a warm-up box's letter (text, HTML or a header value). Pure. */
export function warmLinkLeftover(body: string): boolean {
  return /citoviso\.com/i.test(body);
}

/** A citoviso.com address left in a d arm body (any host, any form — the arm's one promise). Pure. */
export function dArmLeftover(body: string): boolean {
  return /(?<![a-z0-9-])(?:[a-z0-9-]+\.)?citoviso\.com/i.test(body.replace(/getcitoviso\.com/gi, ""));
}

/**
 * Why a send's letter-split options are not valid (operator language), or null. The arm must be a / b / c with an
 * experiment; the c arm needs its own deliverer (`deliver`) and a / b / d never take one; no arm on the correction letter.
 */
export function letterArmProblem(arm: LetterArmChoice | null, hasDeliver: boolean, fixLetter: boolean): string | null {
  if (!arm) return hasDeliver ? "saját kézbesítő csak a levél-felezés c ágával jár" : null; // i18n-exempt: operátori ok
  if (!isRecordedLetterArm(arm.arm) || !arm.experiment || fixLetter || armNeedsDeliverer(arm.arm) !== hasDeliver) {
    return "a levél-felezés ága érvénytelen (a / b / c / d; a c ág csak saját kézbesítővel, a többi nélküle)"; // i18n-exempt: operátori ok
  }
  return null;
}

/** The three-way split of fresh leads (Production 2026-12-15): lead by lead a, b, c, a, b, c … Pure. */
export function letterArm3At(index: number): RecordedLetterArm {
  return (["a", "b", "c"] as const)[index % 3]!;
}

/** The a / d split of fresh leads (Production 2026-12-15 afternoon): lead by lead a, d, a, d … Pure. */
export function letterArmAdAt(index: number): RecordedLetterArm {
  return index % 2 === 0 ? "a" : "d";
}

/** Alternating lead by lead in the order the leads are sent: the 1st, 3rd, 5th … lead → a; the rest → b. Pure. */
export function letterArmAt(index: number): LetterArm {
  return index % 2 === 0 ? "a" : "b";
}

/** Inside the send claim's transaction: this letter's arm, tied to its cold_mail_log row (dropped with it). */
export async function recordLetterArm(
  trx: Transaction<Database>,
  v: { experiment: string; arm: RecordedLetterArm; leadId: string; prospectId: string; coldMailLogId: string; at: Date },
): Promise<void> {
  await trx
    .insertInto("letter_ab_arm")
    .values({ experiment: v.experiment, arm: v.arm, lead_id: v.leadId, prospect_id: v.prospectId, cold_mail_log_id: v.coldMailLogId, sent_at: v.at })
    .onConflict((oc) => oc.columns(["experiment", "lead_id"]).doNothing())
    .execute();
}
