// Prospect configurator injector (ADR-0015) — the visible sell layer.
//
// Serve-time only: the console injects this into a mock when serving the
// prospect-facing /configure/:artifactId route. It is NOT baked into the stored
// artifact file (which stays a pure snapshot) nor into the emailed link target's
// source — the configurator is an overlay the prospect interacts with BEFORE
// paying (module toggle + live preview + §B.17 sample state).
//
// Same inline-runtime approach as runtime.ts (ADR-0011): the CSS/JS are read from
// assets/runtime and inlined so the page stays standalone. A JSON manifest of the
// module catalog (present vs sample) is embedded for the client to render.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { getDisabledModules } from "../moduleSales.js";
import { offeredModuleIds, offeredPackagesFrom } from "../packageOffer.js";
import { calendarSyncPortals } from "../country.js";
import { T } from "../i18n/mail.js";
import {
  MODULE_CATALOG,
  GROUP_LABELS,
  applicableRequirements,
  detectPresentModules,
} from "../modules.js";
import {
  loadPricing,
  getBaseMonthly,
  getCurrency,
  getAnnualFreeMonths,
  getCustomDomainMonthly,
  getDomainMinPackageMonthly,
  getDomainMinCommitmentMonths,
  getOwnDomainOffered,
  getDomainBuyoutPrice,
  getModulePrice,
  offeredTlds,
  primaryTld,
  getDomainFreeInPackage,
  getPackageAssignment,
  HU_PRICING_REGION,
  assertRegionPriceable,
} from "../pricing.js";
import { domainTier, tierModules } from "../packages.js";
import { subdomainHost } from "../domains.js";
import {
  PHOTO_RIGHTS_DECLARATION_V1,
  TRIAL_CLICKWRAP_V1,
  TERMS_ACCEPTANCE_V1,
  RECURRING_MANDATE_V1,
  WITHDRAWAL_WAIVER_V1,
  WITHDRAWAL_WAIVER_SHORT_V1,
  RECURRING_MANDATE_SHORT_V1,
  VAT_NOTE_AAM,
  VAT_NOTE_REVERSE_CHARGE,
} from "../legal.js";
import { packForClientAsync } from "../i18n/packs.js";
import { PHONE_NORM_JS } from "../text/phone.js";
import { config } from "../config.js";
import { injectRuntime } from "./runtime.js";
import { partnerProofSentences } from "../outreach/experimentCopy.js";
import { cachedPartnerProof } from "../outreach/searchProof.js";
import { renewalQuoteForLead, type RenewalQuote } from "../payment/renewalQuote.js";
import { EU_VAT_COUNTRIES } from "../billing/taxId.js";
import { jsonForScript } from "../text/jsonForScript.js";
import { homeLegalPack, type LegalPack } from "../legalPack.js";
import { LEGAL_LOCAL } from "../legal.js";
import { NATIONAL_ID_EXAMPLE } from "../billing/taxId.js";

/**
 * Countries selectable at checkout: Hungary first (the pilot market), then the
 * EU member states — a non-EU buyer is out of scope for now and would need a
 * different VAT treatment than either branch we implement.
 */
const COUNTRY_LABELS: Readonly<Record<string, string>> = {
  HU: "Magyarország", AT: "Ausztria", BE: "Belgium", BG: "Bulgária", CY: "Ciprus",
  CZ: "Csehország", DE: "Németország", DK: "Dánia", EE: "Észtország", GR: "Görögország",
  ES: "Spanyolország", FI: "Finnország", FR: "Franciaország", HR: "Horvátország",
  IE: "Írország", IT: "Olaszország", LT: "Litvánia", LU: "Luxemburg", LV: "Lettország",
  MT: "Málta", NL: "Hollandia", PL: "Lengyelország", PT: "Portugália", RO: "Románia",
  SE: "Svédország", SI: "Szlovénia", SK: "Szlovákia",
};

const BILLING_COUNTRIES: readonly { code: string; label: string }[] = [
  { code: "HU", label: COUNTRY_LABELS.HU! },
  ...EU_VAT_COUNTRIES.filter((c) => c !== "HU")
    // VIES writes Greece as EL; the buyer's country is the ISO code (GR) every country table keys on.
    .map((c) => (c === "EL" ? "GR" : c))
    .map((c) => ({ code: c, label: COUNTRY_LABELS[c] ?? c }))
    .sort((a, b) => a.label.localeCompare(b.label, "hu")),
];

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUNTIME_DIR = path.resolve(HERE, "../../assets/runtime");

/** ADR-0605: the „Mit kap?” offer video's per-plan facts (cold lead page only; the rest —
 *  photos, the real booking calendar, the sample price — the video reads off the page itself). */
export interface OfferVideoEntry {
  /** The lodging's name as the plan shows it. */
  readonly name: string;
  /** The lead's own town — the guest's Booking search and the Google query. */
  readonly town: string;
  /** The own address the guest finds on Google: the first suggested domain (suggestDomains). */
  readonly domain: string;
  /** The plan's cached opener screenshot (/p/<t>/v/<n>/thumb.jpg), only when it is ready. */
  readonly thumb: string | null;
  /** The background music (CC0, public/assets/runtime/cit-offer-video.mp3). */
  readonly music: string;
}

let cached: string | null = null;

