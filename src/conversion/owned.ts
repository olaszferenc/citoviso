// "THIS LEAD ALREADY BOUGHT" — one predicate, two callers.
//
// WHAT IT FIXES (measured in dev, 2026-09-20): the outreach link `/p/<token>`
// served the mock, the configurator and the checkout to a lead who had ALREADY
// paid. Nothing on that path asked whether the lead was already a customer, so
// re-opening the cold letter re-charged them. The damage was worse than a
// duplicate: convertLead is idempotent on lead_id, ensureSubscriptionForOrder
// does nothing on conflict, and issueAndSendTenantLogin skips an existing login
// — so the second purchase created a payment and a real INVOICE, extended
// NOTHING, and handed the buyer no new thing whatsoever.
//
// ⛔ WHY ONE MODULE AND NOT TWO CHECKS: the screen that says "you already own
// this" and the gate that refuses the pay-link must answer the SAME question.
// A badge computed from its own private rule is how a screen ends up saying
// "buyable" while the operation refuses — the caller must be able to run the
// decision itself, not a lookalike.
//
// It lives under conversion/ (not console/) because src/payment must import it,
// and payment may not depend on the operator console.

import { config } from "../config.js";
import { db } from "../db/client.js";
import { tenantSiteUrl } from "../domains.js";
import { TENANT_LOGIN_URL } from "../server/ownerLogin.js";
import { offerIsLive } from "../trial/offer.js";

/** How far a paying lead actually got. The three states are NOT cosmetic: each
 *  one makes a different promise true, and the bar must not claim a live site
 *  for a customer whose activation stalled (§B.17 binds us about ourselves). */
export type OwnedStage =
  /** Paid, but activation has not produced a tenant (stalled — operator resolves). */
  | "paid_pending"
  /** Tenant + site exist, but the site is not public yet (ADR-0014 provisioned). */
  | "provisioned"
  /** The site is public. */
  | "live";

export interface OwnedSite {
  readonly stage: OwnedStage;
  readonly tenantId: string | null;
  /** Public URL of the live site; null while there is no slug/domain yet. */
  readonly siteUrl: string | null;
  /**
   * Where the owner signs in. ⛔ NOT `siteUrl + "/login"` — measured 2026-09-20:
   * that path 302s straight to the platform login anyway (public.ts:949), so
   * building our own would have been a second copy of an existing rule, and in
   * dev it pointed at a URL that merely bounced. One source: TENANT_LOGIN_URL.
   * Null only when there is no tenant at all (nothing to sign in to yet).
   */
  readonly loginUrl: string | null;
  /** When the first initial purchase was paid. */
  readonly paidAt: Date | null;
}

/**
 * Which of these leads COULD own a site: a paid `initial` payment or a tenant — the two legs
 * ownedSiteForLead starts from (neither → it returns null). One read for a whole list; a caller asks
 * ownedSiteForLead only for the leads in the set (offer-followup tick 2026-12-30: ~3000 per-lead calls).
 */
export async function leadsWithOwnershipTrace(leadIds: readonly string[]): Promise<Set<string>> {
  if (!leadIds.length) return new Set();
  const ids = [...leadIds];
  const paid = await db
    .selectFrom("payment")
    .innerJoin("order_intent", "order_intent.id", "payment.order_intent_id")
    .innerJoin("prospect", "prospect.id", "order_intent.prospect_id")
    .select("prospect.lead_id as lead_id")
    .where("prospect.lead_id", "in", ids)
    .where("order_intent.kind", "=", "initial")
    .where("payment.status", "=", "paid")
    .distinct()
    .execute();
  const tenants = await db.selectFrom("tenant").select("lead_id").where("lead_id", "in", ids).execute();
  return new Set([...paid, ...tenants].map((r) => r.lead_id).filter((x): x is string => Boolean(x)));
}

/**
 * Does this lead already own a site — and how far did it get?
 *
 * TRUE when EITHER leg holds, deliberately:
 *  · a tenant exists for the lead (the conversion ran), OR
 *  · an `initial` order of theirs has a PAID payment.
 *
 * The second leg is the one that matters most in practice. When activation
 * refuses (no photo-rights stamp, unapproved market, failed live render — see
 * payment/service.ts), the buyer has paid and has NO site. That is precisely the
 * moment they re-open the letter and try again, and a tenant-only check would
 * wave them through to a second charge.
 */
