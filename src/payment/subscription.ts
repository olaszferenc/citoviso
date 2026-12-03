// Subscription lifecycle (ADR-0080) — birth, renewal settlement, cancellation.
//
// One subscription per tenant, born at the FIRST paid payment: anchor = the paid
// date, and every monthly module folds into this single cycle from then on. The
// renewal engine (billing.ts) advances the dunning ladder; the state transitions
// money causes live HERE, so the webhook and the timer mutate through one door.
//
// Idempotent by construction (unique tenant_id + onConflict doNothing): the
// webhook may retry, the backfill (0039) may have run first — neither double-writes.
import { sql } from "kysely";
import { db } from "../db/client.js";
import { redeemOffer } from "./offers.js";
import { addIsoDays } from "../text/budapestTime.js";
import { announceRestore } from "./restoreNotice.js";
import { alertHeldCancellations, heldCancellations } from "../tenant/moduleRequirements.js";
import { tenantTimeZone } from "../tenant/timeZone.js";
import { isoDayIn } from "../text/zoneTime.js";

/**
 * Is the tenant's site switched off for non-payment right now (ADR-0080 ⑤, T+10)?
 *
 * ONE definition, because two purchase paths ask it (module add, one-off module
 * order) and a drifting copy would leave one of them selling (ADR-0119 ⑥).
 */
export async function isSubscriptionFrozen(tenantId: string): Promise<boolean> {
  const sub = await db
    .selectFrom("subscription")
    .select("status")
    .where("tenant_id", "=", tenantId)
    .executeTakeFirst();
  if (sub) return sub.status === "frozen";
  // ADR-0344: a lapsed card-less trial is paused the same way (site suspended, admin
  // alive) — and it has no subscription row, so the trial table answers. Continuing is
  // the trial's own checkout, never a module purchase on a paused site.
  const trial = await db
    .selectFrom("free_trial")
    .select("status")
    .where("tenant_id", "=", tenantId)
    .executeTakeFirst();
  return trial?.status === "lapsed";
}

/** Calendar-month arithmetic on a date (mirrors the 0039 backfill's interval math). */
export function addMonths(d: Date, months: number): Date {
  const out = new Date(d);
  out.setMonth(out.getMonth() + months);
  return out;
}

/** addMonths on a calendar day ("YYYY-MM-DD" → "YYYY-MM-DD"), the same overflow rule. */
export function addIsoMonths(day: string, months: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d));
  t.setUTCMonth(t.getUTCMonth() + months);
  return t.toISOString().slice(0, 10);
}

/**
 * ADR-0080 ①: the day the tenant's next charge falls on — their EXISTING
 * anniversary. Null when no subscription exists yet, i.e. the payment about to
 * happen is the one that will set the anchor.
 *
 * ⛔ ONE DEFINITION, because two screens promise this date to the same buyer.
 * Measured 2026-09-13 (Elek FK-005a H-1): the checkout said "a mai fizetéstől
 * számítva 2027. 09. 13." while the confirmation said 2027. 09. 10. — three days
 * apart on one purchase. The checkout was computing today+12mo in the browser,
 * on the assumption that paying creates the anchor; but `ensureSubscriptionForOrder`
 * inserts with onConflict-doNothing, so a tenant who ALREADY has a subscription
 * keeps their original anniversary and the buyer joins that cycle (②, B-opció).
 * The guess was right only for a first-ever purchase. Both callers read this now.
 *
 * Returns the stored calendar day verbatim (`YYYY-MM-DD`): current_period_end is
 * a DATE column, and re-parsing it into an instant is how a day slips (db/client.ts).
 */
export async function nextChargeDate(tenantId: string): Promise<string | null> {
  const sub = await db
    .selectFrom("subscription")
    .select("current_period_end")
    .where("tenant_id", "=", tenantId)
    .executeTakeFirst();
  return sub?.current_period_end ? String(sub.current_period_end).slice(0, 10) : null;
}


/**
 * Ensure the tenant behind a PAID order has a subscription row. Resolves the
 * tenant both ways the money can point at one (the paidEntitlements legs):
 * directly (upsell/renewal orders carry tenant_id) or through prospect → lead
 * (the initial checkout predates the tenant).
 */
