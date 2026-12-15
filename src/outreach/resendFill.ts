// RESEND FILL — the day's leftover cap goes to the never-opened letters of a past window (Ferenc 2026-12-15, via
// Production: „holnap a napi 75-ös keret maradékát (75 mínusz az aznap jóváhagyott friss sor) töltsék ki a 12-07..13
// között kiment, SOHA meg nem nyitott leadek újraküldései … A friss sor mindig elöl, a legjobb címforrás szerint,
// egyenletesen 8-17 között. ÖSSZESEN se legyen 75-nél több.”).
//
// The dispatch tick calls resendFillTick only when it found NO fresh row to claim, so a fresh approved row always goes
// first. A resend is the SAME letter to the same address from the lane's box (sendOutreachMail replaceSpamLetter, as
// the 12-13 / 12-14 owner-approved resends): no stamp is written or lifted, the lead stays sent once; the new letter is
// only in cold_mail_log (resend = true). Those letters COUNT in the country's day (resendsTodayIn → autoDispatch
// openCountries) and in the house day, so fresh + resend never exceed the cap, and the even pace holds for both.
//
// Switch: app_setting `outreach_resend_fill` = "YYYY-MM-DD..YYYY-MM-DD" (Budapest days of the original letters);
// empty / missing = off. Left out: a lead that replied, unsubscribed, is a customer, viewed the plan, opened any letter,
// bounced, was taken back as undelivered, already had a resend, or whose address the address filter refuses.
import { sql } from "kysely";
import { db } from "../db/client.js";
import { getSetting } from "../console/appSettings.js";
import { SPAM_MAILBOX_STATUS } from "./coldMailLog.js";
import { undeliverableReason } from "./addressDeliverable.js";
import { sendOutreachMail } from "./sendBatch.js";
import type { CountryConfig } from "../country.js";

export const RESEND_FILL_SETTING = "outreach_resend_fill";

/** "2026-12-07..2026-12-13" → the inclusive Budapest-day window; anything else → null (off). Pure. */
export function parseResendFillWindow(v: string | null | undefined): { from: string; to: string } | null {
  const m = /^\s*(\d{4}-\d{2}-\d{2})\s*\.\.\s*(\d{4}-\d{2}-\d{2})\s*$/.exec(v ?? "");
  if (!m || Number.isNaN(Date.parse(m[1]!)) || Number.isNaN(Date.parse(m[2]!)) || m[1]! > m[2]!) return null;
  return { from: m[1]!, to: m[2]! };
}

export async function resendFillWindow(): Promise<{ from: string; to: string } | null> {
  return parseResendFillWindow(await getSetting(RESEND_FILL_SETTING));
}

/** Resend letters sent today (the country's own day) to leads of that country — they share the country's cap. */
export async function resendsTodayIn(cfg: Pick<CountryConfig, "iso2" | "timeZone">): Promise<number> {
  const r = await sql<{ n: string }>`
    select count(*) as n from cold_mail_log c
    join outreach_dispatch d on d.lead_id = c.lead_id
    where c.source = 'send' and c.resend and c.bounced_at is null
      and d.country = ${cfg.iso2}
      and c.sent_at >= (date_trunc('day', now() at time zone ${cfg.timeZone}) at time zone ${cfg.timeZone})`.execute(db);
  return Number(r.rows[0]?.n ?? 0);
}

/** Resend letters sent today on the house (Budapest) day, every country — the domain ramp's total counts them too. */
export async function resendsToday(): Promise<number> {
  const r = await sql<{ n: string }>`
    select count(*) as n from cold_mail_log c
    where c.source = 'send' and c.resend and c.bounced_at is null
      and c.sent_at >= (date_trunc('day', now() at time zone 'Europe/Budapest') at time zone 'Europe/Budapest')`.execute(db);
  return Number(r.rows[0]?.n ?? 0);
}

type Candidate = { id: string; lead_id: string; prospect_id: string; email: string };

