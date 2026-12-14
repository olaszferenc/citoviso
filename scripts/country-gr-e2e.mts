// GR ALAP (brief gr-inditas/A-gorog-alap, 2026-12-13) ACCEPTANCE — GREECE, in a SCRATCH database (never the shared
// dev DB, never production). No AI call, no network (fenced), nothing is sent. The pattern: country-hr-e2e (ADR-0461).
//
// The GR row is migration 0190's real master data; the lexicon, the gazetteer and the legal schema are the real ones.
// No price is seeded: the Greek prices are the LAST step of the start (a later migration) — so the gate stays shut
// here and the walk measures everything that does not depend on a price. Walked:
//   ① the row as migrated: EUR / el / Europe/Athens / +30 without a trunk prefix / el-GR, e-mail only, .gr + .com,
//      invoice in English (Számlázz.hu has no Greek), the holidays from the automatic source; readiness: data,
//      holidays, channel and the chain's lexicon (13 regions) green, the price sheet the open item → the gate shut;
//   ② the send window in Athens: 08:30 open, 17:30 shut, 28 Oct (Όχι), Orthodox Easter Monday 2026 + 2027 shut;
//   ③ the phone plan: a mobile 69x and a landline 2x read as +30, 10 digits, the mobile recognised;
//   ④ the Greek script: ELOT 743 slug and mailbox (maria.papadopoulou), the gazetteer finds Χανιά, the discovery
//      areas start on Crete;
//   ⑤ a GR lead → the mock is Greek (html lang="el", the Greek letters on the page, a Greek-capable web font, no
//      Hungarian catalog string, no forint, no Balaton), the domain suggestion ASCII, never .hu;
//   ⑥ the legal schema: ΑΦΜ (gr_afm check) and the ΑΜΑ / ΜΗΤΕ number mandatory on the imprint; checkout's EL → GR;
//   ⑦ HU: row byte-identical, its gate open.
//
//   npx tsx scripts/country-gr-e2e.mts
import pg from "pg";
import { tidyMixedScriptAddress } from "../src/text/addressScript.js";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerScratchDrop, scratchDbName, sweepStaleScratchDbs } from "./lib/scratch-db.mts";

const SCRATCH_BASE = "citoviso_gr_e2e";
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
  return new Response("blocked by country-gr-e2e fence", { status: 599 });
}) as typeof fetch;

