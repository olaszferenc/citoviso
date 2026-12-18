/**
 * OWN-SITE GATE — what a search hit's host is, before it may make a lead "suspected of an own site" (GYANÚS).
 *
 * The own-site gate (ops: honlapcheck classify.py / relist.py) calls a hit GYANÚS when its page carries the lead's
 * phone. Measured on prod 12-18 (PT, e-mail no_site leads): 7 of the 8 GYANÚS verdicts were pages that can never be
 * the lodging's own site —
 *   · a municipality's tourism catalogue (turismo.cm-odemira.pt, turismo.cm-santiagocacem.pt ×3): a public body's
 *     domain (publicBodyDomainOf — the state / municipal / office patterns only, the host not carrying the lead's name;
 *     an institution's domain and the bare settlement-name domain are left out: their lodgings' pages are their own);
 *   · a portal the canonical catalogue already knows (primaveraresidencial.pai.pt — classifyWebsite → portal_only);
 *   · a directory's subdomain named after the lodging (carloss-beach-hostel.hotelsalgarve.net): the lead's name sits
 *     only in a SUBDOMAIN label, the registrable label carries none of it but a lodging word („hotels…”) — a listing
 *     site's page. ADR-0037 (coordinator 12-18): a site BUILDER's subdomain is the lodging's OWN site (wix, site123,
 *     webnode, jimdo, Google Sites, eatbu …) — a builder's registrable label carries no lodging word, the country
 *     free-host lists and the measured own hosts (hotelizator.com …) are excluded on top.
 * Everything else is "own" (unchanged behaviour). A wrong "not own" here would mail a lodging that has a site, so each
 * rule is narrow; a host none of them names stays a possible own site.
 */
import { allCountryLexicons, lexString } from "../countryLexicon.js";
import { labelHasLodgingWord, publicBodyDomainOf } from "./publicBodyMailbox.js";
import { classifyWebsite, hostMatches, hostOfUrl, MEASURED_OWN_HOSTS, nameTokens } from "./qualify.js";

export type OwnSiteHitKind = "public_body" | "portal" | "listing_subdomain" | "own";

// Second-level public suffixes under a country code (com.hr, co.uk, gov.pt …): the registrable label is one further left.
const SECOND_LEVEL = new Set(["com", "co", "org", "net", "gov", "edu", "ac", "nom", "gr", "or", "ne", "go"]);

let freeHostRes: RegExp[] | null = null;
function isFreeHost(host: string): boolean {
  freeHostRes ??= allCountryLexicons()
    .map((l) => lexString(l.iso2, "chainHonlapFreeHostRegex"))
    .filter((r): r is string => !!r)
    .map((r) => new RegExp(r, "i"));
  return freeHostRes.some((re) => re.test(host));
}

/** Split a host into its subdomain labels and its registrable label (carloss-beach-hostel.hotelsalgarve.net → [carloss-beach-hostel], hotelsalgarve). */
export function splitHost(host: string): { sub: string[]; reg: string } | null {
  const labels = host.toLowerCase().replace(/^www\./, "").split(".").filter(Boolean);
  if (labels.length < 2) return null;
  const tld = labels[labels.length - 1]!;
  const n = tld.length === 2 && labels.length >= 3 && SECOND_LEVEL.has(labels[labels.length - 2]!) ? 3 : 2;
  if (labels.length < n) return null;
  return { sub: labels.slice(0, labels.length - n), reg: labels[labels.length - n]! };
}

export function ownSiteHitKind(url: string, leadName: string): { kind: OwnSiteHitKind; reason: string } {
  const host = hostOfUrl(url);
  if (!host) return { kind: "own", reason: "" };
  const parts = splitHost(host);
  const toks = nameTokens(leadName).filter((t) => t.length >= 3);
  const flat = (s: string): string => s.replace(/-/g, "");
  const nameInHostLabels = toks.some((t) => flat(host.replace(/\./g, "")).includes(t));
  // Only a state's / a municipality's domain or an office's server, and only when the host does not carry the lead's
  // name: an institution (a church, a university, a national park, a museum) runs lodgings of its own, and their page
  // on its domain IS their site (measured 12-18: baksayszallashely.ref.hu, anp.hu, uni-mate.hu); the bare
  // settlement-name domain (odeceixe.pt) a lodging may own.
  const body = publicBodyDomainOf(host);
  if (body && /^(állami vagy önkormányzati|hivatali)/.test(body) && !nameInHostLabels) return { kind: "public_body", reason: body };
  // A known portal — but a host whose SUBDOMAIN carries the lead's name must be a portal without it too: the catalogue's
  // loose brand-word entries match inside a label (baksayszallashely.ref.hu through „szallashely”), and a lodging's own
  // subdomain on a non-portal domain is its own site; the portals' generated subdomains (…hotels-in-hungary.net,
  // primaveraresidencial.pai.pt) stay portals.
  const nameInSub = !!parts && toks.some((t) => parts.sub.some((l) => flat(l).includes(t)));
  const regUrl = (): string => {
    const u = new URL(url);
    u.hostname = host.split(".").slice(parts!.sub.length).join(".");
    return u.toString();
  };
  if (classifyWebsite(url) === "portal_only" && (!nameInSub || classifyWebsite(regUrl()) === "portal_only")) {
    return { kind: "portal", reason: "ismert portál" };
  }
  if (parts && parts.sub.length > 0 && !isFreeHost(host) && !hostMatches(host, MEASURED_OWN_HOSTS)) {
    const inSub = toks.some((t) => parts.sub.some((l) => flat(l).includes(t)));
    const inReg = toks.some((t) => flat(parts.reg).includes(t));
    if (inSub && !inReg && labelHasLodgingWord(parts.reg)) {
      return { kind: "listing_subdomain", reason: `szálláskatalógus aldomainje (${parts.reg})` };
    }
  }
  return { kind: "own", reason: "" };
}
