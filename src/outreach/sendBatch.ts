// Outreach send pipeline (PILOT.md §7d ② — B szelet). Turns the §C-gated
// draft surface into an actual sender: eligible prospects → draft → §C gate →
// e-mail (EmailSender adapter: mock/outbox locally, SMTP once creds exist) →
// created→sent funnel edge. The gate is IN the pipe — a FLAGged draft is
// skipped and reported, never sent (§C: judge, don't fix).
//
// Volume discipline: cold-mail deliverability needs low, paced sends (fresh
// sending domain). Default cap + inter-send delay are deliberately conservative;
// the operator raises them consciously per run, not by default.

import { emailLabelSuspect } from "../email/leadEmails.js";
import { isClosedPlaceName } from "../scraper/closedPlace.js";
import { buildDraftForProspect, composeBody, draftOfferPercent, type OutreachDraft } from "./draft.js";
import { loadCopyOverride, withMailOverride } from "./copyOverride.js";
import { stampOutreachOffer } from "../payment/offers.js";
import { checkOutreachDraft } from "./outreachCheck.js";
import { ensureHeroShot } from "./heroShot.js";
import { renderGateFor, renderGateReason } from "./mockRenderGate.js";
import { ownerApprovalBlock, qaBlockReason, qaReviewState } from "./mockQaReview.js";
import { assessMockPhotos, photoAcksOf, photoGateBlocks } from "./mockPhotoHealth.js";
import {
  ackCoversVerdicts,
  blockingVerdicts,
  hasLanguageHold,
  LANGUAGE_HOLD_WAY_OUT,
  hasPendingReview,
  verdictAckOf,
  verdictReasonLine,
} from "./mockVerdictGate.js";
import { buildOutreachEmail } from "../email/outreachEmail.js";
import { getEmailSender, type EmailMessage, type SendResult } from "../email/sender.js";
import { tagLink } from "./openVia.js";
import { markOwnViewLinks } from "../console/prospectPath.js";
import { sql } from "kysely";
import { LEAD_MIN_OWN_PHOTOS_SQL, LEAD_OWN_PHOTOS_SQL, MOCK_CURRENT_GENERATOR_SQL, MOCK_OWN_PHOTOS_OK_SQL, MOCK_TOWN_PICK_OK_SQL } from "./mockPhotoGate.js";
import { recipientKey, recipientKeySql } from "../email/address.js";
import { alertDayGuard, coldLettersFor, dayGuardReason, dropColdLetter, recordColdLetter, setLetterMessageId, SPAM_MAILBOX_REPLACED, SPAM_MAILBOX_STATUS } from "./coldMailLog.js";
import { db } from "../db/client.js";
import { sharedContactBlocks } from "./sharedContactGate.js";
import { DEFAULT_LANG } from "../i18n/lang.js";
import { collectFallbacks, ensureLanguagePack, loadPack } from "../i18n/packs.js";
import { config } from "../config.js";
import { countryConfigSync, countryOf } from "../country.js";
import { lodgingMatchHold } from "../scraper/lodgingMatch.js";
import { babelHoldReason, outreachWindowBlocksIn } from "./countryOutreach.js";
import { alreadyCustomerBlocks } from "./customerGate.js";
import { isTestLeadName } from "./ownerTestPhone.js";
import { planCountStill } from "./planSet.js";
import { assignVariants, CONTROL_LETTER, controlOf, recordSendVariants, type LetterVariants } from "./experiment.js";
import { fixLetterDraft } from "./fixLetterCopy.js";
import { mailHeroUrl, remoteHeroActive, storeMailHero } from "./emailOpen.js";
import { cachedPartnerProof, portalLetterFor } from "./searchProof.js";
import { onBigPortal } from "../scraper/portalPresence.js";
import { composePersonalBody, ownerLetter, personalParts, personalSenderName, priceSentence } from "./experimentCopy.js";
import { senderMissingReason } from "./countrySender.js";
import { undeliverableReason } from "./addressDeliverable.js";
import { hostBrandImages } from "../email/hostedBrandImages.js";
import { D_ARM_HOST, dArmLeftover, dArmText, letterArmProblem, recordLetterArm, warmLinkHost, warmLinkLeftover, type LetterArmChoice } from "./letterArm.js";
import type { OwnerLayout } from "../email/outreachEmail.js";

export interface SendableProspect {
  readonly id: string;
  readonly leadName: string;
  readonly contactEmail: string;
  readonly segment: string | null;
}

/**
 * ADDRESS-level suppression (§C, Grt. opt-out): true if this e-mail address
 * ever unsubscribed on ANY prospect row. The opt-out belongs to the PERSON,
 * not to the tracking token — a re-generated mock (new prospect row) for the
 * same recipient must never re-mail them. Guard-agent finding, 2026-08-01.
 */
export async function isEmailSuppressed(email: string): Promise<boolean> {
  // The PERSON, not the spelling: `name+tag@` said stop for `name@` too (recipientKey).
  const key = recipientKey(email);
  if (!key) return false;
  const hit = await db
    .selectFrom("prospect")
    .select("id")
    // ⛔ NORMALISED comparison (2026-09-12). This used to be a raw string equality,
    // which held only because every scraper path happens to lowercase what it
    // extracts. The operator-typed address did not: `Info@Panzio.hu` entered on a
    // second tracked link would not have matched an opt-out stored as
    // `info@panzio.hu`, and we would have mailed someone who said stop. The mobile
    // channel has compared normalised values since day one (isPhoneSuppressed) —
    // this is its twin. See src/email/address.ts for what the rule does NOT fold.
    .where(sql<boolean>`${recipientKeySql("contact_email")} = ${key}`)
    .where("unsubscribed_at", "is not", null)
    .limit(1)
    .executeTakeFirst();
  return Boolean(hit);
}

/**
 * The BATCH twin of isEmailSuppressed (offer-followup tick 2026-12-30: one call per candidate × ~4000
 * candidates, each a sequential scan of prospect, put the hourly tick past its 600 s limit): every
 * suppressed address key in ONE read, the very same comparison. `set.has(recipientKey(email))` ≡
 * isEmailSuppressed(email) for a non-empty key.
 */
export async function suppressedEmailKeys(): Promise<Set<string>> {
  const rows = await db
    .selectFrom("prospect")
    .select(sql<string | null>`${recipientKeySql("contact_email")}`.as("k"))
    .where("unsubscribed_at", "is not", null)
    .execute();
  return new Set(rows.map((r) => r.k).filter((k): k is string => Boolean(k)));
}

/**
 * ⛔ ADDRESS-level one-shot: has a cold mail ALREADY gone to this address, on ANY
 * prospect row? (Elek FK-004 ③.)
 *
 * The "one cold outreach per channel" promise used to be keyed on the prospect
 * RECORD (`prospect.email_sent_at` of that row), which is not what the promise
 * means: generate a second tracked link for the same lead — a new mock, a re-run,
 * an operator creating a fresh row — and the SAME PERSON receives a second cold
 * letter with the same subject. Measured 2026-09-11 on the test park: two prospect
 * rows, one address, two sendable mails.
 *
 * Normalised comparison (`recipientKey`: trimmed, lowercased, plus-tag folded): the promise is about the human being
 * written to, and `Elek@…` / `elek@…` is the same mailbox at every provider we can
 * reach. Since 2026-09-12 `isEmailSuppressed` uses the SAME rule — the opt-out and the
 * one-shot may not disagree about who the recipient is.
 */
export async function emailAlreadyMailed(email: string): Promise<boolean> {
  // Plus-subaddress folded (owner ruling 2026-10-03): `name+tag@` and `name@` are one person.
  const key = recipientKey(email);
  if (!key) return false;
  const hit = await db
    .selectFrom("prospect")
    .select("id")
    .where(sql<boolean>`${recipientKeySql("contact_email")} = ${key}`)
    .where("email_sent_at", "is not", null)
    .limit(1)
    .executeTakeFirst();
  return Boolean(hit);
}

/**
 * Prospects eligible for a cold send: the E-MAIL channel is still unused
 * (email_sent_at IS NULL, ADR-0082), they have a recipient address, and have not
 * unsubscribed — checked at ADDRESS level (no prospect row with the same e-mail
 * may carry an opt-out).
 *
 * Status filter: 'created' (untouched) OR 'sent' (contacted on the OTHER channel,
 * e.g. SMS — the mail is still a first e-mail, not a re-send). Anything further
 * (opened/engaged/converted) means the lead already reacted; a BULK cold mail is
 * the wrong instrument there, so the batch leaves it to the operator's per-prospect
 * button, which applies the same channel guard.
 */
