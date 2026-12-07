// WHAT THE OWN SITE LETS — read once for the letting-unit decision (coordinator Terv-kép 12-07, after ADR-0584).
//
// WHY: „Csak egyben kiadó / samo u cijelosti” stood on Apartment Bakarić („Dva apartmana … Oba apartmana” on its own site)
// and Hajós Ház („Két apartman”, „2 APARTMAN”): their names are singular or neutral, the stored portal prose says nothing of
// the units, and the own site was either stored as photos only (attachPhotoLinks keeps no prose) or never read (the photo
// step reads only leads below the photo minimum). The unit rule (engine/sampleFromSource) could not see what the owner
// states on his own page.
//
// WHAT: the chain's timer reads the own site's HOME PAGE once per lead (polite fetcher, robots, the lead's country's
// language — the very fetcher of the photo reader) and stores its unit-bearing text (scraper/unitText.unitTextOf) in
// raw.ownSiteUnits. Only a site that is the lodging's OWN: the url of a stored own-site profile or the lead's stored own
// website (classifyWebsite „has_own”), and in both cases its domain carries the lead's own (non-place) brand word
// (ownSiteUnitIdentity — a town portal, a directory, or the owner's site of several lodgings names other units), it is
// no tourist portal (ownSiteTouristPortal), and it lists no other lodgings (unitText.ownUnitTextOf). The plans that wait (the owner's page, the queue, held in the chain) are read
// first; the render gate's page-text rule (mockRenderGate.wholeOnlySeveralWhy, before the cache) then meets the stored
// plan, and the chain's text step re-renders it with the hints recomputed from the source — the owner's Mehet stays
// (inputs.unitsSwap). No search, no AI, $0.

import { sql } from "kysely";
import { db } from "../db/client.js";
import { leadCountryConfig } from "../country.js";
import { APPROVAL_PENDING_NOTE } from "../outreach/mockQaReview.js";
import { classifyWebsite } from "./qualify.js";
import { deaccent } from "./enrichPresence.js";
import { brandTokens } from "./sources/portalListing.js";
import { hostOf } from "./sources/portals/registry.js";
import { lexList } from "../countryLexicon.js";
import { getRegion, loadRegions } from "./regions.js";
import { fetchPortalPage } from "./sources/portals/politeness.js";
import type { PortalProfile, QualifiedLead } from "./types.js";
import { UNIT_STEM, ownUnitTextOf, unitTextOf } from "./unitText.js";

/** Sites read per firing at most (one page each, polite per host). */
export const OWN_SITE_UNIT_READS_PER_FIRING = 20;

/** The url whose unit text the lead still lacks: its own-site profile's (identity proven), else its stored own website
 *  (`proven: false` — the page must prove itself: ownSiteUnitIdentity); null = nothing to read. */
export function ownSiteUnitTarget(raw: Pick<QualifiedLead, "website" | "ownSiteUnits"> & { readonly portalProfiles?: readonly Pick<PortalProfile, "portal" | "url" | "unitText">[] }): { url: string; proven: boolean } | null {
  if (raw.ownSiteUnits) return null;
  const own = (raw.portalProfiles ?? []).filter((p) => p.portal === "own_site");
  if (own.some((p) => p.unitText !== undefined)) return null;
  if (own[0]?.url) return { url: own[0].url, proven: true };
  const w = raw.website?.trim();
  return w && classifyWebsite(w) === "has_own" ? { url: w, proven: false } : null;
}
export const ownSiteUnitUrl = (raw: Parameters<typeof ownSiteUnitTarget>[0]): string | null => ownSiteUnitTarget(raw)?.url ?? null;

/**
 * THE SITE MUST BE THIS LODGING'S OWN, NOT ITS OWNER'S UMBRELLA (blind runs 12-07): a „website” was a town portal
 * (cegledinfo.hu), a directory (tripingguide.com, mljet.hr) — and, under a proven own-site profile too, the owner's site of
 * several lodgings where the lead is ONE house or flat: korospartielmenyek.hu („három vendégházunk” — Napocska Nyaraló),
 * apartments-budapest.hu/bumblebee („Apartmanjaink” — BumbleBEE Apartment), cserkeapartman.hu (Semiramis · Cserke Napfény ·
 * Cserke apartmanház — „Cserke” is the town Cserkeszőlő). Their plural states the umbrella's lodgings, not the lead's units.
 * So the domain must carry a brand word of the lead's name (brandTokens, ≥ 4 letters) that is no place word: not the
 * lead's town nor a word its town begins with. A phone on the page proves nothing here (the umbrella prints the same).
 * Pure.
 */
