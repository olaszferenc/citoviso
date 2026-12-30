// Outreach SMS channel — REAL transport (ADR-0082). Until 2026-08-29 the console
// button was an ADR-0030 placeholder: it transmitted nothing yet stamped the
// prospect as sent, which (through the shared sent_at) also closed the e-mail
// channel forever. Owner decree: wire it to the GSM modem that already exists
// (src/sms/sender.ts — the dunning ladder has been driving it since ADR-0080 ⑦).
//
// The gate order mirrors sendOutreachMail deliberately: opt-out → channel
// one-shot → curator sign-off → language completeness → §A artifact verdicts →
// §C verdict ON THE SMS TEXT → phone-level suppression → sending window →
// atomic claim → send. A cold SMS is the same legal act as a cold mail
// (Grt./GDPR), so it gets the same gates, not fewer.
//
// ⚠️ The first version of this file CLAIMED that and did not deliver it: four
// gates present on the mail path were missing here (person-level suppression,
// the artifact's stored guard verdicts, a verifier on the outgoing text, and the
// legal-basis line in the message). The jog/provenance-őr caught it before the
// first real send — see ADR-0082. Whatever is added to the mail gate belongs
// here too; the two paths are compared in that ADR, not by memory.
//
// KNOWN, ACCEPTED RESIDUAL RISK (owner decision, pilot): the SIM is shared with
// Mineral, so the recipient sees an unfamiliar number and cannot reply "STOP" to
// a handled inbox — the opt-out route is the link. Revisit with a dedicated
// number + inbound handling before volume outreach.

import { buildDraftForProspect, draftOfferPercent } from "./draft.js";
import { stampOutreachOffer } from "../payment/offers.js";
import { checkOutreachSms } from "./outreachCheck.js";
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
import { db } from "../db/client.js";
import { DEFAULT_LANG } from "../i18n/lang.js";
import { ensureLanguagePack } from "../i18n/packs.js";
import { normalizePhone, sendSms } from "../sms/sender.js";
import { isMobileE164In, normalizePhoneIn } from "../text/phoneCountry.js";
import { countryConfigSync } from "../country.js";
import { babelHoldReason, modemPairBlocks, outreachWindowBlocksIn } from "./countryOutreach.js";
import { leadPhoneE164 } from "./leadClock.js";
import {
  SEND_WINDOW,
  budapestHhmm,
  minutesUntilWindowCloses,
  mobileWindowOff,
  sendWindowOpen,
} from "../sms/sendWindow.js";
import { config } from "../config.js";
import { sharedContactBlocks } from "./sharedContactGate.js";
import { ownerTestPhoneExempt } from "./ownerTestPhone.js";
import { isLiveHost } from "../invoicing/keyGuard.js";
import { copyOutreachSms } from "./pilotCopy.js";
import { alreadyCustomerBlocks } from "./customerGate.js";
import { planCountStill } from "./planSet.js";
import { retiredTemplateReason } from "./templateGate.js";
import { tagLinkInText } from "./openVia.js";

export interface SmsSendReport {
  readonly ok: boolean;
  /** Operator-facing notice for the console banner (already human-readable). */
  readonly message: string;
}

const no = (message: string): { readonly ok: false; readonly message: string } => ({
  ok: false,
  message,
});


/**
 * ALLOWLIST (owner decision 2026-08-29): the path is fully live, but while the SIM
 * is shared with Mineral and no "STOP" reply is processed, a cold SMS may only reach
 * the numbers the owner listed (his own, for end-to-end testing). Empty list = no
 * restriction. Returns the operator-facing reason, or null when the number may be
 * texted — the DRAFT SURFACE calls it too, so a blocked number is stated before the
 * click rather than after it (the same lesson as the channel stamps).
 */
function allowlist(): string[] {
  return config.outreachSmsAllowlist
    .split(",")
    .map((s) => normalizePhone(s.trim()))
    .filter((s): s is string => Boolean(s));
}