async function configuratorBlock(): Promise<string> {
  if (cached) return cached;
  const css = await readFile(path.join(RUNTIME_DIR, "cit-configurator.css"), "utf8");
  const money = await readFile(path.join(RUNTIME_DIR, "cit-money.js"), "utf8");
  const js = await readFile(path.join(RUNTIME_DIR, "cit-configurator.js"), "utf8");
  // ADR-0605: the „Mit kap?” offer video — after the configurator, which hands it the bridge.
  const video = await readFile(path.join(RUNTIME_DIR, "cit-offer-video.js"), "utf8");
  // A Barion Smart Payment Banner a fizetési képernyőn KÖTELEZŐ (elfogadóhely-
  // jóváhagyás feltétele), és BEÁGYAZVA utazik: külső URL-ként egy 404 esetén a
  // törött-kép kitöltő 170px magas blokká alakítaná, ami kitolja a fizetés-gombot.
  // A fájl a hivatalos csomagból való, változtatás nélkül (Dev Guide: "unmodified").
  // SÖTÉT változat: a konfigurátor panelje MÉRTEN sötét (rgb(20,23,28), világosság
  // 0,09) — az útmutató sötét háttérre sötét sávot ír elő. Az első próbámban a
  // világosat tettem be, és a VISA sötétkéken ült a sötét panelen: pont az
  // útmutató „rossz példája". Kép alapján fogtam meg, nem feltételezésből.
  const banner = await readFile(
    path.resolve(HERE, "../../public/assets/vendor/barion/barion-smart-banner-dark.svg"),
    "utf8",
  );
  // ADR-0342 free-trial form: the phone field normalises on blur with the SAME rule the
  // server applies (src/text/phone.ts PHONE_NORM_JS, the one client mirror that
  // phone-normalize-check runs against the server). Handed over as a function instead
  // of a second hand-copied table inside the runtime file.
  // NEMZETKÖZI C: a non-Hungarian lead's page sets its country's rule first (phoneScriptForArtifact).
  const phoneNorm = `window.CIT_PHONE_NORM=window.CIT_PHONE_NORM||(function(){${PHONE_NORM_JS};return norm;})();`;
  cached =
    `<style data-cit-configurator-css>\n${css}\n</style>\n` +
    `<script data-cit-configurator-js>window.CIT_PAY_BANNER=${jsonForScript(banner.trim())};\n${phoneNorm}\n${money}\n${js}\n${video}\n</script>\n`;
  return cached;
}


/** 3/10: the booking module's description where no local portal syncs (HU's publicDesc minus Szállás.hu). */
const HU_SOURCE = "hu";
export const BOOKING_DESC_NO_LOCAL_PORTAL = T(
  HU_SOURCE,
  "Foglalási naptár közvetlenül az oldalán: a vendég a szabad napokra foglal, közvetítői jutalék nélkül. Ez lép az időpontkérő űrlap helyére. A naptár összeköthető a Booking.com és az Airbnb naptárával: ami ott foglalt, itt is lezár, és fordítva — az árat a portálon továbbra is Ön állítja.",
);

