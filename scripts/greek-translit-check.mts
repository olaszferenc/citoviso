// gate-scope: no-docs — kód-kapu: a kód-zárlata nem olvas MEMORY.md-t és _planning/-t
//
// GÖRÖG ÁTÍRÁS (ELOT 743) — a GR alap 3. lépése (brief gr-inditas/A-gorog-alap, 2026-12-13).
//
// MIT MÉR (bukik, ha bármelyik nem teljesül):
//   ① transliterate(): az ELOT 743 kettősbetűi (ου, αυ/ευ/ηυ v/f szerint, μπ/ντ/γκ szó elején és belül,
//      γγ/γξ/γχ), a tremás betű megtöri a kettősbetűt (Λαϊκό → Laiko), az ékezet lemarad.
//   ② a latin és a cirill szöveg bájtra a régi (HU/HR/BG slug nem változhat).
//   ③ a postafiók-név (mailboxLocalPart) tisztán átírt görög nevet ad (maria.papadopoulou), a HR/BG bájtra a régi.
//   ④ az ASCII-összevetések nem dobják el a görög betűket: bookingSlug, asciiFold; foldGreek ς → σ.
//
// Usage: npx tsx scripts/greek-translit-check.mts

import { asciiFold, foldGreek, transliterate } from "../src/text/translit.js";
import { mailboxLocalPart } from "../src/outreach/countryMailbox.js";
import { bookingSlug } from "../src/scraper/portalPresence.js";

let failed = 0;
function check(label: string, got: unknown, want: unknown): void {
  const ok = got === want;
  if (!ok) failed++;
  console.log(`${ok ? "✓" : "✗"} ${label}${ok ? "" : ` — kapott ${JSON.stringify(got)}, várt ${JSON.stringify(want)}`}`);
}

// ① ELOT 743
const elot: ReadonlyArray<readonly [string, string]> = [
  ["Μαρία Παπαδοπούλου", "Maria Papadopoulou"],
  ["Ελένη Γεωργίου", "Eleni Georgiou"],
  ["Αύρα", "Avra"],
  ["Ευάγγελος", "Evangelos"],
  ["Ευτυχία", "Eftychia"],
  ["Ναύπλιο", "Nafplio"],
  ["Παύλος", "Pavlos"],
  ["Λαϊκό", "Laiko"],
  ["Μπαλάσκας", "Balaskas"],
  ["Αμπέλι", "Ampeli"],
  ["Ντίνος", "Dinos"],
  ["Πέντε", "Pente"],
  ["Γκιώνα", "Giona"],
  ["Αγγελική", "Angeliki"],
  ["Σφίγξ", "Sfinx"],
  ["Θεσσαλονίκη", "Thessaloniki"],
  ["Χανιά", "Chania"],
  ["Ψαρά", "Psara"],
  ["Ενοικιαζόμενα Δωμάτια Ζωή", "Enoikiazomena Domatia Zoi"],
];
for (const [src, want] of elot) check(`ELOT 743: ${src}`, transliterate(src), want);

// ② Latin / Cyrillic unchanged
check("latin változatlan (HU)", transliterate("Kék Madár Vendégház"), "Kék Madár Vendégház");
check("latin változatlan (HR)", transliterate("Vila Kovačić"), "Vila Kovačić");
check("cirill a régi (BG)", transliterate("Къща Мария"), "Kashta Mariya");

// ③ mailbox
check("postafiók: görög", mailboxLocalPart("Μαρία Παπαδοπούλου"), "maria.papadopoulou");
check("postafiók: görög 2", mailboxLocalPart("Κατερίνα Νικολάου"), "katerina.nikolaou");
check("postafiók: HR bájtra a régi", mailboxLocalPart("Ana Kovačić"), "ana.kovacic");
check("postafiók: BG bájtra a régi", mailboxLocalPart("Мария Иванова"), "maria.ivanova");

// ④ ASCII comparisons keep the Greek letters
check("bookingSlug: görög név", bookingSlug("Βίλα Ελένη Χανιά"), "vila-eleni-chania");
check("bookingSlug: HU bájtra a régi", bookingSlug("Kék Madár Vendégház"), "kek-madar-vendeghaz");
check("asciiFold: görög", asciiFold("ΠΑΠΑΔΟΠΟΥΛΟΥ ΜΑΡΙΑ"), "papadopoulou maria");
check("asciiFold: latin = a régi fold", asciiFold("Árvíztűrő"), "arvizturo");
check("foldGreek: ς → σ, ékezet le", foldGreek("Σπίτι Γιώργος"), "σπιτι γιωργοσ");

console.log(failed ? `\n✗ ${failed} hiba` : "\n✓ minden görög átírás-ellenőrzés zöld");
process.exit(failed ? 1 : 0);
