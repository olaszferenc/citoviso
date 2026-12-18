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
//   ④ (coordinator 2026-12-02, second report: igarphiv@gmail.com, nemesbuk8371@gmail.com,
//     varvolgy@t-online.hu on lodging leads, typed in by a curator) the town's mailbox at a FREE or ISP
//     provider (gmail, freemail, t-online, net.hr … — the countries' `freemailLabels`): the local part
//     is a settlement's name and nothing else but
//       · an office abbreviation (lexicon `publicBodyMailAbbrevs`: phiv, pmh, onk, ph …; opcina, opc …)
//         → the office's, wherever the lead is (csehionk@, phbenk@, ecsed.ph@);
//       · a postcode (the country's `chainPostcodeRegex`) or nothing → the office's when that town is
//         the lead's OWN place (its city, or its pin within OWN_PLACE_KM) — nemesbuk8371@ on a lead in
//         Nemesbük, varvolgy@ in Várvölgy; a namesake far away is a person (davor1304@, kokeny1949@,
//         egyed66@ — measured: every "far" hit without an abbreviation was a first name or surname).
//     A town-named private mailbox of a real guesthouse is held with them: doubtful = not mailed.
//   ⑤ the address is published on a settlement's OWN website — home or contact page (data file
//     src/countryLexicon/townOfficeMailboxes/<iso2>.json, scripts/town-office-mailboxes-build.mts) —
//     unless it names a lodging (as ③): igarphiv@gmail.com stands on igar.hu beside hivatal@igar.hu.
// This supersedes the 2026-11-29 exemption of `onkormanyzat@…` (foreign-mailbox-check fixture
// onkormanyzat@fuzer.hu): that is the office's mailbox, ① above.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { allCountryLexicons, foldWord, lexList, lexString } from "../countryLexicon.js";
import { FREEMAIL } from "./contactLedger.js";
import { nearestKm, placeKey, settlementByKey, type Settlement } from "./settlementGazetteer.js";

/** ④ The town is the lead's own place when its pin lies this close (a city typo, a hamlet's pin). */
export const OWN_PLACE_KM = 10;

/** What the rules know of the lead the address belongs to — every field optional. */
export interface MailboxLead {
  readonly name?: string | null;
  readonly city?: string | null;
  readonly country?: string | null;
  readonly lat?: number | null;
  readonly lng?: number | null;
  /** The lead's stored website: an address read off a bot wall's URL is no contact (foreignMailboxReason). */
  readonly website?: string | null;
}

/** State bodies everywhere: *.gov and *.gov.<cc>. */
const GOV_DOMAIN_RE = /(^|\.)gov(\.[a-z]{2})?$/;

interface Patterns {
  readonly local: readonly RegExp[];
  readonly domain: readonly RegExp[];
  /** A public institution's domain: national park, museum, university, school, church (lexicon `institutionMailDomainRegex`). */
  readonly institution: readonly RegExp[];
  /** A public figure's or a political body's domain: a politician's own, a party's, parliament (lexicon
   *  `publicFigureMailDomainRegex`) — 12-12: orbanviktor@orbanviktor.hu on „Orbán Apartman” (Kővágóörs) by its name. */
  readonly figure: readonly RegExp[];
  readonly lodgingWords: readonly string[];
  /** ccTLD → ISO-2 of the countries that have a lexicon. */
  readonly tldCountry: ReadonlyMap<string, string>;
  /** ④ office abbreviations (folded), longest first. */
  readonly abbrevs: readonly string[];
  /** ④ a whole digit run that is a postcode of that country. */
  readonly postcode: ReadonlyMap<string, RegExp>;
  /** ⑤ address → the settlement whose own website publishes it. */
  readonly townSiteMail: ReadonlyMap<string, string>;
}

const TOWN_MAIL_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "countryLexicon", "townOfficeMailboxes");

let patterns: Patterns | null = null;
function compiled(): Patterns {
  if (patterns) return patterns;
  const local: RegExp[] = [];
  const domain: RegExp[] = [];
  const institution: RegExp[] = [];
  const figure: RegExp[] = [];
  const words = new Set<string>();
  const tldCountry = new Map<string, string>();
  const abbrevs = new Set<string>();
  const postcode = new Map<string, RegExp>();
  const townSiteMail = new Map<string, string>();
  for (const l of allCountryLexicons()) {
    for (const a of lexList(l.iso2, "publicBodyMailAbbrevs")) abbrevs.add(placeKey(a));
    const pc = lexString(l.iso2, "chainPostcodeRegex");
    if (pc) postcode.set(l.iso2, new RegExp(`^(?:${pc})$`));
    const file = join(TOWN_MAIL_DIR, `${l.iso2.toLowerCase()}.json`);
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, "utf8")) as { iso2: string; mailboxes: Record<string, string> };
      if (raw.iso2 !== l.iso2) throw new Error(`[publicBodyMailbox] ${file}: iso2 "${raw.iso2}" ≠ ${l.iso2}`);
      for (const [e, town] of Object.entries(raw.mailboxes)) if (!townSiteMail.has(e)) townSiteMail.set(e, town);
    }
    const lr = lexString(l.iso2, "publicBodyMailLocalRegex");
    const dr = lexString(l.iso2, "publicBodyMailDomainRegex");
    if (lr) local.push(new RegExp(lr, "i"));
    if (dr) domain.push(new RegExp(dr, "i"));
    const ir = lexString(l.iso2, "institutionMailDomainRegex");
    if (ir) institution.push(new RegExp(ir, "i"));
    const fr = lexString(l.iso2, "publicFigureMailDomainRegex");
    if (fr) figure.push(new RegExp(fr, "i"));
    for (const w of lexList(l.iso2, "lodgingMailboxWords")) words.add(foldWord(w));
    tldCountry.set(l.iso2.toLowerCase(), l.iso2);
  }
  patterns = {
    local,
    domain,
    institution,
    figure,
    lodgingWords: [...words],
    tldCountry,
    abbrevs: [...abbrevs].filter(Boolean).sort((a, b) => b.length - a.length),
    postcode,
    townSiteMail,
  };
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

