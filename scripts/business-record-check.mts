// gate-runner: land-blocking — kontakt-kapu: az üzleti adatlap (Airbnb DSA-cégadat, GR ΓΕΜΗ) csak bizonyítva ad címet
// ŐR: src/scraper/businessRecord.ts (GR források 2026-12-16) — az üzleti adatlap mint kontakt-forrás. Hálózat nélkül,
// rögzített mintákon (a 12-16-án élőben olvasott szerkezetek: Airbnb rooms/31023 PROFESSIONAL_HOST_DETAILS_MODAL,
// GEMI company/details 153607144000):
//   ① az Airbnb-oldal üzleti blokkja → cégnév, e-mail, telefon, cím, cégjegyzék-szám; blokk nélkül found=false;
//   ② a GEMI-részletek JSON → név, kereskedelmi címek, cím, e-mail, telefon, aktív/törölt;
//   ③ a térképes keresés kártyái → hirdetés-azonosító, koordináta, „Business host” jel;
//   ④ bizonyítás: a lead telefonja; név + település (görög és latin írás egyben); más település, más név, törölt cég,
//      csupán a település → NEM;
//   ⑤ csak a gazda saját postafiókja: ingyenes szolgáltató vagy a vállalkozást/szállást megnevező domain; a kezelő
//      postafiókja nem;
//   ⑥ a kapu (findContactEvidence ②a) a rögzített adatlapot szerkezetileg olvassa: igazolt cím → „register”; más
//      település leadjére ugyanaz az adatlap nem bizonyít.
//   npx tsx scripts/business-record-check.mts
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  BusinessRecordFetcher, businessRecordProvesLead, ownerMailboxes, parseAirbnbBusiness, parseAirbnbSearch, parseGemiDetails,
  setBusinessGateFetcher, type BusinessRecord,
} from "../src/scraper/businessRecord.js";
import { evidenceLeadFromRaw, findContactEvidence } from "../src/scraper/contactEvidence.js";