/** The never-opened letters of the window, one country, best contact source first, then the oldest. */
export async function resendFillCandidates(iso2: string, win: { from: string; to: string }, limit = 25): Promise<Candidate[]> {
  const r = await sql<Candidate>`
    select c.id, c.lead_id, c.prospect_id, p.contact_email as email
    from cold_mail_log c
    join prospect p on p.id = c.prospect_id
    join outreach_dispatch d on d.lead_id = c.lead_id
    join lead l on l.id = c.lead_id
    where c.source = 'send' and not c.resend
      and c.bounced_at is null and c.bounce_status is null
      and (c.sent_at at time zone 'Europe/Budapest')::date between ${win.from}::date and ${win.to}::date
      and d.country = ${iso2} and d.status = 'sent'
      and p.email_sent_at is not null and p.unsubscribed_at is null and p.archived_at is null
      and coalesce(p.status, '') not in ('order_intent', 'converted')
      and coalesce(p.contact_email, '') <> ''
      and not exists (select 1 from outreach_reply r where r.lead_id = c.lead_id)
      and not exists (select 1 from mock_view v where v.prospect_id = c.prospect_id and coalesce(v.device, '') <> 'bot')
      and not exists (select 1 from email_open e where e.prospect_id = c.prospect_id and e.kind = 'open' and not e.own)
      and not exists (select 1 from cold_mail_log x where x.lead_id = c.lead_id and (x.resend or x.bounced_at is not null or x.bounce_status is not null))
    order by case
        when coalesce(l.raw->'contactEvidence'->>'kind', '') = 'requested' then -1
        when coalesce(l.raw->'contactEvidence'->>'kind', '') in ('own_site', 'own_domain', 'named_mailbox', 'named_site') then 0
        when coalesce(l.raw->'contactEvidence'->>'kind', '') = 'portal' then 2
        else 1 end,
      c.sent_at
    limit ${limit}`.execute(db);
  return r.rows;
}

/**
 * One resend for the first open country (in the given order — the furthest behind first) that has a candidate.
 * null = nothing to resend (off, or every candidate filtered) — the tick then reports its usual empty queue.
 */
export async function resendFillTick(openInOrder: readonly string[]): Promise<{ leadId: string; status: "sent" | "skipped"; note: string } | null> {
  const win = await resendFillWindow();
  if (!win) return null;
  for (const iso2 of openInOrder) {
    for (const c of await resendFillCandidates(iso2, win)) {
      if (await undeliverableReason(c.email, c.lead_id)) continue;
      // the same marking the owner-approved one-shot used (resend-cit62): pending replacement, lifted on failure
      const marked = await db
        .updateTable("cold_mail_log")
        .set({ bounce_status: SPAM_MAILBOX_STATUS })
        .where("id", "=", c.id)
        .where("bounce_status", "is", null)
        .executeTakeFirst();
      if (Number(marked.numUpdatedRows) === 0) continue; // another tick took it
      let note: string;
      let ok = false;
      try {
        const rep = await sendOutreachMail(c.prospect_id, { replaceSpamLetter: c.id });
        ok = rep.outcome.kind === "sent";
        note = ok ? `újraküldés (keret-feltöltés ${win.from}..${win.to})` : `újraküldés nem ment: ${"reason" in rep.outcome ? rep.outcome.reason : rep.outcome.kind}`; // i18n-exempt: operátori napló
      } catch (e) {
        note = `újraküldés hiba: ${(e as Error).message.slice(0, 160)}`; // i18n-exempt: operátori napló
      }
      if (!ok) {
        await db.updateTable("cold_mail_log").set({ bounce_status: null }).where("id", "=", c.id).where("bounce_status", "=", SPAM_MAILBOX_STATUS).execute();
        console.error(`[resend-fill] ${c.lead_id}: ${note}`); // i18n-exempt: operátori napló
        continue;
      }
      return { leadId: c.lead_id, status: "sent", note };
    }
  }
  return null;
}
