// GUEST QUOTES — the guests' own words next to the score in the „Vendégek véleménye” card
// (owner 12-14, frozen design: assets/design-refs/console/vendeg-idezetek/README.md).
//
// ⛔ THE PHASE RULE (owner 12-14, amended 12-16 — ADR-0614):
//   · the OUTREACH PLAN (mock) quotes the Booking / Airbnb guests VERBATIM when the portal page reader stored their
//     reviews off the lead's proven listing (SiteData.portalQuotes — no extra request for them); a source without
//     stored reviews keeps its MARKED SAMPLE card. Google stays a marked sample on the plan: nothing is fetched for it.
//   · a subscriber's page shows the stored real words of every source (src/reviews/guestQuotes.ts).
// This file is pure: the picking rule, the sample set and the plan's mix (planGuestQuotes).

import type { SiteData } from "./recipe.js";
import { T } from "./templateKit.js";

export type QuoteSource = "google" | "booking" | "airbnb";

/** One quote a page may show. `text` is verbatim (§B.17) — shortening is marked with „[…]” at render. */
export interface GuestQuote {
  readonly source: QuoteSource;
  readonly text: string;
  /** The reviewer's own score on the source's scale. A quote without one cannot prove it is positive → never shown. */
  readonly rating?: number;
  /** Top of the source's scale: Google and Airbnb 5, Booking 10. */
  readonly scale: 5 | 10;
  /** The reviewer's public display name (the card prints the first word only). */
  readonly author?: string;
  /** ISO publish date (the card prints the month). */
  readonly at?: string;
  /** Where the full review is read: the source's review page for THIS property. */
  readonly url: string;
  /** A marked sample (outreach plan) — never a real guest's words. */
  readonly sample?: boolean;
  /** The source's OWN pick of what guests loved (Booking „Nézze meg, mit imádtak a legjobban a vendégek”), served
   *  without the review's score — positive by the source's selection; admitted only beside a positive listing score
   *  (scraper/portalPageRead.ts portalGuestQuotes). The card then prints no own score. */
  readonly curated?: boolean;
}

/** Positive only: ≥ 4/5 or ≥ 8/10. */
export const QUOTE_POSITIVE_SHARE = 0.8;
/** At most this many cards per source when several sources have quotes… */
export const QUOTE_PER_SOURCE = 2;
/** …and this many when only one source has any (owner 12-14). */
export const QUOTE_SINGLE_SOURCE = 3;
/** At most this many cards in the row. */
export const QUOTE_MAX_TOTAL = 6;
/** A longer text is cut at a word boundary and marked „[…]”. */
export const QUOTE_MAX_CHARS = 280;
/** Shorter texts say nothing a guest can use. */
export const QUOTE_MIN_CHARS = 30;

const SOURCES: readonly QuoteSource[] = ["google", "booking", "airbnb"];

export function quoteIsPositive(q: Pick<GuestQuote, "rating" | "scale" | "curated">): boolean {
  if (q.rating === undefined && q.curated) return true; // the source's own „guests loved” pick (see GuestQuote.curated)
  return typeof q.rating === "number" && q.rating > 0 && q.rating <= q.scale && q.rating / q.scale >= QUOTE_POSITIVE_SHARE;
}

const time = (q: GuestQuote): number => {
  const t = Date.parse(q.at ?? "");
  return Number.isFinite(t) ? t : -Infinity;
};

/**
 * The row the card shows: positive quotes only; inside a source the freshest first; per source at most 2
 * (3 when only one source has any); the sources alternate, the one with the freshest quote leading; at most 6.
 * Nothing positive → [] (and the page shows no quote row).
 */
export function pickGuestQuotes(all: readonly GuestQuote[], opts: { readonly realFirst?: boolean } = {}): GuestQuote[] {
  const per = new Map<QuoteSource, GuestQuote[]>();
  for (const s of SOURCES) {
    const list = all
      .filter((q) => q.source === s && q.url && q.text.trim().length >= QUOTE_MIN_CHARS && quoteIsPositive(q))
      .sort((a, b) => time(b) - time(a));
    if (list.length) per.set(s, list);
  }
  const cap = per.size === 1 ? QUOTE_SINGLE_SOURCE : QUOTE_PER_SOURCE;
  // realFirst (the plan's mix): a source quoting real guests leads a source showing samples, whatever the dates
  const realRank = (s: QuoteSource): number => (opts.realFirst && !per.get(s)![0]!.sample ? 0 : 1);
  const order = [...per.keys()].sort((a, b) => realRank(a) - realRank(b) || time(per.get(b)![0]!) - time(per.get(a)![0]!));
  const out: GuestQuote[] = [];
  for (let i = 0; i < cap; i++) {
    for (const s of order) {
      const q = per.get(s)![i];
      if (q && out.length < QUOTE_MAX_TOTAL) out.push(q);
    }
  }
  return out;
}

