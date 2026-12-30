// ADR-0442 — the NON-OPENER FOLLOW-UP: ONE letter to a lead who never opened the outreach link,
// 14 days after its LAST outreach on ANY channel (owner, 2026-11-12: „ezt a verziót 2 hét után
// küldenénk azoknak a leadeknek akik nem nyitották meg egyáltalán a megkeresést … ha nem a duma
// hanem a képpel indulna”; „ne csak emailt nézzünk, hanem az utolsó bármilyen csatornás
// megkeresést”). The letter: src/email/nonOpenerEmail.ts, frozen plan
// assets/design-refs/console/nem-nyito-level/.
//
// Who gets it — a lead whose cold MAIL went out (the follow-up is a letter, to the address the
// cold letter went to), addressed through its LIVE prospect (newest non-archived), and:
//   · NEVER OPENED: no human view (mock_view, bots excluded) of any of its links, ever;
//   · its LATEST outreach on any channel (cold mail, SMS / MMS stamp, Viber / WhatsApp / MMS send,
//     the trial-campaign letter) is at least the country row's nonopener_days old (0155).
// Who does not (each counted under its own reason in the dry run):
//   archived · test lead · disqualified / terminated · unsubscribed (any prospect row, or the
//   address / number suppressed) · ANSWERED anything (outreach_reply — owner 2026-10-26: anyone
//   who answered gets nothing more) · WITHDRAWN (a cancelled outreach_dispatch row — owner
//   10-09: a lead taken back after sending gets no new outreach) · trialing / intent / bought ·
//   opened · too recent · already got this letter · the address changed since the cold letter ·
//   another lead already holds the address · a language with an incomplete pack.
// A lead that got the trial-campaign letter IS a target (owner 2026-11-12: „kapják meg szarok most
// már rá” — overriding that letter's „Erről a próbáról több levelet nem küldünk” for this one letter);
// its campaign send still counts as the last touch.
// Every verdict is taken AGAIN right before the claim.
//
// ⛔ ONE SHOT, in code: nonopener_followup has one row per lead and one per address, claimed
// BEFORE the send; a failed send releases the claim.
// ⛔ PACE: the hourly tick (scripts/offer-followup.mts) sends, per country, its share of what is left
// of that country's daily cap (country.nonopener_daily_cap, Budapest day), spread evenly over the
// window's remaining hourly ticks (nonOpenerTickShare; owner 2026-12-05 „országonként 50” — the old
// global 5 per tick made ~45 a day for all countries together), inside the mock-outreach window on
// the row's non-opener days (leadClock.nonOpenerWindowBlocksIn, ADR-0334, 0185) — never a burst from one mailbox.
// ⛔ The image is the letter's point: no hero shot → no letter (the lead waits for the next tick).

import { sql } from "kysely";
import { db } from "../db/client.js";
import { config } from "../config.js";
import { getSetting, setSetting } from "../console/appSettings.js";
import { leadsWithOwnershipTrace, ownedSiteForLead } from "../conversion/owned.js";
import { ELEK_LEAD_NAME } from "../elek/park.js";
import { recipientKey } from "../email/address.js";
import { buildNonOpenerEmail, renderNonOpenerLetter, type NonOpenerLetter } from "../email/nonOpenerEmail.js";
import { getEmailSender, type EmailSender } from "../email/sender.js";
import { DEFAULT_LANG } from "../i18n/lang.js";
import { collectFallbacks } from "../i18n/packs.js";
import { mockOutreachWindowBlocks } from "../sms/sendWindow.js";
import { personalSenderName } from "./experimentCopy.js";
import { senderMissingReason } from "./countrySender.js";
import { allCountriesSync, countryConfigSync, countryOfLeads } from "../country.js";
import { LEAD_COUNTRY_SQL } from "../db/leadCountrySql.js";
import { leadCountryCfg, leadPhoneE164, nonOpenerWindowBlocksIn } from "./leadClock.js";
import { outreachHoursOf } from "./countryOutreach.js";
import { minutesIn } from "../text/zoneTime.js";
import type { CountryConfig } from "../country.js";
import { buildDraftForProspect } from "./draft.js";
import { ensureHeroShot } from "./heroShot.js";
import { assessMockPhotos, photoAcksOf, photoGateBlocks } from "./mockPhotoHealth.js";
import { tagLink } from "./openVia.js";
import { checkOutreachDraft } from "./outreachCheck.js";
import { isTestLeadName } from "./ownerTestPhone.js";
import { isEmailSuppressed, suppressedEmailKeys } from "./sendBatch.js";
import { bouncedAddressesOf } from "./coldMailLog.js";
import { emailBouncedSql } from "./delivered.js";
import { suppressedPhones } from "./sendOutreachSms.js";
import { INACTIVE, sharedContactBlocks } from "./sharedContactGate.js";
import { artifactBlocks } from "./trialCampaign.js";
import { ownerApprovalBlock } from "./mockQaReview.js";
import { retiredTemplateReason } from "./templateGate.js";

/**
 * „Országok / Árazás” 4. fázis (0155, tulaj 2026-11-26 D14): the follow-up's switch, its delay (days after
 * the LAST outreach, owner: „2 hét” = 14) and its daily cap are the lead's COUNTRY ROW's (nonopener_on,
 * nonopener_days, nonopener_daily_cap); the old code constant and the global app_setting
 * 'nonopener_followup_daily_cap' were written into every row by the migration. One letter per lead.
 */