export interface ConfiguratorManifest {
  readonly artifactId: string;
  readonly requestUrl: string;
  readonly groups: Record<string, string>;
  /**
   * WHAT the buyer is buying — the pay step names it (approved contract:
   * `assets/design-refs/configurator/checkout-item-block/`).
   *
   * ⛔ Until 2026-09-14 the manifest carried NO name at all, so the runtime could
   * not have named the purchase even in principle: measured on the rendered
   * panel, the entire billing step read `mentionsSiteName: false`. An empty
   * string is legal and means EMPTY — the pay screen then omits the heading
   * instead of inventing a name (§B.17).
   */
  readonly product: { readonly name: string };
  /**
   * ADR-0563: the partners' measured Google rank promise + the dated AI sentence, already translated
   * (experimentCopy.partnerProofSentences — an untranslated sentence is left out). The offer block
   * („a Citoviso ajánlata”) prints it under its head line; absent / "" = nothing printed.
   */
  readonly proof?: string;
  /** ADR-0036: buyer-language pack for the client runtime's tr() — Hungarian → empty map. */
  readonly i18n: Record<string, string>;
  /** Pricing (HUF). annualFreeMonths: annual prepay = 12 − free months. */
  readonly pricing: {
    readonly base: number;
    readonly annualFreeMonths: number;
    readonly currency: string;
    /** ADR-0088: the prospect's single best ACTIVE offer (never stacked). The
     *  client renders the price card from it — struck list total + payable —
     *  and, for kind='escalation', the deadline-bound decision card. Absent =
     *  list-price view (the direct/self-serve path). */
    readonly offer?: {
      readonly kind: "outreach" | "escalation" | "coupon" | "campaign";
      readonly percent: number;
      /** ISO timestamp; null = no deadline (the intro offer). */
      readonly expiresAt: string | null;
      /** The offer's ONE name (offerLabel), translated server-side — both sides of
       *  the pay page print exactly this (Elek L-2). */
      readonly label?: string;
    };
    /** ADR-0112 (amended 2026-09-25): the visitor opted out — the PRICE still
     *  follows the offer (the server charges it), but nothing pushes: no
     *  decision card, no countdown pop-up. */
    readonly offerQuiet?: boolean;
  };
  /**
   * What the buyer is ALREADY committed to at renewal, when their tenant has a
   * running cycle: the anniversary date, the modules they already pay for, and
   * their existing domain fee (ADR-0080 ①).
   *
   * ⛔ Server-sent, not guessed in the browser. The browser used to compute
   * "today + 12 months" and price only the modules on screen; measured
   * 2026-09-13 (Elek FK-005a H-1) that promised 2027. 09. 13. where the
   * confirmation said 2027. 09. 10. The amount had the same hole — the
   * confirmation prices every renewable module, the checkout only the ticked
   * ones. Both halves are answered here now (payment/renewalQuote.ts).
   */
  readonly renewal: RenewalQuote;
  /** §A: the EXACT declaration wording shown at the checkbox = the stamped text. */
  readonly photoRightsText: string;
  /** Checkout billing step (0029) — WHO is buying, collected before payment. */
  readonly billing: {
    /** Lead-derived prefill: the buyer confirms, rather than types, their data. */
    readonly prefill: BillingPrefill;
    /** Selectable countries (HU first, then the EU member states). */
    readonly countries: readonly { readonly code: string; readonly label: string }[];
    /**
     * NEMZETKÖZI C: the countries whose business buyer may order with a NATIONAL tax id instead
     * of an EU VAT number — country → { check, example } from the legal schema (LEGAL_LOCAL
     * taxIdCheck), so the form and billing/buyer.ts cannot disagree on which countries.
     */
    readonly nationalIds: Readonly<Record<string, { readonly check: string; readonly example: string }>>;
    /**
     * Public ÁSZF URL, or null while the document does not exist. Null hides the
     * acceptance row entirely — a tick-box pointing at a missing document is
     * worse than none (see config.termsUrl).
     */
    readonly termsUrl: string | null;
    /** EXACT wordings shown = the wordings stamped onto the order (§H.22). */
    readonly termsText: string;
    readonly withdrawalText: string;
    /** ADR-0088 ⑨: recurring-card mandate wording (stamped verbatim at order). */
    readonly recurringText: string;
    /**
     * Short, complete-sentence summaries rendered as the visible consent rows.
     * The full texts above open in place behind "Teljes szöveg" and stay what we
     * stamp — measured defect: the full withdrawal notice ended MID-SENTENCE at
     * the panel's bottom edge and pushed the pay button off screen.
     */
    readonly withdrawalShort: string;
    readonly recurringShort: string;
    /** VAT status sentence shown next to the total (ADR-0098: AAM today). */
    readonly vatNote: string;
    /** Swapped in when a foreign business buyer supplies an EU VAT number. */
    readonly vatNoteReverse: string;
  };
  /** Tracked-outreach instrumentation (/p/<token>, PILOT.md §3); absent on the
   *  operator-facing /configure route (no prospect → nothing to measure). */
  readonly track?: {
    readonly url: string;
    /** ADR-0291: the page records its own visit here (first human sign or 5 s visible). */
    readonly viewUrl: string;
    /** ADR-0322 ④/B: the micro-survey answer endpoint (/p/<token>/feedback). */
    readonly feedbackUrl?: string;
  };
  /** ADR-0407 (Próba riport): the trial continuation's own beacon (/p/<token>/trial-event) —
   *  the order's opening and the checkout steps; `from` = where „Megrendelem" was pressed. */
  readonly trialTrack?: { readonly url: string; readonly from: "admin" | "level" | null };
  /** Domain step (ADR-0020): platform subdomain default + custom-domain upsell. */
  readonly domain: {
    /** The default host under the platform domain (e.g. "sissi.citoviso.com"). */
    readonly sub: string;
    /** The default subdomain LABEL (before the dot) — prefill for the free-choice input. */
    readonly subLabel: string;
    /** The platform suffix shown after the editable label (".citoviso.com"). */
    readonly subBase: string;
    /** Endpoint checking a chosen subdomain label's availability (ADR-0032). */
    readonly subCheckUrl: string;
    /** Server endpoint returning custom-domain suggestions with availability. */
    readonly suggestUrl: string;
    /** Endpoint checking a domain the buyer TYPED (none of the suggestions fit). */
    readonly checkUrl: string;
    /** ADR-0608: recognising the buyer's EXISTING domain (who keeps it, mail, old site). */
    readonly ownCheckUrl: string;
    /** ADR-0608: the market offers the third option („átkötném”), free and without commitment. */
    readonly ownOffered: boolean;
    /** ADR-0109 ①: MONTHLY price of a custom domain through us (operator-set). */
    readonly customMonthly: number;
    /** Minimum subscription commitment (months) with a custom domain. */
    readonly minCommitmentMonths: number;
    readonly buyoutPrice: number;
    /** ADR-0109 ②/⑧: minimum monthly package LIST total that ALLOWS a custom
     *  domain. Below it the option is not offered — the client shows the
     *  invitation card instead (frozen plan: design-refs/configurator/domain-monthly). */
    readonly minPackageMonthly: number;
    /** ADR-0360 ③: offered endings + their monthly fee outside a package. */
    readonly tlds: readonly { readonly tld: string; readonly monthly: number; readonly freeInPackage: boolean }[];
    /** ADR-0360 ②: modules a selection must cover for the domain to be package content. */
    readonly pkgModules: readonly string[] | null;
    /** A concrete example name for the invitation card, derived from the SAME
     *  label the subdomain uses. It illustrates the idea; availability is only
     *  ever claimed by the checked suggestion list (§B.17). */
    readonly exampleName: string;
  };
  /**
   * ⛔ The page's call-to-action in BOTH states (owner ruling 2026-08-25).
   *
   * The booking section already disappeared with the module, but the CALLING
   * surfaces did not: the hero band and the nav still said "Foglalás / Szabad
   * időpontok megtekintése" in a package that does not include booking. Promising
   * a feature the buyer is not paying for is not a display bug, it is a con —
   * so the client switches these strings with the module.
   */
  readonly cta: {
    readonly booking: { readonly title: string; readonly button: string; readonly href: string };
    readonly enquiry: { readonly title: string; readonly button: string; readonly href: string };
  };
  /**
   * ADR-0342: the card-less free trial's entry (the „{n} nap ingyen” pill + its form,
   * frozen plan assets/design-refs/prospect-page/proba-gomb/). Present ONLY when the
   * trial is switched on AND this lead never had one — absent = the page is exactly
   * what it was before the trial existed (README 5).
   */
  readonly trial?: TrialEntry;
  /**
   * The trialist's own checkout (/p/<t>/folytatas, ADR-0344): the site is already theirs
   * and they came here to pay, so the browse header's "Ez az Ön leendő weboldala … Most
   * nem fizet semmit" is false for them (Elek, 2026-10-09). Absent = the prospect page.
   * proba-C (design-refs/console/proba-c, approved 2026-10-10): the trial's dates, so the
   * page states the ONE deadline, the paid period's real start (the day after the trial,
   * subscription.ts) and that a lapsed trial pays the list price.
   */
  readonly continuation?: ContinuationInfo;
  readonly ask?: AskEntry;
  /** ADR-0605: the „Mit kap?” offer video (cold lead page only). */
  readonly offerVideo?: OfferVideoEntry;
  /** p-lap-vegleges: the link's plans (multi-plan cold lead page only) — see PlansEntry. */
  readonly plans?: PlansEntry;
  readonly presets: { readonly id: string; readonly label: string; readonly note: string; readonly modules: string[] }[];
  readonly modules: {
    readonly id: string;
    /** Prospect-facing plain label (owner language, no jargon). */
    readonly label: string;
    /** Prospect-facing one-line description (info icon in the panel). */
    readonly desc: string;
    /** "What comes with it" line under the name while on (ADR-0361); tags = portal names. */
    readonly incl?: { readonly label: string; readonly tags: readonly string[] };
    readonly group: string;
    readonly present: boolean;
    readonly spine: boolean;
    /** Monthly add-on price (HUF); 0 = included in base. */
    readonly price: number;
    /** Module ids this one replaces when selected (shared slot). */
    readonly supersedes?: string[];
    /**
     * ENFORCED (hard) dependencies of this module, already filtered to the ones
     * that APPLY on the lead side (ADR-0192 ④.1). `why` is the owner-facing
     * sentence from the catalogue — the cart quotes it, never rewrites it.
     * Absent = this module needs nothing.
     */
    readonly requires?: { readonly id: string; readonly why: string }[];
    readonly domType?: string;
    /** Extra `data-cit-module` anchors this module also owns (e.g. reviews has
     *  three page states). Without these the toggle found nothing to move. */
    readonly domTypesAlso?: readonly string[];
  }[];
}

