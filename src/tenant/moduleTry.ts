// ADR-XXXX (Modulok és díjak „B” + 7 napos modul-kipróbálás, tulaj 2026-11-29: „B. maradhat a 7 napos”).
//
// A paying tenant may switch ONE not-owned module on for 7 days, free, ONCE per module:
//   · it is live on the page at once — guests see it too (that is the point of trying);
//   · it is never on an invoice: isBilledModule() / totalMonthly skip `try_until` rows;
//   · at the end of the 7th day the hourly tick switches it off, WITHOUT any charge;
//   · one day before, a letter asks whether to keep it (link to the Modulok tab);
//   · „Megtartom” is the ordinary purchase (the cart → createFirstChargeOrder → activateUpsell,
//     ADR-0113 first charge to the renewal day); the paid activation clears the try.
//
// Hard requirements (ADR-0192) come along: trying the booking calendar without prices would
// show a calendar that cannot name a price, so the missing requirements are tried together —
// each of them under the same "once" rule.
//
// ⛔ No rendering here: the caller passes the re-render (the route and the tick own it), so this
// file stays importable from moduleChange / moduleUpsell without pulling the editor in.

import { db } from "../db/client.js";
import { MODULE_CATALOG, withRequiredModules } from "../modules.js";
import { getDisabledModules } from "../moduleSales.js";
import { getModulePrice, loadPricing } from "../pricing.js";
import { regionOfTenant } from "../payment/orderRegion.js";
import { budapestDayEnd, budapestIsoDay } from "../text/budapestTime.js";
import { addIsoDays } from "../text/zoneTime.js";
import { heldModuleIds, tenantDependencyContext } from "./moduleRequirements.js";

/** How long a try lasts, in calendar days after today (the end is that day's last instant). */
export const MODULE_TRY_DAYS = 7;

/** The instant a try started at `now` ends: the last moment of the 7th day after today (Budapest). */
export function moduleTryUntil(now: Date): Date {
  return budapestDayEnd(addIsoDays(budapestIsoDay(now), MODULE_TRY_DAYS));
}

export type ModuleTryRefusal =
  | "no-subscription"
  | "not-active"
  | "unknown"
  | "not-sellable"
  | "owned"
  | "already-tried"
  | "requirement-tried";

export type ModuleTryStart =
  | { readonly ok: true; readonly ids: readonly string[]; readonly until: Date }
  | { readonly ok: false; readonly reason: ModuleTryRefusal; readonly module?: string };

/**
 * Switch `moduleId` (and its missing hard requirements) on for a 7-day try.
 * Every refusal is decided BEFORE any write; the writes run in one transaction.
 */
export async function startModuleTry(tenantId: string, moduleId: string, now: Date = new Date()): Promise<ModuleTryStart> {
  await loadPricing();
  const sub = await db
    .selectFrom("subscription")
    .select(["status", "cancel_at_period_end"])
    .where("tenant_id", "=", tenantId)
    .executeTakeFirst();
  if (!sub) return { ok: false, reason: "no-subscription" };
  // An unpaid fee, a suspension or a closing subscription: no new module, not even a free one
  // (the shop is shut on the same predicates — ADR-0119 ⑥, Elek P-4).
  if (sub.status !== "active" || sub.cancel_at_period_end) return { ok: false, reason: "not-active" };

  const def = MODULE_CATALOG.find((m) => m.id === moduleId);
  if (!def) return { ok: false, reason: "unknown" };

  const { region } = await regionOfTenant(tenantId);
  const disabled = await getDisabledModules();
  const rows = await db
    .selectFrom("module_entitlement")
    .select(["module", "active", "try_until"])
    .where("tenant_id", "=", tenantId)
    .execute();
  const ownedNow = new Set(rows.filter((r) => r.active && !r.try_until).map((r) => r.module));
  const tried = new Set(
    (await db.selectFrom("module_try").select("module").where("tenant_id", "=", tenantId).execute()).map((r) => r.module),
  );
  const sellable = (id: string): boolean => {
    const m = MODULE_CATALOG.find((x) => x.id === id);
    return !!m && !m.spine && m.billing !== "once" && !m.retired && !disabled.has(id) && getModulePrice(id, region) > 0;
  };

  if (ownedNow.has(moduleId)) return { ok: false, reason: "owned" };
  if (!sellable(moduleId)) return { ok: false, reason: "not-sellable" };
  if (tried.has(moduleId)) return { ok: false, reason: "already-tried" };

  // The module plus whatever it cannot work without — judged on what the tenant HOLDS.
  const held = await heldModuleIds(tenantId);
  const ctx = await tenantDependencyContext(tenantId);
  const group = withRequiredModules([...held, moduleId], ctx).filter((id) => !held.includes(id));
  if (!group.includes(moduleId)) group.unshift(moduleId);
  for (const id of group) {
    if (id === moduleId) continue;
    if (!sellable(id)) return { ok: false, reason: "not-sellable", module: id };
    if (tried.has(id)) return { ok: false, reason: "requirement-tried", module: id };
  }

  const until = moduleTryUntil(now);
  await db.transaction().execute(async (trx) => {
    for (const id of group) {
      await trx
        .insertInto("module_try")
        .values({ tenant_id: tenantId, module: id, try_until: until.toISOString() })
        .execute();
      await trx
        .insertInto("module_entitlement")
        .values({ tenant_id: tenantId, module: id, active: true, try_until: until.toISOString() })
        .onConflict((oc) =>
          // ⛔ cancelled_at is NOT touched: a module once bought and cancelled keeps its
          // tombstone, so the paid reconciliation never re-grants it off an old payment.
          oc.columns(["tenant_id", "module"]).doUpdateSet({
            active: true,
            try_until: until.toISOString(),
            awaiting_first_charge: false,
            cancel_at_period_end: false,
          }),
        )
        .execute();
    }
  });
  console.log(`[module-try] ${tenantId}: kipróbálás indul → ${group.join(", ")} (${until.toISOString()}-ig)`);
  return { ok: true, ids: group, until };
}

