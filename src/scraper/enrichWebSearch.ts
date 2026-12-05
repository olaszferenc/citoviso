import {
  deaccent,
  fetchHtml,
  geoTerms,
  searchPlace,
  tokens,
  verify,
} from "./enrichPresence.js";
import { leadCountryConfig, type CountryConfig } from "../country.js";
import { addressesIn, mailtoAddress } from "../email/leadEmails.js";
import { allCountryLexicons, lexList } from "../countryLexicon.js";
import { phoneTextRegexIn, splitPhonesIn, type PhoneRules } from "../text/phoneCountry.js";
import { FOREIGN_DOMAIN_REASON, FREEMAIL, freemailRe, mergeContacts } from "./contactLedger.js";
import { matcherWords } from "./genericWords.js";
import { classifyWebsite, isPortalMailDomain } from "./qualify.js";
import { publicBodyMailboxReason } from "./publicBodyMailbox.js";
import { webSearch, webSearchAvailable } from "./sources/webSearch.js";
import type { ContactCandidate, PortalListing, QualifiedLead, Region } from "./types.js";

// Web-search enrichment (catch-all): find contact details for leads whose own
// site we could not confirm.
//
// TWO PASSES, cheap first (2026-08-20, owner test "Ferenc Ház"):
//   1. SNIPPET — free, but a search snippet is ~160 chars of marketing text and
//      usually has no address in it at all.
//   2. PAGE READ — fetch the top results and read the contact block out of the
//      HTML. This is what a human (or an LLM handed the page) does, and it is
//      why manual lookup beat this pipeline: kali.hu/szallas/ferenc carries the
//      owner's name, two phone numbers and the e-mail, none of it in the snippet.
//
// A PORTAL LISTING IS A LEGITIMATE CONTACT SOURCE. It is not an own website
// (that judgement stays in enrichSiteSearch/classifyWebsite), but the business
// itself put its details there, so for contact purposes we read it gladly.
// The page must still be ABOUT this lead — same brand+locality verify() as the
// site search — or we would harvest the neighbouring listing's phone number.
const CONCURRENCY = 3;
/** Pages fetched per lead when snippets yield nothing usable. */
const MAX_PAGES_PER_LEAD = 3;
// A phone stands on its own: no digit, slash or dot right before it, no digit right
// after. Without these bounds the pattern matched INSIDE longer digit runs and
// filed photo ids ("…/659069/659069814/…" → "069/6590698"), upload folders
// ("uploads/2023/06/37961736.jpg" → "06/37961736") and GPS coordinates
// ("46.780604614546" → "0604614546") as the lead's phone — measured on 11 live
// leads, 2026-10-05.
// The pattern is the lead's COUNTRY's (phoneTextRegexIn, ADR-0437): the HU row's is the former
// PHONE_RE verbatim; another row's finds +CC / 00CC / its trunk prefix with the same bounds.

// Snippet fishing grabs the FIRST email in the result text — which on a portal
// listing is often the town's tourist office, not the business (the Brave trial
// assigned badacsonytomaj@tourinform.hu to two leads; the Keszthely dry-run
// fished a Sentry ingest hash, a media company's sales address, a portal's own
// address and a university address). Cold-mailing any of these is spam to the
// wrong door, so they are never a contact.
// Split 2026-11-29 (foreignMailbox.ts): the first half is never a lodging's mailbox; the public
// bodies of the second half are no SCRAPE contact either, but a town or a university can run a
// hostel of its own, so a curator-typed one is not refused for that.
const NEVER_LODGING_EMAIL_RE =
  /tourinform|turisztikaikozpont|sentry|no-?reply|newsletter|webmaster|postmaster|zimmerinfo|centralmediacsoport/i;
const PUBLIC_BODY_EMAIL_RE = /onkormanyzat|@.*\.gov\b|@uni-|\.edu\b/i;

/** Machine-generated local parts (long hex hashes) are never a person. */
const HASH_LOCAL_RE = /^[0-9a-f]{16,}@/i;

