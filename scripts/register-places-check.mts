// ŐR: regiszter-sor → Maps-hely (src/scraper/registerPlaces.ts; koordinátor 2026-12-17, a CSV-indulás (3)). Hermetikus.
//   ① kis szállás: magánszállás ≤ 8 fő igen; estabelecimento / hostel / ismeretlen létszám nem;
//   ② csak MAGÁNSZEMÉLY gazda e-maillel (cég irodája nem a tulaj; e-mail nélkül nincs megkeresés);
//   ③ a Maps-hely link olvasása (név, pin, ftid) a bejáróéval azonos;
//   ④ a sor helyén álló, névben egyező hely kártya lesz; 17 km-re álló névrokon, szomszéd más névvel, ftid nélküli link nem;
//   ⑤ esedékesség: 30 napon belül kipróbált sor nem;
//   ⑥ a megtalált hely regiszter-azonosítója a lead ftid-jén át köt (név-újrakötés nélkül).
//   npx tsx scripts/register-places-check.mts
import { leadPlaceFtid, parsePlaceLink, personWithMail, placeOfRow, placeRegisterIds, rowDue, smallLodging } from "../src/scraper/registerPlaces.js";
import type { RegisterRow } from "../src/scraper/registers/common.js";

const fails: string[] = [];
const expect = (ok: boolean, msg: string) => { if (!ok) fails.push(msg); };
const row = (o: Partial<RegisterRow>): RegisterRow => ({ id: "1", name: "Casa das Fontinhas", lat: 40.3961, lon: -7.6406, address: "", postcode: "", locality: "Sabugueiro", parish: "", municipality: "Seia", region: "Guarda", modality: "Moradia", guests: 6, ...o });

expect(smallLodging(row({})), "① 6 fős moradia nem kis szállás");
expect(!smallLodging(row({ modality: "Estabelecimento de hospedagem" })) && !smallLodging(row({ modality: "Hostel" })), "① estabelecimento / hostel kis szállás lett");
expect(!smallLodging(row({ guests: null })) && !smallLodging(row({ guests: 12 })), "① ismeretlen / nagy létszám kis szállás lett");

const h = (o: object) => ({ role: "Titular", taxId: "123456789", name: "Ana", emails: ["ana@gmail.com"], phones: [], collective: false, ...o });
expect(personWithMail([h({})])?.name === "Ana", "② magánszemély e-maillel nem jött");
expect(personWithMail([h({ collective: true })]) === null, "② cég gazda elfogadva");
expect(personWithMail([h({ emails: [] })]) === null, "② e-mail nélküli gazda elfogadva");

const href = "https://www.google.com/maps/place/Casa+das+Fontinhas/data=!4m7!3m6!1s0xd23c1b2:0x4f1e2d3c!8m2!3d40.3962!4d-7.6405!16s";
const pl = parsePlaceLink(href);
expect(pl?.name === "Casa das Fontinhas" && pl.ftid === "0xd23c1b2:0x4f1e2d3c" && Math.abs(pl.lat - 40.3962) < 1e-9, `③ link rosszul olvasva: ${JSON.stringify(pl)}`);
expect(parsePlaceLink("https://www.google.com/maps/search/x") === null, "③ keresés-link helynek olvasva");

const hit = placeOfRow(row({}), "PT", [{ href, label: "Casa das Fontinhas" }]);
expect(hit?.card.key === "0xd23c1b2:0x4f1e2d3c" && hit.card.href === href, "④ a sor helyén álló hely nem lett kártya");
const far = href.replace("!3d40.3962!4d-7.6405", "!3d40.55!4d-7.6405");
expect(placeOfRow(row({}), "PT", [{ href: far, label: "Casa das Fontinhas" }]) === null, "④ 17 km-re álló névrokon kártya lett");
expect(placeOfRow(row({}), "PT", [{ href, label: "Restaurante O Pastor" }]) === null, "④ szomszéd más névvel kártya lett");
expect(placeOfRow(row({}), "PT", [{ href: href.replace("!1s0xd23c1b2:0x4f1e2d3c", ""), label: "Casa das Fontinhas" }]) === null, "④ ftid nélküli link kártya lett");

const now = new Date("2026-12-17T00:00:00Z");
expect(rowDue({}, "1", now) && !rowDue({ "1": "2026-12-10T00:00:00Z" }, "1", now) && rowDue({ "1": "2026-10-01T00:00:00Z" }, "1", now), "⑤ esedékesség rossz");

const ledger = placeRegisterIds([
  JSON.stringify({ id: "162084", found: "Moinho a vista", ftid: "0xD107B003572EA33:0x23ca66491e685cf" }),
  JSON.stringify({ id: "1", why: "nincs Maps-hely a sor helyén" }),
  "nem json",
  JSON.stringify({ id: "162084", ftid: "0xd107b003572ea33:0x23ca66491e685cf" }),
]);
expect(ledger.size === 1 && ledger.get("0xd107b003572ea33:0x23ca66491e685cf")?.join() === "162084", `⑥ napló rosszul olvasva: ${JSON.stringify([...ledger])}`);
expect(leadPlaceFtid({ sourceRefs: { magellan: "0xD107B003572EA33:0x23ca66491e685cf" } }) === "0xd107b003572ea33:0x23ca66491e685cf", "⑥ a lead ftid-je nem jött");
expect(leadPlaceFtid({ sourceRefs: { osm: "node/1" } }) === null && leadPlaceFtid({}) === null && leadPlaceFtid({ sourceRefs: { magellan: "ChIJxyz" } }) === null, "⑥ nem-Maps forrás ftid-nek olvasva");

if (fails.length) { console.log(`⛔ ${fails.length} hiba:\n  ` + fails.join("\n  ")); process.exit(1); }
console.log("✅ regiszter-sor → Maps-hely: kis szállás, magánszemély gazda, link, azonosság, esedékesség, azonosítós kötés");