/** ADR-0342: what the trial entry needs on the page (README 1–12). */
export interface TrialEntry {
  readonly enabled: true;
  /** Trial length (getFreeTrialConfig().days) — every „{n}” label reads it. */
  readonly days: number;
  /** The live address the trial runs on — the same host as `domain.sub`. */
  readonly sub: string;
  /** POST endpoint (/p/<token>/trial). */
  readonly url: string;
  /** The privacy notice the ÁSZF tick names (the /p page serves it at /privacy). */
  readonly privacyUrl: string;
  /**
   * ADR-0364 (B1): what the trial gives when it is NOT everything we sell — the configured
   * package's label (null = no tier matches) and the module ids startTrial grants
   * (trial/package.ts), each with its lead-facing name (untranslated; the page tr()s it).
   * Absent = every module, the „minden funkció” line stays true.
   */
  readonly pkg?: {
    readonly label: string | null;
    readonly modules: readonly { readonly id: string; readonly label: string }[];
  };
  /** ADR-0440 ⑦: the one sentence under „Indítsa el” that stands for both ticks (TRIAL_CLICKWRAP_V1,
   *  stamped onto free_trial verbatim) — filled in here, never by the caller. */
  readonly clickwrap?: string;
  /** ADR-0593 (owner 2026-12-08): the lead's letter carried the trial login (username + temporary password) —
   *  the page's trial entries open this login page (username pre-filled) instead of the one-click sheet. */
  readonly loginUrl?: string;
}

/**
 * ADR-0440 (kerdes-inditas, frozen plan assets/design-refs/prospect-page/kerdes-inditas/):
 * the price card + „Kérdése van?” block the /p/<token> page adds after the hero. Present only
 * on a cold-outreach lead page (never on the operator preview, an owned lead or /folytatas).
 * Every answer the block shows is built ON THE PAGE from this and the pricing manifest — no
 * LLM, no API call per visit.
 */
export interface AskEntry {
  /** POST endpoint of the free-question field (/p/<token>/ask, + ?sajat=1 on the own view). */
  readonly url: string;
  /** The service provider the „Kik Önök?” answer names (config.legalEntity — never the phone, owner 2026-11-12). */
  readonly company: { readonly name: string; readonly address: string; readonly regNumber: string; readonly taxNumber: string; readonly email: string } | null;
  /** The one-click start's prefill: who the notifications go to (editable on the sheet). */
  readonly contact: { readonly name: string; readonly phone: string; readonly email: string };
}

/**
 * p-lap-vegleges (ADR-0453, frozen plan assets/design-refs/prospect-page/p-lap-vegleges/): the
 * plans of a MULTI-plan tracked link, for the preview cards (end block, launch sheet, order
 * panel). The page posts the PICKED plan's number with the trial / order (`plan`); the server
 * re-resolves it against listProspectPlans — nothing here is trusted.
 */
export interface PlansEntry {
  /** The plan on screen (1-based). */
  readonly current: number;
  /** The session-storage key of the pick (the link's token: one pick per link). */
  readonly key: string;
  /** Every plan of the link, in display order: its number, address (/p/<slug>/<t>/v/<n>) and
   *  cached hero-shot picture (null → the card shows its number; never rendered on request). */
  readonly list: readonly { readonly n: number; readonly href: string; readonly thumb: string | null }[];
  /** All plans are priced in ONE region: the price does not depend on the pick (§B.17 — the
   *  page says „az ár ugyanaz” only when this is true). */
  readonly samePrice: boolean;
}

