// Outreach e-mail draft (PILOT.md §2.5 + 03-INVARIANTS §C) — deterministic,
// grounded, per-lead personalized. The pilot send is MANUAL (A2 house step):
// the operator reviews the draft in the console, copies it into their mail
// client, sends, then marks the prospect "sent". No SMTP pipeline yet (§C
// DEFERRED) — building the draft surface activates the §C NOW gate instead.
//
// Grounding (§B.17 applies to outreach copy too): every concrete claim in the
// draft comes from real lead data (name, region, qualification, rating) or
// from what WE did (built a preview). Nothing invented. The subject and body
// state honestly that the linked page is a PREVIEW/PLAN (§A demo-framing),
// never "your site is ready".
//
// The owner tunes the wording HERE (one file) at the pre-send copy gate.

import { OrderRegionError, regionForLead } from "../payment/orderRegion.js";
import { config } from "../config.js";
import { db } from "../db/client.js";
import { slugify } from "../domains.js";
import { bareLabelLink, ensurePreviewLabel, peekPreviewLabel, previewLink } from "./previewLabel.js";
import { coldLinkBase, coldSenderCompany, coldSenderEmail } from "./coldLane.js";
import { countrySenderName } from "./countrySender.js";
import { listProspectPlans } from "./planSet.js";
import { formatMinor, formatNumber } from "../text/money.js";
import { smsEncoding, toGsm7 } from "../sms/encoding.js";
import { T, prepareMailLang } from "../i18n/mail.js";
import { collectFallbacks, noteFallback } from "../i18n/packs.js";
import { OUTREACH_LETTER_LEGAL_V1 } from "../legal.js";
import { legalTextForLang } from "../legalPack.js";
import { DEFAULT_LANG, langForCountry } from "../i18n/lang.js";
import { calendarSyncPortals, countryConfig, countryConfigSync, countryOf } from "../country.js";
import { gsm7FoldableLang, outreachLangOf } from "./countryOutreach.js";
import { crossBorderSyncSentence } from "./portalSentence.js";
import { foreignOfferSentence } from "./foreignPrice.js";
import { marketGate, normalizeCountryCode } from "../markets.js";
import { HU_PRICING_REGION, loadPricing } from "../pricing.js";
import { cheapestOfferedMonthly, cheapestOfferedMonthlyFrom } from "../packageOffer.js";
import { trialDaysOnOffer } from "../trial/config.js";
import { trialLoginCard, type TrialLoginCard } from "../trial/trialLogin.js";
import { isEngineArtifact } from "../conversion/provision.js";
import { applyOffer, OUTREACH_OFFER_PERCENT, outreachPercentForProspect } from "../payment/offers.js";

/**
 * §C.2 sender-identity block — SHARED by every outreach body (cold draft AND
 * the escalation follow-up): the recipient must see WHO writes from the text
 * itself, not only from the From header. Unset config yields loud placeholders
 * the deterministic gate (checkOutreachDraft C2) rejects.
 */
export function outreachSenderBlock(): string {
  const s = config.outreachSender;
  return [
    s.name || "[KÜLDŐ NEVE — OUTREACH_SENDER_NAME]", // i18n-exempt: konfig-hiba jelölő, nem vevő-szöveg (a §C-kapu kidobja)
    s.company || "[CÉG — OUTREACH_SENDER_COMPANY]", // i18n-exempt: konfig-hiba jelölő, nem vevő-szöveg (a §C-kapu kidobja)
    [s.email || "[E-MAIL — OUTREACH_SENDER_EMAIL]", s.phone].filter(Boolean).join(" · "), // i18n-exempt: konfig-hiba jelölő, nem vevő-szöveg (a §C-kapu kidobja)
  ].join("\n");
}

/**
 * The letter's paragraphs as NAMED PARTS (ADR-0101).
 *
 * WHY parts and not just a body string: the HTML letter is laid out — header, hero,
 * button, navy price box, grey footer — so it needs to know which paragraph is which.
 * Positional parsing of the body would be fragile. But the §C gate judges `body`, and
 * §I forbids the HTML claiming anything the gated text does not — so `body` is COMPOSED
 * from exactly these parts (composeBody), which makes the two provably identical in
 * content. Add a sentence here and it appears in both, or in neither.
 */
export interface OutreachParts {
  /**
   * The salutation — the letter's FIRST line and the Gmail preview line (owner's
   * ruling 2026-09-11, overriding ADR-0101 ①, which put the hook first).
   *
   * It carries the lead's NAME on purpose: the owner's two complaints were that the
   * greeting sat after the opening sentence AND that it was anonymous, and ADR-0101's
   * measured objection to a leading greeting was that "Tisztelt Vendéglátó!" burns
   * ~21 of the ~90 visible preview characters on nothing. A NAMED greeting costs the
   * preview line nothing — the name is exactly what personalizes it.
   */
  readonly greet: string;
  /** Two short sentences: the lead's own proof, then the gap. Follows the greeting. */
  readonly hook: string;
  /** The offer + §A demo-framing. */
  readonly p1: string;
  /** Try-it-out. */
  readonly p2: string;
  /**
   * The price AS A SENTENCE. Rendered in the plain-text part only — the HTML shows the
   * same numbers in the navy price box instead (ADR-0101 ⑤), so neither part states a
   * price the other one hides.
   */
  readonly p3: string;
  /**
   * The free-trial sentence (owner 2026-10-27: „írd bele, hátha úgy még vonzóbb”) — present
   * only while the linked page offers the trial (trialDaysOnOffer), with ITS day count, so the
   * letter never promises a trial the page withholds (§I).
   */
  readonly trial?: string;
  /**
   * ADR-0593 (owner 2026-12-08): the trial login — the owner's sentence + username + temporary password +
   * where to log in. Only in the owner's letter (experimentCopy.ts ownerLetter), only while the trial is
   * on offer, and only in a language that has the sentence (a missing translation leaves it out).
   */
  readonly login?: string;
  /** Go-live + no commission. */
  readonly p4: string;
  readonly priceList: string;
  readonly priceOffer: string;
  readonly percent: string;
  readonly sigName: string;
  readonly sigCo: string;
  readonly sigMail: string;
  /** ADR-0088 ① validity sentence — moved into the grey footnote, never dropped. */
  readonly fine: string;
  readonly unsubTxt: string;
  readonly legal: string;
  /**
   * ⚖️ WHO is advertising, by REGISTRY DATA — not just a brand word (Elek FK-004 ⑤:
   * "hiányzik a cégazonosítás a levélből"). The signature block names a person and the
   * brand "Citoviso"; neither identifies the legal entity behind a cold commercial
   * message, which Grt. 6. § / Eker.tv. 4. § require the recipient to be able to check.
   *
   * Sourced from `config.legalEntity` (the same registry facts the impresszum renders,
   * ADR-0110) — NEVER invented: an unset env yields the loud placeholder the §C.2 gate
   * rejects, exactly like the sender block above.
   */
  readonly identity: string;
  /**
   * ADR-0322 ④/B: the reminder mail's one-line invitation to say WHY it is not for them
   * ("Nem aktuális? …") — followed by the /p/<token>/why link. Optional: only the
   * reminder (escalation follow-up) carries it; the cold letter does not ask.
   */
  readonly why?: string;
  /**
   * MULTI-PLAN links only (plan-tabs contract, 2026-09-23): the line under the letter's
   * image — the letter carries ONE picture (plan 1), so it must say so, or it promises
   * less than the link gives (§I). Absent on a single-plan letter: nothing changes there.
   */
  readonly planNote?: string;
  /**
   * How many plans the link carries (1–3). A NUMBER on purpose: the HTML picks the
   * button's singular/plural label from it, and the §C.4 consistency guard only holds
   * STRING parts to the plain-text body — a label part would have forced a new line into
   * the single-plan letter, which must stay verbatim.
   */
  readonly planCount: number;
}

