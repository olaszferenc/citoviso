// lead → SiteData mapping (ADR-0016). The pure, deterministic bridge from a scraped
// QualifiedLead (the scraper's output) to the engine's SiteData (the renderer's input).
//
// Structured facts (name, contact) come straight off the lead — never invented. The
// AI-written copy (tagline/intro/highlights) is passed in as an optional brief; without
// one, the fallbacks are FACT-SAFE (empty / region-only), honouring §B.17 (never fabricate
// a hard fact). Photos are passed in — their URLs live in the generation pipeline, not on
// the lead. This function makes NO network/AI/DB call: it is a plain transform, so the same
// inputs always yield the same SiteData — a precondition of the mock=live guarantee.

import { tidyMixedScriptAddress } from "../text/addressScript.js";
import { guestVisibleContact } from "../scraper/contactLedger.js";
import type { Industry, QualifiedLead } from "../scraper/types.js";
import { isNonCaption, neutralAlt } from "./photoCaption.js";
import { onePhoneIn } from "../text/phoneCountry.js";
import { countryConfigSync } from "../country.js";
import type { Photo, SiteData } from "./recipe.js";

/** ADR-0041: Schema.org business @type per industry. The industry is a PARAMETER (not baked-in
 *  code) — a new vertical adds a row here, nothing else changes in the SEO head. */
const SCHEMA_TYPE_BY_INDUSTRY: Record<Industry, string> = {
  accommodation: "LodgingBusiness",
};

/** AI-written copy for the property. A decoupled subset of the generator's brief so the
 *  engine does not depend on the old generation pipeline. */
export interface SiteCopy {
  readonly tagline: string;
  readonly intro: string;
  readonly highlights: readonly string[];
}

export interface LeadToSiteDataOptions {
  /** AI-written copy (from the brief generator). Omitted → fact-safe fallbacks. */
  readonly copy?: SiteCopy | null;
  /** Photo URLs for the gallery (from the generation pipeline; not stored on the lead). */
  readonly photos?: readonly Photo[];
  /** Region tagline used as an honest fallback hero subtitle when there is no AI copy. */
  readonly regionTagline?: string;
}

function clean(s: string | undefined | null): string {
  return (s ?? "").trim();
}

/** A collected photo before it becomes a renderable `Photo` — url + the rights class it
 *  was gathered under. Structurally the generator's GatedPhoto, restated here so this
 *  pure module keeps no dependency on the generation pipeline. */
export interface CollectedPhoto {
  readonly url: string;
  readonly provenance?: Photo["provenance"];
  readonly caption?: string;
  /** §A.2 — foreign ownership watermark, set from the purchased vision verdict. */
  readonly watermarked?: boolean;
  /** What the photo shows — the same purchased verdict (heroPick.ts), see Photo.subject. */
  readonly subject?: string;
  /** Perceptual fingerprint, see Photo.dhash. */
  readonly dhash?: string;
  /** The verdict names a bedroom (heroPick.isBedroomVerdict), see Photo.bedroom. */
  readonly bedroom?: boolean;
}

/**
 * Collected photos → renderable `Photo[]`, PRESERVING each photo's own rights class.
 *
 * Extracted as its own function for one reason: the engine path used to map the whole
 * set with a single `provenance: "places"` literal, which silently lied to the §A live
 * photo policy about every portal image. A blanket stamp typechecks perfectly — only a
 * test on this seam can catch it, so the seam has to exist. See scripts/portal-photo-check.mts.
 */
export function toSitePhotos(photos: readonly CollectedPhoto[], leadName: string): Photo[] {
  return photos.map((p, i) => ({
    url: p.url,
    // The caption the SOURCE published beats a generated placeholder (§B.17: real text).
    // A file name („kep_128.jpg”) is not a caption — the neutral alt then (Dobos, 2026-10-26).
    alt: p.caption?.trim() && !isNonCaption(p.caption, p.url) ? p.caption.trim() : neutralAlt(leadName, i),
    ...(p.provenance ? { provenance: p.provenance } : {}),
    // §A.2: the live gate's ONLY unconditional exclusion. Dropping it here would make
    // `photoPolicy.isLiveSafePhoto` unreachable again — the exact dead-code state this
    // whole change exists to end. Only ever set, never cleared (same shape as provenance).
    ...(p.watermarked ? { watermarked: true } : {}),
    // The vision subject rides along for the walk-through template's photo walk (ADR-0304).
    ...(p.subject ? { subject: p.subject } : {}),
    // The room cards' bedroom flag rides with the subject (Abi-Lo 9a5834c9, 2026-10-27: dropped
    // HERE, every mock generated after 1ef70a4c fell back to „any inside photo” — a dining room).
    ...(p.bedroom !== undefined ? { bedroom: p.bedroom } : {}),
    // The fingerprint lets a template tell a republished copy from another photo (gate-opening).
    ...(p.dhash ? { dhash: p.dhash } : {}),
  }));
}

export function leadToSiteData(
  lead: QualifiedLead,
  opts: LeadToSiteDataOptions = {},
): SiteData {
  const copy = opts.copy ?? null;

  // Contact — structured facts off the lead; only include what actually exists.
  const contact: { email?: string; phone?: string; address?: string } = {};
  // A value the contact ledger REJECTED is not this business's contact (a mayor's or a
  // tourinform address measured on prod) — never printed to guests. See guestVisibleContact.
  if (clean(lead.email) && guestVisibleContact(lead.contacts, "email", clean(lead.email)))
    contact.email = clean(lead.email);
  if (clean(lead.phone) && guestVisibleContact(lead.contacts, "phone", clean(lead.phone)))
    contact.phone = onePhoneIn(clean(lead.phone), countryConfigSync(clean(lead.country)));
  // GR 2. dev-próba (12-13): a Latin repeat of the native-script address is dropped (addressScript.ts)
  if (clean(lead.address)) contact.address = tidyMixedScriptAddress(clean(lead.address));

  // ADR-0041 locality facets (ADR-0038/0040 fills them on the lead) — NAP fields for the
  // JSON-LD PostalAddress + the localized <title>. Only real values, never fabricated.
  const place: { city?: string; country?: string } = {};
  if (clean(lead.city)) place.city = clean(lead.city);
  if (clean(lead.country)) place.country = clean(lead.country);

  return {
    name: clean(lead.name),
    // Copy from the brief when present; fact-safe fallbacks otherwise (no invented facts).
    tagline: copy ? clean(copy.tagline) : clean(opts.regionTagline),
    intro: copy ? clean(copy.intro) : "",
    highlights: copy ? copy.highlights.map(clean).filter(Boolean) : [],
    photos: (opts.photos ?? []).filter((p) => clean(p.url)),
    contact,
    ...(place.city || place.country ? { place } : {}),
    businessType: SCHEMA_TYPE_BY_INDUSTRY[lead.industry],
  };
}
