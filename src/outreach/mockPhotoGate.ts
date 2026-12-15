// The own-photo gate of the cold letter, shared by the dispatcher (claim) and the send itself.
//
// Owner 2026-11-23: only leads with many own photos go out. 2026-11-24: the owner's check letter for
// Zsejka Apartman (60 portal photos) showed the town church three times — the mock had been rendered
// without the lodging's photos (town photo hero), and the dispatcher counted the LEAD's photos, not
// the MOCK's. 81 of the 88 queued ≥5-photo leads were in that state. The mailed mock is what counts.
//
// „Országok / Árazás” 4. fázis (0155): the threshold and the <N branch are the LEAD's COUNTRY ROW's
// (country.dispatch_min_own_photos, country.dispatch_photo_mode) — the code's 5 and the global
// switch were written into every row by the migration and are not read.
import { sql } from "kysely";
import { db } from "../db/client.js";
import { DISPATCH_DEFAULTS } from "../country.js";
import { LEAD_COUNTRY_SQL } from "../db/leadCountrySql.js";
import { TOWN_PICK_THRESHOLD, TOWN_PICK_VERSION } from "../media/townPick.js";
import { FREEMAIL } from "../scraper/contactLedger.js";
import { RESERVED_TEST_DOMAIN_SOURCE } from "../scraper/foreignMailbox.js";

/** The fallback minimum for a lead without a country row (such a lead is never sent — fail closed elsewhere). */
export const DEFAULT_MIN_OWN_PHOTOS = DISPATCH_DEFAULTS.minOwnPhotos;

/** The lead's country row's minimum own photos (alias `l` = lead). */
export const LEAD_MIN_OWN_PHOTOS_SQL = sql<number>`coalesce(
  (select c.dispatch_min_own_photos from country c where c.iso2 = ${LEAD_COUNTRY_SQL}), ${DEFAULT_MIN_OWN_PHOTOS})`;

/** The lead's country row lets the <N branch go with the town pick (dispatch_photo_mode = 'own_town'; alias `l`). */
export const LEAD_TOWN_MODE_SQL = sql<boolean>`exists (
  select 1 from country c where c.iso2 = ${LEAD_COUNTRY_SQL} and c.dispatch_photo_mode = 'own_town')`;

/** The lead's own-photo count — the photos the GENERATOR can put on the page: Places + the stored listings
 *  (portal profiles, the lodging's own site read into one included — attachPhotoLinks, provenance „website”).
 *  Same sum as the console's lead stock (leadStock.ts). Table alias `l` = lead.
 *  ⛔ NOT `material.websiteImages` (HR approval chain, 2026-11-27): that is the image count the site ASSESSMENT
 *  saw on the lodging's page, never a photo the generator receives. Measured on prod: 17 of the 72 waiting HR
 *  rows (and 8 HU) counted „≥5 own photos” only through it — the main plan skipped the town picture, the mock
 *  came out photo-less (wordmark, no second plan) and no rule could ever let it reach the owner's page. */
/** The STORED count: what the scraper counted (Places + the listings). Table alias `l` = lead. */
export const LEAD_STORED_PHOTOS_SQL = sql<number>`(
  case when jsonb_typeof(l.raw->'material'->'placesPhotos') = 'number' then (l.raw->'material'->>'placesPhotos')::int else 0 end
  + case when jsonb_typeof(l.raw->'material'->'portalPhotos') = 'number' then (l.raw->'material'->>'portalPhotos')::int else 0 end)`;
/**
 * …and the MEASURED one wins while the stored set is the one it was measured on (HR approval chain, 2026-11-27,
 * coordinator: „a fo-cand / láncszámlálót igazítsd a generátor tényleges képhalmazához”). Measured on the 22 leads set
 * aside with „TARTVA (képkapu)”: 100 stored photos, 96 alive, the generator's curation (curateMockPhotos: off-page
 * subject, person / WC detail, near-duplicate) kept 57 — and the stored count itself was often higher than the photos
 * the listing holds (9 counted, 5 stored). The generator writes what it put on the page (`material.usablePhotos`,
 * generateEngine; the re-plan step reads it back off a current mock) with the stored count it measured; a lead whose
 * photos changed since (a new listing read, a re-scrape) counts by the stored number again until the next plan.
 */