/**
 * The §C.2 identity fields, split for the signature block. ONE source with
 * outreachSenderBlock(): unset config yields the LOUD placeholder the gate rejects,
 * never a silent brand fallback — the recipient of a cold letter has a right to know
 * who writes. Shared so the cold letter and the follow-up cannot drift apart.
 */
export function senderParts(country?: string | null): { sigName: string; sigCo: string; sigMail: string } {
  const s = config.outreachSender;
  // Owner 2026-12-06 („Minden ország saját személynév-specifikus feladóként szerepel”): every letter — the cold
  // letter, the trial campaign, the escalation — signs with the lead's COUNTRY's person (countrySenderName);
  // no country name → the loud placeholder, which the §C gate refuses (the letter does not go).
  const person = countrySenderName(country);
  // On the cold lane the reply address and a host-only company line are the COLD domain's
  // (coldLane.ts): the letter must not point back at the main domain anywhere.
  return {
    sigName: person || "[KÜLDŐ NEVE — Országok › Kiküldés › Feladó neve]", // i18n-exempt: konfig-hiba jelölő, nem vevő-szöveg (a §C-kapu kidobja)
    sigCo: coldSenderCompany() || "[CÉG — OUTREACH_SENDER_COMPANY]", // i18n-exempt: konfig-hiba jelölő, nem vevő-szöveg (a §C-kapu kidobja)
    sigMail: [coldSenderEmail(country) || "[E-MAIL — OUTREACH_SENDER_EMAIL]", s.phone].filter(Boolean).join(" · "), // i18n-exempt: konfig-hiba jelölő, nem vevő-szöveg (a §C-kapu kidobja)
  };
}

/**
 * The advertiser's REGISTRY identification line for the letter's footer (§C.2).
 *
 * ONE source with the impresszum (`config.legalEntity`, ADR-0110) so the letter and
 * the public page can never name two different entities. Empty config → a loud
 * `[…]` placeholder, never a silent fallback to the brand word: a cold letter that
 * cannot be traced to a real entity must be BLOCKED by the gate, not sent anonymously.
 */
export function advertiserIdentity(lang: string): string {
  const e = config.legalEntity;
  const name = (e.name ?? "").trim();
  if (!name) return "[CÉGAZONOSÍTÓ — LEGAL_ENTITY_NAME]"; // i18n-exempt: konfig-hiba jelölő, nem vevő-szöveg (a §C-kapu kidobja)
  const bits = [name, (e.address ?? "").trim()].filter(Boolean);
  const reg = (e.regNumber ?? "").trim();
  const tax = (e.taxNumber ?? "").trim();
  if (reg) bits.push(T(lang, "nyilvántartási szám: {n}", { n: reg }));
  if (tax) bits.push(T(lang, "adószám: {n}", { n: tax }));
  return T(lang, "A megkeresés küldője: {who}", { who: bits.join(" · ") });
}

export interface OutreachDraft {
  readonly subject: string;
  readonly body: string;
  /** The same content the body carries, addressable by role (for the HTML layout). */
  readonly parts: OutreachParts;
  /** The absolute tracked link embedded in the body. */
  readonly link: string;
  /** The absolute unsubscribe link embedded in the body. */
  readonly unsubscribeLink: string;
  /** The absolute privacy-notice link (GDPR Art. 13/14 page). */
  readonly privacyLink: string;
  /** ADR-0322 ④/B: the absolute /p/<token>/why link — present only with `parts.why`. */
  readonly whyLink?: string;
  /**
   * ORSZÁG-RÉTEG 3/5 (ADR-0456): the source strings that fell back to Hungarian while this
   * letter rendered (a gap in the reader's pack). Non-empty → the §C gate refuses it: a cold
   * outreach to a foreign country goes out only wholly in that country's language. Present on
   * every non-Hungarian render (empty = measured, complete); ABSENT on a non-Hungarian message
   * = not measured → the gate refuses it too (a follow-up text not yet wired to the measure).
   */
  readonly untranslated?: readonly string[];
}

