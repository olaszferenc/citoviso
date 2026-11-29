// A lead's town in ITS country's language (ADR-0502 kiegészítés 2026-11-29 este, koordinátor).
//
// Measured on prod 2026-11-29: all 155 HR leads of the Somogy county scout run (region megye-so) — a Hungarian
// scrape area reaching over the Drava, its Google Maps list read in HUNGARIAN by the scout — carried the Hungarian
// exonym as their town (Verőce = Virovitica, Szentgyörgyvár = Đurđevac, Pitomacsa = Pitomača, Légrád = Legrad), the
// bare country name in Hungarian as their address ("Horvátország"), and 26 a street in the town field. The 13 049 HR
// leads read in Croatian carried 2 such addresses.
//
// THE RULE (one copy: enrichGeo applies it at intake, scripts/place-language.mts serves the live chain's
// kontakt/telepules.py, which no longer judges by itself):
//   A place is suspect when it was read in another language than its country's — the lead lies in another country
//   than the scrape area (cross-border), or its address names its country by a foreign word (an alias that is not
//   the country's own name, its first alias). A suspect place is re-resolved from OSM Nominatim (free, 1 request/s),
//   in the country's default_lang:
//     · a street in the town field → the town the address names ("Virovitica, Horvátország"), the street moves to the
//       address; no town there → the settlement the coordinates lie in;
//     · a town OSM knows (under any language's name) as a settlement of the country within 10 km of the point → its
//       native name;
//       unknown to OSM → the settlement the coordinates lie in;
//     · a bare foreign country name as the address → OSM's "<road> <house number>", or empty; a foreign country word
//       after a real address is dropped ("Virovitica, Horvátország" → "Virovitica").
//   The administrative word OSM puts before a municipality ("Grad ", "Općina ") is the lexicon's
//   chainPlaceAdminPrefixes. Only a point INSIDE the lead's country is used; nothing is invented.
import { countryConfigSync, type CountryConfig } from "../country.js";
import { countryLexicon } from "../countryLexicon.js";

export interface PlaceInput {
  /** ISO-2 of the lead (from its pin). */
  readonly country: string;
  /** ISO-2 of the scrape area the place was read in (the read language's country); unknown = undefined. */
  readonly regionCountry?: string | null;
  readonly city?: string | null;
  readonly address?: string | null;
  readonly lat?: number | null;
  readonly lon?: number | null;
}

export interface PlaceFix {
  readonly city?: string;
  readonly address?: string;
  readonly why: readonly string[];
}

/** A Nominatim call: endpoint ("reverse" | "search") + params → the parsed JSON, or null on failure. */
export type NominatimFetch = (endpoint: "reverse" | "search", params: Record<string, string>) => Promise<unknown>;

const USER_AGENT = "citoviso-scraper/0.1 (+https://github.com/olaszferenc/citoviso)";
const THROTTLE_MS = 1100;
let last = 0;

/** The live Nominatim (usage policy: 1 request/s, identifying User-Agent), memoized per process. */
const memo = new Map<string, unknown>();
export const liveNominatim: NominatimFetch = async (endpoint, params) => {
  const url = `https://nominatim.openstreetmap.org/${endpoint}?${new URLSearchParams(params).toString()}`;
  if (memo.has(url)) return memo.get(url);
  const wait = last + THROTTLE_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
  try {
    const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
    const data = res.ok ? ((await res.json()) as unknown) : null;
    memo.set(url, data);
    return data;
  } catch {
    return null;
  }
};

/** A street address, not a town: a digit, or a street word standing alone (ul., ulica, utca, trg, street …). */
export const STREET_LIKE = /\d|(?<![^\W\d_])(ul\.|ulica|utca|u\.|trg|tér|cesta|put|obala|street|str\.|via|rue|calle)(?![^\W\d_])/iu;

/** The address names the lead's country by a word that is not the country's own name (its first alias). */
export function foreignCountryWord(address: string | null | undefined, cfg: Pick<CountryConfig, "name" | "aliases">): boolean {
  const a = (address ?? "").toUpperCase();
  if (!a.trim()) return false;
  const own = (cfg.aliases[0] ?? "").toUpperCase();
  const names = [...cfg.aliases, cfg.name].map((n) => n.toUpperCase()).filter(Boolean);
  const hit = names.find((n) => new RegExp(`(^|[^\\p{L}])${escapeRe(n)}($|[^\\p{L}])`, "u").test(a));
  return !!hit && hit !== own && !hit.endsWith(` ${own}`);
}

/** "Virovitica, Horvátország" → "Virovitica": every name of the country dropped from the address's end. */
export function stripCountry(address: string, cfg: Pick<CountryConfig, "name" | "aliases">): string {
  const names = [...new Set([...cfg.aliases, cfg.name].filter(Boolean))].sort((x, y) => y.length - x.length);
  let out = address;
  for (const n of names) out = out.replace(new RegExp(`,?\\s*${escapeRe(n)}\\s*$`, "iu"), "");
  return out.replace(/^[\s,]+|[\s,]+$/g, "");
}

