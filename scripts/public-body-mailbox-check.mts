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
//   8. (second report, 2026-12-02) the town's mailbox at a free provider — the town's name ± office
//      abbreviation ± postcode, on the lead's own place (igarphiv@, nemesbuk8371@, varvolgy@) — refused;
//      first names / far namesakes / a year or counter / a lodging's own address kept; the address the
//      town's own website publishes (townOfficeMailboxes/<cc>.json) refused, its data file present.
//   9. (14:17 sample) a lodging address naming another settlement beyond OTHER_TOWN_OWN_KM refused
//      (klaravendeghazkisleta@ for Somlóvásárhely); the own compound place, the lake, a riviera town, a
//      common word, a person's name, a lead without a place kept.
//  10. (QA-1 2026-12-28) a lodging address naming ANOTHER COUNTRY's town (OSM city|town, far) or island / region refused
//      (agavesuiteschania@ for Szeged); the own town, the own region, a foreign village that is our word, a town over
//      the border nearby kept. Prod 2026-12-28, read-only, all 11 808 queued/held/sent rows: 1 hit (the Agave).
//  11. (QA-1 2026-12-30) a name mailbox naming a REGION the lead is not in — its own country's too (istria.dolcevita@ for
//      Vinkovci) — refused by mailboxRegion; the own region, a word inside another word, the lodging's own name, a lead
//      without a place kept; every area resolves ≥3 settlements; every lexicon has its areas file. Prod 2026-12-30,
//      read-only, 2 863 named_mailbox evidences: 58 carry an area word, 1 hit (DolceVita), 0 own-region held.
// Mutation-verified (2026-12-02), each RED, restored → GREEN:
//   · publicBodyMailboxReason call removed from foreignMailbox.ts → ① red;
//   · the lodging-word exemption removed (namesLodging → false) → ② hostel controls red;
//   · settlementOfDomain returning null → titkarsag@harkany.hu / info@baskavoda.hr red;
//   · the lodgingMatchHold filter removed from approvalQueue.ts → wiring red;
//   · CITY_PIN_MAX_KM raised to 400 → Aggtelek red.
//   (second report) · the town-website lookup (⑤) off → ⑤ red; the free-mailbox rule (④) off → igarphiv/varvolgy
//   red; the own-place condition dropped → kokeny1949@ red; the postcode condition dropped → harkany11@ red;
//   the -i stem of the lead's name dropped → kakasvar@ („Kakasvári Vendégház”) red.
//   (14:17 sample) · the distance test off → Klára red; the "lodging word must be there" guard dropped →
//   kokeny1949@ red; the own-compound-place guard dropped → karosrelaxapartman@ red; the landscape /
//   common-word lists ignored → billegeri.lovastanya@ red; OTHER_TOWN_OWN_KM 10 → makarska.holidayhome@ red.

import { readFileSync } from "node:fs";
import { allCountryLexicons, lexList, lexString } from "../src/countryLexicon.js";
import { checkLeadContact } from "../src/console/leadContactRules.js";
import { isBusinessEmail } from "../src/scraper/enrichWebSearch.js";
import { foreignMailboxReason } from "../src/scraper/foreignMailbox.js";
import { bareSettlementName, cityFarFromPin, lodgingMatchHold } from "../src/scraper/lodgingMatch.js";
import { hasGazetteer } from "../src/scraper/settlementGazetteer.js";
import { allAreas, otherRegionMailboxReason } from "../src/scraper/mailboxRegion.js";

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

// 2b. An office subdomain is a civil servant's work mailbox, whatever the local part says — even
//     one that echoes the lodging's name (timario.szi@ph.pecs.hu for „Tímár 18 Apartman”).
const OFFICE_SUBDOMAIN: readonly (readonly [string, Place])[] = [
  ["timario.szi@ph.pecs.hu", { name: "Tímár 18 Apartman", city: "Pécs", country: "HU" }],
  ["kovacs.janos@pmh.szeged.hu", { name: "Kovács Vendégház", city: "Szeged", country: "HU" }],
  ["apartman@phiv.kocser.hu", { name: "Kocséri Apartman", city: "Kocsér", country: "HU" }],
  ["marija@grad.zadar.hr", { name: "Apartmani Marija", city: "Zadar", country: "HR" }],
];
for (const [e, lead] of OFFICE_SUBDOMAIN) {
  if (!foreignMailboxReason(e, lead)) fails.push(`hivatali aldomain címe nem lett kizárva: ${e} („${lead.name}”)`);
}

