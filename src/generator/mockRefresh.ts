// THE PIPELINE REFRESHES ITS OWN MOCKS (owner 2026-11-25: „Miért te renderelsz oldalakat? Az magának a
// folyamatnak a feladata … Ha te manuálisan javítasz valamit, annak kurvára semmi értelme nincsen.”).
//
// When the generator's rules change, the send gates move their bar (mockPhotoGate.ts
// MOCK_CURRENT_GENERATOR_SQL: generated after MOCK_MIN_GENERATED_AT and carrying (fresh or re-rendered) stamp
// MOCK_HEROFIX_STAMP). Until 11-25 a mock below the bar simply waited — for a person to run
// scripts/rerender-terhatas.mts by hand. Now the dispatcher's own timer (scripts/outreach-dispatch.mts
// tick) re-renders a small batch of them every firing, from the persisted inputs through the CURRENT
// engine (never the AI planner: the inputs ARE the design, §I), the photo curation included. The
// refreshed mock goes back to the machine gate (its row gets QA_WAIT_NOTE; owner 2026-11-26); a colleague's pass
// puts it on the owner's approval page — nothing is sent by a refresh.
//
// One function, two callers: this timer step and the manual round script (rerender-terhatas.mts).
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import os from "node:os";
import { chromium } from "playwright-core";
import { config } from "../config.js";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { sql, type RawBuilder } from "kysely";
import { SOURCE_MAX_RANK_SETTING, sourceRankSql } from "../outreach/autoDispatch.js";
import { db } from "../db/client.js";
import type { Photo, Recipe, SiteData } from "../engine/recipe.js";
import { gatePhotoOf } from "../engine/templates/gateOpening.js";
import { classifyPhotoUrl, clipImageEmbedding, ownHeroBarWhy, passesOwnHeroBar, photoFocusX, photoKindAvailable } from "../media/photoKind.js";
import { SIGNAGE_MAX, signageWhy } from "../media/signage.js";
import { barrenHeroWhy, FLAW_STRUCTURE_HU } from "../media/heroRegions.js";
import { ownHeroWhy } from "../media/ownHeroFit.js";
import { ocrStats } from "../media/photoText.js";
import { appealRank, appealWhy, heroAppeal } from "../media/heroAppeal.js";
import { stockHeroOutOfReach, stockLibrary } from "../engine/stock.js";
import { DEFAULT_MIN_OWN_PHOTOS, TOWN_HERO_FALLBACK, DISPATCH_PHOTOS_OK_SQL, LEAD_MIN_OWN_PHOTOS_SQL, LEAD_OWN_PHOTOS_SQL, LEAD_STORED_PHOTOS_SQL, recordUsablePhotos, MOCK_CURRENT_GENERATOR_SQL, MOCK_OWNER_KEPT_SQL, ownerApprovalLiveOf, MOCK_HEROFIX_STAMP, MOCK_MIN_GENERATED_AT, MOCK_ROOMS_RULE_STAMP, MOCK_ROOMS_STALE_SQL, MOCK_PROGRAMS_RULE_STAMP, MOCK_PROGRAMS_STALE_SQL, MOCK_ORDER_RULE_STAMP, MOCK_ORDER_STALE_SQL, MOCK_RATING_LINK_RULE_STAMP, MOCK_RATING_LINK_STALE_SQL, MOCK_BOOKING_RATING_STALE_SQL, MOCK_REVIEW_RULE_STAMP, MOCK_REVIEW_HOLD_STALE_SQL, REVIEW_HOLD_PREFIX } from "../outreach/mockPhotoGate.js";
import { LEAD_COUNTRY_SQL } from "../db/leadCountrySql.js";
import { GALLERY_LATE_SQL, PAGE_PHOTOS_AT_SQL, PAGE_PHOTOS_LATE_SQL } from "../outreach/galleryGate.js";
import { APPROVAL_PENDING_NOTE, CHAIN_WAIT_NOTES, GATE_EXHAUSTED_PREFIX, GATE_HOLD_PREFIX, LEAD_HAS_EMAIL_SQL, NO_EMAIL_HOLD_NOTE, PHOTO_SETASIDE_PREFIX, QA_HOLD_PREFIX, QA_WAIT_NOTE, QA_WAIT_NOTE_LEGACY, REPLAN_NOTE, SECOND_PLAN_CHAIN_NOTE_HEAD, OWNER_APPROVAL_KEY, mockFileMtime, ownerApprovalBlock, ownerApprovalOf, ownerKeepsLive, qaReviewState } from "../outreach/mockQaReview.js";
import { planChainPassed, secondPlanOf } from "../outreach/secondPlan.js";
import { auditPhaseStats, cachedRenderGate, missingLocalAssetsInHtml, preCacheFail, RENDER_GATE_VERSION, renderGateFor, stockOkFor, type RenderGateResult } from "../outreach/mockRenderGate.js";
import { acquireRenderSlot } from "../outreach/heroShot.js";
import { DEPTH_TEMPLATES, withDepthArm } from "./depthArm.js";
import { baseHeroStamp, withBaseHeroCap, withoutBaseHeroCap } from "./baseHeroCap.js";
import { withLeadPrograms, withoutLeadPrograms } from "../events/leadPrograms.js";
import { persistMockLanguage, renderMockMeasured } from "./mockLanguage.js";
import { secureMockPhotos } from "./photoTransport.js";
import { curateMockPhotos } from "./photoCurate.js";
import { CROSS_LEAD_RULES, crossLeadIndex, crossLeadOf } from "./crossLeadPhoto.js";
import { deadPhotoUrls } from "./photoAlive.js";
import { getHeroPin } from "./heroOverride.js";
import { ownHeroKeepsOpening, townPhotosForMock } from "./townHero.js";
import { sizelessPhotoKey } from "../engine/samePicture.js";
import { loadLead } from "./persist.js";
import { bookingRatingForSite } from "../scraper/bookingRating.js";
import { airbnbRatingForSite, portalGuestQuotes } from "../scraper/portalPageRead.js";
import { countryConfigSync, countryOfLead } from "../country.js";
import { CITY_POPULATION_MIN, PROVEN_SIGN_EXTRA, TOWN_PICK_VERSION, wikidataPopulation } from "../media/townPick.js";
import { SHARED_HERO_TOWNS, townsSharingHero } from "../media/townPhotoSet.js";
import { accentFromPhotoUrls } from "../media/photoAccent.js";
import { withoutSendHolds } from "../pipeline/sendHolds.js";

export interface RefreshRow {
  readonly id: string;
  readonly lead_id: string;
  readonly path: string | null;
  readonly inputs: unknown;
  readonly generated_at: unknown;
}

export interface RefreshResult {
  readonly arm: string;
  readonly depth: boolean;
  readonly gateChanged: boolean;
  readonly duplicates: number;
  readonly offPage: number;
  readonly heroMoved: boolean;
}

/**
 * Re-render ONE mock from its persisted inputs with the current engine into the same file, and stamp
 * it (inputs.terhatasAt = MOCK_HEROFIX_STAMP). `backupDir`: the HTML (gzipped) is kept there the first
 * time the mock is touched. Throws when the mock has no inputs or file.
 */
export async function refreshMock(
  row: RefreshRow,
  opts: {
    readonly backupDir?: string;
    readonly sendBlockingFix?: boolean;
    /**
     * A plan already SENT to the lead (sentPlanRefresh.ts, owner 12-05 „javítsuk ki a régi hibákat tartalmazó fos kinézetet”):
     * re-rendered by today's rules on the same link — the owner's old Mehet does not keep its old opening picture (the link went
     * out long ago; today's chain decides the page), the town picture is taken again from today's judged set.
     */
    readonly sentPlan?: boolean;
    /**
     * THE HERO FALLBACK (sentPlanRefresh.ts ③): the town picture leaves the opening, and the base hero (a library landscape of
     * the lead's landscape unit, render.withBaseHero — moving, „MINTA”) opens the page; the own photos stay for the gallery
     * and the rooms.
     */
    readonly heroFallback?: "base";
  } = {},
): Promise<RefreshResult> {
  const inputs = (row.inputs ?? {}) as Record<string, unknown>;
  const recipe = inputs.recipe as Recipe | undefined;
  const stored = inputs.siteData as SiteData | undefined;
  if (!recipe || !stored || !row.path) throw new Error("a mocknak nincs mentett terve vagy fájlja");
  if (!existsSync(row.path)) throw new Error("a mock fájlja hiányzik");
  // THE OWNER'S MEHET STANDS (mockPhotoGate.MOCK_OWNER_KEPT_SQL): an approved plan is re-rendered only for a broken picture —
  // or for a fault that keeps it from ever going out (`sendBlockingFix`, ADR-0549 ④: an approved plan that cannot be sent is
  // re-planned; the page-text step, coordinator 12-05). Such a re-render expires the Mehet, and the plan goes back to his page.
  if (!opts.sendBlockingFix && !opts.sentPlan && (await ownerKeepsLive(inputs, row.path))) throw new Error("a tulaj jóváhagyta, és nincs törött képe — nem rendereljük újra");
  // …and when a broken picture does re-render it, the page keeps the opening the owner saw while that picture lives:
  // no town re-pick, no opening-bar switch, the same hero first (only a dead hero lets the next candidate in).
  const approved = !opts.sentPlan && ownerApprovalOf(inputs) != null && ownerApprovalOf(inputs)!.mtime === Math.floor(statSync(row.path).mtimeMs / 1000);
  const deadSet = new Set(Array.isArray(inputs.deadPhotos) ? (inputs.deadPhotos as unknown[]).map(String) : []);
  const approvedHero = approved ? ((stored.photos ?? []) as readonly { url?: string }[])[0]?.url : undefined;
  const keepHero = approvedHero && !deadSet.has(approvedHero) ? approvedHero : null;
  if (opts.backupDir) {
    mkdirSync(opts.backupDir, { recursive: true });
    const gz = path.join(opts.backupDir, `${row.id}.html.gz`);
    if (!existsSync(gz)) await writeFile(gz, gzipSync(await readFile(row.path)));
  }
  const { heroDepth: _old, ...base } = stored;
  let siteData = base as SiteData;
  // DEAD PHOTOS OUT (11-29, photoAlive.ts): the town's pictures here (the own photos: curateMockPhotos below). A dead
  // town hero leaves too — the page then opens on the own hero, or the gate's still-hero rule sends it down the ladder.
  {
    const sdx = siteData as SiteData & { townPhoto?: { url: string }; townGallery?: { url: string }[] };
    const townUrls = [...(sdx.townPhoto ? [sdx.townPhoto.url] : []), ...(sdx.townGallery ?? []).map((g) => g.url)];
    const deadTown = new Set(townUrls.length ? await deadPhotoUrls(townUrls).catch(() => [] as string[]) : []);
    // …and a town picture the plan's inputs list (12-06, markSignagePictures: a campaign banner / billboard picture is
    // listed in deadPhotos — alive, but it never shows again)
    for (const u of townUrls) if (deadSet.has(u)) deadTown.add(u);
    if (deadTown.size) {
      const { townPhoto, townGallery, ...rest } = sdx;
      const gallery = (townGallery ?? []).filter((g) => !deadTown.has(g.url));
      siteData = { ...rest, ...(townPhoto && !deadTown.has(townPhoto.url) ? { townPhoto } : {}), ...(gallery.length ? { townGallery: gallery } : {}) } as SiteData;
    }
  }
  // A stale town picture (no / an old picker stamp): the town's CURRENT judged set, the generator's own reader (townHero.ts).
  // None yet → the old one stays and the next try is a day later (TOWN_PICK_STALE_SQL reads townRepickAt).
  // TOWN SET UPGRADED (crop rules, TOWN_PICK_RULES — scripts/town-photo-gather.mts --upgrade marks the town's waiting plans
  // with inputs.townRepickDue): the hero is taken anew from the upgraded set; when that set has no hero any more, the old
  // one LEAVES the page (a picture the crop judge refused is never shown — brief hr-telepuleskep-minoseg 2026-11-29).
  let townRepickAt: string | undefined;
  const due = inputs.townRepickDue === true;
  const tp = (siteData as { townPhoto?: { pick?: { version?: number } } }).townPhoto;
  // …and a page with NO town picture marked for the re-pick (brief hero-kopar-szikla-vis, 12-01: its barren town hero left,
  // the base hero opened; the upgraded set may now hold a picture that passes — scripts/town-photo-gather.mts --upgrade).
  if (!approved && ((tp && (due || String(tp.pick?.version ?? "") !== String(TOWN_PICK_VERSION))) || (!tp && due))) {
    townRepickAt = new Date().toISOString();
    const lead = (await loadLead(String(row.lead_id)).catch(() => null))?.lead;
    if (lead) {
      const own = ((siteData.photos ?? []) as Photo[]).filter((p) => p.url !== (tp as { url?: string } | undefined)?.url);
      // the retry's town-hero way (TOWN_HERO_FALLBACK, 11-29) keeps a town hero and its mark: the own photos are not
      // offered as the hero again (they failed it)
      const fb = (tp as { fallback?: string } | undefined)?.fallback;
      const town = await townPhotosForMock({ leadId: String(row.lead_id), city: lead.city, country: await countryOfLead(String(row.lead_id)), lat: lead.lat, lon: lead.lon, email: lead.email, ownPhotos: fb ? [] : own }).catch(() => null);
      if (town && (town.hero || town.gallery.length)) {
        const { townPhoto: _t, townGallery: _g, ...rest } = siteData as SiteData & { townPhoto?: unknown; townGallery?: unknown };
        siteData = { ...rest, photos: own, ...(town.hero ? { townPhoto: { ...town.hero, ...(fb ? { fallback: fb } : {}) } } : {}), ...(town.gallery.length ? { townGallery: town.gallery } : {}), ...(town.style ? { townStyle: town.style } : {}) } as SiteData;
      } else if (due) {
        const { townPhoto: _t, townGallery: _g, ...rest } = siteData as SiteData & { townPhoto?: unknown; townGallery?: unknown };
        siteData = { ...rest, photos: own } as SiteData;
      }
    }
  }
  let duplicates = 0;
  let offPage = 0;
  let heroMoved = false;
  // The generator's own photo step (its own photos are in the inputs only for current-generator mocks).
  if (new Date(String(row.generated_at)) >= new Date(MOCK_MIN_GENERATED_AT) && (siteData.photos?.length ?? 0) > 0) {
    // The colleague's hero choice (lead_hero_override) wins over the machine's.
    const pin = await getHeroPin(String(row.lead_id)).catch(() => null);
    const c = await curateMockPhotos(siteData.photos as readonly Photo[], { pinnedUrl: keepHero ?? pin?.url ?? null, leadId: String(row.lead_id), leadName: (siteData as { name?: string }).name ?? null });
    // the approved opening stays only while it is not a photo another lead's source carries too (QA-3)
    // …nor when it carries another business's sign (markForeignSignPlans, 12-07)
    const keepLive = keepHero && !c.crossLead.has(keepHero) && inputs.foreignSignSwap !== true ? keepHero : null;
    duplicates = c.duplicates.length;
    offPage = c.offPage.length;
    heroMoved = c.heroMoved;
    siteData = { ...siteData, photos: c.photos };
    // THE OPENING BAR (owner 11-30, Galagonya): no own photo passes it → the town's picture opens (taken now when the plan
    // has none), else the base hero (ownHeroBelowBar, render.withBaseHero); the own photos stay for the gallery and rooms.
    const sdb = siteData as SiteData & { townPhoto?: unknown; ownHeroBelowBar?: boolean };
    if (c.heroBelowBar && !sdb.townPhoto && !keepLive) {
      const lead = (await loadLead(String(row.lead_id)).catch(() => null))?.lead;
      const town = lead
        ? await townPhotosForMock({ leadId: String(row.lead_id), city: lead.city, country: await countryOfLead(String(row.lead_id)).catch(() => null), lat: lead.lat, lon: lead.lon, email: lead.email, ownPhotos: c.photos }).catch(() => null)
        : null;
      const { ownHeroBelowBar: _b, ...rest } = sdb;
      const minOwn = countryConfigSync(await countryOfLead(String(row.lead_id)).catch(() => null))?.dispatch.minOwnPhotos ?? DEFAULT_MIN_OWN_PHOTOS;
      siteData = (town?.hero
        ? { ...rest, townPhoto: c.photos.length >= minOwn ? { ...town.hero, fallback: TOWN_HERO_FALLBACK } : town.hero, ...(town.gallery.length ? { townGallery: town.gallery } : {}), ...(town.style ? { townStyle: town.style } : {}) }
        : { ...rest, ownHeroBelowBar: true, ...(town?.gallery.length && !(rest as { townGallery?: unknown }).townGallery ? { townGallery: town.gallery } : {}), ...(town?.style ? { townStyle: town.style } : {}) }) as SiteData;
    } else if (!c.heroBelowBar && sdb.ownHeroBelowBar && (!keepLive || inputs.ownHeroRestore === true)) {
      // (the restore sweep gives the opening back to the own photo on an approved plan too — his Mehet is carried)
      const { ownHeroBelowBar: _b, ...rest } = sdb;
      siteData = rest as SiteData;
    }
  }
  // THE LADDER WHEN PHOTOS DIED (coordinator 11-29 night, f03c1ba1: 5 of 6 own photos gone from the lodging's site): the
  // curation above dropped them and the hero is the next live own photo; fewer than the country's minimum left and no town
  // picture yet → the town's pictures, as at generation (generateEngine); none either and no own photo → the base hero
  // (render.withBaseHero, moving, „MINTA”). The measured own-photo count goes to the lead, so the photo rule
  // (DISPATCH_PHOTOS_OK_SQL) takes the town-picture branch for the shrunken plan.
  if (Array.isArray(inputs.deadPhotos) && inputs.deadPhotos.length) {
    const own = (siteData.photos ?? []) as Photo[];
    await recordUsablePhotos(String(row.lead_id), own.length).catch(() => undefined);
    const sdt = siteData as SiteData & { townPhoto?: unknown; townGallery?: unknown };
    const country = await countryOfLead(String(row.lead_id)).catch(() => null);
    if (own.length < (countryConfigSync(country)?.dispatch.minOwnPhotos ?? DEFAULT_MIN_OWN_PHOTOS) && !sdt.townPhoto && !sdt.townGallery) {
      const lead = (await loadLead(String(row.lead_id)).catch(() => null))?.lead;
      const town = lead
        ? await townPhotosForMock({ leadId: String(row.lead_id), city: lead.city, country, lat: lead.lat, lon: lead.lon, email: lead.email, ownPhotos: own }).catch(() => null)
        : null;
      if (town && (town.hero || town.gallery.length)) {
        siteData = { ...siteData, ...(town.hero ? { townPhoto: town.hero } : {}), ...(town.gallery.length ? { townGallery: town.gallery } : {}), ...(town.style ? { townStyle: town.style } : {}) } as SiteData;
      } else if (town?.style) {
        siteData = { ...siteData, townStyle: town.style } as SiteData;
      }
    }
  }
  // A SENT PLAN WITHOUT ANY PICTURE (sentPlanRefresh.ts, blind sample 12-05: a no-photo plan of the old chain had never been
  // offered the town library): the town's pictures, as at generation today (generateEngine) — hero and gallery, when the
  // town's judged set holds them.
  if (opts.sentPlan && !opts.heroFallback) {
    const sdt = siteData as SiteData & { townPhoto?: unknown; townGallery?: unknown };
    if ((siteData.photos?.length ?? 0) === 0 && !sdt.townPhoto && !sdt.townGallery) {
      const lead = (await loadLead(String(row.lead_id)).catch(() => null))?.lead;
      const town = lead
        ? await townPhotosForMock({ leadId: String(row.lead_id), city: lead.city, country: await countryOfLead(String(row.lead_id)).catch(() => null), lat: lead.lat, lon: lead.lon, email: lead.email, ownPhotos: [] }).catch(() => null)
        : null;
      if (town && (town.hero || town.gallery.length)) {
        siteData = { ...siteData, ...(town.hero ? { townPhoto: town.hero } : {}), ...(town.gallery.length ? { townGallery: town.gallery } : {}), ...(town.style ? { townStyle: town.style } : {}) } as SiteData;
      }
    }
  }
  // THE HERO FALLBACK (sentPlanRefresh.ts): no town picture opens; the own photos stay below the opening bar (the base hero
  // opens a page that has them, render.withBaseHero), a page without them opens on the base hero by itself.
  if (opts.heroFallback === "base") {
    const { townPhoto: _t, ownHeroBelowBar: _b, ...rest } = siteData as SiteData & { townPhoto?: unknown; ownHeroBelowBar?: boolean };
    siteData = ((rest.photos?.length ?? 0) > 0 ? { ...rest, ownHeroBelowBar: true } : rest) as SiteData;
  }
  let gateChanged = false;
  if (recipe.template === "gate-opening") {
    // Always recomputed: the hero fix can make the old gate photo the new hero (an opening onto itself).
    const pick = gatePhotoOf((siteData.photos ?? []) as readonly Photo[]);
    if (pick?.url !== siteData.gatePhoto?.url) {
      const { gatePhoto: _stale, ...noGate } = siteData;
      siteData = (pick ? { ...noGate, gatePhoto: pick } : noGate) as SiteData;
      gateChanged = true;
    }
  }
  // The Booking score (owner 12-12, variant C): the lead's CURRENT reading, so a re-render adds a new score, refreshes
  // a changed one, and drops one whose reading no longer passes (scraper/bookingRating.ts) — never the stored copy.
  {
    const leadRow = await db.selectFrom("lead").select(["raw"]).where("id", "=", String(row.lead_id)).executeTakeFirst().catch(() => null);
    const bk = leadRow ? bookingRatingForSite(leadRow.raw as Record<string, unknown>) : null;
    const ab = leadRow ? airbnbRatingForSite(leadRow.raw as Record<string, unknown>) : null;
    const pq = leadRow ? portalGuestQuotes(leadRow.raw as Record<string, unknown>) : [];
    const { bookingRating: _old, airbnbRating: _oldAb, portalQuotes: _oldPq, ...noBk } = siteData;
    siteData = {
      ...noBk,
      ...(bk ? { bookingRating: bk } : {}),
      ...(ab ? { airbnbRating: ab } : {}),
      ...(pq.length ? { portalQuotes: pq } : {}),
    } as SiteData;
  }
  // §B.6 (owner 2026-11-26): a mock without its own accent gets one from its photos here, so the waiting
  // stock recolours itself — the skin's accent stays only when the photos carry no colour of their own.
  if (!siteData.palette?.accent && (siteData.photos?.length ?? 0) > 0) {
    const accent = await accentFromPhotoUrls((siteData.photos ?? []).map((p) => p.url)).catch(() => null);
    if (accent) siteData = { ...siteData, palette: { accent } };
  }
  // The base-hero mark (ADR-0519, generateEngine inputs.baseHero): kept while the plan still has neither an own photo nor a
  // town picture and it carried the mark or walked the dead-photo ladder here (the town was tried above); else it drops.
  const sdNow = siteData as SiteData & { townPhoto?: unknown };
  // …or its town hero left with the town re-pick (townRepickDue — e.g. the barren-hero look, 12-01): the town was tried.
  const baseHeroMark = (siteData.photos?.length ?? 0) === 0 && !sdNow.townPhoto && (inputs.baseHero === true || due || opts.heroFallback === "base" || (Array.isArray(inputs.deadPhotos) && inputs.deadPhotos.length > 0)) ? true : undefined;
  // the base hero's daily cap per country (baseHeroCap.ts, 12-03) — render-only, stripped before the plan is stored
  siteData = await withBaseHeroCap(siteData, String(row.lead_id));
  // the gathered programs around the lead (leadPrograms.ts, coordinator 12-06) — render-only, stripped before the plan is stored
  siteData = await withLeadPrograms(siteData);
  const depth = await withDepthArm(siteData, { leadId: String(row.lead_id), artifactId: String(row.id), template: recipe.template });
  siteData = depth.siteData;
  const { html, language } = await renderMockMeasured(recipe, siteData, { phase: "mock" });
  const heroStamp = baseHeroStamp(siteData);
  siteData = withoutLeadPrograms(withoutBaseHeroCap(siteData));
  const secured = await secureMockPhotos(html, String(row.id), (siteData.photos ?? []).map((p) => p.url), String(row.lead_id));
  await writeFile(row.path, secured.html, "utf8");
  // the file's mtime as the database knows it: an owner approval stamped on the old file is stale from here (ownerApprovalLiveOf)
  const fileMtime = Math.floor(statSync(row.path).mtimeMs / 1000);
  // THE MEHET STAYS THROUGH A SIGNAGE SWAP (coordinator 12-06, as the owner decided for Baracs Puszta): a plan the owner approved
  // whose only change is a campaign banner / billboard picture swapped out (markSignagePictures → inputs.signageSwap) keeps
  // his yes on the new file; the row goes back to the machine gate and, passing, straight on to the send queue
  // (regateStaleQueue). Failing, the next re-render has no signageSwap mark: the yes goes stale, the offer back to his page.
  // …and through the swap of a photo another lead's source carries too (QA-3, 12-06, markCrossLeadPlans → inputs.crossLeadSwap).
  // …and through the letting-unit fix (QA 12-06, chainSupply.retryFailedPlan → inputs.unitsSwap: unit cards instead of the
  // whole-only band, no booking button on a feature card — brief sub-egyben-kiado: „a tulaj Mehet-je marad”)
  // …and through the opening given back to an own photo that passes every opening rule today (markOwnHeroRestorePlans →
  // inputs.ownHeroRestore, quality coordinator 12-07), and the swap of an opening carrying another business's sign
  // (markForeignSignPlans → inputs.foreignSignSwap, 12-07).
  const swapWhy = inputs.signageSwap === true ? "molinó / reklám kép cseréje (signage)" : inputs.crossLeadSwap === true ? "másik lead forrásában is szereplő kép cseréje (cross-lead)" : inputs.unitsSwap === true ? "kiadó egységek javítása (csak egyben / foglalás-gomb)" : inputs.ownHeroRestore === true ? "a nyitókép vissza a saját képnek (own-hero restore)" : inputs.foreignSignSwap === true ? "idegen üzlet feliratos nyitóképének cseréje (foreign sign)" : null;
  const carry = swapWhy && approved ? { [OWNER_APPROVAL_KEY]: { ...ownerApprovalOf(inputs)!, mtime: fileMtime }, ownerApprovalCarried: { at: new Date().toISOString(), why: swapWhy } } : {};
  await db
    .updateTable("mock_artifact")
    .set({ inputs: JSON.stringify({ ...withoutDeadMark(inputs), signageSwap: undefined, crossLeadSwap: undefined, unitsSwap: undefined, ownHeroRestore: undefined, foreignSignSwap: undefined, ...carry, townRepickDue: undefined /* the upgrade mark is spent (JSON drops it) */, siteData, heroDepthArm: depth.arm, terhatasAt: MOCK_HEROFIX_STAMP, roomsRuleAt: MOCK_ROOMS_RULE_STAMP, programsRuleAt: MOCK_PROGRAMS_RULE_STAMP, orderRuleAt: MOCK_ORDER_RULE_STAMP, ratingLinkRuleAt: MOCK_RATING_LINK_RULE_STAMP, reviewRuleAt: MOCK_REVIEW_RULE_STAMP, bookingRatingAt: new Date().toISOString(), airbnbRatingAt: new Date().toISOString(), aliveCheckedAt: new Date().toISOString(), ...(townRepickAt ? { townRepickAt } : {}), baseHero: baseHeroMark, fileMtime, ...heroStamp }) } as never)
    .where("id", "=", row.id)
    .execute();
  await persistMockLanguage(String(row.id), language);
  return { arm: depth.arm ?? "off", depth: depth.arm === "depth", gateChanged, duplicates, offPage, heroMoved };
}