const REPO = process.cwd();
const { db } = await import("../src/db/client.js");
const { sql } = await import("kysely");
const { refreshCountries, countryConfigSync } = await import("../src/country.js");
const pricing = await import("../src/pricing.js");
const { countryReadiness } = await import("../src/countryReadiness.js");
const { isMarketApproved, marketGate } = await import("../src/markets.js");
const { generateEngineMock } = await import("../src/generator/generateEngine.js");
const { loadLead } = await import("../src/generator/persist.js");
const { endingsForCountry, slugify, suggestDomains } = await import("../src/domains.js");
const { outreachWindowBlocksIn } = await import("../src/outreach/countryOutreach.js");
const { normalizePhoneIn, isMobileE164In } = await import("../src/text/phoneCountry.js");
const { mailboxLocalPart } = await import("../src/outreach/countryMailbox.js");
const { placeKey, settlementByKey } = await import("../src/scraper/settlementGazetteer.js");
const { discoveryAreas } = await import("../src/scout/discoveryAreas.js");
const { countryLexicon } = await import("../src/countryLexicon.js");
const { nationalTaxIdProblem, nationalTaxIdOk } = await import("../src/billing/taxId.js");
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
console.log("① a migrált GR sor");
const GR = countryConfigSync("GR");
check("a GR sor megvan", !!GR);
check("EUR · el · Europe/Athens · +30 · trunk nincs · el-GR", GR?.currency === "EUR" && GR.defaultLang === "el" && GR.timeZone === "Europe/Athens" && GR.dialCode === "30" && GR.trunkPrefix === "" && GR.browserLocale === "el-GR");
check("csatorna: csak e-mail", JSON.stringify(GR?.outreachChannels) === '["email"]');
check("domain-végződések: gr, com", JSON.stringify(GR?.ownSiteTlds) === '["gr","com"]');
check("ár-régió gr, jogi csomag el, számla angolul, IFA-szabály nincs", GR?.pricingRegion === "gr" && GR.legalPack === "el" && GR.invoiceLang === "en" && GR.touristTaxModel === "none");
check("küldési ablak 8–17 helyi idő", GR?.sendWindowFrom === 8 && GR.sendWindowTo === 17);
check("feladó: görög név a sorban", GR?.senderName === "Μαρία Παπαδοπούλου", String(GR?.senderName));
check("ünnepnap-forrás: Nager.Date (évente magától frissül)", GR?.holidaySource === "Nager.Date (date.nager.at)");
const kw = (GR?.searchKeywords as { accommodation?: string[] } | undefined)?.accommodation ?? [];
check("görög keresőszó elöl, legalább 8 szó", kw[0] === "ενοικιαζόμενα δωμάτια" && kw.length >= 8, kw.join(", "));
const r0 = await countryReadiness("GR", { now: new Date("2026-12-14T10:00:00Z") });
const st0 = Object.fromEntries(r0.items.map((i) => [i.key, i.state]));
check("adatok · ünnep · csatorna zöld", ["data", "holidays", "channel"].every((k) => st0[k] === "ok"), JSON.stringify(r0.items.map((i) => `${i.key}:${i.state}:${i.detail}`)));
check("a gyűjtő-lánc szótára zöld (13 terület)", st0.lexicon === "ok" && /13/.test(r0.items.find((i) => i.key === "lexicon")?.detail ?? ""), r0.items.find((i) => i.key === "lexicon")?.detail);
// 0192 (owner 12-14): the GR price layer = the HR layer one to one → the price item is green
check("ársor zöld: a gr régió a horvát réteg egy az egyben (0192)", st0.prices === "ok" && pricing.pricingRegions().some((s) => s.region === "gr" && s.currency === "EUR"), r0.items.find((i) => i.key === "prices")?.detail);
{
  const { sql: ksql } = await import("kysely");
  const one = async (q: string): Promise<string> => JSON.stringify((await ksql.raw(q).execute(db)).rows);
  const cols = "currency,base_monthly,annual_free_months,custom_domain_monthly,pricing_confirmed,domain_max_price_eur,domain_min_commitment_months,domain_min_package_monthly,domain_buyout_price,domain_free_in_package,minor_units";
  check("ár: gr = hr (alapdíj, feltételek)", (await one(`select ${cols} from pricing_config where region='gr'`)) === (await one(`select ${cols} from pricing_config where region='hr'`)));
  check("ár: gr modulárak = hr", (await one("select module_id, price_monthly from module_price_region where region='gr' order by 1")) === (await one("select module_id, price_monthly from module_price_region where region='hr' order by 1")));
  check("ár: gr saját domain = hr (.com, 4899 HUF)", (await one("select tld,offered,cost_net,cost_currency,max_cost,monthly_fee,free_in_package from domain_tld where region='gr'")) === (await one("select tld,offered,cost_net,cost_currency,max_cost,monthly_fee,free_in_package from domain_tld where region='hr'")));
  check("tulaj-ablak: GR első 30 terve a tulajé, HU nem vár (0193)", (await one("select iso2, site_auto_after from country where iso2 in ('GR','HU') order by 1")) === JSON.stringify([{ iso2: "GR", site_auto_after: 30 }, { iso2: "HU", site_auto_after: 0 }]));
}
check("a piac-kapu zárva", !(await isMarketApproved("GR")) && !r0.open && !(await marketGate("GR")).open);
console.log(`   (jog: ${st0.legal} — ${r0.items.find((i) => i.key === "legal")?.detail}; nyelv: ${st0.babel} — ${r0.items.find((i) => i.key === "babel")?.detail})`);

// ── ② the window ─────────────────────────────────────────────────────────────────────────
console.log("② küldési ablak Athén szerint");
check("szerda 08:30 Athén → nyitva", outreachWindowBlocksIn(new Date("2026-11-25T06:30:00Z"), GR!) === null);
check("szerda 17:30 Athén → zárva", outreachWindowBlocksIn(new Date("2026-11-25T15:30:00Z"), GR!) !== null);
check("10-28 (Όχι) 10:00 → zárva", outreachWindowBlocksIn(new Date("2026-10-28T08:00:00Z"), GR!) !== null);
check("ortodox húsvéthétfő 2026-04-13 → zárva", outreachWindowBlocksIn(new Date("2026-04-13T08:00:00Z"), GR!) !== null);
check("ortodox húsvéthétfő 2027-05-03 → zárva", outreachWindowBlocksIn(new Date("2027-05-03T08:00:00Z"), GR!) !== null);
check("tiszta hétfő 2027-03-15 → zárva", outreachWindowBlocksIn(new Date("2027-03-15T08:00:00Z"), GR!) !== null);

