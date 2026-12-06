// FELADÓNÉV-JAVASLAT ÚJ ORSZÁGHOZ (ADR-0521, tulaj 2026-11-30: „új ország felvételénél ez ne forduljon
// legközelebb elő”). A new country's editor opens with a sender name PRE-FILLED in the country's language:
// a common given name + family name of that language, in its own script and gendered form (a female
// persona, like the six names live since 11-30). It is a suggestion — the operator overwrites it; the
// country cannot be saved without a name (countryRules.ts). Names are data, not translated text (Bábel has
// nothing to translate here, and no translation API is called).
//
// The six countries live on 2026-11-30 keep their names (migration 0166) — the bank starts with them, so a
// re-created row suggests the same person.

/** Per language: given names and family names (female form where the language inflects it). */
const BANK: Readonly<Record<string, { readonly given: readonly string[]; readonly family: readonly string[] }>> = {
  // Owner 2026-12-06 („Minden ország saját személynév-specifikus feladóként szerepel”): HU too — family name first.
  hu: { given: ["Anna", "Katalin", "Zsófia", "Réka", "Judit"], family: ["Nagy", "Kovács", "Tóth", "Szabó", "Horváth"] },
  hr: { given: ["Ana", "Marija", "Ivana"], family: ["Kovačić", "Horvat", "Babić"] },
  bg: { given: ["Мария", "Елена", "Десислава"], family: ["Иванова", "Петрова", "Георгиева"] },
  es: { given: ["Lucía", "María", "Carmen"], family: ["Martínez", "García", "López"] },
  fr: { given: ["Camille", "Julie", "Claire"], family: ["Laurent", "Martin", "Bernard"] },
  it: { given: ["Giulia", "Francesca", "Chiara"], family: ["Rossi", "Russo", "Ferrari"] },
  pt: { given: ["Ana", "Maria", "Inês"], family: ["Ferreira", "Silva", "Santos"] },
  de: { given: ["Anna", "Julia", "Katharina"], family: ["Müller", "Schmidt", "Weber"] },
  en: { given: ["Emma", "Sarah", "Laura"], family: ["Smith", "Taylor", "Brown"] },
  nl: { given: ["Anna", "Sanne", "Lotte"], family: ["de Vries", "Jansen", "Bakker"] },
  pl: { given: ["Anna", "Katarzyna", "Magdalena"], family: ["Nowak", "Kowalska", "Wiśniewska"] },
  cs: { given: ["Jana", "Petra", "Lucie"], family: ["Nováková", "Svobodová", "Dvořáková"] },
  sk: { given: ["Jana", "Zuzana", "Mária"], family: ["Nováková", "Horváthová", "Kováčová"] },
  sl: { given: ["Maja", "Ana", "Nina"], family: ["Novak", "Horvat", "Krajnc"] },
  ro: { given: ["Maria", "Elena", "Ioana"], family: ["Popescu", "Ionescu", "Popa"] },
  sr: { given: ["Јелена", "Марија", "Ана"], family: ["Јовановић", "Петровић", "Николић"] },
  bs: { given: ["Amra", "Lejla", "Ajla"], family: ["Hodžić", "Hadžić", "Delić"] },
  mk: { given: ["Марија", "Елена", "Ана"], family: ["Стојановска", "Николовска", "Петровска"] },
  sq: { given: ["Ana", "Elira", "Arta"], family: ["Hoxha", "Shehu", "Krasniqi"] },
  el: { given: ["Μαρία", "Ελένη", "Κατερίνα"], family: ["Παπαδοπούλου", "Γεωργίου", "Νικολάου"] },
  tr: { given: ["Ayşe", "Elif", "Zeynep"], family: ["Yılmaz", "Kaya", "Demir"] },
  sv: { given: ["Anna", "Maria", "Emma"], family: ["Andersson", "Johansson", "Karlsson"] },
  da: { given: ["Anne", "Mette", "Sofie"], family: ["Jensen", "Nielsen", "Hansen"] },
  nb: { given: ["Anne", "Ingrid", "Kari"], family: ["Hansen", "Johansen", "Olsen"] },
  no: { given: ["Anne", "Ingrid", "Kari"], family: ["Hansen", "Johansen", "Olsen"] },
  fi: { given: ["Anna", "Maria", "Laura"], family: ["Korhonen", "Virtanen", "Mäkinen"] },
  et: { given: ["Anna", "Kristiina", "Mari"], family: ["Tamm", "Saar", "Sepp"] },
  lv: { given: ["Anna", "Kristīne", "Laura"], family: ["Bērziņa", "Kalniņa", "Ozola"] },
  lt: { given: ["Ona", "Rūta", "Jurgita"], family: ["Kazlauskienė", "Jankauskienė", "Petrauskienė"] },
  uk: { given: ["Олена", "Наталія", "Оксана"], family: ["Шевченко", "Коваленко", "Бондаренко"] },
  ru: { given: ["Анна", "Елена", "Мария"], family: ["Иванова", "Смирнова", "Кузнецова"] },
  ga: { given: ["Aoife", "Siobhán", "Niamh"], family: ["Murphy", "Kelly", "O'Brien"] },
  mt: { given: ["Maria", "Rita", "Anna"], family: ["Borg", "Camilleri", "Vella"] },
  is: { given: ["Guðrún", "Anna", "Sigríður"], family: ["Jónsdóttir", "Sigurðardóttir", "Guðmundsdóttir"] },
  lb: { given: ["Anne", "Claudine", "Sandra"], family: ["Schmit", "Muller", "Weber"] },
  ca: { given: ["Laia", "Marta", "Núria"], family: ["Puig", "Vila", "Soler"] },
};

/** The six names live on 2026-11-30 (0166) — a re-created row suggests the same person. */
const LIVE: Readonly<Record<string, string>> = {
  HR: "Ana Kovačić",
  BG: "Мария Иванова",
  ES: "Lucía Martínez",
  FR: "Camille Laurent",
  IT: "Giulia Rossi",
  PT: "Ana Ferreira",
};

/** Languages whose names are written family name first. */
const FAMILY_FIRST: ReadonlySet<string> = new Set(["hu"]);

/** Deterministic per country: the same ISO always gets the same suggestion. */
function pick<T>(list: readonly T[], seed: string, salt: number): T {
  let h = salt;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return list[h % list.length]!;
}

/**
 * The suggested sender of a NEW country `iso` whose language is `lang`; "" = no name of that language in
 * the bank (the operator types one — the save asks for it). HU too (owner 2026-12-06): every country signs with
 * a person of its own, never the owner's name.
 */
export function suggestSenderName(iso: string, lang: string): string {
  const cc = iso.trim().toUpperCase();
  if (LIVE[cc]) return LIVE[cc]!;
  const l = lang.trim().toLowerCase();
  const b = BANK[l];
  if (!b) return "";
  const given = pick(b.given, cc, 7);
  const family = pick(b.family, cc, 13);
  // Hungarian name order: family name first.
  return FAMILY_FIRST.has(l) ? `${family} ${given}` : `${given} ${family}`;
}

/** The languages the bank can suggest a name in (the guard reads it). */
export const SENDER_BANK_LANGS: readonly string[] = Object.keys(BANK);
