// Payment service (Slice 2) — orchestrates the pilot pay-link loop, gateway-agnostic:
//   requestPayment  → create a 'pending' payment + a gateway pay-link
//   handleWebhook   → gateway confirms → 'paid' → ACTIVATE (site live), or 'failed'
//   deactivate      → non-pay / cancel → site 'suspended'
//
// Activation reuses convertLead (tenant + entitlements + provisioned site snapshot)
// then flips the site to 'live'. NB: 'live' is the state-machine go-live; the actual
// public hosting (custom domain + TLS) is the deferred hosting slice — here it means
// the DB state + the existing /site/<token> snapshot. Idempotent on the gateway ref.

import { budapestIsoDay } from "../text/budapestTime.js";
import { sql } from "kysely";
import { db, pool } from "../db/client.js";
import { isMarketApproved, normalizeCountryCode } from "../markets.js";
import { allCountriesSync, countryConfigSync } from "../country.js";
import { T, langForLead, langForTenant, prepareMailLang } from "../i18n/mail.js";
import { collectFallbacks } from "../i18n/packs.js";
import { providerAccepts, providerLocale, walletGap } from "./providers.js";
import { isOssCountedSale, isTaxableBuyerCountry, ossStatus } from "../billing/taxCounters.js";
import { mnbRate } from "../billing/fxRate.js";
import { currencySign, formatMinor } from "../text/money.js";
import { convertLead } from "../conversion/provision.js";
import { ownedBlocksInitialPurchase, preTrialOrderOfContinuableTrial } from "../conversion/owned.js";
import { rerenderTenantSnapshot } from "../tenant/editor.js";
import { issueTenantLogin } from "../tenant/credentials.js";
import { ownerDomainState, sendActivationMail } from "./activationMail.js";
import type { OwnerDomainView } from "../email/activationEmail.js";
import { tenantSiteUrl } from "../domains.js";
import { config } from "../config.js";
import { getInvoiceProvider } from "../invoicing/index.js";
import { upsertPartnerFromOrder } from "../billing/partner.js";
import { activateUpsell, undeliveredUpsellModules } from "../tenant/moduleUpsell.js";
import { alertUndeliveredUpsell } from "../console/payLinkAlert.js";
import { syncEntitlementsToPaid } from "../tenant/paidEntitlements.js";
import {
  provisionOrderDomain,
  runDomainProvisioning,
  startOrderDomainProvisioning,
} from "../domains/provisionDomain.js";
import { deliverInvoiceEmail, deliverPaymentReceiptEmail } from "../billing/invoiceDelivery.js";
import { alertHouse, alertInvoiceFailure, INVOICE_AUTO_RETRY_LIMIT } from "../console/houseAlert.js";
import { alertPaymentSucceeded } from "../console/paymentAlert.js";
import { mirrorInvoicesForPayment } from "../billing/invoiceMirror.js";
import { publicPaymentRef } from "./publicRef.js";
import { markMultilangPaid } from "../tenant/multilangOrder.js";
import { runMultilangGeneration } from "../tenant/multilangGenerate.js";
import { computeAnnual, computeMonthly, getModulePrice, loadPricing } from "../pricing.js";
import { MODULE_CATALOG } from "../modules.js";
import { getGateway } from "./index.js";
import { MockGateway } from "./mock.js";
import { domainFeeForRenewal, renewableModuleIds } from "./billing.js";
import { applyRenewalPaid, ensureSubscriptionForOrder, nextChargeDate } from "./subscription.js";
import { grantNewSubscriberCouponForOrder, offerLabel, redeemOfferForOrder, type ActiveOffer, type OfferNameKind } from "./offers.js";
import { isTrialOffer } from "../trial/offer.js";
import { startSiteShot } from "./siteShot.js";

export interface RequestPaymentResult {
  readonly paymentId: string;
  readonly payUrl: string;
  readonly gatewayRef: string;
}

/**
 * ADR-0226 + ADR-0228: the amount a card-verification payment takes and refunds at once.
 * ⚠️ A Barion "Reservation" paid by BANK CARD is a real charge held in OUR wallet, and
 * FinishReservation(0) is a REFUND to the card (docs: up to 30 days, bank-dependent) —
 * NOT a hold release (measured in the sandbox 2026-09-24: CardPayment + RefundToBankCard).
 * Owner ruling: keep the mechanism, keep the amount small (10 Ft, sandbox-proven end to
 * end incl. the MIT charge on the token). Every sentence about it derives from this.
 */
export const CARD_VERIFY_AMOUNT_HUF = 10;

/**
 * The provider behind a gateway adapter name: the live adapter IS the provider ("barion");
 * the dev/test "mock" stands in for the provider the country names, so the same currency
 * rule runs locally as in production.
 */
function providerOfGateway(gatewayName: string): string {
  return gatewayName === "mock" ? "barion" : gatewayName;
}

/** The buyer's language for the pay page: the tenant's (follow-up orders) or the lead's. */
async function buyerLangOfOrder(orderIntentId: string): Promise<string> {
  const r = await db
    .selectFrom("order_intent")
    .innerJoin("prospect", "prospect.id", "order_intent.prospect_id")
    .select(["order_intent.tenant_id as tenantId", "prospect.lead_id as leadId"])
    .where("order_intent.id", "=", orderIntentId)
    .executeTakeFirst();
  if (r?.tenantId) return langForTenant(r.tenantId);
  if (r?.leadId) return langForLead(r.leadId);
  return "en";
}

/**
 * ORSZÁG-RÉTEG 3/6: the BUYER's language for the pages a payment ends on (/pay/go, /pay/done,
 * the mock gateway) — those are the buyer's pages, not the operator's, so they must not render in
 * the console operator's language (until 2026-11-17 a Czech buyer landed on a Hungarian
 * „Köszönjük”). Keyed on the payment's id or its gateway reference; null = no such payment / no
 * order behind it (the caller keeps the page as it was), or a lead whose country has no language.
 */
export async function buyerLangOfPayment(key: { readonly id?: string; readonly gatewayRef?: string }): Promise<string | null> {
  if (!key.id && !key.gatewayRef) return null;
  let q = db.selectFrom("payment").select(["order_intent_id as orderIntentId"]);
  q = key.id ? q.where("id", "=", key.id) : q.where("gateway_ref", "=", key.gatewayRef!);
  const row = await q.executeTakeFirst().catch(() => undefined);
  if (!row?.orderIntentId) return null;
  try {
    return await buyerLangOfOrder(row.orderIntentId);
  } catch (err) {
    console.error(`[pay] a vevő nyelve nem állapítható meg (${key.id ?? key.gatewayRef}): ${(err as Error).message}`); // i18n-exempt: operator log
    return null;
  }
}

/**
 * ADR-0443: why this order cannot be charged in its currency (null = it can). Two facts:
 * (1) the provider of the order's market (country.payment_provider of the region's country)
 * must accept the currency; (2) an EU consumer outside Hungary is an OSS-counted sale —
 * at the 10 000 € threshold new such sales are held back (taxCounters.ts).
 */
async function paymentMoneyBlock(oi: {
  readonly currency: string;
  readonly pricing_region: string;
  readonly buyer_country: string | null;
  readonly buyer_type: string | null;
  readonly vat_treatment: string | null;
}): Promise<string | null> {
  const providers = allCountriesSync().filter((c) => c.pricingRegion === oi.pricing_region).map((c) => c.paymentProvider);
  if (!providers.length) return `a(z) "${oi.pricing_region}" ár-régióhoz nem tartozik ország-sor — nincs fizetési szolgáltató`;
  for (const pv of new Set(providers)) {
    if (!providerAccepts(pv, oi.currency)) {
      return `a(z) ${pv} fizetési szolgáltató nem fogad ${oi.currency} pénznemet (régió: ${oi.pricing_region}) — a piac nem nyitható`;
    }
    // NEMZETKÖZI C: the provider takes the currency, but OUR wallet must hold an account in it
    // (owner 2026-11-22: no euro wallet yet) — no pay-link the gateway would refuse at the end.
    const wallet = walletGap(pv, oi.currency);
    if (wallet) return wallet;
  }
  if (isOssCountedSale(oi)) {
    const oss = await ossStatus();
    if (oss.blocked) return `OSS-küszöb: ${oss.reason} — az újabb EU-s magánszemély-eladás visszatartva (tulaj-döntés: OSS-regisztráció)`;
  }
  return null;
}

/** Számlázz.hu áfakulcs values (docs.szamlazz.hu … settings_and_rules/vat-rates). */
export const VAT_KEY_AAM = "AAM";
export const VAT_KEY_REVERSE_CHARGE = "EUFAD37";

/** Számlázz.hu `szamlaNyelve` values (xmlszamla.xsd szamlaNyelveTipus). */
const SZAMLAZZ_LANGS = new Set(["hu", "en", "de", "it", "ro", "sk", "hr", "fr", "es", "cz", "pl", "bg", "nl", "ru", "si"]);
/** BCP-47 → Számlázz code where they differ (Czech is cz, Slovene si). */
const toSzamlazzLang = (l: string): string => ({ cs: "cz", sl: "si" } as Record<string, string>)[l] ?? l;

/**
 * ADR-0443: the invoice language — the buyer country's layer row (country.invoice_lang), else
 * the order region's country. A code Számlázz.hu does not print falls to English (the guard
 * keeps every row's code printable, so this is the last resort, logged).
 */
export function invoiceLanguageFor(buyerCountry: string | null, pricingRegion: string): string {
  const row = countryConfigSync(buyerCountry) ?? allCountriesSync().find((c) => c.pricingRegion === pricingRegion) ?? null;
  const code = toSzamlazzLang(String(row?.invoiceLang ?? "").toLowerCase());
  if (SZAMLAZZ_LANGS.has(code)) return code;
  console.warn(`[invoice] a(z) "${row?.invoiceLang ?? "—"}" számlanyelvet a Számlázz.hu nem ismeri — angol`); // i18n-exempt: operátori napló
  return "en";
}

/** Create (or reuse a still-pending) pay-link for a submitted order intent.
 *  ADR-0226 `newCard`: an UPSELL the tenant chose to pay "with another card" —
 *  the pay-link then initiates a token, and the card that pays becomes the
 *  stored mandate (the plan-bar promise; without this it would be a lie). */