/** The follow-up timer fires hourly (deploy/systemd/citoviso-offer-followup.timer). */
export const NONOPENER_TICK_MIN = 60;

/**
 * This tick's share of a country's day: what is left of its cap, spread evenly over the ticks still to come
 * inside its send window (local hours of the row; the tick at 8:00 of an 8–17 window is the first of 9). The
 * last tick of the window takes all that is left. Outside the window: 0 (the window itself is checked per lead).
 */
export function nonOpenerTickShare(left: number, now: Date, cfg: Pick<CountryConfig, "timeZone" | "sendWindowFrom" | "sendWindowTo">, everyMin = NONOPENER_TICK_MIN): number {
  if (!(left > 0)) return 0;
  const { fromHour, toHour } = outreachHoursOf(cfg);
  const m = minutesIn(now, cfg.timeZone);
  if (m < fromHour * 60 || m >= toHour * 60) return 0;
  const ticksLeft = Math.max(1, Math.ceil((toHour * 60 - m) / everyMin));
  return Math.min(left, Math.ceil(left / ticksLeft));
}

export type NonOpenerExclusion =
  | "archived"
  | "test"
  | "inactive"
  | "unsubscribed"
  | "replied"
  | "withdrawn"
  | "trial"
  | "intent"
  | "bought"
  | "opened"
  | "too_recent"
  | "country_off"
  | "already"
  | "address_changed"
  | "no_address"
  | "duplicate_address"
  | "replan_rejected";

/** Operator-facing names of the exclusion reasons (CLI / log output, never lead-facing). */
export const NONOPENER_EXCLUSION_LABEL: Record<NonOpenerExclusion, string> = {
  archived: "archivált (nincs élő link)", // i18n-exempt: operátori kimenet
  test: "teszt-lead", // i18n-exempt: operátori kimenet
  inactive: "kizárt / megszűnt lead (disqualified / terminated)", // i18n-exempt: operátori kimenet
  unsubscribed: "leiratkozott (prospect vagy cím/szám szintjén)", // i18n-exempt: operátori kimenet
  replied: "válaszolt egy megkeresésre — több levelet nem kap (tulaj 2026-10-26)", // i18n-exempt: operátori kimenet
  withdrawn: "visszavont kiküldés (outreach_dispatch cancelled) — új megkeresést nem kap (tulaj 2026-10-09)", // i18n-exempt: operátori kimenet
  trial: "próbázik / próbázott", // i18n-exempt: operátori kimenet
  intent: "rendelési szándék", // i18n-exempt: operátori kimenet
  bought: "vásárolt", // i18n-exempt: operátori kimenet
  opened: "megnyitotta a linket", // i18n-exempt: operátori kimenet
  too_recent: "az utolsó megkeresése frissebb az ország nem-nyitó késleltetésénél", // i18n-exempt: operátori kimenet
  country_off: "az országában a nem-nyitó levél ki van kapcsolva (Kiküldés fül)", // i18n-exempt: operátori kimenet
  already: "már megkapta az utánkövető levelet", // i18n-exempt: operátori kimenet
  address_changed: "a cím a hideg levél óta változott", // i18n-exempt: operátori kimenet
  no_address: "nincs hideg levél / cím", // i18n-exempt: operátori kimenet
  duplicate_address: "ugyanerre a címre már egy másik lead kapta / célpont", // i18n-exempt: operátori kimenet
  replan_rejected: "a tulaj az újratervezett tervet elutasította (Nem) — nem-nyitó levelet nem kap", // i18n-exempt: operátori kimenet
};

export interface NonOpenerCandidate {
  readonly leadId: string;
  readonly leadName: string;
  readonly prospectId: string | null;
  /** The prospect the cold MAIL went out on (its link is the one the lead holds). */
  readonly mailedProspectId?: string | null;
  readonly artifactId: string | null;
  readonly address: string | null;
  readonly addressKey: string | null;
  readonly segment: string | null;
  /** The latest outreach on any channel. */
  readonly lastTouch: Date | null;
  /** The lead's country (ISO-2), whose row's cap the letter counts against. */
  readonly country: string | null;
  readonly excluded: NonOpenerExclusion | null;
}

const asDate = (v: unknown): Date | null => (v ? new Date(v as string) : null);
const INACTIVE_STATUSES: readonly string[] = INACTIVE;
/** Owner 2026-10-27: no-site leads first, then outdated, then the rest. */
const SEGMENT_ORDER: Readonly<Record<string, number>> = { nincs_honlap: 0, "0_labnyom": 0, elavult: 1, van_labnyom: 2 };

/** Lead ids → the set that has the row. */
async function leadSet(q: Promise<{ lead_id: string }[]>): Promise<Set<string>> {
  return new Set((await q).map((r) => r.lead_id));
}

/**
 * Every lead the cold MAIL reached, with its verdict, in send order (eligible first by segment,
 * then the oldest last touch). `onlyLeads` narrows the set (the guard's fixtures — the dev DB is
 * shared); product code passes nothing.
 */
