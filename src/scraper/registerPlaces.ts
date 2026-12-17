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
