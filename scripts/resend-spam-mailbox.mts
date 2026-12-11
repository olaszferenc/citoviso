// ADR-0604 — RESEND THE DAY'S LETTERS THAT LEFT FROM A FRESH COUNTRY MAILBOX (owner 2026-12-11 11:27: „A mai spamekkel
// kezdjük, azokat küldjük ki újra.” + the owner's condition: the report must not see a new send).
//
// Until ADR-0604 every cold letter left from the country's own mailbox (nagy.judit@ … created 12-07) — measured 12-11 on
// a fresh Gmail: SPAM; the same letter from the lane's seasoned box (ajanlat@) — Primary. This one-shot takes the cold
// letters of one Budapest day sent BEFORE the fix went live and sends each lead the SAME letter (same link, same plans)
// again to the same address, now from the lane's box: sendOutreachMail(…, { replaceSpamLetter }). No stamp is written or
// lifted — the lead stays sent once with its original sent_at (funnel, experiment report, day count unchanged); the new
// letter is only in cold_mail_log (resend), and its opens/clicks land on the same lead (same link).
// Left alone: a lead that replied, unsubscribed, or viewed the plan since (the letter arrived) — and every send-time gate
// of sendOutreachMail still runs. Paced (--gap seconds between letters).
//
// Usage: npx tsx scripts/resend-spam-mailbox.mts --before=<ISO, the fix's deploy time> [--day=YYYY-MM-DD] [--gap=30] [--go]
//   without --go: lists what it would do (read-only).

import { sql } from "kysely";
import { db } from "../src/db/client.js";
import { SPAM_MAILBOX_STATUS } from "../src/outreach/coldMailLog.js";
import { sendOutreachMail } from "../src/outreach/sendBatch.js";

const arg = (k: string): string | undefined => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const go = process.argv.includes("--go");
const beforeRaw = arg("before");
if (!beforeRaw || Number.isNaN(Date.parse(beforeRaw))) {
  console.error("⛔ --before=<ISO> kell: a feladó-javítás élesítésének ideje (az utána ment levél már a jó fiókról ment)."); // i18n-exempt: operátori kimenet
  process.exit(2);
}
const before = new Date(beforeRaw);
const day = arg("day") ?? new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest" }).format(new Date());
const gapMs = Math.max(5, Number(arg("gap") ?? 30)) * 1000;

const rows = await sql<{ id: string; lead_id: string; prospect_id: string; sent_at: Date; why: string | null }>`
  select c.id, c.lead_id, c.prospect_id, c.sent_at,
    case
      when exists (select 1 from outreach_reply r where r.lead_id = c.lead_id) then 'válaszolt'
      when p.unsubscribed_at is not null then 'leiratkozott'
      when exists (select 1 from mock_view v where v.prospect_id = c.prospect_id and coalesce(v.device, '') <> 'bot' and v.started_at > c.sent_at) then 'azóta megnézte a tervet (a levél célba ért)'
      when p.email_sent_at is null then 'a prospect e-mail-bélyege lekerült (nem kézbesült — a rendes újraküldés viszi)'
      else null
    end as why
  from cold_mail_log c
  join prospect p on p.id = c.prospect_id
  where c.source = 'send'
    and c.bounced_at is null
    and c.bounce_status is null
    and not c.resend
    and (c.sent_at at time zone 'Europe/Budapest')::date = ${day}::date
    and c.sent_at < ${before}
  order by c.sent_at`.execute(db);

const todo = rows.rows.filter((r) => !r.why);
console.log(`${day} · ${before.toISOString()} előtt · ${rows.rows.length} hideg levél · ${todo.length} megy újra${go ? "" : " — SZÁRAZ FUTÁS"}`); // i18n-exempt: operátori kimenet
const tally: Record<string, number> = {};
for (const r of rows.rows) if (r.why) tally[`kimarad: ${r.why}`] = (tally[`kimarad: ${r.why}`] ?? 0) + 1;

for (const [i, r] of todo.entries()) {
  if (!go) {
    console.log(`  · ${r.lead_id} ${new Date(r.sent_at).toISOString().slice(11, 16)}Z`);
    continue;
  }
  await db.updateTable("cold_mail_log").set({ bounce_status: SPAM_MAILBOX_STATUS }).where("id", "=", r.id).where("bounce_status", "is", null).execute();
  let key: string;
  try {
    const rep = await sendOutreachMail(r.prospect_id, { replaceSpamLetter: r.id });
    key = rep.outcome.kind === "sent" ? "újra kiment (ajanlat@)" : `nem ment: ${"reason" in rep.outcome ? rep.outcome.reason : rep.outcome.kind}`;
  } catch (e) {
    key = `hiba: ${(e as Error).message.slice(0, 120)}`;
  }
  if (!key.startsWith("újra kiment")) {
    // Not replaced: the letter is an ordinary letter again (no pending mark left behind).
    await db.updateTable("cold_mail_log").set({ bounce_status: null }).where("id", "=", r.id).where("bounce_status", "=", SPAM_MAILBOX_STATUS).execute();
  }
  tally[key] = (tally[key] ?? 0) + 1;
  console.log(`  ${i + 1}/${todo.length} ${r.lead_id} → ${key}`);
  if (i < todo.length - 1) await new Promise((res) => setTimeout(res, gapMs));
}
for (const [k, n] of Object.entries(tally)) console.log(`  ${n} × ${k}`);
await db.destroy();
process.exit(0);
