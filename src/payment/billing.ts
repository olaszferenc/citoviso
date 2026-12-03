// Recurring billing (ADR-0080) — the tenant-anchored renewal loop + dunning ladder.
//
// REPLACES the order-level Slice-3 skeleton: renewals now hang off the tenant's
// ONE subscription (anchor day), every monthly module folds into one invoice, and
// non-payment walks a fixed, notified ladder instead of a silent deactivate:
//
//   T−3  pre_notice     e-mail: "megújul, ennyi lesz"
//   T    charge         renewal order + pay-link e-mail (auto-terhelés: slice ⑤)
//   T+3  reminder       e-mail + ugyanaz a pay-link
//   T+7  final_warning  e-mail + SMS: "T+10-kor felfüggesztjük"
//   T+10 freeze         site → suspended (vendégnek 503-lap), admin él, fizetés = azonnali thaw
//   T+30 cancel         subscription lezárva, site → deactivated
//
// Idempotent by dunning_event (unique per cycle+step+channel): the daily timer
// may re-run, crash and resume — a step fires once. When the timer missed days,
// only the HIGHEST due step is sent (no 4-mail burst after an outage), but the
// STATE transitions (past_due → frozen → cancelled) always catch up.
//
// `now` is injected so the whole ladder is testable (scripts/billing-cycle.ts --now=…).

import { db } from "../db/client.js";
import { getEmailSender } from "../email/sender.js";
import {
  buildFinalWarningSmsText,
  buildGuaranteeFreeMonthsEmail,
  buildRenewalChargeEmail,
  buildRenewalFinalWarningEmail,
  buildRenewalPreNoticeEmail,
  buildRenewalReminderEmail,
  buildSiteFrozenEmail,
  buildSubscriptionCancelledEmail,
} from "../email/billingEmail.js";
import { langForTenant, prepareMailLang } from "../i18n/mail.js";
import { formatMinor } from "../text/money.js";
import { MODULE_CATALOG } from "../modules.js";
import { getDisabledModules } from "../moduleSales.js";
import { getTenantModules, isBilledModule } from "../tenant/modules.js";
import {
  applyDuePriceChanges,
  computeAnnualAt,
  computeMonthlyAt,
  getAnnualFreeMonths,
  getModulePrice,
  loadPricing,
  domainFeeForCycle,
} from "../pricing.js";
import { sendSms } from "../sms/sender.js";
import { logTenantMessage } from "../tenant/messages.js";
import { billingEmails } from "../billing/partner.js";
import { chargeRenewalWithToken, requestPayment } from "./service.js";
import { addMonths, cancelSubscription } from "./subscription.js";
import { applyOffer, bestActiveCouponForTenant } from "./offers.js";
import { testChargeForTenant } from "./testCharge.js";
import { payEntryUrl } from "./payEntryUrl.js";
import { phoneChannelAllowed, phoneChannelRefusal } from "../sms/countryChannel.js";
import { guaranteeTermsUrl, markGuaranteeNotified, takeGuaranteeFreePeriod, type GuaranteeFreePeriod } from "../guarantee.js";

type DunningStep = "pre_notice" | "charge" | "reminder" | "final_warning" | "freeze" | "cancel";

/** Day offsets relative to T = current_period_end (ADR-0080 ⑤). */
const LADDER: ReadonlyArray<{ step: DunningStep; offset: number }> = [
  { step: "pre_notice", offset: -3 },
  { step: "charge", offset: 0 },
  { step: "reminder", offset: 3 },
  { step: "final_warning", offset: 7 },
  { step: "freeze", offset: 10 },
  { step: "cancel", offset: 30 },
];

const FREEZE_OFFSET = 10;
const CANCEL_OFFSET = 30;
/** The deadline the tenant-admin must SHOW: after this many days past the due
 *  date the unpaid cycle closes for good. Exported so the screen and the ladder
 *  cannot drift apart — one number, one home. */
export const DUNNING_CANCEL_OFFSET_DAYS = CANCEL_OFFSET;

export interface BillingCycleResult {
  readonly renewalOrders: number;
  readonly notified: number;
  readonly frozen: number;
  readonly cancelled: number;
}

/** Whole calendar days from `from` to `to` (LOCAL midnights; negative = before).
 *  Local on purpose: a Postgres `date` arrives as local midnight (UTC 22:00 the
 *  day before) — UTC floors would shift every ladder day and every printed date
 *  by one. */
function daysBetween(from: Date, to: Date): number {
  const a = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const b = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b - a) / 86_400_000);
}

