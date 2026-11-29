// The billing truth for a tenant whose site goes (or is) LIVE: its active module
// entitlements are EXACTLY the modules it has paid for.
//
// Why this file exists (measured 2026-08-26, not theorised). Three live tenants
// held modules nobody bought: Villa Suzy Zamárdi paid a 4 880 Ft order for
// `gallery/enquiry/location` and held 13 entitlements; Nyugalom Vendégház had no
// order at all and held 12; Aszfalt panzió held `multilang` (14 900 Ft) against
// two order rows with zero payments.
//
// The mechanism was not a hidden loophole — it was an ADDITIVE write. Both
// `convertLead` (provision.ts) and `activateUpsell` (moduleUpsell.ts) insert with
// `onConflict … doUpdateSet({ active: true })`: they only ever turn entitlements
// ON. The operator's pre-payment ALL-IN preview (modulesForConversion falls back
// to the full subscription catalogue when there is no order yet) therefore
// SURVIVED the paid activation that followed it — the paid order switched on its
// three modules and left the other ten standing.
//
// ⚠️ A `provisioned` (private preview) tenant is deliberately NOT reconciled by
// this module. ADR-0014 separates provisioning from go-live and lets the preview
// run before payment — that preview IS the conversion hook, and stripping it
// would empty the very page we ask the owner to pay for. Reconciliation belongs
// to the moment money changes hands, which is why the only callers are the two
// paid paths in src/payment/service.ts.
import { db } from "../db/client.js";
import { missingRequiredModules } from "../modules.js";
import { tenantDependencyContext } from "./moduleRequirements.js";

/** Modules the tenant has actually PAID for: the union over every order_intent
 *  of theirs that carries a `paid` payment (initial checkout, upsell, one-time). */
export async function paidModuleIds(tenantId: string): Promise<string[]> {
  const ids = new Set<string>();
  const collect = (rows: readonly { modules: unknown }[]): void => {
    for (const row of rows) {
      const list = (row.modules as string[] | null) ?? [];
      if (!Array.isArray(list)) continue;
      for (const m of list) {
        if (typeof m === "string" && m.trim()) ids.add(m.trim());
      }
    }
  };

  // (a) Orders bound straight to the tenant: upsell (0033) and one-time (multilang).
  collect(
    await db
      .selectFrom("order_intent")
      .innerJoin("payment", "payment.order_intent_id", "order_intent.id")
      .select(["order_intent.modules as modules"])
      .where("order_intent.tenant_id", "=", tenantId)
      .where("payment.status", "=", "paid")
      .execute(),
  );

  // (b) The INITIAL checkout predates the tenant, so it is reachable only through
  //     prospect → lead. Without this leg every converted customer would read as
  //     "paid for nothing" and lose their whole subscription.
  const tenant = await db
    .selectFrom("tenant")
    .select(["lead_id"])
    .where("id", "=", tenantId)
    .executeTakeFirst();
  if (tenant) {
    collect(
      await db
        .selectFrom("order_intent")
        .innerJoin("payment", "payment.order_intent_id", "order_intent.id")
        .innerJoin("prospect", "prospect.id", "order_intent.prospect_id")
        .select(["order_intent.modules as modules"])
        .where("prospect.lead_id", "=", tenant.lead_id)
        .where("payment.status", "=", "paid")
        .execute(),
    );
  }

  return [...ids].sort();
}

export interface EntitlementSync {
  readonly paid: string[];
  readonly granted: string[];
  readonly revoked: string[];
}

/** Reconcile the tenant's entitlements to what it paid for. Idempotent: a second
 *  run (re-delivered webhook, operator re-activation) is a no-op. */
