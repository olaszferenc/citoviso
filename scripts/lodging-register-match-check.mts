// ŐR: a szállás-regiszter névkötése (src/scraper/lodgingRegister.ts — PT: RNAL). Hermetikus: kitalált sorokon méri.
//
//   ① a regiszter helységneve nem veheti ki a név egyetlen szavát: „Monte das Alpenduradas” (helység: Alpenduradas)
//      köt a Zambujeira do Mar-i leadhez (élesen 12-18: 133 / 2052 kötetlen lead így maradt ki);
//   ② csak hétköznapi szavakból álló név („Casa D'Oliveira”) a TELJES nevével köt — REGISTER_WHOLE_NAME_KM-en belül,
//      azon túl nem; egyetlen szó („Casa”) teljes-név kulcsot nem ad;
//   ③ a lead oldalán a település szavai soha nem kulcs: „Villa in Melides” nem köt a „Monte da Matinha-Melides”
//      adatlaphoz, „Vila nova de Milfontes” nem köt az „AL Vila Nova de Milfontes” adatlaphoz (vak minta 12-18: 2/20 rossz);
//   ④ a bizonyítás (recordProvesLead) ugyanezekkel a kulcsokkal megy, és a település továbbra is kell.
//
//   npx tsx scripts/lodging-register-match-check.mts
import { indexRows, leadNameKeys, matchRegisterRows, recordProvesLead, registerNameKeys, REGISTER_WHOLE_NAME_KM, type LodgingRegisterAdapter, type RegisterLead, type RegisterRecord, type RegisterRow } from "../src/scraper/lodgingRegister.js";
import { pageReadLeadIds, pageRegisterIds } from "../src/scraper/registerPlaces.js";

const fails: string[] = [];
const expect = (ok: boolean, msg: string): void => {
  if (!ok) fails.push(msg);
};

const row = (id: string, name: string, locality: string, municipality: string, lat: number, lon: number): RegisterRow => ({
  id, name, lat, lon, address: "", postcode: "", locality, parish: "", municipality, region: "", modality: "", guests: null,
});
// ~0.0009° latitude ≈ 0.1 km
const rows: RegisterRow[] = [
  row("1", "MONTE DAS ALPENDURADAS", "Alpenduradas", "Odemira", 37.5, -8.79),
  row("2", "Casa D' Oliveira", "Sete", "Castro Verde", 37.7, -8.1),
  row("3", "Casa D' Oliveira", "Sete", "Castro Verde", 37.71, -8.1), // ~1.1 km north: beyond the whole-name radius
  row("4", "MONTE DA MATINHA-MELIDES", "Monte da Matinha", "Grândola", 38.15, -8.73),
  row("5", "AL Vila Nova de Milfontes", "Vila Nova de Milfontes", "Odemira", 37.72, -8.78),
  row("6", "Casa", "Beja", "Beja", 38.01, -7.86),
];
const reg = { idsInText: () => [] } as unknown as LodgingRegisterAdapter;
const byId = new Map(rows.map((r) => [r.id, r]));
const byName = indexRows(rows);
const ties = (lead: RegisterLead): string[] => matchRegisterRows(lead, reg, byId, byName).map((c) => c.row.id);
const lead = (name: string, city: string, lat: number, lon: number): RegisterLead => ({ name, city, lat, lon });

// ①
expect(ties(lead("Monte Das Alpenduradas", "Zambujeira do Mar", 37.5002, -8.79)).includes("1"), "① a helységnevű adatlap nem köt (Alpenduradas)");
// ②
const near = ties(lead("Casa D'Oliveira", "Sete", 37.7005, -8.1));
expect(near.includes("2"), "② a teljes név ≤ 0,3 km-en nem köt (Casa D'Oliveira)");
expect(!near.includes("3"), `② a teljes név ${REGISTER_WHOLE_NAME_KM} km-en túl is köt`);
expect(!registerNameKeys("Casa", "Beja").some((k) => k.startsWith("=")), "② egy szóból teljes-név kulcs lett („Casa”)");
expect(!ties(lead("Casa", "Beja", 38.01, -7.86)).includes("6"), "② a puszta „Casa” köt");
// ③
expect(!ties(lead("Villa in Melides", "Melides", 38.1505, -8.73)).includes("4"), "③ a település nevű lead a település nevű adatlaphoz köt (Melides)");
expect(!ties(lead("Vila nova de Milfontes", "Vila Nova de Milfontes", 37.7205, -8.78)).includes("5"), "③ a település nevű lead a település nevű adatlaphoz köt (Milfontes)");
expect(!leadNameKeys("Villa in Melides", "Melides").includes("melides"), "③ a lead kulcsa a település neve");
// ④
const rec = (name: string, locality: string, municipality: string): RegisterRecord => ({
  id: "9", url: "", found: true, name, address: "", postcode: "", locality, parish: "", municipality, modality: "", guests: null, holders: [],
});
expect(recordProvesLead(rec("Casa D' Oliveira", "Sete", "Castro Verde"), lead("Casa D'Oliveira", "Sete", 37.7, -8.1)) === "name_town", "④ a teljes név + település nem bizonyít");
expect(recordProvesLead(rec("Casa D' Oliveira", "Sete", "Castro Verde"), lead("Casa D'Oliveira", "Beja", 37.7, -8.1)) === null, "④ más településen is bizonyít");
expect(recordProvesLead(rec("Casa d´Abela", "Abela", "Santiago do Cacém"), lead("Casa d´Abela", "Santiago do Cacém", 38, -8.6)) === "name_town", "④ a helységnevű adatlap nem bizonyít (Abela)");

// ⑤ the register step's own Booking reads (reg-pages, 12-18): only an identity-checked page's ids tie; every read lead is seen
const pageLines = [
  JSON.stringify({ id: "a", ok: true, registerIds: ["12345/AL", "12345/AL"] }),
  JSON.stringify({ id: "b", ok: false, registerIds: ["999/AL"] }),
  JSON.stringify({ id: "c", ok: true, registerIds: [] }),
  "not json",
];
const pageIds = pageRegisterIds(pageLines);
expect(pageIds.get("a")?.join(",") === "12345/AL" && !pageIds.has("b") && !pageIds.has("c") && pageReadLeadIds(pageLines).size === 3,
  "⑤ a nem azonosság-ellenőrzött Booking-oldal azonosítója is köt, vagy az olvasott lead nem „látott”");

if (fails.length) {
  console.log(`⛔ ${fails.length} hiba:\n  ` + fails.join("\n  "));
  process.exit(1);
}
console.log("✅ szállás-regiszter névkötés: helységnév, teljes név, a lead települése nem kulcs, bizonyítás");
