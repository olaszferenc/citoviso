// THE MAPS GALLERY GATE OF THE OWNER'S PAGE (ADR-0518 „Jóváhagyó lap: csak lezárt galériával”; coordinator 2026-12-01).
//
// Why: measured on prod 2026-12-01 — of the 43 leads the owner approved or that went out after the signed-in gallery
// reader started (11-30 17:39), the gallery had read NONE: they stood at places 338–4 655 of its queue, so 23 of them
// went to the owner with town pictures only, while the gallery finds ≥5 own photos on ~35 % of the cards it reads.
// The owner: „a Google Photos és a Portal Photos képbeszerzés megy, hogy a wow hatást fokozzuk …? … csak városképes
// cuccok és mintaképek voltak.”
//
// The rule: a lead reaches the owner's page only once its gallery read is SETTLED, and — when the gallery brought enough
// own photos for the own-photo plan — with a plan made AFTER those photos. A lead not settled yet is not dropped: its row
// waits (the gallery's queue serves the page's rows first: chain felderito/galeria_potlas.py). Settled =
//   · the gallery is not this lead's step: not no_site / outdated, a paid Places answer, or nothing to open (no stored
//     Maps id and no pin + town);
//   · the chain stamped the read (material.galleryAt + galleryResult — every outcome: photos, no photo, partner photos
//     only, Street View only, a searched card that is not certainly the lead's, three failed reads;
//     scripts/maps-card-photos.mts), or wrote a gallery answer before the stamp existed;
//   · the gallery is DOWN: its heartbeat (app_setting maps_gallery_heartbeat — written by every chain write AND by every clean
//     chain round, one waiting for the hourly / daily ceiling included: chain galeria_potlas.gallery_healthy) is older than
//     GALLERY_STALE_HOURS — the page opens with the plans it has, and the house is alerted (stallWatch „gallery”).
//     No heartbeat at all = the gallery never ran against this database (a dev box, a scratch DB): no gate.
//
// THE QUOTA FLOOR (coordinator 2026-12-01, the owner's rule „a kiküldés menjen, ne álljon”): measured on the 585 page rows
// of 12-01, the gate alone would have left a few per country for 2–2½ days. The gate never takes a country's page under
// its daily send quota (country.daily_quota) + GALLERY_FILL_MARGIN: a country with fewer settled rows is topped up with
// its best unread rows, in the page's order, marked „galéria még nem futott” (approvalQueue.listPendingApprovals). If the
// gallery brings enough photos before the owner approves one, the re-plan takes its plan back (GALLERY_LATE_SQL). A row
// whose plan predates gallery photos (late) is never a top-up: its new plan is minutes away.

import { sql } from "kysely";

import { LEAD_MIN_OWN_PHOTOS_SQL, LEAD_OWN_PHOTOS_SQL } from "./mockPhotoGate.js";

/** app_setting key: when the gallery last showed it runs — a result written, or a clean round (its updated_at). */
export const GALLERY_HEARTBEAT_KEY = "maps_gallery_heartbeat";
/** No gallery result for this long = the gallery does not run (account stop, ban, the box down): the gate opens. */
export const GALLERY_STALE_HOURS = 6;

/** The page keeps at least the country's daily quota + this share (20 %) of rows, gate or not. */
export const GALLERY_FILL_MARGIN = 0.2;
/** How many page rows a country keeps at least (its daily send quota + GALLERY_FILL_MARGIN, rounded up). */
export function galleryFillTarget(dailyQuota: number): number {
  return Math.ceil(Math.max(0, dailyQuota) * (1 + GALLERY_FILL_MARGIN));
}

/** Every way a gallery read ends (material.galleryResult). */
export const GALLERY_RESULTS = ["kep", "nincs_kep", "csak_partner", "csak_streetview", "nem_azonosithato", "hiba3"] as const;
export type GalleryResult = (typeof GALLERY_RESULTS)[number];

/** The gallery heartbeat is older than GALLERY_STALE_HOURS (false when there is none: never ran here). */
export const GALLERY_DOWN_SQL = sql<boolean>`coalesce((select s.updated_at < now() - make_interval(hours => ${GALLERY_STALE_HOURS})
  from app_setting s where s.key = ${GALLERY_HEARTBEAT_KEY}), false)`;
/** The gallery never wrote to this database (no heartbeat row): the gate is not on. */
export const GALLERY_NEVER_SQL = sql<boolean>`not exists (select 1 from app_setting s where s.key = ${GALLERY_HEARTBEAT_KEY})`;

