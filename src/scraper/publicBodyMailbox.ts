// A TOWN HALL'S / STATE OFFICE'S MAILBOX IS NEVER A LODGING'S CONTACT (coordinator 2026-12-02,
// after the quality colleague's report: the lead „Kocsér” stood on the owner's approval page with
// jegyzo@kocser.hu — the town clerk — as its only contact; a curator had typed it in on 11-25).
//
// Measured on prod the same day (read only): ~230 active HU leads carry an office mailbox —
// hivatal@, titkarsag@<town>.hu, polgarmester@, jegyzo@, onkormanyzat@, pmhivatal@, varoshaza@,
// *.gov.hu, police.hu —, HR ones grad@dubrovnik.hr, opcina@zupa-dubrovacka.hr, info@<town>.hr.
//
// What counts (per country, DATA in the lexicon, every country's patterns applied to every address —
// a Croatian office word is no lodging's mailbox under .hu either):
//   ① the local part names an office (lexicon `publicBodyMailLocalRegex`: jegyzo, polgarmester,
//     hivatal …; opcina, grad, nacelnik …) — on any domain, a village mayor's gmail included;
//   ② the domain is a state's or a municipality's (lexicon `publicBodyMailDomainRegex`: gov.hu,
//     police.hu, *onkormanyzat*, opcina-*.hr, grad-*.hr …; and *.gov / *.gov.<cc> everywhere);
//   ③ the domain IS a settlement's name under that country's ccTLD (kocser.hu, harkany.hu,
//     mail.totkomlos.hu, dubrovnik.hr — the settlement gazetteer decides) — the town's own domain;
//     the mailbox on it is the town's office (titkarsag@, info@, a clerk's name) …
//     … UNLESS the mailbox names a lodging: kulcsoshaz@morahalom.hu, zarandokszallas@fajsz.hu,
//     camping-trsteno@trsteno.hr (lexicon `lodgingMailboxWords`), or carries a distinctive word of
//     the lead's own name (deakkuria@kehidakustany.hu for „Deák-kúria”). A town CAN run a hostel
//     (the 2026-11-29 reason this was left out of foreignMailbox.ts): then the hostel's own mailbox
//     is its contact, the town clerk's is not.
// This supersedes the 2026-11-29 exemption of `onkormanyzat@…` (foreign-mailbox-check fixture
// onkormanyzat@fuzer.hu): that is the office's mailbox, ① above.
import { allCountryLexicons, foldWord, lexList, lexString } from "../countryLexicon.js";
import { placeKey, settlementByKey } from "./settlementGazetteer.js";

/** State bodies everywhere: *.gov and *.gov.<cc>. */
const GOV_DOMAIN_RE = /(^|\.)gov(\.[a-z]{2})?$/;

interface Patterns {
  readonly local: readonly RegExp[];
  readonly domain: readonly RegExp[];
  readonly lodgingWords: readonly string[];
  /** ccTLD → ISO-2 of the countries that have a lexicon. */
  readonly tldCountry: ReadonlyMap<string, string>;
}

let patterns: Patterns | null = null;
function compiled(): Patterns {
  if (patterns) return patterns;
  const local: RegExp[] = [];
  const domain: RegExp[] = [];
  const words = new Set<string>();
  const tldCountry = new Map<string, string>();
  for (const l of allCountryLexicons()) {
    const lr = lexString(l.iso2, "publicBodyMailLocalRegex");
    const dr = lexString(l.iso2, "publicBodyMailDomainRegex");
    if (lr) local.push(new RegExp(lr, "i"));
    if (dr) domain.push(new RegExp(dr, "i"));
    for (const w of lexList(l.iso2, "lodgingMailboxWords")) words.add(foldWord(w));
    tldCountry.set(l.iso2.toLowerCase(), l.iso2);
  }
  patterns = { local, domain, lodgingWords: [...words], tldCountry };
  return patterns;
}

/** The settlement a domain belongs to (kocser.hu, mail.totkomlos.hu → its name), or null. */
export function settlementOfDomain(domain: string): string | null {
  const labels = domain.toLowerCase().split(".").filter(Boolean);
  if (labels.length < 2) return null;
  const cc = compiled().tldCountry.get(labels[labels.length - 1]!);
  if (!cc) return null;
  const k = placeKey(labels[labels.length - 2]!);
  // Four letters at least: a two- or three-letter label is an abbreviation more often than a town.
  if (k.length < 4) return null;
  return settlementByKey(cc, k)?.name ?? null;
}

/** Does the local part name a lodging — a lodging word, or a distinctive word of the lead's name? */
function namesLodging(localPart: string, leadName: string | null | undefined, domainKey: string): boolean {
  const lp = placeKey(localPart);
  if (compiled().lodgingWords.some((w) => w.length >= 4 && lp.includes(placeKey(w)))) return true;
  if (!leadName) return false;
  // A word of the lead's name that is not the town itself ("Meggyes Vendégház" ← meggyes@nyirmeggyes.hu
  // is the village's mailbox, not the house's).
  const words = foldWord(leadName).split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !domainKey.includes(w));
  if (words.some((w) => lp.includes(w))) return true;
  // A two-word name written together: „Deák-kúria” → deakkuria@.
  const joined = placeKey(leadName);
  return joined.length >= 6 && !domainKey.includes(joined) && lp.includes(joined);
}

/**
 * Why this address is a municipality's or a state office's mailbox (Hungarian, operator-facing), or
 * null. Pure. `lead.name` lets a lodging run by a town keep its own mailbox on the town's domain.
 */
export function publicBodyMailboxReason(
  email: string | null | undefined,
  lead?: { readonly name?: string | null },
): string | null {
  const e = (email ?? "").trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at <= 0) return null;
  const localPart = e.slice(0, at).replace(/^[^a-z0-9]+/, "");
  const domain = e.slice(at + 1).replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
  const p = compiled();
  const lpFolded = foldWord(localPart);
  if (p.local.some((re) => re.test(lpFolded))) {
    return `a(z) ${e} egy önkormányzat vagy hivatal postafiókja (jegyző, polgármester, hivatal), nem a szállásé`;
  }
  if (GOV_DOMAIN_RE.test(domain) || p.domain.some((re) => re.test(domain))) {
    return `a(z) ${e} állami vagy önkormányzati domainen van (${domain}), nem a szállás saját postafiókja`;
  }
  const town = settlementOfDomain(domain);
  if (town && !namesLodging(localPart, lead?.name, placeKey(domain))) {
    return `a(z) ${e} ${town} település saját domainjén van (${domain}): a hivatal postafiókja, nem a szállásé`;
  }
  return null;
}