export interface DraftInput {
  readonly leadName: string;
  readonly region: string;
  readonly qualification: string | null;
  readonly segment: string | null;
  readonly rating: { value: number; count: number } | null;
  readonly token: string;
  /**
   * The reader's language (ADR-0067/0070). REQUIRED: this file writes the entire
   * cold-outreach mail — subject and body — and it used to be hardcoded Hungarian
   * while sitting OUTSIDE the i18n guard's file list. Nothing broke only because a
   * different gate (the ADR-0036 country gate) happened to block non-`hu` leads;
   * the day that opens, every lead would get Hungarian. Making the field required
   * means the compiler asks the question at every call site instead.
   *
   * Load the pack with prepareMailLang() before rendering — T() here is sync.
   */
  readonly lang: string;
  /**
   * ADR-0286: the intro percent THIS letter quotes — resolved per prospect by
   * buildDraftForProspect (an earlier message's stamped percent, else the operator
   * setting), and stamped by the send path after the send. Optional only for the
   * offline copy tools that render a sample lead; they get the default.
   */
  readonly offerPercent?: number;
  /**
   * NEMZETKÖZI B: the lead's ISO-2 (buildDraftForProspect sets it from countryOf). It picks the
   * portals the iCal sentence may name (calendarSyncPortals: Szállás.hu only where the country row
   * lists it). Absent = an offline sample render of a Hungarian lead → the Hungarian sentence.
   */
  readonly country?: string | null;
  /**
   * What our own site check MEASURED about the lead's existing website (lead.raw.assessment,
   * src/scraper/website.ts). Only an „elavult” lead has one worth quoting, and the letter may
   * state exactly that measurement — never more (Elek H-3, measured 2026-10-02: the old
   * blanket „telefonon nehezen boldogul” was unsupported for 256 of 388 such leads).
   * null = not measured → no gap sentence at all.
   */
  readonly siteCheck?: SiteCheck | null;
  /**
   * ADR-0330: the lead's own preview subdomain label (lead.preview_label). On the real
   * platform the tracked link becomes https://<label>.citoviso.com/<token> (ADR-0578: the
   * code is mandatory — the bare subdomain was guessable).
   * Absent, or off-platform (dev: no wildcard DNS) → the /p/<slug>/<token> link.
   */
  readonly previewLabel?: string | null;
  /**
   * The advertised „…-tól” LIST price: the cheapest package the configurator offers this
   * lead right now (src/packageOffer.ts — the same figure its cheapest card shows). Resolved
   * by buildDraftForProspect against the live /pricing + module-sales state. null = there
   * is no valid offered package → the letter carries NO_PACKAGE_PRICE and the §C gate stops
   * it. Absent (offline sample renders only) → computed from the loaded snapshot.
   */
  readonly fromMonthly?: number | null;
  /**
   * ADR-0443 / ORSZÁG-RÉTEG 3/5: the currency of the lead's pricing region — the from-price is
   * printed in it (MINOR units, formatMinor). Absent or HUF → the Hungarian forint sentence,
   * byte for byte as before.
   */
  readonly currency?: string;
  /**
   * The trial length the linked page offers (trialDaysOnOffer) — the letter and the companion
   * SMS name it; null / absent = the page offers no trial and neither says a word of one.
   */
  readonly trialDays?: number | null;
  /**
   * ADR-0593: the trial login the owner's letter prints (username = preview label, the temporary password
   * derived from this prospect's token). Set by buildDraftForProspect while the trial is on offer.
   */
  readonly trialLogin?: TrialLoginCard | null;
  /**
   * Production 2026-12-15 — the a arm of the letter split (letterArm.ts): the letter as the 12-06 code built it — the
   * bare label link (bareLabelLink, no code) and no trial login. Set only by buildDraftForProspect({ letter1206 }).
   */
  readonly letter1206?: boolean;
  /**
   * How many plans the tracked link carries (1–3; plan-tabs contract). The copy is
   * DERIVED from it — subject, offer, try-it-out, go-live, the image line and both
   * SMS — so the letter can never say "3" while the link shows 2. Read it from
   * listProspectPlans(), the same rule the page counts with.
   *
   * ⚠️ scripts/ are not type-checked: a fixture that omits it reaches here as
   * `undefined`, and that reads as ONE plan — i.e. today's letter, verbatim.
   */
  readonly planCount: number;
}

/** 1, 2 or 3 — anything else (absent, 0, NaN) is a single-plan letter. */
export function planCountOf(d: DraftInput): 1 | 2 | 3 {
  const n = Number(d.planCount);
  return n >= 3 ? 3 : n === 2 ? 2 : 1;
}

/**
 * Loud marker in place of the price when no valid package is offered. Never a number: an
 * old figure would advertise a price the configurator does not carry (Fttv.). The §C gate
 * (outreachCheck) rejects any message that contains it.
 */
export const NO_PACKAGE_PRICE = "[NINCS KÍNÁLT CSOMAG — Konzol ▸ Árazás]"; // i18n-exempt: konfig-hiba jelölő, nem vevő-szöveg (a §C-kapu kidobja)

/** The from-price pair (list, offer) as printed, or the loud marker when there is none. */
export function fromPricePair(
  fromMonthly: number | null,
  percent: number,
  /** ORSZÁG-RÉTEG 3/5: the lead region's currency + the reader's language; absent / HUF = forint. */
  money?: { readonly currency?: string; readonly lang?: string },
): { priceList: string; priceOffer: string } {
  if (fromMonthly === null) return { priceList: NO_PACKAGE_PRICE, priceOffer: NO_PACKAGE_PRICE };
  if (!isForint(money?.currency)) {
    const cur = money!.currency!;
    return {
      priceList: formatMinor(fromMonthly, cur, money?.lang),
      priceOffer: formatMinor(applyOffer(fromMonthly, { percent }), cur, money?.lang),
    };
  }
  return {
    priceList: formatHuf(fromMonthly),
    priceOffer: formatHuf(applyOffer(fromMonthly, { percent })),
  };
}

/** Absent or HUF: the price sentence is the Hungarian „… forinttól” one (ADR-0443: HUF minor = forint). */
function isForint(currency: string | undefined): boolean {
  return !currency || currency.toUpperCase() === "HUF";
}

/** The site-check outcome the letter may quote (see DraftInput.siteCheck). */
export type SiteCheck = "unreachable" | "no_viewport" | "responsive";

/** Map the scraper's stored assessment to the letter's SiteCheck. */
export function siteCheckOf(assessment: unknown): SiteCheck | null {
  const a = assessment as { reachable?: boolean; responsive?: boolean } | null | undefined;
  if (!a || typeof a !== "object") return null;
  if (a.reachable === false) return "unreachable";
  if (a.responsive === false) return "no_viewport";
  if (a.responsive === true) return "responsive";
  return null;
}

/**
 * Below this Google average the letter does not quote the rating (owner's ruling 2026-10-02).
 * The rating sits where a compliment would — „1 csillagos” in that slot reads as mockery
 * (Mandula vendégház, 1,0 ★ / 26, got exactly that letter).
 */
export const MIN_QUOTED_STARS = 4;

/** The intro percent a draft quotes (and its send path must stamp). */
export function draftOfferPercent(d: DraftInput): number {
  return d.offerPercent ?? OUTREACH_OFFER_PERCENT;
}

/**
 * The SHORT, segment-specific observation — the honest, concrete thing we noticed — and
 * whether it names a GAP (only a gap licenses the „Ezért …” that follows it).
 *
 * ⛔ Each branch may state only what its MEASUREMENT supports (§B.17, Elek H-3):
 *   - nincs_honlap / 0_labnyom: we looked and did not find one — true by construction;
 *   - elavult: only the site check's own finding (did not load / no mobile view); a
 *     responsive site with merely old signals gets NO gap sentence;
 *   - van_labnyom: the classification says they HAVE a modern site — saying otherwise
 *     contradicts ourselves, so no gap sentence.
 */