// TEMPLATE placeholders left in a site's boilerplate — an unfinished page or a
// theme demo. The 2026-08-20 dry-run fished your@domain.com, info@domainem.hu
// ("domain-em" = "my domain") and az@gmail.com ("az" = a two-letter filler).
// Mailing these is either a bounce or a stranger.
// 2026-12-04 (coordinator; „Little Sea House”, Tkon ← contact@yourmail.com, left in its own site's theme, with a
// real MX): the template domains (yourmail, yourdomain, mydomain, domain, email.com, example.*) and the template
// local parts (your…, name, email, user, username, firstname, ime) — never a contact, never evidence. email.com
// only as the whole domain: email.t-com.hr is the Croatian Telekom's real mail server.
const PLACEHOLDER_EMAIL_RE =
  /@(domain|domainem|example|sajatdomain|yourdomain|yourmail|yourcompany|yoursite|mydomain|mymail|valami|mysite)\.|@(email|webmail)\.com$|^(your[a-z0-9._-]*|email|e-mail|name|yourname|user|username|firstname|lastname|ime|sajat|nev|az|xy|pelda|example)@/i;

// A FORM's placeholder local part, any domain (coordinator 2026-12-04: „Apartman Berki”, Hévíz ←
// azonemailcime@gmail.com — „az Ön e-mail címe”). Per country in the lexicon (`placeholderMailLocalParts`);
// the English ones here. Compared with separators and trailing digits removed; a word of 8+ letters also
// as an unambiguous prefix (youremailaddress@), a shorter one only whole and only at a free provider —
// mail.kovacs@ stays a person, mail@<own domain> the lodging's.
const EN_PLACEHOLDER_LOCALS = ["youremail", "yourname", "name", "email", "mail", "example", "test"];
const PREFIX_MIN = 8;
let placeholderLocals: string[] | null = null;
function placeholderLocalWords(): string[] {
  if (placeholderLocals) return placeholderLocals;
  const words = new Set(EN_PLACEHOLDER_LOCALS);
  for (const l of allCountryLexicons()) for (const w of lexList(l.iso2, "placeholderMailLocalParts")) words.add(w.toLowerCase());
  placeholderLocals = [...words].map((w) => w.replace(/[._-]+/g, "")).filter(Boolean);
  return placeholderLocals;
}

/** A theme's or form's template address (PLACEHOLDER_EMAIL_RE, placeholderMailLocalParts): never a lodging's contact, never its evidence. */
export function isPlaceholderMailbox(email: string | null | undefined): boolean {
  const e = (email ?? "").trim().toLowerCase();
  if (PLACEHOLDER_EMAIL_RE.test(e)) return true;
  const at = e.lastIndexOf("@");
  if (at <= 0) return false;
  const local = e.slice(0, at).replace(/[._-]+/g, "").replace(/[0-9]+$/, "");
  // A short generic word (mail@, test@, minta@) is a placeholder only at a free provider: on a lodging's own
  // domain mail@ is its real mailbox (measured on prod 12-04: 19 of 19 such, e.g. mail@helesfavendeghaz.hu).
  const free = FREEMAIL.test(e.slice(at));
  return placeholderLocalWords().some((w) => (w.length >= PREFIX_MIN ? local.startsWith(w) : free && local === w));
}

// ROLE MAILBOXES that no lodging answers (2026-11-29, measured on prod): the abuse desk of a
// registrar (abuse@domainradar.hu on 3 leads), a data-protection officer (dpo-google@google.com
// on 3), a portal's complaints desk (complaint@holiday-link.com on 54). They come from footers,
// WHOIS records and imprint pages, never from the business itself.
const ROLE_EMAIL_RE = /^(abuse|dpo|dpo-[a-z0-9-]+|privacy|gdpr|complaints?|legal|hostmaster|domains?)@/i;

// A local part that starts or ends with a dot (or has two in a row) is no mailbox
// (RFC 5321 dot-string) — it is the tail of a word the text cut off: ".bela@gmail.com"
// out of "hajas</strong>.bela@…" (2026-09-27, 2 live leads).
const CUT_LOCAL_RE = /^\.|\.@|\.\.[^@]*@/;

/**
 * Is this address plausibly the business's own contact? (Reused by reenrich.) A town hall's or a
 * state office's mailbox is not (publicBodyMailbox.ts, 2026-12-02); `leadName` lets a hostel a
 * town runs keep its own mailbox on the town's domain.
 */
export function isBusinessEmail(email: string, leadName?: string | null): boolean {
  return (
    !PUBLIC_BODY_EMAIL_RE.test(email) &&
    !isNeverLodgingMailbox(email) &&
    !publicBodyMailboxReason(email, { name: leadName })
  );
}

