// Google review / Maps links we build ourselves from ids and names we may keep — pure
// functions, no database: the page renderer (engine/render.ts) uses them too, so a scouted
// rating without a stored link still opens the place card (owner 12-10, Zója).

/** Public URLs that need nothing but the place_id we are allowed to keep. */
export function reviewsUrlFor(placeId: string): string {
  return `https://search.google.com/local/reviews?placeid=${encodeURIComponent(placeId)}`;
}

export function writeReviewUrlFor(placeId: string): string {
  return `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`;
}

/**
 * Google's place_id from a Maps feature id ("0x<hex>:0x<hex>", the `!1s…` part of a
 * Maps place link, or scout_place.ftid). The place_id IS that pair, protobuf-wrapped
 * and base64url-encoded (field 1 = { fixed64 1, fixed64 2 }) — measured 2026-11-05:
 * 0x47421d033d27c0e3:0x8574a049392bced4 → ChIJ48AnPQMdQkcR1M4rOUmgdIU, the id Google
 * itself serves for Duna Vibe House. Pure arithmetic: no Places call, no cost.
 */
export function placeIdFromFtid(ftid: string | null | undefined): string | null {
  const m = /^\s*0x([0-9a-f]{1,16}):0x([0-9a-f]{1,16})\s*$/i.exec(ftid ?? "");
  if (!m) return null;
  const buf = Buffer.alloc(20);
  buf.set([0x0a, 0x12, 0x09], 0);
  buf.writeBigUInt64LE(BigInt("0x" + m[1]), 3);
  buf[11] = 0x11;
  buf.writeBigUInt64LE(BigInt("0x" + m[2]), 12);
  return buf.toString("base64url");
}

/** The feature id inside a Maps place link (`…/data=…!1s0x…:0x…!…`), if it carries one. */
export function ftidFromMapsLink(link: string | null | undefined): string | null {
  const m = /!1s(0x[0-9a-f]{1,16}:0x[0-9a-f]{1,16})/i.exec(link ?? "");
  return m ? m[1]! : null;
}

/**
 * Where the rating badge of a SCOUTED place (Magellan, no Places row) should land.
 *
 * ⛔ Owner, 2026-11-05: "telefonon térképet nyit meg és nem a véleményeket". The first
 * fix linked the scout's Maps link — but that link usually carries only the name and
 * coordinates (19 257 of 19 322 rows had no feature id), and on a phone the Maps app
 * opened a bare map. So:
 *   1. feature id known (scout_place.ftid or `!1s` in the link) → Google's own REVIEWS
 *      page for that place_id (on a phone: the "Vélemények" tab — measured);
 *   2. otherwise → a Maps search for name + address, which opens the place CARD
 *      (rating and reviews on it) instead of an anonymous point on the map.
 */
export function scoutReviewsUrl(p: {
  ftid?: string | null;
  link?: string | null;
  name?: string | null;
  address?: string | null;
  city?: string | null;
}): string | null {
  const pid = placeIdFromFtid(p.ftid) ?? placeIdFromFtid(ftidFromMapsLink(p.link));
  if (pid) return reviewsUrlFor(pid);
  const q = [p.name, p.address, p.city].map((x) => (x ?? "").trim()).filter(Boolean).join(", ");
  if (!p.name?.trim() || !q) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

/** Only links we build ourselves pass: Google reviews by place_id, or a Maps place/search page. */
export function isGoogleRatingUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    if (u.hostname === "search.google.com") return u.pathname === "/local/reviews" && u.searchParams.has("placeid");
    return /^(www\.)?google\.[a-z.]{2,6}$/i.test(u.hostname) && /^\/maps\/(place|search)\//.test(u.pathname);
  } catch {
    return false;
  }
}