// 3. The curator's save and the scrape filter.
const refused = checkLeadContact({ emails: ["jegyzo@kocser.hu"], name: "Kocsér" });
// A public figure's / a political body's domain (12-12: orbanviktor@orbanviktor.hu on „Orbán Apartman”, Kővágóörs).
for (const [e, name] of [["orbanviktor@orbanviktor.hu", "Orbán Apartman"], ["info@fidesz.hu", "Fidesz Vendégház"], ["ured@hdz.hr", "Apartmani HDZ"]] as const)
  if (!foreignMailboxReason(e, { name })) fails.push(`közéleti / politikai domain címe nem lett kizárva: ${e} („${name}”)`);
if (foreignMailboxReason("orbanapartman@gmail.com", { name: "Orbán Apartman" })) fails.push("a szállás saját gmail-címe (orbanapartman@) közéletinek jelölve");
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

// 8. The town's mailbox at a free provider (coordinator 2026-12-02, second report; measured prod values).
type Place = { name: string; city: string; country: string; lat?: number; lng?: number };
const FREE_OFFICE: readonly (readonly [string, Place])[] = [
  ["igarphiv@gmail.com", { name: "little forest", city: "Igar", country: "HU" }],
  ["nemesbuk8371@gmail.com", { name: "The Bird of Happiness", city: "Nemesbük", country: "HU" }],
  ["varvolgy@t-online.hu", { name: "Várvölgy Házikó", city: "Várvölgy", country: "HU" }],
  ["csehionk@gmail.com", { name: "Egercsehi Üdülő", city: "Fonyód", country: "HU" }],
  ["phbenk@gmail.com", { name: "Huncut Kúria", city: "Benk", country: "HU" }],
  ["ecsed.ph@gmail.com", { name: "Ecséd Orgona utca 21", city: "Ecséd", country: "HU" }],
  ["verpeletonk@t-online.hu", { name: "Mosoly Ildi", city: "Verpelét", country: "HU" }],
  ["komarna@net.hr", { name: "Apartmani Galeb", city: "Komarna", country: "HR" }],
  ["opcinatucepi@gmail.com", { name: "Apartmani Ivo", city: "Makarska", country: "HR" }],
  // City misspelt, the pin in the village (OWN_PLACE_KM).
  ["nemesbuk8371@gmail.com", { name: "The Bird of Happiness", city: "Keszthely", country: "HU", lat: 46.8095, lng: 17.1606 }],
];
const FREE_PERSON: readonly (readonly [string, Place])[] = [
  ["davor1304@gmail.com", { name: "Apartmani Maršić", city: "Gradac", country: "HR" }],
  ["kokeny1949@gmail.com", { name: "Fehér Hintó", city: "Miskolc", country: "HU" }],
  ["egyed66@gmail.com", { name: "Egyed Apartman", city: "Mindszentkálla", country: "HU" }],
  ["harkany11@gmail.com", { name: "Attila Apartman", city: "Harkány", country: "HU" }],
  ["velaluka07@gmail.com", { name: "Apartment Vjeka", city: "Vela Luka", country: "HR" }],
  ["zamardipanzio@gmail.com", { name: "Krisztina vendégház", city: "Zamárdi", country: "HU" }],
  ["negyfenyopanzio@gmail.com", { name: "Négyfenyő Panzió", city: "Nagyvisnyó", country: "HU" }],
  // A town name at the lead's OWN domain is not a free mailbox.
  ["varvolgy@varvolgyhaziko.hu", { name: "Várvölgy Házikó", city: "Várvölgy", country: "HU" }],
  // Listed on the village's website, but the lodging's own (measured: sent to it, prod 557a9d6b).
  ["kakasvar@gmail.com", { name: "Kakasvári Vendégház", city: "Gömörszőlős", country: "HU" }],
];
for (const [e, lead] of FREE_OFFICE) if (!foreignMailboxReason(e, lead)) fails.push(`ingyenes hivatali cím nem lett kizárva: ${e} („${lead.name}”, ${lead.city})`);
for (const [e, lead] of FREE_PERSON) {
  const why = foreignMailboxReason(e, lead);
  if (why) fails.push(`magánszemély / szállás címe hivatalinak jelölve: ${e} („${lead.name}”, ${lead.city}) — ${why}`);
}
if (foreignMailboxReason("varvolgy@t-online.hu", { name: "Várvölgy Házikó", city: "Budapest", country: "HU" })) {
  fails.push("távoli lead a falu nevére szóló gmail-címmel (rövidítés nélkül) hivatalinak számított");
}
const savedFree = checkLeadContact({ emails: ["varvolgy@t-online.hu"], name: "Várvölgy Házikó", city: "Várvölgy" });
if (savedFree.ok) fails.push("a kurátori mentés elfogadta a varvolgy@t-online.hu címet a várvölgyi leadre");
// ⑤ The address the town's own website publishes (data file per country).
for (const l of allCountryLexicons()) {
  const f = `${ROOT}src/countryLexicon/townOfficeMailboxes/${l.iso2.toLowerCase()}.json`;
  let data: { iso2: string; mailboxes: Record<string, string> } | null = null;
  try {
    data = JSON.parse(readFileSync(f, "utf8"));
  } catch {
    fails.push(`${l.iso2}: nincs a települések honlapjáról gyűjtött címlista (${f.slice(ROOT.length)})`);
    continue;
  }
  const entries = Object.entries(data!.mailboxes);
  if (entries.length < 100) fails.push(`${l.iso2}: a települési címlista gyanúsan rövid (${entries.length})`);
  const free = entries.find(([e]) => /@gmail\./.test(e) && !foreignMailboxReason(e.replace(/@.*/, "@example-town-not-listed.hu")));
  if (free && !foreignMailboxReason(free[0], { name: "Vendégház" })) fails.push(`${l.iso2}: a település honlapján szereplő ${free[0]} nem lett kizárva`);
}
if (foreignMailboxReason("kissmariavendeghaz@gmail.com", { name: "Kiss Mária Vendégház" })) fails.push("egy szállás gmail-címe hivatalinak számított");