export async function listSendableProspects(): Promise<SendableProspect[]> {
  const rows = await db
    .selectFrom("prospect")
    .innerJoin("lead", "lead.id", "prospect.lead_id")
    // Curator sign-off gate (owner rule, 2026-08-06): only prospects whose mock artifact a human
    // curator has APPROVED are sendable. The inner join drops prospects with no artifact, and the
    // status filter drops un-reviewed ('generated') / 'rejected' mocks → no blind auto-send.
    .innerJoin("mock_artifact", "mock_artifact.id", "prospect.mock_artifact_id")
    .select([
      "prospect.id as id",
      "lead.name as leadName",
      "prospect.contact_email as contactEmail",
      "prospect.segment as segment",
      "prospect.created_at as createdAt",
    ])
    .where("prospect.status", "in", ["created", "sent"])
    .where("prospect.email_sent_at", "is", null)
    .where("mock_artifact.status", "=", "approved")
    .where("prospect.contact_email", "is not", null)
    .where("prospect.unsubscribed_at", "is", null)
    // ADDRESS-level opt-out, on the NORMALISED value — same rule as isEmailSuppressed
    // below, which re-checks it per prospect. Two places may not disagree about who
    // said stop.
    .where(
      sql<boolean>`not exists (
        select 1 from prospect unsub
        where ${recipientKeySql("unsub.contact_email")} = ${recipientKeySql("prospect.contact_email")}
          and unsub.unsubscribed_at is not null
      )`,
    )
    // ADDRESS-level one-shot (Elek FK-004 ③): a second prospect row pointing at an
    // address we already mailed is NOT sendable — the per-row email_sent_at above
    // only ever spoke for its own row.
    .where(
      sql<boolean>`not exists (
        select 1 from prospect mailed
        where ${recipientKeySql("mailed.contact_email")} = ${recipientKeySql("prospect.contact_email")}
          and mailed.email_sent_at is not null
      )`,
    )
    // ONE ROW PER ADDRESS, the oldest (Elek FK-004 ③). Without this the batch would
    // still only send once — `sendOutreachMail` re-checks the address before the claim
    // — but the list an operator reads as "ennyi megy ki" would count the same person
    // twice, and a run would report a skip that looks like a failure. The rule and what
    // the screen says about it have to be the same rule.
    .distinctOn(recipientKeySql("prospect.contact_email"))
    .orderBy(recipientKeySql("prospect.contact_email"))
    .orderBy("prospect.created_at", "asc")
    .execute();
  return rows
    .filter((r) => Boolean(r.contactEmail))
    // distinctOn forced the address into the primary sort key — restore the queue order.
    .sort((a, b) => new Date(a.createdAt as unknown as string).getTime() - new Date(b.createdAt as unknown as string).getTime())
    .map(({ id, leadName, contactEmail, segment }) => ({
      id,
      leadName,
      contactEmail: contactEmail as string,
      segment,
    }));
}

/**
 * MELYIK kapu adta a leletet.
 *
 * ⛔⛔ MÉRT HAZUGSÁG (2026-09-19, tulajdonosi bejelentés): a piszkozat-lap piros sávja
 * „a jogszerűségi kapu tiltja (az okok lent)"-et írt — miközben ugyanazon a képernyőn a
 * §C-jelvény ZÖLD PASS volt, és az „okok" sem voltak lent (a §C nem talált semmit). A
 * valódi visszatartó a DIZÁJN-ŐR leletének megerősítése volt. A `flagged` kimenet eddig
 * nem mondta meg, melyik kapuból jött, ezért a képernyő egy ártatlan kaput nevezett meg,
 * és elhallgatta az egyetlen dolgot, ami számít: hogy a kurátor egy kattintással kiküldheti.
 */
export type FlagGate =
  /** §C — jogszerűség (GDPR/Grt.): ez TILT, ezen a kurátor sem léphet át. */
  | "legal"
  /** ADR-0134/0150 — a kiszállított lap kép-egészsége: kurátori tudomásulvétellel átléphető. */
  | "photo"
  /** ADR-0126 — generáláskori őr-lelet: FIGYELMEZTET, a küldés-gomb felugrója kiküldi. */
  | "verdict";

export type SendOutcome =
  | { readonly kind: "sent"; readonly emailId: string; readonly provider: string }
  | { readonly kind: "dry-run"; readonly subject: string }
  | {
      readonly kind: "flagged";
      readonly reasons: readonly string[];
      readonly gate: FlagGate;
      /**
       * ⭐ A KURÁTOR EGY KATTINTÁSSAL KIKÜLDHETI (tulajdonosi rendelet, 2026-09-19).
       * True = a lelet FIGYELMEZTET: a küldés gomb felugrója megmutatja, és a megerősítés
       * kiküldi. False = nincs mit kiküldeni (nincs renderelt lap, vagy a link MÁS mock
       * tartalmát vinné a leadhez), vagy a JOG tiltja (§C) — ezeken a kurátor sem léphet át,
       * mert itt nem a rendszer bírálja felül a döntését, hanem a termék hiányzik mögüle.
       */
      readonly confirmable: boolean;
    }
  | { readonly kind: "skipped"; readonly reason: string };

export interface SendReport {
  readonly prospectId: string;
  readonly leadName: string;
  readonly to: string;
  readonly outcome: SendOutcome;
}

export interface MailSendability {
  /** True only if the send path would REALLY proceed right now, with ONE click. */
  readonly sendable: boolean;
  /**
   * Why not, in the send path's OWN words — never a second copy of the rule.
   * Null when a gate is the blocker (its reasons are in `reasons`) or when sendable.
   */
  readonly reason: string | null;
  /**
   * The §C LEGAL gate is what blocks. ⛔ ONLY §C — this used to be true for EVERY
   * `flagged` outcome, so the screen accused the legal gate of a design-guard finding
   * while its own badge showed „Jogszerűségi kapu: PASS" right above.
   */
  readonly gateBlocked: boolean;
  /**
   * ⭐ NEM TILTÁS, HANEM KÉRDÉS (tulajdonosi rendelet, 2026-09-19: „megtiltom, hogy a
   * rendszer felülbírálja a kurátori döntést"). True = a lelet figyelmeztet, és a küldés
   * gomb felugrója a kurátor megerősítésére KIKÜLDI. A képernyő ezt nem nevezheti
   * „nem küldhető"-nek: az a mondat a kurátort a saját döntésétől tiltja el.
   */
  readonly needsConfirm: boolean;
  /** Which gate spoke — the screen must name THIS one, never another. */
  readonly gate: FlagGate | null;
  /** The gate's OWN sentences, so the screen never has to say „az okok lent" in vain. */
  readonly reasons: readonly string[];
}

/**
 * „Mehet ki most?" — answered by the SAME function the button runs (Elek FK-004 Z1/Z2).
 *
 * ⛔ WHY THIS EXISTS: the draft screen used to answer that question with the §C verdict
 * badge („PASS — küldhető"), and §C is ONE of NINE gates in sendOutreachMail. Measured
 * 2026-09-13: three ELEK prospects would have shown „küldhető" while the send path
 * refused them with „a mock kurátori jóváhagyásra vár", and the FK-004 letter kept
 * claiming „küldhető" AFTER it had already gone out (the one-shot had closed the
 * channel). A screen that re-derives the answer from the half of the state it happens
 * to hold is the same rule in two copies; this asks the predicate itself.
 *
 * Read-only: `dryRun` returns before anything is sent, `probe` keeps the language-pack
 * step from provisioning.
 */
export async function describeMailSendability(prospectId: string): Promise<MailSendability> {
  const r = await sendOutreachMail(prospectId, { dryRun: true, probe: true });
  const none = { needsConfirm: false, gate: null, reasons: [] as readonly string[] };
  switch (r.outcome.kind) {
    case "dry-run":
      return { sendable: true, reason: null, gateBlocked: false, ...none };
    case "flagged":
      return {
        sendable: false,
        // ADR-0329: an unconfirmable verdict finding (a MISSING Vera review) has a real reason —
        // the way out is its last line; without it the strip said „ismeretlen ok".
        reason: r.outcome.gate === "verdict" && !r.outcome.confirmable ? (r.outcome.reasons.at(-1) ?? null) : null,
        // ⛔ ONLY the legal gate may be called a block (see MailSendability.gateBlocked).
        gateBlocked: r.outcome.gate === "legal",
        // A guard finding is a WARNING with a second click behind it — the send route
        // (heldForSendConfirm) pops the dialog and sends on confirmation.
        needsConfirm: r.outcome.confirmable,
        gate: r.outcome.gate,
        reasons: r.outcome.reasons,
      };
    case "skipped":
      return { sendable: false, reason: r.outcome.reason, gateBlocked: false, ...none };
    case "sent":
      // Unreachable with dryRun — and if it ever happens, the screen must not call it
      // sendable: a probe that SENT is a defect, not a green light.
      return { sendable: false, reason: "a próba tévedésből küldött — ez hiba, jelezd", gateBlocked: false, ...none };
  }
}

type BuiltDraft = NonNullable<Awaited<ReturnType<typeof buildDraftForProspect>>>;
export interface ComposedLetter {
  readonly letter: OutreachDraft | null;
  readonly variants: LetterVariants;
  readonly owner: { layout: OwnerLayout; fromName: string } | null;
  readonly vcheck: ReturnType<typeof checkOutreachDraft> | null;
}

/**
 * THE LETTER OF A VARIANT — one composer for the send and the approval page's „Levél” tab (owner 12-04, „tényleg az
 * látszódjon, ami kimegy”). The owner's letter replaces the old boxed letter (owner 2026-11-23: „a javított szöveg kell a
 * régi kinézettel”; the old letter must never go out again), the plain / personal layouts keep their own builders; the
 * §C gate judges the finished letter and a FLAGged variant falls back to the control (the owner's letter).
 */
