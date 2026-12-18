// REGISTER ROW → MAPS PLACE (coordinator 2026-12-17, the CSV start (3): "a regiszter-sor párosítása a Maps-bejárás
// leadjeihez (kép), általános szabályként"). Measured 2026-12-17 on dev PT: in the ground the Maps walk covered, 3 308 small
// register lodgings stood within 1 km of a walked lead, but only 129 (4 %) were one of the walk's leads — a Maps area walk
// lists few of a country's small private lodgings. So the row is looked up on Maps BY ITSELF: its name (+ locality)
// searched at its own coordinate, and the place standing there (coordinate + name, the same rule as Booking's lookup —
// bookingSuggest.pickSuggestion) becomes a place card for the walk's own path (maps_crawl --cards → maps_felderito's
// lodging / category / duplicate filters → elesit), so the lead is an ordinary Maps lead with its card photo, and the
// register step (reg-match) ties its e-mail. Only rows whose record names a PERSON holder with an e-mail are looked up
// (a company's office is not the owner; no e-mail = no outreach). Pure — the browser lives in reg-places.mts.
import { pickSuggestion, type SuggestPick, type Suggestion } from "./bookingSuggest.js";
import type { RegisterHolder, RegisterRow } from "./registers/common.js";

/** A private home let to few guests — not an establishment (guest house / hostel). */
export const smallLodging = (r: RegisterRow): boolean =>
  !/estabelecimento|hostel|hospedagem/i.test(r.modality) && r.guests !== null && r.guests <= 8;

/** The person holder the record publishes an e-mail for, or null (a company only / no e-mail). */
export function personWithMail(holders: readonly RegisterHolder[]): RegisterHolder | null {
  return holders.find((h) => !h.collective && h.emails.length > 0) ?? null;
}

/** A Maps place link (…/maps/place/<name>/…!3d<lat>!4d<lon>…!1s<ftid>…) as the walk reads it (maps_crawl parsePlaceLink). */
export function parsePlaceLink(u: string): { name: string; lat: number; lon: number; ftid: string | null } | null {
  const place = /google\.[a-z.]+\/maps\/place\/([^/?#]+)/i.exec(u);
  if (!place) return null;
  const pin = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(u);
  if (!pin) return null;
  const f = /!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i.exec(u);
  let name: string;
  try {
    name = decodeURIComponent(place[1]!.replace(/\+/g, " "));
  } catch {
    name = place[1]!.replace(/\+/g, " ");
  }
  return { name: name.replace(/\s+/g, " ").trim(), lat: +pin[1]!, lon: +pin[2]!, ftid: f ? f[1]!.toLowerCase() : null };
}

/** One place the search page offered: its link and the name it shows (the list's aria-label, or the place page's h1). */
export interface MapsOffer {
  readonly href: string;
  readonly label: string;
}

/** The place standing where the row stands, as a card for maps_crawl --cards ({key: ftid, href}), or null. */
export function placeOfRow(row: RegisterRow, country: string, offers: readonly MapsOffer[]): { card: { key: string; href: string }; pick: SuggestPick } | null {
  const sugs: Suggestion[] = [];
  for (const o of offers) {
    const p = parsePlaceLink(o.href);
    if (!p?.ftid) continue;
    sugs.push({ destId: o.href, title: o.label || p.name, subTitle: "", countryCode: country.toUpperCase(), lat: p.lat, lon: p.lon });
  }
  const pick = pickSuggestion({ name: row.name, lat: row.lat, lng: row.lon, country }, sugs);
  if (!pick) return null;
  const ftid = parsePlaceLink(pick.s.destId)!.ftid!;
  return { card: { key: ftid, href: pick.s.destId.split("&g_ep=")[0]! }, pick };
}

/** A row is due for a lookup: never tried, or tried more than `days` ago. */
export function rowDue(tried: Readonly<Record<string, string>>, id: string, now: Date, days = 30): boolean {
  const at = tried[id];
  if (!at) return true;
  const t = Date.parse(at);
  return !Number.isFinite(t) || now.getTime() - t > days * 86_400_000;
}

/** The register id each place was found for, from the pass's ledger lines (reg-places.jsonl: {id, ftid} when found).
 * The lead the walk wrote from that card carries the place's ftid (raw.sourceRefs.magellan), so the register step ties
 * it BY ID — the place was proven to be the row's when it was found (coordinate + name, placeOfRow). Before 12-17 the
 * register step re-tied these leads by name and lost 5 of 9 live PT-02 leads (Maps names differ from the register's). */
export function placeRegisterIds(lines: readonly string[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const l of lines) {
    let x: { id?: unknown; ftid?: unknown };
    try {
      x = JSON.parse(l) as typeof x;
    } catch {
      continue;
    }
    if (typeof x.id !== "string" || typeof x.ftid !== "string" || !x.id || !x.ftid) continue;
    const k = x.ftid.toLowerCase();
    const ids = out.get(k) ?? [];
    if (!ids.includes(x.id)) ids.push(x.id);
    out.set(k, ids);
  }
  return out;
}

/** The Maps place id (ftid) a walked lead came from, or null. */
export function leadPlaceFtid(raw: Record<string, unknown> | null | undefined): string | null {
  const refs = raw?.sourceRefs;
  const f = refs && typeof refs === "object" ? (refs as Record<string, unknown>).magellan : null;
  return typeof f === "string" && /^0x[0-9a-f]+:0x[0-9a-f]+$/i.test(f) ? f.toLowerCase() : null;
}

/**
 * The register step's own Booking reads (ops/lanc/kontakt-reg/reg-pages.mts → <out>/pages/*.jsonl, one portal-page-read
 * line per page: {id, ok, registerIds}): lead id → the register ids its OWN identity-checked page printed. A page whose
 * identity failed gives nothing (the same rule as raw.registerIds, which portal-page-read writes only when ok).
 */
export function pageRegisterIds(lines: readonly string[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const l of lines) {
    let x: { id?: unknown; ok?: unknown; registerIds?: unknown };
    try {
      x = JSON.parse(l) as typeof x;
    } catch {
      continue;
    }
    if (typeof x.id !== "string" || x.ok !== true || !Array.isArray(x.registerIds)) continue;
    const ids = out.get(x.id) ?? [];
    for (const r of x.registerIds) if (typeof r === "string" && r && !ids.includes(r)) ids.push(r);
    if (ids.length) out.set(x.id, ids);
  }
  return out;
}

/** The leads the register step read a page for (any outcome) — reg-pages does not read them again within its window. */
export function pageReadLeadIds(lines: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const l of lines) {
    try {
      const x = JSON.parse(l) as { id?: unknown };
      if (typeof x.id === "string") out.add(x.id);
    } catch {
      // not a JSON line
    }
  }
  return out;
}
