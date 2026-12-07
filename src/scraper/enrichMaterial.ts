import { portalPhotoCount } from "./portalPhotos.js";
import { hasStreetView } from "./streetview.js";
import type { LeadMaterial, QualifiedLead } from "./types.js";

// The enrichment measurement pass: for each lead, tally how much visual material
// we can gather (Places photos carried from discovery, own-site images from the
// assessment, and a Street View baseline). This answers the core risk: is there
// enough to build a magical mock — especially for the "no own site" segment.
const CONCURRENCY = 6;

/**
 * The chain's stamps on the material that this measurement does not own — they are carried over from the lead's
 * previous material, never dropped (12-07: the own-site / template / photo-link steps rebuilt the material from scratch
 * and wiped the Maps gallery's stamp — galleryAt / galleryResult, src/outreach/galleryGate.ts — on prod leads already
 * read: their rows waited for a gallery read that had happened, and the gallery never reopens a card it read).
 */
const CARRIED_STAMPS = ["galleryAt", "galleryResult", "placesPhotosAt", "usablePhotos"] as const;

export function buildMaterial(lead: QualifiedLead, streetView: boolean, prev: unknown = (lead as { material?: unknown }).material): LeadMaterial {
  const was = prev && typeof prev === "object" ? (prev as Record<string, unknown>) : {};
  const carried: Record<string, unknown> = {};
  for (const k of CARRIED_STAMPS) if (was[k] !== undefined && was[k] !== null) carried[k] = was[k];
  // the gallery's stored own photos (scripts/maps-card-photos.mts — placesPhotos + placesPhotosAt) stay counted
  const galleryPhotos = typeof was.placesPhotosAt === "string" && typeof was.placesPhotos === "number" ? was.placesPhotos : 0;
  const placesPhotos = Math.max(lead.photoCount ?? 0, galleryPhotos);
  const websiteImages = lead.assessment?.imageCount ?? 0;
  // Portal photos come from ACCEPTED listings only (the medium band returns
  // none), so counting them here cannot inflate the material of a weak match.
  // DISTINCT across profiles: two hosts of one portal network carry the same files
  // (measured 2026-10-04: 2×59 counted as 118 — see portalPhotos.ts).
  const portalPhotos = portalPhotoCount(lead);
  const totalImages =
    placesPhotos + websiteImages + portalPhotos + (streetView ? 1 : 0);
  return {
    ...carried,
    placesPhotos,
    websiteImages,
    portalPhotos,
    streetView,
    totalImages,
    hasAnyImage: totalImages > 0,
  };
}

export async function enrichMaterial(
  leads: QualifiedLead[],
  apiKey: string,
): Promise<QualifiedLead[]> {
  const streetViewByLead = new Map<QualifiedLead, boolean>();
  const targets = apiKey
    ? leads.filter((l) => l.lat != null && l.lon != null)
    : [];

  let next = 0;
  async function worker(): Promise<void> {
    while (next < targets.length) {
      const lead = targets[next++];
      const sv = await hasStreetView(
        lead.lat as number,
        lead.lon as number,
        apiKey,
      );
      streetViewByLead.set(lead, sv);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, targets.length) }, () =>
      worker(),
    ),
  );

  return leads.map((l) => ({
    ...l,
    material: buildMaterial(l, streetViewByLead.get(l) ?? false),
  }));
}