export async function listNonOpenerCandidates(
  opts: { readonly onlyLeads?: readonly string[]; readonly now?: Date } = {},
): Promise<NonOpenerCandidate[]> {
  const now = opts.now ?? new Date();
  let mailed = db.selectFrom("prospect").select("lead_id").distinct().where("email_sent_at", "is not", null);
  if (opts.onlyLeads) {
    if (!opts.onlyLeads.length) return [];
    mailed = mailed.where("lead_id", "in", [...opts.onlyLeads]);
  }
  const leadIds = (await mailed.execute()).map((r) => r.lead_id);
  if (!leadIds.length) return [];

  const leads = await db.selectFrom("lead").select(["id", "name", "raw", "lifecycle_status", "contact_block_at"]).where("id", "in", leadIds).execute();
  // NEMZETKÖZI B: each lead's country (its raw.country, else its scrape area's — one query).
  const leadCountry = await countryOfLeads(leadIds);
  const prospects = await db
    .selectFrom("prospect")
    .select([
      "id", "lead_id", "mock_artifact_id", "contact_email", "status", "segment", "created_at", "archived_at",
      "email_sent_at", "sms_sent_at", "mms_sent_at", "unsubscribed_at",
    ])
    .where("lead_id", "in", leadIds)
    .execute();
  const byLead = new Map<string, typeof prospects>();
  for (const p of prospects) byLead.set(p.lead_id, [...(byLead.get(p.lead_id) ?? []), p]);

  const opened = await leadSet(
    db
      .selectFrom("mock_view")
      .innerJoin("prospect", "prospect.id", "mock_view.prospect_id")
      .select("prospect.lead_id as lead_id")
      .where("prospect.lead_id", "in", leadIds)
      .where((eb) => eb.or([eb("mock_view.device", "is", null), eb("mock_view.device", "!=", "bot")]))
      .distinct()
      .execute(),
  );
  const messengerLast = new Map(
    (
      await db
        .selectFrom("mms_outbox")
        .innerJoin("prospect", "prospect.id", "mms_outbox.prospect_id")
        .select(["prospect.lead_id as lead_id", sql<string>`max(mms_outbox.sent_at)`.as("last")])
        .where("prospect.lead_id", "in", leadIds)
        .where("mms_outbox.status", "=", "sent")
        .where("mms_outbox.sent_at", "is not", null)
        .groupBy("prospect.lead_id")
        .execute()
    ).map((r) => [r.lead_id, asDate(r.last)]),
  );
  const campaign = new Map(
    (
      await db.selectFrom("trial_campaign").select(["lead_id", "channel", "sent_at"]).where("lead_id", "in", leadIds).execute()
    ).map((r) => [r.lead_id, r]),
  );
  const replied = await leadSet(db.selectFrom("outreach_reply").select("lead_id").where("lead_id", "in", leadIds).execute());
  const withdrawn = await leadSet(
    db.selectFrom("outreach_dispatch").select("lead_id").where("lead_id", "in", leadIds).where("status", "=", "cancelled").execute(),
  );
  const trials = await leadSet(db.selectFrom("free_trial").select("lead_id").where("lead_id", "in", leadIds).execute());
  const submitted = await leadSet(
    db
      .selectFrom("order_intent")
      .innerJoin("prospect", "prospect.id", "order_intent.prospect_id")
      .select("prospect.lead_id as lead_id")
      .where("prospect.lead_id", "in", leadIds)
      .where((eb) => eb.or([eb("order_intent.status", "=", "submitted"), eb("order_intent.submitted_at", "is not", null)]))
      .execute(),
  );
  // the owner's „Nem” on the re-plan (nonOpenerReplan.ts) closes the lead for this letter, for good
  const replanRejected = await leadSet(
    db.selectFrom("nonopener_replan").select("lead_id").where("lead_id", "in", leadIds).where("status", "=", "rejected").execute(),
  );
  // BATCHED (offer-followup tick 2026-12-30: ~4000 candidates × per-lead suppression / ownership reads took
  // ~200 s of the tick's 600): the same checks as isEmailSuppressed / isPhoneSuppressed / ownedSiteForLead, one read each.
  const emailStop = await suppressedEmailKeys();
  const phoneStop = await suppressedPhones();
  const mayOwn = await leadsWithOwnershipTrace(leadIds);
  const emailSuppressed = (e: string | null): boolean => {
    const k = e ? recipientKey(e) : "";
    return Boolean(k) && emailStop.has(k);
  };
  const done = await db.selectFrom("nonopener_followup").select(["lead_id", "address_key"]).execute();
  const doneLeads = new Set(done.map((r) => r.lead_id));
  const takenKeys = new Set(done.map((r) => r.address_key));

  const verdicts: NonOpenerCandidate[] = [];
  const eligible: NonOpenerCandidate[] = [];
  for (const lead of leads) {
    const rows = byLead.get(lead.id) ?? [];
    const live = rows
      .filter((p) => !p.archived_at)
      .sort((a, b) => +new Date(b.created_at as unknown as string) - +new Date(a.created_at as unknown as string))[0];
    const mailedRow = rows
      .filter((p) => p.email_sent_at)
      .sort((a, b) => +new Date(b.email_sent_at as unknown as string) - +new Date(a.email_sent_at as unknown as string))[0];
    const mailedEmail = (mailedRow?.contact_email ?? "").trim() || null;
    const liveEmail = (live?.contact_email ?? "").trim() || null;
    const touches = [
      ...rows.flatMap((p) => [p.email_sent_at, p.sms_sent_at, p.mms_sent_at]).map(asDate),
      messengerLast.get(lead.id) ?? null,
      asDate(campaign.get(lead.id)?.sent_at),
    ].filter((d): d is Date => d !== null);
    const lastTouch = touches.length ? new Date(Math.max(...touches.map((d) => d.getTime()))) : null;
    const target = {
      leadId: lead.id,
      leadName: lead.name,
      prospectId: live?.id ?? null,
      mailedProspectId: mailedRow?.id ?? null,
      artifactId: live?.mock_artifact_id ?? null,
      address: mailedEmail,
      addressKey: mailedEmail ? recipientKey(mailedEmail) || null : null,
      segment: live?.segment ?? null,
      lastTouch,
      country: leadCountry.get(lead.id) ?? null,
    };
    const nonOpener = countryConfigSync(target.country)?.dispatch.nonOpener ?? null;
    const no = (excluded: NonOpenerExclusion): void => {
      verdicts.push({ ...target, excluded });
    };
    // NEMZETKÖZI B: the number in the lead's OWN country (a Croatian 091… is +385…, not null).
    const phone = leadPhoneE164(lead.raw as { phone?: unknown; country?: unknown } | null, leadCountry.get(lead.id) ?? null);

    if (doneLeads.has(lead.id)) { no("already"); continue; }
    if (!live) { no("archived"); continue; }
    if (isTestLeadName(lead.name) || lead.name === ELEK_LEAD_NAME) { no("test"); continue; }
    if (INACTIVE_STATUSES.includes(lead.lifecycle_status)) { no("inactive"); continue; }
    if (
      // NEMZETKÖZI B védőháló: „ne keressük” on the lead itself, whatever its prospects say.
      lead.contact_block_at ||
      rows.some((p) => p.unsubscribed_at) ||
      emailSuppressed(mailedEmail) ||
      emailSuppressed(liveEmail) ||
      (phone && phoneStop.has(phone))
    ) {
      no("unsubscribed");
      continue;
    }
    if (replied.has(lead.id)) { no("replied"); continue; }
    if (withdrawn.has(lead.id)) { no("withdrawn"); continue; }
    if (trials.has(lead.id)) { no("trial"); continue; }
    if (submitted.has(lead.id) || rows.some((p) => p.status === "order_intent" || p.status === "converted")) { no("intent"); continue; }
    if (opened.has(lead.id)) { no("opened"); continue; }
    if (replanRejected.has(lead.id)) { no("replan_rejected"); continue; }
    if (!nonOpener?.on) { no("country_off"); continue; }
    if (!lastTouch || lastTouch.getTime() > now.getTime() - nonOpener.days * 86_400_000) { no("too_recent"); continue; }
    if (!mailedEmail || !target.addressKey) { no("no_address"); continue; }
    if (liveEmail && recipientKey(liveEmail) !== target.addressKey) { no("address_changed"); continue; }
    if (mayOwn.has(lead.id) && (await ownedSiteForLead(lead.id))) { no("bought"); continue; }
    eligible.push({ ...target, excluded: null });
  }

  eligible.sort(
    (a, b) =>
      (SEGMENT_ORDER[a.segment ?? ""] ?? 3) - (SEGMENT_ORDER[b.segment ?? ""] ?? 3) ||
      (a.lastTouch?.getTime() ?? 0) - (b.lastTouch?.getTime() ?? 0) ||
      a.leadName.localeCompare(b.leadName, "hu"),
  );
  const out: NonOpenerCandidate[] = [];
  for (const e of eligible) {
    if (takenKeys.has(e.addressKey!)) {
      out.push({ ...e, excluded: "duplicate_address" });
      continue;
    }
    takenKeys.add(e.addressKey!);
    out.push(e);
  }
  return [...out, ...verdicts];
}

