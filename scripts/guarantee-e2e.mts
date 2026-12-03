// KÖZVETLEN-VENDÉG GARANCIA végpróba (ADR-0560) — SAJÁT scratch adatbázison (a közös dev-DB-hez nem nyúl):
//   npx tsx scripts/guarantee-e2e.mts
//
// ① a 0176 alapértékei (HU 6/6, más ország 0/0); ② a fizetős előfizetés SZÜLETÉSE rögzíti a garanciát (a régi
// előfizető modulvásárlása nem; kikapcsolt ország nem); ③ havi: az ablak közben normál rendelés, az ablak végén
// 0 megkeresés → 6 hónap rendelés és terhelés nélkül + levél, utána normál rendelés (egyszer); ④ 1 foglalási kérés
// vagy 1 érdeklődés → nincs ingyen hónap; ⑤ éves: az ingyen hónapok a kifizetett év után; ⑥ a /garancia oldal és a
// jogi csomag: csak bekapcsolt garanciánál; ⑦ az admin: validálás + mentés.
import pg from "pg";
import { execFileSync } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { registerScratchDrop, scratchDbName, sweepStaleScratchDbs } from "./lib/scratch-db.mts";

const SCRATCH_BASE = "citoviso_guar_e2e";
const SCRATCH = scratchDbName(SCRATCH_BASE);
const PG = { host: process.env.PGHOST ?? "/tmp", port: Number(process.env.PGPORT ?? 5433), user: process.env.PGUSER ?? "postgres" };

process.env.EMAIL_PROVIDER = "mock";
process.env.SMS_PROVIDER = "mock";
process.env.INVOICE_PROVIDER = "mock";
process.env.PAYMENT_GATEWAY = "mock";
process.env.REGISTRAR_PROVIDER = "mock";
process.env.PUBLIC_BASE_URL = "https://citoviso.test";
process.env.PUBLIC_SITE_URL = "https://citoviso.test";
process.env.I18N_BOOT_TOPUP = "0";
for (const k of ["ANTHROPIC_API_KEY", "GOOGLE_MAPS_API_KEY", "SZAMLAZZ_AGENT_KEY", "BARION_POSKEY"]) process.env[k] = "";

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

// Network fence: nothing leaves the machine.
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (/^https?:\/\/(127\.0\.0\.1|localhost)/.test(url)) return realFetch(input, init);
  return new Response("blocked by guarantee-e2e fence", { status: 599 });
}) as typeof fetch;

const { db } = await import("../src/db/client.js");
const { sql } = await import("kysely");
const { refreshCountries, countryConfigSync } = await import("../src/country.js");
const pricing = await import("../src/pricing.js");
const { convertLead } = await import("../src/conversion/provision.js");
const { ensureSubscriptionForOrder } = await import("../src/payment/subscription.js");
const { mintRenewalForTenant } = await import("../src/payment/billing.js");
const { serveOwnLegalPage } = await import("../src/server/legalViews.js");
const { legalSources } = await import("../src/legalPack.js");
const dispatch = await import("../src/countryDispatch.js");