export async function requestPayment(
  orderIntentId: string,
  opts: { readonly newCard?: boolean } = {},
): Promise<RequestPaymentResult | null> {
  const oi = await db
    .selectFrom("order_intent")
    .select([
      "id", "price", "billing_period", "kind", "buyer_country", "domain_name",
      "currency", "pricing_region", "buyer_type", "vat_treatment", "tenant_id",
    ])
    .where("id", "=", orderIntentId)
    .executeTakeFirst();
  if (!oi || oi.price == null) return null;

  // FULFILLMENT GATE (2026-08-14): only mint a pay-link once the mock is APPROVED.
  // activate() → convertLead() hard-requires an 'approved' artifact; without this
  // guard a buyer could pay (and be invoiced) on a still-'generated' mock, then
  // activation fails silently and they get nothing. No approved mock ⇒ no pay-link:
  // the order stays recorded, the buyer sees "we'll e-mail the pay-link", and the
  // operator re-issues it after approving (idempotent via the pending-reuse path).
  //
  // SCOPE (2026-09-05, Elek FK-005b): the gate guards ONLY orders whose paid-path
  // runs convertLead (initial purchase). A post-activation order (multilang,
  // domain, upsell, renewal) fulfils against the LIVE site; judging it by the
  // prospect's — possibly since-rejected — mock blocked a translation purchase
  // on a live tenant ("payerror" with no real error).
  if (oi.kind === "initial") {
    // ALREADY-A-CUSTOMER GATE (2026-09-20, measured in dev). Re-opening the cold
    // letter after buying served the checkout again and took the money again —
    // for nothing: convertLead is idempotent, the subscription anchor does not
    // move (onConflict doNothing), the login is not re-issued. The buyer got a
    // second charge and a real invoice in exchange for zero new service.
    //
    // ⛔ THE REFUSAL BELONGS HERE, not (only) on the page. The page can be a
    // stale tab and the form can be re-submitted, so a screen that merely hides
    // the button is not a gate. No pay-link ⇒ no charge is possible.
    // A legitimate second purchase (module, translation, domain, renewal) is
    // NOT an `initial` order and never reaches this branch — it is bought from
    // the admin against the live site.
    const lead = await db
      .selectFrom("order_intent")
      .innerJoin("prospect", "prospect.id", "order_intent.prospect_id")
      .select("prospect.lead_id as leadId")
      .where("order_intent.id", "=", orderIntentId)
      .executeTakeFirst();
    // ADR-0344: a trial's first payment is the continuation, not a second purchase.
    const owned = lead ? await ownedBlocksInitialPurchase(lead.leadId) : null;
    if (owned) {
      console.warn(
        `[payment] requestPayment ${orderIntentId} MEGTAGADVA: a lead MÁR VÁSÁROLT ` +
          `(állapot: ${owned.stage}${owned.siteUrl ? `, oldal: ${owned.siteUrl}` : ""}) — ` +
          `initial rendelésre nem adunk pay-linket, mert a második terhelés semmit nem adna hozzá`,
      );
      return null;
    }
    // IT A-04 / B2: an order priced before the trial started carries the intro discount
    // the trial replaced — the continuation is priced at /p/<token>/folytatas instead.
    if (await preTrialOrderOfContinuableTrial(orderIntentId)) {
      console.warn(
        `[payment] requestPayment ${orderIntentId} MEGTAGADVA: a próba ELŐTT árazott rendelés — ` +
          `a próbázó a /folytatas oldalon fizet, a próba-kedvezménnyel (ADR-0354, egy kedvezmény, nem halmozódik)`,
      );
      return null;
    }
    const artifact = await db
      .selectFrom("order_intent")
      .innerJoin("prospect", "prospect.id", "order_intent.prospect_id")
      // tervvaltas A (0137): the gate judges the plan the order BUYS (activation converts it).
      .leftJoin("mock_artifact", (j) =>
        j.on(sql<boolean>`mock_artifact.id = coalesce(order_intent.plan_artifact_id, prospect.mock_artifact_id)`),
      )
      .select("mock_artifact.status as status")
      .where("order_intent.id", "=", orderIntentId)
      .executeTakeFirst();
    if (artifact?.status !== "approved") {
      console.warn(
        `[payment] requestPayment ${orderIntentId} HALASZTVA: a mock artifact nem 'approved' ` +
          `(jelenlegi: ${artifact?.status ?? "nincs"}) — pay-link nem adható ki jóváhagyásig`,
      );
      return null;
    }
  }

  // ADR-0111 MARKET GATE — no pay-link into a market whose legal pack is not approved.
  //
  // Unlike the fulfilment gate above (initial orders only), this one guards every NEW
  // commitment: taking money is the moment we take on a contract under some
  // jurisdiction's consumer law, and an upsell to a foreign tenant is no less binding
  // than the first purchase. The
  // buyer's country is the right key here (the service is performed where the
  // customer is), and an unknown country counts as closed — ADR-0110 would otherwise
  // publish a Hungarian imprint, citing Hungarian statutes, in a foreign company's
  // name.
  // ⚠️ EXCEPT renewals. Closing a market must not make an EXISTING customer unable to
  // pay: their contract was concluded while the market was open, and a revocation
  // works forwards, not backwards (same principle as the ÁSZF's own rule). Blocking a
  // renewal pay-link would push a paying tenant into dunning and then freeze — our
  // decision, their damage. New commitments (initial, module, domain, upsell) are
  // gated; keeping the lights on for someone we already sold to is not.
  if (oi.kind !== "renewal" && !(await isMarketApproved(oi.buyer_country))) {
    console.warn(
      `[payment] requestPayment ${orderIntentId} MEGTAGADVA: a(z) ` +
        `${normalizeCountryCode(oi.buyer_country) ?? "ismeretlen"} piac jogi csomagja nincs ` +
        `jóváhagyva (ADR-0111) — pay-link nem adható ki`,
    );
    return null;
  }

  // ADR-0443 PROVIDER GATE — the order's currency must be one its country's payment
  // provider takes (providers.ts, verified from the provider's documentation). A country
  // whose currency the provider does not accept cannot be charged at all: no pay-link,
  // never a silent switch to another currency (that would be a different price).
  const moneyBlock = await paymentMoneyBlock(oi);
  if (moneyBlock) {
    console.warn(`[payment] requestPayment ${orderIntentId} MEGTAGADVA: ${moneyBlock}`);
    return null;
  }

  const gw = getGateway();

  // Reuse an outstanding pending pay-link (idempotent re-request).
  const existing = await db
    .selectFrom("payment")
    .select(["id", "pay_url", "gateway_ref"])
    .where("order_intent_id", "=", orderIntentId)
    .where("status", "=", "pending")
    .orderBy("created_at", "desc")
    .executeTakeFirst();
  if (existing?.pay_url && existing.gateway_ref) {
    return { paymentId: existing.id, payUrl: existing.pay_url, gatewayRef: existing.gateway_ref };
  }

  // ADR-0080 ④: a SUBSCRIPTION checkout stores a charge token (the payer consents
  // on the gateway's own pay page), so later renewals can charge automatically.
  // One-time purchases (multilang, domain) never initiate one — nothing recurs.
  // ADR-0226: a card_update exists ONLY for the token, and an upsell paid "with
  // another card" initiates too (the new card replaces the mandate). The FACT is
  // written on the payment row — the webhook reads it from there, not from kind.
  const wantsToken =
    oi.kind === "initial" ||
    oi.kind === "renewal" ||
    oi.kind === "card_update" ||
    (oi.kind === "upsell" && !!opts.newCard);
  // A card_update on a gateway that cannot release a hold would CHARGE the
  // verification amount — refuse instead of taking money the page said we would not.
  if (oi.kind === "card_update" && !gw.finishReservation) {
    console.warn(`[payment] card_update ${orderIntentId} MEGTAGADVA: az átjáró (${gw.name}) nem tud zárolást feloldani`);
    return null;
  }

  // ADR-0251: a custom-domain order is a HOLD, captured only once the name is ours.
  // The review screen promises "a name we could not register costs nothing" — on a
  // gateway that cannot release a hold that promise would be false, so refuse.
  const reserve = oi.kind === "domain_upgrade";
  if (reserve && !(gw.captureHold && gw.releaseHold)) {
    console.warn(`[payment] domain_upgrade ${orderIntentId} MEGTAGADVA: az átjáró (${gw.name}) nem tud zárolni/feloldani`);
    return null;
  }

  const payment = await db
    .insertInto("payment")
    .values({
      order_intent_id: orderIntentId,
      amount: oi.price,
      currency: oi.currency,
      period: oi.billing_period,
      gateway: gw.name,
      status: "pending",
      initiates_recurrence: wantsToken,
      reservation: reserve,
    })
    .returning("id")
    .executeTakeFirstOrThrow();

  const base = process.env.PUBLIC_BASE_URL ?? "";
  // NEMZETKÖZI C: the item name / description the gateway shows is in the BUYER's language too
  // (the pay page already is, ADR-0443); Hungarian: the same strings as before.
  const payLang = await prepareMailLang(await buyerLangOfOrder(orderIntentId));
  const link = await gw.createPayLink({
    paymentId: payment.id,
    amount: oi.price,
    currency: oi.currency,
    // ADR-0443: the pay page speaks the BUYER's language.
    locale: providerLocale(providerOfGateway(gw.name), payLang),
    period: oi.billing_period,
    // ADR-0063: a one-time purchase must not read "előfizetés" on the pay screen.
    description:
      oi.kind === "multilang"
        ? T(payLang, "Citoviso többnyelvű honlap — egyszeri generálási díj")
        : oi.kind === "domain_settlement"
          ? T(payLang, "Citoviso lemondás-elszámolás (hűségidő-kötbér és díjak)")
          : oi.kind === "upsell"
            ? T(payLang, "Citoviso modul-bővítés — időarányos első díj")
            : oi.kind === "card_update"
              ? T(payLang, "Citoviso kártya-megerősítés — azonnal visszautalva")
              : oi.kind === "domain_upgrade"
                ? oi.domain_name
                  ? T(payLang, "Citoviso saját webcím ({domain}) — csak sikeres regisztráció után terheljük", { domain: oi.domain_name })
                  : T(payLang, "Citoviso saját webcím — csak sikeres regisztráció után terheljük")
                : oi.billing_period === "annual"
                  ? T(payLang, "Citoviso előfizetés (éves)")
                  : T(payLang, "Citoviso előfizetés (havi)"),
    callbackUrl: `${base}/pay/webhook/${gw.name}`,
    returnUrl: `${base}/pay/done`,
    ...(wantsToken ? { initiateRecurrence: true, recurrenceId: payment.id } : {}),
    ...(oi.kind === "card_update" ? { verification: true } : {}),
    ...(reserve ? { reserve: true } : {}),
  });

  await db
    .updateTable("payment")
    .set({ gateway_ref: link.gatewayRef, pay_url: link.payUrl })
    .where("id", "=", payment.id)
    .execute();

  return { paymentId: payment.id, payUrl: link.payUrl, gatewayRef: link.gatewayRef };
}

/**
 * The pay-link of this tenant's newest still-open UPSELL payment, or null.
 *
 * ⛔ Why the banner reads this from the DB instead of receiving it on the redirect:
 * in production `payUrl` points at the GATEWAY's own domain (barion.ts →
 * `secure.barion.com`), so carrying it in our query string would make the admin an
 * open redirect — anyone could hand the tenant a `/admin?...&payurl=<anywhere>`
 * link. Keyed by tenant, the destination can only ever be a link WE minted for
 * THIS tenant.
 *
 * Only `pending` qualifies: a `failed` row is the declined MIT attempt itself, and
 * a `paid` one has nothing left to collect.
 */
export async function openUpsellPayUrl(tenantId: string): Promise<string | null> {
  const row = await db
    .selectFrom("payment")
    .innerJoin("order_intent", "order_intent.id", "payment.order_intent_id")
    .select(["payment.pay_url as payUrl"])
    .where("order_intent.kind", "=", "upsell")
    .where("order_intent.tenant_id", "=", tenantId)
    .where("payment.status", "=", "pending")
    .orderBy("payment.created_at", "desc")
    .executeTakeFirst();
  return row?.payUrl ?? null;
}

/** Handle a gateway webhook: mark paid/failed, and on paid activate the site. */
export async function handleWebhook(
  params: Record<string, unknown>,
  headers: Record<string, string | string[] | undefined>,
): Promise<{ ok: boolean; activated?: boolean; pending?: boolean; orphan?: boolean; reason?: string }> {
  const gw = getGateway();
  const res = await gw.parseWebhook(params, headers);
  // `reason` feeds the house alert of the 400 branch (ADR-0276) — never shown to the gateway as a promise.
  if (!res) return { ok: false, reason: "a visszahívás nem értelmezhető / nem igazolható a szolgáltatónál" };
  if (res === "pending") {
    // In-flight at the gateway: acknowledge (200) — but ONLY for a payment we
    // actually issued. An unknown id stays loud (400 → the gateway alerts us),
    // because that is exactly the "a real payment has no row here" case.
    const ref = String(params.paymentId ?? params.PaymentId ?? params.gatewayRef ?? "");
    const known = ref
      ? await db
          .selectFrom("payment")
          .innerJoin("order_intent", "order_intent.id", "payment.order_intent_id")
          .select([
            "payment.id as id",
            "payment.status as status",
            "payment.reservation as reservation",
            "order_intent.kind as kind",
            "order_intent.id as orderIntentId",
          ])
          .where("payment.gateway_ref", "=", ref)
          .executeTakeFirst()
      : undefined;
    if (!known) return { ok: false, reason: "folyamatban lévő fizetés, amihez nincs payment-sorunk" };
    // ADR-0226: a card-verification payment is a RESERVATION — "in flight" here
    // means the card was authenticated and the hold stands. Release it (0) at
    // once; the gateway then reports Succeeded and the token + card get stored
    // on the re-read. No money ever moves. A release that fails is logged and
    // retried on the next callback (the hold expires by itself at the period end).
    if (known.kind === "card_update" && known.status === "pending" && gw.finishReservation) {
      const released = await gw.finishReservation(ref, 0);
      if (!released) {
        console.error(`[payment] kártya-megerősítés: a zárolás feloldása NEM sikerült (${ref}) — újrapróba a következő callbacknél`);
        return { ok: true, pending: true };
      }
      const again = await gw.parseWebhook(params, headers);
      if (again && again !== "pending") return applyWebhookResult(again);
    }
    // ADR-0251: a domain order's hold now stands — the card authenticated, the
    // amount is reserved. THIS is the trigger of the registration (not a charge):
    // the capture follows only when the registrar confirmed the name.
    if (known.reservation && known.kind === "domain_upgrade" && known.status === "pending") {
      if (await markDomainReserved(known.id)) await fireReservedDomainProvisioning(known.orderIntentId);
    }
    // ADR-0362 (Elek B1): a SUPERSEDED pay-link (the buyer picked another name meanwhile)
    // that was completed anyway — its hold must not sit on the card for 7 days.
    if (known.reservation && known.kind === "domain_upgrade" && known.status === "cancelled") {
      await releaseStrayDomainHold(known.id, known.orderIntentId);
    }
    return { ok: true, pending: true };
  }
  // An UNKNOWN payment that ended WITHOUT money moving (Expired / Canceled / Failed /
  // Rejected) has nothing to reconcile: acknowledge it, and log it loudly here.
  // Measured 2026-09-24: after the market-gate-check fix, three more expired sandbox
  // payments arrived from a hotfix branch that still carried the OLD check — every
  // checkout of an old test script can leak one, and each one used to 400 → Barion
  // CallbackFailed mail. Fixing the senders one version at a time never ends; the
  // receiving side can tell the harmless case apart. An unknown SUCCEEDED payment
  // (money arrived, no row) still falls through to applyWebhookResult → 400 → Barion
  // retries and mails us: that is the alarm worth keeping.
  if (res.status !== "paid") {
    const known = await db
      .selectFrom("payment")
      .select("id")
      .where("gateway_ref", "=", res.gatewayRef)
      .executeTakeFirst();
    if (!known) {
      console.warn(
        `[payment] ismeretlen fizetés callbackje, pénzmozgás nélkül zárult (${res.gatewayRef}) — nyugtázva, nincs teendő`,
      );
      return { ok: true, orphan: true };
    }
  }
  return applyWebhookResult(res);
}

/**
 * The journal line of a payment that ended WITHOUT money (Elek F-2). Exported for
 * the gate: the words are the operator's only trace of an abandoned purchase.
 */
export function paymentEndLogLine(
  status: "failed" | "cancelled",
  p: {
    readonly paymentId: string;
    readonly orderIntentId: string;
    readonly gatewayRef: string;
    readonly amount: number | null;
    readonly currency: string | null;
    readonly kind: string | null;
  },
): string {
  const what =
    status === "cancelled"
      ? "a vevő MEGSZAKÍTOTTA a fizetést (visszalépett a fizetőoldalon)"
      : "a fizetés SIKERTELEN (elutasítva / lejárt / hiba)";
  const sum = p.amount != null && p.currency ? formatMinor(p.amount, p.currency) : "?";
  return (
    `[payment] ${what} — terhelés nem történt · payment ${p.paymentId} · order ${p.orderIntentId}` +
    ` (${p.kind ?? "?"}) · ${sum} · ref ${p.gatewayRef}`
  );
}

/**
 * Apply an ALREADY-PARSED webhook result. Split out for the /pay/mock page: its
 * buttons construct the parsed shape themselves, and routing that through the
 * CONFIGURED gateway's parser silently dropped it whenever the serving process
 * ran on Barion — the buyer saw "Sikeres fizetés" while the payment stayed
 * pending and nothing activated (measured 2026-09-05, Elek FK-005a).
 */