export const LEAD_OWN_PHOTOS_SQL = sql<number>`(case
  when jsonb_typeof(l.raw->'material'->'usablePhotos'->'n') = 'number'
   and jsonb_typeof(l.raw->'material'->'usablePhotos'->'stored') = 'number'
   and (l.raw->'material'->'usablePhotos'->>'stored')::int = ${LEAD_STORED_PHOTOS_SQL}
  then (l.raw->'material'->'usablePhotos'->>'n')::int
  else ${LEAD_STORED_PHOTOS_SQL} end)`;

/** Record the measured own-photo count on the lead (`material.usablePhotos`: n, the stored count it was measured on, when). */
export async function recordUsablePhotos(leadId: string, n: number): Promise<void> {
  await db
    .updateTable("lead as l")
    .set({
      raw: sql`jsonb_set(coalesce(l.raw, '{}'::jsonb), '{material}', coalesce(l.raw->'material', '{}'::jsonb)
        || jsonb_build_object('usablePhotos', jsonb_build_object('n', ${n}::int, 'stored', ${LEAD_STORED_PHOTOS_SQL}, 'at', now()::text)))` as never,
    })
    .where("l.id", "=", leadId)
    .execute();
}

/**
 * THE TOWN HERO AS THE LAST WAY (HR tölcsér, coordinator cit9b4690e3, 2026-11-29): the render gate's retry
 * (chainSupply.retryFailedPlan, step „town”) opens a page with the town's judged picture when none of the lodging's
 * own photos passes as a hero (measured: 9 HR Parallax plans failed „nem való nyitóképnek” after two re-allotments on
 * leads with 8–21 own photos). The lodging's own photos stay on the page — only the opening picture is the town's,
 * marked on the town photo (`townPhoto.fallback`). Not the Zsejka case (11-24: a page WITHOUT the lodging's photos).
 */
export const TOWN_HERO_FALLBACK = "own-hero";

/** The mock itself holds at least the country's minimum of the lodging's photos and no town
 *  photo hero — or a town hero over those own photos (current picker stamp, the country's town switch open).
 *  Table aliases `a` = mock_artifact, `l` = its lead.
 *  The own photos are ON the page, so this is never the Zsejka case (11-24: a page WITHOUT the lodging's photos). A town
 *  hero over ≥ min own photos comes from two ways only, both „the own photos failed as the opening picture”: the retry's
 *  town step (TOWN_HERO_FALLBACK) and the opening bar (owner 11-30, Galagonya — generateEngine / refreshMock), which until
 *  12-02 left no mark. Measured on prod 12-02: 26 of the 356 rows waiting for the owner's page (18 HR, 8 HU) held here by
 *  the missing mark alone, and the re-plan step re-planned such leads the own way into the same town hero again.
 *  Both ways now mark the picture; the mark is no longer required (ADR-0546). */
export const MOCK_OWN_PHOTOS_OK_SQL = sql<boolean>`(
  jsonb_typeof(a.inputs->'siteData'->'photos') = 'array'
  and jsonb_array_length(a.inputs->'siteData'->'photos') >= ${LEAD_MIN_OWN_PHOTOS_SQL}
  and (a.inputs->'siteData'->'townPhoto' is null
       or (a.inputs->'siteData'->'townPhoto'->'pick'->>'version' = ${String(TOWN_PICK_VERSION)}
           and a.inputs->'siteData'->'townPhoto'->'pick'->>'threshold' = ${TOWN_PICK_THRESHOLD}
           and ${LEAD_TOWN_MODE_SQL})))`;

/** 2026-11-24 (owner: the Zsejka mock was „full plain”, every module thrown in, nothing of the mock
 *  type used): every queued mock was rendered 11-06…11-17, before the generator fix went live
 *  (prod/20261123-2242, 03643a66, 2026-11-23 21:42 UTC). A cold letter carries only a mock made by
 *  the fixed generator; an older one waits for its regeneration. Table alias `a` = mock_artifact. */