// 9. A lodging address naming ANOTHER place (coordinator 2026-12-02, 14:17 sample: „Klára Vendégház” in
//    Somlóvásárhely ← klaravendeghazkisleta@gmail.com, the Kisléta namesake ~350 km away).
const OTHER_TOWN: readonly (readonly [string, Place])[] = [
  ["klaravendeghazkisleta@gmail.com", { name: "Klára Vendégház", city: "Somlóvásárhely", country: "HU", lat: 47.1167, lng: 17.3667 }],
  ["borokaapartmanlenti@gmail.com", { name: "Boróka Apartman", city: "Miskolc", country: "HU" }],
  ["info@juharapartmankoszeg.hu", { name: "Juhar Apartman", city: "Balatongyörök", country: "HU" }],
  ["house.sara.opatija@gmail.com", { name: "Holiday House Sara", city: "Zadar", country: "HR" }],
];
const SAME_TOWN: readonly (readonly [string, Place])[] = [
  // The lead's own compound place, the lake, a riviera town nearby, a common word, a person.
  ["karosrelaxapartman@gmail.com", { name: "Relax Apartment House Zalakaros", city: "Zalakaros", country: "HU" }],
  ["pitypangtarkany@gmail.com", { name: "Pitypang Apartman", city: "Felsőtárkány", country: "HU" }],
  ["kathypanzio.balaton@gmail.com", { name: "Kathy Panzió", city: "Balatongyörök", country: "HU" }],
  ["makarska.holidayhome@gmail.com", { name: "Apartmani Kadijević", city: "Drašnice", country: "HR" }],
  ["info@zadarvillas.com", { name: "Villa Carrara", city: "Pakoštane", country: "HR" }],
  ["billegeri.lovastanya@gmail.com", { name: "Billegéri Présház", city: "Felsőpáhok", country: "HU" }],
  ["gyula.karika@freemail.hu", { name: "Karika Vendégház", city: "Hajdúszoboszló", country: "HU" }],
  ["hevizi.apartman@gmail.com", { name: "Hévízi Apartman", city: "Keszthely", country: "HU" }],
  ["klaravendeghazkisleta@gmail.com", { name: "Klára Vendégház", city: "Kisléta", country: "HU" }],
  // No place on the lead: not judged.
  ["klaravendeghazkisleta@gmail.com", { name: "Klára Vendégház", city: "", country: "HU" }],
];
for (const [e, lead] of OTHER_TOWN) if (!foreignMailboxReason(e, lead)) fails.push(`másik település szállásának címe nem lett kizárva: ${e} („${lead.name}”, ${lead.city})`);
for (const [e, lead] of SAME_TOWN) {
  const why = foreignMailboxReason(e, lead);
  if (why) fails.push(`a lead saját környékének címe idegennek számított: ${e} („${lead.name}”, ${lead.city}) — ${why}`);
}
for (const l of allCountryLexicons()) {
  for (const k of ["landscapeWords", "commonPlaceWords"]) if (!lexList(l.iso2, k).length) fails.push(`${l.iso2}: hiányzó szótárkulcs ${k}`);
}

