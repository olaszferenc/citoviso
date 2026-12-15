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
// The measure is the arm's real recipients only: Gmail and non-Gmail opens, plan views within 150 minutes. A test
// box is no evidence. The a arm's bare link opens the plan only for a lead recorded here (legacyProspectTokenForLabel).

import type { Transaction } from "kysely";
import type { Database } from "../db/schema.js";

/** The one split this module serves so far: the 12-06 letter against today's, on the 12-14 resend. */
export const LETTER_1206_EXPERIMENT = "level1206-20261215";

/** The arms the send path builds (sendOutreachMail). */
export type LetterArm = "a" | "b";
/** Every recorded arm: c is sent from the Gmail account (see above). */
export type RecordedLetterArm = LetterArm | "c";

export interface LetterArmChoice {
  readonly experiment: string;
  readonly arm: RecordedLetterArm;
}

export function isLetterArm(v: unknown): v is LetterArm {
  return v === "a" || v === "b";
}

export function isRecordedLetterArm(v: unknown): v is RecordedLetterArm {
  return v === "a" || v === "b" || v === "c";
}

/**
 * Why a send's letter-split options are not valid (operator language), or null. The arm must be a / b / c with an
 * experiment; the c arm needs its own deliverer (`deliver`) and a / b never take one; no arm on the correction letter.
 */
export function letterArmProblem(arm: LetterArmChoice | null, hasDeliver: boolean, fixLetter: boolean): string | null {
  if (!arm) return hasDeliver ? "saját kézbesítő csak a levél-felezés c ágával jár" : null; // i18n-exempt: operátori ok
  if (!isRecordedLetterArm(arm.arm) || !arm.experiment || fixLetter || (arm.arm === "c") !== hasDeliver) {
    return "a levél-felezés ága érvénytelen (a / b / c; a c ág csak saját kézbesítővel, a többi nélküle)"; // i18n-exempt: operátori ok
  }
  return null;
}

/** The three-way split of fresh leads (Production 2026-12-15): lead by lead a, b, c, a, b, c … Pure. */
export function letterArm3At(index: number): RecordedLetterArm {
  return (["a", "b", "c"] as const)[index % 3]!;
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
