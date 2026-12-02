// GUARD: a town hall's / state office's mailbox is never a lodging's contact, and a lead that is only a
// town's name — or whose city lies far from its own pin — is no lodging match (coordinator 2026-12-02,
// quality colleague's report: „Kocsér” on the owner's approval page, its only contact jegyzo@kocser.hu,
// the clerk of another village; name = a village, city = Nagybörzsöny, sample hero, sample rooms).
// Run: npx tsx scripts/public-body-mailbox-check.mts
//
// What it asserts (no DB, no network: pure rules + source reading):
//   1. every MEASURED office address (real prod values, 2026-12-02) is refused by foreignMailboxReason,
//      HU and HR — local part (jegyzo@, polgarmester@, hivatal@, opcina@, grad@), state/municipal domain
//      (*.gov.hu, police.hu, opcina-*.hr), the town's own domain (titkarsag@harkany.hu, info@baskavoda.hr,
//      a clerk's name at korosladany.hu, mail.totkomlos.hu);
//   2. negative controls stay the lodging's: a hostel a town runs, at its OWN mailbox on the town's domain
//      (kulcsoshaz@morahalom.hu, zarandokszallas@fajsz.hu, camping-trsteno@trsteno.hr), a lead-named one
//      (deakkuria@ for „Deák-kúria”), a titkarsag@ of a company, a lodging domain that contains a town
//      (hotelvisegrad.hu), a town name under a foreign TLD, freemail;
//   3. the curator's save refuses the clerk's address with a reason and keeps the hostel's;
//      the scrape filter (isBusinessEmail) rejects it too;
//   4. bare town name: „Kocsér”, „Polgármesteri Hivatal Vácszentlászló”, „Grad Dubrovnik”, „Biograd na
//      moru” → held; „Hotel Visegrád”, „Harkány Panzió”, „Kocsér oasis tanya”, a country without a
//      gazetteer → not; the measured Kocsér lead as a whole → held;
//   5. city far from the pin: Aggtelek pinned 311 km away → held; Kocsér's Nagybörzsöny at its own pin,
//      Korčula ↔ Blato (island town, 25–31 km) → not;
//   6. every country lexicon has its gazetteer and the four keys;
//   7. WIRING: foreignMailboxReason reads publicBodyMailboxReason; the approval page (listPendingApprovals)
//      and the cold sender (sendOutreachMail) read lodgingMatchHold; the send gate and the curator save
//      pass the lead's name.
//
// Mutation-verified (2026-12-02), each RED, restored → GREEN:
//   · publicBodyMailboxReason call removed from foreignMailbox.ts → ① red;
//   · the lodging-word exemption removed (namesLodging → false) → ② hostel controls red;
//   · settlementOfDomain returning null → titkarsag@harkany.hu / info@baskavoda.hr red;
//   · the lodgingMatchHold filter removed from approvalQueue.ts → wiring red;
//   · CITY_PIN_MAX_KM raised to 400 → Aggtelek red.

import { readFileSync } from "node:fs";
import { allCountryLexicons, lexList, lexString } from "../src/countryLexicon.js";
import { checkLeadContact } from "../src/console/leadContactRules.js";
import { isBusinessEmail } from "../src/scraper/enrichWebSearch.js";
import { foreignMailboxReason } from "../src/scraper/foreignMailbox.js";
import { bareSettlementName, cityFarFromPin, lodgingMatchHold } from "../src/scraper/lodgingMatch.js";
import { hasGazetteer } from "../src/scraper/settlementGazetteer.js";

const ROOT = new URL("..", import.meta.url).pathname;
const fails: string[] = [];

