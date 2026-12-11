// MAPS WEBHELY-JAVASLAT — the pure rules (owner 2026-12-11, ADR-0602).
//
// For a guest searching „{name} {town}”, the strongest signal for WHICH site belongs to the lodging is the website
// field of its Google Maps listing. Anyone may suggest an edit to it (no Business Profile access needed), so a robot
// suggests OUR page for every live paying client whose listing has no website or points to a portal / booking
// aggregator. A listing that already shows another OWN site of the owner is never overwritten (the owner decides).
//
//   ① ourUrl          — the address to suggest: the live custom domain, else <slug>.citoviso.com.
//   ② classifyListing — what the listing's website field says now → ok / suggest / own-site.
//   ③ isDue           — when a client is looked at again (new → now; suggested → after 7 days; ok → after 30 days).
//   ④ afterRecheck    — a suggestion not taken by Google is tried once more, then given up (status rejected).
// Everything here is pure — scripts/maps-website-suggest.mts --self-test pins it.

/** A suggestion is re-read this long after it was sent (Google reviews edits within days). */
export const RECHECK_SUGGESTED_DAYS = 7;
/** A listing already pointing to us is re-read this often (someone else may change it). */
export const RECHECK_OK_DAYS = 30;
/** A listing that could not be read (no card, error) is retried after this. */
export const RETRY_ERROR_DAYS = 1;
/** How many suggestions per client before giving up. */
export const MAX_TRIES = 2;
/** At most this many suggestions are sent per day (one account, human pace). */
export const MAX_SUGGESTIONS_PER_DAY = 5;

export type ListingVerdict = "ok" | "suggest" | "own-site";

export type EntryStatus = "ok" | "suggested" | "own-site" | "rejected" | "no-card" | "error";

export interface LedgerEntry {
  readonly status: EntryStatus;
  /** ISO time of the last look. */
  readonly at: string;
  /** Suggestions sent so far. */
  readonly tries: number;
  /** The website field as last read (host), null = empty. */
  readonly seen: string | null;
  readonly note?: string;
}

/** Host without www., lower case; null for anything unparsable or empty. Accepts a bare host ("dunavibehouse.hu"). */
export function hostOf(urlOrHost: string | null | undefined): string | null {
  const s = (urlOrHost ?? "").trim();
  if (!s) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`);
    const h = u.hostname.toLowerCase().replace(/^www\./, "");
    return h.includes(".") ? h : null;
  } catch {
    return null;
  }
}

/** ① The page we suggest: the live custom domain wins, else the platform subdomain. */
export function ourUrl(slug: string | null, customDomain: string | null, customLive: boolean, platformDomain: string): string | null {
  if (customDomain && customLive) return `https://${customDomain.toLowerCase().replace(/^www\./, "")}/`;
  if (slug) return `https://${slug.toLowerCase()}.${platformDomain}/`;
  return null;
}

/**
 * ② The listing's website field (as shown on the card, host or URL; null = empty) against our hosts.
 * `isPortal` says whether a URL is a portal / booking-aggregator page (src/scraper/qualify.ts isPortalHost).
 */
export function classifyListing(current: string | null, ourHosts: readonly string[], isPortal: (url: string) => boolean): ListingVerdict {
  const h = hostOf(current);
  if (!h) return "suggest";
  const ours = ourHosts.map((x) => hostOf(x)).filter((x): x is string => !!x);
  if (ours.includes(h)) return "ok";
  const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(current ?? "") ? (current as string) : `https://${h}/`;
  return isPortal(url) ? "suggest" : "own-site";
}

const days = (n: number): number => n * 86_400_000;

/** ③ Is the client due for a look now? */
export function isDue(e: LedgerEntry | undefined, now: Date): boolean {
  if (!e) return true;
  const age = now.getTime() - new Date(e.at).getTime();
  switch (e.status) {
    case "suggested":
      return age >= days(RECHECK_SUGGESTED_DAYS);
    case "ok":
    case "own-site":
      return age >= days(RECHECK_OK_DAYS);
    case "no-card":
    case "error":
      return age >= days(RETRY_ERROR_DAYS);
    case "rejected":
      return false;
  }
}

/**
 * ④ What to do with a due client once its listing was read: the verdict, and how many suggestions it already had.
 * ok → nothing; own-site → nothing (reported); suggest → send, unless MAX_TRIES were already sent → rejected.
 */
export function nextStep(verdict: ListingVerdict, prev: LedgerEntry | undefined): "none" | "send" | "give-up" {
  if (verdict !== "suggest") return "none";
  const tries = prev?.tries ?? 0;
  return tries >= MAX_TRIES ? "give-up" : "send";
}

/** Name similarity on letters and digits only (accents folded): 1 = same, 0 = nothing in common. */
export function nameSim(a: string, b: string): number {
  const norm = (s: string): string[] =>
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 1);
  const A = new Set(norm(a));
  const B = new Set(norm(b));
  if (!A.size || !B.size) return 0;
  let common = 0;
  for (const w of A) if (B.has(w)) common++;
  return common / Math.max(A.size, B.size);
}

/**
 * Does the card's address carry the lead's street address? Every word of ≥ 3 letters and every number of the lead's
 * address must appear in the card's address (accents folded). An address without a house number never matches.
 */
export function streetMatch(leadAddress: string | null | undefined, cardAddress: string): boolean {
  const fold = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const lead = fold(leadAddress ?? "");
  if (!/\d/.test(lead)) return false;
  const card = new Set(fold(cardAddress).split(/[^a-z0-9]+/).filter(Boolean));
  // street-type words differ between sources („utca” / „u.”, „út” / „ut”) — only the name and the numbers prove it
  const TYPE = new Set(["utca", "ut", "ter", "korut", "krt", "koz", "sor", "sétány", "setany", "dulo", "fasor", "lakotelep", "ulica", "ul", "street", "st", "road"]);
  const need = lead.split(/[^a-z0-9]+/).filter((w) => !TYPE.has(w) && (/^\d+$/.test(w) || w.length >= 3));
  return need.length > 0 && need.every((w) => card.has(w));
}

/**
 * Is the Maps card the client's lodging? The town must be in the card's address, AND either the name matches
 * (≥ 0.6 word overlap) or the street address does — Google translates some names on an English page
 * („Fehér Rózsa Apartman” → „White Rose Apartment”, measured 2026-12-11).
 */
export function isSameLodging(card: { name: string; address: string }, want: { name: string; town: string; address?: string | null }): boolean {
  const fold = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (!want.town || !fold(card.address).includes(fold(want.town))) return false;
  return nameSim(card.name, want.name) >= 0.6 || streetMatch(want.address, card.address);
}
