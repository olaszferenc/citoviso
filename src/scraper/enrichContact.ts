import { fullerEmail } from "../email/leadEmails.js";
import { leadCountryConfig, type CountryConfig } from "../country.js";
import { isMobileRawIn, type PhoneRules } from "../text/phoneCountry.js";
import { mergeContacts } from "./contactLedger.js";
import { isBusinessEmail } from "./enrichWebSearch.js";
import { isBotWallUrl, ownSiteSightingIsForeign } from "./qualify.js";
import type { ContactCandidate, ContactChannel, QualifiedLead, Region } from "./types.js";

// Contact qualification. Our outreach is an automated, clickable-link model, so
// the channel matters more than mere presence: email > sms(mobile) > voice > none.
// This pass pulls an email off the own-site HTML (already fetched) when the lead
// has none, and classifies the best channel.

/** Is this number (as written) a mobile of the lead's country? `rules` = its country row
 *  (ADR-0437: mobile ranges, dial code, trunk prefix); no row → not known to be one. The HU
 *  row answers exactly the former Hungarian test (20/30/31/50/70 after +36/0036/36/06/6). */
export function isMobile(phone: string, rules: PhoneRules | null): boolean {
  return isMobileRawIn(phone, rules);
}

/** The mobile outreach channels a country row may open (ADR-0456): a mobile number is only a
 *  message channel where the row lists one of these. */
const MOBILE_CHANNELS = ["sms", "mms", "viber", "whatsapp"];

/**
 * The lead's best outreach channel. A mobile counts as "sms" only where the lead's country row opens
 * a mobile channel; where it does not (HR, IT, ES … = e-mail only; HR dev-próba 2026-11-23: the
 * console listed Croatian mobile-only leads as "SMS" although no message can go to them), the number
 * is a phone to call — "voice". A row without `outreachChannels` (or no row) keeps the former answer;
 * the HU row lists sms, so the Hungarian verdict is unchanged.
 */
export function resolveChannel(
  email: string | undefined,
  phone: string | undefined,
  rules: (PhoneRules & { readonly outreachChannels?: readonly string[] }) | null,
): ContactChannel {
  if (email) return "email";
  if (phone && isMobile(phone, rules)) {
    const open = rules?.outreachChannels;
    return !open || open.some((c) => MOBILE_CHANNELS.includes(c)) ? "sms" : "voice";
  }
  if (phone) return "voice";
  return "none";
}

/** The registrable part of a host or URL (last two labels; co.uk-style three when the second is short). */
function registrable(hostOrUrl: string | null | undefined): string {
  let h = (hostOrUrl ?? "").trim().toLowerCase();
  try {
    if (/^[a-z]+:\/\//.test(h)) h = new URL(h).hostname;
  } catch {
    return "";
  }
  const l = h.replace(/^www\./, "").split(".").filter(Boolean);
  if (l.length <= 2) return l.join(".");
  return (l[l.length - 2]!.length <= 3 ? l.slice(-3) : l.slice(-2)).join(".");
}

/** `region` = the scrape area — the country fallback of a lead whose own country is unknown. */
export function enrichContact(leads: QualifiedLead[], region?: Pick<Region, "country"> | null): QualifiedLead[] {
  return leads.map((l) => {
    const cfg: CountryConfig | null = leadCountryConfig(l, region);
    // Fill email from the own-site HTML if discovery didn't provide one — but
    // apply the SAME quality bar as the web-search path. A site's boilerplate
    // can carry a theme placeholder (the 2026-08-20 run pulled info@domainem.hu
    // off a webnode template) or an office address; mailing those is a bounce
    // or spam to a stranger. Until now this path was unfiltered.
    // A bot-protection page saved as the website (isBotWallUrl) carries no one's address: nothing is read off it
    // (prod 2026-12-02: block@njuskalo.hr, a perfdrive URL parameter, ledgered as „own_site”).
    // Nor does an aggregator's / portal's page saved as the website (ownSiteSightingIsForeign).
    const rawSiteEmails =
      isBotWallUrl(l.website) || ownSiteSightingIsForeign({ source: "own_site", sourceUrl: l.website }) ? [] : (l.assessment?.emails ?? []);
    // A page carrying addresses on three or more OTHER domains is a list of other businesses (a restaurant / programme
    // guide — coordinator 2026-12-05, balatonpartiapartmanok.hu/ettermek → a pizzeria's address): only the site's own-domain
    // addresses on it are the lodging's (contactEvidence.foreignAddressList).
    const siteKey = registrable(l.website);
    const foreignDomains = new Set(rawSiteEmails.map((e) => e.slice(e.lastIndexOf("@") + 1).toLowerCase()).filter((d) => registrable(d) !== siteKey));
    const siteEmails = foreignDomains.size >= 3 ? rawSiteEmails.filter((e) => registrable(e.slice(e.lastIndexOf("@") + 1)) === siteKey) : rawSiteEmails;
    const fromSite = siteEmails.find((e) => isBusinessEmail(e, l.name));
    // A discovery address the own site shows in FULL is a truncated copy (a broken
    // OSM tag, 2026-10-08) — the site's form replaces it.
    const siteBusiness = siteEmails.filter((e) => isBusinessEmail(e, l.name));
    const repaired = l.email ? fullerEmail(l.email, siteBusiness, l.website) : undefined;
    const email = repaired ?? fromSite;
    // Ledger: every address the own site carried, with the verdict. The ones we
    // skip here are exactly the interesting ones (template placeholders, office
    // addresses) — dropping them silently is what made the filters unauditable.
    const seen = siteEmails.map((e) => ({
      kind: "email" as const,
      value: e,
      source: "own_site",
      sourceUrl: l.website,
      accepted: isBusinessEmail(e, l.name),
      rejectedReason: isBusinessEmail(e, l.name)
        ? undefined
        : "nem üzleti cím (iroda / sablon / gépi)",
    }));
    const sightings: Omit<ContactCandidate, "firstSeen">[] = [...seen];
    // The discovery address belongs in the ledger as well — a replaced stump most of
    // all, or the panel shows the full address while the lead mails another one.
    if (l.email) {
      const truncated = repaired !== l.email;
      sightings.push({
        kind: "email",
        value: l.email,
        source: l.sources.includes("osm") ? "osm" : (l.sources[0] ?? "korábbi adat"),
        accepted: !truncated,
        rejectedReason: truncated ? `csonka — teljes alakja: ${repaired}` : undefined,
      });
    }
    // The discovery phone (Places/OSM/Maps card) belongs in the ledger too, otherwise the
    // panel would list web finds only and look like the number came from nowhere.
    // Its source is the lead's own discovery source: until 2026-12-05 every non-Places
    // lead's phone was labelled "osm" — 31 183 Maps-card (magellan) phones on prod, the
    // Zamárdi restaurant number looked like an OSM merge (coordinator 12-05).
    if (l.phone) {
      sightings.push({
        kind: "phone",
        value: l.phone,
        source: discoveryPhoneSource(l.sources),
        accepted: true,
      });
    }
    return {
      ...l,
      email,
      contactChannel: resolveChannel(email, l.phone, cfg),
      contacts: sightings.length ? mergeContacts(l.contacts, sightings, undefined, cfg) : l.contacts,
    };
  });
}

/** The ledger source of a lead's discovery phone: the source object it came with. */
export function discoveryPhoneSource(sources: readonly string[]): string {
  if (sources.includes("google_places")) return "places";
  if (sources.includes("osm")) return "osm";
  return sources[0] ?? "korábbi adat"; // i18n-exempt: ledger-érték, a konzol sourceLabel-je olvassa
}