/** The plan's inputs without the dead-photo mark (the re-render just dropped them). */
function withoutDeadMark(inputs: Record<string, unknown>): Record<string, unknown> {
  // …and the opening-bar mark (markWeakHeroPlans): the re-render just applied the bar
  // …and the barren-hero mark (markBarrenHeroPlans): the re-render took the next town picture / the next library landscape
  const { deadPhotos: _d, weakOwnHero: _w, barrenHero: _b, barrenCheckedAt: _c, ...rest } = inputs;
  return { ...rest, heroBarCheckedAt: new Date().toISOString() };
}

/** How often a waiting plan's photos are looked at again (a portal takes photos down any day). */
export const ALIVE_RECHECK_HOURS = 24;
/** How many plans one dispatcher firing looks at most (20 until 11-29 night: ~8 600 waiting plans took days — f03c1ba1). */
export const ALIVE_BATCH = 60;

/**
 * THE WAITING STOCK LOSES ITS DEAD PHOTOS (11-29, Bodzavirág: a plan that passed the gate while its photos lived kept
 * its pass — „a pass stays a pass” — after the portal took 6 of 8 down). Each firing looks at up to ALIVE_BATCH current
 * waiting plans not looked at for ALIVE_RECHECK_HOURS: every photo of the plan (own, town hero, town gallery) through
 * photoAlive.deadPhotoUrls. A dead one → inputs.deadPhotos (the plan is no longer current: the refresher re-renders it
 * without them, the slots fill from the rest or the MINTA library, the gate judges it anew); none → aliveCheckedAt.
 */
export async function markDeadPhotoPlans(budgetMs: number, limit = ALIVE_BATCH): Promise<{ looked: number; dead: number }> {
  if (budgetMs <= 0) return { looked: 0, dead: 0 };
  const rows = await db
    .selectFrom("outreach_dispatch as d")
    .innerJoin("mock_artifact as a", "a.lead_id", "d.lead_id")
    .innerJoin("lead as l", "l.id", "d.lead_id")
    .select(["a.id as id", "a.inputs as inputs", "a.path as path"])
    .where("d.status", "in", ["queued", "held"])
    .where(CHAIN_ROWS)
    .where(sql<boolean>`a.status <> 'rejected'`)
    .where(MOCK_CURRENT_GENERATOR_SQL)
    .where(sql<boolean>`coalesce((a.inputs->>'aliveCheckedAt')::timestamptz, 'epoch'::timestamptz) < now() - make_interval(hours => ${ALIVE_RECHECK_HOURS})`)
    // THE OWNER'S PAGE FIRST (coordinator 11-29 night, f03c1ba1 Villány: an offer on the approval page showed 5 empty frames —
    // the lodging's own site had taken its gallery down; at 20 plans a firing, oldest look first, the page's plans waited
    // behind ~8 600 others): the offers that were on the page (OFFER_PROGRESS 2), the half-done (1), then the rest.
    .orderBy(sql`${OFFER_PROGRESS_SQL} desc`)
    .orderBy(sql`coalesce((a.inputs->>'aliveCheckedAt')::timestamptz, 'epoch'::timestamptz)`)
    .limit(limit)
    .execute();
  const started = Date.now();
  let looked = 0;
  let dead = 0;
  for (const r of rows) {
    if (Date.now() - started > budgetMs) break;
    const sd = ((r.inputs ?? {}) as { siteData?: { photos?: { url?: string }[]; townPhoto?: { url?: string }; townGallery?: { url?: string }[] } }).siteData;
    const urls = [...(sd?.photos ?? []), ...(sd?.townPhoto ? [sd.townPhoto] : []), ...(sd?.townGallery ?? [])]
      .map((p) => p?.url)
      .filter((u): u is string => typeof u === "string");
    const remote = await deadPhotoUrls(urls).catch(() => null);
    if (remote == null) continue;
    // …and the page's own local files (a retired library picture the render chose — mockRenderGate.missingLocalAssetsInHtml)
    const html = r.path ? await readFile(path.resolve(process.cwd(), r.path), "utf8").catch(() => null) : null;
    const gone = [...remote, ...(html ? missingLocalAssetsInHtml(html) : [])];
    looked++;
    const patch = gone.length ? { deadPhotos: gone } : { aliveCheckedAt: new Date().toISOString() };
    if (gone.length) dead++;
    await db
      .updateTable("mock_artifact")
      .set({ inputs: sql`coalesce(inputs, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb` as never })
      .where("id", "=", r.id)
      .execute();
  }
  return { looked, dead };
}

/** How many waiting plans one firing looks at for the opening bar (the verdicts are cached per URL: ~0.6 s a new photo). */
export const HERO_BAR_BATCH = 60;
/** The own-photo opening rule's version on the waiting plans: 2 = the bar + the hero views (ADR-0534, 12-01); 3 = + the
 *  hazy / flat picture (ownHeroFit.hazyHeroWhy, ADR-0540, 12-02); 4 = + the phone crop on the place (photoKind.photoFocusX
 *  v2, ADR-0542, 12-02): a plan whose stored focus is off the current one by REFOCUS_MIN is re-rendered; 5 = + the appeal
 *  (media/heroAppeal, ADR-0548, 12-02): a dull / unattractive hero fails the bar, and a passing hero is redone when another
 *  own photo of the plan passing the bar is more inviting by REPICK_MARGIN. */
export const HERO_BAR_RULES = 6;
/** How much more inviting (heroAppeal.appealRank) another own photo must be before a passing hero is redone. */
export const REPICK_MARGIN = 0.5;
/** How far (object-position x points) the stored phone-crop focus may sit from the current one before the plan is redone. */
export const REFOCUS_MIN = 15;

/**
 * THE OPENING BAR ON THE WAITING PLANS (owner 11-30, coordinator: Galagonya Vendégház — a dark, lace-curtained room opened
 * the page): each waiting plan whose own photo opens the page is looked at ONCE (inputs.heroBarCheckedAt) with the bar
 * (photoKind.ownHeroBarWhy). Below it → inputs.weakOwnHero: the plan is no longer current (MOCK_CURRENT_GENERATOR_SQL),
 * the refresher re-renders it with the ladder (a passing own photo → the town's picture → the base hero). The owner's
 * page first (OFFER_PROGRESS), like the dead-photo look. SQL + the local classifier; nothing is sent.
 */
export async function markWeakHeroPlans(budgetMs: number, limit = HERO_BAR_BATCH): Promise<{ looked: number; weak: number }> {
  if (budgetMs <= 0) return { looked: 0, weak: 0 };
  const rows = await db
    .selectFrom("outreach_dispatch as d")
    .innerJoin("mock_artifact as a", "a.lead_id", "d.lead_id")
    .innerJoin("lead as l", "l.id", "d.lead_id")
    .select(["a.id as id", sql<string | null>`a.inputs->'siteData'->'photos'->0->>'url'`.as("hero"), sql<string | null>`a.inputs->'siteData'->'photos'->0->>'focusX'`.as("fx"), sql<string[] | null>`jsonb_path_query_array(a.inputs->'siteData'->'photos', '$[*].url')`.as("urls"), ON_PAGE_UNMARKED_SQL.as("onPage")])
    .where("d.status", "in", ["queued", "held"])
    .where(CHAIN_ROWS)
    .where(sql<boolean>`a.status <> 'rejected'`)
    .where(MOCK_CURRENT_GENERATOR_SQL)
    .where(sql<boolean>`a.inputs->'siteData'->'townPhoto' is null`)
    .where(sql<boolean>`coalesce(a.inputs->'siteData'->>'ownHeroBelowBar', '') <> 'true'`)
    .where(sql<boolean>`jsonb_typeof(a.inputs->'siteData'->'photos') = 'array' and jsonb_array_length(a.inputs->'siteData'->'photos') > 0`)
    // AN OFFER THE OWNER APPROVED (Mehet) KEEPS ITS PLANS (coordinator 12-03, cit2fe66e73's general rule: 48 approvals were
    // lost in 6 hours to taste marks): the hero bar filters BEFORE the approval; after it only a broken photo re-renders
    .where(OFFER_OWNER_APPROVED_SQL, "=", false)
    // looked at once per rule version (HERO_BAR_RULES): a plan passed under an older rule is looked at again
    .where(sql<boolean>`(not (coalesce(a.inputs, '{}'::jsonb) ? 'heroBarCheckedAt') or coalesce((a.inputs->>'heroBarRules')::int, 1) < ${HERO_BAR_RULES})`)
    // the Croatian plans first (coordinator 12-01: the owner reviews the HR queue now)
    .orderBy(sql`case when a.inputs->'siteData'->'place'->>'country' = 'HR' then 0 else 1 end`)
    .orderBy(sql`${OFFER_PROGRESS_SQL} desc`)
    .orderBy("a.generated_at", "desc")
    .limit(limit)
    .execute();
  const started = Date.now();
  let looked = 0;
  let weak = 0;
  for (const r of rows) {
    if (Date.now() - started > budgetMs) break;
    if (!r.hero) continue;
    const v = await classifyPhotoUrl(r.hero).catch(() => null);
    if (!v) continue; // no verdict (no model, unreadable image): no claim, looked at again next time
    looked++;
    // the whole own-photo rule (media/ownHeroFit: the bar, then the hero views — owner 12-01, ADR-0534)
    let why = await ownHeroWhy(r.hero, v).catch(() => ownHeroBarWhy(v));
    // THE PHONE CROP ON THE PLACE (owner's mark 12-02, Nyírfás Motel „rossz kivágás”): the hero passes, but the page was
    // cut at an older focus (the busiest edge, a shed) — re-rendered at the current one (the refresh re-curates the focus)
    if (!why) {
      const now = await photoFocusX(r.hero).catch(() => null);
      const was = r.fx != null && r.fx !== "" ? Number(r.fx) : 50;
      if (now != null && Number.isFinite(was) && Math.abs(now - was) >= REFOCUS_MIN) why = `rossz kivágás: a mobil-nézet fókusza ${was} → ${now}`;
    }
    // A MORE INVITING OWN PHOTO WAITS (owner 12-02, „nagyon gagyi lett a főkép”): the hero passes, but another own photo of
    // the plan passing the bar ranks higher by REPICK_MARGIN — re-rendered, the curation then opens with that one
    if (!why) why = await betterOwnHeroWhy(r.hero, r.urls ?? []).catch(() => null);
    // AN OFFER ON THE OWNER'S PAGE STAYS (coordinator 12-02/12-03: „a régi terv marad a lapon, amíg az új át nem megy a
    // kapun … kivéve a jelölt (Hibás) leadeket”): a re-render takes the plan off the page until the gate judges it again,
    // so no rule bump of this sweep marks a plan already on the page — it stays as it is until the owner decides, the
    // reason is kept (heroRepickDeferred); a „Hibás” mark re-plans it anyway. Measured 12-03 on prod: 70 offers on the
    // page, 15 with a more inviting own photo, 1 failing an older rule under the current models — none drops.
    if (why && r.onPage) {
      await db
        .updateTable("mock_artifact")
        .set({ inputs: sql`coalesce(inputs, '{}'::jsonb) || ${JSON.stringify({ heroBarCheckedAt: new Date().toISOString(), heroBarRules: HERO_BAR_RULES, heroRepickDeferred: why })}::jsonb` as never })
        .where("id", "=", r.id)
        .execute();
      continue;
    }
    const patch = why ? { weakOwnHero: why } : { heroBarCheckedAt: new Date().toISOString(), heroBarRules: HERO_BAR_RULES };
    if (why) weak++;
    await db
      .updateTable("mock_artifact")
      .set({ inputs: sql`coalesce(inputs, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb` as never })
      .where("id", "=", r.id)
      .execute();
  }
  return { looked, weak };
}

/**
 * The lead's offer is on the owner's approval page (its row waits for the owner's Mehet with an approved plan, as
 * approvalQueue.listPendingApprovals reads it) and the owner has not marked it „Hibás” (fix_mark). Alias `d`.
 */
const ON_PAGE_UNMARKED_SQL = sql<boolean>`(d.status = 'held' and d.note in (${sql.join([...CHAIN_WAIT_NOTES])})
  and exists (select 1 from mock_artifact pm where pm.id = d.artifact_id and pm.status = 'approved')
  and not exists (select 1 from fix_mark fm where fm.lead_id = d.lead_id and fm.status in ('waiting', 'rule')))`;

/**
 * The owner approved THIS offer and it waits to be sent (approvalQueue.decideApproval: status 'queued', note
 * APPROVED_NOTE). Alias `d`. Not the bare ownerApproval stamp: it stays on a plan after a re-render made it stale and
 * put the offer back on the page (12-03, the owner's marks on Alfa / Mandala — 11-27 / 11-29 stamps, on the page again,
 * so the sweep skipped them).
 */
