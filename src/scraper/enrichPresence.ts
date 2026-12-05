import { config } from "../config.js";
import { leadCountryConfig } from "../country.js";
import { contactLinks, foundSiteUnproven } from "./foundSiteProof.js";
import { classifyWebsite, isBotWallUrl } from "./qualify.js";
import { matcherWords } from "./genericWords.js";
import { PORTAL_USER_AGENT } from "./sources/portals/politeness.js";
import type { QualifiedLead, Region } from "./types.js";

// Presence layer (§F invariants): the "no own site" verdict must be PROVEN, not
// assumed from a missing Maps websiteUri. For every none/portal_only lead we
// guess candidate domains from the business name and probe them over HTTP. A hit
// only counts as the lead's own site when the page corroborates BOTH the brand
// core AND the region — a brand-only match is a name collision with an unrelated
// business elsewhere (Rózsakő ház/Badacsony ↔ Rózsakő Étterem/Kisvárda) and is
// rejected. Zero external API cost. Runs BEFORE enrichOutdated so a newly-found
// own site is assessed for outdatedness in the same run.

// The TLDs a domain guess tries, and the browser locale of the rendered second look,
// are the lead's COUNTRY LAYER row's (ADR-0437: own_site_tlds, browser_locale).
const TIMEOUT_MS = 5000;
const MAX_BYTES = 120_000;
const CONCURRENCY = 10;

// Accommodation "type" words — stripped to derive a brand core, but candidates
// are generated BOTH with and without them (a brand may include one, e.g. Villa).
// The lead's COUNTRY's list (lexicon `typeWords`; the HU list moved there verbatim) —
// no country → every country's (genericWords.matcherWords).
export function typeWords(country: string | null | undefined): ReadonlySet<string> {
  return matcherWords(country, "typeWords");
}

// Parked / for-sale / placeholder markers → NOT a real own site (§F.15).
const PARKED = [
  "domain for sale", "this domain is for sale", "buy this domain",
  "under construction", "website coming soon", "domain parking",
  "ez a honlap elado", "a honlap elado", "ez a domain elado",
  "az oldal elado", "parkolo oldal", "foglalt domain",
];