export type NonOpenerOutcome =
  | { readonly kind: "sent"; readonly detail: string }
  | { readonly kind: "dry-run"; readonly detail: string }
  | { readonly kind: "skipped"; readonly reason: string; readonly early?: true };

export interface NonOpenerDeps {
  /** Test seam: the guard injects a recording sender — product code passes nothing. */
  readonly mailer?: EmailSender;
  readonly now?: Date;
  /** Build + gate everything, claim and send nothing. */
  readonly dryRun?: boolean;
  /** Skip the network-bound gates (photo health); the hero shot comes from `heroShot`. */
  readonly offline?: boolean;
  /** Test seam: a ready hero shot path (the guard's fixtures have no page to shoot). */
  readonly heroShot?: string;
  /** Test seam: the send-time re-judgement reads only these leads. */
  readonly onlyLeads?: readonly string[];
  /** Test seam: the sender name (product code reads the country's sender — countrySender.ts). */
  readonly senderName?: string;
  /** The tick's time budget for this step (ms; default NONOPENER_TICK_BUDGET_MS). */
  readonly budgetMs?: number;
}

/**
 * The non-opener step's share of the hourly tick (TimeoutStartSec=600): the walk stops when it is spent, the rest waits for
 * the next tick (production 2026-12-30: an unbounded walk killed the whole tick every working hour from 12-29 07:00 UTC).
 * Override: NONOPENER_TICK_BUDGET_SEC.
 */
