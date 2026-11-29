// ADR-0515 — the 7-day free module try (approved plan assets/design-refs/tenant-admin/modulok-dijak §6).
// What this proves, each leg a way a „free” try could cost the owner money or trust:
//   ① a paying tenant starts a try: the module is ON, its hard requirement comes with it
//      (booking → pricing), the end is the last instant of the 7th day after today (Budapest);
//   ② ⭐ NOTHING is billed: isBilledModule() skips it, totalMonthly does not grow, the renewal
//      module list (renewableModuleIds) does not carry it;
//   ③ the paid reconciliation (syncEntitlementsToPaid) does NOT revoke a running try;
//   ④ once per module: a second start → "already-tried"; owned → "owned"; frozen → "not-active";
//   ⑤ the cart: the tried module's switch reads OFF — leaving it unticked changes nothing,
//      ticking it is a PAID add (requiresPayment), never a free one;
//   ⑥ the reminder: one letter a day before the end, once (a second tick sends nothing);
//   ⑦ ⭐ the end: past try_until the tick switches it off, the outcome is 'expired', no order
//      and no payment exist; „Kikapcsolom most” switches off at once ('stopped');
//   ⑧ „Megtartom”: the paid activation (activateUpsell) clears the try — the module is owned,
//      billed, and the tick no longer touches it.
// ISOLATION: own throwaway database (scratch-db), created BEFORE the db client is imported.
// Run:  npx tsx scripts/module-try-check.mts   ·   --self-test (must go RED)

import pg from "pg";
import { execFileSync } from "node:child_process";
import { registerScratchDrop, scratchDbName, sweepStaleScratchDbs } from "./lib/scratch-db.mts";

const SELF_TEST = process.argv.includes("--self-test");
const SCRATCH_BASE = "citoviso_module_try_check";
const SCRATCH = scratchDbName(SCRATCH_BASE);
const PG = { host: process.env.PGHOST ?? "/tmp", port: Number(process.env.PGPORT ?? 5433), user: process.env.PGUSER ?? "postgres" };

let failed = 0;
function ok(cond: boolean, label: string, detail = ""): void {
  if (!cond) failed++;
  console.log(`${cond ? "✓" : "✗ FAIL"}  ${label}${cond ? "" : `\n     ↳ ${detail}`}`);
}
async function admin(q: string): Promise<void> {
  const c = new pg.Client({ ...PG, database: "postgres" });
  await c.connect();
  await c.query(q);
  await c.end();
}
await sweepStaleScratchDbs(PG, SCRATCH_BASE);
registerScratchDrop(PG, SCRATCH);
await admin(`DROP DATABASE IF EXISTS ${SCRATCH}`);
await admin(`CREATE DATABASE ${SCRATCH}`);
execFileSync("npx", ["tsx", "src/db/migrate.ts"], { env: { ...process.env, PGDATABASE: SCRATCH, DATABASE_URL: "" }, stdio: "pipe" });
process.env.PGDATABASE = SCRATCH;
process.env.DATABASE_URL = "";

const { db } = await import("../src/db/client.js");
const { sql } = await import("kysely");
const { getTenantModules, isBilledModule, setTenantModules } = await import("../src/tenant/modules.js");
const { applyModuleChange } = await import("../src/tenant/moduleChange.js");
const { startModuleTry, stopModuleTry, runModuleTryTick, moduleTryUntil } = await import("../src/tenant/moduleTry.js");
const { renewableModuleIds } = await import("../src/payment/billing.js");
const { syncEntitlementsToPaid } = await import("../src/tenant/paidEntitlements.js");
const { activateUpsell } = await import("../src/tenant/moduleUpsell.js");
const { loadPricing } = await import("../src/pricing.js");
const { budapestIsoDay } = await import("../src/text/budapestTime.js");
await loadPricing();

