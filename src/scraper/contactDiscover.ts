// CONTACT DISCOVERY FOR A LEAD WITH NO E-MAIL — every candidate passes the positive-evidence gate (ADR-0539).
//
// Coordinator 2026-12-02 evening (brief „1772 e-mail nélküli lead”): 1 772 leads stood on „TARTVA: e-mail-cím nélkül
// nem küldünk” with an approved plan and no address. The contact finder outside the repo (uj-lanc/kontakt) had
// looked at 1 770 of them; its last word was „kétes” (an address seen, not trusted) for 342 and „nincs” for 1 343,
// and the 106 addresses the ledger had read off the own site were refused by the old deny rules. Since ADR-0539 the
// question is no longer „does a deny rule fire” but „is there evidence the address is THIS lodging's, at THIS place” —
// and that question can be asked of every address a source shows, not only of the one a curator typed.
//
// So: gather the candidate addresses from the lead's own sources — the contact ledger (raw.contacts, any verdict),
// the own website's home and contact pages, the same lodging's portal profiles (and their stored e-mail), the
// listings — and keep one only when findContactEvidence (contactEvidence.ts) proves it for this lead. The deny rules
// stay the second line (foreignMailboxReason). Discovery adds two guards a typed address does not need, because
// here no person chose the address:
//   · a DIRECTORY is no own site — a website whose registrable domain is the website of several other leads too
//     (tata.kornyeke.hu/wagner-apartman-tata: the page names the town, its info@kornyeke.hu is the directory's);
//     the runner passes the shared sites in (`directorySites`);
//   · an address found for two leads, or already carried by another lead, is no one's own (the runner drops it);
//   · a THIRD PARTY's address is not the lodging's even on a page that proves the page is the lodging's
//     (`thirdPartyMailbox`; dry run on prod 2026-12-02: support@booked.net on 109 booked.hu profiles, the web
//     agency's / PMS's footer address on the own site — hello@vortexpms.com, info@hellovaio.com —, another
//     lodging's info@chiantiapartments.hu on a portal page of „Napsugár”). The address must be on the own site's
//     domain, on a free provider, or carry the lodging's name; on a portal page never on the portal's own brand.
// Pure apart from the fetcher; the runner (scripts/contact-evidence-run.mts --discover) writes.
import {
  type ContactEvidence,
  type EvidenceKind,
  type EvidenceLead,
  type Fetcher,
  contactLinks,
  emailsOnPage,
  findContactEvidence,
  hostOf,
  mailboxNamesLodging,
  normEmail,
  ownWebsite,
  profileIsSameLodging,
  siteOf,
} from "./contactEvidence.js";
import { FREEMAIL } from "./contactLedger.js";
import { placeKey } from "./settlementGazetteer.js";
import { foreignMailboxReason } from "./foreignMailbox.js";

/** The discovery rule's version (raw.contactDiscoverTried.rule): a lead tried by an older one is tried again. */
export const DISCOVER_RULE = 1;
/** At most this many distinct candidates are put to the evidence gate per lead. */
export const MAX_CANDIDATES = 10;
/** A lead one of whose pages did not load is tried again after this many hours (a site down for a moment). */
export const FETCH_RETRY_HOURS = 24;

export interface DiscoverCandidate {
  readonly email: string;
  /** Where it was seen: "contacts:<source>" | "own_site" | "portal" | "listing" | "search:<engine>". */
  readonly seenIn: string;
  readonly url?: string;
}

export interface DiscoverResult {
  /** The proven address chosen for the lead, with its evidence; null = none proven. */
  readonly chosen: { readonly email: string; readonly evidence: ContactEvidence; readonly seen: DiscoverCandidate } | null;
  /** Every other proven address (not written; the runner reports them). */
  readonly alsoProven: readonly string[];
  /** Candidates put to the gate. */
  readonly candidates: readonly DiscoverCandidate[];
  /** Candidates a deny rule refused before the gate (address → reason). */
  readonly refused: readonly { readonly email: string; readonly reason: string }[];
  /** Pages that did not load (a lead with such a page is tried again sooner: FETCH_RETRY_HOURS). */
  readonly fetchFailures: number;
}