export const NONOPENER_TICK_BUDGET_MS = 240_000;
/**
 * Where a budget-stopped walk goes on (app_setting): the lead it did not reach. Without it every tick walked the same head
 * — production 2026-12-30: ~35 owner-approved leads at the head, each held by the shared-contact gate (~6.5 s a lead,
 * a whole-table read), spent the 240 s and the ~2200 leads behind them never got their turn. The next tick starts at
 * the cursor and wraps round; a walk that ends inside its budget clears it (the send order starts from the top again).
 */
export const NONOPENER_CURSOR_KEY = "nonopener_walk_cursor";

/** The walk order: from the cursor's lead to the end, then the head (a gone cursor lead → the ranked order). Pure. */
export function walkFromCursor<T extends { readonly leadId: string }>(ranked: readonly T[], cursor: string | null): T[] {
  const at = cursor ? ranked.findIndex((c) => c.leadId === cursor) : -1;
  return at > 0 ? [...ranked.slice(at), ...ranked.slice(0, at)] : [...ranked];
}
function tickBudgetMs(deps: NonOpenerDeps): number {
  if (deps.budgetMs !== undefined) return deps.budgetMs;
  const env = Number(process.env.NONOPENER_TICK_BUDGET_SEC);
  return Number.isFinite(env) && env > 0 ? env * 1000 : NONOPENER_TICK_BUDGET_MS;
}

/** A letter with its render's Hungarian fallbacks (foreign letter only — ORSZÁG-RÉTEG 3/6). */
type MeasuredLetter = NonOpenerLetter & { readonly untranslated?: readonly string[] };

/** The letter for one candidate: `gate` carries the plain link (what the §C judge reads, as on
 *  the cold path), `send` the same letter with the `?f` channel letter. */
export async function buildNonOpenerLetterFor(
  c: NonOpenerCandidate,
  opts: { readonly dryRun?: boolean; readonly senderName: string },
): Promise<
  | { gate: MeasuredLetter; send: MeasuredLetter; lang: string; market: { country: string | null; approved: boolean } }
  | { error: string }
> {
  if (!c.prospectId) return { error: "nincs élő prospect" }; // i18n-exempt: operátori kimenet
  const d = await buildDraftForProspect(c.prospectId, { reserveLabel: !opts.dryRun });
  if (!d) return { error: "a piszkozat nem állítható elő" }; // i18n-exempt: operátori kimenet
  const t = d.draft.parts;
  const input = {
    lang: d.lang,
    leadName: d.input.leadName,
    planCount: t.planCount,
    trialDays: d.input.trialDays ?? null,
    senderName: opts.senderName,
    cold: {
      priceList: t.priceList,
      priceOffer: t.priceOffer,
      percent: t.percent,
      sigCo: t.sigCo,
      sigMail: t.sigMail,
      fine: t.fine,
      unsubTxt: t.unsubTxt,
      legal: t.legal,
      identity: t.identity,
    },
  };
  const links = { unsub: d.draft.unsubscribeLink, privacy: d.draft.privacyLink };
  // ORSZÁG-RÉTEG 3/6 (ADR-0456 pattern): the render collects its own Hungarian fallbacks; on a
  // foreign letter the §C gate holds it on any one of them („Bábelre vár”), and an unmeasured
  // foreign letter is held too — so the measurement rides on BOTH letters.
  const gate = collectFallbacks(() => renderNonOpenerLetter({ ...input, links: { ...links, cta: d.draft.link } }));
  const send = collectFallbacks(() => renderNonOpenerLetter({ ...input, links: { ...links, cta: tagLink(d.draft.link, "f") } }));
  const untranslated = [...new Set([...(d.draft.untranslated ?? []), ...gate.fallbacks, ...send.fallbacks])];
  const measured = d.lang !== DEFAULT_LANG ? { untranslated } : {};
  return {
    gate: { ...gate.value, ...measured },
    send: { ...send.value, ...measured },
    lang: d.lang,
    market: d.market,
  };
}

// The cap is the follow-up MAILBOX's (one sender, one reputation — like the cold ramp), so it
// counts on the house day (APP_TZ), whichever country the letters went to.
// country-layer-check ALLOW: house mailbox day, not a lead's clock.
/** Letters sent today (Budapest day, as before) per lead country. */
async function sentTodayByCountry(now: Date): Promise<Map<string, number>> {
  const r = await sql<{ cc: string | null; n: string }>`select ${LEAD_COUNTRY_SQL} as cc, count(*) as n
      from nonopener_followup f join lead l on l.id = f.lead_id
     where f.status = 'sent'
       and f.sent_at >= date_trunc('day', ${now}::timestamptz at time zone 'Europe/Budapest') at time zone 'Europe/Budapest'
     group by 1`.execute(db);
  return new Map(r.rows.map((x) => [String(x.cc ?? ""), Number(x.n)]));
}

/** The daily cap of the follow-up in a country (its row; no row or switched off = 0). */
export function nonOpenerDailyCapOf(country: string | null): number {
  const n = countryConfigSync(country)?.dispatch.nonOpener;
  return n?.on ? Math.max(0, n.dailyCap) : 0;
}