// 1. Real office addresses on prod leads (read-only measurement, 2026-12-02), with the lead's name.
const OFFICE: readonly (readonly [string, string])[] = [
  ["jegyzo@kocser.hu", "Kocsér"],
  ["hivatal@baksa.hu", "Baksa"],
  ["hivatal@haromhuta.hu", "Háromhuta Vendégház"],
  ["polgarmester@nemetker.hu", "Németkér"],
  ["polgarmester.vindornyalak@gmail.com", "Vindornyalak"],
  ["panyokhivatal@gmail.com", "Pányok"],
  ["onkormanyzat@fuzer.hu", "Füzéri turistaszálló"],
  ["pmhiv@gyomro.hu", "Gyömrő"],
  ["polghiv@balatonlelle.hu", "Balatonlelle"],
  ["varoshaza@esztergom.hu", "Hotel Esztergom"],
  ["titkarsag@harkany.hu", "Harkány Panzió"],
  ["titkarsag@mail.totkomlos.hu", "Komló Szálló"],
  ["kovacs.tibor@korosladany.hu", "Arany vendégház"],
  ["info@villany.hu", "Eckhardt Panzió"],
  ["zala.titkarsag@katved.gov.hu", "VIHAR ZALA"],
  ["rusznak@szabolcs.police.hu", "Mezőladány"],
  ["meggyes@nyirmeggyes.hu", "Meggyes Vendégház"],
  ["grad@dubrovnik.hr", "Hostel Dubrovnik"],
  ["opcina@zupa-dubrovacka.hr", "Župa Dubrovačka Guest House"],
  ["info@baskavoda.hr", "Apartments Aurelija"],
  ["info@biogradnamoru.hr", "Biograd na moru"],
];
// 2. The lodging's own mailbox — some of them on a town's domain.
const OWN: readonly (readonly [string, string])[] = [
  ["kulcsoshaz@morahalom.hu", "Nagyszéksósi Kulcsosház"],
  ["zarandokszallas@fajsz.hu", "Zarándokszállás"],
  ["ifiszallo@balatoncsicso.hu", "Nivegy-völgyi ifiszálló"],
  ["camping-trsteno@trsteno.hr", "Camping Trsteno"],
  ["hotel.bebic@ploce.hr", "Hotel Bebić"],
  ["szallas@luxury-apartman.sarvar.hu", "Lakeside Luxury Apartman Sárvár"],
  ["deakkuria@kehidakustany.hu", "Deák-kúria"],
  ["kolpinghaz@boly.hu", "Kolpingház Panzió"],
  ["titkarsag@abbaziagroup.com", "Abbázia Apartman"],
  ["titkarsag@kksz.hu", "Volánbusz üdülő"],
  ["info@hotelvisegrad.hu", "Hotel Visegrád"],
  ["hello@lombvisegrad.hu", "Lomb Visegrád"],
  ["info@biograd-na-moru.de", "Haus Marijan"],
  ["info@titkarsag.mta.hu", "MTA vendégház"],
  ["negyfenyopanzio@gmail.com", "Négyfenyő Panzió"],
  ["info@apartmani-petric-gradac.com", "Apartmani Petric Gradac"],
];

for (const [e, name] of OFFICE) if (!foreignMailboxReason(e, { name })) fails.push(`hivatali cím nem lett kizárva: ${e} („${name}”)`);
for (const [e, name] of OWN) {
  const why = foreignMailboxReason(e, { name });
  if (why) fails.push(`a szállás saját címe hivatalinak jelölve: ${e} („${name}”) — ${why}`);
}

// 3. The curator's save and the scrape filter.
const refused = checkLeadContact({ emails: ["jegyzo@kocser.hu"], name: "Kocsér" });
if (refused.ok || !refused.problems.some((p) => p.includes("jegyzo@kocser.hu"))) fails.push("a kurátori mentés elfogadta a jegyzo@kocser.hu címet");
const kept = checkLeadContact({ emails: ["kulcsoshaz@morahalom.hu"], name: "Nagyszéksósi Kulcsosház" });
if (!kept.ok) fails.push(`a kurátori mentés a város kulcsosházának saját címét utasította el: ${kept.problems.join(" | ")}`);
if (isBusinessEmail("titkarsag@harkany.hu", "Harkány Panzió")) fails.push("a scrape-szűrő (isBusinessEmail) elfogadta a titkarsag@harkany.hu címet");
if (!isBusinessEmail("zarandokszallas@fajsz.hu", "Zarándokszállás")) fails.push("a scrape-szűrő elutasította a zarándokszállás saját címét");