// 10. ANOTHER COUNTRY'S place (QA-1 2026-12-28: „Agave Suites Szeged” ← agavesuiteschania@gmail.com, the Agave Suites
//     of Chania, Crete): its town (OSM city|town, towns/<cc>.json) far from the lead, or its island / region.
const SZEGED: Place = { name: "Agave Suites Szeged", city: "Szeged", country: "HU", lat: 46.2578, lng: 20.142 };
const FOREIGN_PLACE: readonly (readonly [string, Place])[] = [
  ["agavesuiteschania@gmail.com", SZEGED],
  ["agave.apartments.split@gmail.com", { name: "Agave Apartman", city: "Szeged", country: "HU", lat: 46.2578, lng: 20.142 }],
  ["agavevillascrete@gmail.com", SZEGED],
  ["villaagaveporto@gmail.com", { name: "Villa Agave", city: "Makarska", country: "HR", lat: 43.296, lng: 17.017 }],
  ["agaveapartmanheviz@gmail.com", { name: "Agave Apartments", city: "Chania", country: "GR", lat: 35.512, lng: 24.019 }],
];
const NOT_FOREIGN_PLACE: readonly (readonly [string, Place])[] = [
  // The lead's own town in the address; the lead's own region; a foreign VILLAGE that is our word / a surname
  // (prod 2026-12-28, each a false hit of the whole-gazetteer reading: Berek, Varos, Porti, Milina, Gravia).
  ["agaveszeged@gmail.com", SZEGED],
  ["agavesuites@gmail.com", SZEGED],
  ["istravillas@gmail.com", { name: "Villa Mare", city: "Poreč", country: "HR", lat: 45.227, lng: 13.595 }],
  ["agavesuiteschania@gmail.com", { name: "Agave Suites", city: "Chania", country: "GR", lat: 35.512, lng: 24.019 }],
  ["berek.birtok@gmail.com", { name: "Decanter Vendégház", city: "Rém", country: "HU", lat: 46.236, lng: 19.143 }],
  ["belvarosapartman@gmail.com", { name: "Napfény Apartman", city: "Budakeszi", country: "HU", lat: 47.51, lng: 18.93 }],
  ["porticasa@outlook.com", { name: "Bungalow Jaulino", city: "Pataias", country: "PT", lat: 39.67, lng: -8.99 }],
  ["house.milina.pace@gmail.com", { name: "House Pace", city: "Lumbarda", country: "HR", lat: 42.92, lng: 17.17 }],
  ["montegravia.2019@gmail.com", { name: "Quinta do Castelo", city: "Salvada", country: "PT", lat: 37.94, lng: -7.78 }],
  // A town over the border, within OTHER_TOWN_OWN_KM (Osijek ↔ Udvar region is farther; Čakovec ↔ Letenye ~25 km).
  ["cakovecapartman@gmail.com", { name: "Rózsa Apartman", city: "Letenye", country: "HU", lat: 46.433, lng: 16.726 }],
];
for (const [e, lead] of FOREIGN_PLACE) {
  const why = foreignMailboxReason(e, lead);
  if (!why || !/másik ország/.test(why)) fails.push(`más ország helynevét viselő cím nem lett kizárva: ${e} („${lead.name}”, ${lead.city}) — ${why}`);
}
for (const [e, lead] of NOT_FOREIGN_PLACE) {
  const why = foreignMailboxReason(e, lead);
  if (why) fails.push(`idegen helynévnek számított: ${e} („${lead.name}”, ${lead.city}) — ${why}`);
}
if (!/Chania/.test(foreignMailboxReason("agavesuiteschania@gmail.com", SZEGED) ?? "")) fails.push("az idegen település neve nem latin betűs a tartás okában");