export function composeOutgoingLetter(
  d: BuiltDraft,
  city: string | null,
  v0: LetterVariants,
  fix: boolean,
  /** ADR-0563: the partner proof of a portal lead (cachedPartnerProof) — today's letter only, never the `kereses` one. */
  portalProof: Parameters<typeof ownerLetter>[6] = null,
): ComposedLetter {
  let owner: { layout: OwnerLayout; fromName: string } | null = null;
  let variants = v0;
  // The letter the variants make: subject, and for `price_line` the price part of the body (the
  // body is RE-COMPOSED from the parts, so the HTML and the gated text stay one, §I).
  const letterOf = (v: LetterVariants): OutreachDraft | null => {
    if (v.bodyStyle === "boxed") {
      // ADR-0563: today's letter to a portal lead gets the partner proof after the billboard paragraph.
      const o = ownerLetter(d.input, d.draft, d.lang, d.market.country, city, v.portal, v.portal ? null : portalProof);
      if (!o) return null;
      owner = { layout: o.layout, fromName: o.fromName };
      const untranslated = [...new Set([...(d.draft.untranslated ?? []), ...o.untranslated])];
      const draft = v.subject ? { ...o.draft, subject: v.subject } : o.draft;
      return untranslated.length ? { ...draft, untranslated } : draft;
    }
    let out: OutreachDraft = v.subject ? { ...d.draft, subject: v.subject } : d.draft;
    const links = { cta: out.link, unsub: out.unsubscribeLink, privacy: out.privacyLink, ...(out.whyLink ? { why: out.whyLink } : {}) };
    if (v.bodyStyle === "personal") {
      // The personal first-person letter (experimentCopy.ts): its own parts and body, the price line
      // in its place; today's price sentence keeps its discount footnote.
      // 3/10: a foreign letter's own texts join the fallback measure — a personal variant with any
      // untranslated sentence fails the §C gate below and the (translated) control letter goes out.
      const { value: parts, fallbacks } = collectFallbacks(() => personalParts(d.input, out, v.priceLine, personalSenderName(d.market.country)));
      const { value: body, fallbacks: bodyFallbacks } = collectFallbacks(() => composePersonalBody(parts, links, d.lang));
      // The price sentence was chosen in assignVariants (outside this measure) — re-measured here.
      const priceFallbacks = v.keys.price_line === "mondat"
        ? collectFallbacks(() => priceSentence(d.lang, d.draft.parts.priceOffer ?? "", d.market.country)).fallbacks
        : [];
      const untranslated = out.untranslated ? [...new Set([...out.untranslated, ...fallbacks, ...bodyFallbacks, ...priceFallbacks])] : out.untranslated;
      return { ...out, parts, body, ...(untranslated ? { untranslated } : {}) };
    }
    if (v.priceLine !== undefined) {
      // No discount in the letter → the discount's validity footnote has nothing to qualify.
      const parts = { ...out.parts, p3: v.priceLine, fine: "" };
      const body = composeBody(parts, { cta: out.link, unsub: out.unsubscribeLink, privacy: out.privacyLink, ...(out.whyLink ? { why: out.whyLink } : {}) }, d.lang);
      out = { ...out, parts, body };
    }
    return out;
  };
  // The owner's letter has no inbox line (its first visible text is the greeting).
  if (variants.bodyStyle === "boxed" && variants.firstLine) variants = { ...variants, firstLine: undefined };
  const gated = (l: OutreachDraft) =>
    checkOutreachDraft({ ...l, body: variants.firstLine ? `${variants.firstLine}\n\n${l.body}` : l.body }, d.input.leadName, d.lang, d.market, { letter1206: d.input.letter1206 === true });
  let letter = fix ? fixLetterDraft(d.draft, d.input.leadName, d.lang) : letterOf(variants);
  let vcheck = letter ? gated(letter) : null;
  if (!fix && (!letter || vcheck?.verdict === "FLAG")) {
    if (vcheck) console.warn(`[experiment] a változat elbukott a §C-kapun (${JSON.stringify(variants.keys)}): ${vcheck.reasons.join(" · ")} → kontroll-levél`);
    // The control is the OWNER'S letter — never the old one (owner 2026-11-23).
    variants = controlOf(variants);
    owner = null;
    letter = letterOf(variants);
    vcheck = letter ? gated(letter) : null;
  }
  return { letter, variants, owner, vcheck };
}

/** The send's mail options for a composed letter (the preview uses the same; the hero source is the caller's). */
export function outgoingMailOptions(d: BuiltDraft, c: ComposedLetter, fix: boolean) {
  return {
    lang: d.lang,
    openVia: "e" as const,
    country: d.input.country ?? null,
    ...(c.variants.firstLine ? { firstLine: c.variants.firstLine } : {}),
    ...(c.variants.fromName ? { fromName: c.variants.fromName } : c.owner ? { fromName: c.owner.fromName } : {}),
    // Owner 12-11: the lead's sender-name arm (50/50, experiment.ts leadSenderArm) — only the From name differs.
    ...(c.variants.senderArm ? { senderArm: c.variants.senderArm } : {}),
    bodyStyle: fix ? ("fix" as const) : c.variants.bodyStyle,
    ...(c.owner ? { owner: c.owner.layout } : {}),
    noImage: !c.variants.image,
    ...(c.variants.priceLine !== undefined ? { noPriceBox: true } : {}),
  };
}

/** The variant's name as the approval page shows it above the letter. */
export function variantLabel(v: LetterVariants): string {
  // A non-participant (sample, preview) carries the portal letter without a recorded key.
  const body = v.keys.body_style ?? (v.portal ? "kereses" : "control");
  const names: Record<string, string> = { control: "kontroll — a tulaj levele", kereses: "kereses — a portálos levél (a tulaj szövege, 12-04)", plain: "egyszerű levél", szemelyes: "személyes levél" };
  const rest = Object.entries(v.keys).filter(([dim, k]) => dim !== "body_style" && k && k !== "control").map(([dim, k]) => `${dim}: ${k}`);
  return [names[body] ?? body, ...rest].join(" · ");
}

/**
 * THE APPROVAL PAGE'S „Levél” TAB (owner 12-04 13:06, „ÉS EZ A RÉGI KURVA LEVÉL HONNAN A PICSÁBÓL JÖTT???”): the preview
 * showed the OLD draft (draft.ts, „– kész honlap”, two looks, 14 days free) and without the lead's language — so its button
 * and price box stayed Hungarian in a Croatian letter — while the send has built the OWNER'S letter since 11-23. The preview
 * now builds the very letter the send builds when no experiment variant is drawn (the control = the owner's letter,
 * ownerLetter), in the lead's language, with the owner's edited wording (copyOverride), the sender, the layout and the
 * country mailbox the send uses. A letter that cannot be built is not replaced by the old one: the reason is returned.
 */
export async function buildOutgoingPreview(
  prospectId: string,
  opts: { heroShotPath?: string | null; to?: string } = {},
): Promise<{ msg: ReturnType<typeof buildOutreachEmail>; lang: string; subject: string; variant: string } | { reason: string }> {
  const p = await db
    .selectFrom("prospect")
    .innerJoin("lead", "lead.id", "prospect.lead_id")
    .select([
      "prospect.contact_email as contactEmail",
      "prospect.mock_artifact_id as artifactId",
      "lead.id as leadId",
      "lead.name as leadName",
      sql<string | null>`lead.raw->>'city'`.as("leadCity"),
      // The same keys as the send (ADR-0563: + the big-portal presence keys for the partner proof).
      sql<Record<string, unknown> | null>`jsonb_build_object('portalSearch', lead.raw->'portalSearch', 'website', lead.raw->'website',
        'websiteStatus', lead.raw->'websiteStatus', 'portalProfiles', lead.raw->'portalProfiles', 'listings', lead.raw->'listings',
        'portalPresence', lead.raw->'portalPresence')`.as("leadSearchRaw"),
    ])
    .where("prospect.id", "=", prospectId)
    .executeTakeFirst();
  const d0 = await buildDraftForProspect(prospectId);
  if (!p || !d0) return { reason: "a piszkozat nem állítható elő" };
  const override = await loadCopyOverride(prospectId);
  const d = { ...d0, draft: withMailOverride(d0.draft, override, d0.lang) };
  if (d.lang !== DEFAULT_LANG) await loadPack(d.lang);
  // The same draw as the send (assignVariants, the lead's own variant) — read-only.
  const v = await assignVariants({
    lang: d.lang,
    leadName: d.input.leadName,
    city: p.leadCity,
    price: d.draft.parts.priceList,
    offerPrice: d.draft.parts.priceOffer,
    country: d.market.country,
    // The targeted lead's portal letter (no draw, ADR-0566) — not where the owner's own wording goes out.
    portal: override ? null : await portalLetterFor(p.leadSearchRaw, d.market.country).catch(() => null),
    participate: !isTestLeadName(p.leadName) && !override,
    leadId: p.leadId,
  });
  const portalProof = onBigPortal(p.leadSearchRaw) ? await cachedPartnerProof().catch(() => null) : null;
  const c = composeOutgoingLetter(d, p.leadCity, v, false, portalProof);
  if (!c.letter) return { reason: `a tulaj levele nem állítható össze: ${senderMissingReason(d.market.country)} — a régi levél nem mehet ki` };
  if (c.vcheck?.verdict === "FLAG") return { reason: `a levél jogi ellenőrzése nem engedi ki: ${c.vcheck.reasons.join(" · ")}` };
  if (d.lang !== DEFAULT_LANG && c.letter.untranslated?.length) return { reason: babelHoldReason(d.lang, c.letter.untranslated.length) };
  // The same picture as the send (owner 12-05: the sample came without it): the caller's shot, else ensureHeroShot here.
  // A letter that should carry it and has none would not go out (the send's guard) — the preview says so.
  const heroShotPath = !c.variants.image ? null
    : opts.heroShotPath !== undefined ? opts.heroShotPath
    : p.artifactId ? await ensureHeroShot(p.artifactId) : null;
  if (p.artifactId && c.variants.image && !heroShotPath) return { reason: "a levélbe szánt mock-kép nem készült el — a levél kép nélkül nem mehet ki" }; // i18n-exempt: operátori ok
  const msg = buildOutreachEmail(c.letter, opts.to ?? p.contactEmail ?? "cimzett@example.com", {
    heroShotPath,
    ...outgoingMailOptions(d, c, false),
    // ADR-0529: from the lead's country's own mailbox (also in outgoingMailOptions; stated here for the wiring check).
    country: d.input.country ?? null,
  });
  return { msg, lang: d.lang, subject: c.letter.subject, variant: variantLabel(c.variants) };
}

