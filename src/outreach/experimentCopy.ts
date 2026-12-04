// KÍSÉRLET-MOTOR — the wording of the code-defined variants (ADR-0462). Every sentence goes through
// T() so Bábel can translate it; a foreign letter takes a variant only where Bábel translated it
// in full, else that dimension's control (assignVariants, NEMZETKÖZI B).
//
//   subject   ez_az_on_szallasa — „Ez az Ön szállása? ({név}, {település})”, without a town „… ({név})”
//   body_style szemelyes        — the PERSONAL letter: the OWNER'S FINAL TEXT (2026-11-22, via the
//                                 coordinator citb64f0ed0). First person singular, no logo, no button,
//                                 no box, no inbox line above it — its first visible text is the greeting.
//                                 No Google-star proof, no „the colleague sets it up”, no trial sentence.
//                                 The §A framing is „csak Ön látja” (true: the link is not public) — the
//                                 owner expressly did NOT want „még nem nyilvános”; the §C gate counts it.
//   price_line mondat           — „Ha tetszik: havi {offerPrice} Ft-tól, saját .hu címmel.” — ONLY with
//                                 the personal letter (the from-price is the base package WITHOUT
//                                 booking). „.hu” is true on prod: the base package carries the domain
//                                 (package_module alap = domain,enquiry,gallery,location; pricing_config
//                                 hu domain_free_in_package). Outside HU the sentence says „saját címmel”.
//   sender    szemelyes         — the From display name = the country's sender (countrySender.ts: the row's
//                                 sender_name; HU falls back to OUTREACH_FOLLOWUP_SENDER_NAME; never hardcoded)
//
// The personal letter is expressed as OutreachParts (greet · hook = intro · p1 = the billboard
// paragraph · p2 = "" · p3 = price · p4 = „not mine”), so the §I guard (every part in the gated body)
// and the §C gate judge it exactly like today's letter. composePersonalBody is its plain-text body.

import { T } from "../i18n/mail.js";
import { collectFallbacks, probeFallbacks } from "../i18n/packs.js";
import { pricingRegionForCountry } from "../country.js";
import { carriesCurrencySign } from "../email/outreachEmail.js";
import { getDomainFreeInPackage, getPackageAssignment, offeredTlds } from "../pricing.js";
import { TIERS, domainTier } from "../packages.js";
import { countrySenderName } from "./countrySender.js";
import { composeBody, type DraftInput, type OutreachDraft, type OutreachParts } from "./draft.js";
import type { OwnerLayout } from "../email/outreachEmail.js";
import type { BigPortal } from "../scraper/portalPresence.js";

/**
 * The source the billboard paragraph cites (owner's text, 2026-11-22) — ONE place, so a moved page is
 * a one-line fix. The study itself on Cornell eCommons („The Billboard Effect: Still Alive and Well”,
 * owner 2026-11-23: the 11-22 news-article link „nem nyitja meg a kutatást”). eCommons answers 429 to
 * bots, a browser opens it (checked 2026-11-23). The sentence itself stays as the owner wrote it.
 */
export const CORNELL_BILLBOARD_URL = "https://ecommons.cornell.edu/entities/publication/cc99c641-5795-4e66-b35b-9795385c6f52";

/**
 * The personal sender's name of a letter to `country`, or "" → the personal letters do not apply there.
 * ADR-0521 (owner 2026-11-30): the country row's own name (Országok › Kiküldés); only the home market
 * falls back to the configured default — a foreign letter NEVER carries the Hungarian name
 * (countrySender.ts, the one rule).
 */
export function personalSenderName(country?: string | null): string {
  return countrySenderName(country);
}

export function subjectIsThisYours(lang: string, name: string, city: string | null | undefined): string {
  const town = (city ?? "").trim();
  return town ? T(lang, "Ez az Ön szállása? ({name}, {city})", { name, city: town }) : T(lang, "Ez az Ön szállása? ({name})", { name });
}