// ── ③ phone ──────────────────────────────────────────────────────────────────────────────
console.log("③ telefon: +30, 10 jegy");
const mob = normalizePhoneIn("694 123 4567", GR!);
const land = normalizePhoneIn("28210 12345", GR!);
check("mobil 694… → +306941234567, mobilnak ismeri", mob === "+306941234567" && isMobileE164In(mob!, GR!), String(mob));
check("vezetékes 28210… → +302821012345, nem mobil", land === "+302821012345" && !isMobileE164In(land!, GR!), String(land));
check("nemzetközi alak is: +30 210 1234567", normalizePhoneIn("+30 210 1234567", GR!) === "+302101234567");

// ── ④ the Greek script ───────────────────────────────────────────────────────────────────
console.log("④ görög írás: slug, postafiók, településtár, felderítés");
check("slug: Ξενώνας Αθηνά → xenonas-athina", slugify("Ξενώνας Αθηνά") === "xenonas-athina", slugify("Ξενώνας Αθηνά"));
check("slug: Ενοικιαζόμενα Δωμάτια Ευτυχία → …-eftychia", slugify("Ενοικιαζόμενα Δωμάτια Ευτυχία") === "enoikiazomena-domatia-eftychia", slugify("Ενοικιαζόμενα Δωμάτια Ευτυχία"));
check("postafiók: maria.papadopoulou", mailboxLocalPart(GR!.senderName) === "maria.papadopoulou", mailboxLocalPart(GR!.senderName));
check("településtár: Χανιά és Chania ugyanaz, görög néven", settlementByKey("GR", placeKey("Χανιά"))?.name === "Χανιά" && settlementByKey("GR", placeKey("Chania"))?.name === "Χανιά", String(settlementByKey("GR", placeKey("Chania"))?.name));
const areas = discoveryAreas("GR");
check("felderítés: 13 régió, Kréta az első", areas.length === 13 && areas[0]?.code === "M", areas.map((a) => a.code).join(","));
const lex = countryLexicon("GR");
check("szótár: görög hónapnév birtokos esetben (15 Αυγούστου)", !!lex && JSON.stringify(lex.eventMonthWords).includes("αυγούστου"));
// the address written twice (GR 2. dev-próba 12-13, addressScript.ts): only the Latin REPEAT goes; one script = unchanged
const addrCases: [string, string][] = [
  ["Platia Mitropoleos - Kalinikou, Καλλινίκου Σαρπάκη", "Platia Mitropoleos, Καλλινίκου Σαρπάκη"],
  ["7 Nick. Karafa str, Chania, 731 34, Χανιά 731 34, Ελλάδα", "7 Nick. Karafa str, Χανιά 731 34, Ελλάδα"],
  ["Θεοτοκόπουλου 60, Χανιά 731 31", "Θεοτοκόπουλου 60, Χανιά 731 31"],
  ["Antoniou Gampa 33, Chania 731 31, Greece", "Antoniou Gampa 33, Chania 731 31, Greece"],
  ["Gabor Aron utca 45 дом, Gábor Áron u. 45", "Gabor Aron utca 45 дом, Gábor Áron u. 45"],
  ["Odos Kondylaki 12, Σαρπάκη 4", "Odos Kondylaki 12, Σαρπάκη 4"],
  ["Agios Prokopios, Άγιος Προκόπιος Νάξου, Αγ. Προκόπιος 843 00, Ελλάδα", "Άγιος Προκόπιος Νάξου, Αγ. Προκόπιος 843 00, Ελλάδα"],
  ["Naxos island Saint george beach, Νάξος και Μικρές Κυκλάδες 843 00, Ελλάδα", "Naxos island Saint george beach, Νάξος και Μικρές Κυκλάδες 843 00, Ελλάδα"],
  ["Anthousas Parga, Πάργα 480 60, Ελλάδα", "Anthousas Parga, Πάργα 480 60, Ελλάδα"],
];
for (const [a, want] of addrCases) check(`cím: ${a}`, tidyMixedScriptAddress(a) === want, tidyMixedScriptAddress(a));
// the owner looks at a new country's first plans (0193 site_auto_after, owner 12-14): while GR waits, the site rule leaves
// every GR plan on the owner's page and still approves the other countries' site plans
{
  const { siteAutoPicks } = await import("../src/outreach/autoApprove.js");
  const item = (leadId: string, country: string, qualification: string) => ({ leadId, country, qualification }) as never;
  const items = [item("gr-site", "GR", "outdated"), item("hu-site", "HU", "modern"), item("gr-nosite", "GR", "no_site")];
  const ids = (xs: { leadId: string }[]) => xs.map((x) => x.leadId).join(",");
  check("tulaj-ablak: GR vár → a GR honlapos terv a lapon marad, a HU megy", ids(siteAutoPicks(items, new Set(["GR"]))) === "hu-site", ids(siteAutoPicks(items, new Set(["GR"]))));
  check("tulaj-ablak lejárt → a GR honlapos is megy", ids(siteAutoPicks(items, new Set())) === "gr-site,hu-site", ids(siteAutoPicks(items)));
}