export async function ownedSiteForLead(leadId: string): Promise<OwnedSite | null> {
  const paid = await db
    .selectFrom("payment")
    .innerJoin("order_intent", "order_intent.id", "payment.order_intent_id")
    .innerJoin("prospect", "prospect.id", "order_intent.prospect_id")
    .select("payment.paid_at as paidAt")
    .where("prospect.lead_id", "=", leadId)
    .where("order_intent.kind", "=", "initial")
    .where("payment.status", "=", "paid")
    .orderBy("payment.paid_at", "asc")
    .executeTakeFirst();

  const tenant = await db
    .selectFrom("tenant")
    .leftJoin("site", "site.tenant_id", "tenant.id")
    .select([
      "tenant.id as tenantId",
      "site.status as siteStatus",
      "site.slug as slug",
      "site.custom_domain as customDomain",
    ])
    .where("tenant.lead_id", "=", leadId)
    .executeTakeFirst();

  if (!paid && !tenant) return null;
  // ADR-0364 (B2, Elek 10-11): a tenant an UNFINISHED trial start left behind (its claim never
  // recorded it — a pre-fix failed start) is not ownership. The lead never got a login; the
  // page must offer the trial again, and the next submit cleans it up or finishes it.
  if (!paid && tenant) {
    const orphanClaim = await db
      .selectFrom("free_trial")
      .select("id")
      .where("lead_id", "=", leadId)
      .where("tenant_id", "is", null)
      .where("status", "in", ["active", "lapsed"])
      .executeTakeFirst();
    if (orphanClaim) return null;
  }

  const paidAt = paid?.paidAt ? new Date(paid.paidAt as unknown as string) : null;
  if (!tenant) return { stage: "paid_pending", tenantId: null, siteUrl: null, loginUrl: null, paidAt };

  const siteUrl = tenantSiteUrl(config.publicSiteUrl, tenant.slug, tenant.customDomain);
  return {
    stage: tenant.siteStatus === "live" ? "live" : "provisioned",
    tenantId: tenant.tenantId,
    siteUrl,
    loginUrl: TENANT_LOGIN_URL,
    paidAt,
  };
}

/** The same question keyed by the outreach token — what the `/p/<token>` page has. */
export async function ownedSiteForProspectToken(token: string): Promise<OwnedSite | null> {
  const r = await db
    .selectFrom("prospect")
    .select("lead_id as leadId")
    .where("token", "=", token)
    .executeTakeFirst();
  return r ? ownedSiteForLead(r.leadId) : null;
}

/** …and keyed by the mock, which is what the order endpoint has in hand. The
 *  `/configure/:artifactId` path carries no token, so keying on the prospect
 *  alone would leave that route ungated. */
export async function ownedSiteForArtifact(artifactId: string): Promise<OwnedSite | null> {
  const r = await db
    .selectFrom("mock_artifact")
    .select("lead_id as leadId")
    .where("id", "=", artifactId)
    .executeTakeFirst();
  return r ? ownedSiteForLead(r.leadId) : null;
}

/**
 * ADR-0344 — a card-less trial (ADR-0342) the lead may still CONTINUE by paying.
 *
 * The trial tenant reads as "owned" above (a tenant exists), and that is right for every
 * screen that must not sell the trialist a second site. But its first real payment is
 * not a second purchase — it is THE first one, the one the trial was waiting for. So the
 * purchase gates (requestPayment, the order submit, the pay-link entry) ask this ONE
 * predicate before refusing: a trial that is running or lapsed, and no paid initial order.
 * Converted = already paid → null, and the plain already-a-customer refusal stands.
 */