/**
 * What kind of public body owns this mail domain — a state's (*.gov, gov.hu …), a municipality's
 * (lexicon `publicBodyMailDomainRegex`), an office's mail server (ph.pecs.hu) or a settlement's own
 * domain (szekesfehervar.hu), or a public institution's (bfnp.hu, a museum, a school) — as a short Hungarian locative („… domainjén”), or null. Unlike publicBodyMailboxReason it
 * does not look at the local part: a lodging-named mailbox on such a domain (sosto@szekesfehervar.hu,
 * kulcsoshaz@morahalom.hu) is still on the body's domain, and its name proves nothing (contactEvidence.ts,
 * publicDomainHold — coordinator 2026-12-04).
 */
export function publicBodyDomainOf(domain: string | null | undefined): string | null {
  const d = (domain ?? "").trim().toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
  if (!d.includes(".")) return null;
  if (GOV_DOMAIN_RE.test(d) || compiled().domain.some((re) => re.test(d))) return "állami vagy önkormányzati domainen";
  if (officeSubdomainLabel(d)) return "hivatali levelezőszerveren";
  // A public figure's / a political body's domain: never a lodging's, whatever name it shares (no lodging-word escape).
  if (compiled().figure.some((re) => re.test(d))) return "közéleti személy vagy politikai szervezet domainjén";
  // A public institution's (coordinator 2026-12-04: tavasbarlang@bfnp.hu — the Bükk National Park's — on
  // „Tapolcai Barlang Apartman”, through the „barlang” name match): national parks, museums, universities,
  // schools, church bodies. Every country's patterns on every address.
  // A lodging's own domain that merely borrows the word (museumhotel.hu, uni-hotel.hu, budapestmuseumcentral…
  // hotel names; measured on prod 12-04) is not the institution's: its registrable label carries no lodging word.
  const reg = placeKey(d.split(".").slice(-2)[0] ?? "");
  const lodgingLabel = compiled().lodgingWords.some((w) => w.length >= 4 && reg.includes(placeKey(w)));
  if (!lodgingLabel && compiled().institution.some((re) => re.test(d))) return "közintézmény (nemzeti park, múzeum, oktatási vagy egyházi intézmény) domainjén";
  const town = settlementOfDomain(d);
  if (town) return `${town} település saját domainjén`;
  return null;
}

/** Does a domain label carry a lodging word of any country (hotelsalgarve → „hotel”)? Words shorter than 4 letters never count. */
export function labelHasLodgingWord(label: string): boolean {
  const k = placeKey(label);
  return compiled().lodgingWords.some((w) => w.length >= 4 && k.includes(placeKey(w)));
}

/** Does the local part name a lodging — a lodging word, or a distinctive word of the lead's name? */
function namesLodging(localPart: string, leadName: string | null | undefined, domainKey: string): boolean {
  const lp = placeKey(localPart);
  if (compiled().lodgingWords.some((w) => w.length >= 4 && lp.includes(placeKey(w)))) return true;
  if (!leadName) return false;
  // A word of the lead's name that is not the town itself ("Meggyes Vendégház" ← meggyes@nyirmeggyes.hu
  // is the village's mailbox, not the house's).
  // A place-adjective counts by its stem too: „Kakasvári Vendégház” ← kakasvar@ (the -i of the name).
  const words = foldWord(leadName)
    .split(/[^a-z0-9]+/)
    .flatMap((w) => (w.length >= 6 && w.endsWith("i") ? [w, w.slice(0, -1)] : [w]))
    .filter((w) => w.length >= 4 && !domainKey.includes(w));
  if (words.some((w) => lp.includes(w))) return true;
  // A two-word name written together: „Deák-kúria” → deakkuria@.
  const joined = placeKey(leadName);
  return joined.length >= 6 && !domainKey.includes(joined) && lp.includes(joined);
}

/**
 * A subdomain label (left of the registrable name) that is an office abbreviation, on a
 * settlement's own domain (ph.pecs.hu, grad.zadar.hr), or null. The settlement condition keeps an
 * organisation's own titkarsag.<org>.hu out of it.
 */