/**
 * The part of isBusinessEmail with NO legitimate counterexample — no lodging answers at a
 * tourist office, a no-reply, a placeholder or a registrar's abuse desk — so it also judges an
 * address a curator typed (foreignMailbox.ts). Public bodies are left out: see above.
 */
export function isNeverLodgingMailbox(email: string): boolean {
  return (
    CUT_LOCAL_RE.test(email) ||
    NEVER_LODGING_EMAIL_RE.test(email) ||
    HASH_LOCAL_RE.test(email) ||
    isPlaceholderMailbox(email) ||
    ROLE_EMAIL_RE.test(email)
  );
}

function firstBusinessEmail(text: string): string | undefined {
  for (const m of addressesIn(text)) {
    if (isBusinessEmail(m)) return m;
  }
  return undefined;
}


/**
 * CORROBORATION (§F, the tourinform lesson generalized): a snippet-fished
 * address is only a contact if it is tied to THIS business. A branded domain
 * must share a name token with the lead (or with its own site) — otherwise it
 * belongs to whoever else the search results mentioned: an architect's office,
 * a booking agency, a school-trip portal. Freemail has no domain signal, so it
 * passes; the curator sees it either way.
 */
export function isCorroboratedEmail(
  email: string,
  lead: Pick<QualifiedLead, "name" | "website">,
  /** The lead's country (its freemail providers; unknown → every country's). */
  country?: string | null,
): boolean {
  if (freemailRe(country).test(email)) return true;
  const domain = deaccent(email.split("@")[1]?.toLowerCase() ?? "");
  // A portal's mailbox is never corroborated — not even by a "website" on that portal's own
  // subdomain (pelsowellnesshotel.bedsandhotels.com made info@bedsandhotels.com "match the site").
  if (isPortalMailDomain(domain)) return false;
  const nameTokens = tokens(lead.name).filter((t) => t.length >= 4);
  const siteHost = lead.website ? deaccent(lead.website.toLowerCase()) : "";
  const domainCore = domain.split(".")[0] ?? "";
  const matchesName = nameTokens.some((t) => domainCore.includes(t));
  const matchesSite = Boolean(domainCore) && siteHost.includes(domainCore);
  return matchesName || matchesSite;
}

function corroboratedEmail(
  email: string | undefined,
  lead: QualifiedLead,
  country: string | null | undefined,
): string | undefined {
  if (!email) return undefined;
  return isCorroboratedEmail(email, lead, country) ? email : undefined;
}

/** Trade words that identify nothing on their own — a portal's own landing page
 *  ("Szállás Keszthelyen") must not count as an entry about this lead. The lead's country's
 *  list (lexicon `listingTitleGenericWords`, HU verbatim). */
function genericNameTokens(country: string | null | undefined): ReadonlySet<string> {
  return matcherWords(country, "listingTitleGenericWords");
}

/**
 * Is this URL a listing ABOUT the business rather than the business's own site?
 * Social profiles count: the owner controls the page but not the platform, and
 * "you are only on Facebook" is precisely our sales case. The lead's own site
 * is excluded — it is shown separately and is not a footprint elsewhere.
 */
function isListingHost(url: string, ownWebsite?: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return false;
  }
  if (ownWebsite) {
    try {
      if (new URL(ownWebsite).hostname.toLowerCase().replace(/^www\./, "") === host) {
        return false;
      }
    } catch {
      /* stored site is not a URL — treat the hit as a listing */
    }
  }
  // Maps/search infrastructure is not a "presence" the owner could claim.
  if (/(^|\.)(google|waze|bing|yandex)\./.test(host)) return false;
  return classifyWebsite(url) !== "has_own" || /facebook|instagram/.test(host);
}

/**
 * Pull contact details out of a fetched page. `mailto:`/`tel:` links come
 * first: an explicit contact link is the owner's own declaration, while prose
 * may quote somebody else's address. Tags are stripped before the text scan so
 * markup cannot glue two numbers together.
 *
 * The mailto pattern must stop at `&` as well as at the raw quote/angle. A page
 * that HTML-ESCAPES its own markup ends the href with `&quot;&gt;` — no literal
 * `"` or `>` for the class to hit — so without `&` the match ran on through the
 * escaped tail and produced an address with half the markup glued to it
 * (live case: `info@…hu&quot;&gt;info(@)…(.)hu&lt;/a&gt;`, which would have been
 * stored as the lead's e-mail and used for outreach). Query parameters are
 * already cut by `?`, so no legitimate mailto loses anything here.
 */
