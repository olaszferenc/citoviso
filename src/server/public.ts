// Public web server (ADR-0022): serves the static homepage from public/ AND the
// self-serve intake API. Replaces the dev python static server on :4800.
//   GET  /                     → public/index.html
//   GET  /<static asset>       → public/<asset>
//   POST /api/mock-request     → enqueue an auto-mock, return { ok, token }
//   GET  /m/:token             → the generated preview for a request token
//   GET  /login              → login placeholder (ADR-0021 ③ builds the real one)
// Run: tsx src/server/public.ts   (persist with setsid/nohup like the preview server)

import { regionOfTenant } from "../payment/orderRegion.js";
import { warmReplyBoxes } from "../outreach/warmSender.js";
import http from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import { applyOffer, bestActiveCouponForTenant } from "../payment/offers.js";
import { readdir, readFile, stat } from "node:fs/promises";
import { createReadStream, readFileSync } from "node:fs";
import path from "node:path";
import { sql } from "kysely";

import { db } from "../db/client.js";
import { runWithViewZone, viewToday, viewZone } from "../tenant/zoneCtx.js";
import { setTenantTimeZone, tenantTimeZone, todayForSite, zonePickerDataFor } from "../tenant/timeZone.js";
import { isValidTimeZone } from "../text/zoneTime.js";
import type { ZonePickerData } from "../tenant/zonePicker.js";
import { midnightIn, todayIn, yearIn } from "../text/zoneTime.js";
import { config } from "../config.js";
import { injectConsent, markAudience } from "./consent.js";
import { isPlatformHosting, normalizeCustomDomain, PLATFORM_DOMAIN, tenantSiteUrl } from "../domains.js";
import { legacyProspectTokenForLabel, PREVIEW_CODE_RE, prospectTokenForLabelCode } from "../outreach/previewLabel.js";
import { esc, privacyPage } from "../console/views.js";
import {
  renderSuspendedPage,
  suspendedLang,
  suspendedPageData,
  type SuspendedPageData,
} from "./suspendedPage.js";
import { TENANT_LEGAL_PATHS } from "../engine/legalPages.js";
import { routesToConsole } from "./edgeRoutes.js";
import { hostingProvider, loadTenantLegal, saveTenantLegal } from "../tenant/legalIdentity.js";
import {
  adatfeldolgozasPage,
  aszfPage,
  elallasPage,
  impresszumPage,
  serveOwnLegalPage,
} from "./legalViews.js";
import { createMockRequest } from "../intake/mockRequest.js";
import { frameDemoMock } from "../generator/demoFrame.js";
import { readServableMock } from "../generator/modelHtml.js";
import { withCurrentDepthMotion } from "../engine/depthHero.js";
import {
  authenticate,
  changeTenantPassword,
  clearSession,
  currentTenant,
  safeAdminNext,
  setSession,
  updateContactEmail,
} from "../auth/tenantAuth.js";
import {
  addTenantPhotos,
  getTenantContent,
  moveTenantPhoto,
  removeTenantPhoto,
  saveTenantContent,
  getTenantContact,
  saveTenantContact,
  setTenantPhotoCaption,
  setTenantHeroMotion,
  tenantHeroMotionState,
  setTenantPhotoUnits,
  setTenantUnitPhotos,
  setTenantUnitCover,
  unitCoverPhoto,
  photosByUnit,
  rerenderTenantSnapshot,
  renderTenantModulePreview,
  renderTenantPlanPreview,
  moduleContentFor,
} from "../tenant/editor.js";
import { switchSitePlan, tenantPlanSet } from "../tenant/planSwitch.js";
import { formatDay } from "../text/day.js";
import { priceSiteView } from "../tenant/priceSiteView.js";
import { CONTACT_ERRORS, type ContactErrorKey } from "../tenant/contact.js";
import { normalizeUpload } from "../tenant/photoUpload.js";
import { getAssetStore } from "../tenant/assetStore.js";
import { isStockBytes, isStockDhash } from "../engine/stock.js";
import { dHashFromBuffer } from "../generator/photoHash.js";
import {
  adminDashboard,
  adminFullscreenPage,
  chargeRetryAnchor,
  DECLINED_NOTE_ANCHOR,
  domainSettlementSection,
  forgotPasswordPage,
  forgotPasswordSentPage,
  passwordLinkDeadPage,
  passwordSetDonePage,
  setPasswordPage,
  loginPage,
} from "./adminViews.js";
import { calendarFocus, pendingInOrder } from "./bookingViews.js";
import { HELPER_MAX_QUESTION, askBookingHelper, helperFacts, helperMealsFact } from "../ai/bookingHelper.js";
import { loadBookingSetup, saveBookingSetupSection, seasonOp } from "../tenant/bookingSetup.js";
import { bookingSetupPage, bookingSetupQuestions } from "./bookingSetupViews.js";
import { capacityError, overCapacity, siteTouristTax, stayIsTaken, stayQuote, stayRuleErrors } from "../booking/requests.js";
import { decoratePreview, parsePreviewSet } from "./modulePreview.js";
import type { AdminOpts, DomainSettlementView } from "./adminViews.js";
import { countryOfSite, countryOfTenant, siteCurrency } from "../tenant/siteCountry.js";
import { allCountriesSync, calendarSyncPortals } from "../country.js";
import { minorDigits } from "../text/money.js";
import { filterKbEntries, kbAssetPath, loadKbEntries, pickKbEntry, renderKbBody } from "../kb/kb.js";
import { localizedKbEntries } from "../i18n/kbPacks.js";
import { TENANT_LOGIN_URL, injectOwnerLogin } from "./ownerLogin.js";
import {
  filledContentFields,
  getTenantModules,
  paidButEmptyModules,
  siteShowsModule,
  setModuleHidden,
  isHideableModule,
  tenantRendersModule,
} from "../tenant/modules.js";
import { applyModuleChange } from "../tenant/moduleChange.js";
import { startModuleTry, stopModuleTry } from "../tenant/moduleTry.js";
import { createFirstChargeOrder } from "../tenant/moduleUpsell.js";
import { getSubscriptionAdmin, getSubscriptionSummary, setSubscriptionCancel } from "../tenant/subscriptionAdmin.js";
import { trialAdminState } from "../trial/admin.js";
import { createCardUpdateOrder, getWalletAdmin } from "../tenant/wallet.js";
import { isSubscriptionFrozen, revokeAutoCharge, setPendingBillingPeriod } from "../payment/subscription.js";
import { retryRenewalCharge } from "../payment/retryCharge.js";
import { chargeUpsellWithToken, openUpsellPayUrl, requestPayment } from "../payment/service.js";
import { MODULE_CATALOG } from "../modules.js";
import { DEFAULT_LANG, langName, uiLangs } from "../i18n/lang.js";
import { T, langForTenant, prepareMailLang, prepareRenderLang } from "../i18n/mail.js";
import { nationalTaxIdProblem } from "../billing/taxId.js";
import { cartReturnUrl, currentTopic, markWalkSeen, moduleTopicStep, walkItems, walkPost, walkScreen, walkWanted } from "./setupWizard.js";
import { moduleStepPanel, overviewSetupStrip, returnToWalkBar, setupTilesSection, setupWizardPage } from "./setupWizardViews.js";
import { guestSentence, loadSetupCtx } from "../tenant/moduleSetup.js";
import { peekPasswordToken, setPasswordWithToken } from "../auth/passwordLink.js";
import { sendPasswordResetLinks } from "../tenant/credentials.js";
import { loginLocked, recordLoginFailure } from "../auth/loginGuard.js";
import { getMultilang } from "../tenant/multilangCore.js";
import { multilangCardData } from "../tenant/multilangCard.js";
import { composeAmenities, splitAmenities } from "../tenant/amenityCatalog.js";
import { createMultilangOrder } from "../tenant/multilangOrder.js";
import { listTenantInvoices, listTenantAgreements, tenantInvoicePdf } from "../tenant/documents.js";
import { countUnreadMessages, isUnread, listTenantMessages, markAllMessagesRead, markMessageRead } from "../tenant/messages.js";
import { isMessageTopic } from "../tenant/messageTopics.js";
// ADR-0071/0078 — saját webcím: adat a fülhöz, rendelés, és a lokál-teszt kapu.
import { loadDomainAdmin, checkTypedDomain } from "../domains/domainAdmin.js";
import { checkWebcimAvailability } from "../domains/availability.js";
import {
  claimPackageDomain,
  createDomainUpgradeOrder,
  domainOrderBlocker,
  quoteDomainUpgrade,
  supersedePendingDomainPayments,
} from "../domains/domainUpgrade.js";
import { activeDomainCommitment } from "../domains/domainCommitment.js";
import {
  createSettlementOrder,
  openSettlement,
  settlementQuote,
  voidUnpaidSettlement,
} from "../domains/domainSettlement.js";
import { sendSettlementMail } from "../domains/settlementNotify.js";
import { payEntryUrl } from "../payment/payEntryUrl.js";
import { isMockDomainProvisioning, runDomainProvisioning } from "../domains/provisionDomain.js";
import {
  bookingVerdictPage,
  bookingDecideConfirmPage,
  guestCancelConfirmPage,
  guestCancelDonePage,
  hasSettingsScreen,
  moduleSettingsSection,
  type MealsFormEcho,
  type NewUnitView,
  reviewThanksPage,
  reviewVerdictPage,
  reviewDecideConfirmPage,
  type HouseSaved,
} from "./moduleConfigViews.js";
import { createReview, decideReview, getReviews, peekReviewDecision } from "../reviews/reviews.js";
import { getPlaceRating } from "../reviews/placeRating.js";
import {
  createUnit,
  deleteUnit,
  unitDeletionImpacts,
  ensureUnits,
  setUnitAmenities,
  setUnitSeasonalOnly,
  setUnitPriceOnRequest,
  settleFormerWhole,
  settleHouse,
  setHouseOnly,
  DEFAULT_UNIT_NAME,
  getUnits,
  adminUnitOrder,
  bookableUnits,
  guestUnits,
  isBookableUnit,
  isWholeOnlySite,
  unitBelongsToSite,
  updateUnit,
} from "../tenant/units.js";
import {
  bookingExpireHours,
  cancelRequest,
  createBookingRequest,
  decideRequest,
  peekDecision,
  getRequests,
  loadOfferView,
  markRequestsSeen,
  peekCancelView,
  peekGuestOffer,
  recordOfferAcceptedByOwner,
  respondToOffer,
  sendOffer,
  getSentOffers,
  pendingRequestCount,
  parseOfferAmount,
} from "../booking/requests.js";
import { RE_GUEST_CANCEL, RE_GUEST_OFFER, RE_OWNER_OFFER, RE_OWNER_DECIDE, RE_OWNER_REVIEW, servesOnTenantHostToo } from "./mailLinkRoutes.js";
import {
  guestOfferPage,
  guestOfferResultPage,
  ownerOfferPage,
  ownerOfferSentPage,
} from "./offerViews.js";
import { createEnquiry } from "../booking/enquiry.js";
import {
  addSeasonPrice,
  deletePrice,
  formatAmount,
  getUnitPrices,
  moveSeasonPrice,
  setBasePrice,
  setSeasonYearPrice,
  updateSeasonPrice,
  unitPriceStatus,
  type UnitPriceStatus,
} from "../tenant/prices.js";
import { sitePriceGaps } from "../tenant/priceGap.js";
import { buildUnitFeed, normaliseFeedUrl, syncCalendarLink } from "../booking/sync.js";
import {
  getSiteModuleConfig,
  hasPreviousModuleConfig,
  restorePreviousModuleConfig,
  setSiteModuleConfig,
} from "../tenant/siteModuleConfig.js";
import {
  addCalendarLink,
  deleteCalendarLink,
  EXPORT_PORTALS,
  getCalendarLinks,
  getBlockedDaysFrom,
  getExportFeedUrl,
  getLinkConflicts,
  getSyncRuns,
  sharedImportLinks,
  getMonthAvailability,
  normaliseMonth,
  setManualMonthBlocks,
  unitByFeedToken,
} from "../tenant/availability.js";
import { MODULE_CONFIG_REGISTRY, effectiveModuleConfig, type ModuleConfigValues } from "../moduleConfig.js";
import { asksChildren, chosenPlan, clampChildren, countedChildAge, MEAL_PLAN_IDS, mealLines, mealPlanLabel, minorsTaxNote, offeredPlans, parseMealsForm, readMeals, taxPayers } from "../tenant/meals.js";
import { recordSiteVisit } from "../analytics/siteVisit.js";
import { recordGuestContact } from "../analytics/guestContact.js";
import { recordSiteView, recordTenantUserActivity, watchAdminRequest } from "../analytics/tenantActivity.js";
import { readOrder, readPicks, resolvePicks, sanitizePicks, siteOwnSettlement, siteProgramPool } from "../events/picks.js";
import { distanceKm } from "../events/gates.js";
import { getTrafficReport, getVisitorSeries } from "../analytics/trafficReport.js";
import { messageTitle } from "../tenant/messagePreview.js";
import { clientIp } from "./clientIp.js";
import { brakeKey, RequestBrake } from "./requestBrake.js";
import { crossOriginRefusal } from "./originGuard.js";
import { sendAccountActionMail, storedCardLabel } from "../payment/accountMail.js";
import { faviconSvg } from "../ui/brand.js";
import { servePwa, withPwaHead } from "../ui/pwa.js";
import { renderHomepage } from "./homepage.js";
import {
  getCurrency,
  getOneTimePrice,
  loadPricing,
  getOwnDomainOffered,
} from "../pricing.js";

/**
 * Elek IT A5 (2026-10-11): the 410 "this link is no longer valid" answer was the one
 * failure branch on the login path that wrote nothing — a buyer stuck on a dead link
 * left no trace. One line per refusal; ⛔ never the token itself (the journal is read
 * by people, the token is a password-equivalent while it lives).
 */
function passwordLinkDeadLogLine(method: "GET" | "POST", reason: "unknown" | "used" | "expired", username?: string): string {
  const why = reason === "used" ? "már felhasznált" : reason === "expired" ? "lejárt" : "ismeretlen";
  return `[auth] jelszó-link elutasítva (410, ${method}) — ${why} link${username ? ` · ${username}` : ""}`;
}

/**
 * Console (operator) login URL for the cross-realm link on the customer login.
 * In production the console lives on its own admin subdomain behind TLS; the
 * ":4600" form is a LOCAL-DEV fallback only (that port is firewalled in prod, so
 * emitting it publicly produced a dead link).
 */
function consoleLoginUrl(req: http.IncomingMessage): string {
  if (config.consoleUrl) return `${config.consoleUrl.replace(/\/+$/, "")}/login`;
  const host = String(req.headers.host ?? "").split(":")[0]!.toLowerCase();
  if (!host) return "";
  // Any platform host (citoviso.com, www, a tenant subdomain) → the admin subdomain.
  if (host === PLATFORM_DOMAIN || host.endsWith(`.${PLATFORM_DOMAIN}`)) {
    return `https://admin.${PLATFORM_DOMAIN}/login`;
  }
  return `http://${host}:4600/login`; // local dev / Tailscale IP
}

const PORT = Number(process.env.PUBLIC_PORT ?? "4800");
const PUBLIC_DIR = path.resolve(process.cwd(), "public");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
};

/**
 * A süti-sáv + a Barion Pixel beillesztése a KÖZÖS kimeneten.
 *
 * ⛔ A snippet és a CÍMZETT-szabály a `src/server/consent.ts`-ben él, mert a
 * `citoviso.com` élesben KÉT processz között van felosztva (nginx), és a másik
 * processz (konzol :4600) viszi a vevő fizetési útját. Egy szabály két példányban
 * két igazság — a `/privacy` és az `/adatvedelem` pontosan ezt csinálta.
 */
/**
 * A VENDÉGNEK szóló lapok — a határ, egy helyen.
 *
 * ⚠️ A minták NEVESÍTVE vannak, és a route-ok UGYANEZEKET használják lentebb: egy
 * szabály két példányban két igazság, és a lemondó-útvonal mintája már eddig is két
 * helyen élt. Aki új vendég-lapot vesz fel, ide is beírja — és az őr
 * (`scripts/consent-style-check.mts`) a RENDERELT lapon méri, hogy sikerült-e.
 */
const RE_MOCK_PREVIEW = /^\/m\/([a-f0-9]{8,64})$/;
const RE_PREVIEW_SITE = /^\/site\/([A-Za-z0-9_-]{10,64})$/;
// The mail-linked routes live in ONE module, shared with the tenant-host dispatcher
// below and with scripts/guest-link-host-check.mts (see mailLinkRoutes.ts for why).
const GUEST_PAGE_ROUTES: readonly RegExp[] = [
  // A generált szállás-oldal MAGA, csak másik ajtón: a `/site/<preview_token>` ugyanazt
  // a `sites/<tenant>/index.html`-t adja ki, amit a tenant-host (mérve: bájtazonos
  // forrás), a `/m/<token>` pedig annak a bemutató-változatát — amit ráadásul HIDEG
  // megkeresésben kap meg valaki, aki semmit nem kért tőlünk.
  RE_PREVIEW_SITE,
  RE_MOCK_PREVIEW,
  // A vendég lemondó lapjai (GET megerősítés + POST eredmény). Itt a vendég a saját
  // foglalását mondja le a szállásadónál — nálunk semmit nem fizet.
  RE_GUEST_CANCEL,
  // A vendég ajánlat-lapja (booking-offer ⑪): ugyanaz a vendég, ugyanaz a szállás.
  RE_GUEST_OFFER,
];

function send(res: http.ServerResponse, code: number, body: string | Buffer, type = "text/html; charset=utf-8"): void {
  const out =
    typeof body === "string" && type.startsWith("text/html") ? injectConsent(body, res) : body;
  res.writeHead(code, { "Content-Type": type });
  res.end(out);
}

async function readRawBody(req: http.IncomingMessage, limit = 64_000): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    // Over the limit: keep DRAINING, stop keeping. Throwing inside the loop destroyed
    // the request mid-upload, so the refusal never reached the browser and its XHR
    // hung at 100% — holding up every file queued behind it.
    if (size <= limit) chunks.push(c as Buffer);
  }
  if (size > limit) throw new Error("body too large");
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * One photo per request (the Fotók tab and the room editor both send them one by
 * one): 6 MB of image is ~8 MB as base64, plus the JSON around it. The global 64 KB
 * cap refused every real photo.
 */
const PHOTO_BODY_LIMIT = 8_500_000;

async function readJsonBody(req: http.IncomingMessage, limit?: number): Promise<Record<string, unknown>> {
  const raw = await readRawBody(req, limit);
  if (!raw) return {};
  return JSON.parse(raw) as Record<string, unknown>;
}

async function readFormBody(req: http.IncomingMessage): Promise<URLSearchParams> {
  return new URLSearchParams(await readRawBody(req));
}

/** One own-domain order submission at a time per tenant (ADR-0362, Elek B1). */
const domainOrderLocks = new Map<string, Promise<void>>();
async function domainOrderLock(tenantId: string): Promise<() => void> {
  const prev = domainOrderLocks.get(tenantId) ?? Promise.resolve();
  let done!: () => void;
  const mine = new Promise<void>((r) => (done = r));
  const chained = prev.then(() => mine);
  domainOrderLocks.set(tenantId, chained);
  await prev;
  return () => {
    done();
    if (domainOrderLocks.get(tenantId) === chained) domainOrderLocks.delete(tenantId);
  };
}


function redirect(res: http.ServerResponse, to: string): void {
  res.writeHead(302, { Location: to });
  res.end();
}

/**
 * Redirect after a save that CHANGES WHAT THE GUEST SEES.
 *
 * The public page is a static snapshot (sites/<tenant>/index.html): a DB write on
 * its own changes nothing a visitor can load. Measured 2026-09-08 on the owner's
 * own site: two units added at 18:18 and 18:20 sat in `site_unit` while the served
 * page — written at 18:16 — still showed a single room. The admin said "Mentve",
 * the site said otherwise, and nothing in between reported the gap.
 *
 * So the re-render is not a per-route detail to remember: every content-affecting
 * admin save goes out through THIS door, and scripts/snapshot-propagation-check.mts
 * fails the build if a new one does not (or is not listed there with a reason).
 */
/** ADR-0241 — the contact form's fields; an absent field stays `undefined` (= keep). */
function contactEditsFrom(form: URLSearchParams): import("../tenant/contact.js").ContactEdits {
  const get = (k: string) => (form.has(k) ? (form.get(k) ?? "") : undefined);
  return { address: get("address"), phone: get("phone"), email: get("email"), lat: get("lat"), lon: get("lon") };
}

/** Refused fields travel back as `pe=<key>` — keys, never free text in the URL. */
function contactErrorQuery(errors: readonly ContactErrorKey[]): string {
  return errors.length ? "&" + errors.map((e) => `pe=${encodeURIComponent(e)}`).join("&") : "&pe=save";
}

function contactErrorsFrom(params: URLSearchParams): ContactErrorKey[] {
  return params.getAll("pe").filter((k): k is ContactErrorKey => k in CONTACT_ERRORS);
}

async function redirectRerendered(
  res: http.ServerResponse,
  tenantId: string,
  to: string,
): Promise<void> {
  // Best-effort: a render failure must not swallow a save the owner already made —
  // it is louder in the log than a lost redirect would be in the browser.
  try {
    await rerenderTenantSnapshot(tenantId);
  } catch (e) {
    console.error(`[admin] snapshot ÚJRARENDERELÉS HIBA (tenant ${tenantId}):`, e);
  }
  redirect(res, to);
}

/** Serve a file from public/, blocking path traversal. */
async function serveStatic(res: http.ServerResponse, urlPath: string, range?: string): Promise<void> {
  const rel = decodeURIComponent(urlPath.split("?")[0]);
  const clean = path.normalize(rel).replace(/^(\.\.[/\\])+/, "");
  const target = clean === "/" || clean === "" ? "index.html" : clean.replace(/^\/+/, "");
  const abs = path.join(PUBLIC_DIR, target);
  if (!abs.startsWith(PUBLIC_DIR)) return send(res, 403, "Forbidden", "text/plain");
  // Video (the portal-calendar tutorial): byte ranges, or the player cannot seek and
  // Safari does not play it at all.
  if (path.extname(abs) === ".webm" || path.extname(abs) === ".mp3") return serveVideo(res, abs, range);
  try {
    const buf = await readFile(abs);
    send(res, 200, buf, MIME[path.extname(abs)] ?? "application/octet-stream");
  } catch {
    send(res, 404, "<h1>404</h1>", "text/html; charset=utf-8");
  }
}

/** A video file with HTTP byte-range support (206), streamed, never read whole. */
async function serveVideo(res: http.ServerResponse, abs: string, range?: string): Promise<void> {
  let size: number;
  try {
    const st = await stat(abs);
    if (!st.isFile()) throw new Error("not a file");
    size = st.size;
  } catch {
    return send(res, 404, "<h1>404</h1>", "text/html; charset=utf-8");
  }
  const head = { "Content-Type": MIME[path.extname(abs)] ?? "video/webm", "Accept-Ranges": "bytes", "Cache-Control": "public, max-age=86400" };
  const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
  if (range && !m) {
    res.writeHead(416, { ...head, "Content-Range": `bytes */${size}` });
    return void res.end();
  }
  if (!m) {
    res.writeHead(200, { ...head, "Content-Length": String(size) });
    createReadStream(abs).pipe(res);
    return;
  }
  // "bytes=a-b", "bytes=a-" or the suffix form "bytes=-n" (the last n bytes)
  let start = m[1] === "" ? Math.max(0, size - Number(m[2] || 0)) : Number(m[1]);
  let end = m[1] === "" || m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  if (m[1] === "" && m[2] === "") { start = 0; end = size - 1; }
  if (start > end || start >= size) {
    res.writeHead(416, { ...head, "Content-Range": `bytes */${size}` });
    return void res.end();
  }
  res.writeHead(206, { ...head, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) });
  createReadStream(abs, { start, end }).pipe(res);
}

/**
 * ⛔ MÉRT PROBLÉMA (2026-09-11): a CDN a saját CSS/JS fájljainkat NÉGY ÓRÁRA
 * gyorsítótárazza (`cache-control: max-age=14400`, `cf-cache-status: HIT`), és
 * purge-kulcsunk nincs. A süti-sáv így élesen a lap ALJÁRA esett (`position:
 * static`, a doboz teteje 12560px egy 844px magas nézetben): a HTML már az ÚJ
 * volt, a stíluslap még a RÉGI. A deploy zöld volt, a látogató mégis törött
 * oldalt kapott — és a fizetési sáv is rossz méretben jelent meg.
 *
 * Ezért a hivatkozás a TARTALOMHOZ kötődik: a fájl rövid tartalom-ujjlenyomata
 * bekerül a query-be, tehát megváltozott tartalomhoz ÚJ cím tartozik, amit a
 * gyorsítótár nem ismerhet. Boot-időben számoljuk (deploy után a fájlok nem
 * változnak), így kérésenként nincs lemez-olvasás.
 */