/** Evidence strength: the own site's own domain first, a name-bearing free mailbox last. */
const KIND_RANK: Record<EvidenceKind, number> = {
  requested: -1, // the lodging gave it on our form (never found by discovery; ranked first for completeness)
  own_domain: 0,
  own_site: 1,
  register: 1, // the official register publishes it as the holder's, for this very record (lodgingRegister.ts)
  named_site: 2,
  maps: 3,
  portal: 4,
  named_web: 5,
  named_mailbox: 6,
};

/**
 * An address read on the lead's own website (home, contact, imprint page, footer) comes before every other proven
 * candidate — one built from the name, found by a search, or on a portal — whatever the evidence kind. Coordinator
 * 2026-12-05 (Hotel Mediteran, Zadar): the recipient became info@hotelmediteran-zd.hr, while the own site's contact
 * page printed info@mediteran.hr with the lead's street. Pure: 0 = own site, 1 = elsewhere.
 */
export function ownSiteFirst(seen: DiscoverCandidate): 0 | 1 {
  return seen.seenIn === "own_site" ? 0 : 1;
}

/** Is the URL a page below a site's root (a path other than an index, or a query)? */
export function isDeepPage(url: string | null | undefined): boolean {
  try {
    const u = new URL(url ?? "");
    if (u.search && u.search !== "?") return true;
    return !/^\/?((index|default|home)\.(html?|php|aspx?))?$|^\/[a-z]{2}\/?$/i.test(u.pathname);
  } catch {
    return false;
  }
}

const labelOf = (domain: string): string => siteOf(domain).split(".")[0] ?? "";

/**
 * Is this proven address a third party's (the portal's, the web agency's, another lodging's) rather than the
 * lodging's own? Pure. `ownSite` = the registrable domain of the lead's own website ("" when none).
 */
export function thirdPartyMailbox(email: string, ev: ContactEvidence, lead: EvidenceLead, ownSite: string): boolean {
  const e = normEmail(email);
  const domain = e.slice(e.lastIndexOf("@") + 1);
  const pageHost = hostOf(ev.url);
  // On a third party's page, an address under the page's own brand is the portal's (booked.hu → support@booked.net).
  if (pageHost && siteOf(pageHost) !== ownSite && labelOf(domain) === labelOf(pageHost)) return true;
  // …and so is a free mailbox under the page's brand (szallashirdeto.hu → szallashirdeto@gmail.com, written as a
  // handback's „proven” replacement on prod 2026-12-03).
  const brand = pageHost ? placeKey(labelOf(pageHost)) : "";
  if (pageHost && siteOf(pageHost) !== ownSite && brand.length >= 5 && placeKey(e.slice(0, e.lastIndexOf("@"))).includes(brand)) return true;
  if (ownSite && siteOf(domain) === ownSite) {
    // A deep page (a path or a query) on a domain that does not carry the lodging's name is one entry of a
    // catalogue (kulcsoshaz.hu/kulcsoshaz.php?sorszam=22003 — „…szállások gyűjteménye”): its address is the site's.
    return isDeepPage(lead.website) && !mailboxNamesLodging(`x@${domain}`, lead) && !mailboxNamesLodging(e, lead);
  }
  // On a catalogue entry saved as the website, a free mailbox not carrying the lodging's name is the catalogue's or
  // the agency's (kartolinatravel.com/?…&objekt=405 → kartolinatravel@gmail.com, blind sample 2, 2026-12-02).
  const catalogue = !!ownSite && isDeepPage(lead.website) && !mailboxNamesLodging(`x@${ownSite}`, lead);
  if (FREEMAIL.test(`@${domain}`) && !catalogue) return false;
  return !mailboxNamesLodging(e, lead);
}

/** A fetcher that reads each URL once per lead (the gate re-reads the pages the candidates came from). */
export function memoFetcher(fetchPage: Fetcher): Fetcher {
  const seen = new Map<string, Promise<string | null>>();
  return (url) => {
    let p = seen.get(url);
    if (!p) {
      p = fetchPage(url);
      seen.set(url, p);
    }
    return p;
  };
}

