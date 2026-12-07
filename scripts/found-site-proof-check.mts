// gate-runner: land-blocking
// A found site is the lead's own only on hard proof (src/scraper/foundSiteProof.ts, coordinator 2026-12-05,
// pannonianyp.hu): lodging signal AND phone / street with house number / full name. Pure; no DB, no network.
//   npx tsx scripts/found-site-proof-check.mts

import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { foundSiteUnproven, judgeFoundSite, siteUncertain, streetWithNumberOn } from "../src/scraper/foundSiteProof.js";

const hu = { iso2: "HU", phonePlan: "hu", dialCode: "36" } as never;
const lead = { name: "Pannonia Vintage Apartment", phone: "+36302437843", address: "Pannonia Utca 44" };
const pad = " Lorem ipsum dolor sit amet consectetur." .repeat(10);
const page = (body: string) => `<html><body>${body}<p>${pad}</p></body></html>`;

// the pension fund: a name word in the domain, the street name, no lodging word, no phone → refused
assert.ok(foundSiteUnproven(page("Pannónia Nyugdíjpénztár — ügyfélszolgálat, Budapest, Pannónia utca 10."), lead, hu), "pension fund page refused");
// a lodging word and only the street name (another number) → refused
assert.ok(foundSiteUnproven(page("Szállás foglalás a Pannónia utca 10. alatt"), lead, hu), "street name with another number is not the address");
// lodging + phone → proven
assert.equal(foundSiteUnproven(page("Apartman szállás foglalás: +36 30 243 7843"), lead, hu), null, "lodging + phone");
// lodging + street with number → proven
assert.equal(foundSiteUnproven(page("Szállás: 1137 Budapest, Pannónia u. 44."), { ...lead, address: "Pannónia u. 44" }, hu), null, "lodging + street + number");
// lodging + full name → proven; a single name word is not
assert.equal(foundSiteUnproven(page("Pannonia Vintage Apartment — rooms and booking"), lead, hu), null, "lodging + full name");
assert.ok(foundSiteUnproven(page("Pannonia — rooms and booking"), lead, hu), "one name word is not enough");
// a one-word name (after the type words) is a name many houses share: only with the lead's town on the page (12-07:
// Leander Vendégház, Keszthely ≠ the LeAnder Vendégház of Pákozd)
const leander = { name: "Leander Vendégház", city: "Keszthely", phone: "(06 83) 319 720", address: "Nyárfa u. 21" };
assert.equal(judgeFoundSite(page("<h1>LeAnder Vendégház Pákozd</h1> szállás, szobák, foglalás"), leander, hu, "https://leandervendeghaz.hu/").verdict, "BIZONYTALAN", "a namesake in another town is not the lead's site");
assert.equal(judgeFoundSite(page("<h1>Leander Vendégház Keszthely</h1> szállás, szobák, foglalás"), leander, hu).verdict, "VAN", "one name word + the lead's town");
// three states (the honlapcheck's rule): not a lodging page → NINCS; a lodging page without identity → BIZONYTALAN; an
// empty / script-only shell → no verdict
assert.equal(judgeFoundSite(page("Nyugdíjpénztár ügyfélszolgálat"), lead, hu).verdict, "NINCS");
assert.equal(judgeFoundSite(page("Apartman szállás foglalás, Budapest"), lead, hu).verdict, "BIZONYTALAN");
assert.equal(judgeFoundSite("<script>x()</script><p>Apartman</p>", lead, hu).verdict, null, "an empty shell proves nothing");
// type words dropped on both sides (Villa Slavica = Vila Slavica); domain spells the full name + town on the page
assert.equal(judgeFoundSite(page("<h1>Villa Slavica Vodice</h1> apartmani, rezervacija"), { name: "Vila Slavica", city: "Vodice" }, hu).verdict, "VAN");
assert.equal(judgeFoundSite(page("Apartman foglalás — Győr belváros"), { name: "Várkert Apartman", city: "Győr" }, hu, "https://varkertapartman.hu/").verdict, "VAN");
assert.notEqual(judgeFoundSite(page("Szállás Budapest"), { name: "Pannonia Vintage Apartment", city: "Budapest" }, hu, "https://pannonianyp.hu/").verdict, "VAN", "pannonianyp ≠ the full name");
assert.equal(siteUncertain("no_site", { ownSiteCheck: { verdict: "BIZONYTALAN" } }), true);
assert.equal(siteUncertain("outdated", { foundSiteRead: { verdict: "BIZONYTALAN" } }), false, "only a no-site lead is uncertain");
const disp = readFileSync(new URL("../src/outreach/autoDispatch.ts", import.meta.url), "utf8");
assert.match(disp, /when \$\{SITE_UNCERTAIN_SQL\} then 'modern'/, "an uncertain lead goes last, as a modern one");
assert.match(readFileSync(new URL("../src/console/data.ts", import.meta.url), "utf8"), /siteUncertain\(lead\.qualification, lead\.raw\) \? "van_labnyom"/, "its letter never claims „no site”");
assert.match(readFileSync(new URL("../src/generator/chainSupply.ts", import.meta.url), "utf8"), /in \('NINCS', 'BIZONYTALAN'\)/, "an uncertain lead is supplied");

// phone without lodging signal → refused
assert.ok(foundSiteUnproven(page("Nyugdíjpénztár +36 30 243 7843"), lead, hu), "no lodging signal → not a lodging site");
assert.equal(streetWithNumberOn("pannonia utca 44 budapest", "Pannonia Utca 44"), true);
assert.equal(streetWithNumberOn("pannonia utca 10 44 ev", "Pannonia Utca 44"), true, "within 40 characters counts");

const step = readFileSync(new URL("../src/scraper/ownSitePhotoStep.ts", import.meta.url), "utf8");
assert.match(step, /readOwnSitePhotos\(c\.url, [^\n]*\{ found: true \}/, "the found-site step asks for the hard proof");
assert.match(step, /export async function rejudgeFoundSites/, "stored proofs are judged again");
assert.match(step, /eb\("note", "in", \[\.\.\.CHAIN_WAIT_NOTES\]\)/, "only rows on their way out are regenerated");
const pres = readFileSync(new URL("../src/scraper/enrichPresence.ts", import.meta.url), "utf8");
assert.match(pres, /foundSiteUnproven\(r\.html, lead, loc, r\.finalUrl\) === null/, "the presence domain guess asks for the hard proof");
assert.match(readFileSync(new URL("./chain-supply.mts", import.meta.url), "utf8"), /rejudgeFoundSites\(/, "the timer runs the re-judgement");

// the contact gate's own page is an own-site signal too (Dózsa Vendégház → lagunaboglar.webnode.hu, its raw.website a portal)
const gate = readFileSync(new URL("../src/outreach/mockPhotoGate.ts", import.meta.url), "utf8");
assert.match(gate, /export const EVIDENCE_OWN_URL_SQL/, "the contact evidence's own page is a site signal");
assert.match(gate, /or \$\{EVIDENCE_OWN_URL_SQL\} is not null/, "the page and the queue wait for its read");
assert.match(step, /when \$\{EVIDENCE_OWN_URL_SQL\} is not null then \$\{EVIDENCE_OWN_URL_SQL\}/, "the found-site step reads it");
assert.match(gate, /l\.qualification in \('outdated', 'modern'\)/, "a modern own site's photos are read too");

console.log("found-site-proof-check: OK");