export function deaccent(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

export function tokens(s: string): string[] {
  return deaccent(s.toLowerCase())
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Name words for brand matching: tokens(), except that a hyphenated compound made of
 * SHORT parts only ("Abi-Lo", "Li-di") stays one word, "abi-lo". Split, every part fell
 * under the 4-letter brand floor and the lead read as "csupa általános szó" (portal
 * link-attach 422, 2026-10-27: Abi-Lo Vendégház 9a5834c9, Li-di Apartman 77207ad0).
 * A compound with a long part ("Kis-Balaton") or a numeric part ("11-es") keeps
 * splitting as before.
 */
export function nameWords(s: string): string[] {
  const out: string[] = [];
  for (const chunk of deaccent(s.toLowerCase()).split(/[^a-z0-9\-–]+/)) {
    const parts = chunk.split(/[-–]+/).filter(Boolean);
    // Every part starts with a letter: "11-es" is an ordinal, "3-4" a capacity; and
    // "I-II-III" (unit numbers in roman) is no brand either.
    if (
      parts.length > 1 &&
      parts.every((p) => p.length < 4 && /^[a-z]/.test(p)) &&
      !parts.every((p) => /^[ivx]+$/.test(p)) &&
      parts.join("").length >= 4
    ) {
      out.push(parts.join("-"));
    } else out.push(...parts);
  }
  return out;
}

/** Letters AND digits in one token ("A16 Panzió", 2026-10-27): short, but it names one
 *  place — the 4-letter floor that keeps "ház"/"kis" out must not drop it. */
function isLetterDigitWord(w: string): boolean {
  if (w.length < 2 || !/[a-z]/.test(w) || !/\d/.test(w) || w.includes("-")) return false;
  // A number with a unit is a fact, not a name: "6km", "2fő", "5BR", "100m2".
  if (/^\d+(?:km|m|m2|fo|fos|br|ft|eur|nm|perc|ora|ej|ejszaka)$/.test(w)) return false;
  // A motorway is on every page near it ("az M0-s felől"): "M0 Motel" is no brand word.
  return !MOTORWAY.has(w);
}

const MOTORWAY = new Set([
  "m0", "m1", "m2", "m3", "m4", "m5", "m6", "m7", "m8", "m9", "m15", "m19", "m25", "m30",
  "m31", "m35", "m43", "m44", "m51", "m60", "m70", "m85", "m86",
]);

/** Long enough to identify a business on its own: 4+ letters, or a letter+digit token. */
export function isBrandShaped(w: string): boolean {
  return w.length >= 4 || isLetterDigitWord(w);
}

/**
 * An ACRONYM written in capitals in the name („BBB Apartman”, „NOA Panzió”, „KJB Vendégház”)
 * is the business's brand even though it is under the 4-letter floor (BBB c9d21708,
 * 2026-10-27: the hovamenjek re-pull stopped with 422 „csupa általános szó”). 2–3 capitals,
 * not a roman numeral („II”, „XIV”) and not a generic capitalised word (ACRONYM_GENERIC).
 * Lower-cased and deaccented like nameWords; matched only as a whole word (hasNameWord).
 * Measured on the live names 2026-10-27: 234 names had no brand word, 31 of them carry one.
 *
 * A 3-letter word written with a CAPITAL initial is a name too („Apartman Éva” MG53, „Sam Ash”
 * MG54, „Ida Panzió”, „Noé Apartman” — 2026-10-27, the same 422): 114 of the 214 live names
 * still without a brand word gain one. A lower-case word („Apartman 4 you”) and a common word
 * („Kék”, „Rév”, „Tea”, „Pék”) are not.
 */
export function acronymWords(name: string): string[] {
  const out: string[] = [];
  // A hyphen compound („Abi-Lo”, „KI-AD-LAK”) is one word for nameWords — its parts are not.
  for (const t of name.split(/[^\p{L}\p{N}\-–]+/u)) {
    if (/[-–]/.test(t)) continue;
    const acronym = /^\p{Lu}{2,3}$/u.test(t);
    const shortName = /^\p{Lu}\p{Ll}{2}$/u.test(t);
    if ((!acronym && !shortName) || /^[IVXLCDM]+$/.test(t)) continue;
    const w = deaccent(t.toLowerCase());
    if (!ACRONYM_GENERIC.has(w) && !out.includes(w)) out.push(w);
  }
  return out;
}

/** Capitalised words that are no brand: grading, legal form, institutions on every page. */
const ACRONYM_GENERIC = new Set([
  "vip", "lux", "art", "one", "the", "spa", "fit", "top", "eco", "new", "bar", "sup",
  "kft", "bt", "zrt", "nyrt", "kkt", "ev", "llc", "ltd", "gmbh", "mav", "mta", "ovi", "uni",
  "bb",
  // Common 3-letter words written capitalised in a name („Kék Vendégház”, „Rév Kemping”).
  "kis", "kek", "you", "inn", "lak", "see", "sun", "six", "var", "rev", "sio", "tea", "box", "via",
  "bal", "pek", "dam", "uno", "rum", "tar", "ozd", "era", "dom", "bon", "hat", "het", "ket", "fel",
  "uj", "ujj", "nap", "hol", "kut", "kod", "lap", "fal", "fa", "ret", "por", "sas", "tok", "zug",
]);

/** Does deaccented, lowercased `text` carry name word `w`? A compound ("abi-lo") also
 *  matches written with a space, a dash or as one word ("Abi Lo", "AbiLo"); a letter+digit
 *  token ("a16") only as a whole word — inside "ka160" it is not this name. */
export function hasNameWord(text: string, w: string): boolean {
  // A short word (an acronym, acronymWords) only as a whole word: „bbb” is not inside „abbbx”.
  if (isLetterDigitWord(w) || (w.length < 4 && !w.includes("-"))) return new RegExp(`(?:^|[^a-z0-9])${w}(?:$|[^a-z0-9])`).test(text);
  if (!w.includes("-")) return text.includes(w);
  return new RegExp(`(?:^|[^a-z0-9])${w.split("-").join("[\\s\\-–]?")}(?:$|[^a-z0-9])`).test(text);
}

// Region terms a page must contain to confirm geo-match: the region id/label
// tokens (>=4 chars). "badacsony" matches "Badacsonytomaj", "Badacsonyörs" too.
export function regionTerms(region: Region): string[] {
  const set = new Set<string>();
  for (const t of [...tokens(region.id), ...tokens(region.label)]) {
    // A number is no place (same rule as cityTerms): a label carrying a date
    // ("Makarska … 2026-11-23", HR dev-próba 2026-11-23) made "2026" a geo term,
    // and every page with "© 2026" + the brand word passed as the lead's own site
    // (daniela.com, antonio.com for Makarska leads).
    if (t.length >= 4 && !/^\d+$/.test(t)) set.add(t);
  }
  return [...set];
}

// Filler words inside a region LABEL that name no place ("Keszthely és környéke"
// → "kornyeke"). Left in, they would demand a word no business site ever writes.
const REGION_FILLER = new Set([
  "kornyek", "kornyeke", "korul", "korzet", "terseg", "tersege", "videk",
  "videke", "mellett", "menten", "regio", "regioja", "es",
]);

/**
 * The lead's own place words. ONLY the `city` facet (ADR-0040) — deliberately
 * NOT the free-text address. Measured on the Badacsony stock: the address
 * tokenizes to "hungary" (40/56 leads), "utca" (15), "romai" (13) — and a term
 * every Hungarian page carries would switch the geo-check OFF rather than
 * tighten it. City coverage is 63/63, so there is nothing to gain by guessing.
 */
export function cityTerms(lead: { city?: string }): string[] {
  return tokens(lead.city ?? "").filter(
    (t) => t.length >= 4 && !/^\d+$/.test(t),
  );
}

/**
 * GEO-ANCHOR for verification. Two failures, one root cause — a radius region
 * spans many towns, so the REGION label is the wrong anchor for a single lead:
 *
 *  · false NEGATIVE (Tekergő, 2026-08-20): the lead sits in Balatonberény inside
 *    the region "Keszthely és környéke"; its real site never writes "Keszthely",
 *    so the correct site was rejected → a false "no own site", the §F
 *    credibility bug (we would mail "you have no website" to someone who has one).
 *  · false POSITIVE (the reverted backfill, same day): 4 of 6 discovered sites
 *    were Keszthely businesses bound to leads in Révfülöp / Badacsonytomaj /
 *    Balatonboglár — the page said "Keszthely", the region said "Keszthely",
 *    verify() went green on a different company.
 *
 * So the lead's own city REPLACES the region terms; it must never be unioned
 * with them, or the false positives above would still pass on the region word.
 * The region stays as the fallback only for a lead whose town we do not know.
 */
export function geoTerms(lead: { city?: string }, region: Region): string[] {
  const own = cityTerms(lead);
  if (own.length) return own;
  return regionTerms(region).filter((t) => !REGION_FILLER.has(t));
}

/**
 * The place word to put in a SEARCH QUERY. The lead's town beats the region
 * label: "Tekergő Balatonberény" returns the official site as hit #1, while
 * "Tekergő keszthely és környéke" returns only booking portals.
 */
export function searchPlace(lead: { city?: string }, region: Region): string {
  return lead.city ?? region.label;
}

export function candidateHosts(name: string, country?: string | null): string[] {
  const t = tokens(name);
  const type = typeWords(country);
  const core = t.filter((w) => !type.has(w));
  const sets = new Set<string>();
  const add = (arr: string[]): void => {
    if (!arr.length) return;
    sets.add(arr.join(""));
    sets.add(arr.join("-"));
  };
  add(t); // full name, natural order (Sissi Panzió → sissipanzio)
  add([...t].reverse()); // reversed — HU names flip freely (Panzió Sissi → panziosissi)
  add(core); // brand only
  // brand/name + region hosts are added by urlCandidates (needs the region).
  return [...sets].filter((h) => h.replace(/-/g, "").length >= 5);
}

export function urlCandidates(name: string, region: Region, tlds: readonly string[], country?: string | null): string[] {
  const hosts = new Set(candidateHosts(name, country));
  // Also try brand+region and name+region hosts (common for local businesses).
  const t = tokens(name);
  const type = typeWords(country);
  const core = t.filter((w) => !type.has(w));
  for (const term of regionTerms(region)) {
    for (const base of [core, t, [...t].reverse()]) {
      if (!base.length) continue;
      hosts.add([...base, term].join(""));
      hosts.add([...base, term].join("-"));
    }
  }
  const urls: string[] = [];
  for (const host of hosts) {
    if (host.replace(/-/g, "").length < 5) continue;
    for (const tld of tlds) {
      urls.push(`https://${host}.${tld}`);
      urls.push(`https://www.${host}.${tld}`);
    }
  }
  return urls;
}

export async function fetchHtml(
  url: string,
): Promise<{ finalUrl: string; html: string } | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: { "User-Agent": "citoviso-scraper/0.1" },
    });
    if (!res.ok || !res.body) return null;
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (size < MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
    await reader.cancel().catch(() => {});
    return { finalUrl: res.url, html: Buffer.concat(chunks).toString("utf8") };
  } catch {
    return null; // DNS/TLS/timeout → treat as not existing at this candidate
  } finally {
    clearTimeout(timer);
  }
}

