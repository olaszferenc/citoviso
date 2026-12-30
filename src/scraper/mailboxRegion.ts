// A NAME-BEARING MAILBOX THAT NAMES A REGION THE LEAD IS NOT IN (QA-1 2026-12-30: „DolceVita”, Vinkovci, Slavonia ←
// istria.dolcevita@gmail.com — Istria is ~400 km away; the name alone matched, and neither the other-settlement rule
// (a settlement, with a lodging word) nor the other-country rule (NAMED_MAILBOX_RULE 11, another country only) read it).
//
// The rule: a landscape / region / island group (src/countryLexicon/areas/<cc>.json — its words in every spelling a
// mailbox uses, and the settlements that lie in it, resolved by the country's gazetteer) named in the address's local part
// (or in its own domain's label) proves nothing for a lead farther than REGION_OWN_KM from every settlement of the area:
// that is another region's lodging's mailbox until a source ties it here. Every country's areas are read, the lead's own
// country's included (istria on a Slavonian lead, balaton on a Hajdúszoboszló one, algarve on a Douro one).
//
// Guards: the lead's own name and town are taken out first („Istria Apartments” keeps its istria); a word shorter than
// SUBSTRING_MIN_LEN counts only as a whole segment of the address (mani, bukk, minho — never inside caminho or romania);
// no place on the lead (no pin, no city in the gazetteer) → not judged; an area word with no resolved settlement is not
// read (scripts/mailbox-region-check.mts asserts every area resolves). Generic words (jadran, riviera, aegean, duna,
// tisza) are not areas: they name no one place.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { foldWord } from "../countryLexicon.js";
import { FREEMAIL } from "./contactLedger.js";
import { haversineKm, placeKey, settlementByKey } from "./settlementGazetteer.js";

const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "countryLexicon", "areas");

/** A lead within this distance of a settlement of the area is in it (a lodging names its region's coast nearby). */
export const REGION_OWN_KM = 30;
/** An area word shorter than this is read only as a whole segment of the address (mani, bukk, istra, minho). */
export const SUBSTRING_MIN_LEN = 6;

export interface Area {
  readonly iso2: string;
  /** The area's words, keyed (placeKey), the first one its display. */
  readonly words: readonly string[];
  /** The anchors' points (every resolved settlement's every point). */
  readonly points: readonly (readonly [number, number])[];
  /** Anchor names the gazetteer did not resolve (the check reports them). */
  readonly unresolved: readonly string[];
}

let cache: readonly Area[] | null = null;
/** Every country's areas. */
export function allAreas(): readonly Area[] {
  if (cache) return cache;
  const out: Area[] = [];
  if (existsSync(DIR)) {
    for (const f of readdirSync(DIR).filter((x) => /^[a-z]{2}\.json$/.test(x)).sort()) {
      const raw = JSON.parse(readFileSync(join(DIR, f), "utf8")) as { iso2: string; areas: { words: string[]; anchors: string[] }[] };
      const iso = raw.iso2.toUpperCase();
      if (iso.toLowerCase() !== f.slice(0, 2)) throw new Error(`[mailboxRegion] ${f}: iso2 "${raw.iso2}"`);
      for (const a of raw.areas) {
        const unresolved: string[] = [];
        const found: (readonly (readonly [number, number])[])[] = [];
        for (const n of a.anchors) {
          const s = settlementByKey(iso, placeKey(n));
          if (s?.points.length) found.push(s.points);
          else unresolved.push(n);
        }
        // A name stands for several places (Agios Nikolaos, Santa Cruz, Novigrad): only the point nearest the area's
        // core counts — the core is the median of the unambiguous anchors (every anchor's points when none is).
        const single = found.filter((ps) => ps.length === 1).map((ps) => ps[0]!);
        const basis = single.length >= 2 ? single : found.flat();
        const med = (xs: number[]): number => xs.sort((x, y) => x - y)[Math.floor(xs.length / 2)] ?? 0;
        const core: [number, number] = [med(basis.map((p) => p[0])), med(basis.map((p) => p[1]))];
        const points: [number, number][] = found.map((ps) => {
          let best = ps[0]!;
          for (const p of ps) if (haversineKm(p, core) < haversineKm(best, core)) best = p;
          return [best[0], best[1]];
        });
        out.push({ iso2: iso, words: [...new Set(a.words.map(placeKey).filter(Boolean))], points, unresolved });
      }
    }
  }
  cache = out;
  return out;
}

export interface RegionLead {
  readonly name?: string | null;
  readonly city?: string | null;
  readonly country?: string | null;
  readonly lat?: number | null;
  readonly lng?: number | null;
}

function leadPoints(lead: RegionLead): (readonly [number, number])[] {
  const pts: (readonly [number, number])[] = [];
  if (lead.lat != null && lead.lng != null && Number.isFinite(lead.lat) && Number.isFinite(lead.lng)) pts.push([lead.lat, lead.lng]);
  const c = lead.city && lead.country ? settlementByKey(lead.country, placeKey(lead.city)) : null;
  if (c) pts.push(...c.points);
  return pts;
}

/**
 * The area this address names that the lead is not in (its display word, country, the lead's distance from its nearest
 * settlement), or null. Pure.
 */
export function otherRegionInMailbox(
  email: string | null | undefined,
  lead: RegionLead | undefined,
): { readonly area: string; readonly country: string; readonly km: number } | null {
  const e = (email ?? "").trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at <= 0 || !lead) return null;
  const own = leadPoints(lead);
  if (!own.length) return null;
  const domain = e.slice(at + 1);
  const labels = domain.split(".").filter(Boolean);
  const parts = [e.slice(0, at)];
  if (labels.length >= 2 && !FREEMAIL.test(`@${domain}`)) parts.push(labels[labels.length - 2]!);
  // The lead's own words (name, town): never read as an area.
  const ownWords = [...foldWord(`${lead.name ?? ""} ${lead.city ?? ""}`).split(/[^a-z0-9]+/), lead.name ?? "", lead.city ?? ""]
    .map(placeKey)
    .filter((w) => w.length >= 3)
    .sort((a, b) => b.length - a.length);
  for (const part of parts) {
    let flat = placeKey(part);
    for (const w of ownWords) flat = flat.split(w).join("|");
    const segments = new Set(foldWord(part).split(/[^a-z0-9]+/).map(placeKey).filter((s) => s && !ownWords.includes(s)));
    for (const a of allAreas()) {
      if (!a.points.length) continue;
      const hit = a.words.find((w) => segments.has(w) || (w.length >= SUBSTRING_MIN_LEN && flat.includes(w)));
      if (!hit) continue;
      let km = Infinity;
      for (const p of own) for (const q of a.points) km = Math.min(km, haversineKm(p, q));
      if (km > REGION_OWN_KM) return { area: hit, country: a.iso2, km: Math.round(km) };
    }
  }
  return null;
}

/** Why a name match on this address proves nothing (Hungarian, operator-facing), or null. */
export function otherRegionMailboxReason(email: string | null | undefined, lead: RegionLead | undefined): string | null {
  const r = otherRegionInMailbox(email, lead);
  if (!r) return null;
  return `a(z) ${(email ?? "").trim().toLowerCase()} egy másik tájegységet nevez meg („${r.area}”, ${r.country}, ${r.km} km-re a lead helyétől) — a névegyezés nem köti ide`;
}