let fails = 0;
function check(name: string, ok: boolean, detail = ""): void {
  if (!ok) fails++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail ? ` — ${detail}` : ""}`);
}

await refreshCountries();
await pricing.loadPricing(true);
const { createFixtureParent } = await import("./lib/fixture-parent.mts");
const parent = await createFixtureParent(db as never, "guare2e");
const stamp = Date.now().toString(36);
const MOCK_REL = `sites/_guare2e_${stamp}.html`;
await mkdir(path.resolve(process.cwd(), "sites"), { recursive: true });
await writeFile(path.resolve(process.cwd(), MOCK_REL), "<!doctype html><html><head><title>t</title></head><body><h1>x</h1></body></html>", "utf8");
const tenants: string[] = [];
const MODS = ["gallery", "location", "enquiry", "rooms"];
let tok = 0;

/** A lead → provisioned tenant + a paid initial order (paid on `paidDay`); the subscription is NOT made here. */
async function buyer(name: string, paidDay: string, period: "monthly" | "annual" = "monthly") {
  const l = await db.insertInto("lead").values({ scrape_run_id: parent.runId, name, qualification: "no_site", raw: JSON.stringify({ country: "HU" }) }).returning("id").executeTakeFirstOrThrow();
  const a = await db.insertInto("mock_artifact").values({ lead_id: l.id, path: MOCK_REL, status: "approved", inputs: JSON.stringify({ guard: "guarantee-e2e" }) }).returning("id").executeTakeFirstOrThrow();
  const r = await convertLead(l.id, a.id, MODS);
  tenants.push(r.tenantId);
  const p = await db.insertInto("prospect").values({ lead_id: l.id, token: `guare2e${stamp}${tok++}`, sent_at: new Date(paidDay), email_sent_at: new Date(paidDay), segment: "nincs_honlap" } as never).returning("id").executeTakeFirstOrThrow();
  const price = period === "annual" ? pricing.computeAnnual(MODS, "hu") : pricing.computeMonthly(MODS, "hu");
  const oi = await db.insertInto("order_intent").values({ prospect_id: p.id, pricing_region: "hu", currency: "HUF", modules: JSON.stringify(MODS), price, kind: "initial", status: "submitted", submitted_at: new Date(paidDay), billing_period: period } as never).returning("id").executeTakeFirstOrThrow();
  await db.insertInto("payment").values({ order_intent_id: oi.id, amount: price, currency: "HUF", period, status: "paid", paid_at: new Date(`${paidDay}T10:00:00Z`) } as never).execute();
  return { tenantId: r.tenantId, siteId: r.siteId, orderId: oi.id, prospectId: p.id };
}
const guar = (tenantId: string) => db.selectFrom("tenant_guarantee").selectAll().where("tenant_id", "=", tenantId).executeTakeFirst();
const subOf = (tenantId: string) => db.selectFrom("subscription").selectAll().where("tenant_id", "=", tenantId).executeTakeFirstOrThrow();
const setPeriodEnd = (tenantId: string, day: string) =>
  db.updateTable("subscription").set({ current_period_end: day } as never).where("tenant_id", "=", tenantId).execute();
const day = (v: unknown): string => String(v).slice(0, 10);

try {
  console.log("① a 0176 alapértékei");
  const hu = countryConfigSync("HU");
  check("HU: 6 hónap / 6 ingyen hónap", hu?.guaranteeMonths === 6 && hu?.guaranteeFreeMonths === 6, JSON.stringify([hu?.guaranteeMonths, hu?.guaranteeFreeMonths]));
  const others = (await db.selectFrom("country").select(["iso2", "guarantee_months", "guarantee_free_months"]).where("iso2", "!=", "HU").execute());
  check("minden más ország 0/0", others.length > 0 && others.every((r) => r.guarantee_months === 0 && r.guarantee_free_months === 0), JSON.stringify(others.slice(0, 3)));

  console.log("② felvétel a születéskor");
  const a = await buyer("Garancia Havi (e2e)", "2025-01-10");
  await ensureSubscriptionForOrder(a.orderId);
  const ga = await guar(a.tenantId);
  check("új előfizetés → garancia-sor: HU, 6/6, ablak [2025-01-10, 2025-07-10), pending", !!ga && ga.country === "HU" && ga.window_months === 6 && ga.free_months === 6 && day(ga.window_start) === "2025-01-10" && day(ga.window_end) === "2025-07-10" && ga.status === "pending", JSON.stringify(ga));
  check("a feltétel-verzió rögzítve", ga?.terms_version === "1.0");

  // An older subscriber (subscription before this feature) buys a module later → no guarantee.
  const old = await buyer("Régi Előfizető (e2e)", "2025-02-01");
  await db.insertInto("subscription").values({ tenant_id: old.tenantId, pricing_region: "hu", currency: "HUF", billing_period: "monthly", anchor_date: "2024-05-01", current_period_start: "2025-01-01", current_period_end: "2025-02-01" } as never).execute();
  await ensureSubscriptionForOrder(old.orderId);
  check("régi előfizető későbbi fizetése → nincs garancia-sor", !(await guar(old.tenantId)));

  // The country switched off at purchase time → no guarantee.
  await db.updateTable("country").set({ guarantee_months: 0, guarantee_free_months: 0 }).where("iso2", "=", "HU").execute();
  await refreshCountries();
  const off = await buyer("Kikapcsolt Ország (e2e)", "2025-01-10");
  await ensureSubscriptionForOrder(off.orderId);
  check("kikapcsolt ország → nincs garancia-sor", !(await guar(off.tenantId)));
  await db.updateTable("country").set({ guarantee_months: 6, guarantee_free_months: 6 }).where("iso2", "=", "HU").execute();
  await refreshCountries();

  console.log("③ havi, 0 megkeresés");
  // The owner's address the billing letters go to (the fixture tenant has none until the setup sets it).
  await db.insertInto("tenant_user").values({ tenant_id: a.tenantId, username: `guare2e${stamp}`, contact_email: "tulaj@example.test" } as never).execute();
  await setPeriodEnd(a.tenantId, "2025-06-10");
  const m1 = await mintRenewalForTenant(a.tenantId, new Date());
  check("ablak közben (06-10): normál megújítási rendelés", !!m1.orderIntentId && (m1.price ?? 0) > 0, JSON.stringify(m1));
  check("ablak közben: a garancia még pending", (await guar(a.tenantId))?.status === "pending");
  await setPeriodEnd(a.tenantId, "2025-07-10");
  const m2 = await mintRenewalForTenant(a.tenantId, new Date());
  const ga2 = await guar(a.tenantId);
  const sa2 = await subOf(a.tenantId);
  check("ablak végén, 0 megkeresés: NINCS rendelés", m2.orderIntentId === null, JSON.stringify(m2));
  check("a periódus 6 hónappal díj nélkül lépett: [2025-07-10, 2026-01-10)", day(sa2.current_period_start) === "2025-07-10" && day(sa2.current_period_end) === "2026-01-10", `${day(sa2.current_period_start)} – ${day(sa2.current_period_end)}`);
  check("garancia-sor: free, 0 megkeresés, ingyen [2025-07-10, 2026-01-10), értesítve", ga2?.status === "free" && ga2.contacts === 0 && day(ga2.free_from) === "2025-07-10" && day(ga2.free_until) === "2026-01-10" && !!ga2.applied_at && !!ga2.notified_at, JSON.stringify(ga2));
  const noRenewal = await db.selectFrom("order_intent").select("id").where("tenant_id", "=", a.tenantId).where("renewal_period_start", "=", "2025-07-10" as never).execute();
  check("a 07-10-i periódusra nincs order_intent", noRenewal.length === 0);
  const logged = await db.selectFrom("tenant_message").select(["subject"]).where("tenant_id", "=", a.tenantId).where("subject", "like", "%hónap ingyen%").execute();
  check("az ügyfél levelet kapott az ingyen hónapokról (a tenant üzenetei között)", logged.length > 0, JSON.stringify(logged));
  const m3 = await mintRenewalForTenant(a.tenantId, new Date());
  check("egyszeriség: a következő megújulás (2026-01-10) normál rendelés", !!m3.orderIntentId && (m3.price ?? 0) > 0, JSON.stringify(m3));

  console.log("④ havi, 1 megkeresés");
  const b = await buyer("Garancia Foglalással (e2e)", "2025-01-10");
  await ensureSubscriptionForOrder(b.orderId);
  const unit = await db.insertInto("site_unit").values({ site_id: b.siteId, name: "Szoba" } as never).returning("id").executeTakeFirstOrThrow();
  await db.insertInto("booking_request").values({
    site_id: b.siteId, unit_id: unit.id, guest_name: "Vendég", guest_email: "vendeg@example.test", date_from: "2025-08-01", date_to: "2025-08-03",
    action_token: `guare2e${stamp}b`, created_at: new Date("2025-03-15T12:00:00Z"),
  } as never).execute();
  await setPeriodEnd(b.tenantId, "2025-07-10");
  const mb = await mintRenewalForTenant(b.tenantId, new Date());
  const gb = await guar(b.tenantId);
  check("1 foglalási kérés az ablakban → normál rendelés", !!mb.orderIntentId && (mb.price ?? 0) > 0, JSON.stringify(mb));
  check("garancia-sor: met, 1 megkeresés, ingyen időszak nélkül", gb?.status === "met" && gb.contacts === 1 && gb.free_from === null, JSON.stringify(gb));

  const c = await buyer("Garancia Érdeklődéssel (e2e)", "2025-01-10");
  await ensureSubscriptionForOrder(c.orderId);
  await db.insertInto("site_guest_contact" as never).values({ site_id: c.siteId, kind: "enquiry", source: "google", created_at: new Date("2025-05-02T08:00:00Z") } as never).execute();
  // A contact AFTER the window does not count for it (but this tenant has one inside).
  await setPeriodEnd(c.tenantId, "2025-07-10");
  const mc = await mintRenewalForTenant(c.tenantId, new Date());
  check("1 érdeklődés (site_guest_contact) az ablakban → normál rendelés, met", !!mc.orderIntentId && (await guar(c.tenantId))?.status === "met", JSON.stringify(mc));

  const late = await buyer("Garancia Késői Érdeklődés (e2e)", "2025-01-10");
  await ensureSubscriptionForOrder(late.orderId);
  await db.insertInto("site_guest_contact" as never).values({ site_id: late.siteId, kind: "enquiry", source: "direct", created_at: new Date("2025-07-20T08:00:00Z") } as never).execute();
  await setPeriodEnd(late.tenantId, "2025-07-10");
  const ml = await mintRenewalForTenant(late.tenantId, new Date());
  check("az ablak UTÁN jött érdeklődés nem számít → ingyen hónapok", ml.orderIntentId === null && (await guar(late.tenantId))?.status === "free", JSON.stringify(ml));

  console.log("⑤ éves");
  const y = await buyer("Garancia Éves (e2e)", "2024-03-01", "annual");
  await ensureSubscriptionForOrder(y.orderId);
  const sy = await subOf(y.tenantId);
  check("éves: az első periódus vége 2025-03-01", day(sy.current_period_end) === "2025-03-01", day(sy.current_period_end));
  const my = await mintRenewalForTenant(y.tenantId, new Date());
  const sy2 = await subOf(y.tenantId);
  check("éves: a kifizetett év után 6 hónap ingyen [2025-03-01, 2025-09-01), rendelés nélkül", my.orderIntentId === null && day(sy2.current_period_start) === "2025-03-01" && day(sy2.current_period_end) === "2025-09-01", `${JSON.stringify(my)} ${day(sy2.current_period_start)} – ${day(sy2.current_period_end)}`);
  const my2 = await mintRenewalForTenant(y.tenantId, new Date());
  const oy = my2.orderIntentId ? await db.selectFrom("order_intent").select(["billing_period", "price"]).where("id", "=", my2.orderIntentId).executeTakeFirst() : null;
  check("éves: utána a következő éves díj (2025-09-01)", oy?.billing_period === "annual" && (oy?.price ?? 0) > 0, JSON.stringify(oy));

  console.log("⑥ feltétel-oldal és jogi csomag");
  const page = await serveOwnLegalPage("/garancia", new URLSearchParams());
  check("/garancia (HU): 200, a számokkal", page?.status === 200 && /6 hónap/.test(page.html) && /Vendég-garancia feltételei/.test(page.html) && !/\{\{|\{MONTHS\}/.test(page.html), String(page?.status));
  const hr = await serveOwnLegalPage("/garancia", new URLSearchParams("c=HR"));
  check("/garancia?c=HR (nincs garancia): 404", hr?.status === 404, String(hr?.status));
  const hrOff = [...(await legalSources("HR")).values()].filter((d) => d === "guarantee").length;
  await db.updateTable("country").set({ guarantee_months: 3, guarantee_free_months: 2 }).where("iso2", "=", "HR").execute();
  await refreshCountries();
  const hrOn = [...(await legalSources("HR")).values()].filter((d) => d === "guarantee").length;
  check("HR jogi csomag: garancia nélkül 0 garancia-egység, bekapcsolva > 0", hrOff === 0 && hrOn > 0, `${hrOff} → ${hrOn}`);
  await db.updateTable("country").set({ guarantee_months: 0, guarantee_free_months: 0 }).where("iso2", "=", "HR").execute();
  await refreshCountries();

  console.log("⑦ admin");
  const stored = (await dispatch.storedDispatch("HU"))!;
  const bad = dispatch.draftFromDispatchForm(new URLSearchParams("guaranteeMonths=6&guaranteeFreeMonths=0"), stored.draft);
  check("csak idő, ingyen hónap nélkül → hiba", !!dispatch.validateDispatch({ ...stored.draft, guaranteeMonths: bad.guaranteeMonths, guaranteeFreeMonths: bad.guaranteeFreeMonths }, stored.cfg).guarantee);
  const tooMany = dispatch.validateDispatch({ ...stored.draft, guaranteeMonths: 37, guaranteeFreeMonths: 1 }, stored.cfg);
  check("37 hónap → hiba", !!tooMany.guarantee);
  const ok = { ...stored.draft, guaranteeMonths: 12, guaranteeFreeMonths: 4 };
  check("12/4 → hibátlan", !dispatch.validateDispatch(ok, stored.cfg).guarantee);
  const ch = dispatch.dispatchChanges(stored.draft, ok);
  check("az összesítő mutatja a két változást", ch.filter((x) => /Garancia/.test(x.label)).length === 2, JSON.stringify(ch));
  await dispatch.saveDispatch("HU", ok);
  const hu2 = countryConfigSync("HU");
  check("mentés → az ország-sor 12/4", hu2?.guaranteeMonths === 12 && hu2?.guaranteeFreeMonths === 4);
  check("a már rögzített garancia nem változik (6/6 marad)", (await guar(a.tenantId))?.free_months === 6 && (await guar(a.tenantId))?.window_months === 6);
} finally {
  await rm(path.resolve(process.cwd(), MOCK_REL), { force: true });
  for (const t of tenants) await rm(path.resolve(process.cwd(), "sites", t), { recursive: true, force: true });
  await db.destroy();
}
console.log(fails ? `\n✗ ${fails} hiba` : "\n✓ minden rendben");
process.exit(fails ? 1 : 0);