// Geo-strict verification: brand core AND a place we know the lead sits in must
// both appear; parked pages are rejected. `terms` comes from geoTerms(lead, region);
// `country` = the lead's (its type words).
export function verify(name: string, terms: string[], html: string, country?: string | null): boolean {
  const text = deaccent(html.toLowerCase());
  if (PARKED.some((p) => text.includes(deaccent(p)))) return false;
  const type = typeWords(country);
  const core = nameWords(name).filter((w) => !type.has(w));
  const acr = acronymWords(name);
  const brandHit = [...core.filter(isBrandShaped), ...acr].some((w) => hasNameWord(text, w));
  const geoHit = terms.some((term) => text.includes(term));
  return brandHit && geoHit; // §F.14 — brand-only is a collision, not a hit
}

/**
 * Headless render of ONE page. Some own sites are built entirely by JavaScript
 * (booking-engine site builders such as previoweb.app, Wix): the static HTML
 * carries the <title> and nothing else — no address, no town, no phone.
 * Measured 2026-10-04 on "Dalma panzió" / Balatonvilágos: Brave ranked
 * www.dalmapanzio.hu/hu/ as hit #1, both the domain guess and the search pass
 * fetched it, and verify() rejected it because "Balatonvilágos" only exists in
 * the rendered DOM. The lead was then shown as "nincs honlap".
 */