const assetVersions = new Map<string, string>();
async function assetVersion(rel: string): Promise<string> {
  const cached = assetVersions.get(rel);
  if (cached) return cached;
  let v = "0";
  try {
    const buf = await readFile(path.join(PUBLIC_DIR, rel.replace(/^\//, "")));
    v = createHash("sha1").update(buf).digest("hex").slice(0, 8);
  } catch {
    /* hiányzó fájl: verzió nélkül megy — a 404-et nem ez a réteg oldja meg */
  }
  assetVersions.set(rel, v);
  return v;
}

/** A SAJÁT css/js hivatkozásainkhoz ?v=<tartalom-ujjlenyomat>, hogy a CDN ne
 *  szolgálhasson ki elavult HTML+CSS párost. */
async function withAssetVersions(html: string): Promise<string> {
  const refs = [...html.matchAll(/(?:href|src)="(\/assets\/[^"?]+\.(?:css|js))"/g)].map((m) => m[1]!);
  let out = html;
  for (const rel of [...new Set(refs)]) {
    const v = await assetVersion(rel);
    out = out.split(`"${rel}"`).join(`"${rel}?v=${v}"`);
  }
  return out;
}

/** Serve the marketing homepage, rendered with its live prices (src/server/homepage.ts). */
async function serveHomepage(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
): Promise<void> {
  let html: string;
  try {
    html = await readFile(path.join(PUBLIC_DIR, "index.html"), "utf8");
  } catch {
    return send(res, 404, "<h1>404</h1>", "text/html; charset=utf-8");
  }
  const rendered = await withAssetVersions(await renderHomepage(html, req.headers, url.searchParams.get("region")));
  // The language is the browser's (homepageLang), the price list the visitor's country
  // (homepagePriceRegion, CF-IPCountry): caches key on both headers.
  res.setHeader("Vary", "Accept-Language, CF-IPCountry");
  // Installable citoviso.com app (2026-11-19, src/ui/pwa.ts).
  send(res, 200, withPwaHead(rendered, "public"));
}

/**
 * The browser's language for a platform page without a hint (login, the installed app): the
 * first Accept-Language tag a country row speaks and the UI has; "" = none (the caller keeps
 * Hungarian). One rule for the login and the PWA (nemzetközi audit 2026-11-27).
 */
function browserCountryLang(req: http.IncomingMessage): string {
  const spoken = new Set(allCountriesSync().map((c) => c.defaultLang));
  for (const part of String(req.headers["accept-language"] ?? "").split(",")) {
    const tag = part.split(";")[0]!.trim().toLowerCase().split("-")[0]!;
    if (tag && spoken.has(tag) && uiLangs().includes(tag)) return tag;
  }
  return "";
}

/** Serve the generated preview HTML for a request token. */
async function servePreview(res: http.ServerResponse, token: string): Promise<void> {
  const row = await db
    .selectFrom("mock_request")
    .leftJoin("mock_artifact", "mock_artifact.id", "mock_request.artifact_id")
    .select(["mock_request.status as status", "mock_artifact.path as path", "mock_artifact.inputs as inputs"])
    .where("mock_request.token", "=", token)
    .executeTakeFirst();
  if (!row) return send(res, 404, "<h1>Nincs ilyen előnézet.</h1>");
  if (!row.path) {
    return send(
      res,
      200,
      `<!DOCTYPE html><meta charset="utf-8"><title>Készül</title>` +
        `<div style="font:16px system-ui;max-width:480px;margin:80px auto;text-align:center">` +
        `<h2>Az előnézete még készül…</h2><p>Néhány pillanat, és frissítsd az oldalt.</p></div>`,
    );
  }
  try {
    const html = await readServableMock(path.resolve(process.cwd(), row.path), row.inputs);
    send(res, 200, await frameDemoMock(html)); // demo-framing footer at serve time (§A)
  } catch {
    send(res, 404, "<h1>Az előnézet fájl nem található.</h1>");
  }
}

/** Tenant-uploaded asset: /uploads/<tenantUuid>/<file> (path-traversal guarded). */
async function serveUpload(res: http.ServerResponse, pathname: string): Promise<void> {
  const up = pathname.match(/^\/uploads\/([0-9a-f-]{36})\/([A-Za-z0-9._-]+)$/);
  if (!up) return send(res, 404, "<h1>404</h1>");
  const abs = path.resolve(process.cwd(), "sites", up[1]!, "uploads", up[2]!);
  const root = path.resolve(process.cwd(), "sites", up[1]!, "uploads");
  if (!abs.startsWith(root)) return send(res, 403, "Forbidden", "text/plain");
  try {
    const buf = await readFile(abs);
    send(res, 200, buf, MIME[path.extname(abs)] ?? "application/octet-stream");
  } catch {
    send(res, 404, "<h1>404</h1>");
  }
}

/** The tenant site a request's Host resolves to, or null for platform hosts (0017). */
interface TenantHostSite {
  readonly path: string | null;
  /** ADR-0108: the visit rows hang off the site, not just the tenant. */
  readonly siteId: string;
  readonly tenantId: string;
  readonly slug: string | null;
  readonly customDomain: string | null;
  /** ADR-0080: 'suspended' (billing freeze) serves a 503 courtesy page, NOT a
   *  silent 404 — Retry-After keeps Google from dropping the site's index. */
  readonly status: "live" | "suspended";
  /** ADR-0041: the request arrived on the <slug>.citoviso.com host (not the custom domain). */
  readonly viaSlug: boolean;
  /** ADR-0356: the request arrived on a FORMER slug of the site (site_slug_alias) — GET/HEAD
   *  301 to the site's current address; anything else is served in place. */
  readonly viaAlias?: boolean;
  /** ADR-0362 (Elek K5): the request arrived on `www.<custom domain>` — GET/HEAD 301 to the
   *  bare custom domain (the zone points `www` at us too, ADR-0103 ③). */
  readonly viaWww?: boolean;
}

/** ADR-0356: the live site a former platform slug (site_slug_alias) belongs to. */
async function resolveAliasSite(label: string): Promise<TenantHostSite | null> {
  const row = await db
    .selectFrom("site_slug_alias")
    .innerJoin("site", "site.id", "site_slug_alias.site_id")
    .select([
      "site.id as siteId",
      "site.path as path",
      "site.tenant_id as tenantId",
      "site.slug as slug",
      "site.custom_domain as customDomain",
      "site.status as status",
    ])
    .where("site.status", "in", ["live", "suspended"])
    .where(sql<string>`lower(site_slug_alias.slug)`, "=", label.toLowerCase())
    .executeTakeFirst();
  return row ? ({ ...row, viaSlug: true, viaAlias: true } as TenantHostSite) : null;
}

/**
 * ADR-0356: where a former-slug request goes — the site's current host (its live custom
 * domain first, as ADR-0041's slug → domain 301; not a mock-registrar domain, which does
 * not exist in DNS), same path, same query. The old address keeps every link ever sent
 * working: mails, the outreach link, the owner's own business card.
 */
function aliasRedirectHost(site: TenantHostSite): string | null {
  if (site.customDomain && !isMockDomainProvisioning()) return site.customDomain;
  return site.slug ? `${site.slug}.${PLATFORM_DOMAIN}` : null;
}

/** A *.citoviso.com subdomain other than www/admin — a tenant's or a lead's preview host. */
function isTenantishHost(req: http.IncomingMessage): boolean {
  const host = String(req.headers.host ?? "").split(":")[0]!.toLowerCase();
  if (!host.endsWith(`.${PLATFORM_DOMAIN}`)) return false;
  return host !== `www.${PLATFORM_DOMAIN}` && host !== `admin.${PLATFORM_DOMAIN}`;
}

/**
 * Map the request Host to a LIVE tenant site: <slug>.citoviso.com (platform
 * subdomain) or the tenant's own custom domain. Platform hosts (citoviso.com,
 * www, admin, any non-matching name) return null → normal site routing.
 */
async function resolveTenantSite(req: http.IncomingMessage): Promise<TenantHostSite | null> {
  const host = String(req.headers.host ?? "").split(":")[0]!.toLowerCase();
  if (!host || host === PLATFORM_DOMAIN || host === `www.${PLATFORM_DOMAIN}`) return null;

  const suffix = `.${PLATFORM_DOMAIN}`;
  const isSub = host.endsWith(suffix);
  // A platform subdomain resolves by its slug label; anything else may be a
  // custom domain the tenant registered through us.
  const label = isSub ? host.slice(0, -suffix.length) : null;
  if (label && (label.includes(".") || label === "admin")) return null; // deeper/reserved hosts stay ours

  const row = await db
    .selectFrom("site")
    .select(["id as siteId", "path", "tenant_id as tenantId", "slug", "custom_domain as customDomain", "status"])
    .where("status", "in", ["live", "suspended"])
    .where((eb) =>
      label
        ? eb(sql<string>`lower(site.slug)`, "=", label)
        : eb(sql<string>`lower(site.custom_domain)`, "=", host),
    )
    .executeTakeFirst();
  if (row) return { ...row, viaSlug: !!label } as TenantHostSite;
  if (label) return resolveAliasSite(label);
  // ADR-0362 (Elek K5): `www.<custom domain>` is the same site — answered with a 301 to the
  // bare name (one canonical host), not with our marketing page. Any OTHER unknown host
  // keeps today's behaviour (falls through to the platform routing).
  if (host.startsWith("www.")) {
    const bare = host.slice(4);
    const www = await db
      .selectFrom("site")
      .select(["id as siteId", "path", "tenant_id as tenantId", "slug", "custom_domain as customDomain", "status"])
      .where("status", "in", ["live", "suspended"])
      .where(sql<string>`lower(site.custom_domain)`, "=", bare)
      .executeTakeFirst();
    if (www) return { ...www, viaSlug: false, viaWww: true } as TenantHostSite;
  }
  return null;
}

/** ADR-0403: is this host (or its www.) the own domain of a site whose subscription ended? */
async function isRetiredCustomDomain(req: http.IncomingMessage): Promise<boolean> {
  const host = String(req.headers.host ?? "").split(":")[0]!.toLowerCase();
  if (!host || host === PLATFORM_DOMAIN || host.endsWith(`.${PLATFORM_DOMAIN}`)) return false;
  const bare = host.startsWith("www.") ? host.slice(4) : host;
  const row = await db
    .selectFrom("site")
    .select("id")
    .where("status", "=", "deactivated")
    .where(sql<string>`lower(site.custom_domain)`, "=", bare)
    .executeTakeFirst();
  return row !== undefined;
}

/** Platform labels that are ours, not a tenant slug. */
/** Elek ÚJ-A1: the refusal of an admin write that names another tenant's object. */
const UNIT_NOT_FOUND = "Ez a szoba nem található.";
const BOOKING_NOT_FOUND = "Ez a foglalás nem található.";

const RESERVED_SUBDOMAINS = new Set(["www", "admin", "api", "mail", "app", "static", "assets"]);

/**
 * True for a `<label>.citoviso.com` host that did NOT resolve to a live site.
 * Falling through to the marketing landing there is wrong twice over: the owner
 * who follows their own site link is shown OUR homepage (reads as "my site is
 * gone" right after paying), and every made-up subdomain would answer 200 with
 * identical content — duplicate content across the whole *.citoviso.com network,
 * the exact reputation risk ADR-0041 guards against.
 */
function isUnclaimedTenantHost(req: http.IncomingMessage): boolean {
  const host = String(req.headers.host ?? "").split(":")[0]!.toLowerCase();
  const suffix = `.${PLATFORM_DOMAIN}`;
  if (!host.endsWith(suffix)) return false;
  const label = host.slice(0, -suffix.length);
  return !!label && !label.includes(".") && !RESERVED_SUBDOMAINS.has(label);
}

/** The first label of a `<label>.citoviso.com` host (lowercase). */
function hostLabel(req: http.IncomingMessage): string {
  const host = String(req.headers.host ?? "").split(":")[0]!.toLowerCase();
  return host.slice(0, -`.${PLATFORM_DOMAIN}`.length);
}

/** ADR-0578: the preview code of a `/<code>` (or `/<code>/`) path — null for any other path. */
function previewCodeOfPath(pathname: string): string | null {
  const seg = pathname.replace(/^\/|\/$/g, "");
  return seg && !seg.includes("/") && PREVIEW_CODE_RE.test(seg) ? seg : null;
}

/**
 * ADR-0578: THE answer of a preview host that shows no plan — the bare host, a wrong code,
 * an unknown label. One page, byte for byte, whichever it was: a difference would tell a
 * guesser that the label exists. Never indexed, never cached.
 */
async function sendPreviewUnavailable(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const lang = await prepareRenderLang(browserCountryLang(req) || DEFAULT_LANG);
  res.setHeader("x-robots-tag", "noindex, nofollow");
  res.setHeader("cache-control", "no-store");
  return send(res, 404, `<h1>${T(lang, "Ez az oldal még nem érhető el.")}</h1>`);
}

/** Request headers the console's /p/<token> page may read (language, device, own-view, consent). */
const PREVIEW_FORWARD_HEADERS = [
  "user-agent", "accept", "accept-language", "cookie", "x-real-ip",
  "cf-connecting-ip", "cf-ipcountry", "x-forwarded-proto",
];

/**
 * ADR-0330: serve the console's /p/<token> page on the lead's preview host, in place.
 * The console is the ONLY renderer of that page (tracking, configurator, owned/opt-out
 * framing) — duplicating it here would be a second truth. The GET records nothing
 * (ADR-0291), so the internal hop changes no measurement.
 */
async function proxyPreviewPage(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  token: string,
  search: string,
): Promise<void> {
  const consolePort = Number(process.env.CONSOLE_PORT ?? "4600");
  const headers: Record<string, string> = {};
  for (const h of PREVIEW_FORWARD_HEADERS) {
    const v = req.headers[h];
    if (typeof v === "string") headers[h] = v;
  }
  try {
    const r = await fetch(`http://127.0.0.1:${consolePort}/p/${encodeURIComponent(token)}${search}`, {
      headers,
      redirect: "manual",
    });
    const out: Record<string, string | string[]> = {
      "content-type": r.headers.get("content-type") ?? "text/html; charset=utf-8",
      // A preview is never indexable, whatever the page itself says (ADR-0014).
      "x-robots-tag": "noindex, nofollow",
      "cache-control": "no-store",
    };
    const cookies = r.headers.getSetCookie();
    if (cookies.length) out["set-cookie"] = cookies;
    const loc = r.headers.get("location");
    if (loc) out.location = loc;
    res.writeHead(r.status, out);
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (err) {
    console.error(`[public] preview host → console /p/ failed:`, (err as Error).message);
    send(res, 502, "<h1>Az oldal átmenetileg nem érhető el.</h1><p>Kérjük, próbálja újra néhány perc múlva.</p>");
  }
}

/**
 * ADR-0366 — what nginx does for a CONSOLE_EDGE_PREFIXES path (edgeRoutes.ts): pass the
 * request to the console as-is (method, body, Host, client headers) and relay the answer.
 * Only reachable without nginx in front (see the call site).
 */
async function proxyEdgeToConsole(req: http.IncomingMessage, res: http.ServerResponse, pathAndSearch: string): Promise<void> {
  const consolePort = Number(process.env.CONSOLE_PORT ?? "4600");
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (typeof v === "string" && !["connection", "content-length", "transfer-encoding", "keep-alive"].includes(k)) headers[k] = v;
  }
  headers["x-real-ip"] ??= req.socket.remoteAddress ?? "";
  try {
    let body: Buffer | undefined;
    if (req.method !== "GET" && req.method !== "HEAD") {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const c of req) {
        size += (c as Buffer).length;
        // nginx: client_max_body_size 25m
        if (size > 25 * 1024 * 1024) return send(res, 413, "too large");
        chunks.push(c as Buffer);
      }
      body = Buffer.concat(chunks);
    }
    const r = await fetch(`http://127.0.0.1:${consolePort}${pathAndSearch}`, {
      method: req.method,
      headers,
      ...(body ? { body: new Uint8Array(body) } : {}),
      redirect: "manual",
    });
    const out: Record<string, string | string[]> = {};
    r.headers.forEach((v, k) => {
      if (!["set-cookie", "content-length", "content-encoding", "transfer-encoding", "connection"].includes(k)) out[k] = v;
    });
    const cookies = r.headers.getSetCookie();
    if (cookies.length) out["set-cookie"] = cookies;
    res.writeHead(r.status, out);
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (err) {
    console.error(`[public] preview host → console ${pathAndSearch.split("?")[0]} failed:`, (err as Error).message);
    send(res, 502, "<h1>Az oldal átmenetileg nem érhető el.</h1><p>Kérjük, próbálja újra néhány perc múlva.</p>");
  }
}

/**
 * DEV-ONLY tenant access by slug path (/t/<slug>). Locally the wildcard host does
 * not resolve and a browser cannot set a Host header, so without this a local
 * end-to-end test can never open the site it just activated.
 *
 * ⚠️ Disabled whenever this process serves the real platform: on citoviso.com a
 * /t/<slug> URL would be a SECOND address for every tenant site, competing with
 * its own canonical — the duplicate-content problem ADR-0041 exists to prevent.
 */
const DEV_SLUG_PATH = !isPlatformHosting(config.publicSiteUrl);

/**
 * ADR-0110 — public path → legal snapshot filename on the tenant's own host.
 *
 * Derived from TENANT_LEGAL_PATHS so the router, the footer links and the renderer
 * cannot drift apart: the dead `href="#"` in the footer existed precisely because
 * the link and the page were never tied to one another.
 */
const LEGAL_SNAPSHOT_FILES: Readonly<Record<string, string>> = {
  [TENANT_LEGAL_PATHS.privacy]: "adatvedelem.html",
  [TENANT_LEGAL_PATHS.imprint]: "impresszum.html",
};

async function resolveDevSlugSite(slug: string): Promise<TenantHostSite | null> {
  const row = await db
    .selectFrom("site")
    .select(["id as siteId", "path", "tenant_id as tenantId", "slug", "custom_domain as customDomain", "status"])
    .where("status", "in", ["live", "suspended"])
    .where(sql<string>`lower(site.slug)`, "=", slug.toLowerCase())
    .executeTakeFirst();
  return row ? ({ ...row, viaSlug: true } as TenantHostSite) : resolveAliasSite(slug);
}

/** The site's canonical public host: custom domain first, else the platform slug host. */
function tenantCanonicalHost(site: TenantHostSite): string | null {
  if (site.customDomain) return site.customDomain;
  if (site.slug) return `${site.slug}.${PLATFORM_DOMAIN}`;
  return null;
}

/** Serve a tenant host: the live snapshot at "/", robots/sitemap (ADR-0041), its uploads,
 *  else 404 in-site. A slug host with a live custom domain 301s there (ADR-0041 — otherwise
 *  the ranking equity accrued on the slug would be lost at the domain upsell). */
/** Throttle for the public guest endpoints — a guest form is an open door, and a row is
 *  cheap to create but expensive to clean up. Keyed on endpoint · tenant · `clientIp()`
 *  (ADR-0280; Elek F-5: it was one per-IP counter shared by every tenant and endpoint). */
const guestBrake = new RequestBrake();
function throttled(req: http.IncomingMessage, route: string, tenantId: string, limit: number, windowMs: number): boolean {
  return guestBrake.hit(brakeKey(route, tenantId, clientIp(req)), limit, windowMs);
}

/** ADR-0080 ⑦: bearer-secret check of the SMS-relay API (constant-time). */
function smsRelayAuthorized(req: http.IncomingMessage): boolean {
  const secret = config.smsRelaySecret;
  if (!secret) return false; // feature off → the routes 404
  const header = String(req.headers.authorization ?? "");
  const given = header.startsWith("Bearer ") ? header.slice(7) : "";
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(text);
}

/** ADR-0380 — who may use the booking setup page: a signed-in owner whose booking module is live. */
interface BookingSetupCtx {
  readonly session: NonNullable<Awaited<ReturnType<typeof currentTenant>>>;
  readonly siteId: string;
  readonly lang: string;
  readonly accountEmail: string;
}
async function bookingSetupCtx(req: http.IncomingMessage, json = true): Promise<BookingSetupCtx | null> {
  if (json && !String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) return null;
  const session = await currentTenant(req);
  if (!session) return null;
  const siteId = await tenantSiteId(session.tenantId);
  if (!siteId || !(await tenantRendersModule(session.tenantId, "booking"))) return null;
  const content = await getTenantContent(session.tenantId);
  return { session, siteId, lang: content?.lang ?? "hu", accountEmail: session.contactEmail ?? "" };
}

/** A render failure after a JSON save must not lose the save — loud in the log instead. */
function logRerenderFailure(tenantId: string): (e: unknown) => void {
  return (e) => console.error(`[admin] snapshot ÚJRARENDERELÉS HIBA (tenant ${tenantId}):`, e);
}

/**
 * The trial booking of the setup page: the GUEST path's own checks (stayRuleErrors,
 * stayIsTaken, stayQuote — the very functions createBookingRequest calls), run without
 * creating anything. The capacity is checked too, with the guest path's own sentence (ADR-0389;
 * until then it was only a note here, ADR-0380).
 */
async function bookingSetupTrial(ctx: BookingSetupCtx, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { lang, siteId } = ctx;
  const unitId = String(body.unitId ?? "");
  const dateFrom = String(body.dateFrom ?? "");
  const n = Math.round(Number(body.nights));
  const guests = Math.max(1, Math.min(50, Math.round(Number(body.guests) || 1)));
  if (!(await unitBelongsToSite(siteId, unitId))) return { errors: [] };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateFrom) || !Number.isFinite(Date.parse(`${dateFrom}T00:00:00Z`))) {
    return { errors: [T(lang, "Kérjük, adja meg az érkezés és a távozás napját.")] };
  }
  if (!(n >= 1 && n <= 365)) return { errors: [T(lang, "A távozás napja az érkezés után kell legyen.")] };
  const end = new Date(`${dateFrom}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + n);
  const dateTo = end.toISOString().slice(0, 10);
  const errors = await stayRuleErrors(siteId, unitId, dateFrom, dateTo, lang);
  if (!errors.length && (await stayIsTaken(unitId, dateFrom, dateTo))) {
    errors.push(T(lang, "Sajnos ezek a napok már foglaltak. Válasszon másik időpontot."));
  }
  const notes: string[] = [];
  const unit = (await ensureUnits(siteId)).find((u) => u.id === unitId);
  // ADR-0389: the guest path refuses past the capacity now — the trial says the same sentence.
  const cap = overCapacity(guests, unit?.capacity);
  if (cap) errors.push(capacityError(lang, cap));
  if (errors.length) return { errors, notes };
  const { pricingLive, pricing, quote } = await stayQuote(siteId, unitId, dateFrom, dateTo, guests, lang);
  if (!quote) return { errors: [], notes, quote: null };
  // Elek 10-13 T-4: the meal and the children, computed the way createBookingRequest does
  // (chosenPlan / asksChildren / mealLines) — the owner can try the surcharge, not only the stay.
  const meals = pricingLive ? readMeals(pricing.meals) : null;
  const plan = chosenPlan(meals, unitId, body.meal);
  // ADR-0388: the child count is always asked, as on the guest's form.
  const children = clampChildren(guests, body.children);
  const mLines = mealLines(meals, { unitId, plan, nights: n, guests, children, lang });
  const mealSum = mLines.reduce((t, l) => t + l.sum, 0);
  const tax = await siteTouristTax(siteId);
  // Elek 10-13 T-3: the counted children pay no tourist tax.
  const payers = taxPayers(guests, children);
  const taxText =
    tax === null
      ? T(lang, "Idegenforgalmi adó: a helyszínen fizetendő, összeg nélkül.")
      : tax > 0
        ? T(lang, "Idegenforgalmi adó (a helyszínen): {amount}", { amount: formatAmount(tax * payers * n, quote.currency, lang) }) +
          " " + minorsTaxNote(lang, countedChildAge(meals, plan))
        : "";
  return {
    errors: [],
    notes,
    quote: {
      // "Szállás:" stays the stay alone; the meal lines and the total follow when a meal is chosen.
      totalText: formatAmount(quote.total, quote.currency, lang),
      mealLines: mLines.map((l) => {
        const v = { label: l.label, n: l.nights, per: formatAmount(l.perNight, quote.currency, lang), g: l.guests, sum: formatAmount(l.sum, quote.currency, lang) };
        return l.guests > 1
          ? T(lang, "{label}: {n} éj × {per} × {g} fő = {sum}", v)
          : T(lang, "{label}: {n} éj × {per} = {sum}", v);
      }),
      grandText: mealSum ? formatAmount(quote.total + mealSum, quote.currency, lang) : null,
    },
    taxText,
  };
}

/**
 * Load what the FROZEN site's courtesy page tells the guest (ADR-0080 ⑥,
 * ADR-0119 ③, approved plan `assets/design-refs/console/freeze-state/`).
 *
 * Measured 2026-09-11: this page used to be two anonymous sentences. The guest
 * could not tell whether they were even in the right place, and had no way to
 * reach the host — a dead end in front of someone who wanted to book.
 *
 * The RENDERING lives in `suspendedPage.ts` so a guard can measure the sentences
 * without booting this server (ADR-0157); here we only read the data.
 *
 * The contact comes from the property's OWN site data — the same details the
 * live site shows guests — NOT from `tenant_legal`, which is the billing/legal
 * identity (often a private address, and frequently empty anyway).
 */
async function suspendedPage(tenantId: string, lang: string): Promise<string> {
  let data: SuspendedPageData = { name: "", city: "", email: "", phone: "", address: "" };
  try {
    const row = await db
      .selectFrom("site")
      .leftJoin("mock_artifact", "mock_artifact.id", "site.source_artifact_id")
      .select(["mock_artifact.inputs as inputs", "site.edited_site_data as edits"])
      .where("site.tenant_id", "=", tenantId)
      .executeTakeFirst();
    // Owner edit > scrape (ADR-0241) — the same contact the live page showed.
    data = suspendedPageData(row?.inputs, row?.edits);
  } catch (err) {
    // A missing artifact must not turn the courtesy page into a 500 — degrade to
    // the anonymous version rather than serving nothing at all.
    console.error(`[public] felfüggesztett lap: az adat nem olvasható (${tenantId})`, err);
  }
  return renderSuspendedPage(data, lang);
}


async function serveTenantHost(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  site: TenantHostSite,
  pathname: string,
): Promise<void> {
  /**
   * The language EVERY answer on this host must speak — the refusals included.
   *
   * ⛔ Mérve 2026-09-15 (az ADR-0157 ⑦ átadó-listája): ezen a hoston tizenegy
   * válasz beégetett magyar volt — a foglalás és az érdeklődés hibaüzenetei, és
   * minden 404-es lap. Egy horvát szállás vendége horvát oldalon kapott magyar
   * elutasítást; a nyelv KÉZNÉL VOLT (`site.tenantId`), csak senki nem kérte el.
   *
   * Memoizált: több ág is kérheti egy kérésen belül, és a throttle-ág is kéri (egy
   * eldobott kérés se váltson nyelvet), de a lekérdezés kérésenként legfeljebb
   * egyszer fut.
   *
   * ⚠️ A hívási helyeken MINDIG `const lang = await tenantLang()` előzi meg a
   * `T(lang, …)`-ot, sosem `T(await tenantLang(), …)`: a katalógus-betakarító
   * regexe AZONOSÍTÓT vár nyelv-argumentumként, az `await …` alak nem illeszkedne
   * rá — a string megint kimaradna a nyelvi csomagból, minden kapu zöldje mellett.
   */
  let langMemo: Promise<string> | null = null;
  const tenantLang = (): Promise<string> =>
    (langMemo ??= langForTenant(site.tenantId).then(prepareRenderLang));

  // B1 (Elek 2026-10-11): the export feed the owner pasted into a portal lives on THIS
  // host. Before the freeze branch on purpose: a portal reading it keeps the nights we
  // already sold closed there, whatever the state of the bill.
  const feedHit = RE_EXPORT_FEED.exec(pathname);
  if (feedHit) {
    const siteId = await tenantSiteId(site.tenantId);
    // A portal reads this, not a guest — a language-free 404 (guest-host i18n rule).
    if (!siteId) return send(res, 404, "404");
    return serveExportFeed(res, feedHit[1]!, feedHit[2] ?? null, siteId);
  }

  // ── ADR-0080 billing freeze: EVERYTHING on a suspended host answers 503 ──
  // A courtesy page, not a silent 404: the guest learns the site is temporarily
  // down (in the site's own language), and Retry-After tells Google to come back
  // instead of dropping the pages from the index — that protects the tenant, who
  // will most likely pay and return. The booking/review APIs are inside the 503
  // too: a frozen site must not keep taking reservations.
  if (site.status === "suspended") {
    // 2026-10-15: the owner of a paused site (lapsed trial, freeze) must still find the way in —
    // /admin and /login go to the tenant login exactly as on a live site, never into the 503.
    if (pathname === "/admin" || pathname === "/login") {
      res.writeHead(302, { Location: TENANT_LOGIN_URL });
      return void res.end();
    }
    // ADR-0157: answer in the language the guest ARRIVED in, when the tenant paid
    // for it — not always the primary one (the freeze branch used to run before
    // the /<lang>/ router, so it never saw the prefix).
    const paidLangs = site.path ? await multilangLangsFor(site.path) : [];
    const lang = await prepareRenderLang(
      suspendedLang(pathname, paidLangs, await langForTenant(site.tenantId)),
    );
    res.statusCode = 503;
    res.setHeader("Retry-After", "86400");
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    // The same quiet owner-login line as the live site carries (ownerLogin.ts): a guest skips
    // it, the owner of the paused site finds the way back to the admin and the continuation.
    res.end(await injectOwnerLogin(await suspendedPage(site.tenantId, lang)));
    return;
  }

  // ── ADR-0044 public booking endpoints (only on the tenant's own host) ──
  // Availability is served live rather than baked into the static snapshot: a frozen
  // calendar would keep offering nights that are already gone.
  const availMatch = /^\/api\/foglaltsag\/([0-9a-f-]{36})$/i.exec(pathname);
  if (availMatch) {
    const unitId = availMatch[1]!;
    const siteId = await tenantSiteId(site.tenantId);
    if (!siteId || !(await unitBelongsToSite(siteId, unitId))) {
      return sendJson(res, 404, { error: "unknown_unit" });
    }
    const today = todayIn(await tenantTimeZone(site.tenantId)); // the accommodation's today (ADR-0290)
    // Only busy DATES leave the building — no guest name, no contact, nothing personal.
    // Prices ride along (owner decree 2026-09-06): the widget shows the stay total
    // at booking time. Public data — the same numbers the pricing section renders.
    //
    // ⛔⛔ …AND ONLY WHEN THE PRICING MODULE ACTUALLY RENDERS (ADR-0193). This endpoint
    // used to skip the entitlement question entirely, so a tenant who cancelled
    // `pricing` had the price vanish from the PAGE while this JSON kept feeding the
    // widget — the guest read a stay total on a site that quotes no prices. Same
    // predicate as the renderer (isRenderedModule), asked through one function, so
    // the page and the widget cannot disagree about whether this site has prices.
    // 0126: the GUEST-facing question — a pricing module the owner hid quotes no price either.
    const pricingLive = await siteShowsModule(siteId, "pricing");
    const priceRows = pricingLive ? await getUnitPrices(unitId) : [];
    const pricingRow = await db
      .selectFrom("site_module_config")
      .select("config")
      .where("site_id", "=", siteId)
      .where("module", "=", "pricing")
      .executeTakeFirst();
    const pricingCfg = effectiveModuleConfig(
      "pricing",
      (pricingRow?.config ?? null) as Record<string, unknown> | null,
      null,
    );
    // Elek F-2 (2026-10-14): a season's own minimum stay was only said after submit — the
    // widget knew the site-wide one alone. The season rows (owner order, the server's
    // seasonRulesFor rule: the first season covering a night decides) ship always: the
    // minimum is a booking rule, not a price, so it does not hang on the pricing module.
    const minRows = (await getUnitPrices(unitId))
      .filter((p) => !p.isBase && p.from && p.to)
      .map((p) => ({ from: p.from, to: p.to, validFrom: p.validFrom, validTo: p.validTo, min: p.minNights }));
    return sendJson(res, 200, {
      blocked: await getBlockedDaysFrom(unitId, today),
      mins: minRows,
      pricing: priceRows.length
        ? {
            currency: String(pricingCfg.currency ?? "HUF"),
            unit: String(pricingCfg.unit ?? "per_night"),
            rows: priceRows.map((p) => ({
              label: p.label,
              from: p.from,
              to: p.to,
              amount: p.amount,
              base: p.isBase,
              // 0072: the browser runs the same rule, so it needs the same window.
              validFrom: p.validFrom,
              validTo: p.validTo,
            })),
          }
        : null,
    });
  }

  // ── Enquiry card (the spine's "Foglalási igény") — approved contract:
  // assets/design-refs/tenant-site/enquiry-card/README.md. NOT a booking: no
  // unit, no hold — record + notify, the owner simply replies to the guest.
  if (req.method === "POST" && pathname === "/api/erdeklodes") {
    const lang = await tenantLang();
    if (throttled(req, "erdeklodes", site.tenantId, 5, 10 * 60_000)) {
      return sendJson(res, 429, {
        errors: [T(lang, "Túl sok próbálkozás. Kérjük, várjon pár percet.")],
      });
    }
    const siteId = await tenantSiteId(site.tenantId);
    if (!siteId) return sendJson(res, 404, { errors: [T(lang, "Ismeretlen szállás.")] });
    const form = await readFormBody(req);
    const result = await createEnquiry({
      siteId,
      dateFrom: form.get("from") ?? "",
      dateTo: form.get("to") ?? "",
      guests: Number(form.get("guests") ?? "1"),
      guestName: form.get("name") ?? "",
      guestEmail: form.get("email"),
      guestPhone: form.get("phone"),
    });
    if (result.ok) recordGuestContact(req, { siteId, kind: "enquiry" });
    return sendJson(res, result.ok ? 200 : 400, result);
  }

  if (req.method === "POST" && pathname === "/api/foglalas") {
    const lang = await tenantLang();
    // Elek F-5 (2026-10-14): a mistyped phone number counted as one of the 5 requests, so a
    // guest who corrected the form four times was locked out. Two counters per tenant · IP:
    // every POST against a high raw ceiling (hammering), and only CREATED requests against 5.
    const createdKey = brakeKey("foglalas", site.tenantId, clientIp(req));
    if (throttled(req, "foglalas-raw", site.tenantId, 30, 10 * 60_000) || guestBrake.over(createdKey, 5)) {
      return sendJson(res, 429, {
        errors: [T(lang, "Túl sok próbálkozás. Kérjük, várjon pár percet.")],
      });
    }
    const siteId = await tenantSiteId(site.tenantId);
    if (!siteId) return sendJson(res, 404, { errors: [T(lang, "Ismeretlen szállás.")] });
    const form = await readFormBody(req);
    // ADR-0393: one request may carry several rooms — `unit` repeated, in the guest's order.
    const unitIds = [...new Set(form.getAll("unit").filter(Boolean))];
    const unitId = unitIds[0] ?? "";
    if (!unitIds.length) return sendJson(res, 400, { errors: [T(lang, "Jelöljön ki legalább egy szobát.")] });
    for (const id of unitIds) {
      if (!(await unitBelongsToSite(siteId, id))) {
        return sendJson(res, 400, { errors: [T(lang, "Ismeretlen egység.")] });
      }
    }
    // ADR-0256: a hidden unit (the whole place, not let as one) takes no NEW request — the
    // page does not offer it, and a hand-made POST must not either. Running bookings on it
    // are untouched (owner, 2026-09-28: „ok B").
    // ADR-0257: likewise a presentation room when the place is let ONLY as one — the page
    // offers the whole house alone, and a hand-made POST must not book a room of it.
    const bookable = bookableUnits(await getUnits(siteId));
    if (!unitIds.every((id) => bookable.some((u) => u.id === id))) {
      return sendJson(res, 400, { errors: [T(lang, "Ismeretlen egység.")] });
    }
    const result = await createBookingRequest(
      {
        siteId,
        unitId,
        unitIds,
        guestName: form.get("name") ?? "",
        guestEmail: form.get("email") ?? "",
        guestPhone: form.get("phone"),
        dateFrom: form.get("from") ?? "",
        dateTo: form.get("to") ?? "",
        guests: Number(form.get("guests") ?? "1"),
        message: form.get("message"),
        // ADR-0378: validated against the owner's meal setting inside createBookingRequest.
        mealPlan: form.get("meal"),
        children: Number(form.get("children") ?? "0"),
      },
      publicBaseUrl(req),
    );
    if (result.ok) guestBrake.add(createdKey, 10 * 60_000);
    if (result.ok) recordGuestContact(req, { siteId, kind: "booking", bookingRequestId: result.id ?? null });
    return sendJson(res, result.ok ? 200 : 400, result);
  }

  // ── ADR-0046 guest review submission ────────────────────────────────────────
  // A plain form POST answered with a full page, not JSON: the form on the page is
  // JS-free by design, so the reply has to work without a script too.
  if (req.method === "POST" && pathname === "/api/velemeny") {
    const back = `${publicBaseUrl(req) ?? ""}/`;
    // ADR-0067: this page answers the GUEST, on the tenant's own site — so it
    // speaks the SITE's language. Resolved before the throttle branch, so even the
    // refusal is in the right language. (A `tenantLang()` memón át: ez volt az
    // EGYETLEN ág, ami már helyesen csinálta — most a többi is ugyanazt hívja,
    // hogy ne legyen két mechanizmus, ami elcsúszhat.)
    const guestLang = await tenantLang();
    if (throttled(req, "velemeny", site.tenantId, 3, 10 * 60_000)) {
      return send(
        res,
        429,
        reviewThanksPage({
          errors: [T(guestLang, "Túl sok próbálkozás. Kérjük, várjon pár percet.")],
          backUrl: back,
          lang: guestLang,
        }),
      );
    }
    const siteId = await tenantSiteId(site.tenantId);
    if (!siteId) {
      return send(
        res,
        404,
        reviewThanksPage({
          errors: [T(guestLang, "Ismeretlen szállás.")],
          backUrl: back,
          lang: guestLang,
        }),
      );
    }
    const form = await readFormBody(req);
    // ADR-0110 ⑤ — the consent GATE, not just a checkbox in the markup. Publishing a
    // visitor's name runs on consent (GDPR 6(1)(a)), and a `required` attribute is a
    // browser hint: a hand-rolled POST bypasses it. Without the tick nothing is
    // stored — we refuse rather than keep the review "just in case".
    if (form.get("consent") !== "1") {
      return send(
        res,
        400,
        reviewThanksPage({
          errors: [
            T(guestLang, "A közzétételhez az Ön hozzájárulása szükséges — jelölje be a négyzetet."),
          ],
          backUrl: back,
          lang: guestLang,
        }),
      );
    }
    // An unknown unit is dropped rather than rejected: the review itself is still
    // worth keeping, it just belongs to the place as a whole.
    const unitId = form.get("unit") ?? "";
    const unitOk = unitId ? await unitBelongsToSite(siteId, unitId) : false;
    const result = await createReview(
      {
        siteId,
        unitId: unitOk ? unitId : null,
        authorName: form.get("name") ?? "",
        authorEmail: form.get("email"),
        rating: Number(form.get("rating") ?? "0"),
        body: form.get("body") ?? "",
        stayMonth: form.get("stay_month"),
      },
      publicBaseUrl(req),
    );
    return send(
      res,
      result.ok ? 200 : 400,
      reviewThanksPage({
        ...(result.ok ? {} : { errors: result.errors }),
        backUrl: back,
        lang: guestLang,
      }),
    );
  }

  // ADR-0041 permanent redirect: the slug host stops serving content once the tenant has a
  // custom domain — same path, 301, so search engines transfer the accumulated signals.
  // ⛔ KIVÉTEL mock-beszerzésnél (ADR-0071, lokál teszt): a mock-registrar által „megvett”
  // domain nem létezik a DNS-ben, így a 301 egy HALOTT címre vinné a lokál teszt-honlapot,
  // és a tesztfolyamat közepén elveszne az oldal. Ilyenkor a slug-hoszt szolgál ki tovább —
  // a folyamat így végig tesztelhető valódi domain vásárlása nélkül (tulaj kérése,
  // 2026-08-27). Élesben (REGISTRAR_PROVIDER=inwx) a 301 normálisan fut.
  if (site.viaSlug && site.customDomain && !isMockDomainProvisioning()) {
    res.writeHead(301, { Location: `https://${site.customDomain}${pathname}` });
    return void res.end();
  }
  // Tenant-owned uploads keep working on the tenant host (the snapshot references
  // them by absolute path).
  if (pathname.startsWith("/uploads/")) return serveUpload(res, pathname);
  // ADR-0041 index entry points: robots + a one-URL sitemap (grows with RÉTEG B subpages).
  const canonicalHost = tenantCanonicalHost(site);
  if (pathname === "/robots.txt") {
    const lines = ["User-agent: *", "Allow: /"];
    if (canonicalHost) lines.push("", `Sitemap: https://${canonicalHost}/sitemap.xml`);
    return send(res, 200, lines.join("\n") + "\n", "text/plain; charset=utf-8");
  }
  // The automatic /favicon.ico probe 404-ed on every tenant page load — a standing
  // console error under every green step (Elek FK-007, same lelet as the console's).
  if (pathname === "/favicon.ico") {
    try {
      // The one brand source (ADR-0236): the LIGHT E4 — the browser tab is light.
      const svg = faviconSvg();
      res.writeHead(200, { "content-type": "image/svg+xml", "cache-control": "max-age=86400" });
      res.end(svg);
      return;
    } catch {
      return send(res, 404, "not found");
    }
  }
  if (pathname === "/sitemap.xml" && canonicalHost) {
    // ADR-0044/d: the unit subpages are the URL production the visibility engine is
    // about. Listed from what was ACTUALLY written (site.edited_site_data.__unitPages),
    // never from the unit list — a sitemap must not advertise a URL that 404s.
    const pages = await unitPageSlugs(site.tenantId);
    // ADR-0063: paid language versions are URL production too (ADR-0041). Listed
    // from the PAID state (site_multilang) — the snapshots exist exactly for those.
    const mlLangs = site.path ? await multilangLangsFor(site.path) : [];
    const urls = [
      `  <url><loc>https://${canonicalHost}/</loc></url>`,
      ...pages.map((s) => `  <url><loc>https://${canonicalHost}/apartman/${s}</loc></url>`),
      ...mlLangs.map((l) => `  <url><loc>https://${canonicalHost}/${l}/</loc></url>`),
    ].join("\n");
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
    return send(res, 200, xml, "application/xml; charset=utf-8");
  }
  // ADR-0110 — the tenant's own legal pages. Static snapshots like every other page,
  // rewritten on every content save, so a changed contact address cannot leave a stale
  // notice behind. Same file-existence truth as the unit subpages: no snapshot, no page.
  const legalFile = LEGAL_SNAPSHOT_FILES[pathname];
  if (legalFile && site.path) {
    const file = path.join(path.dirname(path.resolve(process.cwd(), site.path)), legalFile);
    try {
      return send(res, 200, await readFile(file, "utf8"));
    } catch {
      // A site provisioned before ADR-0110 has no legal snapshot yet. Saying so is
      // better than a bare 404 on a page the footer links to.
      const lang = await tenantLang();
      return send(res, 404, `<h1>${T(lang, "Ez az oldal még nem érhető el.")}</h1>`);
    }
  }

  // ADR-0044/d unit subpage — the same static-snapshot serving as the homepage.
  const unitPage = /^\/apartman\/([a-z0-9-]{1,80})$/.exec(pathname);
  if (unitPage && site.path) {
    const file = path.join(path.dirname(path.resolve(process.cwd(), site.path)), "apartman", `${unitPage[1]}.html`);
    try {
      const raw = await readFile(file, "utf8");
      return send(res, 200, await injectOwnerLogin(raw));
    } catch {
      const lang = await tenantLang();
      return send(res, 404, `<h1>${T(lang, "Nincs ilyen oldal.")}</h1>`);
    }
  }
  // ADR-0063 paid language versions: /<lang>/ and /<lang>/apartman/<slug> serve the
  // per-language static snapshots the paid generation wrote. Same file-existence
  // truth as the unit pages — no snapshot on disk, no page (never a stray 200).
  const langPage = /^\/([a-z]{2})(\/(?:index\.html)?|\/apartman\/([a-z0-9-]{1,80}))?$/.exec(pathname);
  if (langPage && site.path) {
    const [, lang, , unitSlug] = langPage;
    const dir = path.join(path.dirname(path.resolve(process.cwd(), site.path)), lang!);
    const file = unitSlug ? path.join(dir, "apartman", `${unitSlug}.html`) : path.join(dir, "index.html");
    try {
      const raw = await readFile(file, "utf8");
      return send(res, 200, await injectOwnerLogin(raw));
    } catch {
      // ⚠️ NOT the requested `lang` prefix — we are here precisely because that
      //    language version does not exist. The site's OWN language is the only
      //    thing we can honestly answer in (same reasoning as ADR-0157 ③).
      //    Külön néven, hogy ne árnyékolja a fenti URL-előtagot.
      const siteLang = await tenantLang();
      return send(res, 404, `<h1>${T(siteLang, "Nincs ilyen oldal.")}</h1>`);
    }
  }
  // Owner re-entry: the owner's instinct on their own site is <domain>/admin, which used to
  // 404. Send those guesses to the tenant login instead (302 — the admin does not live here).
  if (pathname === "/admin" || pathname === "/login") {
    res.writeHead(302, { Location: TENANT_LOGIN_URL });
    return void res.end();
  }
  if (pathname !== "/" && pathname !== "/index.html") {
    const lang = await tenantLang();
    return send(res, 404, `<h1>${T(lang, "Nincs ilyen oldal.")}</h1>`);
  }
  if (!site.path) {
    const lang = await tenantLang();
    return send(res, 404, `<h1>${T(lang, "Az oldal még nem érhető el.")}</h1>`);
  }
  try {
    const raw = await readFile(path.resolve(process.cwd(), site.path), "utf8");
    // LIVE host only — the preview/mock paths never get the login line (no account yet).
    send(res, 200, await injectOwnerLogin(withCurrentDepthMotion(raw)));
    // ADR-0108: count the view AFTER the page went out, and never await it — the
    // guest's page load must not wait for (or fail with) the measurement. Only a
    // real, successfully served page counts: 404s, assets and the API routes above
    // have all returned before this point.
    recordSiteVisit(req, {
      tenantId: site.tenantId,
      siteId: site.siteId,
      host: String(req.headers.host ?? "").split(":")[0]!.toLowerCase(),
      isCustomDomain: !site.viaSlug,
    });
  } catch {
    const lang = await tenantLang();
    send(res, 404, `<h1>${T(lang, "Az oldal pillanatkép nem található.")}</h1>`);
  }
}

/** Serve a tenant site snapshot by its preview_token (data-plane). */
async function servePreviewSite(res: http.ServerResponse, token: string): Promise<void> {
  const s = await db
    .selectFrom("site")
    .select("path")
    .where("preview_token", "=", token)
    .executeTakeFirst();
  if (!s?.path) return send(res, 404, "<h1>Nincs ilyen oldal.</h1>");
  try {
    const html = await readFile(path.resolve(process.cwd(), s.path), "utf8");
    send(res, 200, withCurrentDepthMotion(html));
  } catch {
    send(res, 404, "<h1>Az oldal pillanatkép nem található.</h1>");
  }
}

/**
 * GET /naptar/<token>.ics and /naptar/<token>/<portal>.ics — our outgoing calendar for one
 * unit. Public by design (a portal fetches it unauthenticated), but the token is opaque and
 * the feed carries only busy dates — no guest name, no contact, nothing personal.
 *
 * ⛔ Elek 2026-10-11 B1: the owner is handed THIS link on the tenant's own host
 * (`<slug>.citoviso.com/naptar/…`, a custom domain, or the dev `/t/<slug>/naptar/…`), and
 * only the platform host served it — every portal got a 404, so a booking taken on the
 * owner's site never closed the night on the portal. Served from all of them now; on a
 * tenant host only a unit of THAT site (`siteId`), so one site's host cannot serve another's.
 * A6: `<portal>` leaves out the nights that very portal sent us.
 */
const RE_EXPORT_FEED = /^\/naptar\/([A-Za-z0-9_-]{10,64})(?:\/([a-z]{2,20}))?\.ics$/;

async function serveExportFeed(
  res: http.ServerResponse,
  token: string,
  portalKey: string | null,
  siteId: string | null,
): Promise<void> {
  if (portalKey && !EXPORT_PORTALS[portalKey]) return send(res, 404, "404");
  const unit = await unitByFeedToken(token);
  if (!unit || (siteId && !(await unitBelongsToSite(siteId, unit)))) return send(res, 404, "404");
  const row = await db
    .selectFrom("site_unit")
    .select("name")
    .where("id", "=", unit)
    .executeTakeFirst();
  const ics = await buildUnitFeed(unit, row?.name ?? "Szállás", portalKey ? EXPORT_PORTALS[portalKey] : null);
  res.writeHead(200, {
    "Content-Type": "text/calendar; charset=utf-8",
    "Cache-Control": "public, max-age=300",
  });
  res.end(ics);
}

/** GET /admin — the session-gated tenant dashboard. */
async function serveAdmin(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  saved: boolean,
  tab?: string,
  moduleId?: string | null,
  month?: string | null,
  cfgErrors?: string[],
  unitId?: string | null,
  helpTopic?: string | null,
  helpQuery?: string | null,
  /** ADR-0198 — a szoba-szerkesztő felugrójának füle (`fl`) és nyugtázó kódja (`uz`). */
  roomTab?: string | null,
  roomNotice?: string | null,
): Promise<void> {
  const session = await currentTenant(req);
  // A mail link to one card of the admin must survive the login (owner, 2026-09-24):
  // the path + query ride along as `next`; the #card part is added by the login page.
  if (!session) {
    const next = safeAdminNext(req.url ?? "");
    return redirect(res, next && next !== "/admin" ? `/login?next=${encodeURIComponent(next)}` : "/login");
  }
  const content = await getTenantContent(session.tenantId);
  const site = await db
    .selectFrom("site")
    .select(["id", "preview_token", "slug", "custom_domain", "status"])
    .where("tenant_id", "=", session.tenantId)
    .executeTakeFirst();
  // Public URL only once the site is actually LIVE (ADR-0014 state machine).
  const siteUrl =
    site && site.status === "live"
      ? tenantSiteUrl(config.publicSiteUrl, site.slug, site.custom_domain)
      : null;
  // ── freeze-state-v2 ⑨ (tulajdonosi döntés, 2026-09-15) ───────────────────────
  // A felfüggesztett hoszt címe. ⛔ NEM a `siteUrl`: az kimondottan azt jelenti,
  // hogy a lap ÉLŐ (a fejléc-gomb és a lábazat-linkek arra épülnek), és ha itt
  // feloldanám, a fagyasztott fiók úgy viselkedne, mintha publikus volna.
  //   Külön mező, mert külön kérdés: a tulaj azt is látni akarja, ami az ÖVÉ
  // (belső előnézet), és azt is, amit a VILÁG lát (az 503-as udvarias lap).
  const guestViewUrl =
    site && site.status === "suspended"
      ? tenantSiteUrl(config.publicSiteUrl, site.slug, site.custom_domain)
      : null;
  const modules = await getTenantModules(session.tenantId);
  // ADR-0429: a module purchase started from the setup walk — once paid, the walk goes on
  // at the very step it left (the cart and the Barion return both land here).
  if (site?.id) {
    const back = await cartReturnUrl(session.tenantId, site.id);
    if (back) return redirect(res, back);
  }
  // ADR-0429: the setup surfaces read ONE registry (src/tenant/moduleSetup.ts).
  const setupLang = content?.lang ?? "hu";
  // The first login (`elso=1`, set by the login and the password-link pages) opens the setup
  // walk once — if it was never seen and something is left to set up.
  if (site?.id && new URL(req.url ?? "/", "http://x").searchParams.get("elso") === "1" && (await walkWanted(session.tenantId, site.id, setupLang))) {
    return redirect(res, "/admin/beallitas");
  }
  const setupCtx =
    site?.id && (!tab || tab === "attekintes" || tab === "modulok") ? await loadSetupCtx(session.tenantId, site.id) : null;
  const setupItems = setupCtx ? walkItems(setupCtx, setupLang) : [];
  // ADR-0044/d: the Fotók tab assigns photos to units, so it needs the unit list.
  const adminUnits = site?.id
    ? (await ensureUnits(site.id)).map((u) => ({ id: u.id, name: u.name }))
    : [];

  // ADR-0044: ?m=<module> opens that module's settings screen. Only a module the
  // tenant actually has ACTIVE may be configured — otherwise the screen would let
  // someone set up something they have not bought.
  // ADR-0080: the subscription drives the Modulok tab (card, plan bar) AND the
  // per-module price form — an annual account must read its fee in annual terms
  // (approved contract: design-refs/console/modules-annual-pricing/). Loaded once,
  // ABOVE the settings block, so both read the same billing period.
  let subscription: AdminOpts["subscription"] = null;
  if (tab === "modulok") subscription = await getSubscriptionAdmin(session.tenantId, modules);

  // ── „kifizette, de üres" (jóváhagyott terv: paid-empty-a, 2026-09-21) ────────
  // A modul, amiért FIZET, de a vendégnek semmit nem mutat, saját teendő-sort kap
  // az Áttekintésen. Mérve ugyanaznap a tulaj saját tenantján: 14 775 Ft-ért vett
  // három modult, ebből kettő (pricing, poi) üresen maradt, ezért az élő lapról
  // teljesen hiányzott — és egyetlen képernyő sem szólt róla.
  //
  // ⛔ Az ürességet a RENDERELŐ SAJÁT kimenetéből olvassuk (moduleContentFor), nem
  // egy második heurisztikával: egy `site_module_config` sor létezhet üres tömbbel
  // is, és akkor a lapon továbbra sincs semmi — a másik kérdést feltevő őr zölden
  // engedte volna át, miközben a vevő üres szakaszt lát.
  let paidEmpty: AdminOpts["paidEmpty"] = [];
  let priceGaps: AdminOpts["priceGaps"] = [];
  const overviewTab = !tab || tab === "attekintes";
  // ADR-0429: with the setup strip on the Áttekintés, the module to-dos live THERE.
  if (overviewTab && site?.id && !setupItems.length) {
    const moduleContent = await moduleContentFor(session.tenantId, site.id);
    // ⛔ `.data` — a modul-mezők ott ülnek, a ModuleContent felső szintje csak burkoló
    // (`{ data, photoCap, units }`). A burkolót átadva a halmaz `data/photoCap/units`
    // lett volna, vagyis EGYETLEN modul-mező sem szerepelt benne: a predikátum minden
    // modult üresnek mond — véletlenül helyes eredménnyel az üres tenanton, és HAMIS
    // riasztással minden kitöltöttön. (Mérve 2026-09-21, a saját első változatomon.)
    paidEmpty = paidButEmptyModules(modules, filledContentFields(moduleContent.data));
    // Csak akkor kérdezzük le az előfizetést, ha van mit árazni vele: az ár ugyanazzal
    // a szabállyal képződik, mint a Modulok fülön (éves fióknál az éves összeg vezet),
    // hogy ne kerüljön két különböző osztó a tulaj két képernyőjére.
    if (paidEmpty.length) subscription ??= await getSubscriptionAdmin(session.tenantId, modules);
    // ADR-0208 ⑥.4 — the incomplete-price row. ⛔ Not beside a paid-empty "Árak" row:
    // that one already says the whole section is empty; two rows about the same gap
    // would read as two problems.
    if (!paidEmpty.some((m) => m.id === "pricing")) priceGaps = await sitePriceGaps(site.id);
  }

  // ── ADR-0224: the frame's subscription card (every tab) + the Áttekintés widgets ──
  const subSummary = await getSubscriptionSummary(session.tenantId);
  // ADR-0344 C2c: the card-less trial's strip / paused block (every tab).
  const trial = await trialAdminState(session.tenantId);
  // tervvaltas E — the site's plans: the nav badge + the Áttekintés card on every tab, the
  // Kinézet tab's whole view on that tab (contract: design-refs/console/tervvalto-admin).
  const planSet = site?.id ? await tenantPlanSet(session.tenantId) : null;
  const lookNow = planSet
    ? { n: planSet.plans.find((p) => p.artifactId === planSet.currentArtifactId)?.n ?? 1, count: planSet.plans.length }
    : null;
  // ADR-0472 — the "Mozgó nyitókép" card on the Fotók tab (the page's own assembly decides).
  const heroMotion: AdminOpts["heroMotion"] = tab === "fotok" ? await tenantHeroMotionState(session.tenantId) : null;
  let look: AdminOpts["look"] = null;
  if (tab === "kinezet" && planSet && site) {
    const q = new URL(req.url ?? "/", "http://x").searchParams;
    const num = (k: string): number | null => (/^[1-9]$/.test(q.get(k) ?? "") ? Number(q.get(k)) : null);
    const dev = q.get("dev");
    const trialActive = trial?.status === "active";
    look = {
      plans: planSet.plans,
      currentArtifactId: planSet.currentArtifactId,
      previousArtifactId: planSet.previousArtifactId,
      mode: trialActive ? "trial" : site.status === "live" ? "live" : "other",
      trialUntil: trialActive ? formatDay(trial!.untilIso, content?.lang ?? "hu") : null,
      siteHref: siteUrl ?? (site.preview_token ? `/site/${site.preview_token}` : null),
      dev: dev === "d" || dev === "m" ? dev : null,
      confirm: num("valaszt"),
      big: num("nagy"),
      done: q.get("valtva") === "1",
      undone: num("visszavont"),
      error: q.get("hiba"),
    };
  }
  let overview: AdminOpts["overview"] = null;
  if (overviewTab) {
    const series = await getVisitorSeries(session.tenantId, 7);
    const inbox = await listTenantMessages(session.tenantId);
    // ADR-0274 ①: the requests waiting for a decision reach the Áttekintés — a strip
    // at the top and one Teendők row each. FK-015 measured the opposite: the new
    // request stood only as a cut-off line in the Üzenetek widget.
    const bookingOn = site?.id ? await tenantHasModule(session.tenantId, "booking") : false;
    const expire = bookingOn && site?.id ? await bookingExpireHours(site.id) : 0;
    const pendingNow = bookingOn && site?.id ? pendingInOrder(await getRequests(site.id, 100), expire) : [];
    overview = {
      pendingBookings: { items: pendingNow, expireHours: expire },
      visitors7: series.visitors,
      visitsByDay: series.byDay,
      messages: inbox.rows.slice(0, 3).map((m) => ({
        id: m.id,
        // Elek2 #21: the same title the Üzenetek tab shows (an SMS = its first line).
        subject: messageTitle(m),
        sentAt: m.sentAt,
        unread: isUnread(m, m.thread),
      })),
    };
  }

  let moduleSettingsHtml: string | null = null;
  if (tab === "modulok" && moduleId && site?.id) {
    const active = modules.modules.find((m) => m.id === moduleId && m.active);
    if (active && hasSettingsScreen(moduleId)) {
      const cfg = await getSiteModuleConfig(site.id, moduleId);
      const canRestore = await hasPreviousModuleConfig(site.id, moduleId);
      // Availability hangs off a UNIT (0024). ensureUnits guarantees at least one,
      // so a single-unit owner never meets the concept — no picker, no choice.
      let booking;
      if (moduleId === "booking") {
        const units = adminUnitOrder(await ensureUnits(site.id));
        // A calendar only for a unit a guest can BOOK (ADR-0257 open point): a presentation
        // room or the hidden whole place gets no booking can land on it — its calendar would
        // ask the owner to mark nights nobody can take. An old link to one opens the first
        // bookable unit instead.
        const bookable = new Set(bookableUnits(units).map((u) => u.id));
        // ADR-0393: the whole house beside its rooms has no TAB any more, but its calendar still
        // opens from a direct link — an older booking or a manual block on it keeps the rooms
        // closed, and the day card's „Átváltok a naptárára" must reach where it can be freed.
        const openable = (u: (typeof units)[number]): boolean => bookable.has(u.id) || u.representsWhole;
        const unit =
          (unitId && units.find((u) => u.id === unitId && openable(u))) ||
          units.find((u) => bookable.has(u.id)) ||
          units[0]!;
        const deletion = await unitDeletionImpacts(site.id);
        const links = await getCalendarLinks(unit.id);
        booking = {
          month: await getMonthAvailability(unit.id, normaliseMonth(month, viewZone())),
          units: units.map((u) => ({
            // Elek A-1: the delete confirmation says what goes with the unit; A-2: only a
            // unit that stands for the whole place is asked about it when a second is added.
            deletion: deletion.get(u.id),
            representsWhole: u.representsWhole,
            id: u.id,
            name: u.name,
            capacity: u.capacity,
            description: u.description,
            // ADR-0114: the calendar has to SAY why a night it cannot release is taken,
            // and the wording differs for the whole place ("egy másik egység") and a
            // room ("az egész szállás").
            isWholeProperty: u.isWholeProperty,
            // ADR-0257: the add-room form asks no price when the place is let only as one.
            wholeOnly: u.wholeOnly,
            // The calendar tabs list only these (see `bookable` above).
            bookable: bookable.has(u.id),
          })),
          unitId: unit.id,
          // The stored sync sentence (booking/sync.ts SYNC_MSG) is the Hungarian source; the
          // owner reads it in the admin's language (catalogue-harvested, HU byte for byte).
          links: links.map((l) => ({ ...l, lastError: l.lastError ? T(content?.lang ?? "hu", l.lastError) : null })),
          // NEMZETKÖZI C: the portal cards follow the lodging's country (no Szállás.hu in HR).
          ...(await (async () => {
            const row = await countryOfSite(site.id);
            return row ? { syncPortals: calendarSyncPortals(row.iso2) } : {};
          })()),
          exportUrl: await getExportFeedUrl(unit.id, siteUrl),
          // A6: one address per portal — that portal's own nights are left out of it.
          exportUrls: Object.fromEntries(
            await Promise.all(
              Object.entries(EXPORT_PORTALS).map(
                async ([key, provider]) => [provider, (await getExportFeedUrl(unit.id, siteUrl, key)) ?? ""] as const,
              ),
            ),
          ),
          // K1 · K7: conflicts with accepted bookings, and each link's short sync log.
          conflicts: await getLinkConflicts(links.map((l) => l.id)),
          runs: await (async () => {
            const lang = content?.lang ?? "hu";
            const runs = await getSyncRuns(links.map((l) => l.id));
            return new Map([...runs].map(([id, rs]) => [id, rs.map((r) => ({ ...r, error: r.error ? T(lang, r.error) : r.error }))]));
          })(),
          // ADR-0371: the same import link under another room of the place (Szállás.hu trap).
          sharedLinks: await sharedImportLinks(unit.id),
          // A12: a refused link is answered in its own card (`ph` = the portal it was typed into).
          linkError: (() => {
            const qp = new URL(req.url ?? "/", "http://x").searchParams;
            const provider = qp.get("ph");
            const message = qp.get("phiba");
            return provider && message ? { provider, message } : null;
          })(),
          requests: await getRequests(site.id),
        };
      }
      // The rooms and pricing editors read the SAME site_unit rows the booking
      // calendar uses — three modules, one truth about what the owner rents out.
      let units;
      let pricing;
      let photoLibrary;
      let unitAmenities;
      if (moduleId === "rooms" || moduleId === "pricing") {
        const list = adminUnitOrder(await ensureUnits(site.id));
        const libraryPhotos = ((await getTenantContent(session.tenantId))?.photos ?? []) as never;
        const assigned = photosByUnit(libraryPhotos);
        const deletion = await unitDeletionImpacts(site.id);
        units = list.map((u) => ({
          id: u.id,
          // Elek A-1: the delete confirmation says what goes with the unit; A-2: only a
          // unit that stands for the whole place is asked about it when a second is added.
          deletion: deletion.get(u.id),
          representsWhole: u.representsWhole,
          name: u.name,
          capacity: u.capacity,
          description: u.description,
          slug: u.slug,
          amenities: u.amenities,
          photoCount: assigned.get(u.id)?.length ?? 0,
          // The picker's checked state (approved plan B): which library photos
          // this unit already owns.
          photoUrls: (assigned.get(u.id) ?? []).map((p) => p.url),
          // ADR-0198: resolved by the SAME function the public render uses, so the
          // admin cannot show one picture while the page serves another.
          coverUrl: unitCoverPhoto(u.id, libraryPhotos)?.url ?? null,
          seasonalOnly: u.seasonalOnly,
          // ADR-0114: the card says "az egész ház" — it changes what the unit MEANS.
          isWholeProperty: u.isWholeProperty,
          priceOnRequest: u.priceOnRequest,
          // ADR-0257: let only as one — the card's three states and the "csak bemutatásra" tag.
          wholeOnly: u.wholeOnly,
        }));
        // The shared library the room card offers to pick from.
        photoLibrary = ((await getTenantContent(session.tenantId))?.photos ?? []) as never;
        // The per-unit amenity picker (plan F) needs the amenities module state
        // and the site-wide picks — the latter render greyed on the room card.
        if (moduleId === "rooms") {
          const amenitiesActive = await tenantHasModule(session.tenantId, "amenities");
          const siteCfg = await getSiteModuleConfig(site.id, "amenities");
          const siteItems = Array.isArray(siteCfg.config.items)
            ? (siteCfg.config.items as unknown[]).map(String)
            : [];
          unitAmenities = {
            active: amenitiesActive,
            siteSelected: splitAmenities(siteItems).selected,
          };
        }
        if (moduleId === "pricing") {
          const prices: Record<string, Awaited<ReturnType<typeof getUnitPrices>>> = {};
          for (const u of list) prices[u.id] = await getUnitPrices(u.id);
          // ADR-0208 ⑥.2–⑥.4: the card's state line comes from the ONE predicate the
          // overview to-do and the weekly reminder read.
          const status: Record<string, UnitPriceStatus> = {};
          const priceToday = viewToday(); // the accommodation's today (ADR-0290)
          for (const u of list) status[u.id] = unitPriceStatus(prices[u.id] ?? [], u, priceToday);
          // ADR-0256 ③: the rooms a guest never sees get no "nincs ára" line — the same
          // rule (guestUnits) the guest page, the to-do row and the reminder read.
          const shownToGuest = new Set(guestUnits(list).map((u) => u.id));
          // 0074: which season is open for editing, which year card was just saved or
          // refused, and where the refusal text belongs (next to it, not at the top).
          const qp = new URL(req.url ?? "/", "http://x").searchParams;
          pricing = {
            units,
            prices,
            status,
            editSeason: qp.get("edit"),
            savedSeason: qp.get("sv"),
            yearFocus: qp.get("ev"),
            ...(cfgErrors?.length && (qp.get("edit") || qp.get("ev")) ? { inlineErrors: cfgErrors } : {}),
            currency: String(cfg.config.currency ?? "HUF"),
            // The SAME predicate the page and the season rule use (isRenderedModule):
            // active AND not superseded — "is the calendar actually on the page?"
            bookingActive: await tenantRendersModule(session.tenantId, "booking"),
            // The rooms button's target: the SAME predicate the screen gate above
            // uses (`active` = m.active in the tenant's module list), so the button
            // never points at a screen that would not open.
            roomsActive: modules.modules.some((m) => m.id === "rooms" && m.active),
            siteView: await priceSiteView(session.tenantId),
            guestHidden: list.filter((u) => !shownToGuest.has(u.id)).map((u) => u.id),
            // ADR-0257: let only as one → the rooms are presentation, no price asked.
            presentationRooms: isWholeOnlySite(list)
              ? list.filter((u) => !isBookableUnit(u, list)).map((u) => u.id)
              : [],
            // ADR-0378: the "Ellátás" table. A refused save comes back with the raw form
            // and the errors in `mf` (base64url JSON), so nothing typed is lost.
            meals: {
              setting: readMeals(cfg.config.meals),
              priceIncludes: String((await getSiteModuleConfig(site.id, "booking")).config.priceIncludes ?? ""),
              ...mealsEcho(qp.get("mf")),
              ...(qp.get("ms") === "1" ? { saved: true } : {}),
            },
          };
        }
      }

      // ADR-0046 — the review inbox plus whatever Google badge the visitor sees, so
      // the owner can check the claim rather than take the toggle on faith.
      let reviews;
      if (moduleId === "reviews") {
        reviews = {
          items: (await getReviews(site.id)).map((r) => ({
            id: r.id,
            authorName: r.authorName,
            rating: r.rating,
            body: r.body,
            stayMonth: r.stayMonth,
            unitName: r.unitName,
            status: r.status,
            verified: r.verified,
            token: r.token,
          })),
          google: await getPlaceRating(site.id).then((g) =>
            g ? { value: g.rating, count: g.userRatingCount, url: g.reviewsUrl } : null,
          ),
          // The decide route's PRG round trip reuses the `e` (row id) + `uz` (what
          // happened) query slots the room editor already carries.
          done:
            unitId && (roomNotice === "published" || roomNotice === "rejected" || roomNotice === "withdrawn")
              ? { id: unitId, verdict: roomNotice as "published" | "rejected" | "withdrawn" }
              : null,
        };
      }

      // The weekly program recommender's picker (approved contract B): the live pool
      // of the tenant's circle + the stored choice, resolved by the same function the
      // render and the weekly mail use (src/events/picks.ts).
      let programs;
      if (moduleId === "poi") {
        const programPool = await siteProgramPool(site.id);
        const { state, events } = programPool;
        const storedPicks = readPicks(cfg.config);
        const ownById = new Map(storedPicks.flatMap((x) => ("own" in x ? [[x.id, x.own] as const] : [])));
        // Before the first gathering the circle may not be cached yet — the own-program
        // card still says "Helyben (<settlement>)" (approved plan programajanlo-gyujtes A).
        const ownName = programPool.own?.name ?? (await siteOwnSettlement(site.id)) ?? "";
        programs = {
          state,
          pool: events.map((e) => ({
            id: e.id,
            start: e.start,
            end: e.end,
            name: e.name,
            settlement: e.settlement,
            distanceKm: e.distanceKm,
            sourceUrl: e.sourceUrl,
            sourceHost: e.sourceHost,
          })),
          // Own programs travel as their stored fields (the card edits THEM), with the
          // resolved place label beside them (ADR-0238).
          picks: resolvePicks(storedPicks, programPool).map((p) =>
            p.own
              ? {
                  id: p.id,
                  own: ownById.get(p.id)!,
                  settlement: p.settlement || ownName,
                  distanceKm: p.distanceKm,
                  away: p.away === true,
                }
              : p.title !== p.name
                ? { id: p.id, title: p.title }
                : { id: p.id },
          ),
          order: readOrder(cfg.config),
          ownSettlement: ownName,
          // The circle's settlements: the "Máshol" field suggests them and shows the
          // distance at once (the server computes the same on save).
          places: programPool.own
            ? programPool.around.map((x) => ({ name: x.name, km: distanceKm(programPool.own!, x) }))
            : [],
          today: programPool.today,
          saved,
        };
      }

      // ADR-0208 ⑥.3 — the new-unit row (rooms / booking) asks for a price when pricing
      // is on; `uj`+`ue` carry the outcome of the save back to the same screen.
      let newUnit: NewUnitView | null = null;
      if (moduleId === "rooms" || moduleId === "booking") {
        const q = new URL(req.url ?? "/", "http://x").searchParams;
        const state = q.get("uj");
        const ue = q.get("ue") ?? "";
        const flashUnit =
          state && ["ar", "ajanlat", "kimondva", "nincs", "rossz"].includes(state)
            ? (await getUnits(site.id)).find((u) => u.id === ue)
            : undefined;
        const priceCfg = await getSiteModuleConfig(site.id, "pricing");
        newUnit = {
          pricingActive: await tenantHasModule(session.tenantId, "pricing"),
          currency: String(priceCfg.config.currency ?? "HUF"),
          back: moduleId,
          flash: flashUnit
            ? { state: state as NonNullable<NewUnitView["flash"]>["state"], unitId: flashUnit.id, unitName: flashUnit.name }
            : null,
          // ADR-0392: the whole-house card's price line and what was just saved on it.
          house: await (async () => {
            const h = (await getUnits(site.id)).find((u) => u.representsWhole && u.isWholeProperty);
            if (!h) return null;
            const rows = await getUnitPrices(h.id);
            const base = rows.find((p) => p.isBase && !p.validFrom)?.amount ?? null;
            const saved = q.get("haz");
            return {
              base,
              otherPrices: rows.filter((p) => !(p.isBase && !p.validFrom)).length,
              saved: saved && ["ar", "nincsar", "csak", "mindketto"].includes(saved) ? (saved as HouseSaved) : null,
            };
          })(),
        };
      }

      // ADR-0241: the Térkép screen carries the shared address + pin card.
      const placeFacts = moduleId === "location" ? await getTenantContact(session.tenantId) : null;
      moduleSettingsHtml = moduleSettingsSection(moduleId, {
        ...(placeFacts
          ? {
              place: {
                facts: placeFacts,
                mapsKey: config.googleMapsBrowserKey,
                errors: contactErrorsFrom(new URL(req.url ?? "/", "http://x").searchParams),
                failed: new URL(req.url ?? "/", "http://x").searchParams.getAll("pe").includes("save"),
                lang: content?.lang ?? "hu",
                phoneRules: await countryOfTenant(session.tenantId),
              },
            }
          : {}),
        // ADR-0067: the settings screens speak the tenant's own site language.
        lang: content?.lang ?? "hu",
        // NEMZETKÖZI (HR dev-próba 2026-11-25): money units on the generic form (tourist tax).
        siteCurrency: await siteCurrency(site.id),
        ...(modules.syncPortals ? { syncPortals: modules.syncPortals } : {}),
        values: cfg.config,
        canRestore,
        priceMonthly: active.priceMonthly,
        // ADR-0450: the module fee is in the tenant's own currency (its region's).
        ...(modules.currency ? { priceCurrency: modules.currency } : {}),
        // Same rule as the module chips: if a price is shown, it is shown in the
        // period the account is billed in (0 = monthly account, no conversion).
        annualMult:
          subscription?.billingPeriod === "annual" ? 12 - subscription.annualFreeMonths : 0,
        // 0074: a season-edit / year-card refusal is shown next to that control.
        ...(cfgErrors?.length && !pricing?.inlineErrors ? { errors: cfgErrors } : {}),
        ...(booking ? { booking } : {}),
        ...(units ? { units } : {}),
        ...(pricing ? { pricing } : {}),
        ...(reviews ? { reviews } : {}),
        ...(programs ? { programs } : {}),
        ...(photoLibrary ? { photoLibrary } : {}),
        ...(unitAmenities ? { unitAmenities } : {}),
        // ADR-0198 — a felugró állapota a körút után: melyik szoba, melyik fül, és
        // mi történt. A `#szoba-<id>` horgony nyitja a felugrót (`:target`), ez
        // pedig a fület és a nyugtázó üzenetet adja hozzá.
        ...(newUnit ? { newUnit } : {}),
        ...(moduleId === "rooms"
          ? { roomsView: { openUnitId: unitId ?? null, tab: roomTab ?? null, notice: roomNotice ?? null } }
          : {}),
      });
    }
  }

  // ADR-0063: the multilang card's data (Modulok tab, no settings screen open).
  // The assembly lives in multilangCard.ts so the guard measures the SAME code
  // the page renders (Elek FK-005b, 2026-09-11 — the card was blind to payment).
  let multilang: AdminOpts["multilang"] = null;
  if (tab === "modulok" && !moduleSettingsHtml && site?.id) {
    multilang = await multilangCardData({
      siteId: site.id,
      tenantId: session.tenantId,
      primaryLang: content?.lang ?? DEFAULT_LANG,
      siteUrl,
      // A failed pay redirect must not eat the buyer's picked languages (H4) — nor,
      // since ADR-0128, the tier they had chosen.
      preselect: (new URL(req.url ?? "/", "http://x").searchParams.get("langs") ?? "")
        .split(",")
        .filter(Boolean),
      tier: new URL(req.url ?? "/", "http://x").searchParams.get("tier"),
    });
  }

  // ADR-0045: the Súgó tab — repo-sourced KB entries, searched server-side so the
  // no-JS phone flow works. ?topic= accepts an anchor (admin.photos) or an entry id.
  // ③ (§J.25): served in the tenant's site language via the kb_translation overlay.
  let help: AdminOpts["help"] = null;
  if (tab === "sugo") {
    const entries = (await localizedKbEntries(content?.lang)).filter(
      (e) => e.audience === "tenant",
    );
    const open = helpTopic ? pickKbEntry(entries, helpTopic) : null;
    help = {
      topics: filterKbEntries(entries, helpQuery ?? "").map((e) => ({
        id: e.id,
        title: e.title,
        snippet: e.snippet,
        category: e.category,
      })),
      open: open
        ? {
            title: open.title,
            html: renderKbBody(open.body, `/admin/kb/${open.id}/`),
            updated: open.updated,
          }
        : null,
      query: helpQuery ?? "",
    };
  }

  // ADR-0078: a „Webcím" fül adata. CSAK ezen a fülön töltjük be, mert a javaslatok
  // elérhetőség-mérése hálózati munka (DNS+RDAP) — más fülön fölösleges késleltetés.
  let domain: AdminOpts["domain"] = null;
  let domainView: AdminOpts["domainView"] = {};
  let ownConnect: AdminOpts["ownConnect"] = null;
  let ownConnectEntry: AdminOpts["ownConnectEntry"] = null;
  if (tab === "webcim" && site?.id) {
    await loadPricing();
    const q = new URL(req.url ?? "/", "http://x").searchParams;
    const typed = q.get("check");
    const picked = q.get("d");
    // Elek B4: the picked name's ENDING prices the review screen (the order charges that).
    // ADR-0443: the tenant's own pricing region prices the tab (its endings, fees, cap).
    const tenantRegion = (await regionOfTenant(session.tenantId)).region;
    domain = await loadDomainAdmin(session.tenantId, session.displayName, tenantRegion, picked);
    // ADR-0251: the review step shows a FRESH registrar verdict ("Szabad — most
    // ellenőrizve") — a name picked minutes ago may be gone, and a stale "free"
    // would be the one promise the pay button rests on.
    const pickedNorm = picked ? normalizeCustomDomain(picked) : null;
    const pickedDomain = pickedNorm?.ok && pickedNorm.domain ? pickedNorm.domain : null;
    domainView = {
      ...(pickedDomain ? { picked: pickedDomain, pickedAvailability: await checkWebcimAvailability(pickedDomain) } : {}),
      ...(typed ? { check: await checkTypedDomain(typed, tenantRegion) } : {}),
      ...(q.get("payerror") === "1" ? { payError: true } : {}),
      ...(q.get("uj") === "1" ? { restart: true } : {}),
    };
    // ADR-0608: an OPEN connection of an existing domain takes the tab; otherwise, with no
    // own address bought or running, the „connect my existing domain” entry sits under the buy flow.
    const own = await import("../domains/ownDomain.js");
    const oc = await own.connectionForTenant(session.tenantId);
    if (oc && own.OPEN_STATUSES.includes(oc.status)) {
      ownConnect = { c: oc, thread: await own.threadOf(oc.id), flash: q.get("dc") };
    } else if (getOwnDomainOffered(tenantRegion) && domain && (domain.status === "none" || domain.status === "failed") && !domain.customDomain) {
      ownConnectEntry = { error: ownStartError(q.get("dce"), content?.lang ?? "hu"), value: q.get("dcv") ?? "" };
    }
  }

  // ADR-0108: a „Forgalom" fül adata. Csak ezen a fülön kérdezzük le — több aggregáló
  // lekérdezés, más fülön fölösleges terhelés. A `nap` a jóváhagyott terv két
  // időszak-gombja; bármi más 30-ra esik vissza (a query-nek nem hiszünk).
  let traffic: AdminOpts["traffic"] = null;
  if (tab === "forgalom") {
    const q = new URL(req.url ?? "/", "http://x").searchParams;
    traffic = await getTrafficReport(session.tenantId, q.get("nap") === "7" ? 7 : 30);
  }
  // ADR-0563: the weekly Google rank line (latest + previous measurement) on the same tab; a failed read = no line.
  let googleRank: AdminOpts["googleRank"] = null;
  // Trial sites are measured too (owner 2026-12-10) but the line stays a paying client's: a trial admin keeps
  // its page as it was.
  if (tab === "forgalom" && site?.id) {
    const paying = await db
      .selectFrom("subscription")
      .select("id")
      .where("tenant_id", "=", session.tenantId)
      .executeTakeFirst()
      .catch(() => undefined);
    if (paying) {
      const { rankLineFor } = await import("../visibility/rankCheckRun.js");
      googleRank = await rankLineFor(site.id).catch(() => null);
    }
  }

  // ADR-0080 (approved B plan): the Modulok tab carries the subscription card +
  // the applied-changes confirmation. Loaded only on that tab.
  let moduleApplied: AdminOpts["moduleApplied"] = null;
  let domainSettle: AdminOpts["domainSettle"] = null;
  if (tab === "modulok") {
    // ADR-0094 ②: the danger zone branches on the RUNNING domain commitment —
    // with one, "Előfizetés lemondása" links to the interposed settlement page.
    const [commitment, settle] = await Promise.all([
      activeDomainCommitment(session.tenantId),
      openSettlement(session.tenantId),
    ]);
    domainSettle = { commitmentActive: !!commitment, settlementPaid: !!settle?.paid };
    const q = new URL(req.url ?? "/", "http://x").searchParams;
    // Shared by the applied- and the declined-charge branch: both name modules
    // back to the tenant, and both take the ids from a URL anyone can edit.
    const ids = (key: string) =>
      (q.get(key) ?? "")
        .split(",")
        .filter((id) => modules.modules.some((m) => m.id === id));
    if (q.get("applied") === "1") {
      moduleApplied = {
        added: ids("madd"),
        cancelled: ids("mcancel"),
        other: ids("mother"),
        // ADR-0113: instant-charge outcome riding the redirect.
        charged: ids("mcharged"),
        chargedAmount: Math.max(0, Number(q.get("mamount")) || 0),
        // ADR-0205: a kedvezmény levezetése. ⛔ Csak akkor fogadjuk el, ha a listaár
        // TÉNYLEG nagyobb a fizetettnél és a százalék értelmes — a paraméter a
        // címsorból jön, tehát bárki átírhatja: egy kitalált „mlist" különben hamis
        // kedvezményt íratna ki a saját visszaigazolására.
        chargedListPrice: Math.max(0, Number(q.get("mlist")) || 0),
        chargedOfferPercent: Math.min(100, Math.max(0, Number(q.get("mpct")) || 0)),
        // Elek F-3: the offer's KIND, whitelisted (it rides the address bar) — the
        // receipt names the discount by it instead of always "Üdvözlő kedvezmény".
        chargedOfferKind: (["outreach", "escalation", "coupon", "campaign", "trial"] as const).find((k) => k === q.get("mkind")) ?? null,
        chargePending: q.get("mpending") === "1",
      };
    }
    // ADR-0094 ④: the module change was refused by the domain-commitment floor.
    const floorBlock = Number(q.get("floorblock"));
    if (Number.isFinite(floorBlock) && floorBlock > 0) {
      moduleApplied = { added: [], cancelled: [], other: [], floorBlockedAt: floorBlock };
    }
    // ADR-0119 ⑥: the add was refused because the site is suspended.
    if (q.get("frozenblock") === "1") {
      moduleApplied = { added: [], cancelled: [], other: [], frozenBlocked: true };
    }
    // The stored card was DECLINED (owner ruling 2026-09-22): nothing was charged
    // and the paid module did NOT switch on — but anything else in the same submit
    // DID land, so the banner carries those ids too and says so.
    if (q.get("payfail") === "1") {
      moduleApplied = {
        added: ids("madd"),
        cancelled: ids("mcancel"),
        other: ids("mother"),
        payFailedModules: ids("mfail"),
        payFailedUrl: await openUpsellPayUrl(session.tenantId),
      };
    }
    // ADR-0515: the 7-day module try — started / stopped / refused (ids whitelisted by ids(),
    // the reason by the closed list).
    const tryStart = ids("trystart");
    const tryStop = ids("trystop");
    const tryReason = (["no-subscription", "not-active", "unknown", "not-sellable", "owned", "already-tried", "requirement-tried"] as const).find(
      (k) => k === q.get("tryrefused"),
    );
    if (tryStart.length || tryStop.length || tryReason) {
      moduleApplied = {
        added: [],
        cancelled: [],
        other: [],
        ...(tryStart.length ? { tryStarted: tryStart } : {}),
        ...(tryStop.length ? { tryStopped: tryStop } : {}),
        ...(tryReason ? { tryRefused: { reason: tryReason, module: ids("trym")[0] ?? null } } : {}),
      };
    }
    // 0126: what the show/hide switch just did — the id is whitelisted by ids().
    const visId = ids("vis")[0];
    if (visId) {
      moduleApplied = { added: [], cancelled: [], other: [], visibility: { id: visId, shown: q.get("vison") === "1" } };
    }
  }

  // ADR-0084: a „Dokumentumok" és „Üzenetek" fül adata. A számla-lekérdezés a
  // 4 lépéses invoice→payment→order→prospect→tenant láncon megy, ezért csak azon
  // a fülön futtatjuk. Az olvasatlan-számláló viszont MINDEN fülön kell — a
  // jelvény a navban ül, nem az Üzenetek lapon.
  const unreadMessages = await countUnreadMessages(session.tenantId);
  const params = new URL(req.url ?? "/", "http://x").searchParams;
  let documents: AdminOpts["documents"] = null;
  let legal: AdminOpts["legal"] = null;
  let zone: ZonePickerData | null = null;
  let wallet: AdminOpts["wallet"] = null;
  let contact: AdminOpts["contact"] = null;
  let walletFlash: AdminOpts["walletFlash"] = null;
  let messages: AdminOpts["messages"] = null;

  // Jóváhagyott terv 2026-09-06: a Foglalások fül adata + a jelvény MINDEN fülön.
  // ADR-0274 ①: a jelvény a DÖNTÉSRE VÁRÓ kérések száma — a fül megnyitásától nem tűnik el.
  let bookings: AdminOpts["bookings"] = null;
  let pendingBookings = 0;
  const hasBooking = site?.id ? await tenantHasModule(session.tenantId, "booking") : false;
  if (site?.id && hasBooking) {
    if (tab === "foglalasok") {
      // The tab render marks the requests SEEN (the card's „new" frame). ⛔ It no
      // longer empties the badge: that counts what still WAITS for a decision
      // (ADR-0274 ①) — opening the tab is not deciding.
      await markRequestsSeen(site.id);
      const requests = await getRequests(site.id, 100);
      const expireHours = await bookingExpireHours(site.id);
      // ADR-0274 ④ (FK-015): with no unit/month in the URL the calendar opens where
      // the owner's NEXT DECISION is — the linked request (?k=), else the most urgent
      // pending one, else the next arrival. It used to open on the first unit and the
      // current month: „nincs foglalt nap", next to „Következő érkezés 2026. 10. 24.".
      const targetRow = params.get("k") ? requests.find((r) => r.token === params.get("k")) : undefined;
      // Right after a confirmation the calendar shows WHAT became booked: the decided
      // request's unit and month, opened (ADR-0274 ④, the approved mock's end state).
      const justAccepted =
        params.get("mit") === "visszaigazolva" ? requests.find((r) => r.id === params.get("d")) : undefined;
      const focusRow = calendarFocus(requests, expireHours, params.get("k") ?? justAccepted?.token ?? null);
      const bkUnit =
        adminUnits.find((u) => u.id === params.get("u")) ??
        (!params.get("u") && focusRow ? adminUnits.find((u) => u.id === focusRow.unitId) : undefined) ??
        adminUnits[0] ??
        null;
      const bkMonth = await getMonthAvailability(
        bkUnit?.id ?? "",
        normaliseMonth(params.get("ho") ?? (!params.get("u") && focusRow ? focusRow.dateFrom.slice(0, 7) : null), viewZone()),
      );
      const openDay = /^\d{4}-\d{2}-\d{2}$/.test(params.get("nap") ?? "")
        ? params.get("nap")
        : null;
      // The tapped booked day → its booking, via the availability row's source anchor.
      let openDayBooking = null;
      if (openDay && bkUnit) {
        const dayRow = await db
          .selectFrom("availability_day")
          .select("source")
          .where("unit_id", "=", bkUnit.id)
          .where("day", "=", openDay)
          .executeTakeFirst();
        const reqId = dayRow?.source.startsWith("booking:")
          ? dayRow.source.slice("booking:".length)
          : null;
        openDayBooking = reqId ? (requests.find((r) => r.id === reqId) ?? null) : null;
      }
      // "Idén visszaigazolt" — TWO numbers, because there are two facts and the tile
      // used to print the wrong one as if it were the other (Elek FK-007: it read
      // "2 foglalás" with nothing left standing). The headline is what EXISTS now;
      // the cancellations are named next to it, not folded into it or dropped.
      // Midnight of 1 January in the ACCOMMODATION's zone (ADR-0290) — the same year
      // bookingViews counts in (both read the request's view zone).
      const yearStart = midnightIn(`${yearIn(new Date(), viewZone())}-01-01`, viewZone());
      const countYear = async (status: "accepted" | "cancelled"): Promise<number> => {
        const row = await db
          .selectFrom("booking_request")
          .select(db.fn.countAll().as("n"))
          .where("site_id", "=", site.id)
          .where("status", "=", status)
          .where("decided_at", ">=", yearStart)
          .executeTakeFirst();
        return Number(row?.n ?? 0);
      };
      const [yearLive, yearGone] = await Promise.all([
        countYear("accepted"),
        countYear("cancelled"),
      ]);
      // What the verdict that led HERE actually did, resolved to names from the rows
      // already loaded — the ids travel in the URL, the names never do.
      const decidedId = params.get("d");
      const mit = params.get("mit");
      const decidedRow = decidedId ? requests.find((r) => r.id === decidedId) : undefined;
      const outcome =
        decidedRow && (mit === "visszaigazolva" || mit === "elutasitva" || mit === "lemondva")
          ? {
              kind: mit as "visszaigazolva" | "elutasitva" | "lemondva",
              name: decidedRow.guestName,
              dateFrom: decidedRow.dateFrom,
              dateTo: decidedRow.dateTo,
              autoDeclined: (params.get("auto") ?? "")
                .split(",")
                .filter(Boolean)
                .map((id) => requests.find((r) => r.id === id)?.guestName)
                .filter((x): x is string => Boolean(x)),
            }
          : null;
      const panelParam = params.get("panel");
      bookings = {
        units: adminUnits,
        unitId: bkUnit?.id ?? "",
        month: bkMonth,
        calendarOpen:
          params.get("naptar") === "1" || openDay != null || (params.get("mit") === "visszaigazolva" && !params.get("u")),
        openDay,
        openDayBooking,
        panel:
          panelParam === "pend" || panelParam === "arr" || panelParam === "year"
            ? panelParam
            : null,
        requests,
        targetId: targetRow?.id ?? null,
        sentOffers: await getSentOffers(site.id),
        yearAccepted: yearLive,
        yearCancelled: yearGone,
        outcome,
        expireHours,
      };
    }
    pendingBookings = await pendingRequestCount(site.id);
  }
  if (tab === "dokumentumok") {
    const [invoices, agreements, sub] = await Promise.all([
      listTenantInvoices(session.tenantId),
      listTenantAgreements(session.tenantId),
      getSubscriptionAdmin(session.tenantId, modules),
    ]);
    documents = {
      invoices,
      agreements,
      sub: params.get("sub") === "szerzodesek" ? "szerzodesek" : "szamlak",
      year: params.get("f") || "mind",
      q: params.get("q") ?? "",
      nextRenewal: sub?.periodEnd ? new Date(sub.periodEnd) : null,
      // Kontraktus ⑦: MÉRT tartozás. Nincs előfizetés → a kérdés fel sem tehető → null.
      owed: sub ? (sub.arrears?.amount ?? 0) : null,
    };
  } else if (tab === "elerhetoseg") {
    // ADR-0241: the public contact facts (owner override > scrape) + the browser map key.
    const facts = await getTenantContact(session.tenantId);
    contact = facts
      ? {
          facts,
          mapsKey: config.googleMapsBrowserKey,
          errors: contactErrorsFrom(params),
          failed: params.getAll("pe").includes("save"),
          lang: content?.lang ?? "hu",
          phoneRules: await countryOfTenant(session.tenantId),
        }
      : null;
  } else if (tab === "penztarca") {
    // ADR-0226: the wallet reads the card from its own loader and the next-charge
    // AMOUNT from the subscription card's rule — one number, one source.
    [wallet, subscription] = await Promise.all([
      getWalletAdmin(session.tenantId),
      getSubscriptionAdmin(session.tenantId, modules),
    ]);
    const c = params.get("card");
    walletFlash = c === "ok" || c === "fail" || c === "err" ? c : null;
  } else if (tab === "fiok") {
    // ADR-0290: the accommodation's time zone picker.
    zone = await zonePickerDataFor(session.tenantId);
    // ADR-0110: the published legal identity, seeded from the buyer record. Loaded
    // only for this tab — every other tab would pay two queries for nothing.
    const st = await loadTenantLegal(session.tenantId);
    legal = {
      who: st.who,
      missing: st.missing,
      // Links only once the site is public: pointing at a page that is not served
      // yet would be exactly the dead link this ADR exists to remove.
      privacyUrl: siteUrl ? `${siteUrl.replace(/\/$/, "")}${TENANT_LEGAL_PATHS.privacy}` : null,
      imprintUrl: siteUrl ? `${siteUrl.replace(/\/$/, "")}${TENANT_LEGAL_PATHS.imprint}` : null,
      local: st.local,
      // 3/10: a refused tax id (check digit) — the problem and the digits the owner typed.
      ...(params.get("taxerr") === "1"
        ? { taxIdError: nationalTaxIdProblem(st.local.taxIdCheck, params.get("taxv") ?? "", await langForTenant(session.tenantId)) ?? null, taxIdTyped: (params.get("taxv") ?? "").slice(0, 40) }
        : {}),
    };
  } else if (tab === "uzenetek") {
    // Opening a message marks it read — the click IS the acknowledgement, so it
    // happens before the list is read back (otherwise the badge would lag by one).
    const openId = params.get("open");
    if (openId) await markMessageRead(session.tenantId, openId);
    // ── A jóváhagyott „A" terv HÁROM FÜGGETLEN dimenziója ────────────────────
    // Kontraktus: assets/design-refs/tenant-admin/uzenetek-tema-szuro/README.md ②.
    // ⚠️ A RÉGI egyparaméteres `f=` bemenetként tovább él (súgó-képek, könyvjelzők,
    // kimenő linkek), de már csak fordítjuk: a felület a három új paramétert írja.
    const legacy = params.get("f") ?? "";
    const topicParam = params.get("t") ?? "";
    const topic = isMessageTopic(topicParam) ? topicParam : "mind";
    const channelParam = params.get("c") ?? (legacy === "email" || legacy === "sms" ? legacy : "");
    const channel = channelParam === "email" || channelParam === "sms" ? channelParam : "";
    const unreadOnly = params.get("u") === "1" || legacy === "olvasatlan";
    const q = params.get("q") ?? "";
    // Kontraktus ①: melyik ÜGY lépései vannak kinyitva. Több is lehet egyszerre —
    // a szál-kulcs (`kind:dunning`, `booking_request:<uuid>`) nem tartalmaz vesszőt.
    const openThreads = (params.get("sz") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const list = await listTenantMessages(session.tenantId, { topic, channel, unread: unreadOnly, q });
    messages = {
      messages: list.rows,
      unread: openId ? await countUnreadMessages(session.tenantId) : unreadMessages,
      topic,
      channel,
      unreadOnly,
      q,
      total: list.total,
      mindCount: list.mindCount,
      topicCounts: list.topicCounts,
      channelCounts: list.channelCounts,
      unreadCount: list.unreadCount,
      openThreads,
      confirmRead: params.get("olv") === "1",
      openId,
    };
  }

  send(
    res,
    200,
    adminDashboard(session, content, {
      saved,
      // Read straight off the request: serveAdmin already carries nine positional
      // arguments, and a tenth for one banner flag would make every call site worse.
      // The Webcím tab renders its OWN pay-error (domainSection) — the frame banner
      // speaks about "the new module", which on the domain page was simply false.
      payError: tab !== "webcim" && new URL(req.url ?? "/", "http://x").searchParams.get("payerror") === "1",
      previewToken: site?.preview_token,
      modules,
      paidEmpty,
      priceGaps,
      subscription,
      trial,
      moduleApplied,
      domainSettle,
      supportEmail: config.supportEmail,
      tab,
      siteUrl,
      guestViewUrl,
      chargeRetry: new URL(req.url ?? "/", "http://x").searchParams.get("ujra"),
      moduleSettingsHtml: await (async () => {
        // ADR-0429: the module page embeds its topic's next question; a page the walk opened
        // (`vissza=varazslo`) carries the way back to the next topic.
        if (tab !== "modulok" || !moduleId || !moduleSettingsHtml || !site?.id) return moduleSettingsHtml;
        const q = new URL(req.url ?? "/", "http://x").searchParams;
        const ret = q.get("vissza") === "varazslo" ? returnToWalkBar(setupLang, q.get("vt") ?? moduleId) : "";
        const ss = q.get("ss");
        const own = await moduleTopicStep({
          session: { tenantId: session.tenantId, tenantUserId: session.tenantUserId },
          siteId: site.id,
          lang: setupLang,
          moduleId,
          stepIndex: ss !== null && /^\d+$/.test(ss) ? Number(ss) : null,
          siteUrl,
        });
        const panel = own
          ? moduleStepPanel({ lang: setupLang, item: own.item, step: own.step, hidden: own.hidden, moduleId, error: q.get("e"), notice: q.get("swok") })
          : "";
        return ret + panel + moduleSettingsHtml;
      })(),
      setupStrip:
        setupCtx && overviewTab && setupItems.length
          ? overviewSetupStrip({
              lang: setupLang,
              items: setupItems,
              next: setupItems.find((x) => x.id === currentTopic(setupItems, null)) ?? null,
              guestLine: guestSentence(setupCtx, setupLang),
            })
          : null,
      setupTiles:
        setupCtx && tab === "modulok" && !moduleSettingsHtml && setupItems.length
          ? setupTilesSection({ lang: setupLang, items: setupItems, guestLine: guestSentence(setupCtx, setupLang) })
          : null,
      openModule: moduleSettingsHtml ? (moduleId ?? null) : null,
      units: adminUnits,
      help,
      multilang,
      multilangError:
        new URL(req.url ?? "/", "http://x").searchParams.get("mlerror") || null,
      domain,
      domainView,
      ownConnect,
      ownConnectEntry,
      traffic,
      googleRank,
      documents,
      messages,
      legal,
      zone,
      zoneError: tab === "fiok" && params.get("tzerr") === "1",
      wallet,
      walletFlash,
      contact,
      // A jelvény a navban ül → minden fülön aktuális kell legyen, nem csak az
      // Üzenetek lapon. Megnyitás után a frissen olvasottat már nem számoljuk.
      unreadMessages: messages ? messages.unread : unreadMessages,
      bookings,
      pendingBookings,
      subSummary,
      overview,
      look,
      lookNow,
      siteSlug: site?.slug ?? null,
      photosView: new URL(req.url ?? "/", "http://x").searchParams.get("v") === "list" ? "list" : "grid",
      heroMotion,
    }),
  );
}

/**
 * Absolute base URL of the current request — the e-mail links (accept/decline)
 * and the calendar feed must be reachable from outside, so they cannot be relative.
 */
function publicBaseUrl(req: http.IncomingMessage): string {
  // ADR-0278: the host comes from `Host` — the header the site itself is resolved from —
  // never from X-Forwarded-Host. Production nginx does not overwrite that header, so a
  // client-sent value reached Node untouched, and one forged booking request put the
  // owner's accept link (with its action_token) on a foreign domain. No legitimate
  // sender exists: nginx passes the original Host, and dev is reached directly.
  const host = String(req.headers.host ??`localhost:${PORT}`);
  // Without a proxy header the scheme is the socket's own: this server speaks plain
  // HTTP, so guessing "https" for any non-localhost host (e.g. the dev box reached
  // on its Tailscale IP) produced links that die with ERR_SSL_PROTOCOL_ERROR.
  // Production nginx always sets X-Forwarded-Proto, so it is unaffected.
  const encrypted = (req.socket as { encrypted?: boolean }).encrypted === true;
  const proto = String(req.headers["x-forwarded-proto"] ?? (encrypted ? "https" : "http")).split(",")[0]!.trim();
  return `${proto}://${host}`;
}

/** ADR-0063: language snapshots that actually EXIST on disk for a site path —
 *  the sitemap only advertises what serves (file-existence truth, like the unit
 *  pages). A 2-letter dir with an index.html = a written paid language version. */
async function multilangLangsFor(sitePath: string): Promise<string[]> {
  const dir = path.dirname(path.resolve(process.cwd(), sitePath));
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    const langs: string[] = [];
    for (const e of entries) {
      if (!e.isDirectory() || !/^[a-z]{2}$/.test(e.name)) continue;
      try {
        await readFile(path.join(dir, e.name, "index.html"), "utf8");
        langs.push(e.name);
      } catch {
        /* no index → not a served language */
      }
    }
    return langs.sort();
  } catch {
    return [];
  }
}

/** Unit subpages that were actually written for this tenant (drives the sitemap). */
async function unitPageSlugs(tenantId: string): Promise<string[]> {
  const row = await db
    .selectFrom("site")
    .select("edited_site_data")
    .where("tenant_id", "=", tenantId)
    .executeTakeFirst();
  const raw = (row?.edited_site_data as { __unitPages?: unknown } | null)?.__unitPages;
  return Array.isArray(raw) ? raw.map(String).filter((s) => /^[a-z0-9-]+$/.test(s)) : [];
}

/** The tenant's site id — module config is keyed on the SITE (ADR-0044). */
async function tenantSiteId(tenantId: string): Promise<string | null> {
  const row = await db
    .selectFrom("site")
    .select("id")
    .where("tenant_id", "=", tenantId)
    .executeTakeFirst();
  return row?.id ?? null;
}

/** Guard: only a module the tenant actually has ACTIVE may be configured. */
async function tenantHasModule(tenantId: string, moduleId: string): Promise<boolean> {
  if (!MODULE_CONFIG_REGISTRY[moduleId]) return false;
  const mv = await getTenantModules(tenantId);
  return mv.modules.some((m) => m.id === moduleId && m.active);
}

/**
 * Form values → typed config, driven by the module's declared fields. An
 * unchecked checkbox simply does not post, hence the explicit `false`. Anything
 * the registry does not declare is ignored here and again in the store.
 */
/** ADR-0378: the refused "Ellátás" form, carried back in `mf` — anything malformed is ignored. */
function mealsEcho(mf: string | null): { form?: MealsFormEcho; errors?: Record<string, string> } {
  if (!mf) return {};
  try {
    const o = JSON.parse(Buffer.from(mf, "base64url").toString("utf8")) as { form?: MealsFormEcho; errors?: Record<string, string> };
    if (!o.form || typeof o.form !== "object" || !o.errors || typeof o.errors !== "object") return {};
    const errors = Object.fromEntries(Object.entries(o.errors).filter(([, v]) => typeof v === "string")) as Record<string, string>;
    return { form: o.form, errors };
  } catch {
    return {};
  }
}

function formToConfig(moduleId: string, form: URLSearchParams): ModuleConfigValues {
  const def = MODULE_CONFIG_REGISTRY[moduleId];
  const out: ModuleConfigValues = {};
  if (!def) return out;
  for (const f of def.fields) {
    if (f.type === "toggle") {
      out[f.key] = form.get(f.key) !== null;
      continue;
    }
    const raw = form.get(f.key);
    if (raw === null) continue;
    if (f.type === "number") {
      const n = Number(raw);
      if (Number.isFinite(n)) out[f.key] = n;
      continue;
    }
    if (f.type === "lines") {
      const items = raw
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      out[f.key] = f.maxItems ? items.slice(0, f.maxItems) : items;
      continue;
    }
    out[f.key] = raw.trim();
  }
  return out;
}

async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const { pathname } = url;

  // The browser's automatic /favicon.ico probe hits the ORIGIN ROOT on every host
  // (Elek FK-007: standing 404 under a green step, on the /t/ dev path too, where
  // the tenant-host copy of this handler never runs). First, before any dispatch.
  if (req.method === "GET" && pathname === "/favicon.ico") {
    try {
      // The one brand source (ADR-0236): the LIGHT E4 — the browser tab is light.
      const svg = faviconSvg();
      res.writeHead(200, { "content-type": "image/svg+xml", "cache-control": "max-age=86400" });
      res.end(svg);
      return;
    } catch {
      return send(res, 404, "not found");
    }
  }

  // Elek IT S-1 (2026-10-14): a state-changing request from another origin is refused — before
  // any routing, so tenant hosts, the dev /t/ path, /admin and the guest APIs are all covered.
  const refused = crossOriginRefusal(req, pathname);
  if (refused) {
    console.warn(`[csrf] elutasítva: ${req.method} ${pathname} — ${refused}`);
    return send(res, 403, "Forbidden: cross-origin request", "text/plain");
  }

  // ── Tenant host routing (0017): <slug>.citoviso.com / a custom domain serves
  // THAT tenant's live site. Runs first, so a tenant host never falls through to
  // the marketing homepage. Only 'live' sites resolve — a provisioned (paid-for
  // but private) site stays token-only, keeping the ADR-0014 state machine intact.
  const tenantSite = await resolveTenantSite(req);
  // Installable citoviso.com app (2026-11-19, src/ui/pwa.ts): manifest, service worker, icons —
  // on platform hosts only. A tenant's site (its subdomain or own domain) is NOT our app.
  // Nemzetközi audit 2026-11-27: the manifest and the offline page in the visitor's language.
  if (!tenantSite && !isTenantishHost(req)) {
    const pwaLang =
      pathname === "/manifest.webmanifest" || pathname === "/sw.js"
        ? await prepareRenderLang(browserCountryLang(req) || DEFAULT_LANG)
        : DEFAULT_LANG;
    if (await servePwa("public", req.method ?? "GET", pathname, res, pwaLang)) return;
  }
  // ADR-0356: a former slug answers GET/HEAD with a 301 to the current address — path and
  // query kept, so a token link from an old mail lands on the same handler on the new host.
  // A POST is NOT redirected (a 301 turns it into a GET, and a GET never decides): it is
  // served in place below, exactly as on the current host.
  if (tenantSite?.viaAlias && (req.method === "GET" || req.method === "HEAD")) {
    const to = aliasRedirectHost(tenantSite);
    if (to) {
      res.writeHead(301, { Location: `https://${to}${pathname}${url.search}` });
      return void res.end();
    }
  }
  // ADR-0362 (Elek K5): www.<custom domain> → the bare custom domain, path + query kept.
  // Same POST rule as the alias: served in place, never turned into a GET.
  if (tenantSite?.viaWww && tenantSite.customDomain && (req.method === "GET" || req.method === "HEAD")) {
    res.writeHead(301, { Location: `https://${tenantSite.customDomain}${pathname}${url.search}` });
    return void res.end();
  }
  // ADR-0403 (owner 2026-10-25): the own domain of an ENDED subscription goes to our landing —
  // not our marketing page served under the tenant's name (duplicate content), not a dead page.
  // 302: the tenant may come back, and the name lapses by the renewal rule anyway.
  if (!tenantSite && (req.method === "GET" || req.method === "HEAD") && (await isRetiredCustomDomain(req))) {
    res.writeHead(302, { Location: `https://${PLATFORM_DOMAIN}/` });
    return void res.end();
  }
  // ADR-0472: the moving cover's two textures are same-origin console routes on EVERY host
  // (the depth map /configure/depth/<24 hex>.png and the mock photo /configure/<artifact>/
  // photo/<24 hex>) — nginx sends /configure/ to the console on citoviso.com, *.citoviso.com
  // and every custom-domain block. Without nginx (dev, Elek) the tenant page and the admin
  // preview got a 404 here and the cover never moved. Same reasoning as above: unreachable
  // in production, so behaviour there is identical. Narrow on purpose: read-only image GETs.
  if (
    (req.method === "GET" || req.method === "HEAD") &&
    /^\/configure\/(depth\/[0-9a-f]{24}\.png|[0-9a-f-]{36}\/photo\/[0-9a-f]{24})$/i.test(pathname)
  ) {
    return proxyEdgeToConsole(req, res, pathname);
  }
  // ⛔ EXCEPT the routes our mails link to (+ the assets their pages load): the mail
  // was built from THIS host (publicBaseUrl), and the tenant handler answered them
  // with "Nincs ilyen oldal." — every owner/guest mail link was dead in production
  // (measured 2026-09-24). They fall through to the platform handlers below, on
  // the host the person is already on. One list: mailLinkRoutes.ts.
  // ADR-0578 (owner 2026-12-06): the lead link https://<label>.citoviso.com/<code>. A code of
  // a prospect of the lead holding the label opens that plan in place — also on a host the
  // lead's live site already owns (ordered / on trial), so a letter sent before the order
  // still reaches the console's /p/<token> page, which knows what an owner sees there.
  const codeSeg = isUnclaimedTenantHost(req) ? previewCodeOfPath(pathname) : null;
  if (codeSeg && (req.method === "GET" || req.method === "HEAD")) {
    const token = await prospectTokenForLabelCode(hostLabel(req), codeSeg);
    if (token) return proxyPreviewPage(req, res, token, url.search);
    if (!tenantSite) return sendPreviewUnavailable(req, res);
  }
  if (tenantSite && !servesOnTenantHostToo(pathname)) return serveTenantHost(req, res, tenantSite, pathname);
  // Dev-only slug path (never on the platform — see DEV_SLUG_PATH).
  //
  // ⛔ EZ AZ ÁG A CÍMZETT-DEKLARÁCIÓ ELŐTT VAN (2026-09-14). Korábban utána állt,
  // ezért a `/t/<slug>` dev-úton kiszolgált VENDÉG-OLDAL megkapta a süti-sávot és
  // a Barion Pixelt — pont amit a befagyasztott terv kizár („a vendég nem nálunk
  // fizet"). A host-úton (`<slug>.citoviso.com`) helyes volt, és a `consent-check`
  // ④ szabálya CSAK azt az utat mérte — a dev-út a vakfoltjában volt, miközben
  // Elek a vendég-oldalt ezen az úton látja (FK-007 H2).
  // ⚠️ A pozíció ma már nem az EGYETLEN védelem: a címzett alapértelmezése „nem a
  // miénk", a vendég-lapoké pedig kimondott (`GUEST_PAGE_ROUTES`).
  if (DEV_SLUG_PATH && pathname.startsWith("/t/")) {
    const rest = pathname.slice(3);
    const slash = rest.indexOf("/");
    const slug = slash === -1 ? rest : rest.slice(0, slash);
    const inner = slash === -1 ? "/" : rest.slice(slash);
    const devSite = slug ? await resolveDevSlugSite(slug) : null;
    if (!devSite) return send(res, 404, "<h1>Nincs ilyen oldal.</h1>");
    // ADR-0356 on the dev path: a former slug 301s to /t/<current slug>, path + query kept.
    if (devSite.viaAlias && devSite.slug && (req.method === "GET" || req.method === "HEAD")) {
      res.writeHead(301, { Location: `/t/${devSite.slug}${inner === "/" && slash === -1 ? "" : inner}${url.search}` });
      return void res.end();
    }
    return serveTenantHost(req, res, devSite, inner);
  }
  // ── A LAP CÍMZETTJE (ld. PAGE_AUDIENCE) ─────────────────────────────────────
  // Idáig a két tenant-ág (host- és dev-slug-út) már kilépett, ott a címzett soha
  // nem lesz „own" — az alapértelmezés a NEM-követés, tehát egy fentebb kilépő új ág
  // sem tud véletlenül Pixelt kapni. Innen a saját webshopunk lapjai jönnek, KIVÉVE
  // azt a néhány útvonalat, amely ugyaninnen szolgálja ki a tenant VENDÉGÉT.
  markAudience(res, GUEST_PAGE_ROUTES.some((re) => re.test(pathname)) ? "guest" : "own");
  // ADR-0407 (Próba riport): the owner's admin opens and saves, recorded after the answer.
  if (pathname === "/admin" || pathname.startsWith("/admin/")) watchAdminRequest(req, res, pathname);
  // An unresolved tenant subdomain must NOT fall through to the landing page.
  // A RESOLVED one that got here is a mail-link/asset pass-through (above) — it is
  // claimed, and the platform handler below is exactly what the mail pointed at.
  // ADR-0330 + ADR-0578: a `<label>.citoviso.com` host with no live site. ⛔ The bare host
  // opens NOTHING (owner 2026-12-06: the label is guessable from the business name, the plan
  // is behind the code — handled above). "/", a wrong code and an unknown label all answer
  // the same page, so nothing tells whether the label exists. Every other path behaves as
  // on citoviso.com, for EVERY such host alike (no label lookup, so again nothing leaks):
  // the CONSOLE_EDGE_PREFIXES (edgeRoutes.ts — /p/, /configure/, /pay/, /privacy, /mock/,
  // /site/) → console, the rest → here — so the plan page's own calls (/p/<token>/view, the
  // configurator's /configure/<id>/…, /assets, /api …) keep working on the friendly host.
  if (!tenantSite && isUnclaimedTenantHost(req)) {
    res.setHeader("x-robots-tag", "noindex, nofollow");
    if (pathname === "/" || pathname === "") {
      // Owner 2026-12-08: a letter sent before the coded link (LEGACY_BARE_LINK_UNTIL) keeps opening its plan.
      const legacy = req.method === "GET" || req.method === "HEAD" ? await legacyProspectTokenForLabel(hostLabel(req)) : null;
      if (legacy) return proxyPreviewPage(req, res, legacy, url.search);
      return sendPreviewUnavailable(req, res);
    }
    // ADR-0366 (Elek 10-11 B1): in production nginx never lets a console prefix reach this
    // process. Without nginx (dev, test harnesses) it does — forward it the way nginx would;
    // in production this branch is unreachable, so behaviour is identical.
    if (routesToConsole(pathname)) return proxyEdgeToConsole(req, res, `${pathname}${url.search}`);
  }

  // ── Tenant auth + admin (data-plane, ADR-0023) ──
  if (req.method === "POST" && pathname === "/login") {
    const form = await readFormBody(req);
    const next = safeAdminNext(form.get("next"));
    // ADR-0277: failed-attempt throttle per IP, checked BEFORE the password.
    // ADR-0450: the language the login page was shown in (its hidden field), else Hungarian.
    const postedLang = uiLangs().includes(form.get("lang") ?? "") ? (form.get("lang") as string) : DEFAULT_LANG;
    if (loginLocked("tenant", req)) {
      const lang = await prepareMailLang(postedLang);
      return send(
        res,
        429,
        loginPage(
          {
            text: T(lang, "Túl sok sikertelen belépési kísérlet. Kérjük, próbálja újra 10 perc múlva."),
            kind: "bad",
          },
          consoleLoginUrl(req),
          lang,
          next,
        ),
      );
    }
    const uid = await authenticate(form.get("username") ?? "", form.get("password") ?? "");
    if (!uid) {
      // ADR-0593 (owner 2026-12-08): the cold letter's username + TEMPORARY password — the first
      // login opens the one screen (subdomain, own password, tick) that starts the trial.
      const { matchTrialLogin, mintFirstLoginTicket } = await import("../trial/trialLogin.js");
      const trial = await matchTrialLogin(form.get("username") ?? "", form.get("password") ?? "");
      if (trial) return redirect(res, `/login/elso/${mintFirstLoginTicket(trial.prospectId)}`);
      recordLoginFailure("tenant", req);
      return send(
        res,
        401,
        loginPage(
          { text: "Hibás felhasználónév vagy jelszó.", kind: "bad" },
          consoleLoginUrl(req),
          undefined,
          next,
        ),
      );
    }
    setSession(res, uid);
    // ADR-0407: every login is a row (last_login_at keeps only the latest).
    recordTenantUserActivity(uid, "login", { via: "password" });
    // Back to where the link pointed (only ever inside /admin — safeAdminNext). A plain login
    // carries `elso=1`: the first time, the setup walk opens (ADR-0429).
    return redirect(res, next ?? "/admin?elso=1");
  }
  // ADR-0593: the first-login screen's submit — the trial starts, the owner is logged in.
  const firstLoginPostM = req.method === "POST" ? /^\/login\/elso\/([A-Za-z0-9_.-]{20,200})$/.exec(pathname) : null;
  if (firstLoginPostM) {
    if (loginLocked("tenant", req)) return redirect(res, "/login");
    const form = await readFormBody(req);
    const lang = await prepareMailLang(DEFAULT_LANG);
    const { firstLoginPost } = await import("../trial/firstLogin.js");
    const out = await firstLoginPost(firstLoginPostM[1]!, lang, form);
    if (out.kind === "dead") return redirect(res, "/login");
    if (out.kind === "page") return send(res, out.status, out.html);
    setSession(res, out.tenantUserId);
    recordTenantUserActivity(out.tenantUserId, "login", { via: "first_login" });
    return redirect(res, "/admin?elso=1");
  }
  // Elek T-3: "Elfelejtett jelszó?" — mail a fresh link. The SAME answer whether or
  // not the account exists; every request counts against the per-IP limit.
  if (req.method === "POST" && pathname === "/login/help") {
    const form = await readFormBody(req);
    const lang = await prepareMailLang(
      uiLangs().includes(form.get("lang") ?? "") ? (form.get("lang") as string) : DEFAULT_LANG,
    );
    const ident = (form.get("identifier") ?? "").trim();
    if (!ident) return send(res, 400, forgotPasswordPage(lang, true));
    if (loginLocked("pwreset", req)) return send(res, 429, forgotPasswordSentPage(config.supportEmail, lang));
    recordLoginFailure("pwreset", req);
    try {
      const n = await sendPasswordResetLinks(ident);
      // ADR-0593: no account yet — a lead whose trial is on offer gets its trial login again (cold-letter address only).
      const m = n ? 0 : await (await import("../trial/trialLogin.js")).sendTrialLoginAgain(ident);
      console.log(`[auth] jelszó-link kérés · ${n} levél ment ki${m ? ` · ${m} próba-belépő újra` : ""}`);
    } catch (e) {
      // Loud in the log, identical on the page — the answer must not reveal anything.
      console.error(`[auth] jelszó-link kiküldése SIKERTELEN: ${(e as Error).message}`);
    }
    return send(res, 200, forgotPasswordSentPage(config.supportEmail, lang));
  }
  // Elek T-3: spend the one-time link — set the password, end every older session,
  // open a fresh one.
  {
    const pwLinkPost = /^\/login\/jelszo\/([A-Za-z0-9_-]{20,100})$/.exec(pathname);
    if (req.method === "POST" && pwLinkPost) {
      const form = await readFormBody(req);
      const token = pwLinkPost[1]!;
      const v = await peekPasswordToken(token);
      const lang = await prepareMailLang(v.ok ? await langForTenant(v.tenantId) : DEFAULT_LANG);
      if (!v.ok) {
        console.warn(passwordLinkDeadLogLine("POST", v.reason));
        return send(res, 410, passwordLinkDeadPage(lang));
      }
      const r = await setPasswordWithToken(token, form.get("password") ?? "", form.get("password2") ?? "");
      if (!r.ok) {
        if (r.error === "link") {
          console.warn(passwordLinkDeadLogLine("POST", "used", v.username));
          return send(res, 410, passwordLinkDeadPage(lang));
        }
        return send(res, 400, setPasswordPage({ token, username: v.username, siteName: v.siteName }, lang, r.error));
      }
      setSession(res, r.tenantUserId);
      recordTenantUserActivity(r.tenantUserId, "login", { via: "link" });
      console.log(`[auth] jelszó beállítva egyszeri linkkel · ${v.username}`);
      return send(res, 200, passwordSetDonePage(lang, r.firstSet, v.username));
    }
  }
  // POST /admin/activity — ADR-0407: the admin's „Oldal" / address link was clicked (a
  // sendBeacon from SHELL_SCRIPT). The owner looking at their own site is a trial signal;
  // the site host cannot see it (the session lives on this host only).
  if (req.method === "POST" && pathname === "/admin/activity") {
    const session = await currentTenant(req);
    if (session) recordSiteView(session.tenantId);
    res.writeHead(204);
    return void res.end();
  }
  // POST /admin/password — tenant password change (Fiók card).
  if (req.method === "POST" && pathname === "/admin/password") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const next = form.get("next") ?? "";
    const err =
      next !== (form.get("next2") ?? "")
        ? "A két új jelszó nem egyezik."
        : await changeTenantPassword(session.tenantUserId, form.get("current") ?? "", next);
    // T-3: the change ended every older session — THIS one gets a fresh cookie.
    if (!err) setSession(res, session.tenantUserId);
    return redirect(res, err ? `/admin?pw=${encodeURIComponent(err)}` : "/admin?saved=1");
  }
  // ADR-0084: a tenant SAJÁT számlájának PDF-je. A tenant-azonosító a WHERE része
  // (nem csak a session ellenőrzése) — egy másik bérlő bizonylatának id-jére ez
  // 404-et ad, nem tartalmat. A nem létező, az idegen és a PDF nélküli eset
  // SZÁNDÉKOSAN azonos válasz: így egy id-próbálgatás semmit nem árul el.
  if (req.method === "GET" && /^\/admin\/szamla\/[^/]+\.pdf$/.test(pathname)) {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const invoiceId = pathname.slice("/admin/szamla/".length, -".pdf".length);
    const doc = await tenantInvoicePdf(session.tenantId, invoiceId);
    // A „nincs ilyen", az „idegen bérlőé" és a „nem sikerült pótolni" SZÁNDÉKOSAN
    // ugyanaz a válasz — egy id-próbálgatás így semmit nem árul el. A szöveg viszont
    // legyen HASZNÁLHATÓ: a tulaj tudja, mi a következő lépése (ADR-0086).
    if (!doc) {
      return send(
        res,
        404,
        "A bizonylat most nem érhető el. A számlát e-mailben is elküldtük — a melléklet ott megtalálható. Ha nem találja, írjon nekünk és pótoljuk.",
      );
    }
    const buf = Buffer.from(doc.pdfBase64, "base64");
    const name = `szamla-${(doc.invoiceNumber ?? "bizonylat").replace(/[^\w-]/g, "")}.pdf`;
    res.writeHead(200, {
      "Content-Type": "application/pdf",
      "Content-Length": buf.length,
      // inline: a telefon beépített nézegetője megnyitja; a letöltés onnan egy koppintás.
      "Content-Disposition": `inline; filename="${name}"`,
      // Bizonylat: sosem köztes gyorsítótárba (Cloudflare/proxy), csak a böngészőbe.
      "Cache-Control": "private, no-store",
    });
    res.end(buf);
    return;
  }
  if (req.method === "POST" && pathname === "/admin/uzenetek/olvasott") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    // A gomb a SZŰRT listára hat (tulaj-döntés, 2026-09-13): ugyanazt a szűrőt
    // kapja, amit a lista renderelt — a form rejtett mezőiből. Szűrő nélkül a
    // jelentése változatlan (az egész postaláda).
    const form = await readFormBody(req);
    const topicParam = form.get("t") ?? "";
    const channelParam = form.get("c") ?? "";
    const query = {
      topic: isMessageTopic(topicParam) ? topicParam : "mind",
      channel: channelParam === "email" || channelParam === "sms" ? channelParam : "",
      unread: form.get("u") === "1",
      q: form.get("q") ?? "",
    };
    await markAllMessagesRead(session.tenantId, query);
    // ⚠️ A szűrésbe térünk vissza, nem a lista tetejére — a tulaj ott dolgozott.
    // Az „Olvasatlan" kapcsolót NEM visszük vissza: épp most tüntettük el a
    // tartalmát, tehát üres listára érkezne, magyarázat nélkül.
    const back = new URLSearchParams({
      tab: "uzenetek",
      t: query.topic === "mind" ? "" : query.topic,
      c: query.channel,
      q: query.q,
    });
    for (const [k, v] of [...back.entries()]) if (!v) back.delete(k);
    return redirect(res, `/admin?${back.toString()}`);
  }
  // ADR-0241 — POST /admin/elerhetoseg: address, map pin, phone, e-mail. All-or-nothing;
  // a refusal returns to the same screen with the failing fields named.
  // tervvaltas E — POST /admin/kinezet: switch the site to another of its plans (`a` = the
  // plan's artifact id; `undo=1` = the done strip's „Visszavonás”, the same switch backwards).
  // switchSitePlan refuses anything outside the lead's own offered plans.
  if (req.method === "POST" && pathname === "/admin/kinezet") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const r = await switchSitePlan(session.tenantId, form.get("a") ?? "", `tenant_user:${session.tenantUserId}`);
    if (!r.ok) return redirect(res, r.error === "same" ? "/admin?tab=kinezet" : `/admin?tab=kinezet&hiba=${encodeURIComponent(r.error)}`);
    return redirect(res, form.get("undo") === "1" ? `/admin?tab=kinezet&visszavont=${r.n}` : "/admin?tab=kinezet&valtva=1");
  }
  // tervvaltas E — GET /admin/kinezet/elonezet?a=<artifact>: one of the site's plans rendered
  // with the owner's CURRENT content (the Kinézet tab's previews). Only the tenant's own plans;
  // writes nothing, calls nothing paid; never indexable (toPrivatePreview).
  if (req.method === "GET" && pathname === "/admin/kinezet/elonezet") {
    const session = await currentTenant(req);
    if (!session) return send(res, 401, "", "text/plain; charset=utf-8");
    const a = new URL(req.url ?? "/", "http://x").searchParams.get("a") ?? "";
    const set = await tenantPlanSet(session.tenantId);
    const plan = set?.plans.find((p) => p.artifactId === a);
    const html = plan ? await renderTenantPlanPreview(session.tenantId, plan.artifactId) : null;
    if (!html) return send(res, 404, "", "text/plain; charset=utf-8");
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "X-Frame-Options": "SAMEORIGIN",
    });
    res.end(html);
    return;
  }
  if (req.method === "POST" && pathname === "/admin/elerhetoseg") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const r = await saveTenantContact(session.tenantId, contactEditsFrom(form));
    if (!r.ok) return redirect(res, `/admin?tab=elerhetoseg${contactErrorQuery(r.errors)}`);
    return redirect(res, "/admin?tab=elerhetoseg&saved=1");
  }
  if (req.method === "POST" && pathname === "/admin/text") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    await saveTenantContent(session.tenantId, {
      name: form.get("name") ?? undefined,
      tagline: form.get("tagline") ?? undefined,
      intro: form.get("intro") ?? undefined,
      highlights: (form.get("highlights") ?? "").split(/\r?\n/),
    });
    return redirect(res, "/admin?saved=1");
  }
  // POST /admin/modules — tenant self-service module selection.
  //
  // ADR-0113 (supersedes the ADR-0080 ② B-opció): free changes (cancel, rejoin,
  // 0 Ft add, legacy switch-off) apply immediately; a PAID new module activates
  // only when its prorated first fee is paid. Token mandate → instant MIT charge
  // here; no mandate (or a failed charge) → pay-link redirect, the webhook
  // activates. Fail-closed: an unpaid add changes nothing.
  // 0126 (owner, 2026-11-05 — approved plan design-refs/console/modul-lathatosag, "A"):
  // show/hide an OWNED module on the guest page. ⛔ NOT a cancellation: billing, the
  // settings and the admin screens stay as they are; only the guest page changes, and
  // at once (the snapshot is re-rendered like after any module change).
  if (req.method === "POST" && pathname === "/admin/module-visibility") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const [id = "", want = ""] = String(form.get("vis") ?? "").split(":");
    // Under a suspension the list is read-only (ADR-0155) — and a crafted POST must
    // not get through either (feedback_additive_write_is_not_a_gate).
    if (!isHideableModule(id) || (want !== "0" && want !== "1") || (await isSubscriptionFrozen(session.tenantId))) {
      return redirect(res, "/admin?tab=modulok");
    }
    const shown = want === "1";
    const changed = await setModuleHidden(session.tenantId, id, !shown, session.tenantUserId);
    if (!changed) return redirect(res, "/admin?tab=modulok");
    return redirectRerendered(
      res,
      session.tenantId,
      `/admin?tab=modulok&vis=${encodeURIComponent(id)}&vison=${shown ? "1" : "0"}#modrow-${encodeURIComponent(id)}`,
    );
  }

  if (req.method === "POST" && pathname === "/admin/modules") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const change = await applyModuleChange(session.tenantId, form.getAll("module"));
    // ADR-0094 ④: refused — nothing was written; tell the tenant WHY (floor).
    if (change.refusedBelowFloor) {
      return redirect(res, `/admin?tab=modulok&floorblock=${change.refusedBelowFloor.floor}`);
    }
    // ADR-0119 ⑥: the ADD was refused because the site is suspended for
    // non-payment. Any cancellations in the same POST DID go through, so this is
    // a notice, not a rollback — but it has to be SAID, otherwise the tenant just
    // watches a switch snap back with no explanation.
    if (change.refusedWhileFrozen?.length) {
      return redirect(res, "/admin?tab=modulok&frozenblock=1");
    }
    if (change.renderNeeded) {
      // The live page renders from the snapshot — an entitlement alone would
      // change the bill without changing the site (same reason as the upsell had).
      await rerenderTenantSnapshot(session.tenantId, { as: "live" });
    }
    const q = [
      change.added.length ? `madd=${change.added.join(",")}` : "",
      change.cancelled.length ? `mcancel=${change.cancelled.join(",")}` : "",
      [...change.rejoined, ...change.switchedOff].length
        ? `mother=${[...change.rejoined, ...change.switchedOff].join(",")}`
        : "",
    ]
      .filter(Boolean)
      .join("&");

    if (change.requiresPayment.length) {
      const sub = await db
        .selectFrom("subscription")
        .select([
          "billing_period",
          "current_period_end",
          "payment_method",
          "recurrence_token",
          "recurrence_trace_id",
        ])
        .where("tenant_id", "=", session.tenantId)
        .executeTakeFirst();
      if (!sub) return redirect(res, `/admin?tab=modulok&payerror=1${q ? `&${q}` : ""}`);
      const order = await createFirstChargeOrder(
        session.tenantId,
        change.requiresPayment,
        sub.billing_period as "monthly" | "annual",
        new Date(sub.current_period_end as unknown as string),
      );
      if (!order) return redirect(res, `/admin?tab=modulok&payerror=1${q ? `&${q}` : ""}`);

      // ADR-0226 (wallet ⑧): the tenant chose "Másik kártyával" — skip the stored
      // card and mint a pay-link that INITIATES a token, so the card that pays
      // becomes the mandate (the plan bar promised exactly that).
      const newCard = form.get("card") === "new";
      if (newCard && sub.payment_method === "token" && sub.recurrence_token) {
        const link = await requestPayment(order.orderId, { newCard: true });
        if (!link) return redirect(res, `/admin?tab=modulok&payerror=1${q ? `&${q}` : ""}`);
        return redirect(res, link.payUrl);
      }
      // Stored mandate: charge now, payer absent — success activates on the spot.
      if (sub.payment_method === "token" && sub.recurrence_token) {
        const outcome = await chargeUpsellWithToken(
          order.orderId,
          sub.recurrence_token,
          sub.recurrence_trace_id,
        );
        if (outcome === "paid") {
          // ADR-0205: a kedvezmény LEVEZETÉSE is utazik, nem csak a végösszeg. A
          // korábbi redirect kizárólag `mamount`-ot vitt, ezért a sáv csak a 14 775 Ft-ot
          // tudta kiírni — a 19 700 Ft-os díjat és a −25 %-ot nem —, pedig mindkettő ott
          // van az orderben. A tulaj emiatt nem tudta ellenőrizni a saját számláját, és
          // maga jelezte, hogy „kevésnek tűnik" (2026-09-21).
          // ⛔ `mlist` csak akkor megy, ha VOLT kedvezmény: enélkül a sáv üres
          // „−0 Ft" sort írna arra, aki teljes áron vett.
          const discount =
            order.offerPercent && order.listPrice > order.price
              ? `&mlist=${order.listPrice}&mpct=${order.offerPercent}${order.offerKind ? `&mkind=${order.offerKind}` : ""}`
              : "";
          return redirect(
            res,
            `/admin?tab=modulok&applied=1&mcharged=${change.requiresPayment.join(",")}` +
              `&mamount=${order.price}${discount}${q ? `&${q}` : ""}`,
          );
        }
        if (outcome === "pending") {
          return redirect(res, `/admin?tab=modulok&applied=1&mpending=1${q ? `&${q}` : ""}`);
        }
        // ⛔ DECLINED MIT → we stop on OUR OWN screen and say so (owner ruling,
        // 2026-09-22). This used to fall straight through to the pay-link below,
        // and that redirect is the problem: in production `payUrl` is the
        // GATEWAY's own page (barion.ts → secure.barion.com), where we cannot
        // write a single word. The tenant read „a kártyáját 4 900 Ft-tal
        // terheljük", clicked, and landed on a stranger's payment form — never
        // learning that the stored card was the thing that failed. (Dev runs the
        // Barion SANDBOX — `secure.test.barion.com` — so this was reproducible
        // locally too; it was simply never exercised with a declined MIT.)
        //   The pay-link is still minted here (it IS the way forward, and the
        // banner needs a real target — charge-retry-note-check ②/③), but the
        // tenant now clicks it knowingly.
        const retry = await requestPayment(order.orderId);
        if (!retry) return redirect(res, `/admin?tab=modulok&payerror=1${q ? `&${q}` : ""}`);
        // ⛔ A fragment NEM dekoráció (mérve 2026-09-22, 390px ÉS 1280px): nélküle a
        // tulaj a lap tetejére érkezik, a sáv pedig a hajtás alatt marad — a bukás
        // ugyanolyan néma, mint a gateway-re dobás volt.
        return redirect(
          res,
          `/admin?tab=modulok&payfail=1&mfail=${change.requiresPayment.join(",")}` +
            `${q ? `&${q}` : ""}#${DECLINED_NOTE_ANCHOR}`,
        );
      }
      const link = await requestPayment(order.orderId);
      if (!link) return redirect(res, `/admin?tab=modulok&payerror=1${q ? `&${q}` : ""}`);
      return redirect(res, link.payUrl);
    }
    return redirect(res, `/admin?tab=modulok&applied=1${q ? `&${q}` : ""}`);
  }
  // ADR-0515 — the 7-day free module try (approved plan modulok-dijak §6): start / stop.
  // Both answer with a redirect back to the row (#mod-<id>) and a notice in the query.
  if (req.method === "POST" && (pathname === "/admin/modules/try" || pathname === "/admin/modules/try-stop")) {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const id = String(form.get("module") ?? "");
    if (pathname.endsWith("/try-stop")) {
      const off = await stopModuleTry(session.tenantId, id);
      if (off.length) await rerenderTenantSnapshot(session.tenantId, { as: "live" });
      return redirect(res, `/admin?tab=modulok&trystop=${encodeURIComponent(off.join(","))}#mod-${encodeURIComponent(id)}`);
    }
    const r = await startModuleTry(session.tenantId, id);
    if (!r.ok) {
      return redirect(
        res,
        `/admin?tab=modulok&tryrefused=${encodeURIComponent(r.reason)}&trym=${encodeURIComponent(r.module ?? id)}#mod-${encodeURIComponent(id)}`,
      );
    }
    await rerenderTenantSnapshot(session.tenantId, { as: "live" });
    return redirect(res, `/admin?tab=modulok&trystart=${encodeURIComponent(r.ids.join(","))}#mod-${encodeURIComponent(id)}`);
  }
  // ADR-0080 ③ — whole-subscription cancel / resume (danger zone of the B plan).
  // Cancel arms cancel_at_period_end: the site stays live until the period end,
  // then the billing tick closes it. Resume disarms — nothing was lost.
  if (
    req.method === "POST" &&
    (pathname === "/admin/subscription/cancel" || pathname === "/admin/subscription/resume")
  ) {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const cancel = pathname.endsWith("/cancel");
    // ADR-0094 ②: under a running domain commitment there is NO free cancellation
    // — the UI links to the settlement page, and this guard keeps a hand-crafted
    // POST from routing around it (a UI branch alone is not a gate).
    if (cancel && (await activeDomainCommitment(session.tenantId))) {
      return redirect(res, "/admin/subscription/settlement");
    }
    if (!cancel) {
      const open = await openSettlement(session.tenantId);
      // A PAID kötbér cannot be un-paid by a button — resuming after it is a
      // support conversation, so the route refuses silently-honestly (the UI
      // does not offer the button in this state either).
      if (open?.paid) return redirect(res, "/admin?tab=modulok");
      // An UNPAID settlement must not survive the resume as a dangling money claim.
      await voidUnpaidSettlement(session.tenantId);
    }
    await setSubscriptionCancel(session.tenantId, cancel);
    // Elek P-5: confirmed in writing — what was recorded and what happens next.
    await sendAccountActionMail(session.tenantId, cancel ? "cancel" : "resume");
    return redirect(res, "/admin?tab=modulok");
  }
  // ADR-0094 ② (approved plan B): close the cancellation THROUGH the settlement.
  // Order → pay-link → arm the cancel → the promised e-mail. Fail closed at every
  // step: no pay-link ⇒ nothing armed, nothing left recorded.
  if (req.method === "POST" && pathname === "/admin/subscription/settlement") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const takeDomain = form.get("takedomain") === "1";
    const order = await createSettlementOrder(session.tenantId, takeDomain);
    if (!order.ok || !order.orderId) {
      return redirect(
        res,
        `/admin/subscription/settlement?err=${encodeURIComponent(order.error ?? "ismeretlen hiba")}`,
      );
    }
    const pay = await requestPayment(order.orderId);
    if (!pay) {
      await voidUnpaidSettlement(session.tenantId);
      return redirect(
        res,
        `/admin/subscription/settlement?err=${encodeURIComponent(
          "a fizetési linket nem sikerült kiállítani — semmit nem rögzítettünk, próbálja meg újra",
        )}`,
      );
    }
    await setSubscriptionCancel(session.tenantId, true);
    // The done screen PROMISES the pay-link e-mail — send it now (dispatcher
    // module: the mail adapter must not become an import of this route file).
    const quote = await settlementQuote(session.tenantId);
    const open = await openSettlement(session.tenantId);
    await sendSettlementMail({
      tenantId: session.tenantId,
      orderId: order.orderId,
      domainName: quote?.domainName ?? "",
      total: open?.total ?? 0,
      currency: (await regionOfTenant(session.tenantId)).currency,
      monthsRemaining: quote?.commitment.remainingMonths ?? 0,
      penaltyBase: quote?.penaltyBase ?? 0,
      takeDomain,
      // The STABLE link: the letter outlives the gateway's payment window.
      payUrl: payEntryUrl(pay.paymentId),
      accessEndDate: quote?.accessEndDate ?? null,
    });
    return redirect(res, "/admin/subscription/settlement");
  }
  // ADR-0088 ⑨ — revoke the recurring-card mandate (two-step in the UI: the
  // confirm dialog posts here). Forward-looking: the fee stays due, the cycle
  // falls back to the pay-link path, and the token is DROPPED (not disabled).
  if (req.method === "POST" && pathname === "/admin/subscription/auto-charge-off") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    // Elek P-5: the card's mask is read before the revoke drops it, for the confirmation letter.
    const cardLabel = await storedCardLabel(session.tenantId);
    if (await revokeAutoCharge(session.tenantId)) await sendAccountActionMail(session.tenantId, "revoke", { cardLabel });
    // ADR-0226: the revoke can start from the Pénztárca too — go back to where
    // the tenant was (a fixed value, never a raw redirect target).
    const form = await readFormBody(req);
    return redirect(res, form.get("back") === "penztarca" ? "/admin?tab=penztarca" : "/admin?tab=modulok");
  }
  // ── ADR-0226 (wallet ④): „Kártya cseréje / megadása" — a card_update order whose
  // pay-link HOLDS the verification amount and initiates a token; the webhook
  // releases the hold and the paying card becomes the mandate. Fail closed at
  // every step: no order / no pay-link ⇒ nothing changed, and the tab SAYS so.
  if (req.method === "POST" && pathname === "/admin/wallet/change-card") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const order = await createCardUpdateOrder(session.tenantId);
    if (!order.ok || !order.orderId) {
      console.warn(`[wallet] kártyacsere-order NEM készült · ${session.tenantId} · ${order.error ?? "?"}`);
      return redirect(res, "/admin?tab=penztarca&card=err");
    }
    const pay = await requestPayment(order.orderId);
    if (!pay) return redirect(res, "/admin?tab=penztarca&card=err");
    return redirect(res, pay.payUrl);
  }
  // ── freeze-state-v2 ⑤: KÉZI terhelés-újrapróbálás ────────────────────────────
  // A jóváhagyott terv „Újrapróbálom ezzel a kártyával" gombjának hiányzó útja.
  // A leggyakoribb elutasítás a fedezethiány; ha a tulaj közben feltöltötte a
  // kártyát, ma nincs mit tennie, mert a létra a FAGYÁS UTÁN már nem próbálkozik.
  //   ⛔ A gomb megléte NEM bizonyíték: minden előfeltételt (van-e tartozás, van-e
  // tárolt kártya, van-e rendezendő order, jár-e még a türelmi idő, maradt-e a
  // sorozatból) a `retryRenewalCharge` mér ÚJRA, és a korlátok egy feltételes
  // UPDATE WHERE-jében ülnek — két párhuzamos kattintásból pontosan egy nyer.
  //   A visszajelzés MINDEN ágon MÁS: egy összevont „nem sikerült" itt azt a hibát
  // követné el, amit ez a kör javít — nem mondaná meg, mit tehet a tulaj.
  if (req.method === "POST" && pathname === "/admin/subscription/retry-charge") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const r = await retryRenewalCharge(session.tenantId);
    const code = r.ok ? `t_${r.outcome}` : r.refusal;
    console.log(`[billing] kézi terhelés-újrapróba · ${session.tenantId} · ${code}`);
    // ⛔ A HORGONY (tulajdonosi döntés, 2026-09-15): a redirect eddig fragment
    // nélkül tért vissza, tehát a tulaj a lap TETEJÉRE érkezett — a gombok, amikről
    // a visszajelzés beszél, mérve ~3 600 bájttal lejjebb állnak. A horgonyt a NÉZET
    // adja (`chargeRetryAnchor`), mert ő tudja, melyik kimenetnél melyik kiút
    // létezik; ahol nincs teendő, ott üres, hogy ne görgessen el az üzenet elől.
    return redirect(
      res,
      `/admin?tab=modulok&ujra=${encodeURIComponent(code)}${chargeRetryAnchor(code)}`,
    );
  }
  // ADR-0088 §8 — monthly→annual switch, armed for the NEXT renewal (approved
  // B plan). Nothing is charged here; after the redirect the card re-renders
  // the truthful state (armed box with the honest effective date / reverted).
  // Refused codes are structural no-ops (no sub → no card; already annual →
  // no CTA), so a bare redirect is honest — what the tenant sees IS the state.
  if (
    req.method === "POST" &&
    (pathname === "/admin/subscription/period-annual" ||
      pathname === "/admin/subscription/period-monthly")
  ) {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const r = await setPendingBillingPeriod(
      session.tenantId,
      pathname.endsWith("/period-annual") ? "annual" : null,
    );
    if (!r.ok) {
      console.warn(
        `[subscription] periódus-váltás elutasítva (${r.error}) · tenant ${session.tenantId}`,
      );
    }
    return redirect(res, "/admin?tab=modulok");
  }
  // ADR-0063: POST /admin/multilang — the one-time translation purchase. Order +
  // pay-link, then straight to the gateway; the generation runs from the webhook.
  // Fail-closed like the upsell: no pay-link ⇒ no order left dangling as "bought".
  if (req.method === "POST" && pathname === "/admin/multilang") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    // Carry the picked languages through every error redirect — a failed pay
    // attempt used to wipe the buyer's selection too (Elek FK-005b H4).
    // ADR-0128: the TIER travels with the selection — dropping it on an error redirect
    // would bounce the buyer back to the Alap card after they had chosen Teljes.
    const tierQ = String(form.get("tier") ?? "");
    const langsQ =
      `&langs=${encodeURIComponent(form.getAll("lang").join(","))}` +
      `&tier=${encodeURIComponent(tierQ)}`;
    const order = await createMultilangOrder(session.tenantId, form.getAll("lang"), tierQ);
    if (!order.ok || !order.orderId) {
      return redirect(
        res,
        `/admin?tab=modulok&mlerror=${encodeURIComponent(order.error ?? "ismeretlen hiba")}${langsQ}#tobbnyelvu`,
      );
    }
    const pay = await requestPayment(order.orderId);
    if (!pay) {
      console.error(
        `[multilang] ${session.tenantId}: nem sikerült fizetési linket kiadni (order ${order.orderId})`,
      );
      return redirect(res, `/admin?tab=modulok&payerror=1${langsQ}#tobbnyelvu`);
    }
    return redirect(res, pay.payUrl);
  }
  // ── ADR-0078: saját webcím megrendelése (a jóváhagyott B változat 2. lépéséről) ──
  // A multilang (0036) útját követi: order_intent → pay-link → webhook. A domain
  // VÁSÁRLÁSA itt nem történik meg — azt a fizetés utáni webhook indítja (ADR-0071),
  // mert fizetés előtt venni idegen pénzen vásárlás lenne.
  // ADR-0608: connecting the tenant's EXISTING domain — the Webcím tab's forms. Each answers with
  // a redirect back to the tab (a flash code says what happened); the login is sealed at rest.
  if (req.method === "POST" && pathname.startsWith("/admin/domain/connect/")) {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const own = await import("../domains/ownDomain.js");
    const back = (q: string) => redirect(res, `/admin?tab=webcim&${q}#dc-thread`);
    const act = pathname.slice("/admin/domain/connect/".length);
    try {
      if (act === "start") {
        const wanted = String(form.get("domain") ?? "").slice(0, 300);
        await loadPricing();
        const region = (await regionOfTenant(session.tenantId)).region;
        if (!getOwnDomainOffered(region)) return redirect(res, "/admin?tab=webcim");
        try {
          await own.openConnection({ tenantId: session.tenantId, domain: wanted });
          return redirect(res, "/admin?tab=webcim");
        } catch (e) {
          const code = e instanceof own.OwnDomainError ? (e.code === "invalid" ? `invalid:${e.message}` : e.code) : "error";
          return redirect(res, `/admin?tab=webcim&dce=${encodeURIComponent(code)}&dcv=${encodeURIComponent(wanted)}#dc-entry`);
        }
      }
      if (act === "login") {
        await own.giveLogin(session.tenantId, {
          user: String(form.get("user") ?? ""),
          password: String(form.get("password") ?? ""),
          note: String(form.get("note") ?? ""),
        });
        return back("dc=login_ok");
      }
      if (act === "code") {
        await own.giveCode(session.tenantId, String(form.get("code") ?? ""));
        return back("dc=code_ok");
      }
      if (act === "transfer") {
        await own.requestTransfer(session.tenantId);
        return back("dc=transfer_ok");
      }
      if (act === "message") {
        const r = await own.tenantMessageForTenant(session.tenantId, String(form.get("text") ?? "").slice(0, 4000));
        return back(r.hidden ? "dc=msg_hidden" : "dc=msg_ok");
      }
    } catch (e) {
      if (e instanceof own.OwnDomainError) {
        if (e.code === "no_key") {
          const { alertHouse } = await import("../console/houseAlert.js");
          await alertHouse({
            tag: "own-domain-key",
            subject: "Meglévő domain bekötése: hiányzik a DOMAIN_CRED_KEY",
            text: "Egy vevő a Webcím fülön meg akarta adni a szolgáltatói belépését, de a titkosító kulcs (DOMAIN_CRED_KEY) nincs beállítva — a belépést NEM tároltuk.",
          }).catch(() => undefined);
          return back("dc=no_key");
        }
        if (act === "login") return back("dc=bad");
        if (act === "code") return back("dc=bad_code");
        return redirect(res, "/admin?tab=webcim");
      }
      throw e;
    }
    return redirect(res, "/admin?tab=webcim");
  }
  if (req.method === "POST" && pathname === "/admin/domain/order") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const wanted = String(form.get("domain") ?? "");
    await loadPricing();
    // ADR-0251: once more at the registrar, right before the pay-link. Anything but
    // "free" goes back to the review step, which re-checks and says why — we never
    // open a payment for a name we do not know to be buyable this minute.
    const wantedNorm = normalizeCustomDomain(wanted);
    // ADR-0362 (Elek B1): ONE own-domain order per tenant. Serialized per tenant in this
    // process, so a double click / two tabs cannot both pass the check below; the paid
    // side (startDomainProvisioning + two unique indexes) is the last line behind it.
    const release = await domainOrderLock(session.tenantId);
    try {
      const blocker = await domainOrderBlocker(session.tenantId);
      if (blocker && blocker.kind !== "paying") {
        console.warn(`[domain] ${session.tenantId}: új rendelés ELUTASÍTVA (${wanted}) — már ${blocker.kind}: ${blocker.domain ?? "—"}`);
        // The Webcím tab shows that order's state (live / in progress / held).
        return redirect(res, "/admin?tab=webcim");
      }
      if (blocker?.kind === "paying" && blocker.payUrl && wantedNorm.ok && blocker.domain === wantedNorm.domain) {
        // The same name is already being paid (second tab, double click): back to THAT
        // pay-link — never a second order and a second hold.
        return redirect(res, blocker.payUrl);
      }
      if (!wantedNorm.ok || !wantedNorm.domain || (await checkWebcimAvailability(wantedNorm.domain)) !== "free") {
        return redirect(res, `/admin?tab=webcim&d=${encodeURIComponent(wanted)}`);
      }
      // ADR-0381: package content (fee 0, ADR-0360) is claimed WITHOUT payment and runs the
      // same beszerzés as a paid order — no hold, no charge, no house alert on success. The
      // beszerzés row exists before we answer, so the Webcím tab lands on the progress screen.
      const quote = await quoteDomainUpgrade(session.tenantId, wanted);
      if (quote && quote.price === 0) {
        const claim = await claimPackageDomain(session.tenantId, quote.domain);
        if (!claim.ok) {
          console.error(`[domain] ${session.tenantId}: csomag-tartalom igénylés nem indult (${quote.domain}) — ${claim.reason}`);
          // blocked/refused: the tab shows the order that is in the way; otherwise the review step says it failed.
          return redirect(
            res,
            claim.reason === "blocked" || claim.reason === "refused"
              ? "/admin?tab=webcim"
              : `/admin?tab=webcim&d=${encodeURIComponent(quote.domain)}&payerror=1`,
          );
        }
        runDomainProvisioning(claim.provisioningId)
          .then((status) => console.log(`[domain] csomag-tartalom beszerzés → ${status}: ${claim.domain}`))
          .catch((e) => console.error(`[domain] csomag-tartalom beszerzés-futtatás HIBA (${claim.orderId}):`, e));
        return redirect(res, "/admin?tab=webcim");
      }
      // Another name picked while an earlier pay-link is still open: that one is superseded.
      if (blocker?.kind === "paying") await supersedePendingDomainPayments(session.tenantId);
      const orderId = await createDomainUpgradeOrder(session.tenantId, wanted);
      if (!orderId) {
        console.error(`[domain] ${session.tenantId}: nem sikerült rendelést létrehozni (${wanted})`);
        return redirect(res, "/admin?tab=webcim&payerror=1");
      }
      const pay = await requestPayment(orderId);
      if (!pay) {
        console.error(`[domain] ${session.tenantId}: nincs fizetési link (order ${orderId})`);
        return redirect(res, `/admin?tab=webcim&d=${encodeURIComponent(wanted)}&payerror=1`);
      }
      return redirect(res, pay.payUrl);
    } finally {
      release();
    }
  }
  // ── ADR-0044: per-module settings ──
  // POST /admin/module-config — save one module's declarative fields.
  // ADR-0380 — the guided booking setup ("Foglalás beállítása"): JSON endpoints of one page.
  // Only `application/json` is accepted: a cross-site <form> cannot send it, and a cross-site
  // fetch with it needs a CORS preflight this server never grants (the session cookie is
  // SameSite=Lax on top). Every write goes through the existing write functions.
  if (req.method === "POST" && pathname === "/admin/booking-setup/save") {
    const ctx = await bookingSetupCtx(req);
    if (!ctx) return sendJson(res, 401, { ok: false });
    const body = await readJsonBody(req);
    const r = await saveBookingSetupSection(ctx.siteId, String(body.section ?? ""), body, ctx.session.tenantUserId, ctx.lang);
    if (r.ok && r.rerender) await rerenderTenantSnapshot(ctx.session.tenantId).catch(logRerenderFailure(ctx.session.tenantId));
    return sendJson(res, 200, { ok: r.ok, errors: r.errors, state: await loadBookingSetup(ctx.siteId, ctx.accountEmail, ctx.lang) });
  }
  if (req.method === "POST" && pathname === "/admin/booking-setup/season") {
    const ctx = await bookingSetupCtx(req);
    if (!ctx) return sendJson(res, 401, { ok: false });
    const r = await seasonOp(ctx.siteId, await readJsonBody(req), ctx.lang);
    if (r.rerender) await rerenderTenantSnapshot(ctx.session.tenantId).catch(logRerenderFailure(ctx.session.tenantId));
    return sendJson(res, 200, { ok: r.ok, errors: r.errors, state: await loadBookingSetup(ctx.siteId, ctx.accountEmail, ctx.lang) });
  }
  if (req.method === "POST" && pathname === "/admin/booking-setup/trial") {
    const ctx = await bookingSetupCtx(req);
    if (!ctx) return sendJson(res, 401, { ok: false });
    return sendJson(res, 200, await bookingSetupTrial(ctx, await readJsonBody(req)));
  }
  if (req.method === "POST" && pathname === "/admin/booking-setup/ask") {
    const ctx = await bookingSetupCtx(req);
    if (!ctx) return sendJson(res, 401, { ok: false });
    const body = await readJsonBody(req);
    const question = String(body.question ?? "").replace(/\s+/g, " ").trim().slice(0, HELPER_MAX_QUESTION);
    if (!question) return sendJson(res, 200, { ok: false, message: "" });
    const history = (Array.isArray(body.history) ? body.history : [])
      .filter((t): t is Record<string, unknown> => !!t && typeof t === "object")
      .map((t) => ({ q: String(t.q ?? ""), a: String(t.a ?? "") }));
    const state = await loadBookingSetup(ctx.siteId, ctx.accountEmail, ctx.lang);
    const r = await askBookingHelper({
      siteId: ctx.siteId,
      lang: ctx.lang,
      question,
      ctx: typeof body.ctx === "string" ? body.ctx.slice(0, 20) : null,
      history,
      questions: bookingSetupQuestions(ctx.lang, state.mode, (await countryOfSite(ctx.siteId))?.touristTaxModel === "none" ? "none" : "hu"),
      // Elek 10-13 T-1: the saved meal setting is part of what the helper knows.
      facts: helperFacts(
        state,
        (await tenantRendersModule(ctx.session.tenantId, "pricing"))
          ? helperMealsFact(readMeals((await getSiteModuleConfig(ctx.siteId, "pricing")).config.meals), state.currency)
          : "",
      ),
    });
    if (r.ok) return sendJson(res, 200, { ok: true, answer: r.answer, go: r.go, advanced: r.advanced });
    return sendJson(res, 200, {
      ok: false,
      message:
        r.reason === "limit"
          ? T(ctx.lang, "Ma már sokat kérdezett — holnap újra válaszolok. Addig a Súgóban is megtalálja a választ.")
          : T(ctx.lang, "Most nem tudok válaszolni. Próbálja újra kicsit később, vagy nézze meg a Súgót."),
    });
  }

  if (req.method === "POST" && pathname === "/admin/module-config") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const moduleId = form.get("module") ?? "";
    const siteId = await tenantSiteId(session.tenantId);
    if (!siteId || !(await tenantHasModule(session.tenantId, moduleId))) {
      return redirect(res, "/admin?tab=modulok");
    }
    // AMENITY PICKER (plan F): the screen posts checked catalogue labels (`am`) +
    // free lines (`other`); storage stays the `items` lines field, so we compose
    // it here — the picker is a UI layer, not a new data channel.
    if (moduleId === "amenities" && (form.has("am") || form.has("other"))) {
      form.set(
        "items",
        composeAmenities(form.getAll("am"), form.get("other") ?? "", "property").join("\n"),
      );
    }
    // ADR-0241: the Térkép screen posts the shared place card too. Saved FIRST and
    // without its own render — the redirect below re-renders once for both.
    if (moduleId === "location" && form.has("address")) {
      const place = await saveTenantContact(
        session.tenantId,
        { address: form.get("address") ?? "", lat: form.get("lat") ?? "", lon: form.get("lon") ?? "" },
        { render: false },
      );
      if (!place.ok) {
        return redirect(res, `/admin?tab=modulok&m=location${contactErrorQuery(place.errors)}`);
      }
    }
    // ADR-0378: keys a bespoke screen owns (`editorKeys`) survive this generic save —
    // the form does not post them, and the store keeps only what it is given.
    const kept: Record<string, unknown> = {};
    const editorKeys = MODULE_CONFIG_REGISTRY[moduleId]?.editorKeys ?? [];
    if (editorKeys.length) {
      const current = (await getSiteModuleConfig(siteId, moduleId)).config;
      for (const k of editorKeys) if (current[k] !== undefined) kept[k] = current[k];
    }
    const result = await setSiteModuleConfig(
      siteId,
      moduleId,
      { ...kept, ...formToConfig(moduleId, form) },
      session.tenantUserId,
    );
    const back = `/admin?tab=modulok&m=${encodeURIComponent(moduleId)}`;
    if (!result.ok) {
      const q = result.errors.map((e) => `hiba=${encodeURIComponent(e)}`).join("&");
      return redirect(res, `${back}&${q}`);
    }
    // A module's settings ARE page content (amenity list, contact block, opening
    // hours, newsletter copy…), so the snapshot has to carry the new values.
    return redirectRerendered(res, session.tenantId, `${back}&saved=1`);
  }
  // POST /admin/programs — the weekly program recommender's picker (approved contract B).
  // ⛔ Only ids from THIS tenant's live pool are stored: the form is client-built, and
  // a foreign or invented id must not land on the page (§B.17 — no source, no row).
  if (req.method === "POST" && pathname === "/admin/programs") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const siteId = await tenantSiteId(session.tenantId);
    if (!siteId || !(await tenantHasModule(session.tenantId, "poi"))) {
      return redirect(res, "/admin?tab=modulok");
    }
    const form = await readFormBody(req);
    let posted: unknown = [];
    try {
      posted = JSON.parse(form.get("picks") ?? "[]");
    } catch {
      posted = [];
    }
    const programPool = await siteProgramPool(siteId);
    const stored = readPicks((await getSiteModuleConfig(siteId, "poi")).config);
    // ADR-0238: own programs pass the ONE rule set (src/events/ownPrograms.ts); a
    // gathered id still has to be in THIS tenant's live pool.
    const picks = sanitizePicks(posted, programPool, stored);
    const order = form.get("order") === "manual" ? "manual" : "date";
    const result = await setSiteModuleConfig(siteId, "poi", { picks, order }, session.tenantUserId);
    const back = "/admin?tab=modulok&m=poi";
    if (!result.ok) {
      const q = result.errors.map((e) => `hiba=${encodeURIComponent(e)}`).join("&");
      return redirect(res, `${back}&${q}`);
    }
    return redirectRerendered(res, session.tenantId, `${back}&saved=1`);
  }
  // POST /admin/module-config/restore — "tegyék vissza, ahogy volt".
  if (req.method === "POST" && pathname === "/admin/module-config/restore") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const moduleId = form.get("module") ?? "";
    const siteId = await tenantSiteId(session.tenantId);
    if (siteId && (await tenantHasModule(session.tenantId, moduleId))) {
      await restorePreviousModuleConfig(siteId, moduleId, session.tenantUserId);
    }
    return redirectRerendered(
      res,
      session.tenantId,
      `/admin?tab=modulok&m=${encodeURIComponent(moduleId)}&saved=1`,
    );
  }
  // POST /admin/availability — the booking calendar: this month's MANUAL blocks
  // for ONE unit. The unit is verified to belong to this tenant's site.
  if (req.method === "POST" && pathname === "/admin/availability") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const siteId = await tenantSiteId(session.tenantId);
    const month = normaliseMonth(form.get("month"), viewZone());
    const unit = form.get("unit") ?? "";
    if (siteId && (await tenantHasModule(session.tenantId, "booking"))) {
      if (!(await unitBelongsToSite(siteId, unit))) {
        const tab = form.get("back") === "foglalasok" ? "foglalasok" : "modulok&m=booking";
        return redirect(res, `/admin?tab=${tab}&hiba=${encodeURIComponent(UNIT_NOT_FOUND)}`);
      }
      await setManualMonthBlocks(unit, month, form.getAll("day"));
    }
    // The Foglalások tab posts the same month-set semantics; only the way back differs.
    if (form.get("back") === "foglalasok") {
      return redirect(
        res,
        `/admin?tab=foglalasok&u=${encodeURIComponent(unit)}&ho=${month}&naptar=1&saved=1`,
      );
    }
    return redirect(res, `/admin?tab=modulok&m=booking&e=${encodeURIComponent(unit)}&ho=${month}&saved=1`);
  }
  // POST /admin/beallitas — one answer of the setup walk (ADR-0429), written through the
  // existing write functions (src/server/setupSteps.ts); the guest page re-renders after a save.
  if (req.method === "POST" && pathname === "/admin/beallitas") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const siteId = await tenantSiteId(session.tenantId);
    if (!siteId) return redirect(res, "/admin");
    const lang = (await getTenantContent(session.tenantId))?.lang ?? "hu";
    const r = await walkPost({ session: { tenantId: session.tenantId, tenantUserId: session.tenantUserId }, siteId, lang, form });
    if (r.html) return send(res, 200, adminFullscreenPage(T(lang, "Kosár"), r.html, lang));
    return r.rerender ? redirectRerendered(res, session.tenantId, r.redirect ?? "/admin/beallitas") : redirect(res, r.redirect ?? "/admin/beallitas");
  }
  // POST /admin/calendar-link — connect a portal calendar (owner never sees "iCal").
  if (req.method === "POST" && pathname === "/admin/calendar-link") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const siteId = await tenantSiteId(session.tenantId);
    // A `webcal://` link (Apple, Google, Vrbo) is the same feed over https — stored as such.
    const url = normaliseFeedUrl(form.get("url") ?? "");
    const unit = form.get("unit") ?? "";
    const back = `/admin?tab=modulok&m=booking&e=${encodeURIComponent(unit)}`;
    if (siteId && url && (await tenantHasModule(session.tenantId, "booking"))) {
      if (!(await unitBelongsToSite(siteId, unit))) return redirect(res, back);
      if (!/^https?:\/\//i.test(url)) {
        // Elek 2026-10-11 A12: answered inside the portal's own card, not at the top of the page.
        return redirect(
          res,
          `${back}&ph=${encodeURIComponent(form.get("provider") ?? "")}` +
            `&phiba=${encodeURIComponent("A link nem érvényes webcím. Másolja be újra, teljes egészében.")}`,
        );
      }
      // Sync immediately: the owner must see "14 foglalt napot látunk" right now —
      // that instant confirmation is what makes a non-technical owner believe it worked.
      const linkId = await addCalendarLink(unit, form.get("provider") ?? "Egyéb", url);
      await syncCalendarLink(linkId, unit, url);
    }
    return redirect(res, `${back}&saved=1`);
  }
  if (req.method === "POST" && pathname === "/admin/calendar-link/delete") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const siteId = await tenantSiteId(session.tenantId);
    // Elek 2026-10-11 A9: a refused delete (a foreign or unknown link) must not say "Mentve".
    const deleted = siteId ? await deleteCalendarLink(siteId, form.get("id") ?? "") : false;
    return redirect(
      res,
      `/admin?tab=modulok&m=booking&e=${encodeURIComponent(form.get("unit") ?? "")}${deleted ? "&saved=1" : ""}`,
    );
  }
  // POST /admin/units/save — create or rename a bookable unit.
  // Elek ÚJ-A1 (2026-10-12): a POST naming ANOTHER tenant's unit/booking wrote nothing but
  // came back "Mentve" (saved=1). A refused write says so, with the message units/delete
  // already gives (A9 did the same for calendar-link/delete).
  if (req.method === "POST" && pathname === "/admin/units/save") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const siteId = await tenantSiteId(session.tenantId);
    let newUnit: { id: string; state: "ar" | "ajanlat" | "nincs" | "rossz" } | null = null;
    if (siteId) {
      const id = form.get("id") ?? "";
      const name = form.get("name") ?? "";
      const capRaw = Number(form.get("capacity") ?? "");
      const cap = Number.isFinite(capRaw) && capRaw > 0 ? Math.round(capRaw) : null;
      if (id && (await unitBelongsToSite(siteId, id))) {
        await updateUnit(siteId, id, name, cap, form.get("description"));
      } else if (id) {
        const back = form.get("back") === "rooms" ? "rooms" : "booking";
        return redirect(res, `/admin?tab=modulok&m=${back}&hiba=${encodeURIComponent(UNIT_NOT_FOUND)}`);
      } else {
        const before = await getUnits(siteId);
        // ADR-0392: when the second unit is added to a lone unit that stands for the place
        // AND carries a name the owner gave it, only the owner knows what it is — the whole
        // house (it stays, and the new unit is the first room) or his first room (then the
        // whole house is created next to the two rooms). The default-named unit is the house.
        // Refused BEFORE anything is written, so a half-answered form leaves nothing behind.
        const lone = before.length === 1 ? before[0]! : null;
        const asks = !!lone && lone.representsWhole && lone.name !== DEFAULT_UNIT_NAME && !!name.trim();
        const first = form.get("first");
        if (asks && first !== "egesz" && first !== "szoba") {
          const back = form.get("back") === "rooms" ? "rooms" : "booking";
          const why = `Mondja meg, mi az eddigi „${lone!.name}”: az egész ház, vagy az első szobája.`;
          return redirect(res, `/admin?tab=modulok&m=${back}&hiba=${encodeURIComponent(why)}`);
        }
        const created = await createUnit(siteId, name, cap, form.get("description"));
        if (created && asks && first === "szoba") await settleFormerWhole(siteId, lone!.id, "szoba", "");
        // ADR-0392: the whole house exists, separate from the rooms, and is let as one.
        if (created) await settleHouse(siteId);
        // ADR-0257 (owner: „szobák nem kérnek árát"): a presentation room is asked no price —
        // the form shows no field, and a price sent anyway (an old form) is not stored.
        const presentation = before.some((u) => u.wholeOnly && u.isWholeProperty);
        // ADR-0208 ⑥.3 (approved plan price-on-request ②): with pricing on, the new-unit
        // row asks for the price or "nem adok meg árat". ⛔ It never refuses the save
        // (ADR-0193 ①) — a unit without either is created, and the flash says what
        // that means and offers both ways out.
        if (created && !presentation && (await tenantHasModule(session.tenantId, "pricing"))) {
          const amount = parseOfferAmount(form.get("price") ?? "", await siteCurrency(siteId));
          if (amount.value) {
            await setBasePrice(created, amount.value);
            newUnit = { id: created, state: "ar" };
          } else if (form.get("price_on_request") !== null) {
            await setUnitPriceOnRequest(created, true);
            newUnit = { id: created, state: "ajanlat" };
          } else {
            // A malformed amount is not silently dropped as "no price": the flash
            // names it, so the owner knows the figure they typed was not taken.
            newUnit = { id: created, state: amount.error ? "rossz" : "nincs" };
          }
        }
      }
    }
    // The owner comes back to the screen the row was on (rooms or booking) — the
    // flash about the price has to be where they are looking.
    const back = form.get("back") === "rooms" ? "rooms" : "booking";
    // `#nu-flash`: on a phone the flash sits ~600 px down, under the cookie bar and the
    // fixed bottom nav (measured) — without the anchor the owner lands on the page and
    // never sees what just happened to the unit they added.
    const flash = newUnit ? `&uj=${newUnit.state}&ue=${encodeURIComponent(newUnit.id)}#nu-flash` : "";
    // A new or renamed unit is a ROOM CARD on the page (and its own subpage) — the
    // snapshot has to be rebuilt or the owner adds apartments nobody can see.
    return redirectRerendered(res, session.tenantId, `/admin?tab=modulok&m=${back}&saved=1${flash}`);
  }
  if (req.method === "POST" && pathname === "/admin/units/delete") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const siteId = await tenantSiteId(session.tenantId);
    // The owner comes back to the screen the button was on (rooms editor or booking).
    const back = form.get("back") === "rooms" ? "rooms" : "booking";
    if (siteId) {
      const result = await deleteUnit(siteId, form.get("id") ?? "");
      if (!result.ok && result.reason) {
        return redirect(
          res,
          `/admin?tab=modulok&m=${back}&hiba=${encodeURIComponent(result.reason)}`,
        );
      }
    }
    return redirectRerendered(res, session.tenantId, `/admin?tab=modulok&m=${back}&saved=1`);
  }
  // POST /admin/units/whole — ADR-0392: the whole-house card above the rooms grid. Two
  // separate forms post here: `what=only` (the „Csak egyben adom ki" box; unchecked = a guest
  // books a room or the whole house) and `what=price` (the house's base price; empty = none,
  // the guest asks for a quote). Which unit is the house is never asked — settleHouse knows.
  if (req.method === "POST" && pathname === "/admin/units/whole") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const siteId = await tenantSiteId(session.tenantId);
    let saved = "";
    if (siteId) {
      if (form.get("what") === "price") {
        await settleHouse(siteId);
        const house = (await getUnits(siteId)).find((u) => u.representsWhole && u.isWholeProperty);
        const amount = parseOfferAmount(form.get("price") ?? "", await siteCurrency(siteId));
        if (!house) {
          return redirect(res, `/admin?tab=modulok&m=rooms&hiba=${encodeURIComponent(UNIT_NOT_FOUND)}`);
        }
        if (amount.error) {
          const why = "Az ár egy pozitív egész szám legyen (pl. 60 000).";
          return redirect(res, `/admin?tab=modulok&m=rooms&hiba=${encodeURIComponent(why)}#egesz-haz`);
        }
        await setBasePrice(house.id, amount.value ?? null);
        saved = amount.value ? "ar" : "nincsar";
      } else {
        await setHouseOnly(siteId, form.get("only") !== null);
        saved = form.get("only") !== null ? "csak" : "mindketto";
      }
    }
    // The flag changes what the guest's calendar blocks and what the room card says —
    // the snapshot is rebuilt like after any unit edit.
    return redirectRerendered(res, session.tenantId, `/admin?tab=modulok&m=rooms&saved=1&haz=${saved}#egesz-haz`);
  }
  // POST /admin/photos/order — reorder; photos[0] is the cover in every template.
  if (req.method === "POST" && pathname === "/admin/photos/order") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const to = form.get("to") ?? "";
    if (to === "up" || to === "down" || to === "cover") {
      await moveTenantPhoto(session.tenantId, form.get("url") ?? "", to);
    } else if (/^\d{1,3}$/.test(to)) {
      // ADR-0224 ⑥: drag-and-drop lands the picture on an absolute position.
      await moveTenantPhoto(session.tenantId, form.get("url") ?? "", Number(to));
    }
    return redirect(res, "/admin?tab=fotok&saved=1");
  }
  // POST /admin/hero-motion — ADR-0472 "Mozgó nyitókép" switch (plan: design-refs/tenant-admin/
  // terhatas-kapcsolo, variant A). Saved in place (fetch → JSON with the new state); without JS
  // the form posts and comes back to the Fotók tab.
  if (req.method === "POST" && pathname === "/admin/hero-motion") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const r = await setTenantHeroMotion(session.tenantId, form.get("on") === "1");
    if (String(req.headers["x-requested-with"] ?? "") === "fetch")
      return send(res, r.ok ? 200 : 400, JSON.stringify({ ok: r.ok, state: r.state }), MIME[".json"]);
    return redirect(res, "/admin?tab=fotok&saved=1");
  }
  // GET /admin/hero-motion — the card's poll while a new cover's map is being made ("készül").
  if (req.method === "GET" && pathname === "/admin/hero-motion") {
    const session = await currentTenant(req);
    if (!session) return send(res, 401, JSON.stringify({ ok: false }), MIME[".json"]);
    const state = await tenantHeroMotionState(session.tenantId);
    return send(res, 200, JSON.stringify({ ok: true, state }), MIME[".json"]);
  }
  // POST /admin/photos/caption — the photo's alt text (templates, lightbox, screen readers).
  if (req.method === "POST" && pathname === "/admin/photos/caption") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const r = await setTenantPhotoCaption(session.tenantId, form.get("url") ?? "", form.get("alt") ?? "");
    // ADR-0224 ⑥: the tab saves captions in place (fetch) — answer JSON, not a redirect.
    if (String(req.headers["x-requested-with"] ?? "") === "fetch")
      return send(res, r.ok ? 200 : 400, JSON.stringify({ ok: r.ok }), MIME[".json"]);
    return redirect(res, "/admin?tab=fotok&saved=1");
  }
  // POST /admin/photos/units — assign a photo to units (one shared library).
  if (req.method === "POST" && pathname === "/admin/photos/units") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    await setTenantPhotoUnits(session.tenantId, form.get("url") ?? "", form.getAll("unit"));
    return redirect(res, "/admin?tab=fotok&saved=1");
  }
  // POST /admin/units/content — a unit's own description + amenities (its subpage).
  if (req.method === "POST" && pathname === "/admin/units/content") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const siteId = await tenantSiteId(session.tenantId);
    const unit = form.get("id") ?? "";
    // ADR-0198: which tab the owner was on, so the round trip puts them back there
    // instead of dropping them on "Alapok" after every star-click.
    const tabRaw = form.get("fl") ?? "";
    const backTab = tabRaw === "kep" || tabRaw === "fel" ? tabRaw : "alap";
    let notice = "mentve";
    // This route was the ONE unit-scoped save with no module gate at all (found
    // 2026-08-26 while its neighbours — prices, booking — all checked): the link
    // was hidden without the rooms module, but a direct POST wrote anyway. Same
    // class as the ADR-0033 hole: the gate measured the VIEW, not the operation.
    if (
      siteId &&
      (await tenantHasModule(session.tenantId, "rooms")) &&
      (await unitBelongsToSite(siteId, unit))
    ) {
      const units = await ensureUnits(siteId);
      const u = units.find((x) => x.id === unit)!;
      // ADR-0198: the name and the capacity moved ONTO the room editor — until now a
      // room was edited on two separate forms ("Mit ad ki?" and the content card) and
      // the owner had to know which half lived where. A blank name would be a silent
      // wipe, so it falls back to the stored one; a blank capacity is a real value
      // ("nincs megadva"), so it clears.
      const postedName = (form.get("name") ?? "").trim();
      const capRaw = Number(form.get("capacity") ?? "");
      const capacity = form.has("capacity")
        ? Number.isFinite(capRaw) && capRaw > 0
          ? Math.round(capRaw)
          : null
        : u.capacity;
      await updateUnit(siteId, unit, postedName || u.name, capacity, form.get("description"));
      // AMENITY PICKER (plan F; owner decision: unit amenities need rooms AND
      // amenities). Module active → compose checked labels + free lines, with
      // scope enforced server-side (a forged property-only label is dropped).
      // Module inactive → the card shows the conversion panel and posts no
      // amenity fields; the stored list is left untouched, never cleared.
      if (await tenantHasModule(session.tenantId, "amenities")) {
        if (form.has("am") || form.has("amenities_other")) {
          await setUnitAmenities(
            siteId,
            unit,
            composeAmenities(form.getAll("am"), form.get("amenities_other") ?? "", "unit"),
          );
        } else if (form.has("amenities")) {
          // Legacy textarea shape — kept so an in-flight old form still saves.
          await setUnitAmenities(siteId, unit, (form.get("amenities") ?? "").split(/\r?\n/));
        }
      }
      // The photo picker lives on the room card now (owner, 2026-08-25), so the
      // same save carries the picture assignment. `photo` is absent when the
      // owner never opened the picker — then the assignment is left untouched;
      // an OPENED-but-empty picker posts the marker below and clears it.
      //
      // ADR-0198: the ★ (make it the cover) is a submit button of this SAME form, so
      // one round trip carries the text, the ticks and the intent.
      const makeCover = form.get("set_cover") ?? "";
      if (form.get("photos_touched")) {
        const before = await getTenantContent(session.tenantId);
        const photosBefore = (before?.photos ?? []) as never as { url: string; units?: string[] }[];
        const mineBefore = photosBefore.filter((p) => (p.units ?? []).includes(unit)).map((p) => p.url);
        const coverBefore = unitCoverPhoto(unit, (before?.photos ?? []) as never)?.url ?? "";
        const picked = form.getAll("photo");
        await setTenantUnitPhotos(session.tenantId, unit, picked);
        // ⛔ A levételt az ÁLLAPOT-KÜLÖNBSÉGBŐL olvassuk, nem egy külön „unassign"
        // szándék-mezőből: a tulaj a pipa levételével is levehet egy képet, és akkor
        // is jár neki a három tényállás egyike — különben a legfontosabb mondat
        // („a közös képtárban benne marad") pont a szokásos úton maradna el.
        const removed = mineBefore.filter((url) => !picked.includes(url));
        if (removed.length) {
          // The owner is owed the truth about what just happened to the cover: a
          // replacement stepped in, or the card lost its picture altogether.
          notice = !removed.includes(coverBefore) ? "le" : picked.length ? "lekov" : "lenincs";
        }
        if (makeCover) {
          const wasAssigned = picked.includes(makeCover);
          const r = await setTenantUnitCover(session.tenantId, unit, makeCover);
          if (r.ok) notice = wasAssigned ? "borito" : "boritoplus";
        }
      }
    }
    // The description and the amenities ride the room card; only the photo branch
    // re-rendered before, so a text-only save stayed invisible on the page.
    return redirectRerendered(
      res,
      session.tenantId,
      `/admin?tab=modulok&m=rooms&saved=1&e=${encodeURIComponent(unit)}` +
        `&fl=${backTab}&uz=${notice}#szoba-${encodeURIComponent(unit)}`,
    );
  }
  // ── ADR-0044/c prices: an owner prices a UNIT, so every route is unit-scoped ──
  // ADR-0378 — the Árak page's "Ellátás" table: one form, validated as a whole
  // (src/tenant/meals.ts); a refusal writes NOTHING and echoes the form back.
  if (req.method === "POST" && pathname === "/admin/prices/meals") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const siteId = await tenantSiteId(session.tenantId);
    if (!siteId || !(await tenantHasModule(session.tenantId, "pricing"))) return redirect(res, "/admin?tab=modulok");
    const all = (await ensureUnits(siteId)).map((u) => u.id);
    const echo = {
      base: form.get("base") ?? "",
      childAge: form.get("childAge") ?? "",
      plans: Object.fromEntries(
        MEAL_PLAN_IDS.map((id) => [
          id,
          {
            on: form.get(`on_${id}`) !== null,
            price: form.get(`price_${id}`) ?? "",
            per: form.get(`per_${id}`) ?? "person",
            child: form.get(`child_${id}`) ?? "",
            desc: (form.get(`desc_${id}`) ?? "").slice(0, 200),
          },
        ]),
      ),
      // Only this site's units count — a foreign id from a tampered form is dropped.
      unitsOn: form.getAll("unit").filter((u) => all.includes(u)),
      includes: (form.get("includes") ?? "").trim().slice(0, 200),
    };
    const parsed = parseMealsForm({ ...echo, allUnits: all });
    if (!parsed.setting) {
      const mf = Buffer.from(JSON.stringify({ form: echo, errors: parsed.errors })).toString("base64url");
      return redirect(res, `/admin?tab=modulok&m=pricing&mf=${mf}#ellatas`);
    }
    const pricingNow = (await getSiteModuleConfig(siteId, "pricing")).config;
    await setSiteModuleConfig(siteId, "pricing", { ...pricingNow, meals: parsed.setting }, session.tenantUserId);
    // "Mi van még benne az árban?" stays the booking module's key (the widget, the mails
    // and the generator read it there) — only its field moved to this screen.
    const bookingNow = (await getSiteModuleConfig(siteId, "booking")).config;
    if (String(bookingNow.priceIncludes ?? "") !== echo.includes) {
      await setSiteModuleConfig(siteId, "booking", { ...bookingNow, priceIncludes: echo.includes }, session.tenantUserId);
    }
    return redirectRerendered(res, session.tenantId, "/admin?tab=modulok&m=pricing&ms=1#ellatas");
  }
  if (req.method === "POST" && pathname === "/admin/prices/base") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const siteId = await tenantSiteId(session.tenantId);
    const unit = form.get("unit") ?? "";
    if (siteId && (await tenantHasModule(session.tenantId, "pricing"))) {
      if (!(await unitBelongsToSite(siteId, unit))) {
        return redirect(res, `/admin?tab=modulok&m=pricing&hiba=${encodeURIComponent(UNIT_NOT_FOUND)}`);
      }
      const cur = await siteCurrency(siteId);
      // ADR-0452: a currency with decimals keeps them (45,50 €); the forint keeps its old rule.
      const raw = minorDigits(cur) ? (parseOfferAmount(form.get("amount") ?? "", cur).value ?? 0) : Number(form.get("amount") ?? "");
      // Blank or zero clears the price: an owner must be able to take a number
      // back down, and an unset price renders nothing rather than a wrong figure.
      await setBasePrice(unit, Number.isFinite(raw) && raw > 0 ? (minorDigits(cur) ? raw : Math.round(raw)) : null);
    }
    // The price is a LINE on the room card and a row in the price table.
    return redirectRerendered(res, session.tenantId, "/admin?tab=modulok&m=pricing&saved=1");
  }
  if (req.method === "POST" && pathname === "/admin/prices/season") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const siteId = await tenantSiteId(session.tenantId);
    const unit = form.get("unit") ?? "";
    if (siteId && (await tenantHasModule(session.tenantId, "pricing"))) {
      if (!(await unitBelongsToSite(siteId, unit))) {
        return redirect(res, `/admin?tab=modulok&m=pricing&hiba=${encodeURIComponent(UNIT_NOT_FOUND)}`);
      }
      const result = await addSeasonPrice(
        unit,
        form.get("label") ?? "",
        (form.get("from") ?? "").trim(),
        (form.get("to") ?? "").trim(),
        await ownerAmount(siteId, form.get("amount") ?? "", false),
        // ADR-0049: optional per-season minimum stay; empty → the module default.
        form.get("min_nights") ? Number(form.get("min_nights")) : null,
      );
      if (!result.ok) {
        const q = result.errors.map((e) => `hiba=${encodeURIComponent(e)}`).join("&");
        return redirect(res, `/admin?tab=modulok&m=pricing&${q}`);
      }
    }
    return redirectRerendered(res, session.tenantId, "/admin?tab=modulok&m=pricing&saved=1");
  }
  // 0074 (approved plan season-year-price): a saved season can be CHANGED — name,
  // days, price, minimum. Before, the only way was delete + re-add. An error keeps the
  // edit open (`edit=`) and shows next to it, not at the top of a long page.
  if (req.method === "POST" && pathname === "/admin/prices/season/edit") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const siteId = await tenantSiteId(session.tenantId);
    const id = form.get("id") ?? "";
    if (siteId && (await tenantHasModule(session.tenantId, "pricing"))) {
      const min = (form.get("min_nights") ?? "").trim();
      const result = await updateSeasonPrice(siteId, id, {
        label: form.get("label") ?? "",
        from: form.get("from") ?? "",
        to: form.get("to") ?? "",
        amount: await ownerAmount(siteId, form.get("amount") ?? "", true),
        minNights: min ? Number(min) : null,
      });
      if (!result.ok && result.errors.length) {
        const q = result.errors.map((e) => `hiba=${encodeURIComponent(e)}`).join("&");
        return redirect(res, `/admin?tab=modulok&m=pricing&edit=${encodeURIComponent(id)}&${q}#s-${encodeURIComponent(id)}`);
      }
    }
    return redirectRerendered(
      res,
      session.tenantId,
      `/admin?tab=modulok&m=pricing&saved=1&sv=${encodeURIComponent(id)}#s-${encodeURIComponent(id)}`,
    );
  }
  // Where two seasons share days, the one higher on the list prices them — the owner
  // decides that order (2026-09-23), so it can be changed in place.
  if (req.method === "POST" && pathname === "/admin/prices/season/move") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const siteId = await tenantSiteId(session.tenantId);
    const id = form.get("id") ?? "";
    if (siteId && (await tenantHasModule(session.tenantId, "pricing"))) {
      await moveSeasonPrice(siteId, id, form.get("dir") === "up" ? -1 : 1);
    }
    return redirectRerendered(res, session.tenantId, `/admin?tab=modulok&m=pricing&saved=1#s-${encodeURIComponent(id)}`);
  }
  // One YEAR's price of a season (the year strip). `op=clear` removes it, and the
  // recurring price holds that year again. The redirect lands on the same card.
  if (req.method === "POST" && pathname === "/admin/prices/year") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const siteId = await tenantSiteId(session.tenantId);
    const season = form.get("season") ?? "";
    const year = Number(form.get("year") ?? "");
    const ev = `${encodeURIComponent(season)}-${Number.isFinite(year) ? year : 0}`;
    if (siteId && (await tenantHasModule(session.tenantId, "pricing"))) {
      const clear = form.get("op") === "clear";
      const result = await setSeasonYearPrice(siteId, season, {
        year,
        amount: clear ? "" : (form.get("amount") ?? ""),
        from: clear ? null : form.get("from"),
        to: clear ? null : form.get("to"),
      });
      if (!result.ok && result.errors.length) {
        const q = result.errors.map((e) => `hiba=${encodeURIComponent(e)}`).join("&");
        return redirect(res, `/admin?tab=modulok&m=pricing&ev=${ev}&${q}#ev-${ev}`);
      }
    }
    return redirectRerendered(res, session.tenantId, `/admin?tab=modulok&m=pricing&saved=1&ev=${ev}#ev-${ev}`);
  }
  // ADR-0208 ⑥.2 — "nem adok meg alapárat", per unit (approved plan price-on-request A).
  // Saved on toggle. The page lists the unit as "Egyedi ajánlat alapján" from now on,
  // so it is re-rendered. `back` lets the new-unit flash on the rooms/booking screen
  // record the same decision without sending the owner to another tab.
  if (req.method === "POST" && pathname === "/admin/prices/request") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const siteId = await tenantSiteId(session.tenantId);
    const unit = form.get("unit") ?? "";
    if (siteId && (await tenantHasModule(session.tenantId, "pricing"))) {
      if (!(await unitBelongsToSite(siteId, unit))) {
        return redirect(res, `/admin?tab=modulok&m=pricing&hiba=${encodeURIComponent(UNIT_NOT_FOUND)}`);
      }
      await setUnitPriceOnRequest(unit, form.get("on") !== null);
    }
    const back = form.get("back");
    const target =
      back === "rooms" || back === "booking"
        ? `/admin?tab=modulok&m=${back}&saved=1&uj=kimondva&ue=${encodeURIComponent(unit)}#nu-flash`
        : "/admin?tab=modulok&m=pricing&saved=1";
    return redirectRerendered(res, session.tenantId, target);
  }
  // ADR-0049 — "csak a felsorolt időszakokban adom ki", per unit. Off by default, so
  // an owner who never opens this screen keeps the all-year behaviour they had.
  if (req.method === "POST" && pathname === "/admin/units/seasonal") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const siteId = await tenantSiteId(session.tenantId);
    const unit = form.get("unit") ?? "";
    if (!siteId || !(await unitBelongsToSite(siteId, unit))) {
      return redirect(res, `/admin?tab=modulok&m=pricing&hiba=${encodeURIComponent(UNIT_NOT_FOUND)}`);
    }
    await setUnitSeasonalOnly(unit, form.get("seasonal_only") !== null);
    // The page shows which nights are free, so it has to be rebuilt.
    await rerenderTenantSnapshot(session.tenantId);
    return redirect(res, "/admin?tab=modulok&m=pricing&saved=1");
  }

  if (req.method === "POST" && pathname === "/admin/prices/delete") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const siteId = await tenantSiteId(session.tenantId);
    if (siteId) await deletePrice(siteId, form.get("id") ?? "");
    return redirectRerendered(res, session.tenantId, "/admin?tab=modulok&m=pricing&saved=1");
  }
  // POST /foglalas/<token>/ajanlat — the owner sends the price offer (booking-offer ⑤–⑧).
  // No login: the owner's single-use action token from the mail IS the authorization,
  // exactly like the one-tap verdict links it replaces on a quote request.
  const ownerOfferPost = req.method === "POST" && RE_OWNER_OFFER.exec(pathname);
  if (ownerOfferPost) {
    const token = ownerOfferPost[1]!;
    const form = await readFormBody(req);
    // ADR-0267 (approved plan booking-offer-scope, „A"): the price goes into the list only
    // when „Mentsem az árlistába is?" is ticked AND one of its two ways is chosen.
    const into = form.get("into") === "1";
    const input = {
      amount: form.get("amount") ?? "",
      into,
      save: into ? form.get("save") : "request",
      note: form.get("note"),
    };
    const r = await sendOffer(token, input, publicBaseUrl(req));
    if (r.outcome === "sent") {
      const v = await loadOfferView(token);
      return send(res, 200, ownerOfferSentPage(r, v.hostName ?? ""));
    }
    const v = await loadOfferView(token);
    return send(
      res,
      r.outcome === "unknown" ? 404 : r.outcome === "invalid" ? 400 : 200,
      ownerOfferPage(v, {
        errors: r.errors,
        amount: input.amount,
        into,
        save: input.save ?? "",
        note: input.note ?? "",
      }),
    );
  }

  // POST /ajanlat/<offer_token>/elfogadom | nem-kerem — the GUEST answers (⑪/⑫).
  const guestOfferPost = req.method === "POST" && RE_GUEST_OFFER.exec(pathname);
  if (guestOfferPost && guestOfferPost[2]) {
    const v = await respondToOffer(
      guestOfferPost[1]!,
      guestOfferPost[2] === "elfogadom" ? "accept" : "decline",
      publicBaseUrl(req),
    );
    return send(res, v.outcome === "unknown" ? 404 : 200, guestOfferResultPage(v));
  }

  // POST /admin/booking/offer-accept — ⑬ the owner records a phone/letter acceptance.
  if (req.method === "POST" && pathname === "/admin/booking/offer-accept") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const siteId = await tenantSiteId(session.tenantId);
    const token = form.get("token") ?? "";
    const owned = siteId
      ? await db
          .selectFrom("booking_request")
          .select("id")
          .where("action_token", "=", token)
          .where("site_id", "=", siteId)
          .executeTakeFirst()
      : null;
    if (owned) {
      const r = await recordOfferAcceptedByOwner(token, publicBaseUrl(req));
      if (r.outcome === "conflict") {
        return redirect(
          res,
          `/admin?tab=foglalasok&hiba=${encodeURIComponent("Ezek a napok időközben foglalttá váltak, ezért nem fogadható el.")}`,
        );
      }
    }
    return redirectRerendered(res, session.tenantId, "/admin?tab=foglalasok&saved=1");
  }

  // POST /foglalas/<token>/lemondom — the GUEST's cancel (approved plan, 2026-09-06).
  // No login: the single-use token from the confirmation mail IS the authorization.
  const guestCancel = req.method === "POST" && RE_GUEST_CANCEL.exec(pathname);
  if (guestCancel) {
    const form = await readFormBody(req);
    const r = await cancelRequest({
      token: guestCancel[1]!,
      by: "guest",
      note: form.get("uzenet"),
      publicBaseUrl: publicBaseUrl(req),
    });
    return send(res, r.outcome === "unknown" ? 404 : 200, guestCancelDonePage(r));
  }

  // POST /foglalas/<token>/elfogadom|elutasitom — the owner's verdict, from the confirm
  // page the mail link opens (Elek V-1, 2026-10-01: the GET only shows). No login: the
  // single-use token from the notification mail IS the authorization.
  const ownerDecide = req.method === "POST" && RE_OWNER_DECIDE.exec(pathname);
  if (ownerDecide) {
    const verdict = ownerDecide[2] === "elfogadom" ? "accepted" : "declined";
    const r = await decideRequest(ownerDecide[1]!, verdict, publicBaseUrl(req));
    // Booking-offer ②: a request with NO price is answered with an offer, not a verdict.
    if (r.outcome === "needs_offer") return redirect(res, `/foglalas/${ownerDecide[1]!}/ajanlat`);
    return send(res, r.outcome === "unknown" ? 404 : 200, bookingVerdictPage(r));
  }

  // POST /velemeny/<token>/kiteszem|nem-teszem-ki — the owner's review verdict, from the
  // confirm page the mail link opens (Elek V-1). Idempotent: owners double-tap.
  const ownerReview = req.method === "POST" && RE_OWNER_REVIEW.exec(pathname);
  if (ownerReview) {
    const verdict = ownerReview[2] === "kiteszem" ? "published" : "rejected";
    const r = await decideReview(ownerReview[1]!, verdict, publicBaseUrl(req));
    // A published verdict changes what the page shows, and the page is a STATIC
    // file — without this rebuild the owner taps "Kiteszem" and nothing appears.
    if (r.ok && r.outcome === "published" && r.tenantId) {
      await rerenderTenantSnapshot(r.tenantId);
    }
    return send(res, r.outcome === "unknown" ? 404 : 200, reviewVerdictPage(r));
  }

  // POST /admin/booking/decide — the same verdict as the e-mail links, from the admin,
  // plus the owner's word to the guest (approved plan ⑤: the note is quoted in the mail).
  if (req.method === "POST" && pathname === "/admin/booking/decide") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const siteId = await tenantSiteId(session.tenantId);
    const verdict = form.get("verdict") === "accepted" ? "accepted" : "declined";
    const token = form.get("token") ?? "";
    // Ownership: the token must belong to a request on THIS tenant's site.
    const owned = siteId
      ? await db
          .selectFrom("booking_request")
          .select("id")
          .where("action_token", "=", token)
          .where("site_id", "=", siteId)
          .executeTakeFirst()
      : null;
    if (!owned) return redirect(res, `/admin?tab=foglalasok&hiba=${encodeURIComponent(BOOKING_NOT_FOUND)}`);
    const r = await decideRequest(token, verdict, publicBaseUrl(req), form.get("uzenet"));
    // Booking-offer ②: a request with no price is answered with an offer, not a verdict.
    if (r.outcome === "needs_offer") return redirect(res, `/foglalas/${token}/ajanlat`);
    if (r.outcome === "conflict") {
      return redirect(
        res,
        `/admin?tab=foglalasok&hiba=${encodeURIComponent("Ezek a napok időközben foglalttá váltak, ezért nem fogadható el.")}`,
      );
    }
    // Elek FK-007: a verdict that confirmed one guest and auto-refused two others
    // used to end in "Mentve — az oldalad frissült." The ids (not names — this is
    // a URL) let the screen say WHO got what, from rows it already loads.
    if (r.id) {
      const auto = (r.autoDeclinedIds ?? []).slice(0, 8).join(",");
      return redirect(
        res,
        `/admin?tab=foglalasok&d=${encodeURIComponent(r.id)}&mit=${r.outcome === "accepted" ? "visszaigazolva" : "elutasitva"}` +
          (auto ? `&auto=${encodeURIComponent(auto)}` : ""),
      );
    }
    return redirect(res, "/admin?tab=foglalasok&saved=1");
  }

  // POST /admin/booking/cancel — the OWNER ends an accepted booking (approved plan ⑦:
  // from the calendar day panel or the history list; the guest is mailed, days freed).
  if (req.method === "POST" && pathname === "/admin/booking/cancel") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const siteId = await tenantSiteId(session.tenantId);
    const id = form.get("id") ?? "";
    // ⛔ MÉRVE (B8, 2026-09-14): the redirect dropped the calendar state, so cancelling
    // from the OPEN calendar snapped it shut and reset it to the current month and the
    // first unit. The form carries the view back (bookingViews › viewState); it is
    // whitelisted here character by character, so the field can never become an open
    // redirect or smuggle extra parameters.
    const view = form.get("nezet") ?? "";
    const back = /^[a-zA-Z0-9=&_%.-]{0,120}$/.test(view) ? view : "";
    const backQs = back ? `&${back}` : "";
    // uuid guard: a malformed id must 404 quietly, not throw a Postgres cast error.
    const owned =
      siteId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
        ? await db
            .selectFrom("booking_request")
            .select("id")
            .where("id", "=", id)
            .where("site_id", "=", siteId)
            .executeTakeFirst()
        : null;
    if (!owned) {
      return redirect(res, `/admin?tab=foglalasok&hiba=${encodeURIComponent(BOOKING_NOT_FOUND)}${backQs}`);
    }
    const r = await cancelRequest({
      id,
      by: "owner",
      note: form.get("uzenet"),
      publicBaseUrl: publicBaseUrl(req),
    });
    if (r.outcome === "cancelled") {
      return redirect(
        res,
        `/admin?tab=foglalasok&d=${encodeURIComponent(id)}&mit=lemondva${backQs}`,
      );
    }
    return redirect(res, `/admin?tab=foglalasok&saved=1${backQs}`);
  }

  // ADR-0046 — the admin-side door to the same verdict. Ownership is checked on the
  // ROW, not the token, because the admin lists rows by id.
  if (req.method === "POST" && pathname === "/admin/review/decide") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const siteId = await tenantSiteId(session.tenantId);
    const verdict = form.get("verdict") === "published" ? "published" : "rejected";
    const id = form.get("id") ?? "";
    const owned = siteId
      ? await db
          .selectFrom("site_review")
          .select(["action_token", "status"])
          .where("id", "=", id)
          .where("site_id", "=", siteId)
          .executeTakeFirst()
      : null;
    if (owned) {
      // Re-deciding an already-decided review is a legitimate action here (taking a
      // published one down), so the row is reset to pending first — decideReview is
      // deliberately idempotent and would otherwise report "already".
      await db
        .updateTable("site_review")
        .set({ status: "pending" })
        .where("id", "=", id)
        .where("site_id", "=", siteId!)
        .execute();
      await decideReview(owned.action_token, verdict, publicBaseUrl(req));
      // Both directions change the page: publishing adds words, withdrawing removes them.
      await rerenderTenantSnapshot(session.tenantId);
      // Name what the tap did on the screen it returns to (approved contract B).
      const done =
        verdict === "published" ? "published" : owned.status === "published" ? "withdrawn" : "rejected";
      return redirect(
        res,
        `/admin?tab=modulok&m=reviews&e=${encodeURIComponent(id)}&uz=${done}#velemenyek`,
      );
    }
    return redirect(res, "/admin?tab=modulok&m=reviews");
  }

  // ADR-0290 — the owner sets the accommodation's time zone (Fiók tab). Only a real IANA
  // name is stored; anything else (a hand-made POST, an empty filtered select) keeps
  // the stored zone and says so.
  if (req.method === "POST" && pathname === "/admin/timezone") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    const tz = form.get("time_zone") ?? "";
    if (!isValidTimeZone(tz)) return redirect(res, "/admin?tab=fiok&tzerr=1#idozona");
    await setTenantTimeZone(session.tenantId, tz);
    // The published page is a snapshot: which dated price and which program count as
    // "today" follow the accommodation's zone — re-render so the guest sees the new day.
    return redirectRerendered(res, session.tenantId, "/admin?tab=fiok&saved=1#idozona");
  }
  if (req.method === "POST" && pathname === "/admin/contact") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    await updateContactEmail(session.tenantUserId, form.get("contact_email") ?? "");
    return redirect(res, "/admin?saved=1");
  }
  // ADR-0110 — the tenant edits what its own imprint and privacy notice publish.
  // Every field may legitimately be blank (a private person has no registry number),
  // so nothing is rejected here; a MISSING statutory field is reported on the panel
  // and rendered loudly on the page, which is the honest handling of a gap.
  if (req.method === "POST" && pathname === "/admin/legal") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    // ORSZÁG-RÉTEG 3/7: the country's local items arrive as local_<id>; only the ids the
    // country's schema defines are kept (a Hungarian tenant posts none → untouched).
    const localDefs = (await loadTenantLegal(session.tenantId)).local.fields;
    const local = localDefs.length
      ? Object.fromEntries(localDefs.map((f) => [f.id, form.get(`local_${f.id}`)]))
      : undefined;
    // 3/10 (Elek HR): a country whose tax id carries an offline check digit (HR OIB, ISO 7064
    // MOD 11,10) refuses a mistyped one — the rest of the form is saved, the tax id keeps its
    // previous value, and the panel names the problem with the rejected digits back in the field.
    const legalNow = await loadTenantLegal(session.tenantId);
    const taxRaw = (form.get("tax_number") ?? "").trim();
    const taxProblem = taxRaw ? nationalTaxIdProblem(legalNow.local.taxIdCheck, taxRaw) : null;
    await saveTenantLegal(session.tenantId, {
      ...(local ? { local } : {}),
      legalName: form.get("legal_name"),
      address: form.get("address"),
      taxNumber: taxProblem ? legalNow.who.taxNumber : form.get("tax_number"),
      regNumber: form.get("reg_number"),
      ntakId: form.get("ntak_id"),
      email: form.get("email"),
      phone: form.get("phone"),
    });
    // The legal pages are static snapshots: without a re-render the owner would save
    // and see the old text — the very "silent no-op" this codebase keeps tripping on.
    await rerenderTenantSnapshot(session.tenantId);
    if (taxProblem) return redirect(res, `/admin?tab=fiok&taxerr=1&taxv=${encodeURIComponent(taxRaw.slice(0, 40))}#jogi-adatok`);
    return redirect(res, "/admin?tab=fiok&saved=1#jogi-adatok");
  }
  if (req.method === "POST" && pathname === "/admin/photos") {
    const session = await currentTenant(req);
    if (!session) return send(res, 401, JSON.stringify({ ok: false }), MIME[".json"]);
    try {
      const body = await readJsonBody(req, PHOTO_BODY_LIMIT);
      const all = Array.isArray(body.images) ? body.images : [];
      const images = all.slice(0, 12);
      // ⛔ ADR-0198: a refused file used to be a silent `continue` — the owner got
      // "ok: true" and a picture that never arrived. Every refusal now NAMES the file
      // and the reason, and travels back as an ERROR, not as part of a success.
      const errors: { file: string; reason: string }[] = [];
      const nameOf = (it: unknown, i: number): string =>
        String((it as Record<string, unknown>)?.name ?? "").slice(0, 120) || `${i + 1}. kép`;
      if (all.length > images.length) {
        errors.push({
          file: "",
          reason: `Egyszerre legfeljebb 12 képet tölthet fel; ${all.length - images.length} kimaradt.`,
        });
      }
      // The shared library holds 24 pictures (addTenantPhotos slices there). Without
      // this the overflow was dropped inside the writer with nothing said.
      const contentNow = await getTenantContent(session.tenantId);
      const libCount = contentNow?.usingOwnPhotos ? (contentNow.photos?.length ?? 0) : 0;
      let room = Math.max(0, 24 - libCount);
      // ADR-0198: uploading FROM a room assigns the picture to that room in the same
      // step — one shared library, marked where it belongs (ADR-0044 §11).
      const unitId = String(body.unit ?? "").trim();
      const siteIdForUnit = unitId ? await tenantSiteId(session.tenantId) : null;
      const unitOk = Boolean(
        unitId && siteIdForUnit && (await unitBelongsToSite(siteIdForUnit, unitId)),
      );
      const store = getAssetStore();
      const saved: { url: string; alt: string; units?: string[] }[] = [];
      for (const [i, it] of images.entries()) {
        const dataUrl = String((it as Record<string, unknown>)?.dataUrl ?? "");
        const alt = String((it as Record<string, unknown>)?.alt ?? session.displayName).slice(0, 160);
        const m = dataUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/);
        if (!m) {
          errors.push({ file: nameOf(it, i), reason: "nem kép (JPEG, PNG vagy WEBP kell)" });
          continue;
        }
        const buf = Buffer.from(m[2], "base64");
        // ⛔ The mock's stock illustrations (watermarked, public/assets/stock) are never a tenant
        // photo — not the downloaded file (md5), not a re-encoded copy or the clean original (dHash).
        if (isStockBytes(buf) || isStockDhash(await dHashFromBuffer(buf).catch(() => null))) {
          errors.push({ file: nameOf(it, i), reason: "ez a kép a bemutató illusztrációink egyike, nem az Ön fotója — kérjük, saját fotót töltsön fel" });
          continue;
        }
        if (buf.length > 6_000_000) {
          errors.push({
            file: nameOf(it, i),
            reason: `${(buf.length / 1_000_000).toFixed(1).replace(".", ",")} MB — a legnagyobb feltölthető méret 6 MB`,
          });
          continue;
        }
        if (room <= 0) {
          errors.push({ file: nameOf(it, i), reason: "a közös képtárba legfeljebb 24 kép fér" });
          continue;
        }
        // Rotated upright, capped at the hero's width, metadata (GPS) stripped —
        // src/tenant/photoUpload.ts; the browser has usually done it already.
        let norm: Awaited<ReturnType<typeof normalizeUpload>>;
        try {
          norm = await normalizeUpload(buf);
        } catch {
          errors.push({ file: nameOf(it, i), reason: "nem kép (JPEG, PNG vagy WEBP kell)" });
          continue;
        }
        const a = await store.save(session.tenantId, norm.ext, norm.data);
        room -= 1;
        saved.push({ url: a.url, alt, ...(unitOk ? { units: [unitId] } : {}) });
      }
      // Did this unit have a cover before? If not, the first uploaded picture becomes
      // it (through the fallback resolver) — and the screen says so. If it HAD one,
      // the upload must not silently change what the public page shows (ADR-0198 ②).
      const hadCover = unitOk
        ? Boolean(unitCoverPhoto(unitId, (contentNow?.photos ?? []) as never))
        : true;
      if (saved.length) await addTenantPhotos(session.tenantId, saved);
      return send(
        res,
        200,
        JSON.stringify({
          // `ok` keeps its old meaning — the request was handled — because the Fotók
          // tab's script branches on it; WHAT was refused travels in `errors`, and it
          // is the caller's job to show a refusal as a refusal (the room editor does).
          ok: true,
          count: saved.length,
          assigned: unitOk && saved.length > 0,
          becameCover: unitOk && !hadCover && saved.length > 0,
          errors,
        }),
        MIME[".json"],
      );
    } catch (err) {
      return send(res, 400, JSON.stringify({ ok: false, error: String((err as Error).message) }), MIME[".json"]);
    }
  }
  if (req.method === "POST" && pathname === "/admin/photos/delete") {
    const session = await currentTenant(req);
    if (!session) return redirect(res, "/login");
    const form = await readFormBody(req);
    // ADR-0224 ⑥: one form, one OR MANY urls (the selection mode's bulk delete).
    for (const url of form.getAll("url").filter(Boolean)) {
      await removeTenantPhoto(session.tenantId, url);
      await getAssetStore().remove(session.tenantId, url);
    }
    return redirect(res, "/admin?tab=fotok&saved=1");
  }

  // ── ADR-0080 ⑦ SMS-relay API: the Debian-box relay drains sms_outbox here. ──
  // The GSM modem NEVER moves to the prod VPS (owner decree 2026-08-29) — it is a
  // callable service on the dev box. Two-phase: pull marks 'sending' (a relay
  // crash re-queues after 10 min), ack settles sent/failed. Bearer-secret auth,
  // constant-time compare; no secret configured → the endpoints do not exist.
  // The logic lives in src/sms/relayQueue.ts (ADR-0332: the guard drives it in-process).
  if (req.method === "POST" && pathname === "/api/sms-relay/pull") {
    if (!smsRelayAuthorized(req)) return send(res, 404, "Not found");
    const { pullSms } = await import("../sms/relayQueue.js");
    return sendJson(res, 200, { messages: await pullSms() });
  }
  if (req.method === "POST" && pathname === "/api/sms-relay/ack") {
    if (!smsRelayAuthorized(req)) return send(res, 404, "Not found");
    const b = await readJsonBody(req);
    const results = (Array.isArray(b.results) ? b.results : []).map((r) => {
      const o = r as { id?: unknown; ok?: unknown; error?: unknown };
      return { id: String(o.id ?? ""), ok: o.ok === true, error: o.error ? String(o.error) : undefined };
    });
    const { ackSms } = await import("../sms/relayQueue.js");
    await ackSms(results);
    return sendJson(res, 200, { ok: true });
  }

  // ── ADR-0339 replies to our outreach: the Debian-box collector (gammu inbox + Zoho
  // mailbox, both read-only) posts candidates here; the server matches them to a lead
  // and drops every sender we never reached. Same bearer secret as the SMS relay —
  // the console has no bearer route, and the DB is shared, so the public host takes it.
  // ADR-0608: the dev box's Neo relay (scripts/domain-desk-relay.mts) asks which own-domain
  // threads have news for the colleague, and marks them handed. Same bearer as the reply collector.
  if (req.method === "POST" && pathname === "/api/domain-desk/pending") {
    if (!smsRelayAuthorized(req)) return send(res, 404, "Not found");
    const b = await readJsonBody(req, 64_000);
    const own = await import("../domains/ownDomain.js");
    const handed = (Array.isArray(b.handed) ? b.handed : []).map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x));
    if (handed.length) await own.markHanded(handed);
    const list = await own.pendingForColleague();
    return sendJson(res, 200, { ok: true, items: list.map((r) => ({ id: r.id, domain: r.domain, status: r.status, at: r.tenantEventAt })) });
  }
  if (req.method === "POST" && pathname === "/api/replies/ingest") {
    if (!smsRelayAuthorized(req)) return send(res, 404, "Not found");
    // The collector batches 40 replies (≤ 8 KB text + ≤ 2 KB ours each): 64 KB is too tight.
    const b = await readJsonBody(req, 1_000_000);
    const { ingestReplies, markAutoAnswered, repliesNeedingSuggestion, REPLY_RULE } = await import("../replies/store.js");
    const items = (Array.isArray(b.items) ? b.items : []) as Parameters<typeof ingestReplies>[0];
    const checked = (Array.isArray(b.checked) ? b.checked : []).filter((c): c is "sms" | "email" => c === "sms" || c === "email");
    const answered = (Array.isArray(b.answered) ? b.answered : []).map((a) => {
      const o = a as { key?: unknown; at?: unknown };
      return { key: String(o.key ?? ""), at: String(o.at ?? "") };
    });
    const r = await ingestReplies(items, checked);
    const auto = await markAutoAnswered(answered);
    // 11-30: the cold mailbox's permanent bounces — the letter never arrived; the same outreach goes to
    // the lead's corrected address, or the sent row says there is none (outreach/bounceResend.ts).
    const { applyBounces, senderBlockKind, BOUNCE_RULE } = await import("../outreach/bounceResend.js");
    const bounceIn = (Array.isArray(b.bounces) ? b.bounces : [])
      .map((x) => {
        const o = x as { address?: unknown; status?: unknown; at?: unknown; diagnostic?: unknown; messageId?: unknown };
        const at = new Date(String(o.at ?? ""));
        const status = String(o.status ?? "").slice(0, 16);
        const diagnostic = typeof o.diagnostic === "string" ? o.diagnostic.slice(0, 300) : null;
        // 11-30: the sender-block verdict is made HERE from the diagnostic (bounce.ts), not taken from the caller.
        const blockKind = senderBlockKind(status, diagnostic);
        // 2026-12-01: the returned original's Message-ID pairs the DSN with its own letter (coldMailLog.ts).
        const messageId = typeof o.messageId === "string" && /^<[^<>\s]+@[^<>\s]+>$/.test(o.messageId) ? o.messageId.slice(0, 300) : null;
        return { address: String(o.address ?? "").toLowerCase().slice(0, 320), status, at, diagnostic, senderBlock: blockKind !== null, blockKind, messageId };
      })
      .filter((x) => x.address.includes("@") && /^5\.\d{1,3}\.\d{1,3}$/.test(x.status) && !Number.isNaN(x.at.getTime()))
      .slice(0, 500);
    const bounces = bounceIn.length ? await applyBounces(bounceIn) : null;
    // ADR-0340: the once-a-minute collector call is also the clock of the dashboard
    // answers — scheduled ones leave when the window opens, queued SMS settle — and it
    // carries back the replies Poe still owes a suggestion for (his tickets).
    const { settleReplySends, replyConsoleUrl } = await import("../replies/answer.js");
    await settleReplySends();
    // ADR-0421: the same clock moves the partner sheet's manual sends (morning SMS, queued → sent).
    const { settlePartnerMessages } = await import("../console/partnerMessages.js");
    await settlePartnerMessages();
    // The ticket's link: this host knows its console only when CONSOLE_URL is set — else
    // the collector falls back to its own REPLIES_CONSOLE_URL.
    const needsSuggestion = (await repliesNeedingSuggestion()).map((n) => ({ ...n, url: config.consoleUrl ? replyConsoleUrl(n.id) : null }));
    // 0170 (brief 2026-12-01): a suggestion Poe has not written SUGGESTION_OVERDUE_MINUTES after its ticket
    // → one house alert per reply (the console already says „elakadt”). Never blocks the collector.
    try {
      const { alertOverdueSuggestions } = await import("../replies/store.js");
      const { alertHouse } = await import("../console/houseAlert.js");
      await alertOverdueSuggestions(alertHouse, (id) => (config.consoleUrl ? replyConsoleUrl(id) : null));
    } catch (e) {
      console.error("[replies] elakadt-javaslat riasztás elhasalt:", e);
    }
    // Plan orszag-szuro-forditas ⑫ (ADR-0412): the conversation parts Bábel still owes a translation for.
    const { repliesNeedingTranslation } = await import("../replies/translation.js");
    const needsTranslation = (await repliesNeedingTranslation()).map((n) => ({ ...n, url: config.consoleUrl ? replyConsoleUrl(n.id) : null }));
    // Owner 2026-11-28: the answers that actually went out, with Poe's suggestion beside each — Poe's
    // sample file. Only when something new went out since the collector's last `samplesMark`.
    const { sentReplySamples } = await import("../replies/store.js");
    const sentSamples = await sentReplySamples(typeof b.samplesMark === "string" ? b.samplesMark : null);
    // replyRule (0167): 2 = platform contacts are matched and every mailbox folder is welcome — the collector's look-back waits for it.
    // bounceRule: the collector re-reads / posts the sender blocks only to a server that tells them apart (bounceResend.ts BOUNCE_RULE).
    // ADR-0529: every country mailbox (current + earlier names) — the collector reads each of them.
    // Fresh rows: a mailbox the provisioning just wrote (another process) must reach the collector on this tick.
    const { replyMailboxes } = await import("../outreach/countryMailbox.js");
    await (await import("../country.js")).refreshCountries();
    return sendJson(res, 200, { accepted: r.accepted, dropped: r.dropped, answered: auto, needsSuggestion, needsTranslation, sentSamples, bounces, replyRule: REPLY_RULE, mailboxes: [...new Set([...replyMailboxes(), ...(await warmReplyBoxes())])].sort(), bounceRule: BOUNCE_RULE });
  }

  // ── 0171 (brief 2026-12-01): a photo the lead sent in its reply (an e-mail attachment). The collector posts
  // each one after the reply itself was accepted; it becomes the lead's own photo (provenance „owner”) and the
  // lead's plan re-renders with it (generator/ownerPlan.ts). Same bearer secret as the ingest.
  if (req.method === "POST" && pathname === "/api/replies/photos") {
    if (!smsRelayAuthorized(req)) return send(res, 404, "Not found");
    const b = await readJsonBody(req, 22_000_000);
    const key = typeof b.key === "string" ? b.key.slice(0, 500) : "";
    const data = typeof b.data === "string" ? Buffer.from(b.data, "base64") : Buffer.alloc(0);
    if (!key || !data.length) return sendJson(res, 400, { ok: false, reason: "key + data required" });
    const { addOwnerPhoto } = await import("../generator/ownerPlan.js");
    const r = await addOwnerPhoto({ replyKey: key, name: typeof b.name === "string" ? b.name.slice(0, 200) : null, data });
    return sendJson(res, 200, r);
  }

  // ── ADR-0282 MMS-relay API: the same Debian-box modem, the same bearer secret. ──
  // One message per pull (a send is ~90 s); a stale 'sending' becomes 'unknown',
  // never re-sent; the ack stamps the pair's mms_sent_at and starts its SMS half.
  if (req.method === "POST" && pathname === "/api/mms-relay/pull") {
    if (!smsRelayAuthorized(req)) return send(res, 404, "Not found");
    const { pullMms } = await import("../mms/relayQueue.js");
    return sendJson(res, 200, { messages: await pullMms() });
  }
  if (req.method === "POST" && pathname === "/api/mms-relay/ack") {
    if (!smsRelayAuthorized(req)) return send(res, 404, "Not found");
    const b = await readJsonBody(req);
    const results = (Array.isArray(b.results) ? b.results : []).map((r) => {
      const o = r as { id?: unknown; ok?: unknown; messageId?: unknown; error?: unknown; channel?: unknown; peerSeenBefore?: unknown; restricted?: unknown };
      return {
        id: String(o.id ?? ""),
        ok: o.ok === true,
        messageId: o.messageId ? String(o.messageId).slice(0, 200) : undefined,
        error: o.error ? String(o.error) : undefined,
        // ADR-0430: where the S10 sent it, and what it read before.
        channel: o.channel === "viber" || o.channel === "whatsapp" || o.channel === "mms" ? (o.channel as "mms" | "viber" | "whatsapp") : undefined,
        peerSeenBefore: o.peerSeenBefore ? String(o.peerSeenBefore).slice(0, 200) : undefined,
        restricted: o.restricted === true,
      };
    });
    const { ackMms } = await import("../mms/relayQueue.js");
    return sendJson(res, 200, { ok: true, sent: await ackMms(results) });
  }

  // ── ADR-0430 messenger watcher (Debian box, S10): which chats to re-read + the queued
  // messenger answers (GET-like POST), and the report of what it read / sent. Same bearer.
  if (req.method === "POST" && pathname === "/api/messenger/watch") {
    if (!smsRelayAuthorized(req)) return send(res, 404, "Not found");
    const { messengerWatchList } = await import("../mms/messenger.js");
    return sendJson(res, 200, await messengerWatchList());
  }
  if (req.method === "POST" && pathname === "/api/messenger/report") {
    if (!smsRelayAuthorized(req)) return send(res, 404, "Not found");
    const b = await readJsonBody(req, 200_000);
    const str = (v: unknown, n: number): string | undefined => (typeof v === "string" && v ? v.slice(0, n) : undefined);
    const chats = (Array.isArray(b.chats) ? b.chats : []).slice(0, 50).map((c) => {
      const o = c as Record<string, unknown>;
      const receipt = o.receipt === "sent" || o.receipt === "delivered" || o.receipt === "read" ? o.receipt : "";
      return {
        id: String(o.id ?? ""),
        ok: o.ok === true,
        receipt,
        lastSeen: str(o.lastSeen, 200),
        incoming: (Array.isArray(o.incoming) ? o.incoming : []).slice(0, 30).map((t) => String(t).slice(0, 8000)),
        restricted: o.restricted === true,
        error: str(o.error, 500),
      } as const;
    });
    const answers = (Array.isArray(b.answers) ? b.answers : []).slice(0, 50).map((a) => {
      const o = a as Record<string, unknown>;
      return { id: String(o.id ?? ""), ok: o.ok === true, restricted: o.restricted === true, error: str(o.error, 500) };
    });
    // The phone's presence reads (no message sent): the approval page groups by them.
    const presence = (Array.isArray(b.presence) ? b.presence : []).slice(0, 50).map((x) => {
      const o = x as Record<string, unknown>;
      return {
        phone: String(o.phone ?? ""),
        ok: o.ok === true,
        whatsapp: str(o.whatsapp, 10),
        viber: str(o.viber, 10),
        viberSeen: str(o.viberSeen, 200),
        viberAgeDays: Number.isInteger(o.viberAgeDays) ? (o.viberAgeDays as number) : null,
      };
    });
    const { applyMessengerWatch, applyPresence } = await import("../mms/messenger.js");
    const stored = await applyPresence(presence);
    return sendJson(res, 200, { ok: true, presence: stored, ...(await applyMessengerWatch(chats, answers)) });
  }

  if (req.method === "POST" && pathname === "/api/mock-request") {
    try {
      const b = await readJsonBody(req);
      const businessName = String(b.business ?? "").trim();
      const contact = String(b.contact ?? "").trim();
      if (!businessName || !contact) {
        return send(res, 400, JSON.stringify({ ok: false, error: "missing_fields" }), MIME[".json"]);
      }
      const num = (v: unknown): number | null => {
        const n = typeof v === "number" ? v : parseFloat(String(v));
        return Number.isFinite(n) ? n : null;
      };
      const { token } = await createMockRequest({
        businessName,
        contact,
        town: b.town ? String(b.town).trim() : undefined,
        businessType: b.type ? String(b.type).trim() : undefined,
        mapsLink: b.maps_link ? String(b.maps_link).trim() : undefined,
        lat: num(b.lat),
        lon: num(b.lon),
      });
      return send(res, 200, JSON.stringify({ ok: true, token }), MIME[".json"]);
    } catch (err) {
      return send(res, 400, JSON.stringify({ ok: false, error: String((err as Error).message) }), MIME[".json"]);
    }
  }

  if (req.method === "GET") {
    const m = RE_MOCK_PREVIEW.exec(pathname);
    if (m) return servePreview(res, m[1]);

    const site = RE_PREVIEW_SITE.exec(pathname);
    if (site) return servePreviewSite(res, site[1]);

    // Tenant-uploaded assets: /uploads/<tenantUuid>/<file>
    if (pathname.startsWith("/uploads/")) return serveUpload(res, pathname);

    // GET /naptar/<token>.ics — our outgoing calendar for one unit. Public by
    // design (a portal fetches it unauthenticated), but the token is opaque and
    // the feed carries only busy dates — no guest name, no contact, nothing personal.
    const feedMatch = RE_EXPORT_FEED.exec(pathname);
    if (feedMatch) return serveExportFeed(res, feedMatch[1]!, feedMatch[2] ?? null, null);

    // GET /foglalas/<token>/elfogadom|elutasitom — the owner's verdict link straight
    // from the notification e-mail, with no login. ⛔ GET only CONFIRMS (Elek V-1,
    // measured live 2026-10-01): mail-link scanners open every link without a click, and
    // this GET used to confirm or refuse a guest's booking. The POST above decides.
    const decideMatch = RE_OWNER_DECIDE.exec(pathname);
    if (decideMatch) {
      const verdict = decideMatch[2] === "elfogadom" ? "accepted" : "declined";
      const v = await peekDecision(decideMatch[1]!, verdict);
      // Booking-offer ②: an old mail's accept on a request with NO price does not
      // confirm — it opens the offer page, where the price is set first.
      if (v.outcome === "needs_offer") return redirect(res, `/foglalas/${decideMatch[1]!}/ajanlat`);
      return send(res, v.outcome === "unknown" ? 404 : 200, bookingDecideConfirmPage(v, decideMatch[1]!, verdict));
    }

    // GET /foglalas/<token>/ajanlat — the owner's offer page (booking-offer ④).
    const ownerOfferGet = RE_OWNER_OFFER.exec(pathname);
    if (ownerOfferGet) {
      const v = await loadOfferView(ownerOfferGet[1]!);
      return send(res, v.outcome === "unknown" ? 404 : 200, ownerOfferPage(v));
    }

    // GET /ajanlat/<offer_token> — the guest's offer page (⑪): SHOWS, never decides —
    // mail clients prefetch links.
    const guestOfferGet = RE_GUEST_OFFER.exec(pathname);
    if (guestOfferGet && !guestOfferGet[2]) {
      const v = await peekGuestOffer(guestOfferGet[1]!);
      return send(res, v.outcome === "unknown" ? 404 : 200, guestOfferPage(v, guestOfferGet[1]!));
    }

    // GET /foglalas/<token>/lemondom — the guest's cancel link from the confirmation
    // mail (approved plan C, 2026-09-06). GET only CONFIRMS: prefetching clients must
    // never cancel a stay; the actual cancel is the POST below.
    const cancelMatch = RE_GUEST_CANCEL.exec(pathname);
    if (cancelMatch) {
      const v = await peekCancelView(cancelMatch[1]!);
      return send(
        res,
        v.outcome === "unknown" ? 404 : 200,
        guestCancelConfirmPage(v, cancelMatch[1]!),
      );
    }

    // GET /velemeny/<token>/kiteszem|nem-teszem-ki — the owner's verdict link on a
    // review, straight from the e-mail with no login (ADR-0046). ⛔ GET only CONFIRMS
    // (Elek V-1): a scanner's visit used to publish the review. The POST above decides.
    const revMatch = RE_OWNER_REVIEW.exec(pathname);
    if (revMatch) {
      const verdict = revMatch[2] === "kiteszem" ? "published" : "rejected";
      const v = await peekReviewDecision(revMatch[1]!, verdict);
      return send(res, v.outcome === "unknown" ? 404 : 200, reviewDecideConfirmPage(v, revMatch[1]!, verdict));
    }

    // ADR-0067: /login lives on the platform host with NO tenant context, so the
    // language arrives as a hint on the link the owner clicked on their own site
    // (ownerLogin.ts). Unknown/unsupported → Hungarian.
    // 3/10 (Elek HR: /login?l=hr all Hungarian): `?l=` is the short hint the legal pages and the
    // lead's links use (legalViews.ts) — the login reads it too; `?lang=` keeps precedence.
    // HR dev-próba 2026-11-23 (Elek, kezdő): the mock's „Prijava u administraciju” and every other link
    // without the hint landed a Croatian owner on a Hungarian login and password-reset page. No hint → the
    // browser's Accept-Language, but only a language a country row speaks and the UI has (a Hungarian or an
    // unknown browser keeps the Hungarian page exactly as before).
    const loginHint = (url.searchParams.get("lang") ?? url.searchParams.get("l") ?? "") || browserCountryLang(req);
    const loginLang = await prepareRenderLang(uiLangs().includes(loginHint) ? loginHint : DEFAULT_LANG);
    if (pathname === "/login") {
      return send(
        res,
        200,
        // The installed citoviso.com app must stay in its window across the login (src/ui/pwa.ts).
        withPwaHead(loginPage(undefined, consoleLoginUrl(req), loginLang, safeAdminNext(url.searchParams.get("next")), (url.searchParams.get("u") ?? "").trim().slice(0, 60), url.searchParams.get("proba") === "1"), "public"),
      );
    }
    // Elek T-3: "Elfelejtett jelszó?" — the self-service request form.
    if (pathname === "/login/help") {
      return send(res, 200, forgotPasswordPage(loginLang));
    }
    // Elek T-3: the one-time password link. ⛔ The GET only LOOKS (mail scanners
    // open links): a valid link shows the form; only its POST spends the token.
    // ADR-0593: the first-login screen (the ticket the temporary-password login minted).
    const firstLoginGetM = /^\/login\/elso\/([A-Za-z0-9_.-]{20,200})$/.exec(pathname);
    if (firstLoginGetM) {
      const { firstLoginGet } = await import("../trial/firstLogin.js");
      const out = await firstLoginGet(firstLoginGetM[1]!, loginLang);
      if (out.kind === "page") return send(res, out.status, out.html);
      return redirect(res, "/login");
    }
    const pwLinkGet = /^\/login\/jelszo\/([A-Za-z0-9_-]{20,100})$/.exec(pathname);
    if (pwLinkGet) {
      const v = await peekPasswordToken(pwLinkGet[1]!);
      if (!v.ok) {
        console.warn(passwordLinkDeadLogLine("GET", v.reason));
        return send(res, 410, passwordLinkDeadPage(loginLang));
      }
      return send(res, 200, setPasswordPage({ token: pwLinkGet[1]!, username: v.username, siteName: v.siteName }, loginLang));
    }
    // GDPR Art. 13/14 notice. /adatvedelem is the canonical Hungarian path the
    // footers link to; /privacy stays a live alias because outreach mails have
    // already gone out carrying it (it was the only legal route that existed).
    // ORSZÁG-RÉTEG 3/7: `?c=<CC>` = the legal page in that country's pack (404 while incomplete).
    if (/^\/(adatvedelem|privacy|impresszum|aszf|elallas|adatfeldolgozas)$/.test(pathname)) {
      const q = new URL(req.url ?? "/", "http://x").searchParams;
      if (q.get("c") || q.get("l")) {
        const own = await serveOwnLegalPage(pathname, q);
        if (own) return send(res, own.status, own.html);
      }
    }
    if (pathname === "/adatvedelem" || pathname === "/privacy") {
      return send(res, 200, privacyPage(config.outreachSender));
    }
    // Legal document layer (ADR-0056).
    if (pathname === "/impresszum") return send(res, 200, impresszumPage());
    if (pathname === "/aszf") return send(res, 200, aszfPage());
    // ADR-0560: the guest-guarantee terms (HU, or `?c=<CC>` in that country's pack) — 404 where none is offered.
    if (pathname === "/garancia") {
      const own = await serveOwnLegalPage(pathname, new URL(req.url ?? "/", "http://x").searchParams);
      if (own) return send(res, own.status, own.html);
    }
    if (pathname === "/elallas") return send(res, 200, elallasPage());
    if (pathname === "/adatfeldolgozas") return send(res, 200, adatfeldolgozasPage());
    // ADR-0089 — "így nézne ki az oldalamon": the tenant's OWN page rendered with
    // the module set in `on=`. Session-gated and ⛔ writes nothing (no entitlement,
    // no snapshot) — see renderTenantModulePreview. The view state (focus/only)
    // rides the URL HASH, so every shop-card thumbnail reuses ONE cached document
    // instead of forcing a full render each.
    if (pathname === "/admin/modules/preview") {
      const session = await currentTenant(req);
      if (!session) return redirect(res, "/login");
      const lang = await prepareRenderLang(await langForTenant(session.tenantId));
      const shown = parsePreviewSet(url.searchParams.get("on"));
      const mv = await getTenantModules(session.tenantId);
      const owned = new Set(
        mv.modules.filter((m) => m.active && !m.supersededBy).map((m) => m.id),
      );
      const html = await renderTenantModulePreview(session.tenantId, shown);
      if (!html) return send(res, 404, T(lang, "Nincs megjeleníthető honlap."), "text/plain");
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, max-age=60",
      });
      res.end(decoratePreview(html, { owned, shown, lang }));
      return;
    }
    // ADR-0094 ② (approved plan B — contract: design-refs/console/domain-settlement):
    // the interposed settlement page. Only reachable with a RUNNING domain
    // commitment; without one the modules tab's own cancel box is the way.
    // ADR-0380 — the guided booking setup page (approved plan foglalas-kerdezz-felelek).
    if (pathname === "/admin/booking-setup") {
      const ctx = await bookingSetupCtx(req, false);
      if (!ctx) return redirect(res, (await currentTenant(req)) ? "/admin?tab=modulok" : "/login");
      const content = await getTenantContent(ctx.session.tenantId);
      const roomsOn = await tenantRendersModule(ctx.session.tenantId, "rooms");
      send(
        res,
        200,
        adminDashboard(ctx.session, content, {
          tab: "modulok",
          moduleSettingsHtml: bookingSetupPage({
            lang: ctx.lang,
            state: await loadBookingSetup(ctx.siteId, ctx.accountEmail, ctx.lang),
            links: {
              rooms: roomsOn ? "/admin?tab=modulok&m=rooms" : "/admin?tab=modulok&m=booking",
              pricing: "/admin?tab=modulok&m=pricing",
              booking: "/admin?tab=modulok&m=booking#halado",
            },
            backUrl: "/admin?tab=modulok&m=booking",
            today: await todayForSite(ctx.siteId),
            taxModel: (await countryOfSite(ctx.siteId))?.touristTaxModel === "none" ? "none" : "hu",
            trialMeals: await (async () => {
              // Elek 10-13 T-4: the trial booking offers the meal plans and the child count
              // the guest's form offers (the same predicates: offeredPlans / asksChildren).
              if (!(await tenantRendersModule(ctx.session.tenantId, "pricing"))) return null;
              const m = readMeals((await getSiteModuleConfig(ctx.siteId, "pricing")).config.meals);
              if (!m) return null;
              const plans = offeredPlans(m);
              return {
                plans: plans.map((id) => ({ id, name: mealPlanLabel(ctx.lang, id) })),
                base: m.base,
                askKids: asksChildren(m),
                childAge: m.childAge,
                off: m.off,
              };
            })(),
          }),
          modules: await getTenantModules(ctx.session.tenantId),
          supportEmail: config.supportEmail,
          unreadMessages: await countUnreadMessages(ctx.session.tenantId),
          subSummary: await getSubscriptionSummary(ctx.session.tenantId),
        }),
      );
      return;
    }
    // ADR-0429 — the setup walk (full screen). Approved plan: design-refs/tenant-admin/modul-statusz.
    if (pathname === "/admin/beallitas") {
      const session = await currentTenant(req);
      if (!session) return redirect(res, `/login?next=${encodeURIComponent("/admin/beallitas")}`);
      const siteId = await tenantSiteId(session.tenantId);
      if (!siteId) return redirect(res, "/admin");
      const content = await getTenantContent(session.tenantId);
      const lang = content?.lang ?? "hu";
      const site = await db.selectFrom("site").select(["slug", "custom_domain"]).where("id", "=", siteId).executeTakeFirst();
      const siteUrl = site ? tenantSiteUrl(config.publicSiteUrl, site.slug, site.custom_domain) : null;
      const sParam = url.searchParams.get("s");
      const scr = await walkScreen({
        session: { tenantId: session.tenantId, tenantUserId: session.tenantUserId },
        siteId,
        lang,
        requested: url.searchParams.get("t"),
        stepIndex: sParam !== null && /^\d+$/.test(sParam) ? Number(sParam) : null,
        siteName: content?.name ?? session.displayName,
        host: siteUrl ? new URL(siteUrl).host : "",
        siteUrl,
      });
      await markWalkSeen(siteId);
      const ok = url.searchParams.get("ok");
      const notice =
        ok === "paid" ? T(lang, "Megrendelve és kifizetve — folytatjuk ott, ahol abbahagyta.") : ok && /^\d+$/.test(ok) ? T(lang, "{n} fotó feltöltve.", { n: Number(ok) }) : ok;
      send(
        res,
        200,
        adminFullscreenPage(
          T(lang, "Beállítás"),
          setupWizardPage({ lang, items: scr.items, step: scr.step, error: url.searchParams.get("e"), notice, preview: scr.preview, guestLine: scr.guestLine }),
          lang,
        ),
      );
      return;
    }
    if (pathname === "/admin/subscription/settlement") {
      const session = await currentTenant(req);
      if (!session) return redirect(res, "/login");
      const quote = await settlementQuote(session.tenantId);
      if (!quote) return redirect(res, "/admin?tab=modulok");
      const open = await openSettlement(session.tenantId);
      const content = await getTenantContent(session.tenantId);
      const view: DomainSettlementView = {
        domainName: quote.domainName,
        monthsTotal: quote.commitment.months,
        monthsElapsed: Math.max(0, quote.commitment.months - quote.commitment.remainingMonths),
        monthsRemaining: quote.commitment.remainingMonths,
        penaltyBase: quote.penaltyBase,
        penaltyTotal: quote.penaltyTotal,
        buyoutPrice: quote.buyoutPrice,
        currency: quote.currency,
        accessEndDate: quote.accessEndDate,
        // The done screen renders the RECORDED order (DB truth), never a query flag.
        done: open ? { takeDomain: open.takeDomain, total: open.total } : null,
        error: url.searchParams.get("err"),
      };
      send(
        res,
        200,
        adminDashboard(session, content, {
          tab: "modulok",
          moduleSettingsHtml: domainSettlementSection(view, content?.lang ?? "hu"),
          modules: await getTenantModules(session.tenantId),
          supportEmail: config.supportEmail,
          unreadMessages: await countUnreadMessages(session.tenantId),
          subSummary: await getSubscriptionSummary(session.tenantId),
        }),
      );
      return;
    }
    if (pathname === "/admin")
      return serveAdmin(
        req,
        res,
        url.searchParams.get("saved") === "1",
        url.searchParams.get("tab") ?? undefined,
        url.searchParams.get("m"),
        url.searchParams.get("ho"),
        url.searchParams.getAll("hiba"),
        url.searchParams.get("e"),
        url.searchParams.get("topic"),
        url.searchParams.get("q"),
        url.searchParams.get("fl"),
        url.searchParams.get("uz"),
      );
    // ADR-0045 §J.26: KB screenshots live in the repo — served session-gated and
    // path-fenced to kb/entries/<id>/assets/ (kbAssetPath refuses escapes).
    const kbAsset = /^\/admin\/kb\/([a-z0-9-]+)\/(assets\/[A-Za-z0-9_./-]+\.(?:png|jpe?g|webp))$/.exec(
      pathname,
    );
    if (kbAsset) {
      if (!(await currentTenant(req))) return redirect(res, "/login");
      // ADR-0045/e two-tier model (owner decree): the tenant surface serves ONLY
      // tenant-audience material. Without this fence a logged-in tenant could
      // fetch an internal (operator) guide screenshot by guessing the URL.
      const entry = loadKbEntries().find((e) => e.id === kbAsset[1]);
      if (!entry || entry.audience !== "tenant")
        return send(res, 404, "Nincs ilyen kép.", "text/plain");
      const abs = kbAssetPath(kbAsset[1]!, kbAsset[2]!);
      if (!abs) return send(res, 404, "Nincs ilyen kép.", "text/plain");
      try {
        const buf = await readFile(abs);
        res.writeHead(200, {
          "Content-Type": abs.endsWith(".png")
            ? "image/png"
            : abs.endsWith(".webp")
              ? "image/webp"
              : "image/jpeg",
          "Cache-Control": "private, max-age=3600",
        });
        res.end(buf);
      } catch {
        send(res, 404, "Nincs ilyen kép.", "text/plain");
      }
      return;
    }
    if (pathname === "/logout") {
      clearSession(res);
      return redirect(res, "/");
    }
    // Homepage: rendered (not raw static) so its price binds to the live pricing.
    if (pathname === "/" || pathname === "/index.html") {
      return serveHomepage(req, res, url);
    }
    return serveStatic(res, pathname, typeof req.headers.range === "string" ? req.headers.range : undefined);
  }

  send(res, 405, "Method Not Allowed", "text/plain");
}