export const MOCK_MIN_GENERATED_AT = "2026-11-23T21:42:31Z";
/** 2026-11-25 (owner: „Nyitókép javítás nélkül nem mehet ki semmi”): the hero fix + photo allow-list went
 *  live at prod/20261125-1427 (ec4b566c, 2026-11-25 13:27 UTC). A mock made before it goes out only after
 *  the re-render with that code (scripts/rerender-terhatas.mts, stamp MOCK_HEROFIX_STAMP or later). */
/** 2026-11-25 evening (the quality colleague failed all of the first ten): the band rule, the rating
 *  floor, the date-stamp filter and the desktop word-break check join the same bar — the hero-fix-only
 *  re-render (stamp „2026-11-25-herofix-live”) no longer counts; „2026-11-25-qafix” sorts after it. */
// 11-27 (blind sample 0/20): the qafix7 rules are applied at RENDER time, but a mock generated after the old
// LIVE_AT counted as current and was never refreshed — the rules reached no waiting mock. LIVE_AT = the qafix7
// deploy (prod/20261126-2318); every older file is refreshed by the pipeline.
export const MOCK_HEROFIX_LIVE_AT = "2026-11-26T22:18:00Z"; // set after the deploy on purpose: a new-code mock made before it is simply refreshed (mockRefresh.ts)
// 11-26 noon: qafix4 rode through three deploys (221d9a78 → 8fe218b5 → 790faa8a), so a plan rendered with the
// first kept counting as current (BaBo: the repeat, the empty ring, the corridor card). qafix5 re-renders those —
// but a qafix4 plan the quality colleague already PASSED stays current (its file is what was reviewed; the
// approval chain still binds the pass to the file's mtime), so a ready offer does not drop off the owner's page.
// 11-26 night (ADR-0496, the rule bundle): own accent from the photos, neutral gallery heading on a town page, no
// 1–3-card sample facilities block, no repeated line, month-name date stamps, one portal photo in two crops =
// one picture → qafix7 re-renders the waiting stock (the refresh step covers the town-page mocks too since this stamp).
// 11-27 (slotfit1, one predicate per slot): the generator and the render gate judge every photo slot with the same
// photoKind function. Since this stamp a FRESH mock carries it too (generateEngine inputs.terhatasAt), so the
// stamp alone decides — a mock made after MOCK_HEROFIX_LIVE_AT by the older code is refreshed like any other.
// 11-27 morning (owner, approval page: „Egy pillantásra” still there, an own-accent-less parallax): headings1 = the
// section titles („Amit kínálunk” / „Felszereltség”), no lone service tile — AND the old exception goes: a plan the
// quality colleague once PASSED no longer stays current on an older stamp (ADR-0495: the colleague is no gate, and the
// exception kept every later rule — own accent, slotfit1 — out of those files). Current = the stamp, nothing else.
// 11-27 (ADR-0500 ⑦⑨, supply1): every text on a band reads ≥ 4.5:1 (palette.bandTokens: the Parallax's bottom bar,
// dock, menu bar, reviews and footer were light-on-light on a dark skin), the button text on the accent, the „Minta”
// label, and two sections never one heading (render.withUniqueSectionHeadings) — the waiting stock is re-rendered.
// 11-27 afternoon (ADR-0503 ⑩–⑬, supply2): the corner date-stamp pass, a band caption is a sentence, a room opens the page
// only when nothing outside can, the facilities module is always filled — the waiting stock is re-rendered with them.
// 11-27 evening (ADR-0505 ⑱ ⑳ ㉑ ㉒, supply3): rooms block always filled (stock bedrooms), the title box never narrower than
// its longest word, the neutral gallery title below 3 own
// photos, a hero with painted labels steps aside — the waiting stock is re-rendered with them.
// 11-29 (2026-11-29-textoff1): lettering on a photo — painted labels or a name graphic — is off EVERY slot (photoKind.photoTextOff),
// not only the hero: the not-yet-passed waiting stock is re-rendered with it (a passed plan stays, see below).
export const MOCK_HEROFIX_STAMP = "2026-11-29-textoff1";
// …or (owner 2026-11-27 evening, „minket csak egy dolog zavar, az a vevő”) a plan that already PASSED the render gate
// (version ≥ 15, mockRenderGate.MIN_ACCEPTED_PASS_VERSION): a later stamp no longer re-renders a ready offer.
// …EXCEPT a plan whose hero stands still on a moving-hero template (11-29, owner: the approval page's covers did not move —
// the depth arm read photos[0], 257 town-picture plans got 'skip:no-photo'): the owner's rule (11-26) is a moving cover,
// so a skipped depth arm is no ready offer — it is refreshed with the fixed arm (depthArm.renderedHeroUrl) and re-gated.
// 12-04: 'skip:smear' — the cover melts under the motion (media/depthSmear): the plan goes to the next picture.
export const STILL_HERO_ARMS: readonly string[] = ["skip:no-photo", "skip:paid", "skip:small", "skip:fetch", "skip:compute", "skip:no-model", "skip:smear"];
// …and a plan with a DEAD photo (inputs.deadPhotos, mockRefresh.markDeadPhotoPlans — 11-29, Bodzavirág's 6 empty gallery
// frames) is never current: the refresher re-renders it without them. Nor a plan whose own opening photo is below the
// opening bar (inputs.weakOwnHero, mockRefresh.markWeakHeroPlans — owner 11-30, Galagonya): re-rendered with the ladder.
// Nor a plan whose town or base hero is bare rock / a mountain face over a town strip (inputs.barrenHero,
// mockRefresh.markBarrenHeroPlans — brief hero-kopar-szikla-vis, 12-01, Vis and Makarska): re-rendered with the ladder.
/**
 * THE OWNER'S MEHET STANDS (coordinator 12-03, after 93c00a4b): a plan the owner approved on his page is judged by his
 * own eye — the machine does not re-judge it afterwards for taste (weak / barren hero, a stale town pick, a stamp or
 * generator version). Only a BROKEN picture (inputs.deadPhotos) re-renders it. Measured on prod 12-03 04:35: in 6 hours
 * 48 approved plans were re-rendered by the refresh for such marks, their approval went stale and 61 rows went back to
 * the page. Such a plan counts as current; the refresh and the retry paths leave it alone. Alias `a` = mock_artifact.
 */