// ── ⑤ the mock ───────────────────────────────────────────────────────────────────────────
console.log("⑤ GR lead → görög mock");
const { createFixtureParent } = await import("./lib/fixture-parent.mts");
const parent = await createFixtureParent(db as never, "gre2e");
const OUT = mkdtempSync(join(tmpdir(), "country-gr-e2e-"));
try {
  const grId = (await db.insertInto("lead").values({
    scrape_run_id: parent.runId, name: "Ξενώνας Ελένη", qualification: "no_site",
    raw: { name: "Ξενώνας Ελένη", country: "GR", city: "Χανιά", lat: 35.514, lon: 24.018, email: "eleni@example.gr", phone: "+30 28210 12345" },
  } as never).returning("id").executeTakeFirstOrThrow()).id;
  const grCopy = {
    fields: {
      "hero.lead": "Ήσυχος ξενώνας στα Χανιά, λίγα βήματα από το παλιό λιμάνι",
      tagline: "Οικογενειακός ξενώνας με αυλή και θέα στη θάλασσα",
      intro: "Ο Ξενώνας Ελένη είναι ένα οικογενειακό κατάλυμα στα Χανιά. Τα δωμάτια είναι φωτεινά και η αυλή ήσυχη το βράδυ.",
      highlights: ["Αυλή για ξεκούραση", "Κοντά στη θάλασσα", "Οικογενειακή φιλοξενία"],
    },
  };
  process.chdir(OUT);
  const r = await generateEngineMock(await loadLead(grId), "_e2e", { curatorCopy: grCopy as never, template: "wordmark-grow", skin: "coastal-fresh" });
  const art = await db.selectFrom("mock_artifact").select(["inputs", "path"]).where("id", "=", r.artifactId).executeTakeFirstOrThrow();
  const inputs = art.inputs as Record<string, unknown>;
  const html = readFileSync(join(OUT, art.path!), "utf8");
  process.chdir(REPO);
  const vt = visibleText(html);
  check("a lap nyelve görög", (inputs.siteData as { lang?: string }).lang === "el" && /<html[^>]*lang="el"/.test(html));
  check("a nyelvi kapu PASS (Bábel el csomag)", inputs.langVerdict === "pass", String(inputs.langReason));
  check("görög betűk a lapon (a név és a szöveg)", vt.includes("Ξενώνας Ελένη") && /[Ͱ-Ͽ]{20}/.test(vt.replace(/\s+/g, "")));
  check("webbetű görög készlettel (subset=greek vagy görögöt tudó család)", /subset=[^"&]*greek|greek|Literata|Manrope|Commissioner|Inter|EB\+Garamond|Noto|Roboto|Comfortaa|Fira/i.test(html));
  const left = huLeftIn(vt);
  check("a lapon nincs magyar katalógus-felirat", left.length === 0, left.slice(0, 4).join(" | "));
  check("nincs magyar IFA-szabály, nincs Balaton, nincs forint", !/idegenforgalmi|Balaton|\bFt\b|forint/i.test(vt) && !html.includes('data-cit-ifa="'));
  // The gr price layer (its offered endings) is the start's last step: measured here on the row's own endings.
  const sug = suggestDomains("Ξενώνας Ελένη", endingsForCountry(GR!.ownSiteTlds.map((t) => `.${t}`), GR!.ownSiteTlds));
  check("domain-javaslat ELOT-átírással (xenonaseleni…), ASCII, nincs .hu", sug.includes("xenonaseleni.com") && sug.every((d) => /^[a-z0-9.-]+$/.test(d) && !d.endsWith(".hu")), sug.join(", "));
  check("a mock fájlneve ASCII", /^[\x20-\x7e]+$/.test(art.path ?? ""), String(art.path));
  // GR dev-próba 12-13: a re-render in a FRESH process (cold pack cache — the dev tool, a hero repoint) kept the Greek
  // copy but rendered the chrome in Hungarian („Foglalás”, „A ház”). Measured in a child process, as it runs.
  execFileSync("npx", ["tsx", join(REPO, "scripts/rerender-mock.mts"), r.artifactId, "--rehero"], { cwd: OUT, env: { ...process.env, PGDATABASE: SCRATCH, DATABASE_URL: "" }, stdio: "pipe" });
  const re = visibleText(readFileSync(join(OUT, art.path!), "utf8"));
  const reLeft = huLeftIn(re);
  check("újrarenderelés külön folyamatban (hideg csomag): a keret is görög, nincs magyar felirat", reLeft.length === 0 && !/\bFoglalás\b|\bA szállás\b/.test(re) && re.includes("Ξενώνας Ελένη"), reLeft.slice(0, 4).join(" | "));

  // ── ⑥ legal ────────────────────────────────────────────────────────────────────────────
  console.log("⑥ jogi séma: ΑΦΜ + ΑΜΑ / ΜΗΤΕ");
  const L = legal.legalLocalFor("GR");
  check("a GR helyi tételei definiálva", legal.legalLocalDefined("GR") && L.taxIdCheck === "gr_afm" && L.fields.some((f) => f.id === "gr_ama"));
  check("ΑΦΜ: 094019245 jó, 094019246 rossz, EL-előtaggal is", nationalTaxIdOk("gr_afm", "094019245") && !nationalTaxIdOk("gr_afm", "094019246") && nationalTaxIdProblem("gr_afm", "EL 094 019 245") === null && nationalTaxIdProblem("gr_afm", "094019246") !== null);
  const who = { legalName: "Ελένη Παπαδάκη", address: "Οδός Χαλίδων 12, Χανιά", taxNumber: null, regNumber: null, ntakId: null, email: "a@b.gr", phone: null, local: {} };
  const missing = legal.missingImprintFields(who, "individual", L);
  check("a hiánylista az ΑΦΜ-et és az ΑΜΑ / ΜΗΤΕ számot nevezi", missing.includes(L.taxIdLabel!) && missing.includes(L.fields[0]!.label), missing.join(", "));
  const full = legal.missingImprintFields({ ...who, taxNumber: "094019245", local: { gr_ama: "00001234567" } }, "individual", L);
  check("kitöltve nincs hiány", full.length === 0, full.join(", "));
  const { validateBuyer } = await import("../src/billing/buyer.js");
  const b = await validateBuyer({ buyer_type: "individual", buyer_name: "Ελένη Παπαδάκη", buyer_country: "EL", buyer_zip: "73132", buyer_city: "Χανιά", buyer_address: "Οδός Χαλίδων 12", buyer_email: "eleni@example.gr", buyer_tax_number: "094019245" } as never, { lang: "el" });
  const bc = b.ok ? b.value.buyerCountry : (b.errors.buyer_country ? "ERR" : "?");
  check("checkout: a VIES-es EL GR-ként érkezik (nem országhiba)", bc === "GR" || (!b.ok && !b.errors.buyer_country), JSON.stringify(b).slice(0, 300));

  // ── ⑦ HU unchanged ─────────────────────────────────────────────────────────────────────
  console.log("⑦ HU változatlan");
  check("HU sor bitre azonos", (await huRow()) === huBefore);
  check("HU piac-kapu nyitva", await isMarketApproved("HU"));
  await parent.drop();
} finally {
  process.chdir(REPO);
  rmSync(OUT, { recursive: true, force: true });
  await db.destroy().catch(() => {});
}
console.log(fails ? `\n⛔ country-gr-e2e: ${fails}/${total} hiba` : `\n✅ country-gr-e2e: ${total} ellenőrzés zöld`);
process.exit(fails ? 1 : 0);