export const OWNER_APPROVED_ROW_NOTE = "tulaj jóváhagyta (jóváhagyó lap)";
const OFFER_OWNER_APPROVED_SQL = sql<boolean>`(d.status = 'queued' and d.note like ${OWNER_APPROVED_ROW_NOTE + "%"})`;

/** A reason of the appeal rule (heroAppeal.appealWhy, betterOwnHeroWhy) — the one an on-page offer is spared. */
export function isAppealWhy(why: string): boolean {
  return /^(gagyi, semmitmondó látvány|kevéssé vonzó fotó|van vonzóbb saját kép)/.test(why);
}

/** Why another own photo of the plan should open instead of `hero` (Hungarian, operator-facing), or null. */
async function betterOwnHeroWhy(hero: string, urls: readonly string[]): Promise<string | null> {
  const h = await heroAppeal(hero);
  if (!h) return null;
  const base = appealRank(h);
  // the plan's first dozen photos (the curation's candidates sit up front), each cached per URL
  for (const u of urls.slice(1, 13)) {
    const a = await heroAppeal(u).catch(() => null);
    if (!a || appealWhy(a) || appealRank(a) < base + REPICK_MARGIN) continue;
    const v = await classifyPhotoUrl(u).catch(() => null);
    if (v && passesOwnHeroBar(v)) return `van vonzóbb saját kép (${appealRank(a).toFixed(2)} > ${base.toFixed(2)})`;
  }
  return null;
}

/** How many waiting plans one firing looks at for a barren hero (a new town picture costs ~36 local CLIP runs). */
export const BARREN_BATCH = 40;
/** The hero-view rule's version on the waiting plans: 2 = + the scene flaws, the cable, the portrait strip, the library
 *  settlement, the city rule, the base hero after the bar (ADR-0534, 12-01). */
// 3 (owner 12-02, ADR-0541): a town hero shared by SHARED_HERO_TOWNS+ towns' sets, and a base hero the library no longer holds
// 4 (coordinator 12-03, „Rossz főkép” ×2): a base hero the library build marked grey / neutral, hazy or poor
// (scripts/stock-hero-regions.mts dullLandscapeWhy → StockEntry.heroBarren) — the owner's approved offers stay (ADR-0549)
// 5 (owner 12-03, Beregi — Tiszaújváros on a far hill picture): a base hero of another landscape unit or beyond the distance
// ceiling (engine/stock.stockHeroOutOfReach)
// 6 (owner 12-04, the Balatonfüred Tagore promenade on four other Balaton towns' pages): a townscape of the library opens only
// its own settlement's pages (StockEntry.town — engine/stock.baseHeroInReach)
// 7 (coordinator 12-06, the owner's rule of 11-23 made a machine rule): a base hero the library marked not EXCELLENT (the CLIP
// probe, scripts/stock-hero-regions.mts notExcellentWhy → StockEntry.heroBarren) — the owner's approved offers stay (ADR-0549)
// 8 (quality coordinator 12-06, QA: a sea picture on Trilj in the inland Cetina valley, the Zadar waterfront on island houses, a
// Balaton picture on Hegymagas off the shore): a base hero that breaks the water rule — a sea picture farther than 2 km from the
// sea, a lake picture farther than 2 km from its own lake's shore, another island's / the mainland's picture on an island lead
// (engine/stock.shoreRefusal, inside stockHeroOutOfReach) — the owner's approved offers stay (ADR-0549)
// 9 (rules 12, 12-08): a base hero the library's hero judge refused (scripts/stock-hero-regions.markJudged — the landscape
// judge + the tile defect scan: crane, mast, cable, watermark / date stamp, sign, cars, quarry; measured 12-08 blind on 24
// library landscapes: 16 bad on a full-size look) — the owner's approved offers stay (ADR-0549)
export const BARREN_RULES = 9;

/** A town picture's bytes at a CLIP-sized width (Commons: the 960 px thumbnail of the page's 1280 / 1920 px file). */
async function heroBytesOf(url: string): Promise<Buffer | null> {
  const u = /\/(?:1280|1920)px-/.test(url) ? url.replace(/\/(?:1280|1920)px-/, "/960px-").replace("//thumb.wikimedia.org/", "//upload.wikimedia.org/") : url;
  try {
    const r = await fetch(u, { headers: { "User-Agent": "citoviso-scraper/0.1 (+https://github.com/olaszferenc/citoviso)" }, signal: AbortSignal.timeout(20_000) });
    return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

/** The library landscape the page file opens on (the base hero is chosen at render time, the file holds it). */
async function baseHeroFileOf(rel: string | null): Promise<string | null> {
  if (!rel) return null;
  try {
    const html = await readFile(path.resolve(process.cwd(), rel), "utf8");
    return /(landscape-[a-z]+\/landscape-[a-z]+-[0-9a-f]+\.jpe?g)/.exec(html)?.[1] ?? null;
  } catch {
    return null;
  }
}

/**
 * BARE ROCK NEVER OPENS A WAITING PLAN (brief hero-kopar-szikla-vis, 2026-12-01 — the owner on /jovahagyas: „Vis
 * településnek a lead ormótlan nagy szikla a hőse” · „Makarska is még mindig egy hegy, és egy pici része a településből”).
 * A plan that PASSED the gate keeps its pass (MIN_ACCEPTED_PASS_VERSION), so the new rule reaches the ready offers here:
 * each waiting plan that opens on a TOWN picture or on the BASE HERO is looked at once (inputs.barrenCheckedAt), the
 * owner's page first:
 *   · base hero: the library file the page shows carries the rule's mark (StockEntry.heroBarren — the render now takes
 *     the next landscape of the lead's kind);
 *   · town hero: measured with the rule (heroRegions.barrenHeroWhy, the page's focus point); a barren one is marked in
 *     the town's set (TownPick.barren — it opens no page of the town any more) and the plan gets the town re-pick
 *     (townRepickDue — the refresh takes the town's next picture, else the base hero).
 * A barren plan gets inputs.barrenHero: no longer current, the refresh re-renders it, the gate judges it again.
 */
/** Rules 13: the hero is a PROVEN picture of its town in a stored set (the category / article / own-town rule). */
async function townHeroProven(url: string): Promise<boolean> {
  const r = await sql<{ p: boolean }>`select exists (select 1 from town_photo_set s, jsonb_array_elements(s.heroes) h
    where h->>'url' = ${url} and coalesce((h->>'proven')::boolean, false)) as p`.execute(db);
  return r.rows[0]?.p === true;
}

/** Rules 13: the structure flaw does not apply to a proven town picture — a mark of it set before the rule is lifted. */
export async function liftProvenStructureMarks(): Promise<number> {
  const r = await sql`update town_photo_set set heroes = (
      select jsonb_agg(case when coalesce((e.h->>'proven')::boolean, false) and e.h->>'barren' like ${FLAW_STRUCTURE_HU + "%"}
        then e.h - 'barren' else e.h end order by e.n)
      from jsonb_array_elements(heroes) with ordinality as e(h, n))
    where exists (select 1 from jsonb_array_elements(heroes) h
      where coalesce((h->>'proven')::boolean, false) and h->>'barren' like ${FLAW_STRUCTURE_HU + "%"})`.execute(db);
  return Number(r.numAffectedRows ?? 0);
}

export async function markBarrenHeroPlans(budgetMs: number, limit = BARREN_BATCH): Promise<{ looked: number; barren: number }> {
  if (budgetMs <= 0 || !photoKindAvailable()) return { looked: 0, barren: 0 };
  await liftProvenStructureMarks();
  const rows = await db
    .selectFrom("outreach_dispatch as d")
    .innerJoin("mock_artifact as a", "a.lead_id", "d.lead_id")
    .innerJoin("lead as l", "l.id", "d.lead_id")
    .select([
      "a.id as id",
      "a.path as path",
      sql<string | null>`a.inputs->'siteData'->'townPhoto'->>'url'`.as("town"),
      sql<string | null>`a.inputs->'siteData'->'townPhoto'->>'pageUrl'`.as("townPage"),
      sql<string | null>`a.inputs->'siteData'->'townPhoto'->>'focusX'`.as("fx"),
      sql<string | null>`a.inputs->'siteData'->'townPhoto'->>'focusY'`.as("fy"),
      sql<string | null>`a.inputs->'siteData'->'townPhoto'->'pick'->>'tier'`.as("tier"),
      sql<string | null>`a.inputs->'siteData'->>'townStyle'`.as("style"),
      sql<boolean>`coalesce(jsonb_array_length(case when jsonb_typeof(a.inputs->'siteData'->'photos') = 'array' then a.inputs->'siteData'->'photos' end), 0) = 0`.as("noOwn"),
      sql<boolean>`coalesce(a.inputs->'siteData'->>'ownHeroBelowBar', '') = 'true'`.as("belowBar"),
      sql<string | null>`a.inputs->'siteData'->'place'->>'country'`.as("country"),
      sql<string | null>`a.inputs->'siteData'->'place'->>'city'`.as("city"),
      sql<string | null>`a.inputs->'siteData'->'geo'->>'lat'`.as("lat"),
      sql<string | null>`a.inputs->'siteData'->'geo'->>'lon'`.as("lon"),
      sql<string | null>`(select t.stats->>'wikidata' from town_photo_set t
        where t.country = a.inputs->'siteData'->'place'->>'country' and t.city = a.inputs->'siteData'->'place'->>'city' limit 1)`.as("wikidata"),
      // the town's population from its set: null = no set; -1 = the set does not store it yet (picked before 12-01)
      sql<number | null>`(select coalesce((t.stats->>'population')::numeric, -1) from town_photo_set t
        where t.country = a.inputs->'siteData'->'place'->>'country' and t.city = a.inputs->'siteData'->'place'->>'city' limit 1)`.as("population"),
    ])
    .where("d.status", "in", ["queued", "held"])
    .where(CHAIN_ROWS)
    .where(sql<boolean>`a.status <> 'rejected'`)
    .where(MOCK_CURRENT_GENERATOR_SQL)
    // the owner's Mehet stands (coordinator 12-03): no plan of an offer the owner approved (ownerApproval on any of its plans)
    .where(sql<boolean>`not exists (select 1 from mock_artifact oa where oa.lead_id = a.lead_id and oa.status <> 'rejected'
      and ${ownerApprovalLiveOf("oa")})`)
    // …the base hero ALSO when the own photos fell below the opening bar (ownHeroBelowBar — 12-01, Split: such a plan carried
    // no baseHero mark and was never looked at)
    .where(sql<boolean>`(a.inputs->'siteData'->'townPhoto' is not null or a.inputs->>'baseHero' = 'true' or coalesce(a.inputs->'siteData'->>'ownHeroBelowBar', '') = 'true')`)
    // looked at once per rule version (BARREN_RULES): a plan passed under an older rule is looked at again
    .where(sql<boolean>`(not (coalesce(a.inputs, '{}'::jsonb) ? 'barrenCheckedAt') or coalesce((a.inputs->>'barrenRules')::int, 1) < ${BARREN_RULES})`)
    .orderBy(sql`case when a.inputs->'siteData'->'place'->>'country' = 'HR' then 0 else 1 end`)
    .orderBy(sql`${OFFER_PROGRESS_SQL} desc`)
    .orderBy("a.generated_at", "desc")
    .limit(limit)
    .execute();
  const started = Date.now();
  const barrenFiles = new Map(stockLibrary().filter((e) => e.heroBarren).map((e) => [e.file, e.heroBarren!] as const));
  const libraryFiles = new Set(stockLibrary().map((e) => e.file));
  const memo = new Map<string, string | null>();
  let looked = 0;
  let barren = 0;
  for (const r of rows) {
    if (Date.now() - started > budgetMs) break;
    let why: string | null = null;
    let town = false;
    if (r.town) {
      const key = `${r.town}|${r.fx ?? ""}|${r.fy ?? ""}|${r.tier ?? ""}|${r.style ?? ""}`;
      // ONE PICTURE, MANY TOWNS (owner 12-02, ADR-0541): a hero of SHARED_HERO_TOWNS+ towns' sets stands for none of them
      const shared = await townsSharingHero(r.townPage ?? undefined);
      if (shared >= SHARED_HERO_TOWNS) memo.set(key, `${shared} különböző település közös nyitóképe — egyiknek sem jellemző`);
      if (!memo.has(key)) {
        const b = await heroBytesOf(r.town);
        if (!b) continue; // unreadable now: no claim, looked at again next time
        const fx = r.fx != null ? Number(r.fx) : undefined;
        const fy = r.fy != null ? Number(r.fy) : undefined;
        // rules 13 (12-12, Siófok / Budapest / Gyula: the picker's proven hero was marked barren here under the nameless-place
        // structure rule, and the town's waiting plans stayed waiting): a PROVEN town picture is measured with the picker's rule
        const tier = (r.tier ?? "town") === "town" ? "town" : r.style === "mediterranean" ? "coast" : "landscape";
        const proven = tier === "town" && (await townHeroProven(r.town));
        memo.set(key, await barrenHeroWhy(b, tier, fx, fy, { proven }).catch(() => null));
      }
      why = memo.get(key) ?? null;
      town = why != null;
      if (town) {
        // the town's set: the picture opens no page of the town any more (townCurated.townHeroesOnly reads the mark)
        // …and the set goes back to the upgrade lane (stats.rules 0 < TOWN_PICK_RULES): the town is picked again under the
        // rule (the picker measures it too, the judge sees the full-screen crop) — its next good picture may open the page.
        await sql`update town_photo_set set stats = stats || '{"rules": 0}'::jsonb, heroes = (
            select jsonb_agg(case when e.h->>'url' = ${r.town} then e.h || jsonb_build_object('barren', ${why}::text) else e.h end order by e.n)
            from jsonb_array_elements(heroes) with ordinality as e(h, n))
          where heroes @> jsonb_build_array(jsonb_build_object('url', ${r.town}::text))`.execute(db);
      }
    } else if (r.noOwn || r.belowBar) {
      const file = await baseHeroFileOf(r.path);
      if (!file) continue;
      why = barrenFiles.get(file) ?? null;
      // 12-02 (owner, ADR-0541): a landscape taken out of the library (manifest „retired”) opens no page — re-rendered with the next
      if (!why && !libraryFiles.has(file)) why = "kivezetett tartalék tájkép (a készlet már nem tartalmazza)";
      // 12-03 (owner: Beregi, Tiszaújváros — a hill picture from hundreds of km away): a library landscape of another landscape
      // unit, or beyond the distance ceiling, never opens — re-rendered (its own unit's picture, or it waits for a picture)
      if (!why) {
        const geo = r.lat != null && r.lon != null && Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lon)) ? { lat: Number(r.lat), lon: Number(r.lon) } : undefined;
        why = stockHeroOutOfReach(file, { ...(geo ? { geo } : {}), place: { country: r.country ?? undefined } });
      }
      // a CITY opens on a townscape, never on a library landscape (12-01, Split — the render gate's rule): the town is picked
      // again (the plan's town re-pick); with no townscape the gate holds the plan
      let pop = r.population != null ? Number(r.population) : 0;
      if (!why && pop < 0) {
        // the set was picked before the population was stored: one Wikidata request fills it (no re-pick); no answer → no
        // claim, the plan is looked at again next time
        const n = r.wikidata ? await wikidataPopulation(r.wikidata) : 0;
        if (n == null) continue;
        await sql`update town_photo_set set stats = stats || jsonb_build_object('population', ${n}::numeric)
          where country = ${r.country} and city = ${r.city} and not (stats ? 'population')`.execute(db);
        pop = n;
      }
      if (pop >= CITY_POPULATION_MIN) {
        why = `városnál tájkép (minta) a nyitókép (lakosság ${pop})`;
        town = true;
      }
    }
    looked++;
    const patch = why ? { barrenHero: why, ...(town ? { townRepickDue: true } : {}) } : { barrenCheckedAt: new Date().toISOString(), barrenRules: BARREN_RULES };
    if (why) barren++;
    await db
      .updateTable("mock_artifact")
      .set({ inputs: sql`coalesce(inputs, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb` as never })
      .where("id", "=", r.id)
      .execute();
  }
  return { looked, barren };
}

/** Bump when the signage rule (media/signage.ts) changes: every stored town picture is looked at again. */
export const SIGN_RULES = 1;
/** How many town sets one dispatcher firing looks at most (≤ 12 pictures a set, one CLIP run each). */
export const SIGN_BATCH_SETS = 40;
/** The pause after each picture request, and the misses in a row that end the firing's look (Commons 429). */
const SIGN_PAUSE_MS = 700;
const SIGN_MISS_STOP = 3;

/**
 * NO CAMPAIGN BANNER ON A PAGE (quality coordinator 12-06, Illaberek Panzió / Eger: a „Habis László · FIDESZ-KDNP” banner
 * across Jókai utca in the band picture — a stored town picture, on more pages than one). The signage rule (signage.ts)
 * judges a picture when the town is picked (townPick.townVerdict) and on the gate; the pictures ALREADY STORED reach it here:
 *   ① the sets: every stored town picture (heroes and gallery) is looked at once per SIGN_RULES — the towns of the owner's
 *     page first, then the towns of waiting plans, then the rest; a picture with signage is marked in its set
 *     (TownPick.sign — townCurated.townHeroesOnly gives it to no page) and the set records stats.signRules;
 *   ② the plans: every waiting plan that shows a marked picture (town hero or town gallery) gets it in inputs.deadPhotos
 *     and the town re-pick (townRepickDue) — the refresh drops it and takes the town's next picture, the owner's page
 *     first (the refresh's order). An owner-approved plan is re-rendered too (deadPhotos breaks MOCK_OWNER_KEPT_SQL), but
 *     his Mehet is carried to the new file (inputs.signageSwap → refreshMock) and, past the machine gate, the offer goes on
 *     to the send queue (coordinator 12-06, as the owner decided for Baracs Puszta);
 *   ③ the plans on links that went out: the sent-plan refresher takes them again, same link, no new letter.
 * A picture whose bytes do not come is looked at the next time (no stamp for its set).
 */