/** Verbatim, or cut at a word boundary with the cut marked „[…]” — never paraphrased. */
export function shortenQuote(text: string, max = QUOTE_MAX_CHARS): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const at = cut.lastIndexOf(" ");
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:–-]+$/, "")} […]`;
}

/** The name the card prints: the public display name's first word — never more of it. */
export function quoteFirstName(author: string | undefined): string {
  const w = (author ?? "").trim().split(/\s+/)[0] ?? "";
  return w.replace(/[.,]+$/, "");
}

/**
 * The outreach plan's MARKED SAMPLE quotes — a set per source the plan's score card shows (Google number,
 * Booking number, Airbnb number). Generic texts about no particular place; every card wears the „Minta” pill. No score → none.
 */
export function sampleGuestQuotes(
  d: SiteData,
  links: { readonly google?: string; readonly booking?: string; readonly airbnb?: string },
): GuestQuote[] {
  const out: GuestQuote[] = [];
  if (links.google) {
    out.push(
      { source: "google", scale: 5, rating: 5, sample: true, url: links.google, at: "2026-12-03",
        text: T(d, "Csendes, tiszta szállás és nagyon kedves vendéglátók. Biztosan visszatérünk.") },
      { source: "google", scale: 5, rating: 5, sample: true, url: links.google, at: "2026-12-02",
        text: T(d, "Minden megvolt, amire szükségünk volt, a környék pedig gyönyörű.") },
      { source: "google", scale: 5, rating: 5, sample: true, url: links.google, at: "2026-12-01",
        text: T(d, "Kényelmes ágy, jól felszerelt konyha, nyugodt éjszakák.") },
    );
  }
  if (links.booking) {
    out.push(
      { source: "booking", scale: 10, rating: 10, sample: true, url: links.booking, at: "2026-12-03",
        text: T(d, "Nagyon kényelmes szállás, nyugodt környezetben, segítőkész szállásadóval.") },
      { source: "booking", scale: 10, rating: 10, sample: true, url: links.booking, at: "2026-12-02",
        text: T(d, "Tiszta, rendezett szobák, és minden közel van, amit látni szeretnénk.") },
    );
  }
  if (links.airbnb) {
    out.push(
      { source: "airbnb", scale: 5, rating: 5, sample: true, url: links.airbnb, at: "2026-12-03",
        text: T(d, "Pontosan olyan, mint a képeken, a bejutás egyszerű volt.") },
      { source: "airbnb", scale: 5, rating: 5, sample: true, url: links.airbnb, at: "2026-12-02",
        text: T(d, "Hangulatos hely, kedves fogadtatás, szívesen ajánljuk.") },
    );
  }
  return out;
}

/**
 * The OUTREACH PLAN's quote row (owner 12-16, ADR-0614 amended): for each source the score card names, the stored
 * real Booking / Airbnb quotes (d.portalQuotes) when at least one of them passes the picking rule, otherwise that
 * source's marked samples; Google is always a sample. Real sources lead the row. Never a Google real text, never a
 * real quote of a source the card does not name.
 */
export function planGuestQuotes(
  d: SiteData,
  links: { readonly google?: string; readonly booking?: string; readonly airbnb?: string },
): GuestQuote[] {
  const real = (d.portalQuotes ?? []).filter(
    (q) => !q.sample && ((q.source === "booking" && links.booking) || (q.source === "airbnb" && links.airbnb)),
  );
  const has = new Set(pickGuestQuotes(real).map((q) => q.source));
  const samples = sampleGuestQuotes(d, {
    google: links.google,
    booking: has.has("booking") ? undefined : links.booking,
    airbnb: has.has("airbnb") ? undefined : links.airbnb,
  });
  return pickGuestQuotes([...real.filter((q) => has.has(q.source)), ...samples], { realFirst: true });
}