export async function ensureSubscriptionForOrder(
  orderIntentId: string,
): Promise<void> {
  const oi = await db
    .selectFrom("order_intent")
    .leftJoin("prospect", "prospect.id", "order_intent.prospect_id")
    .select([
      "order_intent.tenant_id as tenantId",
      "order_intent.billing_period as billingPeriod",
      "order_intent.pricing_region as pricingRegion",
      "order_intent.currency as currency",
      "prospect.lead_id as leadId",
    ])
    .where("order_intent.id", "=", orderIntentId)
    .executeTakeFirst();
  if (!oi) return;

  let tenantId = oi.tenantId;
  if (!tenantId && oi.leadId) {
    const t = await db
      .selectFrom("tenant")
      .select("id")
      .where("lead_id", "=", oi.leadId)
      .executeTakeFirst();
    tenantId = t?.id ?? null;
  }
  if (!tenantId) return;

  const paid = await db
    .selectFrom("payment")
    .select(["paid_at", "period"])
    .where("order_intent_id", "=", orderIntentId)
    .where("status", "=", "paid")
    .orderBy("paid_at", "asc")
    .executeTakeFirst();
  if (!paid?.paid_at) return;

  const anchor = new Date(paid.paid_at as unknown as string);
  const months = paid.period === "annual" ? 12 : 1;
  // ADR-0354 ⓐ (tulaj-megerősítésre): paid DURING a free trial, the paid period starts
  // the day AFTER the trial's last day — the free days left are kept, not swallowed by the
  // first period. Calendar days as ISO strings: the columns are `date`, and a Date → date
  // cast is zone-dependent (db/client.ts).
  const trial = await db
    .selectFrom("free_trial")
    .select("trial_until")
    .where("tenant_id", "=", tenantId)
    .where("status", "in", ["active", "lapsed"])
    .executeTakeFirst();
  // NEMZETKÖZI C: the calendar days are the ACCOMMODATION's (tenant zone, ADR-0437 ②) — a
  // Lisbon trial's last day is a Lisbon day; Hungary's zone gives exactly the old Budapest days.
  const tz = await tenantTimeZone(tenantId);
  const trialLastDay = trial ? isoDayIn(new Date(trial.trial_until as unknown as string), tz) : null;
  const startDay =
    trialLastDay && trialLastDay >= isoDayIn(anchor, tz) ? addIsoDays(trialLastDay, 1) : null;
  const born = await db
    .insertInto("subscription")
    .values(
      startDay
        ? {
            tenant_id: tenantId,
            // ADR-0443: the customer keeps the region/currency of the order that created it.
            pricing_region: oi.pricingRegion,
            currency: oi.currency,
            billing_period: paid.period,
            anchor_date: startDay,
            current_period_start: startDay,
            current_period_end: addIsoMonths(startDay, months),
          }
        : {
            tenant_id: tenantId,
            pricing_region: oi.pricingRegion,
            currency: oi.currency,
            billing_period: paid.period,
            anchor_date: anchor,
            current_period_start: anchor,
            current_period_end: addMonths(anchor, months),
          },
    )
    .onConflict((oc) => oc.column("tenant_id").doNothing())
    .returning("id")
    .executeTakeFirst();
  // ADR-0560 (tulaj 2026-12-03): the paid subscription's BIRTH fixes the direct-guest guarantee its country offers
  // now — only then (a later upsell of an older subscriber does not enrol it); one per tenant, a failure is logged
  // and never blocks the payment.
  if (born) {
    const { enrollGuarantee } = await import("../guarantee.js");
    await enrollGuarantee(tenantId);
  }
  // ADR-0342: the first real payment ends a free trial — the subscription just born
  // (anchor = this payment's day) takes over; the expiry job never touches it again.
  await db
    .updateTable("free_trial")
    .set({ status: "converted", converted_at: anchor })
    .where("tenant_id", "=", tenantId)
    .where("status", "in", ["active", "lapsed"])
    .execute();
}

export interface RenewalSettlement {
  readonly tenantId: string;
  /** The site was suspended and this payment brought it back. */
  readonly unfroze: boolean;
  /** Modules whose period-end cancellation was just applied (section removal → rerender). */
  readonly removedModules: string[];
}

/**
 * A kind='renewal' payment cleared: advance the period, thaw a frozen site, and
 * settle the flags the cycle left behind. This is the ONLY place a renewal
 * mutates state, so the webhook stays a dispatcher.
 *
 *   • period := the [renewal_period_start, renewal_period_end) the order says it
 *     covers — never recomputed from `now`, so a late payment cannot drift the
 *     anchor day (ADR-0080 ①).
 *   • awaiting_first_charge clears for the modules THIS invoice billed (B-opció:
 *     the mid-cycle addition has now paid its first fee).
 *   • cancel_at_period_end entitlements deactivate NOW: the tenant stayed active
 *     through the period they had paid for, and this renewal excluded them.
 */