export async function markSignagePictures(budgetMs: number, limit = SIGN_BATCH_SETS): Promise<{ sets: number; looked: number; signs: number; plans: number; sent: number }> {
  const out = { sets: 0, looked: 0, signs: 0, plans: 0, sent: 0 };
  if (budgetMs <= 0 || !photoKindAvailable()) return out;
  const started = Date.now();
  const sets = await sql<{ country: string; city_key: string; heroes: unknown; gallery: unknown }>`
    with w as (
      select a.inputs->'siteData'->'place'->>'country' as country, a.inputs->'siteData'->'place'->>'city' as city,
             max(case when a.inputs->'renderGate'->>'verdict' = 'pass' then 2 else 1 end) as tier
        from outreach_dispatch d join mock_artifact a on a.lead_id = d.lead_id
       where d.status in ('queued', 'held') and a.status <> 'rejected'
       group by 1, 2)
    select s.country, s.city_key, s.heroes, s.gallery
      from town_photo_set s left join w on w.country = s.country and w.city = s.city
     where coalesce((s.stats->>'signRules')::int, 0) < ${SIGN_RULES}
       and (jsonb_array_length(s.heroes) + jsonb_array_length(s.gallery)) > 0
     order by coalesce(w.tier, 0) desc, s.picked_at desc
     limit ${limit}`.execute(db);
  const memo = new Map<string, string | null>();
  // Commons answers 429 to a burst (measured 12-06 on prod: 3 requests at a time → 1 985 of 2 780 refused): one at a
  // time, a pause after each, and the firing stops after SIGN_MISS_STOP misses in a row (the next firing goes on)
  let misses = 0;
  for (const s of sets.rows) {
    if (Date.now() - started > budgetMs || misses >= SIGN_MISS_STOP) break;
    const pics = [...((s.heroes ?? []) as { url?: string; sign?: string; proven?: boolean }[]), ...((s.gallery ?? []) as { url?: string; sign?: string; proven?: boolean }[])];
    let complete = true;
    for (const p of pics) {
      if (!p.url || p.sign) continue;
      if (!memo.has(p.url)) {
        const b = await heroBytesOf(p.url);
        await new Promise((r) => setTimeout(r, SIGN_PAUSE_MS));
        if (!b) {
          complete = false;
          if (++misses >= SIGN_MISS_STOP) break;
          continue;
        }
        misses = 0;
        out.looked++;
        // rules 13: a proven picture of the town may carry its building's own name (the same bar as the picker's)
        memo.set(p.url, signageWhy(await clipImageEmbedding(b).catch(() => null), p.proven ? SIGNAGE_MAX + PROVEN_SIGN_EXTRA : SIGNAGE_MAX));
      }
      const why = memo.get(p.url);
      if (!why) continue;
      out.signs++;
      for (const col of ["heroes", "gallery"] as const)
        await sql`update town_photo_set set ${sql.ref(col)} = (
            select jsonb_agg(case when e.h->>'url' = ${p.url} then e.h || jsonb_build_object('sign', ${why}::text) else e.h end order by e.n)
            from jsonb_array_elements(${sql.ref(col)}) with ordinality as e(h, n))
          where country = ${s.country} and city_key = ${s.city_key}
            and ${sql.ref(col)} @> jsonb_build_array(jsonb_build_object('url', ${p.url}::text))`.execute(db);
    }
    if (!complete) continue;
    out.sets++;
    await sql`update town_photo_set set stats = stats || jsonb_build_object('signRules', ${SIGN_RULES}::int)
      where country = ${s.country} and city_key = ${s.city_key}`.execute(db);
  }
  // ② the waiting plans that show a marked picture (any set's mark — one picture serves several towns)
  const plans = await sql<{ id: string; urls: string[] }>`
    with m as (select distinct e.h->>'url' as u from town_photo_set t,
                 jsonb_array_elements(t.heroes || t.gallery) as e(h) where e.h ? 'sign')
    select a.id, array_agg(distinct m.u) as urls
      from outreach_dispatch d join mock_artifact a on a.lead_id = d.lead_id
      join m on m.u = a.inputs->'siteData'->'townPhoto'->>'url'
             or a.inputs->'siteData'->'townGallery' @> jsonb_build_array(jsonb_build_object('url', m.u))
     where d.status in ('queued', 'held') and a.status <> 'rejected'
       and not (coalesce(a.inputs->'deadPhotos', '[]'::jsonb) @> to_jsonb(array[m.u]))
     group by a.id`.execute(db);
  for (const p of plans.rows) {
    out.plans++;
    await sql`update mock_artifact set inputs = coalesce(inputs, '{}'::jsonb)
        || jsonb_build_object('deadPhotos', (select coalesce(jsonb_agg(distinct x), '[]'::jsonb)
             from jsonb_array_elements(coalesce(inputs->'deadPhotos', '[]'::jsonb) || ${JSON.stringify(p.urls)}::jsonb) as x),
           'townRepickDue', true, 'signageSwap', true)
      where id = ${p.id}`.execute(db);
  }
  // ③ the plans on links that WENT OUT (coordinator 12-06): the sent-plan refresher (sentPlanRefresh, same link, same file,
  // no new letter) takes them again — the marked picture in deadPhotos, its stamp cleared so the plan is due. The sent
  // condition is sentPlanRefresh.SENT_PROSPECT_SQL (not imported: that module imports this one).
  const sent = await sql<{ id: string; urls: string[] }>`
    with m as (select distinct e.h->>'url' as u from town_photo_set t,
                 jsonb_array_elements(t.heroes || t.gallery) as e(h) where e.h ? 'sign'),
    s as (select pr.mock_artifact_id as aid from prospect pr
            where (pr.email_sent_at is not null or pr.sms_sent_at is not null or pr.mms_sent_at is not null or pr.sent_at is not null)
              and pr.archived_at is null and pr.unsubscribed_at is null and pr.status <> 'converted' and pr.mock_artifact_id is not null
          union
          select v.mock_artifact_id from prospect pr join prospect_variant v on v.prospect_id = pr.id
            where (pr.email_sent_at is not null or pr.sms_sent_at is not null or pr.mms_sent_at is not null or pr.sent_at is not null)
              and pr.archived_at is null and pr.unsubscribed_at is null and pr.status <> 'converted')
    select a.id, array_agg(distinct m.u) as urls
      from s join mock_artifact a on a.id = s.aid
      join m on m.u = a.inputs->'siteData'->'townPhoto'->>'url'
             or a.inputs->'siteData'->'townGallery' @> jsonb_build_array(jsonb_build_object('url', m.u))
     where not (coalesce(a.inputs->'deadPhotos', '[]'::jsonb) @> to_jsonb(array[m.u]))
     group by a.id`.execute(db);
  for (const p of sent.rows) {
    out.sent++;
    await sql`update mock_artifact set inputs = coalesce(inputs, '{}'::jsonb)
        || jsonb_build_object('deadPhotos', (select coalesce(jsonb_agg(distinct x), '[]'::jsonb)
             from jsonb_array_elements(coalesce(inputs->'deadPhotos', '[]'::jsonb) || ${JSON.stringify(p.urls)}::jsonb) as x),
           'townRepickDue', true,
           'sentRefresh', coalesce(inputs->'sentRefresh', '{}'::jsonb) || '{"stamp": "", "tries": 0}'::jsonb)
      where id = ${p.id}`.execute(db);
  }
  return out;
}

/** The cross-lead sweep's log (one line a run, about hourly) — the QA-3 „before / after” counts are read from it. */
export const CROSS_LEAD_SWEEP_LOG = "sites/_outreach-shots/_crosslead-sweep.jsonl";
/** Minutes between two sweeps (the index is ~1 s, the plans ~2 s on prod). */
export const CROSS_LEAD_SWEEP_MIN = 55;

/** Plan photo as the sweep reads it from the stored siteData. */
interface SweepPhoto {
  readonly url?: string;
  readonly dhash?: string;
  readonly okOpening?: boolean;
  readonly okBand?: boolean;
  readonly okContact?: boolean;
  readonly notCard?: boolean;
}

/**
 * The photos of a stored plan that OPEN it or may FILL A SECTION SLOT (pure): the first own photo when it opens (no town
 * picture, not below the opening bar — refusedHero.planHeroUrl), and every later one carrying a slot mark that is not
 * sent to the gallery's end (notCard). After the re-render a cross-lead photo carries no mark and notCard: not again.
 */
export function slotPhotosOf(photos: readonly SweepPhoto[], opensOnTown: boolean): { url: string; dhash?: string }[] {
  return photos
    .filter((p, i) => typeof p.url === "string" && (i === 0 ? !opensOnTown : !p.notCard && (p.okOpening === true || p.okBand === true || p.okContact === true)))
    .map((p) => ({ url: p.url!, ...(p.dhash ? { dhash: p.dhash } : {}) }));
}

/**
 * THE SAME „OWN” PHOTO IN ANOTHER LEAD'S SOURCE, ON THE STORED PLANS (quality coordinator 12-06, QA-3 — crossLeadPhoto.ts):
 * about hourly, every plan waiting in the chain (queued / held rows; the owner's page included, counted apart) and every
 * plan on a link that went out is looked at: a photo opening it or fit for a section slot that another lead's source
 * carries too (and the two leads are not proven one owner) puts the plan in the re-render — the photo in inputs.deadPhotos
 * (the existing re-render trigger: no longer current, the owner's kept hero released), inputs.crossLeadSwap (the owner's
 * Mehet is carried to the new file, as with the banner swap — refreshMock, regateStaleQueue), and for a sent plan the
 * sent-plan refresher's stamp cleared (same link, same file, no new letter). The curation then gives that photo no hero and
 * no slot (photoCurate). Returns the run's counts (null: not due yet), also appended to CROSS_LEAD_SWEEP_LOG.
 */
export async function markCrossLeadPlans(now = new Date(), file = CROSS_LEAD_SWEEP_LOG): Promise<{ at: string; rules: number; plans: number; page: number; waiting: number; sent: number; marked: number } | null> {
  const abs = path.resolve(process.cwd(), file);
  if (existsSync(abs)) {
    const last = readFileSync(abs, "utf8").trim().split("\n").pop();
    const at = last ? Date.parse((JSON.parse(last) as { at?: string }).at ?? "") : NaN;
    if (Number.isFinite(at) && now.getTime() - at < CROSS_LEAD_SWEEP_MIN * 60_000) return null;
  }
  const ix = await crossLeadIndex();
  // the sent condition is sentPlanRefresh.SENT_PROSPECT_SQL (not imported: that module imports this one)
  const rows = await sql<{ id: string; lead_id: string; page: boolean; waiting: boolean; sent: boolean; photos: unknown; town: boolean; below: boolean; dead: unknown }>`
    with w as (select a.id, bool_or(${ON_OWNER_PAGE_SQL}) as page
                 from outreach_dispatch d join mock_artifact a on a.lead_id = d.lead_id
                where d.status in ('queued', 'held') and a.status <> 'rejected' group by a.id),
    s as (select pr.mock_artifact_id as aid from prospect pr
            where (pr.email_sent_at is not null or pr.sms_sent_at is not null or pr.mms_sent_at is not null or pr.sent_at is not null)
              and pr.archived_at is null and pr.unsubscribed_at is null and pr.status <> 'converted' and pr.mock_artifact_id is not null
          union
          select v.mock_artifact_id from prospect pr join prospect_variant v on v.prospect_id = pr.id
            where (pr.email_sent_at is not null or pr.sms_sent_at is not null or pr.mms_sent_at is not null or pr.sent_at is not null)
              and pr.archived_at is null and pr.unsubscribed_at is null and pr.status <> 'converted')
    select a.id, a.lead_id::text as lead_id, coalesce(w.page, false) as page, w.id is not null as waiting,
           ss.aid is not null as sent,
           a.inputs->'siteData'->'photos' as photos, a.inputs->'siteData'->'townPhoto' is not null as town,
           coalesce(a.inputs->'siteData'->>'ownHeroBelowBar', '') = 'true' as below, coalesce(a.inputs->'deadPhotos', '[]'::jsonb) as dead
      from mock_artifact a left join w on w.id = a.id left join (select distinct aid from s) ss on ss.aid = a.id
     where a.status <> 'rejected' and a.lead_id is not null and (w.id is not null or ss.aid is not null)`.execute(db);
  const out = { at: now.toISOString(), rules: CROSS_LEAD_RULES, plans: rows.rows.length, page: 0, waiting: 0, sent: 0, marked: 0 };
  for (const r of rows.rows) {
    const photos = (Array.isArray(r.photos) ? r.photos : []) as SweepPhoto[];
    const dead = new Set((Array.isArray(r.dead) ? r.dead : []).map(String));
    const hits = [...crossLeadOf(ix, r.lead_id, slotPhotosOf(photos, r.town || r.below)).keys()].filter((u) => !dead.has(u));
    if (!hits.length) continue;
    if (r.page) out.page++;
    if (r.waiting) out.waiting++;
    if (r.sent) out.sent++;
    await sql`update mock_artifact set inputs = coalesce(inputs, '{}'::jsonb)
        || jsonb_build_object('deadPhotos', (select coalesce(jsonb_agg(distinct x), '[]'::jsonb)
             from jsonb_array_elements(coalesce(inputs->'deadPhotos', '[]'::jsonb) || ${JSON.stringify(hits)}::jsonb) as x),
           'crossLeadSwap', true)
        || (case when ${r.sent} then jsonb_build_object('sentRefresh', coalesce(inputs->'sentRefresh', '{}'::jsonb) || '{"stamp": "", "tries": 0}'::jsonb)
                 else '{}'::jsonb end)
      where id = ${r.id}`.execute(db);
    out.marked++;
  }
  mkdirSync(path.dirname(abs), { recursive: true });
  appendFileSync(abs, `${JSON.stringify(out)}\n`);
  return out;
}

/** The own-opening restore sweep's log (one line a firing that looked at plans) — its „before / after” counts are read from it. */
export const OWN_HERO_RESTORE_LOG = "sites/_outreach-shots/_own-hero-restore.jsonl";
/** The restore rule's version on the stored plans. */
export const OWN_HERO_RESTORE_RULES = 1;
/**
 * The state a plan was looked at in (inputs.ownHeroRestoreKey, pure): the rule's version and the opening it had — its town
 * picture, or the base hero. A plan is looked at again only when that changes (a later retry gave it a town picture); a
 * restored plan that fails the gate and takes the same town way again is not flipped twice.
 */
export function ownHeroRestoreKey(town: string | null | undefined): string {
  return `${OWN_HERO_RESTORE_RULES}|${town ?? "base"}`;
}
/** How many plans one firing looks at at most (the curation reads cached verdicts: ~0.5 s a plan, more for a new photo). */
export const OWN_HERO_RESTORE_BATCH = 40;

/**
 * Does today's curation give the opening back to an own photo (pure)? The curated first photo passes every opening rule
 * (`belowBar` false: photoCurate's bar + hero views + appeal), it is not a picture the render gate's retry took out before
 * (`excluded`, sizeless keys), and on a town-picture page with fewer own photos than the country's minimum it also keeps the
 * opening there (`keepsOpening`: townHero.ownHeroKeepsOpening — the generator's own few-photo rule).
 */
export function ownOpeningRestores(p: {
  readonly belowBar: boolean;
  readonly first: string | undefined;
  readonly excluded: ReadonlySet<string>;
  readonly town: boolean;
  readonly count: number;
  readonly min: number;
  readonly keepsOpening: boolean;
}): boolean {
  if (p.belowBar || !p.first || p.excluded.has(sizelessPhotoKey(p.first))) return false;
  return !p.town || p.count >= p.min || p.keepsOpening;
}

/**
 * AN EXCELLENT OWN PHOTO OPENS BEFORE THE LIBRARY (quality coordinator 12-07, QA bf48b136 — the diagnosis: on prod 93 live
 * plans opened on a town / library picture while an own photo of the page passed every opening rule; the deployed curation
 * would open 83 of them on the own photo today). How they got there: the chain's retry took the town way for a failed
 * opening (chainSupply „town”, TOWN_HERO_FALLBACK — the failed pictures left, the next own photo was never offered), or the
 * plan was curated under an older verdict; and nothing ever gave the opening back — the refresh keeps a stored town picture.
 * The sweep: every waiting plan (queued / held) and every plan on a link that went out, opening on the town's picture or on
 * the base hero (ownHeroBelowBar) with own photos, is looked at once per state (ownHeroRestoreKey). When ownOpeningRestores says
 * so, the plan is re-rendered: the town picture in inputs.deadPhotos (the refresh drops it; no town picture → the existing
 * re-render trigger alone), the retry record cleared (a page that fails the gate again may take the town way once more —
 * never a loop: the plan is not looked at again in the same state), inputs.ownHeroRestore (the owner's Mehet is carried to
 * the new file, as with the banner swap — refreshMock, regateStaleQueue), and for a sent plan the sent-plan refresher's
 * stamp cleared (same link, same file, no new letter). The curation then opens the page on the own photo.
 */
export async function markOwnHeroRestorePlans(budgetMs: number, limit = OWN_HERO_RESTORE_BATCH, file = OWN_HERO_RESTORE_LOG): Promise<{ looked: number; restored: number; page: number; waiting: number; sent: number }> {
  const out = { looked: 0, restored: 0, page: 0, waiting: 0, sent: 0 };
  if (budgetMs <= 0 || !photoKindAvailable()) return out;
  const started = Date.now();
  // the sent condition is sentPlanRefresh.SENT_PROSPECT_SQL (not imported: that module imports this one)
  const rows = await sql<{ id: string; lead_id: string; name: string | null; page: boolean; waiting: boolean; sent: boolean; photos: unknown; town: string | null; transport: unknown; excluded: unknown; country: string | null }>`
    with w as (select a.id, bool_or(${ON_OWNER_PAGE_SQL}) as page
                 from outreach_dispatch d join mock_artifact a on a.lead_id = d.lead_id
                where d.status in ('queued', 'held') and a.status <> 'rejected' group by a.id),
    s as (select pr.mock_artifact_id as aid from prospect pr
            where (pr.email_sent_at is not null or pr.sms_sent_at is not null or pr.mms_sent_at is not null or pr.sent_at is not null)
              and pr.archived_at is null and pr.unsubscribed_at is null and pr.status <> 'converted' and pr.mock_artifact_id is not null
          union
          select v.mock_artifact_id from prospect pr join prospect_variant v on v.prospect_id = pr.id
            where (pr.email_sent_at is not null or pr.sms_sent_at is not null or pr.mms_sent_at is not null or pr.sent_at is not null)
              and pr.archived_at is null and pr.unsubscribed_at is null and pr.status <> 'converted')
    select a.id, a.lead_id::text as lead_id, coalesce(w.page, false) as page, w.id is not null as waiting, ss.aid is not null as sent,
           a.inputs->'siteData'->'photos' as photos, a.inputs->'siteData'->'townPhoto'->>'url' as town,
           a.inputs->'photoTransport' as transport, a.inputs->'gateRetry'->'excluded' as excluded,
           a.inputs->'siteData'->>'country' as country, a.inputs->'siteData'->>'name' as name
      from mock_artifact a left join w on w.id = a.id left join (select distinct aid from s) ss on ss.aid = a.id
     where a.status <> 'rejected' and a.lead_id is not null and (w.id is not null or ss.aid is not null)
       and (a.inputs->'siteData'->'townPhoto' is not null or coalesce(a.inputs->'siteData'->>'ownHeroBelowBar', '') = 'true')
       and jsonb_typeof(a.inputs->'siteData'->'photos') = 'array' and jsonb_array_length(a.inputs->'siteData'->'photos') > 0
       and not (coalesce(a.inputs, '{}'::jsonb) ? 'deadPhotos')
       and coalesce(a.inputs->>'ownHeroRestoreKey', '') <> (${String(OWN_HERO_RESTORE_RULES)} || '|' || coalesce(a.inputs->'siteData'->'townPhoto'->>'url', 'base'))
     order by coalesce(w.page, false) desc, a.generated_at desc
     limit ${limit}`.execute(db);
  for (const r of rows.rows) {
    if (Date.now() - started > budgetMs) break;
    const photos = ((Array.isArray(r.photos) ? r.photos : []) as Photo[]).filter((p) => typeof p?.url === "string");
    if (!photos.length) continue;
    // the retry's excluded pictures are recorded as served (proxy) URLs: their sources through the plan's transport list
    const served = new Map(((Array.isArray(r.transport) ? r.transport : []) as { served?: string; source?: string }[]).filter((t) => t.served && t.source).map((t) => [t.served!, t.source!] as const));
    const excluded = new Set(((Array.isArray(r.excluded) ? r.excluded : []) as unknown[]).map(String).flatMap((u) => [u, served.get(u) ?? u]).map((u) => sizelessPhotoKey(u)));
    const pin = await getHeroPin(r.lead_id).catch(() => null);
    const c = await curateMockPhotos(photos, { pinnedUrl: pin?.url ?? null, leadId: r.lead_id, leadName: r.name });
    const first = c.photos[0]?.url;
    const min = countryConfigSync(r.country ?? (await countryOfLead(r.lead_id).catch(() => null)))?.dispatch.minOwnPhotos ?? DEFAULT_MIN_OWN_PHOTOS;
    const town = r.town != null;
    const keepsOpening = town && first && c.photos.length < min && !c.heroBelowBar ? await ownHeroKeepsOpening(first) : false;
    const restores = ownOpeningRestores({ belowBar: c.heroBelowBar, first, excluded, town, count: c.photos.length, min, keepsOpening });
    out.looked++;
    if (!restores) {
      await sql`update mock_artifact set inputs = coalesce(inputs, '{}'::jsonb) || jsonb_build_object('ownHeroRestoreKey', ${ownHeroRestoreKey(r.town)}::text) where id = ${r.id}`.execute(db);
      continue;
    }
    out.restored++;
    if (r.page) out.page++;
    if (r.waiting) out.waiting++;
    if (r.sent) out.sent++;
    await sql`update mock_artifact set inputs = (coalesce(inputs, '{}'::jsonb) - 'gateRetry')
        || jsonb_build_object('deadPhotos', ${JSON.stringify(town ? [r.town] : [])}::jsonb, 'ownHeroRestore', true,
             'ownHeroRestoreKey', ${ownHeroRestoreKey(r.town)}::text, 'ownHeroRestored', jsonb_build_object('at', now(), 'url', ${first!}::text))
        || (case when ${r.sent} then jsonb_build_object('sentRefresh', coalesce(inputs->'sentRefresh', '{}'::jsonb) || '{"stamp": "", "tries": 0}'::jsonb)
                 else '{}'::jsonb end)
      where id = ${r.id}`.execute(db);
  }
  if (out.looked) {
    const abs = path.resolve(process.cwd(), file);
    mkdirSync(path.dirname(abs), { recursive: true });
    appendFileSync(abs, `${JSON.stringify({ at: new Date().toISOString(), rules: OWN_HERO_RESTORE_RULES, ...out })}\n`);
  }
  return out;
}