/** Optional overrides for the tracked-outreach flow (/p/<token>). */
export interface ConfiguratorOpts {
  /**
   * ORSZÁG-RÉTEG 3/7: the legal pack the checkout's wordings and document links come from —
   * the lodging country's COMPLETE pack. Absent = resolved from the artifact's lead (HU → the
   * Hungarian pack, i.e. exactly the old wordings).
   */
  readonly legalPack?: LegalPack;
  /**
   * ADR-0443: the pricing region of the lead (orderRegion.ts regionForLead) — every amount
   * of the manifest is in its currency's minor unit. Every product caller passes it (the
   * country-layer guard measures that); absent = a guard's HU fixture.
   */
  readonly pricingRegion?: string;
  /** Override the order-submit endpoint (e.g. /p/<token>/request). */
  readonly requestUrl?: string;
  /**
   * ADR-0330: the lead's preview subdomain label (lead.preview_label) — the address the
   * outreach link already showed them, so it is the default they keep. Absent → derived
   * from the name, as before.
   */
  readonly subLabel?: string | null;
  /** Event-beacon config; present only on the tracked prospect route. */
  readonly track?: {
    readonly url: string;
    /** ADR-0291: the page records its own visit here (first human sign or 5 s visible). */
    readonly viewUrl: string;
    /** ADR-0322 ④/B: the micro-survey answer endpoint (/p/<token>/feedback). */
    readonly feedbackUrl?: string;
  };
  /** ADR-0407 (Próba riport): the trial continuation's own beacon (/p/<token>/trial-event) —
   *  the order's opening and the checkout steps; `from` = where „Megrendelem" was pressed. */
  readonly trialTrack?: { readonly url: string; readonly from: "admin" | "level" | null };
  /** ADR-0036: buyer language for the configurator UI; absent/hu → empty i18n map. */
  readonly lang?: string;
  /**
   * Best-effort billing prefill from the lead (0029). The buyer CONFIRMS these
   * rather than typing them, which is what keeps a mandatory checkout step from
   * costing conversions. Being wrong here is harmless — a human corrects it
   * before paying; that is precisely why the same guessy address split must NOT
   * be used as the invoice source of truth.
   */
  readonly billingPrefill?: BillingPrefill;
  /** ADR-0088: the prospect's resolved best offer — the SAME one the order
   *  route charges (bestActiveOfferForProspect), on both /p/ branches. */
  readonly offer?: {
    readonly kind: "outreach" | "escalation" | "coupon" | "campaign";
    readonly percent: number;
    readonly expiresAt: string | null;
    readonly label?: string;
  };
  /** ADR-0112: opted-out visitor — show the offer's price, never its push card. */
  readonly offerQuiet?: boolean;
  /**
   * The LEAD this checkout runs against. Used for ONE thing: resolving whether
   * the buyer's tenant already has a cycle this purchase joins (ADR-0080 ①), so
   * the promised renewal date and amount match the confirmation. Absent on the
   * operator preview — then the quote is the first-purchase one.
   */
  readonly renewalLeadId?: string | null;
  /**
   * ADR-0342: the free-trial entry. The CALLER decides (trial switched on, lead never
   * had a trial, not owned) — the manifest only carries it. `sub` is filled in here, from
   * the same label the domain step uses, so the two can never name different hosts.
   */
  readonly trial?: Omit<TrialEntry, "sub">;
  /** The trialist's continue-and-pay checkout (/p/<t>/folytatas) — see the manifest field. */
  readonly continuation?: ContinuationInfo;
  /** ADR-0440: the price card + questions block (cold lead page only). */
  readonly ask?: AskEntry;
  /** ADR-0605: the „Mit kap?” offer video (cold lead page only). */
  readonly offerVideo?: OfferVideoEntry;
  /** p-lap-vegleges: the link's plans (only with ≥ 2 plans). */
  readonly plans?: PlansEntry;
}

/** The trialist's checkout facts (proba-C). Calendar days are Budapest ISO days. */
export interface ContinuationInfo {
  /** No live trial discount: the trial ended (or its offer is gone) → list price. */
  readonly lapsed: boolean;
  /** The trial's last day — the discount's deadline. */
  readonly trialEndIso: string;
  /** The first day of the paid period when bought during the trial (trialEnd + 1). */
  readonly paidStartIso: string;
  /** Free days still ahead (kept: the paid period starts after them). */
  readonly freeDaysLeft: number;
  /** The trial had a discount at all (a lapsed page may say it ended with the trial). */
  readonly hadOffer: boolean;
  /** K1 (Elek 10-11): the tier the trial ran on — the page preselects it (null = none matches). */
  readonly preset?: string | null;
  /** ADR-0515 §7: modules the trialist picked in the admin on top of the package — ticked too. */
  readonly extra?: readonly string[];
}

/** Lead-derived checkout prefill — every field optional and unverified. */
export interface BillingPrefill {
  readonly name?: string;
  readonly zip?: string;
  readonly city?: string;
  readonly address?: string;
  readonly email?: string;
  /** ISO 3166-1 alpha-2; defaults to HU when the lead has no country facet. */
  readonly country?: string;
}

/** Build the module manifest the client renders: present (anchored) vs sample.
 *  Async: refreshes the operator-set pricing snapshot so the prospect always sees
 *  the current prices (the owner may have just edited them on /pricing). */
/** ADR-0563: the offer's partner-proof text for the manifest; a failed read prints nothing. */
async function offerProof(lang: string | undefined): Promise<{ proof?: string }> {
  try {
    const text = partnerProofSentences(lang ?? "hu", await cachedPartnerProof());
    return text ? { proof: text } : {};
  } catch {
    return {};
  }
}

