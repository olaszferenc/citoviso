// PT ALAP (brief pt-inditas/A-portugal-alap, 2026-12-16) ACCEPTANCE — PORTUGAL, in a SCRATCH database (never the shared
// dev DB, never production). No AI call, no network (fenced), nothing is sent. The pattern: country-gr-e2e.
//
// The PT row is migration 0150's master data + 0199's start (keywords, holidays, quota 0, owner window, no-site plans);
// the lexicon, the gazetteer, the register source and the legal schema are the real ones. Walked:
//   ① the row as migrated: EUR / pt / Europe/Lisbon / +351 / pt-PT, e-mail only, .pt + .com, the price region = HR one
//      to one, the holidays from the automatic source, the quota 0, plans for no-site lodgings only, the owner sees
//      the first 30; readiness green on data / holidays / channel / lexicon; the market gate shut;
//   ② the send window in Lisbon: 08:30 open, 17:30 shut, 25 April and Corpus Christi 2026 shut;
//   ③ the phone plan: a mobile 91x and a landline 2x read as +351, 9 digits, the mobile recognised;
//   ④ the Portuguese letters: ã õ ç folded in the slug and the Booking slug, the gazetteer finds Portimão with and
//      without its tilde, the discovery areas run in the register-measured order (reg-area-rank); hotels / resorts / hostels are no plan's;
//   ⑤ the register source: the RNAL record id read off a listing's text (the lexicon's pattern) and a record page —
//      a person holder's address proves the lead when the listing printed its id and the record is in its town, a
//      company holder's never, a name-only tie needs the same name AND town;
//   ⑥ a PT lead → the mock is Portuguese (html lang="pt", no Hungarian catalog string, no forint, no Balaton), the
//      domain suggestion ASCII (ã → a), never .hu;
//   ⑦ the legal schema: NIF (pt_nif check) and the AL number mandatory on the imprint;
//   ⑧ HU: row byte-identical, its gate open.
//
//   npx tsx scripts/country-pt-e2e.mts
import pg from "pg";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerScratchDrop, scratchDbName, sweepStaleScratchDbs } from "./lib/scratch-db.mts";

const SCRATCH_BASE = "citoviso_pt_e2e";
const SCRATCH = scratchDbName(SCRATCH_BASE);
const PG = { host: process.env.PGHOST ?? "/tmp", port: Number(process.env.PGPORT ?? 5433), user: process.env.PGUSER ?? "postgres" };

process.env.CIT_SHOT = "1";
process.env.EMAIL_PROVIDER = "mock";
process.env.SMS_PROVIDER = "mock";
process.env.MMS_PROVIDER = "mock";
process.env.INVOICE_PROVIDER = "mock";
process.env.PAYMENT_GATEWAY = "mock";
process.env.REGISTRAR_PROVIDER = "mock";
process.env.PUBLIC_BASE_URL = "https://citoviso.test";
process.env.I18N_BOOT_TOPUP = "0";
process.env.CONSOLE_PORT = "0";
process.env.EMAIL_BCC = "";
for (const k of ["ANTHROPIC_API_KEY", "GOOGLE_MAPS_API_KEY", "SZAMLAZZ_AGENT_KEY", "BARION_POSKEY", "OUTREACH_SMS_ALLOWLIST"]) process.env[k] = "";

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

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (/^https?:\/\/(127\.0\.0\.1|localhost)/.test(url)) return realFetch(input, init);
  return new Response("blocked by country-pt-e2e fence", { status: 599 });
}) as typeof fetch;

const REPO = process.cwd();
const { db } = await import("../src/db/client.js");
const { sql } = await import("kysely");
const { refreshCountries, countryConfigSync } = await import("../src/country.js");
const { countryReadiness } = await import("../src/countryReadiness.js");
const { isMarketApproved, marketGate } = await import("../src/markets.js");
const { generateEngineMock } = await import("../src/generator/generateEngine.js");
const { loadLead } = await import("../src/generator/persist.js");
const { endingsForCountry, slugify, suggestDomains } = await import("../src/domains.js");
const { outreachWindowBlocksIn } = await import("../src/outreach/countryOutreach.js");
const { normalizePhoneIn, isMobileE164In } = await import("../src/text/phoneCountry.js");
const { placeKey, settlementByKey } = await import("../src/scraper/settlementGazetteer.js");
const { discoveryAreas, discoveryAreaStart } = await import("../src/scout/discoveryAreas.js");
const { lexList } = await import("../src/countryLexicon.js");
const { bookingSlug } = await import("../src/scraper/portalPresence.js");
const { nationalTaxIdProblem, nationalTaxIdOk } = await import("../src/billing/taxId.js");
const reg = await import("../src/scraper/lodgingRegister.js");
const legal = await import("../src/legal.js");