/**
 * Did our cold letter REACH this address? The proof is the cold letter's delivery to it: a prospect the mail went out on,
 * and nothing says it failed — no DSN on the lead's letter log for the address, no „VISSZAPATTANT” note on the MAILED
 * prospect's dispatch row (delivered.ts — a bounce since 11-30 takes email_sent_at back, so such a lead is no candidate at
 * all). The live link may be a newer one (the re-plan's prospect after the owner's Mehet — nonOpenerReplan.ts); that the
 * address is the same is guaranteed by the `address_changed` exclusion.
 */
export async function coldLetterReached(c: NonOpenerCandidate): Promise<boolean> {
  if (!c.prospectId || !c.addressKey || !c.mailedProspectId) return false;
  if ((await bouncedAddressesOf(c.leadId)).has(c.addressKey)) return false;
  const bounced = await db
    .selectFrom("prospect as p")
    .select("p.id")
    .where("p.id", "=", c.mailedProspectId)
    .where(emailBouncedSql("p"))
    .executeTakeFirst();
  return !bounced;
}

/** Send (or dry-run) the follow-up to one candidate, through every gate. A skip by a cheap gate (before the letter is
 *  built) is marked `early`: the tick's bounded walk does not spend its budget on it. */
export async function sendNonOpenerFollowup(c: NonOpenerCandidate, deps: NonOpenerDeps = {}): Promise<NonOpenerOutcome> {
  const early = await earlyNonOpenerSkip(c, deps);
  if (early) return { kind: "skipped", reason: early, early: true };
  return sendBuiltNonOpener(c, deps);
}

/** The cheap gates — every one a DB read, no letter built, no page fetched. The PLAN gate first (production 2026-12-30:
 *  ~5 ms, and it holds nearly every candidate — no owner yes yet), the contact gate after it (sharedContactBlocks ~6.5 s a
 *  lead): contact-first walked ~2900 leads × 6.5 s and the hourly tick died on its 600 s limit. A lead held by both gates
 *  is held either way; only the reason shown changes. */
async function earlyNonOpenerSkip(c: NonOpenerCandidate, deps: NonOpenerDeps): Promise<string | null> {
  if (c.excluded) return NONOPENER_EXCLUSION_LABEL[c.excluded];
  return (await nonOpenerPlanBlocks(c.artifactId)) ?? nonOpenerContactSkip(c, deps);
}

/**
 * The CONTACT half of the cheap gates (everything before the plan gate): exclusion, no address, the country's sender
 * name, suppression, the shared-contact gate. The re-plan (nonOpenerReplan.ts) makes no plan for a lead held here — it
 * would get no letter whatever its plan. Hungarian reason, or null.
 */
export async function nonOpenerContactSkip(c: NonOpenerCandidate, deps: Pick<NonOpenerDeps, "senderName"> = {}): Promise<string | null> {
  if (c.excluded) return NONOPENER_EXCLUSION_LABEL[c.excluded];
  if (!c.address || !c.addressKey) return NONOPENER_EXCLUSION_LABEL.no_address;
  const senderName = (deps.senderName ?? personalSenderName(c.country)).trim();
  // ADR-0521 (owner 2026-11-30): the COUNTRY's sender — a foreign letter never borrows the Hungarian name.
  if (!senderName) return `${senderMissingReason(c.country)} — a levél csak személynévvel mehet ki (tulaj 2026-11-12)`; // i18n-exempt: operátori kimenet
  if (await isEmailSuppressed(c.address)) return NONOPENER_EXCLUSION_LABEL.unsubscribed;
  // The letter goes to the address our cold letter REACHED (coordinator 2026-12-08): the rules written since for a missing
  // proof of the address do not hold it — what speaks against the address still does (contradictionHold).
  const reached = await coldLetterReached(c);
  const shared = await sharedContactBlocks(c.leadId, "email", c.address, false, { deliveredBefore: reached });
  return shared ?? null;
}

/**
 * THE PLAN THE LETTER MAY LINK (owner 2026-12-08, via the production coordinator: „nem lehet benne régi mock típus. sem
 * olyan amit nem hagytam jóvá. Ha van kell jóváhagyom”): never a retired template (ADR-0423), and only a plan the OWNER
 * himself approved — his yes on THIS file (a re-render after it needs a new one). A Vera verdict or any machine pass does
 * not stand in for it; his yes stands in for Vera. A plan without it waits for the re-plan step (nonOpenerReplan.ts) and the
 * owner's page; the letter goes after his Mehet. Hungarian reason, or null.
 */
export async function nonOpenerPlanBlocks(artifactId: string | null): Promise<string | null> {
  if (!artifactId) return "nincs mock-artifact — nincs mit a tulajnak jóváhagynia"; // i18n-exempt: operátori kimenet
  const art = await db.selectFrom("mock_artifact").select("inputs").where("id", "=", artifactId).executeTakeFirst();
  const retired = retiredTemplateReason(art?.inputs);
  if (retired) return `${retired} — a nem-nyitó levél régi típusú tervet nem linkel: újratervezés, utána a tulaj jóváhagyó lapja`; // i18n-exempt: operátori kimenet
  const owner = await ownerApprovalBlock(artifactId);
  if (owner) return `${owner} — a nem-nyitó levél csak a tulaj által jóváhagyott tervet linkeli`; // i18n-exempt: operátori kimenet
  // The FLAGs and guard findings of the plan itself (an un-approved artifact status too).
  return artifactBlocks(artifactId, { ownerApproved: true });
}