function adminPrefixes(cc: string): readonly string[] {
  const v = countryLexicon(cc)?.["chainPlaceAdminPrefixes"];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

export function unprefix(name: string, cc: string): string {
  let v = name.trim();
  for (const p of adminPrefixes(cc)) if (v.startsWith(p)) v = v.slice(p.length).trim();
  return v;
}

type OsmAddress = Record<string, string | undefined>;

/** The settlement OSM puts the point in: village / town / city district before the city or municipality. */
export function settlementOf(a: OsmAddress, cc: string): string {
  for (const k of ["village", "town", "city_district", "city", "municipality"]) {
    const v = a[k] ? unprefix(a[k]!, cc) : "";
    if (v) return v;
  }
  return "";
}

/** Why this place is suspect (empty = it was read in its own country's language). */
export function suspectReasons(p: PlaceInput, cfg: Pick<CountryConfig, "name" | "aliases">): string[] {
  const why: string[] = [];
  if (p.regionCountry && p.regionCountry.toUpperCase() !== p.country.toUpperCase()) why.push("határon túli: a gyűjtés más ország nyelvén olvasta"); // i18n-exempt: operátori napló
  if (foreignCountryWord(p.address, cfg)) why.push("a cím más nyelven nevezi az országot"); // i18n-exempt: operátori napló
  return why;
}

/**
 * The place in its country's language, or null when nothing changes (not suspect, no row, no coordinates,
 * OSM puts the point in another country). Pure apart from `nominatim`.
 */
export async function nativePlace(p: PlaceInput, nominatim: NominatimFetch = liveNominatim): Promise<PlaceFix | null> {
  const cc = p.country.toUpperCase();
  const cfg = countryConfigSync(cc);
  if (!cfg || p.lat == null || p.lon == null) return null;
  const why = suspectReasons(p, cfg);
  if (!why.length) return null;
  const lang = cfg.defaultLang || "en";
  const rev = (await nominatim("reverse", {
    lat: String(p.lat), lon: String(p.lon), format: "jsonv2", zoom: "18", addressdetails: "1", "accept-language": lang,
  })) as { address?: OsmAddress } | null;
  const a = rev?.address ?? {};
  if ((a["country_code"] ?? "").toUpperCase() !== cc) return null;
  const city = (p.city ?? "").trim();
  const address = (p.address ?? "").trim();
  const streety = STREET_LIKE.test(city);
  if (streety) why.push("a település mezőben utcacím áll"); // i18n-exempt: operátori napló

  let town = "";
  if (streety) {
    const t = stripCountry(address, cfg);
    town = t && !STREET_LIKE.test(t) ? t : settlementOf(a, cc);
  } else if (city) {
    const found = (await nominatim("search", {
      q: unprefix(city, cc), countrycodes: cc.toLowerCase(), format: "jsonv2", featureType: "settlement",
      namedetails: "1", limit: "3", "accept-language": lang,
    })) as Array<{ name?: string; lat?: string; lon?: string; namedetails?: Record<string, string> }> | null;
    // A name hit counts only NEAR the point: a generic exonym ("Szentkereszt" = Holy Cross) names other places of
    // the country too (blind border sample 2026-11-29: Križ, Sveta Helena instead of Sveti Križ, Šenkovec).
    const hit = (Array.isArray(found) ? found : [])
      .filter((x) => x.lat != null && x.lon != null && km(p.lat!, p.lon!, Number(x.lat), Number(x.lon)) <= NEAR_KM)
      .map((x) => x.namedetails?.["name"] ?? x.name ?? "")
      .find(Boolean);
    town = hit ? unprefix(hit, cc) : settlementOf(a, cc);
  } else {
    town = settlementOf(a, cc);
  }

  let newAddress = address;
  if (streety) newAddress = city;
  else if (foreignCountryWord(address, cfg)) {
    const rest = stripCountry(address, cfg);
    if (rest) newAddress = rest;
    else {
      const road = a["road"] && !/^\d+$/.test(a["road"]) ? a["road"] : "";
      newAddress = [road, road ? a["house_number"] : ""].filter(Boolean).join(" ");
    }
  }
  const fix: { city?: string; address?: string; why: string[] } = { why };
  if (town && town !== city) fix.city = town;
  if (newAddress !== address) fix.address = newAddress;
  return fix.city !== undefined || fix.address !== undefined ? fix : null;
}

/** How far a settlement found by name may lie from the lead's point. */
const NEAR_KM = 10;

function km(la1: number, lo1: number, la2: number, lo2: number): number {
  const dLa = la2 - la1;
  const dLo = (lo2 - lo1) * Math.cos((la1 * Math.PI) / 180);
  return 111 * Math.hypot(dLa, dLo);
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