/** The foreign-sign sweep's log (one line a firing that looked at plans). */
export const FOREIGN_SIGN_LOG = "sites/_outreach-shots/_foreign-sign.jsonl";
/** How many plans one firing looks at at most (a new picture's scene text is ~1.5–4 s on the box, a read one is cached). */
export const FOREIGN_SIGN_BATCH = 40;

/**
 * The opening picture a stored plan shows, as the foreign-sign rule judges it (pure): the town's picture (judged as nobody's),
 * else the first own photo unless the plan opens below the bar (the base hero; the library carries its own mark).
 */
export function signOpeningOf(sd: { townPhoto?: { url?: unknown } | null; ownHeroBelowBar?: unknown; photos?: readonly { url?: unknown }[] | null } | null | undefined): { url: string; own: boolean } | null {
  if (!sd) return null;
  if (typeof sd.townPhoto?.url === "string") return { url: sd.townPhoto.url, own: false };
  const u = sd.ownHeroBelowBar === true ? undefined : sd.photos?.[0]?.url;
  return typeof u === "string" ? { url: u, own: true } : null;
}

/**
 * ANOTHER BUSINESS'S SIGN NEVER OPENS A PAGE, ON THE STORED PLANS (quality coordinator 12-07 — media/foreignSign.ts): every
 * waiting plan (queued / held) and every plan on a link that went out is looked at once per opening picture and rule
 * version (inputs.foreignSignKey); the scene text of its opening is read (and cached — the render gate's backstop reads only
 * the cache). A foreign sign puts the plan in the re-render: an own photo → the curation gives the opening to the next own
 * photo passing every rule, else the ladder (the trigger: inputs.deadPhotos present, empty); a town picture → listed in
 * inputs.deadPhotos with the town re-pick, as for a campaign banner. inputs.foreignSignSwap carries the owner's Mehet to the
 * new file (refreshMock, regateStaleQueue); a sent plan's refresher stamp is cleared (same link, same file, no new letter).
 */
export async function markForeignSignPlans(budgetMs: number, limit = FOREIGN_SIGN_BATCH, file = FOREIGN_SIGN_LOG): Promise<{ looked: number; marked: number; page: number; waiting: number; sent: number }> {
  const out = { looked: 0, marked: 0, page: 0, waiting: 0, sent: 0 };
  const { foreignSignOfUrl, FOREIGN_SIGN_RULES } = await import("../media/foreignSign.js");
  const { sceneTextAvailable } = await import("../media/sceneText.js");
  if (budgetMs <= 0 || !sceneTextAvailable()) return out;
  const started = Date.now();
  // the sent condition is sentPlanRefresh.SENT_PROSPECT_SQL (not imported: that module imports this one)
  const rows = await sql<{ id: string; page: boolean; waiting: boolean; sent: boolean; sd: unknown }>`
    with w as (select a.id, bool_or(${ON_OWNER_PAGE_SQL}) as page
                 from outreach_dispatch d join mock_artifact a on a.lead_id = d.lead_id
                where d.status in ('queued', 'held') and a.status <> 'rejected' group by a.id),
    s as (select pr.mock_artifact_id as aid from prospect pr
            where (pr.email_sent_at is not null or pr.sms_sent_at is not null or pr.mms_sent_at is not null or pr.sent_at is not null)
              and pr.archived_at is null and pr.unsubscribed_at is null and pr.status <> 'converted' and pr.mock_artifact_id is not null
          union
          select v.mock_artifact_id from prospect pr join prospect_variant v on v.prospect_id = pr.id
            where (pr.email_sent_at is not null or pr.sms_sent_at is not null or pr.mms_sent_at is not null or pr.sent_at is not null)
              and pr.archived_at is null and pr.unsubscribed_at is null and pr.status <> 'converted'),
    o as (select a.id, coalesce(w.page, false) as page, w.id is not null as waiting, ss.aid is not null as sent,
                 jsonb_build_object('name', a.inputs->'siteData'->'name', 'townPhoto', a.inputs->'siteData'->'townPhoto',
                   'ownHeroBelowBar', a.inputs->'siteData'->'ownHeroBelowBar', 'photos', a.inputs->'siteData'->'photos') as sd,
                 coalesce(a.inputs->'siteData'->'townPhoto'->>'url',
                   case when coalesce(a.inputs->'siteData'->>'ownHeroBelowBar', '') = 'true' then null else a.inputs->'siteData'->'photos'->0->>'url' end) as opening,
                 a.inputs->>'foreignSignKey' as key, a.generated_at
            from mock_artifact a left join w on w.id = a.id left join (select distinct aid from s) ss on ss.aid = a.id
           where a.status <> 'rejected' and a.lead_id is not null and (w.id is not null or ss.aid is not null)
             and not (coalesce(a.inputs, '{}'::jsonb) ? 'deadPhotos'))
    select id, page, waiting, sent, sd from o
     where opening is not null and coalesce(key, '') <> (${String(FOREIGN_SIGN_RULES)} || '|' || opening)
     order by page desc, waiting desc, generated_at desc
     limit ${limit}`.execute(db);
  for (const r of rows.rows) {
    if (Date.now() - started > budgetMs) break;
    const sd = r.sd as { name?: unknown; townPhoto?: { url?: unknown }; ownHeroBelowBar?: unknown; photos?: { url?: unknown }[] };
    const o = signOpeningOf(sd);
    if (!o || (o.own && typeof sd.name !== "string")) continue;
    const key = `${FOREIGN_SIGN_RULES}|${o.url}`;
    const why = await foreignSignOfUrl(o.url, o.own ? (sd.name as string) : null).catch(() => null);
    out.looked++;
    if (!why) {
      await sql`update mock_artifact set inputs = coalesce(inputs, '{}'::jsonb) || jsonb_build_object('foreignSignKey', ${key}::text) where id = ${r.id}`.execute(db);
      continue;
    }
    out.marked++;
    if (r.page) out.page++;
    if (r.waiting) out.waiting++;
    if (r.sent) out.sent++;
    await sql`update mock_artifact set inputs = coalesce(inputs, '{}'::jsonb)
        || jsonb_build_object('deadPhotos', ${JSON.stringify(o.own ? [] : [o.url])}::jsonb, 'foreignSignSwap', true,
             'foreignSignKey', ${key}::text, 'foreignSign', jsonb_build_object('at', now(), 'url', ${o.url}::text, 'why', ${why}::text))
        || (case when ${!o.own} then jsonb_build_object('townRepickDue', true) else '{}'::jsonb end)
        || (case when ${r.sent} then jsonb_build_object('sentRefresh', coalesce(inputs->'sentRefresh', '{}'::jsonb) || '{"stamp": "", "tries": 0}'::jsonb)
                 else '{}'::jsonb end)
      where id = ${r.id}`.execute(db);
  }
  if (out.looked) {
    const abs = path.resolve(process.cwd(), file);
    mkdirSync(path.dirname(abs), { recursive: true });
    appendFileSync(abs, `${JSON.stringify({ at: new Date().toISOString(), ...out })}\n`);
  }
  return out;
}

/** How many below-the-bar mocks one dispatcher firing refreshes at most. */
export const REFRESH_BATCH = 30;
/** The refresh reads this many times its batch, so a batch stays full after the send holds are left out (12-09). */
const SEND_HOLD_READ_FACTOR = 3;

/**
 * The dispatcher timer's refresh step: the waiting mocks (queued / held dispatch rows, ≥5 own photos)
 * that are below the current generator's bar, re-rendered a batch at a time within `budgetMs`.
 * Their dispatch rows go back to the quality colleague. Returns the counts for the timer log.
 */
/**
 * A TOWN PAGE WITH A STALE TOWN PICTURE (quantity, 11-28: 422 waiting town pages carried a town photo with NO picker stamp —
 * the single Wikipedia lookup before ADR-0479 — so the photo rule (MOCK_TOWN_PICK_OK_SQL) could never pass them, while the
 * town picture library held a current set for ~146 of their towns). Such a mock is refreshed and its town pictures are taken
 * again from the town's CURRENT set (refreshMock); a town without one is tried again a day later (inputs.townRepickAt).
 * Alias `a` = mock_artifact.
 */
export const TOWN_PICK_STALE_SQL = sql<boolean>`(a.inputs->'siteData'->'townPhoto' is not null and not ${MOCK_OWNER_KEPT_SQL}
  and (a.inputs->>'townRepickDue' = 'true'
    or (coalesce(a.inputs->'siteData'->'townPhoto'->'pick'->>'version', '') <> ${String(TOWN_PICK_VERSION)}
      and coalesce((a.inputs->>'townRepickAt')::timestamptz, 'epoch'::timestamptz) < now() - interval '24 hours')))`;


/**
 * 12-18 (coordinator, PT: 37 of the 49 reviewer-held PT plans still showed the town picture the town-photo audit had taken out,
 * marked townRepickDue hours before): the plan carries the town re-pick mark — its town HERO or only a GALLERY picture left
 * the set (TOWN_PICK_STALE_SQL reads the hero only). Alias `a`.
 */
const TOWN_REPICK_MARKED_SQL = sql<boolean>`(a.inputs->>'townRepickDue' = 'true' and not ${MOCK_OWNER_KEPT_SQL})`;
/**
 * …and the reviewer held it: the row is not a chain row (CHAIN_ROWS), and the review-stamp refresh (MOCK_REVIEW_HOLD_STALE_SQL)
 * takes a hold once per stamp only — so the marked plan was never re-rendered and the reviewer never saw the new page.
 * A held reviewer row whose plan carries the mark is refreshed (the chain's reviewer judges a changed page again). Alias `a`.
 * Measured on prod 12-18: 1 685 such rows (HU 1 149, HR 500, PT 36) — they take the LAST tier of the order and stay out of the
 * brake's page-only firings, so the owner's page and the half-done offers keep their place.
 */
export const REVIEW_HOLD_REPICK_SQL = sql<boolean>`(${TOWN_REPICK_MARKED_SQL}
  and exists (select 1 from outreach_dispatch dr where dr.lead_id = a.lead_id and dr.status = 'held' and dr.note like ${REVIEW_HOLD_PREFIX + "%"}))`;

/**
 * AN EXHAUSTED ROW ON AN OLD GENERATOR IS NO END STATE (coordinator 2026-12-22): a row held „az automata újrapróba kimerült”
 * whose plan is not on the current generator was taken by no step — the refresh takes the chain's rows only (CHAIN_ROWS), and
 * the retry ladder (chainSupply.retryFailedQueue) and the exhausted re-judge (exhaustedRejudgeRows) take current-generator
 * plans only. Measured on prod 12-22: 154 of 470 exhausted rows (HU 115), their last look 12-07 or never. Such a plan is
 * re-rendered like any stale plan — the row then waits for the render gate (QA_WAIT_NOTE), whose verdict it follows: a pass
 * goes on to the owner's page, a fail back to the ladder. Once per generator stamp: a re-rendered plan is current, and an
 * exhausted row on it is the ladder's again. Aliases `d` = outreach_dispatch, `a` = its plan.
 */
export const EXHAUSTED_OLD_GENERATOR_SQL = sql<boolean>`(d.status = 'held' and d.note like ${`${GATE_EXHAUSTED_PREFIX}%`} and not ${MOCK_CURRENT_GENERATOR_SQL})`;

/** The lead's other live plan carries the upgrade mark (inputs.townRepickDue): the pair refresh takes it. Alias `a`. */
const PAIR_REPICK_DUE_SQL = sql<boolean>`(not ${MOCK_OWNER_KEPT_SQL} and exists (select 1 from mock_artifact b
  where b.lead_id = a.lead_id and b.id <> a.id and b.status <> 'rejected' and b.inputs->>'townRepickDue' = 'true'))`;

/**
 * Which waiting plans the refresh may take, by their photos (alias `a` = mock_artifact, `l` = its lead): enough own photos,
 * or a town picture (qafix7) — and since 11-29 night also a plan with a DEAD photo (inputs.deadPhotos: its re-render
 * walks the ladder — the next live own photo, the town's pictures, the base hero; before, a few-photo plan whose
 * photos died was never taken) and a BASE-HERO plan (inputs.baseHero, ADR-0519: a stamp bump must not strand it).
 * Since 12-03 (ADR-0557, owner yes on the 133 few-photo plans) also any plan rendered before the teli-demó stamp,
 * whatever its photo count: the full re-render fills its windows with marked illustrations and the page's photo rule
 * lets it through (MOCK_FULL_DEMO_SQL); the hero walks the same ladder (own → town → base hero) and the gate judges it.
 * Measured 12-03 23:5x on prod: 11 waiting few-photo plans without a town picture were never re-rendered.
 */
export const REFRESHABLE_PHOTO_SQL = sql<boolean>`(${LEAD_OWN_PHOTOS_SQL} >= ${LEAD_MIN_OWN_PHOTOS_SQL}
  or coalesce(${MOCK_ROOMS_STALE_SQL}, false)
  or a.inputs->'siteData'->'townPhoto' is not null
  or coalesce(a.inputs, '{}'::jsonb) ? 'deadPhotos'
  or coalesce(a.inputs, '{}'::jsonb) ? 'weakOwnHero'
  or coalesce(a.inputs, '{}'::jsonb) ? 'barrenHero'
  or a.inputs->>'baseHero' = 'true')`;

export async function refreshStaleQueue(
  budgetMs: number,
  limit = REFRESH_BATCH,
  opts: {
    /**
     * THE REFRESH BRAKE (coordinator 11-29, 17:4x): with more than REFRESH_MAX_GATE_BACKLOG plans waiting for a gate verdict
     * (gateBacklogOver) only the offers the owner's page waits for are refreshed — the rows whose plans passed before
     * (OFFER_PROGRESS ≥ 1: on the page, or half-done) and the rows a town re-pick marked (TOWN_PICK_STALE_SQL,
     * scripts/regenerate-country) — the rest waits until the gate has caught up. Measured 11-29 on prod: after the
     * textoff1 stamp the refresh re-rendered 18–31 plans a firing while the gate judged 8–14, the gate's queue stood at
     * ~490 for hours and the 33 HR pairs whose main plan had passed waited behind it.
     */
    readonly pageOnly?: boolean;
  } = {},
): Promise<{ refreshed: number; failed: number; left: number; pageOnly?: true }> {
  if (!photoKindAvailable() || budgetMs <= 0) return { refreshed: 0, failed: 0, left: -1 };
  const page = opts.pageOnly === true;
  const stale = await db
    .selectFrom("outreach_dispatch as d")
    .innerJoin("mock_artifact as a", "a.id", "d.artifact_id")
    .innerJoin("lead as l", "l.id", "d.lead_id")
    .select(["a.id as id", "a.lead_id as lead_id", "a.path as path", "a.inputs as inputs", "a.generated_at as generated_at", "d.id as dispatchId"])
    .where("d.status", "in", ["queued", "held"])
    // Not the rows a person or a rule took out (twins, no contact …): only those waiting for the review chain — and the
    // reviewer's recent holds once per review stamp (mockPhotoGate.MOCK_REVIEW_HOLD_STALE_SQL, 12-15).
    // …and an exhausted row whose plan is on an old generator (EXHAUSTED_OLD_GENERATOR_SQL, 12-22).
    .where((eb: any) => eb.or([CHAIN_ROWS(eb), MOCK_REVIEW_HOLD_STALE_SQL, REVIEW_HOLD_REPICK_SQL, EXHAUSTED_OLD_GENERATOR_SQL]))
    .where(LEAD_HAS_EMAIL_SQL)
    .where(sql<string>`a.inputs->'recipe'->>'template'`, "in", [...DEPTH_TEMPLATES])
    // Since qafix7 (11-26 night) the TOWN-PAGE mocks (<5 own photos, town picture) are refreshed too: the HU
    // row's own_town branch is open, and a stamp bump otherwise strands them (not current, never refreshed).
    .where(REFRESHABLE_PHOTO_SQL)
    .where(sql<boolean>`a.generated_at >= ${MOCK_MIN_GENERATED_AT}::timestamptz`)
    // …or its PAIR's town set was upgraded (the second plan alone may carry the town hero — the owner's Makarska page
    // was a 2. terv): the pair is re-rendered together below (ADR-0517).
    // …or its rooms are the mock's samples rendered before the rooms rule (MOCK_ROOMS_STALE_SQL, owner 12-03): not a row
    // still on the owner's page (it stays there with its old plan, coordinator 12-03) unless it was taken off for it.
    .where(sql<boolean>`(not ${MOCK_CURRENT_GENERATOR_SQL} or ${TOWN_PICK_STALE_SQL} or ${TOWN_REPICK_MARKED_SQL} or ${PAIR_REPICK_DUE_SQL}
      or (${MOCK_ROOMS_STALE_SQL} and not ${ON_OWNER_PAGE_SQL}) or ${ROOMS_HELD_SQL}
      -- the programs rule (ADR-0575): on the owner's page too — the page's offers come first by PAGE_FIRST_ORDER's tier
      or ${MOCK_PROGRAMS_STALE_SQL}
      -- the section-order rule (owner 12-11): the same — on the owner's page too, the page's offers first
      or ${MOCK_ORDER_STALE_SQL}
      -- the rating-link rule (owner 12-10): the same — only the plans whose Google rating has no stored link
      or ${MOCK_RATING_LINK_STALE_SQL}
      -- the Booking score (owner 12-12): the same — a plan whose lead got a Booking reading since it was rendered
      -- the reviewer's hold after a render rule that answers it (12-15): once per MOCK_REVIEW_RULE_STAMP
      or ${MOCK_REVIEW_HOLD_STALE_SQL}
      or ${MOCK_BOOKING_RATING_STALE_SQL})`)
    // 12-15: a reviewer's hold due for its new render (MOCK_REVIEW_HOLD_STALE_SQL) is an offer at the page's door — the
    // reviewer only sees plans that reached the owner's page step — so it goes with the half-done, under the brake too.
    // Measured on prod 12-15: with the brake on in most firings and the hold ranked last (tier 0), the 4 GR holds were
    // not reached in the 2 hours after the review stamp while ~80 rows an hour were refreshed ahead of them.
    .$if(page, (q) => q.where(sql<boolean>`(${TOWN_PICK_STALE_SQL} or ${OFFER_PROGRESS_SQL} >= 1 or ${ROOMS_HELD_SQL} or ${MOCK_REVIEW_HOLD_STALE_SQL})`))
    // The page's offers first, a town re-pick with them (coordinator 11-29), then the half-done, then the rest — the
    // countries taking turns inside each tier (PAGE_FIRST_ORDER; HR approval chain 2026-11-27: by queue age alone a new
    // market waits behind the home market's whole backlog — the 74 HR rows sat behind ~2 300 older HU rows).
    // the rows taken off the owner's page for their sample rooms („SZOBÁK:”) before everything (coordinator 12-03)
    .orderBy(PAGE_FIRST_ORDER(sql`(case when ${ROOMS_HELD_SQL} then 9 when ${TOWN_PICK_STALE_SQL} or ${PAIR_REPICK_DUE_SQL} then 2 else greatest(${OFFER_PROGRESS_SQL}, case when ${MOCK_REVIEW_HOLD_STALE_SQL} then 1 else 0 end) end)`))
    .limit(limit * SEND_HOLD_READ_FACTOR)
    .execute()
    // 12-09: no re-render for a row the send gate would surely hold (pipeline/sendHolds.ts); it returns when the hold goes
    .then(async (rows) => (await withoutSendHolds(rows, (r) => String(r.lead_id))).kept)
    // 12-13 (Production coordinator, „gépi kapura vár” 149 → 179): a plan refreshMock refuses (the owner's live Mehet, no broken
    // picture) is not taken — measured on prod 12-13: the same 7 such plans failed at the head of every firing, a third of
    // the batch, while the marked waiting rows (deadPhotos / barrenHero) behind them were not reached for days.
    .then(async (rows) => {
      const out: typeof rows = [];
      for (const r of rows) {
        if (out.length >= limit) break;
        if (await ownerKeepsLive(r.inputs, r.path)) continue;
        out.push(r);
      }
      return out;
    });
  const started = Date.now();
  let refreshed = 0;
  let failed = 0;
  const backupDir = path.resolve(process.cwd(), "sites/_mock-refresh-backup");
  for (const r of stale) {
    if (Date.now() - started > budgetMs) break;
    try {
      await refreshMock(r, { backupDir });
      // A changed mock is a new look for the colleague (and the owner's old yes, if any, is stale by mtime).
      await db.updateTable("outreach_dispatch").set({ status: "held", note: QA_WAIT_NOTE }).where("id", "=", r.dispatchId).where("status", "in", ["queued", "held"]).execute();
      refreshed++;
      // THE PAIR TOGETHER (coordinator 11-27, 16:10: after the supply2 bump 7 of the 20 HR offers that had been on the
      // owner's page had one plan re-rendered and judged, the other still on the old stamp): the second plan of the same
      // offer is re-rendered in the same pass, so the two come back to the gate — and to the page — together.
      const alt = await secondPlanOf(String(r.lead_id), String(r.id)).catch(() => null);
      if (alt && (!alt.current || alt.townRepickDue) && Date.now() - started <= budgetMs) {
        const ar = await db.selectFrom("mock_artifact").select(["id", "lead_id", "path", "inputs", "generated_at"]).where("id", "=", alt.id).executeTakeFirst();
        if (ar) {
          await refreshMock(ar, { backupDir });
          refreshed++;
        }
      }
    } catch (e) {
      failed++;
      console.warn(`  ⚠️ mock-frissítés ${r.id}: ${e instanceof Error ? e.message : String(e)}`); // i18n-exempt: operator log
    }
  }
  // THE SECOND PLAN of every row waiting for the chain is refreshed too (owner 2026-11-25: the letter
  // needs both plans) — rows whose own plan is already current first, so a whole offer gets ready.
  if (Date.now() - started <= budgetMs) {
    const waiting = await db
      .selectFrom("outreach_dispatch as d")
      .innerJoin("mock_artifact as a", "a.id", "d.artifact_id")
      .innerJoin("lead as l", "l.id", "d.lead_id")
      .select(["d.lead_id as leadId", "d.artifact_id as mainId"])
      .where("d.status", "in", ["queued", "held"])
      .where(CHAIN_ROWS)
    .where(LEAD_HAS_EMAIL_SQL)
      .where(sql<boolean>`${LEAD_OWN_PHOTOS_SQL} >= ${LEAD_MIN_OWN_PHOTOS_SQL}`)
      .where(MOCK_CURRENT_GENERATOR_SQL)
      .$if(page, (q) => q.where(sql<boolean>`${OFFER_PROGRESS_SQL} >= 1`))
      .orderBy(PAGE_FIRST_ORDER(OFFER_PROGRESS_SQL))
      .execute();
    for (const w of waiting) {
      if (Date.now() - started > budgetMs) break;
      const alt = await secondPlanOf(w.leadId, w.mainId);
      if (!alt || alt.current) continue;
      const row = await db.selectFrom("mock_artifact").select(["id", "lead_id", "path", "inputs", "generated_at"]).where("id", "=", alt.id).executeTakeFirst();
      if (!row) continue;
      try {
        await refreshMock(row, { backupDir });
        refreshed++;
      } catch (e) {
        failed++;
        console.warn(`  ⚠️ 2. terv frissítése ${alt.id}: ${e instanceof Error ? e.message : String(e)}`); // i18n-exempt: operator log
      }
    }
  }
  const leftRow = await db
    .selectFrom("outreach_dispatch as d")
    .innerJoin("mock_artifact as a", "a.id", "d.artifact_id")
    .innerJoin("lead as l", "l.id", "d.lead_id")
    .select(db.fn.countAll().as("n"))
    .where("d.status", "in", ["queued", "held"])
    .where(CHAIN_ROWS)
    .where(LEAD_HAS_EMAIL_SQL)
    .where(sql<string>`a.inputs->'recipe'->>'template'`, "in", [...DEPTH_TEMPLATES])
    .where(REFRESHABLE_PHOTO_SQL)
    .where(sql<boolean>`a.generated_at >= ${MOCK_MIN_GENERATED_AT}::timestamptz`)
    .where(sql<boolean>`not ${MOCK_CURRENT_GENERATOR_SQL}`)
    .executeTakeFirst();
  return { refreshed, failed, left: Number(leftRow?.n ?? 0), ...(page ? { pageOnly: true as const } : {}) };
}