export async function continuableTrialForLead(leadId: string): Promise<{
  readonly trialId: string;
  readonly tenantId: string;
  readonly status: "active" | "lapsed";
} | null> {
  const t = await db
    .selectFrom("free_trial")
    .select(["id", "tenant_id", "status"])
    .where("lead_id", "=", leadId)
    .where("status", "in", ["active", "lapsed"])
    .where("tenant_id", "is not", null)
    .executeTakeFirst();
  if (!t?.tenant_id) return null;
  const paid = await db
    .selectFrom("payment")
    .innerJoin("order_intent", "order_intent.id", "payment.order_intent_id")
    .innerJoin("prospect", "prospect.id", "order_intent.prospect_id")
    .select("payment.id")
    .where("prospect.lead_id", "=", leadId)
    .where("order_intent.kind", "=", "initial")
    .where("payment.status", "=", "paid")
    .executeTakeFirst();
  if (paid) return null;
  return { trialId: t.id, tenantId: t.tenant_id, status: t.status as "active" | "lapsed" };
}

/**
 * tervvaltas A (2026-11-16): the mock the lead's TRIAL SITE was built from
 * (site.source_artifact_id) — the plan the continuation (/p/<token>/folytatas) must show and
 * sell. The paid activation runs convertLead with the ORDER's artifact, so an order bound to
 * plan 1 rebuilt a plan-2 trial site from plan 1. Null when the lead has no continuable trial
 * or the site's source is not one of the lead's own mocks (the caller then keeps plan 1).
 */
export async function trialRunningArtifactForLead(
  leadId: string,
): Promise<{ readonly id: string; readonly path: string; readonly inputs: unknown } | null> {
  const trial = await continuableTrialForLead(leadId);
  if (!trial) return null;
  const r = await db
    .selectFrom("site")
    .innerJoin("mock_artifact", "mock_artifact.id", "site.source_artifact_id")
    .select(["mock_artifact.id as id", "mock_artifact.path as path", "mock_artifact.inputs as inputs"])
    .where("site.tenant_id", "=", trial.tenantId)
    .where("mock_artifact.lead_id", "=", leadId)
    .executeTakeFirst();
  return r?.path ? { id: r.id, path: r.path, inputs: r.inputs } : null;
}

/** The purchase gate's question: owned AND not a trial waiting for its first payment. */
export async function ownedBlocksInitialPurchase(leadId: string): Promise<OwnedSite | null> {
  const owned = await ownedSiteForLead(leadId);
  if (!owned) return null;
  return (await continuableTrialForLead(leadId)) ? null : owned;
}

/**
 * IT A-04 / B2-REGIPAY (2026-10-10): an `initial` order minted BEFORE the lead's trial
 * started was priced with the prospect's intro / escalation offer — the very discount the
 * trial is chosen INSTEAD of (ADR-0342 ⑥). Its old pay-link stayed payable during the
 * trial: the trialist paid −40% and the trial's −25% coupon stayed unburnt for a later
 * module (two discounts). Such an order is not the continuation; the continuation is
 * priced at /p/<token>/folytatas with the trial offer (ADR-0354). The same holds for a
 * continuation order whose offer has since expired (priced in the trial, paid after it). Returns that page's token, or
 * null when the order is not a pre-trial initial order of a continuable trial.
 */
export async function preTrialOrderOfContinuableTrial(orderIntentId: string): Promise<{ readonly token: string } | null> {
  const o = await db
    .selectFrom("order_intent")
    .innerJoin("prospect", "prospect.id", "order_intent.prospect_id")
    .select(["order_intent.kind as kind", "order_intent.created_at as createdAt", "order_intent.offer_id as offerId", "prospect.lead_id as leadId", "prospect.token as token"])
    .where("order_intent.id", "=", orderIntentId)
    .executeTakeFirst();
  if (!o || o.kind !== "initial" || !o.leadId || !o.token) return null;
  const trial = await continuableTrialForLead(o.leadId);
  if (!trial) return null;
  const started = await db.selectFrom("free_trial").select("started_at").where("id", "=", trial.trialId).executeTakeFirst();
  if (!started) return null;
  const before = new Date(o.createdAt as unknown as string).getTime() < new Date(started.started_at as unknown as string).getTime();
  if (before) return { token: o.token };
  // ADR-0354 ("C"): a continuation priced with the trial offer is payable only while that
  // offer lives — paid after the trial's end it would buy the expired discount; the
  // continuation page re-prices it at list.
  if (o.offerId && !(await offerIsLive(o.offerId))) return { token: o.token };
  return null;
}