let fails = 0;
let total = 0;
function check(name: string, ok: boolean, detail = ""): void {
  total++;
  if (!ok) fails++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail ? ` — ${detail}` : ""}`);
}
async function huRow(): Promise<string> {
  const r = await sql<{ j: unknown }>`select to_jsonb(c) - 'updated_at' as j from country c where iso2 = 'HU'`.execute(db);
  return JSON.stringify(r.rows[0]?.j ?? null);
}
const catalog = JSON.parse(readFileSync("src/i18n/catalog.json", "utf8")) as string[];
const visibleText = (html: string): string =>
  html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ");
const huLeftIn = (text: string): string[] =>
  catalog.filter((s) => s.length >= 14 && !/\{/.test(s) && /[a-záéíóöőúüű]{4}/i.test(s) && /[áéíóöőúüű]/i.test(s) && text.includes(s));

const huBefore = await huRow();
await refreshCountries();

// ── ① the migrated row ───────────────────────────────────────────────────────────────────
console.log("① a migrált PT sor");
const PT = countryConfigSync("PT");
check("a PT sor megvan", !!PT);
check("EUR · pt · Europe/Lisbon · +351 · trunk nincs · pt-PT", PT?.currency === "EUR" && PT.defaultLang === "pt" && PT.timeZone === "Europe/Lisbon" && PT.dialCode === "351" && PT.trunkPrefix === "" && PT.browserLocale === "pt-PT");
check("csatorna: csak e-mail", JSON.stringify(PT?.outreachChannels) === '["email"]');
check("domain-végződések: pt, com", JSON.stringify(PT?.ownSiteTlds) === '["pt","com"]');
check("ünnepnap-forrás: Nager.Date", PT?.holidaySource === "Nager.Date (date.nager.at)");
const kw = (PT?.searchKeywords as { accommodation?: string[] } | undefined)?.accommodation ?? [];
check("keresőszó: alojamento local elöl, hotel nincs, legalább 8 szó", kw[0] === "alojamento local" && !kw.includes("hotel") && kw.length >= 8, kw.join(", "));
{
  const one = async (q: string): Promise<string> => JSON.stringify((await sql.raw(q).execute(db)).rows);
  check("napi kvóta 0 (a tulaj 20 terve előtt), minden nap küldhető", (await one("select daily_quota, send_weekdays from country where iso2='PT'")) === JSON.stringify([{ daily_quota: 0, send_weekdays: 127 }]));
  check("tervek csak honlap nélkülinek, az első 30 a tulajé", (await one("select plan_qualifications, site_auto_after from country where iso2='PT'")) === JSON.stringify([{ plan_qualifications: ["no_site"], site_auto_after: 30 }]));
  const cols = "currency,base_monthly,annual_free_months,custom_domain_monthly,domain_max_price_eur,domain_min_commitment_months,domain_min_package_monthly,domain_buyout_price,domain_free_in_package,minor_units";
  check("ár: pt = hr (alapdíj, feltételek)", (await one(`select ${cols} from pricing_config where region='pt'`)) === (await one(`select ${cols} from pricing_config where region='hr'`)));
  check("ár: pt modulárak = hr", (await one("select module_id, price_monthly from module_price_region where region='pt' order by 1")) === (await one("select module_id, price_monthly from module_price_region where region='hr' order by 1")));
  check("portálok: a mért PT portálok a sorban", /traventia\.pt/.test(await one("select portal_domains from country where iso2='PT'")));
}
const r0 = await countryReadiness("PT", { now: new Date("2026-12-16T10:00:00Z") });
const st0 = Object.fromEntries(r0.items.map((i) => [i.key, i.state]));
check("adatok · ünnep · csatorna zöld", ["data", "holidays", "channel"].every((k) => st0[k] === "ok"), JSON.stringify(r0.items.map((i) => `${i.key}:${i.state}:${i.detail}`)));
check("a gyűjtő-lánc szótára zöld (20 terület)", st0.lexicon === "ok" && /20/.test(r0.items.find((i) => i.key === "lexicon")?.detail ?? ""), r0.items.find((i) => i.key === "lexicon")?.detail);
check("a piac-kapu zárva", !(await isMarketApproved("PT")) && !r0.open && !(await marketGate("PT")).open);
console.log(`   (ár: ${st0.prices}; jog: ${st0.legal} — ${r0.items.find((i) => i.key === "legal")?.detail}; nyelv: ${st0.babel} — ${r0.items.find((i) => i.key === "babel")?.detail})`);

// ── ② the window ─────────────────────────────────────────────────────────────────────────
console.log("② küldési ablak Lisszabon szerint");
check("szerda 08:30 Lisszabon → nyitva", outreachWindowBlocksIn(new Date("2026-11-25T08:30:00Z"), PT!) === null);
check("szerda 17:30 Lisszabon → zárva", outreachWindowBlocksIn(new Date("2026-11-25T17:30:00Z"), PT!) !== null);
check("04-25 (a szabadság napja) → zárva", outreachWindowBlocksIn(new Date("2027-04-26T09:00:00Z"), PT!) === null && outreachWindowBlocksIn(new Date("2026-04-25T09:00:00Z"), PT!) !== null);
check("úrnapja 2026-06-04 → zárva", outreachWindowBlocksIn(new Date("2026-06-04T09:00:00Z"), PT!) !== null);

// ── ③ phone ──────────────────────────────────────────────────────────────────────────────
console.log("③ telefon: +351, 9 jegy");
const mob = normalizePhoneIn("912 345 678", PT!);
const land = normalizePhoneIn("282 123 456", PT!);
check("mobil 912… → +351912345678, mobilnak ismeri", mob === "+351912345678" && isMobileE164In(mob!, PT!), String(mob));
check("vezetékes 282… → +351282123456, nem mobil", land === "+351282123456" && !isMobileE164In(land!, PT!), String(land));

// ── ④ the Portuguese letters, the areas ──────────────────────────────────────────────────
console.log("④ ékezetek (ã õ ç), településtár, felderítés, kizárt típusok");
check("slug: Casa da Conceição → casa-da-conceicao", slugify("Casa da Conceição") === "casa-da-conceicao", slugify("Casa da Conceição"));
check("slug: Quinta do Pão → quinta-do-pao", slugify("Quinta do Pão") === "quinta-do-pao", slugify("Quinta do Pão"));
check("Booking-slug: Alojamento Gonçalves e Irmãos → …-goncalves-e-irmaos", bookingSlug("Alojamento Gonçalves e Irmãos") === "alojamento-goncalves-e-irmaos", bookingSlug("Alojamento Gonçalves e Irmãos"));
check("településtár: Portimão és Portimao ugyanaz", settlementByKey("PT", placeKey("Portimão"))?.name === settlementByKey("PT", placeKey("Portimao"))?.name && !!settlementByKey("PT", placeKey("Portimao")), String(settlementByKey("PT", placeKey("Portimao"))?.name));
const areas = discoveryAreas("PT");
// the order and each area's start are MEASURED from the register (reg-area-rank --apply, 12-16): the share of person
// holders with an address first, the company-run centres (Porto, Lisboa) last; the walk of an area starts at its
// municipality with the most private reachable small lodgings
check("felderítés: 20 terület, a regiszter-mért sorrendben (Porto és Lisboa a kontinens végén), területenként mért kezdőponttal",
  areas.length === 20 && areas[0]?.code !== "13" && areas[0]?.code !== "11" &&
    areas.findIndex((a) => a.code === "13") > areas.findIndex((a) => a.code === "02") &&
    discoveryAreaStart("PT", "08")?.lat !== undefined && discoveryAreaStart("PT", areas[0]!.code) !== null,
  areas.map((a) => a.code).join(","));
const excl = lexList("PT", "planExcludeNameWords");
check("tervből kizárva: hotel, resort, hostel", ["hotel", "resort", "hostel"].every((w) => excl.includes(w)), excl.join(","));

// ── ⑤ the register source ────────────────────────────────────────────────────────────────
console.log("⑤ szállás-regiszter (RNAL)");
const rnal = reg.lodgingRegister("PT");
check("a PT regiszter-forrás bekötve", rnal?.id === "rnal");
check("AL-szám a hirdetés szövegéből (szótár-minta): „License number: 98619/AL” → 98619", JSON.stringify(rnal?.idsInText("License number: 98619/AL")) === '["98619"]');
check("utcanév száma nem AL-szám", (rnal?.idsInText("Rua 25 de Abril 3") ?? ["x"]).length === 0);
// the record page's real structure (RNAL.aspx: caption/value cells, the Local and Titular tables) with made-up data
const page = (holder: string, mail: string, name: string, town: string): string =>
  `<table><tr><td class="ShowRecord_Caption">Nome do Alojamento</td><td class="ShowRecord_Value">${name}</td></tr></table>` +
  `<table id="x_wtTableRecords_Local"><tbody><tr><td><span class="HiddenInDesktop">Rua do Sol</span>Rua</td><td>do Sol</td><td>3</td><td></td><td></td><td>8600-100</td><td>${town}</td><td>${town}</td></tr></tbody></table>` +
  `<div>Freguesia: ${town} Concelho: Lagos Distrito: Faro Identificação</div>` +
  `<table id="x_wtTableRecords_Titular"><tbody><tr><td>Proprietário</td><td>${holder}</td><td>Ana Silva</td><td>${mail}</td></tr></tbody></table>`;
const url = rnal!.recordUrl("12345");
const leadOf = (name: string, ids: string[] = []) => ({ name, city: "Luz", lat: 37.08, lon: -8.73, phone: null, ids });
check("hirdetésen kiírt AL + település → a magánszemély gazda címe igazolt",
  reg.registerRecordEvidence(url, page("143391879", "ana@gmail.com", "CASA DO MONTE", "Luz"), leadOf("Amazing Beach House with Sea View", ["12345"]), "ana@gmail.com") === true);
check("cég-gazda (NIPC 5…) címe soha", reg.registerRecordEvidence(url, page("513456789", "info@gestao.pt", "CASA DO MONTE", "Luz"), leadOf("Casa do Monte", ["12345"]), "info@gestao.pt") === false);
check("magánszemély gazda kezelő-postafiókja (a domain se a gazdát, se a szállást nem nevezi) → soha", reg.registerRecordEvidence(url, page("143391879", "onboarding@stayagency.com", "CASA DO MONTE", "Luz"), leadOf("Amazing Beach House", ["12345"]), "onboarding@stayagency.com") === false);
check("saját domain (a gazda nevét viseli) → igazolt", reg.registerRecordEvidence(url, page("143391879", "info@anasilva.pt", "CASA DO MONTE", "Luz"), leadOf("Amazing Beach House", ["12345"]), "info@anasilva.pt") === true);
check("csak név: azonos név + település → igazolt", reg.registerRecordEvidence(url, page("143391879", "ana@gmail.com", "CASA PAPOILAS", "Luz"), leadOf("Casa Papoilas - Two-Bedroom House"), "ana@gmail.com") === true);
check("csak név: más név → nem igazolt", reg.registerRecordEvidence(url, page("143391879", "ana@gmail.com", "HISTORIC CENTER BEACH APARTMENT", "Luz"), leadOf("House in the historic center of Luz"), "ana@gmail.com") === false);
check("hirdetésen kiírt AL, de más településen → nem igazolt", reg.registerRecordEvidence(url, page("143391879", "ana@gmail.com", "CASA DO MONTE", "Sagres"), leadOf("Amazing Beach House", ["12345"]), "ana@gmail.com") === false);
check("nem regiszter-oldal → a kapu többi szabálya dönt", reg.registerRecordEvidence("https://example.pt/contactos", "<p>x</p>", leadOf("Casa do Monte"), "ana@gmail.com") === undefined);

// ── ⑥ the mock ───────────────────────────────────────────────────────────────────────────
console.log("⑥ PT lead → portugál mock");
const { createFixtureParent } = await import("./lib/fixture-parent.mts");
const parent = await createFixtureParent(db as never, "pte2e");
const OUT = mkdtempSync(join(tmpdir(), "country-pt-e2e-"));
try {
  const ptId = (await db.insertInto("lead").values({
    scrape_run_id: parent.runId, name: "Casa da Conceição", qualification: "no_site",
    raw: { name: "Casa da Conceição", country: "PT", city: "Lagos", lat: 37.102, lon: -8.673, email: "conceicao@example.pt", phone: "+351 912 345 678" },
  } as never).returning("id").executeTakeFirstOrThrow()).id;
  const ptCopy = {
    fields: {
      "hero.lead": "Uma casa tranquila em Lagos, a poucos passos da praia",
      tagline: "Alojamento familiar com pátio e vista para o mar",
      intro: "A Casa da Conceição é um alojamento local familiar em Lagos. Os quartos são luminosos e o pátio é sossegado à noite.",
      highlights: ["Pátio para descansar", "Perto da praia", "Hospitalidade familiar"],
    },
  };
  process.chdir(OUT);
  const r = await generateEngineMock(await loadLead(ptId), "_e2e", { curatorCopy: ptCopy as never, template: "wordmark-grow", skin: "coastal-fresh" });
  const art = await db.selectFrom("mock_artifact").select(["inputs", "path"]).where("id", "=", r.artifactId).executeTakeFirstOrThrow();
  const inputs = art.inputs as Record<string, unknown>;
  const html = readFileSync(join(OUT, art.path!), "utf8");
  process.chdir(REPO);
  const vt = visibleText(html);
  check("a lap nyelve portugál", (inputs.siteData as { lang?: string }).lang === "pt" && /<html[^>]*lang="pt/.test(html));
  check("a nyelvi kapu PASS (Bábel pt csomag)", inputs.langVerdict === "pass", String(inputs.langReason));
  check("a név ékezettel a lapon", vt.includes("Casa da Conceição"));
  const left = huLeftIn(vt);
  check("a lapon nincs magyar katalógus-felirat", left.length === 0, left.slice(0, 4).join(" | "));
  check("nincs magyar IFA-szabály, nincs Balaton, nincs forint", !/idegenforgalmi|Balaton|\bFt\b|forint/i.test(vt) && !html.includes('data-cit-ifa="'));
  const sug = suggestDomains("Casa da Conceição", endingsForCountry(PT!.ownSiteTlds.map((t) => `.${t}`), PT!.ownSiteTlds));
  check("domain-javaslat ékezet nélkül (…conceicao…), ASCII, nincs .hu", sug.some((d) => d.includes("conceicao")) && sug.every((d) => /^[a-z0-9.-]+$/.test(d) && !d.endsWith(".hu")), sug.join(", "));
  check("a mock fájlneve ASCII", /^[\x20-\x7e]+$/.test(art.path ?? ""), String(art.path));

  // ── ⑦ legal ────────────────────────────────────────────────────────────────────────────
  console.log("⑦ jogi séma: NIF + AL-szám");
  const L = legal.legalLocalFor("PT");
  check("a PT helyi tételei definiálva", legal.legalLocalDefined("PT") && L.taxIdCheck === "pt_nif" && L.fields.some((f) => f.id === "al"));
  check("NIF: 143391879 jó, 143391878 rossz, PT-előtaggal is", nationalTaxIdOk("pt_nif", "143391879") && !nationalTaxIdOk("pt_nif", "143391878") && nationalTaxIdProblem("pt_nif", "PT 143 391 879") === null);
  const who = { legalName: "Ana Silva", address: "Rua do Sol 3, Lagos", taxNumber: null, regNumber: null, ntakId: null, email: "a@b.pt", phone: null, local: {} };
  const missing = legal.missingImprintFields(who, "individual", L);
  const alLabel = L.fields.find((f) => f.id === "al")!.label;
  check("a hiánylista a NIF-et és az AL-számot nevezi", missing.includes(L.taxIdLabel!) && missing.includes(alLabel), missing.join(", "));

  // ── ⑧ HU unchanged ─────────────────────────────────────────────────────────────────────
  console.log("⑧ HU változatlan");
  check("HU sor bitre azonos", (await huRow()) === huBefore);
  check("HU piac-kapu nyitva", await isMarketApproved("HU"));
  await parent.drop();
} finally {
  process.chdir(REPO);
  rmSync(OUT, { recursive: true, force: true });
  await db.destroy().catch(() => {});
}
console.log(fails ? `\n⛔ country-pt-e2e: ${fails}/${total} hiba` : `\n✅ country-pt-e2e: ${total} ellenőrzés zöld`);
process.exit(fails ? 1 : 0);