export function smsAllowlistBlocks(phoneE164: string): string | null {
  const allow = allowlist();
  if (!allow.length || allow.includes(phoneE164)) return null;
  return `${phoneE164} nincs a hideg-SMS engedélyezési listán (OUTREACH_SMS_ALLOWLIST) — a megosztott SIM és a hiányzó STOP-kezelés miatt valós leadre egyelőre nem megy ki; az e-mail csatorna korlátlan`;
}

/** An explicitly allowlisted number is BY DEFINITION the owner's test phone —
 *  recipient-protecting gates (sending window) do not apply to it. An empty
 *  list means unrestricted REAL outreach, so no exemption there. */
export function isAllowlistedTestNumber(phoneE164: string): boolean {
  const allow = allowlist();
  return allow.length > 0 && allow.includes(phoneE164);
}

/**
 * Minutes of window that a NEW mobile pair needs ahead of it (ADR-0112).
 *
 * Why a pair needs more room than a single SMS: the MMS is claimed first and can
 * never be re-sent, so if the companion SMS then fails, the automatic repair has
 * to fit its first attempts INSIDE the window — and the owner ruled that the
 * repair never runs at night. Starting a pair at 19:55 would therefore guarantee
 * the exact state we are trying to prevent: a recipient holding an advertising
 * image overnight with no link and no opt-out. So we refuse to start instead.
 */
const PAIR_WINDOW_HEADROOM_MIN = 60;

/**
 * Is there enough window left to start a pair AND repair it if the SMS half
 * fails? Returns the operator-facing reason, or null when it is safe to start.
 * The owner's allowlisted test number is exempt, like the window itself.
 */
export function pairWindowBlocks(phoneE164: string, now: Date = new Date()): string | null {
  if (isAllowlistedTestNumber(phoneE164) || mobileWindowOff()) return null;
  // Budapest wall clock (ADR-0288) — the server's own zone is UTC on prod.
  const minutesLeft = minutesUntilWindowCloses(now);
  if (minutesLeft >= PAIR_WINDOW_HEADROOM_MIN) return null;
  return (
    `a küldési ablak (${SEND_WINDOW.fromHour}:00–${SEND_WINDOW.toHour}:00) ${Math.max(0, minutesLeft)} perc múlva zár — ` +
    `a mobil-pároshoz legalább ${PAIR_WINDOW_HEADROOM_MIN} perc kell, hogy egy megszakadt SMS-fele még ma ` +
    `helyreálljon. Az MMS visszavonhatatlan, ezért inkább el sem indítjuk; holnap 8:00-tól mehet`
  );
}

/**
 * PERSON-level opt-out for the SMS channel — the mirror of isEmailSuppressed().
 * The opt-out belongs to the PERSON, not to the tracking token: a re-generated
 * mock creates a NEW prospect row with a NULL unsubscribed_at, so keying only on
 * the current row would re-text someone who already said stop. The phone lives on
 * lead.raw.phone (no prospect column), so we compare NORMALISED numbers — the raw
 * strings differ by spacing/prefix ("06 30 …" vs "+3630…") and a string equality
 * would silently miss the match.
 */
export async function isPhoneSuppressed(phoneE164: string): Promise<boolean> {
  // NEMZETKÖZI B: a lead marked „ne keressük” (lead.contact_block_at) stops its number too, and
  // each stored number is read in ITS lead's country (a Croatian 091… is +385…, never null).
  const rows = await db
    .selectFrom("prospect")
    .innerJoin("lead", "lead.id", "prospect.lead_id")
    .select(["lead.raw as raw"])
    .where((eb) => eb.or([eb("prospect.unsubscribed_at", "is not", null), eb("lead.contact_block_at", "is not", null)]))
    .execute();
  for (const r of rows) {
    if (leadPhoneE164(r.raw as { phone?: unknown; country?: unknown } | null) === phoneE164) return true;
  }
  return false;
}

/**
 * The BATCH twin of isPhoneSuppressed (offer-followup tick 2026-12-30: the per-number call reads every
 * suppressed row with its lead.raw, once per candidate): every suppressed number in ONE read, the very
 * same normalisation. `set.has(phoneE164)` ≡ isPhoneSuppressed(phoneE164).
 */
