// POSITIVE EVIDENCE THAT THE CONTACT IS THIS LODGING'S, AT THIS PLACE (coordinator 2026-12-02, the
// owner's direction after a day of per-report patches: „a tiltólisták helyett pozitív bizonyíték”).
//
// Until now a lead reached the owner's approval page when its e-mail failed none of the deny rules
// (portal, office, role desk, shared … — foreignMailbox.ts). Every quality report of 12-02 (Kocsér,
// Igar, Nemesbük, Várvölgy, Ecséd, Klára) was an address no rule had foreseen. Now the page asks the
// opposite question: is there EVIDENCE that this address belongs to this lodging at this place? At
// least one of:
//   ① OWN SITE / MAPS — the address stands on the lodging's own website (its home or contact pages),
//     or its domain IS that website's domain, or our contact ledger saw it there or on the Maps card;
//   ② SAME LODGING'S PORTAL PAGE — it stands on a portal page of the SAME lodging: the page names
//     the lodging (a distinctive word of its name) AND its place matches (the profile's town is the
//     lead's, or its point lies within SAME_PLACE_KM of the lead's pin; for a page without a point:
//     the page names the lead's town);
//   ③ NAMED + PLACED — the address carries the lodging's name and a source names the lead's town:
//     the lodging's own website (naming the lodging and its town — the address may be an image
//     there), or a page where the open web shows the address (found by searching the exact address).
// The own website counts only when it names the lodging or its town (a lead's stored „website” can
// be a stranger's); an address on that site's domain then counts as ① too.
// No evidence („kontakt nem igazolt”: typed by a curator with no trace, a name-only match, another
// town's lodging, …) once the runner has looked → not on the page (a lead not looked at yet stays:
// contactUnproven); the evidence runner (scripts/contact-evidence-run.mts, every
// 20 minutes) keeps looking for a source, and a found one releases the lead by itself. The deny rules
// stay the second line (foreignMailboxReason).
//
// The verdict is stored on the lead: raw.contactEvidence = { email, kind, url, at } — valid only for
// THAT address (a changed e-mail needs new evidence); raw.contactEvidenceTried = { email, at } —
// when the runner last looked without success (it retries after RETRY_HOURS).
import { foldWord, lexList, lexListAll, lexString, allCountryLexicons } from "../countryLexicon.js";
import { TYPO_DOMAINS } from "../email/typoDomain.js";
import { FREEMAIL, freemailRe } from "./contactLedger.js";
import { isPlaceholderMailbox } from "./enrichWebSearch.js";
import { foreignMailboxReason, isReservedTestMailbox } from "./foreignMailbox.js";
import { otherRegionInMailbox } from "./mailboxRegion.js";
import { publicBodyDomainOf } from "./publicBodyMailbox.js";
import { isBotWallUrl, isPortalBrandMailDomain, isPortalHost, isPortalMailDomain, ownSiteSightingIsForeign } from "./qualify.js";
import { haversineKm, placeKey, settlementByKey } from "./settlementGazetteer.js";
import { registerRecordEvidence } from "./lodgingRegister.js";
import { businessRecordEvidence } from "./businessRecord.js";
import type { ContactCandidate } from "./types.js";

/** ② A portal page is the same lodging's when its point lies this close to the lead's pin. */
export const SAME_PLACE_KM = 1;
/** The runner looks again for an unproven lead after this many hours. */
export const RETRY_HOURS = 24;

/**
 * `requested` (owner 2026-12-07, „minden úgy megy mintha lead megkeresés lenne”): the business typed the address into OUR
 * own request form for its own lodging (src/intake/mockRequest.ts) — the lodging itself gave it, the strongest tie there
 * is; only the address's own defects (placeholder, malformed, typo'd provider) still hold it.
 */
/**
 * `register` (PT alap 2026-12-16, owner via the coordinator: „az RNAL-adatlap e-mailje igazolt kontakt, ha név+település
 * vagy telefon egyezik”): the country's official lodging register (lodgingRegister.ts) publishes the address as the
 * record holder's, and the record names the lodging and its town (or carries the lodging's phone) — read structurally.
 */
export type EvidenceKind = "own_site" | "own_domain" | "named_site" | "maps" | "portal" | "named_web" | "named_mailbox" | "requested" | "register";

export interface ContactEvidence {
  readonly email: string;
  readonly kind: EvidenceKind;
  readonly url?: string;
  readonly at: string;
  /** named_mailbox only: the rule version it was judged by (NAMED_MAILBOX_RULE). */
  readonly rule?: number;
  /** A contradicting address's evidence only: the contradiction rule it was judged by (CONTRA_RULE). */
  readonly contraRule?: number;
  /** CONTRA_RULE 5: the deciding page refused us (403 / 5xx / timeout); the evidence stands without its read. */
  readonly unread?: boolean;
  /** The address rule it was judged by (ADDRESS_RULE); portal / named_web judged by an older one are judged again. */
  readonly addrRule?: number;
  /**
   * portal only: the portal has since hidden EVERY e-mail of the listing (a call-back form, a hidden contact — hovamenjek
   * 12-06), the listing still the lodging's; the address read off it on this date stands (portalHidesContact,
   * coordinator 12-06: „portál elrejtette, igazolva <dátum>”).
   */
  readonly hidden?: string;
  /** The person-named-point rule it was judged by (PERSON_RULE). */
  readonly personRule?: number;
  /** The trade-section-page rule it was judged by (TRADE_RULE). */
  readonly tradeRule?: number;
  /** named_mailbox only: the cross-town rule it was judged by (CROSS_TOWN_RULE). */
  readonly crossRule?: number;
  /** NAMED_SITE_RULE the named_site evidence was judged by (the own site showing another address holds it). */
  readonly siteRule?: number;
}

/**
 * The contradicting-mailbox rule's version (contradictingMailbox). A contradicting address's portal evidence
 * judged by an older one is not believed by the gates and is judged again by the runner: 1 = any page that
 * shows the address and names the lodging; 2 = (coordinator 2026-12-03: „Apartmani Mia Šolta” ←
 * apartmanikazimir@ verified off visitsolta.com's „Apartmani Kažimir” page, which named the island „Šolta”)
 * a page or profile that names the address's OTHER lodging is that lodging's, never this lead's.
 */
export const CONTRA_RULE = 5;
/* 3 = (coordinator 2026-12-04, „Helikon Terasz Apartman” ← info@hotelhelikon.hu) a contradicting address includes
 * another TYPE of lodging under the shared brand (otherTypeMailbox), on any domain; its own domain read as the
 * lodging's site no longer vouches (only the lead's own stored website does), so own_domain evidence is judged again too.
 * 4 = (coordinator 2026-12-04, „Borostyán Vendégház” Répáshuta ← info@borostyan-panzio.hu, a Debrecen lodging's site)
 * an address on a domain named after the lodging (namedDomainOf) is believed only when a page ties it to the lead's
 * TOWN: the name in the domain is no evidence (no named_mailbox, named_site), and the domain's own site vouches only
 * when its final page (after redirects) names the lead's town. Contradicting and public-body addresses are judged as
 * by rule 3 (CONTRA_SINCE): their rule-3 evidence stays believed. */
/* 5 = (prod 2026-12-04 evening: the prod IP is refused — 403 — by many Hungarian hosts that serve a browser at home;
 * rule 4 then took back ~12 right addresses: notafaeger.hu, almafaapartmanhaz.hu, maywald.hu …) a page that cannot be
 * read (refused, 5xx, timeout: the fetcher's onBlocked) decides nothing: a stored own_site / own_domain stays; the
 * lead's own stored website on the address's domain, refused, vouches as it did before rule 4 (the name and a lodging
 * word in the domain); a portal / Maps evidence is not judged again by the town rule. A look without evidence judged
 * by rule 4 is looked at again (contactEvidenceTried.contra). */
/** The contradiction rule version whose evidence a contradicting / public-body address still needs (rules 4, 5 changed neither). */
export const CONTRA_SINCE = 3;

/**
 * PUBLIC-BODY DOMAIN (coordinator 2026-12-04, the quality colleague's report: „Sóstó Apartman”, Székesfehérvár ←
 * sosto@szekesfehervar.hu, verified named_web off the town's own tourism page turizmus.szekesfehervar.hu/sosto —
 * the town's mailbox for its Sóstó area; the name match let it through). An address on a state's, a municipality's,
 * an office's or a settlement's own domain (publicBodyDomainOf) is proven ONLY by a source that ties it to the
 * lodging: its own site or its portal page shows it, or its own OSM object / Maps card carries it — never by a
 * name match (named_site, named_mailbox, named_web), never by the domain (own_domain), and never by a page on a
 * public body's own site. Its evidence carries contraRule (CONTRA_RULE); the gates believe no other.
 * Returns the domain's label (Hungarian), or null.
 */
export function publicDomainOf(email: string | null | undefined): string | null {
  const e = normEmail(email);
  const i = e.lastIndexOf("@");
  return i > 0 ? publicBodyDomainOf(e.slice(i + 1)) : null;
}

/**
 * An address as a page or a link wrote it, cleaned (coordinator 2026-12-05: „czanekne@freemail.hu%20n” on the
 * Czanek Apartman): URL-decoded, „mailto:” and a query dropped, cut at the first space, comma, semicolon or bracket,
 * trailing punctuation off. Not lower-cased. The cleaned address still has to pass validEmailSyntax.
 */