/**
 * …only a LIVE approval counts (coordinator 12-03, found by cit36a0a5b8): the stamp stays on a plan after a re-render, stale.
 * Live = the stamp's file mtime is the plan's current file mtime as the database knows it: inputs.fileMtime (refreshMock
 * writes it with every re-render since 12-03), else the render gate's verdict mtime (the page shows a plan only with a
 * verdict on its current file, so a plan untouched since the owner's yes carries his mtime there). A stale-stamped plan is
 * a plan going back to the owner: every taste rule runs on it as on any other. `t` = the mock_artifact alias.
 */
export const ownerApprovalLiveOf = (t: string) => sql<boolean>`((${sql.raw(t)}.inputs->'ownerApproval'->>'mtime') is not null
  and (${sql.raw(t)}.inputs->'ownerApproval'->>'mtime')::numeric
    = coalesce(${sql.raw(t)}.inputs->>'fileMtime', ${sql.raw(t)}.inputs->'renderGate'->>'mtime')::numeric)`;

export const MOCK_OWNER_KEPT_SQL = sql<boolean>`(${ownerApprovalLiveOf("a")}
  and not (coalesce(a.inputs, '{}'::jsonb) ? 'deadPhotos'))`;

/**
 * THE ROOMS RULE (owner 12-03, „fürdőszoba foglalható????? NEM MÁR!!!! … legyen rá szabály és újra sorba”): a plan with no
 * real room list (inputs.siteData.rooms empty — its rooms are the mock's samples) rendered before the rule
 * (templateKit.spaceRooms: spaces shown, the whole place the one unit) is re-rendered by the refresh (refreshMock writes
 * inputs.roomsRuleAt; a fresh plan carries it from generateEngine). NOT part of MOCK_CURRENT_GENERATOR_SQL on purpose
 * (coordinator 12-03): a plan still on the owner's page stays there with its old file until the chain gets to it; the
 * owner's live Mehet stands (ADR-0549). `MOCK_ROOMS_STALE_SQL` (alias `a`) = due for the rooms re-render.
 */