export async function suppressedPhones(): Promise<Set<string>> {
  const rows = await db
    .selectFrom("prospect")
    .innerJoin("lead", "lead.id", "prospect.lead_id")
    .select(["lead.raw as raw"])
    .where((eb) => eb.or([eb("prospect.unsubscribed_at", "is not", null), eb("lead.contact_block_at", "is not", null)]))
    .execute();
  const out = new Set<string>();
  for (const r of rows) {
    const p = leadPhoneE164(r.raw as { phone?: unknown; country?: unknown } | null);
    if (p) out.add(p);
  }
  return out;
}

/**
 * The two PERSON-level checks of the mobile chain: number-level opt-out, then the
 * shared-contact gate. Returns the operator-facing reason, or null. Split out so the
 * owner-test-phone exemption (ADR-0319) is measured on the real code path, not on a
 * copy of it.
 *
 * Exemption: a number listed in OUTREACH_TEST_PHONES on a "[TESZT]" lead skips the
 * shared-contact gate everywhere, and the opt-out OFF the live host only. A real lead
 * with the same number is gated exactly as before.
 */
export async function phoneContactBlocks(
  leadId: string,
  leadName: string,
  to: string,
  live: boolean = isLiveHost(config.publicBaseUrl),
): Promise<string | null> {
  const testExempt = ownerTestPhoneExempt(leadName, to);

  // PERSON-level opt-out (mirror of the mail's address-level suppression).
  if (!(testExempt && !live) && (await isPhoneSuppressed(to))) {
    return "erre a telefonszámra korábban leiratkoztak (szám-szintű suppression) — küldés tilos";
  }

  // SHARED-CONTACT gate (2026-09-28) — same rule as the mail path, one module. The
  // owner's test phone sits on several test leads by design.
  return sharedContactBlocks(leadId, "phone", to, isAllowlistedTestNumber(to) || testExempt);
}

/** What the shared gate chain yields when every check passed. */
export interface MobileGatePass {
  readonly ok: true;
  readonly d: NonNullable<Awaited<ReturnType<typeof buildDraftForProspect>>>;
  readonly to: string;
  readonly artifactId: string;
}
export type MobileGateResult = MobileGatePass | { readonly ok: false; readonly message: string };

/**
 * The gate chain SHARED by every cold mobile send (standalone SMS and the
 * ADR-0083 MMS+SMS pair): opt-out → curator sign-off → language completeness →
 * §A artifact verdicts → phone extract/normalize → person-level suppression →
 * allowlist → sending window. The channel one-shot and the §C text check stay
 * with the caller (they differ per channel). One function ON PURPOSE — ADR-0082
 * proved that "the same gates" enforced by memory drifts within a day.
 */