export function renderHtml(
  url: string,
  locale: string,
): Promise<{ finalUrl: string; html: string } | null> {
  // The domain guess hits the same site under several names (bare/www, .hu
  // redirecting to /hu/) and the search pass fetches it again — render once.
  const key = `${locale} ${url}`;
  let pending = renderCache.get(key);
  if (!pending) {
    pending = renderUncached(url, locale);
    renderCache.set(key, pending);
  }
  return pending;
}

const renderCache = new Map<string, Promise<{ finalUrl: string; html: string } | null>>();

async function renderUncached(
  url: string,
  locale: string,
): Promise<{ finalUrl: string; html: string } | null> {
  const { chromium } = await import("playwright-core");
  let browser;
  try {
    browser = await chromium.launch({ executablePath: config.chromiumPath });
    const context = await browser.newContext({ userAgent: PORTAL_USER_AGENT, locale });
    const page = await context.newPage();
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20_000 });
    await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
    const html = await page.content();
    const finalUrl = page.url();
    await context.close();
    return { finalUrl, html };
  } catch {
    return null;
  } finally {
    await browser?.close().catch(() => {});
  }
}

/**
 * verify(), with a rendered second look for JavaScript-built sites. The render
 * runs ONLY when the static HTML already names the brand (typically just the
 * <title>) but not the place — a browser costs ~100x a fetch, so pages that do
 * not even carry the brand never get one. The geo rule itself is unchanged:
 * the rendered page must still name the lead's town (§F.14).
 */
export async function verifyOrRender(
  name: string,
  terms: string[],
  page: { finalUrl: string; html: string },
  locale: string,
  country?: string | null,
): Promise<boolean> {
  if (verify(name, terms, page.html, country)) return true;
  const text = deaccent(page.html.toLowerCase());
  if (PARKED.some((p) => text.includes(deaccent(p)))) return false;
  const type = typeWords(country);
  const core = tokens(name).filter((w) => !type.has(w));
  if (!core.some((w) => w.length >= 4 && text.includes(w))) return false;
  const rendered = await renderHtml(page.finalUrl, locale);
  return Boolean(rendered && verify(name, terms, rendered.html, country));
}

