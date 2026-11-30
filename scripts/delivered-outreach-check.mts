// gate-runner: land-blocking — riport-számok: csak a kézbesült megkeresés számít (tulaj 2026-11-30)
// DELIVERED OUTREACH self-test (src/outreach/delivered.ts): the one definition every counter uses —
// an outreach counts only when it went out AND no delivery failure is known about it.
//
// The SQL half runs READ-ONLY on the dev DB: the fixtures are CTEs named `outreach_dispatch` and
// `p`, which shadow the real table inside the query, so nothing is written and nothing real is read.
// The TS predicates and the SQL fragments are checked against the SAME cases, so the report fold
// (TS) and the SQL counters can never disagree.
//
// Cases: delivered · hard bounce (old, note-only) · sender-side spam refusal (new, taken back and
// re-queued) · no other address (held) · a later successful resend · a bounced e-mail with an SMS.
//
// Usage: npx tsx scripts/delivered-outreach-check.mts
import assert from "node:assert/strict";
import { sql } from "kysely";
import { db } from "../src/db/client.js";
import { BOUNCE_NOTE_PREFIX } from "../src/outreach/bounceResend.js";
import { RESEND_NOTE_PREFIX } from "../src/outreach/autoDispatch.js";
import {
  UNDELIVERED_NOTE_PREFIX,
  UNDELIVERED_RESEND_NOTE_PREFIX,
  dispatchDeliveredSql,
  dispatchOutcome,
  dispatchUndeliveredSql,
  emailDeliveredSql,
  emailUndeliveredSql,
  isEmailDelivered,
  isTouchDelivered,
  touchDeliveredSql,
  withoutUndeliveredEmail,
} from "../src/outreach/delivered.js";

// The notes are the data contract with the DSN side (bounceResend.ts): the prefixes must not drift.
assert.equal(UNDELIVERED_NOTE_PREFIX, BOUNCE_NOTE_PREFIX, "the failure note prefix is bounceResend's");
assert.ok(UNDELIVERED_RESEND_NOTE_PREFIX.startsWith(`${RESEND_NOTE_PREFIX} (`), "the resend note prefix is requeueResend's");

const T = "2026-11-30T10:00:00Z";
interface Case {
  readonly name: string;
  readonly sentAt: string | null;
  readonly emailSentAt: string | null;
  readonly smsSentAt: string | null;
  readonly status: string;
  readonly note: string | null;
  readonly email: boolean; // e-mail counts as sent
  readonly touch: boolean; // first touch counts
  readonly dispatch: "delivered" | "undelivered" | "open";
}
const CASES: readonly Case[] = [
  { name: "kézbesült", sentAt: T, emailSentAt: T, smsSentAt: null, status: "sent", note: null, email: true, touch: true, dispatch: "delivered" },
  {
    name: "kemény bounce (régi: csak jegyzet)",
    sentAt: T,
    emailSentAt: T,
    smsSentAt: null,
    status: "sent",
    note: "VISSZAPATTANT (visszapattant 5.1.1; x@invitel.hu) — a leadnek nincs másik használható e-mail-címe",
    email: false,
    touch: false,
    dispatch: "undelivered",
  },
  {
    name: "spam-elutasítás (régi: csak jegyzet, 11-30 délelőtt)",
    sentAt: T,
    emailSentAt: T,
    smsSentAt: null,
    status: "sent",
    note: "VISSZAPATTANT (visszapattant 5.7.1; almos@gmail.com) — a leadnek nincs másik használható e-mail-címe",
    email: false,
    touch: false,
    dispatch: "undelivered",
  },
  {
    name: "spam-elutasítás (új: visszavéve, újraküldésre vár)",
    sentAt: null,
    emailSentAt: null,
    smsSentAt: null,
    status: "queued",
    note: "ÚJRAKÜLDÉS (nem kézbesült: a küldő szolgáltató spamnek minősítette (5.7.1); a@b.hu; eredeti e-mail 2026-11-30T10:00; gép)",
    email: false,
    touch: false,
    dispatch: "undelivered",
  },
  {
    name: "nincs másik cím (új: held)",
    sentAt: null,
    emailSentAt: null,
    smsSentAt: null,
    status: "held",
    note: "VISSZAPATTANT (visszapattant 5.1.1; a@b.hu) — nem kézbesült, nem számít kiküldöttnek",
    email: false,
    touch: false,
    dispatch: "undelivered",
  },
  {
    name: "később sikeres újraküldés",
    sentAt: "2026-11-30T12:00:00Z",
    emailSentAt: "2026-11-30T12:00:00Z",
    smsSentAt: null,
    status: "sent",
    note: "ÚJRAKÜLDÉS (nem kézbesült: visszapattant 5.1.1; a@b.hu → c@b.hu; eredeti e-mail 2026-11-30T10:00; gép)",
    email: true,
    touch: true,
    dispatch: "delivered",
  },
  {
    name: "visszapattant e-mail, de SMS is ment",
    sentAt: T,
    emailSentAt: T,
    smsSentAt: T,
    status: "sent",
    note: "VISSZAPATTANT (visszapattant 5.1.1; a@b.hu) — a leadnek nincs másik használható e-mail-címe",
    email: false,
    touch: true,
    dispatch: "undelivered",
  },
  { name: "sorban áll (még nem ment ki)", sentAt: null, emailSentAt: null, smsSentAt: null, status: "queued", note: null, email: false, touch: false, dispatch: "open" },
];