export async function mobileOutreachGates(prospectId: string): Promise<MobileGateResult> {
  const p = await db
    .selectFrom("prospect")
    .innerJoin("lead", "lead.id", "prospect.lead_id")
    .select([
      "prospect.id as id",
      "prospect.unsubscribed_at as unsubscribedAt",
      "prospect.mock_artifact_id as artifactId",
      "lead.id as leadId",
      "lead.name as leadName",
      "lead.contact_block_at as contactBlockAt",
    ])
    .where("prospect.id", "=", prospectId)
    .executeTakeFirst();

  if (!p) return no("nincs ilyen prospect");
  if (p.unsubscribedAt) return no("a címzett leiratkozott — küldés tilos");
  // NEMZETKÖZI B védőháló: „ne keressük” on the lead, even for a prospect created after the block.
  if (p.contactBlockAt) return no("a lead „ne keressük” jelet kapott (elutasító / nem érintett) — küldés tilos");
  // Elek 10-13 O-1: a trialing or paying lead gets no cold message on any channel.
  const customer = await alreadyCustomerBlocks(p.leadId);
  if (customer) return no(customer);

  // CURATOR SIGN-OFF gate — the message carries the tracked mock link (or its very
  // image), so an un-reviewed mock must not be pushed onto a phone.
  if (!p.artifactId) return no("nincs mock-artifact — nincs mit kurátornak jóváhagynia");
  const artStatus = await db
    .selectFrom("mock_artifact")
    .select(["status", "inputs"])
    .where("id", "=", p.artifactId)
    .executeTakeFirst();
  if (artStatus?.status !== "approved") {
    return no(
      `a mock kurátori jóváhagyásra vár (artifact: '${artStatus?.status ?? "ismeretlen"}') — küldés csak 'approved' után`,
    );
  }
  // ADR-0423: a mock on a retired template is never pushed onto a phone again (templateGate.ts).
  const retired = retiredTemplateReason(artStatus.inputs);
  if (retired) return no(retired);

  const d = await buildDraftForProspect(prospectId);
  if (!d) return no("a piszkozat nem állítható elő");

  // ADR-0070 §3 — LANGUAGE gate: a half-translated cold message reads as a scam.
  // ORSZÁG-RÉTEG 3/5: TARTVA „Bábelre vár” — never a Hungarian fallback (owner 2026-11-17).
  // ADR-0488 (2026-11-26): on the MESSAGE — the SMS whose own text has a Hungarian fallback is held; a gap
  // elsewhere in the pack no longer holds every SMS of the language.
  if (d.lang !== DEFAULT_LANG) {
    await ensureLanguagePack(d.lang);
    const own = d.sms.untranslated;
    if (own === undefined || own.length > 0) return no(babelHoldReason(d.lang, own?.length ?? 1));
  }

  // ORSZÁG-RÉTEG 3/5: the CHANNEL is the lead's country's. The pair rides the local modem (a
  // Hungarian SIM): a country whose row does not enable MMS+SMS, or whose numbers the modem would
  // reach only internationally, is HELD here — never switched to a bare SMS, and before any
  // per-message check (a closed channel is closed whatever the mock looks like). The HU row passes.
  const cc = countryConfigSync(d.market.country);
  const pairBlock = modemPairBlocks(cc);
  if (pairBlock) return no(pairBlock);

  // §A assert on the ARTIFACT's stored guard verdicts — a generation-time FLAGged
  // mock must not go out on any channel (mirrors the mail path).
  const art = await db
    .selectFrom("mock_artifact")
    .select("inputs")
    .where("id", "=", p.artifactId)
    .executeTakeFirst();
  const inputs = (art?.inputs ?? {}) as Record<string, unknown>;
  // "flag" = guard violation; "error" = the fact verifier itself failed → truthfulness
  // UNKNOWN, treated as blocking (mirrors the mail path). Missing key still passes.
  //
  // ⛔ THE SAME RULE LIVED IN TWO COPIES (measured 2026-09-16): the mail path and this
  // one each spelled out the key list and wrote their own message, so naming the
  // FINDING and honouring the curator's override had to be fixed twice — otherwise the
  // screen would state two different truths (mail sendable, MMS+SMS pair still
  // refusing). Both now read the same module.
  const smsBlocking = blockingVerdicts(inputs);
  if (smsBlocking.length && !ackCoversVerdicts(verdictAckOf(inputs), smsBlocking)) {
    // ORSZÁG-RÉTEG 3/6: Hungarian on a foreign lead's page — no confirmation clears it.
    if (hasLanguageHold(smsBlocking)) {
      return no(`${smsBlocking.map(verdictReasonLine).join(" · ")} — ${LANGUAGE_HOLD_WAY_OUT}`);
    }
    if (hasPendingReview(smsBlocking)) {
      return no(
        `${smsBlocking.map(verdictReasonLine).join(" · ")} — kiút: előbb Vera ítélete kell erre a szövegre (a lead lapján, a mock kártyáján); ítélet nélkül nincs megerősítés`,
      );
    }
    return no(
      `${smsBlocking.map(verdictReasonLine).join(" · ")} — kiút: nyomd meg újra a páros indítását, a felugróban látod a leletet, és a megerősítéssel elindul; vagy generálj új mockot`,
    );
  }

  // ⛔⛔ KÉP-EGÉSZSÉG KAPU a KISZÁLLÍTOTT lapon (ADR-0134) — a levél-úttal azonos
  // mérce. Az SMS maga a LINKET viszi (ADR-0112), tehát a lead ugyanazt a lapot
  // nyitja meg; egy törött képes lap a hideg megkeresésben a bizalom azonnali
  // elvesztése. A mérés a küldés pillanatában fut, a tudomásulvétel csak arra a
  // névsorra szól, amit a kurátor látott.
  const smsHealth = await assessMockPhotos(p.artifactId);
  if (smsHealth.verdict === "unknown") {
    return no(
      `a kiszállított mock képei nem ellenőrizhetők (${smsHealth.note ?? "ismeretlen ok"}) — ellenőrizetlen lap nem mehet ki`,
    );
  }
  const smsAcks = photoAcksOf(art?.inputs);
  // ⛔⛔ KÉP NÉLKÜLI LAP (ADR-0150) — az SMS a LINKET viszi, tehát a lead ugyanazt az
  // üres lapot nyitja meg. Az indok saját: itt nincs törött kép, amit felsorolhatnánk.
  if (smsHealth.verdict === "nophoto" && photoGateBlocks(smsHealth, smsAcks)) {
    return no(
      "a kiszállított lapon EGYETLEN szállás-fotó sincs — a lead kép nélküli oldalt kapna. " +
        "Gyűjtsd újra az adatokat és generálj új mockot, vagy a konzolon — indoklással — vállald a kép nélküli kiküldést.",
    );
  }
  if (photoGateBlocks(smsHealth, smsAcks)) {
    return no(
      `${smsHealth.broken.length} kép forrása nem érhető el a kiszállított lapon — a lead törött képeket kapna ` +
        `(${smsHealth.broken.map((b) => b.url).slice(0, 3).join(" · ")}). Generálj újat friss adattal, vagy a konzolon vedd tudomásul kifejezetten.`,
    );
  }

  // ORSZÁG-RÉTEG 3/5: the number and the mobile ranges are the LEAD's country's (cc, above).
  const to = d.phone ? normalizePhoneIn(d.phone, cc) : null;
  if (!to) {
    return no(
      d.phone
        ? `érvénytelen telefonszám a leaden: "${d.phone}"`
        : "nincs telefonszám a leaden — add meg a lead Begyűjtött adatok paneljén",
    );
  }

  // MOBILE ONLY (2026-10-07): a landline (+3688424136, Veszprém) got into a pair; the
  // MMSC refused it (2517 Unresolvable recipient) after the image was queued and
  // modem time was spent. An MMS/SMS pair needs a Hungarian mobile (20/30/31/50/70).
  if (!isMobileE164In(to, cc)) {
    return no(
      `a lead telefonszáma (${to}) nem magyar mobilszám (20/30/31/50/70 előtag) — vezetékesre MMS/SMS nem megy ki; ` +
        "adj meg mobilszámot a lead Begyűjtött adatok paneljén",
    );
  }

  const contactBlock = await phoneContactBlocks(p.leadId, p.leadName, to);
  if (contactBlock) return no(contactBlock);

  const blocked = smsAllowlistBlocks(to);
  if (blocked) return no(blocked);

  // Sending window — a cold message at night is a complaint, not a lead. It
  // protects the RECIPIENT, so the owner's allowlisted test number is exempt.
  // Budapest wall clock (ADR-0288): on the UTC server the process-local hour opened
  // this window at 10:00 and closed it at 22:00 Budapest time.
  // country-layer-check ALLOW: only a lead of the modem's own country (dial code 36, the HU
  // row — modemPairBlocks above) reaches this line, so Budapest IS the lead's clock.
  const now = new Date();
  if (!isAllowlistedTestNumber(to) && !mobileWindowOff() && !sendWindowOpen(now)) {
    return no(
      `hideg mobil-megkeresés csak ${SEND_WINDOW.fromHour}:00–${SEND_WINDOW.toHour}:00 között megy ki (most ${budapestHhmm(now)} van)`,
    );
  }

  return { ok: true, d, to, artifactId: p.artifactId };
}