// 4. Bare town name.
const BARE: readonly (readonly [string, string])[] = [
  ["Kocsér", "HU"],
  ["Polgármesteri Hivatal Vácszentlászló", "HU"],
  ["Kecskemét", "HU"],
  ["balatonfenyves", "HU"],
  ["Grad Dubrovnik", "HR"],
  ["Biograd na moru", "HR"],
  ["Trogir", "HR"],
];
const NOT_BARE: readonly (readonly [string, string])[] = [
  ["Hotel Visegrád", "HU"],
  ["Harkány Panzió", "HU"],
  ["Kocsér oasis tanya", "HU"],
  ["Nagybörzsönyi Ifjúsági Tábor", "HU"],
  ["Liget Vendégház", "HU"],
  ["Hostel Dubrovnik", "HR"],
  ["Villa Trogir", "HR"],
  ["Kocsér", "IT"],
];
for (const [n, cc] of BARE) if (!bareSettlementName(n, cc)) fails.push(`csak-településnév nem lett kiszűrve: „${n}” (${cc})`);
for (const [n, cc] of NOT_BARE) if (bareSettlementName(n, cc)) fails.push(`szállásnév településnévnek számított: „${n}” (${cc})`);
// The measured lead (prod 1dd93031, 2026-12-02).
if (!lodgingMatchHold({ name: "Kocsér", city: "Nagybörzsöny", country: "HU", lat: 47.936565, lng: 18.833509 })) {
  fails.push("a mért Kocsér-lead nem lett tartva");
}

// 5. City far from the pin.
if (!cityFarFromPin({ name: "Bokros Vendégház", city: "Aggtelek", country: "HU", lat: 46.2, lng: 18.2 })) {
  fails.push("Aggtelek ~300 km-re a ponttól: nem lett kétes");
}
if (cityFarFromPin({ name: "x", city: "Nagybörzsöny", country: "HU", lat: 47.936565, lng: 18.833509 })) fails.push("Nagybörzsöny a saját pontján kétesnek számított");
if (cityFarFromPin({ name: "x", city: "Korčula", country: "HR", lat: 42.952, lng: 16.711 })) fails.push("Korčula ↔ Blato (szigeten belül) kétesnek számított");
if (cityFarFromPin({ name: "x", city: "Nincsilyenfalva", country: "HU", lat: 47, lng: 19 })) fails.push("ismeretlen várost ítélt meg");
if (lodgingMatchHold({ name: "Hotel Visegrád", city: "Visegrád", country: "HU", lat: 47.785, lng: 18.97 })) fails.push("Hotel Visegrád a saját városában tartva");

// 6. Every country lexicon has its data.
for (const l of allCountryLexicons()) {
  if (!hasGazetteer(l.iso2)) fails.push(`${l.iso2}: nincs településlista (src/countryLexicon/settlements/${l.iso2.toLowerCase()}.json)`);
  for (const k of ["publicBodyMailLocalRegex", "publicBodyMailDomainRegex"]) if (!lexString(l.iso2, k)) fails.push(`${l.iso2}: hiányzó szótárkulcs ${k}`);
  for (const k of ["lodgingMailboxWords", "bareTownAdminWords"]) if (!lexList(l.iso2, k).length) fails.push(`${l.iso2}: hiányzó szótárkulcs ${k}`);
}

// 7. Wiring.
const src = (p: string): string => readFileSync(`${ROOT}${p}`, "utf8");
if (!/return publicBodyMailboxReason\(e, lead\);/.test(src("src/scraper/foreignMailbox.ts"))) fails.push("a foreignMailboxReason nem olvassa a hivatali szabályt");
const queue = src("src/console/approvalQueue.ts");
const qBody = queue.slice(queue.indexOf("export async function listPendingApprovals"), queue.indexOf("// ── The waiting list, cached"));
if (!/!lodgingMatchHold\(\{/.test(qBody)) fails.push("a jóváhagyó lap (listPendingApprovals) nem szűr a szállás-egyezésre");
const send = src("src/outreach/sendBatch.ts");
const sBody = send.slice(send.indexOf("export async function sendOutreachMail"));
if (!/lodgingMatchHold\(\{/.test(sBody.slice(0, 12000))) fails.push("a hideg küldés (sendOutreachMail) nem olvassa a szállás-egyezés kaput");
const gate = src("src/outreach/sharedContactGate.ts");
if (!/foreignMailboxReason\(value, \{ name: self\?\.name \}\)/.test(gate)) fails.push("a küldés-kapu nem adja át a lead nevét");
if (!/foreignMailboxReason\(addr, \{ name: input\.name \}\)/.test(src("src/console/leadContactRules.ts"))) fails.push("a kurátori mentés nem adja át a lead nevét");

if (fails.length) {
  console.error(`[public-body-mailbox-check] PIROS (${fails.length}):\n  · ${fails.join("\n  · ")}`);
  process.exit(1);
}
console.log(
  `[public-body-mailbox-check] zöld: ${OFFICE.length} hivatali + ${OWN.length} saját cím, ${BARE.length}+${NOT_BARE.length} név, távolság, szótár, bekötés`,
);