function observation(d: DraftInput): { text: string; gap: boolean } {
  const seg = d.segment ?? "";
  if (seg === "elavult" && d.siteCheck === "unreachable")
    return { text: T(d.lang, "A honlapját viszont nem tudtuk megnyitni, amikor megnéztük."), gap: true };
  if (seg === "elavult" && d.siteCheck === "no_viewport")
    return { text: T(d.lang, "A mostani honlapja viszont nincs telefonra igazítva."), gap: true };
  if (seg === "elavult" || seg === "van_labnyom")
    return { text: T(d.lang, "A mostani honlapját is megnéztük."), gap: false };
  // nincs_honlap / 0_labnyom — the core segment.
  return { text: T(d.lang, "Saját honlapot viszont nem találtunk."), gap: true };
}

/** Whether this letter quotes the lead's Google rating (MIN_QUOTED_STARS). */
function quotesRating(d: DraftInput): boolean {
  return Boolean(d.rating?.count) && (d.rating?.value ?? 0) >= MIN_QUOTED_STARS;
}

// Hungarian definite article for a business name lives in ../hu.js (one rule for mail AND
// console — two copies is how "a(z)" comes back on the screen the guard does not watch).

/**
 * The hook — TWO SHORT SENTENCES (ADR-0101): the lead's own proof, then the gap.
 *
 * The proof sentence has a subject („Láttuk, hogy …”) — the old „A Google-on 4,8 csillagos,
 * 145 vélemény alapján.” was a subjectless fragment (Elek SZ-5). „értékelés”, not
 * „vélemény”: Google counts ratings, not written reviews.
 *
 * Without a quotable rating the first sentence states only what WE did (read their public
 * data) — a true statement, not a flattering guess (§B.17).
 *
 * ⚠️ The NAME is deliberately absent: the salutation one line up carries it.
 */
function hookText(d: DraftInput): string {
  const obs = observation(d).text;
  if (quotesRating(d)) {
    return T(d.lang, "Láttuk, hogy a Google-on {count} értékelés alapján {stars} csillagos. {obs}", {
      stars: String(d.rating!.value).replace(".", ","),
      count: formatNumber(d.rating!.count),
      obs,
    });
  }
  return T(d.lang, "Átnéztük a nyilvánosan elérhető adatait. {obs}", { obs });
}

/**
 * The offer + §A demo-framing (owner's wording, 2026-11-13). The page behind the link WORKS —
 * clickable, mobile, configurable, one click to start — so the letter says so; the old
 * „Ez még csak látványterv, nem kész oldal” denied our strongest point and was untrue. The
 * §A framing is the TRUE fact instead: the site is not public yet, only this link reaches it.
 * „Ezért” only after a stated gap; without a gap the site is offered for comparison.
 */
function offerText(d: DraftInput): string {
  const gap = observation(d).gap;
  const plans = planCountOf(d);
  // „a honlapját” only where we found NO site: beside an old site that did not load / has no
  // mobile view it reads as if we had rebuilt THAT one (letter critic, 2026-11-13) → „egy új”.
  const oldSite = (d.segment ?? "") === "elavult";
  if (gap && oldSite) {
    return `${
      plans === 3
        ? T(d.lang, "Ezért készítettünk Önnek egy új honlapot, háromféle kinézetben.")
        : plans === 2
          ? T(d.lang, "Ezért készítettünk Önnek egy új honlapot, kétféle kinézetben.")
          : T(d.lang, "Ezért készítettünk Önnek egy új honlapot.")
    } ${T(
      d.lang,
      "Nem kép, hanem működő oldal: kattintható, telefonon is jól mutat, és benne vannak a szállása képei és adatai. Még nem nyilvános, csak ezen a linken érhető el:",
    )}`;
  }
  const first =
    plans === 3
      ? gap
        ? T(d.lang, "Ezért elkészítettük Önnek a honlapját, háromféle kinézetben.")
        : T(d.lang, "Készítettünk Önnek egy új honlapot, háromféle kinézetben, hogy össze tudja vetni a mostanival.")
      : plans === 2
        ? gap
          ? T(d.lang, "Ezért elkészítettük Önnek a honlapját, kétféle kinézetben.")
          : T(d.lang, "Készítettünk Önnek egy új honlapot, kétféle kinézetben, hogy össze tudja vetni a mostanival.")
        : gap
          ? T(d.lang, "Ezért elkészítettük Önnek a honlapját.")
          : T(d.lang, "Készítettünk Önnek egy új honlapot, hogy össze tudja vetni a mostanival.");
  return `${first} ${T(
    d.lang,
    "Nem kép, hanem működő oldal: kattintható, telefonon is jól mutat, és benne vannak a szállása képei és adatai. Még nem nyilvános, csak ezen a linken érhető el:",
  )}`;
}

/**
 * Grouped HUF amount ("3 900"). The advertised from-price is the cheapest package
 * the configurator offers (src/packageOffer.ts, monthly billing) — the mail can
 * never claim a price the configurator does not actually offer (Fttv.: an
 * advertised from-price must be attainable).
 */
export function formatHuf(n: number): string {
  return formatNumber(n);
}

/**
 * Build the deterministic outreach draft for a tracked prospect. Pure render
 * from real data + config; the §C gate (outreachCheck) judges the result.
 */
export function renderDraft(d: DraftInput): OutreachDraft {
  // ORSZÁG-RÉTEG 3/5: the letter carries the strings that fell back to Hungarian (the §C gate
  // refuses a foreign letter with any). A Hungarian render never falls back (tSync).
  const { value, fallbacks } = collectFallbacks(() => renderDraftText(d));
  return d.lang !== DEFAULT_LANG ? { ...value, untranslated: fallbacks } : value;
}