/**
 * A HALF-DONE OFFER (owner 2026-11-27: „ha egy leadnek már átment egy terve, miért nem a másikkal folytatjuk, hogy kész
 * legyen?”): the lead has a live plan whose render-gate verdict is a pass under the current rule version. Every chain step
 * (refresh, re-gate, re-plan, the chain-supply retry and regeneration) takes such a row first — within its country's turn
 * (FAIR_ORDER), so a new market is not starved by the home market's half-done rows. Alias `d` = outreach_dispatch.
 */
export const HALF_DONE_SQL = sql<boolean>`exists (select 1 from mock_artifact hm where hm.lead_id = d.lead_id and hm.status <> 'rejected'
  and hm.inputs->'renderGate'->>'verdict' = 'pass' and (hm.inputs->'renderGate'->>'version')::int = ${RENDER_GATE_VERSION})`;

/**
 * HOW FAR THE OFFER GOT (coordinator 2026-11-27, 11:4x: every HR row fell off the owner's page after the stamp bump
 * 5882aaed and the gate version 16 — HALF_DONE_SQL counts a pass of the CURRENT version only, so after a bump the rows
 * that WERE on the page lost their place and waited behind the whole backlog of 646 plans): the lead's live plans whose
 * LAST render-gate verdict was a pass, under any rule version and file — 2 = it was on the owner's page, 1 = half-done.
 * After a stamp or version bump these are refreshed and judged again first, so the page refills in a firing or two
 * instead of hours. Alias `d` = outreach_dispatch.
 */
export const OFFER_PROGRESS_SQL = sql<number>`(select least(count(*), 2) from mock_artifact hm where hm.lead_id = d.lead_id
  and hm.status <> 'rejected' and hm.inputs->'renderGate'->>'verdict' = 'pass')`;

/**
 * Countries take turns (HR approval chain, 2026-11-27): the n-th waiting row of every country before the
 * (n+1)-th of any; within a country the offer that got furthest first (OFFER_PROGRESS_SQL: was on the page, then
 * half-done — whatever rule version judged it), among those a pass of the current version (HALF_DONE_SQL), then the
 * oldest. Aliases `d` = outreach_dispatch, `l` = its lead.
 */
/**
 * A HOMEPAGE REQUEST'S LEAD GOES FIRST (owner 2026-12-07 via the coordinator: „soron kívül … külön”): the lead whose address
 * the visitor typed (contactEvidence kind `requested`, mockRequest.attachRequestContact) leads every chain queue — the
 * regeneration, the gate, the owner's page and the morning send — whatever its site class. Alias `l` = the lead.
 */
export const REQUESTED_FIRST_SQL = sql<boolean>`(coalesce(l.raw->'contactEvidence'->>'kind', '') = 'requested')`;

/**
 * A ROW WHOSE ADDRESS MAY GO OUT GOES FIRST: the lead's address source (autoDispatch.sourceRankSql) is within the house's
 * source floor (app_setting outreach_source_max_rank; missing / malformed = every source, so every row is true and the
 * order is the old one). Every chain step — the supply, the retry ladder, the refresh, the gate — walks FAIR_ORDER or
 * PAGE_FIRST_ORDER, and a row below the floor is never claimed, so the work spent on it waits until the floor moves.
 * Measured on prod 2026-12-23 (floor 0, the lane braked, only the warm boxes send): the HU warm box sent 3 and 4 of its 10
 * on 12-22 / 12-23 with no rank-0 HU row queued, while of the waiting fresh HU rows ~1 070 were rank 0 and ~4 690 rank 1–2 —
 * the chain's turns went to both alike (supply 462 / 546, render gate 106 / 166, gate wait 12 / 30, refresh brake on in
 * most firings). Inside it the countries still take turns (the flag is in the partition too). Aliases `d`, `l`.
 */
export const SENDABLE_SOURCE_FIRST_SQL = sql<boolean>`(${sourceRankSql(sql.ref("d.lead_id"))} <= coalesce((select btrim(s.value)::int from app_setting s
  where s.key = ${SOURCE_MAX_RANK_SETTING} and btrim(s.value) ~ '^-?[0-2]$'), 2))`;

export const FAIR_ORDER = sql`${REQUESTED_FIRST_SQL} desc, ${SENDABLE_SOURCE_FIRST_SQL} desc, row_number() over (partition by ${LEAD_COUNTRY_SQL}, ${SENDABLE_SOURCE_FIRST_SQL} order by ${OFFER_PROGRESS_SQL} desc, ${sql`(select ${HALF_DONE_SQL})`} desc, d.queued_at), d.queued_at`;

/**
 * THE PAGE FIRST, THEN THE COUNTRIES' TURNS (coordinator 11-29, 17:4x: „elöl a lap sorai és a lapra váró párok …, ezen belül
 * az ország-fair sorrend”). FAIR_ORDER puts the countries' turns first: the n-th row of every country before the (n+1)-th
 * of any, so after a stamp bump HU's 577 page rows and HR's 36 alternated with each country's NEW rows, and the 33 HR pairs
 * whose main plan had passed waited behind HU's page rows and HR's own stock alike. Here (after a sendable source,
 * SENDABLE_SOURCE_FIRST_SQL) the tier comes first — `tier` is
 * 2 for an offer that was on the owner's page, 1 for a half-done one (OFFER_PROGRESS_SQL) — and inside a tier the
 * countries take turns, a pass of the current rule version first, then the oldest. Aliases `d` = outreach_dispatch, `l` = its lead.
 */
export const PAGE_FIRST_ORDER = (tier: RawBuilder<unknown>) =>
  sql`${REQUESTED_FIRST_SQL} desc, ${SENDABLE_SOURCE_FIRST_SQL} desc, ${tier} desc, row_number() over (partition by ${LEAD_COUNTRY_SQL}, ${SENDABLE_SOURCE_FIRST_SQL}, ${tier} order by ${sql`(select ${HALF_DONE_SQL})`} desc, d.queued_at), d.queued_at`;

/**
 * OFFERS THAT WERE ON THE OWNER'S PAGE AND WAIT FOR THEIR NEW VERDICT (coordinator 11-27, 16:10): waiting rows whose two
 * plans' last verdicts were passes, and at least one of the plans has no pass of the CURRENT rule version yet or is not
 * on the current generator (a stamp / version bump made it stale). While there are such rows the heavy old-stock
 * regeneration (chainSupply.regenerateOldQueue) yields the box to the gate — measured: the gate judged 3 plans in a
 * 165 s firing while the regeneration took 150–313 s a firing on the same 2 cores, so the page stayed nearly empty.
 */
export async function pageRejudgePending(): Promise<number> {
  const r = await db
    .selectFrom("outreach_dispatch as d")
    .innerJoin("mock_artifact as a", "a.id", "d.artifact_id")
    .innerJoin("lead as l", "l.id", "d.lead_id")
    .select(db.fn.countAll().as("n"))
    .where("d.status", "=", "held")
    .where("d.note", "in", [...CHAIN_WAIT_NOTES])
    .where(sql<boolean>`${OFFER_PROGRESS_SQL} >= 2`)
    .where(sql<boolean>`exists (select 1 from mock_artifact pm where pm.lead_id = d.lead_id and pm.status <> 'rejected'
      and pm.inputs->'recipe'->>'template' in ('parallax', 'gate-opening', 'wordmark-grow')
      and (coalesce((pm.inputs->'renderGate'->>'version')::int, 0) <> ${RENDER_GATE_VERSION}
           or coalesce(pm.inputs->>'terhatasAt', '') < ${MOCK_HEROFIX_STAMP}))`)
    .executeTakeFirst();
  return Number(r?.n ?? 0);
}

/**
 * QUANTITY BRAKE (coordinator 11-27 evening: „a te dolgod mostantól a MENNYISÉG”). Measured on prod 17:35 UTC: the gate
 * judged ~60 plans an hour at ~47 s a plan (the same page 12.5 s on an idle box — load 25 on 2 vCPU), while the old-stock
 * regeneration spent ~3 min of CPU on ONE lead every firing. The work already queued for the owner's page comes first:
 * this many e-mail chain rows still need a refresh (old stamp) or a gate verdict on their main plan.
 */
export async function gateWorkBacklog(): Promise<number> {
  const r = await db
    .selectFrom("outreach_dispatch as d")
    .innerJoin("mock_artifact as a", "a.id", "d.artifact_id")
    .innerJoin("lead as l", "l.id", "d.lead_id")
    .select(db.fn.countAll().as("n"))
    .where("d.status", "in", ["queued", "held"])
    .where(CHAIN_ROWS)
    .where(LEAD_HAS_EMAIL_SQL)
    .where(sql<boolean>`a.generated_at >= ${MOCK_MIN_GENERATED_AT}::timestamptz`)
    // 11-28 (measured on the new box: „a kapu sora 297” while the gate had NOTHING to judge): only the work the steps
    // really take — a refresh (not current, or a stale town pick) or a verdict on a current plan the photo rule passes.
    .where(sql<boolean>`((not ${MOCK_CURRENT_GENERATOR_SQL} or ${TOWN_PICK_STALE_SQL})
      or (${DISPATCH_PHOTOS_OK_SQL} and coalesce((a.inputs->'renderGate'->>'version')::int, 0) < 15))`)
    .executeTakeFirst();
  return Number(r?.n ?? 0);
}
/** Above this backlog the old-stock regeneration does not run at all (it would take the gate's CPU). */
export const REGEN_MAX_GATE_BACKLOG = 30;

/** Above this many plans waiting for a gate verdict the refresh takes only the page's offers (refreshStaleQueue pageOnly). */
export const REFRESH_MAX_GATE_BACKLOG = 30;

/**
 * THE GATE'S OWN QUEUE (coordinator 11-29): the plans of the rows the re-judging step works on (regateRows — main + second
 * plan) without a verdict on their current file — exactly what regateStaleQueue would render. Not gateWorkBacklog: that one
 * counts the refresh's work too, so a refresh paused on it would never empty it. Counts up to `cap + 1` and stops — it is
 * a brake test, not a report (a few queries a plan; the whole walk only while the gate is nearly empty).
 */
export async function gateBacklogOver(cap: number): Promise<number> {
  let n = 0;
  for (const r of await regateRows()) {
    if (!r.mainId) continue;
    const alt = await secondPlanOf(r.leadId, r.mainId).catch(() => null);
    for (const id of [r.mainId, ...(alt ? [alt.id] : [])]) {
      if (!(await currentVerdict(id))) n++;
      if (n > cap) return n;
    }
  }
  return n;
}

/** The waiting rows the refresh / re-gate / re-plan steps work on (alias `d`). */
/**
 * A row set aside for its OPENING PICTURE („FŐKÉP: …” — 12-02, the owner's „Vedd ki most azonnal élesről”: the rows whose base
 * hero was one of the two library pictures taken out were held by the coordinator with this note): the chain takes it on
 * again — the plan is marked, re-rendered with the next picture, and the gate decides (ADR-0541).
 */
export const HERO_HOLD_PREFIX = "FŐKÉP:";

/**
 * ADR-0552 (áteresztés, 12-03): a row the coordinator took off the owner's page at the owner's request („… levéve a lapról
 * (YYYY-MM-DD) …” — FŐKÉP, SZOBÁK) carries no time of the take-down, so nothing could tell a plan re-rendered SINCE from the
 * very plan the owner had refused. The maintenance stamps the moment it first sees such a note (TAKEDOWN_SEEN_MARK + ISO);
 * the note-follows-the-verdict step lets the row onto the page only when BOTH plans were generated after that stamp and
 * passed the gate on their current files. A stamp later than the real take-down only waits longer — never lets the
 * refused plan back.
 */
export const TAKEDOWN_NOTE_SQL = "%levéve a lapról (%";
export const TAKEDOWN_SEEN_MARK = " · félretéve ";
export function takedownSince(note: string | null | undefined): Date | null | undefined {
  if (!note || !note.includes("levéve a lapról (")) return undefined;
  const i = note.lastIndexOf(TAKEDOWN_SEEN_MARK);
  if (i < 0) return null;
  const at = new Date(note.slice(i + TAKEDOWN_SEEN_MARK.length).trim());
  return Number.isFinite(at.getTime()) ? at : null;
}
export async function stampTakedownHolds(): Promise<number> {
  const r = await db
    .updateTable("outreach_dispatch")
    .set({ note: sql`left(note, 900) || ${TAKEDOWN_SEEN_MARK} || to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')` as never })
    .where("status", "=", "held")
    .where("note", "like", TAKEDOWN_NOTE_SQL)
    .where("note", "not like", `%${TAKEDOWN_SEEN_MARK}%`)
    .executeTakeFirst();
  return Number(r.numUpdatedRows ?? 0);
}
/**
 * A row taken off the owner's page for its SAMPLE ROOMS („SZOBÁK: minta-helyiségek külön foglalhatóként …” — 12-03, the owner's
 * „vedd le! legyen rá szabály és újra sorba”): the chain takes it on again — its plans are not current under the rooms rule
 * (mockPhotoGate.MOCK_ROOMS_RULE_SQL), the refresh re-renders them with the spaces (templateKit.spaceRooms) and the gate decides.
 */
export const ROOMS_HOLD_PREFIX = "SZOBÁK:";
const ROOMS_HELD_SQL = sql<boolean>`(coalesce(d.note, '') like ${ROOMS_HOLD_PREFIX + "%"})`;
/** A row the owner's page can show now (approvalQueue: held for approval, an approved plan with a pass) — `d`/`a` aliases. */
const ON_OWNER_PAGE_SQL = sql<boolean>`(d.status = 'held' and coalesce(d.note, '') = ${APPROVAL_PENDING_NOTE} and a.status = 'approved'
  and a.inputs->'renderGate'->>'verdict' = 'pass')`;
const CHAIN_ROWS = (eb: any) =>
  eb.or([
    eb("d.status", "=", "queued"),
    eb("d.note", "in", [...CHAIN_WAIT_NOTES]),
    eb("d.note", "like", `${QA_HOLD_PREFIX}%`),
    eb("d.note", "like", `${GATE_HOLD_PREFIX}%`),
    eb("d.note", "like", `${HERO_HOLD_PREFIX}%`),
    eb("d.note", "like", `${ROOMS_HOLD_PREFIX}%`),
    // the dispatcher's second-plan hold (mockQaReview.SECOND_PLAN_CHAIN_NOTE_HEAD, 12-11): judged and followed like a waiting row
    eb("d.note", "like", `${SECOND_PLAN_CHAIN_NOTE_HEAD}%`),
  ]);

/** The cached verdict of a plan's CURRENT file (rule version, mtime and stock rule), null when there is none. */
/**
 * The rows the re-judging step works on, in its order: the page's offers first, then the half-done, then the rest, the
 * countries taking turns inside each tier (PAGE_FIRST_ORDER, coordinator 11-29).
 */
/**
 * THE NEW OPENING PICTURES FIRST (coordinator 12-11, the rules-13 wave: ~800 plans waiting for the gate while the town re-pick keeps
 * feeding back the plans with a new town opening — „ezek mennek a lapra”). A main plan made in the last day (the old-stock step's
 * regeneration of a woken row) or whose town opening was re-picked in the last day (refreshMock, inputs.townRepickAt) is judged
 * before the other waiting plans; measured on prod 12-11 05:50: ~250 such plans without a current verdict among ~1 100.
 */
export const FRESH_PLAN_HOURS = 24;

/**
 * NEW MARKET FIRST AT THE RENDER GATE (coordinator 12-15, the same rule as the gallery and contact queues — galeria_potlas.py
 * GALERIA_NEW_MARKET_N, valaszt.mjs KONTAKT_NEW_MARKET_N): a country with fewer than GATE_NEW_MARKET_N offers that ever
 * reached the owner's page or beyond (the page note, approved for the send, or sent) is a newly opened market, and its
 * waiting rows are judged before every other country's — the fresh-opening tier included. Measured on prod 12-15: the gate's
 * queue stood at 36, the two GR plans waiting for their verdict sat behind the HU / HR rows for 8–9 hours. One uncorrelated
 * subquery (a single InitPlan per query); raw.country only, as the gallery queue, a lead without it counts nowhere.
 */