// 11. A REGION the lead is not in, its own country's too (QA-1 2026-12-30: „DolceVita”, Vinkovci ← istria.dolcevita@ —
//     Istria ~400 km away). Read by the name rule (namedMailboxEvidence, NAMED_MAILBOX_RULE 12).
const OTHER_REGION: readonly (readonly [string, Place])[] = [
  ["istria.dolcevita@gmail.com", { name: "DolceVita", city: "Vinkovci", country: "HR", lat: 45.288, lng: 18.805 }],
  ["dalmatia.dolcevita@gmail.com", { name: "DolceVita", city: "Vinkovci", country: "HR" }],
  ["dolcevitabalaton@gmail.com", { name: "Dolce Vita Apartman", city: "Debrecen", country: "HU" }],
  ["dolcevita.algarve@gmail.com", { name: "Casa Dolce Vita", city: "Peso da Régua", country: "PT" }],
  ["dolcevita.crete@gmail.com", { name: "Dolce Vita Studios", city: "Kalambaka", country: "GR" }],
  ["dolcevita.istra@gmail.com", { name: "Dolce Vita Apartman", city: "Szeged", country: "HU", lat: 46.2578, lng: 20.142 }],
];
const OWN_REGION: readonly (readonly [string, Place])[] = [
  // measured on prod 2026-12-30: own-region name mailboxes (Istria, Dalmatia, Balaton, Körös, Douro, Algarve …)
  ["villaluka.istria@gmail.com", { name: "Villa Luka", city: "Barići", country: "HR" }],
  ["casalucianaistria@gmail.com", { name: "Casa Luciana", city: "Kanfanar", country: "HR" }],
  ["dalmatian.tiny.houses.camp@gmail.com", { name: "Tiny Houses Camp", city: "Tkon", country: "HR" }],
  ["korospartiwellnessfahaz@gmail.com", { name: "Wellness Faház", city: "Gyomaendrőd", country: "HU" }],
  ["nosztalgiabalaton@gmail.com", { name: "Nosztalgia Vendégház", city: "Vonyarcvashegy", country: "HU" }],
  ["casadouroterrace@gmail.com", { name: "Casa Terrace", city: "Gouvães do Douro", country: "PT" }],
  ["casacatarina.algarve@gmail.com", { name: "Casa Catarina", city: "Tavira", country: "PT" }],
  // the area's word inside another word (caminho ⊄ minho area: a short word counts only as a whole segment)
  ["casaazul.caminho@gmail.com", { name: "Casa Azul", city: "Évora", country: "PT" }],
  ["apartmani.karmen1@gmail.com", { name: "Karmen", city: "Arbanija", country: "HR" }],
  // the area word is the lodging's own name
  ["istriaapartments@gmail.com", { name: "Istria Apartments", city: "Vinkovci", country: "HR" }],
  // no place on the lead
  ["istria.dolcevita@gmail.com", { name: "DolceVita", city: "", country: "HR" }],
];
for (const [e, lead] of OTHER_REGION) if (!otherRegionMailboxReason(e, lead)) fails.push(`másik tájegység címe nem lett kizárva: ${e} („${lead.name}”, ${lead.city})`);
for (const [e, lead] of OWN_REGION) {
  const why = otherRegionMailboxReason(e, lead);
  if (why) fails.push(`a lead saját tájegységének címe idegennek számított: ${e} („${lead.name}”, ${lead.city}) — ${why}`);
}
for (const a of allAreas()) {
  if (a.points.length < 3) fails.push(`${a.iso2} „${a.words[0]}”: 3-nál kevesebb feloldott település (areas/${a.iso2.toLowerCase()}.json)`);
}
for (const l of allCountryLexicons()) if (!allAreas().some((a) => a.iso2 === l.iso2.toUpperCase())) fails.push(`${l.iso2}: nincs tájegység-lista (src/countryLexicon/areas/${l.iso2.toLowerCase()}.json)`);
if (!/if \(otherRegionInMailbox\(e, lead\)\) return null;/.test(readFileSync(`${ROOT}src/scraper/contactEvidence.ts`, "utf8"))) fails.push("a névegyezés-szabály (namedMailboxEvidence) nem olvassa a tájegység-szabályt");