function renderDraftText(d: DraftInput): OutreachDraft {
  // The cold lane's own domain when configured (coldLane.ts), else PUBLIC_BASE_URL. The SMS
  // half (smsDraftParts) keeps the platform link: the modem channel has no mail reputation.
  const base = coldLinkBase();
  // The link carries a READABLE slug before the token (/p/<slug>/<token>). A bare
  // random token from an unknown sender reads exactly like a phishing link — the
  // strongest trust signal we can put in a cold mail is the recipient seeing their
  // OWN business name in the URL. The slug is cosmetic only: the unguessable token
  // still identifies and guards the preview, so nobody can browse other leads'
  // pages by typing a name. The console normalizes the shape, so links already
  // sent as /p/<token> keep working.
  const slug = slugify(d.leadName).slice(0, 40).replace(/-+$/, "");
  const pathBase = slug ? `/p/${slug}/${d.token}` : `/p/${d.token}`;
  // ADR-0330 (owner, 2026-10-05): on the platform the link is the lead's own subdomain —
  // ⛔ WITH the unguessable code after it (ADR-0578, owner 2026-12-06: the bare subdomain
  // was guessable). The opt-out keeps the token path (it is a legal link, and it must
  // keep working whatever happens to the subdomain).
  const link =
    // Production 2026-12-15: the letter split's a arm carries the 12-06 link (letterArm.ts).
    (d.letter1206 ? bareLabelLink(d.previewLabel, base) : null) ??
    previewLink(d.previewLabel, d.token, base) ??
    (base ? `${base}${pathBase}` : `[HIÁNYZÓ PUBLIC_BASE_URL]${pathBase}`); // i18n-exempt: konfig-hiba jelölő, nem vevő-szöveg (a §C-kapu kidobja)
  const unsubscribeLink = base
    ? `${base}${pathBase}/unsubscribe`
    : `[HIÁNYZÓ PUBLIC_BASE_URL]${pathBase}/unsubscribe`; // i18n-exempt: konfig-hiba jelölő, nem vevő-szöveg (a §C-kapu kidobja)
  // ORSZÁG-RÉTEG 3/7: a non-Hungarian letter links the notice in its own language (`?l=`).
  const privacyQuery = d.lang && d.lang !== DEFAULT_LANG ? `?l=${encodeURIComponent(d.lang)}` : "";
  const privacyLink = base ? `${base}/privacy${privacyQuery}` : `[HIÁNYZÓ PUBLIC_BASE_URL]/privacy${privacyQuery}`; // i18n-exempt: konfig-hiba jelölő, nem vevő-szöveg (a §C-kapu kidobja)

  // Personal, first-person subject (no marketing hook) → better Primary-tab odds.
  //
  // SHORT on purpose (owner's pick, 2026-08-26). Mobile Gmail renders ~38 characters:
  // measured on the 389 leads that have an address, the previous subject — the name
  // followed by "– készítettem Önöknek egy honlap-tervet" — fit for ZERO of them, so
  // the offer always fell behind the ellipsis and a long-named lead saw nothing but
  // their own name. This form fits for 336 of 389 (86%), name AND point visible.
  //
  // Several plans: the NUMBER goes in the subject as a digit (owner's pick, 2026-09-23):
  // measured on 598 lead names, "– 3 honlap-terv" fits the ~38-char preview for 82%
  // (today's "– honlap-terv" 87%, "– három honlap-terv" 68%).
  const plans = planCountOf(d);
  //
  // Owner, 2026-11-13: „honlap-terv” undersold a working site → „kész honlap” for every plan
  // count (13 characters, shorter than „– 3 honlap-terv”). Not a live-site claim: the body
  // says it is not public yet (§A).
  const subject = T(d.lang, "{name} – kész honlap", { name: d.leadName });

  const percent = String(draftOfferPercent(d));
  const { priceList, priceOffer } = fromPricePair(
    // A DraftInput without fromMonthly is a guard's HU fixture; every product draft carries
    // the from-price of its LEAD's region (buildDraftForProspect below, ADR-0443).
    d.fromMonthly !== undefined ? d.fromMonthly : cheapestOfferedMonthlyFrom(new Set(), HU_PRICING_REGION),
    draftOfferPercent(d),
    { currency: d.currency, lang: d.lang },
  );

  // ⛔ NYELVI TILALMAK (ADR-0101, tulaj-kifogás: "gépi szöveg"): nincs "a(z)", nincs
  // csupa nagybetűs kiabálás, nincs "személyre szabott", nincs 40+ szavas körmondat.
  // Ahol a lead NEVE ragozódna, ott a nevet KIHAGYJUK a mondatból — a horog úgyis
  // viszi, és így nem kell ragot találgatni (a `huArticle` csak névelőt tud adni).
  const parts: OutreachParts = {
    // Owner's ruling 2026-09-11: the salutation OPENS the letter, and it is NAMED.
    // Named = the §C.3 personalization anchor moves here from the hook, and the Gmail
    // preview line still leads with the recipient's own business name.
    greet: T(d.lang, "Tisztelt {name}!", { name: d.leadName }),
    hook: hookText(d),
    // ⚠️ T/1 („mi") THROUGHOUT (owner's ruling 2026-09-11). The letter used to jump
    // person — „néztük" → „készítettem" → „mi indítjuk" — which reads as copy stitched
    // from two drafts. „Mi" is also the truthful voice: the plan is produced by our
    // system, not hand-drawn by the signer (§B.17 binds us about ourselves too), and it
    // matches the SMS channel's „A Citoviso csapata" sign-off (ADR-0112).
    // Wording: owner's pick B, 2026-10-02 (ADR-0306) — guarded by outreach-letter-truth-check.
    // Multi-plan (plan-tabs README, „A megkeresés szövege", approved 2026-09-23): the count is
    // derived from the link's plans, so the letter can never say „kettő" while the link shows one.
    p1: offerText(d),
    // Owner's wording, 2026-11-13 (see offerText).
    p2:
      plans === 3
        ? T(d.lang, "Egy kattintással válthat a három kinézet között, és beállíthatja, mi kerüljön az oldalra.")
        : plans === 2
          ? T(d.lang, "Egy kattintással válthat a két kinézet között, és beállíthatja, mi kerüljön az oldalra.")
          : T(d.lang, "A linken beállíthatja, mi kerüljön az oldalra."),
    // ORSZÁG-RÉTEG 3/5: the amount is in the lead region's currency; the forint sentence is the
    // Hungarian one, any other currency carries its own sign in the amount (formatMinor).
    p3: isForint(d.currency)
      ? T(
          d.lang,
          "Bemutatkozó ajánlatként minden csomagra {percent}% kedvezményt adunk: havi {price} helyett {offerPrice} forinttól.",
          { percent, price: priceList, offerPrice: priceOffer },
        )
      : foreignOfferSentence(d.lang, { percent, price: priceList, offerPrice: priceOffer }),
    // The one-click start IS the trial (ADR-0440: the page's single „Indítsa el” button) — so
    // the sentence exists only while the page offers the trial; without it the letter says
    // the site can be ordered on the link, never that one click starts it.
    ...(d.trialDays
      ? {
          trial: T(d.lang, "Ha tetszik, egy kattintással maga is elindíthatja, és {days} napig ingyen használhatja, kötelezettség nélkül.", {
            days: d.trialDays,
          }),
        }
      : {}),
    // iCal portal sync (ADR-0361): part of the booking module; ONLY the three portals whose
    // iCal is verified may be named, and never „azonnal” / „árak is” (§B.17).
    // NEMZETKÖZI B: Szállás.hu only where the lead's country row lists it (calendarSyncPortals) —
    // a Croatian letter names the cross-border pair; the Hungarian sentence is untouched.
    p4: d.country == null || calendarSyncPortals(d.country).includes("Szállás.hu") // i18n-exempt: portal brand name (comparison)
      ? d.trialDays
        ? T(
            d.lang,
            "A vendégei ezután közvetlenül Önnél foglalnak, jutalék nélkül. Foglalásait automatikusan szinkronizálhatja a Booking.com, az Airbnb és a Szállás.hu naptárával.",
          )
        : T(
            d.lang,
            "Ha tetszik, a linken meg is rendelheti. A vendégei ezután közvetlenül Önnél foglalnak, jutalék nélkül. Foglalásait automatikusan szinkronizálhatja a Booking.com, az Airbnb és a Szállás.hu naptárával.",
          )
      : crossBorderSyncSentence(d.lang, Boolean(d.trialDays)),
    ...(plans === 3
      ? { planNote: T(d.lang, "A képen az első kinézet látható — a másik kettőt a linken találja.") }
      : plans === 2
        ? { planNote: T(d.lang, "A képen az első kinézet látható — a másikat a linken találja.") }
        : {}),
    planCount: plans,
    priceList,
    priceOffer,
    percent,
    ...senderParts(d.country ?? null),
    // ADR-0088 ① — the validity sentence did not disappear, it MOVED here (out of the
    // middle of the price sentence, into the grey footnote above the opt-out).
    fine: T(d.lang, "A kedvezmény az első díjra szól, a hosszabbítás már listaáras."),
    unsubTxt: T(d.lang, "Ha nem szeretne több megkeresést kapni tőlünk, egy kattintással leiratkozhat:"),
    // ORSZÁG-RÉTEG 3/7: the legal line is the country's LEGAL pack (not a UI translation); a
    // missing one joins the ADR-0456 fallback list, so the §C gate holds the letter.
    legal: legalTextForLang(d.lang, OUTREACH_LETTER_LEGAL_V1, noteFallback),
    identity: advertiserIdentity(d.lang),
  };

  const body = composeBody(parts, { cta: link, unsub: unsubscribeLink, privacy: privacyLink }, d.lang);

  return { subject, body, parts, link, unsubscribeLink, privacyLink };
}

