// THE OWNER'S COPY COUNTED AS THE LEAD'S VISIT (coordinator 11-30: 4 of the day's 8 „opens”, 0 letter
// opens — every one Android + Chrome from the Gmail app, 1–20 minutes after the send).
//
// The owner gets a „[Másolat → …]” copy of every letter (email/sender.ts pilotOwnViewCopy) whose
// links are own-view marked (`?sajat=1`, never measured). From 2026-11-09 (ADR-0435, the channel
// letter `?e` on the sent link) until the fix of 2026-11-30 the marker failed on the tagged link:
// the copy carried the lead's own link, and his opens were stored as the lead's visits. Only the
// letter's image was marked, so the letter-open measure stayed clean.
//
// The stored rows cannot be told apart for sure — a lead reading Gmail on an Android phone looks
// the same. So a visit of a letter sent in that window that has the owner's device profile is
// UNCERTAIN: the report counts it apart (never as an open), and the cold brake judges without it.
// Letters sent after OWN_COPY_MARKED_FROM carry marked copies: their visits are the lead's.
import { sql, type RawBuilder } from "kysely";

/** The channel letter went live on the sent link (ADR-0435, f16f73b9) — the marker broke from here. */
export const OWN_COPY_UNMARKED_FROM = new Date("2026-11-09T10:26:59Z");
/** The marked copy (prospectPath.ts markOwnViewLinks, channel letter replaced) is live from here. */
export const OWN_COPY_MARKED_FROM = new Date("2026-11-30T13:00:00Z");

/** The owner's measured device profile (prod, 2026-11-30). */
const OWNER_PROFILE = { os: "Android", browser: "Chrome", referrerHost: "com.google.android.gm" } as const;

export interface ViewProfile {
  readonly os: string | null;
  readonly browser: string | null;
  readonly referrer_host: string | null;
  readonly open_via: string | null;
  readonly started_at: Date | string;
}

/** Is this visit possibly the owner opening his copy (see the file head)? */
export function ownCopySuspect(v: ViewProfile, emailSentAt: Date | null): boolean {
  if (!emailSentAt) return false;
  const sent = emailSentAt.getTime();
  if (sent < OWN_COPY_UNMARKED_FROM.getTime() || sent >= OWN_COPY_MARKED_FROM.getTime()) return false;
  if (new Date(v.started_at).getTime() < sent) return false;
  return (
    v.os === OWNER_PROFILE.os &&
    v.browser === OWNER_PROFILE.browser &&
    v.referrer_host === OWNER_PROFILE.referrerHost &&
    (v.open_via === null || v.open_via === "email")
  );
}

/** SQL twin of ownCopySuspect for a `mock_view` alias `v` and the letter's send time `sentAt`. */
export function ownCopySuspectSql(sentAt: RawBuilder<unknown>): RawBuilder<boolean> {
  return sql<boolean>`(${sentAt} >= ${OWN_COPY_UNMARKED_FROM} and ${sentAt} < ${OWN_COPY_MARKED_FROM}
    and v.started_at >= ${sentAt}
    and v.os = ${OWNER_PROFILE.os} and v.browser = ${OWNER_PROFILE.browser}
    and v.referrer_host = ${OWNER_PROFILE.referrerHost}
    and coalesce(v.open_via, 'email') = 'email')`;
}