export function ownSiteUnitIdentity(lead: Pick<QualifiedLead, "name" | "country" | "city">, finalUrl: string): boolean {
  const compact = (t: string): string => deaccent(t.toLowerCase()).replace(/[^a-z0-9]/g, "");
  const host = compact(hostOf(finalUrl) ?? "");
  let path = "";
  try {
    path = compact(decodeURIComponent(new URL(finalUrl).pathname));
  } catch {
    path = "";
  }
  const town = deaccent((lead.city ?? "").toLowerCase()).split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  const isPlace = (t: string): boolean => town.some((w) => w === t || w.startsWith(t) || t.startsWith(w));
  const brands = brandTokens(lead.name, lead.country)
    .map(compact)
    .filter((t) => t.length >= 4 && !isPlace(t) && !UNIT_STEM.test(t) && !GENERIC_NAME_WORD.test(t));
  // a lodging's page UNDER another site's name (the path carries the lead's brand, the domain does not) is one unit of an
  // umbrella or a directory (apartments-budapest.hu/bumblebee, yourcroatiaholiday.com/en/lucijana — blind run 12-07)
  if (brands.some((t) => path.includes(t) && !host.includes(t))) return false;
  // a booking network's mirror puts the lodging's name in a SUBDOMAIN of its own (apartment-venera-blace.hotelmix.ro,
  // apartmani-jovic-2-mali-losinj.ohotel.hr, nautica-apartments.split-dalmatia-hotels.com — blind runs 12-07): the brand
  // must stand in the registrable name, unless that is a site builder's (webnode, hupont, weebly …), whose subdomain is the
  // owner's own site
  const labels = (hostOf(finalUrl) ?? "").toLowerCase().replace(/^www\./, "").split(".");
  const registrable = compact(labels.slice(-2, -1).join(""));
  if (labels.length > 2 && MIRROR_NETWORK.test(registrable) && !brands.some((t) => registrable.includes(t))) return false;
  return brands.some((t) => host.includes(t));
}

/** A registrable domain that names a booking / lodging network (its subdomains are its listings, not the owners' sites). */
const MIRROR_NETWORK = /hotel|booking|accommodation|smjestaj|szallas|szallod|apartman|apartment|rooms|stay|travel|holiday|turist|tourist|cro-?hr/;

/** Words of a lodging's name that name no one lodging (brandTokens keeps them): „Spa Residence romantic House with jakuzzi -
 *  Three-Bedroom Apartment” is no brand any directory domain could not carry. */
const GENERIC_NAME_WORD =
  /^(?:with|the|and|three|four|five|two|one|bedroom|bedrooms|home|homes|house|residence|romantic|jakuzzi|jacuzzi|holiday|holidays|luxury|premium|deluxe|garden|view|city|central|centar|center|centre|family|wellness|spa|nature|natura|beach|private|stay|rent|rental|budapest|balaton|adriatic|croatia|hungary)$/;

/** A destination / tourist portal's page (lexicon touristPortalPatterns, host + path — the photo reader's own test): it
 *  lists the town's lodgings (blind run 12-07: kastela-info.hr, visitvrlika.com), its units are no lead's. Pure. */
export function ownSiteTouristPortal(iso: string | null, url: string, finalUrl: string): boolean {
  const re = lexList(iso, "touristPortalPatterns");
  return [url, finalUrl].some((u) => {
    let hp = u;
    try {
      const x = new URL(u);
      hp = x.hostname + x.pathname;
    } catch {
      /* the raw string */
    }
    return re.some((p) => new RegExp(p, "i").test(deaccent(hp.toLowerCase())));
  });
}