export async function applyWebhookResult(
  res: import("./gateway.js").WebhookResult,
): Promise<{ ok: boolean; activated?: boolean; alreadySettled?: boolean; reason?: string; duplicateOf?: string; afterEndState?: boolean }> {
  const payment = await db
    .selectFrom("payment")
    .select(["id", "order_intent_id", "status", "reservation"])
    .where("gateway_ref", "=", res.gatewayRef)
    .executeTakeFirst();
  if (!payment) return { ok: false, reason: `ismeretlen fizetés (${res.status}) — nincs payment-sorunk hozzá` };
  // ADR-0251: a hold we gave back stays given back. Barion reports a zero-finished
  // reservation as Succeeded — that must never flip into "paid" and an invoice.
  if (payment.status === "released") return { ok: true, activated: false, alreadySettled: true };
  if (payment.reservation) return applyDomainReservationResult(payment, res);
  // Idempotent — and SAY SO: the replayed "paid" click used to re-render the
  // "terhelés megtörtént" page on a charge that never happened (Elek FK-005b H1).
  //
  // ⛔⛔ BUT "THE MONEY ARRIVED" IS NOT "THE PURCHASE WAS DELIVERED" (ADR-0196).
  // The payment flips to 'paid' ABOVE the settlement, so everything between the
  // two can fail — and this line then answered every retry with a shrug. Measured
  // 2026-09-21: after a failed activation the buyer had paid, held nothing, and a
  // re-delivered webhook refused to try again. That is the idempotency-swallows-
  // the-failure class, and it is exactly what made atomicity alone insufficient.
  //
  // ⚠️ SCOPED TO UPSELL, out loud: that is the path that was measured. The other
  // kinds (initial / renewal / multilang) keep today's behaviour — multilang
  // already carries its own re-runnable lifecycle row, and the initial conversion
  // is idempotent end to end. A silent widening here would be a guess.
  if (payment.status === "paid") {
    const redelivered = await redeliverUpsellIfNeeded(payment.order_intent_id);
    return { ok: true, activated: redelivered, alreadySettled: true };
  }

  // Elek IT A2 (2026-10-11): `failed` / `cancelled` is an END state. A later "paid" for the
  // same payment (an old tab's button, a replayed callback) used to flip it to paid, activate
  // and invoice — silently. Barion's own Failed/Canceled/Expired are final there too, so a
  // real callback never needs this transition; if one ever comes, money MAY have moved:
  // nothing is activated by itself, the journal and the house hear it, a human settles it.
  // The buyer's retry is a NEW payment for the same order (/pay/go), never this row.
  if (res.status === "paid" && (payment.status === "failed" || payment.status === "cancelled")) {
    await flagPaidAfterEndState(payment.id, payment.status, res.gatewayRef);
    return { ok: true, activated: false, afterEndState: true };
  }

  if (res.status === "failed" || res.status === "cancelled") {
    // ⛔ Never silent (Elek F-2, 2026-10-01): a success writes six journal lines, the
    // buyer's Canceled payment wrote NONE — nobody could tell from the log that a
    // purchase had been abandoned. One line per end state, with what the console
    // needs to find it again (payment, order, amount, what the gateway said).
    if (payment.status !== res.status) {
      const info = await db
        .selectFrom("payment")
        .innerJoin("order_intent", "order_intent.id", "payment.order_intent_id")
        .select(["payment.amount as amount", "payment.currency as currency", "order_intent.kind as kind"])
        .where("payment.id", "=", payment.id)
        .executeTakeFirst();
      console.warn(paymentEndLogLine(res.status, {
        paymentId: payment.id,
        orderIntentId: payment.order_intent_id,
        gatewayRef: res.gatewayRef,
        amount: info?.amount ?? null,
        currency: info?.currency ?? null,
        kind: info?.kind ?? null,
      }));
    }
    await db.updateTable("payment").set({ status: res.status }).where("id", "=", payment.id).execute();
    return { ok: true, activated: false };
  }

  await db
    .updateTable("payment")
    .set({ status: "paid", paid_at: new Date() })
    .where("id", "=", payment.id)
    .execute();
  // An UPSELL (0033) extends a tenant that is already live: no provisioning, no
  // go-live — just switch on what was bought, then re-render so the new section
  // actually appears on the page. Routing it through activate() would try to
  // convert the lead a second time.
  const kindRow = await db
    .selectFrom("order_intent")
    .select(["kind", "tenant_id"])
    .where("id", "=", payment.order_intent_id)
    .executeTakeFirst();
  // ADR-0226 CARD_UPDATE: nothing was bought — the hold is released by the
  // caller (handleWebhook) and the ONLY deliverable is the mandate: the card
  // that just authenticated becomes the stored one. No invoice: no money moved.
  if (kindRow?.kind === "card_update") {
    const stored = await storeRecurrenceTokenIfInitiated(
      payment.id,
      payment.order_intent_id,
      res.traceId ?? null,
      res.card ?? null,
    );
    return { ok: true, activated: stored };
  }
  // B1-PAR (IT, 2026-10-09): TWO checkouts for ONE first purchase. The already-a-
  // customer gate runs when a pay-link is MINTED (requestPayment) — two tabs minted
  // two links while nothing was paid yet, and both payments went through: two
  // charges, two invoices, the coupon's price applied twice (burnt once). The money
  // has already moved when we get here, so the gate that remains is: the EARLIER
  // paid initial payment of the lead wins, this one converts nothing, burns nothing,
  // invoices nothing, and the house is told to settle it by hand (no refund API is
  // wired — ADR-0078; we promise nothing we cannot do). Deterministic without a lock:
  // both racers order the same paid rows the same way, so exactly one is first.
  if (kindRow?.kind === "initial") {
    const first = await earlierPaidInitialPayment(payment.id);
    if (first) {
      await flagDuplicateInitialPayment(payment.id, first);
      return { ok: true, activated: false, duplicateOf: first.paymentId };
    }
  }
  // ADR-0088: a paid offer-priced order burns one use of its offer. Renewals
  // redeem inside applyRenewalPaid instead — that path is also reached by the
  // token charge, which never passes through this webhook.
  if (kindRow?.kind !== "renewal") {
    await redeemOfferForOrder(payment.order_intent_id);
  }
  if (kindRow?.kind === "upsell") {
    const bought = await settleUpsellPaid(payment.order_intent_id);
    // ADR-0226: an upsell paid "with another card" initiated a token — that card
    // is the mandate now (no-op when the payment did not initiate one).
    await storeRecurrenceTokenIfInitiated(payment.id, payment.order_intent_id, res.traceId ?? null, res.card ?? null);
    await backfillCardMaskIfMissing(kindRow.tenant_id, res.card ?? null);
    await issueInvoiceFor(payment.id);
    return { ok: true, activated: bought.length > 0 };
  }
  // ADR-0063 MULTILANG: a one-time generation purchase. The webhook must answer
  // fast, and the generation translates + renders 3 languages (minutes of LLM
  // work) — so it runs detached; its lifecycle lives in multilang_generation
  // (a crash leaves 'paid'/'failed', never a silent loss, and it can be re-run).
  if (kindRow?.kind === "multilang") {
    const genId = await markMultilangPaid(payment.order_intent_id);
    if (genId) {
      runMultilangGeneration(genId)
        .then((r) =>
          r.ok
            ? console.log(`[multilang] fizetve → legenerálva: ${(r.languages ?? []).join(", ")}`)
            : console.error(`[multilang] fizetve, de a generálás HIBÁZOTT: ${r.error}`),
        )
        .catch((e) => console.error(`[multilang] generálás-futtatás HIBA:`, e));
    } else {
      console.error(
        `[multilang] fizetett order (${payment.order_intent_id}) generálási rekord nélkül — kézi beavatkozás kell`,
      );
    }
    await issueInvoiceFor(payment.id);
    return { ok: true, activated: Boolean(genId) };
  }

  // ADR-0080 RENEWAL: a subscription cycle got paid. All state moves in one
  // place (applyRenewalPaid): period advances, a frozen site thaws, the B-opció
  // first-charge flags clear, period-end module cancellations apply. Rerender
  // when the page's sections changed (module left) or the site just came back.
  if (kindRow?.kind === "renewal") {
    const settled = await applyRenewalPaid(payment.order_intent_id);
    if (settled && (settled.unfroze || settled.removedModules.length)) {
      await rerenderTenantSnapshot(settled.tenantId, { as: "live" });
      if (settled.unfroze) console.log(`[billing] fizetés beérkezett → site visszakapcsolva · ${settled.tenantId}`);
    }
    // ADR-0080 ④: a pay-link renewal that initiated a token upgrades the
    // subscription to auto-charge from the NEXT cycle on.
    await storeRecurrenceTokenIfInitiated(payment.id, payment.order_intent_id, res.traceId ?? null, res.card ?? null);
    // ADR-0226: a MIT renewal on a pre-0076 token also reports the card — the
    // Pénztárca learns the mask of a mandate stored before masks existed.
    await backfillCardMaskIfMissing(kindRow.tenant_id, res.card ?? null);
    await issueInvoiceFor(payment.id);
    return { ok: true, activated: !!settled };
  }

  // ADR-0071 DOMAIN_UPGRADE: a live tenant bought a custom domain after the fact.
  // The site already exists — no activation — so just invoice and fire the automated
  // beszerzés (INWX buy → Cloudflare zone/NS/TLS → flip live + 301). The FIZETÉS is
  // the trigger; no human approval. It runs detached (TLS propagation is minutes) and
  // its lifecycle lives in domain_provisioning, so a crash never loses it (re-runnable).
  if (kindRow?.kind === "domain_upgrade") {
    fireDomainProvisioning(payment.order_intent_id);
    await issueInvoiceFor(payment.id);
    return { ok: true, activated: true };
  }

  // ADR-0094 ② DOMAIN_SETTLEMENT: the early-exit kötbér got paid. Nothing to
  // activate — the cancellation is already armed (the settlement POST did it) and
  // the billing tick closes the site at the period end. Ownership transfer is an
  // operator act gated by ÁSZF §9 (full settlement), so here: invoice + loud log.
  // Falling through to activate() would try to convert the lead a second time.
  if (kindRow?.kind === "domain_settlement") {
    const oiRow = await db
      .selectFrom("order_intent")
      .select(["settlement_take_domain", "domain_name"])
      .where("id", "=", payment.order_intent_id)
      .executeTakeFirst();
    console.log(
      `[settlement] lemondás-elszámolás KIFIZETVE · tenant ${kindRow.tenant_id} · ` +
        `webcímet ${oiRow?.settlement_take_domain ? "ELVISZI (operátor: tulajdonjog-átadás indítható a maradéktalan rendezés után, ÁSZF §9)" : "nem viszi — nálunk marad"}`,
    );
    await issueInvoiceFor(payment.id);
    return { ok: true, activated: false };
  }

  const activated = await activate(payment.order_intent_id);
  // ADR-0080: the first paid payment gives birth to the tenant's subscription
  // (anchor = paid date). Idempotent; must follow activate() because the initial
  // order reaches its tenant only through the lead the activation just converted.
  if (activated) await ensureSubscriptionForOrder(payment.order_intent_id);
  // ADR-0080 ④: AFTER the subscription is born — the token hangs off its row.
  if (activated) await storeRecurrenceTokenIfInitiated(payment.id, payment.order_intent_id, res.traceId ?? null, res.card ?? null);
  // ADR-0088 §6: the conversion just made a subscriber — grant the welcome
  // coupon for their next purchase. AFTER activate(): the tenant only exists
  // through the lead this activation converted.
  if (activated) await grantNewSubscriberCouponForOrder(payment.order_intent_id);
  await issueInvoiceFor(payment.id); // best-effort (records a 'failed' row on error)
  // ADR-0071: an 'initial' order may also carry a custom domain (domain_type=
  // citoviso_registered). Now that the site is live, register + move it in. A no-op
  // (returns null) for citoviso_sub / own orders.
  //
  // 3/10 (Elek HR, „one event, one letter, one truth”): the activation letter states the
  // domain's state, so it waits for the beszerzés to SETTLE — briefly. Measured: the mock
  // registrar failed in 0.1 s, and the buyer got „purchase in progress, nothing to do” and
  // „the address is taken” in the same second. An instant outcome (live / failed) is now in
  // the letter's state (failed → the letter makes no domain promise; the failure letter is
  // the one truth about it); a slow real registrar keeps running in the background and the
  // letter truthfully says „in progress”.
  const domainRun = activated ? fireDomainProvisioning(payment.order_intent_id) : null;
  if (domainRun) await settleWithin(domainRun, DOMAIN_SETTLE_BEFORE_ACTIVATION_MAIL_MS);
  // ADR-0608: an existing domain to connect (domain_type 'own') opens its support thread — no
  // purchase, no money; the colleague carries it from the Webcím tab. Never throws.
  if (activated) {
    const { openConnectionForOrder } = await import("../domains/ownDomain.js");
    await openConnectionForOrder(payment.order_intent_id);
  }
  // ADR-0402 "A": „Megrendelését aktiváltuk” — site address, own-domain state, login and the
  // next charge in ONE letter; after the subscription (the renewal figure needs it).
  if (activated) await sendActivationMail(payment.order_intent_id, payment.id, renewalPreview);
  return { ok: true, activated };
}

/**
 * B1-PAR: the lead's FIRST paid initial payment, when it is not `paymentId` itself —
 * i.e. `paymentId` is a second charge for a purchase the lead already paid. Ordered by
 * paid_at, then id, so two concurrent settlements agree on which one was first.
 * Null for the first (or only) one, and for a payment whose order has no lead.
 */
export async function earlierPaidInitialPayment(
  paymentId: string,
): Promise<{ readonly paymentId: string; readonly orderIntentId: string } | null> {
  const me = await db
    .selectFrom("payment")
    .innerJoin("order_intent", "order_intent.id", "payment.order_intent_id")
    .innerJoin("prospect", "prospect.id", "order_intent.prospect_id")
    .select(["prospect.lead_id as leadId", "order_intent.kind as kind", "payment.status as status"])
    .where("payment.id", "=", paymentId)
    .executeTakeFirst();
  if (!me?.leadId || me.kind !== "initial" || me.status !== "paid") return null;
  const first = await db
    .selectFrom("payment")
    .innerJoin("order_intent", "order_intent.id", "payment.order_intent_id")
    .innerJoin("prospect", "prospect.id", "order_intent.prospect_id")
    .select(["payment.id as paymentId", "payment.order_intent_id as orderIntentId"])
    .where("prospect.lead_id", "=", me.leadId)
    .where("order_intent.kind", "=", "initial")
    .where("payment.status", "=", "paid")
    .orderBy("payment.paid_at", "asc")
    .orderBy("payment.id", "asc")
    .executeTakeFirst();
  return first && first.paymentId !== paymentId ? first : null;
}

/** Elek IT A2: payments already reported to the house this process (a /pay/done reload
 *  re-reads the gateway each time — one alert per payment is enough). */
const paidAfterEndAlerted = new Set<string>();

/** Elek IT A2: a "paid" signal for a payment that already ENDED failed/cancelled — the
 *  payment stays as it was, nothing activates; loud log + house mail (B1-PAR pattern). */
async function flagPaidAfterEndState(paymentId: string, endState: string, gatewayRef: string): Promise<void> {
  const info = await db
    .selectFrom("payment")
    .innerJoin("order_intent", "order_intent.id", "payment.order_intent_id")
    .leftJoin("prospect", "prospect.id", "order_intent.prospect_id")
    .leftJoin("lead", "lead.id", "prospect.lead_id")
    .select([
      "payment.amount as amount", "payment.currency as currency", "payment.gateway as gateway",
      "payment.order_intent_id as orderIntentId", "order_intent.kind as kind", "lead.name as leadName",
      "order_intent.buyer_email as email",
    ])
    .where("payment.id", "=", paymentId)
    .executeTakeFirst();
  const sum = info?.amount != null && info.currency ? formatMinor(info.amount, info.currency) : "?";
  const text =
    `SIKERES FIZETÉS-JELZÉS egy már LEZÁRT (${endState}) fizetésre (Elek IT A2).\n\n` +
    `Lead: ${info?.leadName ?? "?"} · vevő e-mail: ${info?.email ?? "?"}\n` +
    `Fizetés: ${publicPaymentRef(paymentId)} (${paymentId}) · ${sum} · ${info?.kind ?? "?"} · order ${info?.orderIntentId ?? "?"} · ` +
    `${info?.gateway ?? "?"} ref ${gatewayRef}\n\n` +
    `Mit tett a rendszer: a fizetés '${endState}' maradt, NEM aktivált, NEM állított ki számlát. ` +
    `Teendő: a fizetési szolgáltató felületén nézd meg, történt-e terhelés — ha igen, aktiválás vagy visszautalás kézzel.`;
  console.error(`[payment] ${text.replace(/\n+/g, " ")}`);
  if (paidAfterEndAlerted.has(paymentId)) return;
  paidAfterEndAlerted.add(paymentId);
  await alertHouse({ tag: "paid-after-end-state", sms: true, smsKey: `paid-after-end:${paymentId}`, subject: `Sikeres fizetés-jelzés egy lezárt fizetésre — ${info?.leadName ?? "?"}`, text });
}

/** B1-PAR: a second charge for an already-paid first purchase — loud log + house mail. */
async function flagDuplicateInitialPayment(
  paymentId: string,
  first: { readonly paymentId: string; readonly orderIntentId: string },
): Promise<void> {
  const info = await db
    .selectFrom("payment")
    .innerJoin("order_intent", "order_intent.id", "payment.order_intent_id")
    .leftJoin("prospect", "prospect.id", "order_intent.prospect_id")
    .leftJoin("lead", "lead.id", "prospect.lead_id")
    .select([
      "payment.amount as amount", "payment.currency as currency", "payment.gateway_ref as ref",
      "payment.order_intent_id as orderIntentId", "lead.name as leadName", "order_intent.buyer_email as email",
    ])
    .where("payment.id", "=", paymentId)
    .executeTakeFirst();
  const sum = info?.amount != null && info.currency ? formatMinor(info.amount, info.currency) : "?";
  const text =
    `MÁSODIK TERHELÉS egy már kifizetett első vásárlásra (B1-PAR).\n\n` +
    `Lead: ${info?.leadName ?? "?"} · vevő e-mail: ${info?.email ?? "?"}\n` +
    `Második fizetés: ${publicPaymentRef(paymentId)} (${paymentId}) · ${sum} · order ${info?.orderIntentId ?? "?"} · gateway ref ${info?.ref ?? "?"}\n` +
    `Az első, érvényes fizetés: ${publicPaymentRef(first.paymentId)} (${first.paymentId}) · order ${first.orderIntentId}\n\n` +
    `Mit tett a rendszer: a második fizetés 'paid' (a pénz beérkezett), de NEM konvertált, NEM égetett kupont, ` +
    `NEM állított ki számlát. Teendő: a második összeg visszautalása a Barion felületén (vagy számla kézzel, ha a vevő mást kér).`;
  console.error(`[payment] ${text.replace(/\n+/g, " ")}`);
  await alertHouse({ tag: "duplicate-initial", sms: true, smsKey: `duplicate-initial:${paymentId}`, subject: `Második terhelés egy már kifizetett rendelésre — ${info?.leadName ?? "?"}`, text });
}

