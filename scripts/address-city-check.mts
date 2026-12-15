// gate-runner: land-blocking — felületi szöveg: a vendég által olvasott cím nem duplázza a települést
// THE GUEST-FACING ADDRESS NAMES ITS TOWN ONCE (GR 12-15, reviewer: „Mindkét mockon duplázott cím”).
//
// addressWithCity (src/engine/displayAddress.ts) prepends the town to an address that does not name it. A Greek
// address names the town ABBREVIATED („Αγ. Μαρίνα 730 14” for „Αγία Μαρίνα”), so the plain substring test missed it
// and the mock printed „Αγία Μαρίνα, Αγ. Μαρίνα 730 14”. The general rule: the town's words are matched as a word run
// with the country lexicon's placeNameAbbreviations, the other script (asciiFold) and an inflected last word. Pure,
// no DB, no browser, ~1 s.
//
//   npx tsx scripts/address-city-check.mts
import { addressWithCity } from "../src/engine/displayAddress.js";

let failed = 0;
function check(label: string, ok: boolean, got?: string): void {
  console.log(`${ok ? "✓" : "✗"} ${label}${ok ? "" : `  → ${got}`}`);
  if (!ok) failed++;
}
const same = (address: string, city: string | undefined, country: string | undefined, label: string): void => {
  const got = addressWithCity(address, city, country);
  check(`${label}: „${address}” + „${city}” változatlan`, got === address, got);
};
const prepended = (address: string, city: string, country: string | undefined, label: string): void => {
  const got = addressWithCity(address, city, country);
  check(`${label}: „${address}” + „${city}” → a település elé kerül`, got === `${city}, ${address.trim()}`, got);
};

// ① GR: the abbreviated town is the town — never repeated
same(" Αγ. Μαρίνα 730 14", "Αγία Μαρίνα", "GR", "GR rövidítés");
same("Αγ. Γαλήνη 740 56", "Αγία Γαλήνη", "GR", "GR rövidítés");
same("Αγ. Νικόλαος 721 00", "Άγιος Νικόλαος", "GR", "GR rövidítés");
same("Άγ. Νικόλαος 721 00", "Άγιος Νικόλαος", "GR", "GR rövidítés ékezettel");
same("Οδός Κονδυλάκη 5, Αγ.Μαρίνα 730 14", "Αγία Μαρίνα", "GR", "GR rövidítés szóköz nélkül");
same("ΑΓ. ΜΑΡΙΝΑ 730 14", "Αγία Μαρίνα", "GR", "GR nagybetűs");
same("Ν. Μαρμαράς 630 81", "Νέος Μαρμαράς", "GR", "GR Ν. = Νέος");
same("Κ. Γούβες 700 14", "Κάτω Γούβες", "GR", "GR Κ. = Κάτω");
same("Ag. Marina 730 14", "Αγία Μαρίνα", "GR", "GR latin rövidítés");
same("Agia Galini 740 56", "Αγία Γαλήνη", "GR", "GR latin átírás");
same("Αγία Μαρίνα 730 14", "Αγ. Μαρίνα", "GR", "GR a település rövidített");
same("Αγ. Μαρίνα 730 14", "Αγία Μαρίνα", undefined, "ország nélkül (minden szótár)");
// ② a different town, or only half of it, is no match — the town goes in front
prepended("Κονδυλάκη 12, 731 00", "Χανιά", "GR", "GR kontroll");
prepended("Αγ. Γεώργιος 730 14", "Αγία Μαρίνα", "GR", "GR más szent");
prepended("Μαρίνας 5, 721 00", "Άγιος Νικόλαος", "GR", "GR részleges egyezés");
// ③ HU: unchanged behaviour
same("Balatonfenyves, Fenyvesi u. 3a", "Balatonfenyves", "HU", "HU");
same("8646 BALATONFENYVES Fenyvesi u. 3a", "Balatonfenyves", "HU", "HU nagybetűs");
same("Újudvaron, külterület", "Újudvar", "HU", "HU ragozott");
prepended("külterület (hrsz. 1269)", "Újudvar", "HU", "HU kontroll");
prepended("Fő u. 1", "Szentendre", "HU", "HU kontroll");
same("Fő u. 1", undefined, "HU", "HU település nélkül");

console.log(failed ? `\n✗ address-city-check: ${failed} hiba` : "\n✓ address-city-check: minden eset zöld");
process.exit(failed ? 1 : 0);