/**
 * ORSZÁG-RÉTEG 3/10 (tulaj 11-22: a személyes levél minden országba): the domain ending a lead of
 * `country` gets IN its base package — the country's pricing region must make the domain package
 * content (`domain_free_in_package`) and offer an ending that is (`domain_tld.free_in_package`).
 * Null = no such ending (the sentence then names no ending — never a claim the package cannot keep).
 */
export function packageDomainTld(country: string | null | undefined): string | null {
  try {
    const region = pricingRegionForCountry(country);
    if (!getDomainFreeInPackage(region)) return null;
    // ADR-0498 (HR live run 2026-11-27): the sentence quotes the CHEAPEST package's price („havi X-tól”) —
    // the ending rides along only when the domain is that package's content (the package composition's
    // domain tier = the lowest tier). With the domain in no package (or a higher one) the order page asks
    // the ending's fee next to that price, so the letter must not promise it.
    if (domainTier(getPackageAssignment()) !== TIERS[0]) return null;
    return offeredTlds(region).find((t) => t.freeInPackage)?.tld ?? null;
  } catch {
    return null;
  }
}

/**
 * The price line of the personal letter; `country` = the lead's ISO-2. HU: the forint sentence with
 * the „.hu” (byte-identical). Elsewhere (3/10): the amount carries its own currency sign (draft.ts
 * fromPricePair → formatMinor, so no „Ft” after it) and the ending is the region's package domain.
 */
export function priceSentence(lang: string, offerPrice: string, country: string | null | undefined = "HU"): string {
  if ((country ?? "").toUpperCase() === "HU") {
    return packageDomainTld("HU")
      ? T(lang, "Ha tetszik: havi {offerPrice} Ft-tól, saját .hu címmel.", { offerPrice })
      : T(lang, "Ha tetszik: havi {offerPrice} Ft-tól, saját címmel.", { offerPrice });
  }
  if (!carriesCurrencySign(offerPrice)) return T(lang, "Ha tetszik: havi {offerPrice} Ft-tól, saját címmel.", { offerPrice });
  const tld = packageDomainTld(country);
  return tld
    ? T(lang, "Ha tetszik: havi {offerPrice}-tól, saját {tld} címmel.", { offerPrice, tld })
    : T(lang, "Ha tetszik: havi {offerPrice}-tól, saját címmel.", { offerPrice });
}

/**
 * The personal letter's parts. `priceLine`: undefined = today's price sentence (with its discount
 * footnote), "" = none, a string = that sentence.
 */
export function personalParts(d: DraftInput, base: OutreachDraft, priceLine: string | undefined, senderName: string): OutreachParts {
  const keepToday = priceLine === undefined;
  return {
    ...base.parts,
    greet: T(d.lang, "Tisztelt {name}!", { name: d.leadName }),
    hook: T(d.lang, "Elkészítettem a szállása honlapját: teljesen működik, csak Ön látja, és telefonon is kipróbálhatja."),
    p1: T(
      d.lang,
      "Tudta, hogy a vendégek többsége a Bookingon talál rá egy szállásra, aztán megkeresi a saját honlapját is? A Cornell Egyetem kutatása szerint a közvetlenül foglalók 75%-a előtte egy foglalóoldalon nézte meg a szállást ({url}). Akinek nincs saját oldala, annál ezek a vendégek a Bookingon foglalnak, jutalékkal.",
      { url: CORNELL_BILLBOARD_URL },
    ),
    p2: "",
    p3: keepToday ? base.parts.p3 : priceLine,
    p4: T(d.lang, "Ha nem Ön a gazda, írjon vissza egy „nem”-et, és nem keresem többet."),
    trial: undefined,
    sigName: senderName,
    sigCo: "",
    sigMail: "",
    fine: keepToday ? base.parts.fine : "",
  };
}