export async function buildManifest(
  html: string,
  artifactId: string,
  leadName: string,
  opts: ConfiguratorOpts = {},
): Promise<ConfiguratorManifest> {
  await loadPricing();
  // ORSZÁG-RÉTEG 3/7: every legal wording below comes from the lodging country's pack (the
  // Hungarian pack = the old constants verbatim); our document links carry `?c=<CC>` for it.
  const lp = opts.legalPack ?? homeLegalPack();
  const syncPortals = calendarSyncPortals(lp.country);
  const withC = (u: string | null): string | null => (u && !lp.home ? `${u}${u.includes("?") ? "&" : "?"}c=${lp.country}` : u);
  // Guard fixtures render without a lead; every product caller passes the lead's region.
  const region = opts.pricingRegion ?? HU_PRICING_REGION;
  assertRegionPriceable(region);
  const disabledSales = await getDisabledModules();
  const present = new Set(detectPresentModules(html));
  // The offered set is computed ONCE and shared with the renewal quote below —
  // the quote has to know what the client can price itself in order to sum the
  // rest, and a second filter here would be a second truth.
  // ⛔ `retired` = LEVÉVE A POLCRÓL (src/modules.ts): a leadnek mutatott kínálatból is
  // ki kell esnie, különben a konfigurátor olyan modult árazna és jelölne mintával,
  // aminek nincs felülete — pontosan azt a néma ígéretet, amit a levétel megszüntet.
  // ⛔ ADR-0192: a disabled module also takes DOWN everything that hard-requires it.
  // Measured leak: with `rooms` off the shelf the offer still listed `pricing` and
  // `booking` — a calendar whose price table cannot be bought.
  const offeredIds = offeredModuleIds(disabledSales);
  const offered = MODULE_CATALOG.filter((m) => offeredIds.has(m.id));
  const renewal = await renewalQuoteForLead(
    opts.renewalLeadId ?? null,
    offered.map((m) => m.id),
  );
  const subHost = opts.subLabel ? `${opts.subLabel}.citoviso.com` : subdomainHost(leadName);
  return {
    artifactId,
    renewal,
    requestUrl: opts.requestUrl ?? `/configure/${artifactId}/request`,
    ...(opts.track ? { track: opts.track } : {}),
    ...(opts.trialTrack ? { trialTrack: opts.trialTrack } : {}),
    groups: GROUP_LABELS,
    i18n: await packForClientAsync(opts.lang),
    pricing: {
      base: getBaseMonthly(region),
      annualFreeMonths: getAnnualFreeMonths(region),
      // ⛔ The ISO CODE, not the sign. This sent the literal "Ft", which the
      // client glued onto every amount — so an EUR-region buyer would have been
      // charged in € and read "Ft" on the page they pay from (measured 2026-09-14).
      currency: getCurrency(region),
      ...(opts.offer ? { offer: opts.offer } : {}),
      ...(opts.offer && opts.offerQuiet ? { offerQuiet: true } : {}),
    },
    /**
     * WHAT the buyer is buying — the pay step names it (approved contract:
     * `assets/design-refs/configurator/checkout-item-block/`).
     *
     * ⛔ Until this slice the manifest did not carry the lead's name AT ALL, so
     * the runtime could not have named the purchase even in principle. Measured
     * 2026-09-14 on the rendered panel: the whole billing step read
     * `mentionsSiteName: false` — we asked for a card number on a screen that
     * never said whose website it was for.
     *
     * Same `leadName` the subdomain suggestion derives from: there cannot be two
     * different "this is your place" in one purchase flow.
     */
    product: { name: leadName },
    ...(await offerProof(opts.lang)),
    // §A single-source: the checkbox label IS the stamped wording (guard finding —
    // the recorded acceptance must equal what the prospect actually saw).
    photoRightsText: lp.t(PHOTO_RIGHTS_DECLARATION_V1),
    billing: {
      prefill: opts.billingPrefill ?? {},
      countries: BILLING_COUNTRIES,
      nationalIds: Object.fromEntries(
        Object.entries(LEGAL_LOCAL).flatMap(([cc, l]) =>
          l.taxIdCheck ? [[cc, { check: l.taxIdCheck, example: NATIONAL_ID_EXAMPLE[l.taxIdCheck] }]] : [],
        ),
      ),
      termsUrl: withC(config.termsUrl || null),
      // Same single-source rule as §A above: what they read is what we stamp.
      termsText: lp.t(TERMS_ACCEPTANCE_V1),
      withdrawalText: lp.t(WITHDRAWAL_WAIVER_V1),
      // ADR-0088 ⑨: the mandate wording the buyer ticks IS the wording stamped
      // on the order (single source, same rule as §A/ÁSZF/withdrawal).
      recurringText: lp.t(RECURRING_MANDATE_V1),
      // Visible row labels; the full texts above open in place behind them and
      // remain what we stamp (checkout-fullscreen contract ⑧).
      withdrawalShort: lp.t(WITHDRAWAL_WAIVER_SHORT_V1),
      recurringShort: lp.t(RECURRING_MANDATE_SHORT_V1),
      // ADR-0098: the seller is AAM, so the displayed price carries no VAT. Sent
      // as TEXT rather than hardcoded in the runtime: when the company leaves AAM
      // this line must change with the invoice, not be hunted down in a JS file.
      vatNote: lp.t(VAT_NOTE_AAM),
      vatNoteReverse: lp.t(VAT_NOTE_REVERSE_CHARGE),
    },
    domain: {
      sub: subHost,
      // ADR-0032: the buyer may freely CHOOSE the subdomain label; these feed the input + check.
      subLabel: opts.subLabel || subdomainHost(leadName).split(".")[0]!,
      subBase: ".citoviso.com",
      subCheckUrl: `/configure/${artifactId}/subdomain`,
      suggestUrl: `/configure/${artifactId}/domains`,
      checkUrl: `/configure/${artifactId}/domain-check`,
      ownCheckUrl: `/configure/${artifactId}/own-domain-check`,
      ownOffered: getOwnDomainOffered(region),
      customMonthly: getCustomDomainMonthly(region),
      // ADR-0093: operator-set commitment (pricing_config), no longer a constant.
      minCommitmentMonths: getDomainMinCommitmentMonths(region),
      // ADR-0395: the „Feltételek” popup names the buyout price the commitment binds to.
      buyoutPrice: getDomainBuyoutPrice(region),
      // ADR-0093 free-domain rule: the client resolves the fee against the LIVE
      // module selection (the threshold crossing must move with the toggles).
      minPackageMonthly: getDomainMinPackageMonthly(region),
      // ADR-0360 ③: the endings a buyer may pick, with their fee outside a package.
      tlds: offeredTlds(region).map((t) => ({ tld: t.tld, monthly: t.monthlyFee, freeInPackage: t.freeInPackage })),
      // ADR-0360 ②: the modules a selection must cover for the domain to be package content
      // (the lowest domain-carrying tier, minus the spine and what is off sale); null = the
      // market does not offer the domain as package content.
      pkgModules: ((): string[] | null => {
        const a = getPackageAssignment();
        const t = domainTier(a);
        if (!getDomainFreeInPackage(region) || !t) return null;
        return tierModules(a, t).filter((id) => !disabledSales.has(id) && !MODULE_CATALOG.find((m) => m.id === id)?.spine);
      })(),
      // The region's own first ending (HR: .com from the country row's pricing region); HU: .hu as always.
      exampleName: `${subdomainHost(leadName).split(".")[0]!}${primaryTld(region)?.tld ?? ".hu"}`,
    },
    ...(opts.trial
      ? { trial: { ...opts.trial, privacyUrl: withC(opts.trial.privacyUrl) ?? opts.trial.privacyUrl, sub: subHost, clickwrap: lp.t(TRIAL_CLICKWRAP_V1) } }
      : {}),
    ...(opts.ask ? { ask: opts.ask } : {}),
    ...(opts.ask && opts.offerVideo ? { offerVideo: opts.offerVideo } : {}),
    ...(opts.plans && opts.plans.list.length >= 2 ? { plans: opts.plans } : {}),
    ...(opts.continuation ? { continuation: opts.continuation } : {}),
    // In the page's language (HR dev-próba 2026-11-25: „FOGLALÁSI IGÉNY / ÉRDEKLŐDÉS KÜLDÉSE”
    // on a Croatian owner's order preview). The pack is loaded by packForClientAsync above.
    cta: {
      booking: {
        title: T(opts.lang, "Foglalás"),
        button: T(opts.lang, "Szabad időpontok megtekintése"),
        href: "#cit-booking",
      },
      enquiry: {
        title: T(opts.lang, "Foglalási igény"),
        button: T(opts.lang, "Érdeklődés küldése"),
        href: "#cit-enquiry",
      },
    },
    // ADR-0360 ①: the operator-set composition, not the code seed. A preset must not
    // tick a module the list below no longer offers — and not one whose hard requirement
    // fell off the shelf with it (ADR-0192). ONE computation with the cold letter's
    // „…-tól” price (src/packageOffer.ts), so the two cannot disagree.
    presets: offeredPackagesFrom(disabledSales, region).map((p) => ({
      id: p.id,
      label: p.label,
      note: p.note,
      modules: p.modules,
    })),
    // NB: the prospect sees `publicLabel` (plain), never the operator jargon label.
    // Tenant-only/one-time modules (ADR-0063) are not offered here: the purchase
    // needs a provisioned site with saved content, which a prospect has none of.
    // Module-sales switch (owner decree 2026-09-06): a disabled module is not
    // offered at all — except the SPINE, which is never disableable.
    modules: offered.map((m) => ({
      id: m.id,
      label: m.publicLabel,
      // 3/10 (Elek HR): the calendar-sync portals are the lodging country's (country.ts
      // calendarSyncPortals) — no Szállás.hu for a Croatian buyer; HU unchanged.
      desc: m.id === "booking" && !syncPortals.includes("Szállás.hu") ? BOOKING_DESC_NO_LOCAL_PORTAL : m.publicDesc, // i18n-exempt: portal brand name
      ...(m.publicIncl
        ? { incl: { label: m.publicIncl.label, tags: m.id === "booking" ? m.publicIncl.tags.filter((t) => syncPortals.includes(t)) : [...m.publicIncl.tags] } }
        : {}),
      group: m.group,
      present: present.has(m.id),
      spine: !!m.spine,
      price: getModulePrice(m.id, region),
      // Ids this module replaces: the client greys them out and drops them from the
      // total, so a prospect is never charged for two things that share one slot
      // ("ha van foglalás, akkor nincs érdeklődés").
      ...(m.supersedes ? { supersedes: [...m.supersedes] } : {}),
      // ADR-0192 ④.1: the module's ENFORCED (hard) requirements, each with the
      // owner-facing sentence straight from the catalogue. The cart ticks them and
      // QUOTES this — it never composes its own explanation, because the same
      // sentence has to appear on six screens (feedback_one_rule_two_copies).
      //
      // ⛔ The context is deliberately EMPTY, i.e. multiUnit = "unknown", so the
      // conditional edge (pricing → rooms) STANDS on the lead side. Measured
      // (ADR-0192 ④.4): 33 mock artifacts, 0 with a real room list — a prospect
      // has no `site_unit` row at all, so the condition is unevaluable here, and
      // the mock itself SHOWS three room cards. Reading "unknown" as "no" would
      // contradict the screen the buyer is looking at.
      //
      // ⚠️ Every id here is guaranteed to BE in `offered`: `offeredModuleIds` is
      // closed under hard requirements, so a module whose requirement fell off the
      // shelf fell with it. The guard asserts that closure rather than trusting it.
      ...(() => {
        const reqs = applicableRequirements(m.id)
          .filter((r) => r.strength === "hard")
          .map((r) => ({ id: r.id, why: r.why }));
        return reqs.length ? { requires: reqs } : {};
      })(),
      ...(m.domType ? { domType: m.domType } : {}),
      ...(m.domTypesAlso ? { domTypesAlso: [...m.domTypesAlso] } : {}),
    })),
  };
}

