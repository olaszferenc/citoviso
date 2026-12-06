// The pure core of a lead plan's real programs (src/events/leadPrograms.ts): no DB, so the render gate
// (scripts/module-render-check.mts) measures the rule itself.
import type { SiteProgram } from "../engine/recipe.js";
import { fold, haversineKm } from "./gates.js";

const host = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** A settlement this close to the lead, with no name match, is still the lead's own ("Helyben"). */
const OWN_WITHIN_KM = 2;

export interface NearEvent {
  readonly id: string;
  readonly name: string;
  readonly start: string;
  readonly end: string | null;
  readonly settlement: string;
  readonly lat: number;
  readonly lon: number;
  readonly sourceUrl: string;
}

/**
 * The page rows from the events around a point: the lead's own settlement (by name, else the nearest within
 * OWN_WITHIN_KM) is "Helyben", the rest carry whole km; the NEAREST `max` win (the tenant's autoFill rule),
 * then shown by date. Pure — the measured core of the rule.
 */
export function leadProgramRows(
  events: readonly NearEvent[],
  at: { lat: number; lon: number; city?: string | null },
  opt: { radiusKm: number; max: number },
): { rows: SiteProgram[]; area: string | null } {
  const km = (e: NearEvent) => haversineKm(at.lat, at.lon, e.lat, e.lon);
  const inCircle = events.filter((e) => e.sourceUrl && km(e) <= opt.radiusKm);
  if (!inCircle.length) return { rows: [], area: at.city?.trim() || null };
  const city = at.city ? fold(at.city) : "";
  const byName = city ? inCircle.find((e) => fold(e.settlement) === city) : undefined;
  const nearest = [...inCircle].sort((a, b) => km(a) - km(b))[0]!;
  const own = byName?.settlement ?? (km(nearest) <= OWN_WITHIN_KM ? nearest.settlement : null);
  const rows = inCircle
    .map((e) => ({
      e,
      d: own && e.settlement === own ? null : Math.max(1, Math.round(km(e))),
    }))
    .sort((a, b) => (a.d ?? 0) - (b.d ?? 0) || a.e.start.localeCompare(b.e.start) || a.e.name.localeCompare(b.e.name))
    .slice(0, opt.max)
    .sort((a, b) => a.e.start.localeCompare(b.e.start) || (a.d ?? 0) - (b.d ?? 0))
    .map(({ e, d }) => ({
      title: e.name,
      start: e.start,
      end: e.end,
      settlement: e.settlement,
      distanceKm: d,
      sourceUrl: e.sourceUrl,
      sourceHost: host(e.sourceUrl),
    }));
  return { rows, area: own ?? (at.city?.trim() || null) };
}