export const GATE_NEW_MARKET_N = 30;
export const NEW_MARKET_FIRST_SQL = sql<boolean>`(coalesce(${LEAD_COUNTRY_SQL}, '') <> '' and ${LEAD_COUNTRY_SQL} not in (
  select upper(btrim(lm.raw->>'country')) from outreach_dispatch dm join lead lm on lm.id = dm.lead_id
  where coalesce(btrim(lm.raw->>'country'), '') <> '' and (dm.status in ('queued', 'sent') or dm.note = ${APPROVAL_PENDING_NOTE})
  group by 1 having count(distinct dm.lead_id) >= ${GATE_NEW_MARKET_N}))`;
const FRESH_PLAN_SQL = sql<boolean>`(greatest(a.generated_at, coalesce((a.inputs->>'townRepickAt')::timestamptz, 'epoch'::timestamptz)) > now() - make_interval(hours => ${FRESH_PLAN_HOURS}))`;

async function regateRows() {
  const rows = await db
    .selectFrom("outreach_dispatch as d")
    .innerJoin("mock_artifact as a", "a.id", "d.artifact_id")
    .innerJoin("lead as l", "l.id", "d.lead_id")
    .select(["d.id as dispatchId", "d.status as status", "d.note as note", "d.lead_id as leadId", "d.artifact_id as mainId", "a.status as mainStatus", sql<boolean>`${FRESH_PLAN_SQL}`.as("fresh"), sql<boolean>`${NEW_MARKET_FIRST_SQL}`.as("newMarket")])
    .where("d.status", "in", ["queued", "held"])
    .where(CHAIN_ROWS)
    .where(LEAD_HAS_EMAIL_SQL)
    .where(sql<string>`a.inputs->'recipe'->>'template'`, "in", [...DEPTH_TEMPLATES])
    .where(MOCK_CURRENT_GENERATOR_SQL)
    .where(DISPATCH_PHOTOS_OK_SQL)
    .orderBy(PAGE_FIRST_ORDER(OFFER_PROGRESS_SQL))
    .execute();
  // 12-09 (Production coordinator, „ne ellenőrizzünk küldhetetlen leadnek tervet”): a row the send gate would surely hold
  // (pipeline/sendHolds.ts — the page's and the send's own verdicts) is not judged while the hold stands; read again every
  // firing, so it comes back the moment its reason goes. The brake count (gateBacklogOver) sees the same rows.
  return (await withoutSendHolds(rows, (r) => String(r.leadId))).kept;
}

/**
 * AN EXHAUSTED ROW'S VERDICT OF AN OLDER RULE SET IS NO END STATE (12-09, áteresztés: the owner's page at 17 of 150). Measured on
 * prod 12-09 16:40 UTC: of 1 105 rows held „az automata újrapróba kimerült” 906 had no failed plan under today's gate — their
 * failed plans were judged at gate v22–27 (today v30) and the re-judging step above never took an exhausted row, so the generator
 * fixes since (page text, title switch, word joiner, refused pictures) never reached them, while the gate judged 1–14 plans a
 * firing. A blind sample of 25 such rows judged again: 13 fail on the page text (the retry ladder's text step re-renders that
 * once, at no try's cost), 8 on the hero title / opening picture the ladder answers, the rest on missing data (kept, with the
 * fresh reason). So such a row's stale plans are judged again — after the waiting rows, at most EXHAUSTED_REJUDGE_PER_FIRING a
 * firing (the gate's spare room; the waiting rows always come first) — and the row follows its fresh verdicts like any waiting
 * row: a fail is set aside for the ladder (GATE_HOLD_PREFIX), two passes go on to the owner's page. One audit per plan per rule
 * version: a verdict judged today is current, the row is not taken again until the gate or the page changes.
 */
export const EXHAUSTED_REJUDGE_PER_FIRING = 8;
/** Exhausted rows looked at per firing to find those (random order: a row with a current fail is skipped, never in the way). */
const EXHAUSTED_REJUDGE_SCAN = 60;

/** A stored FAIL of the plan's current file judged under an older rule version (the gate changed, the page did not). */
export async function staleRuleFail(artifactId: string): Promise<boolean> {
  const a = await db.selectFrom("mock_artifact").select(["inputs"]).where("id", "=", artifactId).executeTakeFirst();
  const g = (a?.inputs as { renderGate?: RenderGateResult } | null)?.renderGate;
  if (!g || g.verdict !== "fail" || !(g.version < RENDER_GATE_VERSION)) return false;
  const mtime = await mockFileMtime(artifactId);
  return mtime != null && g.mtime === mtime;
}

/** The exhausted rows due a re-judge this firing (see EXHAUSTED_REJUDGE_PER_FIRING): every failed plan's verdict stale, none current. */
async function exhaustedRejudgeRows(): Promise<{ r: Awaited<ReturnType<typeof regateRows>>[number]; alt: Awaited<ReturnType<typeof secondPlanOf>> }[]> {
  const rows = await db
    .selectFrom("outreach_dispatch as d")
    .innerJoin("mock_artifact as a", "a.id", "d.artifact_id")
    .innerJoin("lead as l", "l.id", "d.lead_id")
    .select(["d.id as dispatchId", "d.status as status", "d.note as note", "d.lead_id as leadId", "d.artifact_id as mainId", "a.status as mainStatus", sql<boolean>`${FRESH_PLAN_SQL}`.as("fresh"), sql<boolean>`${NEW_MARKET_FIRST_SQL}`.as("newMarket")])
    .where("d.status", "=", "held")
    .where("d.note", "like", `${GATE_EXHAUSTED_PREFIX}%`)
    .where(LEAD_HAS_EMAIL_SQL)
    .where(sql<string>`a.inputs->'recipe'->>'template'`, "in", [...DEPTH_TEMPLATES])
    .where(MOCK_CURRENT_GENERATOR_SQL)
    .where(DISPATCH_PHOTOS_OK_SQL)
    // a plan of the lead holds a fail of an older rule version (the cheap pre-test; the walk below checks the file)
    .where(sql<boolean>`exists (select 1 from mock_artifact p where p.lead_id = d.lead_id and p.status <> 'rejected' and p.path is not null
      and p.inputs->'renderGate'->>'verdict' = 'fail' and coalesce((p.inputs->'renderGate'->>'version')::int, 0) < ${RENDER_GATE_VERSION})`)
    .orderBy(sql`random()`)
    .limit(EXHAUSTED_REJUDGE_SCAN)
    .execute();
  const out: { r: (typeof rows)[number]; alt: Awaited<ReturnType<typeof secondPlanOf>> }[] = [];
  // 12-09: a lead the send gate would surely hold is not judged again while the hold stands (pipeline/sendHolds.ts)
  for (const r of (await withoutSendHolds(rows, (x) => String(x.leadId))).kept) {
    if (out.length >= EXHAUSTED_REJUDGE_PER_FIRING) break;
    const alt = await secondPlanOf(r.leadId, r.mainId).catch(() => null);
    if (!alt) continue;
    let stale = 0;
    let ok = true;
    for (const id of [r.mainId, alt.id]) {
      if (await staleRuleFail(id)) stale++;
      else if ((await currentVerdict(id))?.verdict !== "pass") ok = false;
    }
    if (ok && stale > 0) out.push({ r, alt });
  }
  return out;
}

/** Every one of these plans was generated after `since` (a missing plan is not). */
async function plansGeneratedAfter(ids: readonly (string | null | undefined)[], since: Date): Promise<boolean> {
  const want = ids.filter((x): x is string => !!x);
  if (!want.length) return false;
  const rows = await db.selectFrom("mock_artifact").select("generated_at").where("id", "in", want).execute();
  return rows.length === want.length && rows.every((a) => new Date(a.generated_at as unknown as string).getTime() > since.getTime());
}

async function currentVerdict(artifactId: string): Promise<RenderGateResult | null> {
  const a = await db.selectFrom("mock_artifact").select(["inputs", "path"]).where("id", "=", artifactId).executeTakeFirst();
  const mtime = await mockFileMtime(artifactId);
  if (mtime == null) return null;
  const v = cachedRenderGate(a?.inputs, mtime, await stockOkFor(artifactId), a?.path);
  // A stored PASS still meets the checks that came after it (the owner's refused opening picture, the motion smear —
  // mockRenderGate.preCacheFail, 12-04): a hit is stored as a fail, and the plan leaves the owner's page.
  if (v?.verdict === "pass") return (await preCacheFail(artifactId).catch(() => null)) ?? v;
  return v;
}

/** One-line reason of the failed plans for the dispatch note (k = 0: the main plan, 1: the second). */
function gateHoldNote(failed: readonly { k: number; v: RenderGateResult }[]): string {
  const why = failed
    .map(({ k, v }) => `${k === 0 ? "fő terv" : "2. terv"}: ${v.findings.slice(0, 3).map((f) => f.detail).join(" · ")}${v.findings.length > 3 ? ` (+${v.findings.length - 3})` : ""}`)
    .join(" | ");
  return `${GATE_HOLD_PREFIX} ${why} — egy generátor-szabály után a gép újrarendereli és újraítéli`.slice(0, 1000);
}

/**
 * THE MACHINE RENDER GATE ON THE WAITING ROWS (11-26 rule change; 11-27 HR approval chain). The owner's page
 * shows only a row whose two plans hold a pass on their CURRENT file. Here every waiting row's plans (main +
 * second) without one are judged — a missing, older-rule OR older-file verdict alike (the file changes on every
 * refresh) — a batch per firing within `budgetMs`, the page's offers first, the countries taking turns in each tier (PAGE_FIRST_ORDER), the rows with a
 * colleague's pass first. Then the row's note follows the verdicts:
 *   · a plan FAILED → the row is set aside with the gate's reason (GATE_HOLD_PREFIX) instead of waiting
 *     silently; a generator change re-renders it (refreshStaleQueue) and it is judged again;
 *   · both plans passed on a set-aside row → back on the way to the owner's page (QA_WAIT_NOTE).
 * A row the photo rule fails is the re-plan's (replanUnfitQueue), not the gate's. Measured on prod
 * 2026-11-27: of 4 137 waiting plans 32 had a current verdict (HR 10 of 118); the step judged ~5 a firing,
 * oldest first, so the HR rows (queued last) were never reached.
 */
export async function regateStaleQueue(
  budgetMs: number,
  limit = 40,
  opts: { readonly concurrency?: number } = {},
): Promise<{ judged: number; held: number; released: number; relabeled: number; left: number; toJudge?: number; concurrency: number; ms: number; auditS?: number; auditMaxS?: number; done?: number; cut?: boolean; cutInFlight?: number; prepS?: number; ocr?: ReturnType<typeof ocrStats>; phaseS?: Record<string, number> }> {
  const t0 = Date.now();
  if (!photoKindAvailable() || budgetMs <= 0) return { judged: 0, held: 0, released: 0, relabeled: 0, left: -1, concurrency: 0, ms: 0 };
  // 12-02 (coordinator, the owner's page empty — „az ítélet nélküli sorok előre, a drága lépések csak az ítélet után”):
  // measured on prod 12-02 18:20–18:38: 12–19 verdicts a firing at concurrency 6 (an audit ~42 s) while the workers walked
  // the page's already-judged rows in page order — each one a second-plan lookup, two verdict reads, the queue state and
  // the chain check — before reaching the next plan with no verdict. One cheap pre-pass (the verdict reads only) puts the
  // rows with a plan to judge first, in page order; the judged rows' note follow-up runs after them, in the same budget.
  const all = await regateRows();
  const pending: { r: (typeof all)[number]; alt: Awaited<ReturnType<typeof secondPlanOf>>; todo: boolean }[] = [];
  // (16 rows at a time — the pool of database connections is shared with the dispatcher)
  for (let i = 0; i < all.length; i += 16) {
    pending.push(
      ...(await Promise.all(
        all.slice(i, i + 16).map(async (r) => {
          if (!r.mainId) return { r, alt: null, todo: false };
          const alt = await secondPlanOf(r.leadId, r.mainId).catch(() => null);
          const todo = !(await currentVerdict(r.mainId)) || (alt ? !(await currentVerdict(alt.id)) : false);
          return { r, alt, todo };
        }),
      )),
    );
  }
  const prepS = Math.round((Date.now() - t0) / 1000);
  ocrStats(true);
  auditPhaseStats(true);
  // the exhausted rows whose failed plans were judged under an older rule set — after the waiting rows to judge, before the
  // judged rows' note follow-up (EXHAUSTED_REJUDGE_PER_FIRING)
  const exhausted = await exhaustedRejudgeRows().catch(() => []);
  const altOf = new Map([...pending, ...exhausted].map((x) => [x.r.dispatchId, x.alt] as const));
  // the waiting plans to judge: the fresh ones (FRESH_PLAN_SQL — a new opening picture) first, in page order within each
  const todo = pending.filter((x) => x.todo).map((x) => x.r);
  // a new market's rows before all of them (NEW_MARKET_FIRST_SQL, coordinator 12-15), fresh first inside each part
  const rows = [...todo.filter((r) => r.newMarket && r.fresh), ...todo.filter((r) => r.newMarket && !r.fresh), ...todo.filter((r) => !r.newMarket && r.fresh), ...todo.filter((r) => !r.newMarket && !r.fresh), ...exhausted.map((x) => x.r), ...pending.filter((x) => !x.todo).map((x) => x.r)];
  const toJudge = pending.filter((x) => x.todo).length + exhausted.length;
  // The budget counts from the step's START, the rows' query included (coordinator 11-27: the 10:38 UTC firing after the
  // deploy was killed by systemd at TimeoutStartSec=600 — the budget had started after the query, and a worker could still
  // begin a two-plan row at its end; the verdicts in flight were lost and the step's log line never came).
  const started = t0;
  let judged = 0;
  let held = 0;
  let released = 0;
  let relabeled = 0;
  let left = 0;
  let next = 0;
  // 11-27 (ADR-0500 ④): `concurrency` rows at once in ONE shared browser (each audit in its own context) — the
  // browser launch per plan and the one-at-a-time walk made ~5 plans a firing; the box's free memory caps it.
  const concurrency = Math.max(1, Math.min(opts.concurrency ?? regateConcurrency(), rows.length || 1));
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  let release: (() => void) | null = null;
  // ONE LAUNCH FOR ALL WORKERS (12-03, measured on prod with phaseS): the workers start together, and each one that found
  // no browser yet queued for the render slot (heroShot.MAX_CONCURRENT_RENDERS = 1) — the first one took it for the whole
  // step, the other workers waited in that queue until the deadline („cutInFlight” 7 of 8; done 5 × 52 s ≈ the budget;
  // OCR peak 1; ~1 core). The launch is one shared promise: every worker waits for the same browser.
  type SharedBrowser = Awaited<ReturnType<typeof chromium.launch>>;
  let launching: Promise<SharedBrowser> | null = null;
  const sharedBrowser = (): Promise<SharedBrowser> =>
    (launching ??= (async () => {
      release = await acquireRenderSlot();
      try {
        const b = await chromium.launch({ executablePath: config.chromiumPath });
        browser = b;
        return b;
      } catch (e) {
        release?.();
        release = null;
        launching = null;
        throw e;
      }
    })());
  // Past the hard deadline nothing is written any more (a straggling audit's result is not a verdict of this firing).
  let cut = false;
  // THE ROOM FOLLOWS THE MEASURED AUDIT (11-29, coordinator: „hol a kapu szűk keresztmetszete”): every firing ended
  // „cut” — with the fixed 60 s room an audit started near the end took 60–130 s on the loaded box and was thrown away
  // at the deadline (its CPU lost to the audits still running). The room is the mean audit of THIS firing, at least
  // REGATE_RENDER_ROOM_MS, at most REGATE_ROOM_MAX_MS.
  let audits = 0;
  let auditMs = 0;
  // the measurement (12-02): the longest finished audit, and the audits still running when the deadline cut the step
  let auditMax = 0;
  let inFlight = 0;
  let cutInFlight = 0;
  const room = () => Math.min(REGATE_ROOM_MAX_MS, Math.max(REGATE_RENDER_ROOM_MS, audits ? auditMs / audits : 0));
  const one = async (r: (typeof rows)[number]): Promise<void> => {
    if (!r.mainId || cut) return;
    const alt = altOf.has(r.dispatchId) ? altOf.get(r.dispatchId)! : await secondPlanOf(r.leadId, r.mainId).catch(() => null);
    const plans = [r.mainId, ...(alt ? [alt.id] : [])];
    const verdicts: (RenderGateResult | null)[] = [];
    for (const id of plans) {
      let v = await currentVerdict(id);
      // A render starts only when a whole one still fits in the budget (REGATE_RENDER_ROOM_MS).
      if (!v && Date.now() - started + room() <= budgetMs && judged < limit) {
        judged++;
        const t = Date.now();
        inFlight++;
        await renderGateFor(id, { browser: await sharedBrowser() }).catch(() => undefined);
        inFlight--;
        if (!cut) {
          audits++;
          auditMs += Date.now() - t;
          auditMax = Math.max(auditMax, Date.now() - t);
        }
        // A crashed render is not stored (renderGateFor) — unknown, judged again next firing.
        v = await currentVerdict(id);
      }
      verdicts.push(v);
    }
    if (verdicts.some((v) => v === null)) left++;
    // Only a held row waiting for the chain changes its note; a queued (owner-approved) row is the sender's.
    if (r.status !== "held" || cut) return;
    const failed = verdicts.flatMap((v, k) => (v?.verdict === "fail" ? [{ k, v }] : []));
    if (failed.length) {
      const note = gateHoldNote(failed);
      if (note !== r.note) {
        const u = await db.updateTable("outreach_dispatch").set({ note }).where("id", "=", r.dispatchId).where("status", "=", "held").where("note", "=", r.note).executeTakeFirst();
        held += Number(u.numUpdatedRows ?? 0);
      }
    } else if (alt && verdicts.every((v) => v?.verdict === "pass")) {
      // THE NOTE FOLLOWS THE VERDICT (HR tölcsér, 11-29). Measured on prod: 32 of the 33 HR rows the coordinator counted
      // as „gépi kapura vár” (35 h on average) were ON the owner's page — both plans passed on their current files, the
      // main plan approved — but the note still said they waited for the machine gate. A row that went the whole chain
      // (the very test of the owner's page: approvalQueue.listPendingApprovals) says so: APPROVAL_PENDING_NOTE.
      const onPage = r.mainStatus === "approved" && !["fail", "nofile"].includes((await qaReviewState(r.mainId)).state) && (await planChainPassed(alt));
      // ADR-0552: a take-down hold („levéve a lapról”) goes to the page only with both plans generated after its stamp.
      const since = takedownSince(r.note);
      const renderedSince = since instanceof Date && (await plansGeneratedAfter([r.mainId, alt.id], since));
      // …and an offer whose BOTH current files carry the owner's live yes (his Mehet carried through a signage swap —
      // refreshMock, coordinator 12-06) goes straight back to the send queue, not to his page again
      if (onPage && r.note === QA_WAIT_NOTE && (await ownerApprovalBlock(r.mainId)) === null && (await ownerApprovalBlock(alt.id)) === null) {
        const u = await db.updateTable("outreach_dispatch").set({ status: "queued", note: `${OWNER_APPROVED_ROW_NOTE} — molinó-csere után a kapun átment` }).where("id", "=", r.dispatchId).where("status", "=", "held").where("note", "=", r.note).executeTakeFirst();
        released += Number(u.numUpdatedRows ?? 0);
        return;
      }
      // an exhausted row whose plans now both pass (EXHAUSTED_REJUDGE_PER_FIRING) is set aside no more — nor the dispatcher's second-plan hold
      const wasExhausted = r.note?.startsWith(GATE_EXHAUSTED_PREFIX) === true || r.note?.startsWith(SECOND_PLAN_CHAIN_NOTE_HEAD) === true;
      const want = onPage ? APPROVAL_PENDING_NOTE : r.note?.startsWith(GATE_HOLD_PREFIX) || wasExhausted ? QA_WAIT_NOTE : null;
      const from = r.note === QA_WAIT_NOTE || r.note === QA_WAIT_NOTE_LEGACY || r.note?.startsWith(GATE_HOLD_PREFIX) || wasExhausted || (renderedSince && want === APPROVAL_PENDING_NOTE);
      if (want && from && want !== r.note && !cut) {
        const u = await db.updateTable("outreach_dispatch").set({ note: want }).where("id", "=", r.dispatchId).where("status", "=", "held").where("note", "=", r.note).executeTakeFirst();
        if (r.note?.startsWith(GATE_HOLD_PREFIX) || wasExhausted || since) released += Number(u.numUpdatedRows ?? 0);
        else relabeled += Number(u.numUpdatedRows ?? 0);
      }
    }
  };
  // THE HARD DEADLINE (coordinator 11-27, after the 13:05 deploy: every other dispatcher firing was still killed at
  // TimeoutStartSec=600 — one audit on the loaded 2-core box took 3+ minutes, its OCR still running when the room
  // estimate had long run out). At budget + REGATE_GRACE_MS the shared browser closes (the audits in flight fail and are
  // not stored — renderGateFor), and the step returns without waiting for them.
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const timeUp = new Promise<void>((resolve) => {
    deadline = setTimeout(() => {
      cutInFlight = inFlight;
      cut = true;
      resolve();
    }, Math.max(0, budgetMs + REGATE_GRACE_MS - (Date.now() - started)));
  });
  try {
    await Promise.race([
      Promise.all(
        Array.from({ length: concurrency }, async () => {
          for (;;) {
            // Out of time: the rows not reached yet wait for the next firing (the note rules too).
            if (cut || Date.now() - started + room() > budgetMs) return;
            const i = next++;
            const r = rows[i];
            if (!r) return;
            await one(r).catch(() => undefined);
          }
        }),
      ),
      timeUp,
    ]);
  } finally {
    clearTimeout(deadline);
    const b = browser as Awaited<ReturnType<typeof chromium.launch>> | null;
    if (b) await b.close().catch(() => undefined);
    (release as (() => void) | null)?.();
  }
  left += Math.max(0, rows.length - next);
  return {
    judged, held, released, relabeled, left, toJudge, concurrency, ms: Date.now() - t0,
    ...(audits ? { auditS: Math.round(auditMs / audits / 1000), auditMaxS: Math.round(auditMax / 1000), done: audits } : {}),
    ...(cut ? { cut: true, cutInFlight } : {}),
    prepS, ocr: ocrStats(), phaseS: auditPhaseStats(),
  };
}