/** The gallery's answer is stored on the lead (lead_places_cache via maps_gallery). Alias `l` = lead. */
const GALLERY_ANSWER_SQL = sql<boolean>`exists (select 1 from lead_places_cache pc where pc.lead_id = l.id and pc.result->>'via' = 'maps_gallery')`;

/**
 * The gallery's photos came AFTER this plan and give the lead enough own photos for the own-photo plan: the plan says
 * nothing about them — the re-plan step (mockRefresh.replanUnfitQueue) takes it back, the page waits for the new one.
 * Aliases `l` = lead, `a` = mock_artifact.
 */
export const GALLERY_LATE_SQL = sql<boolean>`coalesce(${GALLERY_ANSWER_SQL}
  and jsonb_typeof(l.raw->'material'->'placesPhotosAt') = 'string'
  and (l.raw->'material'->>'placesPhotosAt')::timestamptz > a.generated_at
  and ${LEAD_OWN_PHOTOS_SQL} >= ${LEAD_MIN_OWN_PHOTOS_SQL}, false)`;

/**
 * THE LEAD'S OWN BOOKING / AIRBNB PAGE BROUGHT ITS PHOTOS AFTER THIS PLAN (owner 2026-12-14, ADR-XXXX: „annál erősebb nem
 * is lenne … mint az ott használt képeit raknánk be a tervbe”): a proven page profile (scripts/portal-page-read.mts —
 * key + name + town, high band) with photos, read after the plan, and the plan shows none of that portal's photos. New
 * evidence like the gallery's: the re-plan takes the plan back (mockRefresh GALLERY_REPLAN_SQL — never over the owner's
 * Mehet). A 30-day re-read of a plan that already carries them is not late. Aliases `l` = lead, `a` = mock_artifact.
 */
export const PAGE_PHOTOS_LATE_SQL = sql<boolean>`coalesce(exists (select 1 from jsonb_array_elements(
    case when jsonb_typeof(l.raw->'portalProfiles') = 'array' then l.raw->'portalProfiles' else '[]'::jsonb end) pp
  where pp->>'portal' in ('booking_com', 'airbnb') and pp->>'matchBand' = 'high'
    and jsonb_typeof(pp->'photos') = 'array' and jsonb_array_length(pp->'photos') > 0
    and (pp->>'fetchedAt')::timestamptz > a.generated_at)
  and coalesce((a.inputs->'siteData'->'photos')::text, '') !~ 'bstatic\.com|muscache\.com', false)`;
/** When the lead's page photos were read (the latest proven page profile), as ISO text, or null. Alias `l`. */
export const PAGE_PHOTOS_AT_SQL = sql<string | null>`(select max(pp->>'fetchedAt') from jsonb_array_elements(
    case when jsonb_typeof(l.raw->'portalProfiles') = 'array' then l.raw->'portalProfiles' else '[]'::jsonb end) pp
  where pp->>'portal' in ('booking_com', 'airbnb') and pp->>'matchBand' = 'high')`;

/** The gallery is not this lead's step (it never queues it — chain galeria_potlas.py PLAN_SQL). Alias `l` = lead. */
export const GALLERY_NOT_APPLICABLE_SQL = sql<boolean>`coalesce(l.qualification not in ('no_site', 'outdated')
  or exists (select 1 from lead_places_cache pc where pc.lead_id = l.id and pc.result->>'via' in ('details', 'text_search'))
  or not (coalesce(l.raw->'sourceRefs'->>'magellan', '') ~* '^0x[0-9a-f]+:0x[0-9a-f]+$'
          or (l.lat is not null and l.lng is not null and coalesce(l.raw->>'city', '') <> '')), false)`;

/** The lead's gallery read is over (any result stamped, or a gallery answer written before the stamp). Alias `l`. */
export const GALLERY_READ_SQL = sql<boolean>`coalesce(jsonb_typeof(l.raw->'material'->'galleryAt') = 'string' or ${GALLERY_ANSWER_SQL}, false)`;

/** The owner's page may show this lead's plan `a` (see the header). Aliases `l` = lead, `a` = mock_artifact. Every part is
 *  NULL-safe (a missing material key would make the whole test NULL — neither true nor false — in a count or a NOT). */
export const GALLERY_SETTLED_SQL = sql<boolean>`(${GALLERY_NEVER_SQL} or ${GALLERY_DOWN_SQL} or ${GALLERY_NOT_APPLICABLE_SQL}
  or (${GALLERY_READ_SQL} and not ${GALLERY_LATE_SQL}))`;