/** The lead's own website, unless its registrable domain is a directory's (several leads' website). */
export function discoverOwnSite(website: string | null | undefined, directorySites: ReadonlySet<string>, name?: string | null): string | null {
  const own = ownWebsite(website, name);
  if (!own) return null;
  return directorySites.has(siteOf(hostOf(own))) ? null : own;
}

/** The addresses the curator took off this lead (ledger rows with revokedAt). */
export function revokedEmails(lead: Pick<EvidenceLead, "contacts" | "email" | "otherEmails" | "emailCuratedAt">): Set<string> {
  const now = new Set([normEmail(lead.email), ...(lead.otherEmails ?? []).map((e) => normEmail(e))]);
  const decided = lead.emailCuratedAt ? Date.parse(lead.emailCuratedAt) : NaN;
  return new Set(
    (lead.contacts ?? [])
      .filter(
        (c) =>
          c.kind === "email" &&
          (!!c.revokedAt ||
            // …or one seen BEFORE the curator's last e-mail decision that the decision left off the lead (the clearings
            // made before revokedAt existed — coordinator 12-06: no data migration)
            (!now.has(normEmail(c.value)) && !!c.firstSeen && Number.isFinite(decided) && Date.parse(c.firstSeen) <= decided)),
      )
      .map((c) => normEmail(c.value)),
  );
}

/** The candidate addresses of a lead's own sources, in source order, de-duplicated. */
export async function gatherCandidates(
  lead: EvidenceLead,
  fetchPage: Fetcher,
  directorySites: ReadonlySet<string>,
  /** Addresses found elsewhere (the e-mail search's result text, contact-search-run.mts), after the own sources. */
  extra: readonly DiscoverCandidate[] = [],
): Promise<DiscoverCandidate[]> {
  const out: DiscoverCandidate[] = [];
  const have = new Set<string>();
  const add = (email: string, seenIn: string, url?: string): void => {
    const e = normEmail(email);
    if (!e.includes("@") || have.has(e)) return;
    have.add(e);
    out.push({ email: e, seenIn, ...(url ? { url } : {}) });
  };
  // An address the curator took off the lead (revokedAt) is no ledger candidate: it comes back only off a page read now.
  const revoked = revokedEmails(lead);
  for (const c of lead.contacts ?? []) if (c.kind === "email" && !revoked.has(normEmail(c.value))) add(c.value, `contacts:${c.source}`, c.sourceUrl);
  const own = discoverOwnSite(lead.website, directorySites, lead.name);
  if (own) {
    let base: URL | null = null;
    try {
      base = new URL(own);
    } catch {
      base = null;
    }
    const home = base ? await fetchPage(base.href) : null;
    if (home && base) {
      for (const e of emailsOnPage(home)) add(e, "own_site", base.href);
      for (const link of contactLinks(home, base)) {
        const page = await fetchPage(link);
        if (page) for (const e of emailsOnPage(page)) add(e, "own_site", link);
      }
    }
  }
  for (const p of lead.portalProfiles ?? []) {
    if (!p.url || !profileIsSameLodging(p, lead)) continue;
    if (p.email) add(p.email, "portal", p.url);
    const page = await fetchPage(p.url);
    if (page) for (const e of emailsOnPage(page)) add(e, "portal", p.url);
  }
  for (const l of (lead.listings ?? []).slice(0, 6)) {
    const page = await fetchPage(l.url);
    if (page) for (const e of emailsOnPage(page)) add(e, "listing", l.url);
  }
  for (const c of extra) add(c.email, c.seenIn, c.url);
  // Digits glued in front of an address from the text before it (a phone number's tail: „…185foglalas@x.hu” beside
  // „foglalas@x.hu”, dry run on prod 2026-12-02) — the clean address stands; the glued one is no mailbox.
  return out.filter((c) => {
    const m = /^(\d+)(.+)@(.+)$/.exec(c.email);
    return !m || !have.has(`${m[2]}@${m[3]}`);
  });
}

