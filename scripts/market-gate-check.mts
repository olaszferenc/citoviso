// gate-lane: own-fixture-only
//   ↑ ÍGÉRET (ADR-0229, audit 2026-09-25): ez a kapu CSAK a saját, futásonként bélyegzett fixture-ét írja és
//   olvassa vissza — a kapu-futtató ② fázisában a többi jelölt íróval PÁRHUZAMOSAN fut. Ha ide globális
//   olvasás/söprés/kölcsönzött sor kerül, vedd le a jelölést. Őr: scripts/gate-lane-check.mts.
// ADR-0111 guard — do the three market gates actually bite?
//
// The claim under test: a country whose legal pack is NOT approved gets no cold
// outreach, no pay-link and no live site. Each is asserted in BOTH directions on a
// throwaway market (an X-prefixed code derived from the pid — ISO 3166 reserves
// XA…XZ for user assignment, so it can never be a real country), because a gate that always blocks proves as little as one
// that never does.
//
// Two layers:
//   1. pure gate logic (no DB) — the outreach verdict, incl. the fail-closed default
//      that fires when a caller forgets to pass the market verdict;
//   2. real DB fixtures — a paid order in a closed market must get NO pay-link and
//      must NOT flip a site live. Structural greps would not catch a gate that was
//      wired after the thing it guards.
//
//   npx tsx scripts/market-gate-check.mts
import { checkOutreachDraft, type MarketVerdict } from "../src/outreach/outreachCheck.js";
import {
  approveMarket,
  isMarketApproved,
  normalizeCountryCode,
  revokeMarket,
  HOME_MARKET,
} from "../src/markets.js";
import { db } from "../src/db/client.js";
import { sql } from "kysely";
import { countryConfigSync, refreshCountries } from "../src/country.js";
import { installLegalPackFixture } from "./lib/legal-pack-fixture.mts";

