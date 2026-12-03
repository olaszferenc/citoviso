// PORTAL MARK on the outreach approval page (owner 2026-12-03: „azt is kérem, hogy a megkeresés
// jóváhagyási felületen legyen jelölve, hogy adott lead portálos-e”).
//
// Pure: which big portal a lead is on and how sure we are (bigPortalPresence, ADR-0538 — a WEAK signal
// is not shown as „portálos”: it may be another lodging of the same name), plus the measured Google
// order when there is one (raw.portalSearch.serp, ADR-0556: „Google: a Booking az 1. találat”).
// The approval page renders these; scripts/portal-mark-check.mts gates the rules.

import { BIG_PORTALS, bigPortalPresence, type BigPortal, type PresenceStrength, type SerpSummary } from "../scraper/portalPresence.js";

export type ShownStrength = Exclude<PresenceStrength, "weak">;

export interface PortalMark {
  readonly portal: BigPortal;
  readonly strength: ShownStrength;
  /** The listing's URL (opens on click); null when the signal carries none. */
  readonly url: string | null;
}

/** The lead's big-portal marks, medium or stronger, in the fixed portal order. */
export function portalMarksOf(raw: Record<string, unknown> | null | undefined): readonly PortalMark[] {
  const all = bigPortalPresence(raw);
  const out: PortalMark[] = [];
  for (const portal of BIG_PORTALS) {
    const s = all.get(portal);
    if (!s || s.strength === "weak") continue;
    out.push({ portal, strength: s.strength, url: safeHttpUrl(s.url) });
  }
  return out;
}

/** Only an absolute http(s) URL is ever put in an href. */
export function safeHttpUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  try {
    const p = new URL(u);
    return p.protocol === "https:" || p.protocol === "http:" ? p.href : null;
  } catch {
    return null;
  }
}

/** The portal's display name (a brand: not translated). */
export function portalName(p: BigPortal): string {
  return p === "booking" ? "Booking" : p === "szallas" ? "Szállás.hu" : "Airbnb";
}

/**
 * The measured Google order (raw.portalSearch.serp): which big portal came first for „<name> <town>” and where.
 * Only a Google-backed page (engine google) is shown as „Google: …” — Brave is its own index. Null = not measured,
 * not Google, or no big portal on the page.
 */
export function serpMarkOf(raw: Record<string, unknown> | null | undefined): { readonly portal: BigPortal; readonly rank: number } | null {
  const ps = raw?.portalSearch;
  const serp = ps && typeof ps === "object" ? ((ps as { serp?: unknown }).serp as Partial<SerpSummary> | undefined) : undefined;
  if (!serp || serp.engine !== "google" || !serp.firstBig) return null;
  const { portal, rank } = serp.firstBig;
  return BIG_PORTALS.includes(portal) && Number.isInteger(rank) && rank >= 1 ? { portal, rank } : null;
}