/**
 * How many plans the re-judging step measures at once in ONE shared browser (ADR-0500 ④, the ~2 800-plan backlog).
 * Measured 11-27 on 30 blind plans, 2 cores: 1 → 254 plans/hour, 2 → 581, 3 → 732, verdicts identical (30/30).
 * RENDER_GATE_CONCURRENCY overrides the default; the memory floor always wins.
 */
/** One plan's render-gate audit at most (measured 11-27: ~30 s, ~60 s under load) — no render starts without this much left. */
export const REGATE_RENDER_ROOM_MS = 60_000;
/** …and the measured room never more than this (one slow outlier must not stop the step's start of new audits). */
export const REGATE_ROOM_MAX_MS = 150_000;
/** After the budget the step waits at most this long for the audits in flight, then closes the browser and returns. */
export const REGATE_GRACE_MS = 15_000;
/**
 * Half the cores, at least 2 (measured 11-28 on the 8-core citoviso-2: the fixed 2 judged ~14 plans per 8-minute firing
 * with 19 GB free while 798 rows waited for the gate). The memory floor below still wins.
 */
// cores − 2 (11-29: with the OCR worker pool — photoText.OCR_WORKERS — the audits no longer queue on one core; the box
// idled at load 2–6 on 8 cores while 4 audits took ~170 s each). The memory floor below still cuts it.
// 12-02: measured on prod (18:20–18:38) the step used ~1.5 of 8 cores at concurrency 6 (13.8 CPU-min in a 9-min firing,
// 19.7 GB available) — the audits wait on the network and the OCR pool, not the CPU: one audit per core.
// 12-11 (coordinator, the 13-rule wave: ~930 plans waiting, ~550 judged an hour at 8 while the town re-pick feeds ~380 an hour
// back): measured on prod at 8 the step's browser took ~2.3 of 8 cores, CPU pressure 31 % (some), 14.7 GB available, OCR queue 0
// — tried one and a half audits per core (12): 3 firings judged 60/90/66 (~520 an hour) against ~76 a firing (~560) at 8, an
// audit 37 → 43 s, CPU pressure 31 → 38–52 %: the box's CPU is the limit, not the step. Back to one per core (at most
// REGATE_CONCURRENCY_MAX); a box past REGATE_LOAD_CAP × cores (1-min load) gets one per core even when more is set.
export const REGATE_CONCURRENCY_MAX = 8;
export const REGATE_CONCURRENCY_DEFAULT = Math.max(2, Math.min(REGATE_CONCURRENCY_MAX, os.cpus().length));
/** Past this many runnable tasks per core (1-min load average) the step judges one plan per core — the other stations come first. */
export const REGATE_LOAD_CAP = 2.5;
/** Below this much available memory (MB) one plan at a time — the dispatcher, the console and the scrapers come first. */
export const REGATE_MIN_FREE_MB = 700;
/** Each extra parallel audit needs about this much (MB): a context with two pages + its image buffers. */
export const REGATE_MB_PER_AUDIT = 350;

/**
 * The parallelism for this firing: the configured value, cut by the memory the box has free. NOT by the load average:
 * measured 11-27 the CX23 sits at load ~7 on 2 vCPU all day (the HR scout, the send tick, the test clone), so a load cut
 * would keep the step at one forever. The CPU order is the units' job (CPUWeight / Nice: the console, the send and the
 * scrapers come first); a parallel audit only takes the cycles they leave.
 */
export function regateConcurrency(env: NodeJS.ProcessEnv = process.env, mem = { freeMb: os.freemem() / 1048576, availMb: availableMb() }, load = { avg1: os.loadavg()[0] ?? 0, cores: os.cpus().length }): number {
  const asked = Number.parseInt(env.RENDER_GATE_CONCURRENCY ?? "", 10) || REGATE_CONCURRENCY_DEFAULT;
  const wanted = Math.max(1, Math.min(REGATE_CONCURRENCY_MAX, load.avg1 > REGATE_LOAD_CAP * load.cores ? Math.min(asked, load.cores) : asked));
  const avail = mem.availMb ?? mem.freeMb;
  if (avail < REGATE_MIN_FREE_MB) return 1;
  const byMem = 1 + Math.floor((avail - REGATE_MIN_FREE_MB) / REGATE_MB_PER_AUDIT);
  return Math.max(1, Math.min(wanted, byMem));
}

/** The box has memory for one more heavy step (a generation, a render) — the send and the scrapers keep theirs. */
export function memoryHasRoom(mem = { freeMb: os.freemem() / 1048576, availMb: availableMb() }): boolean {
  return (mem.availMb ?? mem.freeMb) >= REGATE_MIN_FREE_MB;
}

/** MemAvailable from /proc/meminfo (Linux; the page cache counts as free), null elsewhere. */
export function availableMb(): number | null {
  try {
    const m = /^MemAvailable:\s+(\d+) kB/m.exec(readFileSync("/proc/meminfo", "utf8"));
    return m ? Number(m[1]) / 1024 : null;
  } catch {
    return null;
  }
}

/** How many unfit rows one dispatcher firing re-plans at most (each costs the chain one main plan). */
export const REPLAN_BATCH = 40;

/**
 * A MAIN PLAN THAT CANNOT CARRY THE LEAD'S PHOTOS GOES BACK TO THE MAIN PLAN (HR approval chain, 2026-11-27).
 * Measured on prod: 39 of the 74 waiting HR rows (HU: 39 current-generator ones) could never reach the owner's
 * page, whatever the render gate said —
 *   A · the lead holds ≥ its country's minimum own photos, the mock shows fewer (the own-site photos were read
 *       into the lead AFTER the plan was made — 20:49 vs 19:43 —, or the count had included the site
 *       assessment's image count): a photo-less wordmark plan without a second plan, or a town-photo plan;
 *   B · the lead holds fewer and the mock carries no town pick at all.
 * The refresh cannot help (it re-renders the persisted photo set). So the lead's plans are taken back
 * (status 'rejected', undo data in lead.raw.replan), the row waits with REPLAN_NOTE, and the chain's main plan
 * (fo-cand.sql: a lead without a live plan) plans it again with what it holds now — its photos (A) or its
 * town's judged picture set (B; no good picture anywhere → set aside by the town-picture step). The chain's fill
 * step re-points this row to the new plan. A lead re-planned once whose NEW plan fails again is set aside with
 * the reason (PHOTO_SETASIDE_PREFIX) — never re-planned twice. Only current-generator plans (MOCK_MIN_GENERATED_AT).
 */
/**
 * ADR-0518's late-gallery re-plan, but never over the owner's Mehet (galleryGate.ts: the gallery re-plans a plan only
 * BEFORE the owner approves one). Measured on prod 12-03 01:35: 3 owner-approved plans (approved 18:06–18:14, the
 * gallery wrote at 18:20 / 23:53) were rejected and re-planned — the owner's approval was lost. A lead with any live
 * owner-approved plan keeps it; the photo rule (DISPATCH_PHOTOS_OK) still re-plans a plan that cannot go out at all.
 */
// …and the lead's own Booking / Airbnb page photos read after the plan (PAGE_PHOTOS_LATE_SQL, ADR-0610) — the same new
// evidence, the same rule: once per read (replan.gallery = the read's time), never over the owner's Mehet.
const GALLERY_REPLAN_SQL = sql<boolean>`((${GALLERY_LATE_SQL} or ${PAGE_PHOTOS_LATE_SQL}) and not exists (
  select 1 from mock_artifact oa where oa.lead_id = d.lead_id and oa.status <> 'rejected'
    and ${ownerApprovalLiveOf("oa")}))`;

export async function replanUnfitQueue(limit = REPLAN_BATCH): Promise<{ replanned: number; setAside: number; measured: number; released: number }> {
  const rows = await db
    .selectFrom("outreach_dispatch as d")
    .innerJoin("mock_artifact as a", "a.id", "d.artifact_id")
    .innerJoin("lead as l", "l.id", "d.lead_id")
    .select([
      "d.id as dispatchId",
      "d.note as note",
      "d.lead_id as leadId",
      "a.generated_at as generatedAt",
      sql<number>`(case when jsonb_typeof(a.inputs->'siteData'->'photos') = 'array' then jsonb_array_length(a.inputs->'siteData'->'photos') else 0 end)`.as("mockPhotos"),
      sql<number>`${LEAD_OWN_PHOTOS_SQL}`.as("own"),
      sql<number>`${LEAD_STORED_PHOTOS_SQL}`.as("stored"),
      sql<boolean>`(jsonb_typeof(l.raw->'material'->'usablePhotos'->'stored') = 'number'
        and (l.raw->'material'->'usablePhotos'->>'stored')::int = ${LEAD_STORED_PHOTOS_SQL})`.as("measured"),
      // the listing's photos — or the Maps gallery's (scripts/maps-card-photos.mts stamps material.placesPhotosAt,
      // owner 2026-11-30) — were read AFTER this plan was made: the plan says nothing about what they can show
      sql<boolean>`(exists (select 1 from jsonb_array_elements(coalesce(l.raw->'portalProfiles', '[]'::jsonb)) pp
        where (pp->>'fetchedAt') is not null and (pp->>'fetchedAt')::timestamptz > a.generated_at)
        or (jsonb_typeof(l.raw->'material'->'placesPhotosAt') = 'string'
          and (l.raw->'material'->>'placesPhotosAt')::timestamptz > a.generated_at))`.as("late"),
      sql<number>`${LEAD_MIN_OWN_PHOTOS_SQL}`.as("min"),
      sql<boolean>`a.inputs->'siteData'->'townPhoto' is not null`.as("town"),
      sql<boolean>`(a.inputs->'siteData'->'townPhoto' is not null or a.inputs->'siteData'->'townGallery' is not null)`.as("townPick"),
      sql<unknown>`l.raw->'replan'`.as("replan"),
      // ADR-0518 (coordinator 12-01): the Maps gallery's photos came after this plan and give the lead enough own photos
      // for the own-photo plan — new evidence: re-planned even when the plan passes the photo rule (the owner's page
      // waits for the new plan: galleryGate.ts), when the render gate's re-tries are used up, or when the lead was
      // re-planned on this way before. Once per gallery write (replan.gallery = its placesPhotosAt).
      sql<boolean>`${GALLERY_REPLAN_SQL}`.as("galleryLate"),
      // the newer of the two evidence times (a Maps gallery write, a proven Booking / Airbnb page read)
      sql<string | null>`(select max(t) from (values (l.raw->'material'->>'placesPhotosAt'), (${PAGE_PHOTOS_AT_SQL})) v(t))`.as("galleryAt"),
    ])
    .where("d.status", "=", "held")
    .where((eb) =>
      eb.or([
        eb("d.note", "in", [...CHAIN_WAIT_NOTES]),
        eb("d.note", "like", `${GATE_HOLD_PREFIX}%`),
        // set aside on the own-photo way before the measured count existed: the town way is still to try
        eb("d.note", "like", `${PHOTO_SETASIDE_PREFIX}%`),
        eb.and([eb("d.note", "like", `${GATE_EXHAUSTED_PREFIX}%`), GALLERY_REPLAN_SQL]),
      ]),
    )
    .where(LEAD_HAS_EMAIL_SQL)
    .where("a.status", "<>", "rejected")
    .where(sql<boolean>`a.generated_at >= ${MOCK_MIN_GENERATED_AT}::timestamptz`)
    .where(sql<boolean>`(not ${DISPATCH_PHOTOS_OK_SQL} or ${GALLERY_REPLAN_SQL})`)
    .orderBy(FAIR_ORDER)
    .limit(limit)
    .execute();
  let replanned = 0;
  let setAside = 0;
  let measured = 0;
  let released = 0;
  for (const r of rows) {
    const min = Number(r.min);
    const shown = Number(r.mockPhotos);
    let own = Number(r.own);
    // THE MEASURED COUNT, read back off a current plan (11-27): a lead counted ≥ min whose plan — made after its photos
    // were read — shows fewer has only that many usable photos (the generator's curation decided); the chain then plans
    // it the town-picture way at once instead of re-planning it with the same photos.
    if (own >= min && shown < min && !r.measured && !r.late) {
      await recordUsablePhotos(r.leadId, shown).catch(() => undefined);
      own = shown;
      measured++;
    }
    const route: "own" | "town" = own >= min ? "own" : "town";
    // A plan that already carries a town pick IS the town way: nothing to re-plan (a stale pick version is the refresh's
    // business). One set aside on the own way before the measured count existed goes back to the machine gate.
    if (route === "town" && r.townPick) {
      if ((r.note ?? "").startsWith(PHOTO_SETASIDE_PREFIX)) {
        const u = await db.updateTable("outreach_dispatch").set({ note: QA_WAIT_NOTE }).where("id", "=", r.dispatchId).where("status", "=", "held").where("note", "=", r.note).executeTakeFirst();
        released += Number(u.numUpdatedRows ?? 0);
      }
      continue;
    }
    const prev = (r.replan ?? null) as { at?: string; routes?: string[]; final?: string; gallery?: string } | null;
    // new gallery photos (not yet re-planned on) = new evidence: the ways tried before are tried again
    const freshGallery = !!r.galleryLate && !!r.galleryAt && prev?.gallery !== r.galleryAt;
    const routes = freshGallery ? [] : prev?.routes ?? (prev?.at ? ["own"] : []);
    const reason =
      route === "own"
        ? `a lead ${own} használható saját képe helyett a mockon ${shown}${r.town ? " és településkép" : ""} van (min. ${min})`
        : `a leadnek ${own} használható saját képe van (min. ${min}; tárolt ${Number(r.stored)}), a mockon nincs településkép`;
    if (routes.includes(route)) {
      // This way was tried: a plan made after it that fails the same rule → set aside with the reason, once.
      if (!prev?.at || new Date(String(r.generatedAt)) <= new Date(prev.at) || (r.note ?? "").startsWith(PHOTO_SETASIDE_PREFIX)) continue;
      const why = route === "own" ? `${reason} — újratervezés után is` : `${reason} — a településképes újratervezés után is (nincs jóváhagyott településkép)`;
      const note = `${PHOTO_SETASIDE_PREFIX} ${why}; nem tervezzük újra`.slice(0, 1000);
      const u = await db.updateTable("outreach_dispatch").set({ note }).where("id", "=", r.dispatchId).where("status", "=", "held").where("note", "=", r.note).executeTakeFirst();
      if (Number(u.numUpdatedRows ?? 0)) {
        await db
          .updateTable("lead")
          .set({ raw: sql`jsonb_set(raw, '{replan,final}', to_jsonb(now()::text))` as never })
          .where("id", "=", r.leadId)
          .execute();
        setAside++;
      }
      continue;
    }
    await db.transaction().execute(async (tx) => {
      const live = await tx.selectFrom("mock_artifact").select("id").where("lead_id", "=", r.leadId).where("status", "<>", "rejected").execute();
      const ids = live.map((m) => m.id);
      const u = await tx.updateTable("outreach_dispatch").set({ note: REPLAN_NOTE }).where("id", "=", r.dispatchId).where("status", "=", "held").where("note", "=", r.note).executeTakeFirst();
      if (!Number(u.numUpdatedRows ?? 0) || !ids.length) return;
      await tx.updateTable("mock_artifact").set({ status: "rejected" }).where("id", "in", ids).execute();
      // a NEW re-plan object (no `final`): the chain's replan.py takes the lead off its tried lists for this one
      const replan = {
        at: new Date().toISOString(),
        route,
        routes: [...routes, route],
        reason: freshGallery ? `a terv UTÁN a Maps-galéria ${own} saját képet hozott (min. ${min})` : reason,
        rejectedMocks: ids,
        note: r.note,
        leadPhotos: own,
        mockPhotos: shown,
        ...(freshGallery ? { gallery: r.galleryAt } : prev?.gallery ? { gallery: prev.gallery } : {}),
        ...(prev?.at ? { previous: prev } : {}),
      };
      await tx
        .updateTable("lead")
        .set({ raw: sql`coalesce(raw, '{}'::jsonb) || jsonb_build_object('replan', ${JSON.stringify(replan)}::jsonb)` as never })
        .where("id", "=", r.leadId)
        .execute();
      replanned++;
    });
  }
  return { replanned, setAside, measured, released };
}

/**
 * ⑭ A LEAD WITHOUT AN E-MAIL ADDRESS DOES NOT OCCUPY THE CHAIN (owner 2026-11-20: no e-mail → no letter, no SMS / MMS /
 * Viber; coordinator 11-27: the refresh and the regeneration spent the box on ~1 600 such rows). Every firing: a chain
 * row (waiting, set aside by the gate, or owner-approved and queued) of a lead with no address moves to NO_EMAIL_HOLD_NOTE;
 * a row in that hold whose lead has an address now (the contact finder found one) goes back to the machine gate.
 * SQL only — no render, no browser.
 */
export async function syncNoEmailHolds(): Promise<{ held: number; released: number }> {
  const held = await db
    .updateTable("outreach_dispatch as d")
    .set({ status: "held", note: NO_EMAIL_HOLD_NOTE })
    .from("lead as l")
    .whereRef("l.id", "=", "d.lead_id")
    .where("d.status", "in", ["queued", "held"])
    .where(CHAIN_ROWS)
    .where(sql<boolean>`not ${LEAD_HAS_EMAIL_SQL}`)
    .executeTakeFirst();
  const released = await db
    .updateTable("outreach_dispatch as d")
    .set({ note: QA_WAIT_NOTE })
    .from("lead as l")
    .whereRef("l.id", "=", "d.lead_id")
    .where("d.status", "=", "held")
    .where("d.note", "=", NO_EMAIL_HOLD_NOTE)
    .where(LEAD_HAS_EMAIL_SQL)
    .executeTakeFirst();
  return { held: Number(held.numUpdatedRows ?? 0), released: Number(released.numUpdatedRows ?? 0) };
}