export function extractContacts(html: string, cfg: Pick<PhoneRules, "dialCode" | "trunkPrefix" | "phonePlan"> | null): { emails: string[]; phones: string[] } {
  const emails: string[] = [];
  for (const m of html.matchAll(/mailto:([^"'?>\s&]+)/gi)) {
    // The href is the site's own markup and can carry a label: balatonalmadi.hu links
    // `mailto:email%3Aharmonia…@gmail.com`, which decodes to "email:harmonia…" — stored
    // verbatim as a live lead's address (2026-10-08). Keep only the address inside.
    const address = mailtoAddress(m[1]!);
    if (address) emails.push(address);
  }
  // Script/style bodies are not page text: JSON-LD and gallery configs carry the
  // photo paths and coordinates the phone pattern used to fish numbers out of.
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ");
  for (const m of addressesIn(text)) emails.push(m);

  const phones: string[] = [];
  for (const m of html.matchAll(/tel:([+0-9\s()./-]{7,})/gi)) phones.push(m[1]!.trim());
  const textPhone = text.match(phoneTextRegexIn(cfg))?.[0];
  if (textPhone) phones.push(textPhone);

  return { emails: [...new Set(emails)], phones: [...new Set(phones)] };
}

/**
 * Strip zero-width/invisible characters a snippet can carry (a BOM inside a
 * phone number would break tel: links and dialing).
 */
function normalizePhone(phone: string | undefined): string | undefined {
  if (!phone) return undefined;
  let cleaned = phone.replace(/[​-‍﻿]/g, "").trim();
  // Snippets truncate mid-number, leaving an unbalanced bracket: "0036)85-…",
  // "+36) 30 985…", "06 87) 464 313". Drop brackets that have no partner —
  // a stray ")" breaks tel: links.
  const opens = (cleaned.match(/\(/g) ?? []).length;
  const closes = (cleaned.match(/\)/g) ?? []).length;
  if (opens !== closes) cleaned = cleaned.replace(/[()]/g, "");
  return cleaned.replace(/\s{2,}/g, " ").trim() || undefined;
}

export async function enrichWebSearch(
  leads: QualifiedLead[],
  apiKey: string,
  cseId: string,
  region: Region,
  /**
   * Search even for leads that already have a usable contact.
   *
   * Off for bulk scrapes (one query per lead costs quota, and a lead with a
   * good address needs nothing). ON when an operator asks for ONE lead by hand:
   * they want to SEE the evidence — the whole point of the contact ledger is to
   * show every source, and a lead skipped for thrift shows an empty ledger,
   * which reads as "the search returned nothing".
   */
  force = false,
): Promise<QualifiedLead[]> {
  // Any configured backend will do (Brave primary, CSE legacy) — the old
  // CSE-credential guard silently skipped contact search on Brave-only configs.
  if (!webSearchAvailable()) return leads;

  // A stored address that is NOT tied to this business must not block the
  // search — that is how "Ferenc Ház" kept info@keszthelyinfo.hu (a portal's
  // own address, inherited from an earlier scrape) while the correct
  // ferenchaz.szentbekkalla@gmail.com sat in the very search results we never
  // ran. Having a wrong contact is worse than having none: it silently ends
  // the hunt AND aims the cold email at a stranger.
  //
  // The TRIGGER IS THE MISSING CONTACT, not the website status. Restricting
  // this to none/portal_only leads meant a lead WITH a site never got a contact
  // search — including "Bánó Porta", whose site 404s, so it yielded no address
  // while a live one sat on a portal page. Owning a (dead) website is no reason
  // to be unreachable; without an address the lead cannot be contacted at all,
  // which is the whole point of the pipeline.
  const targets = leads.filter(
    (l) => force || !l.email || !isCorroboratedEmail(l.email, l, leadCountryConfig(l, region)?.iso2),
  );
  const found = new Map<
    QualifiedLead,
    {
      email?: string;
      phone?: string;
      listings?: PortalListing[];
      seen?: Omit<ContactCandidate, "firstSeen">[];
    }
  >();

  let next = 0;
  async function worker(): Promise<void> {
    while (next < targets.length) {
      const lead = targets[next++];
      try {
        // Same geo rule as the site search: the lead's own town, not the region
        // label. "Tekergő keszthely és környéke kapcsolat" describes no business.
        // ADR-0437: in the lead's country's search language; no layer row = no search.
        const loc: CountryConfig | null = leadCountryConfig(lead, region);
        const iso = loc?.iso2 ?? null;
        // "… kapcsolat" in the lead's country's words (lexicon contactWords, first entry).
        const contactWord = lexList(iso, "contactWords")[0];
        const results = loc && contactWord
          ? await webSearch(`${lead.name} ${searchPlace(lead, region)} ${contactWord}`, apiKey, cseId, 5, loc.searchLang)
          : [];
        const phoneRe = phoneTextRegexIn(loc);
        // Every sighting is recorded with its verdict — including the drops.
        const seen: Omit<ContactCandidate, "firstSeen">[] = [];
        const noteEmail = (v: string, source: string, sourceUrl?: string): void => {
          const why = !isBusinessEmail(v)
            ? "nem üzleti cím (iroda / sablon / gépi)"
            : !isCorroboratedEmail(v, lead, iso)
              ? FOREIGN_DOMAIN_REASON
              : undefined;
          seen.push({ kind: "email", value: v, source, sourceUrl, accepted: !why, rejectedReason: why });
        };
        const notePhone = (v: string, source: string, sourceUrl?: string): void => {
          // A portal's tel: link can glue several numbers into one
          // ("tel:00368734269100363028317760036705331658") — file each one.
          const many = splitPhonesIn(v, loc);
          const values = many.length > 1 ? many : [normalizePhone(v)];
          for (const n of values) {
            if (n) seen.push({ kind: "phone", value: n, source, sourceUrl, accepted: true });
          }
        };

        // PASS 1 — snippets (free).
        const text = results.map((r) => `${r.title} ${r.snippet}`).join(" ");
        for (const m of addressesIn(text)) noteEmail(m, "web_snippet");
        const snippetPhone = text.match(phoneRe)?.[0];
        if (snippetPhone) notePhone(snippetPhone, "web_snippet");
        let email = corroboratedEmail(firstBusinessEmail(text), lead, iso);
        let phone = lead.phone
          ? undefined
          : normalizePhone(text.match(phoneRe)?.[0]);

        const terms = geoTerms(lead, region);
        // DIGITAL FOOTPRINT, from the results we already have: portal pages that
        // name this business. Free — no extra request. A hit counts when the
        // title carries a brand token (a generic "szállás Keszthely" title is
        // the portal's own landing page, not an entry about this lead) and the
        // host is not the lead's own site.
        const listings: PortalListing[] = [];
        const genericTokens = genericNameTokens(iso);
        const brand = tokens(lead.name).filter(
          (t) => t.length >= 4 && !genericTokens.has(t),
        );
        for (const r of results) {
          if (!r.link || !isListingHost(r.link, lead.website)) continue;
          const hay = deaccent(`${r.title} ${r.snippet}`.toLowerCase());
          if (!brand.some((t) => hay.includes(t))) continue;
          if (listings.some((x) => x.url === r.link)) continue;
          listings.push({ url: r.link, title: r.title.slice(0, 120) });
        }

        // PASS 2 — read the pages. Only when the snippets left something open,
        // so a lead answered by pass 1 costs no extra fetches.
        if (!email || !phone) {
          for (const r of results.slice(0, MAX_PAGES_PER_LEAD)) {
            if (!r.link) continue;
            const page = await fetchHtml(r.link);
            // The page must be ABOUT this business (brand AND locality) —
            // otherwise we would lift the neighbouring listing's details.
            if (!page || !verify(lead.name, terms, page.html, iso)) continue;
            const { emails, phones } = extractContacts(page.html, loc);
            // We READ this page and it checked out — promote it from "mentions
            // the name" to a verified listing (or add it if the title was terse).
            const known = listings.find((x) => x.url === r.link);
            if (known) (known as { verified?: boolean }).verified = true;
            else if (isListingHost(r.link, lead.website)) {
              listings.push({ url: r.link, title: r.title.slice(0, 120), verified: true });
            }
            // Ledger: everything this page carried, tagged with the page host.
            let host = r.link;
            try {
              host = new URL(r.link).hostname.replace(/^www\./, "");
            } catch {
              /* keep the raw link as the label */
            }
            for (const e of emails) noteEmail(e, host, r.link);
            for (const p of phones) notePhone(p, host, r.link);
            if (!email) {
              email = emails.find(
                (e) => isBusinessEmail(e) && isCorroboratedEmail(e, lead, iso),
              );
            }
            if (!phone) {
              // A glued tel: link is stored the way multi-number fields already are
              // ("+36…;+36…"), so every reader splits it the same way.
              const glued = phones.map((p) => splitPhonesIn(p, loc)).find((list) => list.length > 1);
              phone = normalizePhone(
                phones.find((p) => phoneRe.test(p.replace(/\s/g, "")) || phoneRe.test(p)),
              ) ?? glued?.join(";");
            }
            if (email && phone) break;
          }
        }
        if (email || phone || listings.length || seen.length) {
          found.set(lead, { email, phone, listings, seen });
        }
      } catch {
        // search/network failure — skip this lead
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, targets.length) }, () =>
      worker(),
    ),
  );

  // SHARED-CONTACT GUARD: one phone number belongs to one business. When the
  // same number is fished for several leads it is an intermediary's — a tourist
  // office, a booking agency, a village hall (the 2026-08-20 run gave
  // +36 87 531 013, the Badacsonytomaj tourinform, to two guesthouses). We
  // cannot tell WHICH lead it might legitimately belong to, so none of them
  // gets it. Same for a shared email that slipped past corroboration.
  const phoneCount = new Map<string, number>();
  const emailCount = new Map<string, number>();
  for (const f of found.values()) {
    if (f.phone) phoneCount.set(f.phone, (phoneCount.get(f.phone) ?? 0) + 1);
    if (f.email) emailCount.set(f.email, (emailCount.get(f.email) ?? 0) + 1);
  }
  for (const [lead, f] of found) {
    const sharedPhone = f.phone && (phoneCount.get(f.phone) ?? 0) > 1;
    const sharedEmail = f.email && (emailCount.get(f.email) ?? 0) > 1;
    if (!sharedPhone && !sharedEmail) continue;
    const why = "több leadnél is felbukkant — közvetítő/iroda száma lehet";
    found.set(lead, {
      // SPREAD, not a fresh object: rebuilding it from two fields used to drop
      // the listings and the ledger collected above.
      ...f,
      email: sharedEmail ? undefined : f.email,
      phone: sharedPhone ? undefined : f.phone,
      // The ledger keeps the value AND the reason it was pulled — the shared
      // number may still be the right one for ONE of these leads, and only the
      // operator can tell which.
      seen: (f.seen ?? []).map((c) =>
        (c.kind === "phone" && sharedPhone && c.value === f.phone) ||
        (c.kind === "email" && sharedEmail && c.value === f.email)
          ? { ...c, accepted: false, rejectedReason: why }
          : c,
      ),
    });
  }

  return leads.map((l) => {
    const f = found.get(l);
    if (!f) return l;
    const cfg = leadCountryConfig(l, region);
    // A corroborated find BEATS an uncorroborated stored address (the portal's
    // own contact). Anything corroborated already stored is left alone.
    const storedIsWeak = Boolean(l.email) && !isCorroboratedEmail(l.email!, l, cfg?.iso2);
    const email = storedIsWeak ? (f.email ?? l.email) : (l.email ?? f.email);
    // The address we ALREADY had belongs in the ledger too — especially when we
    // just replaced it. "Why is this not the contact any more?" must be
    // answerable from the panel, not from the commit history.
    const sightings = [...(f.seen ?? [])];
    if (l.email) {
      sightings.push({
        kind: "email",
        value: l.email,
        source: "korábbi adat",
        accepted: !storedIsWeak,
        rejectedReason: storedIsWeak
          ? FOREIGN_DOMAIN_REASON
          : undefined,
      });
    }
    // Listings MERGE with what is already known (a re-run must not lose an
    // entry a previous pass found), newest verdict winning per URL.
    const byUrl = new Map<string, PortalListing>();
    for (const x of [...(l.listings ?? []), ...(f.listings ?? [])]) {
      const prev = byUrl.get(x.url);
      byUrl.set(x.url, prev?.verified ? { ...x, verified: true } : x);
    }
    return {
      ...l,
      email,
      phone: l.phone ?? f.phone,
      listings: byUrl.size ? [...byUrl.values()] : l.listings,
      contacts: mergeContacts(l.contacts, sightings, undefined, cfg),
    };
  });
}