/**
 * ADR-0080 ④: the paid checkout initiated token storage (requestPayment sets
 * InitiateRecurrence for initial/renewal orders, recurrenceId = payment.id) —
 * record the token on the tenant's subscription and flip it to auto-charge.
 * No-op when the gateway cannot charge tokens (nothing was stored to use).
 */
async function storeRecurrenceTokenIfInitiated(
  paymentId: string,
  orderIntentId: string,
  traceId: string | null,
  card: import("./gateway.js").CardInfo | null = null,
): Promise<boolean> {
  if (!getGateway().chargeRecurring) return false;
  // ADR-0226: the FACT that this pay-link asked for a token lives on the payment
  // row (0076) — kind alone no longer decides (upsell "másik kártyával", card_update).
  const pay = await db
    .selectFrom("payment")
    .select("initiates_recurrence")
    .where("id", "=", paymentId)
    .executeTakeFirst();
  if (!pay?.initiates_recurrence) return false;
  const oi = await db
    .selectFrom("order_intent")
    .leftJoin("prospect", "prospect.id", "order_intent.prospect_id")
    .select(["order_intent.kind as kind", "order_intent.tenant_id as tenantId", "prospect.lead_id as leadId"])
    .where("order_intent.id", "=", orderIntentId)
    .executeTakeFirst();
  if (!oi) return false;
  let tenantId = oi.tenantId;
  if (!tenantId && oi.leadId) {
    const t = await db
      .selectFrom("tenant")
      .select("id")
      .where("lead_id", "=", oi.leadId)
      .executeTakeFirst();
    tenantId = t?.id ?? null;
  }
  if (!tenantId) return false;
  // ADR-0226: the card being REPLACED goes to the history (the Pénztárca's
  // "Korábbi kártyák"). Only a real, different mandate counts — a replayed
  // webhook for the same payment must not write a bogus "replaced" row.
  const prev = await db
    .selectFrom("subscription")
    .select(["recurrence_token", "card_brand", "card_last4", "card_exp_month", "card_exp_year", "card_saved_at"])
    .where("tenant_id", "=", tenantId)
    .executeTakeFirst();
  if (!prev) return false;
  if (prev.recurrence_token === paymentId) return true; // idempotent replay
  const now = new Date();
  if (prev.recurrence_token) {
    await db
      .insertInto("saved_card_history")
      .values({
        tenant_id: tenantId,
        card_brand: prev.card_brand,
        card_last4: prev.card_last4,
        card_exp_month: prev.card_exp_month,
        card_exp_year: prev.card_exp_year,
        saved_at: (prev.card_saved_at ?? now) as unknown as never,
        ended_at: now as unknown as never,
        end_reason: "replaced",
      })
      .execute();
  }
  await db
    .updateTable("subscription")
    .set({
      recurrence_token: paymentId,
      recurrence_trace_id: traceId,
      payment_method: "token",
      card_brand: card?.brand ?? null,
      card_last4: card?.last4 ?? null,
      card_exp_month: card?.expMonth ?? null,
      card_exp_year: card?.expYear ?? null,
      card_saved_at: now as unknown as never,
      updated_at: now as unknown as never,
    })
    .where("tenant_id", "=", tenantId)
    .execute();
  console.log(
    `[billing] terhelési token eltárolva → auto-terhelés a következő ciklustól · tenant ${tenantId}` +
      (card?.last4 ? ` · kártya ${card.brand ?? "?"} ····${card.last4}` : " · kártya-maszk nélkül") +
      (prev.recurrence_token ? " · a korábbi kártya az előzményekbe került" : ""),
  );
  return true;
}

/**
 * ADR-0226: a mandate stored BEFORE 0076 has a token but no mask. Every later
 * charge on it (MIT renewal/upsell via the webhook) reports the card — fill the
 * mask in once, so the Pénztárca stops saying "a részletek a következő
 * terheléskor jelennek meg". Never overwrites a mask that is already there.
 */
async function backfillCardMaskIfMissing(
  tenantId: string | null,
  card: import("./gateway.js").CardInfo | null,
): Promise<void> {
  if (!tenantId || !card?.last4) return;
  await db
    .updateTable("subscription")
    .set({
      card_brand: card.brand,
      card_last4: card.last4,
      card_exp_month: card.expMonth,
      card_exp_year: card.expYear,
    })
    .where("tenant_id", "=", tenantId)
    .where("payment_method", "=", "token")
    .where("recurrence_token", "is not", null)
    .where("card_last4", "is", null)
    .execute();
}

export type RenewalChargeOutcome = "paid" | "pending" | "failed";

/**
 * ADR-0080 ④: charge a renewal with the stored token, payer absent. 'paid'
 * settles immediately (same path as the webhook); 'pending' means the gateway
 * accepted and the CALLBACK will settle; 'failed' → the caller falls back to
 * the pay-link + dunning ladder. Never throws.
 */
export async function chargeRenewalWithToken(
  orderIntentId: string,
  recurrenceToken: string,
  traceId: string | null,
): Promise<RenewalChargeOutcome> {
  try {
    const gw = getGateway();
    if (!gw.chargeRecurring) return "failed";
    const oi = await db
      .selectFrom("order_intent")
      .select(["id", "price", "billing_period", "kind", "buyer_country", "currency", "pricing_region", "buyer_type", "vat_treatment"])
      .where("id", "=", orderIntentId)
      .executeTakeFirst();
    if (!oi || oi.kind !== "renewal" || oi.price == null) return "failed";
    // ADR-0443 (tulaj 11-12): the 100 % OSS hold covers the token renewal too — the same gate
    // as the pay-link (which the failure path then hits and refuses as well).
    const renewBlock = await paymentMoneyBlock(oi);
    if (renewBlock) {
      console.warn(`[billing] auto-terhelés VISSZATARTVA (${orderIntentId}): ${renewBlock}`);
      return "failed";
    }

    // Crash self-heal: the cycle may ALREADY be paid with the settlement lost
    // (a crash between mark-paid and applyRenewalPaid, or a rolled-back period).
    // Charging again would be a DOUBLE CHARGE — settle the paid payment instead.
    const alreadyPaid = await db
      .selectFrom("payment")
      .select("id")
      .where("order_intent_id", "=", orderIntentId)
      .where("status", "=", "paid")
      .executeTakeFirst();
    if (alreadyPaid) {
      console.warn(`[billing] a ciklus MÁR FIZETVE (${orderIntentId}) — rendezés terhelés helyett`);
      const settled = await applyRenewalPaid(orderIntentId);
      if (settled && (settled.unfroze || settled.removedModules.length)) {
        await rerenderTenantSnapshot(settled.tenantId, { as: "live" });
      }
      return "paid";
    }

    // One outstanding charge per cycle: reuse a pending MIT payment (a callback
    // may still be in flight for it), never mint a second. A pending row older
    // than a day is STALE (a crashed Start, or a callback that never came —
    // measured: a mid-throw requestPayment leaves exactly this shape) — waiting
    // on it forever would stall BOTH the token and the dunning path, so it gets
    // closed loudly and the charge proceeds fresh.
    const existing = await db
      .selectFrom("payment")
      .select(["id", "created_at"])
      .where("order_intent_id", "=", orderIntentId)
      .where("status", "=", "pending")
      .where("pay_url", "is", null)
      .executeTakeFirst();
    if (existing) {
      const ageMs = Date.now() - new Date(existing.created_at as unknown as string).getTime();
      if (ageMs < 24 * 3600_000) return "pending";
      await db
        .updateTable("payment")
        .set({ status: "cancelled" })
        .where("id", "=", existing.id)
        .execute();
      console.warn(`[billing] elakadt MIT-payment lezárva (${existing.id}) — új terhelés indul`);
    }

    const payment = await db
      .insertInto("payment")
      .values({
        order_intent_id: orderIntentId,
        amount: oi.price,
        currency: oi.currency,
        period: oi.billing_period,
        gateway: gw.name,
        status: "pending",
      })
      .returning("id")
      .executeTakeFirstOrThrow();

    const base = process.env.PUBLIC_BASE_URL ?? "";
    const res = await gw.chargeRecurring({
      paymentId: payment.id,
      amount: oi.price,
      currency: oi.currency,
      ...(await (async () => {
        // NEMZETKÖZI C: the renewal's description in the buyer's language (Hungarian: unchanged).
        const l = await prepareMailLang(await buyerLangOfOrder(orderIntentId));
        return {
          locale: providerLocale(providerOfGateway(gw.name), l),
          description:
            oi.billing_period === "annual"
              ? T(l, "Citoviso előfizetés megújítás (éves)")
              : T(l, "Citoviso előfizetés megújítás (havi)"),
        };
      })()),
      recurrenceId: recurrenceToken,
      traceId,
      callbackUrl: `${base}/pay/webhook/${gw.name}`,
    });
    await db
      .updateTable("payment")
      .set({ gateway_ref: res.gatewayRef || null })
      .where("id", "=", payment.id)
      .execute();

    if (res.status === "failed") {
      await db.updateTable("payment").set({ status: "failed" }).where("id", "=", payment.id).execute();
      return "failed";
    }
    if (res.status === "pending") return "pending"; // the callback settles it

    // Immediate success: settle exactly as the webhook's renewal branch would.
    await db
      .updateTable("payment")
      .set({ status: "paid", paid_at: new Date() })
      .where("id", "=", payment.id)
      .execute();
    const settled = await applyRenewalPaid(orderIntentId);
    if (settled && (settled.unfroze || settled.removedModules.length)) {
      await rerenderTenantSnapshot(settled.tenantId, { as: "live" });
    }
    await issueInvoiceFor(payment.id);
    return "paid";
  } catch (err) {
    console.error(`[billing] MIT terhelés HIBA (${orderIntentId}):`, (err as Error).message);
    return "failed";
  }
}

/**
 * Everything a PAID upsell settles, in one place (ADR-0113) — reached from the
 * gateway webhook AND from the instant MIT charge below, so the two paths can
 * never drift apart.
 *
 * Order matters: the reconciliation runs BEFORE the re-render, so the published
 * page matches what was actually bought. syncEntitlementsToPaid is the same
 * billing truth as the initial activation, and for the same reason —
 * activateUpsell writes `active: true` only, so anything the tenant was holding
 * unpaid would ride along untouched.
 */
/**
 * A paid upsell that never reached the tenant's entitlements: settle it again.
 *
 * Returns true when this call actually delivered something. Never throws — a
 * webhook replay must not be turned into a gateway error by a second failure —
 * but it is never SILENT either: a purchase that stays undelivered after the
 * retry is money taken for nothing, so a human is told
 * (`feedback_auto_retry_needs_heartbeat_and_cap`: an auto-retry without a final
 * human alarm is just a quieter outage).
 */
async function redeliverUpsellIfNeeded(orderIntentId: string): Promise<boolean> {
  let missing: string[];
  try {
    missing = await undeliveredUpsellModules(orderIntentId);
  } catch (err) {
    console.error(`[upsell] kézbesítés-ellenőrzés HIBA (${orderIntentId}):`, (err as Error).message);
    return false;
  }
  if (!missing.length) return false;
  console.warn(
    `[upsell] KIFIZETVE, DE NEM KÉZBESÍTVE (${orderIntentId}): ${missing.join(", ")} — újrarendezés.`,
  );
  try {
    await settleUpsellPaid(orderIntentId);
  } catch (err) {
    await alertUndeliveredUpsell(orderIntentId, missing, (err as Error).message);
    return false;
  }
  const still = await undeliveredUpsellModules(orderIntentId).catch(() => missing);
  if (still.length) {
    await alertUndeliveredUpsell(orderIntentId, still, "az újrarendezés lefutott, de a modulok továbbra sem aktívak");
    return false;
  }
  return true;
}

export async function settleUpsellPaid(orderIntentId: string): Promise<string[]> {
  const bought = await activateUpsell(orderIntentId);
  const oi = await db
    .selectFrom("order_intent")
    .select("tenant_id")
    .where("id", "=", orderIntentId)
    .executeTakeFirst();
  if (oi?.tenant_id) {
    await syncEntitlementsToPaid(oi.tenant_id);
    if (bought.length) {
      // The live page renders from the snapshot, so an entitlement alone would
      // change the bill without changing the site the buyer just paid for.
      await rerenderTenantSnapshot(oi.tenant_id, { as: "live" });
    }
  }
  console.log(`[upsell] fizetve → bekapcsolt modulok: ${bought.join(", ") || "nincs"}`);
  return bought;
}

/**
 * ADR-0113 ①: charge a module first fee with the stored token, payer absent —
 * the module activates the moment the charge succeeds. 'pending' means the
 * gateway accepted and the CALLBACK settles (the webhook's upsell branch);
 * 'failed' → the caller falls back to a pay-link. Never throws.
 */
export async function chargeUpsellWithToken(
  orderIntentId: string,
  recurrenceToken: string,
  traceId: string | null,
): Promise<RenewalChargeOutcome> {
  try {
    const gw = getGateway();
    if (!gw.chargeRecurring) return "failed";
    const oi = await db
      .selectFrom("order_intent")
      .select(["id", "price", "billing_period", "kind", "currency", "pricing_region", "buyer_country", "buyer_type", "vat_treatment"])
      .where("id", "=", orderIntentId)
      .executeTakeFirst();
    if (!oi || oi.kind !== "upsell" || oi.price == null) return "failed";
    const upsellBlock = await paymentMoneyBlock(oi);
    if (upsellBlock) {
      console.warn(`[upsell] kártyás terhelés VISSZATARTVA (${orderIntentId}): ${upsellBlock}`);
      return "failed";
    }

    // Crash self-heal: the order may ALREADY be paid with the settlement lost.
    // Charging again would be a DOUBLE CHARGE — settle the paid payment instead.
    const alreadyPaid = await db
      .selectFrom("payment")
      .select("id")
      .where("order_intent_id", "=", orderIntentId)
      .where("status", "=", "paid")
      .executeTakeFirst();
    if (alreadyPaid) {
      console.warn(`[upsell] MÁR FIZETVE (${orderIntentId}) — rendezés terhelés helyett`);
      await settleUpsellPaid(orderIntentId);
      return "paid";
    }

    // One outstanding charge per order: a pending MIT payment may still have a
    // callback in flight — never mint a second charge beside it.
    const existing = await db
      .selectFrom("payment")
      .select(["id"])
      .where("order_intent_id", "=", orderIntentId)
      .where("status", "=", "pending")
      .where("pay_url", "is", null)
      .executeTakeFirst();
    if (existing) return "pending";

    const payment = await db
      .insertInto("payment")
      .values({
        order_intent_id: orderIntentId,
        amount: oi.price,
        currency: oi.currency,
        period: oi.billing_period,
        gateway: gw.name,
        status: "pending",
      })
      .returning("id")
      .executeTakeFirstOrThrow();

    const base = process.env.PUBLIC_BASE_URL ?? "";
    const res = await gw.chargeRecurring({
      paymentId: payment.id,
      amount: oi.price,
      currency: oi.currency,
      ...(await (async () => {
        // NEMZETKÖZI C: the upsell charge's description in the buyer's language (Hungarian: unchanged).
        const l = await prepareMailLang(await buyerLangOfOrder(orderIntentId));
        return { locale: providerLocale(providerOfGateway(gw.name), l), description: T(l, "Citoviso modul-bővítés — időarányos első díj") };
      })()),
      recurrenceId: recurrenceToken,
      traceId,
      callbackUrl: `${base}/pay/webhook/${gw.name}`,
    });
    await db
      .updateTable("payment")
      .set({ gateway_ref: res.gatewayRef || null })
      .where("id", "=", payment.id)
      .execute();

    if (res.status === "failed") {
      await db.updateTable("payment").set({ status: "failed" }).where("id", "=", payment.id).execute();
      return "failed";
    }
    if (res.status === "pending") return "pending"; // the callback settles it

    // Immediate success: settle exactly as the webhook's upsell branch would.
    await db
      .updateTable("payment")
      .set({ status: "paid", paid_at: new Date() })
      .where("id", "=", payment.id)
      .execute();
    await redeemOfferForOrder(orderIntentId);
    await settleUpsellPaid(orderIntentId);
    await issueInvoiceFor(payment.id);
    return "paid";
  } catch (err) {
    console.error(`[upsell] MIT terhelés HIBA (${orderIntentId}):`, (err as Error).message);
    return "failed";
  }
}