/**
 * Send ONE prospect's outreach mail through the full gate. Safe to call for
 * any prospect id — every precondition is re-checked here (not only in the
 * batch query), so the console button and the CLI share one guarded path.
 *
 * `probe` (Elek FK-004 Z1/Z2): run the gate sequence WITHOUT provisioning anything,
 * so a SCREEN can ask the very same question the button answers. The only difference
 * is the language-pack step — `ensureLanguagePack` would pay an AI call and write the
 * DB, which a GET render must never do; in probe mode the letter's own fallbacks are measured against the
 * pack as it is (before Bábel's seed is applied), so the probe is never more permissive than the real send. Use
 * with `dryRun`, or nothing will stop it from actually sending.
 */
export async function sendOutreachMail(
  prospectId: string,
  // `sampleTo`: build the letter EXACTLY as the send would, then mail it to this address only (the
  // owner's check of the coded letter, 2026-11-23) — no claim, no stamp, no variant record, every
  // mock link own-view marked, outside the send window. Never set by the dispatcher.
  // `fixLetter`: THE CORRECTION LETTER (fixLetter.ts, ADR-0508) — the id of an APPROVED fix_letter row whose new
  // prospect this is. Every send-time gate below runs; the letter is the owner's text (fixLetterCopy.ts), no experiment,
  // no offer stamp; the address-level one-shot gives way to the row's own once-per-lead stamp (claimed atomically).
  // `replaceSpamLetter`: ADR-0604 (owner 2026-12-11) — the cold_mail_log id of this lead's letter that left from a fresh
  // country mailbox (Gmail spam). The SAME letter goes again to the same address from the lane's box, and the report
  // does not see a new send: no stamp is written or lifted (email_sent_at, sent_at, status, dispatch row, offer,
  // variants stay the original's); only cold_mail_log gets the letter (resend). Every other send-time gate runs.
  // `letterArm` + `deliver`: the letter split's arm (letterArm.ts, Production 2026-12-15); c is sent by `deliver`.
  // `senderBox`: the warm-up box this letter leaves from (warmSender.ts, Ferenc 2026-12-15); absent = the lane's box.
  opts: { dryRun?: boolean; probe?: boolean; sampleTo?: string; fixLetter?: string; replaceSpamLetter?: string; letterArm?: LetterArmChoice; deliver?: (msg: EmailMessage) => Promise<SendResult>; senderBox?: string } = {},
): Promise<SendReport> {
  const replace = opts.replaceSpamLetter ?? null;
  const arm = opts.letterArm ?? null;
  const p = await db
    .selectFrom("prospect")
    .innerJoin("lead", "lead.id", "prospect.lead_id")
    .select([
      "prospect.id as id",
      "prospect.status as status",
      "prospect.email_sent_at as emailSentAt",
      "prospect.contact_email as contactEmail",
      "prospect.unsubscribed_at as unsubscribedAt",
      "prospect.mock_artifact_id as artifactId",
      "lead.id as leadId",
      "lead.name as leadName",
      "lead.contact_block_at as contactBlockAt",
      sql<string | null>`lead.raw->>'city'`.as("leadCity"),
      "lead.lat as leadLat",
      "lead.lng as leadLng",
      sql<string | null>`lead.raw->>'country'`.as("leadCountry"),
      // body_style `kereses` — the portal letter (owner 2026-12-04): the big-portal presence decides (searchProof.ts)
      // ADR-0563: + the big-portal presence keys (bigPortalPresence) — a portal lead's today letter carries the partner proof.
      sql<Record<string, unknown> | null>`jsonb_build_object('portalSearch', lead.raw->'portalSearch', 'website', lead.raw->'website',
        'websiteStatus', lead.raw->'websiteStatus', 'portalProfiles', lead.raw->'portalProfiles', 'listings', lead.raw->'listings',
        'portalPresence', lead.raw->'portalPresence')`.as("leadSearchRaw"),
      sql<string | null>`(select sd.country from scrape_run sr join scraper_definition sd on sd.id = sr.scraper_definition_id
                           where sr.id = lead.scrape_run_id)`.as("leadAreaCountry"),
    ])
    .where("prospect.id", "=", prospectId)
    .executeTakeFirst();

  const base = { prospectId, leadName: p?.leadName ?? "?", to: p?.contactEmail ?? "?" };
  if (!p) return { ...base, outcome: { kind: "skipped", reason: "nincs ilyen prospect" } };
  if (p.unsubscribedAt) {
    return { ...base, outcome: { kind: "skipped", reason: "leiratkozott — küldés tilos" } };
  }
  // NEMZETKÖZI B védőháló: „ne keressük” on the LEAD — a prospect created after the block (a
  // re-generated mock) carries no unsubscribed_at of its own, the lead's mark still stops it.
  if (p.contactBlockAt) {
    return { ...base, outcome: { kind: "skipped", reason: "a lead „ne keressük” jelet kapott (elutasító / nem érintett) — küldés tilos" } };
  }
  // ADR-0562 (coordinator 12-04): the photo rule's VERSION checks (generator, own-photo count, current town pick) are for the
  // plans nobody looked at. A plan the owner said Mehet to — on THIS file (mtime, ownerApprovalBlock) — is not vetoed by
  // them: 12-04 09:56–10:08, 9 owner-approved plans stopped at the send because the town picker's version rose after his yes
  // (v27), while the refresh and the re-plan rightly never touch an owner-approved plan — a deadlock. The broken-photo
  // check below (health.broken) still stops an approved plan.
  const ownerYes = p.artifactId ? (await ownerApprovalBlock(p.artifactId)) === null : false;
  // 2026-11-24 (Zsejka Apartman: 60 own photos, the mock showed the town church three times): a lead
  // that HAS its own photos never gets a mock without them — every send path, the owner's sample too.
  if (p.artifactId && !ownerYes) {
    const photoGate = (
      await sql<{ leadPhotos: number; minOwn: number; mockOk: boolean; mockPhotos: number; mockCurrent: boolean }>`
        select ${LEAD_OWN_PHOTOS_SQL} as "leadPhotos", ${LEAD_MIN_OWN_PHOTOS_SQL} as "minOwn", ${MOCK_OWN_PHOTOS_OK_SQL} as "mockOk",
               ${MOCK_CURRENT_GENERATOR_SQL} as "mockCurrent",
               case when jsonb_typeof(a.inputs->'siteData'->'photos') = 'array'
                    then jsonb_array_length(a.inputs->'siteData'->'photos') else 0 end as "mockPhotos"
        from lead l, mock_artifact a
        where l.id = ${p.leadId} and a.id = ${p.artifactId}`.execute(db)
    ).rows[0];
    // A mock from before the generator fix (2026-11-23) never goes out: it is the plain, every-module page.
    if (photoGate && !photoGate.mockCurrent) {
      return { ...base, outcome: { kind: "skipped", reason: "a mock a 2026-11-23-i generátor-javítás előtt készült — újragenerálandó, így nem mehet ki" } }; // i18n-exempt: operátori ok
    }
    if (photoGate && Number(photoGate.leadPhotos) >= Number(photoGate.minOwn) && !photoGate.mockOk) {
      return {
        ...base,
        outcome: {
          kind: "skipped",
          reason: `a leadnek ${photoGate.leadPhotos} saját képe van, a mockban ${photoGate.mockPhotos} — a mock újragenerálandó, így nem mehet ki`, // i18n-exempt: operátori ok
        },
      };
    }
  }
  // 2026-11-25 (ADR-0479, plan kepnelkuli-hero ⑩): a lead with fewer own photos goes only with the town's
  // pictures picked by the CURRENT picker version and threshold — never the old single Wikipedia lookup,
  // never a typographic page.
  if (p.artifactId && !ownerYes) {
    const g = (
      await sql<{ leadPhotos: number; minOwn: number; townOk: boolean }>`
        select ${LEAD_OWN_PHOTOS_SQL} as "leadPhotos", ${LEAD_MIN_OWN_PHOTOS_SQL} as "minOwn", ${MOCK_TOWN_PICK_OK_SQL} as "townOk"
        from lead l, mock_artifact a where l.id = ${p.leadId} and a.id = ${p.artifactId}`.execute(db)
    ).rows[0];
    if (g && Number(g.leadPhotos) < Number(g.minOwn) && !g.townOk) {
      return {
        ...base,
        outcome: {
          kind: "skipped",
          reason: `a leadnek ${g.leadPhotos} saját képe van, és a mock nem az aktuális településkép-választással készült — újragenerálandó, így nem mehet ki`, // i18n-exempt: operátori ok
        },
      };
    }
  }
  // A closed place is never contacted (scraper/closedPlace.ts, 2026-11-25).
  if (p.artifactId) {
    const nm = (await db.selectFrom("lead").select("name").where("id", "=", p.leadId).executeTakeFirst())?.name;
    if (isClosedPlaceName(nm)) return { ...base, outcome: { kind: "skipped", reason: `a hely megszűnt („${nm}”) — nem keressük meg` } }; // i18n-exempt: operátori ok
  }
  // Elek 10-13 O-1: a trialing or paying lead gets no cold letter — on the server, not only on the screen.
  const customer = await alreadyCustomerBlocks(p.leadId);
  if (customer) return { ...base, outcome: { kind: "skipped", reason: customer } };
  if (opts.fixLetter) {
    const { fixLetterSendBlock } = await import("./fixLetter.js");
    const fixBlock = await fixLetterSendBlock(opts.fixLetter, prospectId, { sample: Boolean(opts.sampleTo || opts.probe || opts.dryRun) });
    if (fixBlock) return { ...base, outcome: { kind: "skipped", reason: fixBlock } };
  }
  // Re-send guard keys on WHETHER THE MAIL WAS SENT (email_sent_at), not the view-status: an
  // operator can legitimately send the initial outreach even if the prospect already
  // 'opened'/'engaged' by viewing the /p link (e.g. the operator tested it) — as long as no
  // mail actually went out yet. A stamped email_sent_at means it was mailed → no re-send.
  // ⚠️ ADR-0082: this is the E-MAIL channel's own stamp, NOT the shared sent_at. Keying it on
  // sent_at made an SMS (or any first touch) close the mail channel forever — measured
  // 2026-08-29 with a placeholder SMS that transmitted nothing yet burned the prospect.
  const armBad = letterArmProblem(arm, Boolean(opts.deliver), Boolean(opts.fixLetter));
  if (armBad) return { ...base, outcome: { kind: "skipped", reason: armBad } };
  const letter1206 = arm?.arm === "a" || arm?.arm === "c" || arm?.arm === "d"; // the 12-06 letter (c: from the Gmail account; d: on getcitoviso.com)
  if (replace && !p.emailSentAt) {
    return { ...base, outcome: { kind: "skipped", reason: "a pótolandó levél óta a prospect e-mail-bélyege lekerült (nem kézbesült) — a rendes újraküldés viszi" } }; // i18n-exempt: operátori ok
  }
  if (p.emailSentAt && !replace) {
    return { ...base, outcome: { kind: "skipped", reason: "ennek a prospectnek már kiküldtük az E-MAILT (nincs újraküldés)" } };
  }
  if (!p.contactEmail) {
    return { ...base, outcome: { kind: "skipped", reason: "nincs contact_email a prospecten" } };
  }
  if (emailLabelSuspect(p.contactEmail)) {
    return { ...base, outcome: { kind: "skipped", reason: `gyanús e-mail-cím: címke a cím elején (${p.contactEmail})` } };
  }

  // ADDRESS-level one-shot: the promise is "one cold mail per address", not "per
  // prospect row" (Elek FK-004 ③). The atomic claim below enforces the same rule
  // against concurrent senders; this check exists to give a HONEST reason instead of
  // the generic "párhuzamos küldés claimelte" the race path would report.
  // A "[TESZT]" lead goes to the owner's own mailbox, which every test round reuses — the
  // address-level one-shot, the shared-contact gate and the weekday window protect REAL
  // recipients, not him (owner 2026-10-14/10-17: a test is never held by them). The
  // per-prospect stamp above still holds: one test prospect is mailed once.
  const testLead = isTestLeadName(p.leadName);
  // The correction letter goes to an address that got the faulty cold letter — by design, once (fix_letter row).
  if (!testLead && !opts.fixLetter && !replace && (await emailAlreadyMailed(p.contactEmail))) {
    return {
      ...base,
      outcome: {
        kind: "skipped",
        reason: "erre a CÍMRE már ment hideg megkeresés (cím-szintű egy-lövés) — nincs újraküldés",
      },
    };
  }

  // ADDRESS-level suppression: an opt-out on ANY row with this e-mail wins.
  if (await isEmailSuppressed(p.contactEmail)) {
    return {
      ...base,
      outcome: { kind: "skipped", reason: "a címzett korábban leiratkozott (cím-szintű suppression) — küldés tilos" },
    };
  }

  // SHARED-CONTACT gate (2026-09-28): the address also belongs to another live lead
  // → the mock may be heading for the neighbour. Stops until the operator rules the
  // pair same_owner or fixes the contact (sharedContactGate.ts).
  const shared = await sharedContactBlocks(p.leadId, "email", p.contactEmail, testLead);
  if (shared) return { ...base, outcome: { kind: "skipped", reason: shared } };

  // LODGING-MATCH gate (coordinator 2026-12-02, „Kocsér” → jegyzo@kocser.hu): a lead whose name is only a
  // town's, or whose city lies far from its own pin, is no lodging match — never mailed (lodgingMatch.ts; the
  // approval page does not offer it either).
  const matchHold = testLead
    ? null
    : lodgingMatchHold({
        name: p.leadName,
        city: p.leadCity,
        country: countryOf({ country: p.leadCountry }, p.leadAreaCountry),
        lat: p.leadLat,
        lng: p.leadLng,
      });
  if (matchHold) return { ...base, outcome: { kind: "skipped", reason: matchHold } };

  // DELIVERABLE ADDRESS (brief kezbesites-fek-20261209 ②): no mail domain (MX / A) or an earlier hard bounce
  // of this address → the letter does not leave; every bounce costs the sending domain's reputation
  // (addressDeliverable.ts). After the address/lead gates, so their reasons come first. The owner's sample goes to his own address, not this one.
  if (!opts.sampleTo) {
    const undeliverable = await undeliverableReason(p.contactEmail, p.leadId);
    if (undeliverable) return { ...base, outcome: { kind: "skipped", reason: undeliverable } };
  }

  // CURATOR SIGN-OFF gate (owner rule, 2026-08-06): a mock may be mailed ONLY after a HUMAN
  // curator approved its artifact (mock_artifact.status === 'approved', set via curateArtifact).
  // No blind auto-send — an un-reviewed ('generated') or 'rejected' mock is never sent, and a
  // prospect with no artifact has nothing to approve → not sendable. Belt-and-braces with the
  // per-verdict FLAG check below (an approved artifact should carry no FLAG, but we still assert).
  if (!p.artifactId) {
    return { ...base, outcome: { kind: "skipped", reason: "nincs mock-artifact — nincs mit kurátornak jóváhagynia" } };
  }
  const artStatus = await db
    .selectFrom("mock_artifact")
    .select("status")
    .where("id", "=", p.artifactId)
    .executeTakeFirst();
  if (artStatus?.status !== "approved") {
    return {
      ...base,
      outcome: { kind: "skipped", reason: `a mock kurátori jóváhagyásra vár (artifact: '${artStatus?.status ?? "ismeretlen"}') — küldés csak 'approved' után` },
    };
  }

  // Production 2026-12-15: the letter split's a arm = the 12-06 letter (letterArm.ts).
  const d0 = await buildDraftForProspect(prospectId, letter1206 ? { letter1206: true } : {});
  if (!d0) return { ...base, outcome: { kind: "skipped", reason: "a piszkozat nem állítható elő" } };
  // The owner's own wording for this lead, if he edited it on the approval page (copyOverride.ts);
  // every gate below judges the letter that actually goes out.
  const override = opts.fixLetter ? null : await loadCopyOverride(prospectId);
  const d = { ...d0, draft: withMailOverride(d0.draft, override, d0.lang) };

  // ADR-0070 §3 — LANGUAGE gate, ON THE LETTER (ADR-0488, 2026-11-26): a half-Polish, half-Hungarian cold
  // mail reads as a scam, so a letter whose OWN text has a Hungarian fallback is held („Bábelre vár”) — here
  // on the draft, below on the letter that actually goes out (letter.untranslated) and in the §C gate. A gap
  // elsewhere in the buyer pack (a string this letter does not use) no longer holds every letter of the
  // language: one new console/page string used to stop a whole country until Bábel translated it.
  if (d.lang !== DEFAULT_LANG) {
    // Bábel's committed seed is applied first (no AI call — ADR-0412); a probe screen does not write.
    if (!opts.probe) await ensureLanguagePack(d.lang);
    const own = d.draft.untranslated;
    if (own?.length) {
      return {
        ...base,
        outcome: {
          kind: "skipped",
          // ORSZÁG-RÉTEG 3/5: TARTVA „Bábelre vár” — never a Hungarian fallback (owner 2026-11-17).
          reason: babelHoldReason(d.lang, own.length),
        },
      };
    }
  }

  // §C gate — a FLAGged draft must not be sent, ever.
  const check = checkOutreachDraft(d.draft, d.input.leadName, d.lang, d.market, { letter1206: d.input.letter1206 === true });
  if (check.verdict === "FLAG") {
    return { ...base, outcome: { kind: "flagged", reasons: check.reasons, gate: "legal", confirmable: false } };
  }

  // KÍSÉRLET-MOTOR (experiment.ts): the variants of this letter. Read-only here — recorded only
  // after the send. ⛔ The §C gate judges the FINISHED letter a second time: the variant subject
  // and the visible first line ride with the body. The base draft passed above, so every
  // positive requirement (name, framing, opt-out, identity) is met by the text itself; the second
  // run catches what a variant's wording could add (a misleading claim). A FLAG falls back to the
  // control letter — a bad variant never holds the queue, and never goes out.
  let variants: LetterVariants = opts.fixLetter ? { ...CONTROL_LETTER, image: false } : await assignVariants({
    lang: d.lang,
    leadName: d.input.leadName,
    city: p.leadCity,
    price: d.draft.parts.priceList,
    offerPrice: d.draft.parts.priceOffer,
    country: d.market.country,
    // Only the lead the switch targets (a portal lead, or every lead with "all") takes the `kereses` portal letter.
    // Sample, dry-run and probe too (no draw, nothing recorded) — never the owner's own wording or the correction letter.
    portal: opts.fixLetter || override ? null : await portalLetterFor(p.leadSearchRaw, d.market.country).catch(() => null),
    // The owner's own wording for this lead (copyOverride) is never experimented on.
    // Production 2026-12-15: the 12-06 letter is the control letter — no variant drawn or recorded on it.
    participate: !testLead && !opts.dryRun && !opts.probe && !override && !opts.sampleTo && !letter1206,
    // The draw is the lead's own (pickVariantFor): the approval page's „Levél” tab shows this very variant.
    leadId: p.leadId,
  });
  // ADR-0563: today's letter to a portal lead gets the partner proof after the billboard paragraph.
  const portalProof = !opts.fixLetter && onBigPortal(p.leadSearchRaw) ? await cachedPartnerProof().catch(() => null) : null;
  const composed = composeOutgoingLetter(d, p.leadCity, variants, Boolean(opts.fixLetter), portalProof);
  variants = composed.variants;
  const letter = composed.letter;
  const vcheck = composed.vcheck;
  const owner = composed.owner;
  if (!letter) {
    // ADR-0521 (owner 2026-11-30): the owner's letter is signed by a person of the LEAD'S country; a
    // foreign country without its own name never borrows the Hungarian one — the lead waits, and says why.
    return { ...base, outcome: { kind: "skipped", reason: `a tulaj levele nem állítható össze: ${senderMissingReason(d.market.country)} — a régi levél nem mehet ki` } };
  }
  if (vcheck?.verdict === "FLAG") {
    return { ...base, outcome: { kind: "flagged", reasons: vcheck.reasons, gate: "legal", confirmable: false } };
  }
  if (letter.untranslated?.length) {
    return { ...base, outcome: { kind: "skipped", reason: babelHoldReason(d.lang, letter.untranslated.length) } };
  }

  // ⛔⛔ RENDERED-MOCK QUALITY GATE (2026-11-24, mockRenderGate.ts): the page the lead opens is rendered
  // like a phone and judged — repeated photo, portal attraction picture, ad/sign/document/toilet
  // picture, stock image, sideways-scrolling mobile page, broken image. No acknowledgement exists:
  // a failing mock is regenerated. Every send path, the owner's sample included.
  if (p.artifactId) {
    const rendered = await renderGateFor(p.artifactId);
    if (rendered.verdict === "fail") {
      return { ...base, outcome: { kind: "skipped", reason: renderGateReason(rendered) } };
    }
  }

  // ⛔⛔ THE QUALITY COLLEAGUE'S LOOK (owner 2026-11-25 / 11-26, mockQaReview.ts): a colleague's FAIL on
  // this very mock file holds the letter on every path (a seen fault never goes out); since 11-26 the pass
  // is not required — the machine render gate and the owner's yes decide. The owner's sample (`sampleTo`)
  // is itself a look and is exempt.
  if (p.artifactId && !opts.sampleTo) {
    const qaBlock = qaBlockReason(await qaReviewState(p.artifactId));
    if (qaBlock) return { ...base, outcome: { kind: "skipped", reason: qaBlock } };
    // …and the owner's yes on the approval page (owner 2026-11-25) — no outreach without it.
    const ownerBlock = await ownerApprovalBlock(p.artifactId);
    if (ownerBlock) return { ...base, outcome: { kind: "skipped", reason: ownerBlock } };
  }

  // ⛔⛔ KÉP-EGÉSZSÉG KAPU a KISZÁLLÍTOTT lapon (ADR-0134, Elek FK-003b L01).
  // A ház alapinvariánsa: amit a leadnek MEGAJÁNLUNK, az pontosan az legyen, amit
  // kap. Eddig a törött kép NEM állította meg a küldést: a `heroShot` ugyan MEGMÉRTE
  // az első képernyő képeit, de a null visszatérését „kép nélkül megy a levél"-ként
  // nyeltük el — a LINK mögötti lap pedig 10+ üres kép-hellyel érkezett a leadhez.
  // A mérés tehát megvolt, a KÖVETKEZTETÉS hiányzott.
  //
  // ⚠️ A mérés a küldés PILLANATÁBAN fut, nem a jóváhagyáskori emlékből: a portál a
  // jóváhagyás óta letörölhetett még egy fotót (pont ez történt a hovamenjek.hu-val).
  // A kurátor tudomásulvétele csak arra a NÉVSORRA szól, amit látott.
  if (p.artifactId) {
    const health = await assessMockPhotos(p.artifactId);
    const art = await db
      .selectFrom("mock_artifact")
      .select("inputs")
      .where("id", "=", p.artifactId)
      .executeTakeFirst();
    const acks = photoAcksOf(art?.inputs);
    if (health.verdict === "unknown") {
      return {
        ...base,
        outcome: {
          kind: "flagged",
          reasons: [
            `A kiszállított mock képei nem ellenőrizhetők (${health.note ?? "ismeretlen ok"}) — ellenőrizetlen lap nem mehet ki`,
          ],
          gate: "photo",
          // ⛔ Itt nincs mit vállalni: nincs renderelt lap, a lead linkje üres oldalra vinne.
          // Ez nem a kurátor döntésének felülbírálása — a termék hiányzik. Újragenerálás.
          confirmable: false,
        },
      };
    }
    // ⛔⛔ KÉP NÉLKÜLI LAP (ADR-0150): az indok NEM a törött kép — a lapon EGYETLEN
    // fotó sincs. A törött-kép mondat itt hamis lenne („0 kép forrása nem érhető el"),
    // ezért saját indoklást kap, ami megnevezi a KÖVETKEZMÉNYT és a kiutat.
    if (health.verdict === "nophoto" && photoGateBlocks(health, acks)) {
      return {
        ...base,
        outcome: {
          kind: "flagged",
          reasons: [
            "A kiszállított lapon EGYETLEN szállás-fotó sincs — a lead kép nélküli oldalt kapna, " +
              "miközben a megkeresés lényege épp a látvány. Kurátori döntés kell: „Adatok újragyűjtése” " +
              "a lead lapján és új mock, vagy nyomd meg újra a küldés gombot: a felugróban vállalhatod a kép nélküli kiküldést.",
          ],
          gate: "photo",
          confirmable: true,
        },
      };
    }
    if (photoGateBlocks(health, acks)) {
      return {
        ...base,
        outcome: {
          kind: "flagged",
          reasons: [
            `${health.broken.length} kép forrása nem érhető el a kiszállított lapon — a lead törött képeket kapna. ` +
              (acks.broken
                ? "A kurátor korábbi tudomásulvétele NEM fedi a mostani törést (új kép esett ki a jóváhagyás óta)."
                : "Kiút: nyomd meg újra a küldés gombot — a felugróban vállalhatod, és kimegy. Vagy generálj újat friss adattal."),
            ...health.broken.slice(0, 6).map((b) => `${b.url} — ${b.reason}`),
          ],
          gate: "photo",
          confirmable: true,
        },
      };
    }
  }


  // §A assert on the ARTIFACT's stored guard verdicts (guard-agent finding,
  // 2026-08-01): a generation-time FLAGged mock must not be pushed into a
  // mailbox (its hero image would arrive without any click). Missing keys are
  // fine (the deterministic engine path stores only designVerdict); an explicit
  // "flag" on any stored verdict blocks the send.
  //
  // ⛔⛔ THIS GATE USED TO SIT BELOW THE dryRun RETURN (measured 2026-09-17), which made
  // the screen answer a DIFFERENT question than the button: `describeMailSendability`
  // probes with dryRun, so it turned back BEFORE this check and could report „most
  // kiküldhető — a küldő-út minden kapuja zöld" on a mock this gate would then refuse.
  // The operator learned it from the rejection banner AFTER clicking — exactly the
  // failure the probe was built to prevent. A read-only gate must run in the probe too;
  // only the SENDING itself belongs below the dryRun line.
  if (p.artifactId) {
    const art = await db
      .selectFrom("mock_artifact")
      .select("inputs")
      .where("id", "=", p.artifactId)
      .executeTakeFirst();
    const inputs = (art?.inputs ?? {}) as Record<string, unknown>;
    // "flag" = a guard caught a violation; "error" = the FACT verifier itself failed, so
    // the mock's truthfulness is UNKNOWN — unverified must not auto-send any more than
    // failed (the missing guard is quieter than the bad one). A MISSING key still passes:
    // the deterministic paths legitimately never run the verifier.
    //
    // ⛔⛔ TWO THINGS THIS GATE USED TO GET WRONG (measured 2026-09-16 on the Myrna Haus
    // outreach, where a curator-APPROVED mock could not be sent): it named the KEY
    // ("FLAG (designVerdict)") instead of the FINDING, and it offered no way out at all
    // — "kurátor-rendezésig nem küldhető" pointed at an operation that did not exist.
    // The reason is now printed, and an explicit, REASONED, logged curator override
    // clears it (the photo gate's rule, reused): the ack covers only THIS finding.
    const blocking = blockingVerdicts(inputs);
    const ack = verdictAckOf(inputs);
    if (blocking.length && !ackCoversVerdicts(ack, blocking)) {
      const stale = ack ? " (a korábbi kurátori vállalás NEM fedi a mostani leletet)" : "";
      // ADR-0329: a MISSING Vera review cannot be acknowledged — the way out is the review.
      const pending = hasPendingReview(blocking);
      // ORSZÁG-RÉTEG 3/6: a foreign page with Hungarian on it is not confirmable either.
      const languageHold = hasLanguageHold(blocking);
      return {
        ...base,
        outcome: {
          kind: "flagged",
          reasons: [
            ...blocking.map(verdictReasonLine),
            // ⛔ A KIÚT A KÜLDÉS-GOMB MAGA (tulajdonosi rendelet, 2026-09-17): a lelet
            // figyelmeztet, nem tilt — a küldés felugróval kérdez, és a második,
            // kimondott kattintás kiküldi. ⚠️ Ez a mondat egy kört még a JÓVÁHAGYÁSRA
            // irányított (az előző terv maradéka): egy kiút-mondat, ami nem létező utat
            // ajánl, ugyanolyan zsákutca, mint a „kurátor-rendezésig" volt.
            languageHold
              ? LANGUAGE_HOLD_WAY_OUT
              : pending
                ? "Kiút: előbb Vera ítélete kell erre a szövegre — a lead lapján, a mock kártyáján rögzíthető. Ítélet nélkül nincs „Kiküldöm mégis”."
                : `Kiút${stale}: nyomd meg újra a küldés gombot — a felugróban látod a leletet, és a megerősítéssel kimegy. Vagy generálj új mockot.`,
          ],
          gate: "verdict",
          confirmable: !pending && !languageHold,
        },
      };
    }
  }

  if (opts.dryRun) {
    return { ...base, outcome: { kind: "dry-run", subject: opts.fixLetter && letter ? letter.subject : d.draft.subject } };
  }

  // The owner's mock-outreach window (ADR-0334): a cold mail goes out only on a weekday
  // 9–16 Budapest. Below the dryRun line ON PURPOSE, unlike the content gates above:
  // it is a pure function of the clock, not of the prospect — „Mehet ki most?” and the
  // dry-run guards judge the MAIL, and the send itself says when the hour is wrong.
  if (!testLead && !opts.sampleTo) {
    // ORSZÁG-RÉTEG 3/5: in the lead's zone, on its country's working days (HU = Budapest).
    const mockBlock = outreachWindowBlocksIn(new Date(), countryConfigSync(d.market.country));
    if (mockBlock) return { ...base, outcome: { kind: "skipped", reason: mockBlock } };
  }

  // Hero shot of the mock's opening screen. Since 2026-11-24 a letter whose variant carries the
  // picture does not go out without it (see the guard below).
  // Set inside letterOf (a closure): TS cannot see the assignment, so it is re-typed here.
  const ownerNow = owner as { layout: OwnerLayout; fromName: string } | null;
  const heroShotPath = p.artifactId && variants.image ? await ensureHeroShot(p.artifactId) : null;
  // 2026-11-24: the letter's picture of the mock is part of what the lead is promised — a letter
  // that should carry it goes out with it or not at all (it used to go out without, silently).
  if (p.artifactId && variants.image && !heroShotPath) {
    return { ...base, outcome: { kind: "skipped", reason: "a levélbe szánt mock-kép nem készült el — a levél kép nélkül nem mehet ki, a következő körben újrapróbáljuk" } }; // i18n-exempt: operátori ok
  }
  // Mail open without a pixel (emailOpen.ts): on the cold lane the hero loads from the cold host
  // on the lead's own URL — frozen as a JPEG under the prospect token. A failed conversion keeps
  // the CID image (the letter is never worse than before).
  const heroUrl =
    heroShotPath && remoteHeroActive() && (await storeMailHero(d.input.token, heroShotPath)) ? mailHeroUrl(d.input.token) : undefined;
  // ADR-0067: the draft prose is already in the lead's language (draft.ts) —
  // declare it on the message too, and localize the image alt text.
  const toAddress = p.contactEmail;
  const { value: msg0, fallbacks: frameFallbacks } = collectFallbacks(() => buildOutreachEmail(
    letter,
    toAddress,
    {
      heroShotPath,
      ...(heroUrl ? { heroUrl } : {}),
      ...outgoingMailOptions(d, composed, Boolean(opts.fixLetter)),
      // ADR-0529: from the lead's country's own mailbox (also in outgoingMailOptions; stated here for the wiring check).
      country: d.input.country ?? null,
    },
  ));
  // Production 2026-12-15: the letter split's a arm signs with the country's person, whatever arm the lead drew on 12-11.
  const msg1 = letter1206 ? { ...msg0, senderArm: "orszag_nev" as const } : msg0;
  // Production 2026-12-15 afternoon: the d arm = the a letter with no citoviso.com address (letterArm.ts dArmText); a leftover holds it.
  // Production 2026-12-16: a warm-up box's letter (citoviso.hu / citoviso.eu) is moved the same way, whatever its arm —
  // measured that evening, any citoviso.com link made the provider swallow the letter silently. Owner, the same evening:
  // every link on the box's OWN domain (citoviso.hu → citoviso.hu, citoviso.eu → citoviso.eu), no getcitoviso.com either.
  const noCitovisoCom = arm?.arm === "d" || Boolean(opts.senderBox);
  const linkHost = opts.senderBox ? warmLinkHost(opts.senderBox) : D_ARM_HOST;
  const dMove = noCitovisoCom && d.input.previewLabel ? (x: string) => dArmText(x, { label: d.input.previewLabel!, token: d.input.token }, linkHost) : null;
  const dHeaders = dMove && msg1.headers ? Object.fromEntries(Object.entries(msg1.headers).map(([k, v]) => [k, typeof v === "string" ? dMove(v) : v])) : undefined;
  const msg2 = dMove ? hostBrandImages({ ...msg1, text: dMove(msg1.text), ...(msg1.html ? { html: dMove(msg1.html) } : {}), ...(dHeaders ? { headers: dHeaders } : {}) }, linkHost) : msg1;
  // Ferenc 2026-12-15: a warm-up box sends this letter (the SMTP adapter logs in to it and signs with its domain).
  const msg = opts.senderBox ? { ...msg2, senderBox: opts.senderBox } : msg2;
  if (opts.senderBox && (opts.deliver || msg.lane !== "cold")) return { ...base, outcome: { kind: "skipped", reason: "bemelegítő fiók csak a hideg sávon, saját kézbesítő nélkül" } }; // i18n-exempt: operátori ok
  const leftover = opts.senderBox ? warmLinkLeftover : dArmLeftover;
  if (noCitovisoCom && (!dMove || leftover(msg.text) || leftover(msg.html ?? "") || Object.values(msg.headers ?? {}).some((v) => typeof v === "string" && leftover(v)))) {
    return { ...base, outcome: { kind: "skipped", reason: opts.senderBox ? "a bemelegítő fiók levelében citoviso.com / getcitoviso.com cím maradna — nem megy ki" : "a d ág levelében citoviso.com-os cím maradna — nem megy ki" } }; // i18n-exempt: operátori ok
  }
  // owner 2026-12-16: every own-domain link of a warm-up letter opens with a 200, no redirect (warmSender.warmLinkProblem)
  if (opts.senderBox && !opts.dryRun && !opts.deliver) {
    const { warmLinkProblem } = await import("./warmSender.js");
    const why = await warmLinkProblem([msg.text, msg.html ?? ""], linkHost);
    if (why) return { ...base, outcome: { kind: "skipped", reason: why } };
  }
  // Production 2026-12-15: the c arm leaves through the operator's own sender (the Gmail account), never our SMTP.
  const deliverer = opts.deliver ? { send: opts.deliver } : getEmailSender();
  // ADR-0488 (2026-11-26): the mail FRAME's own strings too (privacy line, footer, alt text) — the whole-pack
  // hold used to cover them; now one Hungarian fallback in THIS letter's frame holds THIS letter.
  if (d.lang !== DEFAULT_LANG && frameFallbacks.length) {
    return { ...base, outcome: { kind: "skipped", reason: babelHoldReason(d.lang, frameFallbacks.length) } };
  }
  // Belt-and-braces: refuse to hand anything UNSUBSCRIBABLE to the raw adapter.
  // What the law requires (Grt./GDPR) is a working opt-out the recipient can act
  // on — that is the IN-BODY link, which §C.1 separately checks for presence and
  // reachability. The List-Unsubscribe header is an extra convenience, and since
  // it is what banishes the mail to Gmail's "Frissítések" tab (ADR-0069), it is
  // now switchable; this gate therefore measures the opt-out itself, not the
  // header that happens to carry it.
  // the d arm's opt-out is the same link on getcitoviso.com (dArmText moved it with the rest)
  if (!msg.text.includes(dMove ? dMove(d.draft.unsubscribeLink) : d.draft.unsubscribeLink)) {
    return {
      ...base,
      outcome: {
        kind: "skipped",
        reason: "hiányzó leiratkozó-link a levél szövegében — hideg levél nem mehet ki nélküle",
      },
    };
  }
  if (config.outreachListUnsubscribe && !msg.headers?.["List-Unsubscribe"]) {
    return {
      ...base,
      outcome: {
        kind: "skipped",
        reason: "OUTREACH_LIST_UNSUBSCRIBE=on, de a fejléc nem került rá a levélre",
      },
    };
  }

  // The owner's check of the coded letter (`sampleTo`): this exact message, to that address only —
  // own-view links (nothing measured, no funnel move), no List-Unsubscribe. Nothing is claimed,
  // stamped or recorded: it returns before the claim.
  if (opts.sampleTo) {
    const headers = Object.fromEntries(Object.entries(msg.headers ?? {}).filter(([k]) => !/^list-unsubscribe/i.test(k)));
    const strip = (x: string) => x.split(tagLink(d.draft.link, "e")).join(d.draft.link);
    const sample = {
      ...msg,
      to: opts.sampleTo,
      text: markOwnViewLinks(strip(msg.text)),
      ...(msg.html ? { html: markOwnViewLinks(strip(msg.html)) } : {}),
      headers,
    };
    await getEmailSender().send(sample);
    return { ...base, to: opts.sampleTo, outcome: { kind: "dry-run", subject: msg.subject } };
  }

  // Atomic CLAIM before the send: stamp email_sent_at only if still NULL, so a concurrent
  // batch/console click loses the row here and the prospect can never be mailed twice.
  //
  // ⛔ The claim is ADDRESS-scoped, not row-scoped (Elek FK-004 ③). Two prospect rows
  // carrying the same address are two DIFFERENT rows, so the row-level `WHERE
  // email_sent_at IS NULL` lets both through and the recipient gets two letters. The
  // advisory lock serialises the check+stamp per normalised address: without it both
  // transactions read "nobody has mailed this address" under READ COMMITTED and both
  // proceed — the exact race the row-level claim was written to prevent, one level up.
  const now = new Date();
  const addressKey = recipientKey(p.contactEmail);
  const claimed = await db.transaction().execute(async (trx) => {
    await sql`select pg_advisory_xact_lock(hashtext(${addressKey}))`.execute(trx);
    // ⛔⛔ ONE COLD LETTER A DAY (coordinator 2026-12-01, Nyugi-lak: 131 letters in 5 hours): the last point
    // before sendMail. cold_mail_log is never lifted by the „not delivered” takeback, unlike email_sent_at,
    // so a lead / an address that got a letter within 24 hours gets no second one by ANY path. Serialised per
    // lead too (two addresses of one lead are two address locks). The owner's test lead is exempt.
    await sql`select pg_advisory_xact_lock(hashtext(${`lead:${p.leadId}`}))`.execute(trx);
    const letters = await coldLettersFor(p.leadId, addressKey, trx);
    const dayBlock = testLead ? null : dayGuardReason(letters, p.leadId, addressKey, now);
    if (dayBlock) return { won: false, reason: "day" as const, dayBlock };
    const already = await trx
      .selectFrom("prospect")
      .select("id")
      .where(sql<boolean>`${recipientKeySql("contact_email")} = ${addressKey}`)
      .where("email_sent_at", "is not", null)
      .limit(1)
      .executeTakeFirst();
    if (already && !testLead && !opts.fixLetter && !replace) return { won: false, reason: "address" as const };
    // the correction letter's own once-per-lead stamp, in the same transaction as the prospect's
    if (opts.fixLetter) {
      const f = await trx
        .updateTable("fix_letter")
        .set({ status: "sent", sent_at: sql`now()`, updated_at: sql`now()` })
        .where("id", "=", opts.fixLetter)
        .where("status", "=", "approved")
        .where("prospect_id", "=", prospectId)
        .executeTakeFirst();
      if (!f.numUpdatedRows) return { won: false, reason: "fix" as const };
    }
    // The letter was written for N plans — the link must still carry N at the claim
    // (plan-tabs; jog/provenance-őr FLAG 2026-09-23). Locks the row; the variant editor
    // takes the same lock, so after this claim the plan set cannot change.
    if (!(await planCountStill(trx, prospectId, d.input.planCount))) {
      return { won: false, reason: "plans" as const };
    }
    if (replace) {
      // The replacement keeps every stamp; it claims the spam-mailbox letter instead (once: the mark moves on).
      const m = await trx
        .updateTable("cold_mail_log")
        .set({ bounce_status: SPAM_MAILBOX_REPLACED })
        .where("id", "=", replace)
        .where("lead_id", "=", p.leadId)
        .where("bounce_status", "=", SPAM_MAILBOX_STATUS)
        .executeTakeFirst();
      if (!m.numUpdatedRows) return { won: false, reason: "row" as const };
    } else {
      const r = await trx
        .updateTable("prospect")
        .set({ email_sent_at: now })
        .where("id", "=", prospectId)
        .where("email_sent_at", "is", null)
        .executeTakeFirst();
      if (!r.numUpdatedRows) return { won: false, reason: "row" as const };
    }
    // The letter counts from here (coldMailLog.ts): a resend when the lead had a letter before.
    const letterId = await recordColdLetter(trx, { leadId: p.leadId, prospectId, addressKey, resend: letters.some((l) => l.leadId === p.leadId), at: now, senderBox: opts.senderBox ?? null });
    // Production 2026-12-15: the letter split's arm, with this very letter (dropped with it if the send fails).
    if (arm) await recordLetterArm(trx, { experiment: arm.experiment, arm: arm.arm, leadId: p.leadId, prospectId, coldMailLogId: letterId, at: now });
    return { won: true, reason: "row" as const, letterId };
  });
  if (!claimed.won && claimed.reason === "day") {
    await alertDayGuard({ leadId: p.leadId, leadName: p.leadName, address: p.contactEmail, reason: claimed.dayBlock ?? "" });
    return { ...base, outcome: { kind: "skipped", reason: `napi egy-levél őr: ${claimed.dayBlock}` } }; // i18n-exempt: operátori ok
  }
  if (!claimed.won) {
    return {
      ...base,
      outcome: {
        kind: "skipped",
        reason:
          claimed.reason === "address"
            ? "erre a CÍMRE közben kiment egy hideg megkeresés (cím-szintű egy-lövés) — nincs újraküldés"
            : claimed.reason === "fix"
              ? "a javító levelet közben kiküldték vagy lezárták (egyszer leadenként)"
              : claimed.reason === "plans"
              ? "a link tervei a levél megírása óta változtak — a következő futás a friss tervszámmal írja meg"
              : "párhuzamos küldés claimelte a prospectet",
      },
    };
  }
  if (replace) {
    try {
      const result = await deliverer.send(msg);
      if (claimed.letterId) await setLetterMessageId(claimed.letterId, result.id).catch((e) => console.error(`[cold-mail-log] Message-ID nem rögzült: ${(e as Error).message}`));
      return { ...base, outcome: { kind: "sent", emailId: result.id, provider: result.provider } };
    } catch (e) {
      // Not sent: the letter does not count, and the spam-mailbox letter is open for the next try.
      if (claimed.letterId) await dropColdLetter(claimed.letterId).catch(() => undefined);
      await db.updateTable("cold_mail_log").set({ bounce_status: SPAM_MAILBOX_STATUS }).where("id", "=", replace).where("bounce_status", "=", SPAM_MAILBOX_REPLACED).execute();
      throw e;
    }
  }
  // First-touch stamp (H1 funnel base) — only if no channel got there first (ADR-0082).
  await db
    .updateTable("prospect")
    .set({ sent_at: now })
    .where("id", "=", prospectId)
    .where("sent_at", "is", null)
    .execute();
  // Advance the funnel to 'sent' ONLY if the prospect hasn't already moved further
  // (opened/engaged from viewing the link) — never regress the furthest stage.
  await db
    .updateTable("prospect")
    .set({ status: "sent" })
    .where("id", "=", prospectId)
    .where("status", "=", "created")
    .execute();

  try {
    const result = await deliverer.send(msg);
    if (claimed.letterId) await setLetterMessageId(claimed.letterId, result.id).catch((e) => console.error(`[cold-mail-log] Message-ID nem rögzült: ${(e as Error).message}`));
    // ADR-0286: the letter's percent binds — stamped once it is out, not at the first visit.
    // the correction letter names no price: no offer is bound by it
    if (!opts.fixLetter) await stampOutreachOffer(prospectId, draftOfferPercent(d.input));
    // The experiment's label, once the letter is out (never throws).
    await recordSendVariants(prospectId, variants, now);
    return { ...base, outcome: { kind: "sent", emailId: result.id, provider: result.provider } };
  } catch (e) {
    // Send failed after the claim → best-effort revert so a later run retries: clear the
    // e-mail channel stamp, and only un-advance status if WE moved it to 'sent' (never touch a
    // further stage the buyer reached by viewing the link).
    if (claimed.letterId) await dropColdLetter(claimed.letterId).catch(() => undefined);
    await db
      .updateTable("prospect")
      .set({ email_sent_at: null })
      .where("id", "=", prospectId)
      .execute();
    if (opts.fixLetter) {
      await db.updateTable("fix_letter").set({ status: "approved", sent_at: null, updated_at: sql`now()` }).where("id", "=", opts.fixLetter).where("status", "=", "sent").execute();
    }
    // The first-touch stamp is only ours to clear if no OTHER channel reached the
    // prospect (ADR-0082) — an SMS that did go out must keep its funnel base.
    await db
      .updateTable("prospect")
      .set({ sent_at: null })
      .where("id", "=", prospectId)
      .where("sms_sent_at", "is", null)
      .execute();
    await db
      .updateTable("prospect")
      .set({ status: "created" })
      .where("id", "=", prospectId)
      .where("status", "=", "sent")
      .where("sms_sent_at", "is", null)
      .execute();
    throw e;
  }
}

export interface BatchOptions {
  /** Max mails this run (default 20 — deliverability pacing on a fresh domain). */
  readonly limit?: number;
  /** Delay between sends in ms (default 5000). */
  readonly delayMs?: number;
  /** Build + gate everything but send nothing and change nothing. */
  readonly dryRun?: boolean;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Run the batch over all eligible prospects, paced, one guarded send at a time. */
export async function sendOutreachBatch(opts: BatchOptions = {}): Promise<SendReport[]> {
  const limit = opts.limit ?? 20;
  const delayMs = opts.delayMs ?? 5000;
  const candidates = (await listSendableProspects()).slice(0, limit);
  const reports: SendReport[] = [];
  for (const [i, c] of candidates.entries()) {
    if (i > 0 && !opts.dryRun && delayMs > 0) await sleep(delayMs);
    reports.push(await sendOutreachMail(c.id, { dryRun: opts.dryRun }));
  }
  return reports;
}