async function sendBuiltNonOpener(c: NonOpenerCandidate, deps: NonOpenerDeps): Promise<NonOpenerOutcome> {
  if (!c.address || !c.addressKey) return { kind: "skipped", reason: NONOPENER_EXCLUSION_LABEL.no_address };
  const senderName = (deps.senderName ?? personalSenderName(c.country)).trim();
  const built = await buildNonOpenerLetterFor(c, { dryRun: deps.dryRun, senderName });
  if ("error" in built) return { kind: "skipped", reason: built.error };
  if (built.lang !== DEFAULT_LANG) {
    // A half-translated letter reads as a scam — THIS letter's own Hungarian fallbacks hold it (ADR-0488,
    // 2026-11-26: on the message, not on the whole pack; unmeasured = held).
    const own = (built.send as { untranslated?: readonly string[] }).untranslated;
    if (own === undefined || own.length > 0) return { kind: "skipped", reason: `NYELV: ${own?.length ?? "?"} szövegrész nincs ${built.lang} nyelven (Bábelre vár) — TARTVA, magyarul nem megy ki` }; // i18n-exempt: operátori kimenet
  }
  const gate = checkOutreachDraft(built.gate, c.leadName, built.lang, built.market);
  if (gate.verdict === "FLAG") return { kind: "skipped", reason: `§C FLAG: ${gate.reasons.join(" · ")}` }; // i18n-exempt: operátori kimenet
  if (!deps.offline && c.artifactId) {
    const health = await assessMockPhotos(c.artifactId);
    const art = await db.selectFrom("mock_artifact").select("inputs").where("id", "=", c.artifactId).executeTakeFirst();
    if (health.verdict === "unknown" || photoGateBlocks(health, photoAcksOf(art?.inputs))) {
      return { kind: "skipped", reason: `a mock képei nem rendben (${health.verdict}) — újragenerálás után mehet` }; // i18n-exempt: operátori kimenet
    }
  }
  if (deps.dryRun) return { kind: "dry-run", detail: built.send.subject };

  // NEMZETKÖZI B: the mock-outreach window in the LEAD's country (zone, holidays, row hours);
  // no country row → not sent (fail closed). The HU row reads mockOutreachWindowBlocks.
  const block = nonOpenerWindowBlocksIn(deps.now ?? new Date(), await leadCountryCfg(c.leadId));
  if (block) return { kind: "skipped", reason: block };
  const hero = deps.heroShot ?? (c.artifactId ? await ensureHeroShot(c.artifactId) : null);
  if (!hero) return { kind: "skipped", reason: "nincs nyitókép — a levél a képpel indul, kép nélkül nem megy" }; // i18n-exempt: operátori kimenet
  const { value: msg, fallbacks: mailFallbacks } = collectFallbacks(() => buildNonOpenerEmail(built.send, c.address!, { heroShotPath: hero, lang: built.lang, country: c.country ?? null }));
  // ORSZÁG-RÉTEG 3/6: the mail frame's own strings too — one Hungarian word holds the letter.
  if (built.lang !== DEFAULT_LANG && mailFallbacks.length) {
    return { kind: "skipped", reason: `NYELV: ${mailFallbacks.length} szövegrész nincs ${built.lang} nyelven (Bábelre vár) — TARTVA, magyarul nem megy ki` }; // i18n-exempt: operátori kimenet
  }
  if (!msg.text.includes(built.send.unsubscribeLink)) return { kind: "skipped", reason: "hiányzó leiratkozó-link" }; // i18n-exempt: operátori kimenet

  // Re-judge right before the claim: an answer, an open or an unsubscribe may have landed.
  const fresh = (await listNonOpenerCandidates({ onlyLeads: deps.onlyLeads ?? [c.leadId], now: deps.now })).find(
    (x) => x.leadId === c.leadId,
  );
  if (!fresh) return { kind: "skipped", reason: "a lead közben kikerült" }; // i18n-exempt: operátori kimenet
  if (fresh.excluded) return { kind: "skipped", reason: `${NONOPENER_EXCLUSION_LABEL[fresh.excluded]} (küldéskor újramérve)` }; // i18n-exempt: operátori kimenet
  if (fresh.addressKey !== c.addressKey || fresh.prospectId !== c.prospectId) {
    return { kind: "skipped", reason: "a célpont közben változott — a következő futás újraméri" }; // i18n-exempt: operátori kimenet
  }
  // ON CONFLICT DO NOTHING without a target covers BOTH unique keys: the lead's and the address's.
  const claim = await db
    .insertInto("nonopener_followup")
    .values({ lead_id: c.leadId, prospect_id: c.prospectId, address_key: c.addressKey, status: "claimed" })
    .onConflict((oc) => oc.doNothing())
    .returning("id")
    .executeTakeFirst();
  if (!claim) return { kind: "skipped", reason: NONOPENER_EXCLUSION_LABEL.already };
  try {
    const r = await (deps.mailer ?? getEmailSender()).send(msg);
    await db
      .updateTable("nonopener_followup")
      .set({ status: "sent", sent_at: new Date(), note: `${r.provider}:${r.id}` })
      .where("id", "=", claim.id)
      .execute();
    return { kind: "sent", detail: `${r.provider} ${c.address}` };
  } catch (e) {
    await db.deleteFrom("nonopener_followup").where("id", "=", claim.id).where("status", "=", "claimed").execute();
    return { kind: "skipped", reason: `küldési hiba (a foglalás feloldva, újrapróbálható): ${(e as Error).message}` }; // i18n-exempt: operátori kimenet
  }
}