/**
 * Find a proven address for a lead that has none. Every candidate goes through the deny rules, then
 * findContactEvidence with the candidate as the lead's address (no web search: the runs' Brave budget is
 * the evidence runner's). The strongest evidence wins; ties go to the address on the own site's domain.
 */
export async function discoverContact(
  lead: EvidenceLead,
  fetchPage: Fetcher,
  directorySites: ReadonlySet<string>,
  now: Date,
  /** Addresses never to choose (a handed-back lead's current, unproven address — the gate's handback). */
  exclude: ReadonlySet<string> = new Set(),
  /** Candidates from outside the lead's own sources (the e-mail search); each still has to pass the gate. */
  extra: readonly DiscoverCandidate[] = [],
): Promise<DiscoverResult> {
  let fetchFailures = 0;
  const fetchOnce = memoFetcher(async (url) => {
    const page = await fetchPage(url);
    if (page === null) fetchFailures++;
    return page;
  });
  const all = await gatherCandidates(lead, fetchOnce, directorySites, extra);
  const refused: { email: string; reason: string }[] = [];
  const candidates: DiscoverCandidate[] = [];
  for (const c of all) {
    const reason = foreignMailboxReason(c.email, { name: lead.name, city: lead.city, country: lead.country, lat: lead.lat, lng: lead.lng, website: lead.website });
    if (exclude.has(c.email)) continue;
    if (reason) refused.push({ email: c.email, reason });
    else if (candidates.length < MAX_CANDIDATES) candidates.push(c);
  }
  // The gate's own-site step must not take a directory for the own site either.
  const gateLead: EvidenceLead = { ...lead, website: discoverOwnSite(lead.website, directorySites, lead.name), contactEvidence: null };
  const ownSite = gateLead.website ? siteOf(hostOf(gateLead.website)) : "";
  const proven: { email: string; evidence: ContactEvidence; seen: DiscoverCandidate }[] = [];
  for (const c of candidates) {
    // A ledger sighting must be re-proven (accepted: false in the ledger is not evidence either way).
    const contacts = (gateLead.contacts ?? []).filter((x) => !(x.kind === "email" && normEmail(x.value) === c.email && !x.accepted));
    const ev = await findContactEvidence({ ...gateLead, contacts, email: c.email }, fetchOnce, null, now);
    // A revoked address needs a stronger proof than its name (named_mailbox) to come back.
    if (ev && revokedEmails(lead).has(c.email) && ev.kind === "named_mailbox") continue;
    if (ev && !thirdPartyMailbox(c.email, ev, gateLead, ownSite)) proven.push({ email: c.email, evidence: ev, seen: c });
  }
  proven.sort((a, b) => {
    const o = ownSiteFirst(a.seen) - ownSiteFirst(b.seen);
    if (o) return o;
    const k = KIND_RANK[a.evidence.kind] - KIND_RANK[b.evidence.kind];
    if (k) return k;
    const ad = ownSite && siteOf(a.email.slice(a.email.lastIndexOf("@") + 1)) === ownSite ? 0 : 1;
    const bd = ownSite && siteOf(b.email.slice(b.email.lastIndexOf("@") + 1)) === ownSite ? 0 : 1;
    return ad - bd;
  });
  const chosen = proven[0] ?? null;
  return { chosen, alsoProven: proven.slice(1).map((p) => p.email), candidates, refused, fetchFailures };
}

/** Registrable domains that are the website of at least `min` distinct leads — directories, not own sites. Pure. */
export function directorySitesOf(websites: readonly { readonly leadName: string; readonly website: string | null }[], min = 3): Set<string> {
  const names = new Map<string, Set<string>>();
  for (const w of websites) {
    const h = hostOf(w.website);
    if (!h) continue;
    const s = siteOf(h);
    let set = names.get(s);
    if (!set) names.set(s, (set = new Set()));
    set.add(w.leadName.trim().toLowerCase());
  }
  return new Set([...names].filter(([, n]) => n.size >= min).map(([s]) => s));
}