/**
 * Inject the prospect configurator (manifest + inline CSS/JS) before </body>.
 * Idempotent. The manifest is a JSON script tag the client runtime reads.
 */
export async function injectConfigurator(
  html: string,
  artifactId: string,
  leadName: string,
  opts: ConfiguratorOpts = {},
): Promise<string> {
  if (html.includes("data-cit-configurator")) return html; // already injected
  // Elek 2026-10-11 K4: the stored mock carries the runtime of its send day — the lead
  // sees today's (the portal-sync band, the „a portálon foglalták” nights). The stored
  // file stays as it is; the swap happens here, at serve time, like the overlay itself.
  if (html.includes("data-cit-runtime")) html = await injectRuntime(html);
  // ORSZÁG-RÉTEG 3/7: the lodging country's legal pack. ⛔ A non-HU country without a complete
  // pack gets NO configurator (the market gate — regionForArtifactOrNull — already holds it).
  const legalPack = opts.legalPack ?? (await legalPackForArtifact(artifactId));
  if (!legalPack) throw new Error(`[legal-pack] konfigurátor ${artifactId}: a lead országának jogi csomagja nem teljes`);
  const manifest = await buildManifest(html, artifactId, leadName, { ...opts, legalPack });
  const manifestTag =
    `<script type="application/json" data-cit-configurator>` +
    jsonForScript(manifest) +
    `</script>\n`;
  const block = manifestTag + (await phoneScriptForArtifact(artifactId)) + (await testChargeScriptForArtifact(artifactId)) + (await configuratorBlock());
  if (/<\/body>/i.test(html)) return html.replace(/<\/body>/i, () => `${block}</body>`);
  return html + "\n" + block; // no </body> — append as a safe fallback
}