// 12-03 afternoon (owner, the TELI-DEMÓ: „hú bazmeg, itt mindent be lehet állítani”): every unit's details window full —
// ≥ 4 pictures, a description, equipment (templateKit.fullUnitRooms) — on EVERY plan, real room list or not: the stamp
// moves, the room-less condition goes.
export const MOCK_ROOMS_RULE_STAMP = "2026-12-03-teli1";
export const MOCK_ROOMS_STALE_SQL = sql<boolean>`(coalesce(a.inputs->>'roomsRuleAt', '') < ${MOCK_ROOMS_RULE_STAMP}
  and not ${MOCK_OWNER_KEPT_SQL})`;
/**
 * THE PROGRAMS RULE (coordinator 12-06, ADR-0575 — src/events/leadPrograms.ts): a plan rendered before it promised dated,
 * sourced events above program TYPES, and never showed the gathered events around the lead. Due plans are re-rendered by
 * the refresh (refreshMock writes inputs.programsRuleAt; a fresh plan carries it from generateEngine) — INCLUDING the
 * plans on the owner's page, those first (coordinator 12-06: „a lapon és a sorban álló érintett terveket maga rendereli
 * újra, a lapon állókkal kezdve”). The owner's live Mehet stands (ADR-0549). Alias `a`.
 */
export const MOCK_PROGRAMS_RULE_STAMP = "2026-12-06-programs1";
export const MOCK_PROGRAMS_STALE_SQL = sql<boolean>`(coalesce(a.inputs->>'programsRuleAt', '') < ${MOCK_PROGRAMS_RULE_STAMP}
  and not ${MOCK_OWNER_KEPT_SQL})`;
/**
 * THE SECTION-ORDER RULE (owner 12-11, src/engine/sectionOrder.ts): ~78 % of the visitors left at the map, and the booking
 * section sat after the map and the contact. A plan rendered before it has the booking last; due plans are re-rendered by
 * the refresh (refreshMock writes inputs.orderRuleAt; a fresh plan carries it from generateEngine) — the plans on the
 * owner's page too, those first, like the programs rule („Minden új és újrarenderelt tervre”). The owner's live Mehet
 * stands (ADR-0549). Alias `a`.
 */
export const MOCK_ORDER_RULE_STAMP = "2026-12-12-order2";
export const MOCK_ORDER_STALE_SQL = sql<boolean>`(coalesce(a.inputs->>'orderRuleAt', '') < ${MOCK_ORDER_RULE_STAMP}
  and not ${MOCK_OWNER_KEPT_SQL})`;
/**
 * THE RATING-LINK RULE (owner 12-10, engine/render.ts): a Google rating the scout stored without its link rendered no
 * „open the reviews” button; the renderer now links the Maps place card. Only the plans that carry such a rating are due
 * (no stored url, Google's scale); re-rendered by the refresh like the order rule — the owner's page first, the owner's
 * live Mehet stands (ADR-0549). Alias `a`.
 */
export const MOCK_RATING_LINK_RULE_STAMP = "2026-12-12-ratinglink1";
export const MOCK_RATING_LINK_STALE_SQL = sql<boolean>`(coalesce(a.inputs->>'ratingLinkRuleAt', '') < ${MOCK_RATING_LINK_RULE_STAMP}
  and a.inputs->'siteData'->'rating' is not null and coalesce(a.inputs->'siteData'->'rating'->>'url', '') = ''
  and a.inputs->'siteData'->'rating'->'scale' is null and a.inputs->'siteData'->'googleRating' is null
  and not ${MOCK_OWNER_KEPT_SQL})`;
/**
 * THE BOOKING SCORE (owner 12-12, design-refs/console/booking-ertekeles, variant C): a plan is due when the lead got a
 * Booking reading after the plan was rendered (raw.bookingRating.at > inputs.bookingRatingAt) and either the reading
 * carries a score or the plan shows one (a score to add, change or drop). Re-rendered by the refresh like the rating-link
 * rule — the owner's page first, the owner's live Mehet stands (ADR-0549). Alias `a`; the lead is read by its id, so the
 * second-plan query (no lead join) uses it too.
 */