export interface NonOpenerTickResult {
  readonly sent: number;
  readonly skipped: number;
  readonly eligible: number;
  readonly deferred?: string;
  readonly reasons?: readonly string[];
  /** The walk stopped on the time budget; the leads after it wait for the next tick. */
  readonly budgetStop?: string;
}

/**
 * One hourly tick: per country its share of the day's cap left (nonOpenerTickShare), never over the daily
 * cap, only inside the mock-outreach window. A skipped lead does not use up a slot — the tick walks on (bounded).
 */
export async function runNonOpenerFollowups(now: Date = new Date(), deps: NonOpenerDeps = {}): Promise<NonOpenerTickResult> {
  const started = Date.now();
  const budget = tickBudgetMs(deps);
  // Deferred only when no country's window is open (the HU row's sentence first, as before);
  // each lead's own window is re-read in sendNonOpenerFollowup.
  if (allCountriesSync().every((cfg) => nonOpenerWindowBlocksIn(now, cfg) !== null)) {
    return { sent: 0, skipped: 0, eligible: 0, deferred: mockOutreachWindowBlocks(now) ?? "egyik ország megkeresési ablaka sincs nyitva" }; // i18n-exempt: operátori kimenet
  }
  // 0155: each country counts against its own row's cap (Budapest day, as before).
  const sentBy = await sentTodayByCountry(now);
  const roomOf = (cc: string | null): number => nonOpenerDailyCapOf(cc) - (sentBy.get(cc ?? "") ?? 0);
  if (allCountriesSync().every((cfg) => roomOf(cfg.iso2) <= 0)) {
    return { sent: 0, skipped: 0, eligible: 0, deferred: "a nem-nyitó levél minden országban ki van kapcsolva vagy elérte a napi keretét" }; // i18n-exempt: operátori kimenet
  }
  // This tick's share per country: what is left of its day, spread over the window's remaining ticks.
  const share = new Map<string, number>();
  for (const cfg of allCountriesSync()) {
    if (nonOpenerWindowBlocksIn(now, cfg) !== null) continue;
    const s = nonOpenerTickShare(roomOf(cfg.iso2), now, cfg);
    if (s > 0) share.set(cfg.iso2, s);
  }
  const room = [...share.values()].reduce((a, b) => a + b, 0);
  if (room === 0) return { sent: 0, skipped: 0, eligible: 0, deferred: "e körre egyik országnak sem jut nem-nyitó levél" }; // i18n-exempt: operátori kimenet
  const ranked = (await listNonOpenerCandidates({ onlyLeads: deps.onlyLeads, now })).filter((c) => !c.excluded);
  // The cursor is the product walk's (a fixture run with onlyLeads, or a dry run, neither reads nor writes it).
  const useCursor = !deps.onlyLeads && !deps.dryRun;
  const cursor = useCursor ? await getSetting(NONOPENER_CURSOR_KEY) : null;
  const list = walkFromCursor(ranked, cursor);
  let sent = 0;
  let skipped = 0;
  const reasons: string[] = [];
  // Bounded walk: a lead skipped for a page problem must not stall the tick, nor make it crawl the whole list. Only the
  // leads that got as far as a built letter count (production 2026-12-08: the same ~35 leads, held by a cheap gate for
  // good, stood at the head of the list and spent the whole room × 4 every tick — the next lead never got its turn).
  let tried = 0;
  let walked = 0;
  let budgetStop: string | undefined;
  for (const c of list) {
    if (sent >= room || tried >= room * 4) break;
    if (Date.now() - started >= budget) {
      if (useCursor) await setSetting(NONOPENER_CURSOR_KEY, c.leadId);
      budgetStop = `időkeret (${Math.round(budget / 1000)} s) elfogyott ${walked}/${list.length} jelölt után — a többi a következő körben`; // i18n-exempt: operátori kimenet
      break;
    }
    walked++;
    if ((share.get(c.country ?? "") ?? 0) <= 0 || roomOf(c.country) <= 0) continue;
    const r = await sendNonOpenerFollowup(c, { ...deps, now });
    if (!(r.kind === "skipped" && r.early)) tried++;
    if (r.kind === "sent") {
      sent++;
      share.set(c.country ?? "", (share.get(c.country ?? "") ?? 0) - 1);
      sentBy.set(c.country ?? "", (sentBy.get(c.country ?? "") ?? 0) + 1);
    } else {
      skipped++;
      // The log line stays readable: the first reasons only (a full walk skips thousands).
      if (reasons.length < 40) reasons.push(`${c.leadName}: ${r.kind === "skipped" ? r.reason : r.detail}`);
    }
  }
  if (useCursor && !budgetStop && cursor) await setSetting(NONOPENER_CURSOR_KEY, "");
  return { sent, skipped, eligible: list.length, ...(reasons.length ? { reasons } : {}), ...(budgetStop ? { budgetStop } : {}) };
}