export async function applyRenewalPaid(
  orderIntentId: string,
): Promise<RenewalSettlement | null> {
  const oi = await db
    .selectFrom("order_intent")
    .select([
      "tenant_id",
      "modules",
      "kind",
      "renewal_period_start",
      "renewal_period_end",
      "billing_period",
      "offer_id",
      // The restore notice states the amount the owner just settled — the price
      // of THIS order, not a recomputed look-alike.
      "price",
    ])
    .where("id", "=", orderIntentId)
    .executeTakeFirst();
  if (!oi || oi.kind !== "renewal" || !oi.tenant_id) return null;
  const tenantId = oi.tenant_id;
  const billed = (oi.modules as unknown as string[]) ?? [];

  // ADR-0088 §8: the subscription ADOPTS the paid order's period (the armed
  // monthly→annual switch just took effect). The pending flag clears ONLY when
  // this order carries it — a renewal minted BEFORE the tenant armed the switch
  // still bills the old period, and the switch must survive to the next cycle
  // instead of being silently swallowed.
  const sub = await db
    .selectFrom("subscription")
    .select("pending_period")
    .where("tenant_id", "=", tenantId)
    .executeTakeFirst();
  const clearPending = sub?.pending_period === oi.billing_period;

  await db
    .updateTable("subscription")
    .set({
      status: "active",
      frozen_at: null,
      billing_period: oi.billing_period,
      ...(clearPending ? { pending_period: null } : {}),
      updated_at: new Date() as unknown as never,
      ...(oi.renewal_period_start && oi.renewal_period_end
        ? {
            current_period_start: oi.renewal_period_start,
            current_period_end: oi.renewal_period_end,
          }
        : {}),
    })
    .where("tenant_id", "=", tenantId)
    .execute();

  // Thaw: suspended implies it was live (only the freeze suspends).
  const thawed = await db
    .updateTable("site")
    .set({ status: "live" })
    .where("tenant_id", "=", tenantId)
    .where("status", "=", "suspended")
    .returning("id")
    .execute();

  // ADR-0080 ⑥ — the return must be as loud as the freeze, and it must CLOSE the
  // suspension thread. Until now this whole branch was silent: status flipped,
  // frozen_at was cleared, and the newest thing in the owner's feed stayed
  // "Honlapja felfüggesztve" — a notice that had just become false.
  if (thawed.length) {
    await db
      .updateTable("subscription")
      .set({ restored_at: new Date() as unknown as never })
      .where("tenant_id", "=", tenantId)
      .execute();
    await announceRestore(tenantId, oi.price ?? 0);
  }

  if (billed.length) {
    await db
      .updateTable("module_entitlement")
      .set({ awaiting_first_charge: false })
      .where("tenant_id", "=", tenantId)
      .where("module", "in", billed)
      .execute();
  }

  // ⭐ ADR-0192 ②: THE UNATTENDED PATH. This one statement used to sweep EVERY
  // pending cancellation, and that is where the dependency rule broke with nobody
  // in the room: at the moment the tenant clicked "lemondom" the set was still
  // valid (the module lives to the period end), so a guard tied to the toggle
  // waved it through — and the violation landed on the renewal day.
  // Cancellations that would leave a LIVE module without its hard requirement are
  // held back and a human is alerted. Not a cascade: removing the dependent too
  // would silently delete something the tenant paid for (ADR-0155 ③).
  const held = await heldCancellations(tenantId);
  const heldIds = held.map((h) => h.module);

  // cancelled_at is the tombstone the paid-reconciliation respects: without it a
  // later payment would re-grant the module off the historical paid union.
  let sweep = db
    .updateTable("module_entitlement")
    .set({
      active: false,
      cancel_at_period_end: false,
      cancelled_at: sql`coalesce(cancelled_at, now())` as unknown as never,
    })
    .where("tenant_id", "=", tenantId)
    .where("cancel_at_period_end", "=", true);
  if (heldIds.length) sweep = sweep.where("module", "not in", heldIds);
  const removed = await sweep.returning("module").execute();

  // The held module stays ACTIVE but was NOT billed by this renewal
  // (renewableModuleIds excludes cancel_at_period_end rows), so it runs free for
  // one cycle. That is the price of not lying on the page and not deleting paid
  // data — and the alert is what keeps it to one cycle.
  if (held.length) {
    console.error(
      `[module-deps] ${tenantId}: ${held.length} lemondás VISSZATARTVA a megújításnál ` +
        `(${held.map((h) => `${h.module}←${h.blockedBy.join("+")}`).join(", ")}).`,
    );
    await alertHeldCancellations(tenantId, held);
  }

  // ADR-0088: a renewal that carried the welcome coupon's first-charge
  // discount just got paid — burn the use HERE, because the token-charge path
  // settles renewals without ever passing through the gateway webhook.
  if (oi.offer_id) await redeemOffer(oi.offer_id);

  return {
    tenantId,
    unfroze: thawed.length > 0,
    removedModules: removed.map((r) => r.module),
  };
}

export interface PendingPeriodResult {
  readonly ok: boolean;
  /** Machine code — the DISPLAY layer maps it to a T()-translated sentence
   *  (i18n-scope: no customer prose may originate this deep). */
  readonly error?: "no_subscription" | "subscription_cancelled" | "already_annual";
  /** True when the next renewal order was ALREADY minted (dunning window) —
   *  the switch then applies one cycle later, and the UI must say so. */
  readonly appliesNextCycle?: boolean;
}