export const MOCK_BOOKING_RATING_STALE_SQL = sql<boolean>`(((coalesce((select lb.raw->'bookingRating'->>'at' from lead lb where lb.id = a.lead_id), '')
    > coalesce(a.inputs->>'bookingRatingAt', '')
  and ((select lb.raw->'bookingRating'->>'value' from lead lb where lb.id = a.lead_id) is not null
    or a.inputs->'siteData'->'bookingRating' is not null))
  -- the Airbnb score (owner 12-14, variant B; ADR-0610) is due the same way
  or (coalesce((select lb.raw->'airbnbRating'->>'at' from lead lb where lb.id = a.lead_id), '')
    > coalesce(a.inputs->>'airbnbRatingAt', '')
  and ((select lb.raw->'airbnbRating'->>'value' from lead lb where lb.id = a.lead_id) is not null
    or a.inputs->'siteData'->'airbnbRating' is not null)))
  and not ${MOCK_OWNER_KEPT_SQL})`;
/**
 * THE REVIEWER'S HOLD IS NOT FOREVER (coordinator 12-15, GR Raisakis / Stavros): the one-pass reviewer held a plan for a
 * fault of the RENDER (an address that repeated an abbreviated Greek place name, a tholos tomb as the town picture); the rule
 * that fixes it landed (displayAddress.addressNamesCity, townCurated.graveSubject) — but the refresh queue took only the rows
 * waiting for the chain, so the held plan kept its old page and the old verdict for good. A row the reviewer holds
 * („TARTVA (átnéző)…”, held in the last REVIEW_HOLD_DAYS days) whose plan was rendered before MOCK_REVIEW_RULE_STAMP is
 * re-rendered ONCE by today's engine (refreshMock writes inputs.reviewRuleAt; a fresh plan carries it); the refresh then
 * puts the row back to the machine gate, and the chain's reviewer looks at the new page again (uj-lanc/recheck.py: a
 * re-rendered pair leaves check-tried). Bump the stamp when a render rule lands that answers a reviewer's hold reason.
 * The owner's live Mehet stands (ADR-0549). Alias `a`; the dispatch row is read by the lead, so the second-plan query uses it too.
 */
export const REVIEW_HOLD_PREFIX = "TARTVA (átnéző)"; // i18n-exempt: operator dispatch note prefix (mockQaReview), never reaches a guest
export const REVIEW_HOLD_DAYS = 7;
export const MOCK_REVIEW_RULE_STAMP = "2026-12-15-review1";
export const MOCK_REVIEW_HOLD_STALE_SQL = sql<boolean>`(coalesce(a.inputs->>'reviewRuleAt', '') < ${MOCK_REVIEW_RULE_STAMP}
  and exists (select 1 from outreach_dispatch dr where dr.lead_id = a.lead_id and dr.status = 'held'
    and dr.note like ${REVIEW_HOLD_PREFIX + "%"} and dr.queued_at >= now() - make_interval(days => ${REVIEW_HOLD_DAYS}))
  and not ${MOCK_OWNER_KEPT_SQL})`;
/** The plan was rendered full (the teli-demó stamp) — alias `a`. */
export const MOCK_FULL_DEMO_SQL = sql<boolean>`(coalesce(a.inputs->>'roomsRuleAt', '') >= ${MOCK_ROOMS_RULE_STAMP})`;
export const MOCK_CURRENT_GENERATOR_SQL = sql<boolean>`(${MOCK_OWNER_KEPT_SQL} or (a.generated_at >= ${MOCK_MIN_GENERATED_AT}::timestamptz
  and not (coalesce(a.inputs, '{}'::jsonb) ? 'deadPhotos')
  and not (coalesce(a.inputs, '{}'::jsonb) ? 'weakOwnHero')
  and not (coalesce(a.inputs, '{}'::jsonb) ? 'barrenHero')
  and (coalesce(a.inputs->>'terhatasAt', '') >= ${MOCK_HEROFIX_STAMP}
       or (a.inputs->'renderGate'->>'verdict' = 'pass' and coalesce((a.inputs->'renderGate'->>'version')::int, 0) >= 15
           and coalesce(a.inputs->>'heroDepthArm', '') not in (${sql.join([...STILL_HERO_ARMS])})))))`;

/**
 * THE OWNER'S SWITCH for the <N-photo branch (owner rule 2026-11-25 via cit5980e14c: „amíg a képtár nincs
 * kész, <5 saját képes lead nem megy ki” — opened only once the owner has seen the town picture library).
 * Since 0155 it is the country row's dispatch_photo_mode ('own_town' = open), set on the „Kiküldés” tab;
 * the migration copied the old global switch into every row. Not data-driven: a test run that fills
 * town_photo_set must not open it by itself.
 */