/**
 * Send ONE prospect's STANDALONE outreach SMS through the full gate. Since
 * ADR-0083 the console no longer offers this (the MMS+SMS pair replaced it —
 * a bare link from an unknown number is a phishing signature); the path stays
 * for CLI/backcompat and as the tested base of the pair's SMS half.
 */
export async function sendOutreachSms(prospectId: string): Promise<SmsSendReport> {
  const gate = await mobileOutreachGates(prospectId);
  if (!gate.ok) return gate;
  const { d, to } = gate;
  // A standalone cold SMS is a mock outreach: weekdays 9–16 Budapest only (ADR-0334).
  // Not in mobileOutreachGates — the pair's SMS half shares that, and a pair started at
  // 15:59 must still get its link SMS (and its repair) after 16:00.
  // ORSZÁG-RÉTEG 3/5: in the lead's zone, on its country's working days (HU = Budapest, as before).
  const mockBlock = outreachWindowBlocksIn(new Date(), countryConfigSync(d.market.country));
  if (mockBlock) return no(mockBlock);

  // Channel one-shot (ADR-0082): the SMS stamp gates the SMS channel only.
  const prior = await db
    .selectFrom("prospect")
    .select("sms_sent_at")
    .where("id", "=", prospectId)
    .executeTakeFirst();
  if (prior?.sms_sent_at) return no("ennek a prospectnek már kiment az SMS (nincs újraküldés)");

  // §C gate on the TEXT THAT ACTUALLY GOES OUT (not the mail body — that was the
  // structural hole: the SMS never met a verifier).
  const check = checkOutreachSms(d.sms, d.input.leadName, d.lang, d.market);
  if (check.verdict === "FLAG") {
    return no(`Jogszerűségi kapu FLAG — nem küldhető: ${check.reasons.join(" · ")}`);
  }

  // Atomic CLAIM before the send: stamp sms_sent_at only if still NULL, so a double
  // click (or a concurrent run) can never put the same cold SMS on a phone twice.
  const now = new Date();
  // The SMS names the plan count — it must still be true at the claim (plan-tabs).
  const claimed = await db.transaction().execute(async (trx) => {
    if (!(await planCountStill(trx, prospectId, d.input.planCount))) return "plans" as const;
    const r = await trx
      .updateTable("prospect")
      .set({ sms_sent_at: now })
      .where("id", "=", prospectId)
      .where("sms_sent_at", "is", null)
      .executeTakeFirst();
    return r.numUpdatedRows ? ("won" as const) : ("lost" as const);
  });
  if (claimed === "plans") {
    return no("a link tervei az SMS megírása óta változtak — küldd újra a friss tervszámmal");
  }
  if (claimed !== "won") return no("párhuzamos küldés claimelte a prospectet");

  // The lead's copy carries the channel letter (openVia.ts); the gate judged the plain draft.
  const result = await sendSms({ to, text: tagLinkInText(d.sms.text, d.sms.link, "s") });
  if (result.provider === "blocked") {
    // Transport failed → release the claim so the operator can retry. Nothing else
    // was touched yet (first-touch stamp and status advance happen only on success).
    await db
      .updateTable("prospect")
      .set({ sms_sent_at: null })
      .where("id", "=", prospectId)
      .execute();
    return no("az SMS küldése nem sikerült (modem/relay hiba) — a szerver-log mondja meg, miért; újra próbálható");
  }
  await copyOutreachSms(d.input.leadName, to, d.sms.text);

  // ADR-0286: the intro percent binds from the first message on (the SMS quotes none,
  // but a later mail to this lead must quote — and honour — the same one).
  await stampOutreachOffer(prospectId, draftOfferPercent(d.input));
  // First-touch stamp (H1 funnel base) — only if no channel got there first (ADR-0082).
  await db
    .updateTable("prospect")
    .set({ sent_at: now })
    .where("id", "=", prospectId)
    .where("sent_at", "is", null)
    .execute();
  await db
    .updateTable("prospect")
    .set({ status: "sent" })
    .where("id", "=", prospectId)
    .where("status", "=", "created")
    .execute();

  return {
    ok: true,
    message:
      result.provider === "mock"
        ? `SMS a lokális outbox-sms/ mappába írva (SMS_PROVIDER=mock) — valódi üzenet NEM ment ki. Címzett: ${to}`
        : `SMS kiküldve — ${to} (${result.provider})`,
  };
}