/**
 * The plain-text letter, composed from the parts (ADR-0101). This is what the §C gate
 * judges and what the `text/plain` MIME part carries — and because the HTML renders the
 * SAME parts, the two cannot drift apart (§I, §C.4).
 *
 * `senderBlock` is deliberately NOT reused here: it joins the three identity lines with
 * newlines, and the signature needs them as separate lines in the same order anyway.
 */
export function composeBody(
  t: OutreachParts,
  l: { cta: string; unsub: string; privacy: string; why?: string },
  lang: string,
): string {
  return [
    // Salutation FIRST, hook second (owner's ruling 2026-09-11 — see OutreachParts.greet).
    t.greet,
    "",
    t.hook,
    "",
    t.p1,
    "",
    l.cta,
    "",
    // Multi-plan only: the image line is a CLAIM (the letter shows one plan of several),
    // so the gated text carries it too. A single-plan letter has none — unchanged.
    ...(t.planNote ? [t.planNote, ""] : []),
    t.p2,
    "",
    // Owner's order, 2026-11-13: start + no commission first, the price closes the offer.
    ...(t.trial ? [t.trial, ""] : []),
    // ADR-0593: the trial login right after the price (owner's letter only).
    ...(t.login ? [t.login, ""] : []),
    t.p4,
    "",
    // Experiment `price_line` (ADR-0462 + 0144) may empty p3 (no price) — then no blank line either.
    ...(t.p3 ? [t.p3, ""] : []),
    T(lang, "Üdvözlettel,"),
    t.sigName,
    t.sigCo,
    t.sigMail,
    "",
    ...(t.fine ? [t.fine, ""] : []),
    ...(t.why && l.why ? [`${t.why}\n${l.why}`, ""] : []),
    `${t.unsubTxt}\n${l.unsub}`,
    "",
    `${t.legal} ${l.privacy}`,
    "",
    t.identity,
  ].join("\n");
}

/** A compact SMS variant of the outreach (ADR-0030). Same §C obligations as e-mail —
 *  identifiable sender, personalization (the lead's name), opt-out — but SMS-length. The
 *  actual transport is a later GSM-module slice; today the console composes + previews it
 *  and the "send" is a marked PLACEHOLDER (no real transmission). */
export interface SmsDraft {
  readonly text: string;
  readonly link: string;
  readonly unsubscribeLink: string;
  /**
   * The lead's name AS IT STANDS in `text`, when the text was folded to GSM-7 (and maybe
   * shortened) — the §C personalization check looks for THIS, not the accented original.
   * Absent = the name stands in the text unchanged.
   */
  readonly name?: string;
  /** ORSZÁG-RÉTEG 3/5: source strings that fell back to Hungarian (see OutreachDraft.untranslated). */
  readonly untranslated?: readonly string[];
}

/** Shared pieces of every SMS-shaped outreach message (link, opt-out). */
export function smsDraftParts(d: DraftInput): { link: string; unsubscribeLink: string } {
  const base = config.publicBaseUrl.replace(/\/+$/, "");
  // SAME readable slug as the mail (ADR-0082 / guard finding 2026-08-29): a bare
  // random token arriving from an unknown mobile number is the strongest phishing
  // signature we could produce. The recipient must see their own name in the URL.
  const slug = slugify(d.leadName).slice(0, 40).replace(/-+$/, "");
  const pathBase = slug ? `/p/${slug}/${d.token}` : `/p/${d.token}`;
  // ADR-0330 + ADR-0578: the lead's own subdomain + code on the platform (see renderDraft).
  const link =
    previewLink(d.previewLabel, d.token, base) ??
    (base ? `${base}${pathBase}` : `[HIÁNYZÓ PUBLIC_BASE_URL]${pathBase}`); // i18n-exempt: konfig-hiba jelölő, nem vevő-szöveg (a §C-kapu kidobja)
  const unsubscribeLink = base
    ? `${base}${pathBase}/unsubscribe`
    : `[HIÁNYZÓ PUBLIC_BASE_URL]${pathBase}/unsubscribe`; // i18n-exempt: konfig-hiba jelölő, nem vevő-szöveg (a §C-kapu kidobja)
  return { link, unsubscribeLink };
}