/**
 * A mock of a lead with NO or FEW own photos (owner 2026-11-25, ADR-0479, plan
 * assets/design-refs/console/kepnelkuli-hero/ ⑩): it may go only with the town's pictures picked by the
 * CURRENT picker version and threshold (media/townPick.ts) — the town photo as the hero, or (a few-photo
 * lead whose own first photo opens the page) the local gallery pictures — and only while the owner's switch
 * (the country row's dispatch_photo_mode) is 'own_town'. Fewer than the country's minimum of the
 * lodging's photos in the mock, else it is the ≥N rule's case. Table aliases `a` = mock_artifact, `l` = its lead.
 */
export const MOCK_TOWN_PICK_OK_SQL = sql<boolean>`(
  ${LEAD_TOWN_MODE_SQL}
  and (case when jsonb_typeof(a.inputs->'siteData'->'photos') = 'array' then jsonb_array_length(a.inputs->'siteData'->'photos') else 0 end) < ${LEAD_MIN_OWN_PHOTOS_SQL}
  and (
    (a.inputs->'siteData'->'townPhoto'->'pick'->>'version' = ${String(TOWN_PICK_VERSION)}
      and a.inputs->'siteData'->'townPhoto'->'pick'->>'threshold' = ${TOWN_PICK_THRESHOLD})
    or (a.inputs->'siteData'->'townPhoto' is null
      and jsonb_typeof(a.inputs->'siteData'->'photos') = 'array' and jsonb_array_length(a.inputs->'siteData'->'photos') >= 1
      and a.inputs->'siteData'->'townGallery'->0->'pick'->>'version' = ${String(TOWN_PICK_VERSION)}
      and a.inputs->'siteData'->'townGallery'->0->'pick'->>'threshold' = ${TOWN_PICK_THRESHOLD})
    -- THE BASE HERO (owner 2026-11-29 „ha nincs jó település kép legyen valami alap hero”, ADR-0519): no own photo, no town
    -- picture — a „MINTA”-marked, moving library landscape opens the page (render.withBaseHero; the render gate checks both);
    -- the town's local pictures may fill its gallery (such towns have some but no hero: all 25 towns of the 11-29 sample)
    -- — only a plan that walked the whole ladder (inputs.baseHero: the town was tried; generateEngine / refreshMock)
    or (a.inputs->>'baseHero' = 'true' and a.inputs->'siteData'->'townPhoto' is null
      and coalesce(jsonb_array_length(case when jsonb_typeof(a.inputs->'siteData'->'photos') = 'array' then a.inputs->'siteData'->'photos' end), 0) = 0
      and (a.inputs->'siteData'->'townGallery' is null
        or (a.inputs->'siteData'->'townGallery'->0->'pick'->>'version' = ${String(TOWN_PICK_VERSION)}
          and a.inputs->'siteData'->'townGallery'->0->'pick'->>'threshold' = ${TOWN_PICK_THRESHOLD})))))`;

/**
 * THE photo rule of a cold letter, lead + mock together (aliases `l` = lead, `a` = mock_artifact):
 *   · a mock that shows ≥ the country's minimum own photos and no town photo passes (the 2026-11-24
 *     Zsejka rule: the MAILED mock is what counts) — whatever the lead's stored count says;
 *   · a lead with fewer own photos → its mock carries the current town pick (MOCK_TOWN_PICK_OK_SQL);
 *   · a lead with ≥ the minimum whose mock shows fewer fails: the chain re-plans it with its photos
 *     (mockRefresh.replanUnfitQueue), never sends it with a town filler.
 *   · TELI-DEMÓ (owner 12-03 16:3x, „a kevés saját kép a tervben szűrő által tartott 133 terv mehet a lapra”): a plan
 *     rendered full (MOCK_FULL_DEMO_SQL) goes with few own photos — the own photos first, the gaps of the gallery, the bands
 *     and the unit windows filled with marked stock; the opening picture stays the render gate's (own, or a placed
 *     landscape / townscape, v24). An older few-photo plan is re-rendered first (MOCK_ROOMS_STALE_SQL).
 * Two-valued (coalesce): a mock without a town photo made the town branch NULL, and `not (…)` of a NULL rule
 * selects nothing — the re-plan step missed exactly the photo-less mocks it is for (approval-chain-e2e).
 */