/**
 * ADR-0088 §8 — arm (period='annual') or revert (period=null) the billing
 * switch. Nothing is charged and the paid period is untouched: the flag only
 * changes what the NEXT minted renewal bills. If the upcoming renewal order
 * already exists (the timer mints it days before the due date), the armed
 * switch survives it and applies to the cycle after — applyRenewalPaid keeps
 * the flag until a renewal actually carrying the new period is paid.
 */
export async function setPendingBillingPeriod(
  tenantId: string,
  period: "annual" | null,
): Promise<PendingPeriodResult> {
  const sub = await db
    .selectFrom("subscription")
    .select(["id", "billing_period", "status", "current_period_end"])
    .where("tenant_id", "=", tenantId)
    .executeTakeFirst();
  if (!sub) return { ok: false, error: "no_subscription" };
  if (sub.status === "cancelled") return { ok: false, error: "subscription_cancelled" };
  if (period === "annual" && sub.billing_period === "annual") {
    return { ok: false, error: "already_annual" };
  }
  await db
    .updateTable("subscription")
    .set({ pending_period: period, updated_at: new Date() as unknown as never })
    .where("id", "=", sub.id)
    .execute();
  // Honest effective-date: an already-minted (unpaid) renewal for the next
  // period start keeps its old price — the switch lands one cycle later.
  const minted = period
    ? await db
        .selectFrom("order_intent")
        .select("id")
        .where("kind", "=", "renewal")
        .where("tenant_id", "=", tenantId)
        .where("renewal_period_start", "=", sub.current_period_end)
        .executeTakeFirst()
    : null;
  return { ok: true, ...(minted ? { appliesNextCycle: true } : {}) };
}

/**
 * ADR-0088 ⑨ — revoke the recurring-card mandate. Forward-looking only: past
 * charges stand and the fee stays due; the cycle simply falls back to the
 * pay-link + dunning path (payment_method='invoice'), which the renewal engine
 * already treats as the normal route. The token is DROPPED, not just disabled —
 * a revoked mandate that we still hold is exactly the "additive write is not a
 * gate" failure: keeping it would let a later code path charge again.
 *
 * Re-granting is a new mandate: it needs a fresh customer-initiated, 3DS-
 * challenged payment (a pay-link renewal with InitiateRecurrence), because the
 * card scheme binds the stored credential to THAT authentication.
 */
export async function revokeAutoCharge(tenantId: string): Promise<boolean> {
  const now = new Date();
  // ADR-0226: the mask is read BEFORE it is dropped — RETURNING would only give
  // the nulled row — so the Pénztárca can list it under "Korábbi kártyák — visszavonva".
  const prev = await db
    .selectFrom("subscription")
    .select(["recurrence_token", "card_brand", "card_last4", "card_exp_month", "card_exp_year", "card_saved_at"])
    .where("tenant_id", "=", tenantId)
    .where("payment_method", "=", "token")
    .executeTakeFirst();
  const r = await db
    .updateTable("subscription")
    .set({
      payment_method: "invoice",
      recurrence_token: null,
      recurrence_trace_id: null,
      // ADR-0226: the mask goes with the token — a revoked card is not "saved".
      card_brand: null,
      card_last4: null,
      card_exp_month: null,
      card_exp_year: null,
      card_saved_at: null,
      updated_at: now as unknown as never,
    })
    .where("tenant_id", "=", tenantId)
    .where("payment_method", "=", "token")
    .returning("id")
    .execute();
  if (r.length) {
    if (prev?.recurrence_token) {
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
          end_reason: "revoked",
        })
        .execute();
    }
    console.log(`[subscription] ismétlődő fizetési megbízás VISSZAVONVA · tenant ${tenantId}`);
  }
  return r.length > 0;
}

/**
 * Terminate a subscription — either the tenant asked (cancel_at_period_end ran
 * out) or 30 days of non-payment did. The site goes 'deactivated' (owner-side
 * content is kept; a comeback is a re-activation, not a rebuild).
 */
export async function cancelSubscription(
  tenantId: string,
  reason: "tenant_cancelled" | "non_payment",
): Promise<void> {
  await db
    .updateTable("subscription")
    .set({ status: "cancelled", cancelled_at: new Date(), updated_at: new Date() as unknown as never })
    .where("tenant_id", "=", tenantId)
    .execute();
  await db
    .updateTable("site")
    .set({ status: "deactivated" })
    .where("tenant_id", "=", tenantId)
    .where("status", "in", ["live", "suspended"])
    .execute();
  console.warn(`[subscription] LEZÁRVA (${reason}) · tenant ${tenantId}`);
}