// Exported so scripts/ui-shot.mts can boot this server on an ephemeral port
// (PUBLIC_PORT=0) and read the assigned port back for screenshotting.
export const server = http.createServer((req, res) => {
  // ADR-0290: each request gets its own accommodation-zone context (views read it).
  runWithViewZone(() => handle(req, res)).catch((err) => {
    console.error("[public] handler error:", err);
    if (!res.headersSent) send(res, 500, "Internal Server Error", "text/plain");
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Citoviso publikus szerver → http://0.0.0.0:${PORT} (public/ + /api/mock-request)`);
});

// ADR-0036 boot-time self-heal: a deploy+restart applies Bábel's committed seed to every known
// language pack (ADR-0412: nothing is translated by API; a gap stays Hungarian until his
// session fills it). Fire-and-forget — boot must not block on it.
// Skipped under CIT_SHOT=1: a screenshot run must never trigger DB writes.
if (process.env.CIT_SHOT !== "1") {
  void (async () => {
    const { ensureAllLanguagePacks, packCoverage } = await import("../i18n/packs.js");
    // I18N_BOOT_TOPUP=0 (dev): measure coverage only — no API call at boot (2026-10-07).
    if (!config.i18nBootTopup) console.log("[i18n] boot-fordítás KIKAPCSOLVA (I18N_BOOT_TOPUP=0) — csak mérés");
    const rows = config.i18nBootTopup
      ? await ensureAllLanguagePacks()
      : await packCoverage();
    for (const r of rows) {
      const kb = r.kb ? ` · KB ${r.kb.total - r.kb.missing}/${r.kb.total}` : "";
      console.log(
        `[i18n] csomag ${r.lang}: ${r.total - r.missing}/${r.total}${kb}${r.ok ? "" : " ⛔ HIÁNYOS"}`,
      );
    }
    if (!rows.length) console.log("[i18n] nincs nem-magyar nyelvterület — csomag-ellenőrzés kész");
  })().catch((e) => console.error(`[i18n] boot-ellenőrzés hiba: ${(e as Error).message}`));
}

/**
 * ADR-0452 (0138 tizedes szobaár): an owner-typed season price in the site's currency. A
 * currency with decimals takes them ("45,50"); the forint keeps the exact old reading (the
 * season form: Number(); the edit form: group dots and spaces dropped first). NaN = invalid,
 * which the price functions refuse with their own sentence.
 */
async function ownerAmount(siteId: string | null, raw: string, stripGroups: boolean): Promise<number> {
  const cur = siteId ? await siteCurrency(siteId) : null;
  if (cur && minorDigits(cur)) return parseOfferAmount(raw, cur).value ?? Number.NaN;
  return Number(stripGroups ? String(raw).replace(/[\s.\u00a0]/g, "") : raw);
}

/** ADR-0608: the „connect my existing domain” entry's refusal, in the tenant's language. */
function ownStartError(code: string | null, lang: string): string | null {
  if (!code) return null;
  if (code.startsWith("invalid:")) return T(lang, code.slice("invalid:".length));
  switch (code) {
    case "not_registered":
      return T(lang, "Ez a név még senkié — ezt nem tudjuk átkötni. Fent megveheti saját címként.");
    case "open_exists":
      return T(lang, "Már fut egy átkötés.");
    default:
      return T(lang, "Most nem tudtuk ellenőrizni — próbálja újra.");
  }
}