export function renderSmsDraft(d: DraftInput): SmsDraft {
  const { link, unsubscribeLink } = smsDraftParts(d);
  // Owner's wording (2026-09-08): an invitation, not a legal notice. The legal
  // mandatories moved ONE CLICK away — the linked preview page carries the
  // legitimate-interest notice AND the working opt-out (injectTrackingNotice),
  // so the message stays short. See ADR-0112; checkOutreachSms enforces that the
  // link is reachable, since it is now the sole carrier of the opt-out.
  // ADR-0373 (Elek 10-12 A-új-2): GSM-7 and at most 2 segments, folded the same way as the
  // companion SMS (ADR-0366). Measured before: 225 characters, UCS-2, 4 segments.
  // Multi-plan: the count from the link's plans (plan-tabs contract).
  // Owner 2026-10-27 („Mehet”): no „élőben”, and the free trial (DraftInput.trialDays) joins
  // the invitation as ONE sentence — see smsInvite.
  const plans = planCountOf(d);
  const tail = smsInvite(d, plans === 1 ? "short" : "formal");
  return foldedSms(
    d,
    (name, mark) =>
      plans === 3
        ? T(d.lang, "{name} – három honlap-látványtervet is készítettünk Önnek, amelyeket {invite} A Citoviso csapata\n{link}", { name, link: mark, invite: tail })
        : plans === 2
          ? T(d.lang, "{name} – két honlap-látványtervet is készítettünk Önnek, amelyeket {invite} A Citoviso csapata\n{link}", { name, link: mark, invite: tail })
          : T(d.lang, "{name} – készítettünk Önnek egy honlap-látványtervet, amit {invite} A Citoviso csapata\n{link}", { name, link: mark, invite: tail }),
    link,
    unsubscribeLink,
  );
}

/**
 * The SMS invitation's closing clause (owner 2026-10-27, „Mehet”): „most megnézheti, és
 * {N} napig ingyen kipróbálhatja, kötelezettségmentesen!” while the linked page offers the
 * trial (trialDaysOnOffer), else „most megnézheti és kipróbálhatja kötelezettségmentesen!”.
 * „short” is the solo single-plan SMS's „amit … megnézhet” form.
 */
export function smsInvite(d: DraftInput, form: "formal" | "short"): string {
  if (d.trialDays) {
    return form === "short"
      ? T(d.lang, "most megnézhet, és {days} napig ingyen kipróbálhat, kötelezettségmentesen!", { days: d.trialDays })
      : T(d.lang, "most megnézheti, és {days} napig ingyen kipróbálhatja, kötelezettségmentesen!", { days: d.trialDays });
  }
  return form === "short"
    ? T(d.lang, "most megnézhet és kipróbálhat kötelezettségmentesen!")
    : T(d.lang, "most megnézheti és kipróbálhatja kötelezettségmentesen!");
}

/**
 * The COMPANION SMS of the ADR-0083 MMS+SMS pair. It arrives right after the
 * mock's image, so it references "the plan we just sent" — and it carries the
 * live link the MMS physically cannot (the CLI takes only an image + ASCII
 * subject). The legal mandatories ride ONE CLICK away, on the linked page
 * (ADR-0112) — which is why the link's reachability is gated, not optional.
 */
export function renderPairSmsDraft(d: DraftInput): SmsDraft {
  const { link, unsubscribeLink } = smsDraftParts(d);
  // ADR-0366 (Elek 10-11 K2): GSM-7, like the campaign SMS (ADR-0344 C2b) — translated WITH
  // accents (the catalog key is the Hungarian source), then folded. With the „–” and the
  // accents it went out UCS-2 in 4 segments (measured: 224 characters) — twice the cost, and
  // an older handset may show the parts apart. Folded it is 2. A long name is shortened until
  // the text fits; the link is the message's purpose and is never cut (nor folded: it is
  // substituted after the fold, byte for byte).
  // Multi-plan: the SHORT form on purpose (measured 2026-09-23: the long „…mellé” form made
  // 50 of 598 real names a 5-part SMS).
  const plans = planCountOf(d);
  // Owner 2026-10-27 („Mehet”): no „élőben”; the trial joins the invitation (smsInvite). It
  // never pushes the SMS into a 3rd segment: foldedSms shortens the NAME, never the invitation.
  const tail = smsInvite(d, "formal");
  return foldedSms(
    d,
    (name, mark) =>
      plans === 3
        ? T(d.lang, "{name} – az imént küldött terv mellé még kettőt készítettünk: mindhármat {invite} A Citoviso csapata\n{link}", { name, link: mark, invite: tail })
        : plans === 2
          ? T(d.lang, "{name} – az imént küldött terv mellé még egyet készítettünk: mindkettőt {invite} A Citoviso csapata\n{link}", { name, link: mark, invite: tail })
          : T(d.lang, "{name} – az imént MMS-ben küldött honlap-látványtervet {invite} A Citoviso csapata\n{link}", { name, link: mark, invite: tail }),
    link,
    unsubscribeLink,
  );
}

/**
 * One cold SMS body, translated WITH accents (the catalog key is the Hungarian source) and
 * then folded to GSM-7; a long name is shortened until the text fits PAIR_SMS_MAX_SEGMENTS.
 * The link is substituted after the fold, byte for byte, and never cut.
 */
function foldedSms(
  d: DraftInput,
  body: (name: string, mark: string) => string,
  link: string,
  unsubscribeLink: string,
): SmsDraft {
  const MARK = "@@LINK@@";
  // ORSZÁG-RÉTEG 3/5: GSM-7 folding only where the language's alphabet survives it — a Cyrillic
  // or Greek text stays as written and goes out UCS-2 (smsEncoding counts 70 / 67 per segment).
  const fold = gsm7FoldableLang(d.lang) ? toGsm7 : (t: string): string => t;
  const untranslated = new Set<string>();
  const build = (name: string): string => {
    const r = collectFallbacks(() => body(name, MARK));
    for (const f of r.fallbacks) untranslated.add(f);
    return fold(r.value).replace(MARK, link);
  };
  const fits = (t: string): boolean => smsEncoding(t).segments <= PAIR_SMS_MAX_SEGMENTS;
  let name = d.leadName;
  let text = build(name);
  for (let n = [...d.leadName].length - 1; !fits(text) && n > 8; n--) {
    name = `${[...d.leadName].slice(0, n).join("").trimEnd()}...`;
    text = build(name);
  }
  return { text, link, unsubscribeLink, name: fold(name), ...(d.lang !== DEFAULT_LANG ? { untranslated: [...untranslated] } : {}) };
}

/** A cold SMS (solo or companion) may cost at most this many segments (ADR-0366, as the campaign SMS). */
export const PAIR_SMS_MAX_SEGMENTS = 2;

/** Load the draft inputs for a prospect id (real lead data only). Returns both the e-mail
 *  draft and the SMS draft (ADR-0030), plus the lead's phone for the SMS channel. */
/** The cheapest offered package in the lead's own pricing region, or null (fail closed). */
async function leadFromMonthly(leadId: string): Promise<{ readonly amount: number | null; readonly currency?: string }> {
  try {
    const money = await regionForLead(leadId);
    return { amount: await cheapestOfferedMonthly(money.region), currency: money.currency };
  } catch (e) {
    if (e instanceof OrderRegionError) return { amount: null };
    throw e;
  }
}

