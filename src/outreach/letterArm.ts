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
// The measure is the arm's real recipients only: Gmail and non-Gmail opens, plan views within 150 minutes. A test
// box is no evidence. The a arm's bare link opens the plan only for a lead recorded here (legacyProspectTokenForLabel).

import type { Transaction } from "kysely";
import type { Database } from "../db/schema.js";

/** The one split this module serves so far: the 12-06 letter against today's, on the 12-14 resend. */
export const LETTER_1206_EXPERIMENT = "level1206-20261215";

export type LetterArm = "a" | "b";

export interface LetterArmChoice {
  readonly experiment: string;
  readonly arm: LetterArm;
}

export function isLetterArm(v: unknown): v is LetterArm {
  return v === "a" || v === "b";
}

/** Alternating lead by lead in the order the leads are sent: the 1st, 3rd, 5th … lead → a; the rest → b. Pure. */
export function letterArmAt(index: number): LetterArm {
  return index % 2 === 0 ? "a" : "b";
}

/** Inside the send claim's transaction: this letter's arm, tied to its cold_mail_log row (dropped with it). */
export async function recordLetterArm(
  trx: Transaction<Database>,
  v: { experiment: string; arm: LetterArm; leadId: string; prospectId: string; coldMailLogId: string; at: Date },
): Promise<void> {
  await trx
    .insertInto("letter_ab_arm")
    .values({ experiment: v.experiment, arm: v.arm, lead_id: v.leadId, prospect_id: v.prospectId, cold_mail_log_id: v.coldMailLogId, sent_at: v.at })
    .onConflict((oc) => oc.columns(["experiment", "lead_id"]).doNothing())
    .execute();
}