export async function syncEntitlementsToPaid(tenantId: string): Promise<EntitlementSync> {
  const paid = await paidModuleIds(tenantId);
  const paidSet = new Set(paid);
  const rows = await db
    .selectFrom("module_entitlement")
    .select(["module", "active", "awaiting_first_charge", "cancelled_at", "trial_grant", "try_until"])
    .where("tenant_id", "=", tenantId)
    .execute();
  // ADR-0342: a cancellation made while the module was still a trial grant cancelled
  // nothing paid — a trial has no paid period (moduleChange's cancel branch). Once the
  // buyer pays for that module it is theirs, unmarked: left standing, the admin showed
  // the fresh purchase as "Lemondva — …-ig aktív marad" and the first renewal switched it
  // off; after a lapse the tombstone even kept it from being granted (IT B4-LEMOND).
  const trialCancelled = rows
    .filter((c) => c.trial_grant && c.cancelled_at != null && paidSet.has(c.module))
    .map((c) => c.module);
  if (trialCancelled.length) {
    await db
      .updateTable("module_entitlement")
      .set({ cancel_at_period_end: false, cancelled_at: null })
      .where("tenant_id", "=", tenantId)
      .where("module", "in", trialCancelled)
      .execute();
    console.log(`[entitlement] ${tenantId}: próba alatti lemondás törölve (megvette) → ${trialCancelled.join(", ")}`);
  }
  const current = rows.map((c) => (trialCancelled.includes(c.module) ? { ...c, cancelled_at: null } : c));
  const activeNow = new Set(current.filter((c) => c.active).map((c) => c.module));
  // ADR-0080 ② (B-opció): a mid-cycle addition is legitimately active though not
  // yet in any paid order — its first fee rides the next renewal invoice, which
  // clears the flag. Revoking it here would undo the very grant the tenant just
  // made. Everything ELSE active-and-unpaid is still the Villa-Suzy leak.
  const awaitingFirstCharge = new Set(
    current.filter((c) => c.active && c.awaiting_first_charge).map((c) => c.module),
  );
  // ADR-0354 ⓑ (tulaj-megerősítésre): paid DURING the free trial, the modules the buyer did
  // not choose stay on until the trial's end — the trial promised them to that day.
  // endTrialGrantsAfterConversion (src/trial/expiry.ts, daily tick) switches them off after.
  const trialRunning = await db
    .selectFrom("free_trial")
    .select("id")
    .where("tenant_id", "=", tenantId)
    .where("trial_until", ">", new Date())
    .executeTakeFirst();
  // ADR-XXXX: a running 7-day module try is promised to its end like the trial grant above —
  // the hourly tick (moduleTry.ts) switches it off then, without a charge.
  const now = new Date();
  const runningTries = new Set(
    current
      .filter((c) => c.active && c.try_until && new Date(c.try_until as unknown as string) > now)
      .map((c) => c.module),
  );
  const keptTrialGrants = new Set(
    trialRunning ? current.filter((c) => c.active && c.trial_grant).map((c) => c.module) : [],
  );

  // ADR-0080 ③: an explicit cancellation OUTRANKS the historical paid union —
  // the module WAS paid once, but the tenant said stop; re-granting it off an
  // old payment would resurrect every cancelled module at the next paid event.
  // (A later re-add clears cancelled_at, so a comeback still works.)
  const cancelled = new Set(
    current.filter((c) => !c.active && c.cancelled_at != null).map((c) => c.module),
  );

  // ADR-0192: the set this sync would LEAVE BEHIND — everything active now, plus
  // everything it is about to grant, minus what an explicit cancellation tombstones.
  // Judged once, as a whole: the grant loop runs module by module, and asking the
  // question per module would miss that two of them satisfy each other.
  const depCtx = await tenantDependencyContext(tenantId);
  const wouldHold = new Set(
    [...activeNow, ...paid].filter((m) => !cancelled.has(m)),
  );

  const granted: string[] = [];
  for (const module of paid) {
    if (activeNow.has(module)) continue;
    if (cancelled.has(module)) {
      console.log(`[entitlement] ${tenantId}: ${module} lemondva — a régi fizetés nem éleszti újra`);
      continue;
    }
    // ⛔⛔ MEASURED, AND I HAD IT BACKWARDS FIRST. My first cut SKIPPED the grant
    // when the module's requirement carried a cancellation tombstone — and
    // `entitlement-paid-check` went red on "a KIFIZETETT upsell bekapcsol":
    // the gate was refusing a customer who had paid. ADR-0072 is not negotiable
    // ("azt kapja, amiért fizetett"), and the harm the refusal was aimed at is
    // already covered one layer down: ADR-0193's render/quote gate stops a
    // priceless calendar from quoting, entitlement or not.
    // So the module IS granted — and the situation is announced, because a paid
    // module standing next to a cancelled requirement still needs a human.
    const unmet = missingRequiredModules([module, ...wouldHold], depCtx).filter(
      (i) => i.moduleId === module,
    );
    if (unmet.length) {
      console.error(
        `[entitlement] ${tenantId}: ${module} bekapcsol (KI VAN FIZETVE), de hiányzik hozzá: ` +
          `${unmet.map((i) => i.requiredId).join(", ")} (lemondva). ` +
          `A lap a hiányzó modul nélkül nem mond árat (ADR-0193) — emberi rendezés kell.`,
      );
    }
    await db
      .insertInto("module_entitlement")
      .values({ tenant_id: tenantId, module, active: true })
      .onConflict((oc) =>
        oc.columns(["tenant_id", "module"]).doUpdateSet({ active: true }),
      )
      .execute();
    granted.push(module);
  }

  const revoked: string[] = [];
  for (const module of activeNow) {
    if (paidSet.has(module)) continue;
    if (keptTrialGrants.has(module)) continue;
    // ⛔ Never cleared here: `paid` is the HISTORICAL union, so a module bought years ago,
    // cancelled, and now tried would turn into a free purchase. Only activateUpsell (the
    // payment for THIS module) ends a try as kept.
    if (runningTries.has(module)) continue;
    if (awaitingFirstCharge.has(module)) {
      console.log(
        `[entitlement] ${tenantId}: ${module} első díjra vár (B-opció) — nem vonjuk vissza`,
      );
      continue;
    }
    await db
      .updateTable("module_entitlement")
      .set({ active: false })
      .where("tenant_id", "=", tenantId)
      .where("module", "=", module)
      .execute();
    revoked.push(module);
  }

  // ADR-0342: what the buyer paid for is no longer a trial grant — it stays, unflagged.
  // The unpaid trial grants were switched off by the loop above (they are active and
  // unpaid like any leak); their flag stays, so the record shows where they came from.
  if (paid.length) {
    await db
      .updateTable("module_entitlement")
      .set({ trial_grant: false })
      .where("tenant_id", "=", tenantId)
      .where("module", "in", paid)
      .where("trial_grant", "=", true)
      .execute();
  }

  // Revocation is the loud half: it means the tenant was holding something it
  // never bought, and the rendered page is about to lose a section.
  if (revoked.length) {
    console.warn(
      `[entitlement] ${tenantId}: NEM FIZETETT modul kikapcsolva → ${revoked.sort().join(", ")}`,
    );
  }
  if (granted.length) {
    console.log(`[entitlement] ${tenantId}: fizetett modul bekapcsolva → ${granted.join(", ")}`);
  }
  return { paid, granted, revoked: revoked.sort() };
}