/** Fire the automated domain beszerzés detached, with logging (ADR-0071). */
// ── ADR-0251: the custom-domain HOLD (Barion DelayedCapture) ───────────────────
// The promise on the review screen: "we only charge once the name is yours; if the
// registration fails, the hold is released and you pay nothing". The lifecycle:
//
//   pending ──(gateway: Authorized / mock: paid)──▶ reserved ──▶ registration runs
//   reserved ──(registrar confirmed)──▶ Capture(total) ──▶ paid + invoice
//   reserved ──(registration failed)──▶ released ──▶ CancelAuthorization
//
// The amount is blocked ON THE BUYER'S CARD, not taken (DelayedCapture — a Barion
// Reservation would charge at once, ADR-0228). `released` is written BEFORE the
// cancel: whatever final state Barion then reports (a zero-finished payment may read
// Succeeded), that callback must find a row that says "given back".

/** The gateway that issued `name` (a mock_ row under a Barion-configured process too). */
function gatewayFor(name: string): import("./gateway.js").PaymentGateway {
  const gw = getGateway();
  return gw.name === name ? gw : name === "mock" ? new MockGateway() : gw;
}

/** pending → reserved, atomically. True only for the call that made the move. */
async function markDomainReserved(paymentId: string): Promise<boolean> {
  const row = await db
    .updateTable("payment")
    .set({ status: "reserved" })
    .where("id", "=", paymentId)
    .where("status", "=", "pending")
    .returning("id")
    .executeTakeFirst();
  return Boolean(row);
}

/** reserved → paid (the capture went through) + invoice, once. */
async function settleCapturedDomainPayment(paymentId: string): Promise<boolean> {
  const row = await db
    .updateTable("payment")
    .set({ status: "paid", paid_at: new Date() })
    .where("id", "=", paymentId)
    .where("status", "=", "reserved")
    .returning("id")
    .executeTakeFirst();
  if (!row) return false;
  await issueInvoiceFor(paymentId);
  return true;
}

/** The webhook half of a reservation payment (the row says `reservation`). */
async function applyDomainReservationResult(
  payment: { id: string; order_intent_id: string; status: string },
  res: import("./gateway.js").WebhookResult,
): Promise<{ ok: boolean; activated?: boolean; alreadySettled?: boolean }> {
  if (payment.status === "paid") return { ok: true, activated: true, alreadySettled: true };
  // ADR-0362 (Elek B1): a superseded pay-link completed anyway → give the hold back.
  if (payment.status === "cancelled") {
    if (res.status === "paid") await releaseStrayDomainHold(payment.id, payment.order_intent_id);
    return { ok: true, activated: false, alreadySettled: true };
  }
  // A buyer who backs out of the hold is, for the domain order, the same as a lapse:
  // nothing is held, nothing is registered. The row keeps the plain `failed` the
  // Webcím tab already reads.
  if (res.status !== "paid") {
    if (payment.status === "reserved") {
      // The hold lapsed or was cancelled at the gateway before we finished it: the
      // money went back by itself. If the name WAS registered meanwhile, we paid
      // for it and were not paid — that must be loud, never a silent loss.
      const dp = await db
        .selectFrom("domain_provisioning")
        .select(["registrar_ref"])
        .where("order_intent_id", "=", payment.order_intent_id)
        .executeTakeFirst();
      await db.updateTable("payment").set({ status: "released" }).where("id", "=", payment.id).execute();
      if (dp?.registrar_ref) {
        console.error(
          `[domain] ⛔ a zárolás LEJÁRT/visszavonva, de a név MÁR MEGVÉVE (order ${payment.order_intent_id}) — ` +
            `a díjat nem kaptuk meg, kézi rendezés kell`,
        );
      }
      return { ok: true, activated: false };
    }
    await db.updateTable("payment").set({ status: "failed" }).where("id", "=", payment.id).execute();
    return { ok: true, activated: false };
  }
  // paid on a PENDING row = the mock gateway confirming the hold (it has no separate
  // Reserved state). Same move as the Barion Reserved callback.
  if (payment.status === "pending") {
    if (await markDomainReserved(payment.id)) await fireReservedDomainProvisioning(payment.order_intent_id);
    return { ok: true, activated: true };
  }
  // paid on a RESERVED row = Barion's Succeeded after OUR full-total finish (a zero
  // finish writes `released` first and never reaches here). ⛔ Only once the name IS
  // bought: a replayed "paid" (the mock page clicked again in a second tab) on a hold
  // whose registration is still running must not settle money we have not captured.
  const bought = await db
    .selectFrom("domain_provisioning")
    .select("registrar_ref")
    .where("order_intent_id", "=", payment.order_intent_id)
    .where("registrar_ref", "is not", null)
    .executeTakeFirst();
  if (!bought) return { ok: true, activated: false, alreadySettled: true };
  const settled = await settleCapturedDomainPayment(payment.id);
  return { ok: true, activated: settled };
}

/**
 * The registrar confirmed the name → take the money. No-op without a held payment
 * (a legacy immediate-paid order, an initial order carrying a domain). A capture
 * that fails stays `reserved` and is retried by settleDomainReservations().
 */
export async function captureDomainReservation(orderIntentId: string): Promise<boolean> {
  const p = await db
    .selectFrom("payment")
    .select(["id", "gateway", "gateway_ref", "amount", "currency"])
    .where("order_intent_id", "=", orderIntentId)
    .where("reservation", "=", true)
    .where("status", "=", "reserved")
    .executeTakeFirst();
  if (!p?.gateway_ref) return false;
  const gw = gatewayFor(p.gateway);
  const ok = gw.captureHold ? await gw.captureHold(p.gateway_ref, p.amount, p.currency) : false;
  if (!ok) {
    console.error(`[domain] ⛔ a név megvéve, de a zárolt összeg lehívása NEM sikerült (${p.gateway_ref}) — újrapróba a resume-időzítőn`);
    return false;
  }
  return settleCapturedDomainPayment(p.id);
}

/**
 * The registration failed → give the hold back. Returns true when there WAS a hold
 * (the tenant's letter then says "nothing was charged"). The row is marked first;
 * a gateway that fails to release still lets the hold lapse by itself.
 */
export async function releaseDomainReservation(orderIntentId: string): Promise<boolean> {
  const rows = await db
    .updateTable("payment")
    .set({ status: "released" })
    .where("order_intent_id", "=", orderIntentId)
    .where("reservation", "=", true)
    .where("status", "in", ["reserved", "released"])
    .returning(["id", "gateway", "gateway_ref", "amount"])
    .execute();
  for (const r of rows) {
    if (!r.gateway_ref) continue;
    const gw = gatewayFor(r.gateway);
    const ok = gw.releaseHold ? await gw.releaseHold(r.gateway_ref) : false;
    if (!ok) {
      console.error(`[domain] a zárolás feloldása NEM sikerült (${r.gateway_ref}) — a zárolás magától lejár, terhelés nem történik`);
    }
  }
  return rows.length > 0;
}

/**
 * ADR-0362 (Elek B1): release the hold of a domain payment that must never be captured —
 * a superseded pay-link completed anyway. Marked `released` first (the ADR-0251 order),
 * then cancelled at the gateway.
 */
async function releaseStrayDomainHold(paymentId: string, orderIntentId: string): Promise<void> {
  const row = await db
    .updateTable("payment")
    .set({ status: "released" })
    .where("id", "=", paymentId)
    .where("status", "in", ["cancelled", "pending", "reserved"])
    .returning(["gateway", "gateway_ref"])
    .executeTakeFirst();
  if (!row?.gateway_ref) return;
  const gw = gatewayFor(row.gateway);
  const ok = gw.releaseHold ? await gw.releaseHold(row.gateway_ref) : false;
  console.warn(
    `[domain] felülírt / második domain-fizetés zárolása ${ok ? "FELOLDVA" : "feloldás NEM sikerült (magától lejár)"} ` +
      `(order ${orderIntentId}, ref ${row.gateway_ref}) — egy tenantnak egy domain-rendelése futhat`,
  );
}

/** A held payment with no beszerzés row this long after its hold stood is orphaned. */
const ORPHAN_HOLD_MINUTES = 15;

/**
 * Timer sweep (scripts/resume-domains.mts): every hold still `reserved` is settled
 * by its registration's state — bought ⇒ capture, failed before buying ⇒ release,
 * still running ⇒ wait. This is what retries a capture the webhook-time run missed.
 */
export async function settleDomainReservations(): Promise<{ captured: number; released: number }> {
  const rows = await db
    .selectFrom("payment")
    .innerJoin("domain_provisioning", "domain_provisioning.order_intent_id", "payment.order_intent_id")
    .select([
      "payment.order_intent_id as orderIntentId",
      "domain_provisioning.registrar_ref as registrarRef",
      "domain_provisioning.status as dpStatus",
    ])
    .where("payment.reservation", "=", true)
    .where("payment.status", "=", "reserved")
    .execute();
  let captured = 0;
  let released = 0;
  for (const r of rows) {
    if (r.registrarRef) {
      if (await captureDomainReservation(r.orderIntentId)) captured++;
    } else if (r.dpStatus === "failed") {
      if (await releaseDomainReservation(r.orderIntentId)) released++;
    }
  }
  // ADR-0362 (Elek B1): a hold whose order never got a beszerzés row (refused as a second
  // order for the tenant, or a crash between the hold and the row) — nothing will ever
  // register it, so it is given back instead of blocking the buyer's money for 7 days.
  const orphans = await db
    .selectFrom("payment")
    .leftJoin("domain_provisioning", "domain_provisioning.order_intent_id", "payment.order_intent_id")
    .select(["payment.order_intent_id as orderIntentId"])
    .where("payment.reservation", "=", true)
    .where("payment.status", "=", "reserved")
    .where("domain_provisioning.id", "is", null)
    .where(sql<boolean>`payment.created_at < now() - make_interval(mins => ${ORPHAN_HOLD_MINUTES})`)
    .execute();
  for (const o of orphans) {
    console.warn(`[domain] árva zárolás (nincs hozzá beszerzés) → feloldás: order ${o.orderIntentId}`);
    if (await releaseDomainReservation(o.orderIntentId)) released++;
  }
  return { captured, released };
}

/**
 * ADR-0251: the held-payment variant — the beszerzés row (and the site's `pending`
 * state) is written BEFORE returning, only the run is detached. The /pay/done redirect
 * then always finds a registration in flight.
 */
async function fireReservedDomainProvisioning(orderIntentId: string): Promise<void> {
  // ADR-0362 (Elek B1): null also when the tenant already has a live or running domain
  // order (a second tab / parallel webhook) — that hold is released, nothing registered.
  const id = await startOrderDomainProvisioning(orderIntentId).catch((e) => {
    console.error(`[domain] beszerzés-indítás HIBA (${orderIntentId}):`, e);
    return null;
  });
  if (!id) {
    console.warn(`[domain] zárolt rendelés beszerzés nélkül (${orderIntentId}) — a zárolást feloldjuk`);
    await releaseDomainReservation(orderIntentId);
    return;
  }
  runDomainProvisioning(id)
    .then((status) => console.log(`[domain] zárolt beszerzés → ${status}: ${orderIntentId}`))
    .catch((e) => console.error(`[domain] beszerzés-futtatás HIBA:`, e));
}

/** 3/10: how long the activation letter waits for an instant domain outcome. */
const DOMAIN_SETTLE_BEFORE_ACTIVATION_MAIL_MS = 8_000;

/** Resolve when `p` settles or after `ms`, whichever is first — never rejects. */
async function settleWithin(p: Promise<unknown>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([
    p.then(() => undefined, () => undefined),
    new Promise<void>((r) => {
      timer = setTimeout(r, ms);
    }),
  ]);
  if (timer) clearTimeout(timer);
}

function fireDomainProvisioning(orderIntentId: string): Promise<void> {
  return provisionOrderDomain(orderIntentId)
    .then((status) => {
      if (status === null) return; // no custom domain on this order
      if (status === "live") console.log(`[domain] beszerzés kész → ÉLES: ${orderIntentId}`);
      else if (status === "failed") console.error(`[domain] beszerzés HIBÁZOTT: ${orderIntentId}`);
      else console.log(`[domain] beszerzés folyamatban (${status}), újrafuttatás kell: ${orderIntentId}`);
    })
    .catch((e) => console.error(`[domain] beszerzés-futtatás HIBA:`, e));
}

/**
 * Issue an invoice for a paid payment via the invoice provider (mock now,
 * Számlázz.hu Számla Agent once validated). Idempotent (skips if already issued).
 *
 * ⛔ HISTORY, so this never regresses (0029): the buyer used to be FABRICATED —
 * name = lead.name (the Google Maps marketing name), address = a regex split of
 * that Maps address string, taxNumber = hardcoded null. Every company customer
 * therefore received an invoice with no adószám: unbookable as a cost, absent
 * from their NAV Online Számla account, and a guaranteed storno request. The
 * mock provider validated none of it, so the chain stayed green.
 *
 * The buyer now comes from the DECLARATION captured at checkout. If an order has
 * no declaration (a pre-0029 row) we do NOT guess: we record a 'failed' invoice
 * with a clear reason so the operator issues it by hand. A wrong invoice is
 * worse than a missing one.
 */
/**
 * Invoice line items for a paid order (ADR-0100). The custom domain's yearly
 * fee — when the order carries one — is its OWN line, never folded silently
 * into the subscription line; a 'domain_upgrade' order is a domain line only
 * (it used to mislabel as "előfizetés (éves, 0 modul)").
 */
/**
 * A számla megjegyzése — a jogi mondat, és ha volt kupon, a LEVEZETÉS.
 *
 * ⛔ EGY PÉLDÁNY, és szándékosan itt, nem a hívás helyén: ez az egyetlen hely, ahol a
 * kedvezmény úgy fér el a számlán, hogy a TÉTELEKHEZ nem nyúlunk. Külön kedvezmény-sor
 * tilos — a Számlázz.hu összeadja a tételeket, tehát egy −4 925 Ft-os sor a 14 775 Ft-os
 * végösszeget 9 850-re vinné (ADR-0205).
 */