// ── TS half ──
for (const c of CASES) {
  const row = { sentAt: c.sentAt, emailSentAt: c.emailSentAt, smsSentAt: c.smsSentAt, mmsSentAt: null, dispatchStatus: c.status, dispatchNote: c.note };
  assert.equal(isEmailDelivered(row), c.email, `TS e-mail: ${c.name}`);
  assert.equal(isTouchDelivered(row), c.touch, `TS érintés: ${c.name}`);
  assert.equal(dispatchOutcome(c.status, c.note), c.dispatch, `TS dispatch: ${c.name}`);
  if (c.sentAt != null) {
    const bounced = c.emailSentAt != null && !c.email;
    const kept = withoutUndeliveredEmail({ email_sent_at: c.emailSentAt, sms_sent_at: c.smsSentAt, mms_sent_at: null, email_bounced: bounced });
    assert.equal(kept !== null, c.touch, `TS riport-sor: ${c.name}`);
    if (kept) assert.equal(kept.email_sent_at != null, c.email, `TS riport-sor e-mailje: ${c.name}`);
  }
}

// ── SQL half (read-only, shadowed tables) ──
const values = sql.join(
  CASES.map(
    (c, i) =>
      sql`(${`p${i}`}::text, ${`l${i}`}::text, ${c.sentAt}::timestamptz, ${c.emailSentAt}::timestamptz, ${c.smsSentAt}::timestamptz, null::timestamptz, ${c.status}::text, ${c.note}::text)`,
  ),
);
const r = await sql<{ id: string; email: boolean; email_failed: boolean; touch: boolean; d_ok: boolean; d_failed: boolean }>`
  with src(id, lead_id, sent_at, email_sent_at, sms_sent_at, mms_sent_at, status, note) as (values ${values}),
       outreach_dispatch(prospect_id, lead_id, status, note) as (select id, lead_id, status, note from src),
       p as (select id, lead_id, sent_at, email_sent_at, sms_sent_at, mms_sent_at from src),
       d as (select * from outreach_dispatch)
  select p.id,
         ${emailDeliveredSql("p")} as email,
         ${emailUndeliveredSql("p")} as email_failed,
         ${touchDeliveredSql("p")} as touch,
         (select ${dispatchDeliveredSql("d")} from d where d.prospect_id = p.id) as d_ok,
         (select ${dispatchUndeliveredSql("d")} from d where d.prospect_id = p.id) as d_failed
  from p order by p.id
`.execute(db);
const byId = new Map(r.rows.map((x) => [x.id, x]));
CASES.forEach((c, i) => {
  const x = byId.get(`p${i}`)!;
  assert.equal(x.email, c.email, `SQL e-mail: ${c.name}`);
  assert.equal(x.email_failed, c.emailSentAt != null && !c.email, `SQL nem kézbesült e-mail: ${c.name}`);
  assert.equal(x.touch, c.touch, `SQL érintés: ${c.name}`);
  assert.equal(x.d_ok, c.dispatch === "delivered", `SQL dispatch kézbesült: ${c.name}`);
  assert.equal(x.d_failed, c.dispatch === "undelivered", `SQL dispatch nem kézbesült: ${c.name}`);
});

await db.destroy();
console.log(`delivered-outreach-check: OK (${CASES.length} eset, TS = SQL)`);