/** The personal letter as plain text — the gated body (same order as the HTML). */
export function composePersonalBody(t: OutreachParts, l: { cta: string; unsub: string; privacy: string; why?: string }, lang: string): string {
  return [
    t.greet,
    "",
    t.hook,
    l.cta,
    "",
    ...(t.planNote ? [t.planNote, ""] : []),
    t.p1,
    "",
    ...(t.p2 ? [t.p2, ""] : []),
    ...(t.p3 ? [t.p3, ""] : []),
    t.p4,
    "",
    T(lang, "Üdvözlettel,"),
    t.sigName,
    ...(t.sigCo ? [t.sigCo] : []),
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

// ── body_style `kereses` — the portal-search letter („C”, owner 2026-12-03: „A C levél jó.”) ──────────────
//
// The owner's letter with ONE paragraph changed (the billboard paragraph, parts.p2): instead of the general
// „did you know …” it states what WE measured for this lead — the Google result page of „<name> <town>”
// (raw.portalSearch.serp, ADR-0556 serpPortalAhead: a Google-backed engine, a big portal in the first three,
// the lead's own site not ahead of it). The Cornell sentence and its link stay as they were (owner: „annyiban
// jó, hogy »tudományosan« alátámasztja az állításunkat”). Two optional sentences: the latest client's
// first-month guest count (MEASURED, omitted under 3 — searchProof.ts) and the country's guarantee (only when
// both of its numbers are > 0). Every sentence is its own T() literal (per portal, per rank), so Bábel
// translates whole sentences and a foreign letter takes the variant only when all of them are translated.

/** What the letter may say about this lead's search, and the two optional sentences' numbers. */
export interface SearchLetter {
  readonly portal: BigPortal;
  /** 1-based rank of the portal on the measured page (1–3). */
  readonly rank: number;
  /** The query exactly as it was typed when measured (serp.query) — the letter quotes it. */
  readonly query: string;
  /** The latest client's first-month guest contacts; null / < 3 = the sentence is left out. */
  readonly clientGuests: number | null;
  /** The country's guarantee; null or a 0 = the sentence is left out. */
  readonly guarantee: { readonly months: number; readonly freeMonths: number } | null;
  /** ADR-XXXX: the partners' measured Google rank + the dated AI sentence (after the Cornell sentence). */
  readonly proof?: PartnerProof | null;
}

/**
 * ADR-XXXX — what we may say about OUR PARTNERS' standing (one value for every letter of a batch):
 *  - `rank`: the weekly measured Google rank promise (src/visibility/rankCheck.ts promiseLevel) —
 *    "first" = every live paying client is the 1st organic result for „{name} {town}”, "top3" = every one in
 *    the first three, null = the sentence is left out;
 *  - `ai`: the dated AI sentence (no product name) (AI_PROOF in searchProof.ts — an owner screenshot, not a measurement).
 */
export interface PartnerProof {
  readonly rank: "first" | "top3" | null;
  readonly ai: boolean;
}

/**
 * The partner-proof sentences, or "". Each is its own T() literal; in a foreign letter a sentence Bábel has not
 * translated yet is LEFT OUT (never a Hungarian fallback inside a foreign letter, and never a held letter because
 * of it — a missing translation must not block anything). The AI sentence names no town and no client.
 */
export function partnerProofSentences(lang: string, proof: PartnerProof | null | undefined): string {
  if (!proof) return "";
  const out: string[] = [];
  const keep = (make: () => string): void => {
    const { value, fallbacks } = probeFallbacks(make);
    if (!fallbacks.length && value) out.push(value);
  };
  if (proof.rank === "first") {
    keep(() => T(lang, "Partnereink honlapja a »szállásnév + település« keresésre a Google első helyén áll, így aki a portálon kiválasztja a szállást és rákeres a nevére, a saját honlapján találja meg."));
  } else if (proof.rank === "top3") {
    keep(() => T(lang, "Partnereink honlapja a »szállásnév + település« keresésre a Google első három találata között van, így aki a portálon kiválasztja a szállást és rákeres a nevére, a saját honlapján találja meg."));
  }
  if (proof.ai) {
    keep(() => T(lang, "2026 decemberében a mesterséges intelligencia is elsőként ügyfelünket ajánlotta a településén, a saját honlapjával, nem a portál oldalával."));
  }
  return out.join(" ");
}

/** The smallest measured count the letter may quote (brief 2026-12-03: „ha < 3, a mondat KIMARAD”). */
export const CLIENT_GUESTS_MIN = 3;

/** The first sentence: where the portal stands for the guest's search (1st = „az első találat”). */
function searchFirstSentence(lang: string, portal: BigPortal, rank: number, query: string): string {
  const v = { query };
  if (rank === 1) {
    if (portal === "booking") return T(lang, "Kipróbáltam: ha ma valaki beírja a Google-be, hogy „{query}”, az első találat a Booking.", v);
    if (portal === "szallas") return T(lang, "Kipróbáltam: ha ma valaki beírja a Google-be, hogy „{query}”, az első találat a Szállás.hu.", v);
    return T(lang, "Kipróbáltam: ha ma valaki beírja a Google-be, hogy „{query}”, az első találat az Airbnb.", v);
  }
  if (portal === "booking") return T(lang, "Kipróbáltam: ha ma valaki beírja a Google-be, hogy „{query}”, az első találatok között a Booking áll.", v);
  if (portal === "szallas") return T(lang, "Kipróbáltam: ha ma valaki beírja a Google-be, hogy „{query}”, az első találatok között a Szállás.hu áll.", v);
  return T(lang, "Kipróbáltam: ha ma valaki beírja a Google-be, hogy „{query}”, az első találatok között az Airbnb áll.", v);
}

/** „… a {portálon} kiválasztja a szállást …” — the portal in its locative form. */
function searchHabitSentence(lang: string, portal: BigPortal): string {
  if (portal === "booking") return T(lang, "Pedig a vendégek nagy része pont így keres: a Bookingon kiválasztja a szállást, aztán a nevére rákeresve a saját oldalát keresi.");
  if (portal === "szallas") return T(lang, "Pedig a vendégek nagy része pont így keres: a Szállás.hu-n kiválasztja a szállást, aztán a nevére rákeresve a saját oldalát keresi.");
  return T(lang, "Pedig a vendégek nagy része pont így keres: az Airbnb-n kiválasztja a szállást, aztán a nevére rákeresve a saját oldalát keresi.");
}

/** The client-count sentence, or "" when the measured number is missing or under CLIENT_GUESTS_MIN. */
export function clientGuestsSentence(lang: string, n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n) || n < CLIENT_GUESTS_MIN) return "";
  return T(lang, "Legutóbbi ügyfelünk honlapján az első hónapban {n} vendég küldött foglalási kérést.", { n: Math.floor(n) });
}