export function invoiceComment(
  reverse: boolean,
  offerPercent: number | null | undefined,
  listPrice: number | null | undefined,
  amount: number,
  /** Elek F-3: WHICH offer — its one name (offerLabel). Absent → the plain word. */
  offerKind?: OfferNameKind | null,
  /**
   * ADR-0443: the invoice's currency (amounts are its minor unit) and, on a reverse-charge
   * invoice, BOTH community VAT numbers (ours from config, the buyer's VIES-verified one).
   * Absent / a forint invoice → the historic forint wording, byte for byte.
   */
  ctx?: {
    readonly currency?: string;
    readonly sellerEuVat?: string | null;
    readonly buyerEuVat?: string | null;
    /** NEMZETKÖZI C: the invoice language (country.invoice_lang via invoiceLanguageFor); absent / hu = the Hungarian text. */
    readonly lang?: string;
  },
): string {
  if (ctx?.lang && ctx.lang !== "hu") return invoiceCommentIn(ctx.lang, reverse, offerPercent, listPrice, amount, offerKind, ctx);
  const legal = reverse
    ? "Fordított adózás / Reverse charge — a szolgáltatás teljesítési helye a megrendelő tagállama (Áfa tv. 37. §)." +
      (ctx?.sellerEuVat ? ` Eladó közösségi adószáma: ${ctx.sellerEuVat}.` : "") +
      (ctx?.buyerEuVat ? ` Vevő közösségi adószáma: ${ctx.buyerEuVat}.` : "")
    : "Alanyi adómentes (AAM).";
  if (!offerPercent || !listPrice || listPrice <= amount) return legal;
  // A forint invoice keeps its historic shape exactly (the HU invoice XML must not move);
  // any other currency prints through the one money rule, in its own decimal digits.
  const forint = !ctx?.currency || currencySign(ctx.currency) === "Ft";
  const fee = forint ? `${listPrice.toLocaleString("hu-HU")} Ft-os díjból` : `${formatMinor(listPrice, ctx!.currency!)} díjból`;
  const due = forint ? `${amount.toLocaleString("hu-HU")} Ft` : formatMinor(amount, ctx!.currency!);
  return (
    `${legal} ${offerKind ? offerLabel("hu", offerKind) : "Kedvezmény"}: a ${fee} ` +
    `−${offerPercent}%, így a fizetendő ${due}.`
  );
}

/**
 * NEMZETKÖZI C (owner 2026-11-22: „a számla az ország nyelvén, ha a számlázó tudja, különben
 * angol”): the comment of a NON-Hungarian invoice — the same sentences, each through T() in the
 * invoice language, amounts in the invoice currency's own rule. A missing translation is caught
 * by the issuer (collectFallbacks) and HOLDS the invoice — never a Hungarian sentence on it.
 */
function invoiceCommentIn(
  lang: string,
  reverse: boolean,
  offerPercent: number | null | undefined,
  listPrice: number | null | undefined,
  amount: number,
  offerKind: OfferNameKind | null | undefined,
  ctx: { readonly currency?: string; readonly sellerEuVat?: string | null; readonly buyerEuVat?: string | null },
): string {
  const legal = reverse
    ? T(lang, "Fordított adózás / Reverse charge — a szolgáltatás teljesítési helye a megrendelő tagállama (Áfa tv. 37. §).") +
      (ctx.sellerEuVat ? ` ${T(lang, "Eladó közösségi adószáma: {szam}.", { szam: ctx.sellerEuVat })}` : "") +
      (ctx.buyerEuVat ? ` ${T(lang, "Vevő közösségi adószáma: {szam}.", { szam: ctx.buyerEuVat })}` : "")
    : T(lang, "Alanyi adómentes.");
  if (!offerPercent || !listPrice || listPrice <= amount) return legal;
  const ccy = ctx.currency;
  return `${legal} ${T(lang, "{kedvezmeny}: a {dij} díjból −{szazalek}%, így a fizetendő {osszeg}.", {
    kedvezmeny: offerKind ? offerLabel(lang, offerKind) : T(lang, "Kedvezmény"),
    dij: formatMinor(listPrice, ccy, lang),
    szazalek: offerPercent,
    osszeg: formatMinor(amount, ccy, lang),
  })}`;
}

/**
 * Split a charged amount into one whole-forint share per module (INV-1, owner ruling „B”,
 * 2026-10-03; contract: assets/design-refs/console/invoice-module-lines/). Számlázz.hu ADDS
 * the lines, so they must sum to the charged amount EXACTLY: every line gets 1 Ft first (no
 * zero-forint line on a legal invoice), the rest goes by monthly price (floor), and the whole
 * rounding remainder lands on ONE deterministic line — the largest price, the first on a tie.
 * null when there is nothing to split per module (no modules, or less money than modules):
 * the caller then writes one combined line.
 */
export function splitInvoiceAmount(amount: number, weights: readonly number[]): number[] | null {
  const n = weights.length;
  if (n === 0 || !Number.isInteger(amount) || amount < n) return null;
  const w = weights.map((x) => Math.max(0, x));
  const total = w.reduce((a, b) => a + b, 0);
  const share = (i: number) => (total > 0 ? w[i]! / total : 1 / n);
  const rest = amount - n;
  const lines = w.map((_, i) => 1 + Math.floor(rest * share(i)));
  let big = 0;
  for (let i = 1; i < n; i++) if (w[i]! > w[big]!) big = i;
  lines[big]! += amount - lines.reduce((a, b) => a + b, 0);
  return lines;
}

/** The bought modules as invoice lines: the guest-facing name + the weight of the split. */
export function invoiceModuleLines(moduleIds: readonly string[], region: string): { label: string; weight: number }[] {
  return moduleIds.map((id) => {
    const def = MODULE_CATALOG.find((m) => m.id === id);
    return { label: def?.publicLabel ?? def?.label ?? id, weight: getModulePrice(id, region) };
  });
}

export function buildInvoiceItems(
  p: {
    amount: number;
    kind: string;
    settlementTakeDomain: boolean | null;
    domainFee: number | null;
    domainName: string | null;
    /** ADR-0205: a kupon százaléka, ha volt — a tétel neve mondja ki. */
    offerPercent?: number | null;
    /** INV-1: a megvett modulok ('upsell'), sorrendben — modulonként egy számla-sor. */
    moduleLines?: readonly { label: string; weight: number }[];
  },
  cadence: "monthly" | "annual" | "once",
  periodLabel: string,
  modCount: number,
  vatKey: string,
  /** NEMZETKÖZI C: the invoice language; absent / hu = the Hungarian lines, byte for byte. */
  lang?: string,
): { name: string; quantity: number; unitNet: number; vatKey: string; net: number; vat: number; gross: number }[] {
  if (lang && lang !== "hu") return buildInvoiceItemsIn(lang, p, cadence, modCount, vatKey);
  const line = (name: string, amount: number) => ({
    name,
    quantity: 1,
    unitNet: amount,
    vatKey,
    net: amount,
    vat: 0,
    gross: amount,
  });
  const domainLabel = `Citoviso saját domain${p.domainName ? ` (${p.domainName})` : ""} — éves díj`;
  if (p.kind === "domain_settlement")
    return [
      line(
        `Citoviso lemondás-elszámolás (hűségidő-kötbér${p.settlementTakeDomain ? " + webcím-vételár" : ""})`,
        p.amount,
      ),
    ];
  if (p.kind === "domain_upgrade") return [line(domainLabel, p.amount)];
  if (cadence === "once") return [line(`Citoviso többnyelvű honlap (egyszeri generálási díj)`, p.amount)];
  // ADR-0205: ha kupon csökkentette az árat, a TÉTEL NEVE mondja ki. ⛔ Külön
  // kedvezmény-SORT nem veszünk fel: a Számlázz.hu összeadja a tételeket, tehát egy
  // −4 925 Ft-os sor a 14 775 Ft-os végösszeget 9 850-re vinné — vagyis rosszul
  // számláznánk. A név bővítése az összegekhez nem nyúl.
  const kedv = p.offerPercent ? ` — ${p.offerPercent}% kedvezménnyel` : "";
  const domainLines = p.domainFee && p.domainFee > 0 ? [line(domainLabel, p.domainFee)] : [];
  if (p.kind === "upsell") {
    // INV-1: a module purchase is named as one — one line per bought module, summing exactly.
    const mods = p.moduleLines ?? [];
    const base = p.amount - (p.domainFee ?? 0);
    const split = splitInvoiceAmount(base, mods.map((m) => m.weight));
    const moduleItems = split
      ? mods.map((m, i) => line(`Citoviso modul: ${m.label} (${periodLabel})${kedv}`, split[i]!))
      : [
          line(
            `Citoviso modul-bővítés (${periodLabel})${mods.length ? `: ${mods.map((m) => m.label).join(", ")}` : ""}${kedv}`,
            base,
          ),
        ];
    return [...moduleItems, ...domainLines];
  }
  const subscriptionLine = line(
    `Citoviso előfizetés (${periodLabel}, ${modCount} modul)` +
      (p.offerPercent ? ` — ${p.offerPercent}% kedvezménnyel` : ""),
    p.amount - (p.domainFee ?? 0),
  );
  return p.domainFee && p.domainFee > 0
    ? [subscriptionLine, line(domainLabel, p.domainFee)]
    : [subscriptionLine];
}

/**
 * NEMZETKÖZI C: the lines of a NON-Hungarian invoice — the Hungarian lines' structure and
 * amounts exactly (one split rule, no discount row), each name through T() in the invoice
 * language. Module names are the catalogue's Hungarian labels, translated the same way.
 */
function buildInvoiceItemsIn(
  lang: string,
  p: Parameters<typeof buildInvoiceItems>[0],
  cadence: "monthly" | "annual" | "once",
  modCount: number,
  vatKey: string,
): ReturnType<typeof buildInvoiceItems> {
  const line = (name: string, amount: number) => ({ name, quantity: 1, unitNet: amount, vatKey, net: amount, vat: 0, gross: amount });
  const period = cadence === "once" ? T(lang, "egyszeri") : cadence === "annual" ? T(lang, "éves") : T(lang, "havi");
  // Lazy: a label that is not printed must not count as a missing translation (it would hold the invoice).
  const domainLabel = (): string =>
    p.domainName
      ? T(lang, "Citoviso saját domain ({domain}) — éves díj", { domain: p.domainName })
      : T(lang, "Citoviso saját domain — éves díj");
  if (p.kind === "domain_settlement") {
    return [
      line(
        p.settlementTakeDomain
          ? T(lang, "Citoviso lemondás-elszámolás (hűségidő-kötbér + webcím-vételár)")
          : T(lang, "Citoviso lemondás-elszámolás (hűségidő-kötbér)"),
        p.amount,
      ),
    ];
  }
  if (p.kind === "domain_upgrade") return [line(domainLabel(), p.amount)];
  if (cadence === "once") return [line(T(lang, "Citoviso többnyelvű honlap (egyszeri generálási díj)"), p.amount)];
  const kedv = p.offerPercent ? ` — ${T(lang, "{szazalek}% kedvezménnyel", { szazalek: p.offerPercent })}` : "";
  const domainLines = p.domainFee && p.domainFee > 0 ? [line(domainLabel(), p.domainFee)] : [];
  if (p.kind === "upsell") {
    const mods = p.moduleLines ?? [];
    const base = p.amount - (p.domainFee ?? 0);
    const split = splitInvoiceAmount(base, mods.map((m) => m.weight));
    const moduleItems = split
      ? mods.map((m, i) => line(`${T(lang, "Citoviso modul: {modul} ({idoszak})", { modul: T(lang, m.label), idoszak: period })}${kedv}`, split[i]!))
      : [
          line(
            `${T(lang, "Citoviso modul-bővítés ({idoszak})", { idoszak: period })}` +
              `${mods.length ? `: ${mods.map((m) => T(lang, m.label)).join(", ")}` : ""}${kedv}`,
            base,
          ),
        ];
    return [...moduleItems, ...domainLines];
  }
  const subscriptionLine = line(
    `${T(lang, "Citoviso előfizetés ({idoszak}, {n} modul)", { idoszak: period, n: modCount })}${kedv}`,
    p.amount - (p.domainFee ?? 0),
  );
  return [subscriptionLine, ...domainLines];
}

/** What one issuance attempt ended in — the console action shows it to the operator. */
export type InvoiceOutcome =
  | { readonly status: "issued"; readonly invoiceNumber: string }
  | { readonly status: "already-issued"; readonly invoiceNumber: string | null }
  | { readonly status: "failed"; readonly error: string; readonly attempts: number }
  | { readonly status: "no-payment" };

/**
 * Who asked for this attempt (ADR-0283). "payment" = the paid path (webhook, capture,
 * renewal), "auto-retry" = the daily billing tick, "console" = the operator's manual
 * re-issue (scripts/invoice-retry.mts) — the operator reads the answer right there, so
 * only the attempt that spends the automatic budget mails.
 */
export type InvoiceTrigger = "payment" | "auto-retry" | "console";

/**
 * Issue the invoice for a paid payment, ONCE (ADR-0283).
 *
 * Serialised per payment with a Postgres advisory lock held on a dedicated
 * connection: the webhook, the billing tick (another process) and a manual
 * re-issue may meet on the same payment, and the second one must WAIT and then see
 * the first one's 'issued' row — never call the provider a second time. The
 * provider-side key (szamlaKulsoAzon = our payment id) is the second belt: even a
 * call whose answer got lost cannot mint a second document.
 *
 * A failure is recorded as a 'failed' row (one per attempt — the row count IS the
 * attempt count) and mails the house (ADR-0276 channel) — before this, a failed
 * invoice was a console.error: the buyer paid, got no bizonylat, and nobody knew.
 */
export async function issueInvoiceFor(
  paymentId: string,
  opts: { readonly trigger?: InvoiceTrigger } = {},
): Promise<InvoiceOutcome> {
  const lock = await pool.connect();
  try {
    await lock.query("SELECT pg_advisory_lock(hashtext($1))", [`citoviso-invoice:${paymentId}`]);
    try {
      const trigger = opts.trigger ?? "payment";
      const outcome = await issueInvoiceLocked(paymentId, trigger);
      // ADR-0414 ①: the console's document surfaces read accounting_document — mirror the
      // invoice row(s) there, on EVERY attempt (a retry that finally issues voids the
      // "failed" mirror). Inside the lock: two racers cannot mirror the same row twice.
      // A mirror failure never fails the payment; it is loud, and the backfill heals it.
      if (outcome.status !== "no-payment") {
        try {
          await mirrorInvoicesForPayment(paymentId);
        } catch (e) {
          console.error(
            `[invoice-mirror] ⛔ a számla NEM került a Bizonylatok közé (${paymentId}) — ` +
              `pótlás: npx tsx scripts/invoice-mirror-backfill.mts --go`,
            e,
          );
        }
      }
      // ADR-0414 ②: every paid path (webhook, capture, token charge) reaches here with the
      // default trigger — tell the owner the money arrived, once per payment. The retries
      // ("auto-retry"/"console") are not a new payment and stay silent.
      if (trigger === "payment" && outcome.status !== "no-payment") {
        await alertPaymentSucceeded(
          paymentId,
          outcome.status === "failed"
            ? { status: "failed", error: outcome.error }
            : { status: outcome.status, invoiceNumber: outcome.invoiceNumber },
        );
      }
      return outcome;
    } finally {
      await lock.query("SELECT pg_advisory_unlock(hashtext($1))", [`citoviso-invoice:${paymentId}`]);
    }
  } finally {
    lock.release();
  }
}