const def = await db.insertInto("scraper_definition").values({ label: "g", country: "HU", region: "g", industry: "sz" } as never).returning("id").executeTakeFirstOrThrow();
const run = await db.insertInto("scrape_run").values({ scraper_definition_id: def.id } as never).returning("id").executeTakeFirstOrThrow();
const lead = await db.insertInto("lead").values({ scrape_run_id: run.id, name: "Teszt", raw: sql`'{}'::jsonb` } as never).returning("id").executeTakeFirstOrThrow();
const tenant = await db.insertInto("tenant").values({ lead_id: lead.id, display_name: "Teszt" } as never).returning("id").executeTakeFirstOrThrow();
const prospect = await db.insertInto("prospect").values({ lead_id: lead.id, token: "moduleTryTok01" } as never).returning("id").executeTakeFirstOrThrow();
const initial = await db.insertInto("order_intent").values({
  prospect_id: prospect.id, kind: "initial", modules: JSON.stringify(["gallery", "rooms"]), price: 1000, billing_period: "monthly",
  status: "submitted", submitted_at: new Date(), buyer_type: "individual", buyer_name: "Teszt Vevő", buyer_country: "HU",
  buyer_zip: "8600", buyer_city: "Siófok", buyer_address: "Fő u. 1.", buyer_email: "teszt@pelda.hu",
} as never).returning("id").executeTakeFirstOrThrow();
// A converted customer: the initial checkout is PAID (the reconciliation reads exactly that).
await db.insertInto("payment").values({ order_intent_id: initial.id, amount: 1000, period: "monthly", status: "paid", paid_at: new Date() } as never).execute();
const end = new Date(Date.now() + 20 * 86400_000);
await db.insertInto("subscription").values({
  tenant_id: tenant.id, status: "active", current_period_start: new Date(), current_period_end: end, anchor_date: end,
  billing_period: "monthly", payment_method: "invoice",
} as never).execute();
await setTenantModules(tenant.id, ["gallery", "rooms"]);
const T0 = new Date();
const feeBefore = (await getTenantModules(tenant.id)).totalMonthly;

// ① start
console.log("\n① indítás");
const r = await startModuleTry(tenant.id, "booking", T0);
ok(r.ok && r.ids.includes("booking") && r.ids.includes("pricing"), "a foglalás a kötelező Árak-kal együtt indul", JSON.stringify(r));
ok(r.ok && budapestIsoDay(r.until) === budapestIsoDay(moduleTryUntil(T0)) && r.until.getTime() - T0.getTime() > 7 * 86400_000 - 1, "a vége a 7. nap utolsó pillanata", r.ok ? r.until.toISOString() : "");
let mv = await getTenantModules(tenant.id);
ok(mv.modules.find((m) => m.id === "booking")?.active === true && Boolean(mv.modules.find((m) => m.id === "booking")?.tryUntil), "a foglalás él, kipróbálásként jelölve");

// ② never billed
console.log("\n② nem számlázzuk");
if (SELF_TEST) await db.updateTable("module_entitlement").set({ try_until: null }).where("tenant_id", "=", tenant.id).where("module", "=", "booking").execute();
mv = await getTenantModules(tenant.id);
ok(!mv.modules.filter(isBilledModule).some((m) => m.id === "booking" || m.id === "pricing"), "⭐ a kipróbált modul nincs a számlázott tételek közt");
ok(mv.totalMonthly === feeBefore, "⭐ a havi díj nem nőtt", `${feeBefore} → ${mv.totalMonthly}`);
const renew = await renewableModuleIds(tenant.id);
ok(!renew.includes("booking") && !renew.includes("pricing"), "⭐ a megújítás nem viszi", renew.join(","));

// ③ reconciliation keeps it
console.log("\n③ fizetés-egyeztetés");
await syncEntitlementsToPaid(tenant.id);
mv = await getTenantModules(tenant.id);
ok(mv.modules.find((m) => m.id === "booking")?.active === true, "a futó kipróbálást az egyeztetés nem kapcsolja ki");

// ④ once per module, owned, frozen
console.log("\n④ egyszer modulonként");
const again = await startModuleTry(tenant.id, "booking", T0);
ok(!again.ok && again.reason === "already-tried", "második indítás → already-tried", JSON.stringify(again));
const owned = await startModuleTry(tenant.id, "gallery", T0);
ok(!owned.ok && owned.reason === "owned", "megvett modul → owned", JSON.stringify(owned));
await db.updateTable("subscription").set({ status: "frozen" } as never).where("tenant_id", "=", tenant.id).execute();
const frozen = await startModuleTry(tenant.id, "hours", T0);
ok(!frozen.ok && frozen.reason === "not-active", "felfüggesztve → not-active", JSON.stringify(frozen));
await db.updateTable("subscription").set({ status: "active" } as never).where("tenant_id", "=", tenant.id).execute();