/** The guarantee sentence, or "" when the country has none (either number missing or 0). */
export function guaranteeSentence(lang: string, g: SearchLetter["guarantee"]): string {
  if (!g || !(g.months > 0) || !(g.freeMonths > 0)) return "";
  return T(lang, "Ha {g} hónap alatt egyetlen vendég sem keresi meg a honlapján keresztül, a következő {f} hónapot mi álljuk.", {
    g: Math.floor(g.months),
    f: Math.floor(g.freeMonths),
  });
}

/**
 * The portal-search paragraph (parts.p2 of the `kereses` letter). Pure; the Cornell sentence is today's,
 * word for word, with its „({url})” that the HTML turns into the linked words (outreachEmail researchLinked).
 */
export function searchParagraph(lang: string, s: SearchLetter): string {
  return [
    searchFirstSentence(lang, s.portal, s.rank, s.query),
    T(lang, "Aki onnan foglal, annak a foglalása után Ön jutalékot fizet."),
    searchHabitSentence(lang, s.portal),
    T(lang, "A Cornell Egyetem kutatása szerint a közvetlenül foglalók 75%-a előtte egy foglalóoldalon nézte meg a szállást ({url}).", { url: CORNELL_BILLBOARD_URL }),
    partnerProofSentences(lang, s.proof),
    clientGuestsSentence(lang, s.clientGuests),
    T(lang, "A saját honlappal erre a keresésre az Ön oldala is megjelenik, és aki ott foglal, az után nincs jutalék."),
    guaranteeSentence(lang, s.guarantee),
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * THE OWNER'S LETTER (owner 2026-11-23: „a javított szöveg kell a régi kinézettel”; the sample sent to
 * the owner that evening, with his three fixes: link under the picture, „Ha tetszik:” in the price box,
 * the Cornell words linking to the study). The owner's 11-22 text in the boxed design: sender = the
 * personal sender name, subject „Ez az Ön szállása? (név, település)”, no inbox line, no multi-plan
 * caption. The body is composed from the parts (§I: the HTML shows nothing the gated text lacks).
 * Null when it cannot be built in full (no sender name configured, or an untranslated sentence in a
 * foreign letter) — the caller then holds the lead: the OLD letter never goes out again.
 */
export function ownerLetter(
  d: DraftInput,
  base: OutreachDraft,
  lang: string,
  country: string | null | undefined,
  city: string | null | undefined,
  /** body_style `kereses`: the measured search paragraph replaces the billboard paragraph (p2). */
  search?: SearchLetter | null,
  /** ADR-XXXX: today's letter to a PORTAL lead — the partner-proof sentences follow the billboard paragraph. */
  proof?: PartnerProof | null,
): { draft: OutreachDraft; layout: OwnerLayout; fromName: string; untranslated: readonly string[] } | null {
  const sender = personalSenderName(country);
  if (!sender) return null;
  const { value, fallbacks } = collectFallbacks(() => {
    const priceLine = priceSentence(lang, base.parts.priceOffer ?? "", country);
    const pp = personalParts(d, base, priceLine, sender);
    const cc = (country ?? "").toUpperCase();
    const tld = packageDomainTld(cc === "HU" ? "HU" : country);
    const priceTail = tld ? T(lang, "saját {tld} címmel", { tld }) : T(lang, "saját címmel");
    const layout: OwnerLayout = { priceTail, researchUrl: CORNELL_BILLBOARD_URL, researchWords: T(lang, "A Cornell Egyetem kutatása") };
    const subject = subjectIsThisYours(lang, d.leadName, city);
    const p2 = search ? searchParagraph(lang, search) : pp.p1;
    return { pp, layout, subject, priceLine, p2 };
  });
  const { pp, layout, subject, priceLine } = value;
  // Outside the fallback measure on purpose: an untranslated proof sentence is left out, it never holds the letter.
  const proofText = search ? "" : partnerProofSentences(lang, proof);
  const p2 = proofText && value.p2 ? `${value.p2} ${proofText}` : value.p2;
  // greet · hook · [hero, link, button] · billboard paragraph (p2) · price sentence (trial: plain text
  // only — the HTML shows it in the box) · „not mine” (p4) · today's discount sentence (p3) + its footnote.
  const parts: OutreachParts = {
    ...base.parts,
    greet: pp.greet,
    hook: pp.hook,
    p1: "",
    p2,
    trial: priceLine,
    p4: pp.p4,
    planNote: undefined,
    sigName: sender,
    sigCo: "",
    sigMail: "",
  };
  const links = { cta: base.link, unsub: base.unsubscribeLink, privacy: base.privacyLink, ...(base.whyLink ? { why: base.whyLink } : {}) };
  // The emptied parts (p1, sigCo, sigMail) leave runs of blank lines in the plain text — one blank line is enough.
  const body = composeBody(parts, links, lang).replace(/\n{3,}/g, "\n\n");
  return { draft: { ...base, parts, body, subject }, layout, fromName: sender, untranslated: fallbacks };
}