/** The leads with a waiting plan whose own site was not read for its units yet — the owner's page and the queue first. */
export async function ownSiteUnitCandidates(limit: number): Promise<{ id: string; raw: QualifiedLead }[]> {
  const r = await sql<{ id: string; raw: QualifiedLead }>`
    select l.id, l.raw
      from lead l
      join outreach_dispatch d on d.lead_id = l.id
     where d.status in ('held', 'queued')
       and l.raw->'ownSiteUnits' is null
       and (btrim(coalesce(l.raw->>'website', '')) <> ''
            or exists (select 1 from jsonb_array_elements(coalesce(l.raw->'portalProfiles', '[]'::jsonb)) p where p->>'portal' = 'own_site'))
       and not exists (select 1 from prospect p where p.lead_id = l.id
                        and (p.sent_at is not null or p.email_sent_at is not null or p.sms_sent_at is not null or p.mms_sent_at is not null))
     order by (d.status = 'queued' or d.note = ${APPROVAL_PENDING_NOTE}) desc, d.queued_at desc nulls last
     limit ${limit * 4}`.execute(db);
  return r.rows.filter((x) => ownSiteUnitTarget(x.raw) !== null).slice(0, limit);
}

async function markUnits(leadId: string, mark: NonNullable<QualifiedLead["ownSiteUnits"]>): Promise<void> {
  await db
    .updateTable("lead as l")
    .set({ raw: sql`jsonb_set(coalesce(l.raw, '{}'::jsonb), '{ownSiteUnits}', ${JSON.stringify(mark)}::jsonb)` as never })
    .where("l.id", "=", leadId)
    .execute();
}

export interface OwnSiteUnitStepResult {
  readonly read: number;
  /** Sites whose page names a unit (text stored). */
  readonly withText: number;
  readonly skipped: number;
}

/** One firing: read the own site's home page of up to `limit` leads within `budgetMs`, store its unit text. */
export async function ownSiteUnitStep(budgetMs: number, limit = OWN_SITE_UNIT_READS_PER_FIRING): Promise<OwnSiteUnitStepResult> {
  const started = Date.now();
  let read = 0;
  let withText = 0;
  let skipped = 0;
  await loadRegions(true);
  for (const c of await ownSiteUnitCandidates(limit)) {
    if (Date.now() - started > budgetMs) break;
    const { url } = ownSiteUnitTarget(c.raw)!;
    const at = new Date().toISOString();
    read++;
    // the lead's country, else its region's (an unknown region does not stop a lead that names its country)
    let region: ReturnType<typeof getRegion> | null = null;
    try {
      region = getRegion(c.raw.region);
    } catch {
      region = null;
    }
    const loc = leadCountryConfig(c.raw, region);
    if (!loc) {
      skipped++;
      await markUnits(c.id, { at, url, skipped: "a lead országa / régiója nincs a rétegben" });
      continue;
    }
    let { page, reason } = await fetchPortalPage(url, { locale: loc }).catch((e: Error) => ({ page: undefined, reason: e.message }));
    // a site built by JavaScript ships an empty shell: render it once (local headless Chromium — the photo reader's rule)
    if (page && unitTextOf(page.html) === "" && page.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").length < 400) {
      const rendered = await fetchPortalPage(url, { render: true, locale: loc }).catch(() => ({ page: undefined }));
      if (rendered.page) page = rendered.page;
    }
    if (!page) {
      skipped++;
      await markUnits(c.id, { at, url, skipped: (reason ?? "az oldal nem olvasható").slice(0, 200) });
      continue;
    }
    if (ownSiteTouristPortal(loc.iso2, url, page.finalUrl ?? url)) {
      skipped++;
      await markUnits(c.id, { at, url, skipped: "turisztikai / úti-portál alakú oldal — más szállásokat is sorol" });
      continue;
    }
    if (!ownSiteUnitIdentity(c.raw, page.finalUrl ?? url)) {
      skipped++;
      await markUnits(c.id, { at, url, skipped: "a domain nem viseli a szállás saját nevét — gyűjtő- vagy több szállásos oldal, a többese nem a leadé" });
      continue;
    }
    const text = ownUnitTextOf(page.html, c.raw.name);
    if (text) withText++;
    await markUnits(c.id, { at, url: page.finalUrl ?? url, text });
  }
  return { read, withText, skipped };
}