export function officeSubdomainLabel(domain: string): string | null {
  const labels = domain.toLowerCase().split(".").filter(Boolean);
  if (labels.length < 3 || !settlementOfDomain(domain)) return null;
  const abbrevs = new Set(compiled().abbrevs);
  for (const l of labels.slice(0, -2)) {
    const k = placeKey(l);
    if (k && abbrevs.has(k)) return l;
  }
  return null;
}

/** The countries whose gazetteer a town word is looked up in: the lead's first, then every one. */
function townCountries(lead: MailboxLead | undefined): string[] {
  const all = allCountryLexicons().map((l) => l.iso2);
  const own = (lead?.country ?? "").trim().toUpperCase();
  return all.includes(own) ? [own, ...all.filter((c) => c !== own)] : all;
}

/**
 * ④ The settlement a free-provider local part is made of — its name, ± an office abbreviation at
 * either end, ± a postcode — or null. `abbrev`: an office abbreviation was part of it.
 */
export function townOfLocalPart(
  localPart: string,
  lead?: MailboxLead,
): { readonly town: Settlement; readonly country: string; readonly abbrev: boolean } | null {
  const p = compiled();
  let k = placeKey(localPart);
  const digits = k.match(/[0-9]+/g) ?? [];
  if (digits.length > 1) return null;
  k = k.replace(/[0-9]+/g, "");
  let abbrev = false;
  for (let round = 0; round < 3; round++) {
    if (k.length >= 4) {
      for (const cc of townCountries(lead)) {
        const s = settlementByKey(cc, k);
        if (!s) continue;
        // Digits must be that country's postcode (a year, a house number or a counter is a person's).
        if (digits.length && !p.postcode.get(cc)?.test(digits[0]!)) continue;
        return { town: s, country: cc, abbrev };
      }
    }
    const a = p.abbrevs.find((x) => (k.endsWith(x) || k.startsWith(x)) && k.length - x.length >= 4);
    if (!a) return null;
    k = k.endsWith(a) ? k.slice(0, -a.length) : k.slice(a.length);
    abbrev = true;
  }
  return null;
}

/** ④ Is this settlement the lead's own place — its city, or its pin within OWN_PLACE_KM? */
function isOwnPlace(town: Settlement, lead: MailboxLead | undefined): boolean {
  if (!lead) return false;
  if (lead.city && placeKey(lead.city) === placeKey(town.name)) return true;
  const { lat, lng } = lead;
  return lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng) && nearestKm(town, [lat, lng]) <= OWN_PLACE_KM;
}

/**
 * Why this address is a municipality's or a state office's mailbox (Hungarian, operator-facing), or
 * null. Pure. `lead.name` lets a lodging run by a town keep its own mailbox on the town's domain;
 * `lead.city` / pin tell a town-named free mailbox of the lead's own village (④).
 */
export function publicBodyMailboxReason(email: string | null | undefined, lead?: MailboxLead): string | null {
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
  // A public figure's / a political body's domain (lexicon `publicFigureMailDomainRegex`, 12-12: orbanviktor@orbanviktor.hu
  // on „Orbán Apartman”): never the lodging's, whatever name the address shares with it.
  if (p.figure.some((re) => re.test(domain))) {
    return `a(z) ${e} közéleti személy vagy politikai szervezet domainjén van (${domain}), nem a szállás saját postafiókja`;
  }
  // An office subdomain (ph.pecs.hu, pmh.szeged.hu, grad.<x>.hr) is the office's mail server:
  // its addresses are civil servants' work mailboxes, so a personal or lodging-like local part
  // (timario.szi@ph.pecs.hu for „Tímár 18 Apartman”) never makes it the lodging's.
  const officeLabel = officeSubdomainLabel(domain);
  if (officeLabel) {
    return `a(z) ${e} egy hivatal levelezőszerverén van (${domain}, „${officeLabel}” aldomain): köztisztviselő munkahelyi címe, nem a szállásé`;
  }
  const town = settlementOfDomain(domain);
  if (town && !namesLodging(localPart, lead?.name, placeKey(domain))) {
    return `a(z) ${e} ${town} település saját domainjén van (${domain}): a hivatal postafiókja, nem a szállásé`;
  }
  const siteTown = p.townSiteMail.get(`${localPart}@${domain}`);
  if (siteTown && !namesLodging(localPart, lead?.name, placeKey(siteTown))) {
    return `a(z) ${e} ${siteTown} település saját honlapján szerepel: a hivatal postafiókja, nem a szállásé`;
  }
  if (FREEMAIL.test(`@${domain}`) && !namesLodging(localPart, null, "")) {
    const t = townOfLocalPart(localPart, lead);
    if (t && (t.abbrev || isOwnPlace(t.town, lead))) {
      return `a(z) ${e} ${t.town.name} település nevére szóló ingyenes postafiók${t.abbrev ? " hivatali rövidítéssel" : ""} — kétes, valószínűleg a hivatalé, nem a szállásé`;
    }
  }
  return null;
}