/**
 * THE OWN SITE IS READ BEFORE THE PLAN IS SHOWN OR SENT (coordinator 2026-12-05, QA-2: own-site leads on the owner's page
 * with a 100 % library-stock plan, websiteImages = 0). The main plan still never waits for the read (11-29, „ne lassíts”),
 * but the owner's page and the send skip a row while (alias l = lead, a = the row's main plan):
 *   · the lead has its own (outdated) website, below its country's own-photo minimum, and the read
 *     (src/scraper/ownSitePhotoStep.ts, raw.ownSiteRead) has not run — the very set that step picks; or
 *   · the lead is „no site”, but a site of its own may live: the own-site gate found one (ownSiteCheck VAN_HONLAP) or its
 *     address is on a domain that is not a free mailbox — and the found-site read (foundSiteStep, raw.foundSiteRead:
 *     identity check, assessment, re-qualification) has not run; or
 *   · the read brought photos, but the plan was made before it (it is still the stock one).
 * The step regenerates such a row (held or queued); a read with 0 photos is marked („saját oldalról 0 kép”) and the plan
 * goes by today's hero and region rules. Two-valued (coalesce), like the photo gate below.
 */
/**
 * SQL (alias `l`): the lead's own site as the CONTACT GATE saw it — the page its proven address came from, when that page
 * is the lodging's own (own_site / own_domain), or a site-builder page the gate filed under „portal” (webnode, wixsite …:
 * a site of its own on a builder's host; Dózsa Vendégház → lagunaboglar.webnode.hu, coordinator 2026-12-06). NULL else.
 */
export const EVIDENCE_OWN_URL_SQL = sql<string | null>`(case
  when l.raw->'contactEvidence'->>'kind' in ('own_site', 'own_domain') and btrim(coalesce(l.raw->'contactEvidence'->>'url', '')) <> ''
    then l.raw->'contactEvidence'->>'url'
  when l.raw->'contactEvidence'->>'kind' = 'portal'
    and l.raw->'contactEvidence'->>'url' ~* '^https?://[^/]+\.(webnode\.[a-z]+|wixsite\.com|weebly\.com|business\.site|jimdo(free)?\.com|gportal\.hu|blogspot\.com|wordpress\.com|webs\.com)(/|$)'
    then l.raw->'contactEvidence'->>'url'
end)`;

export const OWN_SITE_PENDING_SQL = sql<boolean>`coalesce(
  (l.qualification in ('outdated', 'modern')
    and btrim(coalesce(l.raw->>'website', '')) <> ''
    and l.raw->'ownSiteRead' is null
    and ${LEAD_OWN_PHOTOS_SQL} < ${LEAD_MIN_OWN_PHOTOS_SQL})
  or (l.qualification = 'no_site'
    and l.raw->'foundSiteRead' is null
    and ((l.raw->'ownSiteCheck'->>'verdict' = 'VAN_HONLAP' and btrim(coalesce(l.raw->'ownSiteCheck'->>'url', '')) <> '')
      or ${EVIDENCE_OWN_URL_SQL} is not null
      or (position('@' in coalesce(l.raw->>'email', '')) > 0 and lower(btrim(l.raw->>'email')) !~* ${FREEMAIL.source}
        and split_part(lower(btrim(l.raw->>'email')), '@', 2) !~* ${RESERVED_TEST_DOMAIN_SOURCE})))
  or (coalesce((l.raw->'ownSiteRead'->>'photos')::int, 0) > 0
    and a.generated_at < (l.raw->'ownSiteRead'->>'at')::timestamptz), false)`;

export const DISPATCH_PHOTOS_OK_SQL = sql<boolean>`coalesce(
  ${MOCK_OWN_PHOTOS_OK_SQL}
  or (${LEAD_OWN_PHOTOS_SQL} < ${LEAD_MIN_OWN_PHOTOS_SQL} and ${MOCK_TOWN_PICK_OK_SQL})
  or ${MOCK_FULL_DEMO_SQL}, false)`;