let fails = 0;
function check(name: string, ok: boolean, detail = ""): void {
  if (!ok) fails++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail ? ` — ${detail}` : ""}`);
}

// Az ország-kapu jele a renderelt ok-soron. Szándékosan SAJÁT literál (nem a
// vizsgált modulból importált konstans): az őr ne a saját alanyától kérdezze meg,
// mit keressen. 2026-09-12-től emberi tárgy-prefix, nem „C-ORSZÁG" kód.
const COUNTRY_GATE = /^PIAC:/m;
const draft = {
  subject: "Készítettem egy mintaoldalt",
  body: "Kedves Szállásadó! …",
} as Parameters<typeof checkOutreachDraft>[0];

const blockedFor = (lang: string | undefined, market?: MarketVerdict): boolean =>
  checkOutreachDraft(draft, "Teszt Panzió", lang, market).reasons.some((r) => COUNTRY_GATE.test(r));

console.log("\n1. Outreach-kapu (tiszta logika, DB nélkül)");
check("jóváhagyott piac → NINCS ország-tiltás", !blockedFor("de", { country: "AT", approved: true }));
check("nem jóváhagyott piac → TILTVA", blockedFor("de", { country: "AT", approved: false }));
check("ismeretlen ország → TILTVA", blockedFor("de", { country: null, approved: false }));
// The important one: a call site that forgets the verdict must not thereby open a market.
check("verdikt NÉLKÜL, idegen nyelv → TILTVA (fail-closed)", blockedFor("pl", undefined));
check("verdikt nélkül, magyar → átmegy", !blockedFor("hu", undefined));
// And the home market still works through the normal path.
check("HU jóváhagyva → átmegy", !blockedFor("hu", { country: HOME_MARKET, approved: true }));
// A market that is open must not be blocked just because the language is foreign —
// this is the whole point of moving from `lang !== "hu"` to a per-country decision.
check(
  "nyitott piac idegen nyelven → átmegy",
  !blockedFor("de", { country: "AT", approved: true }),
  "a nyelv-alapú régi szabály maradványa",
);

// Per-run throwaway country: the dev DB is shared, so a FIXED "XX" would be deleted
// and re-approved under a sibling session's run. "X" + a letter from the pid.
const XX = "X" + String.fromCharCode(65 + (process.pid % 26));
console.log(`\n2. Piac-nyilvántartás (DB, eldobható ${XX} ország)`);
await db.deleteFrom("market_log").where("country", "=", XX).execute();
await db.deleteFrom("market").where("country", "=", XX).execute();
// ORSZÁG-RÉTEG 3/7 (ADR-0458): a market opens only with a COMPLETE legal pack in the country
// row's language. The throwaway country gets its own row (a copy of the HU row, removed in the
// finally blocks below) and — after the "approved but no pack" leg — a marker FIXTURE pack
// (scripts/lib/legal-pack-fixture.mts: never a translation, lives in a temp directory).
await db.deleteFrom("country").where("iso2", "=", XX).execute();
await sql`
  insert into country (iso2, name, aliases, default_lang, time_zone, currency, pricing_region, area_bbox,
    search_keywords, portal_domains, own_site_tlds, search_lang, search_region, browser_locale, accept_language,
    dial_code, trunk_prefix, mobile_prefixes, phone_plan, phone_nsn_min, phone_nsn_max,
    outreach_channels, send_window_from, send_window_to, daily_quota, invoice_lang, legal_pack, payment_provider,
    tourist_tax_model, public_holidays, sender_name)
  select ${XX}, ${"_mkt_check " + XX}, '[]'::jsonb, default_lang, time_zone, currency, pricing_region, area_bbox,
    search_keywords, '[]'::jsonb, own_site_tlds, search_lang, ${XX}, browser_locale, accept_language,
    dial_code, trunk_prefix, mobile_prefixes, phone_plan, phone_nsn_min, phone_nsn_max,
    outreach_channels, send_window_from, send_window_to, daily_quota, invoice_lang, ${XX}, payment_provider,
    tourist_tax_model, '["01-01"]'::jsonb, 'Ana Proba'
  from country where iso2 = 'HU'`.execute(db);
await refreshCountries();
// ORSZÁG-RÉTEG 3/8 (ADR-0460): the gate is approval + the country's READINESS (countryReadiness):
// besides the legal pack, a non-HU country needs holidays (the copy above lists one every-year
// day — HU's empty list is only a warning for HU itself) and an invoiceable (EU) code — the
// throwaway user-assigned code is declared EU for THIS process (a test-only switch the readiness
// honours for XA…XZ only; country-layer-check ⑪ keeps it out of .env).
process.env.CIT_READINESS_EU_FIXTURE = XX;
try {
  check("ismeretlen ország nincs jóváhagyva", !(await isMarketApproved(XX)));
  check("indoklás nélkül NEM nyílik meg", !(await approveMarket({ country: XX, actor: "teszt", reason: "" })));
  check("…és sor sem keletkezett", !(await isMarketApproved(XX)));
  check(
    "indoklással megnyílik",
    await approveMarket({ country: XX, actor: "teszt", reason: "ADR-0111 önteszt" }),
  );
  check("jóváhagyva, de jogi csomag nélkül ZÁRVA (ország-réteg 3/7)", !(await isMarketApproved(XX)));
  await installLegalPackFixture({ [XX]: countryConfigSync(XX)!.defaultLang });
  check("a kapu most nyitva (jóváhagyás + teljes csomag)", await isMarketApproved(XX));
  check("kisbetűs írásmód ugyanaz a piac", await isMarketApproved(XX.toLowerCase()), "normalizálás nélkül két piac lenne");
  check(
    "lezárható",
    await revokeMarket({ country: XX, actor: "teszt", reason: "önteszt vége" }),
  );
  check("lezárás után zárva", !(await isMarketApproved(XX)));
  const log = await db.selectFrom("market_log").select("action").where("country", "=", XX).execute();
  check("mindkét döntés naplózva", log.length === 2, `${log.length} naplósor`);
  check("a HAZAI piac innen nem zárható le", !(await revokeMarket({ country: HOME_MARKET, actor: "teszt", reason: "próba" })));
  check("…és tényleg nyitva maradt", await isMarketApproved(HOME_MARKET));
} finally {
  await db.deleteFrom("market_log").where("country", "=", XX).execute();
  await db.deleteFrom("market").where("country", "=", XX).execute();
}

console.log("\n3. Fizetési kapu (valódi order, valódi requestPayment)");
// A full fixture chain, torn down at the end: scrape area → lead → prospect → order.
const ids: Record<string, string> = {};
try {
  const def = await db
    .insertInto("scraper_definition")
    .values({
      label: "_mkt_check",
      country: XX,
      region: "_mkt_check",
      city: null,
      industry: "szallas",
      sources: JSON.stringify(["osm"]),
      lead_cap: 1,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  ids.defId = def.id;
  const run = await db
    .insertInto("scrape_run")
    .values({ scraper_definition_id: def.id, stats: JSON.stringify({}) })
    .returning("id")
    .executeTakeFirstOrThrow();
  ids.runId = run.id;
  const lead = await db
    .insertInto("lead")
    .values({ scrape_run_id: run.id, name: "_mkt_check panzió", raw: JSON.stringify({}) })
    .returning("id")
    .executeTakeFirstOrThrow();
  ids.leadId = lead.id;
  const artifact = await db
    .insertInto("mock_artifact")
    .values({ lead_id: lead.id, status: "approved", inputs: JSON.stringify({}) })
    .returning("id")
    .executeTakeFirstOrThrow();
  ids.artifactId = artifact.id;
  const prospect = await db
    .insertInto("prospect")
    .values({ lead_id: lead.id, mock_artifact_id: artifact.id, token: `mktchk${Date.now()}` })
    .returning("id")
    .executeTakeFirstOrThrow();
  ids.prospectId = prospect.id;
  // ⛔ A TENANT KÉSŐBB SZÜLETIK, közvetlenül a megújulás-ág előtt (2026-09-20).
  // Eddig itt jött létre, mert a megújulás-ág megköveteli — csakhogy ettől a lead a
  // HÁROM INITIAL ág alatt is „már vásárolt" volt, és az ADR-0191 kapu (jogosan)
  // megtagadta a pay-linket. Az őr így a PIAC-kapu helyett egy másik kaput mért
  // volna, és pirosra ment egy hibátlan terméken.
  const order = await db
    .insertInto("order_intent")
    .values({
      prospect_id: prospect.id,
      price: 9900,
      kind: "initial",
      buyer_name: "_mkt_check Teszt",
      buyer_type: "individual",
      buyer_country: XX,
      buyer_email: "mkt@example.invalid",
      modules: JSON.stringify([]),
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  ids.orderId = order.id;

  // ⛔ MOCK ÁTJÁRÓ, KÖTELEZŐEN (2026-09-24). A .env-ben PAYMENT_GATEWAY=barion áll,
  // így ez az őr eddig VALÓDI Barion sandbox-fizetést indított (ághoz kettőt), a
  // `finally` pedig törölte a payment sort. 30 perc múlva a Barion lejáratta őket,
  // a callbackje nem talált sort → 400 → „Unsuccessful callback in your shop!"
  // levél, commitonként. A zaj pont azt a levelet temette volna el, ami egy VALÓDI
  // fizetés elveszett callbackjéről szól. Az őr a PIAC-kaput méri, nem a Bariont.
  // A .env-t a config a static importoknál már betöltötte; a getGateway() lustán,
  // az első hívásnál olvas — ezért ez az értékadás még időben van. Hogy tényleg
  // időben van-e, azt nem hisszük el, hanem az első requestPayment ELŐTT lemérjük.
  process.env.PAYMENT_GATEWAY = "mock";
  const { getGateway } = await import("../src/payment/index.js");
  if (getGateway().name !== "mock") {
    // throw, not exit: the `finally` below must still tear the fixtures down.
    throw new Error(
      `ELŐFELTÉTEL: az átjáró "${getGateway().name}", nem "mock" — az őr valódi ` +
        "fizetést indítana. Leállok, mielőtt bármit kiküldenék.",
    );
  }
  const { requestPayment } = await import("../src/payment/service.js");

  // CLOSED market → no pay-link. The order stays recorded; nothing is taken.
  const closed = await requestPayment(order.id);
  check("zárt piac → NINCS fizetési link", closed === null, `kapott: ${JSON.stringify(closed)}`);

  // OPEN market → the gate lets it through. (It may still fail further down on the
  // gateway config in a dev environment; what we assert is that THIS gate no longer
  // refuses — i.e. the failure reason changed.)
  await approveMarket({ country: XX, actor: "teszt", reason: "ADR-0111 fizetési önteszt" });
  const opened = await requestPayment(order.id).catch((e: Error) => `THREW:${e.message}`);
  check(
    "nyitott piac → a piac-kapu már nem tiltja",
    opened !== null,
    "a kapu nyitott piacon is elutasított",
  );

  // And back: revoking closes it again — the gate reads live state, not a boot-time cache.
  await revokeMarket({ country: XX, actor: "teszt", reason: "önteszt vége" });
  const reclosed = await requestPayment(order.id);
  check("visszazárás után újra NINCS link", reclosed === null);

  // A RENEWAL must survive a closed market: an existing customer may not be made
  // unable to pay by a decision of ours (ADR-0111).
  // The DB requires kind+tenant to agree (order_intent_upsell_tenant_chk): an initial
  // order has no tenant, a renewal must have one. Flip both in one statement.
  // A tenant only comes into existence HERE — while the initial legs ran, this lead
  // was not yet a customer (see the note at the fixture above).
  const tenant = await db
    .insertInto("tenant")
    .values({ lead_id: lead.id, display_name: "_mkt_check tenant" })
    .returning("id")
    .executeTakeFirstOrThrow();
  ids.tenantId = tenant.id;
  await db
    .updateTable("order_intent")
    .set({ kind: "renewal", tenant_id: tenant.id })
    .where("id", "=", order.id)
    .execute();
  const renewal = await requestPayment(order.id).catch((e: Error) => `THREW:${e.message}`);
  check(
    "zárt piac + MEGÚJULÁS → a kapu nem tiltja",
    renewal !== null,
    "a meglévő ügyfél nem tudna fizetni",
  );
} finally {
  if (ids.orderId) await db.deleteFrom("payment").where("order_intent_id", "=", ids.orderId).execute();
  if (ids.orderId) await db.deleteFrom("order_intent").where("id", "=", ids.orderId).execute();
  if (ids.prospectId) await db.deleteFrom("prospect").where("id", "=", ids.prospectId).execute();
  if (ids.tenantId) await db.deleteFrom("tenant").where("id", "=", ids.tenantId).execute();
  if (ids.artifactId) await db.deleteFrom("mock_artifact").where("id", "=", ids.artifactId).execute();
  if (ids.leadId) await db.deleteFrom("lead").where("id", "=", ids.leadId).execute();
  if (ids.runId) await db.deleteFrom("scrape_run").where("id", "=", ids.runId).execute();
  if (ids.defId) await db.deleteFrom("scraper_definition").where("id", "=", ids.defId).execute();
  await db.deleteFrom("market_log").where("country", "=", XX).execute();
  await db.deleteFrom("market").where("country", "=", XX).execute();
}

console.log("\n4. Élesítési kapu — SORREND (a kapu a live-kapcsoló ELŐTT)");
// A DB fixture for activate() would need the whole convertLead chain; what actually
// breaks in practice is ORDER, not existence: a gate placed after the `status: "live"`
// update would let a site go live and only then complain. So assert the order in the
// source, on the activate() body alone.
{
  const { readFile } = await import("node:fs/promises");
  const src = await readFile(new URL("../src/payment/service.ts", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("async function activate("));
  const gateAt = body.indexOf("isMarketApproved(oi.buyerCountry)");
  const liveAt = body.indexOf('status: "live"');
  check("az activate() hívja a piac-kaput", gateAt > -1);
  check("a live-kapcsoló létezik", liveAt > -1);
  check(
    "a kapu MEGELŐZI az élesítést",
    gateAt > -1 && liveAt > -1 && gateAt < liveAt,
    `kapu@${gateAt} vs live@${liveAt}`,
  );
  // The refusal must be loud: a paid activation that stops silently is the failure
  // mode this codebase has already been bitten by.
  const refusal = body.slice(gateAt, liveAt);
  check("a megtagadás naplóz (nem néma)", /console\.error/.test(refusal));
  check("…és kimondja, hogy a vevő FIZETETT", /FIZETETT/.test(refusal));
}

// The throwaway country row (ország-réteg 3/7) goes with the run.
await db.deleteFrom("country").where("iso2", "=", XX).execute();

console.log(
  fails === 0
    ? "\n✅ market-gate-check: a piac-kapuk fognak (outreach + fizetés + nyilvántartás)."
    : `\n🔴 market-gate-check: ${fails} hiba.`,
);
process.exit(fails === 0 ? 0 : 1);