export function cleanEmailAddress(raw: string | null | undefined): string {
  let t = (raw ?? "").trim();
  try {
    t = decodeURIComponent(t.replace(/%(?![0-9a-f]{2})/gi, "%25"));
  } catch {
    /* keep it as written */
  }
  t = t.replace(/[\u200b-\u200d\u2060\ufeff]/g, "").replace(/^mailto:/i, "").split("?")[0]!.trim();
  t = t.split(/[\s,;<>()[\]"'|\\&]/)[0] ?? "";
  t = t.replace(/[.\-_]+$/, "");
  // Letters glued onto a big provider's domain („…@gmail.coma”, „…@gmail.comlinks”): the provider's domain.
  const at = t.lastIndexOf("@");
  if (at > 0) {
    const d = t.slice(at + 1).toLowerCase();
    for (const [p, tlds] of Object.entries(PROVIDERS)) {
      for (const tld of tlds ?? []) if (d.startsWith(`${p}.${tld}`) && /^[a-z]+$/.test(d.slice(p.length + tld.length + 1))) return `${t.slice(0, at)}@${p}.${tld}`;
    }
  }
  return t;
}

/**
 * Strict address syntax: a local part of letters, digits and . _ + - (no leading, trailing or double dot), one @, a
 * domain of hostname labels and a letter TLD. A „%”, a space, a second @ — no.
 */
export function validEmailSyntax(email: string | null | undefined): boolean {
  const e = (email ?? "").trim();
  const m = /^([A-Za-z0-9_+-]+(?:\.[A-Za-z0-9_+-]+)*)@((?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24})$/.exec(e);
  return !!m && m[1]!.length <= 64 && e.length <= 254;
}

/** The big providers' mailbox domains: the label and its only real TLDs (null = many). */
const PROVIDERS: Readonly<Record<string, readonly string[] | null>> = {
  gmail: ["com"],
  googlemail: ["com"],
  hotmail: null,
  outlook: null,
  yahoo: null,
  freemail: ["hu"],
  citromail: ["hu"],
  icloud: ["com"],
};
/** Real mail providers one letter off a big one's name (email.com vs gmail): never a look-alike. */
const REAL_MAIL_LABELS: ReadonlySet<string> = new Set(["email", "mail", "ymail", "gmx", "aol", "live", "msn", "proton", "protonmail", "yandex", "zoho", "inbox", "hotmail", "outlook", "freemail", "citromail", "icloud", "gmail", "googlemail", "yahoo"]);

/** Is a one-letter edit (or a swap of two neighbours) apart? */
function oneEditApart(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    const d = [...a].map((c, i) => (c !== b[i] ? i : -1)).filter((i) => i >= 0);
    return d.length === 1 || (d.length === 2 && d[1] === d[0]! + 1 && a[d[0]!] === b[d[1]!] && a[d[1]!] === b[d[0]!]);
  }
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  for (let i = 0; i < l.length; i++) if (l.slice(0, i) + l.slice(i + 1) === s) return true;
  return false;
}
/**
 * A misspelt big provider's domain (coordinator 2026-12-05: shomeapartman@gmail.hu on „Sweet Home Apartman”): the
 * listed typos (typoDomain.ts), a provider's name with a TLD it does not have (gmail.hu, gmail.co, freemail.com) or
 * one letter off a provider's name (gmial.com, hotmial.com, freemial.hu). Such an address is no proof of anything —
 * the chain looks for the right one. The domain, or null.
 */
export function lookalikeProviderDomain(email: string | null | undefined): string | null {
  const e = normEmail(email);
  const at = e.lastIndexOf("@");
  if (at <= 0) return null;
  const domain = e.slice(at + 1);
  if (TYPO_DOMAINS[domain]) return domain;
  // Only a bare „name.tld” is a provider's look-alike: mail.ohb.hu, freemail.sulinet.hu are an ISP's / a school's.
  const labels = domain.split(".");
  if (labels.length !== 2) return null;
  const [label, tld] = labels as [string, string];
  for (const [p, tlds] of Object.entries(PROVIDERS)) {
    if (label === p) return tlds && !tlds.includes(tld) ? domain : null;
  }
  // One letter changed, swapped or added (gmial, gmaill, hotmial); a letter dropped only when listed (mail.com is real).
  if (REAL_MAIL_LABELS.has(label)) return null;
  for (const p of Object.keys(PROVIDERS)) if (p.length >= 5 && label.length >= p.length && oneEditApart(label, p)) return domain;
  return null;
}

/** Words for „lodging” itself, never one lodging's name. */
const COLLECTIVE_STAY_WORDS: ReadonlySet<string> = new Set(["szallas", "szallashely", "szallasok", "smjestaj", "accommodation", "unterkunft", "nocenje"]);

/**
 * A collective domain of lodging words only (coordinator 2026-12-05: info@hostels.hu on „Hostel Bánki”): hostels,
 * szallasok, apartmanok, hotels, panziok … — a portal's or a list's, never one lodging's own. The domain, or null.
 */
export function collectiveLodgingDomain(email: string | null | undefined): string | null {
  const e = normEmail(email);
  const at = e.lastIndexOf("@");
  if (at <= 0) return null;
  const domain = e.slice(at + 1);
  if (FREEMAIL.test(`@${domain}`)) return null;
  // The registrable label (udulo.mta.hu → mta; cottage.co.hu → cottage).
  const ls = domain.split(".");
  const label = (ls.length >= 3 && /^(co|com|org|net|ac|gov|edu)$/.test(ls[ls.length - 2]!) ? ls[ls.length - 3] : ls[ls.length - 2]) ?? "";
  // A number makes the name its own (tanya360.hu is „Tanya 360°”'s).
  if (/[0-9]/.test(label)) return null;
  const parts = label.split(/[^a-z]+/).filter(Boolean);
  if (!parts.length) return null;
  const types = nameTypeWordSet();
  const plural = (w: string): boolean => !types.has(w) && [/s$/, /ok$/, /ek$/, /ak$/, /k$/].some((re) => re.test(w) && types.has(w.replace(re, "")));
  // Lodging words only, and a PLURAL among them (hostels, hotelek, apartments) or a bare word for „lodging” itself
  // (szallas, smjestaj): a singular type word is many a lodging's own name (villa-porta.de, centrum-panzio.hu, deluxe-apartman.hu).
  if (!parts.every((w) => types.has(w) || plural(w) || COLLECTIVE_STAY_WORDS.has(w))) return null;
  return parts.some((w) => plural(w) || COLLECTIVE_STAY_WORDS.has(w)) ? domain : null;
}

/**
 * A theme's template address (coordinator 2026-12-04: „Little Sea House” ← contact@yourmail.com, left on its own
 * site): never evidence, whatever page shows it. The house's reserved test domains (example.com …, the fixtures'
 * — the sender refuses them anyway) are left to isReservedTestMailbox.
 */
export function placeholderMailbox(email: string | null | undefined): boolean {
  return (isPlaceholderMailbox(normEmail(email)) || templateMailDomain(email)) && !isReservedTestMailbox(email);
}

// A template's stand-in domain (coordinator 2026-12-07: info@contact.com on littleseahouse.com, verified as own_site):
// the bare generic word as the whole domain — never a real provider's subdomain (email.t-com.hr, email.cz are mailboxes;
// email.com / mail.com are a free provider and stay out).
const TEMPLATE_MAIL_DOMAIN_RE =
  /^(?:contact|domain|domainname|yourdomain|mydomain|yoursite|mysite|yourwebsite|website|sitename|yourmail|company|yourcompany|sajatdomain|sample)\.[a-z]{2,6}$/;

function templateMailDomain(email: string | null | undefined): boolean {
  const e = normEmail(email);
  const at = e.lastIndexOf("@");
  return at > 0 && TEMPLATE_MAIL_DOMAIN_RE.test(e.slice(at + 1));
}

/**
 * CATALOGUE SITES (coordinator 2026-12-07: care@easemytrip.com, info@chorvatske.cz verified as „portal” — neither on
 * the portal list): a site whose pages are the source of ≥5 DIFFERENT leads in ≥3 settlements, and whose domain names
 * none of them, is a catalogue; its own mailbox is no lodging's. A one-town operator of several units (a spa's
 * campsite, an apartment park) stays out by the settlements; a provider's or a free mailbox's domain never counts
 * (a homepage service on t-online.hu must not take every @t-online.hu address).
 */
export const CATALOGUE_MIN_LEADS = 5;
export const CATALOGUE_MIN_TOWNS = 3;
export interface CatalogueSource {
  readonly leadId: string;
  readonly name: string;
  readonly city?: string | null;
  readonly url: string;
}
export function catalogueSites(sources: readonly CatalogueSource[]): Set<string> {
  const by = new Map<string, { leads: Map<string, CatalogueSource>; towns: Set<string> }>();
  for (const x of sources) {
    if (!/^https?:/i.test(x.url)) continue;
    const h = hostOf(x.url).replace(/^www\./, "");
    const site = h ? siteOf(h) : "";
    if (!site || FREEMAIL.test(`@${site}`)) continue;
    let g = by.get(site);
    if (!g) by.set(site, (g = { leads: new Map(), towns: new Set() }));
    g.leads.set(x.leadId, x);
    if (x.city) g.towns.add(placeKey(x.city));
  }
  const out = new Set<string>();
  for (const [site, g] of by) {
    if (g.leads.size < CATALOGUE_MIN_LEADS || g.towns.size < CATALOGUE_MIN_TOWNS) continue;
    if ([...g.leads.values()].some((x) => domainNamesLodging(site, { name: x.name, city: x.city ?? null }))) continue;
    out.add(site);
  }
  return out;
}
/** Is this address on a catalogue site's domain — and not on the lead's own website's (an operator's own mailbox)? */
export function onCatalogueSite(email: string | null | undefined, website: string | null | undefined, sites: ReadonlySet<string>): boolean {
  const e = normEmail(email);
  const at = e.lastIndexOf("@");
  if (at <= 0) return false;
  const site = siteOf(e.slice(at + 1));
  if (!sites.has(site) || FREEMAIL.test(`@${site}`)) return false;
  return !(website && /^https?:/i.test(website) && siteOf(hostOf(website).replace(/^www\./, "")) === site);
}

/** Is this page on a public body's own site (a town's, an office's, a state's)? */
function onPublicSite(url: string | null | undefined): boolean {
  return !!url && !!publicBodyDomainOf(hostOf(url));
}

/** Does this text name the other lodging a contradicting address carries (its foreign token)? */
function namesForeign(text: string | null | undefined, foreign: string): boolean {
  return foldWord(text ?? "").replace(/[^a-z0-9]+/g, "").includes(foreign);
}

/**
 * The name-bearing-mailbox rule's version. Evidence of kind named_mailbox judged by an older one is
 * judged again by the runner (and taken back when it no longer holds): 1 = the name alone (12-02 B),
 * 2 = everyday words never alone, two name words or one with the town, the provider's country;
 * 3 = (coordinator 2026-12-02 evening: 175 of 252 waiting leads were held, the owner had nothing to approve)
 *     ONE distinctive word of the name is enough too — not an everyday word, not a lodging/room-type word,
 *     4 letters or more, not a bare given name (lexicon `givenNames` + `chainKontaktGivenNames`).
 * 4 = (2026-12-04) a known place's name alone and a foreign lodging-type word beside a stranger's are not enough;
 * 5 = (coordinator 2026-12-05) a street's or the town's word of the name (placeNameWords: „Zárda utcai”, „Kaposvári”)
 *     is no mark, and an address of another trade (tradeMailboxWord: dental, szerviz, kft …) never goes by its name.
 * 7 = (coordinator 2026-12-05) an address naming another settlement and not the lead's town (mailboxOtherSettlement) and a
 *     country's / region's / island's name as the only mark (isPlaceWord in distinctiveNameWords) go by no name.
 * 10 = (coordinator 2026-12-12) only a free provider's mailbox goes by its name; a domain of its own needs a page of the
 *     domain that names the lodging (orbanviktor@orbanviktor.hu on „Orbán Apartman”).
 * 11 = (QA-1 2026-12-28) an address naming ANOTHER COUNTRY's town or island / region goes by no name (foreignMailboxReason →
 *     mailboxTownMismatch: agavesuiteschania@ on the Szeged „Agave Suites”) — the stored ones are judged again, taken back.
 * 12 = (QA-1 2026-12-30) an address naming a region / landscape / island group the lead is not in — its own country's too
 *     (mailboxRegion.otherRegionInMailbox: istria.dolcevita@ on the Vinkovci „DolceVita”) goes by no name.
 * A lead held by an older version (raw.contactEvidenceTried.rule) is looked at again by the runner as well.
 */
export const NAMED_MAILBOX_RULE = 12;
/**
 * 4 = (coordinator 2026-12-04, „Palermo Kert Vendégház” ← aliceroompalermo@) another language's lodging-type word
 * beside a stranger's word never proves (foreignTypeWithStranger), and a known place's name (isPlaceWord) is no
 * distinctive word on its own. Rule 4 only tightens: a lead looked at without evidence is looked at again only for
 * the last LOOSENING (NAMED_MAILBOX_LOOSENED), its stored evidence for every version.
 */
export const NAMED_MAILBOX_LOOSENED = 3;

let givenCache: Set<string> | null = null;
/** Given names, every country's (a bare first name in a mailbox is anyone's: ljubica@, laurabanyasz95@). */
function givenNameSet(): Set<string> {
  if (givenCache) return givenCache;
  const s = new Set<string>();
  for (const l of allCountryLexicons()) for (const k of ["givenNames", "chainKontaktGivenNames"]) for (const w of lexList(l.iso2, k)) s.add(placeKey(w));
  givenCache = s;
  return s;
}

export interface PortalProfileLike {
  readonly url?: string;
  readonly title?: string;
  readonly city?: string;
  readonly lat?: number;
  readonly lon?: number;
  readonly email?: string | null;
}

export interface EvidenceLead {
  readonly name: string;
  readonly email: string | null | undefined;
  /** The lead's further addresses (raw.otherEmails) and the curator's last e-mail decision (raw.emailCuratedAt). */
  readonly otherEmails?: readonly string[];
  readonly emailCuratedAt?: string | null;
  readonly city?: string | null;
  /** The lodging's street address (raw.address: „Petőfi u. 7-9”) — the address rule (addressConflict). */
  readonly address?: string | null;
  readonly country?: string | null;
  readonly lat?: number | null;
  readonly lng?: number | null;
  readonly website?: string | null;
  readonly contacts?: readonly ContactCandidate[];
  readonly portalProfiles?: readonly PortalProfileLike[];
  readonly listings?: readonly { readonly url: string; readonly title?: string }[];
  readonly contactEvidence?: ContactEvidence | null;
  /**
   * The lead's own source object — the OSM object or the Maps card the lead was found as (raw.sources[0]:
   * osm, google_places, magellan) — and the address THAT object carried (raw.scrapedContact.email).
   */
  readonly sourceKind?: string | null;
  readonly sourceEmail?: string | null;
  /** The website THAT source object carried (raw.scrapedContact.website) — independent of any contact search. */
  readonly sourceWebsite?: string | null;
  /** The lodging's phone (raw.phone) — a site showing it is the lodging's (ownSiteIsLodgings). */
  readonly phone?: string | null;
  /** A portal evidence the runner took back (raw.contactEvidenceRevoked, or its ledger line): its page, its read date. */
  readonly revokedPortal?: { readonly email: string; readonly url?: string | null; readonly at: string } | null;
  /** The Maps point it was found as (scout_place: category, rating, website) — the person-named rule reads it. */
  readonly mapsPoint?: MapsPoint | null;
  /**
   * The other leads the address may belong to (CROSS_TOWN_RULE), looked up by the runner: those in another settlement
   * whose raw.email or evidence is this very address, and — for an address carrying a house number — the namesakes in
   * another settlement (every name word the address carries is in their name). Absent = not looked up.
   */
  readonly crossTown?: CrossTown | null;
  /** The address is on a catalogue site's domain (catalogueSites — the runner sets it from the whole lead table). */
  readonly catalogueMail?: boolean;
  /**
   * The lodging-register ids the lead's OWN identity-checked listing page prints (raw.registerIds — portal-page-read:
   * Booking „License number: 12345/AL”). A register record with such an id is the lead's (lodgingRegister.ts).
   */
  readonly registerIds?: readonly string[];
}

/** Source objects that ARE the lodging at its place: an address they carry is the lodging's own (① maps). */
const OWN_SOURCE_OBJECTS = new Set(["osm", "google_places", "magellan"]);

export const normEmail = (e: string | null | undefined): string => (e ?? "").trim().toLowerCase();

/**
 * Does the approval page hold this lead back? Only when its CURRENT address was looked at by the
 * evidence runner (raw.contactEvidenceTried) and no evidence was found. A lead not evaluated yet is
 * NOT held: switching the gate on must never empty the page (prod 2026-12-02: the first deploy of
 * this gate showed the owner 0 leads — no lead had evidence stored yet; the backfill runs after
 * the deploy, scripts/contact-evidence-run.mts --backfill, and every lead it judges takes effect).
 */
export function contactUnproven(lead: { email?: string | null; evidenceEmail?: string | null; triedEmail?: string | null }): boolean {
  const e = normEmail(lead.email);
  if (!e || hasContactEvidence(lead)) return false;
  return normEmail(lead.triedEmail) === e;
}

/**
 * Why a stored evidence of the lead's current address is NOT of today's rule set (Hungarian), or null (coordinator
 * 2026-12-06, QA-3: „Frank” sat on the owner's page with a rule-4 name evidence the rule-7 change had named as a loss —
 * the page and the send take only an evidence of today's rules; an older one is held until the runner judged it again):
 * a name evidence before NAMED_MAILBOX_RULE, a page evidence before ADDRESS_RULE, an own-site one before OWN_SITE_TIE_RULE.
 */
/**
 * A museum's, gallery's, library's or cultural centre's mailbox or domain (lexicon contactInstitutionMailboxWords:
 * vaszarygaleria@furedkult.hu): never a lodging's address — unless the lodging's own name carries the word
 * („Galéria Panzió”). Returns the word, or null.
 */
export function institutionMailbox(email: string | null | undefined, lead: { readonly name: string }): string | null {
  const e = normEmail(email);
  const at = e.lastIndexOf("@");
  if (at <= 0) return null;
  const domain = e.slice(at + 1);
  const hay = foldWord(`${e.slice(0, at)} ${domain.split(".").slice(0, -1).join(" ")}`);
  const name = foldWord(lead.name);
  for (const w of lexListAll("contactInstitutionMailboxWords").map((x) => foldWord(x))) if (hay.includes(w) && !name.includes(w)) return w;
  return null;
}

/**
 * WEBMAKER_RULE: the web designer's address on the lodging's own site is never the lodging's (coordinator 12-07,
 * QA-1: webarba@gmail.com on villaolga-croatia.com — „realisation <a href="mailto:webarba@gmail.com">” in the footer,
 * <meta name="author" content="WebArba.hr">). The address is the maker's when
 *   (a) a maker word stands right before one of its sightings (lexicon contactWebmakerWords: „realisation”,
 *       „izrada”, „készítette”, „Webdesign”), or
 *   (b) its mailbox or its domain matches the page's meta author / generator, when that is a maker's brand (a domain,
 *       a web / studio word) and not a person's name — the owner often signs the own site himself.
 *   (c) it stands right after a copyright mark („© 2015 Sobol & <a href="mailto:marko@crospot.net">CroSpot</a>”,
 *       QA-1 12-13: a Croatian IT agency's credit in the footer) and its domain is neither the page's site nor a
 *       freemail one — the agency's own domain (needs pageUrl).
 * An address that carries the lodging's own name is never the maker's.
 */
export function webmakerAddress(html: string, email: string, lead: { readonly name: string; readonly city?: string | null }, pageUrl?: string): boolean {
  const e = normEmail(email);
  const at = e.lastIndexOf("@");
  if (at <= 0 || !html) return false;
  if (mailboxNamesLodging(e, lead)) return false;
  const alnum = (s: string): string => foldWord(s).replace(/[^a-z0-9]+/g, "");
  const local = alnum(e.slice(0, at));
  const domain = e.slice(at + 1);
  const domainLabel = FREEMAIL.test(`@${domain}`) ? "" : alnum((siteOf(domain) || domain).split(".")[0] ?? "");
  const name = alnum(lead.name);
  // (b) the page's author / generator names the mailbox or its domain
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/\bname\s*=\s*["']?(?:author|web_author|designer|generator)\b/i.test(tag)) continue;
    const content = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const value = content?.[1] ?? content?.[2] ?? "";
    if (!value || namesTheLodging(value, lead.name, lead.city)) continue;
    // the owner often signs the own site himself („Kovács Márta”): only a maker's brand counts — a domain, a web /
    // studio word, or the generator field
    const brand = /generator/i.test(tag) || /[a-z0-9-]\.[a-z]{2,}\b/i.test(value) || /web|studio|design|dizajn|media|digital|soft|solution|agenc|informati|\bkft\b|d\.o\.o|\bcms\b/i.test(value);
    if (!brand) continue;
    const tokens = foldWord(value).split(/[^a-z0-9]+/).filter((t) => t.length >= 5 && !name.includes(t));
    if (tokens.some((t) => local.includes(t) || (!!domainLabel && domainLabel.includes(t)))) return true;
  }
  // (a) a maker word right before a sighting (the mailto href or the address in the text)
  const words = lexListAll("contactWebmakerWords").map((w) => foldWord(w));
  const strip = (s: string): string => foldWord(s.replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " "));
  const low = html.toLowerCase();
  for (let i = low.indexOf(e); i >= 0; i = low.indexOf(e, i + e.length)) {
    const before = strip(html.slice(Math.max(0, i - 400), i)).replace(/<[^>]*$/, "").slice(-48);
    if (words.some((w) => new RegExp(`(?:^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:[^a-z0-9]|$)`).test(before))) return true;
    // (c) a copyright credit: the agency's own domain right after „©”
    if (pageUrl && !FREEMAIL.test(`@${domain}`) && !onPageSite(e, pageUrl) && !namedDomainOf(e, lead)) {
      const raw = html.slice(Math.max(0, i - 400), i).replace(/&copy;|&#169;|&#xa9;/gi, "©").replace(/<[^>]*>/g, " ").replace(/<[^>]*$/, "").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").slice(-60);
      if (/©|\(c\)|\bcopyright\b/i.test(raw)) return true;
    }
  }
  return false;
}

/**
 * PORTAL_HOME_RULE (QA-1 12-15: Apartmani Goga, Murter ← info@travel-tourist.com off
 * travel-tourist.com/accommodation/goga-apartmani-murter): an address on the domain of the very portal page that
 * shows it is the portal's (or the agency's) own mailbox, when that page is a listing card in a section of many
 * (/accommodation/<slug>, /smjestaj/<slug> …) — a business's own home or contact page is not (blind 12-15, 896 prod
 * portal evidences: camp-miocic.com/, cegledfurdo.hu/apartmanpark-es-kemping/ are the operators' own) — and the
 * domain does not carry the lodging's name. Pure.
 */
const LISTING_SECTIONS = new Set([
  "accommodation", "accommodations", "apartments", "apartment", "property", "properties", "listing", "listings", "rooms",
  "hotel", "hotels", "villas", "holiday-homes", "smjestaj", "apartmani", "privatni-smjestaj", "unterkunft", "unterkuenfte",
  "ferienwohnung", "ferienwohnungen", "szallas", "szallasok", "szallashely", "alloggio", "alloggi", "objekt", "objekte",
]);
export function portalHomeMailbox(
  email: string | null | undefined,
  url: string | null | undefined,
  lead: { readonly name: string; readonly city?: string | null; readonly country?: string | null },
): boolean {
  const e = normEmail(email);
  if (!e || !url || !e.includes("@")) return false;
  if (!onPageSite(e, url)) return false;
  let segs: string[];
  try {
    segs = new URL(url).pathname.split("/").filter(Boolean).map((x) => foldWord(decodeURIComponent(x)));
  } catch {
    return false;
  }
  if (segs.length < 2 || !LISTING_SECTIONS.has(segs[segs.length - 2]!)) return false;
  return !namedDomainOf(e, lead) && !mailboxNamesLodging(e, lead);
}

/** A portal's or listing service's own mailbox (support@booked.net, …@booking.com): never the lodging's address. */
export function portalMailbox(email: string | null | undefined): boolean {
  const e = normEmail(email);
  const at = e.lastIndexOf("@");
  return at > 0 && isPortalBrandMailDomain(e.slice(at + 1));
}

export function staleEvidenceWhy(
  email: string | null | undefined,
  ev: { readonly email?: string | null; readonly kind?: string | null; readonly rule?: number | string | null; readonly addrRule?: number | string | null; readonly tieRule?: number | string | null; readonly crossRule?: number | string | null; readonly siteRule?: number | string | null } | null | undefined,
  /** The send's look (contactHold / autoDispatch): a NEW rule's missing stamp holds here only, never on the owner's page
   *  (coordinator 12-07: holding every unstamped row on the page emptied it until the runner got there). */
  at: "page" | "send" = "page",
): string | null {
  const e = normEmail(email);
  if (!e || !ev || normEmail(ev.email) !== e) return null;
  // a portal's or listing service's own mailbox is never the lodging's, whatever evidence it carries (portalMailbox)
  if (portalMailbox(e)) return `a(z) ${e} egy foglalóportál / listing-szolgáltató saját címe, nem a szállásé — másik címet keresünk`;
  const k = ev.kind ?? "";
  if (k === "named_mailbox" && Number(ev.rule ?? 1) < NAMED_MAILBOX_RULE) return `a(z) ${e} név-alapú bizonyítéka régebbi névszabállyal készült — a futtató a mai szabállyal újraítéli`;
  if (at === "send" && k === "named_site" && Number(ev.siteRule ?? 0) < NAMED_SITE_RULE) return `a(z) ${e} saját oldali név-bizonyítéka még nem nézte, mutat-e a szállás oldala más címet — a futtató a mai szabállyal újraítéli`;
  if (at === "send" && k === "named_mailbox" && Number(ev.crossRule ?? 0) < CROSS_TOWN_RULE) return `a(z) ${e} név-alapú bizonyítékát a futtató még nem vetette össze a más településű leadekkel — addig nem megy ki`;
  if (["portal", "named_web", "own_domain"].includes(k) && Number(ev.addrRule ?? 0) < ADDRESS_HOLD_RULE) return `a(z) ${e} bizonyítéka régebbi címszabállyal készült — a futtató a mai szabállyal újraítéli`;
  if (["own_site", "own_domain"].includes(k) && Number(ev.tieRule ?? 0) < OWN_SITE_TIE_RULE) return `a(z) ${e} saját oldali bizonyítéka a saját-oldal kötés előtt készült — a futtató a mai szabállyal újraítéli`;
  return null;
}

/** Is the stored evidence (raw.contactEvidence.email) for the lead's CURRENT address? */
export function hasContactEvidence(lead: { email?: string | null; evidenceEmail?: string | null }): boolean {
  const e = normEmail(lead.email);
  return !!e && normEmail(lead.evidenceEmail) === e;
}

let lodgingCache: Set<string> | null = null;
function lodgingWordSet(): Set<string> {
  if (lodgingCache) return lodgingCache;
  const s = new Set<string>();
  for (const l of allCountryLexicons()) {
    for (const k of ["typeWords", "portalTypeWords", "lodgingMailboxWords", "bareTownAdminWords"]) {
      for (const w of lexList(l.iso2, k)) s.add(placeKey(w));
    }
  }
  lodgingCache = s;
  return s;
}

let nameTypeCache: Set<string> | null = null;
/**
 * The lodging and room-type words of a NAME (lexicon `nameTypeWords`: apartmanok, apartmani, lodge,
 * suite, studio, bedroom, zimmer, sobe …) together with the lodging words: never a name's own word.
 * Only for reading names — an address's „is this about lodging” test (hasLodgingWord) keeps its own list.
 */
function nameTypeWordSet(): Set<string> {
  if (nameTypeCache) return nameTypeCache;
  const s = new Set(lodgingWordSet());
  for (const l of allCountryLexicons()) for (const w of lexList(l.iso2, "nameTypeWords")) s.add(placeKey(w));
  nameTypeCache = s;
  return s;
}

/** Joining words of names in the lexicons' languages — never a name's content. */
const NAME_JOIN_WORDS = new Set(["the", "and", "with", "in", "of", "at", "by", "de", "da", "do", "das", "dos", "di", "del", "della", "la", "le", "les", "el", "los", "e", "a", "o", "i", "u", "na", "und", "von", "zum", "zur", "am", "im"]);

/**
 * Every content word of a lodging name (lodgingRegister.ts, PT alap 2026-12-16): folded, lodging / room-type words
 * (nameTypeWords), joining words and the town's words dropped — but the everyday words („historic”, „center”) and
 * numbers KEPT. Two names are the same lodging's only when these sets are equal: the distinctive-word key alone tied
 * „House in the historic center of Lagos” to „Historic Center Beach Apartment” (measured on the RNAL, 2026-12-16).
 */
export function nameContentWords(name: string, city?: string | null): string[] {
  const types = nameTypeWordSet();
  const town = new Set(foldWord(city ?? "").split(/[^a-z0-9]+/).filter(Boolean).map(placeKey));
  return [...new Set(foldWord(name).split(/[^a-z0-9]+/).map(placeKey))].filter(
    (w) => w.length >= 2 && !NAME_JOIN_WORDS.has(w) && !types.has(w) && !isTypeCompound(w, types) && !town.has(w),
  );
}

let commonCache: Set<string> | null = null;
/**
 * The everyday words of lodging names, every country's (lexicon `nameCommonWords`: place, sweet, home,
 * holiday, sunny, view, garden … HU arany, napfény, csendes … HR more, sunce, plava, stari … DE haus,
 * sonne, blick …). A name's word of these is never its only distinctive word: measured on prod
 * 2026-12-02, mariasplace2@ was taken for „Loyal Hidden Place” on „place” and villasweetdreams5@ for
 * „Villa Sweet Holiday” on „sweet”. A name made of such words only is matched on the whole name.
 */
function commonNameWordSet(): Set<string> {
  if (commonCache) return commonCache;
  const s = new Set<string>();
  for (const l of allCountryLexicons()) for (const w of lexList(l.iso2, "nameCommonWords")) s.add(placeKey(w));
  commonCache = s;
  return s;
}

let streetCache: Set<string> | null = null;
/**
 * A „name” that is a street address — a street word (lexicon `chainKontaktStreetStopWords`: utca, út, tér,
 * köz … ulica, cesta, trg, put, obala …) with no lodging word — is not a lodging's name, so nothing
 * matches it (coordinator 2026-12-02: „Dákó utca” in Kecskemét ← ferenc.dako@h36.hu, a namesake
 * person's address taken on the street's name).
 */
export function isStreetName(name: string): boolean {
  if (!streetCache) {
    streetCache = new Set<string>();
    for (const l of allCountryLexicons()) for (const w of lexList(l.iso2, "chainKontaktStreetStopWords")) streetCache.add(placeKey(w));
  }
  const bare = name.split(/\s+[-–—|]\s+/)[0] ?? name;
  const words = foldWord(bare).split(/[^a-z0-9]+/).map(placeKey).filter(Boolean);
  const types = nameTypeWordSet();
  return words.some((w) => streetCache!.has(w)) && !words.some((w) => types.has(w));
}

let streetFormCache: { before: Set<string>; after: Set<string> } | null = null;
/**
 * The words of a lodging's name that are a STREET's or its TOWN's name, not the lodging's mark (coordinator
 * 2026-12-05, CONTRA_RULE 4 extended — the owner's page: „Zárda utcai Apartman”, Kaposvár ← zardadental@gmail.com, a
 * Zárda utca dental surgery's): the word(s) before a Hungarian street word („Zárda utcai”, „Kossuth Lajos utca”), after
 * a Croatian one („Ulica Matije Gupca”), and the town's adjective („Kaposvári”, „Egri”). Such a word is anyone's on
 * that street / in that town: a mailbox or a domain carrying it names nobody in particular. Pure.
 */
export function placeNameWords(name: string, city?: string | null): Set<string> {
  if (!streetFormCache) {
    const before = new Set<string>();
    const after = new Set<string>();
    for (const l of allCountryLexicons()) {
      for (const w of lexList(l.iso2, "chainKontaktStreetStopWords")) {
        const k = placeKey(w);
        if (!k) continue;
        // Hungarian: the name precedes the street word, which takes suffixes (utcai, útja, téri); others: it follows.
        if (l.iso2.toUpperCase() === "HU") for (const f of [k, `${k}i`, `${k}ja`, `${k}jai`]) before.add(f);
        else after.add(k);
      }
    }
    streetFormCache = { before, after };
  }
  const bare = name.split(/\s+[-–—|]\s+/)[0] ?? name;
  const words = foldWord(bare).split(/[^a-z0-9]+/).map(placeKey).filter(Boolean);
  const types = nameTypeWordSet();
  const out = new Set<string>();
  words.forEach((w, i) => {
    // The street word itself („utcai”) is no mark either.
    if (streetFormCache!.before.has(w) || streetFormCache!.after.has(w)) out.add(w);
    if (streetFormCache!.before.has(w)) {
      for (let j = i - 1; j >= Math.max(0, i - 2) && !types.has(words[j]!); j--) out.add(words[j]!);
    }
    if (streetFormCache!.after.has(w)) {
      for (let j = i + 1; j <= Math.min(words.length - 1, i + 2) && !types.has(words[j]!); j++) out.add(words[j]!);
    }
  });
  const c = city ? placeKey(city) : "";
  if (c.length >= 3) {
    // The town's adjective: kaposvar → kaposvari, eger → egri (the stem's last vowel dropped), pecs → pecsi. A town
    // ending in -i is its own adjective (Zamárdi): the town's name is already no mark (w !== cityKey).
    const stems = new Set([c, c.replace(/[aeiou](?=[^aeiou]+$)/, "")]);
    for (const w of words) if (w.endsWith("i") && stems.has(w.slice(0, -1))) out.add(w);
  }
  return out;
}

/** The words that identify THIS lodging: its name's words, minus lodging words, everyday name words and its own town. */
export function distinctiveNameWords(name: string, city?: string | null): string[] {
  if (isStreetName(name)) return [];
  const cityKey = city ? placeKey(city) : "";
  const lodging = nameTypeWordSet();
  const common = commonNameWordSet();
  const place = placeNameWords(name, city);
  return [
    ...new Set(
      foldWord(name)
        .split(/[^a-z0-9]+/)
        .map(placeKey)
        // a country's, region's, island's or the sea's name („Hotel Croatia”, „Dalmatia luxury villas”, „Villa Ivy Brac
        // Island” — HR-B 2026-12-05) names no particular lodging (the lexicons' mailboxPlaceWords)
        .filter((w) => w.length >= 4 && !lodging.has(w) && !isTypeCompound(w, lodging) && !common.has(w) && w !== cityKey && !place.has(w) && !isPlaceWord(w) && !/^[0-9]+$/.test(w)),
    ),
  ];
}

/**
 * A word made only of lodging-type words („kastelyszallo” = kastely + szallo) names no particular lodging: prod
 * 2026-12-03, „Kastélyszálló” took info@kastelyszallokhotelek.hu, a castle-hotel catalogue's address, as its own.
 */
export function isTypeCompound(w: string, types: ReadonlySet<string>): boolean {
  if (w.length < 6) return false;
  const ok: boolean[] = [true];
  for (let i = 1; i <= w.length; i++) {
    ok[i] = false;
    for (let j = Math.max(0, i - 24); j <= i - 3; j++) {
      if (ok[j] && types.has(w.slice(j, i))) {
        ok[i] = true;
        break;
      }
    }
  }
  return ok[w.length] === true;
}

/**
 * Does a text name this lodging — a distinctive word of its name, or the whole name? `whole`: a long
 * page (a portal list, a news page) must carry EVERY distinctive word (up to three): one everyday
 * word of a name — „Arany”, „Nature” — stands on any page.
 */
export function namesTheLodging(text: string, name: string, city?: string | null, whole = false): boolean {
  if (isStreetName(name)) return false;
  const t = placeKey(text);
  const words = distinctiveNameWords(name, city);
  const has = (w: string): boolean => t.includes(w) || (w.length >= 6 && w.endsWith("i") && t.includes(w.slice(0, -1)));
  if (words.length) return whole ? words.slice(0, 3).every(has) : words.some(has);
  // A name of everyday words only („Zöld Liget Vendégház”, „City Gardens Apartmanok Debrecen”): the
  // name itself, without a portal's room-type suffix („ - Two-Bedroom House”), or EVERY everyday word of
  // it, two or more of them, or one together with the lead's town (prod 2026-12-02: zoldligetvendeghaz@,
  // tisnocentral@ — the lodgings' own — would else have been lost; villasweetdreams5@ for „Villa Sweet
  // Holiday” still is not: „holiday” is missing).
  const bare = name.split(/\s+[-–—|]\s+/)[0] ?? name;
  const cityKey = city ? placeKey(city) : "";
  const lodging = nameTypeWordSet();
  const place = placeNameWords(name, city);
  const everyday = [
    ...new Set(
      foldWord(bare)
        .split(/[^a-z0-9]+/)
        .map(placeKey)
        .filter((w) => w.length >= 4 && !lodging.has(w) && !isTypeCompound(w, lodging) && w !== cityKey && !place.has(w) && !/^[0-9]+$/.test(w)),
    ),
  ];
  // A name of lodging-type words only („Kastélyszálló”, „Vendégház”) names no lodging, whole or in part. Nor does
  // ONE everyday word (coordinator 2026-12-05: „Otthon”, Kaposvár ← otthon@pannonmento.hu, a care home's — „otthon”,
  // „home”, „fészek” stand in any name): only the whole name with its lodging word („Central Lodge” on a page) names
  // it, never the bare word — and an address never (mailboxNamesLodging, singleEverydayName).
  if (!everyday.length) return false;
  const joined = placeKey(bare);
  if (joined.length >= 6 && t.includes(joined) && !place.size && (everyday.length >= 2 || joined !== everyday[0])) return true;
  if (everyday.length < 2) {
    // The whole name without its own town („Central Lodge Székesfehérvár” → „Central Lodge”), lodging word kept.
    const noTown = foldWord(bare).split(/[^a-z0-9]+/).map(placeKey).filter((w) => w && w !== cityKey).join("");
    return noTown.length >= 6 && noTown !== everyday[0] && !place.size && t.includes(noTown);
  }
  return everyday.every(has);
}

/**
 * How many words of the name — without its own town and a portal's room-type suffix („ - Two-Bedroom
 * House”), three letters or more — a text carries. The name's own lodging word counts too when the
 * text repeats it: pimpovendeghaz@ carries the whole „Pimpó Vendégház”, ljubica@ one bare word of
 * „Apartmani Ljubica”.
 */
export function nameWordsIn(text: string, name: string, city?: string | null): number {
  if (isStreetName(name)) return 0;
  const t = placeKey(text);
  const cityKey = city ? placeKey(city) : "";
  const bare = name.split(/\s+[-–—|]\s+/)[0] ?? name;
  const place = placeNameWords(name, city);
  const words = [
    ...new Set(
      foldWord(bare)
        .split(/[^a-z0-9]+/)
        .map(placeKey)
        .filter((w) => w.length >= 3 && w !== cityKey && !place.has(w) && !/^[0-9]+$/.test(w)),
    ),
  ];
  return words.filter((w) => t.includes(w) || (w.length >= 6 && w.endsWith("i") && t.includes(w.slice(0, -1)))).length;
}

/** Does a text name the lead's town? */
export function namesTheTown(text: string, city: string | null | undefined): boolean {
  const c = city ? placeKey(city) : "";
  return c.length >= 3 && placeKey(text).includes(c);
}

/**
 * A name whose only mark is ONE everyday word („Otthon”, „Otthon Apartman”, „Home Vendégház”): no distinctive word
 * and fewer than two everyday ones. Its name match proves nothing (coordinator 2026-12-05: otthon@pannonmento.hu, a
 * care home's address, was taken for the Kaposvár „Otthon” on the name and the town).
 */
export function singleEverydayName(name: string, city?: string | null): boolean {
  if (distinctiveNameWords(name, city).length) return false;
  const bare = name.split(/\s+[-–—|]\s+/)[0] ?? name;
  const cityKey = city ? placeKey(city) : "";
  const lodging = nameTypeWordSet();
  const place = placeNameWords(name, city);
  // Every word but the lodging-type ones, the town and a street's: exactly one, and an everyday one („Villa Ana”,
  // „Panoramic Art Apartment” are not: „ana”, „art” are words of their own).
  const rest = new Set(
    foldWord(bare)
      .split(/[^a-z0-9]+/)
      .map(placeKey)
      .filter((w) => w.length >= 2 && !lodging.has(w) && !isTypeCompound(w, lodging) && w !== cityKey && !place.has(w) && !/^[0-9]+$/.test(w)),
  );
  return rest.size === 1 && commonNameWordSet().has([...rest][0]!);
}

/** A postal address on a page or of a lead: the street name's key (its last word) and its house number(s). */
export interface PostalAddress {
  readonly street: string;
  /** The street name's words (up to three; „Kossuth Lajos” → kossuth, lajos) and its last two joined („ujkapu”). */
  readonly words: readonly string[];
  readonly numbers: readonly number[];
  /** Where it stands in the folded text (for the town test around it). */
  readonly at: number;
}

/**
 * The address rule's version (addressConflict, namedAsLodging — coordinator 2026-12-05). The runner judges a
 * portal / named_web evidence stamped with an older one again (it re-reads the stored page). Rule 2: the address's own
 * domain read as the lodging's site (own_domain off the lead's website) obeys it too, and a single everyday name
 * there needs the lead's own street (recepcio@centralvendeghaz.hu on „Central Studio Apartment”).
 * Rule 3: the address's own domain naming another settlement and not the lead's town (otherSettlementNamed) is another
 * place's — a portal / named_web evidence on such a domain is judged again (borostyan-panzio.hu → Debrecen).
 * Rule 4 (HR-B 2026-12-05): on a third party's page the lead's town must stand beside the address or the name (townNearAddress,
 * not a site frame's region), a site's own contact page shows no lodging's address (siteContactPage), a labelled address in
 * another settlement and a given-name-only name are no tie — every portal / named_web evidence is read again.
 * Rule 6 (QA-3 2026-12-06, dlhv.hr/contact-us for „Room Dioklecijan”): on a third party's page a lead with a street or a
 * phone is tied by its name only together with one of them — every portal / named_web evidence is read again.
 * Rule 7 (HR-B 2026-12-07, Apartman Maja, Pula — „Tršćanska ul. 13”): the lead's own address in a bare form (leadPostalAddress:
 * a street suffix, no street word) is a street too — such a lead's portal / named_web evidence is read again; any
 * other is stamped unread.
 */
export const ADDRESS_RULE = 7;
/**
 * The address rule the gates hold below (staleEvidenceWhy, contradictionHold): rule 7 touches only a bare-form address's
 * lead, whose evidence the runner reads again (2 of 271 fell on prod 12-07, none queued) — every other row is stamped,
 * so the gates do not hold ~1800 rows until then.
 */
export const ADDRESS_HOLD_RULE = 6;
/**
 * NAMED_SITE_RULE (QA-3 2026-12-07, Hajós Ház): a named_site evidence stamped below it is judged again — the own site
 * showing ANOTHER address is the lodging's word against a name match.
 */
export const NAMED_SITE_RULE = 1;
/** OWN_SITE_TIE_RULE (ownSiteIsLodgings; 8: webmakerAddress; 9: whole name = every non-type word; 10: copyright credit): own_site / own_domain evidence stamped below it is judged again. */
export const OWN_SITE_TIE_RULE = 10;

let streetReCache: { hu: RegExp; other: RegExp } | null = null;
function streetRes(): { hu: RegExp; other: RegExp } {
  if (streetReCache) return streetReCache;
  const hu = new Set<string>(["u", "krt", "korut", "fasor", "rakpart", "setany", "lakotelep", "dulo"]);
  const other = new Set<string>();
  for (const l of allCountryLexicons()) {
    for (const w of lexList(l.iso2, "chainKontaktStreetStopWords")) {
      const k = foldWord(w).replace(/[^a-z]/g, "");
      if (k) (l.iso2.toUpperCase() === "HU" ? hu : other).add(k);
    }
  }
  const alt = (s: Set<string>): string => [...s].sort((a, b) => b.length - a.length).join("|");
  // Hungarian: „Petőfi u. 7-9”, „Füredi utca 53/A”; others: „ulica Kralja Tomislava 5”, „Obala 12”.
  streetReCache = {
    hu: new RegExp(`((?:[a-z]+\\.?\\s+){0,2}[a-z]+\\.?)\\s+(?:${alt(hu)})\\b\\.?\\s*(\\d{1,4})(?:\\s*[-–]\\s*(\\d{1,4}))?`, "g"),
    other: new RegExp(`\\b(?:${alt(other)})\\b\\.?\\s+((?:[a-z]{2,}\\s+){0,2}[a-z]{3,})\\s+(\\d{1,4})(?:\\s*[-–]\\s*(\\d{1,4}))?`, "g"),
  };
  return streetReCache;
}

// PAGE-TEXT MEMO (gyűjtők hatékonysága, 2026-12-08): a batch matcher (ops/lanc/kontakt-tz/tz-match.mts) tests the same
// index page against thousands of leads, and postalAddresses — the street regex over the whole page — took ~820 of its
// ~1 015 CPU seconds a run. While the memo is on, a text's addresses are kept (the same values the plain call returns;
// measured: the run's candidates byte-identical, CPU 1 015 → 353 s, peak RAM unchanged). Off by default: a server
// process never holds page texts.
let postalMemo: Map<string, PostalAddress[]> | null = null;
const POSTAL_MEMO_MAX = 50000;
export function memoizePageTexts(on = true): void {
  postalMemo = on ? new Map() : null;
}

/** The postal addresses (street + house number) a text shows, folded (no accents, lower case). */
export function postalAddresses(text: string): PostalAddress[] {
  if (!postalMemo) return postalAddressesOf(text);
  // the memo hands out one array per text: callers only read it (filter / some / for-of), never change it
  const key = text ?? "";
  const hit = postalMemo.get(key);
  if (hit) return hit;
  if (postalMemo.size >= POSTAL_MEMO_MAX) postalMemo.clear();
  const v = postalAddressesOf(key);
  postalMemo.set(key, v);
  return v;
}
function postalAddressesOf(text: string): PostalAddress[] {
  const t = foldWord(text ?? "");
  const out: PostalAddress[] = [];
  const nums = (a: string, b: string | undefined): number[] => {
    const x = Number(a);
    const y = b ? Number(b) : x;
    if (y < x || y - x > 20) return [x];
    return Array.from({ length: y - x + 1 }, (_, i) => x + i);
  };
  const { hu, other } = streetRes();
  // An initial („Hunyadi J. út”, „Kazinczy F. utca”) is no street word.
  const words = (g: string): string[] => g.trim().split(/\s+/).map((w) => placeKey(w.replace(/\./g, ""))).filter((w) => w.length >= 2);
  for (const m of t.matchAll(hu)) {
    const w = words(m[1]!);
    out.push({ street: w[w.length - 1] ?? "", words: w, numbers: nums(m[2]!, m[3]), at: (m.index ?? 0) + m[0].length - m[0].trimStart().length });
  }
  for (const m of t.matchAll(other)) {
    const w = words(m[1]!);
    out.push({ street: w[w.length - 1] ?? "", words: w, numbers: nums(m[2]!, m[3]), at: m.index ?? 0 });
  }
  return out.filter((a) => a.street.length >= 2);
}

/**
 * Does a page show a postal address in the lead's town that is NOT the lead's (another street, or the same street
 * with another house number)? Then the page is another place's — the address on it is rejected (coordinator
 * 2026-12-05: otthon@pannonmento.hu on the care home's page, Füredi u. 53, for the „Otthon” at Petőfi u. 7-9). An
 * address counts only with the lead's town within 80 characters (a portal's own seat in its footer is not the
 * lodging's); a page that also shows the lead's own address is no conflict. Unknown lead address → none.
 */
export function addressConflict(
  text: string,
  lead: { readonly address?: string | null; readonly city?: string | null; readonly email?: string | null; readonly name?: string },
): boolean {
  const mine = postalAddresses(lead.address ?? "")[0];
  if (!mine) return false;
  const t = foldWord(text ?? "");
  const c = lead.city ? placeKey(lead.city) : "";
  if (c.length < 3) return false;
  // Only an address beside the address or the lodging's name (300 characters) is the page's word on THIS lodging: a
  // town's list of lodgings shows the others' addresses too (prod 2026-12-05: balatonmariafurdo.hu/maganszallasok).
  const marks: number[] = [];
  const e = normEmail(lead.email);
  if (e) for (let i = t.indexOf(e); i >= 0; i = t.indexOf(e, i + 1)) marks.push(i);
  const bare = (lead.name ?? "").split(/\s+[-–—|]\s+/)[0] ?? "";
  for (const w of distinctiveNameWords(bare, lead.city).slice(0, 3)) for (let i = t.indexOf(w); i >= 0; i = t.indexOf(w, i + 1)) marks.push(i);
  const near = (a: PostalAddress): boolean => !marks.length || marks.some((i) => Math.abs(i - a.at) <= 300);
  const inTown = postalAddresses(text).filter((a) => near(a) && placeKey(t.slice(Math.max(0, a.at - 80), a.at + 80)).includes(c));
  if (!inTown.length) return false;
  return !inTown.some((a) => sameAddress(a, mine, lead.city));
}

/** Does a page show the lead's phone (its last 8 digits, in any spacing)? */
export function showsLeadPhone(text: string, phone: string | null | undefined): boolean {
  const d = (phone ?? "").replace(/\D/g, "");
  if (d.length < 8) return false;
  return (text ?? "").replace(/\D/g, "").includes(d.slice(-8));
}

/**
 * OWN_SITE_TIE_RULE (QA-2 2026-12-05: „Pannonia Vintage Apartment”, Pannonia u. 44 — its guessed website pannonianyp.hu
 * is a pension fund's, kuldott@ was taken as own_domain): a site taken for the lodging's own vouches only when its pages
 * speak of lodging (hasLodgingWord) AND show the lead's address, its phone or its WHOLE name — one word of the name, or a
 * street's, is not enough.
 */
export function ownSiteIsLodgings(text: string, lead: { readonly name: string; readonly address?: string | null; readonly city?: string | null; readonly phone?: string | null }): boolean {
  const whole = wholeNameOn(text, lead.name);
  // (the whole name shown, itself carrying a lodging word — „Apartmani Mia”, „Room Dioklecijan” — speaks of lodging)
  const typed = whole && foldWord(lead.name).split(/[^a-z0-9]+/).map(placeKey).some((w) => nameTypeWordSet().has(w));
  return (hasLodgingWord(text) || typed) && (showsLeadAddress(text, lead) || showsLeadPhone(text, lead.phone) || whole);
}

/**
 * The lead's own street address. Its address field IS one, so the forms a page's text would not be read as an address
 * by count too (HR-B 12-07: „Tršćanska ul. 13”, „Vukovarska 1a”, „Drače 20” — most Croatian addresses carry no street
 * word before the name; without this such a lead counted as street-less, and a third party's page naming „Maja” tied
 * „Apartman Maja”, Pula, Tršćanska ul. 13, to another house's address). The first comma part that is a name and a
 * number (the town and the postcode parts are skipped).
 */
export function leadPostalAddress(address: string | null | undefined, city?: string | null): PostalAddress | null {
  const p = postalAddresses(address ?? "")[0];
  if (p) return p;
  const c = city ? placeKey(city) : "";
  for (const part of foldWord(address ?? "").split(",")) {
    const m = /^\s*((?:[a-z]+\.?\s+){0,3}?[a-z]{3,})\.?\s+(?:(?:ul|ulica|cesta|put|trg|obala)\.?\s+)?(\d{1,4})\s*[a-z]?\s*$/.exec(part.trim());
    if (!m) continue;
    const words = m[1]!.split(/\s+/).map((w) => placeKey(w.replace(/\./g, ""))).filter((w) => w.length >= 2 && !["ul", "ulica", "cesta", "put", "trg", "obala"].includes(w));
    const street = words[words.length - 1] ?? "";
    if (street.length < 3) continue;
    return { street, words, numbers: [Number(m[2])], at: 0 };
  }
  return null;
}

/** Does a page show the lead's own street (and, when both give one, its house number)? */
export function showsLeadAddress(text: string, lead: { readonly address?: string | null; readonly city?: string | null; readonly name?: string }): boolean {
  const mine = leadPostalAddress(lead.address, lead.city);
  if (!mine) return false;
  if (postalAddresses(text).some((a) => sameAddress(a, mine, lead.city))) return true;
  // the same bare form on the page: the lead's street word, (ul.,) the house number (Tršćanska ul. 13, Vukovarska 1a)
  const t = foldWord(text ?? "");
  const re = new RegExp(`(?:^|[^a-z])${mine.street}\\.?\\s+(?:(?:ul|ulica)\\.?\\s+)?(\\d{1,4})(?![0-9])`, "g");
  for (const m of t.matchAll(re)) if (mine.numbers.includes(Number(m[1]))) return true;
  // (a bare-form address only — a Hungarian „Petőfi u. 7” lead is never tied by „Petőfi” beside „Petőfi u. 30”)
  // the street shown with no house number, as a portal's card gives it („Olaf Wendlandt - Apartmani - Karbuni”, the
  // lead at Karbuni 80) — as sameAddress takes a number-less side; not a short word, the town's name or a word of the
  // lodging's own name („Apartmani Tustica”, Tustica 57: the name is no address)
  const c = lead.city ? placeKey(lead.city) : "";
  const nameWords = new Set(foldWord(lead.name ?? "").split(/[^a-z0-9]+/).map(placeKey));
  if (!postalAddresses(lead.address ?? "").length && mine.street.length >= 5 && mine.street !== c && !nameWords.has(mine.street)) {
    const bare = new RegExp(`(?:^|[^a-z])${mine.street}(?![a-z])(?!\\.?\\s*(?:(?:ul|ulica)\\.?\\s+)?\\d)`);
    if (bare.test(t)) return true;
  }
  return false;
}

function sameAddress(a: PostalAddress, b: PostalAddress, city?: string | null): boolean {
  // „Kossuth u.” = „Kossuth Lajos u.”, „Újkapu u.” = „Új Kapu u.”: a word or the last two joined, shared.
  const keys = (x: PostalAddress): Set<string> => {
    // The town's name before the street („Kaposvár, Petőfi u.”) is no street word.
    const c = city ? placeKey(city) : "";
    // A family name's old spelling ends in -y for -i („Lónyay” = „Lónyai”, „Teleky” = „Teleki”).
    const ws = x.words.filter((w) => w !== c).map((w) => w.replace(/y$/, "i"));
    const s = new Set(ws.filter((w) => w.length >= 3));
    if (ws.length >= 2) s.add(ws.slice(-2).join(""));
    s.add(x.street.replace(/y$/, "i"));
    return s;
  };
  const ka = keys(a);
  const kb = keys(b);
  if (![...ka].some((k) => kb.has(k))) return false;
  return !a.numbers.length || !b.numbers.length || a.numbers.some((n) => b.numbers.includes(n));
}

/** Booking / room / lodging words beside a name on a page (with the lexicon's lodging words, hasLodgingWord). */
const AS_LODGING_WORDS = ["szallas", "foglal", "szoba", "booking", "book now", "room", "accommodation", "smjestaj", "rezerv", "unterkunft", "zimmer", "nocenje", "haus", "kamp", "camp", "kuca", "vila", "sobe"];

/**
 * Does a page name THIS lodging AS a lodging — a word of its name with a lodging, room or booking word within 60
 * characters? Without the lead's own street on the page, the town alone ties nothing (coordinator 2026-12-05).
 */
export function namedAsLodging(text: string, name: string, city?: string | null): boolean {
  const t = foldWord(text ?? "").replace(/\s+/g, " ");
  const bare = name.split(/\s+[-–—|]\s+/)[0] ?? name;
  let words = distinctiveNameWords(bare, city);
  if (!words.length) {
    const lodging = nameTypeWordSet();
    words = foldWord(bare).split(/[^a-z0-9]+/).map(placeKey).filter((w) => w.length >= 4 && !lodging.has(w) && !isTypeCompound(w, lodging));
  }
  for (const w of words.slice(0, 3)) {
    for (const m of t.matchAll(new RegExp(w.replace(/[^a-z0-9]/g, ""), "g"))) {
      const i = m.index ?? 0;
      const win = t.slice(Math.max(0, i - 60), i + w.length + 60);
      if (hasLodgingWord(win) || AS_LODGING_WORDS.some((x) => win.includes(x))) return true;
    }
  }
  return false;
}

/**
 * The address rule on a third party's page that showed the address and named the town (and the lodging, or the
 * address carries its name): no other address of the town on it, and — unless it shows the lead's own street — it
 * names the lodging as a lodging.
 */
export function townPageTies(raw: string, lead: EvidenceLead): boolean {
  if (addressConflict(raw, lead)) return false;
  // The page's own address label puts the place in another settlement (labelledAddressElsewhere).
  if (labelledAddressElsewhere(raw, lead)) return false;
  if (showsLeadAddress(raw, lead)) return true;
  // The lead's own phone on the page ties it (NAME_PLACE_RULE).
  if (showsLeadPhone(raw, lead.phone)) return true;
  // NAME_PLACE_RULE (QA-2/3 2026-12-06: „Dózsa Vendégház” ← Dózsa György u. 149 on the Kék Lagúna's page; „Vila Vela
  // Stina” ← the bay Vela Stiniva on another house's): a word of the name standing on the page as a STREET's name is no
  // name match — the street names are cut before the name is looked for; and a lead with neither a street nor a phone is
  // tied only by its WHOLE name as one phrase.
  const text = withoutStreetNames(raw);
  const hasStreet = !!leadPostalAddress(lead.address, lead.city);
  const hasPhone = (lead.phone ?? "").replace(/\D/g, "").length >= 8;
  if (!hasStreet && !hasPhone && !wholePhraseOn(text, lead.name) && !wholeNameInMailbox(lead.email, lead.name)) return false;
  // THIRD-PARTY NAME RULE (QA-3 2026-12-06: dlhv.hr/contact-us, a hotel group's page naming its „Hotel Dioklecijan”, for
  // „Room Dioklecijan”, Reićeva ul. 8, +385 92 412 2651): on a third party's page a name match ties a lead that HAS a
  // street or a phone only together with one of them (shown above) — the name alone is a namesake's.
  if (hasStreet || hasPhone) return false;
  // One bare word, no lodging word („Okit”): only the lead's own street ties it (bareSingleName).
  if (bareSingleName(lead.name, lead.city)) return false;
  // A name whose only marks are given names („Apartman Renata”) is named by any owner of that first name: the page must
  // carry the WHOLE name („Klára Vendégház”), or the lead's own street ties it (HR-A 2026-12-05: tz-milna.hr's Amare
  // apartments, owner „Ime: Renata”, took silic.renata@ for „Apartman Renata”).
  if (givenNameOnly(lead.name, lead.city) && !wholeNameOn(text, lead.name) && !wholeNameInMailbox(lead.email, lead.name)) return false;
  return namedAsLodging(text, lead.name, lead.city);
}

/** The mailbox carries the lodging's whole name (klaravendeghaz@ for „Klára Vendégház”). */
function wholeNameInMailbox(email: string | null | undefined, name: string): boolean {
  const local = normEmail(email).split("@")[0]?.replace(/[^a-z0-9]/g, "") ?? "";
  const k = foldWord((name.split(/\s+[-–—|]\s+/)[0] ?? name).trim()).replace(/[^a-z0-9]/g, "");
  return k.length >= 6 && local.includes(k);
}

/** The text with the street names of its postal addresses blanked („Dózsa György u. 149” → „u. 149”), folded. */
export function withoutStreetNames(text: string): string {
  const t = foldWord(text ?? "").split("");
  const flat = t.join("");
  for (const a of postalAddresses(text)) {
    const end = Math.min(flat.length, a.at + 80);
    for (const w of a.words) {
      const i = flat.slice(a.at, end).search(new RegExp(`\\b${w.replace(/[^a-z0-9]/g, "")}`));
      if (i < 0) continue;
      for (let j = a.at + i; j < Math.min(end, a.at + i + w.length); j++) t[j] = " ";
    }
  }
  return t.join("");
}

/**
 * The lodging's whole name (before a „ - ” suffix) as one phrase on the page — its words in order, a lodging-type word
 * matching any form of one („Apartman Paula” for „Apartmani Paula”).
 */
function wholePhraseOn(text: string, name: string): boolean {
  const bare = (name.split(/\s+[-–—|]\s+/)[0] ?? name).trim();
  const types = nameTypeWordSet();
  const isType = (w: string): boolean => types.has(w) || isTypeCompound(w, types);
  const want = foldWord(bare).split(/[^a-z0-9]+/).map(placeKey).filter(Boolean);
  if (want.join("").length < 5 || want.every(isType)) return false;
  const toks = foldWord(text ?? "").split(/[^a-z0-9]+/).map(placeKey).filter(Boolean);
  for (let i = 0; i + want.length <= toks.length; i++) {
    if (want.every((w, j) => (isType(w) ? isType(toks[i + j]!) : toks[i + j] === w))) return true;
  }
  return false;
}

/**
 * The phones shown within 300 characters of the address on a page (8+ digits, any spacing), as their last 8 digits.
 */
function phonesNear(text: string, email: string): string[] {
  const t = text ?? "";
  const i = t.toLowerCase().indexOf(email.toLowerCase());
  if (i < 0) return [];
  const win = t.slice(Math.max(0, i - 300), i + email.length + 300);
  return [...win.matchAll(/\+?\d[\d\s()/.-]{7,18}\d/g)].map((m) => m[0].replace(/\D/g, "")).filter((d) => d.length >= 8 && d.length <= 13).map((d) => d.slice(-8));
}

/**
 * PHONE CONTRADICTION (QA-3 2026-12-06: visitjelsa.hr's „Apartmani Šer Zane” card, +385 91 765 8205, for „Vila Vela
 * Stina”, +385 95 790 1864): a third party's page showing a phone next to the address, none of them the lead's, is
 * another house's. Unknown lead phone → none.
 */
export function phoneContradicts(text: string, email: string, phone: string | null | undefined): boolean {
  const mine = (phone ?? "").replace(/\D/g, "");
  if (mine.length < 8) return false;
  const near = phonesNear(text, email);
  return near.length > 0 && !near.includes(mine.slice(-8));
}

/**
 * A portal card whose URL slug names ANOTHER lodging (QA-1 2026-12-06: tripingguide.com/view-hotel?guesthouse-tea-croatia
 * for „Room Dioklecijan”): the slug carries a lodging-type word and a distinctive word, none of them the lead's.
 */
export function foreignSlug(url: string, lead: { readonly name: string; readonly city?: string | null }): boolean {
  let slug = "";
  try {
    const u = new URL(url);
    const segs = u.pathname.split("/").filter(Boolean);
    slug = /^[a-z0-9-]+$/i.test(u.search.slice(1)) ? u.search.slice(1) : segs[segs.length - 1] ?? "";
    // a script's file name is no slug (szallas.php?szallas=3952&nev=Aranka+Apartman — prod 12-06): the name parameter is
    const named = u.searchParams.get("nev") ?? u.searchParams.get("name") ?? u.searchParams.get("naziv");
    if (/\.(php|aspx?|html?|jsp|cgi)$/i.test(slug)) slug = named ?? "";
  } catch {
    return false;
  }
  const toks = foldWord(decodeURIComponent(slug)).split(/[^a-z0-9]+/).map(placeKey).filter((w) => w.length >= 3 && !/^[0-9]+$/.test(w));
  const types = nameTypeWordSet();
  if (!toks.some((w) => types.has(w) || isTypeCompound(w, types))) return false;
  const own = new Set(foldWord(lead.name).split(/[^a-z0-9]+/).map(placeKey));
  const cityKey = lead.city ? placeKey(lead.city) : "";
  const marks = toks.filter((w) => !types.has(w) && !isTypeCompound(w, types) && !isPlaceWord(w) && w !== cityKey && !COUNTRY_SLUG_WORDS.has(w));
  // a slug word that is the start of a name word, or the name word the start of it, is the lead's („nelly-s-apartman” for
  // „Nellys”, prod 12-06)
  const ownWord = (w: string): boolean => own.has(w) || [...own].some((o) => o.length >= 4 && w.length >= 4 && (o.startsWith(w) || w.startsWith(o)));
  return marks.length > 0 && !marks.some(ownWord);
}
const COUNTRY_SLUG_WORDS = new Set(["croatia", "hrvatska", "hungary", "magyarorszag", "austria", "slovenia", "italy", "germany", "split", "dalmatia"]);

/**
 * An affiliate guide page (tripingguide, „View on Booking.com”): three or more links to a booking site — a third party's
 * card of the lodging, never its own site (QA-1 2026-12-06).
 */
export function affiliateGuidePage(html: string): boolean {
  return (html.match(/href=["'][^"']*(booking\.com|agoda\.com|expedia\.|hotels\.com)[^"']*["']/gi) ?? []).length >= 3;
}

/**
 * An INTERMEDIARY'S PAGE (QA-2 2026-12-06: harkany.cz, ThermalTravel — a Czech agency selling Hotel Divina, Xavin Hotel,
 * Apartman Lili …, taken as „Fasor üdülő”'s own domain): it offers several lodgings by name — three or more names of
 * kinds, a hotel among them (four or more names). A lodging's own site names its own units with one kind. Not the lead's own site: judged as a third party (portal rules).
 */
export function multiLodgingPage(text: string, lead: { readonly name: string }): boolean {
  const types = nameTypeWordSet();
  const isType = (w: string): boolean => types.has(w) || isTypeCompound(w, types);
  const own = new Set(foldWord(lead.name).split(/[^a-z0-9]+/).map(placeKey));
  // the page's words with their case: a lodging's NAME is capitalised beside its type word („Hotel Divina”,
  // „Xavin Hotel”, „Apartman Lili”); a lowercase neighbour is running text („családias hangulatú szállodája”, „3 csillagos
  // szállodánk” on hotel-family.hu — prod 12-06, its own site taken for a seller's)
  const raw = (text ?? "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const toks = raw.map((w) => placeKey(foldWord(w)));
  const capital = raw.map((w) => /^\p{Lu}/u.test(w) && !/^\p{Lu}+$/u.test(w));
  const names = new Set<string>();
  const kinds = new Set<string>();
  const kindOf = (w: string): string => (/^(hotel|szalloda|hostel)/.test(w) ? "hotel" : /^(apartm|studio)/.test(w) ? "apartment" : /^(panzio|penzion|pension|guesthouse|vendeghaz)/.test(w) ? "guesthouse" : "");
  for (let i = 0; i < toks.length; i++) {
    // the plain type word only — a compound („Hotelünk”, „hotelszoba”) is running text
    if (!types.has(toks[i]!)) continue;
    // the lodging's own name beside it („Sástó Hotel”): its own mention, not an offer
    if (own.has(toks[i - 1] ?? "") || own.has(toks[i + 1] ?? "")) continue;
    for (const j of [i + 1, i - 1]) {
      const w = toks[j];
      if (!w || w.length < 3 || isType(w) || /^[0-9]+$/.test(w) || own.has(w) || isPlaceWord(w)) continue;
      if (!capital[j]) continue;
      const k = kindOf(toks[i]!);
      if (k && !names.has(w)) {
        names.add(w);
        kinds.add(k);
      }
      break;
    }
  }
  // several named offers of a HOTEL beside other kinds — a seller's list (a lodging's own site names its own units with
  // one kind; blind check 12-06: apartments-grozdana.com, antalto.hu, ac-marko.com are not)
  return names.size >= 4 && kinds.size >= 2 && kinds.has("hotel");
}

/** The lodging's whole name (before a „ - ” suffix), folded, as one phrase on the page. */
function wholeNameOn(text: string, name: string): boolean {
  const bare = (name.split(/\s+[-–—|]\s+/)[0] ?? name).trim();
  const k = foldWord(bare).replace(/[^a-z0-9]+/g, " ").trim();
  const flat = ` ${foldWord(text ?? "").replace(/[^a-z0-9]+/g, " ")} `;
  if (k.length >= 5 && flat.includes(` ${k} `)) return true;
  // …or a given name of it right beside a lodging-type word, in any form („Apartman Paula” for „Apartmani Paula”, „Villa
  // Ana”) — never the bare first name of a person („Ime: Renata”)
  const types = nameTypeWordSet();
  const words = distinctiveNameWords(bare);
  const toks = flat.trim().split(" ").map(placeKey);
  // Every other word of the name is on the page too: only the lodging-type word may differ (QA-1 12-13: „Tisza Kuckó”,
  // Szeged, was tied to tiszahotel.hu by „Tisza Hotel” — the name's own „Kuckó” nowhere on it).
  const have = new Set(toks);
  const rest = foldWord(bare).split(/[^a-z0-9]+/).map(placeKey).filter((w) => w.length >= 2 && !types.has(w) && !isTypeCompound(w, types) && !/^[0-9]+$/.test(w));
  if (!rest.every((w) => have.has(w))) return false;
  return toks.some((w, i) => words.includes(w) && ((i > 0 && types.has(toks[i - 1]!)) || (i + 1 < toks.length && types.has(toks[i + 1]!))));
}

/**
 * A name of ONE bare word and no lodging-type word („Okit”, „Versi”): a hill's, a family's or a club's name as much as a
 * lodging's — a page naming it ties it only with the lead's own street (QA-2 2026-12-05: „Okit”, Vodice, an Interhome house
 * named after a hill, took ak.okit.vodice@, an athletics club's address).
 */
export function bareSingleName(name: string, city?: string | null): boolean {
  const bare = name.split(/\s+[-–—|]\s+/)[0] ?? name;
  const cityKey = city ? placeKey(city) : "";
  const types = nameTypeWordSet();
  const ws = foldWord(bare).split(/[^a-z0-9]+/).map(placeKey).filter((w) => w.length >= 2 && w !== cityKey && !/^[0-9]+$/.test(w));
  return ws.length === 1 && !types.has(ws[0]!) && !isTypeCompound(ws[0]!, types);
}

const EN_ORG_WORDS = ["club", "association", "school", "church", "parish", "municipality", "foundation", "federation", "academy", "kindergarten", "society"];
let orgCache: Set<string> | null = null;
/** Words of a non-lodging organisation (club, association, school, church, municipality …): the lexicons' orgPageWords. */
function orgWordSet(): Set<string> {
  if (orgCache) return orgCache;
  const s = new Set<string>(EN_ORG_WORDS);
  for (const l of allCountryLexicons()) for (const w of lexList(l.iso2, "orgPageWords")) s.add(placeKey(w));
  orgCache = s;
  return s;
}

/**
 * A page that presents a NON-LODGING ORGANISATION (QA-2 2026-12-05: akokit-vodice.com/kontakt, „ATLETSKI KLUB OKIT-VODICE”):
 * its head (the first 300 characters) carries an organisation word the lodging's name does not, and no lodging-type word.
 * Its address is the organisation's — never a lodging's. Returns the word or null.
 */
export function organisationPage(text: string, lead: { readonly name: string }): string | null {
  const toks = foldWord(text ?? "").slice(0, 300).split(/[^a-z0-9]+/).map(placeKey).filter(Boolean);
  const own = new Set(foldWord(lead.name).split(/[^a-z0-9]+/).map(placeKey));
  const org = orgWordSet();
  const hit = toks.find((t) => org.has(t) && !own.has(t));
  if (!hit) return null;
  const types = nameTypeWordSet();
  return toks.some((t) => types.has(t)) ? null : hit;
}

/** Holiday-home agencies: a lead whose website is one of their listings is the agency's object, not an owner's site. */
const AGENCY_LABELS = new Set(["interhome", "novasol", "e-domizil", "edomizil", "belvilla", "casamundo", "dansommer", "atraveo", "holidu", "hometogo", "fewo-direkt", "vrbo", "homeaway", "tuivillas", "villaforyou"]);
/**
 * An AGENCY'S HOLIDAY HOME (QA-2 2026-12-05: „Okit”, website interhome.cz/HR4400.205.1): the owner is reached through the
 * agency; no third party found by a name match is its contact. Only its own Maps / OSM card's address proves one.
 */
export function agencyLead(lead: { readonly website?: string | null }): boolean {
  const label = siteOf(hostOf(lead.website)).split(".")[0] ?? "";
  return AGENCY_LABELS.has(label);
}

/** Every distinctive word of the name is a given name (givenNameSet): „Apartman Renata”, „Villa Ana Marija”. */
export function givenNameOnly(name: string, city?: string | null): boolean {
  const bare = name.split(/\s+[-–—|]\s+/)[0] ?? name;
  const words = distinctiveNameWords(bare, city);
  const given = givenNameSet();
  return words.length > 0 && words.every((w) => given.has(w));
}

/**
 * THE PAGE'S OWN ADDRESS LABEL NAMES ANOTHER SETTLEMENT („Adresa kapaciteta: Kargadur 3, Bobovišće” for a Supetar lead —
 * HR-A 2026-12-05; the lead's town stood only in an „Ambulanta Supetar” line). A label („adresa”, „address”, „adresse”,
 * „anschrift”, „cím”, „indirizzo”, „lokacija” + colon) followed within 80 characters by a settlement of the lead's country
 * other than the lead's town, while no labelled address names the lead's town; with the address on the page, only the
 * labels within 600 characters of it count (a list's other places). Returns the settlement or null.
 */
export function labelledAddressElsewhere(
  text: string,
  lead: { readonly city?: string | null; readonly country?: string | null; readonly email?: string | null },
): string | null {
  const mine = lead.city ? placeKey(lead.city) : "";
  if (mine.length < 3) return null;
  const t = foldWord(text ?? "");
  const e = normEmail(lead.email);
  const marks: number[] = [];
  if (e) for (let i = t.indexOf(e); i >= 0; i = t.indexOf(e, i + 1)) marks.push(i);
  let other: string | null = null;
  for (const m of t.matchAll(/\b(?:adresa(?: kapaciteta| objekta| smjestaja)?|address|adresse|anschrift|cim|indirizzo|lokacija)\s*:\s*([^|·•\n]{0,80})/g)) {
    const at = m.index ?? 0;
    if (marks.length && !marks.some((i) => Math.abs(i - at) <= 600)) continue;
    // the address only: up to the next label („… Bobovišće Telefon: …”) or an e-mail address
    const seg = (m[1] ?? "").split(/\s[a-z]+\s*:|\S+@\S+/)[0] ?? "";
    if (placeKey(seg).includes(mine)) return null;
    if (other) continue;
    for (const w of seg.matchAll(/[a-z]+(?:[ -][a-z]+)?/g)) {
      const ws = w[0].split(/[ -]/);
      for (const k of [ws[0]!, ws.length > 1 ? w[0] : ""]) {
        if (k.replace(/[ -]/g, "").length < 5) continue;
        const key = placeKey(k);
        if (key === mine || mine.includes(key)) continue;
        // an inflected form too (Bobovišće ~ Bobovišća): the last vowel swapped
        const hit = settlementByKey(lead.country ?? "hu", key) ?? (/[aeiou]$/.test(key) ? ["a", "e", "i", "o", "u"].map((v) => settlementByKey(lead.country ?? "hu", key.slice(0, -1) + v)).find(Boolean) ?? null : null);
        if (hit && placeKey(hit.name) !== mine) {
          other = hit.name;
          break;
        }
      }
      if (other) break;
    }
  }
  return other;
}

export const hostOf = (u: string | null | undefined): string => {
  try {
    return new URL(u ?? "").hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
};
/** The registrable part of a host (last two labels; co.uk-style three when the second is short). */
export const siteOf = (host: string): string => {
  const l = host.split(".").filter(Boolean);
  if (l.length <= 2) return l.join(".");
  return (l[l.length - 2]!.length <= 3 ? l.slice(-3) : l.slice(-2)).join(".");
};

/** The lodging's own website (not a portal, not a search/redirect page), or null. */
export function ownWebsite(website: string | null | undefined, name?: string | null): string | null {
  const h = hostOf(website);
  // A bot-protection page saved as the website is no one's site (isBotWallUrl, prod 2026-12-02: perfdrive).
  if (!h || isPortalHost(website!) || isPortalMailDomain(h) || isBotWallUrl(website)) return null;
  // A collective lodging domain (hostels.hu, szallasok.hu) or a bare place's (budapest.com, a city's aggregator —
  // kontakt-kereső HU 12-05: „Buda Garden Apartment” with website budapest.com) is a list's, never one lodging's own.
  const site = siteOf(h);
  // (a place word the lodging's own name carries — „Hotel Mediteran” on mediteran.hr — stays its own)
  const label = site.split(".")[0] ?? "";
  if (collectiveLodgingDomain(`x@${site}`) || (isPlaceWord(label) && !(name && placeKey(name).includes(placeKey(label))))) return null;
  return website!;
}

/** ② Is this portal profile the SAME lodging at the SAME place? */
export function profileIsSameLodging(p: PortalProfileLike, lead: EvidenceLead): boolean {
  if (!p.title || !namesTheLodging(p.title, lead.name, lead.city)) return false;
  if (p.city && lead.city && placeKey(p.city) === placeKey(lead.city)) return true;
  if (p.lat != null && p.lon != null && lead.lat != null && lead.lng != null) {
    return haversineKm([p.lat, p.lon], [lead.lat, lead.lng]) <= SAME_PLACE_KM;
  }
  return false;
}

/**
 * Evidence that needs no page read: the ledger saw the address on the own site / the Maps card, its
 * domain is the own website's, or a matched portal profile carries it. Pure.
 */
export function storedEvidence(lead: EvidenceLead, now: Date): ContactEvidence | null {
  const e = normEmail(lead.email);
  if (!e.includes("@") || placeholderMailbox(e)) return null;
  const at = now.toISOString();
  const own = ownWebsite(lead.website, lead.name);
  const ownSite = own ? siteOf(hostOf(own)) : "";
  // A domain named after the lodging — its name AND a lodging word (hederapartman.hu for „HÉDER
  // Apartmanok”) — that is also the lead's website is its own, even while that site does not load.
  const domain = e.slice(e.lastIndexOf("@") + 1);
  const label = domain.split(".")[0] ?? "";
  // ① The lead's own OSM object / Maps card carries this very address (coordinator 2026-12-02 night;
  //    prod: 365 HU OSM leads carried their address on the object, 361 of them unverified).
  if (lead.sourceKind && OWN_SOURCE_OBJECTS.has(lead.sourceKind) && normEmail(lead.sourceEmail) === e) {
    return { email: e, kind: "maps", at };
  }
  const pub = publicDomainOf(e);
  // Not for a domain named after the lodging (CONTRA_RULE 4): a page read must name the lead's town (findEvidence).
  if (!pub && ownSite && !FREEMAIL.test(`@${domain}`) && siteOf(domain) === ownSite && namesTheLodging(label, lead.name, lead.city) && hasLodgingWord(label) && !namedDomainOf(e, lead)) {
    return { email: e, kind: "own_domain", url: own!, at };
  }
  for (const c of lead.contacts ?? []) {
    if (c.kind !== "email" || normEmail(c.value) !== e || !c.accepted) continue;
    // Read off a bot-protection page: never evidence (isBotWallUrl).
    if (isBotWallUrl(c.sourceUrl) || isBotWallUrl(c.source) || ownSiteSightingIsForeign(c)) continue;
    // A public-body address: only a sighting on a page that is not a public body's own site (publicDomainOf).
    if (pub && c.source !== "places" && (!c.sourceUrl || onPublicSite(c.sourceUrl))) continue;
    if (c.source === "places") return { email: e, kind: "maps", at };
    // A Facebook / curator row is no evidence by itself: the runner reads its page (findEvidence ②a; coordinator
    // 2026-12-04: positive evidence only — the machine reads the page, the chain's or the curator's word is not enough).
    // A ledger sighting on the "own site" counts by itself only for an address carrying the lodging's
    // name: the stored website can be a stranger's (chevrolet@molnar.hu was ledgered own_site for
    // „Molnár panzió”); any other is re-read by the runner (findContactEvidence ①).
    // …never one off a page that listed three or more other domains' addresses (foreignAddressList: a guide's page).
    const listedOn = (u: string | undefined): boolean =>
      !!u && !onPageSite(e, u) && new Set((lead.contacts ?? []).filter((x) => x.kind === "email" && x.sourceUrl === u).map((x) => normEmail(x.value).split("@")[1]).filter((d) => !!d && siteOf(d) !== siteOf(hostOf(u)))).size >= 3;
    // …and only on a site whose own domain names the lodging AS a lodging (kiskocsagvendeghaz.hu, hoteleden.hu), whatever
    // the sighting's origin: any other site is read under OWN_SITE_TIE_RULE (coordinator 12-06: vaszarygaleria@furedkult.hu,
    // a curator row on the town gallery's site, for „Vaszary Secret Nest”).
    const siteLabel = (siteOf(hostOf(c.sourceUrl ?? own ?? "")) || "").split(".")[0] ?? "";
    const lodgingSite = !!siteLabel && hasLodgingWord(siteLabel) && namesTheLodging(siteLabel, lead.name, lead.city);
    if (lodgingSite && (c.source === "own_site" || (ownSite && c.sourceUrl && siteOf(hostOf(c.sourceUrl)) === ownSite)) && mailboxNamesLodging(e, lead) && !listedOn(c.sourceUrl)) {
      return { email: e, kind: "own_site", ...(c.sourceUrl ? { url: c.sourceUrl } : {}), at };
    }
  }
  const foreign = contradictingMailbox(e, lead);
  for (const p of lead.portalProfiles ?? []) {
    if (foreign && namesForeign(p.title, foreign)) continue;
    if (pub && onPublicSite(p.url)) continue;
    if (normEmail(p.email) === e && profileIsSameLodging(p, lead) && !townNotLodgingMailbox(e, lead)) return { email: e, kind: "portal", ...(p.url ? { url: p.url } : {}), at };
  }
  return null;
}

/**
 * Does a mail domain's own label name THIS lodging — a word of its name (4+ letters, not a lodging or
 * room-type word, not an everyday name word, not its town; a given name counts here, the domain is a
 * registered name), or its whole name written together? egreskert.hu ← „Egres Kert Vendégház”,
 * majorkatiszafured.hu ← „Majorka”; not ohb.hu, sztgnet.hu (an ISP's mail), not szoboszlo.com
 * for „Apartman szoboszló” (the town).
 */
export function domainNamesLodging(
  domain: string,
  lead: { readonly name: string; readonly city?: string | null; readonly country?: string | null },
  givenNameEnough = true,
  everydayWhenNoOther = false,
): boolean {
  if (isStreetName(lead.name)) return false;
  const site = siteOf(domain.toLowerCase());
  const label = placeKey(site.split(".")[0] ?? "");
  if (label.length < 4) return false;
  const cityKey = lead.city ? placeKey(lead.city) : "";
  const types = nameTypeWordSet();
  const common = commonNameWordSet();
  const bare = lead.name.split(/\s+[-–—|]\s+/)[0] ?? lead.name;
  const place = placeNameWords(lead.name, lead.city);
  const words = foldWord(bare)
    .split(/[^a-z0-9]+/)
    .map(placeKey)
    .filter((w) => w.length >= 4 && !types.has(w) && !common.has(w) && !cityKey.includes(w) && !place.has(w) && !/^[0-9]+$/.test(w))
    // A settlement's name is no lodging's mark in a domain: cerovacke-spilje.hr is the Cerovac caves' site, not
    // „Sobe-rooms-zimmer Cerovac”'s (prod 2026-12-02 measurement).
    .filter((w) => !isSettlementWord(w, lead.country));
  const given = givenNameSet();
  if (words.some((w) => label.includes(w) && (givenNameEnough || !given.has(w)))) return true;
  const joined = words.join("");
  if (joined.length >= 6 && label.includes(joined)) return true;
  // A name of everyday words only („Central Lodge” ← centralvendeghaz.hu): every such word in the label,
  // only where a page read must still confirm the lodging and its town.
  if (!everydayWhenNoOther || words.length > 0) return false;
  const everyday = [
    ...new Set(
      foldWord(bare)
        .split(/[^a-z0-9]+/)
        .map(placeKey)
        .filter((w) => w.length >= 4 && common.has(w) && !cityKey.includes(w)),
    ),
  ];
  return everyday.length > 0 && everyday.every((w) => label.includes(w));
}

/** Is this word a settlement's name in the lead's country (or, the country unknown, in any with a lexicon)? */
function isSettlementWord(w: string, country: string | null | undefined): boolean {
  const own = (country ?? "").trim().toUpperCase();
  const isos = own ? [own] : allCountryLexicons().map((l) => l.iso2);
  return isos.some((iso) => !!settlementByKey(iso, w));
}

let mailboxTypeCache: string[] | null = null;
/** Lodging-type words a free mailbox's local part is built with (vendeghaz, apartman, panzio, villa, house …), longest first. */
function mailboxTypeWords(): string[] {
  if (mailboxTypeCache) return mailboxTypeCache;
  const s = new Set<string>();
  for (const l of allCountryLexicons()) {
    for (const k of ["typeWords", "lodgingMailboxWords", "portalTypeWords"]) {
      for (const w of lexList(l.iso2, k)) {
        const f = placeKey(w);
        if (f.length >= 4) s.add(f);
      }
    }
  }
  mailboxTypeCache = [...s].sort((a, b) => b.length - a.length);
  return mailboxTypeCache;
}

let mailboxFunctionCache: Set<string> | null = null;
/** Function words of a mailbox's local part that name no lodging (lexicon `mailboxFunctionWords`: info, foglalas, booking …). */
function mailboxFunctionWordSet(): Set<string> {
  if (mailboxFunctionCache) return mailboxFunctionCache;
  const s = new Set<string>();
  for (const l of allCountryLexicons()) for (const w of lexList(l.iso2, "mailboxFunctionWords")) s.add(placeKey(w));
  mailboxFunctionCache = s;
  return s;
}

/**
 * A FREE mailbox built as „<name word> + <lodging-type word>” whose name word is ANOTHER lodging's: the address
 * contradicts the lead (coordinator 2026-12-03: „Nadins Guesthouse” ← ruttkaivendeghaz@gmail.com, „Ruttkai
 * Vendégház”; the Estella ↔ Blanka case of 12-02; an old name of the lodging counts the same — no source, no
 * belief). Returns the foreign word, or null. A word that is the lead's (a name word, either way contained), its
 * town, a settlement, a given name (the owner's), a type word or a mailbox function word (info, foglalas …) is no
 * contradiction. Pure.
 */
export function contradictingMailbox(
  email: string | null | undefined,
  lead: { readonly name: string; readonly city?: string | null; readonly country?: string | null },
): string | null {
  const e = normEmail(email);
  const at = e.lastIndexOf("@");
  if (at <= 0) return null;
  // Another TYPE of lodging under the shared brand (otherTypeMailbox): any provider, any domain.
  const otherType = otherTypeMailbox(e, lead);
  if (otherType) return otherType;
  const domain = e.slice(at + 1);
  if (!FREEMAIL.test(`@${domain}`) && !freemailRe(lead.country).test(`@${domain}`)) return null;
  const local = foldWord(e.slice(0, at));
  // The address names the lead (any word of its name, 3+ letters: lux, mily, tonko) → no contradiction.
  const nameWords = foldWord(lead.name)
    .split(/[^a-z0-9]+/)
    .map(placeKey)
    .filter((w) => w.length >= 3 && !/^[0-9]+$/.test(w));
  const types = mailboxTypeWords();
  const typeSet = new Set(types);
  const flat = local.replace(/[^a-z]+/g, "");
  if (nameWords.some((w) => !typeSet.has(w) && flat.includes(w))) return null;
  const joinedName = placeKey(lead.name);
  if (joinedName.length >= 4 && flat.includes(joinedName)) return null;
  const cityKey = lead.city ? placeKey(lead.city) : "";
  const given = givenNameSet();
  const fn = mailboxFunctionWordSet();
  const segments = local.split(/[^a-z]+/).filter(Boolean);
  // A type word counts only at a segment's edge (ruttkai|vendeghaz, kuca|mazzini) — never inside a word
  // („soba” in csobai).
  const peel = (seg: string): { core: string; typed: boolean } => {
    let core = seg;
    let typed = false;
    for (let changed = true; changed; ) {
      changed = false;
      for (const t of types) {
        if (core.length > t.length && core.endsWith(t)) { core = core.slice(0, -t.length); typed = changed = true; break; }
        if (core.length > t.length && core.startsWith(t)) { core = core.slice(t.length); typed = changed = true; break; }
        if (core === t) { core = ""; typed = changed = true; break; }
      }
    }
    return { core, typed };
  };
  const peeled = segments.map(peel);
  if (!peeled.some((p) => p.typed)) return null;
  for (let i = 0; i < segments.length; i++) {
    const tok = peeled[i]!.core;
    // A shortened or nicknamed word of the lead's own name (arany ← „Aranytó”, zsofi ← „Zsófia”) is no other lodging.
    // …nor its end („mira” ← „LaMira”, prod 12-06). A one-letter slip is not excused: „mazzini” is another lodging than
    // „Mazini”, and „dardaniia” cannot be told from such a namesake by any rule.
    if (tok.length >= 4 && nameWords.some((w) => !typeSet.has(w) && w.length >= 4 && (w.startsWith(tok) || tok.startsWith(w) || w.endsWith(tok)))) continue;
    if (tok.length < 4 || fn.has(tok) || typeSet.has(tok)) {
      // A short core can still be a given name the type word's letters ran into (apartman|ilona read as apartmani|lona).
      const g = [...given].find((g) => g.length >= 4 && g !== tok && g.includes(tok) && segments[i]!.includes(g) && !cityKey.includes(g));
      if (g && tok.length >= 3 && !fn.has(tok)) return g;
      continue;
    }
    // A given name beside a type word is a lodging's name too (coordinator 2026-12-03: apartmanikazimir@ —
    // „Apartmani Kazimir”); the bare given name (kazimir.horvat@) never got here: no type word.
    const g = [...given].find((g) => g.length >= 4 && g !== tok && g.includes(tok) && segments[i]!.includes(g));
    if (g) return g;
    if (cityKey && (cityKey.includes(tok) || tok.includes(cityKey))) continue;
    if (isSettlementWord(tok, lead.country)) continue;
    return tok;
  }
  return null;
}

let typeClassCache: Map<string, string> | null = null;
/** word → its lodging-type class (lexicon `lodgingTypeClasses`: hotel, camping, private …), every country's. */
function typeClassOf(): Map<string, string> {
  if (typeClassCache) return typeClassCache;
  const m = new Map<string, string>();
  for (const l of allCountryLexicons()) {
    const v = (l as Record<string, unknown>).lodgingTypeClasses;
    if (!v || typeof v !== "object") continue;
    for (const [cls, words] of Object.entries(v as Record<string, unknown>)) {
      if (Array.isArray(words)) for (const w of words) if (typeof w === "string" && placeKey(w).length >= 4) m.set(placeKey(w), cls);
    }
  }
  typeClassCache = m;
  return m;
}

/** The lodging-type classes a text names (word → class), longest words first so „apartmanhaz” is read whole. */
function typeClassesIn(text: string): Map<string, string> {
  const t = placeKey(text);
  const out = new Map<string, string>();
  for (const [w, c] of [...typeClassOf()].sort((a, b) => b[0].length - a[0].length)) if (t.includes(w) && ![...out.keys()].some((k) => k.includes(w))) out.set(w, c);
  return out;
}

/**
 * ANOTHER TYPE OF LODGING UNDER A SHARED BRAND (coordinator 2026-12-04: „Helikon Terasz Apartman” and „Helikon
 * Terrace Susanne Apartment”, Keszthely ← info@hotelhelikon.hu — the Hotel Helikon's): the address (a free mailbox's
 * local part, or the domain) names a lodging type of another class (hotel ↔ apartment / guesthouse / villa; camping)
 * than the lead's name does, and the two share at most ONE distinctive word — the brand. Then it is that other
 * lodging's address: a contradicting one (contradictingMailbox), proven only by a source tied to THIS lead.
 * Returns the address's type word, or null. A lead naming no type, or the same class, is not judged here.
 */
export function otherTypeMailbox(
  email: string | null | undefined,
  lead: { readonly name: string; readonly city?: string | null; readonly country?: string | null },
): string | null {
  const e = normEmail(email);
  const at = e.lastIndexOf("@");
  if (at <= 0) return null;
  const domain = e.slice(at + 1);
  const free = FREEMAIL.test(`@${domain}`) || freemailRe(lead.country).test(`@${domain}`);
  // The registrable part without its TLD (hotelhelikon.hu → hotelhelikon; mail.x.hu → x).
  const label = domain.split(".").slice(-2)[0] ?? "";
  const addr = free ? e.slice(0, at) : `${e.slice(0, at)} ${label}`;
  const addrTypes = typeClassesIn(addr);
  if (!addrTypes.size) return null;
  const nameClasses = new Set(typeClassesIn(lead.name).values());
  if (!nameClasses.size) return null;
  if ([...addrTypes.values()].some((c) => nameClasses.has(c))) return null;
  const a = placeKey(addr);
  const shared = distinctiveNameWords(lead.name, lead.city).filter((w) => a.includes(w));
  if (shared.length >= 2) return null;
  return [...addrTypes.keys()][0] ?? null;
}

/**
 * The address's own domain when it is named after THIS lodging (domainNamesLodging: borostyan-panzio.hu for
 * „Borostyán Vendégház”), not a free provider's (worldwide or the lead's country's) and not a public body's.
 * Such a domain may be a namesake's in another town (CONTRA_RULE 4: the Debrecen „Borostyán Szálláshely”).
 * Its site of the registrable domain, or null. Pure.
 */
export function namedDomainOf(
  email: string | null | undefined,
  lead: { readonly name: string; readonly city?: string | null; readonly country?: string | null },
): string | null {
  const e = normEmail(email);
  const at = e.lastIndexOf("@");
  if (at <= 0) return null;
  const domain = e.slice(at + 1);
  if (FREEMAIL.test(`@${domain}`) || freemailRe(lead.country).test(`@${domain}`) || publicDomainOf(e)) return null;
  return domainNamesLodging(domain, lead) ? siteOf(domain) : null;
}

/** Another trade's words, every language's (the lexicons' `tradeMailboxWords` add their own). */
const EN_TRADE_WORDS = ["parking", "antenna", "dental", "dent", "clinic", "auto", "autoservice", "garage", "service", "law", "lawyer", "legal", "insurance", "realestate", "realty", "plumber", "electric", "pharma", "pharmacy", "beauty", "fitness", "consulting", "building", "construction", "project", "invest", "holding", "property", "management", "ltd", "llc", "gmbh"];

/** Company forms (every language's): the lodging's own company may carry them (tradeMailboxWord's exception). */
const COMPANY_FORMS: ReadonlySet<string> = new Set(["bt", "kft", "zrt", "nyrt", "doo", "obrt", "ltd", "llc", "gmbh"]);

let tradeCache: string[] | null = null;
/**
 * (b) A word of ANOTHER trade in the address — its mailbox name or its domain (dental, fogaszat, auto, szerviz, bt,
 * kft, ugyved, mjenjacnica …; coordinator 2026-12-05: zardadental@gmail.com on „Zárda utcai Apartman”,
 * mjenjacnica.dioklecijan@gmail.com on „Room Dioklecijan” — every country's words from its lexicon): a business's address,
 * believed only on a source tying it to THIS lodging (SOURCE_TIED_KINDS), never on a name match. A word of the
 * lead's own name does not count. The word, or null. Pure.
 */
export function tradeMailboxWord(email: string | null | undefined, lead: { readonly name: string; readonly city?: string | null }): string | null {
  const e = normEmail(email);
  const at = e.lastIndexOf("@");
  if (at <= 0) return null;
  if (!tradeCache) {
    const set = new Set<string>(EN_TRADE_WORDS);
    for (const l of allCountryLexicons()) for (const k of ["tradeMailboxWords", "orgPageWords"]) for (const w of lexList(l.iso2, k)) set.add(placeKey(w));
    tradeCache = [...set].filter(Boolean).sort((a, b) => b.length - a.length);
  }
  const domain = e.slice(at + 1);
  const label = FREEMAIL.test(`@${domain}`) ? "" : (siteOf(domain).split(".")[0] ?? "");
  const parts = [e.slice(0, at), label].filter(Boolean);
  const tokens = parts.flatMap((p) => p.split(/[^a-z0-9]+|[0-9]+/)).filter(Boolean);
  const joined = parts.map((p) => placeKey(p)).join("|");
  const nameKey = placeKey(lead.name);
  // A company form (bt, kft, doo …) on a free mailbox whose name carries the lodging's DISTINCTIVE word — not an
  // everyday or lodging word (családi, panzió, centrum, house), not a street's / the town's, 4+ letters, not a bare
  // given name — is the lodging's own company (coordinator 2026-12-05: perle.vin11kft@ for „Perle Vendégház” yes;
  // csaladipanziokft@, apartmancentrumkft@ no; a company's own domain — hunyadivendeghaz@unikornkft.hu — never).
  const localKey = placeKey(e.slice(0, at));
  const given = givenNameSet();
  const ownCompany =
    !label && distinctiveNameWords(lead.name, lead.city).some((w) => !given.has(w) && !isPlaceWord(w) && localKey.includes(w));
  // The lead's own town inside the address is no trade (QA-1 12-13 sample: apartmannyiregyhaza@ held as „egyhaz”).
  const townKey = lead.city ? placeKey(lead.city) : "";
  for (const w of tradeCache) {
    if (nameKey.includes(w)) continue;
    if (townKey.length >= 4 && townKey.includes(w) && joined.includes(townKey)) continue;
    if (ownCompany && COMPANY_FORMS.has(w) && localKey.includes(w)) continue;
    // A short word (auto, doo, law) only as a word of its own; a vowel-less company form (bt, kft, ltd, gmbh) as the
    // address's ending too (kovacsbt@): „abtour”, „lawn” are not it.
    const hit =
      w.length >= 5 ? joined.includes(w) : tokens.includes(w) || (!/[aeiou]/.test(w) && parts.some((p) => placeKey(p).endsWith(w) && placeKey(p).length >= w.length + 3));
    if (hit) return w;
  }
  return null;
}

/** Evidence kinds that tie an address to THIS lead by a source, not by a name match. */
const SOURCE_TIED_KINDS: ReadonlySet<string> = new Set(["own_site", "own_domain", "portal", "maps"]);
/** …and for another trade's address (tradeMailboxWord): the lodging's OWN source only, a portal listing is not. */
const TRADE_TIED_KINDS: ReadonlySet<string> = new Set(["own_site", "own_domain", "maps"]);

/**
 * The send / page / release gates' hold for a contradicting free mailbox (contradictingMailbox): the address
 * carries another lodging's name and no source-tied evidence (SOURCE_TIED_KINDS) is stored for THIS address.
 * Independent of whether the evidence runner looked yet: an owner-approved row the runner never judged
 * (prod 2026-12-03: three queued, never looked at — lulavendeghaz@ for „Luna Apartmanház”, melbavendeghaz@
 * for „KisPagony Apartman”, meggyesipanzio@ for „Margitka Faház”) must not go out either. Hungarian reason, or null.
 *
 * `deliveredBefore` (a LATER letter to an address our earlier letter already reached — no bounce, nothing taken back;
 * the non-opener follow-up, production coordinator 2026-12-08): the rules that hold for a MISSING proof — a weak
 * name match ((a), (c), (d)) and a domain made of the lodging's name with no page tying it to the town — were written
 * after many first letters went out, and the address took that letter: they no longer hold it. What speaks AGAINST
 * the address still does: a placeholder, a defective address, an office's / settlement's domain, another trade's
 * address, another lodging's name.
 */
export function contradictionHold(
  email: string | null | undefined,
  lead: { readonly name: string; readonly city?: string | null; readonly country?: string | null },
  evidence:
    | { readonly email?: string | null; readonly kind?: string | null; readonly contraRule?: number | string | null; readonly addrRule?: number | string | null; readonly url?: string | null }
    | null
    | undefined,
  opts: { readonly deliveredBefore?: boolean } = {},
): string | null {
  if (placeholderMailbox(email)) {
    return `a(z) ${normEmail(email)} egy sablon-helyőrző cím (a honlap mintájában maradt), nem a szállás kontaktja — másik címet keresünk`;
  }
  // The address itself is not well-formed, misspells a big provider, or sits on a collective lodging domain
  // (coordinator 2026-12-05): never proven, never mailed — the chain looks for the right one.
  const bad = mailboxDefect(email);
  if (bad) return `a(z) ${(email ?? "").trim()} ${bad} — másik címet keresünk`;
  // The lodging gave this address itself on our request form (kind `requested`): no third party's page to doubt.
  if (evidence && evidence.kind === "requested" && normEmail(evidence.email) === normEmail(email)) return null;
  // PORTAL_HOME_RULE: the portal's own mailbox, proven by the portal's own page.
  if (evidence && evidence.kind === "portal" && normEmail(evidence.email) === normEmail(email) && portalHomeMailbox(email, evidence.url, lead)) {
    return `a(z) ${normEmail(email)} a forrás-portál saját domainjén van (${hostOf(evidence.url ?? "")}) — a portál címe, nem a szállásé; másik címet keresünk`;
  }
  const pub = publicDomainOf(email);
  if (pub) {
    // Every kind judged by the current rule (CONTRA_RULE): an older named_web / own_domain / town-page evidence is not believed.
    const ok =
      !!evidence &&
      normEmail(evidence.email) === normEmail(email) &&
      ["own_site", "portal", "maps"].includes(evidence.kind ?? "") &&
      Number(evidence.contraRule ?? 1) >= CONTRA_SINCE;
    if (ok) return null;
    return `a(z) ${normEmail(email)} ${pub} van: csak a szállás saját oldala, portál-lapja vagy térképes adatlapja igazolhatja — másik címet keresünk`;
  }
  // (b) another trade's address (tradeMailboxWord): only a source tying it to THIS lodging.
  const trade = tradeMailboxWord(email, lead);
  if (trade && !(evidence && normEmail(evidence.email) === normEmail(email) && TRADE_TIED_KINDS.has(evidence.kind ?? ""))) {
    return `a(z) ${normEmail(email)} egy más tevékenységű cím („${trade}”): csak a szállás saját oldala vagy térképes adatlapja igazolhatja — másik címet keresünk`;
  }
  const proofRules = !opts.deliveredBefore;
  // (a) a name-match evidence whose match was only a street's / the town's word (placeNameWords): no longer believed —
  // the runner judges it again (NAMED_MAILBOX_RULE 5, 6: the lexicons' trade words grew); until then the gate holds it.
  if (proofRules && evidence && normEmail(evidence.email) === normEmail(email) && evidence.kind === "named_mailbox" && placeNameWords(lead.name, lead.city).size && !mailboxNamesLodging(normEmail(email), lead)) {
    return `a(z) ${normEmail(email)} csak egy utca vagy a település nevével egyezik („${lead.name}”), ez nem a szállás neve — másik címet keresünk`;
  }
  // (c) a name-match evidence for a name whose only mark is one everyday word („Otthon”), or an open-web / own-site
  // name match whose address no longer carries the name: the name proves nothing (coordinator 2026-12-05).
  if (proofRules && evidence && normEmail(evidence.email) === normEmail(email) && ["named_mailbox", "named_web", "named_site"].includes(evidence.kind ?? "")) {
    if (singleEverydayName(lead.name, lead.city) || (evidence.kind !== "named_mailbox" && !mailboxNamesLodging(normEmail(email), lead))) {
      return `a(z) ${normEmail(email)} csak egy hétköznapi szóval egyezik („${lead.name}”), ez nem köti a szálláshoz — másik címet keresünk`;
    }
  }
  // (d) a domain evidence for a name whose only mark is one everyday word, judged before ADDRESS_RULE 2: the domain may be
  // a namesake's („Central”: recepcio@centralvendeghaz.hu is the Central Lodge's, not the Central Studio Apartment's —
  // coordinator 2026-12-05); held until the runner reads the page again (the lead's own street, no other in the town).
  if (proofRules && evidence && normEmail(evidence.email) === normEmail(email) && evidence.kind === "own_domain" && Number(evidence.addrRule ?? 0) < ADDRESS_HOLD_RULE && singleEverydayName(lead.name, lead.city)) {
    return `a(z) ${normEmail(email)} domainje csak egy hétköznapi szóval egyezik („${lead.name}”), az oldalt a szállás címével újra kell olvasni — addig nem megy ki`;
  }
  const foreign = contradictingMailbox(email, lead);
  if (!foreign) {
    const named = namedDomainOf(email, lead);
    if (!named || !proofRules) return null;
    // A domain named after the lodging (CONTRA_RULE 4): the name is no evidence (named_mailbox, named_site); a page
    // must tie the address to the lead — its own site or portal page showing it, its Maps card, the open web's page
    // naming the town (named_web), or the domain's own site naming the town (own_domain). An own_site / own_domain
    // judged before rule 4 stays believed here: the runner judges it again within its next run and takes it back
    // when the town rule does not bear it (prod 2026-12-04: 32 of 41 such rows on the page / in the queue re-proven —
    // holding them all meanwhile would empty the owner's page for a run).
    const ok = !!evidence && normEmail(evidence.email) === normEmail(email) && ["portal", "maps", "named_web", "own_site", "own_domain"].includes(evidence.kind ?? "");
    if (ok) return null;
    return `a(z) ${normEmail(email)} domainje (${named}) a szállás nevéből van képezve, de egyetlen oldal sem köti a címet ${lead.city ? `${lead.city} településhez` : "a szállás településéhez"} — másik címet keresünk`;
  }
  // A third party's page (portal) counts only when judged by the current contradiction rule (CONTRA_SINCE).
  const current = !["portal", "own_domain"].includes(evidence?.kind ?? "") || Number(evidence?.contraRule ?? 1) >= CONTRA_SINCE;
  if (evidence && normEmail(evidence.email) === normEmail(email) && SOURCE_TIED_KINDS.has(evidence.kind ?? "") && current) return null;
  return `a(z) ${normEmail(email)} egy másik szállás nevét viseli („${foreign}”), és semmilyen forrás nem köti ehhez a szálláshoz — másik címet keresünk`;
}

/**
 * What is wrong with the address itself, whatever page shows it (Hungarian, after the address), or null: not
 * well-formed (validEmailSyntax — „…@freemail.hu%20n”), a misspelt big provider (lookalikeProviderDomain — gmail.hu),
 * a collective lodging domain (collectiveLodgingDomain — hostels.hu). Pure.
 */
export function mailboxDefect(email: string | null | undefined): string | null {
  if (!validEmailSyntax(email)) return "hibás formátumú cím (nem érvényes e-mail-cím)";
  const look = lookalikeProviderDomain(email);
  if (look) return `elgépelt szolgáltató-domainen van (${look}), ilyen postafiók nincs`;
  const coll = collectiveLodgingDomain(email);
  if (coll) return `egy gyűjtő-domainen van (${coll}: csak szállás-szavakból áll), portál vagy lista címe, nem a szállásé`;
  return null;
}

/** Two-letter TLDs sold worldwide as brands (.io, .me, .tv …) and the EU's: no country's mark. */
const NEUTRAL_TWO_LETTER_TLDS: ReadonlySet<string> = new Set(["eu", "io", "co", "me", "tv", "cc", "ai", "fm", "ly", "to", "ws", "gg", "la", "nu", "vc", "am"]);

/**
 * FOREIGN COUNTRY DOMAIN (QA-1 2026-12-12: „West City Apartman”, Budapest ← info@westcity-apartments.gr, a Greek
 * namesake's site, written by a name-only search hit): an address on ANOTHER country's code TLD than the lead's, on a
 * domain of its own (a free provider's mailbox is judged by freemailRe), is not the lodging's contact unless a source
 * ties it (its own site, portal page or Maps card — the caller's evidence — or the lead's stored website on that domain).
 * Returns the foreign TLD, or null.
 */
export function foreignCountryDomain(email: string | null | undefined, country: string | null | undefined, website?: string | null): string | null {
  const e = normEmail(email);
  const i = e.lastIndexOf("@");
  if (i <= 0 || !country || !/^[A-Za-z]{2}$/.test(country)) return null;
  const domain = e.slice(i + 1);
  if (FREEMAIL.test(`@${domain}`)) return null;
  const tld = domain.split(".").pop() ?? "";
  if (!/^[a-z]{2}$/.test(tld) || NEUTRAL_TWO_LETTER_TLDS.has(tld)) return null;
  const mine = country.toLowerCase() === "gb" ? "uk" : country.toLowerCase();
  if (tld === mine) return null;
  // The lead's own stored website on the same domain is the source that ties it (a German owner's villa-istriana.de
  // for an Istrian villa; blind sample 12-12: 7 of 22 such addresses were their own site's).
  const web = hostOf(website ?? "");
  if (web && siteOf(web) === siteOf(domain)) return null;
  return tld;
}

/** A fetched page with this little text is a script shell or a frame set: it vouches for nothing either way. */
const THIN_PAGE_CHARS = 40;

/** Does a text carry a lodging word (5+ letters — „haz” would match any „házhoz”)? */
export function hasLodgingWord(text: string): boolean {
  const t = placeKey(text);
  for (const l of allCountryLexicons()) {
    for (const k of ["typeWords", "portalTypeWords", "lodgingMailboxWords"]) {
      for (const w of lexList(l.iso2, k)) {
        const p = placeKey(w);
        if (p.length >= 5 && t.includes(p)) return true;
      }
    }
  }
  return false;
}

/** Does the address carry the lodging's distinctive name — its local part, or its domain with a lodging word? */
/**
 * A distinctive word of the name stands in the mailbox only INSIDE ANOTHER GIVEN NAME (QA-2 2026-12-06: marica_topic@
 * for „Apartmani Marić” — „marica” is a woman's name, not the surname „marić”): every occurrence lies in a letter run
 * of the local part that is a given name (lexicon givenNames) other than the word itself. Such a mailbox is the other
 * person's, not the lodging's name. Joined names (villakata…, saravendeghazhb, pitypangtarkany) are untouched.
 */
export function nameWordOnlyInOtherName(local: string, lead: { readonly name: string; readonly city?: string | null }): boolean {
  const words = distinctiveNameWords(lead.name, lead.city);
  if (!words.length) return false;
  const given = givenNameSet();
  const runs = foldWord(local).split(/[^a-z]+/).map(placeKey).filter(Boolean);
  let seen = false;
  for (const w of words) {
    const variants = [w, ...(w.length >= 6 && w.endsWith("i") ? [w.slice(0, -1)] : [])];
    for (const run of runs) {
      if (!variants.some((v) => run.includes(v))) continue;
      seen = true;
      if (!(given.has(run) && !variants.includes(run))) return false;
    }
  }
  return seen;
}

/** Every distinctive word of the name is the lead's town or a part of its name („Meggyes” ⊂ „Nyírmeggyes”). */
/**
 * The ending of a town-part name made from the town's (Parád-óhuta, Parád-fürdő, Balaton-fenyves …): the settlement-part
 * words of the gazetteer-less parts (huta, fürdő, falu, telep, puszta, szőlő, hegy, liget, major, tanya, völgy is NOT —
 * „Veszprémvölgyi Kúria” is a name of its own, prod 12-06).
 */
function townPartSuffix(rest: string): boolean {
  return /^(o?huta|furdo|falu|telep|puszta|szolo|szolohegy|hegy|liget|major|tanya|tanyak|ujfalu|ujtelep)$/.test(rest);
}

export function nameOnlyTownPart(name: string, city?: string | null): boolean {
  const c = city ? placeKey(city) : "";
  if (!c) return false;
  const types = nameTypeWordSet();
  const bare = name.split(/\s+[-–—|]\s+/)[0] ?? name;
  const ws = foldWord(bare).split(/[^a-z0-9]+/).map(placeKey).filter((w) => w.length >= 3 && !types.has(w) && !isTypeCompound(w, types));
  // (a town-part named after the town counts too: „Parádóhuta Apartman” in Parád — QA-3 2026-12-06, woodhouseparadohuta@
  // is the „Wood House”'s; the place name in an address is anyone's of the place)
  return ws.length > 0 && ws.every((w) => c.includes(w) || (c.length >= 4 && w.startsWith(c) && w !== c && townPartSuffix(w.slice(c.length))));
}

export function mailboxNamesLodging(email: string, lead: { readonly name: string; readonly city?: string | null }): boolean {
  const e = normEmail(email);
  const local = e.slice(0, e.indexOf("@"));
  const label = e.slice(e.indexOf("@") + 1).split(".")[0] ?? "";
  // A name whose only mark is one everyday word („Otthon”): no address carries it (coordinator 2026-12-05).
  if (singleEverydayName(lead.name, lead.city)) return false;
  // A name whose every distinctive word is (part of) the lead's town („Meggyes Vendégház” in Nyírmeggyes): an address
  // carrying it is the town's as much as the lodging's (QA-3 2026-12-06: ph.meggyes@, the village office's) — no tie.
  if (nameOnlyTownPart(lead.name, lead.city)) return false;
  // The domain counts only with a lodging word beside the name: a surname domain (molnar.hu) is anyone's.
  return (namesTheLodging(local, lead.name, lead.city) && !nameWordOnlyInOtherName(local, lead)) || (namesTheLodging(label, lead.name, lead.city) && hasLodgingWord(label));
}

/**
 * A third party's page (portal, search hit) cannot vouch for an address that names the lead's TOWN
 * but not the lodging: that is the town's office's or its tourist point's (prod 2026-12-02: „Elnöki
 * Szállás · Paks” ← informaciospont.paks@gmail.com). Only the lodging's own site can.
 */
export function townNotLodgingMailbox(email: string, lead: { readonly name: string; readonly city?: string | null }): boolean {
  const e = normEmail(email);
  // The bare name test, not mailboxNamesLodging: a name of one everyday word proves nothing, but its whole name in the
  // address („napfenyapartman.bogacs@”) still says it is no town office's.
  const local = e.replace(/@.*/, "");
  return namesTheTown(local, lead.city) && !mailboxNamesLodging(e, lead) && !namesTheLodging(local, lead.name, lead.city);
}

// ── Name-match tightening (coordinator 2026-12-04, the day's third wrong recipient on the owner's page:
//    „Palermo Kert Vendégház”, Dabas ← aliceroompalermo@gmail.com — a Sicilian „Alice Room”'s; before it
//    sosto@ and tavasbarlang@). ─────────────────────────────────────────────────────────────────────────

/** English lodging-type words, every country's foreign ones unless its own lexicon lists them („villa” is everyone's). */
const EN_TYPE_WORDS = ["room", "rooms", "house", "home", "homes", "apartment", "apartments", "casa", "suite", "suites", "studio", "studios", "guesthouse", "cottage", "bnb", "lodge"];

const ownTypeCache = new Map<string, Set<string>>();
/** The lodging-type words of the lead's own country (typeWords, portalTypeWords, lodgingMailboxWords). */
function ownTypeWords(country: string | null | undefined): Set<string> {
  const cc = (country ?? "").trim().toUpperCase();
  const hit = ownTypeCache.get(cc);
  if (hit) return hit;
  const s = new Set<string>(["villa"]);
  for (const k of ["typeWords", "portalTypeWords", "lodgingMailboxWords"]) for (const w of lexList(cc, k)) s.add(placeKey(w));
  ownTypeCache.set(cc, s);
  return s;
}

let allTypeCache: string[] | null = null;
function anyTypeWords(): string[] {
  if (allTypeCache) return allTypeCache;
  const s = new Set<string>(EN_TYPE_WORDS);
  for (const l of allCountryLexicons()) for (const k of ["typeWords", "portalTypeWords", "lodgingMailboxWords"]) for (const w of lexList(l.iso2, k)) s.add(placeKey(w));
  allTypeCache = [...s].filter((w) => w.length >= 3).sort((a, b) => b.length - a.length);
  return allTypeCache;
}

let placeWordCache: Set<string> | null = null;
/**
 * A known place's name — a city / country / region of the lexicons' `mailboxPlaceWords` (palermo, roma, wien,
 * sosto, istra …). Such a word is anyone's at that place.
 */
export function isPlaceWord(w: string): boolean {
  const k = placeKey(w);
  if (!placeWordCache) {
    placeWordCache = new Set<string>();
    for (const l of allCountryLexicons()) for (const x of lexList(l.iso2, "mailboxPlaceWords")) placeWordCache.add(placeKey(x));
  }
  // Only the lexicons' list: a settlement of the gazetteer is too often a surname (measured on prod 12-04, 588
  // name-bearing mailboxes: bulic, gerendas, szekely, biocic — the owners' own — would have been lost).
  return placeWordCache.has(k);
}

/**
 * (a) A lodging-type word of ANOTHER language than the lead's country speaks (room, rooms, casa, apartments on a
 * Hungarian lead — not one its own lexicon lists, not one of its name) together with a word that is not the lead's
 * (aliceroompalermo@ — „alice”) names another lodging: the foreign type word, or null.
 */
export function foreignTypeWithStranger(email: string, lead: { readonly name: string; readonly city?: string | null; readonly country?: string | null }): string | null {
  const e = normEmail(email);
  const t = placeKey(e.slice(0, e.indexOf("@"))).replace(/[0-9]+/g, "|");
  const nameWords = foldWord(lead.name).split(/[^a-z0-9]+/).map(placeKey).filter((w) => w.length >= 3);
  const own = ownTypeWords(lead.country);
  const foreign = anyTypeWords().find(
    (w) => w.length >= 4 && !own.has(w) && t.includes(w) && !nameWords.some((n) => n.includes(w) || w.includes(n)),
  );
  if (!foreign) return null;
  // What is left once the lead's own words, every lodging-type word, its town and known places are taken out.
  let rest = t;
  const cityKey = lead.city ? placeKey(lead.city) : "";
  for (const w of [...nameWords, ...anyTypeWords(), ...(cityKey ? [cityKey] : [])].sort((a, b) => b.length - a.length)) {
    if (w.length >= 3) rest = rest.split(w).join("|");
  }
  const leftover = rest.split("|").filter((x) => x.length >= 3 && !isPlaceWord(x));
  return leftover.length ? foreign : null;
}

// ── CROSS_TOWN_RULE (coordinator 12-07, a wrong recipient mailed: leanderhaz21@gmail.com — the Keszthely „Leander
//    Vendégház”'s, Nyárfa u. 21 — went to the Sárvár „Leander Apartman”, Markusovszky u. 15, on its name alone). ──────

/** The cross-town rule's version: a named_mailbox evidence stamped below it (crossRule) is not mailed until judged. */
export const CROSS_TOWN_RULE = 1;

export interface CrossTownLead {
  readonly name: string;
  readonly city: string | null;
  readonly address?: string | null;
  readonly lat?: number | null;
  readonly lng?: number | null;
}
/**
 * Below this distance another settlement's lead is a neighbour's name for the same place (prod 12-07, blind sample:
 * Vila Doni Žaborić / Šibenik, Villa Leonore Omiš / Duće, Sasfészek Velem / Kőszegszerdahely — one lodging each).
 */
const CROSS_TOWN_MIN_KM = 15;
export interface CrossTown {
  /** Leads in another settlement whose raw.email or evidence is this address. */
  readonly sameEmail: readonly CrossTownLead[];
  /** Namesakes in another settlement (crossTownNameWords all in their name), looked up only for a house-numbered address. */
  readonly namesakes: readonly CrossTownLead[];
}

/** House numbers of a street address („Nyárfa u. 21”, „Petőfi u. 7-9”): standalone 1–3-digit groups (no postcode). */
function houseNumbers(address: string | null | undefined): Set<string> {
  return new Set((address ?? "").match(/(?<!\d)\d{1,3}(?!\d)/g)?.map((n) => String(Number(n))) ?? []);
}

/** The 2–3-digit number an address's mailbox ends a word with („leanderhaz21”, „villa.rosa.12@”), or null. */
export function mailboxHouseNumber(email: string | null | undefined): string | null {
  const e = normEmail(email);
  const local = e.slice(0, Math.max(0, e.indexOf("@")));
  const m = /[a-z]([1-9]\d{1,2})(?=$|[._-])/.exec(local);
  return m ? m[1]! : null;
}

/** The lead's distinctive name words the address carries („leander” in leanderhaz21@) — what a namesake must share. */
export function crossTownNameWords(email: string | null | undefined, lead: { readonly name: string; readonly city?: string | null }): string[] {
  const e = normEmail(email);
  const lk = placeKey(e.slice(0, Math.max(0, e.indexOf("@"))));
  return distinctiveNameWords(lead.name, lead.city).filter((w) => w.length >= 3 && lk.includes(w));
}

/**
 * CROSS_TOWN_RULE: a name-only proof (named_mailbox: no page, no phone, no street) does not hold when the address is
 * (a) another settlement's lead's address or evidence — the name is all that ties it here, and it ties it there too; or
 * (b) house-numbered with a namesake's number in another settlement, not the lead's own (leanderhaz21@: Keszthely,
 * Nyárfa u. 21 — not Sárvár, Markusovszky u. 15). A plain number (a birth year, a unit: kati65@, apartman2@) proves
 * nothing either way and stays (prod 12-07: 75 name proofs carry one, mostly the lead's own). A settlement within
 * CROSS_TOWN_MIN_KM is no other place (the same lodging under its neighbour's name). Returns the reason, or null.
 */
export function crossTownWhy(lead: Pick<EvidenceLead, "name" | "city" | "address" | "email" | "crossTown" | "lat" | "lng">): string | null {
  const ct = lead.crossTown;
  const e = normEmail(lead.email);
  if (!ct || !e) return null;
  const here = placeKey(lead.city ?? "");
  const near = (o: CrossTownLead): boolean =>
    lead.lat != null && lead.lng != null && o.lat != null && o.lng != null && haversineKm([lead.lat, lead.lng], [o.lat, o.lng]) < CROSS_TOWN_MIN_KM;
  const elsewhere = (o: CrossTownLead): boolean => !!o.city && placeKey(o.city) !== here && !near(o);
  const same = ct.sameEmail.find(elsewhere);
  if (same) return `a(z) ${e} a(z) ${same.city} településű „${same.name}” címe is — a név egyedül nem köti ide`;
  const num = mailboxHouseNumber(e);
  const own = houseNumbers(lead.address);
  if (!num || !own.size || own.has(num)) return null;
  const words = crossTownNameWords(e, lead);
  if (!words.length) return null;
  const nameWords = (n: string): Set<string> => new Set(foldWord(n).split(/[^a-z0-9]+/).map(placeKey).filter(Boolean));
  const twin = ct.namesakes.find((o) => elsewhere(o) && words.every((w) => nameWords(o.name).has(w)) && houseNumbers(o.address).has(num));
  return twin ? `a(z) ${e} házszáma (${num}) a(z) ${twin.city} településű „${twin.name}” címéé (${twin.address}), nem ezé — más szállás címe` : null;
}

/**
 * ④ The address itself carries the lodging's name, on a mailbox nobody else owns that name on — a free
 * provider's (gmail, freemail, citromail, t-online, net.hr …) or a domain that itself names the lodging
 * — and no deny rule (foreignMailboxReason: town office, tourist point, another town's lodging, role
 * address) speaks against it. Coordinator 2026-12-02 (decision B with the tightening): without it the
 * page lost ~2/3 of its leads, mostly the owners' own name-bearing gmail boxes with no page on the web
 * (blind sample: boraszporta@, belezuglak@); an ORGANISATION's domain is never enough for the name
 * (tavasbarlang@bfnp.hu — the national park's — on „Tapolcai Barlang Apartman”). No network.
 */
export function namedMailboxEvidence(lead: EvidenceLead, at: string): ContactEvidence | null {
  const e = normEmail(lead.email);
  const i = e.lastIndexOf("@");
  if (i <= 0 || !mailboxNamesLodging(e, lead)) return null;
  // (c) the address names ANOTHER settlement and not the lead's town (rule 7, coordinator 2026-12-05: Frank vendégház,
  // Kővágóörs ← frankveszpremvarsany@): another place's mailbox until a source shows it here.
  if (mailboxOtherSettlement(e.slice(0, i), lead)) return null;
  // (e) the address names a REGION the lead is not in — its own country's or another's (rule 12, QA-1 12-30: DolceVita,
  // Vinkovci ← istria.dolcevita@ — Istria ~400 km away): another region's lodging's mailbox until a source shows it here.
  if (otherRegionInMailbox(e, lead)) return null;
  // (b) another trade's address (dental, szerviz, kft …): never by its name (tradeMailboxWord).
  if (tradeMailboxWord(e, lead)) return null;
  // A domain named after the lodging is no evidence by its name (CONTRA_RULE 4: borostyan-panzio.hu is a Debrecen
  // namesake's for the Répáshuta „Borostyán Vendégház”): only a page naming the lead's town ties it (findEvidence).
  if (namedDomainOf(e, lead)) return null;
  const domain = e.slice(i + 1);
  const label = domain.split(".")[0] ?? "";
  const free = FREEMAIL.test(`@${domain}`);
  // A COUNTRY's free provider (freemail.hu, net.hr) is that country's people's: on a lodging of another
  // country it is not the lodging's own (coordinator 2026-12-02: „Apartmani Ljubica” in Baćina, HR ←
  // ljubica@freemail.hu). A worldwide one (gmail, yahoo, hotmail) is in every country's list.
  if (free && lead.country && !freemailRe(lead.country).test(`@${domain}`)) return null;
  // A domain of its own (not a free provider's) is never evidence by the name it shares (NAMED_MAILBOX_RULE 10, coordinator
  // 2026-12-12: orbanviktor@orbanviktor.hu — a politician's domain — on „Orbán Apartman”, Kővágóörs, by the „orban” match;
  // chevrolet@molnar.hu, service@walter-tools.com before it): only a page of that domain naming the lodging ties it
  // (findEvidence: own_domain / named_site).
  if (!free) return null;
  // TWO words of the name in the address (its own lodging word counts: pimpovendeghaz@), or one beside the
  // lead's town: a single bare first name or everyday word is anyone's (ljubica@ — coordinator 2026-12-02).
  const text = free ? e.slice(0, i) : `${e.slice(0, i)} ${label}`;
  const n = nameWordsIn(text, lead.name, lead.city);
  // One distinctive word (not everyday, not a lodging word, 4+ letters, not a bare given name) is enough
  // on its own (rule 3); otherwise two words of the name (its lodging word counts: pimpovendeghaz@), or
  // one beside the lead's town.
  const t = placeKey(text);
  const given = givenNameSet();
  // (b) A known place's name (palermo, roma, sosto …) is no distinctive word on its own: anyone there may carry it.
  const distinct = distinctiveNameWords(lead.name, lead.city).filter(
    (w) => !given.has(w) && !isPlaceWord(w) && (t.includes(w) || (w.length >= 6 && w.endsWith("i") && t.includes(w.slice(0, -1)))),
  );
  if (!distinct.length && n < 2 && !(n >= 1 && namesTheTown(text, lead.city))) return null;
  // (a) another language's lodging-type word beside a stranger's word: another lodging's mailbox.
  if (foreignTypeWithStranger(e, lead)) return null;
  if (foreignMailboxReason(e, { name: lead.name, city: lead.city ?? null, country: lead.country ?? null, lat: lead.lat ?? null, lng: lead.lng ?? null, website: lead.website ?? null })) return null;
  // (d) the same name (and house number) belongs to a lead in another settlement (CROSS_TOWN_RULE); stamped only when
  // the caller looked the other leads up — else the runner's pre-pass judges it before it is mailed.
  if (crossTownWhy(lead)) return null;
  return { email: e, kind: "named_mailbox", at, rule: NAMED_MAILBOX_RULE, ...(lead.crossTown ? { crossRule: CROSS_TOWN_RULE } : {}) };
}

/**
 * A settlement (7+ letters, the lead's country's gazetteer) an address's local part names, other than the lead's town and not
 * inside a word of the lodging's name (Kovačić, Vrana are surnames / name words there), or null. „frankveszpremvarsany@” for
 * Kővágóörs → Veszprémvarsány; „pitypangtarkany@” for Felsőtárkány → none (the lead's own town holds it).
 */
export function mailboxOtherSettlement(local: string, lead: { readonly name: string; readonly city?: string | null; readonly country?: string | null }): string | null {
  const s = placeKey(local).replace(/[^a-z]/g, "");
  const mine = lead.city ? placeKey(lead.city).replace(/[^a-z]/g, "") : "";
  if (mine.length >= 3 && s.includes(mine)) return null;
  const spans: [number, number][] = [];
  for (const w of foldWord(lead.name).split(/[^a-z0-9]+/).map(placeKey).filter((x) => x.length >= 3)) {
    for (let k = s.indexOf(w); k >= 0; k = s.indexOf(w, k + 1)) spans.push([k, k + w.length]);
  }
  for (let a = 0; a < s.length; a++) {
    for (let b = s.length; b - a >= 7; b--) {
      if (spans.some(([x, y]) => a < y && b > x)) continue;
      const key = s.slice(a, b);
      if (mine && (mine.includes(key) || key.includes(mine))) continue;
      const hit = settlementByKey(lead.country ?? "hu", key);
      if (hit && placeKey(hit.name).replace(/[^a-z]/g, "") !== mine) return hit.name;
    }
  }
  return null;
}

/**
 * The lead's town BESIDE the address or the lodging's name on a third party's page (250 characters), not anywhere on it: a
 * site's frame names its region on every page (HR-B 2026-12-05: brela.hr's header „Makarska rivijera” named Makarska on a
 * Brela villa's page, four Makarska leads took Brela owners' addresses). With neither on the page, the town anywhere.
 */
export function townNearAddress(text: string, lead: { readonly name: string; readonly city?: string | null }, email: string): boolean {
  const c = lead.city ? placeKey(lead.city) : "";
  if (c.length < 3) return false;
  const t = foldWord(text ?? "");
  const marks: number[] = [];
  const e = normEmail(email);
  if (e) for (let i = t.indexOf(e); i >= 0; i = t.indexOf(e, i + 1)) marks.push(i);
  const bare = lead.name.split(/\s+[-–—|]\s+/)[0] ?? lead.name;
  for (const w of distinctiveNameWords(bare, lead.city).slice(0, 3)) for (let i = t.indexOf(w); i >= 0; i = t.indexOf(w, i + 1)) marks.push(i);
  if (!marks.length) return namesTheTown(text, lead.city);
  return marks.some((i) => placeKey(t.slice(Math.max(0, i - 250), i + 250)).includes(c));
}

/**
 * A third party's own contact page (/kontakt, /en/contact.htm, /impressum): the address on it is the portal's or the tourist
 * board's, not a lodging's (HR-B 2026-12-05: visitdrasnice.com/kontakt took lara.urlic@ for two Drašnice leads).
 */
export function siteContactPage(url: string): boolean {
  try {
    const segs = new URL(url).pathname.split("/").filter(Boolean).map((x) => safeDecode(x).toLowerCase()).filter((x) => !/^[a-z]{2}(-[a-z]{2})?$/.test(x));
    return segs.length === 1 && /^(kontakt|kontakti|contact|contacts|contact-us|kontaktiere-uns|impressum|impresum|imprint|o-nama|about|about-us|kapcsolat|elerhetoseg|elerhetosegek)(\.(html?|php|aspx?))?$/.test(segs[0]!);
  } catch {
    return false;
  }
}

// ── Page reads (the runner) ────────────────────────────────────────────────────────────────────────

const EMAIL_RE = /[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?(?:\.[a-z0-9-]{1,63})*\.[a-z]{2,24}/gi;
const ASSET_RE = /\.(png|jpe?g|gif|webp|svg|css|js)$/i;

/** The addresses on a page, de-obfuscated (&#64;, (kukac), [at], %40). */
export function emailsOnPage(html: string): string[] {
  // A mailto whose link text is ANOTHER address is a template's leftover (HR-B 2026-12-05: kosovic-apartmani.com,
  // <a href="mailto:info@webmail.com">dalsi.kosovic@gm…</a>): only the address the guest reads counts.
  const unlinked = html.replace(/(<a\b[^>]*?)\bhref\s*=\s*["']mailto:([^"'?]+)[^"']*["']([^>]*>)([\s\S]{0,300}?)<\/a>/gi, (all, pre: string, href: string, post: string, inner: string) => {
    const shown = inner.replace(/<[^>]+>/g, " ").match(EMAIL_RE)?.[0]?.toLowerCase();
    let target = href;
    try {
      target = decodeURIComponent(href);
    } catch {
      /* keep it as written */
    }
    return shown && shown !== target.trim().toLowerCase() ? `${pre}${post}${inner}</a>` : all;
  });
  const text = unlinked
    .replace(/&#0*64;|&#x0*40;|&commat;/gi, "@")
    .replace(/&#0*46;|&#x0*2e;/gi, ".")
    .replace(/\s*[([{]\s*(kukac|at|et)\s*[)\]}]\s*/gi, "@")
    .replace(/%40/g, "@");
  const out = new Set<string>();
  for (const m of text.matchAll(EMAIL_RE)) {
    const e = m[0].toLowerCase().replace(/^[._%+-]+/, "");
    if (!ASSET_RE.test(e)) out.add(e);
  }
  return [...out];
}

/**
 * A third party's page text without the words of its own host name: the portal's brand is on every page of it, so it
 * never names a lodging (dry run on prod 2026-12-02: „The Villa Adriatic” · Gradac was „named” by every page of
 * croatian-adriatic.eu — the page was Villa Bosac's). Words of 4+ letters of the registrable domain are dropped.
 */
export function withoutHostWords(text: string, url: string, city?: string | null): string {
  // The lead's own town stays even when the domain is named after it: a town's tourist board (brela.hr, tz-lastovo.hr)
  // names the town on every page, but so does the lodging's own entry there (HR-B 2026-12-05: Villa Esperansa · Brela
  // on brela.hr lost its town and with it the proof). The lodging's name and the tie are still read on the rest.
  const townWords = new Set((city ?? "").split(/[\s-]+/).map(placeKey).filter((w) => w.length >= 3));
  // The registrable domain only: a per-lodging subdomain (napsugar-apartman-sarvar.booked.hu) does carry its name.
  const words = siteOf(hostOf(url))
    .split(/[.-]/)
    .filter((w) => w.length >= 4 && !/^(html?|www\d*)$/.test(w) && !townWords.has(placeKey(w)));
  if (!words.length) return text;
  const re = new RegExp(`\\b(${words.map((w) => w.replace(/[^a-z0-9]/g, "")).filter(Boolean).join("|")})\\b`, "gi");
  return text.replace(re, " ");
}

/**
 * A LIST OF OTHER BUSINESSES (coordinator 2026-12-05, QA-1: balatonpartiapartmanok.hu/ettermek — the apartments' restaurant
 * guide gave info@fuzfagrillkert.hu, a pizzeria's, as the lodging's own): a page showing addresses on three or more domains
 * other than its own site's. An address on it not on the site's own domain is another business's, never the lodging's.
 */
export function foreignAddressList(html: string, pageUrl: string): boolean {
  const site = siteOf(hostOf(pageUrl));
  const domains = new Set(emailsOnPage(html).map((x) => x.slice(x.lastIndexOf("@") + 1)).filter((d) => siteOf(d) !== site));
  return domains.size >= 3;
}

/** Is this address on the page's own site's domain? */
export function onPageSite(email: string, pageUrl: string): boolean {
  const d = normEmail(email).slice(normEmail(email).lastIndexOf("@") + 1);
  return !!d && siteOf(d) === siteOf(hostOf(pageUrl));
}

/** Plain text of a page (tags and scripts dropped) — what "the page names X" is read from. */
export function pageText(html: string): string {
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ");
}

const CONTACT_LINK_WORDS =
  /kapcsolat|elerhetoseg|elérhetőség|impresszum|impressum|impresum|imprint|kontakt|contact|about|rolunk|rólunk|foglal|booking|reserv|rezerv|o-nama/i;

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Same-site links that look like a contact / booking page (at most `max`). */
export function contactLinks(html: string, base: URL, max = 4): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    const href = m[1]!;
    const text = m[2]!.replace(/<[^>]+>/g, " ");
    if (!CONTACT_LINK_WORDS.test(safeDecode(href)) && !CONTACT_LINK_WORDS.test(text)) continue;
    let u: URL;
    try {
      u = new URL(href, base);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(u.protocol) || siteOf(u.hostname.replace(/^www\./, "")) !== siteOf(base.hostname.replace(/^www\./, ""))) continue;
    u.hash = "";
    if (!out.includes(u.href) && u.href !== base.href) out.push(u.href);
    if (out.length >= max) break;
  }
  return out;
}

export type Fetcher = (url: string) => Promise<string | null>;
export type Searcher = (query: string, lang: string) => Promise<readonly { link: string; title: string; snippet: string }[]>;

/**
 * Look for evidence: stored first, then the own website, the same lodging's portal pages, and —
 * when a searcher is given — the open web for the exact address. Null = not proven (yet).
 */
/**
 * The portal HID the contact (coordinator 12-06): the listing page loads, shows no e-mail address at all (no address in
 * its text, no mailto: — a call-back form, a hidden contact), and is still THIS lodging's listing — the lead's street
 * address or phone on it. A page showing ANOTHER address, a gone page (404) or another lodging's is not:
 * the old evidence falls (the Apartman Balaton rule, 12-05).
 */
export function portalHidesContact(html: string, lead: Pick<EvidenceLead, "name" | "address" | "city" | "phone">): boolean {
  if (!html) return false;
  if (/mailto:/i.test(html)) return false;
  const text = pageText(html);
  if (/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(text.replace(/&#0*64;|&commat;|\[at\]|\(at\)/gi, "@"))) return false;
  // the lead's street address or phone — the name alone is a namesake's (dlhv.hr/contact-us, a hotel group's page)
  return showsLeadAddress(text, lead) || showsLeadPhone(text, lead.phone);
}

// ── PERSON-NAMED MAPS POINT (coordinator cit3e0ad42e + quality coordinator 12-06, QA: „Kívés András”, Parád, a craft
// workshop's mailbox). The discovery's rule (maps_felderito.person_named / keep, cdf2edf0 — the same lexicon keys
// chainMapsPersonName*, absent = off) ported: a point named like a private person, with no review, no website and a
// category a host's own rental does not carry, may be anything. Its address proves only off a page that shows a
// lodging (a lodging or booking word, evidencePageIsLodging) — never by its name alone, never off a Maps card.

/** The Maps point a lead was found as (scout_place): its category, rating and website. */
export interface MapsPoint {
  readonly category?: string | null;
  readonly rating?: number | null;
  readonly ratingCount?: number | null;
  readonly website?: string | null;
}

let personGivenCache: Set<string> | null = null;
function personGivenNames(): Set<string> {
  if (personGivenCache) return personGivenCache;
  const s = new Set<string>();
  for (const l of allCountryLexicons()) for (const k of ["givenNames", "chainKontaktGivenNames"]) for (const w of lexList(l.iso2, k)) s.add(foldWord(w));
  personGivenCache = s;
  return s;
}

/** A Unicode word character and word boundary: the lexicon's patterns are Python's, whose \b and \w are Unicode. */
const W = String.raw`[\p{L}\p{N}_]`;
const B = String.raw`(?:(?<=${W})(?!${W})|(?<!${W})(?=${W}))`;
const reCache = new Map<string, RegExp | null>();
function lexRe(iso: string, key: string, wrap?: (src: string) => string): RegExp | null {
  const k = `${iso}:${key}`;
  if (!reCache.has(k)) {
    const src = lexString(iso, key);
    // JS's \b and \w are ASCII: „\bés\b” would hit „Kívés”
    const py = src ? src.replace(/\\b/g, B).replace(/\\w/g, W) : null;
    let re: RegExp | null = null;
    try {
      re = py != null ? new RegExp(wrap ? wrap(py) : py, "iu") : null;
    } catch {
      re = null;
    }
    reCache.set(k, re);
  }
  return reCache.get(k)!;
}

/** Python twin: maps_felderito.person_named. */
export function personNamed(name: string, city: string | null | undefined, iso: string): boolean {
  const order = lexString(iso, "chainMapsPersonNameOrder");
  const not = lexRe(iso, "chainMapsPersonNameNotWordRegex");
  const lodging = lexRe(iso, "chainNameLodgingRegex", (s) => String.raw`(?<![\p{L}\p{N}_-])(?:${s})`);
  if (!order || !not || not.test(name) || lodging?.test(name)) return false;
  const words = name.match(/[\p{L}]+/gu) ?? [];
  if (words.length < 2 || words.length > 3 || !words.every((w) => w[0] !== w[0]!.toLowerCase())) return false;
  const toks = words.map((w) => foldWord(w)).filter((t) => !["ev", "e", "v"].includes(t));
  if (!toks.length || (city && toks.includes(foldWord(city)))) return false;
  return personGivenNames().has(order === "family-given" ? toks[toks.length - 1]! : toks[0]!);
}

/** Python twin: maps_felderito.keep's person-named branch — the point carries no lodging proof. */
export function personNamedPoint(lead: { readonly name: string; readonly city?: string | null; readonly country?: string | null; readonly mapsPoint?: MapsPoint | null }): boolean {
  const iso = (lead.country ?? "").toUpperCase();
  const p = lead.mapsPoint;
  if (!iso || !p) return false;
  const cat = lexRe(iso, "chainMapsPersonNameCategoryRegex");
  if (!cat) return false;
  if ((p.rating ?? 0) > 0 || (p.ratingCount ?? 0) > 0 || (p.website ?? "").trim()) return false;
  return cat.test((p.category ?? "").trim()) && personNamed(lead.name, lead.city, iso);
}

/** PERSON_RULE: an evidence of a person-named point judged before the lodging-signal rule is judged again. */
export const PERSON_RULE = 1;

/** Booking words that mark a page as a lodging's (beside the lexicon's lodging words, hasLodgingWord). */
const BOOKING_SIGNAL_WORDS = ["foglal", "booking", "book now", "rezerv", "reserv", "check-in", "nocenje", "unterkunft"];

/** Does the page the evidence was read off show a lodging — a lodging word or a booking signal? No page: no. */
async function evidencePageIsLodging(ev: ContactEvidence, fetchPage: Fetcher): Promise<boolean> {
  if (!ev.url || ev.kind === "maps" || ev.kind === "named_mailbox") return false;
  const html = await fetchPage(ev.url).catch(() => null);
  if (!html) return false;
  const text = pageText(html);
  const t = foldWord(text);
  return hasLodgingWord(text) || BOOKING_SIGNAL_WORDS.some((w) => t.includes(w));
}

/** TRADE_RULE: an evidence whose only source is a trade section's page judged before the rule is judged again. */
export const TRADE_RULE = 1;

/**
 * Is this page in a TOURISM OFFICE'S / SITE'S TRADE SECTION — eating, drinking, wine, a farm's produce, trips, events
 * (lexicon contactTradeSectionPathWords, a whole path segment or a dash-separated part of it: /gdje-jesti/caffe-bar-skor,
 * /Gastronomija-Vino/opg-rubin/)? A name-bearing mailbox on such a page is the café's, the winery's (coordinator 12-06:
 * skorkomiza@ off tz-komiza.hr/gdje-jesti/caffe-bar-skor for „Apartman Škor”).
 */
export function tradeSectionPage(url: string | null | undefined): boolean {
  if (!url) return false;
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    return false;
  }
  const words = new Set(lexListAll("contactTradeSectionPathWords").map((w) => foldWord(w)));
  const segs = foldWord(decodeURIComponent(path));
  // a path naming a lodging is a lodging's page (/smjestaj-i-gastronomija/smjestaj/apartman-julie — prod 12-06)
  if (hasLodgingWord(segs.replace(/[/_.-]+/g, " "))) return false;
  return segs
    .split("/")
    .filter(Boolean)
    .some((seg) => words.has(seg) || seg.split(/[-_.]+/).some((p) => words.has(p)));
}

/**
 * The trade-section page an evidence rests on: its own URL, or — for a proof that reads no page (named_mailbox, maps)
 * — the address's only source pages in the ledger, all of them in a trade section. Null: the rule does not apply.
 */
function tradeSourceOf(ev: ContactEvidence, lead: EvidenceLead): string | null {
  // (the lead's own site's „programs” / „wine” page is its own: not a third party's trade section)
  if (ev.kind === "own_site" || ev.kind === "own_domain") return null;
  if (ev.url) return tradeSectionPage(ev.url) ? ev.url : null;
  const e = normEmail(ev.email);
  const urls = (lead.contacts ?? []).filter((c) => c.kind === "email" && normEmail(c.value) === e && c.sourceUrl).map((c) => c.sourceUrl!);
  return urls.length && urls.every((u) => tradeSectionPage(u)) ? urls[0]! : null;
}

/**
 * A trade-section page vouches for a lodging's address only when it shows the lead's phone or street AND a lodging
 * word (OPG „Rubin”'s page: the owner's phone and „pružanjem usluga smještaja” — kept; Caffe bar Škor's: neither).
 */
async function tradePageTiesLodging(url: string, lead: EvidenceLead, fetchPage: Fetcher): Promise<boolean> {
  const html = await fetchPage(url).catch(() => null);
  if (!html) return false;
  const text = pageText(html);
  return (showsLeadPhone(text, lead.phone) || showsLeadAddress(text, lead)) && hasLodgingWord(text);
}

/** HIDDEN_RULE: a revoked portal evidence is looked at once more for a portal that hid the contact (portalHidesContact). */
export const HIDDEN_RULE = 1;

/** The portal evidence the lead had (stored, or taken back) whose portal has since hidden the contact — kept, dated. */
async function hiddenPortalEvidence(lead: EvidenceLead, fetchPage: Fetcher): Promise<ContactEvidence | null> {
  const e = normEmail(lead.email);
  const stored = lead.contactEvidence;
  const prior =
    stored && stored.kind === "portal" && normEmail(stored.email) === e
      ? { url: stored.url ?? null, at: stored.hidden ?? stored.at }
      : lead.revokedPortal && normEmail(lead.revokedPortal.email) === e
        ? { url: lead.revokedPortal.url ?? null, at: lead.revokedPortal.at }
        : null;
  if (!prior) return null;
  // the page it was read off; without it (an older take-back kept no URL) the lead's portal listings on that host, or all
  // only the lead's OWN portal listing (its portal profiles): the page it was read off when it is one of them, else its
  // listings on that portal — never another site (a hotel group's contact page is no listing)
  const host = prior.url ? siteOf(hostOf(prior.url)) : "";
  const profiles = (lead.portalProfiles ?? []).map((p) => p.url).filter((u): u is string => !!u);
  const profileHosts = new Set(profiles.map((u) => siteOf(hostOf(u))));
  const urls = [
    ...new Set([...(prior.url && profileHosts.has(host) ? [prior.url] : []), ...profiles.filter((u) => !host || siteOf(hostOf(u)) === host)]),
  ];
  for (const url of urls.slice(0, 3)) {
    const html = await fetchPage(url);
    if (html && portalHidesContact(html, lead)) return { email: e, kind: "portal", url, at: prior.at, hidden: prior.at };
  }
  return null;
}

export async function findContactEvidence(
  lead: EvidenceLead,
  fetchPage: Fetcher,
  search: Searcher | null,
  now: Date,
  opts: FindOptions = {},
): Promise<ContactEvidence | null> {
  // A template address is never evidence (placeholderMailbox), even off the own site.
  if (placeholderMailbox(lead.email)) return null;
  // …nor a portal's / listing service's own mailbox (portalMailbox: support@booked.net on a booked.hu listing).
  if (portalMailbox(lead.email)) return null;
  // …nor a catalogue site's own mailbox, a portal not on the list (catalogueSites: info@chorvatske.cz).
  if (lead.catalogueMail) return null;
  // …nor a museum's / gallery's / cultural centre's (institutionMailbox).
  if (institutionMailbox(lead.email, lead)) return null;
  const found =
    (await findEvidence(lead, fetchPage, search, now, opts)) ??
    // …nor is a defective address or one from a namesake elsewhere kept for a hidden contact
    (mailboxDefect(lead.email) || sourceNamesElsewhere(lead) ? null : await hiddenPortalEvidence(lead, fetchPage));
  // Another trade's address only on the lodging's OWN source (TRADE_TIED_KINDS): a portal listing it is the trade's
  // ad for the lodging (coordinator 2026-12-05: improbau.projekt@ on the workers' hostel portal for „Retron Villa”).
  const ev = found && !TRADE_TIED_KINDS.has(found.kind) && tradeMailboxWord(found.email, lead) ? null : found;
  // A contradicting address's evidence carries the rule it was judged by (the gates believe only the current one).
  // So does a public-body domain's (publicDomainOf).
  // So does an address on a domain named after the lodging (namedDomainOf, CONTRA_RULE 4).
  // Every evidence carries the address rule it was judged by (ADDRESS_RULE).
  // A person-named point's address proves only off a page that shows a lodging (personNamedPoint, PERSON_RULE).
  if (ev && personNamedPoint(lead) && !(await evidencePageIsLodging(ev, fetchPage))) return null;
  // An address resting on a trade section's page (a café, a winery, an event) proves only with the lead's phone or
  // street and a lodging word on that page (tradeSourceOf, TRADE_RULE).
  { const trade = ev ? tradeSourceOf(ev, lead) : null;
    if (trade && !(await tradePageTiesLodging(trade, lead, fetchPage))) return null; }
  const stamped = ev ? { ...ev, addrRule: ADDRESS_RULE, personRule: PERSON_RULE, tradeRule: TRADE_RULE } : null;
  return stamped && (contradictingMailbox(stamped.email, lead) || publicDomainOf(stamped.email) || namedDomainOf(stamped.email, lead)) ? { ...stamped, contraRule: CONTRA_RULE } : stamped;
}

/** Options of findContactEvidence. */
export interface FindOptions {
  /** Was this URL refused / unreachable (not a page that said something)? The fetcher's onBlocked records it. */
  readonly isBlocked?: (url: string) => boolean;
  /**
   * Told of a page that showed the address in the lead's town but another postal address beside it (addressConflict):
   * the runner hands such a lead back to the supply at once (coordinator 2026-12-05) — never rewrites the lead's address.
   */
  readonly onAddressConflict?: (url: string) => void;
  /**
   * The address's own domain is another place's now: its home (redirects followed) names another settlement and not
   * the lead's town (coordinator 2026-12-05: borostyan-panzio.hu → Borostyán Szálláshely, Debrecen, for the Répáshuta
   * „Borostyán Vendégház” a portal still listed). No third party's page proves it; the runner hands the lead back.
   */
  readonly onDomainElsewhere?: (url: string, town: string) => void;
  /** The lodging's own site gives another address on its own domain (OWN_SITE_RULE): no other source proves this one. */
  readonly onOwnSiteOther?: (url: string, email: string) => void;
}

/**
 * A settlement (5+ letters, the lead's country's gazetteer) a page names AS ITS PLACE other than the lead's town, or
 * null: in its head (the first 300 characters — title, heading) or after a postal code („4032 Debrecen”). A word
 * elsewhere is no place: „Ihre Familie Klanac” on villa-pavlinka.com is a family's name (blind sample 2026-12-05).
 */
export function otherSettlementNamed(text: string, lead: { readonly city?: string | null; readonly country?: string | null }): string | null {
  const mine = lead.city ? placeKey(lead.city) : "";
  const t = foldWord(text ?? "");
  for (const m of t.matchAll(/[a-z]+(?:[ -][a-z]+)?/g)) {
    const at = m.index ?? 0;
    const placed = at < 300 || /\b\d{4,5}[ ,]*$/.test(t.slice(Math.max(0, at - 10), at));
    if (!placed) continue;
    const ws = m[0].split(/[ -]/);
    for (const k of [ws[0]!, ws.length > 1 ? m[0] : ""]) {
      if (k.replace(/[ -]/g, "").length < 5) continue;
      const key = placeKey(k);
      if (key === mine || mine.includes(key)) continue;
      const hit = settlementByKey(lead.country ?? "hu", key);
      if (hit) return hit.name;
    }
  }
  return null;
}

/**
 * OWN SITE ELSEWHERE (QA-3 2026-12-06: „Sástó”, Budapest, Mészáros u. 18 ← sastohotel.hu, „3200 Gyöngyös-Sástó, Farkas u.
 * 4.”): the site taken for the lodging's own gives its postal address — after a postal code — in ANOTHER settlement and
 * never shows the lead's own address: the site is another place's (or the lead's address is off). The settlement or null.
 * A mention of the town elsewhere on the page („88 km-re Budapesttől”) does not count; only the lead's address does.
 */
export function ownSiteElsewhere(text: string, lead: { readonly city?: string | null; readonly country?: string | null; readonly address?: string | null }): string | null {
  if (showsLeadAddress(text, lead)) return null;
  const mine = lead.city ? placeKey(lead.city) : "";
  const t = foldWord(text ?? "");
  // Every postal-coded settlement of the page; ONE of them in the lead's town and the page is the lead's — a company seat or a registry address elsewhere beside it is
  // not the lodging's place (blind check 12-06: bedaokohaz.hu „7717 Kölked” + Mohács, apartmani-lavica „21312 Podstrana” + Zagreb).
  const towns: string[] = [];
  for (const m of t.matchAll(/\b\d{4,5}[ ,]+([a-z]+(?:[ -][a-z]+)?)/g)) {
    const words = m[1]!.split(/[ -]/);
    for (const k of [m[1]!, words[0]!]) {
      const key = placeKey(k);
      if (key.length < 4) continue;
      if (key === mine || (mine && (mine.includes(key) || key.includes(mine)))) return null;
      const hit = settlementByKey(lead.country ?? "hu", key);
      if (hit) {
        towns.push(hit.name);
        break;
      }
    }
  }
  // …and so does the lead's town as a WORD of the page („Alsónémedi és Dunaharaszti határán” on videkipanzio.hu, its
  // seat in Budapest) — an inflected mention („88 km-re Budapesttől”) is a direction, not its place.
  const tokens = new Set(t.split(/[^a-z]+/).filter(Boolean).map(placeKey));
  if (!towns.length || (mine && (tokens.has(mine) || placeKey(t).includes(` ${mine} `)))) return null;
  return towns[0]!;
}

/**
 * The address's SOURCE names another settlement (QA-2 2026-12-06: dubrava.apartman@ for „Apartmani Dubrava”,
 * Podstrana–Grbavac, read off facebook.com/p/Studio-apartman-Dubrava-Zagreb-…): the URL path of the page the address
 * came from (raw.contacts[].sourceUrl, any source kind) carries a settlement of the lead's country other than the
 * lead's town, and never the lead's town. A namesake elsewhere — no evidence of any kind. Only the PATH is read, not the
 * host (a lodging's own domain often names the nearby big town: split-apartments.com for Podstrana). Returns the
 * other settlement's name, else null. Words of the lodging's name, lodging-type words, given names and the lexicon's
 * everyday place words (commonPlaceWords) are not read as a settlement.
 */
export const SOURCE_PLACE_RULE = 1;
export function sourceNamesElsewhere(lead: Pick<EvidenceLead, "name" | "email" | "city" | "country" | "contacts">): string | null {
  const email = normEmail(lead.email);
  if (!email.includes("@") || !lead.city) return null;
  const urls = (lead.contacts ?? []).filter((c) => c.kind === "email" && normEmail(c.value) === email && c.sourceUrl).map((c) => c.sourceUrl!);
  if (!urls.length) return null;
  const iso = (lead.country ?? "hu").toLowerCase();
  const mine = placeKey(lead.city);
  const cityParts = foldWord(lead.city).split(/[^a-z]+/).filter((w) => w.length >= 3).map(placeKey);
  const types = nameTypeWordSet();
  const given = givenNameSet();
  const nameKeys = new Set(foldWord(lead.name).split(/[^a-z0-9]+/).map(placeKey).filter(Boolean));
  // settlement names that are everyday words („marina”, „luka”, „polje”): not read as a place
  const common = new Set(lexList(iso, "commonPlaceWords").map(placeKey));
  for (const u of urls) {
    let path = "";
    try {
      path = decodeURIComponent(new URL(u).pathname);
    } catch {
      continue;
    }
    // camelCase pieces read apart („JovicPag” → jovic, pag — QA-2 2026-12-06, Apartmani Jović in Mali Lošinj); a piece
    // of a split joined word may be three letters (Pag, Rab), a plain path word not
    const pieces = new Set<string>();
    const toks: string[] = [];
    for (const word of path.split(/[^\p{L}]+/u).filter(Boolean)) {
      const parts = word.split(/(?<=\p{Ll})(?=\p{Lu})/u);
      for (const part of parts) {
        const k = placeKey(foldWord(part));
        if (!k) continue;
        toks.push(k);
        if (parts.length > 1) pieces.add(k);
      }
    }
    // the lead's town (or a part of it) on the path: the source is the lead's place
    if (toks.some((t) => t === mine || cityParts.includes(t))) return null;
    const skip = (t: string): boolean =>
      t.length < (pieces.has(t) ? 3 : 4) || nameKeys.has(t) || [...nameKeys].some((k) => k.startsWith(t)) || types.has(t) || isTypeCompound(t, types) || given.has(t) || common.has(t);
    for (let i = 0; i < toks.length; i++) {
      for (const key of [i + 1 < toks.length ? placeKey(`${toks[i]} ${toks[i + 1]}`) : "", toks[i]!]) {
        if (!key || skip(key)) continue;
        if (mine.includes(key) || key.includes(mine)) return null;
        const hit = settlementByKey(iso, key);
        if (hit && placeKey(hit.name) !== mine) return hit.name;
      }
    }
  }
  return null;
}

async function findEvidence(
  lead: EvidenceLead,
  fetchPage: Fetcher,
  search: Searcher | null,
  now: Date,
  opts: FindOptions,
): Promise<ContactEvidence | null> {
  // A defective address (mailboxDefect) is never proven, whatever page shows it.
  if (mailboxDefect(lead.email)) return null;
  // …nor one whose source page names another settlement (sourceNamesElsewhere, SOURCE_PLACE_RULE).
  if (sourceNamesElsewhere(lead)) return null;
  // An agency's holiday home (agencyLead): only its own Maps / OSM card's address.
  if (agencyLead(lead)) {
    const st = storedEvidence(lead, now);
    return st?.kind === "maps" ? st : null;
  }
  const stored = storedEvidence(lead, now);
  // The no-read own_domain form (a domain bearing the name and a lodging word, the lead's website): the site is read
  // when it loads — an own site in another settlement or an intermediary's page is not the lodging's (prod 12-06:
  // sastohotel.hu, 3200 Gyöngyös-Sástó, proved „Sástó”, Budapest, again an hour after its own-site evidence fell).
  if (stored?.kind === "own_domain" && !stored.unread) {
    const homeRaw = stored.url ? await fetchPage(stored.url) : null;
    if (homeRaw) {
      const away = ownSiteElsewhere(pageText(homeRaw), lead);
      if (away) {
        opts.onDomainElsewhere?.(stored.url!, away);
        return null;
      }
      if (multiLodgingPage(pageText(homeRaw), lead) || affiliateGuidePage(homeRaw)) return null;
    }
  }
  if (stored) return stored;
  const e = normEmail(lead.email);
  if (!e.includes("@")) return null;
  const at = now.toISOString();
  // A free mailbox carrying ANOTHER lodging's name (contradictingMailbox) is believed only on a source that ties
  // it to THIS lead: its own site showing it, its own portal page, its own OSM object / Maps card (stored above) —
  // never on a name match (named_site, named_mailbox, named_web).
  const contra = contradictingMailbox(e, lead);
  // An address on a public body's domain likewise (publicDomainOf): no name match, no domain match, no page of a
  // public body's own site.
  const pub = publicDomainOf(e);
  // An address on a domain named after the lodging (namedDomainOf, CONTRA_RULE 4): only a page naming the lead's
  // TOWN ties it — never the name, never a site that names the lodging but not the town (a namesake elsewhere).
  const namedDom = contra ? null : namedDomainOf(e, lead);
  // An address of another trade (tradeMailboxWord: mjenjacnica, dental, szerviz …) likewise: never on a name match —
  // a page must show it AND name the lodging (coordinator 2026-12-05: mjenjacnica.dioklecijan@ was named_site).
  const trade = !!tradeMailboxWord(e, lead);

  // ① the own website: home + contact pages.
  const own = pub && onPublicSite(lead.website) ? null : ownWebsite(lead.website, lead.name);
  let ownLoaded = false;
  // The address the lodging's own site gives on its own domain, when it is not this one (OWN_SITE_RULE).
  let ownSiteMail: { url: string; email: string } | null = null;
  if (own) {
    let base: URL | null = null;
    try {
      base = new URL(own);
    } catch {
      base = null;
    }
    const homeRaw = base ? await fetchPage(base.href) : null;
    // an affiliate guide's card (affiliateGuidePage) is a third party's page, judged as a portal below — never the own site
    // …and so is an intermediary's page offering several lodgings (multiLodgingPage)
    const home = homeRaw && (affiliateGuidePage(homeRaw) || multiLodgingPage(pageText(homeRaw), lead)) ? null : homeRaw;
    ownLoaded = !!home;
    // CONTRA_RULE 5: the lead's own website on the address's domain, which refuses us (403 to the prod IP) — not a
    // page that names another town — vouches (the domain names the lodging: namedDom), but only
    // when that website came from the lead's own source object (its Maps / OSM card: scrapedContact.website), never
    // from a contact search or the address itself (coordinator 2026-12-04: else the address proves itself — the
    // Borostyán's would have).
    const fromSource =
      !!lead.sourceKind && OWN_SOURCE_OBJECTS.has(lead.sourceKind) && !!lead.sourceWebsite && siteOf(hostOf(lead.sourceWebsite)) === namedDom;
    if (!home && base && namedDom && fromSource && siteOf(base.hostname.replace(/^www\./, "")) === namedDom && opts.isBlocked?.(base.href)) {
      return { email: e, kind: "own_domain", url: base.href, at, unread: true };
    }
    // The site must be THIS lodging's: it names the lodging or its town (a namesake's site is not;
    // measured 2026-12-02: a lead's „website” molnar.hu was a car dealer's, chevrolet@molnar.hu).
    const homeText = home ? pageText(home) : "";
    const lodgingNamed = !!home && namesTheLodging(homeText, lead.name, lead.city, true);
    const townNamed = !!home && namesTheTown(homeText, lead.city);
    // The name alone is not enough when it is a surname („Molnár panzió” ← molnar.hu, Molnár Kft.):
    // then the page must also speak of lodging.
    // A domain-named address on the own site's own domain: that site must name the town (CONTRA_RULE 4).
    const onNamedSite = !!namedDom && !!base && siteOf(base.hostname.replace(/^www\./, "")) === namedDom;
    // OWN SITE ELSEWHERE: its postal address in another settlement, the lead's never shown — no own-site evidence, the
    // runner hands the lead back (onDomainElsewhere).
    const elsewhereHome = home ? ownSiteElsewhere(homeText, lead) : null;
    if (elsewhereHome && base) {
      opts.onDomainElsewhere?.(base.href, elsewhereHome);
      return null;
    }
    // OWN_SITE_TIE_RULE: the home (or the contact page showing the address) speaks of lodging and shows THIS lodging.
    const homeTie = !!home && ownSiteIsLodgings(homeText, lead);
    if (home && base && (townNamed || (!onNamedSite && lodgingNamed && hasLodgingWord(homeText)))) {
      // (an own page listing other businesses' addresses — a restaurant / programme guide — shows no contact of its own)
      const listed = (html: string, url: string): boolean => foreignAddressList(html, url) && !onPageSite(e, url);
      if (homeTie && emailsOnPage(home).includes(e) && !listed(home, base.href) && !webmakerAddress(home, e, lead, base.href)) return { email: e, kind: "own_site", url: base.href, at };
      const siteKey = siteOf(base.hostname.replace(/^www\./, ""));
      const onOwnDomain = (html: string): string[] => emailsOnPage(html).filter((x) => siteOf(x.slice(x.lastIndexOf("@") + 1)) === siteKey && !placeholderMailbox(x));
      ownSiteMail ??= onOwnDomain(home)[0] ? { url: base.href, email: onOwnDomain(home)[0]! } : null;
      const domain = e.slice(e.lastIndexOf("@") + 1);
      if (homeTie && !pub && !FREEMAIL.test(`@${domain}`) && siteOf(domain) === siteOf(base.hostname.replace(/^www\./, ""))) {
        return { email: e, kind: "own_domain", url: base.href, at };
      }
      let anyTie = homeTie;
      // Another address the own site shows (any provider): the lodging's own word against a name match (③, below).
      const shownOther = (html: string, url: string): string | null =>
        emailsOnPage(html).find(
          (x) =>
            x !== e &&
            !placeholderMailbox(x) &&
            !portalMailbox(x) &&
            // a host's role address (domain@gweb.hu on lover.hu) or a defective one (czanekne@gmail.hu) is nobody's word
            !/^(?:domain|webmaster|hostmaster|postmaster|admin|abuse|no-?reply)@/.test(x) &&
            !mailboxDefect(x) &&
            !webmakerAddress(html, x, lead, url) &&
            !listed(html, url) &&
            !publicDomainOf(x),
        ) ?? null;
      let siteOther: { url: string; email: string } | null = shownOther(home, base.href) ? { url: base.href, email: shownOther(home, base.href)! } : null;
      for (const link of contactLinks(home, base)) {
        const page = await fetchPage(link);
        const away = page ? ownSiteElsewhere(pageText(page), lead) : null;
        if (away) {
          opts.onDomainElsewhere?.(link, away);
          return null;
        }
        const tie = homeTie || (!!page && ownSiteIsLodgings(`${homeText} ${pageText(page)}`, lead));
        anyTie ||= tie;
        if (page && tie && !(pub && onPublicSite(link)) && emailsOnPage(page).includes(e) && !listed(page, link) && !webmakerAddress(page, e, lead, link) && !webmakerAddress(home, e, lead, base.href)) return { email: e, kind: "own_site", url: link, at };
        if (page && !ownSiteMail && onOwnDomain(page)[0]) ownSiteMail = { url: link, email: onOwnDomain(page)[0]! };
        if (page && tie && !siteOther && shownOther(page, link)) siteOther = { url: link, email: shownOther(page, link)! };
      }
      // the address on the site's own domain, the contact page showing THIS lodging (its address on „Elérhetőségek”)
      if (anyTie && !homeTie && !pub && !FREEMAIL.test(`@${domain}`) && siteOf(domain) === siteKey) return { email: e, kind: "own_domain", url: base.href, at };
      // ③ on the own site: the address carries the lodging's name and the site names the lodging AND
      //    its town (the address itself is shown as an image or behind a form there).
      //    Not when the site SHOWS another address (QA-3 12-07: hajos.iroda@t-online.hu, typed in by a curator, for the
      //    Szeged „Hajós Ház” whose hajoshaz.eu gives magdolna.pakaski@gmail.com): the lodging's own word wins — that
      //    address is the candidate, the runner hands the lead back.
      if (!contra && !trade && !pub && !namedDom && lodgingNamed && townNamed && mailboxNamesLodging(e, lead)) {
        if (siteOther) {
          opts.onOwnSiteOther?.(siteOther.url, siteOther.email);
          return null;
        }
        return { email: e, kind: "named_site", url: base.href, at, siteRule: NAMED_SITE_RULE };
      }
    }
    // ① SAME DOMAIN (coordinator 2026-12-02 night: „a domain gyökér-egyezése is legyen bizonyíték”):
    //    the address is on the own website's domain. A page with real text vouches when it speaks of
    //    the lead's town or of lodging (a car dealer's molnar.hu does neither); a page that does not
    //    load, or is a script shell, leaves it to the domain's name — it must name the lodging.
    if (base && !pub) {
      const domain = e.slice(e.lastIndexOf("@") + 1);
      if (!FREEMAIL.test(`@${domain}`) && siteOf(domain) === siteOf(base.hostname.replace(/^www\./, ""))) {
        const thin = !home || homeText.trim().length < THIN_PAGE_CHARS;
        // (a page that does not load proves only a website off the lead's own Maps / OSM card — never a guessed one;
        // a page with text must show THIS lodging: OWN_SITE_TIE_RULE)
        const fromCard = !!lead.sourceKind && OWN_SOURCE_OBJECTS.has(lead.sourceKind) && !!lead.sourceWebsite && siteOf(hostOf(lead.sourceWebsite)) === siteOf(domain);
        if (thin ? !namedDom && fromCard && domainNamesLodging(domain, lead) : homeTie && (namedDom ? townNamed : true)) {
          return { email: e, kind: "own_domain", url: base.href, at };
        }
      }
    }
  }

  // THE LODGING'S OWN SITE GIVES ANOTHER ADDRESS ON ITS OWN DOMAIN (coordinator 2026-12-05: Apartman Balaton, Balatonlelle —
  // apartman-balaton.eu/kapcsolat gives info@apartman-balaton.eu, a portal's freemail zsoltkruppai@ came from another listing):
  // the own site's address wins — no portal, web page or name proves another one; the runner hands the lead back.
  if (ownSiteMail && normEmail(ownSiteMail.email) !== e) {
    opts.onOwnSiteOther?.(ownSiteMail.url, ownSiteMail.email);
    return null;
  }

  // ① THE ADDRESS'S OWN DOMAIN AS THE SITE: when the stored website is a portal / missing / another
  //    site, the address's own domain may be the lodging's site (recepcio@centralvendeghaz.hu, the
  //    website a booking page). Read only for a domain that names the lodging (not an ISP's mail:
  //    ohb.hu, sztgnet.hu …), and it vouches only when its home names the lodging AND the lead's town
  //    (bfnp.hu is a national park's). A bare given name in the domain is not enough here: annagrandhotel.hu
//    is not „Anna Vendégház”'s.
  {
    const domain = e.slice(e.lastIndexOf("@") + 1);
    const mailSite = siteOf(domain);
    const ownKey = own ? siteOf(hostOf(own)) : "";
    // The stored website on the same domain that did not load (a dead deep link: /en/impressum/) leaves its root to read.
    if (!pub && !contra && !FREEMAIL.test(`@${domain}`) && !freemailRe(lead.country).test(`@${domain}`) && (mailSite !== ownKey || !ownLoaded) && domainNamesLodging(domain, lead, false, true)) {
      for (const url of [`https://${mailSite}/`, `https://www.${mailSite}/`, `http://${mailSite}/`]) {
        if (!ownWebsite(url)) break;
        const page = await fetchPage(url);
        if (!page) continue;
        const text = pageText(page);
        // The domain's own home names another settlement and not the lead's town: another place's address now —
        // no portal or web page proves it (opts.onDomainElsewhere).
        const other = text.trim().length >= THIN_PAGE_CHARS && !namesTheTown(text, lead.city) ? otherSettlementNamed(text, lead) : null;
        if (other) {
          opts.onDomainElsewhere?.(url, other);
          return null;
        }
        // The name without a portal's room-type suffix („HorizOND Vendégház - Four-Bedroom House”: „four” is on no
        // lodging's own page — prod 2026-12-04 blind sample, horizond.hu, juharwellness.hu).
        const bare = lead.name.split(/\s+[-–—|]\s+/)[0] || lead.name;
        // …or, the domain naming the lodging, its home shows the lead's own street AND house number (the Central Lodge
        // at Arany János u. 14 on centralvendeghaz.hu, whose page says „Centrál Vendégház”).
        const streetTie = !!postalAddresses(lead.address ?? "")[0]?.numbers.length && showsLeadAddress(text, lead);
        // …and the home is a LODGING's (ownSiteIsLodgings: lodging words AND the lead's address, phone or whole name) — a
        // lodging word somewhere in a news portal's text is not (QA 12-06: kontakt@danica.hr, a Croatian news site, for
        // „Apartmani Danica Omiš”)
        if ((namesTheLodging(text, bare, lead.city, true) || streetTie) && namesTheTown(text, lead.city) && hasLodgingWord(text) && ownSiteIsLodgings(text, lead)) {
          // The domain is tied to THIS lead by nothing but its name, so the address rule holds (ADDRESS_RULE 2,
          // coordinator 2026-12-05: recepcio@centralvendeghaz.hu is the Central Lodge's at Arany János u. 14, not the
          // „Central Studio Apartment”'s at Mészöly Géza u. 10): a home giving another postal address in the town is
          // another place's, and a name whose only mark is one everyday word („Central”, „Otthon”) needs the lead's
          // own street on the page. Judged per lead: one lead's proof never carries over to another.
          if (addressConflict(text, lead)) {
            opts.onAddressConflict?.(url);
            break;
          }
          if (singleEverydayName(bare, lead.city) && !showsLeadAddress(text, lead)) break;
          return { email: e, kind: "own_domain", url, at };
        }
        break;
      }
    }
  }

  // ② the same lodging's portal pages: matched profiles (name + place), then listings whose page
  //    names the lodging AND its town. ②③ are third parties: not for a town-named address.
  if (townNotLodgingMailbox(e, lead)) return null;
  const seen = new Set<string>();
  // The address rule on a third party's page (townPageTies); a conflicting postal address is reported to the runner.
  const ties = (text: string, url: string): boolean => {
    if (addressConflict(text, lead)) {
      opts.onAddressConflict?.(url);
      return false;
    }
    // another house's card: its slug names another lodging, or its phone by the address is not the lead's
    // (the lead's own street address on the card outweighs a phone of its own: an owner has more numbers — prod 12-06,
    // Pohl Ház, Csopak, Berekháti u. 33 on szallas.613.hu with another mobile; Aranka Apartman with the landline)
    if (foreignSlug(url, lead) || (phoneContradicts(text, e, lead.phone) && !showsLeadAddress(text, lead))) return false;
    return townPageTies(text, lead);
  };
  // The lodging's OWN pages (its website, the address's own domain, a domain named after it — apartmanmarinerosibenik.com):
  // their contact page is the lodging's, and the town anywhere on them is the lodging's (townNearAddress is for third parties).
  const mailSite = FREEMAIL.test(`@${e.slice(e.indexOf("@") + 1)}`) ? "" : siteOf(e.slice(e.indexOf("@") + 1));
  const ownish = (url: string): boolean => {
    const site = siteOf(hostOf(url));
    if (!site) return false;
    // (the address's own domain is the lodging's only when it names the lodging: dlhv.hr/contact-us is a hotel group's
    // own contact page, not „Room Dioklecijan”'s — QA-3 2026-12-06)
    if ((own && site === siteOf(hostOf(own))) || (mailSite && site === mailSite && domainNamesLodging(mailSite, lead, false, true))) return true;
    const label = site.split(".")[0] ?? "";
    return namesTheLodging(label, lead.name, lead.city) && !isPortalHost(url);
  };
  // ②a the page a curator (console emailSource) or the supply's Facebook match (source „facebook”) saw the address
  //     on — coordinator 2026-12-04: 390 of 418 unproven waiting addresses were curated with no source; positive
  //     evidence only: the page is READ and must show the address AND name the lodging and its town. A page that
  //     cannot be read (Facebook's login wall, a 403) gives none — a link is a lead to check, never a proof.
  for (const c of lead.contacts ?? []) {
    if (c.kind !== "email" || (c.source !== "curator" && c.source !== "facebook") || !c.sourceUrl || normEmail(c.value) !== e || seen.has(c.sourceUrl)) continue;
    if (isBotWallUrl(c.sourceUrl) || (pub && onPublicSite(c.sourceUrl))) continue;
    // another site's own contact page is that site's address, not a lodging's (siteContactPage)
    if (siteContactPage(c.sourceUrl) && !ownish(c.sourceUrl)) continue;
    seen.add(c.sourceUrl);
    // a business record (businessRecord.ts — an Airbnb listing's EU-DSA business block, a company register's record:
    // GR ΓΕΜΗ) is read STRUCTURALLY through its own polite reader (the GEMI page is a script app, its data is JSON):
    // the record holds the lead's phone, or names the lodging and its town, and the address is the owner's own mailbox
    const biz = await businessRecordEvidence(c.sourceUrl, { name: lead.name, city: lead.city ?? "", lat: lead.lat ?? null, lon: lead.lng ?? null, phone: lead.phone ?? null }, e);
    if (biz === true) return { email: e, kind: "register", url: c.sourceUrl, at };
    if (biz === false) continue;
    const page = await fetchPage(c.sourceUrl);
    if (!page || !emailsOnPage(page).includes(e)) continue;
    // a lodging register's record page (lodgingRegister.ts — PT RNAL) is read STRUCTURALLY: the record names the lodging
    // and its town (or holds its phone), and the address is a PERSON holder's (a management office's never); a register
    // page that does not prove it proves nothing by the free-text rules below either
    const reg = registerRecordEvidence(c.sourceUrl, page, { name: lead.name, city: lead.city ?? "", lat: lead.lat ?? null, lon: lead.lng ?? null, phone: lead.phone ?? null, ids: lead.registerIds }, e);
    if (reg === true) return { email: e, kind: "register", url: c.sourceUrl, at };
    if (reg === false) continue;
    const text = withoutHostWords(pageText(page), c.sourceUrl, lead.city);
    if (contra && namesForeign(text, contra)) continue;
    // a club's / an association's / a school's page (organisationPage): its address is not a lodging's
    if (organisationPage(pageText(page), lead)) continue;
    const bare = lead.name.split(/\s+[-–—|]\s+/)[0] || lead.name;
    if (namesTheLodging(text, bare, lead.city, true) && (ownish(c.sourceUrl) ? namesTheTown(text, lead.city) : townNearAddress(text, lead, e)) && ties(text, c.sourceUrl)) {
      const ownKey2 = own ? siteOf(hostOf(own)) : "";
      const kind2 = ownKey2 && siteOf(hostOf(c.sourceUrl)) === ownKey2 && !affiliateGuidePage(page) ? "own_site" : "portal";
      if (kind2 === "own_site" || !portalHomeMailbox(e, c.sourceUrl, lead)) return { email: e, kind: kind2, url: c.sourceUrl, at };
    }
  }
  for (const p of lead.portalProfiles ?? []) {
    if (!p.url || seen.has(p.url) || !profileIsSameLodging(p, lead)) continue;
    if (contra && namesForeign(p.title, contra)) continue;
    if (pub && onPublicSite(p.url)) continue;
    seen.add(p.url);
    const page = await fetchPage(p.url);
    if (page && contra && namesForeign(pageText(page), contra)) continue;
    if (page && emailsOnPage(page).includes(e) && !portalHomeMailbox(e, p.url, lead)) return { email: e, kind: "portal", url: p.url, at };
  }
  for (const l of (lead.listings ?? []).slice(0, 6)) {
    if (seen.has(l.url) || (pub && onPublicSite(l.url)) || (siteContactPage(l.url) && !ownish(l.url))) continue;
    seen.add(l.url);
    const page = await fetchPage(l.url);
    if (!page || !emailsOnPage(page).includes(e)) continue;
    const text = withoutHostWords(pageText(page), l.url, lead.city);
    // A page naming the address's OTHER lodging is that lodging's (CONTRA_RULE 2).
    if (contra && namesForeign(text, contra)) continue;
    if (organisationPage(pageText(page), lead)) continue;
    if (namesTheLodging(text, lead.name, lead.city, true) && (ownish(l.url) ? namesTheTown(text, lead.city) : townNearAddress(text, lead, e)) && ties(text, l.url) && !portalHomeMailbox(e, l.url, lead)) return { email: e, kind: "portal", url: l.url, at };
  }

  // ④ the address carries the lodging's name on a free provider's or the lodging-named domain (no search
  //    spent on it).
  const namedBox = contra || pub || namedDom ? null : namedMailboxEvidence(lead, at);
  if (namedBox) return namedBox;

  // ③ the open web: a page showing the address that names the lodging and its town. An address that
  //    carries the lodging's name needs only the town on that page.
  // A public-body address: the open web is no source of its own (a town's page shows the town's mailboxes).
  //    The address rule (townPageTies, coordinator 2026-12-05): the town alone ties nothing — another address of the
  //    town on the page rejects it, and without the lead's own street the page must name the lodging AS a lodging.
  const named = !pub && !contra && !trade && mailboxNamesLodging(e, lead);
  const webPage = async (url: string): Promise<ContactEvidence | null> => {
    if (seen.has(url) || (siteContactPage(url) && !ownish(url))) return null;
    seen.add(url);
    const page = await fetchPage(url);
    if (!page || !emailsOnPage(page).includes(e)) return null;
    const text = withoutHostWords(pageText(page), url, lead.city);
    if (organisationPage(pageText(page), lead)) return null;
    if (!(ownish(url) ? namesTheTown(text, lead.city) : townNearAddress(text, lead, e))) return null;
    if (contra && namesForeign(text, contra)) return null;
    if (!(named || namesTheLodging(text, lead.name, lead.city, true)) || !ties(text, url)) return null;
    return { email: e, kind: named ? "named_web" : "portal", url, at };
  };
  // The page a stored open-web evidence came from is read again (ADDRESS_RULE: an older rule's evidence is judged anew
  // without spending a search on it).
  // (…or the page of a portal evidence taken back: re-read once under today's rules — HIDDEN_RULE, prod 12-06)
  const prior =
    lead.contactEvidence ?? (lead.revokedPortal?.url ? { email: lead.revokedPortal.email, kind: "portal" as const, url: lead.revokedPortal.url, at: lead.revokedPortal.at } : null);
  if (!pub && prior?.url && normEmail(prior.email) === e && (prior.kind === "named_web" || prior.kind === "portal") && !(pub && onPublicSite(prior.url))) {
    const again = await webPage(prior.url);
    if (again) return again;
  }
  if (search && !pub) {
    const results = await search(`"${e}"`, (lead.country ?? "hu").toLowerCase());
    for (const r of results.slice(0, 5)) {
      const hit = await webPage(r.link);
      if (hit) return hit;
    }
  }
  return null;
}

/** The register ids a lead's own listing page printed (raw.registerIds: [{cc, id, url, at}]). */
export function storedRegisterIds(raw: Record<string, unknown> | null | undefined): string[] {
  const v = raw?.registerIds;
  return Array.isArray(v) ? v.map((x) => String((x as { id?: unknown })?.id ?? "")).filter(Boolean) : [];
}

/** The evidence input of a stored lead row (name, pin and its raw JSON). */
export function evidenceLeadFromRaw(name: string, lat: number | null, lng: number | null, raw: Record<string, unknown>): EvidenceLead {
  const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  return {
    name: (raw.name as string) || name,
    email: normEmail(raw.email as string),
    city: (raw.city as string) ?? null,
    address: (raw.address as string) ?? null,
    contactEvidence: raw.contactEvidence && typeof raw.contactEvidence === "object" ? (raw.contactEvidence as ContactEvidence) : null,
    country: (raw.country as string) ?? null,
    lat,
    lng,
    website: (raw.website as string) ?? null,
    contacts: arr(raw.contacts),
    portalProfiles: arr(raw.portalProfiles),
    listings: arr(raw.listings),
    sourceKind: Array.isArray(raw.sources) && typeof raw.sources[0] === "string" ? (raw.sources[0] as string) : null,
    sourceEmail:
      raw.scrapedContact && typeof raw.scrapedContact === "object"
        ? (((raw.scrapedContact as Record<string, unknown>).email as string | null) ?? null)
        : null,
    sourceWebsite:
      raw.scrapedContact && typeof raw.scrapedContact === "object"
        ? (((raw.scrapedContact as Record<string, unknown>).website as string | null) ?? null)
        : null,
    phone: typeof raw.phone === "string" ? raw.phone : null,
    registerIds: storedRegisterIds(raw),
    otherEmails: Array.isArray(raw.otherEmails) ? (raw.otherEmails as unknown[]).filter((x): x is string => typeof x === "string") : [],
    emailCuratedAt: typeof raw.emailCuratedAt === "string" ? raw.emailCuratedAt : null,
    revokedPortal:
      raw.contactEvidenceRevoked && typeof raw.contactEvidenceRevoked === "object" && (raw.contactEvidenceRevoked as ContactEvidence).kind === "portal"
        ? (raw.contactEvidenceRevoked as ContactEvidence)
        : null,
  };
}

/** A page fetcher with a timeout and a size cap (HTML/text only). */
/**
 * The page reader. `onBlocked`: told of a URL that refused us or did not answer (401 / 403 / 429 / 451 / 5xx, a network
 * error, a timeout) — not a page that said something (CONTRA_RULE 5: the prod IP is refused by many Hungarian hosts).
 */
export function httpFetcher(timeoutMs = 12_000, onBlocked?: (url: string) => void, fallback?: Fetcher): Fetcher {
  return async (url) => {
    try {
      const r = await fetch(url, {
        headers: { "user-agent": "Mozilla/5.0 (X11; Linux x86_64) citoviso-contact-evidence/1.0", accept: "text/html,*/*" },
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!r.ok) {
        // A 403 / 429 to the prod IP: the page is asked once more through the relay (fetchRelay.ts — the dev machine
        // reads it, GET only); its text is judged here unchanged. Only when that gives nothing is the page refused.
        if ((r.status === 403 || r.status === 429) && fallback) {
          const t = await fallback(url).catch(() => null);
          if (t !== null) return t;
        }
        if ([401, 403, 429, 451].includes(r.status) || r.status >= 500) onBlocked?.(url);
        return null;
      }
      const ct = r.headers.get("content-type") ?? "";
      if (ct && !/html|text/i.test(ct)) return null;
      // Decode by the page's own charset (header, else <meta>): a Latin-2 page read as UTF-8 loses its accents, and
      // „Pécs” is no longer found on it (prod 2026-12-04: napraforgopanzio.hu, ISO-8859-2).
      const buf = Buffer.from(await r.arrayBuffer()).subarray(0, 2_000_000);
      const head = buf.subarray(0, 4096).toString("latin1");
      const cs = (/charset=["']?([a-z0-9_-]+)/i.exec(ct)?.[1] ?? /<meta[^>]+charset=["']?([a-z0-9_-]+)/i.exec(head)?.[1] ?? "utf-8").toLowerCase();
      try {
        return new TextDecoder(cs).decode(buf);
      } catch {
        return new TextDecoder("utf-8").decode(buf);
      }
    } catch (err) {
      // A timeout / reset is a page that did not answer; a name that does not resolve is a dead domain (decides).
      const code = String((err as { cause?: { code?: string } })?.cause?.code ?? "");
      const name = String((err as Error)?.name ?? "");
      if (name === "TimeoutError" || name === "AbortError" || /ECONNRESET|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|UND_ERR_SOCKET|EPIPE/.test(code)) onBlocked?.(url);
      return null;
    }
  };
}