/** YYYY-MM-DD from LOCAL components (see daysBetween). */
function isoDate(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function toDate(v: unknown): Date {
  return new Date(v as string | number | Date);
}


interface SubRow {
  readonly id: string;
  readonly tenantId: string;
  readonly displayName: string;
  readonly billingPeriod: "monthly" | "annual";
  /** ADR-0088 §8: armed monthly→annual switch — the NEXT minted renewal bills this. */
  readonly pendingPeriod: "monthly" | "annual" | null;
  readonly periodEnd: Date;
  readonly status: "active" | "past_due" | "frozen" | "cancelled";
  readonly cancelAtPeriodEnd: boolean;
  /** ADR-0080 ④: 'token' = auto-charge first; 'invoice' = pay-link + dunning. */
  readonly paymentMethod: "invoice" | "token";
  readonly recurrenceToken: string | null;
  readonly recurrenceTraceId: string | null;
  /** 0135 (ADR-0443): the region/currency the customer bought in — every renewal price. */
  readonly pricingRegion: string;
  readonly currency: string;
}

/**
 * The modules the NEXT period bills: active, monthly-billed, not leaving at the
 * period end. 'once' modules (ADR-0063) never renew; spine rides in the base fee.
 * Exported for the ADR-0093 free-domain rule: the tenant's monthly package total
 * (computeMonthly over this set) decides whether the domain's yearly fee is waived.
 */
export async function renewableModuleIds(tenantId: string): Promise<string[]> {
  // ⛔ ONE PREDICATE, and it is isBilledModule() (ADR-0196, the finding: ADR-0192 ⑧.6).
  // This used to re-implement "is this a line on the next invoice?" inline — and the
  // copy was missing the SUPERSESSION leg, so a superseded module would renew forever
  // while rendering nothing. It agrees with the canonical rule today only by accident:
  // the catalog's single supersession (enquiry ← booking) is spine AND 0 Ft, so the
  // `!spine` clause happens to cover it. The next non-spine supersession would have
  // billed for a section the page cannot show — the exact harm isBilledModule() names.
  const mv = await getTenantModules(tenantId);
  return mv.modules
    .filter(isBilledModule)
    .map((m) => m.id)
    .sort();
}

/**
 * ADR-0109 ①: the custom domain's fee for THIS renewal cycle — the flat monthly
 * fee times the cycle length. Every cycle collects it, for as long as we hold the
 * name; there is no anniversary window any more (that was ADR-0100's answer to a
 * YEARLY fee, and it died with the yearly fee), and no waiver (ADR-0093 ② is
 * superseded: the threshold is now an ENTRY condition checked at order time, not
 * a discount that re-resolves here).
 *
 * What still guards the buyer: we only bill for a domain we ACTUALLY hold — a
 * failed or never-started beszerzés must not charge anyone (§B.17).
 */
export async function domainFeeForRenewal(
  tenantId: string,
  cycleMonths: number,
  /** The subscription's pricing region (ADR-0443) — the fee is in its currency. */
  region: string,
  /**
   * 3/10 (Elek HR, „26,94 € → 24,38 €”): a SCREEN or LETTER that forecasts the next charge
   * also counts a beszerzés that is still running (pending → setup_retry) — the order
   * charged the fee and promised it on the next cycle, and the name is on its way. The
   * renewal MINT never passes this: it bills only a name we actually hold (§B.17), so a
   * purchase that fails before the date is not charged, and its failure letter says so.
   */
  opts: { forecast?: boolean } = {},
): Promise<{ fee: number; domain: string } | null> {
  const site = await db
    .selectFrom("site")
    .select(["custom_domain", "custom_domain_status"])
    .where("tenant_id", "=", tenantId)
    .executeTakeFirst();
  let domain: string | null = null;
  if (site?.custom_domain && ["registered", "dns_pending", "tls_pending", "live"].includes(site.custom_domain_status)) {
    domain = site.custom_domain;
  } else if (opts.forecast && site?.custom_domain_status !== "live") {
    const running = await db
      .selectFrom("domain_provisioning")
      .select("domain")
      .where("tenant_id", "=", tenantId)
      .where("status", "not in", ["live", "failed"])
      .orderBy("created_at", "desc")
      .executeTakeFirst();
    domain = running?.domain ?? null;
  }
  if (!domain) return null;

  // ADR-0360: per ending, and 0 while the tenant's modules are package content — so a
  // tenant who downgrades below the domain-carrying package starts paying the fee on the
  // next cycle, and one who upgrades stops. The off-sale modules cannot be bought, so they
  // do not count against the set (the same reading the order path uses).
  const fee = domainFeeForCycle(cycleMonths, region, {
    domain,
    modules: await renewableModuleIds(tenantId),
    disabled: await getDisabledModules(),
  });
  return fee > 0 ? { fee, domain } : null;
}

/** B-opció additions whose first fee this cycle collects (ADR-0080 ③) — the
 *  lines the welcome coupon may discount (ADR-0088 §6). */
async function firstChargeModuleIds(tenantId: string): Promise<string[]> {
  const rows = await db
    .selectFrom("module_entitlement")
    .select("module")
    .where("tenant_id", "=", tenantId)
    .where("active", "=", true)
    .where("awaiting_first_charge", "=", true)
    .execute();
  return rows.map((r) => r.module);
}

/**
 * The buyer identity a renewal order carries (0029: no invoice without a
 * declared buyer — and a renewal has no checkout form to declare on). Source of
 * truth: the last order that HAS a declaration (type, VAT treatment, VIES trail),
 * overlaid with the PARTNER record's legal name/tax/address where one exists —
 * the partner is operator-maintained and survives address changes, the order is
 * frozen at its purchase. No declaration anywhere → null, and the caller leaves
 * the invoice to manual issuing (loudly), never fabricates a buyer (ADR-0055).
 */
async function renewalBuyerBlock(
  tenantId: string,
): Promise<Record<string, unknown> | null> {
  const tpl = await db
    .selectFrom("order_intent")
    .leftJoin("prospect", "prospect.id", "order_intent.prospect_id")
    .leftJoin("tenant", "tenant.lead_id", "prospect.lead_id")
    .select([
      "order_intent.buyer_type as buyer_type",
      "order_intent.buyer_name as buyer_name",
      "order_intent.buyer_tax_number as buyer_tax_number",
      "order_intent.buyer_eu_vat_number as buyer_eu_vat_number",
      "order_intent.buyer_country as buyer_country",
      "order_intent.buyer_zip as buyer_zip",
      "order_intent.buyer_city as buyer_city",
      "order_intent.buyer_address as buyer_address",
      "order_intent.buyer_email as buyer_email",
      "order_intent.vat_treatment as vat_treatment",
      "order_intent.buyer_vies_status as buyer_vies_status",
      "order_intent.buyer_vies_checked_at as buyer_vies_checked_at",
      "order_intent.buyer_vies_name as buyer_vies_name",
    ])
    .where((eb) =>
      eb.or([eb("order_intent.tenant_id", "=", tenantId), eb("tenant.id", "=", tenantId)]),
    )
    .where("order_intent.buyer_name", "is not", null)
    .orderBy("order_intent.created_at", "desc")
    .executeTakeFirst();
  if (!tpl) return null;

  const partner = await db
    .selectFrom("partner")
    .select(["name", "tax_number", "eu_vat_number", "country", "zip", "city", "address", "email"])
    .where("tenant_id", "=", tenantId)
    .where("active", "=", true)
    .executeTakeFirst();

  return {
    buyer_type: tpl.buyer_type,
    buyer_name: partner?.name ?? tpl.buyer_name,
    buyer_tax_number: partner?.tax_number ?? tpl.buyer_tax_number,
    buyer_eu_vat_number: partner?.eu_vat_number ?? tpl.buyer_eu_vat_number,
    buyer_country: partner?.country ?? tpl.buyer_country,
    buyer_zip: partner?.zip ?? tpl.buyer_zip,
    buyer_city: partner?.city ?? tpl.buyer_city,
    buyer_address: partner?.address ?? tpl.buyer_address,
    buyer_email: partner?.email ?? tpl.buyer_email,
    vat_treatment: tpl.vat_treatment,
    buyer_vies_status: tpl.buyer_vies_status,
    buyer_vies_checked_at: tpl.buyer_vies_checked_at,
    buyer_vies_name: tpl.buyer_vies_name,
  };
}

/**
 * Find (or create) the renewal order covering the period that starts at T.
 * Identity = (tenant, renewal_period_start): the timer may tick many times
 * within one cycle and must keep talking about the same invoice.
 *
 * Returns null when the period bills 0 — then the period simply advances
 * (a free tenant is never dunned).
 */
async function findOrCreateRenewalOrder(
  sub: SubRow,
): Promise<{ id: string; price: number; period: "monthly" | "annual" } | null> {
  // Elek P-4: a cancelled subscription has no next period to sell — no order, from any caller
  // (the ladder, the harness door mintRenewalForTenant).
  if (sub.cancelAtPeriodEnd) return null;
  const periodStart = sub.periodEnd;
  const existing = await db
    .selectFrom("order_intent")
    .select(["id", "price", "billing_period"])
    .where("kind", "=", "renewal")
    .where("tenant_id", "=", sub.tenantId)
    .where("renewal_period_start", "=", periodStart)
    .executeTakeFirst();
  if (existing) {
    // An already-minted order is the truth for ITS cycle (an armed switch does
    // not rewrite it — it lands on the next mint; see setPendingBillingPeriod).
    return { id: existing.id, price: existing.price ?? 0, period: existing.billing_period };
  }

  // ADR-XXXX (tulaj 2026-12-03): the direct-guest guarantee. The first renewal after the guarantee window decides
  // it (our measurement: booking request / enquiry on the site); when no guest came, THIS period runs free for the
  // country's free months — the period advances with no order and no charge (not a credit), and the owner is told.
  // An already-minted order (above) stays the truth for its cycle.
  const free = await takeGuaranteeFreePeriod(sub.tenantId, isoDate(periodStart), new Date());
  if (free) {
    await notifyGuaranteeFree(sub, free).catch((e) =>
      console.error(`[billing] ${sub.displayName}: garancia-értesítő HIBA:`, (e as Error).message), // i18n-exempt: operátori napló
    );
    return null;
  }

  const moduleIds = await renewableModuleIds(sub.tenantId);
  // ADR-0443: the subscription's OWN region — the customer renews in the currency they
  // bought in. „Országok / Árazás” 5. fázis (0156, B — owner 2026-11-26): at the list price valid on the
  // PERIOD'S START day (pricing.computeMonthlyAt), not today's: a scheduled raise dated D charges the first
  // renewal whose period starts on/after D, whenever its order is minted; a cut is already in the tables.
  const region = sub.pricingRegion;
  // ADR-0088 §8: an armed switch takes effect HERE — the next minted renewal
  // bills the pending period; the subscription row adopts it when this order
  // is paid (applyRenewalPaid).
  const period = sub.pendingPeriod ?? sub.billingPeriod;
  const months = period === "annual" ? 12 : 1;
  const listPrice =
    period === "annual" ? computeAnnualAt(moduleIds, region, isoDate(periodStart)) : computeMonthlyAt(moduleIds, region, isoDate(periodStart));
  // ADR-0109 ①: the saját-cím fee rides EVERY cycle (monthly fee x cycle months).
  // Never coupon-discounted — pass-through registrar cost (ADR-0109 ⑥).
  const domainDue = await domainFeeForRenewal(sub.tenantId, months, region);
  const domainFee = domainDue?.fee ?? 0;

  if (listPrice + domainFee <= 0) {
    await db
      .updateTable("subscription")
      .set({
        current_period_start: periodStart,
        current_period_end: addMonths(periodStart, months),
        updated_at: new Date() as unknown as never,
      })
      .where("id", "=", sub.id)
      .execute();
    return null;
  }

  // ADR-0088 §6: the welcome coupon discounts the transaction that BUYS a
  // module — under the B-opció that is the module's FIRST charge, and it lands
  // on this renewal. Only the first-charge lines get the percent; the base fee
  // and the already-owned modules renew at list price (the coupon belongs to
  // the purchase, never to the subscription).
  let price = listPrice;
  let offerId: string | null = null;
  const firstCharge = (await firstChargeModuleIds(sub.tenantId)).filter((id) =>
    moduleIds.includes(id),
  );
  if (firstCharge.length) {
    const coupon = await bestActiveCouponForTenant(sub.tenantId);
    if (coupon) {
      const billedMonths = period === "annual" ? 12 - getAnnualFreeMonths(region) : 1;
      const lineSum =
        firstCharge.reduce((s, id) => s + getModulePrice(id, region), 0) * billedMonths;
      const discount = lineSum - applyOffer(lineSum, coupon);
      if (discount > 0) {
        price = listPrice - discount;
        offerId = coupon.id;
        console.log(
          `[offer] kupon (−${coupon.percent}%) a modul-első-díjra · ${sub.displayName} · ` +
            `${firstCharge.join(", ")} · −${formatMinor(discount, sub.currency)}`,
        );
      }
    }
  }

  const prospect = await db
    .selectFrom("prospect")
    .innerJoin("tenant", "tenant.lead_id", "prospect.lead_id")
    .select("prospect.id as id")
    .where("tenant.id", "=", sub.tenantId)
    .executeTakeFirst();
  if (!prospect) {
    console.error(`[billing] tenant ${sub.tenantId}: nincs prospect — renewal order nem hozható létre`);
    return null;
  }

  const buyer = await renewalBuyerBlock(sub.tenantId);
  if (!buyer) {
    console.error(
      `[billing] ${sub.displayName}: nincs vevő-nyilatkozat egyetlen orderen sem — ` +
        `a megújulási számla KÉZI kiállítást igényel (0029/ADR-0055: vevőt nem fabrikálunk)`,
    );
  }

  // ADR-0498: a "[TESZT]" lead renews at the provider minimum — no domain line, no coupon derivation.
  const testCharge = await testChargeForTenant(sub.tenantId, sub.currency);
  const total = price + domainFee;
  const charged = testCharge ?? total;
  const row = await db
    .insertInto("order_intent")
    .values({
      prospect_id: prospect.id,
      kind: "renewal",
      tenant_id: sub.tenantId,
      pricing_region: region,
      currency: sub.currency,
      modules: JSON.stringify(moduleIds),
      price: charged,
      billing_period: period,
      status: "submitted",
      submitted_at: new Date(),
      renewal_period_start: periodStart,
      renewal_period_end: addMonths(periodStart, months),
      // ADR-0100: the fee is its own invoice line; the name says which domain.
      ...(domainDue && testCharge === null ? { domain_fee: domainFee, domain_name: domainDue.domain } : {}),
      ...(offerId && testCharge === null ? { offer_id: offerId, list_price: listPrice + domainFee } : {}),
      ...(buyer ?? {}),
    } as never)
    .returning("id")
    .executeTakeFirstOrThrow();
  console.log(
    `[billing] renewal order · ${sub.displayName} · ${formatMinor(total, sub.currency)}` +
      (domainDue ? ` (ebből saját cím: ${formatMinor(domainFee, sub.currency)} — ${domainDue.domain})` : "") +
      ` · ${isoDate(periodStart)} →`,
  );
  return { id: row.id, price: total, period };
}

/** Has this (cycle, step, channel) already fired? */
async function stepDone(
  orderIntentId: string,
  step: DunningStep,
  channel: "email" | "sms" | "system",
): Promise<boolean> {
  const row = await db
    .selectFrom("dunning_event")
    .select("id")
    .where("order_intent_id", "=", orderIntentId)
    .where("step", "=", step)
    .where("channel", "=", channel)
    .executeTakeFirst();
  return !!row;
}

async function recordStep(
  subscriptionId: string,
  orderIntentId: string,
  step: DunningStep,
  channel: "email" | "sms" | "system",
): Promise<void> {
  await db
    .insertInto("dunning_event")
    .values({ subscription_id: subscriptionId, order_intent_id: orderIntentId, step, channel })
    .onConflict((oc) => oc.columns(["order_intent_id", "step", "channel"]).doNothing())
    .execute();
}

/** Billing-contact phone for the SMS leg (partner_contact → partner). */
async function billingPhone(tenantId: string): Promise<string | null> {
  const contact = await db
    .selectFrom("partner_contact")
    .innerJoin("partner", "partner.id", "partner_contact.partner_id")
    .select("partner_contact.phone as phone")
    .where("partner.tenant_id", "=", tenantId)
    .where("partner_contact.kind", "=", "billing")
    .where("partner_contact.active", "=", true)
    .where("partner_contact.phone", "is not", null)
    .orderBy("partner_contact.is_primary", "desc")
    .executeTakeFirst();
  if (contact?.phone) return contact.phone;
  const partner = await db
    .selectFrom("partner")
    .select("phone")
    .where("tenant_id", "=", tenantId)
    .executeTakeFirst();
  return partner?.phone ?? null;
}

/**
 * Advance every subscription as of `now`: create due renewal orders, walk the
 * dunning ladder, freeze/cancel what ran out. Safe to re-run any number of times.
 */
/**
 * ADR-0088 ⑨ harness support: mint (or find) the renewal order for ONE tenant,
 * without walking anyone else's ladder. The dev Postgres is shared by every
 * worktree, so a full runBillingCycle from a test script would mint orders and
 * fire dunning mail for other sessions' tenants — this is the scoped door.
 */
export async function mintRenewalForTenant(
  tenantId: string,
  now: Date,
): Promise<{ orderIntentId: string | null; price: number | null }> {
  await loadPricing();
  const raw = await db
    .selectFrom("subscription")
    .innerJoin("tenant", "tenant.id", "subscription.tenant_id")
    .select([
      "subscription.id as id",
      "subscription.tenant_id as tenantId",
      "tenant.display_name as displayName",
      "subscription.billing_period as billingPeriod",
      "subscription.pending_period as pendingPeriod",
      "subscription.current_period_end as periodEnd",
      "subscription.status as status",
      "subscription.cancel_at_period_end as cancelAtPeriodEnd",
      "subscription.payment_method as paymentMethod",
      "subscription.recurrence_token as recurrenceToken",
      "subscription.recurrence_trace_id as recurrenceTraceId",
      "subscription.pricing_region as pricingRegion",
      "subscription.currency as currency",
    ])
    .where("subscription.tenant_id", "=", tenantId)
    .executeTakeFirst();
  if (!raw) return { orderIntentId: null, price: null };
  void now; // the order covers current_period_end; `now` only matters to the ladder
  const sub: SubRow = { ...raw, periodEnd: toDate(raw.periodEnd) } as SubRow;
  const order = await findOrCreateRenewalOrder(sub);
  return { orderIntentId: order?.id ?? null, price: order?.price ?? null };
}

export async function runBillingCycle(
  now: Date,
  opts?: {
    /**
     * Restrict the tick to ONE tenant. Dev/test capability (FK-006 time travel):
     * the shared dev DB holds several tenants, and an injected --now years ahead
     * must not fast-forward everyone else's ladder. Prod never passes it.
     */
    readonly tenantId?: string;
  },
): Promise<BillingCycleResult> {
  await loadPricing();
  // 0156: a scheduled raise whose day has come goes into the tables first (every other reader — the public
  // price, the configurator, the offer — then sees it as the plain table price). Not on a one-tenant test run.
  if (!opts?.tenantId) {
    const applied = await applyDuePriceChanges(isoDate(now));
    if (applied) console.log(`[billing] ${applied} ütemezett árváltozás életbe lépett (${isoDate(now)})`); // i18n-exempt: operátori napló
    // The yearly holiday top-up of the rows filled from the automatic source (holidaySource.ts) — a failure never stops billing.
    const { topUpHolidays } = await import("../holidaySource.js");
    const topped = await topUpHolidays(isoDate(now)).catch((e) => {
      console.error(`[billing] ünnepnap-frissítés hiba: ${(e as Error).message}`); // i18n-exempt: operátori napló
      return 0;
    });
    if (topped) console.log(`[billing] ${topped} ország ünnepnapjai kiegészítve a forrásból`); // i18n-exempt: operátori napló
  }
  const result = { renewalOrders: 0, notified: 0, frozen: 0, cancelled: 0 };

  let subsQ = db
    .selectFrom("subscription")
    .innerJoin("tenant", "tenant.id", "subscription.tenant_id")
    .select([
      "subscription.id as id",
      "subscription.tenant_id as tenantId",
      "tenant.display_name as displayName",
      "subscription.billing_period as billingPeriod",
      "subscription.pending_period as pendingPeriod",
      "subscription.current_period_end as periodEnd",
      "subscription.status as status",
      "subscription.cancel_at_period_end as cancelAtPeriodEnd",
      "subscription.payment_method as paymentMethod",
      "subscription.recurrence_token as recurrenceToken",
      "subscription.recurrence_trace_id as recurrenceTraceId",
      "subscription.pricing_region as pricingRegion",
      "subscription.currency as currency",
    ])
    .where("subscription.status", "!=", "cancelled");
  if (opts?.tenantId) subsQ = subsQ.where("subscription.tenant_id", "=", opts.tenantId);
  const subs = await subsQ.execute();

  for (const raw of subs) {
    const sub: SubRow = { ...raw, periodEnd: toDate(raw.periodEnd) } as SubRow;
    try {
      const changed = await advanceOne(sub, now, result);
      if (changed) result.notified += changed;
    } catch (err) {
      // One broken tenant must not stall everyone else's ladder.
      console.error(`[billing] ${sub.displayName} (${sub.tenantId}) HIBA:`, err);
    }
  }
  return result;
}

/** Returns how many notifications went out for this subscription (0 or 1). */
async function advanceOne(
  sub: SubRow,
  now: Date,
  result: { renewalOrders: number; frozen: number; cancelled: number },
): Promise<number> {
  const offset = daysBetween(sub.periodEnd, now);

  // The tenant asked to stop: at the period end the subscription closes without
  // any dunning — there is nothing to collect (ADR-0080 ③).
  // Elek P-4 (2026-10-14): BEFORE the period end the ladder must not run either. The guard
  // used to hold only from T on, so at T−3 a cancelled subscription still minted a renewal
  // order and mailed „Előfizetése hamarosan megújul” — a charge promised after the owner
  // was told „zárul, nem terhelünk”.
  if (sub.cancelAtPeriodEnd) {
    if (offset >= 0) {
      await cancelSubscription(sub.tenantId, "tenant_cancelled");
      result.cancelled++;
    }
    return 0;
  }

  const dueSteps = LADDER.filter((l) => offset >= l.offset);
  if (!dueSteps.length) return 0;

  const order = await findOrCreateRenewalOrder(sub);
  if (!order) return 0; // free period — advanced silently
  result.renewalOrders++;

  // ── ADR-0080 ④: token-first. At T the stored token is charged, payer absent;
  //    success advances the period (settled inside), so the ladder never starts.
  //    Failure falls through LOUDLY to the pay-link + dunning path — the token
  //    stays for the next cycle, this cycle collects by hand. One attempt per
  //    tick, and only while a charge attempt is meaningful (before freeze).
  if (
    offset >= 0 &&
    offset < FREEZE_OFFSET &&
    sub.paymentMethod === "token" &&
    sub.recurrenceToken &&
    !(await stepDone(order.id, "charge", "system"))
  ) {
    const outcome = await chargeRenewalWithToken(order.id, sub.recurrenceToken, sub.recurrenceTraceId);
    if (outcome === "paid") {
      await recordStep(sub.id, order.id, "charge", "system");
      console.log(`[billing] auto-terhelés OK · ${sub.displayName} · ${formatMinor(order.price, sub.currency)}`);
      return 0; // the invoice e-mail is the confirmation; no dunning mail
    }
    if (outcome === "pending") {
      console.log(`[billing] auto-terhelés folyamatban (callback rendezi) · ${sub.displayName}`);
      return 0;
    }
    console.error(
      `[billing] auto-terhelés SIKERTELEN → fizetőlink + dunning erre a ciklusra · ${sub.displayName}`,
    );
  }

  // ── state transitions always catch up (independent of notifications) ──
  if (offset >= CANCEL_OFFSET) {
    if (!(await stepDone(order.id, "cancel", "system"))) {
      await cancelSubscription(sub.tenantId, "non_payment");
      await recordStep(sub.id, order.id, "cancel", "system");
      result.cancelled++;
      await notify(sub, order, "cancel", null);
    }
    return 1;
  }
  if (offset >= 0 && sub.status === "active") {
    await db
      .updateTable("subscription")
      .set({ status: "past_due", updated_at: new Date() as unknown as never })
      .where("id", "=", sub.id)
      .execute();
  }
  let frozeNow = false;
  if (offset >= FREEZE_OFFSET && sub.status !== "frozen") {
    if (!(await stepDone(order.id, "freeze", "system"))) {
      await db
        .updateTable("site")
        .set({ status: "suspended" })
        .where("tenant_id", "=", sub.tenantId)
        .where("status", "=", "live")
        .execute();
      await db
        .updateTable("subscription")
        .set({ status: "frozen", frozen_at: now, updated_at: new Date() as unknown as never })
        .where("id", "=", sub.id)
        .execute();
      await recordStep(sub.id, order.id, "freeze", "system");
      result.frozen++;
      frozeNow = true;
      console.warn(`[billing] FAGYASZTVA (T+${offset}) · ${sub.displayName}`);
    }
  }

  // ── notification: only the HIGHEST due, not-yet-sent step ──
  const highest = [...dueSteps].reverse().find((l) => l.step !== "cancel");
  if (!highest) return 0;
  // freeze already notified as part of the transition tick? No: the freeze mail
  // goes out with the transition; later ticks stay silent until 'cancel'.
  if (highest.step === "freeze" && !frozeNow) return 0;
  if (await stepDone(order.id, highest.step, "email")) return 0;

  return await notify(sub, order, highest.step, offset);
}

/** Build + send the step's e-mail (and the T+7 SMS twin); record what fired. */
/** ADR-XXXX: the free-months letter (once — tenant_guarantee.notified_at), logged with the tenant's messages. */
async function notifyGuaranteeFree(sub: SubRow, free: GuaranteeFreePeriod): Promise<void> {
  const recipients = await billingEmails(sub.tenantId);
  if (!recipients.length) {
    console.error(`[billing] ${sub.displayName}: nincs értesítési cím — a garancia ingyen hónapjai CSAK naplózva`); // i18n-exempt: operátori napló
    return;
  }
  const lang = await prepareMailLang(await langForTenant(sub.tenantId));
  for (const to of recipients) {
    const msg = buildGuaranteeFreeMonthsEmail({
      to,
      siteName: sub.displayName,
      lang,
      windowStart: free.windowStart,
      windowEnd: free.windowEnd,
      months: free.months,
      freeFrom: free.from,
      freeUntil: free.until,
      termsUrl: guaranteeTermsUrl(free.country),
    });
    await getEmailSender().send(msg);
    await logTenantMessage({ tenantId: sub.tenantId, channel: "email", kind: "invoice", subject: msg.subject, bodyText: msg.text, recipient: to });
  }
  await markGuaranteeNotified(sub.tenantId, new Date());
  console.log(`[billing] garancia: ${free.months} ingyen hónap (${free.from} – ${free.until}) → ${sub.displayName} · ${recipients.join(", ")}`); // i18n-exempt: operátori napló
}

async function notify(
  sub: SubRow,
  order: { id: string; price: number; period: "monthly" | "annual" },
  step: DunningStep,
  offset: number | null,
): Promise<number> {
  const recipients = await billingEmails(sub.tenantId);
  if (!recipients.length) {
    console.error(
      `[billing] ${sub.displayName}: nincs értesítési cím — a(z) ${step} lépcső CSAK naplózva`,
    );
    await recordStep(sub.id, order.id, step, "system");
    return 0;
  }

  const lang = await prepareMailLang(await langForTenant(sub.tenantId));
  // ⛔ The letter gets the NUMBER, not a string — the builder formats it (ADR-0144 ②).
  const amount = order.price;
  // ADR-0443: the currency the customer bought in (the order's amount is in it).
  const currency = sub.currency;
  // The covered-period text follows the ORDER being dunned, not the sub row —
  // with a switch armed the two can differ for one cycle (ADR-0088 §8).
  const months = order.period === "annual" ? 12 : 1;
  const dueDate = isoDate(sub.periodEnd);
  const freezeDate = isoDate(addDays(sub.periodEnd, FREEZE_OFFSET));
  const periodStart = dueDate;
  const periodEnd = isoDate(addMonths(sub.periodEnd, months));

  // Every step from 'charge' on carries the SAME pay-link (pending-reuse makes
  // requestPayment idempotent). The fulfillment gate inside requestPayment is
  // satisfied by construction: a subscription exists only for activated tenants.
  let payUrl: string | null = null;
  if (step !== "pre_notice") {
    const pay = await requestPayment(order.id);
    if (!pay) {
      console.error(`[billing] ${sub.displayName}: pay-link nem jött létre a(z) ${step} lépcsőhöz`);
      return 0;
    }
    // ⛔ The STABLE link, not pay.payUrl: these letters are read hours or days
    // later, and a gateway payment dies after its window (Barion: 30 min) —
    // measured 2026-09-26, "Lejárt fizetési tranzakció" from a mailed link.
    payUrl = payEntryUrl(pay.paymentId);
  }

  const base = { siteName: sub.displayName, amount, currency, dueDate, lang };
  let sent = 0;
  for (const to of recipients) {
    const msg =
      step === "pre_notice"
        ? buildRenewalPreNoticeEmail({
            ...base,
            to,
            autoCharge: sub.paymentMethod === "token" && !!sub.recurrenceToken,
          })
        : step === "charge"
          ? buildRenewalChargeEmail({
              ...base,
              to,
              payUrl: payUrl!,
              periodStart,
              periodEnd,
              // The T0 mail only fires on the manual path — with a stored token it
              // means the auto-charge JUST failed (advanceOne fell through here).
              cardChargeFailed: sub.paymentMethod === "token" && !!sub.recurrenceToken,
            })
          : step === "reminder"
            ? buildRenewalReminderEmail({ ...base, to, payUrl: payUrl!, periodStart, periodEnd, freezeDate })
            : step === "final_warning"
              ? buildRenewalFinalWarningEmail({ ...base, to, payUrl: payUrl!, periodStart, periodEnd, freezeDate })
              : step === "freeze"
                ? buildSiteFrozenEmail({ ...base, to, payUrl: payUrl!, periodStart, periodEnd })
                : buildSubscriptionCancelledEmail({ to, siteName: sub.displayName, lang });
    await getEmailSender().send(msg);
    // ADR-0084: the dunning ladder is the MOST important thing to be able to look
    // up later — "mit írtak, mielőtt felfüggesztettek?". dunning_event records that
    // the step fired; this records what it actually said.
    await logTenantMessage({
      tenantId: sub.tenantId,
      channel: "email",
      kind: "dunning",
      subject: msg.subject,
      bodyText: msg.text,
      recipient: to,
    });
    sent = 1;
  }
  await recordStep(sub.id, order.id, step, "email");
  console.log(
    `[billing] ${step}${offset === null ? "" : ` (T${offset >= 0 ? "+" : ""}${offset})`} → ${sub.displayName} · ${recipients.join(", ")}`,
  );

  // The T+7 warning gets the SMS twin (ADR-0080 ⑤/⑦) — a mailbox left unread is
  // exactly the case the freeze warning must survive.
  if (step === "final_warning" && payUrl && !(await stepDone(order.id, step, "sms"))) {
    const phone = await billingPhone(sub.tenantId);
    if (phone && !phoneChannelAllowed(phone, "sms")) {
      // NEMZETKÖZI C: the number's country has no SMS (HR: e-mail only) — the letter above
      // is the warning; nothing is stamped, nothing is logged as sent.
      console.warn(`[billing] ${sub.displayName}: ${phoneChannelRefusal(phone, "sms")} — az SMS-láb kimarad`); // i18n-exempt: operátori napló
    } else if (phone) {
      const smsText = buildFinalWarningSmsText({
        siteName: sub.displayName,
        freezeDate,
        payUrl,
        lang,
      });
      const r = await sendSms({ to: phone, text: smsText });
      if (r.provider !== "blocked") {
        await recordStep(sub.id, order.id, step, "sms");
        // ADR-0084: 'blocked' means it never went out — logging it would tell the
        // tenant we warned them when we did not.
        await logTenantMessage({
          tenantId: sub.tenantId,
          channel: "sms",
          kind: "dunning",
          // SMS has no subject; the view titles it from the body.
          subject: null,
          bodyText: smsText,
          recipient: phone,
        });
      }
    } else {
      console.warn(`[billing] ${sub.displayName}: nincs telefonszám — az SMS-láb kimarad`);
    }
  }
  return sent;
}

function addDays(d: Date, days: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + days);
  return out;
}