/** Close the open try rows of `ids` with `outcome` (kept by a purchase, stopped by the owner). */
export async function closeModuleTries(
  tenantId: string,
  ids: readonly string[],
  outcome: "kept" | "stopped" | "expired",
  now: Date = new Date(),
): Promise<void> {
  if (!ids.length) return;
  await db
    .updateTable("module_try")
    .set({ ended_at: now.toISOString(), outcome })
    .where("tenant_id", "=", tenantId)
    .where("module", "in", [...ids])
    .where("ended_at", "is", null)
    .execute();
}

/**
 * „Kikapcsolom most”: end a running try at once — the module goes off, nothing is charged.
 * Returns the ids switched off (empty = it was not on by a try).
 */
export async function stopModuleTry(tenantId: string, moduleId: string, now: Date = new Date()): Promise<string[]> {
  const off = await db
    .updateTable("module_entitlement")
    .set({ active: false, try_until: null })
    .where("tenant_id", "=", tenantId)
    .where("module", "=", moduleId)
    .where("try_until", "is not", null)
    .returning("module")
    .execute();
  const ids = off.map((r) => r.module);
  await closeModuleTries(tenantId, ids, "stopped", now);
  if (ids.length) console.log(`[module-try] ${tenantId}: kipróbálás leállítva → ${ids.join(", ")}`);
  return ids;
}

export interface ModuleTryTickDeps {
  /** Re-render the tenant's live page (the module left it). */
  readonly rerender: (tenantId: string) => Promise<unknown>;
  /** The letter one day before the end; returns how many went out. */
  readonly remind: (tenantId: string, modules: readonly string[], until: Date) => Promise<number>;
}

export interface ModuleTryTickResult {
  readonly expired: number;
  readonly tenants: number;
  readonly reminded: number;
}

/**
 * The hourly step (scripts/offer-followup.mts): switch off every try past its end (no charge —
 * nothing is ever billed for a try), and send the reminder for those ending within a day.
 * Idempotent: an expired row has `try_until` cleared, a reminded one carries `reminded_at`.
 */
export async function runModuleTryTick(now: Date, deps: ModuleTryTickDeps): Promise<ModuleTryTickResult> {
  const due = await db
    .updateTable("module_entitlement")
    .set({ active: false, try_until: null })
    .where("active", "=", true)
    .where("try_until", "is not", null)
    .where("try_until", "<=", now)
    .returning(["tenant_id", "module"])
    .execute();
  const byTenant = new Map<string, string[]>();
  for (const r of due) byTenant.set(r.tenant_id, [...(byTenant.get(r.tenant_id) ?? []), r.module]);
  for (const [tenantId, ids] of byTenant) {
    await closeModuleTries(tenantId, ids, "expired", now);
    console.log(`[module-try] ${tenantId}: lejárt, kikapcsolva terhelés nélkül → ${ids.join(", ")}`);
    try {
      await deps.rerender(tenantId);
    } catch (e) {
      console.error(`[module-try] ${tenantId}: újrarenderelés ELBUKOTT a lejárat után:`, e);
    }
  }

  const dayAhead = new Date(now.getTime() + 24 * 3600 * 1000);
  const open = await db
    .selectFrom("module_try")
    .innerJoin("module_entitlement", (j) =>
      j
        .onRef("module_entitlement.tenant_id", "=", "module_try.tenant_id")
        .onRef("module_entitlement.module", "=", "module_try.module"),
    )
    .select(["module_try.id as id", "module_try.tenant_id as tenantId", "module_try.module as module", "module_try.try_until as until"])
    .where("module_try.ended_at", "is", null)
    .where("module_try.reminded_at", "is", null)
    .where("module_try.try_until", ">", now)
    .where("module_try.try_until", "<=", dayAhead)
    .where("module_entitlement.active", "=", true)
    .where("module_entitlement.try_until", "is not", null)
    .execute();
  const remindBy = new Map<string, { ids: string[]; rowIds: string[]; until: Date }>();
  for (const r of open) {
    const cur = remindBy.get(r.tenantId) ?? { ids: [], rowIds: [], until: new Date(r.until as unknown as string) };
    cur.ids.push(r.module);
    cur.rowIds.push(r.id);
    remindBy.set(r.tenantId, cur);
  }
  let reminded = 0;
  for (const [tenantId, g] of remindBy) {
    // Stamped BEFORE the send: a failing mail must not repeat every hour (it is logged loudly).
    await db.updateTable("module_try").set({ reminded_at: now.toISOString() }).where("id", "in", g.rowIds).execute();
    try {
      reminded += await deps.remind(tenantId, g.ids, g.until);
    } catch (e) {
      console.error(`[module-try] ${tenantId}: az emlékeztető levél ELBUKOTT:`, e);
    }
  }
  return { expired: due.length, tenants: byTenant.size, reminded };
}