export async function buildDraftForProspect(
  prospectId: string,
  /** reserveLabel false = a dry run: the preview label is only peeked, never written (IT D-8k). */
  /** letter1206 = the letter split's a arm (letterArm.ts): the 12-06 letter — bare label link, no trial login. */
  opts: { readonly reserveLabel?: boolean; readonly letter1206?: boolean } = {},
): Promise<
  | {
      draft: OutreachDraft;
      sms: SmsDraft;
      input: DraftInput;
      phone: string | null;
      lang: string;
      leadId: string;
      /** ADR-0111: the lead's country and whether that market's legal pack is approved. */
      market: { country: string | null; approved: boolean; reasons?: readonly string[] };
    }
  | null
> {
  await loadPricing();
  const r = await db
    .selectFrom("prospect")
    .innerJoin("lead", "lead.id", "prospect.lead_id")
    .innerJoin("scrape_run", "scrape_run.id", "lead.scrape_run_id")
    .innerJoin("scraper_definition", "scraper_definition.id", "scrape_run.scraper_definition_id")
    .leftJoin("mock_artifact", "mock_artifact.id", "prospect.mock_artifact_id")
    .select([
      "prospect.token as token",
      "prospect.segment as segment",
      "lead.id as leadId",
      "lead.name as leadName",
      "lead.qualification as qualification",
      "lead.raw as raw",
      "scraper_definition.region as region",
      "scraper_definition.country as country",
      "mock_artifact.inputs as artifactInputs",
      "mock_artifact.id as artifactId",
      "mock_artifact.path as artifactPath",
    ])
    .where("prospect.id", "=", prospectId)
    .executeTakeFirst();
  if (!r) return null;
  const phoneRaw = ((r.raw ?? {}) as { phone?: string }).phone;
  const phone = phoneRaw && phoneRaw.trim() ? phoneRaw.trim() : null;
  // Rating ONLY from the artifact's persisted SiteData — it passed the A4 gate at
  // generation time (resolveGatedPhotos: ratingAttributable, ≥ 0,7), and it is exactly
  // what the linked mock shows (§I: the mail claims what the mock claims).
  const inputs = (r.artifactInputs ?? {}) as {
    siteData?: { rating?: { value?: number; count?: number } };
  };
  const sdRating = inputs.siteData?.rating;
  const rating =
    sdRating && typeof sdRating.value === "number" && typeof sdRating.count === "number"
      ? { value: sdRating.value, count: sdRating.count }
      : null;
  // ADR-0437 ②: THE lead's country — its own raw.country (coordinate, ADR-0040), the scrape
  // area's country only for a coordinate-less lead. One source for the language AND the gate.
  const country = countryOf(r.raw as { country?: unknown } | null, r.country);
  // Load the reader's pack BEFORE rendering — renderDraft's T() is synchronous.
  // ADR-0070: the mail's language is the MOCK's language (the page the link
  // opens), falling back to the country layer's language (ADR-0437) — the letter and the
  // page it links to must not disagree. A country with no layer row has no language: the
  // draft still renders (the console shows it) in Hungarian, but the gate below is shut,
  // so it can never be SENT.
  //
  // ORSZÁG-RÉTEG 3/5 — owner 2026-11-17: a cold outreach goes out ONLY in the COUNTRY's default
  // language (the row's default_lang), never in a lead's individual language signal; the mock's
  // language is the fallback only for a country without a row (whose gate is shut anyway).
  const sdLang = (inputs.siteData as { lang?: string } | undefined)?.lang;
  const lang = await prepareMailLang(outreachLangOf(countryConfigSync(country)) || sdLang || langForCountry(country) || DEFAULT_LANG);
  // The plan count from the SAME rule the page counts with — the letter may not say "3"
  // while the link shows 2 (one rule, one copy).
  const planCount =
    r.artifactId && r.artifactPath
      ? (await listProspectPlans(prospectId, { artifactId: r.artifactId, artifactPath: r.artifactPath })).length
      : 1;
  const money = await leadFromMonthly(r.leadId);
  let input: DraftInput = {
    planCount,
    leadName: r.leadName,
    region: r.region,
    qualification: r.qualification,
    segment: r.segment,
    rating,
    token: r.token,
    lang,
    country,
    siteCheck: siteCheckOf(((r.raw ?? {}) as { assessment?: unknown }).assessment),
    offerPercent: await outreachPercentForProspect(prospectId),
    // ADR-0330: reserved on the first draft — the console's preview and the sent
    // message must show the same address.
    previewLabel: opts.reserveLabel === false ? await peekPreviewLabel(r.leadId) : await ensurePreviewLabel(r.leadId),
    // Owner 2026-10-12: the from-price follows /pricing — read at send time, every time.
    // ADR-0443: in the LEAD's pricing region; a market that cannot price advertises none.
    fromMonthly: money.amount,
    // ORSZÁG-RÉTEG 3/5: the amount in that region's currency (HUF → the forint sentence, as before).
    ...(money.currency ? { currency: money.currency } : {}),
    // Owner 2026-10-27: the trial sentence — the SAME rule as the /p page's trial entry.
    trialDays: await trialDaysOnOffer(r.leadId, isEngineArtifact(r.artifactInputs)),
  };
  // ADR-0593 (owner 2026-12-08): the letter carries the trial login while the trial is on offer.
  // Production 2026-12-15: not in the letter split's a arm — the 12-06 letter had no login (letterArm.ts).
  if (opts.letter1206) input = { ...input, letter1206: true };
  else if (input.trialDays) input = { ...input, trialLogin: trialLoginCard(input.previewLabel, r.token) };
  // ADR-0111 §C country gate: resolved HERE, from the lead's country (ADR-0437 ②), so every
  // send path gets the same verdict. The gate itself stays synchronous (it is a pure
  // check) and fails closed when this field is absent. ADR-0437 ③: a country the layer
  // does not know is shut as well, whatever the market table says.
  const marketCountry = normalizeCountryCode(country);
  const gate = (await countryConfig(marketCountry)) !== null ? await marketGate(marketCountry) : null;
  const market = {
    country: marketCountry,
    approved: !!gate?.open,
    ...(gate && !gate.open && gate.reasons.length ? { reasons: gate.reasons } : {}),
  };
  return {
    draft: renderDraft(input),
    sms: renderSmsDraft(input),
    input,
    phone,
    lang,
    market,
    // The draft page is a SUB-page of the lead; without this it had no way back.
    leadId: r.leadId,
  };
}