async function probeLead(
  lead: QualifiedLead,
  region: Region,
): Promise<string | null> {
  // No country-layer row = no TLDs to guess: the probe is skipped (fail closed, ADR-0437).
  const loc = leadCountryConfig(lead, region);
  if (!loc) return null;
  const terms = geoTerms(lead, region);
  for (const url of urlCandidates(lead.name, region, loc.ownSiteTlds, loc.iso2)) {
    const r = await fetchHtml(url);
    if (!r || isAffiliateRedirect(url, r.finalUrl)) continue;
    // Redirected to a bot-protection / captcha page (prod 2026-12-02: validate.perfdrive.com saved as „Vila
    // Agneza”'s website): the wall is no one's site, and its URL parameters are not a contact.
    if (isBotWallUrl(r.finalUrl)) continue;
    if (!(await verifyOrRender(lead.name, terms, r, loc.browserLocale, loc.iso2))) continue;
    // a GUESSED domain is the lead's own only on hard proof (foundSiteProof: lodging signal AND phone / street with
    // number / full name — coordinator 2026-12-05, pannonianyp.hu); a JS shell is rendered once before refusing
    if (foundSiteUnproven(r.html, lead, loc, r.finalUrl) === null) return r.finalUrl;
    const rendered = await renderHtml(r.finalUrl, loc.browserLocale);
    let joined = (rendered?.html ?? "") + r.html;
    for (const link of contactLinks(joined, r.finalUrl)) {
      const c = await fetchHtml(link).catch(() => null);
      if (c) joined += c.html;
    }
    if (foundSiteUnproven(joined, lead, loc, r.finalUrl) === null) return r.finalUrl;
  }
  return null;
}

/** Last two host labels ("www.foo.com.hr" → "com.hr" is fine here: only equality is asked). */
function hostTail(u: URL): string {
  return u.hostname.replace(/^www\./, "").split(".").slice(-2).join(".");
}

/**
 * A guessed domain that only FORWARDS to someone else's page is not the lead's own site
 * (HR dev-próba 2026-11-23, Makarska): villapalmamakarska.com → housity.net/…?tag=exp-villapalmamakarska
 * (an aggregator parking the brand+town name), villalacus… → buiibo.com/red.php?url=https://booking.com/…
 * (an affiliate redirector). Both pages name the brand and the town, so verify() passed. The mark of
 * such a forward: the landing is on ANOTHER domain and its query carries a URL or the guessed host.
 * A real own site moving to a new domain carries neither.
 */
export function isAffiliateRedirect(candidate: string, finalUrl: string): boolean {
  let from: URL;
  let to: URL;
  try {
    from = new URL(candidate);
    to = new URL(finalUrl);
  } catch {
    return false;
  }
  if (hostTail(from) === hostTail(to)) return false;
  const label = from.hostname.replace(/^www\./, "").split(".")[0]!.toLowerCase();
  for (const v of to.searchParams.values()) {
    const val = v.toLowerCase();
    if (/^https?:\/\//.test(val) || (label.length >= 5 && val.includes(label))) return true;
  }
  return false;
}

export async function enrichPresence(
  leads: QualifiedLead[],
  region: Region,
): Promise<QualifiedLead[]> {
  // Only leads currently believed to have no own site are worth verifying.
  const targets = leads.filter(
    (l) => l.websiteStatus === "none" || l.websiteStatus === "portal_only",
  );
  const found = new Map<QualifiedLead, string>();

  let next = 0;
  async function worker(): Promise<void> {
    while (next < targets.length) {
      const lead = targets[next++];
      try {
        const url = await probeLead(lead, region);
        if (url) found.set(lead, url);
      } catch {
        // network noise — leave the lead as-is (still "no site")
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, targets.length) }, () =>
      worker(),
    ),
  );

  return leads.map((l) => {
    const url = found.get(l);
    if (!url) return l;
    // Confirmed own site the Maps profile didn't link. Reclassify; isLead is
    // re-decided by enrichOutdated (a found-but-outdated site stays a lead).
    return { ...l, website: url, websiteStatus: classifyWebsite(url) };
  });
}