async function issueInvoiceLocked(paymentId: string, trigger: InvoiceTrigger): Promise<InvoiceOutcome> {
  const already = await db
    .selectFrom("invoice")
    .select(["id", "invoice_number"])
    .where("payment_id", "=", paymentId)
    .where("status", "=", "issued")
    .executeTakeFirst();
  if (already) return { status: "already-issued", invoiceNumber: already.invoice_number };

  const p = await db
    .selectFrom("payment")
    .innerJoin("order_intent", "order_intent.id", "payment.order_intent_id")
    .innerJoin("prospect", "prospect.id", "order_intent.prospect_id")
    // leftJoin: a rendelések többségéhez NINCS kupon — egy innerJoin némán eltüntetné
    // a számlát azoknál, vagyis a kedvezmény láthatóvá tétele venné el a számlát
    // mindenki mástól.
    .leftJoin("offer", "offer.id", "order_intent.offer_id")
    .select([
      "payment.amount as amount",
      "payment.currency as currency",
      "payment.period as period",
      // ADR-0063/0065: a one-time purchase must not be billed to the buyer as a
      // "havi"/"éves" subscription in the mail (billing_period is N/A there).
      "order_intent.kind as kind",
      "order_intent.modules as modules",
      "order_intent.settlement_take_domain as settlementTakeDomain",
      "order_intent.domain_fee as domainFee",
      "order_intent.domain_name as domainName",
      "order_intent.buyer_type as buyerType",
      "order_intent.buyer_name as buyerName",
      "order_intent.buyer_tax_number as taxNumber",
      "order_intent.buyer_eu_vat_number as euVatNumber",
      "order_intent.buyer_country as country",
      "order_intent.buyer_zip as zip",
      "order_intent.buyer_city as city",
      "order_intent.buyer_address as address",
      "order_intent.buyer_email as buyerEmail",
      "order_intent.vat_treatment as vatTreatment",
      // ADR-0443: the region the order was priced in (the module-line weights are its prices).
      "order_intent.pricing_region as pricingRegion",
      // ADR-0205: a kedvezmény a SZÁMLÁN is látszik. A listaárat eddig TÁROLTUK, de
      // sosem olvastuk vissza ide, ezért a vevő egy 14 775 Ft-os végösszeget kapott
      // minden nyom nélkül arról, hogy az egy 19 700 Ft-os díj kedvezményes ára.
      "order_intent.list_price as listPrice",
      // A százalék a KUPONBÓL jön, nem a két összeg hányadosából: a kerekítés egy
      // 33 %-os kuponból „32 %"-ot csinálhatna a számlán, és egy számla nem tippelhet.
      "offer.percent as offerPercent",
      // Elek F-3: the NAME on the invoice follows the offer's kind — a 98% campaign
      // was printed as "Üdvözlő kedvezmény" (the welcome coupon is another offer).
      "offer.kind as offerKind",
      // proba-C: the trial's own offer is named „Próba-kedvezmény” whatever kind it was minted as.
      "offer.id as offerId",
      "prospect.contact_email as email",
      "prospect.lead_id as leadId",
    ])
    .where("payment.id", "=", paymentId)
    .executeTakeFirst();
  if (!p) return { status: "no-payment" };

  const provider = getInvoiceProvider();

  // Record the failed attempt and tell the house. Every failure path goes through here.
  const recordFailure = async (error: string, manualOnly: boolean): Promise<InvoiceOutcome> => {
    await db
      .insertInto("invoice")
      .values({
        payment_id: paymentId,
        provider: provider.name,
        // ADR-0443: the key the document WOULD have carried (reverse charge = EUFAD37).
        vat_key: p.vatTreatment === "reverse_charge" ? VAT_KEY_REVERSE_CHARGE : VAT_KEY_AAM,
        vat_rate: 0,
        net: p.amount,
        gross: p.amount,
        currency: p.currency,
        status: "failed",
        error,
      })
      .execute();
    const n = await db
      .selectFrom("invoice")
      .select(({ fn }) => fn.countAll<string>().as("n"))
      .where("payment_id", "=", paymentId)
      .where("status", "=", "failed")
      .executeTakeFirstOrThrow();
    const attempts = Number(n.n);
    // The first attempt counts as the original, the next INVOICE_AUTO_RETRY_LIMIT are
    // the automatic re-issues (retryFailedInvoices).
    const willRetry = !manualOnly && attempts <= INVOICE_AUTO_RETRY_LIMIT;
    // Mail on the FIRST failure and ONCE when the automatic budget runs out — not on every
    // daily retry in between (three identical mails teach the reader to skip them). The
    // budget counts EVERY failed row, console clicks included, so the exhaustion mail goes
    // out whoever spent the last attempt; later console clicks stay quiet (the operator
    // reads the answer on screen).
    const firstFailure = attempts === 1 && trigger !== "console";
    const budgetJustSpent = !manualOnly && attempts === INVOICE_AUTO_RETRY_LIMIT + 1;
    // Elek P-2 (2026-10-14): the buyer paid and heard nothing — the invoice mail was the only
    // letter. On the first failure they get the payment confirmation now; the invoice follows.
    if (firstFailure) {
      await deliverPaymentReceiptEmail({
        paymentId,
        ref: publicPaymentRef(paymentId) ?? paymentId,
        amount: p.amount,
        currency: p.currency,
        buyerEmail: p.buyerEmail ?? p.email,
      });
    }
    if (firstFailure || budgetJustSpent) {
      await alertInvoiceFailure({
        paymentId,
        paymentRef: publicPaymentRef(paymentId),
        amount: p.amount,
        currency: p.currency,
        buyerName: p.buyerName,
        buyerEmail: p.buyerEmail ?? p.email,
        leadId: p.leadId,
        error,
        attempts,
        willRetry,
        manualOnly,
      });
    }
    return { status: "failed", error, attempts };
  };

  // NO DECLARATION ⇒ NO GUESS. Pre-0029 orders (and any path that skipped the
  // checkout gate) get a recorded failure the operator can act on, never an
  // invoice built from marketing data.
  if (!p.buyerType || !p.buyerName) {
    const reason =
      "Nincs számlázási nyilatkozat az orderen (0029 előtti rendelés) — a számlát kézzel kell kiállítani; " +
      "vevő-adatot a lead marketing-nevéből SOSEM fabrikálunk.";
    console.error(`[invoice] KIHAGYVA (${paymentId}): ${reason}`);
    return recordFailure(reason, true);
  }

  // OUR invoice's date (platform billing, ADR-0290): the Hungarian calendar day — UTC's
  // date named yesterday for every invoice issued between 00:00 and 02:00.
  const today = budapestIsoDay(new Date());
  // Cadence for the buyer-facing mail; 'multilang' and the ADR-0094 settlement
  // are one-time fees, not a period.
  const cadence: "monthly" | "annual" | "once" =
    p.kind === "multilang" || p.kind === "domain_settlement"
      ? "once"
      : p.period === "annual"
        ? "annual"
        : "monthly";
  // ⚠️ The INVOICE LINE below stays Hungarian on purpose: it is the text of a
  // LEGAL document issued by a Hungarian provider (Számlázz.hu). Legal wording is
  // a per-country LEGAL pack question (§B.18), not UI translation — the buyer's
  // covering E-MAIL is what ADR-0067 localizes.
  const periodLabel = cadence === "once" ? "egyszeri" : cadence === "annual" ? "éves" : "havi";
  const modCount = ((p.modules as unknown as string[]) ?? []).length;
  // INV-1: the per-module split weighs by module price — make sure the price table is loaded.
  if (p.kind === "upsell") await loadPricing();
  // Reverse charge (Áfa tv. 37. §) is decided at order time against a VIES-verified
  // VAT number; everything else is AAM. The DB constraint guarantees the pairing.
  // ADR-0443: the reverse-charge key is EUFAD37 („Áfa tv. 37. §-a alapján másik tagállamban
  // teljesített, fordítottan adózó ügylet", docs.szamlazz.hu … settings_and_rules/vat-rates)
  // — TAM is „tárgyi adómentes", a domestic exemption, and was wrong on these invoices.
  const reverse = p.vatTreatment === "reverse_charge";
  const vatKey = reverse ? VAT_KEY_REVERSE_CHARGE : VAT_KEY_AAM;
  // Non-EU buyers stay blocked in this round (the accountant has not ruled on them).
  if (!isTaxableBuyerCountry(p.country)) {
    return recordFailure(`A vevő országa (${p.country ?? "—"}) nem HU/EU — ebben a körben nem számlázunk rá (ADR-0443).`, true);
  }
  // Both community VAT numbers must stand on a reverse-charge invoice; ours comes from config.
  const sellerEuVat = config.legalEntity.euVatNumber.trim();
  if (reverse && !sellerEuVat) {
    return recordFailure("Fordított adózású számlához hiányzik a saját közösségi adószám (LEGAL_ENTITY_EU_VAT_NUMBER).", true);
  }
  // The invoice language: the buyer country's layer row, else the order region's country.
  const language = invoiceLanguageFor(p.country, p.pricingRegion);
  // A non-HUF invoice is issued with the MNB rate of its fulfilment day (Számlázz arfolyamBank
  // MNB); the rate is passed explicitly when we have it, so the tax counters use the SAME one.
  const fx = currencySign(p.currency) === "Ft" ? null : await mnbRate(p.currency, today);
  // NEMZETKÖZI C: a non-Hungarian invoice's own texts (lines, payment method, comment) are in
  // its language; every string must be translated — a gap HOLDS the invoice (retried by the
  // daily tick once Bábel's pack has it), it never prints a Hungarian line on a foreign invoice.
  // A Hungarian invoice (language "hu") is built exactly as before.
  const offerKindForInvoice = (await isTrialOffer(p.offerId)) ? "trial" : p.offerKind;
  if (language !== "hu") await prepareMailLang(language);
  const texts = collectFallbacks(() => ({
    items: buildInvoiceItems(
      {
        ...p,
        ...(p.kind === "upsell"
          ? { moduleLines: invoiceModuleLines((p.modules as unknown as string[]) ?? [], p.pricingRegion) }
          : {}),
      },
      cadence,
      periodLabel,
      modCount,
      vatKey,
      language,
    ),
    paymentMethod: language === "hu" ? "Bankkártya" : T(language, "Bankkártya"),
    comment: invoiceComment(reverse, p.offerPercent, p.listPrice, p.amount, offerKindForInvoice, {
      currency: p.currency,
      sellerEuVat: reverse ? sellerEuVat : null,
      buyerEuVat: reverse ? p.euVatNumber : null,
      lang: language,
    }),
  }));
  if (language !== "hu" && texts.fallbacks.length) {
    return recordFailure(
      `A számla szövege (${language}) nincs teljesen lefordítva — a számla vár, amíg Bábel lefordítja: ${texts.fallbacks.map((f) => `„${f}”`).join(", ")}`,
      false,
    );
  }
  const input = {
    buyer: {
      name: p.buyerName,
      // Billing address wins over the outreach contact — that is the whole point.
      email: p.buyerEmail ?? p.email,
      zip: p.zip,
      city: p.city,
      address: p.address,
      taxNumber: p.taxNumber,
      euVatNumber: p.euVatNumber,
      country: p.country,
    },
    items: texts.value.items,
    currency: p.currency,
    language,
    ...(fx ? { fxBank: "MNB", fxRate: fx.rate } : currencySign(p.currency) === "Ft" ? {} : { fxBank: "MNB" }),
    issueDate: today,
    fulfillmentDate: today,
    dueDate: today,
    paymentMethod: texts.value.paymentMethod,
    paid: true,
    comment: texts.value.comment,
    // ADR-0283: provider-side idempotency — a retry can never mint a second document.
    externalId: `citoviso-payment-${paymentId}`,
  };

  try {
    const res = await provider.issueInvoice(input);
    const issued = await db
      .insertInto("invoice")
      .values({
        payment_id: paymentId,
        provider: provider.name,
        invoice_number: res.invoiceNumber,
        vat_key: vatKey,
        vat_rate: 0,
        net: res.net || p.amount,
        gross: res.gross || p.amount,
        currency: p.currency,
        status: "issued",
        // 0030: keep the document itself, so there is a bizonylat to show the
        // buyer, hand to the accountant and attach to a bank reconciliation.
        pdf_base64: res.pdfBase64 ?? null,
        fulfillment_date: today,
        due_date: today,
        vat_treatment: reverse ? "reverse_charge" : "aam",
        // ADR-0443: what the tax counters (AAM, OSS, A60) group and convert by.
        fx_rate: fx ? String(fx.rate) : null,
        fx_date: fx ? fx.date : null,
        buyer_country: p.country,
        buyer_type: p.buyerType,
        buyer_eu_vat_number: p.euVatNumber,
      })
      // ADR-0084: the id anchors the tenant's message log entry to this bizonylat,
      // so the Üzenetek row can link straight to it on the Dokumentumok tab.
      .returning("id")
      .executeTakeFirstOrThrow();
    console.log(
      `[invoice] kiállítva ${res.invoiceNumber} (${provider.name}) · ${formatMinor(p.amount, p.currency)} · ${vatKey}`,
    );
    // DELIVERY. Separate from issuance and deliberately AFTER the insert: the
    // bizonylat is the thing that must survive, so a mail outage may never lose
    // it. Runs once per payment because this whole function returns early when
    // an 'issued' invoice already exists.
    await deliverInvoiceEmail({
      paymentId,
      invoiceId: issued.id,
      invoiceNumber: res.invoiceNumber,
      gross: res.gross || p.amount,
      currency: p.currency,
      period: cadence,
      pdfBase64: res.pdfBase64 ?? null,
      buyerName: p.buyerName,
      buyerIsPerson: p.buyerType === "individual",
      buyerEmail: p.buyerEmail ?? p.email,
    });
    return { status: "issued", invoiceNumber: res.invoiceNumber };
  } catch (e) {
    const error = (e as Error).message;
    console.error(`[invoice] hiba (${paymentId}): ${error}`);
    return recordFailure(error, false);
  }
}