// 6. Every country lexicon has its data.
for (const l of allCountryLexicons()) {
  if (!hasGazetteer(l.iso2)) fails.push(`${l.iso2}: nincs településlista (src/countryLexicon/settlements/${l.iso2.toLowerCase()}.json)`);
  for (const k of ["publicBodyMailLocalRegex", "publicBodyMailDomainRegex"]) if (!lexString(l.iso2, k)) fails.push(`${l.iso2}: hiányzó szótárkulcs ${k}`);
  for (const k of ["lodgingMailboxWords", "bareTownAdminWords"]) if (!lexList(l.iso2, k).length) fails.push(`${l.iso2}: hiányzó szótárkulcs ${k}`);
}

// 7. Wiring.
const src = (p: string): string => readFileSync(`${ROOT}${p}`, "utf8");
if (!/return publicBodyMailboxReason\(e, lead\) \?\? otherTownMailboxReason\(e, lead\);/.test(src("src/scraper/foreignMailbox.ts"))) {
  fails.push("a foreignMailboxReason nem olvassa a hivatali és a más-település szabályt");
}
const queue = src("src/console/approvalQueue.ts");
const qBody = queue.slice(queue.indexOf("export async function listPendingApprovals"), queue.indexOf("// ── The waiting list, cached"));
if (!/!lodgingMatchHold\(\{/.test(qBody)) fails.push("a jóváhagyó lap (listPendingApprovals) nem szűr a szállás-egyezésre");
const send = src("src/outreach/sendBatch.ts");
const sBody = send.slice(send.indexOf("export async function sendOutreachMail"));
if (!/lodgingMatchHold\(\{/.test(sBody.slice(0, 12000))) fails.push("a hideg küldés (sendOutreachMail) nem olvassa a szállás-egyezés kaput");
const gate = src("src/outreach/sharedContactGate.ts");
if (!/foreignMailboxReason\(value, self \?\? undefined\)/.test(gate) || !/raw->>'city'`\.as\("city"\)/.test(gate)) {
  fails.push("a küldés-kapu nem adja át a lead nevét és helyét");
}
if (!/foreignMailboxReason\(k, l\)/.test(gate)) fails.push("a jóváhagyó lap e-mail-kapuja (emailHoldsFor) nem adja át a lead helyét");
const holdsCall = qBody.slice(qBody.indexOf("await emailHoldsFor("), qBody.indexOf("await emailHoldsFor(") + 400);
if (!/city: r\.city,/.test(holdsCall) || !/lat: r\.lat,/.test(holdsCall)) fails.push("a jóváhagyó lap nem adja át a lead helyét az e-mail-kapunak");
const rules = src("src/console/leadContactRules.ts");
if (!/foreignMailboxReason\(addr, \{\s*name: input\.name,\s*city: input\.city,/.test(rules)) fails.push("a kurátori mentés nem adja át a lead nevét és helyét");
if (!/city: \(row\.raw as \{ city\?: string \| null \} \| null\)\?\.city/.test(src("src/console/data.ts"))) fails.push("a kurátori mentés (saveLeadEdits) nem adja át a lead városát");

if (fails.length) {
  console.error(`[public-body-mailbox-check] PIROS (${fails.length}):\n  · ${fails.join("\n  · ")}`);
  process.exit(1);
}
console.log(
  `[public-body-mailbox-check] zöld: ${OFFICE.length} hivatali + ${OWN.length} saját cím, ${BARE.length}+${NOT_BARE.length} név, távolság, szótár, bekötés`,
);