let bad = 0;
const check = (what: string, ok: boolean, got?: unknown) => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "HIBA"} ${what}${ok ? "" : ` — kapott: ${JSON.stringify(got)}`}`);
};

// ---- fixtures (the shapes read live 2026-12-16) -------------------------------------------------------------------
const dsa = (items: string) =>
  `"sectionId":"PROFESSIONAL_HOST_DETAILS_MODAL","errors":null,"section":{"__typename":"GeneralListContentSection","items":[{"__typename":"BasicListItem","html":{"__typename":"Html","htmlText":"Chryssoula is solely responsible for offering this listing on Airbnb, and they host as a business.\\u003cbr />\\u003cul>${items}\\u003c/ul>"}}]}`;
const li = (t: string) => `\\u003cli>${t}\\u003c/li>\\u003cbr />`;
const AIRBNB = `<html><head><title>Chryssoula Guesthouse balcony - Apartments for Rent in Chaniá, Greece - Airbnb</title></head><body>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"VacationRental","identifier":"X","name":"Chryssoula Guesthouse balcony (200mbps)"}</script>
<script>${dsa(li("Business name: Guesthouse Chryssoula") + li("Business registry: General Commercial Registry") + li("GEMI number: 1246760") + li("Email: rfr.chryssoula@hotmail.gr") + li("Phone: +30 693 261 9430") + li("Address: 1η Παροδος Πορτου 9, 73100, Χανια, Greece"))}</script></body></html>`;
const AIRBNB_PRIVATE = `<html><head><title>Sunny room - Airbnb</title></head><body><script>{"sectionId":"DESCRIPTION_DEFAULT"}</script></body></html>`;
const GEMI = JSON.stringify({
  companyInfo: { payload: {
    company: { id: "153607144000", name: "ΓΕΡΟΔΗΜΟΥ ΧΑΡΙΚΛΕΙΑ ΤΟΥ ΚΩΝΣΤΑΝΤΙΝΟΥ", namei18n: "GERODIMOU CHARIKLEIA TOU KONSTANTINOU", companyStatus: { id: "3", status: "Ενεργή" }, company_address: "ΠΑΠΑΔΟΠΟΥΛΟΥ Κ. ΛΕΧΩΝΙΑ 8, Κ. ΛΕΧΩΝΙΑ, ΒΟΛΟΥ / ΜΑΓΝΗΣΙΑΣ, 37300" },
    moreInfo: { telephone: "2428086892", email: "hgerodimou@gmail.com" },
    titles: [{ title: "ΧΑΡΙΚΛΕΙΑΣ ΣΠΙΤΙ ΠΗΛΙΟΥ CHARIKLIA'S HOUSE  PELION", titleI18n: [{ title: "CHARIKLIA'S HOUSE  PELION" }] }],
  } },
});
const GEMI_REMOVED = GEMI.replace('"id":"3","status":"Ενεργή"', '"id":"5","status":"Διαγραφείσα"');
const b64 = (s: string) => Buffer.from(s).toString("base64");
const card = (id: string, lat: number, lon: number, name: string, host: string) =>
  `{"__typename":"StaySearchResult","structuredContent":{"primaryLine":[{"__typename":"MainSectionMessage","body":"${host}","bodyA11yLabel":null,"type":"HOSTINFO"}]},"demandStayListing":{"__typename":"DemandStayListing","id":"${b64(`DemandStayListing:${id}`)}","location":{"__typename":"DemandStayListingLocation","coordinate":{"__typename":"Coordinate","latitude":${lat},"longitude":${lon}}},"description":{"__typename":"DemandStayListingDescription","name":{"__typename":"UGCText","localizedStringWithTranslationPreference":"${name}"}}}}`;
const SEARCH = `<script>${card("31023", 35.5151, 24.0172, "Chryssoula balcony", "Business host")},${card("777", 35.516, 24.018, "Sunny room", "Hosted by Maria")}</script>`;

// ① Airbnb
const a = parseAirbnbBusiness("31023", AIRBNB);
check("① Airbnb: cégnév", a.found && a.businessName === "Guesthouse Chryssoula", a);
check("① Airbnb: e-mail, telefon, cím, GEMI-szám", a.emails[0] === "rfr.chryssoula@hotmail.gr" && a.phones[0] === "+30 693 261 9430" && /Χανια/.test(a.address) && a.registryNo === "1246760", a);
check("① Airbnb: a hirdetés neve címként", a.titles.includes("Chryssoula Guesthouse balcony (200mbps)"), a.titles);
check("① Airbnb: magánszemély-gazda (blokk nincs) → found=false", !parseAirbnbBusiness("777", AIRBNB_PRIVATE).found);
// ② GEMI
const g = parseGemiDetails("153607144000", GEMI);
check("② GEMI: név, cím, e-mail, telefon, aktív", g.found && g.active && g.emails[0] === "hgerodimou@gmail.com" && g.phones[0] === "2428086892" && /ΛΕΧΩΝΙΑ/.test(g.address), g);
check("② GEMI: kereskedelmi címek", g.titles.some((t) => /CHARIKLIA'S HOUSE/.test(t)), g.titles);
check("② GEMI: törölt cég → nem aktív", !parseGemiDetails("153607144000", GEMI_REMOVED).active);
// ③ search cards
const cards = parseAirbnbSearch(SEARCH);
check("③ kártyák: azonosító, koordináta, üzleti jel", cards.length === 2 && cards[0]!.id === "31023" && cards[0]!.business && !cards[1]!.business && cards[0]!.lat === 35.5151, cards);

// ④ proof
const lead = { name: "Chryssoula Guesthouse", city: "Χανιά", lat: 35.515086, lon: 24.0172239, phone: "+306932619430" };
check("④ telefon = a lead telefonja", businessRecordProvesLead(a, lead) === "phone");
check("④ név + település (görög cím, latin városnév)", businessRecordProvesLead(a, { ...lead, phone: "", city: "Chania" }) === "name_town");
check("④ más település → nem", businessRecordProvesLead(a, { ...lead, phone: "", city: "Rethymno" }) === null);
check("④ más név → nem", businessRecordProvesLead(a, { ...lead, phone: "", name: "Villa Kalypso" }) === null);
check("④ törölt cég → nem (telefonnal sem)", businessRecordProvesLead(parseGemiDetails("1", GEMI_REMOVED), { name: "X", city: "Volos", lat: null, lon: null, phone: "2428086892" }) === null);
const generic: BusinessRecord = { ...a, businessName: "Chania Apartments", titles: [] };
check("④ csak település + típusszó → nem", businessRecordProvesLead(generic, { ...lead, phone: "", name: "Chania Apartments" }) === null);
// ⑤ owner mailbox
check("⑤ ingyenes szolgáltató = a gazdáé", ownerMailboxes(a, lead.name).own[0] === "rfr.chryssoula@hotmail.gr");
check("⑤ a vállalkozást megnevező domain = a gazdáé", ownerMailboxes({ ...a, emails: ["info@chryssoula.gr"] }, lead.name).own.length === 1);
check("⑤ kezelő iroda domainje = nem a gazdáé", ownerMailboxes({ ...a, emails: ["info@kerdos-property.gr"] }, lead.name).agency.length === 1);

// ⑥ the gate
const dir = mkdtempSync(path.join(process.env.TMPDIR ?? os.tmpdir(), "biz-check-"));
const f = new BusinessRecordFetcher(dir, { airbnb_business: 0, gemi: 0 }, 30 * 864e5, true);
f.put("airbnb_business", BusinessRecordFetcher.listingReq("31023"), AIRBNB);
setBusinessGateFetcher(f);
const gateOf = async (city: string, phone: string) => {
  const raw = { city, phone, country: "GR", email: "rfr.chryssoula@hotmail.gr", contacts: [{ kind: "email", value: "rfr.chryssoula@hotmail.gr", source: "curator", sourceUrl: "https://www.airbnb.com/rooms/31023", accepted: true, firstSeen: "2026-12-16" }] };
  const ev = await findContactEvidence(evidenceLeadFromRaw("Chryssoula Guesthouse", 35.515086, 24.0172239, raw), async () => null, async () => [], new Date("2026-12-16T12:00:00Z"));
  return ev?.kind ?? null;
};
check("⑥ kapu: igazolt adatlap-cím → register", (await gateOf("Χανιά", "+306932619430")) === "register");
// (the address names the lodging: the gate's own named-mailbox rule may still judge it — never as this record's proof)
check("⑥ kapu: más település, más telefon → az adatlap nem bizonyít", (await gateOf("Ρέθυμνο", "+306900000000")) !== "register");

if (bad) {
  console.error(`[business-record-check] PIROS: ${bad} hiba`);
  process.exit(1);
}
console.log("[business-record-check] zöld: Airbnb-cégadat, GEMI, kártyák, bizonyítás, postafiók, kapu");