// ⑤ the cart
console.log("\n⑤ a kosár");
const keepAsIs = await applyModuleChange(tenant.id, ["gallery", "rooms"]);
ok(!keepAsIs.cancelled.includes("booking") && !keepAsIs.requiresPayment.length, "jelöletlenül hagyva semmi nem változik", JSON.stringify(keepAsIs));
// (read-only probe: the classification, before any write — a paid add is never written here)
const buy = await applyModuleChange(tenant.id, ["gallery", "rooms", "booking", "pricing"]);
ok(buy.requiresPayment.includes("booking") && !buy.added.includes("booking"), "⭐ bepipálva FIZETŐS bővítés, nem ingyenes", JSON.stringify(buy));

// ⑥ reminder
console.log("\n⑥ emlékeztető");
const sent: string[][] = [];
const deps = { rerender: async () => true, remind: async (_t: string, ids: readonly string[]) => (sent.push([...ids]), 1) };
await runModuleTryTick(new Date(T0.getTime() + 2 * 86400_000), deps);
ok(sent.length === 0, "korán nem megy levél");
const dayBefore = new Date(r.ok ? r.until.getTime() - 12 * 3600_000 : 0);
await runModuleTryTick(dayBefore, deps);
ok(sent.length === 1 && sent[0]!.includes("booking"), "az utolsó napon egy levél megy", JSON.stringify(sent));
await runModuleTryTick(new Date(dayBefore.getTime() + 3600_000), deps);
ok(sent.length === 1, "második futás nem küld újra");

// ⑦ end without charge, and stop now
console.log("\n⑦ lejárat terhelés nélkül");
const after = new Date(r.ok ? r.until.getTime() + 60_000 : 0);
const res = await runModuleTryTick(after, deps);
mv = await getTenantModules(tenant.id);
ok(res.expired === 2 && mv.modules.find((m) => m.id === "booking")?.active === false, "⭐ lejáratkor kikapcsol", JSON.stringify(res));
const tries = await db.selectFrom("module_try").select(["module", "outcome"]).where("tenant_id", "=", tenant.id).execute();
ok(tries.every((t) => t.outcome === "expired"), "a kimenet 'expired'", JSON.stringify(tries));
const upsells = await db.selectFrom("order_intent").select("id").where("kind", "=", "upsell").execute();
ok(upsells.length === 0, "⭐ nincs rendelés, nincs terhelés", `${upsells.length} upsell order`);
const s2 = await startModuleTry(tenant.id, "hours", T0);
ok(s2.ok, "másik modul kipróbálható");
const off = await stopModuleTry(tenant.id, "hours");
mv = await getTenantModules(tenant.id);
ok(off.includes("hours") && mv.modules.find((m) => m.id === "hours")?.active === false, "„Kikapcsolom most” azonnal kikapcsol");

// ⑧ keep = paid activation
console.log("\n⑧ megtartás");
const s3 = await startModuleTry(tenant.id, "reviews", T0);
ok(s3.ok, "vélemények kipróbálás indul");
const oi = await db.insertInto("order_intent").values({
  prospect_id: prospect.id, tenant_id: tenant.id, kind: "upsell", modules: JSON.stringify(["reviews"]), price: 690,
  billing_period: "monthly", status: "submitted", submitted_at: new Date(),
} as never).returning("id").executeTakeFirstOrThrow();
await activateUpsell(oi.id);
mv = await getTenantModules(tenant.id);
const rv = mv.modules.find((m) => m.id === "reviews");
ok(rv?.active === true && !rv.tryUntil && mv.modules.filter(isBilledModule).some((m) => m.id === "reviews"), "⭐ megvéve: az Öné, számlázott, nem kipróbálás");
const kept = await db.selectFrom("module_try").select("outcome").where("tenant_id", "=", tenant.id).where("module", "=", "reviews").executeTakeFirst();
ok(kept?.outcome === "kept", "a kimenet 'kept'", JSON.stringify(kept));
await runModuleTryTick(new Date(T0.getTime() + 30 * 86400_000), deps);
mv = await getTenantModules(tenant.id);
ok(mv.modules.find((m) => m.id === "reviews")?.active === true, "a lejárati futás a megvett modulhoz nem nyúl");

await db.destroy();
console.log(failed ? `\n✗ module-try-check: ${failed} hiba` : "\n✓ module-try-check: minden zöld");
if (SELF_TEST) {
  console.log(failed ? "✓ self-test: a törött változaton PIROS (jó)" : "✗ self-test: a törött változaton is zöld — az őr vak");
  process.exit(failed ? 0 : 1);
}
process.exit(failed ? 1 : 0);