/** Paid → provision (convertLead) + flip the site to public 'live' + advance lead. */
async function activate(orderIntentId: string): Promise<boolean> {
  const oi = await db
    .selectFrom("order_intent")
    .innerJoin("prospect", "prospect.id", "order_intent.prospect_id")
    .select([
      "order_intent.modules as modules",
      "order_intent.photo_rights_declared_at as photoRightsAt",
      "order_intent.domain_type as domainType",
      "order_intent.domain_name as domainName",
      "order_intent.platform_label as platformLabel",
      "prospect.id as prospectId",
      "prospect.lead_id as leadId",
      // tervvaltas A (0137): the plan the order bought; a pre-0137 order has none → plan 1.
      sql<string | null>`coalesce(order_intent.plan_artifact_id, prospect.mock_artifact_id)`.as("artifactId"),
      "prospect.contact_email as contactEmail",
      // ADR-0366 (Elek 10-11 B2): the address the buyer typed at checkout (required there).
      "order_intent.buyer_email as buyerEmail",
      // The credentials letter greets the buyer by name (a person only).
      "order_intent.buyer_name as buyerName",
      "order_intent.buyer_type as buyerType",
      // ADR-0111: the market gate below needs the buyer's jurisdiction.
      "order_intent.buyer_country as buyerCountry",
    ])
    .where("order_intent.id", "=", orderIntentId)
    .executeTakeFirst();
  // ADR-0322 ②: the payment is a FACT before any of the refusals below — the funnel
  // status follows it (the report's "Konvertált" column was always 0, nobody wrote it).
  // Forward only: 'converted' is never overwritten; an opted-out ('lost') prospect who
  // pays anyway IS converted (ADR-0112: opting out never forbade buying).
  if (oi) {
    await db
      .updateTable("prospect")
      .set({ status: "converted" })
      .where("id", "=", oi.prospectId)
      .where("status", "!=", "converted")
      .execute();
  }
  // The ONLY refusal here that used to be silent. Every other `return false`
  // below logs; this one just vanished — the buyer paid, saw "we are finalising
  // your site", and nobody knew. A paid activation that stops must always say so.
  if (!oi || !oi.artifactId) {
    console.error(
      `[payment] activate ${orderIntentId} MEGTAGADVA: ` +
        (oi
          ? "a prospecthez nincs mock artifact kötve — kurátori rendezés kell"
          : "nincs ilyen order_intent (vagy nincs prospectje)") +
        " — a vevő FIZETETT, de nem lesz élő oldala",
    );
    return false;
  }
  // §A recheck at the go-live edge (guard finding, 2026-08-01): an order without
  // the stamped photo-rights declaration (e.g. a pre-0015 row) must NOT
  // auto-activate — it stays paid+provisioned for the operator to resolve.
  if (!oi.photoRightsAt) {
    console.error(
      `[payment] activate ${orderIntentId} MEGTAGADVA: nincs §A fotó-jog nyilatkozat az orderen — kurátori rendezésig nem élesíthető`,
    );
    return false;
  }
  const modules = (oi.modules as unknown as string[]) ?? [];
  // ADR-0032: honor the buyer's freely-chosen platform subdomain (only for the platform-sub
  // option; a custom domain is handled by the domain fields). The label part before the first
  // dot is the slug; uniqueSiteSlug re-checks it's clean+free at provision time.
  // Elek B5 (ADR-0360 ⑤): next to a custom domain the chosen platform label rides in its own
  // field — it used to be lost, and the site kept the old slug.
  const preferredSlug = oi.platformLabel
    ? String(oi.platformLabel)
    : oi.domainType === "citoviso_sub" && oi.domainName ? String(oi.domainName).split(".")[0] : null;
  try {
    // convertLead requires an APPROVED artifact — activation implies the operator
    // approved the mock. It provisions tenant + entitlements + private snapshot.
    const conv = await convertLead(oi.leadId, oi.artifactId, modules, preferredSlug);
    // §A go-live edge: a legacy HTML-copy artifact cannot pass the per-photo live
    // policy (no structured photos to filter) — it stays paid+provisioned for the
    // operator to resolve, same as a missing declaration.
    if (conv.renderSource === "copy") {
      console.error(
        `[payment] activate ${orderIntentId} MEGTAGADVA: legacy (HTML-másolat) artifact — a §A fotó-policy nem alkalmazható, kurátori élesítés kell`,
      );
      return false;
    }
    // BILLING TRUTH, and it must run BEFORE the live render. convertLead only ever
    // turns entitlements ON, so an operator's pre-payment ALL-IN preview (ADR-0014)
    // survived this paid activation and the snapshot below would publish modules
    // nobody bought — measured 2026-08-26: ten of them on one live tenant. The
    // order matters because moduleContentFor() reads entitlements when rendering.
    await syncEntitlementsToPaid(conv.tenantId);
    // §A go-live edge, in this order: render the PUBLIC snapshot FIRST (photo policy
    // drops places/streetview/watermarked imagery; the preview noindex is replaced),
    // and flip the site live only if that render succeeded — a failed render must
    // never leave a live site serving the demo-photo snapshot.
    // ADR-0111 MARKET GATE at the go-live edge. This is the strictest of the three,
    // because going live is what PUBLISHES legal pages: since ADR-0110 every live site
    // carries an imprint and a privacy notice built from Hungarian statutes. Serving
    // those in an Austrian company's name would be worse than having no legal page at
    // all — a confidently wrong legal document. The site stays paid+provisioned (the
    // customer keeps their preview and their money's worth) and an operator resolves it.
    if (!(await isMarketApproved(oi.buyerCountry))) {
      console.error(
        `[payment] activate ${orderIntentId} MEGTAGADVA: a(z) ` +
          `${normalizeCountryCode(oi.buyerCountry) ?? "ismeretlen"} piac jogi csomagja nincs ` +
          `jóváhagyva (ADR-0111) — a site provisioned marad, a vevő FIZETETT: ` +
          `kurátori rendezés kell (piac jóváhagyása vagy visszatérítés)`,
      );
      return false;
    }
    const rendered = await rerenderTenantSnapshot(conv.tenantId, { as: "live" });
    if (!rendered) {
      console.error(
        `[payment] activate ${orderIntentId} MEGTAGADVA: a §A-policys live render nem sikerült — a site provisioned marad, kurátori rendezés kell`,
      );
      return false;
    }
    await db
      .updateTable("site")
      .set({ status: "live", live_at: new Date() })
      .where("tenant_id", "=", conv.tenantId)
      .execute();
    // ④ ① — build the confirmation's site screenshot NOW, while the buyer is still
    // on the gateway. Fire-and-forget by contract: the page never waits for it, and
    // a failed shot simply falls through to the cover photo. This is the only place
    // where the snapshot is known-fresh AND we have time to spare.
    startSiteShot(conv.tenantId);
    await db
      .updateTable("lead")
      .set({ lifecycle_status: "activation" })
      .where("id", "=", oi.leadId)
      .where("lifecycle_status", "in", [
        "qualified",
        "mock_curation",
        "outreach",
        "conversion",
        "subscription",
      ])
      .execute();

    // PARTNER REGISTRY (0032): the paid order becomes an accounting counterparty
    // here, because this is the first point where a LEGAL name + tax number exist
    // (the 0029 declaration). The buyer's billing e-mail addresses land as
    // partner_contact rows, which is where invoices and notices are addressed
    // from. Best-effort and idempotent: a registry hiccup must not un-do a paid
    // activation, and a re-delivered webhook must not mint a second partner.
    try {
      const p = await upsertPartnerFromOrder(orderIntentId, conv.tenantId);
      if (p) {
        console.log(
          `[payment] partner ${p.created ? "létrehozva" : "frissítve"} · ${p.partnerId} · ` +
            `számlázási címzettek: ${p.billingEmails.join(", ") || "nincs"}`,
        );
      } else {
        console.warn(
          `[payment] activate ${orderIntentId}: nincs jogi név az orderen (pre-0029?) — partner NEM jött létre, operátori rendezés kell`,
        );
      }
    } catch (err) {
      console.error(`[payment] partner-rögzítés hiba (${orderIntentId}):`, err);
    }

    // OWNER ACCESS (the last A–Z step): issue the tenant login, so the buyer can sign
    // in and edit their text/photos right after paying (the activation letter carries
    // the username and the password link). Idempotent per tenant (issueTenantLogin keeps one owner user).
    // Best-effort: a mail/credential failure must never un-do a paid activation —
    // the operator can re-issue from the console.
    try {
      const existingLogin = await db
        .selectFrom("tenant_user")
        .select("id")
        .where("tenant_id", "=", conv.tenantId)
        .executeTakeFirst();
      // ⛔ ADR-0366 (Elek 10-11 B2): the login used to go to prospect.contact_email ONLY. A lead
      // reached by MMS/SMS has none — they paid, typed their e-mail at checkout, and got the
      // invoice but no login, while the success page said "e-mailben küldtük". The buyer's own
      // checkout address is the fallback; the prospect's address stays first (it is the one
      // the outreach was addressed to and the buyer already saw the mock through).
      const loginEmail = oi.contactEmail || oi.buyerEmail || null;
      if (!existingLogin && loginEmail) {
        const tenantRow = await db
          .selectFrom("tenant")
          .select("display_name")
          .where("id", "=", conv.tenantId)
          .executeTakeFirst();
        // ADR-0402 "A": the login only — its password link travels in the ONE activation
        // letter (activationMail.ts), sent after the subscription exists, not in a second letter.
        const login = await issueTenantLogin(
          conv.tenantId,
          tenantRow?.display_name ?? "oldalam",
          loginEmail,
        );
        console.log(
          `[payment] tenant-belépés kiadva · ${login.username} → ${login.contactEmail} (a jelszó-link az aktiváló levélben megy)`,
        );
      } else if (!existingLogin) {
        console.warn(
          `[payment] activate ${orderIntentId}: nincs e-mail-cím (sem a prospecten, sem a rendelésen) — a tenant-belépést az operátornak kell kiadnia`,
        );
      }
    } catch (e) {
      console.error(
        `[payment] tenant-belépés kiadása SIKERTELEN (a site él, kézzel pótolandó): ${(e as Error).message}`,
      );
    }
    return true;
  } catch (e) {
    console.error(`[payment] activate ${orderIntentId} hiba: ${(e as Error).message}`);
    return false;
  }
}

/** What the buyer needs right after paying: where their site lives and how to get in. */
export interface ActivationSummary {
  readonly businessName: string;
  /**
   * The tenant this activation produced.
   *
   * ⛔ NOT the same as `order_intent.tenant_id`: for a FIRST purchase that column
   * is NULL, because the tenant is born during activation and is found through the
   * lead. Measured 2026-09-20 on the confirmation page's site preview — keying it
   * off the order would have blanked the preview for exactly the new customers it
   * was built for, while working fine for upsells.
   */
  readonly tenantId: string | null;
  /** Public URL of the live site (<slug>.citoviso.com), or null if not live yet. */
  readonly siteUrl: string | null;
  /** Login username (the credentials mail carries the password). */
  readonly username: string | null;
  /** Where the credentials were sent. */
  readonly contactEmail: string | null;
  /**
   * The owner's login existed BEFORE this payment was started — a free trial being
   * continued (ADR-0344). Activation then issues no login and sends no credentials
   * mail (only a missing tenant_user gets one), so the confirmation must not say it
   * did (Elek 4, 2026-10-10: „Elküldtük a belépési adatait” after a continuation).
   */
  readonly accountExisted: boolean;
  /**
   * Charged amount (HUF) — the buyer must see WHAT was taken on the result page
   * itself, not first in the invoice mail (Elek FK-005a HIBA, 2026-09-05).
   */
  readonly amount: number | null;
  /**
   * The STANDING obligation the buyer just took on (checkout-fullscreen ⑪).
   *
   * Measured defect: the confirmation acknowledged the 74 925 Ft charge and said
   * nothing about the next one — that it comes automatically, WHEN, or that it is
   * 99 900 Ft because the discount was one-off (+33%). A buyer who only reads this
   * screen would learn about the renewal from their bank statement.
   *
   * Computed the way billing.ts actually mints the renewal (list price over the
   * renewable modules + the never-discounted domain fee for the cycle), so this is
   * the real figure, not an estimate. Null when no subscription exists yet.
   */
  readonly renewal: {
    /** ISO date (YYYY-MM-DD) of the current period's end = the next charge. */
    readonly date: string;
    readonly amount: number;
    readonly period: "monthly" | "annual";
  } | null;
  /**
   * ADR-0402 "A" ②: the own domain's state — the confirmation says the same sentence as the
   * activation letter (domainStateText). Null = none ordered.
   */
  readonly domain: OwnerDomainView | null;
}

/**
 * What the NEXT charge will be, computed exactly as billing.ts mints it
 * (mintRenewalOrder: list price over the renewable modules + the domain fee for
 * the cycle). ⛔ Deliberately not a simplified copy: a confirmation that promises
 * one number while the timer charges another is the defect, not the cure.
 *
 * Best-effort — a failure here must never break the confirmation screen, so it
 * returns null and the page falls back to wording that promises no figure.
 */
async function renewalPreview(tenantId: string): Promise<ActivationSummary["renewal"]> {
  try {
    const sub = await db
      .selectFrom("subscription")
      .select(["billing_period", "pending_period", "pricing_region"])
      .where("tenant_id", "=", tenantId)
      .executeTakeFirst();
    // The DATE the buyer was promised at checkout comes from ONE definition
    // (ADR-0080 ①) — the same one the configurator reads before the money moves,
    // so the two screens cannot drift (Elek FK-005a H-1).
    const date = await nextChargeDate(tenantId);
    if (!sub || !date) return null;
    const period = (sub.pending_period ?? sub.billing_period) as "monthly" | "annual";
    const months = period === "annual" ? 12 : 1;
    const moduleIds = await renewableModuleIds(tenantId);
    const region = sub.pricing_region;
    const listPrice = period === "annual" ? computeAnnual(moduleIds, region) : computeMonthly(moduleIds, region);
    // 3/10: a forecast — a beszerzés still running counts (the mint bills only a held name).
    const domain = await domainFeeForRenewal(tenantId, months, region, { forecast: true });
    return {
      date,
      amount: listPrice + (domain?.fee ?? 0),
      period,
    };
  } catch (e) {
    console.error(`[payment] megújulás-előnézet hiba (${tenantId}): ${(e as Error).message}`);
    return null;
  }
}

/**
 * Post-payment summary for the buyer's confirmation screen, resolved from the
 * gateway reference. Read-only; returns nulls rather than throwing, so the
 * confirmation page always renders.
 */
export async function getActivationSummary(gatewayRef: string): Promise<ActivationSummary | null> {
  const row = await db
    .selectFrom("payment")
    .innerJoin("order_intent", "order_intent.id", "payment.order_intent_id")
    .innerJoin("prospect", "prospect.id", "order_intent.prospect_id")
    .innerJoin("lead", "lead.id", "prospect.lead_id")
    .leftJoin("tenant", "tenant.lead_id", "lead.id")
    .leftJoin("site", "site.tenant_id", "tenant.id")
    .leftJoin("tenant_user", "tenant_user.tenant_id", "tenant.id")
    .select([
      "lead.name as businessName",
      "site.slug as slug",
      "site.status as siteStatus",
      "site.custom_domain as customDomain",
      "tenant_user.username as username",
      "tenant_user.contact_email as tenantEmail",
      "tenant_user.created_at as userCreatedAt",
      "prospect.contact_email as prospectEmail",
      "payment.amount as amount",
      "payment.created_at as paymentCreatedAt",
      "tenant.id as tenantId",
      "order_intent.id as orderIntentId",
    ])
    .where("payment.gateway_ref", "=", gatewayRef)
    .executeTakeFirst();
  if (!row) return null;
  return {
    renewal: row.tenantId ? await renewalPreview(row.tenantId) : null,
    domain: row.tenantId ? await ownerDomainState(row.tenantId, row.orderIntentId).catch(() => null) : null,
    businessName: row.businessName,
    tenantId: row.tenantId ?? null,
    siteUrl:
      row.siteStatus === "live"
        ? tenantSiteUrl(config.publicSiteUrl, row.slug, row.customDomain)
        : null,
    username: row.username ?? null,
    contactEmail: row.tenantEmail ?? row.prospectEmail ?? null,
    // A first purchase creates the login during activation, i.e. AFTER the payment
    // row; a login older than the payment was there already (trial continuation).
    accountExisted:
      row.userCreatedAt != null &&
      new Date(row.userCreatedAt as unknown as string).getTime() <
        new Date(row.paymentCreatedAt as unknown as string).getTime(),
    amount: row.amount ?? null,
  };
}

// The old lead-keyed deactivate() is gone (ADR-0080): non-payment now walks the
// notified dunning ladder in billing.ts (freeze at T+10, cancel at T+30), and the
// state transitions live in subscription.ts — a silent suspend has no caller left.