/**
 * NEMZETKÖZI C: the trial form's phone rule in the LEAD's country (a Croatian „091 234 5678”
 * was refused on the page before the server ever saw it). The browser twin of the server's
 * normalizePhoneIn / prettyPhoneIn (phoneCountry.ts phoneRulesJs) and the country's sample
 * number for the placeholder and the error. Hungarian plan / no row → nothing: the page keeps
 * the Hungarian rule of the cached block.
 */
/**
 * ADR-0498 (owner 2026-11-27, twice „nem 0,1 EUR”): a "[TESZT]" lead's order page names the amount the
 * card is REALLY charged (the provider minimum, testCharge.ts) next to the list price. A real lead gets
 * nothing here — its page stays byte-identical.
 */
async function testChargeScriptForArtifact(artifactId: string): Promise<string> {
  const { db } = await import("../db/client.js");
  const row = await db
    .selectFrom("mock_artifact")
    .innerJoin("lead", "lead.id", "mock_artifact.lead_id")
    .select("lead.name as name")
    .where("mock_artifact.id", "=", artifactId)
    .executeTakeFirst();
  const map = (await import("../payment/testCharge.js")).testChargeMap(row?.name ?? null);
  return map ? `<script data-cit-test-charge>window.CIT_TEST_CHARGE=${jsonForScript(map)};</script>\n` : "";
}

async function phoneScriptForArtifact(artifactId: string): Promise<string> {
  const { db } = await import("../db/client.js");
  const a = await db.selectFrom("mock_artifact").select("lead_id").where("id", "=", artifactId).executeTakeFirst();
  if (!a) return "";
  const { countryConfig, countryOfLead } = await import("../country.js");
  const row = await countryConfig(await countryOfLead(a.lead_id));
  if (!row || row.phonePlan === "hu") return "";
  const { phoneExampleIn, phoneRulesJs } = await import("../text/phoneCountry.js");
  const rules = phoneRulesJs(row);
  return (
    `<script data-cit-phone-rules>` +
    `window.CIT_PHONE_NORM=(function(){${rules};return norm;})();` +
    `window.CIT_PHONE_PRETTY=(function(){${rules};return pretty;})();` +
    `window.CIT_PHONE_EXAMPLE=${jsonForScript(phoneExampleIn(row))};` +
    // ADR-0498: an e-mail-only country never gets an SMS — the number is optional, and no SMS is promised.
    ((await import("../trial/start.js")).trialPhoneRequired(row) ? "" : `window.CIT_TRIAL_PHONE_OPTIONAL=true;`) +
    `</script>\n`
  );
}

/** ORSZÁG-RÉTEG 3/7: the legal pack of an artifact's lodging (HU / unknown → the Hungarian pack). */
async function legalPackForArtifact(artifactId: string): Promise<LegalPack | null> {
  const { db } = await import("../db/client.js");
  const a = await db.selectFrom("mock_artifact").select("lead_id").where("id", "=", artifactId).executeTakeFirst();
  if (!a) return homeLegalPack();
  const { countryOfLead } = await import("../country.js");
  const cc = await countryOfLead(a.lead_id);
  if (!cc || cc === "HU") return homeLegalPack();
  return (await import("../legalPackCountry.js")).countryLegalPack(cc);
}
