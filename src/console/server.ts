// Operator console — the web layer (ADR-0003: built-in node:http, no framework).
// A tiny hand-rolled router over the console data/views + the generator service.
// Long-running: it does NOT close the shared pool. Post/Redirect/Get for mutations.

import { TENANT_LOGIN_URL } from "../server/ownerLogin.js";
import { getLeadStock, outreachInPeriod, parseStockFilter } from "./leadStock.js";
import { isStockPreset, type StockPreset } from "./leadStockViews.js";
import { requireExplicitPick, resolveTemplatePicks } from "../generator/templatePicks.js";
import { couponConfigErrors, couponFromForm, getCouponConfig, liveTenantCoupons, setCouponConfig } from "../payment/couponConfig.js";
import { crossOriginRefusal } from "../server/originGuard.js";
import {
  freeTrialConfigErrors,
  freeTrialFromForm,
  getFreeTrialConfig,
  runningFreeTrials,
  setFreeTrialConfig,
  trialDaysOnOffer,
} from "../trial/config.js";
import { startTrial } from "../trial/start.js";
import { askQuestion } from "../replies/pageQuestion.js";
import { clientIp } from "../server/clientIp.js";
import { sweepDetector } from "../analytics/sweepVisitor.js";
import { configuredTrialPackage, tenantTrialPackage, trialModuleLabel } from "../trial/package.js";
import { liveTrialOffer } from "../trial/offer.js";
import { trialDaysLeft } from "../trial/notices.js";
import { addIsoDays } from "../text/zoneTime.js";
import { budapestIsoDay } from "../text/budapestTime.js";
import { setTenantTimeZone } from "../tenant/timeZone.js";
import { isValidTimeZone } from "../text/zoneTime.js";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { DEPTH_DIR, DEPTH_ROUTE } from "../media/depthMap.js";
import { randomUUID } from "node:crypto";
import http from "node:http";
import { isPickableTemplate, TEMPLATES } from "../engine/templates.js";
import type { GenerateOpts, GenStageKey } from "../generator/generateEngine.js";
import { POE_BY, validateCuratorCopy, type CuratorCopy } from "../generator/copyCurator.js";
import { buildSourcePack, fieldVisibility, storedQuoteCorpus } from "./sourcePack.js";
import {
  decidedByOf,
  getLeadActivity,
  leadOfArtifact,
  logArtifactActivity,
  logLeadActivity,
  logProspectActivity,
  operatorActor,
  type Actor,
} from "./leadActivity.js";
import { enqueueWork, isLive, latestJobFor, liveRecopyArtifacts } from "../worker/queue.js";
import { capReachedMessage, mockSpendToday } from "../ai/dailyCap.js";
import { isCopyFrozen, saveManualCopy } from "../generator/copyManual.js";
import { isCopyKey, type CopyKey, type CopyValue } from "../engine/copyFields.js";
import { renderSite } from "../engine/render.js";
import { injectRuntime } from "../generator/runtime.js";
import { isPlacesApiMedia, leadPhotoRotations, resolveProxiedSource, rotatedPhoto } from "../generator/photoTransport.js";
import { copyEditorOverlay } from "./copyEditViews.js";
import { resolveGatedPhotos } from "../generator/generate.js";
import { clearHeroPin, getHeroPin, repointHero, setHeroPin } from "../generator/heroOverride.js";
import { photoUrlKey } from "../generator/heroPick.js";
import { clusterCandidates, findDuplicateCandidates, ruleOnPair, type DupVerdict } from "./duplicates.js";
import {
  buildDocumentsCsv,
  getDocumentFile,
  getDocuments,
  getPartnerDetail,
  getPartnerDocuments,
  getPartnerTimeline,
  listPartners,
  type PartnerDocQuery,
  type PartnerListQuery,
} from "./partnerData.js";
import {
  documentsPage,
  partnersPage,
  partnerNewPage,
  partnerPage,
  type PartnerTab,
} from "./partnerViews.js";
import {
  bootstrapLegalEntityFromConfig,
  createDocument,
  createPartner,
  getFinanceCounts,
  listLegalEntities,
  listPartnerOptions,
  resolveDocType,
} from "./partnerData.js";
import { documentNewPage } from "./partnerViews.js";
import { getEditableContacts, getPartnerProfile, updatePartner, type PartnerContactInput } from "./partnerProfile.js";
import { domainStats, listDomains } from "./domainRegistry.js";
import { domainsPage, parseDomainsQuery } from "./domainRegistryViews.js";
import { fmtTime as partnerFmtTime, type PartnerEditState } from "./partnerProfileViews.js";
import { partnerActivityHtml } from "./partnerActivity.js";
import { getTenantActivities } from "./tenantActivityData.js";
import { reportTenantsPage, TENANT_FILTERS, TENANT_SORTS, type TenantFilter, type TenantSort } from "./tenantActivityViews.js";
import {
  blockLeadContact,
  getPartnerThread,
  outcomeText,
  replyLeadId,
  retryPartnerMessage,
  sendPartnerMessage,
  settlePartnerMessages,
  unblockLeadContact,
} from "./partnerMessages.js";
import { MESSAGE_FILTERS, messageBubble, messagesTab, type ComposeState, type MessageFilter } from "./partnerMessageViews.js";
import { reportFunnelPage, reportBehaviourPage, reportMockPage, reportLeadStockPage, type ReasonMode } from "./reportViews.js";
import { addNote, cacheProspectFacts, getMockReport, getReportData, parseTreeMailbox, MOCK_CHANNELS, MOCK_PAGE, MOCK_SORTS, PANEL_FILTERS, REPORT_DIMS, REPORT_SEGS, reportPeriod, type MockChannelFilter, type MockSort, type PanelFilter, type ReportDays, type ReportDim, type ReportSeg } from "./reportData.js";
import { todayIn, APP_TZ } from "../text/zoneTime.js";
import { huTaxNumberProblem, normalizeHuTaxNumber, parseEuVat } from "../billing/taxId.js";
import { loadLead } from "../generator/persist.js";
import {
  approveArtifactForBuyerOrder,
  createProspect,
  curateArtifact,
  deleteArtifact,
  getConversion,
  getLead,
  getOrderIntents,
  getPayments,
  getProspectByToken,
  continueView,
  listProspectPlans,
  type ProspectPlan,
  getProspectActivity,
  getProspects,
  getSiteByToken,
  getTenantAdminByToken,
  defaultLeadQuery,
  listLeads,
  markProspectSent,
  setProspectArchived,
  getProspectChannelState,
  recordEvent,
  pendingTwinInitialOrder,
  recordOrderIntent,
  recordView,
  markViewAsMachine,
  resubscribeProspect,
  saveLeadEdits,
  setProspectContactEmail,
  unsubscribeProspect,
  type LeadQuery,
} from "./data.js";
import { reenrichOne } from "../scraper/reenrichOne.js";
import { approvePortalMatch, attachPhotoLinks } from "../scraper/attachPhotoLinks.js";
import { rescrapePhotos } from "../scraper/rescrapePhotos.js";
import { validateBuyer, type BuyerInput } from "../billing/buyer.js";
import { buildBillingPrefill } from "../billing/prefill.js";
import { payDonePasswordUrl } from "../auth/passwordLink.js";
import { leadIdOfPayment, retryInvoice } from "../billing/invoiceRetry.js";
import type { BillingPrefill, OfferVideoEntry, PlansEntry } from "../generator/configurator.js";
import { publicPaymentRef } from "../payment/publicRef.js";
import { applyWebhookResult, earlierPaidInitialPayment, getActivationSummary, handleWebhook, requestPayment } from "../payment/service.js";
import { mockCard, MOCK_CARDS } from "../payment/mock.js";
import { siteShotPath } from "../payment/siteShot.js";
import { renderTenantSiteForPlanLink, rerenderTenantSnapshot, tenantCoverPhoto } from "../tenant/editor.js";
import { alertStuckOrder } from "./payLinkAlert.js";
import { alertWebhookFailure } from "./houseAlert.js";
import { isClientFilter, loadLeadClients, loadNoLoginTrials } from "./leadClient.js";
import { sendOrderPayLinkMail, sendOrderReceivedMail } from "./orderMail.js";
import { resolvePayEntry } from "../payment/payEntry.js";
import {
  applyOffer,
  bestActiveOfferForProspect,
  offerForPage,
  bestActiveOfferForProspectToken,
  ensureEscalationOffer,
  escalationConfigErrors,
  getEscalationConfig,
  liveEscalationOffers,
  escalationFromForm,
  setEscalationConfig,
} from "../payment/offers.js";
import {
  heroShotFailReason,
  multilangPayResultPage,
  payMockPage,
  payPendingPage,
  payResultPage,
  payDuplicatePage,
  payUnknownRefPage,
  payLinkUnavailablePage,
  payLinkRenewPage,
  payAlreadyOwnedPage,
  LEAD_FACET_KEYS,
  type LeadFacetKey,
} from "./views.js";
import { checkSubdomainAvailable, convertLead, plannedSiteSlug } from "../conversion/provision.js";
import { continuableTrialForLead, ownedSiteForArtifact, ownedSiteForLead, ownedSiteForProspectToken, trialRunningArtifactForLead } from "../conversion/owned.js";
import { injectConfigurator } from "../generator/configurator.js";
import { injectPatternBadge, type PatternInputs } from "../generator/patternBadge.js";
import { endingsForCountry, normalizeCustomDomain, slugify, suggestDomains } from "../domains.js";
import { checkWebcimAvailability } from "../domains/availability.js";
import { mockPayRoutesEnabled } from "../payment/index.js";
import { MODULE_CATALOG, missingRequiredModules, modulesForConversion, orderPresetId } from "../modules.js";
import { getDisabledModules, sampleDenyKeys, setDisabledModules } from "../moduleSales.js";
import { isTier, packageAssignmentErrors, parsePackageAssignment } from "../packages.js";
import { getRegistrar } from "../domains/registrar/index.js";
import { getRepliesBlock, getReplySuggestion, markAnswered, unmarkAnswered } from "../replies/store.js";
import { BABEL_USERNAME, saveTranslation } from "../replies/translation.js";
import { cancelAnswerTranslation, layAnswerTranslation, replyHasPendingSend, saveSuggestion, sendAnswer } from "../replies/answer.js";
import { renderTemplatePreview, walkReadinessView } from "./tplPreview.js";
import type { Recipe, SiteData } from "../engine/recipe.js";
import {
  computeAnnual,
  computeMonthly,
  getDomainMinPackageMonthly,
  getDomainMinCommitmentMonths,
  getOwnDomainOffered,
  loadPricing,
  pricingRegions,
  pricingSnapshot,
  isDomainEligible,
  currentPresets,
  getPackageAssignment,
  savePackageAssignment,
  saveDomainTlds,
  tldRowErrors,
  parseTldRows,
  offeredTldOf,
  offeredTlds,
  domainFeeForCycle,
  savePricing,
  HU_PRICING_REGION,
  createPricingRegion,
  hasPricingRegion,
  newRegionErrors,
} from "../pricing.js";
import { a60Csv, a60Summary, parseA60Period } from "../billing/a60.js";
import { allCountriesSync, countryConfigSync, countryOf, countryOfLead } from "../country.js";
import { loadPack } from "../i18n/packs.js";
import { consumerAdrValue, homeLegalPack, legalTextForLang, type LegalPack } from "../legalPack.js";
import { UNSUBSCRIBE_TEXT_V1 } from "../legal.js";
import { countryLegalPack } from "../legalPackCountry.js";
import { formatMinor, majorToMinor } from "../text/money.js";
import { OrderRegionError, regionForCountry, regionForLead, type OrderMoney } from "../payment/orderRegion.js";
import { buildDraftForProspect } from "../outreach/draft.js";
import { checkOutreachDraft } from "../outreach/outreachCheck.js";
import { buildOutgoingPreview, describeMailSendability, emailAlreadyMailed, sendOutreachMail } from "../outreach/sendBatch.js";
import { isTestLeadName } from "../outreach/ownerTestPhone.js";
import { testChargeForLead } from "../payment/testCharge.js";
import { sendOutreachSms, smsAllowlistBlocks } from "../outreach/sendOutreachSms.js";
import { startOutreachPair, sendPairSmsHalf, pairJobState } from "../outreach/sendOutreachPair.js";
import { cancelDispatch, enqueueDispatch, requeueDispatch } from "../outreach/autoDispatch.js";
import { effectivePairSms, loadCopyOverride, withMailOverride } from "../outreach/copyOverride.js";
import { ensureMmsJpeg } from "../mms/sender.js";
import { normalizePhone } from "../sms/sender.js";
import { buildOutreachEmail, HERO_CID } from "../email/outreachEmail.js";
import { LOGO_CID } from "../email/platformLayout.js";
import {
  injectOptedOutBanner,
  injectOptedOutNotice,
  injectOwnedBanner,
  injectOwnedNotice,
  introJsOffNet,
  injectTrackingBanner,
  injectTrackingNotice,
  lazyLoadBelowFold,
  containHorizontalOverflow,
  unsubscribeConfirmBody,
  deferConsentUntilPayment,
} from "./prospectNotice.js";
import { markOwnViewLinks, normalizeProspectPath, OWN_VIEW_PARAM, ownViewHref } from "./prospectPath.js";
import { mailHeroPath, RE_MAIL_HERO, recordMailFetch } from "../outreach/emailOpen.js";
import { getExperimentReport } from "./experimentReport.js";
import { reportExperimentsPage } from "./experimentViews.js";
import { injectPlanEndBlock, injectPlanSwitcherBar, planHref, planThumbUrl } from "./planSwitcher.js";
import {
  ensureCardJpeg,
  ensureHeroShot,
  heroShotState,
  startHeroShot,
  type HeroShotState,
} from "../outreach/heroShot.js";
import {
  assessMockPhotos,
  brokenPhotoSentence,
  isUsableAckReason,
  photoAcksOf,
  photoGateBlocks,
  recordBrokenPhotoAck,
  recordNoPhotoAck,
  type MockPhotoHealth,
} from "../outreach/mockPhotoHealth.js";
import {
  ackCoversVerdicts,
  blockingVerdicts,
  hasPendingReview,
  recordReview,
  recordVerdictAck,
  reviewFormErrors,
  verdictAckOf,
  type BlockingVerdict,
} from "../outreach/mockVerdictGate.js";
import { openViaFromTag } from "../outreach/openVia.js";
import { esc as escHtml, outreachDraftPage, privacyPage, prospectActivityPage } from "./views.js";
import {
  cleanFeedbackText,
  feedbackDoneHtml,
  feedbackFormHtml,
  feedbackLang,
  feedbackWhyPageBody,
  feedbackTrialWhyPageBody,
  trialWhyPreselect,
  isFeedbackReason,
  isFeedbackSource,
  recordProspectFeedback,
} from "./prospectFeedback.js";
import {
  adatfeldolgozasPage,
  aszfPage,
  elallasPage,
  impresszumPage,
  serveOwnLegalPage,
} from "../server/legalViews.js";
import { injectConsent, markAudience, type PageAudience } from "../server/consent.js";

/**
 * Legal documents are readable WITHOUT an operator session: a prospect opens the
 * ÁSZF from the checkout and the privacy notice from the outreach mail, and
 * neither of them has (or should need) a console login.
 */
const LEGAL_PATHS = new Set([
  "/adatvedelem",
  "/privacy",
  "/impresszum",
  "/aszf",
  "/elallas",
  "/adatfeldolgozas",
  // ADR-0560: the guest-guarantee terms (linked from the checkout and the free-months letter).
  "/garancia",
]);

/**
 * A tenant VENDÉGÉNEK szóló lapok EZEN a processzen — a generált szállás-oldal és
 * annak bemutató-változatai. Ezek a lapok MAGUK a szállás oldala (artefaktum-fájl,
 * legfeljebb a mi rétegünkkel a tetején), tehát ide sem sáv, sem Pixel nem kerül:
 * a vendég nem nálunk fizet, és egy süti-sáv a mockon arról is hazudna, hogyan fog
 * kinézni a kész oldal.
 *
 * ⚠️ MEGFORDÍTVA 2026-09-16 (ADR-0186, tulajdonosi döntés). Itt korábban az állt,
 * hogy a `/p/<token>`-ről „a vásárlás el tud indulni, de a fizetés a `/pay/…`-on
 * történik, és a Pixel ODA kell". Ez a Base Pixelre igaz volt, a FULL Pixelre nem:
 * a Full épp a kosár- és pénztár-lépéseket (addToCart, initiateCheckout) kéri, azok
 * pedig KIZÁRÓLAG ezen a lapon történnek — a `/pay/…` már csak az eredményt látja.
 * A tulaj az Advanced díjcsomagot választotta (1,19% vs. 1,49%, Barion díjszabás
 * 2026-01-17), aminek a Full Pixel a feltétele, ezért a konfigurátor-lapok átkerülnek
 * a saját lapjaink közé — süti-sávval együtt, mert a kettő nem választható szét.
 * ⛔ A `/mock/` és a `/site/` MARAD vendég-lap: azok címzettje tényleg a szállás
 * vendége, és vásárlás onnan nem indul (ADR-0151 ① kritériuma változatlanul áll).
 */
const CONSOLE_GUEST_ROUTES: readonly RegExp[] = [
  /^\/mock\//, //       nyers mock-előnézet (operátori link, de a lap a szállásé)
  /^\/site\//, //       a kiépített oldal pillanatképe — UGYANAZ a fájl, ötödik ajtó
];

/**
 * A MI vevőnknek szóló lapok ezen a processzen. ⛔ A `/pay/webhook/…` KIMARAD: az
 * gép-gép JSON, nem lap — és a `(?!webhook)` nem stílus-kérdés, hanem azért kell,
 * hogy a webhook válasza soha ne kapjon HTML-t.
 */
const CONSOLE_OWN_ROUTES: readonly RegExp[] = [
  /^\/pay\/(?!webhook(?:\/|$))/, // a vevő teljes fizetési útja, köztük a /pay/done
  /^\/admin\/[A-Za-z0-9_-]{16,}$/, // a tenant saját, token-es önkiszolgáló lapja
  /^\/p\//, //          ajánlat + konfigurátor: INNEN indul a vásárlás (ADR-0186)
  /^\/configure\//, //  ugyanaz a lap, követés nélküli ikerúton — egy szabály, egy igazság
];

/**
 * Egy lap címzettje a konzolon. A sorrend köt: előbb a vendég-lapok, hogy egy
 * bővülő „saját" minta soha ne tudja elnyelni a szállás-oldalt.
 * Ami egyikbe sem esik, az a BELSŐ operátor-felület — nem webshop-lap, és a saját
 * munkatársaink követése a csalásmegelőző jelzést is hígítaná.
 */
function consoleAudience(path: string): PageAudience {
  if (CONSOLE_GUEST_ROUTES.some((re) => re.test(path))) return "guest";
  if (LEGAL_PATHS.has(path) || CONSOLE_OWN_ROUTES.some((re) => re.test(path))) return "own";
  return "operator";
}
import { config, isLegalEntityComplete } from "../config.js";
import { prettyPhone } from "../text/phone.js";
import { leadEmails } from "../email/leadEmails.js";
import { approveMarket, marketGate, normalizeCountryCode, revokeMarket } from "../markets.js";
import { getSetting, setSetting } from "./appSettings.js";
import { countryReadiness } from "../countryReadiness.js";
import { draftFromForm } from "../countryRules.js";
import { saveCountry } from "../countryStore.js";
import { buildEditor, countriesOfRegion, countryList, countryOverview, outreachInfo } from "./countryData.js";
import { countryTab, hubCountryPage, hubOverviewPage, outreachTab, parseHubTab } from "./countryHub.js";
import {
  COUNTRY_STEPS,
  COUNTRY_SUBS,
  editorFragments,
  placeOfFirstError,
  type CountryEditor,
  type CountryStep,
  type CountrySub,
} from "./countryViews.js";

/** A ?step= / form step value → a known step (anything else: the first). */
function parseCountryStep(v: string | null): CountryStep {
  return (COUNTRY_STEPS as readonly string[]).includes(v ?? "") ? (v as CountryStep) : "data";
}
/** A ?sub= value → a known data sub-tab. */
function parseCountrySub(v: string | null): CountrySub {
  return (COUNTRY_SUBS as readonly string[]).includes(v ?? "") ? (v as CountrySub) : "identity";
}
import { db } from "../db/client.js";
import { curatePage, layout, leadPage, tenantAdminPage, scrapePage, type GenerateState } from "./views.js";
import type { PhotoGateView } from "./views.js";
import { dashboardPage, modulePage, operatorLoginPage, operatorLoginHelpPage, settingsPage, type HubData, type ReplyNotice } from "./views.js";
import { getTreeFreshness } from "./treeFreshness.js";
import { invalidateLeadRows, renderLeadFacet, renderLeadsPage, warmLeadListWorker } from "./leadListPool.js";
import { pricingBody, pricingPage, mapPage, regionsPage } from "./views.js";
import type { PricingEmbed } from "./pricingPage.js";
import { duplicatesPage, helpPage } from "./views.js";
import { testLogIndexPage, testLogPage } from "./testLogViews.js";
import { consolePublicAsset } from "./publicAssets.js";
import { approvalFilterOf, approvalFilterQuery, approvalPage, approvalShot, cachedPendingApprovals, decideApproval, filteredApprovals, notSeenPage, selectedApproval } from "./approvalQueue.js";
import { approvalCopyPanel, approvalView, copyEditFromForm, saveApprovalCopy, warmApprovalViews } from "./approvalCopy.js";
import { findScenario, listScenarios, stepCount } from "../elek/fkParse.js";
import { latestSaves, loadSave, persistSave } from "../elek/testLogStore.js";
import { filterKbEntries, kbAssetPath, loadKbEntries, pickKbEntry, renderKbBody } from "../kb/kb.js";
import { getScrapeJob, startScrapeJob } from "./scrapeJob.js";
import { handleScoutRoute } from "./scoutRoutes.js";
import { getFunnelReport, getScrapeRuns } from "./data.js";
import { startSnapshotRefresher, swr, swrRefresh } from "./swrCache.js";

/** How old the dashboard's heavy aggregates may be (swrCache.ts) — a click never waits for them. */
const HUB_CACHE_TTL_MS = 60_000;
/** The duplicate scan changes only when leads arrive; decisions are filtered fresh (see /duplicates). */
const DUP_CACHE_TTL_MS = 5 * 60_000;
import { messengerOutreachOf, mmsOutboxImage } from "./data.js";
import { deactivateRegion, disqualifyLead, listLeadsForMap, listRegions, markContactSearchTried, markPlacesSource, requalifyLead, saveRegion } from "./data.js";
import { anyLeadFilter, mockStatusLabel } from "./leadFilters.js";
import { loadRegions, REGIONS } from "../scraper/regions.js";
import {
  authenticateOperator,
  changeOperatorPassword,
  clearOperatorSession,
  currentOperator,
  verifyOperatorSession,
  setOperatorSession,
} from "../auth/operatorAuth.js";
import path_mod from "node:path";
import { consoleLang, runWithConsoleLang, setConsoleAi, setConsoleLang, setConsoleNav } from "./i18nCtx.js";
import { getNavNumbers, resetNavCountsCache } from "./navCounts.js";
import { getAiSpend } from "./aiSpend.js";
import { HUB_PREFIX } from "./nav.js";
import { DEFAULT_LANG, langForCountry, uiLangs } from "../i18n/lang.js";
import { MULTILANG_TIERS } from "../modules.js";
import { langForLead, prepareRenderLang, T } from "../i18n/mail.js";
import { loginLocked, recordLoginFailure } from "../auth/loginGuard.js";
import { faviconSvg } from "../ui/brand.js";
import { servePwa } from "../ui/pwa.js";
import { readServableMock } from "../generator/modelHtml.js";
import {
  fetchPhoto,
  photoFailReason,
  photoKey,
  placeholderSvg,
  proxiedPhotoUrl,
  verifyPhotoSignature,
} from "./photoProxy.js";
import { CHECKOUT_STEPS, orderOpenFrom, recordTenantActivity } from "../analytics/tenantActivity.js";
import { getTrialReport, isVerdictBucket, TRIAL_STATUS_FILTERS, type TrialStatusFilter } from "./trialReport.js";
import { reportTrialPage } from "./trialReportViews.js";
import { reportRevenuePage, REVENUE_LIST_FILTERS, REVENUE_SORTS, type RevenueListFilter, type RevenueSort } from "./revenueReportViews.js";
import { getRevenueReport, REVENUE_HORIZONS, type RevenueHorizon } from "./revenueReport.js";

const PORT = Number(process.env.CONSOLE_PORT ?? "4600");

/**
 * A lead's mock generation — ⛔ ADR-0513 (tulaj 2026-11-28: „minden hosszú munka a dolgozóba”):
 * the console NO LONGER runs it. It used to be an in-process background run with its state in
 * two Maps of this process (`generating`, `generateOutcome`): every console restart — each
 * deploy — killed the run AND forgot it, so the curator saw neither the mock nor a reason.
 * Now the route ENQUEUES a `generate` job (src/worker/kinds.ts: unit = one template, the
 * artifact id derived from the job — a resumed unit never makes a second mock) and the lead
 * page READS the job from the DB: queued / running (stage, done/total) / done / failed.
 *
 * The lessons of the old state stay true of the new one: the start time is real (elapsed
 * time on the page), the stage is the engine's own report, and a finished run says „kész" with
 * its duration and a link — or WHY it failed (FK-003b ② L03 L06).
 */
async function generateStateOf(leadId: string): Promise<GenerateState> {
  const j = await latestJobFor("generate", "lead", leadId);
  if (!j) return { running: false };
  const pr = j.progress as {
    stage?: GenStageKey | null;
    done?: number;
    total?: number;
    curated?: boolean;
    firstStartedAt?: number;
    outcome?: { ok: boolean; message: string; durationMs?: number; artifactId?: string | null };
  };
  const total = pr.total ?? ((j.payload.templates as unknown[] | undefined)?.length ?? 0);
  if (isLive(j.status)) {
    return {
      running: true,
      queued: j.status === "queued",
      startedAt: pr.firstStartedAt ?? (j.startedAt ?? j.createdAt).getTime(),
      stage: pr.stage ?? null,
      done: pr.done ?? 0,
      total,
      curated: pr.curated ?? !!j.payload.curatorCopy,
    };
  }
  const at = (j.finishedAt ?? j.createdAt).getTime();
  if (Date.now() - at > OUTCOME_TTL_MS) return { running: false };
  const outcome =
    pr.outcome ??
    ({ ok: false, message: `A generálás elbukott: ${j.error ?? "ismeretlen hiba"}`, durationMs: 0, artifactId: null } as const);
  return { running: false, outcome };
}

/** Is a generation queued / running / about to be continued for this lead? */
async function generateInFlight(leadId: string): Promise<boolean> {
  const j = await latestJobFor("generate", "lead", leadId);
  return !!j && isLive(j.status);
}

/**
 * Put a generation in the worker's queue — the plain („Mock generálása”) and the curated
 * („Generálás kurátori szöveggel”) path alike. The caller decides the ceiling and the picks;
 * this only enqueues. Returns the job id, or null when the lead already has a live one.
 */
async function enqueueGenerate(
  id: string,
  picks: readonly (string | undefined)[],
  extra: Pick<GenerateOpts, "curatorPrompt" | "curatorCopy">,
  // Who asked for the run — captured at REQUEST time: the mocks are written minutes
  // later, when the request (and its operator) is long gone (lead-lastedit plan ④).
  actor: Actor,
): Promise<string | null> {
  return enqueueWork(
    "generate",
    {
      lead: id,
      templates: picks.map((t) => t ?? null),
      curatorPrompt: extra.curatorPrompt ?? null,
      curatorCopy: (extra.curatorCopy as unknown as Record<string, unknown> | undefined) ?? null,
      actor: actor as unknown as Record<string, unknown>,
    },
    "console",
  );
}

/**
 * A mock's text rewrite — ⛔ ADR-0513: a `recopy` job of the worker, no longer a fire-and-forget
 * promise of this process. The old in-memory `recopying` Map had to EXPIRE because an entry once
 * wedged and muted the button for good (2026-09-07, „hiába nyomom … semmi nem történik”); the
 * queue's live key cannot wedge: a job is queued, running, interrupted (continued by itself) or
 * finished, and its outcome — success or the REASON it failed — is read from the DB.
 */
async function recopyInFlight(artifactId: string): Promise<boolean> {
  const j = await latestJobFor("recopy", "artifact", artifactId);
  return !!j && isLive(j.status);
}

/** Hand-edit saves in flight (ADR-0323) — one save per mock at a time, and never while an
 *  AI rewrite of the same mock runs: the two would write the same words over each other.
 *  An in-request lock (released in the same request's finally), not a background run's state. */
const copySaving = new Set<string>();

/** How long a finished outcome is still worth showing on the panel. */
const OUTCOME_TTL_MS = 30 * 60_000;

/**
 * MIT LÁTOTT a kurátor a kép-kapu képernyőjén (ADR-0134) — artefaktumonként a
 * kiírt törött URL-ek.
 *
 * ⛔ A tudomásulvétel NÉVSORRA szól, nem a „valamit már nyugtáztam" érzésre: a
 * portál a képernyő megjelenése és a kattintás között is letörölhet még egy fotót
 * (pont ez a hovamenjek.hu-val történt). Ha a mostani törés nem fedhető azzal,
 * amit KIÍRTUNK, a pipa érvénytelen, és új kört kérünk.
 *
 * Memóriában él: a képernyő és a kattintás közti pillanat állapota, nem tartós
 * tény. A tartós tény a jóváhagyáskor rögzített `inputs.brokenPhotoAck`.
 */
const photoGateShown = new Map<string, { urls: string[]; verdict: string; at: number }>();
const PHOTO_GATE_TTL_MS = 60 * 60_000;

function rememberPhotoGate(artifactId: string, health: MockPhotoHealth): void {
  if (photoGateShown.size > 200) photoGateShown.clear();
  photoGateShown.set(artifactId, {
    urls: health.broken.map((b) => b.url),
    verdict: health.verdict,
    at: Date.now(),
  });
}

/** Fedezi-e a KIÍRT névsor a mostani törést? (Lejárt/hiányzó kiírás sosem fedez.) */
function coversShownPhotoGate(artifactId: string, health: MockPhotoHealth): boolean {
  const shown = photoGateShown.get(artifactId);
  if (!shown || Date.now() - shown.at > PHOTO_GATE_TTL_MS) return false;
  // Az „unknown" (nincs renderelt fájl) NEM tudomásul vehető: ott nem törött kép
  // van, hanem nincs mit kiküldeni — azt generálni kell újra, nem lenyugtázni.
  // A `nophoto` a saját képernyőjéhez kötődik (`coversShownNoPhotoGate`).
  if (health.verdict !== "broken" || shown.verdict !== "broken") return false;
  const seen = new Set(shown.urls);
  return health.broken.every((b) => seen.has(b.url));
}

/**
 * A FOTÓ NÉLKÜLI kiküldés pipája is csak akkor ér, ha a kurátor LÁTTA a megtagadás
 * képernyőjét (ADR-0150). Névsor itt nincs — a „mit láttál" az, hogy a lapon
 * egyetlen fotó sem volt, és MOST sincs. Ha időközben lett fotó, a verdikt már
 * `ok`, tehát a kapu amúgy sem kérdez.
 */
function coversShownNoPhotoGate(artifactId: string, health: MockPhotoHealth): boolean {
  const shown = photoGateShown.get(artifactId);
  if (!shown || Date.now() - shown.at > PHOTO_GATE_TTL_MS) return false;
  return health.verdict === "nophoto" && shown.verdict === "nophoto";
}

/**
 * KELL-E MEGERŐSÍTÉS A KÜLDÉS ELŐTT? (tulajdonosi döntés, 2026-09-17.)
 *
 * A generáláskori őr-lelet NEM tiltja a kiküldést — figyelmeztet. A kurátor a második,
 * KIMONDOTT kattintással küldi ki. `null` = nincs mit megerősíteni (nincs lelet, vagy a
 * kurátor ezt a leletet már vállalta), tehát a küldés megy a maga útján.
 *
 * ⛔ A megerősítés a SZERVEREN dől el, nem egy `confirm()`-ban: ebben a házban már
 * előfordult, hogy egy JS-hiba (aposztróf a fordításban) miatt a megerősítés NÉMÁN
 * kimaradt, és a visszafordíthatatlan művelet kérdés nélkül lefutott. Egy kliens-oldali
 * felugró a kényelem; a garancia az, hogy a küldő útvonal a `confirmVerdicts` mező
 * nélkül nem küld.
 */
async function verdictsNeedingConfirm(
  prospectId: string,
): Promise<{
  artifactId: string;
  blocking: BlockingVerdict[];
  /** A KÉP-lelet, ha van és a kurátor vállalhatja (törött kép / nulla fotó). */
  photo: { kind: "broken" | "nophoto"; sentence: string; urls: readonly string[] } | null;
} | null> {
  const artifactId = await prospectArtifactId(prospectId);
  if (!artifactId) return null;
  const art = await db
    .selectFrom("mock_artifact")
    .select("inputs")
    .where("id", "=", artifactId)
    .executeTakeFirst();
  const blocking = blockingVerdicts(art?.inputs);
  const needVerdicts = blocking.length > 0 && !ackCoversVerdicts(verdictAckOf(art?.inputs), blocking);
  // ⭐ A KÉP-LELET IS IDE TARTOZIK (tulajdonosi rendelet, 2026-09-19). Eddig a kurátort
  // egy MÁSIK lapra küldte („a lead lapján vedd tudomásul, indoklással"), miközben a
  // kezében ott volt a küldés gomb — vagyis a rendszer a kiküldési szándékot egy másik
  // képernyőre terelte. Most ugyanaz a felugró kérdezi meg, amelyik az őr-leletet.
  // ⛔ AMI NEM KERÜL IDE: az `unknown` (nincs renderelt lap) és a felülírt fájl. Ott nem
  // egy lelet áll a szándék útjában, hanem NINCS mit kiküldeni — a lead linkje üres vagy
  // idegen lapra vinne. Azt újragenerálni kell, nem lenyugtázni.
  const health = await assessMockPhotos(artifactId);
  const acks = photoAcksOf(art?.inputs);
  const photo =
    photoGateBlocks(health, acks) && !health.staleFile && (health.verdict === "broken" || health.verdict === "nophoto")
      ? {
          kind: health.verdict,
          sentence: brokenPhotoSentence(health),
          urls: health.broken.map((b) => b.url),
        }
      : null;
  if (!needVerdicts && !photo) return null;
  return { artifactId, blocking: needVerdicts ? blocking : [], photo };
}

/**
 * A küldő útvonalak közös eleje: vagy visszaküld a megerősítő képernyőre, vagy —
 * ha a kurátor megerősítette — RÖGZÍTI a vállalást, és engedi tovább a küldést.
 * `true` = a hívó forduljon vissza (a válasz már el van küldve).
 */
async function heldForVerdictConfirm(
  res: http.ServerResponse,
  prospectId: string,
  form: URLSearchParams,
  /** Melyik küldő-gombot nyomta meg — a megerősítés UGYANAZT indítja, nem egy másikat. */
  action: "send" | "send-all" | "send-pair",
): Promise<boolean> {
  const need = await verdictsNeedingConfirm(prospectId);
  if (!need) return false;
  // ADR-0329: a MISSING Vera review is not acknowledgeable — back to the dialog, which says
  // so, even when the form carries confirmVerdicts=1 (nothing is recorded, nothing is sent).
  if (form.get("confirmVerdicts") !== "1" || hasPendingReview(need.blocking)) {
    redirect(res, `/prospect/${prospectId}/draft?verdictConfirm=${action}`);
    return true;
  }
  const reason = (form.get("verdictReason") ?? "").trim();
  // Naplózva: ki, mikor, MIRE — az indoklás itt opcionális (§ a tulaj döntése), a
  // névsor viszont nem: a vállalás csak EZT a leletet fedi, újragenerálás után nem él.
  if (need.blocking.length) {
    await recordVerdictAck(need.artifactId, "console", reason, need.blocking);
  }
  // A KÉP-lelet vállalása ugyanebből a kattintásból (tulajdonosi rendelet, 2026-09-19).
  // ⚠️ A fotó-ack indoklást KÖVETEL (`isUsableAckReason`), és ezt a követelést nem
  // lazítjuk fel egy üres sztringgel — az a „néma pipa" visszatérése lenne. Ha a kurátor
  // nem írt megjegyzést, a napló azt rögzíti, ami TÉNYLEG történt: a küldés felugrójában,
  // a lelet ismeretében vállalta. Ez nem töltelék-mondat, hanem a művelet leírása.
  if (need.photo) {
    const logged = reason || "A kurátor a küldés felugrójában, a kép-lelet ismeretében vállalta a kiküldést.";
    if (need.photo.kind === "nophoto") {
      await recordNoPhotoAck(need.artifactId, "console", logged);
    } else {
      await recordBrokenPhotoAck(need.artifactId, need.photo.urls, "console");
    }
  }
  return false;
}

/** Hová térjen vissza a kép-kapu — a lead lapjára, a mock kártyájához. */
async function photoGateBackUrl(
  req: http.IncomingMessage,
  artifactId: string,
  /** `reasonMissing`: a kurátor vállalta a kép nélküli kiküldést, de nem indokolta meg. */
  extra: { reasonMissing?: boolean } = {},
): Promise<string> {
  const clean = (req.headers.referer ?? "")
    .replace(/#.*$/, "")
    .replace(/[?&](?:flash|flashKind|photoGate|photoGateReason)=[^&]*/g, "");
  const base = /\/lead\/[0-9a-f-]{36}/i.test(clean)
    ? clean
    : `/lead/${
        (
          await db
            .selectFrom("mock_artifact")
            .select("lead_id")
            .where("id", "=", artifactId)
            .executeTakeFirst()
        )?.lead_id ?? ""
      }`;
  const sep = base.includes("?") ? "&" : "?";
  const reason = extra.reasonMissing ? "&photoGateReason=missing" : "";
  return `${base}${sep}photoGate=${encodeURIComponent(artifactId)}${reason}#a-${artifactId}`;
}

/**
 * A hiba EGY MONDATBAN, a képernyőre. Az „[object Object]" nem magyarázat.
 *
 * A szolgáltató-hibák nyers JSON-ként érkeznek (`400 {"type":"error","error":{…}}`), és
 * ez így ki is került a fejlécbe. A benne lévő `message` a HASZNÁLHATÓ mondat („Your
 * credit balance is too low…"), a köré csomagolt JSON csak zaj — azt emeljük ki.
 */
function errText(e: unknown): string {
  const raw = e instanceof Error ? e.message : typeof e === "string" ? e : JSON.stringify(e);
  const inner = /"message"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(raw ?? "");
  const text = inner ? inner[1]!.replace(/\\"/g, '"').replace(/\\n/g, " ") : raw;
  return (text || "ismeretlen hiba").slice(0, 200);
}

/** Put a mock's text rewrite in the worker's queue; null = one is already live for it. */
async function enqueueRecopy(artifactId: string, leadId: string, prompt: string | null, actor: Actor): Promise<string | null> {
  return enqueueWork("recopy", { artifact: artifactId, lead: leadId, prompt, actor: actor as unknown as Record<string, unknown> }, "console");
}

/** The outcome of the last finished rewrite of a mock (success or the REASON it failed). */
async function lastRecopyOutcome(id: string): Promise<{ ok: boolean; message: string } | null> {
  const j = await latestJobFor("recopy", "artifact", id);
  if (!j || isLive(j.status)) return null;
  if (Date.now() - (j.finishedAt ?? j.createdAt).getTime() > OUTCOME_TTL_MS) return null;
  const o = (j.progress as { outcome?: { ok: boolean; message: string } }).outcome;
  return o ? { ok: o.ok, message: o.message } : { ok: false, message: `A szöveg-újragenerálás elszállt: ${j.error ?? "ismeretlen hiba"}` };
}

/** The operator's answer to a paid scrape button while SCRAPE_PAID_APIS is off (ADR-0336, Q7). */
function paidScrapeOffMessage(): string {
  return T(
    consoleLang(),
    "Ez fizetős lekérés, a fizetős scrape-API-k pedig ki vannak kapcsolva (SCRAPE_PAID_APIS). Nem indult semmi, nem fizettünk semmit.",
  );
}

function send(
  res: http.ServerResponse,
  status: number,
  body: string,
  type = "text/html; charset=utf-8",
  headers: Record<string, string> = {},
): void {
  const out = type.startsWith("text/html") ? injectConsent(body, res) : body;
  res.writeHead(status, { "content-type": type, ...headers });
  res.end(out);
}

function redirect(res: http.ServerResponse, to: string): void {
  res.writeHead(303, { location: to });
  res.end();
}

/**
 * The „Adatok” form's e-mail rows (ADR-0321): every `email` field in row order, the row
 * whose „Megkeresés ide” radio (`emailPrimary` = row index) is checked moved to the front.
 * The page script already keeps the primary on top; the index makes a no-JS submit right
 * too. No `email` field at all = the form did not edit e-mail (undefined, not "clear").
 */
function emailListFromForm(form: URLSearchParams): string[] | undefined {
  if (!form.has("email")) return undefined;
  const rows = form.getAll("email");
  const p = Number(form.get("emailPrimary") ?? "0");
  if (Number.isInteger(p) && p > 0 && p < rows.length) rows.unshift(...rows.splice(p, 1));
  return rows;
}

/** Poe's console account — the only one the suggestion form shows to (ADR-0326). */
const POE_USERNAME = "poe";


/** One-shot outcome of the last send / suggestion per reply — the redirect target shows it
 *  as a toast once (kept server-side so a crafted URL cannot put words on the screen). */
const replyNotices = new Map<string, ReplyNotice>();
function takeReplyNotice(id: string | null): ReplyNotice | null {
  if (!id) return null;
  const n = replyNotices.get(id) ?? null;
  replyNotices.delete(id);
  return n;
}

async function readBody(req: http.IncomingMessage): Promise<URLSearchParams> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}

async function readJson(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    return {};
  }
}

/** Merge a webhook's query params + body (JSON or form-urlencoded) into one bag.
 *  Gateways differ: the mock posts JSON {gatewayRef,status}; Barion's callback
 *  carries paymentId (form/query). The adapter reads what it needs. */
async function readWebhookParams(
  req: http.IncomingMessage,
  url: URL,
): Promise<Record<string, unknown>> {
  const params: Record<string, unknown> = {};
  for (const [k, v] of url.searchParams) params[k] = v;
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks).toString("utf8");
  if (raw) {
    const ct = String(req.headers["content-type"] ?? "");
    if (ct.includes("application/json")) {
      try {
        Object.assign(params, JSON.parse(raw));
      } catch {
        /* ignore malformed JSON */
      }
    } else {
      for (const [k, v] of new URLSearchParams(raw)) params[k] = v;
    }
  }
  return params;
}

/** The approved mock behind a tracked link — the source of the MMS image. */
async function prospectArtifactId(prospectId: string): Promise<string | null> {
  const p = await db
    .selectFrom("prospect")
    .select("mock_artifact_id")
    .where("id", "=", prospectId)
    .executeTakeFirst();
  return p?.mock_artifact_id ?? null;
}

/** State of the image the MMS would carry — cheap, so every draft render may ask. */
async function prospectHeroState(prospectId: string): Promise<HeroShotState> {
  const artifactId = await prospectArtifactId(prospectId);
  return artifactId
    ? await heroShotState(artifactId)
    : { kind: "failed", fail: { code: "no-artifact" } };
}

/** Serve the mock HTML for an artifact, using ONLY the path stored in the DB. The stored
 *  file stays pure; the OPERATOR pattern badge (which template/skin drew this?) is added at
 *  serve time — this route is behind the auth gate, so it never reaches a lead. */
async function serveMock(res: http.ServerResponse, artifactId: string): Promise<void> {
  const a = await db
    .selectFrom("mock_artifact")
    .select(["path", "inputs", "generated_at"])
    .where("id", "=", artifactId)
    .executeTakeFirst();
  if (!a?.path) return send(res, 404, layout("404", "<p>Nincs ilyen mock.</p>"));
  try {
    const html = await readServableMock(a.path, a.inputs);
    send(
      res,
      200,
      injectPatternBadge(html, (a.inputs ?? {}) as PatternInputs, {
        file: path_mod.basename(a.path),
        ...(a.generated_at ? { generatedAt: new Date(a.generated_at as unknown as string) } : {}),
      }),
    );
  } catch {
    send(res, 404, layout("404", "<p>A mock fájl nem található a lemezen.</p>"));
  }
}

/** Serve a mock with the PROSPECT CONFIGURATOR overlay injected (ADR-0015). The
 *  stored artifact stays pure; the interactive sell layer is added at serve time. */
/**
 * The two layers of a MULTI-PLAN tracked page (assets/design-refs/prospect-page/plan-tabs/):
 * the thin bar with the switcher at the top, the end-of-page block at the end. A chip gets
 * its picture only when that plan's hero shot is READY — the page never points an <img> at
 * a shot that would have to be rendered on request (Elek FK-004 H1).
 */
/** The persisted inputs of a plan's artifact — plan 1 is the prospect's own (already loaded). */
async function planInputs(plan: ProspectPlan, primaryInputs: unknown): Promise<unknown> {
  if (plan.n === 1) return primaryInputs;
  const row = await db.selectFrom("mock_artifact").select("inputs").where("id", "=", plan.artifactId).executeTakeFirst();
  return row?.inputs ?? null;
}

async function multiPlanLayers(
  html: string,
  i: {
    token: string;
    leadName: string;
    lang: string | undefined;
    plans: readonly ProspectPlan[];
    current: number;
    viewId: string | null;
    ownView: boolean;
    endBlock: boolean;
  },
): Promise<string> {
  const plans = await Promise.all(
    i.plans.map(async (p) => ({ n: p.n, hasThumb: (await heroShotState(p.artifactId)).kind === "ready" })),
  );
  const input = { ...i, plans };
  const withBar = injectPlanSwitcherBar(html, input);
  return i.endBlock ? injectPlanEndBlock(withBar, input) : withBar;
}

/**
 * p-lap-vegleges (ADR-0453): the plans of a multi-plan link as the page's preview cards see
 * them — number, the address WITH the readable slug (planHref), the cached hero shot (never
 * rendered on request, Elek FK-004 H1). `samePrice` only when every plan prices in the page's
 * region: the cards say „az ár ugyanaz” only then (§B.17 — the price is module-based, the
 * template does not change it, but the region does).
 */
/**
 * ADR-0605: the „Mit kap?” offer video's facts for one plan. The town comes from the plan's own
 * site data (the guest searches it on Booking); the domain is the first own address the domain
 * step would suggest for this lead's market (the same rule as GET /configure/:id/domains); the
 * opener is the cached hero shot — never rendered on request. No town → no video (null).
 */
async function offerVideoEntry(
  p: { leadName: string; artifactInputs: unknown },
  leadId: string,
  plan: { n: number; artifactId: string },
  region: string,
  token: string,
): Promise<OfferVideoEntry | null> {
  const town = ((p.artifactInputs ?? {}) as { siteData?: { place?: { city?: string } } }).siteData?.place?.city?.trim() ?? "";
  if (!town) return null;
  const country = countryConfigSync(await countryOfLead(leadId));
  const domain = suggestDomains(p.leadName, endingsForCountry(offeredTlds(region).map((t) => t.tld), country?.ownSiteTlds ?? null), country)[0];
  if (!domain) return null;
  const shot = await heroShotState(plan.artifactId);
  return {
    name: p.leadName,
    town,
    domain,
    thumb: shot.kind === "ready" ? `/p/${token}/v/${plan.n}/thumb.jpg` : null,
    music: "/assets/runtime/cit-offer-video.mp3",
  };
}

async function plansForPage(
  plans: readonly ProspectPlan[],
  i: { token: string; leadName: string; current: number; ownView: boolean; region: string },
): Promise<PlansEntry> {
  const list = await Promise.all(
    plans.map(async (p) => ({
      n: p.n,
      href: planHref(i.leadName, i.token, p.n, null, i.ownView),
      thumb: (await heroShotState(p.artifactId)).kind === "ready" ? planThumbUrl(i.token, p.n) : null,
      region: await regionForArtifactOrNull(p.artifactId),
    })),
  );
  return {
    current: i.current,
    key: i.token,
    list: list.map(({ n, href, thumb }) => ({ n, href, thumb })),
    samePrice: list.every((p) => p.region === i.region),
  };
}

async function serveConfigure(res: http.ServerResponse, artifactId: string): Promise<void> {
  const a = await db
    .selectFrom("mock_artifact")
    .innerJoin("lead", "lead.id", "mock_artifact.lead_id")
    .select([
      "mock_artifact.path as path",
      "lead.name as leadName",
      "mock_artifact.inputs as inputs",
      "lead.address as leadAddress",
      "lead.raw as leadRaw",
    ])
    .where("mock_artifact.id", "=", artifactId)
    .executeTakeFirst();
  if (!a?.path) return send(res, 404, layout("404", "<p>Nincs ilyen mock.</p>"));
  try {
    const html = await readServableMock(a.path, a.inputs);
    // ADR-0036: the configurator UI renders in the buyer's language (persisted on the artifact).
    const lang = ((a.inputs ?? {}) as { siteData?: { lang?: string } }).siteData?.lang;
    // ADR-0443: the lead's market prices the configurator; a market that cannot price shows
    // the mock WITHOUT an order entry (fail closed) rather than another market's prices.
    const pricingRegion = await regionForArtifactOrNull(artifactId);
    if (!pricingRegion) return send(res, 200, html);
    send(
      res,
      200,
      await injectConfigurator(html, artifactId, a.leadName, {
        pricingRegion,
        ...(lang ? { lang } : {}),
        billingPrefill: leadBillingPrefill(a.leadAddress, a.leadRaw, null, pricingRegion),
      }),
    );
  } catch {
    send(res, 404, layout("404", "<p>A mock fájl nem található a lemezen.</p>"));
  }
}

/**
 * Checkout prefill from a lead (0029). The country/city facets live in lead.raw
 * (ADR-0038 stored them without a migration), so both callers read them here
 * rather than each re-deriving the shape.
 */
function leadBillingPrefill(
  address: string | null,
  raw: unknown,
  contactEmail?: string | null,
  pricingRegion?: string | null,
): BillingPrefill {
  const facets = (raw ?? {}) as { country?: string; city?: string };
  return buildBillingPrefill(
    {
      address,
      country: facets.country ?? null,
      city: facets.city ?? null,
    },
    contactEmail ?? null,
    pricingRegion ?? null,
  );
}

/**
 * ADR-0440 (kerdes-inditas): the one-click start's prefill — the business name (the trial's
 * contact name until the owner edits it), the lead's mobile in the printed form, and the
 * address the outreach mail went to (else the lead's first e-mail). The sheet shows them and
 * lets the visitor change them before the start.
 */
function askContactPrefill(leadName: string, raw: unknown, contactEmail: string | null): { name: string; phone: string; email: string } {
  const r = (raw ?? {}) as { phone?: string; email?: string; otherEmails?: string[] };
  const phone = r.phone ? normalizePhone(r.phone) : null;
  const email = (contactEmail ?? "").trim().toLowerCase() || (leadEmails(r)[0] ?? "").trim().toLowerCase();
  return { name: leadName, phone: phone ? prettyPhone(phone) : "", email };
}

/**
 * Shared order-submit handler for BOTH prospect routes: the untracked
 * /configure/:artifactId/request and the tracked /p/:token/request (which
 * binds the order to the token's prospect). Body: modules + billing_period +
 * price + domain choice (ADR-0020).
 */
/**
 * p-lap-vegleges (ADR-0453): the plan number the page posted (`plan`). Absent / null → null (the
 * address decides); a value that is not a plan number at all → "bad" (refused like a plan the
 * link does not have — the page never sends one, so it is a forged or stale request).
 */
function pickedPlanNumber(v: unknown): number | null | "bad" {
  if (v === undefined || v === null) return null;
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 9 ? v : "bad";
}

/** The artifact of the PICKED plan, resolved against the link's own plan set (listProspectPlans
 *  — the same set the ADR-0449 /v/<n>/ routes check): null = no pick, "bad" = not this link's plan. */
async function pickedPlanArtifact(
  p: { id: string; artifactId: string; artifactPath: string },
  raw: unknown,
): Promise<string | null | "bad"> {
  const n = pickedPlanNumber(raw);
  if (n === null || n === "bad") return n;
  const plans = await listProspectPlans(p.id, { artifactId: p.artifactId, artifactPath: p.artifactPath });
  return plans.find((x) => x.n === n)?.artifactId ?? "bad";
}

/**
 * ORSZÁG-RÉTEG 3/7: the legal pack an order is taken under — the lodging country's, complete —
 * plus the consumer-route rule (FR/PT: OUR dispute body must be configured for a consumer).
 */
async function orderLegalPack(
  country: string | null,
  buyerType: "individual" | "business" | null | undefined,
): Promise<{ ok: true; pack: LegalPack } | { ok: false; error: string; reason: string }> {
  // No lodging country at all = the Hungarian flow it always was (regionForLead already
  // refused an unknown market above); a known country — HU included — reads its own pack.
  if (!country) return { ok: true, pack: homeLegalPack() };
  const pack = await countryLegalPack(country);
  if (!pack) return { ok: false, error: "legal_pack_incomplete", reason: "a jogi csomag nem teljes az ország nyelvén (Bábelre vár)" };
  if (buyerType === "individual" && consumerAdrValue(country) === null) {
    return { ok: false, error: "consumer_route_closed", reason: "a fogyasztói vitarendező szerv nincs beállítva (fogyasztói út zárva)" };
  }
  return { ok: true, pack };
}

async function handleOrderRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  artifactId: string,
  prospectToken?: string,
  /** The body, when the route already read it (the stream can be read once). */
  preBody?: unknown,
): Promise<void> {
  // ALREADY-A-CUSTOMER GATE (2026-09-20) — BEFORE anything is recorded.
  // requestPayment() refuses an initial order from an existing customer, but
  // reaching that refusal through here would first write an order_intent and
  // then fire alertStuckOrder(), i.e. manufacture an operator incident out of a
  // non-problem and tell the buyer "a colleague will contact you". Nothing is
  // wrong: they already own the site. Refuse at the door and say so.
  // Keyed on the ARTIFACT so the token-less /configure path is gated too.
  // ADR-0344: a running or lapsed card-less trial is NOT refused here — its first
  // payment is the continuation (the same checkout, the trial coupon as the offer).
  const alreadyOwned = await ownedSiteForArtifact(artifactId);
  const artifactLead = alreadyOwned
    ? await db.selectFrom("mock_artifact").select("lead_id").where("id", "=", artifactId).executeTakeFirst()
    : undefined;
  const trialCont = artifactLead ? await continuableTrialForLead(artifactLead.lead_id) : null;
  if (alreadyOwned && !trialCont) {
    console.warn(
      `[console] rendelés ELUTASÍTVA: a lead már vásárolt (artifact ${artifactId}, ` +
        `állapot: ${alreadyOwned.stage}) — nincs order_intent, nincs pay-link, nincs riasztás`,
    );
    send(
      res,
      409,
      JSON.stringify({
        ok: false,
        error: "already_owned",
        stage: alreadyOwned.stage,
        siteUrl: alreadyOwned.siteUrl,
        loginUrl: alreadyOwned.loginUrl,
      }),
      "application/json",
    );
    return;
  }
  const body = (preBody !== undefined ? preBody : await readJson(req)) as {
    modules?: unknown;
    /** ADR-0322 ⑤: the preset card that was on at submit (a claim, re-checked). */
    preset?: unknown;
    billing_period?: unknown;
    price?: unknown;
    domain_type?: unknown;
    domain_name?: unknown;
    platform_label?: unknown;
    photo_rights_declared?: unknown;
    recurring_consent?: unknown;
  };
  // §A gate: the order carries the photo-rights self-declaration (possession +
  // warranty + indemnification) — without it a demo-photo site could go live.
  if (body.photo_rights_declared !== true) {
    send(res, 400, JSON.stringify({ ok: false, error: "photo_rights_declaration_required" }), "application/json");
    return;
  }
  // ADR-0088 ⑨ RECURRING MANDATE GATE: the payment we are about to start stores
  // the card for merchant-initiated renewals — without the buyer's explicit,
  // recorded consent that mandate would be taken, not given. Server-side like
  // every other checkout gate; the client tick is display-only.
  if (body.recurring_consent !== true) {
    send(res, 400, JSON.stringify({ ok: false, error: "recurring_consent_required" }), "application/json");
    return;
  }
  // BILLING GATE (0029): no valid buyer identity ⇒ no order and no pay-link.
  // Re-validated SERVER-side even though the configurator validates too — the
  // client is display-only here exactly as it is for the price below. Without
  // this the invoice fell back to lead.name + a regex-split Maps address + a
  // NULL tax number, i.e. an unusable invoice for every company buyer.
  // 3/10 (Elek HR: a Hungarian VIES message to a Croatian buyer): the messages speak the
  // buyer's language — the lead's, as the page it ordered from.
  const buyerLeadRow = await db.selectFrom("mock_artifact").select("lead_id").where("id", "=", artifactId).executeTakeFirst();
  const buyerLang = buyerLeadRow?.lead_id ? await prepareRenderLang(await langForLead(buyerLeadRow.lead_id)) : "hu";
  const buyerCheck = await validateBuyer(body as BuyerInput, {
    requireTerms: Boolean(config.termsUrl),
    lang: buyerLang,
  });
  if (!buyerCheck.ok) {
    send(
      res,
      400,
      JSON.stringify({ ok: false, error: "billing_details_invalid", fields: buyerCheck.errors }),
      "application/json",
    );
    return;
  }
  const buyer = buyerCheck.value;
  for (const flag of buyer.flags) {
    console.warn(`[console] SZÁMLÁZÁSI FIGYELMEZTETÉS (order beküldés): ${flag}`);
  }
  // Tenant-only/one-time modules (ADR-0063) cannot enter a subscription order.
  const catalogIds = new Set(MODULE_CATALOG.filter((m) => !m.tenantOnly).map((m) => m.id));
  const modules = Array.isArray(body.modules)
    ? body.modules.filter((m): m is string => typeof m === "string" && catalogIds.has(m))
    : [];
  // ⭐ ADR-0192 ④.1 — THE DEPENDENCY GATE ON THE ORDER PATH. Until now the rule
  // stood exactly where the owner was already inside (tenant admin, renewal
  // sweep) and was MISSING where the money first moves: a buyer could order the
  // Online foglalás without Árak, pay for it, and the conversion provisioned
  // precisely that — a booking calendar that cannot name a price.
  //
  // The cart is the PRIMARY path (it ticks the requirement and prices it, so the
  // confirming figure follows by itself); this is the protection, because a
  // hand-crafted POST must stop too (feedback_additive_write_is_not_a_gate).
  //
  // ⛔ REFUSAL, not completion, and not a silent drop. Completing the set here
  // would charge 2 170 for the 990 the buyer saw — the exact lie ADR-0192 ④.1
  // measured and rejected; dropping the dependent module would take away what he
  // is paying for. The three gates above (photo rights, recurring mandate,
  // billing identity) refuse the same way, on the same route.
  //
  // ⚠️ This cannot refuse a REAL buyer (ADR-0072 is not up for negotiation): the
  // configurator runtime is injected at SERVE time — measured, 0 stored mock
  // artifacts carry the `data-cit-configurator` marker — so even a months-old
  // mock link opens with today's ticking cart. The only way here is a stale tab
  // or a forged POST, and the client has a branch for the former.
  //
  // ⛔ The context is EMPTY on purpose: a prospect has no `site_unit` row at all,
  // so multiUnit is "unknown" and the conditional edge STANDS — the same reading
  // the manifest shipped to the cart. Two readings would let the cart tick a set
  // the server then refuses (feedback_one_rule_two_copies).
  //
  // The spine is folded in because it is always provisioned and the buyer cannot
  // toggle it: it may only SATISFY a requirement, never create one.
  const spineIds = MODULE_CATALOG.filter((m) => m.spine).map((m) => m.id);
  const unmet = missingRequiredModules([...modules, ...spineIds]);
  if (unmet.length) {
    console.warn(
      `[console] MODUL-FÜGGŐSÉG a rendelés beküldésén ELUTASÍTVA (ADR-0192): ` +
        `${unmet.map((i) => `${i.moduleId}→${i.requiredId}`).join(", ")} ` +
        `(beküldött: ${modules.join(",") || "—"}) — nincs order_intent, nincs pay-link`,
    );
    send(
      res,
      400,
      JSON.stringify({
        ok: false,
        error: "module_dependency_unmet",
        // What the cart has to tick, and the catalogue's sentence for WHY. One
        // source for the screen and the refusal alike.
        missing: [...new Set(unmet.map((i) => i.requiredId))],
        issues: unmet.map((i) => ({ module: i.moduleId, requires: i.requiredId, why: i.why })),
      }),
      "application/json",
    );
    return;
  }
  const billingPeriod = body.billing_period === "annual" ? "annual" : "monthly";
  // Domain choice (ADR-0020): default = platform subdomain; a custom domain
  // registered through us implies the minimum commitment.
  const domainType =
    body.domain_type === "citoviso_registered" || body.domain_type === "own"
      ? body.domain_type
      : "citoviso_sub";
  const domainName =
    typeof body.domain_name === "string" && body.domain_name.trim()
      ? body.domain_name.trim().toLowerCase().slice(0, 253)
      : null;
  // Elek B5 (ADR-0360 ⑤ / ADR-0356): with a custom domain the platform address stays, and
  // the buyer may have chosen it — a SEPARATE field (domain_name is the custom domain then).
  // Only the label is kept; the activation re-checks it (renameSiteSlug / uniqueSiteSlug).
  const platformLabel =
    typeof body.platform_label === "string" && body.platform_label.trim()
      ? slugify(body.platform_label.trim().replace(/\.citoviso\.com$/i, "")).slice(0, 63) || null
      : null;
  // SECURITY (guard-agent finding, 2026-08-01): the charged price is computed
  // SERVER-side from the ONE pricing source (pricing.ts, operator-set) — the
  // client figure is display-only; a mismatch is logged as a tamper/drift signal.
  await loadPricing();
  // ADR-0443 — THE ORDER'S REGION, resolved ONCE: the lead's country (the lodging's market)
  // → country.pricing_region; the buyer's billing country only stands in when the lead has
  // none. Every price below is in that region's currency, and the order stores both. ⛔ No
  // country row / incomplete price sheet / currency mismatch = NO order and no pay-link
  // (ADR-0437 ③): the buyer is told the order cannot be taken, the operator sees why.
  const orderLeadRow = await db.selectFrom("mock_artifact").select("lead_id").where("id", "=", artifactId).executeTakeFirst();
  let money: OrderMoney;
  try {
    money = orderLeadRow
      ? await regionForLead(orderLeadRow.lead_id, buyer.buyerCountry)
      : await regionForCountry(null, buyer.buyerCountry);
  } catch (e) {
    if (!(e instanceof OrderRegionError)) throw e;
    console.warn(`[console] rendelés ELUTASÍTVA — a piac nem árazható: ${e.message} — nincs order_intent, nincs pay-link`);
    send(res, 409, JSON.stringify({ ok: false, error: "market_not_priced", reason: e.reason }), "application/json");
    return;
  }
  const region = money.region;
  // ORSZÁG-RÉTEG 3/7 (ADR-0458): the wordings the buyer accepts come from the LODGING country's
  // legal pack (the configurator showed them). ⛔ No complete pack = no order (never the
  // Hungarian wording stamped for a foreign buyer); FR/PT without OUR consumer dispute body
  // configured = the CONSUMER route is shut, the business route is not.
  const orderLegalCountry = orderLeadRow ? await countryOfLead(orderLeadRow.lead_id) : normalizeCountryCode(buyer.buyerCountry);
  const orderLegal = await orderLegalPack(orderLegalCountry, buyer.buyerType);
  if (!orderLegal.ok) {
    console.warn(`[console] rendelés ELUTASÍTVA — ${orderLegalCountry}: ${orderLegal.reason} — nincs order_intent, nincs pay-link`);
    send(res, 409, JSON.stringify({ ok: false, error: orderLegal.error }), "application/json");
    return;
  }
  const clientPrice = typeof body.price === "number" ? Math.round(body.price) : null;
  // ADR-0088: the computed amount is the LIST price; a tracked prospect may hold
  // an offer (outreach −25% / escalation / campaign — the single largest one,
  // never stacked), and then the TRANSACTION is discounted: this order only,
  // renewals recompute from list in billing.ts.
  const listPrice =
    billingPeriod === "annual" ? computeAnnual(modules, region) : computeMonthly(modules, region);
  // ADR-0354 ("C"): the trial's continuation is priced by the TRIAL offer — the lead's
  // intro/escalation offer, pinned at trial start to the trial's last day. A lapsed
  // trial's offer is expired → list price (the deadline is real). One offer, never
  // stacked (ADR-0088 ⑥); redeemOfferForOrder burns its one use.
  const offer = trialCont
    ? await liveTrialOffer(trialCont.tenantId)
    : prospectToken
      ? await bestActiveOfferForProspectToken(prospectToken)
      : null;
  // ADR-0109: a domain through us carries a flat MONTHLY fee, and it is only
  // sellable at all above the package threshold — measured on the LIST price, so
  // a discount can never buy the entitlement (⑧). The order charges the fee for
  // its own cycle; every renewal charges it again (billing.ts). Never
  // offer-discounted: the outreach discount prices OUR service, not the
  // pass-through registrar cost.
  //
  // ⛔ Not an additive write: an ineligible package does not get a cheaper
  // domain, it gets NO domain — and since ADR-0366 no ORDER either: the buyer is
  // told and decides again (below), rather than being silently rewritten to the free
  // subdomain (feedback: additive_write_is_not_a_gate).
  //
  // ADR-0360: the fee is per ENDING and 0 when the module set is package content; an ending
  // this market does not offer is refused the same way (the buyer picks from the offered
  // ones — a forged or stale POST must not buy an unpriced name).
  const wantsOwnDomain = domainType === "citoviso_registered";
  const salesOff = await getDisabledModules();
  const pkgCtx = { modules: [...modules, ...spineIds], disabled: salesOff };
  const tldOffered = !wantsOwnDomain || (domainName !== null && offeredTldOf(domainName, region) !== null);
  const domainEligible = wantsOwnDomain && tldOffered && isDomainEligible(computeMonthly(modules, region), region, pkgCtx);
  if (wantsOwnDomain && !domainEligible) {
    console.warn(
      tldOffered
        ? `[console] saját domain ELUTASÍTVA: a csomag listaára ${computeMonthly(modules, region)} < ` +
            `${getDomainMinPackageMonthly(region)} és nem csomag-tartalom (ADR-0109 ②, ADR-0360) — a rendelés ELUTASÍTVA, a vevő újra dönt (ADR-0366)`
        : `[console] saját domain ELUTASÍTVA: a(z) ${domainName ?? "—"} végződését ezen a piacon nem kínáljuk (ADR-0360 ③) — a rendelés ELUTASÍTVA, a vevő újra dönt (ADR-0366)`,
    );
  }
  // ADR-0608: „Van már domainem / honlapom — átkötném” — free, no commitment, no fee. The name
  // must be a real, held domain (recognised again here: a forged POST must not open a thread for
  // a name nobody holds) on a market that offers the option. Refused = no order (ADR-0366).
  let ownDomain: string | null = null;
  if (domainType === "own") {
    const refuse = (reason: string) =>
      send(res, 409, JSON.stringify({ ok: false, error: "domain_refused", reason, price: offer ? applyOffer(listPrice, offer) : listPrice }), "application/json");
    if (!getOwnDomainOffered(region)) return refuse("own_not_offered");
    const { inspectOwnDomain } = await import("../domains/ownDomain.js");
    const ins = await inspectOwnDomain(domainName ?? "").catch(() => null);
    if (!ins) return refuse("own_unchecked");
    if (!ins.ok) return refuse("own_invalid");
    if (!ins.registered) return refuse("own_not_registered");
    ownDomain = ins.domain;
  }
  const effectiveDomainType = domainEligible ? domainType : ownDomain ? "own" : "citoviso_sub";
  const domainFee = domainEligible
    ? domainFeeForCycle(billingPeriod === "annual" ? 12 : 1, region, { domain: domainName, ...pkgCtx })
    : 0;
  const price = (offer ? applyOffer(listPrice, offer) : listPrice) + domainFee;
  // ⛔ ADR-0366 ① (Elek 10-11 B1) — NO SILENT FALLBACK. Both branches below used to
  // log and carry on: a refused custom domain was rewritten to the free subdomain and a
  // client/server price gap was "resolved" by charging the server figure. Measured on
  // the scratch DB: the buyer read „Fizetek — 6 430 Ft” for a custom name, was charged
  // 5 430 Ft and got the subdomain — paid for one thing, received another, nobody said
  // a word. ADR-0032: what is shown is what is charged. So: no order_intent, no
  // pay-link, and the configurator gets what it needs to show the new state and let
  // the buyer decide again (the same shape as module_dependency_unmet above).
  // The server price stays the ONLY charged figure — the refusal just makes the buyer
  // see it before paying instead of after.
  const subPrice = offer ? applyOffer(listPrice, offer) : listPrice;
  if (wantsOwnDomain && !domainEligible) {
    send(
      res,
      409,
      JSON.stringify({
        ok: false,
        error: "domain_refused",
        reason: !tldOffered ? (domainName === null ? "no_name" : "tld_not_offered") : "below_threshold",
        // What the order costs on the free subdomain the client falls back to.
        price: subPrice,
      }),
      "application/json",
    );
    return;
  }
  if (clientPrice !== null && clientPrice !== price) {
    console.warn(
      `[console] ÁR-ELTÉRÉS az order-submitnél: kliens ${clientPrice} ≠ szerver ${price} (lista ${listPrice + domainFee}) ` +
        `(modulok: ${modules.join(",") || "—"} · ${billingPeriod}) — ELUTASÍTVA, a vevő az új összeggel dönt (ADR-0366)`,
    );
    send(
      res,
      409,
      JSON.stringify({
        ok: false,
        error: "price_changed",
        price,
        // The offer the server prices with NOW (null = none / lapsed): the client re-prices
        // with it so its own figure — the one on the pay button — equals `price`.
        offer: offer ? { kind: offer.kind, percent: offer.percent, expiresAt: offer.expiresAt ? offer.expiresAt.toISOString() : null } : null,
      }),
      "application/json",
    );
    return;
  }
  // ADR-0498: a "[TESZT]" lead's order charges the provider minimum (testCharge.ts) — AFTER the
  // client-price check (the configurator shows, and the buyer accepts, the real list figure) and
  // before the twin lookup / the record, which must both see the charged amount. No domain fee and
  // no offer ride on it: the invoice would split and derive them from a price that is not charged.
  const testCharge = orderLeadRow ? await testChargeForLead(orderLeadRow.lead_id, money.currency) : null;
  const chargedPrice = testCharge ?? price;
  if (testCharge !== null) {
    console.log(
      `[console] TESZT-RENDELÉS: a(z) ${formatMinor(price, money.currency)} helyett ${formatMinor(testCharge, money.currency)} ` +
        `terhelés (a szolgáltató minimuma, ADR-0498) — az ársor változatlan`,
    );
  }
  // ADR-0498 (owner 2026-11-27): a test lead's order NEVER registers a real domain — the "own address"
  // tick is dropped here, so the order is a plain platform-address one (no registration, no hold, no
  // commitment); the registrar-side guard (provisionDomain.ts) stands behind it.
  const dropTestDomain = testCharge !== null && effectiveDomainType === "citoviso_registered";
  if (dropTestDomain) console.log(`[console] TESZT-RENDELÉS: a saját domain (${domainName ?? "—"}) nem kerül a rendelésre — teszt-lead valódi domaint nem vásárol (ADR-0498)`);
  const orderDomainType = dropTestDomain ? "citoviso_sub" : effectiveDomainType;
  // ADR-0093: operator-set commitment (pricing_config; loadPricing ran above).
  const commitmentMonths = domainEligible && !dropTestDomain ? getDomainMinCommitmentMonths(region) : null;
  // ADR-0094 ④ / ADR-0109 ④: a custom-domain order freezes the package floor AT
  // ORDER TIME — during the hűségidő the tenant may not sink below the entry
  // threshold. Now EVERY custom-domain order carries the floor (there is no
  // free/paid split any more: the threshold is the entry condition itself).
  // ADR-0360 ④: a threshold of 0 is "no threshold" — and then there is no floor either.
  const committedMinMonthly =
    domainEligible && !dropTestDomain && getDomainMinPackageMonthly(region) > 0 ? getDomainMinPackageMonthly(region) : null;
  // ⛔ ADR-0366 ⑥ (Elek 5. kör K2): two simultaneous submits (two tabs, a double tap) each
  // recorded an order AND minted a payable pay-link — the money could move twice. Per lead,
  // record → approve → pay-link now run ONE AT A TIME, and an identical, still-open first
  // purchase of the same lead is REUSED (its own pending pay-link comes back, via
  // requestPayment's pending-reuse) instead of a second one being opened. A DIFFERENT order
  // (the buyer changed the basket) still opens its own: handing back the old link would charge
  // an amount the screen no longer shows (ADR-0032).
  // ADR-0608: an own (existing) domain carries its recognised name (dropTestDomain is registered-only).
  const storedDomainName = dropTestDomain ? null : (ownDomain ?? (domainEligible || domainType === "citoviso_sub" ? domainName : null));
  const storedPlatformLabel = domainEligible || ownDomain ? platformLabel : null;
  const lockLead = await db.selectFrom("mock_artifact").select("lead_id").where("id", "=", artifactId).executeTakeFirst();
  const releaseOrderLock = await acquireOrderLock(lockLead?.lead_id ?? artifactId);
  try {
  const twin = lockLead
    ? await pendingTwinInitialOrder({
        leadId: lockLead.lead_id,
        modules,
        billingPeriod,
        price: chargedPrice,
        domainType: orderDomainType,
        domainName: storedDomainName,
        platformLabel: storedPlatformLabel,
        buyerEmail: buyer.buyerEmail,
        planArtifactId: artifactId,
      })
    : null;
  if (twin) {
    console.warn(
      `[console] ISMÉTELT BEKÜLDÉS: a(z) ${twin.orderIntentId} azonos, még függő első rendelés — ` +
        `nem nyílik új, ugyanaz a pay-link megy vissza (ADR-0366)`,
    );
  }
  const rec = twin ?? await recordOrderIntent({
    artifactId,
    modules,
    billingPeriod,
    price: chargedPrice,
    money,
    domainType: orderDomainType,
    // Elek3 B1 (ADR-0032 / ADR-0356): a freely-chosen platform subdomain is a domain NAME
    // too — dropping it here meant activation never saw the buyer's choice. A custom-domain
    // name refused for the package (or an "own" one) is NOT carried onto the free subdomain.
    domainName: storedDomainName,
    // Elek B5: next to the custom domain, the chosen platform address.
    platformLabel: domainEligible ? platformLabel : null,
    // ADR-0608: next to an own (existing) domain the chosen platform address is kept the same way.
    ...(ownDomain ? { platformLabel } : {}),
    commitmentMonths,
    committedMinMonthly,
    ...(testCharge !== null ? { domainFee: null } : { domainFee: domainFee || null }),
    photoRightsDeclared: true,
    recurringConsent: true,
    legalPack: orderLegal.pack,
    buyer,
    preset: orderPresetId(modules, body.preset, currentPresets()),
    ...(prospectToken ? { prospectToken } : {}),
    ...(offer && testCharge === null ? { offerId: offer.id, listPrice } : {}),
  });
  console.log(
    `[console] CSOMAG-IGÉNY · ${rec?.leadName ?? "?"} (lead ${rec?.leadId ?? "?"}) · ` +
      `${formatMinor(price, money.currency) || "?"}/${billingPeriod === "annual" ? "év" : "hó"} (${region})` +
      (offer ? ` (lista ${formatMinor(listPrice, money.currency)}, −${offer.percent}% ${offer.kind}-ajánlat)` : "") +
      ` · modulok: ${modules.join(", ") || "—"} · ` +
      `domain: ${domainType}${domainName ? ` (${domainName})` : ""}${commitmentMonths ? ` · ${commitmentMonths} hó elköteleződés` : ""}` +
      (domainType === "citoviso_registered"
        ? ` · domain-díj ${domainFee ? `${formatMinor(domainFee, money.currency)}/ciklus` : `${formatMinor(0, money.currency)} (csomag-tartalom, ADR-0360)`}`
        : "") +
      (prospectToken ? " · követett link" : ""),
  );
  // AUTOMATIC order→payment hand-off: issue the pay-link in the same request and
  // return it, so the configurator can send the buyer straight to checkout. From
  // there the chain is self-driving: pay → gateway webhook → activate (tenant +
  // entitlements + live site) → invoice. No operator step in the happy path.
  let payUrl: string | null = null;
  let failReason = "unknown";
  if (rec?.orderIntentId) {
    // THE BUYER'S ORDER IS THE APPROVAL (owner's decision, 2026-09-13). The
    // fulfilment gate in requestPayment() demands an 'approved' mock because
    // convertLead() cannot activate without one — but a buyer who typed their
    // billing details into THIS mock's configurator has already done what the
    // curator gate is for. Promote it here (audited, via the one curate path) so
    // the gate can never turn a paying customer away. A 'rejected' mock is NOT
    // promoted: that is an explicit human NO on the content (see data.ts).
    const promo = await approveArtifactForBuyerOrder(artifactId, rec.orderIntentId);
    if (promo.promoted) {
      console.log(
        `[console] mock JÓVÁHAGYVA a vevő rendelése által (artifact ${artifactId}, ` +
          `order ${rec.orderIntentId}) — a fizetés nem akadhat el kurátori kapun`,
      );
    } else if (promo.status !== "approved") {
      failReason = `mock_${promo.status ?? "missing"}`;
    }
    try {
      const pay = await requestPayment(rec.orderIntentId);
      payUrl = pay?.payUrl ?? null;
    } catch (e) {
      // Never fail the order on a gateway hiccup — the intent is recorded and the
      // operator can re-issue the link from the console.
      failReason = "gateway_error";
      console.error(`[console] pay-link hiba (order ${rec.orderIntentId}):`, e);
    }
    if (!payUrl) {
      // ⛔ NOT a silent dead end any more. Measured 2026-09-13: this branch showed the
      // buyer "we'll e-mail the pay-link" while no code sends one, and left the house
      // with nothing but a console.warn. The screen now says a person will be in
      // touch — and this call is what makes that sentence true.
      await alertStuckOrder({
        orderIntentId: rec.orderIntentId,
        leadName: rec.leadName ?? null,
        amountHuf: chargedPrice ?? null,
        currency: money.currency,
        billingPeriod,
        buyerEmail: buyer.buyerEmail,
        reason: failReason,
      });
      // Owner's decision, 2026-09-25: the buyer gets the same story in their inbox
      // — proof of the order and how to reach us — not only on a screen they may
      // already have closed.
      await sendOrderReceivedMail(rec.orderIntentId);
    }
  }
  send(
    res,
    200,
    JSON.stringify({ ok: true, ...(payUrl ? { payUrl } : { pending: true }) }),
    "application/json",
  );
  } finally {
    releaseOrderLock();
  }
}

/**
 * ADR-0366 ⑥ — one order submit per lead at a time (in-process: one console process
 * serves every order route). Resolves to the release function; the next waiter of the
 * same key runs only after it.
 */
const orderLocks = new Map<string, Promise<void>>();
async function acquireOrderLock(key: string): Promise<() => void> {
  const prev = orderLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const mine = new Promise<void>((r) => (release = r));
  const chained = prev.then(() => mine);
  orderLocks.set(key, chained);
  await prev;
  return () => {
    release();
    if (orderLocks.get(key) === chained) orderLocks.delete(key);
  };
}

/**
 * ADR-0443: the pricing region of the lead behind a mock artifact, or null when that market
 * cannot price (no country row, incomplete price sheet) — the configurator's side endpoints
 * then offer nothing rather than another market's endings.
 */
async function regionForArtifactOrNull(artifactId: string): Promise<string | null> {
  const a = await db.selectFrom("mock_artifact").select("lead_id").where("id", "=", artifactId).executeTakeFirst();
  if (!a) return null;
  // ORSZÁG-RÉTEG 3/7 (ADR-0111 + ADR-0458): the CONFIGURATOR is part of the conversion path —
  // a lodging whose market is shut (not approved, or its legal pack not complete in the
  // country's language) gets the mock WITHOUT an order entry, like a market that cannot price.
  // Every configurator entry (/configure, /p/<t>, /folytatas) reads this one function.
  const gate = await marketGate((await countryOfLead(a.lead_id)) ?? null);
  if (!gate.open) {
    console.warn(`[console] konfigurátor: a(z) ${gate.country ?? "?"} piac zárva — ${gate.reasons.join("; ")} — rendelés-belépő nélkül`);
    return null;
  }
  try {
    const m = await regionForLead(a.lead_id);
    // ORSZÁG-RÉTEG 3/9 (ADR-0461): the browser cart formats MINOR units since 3/2 (7303b48f —
    // cit-configurator.js fmt → CitMoney.formatMinor, the Barion Pixel through pxAmt), so a
    // currency with minor digits (EUR, CZK…) gets its cart like HUF. The 3/1 stopgap that
    // withheld it (ADR-0443) outlived its patch and left every euro market without an order entry.
    return m.region;
  } catch (e) {
    if (e instanceof OrderRegionError) {
      console.warn(`[console] konfigurátor: ${e.message}`);
      return null;
    }
    throw e;
  }
}

/**
 * HR végpróba 2026-11-22 (Elek IT): the language of a BUYER-side visitor we cannot tie to a lead or
 * an order (an unknown pay reference, a stale link). `?l=` / `?lang=` first, then the browser's
 * Accept-Language — only a language some country row speaks; anything else → null (the caller keeps
 * its Hungarian default, so a Hungarian visitor sees exactly what they saw before).
 */
async function visitorLang(req: http.IncomingMessage, url: URL): Promise<string | null> {
  const known = new Set(allCountriesSync().map((c) => c.defaultLang));
  const asked = (url.searchParams.get("l") ?? url.searchParams.get("lang") ?? "").trim().toLowerCase();
  let lang: string | null = known.has(asked) ? asked : null;
  if (!lang) {
    for (const part of String(req.headers["accept-language"] ?? "").split(",")) {
      const tag = part.split(";")[0]!.trim().toLowerCase().split("-")[0]!;
      if (tag && known.has(tag)) {
        lang = tag;
        break;
      }
    }
  }
  if (lang && lang !== "hu") await loadPack(lang).catch(() => null);
  return lang;
}

/** A buyer-side „no such page” in the visitor's language, without the console chrome (Hungarian
 *  visitor → the same text as before). */
async function buyerNotFound(req: http.IncomingMessage, url: URL): Promise<string> {
  const vl = (await visitorLang(req, url)) ?? DEFAULT_LANG;
  return layout("404", `<p>${T(vl, "Nincs ilyen oldal.")}</p>`, { chrome: false, lang: vl });
}

/** The buyer-side paths a lead or customer reaches without an operator login. */
const BUYER_PATH = /^\/(p|pay|configure|mock|site)\//;

/** Neutral page after unsubscribe (no tracking, no sell). ADR-0322 ④/B: UNDER the
 *  confirmation, the same one-tap question as everywhere — a plain POST form (works
 *  without JS), optional, no beacon, no offer. */
function unsubscribedPage(token: string, lang: string): string {
  // ORSZÁG-RÉTEG 3/7: a non-Hungarian lead reads this page from its country's legal pack
  // (until now it was Hungarian for everyone); the Hungarian page below is unchanged.
  if (lang !== "hu") {
    const L = (hu: string): string => legalTextForLang(lang, hu);
    return layout(
      L(UNSUBSCRIBE_TEXT_V1.doneTitle),
      `<div class="panel" style="max-width:480px;margin:48px auto;text-align:center">` +
        `<h2>${L(UNSUBSCRIBE_TEXT_V1.doneHeading)}</h2><p class="mut">${L(UNSUBSCRIBE_TEXT_V1.done)}</p>` +
        `${feedbackFormHtml(token, "unsubscribe", lang)}</div>`,
      { chrome: false, lang },
    );
  }
  return layout(
    "Leiratkozva",
    `<div class="panel" style="max-width:480px;margin:48px auto;text-align:center">
       <h2>Leiratkozott</h2>
       <p class="mut">Nem keressük többé ezzel az ajánlattal, és a megtekintési adatok rögzítését
       leállítottuk. Ha mégis érdekli a saját weboldala, írjon nekünk bátran.</p>
       ${feedbackFormHtml(token, "unsubscribe", lang)}</div>`,
    { chrome: false },
  );
}

/** Serve a provisioned site's private preview by its opaque token (noindex is
 *  baked into the snapshot at provisioning time). */
async function serveSite(res: http.ServerResponse, token: string): Promise<void> {
  const s = await getSiteByToken(token);
  if (!s?.path) return send(res, 404, layout("404", "<p>Nincs ilyen oldal.</p>"));
  try {
    const html = await readFile(s.path, "utf8");
    send(res, 200, html);
  } catch {
    send(res, 404, layout("404", "<p>Az oldal-pillanatkép nem található.</p>"));
  }
}

async function handle(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const path = url.pathname;
  const method = req.method ?? "GET";

  // The automatic /favicon.ico probe 404-ed on every load — a standing console
  // error under every green test step (Elek H2). The mark SVG serves as icon;
  // the layout also declares it via <link rel="icon"> for modern browsers.
  if (method === "GET" && path === "/favicon.ico") {
    try {
      // The one brand source (ADR-0236): the LIGHT E4 — the browser tab is light.
      const svg = faviconSvg();
      res.writeHead(200, { "content-type": "image/svg+xml", "cache-control": "max-age=86400" });
      res.end(svg);
      return;
    } catch {
      return send(res, 404, "not found", "text/plain; charset=utf-8");
    }
  }
  // Installable console app (2026-11-19, src/ui/pwa.ts): manifest, service worker, icons.
  // BEFORE the auth gate — Chrome fetches the manifest and its icons without cookies.
  if (await servePwa("console", method, path, res)) return;
  // ── Design core static files (ADR-0021: one central CSS for all surfaces). ──
  //
  // ⛔ `runtime` IS BENNE (2026-09-15, ADR-0172): a süti-sáv stíluslapja és
  // betöltője a `public/assets/runtime/`-ban él, és a konzol MÉRTEN 303-at
  // (login-redirect) adott rájuk — vagyis a fizetés-lapra kitett sáv CSUPASZ
  // lett volna, a Pixel pedig el sem indult volna. Élesben az nginx a `/assets/`-et
  // a public szerverre viszi, tehát a hiba ott nem látszott volna — de a szabályt
  // nem bízzuk egy proxy-sorra: a lapot kiszolgáló processz szolgálja ki azt is,
  // ami nélkül a lap hazudik. Ez a szakasz az AUTH-KAPU ELŐTT van, tehát a két
  // fájl bejelentkezés nélkül is elérhető — ahogy a sávnak kell.
  // `stock/<category>/<file>` and `stock/styled/<style>/<file>`: the mock's illustrations (engine/stock.ts) — the
  // mock served from /mock/ and /configure/ must show them wherever nginx sends /assets/ here (dev, admin.citoviso.com).
  const publicAsset = method === "GET" ? consolePublicAsset(path) : null;
  if (publicAsset) {
    const file = publicAsset;
    try {
      const type = path.endsWith(".css")
        ? "text/css; charset=utf-8"
        : path.endsWith(".svg")
          ? "image/svg+xml"
          : path.endsWith(".js")
            ? "text/javascript; charset=utf-8"
            : path.endsWith(".jpg") || path.endsWith(".jpeg")
              ? "image/jpeg"
              : path.endsWith(".png")
                ? "image/png"
                : path.endsWith(".mp3")
                  ? "audio/mpeg"
                  : "application/octet-stream";
      // Read BEFORE writing the head: a missing file (e.g. a retired stock image an old mock still
      // references) must answer 404, not throw after the 200 head and crash the whole console.
      const bytes = await readFile(file);
      res.writeHead(200, { "content-type": type, "cache-control": "max-age=300" });
      res.end(bytes);
      return;
    } catch {
      return send(res, 404, "not found", "text/plain; charset=utf-8");
    }
  }

  // ── Operator login (control-plane realm, ADR-0021) ──────────────────────────
  // Elek IT S-1 (2026-10-14): a state-changing request from another origin is refused — before
  // the operator login and every /p/, /pay/, /configure/ and console route.
  const refused = crossOriginRefusal(req, path);
  if (refused) {
    console.warn(`[csrf] elutasítva: ${method} ${path} — ${refused}`);
    res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
    res.end("Forbidden: cross-origin request");
    return;
  }
  const publicLoginUrl = `${config.publicSiteUrl.replace(/\/+$/, "")}/login`;
  if (path === "/login") {
    if (method === "GET") return send(res, 200, operatorLoginPage(null, publicLoginUrl));
    if (method === "POST") {
      // ADR-0277: failed-attempt throttle per IP, checked BEFORE the password.
      if (loginLocked("operator", req)) {
        return send(
          res,
          429,
          operatorLoginPage(
            T(consoleLang(), "Túl sok sikertelen belépési kísérlet. Próbáld újra 10 perc múlva."),
            publicLoginUrl,
          ),
        );
      }
      const form = await readBody(req);
      const id = await authenticateOperator(form.get("username") ?? "", form.get("password") ?? "");
      if (!id) {
        recordLoginFailure("operator", req);
        return send(
          res,
          200,
          operatorLoginPage(
            "Hibás felhasználónév vagy jelszó. (Ügyfélként nem itt, hanem a honlapon tudsz belépni.)",
            publicLoginUrl,
          ),
        );
      }
      setOperatorSession(res, id);
      return redirect(res, "/");
    }
  }
  if (method === "GET" && path === "/login/help") {
    return send(res, 200, operatorLoginHelpPage(publicLoginUrl));
  }
  if (method === "GET" && path === "/logout") {
    clearOperatorSession(res);
    return redirect(res, "/login");
  }
  // ADR-0067 ③: the operator picks their OWN console language. Stored on the
  // account (0037), so it follows them to any browser — a per-session choice would
  // quietly reset and read as a bug.
  if (method === "POST" && path === "/operator/lang") {
    const op = await currentOperator(req);
    if (!op) return redirect(res, "/login");
    const form = await readBody(req);
    const wanted = String(form.get("lang") ?? "");
    if (!uiLangs().includes(wanted)) return redirect(res, req.headers.referer ?? "/");
    await db
      .updateTable("operator_user")
      .set({ lang: wanted })
      .where("id", "=", op.operatorUserId)
      .execute();
    setConsoleLang(wanted);
    // Start the pack NOW (the switch is when the operator expects the change) — but in the
    // BACKGROUND (ADR-0411). Measured 2026-10-27: awaiting a full translation here held
    // the request for minutes, the browser gave up, and every reload started another run.
    // Until the pack lands the console shows a „készül” notice and Hungarian text.
    await prepareRenderLang(wanted);
    return redirect(res, req.headers.referer ?? "/");
  }

  // ── AUTH GATE: everything is operator-only EXCEPT the prospect/tenant/payment
  // surfaces that outsiders must reach by design. Network trust (Tailscale) is
  // NOT the auth model — this console must survive public hosting.
  const isPublicPath =
    path.startsWith("/p/") || // tracked outreach links (prospect)
    path.startsWith("/pay/") || // pay pages + gateway webhook
    path.startsWith("/configure/") || // prospect configurator + order submit
    path.startsWith("/site/") || // provisioned site preview (token)
    path.startsWith("/admin/") || // tenant token page (data plane)
    LEGAL_PATHS.has(path);
  // ADR-0363 (Elek IT-kör B1): the gate reads the operator row — a deleted operator or a
  // session older than the last password change is sent to /login, not just a bad signature.
  if (!isPublicPath && !(await verifyOperatorSession(req))) {
    return redirect(res, "/login");
  }
  // ADR-0573 ②: a quality colleague's account (role 'qa') reaches only its own endpoints and the plans it judges —
  // never the owner's approval page or any other console surface: the measurement is blind, and a judge decides
  // nothing about what goes out.
  if (!isPublicPath && !path.startsWith("/qa-itelet") && !path.startsWith("/mock/") && !path.startsWith("/assets/") && path !== "/logout") {
    const op = await currentOperator(req);
    if (op?.role === "qa") return send(res, 403, JSON.stringify({ ok: false, error: "qa_only" }), "application/json");
  }
  // A console WRITE may change a lead the /leads list shows: once it is answered, the list's row
  // snapshot is dropped, so the next list is read fresh (data.ts LEAD_ROWS_SNAPSHOT_KEY, 2026-12-14).
  if (method !== "GET" && method !== "HEAD") res.once("finish", invalidateLeadRows);
  // The sidebar's counts (nav.ts marks) — one cached read per operator request, so
  // every screen's frame shows the same numbers the module dashboards do.
  if (!isPublicPath) setConsoleNav(await getNavNumbers());
  // Today's mock AI spend for the header pill (display only — the generate gate reads fresh).
  if (!isPublicPath) setConsoleAi(await getAiSpend());
  // ── KINEK SZÓL EZ A LAP (ld. src/server/consent.ts) ──────────────────────────
  // A fenti lista azt mondja meg, KI ÉRHETI EL; ez azt, KINEK SZÓL — és a kettő
  // NEM ugyanaz. A kívülről elérhető hat útvonalból három a tenant VENDÉGÉNEK
  // szóló szállás-oldalt adja ki (vagy annak bemutató-változatát), három pedig a
  // MI vevőnknek szól. Ez a sor dönti el, hová kerül a süti-sáv és a Pixel.
  markAudience(res, consoleAudience(path));

  // POST /replies/<id>/answered | /undo — „Megválaszoltam" / „Visszavonás" on the home's
  // replies block (ADR-0339). Who = the signed-in operator; back to the same conversation.
  {
    const m = method === "POST" ? path.match(/^\/replies\/([0-9a-f-]{36})\/(answered|undo)$/) : null;
    if (m) {
      const op = await currentOperator(req);
      if (!op) return redirect(res, "/login");
      const form = await readBody(req);
      const ok = m[2] === "answered" ? await markAnswered(m[1]!, op.displayName) : await unmarkAnswered(m[1]!);
      if (!ok) return send(res, 404, layout("404", `<p>${T(consoleLang(), "Nincs ilyen válasz.")}</p>`));
      // The sidebar count is cached for 15 s, the block on the redirect target is not —
      // without this the menu kept the old number while the block had already moved (README ⑥).
      resetNavCountsCache();
      const all = form.get("f") === "all" ? "&replies=all" : "";
      return redirect(res, `/?reply=${m[1]}${all}#replies`);
    }
  }
  // POST /replies/<id>/block | /unblock — „Elutasító / nem érintett — ne keressük” (ADR-0421):
  // the lead's block mark with a reason; from then on nothing goes to it (partner sheet, answers).
  {
    const m = method === "POST" ? path.match(/^\/replies\/([0-9a-f-]{36})\/(block|unblock)$/) : null;
    if (m) {
      const op = await currentOperator(req);
      if (!op) return redirect(res, "/login");
      const form = await readBody(req);
      const id = m[1]!;
      const leadId = await replyLeadId(id);
      if (!leadId) return send(res, 404, layout("404", `<p>${T(consoleLang(), "Nincs ilyen válasz.")}</p>`));
      if (m[2] === "block") {
        const r = await blockLeadContact(leadId, String(form.get("reason") ?? ""), op.displayName);
        replyNotices.set(id, r.ok ? { kind: "blocked", detail: null, at: null } : { kind: "failed", detail: r.problem ?? null, at: null });
      } else {
        await unblockLeadContact(leadId);
        replyNotices.set(id, { kind: "unblocked", detail: null, at: null });
      }
      resetNavCountsCache();
      const all = form.get("f") === "all" ? "&replies=all" : "";
      return redirect(res, `/?reply=${id}${all}#replies`);
    }
  }
  // POST /replies/<id>/erase — „Törlés-kérés” (brief torles-keres-gomb, 2026-12-28): the lead and its twins lose their
  // mocks, files and caches, and get the block mark; the written confirmation is the operator's next step (not sent here).
  {
    const m = method === "POST" ? path.match(/^\/replies\/([0-9a-f-]{36})\/erase$/) : null;
    if (m) {
      const op = await currentOperator(req);
      if (!op) return redirect(res, "/login");
      const form = await readBody(req);
      const id = m[1]!;
      const { eraseOnRequest } = await import("../replies/erasure.js");
      const r = await eraseOnRequest(id, op.displayName);
      if (!r.ok && !r.leads.length) return send(res, 404, layout("404", `<p>${T(consoleLang(), "Nincs ilyen válasz.")}</p>`));
      replyNotices.set(
        id,
        r.ok
          ? { kind: "erased", detail: T(consoleLang(), "{n} lead · {m} bemutató oldal · {f} fájl törölve", { n: r.leads.length, m: r.artifacts, f: r.files }), at: null }
          : { kind: "failed", detail: r.problem ?? null, at: null },
      );
      resetNavCountsCache();
      const all = form.get("f") === "all" ? "&replies=all" : "";
      return redirect(res, `/?reply=${id}${all}#replies`);
    }
  }
  // POST /replies/<id>/send — „Elküldöm" (ADR-0340, plan valaszok-valasz ③④⑦⑦b⑧): the
  // operator's answer on the reply's own channel; inside the weekday window it goes now,
  // outside it is queued for the next opening. POST /replies/<id>/suggest — Poe's
  // „Javasolt válasz" through the console form with the `poe` account (no back-door API).
  {
    const m = method === "POST" ? path.match(/^\/replies\/([0-9a-f-]{36})\/(send|suggest)$/) : null;
    if (m) {
      const op = await currentOperator(req);
      if (!op) return redirect(res, "/login");
      const form = await readBody(req);
      const id = m[1]!;
      if (m[2] === "send") {
        // 0167: the operator writes in their console language; another-language conversation → Bábel translates back.
        const out = await sendAnswer(id, { text: form.get("text") ?? "", subject: form.get("subject") ?? "" }, op.displayName, new Date(), consoleLang());
        replyNotices.set(id, { kind: out.status, detail: out.ok ? null : out.message, at: out.scheduledFor ?? null });
      } else {
        const err = await saveSuggestion(
          id,
          { text: form.get("text") ?? "", subject: form.get("subject") ?? "", basis: form.get("basis") ?? "" },
          op.displayName,
        );
        replyNotices.set(id, err ? { kind: "failed", detail: err, at: null } : { kind: "suggested", detail: null, at: null });
      }
      resetNavCountsCache();
      const all = form.get("f") === "all" ? "&replies=all" : "";
      return redirect(res, `/?reply=${id}${all}#replies`);
    }
  }
  // POST /replies/<id>/untranslate — the operator takes an answer back while Bábel has not
  // translated it yet (0167, plan valasz-visszaforditas): it stays as a failed send with its text.
  {
    const m = method === "POST" ? path.match(/^\/replies\/([0-9a-f-]{36})\/untranslate$/) : null;
    if (m) {
      const op = await currentOperator(req);
      if (!op) return redirect(res, "/login");
      const form = await readBody(req);
      const id = m[1]!;
      const ok = await cancelAnswerTranslation(id);
      replyNotices.set(id, ok ? { kind: "untranslated", detail: null, at: null } : { kind: "failed", detail: T(consoleLang(), "Már nem vonható vissza — Bábel közben lefordította."), at: null });
      const all = form.get("f") === "all" ? "&replies=all" : "";
      return redirect(res, `/?reply=${id}${all}#replies`);
    }
  }
  // POST /replies/<id>/translate — Bábel lays one translation down (plan orszag-szuro-forditas ⑫,
  // ADR-0412: the code translates nothing). Only his own `babel` account: an operator's typed
  // text is not a translation the dashboard may label „Bábel”.
  {
    const m = method === "POST" ? path.match(/^\/replies\/([0-9a-f-]{36})\/translate$/) : null;
    if (m) {
      const op = await currentOperator(req);
      if (!op) return redirect(res, "/login");
      const form = await readBody(req);
      const id = m[1]!;
      const err =
        op.username !== BABEL_USERNAME
          ? T(consoleLang(), "Fordítást csak Bábel tehet le (a saját fiókjával).")
          : form.get("part") === "answer"
            ? // 0167: the operator's answer in the conversation's language — it goes out from here.
              await layAnswerTranslation(id, { lang: form.get("lang") ?? "", hash: form.get("hash") ?? "", text: form.get("text") ?? "" })
            : await saveTranslation(id, { part: form.get("part") ?? "", lang: form.get("lang") ?? "", hash: form.get("hash") ?? "", text: form.get("text") ?? "" }, op.displayName);
      replyNotices.set(id, err ? { kind: "failed", detail: err, at: null } : { kind: "translated", detail: null, at: null });
      const all = form.get("f") === "all" ? "&replies=all" : "";
      return redirect(res, `/?reply=${id}${all}#replies`);
    }
  }
  // GET /replies/<id>/suggestion — the editor's poll while the operator writes their own
  // answer: Poe's suggestion as JSON once it lands (README ⑥ — OFFERED, never written over).
  {
    const m = method === "GET" ? path.match(/^\/replies\/([0-9a-f-]{36})\/suggestion$/) : null;
    if (m) {
      const s = await getReplySuggestion(m[1]!, consoleLang());
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify(s ? { text: s.text, subject: s.subject } : null));
      return;
    }
  }
  // GET /replies/<id>/pending — the dashboard's poll while a send of this reply shows
  // „Sorban”: once it settles (sent / failed) the page reloads to show the outcome.
  {
    const m = method === "GET" ? path.match(/^\/replies\/([0-9a-f-]{36})\/pending$/) : null;
    if (m) {
      const pending = await replyHasPendingSend(m[1]!);
      if (!pending) resetNavCountsCache();
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ pending }));
      return;
    }
  }
  // ADR-0430 — the dashboard's „Messenger-út” block: POST /messenger/kapcsolo (on=1|0) switches the
  // messenger path, POST /messenger/fek releases the automatic brake. GET /messenger/kep/<id> serves
  // the image a queue row carried (the replies conversation and the lead card show what went out).
  if (method === "POST" && (path === "/messenger/kapcsolo" || path === "/messenger/fek")) {
    const op = await currentOperator(req);
    if (!op) return redirect(res, "/login");
    const form = await readBody(req);
    const m = await import("../mms/messenger.js");
    if (path === "/messenger/kapcsolo") await m.setMessengerEnabled(form.get("on") === "1");
    else await m.releaseBrake();
    return redirect(res, "/#messenger");
  }
  {
    const k = method === "GET" ? /^\/messenger\/kep\/([0-9a-f-]{36})$/i.exec(path) : null;
    if (k) {
      const buf = await mmsOutboxImage(k[1]!);
      if (!buf) return send(res, 404, "nincs ilyen kép", "text/plain; charset=utf-8");
      res.writeHead(200, { "Content-Type": "image/jpeg", "Content-Length": buf.length, "Cache-Control": "private, max-age=3600" });
      res.end(buf);
      return;
    }
  }
  // GET / — Irányítópult; GET /hub/<id> — a module's own dashboard (linear-shell README ④⑤).
  // Both render from ONE data object, so a number on the home and on the module page
  // can never disagree.
  if (method === "GET" && (path === "/" || path.startsWith(HUB_PREFIX))) {
    // ONE ROUND TRIP, NOT TEN IN A ROW (owner 2026-11-26 „kurva lassú”): measured on the VPS the
    // sources ran in series, 35 s for the dashboard. They are independent → in parallel; the three
    // heavy, read-only aggregates (funnel, open-per-channel, lead stock) are served from a
    // stale-while-revalidate cache (swrCache.ts, ≤ 60 s old). The operator's own blocks (replies,
    // finance, freshness, module switches) stay live.
    const stockRaw = url.searchParams.get("days");
    const stockDays: StockPreset = isStockPreset(stockRaw) ? stockRaw : "0";
    const stockPeriod = reportPeriod(stockDays, null, null, new Date(), "0");
    const [op, r, fin, dis, stale, replies, noLoginTrials, messenger, openChannels, stock, outreachP] = await Promise.all([
      currentOperator(req),
      swr("hub.funnel", HUB_CACHE_TTL_MS, getFunnelReport),
      getFinanceCounts(),
      getDisabledModules(),
      // Is this console even running today's code? (2026-09-08 silent-staleness fix)
      getTreeFreshness(),
      getRepliesBlock(),
      loadNoLoginTrials(),
      // ADR-0430: the „Messenger-út” block (switch, brake, today's count, 7-day rates).
      import("../mms/messenger.js").then((m) => m.messengerStats()),
      // „Megnyitás csatornánként” (owner, 2026-11-13, plan „B”): its own Ma · 7 nap · Összes.
      swr("hub.openChannels", HUB_CACHE_TTL_MS, () => import("./openChannels.js").then((m) => m.getOpenChannels())),
      // Lead-állomány + the period chip (owner, 2026-11-12): default „Összes”, like the CRM card it replaces.
      getLeadStock(stockPeriod),
      // The period's outreach numbers (6,3 s in production, 2026-12-14): a background snapshot per period chip.
      swr(`hub.outreachP.${stockDays}`, HUB_CACHE_TTL_MS, () => outreachInPeriod(reportPeriod(stockDays, null, null, new Date(), "0"))),
    ]);
    const data: HubData = {
      r,
      scrapeRunning: (await getScrapeJob()).running,
      operatorName: op?.displayName ?? "operátor",
      fin,
      sales: { on: MODULE_CATALOG.length - dis.size, all: MODULE_CATALOG.length },
      stale,
      replies,
      noLoginTrials,
      messenger,
      openChannels,
      stock,
      stockDays,
      outreachP,
      repliesQuery: {
        filter: url.searchParams.get("replies") === "all" ? "all" : "open",
        channel: (["email", "sms", "viber", "whatsapp"] as const).find((c) => c === url.searchParams.get("ch")) ?? "all",
        reply: url.searchParams.get("reply"),
        notice: takeReplyNotice(url.searchParams.get("reply")),
        // Poe's suggestion form shows only to the copy curator's own account — the
        // operator's screen stays the approved plan (ADR-0340).
        suggestForm: op?.username === POE_USERNAME,
        // Bábel's translation form — only on the translator's own account (ADR-0412).
        translateForm: op?.username === BABEL_USERNAME,
      },
    };
    if (path === "/") return send(res, 200, dashboardPage(data));
    const page = modulePage(path.slice(HUB_PREFIX.length), data);
    return page ? send(res, 200, page) : send(res, 404, layout("404", `<p>${T(consoleLang(), "Nincs ilyen modul.")}</p>`));
  }
  // GET /help — searchable knowledge base (ADR-0045/e §J), help-center layout
  // (approved plan: design-refs/console/help-center). TWO-TIER model (owner
  // decree, 2026-09-01): the internal user sees ALL guides — the operator set
  // AND the tenant set (support means seeing what the customer sees). Behind
  // the auth gate above; the tenant surface stays tenant-only in public.ts.
  if (method === "GET" && path === "/help") {
    const entries = loadKbEntries();
    const topic = url.searchParams.get("topic");
    const q = url.searchParams.get("q") ?? "";
    const open = topic ? pickKbEntry(entries, topic) : null;
    const topicsOf = (audience: "operator" | "tenant") =>
      filterKbEntries(entries.filter((e) => e.audience === audience), q).map((e) => ({
        id: e.id,
        title: e.title,
        snippet: e.snippet,
        category: e.category,
      }));
    return send(
      res,
      200,
      helpPage({
        operatorTopics: topicsOf("operator"),
        tenantTopics: topicsOf("tenant"),
        open: open
          ? {
              id: open.id,
              title: open.title,
              html: renderKbBody(open.body, `/help/${open.id}/`),
              updated: open.updated,
            }
          : null,
        query: q,
      }),
    );
  }
  // GET /help/<id>/assets/… — KB screenshots (§J.26): repo-sourced, path-fenced
  // (kbAssetPath refuses escapes), operator-gated by the auth gate above.
  const kbAsset = /^\/help\/([a-z0-9-]+)\/(assets\/[A-Za-z0-9_./-]+\.(?:png|jpe?g|webp))$/.exec(
    path,
  );
  if (method === "GET" && kbAsset) {
    const abs = kbAssetPath(kbAsset[1]!, kbAsset[2]!);
    if (!abs) return send(res, 404, "Nincs ilyen kép.", "text/plain; charset=utf-8");
    try {
      const buf = await readFile(abs);
      res.writeHead(200, {
        "content-type": abs.endsWith(".png")
          ? "image/png"
          : abs.endsWith(".webp")
            ? "image/webp"
            : "image/jpeg",
        "cache-control": "private, max-age=3600",
      });
      res.end(buf);
      return;
    } catch {
      return send(res, 404, "Nincs ilyen kép.", "text/plain; charset=utf-8");
    }
  }
  // ── Owner approval of the single-pass chain's MEHET leads (owner 2026-11-06) ──
  // GET /jovahagyas[?lead=] — left the waiting list, right the whole site of one lead.
  // POST /jovahagyas/:lead (d=mehet|nem) — back on the queue or cancelled, then the next lead.
  // ?tab=nemnezte[&id=] — ADR-0430: messenger outreach unseen for 3 days (approved plan
  // design-refs/console/messenger-felulet): „Mehet MMS + SMS-ben is” / „Nem kell”.
  if (method === "GET" && path === "/jovahagyas") {
    const op = await currentOperator(req);
    if (!op) return redirect(res, "/login");
    const { getMessengerConfig, notSeenList } = await import("../mms/messenger.js");
    const { fixLetterCounts } = await import("../outreach/fixLetter.js");
    const { dispatchQueueCount, listDispatchQueue, dispatchQueuePage } = await import("./approvalQueue.js");
    const { nonOpenerReplanCounts } = await import("../outreach/nonOpenerReplan.js");
    const [items, notSeen, cfg, fixCounts, queued, nonopener] = await Promise.all([
      cachedPendingApprovals(),
      notSeenList(),
      getMessengerConfig(),
      fixLetterCounts(),
      dispatchQueueCount(),
      // the table arrives with migration 0187 — a console ahead of it shows no tab rather than failing the page
      nonOpenerReplanCounts().catch(() => ({ ready: 0, total: 0 })),
    ]);
    // Owner 2026-12-02: the „Kiküldési sor” tab — approved, not yet sent, each withdrawable.
    if (url.searchParams.get("tab") === "sor") {
      const queue = await listDispatchQueue();
      return send(res, 200, dispatchQueuePage(queue, url.searchParams.get("lead"), url.searchParams.get("ok") ?? "", { cfg, waiting: items.length, notSeen: notSeen.length, fix: fixCounts, nonopener }));
    }
    // the non-opener re-plan's tab (nonOpenerReplan.ts): old and new plans side by side, Mehet / Nem
    if (url.searchParams.get("tab") === "nemnyito") {
      const { listNonOpenerReplans } = await import("../outreach/nonOpenerReplan.js");
      const { nonOpenerReplanPage } = await import("./approvalQueue.js");
      const rows = await listNonOpenerReplans();
      return send(res, 200, nonOpenerReplanPage(rows, url.searchParams.get("id"), url.searchParams.get("ok") ?? "", { cfg, waiting: items.length, notSeen: notSeen.length, fix: fixCounts, counts: nonopener, queued }));
    }
    // ADR-0508: the correction letter's tab (approved plan design-refs/console/javito-level)
    if (url.searchParams.get("tab") === "javito") {
      const { listFixLetters, fixLetterPreview, planReviewed } = await import("../outreach/fixLetter.js");
      const { fixLetterPage } = await import("./approvalQueue.js");
      const fixes = await listFixLetters();
      const sel = url.searchParams.get("id");
      const cur = fixes.find((f) => f.id === sel) ?? fixes.find((f) => f.status === "ready") ?? fixes[0] ?? null;
      const letter = cur?.prospectId ? await fixLetterPreview(cur.prospectId).catch(() => null) : null;
      const reviewed = await planReviewed(cur?.newPlans[0]?.id ?? null);
      return send(res, 200, fixLetterPage(fixes, cur?.id ?? null, url.searchParams.get("ok") ?? "", { cfg, waiting: items.length, notSeen: notSeen.length, counts: fixCounts, letter, reviewed, queued, nonopener }));
    }
    if (url.searchParams.get("tab") === "nemnezte") {
      return send(res, 200, notSeenPage(notSeen, url.searchParams.get("id"), url.searchParams.get("ok") ?? "", { cfg, waiting: items.length, queued, nonopener }));
    }
    // The list filter rides in the URL (owner 2026-11-29): the lead on the right is one the filtered list shows.
    const filter = approvalFilterOf(url.searchParams);
    const cur = selectedApproval(items, url.searchParams.get("lead"), filter);
    // The owner is looking at this lead and its number is not checked yet: the phone checks it
    // before the backlog (owner 2026-11-08: „ha frissítem az adatokat … nem frissül a folyamat”).
    if (cur?.mobile && cur.channel.channel === "check") {
      const { requestPresence } = await import("../mms/messenger.js");
      await requestPresence(cur.mobile);
    }
    // One draft build per lead, kept briefly; the next two leads are prepared meanwhile (owner 2026-11-28).
    const view = cur ? await approvalView(cur) : { panel: "", letter: null };
    // ADR-0537 „Hibás” marks: the „Javítás alatt” list, the leads back after a fix, the photos of the plan on show,
    // the undo of the mark just made (?hb=<mark>) and a refused mark's reason (?hberr=none|other|reason:<part>).
    const { listFixMarks, fixedMarksFor, planPhotos } = await import("../outreach/fixMark.js");
    const [marks, fixed, photos] = await Promise.all([
      listFixMarks(new Set(items.map((i) => i.leadId))).catch(() => []),
      fixedMarksFor(items.map((i) => i.leadId)).catch(() => new Map()),
      cur ? planPhotos(cur.mainId).catch(() => ({ hero: null, photos: [] as string[] })) : Promise.resolve({ hero: null, photos: [] as string[] }),
    ]);
    const hb = url.searchParams.get("hb");
    const undoMark = hb ? marks.find((m) => m.id === hb && m.status === "waiting") : undefined;
    const undoAlso = undoMark ? (await (await import("../outreach/fixMark.js")).sharedHeroFollowers(undoMark.id).catch(() => [])).length : 0;
    const hberr = url.searchParams.get("hberr");
    if (cur) {
      const shown = filteredApprovals(items, filter);
      const at = shown.findIndex((i) => i.leadId === cur.leadId);
      warmApprovalViews(shown.slice(at + 1, at + 3));
    }
    return send(
      res,
      200,
      approvalPage(items, cur?.leadId ?? null, url.searchParams.get("ok") ?? "", view.panel, {
        cfg,
        notSeen: notSeen.length,
        letter: view.letter,
        fix: fixCounts,
        filter,
        marks,
        fixed,
        photos,
        undo: undoMark ? { id: undoMark.id, name: undoMark.name, also: undoAlso } : null,
        markErr: hberr && /^(?:none|other|reason:[a-z]+)$/.test(hberr) ? hberr : "",
        queued,
        nonopener,
      }),
    );
  }
  // POST /jovahagyas/sor/:lead — owner 2026-12-02: withdraw an approved, not yet sent lead from the dispatch queue.
  {
    const m = method === "POST" ? /^\/jovahagyas\/sor\/([0-9a-f-]{36})$/i.exec(path) : null;
    if (m) {
      const op = await currentOperator(req);
      if (!op) return redirect(res, "/login");
      const { withdrawQueued } = await import("../outreach/autoDispatch.js");
      const { listDispatchQueue } = await import("./approvalQueue.js");
      const leadId = m[1]!;
      const before = await listDispatchQueue();
      const at = before.findIndex((i) => i.leadId === leadId);
      const ok = await withdrawQueued(leadId, op.displayName || op.username || "operátor");
      if (ok) await logLeadActivity({ leadId, tab: "ls-outreach", action: "dispatch.withdraw", actor: operatorActor(op) });
      const name = at >= 0 ? before[at]!.name : "";
      const next = before.filter((i) => i.leadId !== leadId)[Math.max(at, 0)];
      const flash = ok
        ? T(consoleLang(), "Visszavonva: {name} nem kap megkeresést.", { name })
        : T(consoleLang(), "Már nem vonható vissza: az automata közben elvitte, vagy már nincs a sorban.");
      return redirect(res, `/jovahagyas?tab=sor&${next ? `lead=${next.leadId}&` : ""}ok=${encodeURIComponent(flash)}`);
    }
  }
  // POST /jovahagyas/javito/:id (d=mehet|nem) — the owner's decision on a correction letter, then the next waiting one.
  {
    const m = method === "POST" ? /^\/jovahagyas\/javito\/([0-9a-f-]{36})$/i.exec(path) : null;
    if (m) {
      const op = await currentOperator(req);
      if (!op) return redirect(res, "/login");
      const form = await readBody(req);
      const { decideFixLetter, listFixLetters } = await import("../outreach/fixLetter.js");
      const go = form.get("d") === "mehet";
      const before = await listFixLetters();
      const name = before.find((f) => f.id === m[1])?.name ?? "";
      const r = await decideFixLetter(m[1]!, go, op.displayName || op.username);
      const next = before.find((f) => f.id !== m[1] && f.status === "ready") ?? null;
      const flash = r.ok ? `${name}: ${go ? T(consoleLang(), "mehet") : T(consoleLang(), "nem megy ki")}` : `${name}: ${r.message}`;
      return redirect(res, `/jovahagyas?tab=javito&${next && r.ok ? `id=${next.id}&` : `id=${m[1]}&`}ok=${encodeURIComponent(flash)}`);
    }
  }
  // POST /jovahagyas/nemnyito/:id (d=mehet|nem) — the owner's decision on a re-planned non-opener, then the next waiting one.
  {
    const m = method === "POST" ? /^\/jovahagyas\/nemnyito\/([0-9a-f-]{36})$/i.exec(path) : null;
    if (m) {
      const op = await currentOperator(req);
      if (!op) return redirect(res, "/login");
      const form = await readBody(req);
      const { decideNonOpenerReplan, listNonOpenerReplans } = await import("../outreach/nonOpenerReplan.js");
      const d = form.get("d");
      const choice: boolean | "old" = d === "regi" ? "old" : d === "mehet";
      const before = await listNonOpenerReplans();
      const name = before.find((f) => f.id === m[1])?.name ?? "";
      const r = await decideNonOpenerReplan(m[1]!, choice, op.displayName || op.username);
      const next = before.find((f) => f.id !== m[1] && f.status === "ready") ?? null;
      const said = choice === "old" ? T(consoleLang(), "a régi mehet") : choice ? T(consoleLang(), "mehet") : T(consoleLang(), "nem megy ki");
      const flash = r.ok ? `${name}: ${said}` : `${name}: ${r.message}`;
      return redirect(res, `/jovahagyas?tab=nemnyito&${next && r.ok ? `id=${next.id}&` : `id=${m[1]}&`}ok=${encodeURIComponent(flash)}`);
    }
  }
  // GET /jovahagyas/csatorna/:lead — the selected lead's channel, polled while the phone checks it.
  {
    const m = method === "GET" ? /^\/jovahagyas\/csatorna\/([0-9a-f-]{36})$/i.exec(path) : null;
    if (m) {
      const op = await currentOperator(req);
      if (!op) return send(res, 401, "{}", "application/json");
      const it = (await cachedPendingApprovals()).find((i) => i.leadId === m[1]);
      return send(res, 200, JSON.stringify({ channel: it ? it.channel.channel : null }), "application/json");
    }
  }
  // GET /jovahagyas/mms-kep/:outbox — the image a messenger outreach carried (the "not seen" tab).
  {
    const k = method === "GET" ? /^\/jovahagyas\/mms-kep\/([0-9a-f-]{36})$/i.exec(path) : null;
    if (k) {
      const op = await currentOperator(req);
      if (!op) return redirect(res, "/login");
      const row = await db.selectFrom("mms_outbox").select("image").where("id", "=", k[1]!).executeTakeFirst();
      if (!row) return send(res, 404, "Nincs kép.", "text/plain; charset=utf-8");
      res.writeHead(200, { "content-type": "image/jpeg", "cache-control": "private, max-age=3600" });
      return void res.end(Buffer.from(row.image));
    }
  }
  // GET /viselkedes-uzenetek — ADR-0439, the behaviour message's console tab (plan: viselkedes-uzenet, „Konzol-nézet”).
  // POST /viselkedes-uzenetek/kapcsolo (on=1|0) — the master switch; turning it on stamps `since` (no retroactive sweep).
  if (path === "/viselkedes-uzenetek" || path === "/viselkedes-uzenetek/kapcsolo") {
    const op = await currentOperator(req);
    if (!op) return redirect(res, "/login");
    const { behaviorMessagePage, getBehaviorPage, isBehaviorFilter } = await import("./behaviorMessagePage.js");
    if (method === "POST" && path === "/viselkedes-uzenetek/kapcsolo") {
      const form = await readBody(req);
      const { setBehaviorEnabled } = await import("../outreach/behaviorMessage.js");
      const on = form.get("on") === "1";
      await setBehaviorEnabled(on, op.displayName || op.username);
      swrRefresh("behavior.page"); // the lap's snapshot shows the new switch's candidates
      return redirect(res, `/viselkedes-uzenetek?ok=${on ? "be" : "ki"}`);
    }
    if (method === "GET" && path === "/viselkedes-uzenetek") {
      const f = url.searchParams.get("f");
      const ok = url.searchParams.get("ok");
      const lang = consoleLang();
      const flash = ok === "be" ? T(lang, "Bekapcsolva — az innentől történő lépésekre megy üzenet.") : ok === "ki" ? T(lang, "Kikapcsolva — a futás semmit nem küld.") : null;
      return send(res, 200, behaviorMessagePage(await getBehaviorPage(isBehaviorFilter(f) ? f : "all", flash)));
    }
  }
  // POST /jovahagyas/nemnezte/:outbox (d=mms|nem) — the owner's decision, then the next lead of the tab.
  {
    const m = method === "POST" ? /^\/jovahagyas\/nemnezte\/([0-9a-f-]{36})$/i.exec(path) : null;
    if (m) {
      const op = await currentOperator(req);
      if (!op) return redirect(res, "/login");
      const form = await readBody(req);
      const { decideFallback, notSeenList } = await import("../mms/messenger.js");
      const before = await notSeenList();
      const idx = before.findIndex((i) => i.outboxId === m[1]);
      const r = await decideFallback(m[1]!, form.get("d") === "mms" ? "send" : "skip", op.displayName || op.username);
      const next = r.ok ? (before.filter((i) => i.outboxId !== m[1])[Math.max(0, idx)] ?? null) : (before[idx] ?? null);
      return redirect(res, `/jovahagyas?tab=nemnezte&${next ? `id=${next.outboxId}&` : ""}ok=${encodeURIComponent(r.message)}`);
    }
  }
  // ADR-0573 — the quality colleagues' blind verdicts (owner 12-05, src/outreach/qaVerdict.ts). Operator-only like every
  // console route (the qa1 / qa2 / qa3 operators, migration 0183); JSON in and out, the colleagues work with curl, not a browser.
  //   GET  /qa-itelet/sor.json?n=10 → the next leads for this judge (claimed for 30 min), with both plans and the recipient
  //   GET  /qa-itelet/okok.json     → the parts and reason codes (the owner's „Hibás” list, fixMark.ts FIX_PARTS)
  //   POST /qa-itelet               → lead, plan1, plan2, verdict=go|fix, w, cat…, r.<part>…, n.<part>, i.<part>…, free
  if (path === "/qa-itelet/sor.json" && method === "GET") {
    const op = await currentOperator(req);
    if (!op) return send(res, 401, JSON.stringify({ ok: false, error: "login" }), "application/json");
    const { qaQueueFor } = await import("./qaQueue.js");
    const { qaGateSince } = await import("../outreach/qaVerdict.js");
    const n = Number(url.searchParams.get("n") ?? "10");
    const q = await qaQueueFor(op.username, Number.isFinite(n) ? n : 10);
    const since = await qaGateSince();
    return send(res, 200, JSON.stringify({ ok: true, judge: op.username, gateSince: since?.toISOString() ?? null, ...q }), "application/json");
  }
  if (path === "/qa-itelet/okok.json" && method === "GET") {
    const { FIX_PARTS, FIX_SEEN_IN } = await import("../outreach/fixMark.js");
    const parts = FIX_PARTS.map((p) => ({ part: p.k, label: p.label, needsNote: !!p.needsNote, reasons: p.reasons.map((r) => ({ code: r.code, label: r.label })) }));
    return send(res, 200, JSON.stringify({ ok: true, verdicts: ["go", "fix"], seenIn: FIX_SEEN_IN, parts }), "application/json");
  }
  // POST /qa-itelet/kapcsolo since=now|off|<ISO time> — the owner page's QA switch (ADR-0573 ⑥; app_setting
  // qa_gate_since). The coordinator flips it once the colleagues keep up; a quality colleague's own account (role 'qa')
  // may not — the judge does not decide what the owner sees.
  if (path === "/qa-itelet/kapcsolo" && method === "POST") {
    const op = await currentOperator(req);
    if (!op) return send(res, 401, JSON.stringify({ ok: false, error: "login" }), "application/json");
    if (op.role === "qa") return send(res, 403, JSON.stringify({ ok: false, error: "role" }), "application/json");
    const form = await readBody(req);
    const want = (form.get("since") ?? "").trim();
    const { QA_GATE_SETTING, qaGateSince } = await import("../outreach/qaVerdict.js");
    const value = want === "off" ? "" : want === "now" ? new Date().toISOString() : want;
    if (value && Number.isNaN(new Date(value).getTime())) return send(res, 400, JSON.stringify({ ok: false, error: "since" }), "application/json");
    await setSetting(QA_GATE_SETTING, value ? new Date(value).toISOString() : "");
    const { forgetPending } = await import("./approvalQueue.js");
    forgetPending();
    const since = await qaGateSince();
    return send(res, 200, JSON.stringify({ ok: true, gateSince: since?.toISOString() ?? null, by: op.username }), "application/json");
  }
  if (path === "/qa-itelet" && method === "POST") {
    const op = await currentOperator(req);
    if (!op) return send(res, 401, JSON.stringify({ ok: false, error: "login" }), "application/json");
    // the form reader takes urlencoded only — a multipart body (curl -F) would read as an empty form, „verdict” missing
    if (/^multipart\//i.test(req.headers["content-type"] ?? "")) {
      return send(res, 415, JSON.stringify({ ok: false, error: "urlencoded", hint: "application/x-www-form-urlencoded (curl --data-urlencode)" }), "application/json");
    }
    const form = await readBody(req);
    const { checkQaVerdict, qaVerdictFromForm, recordQaVerdict } = await import("../outreach/qaVerdict.js");
    const { qaJudged } = await import("./qaQueue.js");
    const input = qaVerdictFromForm(form);
    const chk = checkQaVerdict(input);
    if (!chk.ok) return send(res, 400, JSON.stringify(chk), "application/json");
    const r = await recordQaVerdict(input, chk, op.username);
    if (r.ok) qaJudged(input.leadId);
    return send(res, r.ok ? 200 : r.error === "bad" ? 400 : 409, JSON.stringify(r), "application/json");
  }
  // POST /jovahagyas/:lead/hibas — ADR-0537: the owner's „Hibás” mark (approved plan design-refs/console/hibas-jeloles):
  // the lead leaves the page for the fixer session (src/outreach/fixMark.ts), the filtered list's next lead opens with
  // an undo toast. A refused mark (no category / „Egyéb” without a note) comes back with the reason, the panel open.
  {
    const m = method === "POST" ? /^\/jovahagyas\/([0-9a-f-]{36})\/hibas$/i.exec(path) : null;
    if (m) {
      const op = await currentOperator(req);
      if (!op) return redirect(res, "/login");
      const form = await readBody(req);
      const { checkFixMark, createFixMark, fixMarkFromForm } = await import("../outreach/fixMark.js");
      const { dropFromPending } = await import("./approvalQueue.js");
      const filter = approvalFilterOf(form);
      const fq = approvalFilterQuery(filter);
      const chk = checkFixMark(fixMarkFromForm(form));
      if (!chk.ok) return redirect(res, `/jovahagyas?${fq}lead=${m[1]}&hberr=${chk.error === "other" ? "other" : chk.error === "reason" && chk.part ? `reason:${chk.part}` : "none"}`);
      const before = await cachedPendingApprovals();
      const id = await createFixMark(m[1]!, chk, op.displayName || op.username);
      if (!id) return redirect(res, `/jovahagyas?${fq}ok=${encodeURIComponent(T(consoleLang(), "Ez a lead már nem vár jóváhagyásra."))}`);
      dropFromPending(m[1]!);
      // owner 12-13: the other waiting plans of the same refused picture went with it (fixMark.markSharedHeroFollowers)
      const { sharedHeroFollowers } = await import("../outreach/fixMark.js");
      const gone = new Set([m[1]!, ...(await sharedHeroFollowers(id).catch(() => [] as string[]))]);
      for (const l of gone) dropFromPending(l);
      const shown = filteredApprovals(before, filter);
      const at = shown.findIndex((i) => i.leadId === m[1]);
      // the next lead after the marked one that stays on the page
      const next = shown.slice(Math.max(0, at)).find((i) => !gone.has(i.leadId)) ?? null;
      return redirect(res, `/jovahagyas?${fq}${next ? `lead=${next.leadId}&` : ""}hb=${id}`);
    }
  }
  // POST /jovahagyas/hibas/:mark/vissza — the owner takes a fresh mark back (a few seconds; the server allows FIX_MARK_UNDO_SECONDS).
  {
    const m = method === "POST" ? /^\/jovahagyas\/hibas\/([0-9a-f-]{36})\/vissza$/i.exec(path) : null;
    if (m) {
      const op = await currentOperator(req);
      if (!op) return redirect(res, "/login");
      const { undoFixMark } = await import("../outreach/fixMark.js");
      const { forgetPending } = await import("./approvalQueue.js");
      const r = await undoFixMark(m[1]!);
      if (!r) return redirect(res, `/jovahagyas?ok=${encodeURIComponent(T(consoleLang(), "A jelölés már nem vonható vissza: a javító session felvette, vagy lejárt az idő."))}`);
      forgetPending();
      return redirect(res, `/jovahagyas?lead=${r.leadId}&ok=${encodeURIComponent(T(consoleLang(), "Visszavonva: a lead újra a lapon."))}`);
    }
  }
  // POST /jovahagyas/:lead/szoveg (a=save|reset) — the owner's own wording of this lead's first
  // outreach (copyOverride.ts). Refused → the page again, his text in the boxes, the reasons above.
  {
    const m = method === "POST" ? /^\/jovahagyas\/([0-9a-f-]{36})\/szoveg$/i.exec(path) : null;
    if (m) {
      const op = await currentOperator(req);
      if (!op) return redirect(res, "/login");
      const form = await readBody(req);
      const items = await cachedPendingApprovals();
      const item = items.find((i) => i.leadId === m[1]);
      if (!item) return redirect(res, `/jovahagyas?ok=${encodeURIComponent(T(consoleLang(), "Ez a lead már nem vár jóváhagyásra."))}`);
      const input = form.get("a") === "reset" ? null : copyEditFromForm(form);
      const r = await saveApprovalCopy(item, input, op.displayName || op.username);
      if (r.ok) return redirect(res, `/jovahagyas?lead=${item.leadId}&ok=${encodeURIComponent(`${item.name}: ${r.message}`)}`);
      const panel = await approvalCopyPanel(item, input ? { input, reasons: r.reasons } : null);
      return send(res, 200, approvalPage(items, item.leadId, "", panel));
    }
  }
  {
    const k = method === "GET" ? /^\/jovahagyas\/kep\/([0-9a-f-]{36})$/i.exec(path) : null;
    if (k) {
      const op = await currentOperator(req);
      if (!op) return redirect(res, "/login");
      const w = url.searchParams.get("w") === "390" ? 390 : 1280;
      const file = await approvalShot(k[1]!, w);
      if (!file) return send(res, 404, "Nincs kép.", "text/plain; charset=utf-8");
      res.writeHead(200, { "content-type": "image/jpeg", "cache-control": "private, max-age=600" });
      return void res.end(await readFile(file));
    }
  }
  {
    const m = method === "POST" ? /^\/jovahagyas\/([0-9a-f-]{36})$/i.exec(path) : null;
    if (m) {
      const op = await currentOperator(req);
      if (!op) return redirect(res, "/login");
      const form = await readBody(req);
      const approve = form.get("d") === "mehet";
      // The snapshot only picks the next lead; decideApproval re-checks the row itself.
      const before = await cachedPendingApprovals();
      const idx = before.findIndex((i) => i.leadId === m[1]);
      const done = await decideApproval(m[1]!, approve, op.displayName || op.username);
      // a lead back after a „Hibás” fix: the owner's new decision closes its mark (ADR-0537)
      if (done) {
        const { closeFixMarks } = await import("../outreach/fixMark.js");
        await closeFixMarks(m[1]!).catch(() => undefined);
        // the owner's own ruling counts towards the country's site_auto_after (0193): the site rule waits until then
        const { recordOwnerRuling } = await import("../outreach/autoApprove.js");
        await recordOwnerRuling(before[idx]?.country).catch(() => undefined);
      }
      // The page's filter came with the form (owner 2026-11-29): it stays, and the next lead is the filtered list's next.
      const filter = approvalFilterOf(form);
      const shown = filteredApprovals(before, filter);
      const at = shown.findIndex((i) => i.leadId === m[1]);
      const next = shown.filter((i) => i.leadId !== m[1])[Math.max(0, at)] ?? null;
      const flash = done ? `${before[idx]?.name ?? ""}: ${approve ? T(consoleLang(), "mehet") : T(consoleLang(), "nem megy ki")}` : "";
      return redirect(res, `/jovahagyas?${approvalFilterQuery(filter)}${next ? `lead=${next.leadId}&` : ""}ok=${encodeURIComponent(flash)}`);
    }
  }
  // ── Test-log (Elek-rend, approved contract: design-refs/console/elek-test-log) ──
  // Operator-gated checklist journal. Renders the FK scenarios' human-truth rows
  // only; ?user=<name> is the read-only viewer (the ONLY way to see the elek run).
  if (method === "GET" && path === "/test-log") {
    const op = await currentOperator(req);
    if (!op) return redirect(res, "/login");
    return send(res, 200, testLogIndexPage(listScenarios()));
  }
  {
    const m = method === "GET" ? path.match(/^\/test-log\/(FK-[A-Za-z0-9]+)$/) : null;
    if (m) {
      const op = await currentOperator(req);
      if (!op) return redirect(res, "/login");
      const fk = findScenario(m[1]);
      if (!fk) return send(res, 404, "Nincs ilyen forgatókönyv.", "text/plain; charset=utf-8");
      const viewUser = url.searchParams.get("user");
      const save = loadSave(fk.id, viewUser ?? op.username);
      return send(res, 200, testLogPage(fk, {
        currentUser: op.username,
        viewUser,
        save,
        saves: latestSaves(fk.id),
      }));
    }
  }
  // GET /test-log/:fk/report — the ONE-FILE Elek run report (owner decree,
  // 2026-09-04: proof of every step as screenshots, in one openable HTML, via a
  // LINK — the delivered file attachment was unusable on the phone). The report
  // is a runtime artifact in data/test-log/<fk>/ (same purge-safe store as the
  // saves); operator-gated like every test-log view.
  {
    const m = method === "GET" ? path.match(/^\/test-log\/(FK-[A-Za-z0-9]+)\/report$/) : null;
    if (m) {
      const op = await currentOperator(req);
      if (!op) return redirect(res, "/login");
      const safe = m[1].replace(/[^A-Za-z0-9_-]/g, "");
      try {
        const html = await readFile(
          path_mod.resolve(process.cwd(), "data", "test-log", safe, "JELENTES.html"),
        );
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(html);
        return;
      } catch {
        return send(res, 404, "Ehhez az FK-hoz még nincs jelentés.", "text/plain; charset=utf-8");
      }
    }
  }
  {
    const m = method === "POST" ? path.match(/^\/test-log\/(FK-[A-Za-z0-9]+)\/save$/) : null;
    if (m) {
      const op = await currentOperator(req);
      if (!op) return send(res, 401, JSON.stringify({ ok: false }), "application/json");
      const fk = findScenario(m[1]);
      if (!fk) return send(res, 404, JSON.stringify({ ok: false }), "application/json");
      const body = (await readJson(req)) as {
        checks?: unknown[];
        comments?: unknown[];
        summary?: unknown;
      };
      const saved = persistSave(
        fk.id,
        op.username,
        {
          checks: (Array.isArray(body.checks) ? body.checks : []).map(Boolean),
          comments: (Array.isArray(body.comments) ? body.comments : []).map((c) => String(c ?? "")),
          summary: String(body.summary ?? ""),
        },
        stepCount(fk),
      );
      return send(res, 200, JSON.stringify({ ok: true, ts: saved.ts }), "application/json");
    }
  }
  // GET /settings — operator account + password change.
  if (method === "GET" && path === "/settings") {
    const op = await currentOperator(req);
    if (!op) return redirect(res, "/login");
    const k = url.searchParams.get("pw");
    const notice = k ? { ok: k.startsWith("ok:"), text: k.replace(/^(ok|hiba):/, "") } : null;
    const a = url.searchParams.get("al");
    const alertNotice = a ? { ok: a.startsWith("ok:"), text: a.replace(/^(ok|hiba):/, "") } : null;
    // ADR-0098/c: stored DB values (may be empty = env/off fallback).
    const alerts = {
      phone: (await getSetting("alert_phone")) ?? "",
      email: (await getSetting("alert_email")) ?? "",
      envPhone: config.ownerAlertPhone ?? "",
    };
    // ADR-0111 → ORSZÁG-RÉTEG 3/8: the markets panel moved to the „Országok” lap (/countries).
    return send(res, 200, settingsPage(op, notice, alerts, alertNotice));
  }
  // POST /settings/markets — open or close a market (ADR-0111). The reason is
  // MANDATORY here too, not only in the browser: without it nothing changes and no
  // log row is written, so a rejected attempt cannot look like a decision. The actor
  // is the signed-in operator, never a form field. ORSZÁG-RÉTEG 3/8 (ADR-0460): the forms
  // live on the „Országok” lap now, and an approval needs the country's readiness COMPLETE
  // (src/countryReadiness.ts — the same function the market gate reads; it includes the
  // ADR-0443 money path), checked here again whatever the browser showed.
  if (method === "POST" && path === "/settings/markets") {
    const op = await currentOperator(req);
    if (!op) return redirect(res, "/login");
    const form = await readBody(req);
    const country = (form.get("country") ?? "").trim().toUpperCase();
    const action = (form.get("action") ?? "").trim();
    const reason = (form.get("reason") ?? "").trim();
    const lang = consoleLang();
    const back = (msg: string): void =>
      redirect(res, `/countries?${/^[A-Z]{2}$/.test(country) ? `iso=${encodeURIComponent(country)}&` : ""}mk=${encodeURIComponent(msg)}`);
    if (reason.length < 3) return back(`hiba:${T(lang, "Az indoklás kötelező (min. 3 karakter) — nem történt változás.")}`);
    const decision = { country, actor: op.username, reason };
    if (action === "approve") {
      const ready = await countryReadiness(country, { lang });
      if (!ready.complete) {
        const missing = ready.items.filter((i) => i.gating && i.state === "bad").map((i) => `${i.title}: ${i.detail}`);
        return back(`hiba:${T(lang, "{iso} nem nyitható: {why}", { iso: country, why: missing.join("; ") })}`);
      }
    }
    const ok = action === "approve" ? await approveMarket(decision) : await revokeMarket(decision);
    return back(
      ok
        ? `ok:${action === "approve" ? T(lang, "{iso} megnyitva.", { iso: country }) : T(lang, "{iso} lezárva.", { iso: country })}`
        : `hiba:${T(lang, "{iso} — a művelet nem hajtható végre (ismeretlen ország, hiányzó indoklás, vagy a hazai piac nem zárható le).", { iso: country })}`,
    );
  }
  // GET /countries — „Országok / Árazás” (frozen plan orszagok-arazas; ORSZÁG-RÉTEG 3/8, ADR-0460):
  //   · no parameter → the opening table;
  //   · ?new=XX → the table with the „Adatok” editor of a new country over it;
  //   · ?iso=XX[&tab=country|price|out] → the country on its three tabs; &step=… opens the editor over it.
  if (method === "GET" && path === "/countries") {
    const op = await currentOperator(req);
    if (!op) return redirect(res, "/login");
    const lang = consoleLang();
    const mk = url.searchParams.get("mk") ?? url.searchParams.get("saved");
    const notice = mk ? { ok: mk.startsWith("ok:"), text: mk.replace(/^(ok|hiba):/, "") } : null;
    const rawStep = url.searchParams.get("step");
    const step = parseCountryStep(rawStep);
    const sub = parseCountrySub(url.searchParams.get("sub"));
    const rawNew = url.searchParams.get("new");
    if (rawNew !== null) {
      const cc = rawNew.trim().toUpperCase();
      let editor: CountryEditor | null = null;
      let newErr = "";
      if (!/^[A-Z]{2}$/.test(cc)) newErr = T(lang, "Két betű, ISO 3166-1 (pl. HR, RO, PL).");
      else if (countryConfigSync(cc)) return redirect(res, `/countries?iso=${cc}&step=data`);
      else editor = await buildEditor({ lang, iso: cc, isNew: true, step: "data", sub: "identity" });
      return send(res, 200, hubOverviewPage({ ov: await countryOverview(lang), editor, notice, newIso: rawNew, newErr }));
    }
    const iso = (url.searchParams.get("iso") ?? "").trim().toUpperCase();
    if (!iso) return send(res, 200, hubOverviewPage({ ov: await countryOverview(lang), editor: null, notice }));
    const editor = await buildEditor({ lang, iso, isNew: false, step, sub });
    if (!editor) return redirect(res, `/countries?new=${encodeURIComponent(iso)}`);
    const ov = await countryOverview(lang);
    const row = ov.rows.find((r) => r.entry.iso === iso);
    if (!row) return redirect(res, "/countries");
    const tab = parseHubTab(url.searchParams.get("tab"));
    let tabHtml: string;
    if (tab === "price") {
      await loadPricing(true);
      tabHtml = pricingBody(...(await pricingArgs(row.region, notice, { iso, shared: countriesOfRegion(row.region) })));
    } else {
      const out = await outreachInfo(iso);
      if (tab === "out" && out) tabHtml = outreachTab(row, out);
      else {
        // 3. fázis: the launch list's detail (Bábel broken down, contact, mock, the gate's reason).
        const { countryLaunchStages } = await import("../countryLaunchStages.js");
        tabHtml = countryTab(row, editor, out, await countryLaunchStages(iso));
      }
    }
    return send(res, 200, hubCountryPage({ row, tab, notice, editor, editorOpen: rawStep !== null, tabHtml }));
  }
  // POST /countries/pick · /countries/launch · /countries/pause · /countries/resume — „Országok / Árazás”
  // 2. fázis (0157): the picker's machine work (own pricing region + suggested, unconfirmed sheet → the
  // prefilled editor) and the lifecycle (Indulás = market approved without completeness; Szünetel shuts the
  // gate; the home market cannot be paused — refused here whatever the browser sent).
  if (method === "POST" && /^\/countries\/(pick|launch|pause|resume)$/.test(path)) {
    const op = await currentOperator(req);
    if (!op) return redirect(res, "/login");
    const lang = consoleLang();
    const form = await readBody(req);
    const action = path.split("/")[2];
    const iso = (form.get(action === "pick" ? "iso" : "country") ?? "").trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(iso)) return redirect(res, "/countries");
    const lc = await import("../countryLifecycle.js");
    const back = (msg: string): void => redirect(res, `/countries?iso=${encodeURIComponent(iso)}&mk=${encodeURIComponent(msg)}`);
    if (action === "pick") {
      if (countryConfigSync(iso)) return redirect(res, `/countries?iso=${iso}`);
      const { budapestIsoDay } = await import("../text/budapestTime.js");
      const today = budapestIsoDay(new Date());
      const r = await lc.ensureCountryRegion(iso, today).catch((e) => ({ region: iso.toLowerCase(), created: false, suggested: false, note: (e as Error).message }));
      // The public holidays of this year and the next from the automatic source (Nager.Date) — none when it
      // does not know the country (the readiness then stays red).
      const hs = await import("../holidaySource.js");
      const y = Number(today.slice(0, 4));
      const days = await hs.holidaysFromSource(iso, [y, y + 1]);
      hs.rememberPickedHolidays(iso, days);
      console.log(`[console] új ország választva: ${iso} — ${op.username}; ár-régió: ${r.note}; ünnepnap: ${days ? `${days.length} nap (${hs.HOLIDAY_SOURCE})` : "a forrás nem ismeri"}`); // i18n-exempt: operátori napló
      return redirect(res, `/countries?new=${encodeURIComponent(iso)}`);
    }
    if (action === "launch") {
      const ok = await lc.launchCountry(iso, op.username);
      console.log(`[console] Indulás: ${iso} — ${op.username} (${ok ? "ok" : "nem sikerült"})`); // i18n-exempt: operátori napló
      return back(ok ? `ok:${T(lang, "{iso} elindítva — a gép viszi a régió, felderítés, kontakt, mock, kiküldés sort.", { iso })}` : `hiba:${T(lang, "{iso} — az indulás nem sikerült.", { iso })}`);
    }
    if (action === "pause") {
      if (iso === "HU") return back(`hiba:${T(lang, "A hazai piac nem szüneteltethető.")}`);
      const ok = await lc.pauseCountry(iso, op.username);
      return back(ok ? `ok:${T(lang, "{iso} szüneteltetve.", { iso })}` : `hiba:${T(lang, "{iso} — a szüneteltetés nem sikerült.", { iso })}`);
    }
    const ok = await lc.resumeCountry(iso, op.username);
    return back(ok ? `ok:${T(lang, "{iso} folytatva.", { iso })}` : `hiba:${T(lang, "{iso} nem szünetelt.", { iso })}`);
  }
  // POST /contact-checked — „Országok / Árazás” 4. fázis (0155): the contact chain marks the leads whose
  // mobile presence it checked (lead.contact_checked_at) — the same console path it writes the leads'
  // data on (operator login + the origin guard), instead of the done-files the Debian cron uploaded as
  // /opt/citoviso/checked-ids.txt. Body: ids=<uuid>[,\n…] (form). Idempotent; answers JSON {marked, given}.
  if (method === "POST" && path === "/contact-checked") {
    const op = await currentOperator(req);
    if (!op) return send(res, 401, JSON.stringify({ error: "login" }), "application/json");
    const form = await readBody(req);
    const ids = (form.get("ids") ?? "").split(/[\s,]+/).filter((x) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x));
    if (ids.length > 20_000) return send(res, 413, JSON.stringify({ error: "too many ids (max 20000)" }), "application/json");
    const { markContactChecked } = await import("../outreach/autoApprove.js");
    const marked = await markContactChecked(ids);
    console.log(`[console] contact-checked: ${marked}/${ids.length} új jel — ${op.username}`); // i18n-exempt: operátori napló
    return send(res, 200, JSON.stringify({ marked, given: ids.length }), "application/json");
  }
  // POST /countries/dispatch/check · POST /countries/dispatch — „Országok / Árazás” 4. fázis (0155): the
  // „Kiküldés” tab. The check answers the draft's errors, the count of the qualifying leads (now and under
  // the draft), the day's numbers and the changes „Most → Új” (JSON, writes nothing); the save validates
  // again with the same rules (countryDispatch.ts) and writes the row — nothing on an error.
  if (method === "POST" && (path === "/countries/dispatch/check" || path === "/countries/dispatch")) {
    const op = await currentOperator(req);
    if (!op) return path.endsWith("/check") ? send(res, 401, JSON.stringify({ error: "login" }), "application/json") : redirect(res, "/login");
    const lang = consoleLang();
    const form = await readBody(req);
    const iso = (form.get("iso") ?? "").trim().toUpperCase();
    const { storedDispatch, draftFromDispatchForm, validateDispatch, dispatchChanges, saveDispatch } = await import("../countryDispatch.js");
    const stored = /^[A-Z]{2}$/.test(iso) ? await storedDispatch(iso) : null;
    if (!stored) return path.endsWith("/check") ? send(res, 404, JSON.stringify({ error: "country" }), "application/json") : redirect(res, "/countries");
    const draft = draftFromDispatchForm(form, stored.draft);
    const errors = validateDispatch(draft, stored.cfg, lang);
    const back = (msg: string): void => redirect(res, `/countries?iso=${encodeURIComponent(iso)}&tab=out&mk=${encodeURIComponent(msg)}`);
    if (path.endsWith("/check")) {
      const { eligibleCount, firstSendDay, letterNextDays } = await import("./countryData.js");
      // Both counts fold from the country's background histogram (countryData.eligibleCount) — no recount per keystroke.
      const [count, countNow] = await Promise.all([eligibleCount(iso, draft), eligibleCount(iso, stored.draft)]);
      const { dispatchStatus } = await import("../outreach/autoDispatch.js");
      const ds = await dispatchStatus();
      const home = iso === "HU";
      const dailyCap = home && ds.ramp ? Math.max(draft.dailyQuota, ds.ramp.homeCap) : draft.dailyQuota;
      const summary = {
        errors,
        count,
        countNow,
        dailyCap,
        days: dailyCap > 0 ? Math.ceil(count.total / dailyCap) : null,
        firstDay: firstSendDay(new Date(), stored.cfg, draft),
        letterNext: letterNextDays(new Date(), stored.cfg, draft),
        changes: dispatchChanges(stored.draft, draft, lang),
      };
      const { outSummaryBody } = await import("./countryHub.js");
      return send(res, 200, JSON.stringify({ ...summary, summaryHtml: outSummaryBody(summary) }), "application/json");
    }
    if (Object.keys(errors).length) return back(`hiba:${T(lang, "Nem mentettem: {why}", { why: Object.values(errors).join(" · ") })}`);
    const changes = dispatchChanges(stored.draft, draft, lang);
    if (!changes.length) return back(`ok:${T(lang, "Nem volt módosítás.")}`);
    await saveDispatch(iso, draft);
    console.log(`[console] kiküldés-beállítás mentve: ${iso} — ${op.username}: ${changes.map((c) => `${c.label} ${c.from}→${c.to}`).join("; ")}`); // i18n-exempt: operátori napló
    return back(`ok:${T(lang, "{iso} kiküldési beállításai mentve ({n} módosítás).", { iso, n: changes.length })}`);
  }
  // POST /countries/check — the live check of the open editor: the unsaved form → field
  // errors + the re-rendered readiness fragments (JSON). Writes nothing.
  if (method === "POST" && path === "/countries/check") {
    const op = await currentOperator(req);
    if (!op) return send(res, 401, JSON.stringify({ error: "login" }), "application/json");
    const lang = consoleLang();
    const form = await readBody(req);
    const isNew = form.get("isNew") === "1";
    const draft = draftFromForm(form);
    if (!/^[A-Z]{2}$/.test(draft.iso2)) return send(res, 400, JSON.stringify({ error: "iso" }), "application/json");
    const editor = await buildEditor({
      lang,
      iso: draft.iso2,
      isNew,
      draft,
      touched: form.getAll("_touched"),
      step: parseCountryStep(form.get("step")),
      sub: parseCountrySub(form.get("sub")),
      dirty: form.get("_dirty") === "1",
    });
    if (!editor) return send(res, 404, JSON.stringify({ error: "country" }), "application/json");
    const entry = (await countryList(lang, { iso: draft.iso2, draft })).find((e) => e.iso === draft.iso2) ?? null;
    return send(res, 200, JSON.stringify(editorFragments(editor, entry)), "application/json");
  }
  // POST /countries/save — write the row (validated by the same rules; nothing on error).
  if (method === "POST" && path === "/countries/save") {
    const op = await currentOperator(req);
    if (!op) return redirect(res, "/login");
    const lang = consoleLang();
    const form = await readBody(req);
    const isNew = form.get("isNew") === "1";
    const draft = draftFromForm(form);
    const step = parseCountryStep(form.get("step"));
    const saved = /^[A-Z]{2}$/.test(draft.iso2) ? await saveCountry(draft, { isNew, lang }) : { ok: false, errors: { iso2: "—" } };
    if (saved.ok) {
      console.log(`[console] ország mentve: ${draft.iso2} (${isNew ? "új" : "módosítás"}) — ${op.username}`);
      if (isNew) {
        // The holidays came from the automatic source (the picker's fetch) → the row records it, the yearly top-up keeps it filled.
        const hs = await import("../holidaySource.js");
        await hs.markHolidaySourceIfFromSource(draft.iso2, hs.pickedHolidays(draft.iso2));
      }
      const msg = isNew ? T(lang, "{iso} felvéve.", { iso: draft.iso2 }) : T(lang, "{iso} mentve.", { iso: draft.iso2 });
      return redirect(res, `/countries?iso=${encodeURIComponent(draft.iso2)}&step=${step}&mk=${encodeURIComponent(`ok:${msg}`)}`);
    }
    const place = placeOfFirstError(saved.errors);
    const editor = /^[A-Z]{2}$/.test(draft.iso2)
      ? await buildEditor({ lang, iso: draft.iso2, isNew, draft, touched: "all", step: place?.step ?? step, sub: place?.sub ?? parseCountrySub(form.get("sub")), dirty: true })
      : null;
    const n = Object.keys(saved.errors).length;
    const failNotice = { ok: false, text: T(lang, "{n} mező javítandó — nem mentettem.", { n }) };
    const ov = await countryOverview(lang);
    const row = editor && !isNew ? ov.rows.find((r) => r.entry.iso === editor.iso) : undefined;
    if (editor && row) {
      const out = await outreachInfo(editor.iso);
      const stored = await buildEditor({ lang, iso: editor.iso, isNew: false });
      return send(res, 422, hubCountryPage({ row, tab: "country", notice: failNotice, editor, editorOpen: true, tabHtml: countryTab(row, stored ?? editor, out) }));
    }
    return send(res, 422, hubOverviewPage({ ov, editor, notice: failNotice }));
  }
  // POST /settings/alerts — AAM-cap alert recipients (ADR-0098/c). Empty field
  // clears the DB row: phone falls back to OWNER_ALERT_PHONE, email turns off.
  if (method === "POST" && path === "/settings/alerts") {
    const op = await currentOperator(req);
    if (!op) return redirect(res, "/login");
    const form = await readBody(req);
    const rawPhone = (form.get("phone") ?? "").trim();
    const rawEmail = (form.get("email") ?? "").trim();
    const phone = rawPhone ? normalizePhone(rawPhone) : "";
    if (phone === null) {
      return redirect(
        res,
        `/settings?al=${encodeURIComponent(`hiba:Érvénytelen telefonszám: ${rawPhone}`)}`,
      );
    }
    // TÖBB CÍMZETT, vesszővel (tulaj-kérés, 2026-09-12): az üzemi riasztás a céges ÉS a
    // magán fiókba is menjen. ⛔ Fail-closed és NÉV SZERINT: egyetlen rossz cím az EGÉSZ
    // mentést visszadobja, és megnevezi, melyik — különben a mező három címet mutatna,
    // miközben csak kettőre menne a riasztás (a felület kevesebbet tudna, mint amit állít).
    const emails = rawEmail
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const badEmail = emails.find((e) => !/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(e));
    if (badEmail) {
      return redirect(
        res,
        `/settings?al=${encodeURIComponent(`hiba:Érvénytelen e-mail cím: ${badEmail}`)}`,
      );
    }
    // Kanonikus alak: ezt olvassa a getAlertRecipients, és ez megy a levél To: fejlécébe.
    const cleanEmail = [...new Set(emails.map((e) => e.toLowerCase()))].join(", ");
    await setSetting("alert_phone", phone);
    await setSetting("alert_email", cleanEmail);
    return redirect(
      res,
      `/settings?al=${encodeURIComponent("ok:Riasztási címzettek mentve.")}`,
    );
  }
  // POST /settings/password — change the logged-in operator's password.
  if (method === "POST" && path === "/settings/password") {
    const op = await currentOperator(req);
    if (!op) return redirect(res, "/login");
    const form = await readBody(req);
    const next = form.get("next") ?? "";
    const msg =
      next !== (form.get("next2") ?? "")
        ? "A két új jelszó nem egyezik."
        : await changeOperatorPassword(op.operatorUserId, form.get("current") ?? "", next);
    // ADR-0363: the change ended every older session — this browser gets a fresh one, the others are out.
    if (!msg) setOperatorSession(res, op.operatorUserId);
    return redirect(
      res,
      `/settings?pw=${encodeURIComponent(msg ? `hiba:${msg}` : "ok:Jelszó módosítva.")}`,
    );
  }
  // GET /pricing — „Országok / Árazás” (frozen plan orszagok-arazas ①): the menu point is the merged
  // lap now. A region priced by a country → that country's „Árazás” tab; the global region and a region
  // no country uses yet → /countries/global-pricing (the stand-alone page). The ?saved= notice travels.
  if (method === "GET" && path === "/pricing") {
    const op = await currentOperator(req);
    if (!op) return redirect(res, "/login");
    await loadPricing(true);
    const askedRegion = url.searchParams.get("region");
    const region = askedRegion && hasPricingRegion(askedRegion) ? askedRegion : HU_PRICING_REGION;
    const saved = url.searchParams.get("saved");
    const tail = saved ? `&saved=${encodeURIComponent(saved)}` : "";
    const backIso = (url.searchParams.get("iso") ?? "").trim().toUpperCase();
    const owners = countriesOfRegion(region);
    const iso = owners.includes(backIso) ? backIso : owners[0];
    if (iso) return redirect(res, `/countries?iso=${encodeURIComponent(iso)}&tab=price${tail}`);
    return redirect(res, `/countries/global-pricing?region=${encodeURIComponent(region)}${tail}`);
  }
  // GET /countries/global-pricing — the stand-alone pricing page of a region no country is priced on
  // (the logged-out homepage visitor's „Globális” sheet, a freshly created region).
  if (method === "GET" && path === "/countries/global-pricing") {
    const op = await currentOperator(req);
    if (!op) return redirect(res, "/login");
    await loadPricing(true);
    const askedRegion = url.searchParams.get("region") ?? "global";
    const region = hasPricingRegion(askedRegion) ? askedRegion : HU_PRICING_REGION;
    const owners = countriesOfRegion(region);
    if (owners[0]) return redirect(res, `/countries?iso=${encodeURIComponent(owners[0])}&tab=price`);
    const k = url.searchParams.get("saved");
    const notice = k ? { ok: k.startsWith("ok:"), text: k.replace(/^(ok|hiba):/, "") } : null;
    return send(res, 200, pricingPage(...(await pricingArgs(region, notice))));
  }
  // POST /pricing/tld-measure?tld=.eu — the registrar's NET yearly price for an ending
  // (ADR-0360 ③, the „Lekérdezés” button). Read-only at the registrar (a validate call
  // creates no order); the probe name is random so it is (almost) never taken.
  if (method === "POST" && path === "/pricing/tld-measure") {
    const op = await currentOperator(req);
    if (!op) return send(res, 401, JSON.stringify({ ok: false }), "application/json");
    const tld = (url.searchParams.get("tld") ?? "").trim().toLowerCase();
    if (!/^\.[a-z]{2,24}$/.test(tld)) return send(res, 400, JSON.stringify({ ok: false, reason: "bad_tld" }), "application/json");
    const probe = `citoviso-arproba-${Math.random().toString(36).slice(2, 10)}${tld}`;
    try {
      const p = await getRegistrar().getYearlyNetPrice(probe);
      return send(
        res,
        200,
        JSON.stringify({ ok: true, amount: Math.round(p.amount), currency: p.currency.toUpperCase(), measuredAt: new Date().toISOString() }),
        "application/json",
      );
    } catch (e) {
      console.warn(`[pricing] végződés-ár mérés sikertelen (${tld}): ${(e as Error).message}`); // i18n-exempt: operátori napló
      return send(res, 200, JSON.stringify({ ok: false }), "application/json");
    }
  }
  // GET /documents/a60?period=2026-11 | 2026-Q4 — ADR-0443: the A60 summary rows (reverse-
  // charge invoices per partner VAT number, net in HUF and thousand HUF) as CSV.
  if (method === "GET" && path === "/documents/a60") {
    const op = await currentOperator(req);
    if (!op) return redirect(res, "/login");
    const period = parseA60Period(url.searchParams.get("period"));
    if (!period) return send(res, 400, "period=YYYY-MM vagy YYYY-Qn", "text/plain; charset=utf-8");
    const summary = await a60Summary(period);
    res.setHeader("content-disposition", `attachment; filename="a60-${period.label}.csv"`);
    return send(res, 200, a60Csv(summary), "text/csv; charset=utf-8");
  }
  // POST /pricing/region — ADR-0443: a NEW pricing region with its own currency. Created
  // unconfirmed and without prices: incomplete (every order path fails closed on it) until
  // its tab is filled and saved.
  if (method === "POST" && path === "/pricing/region") {
    const op = await currentOperator(req);
    if (!op) return redirect(res, "/login");
    const form = await readBody(req);
    const id = (form.get("new_region") ?? "").trim().toLowerCase();
    const cur = (form.get("new_currency") ?? "").trim().toUpperCase();
    await loadPricing(true);
    const errs = newRegionErrors(id, cur);
    if (errs.length) {
      return redirect(res, `/pricing?saved=${encodeURIComponent(`hiba:Nem hoztam létre: ${errs.join("; ")}.`)}`);
    }
    await createPricingRegion(id, cur);
    console.log(`[pricing] új ár-régió: ${id} (${cur}) — ${op.operatorUserId}`); // i18n-exempt: operátori napló
    return redirect(
      res,
      `/pricing?region=${encodeURIComponent(id)}&saved=${encodeURIComponent("ok:Ár-régió létrehozva — töltse ki az alapdíjat és a modulárakat, utána árazható.")}`,
    );
  }
  // POST /pricing — persist the prices + the "confirmed" gate flip (per region).
  // POST /pricing/preview — „Országok / Árazás” 5. fázis (0156): the same form, nothing written; answers the
  // split (raise / cut), the earliest start date and the impact on the region's subscriptions (JSON + the
  // server-rendered summary the save dialog shows).
  if (method === "POST" && (path === "/pricing" || path === "/pricing/preview")) {
    const op = await currentOperator(req);
    if (!op) return path === "/pricing" ? redirect(res, "/login") : send(res, 401, JSON.stringify({ error: "login" }), "application/json");
    const form = await readBody(req);
    const isPreview = path === "/pricing/preview";
    // Elek K3: a field the form did NOT send keeps its stored value — `Number(null)` is 0,
    // which used to zero `custom_domain_monthly` and clamp `domain_max_price_eur` to 1 on
    // every save of the new /pricing page (it no longer carries those legacy fields).
    const region = form.get("region") ?? "";
    // „Országok / Árazás”: the country tab the form came from (the redirect lands back on it).
    const backIso = /^[A-Z]{2}$/.test(form.get("back_iso") ?? "") ? `&iso=${form.get("back_iso")}` : "";
    if (!hasPricingRegion(region)) {
      return redirect(res, `/pricing?saved=${encodeURIComponent("hiba:Nem mentettem: ismeretlen ár-régió.")}`);
    }
    const snap = pricingSnapshot(region);
    // ADR-0443: the page shows MAJOR units of the region's currency (9.90 €); the store holds
    // minor (990). HUF has no minor digits, so for the home market this is the identity.
    const money = (name: string): number | null => {
      const raw = form.get(name);
      if (raw === null || raw.trim() === "") return null;
      const v = Number(raw.replace(",", "."));
      return Number.isFinite(v) && v >= 0 ? majorToMinor(v, snap.currency) : null;
    };
    const num = (name: string, fallback: number): number => {
      const raw = form.get(name);
      if (raw === null || raw.trim() === "") return fallback;
      const v = Number(raw);
      return Number.isFinite(v) && v >= 0 ? v : fallback;
    };
    const moneyOr = (name: string, fallback: number): number => money(name) ?? fallback;
    const modulePrices: Record<string, number> = {};
    for (const m of MODULE_CATALOG) {
      if (m.spine) continue;
      // A field left empty keeps the stored price; on a non-home region an id never priced
      // stays missing (the region stays incomplete — fail closed, ADR-0443).
      const v = money(`m_${m.id}`) ?? snap.modulePrices.get(m.id);
      if (v !== undefined) modulePrices[m.id] = v;
    }
    // ADR-0128: a multilang SÁV-árai (`multilang6`, `multilang28`) nem katalógus-
    // modulok — egy modul csomagméretei —, ezért a fenti ciklus nem látja őket.
    // ⛔ Enélkül a mentés a mezőik értékét ELDOBNÁ, miközben a kártya azt ígéri, hogy
    // az árak operátor-szerkeszthetők. (A savePricing már írja mindhárom sort.)
    for (const t of MULTILANG_TIERS) {
      if (t.priceId === "multilang") continue; // az Alap a katalógus-sorral azonos
      const v =
        money(`m_${t.priceId}`) ??
        snap.modulePrices.get(t.priceId) ??
        (snap.region === HU_PRICING_REGION ? t.priceDefault : undefined);
      if (v !== undefined) modulePrices[t.priceId] = v;
    }
    // „Országok / Árazás” 5. fázis (0156, B — owner 2026-11-26): what goes UP waits for its start date
    // (≥ today + 30 days, refused otherwise), what goes DOWN is valid today. Validated before any write.
    const { budapestIsoDay } = await import("../text/budapestTime.js");
    const { splitPriceChange, schedulePriceRaise, recordAppliedCut } = await import("../pricing.js");
    const { priceChangeImpact, sendPriceChangeNotices } = await import("../payment/priceChange.js");
    const today = budapestIsoDay(new Date());
    const earliest = new Date(Date.parse(`${today}T12:00:00Z`) + 30 * 86_400_000).toISOString().slice(0, 10);
    const priceIn = {
      baseMonthly: moneyOr("base_monthly", snap.baseMonthly),
      annualFreeMonths: num("annual_free_months", snap.annualFreeMonths),
      modulePrices,
    };
    const split = splitPriceChange(snap.region, priceIn);
    const rawFrom = (form.get("effective_from") ?? "").trim();
    const raiseFrom = split.raise ? (/^\d{4}-\d{2}-\d{2}$/.test(rawFrom) ? rawFrom : null) : null;
    const fromError = split.raise
      ? !raiseFrom
        ? `Áremelésnél kezdő dátum kell — legkorábban ${earliest}.`
        : raiseFrom < earliest
          ? `A kezdő dátum túl korai — legkorábban ${earliest} (a mentés napja + 30 nap).`
          : null
      : null;
    if (isPreview) {
      const impact = await priceChangeImpact(snap.region, { raise: split.raise?.next ?? null, raiseFrom: raiseFrom ?? earliest, cut: split.cut?.next ?? null }, today);
      const { priceChangeSummary } = await import("./priceChangeViews.js");
      return send(
        res,
        200,
        JSON.stringify({ raise: !!split.raise, cut: !!split.cut, earliest, raiseFrom: raiseFrom ?? earliest, fromError, summaryHtml: priceChangeSummary(impact, { raise: !!split.raise, cut: !!split.cut, earliest }) }),
        "application/json",
      );
    }
    if (fromError) {
      return redirect(res, `/pricing?region=${encodeURIComponent(snap.region)}${backIso}&saved=${encodeURIComponent(`hiba:Nem mentettem: ${fromError}`)}`);
    }
    // ADR-0285 / ADR-0286: the GLOBAL lead-offer parameters ride on every region's form.
    // Validated BEFORE anything is written — a refused value must not leave half a save.
    const escalation = escalationFromForm(form, await getEscalationConfig());
    if (escalation && escalationConfigErrors(escalation).length) {
      return redirect(
        res,
        `/pricing?region=${encodeURIComponent(snap.region)}${backIso}&saved=${encodeURIComponent(
          "hiba:Nem mentettem: a Lead-ajánlatok egyik mezője a megengedett tartományon kívül esik, vagy ütközik egy másikkal.",
        )}`,
      );
    }
    // ADR-0342: the free-trial section, the same rule — refused before anything is written.
    const trial = freeTrialFromForm(form, await getFreeTrialConfig());
    if (trial && freeTrialConfigErrors(trial).length) {
      return redirect(
        res,
        `/pricing?region=${encodeURIComponent(snap.region)}${backIso}&saved=${encodeURIComponent(
          "hiba:Nem mentettem: az Ingyenes próba egyik mezője a megengedett tartományon kívül esik.",
        )}`,
      );
    }
    // ADR-0346: the ONE coupon section, the same rule. A trial save from a tab without the
    // section still writes the EFFECTIVE coupon first: setFreeTrialConfig drops the legacy
    // couponPercent the getter migrates from (ADR-0342), and it must not vanish silently.
    const coupon = couponFromForm(form, await getCouponConfig()) ?? (trial ? await getCouponConfig() : null);
    if (coupon && couponConfigErrors(coupon).length) {
      return redirect(
        res,
        `/pricing?region=${encodeURIComponent(snap.region)}${backIso}&saved=${encodeURIComponent(
          "hiba:Nem mentettem: a Kupon egyik mezője a megengedett tartományon kívül esik.",
        )}`,
      );
    }
    // ADR-0360 ①③: the package composition and the ending list — the same rule, refused
    // before anything is written. An older tab without the fields leaves both alone.
    const pkg = parsePackageAssignment(form.get("pkg_json"));
    if (form.get("pkg_json") !== null && (!pkg || packageAssignmentErrors(pkg).length)) {
      const why = pkg ? packageAssignmentErrors(pkg).map((e) => `${e.kind}:${e.module}`).join(", ") : "olvashatatlan";
      console.warn(`[pricing] csomag-összetétel elutasítva: ${why}`); // i18n-exempt: operátori napló
      return redirect(
        res,
        `/pricing?region=${encodeURIComponent(snap.region)}${backIso}&saved=${encodeURIComponent(
          "hiba:Nem mentettem: a csomagok összetétele érvénytelen (egy modul nem lehet alacsonyabb csomagban, mint amire épül).",
        )}`,
      );
    }
    // The ending table travels in MAJOR units too (fee: the region's currency; cost and cap:
    // each ending's own cost currency) — back to minor before the rules judge it.
    const tlds = parseTldRows(form.get("tld_json"))?.map((t) => ({
      ...t,
      costNet: t.costNet === null ? null : majorToMinor(t.costNet, t.costCurrency),
      maxCost: majorToMinor(t.maxCost, t.costCurrency),
      monthlyFee: majorToMinor(t.monthlyFee, snap.currency),
    })) ?? null;
    if (form.get("tld_json") !== null && (!tlds || tldRowErrors(tlds).length)) {
      console.warn(`[pricing] végződés-lista elutasítva: ${tlds ? tldRowErrors(tlds).join("; ") : "olvashatatlan"}`); // i18n-exempt: operátori napló
      return redirect(
        res,
        `/pricing?region=${encodeURIComponent(snap.region)}${backIso}&saved=${encodeURIComponent(
          "hiba:Nem mentettem: a végződés-tábla hibás (mért ár nélkül vagy a plafon felett nem kínálható végződés).",
        )}`,
      );
    }
    try {
      if (pkg) await savePackageAssignment(pkg);
      if (tlds) await saveDomainTlds(snap.region, tlds);
      if (escalation) await setEscalationConfig(escalation);
      if (coupon) await setCouponConfig(coupon);
      if (trial) await setFreeTrialConfig(trial);
      // 0156: the raised items keep today's price in the tables (their raise is scheduled below); the cut
      // items and every other field are written now.
      const keepOld = split.raise?.old;
      await savePricing({
        region: snap.region,
        currency: snap.currency,
        baseMonthly: keepOld?.base ?? priceIn.baseMonthly,
        annualFreeMonths: keepOld?.freeMonths ?? priceIn.annualFreeMonths,
        customDomainMonthly: moneyOr("custom_domain_monthly", snap.customDomainMonthly),
        // ADR-0093/0094/0109 domain terms (cap, commitment, ENTRY threshold, buyout).
        domainMaxPriceEur: num("domain_max_price_eur", snap.domainMaxPriceEur),
        domainMinCommitmentMonths: num("domain_min_commitment_months", snap.domainMinCommitmentMonths),
        domainMinPackageMonthly: moneyOr("domain_min_package_monthly", snap.domainMinPackageMonthly),
        domainBuyoutPrice: moneyOr("domain_buyout_price", snap.domainBuyoutPrice),
        pricingConfirmed: form.get("pricing_confirmed") === "on",
        // ADR-0360 ②: only a form that carries the domain panel may flip the switch.
        ...(form.get("dom_present") === "1" ? { domainFreeInPackage: form.get("domain_free_in_package") === "on" } : {}),
        ...(form.get("dom_present") === "1" ? { ownDomainOffered: form.get("own_domain_offered") === "on" } : {}),
        modulePrices: { ...modulePrices, ...(keepOld?.modules ?? {}) },
      });
      if (snap.region === HU_PRICING_REGION) {
        await setDisabledModules(
          MODULE_CATALOG.filter((m) => !m.spine && form.get(`sell_${m.id}`) !== "on").map((m) => m.id),
        );
      }
      if (split.cut) await recordAppliedCut(snap.region, split.cut, today, op.username);
      if (split.raise && raiseFrom) {
        // The impact BEFORE the raise is scheduled (after it, „now” would already contain it).
        const impact = await priceChangeImpact(snap.region, { raise: split.raise.next, raiseFrom, cut: null }, today);
        const id = await schedulePriceRaise(snap.region, split.raise, raiseFrom, op.username);
        const notices = await sendPriceChangeNotices(id, impact);
        console.log(`[pricing] áremelés ütemezve: ${snap.region} ${raiseFrom}-tól — ${op.username}; értesítő: ${notices.sent} előfizető (${notices.skipped} cím nélkül)`); // i18n-exempt: operátori napló
        return redirect(
          res,
          `/pricing?region=${encodeURIComponent(snap.region)}${backIso}&saved=${encodeURIComponent(
            `ok:Árazás mentve. Az áremelés ${raiseFrom}-tól érvényes; ${notices.sent} előfizető kapott értesítő levelet.${split.cut ? " Az árcsökkenés már érvényes." : ""}`,
          )}`,
        );
      }
      // encodeURIComponent is NOT optional here: an accented string dropped raw
      // into a Location header gets latin-1'd by the client, and the page came
      // back showing "�raz�s mentve." The error branch below always did it right.
      return redirect(
        res,
        `/pricing?region=${encodeURIComponent(snap.region)}${backIso}&saved=${encodeURIComponent("ok:Árazás mentve.")}`,
      );
    } catch (err) {
      return redirect(
        res,
        `/pricing?saved=${encodeURIComponent(`hiba:Mentés sikertelen: ${(err as Error).message}`)}`,
      );
    }
  }
  // GET /leads (with optional filter/sort/page query params) · GET /leads/options?col=<facet>&… —
  // one header filter's full option list for the same query (ADR-0613: a long list is fetched by the popup).
  if (method === "GET" && (path === "/leads" || path === "/leads/options")) {
    const sp = url.searchParams;
    const dir = sp.get("dir");
    const q: LeadQuery = {
      sort: sp.get("sort") ?? undefined,
      dir: dir === "asc" ? "asc" : dir === "desc" ? "desc" : undefined,
      disqualified: sp.get("disqualified") ?? undefined,
      name: sp.get("name") ?? undefined,
      // Multi-select columns arrive as repeated params (?qualification=a&qualification=b).
      region: sp.getAll("region").filter(Boolean),
      country: sp.getAll("country").filter(Boolean),
      city: sp.getAll("city").filter(Boolean),
      qualification: sp.getAll("qualification").filter(Boolean),
      contact: sp.getAll("contact").filter(Boolean),
      mock: sp.getAll("mock").filter(Boolean),
      // ADR-0386: the filter row — an unknown value is dropped, not echoed back.
      client: isClientFilter(sp.get("client")) ? (sp.get("client") as string) : undefined,
      minPhotos: sp.get("minPhotos") ? Number(sp.get("minPhotos")) : undefined,
      minMaterial: sp.get("minMaterial") ? Number(sp.get("minMaterial")) : undefined,
      minMatch: sp.get("minMatch") ? Number(sp.get("minMatch")) : undefined,
      // "?all=1" is the operator's EXPLICIT "show me everything" — kept in the query
      // so the view can carry it through a disqualified/active switch. Without that,
      // the cleared list silently snapped back to the default (Elek FK-003).
      all: sp.get("all") === "1",
      // ADR-0613: the page lives in the URL (back button, shareable link); the size is fixed (LEAD_PAGE_SIZE).
      page: Number(sp.get("page")) >= 1 ? Math.floor(Number(sp.get("page"))) : undefined,
    };
    // DEFAULT FILTER (owner decree): a fresh /leads shows the ACTIONABLE leads — no or
    // outdated website with at least one gathered image — not all 590. It applies ONLY
    // when no filter is set; sorting keeps it, an explicit "?all=1" (the clear button)
    // drops it, and any manual filter takes over. Injected into q so the header renders
    // it as live filter state and it survives adding another filter. The predicate
    // itself lives in defaultLeadQuery() — the dashboard chip counts the same thing.
    // Lead-állomány (2026-11-12): a card number opens exactly the leads it counted — the
    // same classifier, so no default filter on top of it.
    const stock = sp.get("stock");
    if (stock && parseStockFilter(stock)) {
      q.stock = stock;
      q.stockDays = isStockPreset(sp.get("stockDays")) ? (sp.get("stockDays") as string) : "0";
    }
    if (!anyLeadFilter(q) && !q.all && q.disqualified !== "1" && !q.stock) {
      Object.assign(q, defaultLeadQuery());
    }
    // Built on the lead-list worker thread (leadListPool.ts): the same page, but the 5 s it takes
    // no longer holds up every other click on the console (owner 2026-11-29 „igen kérem!”).
    if (path === "/leads/options") {
      const col = url.searchParams.get("col") ?? "";
      if (!(LEAD_FACET_KEYS as readonly string[]).includes(col)) return send(res, 400, "unknown col", "text/plain; charset=utf-8");
      return send(res, 200, await renderLeadFacet(q, col as LeadFacetKey), "text/html; charset=utf-8", { "cache-control": "no-store" });
    }
    return send(res, 200, await renderLeadsPage(q));
  }
  // GET /partners — partner registry list (PARTNER-UI-SPEC.md: the financial/CRM
  // face of a counterparty; separate surface from the lead list by owner decree).
  if (method === "GET" && path === "/partners") {
    const t = url.searchParams.get("type");
    const q: PartnerListQuery = {
      q: url.searchParams.get("q")?.trim() || undefined,
      type: t === "customer" || t === "supplier" ? t : undefined,
    };
    return send(res, 200, partnersPage(await listPartners(q), q));
  }
  // GET /domains — the domain registry (SUB-E, approved hybrid 2026-11-04): every name we
  // bought and hold, its life path, expiry and cover. Read-only; `?open=<id>` deep-links the drawer.
  // ADR-0608: Domain-ügyintézés — the desk of „connect an existing domain” (Neo or any operator).
  if (path === "/domain-desk" || path.startsWith("/domain-desk/")) {
    const own = await import("../domains/ownDomain.js");
    const views = await import("./domainDeskViews.js");
    const op = await currentOperator(req);
    if (!op) return redirect(res, "/login");
    if (method === "GET" && path === "/domain-desk") return send(res, 200, views.domainDeskListPage(await own.listConnections()));
    const m = /^\/domain-desk\/([0-9a-f-]{36})(?:\/(reveal|say|configured|cancel))?$/i.exec(path);
    if (m) {
      const id = m[1]!;
      const c = await own.getConnection(id);
      if (!c) return send(res, 404, "Not found");
      const page = async (extra: { secret?: import("../domains/ownDomain.js").RevealedLogin | null; notice?: string | null } = {}) => {
        res.setHeader("Cache-Control", "no-store");
        const fresh = (await own.getConnection(id))!;
        return send(res, 200, views.domainDeskDetailPage(fresh, await own.threadOf(id), { nameservers: await own.nameserversOf(id), targetIp: config.domains.serverIp, ...extra }));
      };
      if (method === "GET" && !m[2]) return page();
      if (method === "POST") {
        const form = await readBody(req);
        const who = op.username;
        try {
          if (m[2] === "reveal") return page({ secret: await own.revealLogin(id, who) });
          if (m[2] === "say") await own.colleagueSay(id, String(form.get("text") ?? "").slice(0, 8000), { ask: form.get("ask") === "1" });
          if (m[2] === "configured") await own.markConfigured(id, who);
          if (m[2] === "cancel") await own.cancelConnection(id, who, String(form.get("reason") ?? "").slice(0, 2000));
        } catch (e) {
          return page({ notice: e instanceof own.OwnDomainError ? T(consoleLang(), "Ebben az állapotban ez nem lehetséges.") : (e as Error).message });
        }
        return redirect(res, `/domain-desk/${id}`);
      }
    }
    return send(res, 404, "Not found");
  }
  if (method === "GET" && path === "/domains") {
    const now = new Date();
    const all = await listDomains(now);
    return send(res, 200, domainsPage(all, domainStats(all, now), parseDomainsQuery(url), now));
  }
  // Shared query-string reader for the Bizonylatok filters (page + CSV export).
  const partnerDocQueryFrom = (u: URL): PartnerDocQuery => {
    const paid = u.searchParams.get("paid");
    const date = (k: string) => {
      const v = u.searchParams.get(k) ?? "";
      return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined;
    };
    const cur = u.searchParams.get("currency") ?? "";
    return {
      type: resolveDocType(u.searchParams.get("type") ?? undefined)?.id,
      paid: paid === "1" ? true : paid === "0" ? false : undefined,
      q: u.searchParams.get("q")?.trim() || undefined,
      no: u.searchParams.get("no")?.trim() || undefined,
      partner: u.searchParams.get("partner")?.trim() || undefined,
      from: date("from"),
      to: date("to"),
      dueFrom: date("dueFrom"),
      dueTo: date("dueTo"),
      currency: /^[A-Z]{3}$/.test(cur) ? cur : undefined,
      src: ((v) => (v === "system" || v === "manual" ? v : undefined))(u.searchParams.get("src")),
    };
  };
  // GET /documents — the global document list: ONE searchable table over all
  // partners' documents; direction is a FILTER, not a section (owner decree).
  if (method === "GET" && path === "/documents") {
    const dq = partnerDocQueryFrom(url);
    const page = Number.parseInt(url.searchParams.get("page") ?? "1", 10);
    return send(res, 200, documentsPage(await getDocuments(dq, undefined, { page }), dq));
  }
  // GET /documents.csv — the same filtered list for Excel. `all` is deliberate:
  // the export ships every matching row, never just the page on screen.
  if (method === "GET" && path === "/documents.csv") {
    const csv = buildDocumentsCsv(await getDocuments(partnerDocQueryFrom(url), undefined, { all: true }));
    res.writeHead(200, {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="bizonylatok.csv"`,
    });
    res.end(csv);
    return;
  }
  // GET/POST /documents/new — manual document registration (the door a
  // supplier invoice arrives through; source='manual').
  if (path === "/documents/new") {
    const formOpts = async () => ({
      partners: await listPartnerOptions(),
      entities: await listLegalEntities(),
      canBootstrapEntity: Boolean(config.legalEntity.name),
    });
    if (method === "GET") return send(res, 200, documentNewPage(await formOpts()));
    if (method === "POST") {
      const form = await readBody(req);
      const values: Record<string, string> = {};
      for (const [k, val] of form) if (k !== "file_data") values[k] = val;
      const get = (k: string) => (form.get(k) ?? "").trim() || null;
      const bad = async (message: string) =>
        send(res, 200, documentNewPage(await formOpts(), values, message));
      // ONE type field (owner decree): "Vevői számla" / "Szállítói számla" / … —
      // direction + doc_type come from the catalog, never typed by the operator.
      const typeOpt = resolveDocType(get("type") ?? undefined);
      const partnerId = get("partner_id");
      const legalEntityId = get("legal_entity_id");
      const documentNumber = get("document_number");
      const issueDate = get("issue_date");
      if (!typeOpt) return bad("Válassz számlatípust.");
      if (!partnerId) return bad("Partner nélkül nincs bizonylat — válassz, vagy rögzíts újat.");
      if (!legalEntityId) return bad("A könyvelőcég (jogi entitás) kötelező.");
      if (!documentNumber) return bad("A bizonylatszám kötelező (ami a számlán áll).");
      if (!issueDate) return bad("A kelte kötelező.");
      const num = (s: string | null): number | null => {
        if (!s) return null;
        const n = Number(s.replace(/\s/g, "").replace(",", "."));
        return Number.isFinite(n) ? n : null;
      };
      const gross = num(get("gross"));
      if (gross === null || gross === 0) return bad("A bruttó összeg kötelező (sztornónál negatív).");
      const net = num(get("net")) ?? gross; // AAM/simple case: net = gross
      const paid = form.get("paid") === "on";
      // Számlakép: base64 dataURL from the client (tenant-admin upload pattern)
      // → written into the SHARED sites/_documents/ store (every tree sees it).
      let documentFile: string | null = null;
      let documentMime: string | null = null;
      const fileData = form.get("file_data") ?? "";
      if (fileData) {
        const m = /^data:(application\/pdf|image\/jpeg|image\/png);base64,(.+)$/.exec(fileData);
        if (!m) return bad("A számlakép csak PDF, JPG vagy PNG lehet.");
        const buf = Buffer.from(m[2]!, "base64");
        if (buf.length > 8 * 1024 * 1024) return bad("A számlakép túl nagy (max 8 MB).");
        const ext = m[1] === "application/pdf" ? "pdf" : m[1] === "image/png" ? "png" : "jpg";
        const dir = `sites/_documents/${issueDate.slice(0, 4)}`;
        await mkdir(dir, { recursive: true });
        documentFile = `${dir}/${randomUUID()}.${ext}`;
        await writeFile(documentFile, buf);
        documentMime = m[1]!;
      }
      await createDocument({
        legalEntityId,
        direction: typeOpt.direction,
        docType: typeOpt.docType,
        partnerId,
        documentNumber,
        issueDate,
        fulfillmentDate: get("fulfillment_date"),
        dueDate: get("due_date"),
        net,
        vat: gross - net,
        gross,
        currency: get("currency") ?? "HUF",
        vatTreatment: get("vat_treatment"),
        paid,
        paidAt: paid ? (get("paid_at") ?? issueDate) : null,
        note: get("note"),
        documentFile,
        documentMime,
      });
      return redirect(res, `/documents?q=${encodeURIComponent(documentNumber)}`);
    }
  }
  // POST /entities/bootstrap — create the first legal entity from LEGAL_ENTITY_* env.
  if (method === "POST" && path === "/entities/bootstrap") {
    if (!config.legalEntity.name) return redirect(res, "/documents/new");
    await bootstrapLegalEntityFromConfig(config.legalEntity);
    return redirect(res, "/documents/new");
  }
  // GET/POST /partners/new — manual partner registration (suppliers never
  // arrive via a payment; the auto path stays upsertPartnerFromOrder).
  if (path === "/partners/new") {
    if (method === "GET") return send(res, 200, partnerNewPage());
    if (method === "POST") {
      const form = await readBody(req);
      const values: Record<string, string> = {};
      for (const [k, val] of form) values[k] = val;
      const get = (k: string) => (form.get(k) ?? "").trim() || null;
      const name = get("name");
      const isSupplier = form.get("is_supplier") === "on";
      const isCustomer = form.get("is_customer") === "on";
      const country = (get("country") ?? "HU").toUpperCase();
      let taxNumber = get("tax_number");
      const euVatRaw = get("eu_vat_number");
      const bad = (message: string) => send(res, 200, partnerNewPage(values, { message }));
      if (!name) return bad("A jogi név kötelező.");
      if (!isSupplier && !isCustomer) return bad("Legalább egy szerep kell: szállító és/vagy vevő.");
      if (!/^[A-Z]{2}$/.test(country)) return bad("Az ország ISO-2 kód (pl. HU, DE).");
      if (taxNumber && country === "HU") {
        const problem = huTaxNumberProblem(taxNumber);
        if (problem) return bad(`Adószám: ${problem}`);
        taxNumber = normalizeHuTaxNumber(taxNumber);
      }
      let euVatNumber: string | null = null;
      if (euVatRaw) {
        const parsed = parseEuVat(euVatRaw, country);
        if (!parsed) return bad("A közösségi adószám alakja nem érvényes (pl. DE812871812).");
        euVatNumber = parsed.formatted;
      }
      const result = await createPartner({
        name,
        isCustomer,
        isSupplier,
        taxNumber,
        euVatNumber,
        registrationNo: get("registration_no"),
        country,
        zip: get("zip"),
        city: get("city"),
        address: get("address"),
        email: get("email"),
        phone: get("phone"),
        note: get("note"),
        bankAccountNo: get("bank_account_no"),
        bankName: get("bank_name"),
      });
      if (!result.ok)
        return send(res, 200, partnerNewPage(values, { message: result.error, existingId: result.existingId }));
      return redirect(res, `/partner/${result.id}`);
    }
  }
  // GET /partner/:id — the partner sheet (approved plan: assets/design-refs/console/partner-adatlap/,
  // A — Fülek). POST /partner/:id/edit — save the billing identity + contacts.
  const partnerMatch = /^\/partner\/([0-9a-f-]{36})$/i.exec(path);
  const partnerEditMatch = /^\/partner\/([0-9a-f-]{36})\/edit$/i.exec(path);
  const renderPartner = async (
    id: string,
    want: string | null,
    edit: PartnerEditState,
    status = 200,
    compose: ComposeState = {},
  ): Promise<void> => {
    const d = await getPartnerDetail(id);
    if (!d) return send(res, 404, layout("404", "<p>Nincs ilyen partner.</p>"));
    const prof = await getPartnerProfile({ tenantId: d.tenant?.tenantId ?? null, phone: d.phone }, partnerFmtTime);
    const hasTenant = Boolean(prof.relations.tenant);
    // „contacts” was the old Kontaktok tab — its content lives on the data tab now.
    const t = want === "contacts" ? "data" : want;
    const tab: PartnerTab =
      t === "data" || t === "documents" || t === "activity" || t === "messages"
        ? t
        : t === "subscription" && d.isCustomer
          ? "subscription"
          : (t === "domain" || t === "usage") && hasTenant
            ? t
            : "overview";
    const timeline = tab === "activity" ? await getPartnerTimeline(d.id) : [];
    const docQuery = partnerDocQueryFrom(url);
    // Overview derives its KPI strip + monthly chart FROM the rows, so it needs
    // every document; only the Számlák/Bizonylatok tab itself is paginated.
    const docs =
      tab === "documents" || tab === "overview"
        ? tab === "overview"
          ? await getPartnerDocuments(d.id, {}, { all: true })
          : await getPartnerDocuments(d.id, docQuery, {
              page: Number.parseInt(url.searchParams.get("page") ?? "1", 10),
            })
        : null;
    const contacts = tab === "data" ? await getEditableContacts(d.id) : [];
    const usage = tab === "usage" ? await partnerActivityHtml({ partnerId: d.id, tenantId: prof.relations.tenant?.id ?? null }) : null;
    if (tab === "messages") await settlePartnerMessages();
    const thread = await getPartnerThread(d.id);
    const mf = url.searchParams.get("f") as MessageFilter | null;
    const sentId = url.searchParams.get("sent");
    const sentMsg = sentId ? thread?.messages.find((x) => x.key === `pm:${sentId}`) : undefined;
    const messagesHtml =
      tab === "messages" && thread
        ? messagesTab(d.id, thread, mf && MESSAGE_FILTERS.includes(mf) ? mf : "all", {
            ...compose,
            flash: compose.flash ?? (sentMsg?.status ? { ok: sentMsg.status !== "failed", text: outcomeText(sentMsg.status) } : null),
          })
        : undefined;
    return send(
      res,
      status,
      partnerPage(d, tab, timeline, docs, docQuery, contacts, { profile: prof, edit, usageHtml: usage, messagesHtml, waiting: thread?.waiting ?? 0 }),
    );
  };
  if (method === "GET" && partnerMatch) {
    const editOpen = url.searchParams.get("edit") === "1";
    // „Átveszem a partnerre” (Figyelendő): the lead's phone arrives prefilled, nothing is
    // written until the operator presses Mentés.
    const phone = url.searchParams.get("phone");
    const saved = url.searchParams.get("saved");
    return renderPartner(partnerMatch[1]!, url.searchParams.get("tab"), {
      open: editOpen,
      values: editOpen && phone ? { phone } : undefined,
      savedAt: saved && /^\d{2}:\d{2}$/.test(saved) ? saved : null,
    });
  }
  if (method === "POST" && partnerEditMatch) {
    const id = partnerEditMatch[1]!;
    const op = await currentOperator(req);
    const form = await readBody(req);
    const get = (k: string) => String(form.get(k) ?? "");
    // Contact rows arrive indexed (c0_kind, c1_email, …); a removed row leaves a gap.
    const idx = new Set<number>();
    for (const [k] of form) {
      const m = /^c(\d+)_kind$/.exec(k);
      if (m) idx.add(Number(m[1]));
    }
    const kinds = new Set(["billing", "general", "technical", "legal"]);
    const contacts: PartnerContactInput[] = [...idx]
      .sort((a, b) => a - b)
      .map((i) => ({
        id: /^[0-9a-f-]{36}$/i.test(get(`c${i}_id`)) ? get(`c${i}_id`) : null,
        kind: (kinds.has(get(`c${i}_kind`)) ? get(`c${i}_kind`) : "general") as PartnerContactInput["kind"],
        name: get(`c${i}_name`),
        email: get(`c${i}_email`),
        phone: get(`c${i}_phone`),
        primary: get(`c${i}_primary`) === "1",
      }));
    const input = {
      name: get("name"),
      country: get("country"),
      zip: get("zip"),
      city: get("city"),
      address: get("address"),
      taxNumber: get("tax_number"),
      euVatNumber: get("eu_vat_number"),
      email: get("email"),
      phone: get("phone"),
      note: get("note"),
      contacts,
      syncBilling: get("sync_billing") === "1",
    };
    const r = await updatePartner(id, input, op?.operatorUserId ?? null);
    if (!r.ok) {
      const values: Record<string, string> = {};
      for (const k of ["name", "country", "zip", "city", "address", "tax_number", "eu_vat_number", "email", "phone", "note"]) values[k] = get(k);
      // Re-index the rows 0..n so the field names and the problem keys line up.
      return renderPartner(id, "data", { open: true, values, contacts, problems: r.problems }, 422);
    }
    const hhmm = partnerFmtTime(new Date().toISOString()).slice(11);
    return redirect(res, `/partner/${id}?tab=data&saved=${encodeURIComponent(hhmm)}`);
  }
  // „Üzenetváltások” (M1, ADR-0421). POST /partner/:id/message — a manual e-mail / SMS;
  // GET /partner/:id/message/:mid — one bubble's state (the JS follows a queued SMS);
  // POST /partner/:id/message/:mid/retry — „újra” on a failed one. JSON for the JS client,
  // a redirect back to the tab without JS.
  const pmSend = /^\/partner\/([0-9a-f-]{36})\/message$/i.exec(path);
  const pmOne = /^\/partner\/([0-9a-f-]{36})\/message\/([0-9a-f-]{36})$/i.exec(path);
  const pmRetry = /^\/partner\/([0-9a-f-]{36})\/message\/([0-9a-f-]{36})\/retry$/i.exec(path);
  if ((method === "POST" && (pmSend || pmRetry)) || (method === "GET" && pmOne)) {
    const wantsJson = String(req.headers.accept ?? "").includes("application/json");
    const json = (code: number, body: unknown) => {
      res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify(body));
    };
    const pid = (pmSend ?? pmOne ?? pmRetry)![1]!;
    const bubble = async (mid: string) => {
      const t = await getPartnerThread(pid);
      const msg = t?.messages.find((x) => x.key === `pm:${mid}`);
      return msg && t ? { key: msg.key, status: msg.status, html: messageBubble(msg, pid, t.partnerName, true) } : null;
    };
    if (pmOne) {
      await settlePartnerMessages();
      const b = await bubble(pmOne[2]!);
      return b ? json(200, b) : json(404, { error: "not found" });
    }
    const op = await currentOperator(req);
    if (!op) return wantsJson ? json(401, { ok: false, problems: { form: "Jelentkezzen be újra." } }) : redirect(res, "/login");
    const form = await readBody(req);
    const get = (k: string) => String(form.get(k) ?? "");
    const input = { channel: get("channel"), to: get("to"), subject: get("subject"), body: get("body"), sign: get("sign") === "1" };
    const r = pmRetry ? await retryPartnerMessage(pid, pmRetry[2]!) : await sendPartnerMessage(pid, input, op.displayName);
    if (wantsJson) {
      if (!r.ok) return json(422, r);
      const b = await bubble(r.id);
      return json(200, { ...r, ...b, status: r.status });
    }
    if (!r.ok && !pmRetry) {
      const t = await getPartnerThread(pid);
      if (!t) return send(res, 404, layout("404", "<p>Nincs ilyen partner.</p>"));
      return renderPartner(pid, "messages", { open: false }, 422, {
        values: { ...input, sign: input.sign ? "1" : "0" },
        problems: r.problems,
      });
    }
    const flash = r.ok ? `&sent=${encodeURIComponent(r.id)}` : "";
    return redirect(res, `/partner/${pid}?tab=messages${flash}${r.ok ? `#m-pm-${r.id}` : ""}`);
  }
  // GET /partner/:id/documents.csv — the filtered document list for Excel
  // (UTF-8 BOM + semicolon separator: opens correctly in Hungarian Excel).
  const partnerCsvMatch = /^\/partner\/([0-9a-f-]{36})\/documents\.csv$/i.exec(path);
  if (method === "GET" && partnerCsvMatch) {
    const csv = buildDocumentsCsv(
      await getPartnerDocuments(partnerCsvMatch[1]!, partnerDocQueryFrom(url), { all: true }),
    );
    res.writeHead(200, {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="bizonylatok-${partnerCsvMatch[1]!.slice(0, 8)}.csv"`,
    });
    res.end(csv);
    return;
  }
  // GET /accounting-document/:id/file — the stored document image (Számlakép).
  const docFileMatch = /^\/accounting-document\/([0-9a-f-]{36})\/file$/i.exec(path);
  if (method === "GET" && docFileMatch) {
    const f = await getDocumentFile(docFileMatch[1]!);
    if (!f) return send(res, 404, layout("404", "<p>Ehhez a bizonylathoz nincs tárolt számlakép.</p>"));
    // ADR-0414: a mirrored system invoice streams the provider's PDF from the DB.
    if (f.bytes) {
      res.writeHead(200, { "content-type": f.mime, "content-disposition": "inline" });
      res.end(f.bytes);
      return;
    }
    try {
      const abs = path_mod.resolve(process.cwd(), f.file);
      const buf = await readFile(abs);
      res.writeHead(200, {
        "content-type": f.mime ?? "application/pdf",
        "content-disposition": "inline",
      });
      res.end(buf);
    } catch {
      return send(res, 404, layout("404", "<p>A számlakép-fájl nem található a tárban.</p>"));
    }
    return;
  }
  // GET /scrape — launcher + live log + run history (PILOT.md §7d ①).
  // GET /duplicates — suspected-duplicate groups awaiting a ruling.
  if (method === "GET" && path === "/duplicates") {
    // The candidate scan reads every live lead's whole `raw` (25 s on the VPS, 2026-11-26) → served
    // from a stale-while-revalidate cache; what changed since is filtered FRESH on every view, so a
    // verdict or a merge just made never shows its group again: a decided pair (lead_link) and a lead
    // that left the live set (merged/terminated/disqualified) drop out.
    const cands = await swr("duplicates.candidates", DUP_CACHE_TTL_MS, () => findDuplicateCandidates(300));
    const ids = [...new Set(cands.flatMap((c) => [c.a.id, c.b.id]))];
    const decided = new Set((await db.selectFrom("lead_link").select(["lead_a", "lead_b"]).execute()).map((l) => `${l.lead_a}|${l.lead_b}`));
    const gone = new Set(
      ids.length
        ? (await db.selectFrom("lead").select("id").where("id", "in", ids).where("lifecycle_status", "in", ["terminated", "disqualified"]).execute()).map((l) => l.id)
        : [],
    );
    const live = cands.filter((c) => !decided.has(`${c.a.id}|${c.b.id}`) && !decided.has(`${c.b.id}|${c.a.id}`) && !gone.has(c.a.id) && !gone.has(c.b.id));
    const clusters = clusterCandidates(live);
    return send(res, 200, duplicatesPage(clusters));
  }
  // POST /duplicates/rule — the operator's verdict for one group. Stored per
  // pair (that is the exact unit of knowledge) but decided once per group.
  if (method === "POST" && path === "/duplicates/rule") {
    const form = await readBody(req);
    const verdict = form.get("verdict") ?? "";
    const keptId = form.get("kept") ?? undefined;
    const signal = form.get("signal") ?? undefined;
    let pairs: { a: string; b: string }[] = [];
    try {
      pairs = JSON.parse(form.get("pairs") ?? "[]");
    } catch {
      return redirect(res, "/duplicates");
    }
    if (!["duplicate", "same_owner", "unrelated"].includes(verdict)) {
      return redirect(res, "/duplicates");
    }
    for (const p of pairs) {
      await ruleOnPair({
        aId: p.a,
        bId: p.b,
        verdict: verdict as DupVerdict,
        keptId,
        signal,
      });
    }
    return redirect(res, "/duplicates");
  }
  if (method === "GET" && path === "/scrape") {
    await loadRegions(true); // operator-defined areas (0018), not just the built-ins
    const regions = Object.values(REGIONS).map((r) => ({ id: r.id, label: r.label }));
    const notice = url.searchParams.get("hiba");
    return send(res, 200, scrapePage(await getScrapeJob(), await getScrapeRuns(), regions, notice));
  }
  // POST /scrape/start — enqueue for the separate worker (ADR-0497; one at a time).
  if (method === "POST" && path === "/scrape/start") {
    const form = await readBody(req);
    const regionId = form.get("region") ?? "";
    await loadRegions(true); // operator-defined areas (0018)
    if (!REGIONS[regionId]) return redirect(res, "/scrape?hiba=Ismeretlen%20régió");
    const cap = form.get("cap") ? Number(form.get("cap")) : undefined;
    const err = await startScrapeJob(regionId, cap);
    return redirect(res, err ? `/scrape?hiba=${encodeURIComponent(err)}` : "/scrape");
  }
  // GET /map — everything scraped so far on one map (coverage + blank spots).
  if (method === "GET" && path === "/scrape/map") {
    return send(res, 200, mapPage(await listLeadsForMap(), await listRegions()));
  }
  // GET /regions — scrape-area admin (define WHERE we hunt).
  if (method === "GET" && path === "/scrape/regions") {
    return send(res, 200, regionsPage(await listRegions(), url.searchParams.get("ok") ?? undefined));
  }
  // POST /regions — create or update an area (id = stable slug; runs reference it).
  if (method === "POST" && path === "/scrape/regions") {
    const form = await readBody(req);
    const num = (k: string) => Number(String(form.get(k) ?? "").replace(",", "."));
    const id = (form.get("id") ?? "").trim().toLowerCase();
    const label = (form.get("label") ?? "").trim();
    const centerLat = num("centerLat"), centerLon = num("centerLon"), radiusKm = num("radiusKm");
    const valid =
      /^[a-z0-9-]+$/.test(id) && label &&
      [centerLat, centerLon, radiusKm].every(Number.isFinite) &&
      Math.abs(centerLat) <= 90 && Math.abs(centerLon) <= 180 &&
      radiusKm > 0 && radiusKm <= 100; // cap: a huge radius means a huge API bill
    if (!valid) return redirect(res, "/scrape/regions?ok=Hib%C3%A1s%20adatok%20%E2%80%94%20nem%20mentettem");
    try {
      await saveRegion({ id, label, centerLat, centerLon, radiusKm, active: form.get("active") === "on" });
    } catch (err) {
      // ADR-0437: a new area whose center cannot be located is not saved (no HU default).
      console.error(`[region] ${(err as Error).message}`); // i18n-exempt: operátori napló
      return redirect(res, "/scrape/regions?ok=Hib%C3%A1s%20adatok%20%E2%80%94%20nem%20mentettem");
    }
    await loadRegions(true); // the launcher offers it immediately
    return redirect(res, "/scrape/regions?ok=Ter%C3%BClet%20mentve");
  }
  // POST /regions/:id/deactivate — retire an area (kept for history).
  const regOffMatch = /^\/scrape\/regions\/([a-z0-9-]+)\/deactivate$/.exec(path);
  if (method === "POST" && regOffMatch) {
    await deactivateRegion(regOffMatch[1]!);
    await loadRegions(true);
    return redirect(res, "/scrape/regions?ok=Ter%C3%BClet%20kivonva");
  }
  // Felderítés — the scout worksheet (ADR-0336, frozen plan: design-refs/console/scout-worksheet/).
  // Every /scout route lives in scoutRoutes.ts; this is its one mount point.
  if (await handleScoutRoute(req, res, method, path, url)) return;
  // Riport module (frozen plan: assets/design-refs/console/riport/) — Tölcsér + Viselkedés.
  // The filters are query params (links, no JS): days ∈ {today,7,30,90,0} (default „Ma”,
  // owner 2026-11-04) or from+to (YYYY-MM-DD, a custom send-date window), dim ∈ REPORT_DIMS,
  // seg ∈ REPORT_SEGS (lead type — scopes every metric; absent = all).
  // ctry = the shared country strip of EVERY Riport tab (frozen plan: design-refs/console/
  // orszag-szuro-forditas/ ①–⑥): the ISO-2 of the row's country ("-" = unknown, absent = all);
  // the tab links carry it, so the choice survives a tab switch.
  const reportCtryRaw = (url.searchParams.get("ctry") ?? "all").toUpperCase();
  const reportCtry = /^[A-Z]{2}$/.test(reportCtryRaw) ? reportCtryRaw : reportCtryRaw === "-" ? "" : "all";
  if (method === "GET" && (path === "/report" || path === "/report/behaviour")) {
    const days = reportPeriod(url.searchParams.get("days"), url.searchParams.get("from"), url.searchParams.get("to"));
    const dimRaw = url.searchParams.get("dim") ?? "segment";
    const dim = (REPORT_DIMS as readonly string[]).includes(dimRaw) ? (dimRaw as ReportDim) : "segment";
    const segRaw = url.searchParams.get("seg") ?? "all";
    const seg = (REPORT_SEGS as readonly string[]).includes(segRaw) ? (segRaw as ReportSeg) : "all";
    // kor=ujra → the non-opener follow-up round (frozen plan: design-refs/console/ujrakereses-meres/);
    // only the Tölcsér page switches rounds, Viselkedés stays on the first outreach.
    const round = url.searchParams.get("kor") === "ujra" ? "re" : "first";
    // ctry = the lead's country (ISO-2, "-" = unknown; ország-réteg 3/3) — scopes every metric like seg.
    // mb = the conversion tree's mailbox filter (ADR-0510): all / gmail / other.
    const d = await getReportData(days, dim, seg, undefined, path === "/report" ? round : undefined, reportCtry, parseTreeMailbox(url.searchParams.get("mb")));
    if (path === "/report")
      return send(res, 200, reportFunnelPage(d, todayIn(APP_TZ)));
    const rsRaw = url.searchParams.get("rs") ?? "inf";
    const rs: ReasonMode = rsRaw === "said" || rsRaw === "both" ? rsRaw : "inf";
    // pv = the Rendelés-panel's own chip filter (how the panel was opened); default „Mind”.
    const pvRaw = url.searchParams.get("pv") ?? "all";
    const pv: PanelFilter = (PANEL_FILTERS as readonly string[]).includes(pvRaw) ? (pvRaw as PanelFilter) : "all";
    return send(res, 200, reportBehaviourPage(d, rs, pv));
  }
  // GET /report/mock — the Mock tab (frozen plan: assets/design-refs/console/mock-tab/).
  // Query: days ∈ {7,30,90,0} (default Összes, as the plan shows), ch ∈ MOCK_CHANNELS,
  // tpl = template id, q = name search, sort ∈ MOCK_SORTS, n = rows shown (25-step).
  if (method === "GET" && path === "/report/mock") {
    const daysRaw = Number(url.searchParams.get("days") ?? "0");
    const days = ([7, 30, 90, 0] as const).includes(daysRaw as ReportDays) ? (daysRaw as ReportDays) : 0;
    const chRaw = url.searchParams.get("ch") ?? "all";
    const ch: MockChannelFilter = (MOCK_CHANNELS as readonly string[]).includes(chRaw) ? (chRaw as MockChannelFilter) : "all";
    const sortRaw = url.searchParams.get("sort") ?? "score";
    const sort: MockSort = (MOCK_SORTS as readonly string[]).includes(sortRaw) ? (sortRaw as MockSort) : "score";
    const nRaw = Math.floor(Number(url.searchParams.get("n") ?? MOCK_PAGE));
    const n = Number.isFinite(nRaw) && nRaw >= MOCK_PAGE ? Math.min(nRaw, 5000) : MOCK_PAGE;
    const labels = Object.fromEntries(Object.values(TEMPLATES).map((t) => [t.id, t.label]));
    const m = await getMockReport(days, ch, labels, new Date(), reportCtry);
    return send(res, 200, reportMockPage(m, { tpl: url.searchParams.get("tpl") || null, q: (url.searchParams.get("q") ?? "").trim().slice(0, 80), sort, n }));
  }
  // GET /report/trial — the Próba tab (ADR-0407, frozen plan: design-refs/console/proba-riport/).
  // Query: days ∈ {7,30,90,0} (default 30), st ∈ TRIAL_STATUS_FILTERS, stage = a ladder step.
  if (method === "GET" && path === "/report/trial") {
    const daysRaw = Number(url.searchParams.get("days") ?? "30");
    const days = ([7, 30, 90, 0] as const).includes(daysRaw as ReportDays) ? (daysRaw as ReportDays) : 30;
    const stRaw = url.searchParams.get("st") ?? "all";
    const st: TrialStatusFilter = (TRIAL_STATUS_FILTERS as readonly string[]).includes(stRaw) ? (stRaw as TrialStatusFilter) : "all";
    const stageRaw = url.searchParams.get("stage");
    const stage = stageRaw !== null && /^[0-5]$/.test(stageRaw) ? Number(stageRaw) : null;
    const vRaw = url.searchParams.get("v");
    return send(res, 200, reportTrialPage(await getTrialReport(days, st, stage, new Date(), isVerdictBucket(vRaw) ? vRaw : null, reportCtry)));
  }
  // GET /report/revenue — the Előfizetők tab (frozen plan: design-refs/console/elofizetok-riport/).
  // Query: h ∈ {3,6,12} forecast months (default 6), t=1 counts the tests, m=YYYY-MM the month shown in
  // detail, st ∈ {all,attn,ok} + sort ∈ {next,fee,name} for the subscriber table, c=ISO 4217 the currency.
  if (method === "GET" && path === "/report/revenue") {
    const hRaw = Number(url.searchParams.get("h") ?? "6");
    const h: RevenueHorizon = (REVENUE_HORIZONS as readonly number[]).includes(hRaw) ? (hRaw as RevenueHorizon) : 6;
    const mRaw = url.searchParams.get("m");
    const m = mRaw && /^\d{4}-\d{2}$/.test(mRaw) ? mRaw : null;
    const stRaw = url.searchParams.get("st") ?? "all";
    const st: RevenueListFilter = (REVENUE_LIST_FILTERS as readonly string[]).includes(stRaw) ? (stRaw as RevenueListFilter) : "all";
    const sortRaw = url.searchParams.get("sort") ?? "next";
    const sort: RevenueSort = (REVENUE_SORTS as readonly string[]).includes(sortRaw) ? (sortRaw as RevenueSort) : "next";
    // c = the currency the page is folded in (ország-réteg 3/3); absent/unknown = the home currency.
    const cRaw = (url.searchParams.get("c") ?? "").toUpperCase();
    const c = /^[A-Z]{3}$/.test(cRaw) ? cRaw : null;
    return send(res, 200, reportRevenuePage(await getRevenueReport(h, url.searchParams.get("t") === "1", m, c, reportCtry), { st, sort }));
  }
  // GET /report/tenants — the Tenantok tab: every tenant's owner activity + site visits in one
  // row (frozen plan: design-refs/console/tenant-aktivitas/, 2A). Query: f ∈ TENANT_FILTERS
  // (default „Aktív”), test=1 shows the [TESZT] tenants, sort ∈ TENANT_SORTS, dir=desc.
  // GET /report/leads — the Lead-állomány tab (frozen plan: design-refs/console/lead-allomany/).
  // Query: days ∈ today|7|30|0 (default „Összes”, like the dashboard card).
  if (method === "GET" && path === "/report/leads") {
    const raw = url.searchParams.get("days");
    const days: StockPreset = isStockPreset(raw) ? raw : "0";
    return send(res, 200, reportLeadStockPage(await getLeadStock(reportPeriod(days, null, null, new Date(), "0"), reportCtry), days));
  }
  // GET /report/experiments — the Kísérletek tab: the cold letter's variants per dimension, the
  // Monday line, today's split (frozen plan: design-refs/console/kiserletek/, „C”, ADR-0462).
  if (method === "GET" && path === "/report/experiments") {
    // 1,7–2 s in production (2026-12-14) → a background snapshot per country filter.
    const exp = await swr(`report.experiments.${reportCtry}`, HUB_CACHE_TTL_MS, () => getExperimentReport(new Date(), reportCtry));
    return send(res, 200, reportExperimentsPage(exp));
  }
  if (method === "GET" && path === "/report/tenants") {
    const fRaw = url.searchParams.get("f") ?? "active";
    const f: TenantFilter = (TENANT_FILTERS as readonly string[]).includes(fRaw) ? (fRaw as TenantFilter) : "active";
    const sortRaw = url.searchParams.get("sort") ?? "flag";
    const sort: TenantSort = (TENANT_SORTS as readonly string[]).includes(sortRaw) ? (sortRaw as TenantSort) : "flag";
    const q = { f, test: url.searchParams.get("test") === "1", sort, desc: url.searchParams.get("dir") === "desc", ctry: reportCtry };
    return send(res, 200, reportTenantsPage(await getTenantActivities(), q));
  }
  // POST /report/note — the owner's pilot-diary marker (report_note); back to the same filter.
  if (method === "POST" && path === "/report/note") {
    const body = await readBody(req);
    const day = body.get("day") ?? "";
    const text = (body.get("text") ?? "").trim();
    const op = await currentOperator(req);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && text) await addNote(day, text, op?.displayName || op?.username || "operátor");
    const back = new URLSearchParams({ dim: body.get("dim") ?? "segment" });
    const nf = body.get("from");
    const nt = body.get("to");
    if (nf && nt) {
      back.set("from", nf);
      back.set("to", nt);
    } else back.set("days", body.get("days") ?? "today");
    const seg = body.get("seg");
    if (seg && seg !== "all") back.set("seg", seg);
    const ctry = body.get("ctry");
    if (ctry && ctry !== "all") back.set("ctry", ctry);
    return redirect(res, `/report?${back.toString()}`);
  }
  // GET /lead/:id
  const leadMatch = /^\/lead\/([0-9a-f-]{36})$/i.exec(path);
  if (method === "GET" && leadMatch) {
    const d = await getLead(leadMatch[1]);
    if (!d) return send(res, 404, layout("404", "<p>Nincs ilyen lead.</p>"));
    const conversion = await getConversion(leadMatch[1]);
    const orders = await getOrderIntents(leadMatch[1]);
    const payments = await getPayments(leadMatch[1]);
    const prospects = await getProspects(leadMatch[1]);
    const flashMsg = url.searchParams.get("flash");
    // The copy panel renders the NEWEST artifact — its outcome is the one to show.
    const latestArtifactId = d.artifacts[0]?.id ?? null;
    // ADR-0134: a kép-kapu megtagadása UTÁN ide térünk vissza, és a lap KIÍRJA, mit
    // tagadott meg és miért. A mérés ilyenkor friss (a kapu épp most futtatta), a
    // cache miatt ez nem új hálózati kör.
    const gateId = url.searchParams.get("photoGate");
    const photoGate = gateId && d.artifacts.some((a) => a.id === gateId)
      ? await (async (): Promise<PhotoGateView | null> => {
          const h = await assessMockPhotos(gateId, consoleLang());
          if (h.verdict === "ok") return null;
          return {
            artifactId: gateId,
            verdict: h.verdict,
            sentence: brokenPhotoSentence(h, consoleLang()),
            broken: h.broken.map((b) => ({ url: b.url, reason: b.reason, refs: b.refs })),
            where: url.searchParams.get("photoGateWhere") === "prospect" ? "prospect" : "artifact",
            // A kurátor rákattintott a „vállalom" gombra, de nem írt indoklást —
            // a képernyő MEGMONDJA, mi hiányzik (ADR-0150).
            reasonMissing: url.searchParams.get("photoGateReason") === "missing",
          };
        })()
      : null;
    return send(
      res,
      200,
      leadPage(
        d,
        // ② A futó generálás állapota a lap TETEJÉRE megy, eltelt idővel — és ha
        // elbukott, az OK is oda kerül, nem csak a szerver-logba (FK-003b ②).
        await generateStateOf(leadMatch[1]!),
        conversion, orders, payments, prospects,
        flashMsg
          ? { message: flashMsg, ok: url.searchParams.get("flashKind") !== "bad" }
          : null,
        await getDisabledModules(),
        // Which artifacts are having their text rewritten right now — the copy
        // panel shows a live "készül…" state and polls, instead of looking idle
        // while an AI call runs in the background (2026-09-07 silent-failure fix).
        await liveRecopyArtifacts(leadMatch[1]!),
        // Outcome of the last finished rewrite (success or the REASON it failed).
        latestArtifactId ? await lastRecopyOutcome(latestArtifactId) : null,
        photoGate,
        // mock-cards ③: a pillanatkép állapota artefaktumonként. A mérés itt történik,
        // nem a nézetben — a `leadPage` szinkron marad, és a lap SOHA nem tesz ki
        // <img>-et olyan képre, amiről nem kérdeztük meg, hogy megvan-e. Olcsó:
        // artefaktumonként egy DB-sor + két stat(), se böngésző, se hálózat.
        await (async () => {
          const states = new Map(
            await Promise.all(
              d.artifacts.map(
                async (a): Promise<[string, HeroShotState]> => [a.id, await heroShotState(a.id)],
              ),
            ),
          );
          // ⛔ A MEGLÉVŐ mockok képe is magától készüljön el (ADR-0203). A fenti
          // automatizálás csak az ezután generált változatokra hat — a lapon ülő 19
          // kép nélküli kártya attól még 19 kattintás maradna, és pont az a döntés,
          // amihez a kép kell. Ezért a lap megnyitása sorba állítja a HIÁNYZÓKAT.
          // ⚠️ CSAK a `none` állapotút: a `failed` nem indul újra magától (az újra-
          // próbálkozás az operátor gombja marad — egy bukott render minden egyes
          // lapmegtekintéskor újraindulva pontosan az ADR-0131-es hiba lenne), a
          // `running`-ot az inflight úgyis elnyelné, a `ready` pedig kész.
          for (const [aid, st] of states) {
            if (st.kind !== "none") continue;
            startHeroShot(aid);
            // ⛔ A LAP AZT MONDJA, AMIT TETT. A mérés a start ELŐTT készült, tehát a
            // nyers állapot `none` maradna, és a kártya „Kép kérése" gombot kínálna egy
            // MÁR FUTÓ renderhez — a kurátor egy fölösleges kattintással a semmit
            // sürgetné. A render ettől a sortól kezdve fut (vagy a sorompónál áll).
            states.set(aid, { kind: "running" });
          }
          return states;
        })(),
        // K2 / S-1: does the walk-through template walk on this lead (picker, preview, card)?
        await walkReadinessView(d.artifacts),
        // lead-lastedit (A): who touched each tab last, and who created each mock.
        await getLeadActivity(leadMatch[1]!),
        // ADR-0386: trial / subscription / bookings → the client card under the strip.
        (await loadLeadClients({ leadIds: [leadMatch[1]!], withBookingList: true })).get(leadMatch[1]!) ?? null,
      ),
    );
  }
  // POST /lead/:id/generate — ENQUEUE (ADR-0513): the worker runs the generation (~1-2 min per
  // template), the lead page reads the job's state from the DB. Redirect immediately.
  const genMatch = /^\/lead\/([0-9a-f-]{36})\/generate$/i.exec(path);
  if (method === "POST" && genMatch) {
    const id = genMatch[1]!;
    // A refusal is said NOW, on the page the curator lands on — not as a run that flashes and dies.
    let refusal: string | null = null;
    // Daily AI ceiling (src/ai/dailyCap.ts): refuse BEFORE the run is queued, on the same
    // page the curator (or Neo) watches. The engine re-checks it itself, so a path that skips
    // this still cannot spend.
    const live = await generateInFlight(id);
    const spend = live ? null : await mockSpendToday();
    if (spend?.blocked) {
      refusal = capReachedMessage(spend);
    } else if (!live) {
      // ADR-0027: the CURATOR picks the art template(s) + may steer the voice with a free-text
      // prompt (the §B.17 fact contract still governs downstream). The picker is multi-select:
      // each chosen template yields its OWN mock (distinct file + artifact row).
      const form = await readBody(req);
      // Exactly the picked templates, or a loud refusal (templatePicks.ts) — no silent drop to the default.
      // …and an explicit one: no default template (owner: „random … amelyik jobb”).
      const picked = requireExplicitPick(resolveTemplatePicks(form.getAll("template"), Object.keys(TEMPLATES).length));
      if (!picked.ok) {
        refusal = picked.message;
      } else {
        const curatorPrompt = form.get("curatorPrompt")?.trim().slice(0, 600) || undefined;
        const picks: (string | undefined)[] = [...picked.templates];
        await enqueueGenerate(id, picks, curatorPrompt ? { curatorPrompt } : {}, operatorActor(await currentOperator(req)));
      }
    }
    // ⛔ ANCHORED, like every other post-action redirect on this page (the recopy route
    // below lands on `#ls-mocks`). Without the fragment `fromHash()` finds nothing and
    // the tab script falls back to the FIRST tab (Elek FK-003b).
    return redirect(res, refusal ? `/lead/${id}?flash=${encodeURIComponent(refusal)}&flashKind=bad#ls-mocks` : `/lead/${id}#ls-mocks`);
  }
  // „Generálás kurátori szöveggel” (Poe; approved plan: assets/design-refs/console/poe-curator/).
  // POST /lead/:id/curated-check — the form's LIVE validation runs the REAL rule on the server
  // (copyCurator.validateCuratorCopy against the lead's own quote corpus), never a client copy:
  // the form must not pass a pack the generation then rejects. Pure: no AI, no Places, no write.
  // POST /lead/:id/generate-curated — the same check, then the SAME background run as
  // /generate (startGenerateRun) with `curatorCopy`. JSON in, JSON out (the form is a script).
  const curatedMatch = /^\/lead\/([0-9a-f-]{36})\/(curated-check|generate-curated)$/i.exec(path);
  if (method === "POST" && curatedMatch) {
    const id = curatedMatch[1]!;
    const launch = curatedMatch[2] === "generate-curated";
    const lang = consoleLang();
    const body = (await readJson(req)) as { templates?: unknown; copy?: unknown };
    let loaded: Awaited<ReturnType<typeof loadLead>>;
    try {
      loaded = await loadLead(id);
    } catch (e) {
      return send(res, 404, JSON.stringify({ ok: false, message: errText(e) }), "application/json");
    }
    const op = await currentOperator(req);
    const raw = (body.copy && typeof body.copy === "object" ? body.copy : {}) as Partial<CuratorCopy>;
    const pack: CuratorCopy = {
      fields: raw.fields && typeof raw.fields === "object" ? raw.fields : {},
      ...(Array.isArray(raw.sellingPoints) ? { sellingPoints: raw.sellingPoints } : {}),
      ...(typeof raw.accent === "string" ? { accent: raw.accent } : {}),
      // Who answers for the words = the signed-in curator (Poe signs in as `poe`).
      by: op?.displayName || op?.username || POE_BY,
    };
    // The lead's page language decides the lookalike scrub's direction (ORSZÁG-RÉTEG 3/6).
    const check = validateCuratorCopy(pack, storedQuoteCorpus(loaded), langForCountry(countryOf(loaded.lead)));
    // The requested pair EXACTLY (templatePicks.ts): an unknown / retired / repeated id is refused, never dropped.
    const picked = requireExplicitPick(resolveTemplatePicks(Array.isArray(body.templates) ? body.templates : [], 2));
    const templates = picked.ok ? [...picked.templates] : [];
    const verdict = check.ok
      ? { ok: true, errors: {}, warnings: check.copy.warnings, fields: check.copy.fields }
      : { ok: false, errors: check.errors, warnings: [] as readonly string[] };
    if (!launch) return send(res, 200, JSON.stringify(verdict), "application/json");
    if (!picked.ok)
      return send(res, 422, JSON.stringify({ ...verdict, ok: false, message: picked.message }), "application/json");
    // 1–2 templates (Neo's ticket); each gets the SAME words.
    if (!templates.length || templates.length > 2)
      return send(res, 422, JSON.stringify({ ...verdict, ok: false, message: T(lang, "Válasszon 1 vagy 2 sablont.") }), "application/json");
    if (!check.ok) return send(res, 422, JSON.stringify(verdict), "application/json");
    if (await generateInFlight(id))
      return send(res, 409, JSON.stringify({ ...verdict, ok: false, message: T(lang, "Erre a leadre már fut egy generálás.") }), "application/json");
    // Daily AI ceiling: refused BEFORE the run, like /generate (the curated run still spends:
    // photos + the three guards).
    const spend = await mockSpendToday();
    if (spend.blocked)
      return send(res, 429, JSON.stringify({ ...verdict, ok: false, message: capReachedMessage(spend) }), "application/json");
    if (!(await enqueueGenerate(id, templates, { curatorCopy: pack }, operatorActor(op))))
      return send(res, 409, JSON.stringify({ ...verdict, ok: false, message: T(lang, "Erre a leadre már fut egy generálás.") }), "application/json");
    return send(res, 202, JSON.stringify({ ...verdict, ok: true, redirect: `/lead/${id}#ls-mocks` }), "application/json");
  }
  // GET /lead/:id/source-pack.json — the „Forrás-csomag”: what the writer is given
  // (src/console/sourcePack.ts). ⛔ Never pays: stored photos (`places: "cached"`) and
  // stored reviews only; a stale review set is flagged, not re-fetched.
  // `?part=fields` = only the per-template field model (the curator form's need; no photo lookup).
  const packMatch = /^\/lead\/([0-9a-f-]{36})\/source-pack\.json$/i.exec(path);
  if (method === "GET" && packMatch) {
    try {
      const loaded = await loadLead(packMatch[1]!);
      const fv = await fieldVisibility(loaded.id, loaded.lead.name);
      if (url.searchParams.get("part") === "fields")
        return send(res, 200, JSON.stringify({ fieldVisibility: fv }), "application/json");
      // NEMZETKÖZI B: a lead outside Hungary says the language its copy is written in (the country
      // row's default_lang; null = the country has no row → the writer refuses). A Hungarian pack
      // carries no such key, so the writer's input stays byte for byte what it was.
      const writeLang = countryConfigSync(await countryOfLead(loaded.id))?.defaultLang ?? null;
      const pack = { ...(await buildSourcePack(loaded)), ...(writeLang === "hu" ? {} : { lang: writeLang }), fieldVisibility: fv };
      return send(res, 200, JSON.stringify(pack), "application/json");
    } catch (e) {
      console.error(`[source-pack] ${packMatch[1]}: ${(e as Error).message}`);
      return send(res, 500, JSON.stringify({ message: errText(e) }), "application/json");
    }
  }
  // GET /lead/:id/curate — the curator form on its own page (`?t=a,b` pre-ticks Neo's templates).
  const curateMatch = /^\/lead\/([0-9a-f-]{36})\/curate$/i.exec(path);
  if (method === "GET" && curateMatch) {
    const id = curateMatch[1]!;
    let loaded: Awaited<ReturnType<typeof loadLead>>;
    try {
      loaded = await loadLead(id);
    } catch {
      return send(res, 404, layout("404", `<div class="panel"><p class="mut">${T(consoleLang(), "Nincs ilyen lead.")}</p></div>`));
    }
    const preselect = (url.searchParams.get("t") ?? "")
      .split(",")
      .map((t) => t.trim())
      .filter((t) => t && isPickableTemplate(t))
      .slice(0, 2);
    return send(res, 200, curatePage({ id, name: loaded.lead.name }, { preselect, running: await generateInFlight(id) }));
  }
  // POST /lead/:id/data — curator edits lead contact/reachability (ADR-0029): add missing
  // OR correct existing (phone/email/website/address/name). Saved onto raw → next generation.
  const dataMatch = /^\/lead\/([0-9a-f-]{36})\/data$/i.exec(path);
  if (method === "POST" && dataMatch) {
    const form = await readBody(req);
    const saved = await saveLeadEdits(
      dataMatch[1],
      {
        name: form.get("name") ?? undefined,
        phone: form.get("phone") ?? undefined,
        emails: emailListFromForm(form),
        // Where the curator saw the primary address (ADR-0539): read by the contact-evidence runner.
        emailSource: form.get("emailSource") ?? undefined,
        website: form.get("website") ?? undefined,
        address: form.get("address") ?? undefined,
        country: form.get("country") ?? undefined,
        city: form.get("city") ?? undefined,
        ownerIntro: form.get("ownerIntro") ?? undefined,
      },
      new Date(),
    );
    // A refused save (ADR-0316: billing id in the address, non-ISO country) wrote NOTHING
    // and says why on the page — a silent redirect would read as "saved".
    if (!saved.ok) {
      return redirect(
        res,
        `/lead/${dataMatch[1]}?flash=${encodeURIComponent(`Nem mentettem: ${saved.problems.join(" ")}`)}&flashKind=bad#ls-data`,
      );
    }
    await logLeadActivity({ leadId: dataMatch[1]!, tab: "ls-data", action: "data.edit", actor: operatorActor(await currentOperator(req)) });
    // A new primary address without the page it was seen on (emailSource) was NOT written; the rest of the save was.
    // Machine-readable for a colleague's client (status 422 + X-Citoviso-Refused), and said on the page for a person.
    if (saved.emailRefused) {
      const lang = consoleLang();
      const why = T(lang, "Az új elsődleges e-mail-címet nem mentettem: add meg az oldal címét (URL), ahol láttad („Az új cím forrása”). A többi adatot elmentettem.");
      return send(
        res,
        422,
        layout(T(lang, "E-mail forrás nélkül"), `<div class="panel" data-refused="emailSource"><p>${escHtml(why)}</p><p><a href="/lead/${dataMatch[1]}#ls-data">${T(lang, "Vissza a leadhez")}</a></p></div>`),
        "text/html; charset=utf-8",
        { "x-citoviso-refused": "emailSource" },
      );
    }
    // Az adat-űrlap az „Adatok" fülön él, ami egyben az ELSŐ fül — a horgony nélküli
    // visszatérés tehát ma is jó helyre ér. Kiírjuk mégis: így a helyes cél SZÁNDÉK, nem
    // a fülsorrend véletlene, és egy átrendezés nem törné el némán.
    return redirect(res, `/lead/${dataMatch[1]}#ls-data`);
  }
  // POST /lead/:id/reenrich — re-run the enrichment chain for THIS lead (rotted
  // website link, corrected city, a source that went live since the scrape).
  // Synchronous: it is a handful of HTTP calls for one lead, and the operator
  // wants the verdict on the page they are looking at, not a background job.
  const reenrichMatch = /^\/lead\/([0-9a-f-]{36})\/reenrich$/i.exec(path);
  if (method === "POST" && reenrichMatch) {
    // ADR-0336 (Q7): the chain is paid — refused while SCRAPE_PAID_APIS is off.
    if (!config.scrapePaidApis) return send(res, 409, paidScrapeOffMessage(), "text/plain; charset=utf-8");
    const result = await reenrichOne(reenrichMatch[1]);
    if (result.ok)
      await logLeadActivity({ leadId: reenrichMatch[1]!, tab: "ls-data", action: "data.reenrich", actor: operatorActor(await currentOperator(req)) });
    return redirect(
      res,
      `/lead/${reenrichMatch[1]}?flash=${encodeURIComponent(result.message)}` +
        `&flashKind=${result.ok ? "ok" : "bad"}#ls-data`,
    );
  }
  // POST /lead/:id/rescrape-photos — re-pull ONLY the portal photo strip (and
  // its material count) for THIS lead. Separate from reenrich because the portal
  // read is the slow pass the general reenrich skips; the operator triggers it
  // from the Fotók panel where the photos are shown. Synchronous, like reenrich.
  const rescrapeMatch = /^\/lead\/([0-9a-f-]{36})\/rescrape-photos$/i.exec(path);
  if (method === "POST" && rescrapeMatch) {
    if (!config.scrapePaidApis) return send(res, 409, paidScrapeOffMessage(), "text/plain; charset=utf-8");
    const result = await rescrapePhotos(rescrapeMatch[1]);
    if (result.ok)
      await logLeadActivity({ leadId: rescrapeMatch[1]!, tab: "ls-photos", action: "photos.rescrape", actor: operatorActor(await currentOperator(req)) });
    return redirect(
      res,
      `/lead/${rescrapeMatch[1]}?flash=${encodeURIComponent(result.message)}` +
        `&flashKind=${result.ok ? "ok" : "bad"}#ls-photos`,
    );
  }
  // POST /lead/:id/photo-links — attach the photos behind operator-supplied links
  // (portal listing or the business's own site) at $0: the given URLs are read and
  // nothing else — no web search, no Places (ADR-0337, owner 2026-10-07 "NEM FIZETEK").
  // Sits BESIDE rescrape-photos, which stays as it was. A plain form for the browser
  // (flash + #ls-photos), JSON for scripted batches (Accept: application/json).
  const photoLinksMatch = /^\/lead\/([0-9a-f-]{36})\/photo-links$/i.exec(path);
  if (method === "POST" && photoLinksMatch) {
    const leadId = photoLinksMatch[1]!;
    const form = await readBody(req);
    const result = await attachPhotoLinks(leadId, form.get("links") ?? "");
    if (result.after > result.before)
      await logLeadActivity({ leadId, tab: "ls-photos", action: "photos.links", actor: operatorActor(await currentOperator(req)) });
    if ((req.headers.accept ?? "").includes("application/json")) {
      return send(res, result.ok ? 200 : 422, JSON.stringify(result), "application/json");
    }
    return redirect(
      res,
      `/lead/${leadId}?flash=${encodeURIComponent(result.message)}` +
        `&flashKind=${result.ok ? "ok" : "bad"}#ls-photos`,
    );
  }
  // POST /lead/:id/portal-approve — „Jóváhagyom az egyezést” for a medium-band listing the
  // photo reader held for a curator (Vivien 1108db5a, 2026-10-26). Re-reads that one listing
  // with the operator's approval ($0, nothing else read), same flash + #ls-photos as above.
  const approveMatch = /^\/lead\/([0-9a-f-]{36})\/portal-approve$/i.exec(path);
  if (method === "POST" && approveMatch) {
    const leadId = approveMatch[1]!;
    const form = await readBody(req);
    const result = await approvePortalMatch(leadId, form.get("url") ?? "");
    if (result.ok)
      await logLeadActivity({ leadId, tab: "ls-photos", action: "photos.approve", actor: operatorActor(await currentOperator(req)) });
    if ((req.headers.accept ?? "").includes("application/json")) {
      return send(res, result.ok ? 200 : 422, JSON.stringify(result), "application/json");
    }
    return redirect(
      res,
      `/lead/${leadId}?flash=${encodeURIComponent(result.message)}` +
        `&flashKind=${result.ok ? "ok" : "bad"}#ls-photos`,
    );
  }
  // POST /artifact/:id/curate
  const curMatch = /^\/artifact\/([0-9a-f-]{36})\/curate$/i.exec(path);
  if (method === "POST" && curMatch) {
    const form = await readBody(req);
    const decision = form.get("decision");
    // Plan ⑤: the decision carries the REAL operator, not the old hard-coded "console".
    const curOp = await currentOperator(req);
    let superseded = 0;
    // ⛔⛔ KÉP-EGÉSZSÉG KAPU A JÓVÁHAGYÁSON (ADR-0134, Elek FK-003b L01).
    // A lap SAJÁT piros sávja kimondta, hogy a képek a LEADNEK kiküldött lapon is
    // törötten jelennek meg — a jóváhagyás mégis akadálytalanul átment, a
    // visszaigazolás pedig egy szót sem szólt róluk. A kurátor joga megmarad (néha
    // többet tud, mint a mérés), de VÉLETLENÜL nem küldhet ki törött lapot: a
    // tudomásulvétel külön, kimondott kattintás, és NÉVSORRA szól (a jóváhagyás után
    // kieső ötödik képről nem döntött).
    if (decision === "approve") {
      const health = await assessMockPhotos(curMatch[1]!, consoleLang());
      // A tudomásulvétel CSAK arra a névsorra érvényes, amit a kurátornak KIÍRTUNK.
      // Ha a lap a képernyő megjelenése óta tovább romlott, az új kép nem csúszhat
      // be a pipa alá — új kör, új névsor.
      const acked = form.get("ackBrokenPhotos") === "1" && coversShownPhotoGate(curMatch[1]!, health);
      // ⛔⛔ KÉP NÉLKÜLI LAP (ADR-0150) — külön pipa, KÖTELEZŐ INDOKLÁSSAL. A hiányzó
      // indoklás nem csendes elutasítás: a képernyő visszajön, és MEGMONDJA, mi hiányzik.
      const noPhotoReason = (form.get("noPhotoReason") ?? "").trim();
      const wantsNoPhotoAck =
        form.get("ackNoPhoto") === "1" && coversShownNoPhotoGate(curMatch[1]!, health);
      if (health.verdict === "nophoto" && wantsNoPhotoAck && !isUsableAckReason(noPhotoReason)) {
        rememberPhotoGate(curMatch[1]!, health);
        return redirect(res, await photoGateBackUrl(req, curMatch[1]!, { reasonMissing: true }));
      }
      const ackedNoPhoto = wantsNoPhotoAck && isUsableAckReason(noPhotoReason);
      if (health.verdict !== "ok" && !acked && !ackedNoPhoto) {
        rememberPhotoGate(curMatch[1]!, health);
        return redirect(res, await photoGateBackUrl(req, curMatch[1]!));
      }
      if (health.verdict === "broken") {
        await recordBrokenPhotoAck(curMatch[1]!, health.broken.map((b) => b.url), "console");
        photoGateShown.delete(curMatch[1]!);
      }
      if (health.verdict === "nophoto" && ackedNoPhoto) {
        await recordNoPhotoAck(curMatch[1]!, "console", noPhotoReason);
        photoGateShown.delete(curMatch[1]!);
      }
      // ⛔ A GENERÁLÁSKORI ŐR-VERDIKT ITT NEM KÉRDEZ (tulajdonosi döntés, 2026-09-17).
      // Előbb ide tettem a vállalást, de a tulaj a KÜLDÉS pillanatára kérte: „ha a
      // kurátor kiküldi a cuccot, max figyelmeztessen, de ha utána is továbbkattint,
      // menjen ki". A jóváhagyás tehát arról szól, MELYIK mock menjen — a lelet
      // megerősítése a küldés útján van (`sendGuardBlocking`), EGY helyen. Két helyen
      // kérdezni pont az a dupla kérdés lenne, amit a tulaj kifogásolt.
    }
    if (decision === "approve" || decision === "reject") {
      ({ superseded } = await curateArtifact(curMatch[1], decision, form.get("notes") ?? undefined, decidedByOf(curOp)));
      await logArtifactActivity(curMatch[1]!, "ls-mocks", decision === "approve" ? "mock.approve" : "mock.reject", operatorActor(curOp));
    }
    // Land back at the artifacts section (not the page top) so curating a mock keeps the
    // curator's place. Strip any existing fragment off the referer before anchoring.
    const back = (req.headers.referer ?? "/").replace(/#.*$/, "").replace(/[?&]flash[^&]*/g, "");
    // A fölérendelés NEM történhet némán: a kurátor egy mockot hagyott jóvá, és közben
    // egy másik elvesztette a jóváhagyását — ezt tudnia kell (FK-003b ⑤).
    // ⛔ Az ÁLLAPOT-SZAVAK a közös regiszterből (`mockStatusLabel`), nem beégetve: eddig
    // három szó volt forgalomban ugyanarra a három állapotra (nyers `approved` a listán,
    // „mock: approved" a fejlécen, „legenerálva" itt). Így a visszaigazolás nem tud olyan
    // állapotot megnevezni, amit a lista másképp ír.
    const approvedWord = mockStatusLabel("approved");
    const generatedWord = mockStatusLabel("generated");
    const note = superseded
      ? `${back.includes("?") ? "&" : "?"}flash=${encodeURIComponent(
          superseded === 1
            ? `${approvedWord}. A lead korábbi jóváhagyott mockja visszakerült „${generatedWord}” állapotba — egy leaden egy jóváhagyott mock lehet.`
            : `${approvedWord}. A lead ${superseded} korábbi jóváhagyott mockja visszakerült „${generatedWord}” állapotba — egy leaden egy jóváhagyott mock lehet.`,
        )}`
      : "";
    return redirect(res, `${back}${note}#mock-artifacts`);
  }
  // POST /artifact/:id/recopy — regenerate ONLY the wording of an existing mock, with an
  // optional curator instruction. The template/skin/photos/layout are untouched (that is
  // the whole point: the operator liked the look and wants different words). Fire-and-
  // forget like the full generate — one AI call plus the guards takes ~30-60s.
  const recopyMatch = /^\/artifact\/([0-9a-f-]{36})\/recopy$/i.exec(path);
  if (method === "POST" && recopyMatch) {
    const id = recopyMatch[1]!;
    const form = await readBody(req);
    const prompt = form.get("recopyPrompt")?.trim().slice(0, 600) || undefined;
    // EVERY branch now SAYS something (2026-09-07): the silent version made a
    // working feature look dead — the operator pressed the button, the page came
    // back identical, and nothing on screen distinguished "started" from
    // "dropped". A background job the user cannot see is a job they cannot trust.
    let flash: string;
    const live = await recopyInFlight(id);
    const spend = live ? null : await mockSpendToday();
    const owner = await db.selectFrom("mock_artifact").select("lead_id").where("id", "=", id).executeTakeFirst();
    if (live) {
      flash = "Ehhez a mockhoz MÁR fut egy szöveg-újragenerálás — várd meg (~1 perc), és frissíts.";
    } else if (spend?.blocked) {
      // Daily AI ceiling: say it now, not "készül…" followed by a refusal a minute later.
      flash = capReachedMessage(spend);
    } else if (!owner) {
      flash = "Nincs ilyen mock-artefaktum.";
    } else {
      const op = operatorActor(await currentOperator(req));
      // ADR-0513: the worker rewrites (src/worker/jobs/recopy.ts) — file and DB switch together.
      const job = await enqueueRecopy(id, owner.lead_id, prompt ?? null, op);
      if (job) {
        await logArtifactActivity(id, "ls-mocks", "mock.recopy", op);
        console.log(`[console] recopy ${id} sorba téve${prompt ? ` · utasítás: ${prompt}` : ""}`); // i18n-exempt: operator log
        flash = "Új szöveg készül (~1 perc) — az oldal magától frissül, amint kész.";
      } else {
        flash = "Ehhez a mockhoz MÁR fut egy szöveg-újragenerálás — várd meg (~1 perc), és frissíts.";
      }
    }
    const back = (req.headers.referer ?? "/").replace(/[#?].*$/, "");
    const kind = spend?.blocked || !owner ? "&flashKind=bad" : "";
    return redirect(res, `${back}?flash=${encodeURIComponent(flash)}${kind}#ls-mocks`);
  }
  // POST /artifact/:id/review — Vera's verdict on a curator mock's CURRENT text (ADR-0329;
  // approved plan assets/design-refs/console/vera-review/). A plain form on the mock card —
  // the digital colleague clicks it like a person (no back-door API). Allowed on a mock that
  // is already offered too: it records a verdict, it does not change the words.
  const reviewMatch = /^\/artifact\/([0-9a-f-]{36})\/review$/i.exec(path);
  if (method === "POST" && reviewMatch) {
    const id = reviewMatch[1]!;
    const form = await readBody(req);
    const verdict = form.get("verdict") ?? "";
    const ref = form.get("ref") ?? "";
    const note = form.get("note") ?? "";
    const row = await db.selectFrom("mock_artifact").select("lead_id").where("id", "=", id).executeTakeFirst();
    if (!row) return send(res, 404, layout("404", "<p>Nincs ilyen mock.</p>"));
    const errs = reviewFormErrors({ verdict, ref, note });
    let flash: string;
    let bad = false;
    if (Object.keys(errs).length) {
      flash = `Az ítélet nincs rögzítve: ${Object.values(errs).join(" ")}`;
      bad = true;
    } else {
      const op = await currentOperator(req);
      const by = op?.displayName || op?.username || "operátor";
      await recordReview(id, { verdict: verdict as "pass" | "flag", by, ref, note });
      console.log(`[console] review ${id} (${by}): ${verdict} · ${ref.trim()}`); // i18n-exempt: operator log
      flash = verdict === "pass" ? "Ítélet rögzítve: PASS." : "Ítélet rögzítve: FLAG — küldéskor megerősítést kér.";
    }
    return redirect(
      res,
      `/lead/${row.lead_id}?flash=${encodeURIComponent(flash)}${bad ? "&flashKind=bad" : ""}#a-${id}`,
    );
  }
  // POST /artifact/:id/dispatch — ADR-0405: the automatic outreach go list. op=add puts the
  // lead with THIS approved mock in the queue (the prod timer sends it through the send-all
  // gates), op=cancel takes a queued row out, op=requeue puts a held/cancelled row back.
  const dispatchMatch = /^\/artifact\/([0-9a-f-]{36})\/dispatch$/i.exec(path);
  if (method === "POST" && dispatchMatch) {
    const id = dispatchMatch[1]!;
    const form = await readBody(req);
    const row = await db.selectFrom("mock_artifact").select("lead_id").where("id", "=", id).executeTakeFirst();
    if (!row) return send(res, 404, layout("404", "<p>Nincs ilyen mock.</p>"));
    const op = await currentOperator(req);
    const by = op?.displayName || op?.username || "operátor";
    const action = form.get("op");
    let flash: string;
    let bad = false;
    if (action === "add") {
      const r = await enqueueDispatch({ leadId: row.lead_id, artifactId: id, by });
      flash = r.ok ? "Kiküldési sorba téve — hétköznap 9–16 között az automata küldi." : `Nem került sorba: ${r.reason}`;
      bad = !r.ok;
    } else if (action === "cancel") {
      const ok = await cancelDispatch(row.lead_id, by, "a konzolon kivette");
      flash = ok ? "Kivéve a kiküldési sorból." : "Nincs várakozó sora.";
      bad = !ok;
    } else if (action === "requeue") {
      const ok = await requeueDispatch(row.lead_id, by);
      flash = ok ? "Újra a kiküldési sorban." : "Nincs visszatartott vagy visszavont sora.";
      bad = !ok;
    } else {
      flash = "Ismeretlen művelet.";
      bad = true;
    }
    if (!bad) await logLeadActivity({ leadId: row.lead_id, tab: "ls-outreach", action: `dispatch.${action}`, actor: operatorActor(op) });
    return redirect(res, `/lead/${row.lead_id}?flash=${encodeURIComponent(flash)}${bad ? "&flashKind=bad" : ""}#a-${id}`);
  }
  // POST /artifact/:id/copy — the curator's HAND edit of a mock's copy (ADR-0323; approved
  // plan assets/design-refs/console/mock-copy-edit/). ONE path for both surfaces: the field
  // form on the mock card (a plain form POST → redirect back with the outcome) and the
  // preview editor (fetch, Accept: application/json → JSON). Synchronous on purpose: the
  // guards re-judge the new words BEFORE they are written, so there is no window in which
  // a mock carries new text under the old "pass" verdicts.
  const copyMatch = /^\/artifact\/([0-9a-f-]{36})\/copy$/i.exec(path);
  if (method === "POST" && copyMatch) {
    const id = copyMatch[1]!;
    const form = await readBody(req);
    const wantsJson = (req.headers.accept ?? "").includes("application/json");
    const edits: Partial<Record<CopyKey, CopyValue>> = {};
    for (const name of new Set(form.keys())) {
      const key = name.startsWith("c.") ? name.slice(2) : "";
      if (!isCopyKey(key)) continue;
      edits[key] = key === "highlights" ? form.getAll(name).filter((x) => x.trim()) : (form.get(name) ?? "");
    }
    const op = await currentOperator(req);
    const actor = op?.displayName || op?.username || "operátor";
    let result: Awaited<ReturnType<typeof saveManualCopy>>;
    if (copySaving.has(id)) {
      result = { ok: false, message: "Ehhez a mockhoz már fut egy mentés — várd meg, és frissíts." };
    } else if (await recopyInFlight(id)) {
      result = { ok: false, message: "Ehhez a mockhoz épp AI szöveg-újraírás fut — várd meg (~1 perc), utána írj át kézzel." };
    } else {
      copySaving.add(id);
      try {
        result = await saveManualCopy(id, edits, actor);
      } catch (err) {
        console.error(`[console] copy ${id} hiba:`, err); // i18n-exempt: operator log
        result = { ok: false, message: `A mentés elszállt: ${(err as Error).message.slice(0, 200)}` };
      } finally {
        copySaving.delete(id);
      }
    }
    console.log(`[console] copy ${id} (${actor}): ${result.message}`); // i18n-exempt: operator log
    if (result.ok) await logArtifactActivity(id, "ls-mocks", "mock.copy_edit", operatorActor(op));
    if (wantsJson) {
      const row = await db.selectFrom("mock_artifact").select("inputs").where("id", "=", id).executeTakeFirst();
      const manualKeys = Object.keys(((row?.inputs ?? {}) as { copyManual?: object }).copyManual ?? {});
      return send(res, result.ok ? 200 : 422, JSON.stringify({ ...result, manualKeys }), "application/json");
    }
    const errs = result.errors ? Object.values(result.errors).join(" ") : "";
    const flash = encodeURIComponent(errs ? `${result.message} ${errs}` : result.message);
    const back = (req.headers.referer ?? "/").replace(/[#?].*$/, "");
    return redirect(res, `${back}?flash=${flash}${result.ok ? "" : "&flashKind=bad"}#copy-${id}`);
  }
  // GET /artifact/:id/edit — the CURATOR preview with the copy editor (ADR-0323 ② B). A
  // FRESH render of the stored recipe (so the template hooks are always there, and the page
  // is exactly what a save will write); the stored file stays pure, and the /mock/ link —
  // which the lead may receive — never carries the editor.
  const copyEditMatch = /^\/artifact\/([0-9a-f-]{36})\/edit$/i.exec(path);
  if (method === "GET" && copyEditMatch) {
    const id = copyEditMatch[1]!;
    const a = await db
      .selectFrom("mock_artifact")
      .innerJoin("lead", "lead.id", "mock_artifact.lead_id")
      .select(["mock_artifact.inputs as inputs", "lead.name as leadName", "lead.id as leadId"])
      .where("mock_artifact.id", "=", id)
      .executeTakeFirst();
    const inputs = (a?.inputs ?? {}) as Record<string, unknown>;
    const recipe = inputs.recipe as Parameters<typeof renderSite>[0] | undefined;
    const siteData = inputs.siteData as Parameters<typeof renderSite>[1] | undefined;
    if (!a || !recipe || !siteData) {
      return send(res, 404, layout("404", "<p>Ehhez a mockhoz nincs eltárolt recept — a szövege itt nem írható át.</p>"));
    }
    const html = await injectRuntime(
      renderSite(recipe, siteData, { sampleDeny: sampleDenyKeys(await getDisabledModules()) }),
      siteData.lang ?? "hu",
    );
    const tplId = typeof recipe.template === "string" ? recipe.template : "";
    const overlay = copyEditorOverlay(
      id,
      inputs,
      {
        frozen: await isCopyFrozen(id),
        leadName: a.leadName,
        templateLabel: ((TEMPLATES[tplId]?.label.split(/[—:(]/)[0] ?? tplId).trim() || tplId),
        backHref: `/lead/${a.leadId}#copy-${id}`,
      },
      consoleLang(),
    );
    const at = html.lastIndexOf("</body>");
    return send(res, 200, at >= 0 ? `${html.slice(0, at)}${overlay}${html.slice(at)}` : html + overlay);
  }
  // POST /artifact/:id/delete — remove an approved-but-not-yet-sent mock (house-side
  // cleanup). Guarded server-side by deleteArtifact (a sent/converted mock is a no-op).
  const delMatch = /^\/artifact\/([0-9a-f-]{36})\/delete$/i.exec(path);
  if (method === "POST" && delMatch) {
    // The lead must be read BEFORE the row goes — afterwards nothing points back to it.
    const delLead = await leadOfArtifact(delMatch[1]!);
    if ((await deleteArtifact(delMatch[1])) && delLead)
      await logLeadActivity({
        leadId: delLead,
        tab: "ls-mocks",
        action: "mock.delete",
        actor: operatorActor(await currentOperator(req)),
        subjectId: delMatch[1]!,
      });
    const back = (req.headers.referer ?? "/").replace(/#.*$/, "");
    return redirect(res, `${back}#mock-artifacts`);
  }
  // ── A MOCK-KÁRTYA PILLANATKÉPE (mock-cards kontraktus ③) ────────────────────
  //
  // GET /artifact/:id/shot.jpg — a kártyára méretezett kép. ⛔ CSAK GYORSTÁR, soha
  // nem renderel: ugyanaz a szabály, ami az MMS-előnézetnél már ki lett fizetve
  // (Elek FK-004 H1) — egy <img>-kérés nem indíthat 2×30 s Chromiumot, és ha mégis
  // 404-et ad, az azt jelenti, hogy a LAP volt elavult, nem azt, hogy a felület
  // hazudik. A lap ezért `heroShotState()`-et kérdez ELŐSZÖR, és csak `ready`
  // állapotban tesz ki <img>-et.
  const artShotMatch = /^\/artifact\/([0-9a-f-]{36})\/shot\.jpg$/i.exec(path);
  if (method === "GET" && artShotMatch) {
    const state = await heroShotState(artShotMatch[1]!);
    if (state.kind !== "ready") {
      return send(res, 404, "nincs pillanatkép (a lap állapota elavult)", "text/plain; charset=utf-8");
    }
    try {
      const buf = await readFile(await ensureCardJpeg(state.path));
      res.writeHead(200, {
        "Content-Type": "image/jpeg",
        "Content-Length": buf.length,
        // A fájlnév tartalmazza a mock mtime-ját, tehát az URL tartalom-címzett:
        // új mock → új URL. Ezért a hosszú cache biztonságos.
        "Cache-Control": "private, max-age=86400",
      });
      res.end(buf);
    } catch (e) {
      console.error(`[artifact-shot] ${artShotMatch[1]}: ${(e as Error).message}`);
      send(res, 500, "a pillanatkép átalakítása hibázott", "text/plain; charset=utf-8");
    }
    return;
  }
  // GET /lead/:id/shot-states — EGY kérdés a lead ÖSSZES mock-képéről (ADR-0203).
  //
  // ⛔⛔ MÉRT HIBA. Kártyánként külön kérdezve egy 19 mockos lead 19 fetch-et indít
  // háromszor percenként, és a lap SOHA nem ér el `networkidle`-t — az arra épülő őrök
  // és screenshot-eszközök elakadnak. A `button-weight-check` 390 px-en pontosan ezért
  // futott „HTTP nincs válasz"-ra. Egy kérés, egy válasz.
  //
  // A bukás OKA is itt utazik: a kliens magától csak annyit látna, hogy „failed", és egy
  // néma hibaállapot pontosan az, amit a fail-kódok bevezetése megszüntetett (FK-004 H1).
  const leadShotStatesMatch = /^\/lead\/([0-9a-f-]{36})\/shot-states$/i.exec(path);
  if (method === "GET" && leadShotStatesMatch) {
    const lang = consoleLang();
    const arts = await db
      .selectFrom("mock_artifact")
      .select("id")
      .where("lead_id", "=", leadShotStatesMatch[1]!)
      .execute();
    const out: Record<string, { kind: string; reason?: string }> = {};
    for (const a of arts) {
      const st = await heroShotState(a.id as string);
      out[a.id as string] =
        st.kind === "failed"
          ? { kind: st.kind, reason: heroShotFailReason(st, lang) }
          : { kind: st.kind };
    }
    res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(out));
    return;
  }
  // GET /artifact/:id/shot-state — EGY artefaktum állapota. A kézi „Kép kérése" útja
  // használja; a kártya-rács a fenti köteges végpontot kérdezi.
  const artShotStateMatch = /^\/artifact\/([0-9a-f-]{36})\/shot-state$/i.exec(path);
  if (method === "GET" && artShotStateMatch) {
    const state = await heroShotState(artShotStateMatch[1]!);
    res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ kind: state.kind }));
    return;
  }
  // POST /artifact/:id/shot — a kurátor KIMONDOTT kérése a képre (első legyártás vagy
  // újrapróba). Azért külön kattintás, mert egy bukott renderelés ~40 s Chromium, és
  // nem ismétlődhet minden lapmegtekintésnél.
  const artShotAskMatch = /^\/artifact\/([0-9a-f-]{36})\/shot$/i.exec(path);
  if (method === "POST" && artShotAskMatch) {
    const artifactId = artShotAskMatch[1]!;
    startHeroShot(artifactId);
    const a = await db
      .selectFrom("mock_artifact")
      .select("lead_id")
      .where("id", "=", artifactId)
      .executeTakeFirst();
    return redirect(res, a ? `/lead/${a.lead_id}#a-${artifactId}` : "/");
  }
  // GET /mock/:artifactId
  const mockMatch = /^\/mock\/([0-9a-f-]{36})$/i.exec(path);
  if (method === "GET" && mockMatch) {
    return serveMock(res, mockMatch[1]);
  }
  // GET /configure/:artifactId/photo/:hash — the mock's http-only, hotlink-blocked or oversized
  // photo (the latter shrunk to SERVE_MAX_EDGE by fetchPhoto),
  // served over our https origin (ADR-0341, photoTransport.ts path (b)). ⛔ Not an open
  // proxy: the hash must name one of THIS artifact's stored photo sources, and a paid host
  // (the keyed Places API call, isPlacesApiMedia) is never fetched here — a Places CDN photo is, for the depth hero's
  // same-origin texture (owner 2026-11-29, ADR-0516).
  const cfgPhotoMatch = /^\/configure\/([0-9a-f-]{36})\/photo\/([0-9a-f]{24})$/i.exec(path);
  if (method === "GET" && cfgPhotoMatch) {
    const row = await db
      .selectFrom("mock_artifact")
      .select(["inputs", "lead_id"])
      .where("id", "=", cfgPhotoMatch[1]!)
      .executeTakeFirst();
    const source = row ? resolveProxiedSource(row.inputs, cfgPhotoMatch[2]!) : null;
    if (!row || !source || !/^https?:\/\//i.test(source) || isPlacesApiMedia(source)) return send(res, 404, "not found", "text/plain");
    const got = await fetchPhoto(source);
    if (!got.ok || !got.body) return send(res, 404, "not found", "text/plain");
    // The curators' manual turn (lead raw photos[].rotate), read now: the bytes the page gets.
    const turn = (await leadPhotoRotations(row.lead_id)).get(source);
    const body = turn ? await rotatedPhoto(got.body, turn) : got.body;
    res.writeHead(200, {
      "content-type": got.contentType ?? "image/jpeg",
      "cache-control": "public, max-age=86400",
    });
    res.end(body);
    return;
  }
  // GET /configure/depth/<sha24>.png — a depth-hero map (ADR-0472). Not artifact-bound: the file
  // name is a hash of the photo URL and the content is a grayscale shape, so it is served to anyone
  // who names it. Same-origin on every host (the /configure/ prefix is routed here everywhere),
  // which is what lets WebGL read it without CORS.
  const depthMatch = DEPTH_ROUTE.exec(path);
  if (method === "GET" && depthMatch) {
    const depthPng = await readFile(`${DEPTH_DIR}/${depthMatch[1]!.toLowerCase()}.png`).catch(() => null);
    if (!depthPng) return send(res, 404, "not found", "text/plain");
    res.writeHead(200, { "content-type": "image/png", "cache-control": "public, max-age=2592000, immutable" });
    res.end(depthPng);
    return;
  }
  // GET /configure/:artifactId — prospect configurator (mock + interactive sell).
  const cfgMatch = /^\/configure\/([0-9a-f-]{36})$/i.exec(path);
  if (method === "GET" && cfgMatch) {
    return serveConfigure(res, cfgMatch[1]);
  }
  // GET /configure/:artifactId/domains — custom-domain suggestions with the
  // registrar's AUTHORITATIVE availability (ADR-0251; was the DNS+RDAP layer, which
  // can never say "free" for .hu).
  const cfgDomMatch = /^\/configure\/([0-9a-f-]{36})\/domains$/i.exec(path);
  if (method === "GET" && cfgDomMatch) {
    const a = await db
      .selectFrom("mock_artifact")
      .innerJoin("lead", "lead.id", "mock_artifact.lead_id")
      .select(["lead.name as leadName", "lead.id as leadId"])
      .where("mock_artifact.id", "=", cfgDomMatch[1])
      .executeTakeFirst();
    if (!a) return send(res, 404, JSON.stringify({ suggestions: [] }), "application/json");
    // ADR-0360 ③: only the endings this market offers are suggested — the LEAD's market
    // (ADR-0443); a lead whose market cannot price gets no suggestion (fail closed).
    const sugRegion = await regionForArtifactOrNull(cfgDomMatch[1]!);
    if (!sugRegion) return send(res, 200, JSON.stringify({ suggestions: [] }), "application/json");
    // ORSZÁG-RÉTEG 3/6: only endings of the LEAD's country (+ the generic ones) — never another
    // country's national ending the market happens to carry.
    const sugCountry = countryConfigSync(await countryOfLead(a.leadId));
    const candidates = suggestDomains(a.leadName, endingsForCountry(offeredTlds(sugRegion).map((t) => t.tld), sugCountry?.ownSiteTlds ?? null), sugCountry);
    const verdicts = await Promise.all(candidates.map((d) => checkWebcimAvailability(d)));
    const suggestions = candidates.map((domain, i) => ({ domain, availability: verdicts[i]! }));
    return send(res, 200, JSON.stringify({ suggestions }), "application/json");
  }
  // GET /configure/:artifactId/subdomain?label=... — preliminary availability of a buyer-chosen
  // platform subdomain label (ADR-0032). Returns { ok, normalized, reason }.
  const cfgSubMatch = /^\/configure\/([0-9a-f-]{36})\/subdomain$/i.exec(path);
  if (method === "GET" && cfgSubMatch) {
    const label = url.searchParams.get("label") ?? "";
    // ADR-0330: the buyer's own preview label is free for them, taken for anyone else.
    const art = await db
      .selectFrom("mock_artifact")
      .select("lead_id")
      .where("id", "=", cfgSubMatch[1]!)
      .executeTakeFirst();
    const r = await checkSubdomainAvailable(label, art?.lead_id ?? null);
    return send(res, 200, JSON.stringify({ ...r, host: r.normalized ? `${r.normalized}.citoviso.com` : "" }), "application/json");
  }
  // GET /configure/:artifactId/domain-check?name=... — availability of a domain the
  // buyer TYPED (when none of our suggestions appeals). Same registrar verdict as the
  // suggestions (ADR-0251).
  const cfgDomCheckMatch = /^\/configure\/([0-9a-f-]{36})\/domain-check$/i.exec(path);
  if (method === "GET" && cfgDomCheckMatch) {
    const norm = normalizeCustomDomain(url.searchParams.get("name") ?? "");
    // 3/10 (Elek HR: „Csak angol betű…”, „pelda.hu” to a Croatian buyer): the reasons in the
    // buyer's language (the lead's), Hungarian byte-identical.
    const chkLead = await db.selectFrom("mock_artifact").select("lead_id").where("id", "=", cfgDomCheckMatch[1]!).executeTakeFirst();
    const chkLang = chkLead?.lead_id ? await prepareRenderLang(await langForLead(chkLead.lead_id)) : "hu";
    const chkRegion = await regionForArtifactOrNull(cfgDomCheckMatch[1]!);
    if (!norm.ok) {
      return send(res, 200, JSON.stringify({ ok: false, reason: domainReasonText(chkLang, norm.reason ?? "", chkRegion) }), "application/json");
    }
    // ADR-0360 ③: the buyer picks name AND ending — but only from the offered endings of
    // the lead's market (ADR-0443).
    if (!chkRegion || !offeredTldOf(norm.domain!, chkRegion)) {
      const list = chkRegion ? offeredTlds(chkRegion).map((t) => t.tld).join(", ") : "";
      return send(
        res,
        200,
        JSON.stringify({ ok: false, reason: T(chkLang, "Ezt a végződést nem kínáljuk. Választható: {list}", { list: list || "—" }) }),
        "application/json",
      );
    }
    const availability = await checkWebcimAvailability(norm.domain!);
    return send(
      res,
      200,
      JSON.stringify({ ok: true, domain: norm.domain, availability }),
      "application/json",
    );
  }
  // GET /configure/:artifactId/own-domain-check?name=... — ADR-0608: the buyer's EXISTING domain.
  // Recognition only (NS / MX / A / registry): who keeps the name, where the mail is, is there an
  // old site. A name nobody holds cannot be connected — the client offers to buy it instead.
  const cfgOwnCheckMatch = /^\/configure\/([0-9a-f-]{36})\/own-domain-check$/i.exec(path);
  if (method === "GET" && cfgOwnCheckMatch) {
    const ownLead = await db.selectFrom("mock_artifact").select("lead_id").where("id", "=", cfgOwnCheckMatch[1]!).executeTakeFirst();
    const ownLang = ownLead?.lead_id ? await prepareRenderLang(await langForLead(ownLead.lead_id)) : "hu";
    const ownRegion = await regionForArtifactOrNull(cfgOwnCheckMatch[1]!);
    if (!ownRegion || !getOwnDomainOffered(ownRegion)) {
      return send(res, 200, JSON.stringify({ ok: false, reason: T(ownLang, "Ezen a piacon most nem kínáljuk") }), "application/json");
    }
    const { inspectOwnDomain } = await import("../domains/ownDomain.js");
    try {
      const r = await inspectOwnDomain(url.searchParams.get("name") ?? "");
      if (!r.ok) return send(res, 200, JSON.stringify({ ok: false, reason: domainReasonText(ownLang, r.reason, ownRegion) }), "application/json");
      return send(
        res,
        200,
        JSON.stringify({ ok: true, domain: r.domain, registered: r.registered, provider: r.provider, mail: r.mail, hasSite: r.hasSite, oneClick: r.oneClick }),
        "application/json",
      );
    } catch {
      return send(res, 200, JSON.stringify({ ok: false, reason: T(ownLang, "Most nem tudtuk ellenőrizni — próbálja újra.") }), "application/json");
    }
  }
  // POST /configure/:artifactId/request — the prospect's chosen package
  // (untracked route; the tracked twin is /p/:token/request).
  const cfgReqMatch = /^\/configure\/([0-9a-f-]{36})\/request$/i.exec(path);
  if (method === "POST" && cfgReqMatch) {
    return handleOrderRequest(req, res, cfgReqMatch[1]);
  }

  // GDPR Art. 13/14 privacy notice (linked from the outreach mail + the /p/
  // tracking footer; §C.2 + §H.22 deterministic legal text). /adatvedelem is the
  // canonical path; /privacy stays a live alias for already-sent outreach mails.
  if (method === "GET" && (path === "/adatvedelem" || path === "/privacy")) {
    // ORSZÁG-RÉTEG 3/7: `?c=<CC>` = the same notice in that country's legal pack.
    if (url.searchParams.get("c") || url.searchParams.get("l")) {
      const own = await serveOwnLegalPage(path, url.searchParams);
      if (own) return send(res, own.status, own.html);
    }
    // HR végpróba (Elek IT): the mock templates link a bare /adatvedelem — opened from a foreign
    // lead's mock it showed the Hungarian notice. The referring mock's language decides (same-origin
    // click → full Referer); a Hungarian mock, or no mock behind it, keeps the page as it was.
    const refPath = (() => {
      try {
        return new URL(String(req.headers.referer ?? "")).pathname;
      } catch {
        return "";
      }
    })();
    const refTok = /^\/p\/([A-Za-z0-9_-]{16,})(?:\/|$)/.exec(normalizeProspectPath(refPath));
    if (refTok) {
      const rp = await getProspectByToken(refTok[1]!);
      const rl = rp ? await feedbackLang(rp.lang ?? null, rp.leadId ?? null) : null;
      if (rl && rl !== DEFAULT_LANG) return redirect(res, `${path}?l=${encodeURIComponent(rl)}`);
    }
    return send(res, 200, privacyPage(config.outreachSender));
  }
  if (method === "GET" && (url.searchParams.get("c") || url.searchParams.get("l"))) {
    const own = await serveOwnLegalPage(path, url.searchParams);
    if (own) return send(res, own.status, own.html);
  }
  // The rest of the legal layer (ADR-0056). These are served HERE as well as on
  // the public site because the checkout lives on the console: `config.termsUrl`
  // resolves to a relative /aszf, and the prospect opens it from /configure/.
  if (method === "GET" && path === "/impresszum") return send(res, 200, impresszumPage());
  if (method === "GET" && path === "/aszf") return send(res, 200, aszfPage());
  // ADR-0560: the guest-guarantee terms — 404 where the country (HU here) offers no guarantee.
  if (method === "GET" && path === "/garancia") {
    const own = await serveOwnLegalPage(path, url.searchParams);
    if (own) return send(res, own.status, own.html);
  }
  if (method === "GET" && path === "/elallas") return send(res, 200, elallasPage());
  if (method === "GET" && path === "/adatfeldolgozas") {
    return send(res, 200, adatfeldolgozasPage());
  }

  // ── /p/<token> — the TRACKED outreach link (PILOT.md §2.5 + §3). ──────────────
  // GET/POST /p/:token/unsubscribe — GDPR/Grt. opt-out (must precede the page
  // route). POST serves RFC 8058 one-click unsubscribe (List-Unsubscribe-Post):
  // mailbox providers POST with no body and expect a 2xx, no page needed.
  // /p/<slug>/<token> → /p/<token>, so every route below and every link already
  // sent in the bare-token shape match unchanged (see prospectPath.ts for why).
  const pPath = normalizeProspectPath(path);

  // GET /p/:token/kep.jpg — the cold letter's hero, loaded from the cold host on the lead's own
  // URL: the fetch IS the mail open (no pixel; src/outreach/emailOpen.ts, ADR kísérlet-motor).
  // Classified and counted, nothing raw kept; the owner's pilot copy (?sajat=1) is not counted.
  // The image is served either way — a mail client must never get a broken picture for our sake.
  const mailHeroMatch = RE_MAIL_HERO.exec(pPath);
  if ((method === "GET" || method === "HEAD") && mailHeroMatch) {
    let file: string;
    try {
      file = mailHeroPath(mailHeroMatch[1]);
    } catch {
      return send(res, 404, "");
    }
    if (method === "GET" && url.searchParams.get(OWN_VIEW_PARAM) !== "1") {
      const pr = await db.selectFrom("prospect").select("id").where("token", "=", mailHeroMatch[1]).executeTakeFirst();
      if (pr) await recordMailFetch(pr.id, (req.headers["user-agent"] as string | undefined) ?? null, clientIp(req));
    }
    try {
      const buf = await readFile(file);
      res.writeHead(200, { "Content-Type": "image/jpeg", "Content-Length": buf.length, "Cache-Control": "private, no-store" });
      res.end(method === "HEAD" ? undefined : buf);
      return;
    } catch {
      return send(res, 404, "");
    }
  }

  const unsubMatch = /^\/p\/([A-Za-z0-9_-]{16,})\/unsubscribe$/.exec(pPath);
  if (method === "GET" && unsubMatch) {
    // ⛔ A GET NEM IRATKOZTAT LE (2026-09-26). Levél-előnézők és link-ellenőrzők
    // (SafeLinks, iOS preview, vírusirtó) GET-tel járják a levél minden linkjét — egy
    // ilyen gépi látogatás egy sosem olvasott levél címzettjét némította el. A GET egy
    // megerősítő lap egyetlen gombbal; a tett a POST (lent).
    // ORSZÁG-RÉTEG 3/5: the page in the lead's page language (the mock's), Hungarian without one.
    const unsubLang = (await getProspectByToken(unsubMatch[1]).catch(() => null))?.lang ?? undefined;
    return send(res, 200, layout(legalTextForLang(unsubLang, UNSUBSCRIBE_TEXT_V1.title), unsubscribeConfirmBody(unsubMatch[1], unsubLang), { chrome: false, lang: unsubLang }));
  }
  if (method === "POST" && unsubMatch) {
    // RFC 8058 one-click (List-Unsubscribe-Post) ÉS a megerősítő lap gombja — mindkettő
    // POST; a levelezőprogram szöveget vár és 2xx-et, az ember lapot.
    const body = await readBody(req);
    await unsubscribeProspect(unsubMatch[1]);
    const oneClick =
      body.get("List-Unsubscribe") === "One-Click" ||
      !/text\/html/i.test(String(req.headers.accept ?? ""));
    if (oneClick) return send(res, 200, "OK", "text/plain; charset=utf-8");
    const up = await getProspectByToken(unsubMatch[1]);
    // ADR-0455: the lead's language; unknown country → the unsubscribe stands, no page (fail closed).
    const upLang = await feedbackLang(up?.lang ?? null, up?.leadId ?? null);
    if (!upLang) return send(res, 200, "OK", "text/plain; charset=utf-8");
    return send(res, 200, unsubscribedPage(unsubMatch[1], upLang));
  }
  // POST /p/:token/view — the VISIT, sent by the page on the first human sign (scroll,
  // touch, pointer, key) or after 5 s of a visible tab (ADR-0291, owner's ruling B,
  // 2026-10-01). The GET records nothing: scanners fetch it without a person. Records
  // the view (+ funnel 'opened'), mints the nth-visit escalation offer (ADR-0088 §4,
  // ADR-0285), and answers the viewId the event beacon uses plus the offer the page
  // must now show. Never for an opted-out visitor or one who already bought.
  const pViewMatch = /^\/p\/([A-Za-z0-9_-]{16,})\/view$/.exec(pPath);
  if (method === "POST" && pViewMatch) {
    const p = await getProspectByToken(pViewMatch[1]);
    if (!p || p.unsubscribed || (await ownedSiteForProspectToken(pViewMatch[1]))) return send(res, 204, "");
    // 11-27 (owner: Sirató 82 was sent today, the report said it was last seen on the 25th): before the link went
    // out only we can open it (check letter, approval, test) — such a visit is not the lead's and records nothing:
    // no funnel 'opened', no negative send→open time, no nth-visit offer minted by our own clicks.
    if (!p.sent) return send(res, 204, "");
    const body = (await readJson(req)) as { referrer?: unknown; forras?: unknown; via?: unknown };
    // MULTI-PLAN (plan-tabs contract): the page says which plan it shows. A switch within
    // PLAN_SWITCH_VIEW_MINUTES of the visit's start continues that visit — no new view, no
    // new offer — and the plan looked at is an event inside it (§G.21, no schema change).
    const planN = Number(url.searchParams.get("plan") ?? 0);
    if (planN >= 1 && planN <= 9) {
      const recent = await db
        .selectFrom("mock_view")
        .select("id")
        .where("prospect_id", "=", p.id)
        .orderBy("started_at", "desc")
        .limit(1)
        .executeTakeFirst();
      const continued = recent ? await continueView(p.id, recent.id) : null;
      const plans = await listProspectPlans(p.id, { artifactId: p.artifactId, artifactPath: p.artifactPath });
      const shown = plans.find((x) => x.n === planN);
      if (continued) {
        if (shown) await recordEvent(p.id, continued, "plan_view", { plan: planN, artifactId: shown.artifactId });
        const offerNow = await bestActiveOfferForProspect(p.id);
        return send(
          res,
          200,
          JSON.stringify({ viewId: continued, offer: offerNow ? offerForPage(offerNow, p.lang ?? "hu") : null }),
          "application/json",
        );
      }
    }
    const viewId = await recordView(
      p.id,
      (req.headers["user-agent"] as string | undefined) ?? null,
      typeof body.referrer === "string" && body.referrer ? body.referrer.slice(0, 500) : null,
      // 0132: the link's channel letter (?e/?s/?m/?w, openVia.ts) — whitelisted, else null.
      openViaFromTag(body.via),
    );
    // Elek3 B2 (ADR-0359): a visit from the trial campaign mail (forras=proba) came to TRY —
    // it gets no decision card (proba-c/2 A), so it must not get the card's offer either: the
    // form names the lead's current offer, and a silently minted −50% made the trial record
    // a discount the form never printed.
    const fromTrialMail = body.forras === "proba";
    const escalation = fromTrialMail ? null : await ensureEscalationOffer(p.id);
    // Sweep visitor (src/analytics/sweepVisitor.ts, tulaj 12-21): one client opening several
    // different leads' plans within half an hour is a machine (or one of us) — every view of
    // the sweep becomes a machine view, the offer it minted expires (markViewAsMachine).
    const swept = sweepDetector.note(`${clientIp(req)}|${(req.headers["user-agent"] as string | undefined) ?? ""}`, p.id, viewId, Date.now());
    if (swept.length) {
      const startedOf = await db.selectFrom("mock_view").select(["id", "prospect_id", "started_at"]).where("id", "in", swept).execute();
      for (const v of startedOf) await markViewAsMachine(v.prospect_id, v.id, new Date(v.started_at as unknown as string));
      console.log(`[sweep] ${swept.length} látogatás gépi (egy kliens több lead tervét nyitotta meg)`);
    }
    if (escalation) {
      console.log(
        `[offer] eszkalációs ajánlat (−${escalation.percent}%, ` +
          `lejárat ${escalation.expiresAt?.toISOString() ?? "?"}) · prospect ${p.id}`,
      );
    }
    if (planN >= 1 && planN <= 9) {
      const plans = await listProspectPlans(p.id, { artifactId: p.artifactId, artifactPath: p.artifactPath });
      const shown = plans.find((x) => x.n === planN);
      if (shown && plans.length >= 2) await recordEvent(p.id, viewId, "plan_view", { plan: planN, artifactId: shown.artifactId });
    }
    const offer = await bestActiveOfferForProspect(p.id);
    return send(
      res,
      200,
      JSON.stringify({
        viewId,
        offer: offer ? offerForPage(offer, p.lang ?? "hu") : null,
      }),
      "application/json",
    );
  }
  // ADR-0322 ④/B — the micro-survey answer. ONE endpoint for all three places: JSON from
  // the mock page (→ 204), a plain form from the unsubscribe / reminder-link page (→ a
  // thank-you page). Token-checked like the event beacon; one row per view per source, and
  // a later answer OVERWRITES the stored one (ADR-0350, IT A-07 — the first tap used to win
  // and a changed answer was thanked for and dropped). An opted-out visitor
  // MAY answer: this is a reply they choose to give, not measurement.
  const pFeedbackMatch = /^\/p\/([A-Za-z0-9_-]{16,})\/feedback$/.exec(pPath);
  if (method === "POST" && pFeedbackMatch) {
    const p = await getProspectByToken(pFeedbackMatch[1]);
    const isJson = /application\/json/i.test(String(req.headers["content-type"] ?? ""));
    let src: unknown, reason: unknown, text: unknown, view: unknown, skip = false;
    if (isJson) {
      const b = (await readJson(req)) as { source?: unknown; reason?: unknown; text?: unknown; view?: unknown };
      ({ source: src, reason, text, view } = b);
    } else {
      const f = await readBody(req);
      src = f.get("source");
      reason = f.get("reason");
      text = f.get("text");
      skip = f.get("skip") === "1";
    }
    const lang = await feedbackLang(p?.lang ?? null, p?.leadId ?? null);
    if (p && !skip && isFeedbackSource(src) && isFeedbackReason(reason)) {
      const viewId = typeof view === "string" && /^[0-9a-f-]{36}$/i.test(view) ? view : null;
      await recordProspectFeedback({
        prospectId: p.id,
        source: src,
        reason,
        text: cleanFeedbackText(reason, text),
        viewId,
      });
    }
    if (isJson) return send(res, 204, "");
    if (!p || !lang) return send(res, 404, await buyerNotFound(req, url));
    return send(
      res,
      200,
      layout(lang === "hu" ? "Köszönjük" : "", feedbackDoneHtml(lang, skip, { token: pFeedbackMatch[1], source: isFeedbackSource(src) ? src : null }), { chrome: false, lang }),
    );
  }
  // GET /p/:token/why — the reminder mail's "Nem aktuális?" link. SHOWS the question and
  // records nothing (ADR-0291: a mail scanner's GET must not answer for the person).
  const pWhyMatch = /^\/p\/([A-Za-z0-9_-]{16,})\/why$/.exec(pPath);
  if (method === "GET" && pWhyMatch) {
    const p = await getProspectByToken(pWhyMatch[1]);
    if (!p) return send(res, 404, await buyerNotFound(req, url));
    const lang = await feedbackLang(p.lang, p.leadId);
    if (!lang) return send(res, 404, await buyerNotFound(req, url));
    // ADR-0348: the retroactive trial letter's answer links carry `forras=proba` and the
    // tapped answer — shown pre-selected; the GET still records nothing.
    if (url.searchParams.get("forras") === "proba") {
      const pre = trialWhyPreselect(url.searchParams.get("ok"));
      return send(res, 200, layout(lang === "hu" ? "Mi tartja vissza?" : T(lang, "Mi tartja vissza?"), feedbackTrialWhyPageBody(pWhyMatch[1], lang, pre), { chrome: false, lang }));
    }
    return send(res, 200, layout(lang === "hu" ? "Nem aktuális?" : T(lang, "Nem aktuális?"), feedbackWhyPageBody(pWhyMatch[1], lang), { chrome: false, lang }));
  }
  // POST /p/:token/event — engagement/configurator event beacon.
  const pEventMatch = /^\/p\/([A-Za-z0-9_-]{16,})\/event$/.exec(pPath);
  if (method === "POST" && pEventMatch) {
    const p = await getProspectByToken(pEventMatch[1]);
    if (!p || p.unsubscribed) return send(res, 204, "");
    const body = (await readJson(req)) as {
      viewId?: unknown;
      type?: unknown;
      payload?: unknown;
    };
    const viewId = typeof body.viewId === "string" ? body.viewId : null;
    const type =
      typeof body.type === "string" ? body.type.slice(0, 40).replace(/[^a-z0-9_]/g, "") : null;
    if (viewId && type && /^[0-9a-f-]{36}$/i.test(viewId)) {
      const payload =
        body.payload && typeof body.payload === "object"
          ? (body.payload as Record<string, unknown>)
          : {};
      await recordEvent(p.id, viewId, type, payload);
    }
    return send(res, 204, "");
  }
  // POST /p/:token/trial-event — ADR-0407 (Próba riport): the trial continuation's beacon.
  // JSON {type, from}: „order_open" (the owner opened the order — first human sign) or a
  // checkout step. Only for a continuable trial; anything else is silently dropped (204).
  const pTrialEvMatch = /^\/p\/([A-Za-z0-9_-]{16,})\/trial-event$/.exec(pPath);
  if (method === "POST" && pTrialEvMatch) {
    const b = (await readJson(req)) as { type?: unknown; from?: unknown };
    const type = typeof b.type === "string" ? b.type : "";
    const step = CHECKOUT_STEPS[type];
    if (type !== "order_open" && !step) return send(res, 204, "");
    const pr = await db
      .selectFrom("prospect")
      .select("lead_id")
      .where("token", "=", pTrialEvMatch[1])
      .executeTakeFirst();
    const trial = pr ? await continuableTrialForLead(pr.lead_id) : null;
    if (trial) {
      if (step) recordTenantActivity(trial.tenantId, "checkout", { step });
      else recordTenantActivity(trial.tenantId, "order_open", { from: orderOpenFrom(typeof b.from === "string" ? b.from : null) });
    }
    return send(res, 204, "");
  }
  // POST /p/:token/trial — ADR-0342: the card-less free trial (no payment, no invoice).
  // JSON {name, email, phone, aszfAccepted, photoRightsAccepted, viewId?} → {ok, …} or
  // {ok:false, error:<TrialError>}; the page maps the code to its own wording.
  // Idempotent: a repeat answers the SAME trial (existing:true), never a second tenant.
  // /p/:token/v/:n/trial — the same start from PLAN n (tervvaltas A, 2026-11-16): the trial is
  // built from the plan the lead was looking at. The bare /p/:token/trial stays plan 1, so the
  // links already out keep working. startTrial re-checks that the artifact is this link's plan.
  const pTrialMatch = /^\/p\/([A-Za-z0-9_-]{16,})(?:\/v\/([1-9]))?\/trial$/.exec(pPath);
  if (method === "POST" && pTrialMatch) {
    const b = (await readJson(req)) as Record<string, unknown>;
    // p-lap-vegleges (ADR-0453): the plan PICKED on the page's cards rides in the body (`plan`)
    // and wins over the address's plan — the lead may start plan 2 from plan 1's page. Resolved
    // against THIS link's plan set (a number it does not have → 404, nothing written); without
    // `plan`, the address's plan, as ADR-0449.
    const picked = pickedPlanNumber(b.plan);
    if (picked === "bad") return send(res, 404, JSON.stringify({ ok: false, error: "not_found" }), "application/json");
    const wantN = picked ?? (pTrialMatch[2] ? Number(pTrialMatch[2]) : null);
    let planArtifactId: string | null = null;
    if (wantN !== null) {
      const pt = await getProspectByToken(pTrialMatch[1]!);
      const plans = pt ? await listProspectPlans(pt.id, { artifactId: pt.artifactId, artifactPath: pt.artifactPath }) : [];
      const plan = plans.find((x) => x.n === wantN);
      if (!plan) return send(res, 404, JSON.stringify({ ok: false, error: "not_found" }), "application/json");
      planArtifactId = plan.artifactId;
    }
    const r = await startTrial(pTrialMatch[1]!, {
      planArtifactId,
      name: typeof b.name === "string" ? b.name : "",
      email: typeof b.email === "string" ? b.email : "",
      phone: typeof b.phone === "string" ? b.phone : "",
      aszfAccepted: b.aszfAccepted === true,
      photoRightsAccepted: b.photoRightsAccepted === true,
      viewId: typeof b.viewId === "string" ? b.viewId : null,
      seenOfferPercent: typeof b.offerPercent === "number" && Number.isFinite(b.offerPercent) ? b.offerPercent : null,
      // ADR-0440 ③/⑦: the picked set and the one-click sheet's click-wrap.
      modules: Array.isArray(b.modules) ? b.modules.slice(0, 40) : null,
      clickwrap: b.clickwrap === true,
    });
    const status = r.ok ? 200 : r.error === "not_found" ? 404 : r.error === "provision_failed" ? 500 : 409;
    return send(
      res,
      r.ok || ["provision_failed", "not_found", "in_progress", "already_owned", "trial_used", "disabled", "market_not_approved", "not_available"].includes(r.error) ? status : 400,
      JSON.stringify(r.ok ? { ...r, trialUntil: r.trialUntil.toISOString() } : r),
      "application/json",
    );
  }
  // POST /p/:token/ask — ADR-0440 (kerdes-inditas): the lead page's free-question field.
  // JSON {text, category|null, viewId?} → {ok, recorded, capped} or {ok:false, error, wait?}.
  // The page answers a matched question itself; this stores it under the spam limits and puts an
  // unmatched one into the owner's approval queue (nothing is answered automatically outward).
  // `?sajat=1` = the owner's own preview: stored, never queued.
  const pAskMatch = /^\/p\/([A-Za-z0-9_-]{16,})\/ask$/.exec(pPath);
  if (method === "POST" && pAskMatch) {
    const b = (await readJson(req)) as Record<string, unknown>;
    const r = await askQuestion(
      pAskMatch[1],
      { text: b.text, category: b.category, viewId: b.viewId, own: url.searchParams.get(OWN_VIEW_PARAM) === "1" },
      clientIp(req),
    );
    const status = r.ok ? 200 : r.error === "not_found" ? 404 : r.error === "day" || r.error === "ip" || r.error === "gap" ? 429 : 400;
    return send(res, status, JSON.stringify(r), "application/json");
  }
  // POST /p/:token/request — order submit bound to the token's prospect.
  const pReqMatch = /^\/p\/([A-Za-z0-9_-]{16,})\/request$/.exec(pPath);
  if (method === "POST" && pReqMatch) {
    const p = await getProspectByToken(pReqMatch[1]);
    if (!p) return send(res, 404, JSON.stringify({ ok: false }), "application/json");
    const body = await readJson(req);
    // p-lap-vegleges: the plan PICKED in the order panel (`plan`), checked against the link's set.
    const picked = await pickedPlanArtifact(p, (body as Record<string, unknown>).plan);
    if (picked === "bad") return send(res, 404, JSON.stringify({ ok: false }), "application/json");
    if (picked) return handleOrderRequest(req, res, picked, pReqMatch[1], body);
    // tervvaltas A: a trialist's order (a /folytatas page opened before the fix posts here)
    // buys the plan the trial site runs, never silently plan 1.
    const running = await trialRunningArtifactForLead(p.leadId);
    return handleOrderRequest(req, res, running?.id ?? p.artifactId, pReqMatch[1], body);
  }
  // POST /p/:token/v/:n/request — the order submit of PLAN n (plan-tabs contract §F.19):
  // the order binds to the plan the lead was looking at, not to the link's first plan.
  const pvReqMatch = /^\/p\/([A-Za-z0-9_-]{16,})\/v\/([1-9])\/request$/.exec(pPath);
  if (method === "POST" && pvReqMatch) {
    const p = await getProspectByToken(pvReqMatch[1]!);
    if (!p) return send(res, 404, JSON.stringify({ ok: false }), "application/json");
    const body = await readJson(req);
    // p-lap-vegleges: the PICKED plan (`plan`) wins over the address's plan — checked against the set.
    const picked = await pickedPlanArtifact(p, (body as Record<string, unknown>).plan);
    if (picked === "bad") return send(res, 404, JSON.stringify({ ok: false }), "application/json");
    if (picked) return handleOrderRequest(req, res, picked, pvReqMatch[1]!, body);
    const plans = await listProspectPlans(p.id, { artifactId: p.artifactId, artifactPath: p.artifactPath });
    const plan = plans.find((x) => x.n === Number(pvReqMatch[2]));
    if (!plan) return send(res, 404, JSON.stringify({ ok: false }), "application/json");
    return handleOrderRequest(req, res, plan.artifactId, pvReqMatch[1]!, body);
  }
  // GET /p/:token/v/:n/thumb.jpg — the switcher chip's picture: the plan's CACHED hero
  // shot as a card JPEG. ⛔ Never renders on request (Elek FK-004 H1 — an <img> may not
  // launch Chromium from lead traffic); the page only asks for it when the shot is ready.
  const pThumbMatch = /^\/p\/([A-Za-z0-9_-]{16,})\/v\/([1-9])\/thumb\.jpg$/.exec(pPath);
  if (method === "GET" && pThumbMatch) {
    const p = await getProspectByToken(pThumbMatch[1]!);
    const plans = p
      ? await listProspectPlans(p.id, { artifactId: p.artifactId, artifactPath: p.artifactPath })
      : [];
    const plan = plans.find((x) => x.n === Number(pThumbMatch[2]));
    const state = plan ? await heroShotState(plan.artifactId) : null;
    if (!state || state.kind !== "ready") return send(res, 404, "", "text/plain; charset=utf-8");
    try {
      const buf = await readFile(await ensureCardJpeg(state.path));
      res.writeHead(200, {
        "Content-Type": "image/jpeg",
        "Content-Length": buf.length,
        // The shot's file name carries the mock mtime: a regenerated mock gets a new
        // file, but THIS url stays — so a short cache, not a content-addressed one.
        "Cache-Control": "private, max-age=600",
      });
      res.end(buf);
      return;
    } catch {
      return send(res, 404, "", "text/plain; charset=utf-8");
    }
  }
  // GET /p/:token — the instrumented prospect preview: one mock_view per page
  // load (return visit = new session), configurator overlay + event beacons +
  // GDPR transparency footer.
  //
  // UNSUBSCRIBED (owner's ruling, 2026-09-08 — ADR-0112): the page still loads and
  // the purchase still works, but we neither MEASURE nor PUSH. Opting out means
  // "stop contacting me", not "I may never buy" — and the previous behaviour (a
  // neutral dead end) contradicted its own copy, which invited them to write to us.
  // What the flag turns off: view recording, the event beacon, minting the
  // escalation offer, and showing any offer card. What stays: the mock, the
  // configurator, and an honest banner saying they opted out and opened this
  // themselves.
  // GET /p/:token/folytatas — ADR-0344: the trialist's way to PAY (continue). The plain
  // /p/:token keeps serving the owned notice (a trial tenant IS an owner there); this
  // route serves the same configurator, its checkout posting to the same /p/:token/request
  // (handleOrderRequest already lets a continuable trial through and prices it with the
  // trial offer, ADR-0354). Only for a continuable trial — anyone else goes back to /p/:token,
  // which knows what to show them. Nothing is measured: this visitor is a customer.
  // POST /p/:token/folytatas/request — the continuation's order submit (tervvaltas A,
  // 2026-11-16). It binds to the plan the TRIAL SITE RUNS (site.source_artifact_id), not to
  // the link's plan 1: before this, a trialist on plan 2 paid through /p/:token/request, and
  // the paid conversion rebuilt the site from plan 1.
  const pContReqMatch = /^\/p\/([A-Za-z0-9_-]{16,})\/folytatas\/request$/.exec(pPath);
  if (method === "POST" && pContReqMatch) {
    const p = await getProspectByToken(pContReqMatch[1]!);
    if (!p) return send(res, 404, JSON.stringify({ ok: false }), "application/json");
    const running = await trialRunningArtifactForLead(p.leadId);
    return handleOrderRequest(req, res, running?.id ?? p.artifactId, pContReqMatch[1]!);
  }
  const pContMatch = /^\/p\/([A-Za-z0-9_-]{16,})\/folytatas$/.exec(pPath);
  if (method === "GET" && pContMatch) {
    const p = await getProspectByToken(pContMatch[1]);
    if (!p) return send(res, 404, await buyerNotFound(req, url));
    const pf = await db
      .selectFrom("prospect")
      .innerJoin("lead", "lead.id", "prospect.lead_id")
      .select([
        "lead.id as leadId",
        "lead.address as leadAddress",
        "lead.raw as leadRaw",
        "prospect.contact_email as contactEmail",
      ])
      .where("prospect.token", "=", pContMatch[1])
      .executeTakeFirst();
    const trial = pf ? await continuableTrialForLead(pf.leadId) : null;
    if (!pf || !trial) return redirect(res, `/p/${pContMatch[1]}`);
    // ADR-0354: the trial offer while the trial runs; after its end the list price.
    const coupon = await liveTrialOffer(trial.tenantId);
    // proba-C (design-refs/console/proba-c): the page names the trial's one discount and
    // deadline, and the paid period's real start (subscription.ts: the day after the trial).
    const ft = await db
      .selectFrom("free_trial")
      .select(["trial_until", "offer_id"])
      .where("id", "=", trial.trialId)
      .executeTakeFirstOrThrow();
    const trialEndIso = budapestIsoDay(new Date(ft.trial_until as unknown as string));
    const contLang = p.lang ?? "hu";
    // tervvaltas A: the page shows — and the order buys — the plan the trial site RUNS.
    const running = await trialRunningArtifactForLead(pf.leadId);
    const contArt = running ?? { id: p.artifactId, path: p.artifactPath, inputs: p.artifactInputs };
    try {
      const html = containHorizontalOverflow(lazyLoadBelowFold(await readServableMock(contArt.path, contArt.inputs)));
      const contRegion = await regionForArtifactOrNull(contArt.id);
      if (!contRegion) return send(res, 200, introJsOffNet(html));
      const page = await injectConfigurator(html, contArt.id, p.leadName, {
        pricingRegion: contRegion,
        requestUrl: `/p/${pContMatch[1]}/folytatas/request`,
        // ADR-0407 (Próba riport): the order's opening + checkout steps, recorded by the page.
        trialTrack: { url: `/p/${pContMatch[1]}/trial-event`, from: orderOpenFrom(url.searchParams.get("from")) },
        // ADR-0343 ②: the slug the trial site HAS (plannedSiteSlug: an existing site keeps it).
        subLabel: await plannedSiteSlug(pf.leadId),
        renewalLeadId: pf.leadId,
        continuation: {
          // Ended = the trial is over (the expiry tick may not have flipped the status yet).
          lapsed: trial.status === "lapsed" || trialEndIso < budapestIsoDay(new Date()),
          trialEndIso,
          paidStartIso: addIsoDays(trialEndIso, 1),
          freeDaysLeft: Math.max(0, trialDaysLeft(new Date(), new Date(ft.trial_until as unknown as string))),
          hadOffer: !!ft.offer_id,
          // K1 (Elek 10-11): the package the trial ran on is the preselection — not the largest.
          // ADR-0515 §7: unless the trialist chose one on the admin's Modulok tab (?pkg=), and the
          // modules picked on top of it (?mods=) — both whitelisted, the address bar is editable.
          preset: isTier(url.searchParams.get("pkg")) ? url.searchParams.get("pkg") : (await tenantTrialPackage(trial.tenantId)).tier,
          extra: (url.searchParams.get("mods") ?? "")
            .split(",")
            .filter((id) => MODULE_CATALOG.some((m) => m.id === id && !m.spine && m.billing !== "once" && !m.retired)),
        },
        ...(p.lang ? { lang: p.lang } : {}),
        billingPrefill: leadBillingPrefill(pf.leadAddress ?? null, pf.leadRaw, pf.contactEmail ?? null, contRegion),
        // proba-C: ONE name for the trial's discount on every surface („Próba-kedvezmény”).
        ...(coupon ? { offer: { ...offerForPage(coupon, contLang), label: T(contLang, "Próba-kedvezmény") } } : {}),
      });
      return send(res, 200, introJsOffNet(page));
    } catch {
      return redirect(res, `/p/${pContMatch[1]}`);
    }
  }

  // …and /p/:token/v/:n — plan n of a MULTI-PLAN link (plan-tabs contract): the same
  // page for another artifact. Plan 1 is the bare link, the letter's own address.
  const pMatch = /^\/p\/([A-Za-z0-9_-]{16,})(?:\/v\/([1-9]))?$/.exec(pPath);
  if (method === "GET" && pMatch) {
    const p = await getProspectByToken(pMatch[1]);
    // Unknown token: no prospect, so no opt-out to offer (there is nothing to opt
    // out OF) — but the operator console's navigation must not be shown to whoever
    // is standing here either.
    if (!p) return send(res, 404, await buyerNotFound(req, url));
    // OWN VIEW (owner's request, 2026-10-05): the pilot copies, the console link and
    // the e-mail preview carry ?sajat=1 (prospectPath.ts). Same page and same framing
    // the lead gets — the owner wants to see what THEY see — but nothing measured:
    // no beacon, so no mock_view, no events, no nth-visit offer.
    const tracked = !p.unsubscribed;
    const measured = tracked && url.searchParams.get(OWN_VIEW_PARAM) !== "1";
    const plans = await listProspectPlans(p.id, { artifactId: p.artifactId, artifactPath: p.artifactPath });
    const planN = Number(pMatch[2] ?? 1);
    const plan = plans.find((x) => x.n === planN);
    // A plan number this link does not have (a single-plan link, or a plan that has
    // since dropped out) is not an error page: the lead lands on the link's own plan.
    if (!plan) return redirect(res, planHref(p.leadName, pMatch[1], 1, null, tracked && !measured));
    const multi = plans.length >= 2;
    // THE THIRD FRAMING STATE (2026-09-20): this lead ALREADY BOUGHT. Measured in
    // dev — the link kept serving the configurator and the checkout to a paying
    // customer, so re-opening the cold letter charged them again for nothing.
    //
    // This branch is the SCREEN half of the fix, not the fix: the gate that makes
    // a second charge impossible lives in requestPayment()/handleOrderRequest,
    // because a stale tab can re-submit a form this page never renders.
    //
    // What it deliberately skips: recordView + the event beacon + the escalation
    // offer + the configurator. Measuring an existing customer to "tailor the
    // offer" and minting a discount for someone who already paid are both wrong,
    // and the footer here states we do NOT measure — it must be true.
    const owned = await ownedSiteForProspectToken(pMatch[1]);
    try {
      // Below-the-fold photos lazy (serve-time, the file on disk is untouched):
      // this link is opened on a phone, on mobile data — Elek FK-009, 2026-09-26.
      // Elek2 #24: an OWNED lead (trial or paid) sees their site's CURRENT content — the
      // edits they made in the admin — not the cold mock it was born from. The mock file
      // stays the fallback (paid_pending: no tenant yet; a site that cannot render).
      const ownedSite = owned?.tenantId
        ? await renderTenantSiteForPlanLink(owned.tenantId, config.publicSiteUrl).catch((e) => {
            console.error(`[console] /p/${pMatch[1]}: a tenant-oldal renderelése HIBA — a mockot szolgáljuk ki:`, e);
            return null;
          })
        : null;
      const html = containHorizontalOverflow(
        lazyLoadBelowFold(ownedSite ?? (await readServableMock(plan.artifactPath, await planInputs(plan, p.artifactInputs)))),
      );
      if (owned) {
        console.log(
          `[console] /p/${pMatch[1]}: MÁR VÁSÁROLT lead (állapot: ${owned.stage}` +
            `${owned.siteUrl ? `, oldal: ${owned.siteUrl}` : ""}) — vásárlási réteg nélkül szolgáljuk ki`,
        );
        // ADR-0344 / Elek 3: a trialist reads as owned too — tell the bar, so a lapsed one
        // gets "szünetel" + the /folytatas checkout instead of "már az Öné… folyamatban".
        const trial = await continuableTrialForLead(p.leadId);
        // 3/10: the bar speaks the lead's language (absent = Hungarian).
        const ownedLang = p.lang && p.lang !== "hu" ? { lang: await prepareRenderLang(p.lang) } : {};
        const framing = trial
          ? { ...owned, ...ownedLang, trial: { status: trial.status, continueUrl: `/p/${pMatch[1]}/folytatas` } }
          : { ...owned, ...ownedLang };
        return send(
          res,
          200,
          injectOwnedNotice(injectOwnedBanner(introJsOffNet(html), framing), framing),
        );
      }
      // ⛔ ADR-0291 (owner's ruling B, 2026-10-01): this GET RECORDS NOTHING. Mail-link
      // scanners and link previews fetch it without a person (measured live: a curl hit
      // counted as a visit), and the nth "visit" minted the escalation offer. The visit is
      // recorded by the page itself — POST /p/<t>/view, sent on the first scroll / touch /
      // pointer / key, or after 5 s of a visible tab — and THAT call mints the offer.
      // ⛔ The offer is resolved for BOTH branches (ADR-0112, amended 2026-09-25).
      // It used to be `tracked ? … : null`: an opted-out visitor saw the LIST
      // price while handleOrderRequest charged the discounted one — the page and
      // the charge disagreed (measured: 6 840 shown, 5 130 charged). The cold
      // letter promised the discount in writing, so the price follows it; what
      // the opt-out turns off is the PUSH (offerQuiet: no decision card).
      const offer = await bestActiveOfferForProspect(p.id);
      // 0029: prefill the checkout from the lead + the prospect's contact address,
      // so the mandatory billing step is a confirmation rather than a form-fill.
      const pf = await db
        .selectFrom("prospect")
        .innerJoin("lead", "lead.id", "prospect.lead_id")
        .select([
          "lead.id as leadId",
          "lead.address as leadAddress",
          "lead.raw as leadRaw",
          "prospect.contact_email as contactEmail",
        ])
        .where("prospect.token", "=", pMatch[1])
        .executeTakeFirst();
      // ADR-0342 (frozen plan prospect-page/proba-gomb/ ⑤): the „{n} nap ingyen” entry only
      // while the trial is switched on AND this lead has NO free_trial row at all — an
      // active, lapsed, converted or still-provisioning trial all mean no second offer of
      // one (the endpoint would answer them with the same trial or `trial_used`). An owned
      // lead never reaches this branch.
      // ADR-0364 (B2): a claim that never got a tenant is not a trial the lead had (startTrial
      // resumes it), and a legacy HTML-copy mock can never become a live trial site — no entry.
      // One rule with the cold letter's trial sentence (trialDaysOnOffer).
      const trialDays = await trialDaysOnOffer(pf?.leadId, p.engine);
      // ADR-0364 (B1): the form names what the trial GIVES — the same list startTrial grants.
      const trialPkg = trialDays !== null ? await configuredTrialPackage() : null;
      // ADR-0593: the username the letter printed (lead.preview_label) — the login page is pre-filled with it.
      const trialLoginLabel = trialDays !== null && pf?.leadId
        ? (await db.selectFrom("lead").select("preview_label").where("id", "=", pf.leadId).executeTakeFirst())?.preview_label ?? null
        : null;
      const planRegion = await regionForArtifactOrNull(plan.artifactId);
      // p-lap-vegleges: a multi-plan page's preview cards (end block, launch sheet, order panel).
      const plansEntry = multi && planRegion
        ? await plansForPage(plans, { token: pMatch[1], leadName: p.leadName, current: plan.n, ownView: tracked && !measured, region: planRegion })
        : undefined;
      // ADR-0605: the „Mit kap?” offer video — this plan's own facts (the rest it reads off the page).
      const offerVideo = planRegion && pf?.leadId ? await offerVideoEntry(p, pf.leadId, plan, planRegion, pMatch[1]) : null;
      const page = !planRegion ? html : await injectConfigurator(html, plan.artifactId, p.leadName, {
        ...(plansEntry ? { plans: plansEntry } : {}),
        ...(offerVideo ? { offerVideo } : {}),
        pricingRegion: planRegion,
        // §F.19: the order binds to the plan on screen.
        requestUrl: plan.n === 1 ? `/p/${pMatch[1]}/request` : `/p/${pMatch[1]}/v/${plan.n}/request`,
        // ADR-0330: the subdomain the outreach link showed is the default they keep — via
        // plannedSiteSlug, the SAME rule convertLead assigns with (ADR-0343 ②: `trial.sub`
        // must be the address the trial site gets; free-trial-check ⑩).
        subLabel: pf?.leadId ? await plannedSiteSlug(pf.leadId) : null,
        // ADR-0080 ①: if this buyer's tenant already runs a cycle, the purchase
        // JOINS it — so the checkout must promise that anniversary and that
        // invoice, not today+12mo over the ticked boxes (Elek FK-005a H-1).
        renewalLeadId: pf?.leadId ?? null,
        // No beacon for an opted-out visitor — the absence of `track` is what
        // actually stops the client-side event stream, not just the DB write.
        // ADR-0322 ④/B: feedbackUrl rides with the beacon — no survey for an opted-out visitor either.
        // A multi-plan page names its plan to the view beacon: a plan switch CONTINUES the
        // visit (POST /view below) instead of counting a new one — three clicks through the
        // plans must not mint the 3rd-visit offer in seconds (ADR-0088 §4).
        ...(measured ? { track: { url: `/p/${pMatch[1]}/event`, viewUrl: multi ? `/p/${pMatch[1]}/view?plan=${plan.n}` : `/p/${pMatch[1]}/view`, feedbackUrl: `/p/${pMatch[1]}/feedback` } } : {}),
        ...(p.lang ? { lang: p.lang } : {}),
        billingPrefill: leadBillingPrefill(
          pf?.leadAddress ?? null,
          pf?.leadRaw,
          pf?.contactEmail ?? null,
          planRegion,
        ),
        ...(offer
          ? {
              offer: offerForPage(offer, p.lang ?? "hu"),
              ...(tracked ? {} : { offerQuiet: true }),
            }
          : {}),
        ...(trialDays !== null
          ? {
              trial: {
                enabled: true as const,
                days: trialDays,
                // The trial starts from the plan on screen (tervvaltas A); plan 1 keeps the bare address.
                url: plan.n === 1 ? `/p/${pMatch[1]}/trial` : `/p/${pMatch[1]}/v/${plan.n}/trial`,
                privacyUrl: "/privacy",
                // ADR-0593: a lead with an e-mail got the trial login in its letter → the entries open the login.
                ...(pf?.contactEmail && trialLoginLabel ? { loginUrl: `${TENANT_LOGIN_URL}?u=${encodeURIComponent(trialLoginLabel)}&proba=1` } : {}),
                ...(trialPkg && !trialPkg.everything
                  ? {
                      pkg: {
                        label: trialPkg.label,
                        modules: trialPkg.moduleIds.map((id) => ({ id, label: trialModuleLabel(id) })),
                      },
                    }
                  : {}),
              },
            }
          : {}),
        // ADR-0440 (kerdes-inditas): the price card + „Kérdése van?” block after the hero.
        ask: {
          url: `/p/${pMatch[1]}/ask${measured ? "" : `?${OWN_VIEW_PARAM}=1`}`,
          company: isLegalEntityComplete()
            ? {
                name: config.legalEntity.name,
                address: config.legalEntity.address,
                regNumber: config.legalEntity.regNumber,
                taxNumber: config.legalEntity.taxNumber,
                email: config.legalEntity.email,
              }
            : null,
          contact: askContactPrefill(p.leadName, pf?.leadRaw, pf?.contactEmail ?? null),
        },
      });
      return send(
        res,
        200,
        // THE FRAMING BAR GOES TO EVERY VISITOR, not just the one who opted out
        // (owner's ruling, 2026-09-14 — assets/design-refs/prospect-page/framing/).
        // Until now the tracked visitor — the one who has just clicked a cold
        // letter — got no top bar at all, so the only explanation of what this
        // page is sat at the BOTTOM. Each branch gets its OWN bar and its OWN
        // footer; a visitor never sees both bars, because the two say different
        // things (one records, the other does not — §B.17).
        // …and NO opening animation on a page we SEND OUT (owner's ruling,
        // 2026-09-14): on two templates a full-screen intro held the first screen
        // for ~5 s, the framing bar behind it. Both branches, because both are the
        // lead's first screen.
        // …and the consent question waits for the step towards card payment (retegek-b,
        // owner 2026-12-01; before: the first scroll/tap): the lead sees the plan with
        // nothing over it, and nothing tracks before the answer either way.
        //
        // A MULTI-PLAN link (plan-tabs contract, 2026-09-23) swaps the tracked bar for
        // the thin bar with the switcher and adds the end-of-page block ABOVE the legal
        // footer (both append; the footer goes last). A single-plan link is untouched.
        deferConsentUntilPayment(
          tracked
            ? injectTrackingNotice(
                multi
                  ? await multiPlanLayers(introJsOffNet(page), {
                      token: pMatch[1],
                      leadName: p.leadName,
                      lang: p.lang ?? undefined,
                      plans,
                      current: plan.n,
                      viewId: null,
                      ownView: !measured,
                      // p-lap-vegleges: with the configurator on the page the „Tetszett?” block
                      // folds into the end block's plan cards (C2 „B”) — only a page without it keeps it.
                      endBlock: page === html,
                    })
                  : injectTrackingBanner(introJsOffNet(page), pMatch[1], p.lang ?? undefined),
                pMatch[1],
                p.lang ?? undefined,
              )
            : injectOptedOutNotice(injectOptedOutBanner(introJsOffNet(page), p.lang ?? undefined), pMatch[1], p.lang ?? undefined),
        ),
      );
    } catch {
      // ⛔ A cold-message recipient is standing here, and since ADR-0112 this page
      // is the ONLY carrier of the opt-out — a bare 404 would leave a megkeresés
      // with no way out (jog/provenance-őr, 2026-09-08). The token is valid (the
      // prospect loaded); only the mock file is gone, so the footer still works.
      return send(
        res,
        404,
        // chrome:false like unsubscribedPage() — a cold-outreach recipient must
        // never be shown the operator console's navigation (Irányítópult / CRM /
        // Pénzügy / Kilépés). Measured on the screenshot, 2026-09-08.
        injectTrackingNotice(
          layout("404", "<p>Ez az előnézet már nem érhető el.</p>", { chrome: false }),
          pMatch[1],
        ),
      );
    }
  }
  // A fotólistához a NYITÓKÉP-ÍTÉLET is jár (0060): a "Fotók" fülön az operátor ebből
  // látja, mit gondol a gép az egyes képekről — ugyanaz az igazság, mint a mock-panelen.
  async function withHeroScores(
    photos: readonly { url: string; provenance: string }[],
  ): Promise<
    {
      url: string;
      proxy: string;
      provenance: string;
      score: number | null;
      subject: string | null;
      reason: string | null;
    }[]
  > {
    if (!photos.length) return [];
    const rows = await db
      .selectFrom("photo_hero_score")
      .select(["url_key", "subject", "score", "reason"])
      .where("url_key", "in", [...new Set(photos.map((p) => photoUrlKey(p.url)))])
      .execute();
    const by = new Map(rows.map((r) => [r.url_key, r]));
    return photos.map((p) => {
      const v = by.get(photoUrlKey(p.url));
      return {
        url: p.url,
        // A rács UGYANAZON a proxyn keresztül tölt, mint a mock-füli választó — így a
        // két felület ugyanazt látja (a jóváhagyott terv: „A és B ugyanaz az igazság"),
        // és a törött kép itt is MEGMONDJA, miért (FK-003b ①).
        proxy: proxiedPhotoUrl(p.url),
        provenance: p.provenance,
        score: v?.score ?? null,
        subject: v?.subject ?? null,
        reason: v?.reason ?? null,
      };
    });
  }
  // The Fotók panel's JSON — one shape for the free read (GET /photos) and the curator's
  // paid request (POST /places-photos), so the panel redraws from either the same way.
  async function leadPhotosPayload(
    leadId: string,
    media: Awaited<ReturnType<typeof resolveGatedPhotos>>,
  ): Promise<Record<string, unknown>> {
    // The stored Places answer IS a source of this lead's data — record it,
    // so "Források" stops claiming OSM-only while showing Places photos.
    // Low-band matches are not attributed to the lead (A4), so not recorded.
    if (media.placeId && media.matchBand && media.matchBand !== "low") {
      await markPlacesSource(leadId, media.placeId).catch(() => {});
    }
    return {
      // {url, provenance} per photo — the operator must be able to tell a portal
      // listing image from a Places one when judging "is this really their place?".
      photos: await withHeroScores(media.photos ?? []),
      // Az operátor saját választása (0061) — a rács ezt jelöli meg kiemelt kerettel.
      pinnedBy: (await getHeroPin(leadId))?.actor ?? null,
      // The MATCHED place's number, shown beside the band so the curator can judge the
      // match — not the page's rating (that one is gated by ratingAttributable).
      rating: media.matchRating?.value ?? null,
      ratingCount: media.matchRating?.count ?? null,
      band: media.matchBand ?? null,
      // WHY the Places half is missing, when it is (quota | auth | network |
      // upstream). A machine code, not a caption: the view words it. Without it
      // an exhausted quota rendered as "this lead has no photos" — a claim about
      // the LEAD, when the failure was ours (measured 2026-09-09, HTTP 429).
      unavailable: media.placesUnavailable ?? null,
      // Where the Places half stands (stored | fetched | not_asked | stale | no_coords)
      // and who paid for it — the panel's Places lane is drawn from this.
      places: media.places,
    };
  }
  // GET /lead/:id/tpl-preview?tpl=<templateId> — a kiválasztott kinézet ENNEK A LEADNEK
  // az adatával (FK-003b ④).
  //
  // ⛔ MÉRT HIBA: a panel egy statikus `tpl-<id>-prev.jpg`-t mutatott „A kijelölt kinézet
  // mintája (VALÓS ADATTAL)" felirattal — a képen viszont egy MÁSIK szállás mockja állt
  // („Csend és kilátás a hegy tetején"). A felirat igaz volt önmagára (valós adat — csak
  // nem ezé a leadé), és pont ettől volt megtévesztő: a kurátor a saját lead előnézetének
  // olvasta. §B.17: vagy a sajátját mutatjuk, vagy kimondjuk, hogy idegen minta.
  //
  // Nincs AI-hívás és nincs DB-írás: a MEGLÉVŐ pillanatkép (recipe + siteData) megy át egy
  // másik sablonon — ugyanaz, amit a `scripts/template-preview.mts` csinál a CLI-ből.
  const tplPrevMatch = /^\/lead\/([0-9a-f-]{36})\/tpl-preview$/i.exec(path);
  if (method === "GET" && tplPrevMatch) {
    const tplId = url.searchParams.get("tpl") ?? "";
    if (!TEMPLATES[tplId]) return send(res, 404, "ismeretlen sablon", "text/plain");
    const row = await db
      .selectFrom("mock_artifact")
      .select("inputs")
      .where("lead_id", "=", tplPrevMatch[1]!)
      .orderBy("generated_at", "desc")
      .executeTakeFirst();
    const inputs = (row?.inputs ?? {}) as { recipe?: Recipe; siteData?: SiteData };
    if (!inputs.recipe || !inputs.siteData) {
      return send(res, 409, "nincs pillanatkép", "text/plain");
    }
    // The mock's twin — runtime included (H-1); see renderTemplatePreview().
    const html = await renderTemplatePreview(
      { recipe: inputs.recipe, siteData: inputs.siteData },
      tplId,
      sampleDenyKeys(await getDisabledModules()),
    );
    if (html === null) return send(res, 404, "ismeretlen sablon", "text/plain");
    return send(res, 200, html);
  }
  // GET /photo?u=<url>&s=<hmac> — a konzol KÉP-PROXYJA (FK-003b ①).
  //
  // Miért a saját szerverünkön át: így UGYANAZ a kérés dönt, amit a felület megmér és
  // amit a böngésző megjelenít. És ha a forrás nem ad képet, nem a böngésző törött-kép
  // ikonja marad ott (ami semmit nem magyaráz), hanem egy helyettesítő kép, amibe bele
  // van írva, MIÉRT. Ezért ad a route 200-at hibánál is: a csempe mindig MOND valamit.
  //
  // Az `u`-t a nézet írja alá (photoProxy.proxiedPhotoUrl); aláírás nélkül a konzol
  // tetszőleges URL-t lekérő ugródeszka lenne (SSRF), operátor-munkamenet ide vagy oda.
  if (method === "GET" && path === "/photo") {
    const u = url.searchParams.get("u") ?? "";
    const s = url.searchParams.get("s") ?? "";
    if (!u || !verifyPhotoSignature(u, s)) return send(res, 403, "invalid signature", "text/plain");
    const got = await fetchPhoto(u);
    if (got.ok && got.body) {
      res.writeHead(200, {
        "content-type": got.contentType ?? "image/jpeg",
        "cache-control": "private, max-age=300",
      });
      res.end(got.body);
      return;
    }
    const lang = consoleLang();
    const host = ((): string => {
      try {
        return new URL(u).host;
      } catch {
        return u.slice(0, 40);
      }
    })();
    res.writeHead(200, { "content-type": "image/svg+xml", "cache-control": "private, max-age=60" });
    res.end(placeholderSvg(T(lang, "nincs kép"), photoFailReason(got, lang, host)));
    return;
  }
  // GET /lead/:id/photo-health?a=<artifactId> — a mock pillanatképében lévő fotók
  // BETÖLTHETŐSÉGE, ugyanabból a cache-ből, amit a proxy tölt. A csempék alá kerülő
  // magyarázat és az összegző figyelmeztetés forrása; a lap-render nem vár rá.
  const photoHealthMatch = /^\/lead\/([0-9a-f-]{36})\/photo-health$/i.exec(path);
  if (method === "GET" && photoHealthMatch) {
    const artifactId = url.searchParams.get("a") ?? "";
    const row = /^[0-9a-f-]{36}$/i.test(artifactId)
      ? await db
          .selectFrom("mock_artifact")
          .select("inputs")
          .where("id", "=", artifactId)
          .where("lead_id", "=", photoHealthMatch[1]!)
          .executeTakeFirst()
      : undefined;
    const photos = (
      ((row?.inputs ?? {}) as { siteData?: { photos?: { url?: string }[] } }).siteData?.photos ?? []
    )
      .map((p) => p.url ?? "")
      .filter(Boolean)
      .slice(0, 16);
    const lang = consoleLang();
    const out = await Promise.all(
      photos.map(async (u) => {
        const v = await fetchPhoto(u);
        const host = ((): string => {
          try {
            return new URL(u).host;
          } catch {
            return "";
          }
        })();
        return {
          key: photoKey(u),
          ok: v.ok,
          reason: v.ok ? null : photoFailReason(v, lang, host),
        };
      }),
    );
    // ⛔⛔ A CSEMPÉK a BEMENETI fotólistából jönnek (`inputs.siteData.photos`) — az
    // a nyitókép-választó tárgya. De az összegző mondat a KISZÁLLÍTOTT lapról állít
    // valamit („a LEADNEK kiküldött lapon is törötten jelennek meg"), ezért azt a
    // RENDERELT artefaktumon kell mérni, nem a bemeneten (ADR-0134). Eddig a kettő
    // egybeesett — de csak véletlenül: a renderelő eldobhat és hozzátehet képet, és
    // pont az a ház visszatérő hibamintája, hogy a kapu a fixture-ön mér.
    const rendered = await assessMockPhotos(artifactId, lang);
    const acks = photoAcksOf(row?.inputs);
    return send(
      res,
      200,
      JSON.stringify({
        photos: out,
        rendered: {
          verdict: rendered.verdict,
          checked: rendered.checked,
          blocks: photoGateBlocks(rendered, acks),
          sentence: brokenPhotoSentence(rendered, lang),
          broken: rendered.broken.map((b) => ({ url: b.url, reason: b.reason })),
        },
      }),
      "application/json",
    );
  }
  // GET /lead/:id/photos — the lead's REAL photos. ⛔ This route NEVER pays for Places
  // (ADR-0293): it is opened and reloaded at will — every 6–8 s while a generation runs —
  // and until 2026-10-01 each of those reloads bought a fresh Text Search + up to 6 Photo
  // Media calls (one lead 126× in the dev log). It shows the answer ON FILE
  // (lead_places_cache); paying is the generation's or the curator's decision.
  // Guard: scripts/places-cache-check.mts.
  const photosMatch = /^\/lead\/([0-9a-f-]{36})\/photos$/i.exec(path);
  if (method === "GET" && photosMatch) {
    try {
      const loaded = await loadLead(photosMatch[1]!);
      const media = await resolveGatedPhotos(loaded.lead, photosMatch[1]!, { places: "cached" });
      return send(res, 200, JSON.stringify(await leadPhotosPayload(photosMatch[1]!, media)), "application/json");
    } catch (e) {
      // Loading/rendering itself broke. Still not silent: an empty strip with no
      // reason is the exact defect this route is being fixed for.
      console.error(`[lead-photos] ${photosMatch[1]}: ${(e as Error).message}`);
      return send(
        res,
        200,
        JSON.stringify({ photos: [], unavailable: "upstream" }),
        "application/json",
      );
    }
  }
  // POST /lead/:id/places-photos — the CURATOR's paid Places request (ADR-0293, the
  // approved "B" plan: assets/design-refs/console/places-kurator/). The curator judged the
  // portal photos weak and asked for Places on purpose; the button says it is paid. A
  // stored answer is reused (the curator policy never pays twice); a quota/key/network
  // failure is not stored, so a retry is a real retry. Answers with the same JSON as the
  // GET, so the Fotók panel redraws in place without a reload.
  const placesAskMatch = /^\/lead\/([0-9a-f-]{36})\/places-photos$/i.exec(path);
  if (method === "POST" && placesAskMatch) {
    if (!config.scrapePaidApis) {
      return send(res, 409, JSON.stringify({ ok: false, unavailable: "paid_off", message: paidScrapeOffMessage() }), "application/json");
    }
    try {
      const loaded = await loadLead(placesAskMatch[1]!);
      // No key on this machine: nothing could be asked. Saying so beats a silent
      // "nincs lekérve" that would look as if the button had done nothing.
      if (!config.googleMapsGeneratorKey) {
        const media = await resolveGatedPhotos(loaded.lead, placesAskMatch[1]!, { places: "cached" });
        const body = { ...(await leadPhotosPayload(placesAskMatch[1]!, media)), unavailable: "nokey" };
        return send(res, 200, JSON.stringify(body), "application/json");
      }
      const media = await resolveGatedPhotos(loaded.lead, placesAskMatch[1]!, { places: "curator" });
      await logLeadActivity({ leadId: placesAskMatch[1]!, tab: "ls-photos", action: "photos.places", actor: operatorActor(await currentOperator(req)) });
      return send(res, 200, JSON.stringify(await leadPhotosPayload(placesAskMatch[1]!, media)), "application/json");
    } catch (e) {
      console.error(`[lead-places-ask] ${placesAskMatch[1]}: ${(e as Error).message}`);
      return send(res, 200, JSON.stringify({ photos: [], unavailable: "upstream" }), "application/json");
    }
  }
  // POST /lead/:id/hero — az operátor kijelöli a nyitóképet (üres url = vissza a gépire).
  // A választás a LEADHEZ tapad (túléli az újragenerálást), és a meglévő mock AZONNAL
  // újrarenderelődik: a puszta DB-írástól a lead ugyanazt a lapot látná, mint eddig.
  const heroPickMatch = /^\/lead\/([0-9a-f-]{36})\/hero$/i.exec(path);
  if (method === "POST" && heroPickMatch) {
    const form = await readBody(req);
    const url = (form.get("url") ?? "").trim();
    const artifactId = (form.get("artifactId") ?? "").trim();
    const op = await currentOperator(req);
    const actor = op?.displayName || op?.username || "operátor";
    if (url) await setHeroPin(heroPickMatch[1]!, url, actor);
    else await clearHeroPin(heroPickMatch[1]!);
    await logLeadActivity({ leadId: heroPickMatch[1]!, tab: "ls-photos", action: url ? "photos.hero" : "photos.hero_clear", actor: operatorActor(op) });
    // ⛔ 2026-09-09 (tudásbázis-őr lelete): a megtagadás NÉMA volt — a `repointHero`
    // üzenete csak a szerver-naplóba ment. Egy KIKÜLDÖTT mock nyitóképére kattintva az
    // operátor azt látta, hogy a lap újratölt és NEM TÖRTÉNIK SEMMI: sem csere, sem
    // magyarázat. Pedig a rendszernek épp igaza volt (§I: amit a lead megkapott, azt nem
    // írjuk át alatta) — csak nem mondta meg. A verdikt mostantól a képernyőre megy.
    let flash = "";
    if (artifactId) {
      const r = await repointHero(artifactId, url || null, actor);
      if (!r.ok) {
        console.warn(`[hero] ${artifactId}: ${r.message}`);
        flash = `?flash=${encodeURIComponent(r.message)}&flashKind=bad`;
      }
    }
    // ⚠️ HORGONY NÉLKÜL, ha van mondanivalónk. Mérve (tudásbázis-őr, 4. kör): a
    // `.con-flash` sáv a fülek FÖLÖTT renderelődik, a `#ls-mocks` horgony viszont a
    // fül-panelre görget — így a sáv 390px-en és 1280px-en is kigörög a képből. Az első
    // javításom ezért csak áthelyezte a némaságot a szerver-naplóból egy láthatatlan
    // DOM-csomópontba. Sikeres cserénél marad a horgony (ott a mock a lényeg).
    return redirect(res, `/lead/${heroPickMatch[1]}${flash}${flash ? "" : "#ls-mocks"}`);
  }
  // POST /lead/:id/disqualify — operator rules the lead out (kept, never deleted).
  const disqMatch = /^\/lead\/([0-9a-f-]{36})\/disqualify$/i.exec(path);
  if (method === "POST" && disqMatch) {
    const form = await readBody(req);
    await disqualifyLead(disqMatch[1]!, (form.get("reason") ?? "").trim() || "nincs megadva");
    await logLeadActivity({ leadId: disqMatch[1]!, tab: "ls-admin", action: "lead.disqualify", actor: operatorActor(await currentOperator(req)) });
    // A diszkvalifikáló űrlap az „Audit" fülön ül (`disqualifyPanel`) — horgony nélkül a
    // döntés után az operátor az „Adatok" fülön találta magát, és a saját döntése
    // eredményét nem látta. Ugyanaz a hibaosztály, mint a generálásnál.
    return redirect(res, `/lead/${disqMatch[1]}#ls-admin`);
  }
  // POST /lead/:id/contact-search-tried — a dev-side contact searcher (apply.mjs op „searched”) looked and found no address.
  const cstMatch = /^\/lead\/([0-9a-f-]{36})\/contact-search-tried$/i.exec(path);
  if (method === "POST" && cstMatch) {
    const form = await readBody(req);
    const ok = await markContactSearchTried(cstMatch[1]!, (form.get("source") ?? "").trim());
    res.writeHead(ok ? 204 : 422);
    res.end();
    return;
  }
  // POST /lead/:id/requalify — undo the ruling.
  const reqMatch = /^\/lead\/([0-9a-f-]{36})\/requalify$/i.exec(path);
  if (method === "POST" && reqMatch) {
    await requalifyLead(reqMatch[1]!);
    await logLeadActivity({ leadId: reqMatch[1]!, tab: "ls-admin", action: "lead.requalify", actor: operatorActor(await currentOperator(req)) });
    return redirect(res, `/lead/${reqMatch[1]}#ls-admin`);
  }
  // POST /lead/:id/prospect — operator creates the tracked prospect (segment +
  // e-mail) for an artifact; the lead page then shows the copyable /p/ link.
  const prosMatch = /^\/lead\/([0-9a-f-]{36})\/prospect$/i.exec(path);
  if (method === "POST" && prosMatch) {
    const form = await readBody(req);
    const artifactId = form.get("artifactId");
    if (artifactId) {
      // ⛔⛔ A KIKÜLDÉS-ÚT UGYANAZT A KAPUT VISELI (ADR-0134). A követett link maga a
      // megajánlás: amint elkészül, a felület felkínálja a leadnek küldhető címet.
      // Az FK-003b-ben a jóváhagyás után AZONNAL megjelent a „Követett link
      // készítése" — ugyanazon a lapon, ahol a piros sáv a törött képeket kiírta.
      // A mérés itt is a MOSTANI állapoton fut: a jóváhagyás óta romolhatott.
      const health = await assessMockPhotos(artifactId, consoleLang());
      const acks = photoAcksOf(
        (
          await db
            .selectFrom("mock_artifact")
            .select("inputs")
            .where("id", "=", artifactId)
            .executeTakeFirst()
        )?.inputs,
      );
      if (photoGateBlocks(health, acks)) {
        rememberPhotoGate(artifactId, health);
        return redirect(
          res,
          `/lead/${prosMatch[1]}?photoGate=${encodeURIComponent(artifactId)}&photoGateWhere=prospect#prospects`,
        );
      }
      await createProspect({
        leadId: prosMatch[1],
        artifactId,
        segment: form.get("segment") ?? undefined,
        contactEmail: form.get("email")?.trim() || undefined,
      });
      await logLeadActivity({ leadId: prosMatch[1]!, tab: "ls-outreach", action: "prospect.create", actor: operatorActor(await currentOperator(req)) });
    }
    return redirect(res, `/lead/${prosMatch[1]}#prospects`);
  }
  // POST /prospect/:id/sent — operator marks the A2 MANUAL e-mail as actually sent
  // (copied the draft into their mail client). Channel-explicit since ADR-0082.
  const sentMatch = /^\/prospect\/([0-9a-f-]{36})\/sent$/i.exec(path);
  if (method === "POST" && sentMatch) {
    const form = await readBody(req);
    await markProspectSent(sentMatch[1], "email");
    await logProspectActivity(sentMatch[1]!, "ls-outreach", "prospect.mark_sent", operatorActor(await currentOperator(req)));
    // A gomb a megkeresés-panelen ül (`#prospects` → „Megkeresés" fül) — oda vissza,
    // különben a kurátor a megjelölés után az „Adatok" fülön keresné a saját sorát.
    return redirect(res, form.get("leadId") ? `/lead/${form.get("leadId")}#prospects` : "/");
  }
  // POST /prospect/:id/archive | /unarchive — a követett link ARCHIVÁLÁSA (0068,
  // jóváhagyott panel-terv „A"). ⛔ NEM törlés: a `/p/<token>` cím továbbra is megnyílik
  // (a leadnek már kiküldhettük), és a mért adat is megmarad — az archiválás annyit
  // mond, hogy ez már nem az ÉLŐ link, tehát megkeresés nem indul róla. Az „élő"
  // LEVEZETETT (a legutóbbi nem archivált), ezért itt nincs második igazságot karban
  // tartani. Visszavonható, mert egy téves kattintás nem lehet zsákutca.
  const archMatch = /^\/prospect\/([0-9a-f-]{36})\/(archive|unarchive)$/i.exec(path);
  if (method === "POST" && archMatch) {
    const form = await readBody(req);
    await setProspectArchived(archMatch[1], archMatch[2].toLowerCase() === "archive");
    await logProspectActivity(archMatch[1]!, "ls-outreach", `prospect.${archMatch[2]!.toLowerCase()}`, operatorActor(await currentOperator(req)));
    const leadId = form.get("leadId");
    return redirect(res, leadId ? `/lead/${leadId}#prospects` : "/");
  }
  // POST /prospect/:id/resubscribe — operator revokes an opt-out (owner request,
  // 2026-09-06). ONLY lawful when the recipient asked for it, so the reason is
  // mandatory and the actor is the LOGGED-IN operator — never a form field, or the
  // audit trail would be self-reported. Suppression itself is untouched: this moves
  // the one row that carries the opt-out (0053 logs the move).
  const resubMatch = /^\/prospect\/([0-9a-f-]{36})\/resubscribe$/i.exec(path);
  if (method === "POST" && resubMatch) {
    const form = await readBody(req);
    const op = await currentOperator(req);
    const r = await resubscribeProspect(resubMatch[1], op?.username ?? "ismeretlen", form.get("reason") ?? "");
    if (r.ok) await logProspectActivity(resubMatch[1]!, "ls-outreach", "prospect.resubscribe", operatorActor(op));
    const leadId = form.get("leadId");
    return redirect(
      res,
      leadId
        ? `/lead/${leadId}?flash=${encodeURIComponent(r.message)}&flashKind=${r.ok ? "ok" : "bad"}#prospects`
        : "/",
    );
  }
  // GET /prospect/:id/draft — the §C-gated outreach e-mail draft: pipeline
  // send button (PASS + contact e-mail) with the A2 manual copy as fallback.
  const draftMatch = /^\/prospect\/([0-9a-f-]{36})\/draft$/i.exec(path);
  if (method === "GET" && draftMatch) {
    const d0 = await buildDraftForProspect(draftMatch[1]);
    if (!d0) return send(res, 404, layout("404", "<p>Nincs ilyen prospect.</p>"));
    // The owner's edit from the approval page, if any — the page shows what the send sends.
    const d = { ...d0, draft: withMailOverride(d0.draft, await loadCopyOverride(draftMatch[1]), d0.lang) };
    const check = checkOutreachDraft(d.draft, d.input.leadName, d.lang, d.market);
    const p = await db
      .selectFrom("prospect")
      .select("contact_email")
      .where("id", "=", draftMatch[1])
      .executeTakeFirst();
    // ADR-0082: per-channel state, so a used channel says so BEFORE the click.
    const chState = await getProspectChannelState(draftMatch[1]);
    // ⛔ Elek FK-004 H1: the MMS image's state belongs HERE, before the render — the
    // page must not link an image it cannot serve. `none` = nobody measured yet, so
    // start the render now (background) and let the block follow it; a FAILED one is
    // NOT retried on every view (~40 s of Chromium), that is the explicit button.
    const mmsPreview = await prospectHeroState(draftMatch[1]);
    if (mmsPreview.kind === "none") {
      const artifactId = await prospectArtifactId(draftMatch[1]);
      if (artifactId) startHeroShot(artifactId);
    }
    // „Mehet ki most?" from the SEND PATH itself (Elek FK-004 Z1/Z2) — read-only:
    // dry-run returns before sending, probe keeps the language pack from provisioning.
    // ⛔ Not re-derived here from the state this route happens to have loaded: §C is one
    // of nine gates, and a screen that answers with one of them is the reported bug.
    const sendable = await describeMailSendability(draftMatch[1]);
    const k = url.searchParams.get("kuldes");
    const notice = k
      ? { ok: k.startsWith("ok:"), text: k.replace(/^(ok|hiba):/, "") }
      : null;
    // A küldő útvonal fordult vissza ide, mert a mockon MEGERŐSÍTETLEN őr-lelet ül
    // (tulajdonosi rendelet, 2026-09-17). ⛔ A leletet MOST olvassuk ki, nem a query
    // stringből: a felugró csak azt mondhatja, ami ebben a pillanatban igaz — és ha
    // közben megszűnt (újragenerálás), nem jelenik meg egy tárgyát vesztett kérdés.
    const vcRaw = url.searchParams.get("verdictConfirm");
    const vcAction: "send" | "send-all" | "send-pair" | null =
      vcRaw === "send" || vcRaw === "send-all" || vcRaw === "send-pair" ? vcRaw : null;
    const vcNeed = vcAction ? await verdictsNeedingConfirm(draftMatch[1]!) : null;
    const verdictConfirm =
      vcAction && vcNeed
        ? { action: vcAction, blocking: vcNeed.blocking, photo: vcNeed.photo }
        : null;
    return send(
      res,
      200,
      outreachDraftPage(
        draftMatch[1],
        d.input,
        d.draft,
        check,
        p?.contact_email ?? null,
        notice,
        {
          // ADR-0083: the mobile channel is the MMS+SMS pair — the box shows the
          // pair's companion wording, the exact text that goes out.
          sms: await effectivePairSms(draftMatch[1], d.input),
          phone: d.phone,
          emailSentAt: chState?.emailSentAt ?? null,
          // ⛔ SAY IT BEFORE THE CLICK. The one-shot is ADDRESS-level (ADR-0122), but
          // `emailSentAt` above is this ROW's stamp — so a second tracked link to an
          // address we already mailed showed "még nem ment ki" and a live "Küldés
          // e-mailben" button, and the operator would learn from the rejection banner
          // that the button was dead. That is the exact failure the mobile card's
          // `smsBlockedReason` was built to avoid; the e-mail side needed its twin.
          // A "[TESZT]" lead is exempt from the address one-shot (sendBatch.ts) — say so here too.
          emailAddressMailed:
            p?.contact_email && !isTestLeadName(d.input.leadName) ? await emailAlreadyMailed(p.contact_email) : false,
          smsSentAt: chState?.smsSentAt ?? null,
          mmsSentAt: chState?.mmsSentAt ?? null,
          pairJob: await pairJobState(draftMatch[1]),
          // ADR-0430: the queue row (channel the S10 picked, receipts, reply) — the messenger card.
          messenger: await messengerOutreachOf(draftMatch[1], d.phone ? normalizePhone(d.phone) : null),
          // The pair CANNOT start without this image (sendOutreachPair refuses) —
          // so the surface states it and kills the button, instead of letting the
          // operator learn it from a rejection banner after the confirm.
          mmsPreview: mmsPreview.kind === "none" ? { kind: "running" } : mmsPreview,
          // Say it BEFORE the click: an allowlisted-out number has a dead button.
          smsBlockedReason: (() => {
            const to = d.phone ? normalizePhone(d.phone) : null;
            return to ? smsAllowlistBlocks(to) : null;
          })(),
        },
        d.leadId,
        sendable,
        verdictConfirm,
      ),
    );
  }
  // POST /prospect/:id/contact-email — set/replace the recipient on an existing tracked link
  // (ADR-0031) so the pipeline send has a target without recreating the prospect.
  const cemailMatch = /^\/prospect\/([0-9a-f-]{36})\/contact-email$/i.exec(path);
  if (method === "POST" && cemailMatch) {
    const form = await readBody(req);
    await setProspectContactEmail(cemailMatch[1], form.get("email") ?? "");
    await logProspectActivity(cemailMatch[1]!, "ls-outreach", "prospect.contact_email", operatorActor(await currentOperator(req)));
    return redirect(res, `/prospect/${cemailMatch[1]}/draft`);
  }
  // POST /prospect/:id/send-sms — STANDALONE SMS, kept for backcompat/CLI parity;
  // the UI no longer offers it (ADR-0083: the MMS+SMS pair replaced it).
  const smsMatch = /^\/prospect\/([0-9a-f-]{36})\/send-sms$/i.exec(path);
  if (method === "POST" && smsMatch) {
    const r = await sendOutreachSms(smsMatch[1]);
    if (r.ok) await logProspectActivity(smsMatch[1]!, "ls-outreach", "prospect.send_sms", operatorActor(await currentOperator(req)));
    const msg = `${r.ok ? "ok" : "hiba"}:${r.ok ? r.message : `Nem küldhető — ${r.message}`}`;
    return redirect(res, `/prospect/${smsMatch[1]}/draft?kuldes=${encodeURIComponent(msg)}`);
  }
  // POST /prospect/:id/send-all — owner request (2026-08-30): ONE click starts BOTH
  // channels. The e-mail goes synchronously (fast), then the MMS+SMS pair starts as
  // a background job. The channels stay independent: one failing does not stop the
  // other, and the notice reports each outcome separately.
  const allMatch = /^\/prospect\/([0-9a-f-]{36})\/send-all$/i.exec(path);
  if (method === "POST" && allMatch) {
    if (await heldForVerdictConfirm(res, allMatch[1]!, await readBody(req), "send-all")) return;
    const mail = await sendOutreachMail(allMatch[1]);
    const mailMsg =
      mail.outcome.kind === "sent"
        ? `kiküldve (${mail.outcome.provider})`
        : mail.outcome.kind === "flagged"
          ? `Jogszerűségi kapu FLAG: ${mail.outcome.reasons.join(" · ")}`
          : mail.outcome.kind === "skipped"
            ? mail.outcome.reason
            : "dry-run";
    const pair = await startOutreachPair(allMatch[1]);
    const ok = mail.outcome.kind === "sent" && pair.ok;
    if (mail.outcome.kind === "sent" || pair.ok)
      await logProspectActivity(allMatch[1]!, "ls-outreach", "prospect.send_all", operatorActor(await currentOperator(req)));
    const msg = `${ok ? "ok" : "hiba"}:E-mail: ${mailMsg} · Mobil-páros: ${pair.message}`;
    return redirect(res, `/prospect/${allMatch[1]}/draft?kuldes=${encodeURIComponent(msg)}`);
  }
  // POST /prospect/:id/send-pair — start the ADR-0083 MMS+SMS pair as a background
  // job (~60–90 s real send); the draft page's timeline follows it.
  const pairMatch = /^\/prospect\/([0-9a-f-]{36})\/send-pair$/i.exec(path);
  if (method === "POST" && pairMatch) {
    if (await heldForVerdictConfirm(res, pairMatch[1]!, await readBody(req), "send-pair")) return;
    const r = await startOutreachPair(pairMatch[1]);
    if (r.ok) await logProspectActivity(pairMatch[1]!, "ls-outreach", "prospect.send_pair", operatorActor(await currentOperator(req)));
    const msg = `${r.ok ? "ok" : "hiba"}:${r.ok ? r.message : `Nem küldhető — ${r.message}`}`;
    return redirect(res, `/prospect/${pairMatch[1]}/draft?kuldes=${encodeURIComponent(msg)}`);
  }
  // POST /prospect/:id/send-pair-sms — retry the SMS half of a BROKEN pair (the MMS
  // is out, the companion text failed). The pair's claim stays either way.
  const pairSmsMatch = /^\/prospect\/([0-9a-f-]{36})\/send-pair-sms$/i.exec(path);
  if (method === "POST" && pairSmsMatch) {
    const r = await sendPairSmsHalf(pairSmsMatch[1]);
    if (r.ok) await logProspectActivity(pairSmsMatch[1]!, "ls-outreach", "prospect.send_pair_sms", operatorActor(await currentOperator(req)));
    const msg = `${r.ok ? "ok" : "hiba"}:${r.ok ? r.message : `Nem küldhető — ${r.message}`}`;
    return redirect(res, `/prospect/${pairSmsMatch[1]}/draft?kuldes=${encodeURIComponent(msg)}`);
  }
  // GET /prospect/:id/mms-preview.jpg — the EXACT image the MMS would carry (hero
  // shot → ≤290 KB JPEG). The timeline shows it so the operator judges the real
  // artifact, not a description of it.
  //
  // ⛔ CACHE ONLY — never renders (Elek FK-004 H1, 2026-09-13). This route used to
  // launch a 2×30 s Chromium render inside an <img> request, so on the failing path
  // it answered 404 into a broken-image icon while the page kept the live "Páros
  // indítása" button: the operator would fire a real SIM having never seen the
  // picture. The draft page now asks heroShotState() FIRST and only emits the <img>
  // when the file exists, so a 404 here means the page was stale, not that the
  // surface is lying.
  const mmsPrevMatch = /^\/prospect\/([0-9a-f-]{36})\/mms-preview\.jpg$/i.exec(path);
  if (method === "GET" && mmsPrevMatch) {
    const state = await prospectHeroState(mmsPrevMatch[1]);
    if (state.kind !== "ready") {
      return send(res, 404, "nincs MMS-kép (a lap állapota elavult)", "text/plain; charset=utf-8");
    }
    try {
      const buf = await readFile(await ensureMmsJpeg(state.path));
      res.writeHead(200, { "Content-Type": "image/jpeg", "Content-Length": buf.length });
      res.end(buf);
    } catch (e) {
      // The JPEG conversion is the LAST step before a real send — a failure here
      // must be loud, not a broken thumbnail.
      console.error(`[mms-preview] ${mmsPrevMatch[1]}: ${(e as Error).message}`);
      send(res, 500, "az MMS-kép átalakítása hibázott", "text/plain; charset=utf-8");
    }
    return;
  }
  // GET /prospect/:id/mms-preview-state — the image's state as JSON, so the draft
  // page can follow a running render without a full reload (a periodic reload would
  // also wipe the post-send notice from the query string).
  const mmsStateMatch = /^\/prospect\/([0-9a-f-]{36})\/mms-preview-state$/i.exec(path);
  if (method === "GET" && mmsStateMatch) {
    const state = await prospectHeroState(mmsStateMatch[1]);
    res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ kind: state.kind }));
    return;
  }
  // POST /prospect/:id/mms-preview — operator asks for a (re)try after a failure.
  // Explicit, because a failed render is expensive (~40 s of Chromium) and must not
  // repeat on every page view.
  const mmsRetryMatch = /^\/prospect\/([0-9a-f-]{36})\/mms-preview$/i.exec(path);
  if (method === "POST" && mmsRetryMatch) {
    const artifactId = await prospectArtifactId(mmsRetryMatch[1]);
    if (artifactId) startHeroShot(artifactId);
    return redirect(res, `/prospect/${mmsRetryMatch[1]}/draft`);
  }
  // GET /prospect/:id/activity — what the lead actually DID on the /p page
  // (sessions + event timeline + derived intent signals).
  const actMatch = /^\/prospect\/([0-9a-f-]{36})\/activity$/i.exec(path);
  if (method === "GET" && actMatch) {
    const a = await getProspectActivity(actMatch[1]);
    if (!a) return send(res, 404, layout("404", "<p>Nincs ilyen prospect.</p>"));
    return send(res, 200, prospectActivityPage(a));
  }
  // GET /prospect/:id/megkereso — the very link the cold letter carries, marked as the owner's own
  // view (owner 2026-11-30: „amit e-mailben küldünk … ami a számlálóba nem számít bele”).
  const ownLinkMatch = /^\/prospect\/([0-9a-f-]{36})\/megkereso$/i.exec(path);
  if (method === "GET" && ownLinkMatch) {
    const d0 = await buildDraftForProspect(ownLinkMatch[1]);
    if (!d0) return send(res, 404, layout("404", "<p>Nincs ilyen prospect.</p>"));
    return redirect(res, ownViewHref(d0.draft.link));
  }
  // GET /prospect/:id/email-preview — the EXACT HTML mail the pipeline would
  // send (operator preview; renders in FLAG state too — viewing is not sending).
  const mailPrevMatch = /^\/prospect\/([0-9a-f-]{36})\/email-preview$/i.exec(path);
  if (method === "GET" && mailPrevMatch) {
    // The letter the SEND builds (owner letter, lead's language) — never the old draft (owner 12-04, buildOutgoingPreview).
    const p = await db
      .selectFrom("prospect")
      .select(["mock_artifact_id"])
      .where("id", "=", mailPrevMatch[1])
      .executeTakeFirst();
    if (!p) return send(res, 404, layout("404", "<p>Nincs ilyen prospect.</p>"));
    const shot = p.mock_artifact_id ? await ensureHeroShot(p.mock_artifact_id) : null;
    const built = await buildOutgoingPreview(mailPrevMatch[1], { heroShotPath: shot });
    if ("reason" in built) {
      return send(res, 200, layout("Levél", `<p>Ez a levél most nem menne ki: ${escHtml(built.reason)}</p>`)); // i18n-exempt: operátori előnézet, mint a 404-e
    }
    const { msg, variant } = built;
    // The CID-inline hero is substituted with the servable /hero.png URL for the preview.
    // The E4 logo is inlined as a data: URI (the preview is a browser page, not Gmail).
    const logo = msg.attachments?.find((a) => a.cid === LOGO_CID);
    const logoSrc = logo?.path
      ? `data:image/png;base64,${(await readFile(logo.path)).toString("base64")}`
      : "";
    // Own-view marker: a click in the preview is the operator, not the lead.
    const html = markOwnViewLinks(msg.html ?? msg.text)
      .replaceAll(`cid:${HERO_CID}`, `/prospect/${mailPrevMatch[1]}/hero.png`)
      .replaceAll(`cid:${LOGO_CID}`, logoSrc)
      // The variant that goes out to THIS lead (owner 12-04: the tab shows what is sent, named) — operator chrome.
      .replace(/<body([^>]*)>/i, (m) => `${m}<div style="font:600 14px/1.4 system-ui,sans-serif;padding:10px 14px">Változat: ${escHtml(variant)}</div>`); // i18n-exempt: operátori előnézet-fejléc
    return send(res, 200, html);
  }
  // GET /prospect/:id/hero.png — the cached hero shot for the e-mail preview.
  const heroMatch = /^\/prospect\/([0-9a-f-]{36})\/hero\.png$/i.exec(path);
  if (method === "GET" && heroMatch) {
    const p = await db
      .selectFrom("prospect")
      .select("mock_artifact_id")
      .where("id", "=", heroMatch[1])
      .executeTakeFirst();
    const shot = p?.mock_artifact_id ? await ensureHeroShot(p.mock_artifact_id) : null;
    if (!shot) return send(res, 404, "nincs hero-shot", "text/plain; charset=utf-8");
    res.writeHead(200, { "content-type": "image/png" });
    res.end(await readFile(shot));
    return;
  }
  // POST /prospect/:id/send — pipeline send (B szelet): §C gate re-runs inside
  // sendOutreachMail; Post/Redirect/Get with the outcome in the query string.
  const sendMatch = /^\/prospect\/([0-9a-f-]{36})\/send$/i.exec(path);
  if (method === "POST" && sendMatch) {
    if (await heldForVerdictConfirm(res, sendMatch[1]!, await readBody(req), "send")) return;
    const r = await sendOutreachMail(sendMatch[1]);
    if (r.outcome.kind === "sent")
      await logProspectActivity(sendMatch[1]!, "ls-outreach", "prospect.send_mail", operatorActor(await currentOperator(req)));
    const msg =
      r.outcome.kind === "sent"
        ? `ok:Kiküldve (${r.outcome.provider}) — ${r.to}; státusz: sent`
        : r.outcome.kind === "flagged"
          ? `hiba:Jogszerűségi kapu FLAG — nem küldhető: ${r.outcome.reasons.join(" · ")}`
          : `hiba:Nem küldhető — ${r.outcome.kind === "skipped" ? r.outcome.reason : "dry-run"}`;
    return redirect(res, `/prospect/${sendMatch[1]}/draft?kuldes=${encodeURIComponent(msg)}`);
  }
  // POST /lead/:id/convert — approved mock → provisioned private preview.
  // POST /lead/:id/timezone — the operator sets the converted accommodation's time zone
  // (ADR-0290). Only a real IANA name is stored.
  const tzMatch = /^\/lead\/([0-9a-f-]{36})\/timezone$/i.exec(path);
  if (method === "POST" && tzMatch) {
    const id = tzMatch[1]!;
    const form = await readBody(req);
    const tz = form.get("time_zone") ?? "";
    const tenant = await db.selectFrom("tenant").select("id").where("lead_id", "=", id).executeTakeFirst();
    if (!tenant || !isValidTimeZone(tz)) {
      const msg = !tenant ? "Ehhez a leadhez nincs ügyfél-fiók." : "Nem mentettem: válassz egy időzónát a listából.";
      return redirect(res, `/lead/${id}?flash=${encodeURIComponent(msg)}&flashKind=bad#ls-mocks`);
    }
    await setTenantTimeZone(tenant.id, tz);
    // The published page is a snapshot whose "today" (dated prices, programs) follows the
    // zone — re-render it, as the owner's own save does.
    await rerenderTenantSnapshot(tenant.id);
    await logLeadActivity({ leadId: id, tab: "ls-mocks", action: "tenant.timezone", actor: operatorActor(await currentOperator(req)) });
    return redirect(res, `/lead/${id}?flash=${encodeURIComponent(`Időzóna mentve: ${tz}.`)}#ls-mocks`);
  }
  const convMatch = /^\/lead\/([0-9a-f-]{36})\/convert$/i.exec(path);
  if (method === "POST" && convMatch) {
    const id = convMatch[1];
    const form = await readBody(req);
    const artifactId = form.get("artifactId");
    if (artifactId) {
      // Modules are the OWNER's configurator choice (order intent), not an operator
      // pick; ALL-IN when they haven't configured yet. Single source of truth.
      const orders = await getOrderIntents(id);
      await convertLead(id, artifactId, modulesForConversion(orders, await getDisabledModules()));
      await logLeadActivity({ leadId: id!, tab: "ls-mocks", action: "lead.convert", actor: operatorActor(await currentOperator(req)), subjectId: artifactId });
    }
    // A konvertáló gomb az artefaktum-kártyán van („Mock és generálás" fül) — oda vissza.
    return redirect(res, `/lead/${id}#ls-mocks`);
  }
  // POST /payment/:id/invoice-retry — re-issue a failed invoice now (ADR-0283). The
  // operator clicked, the operator reads the answer on the lead page. The exhaustion mail
  // aside (service.ts recordFailure), this path does not mail the house.
  const invRetryMatch = /^\/payment\/([0-9a-f-]{36})\/invoice-retry$/i.exec(path);
  if (method === "POST" && invRetryMatch) {
    const paymentId = invRetryMatch[1]!;
    const r = await retryInvoice(paymentId, "console");
    const leadId = await leadIdOfPayment(paymentId);
    if (!leadId) return redirect(res, "/");
    const ok = r.status === "issued" || r.status === "already-issued";
    if (r.status === "issued")
      await logLeadActivity({ leadId, tab: "ls-orders", action: "order.invoice_retry", actor: operatorActor(await currentOperator(req)) });
    const msg =
      r.status === "failed"
        ? `A számla most sem készült el (${r.attempts}. kísérlet): ${r.error}`
        : r.status === "not-paid"
          ? `Nem kifizetett fizetés (${r.paymentStatus}) — számla nem adható ki.`
          : "Nincs ilyen fizetés.";
    const flash = ok ? "" : `?flash=${encodeURIComponent(msg)}&flashKind=bad`;
    // Success: back to the tab — the row itself now reads „· számla: <szám>”, the button
    // is gone. Anything else: WITHOUT the anchor, like the hero swap — the .con-flash bar
    // renders above the tabs and #ls-orders would scroll it out of view.
    return redirect(res, `/lead/${leadId}${flash}${flash ? "" : "#ls-orders"}`);
  }
  // POST /lead/:id/request-payment — issue a pay-link for THE order intent whose
  // row the button sits on (K-1, Elek 2026-10-01): the route used to pick the
  // lead's NEWEST submitted order, so the button next to an old, cancelled attempt
  // asked about the already-paid one (and requestPayment refused it). The order
  // must belong to this lead; no orderId (an old cached form) → the newest, as before.
  const reqPayMatch = /^\/lead\/([0-9a-f-]{36})\/request-payment$/i.exec(path);
  if (method === "POST" && reqPayMatch) {
    const id = reqPayMatch[1];
    const wanted = ((await readBody(req)).get("orderId") ?? "").trim();
    let q = db
      .selectFrom("order_intent")
      .innerJoin("prospect", "prospect.id", "order_intent.prospect_id")
      .select("order_intent.id as id")
      .where("prospect.lead_id", "=", id)
      .where("order_intent.status", "=", "submitted");
    if (/^[0-9a-f-]{36}$/i.test(wanted)) q = q.where("order_intent.id", "=", wanted);
    const oi = await q.orderBy("order_intent.created_at", "desc").executeTakeFirst();
    if (oi) {
      // Owner's decision, 2026-09-25: the issued link goes to the buyer by mail —
      // before this it existed only in our DB until someone copied it out by hand.
      const pay = await requestPayment(oi.id);
      if (pay) await sendOrderPayLinkMail(oi.id, pay.paymentId);
      if (pay)
        await logLeadActivity({ leadId: id!, tab: "ls-orders", action: "order.request_payment", actor: operatorActor(await currentOperator(req)), subjectId: oi.id });
    }
    // A fizetés-kérő gomb a „Csomag és fizetés" fül rendelés-panelján ül — oda vissza.
    return redirect(res, `/lead/${id}#ls-orders`);
  }
  // GET /pay/done — Barion sends the buyer's browser back here (RedirectUrl)
  // with ?paymentId=<gateway ref>. The redirect itself carries NO outcome, and
  // the server-to-server callback may not have landed yet (a local dev box is
  // unreachable for it entirely) — so resolve the state through the SAME
  // idempotent webhook path (Barion adapter → GetPaymentState), then show the
  // buyer the result screen.
  // GET /pay/go/:paymentId — the STABLE pay-link every letter carries (2026-09-26).
  // A raw gateway link dies after its payment window (Barion: 30 min); this one
  // decides at click time — paid → result page, live → on to it, dead → a fresh
  // payment for the same order (src/payment/payEntry.ts).
  //
  // ⛔ ADR-0291 (extended 2026-10-01): the GET only SHOWS. Mail-link scanners open
  // every link without a click; a dead link used to start a new payment and alert the
  // house on such a visit. The GET now offers a button (renew), the POST reissues.
  const payGoMatch = /^\/pay\/go\/([0-9a-f-]{36})$/i.exec(path);
  if ((method === "GET" || method === "POST") && payGoMatch) {
    await useBuyerLang({ id: payGoMatch[1]! });
    const d = await resolvePayEntry(payGoMatch[1]!, { reissue: method === "POST" });
    if (d.kind === "redirect") return redirect(res, d.url);
    if (d.kind === "renew") return send(res, 200, payLinkRenewPage(payGoMatch[1]!));
    if (d.kind === "unknown") {
      const vl = await visitorLang(req, url);
      if (vl) setConsoleLang(vl);
      return send(res, 404, payUnknownRefPage(payGoMatch[1]!, config.supportEmail || null));
    }
    // Already theirs: nothing to fix, nobody to alert — say so and show the way in.
    if (d.kind === "owned") return send(res, 200, payAlreadyOwnedPage(d.owned.siteUrl, d.owned.loginUrl));
    const oi = await db
      .selectFrom("order_intent")
      .innerJoin("prospect", "prospect.id", "order_intent.prospect_id")
      .innerJoin("lead", "lead.id", "prospect.lead_id")
      .select([
        "order_intent.price as price",
        "order_intent.currency as currency",
        "order_intent.billing_period as period",
        "order_intent.buyer_email as buyerEmail",
        "lead.name as leadName",
      ])
      .where("order_intent.id", "=", d.orderIntentId)
      .executeTakeFirst();
    // The buyer came to PAY and could not — the same incident as a stuck order.
    // Once per order per hour: every refresh of this page would otherwise mail
    // and text the house again (measured 2026-09-26: two clicks, two alerts).
    const last = payGoAlerted.get(d.orderIntentId) ?? 0;
    if (Date.now() - last > 60 * 60 * 1000) {
      payGoAlerted.set(d.orderIntentId, Date.now());
      await alertStuckOrder({
        orderIntentId: d.orderIntentId,
        leadName: oi?.leadName ?? null,
        amountHuf: oi?.price ?? null,
        currency: oi?.currency ?? null,
        billingPeriod: oi?.period === "annual" ? "annual" : "monthly",
        buyerEmail: oi?.buyerEmail ?? null,
        reason: "paylink_reissue_refused",
      });
    }
    return send(res, 200, payLinkUnavailablePage(config.supportEmail || null));
  }
  if (method === "GET" && path === "/pay/done") {
  // One place for the tenant-admin base: the console serves these pages, so a
  // relative /admin would point at OUR console, not the buyer's own admin.
  const adminBase = (): string => config.publicSiteUrl.replace(/\/+$/, "");

    const ref = url.searchParams.get("paymentId") ?? url.searchParams.get("PaymentId") ?? "";
    if (ref) await useBuyerLang({ gatewayRef: ref });
    // ⛔ Ez a lap a Barion RedirectUrl-je: ide a VEVŐ érkezik vissza, fizetés után.
    // A frissítés-kísérlet KÉNYELEM, nem feltétel — az állapotot a webhook úgyis
    // meghozza. Ha a gateway épp nem válaszol (mérve 2026-09-15: HTML-t adott JSON
    // helyett), attól a vevő NEM kaphat 500-at; a lap a DB saját állapotából
    // rendereli magát. ⚠️ Hangosan naplózzuk, hogy a kimaradás ne tűnjön el némán.
    // ⭐ A jelző a KÉPERNYŐNEK kell: a „feldolgozás alatt" lap magától azt sugallná,
    // hogy „mindjárt megjön", holott épp az a csatorna néma, amiből a válasz jönne.
    let gatewayRefreshFailed = false;
    if (ref) {
      try {
        await handleWebhook({ paymentId: ref }, {});
      } catch (err) {
        gatewayRefreshFailed = true;
        console.error(
          `[pay/done] a fizetés-állapot frissítése nem sikerült (${ref}) — a lap a TÁROLT állapotot mutatja:`,
          err,
        );
      }
    }
    const p = ref
      ? await db
          .selectFrom("payment")
          .select(["id", "status", "amount", "currency", "pay_url as payUrl"])
          .where("gateway_ref", "=", ref)
          .executeTakeFirst()
      : undefined;
    // ⛔ ISMERETLEN VAGY ELAVULT HIVATKOZÁS: a vevő ne egy csupasz 404-en kössön ki.
    // A lap megmondja, MI TÖRTÉNT (nem találjuk ezt a fizetést), és HOVA MEHET
    // tovább — de NEM állít semmit a fizetésről, mert nem tudunk róla semmit (§B.17).
    if (!p) {
      const vl = await visitorLang(req, url);
      if (vl) setConsoleLang(vl);
      return send(res, 404, payUnknownRefPage(ref, config.supportEmail || null));
    }
    // ADR-0251: a custom-domain order ends on the Webcím tab whatever happened — a
    // HOLD is not a purchase, so neither the welcome page nor a receipt applies; the
    // tab shows where the registration is and what happened to the money.
    {
      const dom = await db
        .selectFrom("payment")
        .innerJoin("order_intent", "order_intent.id", "payment.order_intent_id")
        .select(["order_intent.kind as kind", "order_intent.domain_name as domain", "payment.reservation as reservation"])
        .where("payment.gateway_ref", "=", ref)
        .executeTakeFirst();
      if (dom?.kind === "domain_upgrade" && dom.reservation && p.status !== "pending") {
        const q =
          p.status === "failed" || p.status === "cancelled"
            ? `&d=${encodeURIComponent(dom.domain ?? "")}&payerror=1`
            : "";
        res.writeHead(302, { location: `${adminBase()}/admin?tab=webcim${q}` });
        res.end();
        return;
      }
    }
    if (p.status === "pending") return send(res, 200, payPendingPage(gatewayRefreshFailed));
    const paid = p.status === "paid";
    // B1-PAR: a second charge for a first purchase already paid in another tab —
    // never the welcome page (it would thank them for a purchase this charge did
    // not make); say what happened and that a person settles it.
    if (paid && (await earlierPaidInitialPayment(p.id))) {
      return send(
        res,
        200,
        payDuplicatePage(publicPaymentRef(p.id) ?? ref, `${config.publicSiteUrl.replace(/\/+$/, "")}/login`, config.supportEmail || null),
      );
    }
    // ⛔ A MULTILANG purchase is NOT an activation (measured defect, 2026-08-28):
    // the buyer already HAS a live site and login, so the generic "your site is
    // live, here are your credentials" page was both wrong and confusing. What
    // they need to know is: the charge went through, the translation is running,
    // and where the language versions will appear.
    const kindRow = await db
      .selectFrom("payment")
      .innerJoin("order_intent", "order_intent.id", "payment.order_intent_id")
      // The lead's name travels with it: the failure screen must say WHAT the
      // charge was for (contract pay-gateway-exit ②). LEFT joins — a payment whose
      // prospect/lead row is gone must still render; a missing name narrows the
      // item line, it never blanks the page.
      .leftJoin("prospect", "prospect.id", "order_intent.prospect_id")
      .leftJoin("lead", "lead.id", "prospect.lead_id")
      .select([
        "order_intent.kind as kind", "order_intent.tenant_id as tenantId",
        "lead.name as leadName",
      ])
      .where("payment.gateway_ref", "=", ref)
      .executeTakeFirst();
    if (paid && kindRow?.kind === "multilang" && kindRow.tenantId) {
      return send(res, 200, await multilangPayResultPage(kindRow.tenantId, p.amount));
    }
    // ADR-0226: a CARD-UPDATE round ends in the Pénztárca, whatever happened —
    // nothing was bought, so neither the welcome page nor a receipt applies. The
    // tab's own banner says "the card is now X" / "the bank refused, nothing changed".
    if (kindRow?.kind === "card_update" && kindRow.tenantId) {
      res.writeHead(302, { location: `${adminBase()}/admin?tab=penztarca&card=${paid ? "ok" : "fail"}` });
      res.end();
      return;
    }
    // ADR-0113: an UPSELL buyer is a logged-in tenant who came from the Modulok
    // tab — send them straight back there; the tab's banner reports what the
    // payment just switched on. The generic "your site is live / credentials"
    // page would be wrong for them (same class of defect as multilang above).
    if (paid && kindRow?.kind === "upsell" && kindRow.tenantId) {
      const oi = await db
        .selectFrom("order_intent")
        .innerJoin("payment", "payment.order_intent_id", "order_intent.id")
        .select(["order_intent.modules as modules"])
        .where("payment.gateway_ref", "=", ref)
        .executeTakeFirst();
      const mods = Array.isArray(oi?.modules) ? (oi.modules as string[]).join(",") : "";
      const base = config.publicSiteUrl.replace(/\/+$/, "");
      res.writeHead(302, {
        location:
          `${base}/admin?tab=modulok&applied=1` +
          `${mods ? `&mcharged=${encodeURIComponent(mods)}` : ""}&mamount=${p.amount}`,
      });
      res.end();
      return;
    }
    const summary = paid ? await getActivationSummary(ref) : null;
    // ④ THE PREVIEW, resolved server-side but WITHOUT blocking: a cached shot of
    // the live site if one exists, else the site's cover photo, else nothing (the
    // markup's brand gradient carries the box). Both probes are cheap — a stat()
    // and one DB read — and neither renders a browser on the request path.
    //
    // ⛔ The shot is NOT started here on a cache miss in the hope it lands: the
    // buyer is looking at the page NOW. It is pre-built at activation; a miss
    // means this buyer sees the photo, which is the contract's level ②.
    // ⛔ summary.tenantId FIRST: `order_intent.tenant_id` is NULL on a first
    // purchase (the tenant is born during activation, found through the lead), so
    // keying the preview off the order would blank it for exactly the new
    // customers this page was redesigned for. Measured on payment 28831f1c…
    const previewTenantId = summary?.tenantId ?? kindRow?.tenantId ?? null;
    const preview =
      paid && previewTenantId
        ? {
            // ADR-0498 (owner 2026-11-28 „ez így nem bizalomgerjesztő”): right after paying the live
            // shot is not built yet, and a lead without own photos has no cover — the buyer saw an
            // empty gradient. The bought plan's own hero shot (cached when the letter went out) stands in.
            shotUrl: (await payPreviewImage(previewTenantId, ref))
              ? `/pay/preview?paymentId=${encodeURIComponent(ref)}`
              : null,
            photoUrl: (await tenantCoverPhoto(previewTenantId).catch(() => null))?.url ?? null,
          }
        : null;
    // "Activated" for the buyer = credentials/site exist (webhook may have run
    // earlier, so handleWebhook's own flag can be a stale false here).
    const activated = Boolean(summary?.siteUrl ?? summary?.username);
    // Elek T-3 (B): the password can be set right here, right after paying.
    const passwordSetUrl =
      // ⛔ Not for a continued trial (Elek 4): the account is the one they already use.
      paid && activated && summary?.username && !summary.accountExisted
        ? await payDonePasswordUrl(ref, summary.username).catch((e) => {
            console.error(`[pay/done] jelszó-link kiadása sikertelen (${ref}):`, e);
            return null;
          })
        : null;
    // The tenant login lives on the PUBLIC server; this page is served by the
    // console, so the URL must be absolute or the buyer lands on OUR sign-in.
    return send(
      res,
      200,
      payResultPage(paid, activated, {
        ...summary,
        amount: p.amount,
        // A Barion `purchase` eseménynek kötelező mezője (ADR-0186) — a FIZETÉS
        // sorából, nem alapértelmezésből: ami kiment, annak a pénzneme számít.
        currency: p.currency,
        loginUrl: `${config.publicSiteUrl.replace(/\/+$/, "")}/login`,
        // A failure screen with no way forward is a dead end (Elek FK-005b H3):
        // the buyer gets the SAME pay-link back and a reference they can quote.
        // ⛔ OUR reference, not the gateway's: `mock_837a03b6-…` told the paying
        // customer they were in a test (FK-006b HIBA-3, payment/publicRef.ts).
        ref: publicPaymentRef(p.id),
        retryUrl: p.payUrl ?? null,
        // Elek F-2: the buyer's own back-out has its own screen, not the decline's.
        outcome: p.status === "cancelled" ? "cancelled" : null,
        passwordSetUrl,
        // ⛔ The buyer-facing "write to us" address comes from the CONFIG — the
        // same source the tenant admin prints. Hardcoded on the page it was
        // `info@citoviso.com`, a literal that existed nowhere in the setup, so a
        // buyer whose card had just been declined was sent to an address we do
        // not send from.
        //
        // ⭐ 2026-09-15, owner decision: that source is now `config.supportEmail`
        // (SUPPORT_EMAIL, default `info@citoviso.com`) — a SUPPORT role of its
        // own. It used to be `outreachSender.email`, i.e. the legally mandated
        // COLD-OUTREACH SENDER identity (§C.2, ADR-0130), which on this config is
        // a personal address: a customer who had already paid was told to write
        // to a person, while this very page printed `info@` two lines below.
        // ⛔ The empty-case behaviour above stays: no address ⇒ the offer is
        // dropped, never replaced by a plausible-looking one (§B.17).
        supportEmail: config.supportEmail || null,
        productName: kindRow?.leadName ?? null,
        // The headline and the preview overlay name the business (contract ④/⑥).
        businessName: summary?.businessName ?? kindRow?.leadName ?? null,
        preview,
        // ⛔ Only when a tenant actually exists. A first-time buyer has no admin
        // yet, and a link to one would be a promise we cannot keep (§B.17).
        adminUrl: kindRow?.tenantId ? `${adminBase()}/admin` : null,
      }),
    );
  }
  // GET /pay/preview?paymentId=… — the confirmation page's site screenshot.
  //
  // ⛔ NO operator session here: the viewer is the BUYER, who has no console
  // account. The gateway reference IS the capability — the same opaque id that
  // already unlocks the confirmation page itself, so this exposes nothing that
  // page does not. Only PAID payments, and only the shot of THEIR OWN tenant.
  if (method === "GET" && path === "/pay/preview") {
    const ref = url.searchParams.get("paymentId") ?? url.searchParams.get("PaymentId") ?? "";
    if (!ref) return send(res, 404, "not found");
    const row = await db
      .selectFrom("payment")
      .select(["status"])
      .where("gateway_ref", "=", ref)
      .executeTakeFirst();
    if (!row || row.status !== "paid") return send(res, 404, "not found");
    // The SAME tenant resolution the page uses (lead → tenant), not the order's
    // column — see the note at /pay/done above.
    const tenantId = (await getActivationSummary(ref))?.tenantId ?? null;
    if (!tenantId) return send(res, 404, "not found");
    const img = await payPreviewImage(tenantId, ref);
    if (!img) return send(res, 404, "not found");
    const png = await readFile(img.path);
    res.writeHead(200, {
      "content-type": img.type,
      "content-length": String(png.byteLength),
      // Private: it is one buyer's page, and the file name already carries the
      // snapshot mtime, so a re-render produces a different URL anyway.
      "cache-control": "private, max-age=600",
    });
    res.end(png);
    return;
  }
  // GET /pay/mock/:ref — the MOCK hosted pay page (Fizetek / Elutasítom).
  const mockPayMatch = /^\/pay\/mock\/(mock_[0-9a-f-]+)$/i.exec(path);
  // Elek IT G1 (2026-10-11): the mock pay page and its "mark paid" buttons exist only where
  // no real money can be involved (mock gateway, or Barion's TEST environment — the dev box).
  // Against live Barion they were live too — harmless only as long as no `mock_` payment row
  // existed; now they are simply not there (404).
  if (/^\/pay\/mock\//i.test(path) && !mockPayRoutesEnabled()) {
    return send(res, 404, layout("404", `<p>${T(consoleLang(), "Nincs ilyen fizetés.")}</p>`));
  }
  if (method === "GET" && mockPayMatch) {
    await useBuyerLang({ gatewayRef: mockPayMatch[1]! });
    // ⭐ The lead's name comes along: the pay screen must say WHAT is being paid
    // for (approved contract: assets/design-refs/console/pay-gateway-exit/ ②).
    // Measured 2026-09-15: none of the four gateway states named the product —
    // only an amount stood on the screen where the card gets charged.
    // LEFT joins on purpose: a payment whose prospect/lead row is gone must still
    // render its page. A missing name narrows the item line; it never blanks it.
    const p = await db
      .selectFrom("payment")
      .innerJoin("order_intent", "order_intent.id", "payment.order_intent_id")
      .leftJoin("prospect", "prospect.id", "order_intent.prospect_id")
      .leftJoin("lead", "lead.id", "prospect.lead_id")
      .select([
        "payment.amount as amount", "payment.period as period", "payment.status as status", "payment.currency as currency",
        "payment.initiates_recurrence as initiatesRecurrence",
        "order_intent.kind as kind", "order_intent.modules as modules", "lead.name as leadName",
      ])
      .where("gateway_ref", "=", mockPayMatch[1])
      .executeTakeFirst();
    if (!p) return send(res, 404, layout("404", "<p>Nincs ilyen fizetés.</p>"));
    // A one-time purchase must not read "/ hó" on the pay screen (Elek FK-005b H3):
    // the period column carries the subscription cycle even on one-off orders.
    // ⛔ An UPSELL is one-time too: the tenant pays the pro-rata difference ONCE, the
    // renewal then bills it with the subscription. Missing from this list, it read
    // "Citoviso honlap — éves előfizetés · 1 627 Ft / év" (ADR-0192 ⑧.3, measured
    // 2026-09-23) — while Barion's own description says "időarányos első díj".
    const oneTime =
      p.kind === "multilang" || p.kind === "domain_settlement" || p.kind === "domain_upgrade" || p.kind === "upsell" ||
      p.kind === "card_update";
    // Contract ② (pay-gateway-exit): the screen names WHAT is paid — for an upsell that
    // is the modules, not "Citoviso honlap".
    const upsellModules =
      p.kind === "upsell" && Array.isArray(p.modules)
        ? (p.modules as unknown[]).map((id) => {
            const def = MODULE_CATALOG.find((m) => m.id === String(id));
            return def ? T(consoleLang(), def.publicLabel) : String(id);
          })
        : undefined;
    // ⛔ NO-STORE (Elek FK-005b H4, 2026-09-11): after a decline the buyer presses
    // BACK, and the browser served this page from its history cache — a pixel-
    // perfect copy of the pre-decline screen, status "pending" and both buttons
    // live. The page renders the truth; caching was hiding it.
    // ⛔ A KÖZÖS KIMENETEN megy ki, nem `res.end()`-del (2026-09-15): ez a lap
    // MEGKERÜLTE a `send()`-et, tehát a süti-sáv/Pixel beillesztése pont a
    // fizetés-lapról maradt volna ki — ugyanaz a hibaosztály, csak egy fájllal
    // arrébb. A no-store fejlécek a `send()` ötödik paraméterén mennek.
    return send(
      res,
      200,
      payMockPage(mockPayMatch[1], p.amount, oneTime ? "oneoff" : p.period, p.status, p.leadName, upsellModules, {
        // ADR-0226: a token-initiating payment lets the tester pick the test card,
        // so the Pénztárca's mask and the card swap run end to end locally.
        cardPick: p.initiatesRecurrence,
        verification: p.kind === "card_update",
        cards: MOCK_CARDS.map((c) => ({ id: c.id, label: `${c.card.brand} ····${c.card.last4}` })),
      }, p.currency),
      "text/html; charset=utf-8",
      { "cache-control": "no-store, no-cache, must-revalidate", pragma: "no-cache" },
    );
  }
  // POST /pay/mock/:ref/(paid|failed|cancelled) — the mock pay page's buttons drive
  // the same webhook path the real gateway will (constructs the webhook body).
  // `cancelled` = "Mégsem fizetek most", the buyer's own back-out — Barion's
  // "Canceled", which is NOT a decline (Elek F-2); `failed` = the bank refused.
  const mockPayDoMatch = /^\/pay\/mock\/(mock_[0-9a-f-]+)\/(paid|failed|cancelled)$/i.exec(path);
  if (method === "POST" && mockPayDoMatch) {
    // A mock_ ref is by definition the mock gateway's — apply it directly. Routing
    // it through the CONFIGURED gateway's parser dropped it on a Barion-configured
    // process, and the page still claimed success (Elek FK-005a, 2026-09-05).
    // ADR-0226: the picked test card rides on the form body — the same shape the
    // mock gateway's parseWebhook would give (card mask on a paid result).
    const body = await readBody(req);
    // Elek IT A2 (2026-10-11): a failed/cancelled payment is an END state. The "Újra
    // próbálom / Folytatom — Fizetek" button (and an old tab's "Fizetek") on an ended
    // payment is the buyer's RETRY — like at a real gateway, it gets a NEW payment for the
    // same order (the stable /pay/go link's POST, every gate re-applied), never this row
    // flipped to paid. The new payment's own page then takes the charge.
    if (mockPayDoMatch[2] === "paid") {
      const ended = await db
        .selectFrom("payment")
        .select(["id", "status"])
        .where("gateway_ref", "=", mockPayDoMatch[1])
        .executeTakeFirst();
      if (ended && (ended.status === "failed" || ended.status === "cancelled")) {
        const d = await resolvePayEntry(ended.id, { reissue: true });
        return redirect(res, d.kind === "redirect" ? d.url : `/pay/go/${ended.id}`);
      }
    }
    const pickedCard = mockCard(body.get("card") ?? "") ?? mockCard("visa4242");
    const r = await applyWebhookResult({
      gatewayRef: mockPayDoMatch[1],
      status:
        mockPayDoMatch[2] === "paid" ? "paid" : mockPayDoMatch[2] === "cancelled" ? "cancelled" : "failed",
      ...(mockPayDoMatch[2] === "paid" && pickedCard ? { card: pickedCard } : {}),
    });
    if (!r.ok) {
      return send(
        res,
        400,
        layout("Fizetési hiba", `<div class="panel" style="max-width:520px;margin:48px auto;text-align:center"><h2 class="q-bad">A fizetés feldolgozása nem sikerült</h2><p class="mut">Ismeretlen fizetés-hivatkozás — terhelés nem történt.</p></div>`, { chrome: false }),
      );
    }
    const paid = mockPayDoMatch[2] === "paid";
    // A replayed click on an ALREADY-SETTLED payment must not claim a fresh
    // charge — honest state, no promises about mails that will not be sent.
    if (paid && r.alreadySettled) {
      // A3 (Elek 10-11): not a dead end — the buyer's next steps (their site, the admin login),
      // the same two the owned-site bar offers (ownedSiteForLead: one source).
      const ownerLead = await db
        .selectFrom("payment")
        .innerJoin("order_intent", "order_intent.id", "payment.order_intent_id")
        .innerJoin("prospect", "prospect.id", "order_intent.prospect_id")
        .select("prospect.lead_id as leadId")
        .where("payment.gateway_ref", "=", mockPayDoMatch[1])
        .executeTakeFirst();
      const ownedNow = ownerLead ? await ownedSiteForLead(ownerLead.leadId) : null;
      const nextLinks =
        (ownedNow?.siteUrl
          ? `<a class="citui-btn citui-btn--ghost" href="${escHtml(ownedNow.siteUrl)}">A honlapom megnyitása</a> ` // i18n-exempt: mock fizetési oldal (dev-kapu), mint a lap többi szövege
          : "") +
        (ownedNow?.loginUrl
          ? `<a class="citui-btn citui-btn--primary" href="${escHtml(ownedNow.loginUrl)}">Belépés a kezelőfelületre</a>` // i18n-exempt: mock fizetési oldal (dev-kapu), mint a lap többi szövege
          : "");
      return send(
        res,
        200,
        layout("Fizetés már rendezve", `<div class="panel" style="max-width:520px;margin:48px auto;text-align:center"><h2 class="q-good">Ez a fizetés már rendezve van</h2><p class="mut">Új terhelés NEM történt — a korábbi sikeres fizetés érvényes. A visszaigazolást és a számlát az első fizetéskor küldtük el.</p>${nextLinks ? `<p data-paid-next style="margin-top:18px;display:flex;gap:10px;justify-content:center;flex-wrap:wrap">${nextLinks}</p>` : ""}</div>`, { chrome: false }),
      );
    }
    // ⛔ ONE outcome renderer, not two (measured defect, Elek FK-005b 2026-09-11):
    // this branch used to render payResultPage() directly, so a MULTILANG buyer —
    // an existing customer with a live site and a login — was greeted by the
    // NEW-CUSTOMER welcome page ("belépési adatok", "Belépek és szerkesztem") and
    // read not one word about the module they had just bought. /pay/done already
    // dispatches by order kind, and it is the path the real gateway takes, so the
    // mock hands over to it instead of keeping a divergent copy. 303 also stops a
    // browser "back" from re-posting the charge.
    return redirect(res, `/pay/done?paymentId=${encodeURIComponent(mockPayDoMatch[1])}`);
  }
  // POST /pay/webhook/:gateway — JSON webhook endpoint (real gateway / tests).
  const webhookMatch = /^\/pay\/webhook\/([a-z]+)$/i.exec(path);
  if (method === "POST" && webhookMatch) {
    const params = await readWebhookParams(req, url);
    // ADR-0276: a refused (400) or crashed (500) callback used to be a status code only
    // the gateway saw. Now the house hears it too — fire-and-forget, deduped per
    // payment + status, so the gateway's retries do not flood the inbox.
    const ref = String(params.paymentId ?? params.PaymentId ?? params.gatewayRef ?? "");
    let r: Awaited<ReturnType<typeof handleWebhook>>;
    try {
      r = await handleWebhook(
        params,
        req.headers as Record<string, string | string[] | undefined>,
      );
    } catch (err) {
      alertWebhookOnce(webhookMatch[1], ref, 500, err instanceof Error ? err.message : String(err));
      throw err; // the outer handler still answers 500, as before
    }
    if (!r.ok) alertWebhookOnce(webhookMatch[1], ref, 400, r.reason ?? "ismeretlen ok");
    const { reason: _reason, ...body } = r;
    return send(res, r.ok ? 200 : 400, JSON.stringify(body), "application/json");
  }
  // GET /site/:token — the provisioned private preview (opaque token).
  const siteMatch = /^\/site\/([A-Za-z0-9_-]{16,})$/.exec(path);
  if (method === "GET" && siteMatch) {
    return serveSite(res, siteMatch[1]);
  }
  // GET /admin/:token — read-only tenant self-service view (same opaque token).
  const adminMatch = /^\/admin\/([A-Za-z0-9_-]{16,})$/.exec(path);
  if (method === "GET" && adminMatch) {
    const v = await getTenantAdminByToken(adminMatch[1]);
    return v
      ? send(res, 200, tenantAdminPage(v))
      : send(res, 404, layout("404", "<p>Nincs ilyen tenant.</p>"));
  }

  // HR végpróba (Elek IT): a stale or mistyped BUYER link (a /p/ token, a pay page) used to land on
  // the operator console's 404 — Hungarian, with the console navigation. The buyer gets a plain page
  // in their language; the operator's own 404 below is unchanged.
  if (BUYER_PATH.test(path)) {
    return send(res, 404, await buyerNotFound(req, url));
  }
  send(res, 404, layout("404", "<p>Nincs ilyen oldal.</p>"));
}

// Exported so scripts/ui-shot.mts can boot this server on an ephemeral port
// (CONSOLE_PORT=0) and read the assigned port back for screenshotting.
/** /pay/go refusal alerts, per order: last sent (ms). In-process on purpose — a
 *  restart may alert once more, which is the safe direction. */
const payGoAlerted = new Map<string, number>();

/** Webhook failure alerts, per payment + status: last sent (ms). In-process like
 *  payGoAlerted — Barion retries a failed callback many times, one mail per hour is enough. */
const webhookAlerted = new Map<string, number>();
const WEBHOOK_ALERT_EVERY_MS = 3_600_000;
/** The endpoint is public: random refs must not flood the inbox — at most this many
 *  webhook alerts per hour in total (the rest only reach the log). */
const WEBHOOK_ALERT_HOURLY_CAP = 10;
function alertWebhookOnce(gateway: string, paymentRef: string, status: number, reason: string): void {
  const now = Date.now();
  paymentRef = paymentRef.slice(0, 120); // attacker-controlled on a public endpoint
  const key = `${paymentRef}|${status}`;
  if (now - (webhookAlerted.get(key) ?? 0) < WEBHOOK_ALERT_EVERY_MS) return;
  for (const [k, t] of webhookAlerted) if (now - t >= WEBHOOK_ALERT_EVERY_MS) webhookAlerted.delete(k);
  if (webhookAlerted.size >= WEBHOOK_ALERT_HOURLY_CAP) {
    console.error(`[house-alert:webhook] ${status} ${paymentRef} (${reason}) — óránkénti riasztási plafon elérve, levél nem ment`);
    return;
  }
  webhookAlerted.set(key, now);
  void alertWebhookFailure({ gateway, paymentRef, status, reason });
}

/** 3/10: normalizeCustomDomain's reasons (Hungarian source) in the buyer's language — literal T()
 *  calls so the catalogue carries them; the example ending is the market's own. */
function domainReasonText(lang: string, reason: string, region: string | null): string {
  if (lang === "hu") return reason;
  const tld = (region ? offeredTlds(region)[0]?.tld : null) ?? ".com";
  switch (reason) {
    case "Adjon meg egy domain nevet":
      return T(lang, "Adjon meg egy domain nevet");
    case "Túl hosszú domain név":
      return T(lang, "Túl hosszú domain név");
    case "Végződés is kell, például: pelda.hu":
      return T(lang, "Végződés is kell, például: {pelda}", { pelda: `${T(lang, "pelda")}${tld}` });
    case "Hibás domain név (üres rész a pontok között)":
      return T(lang, "Hibás domain név (üres rész a pontok között)");
    case "Túl hosszú rész a domain névben":
      return T(lang, "Túl hosszú rész a domain névben");
    case "Csak angol betű, szám és kötőjel használható":
      return T(lang, "Csak angol betű, szám és kötőjel használható");
    case "Hibás végződés (például: .hu, .com)":
      return T(lang, "Hibás végződés (például: {tld})", { tld });
    case "Ez a Citoviso-s cím — azt nem kell átkötni":
      return T(lang, "Ez a Citoviso-s cím — azt nem kell átkötni");
    case "Csak a teljes domain köthető át (például: pelda.hu)":
      return T(lang, "Csak a teljes domain köthető át (például: {pelda})", { pelda: `${T(lang, "pelda")}${tld}` });
    default:
      return reason;
  }
}

/**
 * ORSZÁG-RÉTEG 3/6: a payment's pages are the BUYER's (the gateway sends them back here), so they
 * render in the buyer's language — the lead's mock / country (payment/service.ts
 * buyerLangOfPayment) — not the console operator's. Unknown payment → the request's language stays.
 */
async function useBuyerLang(key: { id?: string; gatewayRef?: string }): Promise<void> {
  const { buyerLangOfPayment } = await import("../payment/service.js");
  const lang = await buyerLangOfPayment(key);
  if (lang) setConsoleLang(await prepareRenderLang(lang));
}

export const server = http.createServer((req, res) => {
  // ADR-0067 ③: every request runs inside its OWN language context. It starts as
  // Hungarian, and currentOperator() fills in the operator's language the moment
  // the session is read — so no route can forget to pass it on, and two operators
  // with different languages cannot interfere.
  runWithConsoleLang(() =>
    handle(req, res).catch((err) => {
      console.error(err);
      // A route that already sent its head cannot get a 500 page; writing it would throw outside
      // any handler and take the console process down (2026-12-03: 4 restarts in 3 minutes).
      if (res.headersSent) {
        res.end();
        return;
      }
      send(res, 500, layout("500", `<p>Hiba: ${(err as Error).message}</p>`));
    }),
  );
});

// The report pages read the sent-prospect facts through a ≤ 60 s stale-while-revalidate cache
// (reportData.prospectFactsFor; owner 2026-11-29 „rákapcsolok a riportokra, megy a malmozás”).
cacheProspectFacts(HUB_CACHE_TTL_MS);
server.listen(PORT, () => {
  console.log(`Citoviso operátor-konzol → http://localhost:${PORT}`);
  // From now on a page only READS its heavy numbers; the refresher recomputes them (swrCache.ts, 2026-12-14).
  startSnapshotRefresher();
  // The approval list's snapshot is built once at boot (read only), so the first page after a
  // deploy does not wait the 4,5–6,4 s it takes (approvalQueue.ts, measured 2026-11-28).
  void cachedPendingApprovals().catch(() => undefined);
  // The lead list's worker thread loads its modules now, not on the first /leads (leadListPool.ts).
  warmLeadListWorker();
  void warmConsoleSnapshots();
});

/**
 * The heavy snapshots of the console's pages are computed now, ONE AFTER THE OTHER (read only), so the
 * first click after a deploy only reads (2026-12-14, measured in production: „Országok” ~20 s, a country
 * ~25 s, the behaviour lap ~30 s, the dashboard 5–8 s). The keys and computations are the pages' own
 * (the same swr() calls), so what is warmed is exactly what the pages read. A failure only logs.
 */
async function warmConsoleSnapshots(): Promise<void> {
  const step = async (name: string, f: () => Promise<unknown>): Promise<void> => {
    try {
      await f();
    } catch (err) {
      console.error(`[snapshot] előmelegítés ${name} hiba:`, err); // i18n-exempt: operátori napló
    }
  };
  await step("countries", async () => {
    const ov = await countryOverview("hu");
    for (const r of ov.rows) await outreachInfo(r.entry.iso);
  });
  await step("hub.funnel", () => swr("hub.funnel", HUB_CACHE_TTL_MS, getFunnelReport));
  await step("hub.openChannels", () => swr("hub.openChannels", HUB_CACHE_TTL_MS, () => import("./openChannels.js").then((m) => m.getOpenChannels())));
  await step("hub.outreachP", () => swr("hub.outreachP.0", HUB_CACHE_TTL_MS, () => outreachInPeriod(reportPeriod("0", null, null, new Date(), "0"))));
  await step("leadStock", () => getLeadStock(reportPeriod("0", null, null, new Date(), "0")));
  await step("behavior", async () => (await import("./behaviorMessagePage.js")).getBehaviorPage("all", null));
  await step("duplicates", () => swr("duplicates.candidates", DUP_CACHE_TTL_MS, () => findDuplicateCandidates(300)));
}

// ADR-0036 boot-time sync: a deploy+restart applies Bábel's committed packs (the deployed
// version) to every known language and reports what still falls back to Hungarian. It never
// translates (no API translation, ADR-0412). Fire-and-forget — boot must not block on it.
// Skipped under CIT_SHOT=1: a screenshot run must never write the DB.
if (process.env.CIT_SHOT !== "1") {
  void (async () => {
    const { ensureAllLanguagePacks, packCoverage } = await import("../i18n/packs.js");
    // I18N_BOOT_TOPUP=0 (dev): measure coverage only — no DB write at boot.
    if (!config.i18nBootTopup) console.log("[i18n] boot-fordítás KIKAPCSOLVA (I18N_BOOT_TOPUP=0) — csak mérés");
    const rows = config.i18nBootTopup
      ? await ensureAllLanguagePacks()
      : await packCoverage();
    for (const r of rows) {
      console.log(`[i18n] csomag ${r.lang}: ${r.total - r.missing}/${r.total}${r.ok ? "" : " ⛔ HIÁNYOS"}`);
    }
    if (!rows.length) console.log("[i18n] nincs nem-magyar nyelvterület — csomag-ellenőrzés kész");
  })().catch((e) => console.error(`[i18n] boot-ellenőrzés hiba: ${(e as Error).message}`));
}

/** The pricing form's inputs for one region — the stand-alone page and a country's „Árazás” tab. */
async function pricingArgs(
  region: string,
  notice: { ok: boolean; text: string } | null,
  embed: PricingEmbed | null = null,
): Promise<Parameters<typeof pricingPage>> {
  const liveRows = await db.selectFrom("module_entitlement").select(["module"]).where("active", "=", true).execute();
  const liveCounts = new Map<string, number>();
  for (const r of liveRows) liveCounts.set(r.module, (liveCounts.get(r.module) ?? 0) + 1);
  return [
    pricingSnapshot(region),
    pricingRegions(),
    notice,
    await getDisabledModules(),
    liveCounts,
    { cfg: await getEscalationConfig(), live: await liveEscalationOffers() },
    { cfg: await getFreeTrialConfig(), running: await runningFreeTrials() },
    { cfg: await getCouponConfig(), live: await liveTenantCoupons() },
    getPackageAssignment(),
    embed,
  ];
}


/**
 * The /pay/done preview picture (ADR-0498): the live site's cached shot when it is built, else the hero
 * shot of the plan this payment bought (cached when the cold letter went out). Never renders on request.
 */
async function payPreviewImage(tenantId: string, gatewayRef: string): Promise<{ path: string; type: string } | null> {
  const shot = await siteShotPath(tenantId);
  if (shot) return { path: shot, type: "image/png" };
  const oi = await db
    .selectFrom("payment")
    .innerJoin("order_intent", "order_intent.id", "payment.order_intent_id")
    .select(["order_intent.plan_artifact_id as planId"])
    .where("payment.gateway_ref", "=", gatewayRef)
    .executeTakeFirst();
  const planId = oi?.planId ?? (await db.selectFrom("site").select("source_artifact_id").where("tenant_id", "=", tenantId).executeTakeFirst())?.source_artifact_id ?? null;
  if (!planId) return null;
  const state = await heroShotState(planId).catch(() => null);
  if (!state || state.kind !== "ready") return null;
  try {
    return { path: await ensureCardJpeg(state.path), type: "image/jpeg" };
  } catch {
    return null;
  }
}
