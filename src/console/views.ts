// Operator console — server-rendered HTML (hand-rolled template literals, the
// same approach as the mock render.ts). No framework, no emoji icons (design
// doctrine). Every dynamic value goes through esc().

import type { LeadStock } from "./leadStock.js";
import { leadStockCard, stockChips, stockFilterLabel, stockPeriodPhrase, type StockPreset } from "./leadStockViews.js";
import type { OpenChannelsData } from "./openChannels.js";
import { openChannelsCard } from "./openChannelsViews.js";
import { recipientKey } from "../email/address.js";
import { leadEmails, outreachPrefill } from "../email/leadEmails.js";
import { domainStateText, type OwnerDomainView } from "../email/activationEmail.js";
import { APP_TZ } from "../text/zoneTime.js";
import { nowInLabel, zoneLabel, zonePickerHtml } from "../tenant/zonePicker.js";
import type {
  ArtifactView,
  ConversionView,
  LeadDetail,
  LeadListResult,
  LeadListRow,
  LeadQuery,
  OrderIntentView,
  PaymentView,
  ProspectView,
  TenantAdminView,
} from "./data.js";
import { normalizeCountry } from "./data.js";
import type { MessengerOutreachView } from "./data.js";
import type { MessengerStats } from "../mms/messenger.js";
import { EMPTY_ACTIVITY, type LeadActivityEntry, type LeadActivityView } from "./leadActivity.js";
import type { LeadColumnKey, LeadFilterDef } from "./leadFilters.js";
import { ownViewHref } from "./prospectPath.js";
import {
  cellMarkMeanings,
  columnLabel,
  columnMeaning,
  decimalText,
  effectiveLeadSort,
  filterSummary,
  filterValue,
  isMatchBaseValue,
  LEAD_COLUMNS,
  LEAD_FILTERS,
  MOCK_FILTER_OPTIONS,
  MOCK_STATE_PRECEDENCE,
  mockOptionLabel,
  mockSentLabel,
  outreachSentTitle,
  mockStatusLabel,
  PLACES_PHOTO_CAP,
  summariseMocks,
  unknownRegionLabel,
} from "./leadFilters.js";
import { portalPhotoCount, profilesAwaitingApproval } from "../scraper/portalPhotos.js";
import type { ContactCandidate, PortalListing, QualifiedLead } from "../scraper/types.js";
import { formatMinor, formatMoney, minorToMajor } from "../text/money.js";
import { regionOfTenant } from "../payment/orderRegion.js";
import {
  BOOKING_SILENT_HOURS,
  CLIENT_FILTERS,
  retentionDay,
  trialNoLogin,
  type BookingStatus,
  type ClientFilter,
  type ClientKind,
  type LeadClientView,
} from "./leadClient.js";
import { escalationDay, type EscalationStep } from "../trial/escalation.js";
import { loginReminderDay, type LoginReminderStep } from "../trial/loginReminders.js";
import { noticeSendDay } from "../trial/expiry.js";
import { isMealPlanId, mealPlanLabel } from "../tenant/meals.js";
import { addIsoDays, budapestHhmm, budapestIsoDay } from "../text/budapestTime.js";
import { readFileSync } from "node:fs";
import path from "node:path";

/** Cache-busting asset version: stamped at module load, so every deploy+restart
 *  serves fresh CSS/JS through the CDN without needing a cache purge. */
// One value per console PROCESS, shared with its worker threads (leadListWorker.ts): a worker gets a
// copy of process.env when it starts, so a page it builds carries the same cache-buster as the rest.
const ASSET_V = (process.env.CIT_CONSOLE_ASSET_V ??= String(Date.now()));

/** HUF formatter (thin-space grouping) for the operator views. */
// ADR-0450: our money (orders, payments) is a minor-unit integer of ITS currency (ADR-0443);
// a call without a currency is the home region's (what every one of these lines printed).
function fmtHuf(n: number, currency?: string | null): string {
  return formatMinor(n, currency || getCurrency(HU_PRICING_REGION));
}

// Module catalog (05-MODULES.md) offered at conversion. Single-sourced in
// ../modules.js so the operator convert form and the prospect configurator
// never drift on module ids (they feed module_entitlement).
export { MODULE_CATALOG } from "../modules.js";
import { isPickableTemplate, TEMPLATES } from "../engine/templates.js";
import { walkSubjectLabel, WALK_MIN_STEPS, WALK_SUBJECTS, type WalkReadiness } from "../engine/templates/walkThrough.js";
import { copyNames, groupAmenities, normForCopyMatch } from "../generator/marketCheck.js";
import { patternSummary, type PatternInputs } from "../generator/patternBadge.js";
import {
  MODULE_CATALOG,
  modulesForConversion,
  sellableModuleIds,
} from "../modules.js";
import type { PricingSnapshot } from "../pricing.js";
import { seedAssignment, type Tier } from "../packages.js";
import {
  basePanel,
  domainPanel,
  finalPanel,
  modulesPanel,
  overviewBlock,
  packagesPanel,
  pricingHead,
  pricingPageData,
  regionTabs,
  regionGapNote,
  type PricingEmbed,
  saveBar,
  sectionNav,
  trialPackageField,
  newRegionForm,
} from "./pricingPage.js";
import { huArticle, huArticleLower } from "../hu.js";
import { pendingRaisesNote, priceChangeDialog } from "./priceChangeViews.js";
import { SITE_SHOT_VIEWPORT } from "../payment/shotSize.js";
import { MOCK_OUTREACH_WINDOW, SEND_WINDOW } from "../sms/sendWindow.js";
import {
  ESCALATION_CONFIG_DEFAULT,
  ESCALATION_FOLLOWUP_HOURS_MIN,
  ESCALATION_HOURS_MAX,
  ESCALATION_HOURS_MIN,
  ESCALATION_PERCENT_MAX,
  ESCALATION_THRESHOLD_MAX,
  ESCALATION_THRESHOLD_MIN,
  OUTREACH_PERCENT_MAX,
  OUTREACH_PERCENT_MIN,
  type EscalationConfig,
} from "../payment/offers.js";
import {
  COUPON_CONFIG_DEFAULT,
  COUPON_DAYS_MAX,
  COUPON_DAYS_MIN,
  COUPON_PERCENT_MAX,
  COUPON_PERCENT_MIN,
  type CouponConfig,
} from "../payment/couponConfig.js";
import {
  FREE_TRIAL_CONFIG_DEFAULT,
  FREE_TRIAL_DAYS_MAX,
  FREE_TRIAL_DAYS_MIN,
  type FreeTrialConfig,
} from "../trial/config.js";
import { formatDay } from "../text/day.js";
import { computeMonthly, currentPresets, getCurrency, getModulePrice, HU_PRICING_REGION } from "../pricing.js";
import { ic, icAdmin } from "../ui/icons.js";
import { lockup, markDataUri } from "../ui/brand.js";
import { activeTrail, findGroup, navCountsOf, navGroups, navLeaves, navTree, type NavCounts, type NavNode } from "./nav.js";
// ADR-0067 ③: the internal console is a HUMAN surface too — prepared for a
// non-Hungarian colleague. `lang` comes from the request context (i18nCtx).
import { T } from "../i18n/mail.js";
import type { RepliesBlock, ReplyChannel, ReplyOutreach, ReplySendView, ReplyView } from "../replies/store.js";
import { needsTranslation, sourceHash, translationOf, type TranslationPart } from "../replies/translation.js";
import { SMS_MAX_PARTS, smsParts } from "../replies/answerRules.js";
import { displayPhone } from "../tenant/contact.js";
import { copyEditPill, mockCopyEditBlock, mockCopyEditScript } from "./copyEditViews.js";
import { jsonForScript } from "../text/jsonForScript.js";
import { curatorForm, curatorPill, sourcePackPane } from "./curatorViews.js";
import { isNeverShownSubject } from "../generator/heroPick.js";
import type { GenStageKey } from "../generator/generateEngine.js";
import { proxiedPhotoUrl } from "./photoProxy.js";
import { config } from "../config.js";
import { countryDisplayName, langName, uiLangs, dateLocale } from "../i18n/lang.js";
import { packGapSync } from "../i18n/packs.js";
import { consoleAi, consoleLang, consoleNav } from "./i18nCtx.js";
import {
  capReachedMessage,
  mockCostEstimateUsd,
  spendLevel,
  type MockSpendToday,
} from "../ai/dailyCap.js";
import { PRIVACY_CUSTOMER_V1 } from "../legal.js";
import { checkOutreachLinkHost } from "../outreach/linkHost.js";
import { identityReason, type IdentityProblem } from "../outreach/outreachCheck.js";
import type { HeroShotState } from "../outreach/heroShot.js";
import type { MailSendability } from "../outreach/sendBatch.js";
import {
  REVIEW_FLAG_NOTE_MIN,
  REVIEW_REF_MAX,
  reviewOf,
  reviewStateOf,
  type BlockingVerdict,
} from "../outreach/mockVerdictGate.js";
import { kbCategoriesFor } from "../kb/kbCategories.js";
import { pixelQueueScript } from "../server/consent.js";

export function esc(s: unknown): string {
  const lang = consoleLang();
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Text → body of a single-quoted JS string literal for an inline handler. The
 * attribute itself still goes through esc(); the browser decodes the entities
 * before the JS is parsed, so only the JS-level metacharacters matter here.
 * Needed because translated labels may contain an apostrophe, which would
 * silently end the literal and kill the handler. "<", a bare CR and U+2028/2029
 * are escaped too, so the literal is also safe inside a raw <script> block
 * (no "</script", no "<!--", no line terminator ending the string).
 */
export function jsStr(s: string): string {
  return String(s)
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\\'")
    .replace(/\r?\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/</g, "\\x3c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

// ALL console styling comes from the central design core (ADR-0021 ①):
// citui.css (tokens + components) + citui-console.css (the internal-app layer,
// token-driven). NO inline stylesheet here — change the core, the console follows.

/** Brand block on the plain pages and the login card — the "B" lockup from the one
 *  source (src/ui/brand.ts, ADR-0236); both sit on a theme-following panel. */
const BRAND = lockup({ on: "themed", href: "/", cls: "con-brand" });

/* ═══ THE CONSOLE FRAME — the tenant-admin „Linear" language on the operator side ═══
   Contract: assets/design-refs/console/linear-shell/README.md (owner, 2026-09-25: the
   admin's design is the base of the internal console too; A · „Tükör" + module rows that
   are pages and fold the tree). The navigation is ONE tree (nav.ts) — the sidebar, the
   breadcrumb, the ⌘K index, the phone's drawer and bottom bar are all views of it. */

/** The frame's lockup (sidebar + phone drawer): the mark follows the theme — the light
 *  E4 on the light panel, the dark E4 on the dark one (src/ui/brand.ts, ADR-0236). */
const frameLockup = (lang: string): string =>
  lockup({ on: "themed", sub: esc(T(lang, "belső konzol")), cls: "con-lockup" });

/** Frame icons: the THIN set (colour only for meaning); the screens keep `ic()`. */
const icf = icAdmin;

/**
 * Runs in <head>, before the stylesheet: restores the operator's theme and rail choice
 * so the first paint is already right (no light flash on a dark page). The theme key is
 * shared with the tenant admin on purpose — one person, one browser, one preference.
 */
const THEME_BOOT =
  `<script>(function(){try{var d=document.documentElement,t=localStorage.getItem('citui-theme');` +
  `if(t==='dark'||t==='light')d.setAttribute('data-citui-theme',t);` +
  `if(localStorage.getItem('citui-console-rail')==='1')d.classList.add('is-rail');}catch(e){}})();</script>`;

/** ADR-0045/e §J: contextual help on a screen header. The data-kb-anchor is the
 *  coverage hook (kb-check --coverage, operator group): a screen carrying it MUST
 *  have an audience:operator KB entry.
 *
 *  `label` (ADR-0188): a lead-listán a horgony NEM a cím mellett ül ikonként, hanem a
 *  jelmagyarázat-felugró lábazatában, feliratos linkként — egy mondat végén egy néma
 *  ikon nem mondja meg, hova visz (`feedback_directions_should_be_names`). Az alapeset
 *  (címke nélkül, ikon) VÁLTOZATLAN: a többi képernyő ugyanazt kapja, mint eddig. */
export function helpLink(anchor: string, label = ""): string {
  const lang = consoleLang();
  return (
    `<a class="con-help${label ? " con-help--text" : ""}" data-kb-anchor="${anchor}" ` +
    `href="/help?topic=${encodeURIComponent(anchor)}" ` +
    `title="${esc(T(lang, "Súgó ehhez a képernyőhöz"))}">${ic("help", 16)}` +
    `${label ? `<span>${esc(label)}</span>` : ""}</a>`
  );
}

export interface LayoutOpts {
  /** Menü-kiemelés: az aktív lap útvonala (a nav.ts fája ebből találja meg a helyét). */
  readonly active?: string;
  /** false → prospect/tenant-facing page: brand only, NO internal menu. */
  readonly chrome?: boolean;
  /**
   * ORSZÁG-RÉTEG 3/9 (Elek HR): the language of a BUYER-facing page (with `chrome: false`) — its
   * `<html lang>` (the consent bar speaks it, server/consent.ts) and a `<title>` without the
   * Hungarian console suffix. Absent or "hu" → the page is byte for byte what it was.
   */
  readonly lang?: string;
  /** Extra markup injected into <head> (e.g. a map library's stylesheet). */
  readonly head?: string;
  /**
   * "bare" → NO console shell at all: no frame, no `.con` body class, and
   * the page paints its own surface edge to edge.
   *
   * ⛔ Why this exists (approved contract: design-refs/console/paydone-split ①):
   * the payment confirmation is the BUYER's page, and its approved design is a
   * dark, full-bleed split. Rendering it inside the console's light shell would
   * repeat the mistake that once melted three separately approved drafts into
   * one house layout — the system's frame must not overrule the approved plan.
   * The console stylesheets still load: the DESIGN TOKENS live there (ADR-0021 ①).
   */
  readonly shell?: "console" | "bare";
}

/**
 * ADR-0067 ③ — the operator's OWN language switcher (in the top bar and the phone's
 * drawer). A plain form with an auto-submitting select; the no-JS path keeps a visible
 * button, because an operator on a locked-down machine must not be stuck in a language
 * they cannot read. The choice is stored on the ACCOUNT (0037), so it follows the person.
 */
function langSwitcher(lang: string): string {
  // ⛔ uiLangs(), NOT siteLangs() (ADR-0128): the sellable set is 29 languages, but this
  // picker may only offer what the console is actually written in. Offering more would let
  // an operator land on a language where every string silently falls back to Hungarian.
  const options = uiLangs()
    .map(
      (l) => `<option value="${l}"${l === lang ? " selected" : ""}>${esc(l.toUpperCase())}</option>`,
    )
    .join("");
  return (
    `<form class="con-lang" method="POST" action="/operator/lang">` +
    `<select name="lang" aria-label="${esc(T(lang, "A konzol nyelve"))}" onchange="this.form.submit()">${options}</select>` +
    `<noscript><button type="submit">${esc(T(lang, "Vált"))}</button></noscript>` +
    `</form>`
  );
}

/** A count or badge beside a node — the SAME mark in the sidebar, the drawer and the module page. */
function navMark(id: string, counts: NavCounts): string {
  const m = counts[id];
  if (!m) return "";
  if (m.badge) return `<span class="con-tag con-tag--${m.badge.tone}"${m.title ? ` title="${esc(m.title)}"` : ""}>${esc(m.badge.text)}</span>`;
  if (m.n === undefined) return "";
  return `<span class="con-nav__n"${m.title ? ` title="${esc(m.title)}"` : ""}>${esc(m.n)}</span>`;
}

/**
 * The tree as sidebar / drawer markup. A GROUP row is a link to the module's own
 * dashboard plus a chevron that only folds the list beneath it (README ②): the row
 * is open when the active page lives under it, closed everywhere else — the same rule
 * the tenant admin's module sub-menu follows.
 */
function navMarkup(
  nodes: readonly NavNode[],
  trail: readonly NavNode[],
  counts: NavCounts,
  lang: string,
  depth = 0,
): string {
  return nodes
    .map((n) => {
      const inTrail = trail.includes(n);
      const isActive = trail.length > 0 && trail[trail.length - 1] === n;
      if (n.kind === "leaf") {
        const label = depth > 0 && n.short ? n.short : n.label;
        return (
          `<a class="con-nav__it${depth > 0 ? " con-nav__sub" : ""}${isActive ? " is-active" : ""}" href="${esc(n.href)}"` +
          `${isActive ? ' aria-current="page"' : ""} title="${esc(n.label)}">` +
          `${depth === 0 && n.icon ? icf(n.icon, 17) : ""}<span>${esc(label)}</span>${navMark(n.id, counts)}</a>`
        );
      }
      return (
        `<div class="con-nav__grp${isActive ? " is-active" : ""}${inTrail ? " is-open" : ""}" data-grp="${esc(n.id)}">` +
        `<a class="con-nav__it" href="${esc(n.href)}"${isActive ? ' aria-current="page"' : ""}>${icf(n.icon, 17)}<span>${esc(n.label)}</span></a>` +
        `<button type="button" class="con-nav__chev" data-fold aria-expanded="${inTrail ? "true" : "false"}" ` +
        `aria-label="${esc(inTrail ? T(lang, "Összecsuk") : T(lang, "Kinyit"))}">${icf("fwd", 14)}</button></div>` +
        `<div class="con-nav__kids"${inTrail ? "" : " hidden"}>${navMarkup(n.children, trail, counts, lang, depth + 1)}</div>`
      );
    })
    .join("");
}

/**
 * Breadcrumb: `Konzol › CRM › Lead-sor`. A page BELOW a leaf (the lead's own page under
 * the lead list, matched via `match`) adds its title as the last crumb and turns the leaf
 * into a link: `Konzol › CRM › Lead-sor › Boróka ház`. A page outside the tree shows
 * `Konzol › <title>`.
 */
function crumbHtml(trail: readonly NavNode[], active: string | undefined, title: string, lang: string): string {
  if (trail.length === 1 && trail[0]!.id === "home") return `<b>${esc(T(lang, "Irányítópult"))}</b>`;
  const sep = icf("fwd", 13);
  const parts = [`<a href="/">${esc(T(lang, "Konzol"))}</a>`];
  const last = trail[trail.length - 1];
  const strip = (h: string) => h.replace(/[?#].*$/, "");
  const below = !!last && !!active && strip(active) !== strip(last.href);
  trail.forEach((n, i) => {
    const isLast = i === trail.length - 1 && !below;
    parts.push(isLast ? `<b>${esc(n.label)}</b>` : `<a href="${esc(n.href)}">${esc(n.label)}</a>`);
  });
  if (!trail.length || below) parts.push(`<b>${esc(title)}</b>`);
  return parts.join(sep);
}

/** The phone's bottom bar: Irányítópult + the first three modules + Menü — exactly five (README ⑥). */
function bottomNav(trail: readonly NavNode[], tree: readonly NavNode[], lang: string): string {
  const groups = navGroups(tree).slice(0, 3);
  const activeGroup = trail.find((n) => n.kind === "group");
  const isHome = trail.length === 1 && trail[0]!.id === "home";
  const items = [
    `<a href="/"${isHome ? ' class="is-active" aria-current="page"' : ""}>${icf("home", 20)}${esc(T(lang, "Irányítópult"))}</a>`,
    ...groups.map(
      (g) =>
        `<a href="${esc(g.href)}"${activeGroup === g ? ' class="is-active"' : ""}>${icf(g.icon, 20)}${esc(g.label)}</a>`,
    ),
  ];
  const menuActive = !isHome && !(activeGroup && groups.includes(activeGroup));
  items.push(
    `<a href="#con-menu" data-drawer-open${menuActive ? ' class="is-active"' : ""}>${icf("menu", 20)}${esc(T(lang, "Menü"))}</a>`,
  );
  return `<nav class="con-bnav" aria-label="${esc(T(lang, "Fő menü"))}">${items.join("")}</nav>`;
}

/** The phone's left drawer: the whole tree (same fold rule), appearance, language, Kilépés. */
function drawer(trail: readonly NavNode[], tree: readonly NavNode[], counts: NavCounts, lang: string): string {
  return (
    `<div class="con-drawer" id="con-menu" role="dialog" aria-modal="true" aria-label="${esc(T(lang, "Menü"))}">` +
    `<a class="con-drawer__veil" href="#" data-drawer-close aria-label="${esc(T(lang, "Bezárás"))}"></a>` +
    `<div class="con-drawer__box"><div class="con-drawer__h">${frameLockup(lang)}` +
    `<a class="con-fib con-fib--ghost" href="#" data-drawer-close aria-label="${esc(T(lang, "Bezárás"))}">${icf("close", 18)}</a></div>` +
    `<nav class="con-menu">${navMarkup(tree, trail, counts, lang)}` +
    `<div class="con-menu__g">${esc(T(lang, "Megjelenés"))}</div>` +
    `<a href="#" class="con-nav__it" data-theme-toggle hidden><span data-ic>${icf("moon", 16)}</span>` +
    `<span data-when="light">${esc(T(lang, "Sötét mód"))}</span><span data-when="dark" hidden>${esc(T(lang, "Világos mód"))}</span></a>` +
    `<div class="con-menu__g">${esc(T(lang, "Nyelv"))}</div><div class="con-menu__lang">${langSwitcher(lang)}</div>` +
    `<a class="con-nav__it" href="/logout">${icf("logout", 16)}<span>${esc(T(lang, "Kilépés"))}</span></a></nav></div></div>`
  );
}

/** USD as the cap message writes it ($1.11) — one format on the pill, the panel and the refusal. */
const aiUsd = (n: number): string => `$${n.toFixed(2)}`;

/** The meter's fill, clamped to the bar (spend can overshoot the cap by one batch). */
const aiBarPct = (s: MockSpendToday): number =>
  s.capUsd > 0 ? Math.min(100, Math.round((s.spentUsd / s.capUsd) * 1000) / 10) : 100;

/** "Közel a plafonhoz" — the remainder in dollars and in mocks (today's average). */
function aiNearMessage(s: MockSpendToday, lang: string): string {
  const left = Math.max(0, s.capUsd - s.spentUsd);
  return T(lang, "Közel a napi AI-plafonhoz: ma {spent} / {cap} ({pct}%). Maradt {left} ≈ {n} mock.", {
    spent: aiUsd(s.spentUsd),
    cap: aiUsd(s.capUsd),
    pct: s.capUsd > 0 ? Math.round((s.spentUsd / s.capUsd) * 100) : 100,
    left: aiUsd(left),
    n: Math.floor(left / mockCostEstimateUsd(s)),
  });
}

/** Amber / red notice line shared by the popover and the generation panel. */
function aiMsg(kind: "warn" | "bad", text: string, attrs = ""): string {
  return `<div class="con-ai-msg con-ai-msg--${kind}"${attrs}>${ic("alert", 15)}<span>${esc(text)}</span></div>`;
}

/**
 * A · today's mock AI spend in the top bar of EVERY framed page (approved plan:
 * assets/design-refs/console/ai-napi-osszeg/). Display only — the ceiling is env-only
 * and has NO editor anywhere in the console. Absent when the spend could not be read.
 */
function aiPill(lang: string): string {
  const s = consoleAi();
  if (!s) return "";
  const lv = spendLevel(s);
  const left = Math.max(0, s.capUsd - s.spentUsd);
  const bar = `<span class="con-ai-bar"><i style="width:${aiBarPct(s)}%"></i></span>`;
  const foot = esc(
    T(lang, "Csak a mockok költsége számít. A plafont az {env} env-változó adja — a konzolról nem állítható."),
  ).replace("{env}", "<code>AI_DAILY_CAP_USD</code>");
  return (
    `<div class="con-ai" data-lv="${lv}">` +
    `<button type="button" class="con-ai__pill" data-ai-pill aria-expanded="false" aria-haspopup="dialog" aria-controls="con-ai-pop" title="${esc(T(lang, "Mai AI-költség (mock-generálás)"))}">` +
    `<span class="con-ai__lbl">${esc(T(lang, "AI ma"))}</span><span class="num">${aiUsd(s.spentUsd)}</span>` +
    `<span class="con-ai__cap num">/ ${aiUsd(s.capUsd)}</span>${bar}</button>` +
    `<div class="con-ai__pop" id="con-ai-pop" role="dialog" aria-label="${esc(T(lang, "Mai AI-költség"))}" hidden>` +
    `<h3>${esc(T(lang, "Mai AI-költség — mock-generálás"))}</h3>` +
    `<div class="con-ai__sub">${esc(T(lang, "Budapesti nap, 0:00-tól · dev és éles közös kulccsal"))}</div>` +
    `<div class="con-ai__big num">${aiUsd(s.spentUsd)} <small>/ ${aiUsd(s.capUsd)} ${esc(T(lang, "plafon"))}</small></div>` +
    bar +
    `<dl class="con-ai__kv">` +
    `<dt>${esc(T(lang, "Mai mock"))}</dt><dd>${s.mocks}</dd>` +
    `<dt>${esc(T(lang, "Átlag / mock"))}</dt><dd>${s.mocks > 0 ? aiUsd(s.spentUsd / s.mocks) : "—"}</dd>` +
    `<dt>${esc(T(lang, "Maradék"))}</dt><dd>${
      lv === "blocked"
        ? esc(T(lang, "{usd} — holnap 0:00-ig", { usd: aiUsd(0) }))
        : esc(T(lang, "{usd} ≈ {n} mock", { usd: aiUsd(left), n: Math.floor(left / mockCostEstimateUsd(s)) }))
    }</dd></dl>` +
    (lv === "near" ? aiMsg("warn", aiNearMessage(s, lang)) : "") +
    (lv === "blocked" ? aiMsg("bad", capReachedMessage(s)) : "") +
    `<p class="con-ai__foot">${foot}</p></div></div>`
  );
}

/**
 * B · today's spend under the generate button + the estimate for the ticked templates
 * (one mock per template). The texts travel as data-* templates: `citAiEst()` re-renders
 * them on every tick. When the cap is reached the button is disabled by the caller.
 */
function aiGenBudget(s: MockSpendToday, lang: string): string {
  const lv = spendLevel(s);
  const each = mockCostEstimateUsd(s);
  const pick =
    s.mocks > 0 && s.spentUsd > 0
      ? T(lang, "Jelölj ki sablont — a becslés sablononként ~{usd} (a mai átlag).", { usd: aiUsd(each) })
      : T(lang, "Jelölj ki sablont — a becslés sablononként ~{usd} (a 10-04-i éles átlag).", { usd: aiUsd(each) });
  const est = lv === "blocked" ? T(lang, "Új generálás holnap 0:00-tól (budapesti idő).") : pick;
  return (
    `<div class="con-gen-budget" data-lv="${lv}" data-ai-budget data-spent="${s.spentUsd}" data-cap="${s.capUsd}" data-each="${each}"` +
    ` data-t-pick="${esc(pick)}" data-t-run="${esc(T(lang, "Ez a futás: {n} mock ≈ {est} (becslés) · utána ≈ {after}"))}"` +
    ` data-t-over="${esc(T(lang, "A kijelölt {n} mock (≈ {est}) átlépheti a plafont: a futás elindul, mert az ellenőrzés az indulás előtt történik — utána minden új generálás holnapig tiltva."))}">` +
    `<div class="con-gen-budget__line"><span>${esc(T(lang, "Mai AI-költség"))}</span>` +
    `<b>${aiUsd(s.spentUsd)} / ${aiUsd(s.capUsd)} · ${esc(T(lang, "{n} mock", { n: s.mocks }))}</b></div>` +
    `<span class="con-ai-bar"><i style="width:${aiBarPct(s)}%"></i></span>` +
    `<div class="con-gen-est" data-ai-est>${esc(est)}</div></div>` +
    (lv === "near" ? aiMsg("warn", aiNearMessage(s, lang)) : "") +
    aiMsg("warn", "", " data-ai-over hidden")
  );
}

/** The frame's own behaviour: theme + rail, fold, ←, the drawer and the ⌘K function search. */
function shellScript(tree: readonly NavNode[], lang: string): string {
  // The ⌘K index: every function with its module — the tree, flattened.
  const index = navLeaves(tree).map(({ leaf, trail }) => ({
    l: leaf.label,
    h: leaf.href,
    m: trail.map((g) => g.label).join(" › "),
  }));
  return (
    `<script>(function(){var d=document.documentElement;` +
    `var ICO={sun:${jsonForScript(icf("sun", 16))},moon:${jsonForScript(icf("moon", 16))},col:${jsonForScript(icf("collapse", 14))},exp:${jsonForScript(icf("expand", 14))}};` +
    `var IDX=${jsonForScript(index)};var NONE=${jsonForScript(T(lang, "Nincs ilyen funkció"))};` +
    `function $$(s,r){return [].slice.call((r||document).querySelectorAll(s))}` +
    `function theme(){return d.getAttribute('data-citui-theme')==='dark'?'dark':'light'}` +
    `function paint(){var t=theme();$$('[data-theme-toggle]').forEach(function(b){b.hidden=false;var i=b.querySelector('[data-ic]');if(i)i.innerHTML=t==='dark'?ICO.sun:ICO.moon;` +
    `$$('[data-when]',b).forEach(function(s){s.hidden=s.getAttribute('data-when')!==t})});` +
    `var r=document.querySelector('[data-rail]');if(r)r.innerHTML=d.classList.contains('is-rail')?ICO.exp:ICO.col}` +
    `function esc(s){return String(s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}` +
    `function hi(n,q){var i=n.toLowerCase().indexOf(q);return i<0?esc(n):esc(n.slice(0,i))+'<em>'+esc(n.slice(i,i+q.length))+'</em>'+esc(n.slice(i+q.length))}` +
    `function kdd(inp){var dd=inp.parentNode.querySelector('[data-k-dd]');if(!dd)return;var q=inp.value.trim().toLowerCase();` +
    `var hits=IDX.filter(function(f){return !q||(f.l+' '+f.m).toLowerCase().indexOf(q)>=0});` +
    `dd.innerHTML=hits.length?hits.map(function(f,i){return '<a href="'+esc(f.h)+'"'+(i===0?' class="is-hi"':'')+'><span>'+hi(f.l,q)+'</span><small>'+esc(f.m)+'</small></a>'}).join(''):'<div class="con-k__none">'+NONE+'</div>';dd.hidden=false}` +
    `$$('[data-k]').forEach(function(inp){inp.addEventListener('input',function(){kdd(inp)});inp.addEventListener('focus',function(){kdd(inp)});` +
    `inp.addEventListener('blur',function(){setTimeout(function(){var dd=inp.parentNode.querySelector('[data-k-dd]');if(dd)dd.hidden=true},150)});` +
    `inp.addEventListener('keydown',function(e){var dd=inp.parentNode.querySelector('[data-k-dd]');if(!dd)return;var as=$$('a',dd);var i=as.findIndex(function(a){return a.classList.contains('is-hi')});` +
    `if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(!as.length)return;as.forEach(function(a){a.classList.remove('is-hi')});i=(i+(e.key==='ArrowDown'?1:-1)+as.length)%as.length;as[i].classList.add('is-hi');as[i].scrollIntoView({block:'nearest'})}` +
    `else if(e.key==='Enter'){var a=dd.querySelector('a.is-hi');if(a){e.preventDefault();location.href=a.getAttribute('href')}}` +
    `else if(e.key==='Escape'){inp.value='';dd.hidden=true;inp.blur()}})});` +
    `document.addEventListener('keydown',function(e){if((e.metaKey||e.ctrlKey)&&(e.key==='k'||e.key==='K')){var inp=$$('[data-k]').filter(function(x){return x.offsetParent})[0];if(inp){e.preventDefault();inp.focus();inp.select()}}` +
    `if(e.key==='Escape'){var dr=document.getElementById('con-menu');if(dr)dr.classList.remove('on');aiClose()}});` +
    // The AI-spend popover (A): the pill toggles it, Esc and any outside click close it.
    `function aiClose(){var p=document.getElementById('con-ai-pop');if(!p||p.hidden)return;p.hidden=true;$$('[data-ai-pill]').forEach(function(x){x.setAttribute('aria-expanded','false')})}` +
    `document.addEventListener('click',function(e){var ap=e.target.closest('[data-ai-pill]');if(ap){var pp=document.getElementById('con-ai-pop');if(pp){pp.hidden=!pp.hidden;ap.setAttribute('aria-expanded',pp.hidden?'false':'true')}return}` +
    `if(!e.target.closest('#con-ai-pop'))aiClose();` +
    `var b=e.target.closest('[data-theme-toggle]');if(b){e.preventDefault();var t=theme()==='dark'?'light':'dark';d.setAttribute('data-citui-theme',t);try{localStorage.setItem('citui-theme',t)}catch(x){}paint();return}` +
    `var rb=e.target.closest('[data-rail]');if(rb){e.preventDefault();d.classList.toggle('is-rail');try{localStorage.setItem('citui-console-rail',d.classList.contains('is-rail')?'1':'0')}catch(x){}paint();return}` +
    `var f=e.target.closest('[data-fold]');if(f){e.preventDefault();var g=f.parentNode,k=g.nextElementSibling;var o=!g.classList.contains('is-open');g.classList.toggle('is-open',o);f.setAttribute('aria-expanded',o?'true':'false');if(k)k.hidden=!o;return}` +
    `var bk=e.target.closest('[data-back]');if(bk&&history.length>1&&document.referrer.indexOf(location.origin+'/')===0){e.preventDefault();history.back();return}` +
    `var dr=document.getElementById('con-menu');if(!dr)return;` +
    `if(e.target.closest('[data-drawer-open]')){e.preventDefault();dr.classList.add('on');return}` +
    `if(e.target.closest('[data-drawer-close]')){e.preventDefault();dr.classList.remove('on');if(location.hash==='#con-menu')history.replaceState(null,'',location.pathname+location.search)}});` +
    `paint();})();</script>`
  );
}

/** The operator frame around a page body: sidebar, top bar, main, bottom bar, drawer. */
function frame(title: string, body: string, active: string | undefined, lang: string): string {
  const tree = navTree(lang);
  const counts = navCountsOf(consoleNav(), lang);
  const trail = activeTrail(active, tree);
  const isHome = trail.length === 1 && trail[0]!.id === "home";
  // ← goes one level up the tree (the module dashboard from a function, home from a module).
  const parent = trail.length > 1 ? trail[trail.length - 2]!.href : "/";
  const side =
    `<aside class="con-side"><div class="con-side__top">${frameLockup(lang)}` +
    `<button type="button" class="con-fib con-fib--ghost" data-rail title="${esc(T(lang, "Oldalsáv összecsukása"))}" aria-label="${esc(T(lang, "Oldalsáv összecsukása"))}">${icf("collapse", 14)}</button></div>` +
    `<nav class="con-nav" aria-label="${esc(T(lang, "Fő menü"))}">${navMarkup(tree, trail, counts, lang)}</nav>` +
    `<div class="con-user">` +
    `<button type="button" class="con-fib con-fib--ghost" data-theme-toggle hidden title="${esc(T(lang, "Világos / sötét"))}" aria-label="${esc(T(lang, "Világos / sötét"))}"><span data-ic>${icf("moon", 16)}</span></button>` +
    `<a class="con-fib con-fib--ghost" href="/logout" title="${esc(T(lang, "Kilépés"))}" aria-label="${esc(T(lang, "Kilépés"))}">${icf("logout", 16)}</a></div></aside>`;
  const top =
    `<div class="con-top">` +
    `<a class="con-fib con-fib--ghost con-top__menu" href="#con-menu" data-drawer-open aria-label="${esc(T(lang, "Menü"))}">${icf("menu", 18)}</a>` +
    `<a class="con-fib con-fib--ghost con-back${isHome ? " is-hidden" : ""}" href="${esc(parent)}" data-back title="${esc(T(lang, "Vissza"))}" aria-label="${esc(T(lang, "Vissza"))}"${isHome ? ' aria-hidden="true" tabindex="-1"' : ""}>${icf("back", 18)}</a>` +
    `<div class="con-crumb">${crumbHtml(trail, active, title, lang)}</div>` +
    `<div class="con-k">${icf("search", 15)}<input type="search" data-k placeholder="${esc(T(lang, "Ugrás funkcióra…"))}" aria-label="${esc(T(lang, "Ugrás funkcióra"))}" autocomplete="off"><kbd>${esc(T(lang, "⌘K"))}</kbd><div class="con-k__dd" data-k-dd hidden></div></div>` +
    aiPill(lang) +
    `<button type="button" class="con-fib con-fib--ghost con-top__theme" data-theme-toggle hidden title="${esc(T(lang, "Világos / sötét"))}" aria-label="${esc(T(lang, "Világos / sötét"))}"><span data-ic>${icf("moon", 16)}</span></button>` +
    `<div class="con-top__lang">${langSwitcher(lang)}</div>` +
    `<a class="con-btn con-btn--sm con-top__help" href="/help">${icf("help", 15)}<span>${esc(T(lang, "Súgó"))}</span></a>` +
    `</div>`;
  return (
    `<div class="con-shell">${side}${top}<main class="con-main"><div class="con-main__in">${body}</div></main>` +
    bottomNav(trail, tree, lang) +
    `</div>` +
    drawer(trail, tree, counts, lang) +
    shellScript(tree, lang)
  );
}

export function layout(title: string, body: string, opts: LayoutOpts = {}): string {
  // ADR-0067 ③: the request's language, from the operator's account. One line per
  // view function instead of a parameter threaded through ~53 signatures.
  const chrome = opts.chrome !== false;
  const buyerLang = !chrome && opts.lang && /^[a-z]{2,3}$/.test(opts.lang) && opts.lang !== "hu" ? opts.lang : null;
  const lang = buyerLang ?? consoleLang();
  const titleTag = buyerLang
    ? `<title>${title ? `${esc(title)} — ` : ""}Citoviso</title>`
    : `<title>${esc(title)} — ${T(lang, "Citoviso konzol")}</title>`;
  const head =
    `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
${titleTag}${THEME_BOOT}
<link rel="icon" href="/favicon.ico" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/ui/citui.css?v=${ASSET_V}">
<link rel="stylesheet" href="/assets/ui/citui-console.css?v=${ASSET_V}">
<link rel="stylesheet" href="/assets/ui/citui-console-table.css?v=${ASSET_V}">${opts.head ?? ""}${chrome && opts.shell !== "bare" ? pwaHead("console") : ""}</head>`;
  if (opts.shell === "bare") return `${head}<body class="paypage">${body}</body></html>`;
  if (!chrome) {
    // Prospect/tenant-facing page inside the console server: brand only, no operator menu.
    return `${head}<body class="con con--plain"><header class="con-top con-top--plain">${BRAND}</header><main class="con-main"><div class="con-main__in">${body}</div></main></body></html>`;
  }
  return `${head}<body class="con">${frame(title, packNotice(lang) + body, opts.active, lang)}</body></html>`;
}

/**
 * ADR-0411/0412: the operator's language has strings Bábel has not translated yet — they
 * render in Hungarian (nothing translates them by API). Says so, so the mixed screen reads
 * as "not translated yet", not as a broken language switch.
 */
function packNotice(lang: string): string {
  const gap = packGapSync(lang);
  if (!gap || gap.missing <= 0) return "";
  return aiMsg(
    "warn",
    T(lang, "Nyelvi csomag — {nyelv}: {n} felirat még nincs lefordítva, ezek addig magyarul jelennek meg.", {
      nyelv: langName(lang),
      n: gap.missing,
    }),
    ' style="margin:0 0 12px"',
  );
}

/**
 * Sub-tabs of the Scrape workflow. The launcher, the coverage map and the area
 * editor are three views of ONE job (where do we hunt, what did we find), so they
 * share a section instead of each taking a top-level menu slot.
 */
// A FUNCTION of the language (ADR-0067 ③): labels translate at RENDER time while
// the T() literals stay visible to the catalog extractor.
const SCRAPE_TABS = (lang = "hu"): ReadonlyArray<{ href: string; label: string }> => [
  { href: "/scrape", label: T(lang, "Indítás") },
  { href: "/scrape/map", label: T(lang, "Térkép") },
  { href: "/scrape/regions", label: T(lang, "Területek") },
];

export function scrapeTabs(active: string): string {
  const lang = consoleLang();
  return `<nav class="con-tabs">${SCRAPE_TABS(lang).map(
    (t) => `<a href="${t.href}"${t.href === active ? ' class="active"' : ""}>${esc(t.label)}</a>`,
  ).join("")}</nav>`;
}

/** Small inline password-visibility toggle (no dependency, no-JS safe). */
const PW_TOGGLE_JS = (lang = "hu"): string =>
  `<script>function citPwT(id,btn){var i=document.getElementById(id);` +
  `var show=i.type==='password';i.type=show?'text':'password';btn.textContent=show?'${T(lang, "elrejt")}':'${T(lang, "mutat")}';}</script>`;

/** Operator login page (control-plane realm — works on the public internet). */
export function operatorLoginPage(error: string | null = null, publicLoginUrl = ""): string {
  const lang = consoleLang();
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${T(lang, "Belépés — Citoviso konzol")}</title>
<link rel="icon" href="/favicon.ico" type="image/svg+xml">
<link rel="stylesheet" href="/assets/ui/citui.css?v=${ASSET_V}">
<link rel="stylesheet" href="/assets/ui/citui-console.css?v=${ASSET_V}">${PW_TOGGLE_JS(lang)}${pwaHead("console")}</head>
<body class="con"><div class="con-login"><div class="box">
${BRAND}
<h1>${T(lang, "Belső konzol — munkatársi belépés")}</h1>
<form method="post" action="/login" style="display:block">
  <label for="u">${T(lang, "Felhasználónév")}</label>
  <input id="u" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" autofocus required>
  <label for="p">${T(lang, "Jelszó")}</label>
  <div style="display:flex;gap:8px;align-items:center">
    <input id="p" name="password" type="password" autocomplete="current-password" required style="flex:1">
    <button type="button" onclick="citPwT('p',this)" style="width:auto;margin:0;padding:8px 12px;background:var(--citui-white);border-color:var(--citui-line-strong);color:var(--citui-muted)">${T(lang, "mutat")}</button>
  </div>
  <button type="submit">${T(lang, "Belépés")}</button>
</form>
${error ? `<p class="err">${esc(error)}</p>` : ""}
<p style="margin:16px 0 0;font-size:0.85rem;color:var(--citui-muted)">
  <a href="/login/help">${T(lang, "Elfelejtett jelszó?")}</a>
  ${publicLoginUrl ? ` · <a href="${esc(publicLoginUrl)}">${T(lang, "Ügyfél-belépést keresel? ▸")}</a>` : ""}
</p>
</div></div></body></html>`;
}

/** Operator password-recovery help (no live e-mail infra yet — honest path). */
export function operatorLoginHelpPage(publicLoginUrl = ""): string {
  const lang = consoleLang();
  const body = `
    <div class="panel" style="max-width:560px;margin:40px auto">
      <h2>${T(lang, "Elfelejtett operátor-jelszó")}</h2>
      <p>${T(lang, "A belső fiókok jelszavát a szerveren lehet visszaállítani (új, megjegyezhető jelszót generál és kiírja):")}</p>
      <pre>${T(lang, "npx tsx scripts/operator-user.ts &lt;felhasználónév&gt;")}</pre>
      <p class="mut small">${T(lang, "Ugyanez a parancs hoz létre új munkatársi fiókot is. Önkiszolgáló e-mailes visszaállítás a küldő-domain élesítése után lesz.")}</p>
      <p class="mut small">${T(lang, "Belépett állapotban a jelszó a")} <strong>${T(lang, "Beállítások")}</strong> ${T(lang, "menüben cserélhető.")}</p>
      <p style="margin-top:14px"><a href="/login">${T(lang, "← Vissza a belépéshez")}</a>
        ${publicLoginUrl ? ` · <a href="${esc(publicLoginUrl)}">${T(lang, "Ügyfél-belépés ▸")}</a>` : ""}</p>
    </div>`;
  // The installed console app opens here from the login page — it must stay in the app window.
  return layout(T(lang, "Elfelejtett jelszó"), body, { chrome: false, head: pwaHead("console") });
}

/** Operator settings: account info + password change. */
/** Alert-recipient state for the settings page (ADR-0098/c). */
export interface AlertSettingsView {
  /** Stored DB values ('' = not set → fallback applies). */
  readonly phone: string;
  readonly email: string;
  /** Machine-level env fallback for the phone (shown as inherited value). */
  readonly envPhone: string;
}


/**
 * ADR-0111 → ORSZÁG-RÉTEG 3/8 (ADR-0460): the markets panel MOVED to the „Országok” lap
 * (/countries), where each country's opening readiness stands next to its approve / revoke
 * action. Settings keeps a pointer, so an operator who looks for it here finds it.
 */
function marketsPointer(): string {
  const lang = consoleLang();
  return `<div class="panel" style="max-width:560px">
      <h2>${T(lang, "Piacok — jogi csomag")} ${helpLink("console.countries")}</h2>
      <p class="mut small" style="margin:0 0 10px">${T(lang, "A piacok megnyitása és lezárása az Országok lapra költözött: ott látod országonként, mi hiányzik még a nyitáshoz, és ott a jóváhagyás gombja is — az csak teljes országnál él.")}</p>
      <a class="btn" href="/countries">${T(lang, "Országok lap ›")}</a>
    </div>`;
}

export function settingsPage(
  op: { username: string; displayName: string; role: string },
  notice: { ok: boolean; text: string } | null = null,
  alerts: AlertSettingsView = { phone: "", email: "", envPhone: "" },
  alertNotice: { ok: boolean; text: string } | null = null,
): string {
  const lang = consoleLang();
  const body = `
    <div class="panel" style="max-width:560px">
      <h2>${T(lang, "Fiók")} ${helpLink("console.settings")}</h2>
      <dl class="kv">
        <dt>${T(lang, "Név")}</dt><dd>${esc(op.displayName)}</dd>
        <dt>${T(lang, "Felhasználónév")}</dt><dd><code>${esc(op.username)}</code></dd>
        <dt>${T(lang, "Szerepkör")}</dt><dd>${esc(op.role)}</dd>
      </dl>
    </div>
    <div class="panel" style="max-width:560px">
      <h2>${T(lang, "Üzemi riasztások — ide szól a rendszer")}</h2>
      <p class="mut small" style="margin:0 0 10px">${T(lang, "Ide megy MINDEN üzemi riasztás: az AAM-keret (az adóév törvényi összege, 2026-ban 20 M Ft) 80%/100%-a, az OSS-küszöb (10 000 €) közelsége és elérése, a törött MMS+SMS pár, a .hu megerősítő link, a kifizetett, de többszöri próbálkozás után sem elkészült modul-generálás, a megrekedt rendelés (a vevő megrendelt, de fizetési linket nem kapott), az elakadt ingyenes próba (lejárat, értesítés, élesítés, belépő-levél, folytatás-fizetés), és a megvett, de a beállításban elakadt saját domain. Hír is jön ide: az új ingyenes próba (levél + SMS) és a 24 órája megválaszolatlan foglalási kérés (levél). Üres e-mail = e-mail csatorna ki; üres SMS-szám = a gép-szintű alap érvényes (ha van).")}</p>
      ${alertNotice ? `<div class="row" style="margin:0 0 10px"><span class="pill ${alertNotice.ok ? "approved" : "rejected"}">${esc(alertNotice.text)}</span></div>` : ""}
      <form method="post" action="/settings/alerts" style="display:block;max-width:340px">
        <label class="small mut" for="al-phone">${T(lang, "SMS-szám")}</label>
        <input id="al-phone" name="phone" type="tel" inputmode="tel" value="${esc(alerts.phone)}"
          placeholder="${esc(alerts.envPhone ? T(lang, "{n} (gép-szintű alap)", { n: alerts.envPhone }) : "+36 30 123 4567")}"
          style="width:100%;margin:4px 0 10px">
        <label class="small mut" for="al-email">${T(lang, "E-mail címek")}</label>
        <input id="al-email" name="email" type="email" multiple value="${esc(alerts.email)}"
          placeholder="pl. tulaj@citoviso.com, sajat@gmail.com" style="width:100%;margin:4px 0 4px">
        <p class="mut small" style="margin:0 0 12px">${T(lang, "Több cím is megadható, vesszővel elválasztva — mindegyikre elmegy a riasztás.")}</p>
        <button type="submit">${T(lang, "Riasztási címzettek mentése")}</button>
      </form>
    </div>
    ${marketsPointer()}
    <div class="panel" style="max-width:560px">
      <h2>${T(lang, "Jelszó módosítása")}</h2>
      ${notice ? `<div class="row" style="margin:0 0 10px"><span class="pill ${notice.ok ? "approved" : "rejected"}">${esc(notice.text)}</span></div>` : ""}
      <form method="post" action="/settings/password" style="display:block;max-width:340px">
        <label class="small mut" for="cur">${T(lang, "Jelenlegi jelszó")}</label>
        <input id="cur" name="current" type="password" autocomplete="current-password" required style="width:100%;margin:4px 0 10px">
        <label class="small mut" for="n1">${T(lang, "Új jelszó (min. 8 karakter)")}</label>
        <input id="n1" name="next" type="password" autocomplete="new-password" minlength="8" required style="width:100%;margin:4px 0 10px">
        <label class="small mut" for="n2">${T(lang, "Új jelszó még egyszer")}</label>
        <input id="n2" name="next2" type="password" autocomplete="new-password" minlength="8" required style="width:100%;margin:4px 0 12px">
        <button type="submit">${T(lang, "Jelszó mentése")}</button>
      </form>
    </div>`;
  return layout(T(lang, "Beállítások"), body, { active: "/settings" });
}

/** Operator-editable pricing admin (PILOT.md §7d ②). The owner sets the real
 *  prices here and flips the "confirmed" gate that unlocks price-advertising
 *  outreach (§C). Region-keyed (0020): a switcher picks the market (HU=HUF,
 *  Globális=EUR); the homepage shows the visitor's region price, else 'global'.
 *  Grouped by the same prospect-facing groups as the configurator. */

export function pricingPage(...args: Parameters<typeof pricingBody>): string {
  const lang = consoleLang();
  // „Országok / Árazás” (orszagok-arazas ①): the stand-alone page now serves only a region no
  // country is priced on (the global one, a fresh region) — the menu point is the merged lap.
  return layout(T(lang, "Árazás és értékesítés"), pricingBody(...args), { active: "/countries" });
}

/** The pricing form itself — the stand-alone page, or (embed) one country's „Árazás” tab. */
export function pricingBody(
  snap: PricingSnapshot,
  regions: PricingSnapshot[],
  notice: { ok: boolean; text: string } | null = null,
  /** Module-sales switch (frozen plan pricing-sales): ids not sellable now. */
  disabledSales: ReadonlySet<string> = new Set(),
  /** Active module_entitlement counts per module id — context for switching off. */
  liveCounts: ReadonlyMap<string, number> = new Map(),
  /** ADR-0285: the GLOBAL escalation-offer parameters + the offers still running. */
  escalation: {
    readonly cfg: EscalationConfig;
    readonly live: { readonly count: number; readonly percents: readonly number[] };
  } = { cfg: ESCALATION_CONFIG_DEFAULT, live: { count: 0, percents: [] } },
  /** ADR-0342: the GLOBAL free-trial parameters + the trials running now. */
  trial: { readonly cfg: FreeTrialConfig; readonly running: number } = { cfg: FREE_TRIAL_CONFIG_DEFAULT, running: 0 },
  /** ADR-0346: the ONE coupon (first payment or trial start) + the unused coupons out now. */
  coupon: { readonly cfg: CouponConfig; readonly live: number } = { cfg: COUPON_CONFIG_DEFAULT, live: 0 },
  /** ADR-0360 ①: the package composition (module → lowest tier). */
  assignment: ReadonlyMap<string, Tier> = seedAssignment(),
  embed: PricingEmbed | null = null,
): string {
  const lang = consoleLang();
  // ADR-0360 ⑦ — frozen plan assets/design-refs/console/pricing-redesign/ (A): head, market
  // tabs, overview, section jumps, then the panels; the lead-offer / trial / coupon sections
  // keep their own fields and scripts, wrapped as panels.
  const extras = { assignment, disabledSales, liveCounts, trialPackage: trial.cfg.package ?? null };
  const body = `
    <form method="post" action="/pricing" class="pr2" id="pr2-form">
      <input type="hidden" name="region" value="${esc(snap.region)}">
      ${embed ? `<input type="hidden" name="back_iso" value="${esc(embed.iso)}">` : ""}
      ${pricingHead(lang, snap, notice, embed)}
      ${embed ? regionGapNote(lang, snap) : regionTabs(lang, snap, regions)}
      ${pendingRaisesNote(snap.region, snap.currency)}
      ${overviewBlock(lang)}
      ${sectionNav(lang)}
      ${packagesPanel(lang, snap, extras)}
      ${modulesPanel(lang, snap, extras)}
      <div class="pr2-two">
        ${basePanel(lang, snap)}
        ${couponSection(lang, coupon.cfg, coupon.live)}
      </div>
      ${domainPanel(lang, snap)}
      <div class="pr2-two">
        ${escalationSection(lang, escalation.cfg, escalation.live, snap, disabledSales)}
        ${freeTrialSection(lang, trial.cfg, trial.running)}
      </div>
      ${finalPanel(lang, snap)}
      ${saveBar(lang, snap)}
      ${priceChangeDialog()}
      ${pricingPageData(lang, snap, extras)}
      <script>${ESCALATION_MONEY_JS}\n${PRICING_ADMIN_JS}</script>
    </form>
    ${newRegionForm()}`;
  return body;
}

// The page script travels as a file (assets/runtime/), inlined here like cit-money.js.
const PRICING_ADMIN_JS = readFileSync(
  new URL("../../assets/runtime/cit-pricing-admin.js", import.meta.url),
  "utf8",
);

/**
 * ADR-0285 + ADR-0286 — „Lead-ajánlatok”: the intro percent and the escalation offer's
 * operator-set threshold, percent, validity and follow-up delay (frozen plan:
 * assets/design-refs/console/escalation-offer-admin/, variant A of both rounds).
 *
 * GLOBAL: the same fields on every region page, saved with whichever region's form
 * is submitted. The bounds come from offers.ts (the server enforces them on POST;
 * the script below only mirrors them so the operator sees the error before saving).
 * Disabled inputs are not submitted — the POST then keeps the stored numbers, so
 * switching off and on again does not lose them. The intro field is outside the
 * switch: it belongs to the letter, not to the escalation offer.
 */
function escalationSection(
  lang: ReturnType<typeof consoleLang>,
  cfg: EscalationConfig,
  live: { readonly count: number; readonly percents: readonly number[] },
  snap: PricingSnapshot,
  disabledSales: ReadonlySet<string>,
): string {
  // The worked example uses a REAL package price (the middle tier) — only on the HU
  // page, where the package prices are honest (see tierBlock).
  // ADR-0360 ①: the CURRENT tiers, smallest first.
  const tiers = [...currentPresets()].reverse();
  const mid = tiers[Math.min(1, tiers.length - 1)];
  const example =
    snap.region === "hu" && mid
      ? {
          label: mid.label,
          list: computeMonthly(sellableModuleIds(mid.modules, disabledSales), snap.region),
        }
      : null;
  const s = String;
  const msgs = {
    oEmpty: T(lang, "Adj meg egy százalékot ({min}–{max}).", { min: s(OUTREACH_PERCENT_MIN), max: s(OUTREACH_PERCENT_MAX) }),
    oNan: T(lang, "Egész százalék kell ({min}–{max}).", { min: s(OUTREACH_PERCENT_MIN), max: s(OUTREACH_PERCENT_MAX) }),
    oLow: T(lang, "Legalább {min}%: ennél kisebb kedvezményt a levélben nem érdemes ajánlatként hirdetni.", { min: s(OUTREACH_PERCENT_MIN) }),
    oHigh: T(lang, "Legfeljebb {max}%: fölötte a döntés-segítő ajánlatnak (legfeljebb {pmax}%) alig marad tere.", { max: s(OUTREACH_PERCENT_MAX), pmax: s(ESCALATION_PERCENT_MAX) }),
    oCross: T(lang, "Kisebbnek kell lennie a döntés-segítő −{p}%-nál, különben az az ajánlat soha nem érvényesülne.", { p: "{p}" }),
    oCrossOff: T(lang, "Kisebbnek kell lennie a (kikapcsolt) döntés-segítő −{p}%-nál: visszakapcsoláskor az az ajánlat soha nem érvényesülne.", { p: "{p}" }),
    oHint: T(lang, "Példa — {tier} csomag: {list} → {price} az első hónapra.", { tier: "{tier}", list: "{list}", price: "{price}" }),
    nEmpty: T(lang, "Adj meg egy számot ({min}–{max}).", { min: s(ESCALATION_THRESHOLD_MIN), max: s(ESCALATION_THRESHOLD_MAX) }),
    nNan: T(lang, "Egész szám kell — hányadik megnyitás ({min}–{max}).", { min: s(ESCALATION_THRESHOLD_MIN), max: s(ESCALATION_THRESHOLD_MAX) }),
    nLow: T(lang, "Legalább {min}: az 1. megnyitás maga a levél linkje — ott még a bemutatkozó kedvezmény a helyén.", { min: s(ESCALATION_THRESHOLD_MIN) }),
    nHigh: T(lang, "Legfeljebb {max}: ennyi megnyitás után már nem döntés-segítés, hanem utolsó esély, amit a lead ritkán ér meg.", { max: s(ESCALATION_THRESHOLD_MAX) }),
    pEmpty: T(lang, "Adj meg egy százalékot ({min}–{max}).", { min: "{min}", max: s(ESCALATION_PERCENT_MAX) }),
    pNan: T(lang, "Egész százalék kell ({min}–{max}).", { min: "{min}", max: s(ESCALATION_PERCENT_MAX) }),
    pLow: T(lang, "Nagyobbnak kell lennie a bemutatkozó −{o}%-nál: a kedvezmények nem adódnak össze, mindig a legnagyobb él — ennyivel az ajánlat soha nem érvényesülne.", { o: "{o}" }),
    pHigh: T(lang, "Legfeljebb {max}%: a 100% ingyenes első díj lenne, az már nem ajánlat.", { max: s(ESCALATION_PERCENT_MAX) }),
    hEmpty: T(lang, "Adj meg egy óraszámot ({min}–{max}).", { min: s(ESCALATION_HOURS_MIN), max: s(ESCALATION_HOURS_MAX) }),
    hNan: T(lang, "Egész óra kell ({min}–{max}).", { min: s(ESCALATION_HOURS_MIN), max: s(ESCALATION_HOURS_MAX) }),
    hLow: T(lang, "Legalább {min} óra: rövidebb idő alatt a lead gyakran meg sem látja az ajánlatot, nemhogy dönteni tudjon.", { min: s(ESCALATION_HOURS_MIN) }),
    hHigh: T(lang, "Legfeljebb {max} óra (7 nap): a közeli határidő visz döntésre — messzi határidővel az ajánlat újra halasztható.", { max: s(ESCALATION_HOURS_MAX) }),
    hCross: T(lang, "Több kell, mint az emlékeztető késleltetése ({f} óra): különben az emlékeztető lejárt ajánlatról szólna.", { f: "{f}" }),
    hDays: T(lang, "= {d} nap", { d: "{d}" }),
    hDaysApprox: T(lang, "≈ {d} nap", { d: "{d}" }),
    fEmpty: T(lang, "Adj meg egy óraszámot (legalább {min}).", { min: s(ESCALATION_FOLLOWUP_HOURS_MIN) }),
    fNan: T(lang, "Egész óra kell (legalább {min}).", { min: s(ESCALATION_FOLLOWUP_HOURS_MIN) }),
    fLow: T(lang, "Legalább {min} óra: az emlékeztető az oldalon megjelent ajánlat UTÁN megy ki.", { min: s(ESCALATION_FOLLOWUP_HOURS_MIN) }),
    fCross: T(lang, "Kevesebb kell, mint az ajánlat érvényessége ({h} óra): különben az emlékeztető lejárt ajánlatról szólna.", { h: "{h}" }),
    fHint: T(lang, "Utána legfeljebb még {r} óra marad a döntésre.", { r: "{r}" }),
    fTight: T(lang, "Az emlékeztetőt {from} és {to} óra között küldjük: ha a késleltetés után legfeljebb {g} óra marad a lejáratig, egy éjszakára eső lead nem kapja meg.", { from: s(SEND_WINDOW.fromHour), to: s(SEND_WINDOW.toHour), g: s(24 - (SEND_WINDOW.toHour - SEND_WINDOW.fromHour)) }),
    daysOn: T(lang, "Csak a különböző napokon történt megnyitások számítanak: egy napon belül akárhány megnyitás egynek számít (telefon + gép ugyanaznap = 1)."),
    daysOff: T(lang, "Minden megnyitás számít — egy napon belül is (így a telefonos és a gépes megnyitás már kettő)."),
    onDays: T(lang, "Így fut: az ezután kiküldött levél −{o}% bemutatkozó kedvezményt ígér. A lead a {n}. (különböző napon történt) megnyitáskor (ha még nem vásárolt) −{p}% döntés-segítő ajánlatot kap az első díjból, {h} órára; ha {f} óra múlva sem vásárolt, egy emlékeztető levél megy ki ugyanerről (óránként küldjük, {from} és {to} óra között — az éjjel esedékes reggel {from} után megy).", { o: "{o}", n: "{n}", p: "{p}", h: "{h}", f: "{f}", from: s(SEND_WINDOW.fromHour), to: s(SEND_WINDOW.toHour) }),
    off: T(lang, "Kikapcsolva: nem keletkezik új döntés-segítő ajánlat. A lead a levelében ígért bemutatkozó kedvezménynél marad, bárhányszor nyitja meg."),
    on: T(lang, "Így fut: az ezután kiküldött levél −{o}% bemutatkozó kedvezményt ígér. A lead a {n}. megnyitáskor (ha még nem vásárolt) −{p}% döntés-segítő ajánlatot kap az első díjból, {h} órára; ha {f} óra múlva sem vásárolt, egy emlékeztető levél megy ki ugyanerről (óránként küldjük, {from} és {to} óra között — az éjjel esedékes reggel {from} után megy).", { o: "{o}", n: "{n}", p: "{p}", h: "{h}", f: "{f}", from: s(SEND_WINDOW.fromHour), to: s(SEND_WINDOW.toHour) }),
    example: T(lang, "Példa — {tier} csomag: {list} helyett {price} az első hónapra, utána listaáron.", { tier: "{tier}", list: "{list}", price: "{price}" }),
    bad: T(lang, "Az előnézet a hibás mező javítása után frissül."),
    sumOne: T(lang, "A mentés addig nem megy, amíg a jelölt mező hibás."),
    sumMany: T(lang, "A mentés addig nem megy, amíg a {k} jelölt mező hibás.", { k: "{k}" }),
    liveOut: T(lang, "A már kiküldött levelek a bennük ígért bemutatkozó kedvezményt tartják — az is, akinek a leadje még meg sem nyitotta. Az új −{o}% csak az ezután kiküldött levelekre vonatkozik.", { o: "{o}" }),
    live: T(lang, "Most {count} élő döntés-segítő ajánlat fut ({pcts}). Az a saját kedvezményét és lejáratát tartja — a változás csak az ezután kiadott ajánlatokra hat.", { count: "{count}", pcts: "{pcts}" }),
    liveF: T(lang, "Az emlékeztető késleltetése viszont a már futó ajánlatokra IS hat: a kiadás óta eltelt időből számol, és ha az ajánlat addigra lejár, nem megy ki emlékeztető."),
  };
  const data = {
    oMin: OUTREACH_PERCENT_MIN,
    oMax: OUTREACH_PERCENT_MAX,
    nMin: ESCALATION_THRESHOLD_MIN,
    nMax: ESCALATION_THRESHOLD_MAX,
    pMax: ESCALATION_PERCENT_MAX,
    hMin: ESCALATION_HOURS_MIN,
    hMax: ESCALATION_HOURS_MAX,
    fMin: ESCALATION_FOLLOWUP_HOURS_MIN,
    // The longest a due reminder can wait for the send window (the night gap, ADR-0287).
    nightGap: 24 - (SEND_WINDOW.toHour - SEND_WINDOW.fromHour),
    saved: cfg,
    live: { count: live.count, pcts: live.percents.map((p) => `−${p}%`).join(", ") },
    example: example ? { tier: example.label, list: example.list, fmtList: fmtHuf(example.list) } : null,
    msgs,
  };
  const field = (
    id: string,
    name: string,
    label: string,
    value: number,
    unit: string,
    opts: { gated: boolean; hint?: boolean; extra?: string },
  ): string =>
    `<div class="pr-field" id="f_${id}">
      <label class="pr-field__l" for="${id}">${esc(label)}</label>
      <div class="pr-input">
        <input id="${id}" name="${name}" inputmode="numeric" value="${esc(value)}"${opts.gated && !cfg.enabled ? " disabled" : ""}>
        <span class="pr-input__u">${esc(unit)}</span>
      </div>
      <div class="pr-ferr" id="e_${id}" role="alert"></div>${opts.extra ?? ""}${opts.hint ? `\n      <div class="pr-hint" id="h_${id}"></div>` : ""}
    </div>`;
  // L3-1 „C” (frozen plan, README ④): the distinct-days switch under the threshold. Its own
  // marker is NOT disabled, so the POST can tell "unticked" from "an older tab without it".
  const daysSwitch =
    `\n      <input type="hidden" name="esc_days_present" value="1">` +
    `\n      <label class="pr-esc__days small"><input type="checkbox" id="esc_days" name="esc_days"${cfg.distinctDays ? " checked" : ""}${cfg.enabled ? "" : " disabled"}> ${T(lang, "Csak a különböző napokon történt megnyitások számítanak")}</label>`;
  return `
        <section class="pr-esc pr2-pn${cfg.enabled ? "" : " is-off"}" id="pr-esc">
          <div class="pr2-pn__h"><h2>${T(lang, "Lead-ajánlatok")}</h2><span class="pill">${T(lang, "minden piacra érvényes")}</span></div>
          <p class="pr2-desc">${T(lang, "A kiküldött tervet megnyitó lead kedvezményei. A kedvezmények nem adódnak össze — mindig a legnagyobb él.")}</p>
          <input type="hidden" name="esc_present" value="1">
          <div class="pr-esc__sub"><b>${T(lang, "Bemutatkozó ajánlat")}</b> <span class="mut">— ${T(lang, "a kiküldött levél ígéri, az első megnyitástól él, határidő nélkül")}</span></div>
          <div class="con-edit-grid">
            ${field("out_p", "out_percent", T(lang, "Bemutatkozó kedvezmény (a levéllel jár)"), cfg.outreachPercent, "%", { gated: false, hint: true })}
          </div>
          <label class="pr-esc__head" style="margin-top:18px">
            <span class="con-sell"><input type="checkbox" id="esc_on" name="esc_on"${cfg.enabled ? " checked" : ""}><span class="con-sell__track"></span></span>
            <b>${T(lang, "Döntés-segítő (eszkalációs) ajánlat")}</b>
          </label>
          <div class="pr-esc__gated">
            <div class="con-edit-grid" style="margin-top:10px">
              ${field("esc_n", "esc_threshold", T(lang, "Hányadik megnyitásnál kapja"), cfg.threshold, T(lang, ". megnyitás"), { gated: true, hint: true, extra: daysSwitch })}
              ${field("esc_p", "esc_percent", T(lang, "Kedvezmény az első díjból"), cfg.percent, "%", { gated: true })}
              ${field("esc_h", "esc_hours", T(lang, "Az ajánlat érvényessége"), cfg.offerHours, T(lang, "óra"), { gated: true, hint: true })}
            </div>
            <div class="con-edit-grid" style="margin-top:12px">
              ${field("esc_f", "esc_followup", T(lang, "Emlékeztető levél a kiadás után"), cfg.followupHours, T(lang, "óra múlva"), { gated: true, hint: true })}
            </div>
          </div>
          <div class="pr-esc__preview" id="esc_preview"></div>
          <div class="pr-esc__live" id="esc_live" hidden></div>
          <script type="application/json" id="esc_data">${jsonForScript(data)}</script>
          <script>${ESCALATION_MONEY_JS}\n${ESCALATION_SECTION_JS}</script>
        </section>`;
}

// The browser half of the money rule travels WITH the script (adminViews.ts has the
// measured reason: a section rendered standalone never gets a page-level copy).
const ESCALATION_MONEY_JS = readFileSync(
  new URL("../../assets/runtime/cit-money.js", import.meta.url),
  "utf8",
);

/**
 * Live mirror of escalationConfigErrors() + the preview sentence. The server stays
 * the authority (POST re-validates); this only keeps the operator from submitting
 * a value the server will refuse, and tells what the saved value will DO.
 */
const ESCALATION_SECTION_JS = `(function(){
  // The script sits INSIDE the form, before its submit button is parsed.
  if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", init); return; }
  init();
  function init(){
  var D = JSON.parse(document.getElementById("esc_data").textContent), M = D.msgs, S = D.saved;
  var sec = document.getElementById("pr-esc"), form = sec.closest("form");
  var on = document.getElementById("esc_on"), days = document.getElementById("esc_days");
  var IN = {o: "out_p", n: "esc_n", p: "esc_p", h: "esc_h", f: "esc_f"};
  Object.keys(IN).forEach(function(k){ IN[k] = document.getElementById(IN[k]); });
  var GATED = ["n", "p", "h", "f"];
  var prev = document.getElementById("esc_preview"), live = document.getElementById("esc_live");
  var btn = form.querySelector("button[type=submit]"), sum = null;
  if (btn) { sum = document.createElement("span"); sum.className = "pr-esc__sum"; sum.setAttribute("role", "alert"); btn.parentNode.appendChild(sum); }
  function $(id){ return document.getElementById(id); }
  function fill(t, v){ return t.replace(/\\{(\\w+)\\}/g, function(_, k){ return v[k] != null ? v[k] : "{" + k + "}"; }); }
  // The ONE money rule (cit-money.js, embedded with this script), with no-break
  // spaces: a preview sentence must not wrap an amount into "7" / "240 Ft".
  function nb(t){ return String(t).replace(/ /g, "\\u00a0"); }
  function fmt(x){ return nb(CitMoney.formatMoney(x, "HUF", "hu")); }
  function norm(v){ return String(v).trim().replace(/\\s+/g, "").replace(/%$/, "").replace(",", "."); }
  function num(v){ var s = norm(v); if (s === "") return {err:"empty"}; if (!/^-?\\d+(\\.\\d+)?$/.test(s)) return {err:"nan"};
    var x = Number(s); if (x !== Math.floor(x)) return {err:"nan"}; return {v:x}; }
  function chk(r, lo, hi, m){ if (r.err === "empty") return m[0]; if (r.err) return m[1]; if (r.v < lo) return m[2]; if (hi != null && r.v > hi) return m[3]; return ""; }
  function price(p){ return D.example ? fmt(Math.floor(D.example.list * (100 - p) / 100)) : ""; }
  function render(){
    var en = on.checked;
    GATED.forEach(function(k){ IN[k].disabled = !en; }); days.disabled = !en; sec.classList.toggle("is-off", !en);
    $("h_esc_n").textContent = en ? (days.checked ? M.daysOn : M.daysOff) : "";
    var r = {}; Object.keys(IN).forEach(function(k){ r[k] = num(IN[k].value); });
    var e = {};
    e.o = chk(r.o, D.oMin, D.oMax, [M.oEmpty, M.oNan, M.oLow, M.oHigh]);
    var oV = e.o ? S.outreachPercent : r.o.v, pMin = oV + 1;
    // Disabled fields are not submitted: the stored numbers stand for them.
    var pV = en ? r.p : {v: S.percent};
    if (en) {
      e.n = chk(r.n, D.nMin, D.nMax, [M.nEmpty, M.nNan, M.nLow, M.nHigh]);
      e.p = chk(r.p, 1, D.pMax, [fill(M.pEmpty, {min: pMin}), fill(M.pNan, {min: pMin}), fill(M.pLow, {o: oV}), M.pHigh]);
      e.h = chk(r.h, D.hMin, D.hMax, [M.hEmpty, M.hNan, M.hLow, M.hHigh]);
      e.f = chk(r.f, D.fMin, null, [M.fEmpty, M.fNan, M.fLow, ""]);
    }
    // Cross ①: escalation % > intro % — also while switched off (its kept number counts).
    if (!e.o && !e.p && !pV.err && pV.v <= r.o.v) {
      if (en) e.p = fill(M.pLow, {o: r.o.v});
      e.o = fill(en ? M.oCross : M.oCrossOff, {p: pV.v});
    }
    // Cross ②: follow-up delay < validity.
    if (en && !e.h && !e.f && r.f.v >= r.h.v) { e.f = fill(M.fCross, {h: r.h.v}); e.h = fill(M.hCross, {f: r.f.v}); }
    var bad = 0;
    Object.keys(IN).forEach(function(k){
      var id = IN[k].id; $("f_" + id).classList.toggle("err", !!e[k]); $("e_" + id).textContent = e[k] || ""; if (e[k]) bad++;
    });
    // The submit button is shared with the free-trial section: each section posts its own
    // error count on the form, and the button stays off while ANY of them is non-zero.
    form.dataset.errEsc = String(bad);
    if (btn) btn.disabled = Object.keys(form.dataset).some(function(k){ return /^err/.test(k) && form.dataset[k] !== "0"; });
    if (sum) sum.textContent = bad === 1 ? M.sumOne : bad > 1 ? fill(M.sumMany, {k: bad}) : "";
    function ok(k){ return !e[k] && !r[k].err; }
    $("h_out_p").textContent = ok("o") && D.example ? fill(M.oHint, {tier: D.example.tier, list: nb(D.example.fmtList), price: price(r.o.v)}) : "";
    $("h_esc_h").textContent = en && ok("h") ? (r.h.v % 24 === 0 ? fill(M.hDays, {d: r.h.v / 24}) : fill(M.hDaysApprox, {d: String(Math.round(r.h.v / 2.4) / 10).replace(".", ",")})) : "";
    var rem = en && ok("h") && ok("f") ? r.h.v - r.f.v : null;
    $("h_esc_f").textContent = rem == null ? "" : fill(M.fHint, {r: rem}) + (rem <= D.nightGap ? " " + M.fTight : "");
    if (!en) { prev.className = "pr-esc__preview is-off"; prev.textContent = M.off; }
    else if (bad) { prev.className = "pr-esc__preview is-off"; prev.textContent = M.bad; }
    else {
      prev.className = "pr-esc__preview";
      var t = fill(days.checked ? M.onDays : M.on, {o: r.o.v, n: r.n.v, p: r.p.v, h: r.h.v, f: r.f.v});
      if (D.example) t += " " + fill(M.example, {tier: D.example.tier, list: nb(D.example.fmtList), price: price(r.p.v)});
      prev.textContent = t;
    }
    // What a save does to promises already made — only for the values that changed.
    var lines = [];
    if (ok("o") && r.o.v !== S.outreachPercent) lines.push(fill(M.liveOut, {o: r.o.v}));
    var escChanged = en !== S.enabled || (en && (days.checked !== S.distinctDays || ["n", "p", "h"].some(function(k){
      return ok(k) && r[k].v !== S[{n: "threshold", p: "percent", h: "offerHours"}[k]]; })));
    if (D.live.count > 0 && escChanged) lines.push(fill(M.live, {count: D.live.count, pcts: D.live.pcts}));
    if (D.live.count > 0 && en && ok("f") && r.f.v !== S.followupHours) lines.push(M.liveF);
    live.hidden = lines.length === 0;
    live.textContent = "";
    lines.forEach(function(l){ var p = document.createElement("p"); p.textContent = l; live.appendChild(p); });
  }
  function tidy(el){ var x = num(el.value); if (!x.err) el.value = x.v; render(); }
  on.addEventListener("change", render); days.addEventListener("change", render);
  Object.keys(IN).forEach(function(k){
    IN[k].addEventListener("input", render); IN[k].addEventListener("change", render);
    IN[k].addEventListener("blur", function(){ tidy(IN[k]); });
  });
  render();
  }
})();`;

/**
 * ADR-0342 — „Ingyenes próba”: the card-less trial's switch and length (ADR-0346: the coupon
 * moved to the ONE „Kupon” section below — couponSection),
 * the ADR-0285 „Lead-ajánlatok” pattern one to one. GLOBAL (every region page, saved with
 * whichever region's form is submitted). The bounds come from src/trial/config.ts — the
 * server re-validates on POST and refuses the WHOLE save on an invalid value; the script
 * only mirrors them. Disabled inputs are not submitted, so a switched-off section keeps the
 * stored numbers. A running trial keeps its own length (free_trial.trial_until is stamped
 * at the claim) and its coupon (minted at the start) — the notice says so, with the count.
 */
function freeTrialSection(lang: ReturnType<typeof consoleLang>, cfg: FreeTrialConfig, running: number): string {
  const s = String;
  const msgs = {
    dEmpty: T(lang, "Adj meg egy napszámot ({min}–{max}).", { min: s(FREE_TRIAL_DAYS_MIN), max: s(FREE_TRIAL_DAYS_MAX) }),
    dNan: T(lang, "Egész nap kell ({min}–{max}).", { min: s(FREE_TRIAL_DAYS_MIN), max: s(FREE_TRIAL_DAYS_MAX) }),
    dLow: T(lang, "Legalább {min} nap.", { min: s(FREE_TRIAL_DAYS_MIN) }),
    dHigh: T(lang, "Legfeljebb {max} nap.", { max: s(FREE_TRIAL_DAYS_MAX) }),
    on: T(lang, "Így fut: aki ezután próbát indít, {d} napig használja a saját oldalát {pkgArt} csomag moduljaival, kártya és fizetés nélkül.", { d: "{d}", pkgArt: "{pkgArt}" }),
    onCoupon: T(lang, "A kupont a lenti „Kupon” szekció adja, ugyanazt, mint a közvetlen vevőnek."),
    off: T(lang, "Kikapcsolva: új próba nem indítható. A már futó próbák a saját határidejükig futnak."),
    bad: T(lang, "Az előnézet a hibás mező javítása után frissül."),
    sumOne: T(lang, "A mentés addig nem megy, amíg az „Ingyenes próba” jelölt mezője hibás."),
    sumMany: T(lang, "A mentés addig nem megy, amíg az „Ingyenes próba” {k} jelölt mezője hibás.", { k: "{k}" }),
    runNone: T(lang, "Most nem fut próba."),
    run: T(lang, "Most {n} próba fut. Mindegyik megtartja a saját hosszát — a változás csak az ezután indított próbákra hat.", { n: "{n}" }),
  };
  const data = {
    dMin: FREE_TRIAL_DAYS_MIN,
    dMax: FREE_TRIAL_DAYS_MAX,
    saved: cfg,
    running,
    msgs,
  };
  const field = (id: string, name: string, label: string, value: number, unit: string): string =>
    `<div class="pr-field" id="f_${id}">
      <label class="pr-field__l" for="${id}">${esc(label)}</label>
      <div class="pr-input">
        <input id="${id}" name="${name}" inputmode="numeric" value="${esc(value)}"${cfg.enabled ? "" : " disabled"}>
        <span class="pr-input__u">${esc(unit)}</span>
      </div>
      <div class="pr-ferr" id="e_${id}" role="alert"></div>
    </div>`;
  return `
        <section class="pr-esc pr2-pn${cfg.enabled ? "" : " is-off"}" id="pr-trial">
          <div class="pr2-pn__h"><h2>${T(lang, "Ingyenes próba")} ${helpLink("console.free_trial")}</h2><span class="pill">${T(lang, "minden piacra érvényes")}</span></div>
          <p class="pr2-desc">${T(lang, "Kártya nélkül, a lead saját oldalán, a platform-címén, a beállított csomag moduljaival. A próbáért nem fizet, számla nem készül.")}</p>
          <input type="hidden" name="trial_present" value="1">
          <label class="pr-esc__head">
            <span class="con-sell"><input type="checkbox" id="trial_on" name="trial_on"${cfg.enabled ? " checked" : ""}><span class="con-sell__track"></span></span>
            <b>${T(lang, "Ingyenes próba indítható")}</b>
          </label>
          <div class="pr-esc__gated">
            <div class="con-edit-grid" style="margin-top:10px">
              ${field("trial_d", "trial_days", T(lang, "A próba hossza"), cfg.days, T(lang, "nap"))}
              ${trialPackageField(lang, cfg.package ?? null, cfg.enabled)}
            </div>
          </div>
          <div class="pr-esc__preview" id="trial_preview"></div>
          <div class="pr-esc__live" id="trial_live"></div>
          <script type="application/json" id="trial_data">${jsonForScript(data)}</script>
          <script>${FREE_TRIAL_SECTION_JS}</script>
        </section>`;
}

/** Live mirror of freeTrialConfigErrors() + the preview sentence (the server stays the authority). */
const FREE_TRIAL_SECTION_JS = `(function(){
  if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", init); return; }
  init();
  function init(){
  var D = JSON.parse(document.getElementById("trial_data").textContent), M = D.msgs, S = D.saved;
  var sec = document.getElementById("pr-trial"), form = sec.closest("form");
  var on = document.getElementById("trial_on");
  var IN = {d: document.getElementById("trial_d")};
  var PKG = document.getElementById("trial_pkg");
  var prev = document.getElementById("trial_preview"), live = document.getElementById("trial_live");
  var btn = form.querySelector("button[type=submit]"), sum = null;
  if (btn) { sum = document.createElement("span"); sum.className = "pr-esc__sum"; sum.setAttribute("role", "alert"); btn.parentNode.appendChild(sum); }
  function fill(t, v){ return t.replace(/\\{(\\w+)\\}/g, function(_, k){ return v[k] != null ? v[k] : "{" + k + "}"; }); }
  function norm(v){ return String(v).trim().replace(/\\s+/g, "").replace(/%$/, "").replace(",", "."); }
  function num(v){ var s = norm(v); if (s === "") return {err:"empty"}; if (!/^-?\\d+(\\.\\d+)?$/.test(s)) return {err:"nan"};
    var x = Number(s); if (x !== Math.floor(x)) return {err:"nan"}; return {v:x}; }
  function chk(r, lo, hi, m){ if (r.err === "empty") return m[0]; if (r.err) return m[1]; if (r.v < lo) return m[2]; if (r.v > hi) return m[3]; return ""; }
  function render(){
    var en = on.checked;
    IN.d.disabled = !en; if (PKG) PKG.disabled = !en; sec.classList.toggle("is-off", !en);
    var r = {d: num(IN.d.value)}, e = {};
    // Disabled fields are not submitted: the stored numbers stand for them, so only an
    // enabled section can be wrong.
    if (en) {
      e.d = chk(r.d, D.dMin, D.dMax, [M.dEmpty, M.dNan, M.dLow, M.dHigh]);
    }
    var bad = 0;
    Object.keys(IN).forEach(function(k){
      var id = IN[k].id; document.getElementById("f_" + id).classList.toggle("err", !!e[k]);
      document.getElementById("e_" + id).textContent = e[k] || ""; if (e[k]) bad++;
    });
    form.dataset.errTrial = String(bad);
    if (btn) btn.disabled = Object.keys(form.dataset).some(function(k){ return /^err/.test(k) && form.dataset[k] !== "0"; });
    if (sum) sum.textContent = bad === 1 ? M.sumOne : bad > 1 ? fill(M.sumMany, {k: bad}) : "";
    if (!en) { prev.className = "pr-esc__preview is-off"; prev.textContent = M.off; }
    else if (bad) { prev.className = "pr-esc__preview is-off"; prev.textContent = M.bad; }
    else {
      prev.className = "pr-esc__preview";
      // The article comes with the option (huArticle on the server), never bracketed in the sentence.
      var pk = PKG && PKG.selectedIndex >= 0 ? PKG.options[PKG.selectedIndex].getAttribute("data-art") : "";
      prev.textContent = fill(M.on, {d: r.d.v, pkgArt: pk}) + " " + M.onCoupon;
    }
    live.textContent = D.running > 0 ? fill(M.run, {n: D.running}) : M.runNone;
  }
  function tidy(el){ var x = num(el.value); if (!x.err) el.value = x.v; render(); }
  on.addEventListener("change", render);
  if (PKG) PKG.addEventListener("change", render);
  Object.keys(IN).forEach(function(k){
    IN[k].addEventListener("input", render); IN[k].addEventListener("change", render);
    IN[k].addEventListener("blur", function(){ tidy(IN[k]); });
  });
  render();
  }
})();`;

/**
 * ADR-0346 — „Kupon”: the ONE coupon everyone with admin access gets (owner 2026-10-09) —
 * a direct buyer at the first payment, a trial owner at the trial start; used once, on
 * anything. The ADR-0285 field pattern without a switch (0% = no coupon). GLOBAL like the
 * two sections above. A minted coupon keeps its percent and expiry — the notice says so,
 * with the count of unused ones out now.
 */
function couponSection(lang: ReturnType<typeof consoleLang>, cfg: CouponConfig, live: number): string {
  const s = String;
  const msgs = {
    pEmpty: T(lang, "Adj meg egy százalékot ({min}–{max}; a 0 azt jelenti, hogy nincs kupon).", { min: s(COUPON_PERCENT_MIN), max: s(COUPON_PERCENT_MAX) }),
    pNan: T(lang, "Egész százalék kell ({min}–{max}).", { min: s(COUPON_PERCENT_MIN), max: s(COUPON_PERCENT_MAX) }),
    pLow: T(lang, "Nem lehet negatív: a 0 azt jelenti, hogy nincs kupon."),
    pHigh: T(lang, "Legfeljebb {max}%: a 100% ingyenes első díj lenne, az már nem kupon.", { max: s(COUPON_PERCENT_MAX) }),
    dEmpty: T(lang, "Adj meg egy napszámot ({min}–{max}).", { min: s(COUPON_DAYS_MIN), max: s(COUPON_DAYS_MAX) }),
    dNan: T(lang, "Egész nap kell ({min}–{max}).", { min: s(COUPON_DAYS_MIN), max: s(COUPON_DAYS_MAX) }),
    dLow: T(lang, "Legalább {min} nap.", { min: s(COUPON_DAYS_MIN) }),
    dHigh: T(lang, "Legfeljebb {max} nap.", { max: s(COUPON_DAYS_MAX) }),
    on: T(lang, "Így fut: aki ezután admin-hozzáférést kap — az első fizetéssel vagy egy ingyenes próba indulásával —, egy −{p}% kupont kap. Egyszer használható, bármire: a próba folytatására vagy egy modulra, amelyik előbb jön. {d} napig érvényes: a fizetéstől, próbánál a próba utolsó napjától.", { p: "{p}", d: "{d}" }),
    none: T(lang, "0%: aki ezután admin-hozzáférést kap, kupont nem kap — sem az első fizetéskor, sem a próba indulásakor."),
    bad: T(lang, "Az előnézet a hibás mező javítása után frissül."),
    sumOne: T(lang, "A mentés addig nem megy, amíg a „Kupon” jelölt mezője hibás."),
    sumMany: T(lang, "A mentés addig nem megy, amíg a „Kupon” {k} jelölt mezője hibás.", { k: "{k}" }),
    liveNone: T(lang, "Most nincs kint fel nem használt kupon."),
    live: T(lang, "Most {n} fel nem használt kupon van kint. Mindegyik megtartja a saját kedvezményét és lejáratát — a változás csak az ezután kiadott kuponokra hat.", { n: "{n}" }),
  };
  const data = {
    pMin: COUPON_PERCENT_MIN,
    pMax: COUPON_PERCENT_MAX,
    dMin: COUPON_DAYS_MIN,
    dMax: COUPON_DAYS_MAX,
    saved: cfg,
    live,
    msgs,
  };
  const field = (id: string, name: string, label: string, value: number, unit: string): string =>
    `<div class="pr-field" id="f_${id}">
      <label class="pr-field__l" for="${id}">${esc(label)}</label>
      <div class="pr-input">
        <input id="${id}" name="${name}" inputmode="numeric" value="${esc(value)}">
        <span class="pr-input__u">${esc(unit)}</span>
      </div>
      <div class="pr-ferr" id="e_${id}" role="alert"></div>
    </div>`;
  return `
        <section class="pr-esc pr2-pn" id="pr-coupon">
          <div class="pr2-pn__h"><h2>${T(lang, "Kupon")}</h2><span class="pill">${T(lang, "minden piacra érvényes")}</span></div>
          <p class="pr2-desc">${T(lang, "Aki admin-hozzáférést kap, egy kupont kap: a közvetlen vevő az első fizetéskor, a próbázó a próba indulásakor. Fiókonként egy van, és egyszer használható.")}</p>
          <input type="hidden" name="coupon_present" value="1">
          <div class="con-edit-grid">
            ${field("cpn_p", "coupon_percent", T(lang, "Kedvezmény"), cfg.percent, "%")}
            ${field("cpn_d", "coupon_days", T(lang, "Érvényesség"), cfg.days, T(lang, "nap"))}
          </div>
          <div class="pr-esc__preview" id="coupon_preview"></div>
          <div class="pr-esc__live" id="coupon_live"></div>
          <script type="application/json" id="coupon_data">${jsonForScript(data)}</script>
          <script>${COUPON_SECTION_JS}</script>
        </section>`;
}

/** Live mirror of couponConfigErrors() + the preview sentence (the server stays the authority). */
const COUPON_SECTION_JS = `(function(){
  if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", init); return; }
  init();
  function init(){
  var D = JSON.parse(document.getElementById("coupon_data").textContent), M = D.msgs;
  var sec = document.getElementById("pr-coupon"), form = sec.closest("form");
  var IN = {p: document.getElementById("cpn_p"), d: document.getElementById("cpn_d")};
  var prev = document.getElementById("coupon_preview"), live = document.getElementById("coupon_live");
  var btn = form.querySelector("button[type=submit]"), sum = null;
  if (btn) { sum = document.createElement("span"); sum.className = "pr-esc__sum"; sum.setAttribute("role", "alert"); btn.parentNode.appendChild(sum); }
  function fill(t, v){ return t.replace(/\\{(\\w+)\\}/g, function(_, k){ return v[k] != null ? v[k] : "{" + k + "}"; }); }
  function norm(v){ return String(v).trim().replace(/\\s+/g, "").replace(/%$/, "").replace(",", "."); }
  function num(v){ var s = norm(v); if (s === "") return {err:"empty"}; if (!/^-?\\d+(\\.\\d+)?$/.test(s)) return {err:"nan"};
    var x = Number(s); if (x !== Math.floor(x)) return {err:"nan"}; return {v:x}; }
  function chk(r, lo, hi, m){ if (r.err === "empty") return m[0]; if (r.err) return m[1]; if (r.v < lo) return m[2]; if (r.v > hi) return m[3]; return ""; }
  function render(){
    var r = {p: num(IN.p.value), d: num(IN.d.value)}, e = {};
    e.p = chk(r.p, D.pMin, D.pMax, [M.pEmpty, M.pNan, M.pLow, M.pHigh]);
    e.d = chk(r.d, D.dMin, D.dMax, [M.dEmpty, M.dNan, M.dLow, M.dHigh]);
    var bad = 0;
    Object.keys(IN).forEach(function(k){
      var id = IN[k].id; document.getElementById("f_" + id).classList.toggle("err", !!e[k]);
      document.getElementById("e_" + id).textContent = e[k] || ""; if (e[k]) bad++;
    });
    form.dataset.errCoupon = String(bad);
    if (btn) btn.disabled = Object.keys(form.dataset).some(function(k){ return /^err/.test(k) && form.dataset[k] !== "0"; });
    if (sum) sum.textContent = bad === 1 ? M.sumOne : bad > 1 ? fill(M.sumMany, {k: bad}) : "";
    if (bad) { prev.className = "pr-esc__preview is-off"; prev.textContent = M.bad; }
    else if (r.p.v === 0) { prev.className = "pr-esc__preview is-off"; prev.textContent = M.none; }
    else { prev.className = "pr-esc__preview"; prev.textContent = fill(M.on, {p: r.p.v, d: r.d.v}); }
    live.textContent = D.live > 0 ? fill(M.live, {n: D.live}) : M.liveNone;
  }
  function tidy(el){ var x = num(el.value); if (!x.err) el.value = x.v; render(); }
  Object.keys(IN).forEach(function(k){
    IN[k].addEventListener("input", render); IN[k].addEventListener("change", render);
    IN[k].addEventListener("blur", function(){ tidy(IN[k]); });
  });
  render();
  }
})();`;

/**
 * MATCH cella — jóváhagyott terv ④ + ⑥ (`assets/design-refs/console/lead-list/`).
 *
 * ⛔ Három mért hiba egy cellában: (1) `toFixed` mindig PONTOT ad, magyar felületen hibás
 * alak; (2) a néma „–" nem mondta meg, MIÉRT nincs érték (109 lead); (3) a 0,85 a képlet
 * ALAPÉRTÉKE — 54 lead áll pontosan itt —, de a felület mért egyezésként mutatta.
 */
function confCell(c: number | null): string {
  const lang = consoleLang();
  if (c == null)
    return (
      `<span class="con-nomatch" title="${T(lang, "A gyűjtés nem talált portál-profilt ehhez a szálláshoz, ezért nincs mit összevetni.")}">` +
      `${T(lang, "nincs találat")}</span>`
    );
  const txt = esc(decimalText(c, lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  if (!isMatchBaseValue(c)) return txt;
  return (
    `<span class="con-basev" title="${T(lang, "A képlet ALAPÉRTÉKE: nincs mért egyezés, a pontszám a kiinduló súlyból jött.")}">` +
    `${txt}</span>`
  );
}

/** Build a query string from the current query with overrides applied. */
function qs(q: LeadQuery, over: Record<string, string | number | boolean | undefined>): string {
  // `defaulted` is a RENDER flag, not a filter — echoing it back would let a reload
  // claim "default filter" over a hand-picked query. `all` IS carried: that is what
  // keeps a cleared list cleared across a view switch.
  // `page` travels only when the caller names it (the pager): a sort, a filter, a view switch
  // or a chip starts from page 1 of its new match set (ADR-0613).
  const { defaulted: _defaulted, page: _page, ...rest } = q;
  const merged: Record<string, unknown> = { ...rest, ...over };
  if (merged.all === true) merged.all = "1";
  if (merged.all === false || merged.all == null) delete merged.all;
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(merged)) {
    // Multi-select columns are arrays → REPEAT the param, never stringify it
    // (a "a,b" value would silently filter to nothing when sorting).
    if (Array.isArray(v)) {
      for (const item of v) if (item) p.append(k, String(item));
    } else if (v != null && v !== "") {
      p.set(k, String(v));
    }
  }
  const s = p.toString();
  return s ? `?${s}` : "/leads";
}

/**
 * Sortable header link (toggles asc/desc).
 *
 * ⛔ Elek, 2026-09-12: the arrow only appeared on the ALREADY sorted column, so on an
 * unsorted list nothing said the header was clickable at all — measured, the link had
 * the same colour as the plain header text and no underline, leaving `cursor:pointer`
 * as the sole hint, and a phone has no cursor. A ten-column sort feature nobody can
 * see is not a feature. Every sortable header now carries a faint ↕ that turns into
 * the live ↑/↓ when it is the active sort.
 *
 * Sorting also resets to page 1: re-ordering 593 rows while staying on page 6 lands
 * the operator in the middle of a list they have not seen the start of.
 */
function sortHead(label: string, key: string, q: LeadQuery): string {
  const lang = consoleLang();
  // The EFFECTIVE sort, not just the one in the query: an untouched list is ordered
  // too ("legutóbb felmért elöl"), and while that lived only in a DB `order by`, all
  // ten arrows stood neutral on a page that claimed an order (Elek FK-003 Z1).
  const eff = effectiveLeadSort(q);
  const active = eff.key === key;
  const nextDir = active && eff.dir !== "asc" ? "asc" : "desc";
  const mark = active ? (eff.dir === "asc" ? "↑" : "↓") : "↕";
  return (
    `<a class="con-sorth${active ? " on" : ""}" href="${qs(q, { sort: key, dir: nextDir, page: undefined })}"` +
    ` title="${esc(T(lang, "Rendezés e szerint az oszlop szerint"))}">${esc(label)}` +
    `<span class="con-sorth__m" aria-hidden="true">${mark}</span></a>`
  );
}

/**
 * When the scrape recorded this player. DATE only in the cell (the column has to fit
 * next to ten others), the exact moment in the tooltip — the list is ordered by this
 * value, so the operator has to be able to check the order down to the minute when
 * two rows share a day.
 */
function surveyedCell(iso: string, lang: string): string {
  const d = iso.slice(0, 10);
  const exact = iso.slice(0, 16).replace("T", " ");
  return `<span title="${T(lang, "Felmérve: {when} (UTC)", { when: esc(exact) })}">${esc(d)}</span>`;
}

/**
 * The Terület VALUE as the operator may read it — ONE implementation, shared by the lead
 * list cell and the lead page's facts row.
 *
 * ⛔ WHY IT IS A FUNCTION AND NOT TWO COPIES: ADR-0143 taught this column to say the
 * STATE ("nincs besorolás") instead of the scrape key, and put the key in the tooltip —
 * but it taught only the LIST. The lead page kept its own one-liner, `esc(d.region)`, so
 * the same rule had two implementations and therefore two truths on two screens (Elek
 * FK-003b L15). A rule that lives in one place cannot drift out of the other.
 *
 * ⛔ NOT the raw key. `bs` / `_test` / `Balaton` are scrape-definition identifiers;
 * printed as a value they read as place names — and `Balaton` reads as a perfectly
 * ordinary one (Elek FK-003 H1). A missing classification is a STATE, so the surface
 * names the state; the id stays reachable as diagnostics, never as the label (ADR-0126).
 */
function areaValueHtml(
  r: { region: string; regionLabel: string; regionKnown: boolean },
  lang: string,
): string {
  return r.regionKnown
    ? esc(r.regionLabel)
    : `<span class="q-bad" title="${T(lang, "Ehhez a gyűjtési körhöz nincs felvett terület-rekord, ezért a területnek nincs neve. Belső azonosító: {id}", { id: esc(r.region) })}">${esc(unknownRegionLabel(lang))}</span>`;
}

/**
 * FOTÓK cella — jóváhagyott terv ⑤ (`assets/design-refs/console/lead-list/`).
 *
 * ⛔ A Google Places legfeljebb {@link PLACES_PHOTO_CAP} fotót ad vissza, tehát a 10 PLAFON,
 * nem darabszám — mérve 2026-09-14: 595 leadből **365-nek** pontosan 10, 168-nak 0, vagyis a
 * készlet 90 %-a a két szélsőértéken ül. A cella eddig darabszámként mutatta: „10" és „10
 * vagy több" két KÜLÖNBÖZŐ állítás, és a lista az elsőt mondta, miközben a másodikat tudta.
 */
function photoCell(n: number, sv: boolean): string {
  const lang = consoleLang();
  const cls = n >= 3 ? "q-good" : n >= 1 ? "q-mid" : "q-bad";
  const atCap = n >= PLACES_PHOTO_CAP;
  const cap = atCap
    ? `<span class="con-cap" title="${T(lang, "A Google Places legfeljebb {cap} fotót ad vissza — ez a felső korlát, nem a szállás fotóinak száma.", { cap: String(PLACES_PHOTO_CAP) })}">${T(lang, "plafon")}</span>`
    : "";
  return (
    `<span class="${cls}">${n}${atCap ? "+" : ""}</span>${cap}` +
    `${sv ? `<span class="sv">SV</span>` : ""}`
  );
}

function contactCell(c: string): string {
  const lang = consoleLang();
  const cls = c === "email" ? "q-good" : c === "none" ? "q-bad" : "q-mid";
  // The raw channel id is DATA, not copy — printed as-is it leaked English
  // ("none", "voice") into the Hungarian column (Elek lelet, 2026-09-04).
  const label =
    c === "email"
      ? T(lang, "e-mail")
      : c === "sms"
        ? "SMS"
        : c === "voice"
          ? T(lang, "telefon")
          : c === "none"
            ? T(lang, "nincs")
            : c;
  return `<span class="${cls}">${esc(label)}</span>`;
}

function sel(
  name: string,
  current: string | undefined,
  opts: [string, string][],
): string {
  // Auto-apply: choosing a value filters immediately (an operator should not have
  // to remember a second click — the missing click read as "the filter is broken").
  return `<select name="${name}" onchange="this.form.submit()">${opts
    .map(
      ([v, l]) =>
        `<option value="${esc(v)}"${(current ?? "") === v ? " selected" : ""}>${esc(l)}</option>`,
    )
    .join("")}</select>`;
}

/**
 * Qualification badge: icon + label. The icon carries the meaning at a glance in a
 * long list (no_site = the prime target). Inline SVG, never an emoji (§B).
 */
// A FUNCTION of the language (ADR-0067 ③): `label` is UI text, `cls`/`svg` are not.
const QUAL_META = (lang = "hu"): Record<string, { label: string; cls: string; svg: string }> => ({
  no_site: {
    label: T(lang, "nincs honlap"),
    cls: "qb-hot",
    // crossed-out globe
    svg: '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.5 2.5 2.5 13 0 16M12 4c-2.5 2.5-2.5 13 0 16"/><path d="M4 20 20 4" stroke-width="2.2"/>',
  },
  outdated: {
    label: T(lang, "elavult"),
    cls: "qb-warn",
    svg: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>', // clock
  },
  modern: {
    label: T(lang, "modern"),
    cls: "qb-ok",
    svg: '<path d="M4 12.5l5 5 11-11"/>', // check
  },
  unknown: {
    label: T(lang, "ismeretlen"),
    cls: "qb-mut",
    svg: '<circle cx="12" cy="12" r="8"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3 3.1v1.2"/><circle cx="12" cy="16.6" r=".6" fill="currentColor"/>',
  },
});

export function qualBadge(qualification: string | null | undefined): string {
  const m = QUAL_META(consoleLang())[qualification ?? "unknown"];
  if (!m) return `<span class="mut">–</span>`;
  return (
    `<span class="qbadge ${m.cls}" title="${esc(m.label)}">` +
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" ` +
    `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${m.svg}</svg>` +
    `${esc(m.label)}</span>`
  );
}

/** Badge for a disqualified lead (lifecycle, not website qualification). */
export function disqualifiedBadge(): string {
  const lang = consoleLang();
  return (
    `<span class="qbadge qb-off" title="${T(lang, "diszkvalifikálva")}">` +
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ` +
    `stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M8 12h8"/></svg>` +
    `${T(lang, "diszkvalifikálva")}</span>`
  );
}

/**
 * Column filter: a searchable MULTI-select in the table header. Ticking values
 * filters immediately (the popup submits the surrounding form), and the search box
 * narrows long option lists (regions grow with every new scrape area).
 * Hand-rolled, no dependency — same doctrine as the rest of the console.
 */
function colFilter(
  name: string,
  options: { value: string; label: string; count?: number }[],
  selected: string[] = [],
  /** The active filter's own sentence (`<Oszlop>: <feltétel>`), empty when idle. */
  summary = "",
  /** ADR-0613: past LEAD_FACET_INLINE_MAX options the list is fetched when the popup opens (this URL);
   *  the page carries only the ticked ones, so the form still submits them. */
  lazyHref = "",
): string {
  const lang = consoleLang();
  const on = selected.length;
  const shown = lazyHref ? options.filter((o) => selected.includes(o.value)) : options;
  const items = colFilterItems(name, shown, selected);
  // ⛔ KÉT JELENTÉS = KÉT ALAK (jóváhagyott terv ⑦). Ez a jelvény azt mondja, HÁNY értéket
  // pipált ki az operátor — kerek, kitöltött cián pötty. A `minFilter` küszöb-jelvénye
  // szögletes és `≥` jelet visel; eddig a kettő pixelre ugyanúgy nézett ki, vagyis az
  // „1+" (küszöb) és az „1" (egy kipipált érték) megkülönböztethetetlen volt.
  return `<span class="cf">
    <button type="button" class="cf-btn${on ? " on" : ""}" onclick="citCf(this)"
            aria-label="${on ? esc(summary) : T(lang, "szűrés")}"
            title="${on ? esc(summary) : T(lang, "Szűrés: hány értéket pipáltál ki")}"
            ${on ? `data-filter-summary="${esc(summary)}"` : ""}>
      ${ic("filter", 14)}${on ? `<i class="cf-count">${on}</i>` : ""}
    </button>
    <span class="cf-pop" hidden>
      ${options.length > 6 ? `<input type="text" class="cf-search" placeholder="${T(lang, "keresés…")}" oninput="citCfSearch(this)" onclick="event.stopPropagation()">` : ""}
      <span class="cf-list"${lazyHref ? ` data-cf-lazy="${esc(lazyHref)}" data-cf-err="${T(lang, "A lista nem töltődött be — nyisd meg újra.")}"` : ""}>${items}${
        lazyHref ? `<span class="cf-loading mut small">${T(lang, "Betöltés…")}</span>` : ""
      }</span>
      <span class="cf-hint mut small">${T(lang, "A kerek, cián jelvény azt mutatja, hány értéket pipáltál ki.")}</span>
    </span>
  </span>`;
}

/** The checkbox rows of one header filter — the popup's list, inline or fetched (ADR-0613). */
function colFilterItems(
  name: string,
  options: { value: string; label: string; count?: number }[],
  selected: string[],
): string {
  return options
    .map((o) => {
      const checked = selected.includes(o.value) ? " checked" : "";
      return (
        `<label class="cf-opt" data-label="${esc(o.label.toLowerCase())}">` +
        `<input type="checkbox" name="${esc(name)}" value="${esc(o.value)}"${checked} ` +
        `onchange="this.form.submit()">` +
        `<span>${esc(o.label)}</span>` +
        (o.count !== undefined ? `<span class="cf-count">${o.count}</span>` : "") +
        `</label>`
      );
    })
    .join("");
}

/**
 * Numeric "at least" filter in a header (photos, material, match).
 *
 * `step`/`max` exist because Match is a 0–1 score, not a count: an integer stepper
 * there would offer 1 and 2 as the only settings above zero, i.e. "perfect match" or
 * "impossible" — a control that cannot express the question the operator has.
 * `hint` names what the number means, inside the popup where the number is typed.
 */
function minFilter(
  name: string,
  value?: number,
  opts: { step?: string; max?: string; hint?: string; summary?: string } = {},
): string {
  const lang = consoleLang();
  // ⛔ KÜSZÖB-jelvény: SZÖGLETES, körvonalas, `≥` jellel — hogy egy pillantásra elváljon a
  // colFilter kerek DARABSZÁM-pöttyétől (jóváhagyott terv ⑦). A régi `1+` alak ugyanabban a
  // cián körben ült, mint a „egy értéket kipipáltam" jelzés: két jelentés, egy kép.
  // A szám a felület nyelvén (`0,05`-ös lépésű Match-küszöb magyarul vesszővel).
  const badge = value
    ? `<i class="cf-thresh">≥${esc(decimalText(value, lang))}</i>`
    : "";
  const summary = opts.summary ?? "";
  return `<span class="cf">
    <button type="button" class="cf-btn${value ? " on" : ""}" onclick="citCf(this)"
            aria-label="${value ? esc(summary) : "minimum"}"
            title="${value ? esc(summary) : T(lang, "Küszöb: legalább ennyi")}"
            ${value ? `data-filter-summary="${esc(summary)}"` : ""}>
      ${ic("filter", 14)}${badge}
    </button>
    <span class="cf-pop" hidden>
      <label class="cf-opt" style="gap:6px">${T(lang, "legalább")}
        <input type="number" name="${esc(name)}" min="0"${opts.max ? ` max="${esc(opts.max)}"` : ""}${
          opts.step ? ` step="${esc(opts.step)}"` : ""
        } value="${value ?? ""}" style="width:70px"
               onchange="this.form.submit()" onclick="event.stopPropagation()"></label>
      ${opts.hint ? `<span class="cf-hint mut small">${esc(opts.hint)}</span>` : ""}
      <span class="cf-hint mut small">${T(lang, "A szögletes, „≥” jeles jelvény alsó határt jelent, nem darabszámot.")}</span>
    </span>
  </span>`;
}

/**
 * Display text for one filter option code, per column — the same wording the CELL
 * of that column prints. Fed to `filterSummary()` so the summary sentence and the
 * cells speak one language.
 */
function leadOptionLabel(
  column: LeadColumnKey,
  code: string,
  regionLabels: Map<string, string>,
  lang: string,
): string {
  // The empty bucket = leads whose scrape area has no `region` record. It is ONE
  // option, not one per raw key: `bs` and `_test` are not two places, they are two
  // unregistered scrape definitions, and the operator's question is the same for both.
  if (column === "region") return code === "" ? unknownRegionLabel(lang) : (regionLabels.get(code) ?? code);
  if (column === "country" || column === "city") {
    return code === "" ? T(lang, "ismeretlen") : code;
  }
  if (column === "qualification") {
    return (
      { no_site: T(lang, "nincs honlap"), outdated: T(lang, "elavult"), modern: T(lang, "modern") }[
        code
      ] ?? T(lang, "ismeretlen")
    );
  }
  if (column === "contact") {
    return (
      { email: T(lang, "e-mail"), sms: "SMS", voice: T(lang, "telefon"), none: T(lang, "nincs") }[
        code
      ] ?? code
    );
  }
  // A MOCK oszlop szava a REGISZTERBŐL — se a cella, se a szűrő-opció, se a szűrő-mondat
  // nem írhat nyers adatbázis-értéket (jóváhagyott terv ③).
  if (column === "mock") return mockOptionLabel(code, lang);
  return code;
}

/**
 * ` title="4 mockból: 1 jóváhagyva, 3 elutasítva"` — only when the lead has more than one
 * mock. The cell prints the strongest state; this says what else exists, so a rejected
 * sibling is not hidden, just not the headline.
 */
function mockBreakdownTitle(byStatus: Readonly<Record<string, number>> | undefined, lang: string): string {
  if (!byStatus) return "";
  const total = Object.values(byStatus).reduce((a, b) => a + b, 0);
  if (total < 2) return "";
  const order = [...MOCK_STATE_PRECEDENCE, ...Object.keys(byStatus).filter((s) => !MOCK_STATE_PRECEDENCE.includes(s))];
  const parts = order
    .filter((s) => byStatus[s])
    .map((s) => `${byStatus[s]} ${mockStatusLabel(s, lang)}`)
    .join(", ");
  return ` title="${esc(T(lang, "{n} mockból: {list}", { n: total, list: parts }))}"`;
}

// One collator each, built once: `localeCompare` builds a new one per call — sorting 16 000
// settlement options took ~0,5 s of every page (ADR-0613). Same order by definition (ECMA-402).
const FACET_HU = new Intl.Collator("hu");
const FACET_DEFAULT = new Intl.Collator();
/** A header filter's options: value, the label the cell prints, and the live count over the match set. */
type FacetOpt = { value: string; label: string; count?: number };
/** The multi-select header filters (their options are built from the whole match set). */
export type LeadFacetKey = "region" | "country" | "city" | "qualification" | "contact" | "mock";
export const LEAD_FACET_KEYS: readonly LeadFacetKey[] = ["region", "country", "city", "qualification", "contact", "mock"];
/**
 * ADR-0613: a filter with more options than this does not ship them in the page — measured
 * 2026-12-14 in production: 6 582 settlements ≈ 1,1 MB of checkbox rows on every page of the list.
 * The popup fetches them (`/leads/options`) when it opens; the ticked ones stay on the page.
 */
export const LEAD_FACET_INLINE_MAX = 300;
/** Name-search suggestions shipped in the page (the search itself is server-side, over every lead). */
const LEAD_NAME_SUGGEST_MAX = 500;

/** Every header filter's options with live counts over `matched` — ONE builder for the page and `/leads/options`. */
function leadFacets(
  matched: LeadListRow[],
  lang: string,
  textRank?: LeadListResult["textRank"],
): { regionLabels: Map<string, string>; opts: Record<LeadFacetKey, FacetOpt[]> } {
  // The option counts read the whole MATCH SET, not the page (ADR-0613): they describe what
  // the filter would match across the stock, not what one page happens to render.
  // Keyed by the column's OWN cell value (not the row field): an unregistered area's
  // cell is the empty bucket, so an entry under its raw key would be unreachable —
  // and the guard reads the same `cell()` when it checks the summary against the rows.
  const regionLabels = new Map(
    matched
      .filter((r) => r.regionKnown)
      .map((r) => [String(LEAD_COLUMNS.region.cell(r)), r.regionLabel]),
  );
  // Options come from the DATA where the set is open (regions), from the domain
  // where it is closed (qualification/contact/mock) — with live counts either way.
  const countBy = (pick: (r: LeadListRow) => string) => {
    const m = new Map<string, number>();
    for (const r of matched) m.set(pick(r), (m.get(pick(r)) ?? 0) + 1);
    return m;
  };
  const regionCounts = countBy((r) => String(LEAD_COLUMNS.region.cell(r)));
  const countryCounts = countBy((r) => r.country ?? "");
  const cityCounts = countBy((r) => r.city ?? "");
  const qualCounts = countBy((r) => r.qualification ?? "unknown");
  const contactCounts = countBy((r) => r.contact);
  // Counted over every mark the MOCK cell prints (state + „✓ kiküldve”), the same set
  // its filter tests — a sent lead counts under its state AND under „kiküldve”.
  const mockCounts = new Map<string, number>();
  for (const r of matched) for (const t of LEAD_COLUMNS.mock.tags!(r)) mockCounts.set(t, (mockCounts.get(t) ?? 0) + 1);

  // Area OPTIONS carry the human area name, the VALUE stays the id (that is what the
  // filter and the guard compare) — the column used to print four shapes of the same
  // thing because the id was the label. The unclassified bucket sorts last, like the
  // "ismeretlen" option of country/city.
  const regionOpts = [...regionCounts.keys()]
    .sort((a, b) =>
      a === "" ? 1 : b === "" ? -1 : FACET_HU.compare(regionLabels.get(a) ?? a, regionLabels.get(b) ?? b),
    )
    .map((v) => ({
      value: v,
      label: leadOptionLabel("region", v, regionLabels, lang),
      count: regionCounts.get(v),
    }));

  // country/city option sets are OPEN (they grow with every scrape) → build from data.
  // The empty-string bucket = leads whose scrape carried no country/city yet.
  // ADR-0613: ordered through the snapshot's cached collation rank when there is one (the column's
  // own Hungarian order; 16 000 settlements sorted per request were ~0,15 s), else by a collator.
  const facetOpts = (counts: Map<string, number>, rank?: ReadonlyMap<string, number>) =>
    [...counts.keys()]
      .sort((a, b) =>
        a === "" ? 1 : b === "" ? -1 : rank ? (rank.get(a) ?? 0) - (rank.get(b) ?? 0) : FACET_DEFAULT.compare(a, b),
      )
      .map((v) => ({ value: v, label: v === "" ? T(lang, "ismeretlen") : v, count: counts.get(v) }));
  const countryOpts = facetOpts(countryCounts, textRank?.("country"));
  const cityOpts = facetOpts(cityCounts, textRank?.("city"));
  const opt = (values: [string, string][], counts: Map<string, number>): FacetOpt[] =>
    values.map(([value, label]) => ({ value, label, count: counts.get(value) ?? 0 }));
  return {
    regionLabels,
    opts: {
      region: regionOpts,
      country: countryOpts,
      city: cityOpts,
      qualification: opt(
        [["no_site", T(lang, "nincs honlap")], ["outdated", T(lang, "elavult")], ["modern", T(lang, "modern")], ["unknown", T(lang, "ismeretlen")]],
        qualCounts,
      ),
      contact: opt([["email", T(lang, "e-mail")], ["sms", "SMS"], ["voice", T(lang, "telefon")], ["none", T(lang, "nincs")]], contactCounts),
      // ⛔ A felirat a REGISZTERBŐL jön, nem kézzel újraírt listából: a szűrő így
      // szerkezetileg nem tud olyan állapotot megnevezni, amit a cella másképp ír.
      mock: opt(MOCK_FILTER_OPTIONS.map((s) => [s, mockOptionLabel(s, lang)] as [string, string]), mockCounts),
    },
  };
}

/** `/leads/options?col=<facet>&<the list's query>` — the full checkbox list of one header filter (ADR-0613). */
export function leadFacetOptionsHtml(result: LeadListResult, q: LeadQuery, col: LeadFacetKey): string {
  const lang = consoleLang();
  const selected = ((q as Record<string, unknown>)[col] as string[] | undefined) ?? [];
  return colFilterItems(col, leadFacets(result.matched, lang, result.textRank).opts[col], selected);
}

export function leadsPage(result: LeadListResult, q: LeadQuery = {}): string {
  const lang = consoleLang();
  const { rows: listRows, matched, counts, paging } = result;
  const disqView = q.disqualified === "1";
  const { regionLabels, opts: facet } = leadFacets(matched, lang, result.textRank);
  // ADR-0613: a long option list is fetched by the popup, with the same query the page has.
  const lazy = (col: LeadFacetKey) => {
    if (facet[col].length <= LEAD_FACET_INLINE_MAX) return "";
    const rest = qs(q, {});
    return `/leads/options?col=${col}${rest.startsWith("?") ? `&${rest.slice(1)}` : ""}`;
  };

  // The whole table lives in ONE GET form: every header control submits it, so
  // filters combine instead of replacing each other. The form travels sort, `all` and the
  // view switch — NOT the page: a changed filter starts from page 1 of its new match set (ADR-0613).
  const hidden =
    (q.sort ? `<input type="hidden" name="sort" value="${esc(q.sort)}">` : "") +
    (q.dir ? `<input type="hidden" name="dir" value="${esc(q.dir)}">` : "") +
    // `all` travels with the FORM too, not just with the toolbar links. Measured
    // 2026-09-12: from a cleared list (593), setting a header filter dropped `all=1`
    // — harmless while the filter was set, but CLEARING that number then had nothing
    // left in the query, so the default filter silently came back. Same silent loss
    // as Elek FK-003 ①, through the other door.
    (q.all ? `<input type="hidden" name="all" value="1">` : "") +
    (disqView ? `<input type="hidden" name="disqualified" value="1">` : "");

  // ── What is filtering, said in the filtered column's own words ──────────────
  // The sentence is BUILT from the registry entry that also runs the predicate, so
  // it cannot promise "min. 1 kép" while the filter sits on another column.
  const activeFilters = LEAD_FILTERS.map((f) => ({ f, v: filterValue(q, f) })).filter(
    (x): x is { f: LeadFilterDef; v: string | string[] | number } => x.v !== undefined,
  );
  // ⛔ A SZŰRŐ MONDATA NEM TŰNT EL A TERVVEL — ÁTKÖLTÖZÖTT ODA, AHOL A SZŰRŐ VAN.
  // A cím alatti összefoglaló sort a tulaj kivetette (ADR-0188), de a mondat MAGA a
  // kötés a felirat és a predikátum között: ugyanabból a regiszterből születik, amelyik
  // a szűrést futtatja, ezért nem tud olyan oszlopot ígérni, amit nem olvas
  // (`feedback_label_must_derive_from_predicate`). Most az ADOTT OSZLOP tölcsér-gombján
  // ül — elemleírásként és `data-filter-summary` horogként —, tehát ott olvasható, ahol
  // a kérdés felmerül, és ott mérhető, ahol a szűrő dolgozik.
  const summaryByColumn = new Map<LeadColumnKey, string>(
    activeFilters.map(({ f, v }) => [
      f.column,
      filterSummary(f, v, (col, code) => leadOptionLabel(col, code, regionLabels, lang), lang),
    ]),
  );

  // ── View switch that CARRIES the operator's state ───────────────────────────
  // Going "diszkvalifikáltak ▸" and back used to drop the query, so a cleared list
  // (593 rows) silently snapped back to the default 260 with no word said. The
  // explicit query travels both ways; the injected default does not travel (it is
  // re-derived on arrival, which is the same state, not a lost one).
  const carried: LeadQuery = q.defaulted
    ? { sort: q.sort, dir: q.dir, all: q.all }
    : { ...q };
  const switchHref = qs(carried, { disqualified: disqView ? undefined : "1" });
  const clearHref = qs(
    { sort: q.sort, dir: q.dir },
    { disqualified: disqView ? "1" : undefined, all: disqView ? undefined : "1" },
  );

  // ── A cím sora viszi a két kiutat ───────────────────────────────────────────
  // ⛔ A cím ALATTI két szöveg-blokk (számláló-sor + szűrő/sorrend-mondat) KIKERÜLT
  // (tulajdonosi döntés 2026-09-19, ADR-0188). A linkek megmaradnak — a „Szűrők törlése"
  // maga is ÁLLÍTÁS: csak akkor van ott, ha fut szűrő, és el is tudja vinni onnan.
  // Lead-állomány card number (2026-11-12): say which number this list is, and how to leave it.
  const stockBanner = q.stock
    ? `<p class="ls-flt" data-stock-filter><span>${esc(stockFilterLabel(q.stock, q.stockDays ?? null, lang))}</span>` +
      `<a class="small" href="/leads">${esc(T(lang, "Szűrés törlése"))}</a>` +
      `<a class="small" href="/?days=${esc(q.stockDays ?? "0")}#lead-stock">${esc(T(lang, "◂ vissza az Irányítópultra"))}</a></p>`
    : "";
  const headLinks = `<span class="con-leadhead__sp">
    ${activeFilters.length ? `<a class="small" href="${clearHref}" data-clear-filters>${T(lang, "Szűrők törlése")}</a>` : ""}
    <a class="small" href="${switchHref}">${
      disqView ? T(lang, "◂ aktív leadek") : T(lang, "diszkvalifikáltak ▸")
    }</a>
  </span>`;

  // ── Hány sorból hány, EGY sorban, a tábla ALATT — és a lapozó (ADR-0613) ─────────
  // ⛔ A leszűkített lista nem látszhat a teljes készletnek: a `/leads` alapból SZŰR,
  // és ha semmi nem mondja ki, az operátor a szűrtet hiszi összesnek. Ez a sor tehát nem
  // díszítés — ez az egyetlen hely, ahol a MEDENCE mérete elhangzik, és ezért a szűrt
  // számmal EGYÜTT áll, nem külön mondatban (`feedback_two_divisors…`).
  // ADR-0613 (tulaj 2026-12-14 „így használhatatlan”): a lap egyszerre LEAD_PAGE_SIZE sort küld;
  // a mondat azt is kimondja, hányadiktól hányadikig látszik. A lapozó a konzol meglévő
  // `ctbl-pager` mintája (Bizonylatok): sima linkek, JS nélkül is működik, az URL őrzi a lapot.
  const poolSize = disqView ? counts.disqualified : counts.active;
  const firstShown = counts.matching === 0 ? 0 : (paging.page - 1) * paging.pageSize + 1;
  const lastShown = Math.min(paging.page * paging.pageSize, counts.matching);
  const range = { from: firstShown, to: lastShown, n: counts.matching, total: poolSize };
  const countsText = counts.matching === 0
    ? disqView
      ? T(lang, "0 találat — {total} diszkvalifikált közül.", range)
      : T(lang, "0 találat — {total} aktív lead közül.", range)
    : activeFilters.length
    ? disqView
      ? T(lang, "{from}–{to}. sor a {n} találatból — {total} diszkvalifikált közül.", range)
      : T(lang, "{from}–{to}. sor a {n} találatból — {total} aktív lead közül.", range)
    : T(lang, "{from}–{to}. sor, összesen {n}.", range);
  const pageHref = (n: number) => esc(qs(q, { page: n > 1 ? n : undefined }));
  const nums: (number | "…")[] = [];
  if (paging.pageCount <= 9) {
    for (let i = 1; i <= paging.pageCount; i++) nums.push(i);
  } else {
    const lo = Math.max(2, paging.page - 2);
    const hi = Math.min(paging.pageCount - 1, paging.page + 2);
    nums.push(1);
    if (lo > 2) nums.push("…");
    for (let i = lo; i <= hi; i++) nums.push(i);
    if (hi < paging.pageCount - 1) nums.push("…");
    nums.push(paging.pageCount);
  }
  const pagerNav =
    paging.pageCount <= 1
      ? ""
      : `<span class="ctbl-pager__nav">${
          paging.page > 1
            ? `<a href="${pageHref(paging.page - 1)}" rel="prev">◀ ${T(lang, "Előző")}</a>`
            : `<span class="off">◀ ${T(lang, "Előző")}</span>`
        }${nums
          .map((n) =>
            n === "…"
              ? `<span class="gap">…</span>`
              : n === paging.page
                ? `<span class="cur" aria-current="page">${n}</span>`
                : `<a href="${pageHref(n)}">${n}</a>`,
          )
          .join("")}${
          paging.page < paging.pageCount
            ? `<a href="${pageHref(paging.page + 1)}" rel="next">${T(lang, "Következő")} ▶</a>`
            : `<span class="off">${T(lang, "Következő")} ▶</span>`
        }</span>`;
  const countsLine = `<nav class="ctbl-pager con-leadpager" aria-label="${T(lang, "Lapozás")}">
    <span class="ctbl-pager__cnt con-leadcount" data-lead-counts>${countsText}</span>${pagerNav}</nav>`;

  // ── EGYSOROS FEJLÉC (ADR-0188) ──────────────────────────────────────────────
  // ⛔ A 11 fejléc-„?" gomb MEGSZŰNT (tulajdonosi döntés 2026-09-19: „minek ennyi
  // kérdőjel"). A jelentés nem veszett el: a `title` marad az egérnek, és a jelmagyarázat
  // a cím melletti EGYETLEN „?"-ből nyílik felugró ablakként — érintőképernyőn is, ami az
  // eredeti indok volt a fejléc-gombokra. A fejléc így EGY sor, nem kettő.
  //
  // `data-col` a guard horga: ezen köti össze a szűrő mondatát azokkal a cellákkal,
  // amelyekről állít valamit. A numerikus oszlopok `num` osztályt kapnak, hogy a fejléc
  // a számokkal EGY oldalra igazodjon (eddig a felirat balra, az érték jobbra állt).
  const sum = (key: LeadColumnKey) => summaryByColumn.get(key) ?? "";
  const th = (key: LeadColumnKey, inner: string) =>
    `<th data-col="${key}"${LEAD_COLUMNS[key].numeric ? ` class="num"` : ""} title="${esc(columnMeaning(key, lang))}">` +
    `<span class="con-th">${inner}</span></th>`;

  const head = `<thead><tr>
    ${th(
      "name",
      `${sortHead(columnLabel("name", lang), "name", q)}
      <span class="cf">
        <button type="button" class="cf-btn${q.name ? " on" : ""}" onclick="citCf(this)"
                aria-label="${q.name ? esc(sum("name")) : T(lang, "név-keresés")}"
                title="${q.name ? esc(sum("name")) : T(lang, "név-keresés")}"
                ${q.name ? `data-filter-summary="${esc(sum("name"))}"` : ""}>
          ${ic("zoom", 14)}${q.name ? `<i class="cf-count">1</i>` : ""}
        </button>
        <span class="cf-pop" hidden>
          <input type="text" name="name" list="leadNames" value="${esc(q.name ?? "")}"
                 placeholder="${T(lang, "név…")}" onchange="this.form.submit()" onclick="event.stopPropagation()">
        </span>
      </span>`,
    )}
    ${th("surveyed", sortHead(columnLabel("surveyed", lang), "surveyed", q))}
    ${th("region", `${sortHead(columnLabel("region", lang), "region", q)} ${colFilter("region", facet.region, q.region ?? [], sum("region"), lazy("region"))}`)}
    ${th("country", `${sortHead(columnLabel("country", lang), "country", q)} ${colFilter("country", facet.country, q.country ?? [], sum("country"), lazy("country"))}`)}
    ${th("city", `${sortHead(columnLabel("city", lang), "city", q)} ${colFilter("city", facet.city, q.city ?? [], sum("city"), lazy("city"))}`)}
    ${th(
      "qualification",
      `${sortHead(columnLabel("qualification", lang), "qualification", q)} ${colFilter(
        "qualification",
        facet.qualification,
        q.qualification ?? [],
        sum("qualification"),
        lazy("qualification"),
      )}`,
    )}
    ${th("photos", `${sortHead(columnLabel("photos", lang), "photos", q)} ${minFilter("minPhotos", q.minPhotos, { summary: sum("photos") })}`)}
    ${th("material", `${sortHead(columnLabel("material", lang), "material", q)} ${minFilter("minMaterial", q.minMaterial, { summary: sum("material") })}`)}
    ${th(
      "match",
      `${sortHead(columnLabel("match", lang), "match", q)} ${minFilter("minMatch", q.minMatch, {
        step: "0.05",
        max: "1",
        // ⛔ A SZÓ, AMIT A CELLA ÍR — nem egy másik jelölés. A Match-cella „nincs találat”-ot
        // ír (`confCell`), a szűrő súgója viszont „(–)”-t mondott: két név ugyanarra az
        // állapotra, egy képernyőn. A kézikönyv a súgóból vette át, és vele együtt tévedett.
        hint: T(lang, "0 és 1 között; a „nincs találat” sorok kiesnek"),
        summary: sum("match"),
      })}`,
    )}
    ${th(
      "contact",
      `${sortHead(columnLabel("contact", lang), "contact", q)} ${colFilter(
        "contact",
        facet.contact,
        q.contact ?? [],
        sum("contact"),
        lazy("contact"),
      )}`,
    )}
    ${th(
      "mock",
      `${sortHead(columnLabel("mock", lang), "mock", q)} ${colFilter(
        "mock",
        facet.mock,
        q.mock ?? [],
        sum("mock"),
        lazy("mock"),
      )}`,
    )}
  </tr></thead>`;

  // Cells carry `data-col` and the RAW comparable value they stand for, so "does the
  // filter's promise hold for the column it names" is measurable on the real page.
  // `data-tags` = every mark a multi-mark cell prints (MOCK: state + „kiküldve”) — what
  // its filter tests, so the guard measures the same set.
  const td = (key: LeadColumnKey, r: LeadListRow, cls: string, inner: string) => {
    const tags = LEAD_COLUMNS[key].tags;
    return `<td data-col="${key}" data-v="${esc(String(LEAD_COLUMNS[key].cell(r)))}"${
      tags ? ` data-tags="${esc(tags(r).join(" "))}"` : ""
    }${cls ? ` class="${cls}"` : ""}>${inner}</td>`;
  };

  const bodyRows = listRows.length
    ? listRows
        .map(
          (r) => `<tr>
        ${td("name", r, "", `<a href="/lead/${esc(r.id)}">${esc(r.name)}</a>${clientBadges(r, lang)}`)}
        ${td("surveyed", r, "small mut", surveyedCell(r.surveyedAt, lang))}
        ${td("region", r, "small mut", areaValueHtml(r, lang))}
        ${td("country", r, "small", r.country ? esc(r.country) : `<span class="mut" title="${T(lang, "A gyűjtés nem hozott országot.")}">–</span>`)}
        ${td("city", r, "small", r.city ? esc(r.city) : `<span class="mut" title="${T(lang, "A gyűjtés nem hozott települést.")}">–</span>`)}
        ${td("qualification", r, "", r.lifecycle === "disqualified" ? disqualifiedBadge() : qualBadge(r.qualification))}
        ${td("photos", r, "num", photoCell(r.photos, r.streetView))}
        ${td("material", r, "num mut", String(r.material || "–"))}
        ${td("match", r, "num", confCell(r.matchConfidence))}
        ${td("contact", r, "small", contactCell(r.contact))}
        ${td(
          "mock",
          r,
          "",
          `${
            r.mockArtifact
              ? // A SZÍN az adatbázis-értékből (osztálynév), a SZÖVEG a regiszterből —
                // a gépi horog megmarad, az operátor magyarul olvas (jóváhagyott terv ③).
                // Több mocknál az elemleírás kimondja, mi van még (a cella a legerősebbet írja).
                `<span class="pill ${esc(r.mockArtifact.status)}"${mockBreakdownTitle(r.mockArtifact.byStatus, lang)}>${esc(mockStatusLabel(r.mockArtifact.status, lang))}</span>`
              : `<span class="mut small">${esc(mockStatusLabel("none", lang))}</span>`
          }${
            r.outreachSentAt
              ? `<br><span class="pill approved" style="margin-top:4px;display:inline-block" title="${esc(outreachSentTitle(r.outreachSentAt, r.outreachChannels, lang))}">${esc(mockSentLabel(lang))}</span>`
              : ""
          }`,
        )}</tr>`,
        )
        .join("")
    : `<tr><td colspan="${Object.keys(LEAD_COLUMNS).length}" class="mut" style="padding:24px">${T(lang, "Nincs a szűrőnek megfelelő lead.")}
        <a href="${clearHref}">${T(lang, "Szűrők törlése")}</a></td></tr>`;

  // Autocomplete source for the name search: names of the match set, capped (ADR-0613) — the
  // search itself runs over the whole stock on the server; 90 000 <option>s were ~3 MB of every page.
  const suggest = new Set<string>();
  for (const r of matched) {
    if (suggest.size >= LEAD_NAME_SUGGEST_MAX) break;
    suggest.add(r.name);
  }
  const nameList = `<datalist id="leadNames">${[...suggest].map((n) => `<option value="${esc(n)}">`).join("")}</datalist>`;

  const title = disqView ? T(lang, "Diszkvalifikált leadek") : T(lang, "Aktív leadek");

  // ⛔ TELEFONON A TÁBLA OLDALRA GÖRGET, és ezt KI KELL MONDANI (jóváhagyott terv ⑩).
  // Mérve 390 px-en: a 11 oszlopból 3 látszott, 750 px lógott túl, és SEMMI nem jelezte,
  // hogy a többi oszlop ott van. A NÉV oszlop tapad, hogy minden érték mellett látszódjon,
  // MELYIK leadről szól — ezt a mondat is kimondja.
  const scrollHint = `<p class="con-scrollhint"><span aria-hidden="true">⇄</span>
    ${T(lang, "Oldalra görgetve jön a többi oszlop — a Név oszlop közben a helyén marad.")}</p>`;

  // ── A LAP (ADR-0188) ────────────────────────────────────────────────────────
  // Cím + EGYETLEN „?" + a két kiút-link, aztán AZONNAL a tábla. Se lapozó (se fent, se
  // lent), se jelmagyarázat-sáv, se számláló-blokk, se szűrő/sorrend-mondat: a szűrő
  // tényét a fejléc cián jelvénye és a „Szűrők törlése" link viszi, a sorrendet a
  // rendező oszlop nyila, a darabszámot EGY sor a tábla alatt.
  const body = `<div class="panel">
    <div class="con-leadhead">
      <h2>${esc(title)}</h2>
      <button type="button" class="con-helpq" id="leadLegendBtn" aria-haspopup="dialog"
              aria-controls="leadLegend" aria-expanded="false"
              aria-label="${T(lang, "Mit jelentenek az oszlopok és a jelölések?")}"
              title="${T(lang, "Mit jelentenek az oszlopok és a jelölések?")}">?</button>
      ${headLinks}
    </div>
    ${stockBanner}
    ${disqView ? "" : clientFilterRow(q, result.clientCounts, lang)}
    ${scrollHint}
    <form method="get" id="leadFilters">${hidden}
      <div class="tblwrap tblwrap--leads"><table class="con-leadtbl">${head}<tbody>${bodyRows}</tbody></table></div>
    </form>
    ${countsLine}
    ${nameList}
    ${leadLegend(lang)}
    ${LEAD_FILTER_JS}</div>`;
  return layout(title, body, { active: "/leads" });
}

/** ADR-0386 (approved plan, list = C badge): the client state under the lead's name. */
function clientBadges(r: LeadListRow, lang: string): string {
  const c = r.client;
  if (!c || (!c.kind && c.bookingTotal <= 0)) return "";
  return `<div class="con-cbadges">${clientPill(c, lang)}${bookingPill(c, lang)}</div>`;
}

/**
 * ADR-0386 (approved plan, list = B filter row): Mind · Próbázik · Foglalás érkezett ·
 * Előfizető · Próba lejárt, each with its count over the WHOLE active list. A chip opens
 * that client view of the full list (`/leads?client=…`) — the column filters are left
 * out on purpose: carried over, the injected default filter (no website + photos) would
 * hide a trying lead that has a website, and the count on the chip would lie.
 */
function clientFilterRow(q: LeadQuery, counts: Readonly<Record<ClientFilter, number>> | undefined, lang: string): string {
  const label: Record<ClientFilter, string> = {
    trial: T(lang, "Próbázik"),
    booking: T(lang, "Foglalás érkezett"),
    paid: T(lang, "Előfizető"),
    lapsed: T(lang, "Próba lejárt"),
  };
  const active = q.client ?? "";
  const all = `<a class="con-chip${active ? "" : " on"}" href="${esc(active ? qs(q, { client: undefined }) : "/leads")}">${T(lang, "Mind")}</a>`;
  const chips = CLIENT_FILTERS.map(
    (f) =>
      `<a class="con-chip${active === f ? " on" : ""}" data-cit-client-filter="${f}" href="/leads?client=${f}">` +
      `${label[f]}<b>${counts?.[f] ?? 0}</b></a>`,
  ).join("");
  return `<nav class="con-chips" aria-label="${T(lang, "Ügyfél-szűrő")}">${all}${chips}</nav>`;
}

/**
 * Jelmagyarázat — ADR-0188 (tulajdonosi döntés, 2026-09-19).
 *
 * ⛔ SÁV VOLT, FELUGRÓ LETT. A 2026-09-14-i kontraktus ① pontja a tábla FÖLÉ tette,
 * nyitott `<details>` sávként, és minden oszlopfejlécre tett egy „?" gombot. A tulaj
 * szava: „a segítség nem kell egy ilyen sávba, max egy kattintható kérdőjel és onnan
 * popup… minek ennyi kérdőjel". A sáv 11 sornyi szöveget tolt a döntés elé MINDEN
 * betöltéskor, akkor is, amikor senki nem kérdezett.
 *
 * ⚠️ AMI NEM VÁLTOZOTT, ÉS NEM IS SZABAD: az EREDETI indok a fejléc-gombokra az volt,
 * hogy a `title` elemleírás ÉRINTŐKÉPERNYŐN ELÉRHETETLEN, a tulaj pedig telefonról
 * dolgozik. A felugró ezt jobban oldja meg, mint a 11 gomb: EGY gomb nyitja, ujjal is,
 * és MINDEN oszlopot felsorol. A jelentés tehát nem veszett el — kevesebb kattintásnyira
 * került.
 *
 * A `data-legend` horgok maradnak: az őr ezeken méri, hogy a felugró tényleg mind a 11
 * oszlopot megnevezi, és hogy a felirat a REGISZTERBŐL jön, nem kézzel újraírt listából.
 */
function leadLegend(lang: string): string {
  // EVERY column, not a hand-picked few: a meaning that lives only in the header
  // `title` is unreachable on a phone (tudásbázis-őr, 2026-09-11) — and the owner
  // works from a phone. Order follows the table, so the legend can be read along it.
  const cols = Object.keys(LEAD_COLUMNS) as LeadColumnKey[];
  const items = cols
    .map(
      (k) =>
        `<div class="con-legend__row" data-legend="${k}"><dt>${esc(columnLabel(k, lang))}</dt>` +
        `<dd>${esc(columnMeaning(k, lang))}</dd></div>`,
    )
    .join("");
  const marks = cellMarkMeanings(lang)
    .map(
      (m) =>
        `<div class="con-legend__row"><dt><span class="sv">${esc(m.mark)}</span></dt>` +
        `<dd>${esc(m.meaning)}</dd></div>`,
    )
    .join("");
  // ⛔ A TUDÁSBÁZIS-HORGONY ITT ÉL (`console.leads`). A cím mellől kikerült az ikonos
  // súgó-link — a tulaj EGYETLEN „?"-t kért —, de a horgony nem tűnhet el: a kb-check
  // lefedettség-kapuja pont azt méri, hogy a képernyőn KINT van-e az az út, amit a
  // kézikönyv ígér. Itt, a felugró lábazatában van a helye: aki a jelmagyarázatot
  // kinyitotta, az pont most keres bővebb leírást.
  return `<div class="con-legend" id="leadLegend" hidden>
    <div class="con-legend__box" role="dialog" aria-modal="true" aria-labelledby="leadLegendTitle">
      <div class="con-legend__head">
        <h3 id="leadLegendTitle">${T(lang, "Mit jelentenek az oszlopok és a jelölések?")}</h3>
        <button type="button" class="con-legend__x" id="leadLegendX" aria-label="${T(lang, "Bezárás")}">${ic("close", 18)}</button>
      </div>
      <dl class="con-legend__list">${items}
        <div class="con-legend__sec">${T(lang, "Jelölések a cellákban")}</div>${marks}
      </dl>
      <p class="con-legend__foot">${helpLink("console.leads", T(lang, "Részletes súgó a tudásbázisban"))}</p>
    </div>
  </div>`;
}

/** Header-filter behaviour: open one popup at a time, close on outside click,
 *  and narrow long option lists as the operator types. */
const LEAD_FILTER_JS = `<script>
  var citCfOpen = null;
  // A felugró position:fixed (a görgető-doboz levágta volna 390 px-en), ezért a
  // helyét ITT kell kiszámolni: a gomb alá kerül, és a KÉPERNYŐRE szorítjuk. Ha alul
  // nem fér el, fölé ugrik — a lista aljáról nyitott szűrő különben a kép alá lógna.
  function citCfPlace(pop, btn) {
    var r = btn.getBoundingClientRect();
    var w = pop.offsetWidth, h = pop.offsetHeight;
    var left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
    // ⛔ A RAGADÓ FEJLÉC ALJA A FELSŐ HATÁR, nem a nézetablak teteje. A „fölé ugrik" ág
    // fekvő telefonon (844x390) a lapfejléc MÖGÉ tette a dobozt: a 4 élő darabszámból 3
    // takarva volt — épp az a kettő, amit a kézikönyv példaként ígér.
    var topbar = document.querySelector('.con-top');
    var minTop = (topbar ? topbar.getBoundingClientRect().bottom : 0) + 6;
    var top = r.bottom + 6;
    if (top + h > window.innerHeight - 8) top = r.top - h - 6;
    if (top < minTop) top = minTop;
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
    // ⛔ Ha a doboz így sem fér a fejléc alja és a képernyő alja közé, ne LÓGJON KI:
    // kapjon görgethető magasságot. Egy félig látható lista némán hazudna a darabszámról.
    var room = window.innerHeight - 8 - top;
    pop.style.maxHeight = h > room ? room + 'px' : '';
    pop.style.overflowY = h > room ? 'auto' : '';
  }
  function citCf(btn) {
    var pop = btn.parentNode.querySelector('.cf-pop');
    var open = !pop.hidden;
    document.querySelectorAll('.cf-pop').forEach(function (p) { p.hidden = true; });
    pop.hidden = open;
    citCfOpen = open ? null : { pop: pop, btn: btn };
    if (!open) {
      citCfPlace(pop, btn);
      var s = pop.querySelector('input');
      if (s) s.focus();
      citCfLoad(pop, btn);
    }
    event.stopPropagation();
  }
  // A long option list (e.g. 6 582 settlements) is not in the page — fetched on the first
  // open, for the same query. The ticked values are on the page already, so the form never loses them.
  function citCfLoad(pop, btn) {
    var list = pop.querySelector('.cf-list[data-cf-lazy]');
    if (!list || list.dataset.cfLoaded) return;
    list.dataset.cfLoaded = '1';
    fetch(list.dataset.cfLazy, { credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); })
      .then(function (html) {
        list.innerHTML = html;
        var s = pop.querySelector('.cf-search');
        if (s && s.value) citCfSearch(s);
        if (citCfOpen && citCfOpen.pop === pop) citCfPlace(pop, btn);
      })
      .catch(function () {
        delete list.dataset.cfLoaded;
        var l = list.querySelector('.cf-loading');
        if (l) l.textContent = list.dataset.cfErr || '';
      });
  }
  function citCfSearch(input) {
    var q = input.value.trim().toLowerCase();
    input.parentNode.querySelectorAll('.cf-opt').forEach(function (o) {
      o.style.display = !q || (o.dataset.label || '').indexOf(q) !== -1 ? '' : 'none';
    });
  }
  function citCfCloseAll() {
    citCfOpen = null;
    document.querySelectorAll('.cf-pop').forEach(function (p) { p.hidden = true; });
  }
  document.addEventListener('click', citCfCloseAll);
  // ⛔ A fixed doboz NEM görög a táblázattal, tehát görgetéskor KÖVETNIE kell a gombját —
  // különben egy MÁSIK oszlop fölött állítana valamit.
  // ⛔ ÉS NEM ZÁRHATJUK görgetésre: mérve 2026-09-20 — a koppintás MAGA vált ki görgetést
  // (a böngésző a gombot a képbe húzza), így a felugró abban a pillanatban csukódott be,
  // amikor megnyílt. A zárás a kattintás/ESC dolga; a görgetés csak ÁTHELYEZ.
  (function () {
    function follow() {
      if (!citCfOpen || citCfOpen.pop.hidden) return;
      citCfPlace(citCfOpen.pop, citCfOpen.btn);
    }
    var box = document.querySelector('.tblwrap--leads');
    if (box) box.addEventListener('scroll', follow, { passive: true });
    window.addEventListener('scroll', follow, { passive: true });
    window.addEventListener('resize', follow);
  })();
  document.querySelectorAll('.cf-pop').forEach(function (p) {
    p.addEventListener('click', function (e) { e.stopPropagation(); });
  });

  // ── Jelmagyarázat: EGY gomb, EGY felugró ──────────────────────────────────────────
  // Az ujjal is elérhető út: a „?" nyit, az × / ESC / a háttérre kattintás zár. A
  // fókusz a felugróba megy és a záráskor VISSZATÉR a gombra — különben a billentyűvel
  // dolgozó operátor a lap tetején találná magát.
  (function () {
    var lg = document.getElementById('leadLegend');
    var btn = document.getElementById('leadLegendBtn');
    if (!lg || !btn) return;
    function open() {
      lg.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      var x = document.getElementById('leadLegendX');
      if (x) x.focus();
    }
    function close() {
      if (lg.hidden) return;
      lg.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
      btn.focus();
    }
    btn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); open(); });
    var x = document.getElementById('leadLegendX');
    if (x) x.addEventListener('click', close);
    // A HÁTTÉRRE kattintás zár, a DOBOZRA nem — különben a szövegben kijelölni sem lehet.
    lg.addEventListener('click', function (e) { if (e.target === lg) close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  })();

  // ── A görgethetőség MÉRT tény, nem töréspont ─────────────────────────────────────
  // Ha a 11 oszlop nem fér ki, a NÉV tapad és a lap KI IS MONDJA; ha kifér, egyik sem
  // történik. A kiszolgáló ezt nem tudhatja (nem ismeri a képernyőt, a nagyítást, sem a
  // leghosszabb településnevet a mai találati halmazban) — a böngésző viszont megméri.
  (function () {
    var box = document.querySelector('.tblwrap--leads');
    var hint = document.querySelector('.con-scrollhint');
    if (!box) return;
    function sync() {
      var over = box.scrollWidth - box.clientWidth > 1;
      box.classList.toggle('is-scrollx', over);
      if (hint) hint.classList.toggle('is-on', over);
    }
    sync();
    window.addEventListener('resize', sync);
  })();
</script>`;

/** Converted-state block for the approved artifact this site came from. */
function convertedBlock(c: ConversionView): string {
  const lang = consoleLang();
  const mods = c.modules.length
    ? c.modules.map((m) => `<span class="pill">${esc(m)}</span>`).join(" ")
    : `<span class="mut small">${T(lang, "nincs aktív modul")}</span>`;
  return `<div class="row" style="margin-top:10px">
      <span class="pill approved">${esc(c.siteStatus)}</span>
      <a class="small" href="${esc(c.previewUrl)}" target="_blank">${T(lang, "privát előnézet ▸")}</a>
      <a class="small" href="${esc(c.adminUrl)}" target="_blank">tenant-admin ▸</a>
      ${c.partnerId ? `<a class="small" href="/partner/${esc(c.partnerId)}">${T(lang, "Partner-lap (pénzügy) ▸")}</a>` : ""}
    </div>
    <div class="row" style="margin-top:8px">${mods}</div>
    <div class="mut small" style="margin-top:6px">${T(lang, "Privát előnézet — a nyilvános élesítés fizetés után, nálunk indul.")}</div>
    ${zoneLine(c)}`;
}

/**
 * ADR-0290 — the accommodation's time zone on the converted block (frozen plan:
 * assets/design-refs/tenant-admin/szallas-idozona/, variant A: the owner sets it on the
 * „Fiók" tab, the operator here). The shared picker; the POST validates the IANA name.
 */
function zoneLine(c: ConversionView): string {
  const lang = consoleLang();
  const hhmm = nowInLabel(c.zone.timeZone, lang).split(" ").pop() ?? "";
  return `<div class="tz-line" id="idozona">
      <span class="tz-line__k">${T(lang, "Időzóna")}</span>
      <b>${esc(zoneLabel(c.zone.timeZone, lang))}</b>
      <span class="mut small">${T(lang, "most {t}", { t: esc(hhmm) })}</span>
      <details class="tz-edit"><summary>${T(lang, "Módosítás")}</summary>
        <form method="post" action="/lead/${esc(c.leadId)}/timezone">
          ${zonePickerHtml("con-tz", c.zone, lang)}
          <div class="row" style="margin-top:10px"><button class="ok" type="submit">${T(lang, "Időzóna mentése")}</button></div>
          <div class="mut small" style="margin-top:6px">${T(lang, "A tulaj a saját Fiók fülén is átállíthatja.")}</div>
        </form>
      </details>
    </div>`;
}

/**
 * Convert action for an approved, not-yet-converted artifact. The modules are the
 * OWNER's own choice from the prospect configurator (their order intent), shown
 * READ-ONLY — the operator approves + converts, they do not re-pick modules. When
 * the owner hasn't configured yet, we provision ALL-IN (see modulesForConversion).
 */
function convertForm(
  leadId: string,
  artifactId: string,
  modules: string[],
  fromOrder: boolean,
): string {
  const lang = consoleLang();
  const labelOf = (id: string) => MODULE_CATALOG.find((m) => m.id === id)?.label ?? id;
  const pills = modules.length
    ? modules.map((m) => `<span class="pill">${esc(labelOf(m))}</span>`).join(" ")
    : `<span class="mut small">nincs modul</span>`;
  const note = fromOrder
    ? T(lang, "A tulaj a konfigurátorban ezeket kérte — ezekkel élesítünk:")
    : T(lang, "A tulaj még nem konfigurált — a teljes (ALL-IN) oldallal konvertálunk:");
  return `<form method="post" action="/lead/${esc(leadId)}/convert" style="margin-top:10px">
      <input type="hidden" name="artifactId" value="${esc(artifactId)}">
      <div class="mut small" style="margin-bottom:6px">${note}</div>
      <div class="row" style="margin-bottom:8px">${pills}</div>
      <button class="ok" type="submit">${T(lang, "Konvertálás privát előnézetbe ▸")}</button>
    </form>`;
}

/**
 * K-1 (Elek, owner-approved 2026-10-02): what an order intent IS, read from its
 * payments — `order_intent.status` never moves past `submitted`, so the raw value
 * said "submitted" (in green) on a PAID order and on a back-out alike, and offered
 * "Fizetési kérés küldése" next to an attempt a later paid order had replaced.
 *
 *   paid      → "fizetve"                                   (no request)
 *   pending   → "fizetésre vár"                             (no request)
 *   replaced  → "lezárva — egy későbbi rendelés fizetve"    (no request)
 *   cancelled → "megszakítva" · failed → "sikertelen"       (request offered)
 *   nothing   → "beküldve — még nincs fizetés"              (request offered)
 *
 * "Replaced" = a LATER order of the SAME kind has a paid payment: the buyer came
 * back and bought. Pure, exported for the gate.
 */
export function orderIntentState(
  o: Pick<OrderIntentView, "id" | "kind" | "status" | "createdAt">,
  payments: readonly Pick<PaymentView, "orderIntentId" | "status" | "createdAt">[],
  orders: readonly Pick<OrderIntentView, "id" | "kind" | "createdAt">[],
): { readonly key: "paid" | "pending" | "replaced" | "cancelled" | "failed" | "abandoned" | "submitted"; readonly canRequest: boolean } {
  const pays = payments.filter((p) => p.orderIntentId === o.id);
  if (pays.some((p) => p.status === "paid")) return { key: "paid", canRequest: false };
  if (pays.some((p) => p.status === "pending")) return { key: "pending", canRequest: false };
  const replaced = orders.some(
    (x) =>
      x.id !== o.id &&
      x.kind === o.kind &&
      x.createdAt > o.createdAt &&
      payments.some((p) => p.orderIntentId === x.id && p.status === "paid"),
  );
  if (replaced) return { key: "replaced", canRequest: false };
  if (o.status === "abandoned") return { key: "abandoned", canRequest: false };
  const last = [...pays].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
  if (last?.status === "cancelled") return { key: "cancelled", canRequest: o.status === "submitted" };
  if (last?.status === "failed") return { key: "failed", canRequest: o.status === "submitted" };
  return { key: "submitted", canRequest: o.status === "submitted" };
}

/** Prospect order intents + payment state (pricing/payment slice) for the operator. */
export function orderIntentsPanel(
  orders: OrderIntentView[],
  payments: PaymentView[],
  leadId: string,
): string {
  const lang = consoleLang();
  if (!orders.length) return "";
  const rows = orders
    .map((o) => {
      const when = (o.submittedAt ?? o.createdAt).slice(0, 16).replace("T", " ");
      const per = o.billingPeriod === "annual" ? T(lang, "év") : T(lang, "hó");
      const pays = payments.filter((p) => p.orderIntentId === o.id);
      const payHtml = pays.length
        ? pays
            .map((p) => {
              const cls = p.status === "paid" ? "approved" : p.status === "failed" ? "rejected" : p.status === "cancelled" ? "" : "generated";
              // K-1: words, not the raw DB token; a back-out says what the buyer did.
              const payWord =
                p.status === "paid"
                  ? T(lang, "sikeres")
                  : p.status === "failed"
                    ? T(lang, "sikertelen")
                    : p.status === "cancelled"
                      ? T(lang, "megszakítva")
                      : p.status === "pending"
                        ? T(lang, "fizetésre vár")
                        : p.status;
              const backOut =
                p.status === "cancelled"
                  ? ` <span class="mut small">${T(lang, "a vevő visszalépett a fizetőoldalon · {time}", {
                      time: esc(p.createdAt.slice(11, 16)),
                    })}</span>`
                  : "";
              const link =
                p.status === "pending" && p.payUrl
                  ? ` <a class="small" href="${esc(p.payUrl)}" target="_blank">${T(lang, "fizetőoldal ▸")}</a>`
                  : p.status === "paid" && p.paidAt
                    ? ` <span class="mut small">${esc(p.paidAt.slice(0, 16).replace("T", " "))}</span>`
                    : "";
              const inv = p.invoiceNumber
                ? ` <span class="mut small">${T(lang, "· számla: {number}", { number: esc(p.invoiceNumber) })}</span>`
                : "";
              // ADR-0283: a paid payment whose invoice failed — the error, and the way back.
              const invFail =
                p.status === "paid" && p.invoiceFailure
                  ? `<div class="small" style="margin-top:4px;flex-basis:100%">
                       <span class="pill rejected">${T(lang, "számla: sikertelen ({n}×)", { n: p.invoiceFailure.attempts })}</span>
                       <span class="mut">${esc(p.invoiceFailure.error)}</span>
                       <form method="post" action="/payment/${esc(p.paymentId)}/invoice-retry" style="display:inline;margin-left:6px">
                         <button type="submit">${T(lang, "Számla újra ▸")}</button></form></div>`
                  : "";
              return `<span class="pill ${cls}">${T(lang, "fizetés: {status}", { status: esc(payWord) })}</span>${backOut}${link}${inv}${invFail}`;
            })
            .join(" ")
        : "";
      const st = orderIntentState(o, payments, orders);
      // ⛔ K-1: the button names ITS order — the route used to pick the lead's
      // NEWEST submitted order, so the button on an old row asked about another one.
      const payBtn = st.canRequest
        ? `<form method="post" action="/lead/${esc(leadId)}/request-payment">
               <input type="hidden" name="orderId" value="${esc(o.id)}">
               <button class="ok" type="submit">${T(lang, "Fizetési kérés küldése ▸")}</button></form>`
        : "";
      const stateWord = {
        paid: T(lang, "fizetve"),
        pending: T(lang, "fizetésre vár"),
        replaced: T(lang, "lezárva — egy későbbi rendelés fizetve"),
        cancelled: T(lang, "megszakítva"),
        failed: T(lang, "sikertelen"),
        abandoned: T(lang, "lezárva"),
        submitted: T(lang, "beküldve — még nincs fizetés"),
      }[st.key];
      const stateCls = st.key === "paid" ? "approved" : st.key === "failed" ? "rejected" : st.key === "pending" || st.key === "submitted" ? "generated" : "";
      return `<div style="padding:8px 0;border-bottom:1px solid var(--citui-line)">
        <div class="row" style="justify-content:space-between;margin-top:0">
          <span><b style="font-size:16px">${o.price != null ? fmtHuf(o.price, o.currency) : "?"}</b>
            <span class="mut">/ ${per}</span>
            <span class="pill ${stateCls}" style="margin-left:6px">${esc(stateWord)}</span></span>
          <span class="mut small">${esc(when)}</span>
        </div>
        <div class="mut small" style="margin-top:4px">${o.modules.length} modul: ${
          o.modules.map((m) => esc(MODULE_CATALOG.find((c) => c.id === m)?.label ?? m)).join(" · ") || "–"
        }</div>
        <div class="mut small" style="margin-top:4px">Domain: ${
          o.domainType === "citoviso_registered"
            ? `<b>${T(lang, "egyedi (rajtunk keresztül)")}</b> — ${esc(o.domainName ?? "?")}${o.commitmentMonths ? ` · min. ${o.commitmentMonths} hó elköteleződés` : ""}`
            : o.domainType === "own"
              ? T(lang, "saját meglévő — {domain}", { domain: esc(o.domainName ?? "?") })
              : `citoviso-aldomain${o.domainName ? ` — ${esc(o.domainName)}` : ""}`
        }</div>
        <div class="row" style="margin-top:6px">${payHtml}${payBtn}</div>
      </div>`;
    })
    .join("");
  return `<div class="panel"><h2>${T(lang, "Csomag-igények ({n})", { n: orders.length })}</h2>${rows}
    <div class="mut small" style="margin-top:8px">${T(lang, "Fizetés: Barion fizetőoldal; a sikeres fizetéskor az oldal élesedik, és a kártyát elmentjük (a vevő hozzájárulásával). A megújítást a mentett kártyáról automatikusan terheljük; ha az nem sikerül, a tulaj fizetési linket kap e-mailben.")}</div></div>`;
}

/** MOCK hosted pay page — stands in for the real Barion pay-link (Slice 2). */
/**
 * The item line shared by the payment screens (approved contract:
 * assets/design-refs/console/pay-gateway-exit/, point ②).
 *
 * ⛔ Measured 2026-09-15: NONE of the four gateway states, and not the failure
 * page either, said WHAT was being paid for — only an amount stood on screen.
 * ⛔ With no name we do NOT invent one: the line narrows to the product, it does
 * not fill in something plausible (§B.17).
 */
function payItemLine(lang: string, productName: string | null | undefined, sub: string): string {
  const name = (productName ?? "").trim();
  return `<div class="pay-item">${name ? `<b>${esc(name)}</b>` : ""}<span>${sub}</span></div>`;
}

/**
 * The reference id, with a copy button (contract ③).
 *
 * ⛔ A code a buyer has to retype off a screen is not a control — and they read it
 * at the worst possible moment, right after a decline. The `<code>` itself stays
 * in the markup, so the reference survives with JavaScript off; only the button
 * needs JS, and it says so by simply not reacting.
 */
function payRefRow(lang: string, ref: string, lead: string): string {
  return `<p class="pay-ref">${lead} <code id="payRef">${esc(ref)}</code>
    <button type="button" id="payRefCopy" data-copy-target="payRef">${T(lang, "Másolom")}</button></p>`;
}

/** Clipboard wiring for payRefRow — inlined so the page stays standalone. */
function payCopyScript(lang: string): string {
  // ⛔ Deferred: this goes into <head>, so the elements do not exist yet when it
  // parses. `layout()` has no tail slot, and adding one would touch every console
  // page — a wider blast radius than this needs.
  // ⭐ EVERY `[data-copy-target]` button, not just the reference row: the approved
  // confirmation (paydone-split ⑤) also makes the SITE ADDRESS copyable, and two
  // near-identical scripts on one page is how the second one rots. Each button
  // restores its OWN original label, so a page may carry any number of them.
  return `<script>(function(){function w(){
  var bs=document.querySelectorAll("[data-copy-target]");
  Array.prototype.forEach.call(bs,function(b){
    var c=document.getElementById(b.getAttribute("data-copy-target"));
    if(!c)return;
    var orig=b.textContent;
    b.addEventListener("click",function(){
      var t=(c.textContent||"").trim();
      var done=function(){b.textContent='${jsStr(T(lang, "✓ Kimásolva"))}';b.classList.add("is-done");
        setTimeout(function(){b.textContent=orig;b.classList.remove("is-done");},1800);};
      if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(t).then(done,done);
      else{var a=document.createElement("textarea");a.value=t;document.body.appendChild(a);a.select();
        try{document.execCommand("copy");}catch(e){}document.body.removeChild(a);done();}
    });
  });
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",w);else w();
})();</script>`;
}

export function payMockPage(
  ref: string,
  amount: number,
  period: string,
  status: string,
  productName?: string | null,
  /** Translated labels of the modules an UPSELL buys (ADR-0192 ⑧.3). */
  upsellModules?: readonly string[],
  /** ADR-0226: `cardPick` — this payment stores a token, so the tester picks WHICH
   *  test card pays (the Pénztárca shows its mask afterwards); `verification` — a
   *  card_update: the amount is only HELD and released, never charged. */
  wallet?: { readonly cardPick?: boolean; readonly verification?: boolean; readonly cards?: readonly { id: string; label: string }[] },
  /** ADR-0450: ISO 4217 of `amount` (the payment's own currency; absent = home region). */
  currency?: string | null,
): string {
  const lang = consoleLang();
  // ADR-0226: the card picker rides INSIDE the "Fizetek" form, so the choice
  // posts with the click — the same body the mock gateway's webhook reads.
  const cardPicker =
    wallet?.cardPick && wallet.cards?.length
      ? `<fieldset class="pay-cards"><legend class="mut small">${T(lang, "Melyik próbakártyával?")}</legend>` +
        wallet.cards
          .map(
            (c, i) =>
              `<label class="pay-cards__opt"><input type="radio" name="card" value="${esc(c.id)}"${i === 0 ? " checked" : ""}> ${esc(c.label)}</label>`,
          )
          .join("") +
        `</fieldset>`
      : "";
  // "oneoff" = one-time purchase: no per-period suffix (an "/ hó" on an egyszeri
  // díj was a price-truth defect — Elek FK-005b H3).
  const perLabel =
    period === "oneoff"
      ? `<span class="mut">${T(lang, "egyszeri díj")}</span>`
      : `<span class="mut">/ ${period === "annual" ? T(lang, "év") : T(lang, "hó")}</span>`;
  // A settled payment offers NO buttons — replaying "Fizetek" on a paid ref only
  // manufactured a fake "terhelés megtörtént" page (Elek FK-005b H1).
  // ⭐ Contract ①: ONE loud way forward, and a quieter way back.
  // ⛔ Measured 2026-09-15 with the stylesheet loaded: "Fizetek ▸" (.ok) and
  // "Elutasítom" (.bad) rendered BYTE-IDENTICALLY — both 35px tall, weight 600,
  // 12.5px, white background, 999px radius. Only the text colour differed, so
  // nothing on the screen said which one was the action and which the way back.
  // The hierarchy is carried by SIZE and WEIGHT, not by hue alone.
  const actions =
    status === "pending"
      ? `<div class="pay-act">
      <form method="post" action="/pay/mock/${esc(ref)}/paid">${cardPicker}<button type="submit">${
        wallet?.verification
          ? `${T(lang, "Megerősítem a kártyát")} — ${T(lang, "{sum}, azonnal visszautalva", { sum: fmtHuf(amount, currency) })}`
          : `${T(lang, "Fizetek")} — ${fmtHuf(amount, currency)}`
      }</button></form>
      <form class="pay-act__quiet" method="post" action="/pay/mock/${esc(ref)}/${wallet?.verification ? "failed" : "cancelled"}"><button type="submit">${
        wallet?.verification ? T(lang, "A bank elutasítja (próba)") : T(lang, "Mégsem fizetek most")
      }</button></form>
    </div>`
      : status === "paid"
        ? // ⚠️ YES, this repeats the `banner` below it — and the repetition is
          // LOAD-BEARING, which is only visible if you look at who quotes it.
          // Measured 2026-09-14, after trying to remove it: TWO different gates
          // pin the two halves, with two DIFFERENT literals on the same screen:
          //   • scripts/module-purchase-state-check.mts:370 requires
          //     "Ez a fizetés MÁR rendezve van" (the double-charge protection);
          //   • elek/scenarios/FK-005b-payment-failure-matrix.md:74 requires
          //     "Ez a fizetés rendezve van" (no "már") — the banner.
          // Neither string contains the other, so collapsing them to one sentence
          // breaks one consumer whichever way it is written. De-duplicating this
          // is therefore a COPY DECISION that has to move both gates with it, not
          // a small fix — it is written up for the plan round instead.
          `<p class="q-good" style="margin-top:18px"><b>${T(lang, "Ez a fizetés már rendezve van")}</b> — ${T(lang, "új terhelés nem indítható rajta.")}</p>`
        : `<div class="pay-act">
      <form method="post" action="/pay/mock/${esc(ref)}/paid"><button type="submit">${
        status === "cancelled" ? T(lang, "Folytatom — Fizetek") : T(lang, "Újra próbálom — Fizetek")
      } ${fmtHuf(amount, currency)}</button></form>
    </div>`;
  // ⛔ THE STATE MUST BE VISIBLE, not spelled in a raw DB token (Elek FK-005b H4,
  // 2026-09-11): stepping BACK after a decline gave a screen byte-identical to the
  // one before it — "pending" in 11px grey. A buyer cannot tell from that whether
  // their card was refused. (The other half of that defect was caching: the GET
  // handler now sends no-store so "back" re-reads the real state.)
  // Elek F-2: "Mégsem fizetek most" is the buyer's back-out, not a decline.
  const banner =
    status === "failed"
      ? `<p class="q-bad" style="margin:12px 0"><b>${T(lang, "A fizetés elutasítva")}</b> — ${T(lang, "terhelés nem történt.")}</p>`
      : status === "cancelled"
        ? `<p style="margin:12px 0"><b>${T(lang, "A fizetést megszakította")}</b> — ${T(lang, "terhelés nem történt.")}</p>`
      : status === "paid"
        ? `<p class="q-good" style="margin:12px 0"><b>${T(lang, "Ez a fizetés rendezve van.")}</b></p>`
        : `<p class="mut" style="margin:12px 0">${T(lang, "Ez a fizetés még nem indult el.")}</p>`;
  const statusWord =
    status === "failed"
      ? T(lang, "elutasítva")
      : status === "cancelled"
        ? T(lang, "megszakítva")
      : status === "paid"
        ? T(lang, "rendezve")
        : T(lang, "fizetésre vár");
  // Contract ②: the screen names WHAT is being paid for. The cycle rides in the
  // same sentence, so the amount above it cannot be read against the wrong unit.
  const cycleWord =
    period === "oneoff"
      ? T(lang, "egyszeri díj")
      : period === "annual"
        ? T(lang, "éves előfizetés")
        : T(lang, "havi előfizetés");
  const body = `<div class="panel" style="max-width:440px;margin:48px auto;text-align:center">
    <h2>${T(lang, "Próba-fizetés — valódi pénz nem mozdul")}</h2>
    ${payItemLine(
      lang,
      productName,
      upsellModules?.length
        ? T(lang, "Modul-bővítés: {modules} — {cycle}", {
            modules: esc(upsellModules.join(", ")),
            cycle: esc(cycleWord),
          })
        : wallet?.verification
          ? T(lang, "Kártya-megerősítés — az összeget azonnal visszautaljuk")
          : T(lang, "Citoviso honlap — {cycle}", { cycle: esc(cycleWord) }),
    )}
    <p style="font-size:24px;margin:12px 0"><b>${fmtHuf(amount, currency)}</b> ${perLabel}</p>
    ${banner}
    <p class="mut small" data-pay-status="${esc(status)}">${T(lang, "státusz: {status}", { status: esc(statusWord) })}</p>
    ${actions}
    ${payRefRow(lang, ref, T(lang, "Hivatkozás:"))}
  </div>`;
  return layout(T(lang, "Próba-fizetés"), body, { chrome: false, head: payCopyScript(lang) });
}

/**
 * ISMERETLEN VAGY ELAVULT FIZETÉS-HIVATKOZÁS (ADR: a /pay/done nem adhat 500-at).
 *
 * ⛔ Mérve 2026-09-15: a `/pay/done?paymentId=…` egy olyan hivatkozásra, amit nem
 * ismerünk (vagy amelyre az átjáró HTML hibalapot ad), NYERS HTTP 500-zal válaszolt —
 * a fizetés UTÁNI visszatérő lapon, vagyis a lehető legrosszabb helyen, ahol a vevő
 * landolhat. A 404-es „Nincs ilyen fizetés." szintén zsákutca volt: se azt nem mondta
 * meg, mi történt, se azt, hova menjen tovább.
 *
 * ⛔ AMIT EZ A LAP NEM MOND: semmit a fizetés kimeneteléről. Nem ismerjük ezt a
 * hivatkozást, tehát nem tudjuk, történt-e terhelés — és egy megnyugtató („nem
 * terheltük meg") vagy ijesztő („sikertelen") mondat egyaránt találgatás lenne
 * (§B.17). A lap pontosan annyit állít, amennyit tudunk: NEM TALÁLJUK.
 */
export function payUnknownRefPage(ref: string, supportEmail: string | null): string {
  const lang = consoleLang();
  const body = `<div class="panel" style="max-width:560px;margin:48px auto">
    <h2 style="margin-top:0">${T(lang, "Ezt a fizetést nem találjuk")}</h2>
    <p style="margin:0">${T(lang, "A megnyitott hivatkozáshoz nálunk nincs fizetés. Ez akkor fordul elő, ha a link elavult, félbemaradt, vagy nem tőlünk származik.")}</p>
    <p class="mut small" style="margin:12px 0 0">${T(lang, "Fontos: erről a hivatkozásról NEM tudjuk megmondani, történt-e terhelés — épp azért, mert nem ismerjük. A kártyaterhelést a bankja kivonatán tudja ellenőrizni.")}</p>
    ${ref ? `<p class="mut small" style="margin:10px 0 0;word-break:break-all">${T(lang, "A megnyitott hivatkozás:")} <code>${esc(ref.slice(0, 64))}</code></p>` : ""}
    <div class="row" style="margin-top:18px">
      <a class="con-linkact" href="/">${T(lang, "Vissza a kezdőlapra")}</a>
      ${
        // ⛔ Cím nélkül a felajánlás ELMARAD, nem helyettesítjük egy hihetőre (§B.17).
        supportEmail
          ? `<a class="con-linkact" href="mailto:${esc(supportEmail)}">${T(lang, "Írjon nekünk: {email}", { email: esc(supportEmail) })}</a>`
          : ""
      }
    </div>
  </div>`;
  return layout(T(lang, "Ismeretlen fizetés"), body, { chrome: false });
}

/**
 * The stable pay-link (/pay/go) was opened for an order whose lead has ALREADY
 * bought (through another order). No payment was started — a second charge would
 * add nothing. Same message as the configurator's already-a-customer branch.
 */
export function payAlreadyOwnedPage(siteUrl: string | null, loginUrl: string | null): string {
  const lang = consoleLang();
  const links = [
    loginUrl ? `<a class="con-linkact" href="${esc(loginUrl)}">${T(lang, "Belépés a kezelőfelületre")}</a>` : "",
    siteUrl ? `<a class="con-linkact" href="${esc(siteUrl)}">${T(lang, "A honlapja megtekintése")}</a>` : "",
  ].filter(Boolean);
  const body = `<div class="panel" style="max-width:560px;margin:48px auto">
    <h2 style="margin-top:0">${T(lang, "Ezt már megrendelte.")}</h2>
    <p style="margin:0">${T(lang, "A honlapja már az Öné, ezért most nem indítottunk fizetést és nem terheltük meg a kártyáját.")}</p>
    ${links.length ? `<div class="row" style="margin-top:18px">${links.join("")}</div>` : ""}
  </div>`;
  return layout(T(lang, "Már megrendelte"), body, { chrome: false });
}

/**
 * B1-PAR: this payment went through, but the lead had ALREADY paid the same first
 * purchase (a second checkout tab). Nothing was converted, burnt or invoiced for it;
 * the house was alerted to settle it by hand. The page says what is true: the charge
 * happened, the first one is what counts, a colleague settles the second (§B.17 — no
 * refund is promised as automatic, because it is not).
 */
export function payDuplicatePage(ref: string, loginUrl: string | null, supportEmail: string | null): string {
  const lang = consoleLang();
  const links = [
    loginUrl ? `<a class="con-linkact" href="${esc(loginUrl)}">${T(lang, "Belépés a kezelőfelületre")}</a>` : "",
    supportEmail ? `<a class="con-linkact" href="mailto:${esc(supportEmail)}">${T(lang, "Írjon nekünk: {email}", { email: esc(supportEmail) })}</a>` : "",
  ].filter(Boolean);
  const body = `<div class="panel" style="max-width:560px;margin:48px auto" data-pay-duplicate>
    <h2 style="margin-top:0">${T(lang, "Ezt a rendelést már kifizette")}</h2>
    <p style="margin:0">${T(lang, "Ez a fizetés egy már rendezett rendelésre érkezett — valószínűleg két ablakban nyitotta meg a fizetést. Az első fizetése érvényes, a honlapja az Öné.")}</p>
    <p style="margin:12px 0 0">${T(lang, "Erre a második terhelésre nem állítottunk ki számlát. Munkatársunk értesítést kapott, és felveszi Önnel a kapcsolatot a visszautalásról.")}</p>
    <p class="mut small" style="margin:10px 0 0">${T(lang, "Hivatkozási szám: {ref}", { ref: `<code>${esc(ref)}</code>` })}</p>
    ${links.length ? `<div class="row" style="margin-top:18px">${links.join("")}</div>` : ""}
  </div>`;
  return layout(T(lang, "Már kifizetve"), body, { chrome: false });
}

/**
 * The stable pay-link (/pay/go) could not start a payment for this order — the
 * gates in requestPayment refused (e.g. the order is no longer payable). The house
 * has been alerted; the page says exactly that and nothing more (§B.17): no charge
 * was started, a person follows up, here is how to reach us.
 */
export function payLinkUnavailablePage(supportEmail: string | null): string {
  const lang = consoleLang();
  const body = `<div class="panel" style="max-width:560px;margin:48px auto">
    <h2 style="margin-top:0">${T(lang, "Ezzel a linkkel most nem tudunk fizetést indítani")}</h2>
    <p style="margin:0">${T(lang, "Nem indítottunk fizetést, és nem terheltük meg a kártyáját. Szóltunk a kollégánknak, aki felveszi Önnel a kapcsolatot.")}</p>
    ${
      supportEmail
        ? `<div class="row" style="margin-top:18px"><a class="con-linkact" href="mailto:${esc(supportEmail)}">${T(lang, "Írjon nekünk: {email}", { email: esc(supportEmail) })}</a></div>`
        : ""
    }
  </div>`;
  return layout(T(lang, "Fizetés nem indítható"), body, { chrome: false });
}

/**
 * The stable pay-link's payment window has closed (ADR-0291, extended 2026-10-01).
 * Nothing was started: mail-link scanners open every link without a click, so a NEW
 * payment (and, if it cannot be started, the house alert) waits for this button —
 * a POST to the same URL. Says what is true: no charge, one press continues.
 */
export function payLinkRenewPage(paymentId: string): string {
  const lang = consoleLang();
  const body = `<div class="panel" style="max-width:560px;margin:48px auto">
    <h2 style="margin-top:0">${T(lang, "A fizetési link lejárt")}</h2>
    <p style="margin:0">${T(lang, "A korábbi fizetési ablak lezárult, ezért ugyanarra a rendelésre új fizetést indítunk. Eddig semmit nem terheltünk.")}</p>
    <div class="row" style="margin-top:18px"><form method="post" action="/pay/go/${esc(paymentId)}">
      <button type="submit" class="btn">${T(lang, "Tovább a fizetéshez")}</button>
    </form></div>
  </div>`;
  return layout(T(lang, "A fizetési link lejárt"), body, { chrome: false });
}

/**
 * Buyer returned from the gateway before the final payment state landed (Barion
 * may still report InProgress for a few seconds). Auto-refresh until /pay/done
 * can render the real outcome — never leave the buyer on a dead screen.
 */
export function payPendingPage(gatewayRefreshFailed = false): string {
  const lang = consoleLang();
  const body = `<div class="panel" style="max-width:560px;margin:48px auto;text-align:center">
    <h2 style="margin-top:0">${T(lang, "A fizetés feldolgozás alatt…")}</h2>
    <p class="mut" style="margin:0">Köszönjük a türelmét — az oldal néhány másodpercen
    belül automatikusan frissül. Kérjük, ne zárja be az ablakot.</p>
    ${
      // ⛔ HA NEM TUDTUK MEGKÉRDEZNI AZ ÁTJÁRÓT, AZT KIMONDJUK. A frissülő képernyő
      // magától azt sugallná, hogy „dolgozunk rajta, mindjárt megjön" — holott épp
      // az a csatorna néma, amiből a válasz jönne. A vevő ne a semmiben várjon.
      gatewayRefreshFailed
        ? `<p class="mut small" style="margin:14px 0 0">${T(lang, "A fizetési szolgáltatót az imént nem értük el, ezért a képernyő a saját nyilvántartásunkat mutatja. A terhelésről ez semmit nem mond — amint a szolgáltató válaszol, a lap frissül.")}</p>`
        : ""
    }
  </div>`;
  return layout(T(lang, "Fizetés feldolgozása"), body, {
    chrome: false,
    head: `<meta http-equiv="refresh" content="3">`,
  });
}

/**
 * ADR-0063 — the post-payment screen for a MULTILANG purchase.
 *
 * ⛔ WHY SEPARATE (measured defect, 2026-08-28): the generic result page tells the
 * buyer "your site is live, here are your login credentials" — which for a
 * translation purchase is both false-sounding and useless: this tenant already has
 * a live site and a login, and the ONE thing they want to know is that the
 * translation is running and where it will show up. A payment screen that answers
 * the wrong question reads as a mis-charge.
 */
export async function multilangPayResultPage(
  tenantId: string,
  amount: number | null,
): Promise<string> {
  const lang = consoleLang();
  const { db } = await import("../db/client.js");
  const { tenantSiteUrl } = await import("../domains.js");
  const { config } = await import("../config.js");
  const site = await db
    .selectFrom("site")
    .select(["id", "slug", "status", "custom_domain as customDomain"])
    .where("tenant_id", "=", tenantId)
    .executeTakeFirst();
  const ml = site
    ? await db
        .selectFrom("site_multilang")
        .select(["languages", "status"])
        .where("site_id", "=", site.id)
        .executeTakeFirst()
    : undefined;
  const siteUrl =
    site?.status === "live" ? tenantSiteUrl(config.publicSiteUrl, site.slug, site.customDomain) : null;
  const adminUrl = `${config.publicSiteUrl.replace(/\/+$/, "")}/admin?tab=modulok#tobbnyelvu`;
  // The generation runs in the background (minutes of translation), so the page
  // states honestly where it stands instead of implying it is already finished.
  const done = ml?.status === "active" && (ml.languages?.length ?? 0) > 0;
  const langLinks =
    done && siteUrl
      ? `<p style="margin:0 0 18px">${(ml!.languages as string[])
          .map(
            (l) =>
              `<a href="${esc(siteUrl)}/${esc(l)}/" target="_blank" rel="noopener" ` +
              `style="margin-right:10px">${esc(l.toUpperCase())}</a>`,
          )
          .join("")}</p>`
      : "";
  const body = `<div class="panel" style="max-width:560px;margin:48px auto">
    <h2 style="margin-top:0">${T(lang, "Sikeres fizetés — köszönjük!")}</h2>
    <p class="q-good" style="margin:0 0 14px;font-size:15px"><b>${T(lang, "✓ Sikeres fizetés")}</b>${
      amount ? T(lang, " — a {amount} összegű terhelés megtörtént.", { amount: fmtHuf(amount, (await regionOfTenant(tenantId)).currency) }) : ""
    }</p>
    <p style="margin:0 0 10px">${
      done
        ? T(lang, "A honlapja idegen nyelvű változatai elkészültek:")
        : // ⛔ The old tail promised NO e-mail, and the VERY NEXT sentence on this
          // page promises the invoice BY e-mail. Two adjacent sentences, one
          // screen, opposite claims. What was missing is the subject: we send no
          // separate notice about THE TRANSLATION FINISHING — the invoice mail is
          // a different message and still goes out.
          // ⚠️ The opening clause is quoted verbatim by an Elek scenario
          // (elek/scenarios/FK-005b-payment-failure-matrix.md) — kept unchanged.
          T(lang, "A fordítás elindult — néhány percet vesz igénybe. Amint kész, a nyelvi változatok maguktól megjelennek az oldalán; az elkészültéről nem küldünk külön értesítőt.")
    }</p>
    ${langLinks}
    <p style="margin:0 0 10px">${T(lang, "A számláját e-mailben küldjük a számlázási címére.")}</p>
    <p style="margin:18px 0 0"><a href="${esc(adminUrl)}">${T(lang, "Vissza a kezelőfelületre")}</a></p>
  </div>`;
  return layout(T(lang, "Sikeres fizetés"), body, { chrome: false });
}

/**
 * The buyer's post-payment screen — the ONLY place that tells a paying customer
 * what just happened and what to do next: (1) is my site live and where, (2) how
 * do I get in, (3) what can I change. Owner language, no internal jargon.
 */
/**
 * "AZ ELŐFIZETÉSE" — the standing obligation, spelled out on the confirmation
 * (approved contract: design-refs/configurator/checkout-fullscreen, point ⑪).
 *
 * MEASURED DEFECT this closes (Elek FK-005a, 2026-09-11): the screen acknowledged
 * the 74 925 Ft charge and then went silent — no next-charge date, no next-charge
 * amount (99 900 Ft, +33%, because the discount was one-off), no word that it
 * renews automatically, no mention of where to cancel, no invoice timing, and no
 * VAT status anywhere on the whole purchase path.
 *
 * ⛔ Every row here must be a FACT WE HOLD. The renewal date and amount come from
 * the subscription + the same pricing call billing.ts mints renewals with; when
 * there is no subscription row yet we say what we honestly know instead of
 * inventing a date (§B.17: uncertainty → less, never false).
 *
 * The owner approved all six rows (2026-09-11), including the VAT and invoice
 * lines, over the shorter four-row alternative.
 */
/** One term/value line of the confirmation card (contract ⑦). */
function payRow(term: string, value: string): string {
  return `<div class="pd-row"><span class="pd-row__t">${term}</span><span class="pd-row__v">${value}</span></div>`;
}

function subscriptionBox(
  lang: string,
  info?: {
    contactEmail?: string | null;
    amount?: number | null;
    /** ADR-0450: ISO 4217 of `amount` / `renewal.amount` (absent = home region). */
    currency?: string | null;
    renewal?: { readonly date: string; readonly amount: number; readonly period: "monthly" | "annual" } | null;
  },
  /**
   * Print the "Most fizetett" row? FALSE on the split confirmation, where the very
   * same amount is the headline of the card immediately above — two identical
   * figures a centimetre apart read as two different charges (measured on the
   * rendered page, 2026-09-20).
   */
  showPaid = true,
): string {
  const r = info?.renewal ?? null;
  const per = r?.period === "monthly" ? T(lang, "/ hó") : T(lang, "/ év");
  const nextCharge = r
    ? payRow(
        T(lang, "Következő terhelés"),
        `${esc(formatDay(r.date, lang))} — ${fmtHuf(r.amount, info?.currency)} ${per}`,
      )
    : payRow(
        T(lang, "Következő terhelés"),
        T(lang, "A pontos dátumot és összeget e-mailben küldjük el."),
      );
  // ⛔ EVERY row here is part of the approved contract (paydone-split ⑦): the
  // standing obligation must be readable on the confirmation itself, not learned
  // later from a bank statement. The "Most fizetett" line is dropped only when
  // the amount stands in the card header right above it (avoids two divisors on
  // one screen); the caller decides with `showPaid`.
  return `<p class="pd-sect">${T(lang, "Az előfizetése")}</p>
      ${showPaid && info?.amount ? payRow(T(lang, "Most fizetett"), fmtHuf(info.amount, info.currency)) : ""}
      ${nextCharge}
      ${payRow(T(lang, "Megújulás"), T(lang, "Automatikus, a megadott kártyáról"))}
      ${payRow(T(lang, "ÁFA"), T(lang, "Alanyi adómentes — az ár ÁFÁ-t nem tartalmaz"))}
      ${payRow(
        T(lang, "Számla"),
        info?.contactEmail
          ? T(lang, "E-mailben, néhány percen belül: {email}", { email: esc(info.contactEmail) })
          : T(lang, "E-mailben, néhány percen belül."),
      )}
      ${payRow(
        T(lang, "Lemondás"),
        T(lang, "Bármikor: Belépés → Modulok fül → „Előfizetés lemondása”. A fordulónapon lép érvénybe."),
      )}`;
}

/**
 * The buyer's confirmation surface — APPROVED CONTRACT:
 * `assets/design-refs/console/paydone-split/` („D — prémium sötét / split", 2026-09-20).
 *
 * Every colour comes from the design core (ADR-0021 ①); the only raw literals are
 * white/black alphas, which the token lint treats as neutral.
 */
/**
 * The E4 mark for the dark pay pages, from the one brand source (src/ui/brand.ts,
 * which reads the approved asset itself — not redrawn, so it cannot drift). Inlined as a data: URI for the same reason the styles are inline: this
 * page must never depend on a second request. The mark IS the "C", followed by
 * "itoviso" (owner, 2026-09-23 — same lockup as the platform e-mails, ADR-0225).
 */
const PAY_MARK_SRC = markDataUri("dark");

function payBrand(): string {
  return (
    `<div class="pd-brand" role="img" aria-label="Citoviso">` +
    `<img class="pd-brand__mark" src="${PAY_MARK_SRC}" width="34" height="34" alt="">` +
    `<b aria-hidden="true">itoviso</b></div>`
  );
}

function payDarkStyles(): string {
  // ⛔ INLINE, not a linked stylesheet — deliberately. This is the page a customer
  // lands on seconds after being charged, and a CDN that serves a stale or missing
  // css would leave them staring at an unstyled page at the worst possible moment
  // (measured once: the consent bar fell to the page bottom after a deploy because
  // the CDN held the old css for 4 hours). One page, one round trip, no cache race.
  return `<style>
  body.paypage{margin:0;font:14px/1.55 var(--citui-font-text);color:var(--citui-ink-inverse);
    background:
      radial-gradient(760px 420px at 12% -6%, color-mix(in srgb, var(--citui-glow-blue) 30%, transparent), transparent 62%),
      radial-gradient(660px 420px at 88% 8%, color-mix(in srgb, var(--citui-cyan-500) 28%, transparent), transparent 62%),
      linear-gradient(160deg, var(--citui-navy-950), var(--citui-navy-900) 55%, var(--citui-navy-950));
    background-attachment:fixed;min-height:100vh}
  .pd-brand{display:flex;align-items:center;gap:0;padding:14px 24px}
  .pd-brand__mark{display:block;width:34px;height:34px;flex:none}
  .pd-brand b{font:700 21px/1 var(--citui-font-display);letter-spacing:-.01em;color:var(--citui-white);margin-left:-1px}
  /* ⛔ Room for the cookie bar: it is position:fixed at the bottom and was
     sitting ON the „Belépek és szerkesztem" button (measured 2026-09-20).
     The --citui-consent-h token is published by the consent runtime; 0 when hidden. */
  .pd-split{display:flex;gap:26px;align-items:flex-start;max-width:1120px;margin:0 auto;
    padding:10px 24px calc(44px + var(--citui-consent-h, 0px))}
  .pd-left{flex:1 1 46%;min-width:0;padding-top:12px}
  .pd-right{flex:0 0 430px;max-width:430px;min-width:0}

  /* ③ the stamp — the success is SHOWN, not only written */
  .pd-stamp{width:62px;height:62px;border-radius:50%;display:grid;place-items:center;margin:0 0 18px;
    background:linear-gradient(140deg, var(--citui-cyan-500), var(--citui-cyan-300));
    box-shadow:0 0 0 9px color-mix(in srgb, var(--citui-cyan-500) 14%, transparent),
               0 14px 30px color-mix(in srgb, var(--citui-cyan-500) 34%, transparent);
    animation:pd-pop 520ms cubic-bezier(.2,.9,.3,1.2) both}
  .pd-stamp svg{width:30px;height:30px;color:var(--citui-navy-950)}
  .pd-stamp svg path{stroke-dasharray:36;stroke-dashoffset:36;animation:pd-draw 420ms 320ms ease forwards}
  @keyframes pd-pop{from{transform:scale(.4);opacity:0}to{transform:scale(1);opacity:1}}
  @keyframes pd-draw{to{stroke-dashoffset:0}}
  @media (prefers-reduced-motion:reduce){
    .pd-stamp{animation:none}
    .pd-stamp svg path{animation:none;stroke-dashoffset:0}
  }
  /* ⛔ The colour is NOT inherited: citui.css gives h1 its own (dark ink) rule,
     which beats the body.paypage colour — measured on the rendered page, the
     headline was near-invisible navy-on-navy. */
  .pd-left h1{font:800 32px/1.15 var(--citui-font-display);margin:0 0 10px;letter-spacing:-.025em;
    text-wrap:balance;color:var(--citui-white)}
  .pd-sub{margin:0 0 20px;font-size:15px;color:color-mix(in srgb, var(--citui-ink-inverse) 80%, transparent);max-width:46ch}
  .pd-sub b{color:var(--citui-white)}

  /* ④ what they bought */
  .pd-browser{border-radius:16px;overflow:hidden;border:1px solid rgba(255,255,255,.16);
    box-shadow:0 26px 60px rgba(0,0,0,.45);background:var(--citui-navy-900)}
  .pd-bar{display:flex;align-items:center;gap:7px;padding:9px 12px;background:rgba(255,255,255,.07)}
  .pd-bar i{width:8px;height:8px;border-radius:50%;background:rgba(255,255,255,.35);display:block}
  .pd-bar span{flex:1 1 auto;margin-left:8px;background:rgba(0,0,0,.28);border-radius:999px;padding:5px 11px;
    font:600 11.5px/1 var(--citui-font-text);color:color-mix(in srgb, var(--citui-ink-inverse) 85%, transparent);
    overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  /* ③ fallback surface: with no shot AND no photo this brand gradient is what the
     buyer sees — never an empty box, never a broken-image icon.
     ⛔ A MAGASSÁG AZ ARÁNYBÓL JÖN, nem egy kitalált px-ből: a fix 230 px a valódi
     képernyőképet a hero mondat közepén vágta el („nagyon le van vágva", tulaj,
     2026-09-20). A dobozt a screenshot SAJÁT alakja szabja meg (shotSize.ts),
     így a kettő nem tud szétcsúszni. */
  .pd-shot{aspect-ratio:${SITE_SHOT_VIEWPORT.width}/${SITE_SHOT_VIEWPORT.height};position:relative;overflow:hidden;
    background:linear-gradient(160deg, var(--citui-navy-800), color-mix(in srgb, var(--citui-cyan-500) 55%, var(--citui-navy-800)) 60%, var(--citui-cyan-300))}
  .pd-shot img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:top center;display:block}
  .pd-veil{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:flex-end;padding:20px 22px;
    background:linear-gradient(to top, rgba(0,0,0,.72), rgba(0,0,0,.05) 62%)}
  .pd-veil b{font:700 23px/1.2 var(--citui-font-display);color:var(--citui-white)}
  .pd-live{position:absolute;top:14px;right:14px;display:inline-flex;align-items:center;gap:6px;
    background:var(--citui-white);border-radius:999px;padding:5px 11px;
    font:700 11.5px/1 var(--citui-font-text);color:var(--citui-ok-ink)}
  .pd-live i{width:7px;height:7px;border-radius:50%;background:var(--citui-ok);display:block}

  /* ⑤ the address is an OBJECT, not a bare link */
  .pd-urlrow{display:flex;gap:9px;align-items:center;margin:14px 0 0;flex-wrap:wrap}
  .pd-u{flex:1 1 auto;min-width:0;font:700 14px/1.35 var(--citui-font-text);color:var(--citui-white);overflow-wrap:anywhere}
  .pd-ghost{min-height:40px;padding:9px 13px;border-radius:11px;background:rgba(255,255,255,.08);
    border:1px solid rgba(255,255,255,.22);color:var(--citui-white);font:600 12.5px/1 var(--citui-font-text);
    cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:7px}
  .pd-ghost:hover{background:rgba(255,255,255,.14);text-decoration:none}
  .pd-ghost.is-done{border-color:var(--citui-cyan-300);color:var(--citui-cyan-300)}

  /* the light card */
  .pd-card{background:var(--citui-white);color:var(--citui-ink);border-radius:var(--citui-radius);
    box-shadow:0 30px 70px rgba(0,0,0,.42);overflow:hidden}
  .pd-card__hd{padding:18px 20px 14px;border-bottom:1px solid var(--citui-line);text-align:center;background:var(--citui-surface-2)}
  .pd-pill{display:inline-flex;align-items:center;gap:7px;padding:6px 13px;border-radius:999px;
    background:var(--citui-ok-soft);color:var(--citui-ok-ink);font:700 12.5px/1 var(--citui-font-text);
    border:1px solid color-mix(in srgb, var(--citui-ok) 35%, transparent)}
  .pd-sum{font:800 32px/1.1 var(--citui-font-display);margin:11px 0 2px;letter-spacing:-.02em}
  .pd-what{font-size:12.5px;color:var(--citui-muted)}
  .pd-card__bd{padding:16px 20px 20px}
  .pd-sect{font:700 11.5px/1 var(--citui-font-text);letter-spacing:.09em;text-transform:uppercase;
    color:var(--citui-link-ink);margin:0 0 9px}
  .pd-row{display:flex;gap:12px;padding:8px 0;border-bottom:1px solid var(--citui-line)}
  .pd-row:last-of-type{border-bottom:none}
  .pd-row__t{flex:0 0 124px;color:var(--citui-muted);font-size:12.5px}
  .pd-row__v{flex:1 1 auto;font-size:13px;font-weight:600;min-width:0;overflow-wrap:anywhere}
  .pd-row__v a{color:var(--citui-link-ink)}
  .pd-row__v .pd-soft{font-weight:400;color:var(--citui-muted)}
  /* the same quiet tone outside a row (the "credentials were e-mailed" note) */
  .pd-card__bd > .pd-soft{display:block;color:var(--citui-muted);font-weight:400}
  .pd-hr{height:1px;background:var(--citui-line);margin:16px 0}
  /* ⑧ ONE dominant action. A link-shaped button is a BUTTON: its colour comes from
     the variant, and no page-level link rule may reach inside it. */
  .pd-cta{display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;
    min-height:48px;padding:13px 20px;border-radius:12px;border:1px solid transparent;margin:16px 0 0;
    font:700 14.5px/1.2 var(--citui-font-text);text-decoration:none;cursor:pointer;
    background:linear-gradient(120deg, var(--citui-cyan-500), var(--citui-cyan-400));
    color:var(--citui-navy-900);box-shadow:0 10px 24px color-mix(in srgb, var(--citui-cyan-500) 30%, transparent)}
  .pd-cta:hover{text-decoration:none}
  /* Elek T-3 (B): set the password right here — label above field, full width. */
  .pd-pwset{display:flex;flex-direction:column;gap:6px}
  .pd-pwset label,.pd-pwset .pd-soft{font-size:12.5px;color:var(--citui-muted)}
  .pd-pwset .citui-input{width:100%;min-height:44px;padding:9px 11px;border:1px solid var(--citui-line-strong);
    border-radius:9px;font:15px var(--citui-font-text)}
  .pd-refline{display:flex;gap:9px;align-items:center;flex-wrap:wrap;margin:14px 0 0;font-size:12.5px;color:var(--citui-muted)}
  .pd-refline code{background:var(--citui-surface-2);border:1px solid var(--citui-line);border-radius:7px;
    padding:5px 8px;font:600 12.5px/1 ui-monospace,Menlo,monospace;color:var(--citui-ink)}
  .pd-copy{min-height:36px;padding:8px 12px;border:1px solid var(--citui-line-strong);border-radius:9px;
    background:var(--citui-white);color:var(--citui-ink);font:600 12px/1 var(--citui-font-text);cursor:pointer}
  .pd-copy.is-done{border-color:var(--citui-ok);color:var(--citui-ok-ink)}
  .pd-card__ft{padding:13px 20px;border-top:1px solid var(--citui-line);background:var(--citui-surface-2);
    display:flex;gap:9px;align-items:center;flex-wrap:wrap;font-size:12.5px;color:var(--citui-muted)}
  .pd-lock{display:inline-flex;align-items:center;gap:6px;font-weight:600;color:var(--citui-ink)}
  .pd-card__ft .pd-sp{flex:1 1 auto}
  .pd-card__ft a{color:var(--citui-link-ink)}
  /* "paid, site still being finished" — the same frame, honest content (contract, NEM KÖT §2) */
  .pd-note{border-radius:16px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);
    padding:18px 20px;color:color-mix(in srgb, var(--citui-ink-inverse) 88%, transparent);font-size:14.5px}
  .pd-note b{color:var(--citui-white)}

  /* ② MOBILE IS A SEPARATE DECISION: one column, the bought thing first. */
  @media (max-width:1023px){
    .pd-brand{padding:14px 16px}
    .pd-split{flex-direction:column;gap:18px;padding:4px 14px calc(36px + var(--citui-consent-h, 0px))}
    .pd-left{flex:1 1 auto;width:100%;padding-top:4px}
    .pd-right{flex:1 1 auto;width:100%;max-width:none}
    .pd-left h1{font-size:26px}
    .pd-sub{font-size:14px}
    .pd-veil b{font-size:19px}
    .pd-u{flex:1 1 100%}
    .pd-urlrow .pd-ghost{flex:1 1 auto}
    .pd-row{flex-direction:column;gap:2px}
    .pd-row__t{flex:none}
  }
</style>`;
}

/**
 * The card header (contract ⑥): the success pill, the amount, and ONE line that
 * says what the money bought. With no product name the line is omitted — a
 * confirmation may narrow, never invent (§B.17).
 */
function cardHead(
  lang: string,
  info: { amount?: number | null; currency?: string | null; productName?: string | null; businessName?: string | null } | undefined,
  pill: string,
): string {
  const what = (info?.productName ?? info?.businessName ?? "").trim();
  return `${pill}
    <div class="pd-sum">${info?.amount ? fmtHuf(info.amount, info.currency) : T(lang, "A terhelés megtörtént")}</div>
    ${what ? `<div class="pd-what">${T(lang, "Citoviso honlap — {name}", { name: esc(what) })}</div>` : ""}`;
}

/**
 * The approved two-column confirmation frame (paydone-split ①/②): dark, brand-lit,
 * the bought thing on the left and the paperwork on the right; one column below
 * 1024px with the left side first.
 */
function paySplitLayout(
  lang: string,
  o: {
    title: string;
    headline: string;
    sub: string;
    left: string;
    cardHead: string;
    cardBody: string;
    pixel: string;
    support: string | null;
  },
): string {
  const support = (o.support ?? "").trim();
  return layout(
    o.title,
    `${payBrand()}
    <div class="pd-split">
      <div class="pd-left">
        ${payStamp()}
        <h1>${o.headline}</h1>
        <p class="pd-sub">${o.sub}</p>
        ${o.left}
      </div>
      <div class="pd-right">
        <div class="pd-card">
          <div class="pd-card__hd">${o.cardHead}${o.pixel}</div>
          <div class="pd-card__bd">${o.cardBody}</div>
          <div class="pd-card__ft">
            <span class="pd-lock">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="2" stroke="currentColor" stroke-width="1.6"/><path d="M5.5 7V5a2.5 2.5 0 015 0v2" stroke="currentColor" stroke-width="1.6"/></svg>
              ${T(lang, "Biztonságos fizetés")}
            </span>
            <span class="pd-sp"></span>
            ${support ? `<span><a href="mailto:${esc(support)}">${esc(support)}</a></span>` : ""}
          </div>
        </div>
      </div>
    </div>`,
    { chrome: false, shell: "bare", head: `${payDarkStyles()}${payCopyScript(lang)}` },
  );
}

/** The check-mark stamp (contract ③). Own SVG — the icon set forbids emoji. */
function payStamp(): string {
  return `<div class="pd-stamp" aria-hidden="true">
      <svg viewBox="0 0 48 48" fill="none"><path d="M13 25l7.5 7.5L35 16" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </div>`;
}

/**
 * The site preview (contract ④): screenshot → cover photo → brand gradient.
 *
 * ⛔ The fallback is LAYERED IN THE MARKUP, not decided by a server-side fetch: the
 * gradient is the box's own background and the image sits on top, so a photo that
 * 404s leaves the gradient behind instead of a broken-image icon — and nobody has
 * to wait for us to probe a URL while their payment page loads.
 */
function payPreviewBox(
  lang: string,
  opts: { siteUrl: string; name: string; shotUrl?: string | null; photoUrl?: string | null },
): string {
  const src = opts.shotUrl || opts.photoUrl || "";
  const isShot = Boolean(opts.shotUrl);
  const host = opts.siteUrl.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return `<div class="pd-browser">
      <div class="pd-bar"><i></i><i></i><i></i><span>${esc(opts.siteUrl)}</span></div>
      <div class="pd-shot">
        ${
          src
            ? `<img src="${esc(src)}" alt="${T(lang, "Az Ön oldala: {name}", { name: esc(opts.name || host) })}" onerror="this.remove()">`
            : ""
        }
        <span class="pd-live"><i></i> ${T(lang, "ÉL")}</span>
        ${
          // The name overlay belongs to the FALLBACK levels only: a real screenshot
          // already carries the site's own heading, and covering it would hide the
          // very thing the buyer is here to see.
          isShot || !opts.name ? "" : `<div class="pd-veil"><b>${esc(opts.name)}</b></div>`
        }
      </div>
    </div>`;
}

export function payResultPage(
  paid: boolean,
  activated: boolean,
  info?: {
    siteUrl?: string | null;
    username?: string | null;
    contactEmail?: string | null;
    /** Charged amount in HUF — renders the explicit "payment succeeded" line. */
    amount?: number | null;
    /**
     * Absolute URL of the TENANT login. Required, because this page is served by
     * the OPERATOR console: a relative "/login" here sent the paying customer to
     * the internal operator sign-in, where their credentials do not work. The
     * printed label used to be a hardcoded "citoviso.com/login" on top of that,
     * so the text and the link disagreed and neither was right in dev.
     */
    loginUrl?: string | null;
    /**
     * Gateway reference of THIS payment. The failure screen used to name only an
     * e-mail address, so a buyer writing in could not say WHICH attempt failed
     * and we could not find it either (Elek FK-005b H3, 2026-09-11).
     */
    ref?: string | null;
    /**
     * The pay-link to try again with. ⛔ A "Próbálja meg újra" that carries NO
     * button is not an instruction, it is a shrug — the same measured defect.
     */
    retryUrl?: string | null;
    /**
     * OUR address for a buyer who needs a human — one source, the same one the
     * tenant admin prints (`config.outreachSender.email`).
     *
     * ⛔ NOT hardcoded, and NOT invented when missing. Measured on these three
     * screens (2026-09-14): they printed `info@citoviso.com`, a literal that
     * exists nowhere in the configuration — everything else in the product says
     * `olasz.ferenc@citoviso.com` (OUTREACH_SENDER_EMAIL / LEGAL_ENTITY_EMAIL).
     * So the customer whose card had just been DECLINED was sent to an address
     * we do not send from. With no configured address the sentence is omitted
     * rather than filled with a plausible one (§B.17: less, never false).
     */
    supportEmail?: string | null;
    /**
     * The buyer's OWN admin (approved contract: pay-gateway-exit ④). An existing
     * tenant buying an upsell had no route back from a declined payment — the page
     * offered a retry and a mailto and nothing else. Absent = no such tenant yet
     * (a first purchase), and then the link is simply not drawn.
     */
    adminUrl?: string | null;
    /**
     * What was being bought (contract ②). Measured 2026-09-15: neither this page
     * nor any gateway state said WHAT the money was for — only an amount stood on
     * screen. Empty = we do not know, and then we do not invent it (§B.17).
     */
    productName?: string | null;
    /** The standing obligation (checkout-fullscreen ⑪) — null = no subscription. */
    renewal?: {
      readonly date: string;
      readonly amount: number;
      readonly period: "monthly" | "annual";
    } | null;
    /** Currency of the charge — the Barion `purchase` event requires it, and it
     *  comes from the PAYMENT row, never from a default (ADR-0186). */
    currency?: string | null;
    /**
     * The business the site belongs to — the headline and the preview overlay use
     * it (approved contract: paydone-split ④/⑥). Empty = we do not know, and the
     * sentence narrows instead of inventing a name (§B.17).
     */
    businessName?: string | null;
    /**
     * The site preview, resolved by the CALLER (contract ④): a cached screenshot
     * of the live site, else its cover photo. Both absent → the brand gradient in
     * the markup carries the box. The page never fetches, probes or waits.
     */
    preview?: { readonly shotUrl?: string | null; readonly photoUrl?: string | null } | null;
    /**
     * Elek F-2 (approved 2026-10-02): the buyer stepped BACK on the gateway's page
     * (Barion "Canceled"). Not a decline — the screen says what the buyer did, in a
     * neutral state, and offers to continue. Absent = a real decline / lapse / error.
     */
    outcome?: "cancelled" | null;
    /**
     * Elek T-3 (approved 2026-10-02, B): a SHORT-lived one-time link (absolute, on
     * the public host) — the buyer sets the password right here, right after paying;
     * the mailed link stays the fallback. Absent = the owner already set one, or the
     * window passed: the page then points at the mail.
     */
    passwordSetUrl?: string | null;
    /**
     * Elek 4 (2026-10-10): the login predates this payment (a continued free trial).
     * No credentials mail went out — the page says the account is unchanged instead
     * of „Elküldtük a belépési adatait”, and offers no password link.
     */
    accountExisted?: boolean | null;
    /** ADR-0402 "A" ②: the own domain's state (the activation letter's sentence). */
    domain?: OwnerDomainView | null;
  },
): string {
  const lang = consoleLang();
  // The buyer must SEE that the charge went through — an explicit confirmation
  // line, not just an implied "thank you" (owner feedback, 2026-08-21).
  const paidLine = `<p class="q-good" style="margin:0 0 14px;font-size:15px"><b>${T(lang, "✓ Sikeres fizetés")}</b>${
    info?.amount ? T(lang, " — a {amount} összegű terhelés megtörtént.", { amount: fmtHuf(info.amount, info.currency) }) : T(lang, " — a terhelés megtörtént.")
  }</p>`;
  // The same statement in the approved card header (contract ⑥): the pill says the
  // charge succeeded, the amount stands under it, and one line names WHAT was paid
  // for. `paidLine` stays for the branches that still render the old panel.
  const paidPill = `<span class="pd-pill">
      <svg viewBox="0 0 16 16" fill="none" width="14" height="14" aria-hidden="true"><path d="M2.5 8.5l3.5 3.5 7.5-8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      ${T(lang, "Sikeres fizetés")}
    </span>`;
  // ⑦ The reference stays COPYABLE on the confirmation too, not only on the
  // failure screen: it is what a buyer quotes when they write to us.
  const refBlock = info?.ref
    ? `<div class="pd-refline">${T(lang, "Hivatkozási azonosító:")}
        <code id="payRef">${esc(info.ref)}</code>
        <button type="button" class="pd-copy" data-copy-target="payRef">${T(lang, "Másolom")}</button>
      </div>`
    : "";
  // ONE source for "write to us", on all three branches of this page. Empty
  // config → the offer is dropped, never replaced by a plausible-looking address.
  // Barion Pixel (Full, ADR-0186): a MEGTÖRTÉNT vásárlás — a tölcsér utolsó
  // eseménye. A lap nem hívja közvetlenül a Pixelt (a hozzájárulás a futtatóban
  // dől el), csak deklarálja; a sor „Elfogadom" után ürül.
  //
  // ⚠️ EGY TÉTEL, nem tételes kosár — és ez SZÁNDÉKOS. A tételes bontás a
  // konfigurátorból már kiment (initiateCheckout + addPaymentInfo, valós
  // modul-árakkal); itt csak a TERHELT összeg ismert biztosan. Modulonkénti árat
  // visszafejteni ebből annyit tenne, hogy kitalált számokat küldünk a
  // csalásmegelőzésnek — egy igaz sor többet ér, mint négy kikövetkeztetett.
  const pixelPurchase =
    paid && typeof info?.amount === "number" && info.currency
      ? pixelQueueScript("purchase", {
          contents: [
            {
              id: "order",
              contentType: "Product",
              name: info.productName || "Citoviso",
              unit: "db",
              unitPrice: minorToMajor(info.amount, info.currency),
              totalItemPrice: minorToMajor(info.amount, info.currency),
              currency: info.currency,
              quantity: 1,
            },
          ],
          currency: info.currency,
          step: 3,
          revenue: minorToMajor(info.amount, info.currency),
          ...(info.ref ? { orderNumber: info.ref } : {}),
        })
      : "";
  const support = (info?.supportEmail ?? "").trim();
  const helpLine = (leadIn: string): string =>
    support
      ? `<p class="mut small" style="margin:0">${leadIn}
        <a href="mailto:${esc(support)}">${esc(support)}</a> ${T(lang, "— segítünk.")}</p>`
      : "";
  if (!paid) {
    // ⛔ "Próbálja meg újra" WITH A BUTTON, and a reference to quote. The screen
    // that only named an e-mail address left the buyer with nothing to click and
    // nothing to cite (Elek FK-005b H3, 2026-09-11). "Nem történt terhelés" stays
    // first and unchanged: it answers the one question that actually scares them.
    const retry = info?.retryUrl
      ? // citui-btn, not the bare `btn` class this page used elsewhere: `.btn` has
        // NO rule in the console stylesheet, so it renders as a plain text link —
        // which is exactly the "no button at all" the buyer reported.
        `<p style="margin:0 0 14px"><a class="citui-btn citui-btn--primary" href="${esc(info.retryUrl)}">${T(lang, "Újra próbálom a fizetést")}</a></p>`
      : "";
    // Contract ③: the reference is COPYABLE. They read it at the worst possible
    // moment — right after a decline — and retyping a code off a screen is not a
    // control. The `<code>` stays in the markup, so it survives with JS off.
    const refLine = info?.ref
      ? payRefRow(lang, info.ref, T(lang, "Hivatkozási azonosító:")) +
        `<p class="mut small" style="margin:6px 0 0">${T(lang, "Ha ír nekünk, kérjük idézze ezt az azonosítót.")}</p>`
      : "";
    // ⭐ Contract ④: EVERY screen offers a named way onward. Measured 2026-09-15:
    // this page had the retry and a mailto and nothing else — an existing tenant
    // buying an upsell had no route back to their own admin at all (ADR-0129 ③:
    // néma zsákutca nincs).
    const exits: string[] = [];
    if (info?.adminUrl) exits.push(`<a href="${esc(info.adminUrl)}">${T(lang, "Vissza a kezelőfelületre")}</a>`);
    if (info?.retryUrl) exits.push(`<a href="${esc(info.retryUrl)}">${T(lang, "Másik kártyát adok meg")}</a>`);
    const support = (info?.supportEmail ?? "").trim();
    if (support) exits.push(`<a href="mailto:${esc(support)}">${T(lang, "Írok egy munkatársnak")}</a>`);
    // ⛔ No empty rail: with nothing to offer we do not draw a divider under a void.
    const exitRow = exits.length ? `<div class="pay-exits">${exits.join("")}</div>` : "";
    // ⛔ Elek F-2: a buyer who stepped back was told "Fizetés elutasítva — A fizetés
    // nem sikerült". Their own choice, read back to them as a bank's refusal. The
    // back-out gets its own screen: a NEUTRAL state band (not the red of a fault),
    // the words for what actually happened, and a "continue" — not a "retry",
    // because nothing failed. "Másik kártyát adok meg" is dropped here: the card
    // was never the problem.
    if (info?.outcome === "cancelled") {
      const go = info?.retryUrl
        ? `<p style="margin:0 0 14px"><a class="citui-btn citui-btn--primary" href="${esc(info.retryUrl)}">${T(lang, "Folytatom a fizetést")}</a></p>`
        : "";
      const calmExits: string[] = [];
      if (info?.adminUrl) calmExits.push(`<a href="${esc(info.adminUrl)}">${T(lang, "Vissza a kezelőfelületre")}</a>`);
      if (support) calmExits.push(`<a href="mailto:${esc(support)}">${T(lang, "Írok egy munkatársnak")}</a>`);
      const calmRow = calmExits.length ? `<div class="pay-exits">${calmExits.join("")}</div>` : "";
      return layout(
        T(lang, "Fizetés megszakítva"),
        `<div class="panel" style="max-width:520px;margin:48px auto;text-align:center">
        <span class="pay-state pay-state--neutral">${T(lang, "Fizetés megszakítva")}</span>
        <h2>${T(lang, "Megszakította a fizetést")}</h2>
        <p style="margin:0 0 14px"><b>${T(lang, "Nem terheltünk semmit.")}</b> ${T(lang, "A megrendelése megmaradt — amikor szeretné, innen folytathatja.")}</p>
        ${payItemLine(lang, info?.productName, T(lang, "Citoviso honlap{amount}", { amount: info?.amount ? ` — ${esc(fmtHuf(info.amount, info.currency))}` : "" }))}
        ${go}
        ${refLine}
        ${calmRow}</div>`,
        { chrome: false, head: payCopyScript(lang) },
      );
    }
    return layout(
      T(lang, "Fizetés elutasítva"),
      `<div class="panel" style="max-width:520px;margin:48px auto;text-align:center">
        <span class="pay-state pay-state--bad">${T(lang, "Fizetés elutasítva")}</span>
        <h2 class="q-bad">${T(lang, "A fizetés nem sikerült")}</h2>
        <p style="margin:0 0 14px"><b>${T(lang, "Nem történt terhelés.")}</b> ${T(lang, "A megrendelése megmaradt — ugyanezen a linken újrapróbálhatja.")}</p>
        ${payItemLine(lang, info?.productName, T(lang, "Citoviso honlap{amount}", { amount: info?.amount ? ` — ${esc(fmtHuf(info.amount, info.currency))}` : "" }))}
        ${retry}
        ${refLine}
        ${exitRow}</div>`,
      { chrome: false, head: payCopyScript(lang) },
    );
  }
  // Payment captured but activation did NOT complete (e.g. mock not approved yet,
  // render/photo-policy failure). Never claim the site is live or that credentials
  // were e-mailed — tell the buyer the truth: payment received, site under final
  // check, we'll e-mail when it's ready. The operator resolves it from the console.
  //
  // ⛔ The subscription box belongs here TOO. The card has already been charged and
  // ensureSubscriptionForOrder has already anchored the renewal, so the standing
  // obligation exists whether or not the site finished building — a buyer who only
  // sees this screen would otherwise learn about the next charge from their bank
  // statement. (Own gap, caught reviewing FK-005b: contract ⑪ says "the
  // confirmation", and this is one.) With no subscription row yet `renewal` is null
  // and the box says what we actually know instead of inventing a date.
  if (!activated) {
    return paySplitLayout(lang, {
      title: T(lang, "Sikeres fizetés"),
      headline: T(lang, "Sikeres fizetés — köszönjük!"),
      // ⛔ Never claim the site is live or that credentials were e-mailed: it is
      // not, and they were not. The left column states what IS true.
      sub: T(lang, "A terhelés megtörtént. Az oldalát még véglegesítjük."),
      left: `<div class="pd-note">${T(
        lang,
        "Amint elérhető, a pontos címet és a belépési adatait {b} — általában néhány órán belül.",
        { b: `<b>${T(lang, "e-mailben elküldjük")}</b>` },
      )}</div>`,
      cardHead: cardHead(lang, info, paidPill),
      cardBody: `${subscriptionBox(lang, info, false)}${refBlock}`,
      pixel: pixelPurchase,
      support: info?.supportEmail ?? null,
    });
  }
  const site = info?.siteUrl;
  const businessName = info?.businessName ?? info?.productName ?? "";
  // ⛔ Elek 4: a continued trial got NO credentials mail (activation only issues a
  // login that did not exist) — telling them we sent one sends them hunting for it.
  const existing = Boolean(info?.accountExisted && info?.username);
  // ⛔ ADR-0366 (Elek 10-11 B2): no username = activation issued NO login (no address to send it
  // to, or the issue failed) — then no mail went out either, and the page may not say it did.
  // What is true: payment fine, the login is not out yet, and who to write to for it.
  const noLogin = !existing && !info?.username;
  const supportMail = info?.supportEmail ?? null;
  const mailNote = existing
    ? T(lang, "A fiókja változatlan: ugyanazzal a felhasználónévvel és jelszóval lép be, mint eddig.")
    : noLogin
      ? T(lang, "A belépési adatait még nem tudtuk kiadni, mert nincs e-mail-cím, ahová elküldhetnénk.") +
        " " +
        (supportMail
          ? T(lang, "Írjon nekünk ide: {email}, és elküldjük.", { email: `<a href="mailto:${esc(supportMail)}">${esc(supportMail)}</a>` })
          : T(lang, "Kérjük, vegye fel velünk a kapcsolatot, és elküldjük."))
      : info?.contactEmail
        ? T(lang, "Elküldtük a belépési adatait ide: {email}.", { email: `<b>${esc(info.contactEmail)}</b>` })
        : T(lang, "A belépési adatait e-mailben küldtük el.");
  // ⛔ Elek T-3: no password travels by mail any more — the line says where it IS set.
  const setUrl = !existing && /^https?:\/\//.test(info?.passwordSetUrl ?? "") ? info!.passwordSetUrl! : null;
  const userLine = info?.username
    ? payRow(
        T(lang, "Felhasználónév"),
        `${esc(info.username)} <span class="pd-soft">${
          existing
            ? T(lang, "(a jelszava nem változott)")
            : setUrl
              ? T(lang, "(a jelszót most, itt állíthatja be)")
              : T(lang, "(a jelszó-beállító link az e-mailben)")
        }</span>`,
      )
    : payRow(T(lang, "Felhasználónév"), noLogin ? T(lang, "Még nincs kiadva — lásd lent.") : T(lang, "A felhasználónevet és a jelszó-beállító linket e-mailben küldtük."));
  const setForm = setUrl
    ? `<form class="pd-pwset" method="post" action="${esc(setUrl)}">
        <p class="pd-sect" style="margin-top:12px">${T(lang, "Állítsa be most a jelszavát")}</p>
        <label class="pd-soft" for="pdPw1">${T(lang, "Új jelszó")}</label>
        <input class="citui-input" id="pdPw1" name="password" type="password" required minlength="8" autocomplete="new-password">
        <label class="pd-soft" for="pdPw2">${T(lang, "Új jelszó még egyszer")}</label>
        <input class="citui-input" id="pdPw2" name="password2" type="password" required minlength="8" autocomplete="new-password">
        <button class="pd-cta" type="submit">${T(lang, "Beállítom és belépek")}</button>
        <p class="pd-soft" style="margin:8px 0 0;font-size:12.5px">${T(lang, "Ha most nem ér rá: a jelszó-beállító linket e-mailben is elküldtük.")}</p>
      </form>`
    : "";
  // The link the buyer must be able to click: their OWN admin, never ours.
  //
  // ⛔ NO bare "/login" fallback any more. Measured on the confirmation screen:
  // with publicSiteUrl unset the page printed "Belépés: /login" — half a path,
  // which tells a paying customer nothing and cannot be clicked anywhere useful.
  // Without an absolute URL we say what IS true: the credentials mail carries it.
  const loginHref = /^https?:\/\//.test(info?.loginUrl ?? "") ? info!.loginUrl! : null;
  const loginLabel = loginHref ? loginHref.replace(/^https?:\/\//, "") : null;
  const loginLine = loginHref
    ? payRow(T(lang, "Belépés"), `<a href="${esc(loginHref)}">${esc(loginLabel!)}</a>`)
    : payRow(T(lang, "Belépés"), T(lang, "A belépés pontos címét az e-mailben küldjük el."));
  // ADR-0402 "A" ②: what happens to the ordered own domain — the activation letter's sentence.
  const domainNote = info?.domain
    ? `<div class="pd-note" data-pay-domain>${esc(domainStateText(lang, info.domain))}</div>`
    : "";
  // ⑤ The address as an OBJECT: copyable, openable, and it survives a long URL.
  // With no live URL yet we say that instead of printing half a promise.
  const left = site
    ? `${payPreviewBox(lang, {
        siteUrl: site,
        name: businessName,
        shotUrl: info?.preview?.shotUrl ?? null,
        photoUrl: info?.preview?.photoUrl ?? null,
      })}
      <div class="pd-urlrow">
        <span class="pd-u" id="paySiteUrl">${esc(site.replace(/^https?:\/\//, "").replace(/\/+$/, ""))}</span>
        <button type="button" class="pd-ghost" data-copy-target="paySiteUrl">${T(lang, "Cím másolása")}</button>
        <a class="pd-ghost" href="${esc(site)}" target="_blank" rel="noopener">${T(lang, "Megnyitom")} ↗</a>
      </div>${domainNote}`
    : `${domainNote}<div class="pd-note">${T(lang, "Az oldala elkészült. Néhány percen belül elérhető lesz — a pontos címet e-mailben küldjük.")}</div>`;
  return paySplitLayout(lang, {
    title: T(lang, "Sikeres fizetés — az oldala él"),
    headline: site
      ? T(lang, "Sikeres fizetés — az oldala él.")
      : T(lang, "Sikeres fizetés — köszönjük!"),
    sub: businessName
      ? // ⛔ Nem „A(z)": a felhasználó ne ragozzon helyettünk — a névelőt a
        // huArticle() dönti el a névből (hu.ts), ahogy a tenant-admin is teszi.
        T(lang, "{Art} {name} honlapja ebben a percben elérhető az interneten.", {
          Art: huArticle(businessName),
          name: `<b>${esc(businessName)}</b>`,
        })
      : T(lang, "A honlapja ebben a percben elérhető az interneten."),
    left,
    cardHead: cardHead(lang, info, paidPill),
    cardBody: `${subscriptionBox(lang, info, false)}
      <div class="pd-hr"></div>
      <p class="pd-sect">${T(lang, "A belépése")}</p>
      ${userLine}
      ${loginLine}
      ${payRow(
        T(lang, "Mit szerkeszthet"),
        T(lang, "A bemutatkozó szöveget, a képeket és az elérhetőségeit — nem kell hozzá szakember."),
      )}
      <p class="pd-soft" style="margin:10px 0 0;font-size:12.5px"${existing ? " data-pay-account-kept" : ""}>${mailNote}</p>
      ${
        setForm
          ? setForm
          : loginHref && !noLogin
            ? `<a class="pd-cta" href="${esc(loginHref)}">${T(lang, "Belépek és szerkesztem")}</a>`
            : ""
      }
      ${refBlock}`,
    pixel: pixelPurchase,
    support: info?.supportEmail ?? null,
  });
}

/**
 * A provenance-tábla MEZŐ-nevének emberi alakja (Elek FK-004 Z5). A tábla eddig a nyers
 * adatbázis-mezőt írta ki (`places_match`, `portal_profile`). ⚠️ Az ismeretlen mezőt itt
 * sem találgatjuk: alsó vonás → szóköz, tehát egy ÚJ mező olvashatóan jelenik meg, nem
 * tűnik el és nem lesz hazug.
 */
function provFieldLabel(field: string, lang: string): string {
  const known: Record<string, string> = {
    discovery: T(lang, "felfedezés"),
    email: T(lang, "e-mail"),
    phone: T(lang, "telefon"),
    website: T(lang, "honlap"),
    places_match: T(lang, "Maps-párosítás"),
    portal_profile: T(lang, "portál-profil"),
  };
  return known[field] ?? field.replace(/_/g, " ");
}

/**
 * Az ADAT FORRÁSÁNAK emberi neve (Elek FK-004 Z5). A nyers értékek (`google_places`,
 * `presence_check`, `places_match`, `portal:zimmerinfo`) adatbázis-azonosítók: az
 * operátornak semmit nem mondanak, és a lapon alsó vonással jelentek meg. ⛔ EGY
 * regiszter, mert ugyanez az érték két helyen renderelődik (forrás-link és a
 * „Honnan jött az adat" tábla) — két másolat garantáltan elcsúszna.
 * Ismeretlen értéket nem találgatunk: olvashatóvá tesszük.
 */
export function sourceLabel(source: string, lang = consoleLang()): string {
  const known: Record<string, string> = {
    osm: "OpenStreetMap", // i18n-exempt: márkanév
    google_places: "Google Maps", // i18n-exempt: márkanév
    presence_check: T(lang, "honlap-ellenőrzés"),
    places_match: T(lang, "Maps-párosítás"),
    web_search_backfill: T(lang, "webes keresés"),
    contact_scrub: T(lang, "elérhetőség-tisztítás"),
    owner_intro: T(lang, "a tulaj bemutatkozása"),
  };
  if (known[source]) return known[source]!;
  const portal = /^portal:(.+)$/.exec(source);
  if (portal) return T(lang, "portál — {name}", { name: portal[1]!.replace(/_/g, " ") });
  return source.replace(/_/g, " ");
}

// Segment hypothesis labels for the prospect create form.
const SEGMENTS = (lang = "hu"): readonly { id: string; label: string }[] => [
  { id: "nincs_honlap", label: T(lang, "nincs honlap") },
  { id: "0_labnyom", label: T(lang, "0 lábnyom") },
  { id: "van_labnyom", label: T(lang, "van lábnyom") },
  { id: "elavult", label: T(lang, "elavult oldal") },
];

/**
 * A szegmens EMBERI neve — ugyanabból a regiszterből, amiből a legördülő épül
 * (Elek FK-004 Z5). A piszkozat-lap címe a NYERS adatbázis-értéket írta ki
 * (`nincs_honlap`, alsó vonással), miközben ugyanazon a képernyőn a választó már
 * helyesen „nincs honlap"-ot mutatott: EGY érték, két alak, ugyanazon a lapon.
 * Ismeretlen id-t nem találgatunk — olvashatóvá tesszük (alsó vonás → szóköz).
 */
function segmentLabel(id: string | null | undefined, lang: string): string {
  if (!id) return "";
  return SEGMENTS(lang).find((s) => s.id === id)?.label ?? id.replace(/_/g, " ");
}

/**
 * A követett link állapotának EMBERI neve. A sor eddig a nyers, angol adatbázis-
 * értéket viselte (`sent`, `order_intent`) magyar szöveg mellett — az operátornak
 * a `created` és a `sent` közti különbség így semmit nem mondott.
 * ⛔ A sorrend a `data.ts` STATUS_ORDER-jét tükrözi; új állapotnál ITT is név kell,
 * különben az olvashatóvá tett nyers érték marad (nem hazudik, csak csúnya).
 */
function prospectStatusLabel(status: string, lang: string): string {
  const map: Record<string, string> = {
    created: T(lang, "elkészült"),
    sent: T(lang, "kiküldve"),
    opened: T(lang, "megnyitotta"),
    engaged: T(lang, "nézelődött"),
    order_intent: T(lang, "rendelni kezdett"),
    converted: T(lang, "megrendelte"),
  };
  return map[status] ?? status.replace(/_/g, " ");
}

/**
 * Opt-out block of one prospect row — approved plan B (owner, 2026-09-06):
 * the revocation stays CLOSED behind a <details>, because lifting an opt-out is
 * only lawful on the recipient's own request (GDPR/Grt.) and must not fire from a
 * stray click. The reason field is mandatory and the history is always shown, so
 * "why is everyone unsubscribed?" is answerable from the page itself.
 *
 * Renders nothing when there is neither an active opt-out nor any history — an
 * untouched prospect row stays as quiet as it is today.
 */
function optoutBox(p: ProspectView, leadId: string, lang: string): string {
  if (!p.unsubscribedAt && !p.optoutLog.length) return "";
  const log = p.optoutLog.length
    ? `<ul class="ob-log">${p.optoutLog
        .map(
          (e) =>
            `<li><b>${esc(e.createdAt.slice(0, 16).replace("T", " "))}</b> · ${
              e.action === "resubscribe"
                ? T(lang, "visszavonva — {actor}", { actor: esc(e.actor) })
                : T(lang, "leiratkozott — a címzett kattintott")
            }${e.reason ? ` · ${esc(e.reason)}` : ""}</li>`,
        )
        .join("")}</ul>`
    : // Honest empty state: the log starts on the day it was switched on (0053),
      // so an older opt-out has no entry — and we do not invent one (§B.17).
      `<p class="ob-log mut small" style="margin:8px 0 0">${T(lang, "Naplóbejegyzés nincs — ez a leiratkozás a napló bekapcsolása előtti.")}</p>`;
  if (!p.unsubscribedAt) {
    // Revoked earlier: the trail stays visible, the form is gone (nothing to revoke).
    return `<div class="optout-box optout-box--past">${log}</div>`;
  }
  return `<div class="optout-box">
    <details>
      <summary>${T(lang, "Leiratkozás visszavonása ▸")}</summary>
      <p class="ob-law">${T(lang, "A leiratkozás a CÍMZETTÉ — visszavonni csak akkor szabad, ha ő maga kérte. Az indoklás kötelező, és naplóba kerül a nevedhez.")}</p>
      <form method="post" action="/prospect/${esc(p.id)}/resubscribe" class="ob-form">
        <input type="hidden" name="leadId" value="${esc(leadId)}">
        <input type="text" name="reason" required minlength="3"
          placeholder="${esc(T(lang, "Mire hivatkozva? (pl. „telefonon visszakérte a megkeresést”)"))}">
        <button type="submit">${T(lang, "Visszavonás")}</button>
      </form>
    </details>
    ${log}
  </div>`;
}

/**
 * A KÉP-KAPU KIÍRT ÁLLAPOTA (ADR-0131) — amit a szerver megtagadott, és miért.
 * A `where` mondja meg, melyik úton történt: a jóváhagyáson vagy a követett link
 * készítésén. Ugyanaz a kapu, két belépési pont.
 */
export interface PhotoGateView {
  readonly artifactId: string;
  readonly verdict: "broken" | "unknown" | "nophoto";
  readonly sentence: string;
  readonly broken: readonly { url: string; reason: string; refs: number }[];
  readonly where: "artifact" | "prospect";
  /** A kép nélküli kiküldést vállalta, de INDOKLÁS nélkül (ADR-0150). */
  readonly reasonMissing?: boolean;
}

/**
 * A KÉP NÉLKÜLI KIKÜLDÉS kivétel-űrlapja (ADR-0150, jóváhagyott terv: „B" változat,
 * `assets/design-refs/console/nophoto-gate/`).
 *
 * ⛔ KÉT LÉPÉS, SZÁNDÉKOSAN: a doboz először csak a rendes kiutat kínálja, a kivétel
 * egy külön, kimondott kattintás mögött nyílik — a `<details>` miatt JS NÉLKÜL is.
 * ⛔ AZ INDOKLÁS KÖTELEZŐ: a `required minlength` a natív fék, a számláló a kényelem,
 * a GARANCIA viszont a szerver (`isUsableAckReason`) — ami JS nélkül is áll.
 */
function noPhotoAckForm(artifactId: string, reasonMissing: boolean): string {
  const lang = consoleLang();
  const id = `npr-${artifactId}`;
  return `<details class="pg-exc"${reasonMissing ? " open" : ""}>
      <summary>${T(lang, "Mégis kiküldöm fotó nélkül…")}</summary>
      <form method="post" action="/artifact/${esc(artifactId)}/curate" class="pg-form">
        <input type="hidden" name="decision" value="approve">
        <input type="hidden" name="ackNoPhoto" value="1">
        <label for="${esc(id)}">${T(lang, "Miért megy ki fotó nélkül?")} <span class="pg-req">${T(lang, "(kötelező)")}</span></label>
        <div class="pg-fields">
          <textarea id="${esc(id)}" name="noPhotoReason" rows="2" required minlength="10"
            data-np-reason="${esc(artifactId)}"
            placeholder="${T(lang, "Pl.: a tulaj telefonon azt kérte, a saját képeit ő tölti majd fel; a portálon sincs egyetlen fotója sem.")}"></textarea>
          <button class="bad small" type="submit" data-np-submit="${esc(artifactId)}">${T(lang, "Vállalom — fotó nélkül hagyom jóvá")}</button>
        </div>
        <p class="pg-count short" data-np-count="${esc(artifactId)}">${T(lang, "Még {n} karakter kell az indokláshoz.", { n: "10" })}</p>
        ${
          reasonMissing
            ? `<p class="pg-err">${T(lang, "Az indoklás kötelező — a kivétel a naplóba kerül, hogy utólag is látszódjon, ki és miért vállalta.")}</p>`
            : ""
        }
      </form>
    </details>`;
}

/**
 * A MEGTAGADÁS KÉPERNYŐJE. Nem néma blokk és nem is egy „biztos?" felugró: kiírja,
 * MELYIK kép, MIÉRT nem érhető el, és MI a következménye a leadnél — majd felkínálja
 * a két valódi kiutat (friss adat + újragenerálás, vagy kimondott tudomásulvétel).
 *
 * ⛔ Az `unknown` ágon NINCS tudomásulvétel: ott nem törött kép van, hanem nincs
 * renderelt lap — azt nem lehet lenyugtázni, azt újra kell generálni.
 * ⛔ A `nophoto` ágon (ADR-0150) a tudomásulvétel INDOKLÁST kér, és a kivétel egy
 * külön kattintás mögött van: a kép nélküli kiküldés nem lehet az alapút.
 */
function photoGateBox(g: PhotoGateView, artifactId: string): string {
  const lang = consoleLang();
  const list = g.broken.length
    ? `<ul class="pg-list">${g.broken
        .slice(0, 12)
        .map(
          (b) =>
            `<li><span class="pg-why">${esc(b.reason)}</span><br><span class="mut small">${esc(b.url)}</span>${
              b.refs > 1 ? ` <span class="mut small">${T(lang, "({n} helyen a lapon)", { n: String(b.refs) })}</span>` : ""
            }</li>`,
        )
        .join("")}${
        g.broken.length > 12
          ? `<li class="mut small">${T(lang, "…és további {n} kép", { n: String(g.broken.length - 12) })}</li>`
          : ""
      }</ul>`
    : "";
  const ack =
    g.verdict === "broken"
      ? `<form method="post" action="/artifact/${esc(artifactId)}/curate" class="pg-ack">
           <input type="hidden" name="decision" value="approve">
           <input type="hidden" name="ackBrokenPhotos" value="1">
           <button class="bad small" type="submit">${T(lang, "Tudomásul veszem — törött képekkel hagyom jóvá")}</button>
         </form>`
      : g.verdict === "nophoto"
        ? noPhotoAckForm(artifactId, g.reasonMissing === true)
        : "";
  // A FEJLÉC arra a kérdésre válaszoljon, ami a baj: a „képei törötten mennének ki"
  // egy KÉP NÉLKÜLI lapról hamis állítás lenne (§B.17).
  const head =
    g.verdict === "nophoto"
      ? g.where === "prospect"
        ? T(lang, "A követett link NEM készült el — a lap FOTÓ NÉLKÜL menne ki")
        : T(lang, "A jóváhagyás NEM történt meg — a lap FOTÓ NÉLKÜL menne ki")
      : g.where === "prospect"
        ? T(lang, "A követett link NEM készült el — a mock képei törötten mennének ki")
        : T(lang, "A jóváhagyás NEM történt meg — a mock képei törötten mennének ki");
  const next =
    g.verdict === "unknown"
      ? T(lang, "Ehhez a mockhoz nincs megnézhető renderelt lap — generáld újra, a tudomásulvétel itt nem segít.")
      : g.verdict === "nophoto"
        ? T(
            lang,
            "A rendes kiút: „Adatok újragyűjtése” a lead lapján (a portál-adatlapok gyakran élnek, csak a tárolt kép-URL avult el), majd új mock.",
          )
        : T(lang, "A rendes kiút: „Adatok újragyűjtése” a lead lapján, majd új mock. Ha mégis ezt küldöd ki, mondd ki külön — a döntés az artefaktumra kerül.");
  return `<div class="pg-box" id="photo-gate-${esc(artifactId)}" role="alert">
      <div class="pg-head">${ic("alert", 16)} ${head}</div>
      <p class="pg-lead">${esc(g.sentence)}</p>
      ${list}
      <p class="pg-next">${next}</p>
      ${ack}
      ${g.verdict === "nophoto" ? `<script>${noPhotoReasonScript(artifactId)}</script>` : ""}
    </div>`;
}

/**
 * A SZÁMLÁLÓ — kényelem, nem garancia. A gombot addig tiltja, amíg az indoklás rövid,
 * és KIMONDJA, hány karakter hiányzik. ⛔ JS nélkül a gomb aktív marad, a beküldést a
 * natív `required minlength` fogja meg, és ha az is kimarad, a SZERVER — a kivétel
 * soha nem múlhat azon, fut-e a szkript.
 */
function noPhotoReasonScript(artifactId: string): string {
  const lang = consoleLang();
  return `(function(){
    var ta=document.querySelector('[data-np-reason="${jsStr(artifactId)}"]');
    var btn=document.querySelector('[data-np-submit="${jsStr(artifactId)}"]');
    var cnt=document.querySelector('[data-np-count="${jsStr(artifactId)}"]');
    if(!ta||!btn||!cnt) return;
    var MIN=10;
    function sync(){
      var n=ta.value.trim().length, ok=n>=MIN;
      btn.disabled=!ok;
      cnt.className='pg-count'+(ok?'':' short');
      cnt.textContent=ok
        ? ${jsonForScript(T(lang, "Indoklás rendben — {n} karakter."))}.replace('{n}',n)
        : ${jsonForScript(T(lang, "Még {n} karakter kell az indokláshoz."))}.replace('{n}',MIN-n);
    }
    ta.addEventListener('input',sync); sync();
  })();`;
}

/**
 * What ACTUALLY went out on this tracked link, per channel (Elek FK-004 Z3).
 *
 * ⛔ The row used to print „✓ E-mail elküldve" from `sentAt` — the CHANNEL-AGNOSTIC
 * first-touch stamp, which `sendOutreachPair` also sets. A mobile-only outreach
 * would therefore have claimed a letter that never left. (Measured 2026-09-13: 0
 * such rows in the park today — the defect is latent, not visible, and it is fixed
 * here because the label must derive from what it MEASURES, not from a column that
 * happens to correlate.)
 */
function channelPills(p: ProspectView, lang: string): string {
  const when = (iso: string): string => esc(iso.slice(0, 16).replace("T", " "));
  const pills: string[] = [];
  if (p.emailSentAt) {
    pills.push(`<span class="pill approved">✓ ${T(lang, "E-mail elküldve · {date}", { date: when(p.emailSentAt) })}</span>`);
  }
  // ADR-0083: the pair IS the mobile act — the MMS stamp is the claim, the SMS is its
  // companion, so a half-pair must not read as a completed mobile outreach.
  if (p.mmsSentAt && p.smsSentAt) {
    pills.push(`<span class="pill approved">✓ ${T(lang, "Mobil (MMS+SMS) elküldve · {date}", { date: when(p.mmsSentAt) })}</span>`);
  } else if (p.mmsSentAt || p.smsSentAt) {
    pills.push(`<span class="pill rejected">${T(lang, "Mobil: FÉLBEMARADT páros · {date}", { date: when((p.mmsSentAt ?? p.smsSentAt)!) })}</span>`);
  }
  if (pills.length) return pills.join("\n            ");
  return `<span class="pill">${T(lang, "még egyik csatornán sem ment ki")}</span>`;
}

/** Tracked-outreach panel: create the /p/<token> prospect + funnel status. */
function prospectsPanel(
  prospects: ProspectView[],
  d: LeadDetail,
  photoGate: PhotoGateView | null = null,
): string {
  const lang = consoleLang();
  // The tracked link points at an APPROVED mock — offer creation only then.
  const approved = d.artifacts.find((a) => a.status === "approved");
  // With SEVERAL approved mocks the operator could not tell WHICH one the link
  // would carry (Elek GY, 2026-09-05) — name it on the form itself.
  const approvedCount = d.artifacts.filter((a) => a.status === "approved").length;
  const whichMock = approved
    ? `<p class="mut small" style="margin:0 0 6px">${T(lang, "A link ehhez a mockhoz készül: {skin} · {date}{more}", {
        skin: esc(String((approved.inputs as Record<string, unknown>).skin ?? approved.id.slice(0, 8))),
        date: esc(approved.generatedAt.slice(0, 16).replace("T", " ")),
        more: approvedCount > 1 ? T(lang, " (a legutóbb jóváhagyott — összesen {n} jóváhagyott él)", { n: approvedCount }) : "",
      })}</p>`
    : "";
  // ⛔ AZ ÉLŐ LINK LEVEZETETT, NEM TÁROLT (jóváhagyott terv „A",
  // assets/design-refs/console/outreach-link-live-archive/ — tulajdonosi döntés 2026-09-14).
  // A `getProspects` a legutóbb létrehozott, NEM archivált sort jelöli meg; itt csak
  // olvassuk. Ha minden link archivált, NINCS élő — ez legitim állapot, és ki is mondjuk.
  const live = prospects.find((p) => p.isLive) ?? null;
  const earlier = prospects.filter((p) => !p.isLive);
  // ③ A KATTINTÁS ELŐTT mondjuk ki, mi lesz a mostanival — nem visszautasító sávban.
  // A sáv ÁLLANDÓAN látszik (JS nélkül is), a gomb megerősítése csak ráadás.
  const liveWarning = live
    ? `<div class="con-livewarn">${T(lang, "⚠ Már van ÉLŐ link ehhez a leadhez. Ha újat készítesz, AZ lesz az élő, a mostani a korábbiak közé kerül — a leadhez korábban kiküldött cím ettől még a RÉGI linkre mutat, és az meg is nyílik.")}</div>`
    : "";
  // A megtagadás ITT jelenik meg, ahol a kattintás történt — nem egy másik fülön.
  const gateBox =
    photoGate && photoGate.where === "prospect" ? photoGateBox(photoGate, photoGate.artifactId) : "";
  const createForm = approved
    ? gateBox +
      whichMock +
      `<form method="post" action="/lead/${esc(d.id)}/prospect" class="row" style="flex-wrap:wrap;gap:8px"${
        live
          ? ` onsubmit="return confirm('${esc(jsStr(T(lang, "Már van ÉLŐ link ehhez a leadhez. Ha újat készítesz, az lesz az élő, a mostani a korábbiak közé kerül. A leadhez korábban kiküldött cím ettől még a RÉGI linkre mutat. Folytatod?")))}')"`
          : ""
      }>
        <input type="hidden" name="artifactId" value="${esc(approved.id)}">
        <select name="segment">${SEGMENTS(lang).map(
          (s) =>
            `<option value="${esc(s.id)}"${d.qualification === "no_site" && s.id === "nincs_honlap" ? " selected" : ""}${d.qualification === "outdated" && s.id === "elavult" ? " selected" : ""}${d.qualification === "modern" && s.id === "van_labnyom" ? " selected" : ""}>${esc(s.label)}</option>`,
        ).join("")}</select>
        <input type="email" name="email" value="${esc(outreachPrefill(d.raw as { email?: string; otherEmails?: string[] }))}" placeholder="${T(lang, "címzett e-mail címe")}" style="min-width:220px">
        <button type="submit">${T(lang, "Követett link készítése")}</button>
      </form>
      ${
        // ⑤ A MEZŐ A KÖVETKEZMÉNYT MONDJA, nem azt, hogy „(opcionális)" (jóváhagyott
        // terv „A"). Az „opcionális" igaz volt, de félrevezető: a link tényleg elkészül
        // cím nélkül — csak épp a rendszer NEM tud levelet küldeni vele, és ezt az
        // operátor csak a piszkozat-lapon tudta meg. JS nélkül is itt áll.
        `<p class="mut small" style="margin:6px 0 0">${T(lang, "Cím nélkül is elkészül a link (kézzel elküldhető) — de a rendszer nem tud levelet küldeni, amíg nincs cím.")}</p>`
      }
      ${liveWarning}`
    : `<p class="mut small">${T(lang, "Követett link jóváhagyott mockhoz készíthető (előbb kuráció).")}</p>`;

  // ① EGY ÉLŐ KÁRTYA KIEMELVE, a többi a „Korábbi linkek" alatt. ⚠️ A jóváhagyott mock
  // „Archív linkek"-et írt; a valódi adatban viszont a régebbi linkek TÖBBSÉGE sosem lett
  // archiválva — csak újabb készült utánuk. Őket „archív"-nak nevezni valótlan állítás
  // lenne a képernyőn (§B.17 magunkra is áll), ezért a szekció „Korábbi linkek", és az
  // „archiválva" pirula CSAK azon ül, amit az operátor tényleg archivált. A szerkezet
  // (egy kiemelt élő + összecsukott többi) a terv szerinti.
  const card = (p: ProspectView): string => {
      const link = `/p/${p.token}`;
      return `<div class="con-linkcard${p.isLive ? " con-linkcard--live" : " con-linkcard--old"}" data-cit-link="${p.isLive ? "live" : "old"}">
        <div class="row" style="justify-content:space-between;margin-top:0">
          <span>
            ${
              p.isLive
                ? `<span class="pill con-pill-live">${T(lang, "ÉLŐ — ez megy a leadhez")}</span>`
                : `<span class="pill">${p.archivedAt ? T(lang, "archiválva · {date}", { date: esc(p.archivedAt.slice(0, 16).replace("T", " ")) }) : T(lang, "korábbi")}</span>`
            }
            <span class="pill ${p.status === "order_intent" || p.status === "converted" ? "approved" : ""}">${esc(prospectStatusLabel(p.status, lang))}</span>
            ${p.segment ? `<span class="pill">${esc(segmentLabel(p.segment, lang))}</span>` : ""}
            ${channelPills(p, lang)}
            ${p.unsubscribedAt ? `<span class="pill rejected">${T(lang, "leiratkozott · {date}", { date: esc(p.unsubscribedAt.slice(0, 16).replace("T", " ")) })}</span>` : ""}
          </span>
          <span class="mut small">${esc(p.createdAt.slice(0, 16).replace("T", " "))}</span>
        </div>
        <div class="small" style="margin-top:6px">
          <a href="${esc(ownViewHref(link))}" target="_blank">${esc(link)}</a>
          ${
            // ⛔ KÉT HIBA EGY SORBAN, mindkettőt javítva (2026-09-15):
            // ① A link alapértelmezett navigációja ELVISZI A LAPOT, ha a vágólap-hívás
            //    dob (engedély, nem-biztonságos kontextus) — a `return false` a végén
            //    ilyenkor sosem fut le. A `preventDefault()` ezért ELSŐ.
            // ② A régi gomb HAZUDOTT: a feliratot szinkronban „másolva"-ra írta, holott a
            //    `writeText` PROMISE-t ad — elutasításkor is „másolva" maradt. Most a
            //    felirat a TÉNYLEGES eredményt mondja, és bukásnál megmondja a kiutat
            //    (a `/p/…` cím ott áll mellette, kézzel másolható).
            `<a class="con-linkact" href="${esc(link)}" style="margin-left:10px"
              onclick="${esc(
                // A felirat AZONNAL vált — de csak a folyamatra, nem az eredményre: a
                // `writeText` promise-t ad, és az eredményt csak a rendezés után tudjuk.
                // Így a kezelő kap rögtön visszajelzést, és a lap egyetlen pillanatban
                // sem állít sikert, ami esetleg nem történt meg (§B.17).
                `event.preventDefault();var b=this;b.textContent='${jsStr(T(lang, "másolás…"))}';` +
                  `navigator.clipboard.writeText(location.origin+'${jsStr(link)}')` +
                  `.then(function(){b.textContent='${jsStr(T(lang, "másolva"))}'})` +
                  `.catch(function(){b.textContent='${jsStr(T(lang, "nem sikerült — másold a fenti címet"))}'})`,
              )}">${T(lang, "link másolása")}</a>`
          }
        </div>
        <div class="mut small" style="margin-top:4px">
          ${p.contactEmail ? `${esc(p.contactEmail)} · ` : ""}${p.views} megnyitás · ${p.events} esemény
          ${p.sentAt ? T(lang, " · kiküldve {date}", { date: esc(p.sentAt.slice(0, 16).replace("T", " ")) }) : ""}
        </div>
        ${
          // ⛔ FORGALOM EGY SOSEM KÜLDÖTT LINKEN (Elek FK-004 Z3). A lap egyszerre
          // állította, hogy „még nem ment ki" és hogy 119 esemény történt rajta — mindkettő
          // IGAZ, de együtt olvasva a szám lead-érdeklődésnek látszik. Mérve 2026-09-13:
          // 5 sosem-küldött linkből 3-on volt forgalom, és minden nézet ugyanarról a
          // Linux-desktop böngészőről jött, azaz SAJÁT megnyitás. A szám marad (adat),
          // csak megmondjuk, mi NEM lehet: a megkeresés címzettje.
          !p.sentAt && p.views > 0
            ? `<div class="small" style="margin-top:4px;color:var(--citui-bad-ink)">${T(
                lang,
                "⚠ Ez a link még egyik csatornán sem ment ki, tehát ez a forgalom NEM a megkeresés címzettjétől van — saját megnyitás, előnézet vagy teszt.",
              )}</div>`
            : ""
        }
        <div class="row con-linkacts" style="margin-top:6px">
          ${
            // ④ EGY ELSŐDLEGES GOMB KÁRTYÁNKÉNT. A régi lapon a navigáció, a navigáció és
            // az ÁLLAPOT-ÁTÍRÓ művelet ugyanazt a navy gradienst viselte — a felület nem
            // mondta meg, melyik kattintás ír. A küldés marad gomb; a Tevékenység és a
            // link-másolás LINK lett. (Küldeni csak az ÉLŐ linkről van értelme: a korábbi
            // sorok küldés-útja amúgy is elhal a cím-szintű egyszer-küldésen, ADR-0122.)
            !p.unsubscribedAt && p.isLive
              ? `<form method="get" action="/prospect/${esc(p.id)}/draft" style="display:inline;margin:0">
                   <button type="submit" class="con-ib">${ic("mail", 15)}${T(lang, "E-mail / SMS megnyitása — küldés ▸")}</button></form>`
              : ""
          }
          <a class="con-linkact" href="/prospect/${esc(p.id)}/activity">${T(lang, "Tevékenység — mit csinált ({v} megnyitás · {e} esemény) ▸", { v: p.views, e: p.events })}</a>
          ${
            // ⛔ THIS IS AN ACTION, NOT A STATE (Elek FK-004 ②). Labelled "Kiküldve —
            // mérés indul" and painted green (class "ok"), it read as a SENT badge —
            // and it only ever appears on the row that has NOT been sent, while the row
            // that actually went out has no button at all. The screen was therefore
            // inverted: the green "sent" mark sat on the unsent row. Imperative label,
            // no success colour; the real state is the "✓ E-mail elküldve" pill above.
            // ⛔ …AND IT IS IRREVERSIBLE, WITHOUT ASKING (B6, 2026-09-14). `markProspectSent`
            // stamps `email_sent_at`/`sent_at` with `WHERE … IS NULL` and the UI has no
            // un-mark: one stray click closes the e-mail channel for this outreach FOREVER,
            // and (ADR-0122, address-level one-shot) for the address on every other tracked
            // link too. The two real sends on the draft page both confirm first; this one —
            // the only one that changes state straight from the list — did not. Same
            // pattern, same page, stated BEFORE the click, never in a rejection banner.
            p.status === "created" && !p.unsubscribedAt
              ? `<form method="post" action="/prospect/${esc(p.id)}/sent" style="display:inline;margin:0"
                   onsubmit="return confirm('${esc(
                     jsStr(
                       T(
                         lang,
                         "Megjelölöd kiküldöttként? Ezzel LEZÁRUL az e-mail csatorna ezen a megkeresésen — a rendszerből utána már nem küldhető ki a levél, és a felületről ez nem vonható vissza. Csak akkor nyomd meg, ha tényleg elküldted.",
                       ),
                     ),
                   )}')">
                   <input type="hidden" name="leadId" value="${esc(d.id)}">
                   <button type="submit" class="ghost">${T(lang, "Megjelölöm kiküldöttként")}</button></form>`
              : ""
          }
          ${
            // ② AZ ARCHIVÁLÁS NEM TÖRLÉS — és a kérdés ezt ki is mondja. A `/p/<token>` cím
            // továbbra is megnyílik (a leadnek már kiküldhettük), csak nem ez lesz az ÉLŐ.
            // VISSZAVONHATÓ: egy téves kattintás nem zsákutca (a ház mintája az opt-out
            // `resubscribe`-ja — csak itt nincs jogi állapot, ezért indoklás sem kell).
            p.archivedAt
              ? `<form method="post" action="/prospect/${esc(p.id)}/unarchive" style="display:inline;margin:0;margin-left:auto">
                   <input type="hidden" name="leadId" value="${esc(d.id)}">
                   <button type="submit" class="ghost">${T(lang, "Visszaállítás")}</button></form>`
              : `<form method="post" action="/prospect/${esc(p.id)}/archive" style="display:inline;margin:0;margin-left:auto"
                   onsubmit="return confirm('${esc(jsStr(T(lang, "Archiválod ezt a linket? A /p/… cím továbbra is megnyílik (a leadnek már kiküldhettük), de nem ez lesz az ÉLŐ, és megkeresés nem indul róla. Bármikor visszaállítható.")))}')">
                   <input type="hidden" name="leadId" value="${esc(d.id)}">
                   <button type="submit" class="bad">${T(lang, "Archiválás")}</button></form>`
          }
        </div>
        ${
          // ⛔ A GOMB A SAJÁT TETTÉT MONDJA (jóváhagyott terv ⑨). A régi felirat
          // („…— mérés indul") olyat állított, ami MÁR MEGTÖRTÉNT: a mérés a link
          // létrehozása óta fut, és ezen a linken mérve 119 esemény van. A mondat most a
          // gomb MELLETT mondja el, mit jelent a megjelölés — nem a gomb hazudik helyette.
          p.status === "created" && !p.unsubscribedAt
            ? `<p class="mut small" style="margin:6px 0 0">${T(
                lang,
                "A mérés a link létrehozása óta fut; a megjelölés azt rögzíti, hogy INNENTŐL a forgalom a címzetté.",
              )}</p>`
            : ""
        }
        ${optoutBox(p, d.id, lang)}
      </div>`;
  };

  const earlierBlock = earlier.length
    ? `<details class="con-oldlinks"${earlier.some((p) => !p.archivedAt) ? "" : ""}>
         <summary>${T(lang, "Korábbi linkek ({n}) — nem ezek mennek a leadhez", { n: earlier.length })}</summary>
         ${earlier.map(card).join("")}
       </details>`
    : "";
  // Legitim állapot, és kimondjuk: mindent archiváltak, tehát NINCS mit kiküldeni.
  const noLive =
    prospects.length && !live
      ? `<p class="mut small" style="margin-top:10px">${T(lang, "Most nincs ÉLŐ link ehhez a leadhez — minden korábbit archiváltak. Készíts újat, ha meg akarod keresni.")}</p>`
      : "";

  return `<div class="panel" id="prospects"><h2>${T(lang, "Megkeresés — követett link ({n})", { n: prospects.length })}</h2>
    ${createForm}${live ? card(live) : ""}${noLive}${earlierBlock}
    <details class="mut small" style="margin-top:8px">
      <summary style="cursor:pointer">${T(lang, "Hogyan működik a mérés?")}</summary>
      <p style="margin:6px 0 0">A /p/&lt;token&gt; link minden megnyitása külön
      mérési session (open/scroll/dwell/modul-események). A „Megjelölöm kiküldöttként" gomb
      innen indítja a mérést: ettől a ponttól számít a megnyitás, az érdeklődés és a
      megrendelés — a rendszerből küldött levél magától bejelöli.
      Az oldal alján GDPR-tájékoztató + leiratkozás.</p>
    </details></div>`;
}

/** Hostname only — a full URL would blow the identity band's line width. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Shown under a paid scrape button while SCRAPE_PAID_APIS is off (ADR-0336, Q7). */
function paidScrapeOffNote(lang: string): string {
  return T(lang, "Fizetős lekérés — a fizetős scrape-API-k ki vannak kapcsolva (SCRAPE_PAID_APIS), ezért most nem futtatható.");
}

/**
 * Re-run the enrichment chain for THIS lead (ADR-0029 follow-up).
 *
 * Until now enrichment only ever happened during a scrape, and the CLI backfill
 * only targeted `qualification = no_site` — so a lead that looked wrong for any
 * other reason (a rotted website tag, a corrected city) could not be refreshed
 * at all without a full re-scrape. That is exactly the case an operator hits
 * while looking at a single bad record.
 */
function reenrichForm(d: LeadDetail): string {
  const lang = consoleLang();
  // ADR-0336 (Q7): the chain behind this button is paid (Places, web search, reviews).
  if (!config.scrapePaidApis) {
    return `<div class="con-reenrich">
      <button type="button" class="ghost" disabled>${ic("scrape", 15)} ${T(lang, "Adatok újragyűjtése")}</button>
      <span class="mut small">${paidScrapeOffNote(lang)}</span>
    </div>`;
  }
  return `<form method="post" action="/lead/${esc(d.id)}/reenrich" class="con-reenrich"
        onsubmit="${esc(`var b=this.querySelector('button');b.disabled=true;b.textContent='${jsStr(T(lang, "Újragyűjtés folyamatban…"))}'`)}">
      <button type="submit" class="ghost">${ic("scrape", 15)} ${T(lang, "Adatok újragyűjtése")}</button>
      <span class="mut small">${T(lang, "Honlap-keresés, elérhetőség és kontakt újrafuttatása erre a leadre — a fenti mentett javításokkal. Nem ír felül kurátori adatot.")}</span>
    </form>`;
}

/** Human label + a deep link for one data source, so "Források" names something
 *  the operator can actually OPEN and check rather than a bare adapter string. */
function sourceLink(
  source: string,
  ref: string | undefined,
  lat?: number,
  lon?: number,
): string {
  const label = sourceLabel(source);
  let href: string | undefined;
  if (source === "osm" && ref && /^(node|way|relation)\/\d+$/.test(ref)) {
    href = `https://www.openstreetmap.org/${ref}`;
  } else if (source === "google_places" && ref) {
    href = `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(ref)}`;
  } else if (source === "google_places" && lat != null && lon != null) {
    // Older leads carry no place id — the coordinate still lands on the spot.
    href = `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
  }
  const link = href
    ? `<a href="${esc(href)}" target="_blank" rel="noopener" class="con-src">${esc(label)}${ic("external", 13)}</a>`
    : `<span class="con-src con-src--flat">${esc(label)}</span>`;
  // OSM data is under ODbL 1.0: the attribution goes wherever the data is shown.
  return source === "osm" ? `${link}${osmAttribution()}` : link;
}

/** „© OpenStreetMap contributors" with the link the OSM attribution guideline asks for. */
function osmAttribution(lang = consoleLang()): string {
  return `<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener" class="con-src-lic small">${esc(T(lang, "© OpenStreetMap-közreműködők · ODbL"))}</a>`;
}

/** Everything the scrape actually gathered about this lead — the operator should
 *  not have to open the DB to see why a lead looks the way it does. */
function leadDataPanel(d: LeadDetail): string {
  const lang = consoleLang();
  const raw = (d.raw ?? {}) as {
    phone?: string; email?: string; website?: string; websiteStatus?: string;
    lat?: number; lon?: number; sources?: string[]; contactChannel?: string;
    sourceRefs?: Record<string, string>; country?: string; city?: string;
    photoCount?: number; isLead?: boolean; disqualifiedReason?: string;
    listings?: PortalListing[];
    contacts?: ContactCandidate[];
    material?: { placesPhotos?: number; websiteImages?: number; totalImages?: number; streetView?: boolean };
    assessment?: {
      reachable?: boolean; responsive?: boolean; copyrightYear?: number;
      signals?: string[]; imageCount?: number; emails?: string[]; outdated?: boolean;
    };
  };
  const mat = raw.material ?? {};
  const a = raw.assessment;
  const val = (v: unknown) => (v === undefined || v === null || v === "" ? `<span class="mut">–</span>` : esc(v));
  const yesNo = (b?: boolean) => (b === undefined ? `<span class="mut">–</span>` : b ? "igen" : "nem");

  /** One labelled fact in the multi-column grid (replaces the 130px dl that left
   *  the right half of the card empty). */
  const fact = (label: string, value: string, wide = false) =>
    `<div class="con-fact${wide ? " con-fact--wide" : ""}">
       <span class="con-fact__k">${esc(label)}</span>
       <span class="con-fact__v">${value}</span>
     </div>`;

  const assessment = a
    ? `<h3 class="con-facts__h">${T(lang, "Honlap-állapot")}</h3>
       <div class="con-fact-grid">
         ${fact(T(lang, "Oldal elérhető"), yesNo(a.reachable))}
         ${fact(T(lang, "Mobilbarát"), yesNo(a.responsive))}
         ${fact(T(lang, "Copyright-év"), String(val(a.copyrightYear)))}
         ${fact(T(lang, "Képek az oldalon"), String(val(a.imageCount)))}
         ${fact(T(lang, "Elavultság-jelek"), a.signals?.length ? esc(a.signals.join(", ")) : `<span class="mut">nincs</span>`, true)}
         ${fact(T(lang, "Talált e-mailek"), a.emails?.length ? esc(a.emails.join(", ")) : `<span class="mut">–</span>`, true)}
       </div>`
    : "";

  // ADR-0029: contact/reachability fields are curator-EDITABLE (add missing OR correct
  // existing). Saved onto the lead's raw payload → the next generation uses them. The scraped
  // originals are shown when an edit has been made (audit).
  const rawAny = (d.raw ?? {}) as { scrapedContact?: Record<string, unknown>; curatorEditedAt?: string };
  const edited = rawAny.scrapedContact;
  const orig = (k: string) =>
    edited && edited[k] != null && edited[k] !== ""
      ? `<span class="con-fld__src">${T(lang, "adatgyűjtésből")}: ${esc(edited[k])}</span>`
      : "";
  // ⛔ NO BROWSER AUTOFILL (ADR-0316). These are the PROPERTY's facts, printed on every
  // mock and site — but `name="address|country|phone|email"` is exactly what the
  // address-autofill fills from the OPERATOR's own profile: 7 dev leads carried the
  // operator's billing street + tax number and "MAGYARORSZÁG" this way. `off` on the
  // form covers Firefox/Safari; Chrome ignores `off` for addresses but does not autofill
  // a field whose token it does not recognise, hence the per-field `cit-lead-*`.
  // The server-side rule (leadContactRules.ts) is the real guarantee.
  const fld = (name: string, label: string, value: unknown, type = "text", ph = "", span = 1, cls = "") =>
    `<div class="con-fld${cls ? ` ${cls}` : ""}"${span > 1 ? ` style="grid-column:span ${span}"` : ""}>
       <label class="con-fld__l" for="ed-${name}">${esc(label)}</label>
       <input id="ed-${name}" name="${name}" type="${type}" value="${value ? esc(value) : ""}"
              placeholder="${esc(ph)}" autocomplete="cit-lead-${name}">
       ${orig(name)}
     </div>`;

  // E-MAIL ADDRESSES — one row each (approved plan assets/design-refs/console/lead-multi-email,
  // variant A, owner 2026-10-04). Row 1 is the PRIMARY (`raw.email`): the address shown on the
  // mock/site and the one the „Megkeresés ide” radio names; the rest are `raw.otherEmails`.
  // type=text (not email): a pasted „a; b” must reach the page script to be split into rows,
  // and the server checks every address with the same WHATWG rule the browser used to.
  const emailRow = (value: string, i: number) =>
    `<div class="con-emails__row${i === 0 ? " is-prim" : ""}">
       <div class="con-emails__in">
         <input name="email" type="text" inputmode="email" spellcheck="false" value="${esc(value)}"
                placeholder="${esc(i === 0 ? "pl. info@szallas.hu" : T(lang, "további cím"))}"
                aria-label="E-mail ${i + 1}" autocomplete="cit-lead-email">
       </div>
       <label class="con-emails__prim" title="${T(lang, "Elsődleges cím: ez látszik a mockon és a honlapon — a megkeresés címzettjének ezt írd")}">
         <input type="radio" name="emailPrimary" value="${i}"${i === 0 ? " checked" : ""}>
         <span>${T(lang, "Megkeresés ide")}</span>
       </label>
       <button type="button" class="con-emails__del" aria-label="${T(lang, "Cím törlése")}" title="${T(lang, "Cím törlése")}">${ic("close", 16)}</button>
     </div>`;
  const emailRows = () => {
    const list = leadEmails(raw as { email?: string; otherEmails?: string[] });
    const rows = (list.length ? list : [""]).map(emailRow).join("");
    return `<div class="con-fld con-emails" style="grid-column:1/-1" data-cit-emails
         data-msg-at="${T(lang, "Hiányzik a „@”.")}"
         data-msg-bad="${T(lang, "Nem érvényes e-mail-cím.")}"
         data-msg-dup="${T(lang, "Ugyanaz a postafiók, mint:")}"
         data-msg-skip="${T(lang, "Kihagyva, mert ugyanaz a postafiók már a listán van:")}">
       <span class="con-fld__l">${T(lang, "E-mail-címek")}</span>
       <div class="con-emails__list">${rows}</div>
       <template>${emailRow("", 1)}</template>
       <button type="button" class="con-emails__add">+ ${T(lang, "További e-mail")}</button>
       <span class="con-emails__note" role="status"></span>
       <span class="con-emails__hint">${T(lang, "Több címet egyszerre is beilleszthetsz („;”, „,” vagy szóköz választja el) — sorokra bomlik. A kijelölt cím az elsődleges (ez látszik a mockon és a honlapon); a többi a lead adata, a rendszer nem küld rá levelet.")}</span>
       <label class="con-fld__l" for="ed-emailSource">${T(lang, "Az új cím forrása")}</label>
       <input id="ed-emailSource" name="emailSource" type="url" inputmode="url" spellcheck="false" value=""
              placeholder="https://…" autocomplete="cit-lead-emailSource">
       <span class="con-emails__hint">${T(lang, "Új elsődleges címet csak forrással mentünk: az oldal címe (URL), ahol a címet láttad — a gép ezt olvassa el igazolásként.")}</span>
       ${orig("email")}
     </div>`;
  };

  // The website field carries an open-in-new-tab affordance: judging "is this
  // really their site?" means LOOKING at it, and retyping the URL is friction
  // that makes the operator skip the check.
  // Always present, and it opens WHAT IS IN THE FIELD — not only what was saved
  // earlier. An operator who just pasted a URL wants to check it before saving,
  // and the button vanishing whenever the lead has no stored site read as a bug.
  const openSite = `<button type="button" class="con-open" onclick="citOpenSite(this)"
        title="${T(lang, "Beírt honlap megnyitása új lapon")}" aria-label="${T(lang, "Beírt honlap megnyitása új lapon")}">${ic("external", 16)}</button>`;

  const sources = raw.sources?.length
    ? raw.sources
        .map((s) => sourceLink(s, raw.sourceRefs?.[s], raw.lat, raw.lon))
        .join(" ")
    : `<span class="mut">–</span>`;

  return `<div class="panel">
      <h2>${T(lang, "Begyűjtött adatok — szerkeszthető")}${rawAny.curatorEditedAt ? ` <span class="pill">${T(lang, "szerkesztve")}</span>` : ""}</h2>
      <p class="small mut" style="margin:4px 0 14px">Pótolható a hiányzó ÉS javítható a meglévő; a mentett érték a következő mock-generáláskor érvényesül. Üres mező = törlés.
        A <b>${T(lang, "város")}</b> ${T(lang, "egyben a honlap-ellenőrzés horgonya — javítsd, ha rossz, és az újragyűjtés pontosabban talál.")}</p>
      <form method="post" action="/lead/${esc(d.id)}/data" autocomplete="off" data-cit-lead-edit
            onsubmit="${esc(`var b=this.querySelector('button[type=submit]');b.disabled=true;b.textContent='${jsStr(T(lang, "Mentés…"))}'`)}">
        <div class="con-edit-grid">
          ${fld("name", T(lang, "Név"), d.name)}
          ${fld("phone", "Telefon", raw.phone, "text", "+36 …")}
          ${fld("country", T(lang, "Ország"), raw.country, "text", "HU")}
          ${fld("city", T(lang, "Város"), raw.city, "text", T(lang, "pl. Balatonberény"))}
          ${fld("address", T(lang, "Cím"), d.address ?? (raw as { address?: string }).address, "text", T(lang, "irsz., utca, házszám"), 1, "con-fld--addr")}
          ${emailRows()}
          <div class="con-edit-site" style="grid-column:1/-1">
            ${fld("website", "Honlap", raw.website, "url", "https://…")}
            ${openSite}
          </div>
          <div class="con-fld" style="grid-column:1/-1">
            <label class="con-fld__l" for="ed-ownerIntro">${T(lang, "Tulaj-bemutatkozás")}</label>
            <textarea id="ed-ownerIntro" name="ownerIntro" rows="4" maxlength="2000"
              placeholder="${esc(T(lang, "A tulaj saját, nyilvános bemutatkozó szövege — pl. a Facebook-oldal Névjegyéből kimásolva. A generátor forrásolt leírásként használja: a benne megnevezett szolgáltatások (dézsa, szauna…) a főcímbe kerülhetnek."))}"
              style="width:100%;padding:8px 10px;font-family:inherit;font-size:13px">${esc((raw as { ownerIntro?: string }).ownerIntro ?? "")}</textarea>
          </div>
        </div>
        <div class="row" style="margin-top:12px">
          <button type="submit">${T(lang, "Adatok mentése")}</button>
        </div>
      </form>

      <h3 class="con-facts__h">${T(lang, "Minősítés és forrás")}</h3>
      <div class="con-fact-grid">
        ${fact(
          T(lang, "Honlap-státusz"),
          raw.websiteStatus
            ? esc(
                raw.websiteStatus === "has_own"
                  ? T(lang, "saját honlap")
                  : raw.websiteStatus === "portal_only"
                    ? T(lang, "csak portál-jelenlét")
                    : raw.websiteStatus === "none"
                      ? T(lang, "nincs honlap")
                      : raw.websiteStatus,
              )
            : `<span class="mut">–</span>`,
        )}
        ${fact(
          "Kontakt-csatorna",
          raw.contactChannel
            ? esc(
                raw.contactChannel === "email"
                  ? T(lang, "e-mail")
                  : raw.contactChannel === "sms"
                    ? "SMS"
                    : raw.contactChannel === "voice"
                      ? T(lang, "telefon")
                      : raw.contactChannel === "none"
                        ? T(lang, "nincs")
                        : raw.contactChannel,
              )
            : `<span class="mut">–</span>`,
        )}
        ${fact(
          T(lang, "Koordináta"),
          raw.lat != null && raw.lon != null
            ? `<a href="https://www.google.com/maps?q=${raw.lat},${raw.lon}" target="_blank" rel="noopener">${raw.lat.toFixed(5)}, ${raw.lon.toFixed(5)}</a>`
            : `<span class="mut">–</span>`,
        )}
        ${fact(T(lang, "Források"), sources)}
        ${fact("Anyag", imageBreakdown(d, mat, lang), true)}
      </div>
      ${assessment}
      ${reenrichForm(d)}
    </div>`;
}

/**
 * WHERE THE DATA CAME FROM — the contact ledger + the portal pages that describe
 * this lead. Its own panel (and its own tab) because it answers a DIFFERENT
 * question than the editable data card: not "what do we hold", but "where did it
 * come from and what did the filter throw away". Both blocks stay empty-safe.
 */
function leadContactsPanel(d: LeadDetail): string {
  const lang = consoleLang();
  const raw = (d.raw ?? {}) as {
    email?: string;
    otherEmails?: string[];
    phone?: string;
    contacts?: ContactCandidate[];
    listings?: PortalListing[];
  };
  const ledger = contactLedgerBlock(raw.contacts, raw.email, raw.phone, raw.otherEmails);
  const listings = listingsBlock(raw.listings);
  return `<div class="panel">
      <h2>${T(lang, "Elérhetőségek és források")}</h2>
      ${
        ledger || listings
          ? `${ledger}${listings}`
          : `<p class="mut">Ehhez a leadhez még nincs rögzített elérhetőség-jelölt vagy portál-találat.
             Futtasd az <b>${T(lang, "Adatok újragyűjtése")}</b> ${T(lang, "gombot az Adatok fülön.")}</p>`
      }
    </div>`;
}

/**
 * CONTACT LEDGER — every address/number ever seen, with source and verdict.
 *
 * Shows the DROPS too, with the reason. The accept/reject rules are judgement
 * calls (corroboration, office-address and template filters, the shared-number
 * guard) and they have been wrong in both directions; hiding what they discard
 * leaves the operator unable to tell "nothing exists" from "we threw the right
 * one away". It is also the raw material for ranking rules later — which are to
 * be set from outreach RESULTS, not guessed now.
 */
function contactLedgerBlock(
  contacts: readonly ContactCandidate[] | undefined,
  primaryEmail?: string,
  primaryPhone?: string,
  otherEmails?: readonly string[],
): string {
  const lang = consoleLang();
  if (!contacts?.length) return "";
  // The lead's own list (ADR-0321): same MAILBOX counts (case, +tag), not the same string.
  const isListed = (c: ContactCandidate): boolean =>
    c.kind === "email" && (otherEmails ?? []).some((o) => recipientKey(o) === recipientKey(c.value));
  const order = (c: ContactCandidate): number =>
    (c.value === primaryEmail || c.value === primaryPhone ? 0 : isListed(c) ? 1 : c.accepted ? 2 : 3);
  const rows = [...contacts]
    .sort((a, b) => order(a) - order(b) || a.kind.localeCompare(b.kind))
    .map((c) => {
      const isPrimary = c.value === primaryEmail || c.value === primaryPhone;
      const mark = isPrimary
        ? `<span class="pill con-ledger__use" title="${T(lang, "Ezt használjuk megkereséskor")}">${T(lang, "használt")}</span>`
        : isListed(c)
          ? `<span class="pill con-ledger__use" title="${T(lang, "A lead további e-mail-címe — nem kap megkeresést")}">${T(lang, "további")}</span>`
          : c.accepted
          ? `<span class="pill con-ledger__ok" title="${T(lang, "Átment a minőség-ellenőrzésen, tartalék")}">rendben</span>`
          : `<span class="pill con-ledger__no" title="${esc(c.rejectedReason ?? "elvetve")}">elvetve</span>`;
      const href =
        c.kind === "email" ? `mailto:${encodeURIComponent(c.value)}` : `tel:${c.value.replace(/\s/g, "")}`;
      const src = c.sourceUrl
        ? `<a href="${esc(c.sourceUrl)}" target="_blank" rel="noopener">${esc(sourceLabel(c.source))}${ic("external", 11)}</a>`
        : esc(sourceLabel(c.source));
      return `<tr class="${c.accepted ? "" : "con-ledger__row--out"}">
        <td>${c.kind === "email" ? "e-mail" : "telefon"}</td>
        <td><a href="${esc(href)}">${esc(c.value)}</a></td>
        <td class="small">${src}</td>
        <td>${mark}</td>
        <td class="small mut">${esc(c.rejectedReason ?? "")}</td>
      </tr>`;
    })
    .join("");
  const dropped = contacts.filter((c) => !c.accepted).length;
  return `<h3 class="con-facts__h">${T(lang, "Talált elérhetőségek — forrás szerint ({n})", { n: contacts.length })}</h3>
    <p class="small mut" style="margin:0 0 8px">Minden megtalált adat itt marad, az elvetettek is —
      így látod, mit dobott el a szűrő és miért${dropped ? `; most ${dropped} ilyen van` : ""}.
      A rangsorolás szabályait a valós kiküldés-eredményekből állítjuk majd fel.</p>
    <div class="tblwrap"><table class="con-ledger">
      <thead><tr><th>${T(lang, "Típus")}</th><th>${T(lang, "Érték")}</th><th>${T(lang, "Forrás")}</th><th>${T(lang, "Állapot")}</th><th>${T(lang, "Megjegyzés")}</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`;
}

/**
 * DIGITAL FOOTPRINT — the portal/catalogue pages that describe this business.
 *
 * Three jobs at once: the curator confirms at a glance that we found the RIGHT
 * business (open the page, compare), these pages are the richest free source of
 * facts and contact details, and the sales case is written on them — the owner
 * is scattered across other people's pages instead of owning their presence.
 *
 * Deliberately NOT presented as "websites": the lead does not control these,
 * which is exactly why it stays a target (§F).
 */
function listingsBlock(listings?: readonly PortalListing[]): string {
  const lang = consoleLang();
  if (!listings?.length) return "";
  const rows = listings
    .map((l) => {
      let host = l.url;
      try {
        host = new URL(l.url).hostname.replace(/^www\./, "");
      } catch {
        /* keep the raw string — still openable */
      }
      const badge = l.verified
        ? `<span class="pill con-listing__ok" title="${T(lang, "Ezt az oldalt beolvastuk és a lead adatai stimmeltek")}">${T(lang, "ellenőrizve")}</span>`
        : "";
      return `<li class="con-listing">
        <a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(host)}${ic("external", 12)}</a>
        <span class="con-listing__t mut small">${esc(l.title)}</span>${badge}
      </li>`;
    })
    .join("");
  return `<h3 class="con-facts__h">${T(lang, "Hol találtuk meg — portál-jelenlét ({n})", { n: listings.length })}</h3>
    <p class="small mut" style="margin:0 0 8px">Mások oldalain szerepel, nem a sajátján — ezek a lapok
      egyben a legjobb ingyenes adatforrások, és pontosan ezt az érvet adják a megkereséshez.</p>
    <ul class="con-listings">${rows}</ul>`;
}

/**
 * Why the Places half of the strip is missing, in words — keyed by the machine code the
 * route returns. ⛔ These replace a sentence that made a claim about the LEAD ("nem
 * találtunk fotót") when the failure was OURS: on 2026-09-09 our SearchText day-quota was
 * spent (HTTP 429) while the list beside it still showed "10 kép", and the operator was
 * left to conclude the record was broken. An outage must name itself.
 */
function placesOutageText(lang: string): {
  cause: Record<string, string>;
  none: string;
  partial: string;
} {
  return {
    // The CAUSE alone — the two frames below decide what it means for this strip.
    cause: {
      quota: T(lang, "a napi kvótánk kimerült"),
      auth: T(lang, "elutasította a kulcsunkat (kulcs vagy számlázás)"),
      network: T(lang, "nem válaszolt (hálózati hiba)"),
      upstream: T(lang, "hibát adott"),
      // The curator's button on a machine without a Places key: nothing could be asked.
      nokey: T(lang, "nincs beállítva ezen a gépen (hiányzó API-kulcs)"),
    },
    /** Nothing at all came back. */
    none: T(
      lang,
      "A Google Places {cause} — a fotók emiatt nem tölthetők be. Ez a mi korlátunk, nem a lead hibája.",
    ),
    /**
     * Portal photos DID arrive. ⛔ The single-sentence version claimed "a fotók nem
     * tölthetők be" under a visible strip of 14 of them — true about Places, false about
     * the screen. A partial outage has to say which half is missing.
     */
    partial: T(
      lang,
      "A Google Places {cause} — csak a portál-adatlap fotói látszanak, a Places-képek hiányoznak.",
    ),
  };
}

/** Ugyanazok a feliratok a kliensnek — egy szótár, két oldal (nem két igazság). */
function heroSubjectLabels(lang: string): Record<string, string> {
  const keys = ["exterior","view","interior","pool_garden","dining","bathroom","toilet",
    "detail","parking","sign_map","people_doc","ad_banner","other"];
  return Object.fromEntries(keys.map((k) => [k, heroSubjectLabel(k, lang)]));
}

/** Tárgy-kategória → operátor-felirat. A kód angolul tárol, a konzol magyarul beszél. */
function heroSubjectLabel(subject: string, lang: string): string {
  switch (subject) {
    case "exterior": return T(lang, "épület kívülről");
    case "view": return T(lang, "kilátás");
    case "interior": return T(lang, "belső tér");
    case "pool_garden": return T(lang, "kert / terasz");
    case "dining": return T(lang, "étkező");
    case "bathroom": return T(lang, "fürdőszoba");
    case "toilet": return T(lang, "WC");
    case "detail": return T(lang, "részlet");
    case "parking": return T(lang, "parkoló");
    case "sign_map": return T(lang, "tábla / térkép");
    case "people_doc": return T(lang, "portré / dokumentum");
    case "ad_banner": return T(lang, "reklámbanner");
    default: return T(lang, "egyéb");
  }
}

/**
 * The lead's photos in TWO SOURCE LANES (approved plan "B", 2026-10-02:
 * assets/design-refs/console/places-kurator/): the portal listing on one side, Google
 * Places on the other, so the curator compares the two sources directly.
 * ⛔ Opening (or reloading) this panel never pays for Places (ADR-0293): the GET reads the
 * answer on file. Places is bought only by the curator's paid button here — or once,
 * automatically, by the generation for a lead without any portal photo.
 */
function leadPhotosPanel(
  leadId: string,
  latestArtifactId?: string,
  currentHeroUrl?: string,
  mockPhotoCount: number | null = null,
  /** Medium-band listings the photo reader holds for a curator (profilesAwaitingApproval). */
  held: readonly { readonly url: string; readonly host: string; readonly score: number; readonly reasons: readonly string[] }[] = [],
): string {
  const lang = consoleLang();
  // ⚠️ A rács az ÉLŐ fotólistát kéri le, a mock viszont egy PILLANATKÉP: a kettő sorrendje
  // eltérhet (időközben új pontszám született, más Places-URL jött vissza). Ezért a
  // nyitóképet nem a "0. elem" jelöli, hanem a mock TÉNYLEGES nyitóképe — különben a
  // Fotók fül mást állítana, mint a mock-panel. Egy igazság, két felület.
  const heroKey = (currentHeroUrl ?? "").split("?")[0]!.toLowerCase();
  const outage = placesOutageText(lang);
  // Every word the Places lane can say, worded here (i18n) and handed to the client.
  const S = {
    portalLane: T(lang, "Portál-adatlap"),
    placesLane: T(lang, "Google Places"),
    noPortal: T(lang, "Ehhez a leadhez nincs portál-fotó."),
    fee: T(lang, "fizetős"),
    // ADR-0336 (Q7): with the paid APIs off the button renders disabled, with this note.
    paidOff: config.scrapePaidApis ? "" : paidScrapeOffNote(lang),
    ask: T(lang, "Places-fotók lekérése"),
    reask: T(lang, "Places-fotók újrakérése"),
    retry: T(lang, "Újrapróbálom"),
    chipIdle: T(lang, "Places: nincs lekérve"),
    chipBusy: T(lang, "Places: lekérés…"),
    chipStored: T(lang, "Places: lekérve · tárolva"),
    chipAuto: T(lang, "Places: auto-lekérve · tárolva"),
    chipEmpty: T(lang, "Places: nincs fotó · tárolva"),
    chipStale: T(lang, "Places: elavult"),
    chipNoCoords: T(lang, "Places: nincs hely-adat"),
    chipDown: T(lang, "Places nem elérhető"),
    chipLost: T(lang, "Places: frissítsd a lapot"),
    lostHead: T(lang, "A kérés nem ért vissza"),
    idleHead: T(lang, "Google Places-fotók — még nincs lekérve"),
    idleWhy: T(lang, "Ha a portál-képek gyengék, kérhetsz Google Places-fotót ehhez a leadhez."),
    idleWhyNoPortal: T(
      lang,
      "Ennek a leadnek nincs portál-fotója, ezért a generálás egyszer automatikusan lekéri a Google Places-fotókat — vagy most is lekérheted.",
    ),
    idleCost: T(
      lang,
      "Fizetős Google-lekérés (1 hely-lekérdezés + legfeljebb 6 fotó), leadenként egyszer: az eredményt tároljuk, újra nem fizetünk érte.",
    ),
    busyHead: T(lang, "Places-fotók lekérése folyamatban…"),
    busyBody: T(lang, "Ez az egyetlen fizetős lekérés erre a leadre. Ne frissítsd a lapot — a képek ide érkeznek."),
    doneManual: T(lang, "Google Places-fotók lekérve ({when}) — {n} fotó."),
    doneAuto: T(
      lang,
      "Ennek a leadnek nincs portál-fotója, ezért a rendszer egyszer, automatikusan lekérte a Google Places-fotókat ({when}) — {n} fotó.",
    ),
    stored: T(
      lang,
      "Tárolva, újra nem fizetünk érte; újra csak akkor kérjük le, ha a lead neve vagy helye megváltozik, vagy a tárolt képek elérhetetlenné válnak.",
    ),
    emptyHead: T(lang, "A Google nem talált fotót ehhez a leadhez"),
    emptyBody: T(lang, "A lekérés lefutott ({when}); az üres eredményt is tároljuk, így nem fizetünk érte újra."),
    lowHead: T(lang, "A Google talált egy helyet, de nem biztos, hogy ez a szállás"),
    lowBody: T(lang, "A képeit ezért nem használjuk. A lekérés lefutott ({when}), az eredményt tároljuk, újra nem fizetünk érte."),
    mockPortal: T(lang, "A mock a portál-képekkel készül."),
    mockNone: T(lang, "A mock kép nélkül készül — a kiküldés előtt a kép-kapu megállít."),
    staleHead: T(lang, "A tárolt Places-eredmény elavult"),
    staleIdentity: T(lang, "Egy korábbi névre vagy helyre szól — a lead adatai azóta megváltoztak."),
    staleDead: T(lang, "A tárolt Places-képek közül legalább egy elérhetetlenné vált."),
    staleCost: T(lang, "Az újrakérés fizetős; az új eredményt ugyanígy tároljuk."),
    noCoords: T(lang, "Ehhez a leadhez nincs helykoordináta, ezért a Google Places nem kérdezhető."),
    downHead: T(lang, "Places nem elérhető"),
    ours: T(lang, "Ez a mi korlátunk, nem a lead hibája."),
    notPaid: T(lang, "Ezért a lekérésért nem fizettünk, és semmi nem tárolódott."),
    autoRetry: T(lang, "A következő generálás magától újrapróbálja; most kézzel is megteheted."),
    lost: T(
      lang,
      "Frissítsd a lapot: ha a lekérés közben lefutott, az eredmény már tárolva van, és nem fizetünk érte újra.",
    ),
    moreN: T(lang, "még {n} kép lent — görgess a rácsban"),
    more: T(lang, "görgess a rácsban a többi képért"),
    loadFailed: T(lang, "A fotók betöltése nem sikerült."),
    // The tab sentence (approved plan ③: "what is ON the open tab") — counted from the
    // grid actually drawn, not from the scrape's raw tally (see the ls-photos tab).
    sayShown: T(lang, "{n} kép ezen a fülön — {p} a portál-adatlapról, {q} a Google Places-ből."),
    sayInMock: T(lang, "Ebből {m} van a legutóbbi mockban."),
    sayNone: T(lang, "Ezen a fülön nincs kép erről a szállásról."),
  };
  const mockN = mockPhotoCount;
  const pinIc = ic("pin", 15);
  const downIc = ic("chevron-down", 14);
  return `<div class="panel lp-panel">
      <h2>${T(lang, "Fotók")}</h2>
      <div id="leadPhotos" class="lp-lanes"></div>
      <p id="photoMsg" class="mut small" style="margin:10px 0 0">${T(lang, "Fotók betöltése…")}</p>
      <div id="hpWarnB"></div>
      <form method="post" action="/lead/${esc(leadId)}/hero" id="hpFormB" style="display:none">
        <input type="hidden" name="url" value="">
        <input type="hidden" name="artifactId" value="${esc(latestArtifactId ?? "")}">
      </form>
      ${config.scrapePaidApis ? `<form method="post" action="/lead/${esc(leadId)}/rescrape-photos" class="con-reenrich"
        style="margin-top:12px"
        onsubmit="${esc(`var b=this.querySelector('button');b.disabled=true;b.textContent='${jsStr(T(lang, "Fotók újra-scrapelése folyamatban…"))}'`)}">
        <button type="submit" class="ghost">${ic("scrape", 15)} ${T(lang, "Portál-fotók újragyűjtése")}</button>
        <p class="mut small" style="margin:6px 0 0">${T(lang, "Újra beolvassa a portál-adatlap fotóit; a már kiküldött mockot nem írja felül.")}</p>
      </form>` : `<div class="con-reenrich" style="margin-top:12px">
        <button type="button" class="ghost" disabled>${ic("scrape", 15)} ${T(lang, "Portál-fotók újragyűjtése")}</button>
        <p class="mut small" style="margin:6px 0 0">${paidScrapeOffNote(lang)}</p>
      </div>`}
      <form method="post" action="/lead/${esc(leadId)}/photo-links" class="con-reenrich"
        style="margin-top:12px"
        onsubmit="${esc(`var b=this.querySelector('button');b.disabled=true;b.textContent='${jsStr(T(lang, "Fotók behúzása folyamatban…"))}'`)}">
        <textarea name="links" rows="2" required
          placeholder="${esc(T(lang, "https://… (soronként egy link)"))}"
          aria-label="${esc(T(lang, "Fotók linkről"))}" style="flex:1 1 100%;min-width:0"></textarea>
        <button type="submit" class="ghost">${ic("link", 15)} ${T(lang, "Fotók behúzása linkről")}</button>
        <p class="mut small" style="margin:6px 0 0">${T(lang, "Portál-adatlap vagy a szállás saját honlapja — csak a megadott oldalakat olvassuk, keresés és díj nélkül. A képek a leadhez kötődnek, a fotószám frissül.")}</p>
      </form>
      ${held
        .map(
          (h) => `<form method="post" action="/lead/${esc(leadId)}/portal-approve" class="con-reenrich" data-portal-approve
        style="margin-top:12px"
        onsubmit="${esc(`var b=this.querySelector('button');b.disabled=true;b.textContent='${jsStr(T(lang, "Jóváhagyás folyamatban…"))}'`)}">
        <input type="hidden" name="url" value="${esc(h.url)}">
        <p style="margin:0 0 6px;flex:1 1 100%">${T(lang, "Közepes egyezés — kurátori jóváhagyásra vár:")} <a href="${esc(h.url)}" target="_blank" rel="noopener">${esc(h.host)}</a> (${esc(h.score.toFixed(2).replace(".", ","))})</p>
        <button type="submit" class="ghost">${ic("check", 15)} ${T(lang, "Jóváhagyom az egyezést")}</button>
        <p class="mut small" style="margin:6px 0 0">${esc(h.reasons.join(" · "))} — ${T(lang, "Ha az adatlap ennek a szállásnak a sajátja, a jóváhagyás után újraolvassuk, és a fotói a leadhez kerülnek.")}</p>
      </form>`,
        )
        .join("")}
      <script>
      (function () {
        var LEAD = '${esc(leadId)}';
        var S = ${jsonForScript(S)};
        var PIN = ${jsonForScript(pinIc)};
        var DOWN = ${jsonForScript(downIc)};
        // An OUTAGE is not a finding about the lead — say which one happened, and
        // whether it took the WHOLE strip or only the Places half of it.
        var OUTAGE = ${jsonForScript(outage)};
        var SUBJ = ${jsonForScript(heroSubjectLabels(lang))};
        var NEVER = ['toilet','bathroom','parking','sign_map','people_doc','ad_banner'];
        var HERO_KEY = ${jsonForScript(heroKey)};
        var MOCK_N = ${jsonForScript(mockN)};
        // The source is part of what the operator judges (a portal listing image is
        // the owner's own marketing shot; a Places one is usually a guest snapshot),
        // so the rights class rides along into the caption.
        var srcLabel = { portal: 'portál-adatlap', website: 'saját honlap', places: 'Google Places', streetview: 'Street View', owner: 'tulaj', guest: 'vendég', generated: 'generált' };
        var box = document.getElementById('leadPhotos');
        var msg = document.getElementById('photoMsg');
        var last = null;
        var keyOf = function (u) { return String(u).split('?')[0].toLowerCase(); };
        function fill(t, v) { return t.replace(/\\{(\\w+)\\}/g, function (_, k) { return v[k] == null ? '' : v[k]; }); }
        function when(iso) {
          var d = new Date(iso); if (isNaN(d)) return '';
          var p = function (n) { return (n < 10 ? '0' : '') + n; };
          return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
        }
        function cell(p, k) {
          var isHero = HERO_KEY ? keyOf(p.url) === HERO_KEY : k === 0;
          var sc = (p.score === null || p.score === undefined) ? null : p.score;
          return '<figure class="hp-cell" style="margin:0">'
            + '<a href="' + p.url + '" onclick="event.preventDefault();citLb.open(window.citLeadPhotos,' + k + ')"'
            + ' title="${T(lang, "' + (srcLabel[p.provenance] || 'ismeretlen forrás') + ' — nagyban megnézem, nyilakkal léphetsz")}">'
            + '<img src="' + (p.proxy || p.url) + '" loading="lazy" alt=""'
            + (isHero ? ' style="outline:2px solid var(--citui-cyan-500);outline-offset:-2px"' : '') + '></a>'
            + (sc === null ? '' : '<span class="hp-sc' + (sc < 55 ? ' low' : '') + '">' + sc + '</span>')
            + '<figcaption class="hp-meta">' + (sc === null
                ? '${jsStr(T(lang, "erről a képről nincs ítéletünk"))}'
                : (SUBJ[p.subject] || p.subject) + ' — ' + (p.reason || ''))
            + '</figcaption>'
            + '<button class="hp-pick" data-url="' + encodeURIComponent(p.url) + '"'
            + ' data-subject="' + (p.subject || '') + '" data-score="' + (sc === null ? '' : sc) + '"'
            + ' data-reason="' + String(p.reason || '').replace(/"/g, '&quot;') + '"'
            + (isHero ? ' disabled' : '') + '>'
            + (isHero ? '${jsStr(T(lang, "ez a nyitókép"))}' : '${jsStr(T(lang, "Legyen ez a nyitókép"))}')
            + '</button></figure>';
        }
        function grid(items) {
          return '<div class="lead-photos">' + items.map(function (it) { return cell(it.p, it.k); }).join('') + '</div>';
        }
        function paidBtn(label) {
          if (S.paidOff) return '<button type="button" class="lp-paid" disabled>' + PIN + ' ' + label
            + ' <span class="lp-fee">' + S.fee + '</span></button>'
            + '<p class="mut small" style="margin:6px 0 0">' + S.paidOff + '</p>';
          return '<button type="button" class="lp-paid" data-places-ask>' + PIN + ' ' + label
            + ' <span class="lp-fee">' + S.fee + '</span></button>';
        }
        // The Places lane: one state, one box (the approved plan's state list).
        function placesLane(d, nPortal, nPlaces) {
          var pl = d.places || { state: 'no_coords' };
          var at = pl.fetchedAt ? when(pl.fetchedAt) : '';
          if (d.busy) return { chip: '<span class="lp-chip busy"><span class="lp-spin"></span>' + S.chipBusy + '</span>',
            body: '<div class="lp-box busy"><p class="lp-head"><span class="lp-spin"></span>' + S.busyHead + '</p><p>' + S.busyBody + '</p></div>' };
          // OUR request broke (connection, reload): Google may have answered and the answer
          // may be on file already — so this is not called a Places outage, and the only
          // honest next step is a reload (the GET is free and shows what is stored).
          if (d.unavailable === 'lost') return { chip: '<span class="lp-chip warn">' + S.chipLost + '</span>',
            body: '<div class="lp-box warn"><p class="lp-head">' + PIN + S.lostHead + '</p><p>' + S.lost + '</p></div>' };
          if (d.unavailable && d.unavailable !== 'upstream-load') {
            var cause = OUTAGE.cause[d.unavailable] || OUTAGE.cause.upstream;
            var frame = nPortal ? OUTAGE.partial : OUTAGE.none;
            var text = frame.replace('{cause}', cause) + (nPortal ? ' ' + S.ours : '') + ' ' + S.notPaid + (nPortal ? '' : ' ' + S.autoRetry);
            return { chip: '<span class="lp-chip warn">' + S.chipDown + '</span>',
              body: '<div class="lp-box warn"><p class="lp-head">' + PIN + S.downHead + '</p><p>' + text + '</p>'
                + '<div class="lp-row">' + paidBtn(S.retry) + '</div></div>' };
          }
          if (pl.state === 'stored' || pl.state === 'fetched') {
            if (nPlaces) {
              var auto = pl.askedBy === 'auto';
              return { chip: '<span class="lp-chip ok">' + (auto ? S.chipAuto : S.chipStored) + '</span>',
                body: '<p class="lp-quiet">' + fill(auto ? S.doneAuto : S.doneManual, { when: at, n: nPlaces }) + ' <b>' + S.stored + '</b></p>' };
            }
            var low = d.band === 'low';
            return { chip: '<span class="lp-chip">' + S.chipEmpty + '</span>',
              body: '<div class="lp-box dash"><p class="lp-head">' + PIN + (low ? S.lowHead : S.emptyHead) + '</p><p>'
                + fill(low ? S.lowBody : S.emptyBody, { when: at }) + ' ' + (nPortal ? S.mockPortal : S.mockNone) + '</p></div>' };
          }
          if (pl.state === 'stale') {
            return { chip: '<span class="lp-chip warn">' + S.chipStale + '</span>',
              body: '<div class="lp-box dash"><p class="lp-head">' + PIN + S.staleHead + '</p><p>'
                + (pl.staleReason === 'identity' ? S.staleIdentity : S.staleDead) + ' ' + S.staleCost + '</p>'
                + '<div class="lp-row">' + paidBtn(S.reask) + '</div></div>' };
          }
          if (pl.state === 'no_coords') {
            return { chip: '<span class="lp-chip">' + S.chipNoCoords + '</span>',
              body: '<p class="lp-quiet">' + S.noCoords + '</p>' };
          }
          return { chip: '<span class="lp-chip">' + S.chipIdle + '</span>',
            body: '<div class="lp-box dash"><p class="lp-head">' + PIN + S.idleHead + '</p><p>'
              + (nPortal ? S.idleWhy : S.idleWhyNoPortal) + ' <b>' + S.idleCost + '</b></p>'
              + '<div class="lp-row">' + paidBtn(S.ask) + '</div></div>' };
        }
        function render(d) {
          last = d;
          var photos = d.photos || [];
          // The photos are a SET the operator compares (is this really their
          // place? is there a usable hero shot?) — so they open as a gallery,
          // not as separate tabs that lose the set.
          // A nagyítás is a proxyn át tölt: ha a forrás halott, a lightbox is a
          // MAGYARÁZATOT mutatja, nem egy üres fekete dobozt (FK-003b ①).
          window.citLeadPhotos = photos.map(function (p, k) {
            return { src: p.proxy || p.url, cap: 'Fotó ' + (k + 1) + ' · ' + (srcLabel[p.provenance] || p.provenance || 'ismeretlen forrás') };
          });
          var portal = [], places = [];
          photos.forEach(function (p, k) { (p.provenance === 'places' ? places : portal).push({ p: p, k: k }); });
          var lane = placesLane(d, portal.length, places.length);
          box.innerHTML = '<section class="lp-lane"><h3>' + S.portalLane + ' · ' + portal.length + '</h3>'
            + (portal.length ? grid(portal) : '<p class="mut small" style="margin:0">' + S.noPortal + '</p>') + '</section>'
            + '<section class="lp-lane"><h3>' + S.placesLane + ' · ' + places.length + ' ' + lane.chip + '</h3>'
            + (places.length ? grid(places) : '') + lane.body + '</section>';
          // Nyitókép-választó (jóváhagyott terv "B" változata, 0060): kizárt tárgyú vagy
          // gyenge képnél megerősítést kérünk — de nem tiltunk. Az ember dönt.
          box.querySelectorAll('.hp-pick').forEach(function (b) {
            if (b.disabled) return;
            b.addEventListener('click', function () {
              var sc = parseInt(b.dataset.score, 10);
              var risky = NEVER.indexOf(b.dataset.subject) >= 0 || (isFinite(sc) && sc < 55);
              if (risky && !confirmBox(b)) return;
              submitHero(decodeURIComponent(b.dataset.url));
            });
          });
          box.querySelectorAll('[data-places-ask]').forEach(function (b) { b.addEventListener('click', askPlaces); });
          scrollCues();
          if (!photos.length && d.unavailable === 'upstream-load') { msg.textContent = S.loadFailed; return; }
          var nPortal = portal.length;
          tabSay(photos.length
            ? fill(S.sayShown, { n: photos.length, p: nPortal, q: places.length })
              + (MOCK_N === null ? '' : ' ' + fill(S.sayInMock, { m: MOCK_N }))
            : S.sayNone);
          msg.textContent = photos.length
            ? photos.length + ' fotó'
              + (nPortal ? ' (' + nPortal + ' portál-adatlapról)' : '')
              + (d.rating ? ' · Google-értékelés: ' + d.rating + '★' + (d.ratingCount ? ' (' + d.ratingCount + ')' : '') : '')
              + (d.band ? ' · match: ' + d.band : '')
            : '${jsStr(T(lang, "Ehhez a leadhez nem találtunk fotót."))}';
        }
        // The tab strip's sentence for this tab: rewritten from the drawn grid, in the
        // say-store (tab switches read it from there) and on screen if this tab is open.
        function tabSay(text) {
          var src = document.querySelector('[data-say-for="ls-photos"]');
          if (!src) return;
          src.textContent = text;
          var pane = document.getElementById('ls-photos');
          var say = document.querySelector('[data-cit-tabsay]');
          if (say && pane && pane.classList.contains('on')) say.textContent = text;
        }
        // The strip scrolls INSIDE the panel (max 420 px): without a cue the cut row
        // reads as a rendering bug (owner's mock review, 2026-10-02) — so fade the edge
        // and say how many photos are below.
        function scrollCues() {
          box.querySelectorAll('.lead-photos').forEach(function (g) {
            var hint = document.createElement('p'); hint.className = 'lp-more';
            g.parentNode.insertBefore(hint, g.nextSibling);
            function upd() {
              var gr = g.getBoundingClientRect(), below = 0;
              g.querySelectorAll('.hp-cell').forEach(function (c) { if (c.getBoundingClientRect().top >= gr.bottom - 40) below++; });
              var more = g.scrollHeight - g.scrollTop - g.clientHeight > 4;
              g.classList.toggle('more', more);
              hint.hidden = !more;
              hint.innerHTML = DOWN + ' ' + (below ? fill(S.moreN, { n: below }) : S.more);
            }
            g.addEventListener('scroll', upd); upd();
          });
        }
        // The curator's PAID request. The same JSON comes back as from the free GET, so
        // the panel redraws in place; a failure of OUR request is not called a Google one.
        function askPlaces() {
          var d = last || { photos: [] };
          render(Object.assign({}, d, { busy: true, unavailable: null }));
          fetch('/lead/' + LEAD + '/places-photos', { method: 'POST' })
            .then(function (r) { return r.json(); })
            .then(function (nd) { render(nd.photos && nd.photos.length || nd.places ? nd : Object.assign({}, d, { unavailable: nd.unavailable || 'upstream' })); })
            .catch(function () { render(Object.assign({}, d, { busy: false, unavailable: 'lost' })); });
        }
        function confirmBox(b) {
          var box2 = document.getElementById('hpWarnB');
          box2.innerHTML = '<div class="hp-warnbox"><b>${jsStr(T(lang, "Biztos ez legyen a lap teteje?"))}</b><br>'
            + (SUBJ[b.dataset.subject] || b.dataset.subject) + ' · ' + (b.dataset.score || '?') + '/100 — ' + b.dataset.reason
            + '<div class="hp-warnrow"><button type="button" class="btn" id="hpYesB">${jsStr(T(lang, "Igen, ez legyen"))}</button>'
            + '<button type="button" class="ghost" id="hpNoB">${jsStr(T(lang, "Mégsem"))}</button></div></div>';
          document.getElementById('hpYesB').onclick = function () {
            box2.innerHTML = ''; submitHero(decodeURIComponent(b.dataset.url));
          };
          document.getElementById('hpNoB').onclick = function () { box2.innerHTML = ''; };
          return false;
        }
        // A mentés nem publikálás: a szerver a választás után ÚJRARENDERELI a mockot,
        // és amíg fut, ezt a felület kimondja.
        function submitHero(url) {
          document.getElementById('hpWarnB').innerHTML =
            '<p class="small mut">${jsStr(T(lang, "Újrarenderelem a mockot az új nyitóképpel…"))}</p>';
          var f = document.getElementById('hpFormB');
          f.querySelector('input[name=url]').value = url;
          f.submit();
        }
        fetch('/lead/' + LEAD + '/photos')
          .then(function (r) { return r.json(); })
          .then(function (d) {
            // The GET never asks Places, so an "unavailable" from it means the LOAD
            // itself broke (the route's catch) — not a Google outage.
            if (d.unavailable && !d.places) d.unavailable = 'upstream-load';
            render(d);
          })
          .catch(function () { msg.textContent = S.loadFailed; });
      })();
      </script>
    </div>`;
}

/** Operator ruling: rule the lead out (or undo it). Lead page only. */
function disqualifyPanel(d: LeadDetail): string {
  const lang = consoleLang();
  const raw = (d.raw ?? {}) as { disqualifiedReason?: string };
  if (d.lifecycle === "disqualified") {
    return `<div class="panel">
        <h2>${T(lang, "Diszkvalifikálva")}</h2>
        <p class="mut">${T(lang, "Ez a lead ki van zárva a megkeresésből")}${raw.disqualifiedReason ? ` — <b>${esc(raw.disqualifiedReason)}</b>` : ""}.</p>
        <form method="post" action="/lead/${esc(d.id)}/requalify">
          <button type="submit">${T(lang, "Visszaállítás")}</button>
        </form>
      </div>`;
  }
  const reasons = [
    T(lang, "nem célcsoport"), T(lang, "bezárt / nem működik"), T(lang, "lánc vagy nagyvállalat"),
    T(lang, "hibás adat / nem valós hely"), T(lang, "duplikátum"), T(lang, "kérte, hogy ne keressük"),
  ];
  return `<div class="panel">
      <h2>${T(lang, "Diszkvalifikálás")}</h2>
      <p class="mut small" style="margin-top:0">A lead kikerül a megkeresésből, de megmarad —
        egy újabb scrape sem hozza vissza a munkába.</p>
      <form method="post" action="/lead/${esc(d.id)}/disqualify" class="row" style="gap:8px;flex-wrap:wrap">
        <select name="reason">${reasons.map((r) => `<option value="${esc(r)}">${esc(r)}</option>`).join("")}</select>
        <button class="bad" type="submit">${T(lang, "Diszkvalifikálás")}</button>
      </form>
    </div>`;
}

/** Template picker as a CARD GRID (ADR-0027: the CURATOR picks the art direction — not the
 *  AI). MULTI-SELECT (checkbox): the curator can pick SEVERAL looks at once and each gets its
 *  own generated mock. Each card = a selectable look with its preview thumbnail + short name.
 *  Cards come from the engine registry (single source). The full label stays as the tooltip. */
/**
 * A KIJELÖLT KINÉZET ELŐNÉZETE — ENNEK a leadnek az adatával (FK-003b ④).
 *
 * ⛔ MÉRT HIBA (2026-09-11): a panel egy statikus sablon-képet mutatott „A kijelölt
 * kinézet mintája (VALÓS ADATTAL)" felirattal, a képen viszont egy MÁSIK szállás mockja
 * állt („Csend és kilátás a hegy tetején"). A felirat önmagára igaz volt (valós adat —
 * csak nem ezé a leadé), és pont ettől olvasódott a saját lead előnézeteként.
 *
 * Ha van eltárolt pillanatkép (recipe + siteData), a keretben a lead SAJÁT lapja fut át
 * a kijelölt sablonon — AI nélkül, a `/lead/:id/tpl-preview` route-on. Ha nincs, marad a
 * minta-kép, de a felirat KIMONDJA, hogy idegen szállás mintája.
 */
function tplPreview(d: LeadDetail, lang: string, walk: WalkReadiness | null = null): string {
  const hasSnapshot = d.artifacts.some((a) => {
    const i = a.inputs as { recipe?: unknown; siteData?: unknown };
    return Boolean(i?.recipe && i?.siteData);
  });
  if (!hasSnapshot) {
    return `<figure id="tpl-prev">
        <img id="tpl-prev-img" src="/assets/ui/tpl-fullbleed-prev.jpg" alt="${T(lang, "Sablon-előnézet")}" onclick="citTplZoom()">
        <figcaption class="small mut" style="margin-top:4px">${T(
          lang,
          "MÁSIK szállás mintája ezen a kinézeten — ehhez a leadhez még nincs generált adat. Az első mock után itt a saját lapja lesz.",
        )}</figcaption>
      </figure>`;
  }
  return `<figure id="tpl-prev" class="tpl-prev--live">
      <iframe id="tpl-prev-frame" title="${T(lang, "A kijelölt kinézet ennek a leadnek az adatával")}"
        loading="lazy" src="/lead/${esc(d.id)}/tpl-preview?tpl=fullbleed"></iframe>
      <figcaption class="small mut" style="margin-top:4px">${T(
        lang,
        "{name} SAJÁT adata a kijelölt kinézeten — a szöveg a legutóbbi mockból való, nem újragenerált.",
        { name: esc(d.name) },
      )}</figcaption>
      ${walkPreviewWarn(walk, lang)}
    </figure>`;
}

/**
 * A SÉTA-JELZÉS (K2 / S-1, jóváhagyott terv „A”: `assets/design-refs/console/walk-readiness/`).
 *
 * A „Séta a kapun át” kevés fotó-tárgynál séta nélkül készül (ADR-0304 — tulajdonosi döntés,
 * nem változik). A hiba a NÉMASÁG volt: a kurátor egy egyhasábos lapot kapott ezen a néven,
 * és erről semmi nem szólt. Négy helyen szól, ugyanabból a `walkReadiness`-ből, amiből a
 * sablon rajzol — és a hiányzó tárgyakat a lap SAJÁT lépés-címeivel nevezi meg.
 * `null` = nincs pillanatkép (nincs fotó) → előre nem tudható.
 */
const WALK_TPL = "walk-through";
export interface WalkPageView {
  readonly lead: WalkReadiness | null;
  readonly byArtifact: ReadonlyMap<string, WalkReadiness | null>;
}
const walkState = (r: WalkReadiness | null) => r?.state ?? "unknown";

export function walkPickerTag(r: WalkReadiness | null, lang = "hu"): string {
  const st = walkState(r);
  if (st === "ok") return "";
  const label =
    st === "short"
      ? `${T(lang, "Séta: nem áll össze")} (${r!.have.length}/${r!.need})`
      : T(lang, "Séta: előre nem tudható");
  return `<span class="tpl-card__walk" data-k="${st}">${ic("alert", 13)}${esc(label)}</span>`;
}

export function walkPickerNote(r: WalkReadiness | null, lang = "hu"): string {
  const st = walkState(r);
  if (st === "ok") return "";
  const body =
    st === "short"
      ? `<div class="tpl-walk-note__h">${ic("alert", 14)}${T(lang, "Ennél a leadnél a séta nem áll össze")}</div>
         ${T(lang, "A „Séta a kapun át” lépései különböző tárgyú fotók, és legalább {need} kell. A nyitó-kollázs képei után {n} tárgy marad:", { need: r!.need, n: r!.have.length })}
         <ul class="tpl-walk-note__steps">${WALK_SUBJECTS.map((s) => {
           const c = r!.have.includes(s) ? "have" : r!.collageOnly.includes(s) ? "coll" : "";
           return `<li${c ? ` class="${c}"` : ""}>${esc(walkSubjectLabel(lang, s))}</li>`;
         }).join("")}</ul>
         <div class="tpl-walk-note__legend">${T(lang, "zöld = van rá fotó · áthúzott = csak a nyitó-kollázsban van (a séta nem ismétli) · halvány = nincs rá fotó")}</div>
         ${T(lang, "Ha mégis ezt választod, séta nélküli, egyhasábos lapot kapsz ezen a néven.")}`
      : `<div class="tpl-walk-note__h">${ic("alert", 14)}${T(lang, "Előre nem tudható, összeáll-e a séta")}</div>
         ${T(lang, "A fotók tárgyát a rendszer még nem mérte meg — ezt a generálás méri. Ha 3-nál kevesebb különböző tárgy jön ki, a séta elmarad, és a kész mock kártyája ezt kimondja.")}`;
  return `<div class="tpl-walk-note" id="tpl-walk-note" data-k="${st}" hidden>${body}</div>`;
}

export function walkPreviewWarn(r: WalkReadiness | null, lang = "hu"): string {
  if (walkState(r) !== "short") return "";
  return `<div class="tpl-walk-prev" id="tpl-walk-prev" hidden>${ic("alert", 13)}<span>${T(
    lang,
    "Ez az előnézet ennél a leadnél séta nélkül áll össze ({n} fotó-tárgy, {need} kell) — a görgetés lent nem sétál.",
    { n: r!.have.length, need: r!.need },
  )}</span></div>`;
}

export function walkCardFact(r: WalkReadiness | null, lang = "hu"): string {
  const st = walkState(r);
  const dd =
    st === "ok"
      ? `<span class="con-mk__gate" data-verdict="pass">${esc(T(lang, "{n} lépés", { n: r!.steps }))}</span><span class="con-mk__u">${esc(
          r!.have.slice(0, r!.steps).map((s) => walkSubjectLabel(lang, s)).join(" · "),
        )}</span>`
      : `<span class="con-mk__gate" data-verdict="flag" title="${esc(T(lang, "A séta nem állt össze — séta nélküli lap készült"))}">${T(lang, "elmaradt")}</span><span class="con-mk__u">${esc(
          st === "short"
            ? T(lang, "{n} fotó-tárgy, {need} kell", { n: r!.have.length, need: r!.need })
            : T(lang, "0 fotó-tárgy (nincs ítélet), {need} kell", { need: WALK_MIN_STEPS }),
        )}</span>`;
  return `<div><dt>${T(lang, "Séta")}</dt><dd>${dd}</dd></div>`;
}

function templateCards(selected = "", walk: WalkReadiness | null = null): string {
  // ⛔ NOTHING is pre-checked. These are checkboxes (one mock per ticked template);
  // a pre-checked default silently added a second, unwanted mock to every run and
  // made the picker look broken ("kiválasztom X-et, ugyanazt gyártja le").
  const lang = consoleLang();
  return Object.values(TEMPLATES)
    // The owner's list only (isPickableTemplate, ADR-0423) — retired AND not-listed stay out.
    .filter((t) => isPickableTemplate(t.id))
    .map((t) => {
      // Short name = the label's first segment before an em-dash/colon (the registry label is
      // "Név — hosszú leírás (referencia N)"); fall back to the id.
      const short = (t.label.split(/[—:(]/)[0] ?? t.id).trim() || t.id;
      const on = t.id === selected;
      // The WHOLE card toggles (thumbnail included) — the primary act here is CHOOSING.
      // Zooming is the secondary act, so it gets its own button; a <button> inside a
      // <label> does not activate the label (interactive content), so the two never clash.
      return `<label class="tpl-card${on ? " on" : ""}" title="${esc(t.label)}">
        <input type="checkbox" name="template" value="${esc(t.id)}"${on ? " checked" : ""} onchange="citTplPick(this)">
        <img src="/assets/ui/tpl-${esc(t.id)}.jpg" alt="${esc(short)}" loading="lazy">
        <button type="button" class="tpl-card__zoom" title="${T(lang, "Nagyban megnézem — nyilakkal léphetsz a többire")}"
                aria-label="${esc(short)} ${T(lang, "— nagyban megnézem")}"
                onclick="event.preventDefault();event.stopPropagation();citTplGallery('${esc(t.id)}')">${ic("zoom", 15)}</button>
        <span class="tpl-card__name">${esc(short)}</span>
        ${t.id === WALK_TPL ? walkPickerTag(walk, lang) : ""}
      </label>`;
    })
    .join("");
}

/** Post/Redirect/Get outcome banner (re-enrich result). */
export interface LeadFlash {
  readonly message: string;
  readonly ok: boolean;
}

/**
 * A MOCK-GENERÁLÁS ÁLLAPOTA, ahogy a lead-lap teteje látja (FK-003b ②, jóváhagyott
 * „A" változat: `assets/design-refs/console/gen-running/`).
 *
 * Három állapot, mert a háttérmunka HÁROM dolgot tartozik: hogy ELINDULT (`running`),
 * hogy MENNYI IDEJE fut (`startedAt` — eltelt idő nélkül nem lehet tudni, most indult-e
 * vagy beragadt), és hogy MIÉRT bukott (`outcome`).
 */
export interface GenerateState {
  readonly running: boolean;
  /** ADR-0513: the job is in the worker's queue, not started yet (the band says „sorban vár”). */
  readonly queued?: boolean;
  /** epoch ms; `running` mellett kötelező, különben nincs mit visszaszámolni */
  readonly startedAt?: number | null;
  /** A MOTOR által jelentett, most futó szakasz (FK-003b L03) — valós jel, nem animáció. */
  readonly stage?: GenStageKey | null;
  /** Elkészült / összes sablon. Több sablonnál EZ a becsületes haladás-jel. */
  readonly done?: number;
  readonly total?: number;
  /** Kurátori szöveggel fut — a „copy” szakasz felirata ezt mondja ki, nem „szöveg generálása”. */
  readonly curated?: boolean;
  readonly outcome?: {
    ok: boolean;
    message: string;
    /** Meddig tartott — a lezáró sor kimondja (FK-003b L06). */
    durationMs?: number;
    /** Hova vezet az eredmény (pontosan egy elkészült mock esetén). */
    artifactId?: string | null;
  } | null;
}

/** Szakasz-kulcs → a kurátornak mutatott felirat (a KULCS utazik, a szöveg itt születik). */
function stageLabel(stage: GenStageKey, lang: string, curated = false): string {
  const L: Record<GenStageKey, string> = {
    load: T(lang, "adatok betöltése"),
    photos: T(lang, "fotók gyűjtése és szűrése"),
    // Curator copy: no writer call in this stage, only the guards judge the given text.
    copy: curated ? T(lang, "kurátori szöveg ellenőrzése — AI nem ír") : T(lang, "szöveg generálása"),
    render: T(lang, "oldal renderelése"),
  };
  return L[stage];
}

/** m:ss — az eltelt és a teljes futásidő egységes alakja. */
function mmss(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * A mock „receptjének" mezői EMBERI néven — jóváhagyott terv ⑧
 * (`assets/design-refs/console/lead-page/`).
 *
 * ⛔ Ismeretlen kulcsot NEM találunk ki: olvashatóvá tesszük (alsó vonás → szóköz), tehát
 * egy ÚJ mező csúnyán, de IGAZUL jelenik meg — nem tűnik el, és nem kap hamis magyar nevet
 * (ADR-0141 ① mintája, ugyanaz a szabály, mint a lista állapot-regiszterében).
 */
function mockInputLabel(key: string, lang = "hu"): string {
  switch (key) {
    case "template": return T(lang, "Sablon");
    case "skin": return T(lang, "Arculat");
    case "archetype": return T(lang, "Elrendezés");
    case "photos": return T(lang, "Képek a lapon");
    case "heroSubject": return T(lang, "Nyitókép témája");
    case "heroScore": return T(lang, "Nyitókép pontszáma");
    case "heroReason": return T(lang, "Nyitókép indoklása");
    case "factVerdict": return T(lang, "Tényhűség-kapu");
    case "marketVerdict": return T(lang, "Piac-kapu");
    case "designVerdict": return T(lang, "Dizájn-kapu");
    case "heroVerdict": return T(lang, "Nyitókép-kapu");
    // ⭐ A kurátor a küldés-felugróban találkozik ezzel a kapuval („Demó-keretezés"),
    // ezért az artifact-adatlapon is NEVE van — eddig csak a mockVerdictGate ismerte,
    // és a felugró egy olyan kapu nevét hozta, amit az operátor sehol nem látott.
    // ⛔ A szöveg BÁJTRA a mockVerdictGate.VERDICT_LABEL-é (verdict-gate-check köti).
    case "demoFraming": return T(lang, "Demó-keretezés");
    case "engine": return T(lang, "Motor");
    case "region": return T(lang, "Gyűjtési terület");
    case "recipeSource": return T(lang, "Recept forrása");
    case "marketAmenityTotal": return T(lang, "Ismert tételek száma");
    case "factCandidates": return T(lang, "Vizsgált tény-jelöltek");
    case "guestReviewCount": return T(lang, "Felhasznált vendég-vélemény");
    case "marketReason": return T(lang, "Piac-kapu indoklása");
    // ADR-0292. ⛔ A kapu neve BÁJTRA a mockVerdictGate.VERDICT_LABEL-é (verdict-gate-check köti).
    case "guestCriticVerdict": return T(lang, "Vendég-kritikus");
    case "guestCriticReason": return T(lang, "Vendég-kritikus indoklása");
    case "guestCriticRounds": return T(lang, "Vendég-kritikus körei");
    // ADR-0329. ⛔ A kapu neve BÁJTRA a mockVerdictGate.VERDICT_LABEL-é (verdict-gate-check köti).
    case "reviewVerdict": return T(lang, "Vera-ellenőrzés");
    // ORSZÁG-RÉTEG 3/6. ⛔ A kapu neve BÁJTRA a mockVerdictGate.VERDICT_LABEL-é (verdict-gate-check köti).
    case "langVerdict": return T(lang, "Nyelvi teljesség");
    default: return key.replace(/_/g, " ");
  }
}

/**
 * A négy kapu RÖVID neve a mock-kártya jelvény-sorára (mock-cards kontraktus ④).
 *
 * ⛔ Nem új szótár egy meglévő helyett: a jelvények fölött a `Kapuk` felirat áll, tehát a
 * `Tényhűség-kapu` alak ott „kapuk / tényhűség-kapu"-t mondana — és a teljes nevekkel a
 * négy jelvény KÉT sorba tört, szemben a tulaj által jóváhagyott képpel (a jóváhagyott
 * vázlat a kontraktus, a rendszer szokása nem írhatja felül). A TELJES név nem vész el:
 * a jelvény `title`-je a `mockInputLabel` nevét és a verdikt szavát viseli.
 */
function gateShortLabel(key: string, lang = "hu"): string {
  switch (key) {
    case "factVerdict": return T(lang, "Tényhűség");
    case "marketVerdict": return T(lang, "Piac");
    case "designVerdict": return T(lang, "Dizájn");
    case "heroVerdict": return T(lang, "Nyitókép");
    default: return mockInputLabel(key, lang);
  }
}

/**
 * VERA ÍTÉLETE a kurátori mockon (ADR-0329; jóváhagyott terv: assets/design-refs/console/
 * vera-review/, B változat). Ítélet nélkül a rögzítő ALAPBÓL a kártyán áll; rögzítés után egy
 * sor marad (ítélet · ki · mikor · jelentés · megjegyzés) és az „új ítélet”, ami kinyitja.
 * ⛔ A szerver ugyanazt ellenőrzi (`reviewFormErrors`); a szkript csak kényelem — JS nélkül a
 * POST ugyanígy elutasít, és a hibát a visszairányított lap mondja ki.
 */
function mockReviewBlock(
  artifactId: string,
  state: "pending" | "pass" | "flag",
  review: ReturnType<typeof reviewOf>,
  lang: string,
): string {
  const fid = `vr-${artifactId}`;
  const who =
    state !== "pending" && review
      ? `<p class="con-vr__who">${state === "pass" ? "PASS" : "FLAG"} · ${esc(review.by)} · ${esc(
          review.at.slice(0, 16).replace("T", " "),
        )} · ${esc(review.ref)}${review.note ? ` — ${esc(review.note)}` : ""} · <button type="button" class="con-vr__redo" data-vr-open="${esc(
          fid,
        )}">${T(lang, "új ítélet")}</button></p>`
      : "";
  const msgs = {
    verdict: T(lang, "Válaszd ki az ítéletet."),
    ref: T(lang, "Add meg a jelentés helyét — az ítélet a jelentésedre hivatkozik."),
    refLong: T(lang, "Legfeljebb {n} karakter.", { n: String(REVIEW_REF_MAX) }),
    note: T(lang, "FLAG-nél írd le egy mondatban, mi blokkol (legalább {n} karakter).", { n: String(REVIEW_FLAG_NOTE_MIN) }),
  };
  return `<div class="con-vr">
    <form class="con-vr__box" id="${esc(fid)}" method="post" action="/artifact/${esc(artifactId)}/review"${
      state === "pending" ? "" : " hidden"
    } novalidate>
      <h4>${T(lang, "Vera ítélete erre a szövegre")}</h4>
      <div class="con-vr__seg" role="radiogroup" aria-label="${T(lang, "Ítélet")}">
        <label><input type="radio" name="verdict" value="pass"> PASS</label><label><input type="radio" name="verdict" value="flag"> FLAG</label>
      </div>
      <p class="con-vr__err" data-vr-err="verdict" hidden></p>
      <label class="con-vr__lbl" for="${esc(fid)}-ref">${T(lang, "Jelentés (fájl a jelentéseid között)")}</label>
      <input type="text" id="${esc(fid)}-ref" name="ref" maxlength="${REVIEW_REF_MAX}" placeholder="jelentesek/2026-10-05-02dbb6c2.md">
      <p class="con-vr__err" data-vr-err="ref" hidden></p>
      <label class="con-vr__lbl" for="${esc(fid)}-note">${T(lang, "Megjegyzés")}<span class="con-vr__opt"> ${T(
        lang,
        "(nem kötelező)",
      )}</span><span class="con-vr__req"> — <b>${T(lang, "FLAG-nél kötelező: mi blokkol?")}</b></span></label>
      <textarea id="${esc(fid)}-note" name="note" maxlength="500"></textarea>
      <p class="con-vr__err" data-vr-err="note" hidden></p>
      <button class="ok" type="submit">${T(lang, "Ítélet rögzítése")}</button>
    </form>
    ${who}
    <script>(function(){var f=document.getElementById(${jsonForScript(fid)});if(!f)return;var m=${jsonForScript(msgs)};
      var o=document.querySelector('[data-vr-open="'+f.id+'"]');if(o)o.addEventListener('click',function(){f.hidden=false;o.parentNode.hidden=true;});
      f.addEventListener('submit',function(ev){var v=(f.querySelector('input[name=verdict]:checked')||{}).value||'',r=f.ref.value.trim(),n=f.note.value.trim(),e={};
        if(v!=='pass'&&v!=='flag')e.verdict=m.verdict;if(!r)e.ref=m.ref;else if(r.length>${REVIEW_REF_MAX})e.ref=m.refLong;if(v==='flag'&&n.length<${REVIEW_FLAG_NOTE_MIN})e.note=m.note;
        f.querySelectorAll('[data-vr-err]').forEach(function(p){var t=e[p.getAttribute('data-vr-err')];p.textContent=t||'';p.hidden=!t;});
        if(Object.keys(e).length)ev.preventDefault();});})();</script>
  </div>`;
}

/**
 * ADR-0405 — the automatic outreach go list on the approved mock's card. The dispatcher puts
 * the lead in the queue with ONE click after Poe's pick and Vera's PASS; the prod timer sends
 * it through the send-all gates (weekday 9–16, daily cap). A row the timer held shows why.
 */
function mockDispatchBlock(
  artifactId: string,
  review: "pending" | "pass" | "flag" | null,
  dispatch: { artifactId: string; status: string; note: string | null; queuedBy: string } | null,
  contacted: boolean,
  lang: string,
): string {
  if (dispatch) {
    if (dispatch.artifactId !== artifactId) return "";
    const label: Record<string, string> = {
      queued: T(lang, "Kiküldési sorban — a hétköznap 9–16 közötti automata küldi"),
      sending: T(lang, "Kiküldés folyamatban"),
      sent: T(lang, "Az automata kiküldte"),
      held: T(lang, "Az automata visszatartotta — ember dönt"),
      skipped: T(lang, "Az automata kihagyta"),
      cancelled: T(lang, "Visszavonva a kiküldési sorból"),
    };
    const again =
      dispatch.status === "held" || dispatch.status === "cancelled" || dispatch.status === "skipped"
        ? `<form method="post" action="/artifact/${esc(artifactId)}/dispatch"><input type="hidden" name="op" value="requeue"><button class="ok" type="submit">${T(lang, "Újra sorba")}</button></form>`
        : dispatch.status === "queued"
          ? `<form method="post" action="/artifact/${esc(artifactId)}/dispatch"><input type="hidden" name="op" value="cancel"><button class="bad" type="submit">${T(lang, "Kivétel a sorból")}</button></form>`
          : "";
    return `<div class="con-vr"><p class="con-vr__who">${esc(label[dispatch.status] ?? dispatch.status)} · ${esc(dispatch.queuedBy)}${
      dispatch.note ? ` — ${esc(dispatch.note)}` : ""
    }</p>${again}</div>`;
  }
  if (contacted || review !== "pass") return "";
  return `<div class="con-vr"><form method="post" action="/artifact/${esc(artifactId)}/dispatch"><input type="hidden" name="op" value="add"><button class="ok" type="submit">${T(
    lang,
    "Kiküldési sorba (automata)",
  )}</button></form></div>`;
}

/** A kapu-verdiktek értéke is szöveg, nem `pass`/`flag` enum. */
function mockInputValue(key: string, v: unknown, lang = "hu"): string {
  if (key.endsWith("Verdict")) {
    if (v === "pass") return T(lang, "átment");
    if (v === "flag") return T(lang, "megjelölve");
    if (v === "fail") return T(lang, "elbukott");
    if (v === "pending") return T(lang, "hiányzik");
  }
  if (key === "template" && typeof v === "string") {
    return (TEMPLATES[v]?.label.split(/[—:(]/)[0] ?? v).trim() || v;
  }
  // ⛔ Raw enum leaked: the named meta row said „Nyitókép témája: pool_garden" — the
  // label was translated, its VALUE was not. Same dictionary as the photo panel and
  // the compare table (one word per meaning, not two truths on one screen).
  if (key === "heroSubject" && typeof v === "string") {
    return heroSubjectLabel(v, lang);
  }
  return String(v);
}

/**
 * MIÉRT nincs pillanatkép — EGY szótár, két felület.
 *
 * ⛔ Ez a mondat-készlet korábban a megkeresés-vázlat lapjába volt beágyazva. A
 * mock-kártya (mock-cards kontraktus ③) ugyanezeket az okokat mutatja, és ha a
 * második helyen újraírtam volna, két igazság állna két képernyőn ugyanarról a
 * hibáról (`feedback_one_rule_two_copies`). Egy szabály, egy példány.
 */
export function heroShotFailReason(fail: HeroShotState & { kind: "failed" }, lang: string): string {
  const f = fail.fail;
  if (f.code === "no-artifact") {
    return T(lang, "ehhez a megkereséshez nincs látványterv, amiből kép készülhetne");
  }
  if (f.code === "no-mock-file") {
    return T(lang, "a látványterv fájlja nincs meg a lemezen ({file}) — újragenerálás kell", {
      file: esc(f.detail),
    });
  }
  if (f.code === "broken-images") {
    return T(lang, "a látványterv NYITÓKÉPE nem töltődik be, a kép üresen menne ki ({urls})", {
      urls: esc(f.detail),
    });
  }
  return T(lang, "a kép előállítása hibára futott ({error})", { error: esc(f.detail) });
}

/**
 * A MOCK NYITÓOLDALÁNAK PILLANATKÉPE a kurátor-kártyán (mock-cards kontraktus ③).
 *
 * Ugyanaz a kép, ami a megkeresésbe megy (`heroShot.ts` gyorstára) — tehát a kurátor
 * azt látja, amit a lead fog, nem egy másik renderelést.
 *
 * ⛔ A doboz NÉGY állapota mind KIMONDJA magát, és `<img>` CSAK `ready` esetén születik.
 * Egy feltétel nélkül kitett `<img>` a hiányzó képet néma törött-kép ikonná változtatja,
 * a kurátor pedig vakon dönt — ezt az Elek FK-004 H1 már egyszer megmérte az
 * MMS-előnézeten. ⛔ És a doboz MA SEM indít renderelést — de már nem azért, mert drága
 * (ADR-0203: mérve 5,6 s az első, 2,0–2,3 s a többi), hanem mert a render indítása a
 * LAP dolga, egy helyen (`server.ts`, a lead-lap állapot-gyűjtése), nem húsz kártyáé.
 * A `POST /artifact/:id/shot` a kézi kiút marad a bukott rendereknek.
 */
function mockShotBox(
  artifactId: string,
  state: HeroShotState,
  status: string,
  lang: string,
  links: string,
): string {
  const badge = `<span class="pill ${esc(status)} con-mk__badge">${esc(mockStatusLabel(status, lang))}</span>`;
  if (state.kind === "ready") {
    return `<div class="con-mk__shot" data-mk-shot="${esc(artifactId)}" data-shot-state="ready">
      ${badge}
      <img src="/artifact/${esc(artifactId)}/shot.jpg" alt="${T(lang, "A mock nyitóképernyője")}" loading="lazy">
      ${links}</div>`;
  }
  if (state.kind === "running") {
    return `<div class="con-mk__shot is-empty" data-mk-shot="${esc(artifactId)}" data-shot-state="running">
      ${badge}
      <span class="con-mk__why">${T(lang, "Pillanatkép készül…")}</span>
      ${links}</div>`;
  }
  // Se kép, se futás: a kártya megmondja, MIÉRT, és felkínálja a kimondott kérést.
  const ask = `<form method="post" action="/artifact/${esc(artifactId)}/shot">
      <button class="con-mk__ask" type="submit">${
        state.kind === "failed" ? T(lang, "Újra") : T(lang, "Kép kérése")
      }</button></form>`;
  // ⛔⛔ A RÉGI MONDAT MÉRVE HAMIS VOLT (ADR-0203): „a kép legyártása ~40 másodperc,
  // ezért külön kérésre indul" — a valóság 5,6 s az első renderre és 2,0–2,3 s a
  // többire (a forrásfotók lemez-cache-ből jönnek). A 40 másodperc a BUKÓ eset két
  // kísérletének ideje volt, és ebből lett a felületen egy INDOK, ami miatt a kurátor
  // 19 kártyán 19-szer kattintott. A kép ma magától indul; ez a doboz csak akkor
  // látszik, ha valamiért mégsem indult el — és akkor ez a gomb a kiút.
  const why =
    state.kind === "failed"
      ? `<b>${T(lang, "Nincs pillanatkép")}</b> ${heroShotFailReason(state, lang)}`
      : `<b>${T(lang, "Még nem készült pillanatkép")}</b> ${T(
          lang,
          "magától elindul, amikor megnyitod a lapot — ha mégsem, itt kérheted",
        )}`;
  return `<div class="con-mk__shot is-empty" data-mk-shot="${esc(artifactId)}" data-shot-state="${
    state.kind === "failed" ? "failed" : "none"
  }">
    ${badge}
    <span class="con-mk__why">${why}${ask}</span>
    ${links}</div>`;
}

/** A kurátori döntés szava magyarul (eddig a nyers `approve`/`reject` enum állt a lapon). */
function decisionLabel(decision: string, lang = "hu"): string {
  if (decision === "approve") return T(lang, "Jóváhagyva");
  if (decision === "reject") return T(lang, "Elutasítva");
  return decision.replace(/_/g, " ");
}

/**
 * A döntés-jegyzet olvashatóan — jóváhagyott terv ⑧.
 *
 * ⛔ A fölérendelés eddig `superseded_by:<uuid>` alakban állt a kurátor szeme előtt. Egy
 * uuid nem mond semmit; a felülíró mockot a saját AZONOSÍTHATÓ jegyeivel nevezzük meg
 * (mikor készült, milyen sablonnal) — ha megtaláljuk. Ha nem, a nyers jegyzet marad,
 * mert egy kitalált mondat rosszabb lenne, mint egy csúnya igaz.
 */
function decisionNote(note: string, artifacts: readonly ArtifactView[], lang = "hu"): string {
  // ⚠️ NEM uuid-alakra kötve: az azonosító formája a tároló dolga, nem a feliraté. Az
  // őr fixture-je rövid idővel dolgozik, és egy uuid-hez kötött minta ott NEM illeszkedett
  // — vagyis a nyers `superseded_by:…` jegyzet átment volna a lapra. A minta most az
  // ELŐTAGRA köt, az azonosítót pedig kikeresi.
  const m = /^superseded_by:(\S+)$/i.exec(note.trim());
  if (!m) return note;
  const by = artifacts.find((x) => x.id === m[1]);
  if (!by) return T(lang, "Felülírta egy újabb jóváhagyott mock.");
  const tpl = typeof by.inputs.template === "string" ? by.inputs.template : "";
  const tplName = tpl ? (TEMPLATES[tpl]?.label.split(/[—:(]/)[0] ?? tpl).trim() : "";
  // ⛔ ITT „a(z)” ÁLLT, és a `hu-machine-form-check` fogta meg (ADR-0101 ①): a zárójeles
  // névelő félkész sablonszövegnek olvasódik, és a ragozást a FELHASZNÁLÓRA bízza. A szabály
  // a `hu.ts` EGY példányából jön — beégetni („a”) azért nem szabad, mert a `{when}` alakja
  // a formázó dolga: ha az egyszer „este 6-i”-t ad, a névelő magától vált „az”-ra.
  const when = exactOf(by.generatedAt);
  const art = huArticleLower(when);
  return tplName
    ? T(lang, "Felülírta: {art} {when}-i {tpl} mock.", { art, when, tpl: tplName })
    : T(lang, "Felülírta: {art} {when}-i mock.", { art, when });
}

/**
 * KÉPANYAG — EGY SZÁM, LEVEZETVE (jóváhagyott terv ⑤,
 * `assets/design-refs/console/lead-page/`).
 *
 * ⛔ MÉRT HIBA (Elek FK-003b, ELEK-TESZT lead): HÁROM különböző képszám szólt ugyanarról a
 * leadről, három helyen — **12** (Adatok fül összege), **11** (a portál-bontás), **10** (ami
 * a mockba ment). Ráadásul a bontás nem adta ki az összeget: `0 + 11 + 0 = 11`, mert a
 * Street View „igen”-ként szerepelt, de darabként beleszámított.
 *
 * Most: egy mondat mondja meg, mennyit gyűjtöttünk és mennyi ment a mockba, a bontás pedig
 * KINYITVA áll — és ⛔ ha a részek NEM adják ki az összeget, azt a lap KIMONDJA, nem
 * elsimítja. Egy néma eltérés pont az a hiba, amit ez a pont lezár.
 */
function imageBreakdown(
  d: LeadDetail,
  mat: { totalImages?: number; placesPhotos?: number; websiteImages?: number; streetView?: boolean },
  lang: string,
): string {
  // ⛔ MÉRT HIBA (2026-10-04, The Boys apartman): a tárolt portál-szám 118 volt — ugyanaz
  // az 59 kép két host alatt (hotels-in-hungary.net + lake-balaton.com, egy portál-hálózat),
  // és a lap „129 kép”-et írt. A portál-darabot a tárolt profilokból, a KÖZÖS azonosság-
  // szabállyal számoljuk (scraper/portalPhotos.ts), és az összeget a duplikátum-többlettel
  // korrigáljuk — így a régi gyűjtésű leadek is jó számot mutatnak újragyűjtés nélkül.
  const storedPortal = (mat as { portalPhotos?: number }).portalPhotos ?? 0;
  const profiles = ((d.raw ?? {}) as Pick<QualifiedLead, "portalProfiles">).portalProfiles;
  const portal = Array.isArray(profiles) ? portalPhotoCount({ portalProfiles: profiles }) : storedPortal;
  const places = mat.placesPhotos ?? 0;
  const web = mat.websiteImages ?? 0;
  const sv = mat.streetView ? 1 : 0;
  const total =
    mat.totalImages != null ? mat.totalImages - Math.max(0, storedPortal - portal) : places + portal + web + sv;
  const parts = places + portal + web + sv;
  const latest = d.artifacts[0];
  const inMock = typeof latest?.inputs?.photos === "number" ? latest.inputs.photos : null;

  const head =
    inMock != null
      ? `<b>${T(lang, "{n} kép", { n: String(total) })}</b> — ${T(lang, "ebből {m} ment a legutóbbi mockba.", { m: String(inMock) })}`
      : `<b>${T(lang, "{n} kép", { n: String(total) })}</b> — ${T(lang, "még nincs mock, ami felhasználná.")}`;

  const rows = [
    portal ? T(lang, "{n} a portál-adatlapról", { n: String(portal) }) : "",
    places ? T(lang, "{n} a Google Places-ből", { n: String(places) }) : "",
    web ? T(lang, "{n} a talált honlapról", { n: String(web) }) : "",
    sv ? T(lang, "1 Street View-felvétel a címről") : "",
  ].filter(Boolean);

  // ⛔ A RÉSZEK ÉS AZ ÖSSZEG ELTÉRÉSE NEM SIMÍTHATÓ EL — pont ez volt a lelet.
  const mismatch =
    parts !== total
      ? `<div class="con-imgwarn">${ic("alert", 13)} ${T(
          lang,
          "A bontás ({p}) és a tárolt összeg ({t}) nem egyezik — a gyűjtés óta változhatott a forrás. A bontás a megbízhatóbb.",
          { p: String(parts), t: String(total) },
        )}</div>`
      : "";
  // ⛔ MÉRT HIBA (2026-10-04): a különbséget egészében a fotó-kapunak tulajdonította, és a
  // Fotók fülre küldött, ahol a kiejtett képek NEM látszanak. A valós okok szerkezetiek
  // (generator/generate.ts → resolveGatedPhotos): a honlap képeit a mock nem használja, a
  // Street View csak kép nélküli leadnél tartalék, a Google Places-ből csak lekérés után és
  // legfeljebb 6 kép jön, a mock összesen legfeljebb 24 képet visz, és a nem elérhető
  // linkű képet kihagyja. Csak azt soroljuk fel, ami ENNÉL a leadnél fennáll.
  const reasons =
    inMock != null && inMock < total
      ? [
          web ? T(lang, "{n} kép a talált honlapról — ezeket a mock nem használja.", { n: String(web) }) : "",
          sv && inMock > 0 ? T(lang, "A Street View-felvétel csak kép nélküli leadnél kerül a mockba.") : "",
          places
            ? T(lang, "A Google Places-ből a gyűjtés {n} képet számolt — a mockba csak lekérés után, legfeljebb 6 kerül.", {
                n: String(places),
              })
            : "",
          portal + Math.min(places, 6) > 24 ? T(lang, "A mock legfeljebb 24 képet használ.") : "",
          T(lang, "A nem elérhető linkű képeket a mock kihagyja."),
        ].filter(Boolean)
      : [];
  const dropped = reasons.length
    ? `<div class="con-imgwarn">${ic("alert", 13)} <div>${T(lang, "{n} kép nem került a mockba:", {
        n: String(total - inMock!),
      })}<ul style="margin:2px 0 0;padding-left:16px">${reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul></div></div>`
    : "";

  return `<span data-cit-images="${total}/${inMock ?? ""}">${head}</span>
    <details class="con-imgdet"><summary>${T(lang, "Honnan jön ez a szám?")}</summary>
      <ul>${rows.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
      ${mismatch}${dropped}
    </details>`;
}

/** Nap-pontos dátum a sávra (az óra-perc az elemleírásba megy). */
function dayOf(iso: string | null | undefined): string {
  return iso ? iso.slice(0, 10) : "";
}
function exactOf(iso: string | null | undefined): string {
  return iso ? iso.slice(0, 16).replace("T", " ") : "";
}

// ── PRÓBA ÉS FOGLALÁS AZ OPERÁTORNAK (ADR-0386) ─────────────────────────────────────
// Approved plan `assets/design-refs/console/proba-foglalas-lathato/` (owner 2026-10-14):
// the list carries a badge under the name (C), the page a client card under the strip (B).
// ONE vocabulary: both read `clientPill` / `bookingPill`, so the list and the page cannot
// name the same state two ways (the lead-list / lead-page shared-dictionary rule).

/** A timestamp on the Budapest wall clock: "2026. 10. 13. 18:00" (or "10. 13. 18:00"). */
function budapestStamp(iso: string, withYear: boolean): string {
  const d = new Date(iso);
  const day = huDayText(budapestIsoDay(d));
  return `${withYear ? day : day.slice(6)} ${budapestHhmm(d)}`;
}

/** Calendar-day dates in the console's compact form: "2026. 10. 27." */
function huDayText(iso: string): string {
  return `${iso.slice(0, 4)}. ${iso.slice(5, 7)}. ${iso.slice(8, 10)}.`;
}

/** The client-state pill: próbázik (days left) · előfizető · próba lejárt. */
export function clientPill(
  c: { kind: ClientKind | null; daysLeft: number | null; noLoginDay?: number | null } | null | undefined,
  lang: string,
): string {
  if (!c?.kind) return "";
  if (c.kind === "trial") {
    const d = c.daysLeft ?? 0;
    // ADR-0425 (approved plan proba-eszkalacio): from day 4 without a login the badge goes red.
    const noLogin = c.noLoginDay
      ? `<span class="con-cpill bad" data-cit-client-nologin="${c.noLoginDay}"><i aria-hidden="true"></i>${T(lang, "nem lépett be · {n}. nap", { n: c.noLoginDay })}</span>`
      : "";
    const text =
      d <= 0 ? T(lang, "próbázik · ma lejár") : d === 1 ? T(lang, "próbázik · holnap lejár") : T(lang, "próbázik · még {n} nap", { n: d });
    return `${noLogin}<span class="con-cpill ${d <= 3 ? "soon" : "trial"}" data-cit-client="trial"><i aria-hidden="true"></i>${text}</span>`;
  }
  if (c.kind === "paid") return `<span class="con-cpill paid" data-cit-client="paid"><i aria-hidden="true"></i>${T(lang, "előfizető")}</span>`;
  return `<span class="con-cpill lapsed" data-cit-client="lapsed"><i aria-hidden="true"></i>${T(lang, "próba lejárt")}</span>`;
}

/** The booking pill: "N foglalás", or — when the owner owes an answer — "N foglalás válaszra vár". */
export function bookingPill(c: { bookingTotal: number; bookingPending: number } | null | undefined, lang: string): string {
  if (!c || c.bookingTotal <= 0) return "";
  if (c.bookingPending > 0)
    return `<span class="con-cpill wait" data-cit-bookings="${c.bookingTotal}">${T(lang, "{n} foglalás válaszra vár", { n: c.bookingPending })}</span>`;
  return `<span class="con-cpill bk" data-cit-bookings="${c.bookingTotal}">${T(lang, "{n} foglalás", { n: c.bookingTotal })}</span>`;
}

export function bookingStatusLabel(status: BookingStatus, lang: string): string {
  switch (status) {
    case "pending":
      return T(lang, "válaszra vár");
    case "offered":
      return T(lang, "ajánlat kiment");
    case "accepted":
      return T(lang, "visszaigazolva");
    case "declined":
      return T(lang, "elutasítva");
    case "expired":
      return T(lang, "lejárt");
    case "cancelled":
      return T(lang, "lemondva");
  }
}
const BOOKING_PILL_CLASS: Record<BookingStatus, string> = {
  pending: "wait", offered: "bk", accepted: "paid", declined: "lapsed", expired: "wait", cancelled: "lapsed",
};

function clientTitle(c: LeadClientView, lang: string): string {
  if (c.kind === "trial" && c.trial && trialNoLogin(c.trial)) return T(lang, "Nem lépett be — {n}. nap", { n: c.trial.day });
  if (c.kind === "trial" && c.trial) {
    const d = c.trial.daysLeft;
    if (d <= 0) return T(lang, "Próbázik — ma lejár");
    if (d === 1) return T(lang, "Próbázik — holnap lejár");
    return T(lang, "Próbázik — még {n} nap", { n: d });
  }
  if (c.kind === "paid") return T(lang, "Előfizető — élő oldal");
  if (c.kind === "lapsed" && c.trial) {
    const ago = -c.trial.daysLeft;
    return ago <= 0 ? T(lang, "A próba lejárt") : T(lang, "A próba lejárt {n} napja", { n: ago });
  }
  return T(lang, "Foglalások az élő oldalon");
}

function bookingTable(c: LeadClientView, lang: string): string {
  if (!c.bookings.length) return `<p class="mut small">${T(lang, "Még nem érkezett foglalási kérés az élő oldalon.")}</p>`;
  const rows = c.bookings
    .map((b) => {
      const people =
        b.children && b.children > 0
          ? T(lang, "{n} fő (ebből {k} gyerek)", { n: b.guests, k: b.children })
          : T(lang, "{n} fő", { n: b.guests });
      const meal = b.mealPlan && isMealPlanId(b.mealPlan) ? mealPlanLabel(lang, b.mealPlan) : "–";
      const money = b.total != null ? formatMoney(b.total, b.currency ?? LEGACY_CURRENCY, lang) : "–";
      const age = b.status === "pending" ? T(lang, " · {n} órája", { n: b.ageHours }) : "";
      return (
        `<tr data-cit-booking="${esc(b.status)}">` +
        `<td data-l="${T(lang, "Kód")}"><b>${esc(b.ref)}</b></td>` +
        `<td data-l="${T(lang, "Időszak")}">${esc(huDayText(b.dateFrom))}–${esc(huDayText(b.dateTo).slice(6))} ${T(lang, "({n} éj)", { n: b.nights })}</td>` +
        `<td data-l="${T(lang, "Vendég")}">${esc(b.guestName)} · ${people}</td>` +
        `<td data-l="${T(lang, "Ellátás")}">${esc(meal)}</td>` +
        `<td data-l="${T(lang, "Összeg")}">${esc(money)}</td>` +
        `<td data-l="${T(lang, "Állapot")}"><span class="con-cpill ${BOOKING_PILL_CLASS[b.status]}">${bookingStatusLabel(b.status, lang)}${age}</span></td>` +
        `<td data-l="${T(lang, "Beérkezett")}">${esc(budapestStamp(b.createdAt, false))}</td></tr>`
      );
    })
    .join("");
  const more = c.bookingTotal > c.bookings.length ? `<p class="mut small">${T(lang, "A legutóbbi {n} látszik, összesen {m}.", { n: c.bookings.length, m: c.bookingTotal })}</p>` : "";
  return (
    `<div class="con-client__tw"><table class="con-client__bk"><thead><tr><th>${T(lang, "Kód")}</th><th>${T(lang, "Időszak")}</th>` +
    `<th>${T(lang, "Vendég")}</th><th>${T(lang, "Ellátás")}</th><th>${T(lang, "Összeg")}</th><th>${T(lang, "Állapot")}</th>` +
    `<th>${T(lang, "Beérkezett")}</th></tr></thead><tbody>${rows}</tbody></table></div>${more}`
  );
}

/** The "Érdemes felhívni" line: a request the owner has left unanswered for 24 h or more. */
function silentBookingHint(c: LeadClientView, lang: string): string {
  const b = c.bookings.find((x) => x.status === "pending" && x.ageHours >= BOOKING_SILENT_HOURS);
  if (!b) return "";
  const h = c.autoDeclineHours ?? 48;
  const lapse =
    h > 0
      ? T(lang, "A kérés {h} óra után magától lejár, és a vendéget máshová küldjük.", { h })
      : T(lang, "A kérés magától nem jár le — a vendég addig vár.");
  return (
    `<p class="con-client__hint warn" data-cit-silent-booking="${esc(b.ref)}">` +
    `${T(lang, "A tulaj {n} órája nem válaszolt erre a kérésre: {ref}.", { n: b.ageHours, ref: b.ref })} ${lapse} ` +
    `<b>${T(lang, "Érdemes felhívni.")}</b></p>`
  );
}

// ── PRÓBÁZÓ ESZKALÁCIÓ (ADR-0425, approved plan proba-eszkalacio „A”) ─────────────────
// From trial day 4 without a login the card turns red and shows the trial's days on one strip
// plus every step in a list: what went out, what is happening now, what comes. The list reads
// the ledger (free_trial_notice) for the past and the same schedule functions the tick uses
// (loginReminderDay / escalationDay / noticeSendDay) for the future — one rule, two readers.

type LadderKind = "msg" | "alert" | "mms" | "helper" | "stuck" | "exp";
interface LadderStep {
  readonly day: number;
  readonly kind: LadderKind;
  readonly text: string;
  readonly state: "done" | "now" | "plan" | "skip" | "fail";
  readonly when: string;
}

function ladderText(step: string, lang: string): { kind: LadderKind; text: string } {
  switch (step) {
    case "start":
      return { kind: "msg", text: T(lang, "Belépő levél (felhasználónév + jelszó-link)") };
    case "l0":
      return { kind: "msg", text: T(lang, "Induló SMS a jelszó-linkkel") };
    case "l2":
    case "l4":
    case "l6":
    case "l8":
      return { kind: "msg", text: T(lang, "Emlékeztető e-mail + SMS, friss link") };
    case "e4":
      return { kind: "alert", text: T(lang, "Piros jelzés: nem lépett be") };
    case "m5":
      return { kind: "mms", text: T(lang, "MMS az élő oldal képével + kísérő SMS") };
    case "h7":
      // ADR-0521: the name is the trial country's sender (Országok › Kiküldés), not a per-language persona.
      return { kind: "helper", text: T(lang, "Személyes levél") };
    case "s10":
      return { kind: "stuck", text: T(lang, "„Elakadt” — külön kategória a riportban") };
    case "t3":
      return { kind: "exp", text: T(lang, "Lejárat előtti levél (3 nap van hátra)") };
    default:
      return { kind: "exp", text: T(lang, "Lejárat előtti levél (holnap lejár)") };
  }
}

/** The steps of a trial for the ladder, oldest first. Exported for the guard. */
export function trialLadderSteps(
  t: { startedAt: string; untilDay: string; day: number; notices: readonly { step: string; channel: string; status: string; detail: string | null; at: string }[] },
  lang: string,
): LadderStep[] {
  const started = new Date(t.startedAt);
  const startDay = budapestIsoDay(started);
  const until = new Date(`${t.untilDay}T12:00:00Z`);
  const today = addIsoDays(startDay, t.day - 1);
  const dayOf = (iso: string): number => Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${startDay}T00:00:00Z`)) / 86_400_000) + 1;
  const md = (iso: string): string => `${iso.slice(5, 7)}. ${iso.slice(8, 10)}.`;
  const out: LadderStep[] = [];
  const { kind: k0, text: x0 } = ladderText("start", lang);
  out.push({ day: 1, kind: k0, text: x0, state: "done", when: T(lang, "{d} kiment", { d: md(startDay) }) });

  const byStep = new Map<string, { status: string; detail: string | null; at: string }[]>();
  for (const n of t.notices) {
    if (n.step === "p7") continue;
    const l = byStep.get(n.step) ?? [];
    l.push(n);
    byStep.set(n.step, l);
  }
  const STEPS = ["l0", "l2", "l4", "l6", "l8", "e4", "m5", "h7", "s10", "t3", "t1"] as const;
  // A reminder skipped because a later one was already due (weekend / the trial predates
  // ADR-0417) is not a row of its own: the reminder that went says which days it replaced.
  const skippedReminders: number[] = [];
  for (const step of STEPS) {
    const { kind } = ladderText(step, lang);
    let { text } = ladderText(step, lang);
    const rows = byStep.get(step);
    if (rows?.length && /^l[2468]$/.test(step) && rows.every((r) => r.status === "skipped")) {
      skippedReminders.push(Number(step.slice(1)));
      continue;
    }
    if (rows?.length && /^l[2468]$/.test(step) && skippedReminders.length) {
      text = `${text} ${T(lang, "(a {days}. napi kimaradt)", { days: skippedReminders.join("., ") })}`;
      skippedReminders.length = 0;
    }
    if (rows?.length) {
      const at = budapestIsoDay(new Date(rows[0]!.at));
      const sts = rows.map((r) => r.status);
      const state: LadderStep["state"] = sts.includes("failed")
        ? "fail"
        : sts.includes("claimed")
          ? "now"
          : sts.every((x) => x === "skipped")
            ? "skip"
            : "done";
      const why = rows.find((r) => r.detail && r.status !== "sent")?.detail ?? null;
      const when =
        state === "done"
          ? T(lang, "{d} kiment", { d: md(at) })
          : state === "now"
            ? T(lang, "{d} — sorban, a modem küldi", { d: md(at) })
            : state === "fail"
              ? T(lang, "{d} — nem ment ki: {why}", { d: md(at), why: why ?? "?" })
              : T(lang, "kimaradt: {why}", { why: why ?? "–" });
      if ((step === "e4" || step === "s10") && state === "done") {
        out.push({ day: dayOf(at), kind, text, state, when: T(lang, "{d} óta", { d: md(at) }) });
      } else out.push({ day: dayOf(at), kind, text, state, when });
      continue;
    }
    // Not in the ledger yet: when is it due (the same schedule the tick reads)?
    let due: string | null = null;
    if (step === "l0") continue; // only at the start — absent = the trial predates it
    if (step.startsWith("l")) due = loginReminderDay(step as LoginReminderStep, started, until);
    else if (step === "t3" || step === "t1") due = noticeSendDay(step, started, until);
    else due = escalationDay(step as EscalationStep, started);
    if (!due) continue;
    if (due < today) {
      // A past reminder with no ledger row: the trial predates the reminder (ADR-0417 shipped 11-04).
      if (step.startsWith("l")) continue;
    }
    const d = due < today ? today : due;
    out.push({
      day: dayOf(d),
      kind,
      text,
      state: d === today ? "now" : "plan",
      when: d === today ? T(lang, "ma, a következő óránkénti körben") : md(d),
    });
  }
  return out.sort((a, b) => a.day - b.day);
}

function trialEscalationLadder(
  t: NonNullable<LeadClientView["trial"]>,
  lang: string,
): string {
  const steps = trialLadderSteps(t, lang);
  const cells: string[] = [];
  for (let d = 1; d <= t.lengthDays; d++) {
    const dots = steps.filter((s) => s.day === d).map((s) => `<i class="con-lad__dot ${s.kind}"></i>`).join("");
    const cls = d < t.day ? "past" : d === t.day ? "today" : "fut";
    cells.push(`<span class="con-lad__c ${cls}" title="${esc(T(lang, "{n}. nap", { n: d }))}">${dots || d}</span>`);
  }
  const PILL: Record<LadderStep["state"], [string, string]> = {
    done: ["paid", T(lang, "kiment")],
    now: ["wait", T(lang, "most")],
    plan: ["bk", T(lang, "jön")],
    skip: ["lapsed", T(lang, "kimaradt")],
    fail: ["bad", T(lang, "hiba")],
  };
  const lgd = (
    [
      ["msg", T(lang, "levél / SMS")],
      ["alert", T(lang, "riasztás")],
      ["mms", T(lang, "MMS")],
      ["helper", T(lang, "személyes levél")],
      ["stuck", T(lang, "elakadt")],
      ["exp", T(lang, "lejárat előtti levél")],
    ] as const
  )
    .map(([k, l]) => `<span><i class="con-lad__dot ${k}"></i>${l}</span>`)
    .join("");
  const items = steps
    .map(
      (s) =>
        `<li class="${s.state === "now" ? "now" : ""}" data-cit-step-state="${s.state}">` +
        `<span class="con-lad__d">${T(lang, "{n}. nap", { n: s.day })}</span>` +
        `<span><i class="con-lad__dot ${s.kind}"></i> ${esc(s.text)}<br><span class="mut small">${esc(s.when)}</span></span>` +
        `<span class="con-lad__s"><span class="con-cpill ${PILL[s.state][0]}">${s.state === "done" && (s.kind === "alert" || s.kind === "stuck") ? T(lang, "jelezve") : PILL[s.state][1]}</span></span></li>`,
    )
    .join("");
  return (
    `<div class="con-lad" data-cit-escalation>` +
    `<h4>${T(lang, "A próba {n} napja — mit küldtünk, mi jön", { n: t.lengthDays })}</h4>` +
    `<div class="con-lad__strip" style="grid-template-columns:repeat(${t.lengthDays},minmax(0,1fr))">${cells.join("")}</div>` +
    `<div class="con-lad__lgd">${lgd}</div><ul class="con-lad__steps">${items}</ul></div>`
  );
}

/**
 * The client card under the strip (approved plan, variant B): days left, the live site,
 * the trial contact and the bookings. Rendered only when the lead has a trial or a tenant.
 */
export function clientCard(c: LeadClientView, lang: string): string {
  const t = c.trial;
  const noLogin = c.kind === "trial" && trialNoLogin(t);
  const soon = c.kind === "trial" && !!t && t.daysLeft <= 3 && !noLogin;
  const meter =
    noLogin && t
      ? `<div class="mut small">${T(lang, "Próbázik, még {n} nap · {until}-ig · jelszót nem állított be", {
          n: Math.max(0, t.daysLeft),
          until: huDayText(t.untilDay).replace(/\.$/, ""),
        })}</div>`
      : c.kind === "trial" && t
      ? (() => {
          const day = Math.min(t.lengthDays, Math.max(1, t.lengthDays - t.daysLeft));
          const pct = t.lengthDays > 0 ? Math.round((day / t.lengthDays) * 100) : 100;
          return (
            `<div class="con-client__meter"><i style="width:${pct}%"></i></div>` +
            `<div class="mut small">${T(lang, "{d}. nap a {n}-ből · {until}-ig", { d: day, n: t.lengthDays, until: huDayText(t.untilDay).replace(/\.$/, "") })}</div>`
          );
        })()
      : "";
  const live =
    c.siteUrl && c.kind !== "lapsed"
      ? `<a class="citui-btn citui-btn--primary con-client__live" href="${esc(c.siteUrl)}" target="_blank" rel="noopener">${T(lang, "Élő oldal")}${ic("external", 14)}</a>`
      : "";
  const kv: [string, string][] = [];
  if (t && c.kind === "trial") {
    kv.push([T(lang, "Indult"), esc(budapestStamp(t.startedAt, true))]);
    kv.push([T(lang, "Lejár"), `${esc(huDayText(t.untilDay))} ${T(lang, "(még {n} nap)", { n: Math.max(0, t.daysLeft) })}`]);
  }
  if (c.siteUrl && c.kind !== "lapsed") {
    kv.push([T(lang, "Élő oldal"), `<a href="${esc(c.siteUrl)}" target="_blank" rel="noopener">${esc(c.siteUrl.replace(/^https?:\/\//, ""))}</a>`]);
  }
  if (t && c.kind === "trial") {
    kv.push([T(lang, "Folytatási kedvezmény"), t.discountPercent ? T(lang, "{p}% · a lejáratig", { p: t.discountPercent }) : T(lang, "nincs")]);
    kv.push([T(lang, "Kapcsolattartó (a próba-űrlapról)"), esc([t.contactName, t.contactEmail, t.contactPhone].filter(Boolean).join(" · "))]);
    kv.push([
      T(lang, "Honnan indította"),
      t.outreachAt
        ? T(lang, "a minta-honlap próba-űrlapja (előtte megkeresés: {d})", { d: huDayText(t.outreachAt.slice(0, 10)).slice(6) })
        : T(lang, "a minta-honlap próba-űrlapja (megkeresés nélkül)"),
    ]);
  }
  if (c.kind === "paid") {
    if (c.paidSince) kv.push([T(lang, "Előfizető"), T(lang, "{d} óta", { d: huDayText(c.paidSince) })]);
    if (c.billingPeriod) kv.push([T(lang, "Fizetés"), c.billingPeriod === "annual" ? T(lang, "éves") : T(lang, "havi")]);
  }
  if (c.kind === "lapsed" && t) {
    kv.push([T(lang, "Próba"), `${esc(huDayText(t.startedAt.slice(0, 10)))} – ${esc(huDayText(t.untilDay))}`]);
    kv.push([
      T(lang, "Állapot"),
      t.status === "purged" ? T(lang, "lejárt, az adatok törölve") : T(lang, "lejárt, az oldal szünetel"),
    ]);
    if (t.status !== "purged") kv.push([T(lang, "Adatok törlése"), esc(huDayText(retentionDay(t.untilDay)))]);
  }
  const kvHtml = kv.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
  return (
    `<section class="con-client${soon ? " soon" : ""}${noLogin ? " bad" : ""}${c.kind === "lapsed" ? " lapsed" : ""}" data-cit-client-card="${c.kind ?? "none"}"${noLogin ? ` data-cit-nologin="${t!.day}"` : ""}>` +
    `<div class="con-client__h"><div class="con-client__t"><h3>${clientTitle(c, lang)}</h3>${meter}</div>${live}</div>` +
    `<div class="con-client__b"><dl class="con-client__kv">${kvHtml}</dl>` +
    (noLogin && t ? trialEscalationLadder(t, lang) : "") +
    `<h4>${T(lang, "Foglalások")}${c.bookingTotal ? ` (${c.bookingTotal})` : ""}</h4>${bookingTable(c, lang)}${silentBookingHint(c, lang)}` +
    (c.kind === "trial"
      ? `<p class="con-client__hint">${T(lang, "Próbázó ügyfél: hideg megkeresés neki már nem megy.")}</p>`
      : "") +
    `</div></section>`
  );
}

/**
 * MUNKAMENET-SÁV — jóváhagyott terv ① (`assets/design-refs/console/lead-page/`,
 * tulajdonosi döntés 2026-09-14, „B" változat).
 *
 * ⛔ MIÉRT (Elek FK-003b): a lap első kérdése eddig egy 40 px-es MATCH-KONFIDENCIA szám
 * volt — érték nélkül egy alig látható szürke gondolatjel navy alapon (595 leadből 109-nek
 * nincs értéke), a magyarázata pedig egy MÁSIK fülön, a lap közepén. A kurátor kérdése nem
 * ez: az, hogy HOL TART ez a lead, és MI A KÖVETKEZŐ LÉPÉS.
 *
 * A sáv KÖT:
 * · minden állomás vagy DÁTUMOT mond, vagy azt, hogy „még nem” — néma gondolatjel sehol
 *   (a `–` eddig egyszerre jelentett „nem mértük”-et és „nulla”-t);
 * · a soron következő állomás MEGJELÖLI MAGÁT, hogy a kurátor ne keresse;
 * · ⭐ FUTÁS KÖZBEN a Mock állomás vált futás-állapotra, a JÓVÁHAGYVA állomás viszont A
 *   HELYÉN MARAD a saját dátumával (terv ⑦) — ezen múlik, hogy a megkeresés kiküldhető-e,
 *   és a tény nem tűnhet el csak azért, mert épp készül egy újabb mock.
 *
 * A `data-station` horgok GÉPIEK: a felirat fordítható, az állapot nem.
 */
export function workflowBand(
  d: LeadDetail,
  latestMock: ArtifactView | undefined,
  approvedMock: ArtifactView | undefined,
  prospects: ProspectView[],
  orders: OrderIntentView[],
  payments: PaymentView[],
  gen: GenerateState,
  lang: string,
  /** Elek 10-13 O-1: the lead already has a site (trial or paid) — no cold letter is "next". */
  customer = false,
  /** ADR-0386: a trial runs — the Rendelés station points at the client card below. */
  trialRunning = false,
): string {
  const approvedAt = approvedMock?.decisions.find((x) => x.decision === "approve")?.decidedAt ?? null;
  const sent = prospects.map((p) => p.sentAt).filter(Boolean).sort()[0] ?? null;
  const ordered = orders.map((o) => o.submittedAt).filter(Boolean).sort()[0] ?? null;
  const paid = payments.map((p) => p.paidAt).filter(Boolean).sort()[0] ?? null;

  type Station = { key: string; label: string; at: string | null; running?: boolean; skip?: boolean; trial?: boolean };
  const stations: Station[] = [
    { key: "collected", label: T(lang, "Begyűjtve"), at: d.surveyedAt },
    { key: "mock", label: T(lang, "Mock"), at: latestMock?.generatedAt ?? null, running: gen.running },
    { key: "approved", label: T(lang, "Jóváhagyva"), at: approvedAt },
    { key: "sent", label: T(lang, "Kiküldve"), at: sent, skip: customer && !sent },
    { key: "ordered", label: T(lang, "Rendelés"), at: ordered, trial: trialRunning && !ordered },
    { key: "paid", label: T(lang, "Fizetve"), at: paid },
  ];
  // A SORON KÖVETKEZŐ = az első állomás, ami még nem történt meg. Ha minden megvan,
  // egyik sem jelöli magát „következő”-nek (nincs mit sürgetni).
  // A running trial has no "next" station: what follows is the owner's continuation, not ours.
  const nextIdx = trialRunning ? -1 : stations.findIndex((st) => !st.at && !st.running && !st.skip);

  const cells = stations
    .map((st, i) => {
      if (st.running) {
        return (
          `<div class="con-wf__st run" data-station="${st.key}" data-state="running">` +
          `<div class="con-wf__k">${esc(st.label)}</div>` +
          `<div class="con-wf__v"><span class="dot"></span>${T(lang, "generálás fut")} ` +
          `<b class="con-run-t" data-cit-elapsed="${esc(gen.startedAt ?? "")}">0:00</b></div></div>`
        );
      }
      if (st.at) {
        return (
          `<div class="con-wf__st done" data-station="${st.key}" data-state="done">` +
          `<div class="con-wf__k">${esc(st.label)}</div>` +
          `<div class="con-wf__v" title="${esc(exactOf(st.at))}">${esc(dayOf(st.at))}</div></div>`
        );
      }
      if (st.trial) {
        return (
          `<div class="con-wf__st trial" data-station="${st.key}" data-state="trial">` +
          `<div class="con-wf__k">${esc(st.label)}</div>` +
          `<div class="con-wf__v">${T(lang, "próba fut — lent")}</div></div>`
        );
      }
      if (st.skip) {
        return (
          `<div class="con-wf__st todo" data-station="${st.key}" data-state="skip">` +
          `<div class="con-wf__k">${esc(st.label)}</div>` +
          `<div class="con-wf__v">${T(lang, "nem kell — már ügyfél (próba vagy saját oldal)")}</div></div>`
        );
      }
      const isNext = i === nextIdx;
      return (
        `<div class="con-wf__st ${isNext ? "now" : "todo"}" data-station="${st.key}" data-state="${isNext ? "next" : "todo"}">` +
        `<div class="con-wf__k">${esc(st.label)}</div>` +
        `<div class="con-wf__v">${T(lang, "még nem")}${isNext ? ` — <b>${T(lang, "ez a következő")}</b>` : ""}</div></div>`
      );
    })
    .join("");
  return `<div class="con-wf" data-cit-workflow="1">${cells}</div>`;
}

/**
 * ADAT-MEGBÍZHATÓSÁG — jóváhagyott terv ② (`assets/design-refs/console/lead-page/`).
 *
 * Egy SOR a sáv alatt, ami mindig KIMONDJA, MI KÖVETKEZIK BELŐLE — nem egy nagy szám a
 * fejlécben, amiről az operátornak kellene kitalálnia, mit kezdjen vele. A szabály
 * ugyanaz, mint a listán (ADR-0161 ⑥): a {@link MATCH_BASE_VALUE} a képlet ALAPÉRTÉKE,
 * nem mért egyezés.
 */
function trustLine(d: LeadDetail, lang: string): string {
  const v = d.matchConfidence;
  if (v == null) {
    return (
      `<p class="con-trust bad" data-cit-trust="none">${ic("alert", 15)}<span>` +
      `<b>${T(lang, "Adat-megbízhatóság: nem mért.")}</b> ` +
      T(
        lang,
        "A gyűjtés nem talált portál-profilt ehhez a szálláshoz, ezért nincs mihez hasonlítani a begyűjtött adatokat. Kiküldés előtt nézd át az Adatok fület.",
      ) +
      `</span></p>`
    );
  }
  const num = esc(decimalText(v, lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  if (isMatchBaseValue(v)) {
    return (
      `<p class="con-trust base" data-cit-trust="base">${ic("alert", 15)}<span>` +
      `<b>${T(lang, "Adat-megbízhatóság: {n} — a képlet ALAPÉRTÉKE.", { n: num })}</b> ` +
      T(lang, "Ez nem mért egyezés, hanem a kiinduló súly. Kiküldés előtt nézd át az Adatok fület.") +
      `</span></p>`
    );
  }
  return (
    `<p class="con-trust ok" data-cit-trust="measured">${ic("check", 15)}<span>` +
    `<b>${T(lang, "Adat-megbízhatóság: {n} — mért egyezés.", { n: num })}</b> ` +
    T(lang, "Ennyire biztos, hogy a megtalált portál-profil tényleg EHHEZ a szálláshoz tartozik.") +
    `</span></p>`
  );
}

export function leadPage(
  d: LeadDetail,
  gen: GenerateState = { running: false },
  conversion: ConversionView | null = null,
  orders: OrderIntentView[] = [],
  payments: PaymentView[] = [],
  prospects: ProspectView[] = [],
  flash: LeadFlash | null = null,
  /** Module-sales switch: ids not sellable now — the ALL-IN preview must match
   *  what convertLead would actually provision (single source, see server). */
  disabledSales: ReadonlySet<string> = new Set(),
  /** Artifact ids whose text is being rewritten right now (server.recopying) —
   *  the copy panel shows a live "készül…" state instead of looking idle. */
  recopying: ReadonlySet<string> = new Set(),
  /** Outcome of the last FINISHED rewrite of the newest artifact: success, or the
   *  reason it failed. A fire-and-forget job has no other way to reach the user. */
  recopyResult: { ok: boolean; message: string } | null = null,
  /** ADR-0131: a kép-kapu KIÍRT állapota — mit tagadott meg a szerver, és miért. */
  photoGate: PhotoGateView | null = null,
  /**
   * mock-cards kontraktus ③: artefaktumonként a NYITÓOLDAL-PILLANATKÉP állapota.
   *
   * ⛔ Azért PARAMÉTER és nem itt mért érték: a nézet szinkron, a mérés pedig I/O.
   * A lényeg viszont nem a függvény alakja, hanem hogy a kártya csak akkor emit
   * `<img>`-et, ha ELŐBB megkérdeztük, megvan-e a kép — különben a hiányzó kép
   * néma törött-kép ikonná válik (Elek FK-004 H1). Hiányzó bejegyzés = „még nem
   * kérte senki", nem „nincs".
   */
  shots: ReadonlyMap<string, HeroShotState> = new Map(),
  /**
   * K2 / S-1: összeáll-e a séta — a legutóbbi pillanatképre (választó + előnézet) és
   * artefaktumonként (a Séta-mock kártyája). A szerver méri (cache-olvasás, I/O), a nézet szinkron.
   */
  walk: WalkPageView = { lead: null, byArtifact: new Map() },
  /** lead-lastedit (A): the newest log entry per tab + who created each mock (migration 0089). */
  activity: LeadActivityView = EMPTY_ACTIVITY,
  /** ADR-0386: trial / subscription / bookings of the lead's site — the client card under the strip. */
  client: LeadClientView | null = null,
): string {
  const lang = consoleLang();
  const prov = d.provenance.length
    ? `<div class="tblwrap"><table><thead><tr><th>${T(lang, "Mező")}</th><th>${T(lang, "Érték")}</th><th>${T(lang, "Forrás")}</th><th>Konf.</th></tr></thead>
       <tbody>${d.provenance
         .map(
           (p) => `<tr><td>${esc(provFieldLabel(p.field, lang))}</td><td class="small">${esc(p.value)}</td>
           <td class="small mut">${esc(sourceLabel(p.source))}</td><td>${confCell(p.confidence)}</td></tr>`,
         )
         .join("")}</tbody></table></div>`
    : `<p class="mut small">Nincs provenance-rekord.</p>`;

  // Conversion modules come from the OWNER's configurator choice (order intent),
  // not an operator pick; ALL-IN when they haven't configured yet. Same resolution
  // as the server-side convert handler (single source: modulesForConversion).
  const convertModules = modulesForConversion(orders, disabledSales);
  const chosenOrder = orders.find((o) => o.status === "submitted") ?? orders[0];
  const convertFromOrder = !!(chosenOrder && chosenOrder.modules.length);

  // A mock is house-side (safe to delete) while approved, NOT sent to the lead, and
  // not backing a PUBLICLY LIVE (payment-gated) site — mirrors isArtifactDeletable.
  // A provisioned/draft site is only a private preview: it does NOT protect the mock,
  // and gets torn down together with it (owner decree 2026-08-29).
  const sentArtifactIds = new Set(prospects.filter((p) => p.sentAt).map((p) => p.artifactId));
  const LIVE_SITE_STATES = ["live", "suspended", "deactivated"];
  /**
   * The measured AI spend of one generation (src/ai/usage.ts writes it into inputs.aiUsage).
   * Rendered EXPLICITLY because the scalar meta line below drops every object value — the
   * number would sit in the database and stay invisible on screen, which is how "measured"
   * silently turns back into "still can't see it". Amounts are USD: that is what Anthropic
   * bills, and a forint figure would need an invented rate (owner ruling, 2026-08-29).
   */
  const renderAiCost = (raw: unknown): string => {
    if (typeof raw !== "object" || raw === null) return "";
    const u = raw as {
      calls?: number;
      inputTokens?: number;
      outputTokens?: number;
      cacheReadTokens?: number;
      cacheWriteTokens?: number;
      costUsd?: number;
      unpricedCalls?: number;
      byStep?: Record<string, { calls: number; costUsd: number }>;
    };
    if (typeof u.costUsd !== "number" || !u.calls) return "";
    const inTok = (u.inputTokens ?? 0) + (u.cacheReadTokens ?? 0) + (u.cacheWriteTokens ?? 0);
    // Hover detail: which step cost what — so an expensive generation is explainable
    // without opening a terminal.
    const steps = Object.entries(u.byStep ?? {})
      .sort((x, y) => y[1].costUsd - x[1].costUsd)
      .map(([name, s]) => `${name}: $${s.costUsd.toFixed(4)} (${s.calls}×)`)
      .join(" · ");
    const warn = u.unpricedCalls
      ? ` · ${T(lang, "⚠️ {n} árazatlan hívás", { n: u.unpricedCalls })}`
      : "";
    return `<div class="small mut" style="margin-top:4px" title="${esc(steps)}">${T(
      lang,
      "AI-költség: {calls} hívás · {in} be / {out} ki token · ${usd}",
      {
        calls: u.calls,
        in: inTok.toLocaleString("hu-HU"),
        out: (u.outputTokens ?? 0).toLocaleString("hu-HU"),
        usd: u.costUsd.toFixed(4),
      },
    )}${warn}</div>`;
  };
  const renderArtifact = (a: LeadDetail["artifacts"][number]): string => {
          const dec = a.decisions[0];
          const curated = a.status === "approved" || a.status === "rejected";
          const ownPreview = !!conversion && conversion.sourceArtifactId === a.id;
          const publiclyLive = ownPreview && LIVE_SITE_STATES.includes(conversion.siteStatus);
          const deletable =
            a.status === "approved" && !sentArtifactIds.has(a.id) && !publiclyLive;
          // A private (provisioned/draft) preview of THIS mock will be removed with it.
          const removesPreview = ownPreview && !publiclyLive;
          // Scalar metadata only — skip the engine artifact's recipe/siteData blobs.
          // ⛔ `regionId` is the RAW scrape-area key, and its human twin is already on
          // this very line: measured on the dev corpus, 2 of 3 artifacts render
          // "… · region=Balaton · regionId=balaton-north · …" — the same
          // `balaton-north` the lead page above was just taught not to print, three
          // rows lower, asserting a north shore for a Balatonlelle lead. Printing both
          // adds no information for the operator and re-opens the class ADR-0143 closed.
          // It STAYS in the stored `inputs` (the machine needs it: `persist.ts` resolves
          // the area by this key, and `rerender-mock.mts` re-renders from this object) —
          // it is simply not a label, so it is not shown as one (ADR-0126).
          const META_HIDDEN_KEYS = new Set(["regionId"]);
          // ⛔ GÉPI SZÖVEG AZ OPERÁTOR SZEME ELŐTT (jóváhagyott terv ⑧). Eddig nyers
          // `kulcs=érték` felsorolás állt a kártyán — ÜRES mezőkkel is (`heroScore=`,
          // `heroSubject=`), amik semmit nem mondanak, csak zajt adnak. Most: megnevezett
          // sorok, az ÜRES mező pedig meg sem jelenik; a nyers alak kinyitva marad elérhető
          // (a fejlesztőnek kell, az operátornak nem).
          const scalars = Object.entries(a.inputs)
            .filter(([, v]) => v === null || typeof v !== "object")
            .filter(([k]) => !META_HIDDEN_KEYS.has(k))
            .filter(([, v]) => v !== null && v !== "" && v !== undefined);
          const rawMeta = scalars.map(([k, v]) => `${esc(k)}=${esc(v)}`).join(" · ");
          // mock-cards ④: ami a CSUKOTT kártyán már ott áll, az a kinyitott recept-rácsból
          // kimarad — különben ugyanaz az adat kétszer szerepel egy kártyán. A NYERS blokk
          // viszont teljes marad: az a fejlesztőé, és ott a hiánytalanság a hasznos.
          const FRONT_KEYS = new Set([
            "template", "photos", "heroScore", "heroSubject",
            "factVerdict", "marketVerdict", "designVerdict", "heroVerdict",
            "reviewVerdict", "reviewReason",
          ]);
          const namedMeta = scalars
            .filter(([k]) => !FRONT_KEYS.has(k))
            .map(([k, v]) => `<div><dt>${esc(mockInputLabel(k, lang))}</dt><dd>${esc(mockInputValue(k, v, lang))}</dd></div>`)
            .join("");
          // mock-cards ④: a négy kapu egyetlen jelvény-sorban. ⛔ Ha a verdikt NEM
          // „átment", a szó ki is van írva — egy piros pötty önmagában nem mondja meg,
          // hogy megjelölve vagy elbukott, és pont ott számít a különbség.
          // H-2 (ADR-0300, owner's decision 2026-10-02): a flagged fact gate names WHAT it
          // flagged — the badge carries the COUNT and opens the stored list ON the card.
          // ⛔ No stored list (older artifacts) → the old "megjelölve" pill: never an empty
          // list, never an invented number. Guard: scripts/mock-card-fact-list-check.mts.
          const factItems = Array.isArray(a.inputs.factUnsourced)
            ? (a.inputs.factUnsourced as unknown[]).filter((x): x is string => typeof x === "string" && x !== "")
            : [];
          const factListId = `flist-${a.id}`;
          const factList =
            a.inputs.factVerdict !== "pass" && factItems.length
              ? `<div class="con-mk__flist" id="${esc(factListId)}" hidden>
                <b>${T(lang, "A tényhűség-őr ezekre nem talált forrást:")}</b>
                <ul>${factItems.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
                <p>${T(lang, "Küldés előtt javítsd a szöveget — vagy küldéskor a felugróban vállald („Kiküldöm mégis”).")}</p>
              </div>`
              : "";
          // ADR-0329: the curator mock's Vera review — its EFFECTIVE state (a verdict given
          // on other words reads "pending"), never green until a PASS is recorded.
          const review = reviewStateOf(a.inputs);
          const gateVal = (k: string): unknown => (k === "reviewVerdict" ? review : a.inputs[k]);
          const gateChips = (["factVerdict", "marketVerdict", "designVerdict", "heroVerdict", "reviewVerdict"] as const)
            .filter((k) => typeof gateVal(k) === "string")
            .map((k) => {
              const word = mockInputValue(k, gateVal(k), lang);
              const pass = gateVal(k) === "pass";
              if (k === "factVerdict" && factList) {
                const count = T(lang, "{n} forrás nélküli", { n: String(factItems.length) });
                return `<button type="button" class="con-mk__gate" data-verdict="${esc(String(a.inputs[k]))}" data-mk-flist="${esc(
                  factListId,
                )}" aria-expanded="false" aria-controls="${esc(factListId)}" title="${esc(
                  `${mockInputLabel(k, lang)}: ${word}`,
                )}">${esc(gateShortLabel(k, lang))}: ${esc(count)} <span aria-hidden="true">▾</span></button>`;
              }
              return `<span class="con-mk__gate" data-verdict="${esc(String(gateVal(k)))}" title="${esc(
                `${mockInputLabel(k, lang)}: ${word}`,
              )}">${esc(gateShortLabel(k, lang))}${pass ? ` ${ic("check", 11)}` : `: ${esc(word)}`}</span>`;
            })
            .join("");
          // photos=0 used to pass in silence — a mock built on ZERO usable photos
          // (the gate dropped them all) is exactly the missing-data branch that
          // must fail LOUDLY on the surface, not in a meta field (Elek GY2).
          const noPhotos =
            a.inputs.photos === 0
              ? `<div class="small" style="margin-top:8px">${ic("alert", 14)} ${T(
                  lang,
                  "Ez a mock használható fotó NÉLKÜL készült — a fotó-kapu minden képet ejtett (méret/jogállás). Kiküldés előtt gyűjts friss adatot, és generálj újat.",
                )}</div>`
              : "";
          // WHICH template produced this mock, in the header — it used to hide in the
          // small "template=…" meta line, so a multi-select run looked like it had
          // ignored the pick (owner: "kiválasztom X-et, ugyanazt gyártja le").
          const tplId = typeof a.inputs.template === "string" ? a.inputs.template : "";
          const tplName = tplId
            ? ((TEMPLATES[tplId]?.label.split(/[—:(]/)[0] ?? tplId).trim() || tplId)
            : "";
          const photos = typeof a.inputs.photos === "number" ? a.inputs.photos : null;
          const heroScore = typeof a.inputs.heroScore === "number" ? a.inputs.heroScore : null;
          const heroSubject =
            typeof a.inputs.heroSubject === "string" ? heroSubjectLabel(a.inputs.heroSubject, lang) : "";
          const links = a.path
            ? `<span class="con-mk__links">
                 <a href="/mock/${esc(a.id)}" target="_blank">${T(lang, "előnézet ▸")}</a>
                 <a href="/configure/${esc(a.id)}" target="_blank">${T(lang, "prospect-konfigurátor ▸")}</a>
                 ${
                   // ADR-0323 ② B: the curator preview with the copy editor (never on /mock/).
                   a.inputs.recipe
                     ? `<a href="/artifact/${esc(a.id)}/edit" target="_blank">${T(lang, "szöveg szerkesztése ▸")}</a>`
                     : ""
                 }
               </span>`
            : "";
          // ⛔ AZ AKTÍV KÉP-KAPU TELJES SORT KAP. A megtagadás doboza megnevezi a hibás
          // képeket ÉS indoklást kér — mérve, egy harmad-szélességű kártyában 1280 px-en is
          // egymás alá esett a mező és a gomb (a `mock-photo-gate-check` fogta meg, helyesen).
          // Nem stílus-részlet: a kártya, ami DÖNTÉST kér, kapja a legtöbb helyet.
          const gateOpen = !!photoGate && photoGate.artifactId === a.id;
          return `<article class="con-mk" id="a-${esc(a.id)}" data-mk-state="${esc(a.status)}"${
            gateOpen ? ' data-mk-gate="1"' : ""
          }>
            ${mockShotBox(a.id, shots.get(a.id) ?? { kind: "none" }, a.status, lang, links)}
            <div class="con-mk__hd">
              ${tplName ? `<b title="${esc(tplId)}">${esc(tplName)}</b>` : ""}
              <span class="con-mk__sub">${
                patternSummary(a.inputs as PatternInputs)
                  ? `${esc(patternSummary(a.inputs as PatternInputs))} · `
                  : ""
              }${esc(a.generatedAt.slice(0, 16).replace("T", " "))}</span>
              ${mockCreatorLine(a, activity, lang)}
              ${a.inputs.copyOrigin === "curator" ? curatorPill(a.inputs, lang) : copyEditPill(a.inputs, lang)}
            </div>
            <dl class="con-mk__facts">
              ${
                photos !== null
                  ? `<div><dt>${esc(mockInputLabel("photos", lang))}</dt><dd>${photos}</dd></div>`
                  : ""
              }
              ${
                heroScore !== null
                  ? `<div><dt>${esc(mockInputLabel("heroScore", lang))}</dt><dd>${heroScore}${
                      heroSubject ? `<span class="con-mk__u">${esc(heroSubject)}</span>` : ""
                    }</dd></div>`
                  : ""
              }
              ${tplId === WALK_TPL ? walkCardFact(walk.byArtifact.get(a.id) ?? null, lang) : ""}
              ${
                gateChips
                  ? `<div class="con-mk__wide"><dt>${T(lang, "Kapuk")}</dt><dd>${gateChips}</dd></div>`
                  : ""
              }
            </dl>
            ${factList}
            ${review ? mockReviewBlock(a.id, review, reviewOf(a.inputs), lang) : ""}
            ${a.status === "approved" ? mockDispatchBlock(a.id, review, d.dispatch ?? null, d.contacted === true, lang) : ""}
            ${noPhotos}
            ${gateOpen ? photoGateBox(photoGate!, a.id) : ""}
            <div class="con-mk__act">
              ${
                curated
                  ? dec
                    ? // ⛔ A DÖNTÉS SZAVA MAGYARUL (lead-page terv ⑧): eddig a nyers `reject`
                      // enum állt itt. A jegyzetben a `superseded_by:<uuid>` helyett a
                      // felülíró mock MEGNEVEZÉSE áll — egy uuid nem mond semmit a kurátornak.
                      `<span class="con-decision">${T(lang, "Döntés:")} <b>${esc(decisionLabel(dec.decision, lang))}</b>
                       ${dec.notes ? `— ${esc(decisionNote(dec.notes, d.artifacts, lang))}` : ""}
                       <span class="mut">(${esc(deciderName(dec.decidedBy, lang))}, ${esc(exactOf(dec.decidedAt))})</span></span>`
                    : ""
                  : `<span class="con-mk__decide" data-photo-gate-row="${esc(a.id)}">
                       <form method="post" action="/artifact/${esc(a.id)}/curate">
                         <input type="hidden" name="decision" value="approve">
                         <button class="ok" type="submit">${T(lang, "Jóváhagyás")}</button></form>
                       <form method="post" action="/artifact/${esc(a.id)}/curate">
                         <input type="hidden" name="decision" value="reject">
                         <button class="bad" type="submit">${T(lang, "Elutasítás")}</button></form>
                       <span class="pg-pre" data-photo-gate-pre="${esc(a.id)}" hidden></span>
                     </span>`
              }
              <button type="button" class="con-mk__more" data-mk-more="${esc(a.id)}"
                      aria-expanded="false" aria-controls="det-${esc(a.id)}">${T(lang, "Részletek ▾")}</button>
            </div>
            ${curated ? "" : `<script>${photoGatePreScript(d.id, a.id)}</script>`}
            <div class="con-mk__det" id="det-${esc(a.id)}" hidden>
              ${
                // ADR-0323 ① A: the hand edit of THIS mock's copy. Frozen once a prospect
                // link exists for it (§I) — the same line the AI rewrite draws.
                mockCopyEditBlock(a.id, a.inputs, prospects.some((p) => p.artifactId === a.id), lang)
              }
              ${namedMeta ? `<dl class="con-recipe">${namedMeta}</dl>` : ""}
              ${renderAiCost(a.inputs.aiUsage)}
              ${
                rawMeta
                  ? `<details class="con-rawmeta"><summary>${T(lang, "Fejlesztői adatok (nyers)")}</summary><pre>${esc(rawMeta)}</pre></details>`
                  : ""
              }
              ${
                a.status === "approved"
                  ? conversion && conversion.sourceArtifactId === a.id
                    ? convertedBlock(conversion)
                    : convertForm(d.id, a.id, convertModules, convertFromOrder)
                  : ""
              }
              ${
                deletable
                  ? // ⛔⛔ MÉRVE 2026-09-14: ez a szöveg `jsStr()` NÉLKÜL ment az egyszeres
                    // idézőjelbe. A magyar forrásban nincs aposztróf — A FORDÍTÁSBAN VAN:
                    // `en` „It hasn't been sent yet" · `it` „l'operazione". Mindkét nyelven a
                    // kezelő SyntaxError lett, tehát a `confirm()` SOHA nem futott le, és a
                    // jóváhagyott mock törlése MEGERŐSÍTÉS NÉLKÜL ment a szerverre (valódi
                    // böngészőben mérve: dialógus=0, JS-hiba=1, `defaultPrevented`=false).
                    // Pontosan az a hibaosztály, amiről a `jsStr()` docstringje és a
                    // `bookingViews.ts` kommentje is szól. Őr: scripts/dialog-fires-check.mts.
                    `<form method="post" action="/artifact/${esc(a.id)}/delete" style="margin-top:10px"
                           onsubmit="return confirm('${esc(
                             jsStr(
                               removesPreview
                                 ? T(lang, "Biztosan törlöd ezt a jóváhagyott mockot? Még nem küldtük ki. A privát ELŐNÉZET is megszűnik (oldal + hozzáférés). A művelet nem vonható vissza.")
                                 : T(lang, "Biztosan törlöd ezt a jóváhagyott mockot? Még nem küldtük ki, a művelet nem vonható vissza."),
                             ),
                           )}')">
                       <button class="bad small" type="submit">${T(lang, "Mock törlése")}</button>
                       <span class="mut small" style="margin-left:8px">${
                         removesPreview
                           ? T(lang, "a privát előnézet is törlődik")
                           : T(lang, "csak ki nem küldött mock törölhető")
                       }</span>
                     </form>`
                  : ""
              }
            </div>
          </article>`;
  };

  // mock-cards ⑥: az elutasított mock a RÁCSBAN marad (halványan, hátul), nem külön
  // kinyitható csoportban. ⛔ Három 403 px-es kártyánál egy külön blokk több helyet vinne,
  // mint amennyit spórol — a korábbi `<details>` a teljes szélességű paneleknek szólt.
  const rejected = d.artifacts.filter((a) => a.status === "rejected");
  const active = d.artifacts.filter((a) => a.status !== "rejected");
  // ⚠️ ITT születnek, nem lentebb: az összehasonlító tábla (terv ④) és a munkamenet-sáv
  // (terv ①) is olvassa őket. A deklaráció korábban a fejléc-blokknál állt, és a tábla
  // ELŐTTE hivatkozott rá — a fordító ezt átengedte, a lap viszont futásidőben elszállt
  // („Cannot access 'latestMock' before initialization"). A KÉPERNYŐKÉP fogta meg, nem a tsc.
  const latestMock = active[0] ?? d.artifacts[0];
  /** A leadhez tartozó JÓVÁHAGYOTT mock (0064 óta legfeljebb egy) — ez dönti el, hogy a
   *  megkeresés kimehet-e, ezért a sáv akkor is kimondja, ha nem ez a legutóbbi. */
  const approvedMock = d.artifacts.find((a) => a.status === "approved");
  /** The header pill's mock — the SAME summary the lead-list MOCK cell prints
   *  (`summariseMocks`), so list and page cannot disagree about one lead. */
  const mockSummary = summariseMocks(d.artifacts);
  /**
   * ÖSSZEHASONLÍTÓ MOCK-TÁBLA — jóváhagyott terv ④
   * (`assets/design-refs/console/lead-page/`, tulajdonosi döntés 2026-09-14).
   *
   * ⛔ MIÉRT (Elek FK-003b): öt artefaktum-kártya viselhette UGYANAZT a címet, ha azonos
   * sablon/skin készítette — a kártyák nem mondták meg, miben KÜLÖNBÖZNEK, pedig a
   * kurátor pont azt választja. A táblában ami közös, az egy oszlopban ismétlődik; ami
   * különbözik (készült · sablon/arculat · képszám · nyitókép · állapot), az egymás alatt
   * áll és összevethető. „Öt egyforma sor" így SZERKEZETILEG lehetetlen.
   *
   * ⚠️ A táblázat a DÖNTÉST szolgálja, nem váltja ki a műveleteket: a jóváhagyás /
   * elutasítás / konvertálás / törlés a kártyákon marad, változatlan űrlapokkal — egy
   * táblába tömörítve a megerősítő párbeszédek és a fotó-kapu doboza elveszne.
   */
  const compareRows = d.artifacts
    .map((a) => {
      const tpl = typeof a.inputs.template === "string" ? a.inputs.template : "";
      const tplName = tpl ? (TEMPLATES[tpl]?.label.split(/[—:(]/)[0] ?? tpl).trim() : "—";
      const skin = typeof a.inputs.skin === "string" ? a.inputs.skin.replace(/-/g, " ") : "";
      const photos = typeof a.inputs.photos === "number" ? String(a.inputs.photos) : "—";
      const subject = typeof a.inputs.heroSubject === "string" ? a.inputs.heroSubject : "";
      const score = typeof a.inputs.heroScore === "number" ? a.inputs.heroScore : null;
      const dec = a.decisions[0];
      return `<tr${a.id === latestMock?.id ? ' class="cur"' : ""}>
        <td data-l="${T(lang, "Készült")}"><a href="#a-${esc(a.id)}">${esc(dayOf(a.generatedAt))}</a>
          <span class="why">${esc(exactOf(a.generatedAt).slice(11))}</span></td>
        <td data-l="${T(lang, "Sablon / arculat")}">${esc(tplName)}${skin ? `<span class="why">${esc(skin)}</span>` : ""}</td>
        <td data-l="${T(lang, "Kép")}" class="num">${esc(photos)}</td>
        <td data-l="${T(lang, "Nyitókép")}">${
          // ⛔ Raw enum leaked to the operator: this cell printed `pool_garden` while
          // the card three rows below already said „kert / terasz" — the dictionary
          // (heroSubjectLabel) existed, this table just did not use it. Caught by
          // outreach-row-truth-check Z5 on the live corpus (2026-09-16).
          subject ? esc(heroSubjectLabel(subject, lang)) : `<span class="mut">—</span>`
        }${
          score != null ? `<span class="why">${T(lang, "{n} pont", { n: String(score) })}</span>` : ""
        }</td>
        <td data-l="${T(lang, "Állapot")}"><span class="pill ${esc(a.status)}">${esc(mockStatusLabel(a.status, lang))}</span>${
          a.id === latestMock?.id ? `<span class="why">${T(lang, "ez a legfrissebb")}</span>` : ""
        }</td>
        <td data-l="${T(lang, "Döntés")}">${
          dec
            ? `${esc(dec.notes ? decisionNote(dec.notes, d.artifacts, lang) : decisionLabel(dec.decision, lang))}
               <span class="why">${esc(deciderName(dec.decidedBy, lang))} · ${esc(exactOf(dec.decidedAt))}</span>`
            : `<span class="mut">${T(lang, "még nincs döntés")}</span>`
        }</td>
      </tr>`;
    })
    .join("");
  const compareTable = d.artifacts.length > 1
    ? // Folded by default (owner request, 2026-10-03): with 17 mocks the table pushed the
      // cards — where the actions live — a full screen down. One click opens it; no JS.
      `<details class="panel" data-cit-mockcompare="1">
         <summary style="cursor:pointer"><h2 style="display:inline">${T(lang, "Mock-artefaktumok — mi a különbség köztük?")}</h2>
           <span class="small mut">(${T(lang, "{n} sor", { n: String(d.artifacts.length) })})</span></summary>
         <div class="tblwrap" style="margin-top:10px"><table class="con-arttbl">
           <thead><tr>
             <th>${T(lang, "Készült")}</th><th>${T(lang, "Sablon / arculat")}</th>
             <th class="num">${T(lang, "Kép")}</th><th>${T(lang, "Nyitókép")}</th>
             <th>${T(lang, "Állapot")}</th><th>${T(lang, "Döntés")}</th>
           </tr></thead>
           <tbody>${compareRows}</tbody>
         </table></div>
         <p class="small mut" style="margin:10px 0 0">${T(
           lang,
           "A sorok a KÜLÖNBSÉGET mutatják (készült · sablon · képszám · nyitókép) — azonos sablonból készült mockok így sem olvadnak össze. A dátumra koppintva a mock saját kártyájához ugrasz, ahol a műveletek vannak.",
         )}</p>
       </details>`
    : "";
  /**
   * A KÁRTYA-RÁCS — jóváhagyott terv (`assets/design-refs/console/mock-cards/`, 2026-09-20).
   *
   * ⑤ Egy sorban annyi kártya, amennyi fér (asztalin három, 390 px-en egy); ⑥ az elutasított
   * kártyák halványan, a sor végén. A rendezés az `active` (dátum szerint csökkenő) után
   * fűzi az elutasítottakat — így a kurátor elé az kerül, amiről dönteni kell.
   *
   * A kinyitó-szkript EGY példányban ül a rács mellett (nem kártyánként): eseményt a
   * dokumentumon fog, így az egyszerre tíz kártyás lead sem kap tíz kezelőt.
   */
  const mockGridScript = `(function(){
    document.addEventListener('click',function(e){
      // H-2: the fact badge opens ITS card's list (one handler for the whole grid)
      var f=e.target.closest('[data-mk-flist]');
      if(f){
        var l=document.getElementById(f.getAttribute('data-mk-flist')); if(!l) return;
        var on=l.hidden; l.hidden=!on;
        f.setAttribute('aria-expanded',String(on));
        var ar=f.querySelector('span[aria-hidden]'); if(ar) ar.textContent=on?'▴':'▾';
        return;
      }
      var b=e.target.closest('[data-mk-more]'); if(!b) return;
      var card=b.closest('.con-mk'); if(!card) return;
      var det=card.querySelector('.con-mk__det'); if(!det) return;
      var open=card.getAttribute('data-mk-open')==='1';
      card.setAttribute('data-mk-open',open?'0':'1');
      det.hidden=open;
      b.setAttribute('aria-expanded',String(!open));
      b.textContent=open?'${jsStr(T(lang, "Részletek ▾"))}':'${jsStr(T(lang, "Bezárom ▴"))}';
    });
  })();`;
  /**
   * A KÁRTYA MAGÁTÓL FRISSÜL, amikor a képe elkészül (ADR-0203).
   *
   * ⛔ A `shot-state` végpont 2026-09-13 óta létezik, és a kommentje azt ígérte, hogy
   * „a kártya teljes lap-újratöltés nélkül tudja követni" a rendert — a KLIENS-OLDAL
   * viszont soha nem íródott meg. A kurátor így F5 nélkül sosem látta meg a kész képet:
   * az ígéret a kódban állt, a viselkedés nem. Most a kártya helyben cserél: a „készül…"
   * doboz helyére bekerül a kép, a lap többi része (nyitott panelek, görgetés, a most
   * kapott visszajelzés) érintetlen marad.
   *
   * ⛔⛔ EGY KÉRÉS, NEM KÁRTYÁNKÉNT EGY. Az első változat artefaktumonként kérdezett:
   * 19 mocknál 19 fetch háromszor percenként — a lap így SOHA nem ért el `networkidle`-t,
   * és a `button-weight-check` 390 px-en „HTTP nincs válasz"-ra futott. A köteges végpont
   * (`/lead/:id/shot-states`) egy kérdés, egy válasz.
   *
   * ⛔⛔ ÉS NINCS ÚJRATÖLTÉS. Az első változat bukásnál `location.replace()`-t hívt, hogy
   * a szerver fogalmazza meg az OKOT — ez viszont a betöltés közepén is lecserélte a lapot,
   * vagyis megtörte a navigációt (ugyanaz a mért bukás). Az ok most a válaszban utazik,
   * a doboz pedig helyben mondja ki — a lap nem rándul meg a kurátor alatt.
   */
  const shotPollScript = `(function(){
    var PERIOD=3000, DEADLINE=Date.now()+15*60*1000,
        ALT=${jsonForScript(T(lang, "A mock nyitóképernyője"))},
        NOSHOT=${jsonForScript(T(lang, "Nincs pillanatkép"))},
        RETRY=${jsonForScript(T(lang, "Újra"))};
    function pending(){
      return Array.prototype.slice.call(document.querySelectorAll('[data-mk-shot]')).filter(function(b){
        var s=b.getAttribute('data-shot-state'); return s==='none'||s==='running';
      });
    }
    function paint(box){
      var img=document.createElement('img');
      img.src='/artifact/'+box.getAttribute('data-mk-shot')+'/shot.jpg';
      img.alt=ALT; img.loading='lazy';
      var why=box.querySelector('.con-mk__why');
      if(why){ why.replaceWith(img); } else { box.appendChild(img); }
      box.classList.remove('is-empty');
      box.setAttribute('data-shot-state','ready');
    }
    function fail(box, reason){
      var id=box.getAttribute('data-mk-shot');
      var why=box.querySelector('.con-mk__why');
      if(!why){ why=document.createElement('span'); why.className='con-mk__why'; box.appendChild(why); }
      why.textContent='';
      var b=document.createElement('b'); b.textContent=NOSHOT; why.appendChild(b);
      why.appendChild(document.createTextNode(' '+(reason||'')));
      var f=document.createElement('form'); f.method='post'; f.action='/artifact/'+id+'/shot';
      var btn=document.createElement('button'); btn.type='submit'; btn.className='con-mk__ask';
      btn.textContent=RETRY; f.appendChild(btn); why.appendChild(f);
      box.setAttribute('data-shot-state','failed');
    }
    function tick(){
      if(Date.now()>DEADLINE) return;
      if(!pending().length) return;             // mind megvan — a ciklus leáll magától
      if(document.hidden) return setTimeout(tick,PERIOD);
      fetch('/lead/${jsStr(d.id)}/shot-states',{credentials:'same-origin'})
        .then(function(r){ return r.json(); })
        .then(function(map){
          pending().forEach(function(box){
            var s=map && map[box.getAttribute('data-mk-shot')];
            if(!s) return;
            if(s.kind==='ready') paint(box);
            else if(s.kind==='failed') fail(box, s.reason);
          });
        })
        .catch(function(){})
        .then(function(){ setTimeout(tick,PERIOD); });
    }
    setTimeout(tick,PERIOD);
  })();`;
  const artifacts = d.artifacts.length
    ? `${compareTable}
       <div class="con-mkgrid" data-cit-mockcards="1">${[...active, ...rejected]
         .map(renderArtifact)
         .join("")}</div>
       <script>${mockGridScript}${shotPollScript}${mockCopyEditScript()}</script>`
    : `<div class="panel"><p class="mut">${T(lang, "Még nincs generált mock ehhez a leadhez.")}</p></div>`;

  // IDENTITY BAND — everything the operator must know BEFORE choosing a tab: who is this,
  // where does the lead stand (a munkamenet-sáv), mennyire megbízható az adat, milyen
  // állapotban a mock/megkeresés, és a sima elérhetőségi tények.
  // A mock TÉNYLEGES nyitóképe (a pillanatkép első fotója) — a Fotók fül ezt jelöli meg,
  // nem az élő lista első elemét (lásd leadPhotosPanel).
  const latestMockHeroUrl = ((latestMock?.inputs ?? {}) as { siteData?: { photos?: { url?: string }[] } })
    .siteData?.photos?.[0]?.url;
  const sentCount = prospects.filter((p) => p.sentAt).length;
  const head = (d.raw ?? {}) as {
    country?: string;
    city?: string;
    website?: string;
    phone?: string;
    email?: string;
    otherEmails?: string[];
  };
  // The primary is THE address (mailto); the further ones only count, their list in the title.
  const moreEmails = leadEmails(head).slice(1);
  /**
   * The identity line under the name: WHERE the place is, then WHICH scrape area brought
   * it in — and the second one NAMES ITSELF.
   *
   * ⛔ It used to be `[head.city, d.region].join(" · ")`, i.e. two unlabelled values with
   * a separator between them, which reads as a geographic hierarchy: "Balatonlelle ·
   * balaton-north" states that a SOUTH-shore town is on the north shore. The area is not
   * geography (ADR-0143 ②) — 529 of 595 leads share one area name — so it may not sit in
   * the line that answers "where is this place" without saying what it is. The word comes
   * from `columnLabel("region")`, so the header and the list column cannot be renamed apart.
   *
   * ⚠️ HTML, not `esc()`-ed as a whole: the unclassified state carries its own tooltip
   * (the scrape key, as diagnostics). Each part is escaped where it is built.
   */
  const subtitleHtml = [
    head.city ? esc(head.city) : "",
    `<span data-cit-area="${d.regionKnown ? "1" : "0"}" title="${esc(columnMeaning("region", lang))}">${esc(columnLabel("region", lang))}: ${areaValueHtml(d, lang)}</span>`,
  ]
    .filter(Boolean)
    .join(" · ");
  /**
   * ÉLŐ SÁV A FEJLÉC ALATT — jóváhagyott „A" változat (2026-09-11, tulaj):
   * `assets/design-refs/console/gen-running/`.
   *
   * A hely a lényeg: a futás-jelzés eddig a 3014 px-es lap alsó ötödében ült, ahol a
   * kurátor nem néz. Ugyanez a sáv viszi a bukást is — egy helyen mondja el, hogy
   * ELINDULT, hogy MENNYI IDEJE fut, és hogy MIÉRT állt le.
   *
   * ⛔⛔ A HALADÓ CSÍK KIVEZETVE (FK-003b L03, mérve 2026-09-13, jóváhagyott „A" terv).
   * A régi `.con-runbar__track/__fill` fix **34%**-os kitöltést animált végtelenítve —
   * SEMMILYEN adathoz nem kötve. Mérve: a csík mindkét felvételen teljesen üres,
   * egyenletes szürke volt, és a 0:00→0:01 teljes pixeldiff KIZÁRÓLAG az eltelt-idő
   * szövegére szorítkozott. Vagyis egy „haladást" mutató elem, ami sosem haladt.
   * Helyette VALÓS jel áll ott: a motor által jelentett szakasz neve (`onStage`), több
   * sablonnál pedig az elkészültek száma. ⚠️ Százalékot szándékosan NEM írunk: a
   * szakaszok hossza erősen egyenetlen (az AI-hívás a futásidő zöme), tehát egy arányos
   * csík a hátralévő időről hazudna — az eltelt idő önmagában őszintébb.
   */
  const multi = (gen.total ?? 0) > 1;
  const progress = multi
    ? T(lang, "{done}/{total} mock kész", { done: String(gen.done ?? 0), total: String(gen.total ?? 0) })
    : gen.stage
      ? `${stageLabel(gen.stage, lang, gen.curated)}…`
      : "";
  /**
   * ⭐ A LEZÁRÓ SOR (FK-003b L06). Eddig a futás VÉGÉT semmi nem mondta ki: a sáv
   * egyszerűen eltűnt — se „kész", se időtartam, se link az eredményhez. A háttérmunka
   * NEGYEDIK tartozása ez. A sor MEGMARAD (az outcome TTL-jéig), tehát a kurátor akkor
   * is megtudja, hogy kész, ha közben máshol járt.
   */
  const runBand = gen.running
    ? `<div class="con-runbar">
         <span class="con-run-pill"><span class="dot"></span><b>${gen.queued ? T(lang, "Mock generálása sorban vár") : T(lang, "Mock generálása fut")}</b></span>
         <span class="con-run-t" data-cit-elapsed="${gen.startedAt ?? ""}">0:00</span>
         ${progress ? `<span class="con-run-stage">${esc(progress)}</span>` : ""}
         <span class="con-runbar__mut">${gen.queued ? T(lang, "a dolgozó hamarosan indítja — a lap magától frissül") : T(lang, "~1-2 perc — a lap magától frissül")}</span>
       </div>`
    : gen.outcome && !gen.outcome.ok
      ? `<div class="con-runbar bad">${ic("alert", 15)}<span>${esc(gen.outcome.message)}</span>${
          gen.outcome.durationMs
            ? `<span class="con-runbar__mut">${T(lang, "{d} után", { d: mmss(gen.outcome.durationMs) })}</span>`
            : ""
        }</div>`
      : gen.outcome && gen.outcome.ok
        ? `<div class="con-runbar done" data-gen-done>${ic("check", 16)}<b>${esc(gen.outcome.message)}</b>${
            gen.outcome.durationMs
              ? `<span class="con-done__dur">${T(lang, "{d} alatt", { d: mmss(gen.outcome.durationMs) })}</span>`
              : ""
          }${
            gen.outcome.artifactId
              ? `<a href="/mock/${esc(gen.outcome.artifactId)}" target="_blank" rel="noopener">${T(lang, "Megnézem a mockot")}</a>`
              : `<a href="#mockok">${T(lang, "A lead mockjai")}</a>`
          }<button type="button" class="con-done__x" data-gen-dismiss aria-label="${T(lang, "Elrejtem")}">×</button></div>`
        : "";
  const heroPanel = `
    <div class="con-lhead">
      <div class="con-lhead__band">
        <div class="con-lhead__mark" aria-hidden="true">${esc(initials(d.name))}</div>
        <div class="con-lhead__id">
          <h1>${esc(d.name)}</h1>
          ${subtitleHtml ? `<div class="con-lhead__sub">${subtitleHtml}</div>` : ""}
        </div>
      </div>
      ${runBand}
      ${workflowBand(d, latestMock, approvedMock, prospects, orders, payments, gen, lang, conversion !== null || payments.some((p) => p.paidAt), client?.kind === "trial")}
      ${trustLine(d, lang)}
      <!-- ⛔ GÉPI TÉNY-HORGONY: VAN-E jóváhagyott mock. A látható felirat az ÁLLAPOTOT
           mondja (mock: generated/approved), és csak eltéréskor teszi hozzá külön
           jelöléssel, hogy van jóváhagyott — egy szövegre mérő forgatókönyv ezért hol
           ezt, hol azt találná. A TÉNY viszont mindig ugyanitt áll, 1/0-val: erre lehet
           mérni park-zajtól függetlenül (Elek FK-004, 2026-09-12). -->
      <div class="con-lhead__pills" data-cit-approved="${approvedMock ? "1" : "0"}">
        ${d.lifecycle === "disqualified" ? disqualifiedBadge() : qualBadge(d.qualification)}
        ${
          // ⛔ A futó újragenerálás alatt a pirula NEM mondhat „approved"-ot: az a mock
          // épp készül, és a fejléc egy két perce meghaladott állapotot állítana (§B.17).
          //
          // A `data-cit-mockstate` GÉPI horog: a felirat fordítható és átfogalmazható, az
          // ÁLLAPOT nem. Az Elek-forgatókönyv ezen méri, hogy futás közben tényleg nincs
          // „approved" a fejlécben — szövegre mérve az állítás az első átfogalmazásnál
          // elcsúszna, és a zöld semmit nem bizonyítana.
          gen.running
            ? `<span class="pill generated con-run-pill" data-cit-mockstate="running"><span class="dot"></span>${T(lang, "mock: generálás fut")}
                 <b class="con-run-t" data-cit-elapsed="${gen.startedAt ?? ""}">0:00</b></span>`
            : mockSummary
              ? // ⛔ A SZÓ a közös regiszterből (`mockStatusLabel`), nem a nyers enumból:
                // a lista „jóváhagyva"-t ír, a fejléc nem mondhat „approved"-ot ugyanarról
                // az állapotról (tulajdonosi döntés, 2026-09-14). A GÉPI horog
                // (`data-cit-mockstate`) változatlanul a nyers érték — arra mérnek a
                // forgatókönyvek, és azt egy átfogalmazás nem mozdítja.
                // ⛔ Az ÁLLAPOT a LEGERŐSEBB mocké, nem a legutóbbié (tulaj, 2026-10-04):
                // ugyanaz a függvény, ami a lista MOCK celláját adja — Boróka ház
                // (1 jóváhagyott + 2 újabb elutasított) a listán „jóváhagyva”, itt
                // „elutasítva” volt. A többi mock a title-ben („3 mockból: …”).
                `<span class="pill ${esc(mockSummary.shown.status)}" data-cit-mockstate="${esc(mockSummary.shown.status)}"${mockBreakdownTitle(mockSummary.byStatus, lang)}>mock: ${esc(mockStatusLabel(mockSummary.shown.status, lang))}</span>`
              : `<span class="pill" data-cit-mockstate="none">${T(lang, "nincs mock")}</span>`
        }
        ${
          // ⛔ A megkeresés a JÓVÁHAGYOTT mock alapján mehet ki — ezt a sáv mindig kimondja
          // (Elek FK-004, 2026-09-12: egy újabb generálás eltakarta a meglévő jóváhagyottat).
          // 2026-10-04 óta a pirula maga a legerősebb állapotot írja, tehát jóváhagyott mock
          // mellett „mock: jóváhagyva”-t — a külön jelölés így CSAK futó generálás alatt kell,
          // amikor a pirula „mock: generálás fut”-ot mond.
          // ⚠️ A felirat szándékosan NEM tartalmazza a „mock: approved" alakot: arra a
          // generálás-közbeni forgatókönyv NEM-látható állítást mér.
          approvedMock && (gen.running || mockSummary?.shown.status !== "approved")
            ? `<span class="pill approved" data-cit-approved-shown="1">${T(lang, "van jóváhagyott mock")}</span>`
            : ""
        }
        ${
          // ⛔ THE HEADER MUST COUNT WHAT HAPPENED (Elek FK-004 ②). It used to go green
          // and say "· kiküldve" as soon as ONE prospect row carried a sent stamp, so a
          // lead with 2 rows and 1 sent mail read as "2 megkeresés · kiküldve" — the
          // screen claimed twice the outreach that actually left the building (§B.17).
          // A partial state is now named with its numbers and stays NEUTRAL: green is
          // reserved for "every one of them went out".
          // ⛔ ÉS MONDJA MEG, MIT SZÁMOL (Elek FK-004 Z3). A „4 megkeresés · ebből 1 ment
          // ki" két ki nem mondott dolgot rejtett: hogy a 4 nem négy megkeresés, hanem
          // négy KÖVETETT LINK ugyanahhoz a leadhez (a hideg levél cím-szintű egy-lövés,
          // ADR-0122), és hogy a „ment ki" BÁRMELY csatornát jelenti, nem az e-mailt.
          prospects.length
            ? `<span class="pill${sentCount === prospects.length ? " approved" : ""}">${
                sentCount === 0
                  ? T(lang, "{n} követett link · még egyik sem ment ki", { n: prospects.length })
                  : sentCount === prospects.length
                    ? T(lang, "{n} követett link · mind kiküldve (valamelyik csatornán)", { n: prospects.length })
                    : T(lang, "{n} követett link · ebből {s} ment ki (bármely csatornán)", { n: prospects.length, s: sentCount })
              }</span>`
            : `<span class="pill">${T(lang, "nincs megkeresés")}</span>`
        }
        ${helpLink("console.lead")}
      </div>
      <dl class="con-lead-facts">
        <div><dt>${T(lang, "Ország")}</dt><dd>${normalizeCountry(head.country) ? esc(normalizeCountry(head.country)!) : `<span class="mut">–</span>`}</dd></div>
        <div><dt>${T(lang, "Város")}</dt><dd>${head.city ? esc(head.city) : `<span class="mut">–</span>`}</dd></div>
        ${
          // ⛔ NOT "Régió", and NOT the raw key — the label, the meaning and the
          // unclassified state all come from the SAME source as the list column
          // (`columnLabel`/`columnMeaning`/`areaValueHtml`), so the two screens cannot
          // disagree about what this value is. Under "Régió" the operator read it as the
          // lead's own geography: a Balatonlelle lead (SOUTH shore) had "balaton-north"
          // on its page — the exact claim ADR-0143 ① retired at the source, which never
          // reached here because the page never looked at `region.label` (Elek FK-003b L15).
          // `data-fact="region"` + `data-area-known` are MACHINE anchors (like the list's
          // `data-col`): the guard must not have to match on the Hungarian label, or a
          // rename would silently take the assertion with it.
          `<div data-fact="region" data-area-known="${d.regionKnown ? "1" : "0"}"><dt title="${esc(columnMeaning("region", lang))}">${esc(columnLabel("region", lang))}</dt><dd>${areaValueHtml(d, lang)}</dd></div>`
        }
        <div><dt>${T(lang, "Cím")}</dt><dd>${d.address ? esc(d.address) : `<span class="mut">–</span>`}</dd></div>
        <div><dt>Honlap</dt><dd>${
          head.website
            ? `<a href="${esc(head.website)}" target="_blank" rel="noopener" class="con-src">${esc(hostOf(head.website))}${ic("external", 13)}</a>`
            : `<span class="mut">nincs</span>`
        }</dd></div>
        <div><dt>Telefon</dt><dd>${
          head.phone ? `<a href="tel:${esc(head.phone.replace(/\s/g, ""))}">${esc(head.phone)}</a>` : `<span class="mut">–</span>`
        }</dd></div>
        <div><dt>E-mail</dt><dd>${
          head.email
            ? `<a href="mailto:${esc(head.email)}">${esc(head.email)}</a>${
                moreEmails.length
                  ? ` <span class="pill con-band-more" title="${esc(moreEmails.join(", "))}">+${moreEmails.length}</span>`
                  : ""
              }`
            : `<span class="mut">–</span>`
        }</dd></div>
      </dl>
    </div>`;
/**
 * THE GENERATED SELLING COPY, READABLE IN THE CONSOLE (approved plan 2026-08-31 —
 * assets/design-refs/console/copy-panel.html + README.md).
 *
 * WHY: until now the copy existed only inside the rendered mock file, so the only way to
 * see what the engine had written was to open the page. That is how "Fenyőillatú csend a
 * tető alatt" could go out as a cold acquisition asset for a property whose own listing
 * advertises a playground, a garden and a private car park: there was nowhere to notice it.
 *
 * The panel therefore does not just PRINT the copy — it sets it against what the property's
 * own verified listing says it offers, because the failure was never what the copy said,
 * it was what the copy left out. The "not mentioned" chips write into the existing
 * curator-prompt box below, so noticing and acting are one gesture.
 */

/**
 * NYITÓKÉP-VÁLASZTÓ SÁV — jóváhagyott terv "A" változata
 * (assets/design-refs/console/hero-override/README.md).
 *
 * A motor ítélete javaslat; a döntés az emberé. A sáv ott ül, ahol a kurátor a mockot
 * bírálja: nagy aktuális nyitókép + a többi kép alkalmasság szerint, mindegyiken a
 * PONTSZÁM — mert a puszta sorrend nem mondja meg, MIÉRT az lett a nyitókép.
 */
function heroPickStrip(
  a: ArtifactView,
  ctx: { leadId: string; scores: LeadDetail["heroScores"]; pin: LeadDetail["heroPin"] },
  lang: string,
): string {
  const inputs = a.inputs as { siteData?: { photos?: { url?: string }[] } };
  const photos = (inputs.siteData?.photos ?? []).map((p) => p.url ?? "").filter(Boolean).slice(0, 16);
  if (photos.length < 2) return "";
  const key = (u: string): string => {
    const q = u.indexOf("?");
    return (q === -1 ? u : u.slice(0, q)).toLowerCase();
  };
  const sc = (u: string): { subject: string; score: number; reason: string } | undefined => ctx.scores[key(u)];
  const heroUrl = photos[0]!;
  const heroSc = sc(heroUrl);
  const pinned = Boolean(ctx.pin && key(ctx.pin.url) === key(heroUrl));
  // Alkalmasság szerint, de az EREDETI sorrend a holtverseny-döntő — ugyanaz a szabály,
  // mint a motorban (heroPick.orderPhotosForHero), hogy a panel ne más világot mutasson.
  const rest = photos
    .slice(1)
    .map((u, i) => ({ u, i, s: sc(u)?.score ?? 50 }))
    .sort((x, y) => y.s - x.s || x.i - y.i);

  const thumb = (u: string): string => {
    const v = sc(u);
    const low = v ? v.score < 55 : false;
    // ⛔ Amit a renderelő ELDOB (ADR-0116: más cég reklámbannere), azt a választó sem
    // kínálhatja fel. A bélyeg LÁTSZIK — a néma eltüntetés „nem is volt ott"-nak
    // olvasódna —, de a gombja tiltott, és a csempe kimondja, miért. Eddig a kattintás
    // egy hazug hibába futott: „ez a kép nincs benne ebben a mockban".
    if (isNeverShownSubject(v?.subject)) {
      return `<span class="hp-alt is-excluded" data-key="${esc(key(u))}"
          title="${esc(v ? `${v.subject} · ${v.reason}` : "")}">
          <img src="${esc(proxiedPhotoUrl(u))}" alt="" loading="lazy">
          <span class="hp-sc low">${v ? v.score : "?"}</span>
          <span class="hp-subj">${T(lang, "kizárva: {subject} — nem kerül a lapra", {
            subject: esc(heroSubjectLabel(v!.subject, lang)),
          })}</span>
          <span class="hp-dead" hidden></span>
        </span>`;
    }
    return `<button type="submit" name="url" value="${esc(u)}" class="hp-alt" data-key="${esc(key(u))}"
        data-score="${v ? v.score : ""}" data-subject="${esc(v?.subject ?? "")}" data-reason="${esc(v?.reason ?? "")}"
        title="${esc(v ? `${v.subject} · ${v.score}/100 — ${v.reason}` : T(lang, "Erről a képről nincs ítéletünk."))}">
        <img src="${esc(proxiedPhotoUrl(u))}" alt="" loading="lazy">
        <span class="hp-sc${low ? " low" : ""}">${v ? v.score : "?"}</span>
        <span class="hp-subj">${esc(v ? heroSubjectLabel(v.subject, lang) : T(lang, "nem ítélt"))}</span>
        <span class="hp-dead" hidden></span>
      </button>`;
  };

  return `<div class="hp-wrap">
      ${
        pinned
          ? `<div class="hp-note">
               <span>${T(lang, "Kézi nyitókép — {who} választotta. A mock már ezzel van renderelve.", { who: esc(ctx.pin?.actor ?? "") })}</span>
               <form method="post" action="/lead/${esc(ctx.leadId)}/hero" style="margin:0">
                 <input type="hidden" name="artifactId" value="${esc(a.id)}">
                 <button type="submit" name="url" value="" class="hp-undo"
                   onsubmit-guard="1">${T(lang, "Vissza a gépi választásra")}</button>
               </form>
             </div>`
          : ""
      }
      <form method="post" action="/lead/${esc(ctx.leadId)}/hero" class="hp-form" id="hp-form"
        onsubmit="${esc(`this.classList.add('busy');var s=document.getElementById('hp-busy');if(s)s.hidden=false`)}">
        <input type="hidden" name="artifactId" value="${esc(a.id)}">
        <div class="hp-row">
          <figure class="hp-cur" data-key="${esc(key(heroUrl))}">
            <span class="hp-tag">${T(lang, "NYITÓKÉP")}</span>
            <img src="${esc(proxiedPhotoUrl(heroUrl))}" alt="" loading="lazy">
            <figcaption>${
              heroSc
                ? `${esc(heroSubjectLabel(heroSc.subject, lang))} · ${heroSc.score}/100 — ${esc(heroSc.reason)}`
                : T(lang, "Erről a képről nincs ítéletünk — a mock kurátor-sorban marad.")
            }</figcaption>
            <p class="hp-dead" hidden></p>
          </figure>
          <div>
            <div class="hp-alts">${rest.map((r) => thumb(r.u)).join("")}</div>
            <p class="cp-hint" id="hp-hint">${T(lang, "A képek nyitókép-alkalmasság szerint. Kattints, ha mást akarsz a lap tetejére — a mock azonnal újrarenderelődik.")}</p>
            <p class="cp-hint" id="hp-busy" hidden>${T(lang, "Újrarenderelem a mockot az új nyitóképpel…")}</p>
          </div>
        </div>
      </form>
      <div id="hp-dead-sum" class="hp-deadsum" hidden></div>
      <div id="hp-warn"></div>
      <script>${heroPickScript(lang)}</script>
      <script>${photoHealthScript(ctx.leadId, a.id, lang)}</script>
    </div>`;
}

/**
 * A CSEMPÉK ALÁ ÍRJA, MIÉRT NEM TÖLTHETŐ BE A KÉP — és összegzi, mit jelent ez a
 * kiszállított lapra nézve (FK-003b ①).
 *
 * ⛔ A „nem ítélt" nem magyarázat: az a VERDIKT hiányáról szól. A kurátor viszont azt
 * látta, hogy a csempe üres, és semmi nem mondta meg neki, hogy a portál letörölte a
 * fotót — azt sem, hogy emiatt a LEADNEK kiküldött lapon is törött lesz. Ez a szkript
 * a két állítást szétválasztva teszi ki: a verdikt marad a helyén, a betöltési hiba
 * saját sort kap.
 *
 * Aszinkron, mert a lap-render nem várhat 16 hálózati kérésre; a proxy ugyanabból a
 * cache-ből dolgozik, tehát mire a bélyegek betöltenek, a válasz általában már kész.
 */
function photoHealthScript(leadId: string, artifactId: string, lang: string): string {
  const sum1 = jsStr(
    T(lang, "1 kép forrása nem érhető el — ez a kép a LEADNEK kiküldött lapon is törött lesz."),
  );
  const sumN = jsStr(
    T(lang, "{n} kép forrása nem érhető el — ezek a képek a LEADNEK kiküldött lapon is törötten jelennek meg."),
  );
  return `(function () {
    fetch('/lead/${jsStr(leadId)}/photo-health?a=${jsStr(artifactId)}')
      .then(function (r) { return r.json(); })
      .then(function (d) {
        (d.photos || []).forEach(function (p) {
          if (p.ok) return;
          document.querySelectorAll('[data-key="' + p.key.replace(/"/g, '\\\\"') + '"] .hp-dead')
            .forEach(function (el) { el.hidden = false; el.textContent = p.reason; });
        });
        // ⛔ AZ ÖSSZEGZŐ MONDAT a KISZÁLLÍTOTT lapról állít valamit, ezért a RENDERELT
        // mock mérését írja ki — nem a csempék (bemeneti) listáját. A kettő eddig
        // csak véletlenül esett egybe.
        var r = d.rendered || {};
        var dead = (r.broken || []).length;
        var box = document.getElementById('hp-dead-sum');
        if (box && dead) {
          box.hidden = false;
          box.textContent = dead === 1 ? '${sum1}' : '${sumN}'.replace('{n}', String(dead));
        }
        // A KÉPERNYŐ KATTINTÁS ELŐTT MONDJA KI: a Jóváhagyás gomb mellé kerül, hogy
        // ez a mock a kapuba fog futni. (A garancia a szerver-oldali kapu; ez azért
        // van, hogy a kurátor ne egy visszautasításból tudja meg.)
        var pre = document.querySelector('[data-photo-gate-pre="${jsStr(artifactId)}"]');
        if (pre && r.blocks) {
          pre.hidden = false;
          pre.textContent = r.sentence || '';
        }
      })
      .catch(function () { /* a hiányzó egészség-adat nem tehet tönkre egy működő panelt */ });
  })();`;
}

/**
 * A KURÁTOR A KATTINTÁS ELŐTT TUDJA MEG, hogy ez a mock a kép-kapuba fog futni
 * (ADR-0131). Ugyanaz a végpont, tehát ugyanaz a mérés, mint amit a kapu használ —
 * egy felirat, ami MÁS forrásból dolgozna, mint a döntés, előbb-utóbb mást mondana.
 *
 * ⚠️ Ez kényelem, NEM garancia: a garancia a szerver-oldali kapu, ami JS nélkül is
 * áll. Ha ez a kérés elhasal, a kurátor a megtagadás képernyőjén tudja meg.
 */
function photoGatePreScript(leadId: string, artifactId: string): string {
  return `(function(){
    fetch('/lead/${jsStr(leadId)}/photo-health?a=${jsStr(artifactId)}')
      .then(function(r){return r.json();})
      .then(function(d){
        var r=(d||{}).rendered||{};
        var el=document.querySelector('[data-photo-gate-pre="${jsStr(artifactId)}"]');
        if(!el||!r.blocks) return;
        el.hidden=false;
        el.textContent=r.sentence||'';
      })
      .catch(function(){});
  })();`;
}

/**
 * A kizárt tárgyú (vagy gyenge) képnél megerősítést kérünk — de NEM tiltunk.
 * A kurátor néha többet tud a leadről, mint ami a képen látszik; a dolgunk az, hogy
 * tudja, mit választ. JS nélkül a beküldés simán átmegy: a választás joga nem függhet
 * attól, fut-e a szkript.
 */
function heroPickScript(lang: string): string {
  return `document.addEventListener('DOMContentLoaded',function(){
    var form=document.getElementById('hp-form'); if(!form) return;
    var box=document.getElementById('hp-warn');
    var NEVER=['toilet','bathroom','parking','sign_map','people_doc','ad_banner'];
    form.querySelectorAll('.hp-alt').forEach(function(b){
      b.addEventListener('click',function(ev){
        var sc=parseInt(b.dataset.score,10);
        var risky=NEVER.indexOf(b.dataset.subject)>=0||(isFinite(sc)&&sc<55);
        if(!risky||b.dataset.ok==='1') return;
        ev.preventDefault();
        box.innerHTML='<div class="hp-warnbox"><b>${jsStr(T(lang, "Biztos ez legyen a lap teteje?"))}</b><br>'
          +b.dataset.subject+' · '+(isFinite(sc)?sc:'?')+'/100 — '+b.dataset.reason
          +'<div class="hp-warnrow"><button type="button" class="btn" id="hp-yes">${jsStr(T(lang, "Igen, ez legyen"))}</button>'
          +'<button type="button" class="ghost" id="hp-no">${jsStr(T(lang, "Mégsem"))}</button></div></div>';
        document.getElementById('hp-yes').onclick=function(){b.dataset.ok='1';box.innerHTML='';b.click();};
        document.getElementById('hp-no').onclick=function(){box.innerHTML='';};
      });
    });
  });`;
}

/**
 * AMI A SZÖVEGBŐL KIMARADT — EGY lista, EGY helyen számolva.
 *
 * ⛔ MÉRT HIBA (2026-09-11, Elek FK-003b): ugyanaz a lap KÉT különböző listát adott
 * ugyanarra a kérdésre. Fent „3 dolgot nem említ" (Wifi · Akadálymentes ·
 * Kerthelyiség), lent „4 igazolt tény kimaradt a szövegből" (Wifi · Akadálymentes ·
 * Babafelszerelés · Kert és grill) — más szám ÉS részben más tételek. Mindkettő
 * ugyanabból az `inputs.marketMissed`-ből dolgozott, csak a szöveg-panel leszűrte
 * (amit a próza már megnevez, az nem hiányzik), a forrás-panel pedig nyersen írta ki.
 * A kurátornak nem volt honnan tudnia, melyik igaz — §B.17: egy lapon egy igazság.
 *
 * A SZŰRT lista a helyes válasz (a nyers azt kérné, tegyünk bele valamit, ami már
 * benne van), ezért az lett a közös igazság. Aki ezt a listát mutatja, INNEN kéri —
 * új hívóhely nem számolhatja újra. Őr: `scripts/missed-list-check.mts`.
 */
function missedAmenityGroups(inputs: Record<string, unknown>): { label: string; items: string[] }[] {
  const site = (inputs.siteData ?? {}) as Record<string, unknown>;
  const recipe = (inputs.recipe ?? {}) as { sections?: { kind?: string; copy?: Record<string, string> }[] };
  const hero = recipe.sections?.find((x) => x.kind === "hero")?.copy ?? {};
  const highlights = Array.isArray(site.highlights) ? (site.highlights as string[]) : [];
  const tagline = typeof site.tagline === "string" ? site.tagline : "";
  const intro = typeof site.intro === "string" ? site.intro : "";
  const named = Array.isArray(inputs.marketFactsNamed) ? (inputs.marketFactsNamed as string[]) : [];
  const missedRaw = Array.isArray(inputs.marketMissed) ? (inputs.marketMissed as string[]) : [];
  // The raw lists are redundant ("WIFI" / "Wifi a közösségi terekben" / "Internetkapcsolat"),
  // so both the chips AND the counts run on grouped items — otherwise the number lies.
  //
  // A raw item can land in a group that ANOTHER raw item already put on the
  // "used" side — showing the same group on both sides read as a contradiction
  // ("Kerékpár eladja ÉS nem említi", Elek GY1). The miss list is what the copy
  // does NOT touch at all, so groups already used are dropped from it.
  const usedLabels = new Set(groupAmenities(named).map((g) => g.label));
  // ...and a group the COPY ITSELF already names is not missing either, however the
  // guard's fact list happened to label it. MEASURED 2026-09-07 across the 8 latest
  // mocks: 5 chips asked the curator to add something the text already said (e.g.
  // "Kert és grill" offered under an intro that describes the garden). Asking for
  // what is there wastes a regeneration AND undermines the panel's credibility —
  // so the copy surface itself is the final word, checked with the SAME matcher the
  // marketing gate judges by (copyNames), never a second heuristic.
  //
  // ⛔ The check runs on the group's ITEMS, never on its label. Measured while
  // building this: filtering by label alone deleted a genuinely missing "Szauna",
  // because its bucket is "Medence és wellness" and the copy mentioned the pool.
  // A group survives while ANY member is still unsaid — and if the label itself is
  // already in the copy, the chip renames itself to the member that is missing, so
  // the curator asks for the sauna rather than for the pool he already has.
  const copySurface = normForCopyMatch([hero.lead, tagline, intro, ...highlights].filter(Boolean).join(" · "));
  return groupAmenities(missedRaw)
    .filter((g) => !usedLabels.has(g.label))
    .map((g) => ({ ...g, items: g.items.filter((it) => !copyNames(it, copySurface)) }))
    .filter((g) => g.items.length > 0)
    .map((g) => (copyNames(g.label, copySurface) ? { ...g, label: g.items[0]! } : g));
}

function mockCopyPanel(
  a: ArtifactView | undefined,
  lang: string,
  rewriting = false,
  result: { ok: boolean; message: string } | null = null,
  /** Nyitókép-választó (jóváhagyott terv: assets/design-refs/console/hero-override/).
   *  Enélkül a panel csak MEGÍTÉLI a nyitóképet, de nem enged javítani rajta. */
  heroPick?: { leadId: string; scores: LeadDetail["heroScores"]; pin: LeadDetail["heroPin"] },
): string {
  if (!a) return "";
  const inputs = a.inputs as Record<string, unknown>;
  const site = (inputs.siteData ?? {}) as Record<string, unknown>;
  const recipe = (inputs.recipe ?? {}) as { sections?: { kind?: string; copy?: Record<string, string> }[] };
  const hero = recipe.sections?.find((x) => x.kind === "hero")?.copy ?? {};
  const highlights = Array.isArray(site.highlights) ? (site.highlights as string[]) : [];
  const tagline = typeof site.tagline === "string" ? site.tagline : "";
  const intro = typeof site.intro === "string" ? site.intro : "";
  // Nothing to show for pre-2026-08-31 artifacts (the copy predates the panel).
  if (!hero.lead && !tagline && !highlights.length) return "";

  const named = Array.isArray(inputs.marketFactsNamed) ? (inputs.marketFactsNamed as string[]) : [];
  // The raw lists are redundant ("WIFI" / "Wifi a közösségi terekben" / "Internetkapcsolat"),
  // so both the chips AND the counts run on grouped items — otherwise the number lies.
  const usedGroups = groupAmenities(named);
  // A hiányzó tételek EGY közös helyről jönnek (missedAmenityGroups) — a forrás-panel
  // ugyanezt a listát írja ki, nem a nyers `marketMissed`-et.
  const missGroups = missedAmenityGroups(inputs);
  const total = typeof inputs.marketAmenityTotal === "number" ? inputs.marketAmenityTotal : null;

  // The hero lead renders its italic accent exactly as the page does.
  const leadHtml = ((): string => {
    const lead = hero.lead ?? "";
    const acc = hero.accent ?? "";
    if (!acc || !lead.includes(acc)) return esc(lead);
    const i = lead.indexOf(acc);
    return `${esc(lead.slice(0, i))}<em>${esc(acc)}</em>${esc(lead.slice(i + acc.length))}`;
  })();

  const verdict = (key: string, label: string, why: unknown): string => {
    const v = inputs[key];
    if (v !== "pass" && v !== "flag" && v !== "error") return "";
    const ok = v === "pass";
    const txt = typeof why === "string" && why ? why : "";
    const id = `cpw-${key}`;
    return `<button type="button" class="cp-v ${ok ? "ok" : "bad"}" data-why="${id}">
        <span class="cp-dot"></span>${esc(label)}: ${ok ? T(lang, "átment") : v === "flag" ? T(lang, "fennakadt") : T(lang, "nem ítélhető")}
      </button>${txt ? `<div class="cp-why" id="${id}">${esc(txt)}</div>` : ""}`;
  };
  const fUnsourced = Array.isArray(inputs.factUnsourced) ? (inputs.factUnsourced as string[]) : [];
  const vMarket = verdict("marketVerdict", T(lang, "Marketing-őr"), inputs.marketReason);
  const vFact = verdict(
    "factVerdict",
    T(lang, "Tényhűség"),
    fUnsourced.length ? T(lang, "Forrás nélküli állítás: {list}", { list: fUnsourced.join(", ") }) : "",
  );
  // What the vision pass saw on the picture that BECAME the hero (heroPick.ts). Until
  // 2026-09-09 nothing on this panel described the hero at all — it was simply the
  // largest file, and a bathroom shot reached one owner as the top of his page.
  const vHero = verdict(
    "heroVerdict",
    T(lang, "Nyitókép"),
    typeof inputs.heroScore === "number" && typeof inputs.heroReason === "string"
      ? T(lang, "{score}/100 — {why}", { score: inputs.heroScore, why: inputs.heroReason })
      : inputs.heroReason,
  );
  // The reason blocks must sit AFTER all pills, not between them.
  const verdicts = [vMarket, vFact, vHero];
  const pills = verdicts.map((h) => h.split("</button>")[0] + "</button>").filter((h) => h !== "</button>");
  const whys = verdicts.map((h) => h.split("</button>")[1] ?? "").join("");

  const chip = (g: { label: string; items: string[] }, kind: "used" | "miss"): string =>
    kind === "used"
      ? `<span class="cp-chip used" title="${esc(g.items.join(" · "))}">${esc(g.label)}</span>`
      : `<button type="button" class="cp-chip miss" aria-pressed="false"
           data-t="${esc(g.label.toLowerCase())}" title="${esc(g.items.join(" · "))}"><span class="cp-pl">+</span>${esc(g.label)}</button>`;

  /**
   * „MIT HASZNÁL FEL A SZÖVEG" — jóváhagyott terv ⑥
   * (`assets/design-refs/console/lead-page/`, tulajdonosi döntés 2026-09-14).
   *
   * ⛔ MIÉRT (Elek FK-003b): a kártya két főszáma NEM JÖTT KI EGYMÁSBÓL. „9 szolgáltatást
   * … a hirdetés 18-ból" és „3 dolgot … nem említ" — a maradék 6 tétel sorsáról egy szó
   * sem esett, tehát a nevező megmagyarázatlan maradt. Most a HARMADIK szakasz is ott
   * van (ismétlés / általános tétel), és a lap KIÍRJA AZ ÖSSZEADÁST.
   *
   * ⚠️ És kimondja, hogy a nevező nem csak a gyűjtésből jön: a `marketAmenityTotal` az
   * LLM által a prózából kinyert tényeket is tartalmazza (`generateEngine.ts`), ezért
   * generálásonként változhat — egy állandónak látszó „18-ból" erről hallgatna.
   */
  const usedN = usedGroups.length;
  const missN = missGroups.length;
  const restN = total ? Math.max(0, total - usedN - missN) : 0;
  const scale = usedN || missN
    ? `<div class="cp-sum" data-cit-scale="${usedN}/${missN}/${restN}/${total || 0}">
         <div class="cp-bar">
           ${usedN ? `<span class="b1" style="flex:${usedN}">${usedN}</span>` : ""}
           ${missN ? `<span class="b2" style="flex:${missN}">${missN}</span>` : ""}
           ${restN ? `<span class="b3" style="flex:${restN}">${restN}</span>` : ""}
         </div>
         <p class="cp-leg">${
           total
             ? T(
                 lang,
                 "{u} tételt a lap FELHASZNÁL, {m} igazolt tény KIMARADT, {r} pedig ismétlés vagy általános — együtt {u}+{m}+{r} = {n}, ennyi külön tételt ismerünk erről a szállásról.",
                 { u: String(usedN), m: String(missN), r: String(restN), n: String(total) },
               )
             : T(lang, "{u} tételt a lap felhasznál, {m} igazolt tény kimaradt.", { u: String(usedN), m: String(missN) })
         }</p>
         ${
           total
             ? `<p class="cp-leg mut">${ic("alert", 13)} ${T(
                 lang,
                 "A nevező nem csak a gyűjtésből jön (a szövegből kinyert, idézettel igazolt tényeket is tartalmazza), ezért generálásonként változhat.",
               )}</p>`
             : ""
         }
       </div>`
    : "";

  const tick = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 5"/></svg>`;

  const heroStrip = heroPick ? heroPickStrip(a, heroPick, lang) : "";

  return `
    <div class="panel cp-panel">
      <h2>${T(lang, "A mock szövege")}</h2>
      <p class="small mut" style="margin:0 0 12px">${T(lang, "Ezt olvassa a szálláshely tulajdonosa, amikor megnyitja a mockot.")}</p>
      ${scale}
      ${pills.length ? `<div class="cp-verdicts">${pills.join("")}</div>${whys}` : ""}
      ${heroStrip}
      <div class="cp-cols">
        <div>
          <div class="cp-doc">
            ${hero.eyebrow ? `<p class="cp-eyebrow">${esc(hero.eyebrow)}</p>` : ""}
            ${leadHtml ? `<p class="cp-lead">${leadHtml}</p>` : ""}
            ${tagline ? `<p class="cp-tag">${esc(tagline)}</p>` : ""}
            ${intro ? `<p class="cp-intro">${esc(intro)}</p>` : ""}
            ${
              highlights.length
                ? `<ul class="cp-hl">${highlights.map((h) => `<li>${tick}${esc(h)}</li>`).join("")}</ul>`
                : ""
            }
          </div>
          ${
            usedGroups.length
              ? `<div class="cp-doc" style="margin-top:10px">
                   <p class="small mut" style="margin:0 0 8px;font-weight:700;text-transform:uppercase;letter-spacing:.08em">${T(lang, "Ezeket a hirdetésből eladja")}</p>
                   <div class="cp-chips">${usedGroups.map((g) => chip(g, "used")).join("")}</div>
                 </div>`
              : ""
          }
        </div>
        ${
          missGroups.length
            ? `<div class="cp-doc">
                 <p class="small mut" style="margin:0 0 8px;font-weight:700;text-transform:uppercase;letter-spacing:.08em">${T(lang, "Ezeket nem említi — koppintson, hogy bekerüljön")}</p>
                 <div class="cp-chips" id="cp-miss">${missGroups.map((g) => chip(g, "miss")).join("")}</div>
                 <p class="cp-hint">${T(lang, "Ezek benne vannak a szállás hirdetésében, de a szövegből kimaradtak. A koppintás beírja őket az alábbi utasításba — nem cseréli le a szöveget magától.")}</p>
               </div>`
            : ""
        }
      </div>
      ${
        // OUTCOME OF THE LAST RUN — right above the button that started it. A
        // failure that only reaches the log is a failure the operator debugs by
        // pressing the button again (measured 2026-09-07: three dead requests on
        // an empty API credit balance, with a silent screen).
        result && !rewriting
          ? `<div class="cp-doc cp-outcome ${result.ok ? "ok" : "bad"}" style="margin-top:12px">
               ${ic(result.ok ? "check" : "alert", 15)}<span>${esc(result.message)}</span>
             </div>`
          : ""
      }
      <form method="post" action="/artifact/${esc(a.id)}/recopy" class="cp-doc" style="margin-top:12px"
            onsubmit="${esc(`var b=this.querySelector('button');b.disabled=true;b.textContent='${jsStr(T(lang, "Szöveg készül… (~1 perc)"))}'`)}">
        <p class="small mut" style="margin:0 0 8px;font-weight:700;text-transform:uppercase;letter-spacing:.08em">${T(lang, "Csak a szöveg újragenerálása")}</p>
        <textarea id="cp-in" name="recopyPrompt" rows="3" maxlength="600"
          placeholder="${T(lang, "Mit csináljon másképp? (elhagyható — vagy koppintson a fenti pontokra)")}"
          style="width:100%;padding:8px 10px;font-family:inherit;font-size:13px"></textarea>
        <p class="small mut" id="cp-count" style="text-align:right;margin:4px 0 8px">0 / 600</p>
        ${
          // IN-FLIGHT STATE — only the BUTTON is replaced, never the form.
          // MEASURED REGRESSION (2026-09-07): the first version swapped the whole
          // form for the status pill, but left the "not mentioned" chips on screen.
          // The chips write into #cp-in — which no longer existed — so cpScript
          // bailed out and every chip became a dead button that swallowed the click
          // in silence. Exactly the symptom the fix was meant to end. The input and
          // the chips therefore STAY LIVE while a rewrite runs: the operator can
          // prepare the next instruction instead of poking a frozen panel.
          rewriting
            ? `<div class="row" style="margin-top:0"><span class="pill generated">${T(lang, "szöveg készül…")}</span>
                 <span class="mut small">${T(lang, "~1 perc — az oldal automatikusan frissül, és a szöveg magától cserélődik")}</span></div>
               <script>setTimeout(function(){location.reload()},8000)</script>`
            : `<button class="gen-go" type="submit">${T(lang, "Szöveg újragenerálása")}</button>`
        }
        <p class="cp-hint">${T(lang, "A kinézet, a fotók és az elrendezés VÁLTOZATLAN marad — csak a szöveg születik újra, és az őrök arra is lefutnak. Már kiküldött mockot nem ír át.")}</p>
      </form>
    </div>
    <script>${cpScript(T(lang, "Emeld be a szövegbe: "))}</script>`;
}

/**
 * "HONNAN TUDJUK?" — the SOURCE PANEL (ADR-0106 ⑥; approved contract:
 * assets/design-refs/console/source-panel/README.md).
 *
 * WHY: the curator saw WHAT the engine wrote (copy panel) but never WHERE it
 * came from — the owner's words: "nem látok egy ilyen információ-behúzást se".
 * This panel is that missing eye, and the audit trail the post-pilot human-free
 * run will be judged by. It renders ONLY from the generation-time snapshot
 * (inputs.sourcePanel) — never from the lead's current state, which may have
 * been re-enriched since — and every quote it opens is the machine-verified
 * verbatim evidence, not a paraphrase (§B.17).
 */
function mockSourcePanel(a: ArtifactView | undefined, leadName: string, lang: string): string {
  if (!a) return "";
  const inputs = a.inputs as Record<string, unknown>;
  const sp = inputs.sourcePanel as
    | {
        portals?: { host: string; band: string; amenities: number; photos: number; descChars: number }[];
        guestReviews?: { count: number; sources: string[] };
        ownerIntro?: boolean;
        photosByProvenance?: Record<string, number>;
        facts?: { label: string; source: string; quote?: string }[];
      }
    | undefined;
  // Pre-ADR-0106 artifacts carry no snapshot — no panel, never an empty lie.
  if (!sp) return "";

  const site = (inputs.siteData ?? {}) as Record<string, unknown>;
  const recipe = (inputs.recipe ?? {}) as { sections?: { kind?: string; copy?: Record<string, string> }[] };
  const hero = recipe.sections?.find((x) => x.kind === "hero")?.copy ?? {};
  const highlights = Array.isArray(site.highlights) ? (site.highlights as string[]) : [];
  const tagline = typeof site.tagline === "string" ? site.tagline : "";
  const intro = typeof site.intro === "string" ? site.intro : "";
  const facts = sp.facts ?? [];
  const fUnsourced = Array.isArray(inputs.factUnsourced) ? (inputs.factUnsourced as string[]) : [];
  // UGYANAZ a lista, mint a szöveg-panelen — nem a nyers `marketMissed`. Amíg ez itt
  // külön számolt, a lap két különböző választ adott ugyanarra a kérdésre (FK-003b ③).
  const missed = missedAmenityGroups(inputs);

  // Source key → operator-facing name + dot class. A portal host passes through.
  const srcName = (s: string): string =>
    s === "owner_intro"
      ? T(lang, "tulaj-bemutatkozás")
      : s === "google_places"
        ? T(lang, "Google-vélemény")
        : s === "description"
          ? T(lang, "a szállás leírása")
          : s === "unknown"
            ? T(lang, "ismeretlen forrás")
            : s;
  const srcKind = (s: string): string =>
    s === "google_places" ? "guest" : s === "owner_intro" ? "owner" : "portal";

  // One text element = one block; its chips are the facts whose label the SAME
  // matcher the marketing gate uses (copyNames) finds in the element's text.
  let qSeq = 0;
  const elemBlock = (label: string, text: string): string => {
    if (!text.trim()) return "";
    const normed = normForCopyMatch(text);
    const inElem = facts.filter((f) => copyNames(f.label, normed));
    const badInElem = fUnsourced.filter((f) => copyNames(f, normed));
    if (!inElem.length && !badInElem.length) return "";
    const rows = inElem.map((f) => {
      const id = `sp-q${++qSeq}`;
      // No-quote body must say WHERE the fact actually lives — a description-
      // derived fact captioned "szolgáltatás-lista" would be our own §B.17 slip.
      const body = f.quote
        ? `<b>${esc(srcName(f.source))}</b>„${esc(f.quote)}"`
        : f.source === "description"
          ? `<b>${esc(srcName(f.source))}</b>${T(lang, "A leírás-elemző nyerte ki a szövegből (ehhez nem készül szó szerinti idézet).")}`
          : `<b>${esc(srcName(f.source))}</b>${T(lang, "A szolgáltatás-listájában szerepel (nincs külön szöveg-idézet).")}`;
      return {
        chip: `<button type="button" class="sp-chip" data-src="${srcKind(f.source)}" data-q="${id}"><span class="sp-dot"></span>${esc(f.label)}</button>`,
        quote: `<div class="sp-quote" id="${id}">${body}</div>`,
      };
    });
    const badRows = badInElem.map((f) => {
      const id = `sp-q${++qSeq}`;
      return {
        chip: `<button type="button" class="sp-chip" data-src="none" data-q="${id}"><span class="sp-dot"></span>${esc(f)}</button>`,
        quote: `<div class="sp-quote" id="${id}"><b>${T(lang, "FORRÁSTALAN")}</b>${T(lang, "Ezt az állítást egyik forrás sem támasztja alá — a tényhűség-őr jelölte. Újragenerálás vagy kézi javítás javasolt.")}</div>`,
      };
    });
    return `<div class="sp-elem${badRows.length ? " has-problem" : ""}">
        <div class="sp-elem-h"><span class="sp-lbl">${esc(label)}</span><span class="sp-txt">„${esc(text.length > 160 ? `${text.slice(0, 160)}…` : text)}"</span></div>
        <div class="sp-chips">${[...rows, ...badRows].map((r) => r.chip).join("")}</div>
        ${[...rows, ...badRows].map((r) => r.quote).join("")}
      </div>`;
  };

  const portalCard = sp.portals?.length
    ? `<div class="sp-src"><h3>${ic("docs", 14)} ${T(lang, "Portál-adatlapok")}</h3>
        <div class="sp-v">${T(lang, "{n} beolvasva", { n: sp.portals.length })}</div>
        <div class="sp-d">${sp.portals
          .map((p) =>
            T(lang, "{host} ({band} egyezés, {a} szolgáltatás, {p} fotó, {c} kar leírás)", {
              host: esc(p.host),
              band: p.band === "high" ? T(lang, "magas") : T(lang, "közepes"),
              a: p.amenities,
              p: p.photos,
              c: p.descChars,
            }),
          )
          .join("<br>")}</div></div>`
    : `<div class="sp-src missing"><h3>${ic("docs", 14)} ${T(lang, "Portál-adatlapok")}</h3>
        <div class="sp-v">${T(lang, "nincs beolvasva")}</div>
        <div class="sp-d">${T(lang, "A generátor csak fotóból és régió-adatból dolgozott — az Adatok fülön indíts újragyűjtést.")}</div></div>`;
  const reviewCard = sp.guestReviews?.count
    ? `<div class="sp-src"><h3>${ic("star", 14)} ${T(lang, "Vendég-vélemények")}</h3>
        <div class="sp-v">${T(lang, "{n} szöveg", { n: sp.guestReviews.count })}</div>
        <div class="sp-d">${esc((sp.guestReviews.sources ?? []).map((s) => srcName(s)).join(", "))} · ${T(lang, "30 napos frissesség-szabály")}</div></div>`
    : `<div class="sp-src missing"><h3>${ic("star", 14)} ${T(lang, "Vendég-vélemények")}</h3>
        <div class="sp-v">${T(lang, "nem jött be")}</div>
        <div class="sp-d">${T(lang, "Nincs Google-egyezés vagy nincs használható szöveges vélemény.")}</div></div>`;
  const ownerCard = sp.ownerIntro
    ? `<div class="sp-src"><h3>${ic("partners", 14)} ${T(lang, "Tulaj-bemutatkozás")}</h3>
        <div class="sp-v">${T(lang, "megadva")}</div>
        <div class="sp-d">${T(lang, "A kurátor által beillesztett nyilvános önleírás — a legerősebb forrás.")}</div></div>`
    : `<div class="sp-src missing"><h3>${ic("partners", 14)} ${T(lang, "Tulaj-bemutatkozás")}</h3>
        <div class="sp-v">${T(lang, "nincs megadva")}</div>
        <div class="sp-d">${T(lang, "Nem kötelező — a portál-próza és a vendég-hang fedi. Kézzel pótolható a lead-oldalon.")}</div></div>`;
  const photoKinds = Object.entries(sp.photosByProvenance ?? {});
  const photoTotal = photoKinds.reduce((s, [, n]) => s + n, 0);
  const photoCard = `<div class="sp-src"><h3>${ic("photos", 14)} ${T(lang, "Képek")}</h3>
      <div class="sp-v">${T(lang, "{n} kép", { n: photoTotal })}</div>
      <div class="sp-d">${esc(photoKinds.map(([k, n]) => `${n} ${k}`).join(" + "))} · ${T(lang, "csak hangulat és paletta — tényt a kép nem ad")}</div></div>`;

  const warnOk = fUnsourced.length
    ? `<div class="sp-warn bad">${ic("alert", 14)} ${T(lang, "Forrás nélküli állítás: {n} — {list}", { n: fUnsourced.length, list: fUnsourced.join(", ") })}</div>`
    : `<div class="sp-warn ok">${ic("check", 14)} ${T(lang, "Forrás nélküli állítás: 0 — minden hard tény idézettel igazolt.")}</div>`;
  const warnMiss = missed.length
    ? `<div class="sp-miss"><b>${T(lang, "{n} igazolt tény kimaradt a szövegből:", { n: missed.length })}</b>
        <span>${esc(missed.map((g) => g.label).join(" · "))} — ${T(lang, "a fenti szöveg-panelen egy koppintással visszaadhatók az újragenerálásnak.")}</span></div>`
    : "";

  return `
    <div class="panel sp-panel" id="sp-panel">
      <div class="sp-head">
        <h2>${T(lang, "Honnan tudjuk? — a szöveg forrásai")}</h2>
        <label class="sp-probl"><input type="checkbox" id="sp-po"> ${T(lang, "csak a problémák")}</label>
        <span class="small mut">${esc(leadName)} · ${T(lang, "minden idézet gépileg ellenőrzött")}</span>
      </div>
      <div class="sp-srcgrid">${portalCard}${reviewCard}${ownerCard}${photoCard}</div>
      <p class="small mut sp-sect-t">${T(lang, "Mit honnan állít a szöveg? (kattints a tényre az idézetért)")}</p>
      ${elemBlock(T(lang, "Főcím"), hero.lead ?? "")}
      ${elemBlock(T(lang, "Alcím"), tagline)}
      ${elemBlock(T(lang, "Bemutatkozó"), intro)}
      ${elemBlock(T(lang, "Kiemelések"), highlights.join(" · "))}
      ${warnOk}
      ${warnMiss}
      <div class="sp-legend">
        <i><span class="sp-dot" data-src="portal"></span>${T(lang, "portál-adatlap")}</i>
        <i><span class="sp-dot" data-src="guest"></span>${T(lang, "vendég-vélemény")}</i>
        <i><span class="sp-dot" data-src="owner"></span>${T(lang, "tulaj-bemutatkozás")}</i>
        <i><span class="sp-dot" data-src="none"></span>${T(lang, "forrástalan")}</i>
      </div>
      <script>document.addEventListener('DOMContentLoaded',function(){
        document.querySelectorAll('#sp-panel .sp-chip').forEach(function(ch){
          ch.addEventListener('click',function(){
            var q=document.getElementById(ch.dataset.q); if(!q) return;
            var was=q.classList.contains('show');
            var el=ch.closest('.sp-elem');
            el.querySelectorAll('.sp-quote').forEach(function(x){x.classList.remove('show')});
            el.querySelectorAll('.sp-chip').forEach(function(x){x.classList.remove('open')});
            if(!was){q.classList.add('show');ch.classList.add('open');}
          });
        });
        var po=document.getElementById('sp-po');
        if(po) po.addEventListener('change',function(){
          document.getElementById('sp-panel').classList.toggle('problems-only',po.checked);
        });
      });</script>
    </div>`;
}

/** Chip → curator-prompt wiring. Contract: hand-typed text survives, several chips join
 *  ONE instruction line, and un-tapping removes only that item. */
function cpScript(prefix: string): string {
  // The panel is emitted ABOVE the generate form, so #cp-in does not exist yet when this
  // script is parsed — wire up after the document is built, or every chip is a dead button.
  return `document.addEventListener('DOMContentLoaded',function(){
    var P=${jsonForScript(prefix)};
    var box=document.getElementById('cp-in');
    document.querySelectorAll('.cp-v').forEach(function(b){
      b.addEventListener('click',function(){
        var w=document.getElementById(b.dataset.why); if(w) w.classList.toggle('open');
      });
    });
    var chips=[].slice.call(document.querySelectorAll('#cp-miss .cp-chip.miss'));
    if(!box||!chips.length) return;
    function rebuild(){
      var on=chips.filter(function(c){return c.getAttribute('aria-pressed')==='true'})
                  .map(function(c){return c.dataset.t});
      var manual=box.value.split('\\n').filter(function(l){return l.indexOf(P)!==0}).join('\\n').trim();
      var line=on.length?P+on.join(', ')+'.':'';
      box.value=[manual,line].filter(Boolean).join('\\n');
      var c=document.getElementById('cp-count');
      if(c){c.textContent=box.value.length+' / 600';}
    }
    chips.forEach(function(c){
      c.addEventListener('click',function(){
        c.setAttribute('aria-pressed',c.getAttribute('aria-pressed')==='true'?'false':'true');
        rebuild(); box.scrollIntoView({behavior:'smooth',block:'center'});
      });
    });
    box.addEventListener('input',function(){
      var c=document.getElementById('cp-count');
      if(c){c.textContent=box.value.length+' / 600';}
    });
  });`;
}

  // The generated selling copy, readable WITHOUT opening the mock (approved plan:
  // assets/design-refs/console/). Sits directly above the generate form so the
  // "not mentioned" chips and the instruction box they write into stay together.
  const copyPanel = mockCopyPanel(latestMock, lang, latestMock ? recopying.has(latestMock.id) : false, recopyResult, {
    leadId: d.id,
    scores: d.heroScores,
    pin: d.heroPin,
  });
  // "Honnan tudjuk?" — the generation-time source map (ADR-0106 ⑥, approved plan).
  const sourcePanel = mockSourcePanel(latestMock, d.name, lang);
  // Generate form is its OWN full-width panel with the preview BESIDE the controls,
  // so it stays short/wide instead of towering over the compact meta cards.
  // The manual says "decide from the confidence number" — with NO number that
  // rule is silently unusable, and generation ran without a word (Elek K1).
  // Not a hard gate (hand-entered/cloned leads legitimately carry no score),
  // but the operator must SEE that the safety number is missing.
  const confWarn =
    d.matchConfidence == null
      ? `<p class="small" style="margin:0 0 10px">${ic("alert", 14)} ${T(
          lang,
          "Ehhez a leadhez nincs match-konfidencia érték — az adat-egyezés nem mért. Generálás előtt az Adatok fülön ellenőrizd, hogy a begyűjtött adatok tényleg erről az üzletről szólnak.",
        )}</p>`
      : "";
  // Daily AI ceiling (approved plan ai-napi-osszeg, B): the same request-cached spend the
  // header pill shows. Blocked → the button is disabled and the refusal stands above the
  // form; a failed earlier run saying the same thing is not drawn a second time.
  const aiSpend = consoleAi();
  const aiBlocked = aiSpend ? spendLevel(aiSpend) === "blocked" : false;
  const generatePanel = `
    <div class="panel">
      <h2>Mock ${d.artifacts.length ? T(lang, "újragenerálása") : T(lang, "generálása")}</h2>
      ${confWarn}
      ${
        gen.running
          ? `<div class="row" style="margin-top:0"><span class="con-run-pill"><span class="dot"></span>
               <b>${T(lang, "Mock generálása fut")}</b></span>
             <span class="con-run-t" data-cit-elapsed="${gen.startedAt ?? ""}">0:00</span>
             ${progress ? `<span class="con-run-stage">${esc(progress)}</span>` : ""}
             <span class="mut small">${T(lang, "~1-2 perc — az oldal automatikusan frissül")}</span></div>
             <script>setTimeout(function(){location.reload()},6000)</script>`
          : `${
              // A BEFEJEZETT futás kimenete a gomb FÖLÖTT, ahol az operátor épp állna, hogy
              // újra megnyomja. A hallgató bukás megkülönböztethetetlen a törött gombtól.
              // FK-003b L06: a SIKER is kimondja, meddig tartott és hova vezet — eddig
              // csak egy „Kész" mondat állt itt, időtartam és link nélkül.
              gen.outcome && !(aiBlocked && !gen.outcome.ok)
                ? `<div class="cp-doc cp-outcome ${gen.outcome.ok ? "ok" : "bad"}" style="margin:0 0 12px">
                     ${ic(gen.outcome.ok ? "check" : "alert", 15)}<span>${esc(gen.outcome.message)}</span>${
                       // ⚠️ KÉT külön T() literállal: a katalógus-kigyűjtő a T() ELSŐ
                       // argumentumát statikusan olvassa — egy ternary kulcs némán
                       // kimaradna a nyelvi csomagból.
                       gen.outcome.durationMs
                         ? gen.outcome.ok
                           ? ` <span class="con-done__dur">${T(lang, "{d} alatt", { d: mmss(gen.outcome.durationMs) })}</span>`
                           : ` <span class="con-done__dur">${T(lang, "{d} után", { d: mmss(gen.outcome.durationMs) })}</span>`
                         : ""
                     }${
                       gen.outcome.ok && gen.outcome.artifactId
                         ? ` <a href="/mock/${esc(gen.outcome.artifactId)}" target="_blank" rel="noopener">${T(lang, "Megnézem a mockot")}</a>`
                         : ""
                     }
                   </div>`
                : ""
            }${aiSpend && aiBlocked ? aiMsg("bad", capReachedMessage(aiSpend), ' style="margin:0 0 12px"') : ""}
             <form method="post" action="/lead/${esc(d.id)}/generate"
                   onsubmit="${esc(`var b=this.querySelector('button.gen-go');b.disabled=true;b.textContent='${jsStr(T(lang, "Indítás…"))}'`)}">
               <div class="gen-2col">
                 <div class="gen-controls">
                   <label class="small mut" style="display:block;margin-bottom:6px">${T(lang, "Kinézet-típus — a kurátor dönt: válaszd ki, melyik elrendezésekre generáljuk a mockot — többet is jelölhetsz, mindegyikre külön mock készül")}</label>
                   <div class="tpl-cards" role="group" aria-label="${T(lang, "Kinézet-típus")}">
                     ${templateCards("", walk.lead)}
                   </div>
                   ${walkPickerNote(walk.lead, lang)}
                   <label class="small mut" for="gen-cp-in" style="display:block;margin:12px 0 4px">${T(lang, "Kurátor-prompt (opcionális — hangvétel/hangsúly; tényt nem adhat hozzá)")}</label>
                   <textarea id="gen-cp-in" name="curatorPrompt" rows="4" maxlength="600"
                     placeholder="${T(lang, "pl. családias, meleg hang; a borkóstolót és a teraszt emeld ki")}"
                     style="width:100%;padding:6px 8px;margin-bottom:10px;font-family:inherit;font-size:13px"></textarea>
                   <button class="gen-go" type="submit"${
                     aiSpend && aiBlocked ? ` disabled title="${esc(capReachedMessage(aiSpend))}"` : ""
                   }>Mock ${d.artifacts.length ? T(lang, "újragenerálása") : T(lang, "generálása")}</button>
                   ${aiSpend ? aiGenBudget(aiSpend, lang) : ""}
                 </div>
                 ${tplPreview(d, lang, walk.lead)}
               </div>
             </form>`
      }
    </div>`;
  // „Generálás kurátori szöveggel” (Poe; approved plan assets/design-refs/console/poe-curator/):
  // the SAME form component as /lead/:id/curate — folded, its model loads when opened.
  const curatedPanel = `
    <details class="panel" data-cur-panel>
      <summary style="cursor:pointer;font-weight:600">${ic("texts", 15)} ${T(lang, "Generálás kurátori szöveggel")}
        <a class="small" href="/lead/${esc(d.id)}/curate" style="margin-left:8px;font-weight:500">${T(lang, "saját lapon")} →</a></summary>
      <div style="margin-top:12px">${curatorForm({
        leadId: d.id,
        lang,
        blockedMessage: aiSpend && aiBlocked ? capReachedMessage(aiSpend) : null,
        running: gen.running,
      })}</div>
    </details>`;
  // Audit material folds away by default — it must be reachable, not in the way.
  const provPanel = `
    <details class="panel">
      <summary style="cursor:pointer;font-weight:600">${T(lang, "Honnan jött az adat")} — ${d.provenance.length} rekord</summary>
      <div style="margin-top:10px">${prov}${d.provenance.some((p) => p.source === "osm") ? `<p class="small mut">${osmAttribution(lang)}</p>` : ""}</div>
    </details>`;

  const ordersPanel = orderIntentsPanel(orders, payments, d.id);
  const flashBanner = flash
    ? `<div class="con-flash ${flash.ok ? "ok" : "bad"}">${ic(flash.ok ? "check" : "alert", 16)}<span>${esc(flash.message)}</span></div>`
    : "";
  // DOSSIER TABS: the lead page carries seven unrelated jobs (fix the data,
  // generate, reach out, take money, look at photos, check sources, audit). As
  // one scroll they buried each other; as tabs each job gets the full width and
  // the operator sees at a glance WHICH ones have anything in them (the counts).
  const contactCount = ((d.raw ?? {}) as { contacts?: ContactCandidate[] }).contacts?.length ?? 0;
  // ⛔ SZÁMLÁLÓ HELYETT MONDAT (jóváhagyott terv ③): minden fül KIMONDJA, mit talál rajta a
  // kurátor — a „Fotók" is, aminek eddig egyetlen száma sem volt, és ezért „üres"-nek
  // olvasódott. A mondat a fül-váltást követi (lásd `leadTabs` szkriptje).
  const mockPhotoCount = typeof latestMock?.inputs?.photos === "number" ? latestMock.inputs.photos : null;
  const tabs: LeadTab[] = [
    {
      id: "ls-data",
      label: "Adatok",
      say: T(lang, "A begyűjtött adatok — itt javíthatod, amit a gyűjtés rosszul hozott."),
      body: leadDataPanel(d),
    },
    {
      id: "ls-mocks",
      label: T(lang, "Mock és generálás"),
      count: active.length,
      busy: gen.running,
      say: d.artifacts.length
        ? T(lang, "{n} aktív és {r} elutasított mock.", { n: active.length, r: rejected.length })
        : T(lang, "Még nincs mock ezen a leaden — innen indíthatod a generálást."),
      // mock-cards ①: HA VAN MOCK, AZ A FÜL ELSŐ ELEME — a másoló/forrás/generáló panel
      // alá csúszik, csukottan. ⛔ Mock NÉLKÜLI leaden fordítva: ott a generáló-panel nyitva
      // áll és ő van elöl, mert egy üres rács nem lehet a lap első mondata.
      body: d.artifacts.length
        ? `<h2 id="mock-artifacts" data-cit-mocksfirst="1" style="margin:2px 4px 10px">${T(lang, "Mock-artefaktumok")} (${T(lang, "{n} aktív", { n: active.length })}${rejected.length ? ` · ${T(lang, "{n} elutasított", { n: rejected.length })}` : ""})</h2>
           ${artifacts}
           <details class="panel con-mkgen" style="margin-top:14px">
             <summary style="cursor:pointer;font-weight:600">${T(lang, "Új mock generálása, forrás és szöveg-újraírás")}</summary>
             <div style="margin-top:12px">${copyPanel}${sourcePanel}${generatePanel}${curatedPanel}</div>
           </details>`
        : `<div class="con-mkgen">${copyPanel}${sourcePanel}${generatePanel}${curatedPanel}</div>
           <h2 id="mock-artifacts" data-cit-mocksfirst="0" style="margin:14px 4px 10px">${T(lang, "Mock-artefaktumok")}</h2>
           ${artifacts}`,
    },
    {
      // ① „Forrás-csomag” (Poe): what the copywriter is given — lazy, read-only, never pays.
      id: "ls-source",
      label: T(lang, "Forrás-csomag"),
      say: T(lang, "Amit a szövegíró kap erről a leadről — tárolt adat, a megnyitás semmit nem hív."),
      body: sourcePackPane(d.id, lang),
    },
    {
      id: "ls-outreach",
      label: T(lang, "Megkeresés"),
      count: prospects.length,
      say: prospects.length
        ? T(lang, "{n} követett megkeresés-link · ebből {s} ment ki.", { n: prospects.length, s: sentCount })
        : T(lang, "Még nincs követett megkeresés-link ehhez a leadhez."),
      body: prospectsPanel(prospects, d, photoGate),
    },
    {
      id: "ls-orders",
      label: T(lang, "Csomag és fizetés"),
      count: orders.length,
      say: orders.length
        ? T(lang, "{n} csomag-igény, amit a tulaj a konfigurátorban adott le.", { n: orders.length })
        : T(lang, "Nincs csomag-igény — a tulaj még nem konfigurált a megkeresés-linken."),
      body:
        ordersPanel ||
        `<div class="panel"><h2>${T(lang, "Csomag-igények")}</h2>
           <p class="mut">A tulaj még nem konfigurált csomagot. Az igény a prospect-konfigurátorban
           (a megkeresés-linken) születik meg, és itt jelenik meg — fizetési kéréssel együtt.</p></div>`,
    },
    {
      id: "ls-photos",
      label: T(lang, "Fotók"),
      // ⛔ EZ A FÜL EDDIG SEMMIT NEM MONDOTT MAGÁRÓL (se szám, se szöveg).
      // ⛔⛔ MÉRT HIBA (2026-10-04, The Boys apartman): a mondat a gyűjtés NYERS számlálóját
      // (`material.totalImages`) írta ki — „129 összegyűjtött kép”, a fülön 21 állt. A 129-ben
      // ugyanaz az 59 portál-kép kétszer (két portál-profil), 10 soha le nem kért Places-kép
      // és 1 Street View ült; a rács ezt duplikáció-szűrve, 24-es plafonnal, a halott linkek
      // nélkül mutatja. A terv ③ szerint a mondat azt mondja, ami a FÜLÖN van, ezért a
      // rács kirajzolása írja át (leadPhotosPanel → tabSay); addig a betöltést mondja.
      say: T(lang, "Képek betöltése…"),
      body: leadPhotosPanel(
        d.id,
        latestMock?.id,
        latestMockHeroUrl,
        mockPhotoCount,
        profilesAwaitingApproval((d.raw ?? {}) as Pick<QualifiedLead, "portalProfiles">).map((p) => ({
          url: p.url,
          host: p.portalHost,
          score: p.matchConfidence,
          reasons: p.matchReasons.filter((r) => !/kurátori jóváhagyás kell/.test(r)),
        })),
      ),
    },
    {
      id: "ls-contacts",
      label: T(lang, "Elérhetőségek"),
      count: contactCount,
      say: T(lang, "{n} elérhetőség-jelölt, amit a gyűjtés talált.", { n: contactCount }),
      body: leadContactsPanel(d),
    },
    {
      id: "ls-admin",
      label: "Audit",
      say: T(lang, "Diszkvalifikálás és adat-eredet — {n} provenance-rekord.", { n: d.provenance.length }),
      body: `${disqualifyPanel(d)}${provPanel}`,
    },
  ];
  const body = `
    <a class="con-back" href="/leads"><span aria-hidden="true">←</span> Vissza a leadekhez</a>
    ${heroPanel}
    ${client?.kind || client?.bookingTotal ? clientCard(client, lang) : ""}
    ${flashBanner}
    ${leadTabs(tabs, activity)}
    ${galleryScript()}
    ${elapsedScript()}`;
  // The tab-hiding class goes on <html> from the HEAD, before the body paints —
  // otherwise every panel flashes on screen for a frame before the script hides them.
  return layout(d.name, body, {
    active: "/leads",
    head: `<script>document.documentElement.className+=" con-tabs-js"</script>`,
  });
}

/** Initials for the identity band's mark (max 2 words, letters only). */
function initials(name: string): string {
  const parts = name
    .split(/[\s-]+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter(Boolean);
  if (!parts.length) return "?";
  return (parts[0]![0]! + (parts[1]?.[0] ?? "")).toUpperCase();
}

/**
 * ELTELT IDŐ, ami tényleg ketyeg. Minden `[data-cit-elapsed="<epoch ms>"]` elem
 * másodpercenként frissül — a szerver csak az INDULÁS pillanatát küldi le, a lap
 * számol. Egy befagyott „0:00" ugyanolyan néma, mint a semmi: az operátornak azt
 * kell látnia, hogy telik az idő, különben nem tudja eldönteni, beragadt-e (FK-003b ②).
 *
 * A szerver-óra és a böngésző-óra eltérhet; a negatív/hibás értéket ezért 0-ra
 * vágjuk, nem írunk ki „-3:12"-t.
 */
function elapsedScript(): string {
  return `<script>
    (function () {
      var els = document.querySelectorAll('[data-cit-elapsed]');
      if (!els.length) return;
      function tick() {
        var now = Date.now();
        els.forEach(function (el) {
          var t0 = parseInt(el.getAttribute('data-cit-elapsed'), 10);
          if (!isFinite(t0)) { el.textContent = ''; return; }
          var s = Math.max(0, Math.floor((now - t0) / 1000));
          el.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
        });
      }
      tick();
      setInterval(tick, 1000);
    })();
    // FK-003b L06: a lezáró sor MEGMARAD, de a kurátor elteheti, ha elolvasta.
    // Csak a képernyőről tünteti el — a kimenet a szerveren a TTL-jéig él tovább,
    // tehát a „kész" tény nem vész el, csak ez a sáv.
    (function () {
      var x = document.querySelector('[data-gen-dismiss]');
      if (!x) return;
      x.addEventListener('click', function () {
        var bar = x.closest('[data-gen-done]');
        if (bar) bar.remove();
      });
    })();
  </script>`;
}

/**
 * LEAD-NAPLÓ a felületen — jóváhagyott terv: `assets/design-refs/console/lead-lastedit/` (A).
 *
 * KÖT: minden fül második sora „<név> · <mikor>"; nincs adat → „—" (soha nem üres, és soha
 * nem hazudik szerzőt); a három szereplő-fajta (operátor / a szállás tulaja / rendszer)
 * megkülönböztethető — a monogram-pötty `data-k` szerint színeződik.
 */
function actorName(e: LeadActivityEntry, lang: string): string {
  if (e.kind === "owner") return T(lang, "a szállás tulaja");
  if (e.kind === "system") return T(lang, "rendszer");
  return e.label ?? T(lang, "operátor");
}

function actorDot(e: LeadActivityEntry, lang: string): string {
  const k = e.kind === "operator" ? "op" : e.kind === "owner" ? "ext" : "sys";
  const ch = e.kind === "operator" ? (e.label ?? "?").slice(0, 1).toUpperCase() : e.kind === "owner" ? "T" : "R";
  return `<span class="con-av" data-k="${k}" aria-hidden="true" title="${esc(actorName(e, lang))}">${esc(ch)}</span>`;
}

/** „ma 13:20" · „tegnap 16:20" · „10.02. 10:03" — in the operator's (Budapest) wall clock. */
// ONE formatter for the whole process (2026-11-26, profiled on the VPS): building three
// Intl.DateTimeFormat objects per call was 87% of the dashboard's replies block — 92 replies,
// their threads and answers, ~8 s CPU per render. The output is unchanged.
const WHEN_SHORT_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Budapest",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function whenShort(iso: string, lang: string, now: Date = new Date()): string {
  const fmt = (d: Date) => WHEN_SHORT_FMT.format(d); // "2026-10-05, 13:20"
  const [day, time] = fmt(new Date(iso)).split(", ") as [string, string];
  const today = fmt(now).split(", ")[0];
  const yesterday = fmt(new Date(now.getTime() - 86_400_000)).split(", ")[0];
  if (day === today) return T(lang, "ma {t}", { t: time });
  if (day === yesterday) return T(lang, "tegnap {t}", { t: time });
  return `${day.slice(5).replace("-", ".")}. ${time}`;
}

function tabWhoLine(e: LeadActivityEntry | undefined, lang: string): string {
  if (!e) return `<span class="con-ltab__who">—</span>`;
  return `<span class="con-ltab__who">${actorDot(e, lang)}${esc(actorName(e, lang))} · ${esc(whenShort(e.at, lang))}</span>`;
}

/** Plan ④: „Létrehozta: <név>" under the card's subtitle; older mocks say so honestly. */
function mockCreatorLine(a: ArtifactView, activity: LeadActivityView, lang: string): string {
  const c = activity.creators.get(a.id);
  if (c)
    return `<span class="con-mk__by">${actorDot(c, lang)}<span>${T(lang, "Létrehozta:")} <b>${esc(actorName(c, lang))}</b>${
      c.curated ? ` · ${T(lang, "kurátori szöveggel")}` : ""
    }</span></span>`;
  const beforeLog = !activity.since || a.generatedAt < activity.since;
  return `<span class="con-mk__by">${
    beforeLog ? T(lang, "Létrehozta: nem rögzített (a napló előtti mock)") : T(lang, "Létrehozta: nem rögzített")
  }</span>`;
}

/** Plan ⑤: the decision's real author; the old hard-coded "console" rows are „nem rögzített". */
function deciderName(by: string | null, lang: string): string {
  if (!by || by === "console") return T(lang, "nem rögzített");
  if (by === "buyer_order") return T(lang, "a szállás tulaja");
  return by;
}

interface LeadTab {
  readonly id: string;
  readonly label: string;
  /** Shown as a badge on the tab; 0 renders as a muted zero (present ≠ hidden). */
  readonly count?: number;
  /** Fut valami ezen a fülön? Lüktető pötty — a futás ott is látszik, ahol a kurátor
   *  éppen NEM áll (FK-003b ②: a generálás egy másik fülön némán zajlott). */
  readonly busy?: boolean;
  /**
   * MIT TALÁL a kurátor ezen a fülön — jóváhagyott terv ③
   * (`assets/design-refs/console/lead-page/`).
   *
   * ⛔ MIÉRT: hét fülből hat viselt magyarázat nélküli SZÁMOT, a „Fotók" egyet sem — így a
   * hiányzó szám „üres"-nek olvasódott, pedig nem az volt. Egy szám önmagában nem mondja
   * meg, MIT számol; a mondat igen, és a „Fotók" sem lóg ki tőle.
   */
  readonly say: string;
  readonly body: string;
}

/**
 * Dossier tab strip + sheet.
 *
 * The tabs are real anchors, so the page still works with JavaScript off (every
 * panel visible, the anchor jumps to it) and so the server's existing
 * redirect-with-hash routes keep landing on the right section. The script turns
 * them into a switcher and syncs the hash both ways.
 */
function leadTabs(tabs: readonly LeadTab[], activity: LeadActivityView = EMPTY_ACTIVITY): string {
  const lang = consoleLang();
  const bar = tabs
    .map(
      (t, i) =>
        `<a class="con-ltab${i === 0 ? " on" : ""}" href="#${esc(t.id)}" data-tab="${esc(t.id)}"
            role="tab" aria-selected="${i === 0}" aria-controls="${esc(t.id)}"><span class="con-ltab__name">${esc(t.label)}` +
        // ⛔ A SZÁM KIVEZETVE a fülsorról (jóváhagyott terv ③): magyarázat nélkül nem
        // mondta meg, MIT számol, a „Fotók" fül pedig egyet sem viselt, és ezért
        // „üres"-nek olvasódott. A helyét a fülsor alatti MONDAT vette át.
        `${t.busy ? `<span class="tabdot" title="${T(lang, "fut valami ezen a fülön")}"></span>` : ""}</span>` +
        // lead-lastedit (A) ①②: the second line — who touched this tab last, and when.
        `${tabWhoLine(activity.lastByTab.get(t.id), lang)}</a>`,
    )
    .join("");
  const panes = tabs
    .map(
      (t, i) =>
        `<section class="con-tabp${i === 0 ? " on" : ""}" id="${esc(t.id)}" role="tabpanel">${t.body}</section>`,
    )
    .join("");
  // A mondatok GÉPI szótára: a szkript innen veszi a szöveget fül-váltáskor, tehát a
  // felirat és a fül nem tud szétcsúszni (egy kézzel karbantartott JS-objektum igen).
  const says = tabs.map((t) => `<span data-say-for="${esc(t.id)}" hidden>${esc(t.say)}</span>`).join("");
  return `<div class="con-ltabs">
      <div class="con-ltabs__head">
        <nav class="con-ltabs__bar" role="tablist" aria-label="${T(lang, "Lead-szekciók")}">${bar}</nav>
        <p class="con-ltabs__say" data-cit-tabsay>${esc(tabs[0]?.say ?? "")}</p>
      </div>
      <span hidden data-say-store>${says}</span>
      <div class="con-ltabs__sheet">${panes}</div>
    </div>
    <script>
      (function () {
        var root = document.querySelector('.con-ltabs');
        if (!root) return;
        var tabs = root.querySelectorAll('.con-ltab');
        var panes = root.querySelectorAll('.con-tabp');
        // Pin the sticky tab strip just below the sticky top menu, whose height
        // changes when it wraps on a phone — measure it live rather than guess.
        var topBar = document.querySelector('.con-top');
        // A ragadás a fülsort ÉS az alatta álló mondatot EGYÜTT viszi (jóváhagyott terv 3).
        // MÉRVE: amíg csak a sáv ragadt, a pinnelt sáv (top=60, bottom=111) TELJESEN
        // rátakart a mondatra (top=59, bottom=78) — a lap kiírta, de az operátor nem látta.
        // Teljes-lapos képen ez sosem látszott volna, csak geometriával.
        var bar = root.querySelector('.con-ltabs__head') || root.querySelector('.con-ltabs__bar');
        function syncStickyTop() { if (topBar && bar) bar.style.top = topBar.offsetHeight + 'px'; }
        syncStickyTop();
        window.addEventListener('resize', syncStickyTop);
        // Legacy anchors the server already redirects to — they must keep working.
        var ALIAS = { 'mock-artifacts': 'ls-mocks', 'prospects': 'ls-outreach', 'ls-generate': 'ls-mocks' };
        function show(id) {
          var found = false;
          for (var i = 0; i < panes.length; i++) {
            var on = panes[i].id === id;
            panes[i].classList.toggle('on', on);
            if (on) found = true;
          }
          if (!found) return false;
          for (var j = 0; j < tabs.length; j++) {
            var sel = tabs[j].getAttribute('data-tab') === id;
            tabs[j].classList.toggle('on', sel);
            tabs[j].setAttribute('aria-selected', sel ? 'true' : 'false');
          }
          // A FÜLSOR ALATTI MONDAT KÖVETI A VÁLTÁST (jóváhagyott terv 3). A szöveget a
          // kiszolgáló írta le fülönként (data-say-for attribútum), nem a szkript tartja
          // karban — így a mondat és a fül tartalma nem tud szétcsúszni.
          // FIGYELEM: ez a blokk egy template literal BELSEJÉBEN él, ezért itt visszapipa
          // (backtick) nem szerepelhet — az lezárná a sztringet.
          var say = root.querySelector('[data-cit-tabsay]');
          var src = root.querySelector('[data-say-for="' + id + '"]');
          if (say && src) say.textContent = src.textContent;
          return true;
        }
        function fromHash() {
          var h = location.hash.replace(/^#/, '');
          if (!h) return false;
          if (show(ALIAS[h] || h)) return true;
          // ⛔ A horgony egy PANELEN BELÜLI elemre is mutathat (pl. egy mock-kártya:
          // "#a-<artifactId>"). Eddig az ilyen hash-re a show() egyszerűen hamisat
          // adott, és a fül NEM váltott — vagyis a szerver odaküldte a kurátort egy
          // kártyához, ami egy REJTETT fülön ült. A kép-kapu megtagadás-képernyője
          // pontosan így lett volna láthatatlan.
          var el = document.getElementById(h);
          if (!el) return false;
          var pane = el.closest('.con-tabp');
          if (!pane || !show(pane.id)) return false;
          // A két RAGADÓS sáv (felső menü + fülsor) rátakarna a célelem tetejére —
          // és a legfontosabb sor pont a fejléce. Mérve tesszük odébb, nem tippelt
          // pixellel: a menü magassága telefonon a tördeléstől függ.
          var off = (topBar ? topBar.offsetHeight : 0) + (bar ? bar.offsetHeight : 0) + 10;
          var y = el.getBoundingClientRect().top + window.pageYOffset - off;
          window.scrollTo({ top: y < 0 ? 0 : y });
          return true;
        }
        for (var k = 0; k < tabs.length; k++) {
          tabs[k].addEventListener('click', function (e) {
            e.preventDefault();
            var id = this.getAttribute('data-tab');
            if (!show(id)) return;
            history.replaceState(null, '', '#' + id);
            // Bring the strip into view: after a long panel the tabs are off-screen.
            // Reduced-motion honored — and the smooth scroll also poisoned the test
            // runner's screenshots (stale sticky-bar layer captured mid-scroll).
            var motion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
            root.scrollIntoView({ block: 'start', behavior: motion });
          });
        }
        window.addEventListener('hashchange', fromHash);
        fromHash();
      })();
    </script>`;
}

/**
 * One lightbox gallery for the whole lead page: the lead's real photos AND the
 * full-page template samples. Both are "look closely and compare" jobs, so both
 * need the same three things — open large, STEP between items without closing,
 * and scroll (a template sample is a whole page, far taller than the viewport).
 *
 * Opening a photo in a new tab, as this did before, loses the set: the operator
 * lands on a bare image with no way back to the next one.
 *
 * Pure DOM, no dependencies. `citLb.open(items, i)` takes [{src, cap}].
 */
function galleryScript(): string {
  const lang = consoleLang();
  return `<div id="cit-lb" class="cit-lb" hidden role="dialog" aria-modal="true" aria-label="${T(lang, "Képnézegető")}">
      <div class="cit-lb__bar">
        <span class="cit-lb__cap" id="cit-lb-cap"></span>
        <button type="button" class="cit-lb__btn" id="cit-lb-x" aria-label="${T(lang, "Bezárás (Esc)")}">×</button>
      </div>
      <button type="button" class="cit-lb__btn cit-lb__nav cit-lb__nav--prev" id="cit-lb-prev" aria-label="${T(lang, "Előző (←)")}">‹</button>
      <div class="cit-lb__stage" id="cit-lb-stage"><img id="cit-lb-img" alt=""></div>
      <button type="button" class="cit-lb__btn cit-lb__nav cit-lb__nav--next" id="cit-lb-next" aria-label="${T(lang, "Következő (→)")}">›</button>
    </div>
    <script>
      var citLb = (function () {
        var items = [], i = 0;
        var box, img, cap, prev, next, stage;
        function els() {
          box = box || document.getElementById('cit-lb');
          img = img || document.getElementById('cit-lb-img');
          cap = cap || document.getElementById('cit-lb-cap');
          prev = prev || document.getElementById('cit-lb-prev');
          next = next || document.getElementById('cit-lb-next');
          stage = stage || document.getElementById('cit-lb-stage');
        }
        function show() {
          els();
          var it = items[i]; if (!it) return;
          img.src = it.src; img.alt = it.cap || '';
          cap.textContent = (items.length > 1 ? (i + 1) + '/' + items.length + ' · ' : '') + (it.cap || '');
          prev.disabled = i <= 0; next.disabled = i >= items.length - 1;
          prev.hidden = next.hidden = items.length < 2;
          stage.scrollTop = 0; // a new image always starts at ITS top, not the last scroll position
        }
        function open(list, start) {
          els();
          items = list || []; i = Math.max(0, Math.min(start || 0, items.length - 1));
          if (!items.length) return;
          box.hidden = false; document.body.style.overflow = 'hidden'; show();
        }
        function close() { els(); box.hidden = true; document.body.style.overflow = ''; }
        function step(d) { if (i + d >= 0 && i + d < items.length) { i += d; show(); } }
        document.addEventListener('DOMContentLoaded', function () {
          els();
          document.getElementById('cit-lb-x').onclick = close;
          prev.onclick = function (e) { e.stopPropagation(); step(-1); };
          next.onclick = function (e) { e.stopPropagation(); step(1); };
          // Click the backdrop to close, but never a click on the image itself.
          stage.onclick = function (e) { if (e.target === stage) close(); };
        });
        document.addEventListener('keydown', function (e) {
          els(); if (box.hidden) return;
          if (e.key === 'Escape') close();
          else if (e.key === 'ArrowLeft') step(-1);
          else if (e.key === 'ArrowRight') step(1);
        });
        return { open: open, close: close };
      })();

      /* E-MAIL ROWS on the „Adatok” form (ADR-0321, approved plan lead-multi-email A).
         Row 1 is always the primary: promoting a row moves it to the top. A pasted list
         splits into rows; the same mailbox (case and +tag folded — the opt-out's key) is
         skipped and the note says so. The server re-checks everything (all-or-nothing). */
      (function () {
        var RE = /^[a-zA-Z0-9.!#$%&'*+\\/=?^_\`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
        function key(v) { return String(v || '').trim().toLowerCase().replace(/\\+[^@]*(?=@)/, ''); }
        function split(s) {
          return String(s || '').replace(/mailto:/gi, ' ').split(/[;,\\s]+/)
            .map(function (t) { return t.replace(/^[<("']+|[>)"'.]+$/g, '').trim(); })
            .filter(Boolean);
        }
        function init(box) {
          var list = box.querySelector('.con-emails__list');
          var tpl = box.querySelector('template');
          var note = box.querySelector('.con-emails__note');
          function rows() { return Array.prototype.slice.call(list.querySelectorAll('.con-emails__row')); }
          function renumber() {
            rows().forEach(function (r, i) {
              var rad = r.querySelector('input[type=radio]');
              rad.value = String(i); rad.checked = i === 0;
              r.classList.toggle('is-prim', i === 0);
              r.querySelector('input[name=email]').setAttribute('aria-label', 'E-mail ' + (i + 1));
            });
          }
          function check(r) {
            var inp = r.querySelector('input[name=email]'), v = inp.value.trim(), msg = '';
            if (v) {
              if (v.indexOf('@') < 0) msg = box.dataset.msgAt;
              else if (!RE.test(v)) msg = box.dataset.msgBad;
              else {
                var k = key(v), dup = rows().filter(function (o) { return o !== r && key(o.querySelector('input[name=email]').value) === k; })[0];
                if (dup && rows().indexOf(dup) < rows().indexOf(r)) msg = box.dataset.msgDup + ' ' + dup.querySelector('input[name=email]').value.trim();
              }
            }
            var old = r.querySelector('.con-emails__err'); if (old) old.remove();
            r.classList.toggle('is-bad', Boolean(msg));
            if (msg) { var e = document.createElement('span'); e.className = 'con-emails__err'; e.textContent = msg; r.querySelector('.con-emails__in').appendChild(e); }
          }
          function newRow(v) {
            var r = tpl.content.firstElementChild.cloneNode(true);
            r.querySelector('input[name=email]').value = v || '';
            bind(r); return r;
          }
          /* Replace row r by one row per token (existing mailboxes skipped). */
          function spread(r, tokens) {
            var taken = {}, skipped = [], after = r;
            rows().forEach(function (o) { if (o !== r) { var v = o.querySelector('input[name=email]').value.trim(); if (v) taken[key(v)] = v; } });
            var fresh = [];
            tokens.forEach(function (t) {
              if (RE.test(t) && taken[key(t)] !== undefined) { skipped.push(t + ' (' + taken[key(t)] + ')'); return; }
              taken[key(t)] = t; fresh.push(t);
            });
            if (!fresh.length) fresh.push('');
            r.querySelector('input[name=email]').value = fresh[0];
            fresh.slice(1).forEach(function (t) { var n = newRow(t); after.after(n); after = n; });
            renumber();
            rows().forEach(check);
            note.textContent = skipped.length ? box.dataset.msgSkip + ' ' + skipped.join('; ') : '';
            return after;
          }
          function bind(r) {
            var inp = r.querySelector('input[name=email]');
            inp.addEventListener('paste', function (e) {
              var txt = (e.clipboardData || window.clipboardData).getData('text');
              var toks = split(txt);
              if (toks.length < 2) return;
              e.preventDefault();
              var head = (inp.value.slice(0, inp.selectionStart) + inp.value.slice(inp.selectionEnd)).trim();
              var last = spread(r, (head ? [head] : []).concat(toks));
              last.querySelector('input[name=email]').focus();
            });
            inp.addEventListener('blur', function (e) {
              if (!r.isConnected) return;
              var toks = split(inp.value);
              if (toks.length > 1) { spread(r, toks); return; }
              /* Focus going to Save: an inserted error line would push the button from
                 under the pointer and the click would miss — the server says it instead. */
              if (e.relatedTarget && e.relatedTarget.type === 'submit') return;
              check(r);
            });
            inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } });
            r.querySelector('input[type=radio]').addEventListener('change', function () { list.prepend(r); renumber(); });
            r.querySelector('.con-emails__del').addEventListener('click', function () {
              r.remove();
              if (!rows().length) list.appendChild(newRow(''));
              renumber(); rows().forEach(check); note.textContent = '';
            });
          }
          rows().forEach(bind);
          box.querySelector('.con-emails__add').addEventListener('click', function () {
            var empty = rows().filter(function (o) { return !o.querySelector('input[name=email]').value.trim(); })[0];
            if (!empty) { empty = newRow(''); list.appendChild(empty); renumber(); }
            empty.querySelector('input[name=email]').focus();
          });
        }
        document.addEventListener('DOMContentLoaded', function () {
          Array.prototype.forEach.call(document.querySelectorAll('[data-cit-emails]'), init);
        });
      })();

      /** Open whatever the website field currently holds (typed or saved). */
      function citOpenSite(btn){
        var f = btn.closest('.con-edit-site');
        var inp = f && f.querySelector('input[name=website]');
        var v = inp && inp.value.trim();
        if (!v) { if (inp) inp.focus(); return; }
        if (!/^https?:\\/\\//i.test(v)) v = 'https://' + v;
        window.open(v, '_blank', 'noopener');
      }
      function citTplPick(inp){
        // Multi-select: toggle ONLY this card; the preview follows the last one turned on.
        var lab=inp.closest('.tpl-card');if(lab)lab.classList.toggle('on',inp.checked);
        // K2 / S-1: the walk read-out opens with the walk template's tick; the preview
        // warning follows the template the preview is showing.
        var wn=document.getElementById('tpl-walk-note');
        if(wn&&inp.value==='walk-through')wn.hidden=!inp.checked;
        var wp=document.getElementById('tpl-walk-prev');
        if(wp&&inp.checked)wp.hidden=inp.value!=='walk-through';
        if(inp.checked){
          // Élő keret: a lead SAJÁT adata fut át a kijelölt sablonon (FK-003b ④).
          // Pillanatkép nélkül marad a minta-kép — és a felirat is azt mondja.
          var f=document.getElementById('tpl-prev-frame');
          if(f){f.src=f.src.replace(/tpl=[^&]*/,'tpl='+encodeURIComponent(inp.value));}
          else{var i=document.getElementById('tpl-prev-img');if(i)i.src='/assets/ui/tpl-'+inp.value+'-prev.jpg';}
        }
        citTplCount();
      }
      /** The button says how many mocks the run will produce — the picker is
       *  multi-select, and a silent second mock is exactly what confused the curator. */
      function citTplCount(){
        var n=document.querySelectorAll('.tpl-cards input[name=template]:checked').length;
        // The generate form's OWN button: the copy panel's "Szöveg újragenerálása" is a .gen-go too.
        var b=document.querySelector('form[action$="/generate"] button.gen-go');if(!b)return;
        var base=b.getAttribute('data-base')||b.textContent.trim();
        b.setAttribute('data-base',base);
        b.textContent = n>1 ? base+' ('+n+' típus)' : (n===1 ? base+' (1 típus)' : base);
        citAiEst(n);
      }
      /** B: the ticked templates' estimated cost, and a warning when the batch would
       *  cross the ceiling (the check runs BEFORE the start, so the run still goes). */
      function citAiEst(n){
        var g=document.querySelector('[data-ai-budget]');if(!g||g.getAttribute('data-lv')==='blocked')return;
        var el=g.querySelector('[data-ai-est]'),ov=document.querySelector('[data-ai-over]');
        var sp=+g.getAttribute('data-spent'),cap=+g.getAttribute('data-cap'),each=+g.getAttribute('data-each');
        var usd=function(x){return '$'+x.toFixed(2)};
        var e=function(t){return String(t).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})};
        var est=n*each;
        if(el)el.innerHTML=n>0?e(g.getAttribute('data-t-run')).replace('{n}',n).replace('{est}','<b>'+usd(est)+'</b>').replace('{after}',usd(sp+est)):e(g.getAttribute('data-t-pick'));
        if(ov){var over=n>0&&sp+est>cap;ov.hidden=!over;if(over)ov.querySelector('span').textContent=g.getAttribute('data-t-over').replace('{n}',n).replace('{est}',usd(est));}
      }
      /** Every template opens as one gallery, starting on the clicked one — the
       *  curator is CHOOSING between layouts, so stepping beats reopening. */
      function citTplGallery(startId){
        var cards = document.querySelectorAll('.tpl-cards input[name=template]');
        var list = [], start = 0;
        for (var k = 0; k < cards.length; k++) {
          var lab = cards[k].closest('.tpl-card');
          list.push({ src: '/assets/ui/tpl-' + cards[k].value + '-full.jpg',
                      cap: (lab && lab.title) || cards[k].value });
          if (cards[k].value === startId) start = k;
        }
        citLb.open(list, start);
      }
      function citTplZoom(){
        var c=document.querySelector('input[name=template]:checked');
        if(c) citTplGallery(c.value);
      }
    </script>`;
}

/** Read-only tenant self-service view (pilot: content edit stays house-side, A2). */
export function tenantAdminPage(v: TenantAdminView): string {
  const lang = consoleLang();
  const mods = v.modules.length
    ? v.modules.map((m) => `<span class="pill">${esc(m)}</span>`).join(" ")
    : `<span class="mut small">${T(lang, "nincs aktív modul")}</span>`;
  const body = `
    <div class="panel">
      <h2>${esc(v.displayName)} ${T(lang, "— oldal-kezelő")}</h2>
      <div class="row" style="margin-top:0">
        <span class="pill approved">${esc(v.siteStatus)}</span>
        <a class="small" href="/site/${esc(v.previewToken)}" target="_blank">${T(lang, "privát előnézet ▸")}</a>
      </div>
      <h3 class="mut small" style="margin-top:18px">Megvett modulok</h3>
      <div class="row">${mods}</div>
      <p class="mut small" style="margin-top:18px">${T(lang, "Ez a nézet csak olvasható. A tartalom és a képek szerkesztését, valamint a nyilvános élesítést (ami fizetéshez kötött) egyelőre nálunk, kézzel végezzük.")}</p>
    </div>`;
  return layout(`${v.displayName} ${T(lang, "— kezelő")}`, body, { chrome: false });
}

/** Melyik küldő-gombot erősíti meg a felugró — ugyanazt indítja, amit a kurátor megnyomott. */
export interface VerdictConfirmView {
  readonly action: "send" | "send-all" | "send-pair";
  readonly blocking: readonly BlockingVerdict[];
  /**
   * A KÉP-lelet — ugyanebben a felugróban (tulajdonosi rendelet, 2026-09-19). Eddig a
   * kurátort egy másik képernyőre küldte, kötelező indoklásért; a kiküldési szándék útjába
   * a rendszer nem állhat így. Null = a lap képeivel nincs baj (vagy nincs mit vállalni).
   */
  readonly photo?: { kind: "broken" | "nophoto"; sentence: string; urls: readonly string[] } | null;
}

/**
 * A KÜLDÉS MEGERŐSÍTÉSE — felugró a generáláskori őr-lelettel (tulajdonosi rendelet,
 * 2026-09-17: „max figyelmeztessen, de ha utána is továbbkattint, menjen ki").
 *
 * ⛔ A GARANCIA A SZERVER, NEM EZ AZ ABLAK. A `<dialog>` `open` attribútummal jön, tehát
 * JS nélkül is LÁTSZIK és működik (csak nem modális); a `showModal()` csak a sötétített
 * háttérért fut. Ez azért így van, mert ebben a házban egy `confirm()` már elszállt egy
 * fordítás aposztrófján, és a visszafordíthatatlan művelet kérdés nélkül futott le — a
 * küldő útvonal ezért a `confirmVerdicts` mező NÉLKÜL nem küld, akkor sem, ha a
 * felugrót bárhogy megkerülik.
 * ⚠️ Az indoklás itt SZÁNDÉKOSAN opcionális (a fotó-kapunál kötelező): a tulaj gyors
 * utat kért. A napló így is rögzíti, ki, mikor és MELYIK leletet vállalta.
 */
function verdictConfirmDialog(prospectId: string, v: VerdictConfirmView): string {
  const lang = consoleLang();
  // ADR-0329: a missing Vera review has NO "send anyway" — the dialog says what to do instead.
  const pending = v.blocking.some((b) => b.value === "pending");
  const items = v.blocking
    .map(
      (b) =>
        `<li><span class="pg-why">${esc(b.label)} — ${
          b.value === "pending"
            ? T(lang, "erre a szövegre még NINCS ellenőrző ítélet")
            : b.key === "reviewVerdict"
              ? T(lang, "Vera SÉRTÉST talált")
              : b.value === "flag"
                ? T(lang, "az őr sértést talált")
                : T(lang, "az őr NEM tudta ellenőrizni")
        }</span>${b.reason ? `<br><span class="mut small">${esc(b.reason)}</span>` : ""}</li>`,
    )
    .join("");
  // A kép-lelet ugyanezen a listán, a SAJÁT mondatával — a kurátor egy helyen látja,
  // mit vállal, és egy kattintással vállalja.
  const photoItem = v.photo
    ? `<li><span class="pg-why">${
        v.photo.kind === "nophoto"
          ? T(lang, "A kiszállított lapon egyetlen szállás-fotó sincs")
          : T(lang, "{n} kép forrása nem érhető el a kiszállított lapon", { n: String(v.photo.urls.length) })
      }</span><br><span class="mut small">${esc(v.photo.sentence)}</span>${
        v.photo.urls.length
          ? `<ul class="mut small" style="margin:4px 0 0">${v.photo.urls
              .slice(0, 6)
              .map((u) => `<li>${esc(u)}</li>`)
              .join("")}</ul>`
          : ""
      }</li>`
    : "";
  return `<dialog class="vg-dlg" id="cit-verdict-confirm" open>
      <div class="pg-head">${ic("alert", 16)} ${
        // A cím arra válaszoljon, ami a leletben van: egy fotó-hiányra „az őr megjelölte"
        // más kérdésre felelne, és a kurátor a rossz dolgot keresné a mockon.
        pending
          ? T(lang, "Erre a szövegre még nincs Vera-ítélet — így nem küldhető ki")
          : v.blocking.length
          ? T(lang, "Az őr megjelölte ezt a mockot — kiküldöd mégis?")
          : T(lang, "A kiszállított lap képeivel baj van — kiküldöd mégis?")
      }</div>
      <p class="pg-lead">${
        pending
          ? T(lang, "Erre a szövegre még nincs Vera-ítélet — így nem küldhető ki, megerősítéssel sem. Előbb rögzítsd az ítéletet a lead lapján, a mock kártyáján.")
          : T(lang, "Ez nem tiltás: a kiküldés a te döntésed. De a levél ezzel a tartalommal megy ki egy idegennek, és nem vonható vissza.")
      }</p>
      <ul class="pg-list">${items}${photoItem}</ul>
      ${
        pending
          ? `<div class="vg-dlg__acts"><a class="vg-dlg__cancel" href="/prospect/${esc(prospectId)}/draft">${T(lang, "Bezárás")}</a></div>`
          : `<form method="post" action="/prospect/${esc(prospectId)}/${esc(v.action)}" class="vg-dlg__form">
        <input type="hidden" name="confirmVerdicts" value="1">
        <label class="small mut" for="cit-vc-reason">${T(lang, "Megjegyzés a naplóba (nem kötelező)")}</label>
        <input id="cit-vc-reason" type="text" name="verdictReason" style="width:100%;padding:7px 9px;margin-top:4px"
          placeholder="${T(lang, "Pl.: a megjelölt tételek a „Minta” jelölésű modul-előnézetben vannak.")}">
        <div class="vg-dlg__acts">
          <a class="vg-dlg__cancel" href="/prospect/${esc(prospectId)}/draft">${T(lang, "Mégsem")}</a>
          <button class="bad" type="submit">${T(lang, "Kiküldöm mégis")}</button>
        </div>
      </form>`
      }
    </dialog>
    <script>
      (function () {
        var d = document.getElementById("cit-verdict-confirm");
        /* Fail-safe: az ablak már nyitva (open attribútum), tehát JS nélkül is látszik.
           Ez csak a sötétített háttérért fut, és előbb bezárja, különben a showModal()
           "already open" hibát dobna. */
        if (d && typeof d.showModal === "function") { try { d.close(); d.showModal(); } catch (e) {} }
      })();
    </script>`;
}

/** Outreach draft page: §C gate verdict + pipeline send button + copy-ready fallback. */
export function outreachDraftPage(
  prospectId: string,
  input: { leadName: string; segment: string | null },
  draft: { subject: string; body: string; link: string },
  check: { verdict: "PASS" | "FLAG"; reasons: string[]; identity?: readonly IdentityProblem[] },
  contactEmail: string | null = null,
  notice: { ok: boolean; text: string } | null = null,
  // Mobile channel = the ADR-0083 MMS+SMS pair + per-channel send state (ADR-0082):
  // independent one-shots, and the surface must say the state BEFORE the operator
  // clicks — the block used to surface only as a rejection afterwards.
  channel: {
    /** The PAIR's companion SMS (the exact outgoing text). */
    sms: { text: string };
    phone: string | null;
    emailSentAt?: string | null;
    /** ADR-0122: this ADDRESS already got a cold mail — possibly on ANOTHER row. */
    emailAddressMailed?: boolean;
    smsSentAt?: string | null;
    /** ADR-0083: the MMS act's stamp = the pair's claim. */
    mmsSentAt?: string | null;
    /** Live pair job (in-process registry) — null when nothing is running. */
    pairJob?: { phase: "mms" | "sms" | "done" | "failed"; error?: string; mmsMessageId?: string } | null;
    /** Non-null = the cold-outreach allowlist would refuse this number (ADR-0082). */
    smsBlockedReason?: string | null;
    /** State of the EXACT image the MMS would carry (Elek FK-004 H1): without it
     * there is no pair, so the button is dead and the reason is on the screen. */
    mmsPreview?: HeroShotState | null;
    /** ADR-0430: the queued/sent pair's queue row with its channel and measurements (messenger card). */
    messenger?: MessengerOutreachView | null;
  } | null = null,
  /** Parent lead — the draft is a SUB-page and must offer a way back to it. */
  leadId: string | null = null,
  /**
   * „Mehet ki most?" straight from the send path (describeMailSendability) — the
   * question the operator is actually asking when looking at this screen. Undefined
   * means the caller could not probe; the line is then omitted rather than guessed.
   */
  sendable?: MailSendability,
  /**
   * A KÜLDÉS MEGERŐSÍTÉSE (tulajdonosi rendelet, 2026-09-17): a generáláskori őr-lelet
   * nem tiltja a kiküldést, csak figyelmeztet — a kurátor a második kattintással küld.
   * Non-null = a küldő útvonal visszafordult ide, mert van megerősítetlen lelet.
   */
  verdictConfirm?: VerdictConfirmView | null,
): string {
  const lang = consoleLang();
  const pass = check.verdict === "PASS";
  // ⛔ THE BADGE NO LONGER CLAIMS „küldhető" (Elek FK-004 Z1/Z2). It never owned that
  // claim: §C is ONE of NINE gates in sendOutreachMail, so the green pill sat above a
  // red warning with nothing saying which one decides — and it kept saying „küldhető"
  // AFTER the letter had gone out. It now states exactly what it judges; the question
  // the operator actually asks is answered by `sendable` below, which comes from the
  // send path itself.
  // ⚠️ A „(§C)" jelölést az ADR-0126 őre (jogosan) kidobta: a doktrína-szakasz FEJLESZTŐI
  // azonosító, nem felhasználói szöveg. A jelvény attól lett igaz, hogy nem ígér
  // küldhetőséget — nem attól, hogy megnevezi a saját paragrafusát.
  const verdict = pass
    ? `<span class="pill approved">${T(lang, "Jogszerűségi kapu: PASS")}</span>`
    : `<span class="pill rejected">${T(lang, "Jogszerűségi kapu: FLAG — ez tiltja a küldést")}</span>`;
  // „Mehet ki most?" — ONE predicate with the button (describeMailSendability). Absent
  // (undefined) only for callers that cannot probe; then the line is simply not shown,
  // because a screen that GUESSES this is the bug being fixed.
  // ⛔⛔ A SÁV HÁROM MONDATA — és miért nem kettő (tulajdonosi rendelet, 2026-09-19:
  // „megtiltom, hogy a kurátor kiküldeni szándékát bármi meggátolja").
  //
  // MÉRVE ezen a képernyőn: a sáv „E-mail: most NEM küldhető — a jogszerűségi kapu tiltja
  // (az okok lent)"-et írt, miközben (a) a §C-jelvény közvetlenül alatta ZÖLD PASS volt,
  // (b) „az okok" NEM voltak lent — a §C-nek nem volt mondanivalója, tehát üres lista,
  // és (c) ez nem is tiltás volt: a dizájn-őr lelete figyelmeztet, a küldés gomb felugrója
  // a kurátor megerősítésére KIKÜLDI a levelet. A kurátor egy hamis tiltást olvasott egy
  // ártatlan kapu nevével, ezért meg sem nyomta a gombot, ami küldött volna.
  //
  // Ezért: ami a kurátor EGY kattintásával kimegy, az nem „nem küldhető" — az KÉRDÉS.
  // A sáv megnevezi a VALÓDI kaput, kiírja a lelet SAJÁT mondatait, és megmondja a
  // következő mozdulatot.
  const sendableClass = sendable === undefined ? "" : sendable.sendable ? "approved" : sendable.needsConfirm ? "warn" : "rejected";
  const sendableClaim =
    sendable === undefined
      ? ""
      : sendable.sendable
        ? T(lang, "E-mail: most kiküldhető — a küldő-út minden kapuja zöld")
        : sendable.needsConfirm
          ? T(lang, "E-mail: kiküldhető — a küldés gomb előbb megmutatja az őr leletét, és a megerősítéssel kimegy")
          : T(lang, "E-mail: most NEM küldhető — {ok}", {
              ok: esc(
                sendable.gateBlocked
                  ? T(lang, "a jogszerűségi kapu tiltja (lent felsorolva)")
                  : (sendable.reason ?? T(lang, "ismeretlen ok"))),
            });
  // A lelet SAJÁT sorai. ⛔ A §C okait NEM ismételjük: azokat a `reasons` blokk rendereli
  // lejjebb — egy szabály két példányban két igazság egy képernyőn.
  // ⚠️ DEFENZÍV OLVASÁS, és nem a kényelemért: a `scripts/` NINCS típus-ellenőrizve (a
  // tsconfig include-ja csak `src/**`), ezért a kézzel írt őr-fixture-ök a MailSendability
  // régi alakját adják át — a `sendable.reasons.length` rajtuk futásidőben dobott, és ezzel
  // az ÉN változtatásom omlasztott össze egy IDEGEN őrt (outreach-row-truth-check) a
  // commit-kapuban. Egy renderelő függvény ne dőljön el egy hiányzó kiegészítő mezőn.
  const whyLines = sendable?.reasons ?? [];
  const sendableWhy =
    sendable === undefined || sendable.gate == null || sendable.gate === "legal" || !whyLines.length
      ? ""
      : `<ul class="small" style="margin:6px 0 0;color:var(--citui-warn-ink)">${whyLines
          .map((r) => `<li>${esc(r)}</li>`)
          .join("")}</ul>`;
  const sendableBlock =
    sendable === undefined
      ? ""
      : `<div class="row" style="margin-top:8px"><span class="pill pill--claim ${sendableClass}">${sendableClaim}</span></div>${sendableWhy}`;
  // ⚖️ §C.2 FELADÓ-AZONOSÍTÁS — PER FIELD, on the screen where the irreversible
  // button is (Elek FK-004 H2). The letter that went out named "TESZT Szolgáltató
  // e.v. (nem valódi)" in its footer under a green PASS badge; a flat sentence in
  // the reason list would leave the operator with eight env values to guess
  // between, so each fault says WHICH value, what the letter would PRINT, and what
  // the measurement found.
  const identity = check.identity ?? [];
  // ⛔ ONE source for both renderings: the excluded lines are the ones this very
  // list produced (identityReason), not a second regex over the sentences — a
  // predicate in two copies is two truths on one screen.
  const identityLines = new Set(identity.map(identityReason));
  const otherReasons = check.reasons.filter((r) => !identityLines.has(r));
  const reasons = otherReasons.length
    ? `<ul class="small" style="margin-top:8px;color:var(--citui-bad-ink)">${otherReasons
        .map((r) => `<li>${esc(r)}</li>`)
        .join("")}</ul>`
    : "";
  const identityBlock = identity.length
    ? // The page's own box pattern (inline border + radius), because the console
      // stylesheet has no `.card` rule — a class that does not exist renders the
      // most legally consequential block on this screen as loose text.
      `<div style="margin-top:10px;border:1px solid var(--citui-bad);border-radius:10px;padding:14px">
        <div class="row" style="margin-top:0"><b>${T(lang, "A feladó azonosítása nem szállítható")}</b> <span class="pill rejected">${T(lang, "{n} mező", { n: String(identity.length) })}</span></div>
        <p class="mut small" style="margin:6px 0 0">${T(lang, "Ezeket az értékeket a levél KINYOMTATJA (aláírás + a lábazat „A megkeresés küldője:” sora). A kapu a beállítást méri, nem a szöveget — hideg kereskedelmi levél nem mehet ki olyan azonosítással, amit a címzett nem tud visszakeresni (Grt. 6. § / Eker.tv. 4. §).")}</p>
        <ul class="small" style="margin:8px 0 0">${identity
          .map(
            (p) =>
              `<li style="margin-bottom:6px"><b>${esc(p.label)}</b> — <code>${esc(p.env)}</code>${
                p.shown
                  ? `<br>${T(lang, "a kiküldött érték:")} <span style="color:var(--citui-bad-ink)">${esc(p.shown)}</span>`
                  : `<br><span style="color:var(--citui-bad-ink)">${T(lang, "nincs beállítva")}</span>`
              }<br><span class="mut">${esc(p.detail)}</span></li>`,
          )
          .join("")}</ul>
      </div>`
    : "";
  const noticeBlock = notice
    ? `<div class="row" style="margin-top:8px"><span class="pill pill--claim ${notice.ok ? "approved" : "rejected"}">${esc(notice.text)}</span></div>`
    : "";
  // ⚠️ WHERE DO THE LETTER'S LINKS POINT? (Elek FK-004 ④.) Every link in the mail is
  // built from PUBLIC_BASE_URL, and nothing tied that host to the identity the letter
  // signs with — so a letter from "Citoviso" linking to a dev host (or, in prod, to a
  // mistyped one) looked entirely normal on this screen. The host is now stated where
  // the send decision is made, and flagged when it is not our own domain.
  const linkHost = checkOutreachLinkHost();
  const linkHostBlock = linkHost
    ? `<div class="row" style="margin-top:8px"><span class="pill pill--claim${linkHost.mismatch ? " rejected" : ""}">${
        linkHost.mismatch
          ? // ⛔ It says FIGYELMEZTETÉS because it does NOT block (Elek FK-004 Z1): a red
            // pill that reads like a verdict, directly under a green one, left the operator
            // guessing whether the irreversible button was allowed — and it WAS: the letter
            // went out with this warning on screen. A warning must say that it is one.
            T(lang, "⚠ Figyelmeztetés (nem blokkol): a levél linkjei ide mutatnak: {host} — nem a feladó domainje ({domain})", {
              host: esc(linkHost.linkHost),
              domain: esc(linkHost.senderDomain),
            })
          : T(lang, "A levél linkjei ide mutatnak: {host}", { host: esc(linkHost.linkHost) })
      }</span></div>`
    : "";
  // Per-channel one-shot state (ADR-0082/0083). A used channel is stated up front —
  // the operator must not learn from a rejection banner that the button was dead.
  const emailSentAt = channel?.emailSentAt ?? null;
  const smsSentAt = channel?.smsSentAt ?? null;
  const mmsSentAt = channel?.mmsSentAt ?? null;
  const pairJob = channel?.pairJob ?? null;
  const pairRunning = pairJob?.phase === "mms" || pairJob?.phase === "sms";
  /** MMS out, companion SMS not — a broken pair (retry only the SMS half). */
  const pairBroken = Boolean(mmsSentAt && !smsSentAt && !pairRunning);
  const pairDone = Boolean(mmsSentAt && smsSentAt);
  const doneNote = (whenIso: string, what: string): string =>
    `<p class="mut small" style="margin-top:10px">${what} <b>${esc(whenIso.replace("T", " ").slice(0, 16))}</b>. ${T(lang, "Egy csatornán csak egyszer megy ki hideg megkeresés — a MÁSIK csatorna ettől szabad marad.")}</p>`;
  // ⛔ A VISSZAFORDÍTHATATLAN KÜLDÉS A LEVÉL UTÁN ÁLL (jóváhagyott terv „B",
  // assets/design-refs/console/outreach-sticky-send/ — tulajdonosi döntés 2026-09-14).
  // Mérve a régi lapon: a küldés-gomb 670 px (1280) és 1 641 px ≈ két telefon-képernyő
  // (390) távolságra állt a levél KEZDETE előtt, vagyis a kezelő azelőtt nyomta meg,
  // hogy elolvasta volna, amit kiküld. A KÁRTYA mostantól az ÁLLAPOTOT mondja; a gomb
  // a lap alján ragadó sávban él (`sendBar`), a levél alatt.
  // Pipeline send (B szelet): the button is a convenience — every guard
  // (opt-out / channel one-shot / §C) re-runs server-side in sendOutreachMail.
  const emailSendForm =
    !emailSentAt && !channel?.emailAddressMailed && pass && contactEmail
      ? `<form method="post" action="/prospect/${esc(prospectId)}/send" style="margin:0"
           onsubmit="return confirm('${esc(jsStr(T(lang, "Kiküldöd a levelet erre a címre: {email}?", { email: contactEmail })))}')">
           <button type="submit" class="con-ib">${ic("mail", 15)}${T(lang, "Küldés e-mailben — {email}", { email: esc(contactEmail) })}</button>
         </form>`
      : "";
  const sendBlock = emailSentAt
    ? doneNote(emailSentAt, T(lang, "Az e-mail már kiment:"))
    : // ADR-0122: the one-shot is ADDRESS-level. THIS ROW was never mailed, but the
      // ADDRESS was — on another tracked link of the same lead. Without this branch the
      // card shows "még nem ment ki" and a live send button the server will refuse, so
      // the operator confirms an irreversible-looking action and learns from the
      // rejection banner that it was dead — the very failure the mobile card's
      // `smsBlockedReason` exists to prevent.
      channel?.emailAddressMailed
      ? `<p class="mut small" style="margin-top:10px">${T(lang, "Erre a CÍMRE már ment hideg megkeresés egy MÁSIK követett linken — nincs újraküldés. A címzett egy ember akkor is, ha nálunk két sorban szerepel.")}</p>`
      : pass
      ? contactEmail
        ? `<p class="mut small" style="margin-top:10px">${T(lang, "A küldés gombja a lap alján ragadó sávban van, a levél ALATT — előbb olvasd el, amit kiküldesz. A gomb megnyomásakor a jogszerűségi kapu újra lefut, a rendszer elküldi a HTML-levelet, és a link „kiküldve” állapotba kerül.")}</p>
         <p class="mut small" style="margin-top:6px">${T(lang, "VAGY kézzel: másold a tárgyat és a szöveget a saját levelezőprogramodba, küldés után pedig a lead-oldalon nyomd meg a „Megjelölöm kiküldöttként” gombot — enélkül a rendszer nem tud róla, és nem is mér.")}</p>`
        : `<p class="mut small">${T(lang, "A rendszerből küldéshez előbb add meg a címzett e-mail címét a lead-oldal Megkeresés-paneljén. Addig kézzel is mehet: másold a tárgyat és a szöveget a levelezőprogramodba, küldés után pedig a „Megjelölöm kiküldöttként” gomb.")}</p>`
      : `<p class="mut small">${T(lang, "Amíg a jogszerűségi kapu fenn tartja a levelet, nem küldhető ki. A leggyakoribb ok egy hiányzó beállítás: a levél linkjeinek címe, a feladó adatai, vagy a hirdető cégazonosítása — ezeket rendszergazda tudja pótolni.")}</p>`;
  // MOBILE channel — the ADR-0083 MMS+SMS pair, laid out per the approved plan B
  // (assets/design-refs/console/mobile-pair-outreach/): card + full-width timeline.
  const smsText = channel ? channel.sms.text : "";
  const mobilePill = pairDone
    ? `<span class="pill approved">${T(lang, "kiküldve")}</span>`
    : pairBroken
      ? `<span class="pill rejected">${T(lang, "MMS kint, SMS hibázott")}</span>`
      : pairRunning
        ? `<span class="pill">${T(lang, "küldés folyamatban…")}</span>`
        : `<span class="pill">${T(lang, "még nem ment ki")}</span>`;
  // `overflow-wrap:anywhere` — these boxes carry raw machine strings (a failing
  // portal URL, a transport error), and on a 390px phone an unbreakable URL ran
  // off the card: the operator saw half the reason (measured 2026-09-13).
  const failNote = (msg: string): string =>
    `<div style="margin-top:10px;background:color-mix(in srgb, var(--citui-bad) 10%, transparent);color:var(--citui-bad-ink);border-radius:8px;padding:8px 10px;overflow-wrap:anywhere" class="small">${esc(msg)}</div>`;
  // ⛔ Elek FK-004 H1 (2026-09-13): the picture the MMS carries was linked
  // unconditionally, so when it could not be produced the operator got a
  // broken-image icon — with a LIVE "Páros indítása" button right under it. The
  // send itself already refuses without the image (sendOutreachPair), so the only
  // thing missing was saying it BEFORE the click. No image → no pair, stated.
  const preview: HeroShotState = channel?.mmsPreview ?? { kind: "none" };
  const previewReady = preview.kind === "ready";
  // Ugyanaz a szótár, amit a mock-kártya is használ (heroShotFailReason) — a hiba
  // oka nem lehet két különböző mondat két képernyőn.
  const previewReason = preview.kind === "failed" ? heroShotFailReason(preview, lang) : "";
  /** Why the pair cannot start — stated on the button itself, not in a banner. */
  const pairBlocked = !channel?.phone
    ? T(lang, " (nincs szám)")
    : !previewReady
      ? T(lang, " (nincs kép)")
      : null;
  const mobileCardBody = !channel
    ? ""
    : pairDone
      ? doneNote(smsSentAt!, T(lang, "A mobil-páros kiment:"))
      : channel.smsBlockedReason
        ? `<p class="mut small" style="margin-top:10px">${esc(channel.smsBlockedReason)}</p>`
        : !pass
          ? `<p class="mut small">${T(lang, "A jogszerűségi kapu FLAG-jének rendezéséig a mobil-páros sem küldhető.")}</p>`
          : pairRunning
            ? `<p class="mut small" style="margin-top:10px">${T(lang, "Küldés folyamatban — az idővonal lent mutatja, hol tart. A lap magától frissül.")}</p>`
            : pairBroken
              ? failNote(pairJob?.error ?? T(lang, "A kísérő SMS nem ment ki — a lead LÁTTA a képet, a pár claimje marad."))
              : `${pairJob?.phase === "failed" && pairJob.error ? failNote(pairJob.error) : ""}
                 ${
                   previewReady
                     ? ""
                     : preview.kind === "running"
                       ? `<p class="mut small" style="margin-top:10px">${T(lang, "A kimenő kép még készül — amíg nem látod, a párost nem indítjuk.")}</p>`
                       : failNote(
                           T(lang, "A kimenő MMS képe nem áll elő, ezért a páros nem indítható: {reason}", {
                             reason: previewReason,
                           }),
                         )
                 }
                 ${
                   // ⛔ A TILTOTT GOMB MONDJA MEG A KIUTAT IS (Elek FK-004 Z6). A felirat
                   // „(nincs szám)"-ot írt, a gomb tiltott volt — de sehol nem derült ki,
                   // HOL lehet számot pótolni, és a kártyán nincs mező hozzá (a szám a lead
                   // adata, nem a linké). A kiút oda kerül, ahol a hiány látszik.
                   !channel.phone && leadId
                     ? `<p class="mut small" style="margin-top:10px">${T(lang, "Telefonszám nélkül a páros nem indítható. A számot a lead adatlapján, a „Begyűjtött adatok — szerkeszthető” panelen tudod megadni:")} <a href="/lead/${esc(leadId)}">${T(lang, "ugrás a lead adataihoz ▸")}</a></p>`
                     : ""
                 }
                 <p class="mut small" style="margin-top:10px">${T(lang, "A páros indítása a lap alján ragadó sávban van, a levél ALATT.")}</p>`;
  /** The mobile pair's IRREVERSIBLE action — lives in the bottom bar, never on the card. */
  const pairSendForm = !channel
    ? ""
    : pairDone || channel.smsBlockedReason || !pass || pairRunning
      ? ""
      : pairBroken
        ? `<form method="post" action="/prospect/${esc(prospectId)}/send-pair-sms" style="margin:0">
             <button type="submit">${T(lang, "SMS újra")}</button>
           </form>`
        : `<form method="post" action="/prospect/${esc(prospectId)}/send-pair" style="margin:0"
             onsubmit="return confirm('${esc(jsStr(T(lang, "Kiküldöd a párost? VALÓDI MMS (kép) + SMS (link) megy ki a címzett telefonjára, és nem vonható vissza.")))}')">
             <button type="submit"${pairBlocked ? " disabled" : ""}>${T(lang, "Páros indítása")}${pairBlocked ?? ` — ${esc(channel.phone!)}`}</button>
           </form>`;
  // Timeline states, derived from stamps + the live job (plan B contract §2/§4).
  const step1 = mmsSentAt ? "done" : pairJob?.phase === "mms" ? "run" : pairJob?.phase === "failed" && !mmsSentAt ? "fail" : "";
  const step2 = smsSentAt ? "done" : pairJob?.phase === "sms" ? "run" : pairBroken ? "fail" : "";
  const stepStyle = (s: string): string =>
    s === "done"
      ? "background:var(--citui-ok-soft);border-color:transparent;color:var(--citui-ok-ink)"
      : s === "run"
        ? "border-color:var(--citui-info);color:var(--citui-link-ink)"
        : s === "fail"
          ? "background:color-mix(in srgb, var(--citui-bad) 12%, transparent);border-color:transparent;color:var(--citui-bad-ink)"
          : "color:var(--citui-muted)";
  const badge = (label: string, s: string): string =>
    `<div style="width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;border:1px solid var(--citui-line-strong);font-size:13px;font-weight:600;${stepStyle(s)}">${label}</div>`;
  // ADR-0430: once the pair is queued, the S10 decides the channel — the messenger card shows
  // where it went and what came back; the MMS timeline below stays for the MMS+SMS path.
  const messengerCard = channel?.messenger ? messengerCardHtml(channel.messenger, prospectId, smsText, lang) : "";
  const timelineBlock = !channel
    ? ""
    : channel.messenger && channel.messenger.channel !== "mms" && channel.messenger.status !== "failed"
      ? messengerCard
      : `${messengerCard}<div style="border:1px solid var(--citui-line);border-radius:10px;padding:14px;margin-top:14px">
      <div style="display:grid;grid-template-columns:34px 1fr;gap:10px;padding:6px 0;border-bottom:1px dashed var(--citui-line)">
        ${badge("1", step1)}
        <div><b class="small">${T(lang, "MMS — a látványterv képe")}</b>
          <p class="mut small" style="margin:3px 0 0">${T(lang, "~60–90 másodperc a modemen; közben az SMS-küldés szünetel, a várakozó üzenetek sorban maradnak (nem vesznek el). A feladó a gép fő SIM-kártyája.")}</p>
          ${
            previewReady
              ? `<img src="/prospect/${esc(prospectId)}/mms-preview.jpg" alt="${T(lang, "a kimenő MMS képe")}" style="max-width:190px;border-radius:8px;border:1px solid var(--citui-line);margin-top:6px;display:block">`
              : preview.kind === "running"
                ? `<p class="small" id="cit-mms-prev-run" style="margin:6px 0 0;color:var(--citui-link-ink)">${T(lang, "A kimenő kép készül a látványtervből — a lap magától megmutatja, amint megvan.")}</p>`
                : `<div id="cit-mms-prev-fail" style="margin-top:6px;background:color-mix(in srgb, var(--citui-bad) 10%, transparent);color:var(--citui-bad-ink);border-radius:8px;padding:8px 10px;overflow-wrap:anywhere" class="small">
                     ${T(lang, "⛔ NINCS KIMENŐ KÉP — {reason}. Amíg nem látod a képet, a páros nem indítható (MMS kép nélkül nincs értelme).", { reason: previewReason })}
                   </div>
                   <form method="post" action="/prospect/${esc(prospectId)}/mms-preview" style="margin-top:8px">
                     <button type="submit">${T(lang, "Kép előállítása újra")}</button>
                   </form>`
          }
          ${step1 === "done" ? `<p class="small" style="margin:4px 0 0;color:var(--citui-ok-ink)">✓ ${T(lang, "az MMSC befogadta")}${pairJob?.mmsMessageId ? ` — message-id: ${esc(pairJob.mmsMessageId.slice(0, 8))}…` : ""}</p>` : ""}
          ${step1 === "run" ? `<p class="small" style="margin:4px 0 0;color:var(--citui-link-ink)">⏳ ${T(lang, "feltöltés a modemen…")}</p>` : ""}
        </div>
      </div>
      <div style="display:grid;grid-template-columns:34px 1fr;gap:10px;padding:10px 0;border-bottom:1px dashed var(--citui-line)">
        ${badge("2", step2)}
        <div><b class="small">${T(lang, "Kísérő SMS — az élő link (a jogi kötelezők a linkelt oldalon)")}</b>
          <div id="smsbody" style="font:12.5px/1.5 ui-monospace,monospace;border:1px solid var(--citui-line);border-radius:8px;padding:8px;margin-top:6px;word-break:break-word;white-space:pre-wrap">${esc(smsText)}</div>
          <p class="mut small" style="margin:4px 0 0">${T(lang, "A szöveg meghívás; a jogalap-tájékoztatás és a leiratkozás a megnyitott előnézet-oldal lábában van.")}</p>
          ${step2 === "done" ? `<p class="small" style="margin:4px 0 0;color:var(--citui-ok-ink)">✓ ${T(lang, "az SMS elment — a pár teljes.")}</p>` : ""}
          ${step2 === "fail" ? `<p class="small" style="margin:4px 0 0;color:var(--citui-bad-ink)">⛔ ${T(lang, "a lépés hangosan bukott — fent az „SMS újra” gomb.")}</p>` : ""}
        </div>
      </div>
      <div style="display:grid;grid-template-columns:34px 1fr;gap:10px;padding:10px 0 4px">
        ${badge("✓", pairDone ? "done" : "")}
        <div><b class="small">${T(lang, "A pár = EGY megkeresés")}</b>
          <p class="mut small" style="margin:3px 0 0">${T(lang, "Egy foglalás, egy ellenőrzés-sor: leiratkozás, jogszerűségi kapu, a mock ellenőrzései, a megkeresési ablak (hétköznap {mf}–{mt} óra; a kísérő SMS {sf}–{st} óra között) és az engedélyezett számok listája. Újraküldés nincs.", { mf: MOCK_OUTREACH_WINDOW.fromHour, mt: MOCK_OUTREACH_WINDOW.toHour, sf: SEND_WINDOW.fromHour, st: SEND_WINDOW.toHour })}</p>
        </div>
      </div>
    </div>
    ${pairRunning ? `<script>setTimeout(function(){location.replace(location.pathname)},4000)</script>` : ""}
    ${
      // The image render is followed by POLLING a state endpoint, not by a periodic
      // reload: the draft page carries the post-send notice in its query string
      // (?kuldes=…), and a timed reload of `location.pathname` would erase the very
      // confirmation the operator just earned. One reload, when the state changes.
      preview.kind === "running"
        ? `<script>
        (function(){
          var u = "/prospect/${esc(prospectId)}/mms-preview-state";
          var t = setInterval(function(){
            fetch(u, { credentials: "same-origin" })
              .then(function(r){ return r.json(); })
              .then(function(s){ if (s && s.kind !== "running") { clearInterval(t); location.replace(location.href); } })
              .catch(function(){});
          }, 3000);
        })();
      </script>`
        : ""
    }`;
  const statePill = (sentAt: string | null, addressMailed = false): string =>
    sentAt
      ? `<span class="pill approved">${T(lang, "kiküldve")}</span>`
      : // ADR-0122: THIS row was never mailed, but the ADDRESS was. A bare "még nem ment
        // ki" next to the explanation below would be the same half-truth the lead
        // header carried — technically about the row, read as "this can still go out".
        addressMailed
        ? `<span class="pill approved">${T(lang, "a CÍMRE már ment ki")}</span>`
        : `<span class="pill">${T(lang, "még nem ment ki")}</span>`;
  // ONE-CLICK combined send (owner request, 2026-08-30): offered ONLY while BOTH
  // channels are actually startable — a combined button over a half-dead pair
  // would promise what the server then refuses (the ADR-0082 lesson: state up
  // front, not in a rejection banner). Otherwise the per-channel buttons stand.
  const bothStartable =
    pass &&
    Boolean(contactEmail) &&
    !emailSentAt &&
    Boolean(channel?.phone) &&
    !mmsSentAt &&
    !pairRunning &&
    !pairBroken &&
    !channel?.smsBlockedReason &&
    // …and the MMS actually HAS a picture. This button starts the pair too, so
    // without the image it would promise exactly what the server then refuses.
    previewReady;
  const allBlock = bothStartable
    ? `<form method="post" action="/prospect/${esc(prospectId)}/send-all" style="margin:0"
         onsubmit="${esc(`if(!confirm('${jsStr(T(lang, "Kiküldöd MINDKÉT csatornán? VALÓDI e-mail + MMS (kép) + SMS (link) megy ki, és nem vonható vissza."))}'))return false;var b=this.querySelector('button');b.disabled=true;b.textContent='${jsStr(T(lang, "Küldés folyamatban…"))}'`)}">
         <button type="submit">${T(lang, "Indítás MINDKÉT csatornán — e-mail + MMS+SMS páros")}</button>
       </form>`
    : "";
  const channelBlock = `<div style="margin-top:10px">
      <div class="small mut" style="margin-bottom:6px">${T(lang, "Küldési csatorna — állapot és címzett (a két csatorna külön-külön egyszer küldhető); a KÜLDÉS a lap alján, a levél alatt:")}</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px">
        <div style="border:1px solid var(--citui-line);border-radius:10px;padding:14px">
          <div class="row" style="margin-top:0"><b>E-mail</b> ${statePill(emailSentAt, Boolean(channel?.emailAddressMailed))} ${contactEmail ? `<span class="pill approved">${T(lang, "cím megvan")}</span>` : `<span class="pill">${T(lang, "nincs cím")}</span>`}</div>
          ${
            // ⛔ KÜLDÉS UTÁN A CÍM NEM SZERKESZTHETŐ (Elek FK-004 Z7). A mező és a „Cím
            // mentése" gomb a „kiküldve" jelvény ALATT is aktív maradt, ami azt sugallta,
            // hogy a levél célja még módosítható — holott a levél már elment, és ezen a
            // csatornán nincs újraküldés. A cím olvashatóan MEGMARAD (tudni kell, hova
            // ment), de űrlapként nem kínáljuk fel.
            emailSentAt
              ? `<p class="mut small" style="margin-top:8px">${T(lang, "A levél erre a címre ment ki: {email} — a cím módosítása ezen már nem változtat.", { email: esc(contactEmail ?? "—") })}</p>`
              : `<form method="post" action="/prospect/${esc(prospectId)}/contact-email" class="row" style="margin-top:8px;gap:8px;flex-wrap:wrap">
            <input type="email" name="email" value="${contactEmail ? esc(contactEmail) : ""}" placeholder="${T(lang, "címzett e-mail címe")}" style="flex:1;min-width:220px;padding:7px 9px">
            <button type="submit">${T(lang, "Cím mentése")}</button>
          </form>`
          }
          ${sendBlock}
        </div>
        <div style="border:1px solid var(--citui-line);border-radius:10px;padding:14px">
          <div class="row" style="margin-top:0"><b>${T(lang, "Mobil-megkeresés")}</b> ${mobilePill} ${channel?.phone ? `<span class="pill approved">${esc(channel.phone)}</span>` : `<span class="pill">${T(lang, "nincs szám")}</span>`}</div>
          <p class="mut small" style="margin:6px 0 0">${T(lang, "MMS+SMS páros — a lépések lent, indítás után élőben követhető. Önálló hideg SMS nincs többé: link kép nélkül = phishing-gyanú.")}</p>
          ${mobileCardBody}
        </div>
      </div>
    </div>`;
  // ── THE STICKY SEND BAR (approved plan "B", 2026-09-14) ───────────────────
  // Every state-writing send lives HERE, below the letter, and follows the operator
  // down the page. ⛔ It is rendered OUTSIDE the `.panel`: the console stylesheet has
  // `.con .panel { overflow-x: hidden }`, which makes the panel a scroll container —
  // a `position: sticky` inside it would stick to the PANEL's box, not the screen, and
  // be silent scenery. (Same trap as the tenant-admin card measured 2026-09-11.)
  const sendActions = `${allBlock}${emailSendForm}${pairSendForm}`;
  const sendBar = sendActions
    ? // ⛔ FAIL-SAFE DIRECTION: the server renders the buttons ENABLED and the SCRIPT
      // locks them. A dead script then costs the gate, never the operator's ability to
      // work — and the real guarantee is the server-side §C gate that re-runs on POST.
      // Rendering `disabled` here would mean a broken script permanently claims
      // "not sendable", which is the more expensive lie.
      `<div class="con-sendbar" data-cit-sendbar="open">
        ${sendActions}
        <span class="con-sendbar__why" id="cit-sendbar-why">${T(lang, "A küldés nem vonható vissza, és ezen a csatornán csak egyszer megy ki.")}</span>
      </div>
      <script>
        (function () {
          var bar = document.querySelector("[data-cit-sendbar]");
          var end = document.getElementById("cit-letter-end");
          var why = document.getElementById("cit-sendbar-why");
          if (!bar || !end || typeof IntersectionObserver !== "function") return;
          var btns = bar.querySelectorAll("button[type=submit]");
          if (!btns.length) return;
          /* Buttons the server itself disabled (no phone / no picture) must STAY
             disabled — the gate may only ADD a lock, never grant one. */
          var lockable = [];
          for (var i = 0; i < btns.length; i++) if (!btns[i].disabled) lockable.push(btns[i]);
          if (!lockable.length) return;
          var LOCKED = ${jsonForScript(T(lang, "Zárva: a levél végét (leiratkozás + jogalap) még nem láttad — görgess végig a levélen."))};
          var OPEN = ${jsonForScript(T(lang, "A levél végét láttad — a küldés nyitva. Nem vonható vissza, és ezen a csatornán csak egyszer megy ki."))};
          var set = function (on) {
            for (var j = 0; j < lockable.length; j++) lockable[j].disabled = !on;
            bar.setAttribute("data-cit-sendbar", on ? "open" : "locked");
            if (why) why.textContent = on ? OPEN : LOCKED;
          };
          set(false);
          new IntersectionObserver(function (es) {
            for (var k = 0; k < es.length; k++) if (es[k].isIntersecting) set(true);
          }, { threshold: 0 }).observe(end);
        })();
      </script>`
    : "";
  const body = `
    ${verdictConfirm ? verdictConfirmDialog(prospectId, verdictConfirm) : ""}
    ${leadId ? `<a class="con-back" href="/lead/${esc(leadId)}"><span aria-hidden="true">←</span> Vissza a leadhez</a>` : ""}
    <div class="panel">
      <h2>${T(lang, "Megkeresés-piszkozat")} — ${esc(input.leadName)}${input.segment ? ` <span class="pill">${esc(segmentLabel(input.segment, lang))}</span>` : ""} ${helpLink("console.outreach_draft")}</h2>
      ${sendableBlock}
      <div class="row">${verdict}</div>
      ${noticeBlock}
      ${linkHostBlock}
      ${reasons}
      ${identityBlock}
      ${channelBlock}
      <div style="margin-top:14px">
        <label class="small mut">${T(lang, "Tárgy")}</label>
        <div class="row" style="margin-top:4px">
          <input id="subj" type="text" readonly value="${esc(draft.subject)}" style="flex:1;min-width:320px">
          <button type="button" onclick="${esc(`navigator.clipboard.writeText(document.getElementById('subj').value);this.textContent='${jsStr(T(lang, "másolva"))}'`)}">${emailSentAt ? T(lang, "másolás (már kiment)") : T(lang, "másolás")}</button>
        </div>
      </div>
      <div style="margin-top:14px">
        <label class="small mut">${T(lang, "Így néz ki a levél a címzett postafiókjában (HTML-előnézet)")}</label>
        <script>
          /* ⛔ Defined BEFORE the iframe: its onload can fire before a script placed after it
             runs (the head's font stylesheet parser-blocks later inline scripts, the frame
             does not wait) — measured 2026-09-25: ReferenceError on both sizes.
             ⛔ THE PREVIEW MUST SHOW THE WHOLE LETTER (Elek FK-004 ①). It used to be a
             fixed 560px frame, which cut the letter off at the sign-off line — the
             signature, the small print, THE UNSUBSCRIBE LINK and the legal-basis footer
             were all below the fold, with no visible scrollbar. The operator was
             therefore approving an irreversible cold message to a stranger without ever
             reading the part that makes it lawful (§C.1/§C.2).

             Fail-safe direction: the inline height is a generous FLOOR that shows the
             whole letter even with no JS at all, and this handler then fits the frame
             exactly to its content (same-origin, so scrollHeight is readable). A dead
             script costs whitespace, never a truncated letter.
             Guard: scripts/outreach-preview-check.mts */
          function citFitMailPreview(f) {
            try {
              var d = f.contentDocument;
              if (!d || !d.documentElement) return;
              var fit = function () {
                /* ⚠️ Measure the CONTENT, never documentElement.scrollHeight: that one
                   is floored at the frame's own viewport height, so growing the frame
                   grows the number and the fitter chases its own tail. The letter's
                   ink extent is the bottom of the last child of <body>. */
                var h = 0;
                if (d.body) {
                  h = d.body.scrollHeight || 0;
                  var kids = d.body.children;
                  for (var k = 0; k < kids.length; k++) {
                    h = Math.max(h, Math.ceil(kids[k].getBoundingClientRect().bottom));
                  }
                }
                if (h > 0) f.style.height = h + 2 + "px";
              };
              fit();
              /* the hero screenshot arrives after onload and changes the height */
              if (typeof ResizeObserver === "function" && d.body) new ResizeObserver(fit).observe(d.body);
              var imgs = d.images || [];
              for (var i = 0; i < imgs.length; i++) imgs[i].addEventListener("load", fit);
            } catch (e) {
              /* blocked: the inline floor already shows the whole letter */
            }
          }
        </script>
        <iframe id="cit-mailprev" src="/prospect/${esc(prospectId)}/email-preview" title="${T(lang, "E-mail előnézet")}"
          scrolling="no" onload="citFitMailPreview(this)" data-cit-mailprev="1"
          style="width:100%;height:1500px;border:1px solid var(--citui-line-strong);border-radius:10px;background:var(--citui-white);margin-top:4px"></iframe>
        <div class="row" style="margin-top:4px">
          <a class="small" href="/prospect/${esc(prospectId)}/email-preview" target="_blank">${T(lang, "előnézet külön lapon ▸")}</a>
        </div>
      </div>
      <div style="margin-top:12px">
        ${
          // ⛔ A KÉZI ÚT KÜLDÉS UTÁN IS KÍNÁLVA MARADT (Elek FK-004 Z4). A gomb tiltása
          // önmagában féligazság: ugyanezen a lapon lejjebb ott a teljes levél-szöveg és a
          // „szöveg másolása" gomb, tehát a felület a MEGISMÉTLÉST ugyanúgy felkínálja, mint
          // küldés előtt — semmi nem mondta, hogy az a levél MÁSODIK példánya lenne. A szöveg
          // MARAD (az operátornak joga van elolvasni, mi ment ki), de a keret megmondja, mit
          // jelent most a másolás. A figyelmeztetés a KATTINTÁS ELŐTT áll, nem utólagos
          // visszautasításként (ADR-0122 tanulsága: az ígéret alanya az EMBER, nem a rekord).
          emailSentAt
            ? `<div class="row" style="margin-top:0"><span class="pill rejected">${T(
                lang,
                "⚠ Ez a levél már kiment — a másolás a MÁSODIK példányt jelentené a címzettnek",
              )}</span></div>
            <label class="small mut">${T(lang, "A KIKÜLDÖTT levél szövege (olvasásra; kézi újraküldés nélkül)")}</label>`
            : `<label class="small mut">${T(lang, "Levél szövege (text-változat — kézi küldéshez másolható)")}</label>`
        }
        <div style="margin-top:4px">
          ${
            // ⛔ NINCS GÖRGETŐ DOBOZ, EZÉRT NINCS MIT LEVÁGNI (jóváhagyott terv „B" ①).
            // A régi `rows="22"` textarea 445 px-et mutatott: 390 px-en a levél 61 %-a
            // (702/1147 px) esett alá — az aláírás, a leiratkozó mondat, a leiratkozó URL
            // és a HIRDETŐ-AZONOSÍTÁS (§C.2) —, 1280 px-en pedig az azonosítás. Ez nem
            // „nagyobb doboz": egy `<pre>`-nek nincs scrollportja, tehát a hibaosztály
            // JS-sel és JS NÉLKÜL is megszűnik. A vágott előnézet mindig a VÉGÉT veszi el,
            // és a jogi rész ott van.
            `<pre id="mailbody" class="con-mailtext">${esc(draft.body)}</pre>`
          }
        </div>
        <div class="row" style="margin-top:6px">
          <button type="button" onclick="${esc(
            emailSentAt
              ? `if(!confirm('${jsStr(T(lang, "Ez a levél már kiment erre a címre. A másolás a MÁSODIK példányhoz vezethet. Biztosan másolod?"))}'))return;navigator.clipboard.writeText(document.getElementById('mailbody').textContent);this.textContent='${jsStr(T(lang, "másolva"))}'`
              : `navigator.clipboard.writeText(document.getElementById('mailbody').textContent);this.textContent='${jsStr(T(lang, "másolva"))}'`,
          )}">${emailSentAt ? T(lang, "szöveg másolása (már kiment)") : T(lang, "szöveg másolása")}</button>
          <a class="small" href="${esc(draft.link)}" target="_blank">${T(lang, "követett link megnyitása ▸")}</a>
        </div>
      </div>
      <!-- A levél VÉGE. Az alsó sáv kapuja erre az elemre néz: amíg ez nem járt a
           képernyőn, a visszafordíthatatlan küldés zárva marad. -->
      <div id="cit-letter-end" style="height:1px"></div>
      ${timelineBlock}
      ${
        // ⑤ A lap alján is van visszaút — a régi lapon a `con-back` CSAK a tetején állt,
        // és 390 px-en a lap 4 021 px hosszú volt.
        leadId
          ? `<div style="margin-top:16px;padding-top:12px;border-top:1px solid var(--citui-line)">
               <a class="con-back" href="/lead/${esc(leadId)}" style="margin:0"><span aria-hidden="true">←</span> ${T(lang, "Vissza a leadhez")}</a>
             </div>`
          : ""
      }
    </div>
    ${sendBar}`;
  return layout(`Piszkozat — ${input.leadName}`, body, { active: "/leads" });
}

/**
 * GDPR Art. 13/14 privacy notice for the outreach + tracked-preview surface
 * (§C.2 + §H.22: legal text is DETERMINISTIC, never AI-written). The data
 * controller block comes from config (OUTREACH_SENDER_*); unfilled values are
 * visibly marked so the pre-send copy gate cannot miss them. Reviewed by the
 * owner at the pre-send gate.
 */
export function privacyPage(sender: {
  name: string;
  company: string;
  email: string;
  phone: string;
}): string {
  const lang = consoleLang();
  const v = (s: string, ph: string) => (s ? esc(s) : `<b>${T(lang, "[KITÖLTENDŐ: {field}]", { field: ph })}</b>`);
  const body = `
    <div class="panel" style="max-width:760px;margin:0 auto">
      <h2>${T(lang, "Adatkezelési tájékoztató")}</h2>
      <div class="small" style="line-height:1.7">
        <p><b>${T(lang, "1. Adatkezelő.")}</b> ${v(sender.company, T(lang, "cégnév"))} — kapcsolattartó: ${v(sender.name, T(lang, "név"))},
        e-mail: ${v(sender.email, "e-mail")}${sender.phone ? `, telefon: ${esc(sender.phone)}` : ""}.</p>

        <p><b>${T(lang, "2. Milyen adatokat kezelünk és honnan?")}</b> ${T(lang, "Vállalkozása")} <b>${T(lang, "nyilvánosan elérhető")}</b> üzleti
        adatait (név, cím, elérhetőség, fotók, értékelések) gyűjtöttük össze nyilvános forrásokból
        (Google Térkép, szállás-portálok, saját weboldal) — GDPR 14. cikk szerinti, nem az érintettől
        származó adatgyűjtés. Emellett a megkeresésünkben küldött előnézeti link megnyitásakor
        <b>${T(lang, "megtekintési adatokat")}</b> rögzítünk: megnyitás ténye, ideje és időtartama, görgetés, mely részeket
        látta és hol hagyta el az oldalt, a kipróbált elemek, ha az oldal hibát jelez, egy rövid technikai
        hibaüzenet, az eszköz típusa (mobil, tablet vagy asztali
        gép), az operációs rendszer és a böngésző neve, valamint annak az oldalnak a domainje, ahonnan
        érkezett — a teljes böngésző-azonosítót és a teljes hivatkozó címet nem tároljuk. Ha a rövid
        „Mi tartotta vissza?" kérdésre önként válaszol (leiratkozás után is megteheti), a választott okot (és ha ír, a szöveget) a megkereséshez
        kötve rögzítjük; nevet nem kérünk. Sütit nem használunk.</p>

        <p><b>${T(lang, "3. Cél és jogalap.")}</b> Cél: személyre szabott üzleti ajánlat (honlap-látványterv) készítése
        és bemutatása, valamint az érdeklődés mérése az ajánlat igényekhez igazításához. Jogalap:
        <b>${T(lang, "jogos érdek")}</b> (GDPR 6. cikk (1) f) — üzleti kapcsolat kezdeményezése vállalkozásokkal;
        Grt. 6. §). Az adatok kizárólag e célra szolgálnak, harmadik félnek nem adjuk át.</p>

        <p><b>${T(lang, "4. Megőrzés.")}</b> A megkeresési kampány lezárultáig, de legfeljebb 12 hónapig; leiratkozás
        esetén a további megkeresést és mérést azonnal leállítjuk, elérhetőségét tiltólistán őrizzük
        (hogy ne keressük meg újra).</p>

        <p><b>${T(lang, "5. Az Ön jogai.")}</b> Kérheti a hozzáférést, helyesbítést, törlést, az adatkezelés
        korlátozását, és <b>tiltakozhat</b> a jogos érdeken alapuló adatkezelés ellen — a fenti
        elérhetőségeken, vagy egy kattintással a levélben található leiratkozó-linken. Panaszt tehet a
        Nemzeti Adatvédelmi és Információszabadság Hatóságnál (NAIH — naih.hu, 1055 Budapest,
        Falk Miksa u. 9–11.).</p>

        <p class="mut">${T(lang, "A megkeresésben linkelt oldal")} <b>${T(lang, "előzetes látványterv")}</b> (nem kész, nem élő
        honlap), amely a fenti nyilvános adatokból készült, és semmilyen kötelezettséggel nem jár.</p>

        <h3 style="margin-top:1.6em">${T(lang, "Ha Ön a megrendelőnk")}</h3>
        <p>A fenti fejezetek a megkeresésre vonatkoznak. Ha szerződést kötött velünk, az alábbi
        adatkezelések is érvényesek — egy adatkezelő egy tájékoztatót ad, ezért szerepelnek itt.</p>
        ${PRIVACY_CUSTOMER_V1.map(
          (s, i) =>
            `<p><b>${i + 6}. ${esc(s.heading)}.</b> ${s.body.map(esc).join(" ")}</p>`,
        ).join("")}

        <p class="mut" style="margin-top:1.6em">Kapcsolódó dokumentumok:
        <a href="/impresszum">Impresszum</a> ·
        <a href="/aszf">${T(lang, "ÁSZF")}</a> ·
        <a href="/elallas">${T(lang, "Elállási tájékoztató")}</a> ·
        <a href="/adatfeldolgozas">${T(lang, "Adatfeldolgozási feltételek")}</a></p>
      </div>
    </div>`;
  return layout(T(lang, "Adatkezelési tájékoztató"), body, { chrome: false });
}

// ── Prospect activity timeline (what the lead actually did on the /p page) ────

import type { ProspectActivity } from "./data.js";

/**
 * Human labels for EVERY instrumentation event type (06-UI-CONTRACT beacons + the
 * configurator's `track()` calls) — ONE source for the lead's Tevékenység page and the
 * report's Rendelés-panel timeline (README rendeles-panel ⑩: no raw code on screen).
 */
export const EVENT_LABEL = (lang = "hu"): Readonly<Record<string, string>> => ({
  open: T(lang, "Megnyitotta az oldalt"),
  scroll: T(lang, "Görgetett"),
  dwell: T(lang, "Olvasta az oldalt"),
  dwell_end: T(lang, "Elhagyta az oldalt"),
  section_seen: T(lang, "Látta az oldal egy szakaszát"),
  client_error: T(lang, "Hiba a böngészőjében"),
  panel_open: T(lang, "Megnyomta a rendelő gombot („Árak és rendelés”)"),
  panel_collapse: T(lang, "Összecsukta a panelt"),
  panel_close: T(lang, "Bezárta a panelt (X)"),
  module_add: T(lang, "Bekapcsolt egy modult"),
  module_remove: T(lang, "Kikapcsolt egy modult"),
  module_info: T(lang, "Megnézte egy modul leírását"),
  module_see: T(lang, "Megnézte a modult az oldalon"),
  module_dependency_unmet: T(lang, "Hiányzó előfeltétel-modul"),
  preset_select: T(lang, "Csomagot váltott"),
  preset_info: T(lang, "Megnézte egy csomag tartalmát"),
  period_select: T(lang, "Fizetési ciklust váltott"),
  checkout_step: T(lang, "Továbblépett (domain-választás)"),
  domain_gate_dismiss: T(lang, "Elvetette a saját domain ajánlatát"),
  domain_select: T(lang, "Domain-típust választott"),
  domain_pick: T(lang, "Domaint választott"),
  own_domain_check: T(lang, "Saját domaint ellenőrzött"),
  own_domain_pick: T(lang, "Saját domaint választott"),
  photo_rights_declared: T(lang, "Elfogadta a fotó-jog nyilatkozatot"),
  billing_step_open: T(lang, "Megnyitotta a számlázási adatokat"),
  buyer_type_select: T(lang, "Vevőtípust választott"),
  tax_moved_from_address: T(lang, "Az adószámot a címből átvette"),
  billing_invalid: T(lang, "Hibás számlázási adat"),
  order_intent_submitted: T(lang, "ELKÜLDTE A MEGRENDELÉST"),
  order_send_failed: T(lang, "A rendelés beküldése nem sikerült"),
  domain_refused: T(lang, "A saját domaint nem vettük fel — fizetés nem indult"),
  price_changed: T(lang, "Az ár megváltozott — fizetés nem indult"),
  checkout_redirect: T(lang, "Továbbment a fizetéshez (Barion)"),
  escalation_shown: T(lang, "Megjelent neki az eszkalációs ajánlat"),
  escalation_cta: T(lang, "Rákattintott az eszkalációs ajánlatra"),
  escalation_dismiss: T(lang, "Elvetette az eszkalációs ajánlatot"),
  // ADR-0342 free trial (proba-gomb README Mérés) — its own family, not panel_open.
  trial_open: T(lang, "Megnyomta az ingyenes próba gombját"),
  trial_invalid: T(lang, "Hibás adat a próba-űrlapon"),
  trial_submit: T(lang, "Elküldte a próba-űrlapot"),
  trial_send_failed: T(lang, "A próba indítása nem sikerült"),
  trial_close: T(lang, "Bezárta a próba-űrlapot"),
  trial_start: T(lang, "ELINDÍTOTTA AZ INGYENES PRÓBÁT"),
  // The floating bar + the Citoviso end block (kerdes-inditas / p-lap-vegleges README „Mérés”, since 2026-11-16).
  ask_q: T(lang, "Kész választ nyitott meg"),
  ask_free: T(lang, "Saját kérdést írt"),
  ask_blocked: T(lang, "A kérdése nem ment el"),
  price_open: T(lang, "Megnézte az árat"),
  pkg_open: T(lang, "Megnyitotta a csomagokat"),
  pkg_tier: T(lang, "Csomagot választott"),
  pkg_module: T(lang, "Modult kapcsolt a csomaglapon"),
  pkg_reset: T(lang, "Visszaállította a csomagot"),
  plan_pick: T(lang, "Tervet választott"),
  plan_view_click: T(lang, "Másik tervet nyitott meg"),
  launch_edit_contact: T(lang, "Az indító lapon javította az adatait"),
  launch_go: T(lang, "Megnyomta: Indítsa el"),
  order_open: T(lang, "Próba nélküli rendelést nyitott"),
  // Multi-plan mocks: which plan tab the visitor was looking at (server-side, /view?plan=N).
  plan_view: T(lang, "Tervet nézett"),
  // ADR-0605: the „Mit kap?” offer video (cit-offer-video.js).
  video_open: T(lang, "Elindította a „Mit kap?” videót"),
  video_scene: T(lang, "Videó: eljutott egy jelenetig"),
  video_end: T(lang, "VÉGIGNÉZTE A VIDEÓT"),
  video_close: T(lang, "Bezárta a videót"),
  video_pause: T(lang, "Megállította / folytatta a videót"),
  video_seek: T(lang, "Előre-/visszatekert a videóban"),
  video_replay: T(lang, "Újraindította a videót"),
  video_sound: T(lang, "Hangot kapcsolt a videóban"),
  video_hidden: T(lang, "Videó közben másik lapra váltott"),
  video_cta: T(lang, "A videó végén gombot nyomott"),
});

/** Events shown emphasised (the order went out / to payment). */
export const EVENT_STRONG: readonly string[] = ["order_intent_submitted", "checkout_redirect", "trial_start", "video_end"];
/** Events shown as an error (red token). */
export const EVENT_BAD: readonly string[] = ["billing_invalid", "order_send_failed", "module_dependency_unmet", "domain_refused", "price_changed", "client_error", "trial_send_failed"];

/** The label of one event, with the panel's opening route when it was not the pill. */
export function eventLabel(type: string, payload: unknown, lang = "hu"): string {
  const base = EVENT_LABEL(lang)[type] ?? T(lang, "Egyéb esemény");
  if (type !== "panel_open") return base;
  const via = (payload as Record<string, unknown> | null | undefined)?.via;
  if (via === "esc") return `${base} (${T(lang, "az ajánlatból")})`;
  if (via === "tab") return `${base} (${T(lang, "szél-füllel újra")})`;
  if (via === "trial") return `${base} (${T(lang, "a próba-űrlapról")})`;
  return base;
}

const BILLING_FIELD = (lang: string): Readonly<Record<string, string>> => ({
  buyer_name: T(lang, "név"),
  buyer_email: T(lang, "e-mail"),
  buyer_address: T(lang, "cím"),
  buyer_city: T(lang, "település"),
  buyer_zip: T(lang, "irányítószám"),
  buyer_country: T(lang, "ország"),
  buyer_tax_number: T(lang, "adószám"),
  buyer_eu_vat_number: T(lang, "közösségi adószám"),
});

/** ADR-0605: the offer video's six scenes, by number (1-based) — the timeline and the report. */
export function videoSceneName(n: number, lang = "hu"): string {
  const names = [
    T(lang, "1. Booking-keresés"),
    T(lang, "2. Google-keresés"),
    T(lang, "3. Foglalás a saját oldalon"),
    T(lang, "4. Naptár-szinkron"),
    T(lang, "5. Jutalék"),
    T(lang, "6. Próbálja ki!"),
  ];
  return names[n - 1] ?? String(n);
}
/** How the offer video was closed (video_close.via). */
const VIDEO_CLOSE_HOW = (lang: string): Readonly<Record<string, string>> => ({
  x: T(lang, "X gombbal"),
  backdrop: T(lang, "mellé kattintva"),
  esc: T(lang, "Esc billentyűvel"),
  leave: T(lang, "elhagyta az oldalt"),
  cta: T(lang, "gombot nyomott"),
});

/** The detail column of one event (escaped HTML) — shared by the Tevékenység page and the report. */
export function eventDetail(type: string, payload: unknown, lang = "hu"): string {
  const p = (payload ?? {}) as Record<string, unknown>;
  const modLabel = (id: unknown): string => esc(MODULE_CATALOG.find((m) => m.id === id)?.publicLabel ?? String(id ?? ""));
  const list = (v: unknown, f: (x: string) => string): string =>
    String(v ?? "")
      .split(",")
      .filter(Boolean)
      .map(f)
      .join(", ");
  const period = (v: unknown): string => (v === "annual" ? T(lang, "éves") : T(lang, "havi"));
  switch (type) {
    case "scroll":
      return `${esc(p.pct)}%`;
    case "dwell":
    case "dwell_end":
      return `${esc(p.seconds)} mp`;
    case "panel_collapse":
    case "panel_close":
      return typeof p.seconds === "number" ? esc(T(lang, "{n} mp volt nyitva", { n: Math.round(p.seconds) })) : "";
    case "module_add":
    case "module_remove":
    case "module_info":
    case "module_see":
      return typeof p.module === "string" ? modLabel(p.module) : "";
    case "module_dependency_unmet":
      return list(p.missing, (x) => modLabel(x));
    case "preset_select":
    case "preset_info":
      return esc(p.preset);
    case "period_select":
    case "checkout_redirect":
      return p.period ? period(p.period) : "";
    case "domain_select":
      return p.choice === "custom" ? T(lang, "saját domain") : "citoviso.com aldomain";
    case "domain_pick":
    case "own_domain_pick":
      return esc(p.domain);
    case "buyer_type_select":
      return p.buyer_type === "business" ? T(lang, "cég") : T(lang, "magánszemély");
    case "billing_invalid":
      return esc(list(p.fields, (x) => BILLING_FIELD(lang)[x] ?? x));
    case "order_send_failed":
      return esc(p.reason);
    case "client_error":
      return esc(p.msg);
    case "order_intent_submitted":
      return `${esc(p.modules)} modul · ${period(p.period)}`;
    case "plan_view":
    case "plan_pick":
    case "plan_view_click":
      return typeof p.plan === "number" ? esc(T(lang, "{n}. terv", { n: p.plan })) : "";
    case "pkg_tier":
      return esc(p.tier);
    case "pkg_module":
      return typeof p.id === "string" ? `${modLabel(p.id)} · ${p.on ? T(lang, "be") : T(lang, "ki")}` : "";
    case "video_open":
      return p.via === "auto" ? esc(T(lang, "magától nyílt meg görgetéskor")) : esc(T(lang, "a „Mit kap?” gombbal"));
    case "video_scene":
      return typeof p.n === "number" ? esc(videoSceneName(p.n, lang)) : "";
    case "video_end":
      return typeof p.s === "number" ? esc(T(lang, "{n} mp alatt", { n: p.s })) : "";
    case "video_close": {
      const how = VIDEO_CLOSE_HOW(lang)[String(p.via)] ?? String(p.via ?? "");
      const where = p.ended === true ? T(lang, "a végén") : typeof p.n === "number" ? `${videoSceneName(p.n, lang)} · ${T(lang, "{n}. mp", { n: Number(p.t) || 0 })}` : "";
      return esc([how, where].filter(Boolean).join(" · "));
    }
    case "video_pause":
      return esc(p.on === false ? T(lang, "folytatta") : T(lang, "megállította"));
    case "video_seek":
      return esc(T(lang, "{a}. mp → {b}. mp", { a: Number(p.from) || 0, b: Number(p.to) || 0 }));
    case "video_sound":
      return esc(p.on === true ? T(lang, "be") : T(lang, "ki"));
    case "video_hidden":
      return typeof p.n === "number" ? esc(videoSceneName(p.n, lang)) : "";
    case "video_cta":
      return esc(p.kind === "trial" ? T(lang, "ingyenes próba") : T(lang, "megrendelés"));
    default:
      return "";
  }
}

/** Prospect activity page: sessions + event timeline + derived intent signals. */
export function prospectActivityPage(a: ProspectActivity): string {
  const lang = consoleLang();
  const modLabel = (id: string): string =>
    MODULE_CATALOG.find((m) => m.id === id)?.publicLabel ?? id;
  // ⛔ The reader's clock, not UTC: the raw ISO slice printed 12:35 for a visit the
  // owner saw happen at 13:35 (tulaj 2026-11-11, „nem következetes”).
  const hhmm = (iso: string) => esc(consoleTime(iso, lang));
  const dmy = (iso: string) => esc(consoleDateTime(iso, lang).replace(/:\d\d$/, ""));

  // ⛔ A MACHINE VISIT IS NO "MEGNYITÁS" (tulaj 2026-11-13, „túl gyors a megnyitás”): a mail
  // scanner ran the page on a fast clock — "225 mp olvasás" 26 s after it began, three
  // "visits" in a minute (src/analytics/fastClock.ts). Its rows stay visible, marked, but
  // the summary counts people only.
  const human = a.sessions.filter((s) => !s.machine);
  // The same count the visit rows show: section_seen is the exit map's raw input, not a row.
  const totalEvents = human.reduce((n, s) => n + s.events.filter((e) => e.type !== "section_seen").length, 0);
  const bestScroll = human.reduce((m, s) => Math.max(m, s.maxScroll), 0);
  const bestDwell = human.reduce((m, s) => Math.max(m, s.maxDwell), 0);
  const machineCount = a.sessions.length - human.length;

  // Intent summary — the "mit csinált" answer at a glance.
  const on = a.moduleToggles.filter((m) => m.on).map((m) => modLabel(m.module));
  const off = a.moduleToggles.filter((m) => !m.on).map((m) => modLabel(m.module));
  // ⛔ TWO fixes here (Elek FK-004b, 2026-09-13):
  //
  //  · A LABEL MUST NAME WHAT IT COUNTS. "Megnyitások" stood over "{v} látogatás ·
  //    {e} esemény": three nouns for two numbers, so the operator could not tell
  //    which number the heading referred to, and the row carried two different
  //    units at once. One row, one unit, and the word in the value is the word in
  //    the label.
  //
  //  · "–" DID NOT DECIDE BETWEEN "NOTHING HAPPENED" AND "WE NEVER MEASURED". A
  //    prospect who never opened the link and one who opened it and did not scroll
  //    rendered the SAME dash — opposite facts on the operator's screen. The two
  //    are distinguishable in the data (no session at all vs. a session with a zero
  //    maximum), so they are stated apart: 0 % is a measurement, "nem mértünk" is
  //    the absence of one. A choice that was never made is neither — it says so.
  const opened = human.length > 0;
  const unmeasured = `<span class="mut">${T(lang, "nem mértünk")}</span>`;
  const unchosen = `<span class="mut">${T(lang, "nem választott")}</span>`;
  const signals = [
    `<dt>${T(lang, "Megnyitások")}</dt><dd>${T(lang, "{v} megnyitás", { v: human.length })}</dd>`,
    machineCount ? `<dt>${T(lang, "Gépi megnyitások")}</dt><dd><span class="mut">${T(lang, "{n} gépi megnyitás (levélszűrő) — nem számít", { n: machineCount })}</span></dd>` : "",
    `<dt>${T(lang, "Rögzített események")}</dt><dd>${T(lang, "{e} esemény", { e: totalEvents })}</dd>`,
    `<dt>${T(lang, "Legmélyebb görgetés")}</dt><dd>${opened ? `${bestScroll}%` : unmeasured}</dd>`,
    `<dt>${T(lang, "Leghosszabb olvasás")}</dt><dd>${opened ? T(lang, "{s} másodperc", { s: bestDwell }) : unmeasured}</dd>`,
    `<dt>${T(lang, "Választott csomag")}</dt><dd>${a.preset ? `<b>${esc(a.preset)}</b>` : unchosen}</dd>`,
    `<dt>${T(lang, "Fizetési ciklus")}</dt><dd>${a.period ? (a.period === "annual" ? T(lang, "éves") : T(lang, "havi")) : unchosen}</dd>`,
    on.length ? `<dt>Bekapcsolt modulok</dt><dd>${on.map((m) => `<span class="pill approved">${esc(m)}</span>`).join(" ")}</dd>` : "",
    off.length ? `<dt>Kikapcsolt modulok</dt><dd>${off.map((m) => `<span class="pill">${esc(m)}</span>`).join(" ")}</dd>` : "",
  ]
    .filter(Boolean)
    .join("");

  const sessionBlocks = a.sessions.length
    ? a.sessions
        .map((s, i) => {
          // section_seen is the exit map's raw input — one row per scrolled-past section
          // would bury the clicks (README rendeles-panel ⑩).
          const shown = s.events.filter((e) => e.type !== "section_seen");
          // A visit is CLOSED when the page reported its end (dwell_end). Without it the
          // tab was killed or the phone locked before the old pagehide-only beacon fired
          // — say so, with the last sign we have, instead of leaving the operator to guess
          // why there is no reading time.
          const closed = s.machine || s.events.some((e) => e.type === "dwell_end");
          const lastAt = s.events.length ? s.events[s.events.length - 1]!.at : s.startedAt;
          const endNote = closed
            ? ""
            : `<p class="mut small" style="margin-top:8px">${T(lang, "A látogatás vége nem érkezett meg (a telefon lezárt / appot váltott, mielőtt jelzett) — utolsó jel: {t}", { t: hhmm(lastAt) })}</p>`;
          const rows = shown
            .map((e) => {
              const label = eventLabel(e.type, e.payload, lang);
              const d = eventDetail(e.type, e.payload, lang);
              const strong = EVENT_STRONG.includes(e.type);
              const bad = EVENT_BAD.includes(e.type);
              return `<tr${strong ? ` style="font-weight:600"` : ""}${bad ? ` class="ev-bad"` : ""}>
                <td class="mut small" style="white-space:nowrap">${hhmm(e.at)}</td>
                <td>${esc(label)}</td>
                <td class="small mut">${d}</td></tr>`;
            })
            .join("");
          return `<details class="panel"${i === a.sessions.length - 1 ? " open" : ""}>
            <summary style="cursor:pointer;font-weight:600">${i + 1}. látogatás — ${dmy(s.startedAt)}
              ${
                s.machine
                  ? `<span class="mut small" style="font-weight:400">· ${T(lang, "gépi megnyitás (levélszűrő) — nem ember, nem számít")}</span>`
                  : `<span class="mut small" style="font-weight:400">· ${T(lang, "{n} esemény", { n: shown.length })}${s.maxScroll ? ` · ${T(lang, "{n}% görgetés", { n: s.maxScroll })}` : ""}${s.maxDwell ? ` · ${T(lang, "{n} mp olvasás", { n: s.maxDwell })}` : ""}${closed ? "" : ` · ${T(lang, "vége ismeretlen")}`}</span>`
              }
            </summary>
            ${s.machine ? `<p class="mut small" style="margin-top:8px">${T(lang, "A levelezőrendszer biztonsági szűrője nyitotta meg az oldalt (gyorsított órával, vagy pár másodperccel a valódi megnyitás után, jel nélkül) — ez nem a címzett látogatása.")}</p>` : ""}
            <div class="tblwrap"><table style="margin-top:10px"><tbody>${rows || `<tr><td class="mut small">${T(lang, "nincs esemény")}</td></tr>`}</tbody></table></div>
            ${endNote}
            ${s.referrer ? `<p class="mut small" style="margin-top:8px">${T(lang, "Forrás: {src}", { src: esc(s.referrer) })}</p>` : ""}
          </details>`;
        })
        .join("")
    : `<div class="panel"><p class="mut">${T(lang, "Még nem nyitotta meg a linket — nincs mérési adat.")}</p></div>`;

  const body = `
    <div class="panel">
      <h2>${T(lang, "Tevékenység —")} ${esc(a.leadName)} ${helpLink("console.outreach_draft")}</h2>
      <div class="row" style="margin-top:0">
        <span class="pill ${a.status === "order_intent" || a.status === "converted" ? "approved" : ""}">${esc(a.status)}</span>
        ${a.sentAt ? `<span class="pill approved">✓ ${T(lang, "e-mail kiküldve · {date}", { date: dmy(a.sentAt) })}</span>` : `<span class="pill">${T(lang, "e-mail még nem ment ki")}</span>`}
        <a class="small" href="/lead/${esc(a.leadId)}">◂ vissza a leadhez</a>
        <a class="small" href="${esc(ownViewHref(`/p/${a.token}`))}" target="_blank">${T(lang, "a látott oldal ▸")}</a>
        <a class="small" href="/prospect/${esc(a.prospectId)}/megkereso" target="_blank" rel="noopener">${T(lang, "Megkereső link megnyitása (nem számít kattintásnak)")}</a>
      </div>
      <dl class="kv" style="margin-top:14px">${signals}</dl>
    </div>
    ${sessionBlocks}`;
  return layout(`${T(lang, "Tevékenység —")} ${a.leadName}`, body, { active: "/leads" });
}

// ── Scrape launcher + pilot funnel report pages (PILOT.md §7d ①) ──────────────

import type { ScrapeJobState } from "./scrapeJob.js";
import type { FunnelReport, FunnelCounts, ScrapeRunView } from "./data.js";
import { LEGACY_CURRENCY } from "../text/legacyCurrency.js";
// Installable console app (2026-11-19): manifest + theme-color + SW registration on the
// operator pages and the operator login (scope "/" on admin.citoviso.com).
import { pwaHead } from "../ui/pwa.js";

/** The operator's wall clock. The PRODUCTION machine runs on UTC (timedatectl:
 *  "Local time: … UTC"), so a bare toLocaleString() printed 6:49:59 for a scrape
 *  the operator started at 8:49:59 — the column headed "Indult" was two hours off
 *  on every row, and the owner read it to reason about what happened when. The
 *  zone belongs to the READER, so it is named here, not inherited from whichever
 *  machine happens to render. */
const CONSOLE_TZ = APP_TZ; // the operator console is platform-side (ADR-0290)

// Formatters are built once per locale (2026-11-26: a fresh Intl.DateTimeFormat per call was the
// console's hottest path — see WHEN_SHORT_FMT). Same options, same output.
const CONSOLE_DT_FMT = new Map<string, Intl.DateTimeFormat>();
const CONSOLE_T_FMT = new Map<string, Intl.DateTimeFormat>();

function consoleDateTime(d: Date | string, lang: string): string {
  const loc = dateLocale(lang);
  let f = CONSOLE_DT_FMT.get(loc);
  if (!f) {
    f = new Intl.DateTimeFormat(loc, {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      timeZone: CONSOLE_TZ,
    });
    CONSOLE_DT_FMT.set(loc, f);
  }
  return f.format(typeof d === "string" ? new Date(d) : d);
}

function consoleTime(d: Date | string, lang: string): string {
  const loc = dateLocale(lang);
  let f = CONSOLE_T_FMT.get(loc);
  if (!f) {
    f = new Intl.DateTimeFormat(loc, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      timeZone: CONSOLE_TZ,
    });
    CONSOLE_T_FMT.set(loc, f);
  }
  return f.format(typeof d === "string" ? new Date(d) : d);
}

/** What the status column SAYS, derived from what the row IS. 'failed' covers two
 *  different stories — a run that broke on its own, and a run that was killed from
 *  the outside — and the operator's next move differs (investigate vs. simply start
 *  it again), so `stats.interrupted` (data, not prose) decides which is shown. */
function scrapeStatusLabel(
  r: ScrapeRunView,
  lang: string,
): { text: string; cls: string } {
  const interrupted = (r.stats as { interrupted?: boolean }).interrupted === true;
  if (r.status === "running") return { text: T(lang, "fut"), cls: "" };
  if (r.status === "completed") return { text: T(lang, "lefutott"), cls: "approved" };
  if (r.status === "failed")
    return interrupted
      ? { text: T(lang, "megszakadt"), cls: "rejected" }
      : { text: T(lang, "hibára futott"), cls: "rejected" };
  return { text: T(lang, "várakozik"), cls: "" };
}

/** Scrape page: region picker + live log of the running job + run history. */
export function scrapePage(
  job: ScrapeJobState,
  runs: ScrapeRunView[],
  regions: { id: string; label: string }[],
  notice: string | null = null,
): string {
  const lang = consoleLang();
  const regionOpts = regions
    .map((r) => `<option value="${esc(r.id)}">${esc(r.label)}</option>`)
    .join("");
  const startForm = job.running
    ? `<p class="mut">${T(lang, "Fut: {region} (indult: {time}) — az oldal 3 mp-enként frissül.", { region: `<strong>${esc(job.regionId ?? "?")}</strong>`, time: job.startedAt ? consoleTime(job.startedAt, lang) : "?" })}</p>`
    : `<form method="post" action="/scrape/start" class="row" style="gap:8px;flex-wrap:wrap">
        <label>${T(lang, "Régió")} <select name="region">${regionOpts}</select></label>
        <label>Cap <input type="number" name="cap" min="1" placeholder="pl. 40" style="width:90px"></label>
        <button type="submit">${T(lang, "Scrape indítása")}</button>
        <span class="small mut">${T(lang, "A cap a mentett új leadek számát vágja (a kontaktálhatók előre). A Google Places-költséget nem csökkenti: a dúsítás előtte már lefutott.")}</span>
      </form>`;
  const logBlock = job.log.length
    ? `<div style="margin-top:12px"><label class="small mut">${T(lang, "Napló")}${job.running ? T(lang, " (élő)") : job.exitCode === 0 ? T(lang, " — ✅ sikeres futás") : T(lang, " — ⛔ exit {code}", { code: job.exitCode ?? "?" })}</label>
       <pre style="margin-top:4px;max-height:420px;overflow:auto;background:var(--citui-navy-950);color:var(--citui-ink-inverse);border:1px solid var(--citui-line-strong);border-radius:8px;padding:10px;font:12px/1.5 ui-monospace,monospace;white-space:pre-wrap">${esc(job.log.join("\n"))}</pre></div>`
    : "";
  const runRows = runs
    .map((r) => {
      const s = r.stats as { players?: number; leads?: number; phase?: string; warnings?: string[] };
      const st = scrapeStatusLabel(r, lang);
      // The sentence the row owes the operator — WHERE a running scrape stands, or
      // WHY a stopped one stopped. It lives in a full-width line UNDER the row, not
      // in a last column: on a 390px screen the table scrolls sideways, so the old
      // "Hiba" column was off-screen — the phone showed "megszakadt" and a tall empty
      // gap where the explanation was (measured 2026-09-13). The owner reads this on
      // his phone; an explanation he must scroll sideways for is not an explanation.
      const note =
        r.status === "running"
          ? `${s.phase ?? T(lang, "indulás")}${
              r.heartbeatAt
                ? ` · ${T(lang, "életjel: {time}", { time: consoleTime(r.heartbeatAt, lang) })}`
                : ""
            }`
          : // A finished run's loud warnings (ADR-0298: e.g. paid Details calls over
            // the warning line) stay readable here after the live log is gone.
            [r.error, ...(Array.isArray(s.warnings) ? s.warnings.map((w) => `⚠️ ${w}`) : [])]
              .filter(Boolean)
              .join(" · ");
      const noteRow = note
        ? `<tr><td colspan="5" class="small mut rownote"><span>${esc(note)}</span></td></tr>`
        : "";
      return `<tr><td>${esc(r.regionLabel)}</td>
        <td><span class="pill ${st.cls}">${esc(st.text)}</span></td>
        <td>${r.startedAt ? consoleDateTime(r.startedAt, lang) : "–"}</td>
        <td>${s.players ?? "–"}</td><td>${s.leads ?? "–"}</td></tr>${noteRow}`;
    })
    .join("");
  const body = `
    ${scrapeTabs("/scrape")}
    <div class="panel">
      <h2>${T(lang, "Scrape indítása")} ${helpLink("console.scrape")}</h2>
      ${notice ? `<div class="row"><span class="pill rejected">${esc(notice)}</span></div>` : ""}
      ${startForm}
      ${logBlock}
    </div>
    <div class="panel">
      <h2>${T(lang, "Korábbi futások")}</h2>
      <div class="tblwrap"><table><thead><tr><th>${T(lang, "Régió")}</th><th>${T(lang, "Státusz")}</th><th>Indult</th><th>${T(lang, "Szereplő")}</th><th>Lead</th></tr></thead>
      <tbody>${runRows || `<tr><td colspan="5" class="mut">${T(lang, "Még nincs futás.")}</td></tr>`}</tbody></table></div>
    </div>`;
  const refresh = job.running ? `<meta http-equiv="refresh" content="3">` : "";
  return layout("Scrape", body, { active: "/scrape" }).replace("</head>", `${refresh}</head>`);
}

/** Live counts for the hub's finance card + attention chips. */
export interface FinanceCounts {
  readonly docs: number;
  readonly open: number;
  readonly overdue: number;
  readonly partners: number;
  /** Current-year HUF net revenue counting toward the AAM cap + the cap. */
  readonly aamYearNetHuf: number;
  readonly aamLimitHuf: number;
  /** Non-HUF outgoing docs excluded from the sum (no FX rate stored). */
  readonly aamFxDocs: number;
  /** ADR-0443 OSS counter (EU-consumer e-services, EUR); absent in old fixtures. */
  readonly oss?: {
    readonly pct: number;
    readonly eurThisYear: number;
    readonly limitEur: number;
    readonly warn: boolean;
    readonly blocked: boolean;
    readonly reason: string;
  };
}

/** One submenu entry on a hub module card. */
/* ═══ HOME + MODULE DASHBOARDS (linear-shell README ④⑤) ═══════════════════════════
   The home is NOT a card grid any more: the sidebar already lists every function. It
   shows what the operator cannot see from the tree — the numbers (one widget per
   module) and what needs attention TODAY. A module's own dashboard shows the same two
   things for that module plus its function list. Both read ONE data object. */

/** Everything the home and the module dashboards render from — fetched once per request. */
export interface HubData {
  readonly r: FunnelReport;
  readonly scrapeRunning: boolean;
  readonly operatorName: string;
  readonly fin: FinanceCounts;
  /** Module-sales badge: sellable / total catalogue count (frozen plan). */
  readonly sales: { readonly on: number; readonly all: number };
  /** Test surface lagging behind origin/main, with the files blocking the sync
   *  (2026-09-08: it lagged 19 commits for two days and only a log file knew). */
  readonly stale: { readonly behind: number; readonly dirtyFiles: readonly string[] } | null;
  /** Replies to our outreach (ADR-0339) — the block on the home, the attention row, the widget row. */
  readonly replies: RepliesBlock;
  readonly repliesQuery: RepliesQuery;
  /** ADR-0425: running trials without a login from day 4 on (the red attention row). */
  readonly noLoginTrials?: readonly { leadId: string; name: string; day: number }[];
  /** ADR-0430: the „Messenger-út” block (switch, brake, today's count, 7-day rates). */
  readonly messenger?: MessengerStats;
  /** Lead-állomány (frozen plan design-refs/console/lead-allomany/, „B”): replaces the CRM card. */
  readonly stock?: LeadStock;
  /** The dashboard period chip (Ma / 7 nap / 1 hónap / Összes) — scopes the stock and the Megkeresések card. */
  readonly stockDays?: StockPreset;
  /** „Megnyitás csatornánként” (frozen plan design-refs/console/csatorna-megnyitas/, „B”): own Ma · 7 nap · Összes, not the chip. */
  readonly openChannels?: OpenChannelsData;
  readonly outreachP?: { readonly sent: number; readonly undelivered?: number; readonly replied: number; readonly orderIntent: number };
}

interface AttentionRow {
  readonly group: string;
  readonly tone: "bad" | "warn" | "info" | "ok" | "";
  readonly html: string;
  readonly href: string;
  readonly where: string;
}

/**
 * What needs attention today — the SAME predicates the old hero chips carried, as rows
 * with a destination. Each row belongs to a module, so the module dashboard shows only
 * its own; the home shows all. Silent rows stay silent (AAM below 80%, no overdue).
 */
function attentionRows(d: HubData, lang: string): readonly AttentionRow[] {
  const rows: AttentionRow[] = [];
  const b = (s: string) => `<b>${s}</b>`;
  // TEST-SURFACE STALENESS — the loudest row, because every other number here
  // describes a system the operator may not actually be looking at. Silent when
  // current; when blocked it names the file to clear, so the fix is one step away.
  if (d.stale) {
    rows.push({
      group: "system",
      tone: "bad",
      html:
        b(esc(T(lang, "⚠ A tesztfelület {n} committal elmarad", { n: d.stale.behind }))) +
        (d.stale.dirtyFiles.length
          ? ` — ${esc(T(lang, "A frissítést blokkolja: {list}", { list: d.stale.dirtyFiles.join(", ") }))}`
          : ` — ${esc(T(lang, "A frissítés nem futott le."))}`),
      href: "/help?topic=console.dashboard",
      where: T(lang, "Súgó"),
    });
  }
  // Someone answered our outreach and nobody has replied yet — a lost lead if it waits.
  if (d.replies.open) {
    rows.push({
      group: "crm",
      tone: "bad",
      html: `${b(String(d.replies.open))} ${esc(T(lang, "megválaszolatlan válasz a megkeresésekre"))}`,
      href: "/#replies",
      where: T(lang, "Válaszok"),
    });
  }
  // ADR-0425 (approved plan proba-eszkalacio): a trialist who has not logged in from day 4 on.
  const nl = d.noLoginTrials ?? [];
  if (nl.length) {
    const names = nl.map((x) => `${esc(x.name)} (${esc(T(lang, "{n}. nap", { n: x.day }))})`).join(", ");
    const stalled = nl.filter((x) => x.day >= 10).length;
    rows.push({
      group: "crm",
      tone: "bad",
      html:
        `${b(String(nl.length))} ${esc(T(lang, "próbázó nem lépett be"))}: ${names}` +
        (stalled ? ` — ${esc(T(lang, "ebből {n} elakadt (10 nap belépés nélkül)", { n: stalled }))}` : ""),
      href: nl.length === 1 ? `/lead/${encodeURIComponent(nl[0]!.leadId)}` : "/leads?client=trial",
      where: nl.length === 1 ? T(lang, "Lead-lap") : T(lang, "Próbázók"),
    });
  }
  // AAM cap meter (owner, 2026-09-06): silent below 80% — from there a warn row,
  // from 100% red. Crossing means the crossing invoice is FULLY taxable + a 15-day
  // NAV report, so the operator must see it coming.
  const aamPct = Math.round((d.fin.aamYearNetHuf / d.fin.aamLimitHuf) * 100);
  const aamMillions = (n: number) => (n / 1e6).toFixed(1).replace(".", ",");
  if (aamPct >= 80) {
    rows.push({
      group: "finance",
      tone: aamPct >= 100 ? "bad" : "warn",
      html:
        `${b(esc(T(lang, "AAM-limit")))}: ${b(`${aamPct}%`)} (${aamMillions(d.fin.aamYearNetHuf)} / ${aamMillions(d.fin.aamLimitHuf)} M Ft)` +
        (d.fin.aamFxDocs
          ? ` — ${esc(T(lang, "+{n} nem-HUF bizonylat nincs beszámítva (nincs árfolyam)", { n: d.fin.aamFxDocs }))}`
          : ""),
      href: "/documents",
      where: T(lang, "Bizonylat keresése"),
    });
  }
  // OSS threshold (ADR-0443, ország-réteg 3/3): silent below the warn tier (80 %); warn row
  // from there, red once new EU-consumer sales are HELD (threshold reached or not computable).
  const oss = d.fin.oss;
  if (oss && (oss.warn || oss.blocked)) {
    rows.push({
      group: "finance",
      tone: oss.blocked ? "bad" : "warn",
      html:
        `${b(esc(T(lang, "OSS-küszöb")))}: ${b(`${oss.pct}%`)} (${esc(formatMoney(Math.round(oss.eurThisYear), "EUR", lang))} / ${esc(formatMoney(oss.limitEur, "EUR", lang))})` +
        (oss.blocked ? ` — ${esc(T(lang, "az EU-s magánszemély-eladások visszatartva, amíg az OSS-regisztrációról nincs döntés"))}` : ""),
      href: "/documents",
      where: T(lang, "Bizonylat keresése"),
    });
  }
  if (d.fin.overdue) {
    rows.push({
      group: "finance",
      tone: "bad",
      html: `${b(String(d.fin.overdue))} ${esc(T(lang, "lejárt számla"))}`,
      href: "/documents?paid=0",
      where: T(lang, "Nyitott tételek"),
    });
  }
  if (d.fin.open) {
    rows.push({
      group: "finance",
      tone: "warn",
      html: `${b(String(d.fin.open))} ${esc(T(lang, "nyitott bizonylat"))}`,
      href: "/documents?paid=0",
      where: T(lang, "Nyitott tételek"),
    });
  }
  if (d.sales.on < d.sales.all) {
    rows.push({
      group: "crm",
      tone: "warn",
      html:
        b(esc(T(lang, "{on}/{all} modul eladó", { on: String(d.sales.on), all: String(d.sales.all) }))) +
        ` — ${esc(T(lang, "{k} modul ki van kapcsolva az értékesítésből", { k: d.sales.all - d.sales.on }))}`,
      href: "/pricing",
      where: T(lang, "Árazás és értékesítés"),
    });
  }
  // Counts EXACTLY what /leads shows when clicked — same predicate, one source
  // (defaultLeadQuery). The old chip counted qualification alone and said 267 next
  // to a list that said 260, with nothing explaining the gap (Elek FK-003).
  rows.push({
    group: "crm",
    tone: "info",
    html:
      `${b(String(d.r.leadTotals.leads))} ${esc(T(lang, "kvalifikált lead"))} — ` +
      esc(T(lang, "nincs vagy elavult honlapja van, és legalább 1 összegyűjtött képe (Anyag) — pontosan az a lista, ami a linkre kattintva nyílik")),
    href: "/leads",
    where: T(lang, "Lead-sor"),
  });
  rows.push({
    group: "crm",
    tone: d.scrapeRunning ? "ok" : "",
    html: `${b(esc(T(lang, "adatgyűjtés")))}: ${esc(d.scrapeRunning ? T(lang, "fut") : T(lang, "áll"))}`,
    href: "/scrape",
    where: T(lang, "Adatgyűjtés indítása"),
  });
  return rows;
}

function attentionHtml(rows: readonly AttentionRow[], lang: string): string {
  if (!rows.length) return "";
  return (
    `<div class="con-att" data-attention><div class="con-att__h">${esc(T(lang, "Figyelmet kér"))} <span class="con-att__cnt">${rows.length}</span>` +
    `<span class="con-sp"></span><span class="con-att__cnt">${esc(T(lang, "ma"))}</span></div>` +
    rows
      .map(
        (r) =>
          `<a class="con-att__row${r.tone ? ` is-${r.tone}` : ""}" href="${esc(r.href)}"><i class="con-att__st"></i><span>${r.html}</span><span class="con-att__m">${esc(r.where)}</span></a>`,
      )
      .join("") +
    `</div>`
  );
}

/** One widget per module — the numbers a tree cannot show. A module without one gets none. */
function hubWidget(groupId: string, d: HubData, lang: string): string {
  const kv = (rows: ReadonlyArray<readonly [string, string, string?]>) =>
    `<div class="con-w__kv">${rows
      .map(([k, v, href]) => `<span>${esc(k)}</span><b>${href ? `<a href="${esc(href)}">${esc(v)}</a>` : esc(v)}</b>`)
      .join("")}</div>`;
  const w = (icon: string, title: string, big: string, sub: string, rows: ReadonlyArray<readonly [string, string, string?]>) =>
    `<div class="con-w" data-widget="${esc(groupId)}"><div class="con-w__h">${ic(icon, 16)}${esc(title)}</div>` +
    `<div class="con-w__v">${esc(big)}</div><div class="con-w__s">${esc(sub)}</div>${kv(rows)}</div>`;
  const t = d.r.leadTotals;
  switch (groupId) {
    case "crm": {
      // Lead-állomány (owner, 2026-11-12, plan „B”): a full row, photo kind × state / channel / why waiting.
      if (d.stock) return leadStockCard(d.stock, d.stockDays ?? "0", ic("leads", 16), lang);
      // The two mock queues, counted per ACTIVE lead by the same predicates the MOCK filter
      // runs (countMockQueues) — the number and the list its link opens agree (tulaj, 2026-10-05).
      const nav = consoleNav();
      const queues: ReadonlyArray<readonly [string, string, string]> = nav
        ? [
            [T(lang, "Generált, jóvá nem hagyott mock (lead)"), String(nav.awaitingApproval), "/leads?mock=generated"],
            [T(lang, "Jóváhagyott, ki nem küldött mock (lead)"), String(nav.approvedUnsent), "/leads?mock=approved_unsent"],
          ]
        : [];
      return w("leads", "CRM", String(t.players), T(lang, "felmért szereplő, a diszkvalifikáltakkal együtt"), [
        [T(lang, "Kvalifikált lead"), String(t.leads), "/leads"],
        ...queues.slice(0, 1),
        [T(lang, "Jóváhagyott mock"), String(t.approved), "/leads?mock=approved"],
        ...queues.slice(1),
        [T(lang, "Eladó modul"), `${d.sales.on} / ${d.sales.all}`, "/pricing"],
      ]);
    }
    case "finance": {
      const pct = Math.round((d.fin.aamYearNetHuf / d.fin.aamLimitHuf) * 100);
      return w(
        "pricing",
        T(lang, "Pénzügy"),
        String(d.fin.open),
        d.fin.overdue
          ? T(lang, "nyitott bizonylat · {n} lejárt", { n: d.fin.overdue })
          : T(lang, "nyitott bizonylat · nincs lejárt"),
        [
          [T(lang, "Bizonylat"), String(d.fin.docs), "/documents"],
          [T(lang, "Partner"), String(d.fin.partners), "/partners"],
          [T(lang, "AAM-limit"), `${pct}%`, "/documents"],
          // The OSS counter, once there is EU-consumer revenue or a hold (ADR-0443).
          ...(d.fin.oss && (d.fin.oss.eurThisYear > 0 || d.fin.oss.blocked)
            ? [[T(lang, "OSS-küszöb"), `${d.fin.oss.pct}%`, "/documents"] as [string, string, string]]
            : []),
        ],
      );
    }
    case "report":
      if (d.outreachP && d.stockDays) {
        const days = d.stockDays;
        return w("report", T(lang, "Megkeresések"), String(d.outreachP.sent), T(lang, "kiküldött megkeresés · {per}", { per: stockPeriodPhrase(days, lang) }), [
          [T(lang, "Válaszolt"), String(d.outreachP.replied), "/?replies=all#replies"],
          // Owner 2026-11-30: a letter known not to have arrived is no outreach — shown apart, never in the total.
          ...(d.outreachP.undelivered ? [[T(lang, "Nem kézbesült (nem számít bele)"), String(d.outreachP.undelivered)] as [string, string]] : []),
          [T(lang, "Megkezdett rendelés"), String(d.outreachP.orderIntent), `/report?days=${days}`],
          [T(lang, "Tölcsér"), T(lang, "megnyitás"), `/report?days=${days}`],
        ]);
      }
      return w("report", T(lang, "Megkeresések"), String(d.r.total.sent), T(lang, "kiküldött megkeresés összesen"), [
        [T(lang, "Válaszolt"), String(d.replies.total), "/?replies=all#replies"],
        [T(lang, "Megkezdett rendelés"), String(d.r.total.orderIntent), "/report"],
        [T(lang, "Tölcsér"), T(lang, "megnyitás"), "/report"],
      ]);
    default:
      return "";
  }
}

/* ═══ REPLIES TO OUR OUTREACH (ADR-0339, approved plan: design-refs/console/valaszok B) ══
   Server-rendered master–detail: every list row is a link and every detail panel is in
   the markup (hidden but the selected one), so the block works without JS; the script
   only switches in place. Mobile shows the list OR the conversation (`data-open`). */

/** Which replies the request asked for — `?replies=all` and `?reply=<id>` on the home. */
export interface RepliesQuery {
  readonly filter: "open" | "all";
  readonly reply: string | null;
  /** ADR-0430: the channel filter (Minden / E-mail / SMS / Viber / WhatsApp); absent = all. */
  readonly channel?: "all" | ReplyChannel;
  /** The one-shot outcome of the last „Elküldöm” / suggestion on `reply` (shown as a toast). */
  readonly notice?: ReplyNotice | null;
  /** Poe's suggestion form — only on the copy curator's own account (ADR-0340). */
  readonly suggestForm?: boolean;
  /** Bábel's translation form — only on the translator's own account (ADR-0412, plan orszag-szuro-forditas ⑫). */
  readonly translateForm?: boolean;
}

/** What the redirect after a send / suggestion tells the operator (ADR-0340). */
export interface ReplyNotice {
  readonly kind: "translating" | "untranslated" | "scheduled" | "queued" | "sent" | "failed" | "suggested" | "translated" | "blocked" | "unblocked" | "erased";
  readonly detail: string | null;
  readonly at: Date | null;
}

const REPLIES_STALE_MS = 10 * 60_000;

function repliesHref(q: { readonly filter: "open" | "all"; readonly reply?: string | null; readonly channel?: "all" | ReplyChannel }): string {
  const p = [
    q.reply ? `reply=${encodeURIComponent(q.reply)}` : "",
    q.filter === "all" ? "replies=all" : "",
    q.channel && q.channel !== "all" ? `ch=${q.channel}` : "",
  ].filter(Boolean);
  return `/${p.length ? `?${p.join("&")}` : ""}#replies`;
}

/** The receipt line under our messenger message (ADR-0430): „Megnézve 12:14” / „Kézbesítve” / „Elküldve”. */
function outreachReceipt(o: ReplyOutreach, lang: string): string {
  if (o.receipt === "read") return o.readAt ? T(lang, "Megnézve {t}", { t: whenShort(o.readAt.toISOString(), lang) }) : T(lang, "Megnézve");
  if (o.receipt === "delivered") return T(lang, "Kézbesítve");
  return T(lang, "Elküldve");
}

/**
 * ADR-0430 (plan messenger-felulet ③): on Viber / WhatsApp the whole chat in time order — our
 * outreach (image + caption, receipt), every reply of the lead on that channel, our sent answers.
 */
function messengerThread(r: ReplyView, thread: readonly ReplyView[], lang: string): string {
  const o = r.outreach;
  const items: { at: number; html: string }[] = [];
  if (o) {
    items.push({
      at: o.sentAt?.getTime() ?? 0,
      html:
        `<div class="con-rep__bub is-out con-rep__bub--msg"><span class="con-rep__lbl">${esc(T(lang, "Kiküldött megkeresés"))} · ${esc(repChName(o.channel, lang))}` +
        `${o.sentAt ? ` · ${esc(whenShort(o.sentAt.toISOString(), lang))}` : ""}</span>` +
        `<img class="con-rep__img" src="/messenger/kep/${esc(o.outboxId)}" alt="${esc(T(lang, "a kiküldött kép"))}" loading="lazy">` +
        `${trText(r, "outreach", o.text ?? "", lang)}<span class="con-rep__rcpt${o.receipt === "read" ? " is-read" : ""}">${esc(outreachReceipt(o, lang))}</span></div>`,
    });
  }
  for (const x of thread) {
    items.push({
      at: x.receivedAt.getTime(),
      html: `<div class="con-rep__bub is-in"><span class="con-rep__lbl">${esc(repChName(x.channel, lang))} · ${esc(whenShort(x.receivedAt.toISOString(), lang))}</span>${trText(x, "body", x.body, lang)}</div>`,
    });
    for (const sd of x.sends.filter((y) => y.status === "sent")) {
      items.push({
        at: (sd.sentAt ?? sd.createdAt).getTime(),
        html: `<div class="con-rep__bub is-sent"><span class="con-rep__lbl">${esc(T(lang, "Elküldött válasz"))} · ${esc(repChName(sd.channel, lang))} · ${esc(whenShort((sd.sentAt ?? sd.createdAt).toISOString(), lang))} · ${esc(sd.by)}</span>${repSentText(x, sd, lang)}</div>`,
      });
    }
  }
  return items
    .sort((a, b) => a.at - b.at)
    .map((i) => i.html)
    .join("");
}

// ── Plan orszag-szuro-forditas ⑦–⑫ (owner 2026-11-26, „2.B · 3 igen”): the lead's country chip and
// the conversation in the operator's console language — Bábel's translation on top, the original
// always under it, dimmed. The code translates nothing (ADR-0412); a missing translation says so.

/** A language code as the operator reads it, in the console language („horvát”); the code when unknown. */
function repLangName(code: string, lang: string): string {
  try {
    return new Intl.DisplayNames([lang], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** The lead's country as a small ISO chip (title: the country's name); "" when unknown. */
function repIso(r: ReplyView, lang: string): string {
  const c = r.country ?? "";
  if (!c) return "";
  const name = countryDisplayName(c, lang);
  return `<span class="con-rep__iso" title="${esc(name)}">${esc(c)}</span>`;
}

/**
 * One conversation text in the operator's language (README ⑧⑨⑪): translated → „Fordítás (horvát) ·
 * Bábel” + the translation, then the original dimmed; not yet → „Bábel fordítja…” + the original;
 * same language / unknown language → the text alone. `sendsOriginal` marks the original as what
 * goes out (Poe's draft: „Elküldöm” sends the lead-language text, never the translation).
 */
function trText(
  r: ReplyView,
  part: TranslationPart,
  source: string,
  lang: string,
  opts: { cut?: (s: string) => string; sendsOriginal?: boolean } = {},
): string {
  const cut = opts.cut ?? ((x: string) => x);
  const from = r.lang ?? null;
  if (!needsTranslation(source, from, lang)) return esc(cut(source));
  const fromName = repLangName(from!, lang);
  const t = translationOf(r.translations?.[part], source, from, lang);
  if (!t)
    return (
      `<span class="con-rep__trw">${esc(T(lang, "Bábel fordítja ({to})… addig az eredeti ({from})", { to: repLangName(lang, lang), from: fromName }))}</span>` +
      esc(cut(source))
    );
  const origLabel = opts.sendsOriginal ? T(lang, "Eredeti · {from} — ez megy ki", { from: fromName }) : T(lang, "Eredeti · {from}", { from: fromName });
  return (
    `<span class="con-rep__trh">${esc(T(lang, "Fordítás ({from}) · {by}", { from: fromName, by: t.by }))}</span>` +
    `<span class="con-rep__trt">${esc(cut(t.text))}</span>` +
    `<span class="con-rep__orig"><span class="con-rep__origl">${esc(origLabel)}</span>${esc(cut(source))}</span>`
  );
}

/**
 * 0167 (plan valasz-visszaforditas): what an answer of ours says, in the operator's language. The
 * operator's own text Bábel translated → their text on top, what went out under it; Poe's draft
 * sent unchanged in another language → Bábel's translation of it on top; otherwise the text.
 */
function repSentText(r: ReplyView, x: ReplySendView, lang: string, went = true): string {
  const from = r.lang ?? null;
  const fromName = from ? repLangName(from, lang) : "";
  const outLabel = went ? T(lang, "Ez ment ki · {from} · Bábel fordítása", { from: fromName }) : T(lang, "Ez megy ki · {from} · Bábel fordítása", { from: fromName });
  if (x.sourceText && x.body)
    return (
      `<span class="con-rep__origl">${esc(T(lang, "A te szöveged"))}</span><span class="con-rep__trt">${esc(x.sourceText)}</span>` +
      `<span class="con-rep__orig"><span class="con-rep__origl">${esc(outLabel)}</span>${esc(x.body)}</span>`
    );
  const t = needsTranslation(x.body, from, lang) ? translationOf(r.translations?.suggestion, x.body, from, lang) : null;
  if (!t) return esc(x.body);
  return (
    `<span class="con-rep__trh">${esc(T(lang, "Fordítás ({from}) · {by}", { from: fromName, by: t.by }))}</span><span class="con-rep__trt">${esc(t.text)}</span>` +
    `<span class="con-rep__orig"><span class="con-rep__origl">${esc(went ? T(lang, "Eredeti · {from} — ez ment ki", { from: fromName }) : T(lang, "Eredeti · {from} — ez megy ki", { from: fromName }))}</span>${esc(x.body)}</span>`
  );
}

/** Is this conversation in another language than the operator's console (0167: they write in theirs)? */
function repForeign(r: ReplyView, lang: string): boolean {
  return !!r.lang && r.lang !== lang.toLowerCase();
}

/** The parts of a conversation still waiting for Bábel in `target` — his form lists them. */
function repMissingTr(r: ReplyView, target: string): { part: TranslationPart; text: string }[] {
  const out: { part: TranslationPart; text: string }[] = [];
  const parts: [TranslationPart, string | null | undefined][] = [
    ["body", r.body],
    ["ours", r.outreach || r.pageQuestion ? null : r.oursText],
    ["outreach", r.outreach?.text],
    ["suggestion", r.suggestion?.text],
  ];
  for (const [part, text] of parts)
    if (text && needsTranslation(text, r.lang ?? null, target) && !translationOf(r.translations?.[part], text, r.lang ?? null, target)) out.push({ part, text });
  return out;
}

/** Bábel's translation form — a plain POST per part with his own account (the Poe-form pattern). */
function repBabelForm(r: ReplyView, hidden: string, lang: string): string {
  const missing = repMissingTr(r, lang);
  // 0167: the operator's answer waiting for him — INTO the conversation's language, and it goes out.
  const owed = r.sends[0]?.status === "translating" && r.sends[0].sourceText && r.lang ? r.sends[0] : null;
  if (!missing.length && !owed) return "";
  const answerForm = owed
    ? `<form method="post" action="/replies/${esc(r.id)}/translate">${hidden}` +
      `<input type="hidden" name="part" value="answer"><input type="hidden" name="lang" value="${esc(r.lang!)}"><input type="hidden" name="hash" value="${esc(sourceHash(owed.sourceText!))}">` +
      `<label>${esc(T(lang, "Az operátor válasza → {to} — ez megy ki a szállásadónak", { to: repLangName(r.lang!, lang) }))}` +
      `<span class="con-rep__ref">${esc(owed.sourceText!)}</span><textarea name="text" class="con-rep__ta" required></textarea></label>` +
      `<button type="submit" class="con-btn">${esc(T(lang, "Fordítás letétele"))}</button></form>`
    : "";
  const partName: Record<TranslationPart, string> = {
    body: T(lang, "a bejövő üzenet"),
    ours: T(lang, "a kiküldött megkeresés"),
    outreach: T(lang, "a kiküldött megkeresés"),
    suggestion: T(lang, "Poe javaslata"),
  };
  return (
    `<details class="con-rep__poe"><summary>${esc(T(lang, "Fordítás letétele (Bábel)"))}</summary>` +
    answerForm +
    missing
      .map(
        (m) =>
          `<form method="post" action="/replies/${esc(r.id)}/translate">${hidden}` +
          `<input type="hidden" name="part" value="${m.part}"><input type="hidden" name="lang" value="${esc(lang)}"><input type="hidden" name="hash" value="${esc(sourceHash(m.text))}">` +
          `<label>${esc(partName[m.part])} → ${esc(repLangName(lang, lang))}<textarea name="text" class="con-rep__ta" required></textarea></label>` +
          `<button type="submit" class="con-btn">${esc(T(lang, "Fordítás letétele"))}</button></form>`,
      )
      .join("") +
    `</details>`
  );
}

/** „Kiküldött levél · ma 9:27 · „tárgy"" — what the bubble above the reply says about OUR message. */
function oursLabel(r: ReplyView, lang: string): string {
  const at = r.oursAt ? ` · ${whenShort(r.oursAt.toISOString(), lang)}` : "";
  if (r.channel === "email") {
    // 0168: an answer to a system mail of ours (notice, invoice, trial, login) — not to an outreach.
    if (r.context === "platform") return T(lang, "Kiküldött rendszerlevél (nem megkeresés)") + at + (r.oursSubject ? ` · „${r.oursSubject}”` : "");
    return T(lang, "Kiküldött levél") + at + (r.oursSubject ? ` · „${r.oursSubject}”` : "");
  }
  return (r.sentMms ? T(lang, "Kiküldött MMS + SMS") : T(lang, "Kiküldött SMS")) + at;
}

/** One line of a message, whitespace folded; cut on a word boundary with „…" past `max`. */
function replyExcerpt(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 20)).trimEnd()}…`;
}

/** Our sent message as the bubble shows it: an SMS whole, a long letter as its opening
 *  (the reply is what the operator reads here; the full letter is on the lead page). */
const OURS_MAX = 260;

function replySender(r: ReplyView): string {
  const addr = r.channel !== "email" ? displayPhone(r.sender) : r.sender;
  return r.senderName ? `${r.senderName} · ${addr}` : addr;
}

/** The freshness line: how often the collector looks, and when it last did (warn when it stopped). */
function repliesFreshness(b: RepliesBlock, lang: string, now: Date): string {
  const { sms, email } = b.checked;
  const stale = [sms, email].some((d) => !d || now.getTime() - d.getTime() > REPLIES_STALE_MS);
  const w = (d: Date | null) => (d ? whenShort(d.toISOString(), lang, now) : T(lang, "még nem nézte"));
  const last =
    sms && email && w(sms) === w(email)
      ? T(lang, "utoljára {t}", { t: w(sms) })
      : T(lang, "SMS utoljára {s}, e-mail utoljára {e}", { s: w(sms), e: w(email) });
  return (
    `<span class="con-rep__src${stale ? " is-stale" : ""}">` +
    `${esc(T(lang, "SMS percenként, e-mail 2 percenként frissül"))} · ${esc(last)}</span>`
  );
}

/** A FUTURE moment, the way the queue line says it: „ma 9:00” / „holnap 9:00” / „hétfő 9:00”. */
function whenAhead(d: Date, lang: string, now: Date = new Date()): string {
  const day = (x: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest" }).format(x);
  const time = new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", hour: "numeric", minute: "2-digit" }).format(d);
  if (day(d) === day(now)) return T(lang, "ma {t}", { t: time });
  if (day(d) === day(new Date(now.getTime() + 86_400_000))) return T(lang, "holnap {t}", { t: time });
  const wd = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Budapest", weekday: "short" }).format(d);
  const names: Record<string, string> = {
    Mon: T(lang, "hétfő"),
    Tue: T(lang, "kedd"),
    Wed: T(lang, "szerda"),
    Thu: T(lang, "csütörtök"),
    Fri: T(lang, "péntek"),
    Sat: T(lang, "szombat"),
    Sun: T(lang, "vasárnap"),
  };
  return `${names[wd] ?? wd} ${time}`;
}

/** The channel's display name (ADR-0430: + Viber / WhatsApp — product names, not translated). */
function repChName(ch: ReplyChannel, lang: string): string {
  return ch === "sms" ? "SMS" : ch === "viber" ? "Viber" : ch === "whatsapp" ? "WhatsApp" : T(lang, "E-mail");
}

/** „SMS” / „E-mail” / „Viber” / „WhatsApp” chip of the answer box. */
function repChan(ch: ReplyChannel, lang: string): string {
  return `<span class="con-rep__ch">${ic(ch === "email" ? "mail" : "sms", 13)}${esc(repChName(ch, lang))}</span>`;
}

/** The address line under the box head: number + parts (SMS) or address + „subject” (e-mail). */
function repAddr(r: ReplyView, text: string, subject: string | null, lang: string): string {
  const to = r.channel !== "email" ? displayPhone(r.sender) : r.sender;
  const tail = r.channel === "sms" ? T(lang, "{n} SMS-rész", { n: smsParts(text) }) : r.channel === "email" ? `„${subject ?? ""}”` : repChName(r.channel, lang);
  return `<div class="con-rep__row">${repChan(r.channel, lang)}<span class="con-rep__hint">${esc(to)} · ${esc(tail)}</span></div>`;
}

/** The send's state line (README ⑦ / ⑦b). */
function repState(x: ReplySendView, r: ReplyView, hidden: string, lang: string): string {
  if (x.status === "scheduled")
    return `<span class="con-rep__st is-q" data-rep-pending="${esc(r.id)}">${icf("clock", 13)}${esc(T(lang, "Sorban — {when} megy ki", { when: x.scheduledFor ? whenAhead(x.scheduledFor, lang) : "—" }))}</span>`;
  if (x.status === "queued") {
    // ADR-0430: a Viber/WhatsApp answer is typed into the chat by the S10, not sent by the modem.
    // (An already-translated label + the app name: no new string waits for Bábel.)
    const how = x.channel === "viber" || x.channel === "whatsapp" ? `${T(lang, "Válasz a sorban")} · ${repChName(x.channel, lang)}` : T(lang, "Sorban — a modem-sáv viszi ki");
    return `<span class="con-rep__st is-q" data-rep-pending="${esc(r.id)}"><span class="con-rep__spin"></span>${esc(how)}</span>`;
  }
  if (x.status === "failed")
    return (
      `<span class="con-rep__st is-err">${icf("alert", 13)}${esc(T(lang, "Nem ment ki: {why}", { why: x.error ?? "—" }))}</span>` +
      `<form method="post" action="/replies/${esc(r.id)}/send">${hidden}<input type="hidden" name="text" value="${esc(x.sourceText ?? x.body)}">` +
      `<input type="hidden" name="subject" value="${esc(x.subject ?? "")}"><button type="submit" class="con-btn">${esc(T(lang, "Újraküldés"))}</button></form>`
    );
  return "";
}

/** „Javasolt válasz” head: author · szövegkurátor · time, then the „mire alapozott” chips. */
/**
 * 0171 (brief 2026-12-01): the lead told us its unit count / sent its own photos → its plan is re-rendered
 * with them on the link it already has. One line above the answer: what the plan follows, its state, the link
 * (the operator puts it into the answer; nothing goes out by itself).
 */
function repOwnerPlan(r: ReplyView, lang: string): string {
  const o = r.ownerPlan;
  if (!o || (!o.units && !o.photos)) return "";
  const facts = [
    o.units ? T(lang, o.kind === "room" ? "{n} szoba" : "{n} apartman", { n: o.units }) : null,
    o.photos ? T(lang, "{n} saját kép", { n: o.photos }) : null,
  ].filter(Boolean).join(" · ");
  const state =
    o.state === "ready"
      ? `<span class="con-rep__tag is-sug">${icf("check", 11)}${esc(T(lang, "elkészült"))}</span>`
      : o.state === "failed"
        ? `<span class="con-rep__tag is-late">${esc(T(lang, "elakadt"))}</span>`
        : `<span class="con-rep__tag is-wait">${esc(T(lang, "készül"))}</span>`;
  const link = o.link && o.state === "ready" ? ` <a href="${esc(o.link)}" target="_blank" rel="noopener">${esc(T(lang, "Megnyitás"))}</a>` : "";
  return (
    `<div class="con-rep__sug is-solid" data-rep-owner="${esc(r.id)}"><div class="con-rep__sh"><b>${esc(T(lang, "Új terv a lead adataival"))}</b>${state}</div>` +
    `<p class="con-rep__hint con-rep__p1">${esc(facts)}${o.evidence ? ` — ${esc(T(lang, "a válaszából: „{q}”", { q: o.evidence }))}` : ""}${link}</p>` +
    (o.link && o.state === "ready" ? `<p class="con-rep__hint">${esc(T(lang, "Ugyanaz a link, amit a lead már kapott — a válaszba ezt írd."))} <span class="con-rep__ro">${esc(o.link)}</span></p>` : "") +
    (o.state === "failed"
      ? `<p class="con-rep__hint">${esc(T(lang, "A gép többszöri próbára sem tudta elkészíteni; a ház riasztást kapott. A válaszba addig ne ígérd az új tervet."))}</p>` +
        (o.error ? `<details class="con-rep__hint"><summary>${esc(T(lang, "Részletek"))}</summary>${esc(o.error)}</details>` : "")
      : "") +
    `</div>`
  );
}

function repSugHead(r: ReplyView, lang: string): string {
  const s = r.suggestion!;
  return (
    `<div class="con-rep__sh"><b>${esc(T(lang, "Javasolt válasz"))}</b><span class="con-rep__mut">${esc(s.by)} · ${esc(T(lang, "szövegkurátor"))} · ${esc(whenShort(s.at.toISOString(), lang))}</span>` +
    `<span class="con-rep__tag is-wait" data-rep-edited hidden>${esc(T(lang, "átírva"))}</span></div>` +
    (s.basis.length ? `<div class="con-rep__basis" title="${esc(T(lang, "Mire alapozott"))}">${s.basis.map((b) => `<span>${esc(b)}</span>`).join("")}</div>` : "")
  );
}

/**
 * The answer under the conversation (ADR-0340, plan valaszok-valasz A): Poe's draft bubble
 * with „Elküldöm” / „Szerkesztem”, the „készül” box with „Megírom magam” while he writes,
 * the in-place editor, the queue / error line, and Poe's own form on his account.
 */
function replyAnswer(r: ReplyView, q: RepliesQuery, hidden: string, lang: string): string {
  const latest = r.sends[0] ?? null;
  // ADR-0430: on a messenger chat the sent answers are already in the thread above.
  const sent = r.outreach ? [] : r.sends.filter((x) => x.status === "sent").reverse();
  const bubbles = sent
    .map((x) => {
      const via =
        x.channel === "sms"
          ? `SMS · ${T(lang, "{n} rész", { n: x.parts ?? smsParts(x.body) })}`
          : x.channel === "email"
            ? `${T(lang, "E-mail")} · „${x.subject ?? ""}”`
            : repChName(x.channel, lang);
      return `<div class="con-rep__bub is-sent"><span class="con-rep__lbl">${esc(T(lang, "Elküldött válasz"))} · ${esc(via)} · ${esc(whenShort((x.sentAt ?? x.createdAt).toISOString(), lang))} · ${esc(x.by)}</span>${repSentText(r, x, lang)}</div>`;
    })
    .join("");
  const poe = q.suggestForm ? repPoeForm(r, hidden, lang) : "";
  // A send that went out and is still marked answered closes the composer; „Visszavonás”
  // (only the mark) opens it again for a follow-up.
  if (sent.length && r.answeredAt) return bubbles + poe;
  // 0167: the operator's own text waits for Bábel; once he lays it down it goes out by itself.
  if (latest && latest.status === "translating") {
    const to = r.lang ? repLangName(r.lang, lang) : "—";
    return (
      bubbles +
      `<div class="con-rep__sug is-solid is-tr"><div class="con-rep__sh"><b>${esc(T(lang, "Fordításra vár"))}</b>` +
      `<span class="con-rep__mut">${esc(T(lang, "Bábel lefordítja ({to})", { to }))} · ${esc(latest.by)} · ${esc(whenShort(latest.createdAt.toISOString(), lang))}</span></div>` +
      `<span class="con-rep__origl">${esc(T(lang, "A te szöveged"))}</span><p class="con-rep__txt">${esc(latest.sourceText ?? "")}</p>` +
      `<p class="con-rep__hint">${esc(T(lang, "Amint Bábel letette a fordítást, magától kimegy — a lead helyi idejében, a küldés-ablakon belül. Újra nem kell jóváhagynod."))}</p>` +
      `<div class="con-rep__row"><span class="con-rep__st is-q" data-rep-pending="${esc(r.id)}"><span class="con-rep__spin"></span>${esc(T(lang, "Fordításra vár"))}</span>` +
      `<form method="post" action="/replies/${esc(r.id)}/untranslate">${hidden}<button type="submit" class="con-btn">${esc(T(lang, "Visszavonom"))}</button></form></div></div>` +
      poe
    );
  }
  if (latest && (latest.status === "scheduled" || latest.status === "queued")) {
    return (
      bubbles +
      `<div class="con-rep__sug is-solid"><div class="con-rep__sh"><b>${esc(T(lang, "Válasz a sorban"))}</b><span class="con-rep__mut">${esc(latest.by)}</span></div>` +
      repAddr(r, latest.body, latest.subject, lang) +
      `<p class="con-rep__txt">${repSentText(r, latest, lang, false)}</p><div class="con-rep__row">${repState(latest, r, hidden, lang)}</div></div>` +
      poe
    );
  }
  const failed = latest?.status === "failed" ? latest : null;
  const sug = r.suggestion;
  // 0167: a send taken back before Bábel translated it has no body yet — the operator's text stands in.
  const base = failed ? failed.body || failed.sourceText || "" : (sug?.text ?? "");
  // 0167 (plan valasz-visszaforditas A, owner 2026-11-30 „Csak a saját nyelvemen írok választ.”): in a
  // conversation in another language the editor holds the operator's language — Bábel's translation
  // of Poe's draft (none yet → empty, the operator may write their own); a changed text goes to Bábel.
  const foreign = repForeign(r, lang);
  const sugTr = foreign && sug ? translationOf(r.translations?.suggestion, sug.text, r.lang ?? null, lang) : null;
  const edBase = failed ? (failed.sourceText ?? failed.body) : foreign ? (sugTr?.text ?? "") : (sug?.text ?? "");
  const edSug = foreign ? (sugTr?.text ?? "") : (sug?.text ?? "");
  const toName = r.lang ? repLangName(r.lang, lang) : "";
  const subj = r.channel === "email" ? (failed?.subject ?? sug?.subject ?? replySubjectOf(r)) : null;
  const subjIn = subj !== null ? `<input type="hidden" name="subject" value="${esc(subj)}">` : "";
  const head = sug ? repSugHead(r, lang) : `<div class="con-rep__sh"><b>${esc(T(lang, "Saját válasz"))}</b></div>`;
  const view = base
    ? `<div class="con-rep__sug" data-rep-view="${esc(r.id)}">${head}${repAddr(r, base, subj, lang)}<p class="con-rep__txt">${!failed && sug ? trText(r, "suggestion", base, lang, { sendsOriginal: true }) : esc(base)}</p>` +
      `<div class="con-rep__row"><form method="post" action="/replies/${esc(r.id)}/send">${hidden}<input type="hidden" name="text" value="${esc(base)}">${subjIn}` +
      `<button type="submit" class="con-rep__send">${icf("send", 13)}${esc(T(lang, "Elküldöm"))}</button></form>` +
      `<button type="button" class="con-btn" data-rep-edit="${esc(r.id)}">${icf("pen", 13)}${esc(T(lang, "Szerkesztem"))}</button>` +
      `${failed ? repState(failed, r, hidden, lang) : ""}</div></div>`
    : sent.length
    ? // Already answered from here, the mark undone: a follow-up is the operator's own text.
      `<div class="con-rep__row" data-rep-view="${esc(r.id)}"><button type="button" class="con-btn" data-rep-own="${esc(r.id)}">${icf("pen", 13)}${esc(T(lang, "Megírom magam"))}</button></div>`
    : r.suggestionOverdue
    ? // 0170: Poe missed it (stuck ticket) — no endless „készül”; the house has been alerted.
      `<div class="con-rep__sug is-wait" data-rep-view="${esc(r.id)}"><div class="con-rep__sh"><b>${esc(T(lang, "Javasolt válasz"))}</b><span class="con-rep__tag is-late">${esc(T(lang, "elakadt"))}</span></div>` +
      `<p class="con-rep__hint con-rep__p1">${esc(T(lang, "Poe {t} óta nem készítette el; a ház riasztást kapott. Írd meg te.", { t: whenShort((r.queuedAt ?? r.receivedAt).toISOString(), lang) }))}</p>` +
      `<div class="con-rep__row"><button type="button" class="con-btn" data-rep-own="${esc(r.id)}">${icf("pen", 13)}${esc(T(lang, "Megírom magam"))}</button></div></div>`
    : `<div class="con-rep__sug is-wait" data-rep-view="${esc(r.id)}"><div class="con-rep__sh"><b>${esc(T(lang, "Javasolt válasz"))}</b><span class="con-rep__tag is-wait">${esc(T(lang, "készül"))}</span></div>` +
      `<p class="con-rep__hint con-rep__p1">${esc(T(lang, "Poe dolgozik rajta ({t} óta). Ha nem vársz rá, írd meg te.", { t: whenShort((r.queuedAt ?? r.receivedAt).toISOString(), lang) }))}</p>` +
      `<div class="con-rep__row"><button type="button" class="con-btn" data-rep-own="${esc(r.id)}">${icf("pen", 13)}${esc(T(lang, "Megírom magam"))}</button></div></div>`;
  const to = r.channel !== "email" ? displayPhone(r.sender) : r.sender;
  const editor =
    `<form class="con-rep__sug is-solid" method="post" action="/replies/${esc(r.id)}/send" data-rep-ed="${esc(r.id)}" data-ch="${r.channel}"` +
    ` data-sug="${esc(edSug)}" data-sugsub="${esc(sug?.subject ?? "")}"${foreign ? ' data-tr="1"' : ""} hidden>${hidden}` +
    `${sug ? repSugHead(r, lang) : `<div class="con-rep__sh"><b>${esc(T(lang, "Saját válasz"))}</b>${sent.length ? "" : `<span class="con-rep__mut">${esc(T(lang, "Poe is dolgozik rajta"))}</span>`}</div>`}` +
    `<div class="con-rep__row">${repChan(r.channel, lang)}<span class="con-rep__hint">${esc(T(lang, "ugyanazon a csatornán, ahol a válasz jött"))}</span></div>` +
    `<div class="con-rep__fld"><label>${esc(T(lang, "Címzett"))}</label><span class="con-rep__ro">${esc(to)}</span>` +
    (subj !== null ? `<label for="rep-subj-${esc(r.id)}">${esc(T(lang, "Tárgy"))}</label><input id="rep-subj-${esc(r.id)}" name="subject" maxlength="300" value="${esc(subj)}">` : "") +
    `</div>` +
    (foreign
      ? `<div class="con-rep__edg"><div>` +
        `<label class="con-rep__origl" for="rep-ta-${esc(r.id)}">${esc(T(lang, "A válasz szövege · {lang}", { lang: repLangName(lang, lang) }))}</label>` +
        `<textarea id="rep-ta-${esc(r.id)}" class="con-rep__ta" name="text" placeholder="${esc(T(lang, "Írd ide a választ…"))}">${esc(edBase)}</textarea>` +
        `<p class="con-rep__hint con-rep__trhint" data-rep-trch>${esc(T(lang, "Átírtad — Bábel lefordítja ({to}), utána a válasz magától kimegy. Újra nem kell jóváhagynod.", { to: toName }))}</p>` +
        (sug ? `<p class="con-rep__hint" data-rep-trsame hidden>${esc(T(lang, "Változatlanul Poe eredetije ({from}) megy ki, azonnal.", { from: toName }))}</p>` : "") +
        `</div>` +
        (sug
          ? `<div class="con-rep__refd"><span class="con-rep__origl">${esc(T(lang, "Poe eredetije · {from} (tájékoztató)", { from: toName }))}</span><span class="con-rep__ref">${esc(sug.text)}</span></div>`
          : "") +
        `</div>` +
        (sug
          ? `<details class="con-rep__refm"><summary>${esc(T(lang, "Poe eredetije · {from} (tájékoztató)", { from: toName }))}</summary><span class="con-rep__ref">${esc(sug.text)}</span></details>`
          : "")
      : `<textarea class="con-rep__ta" name="text" aria-label="${esc(T(lang, "Válasz szövege"))}" placeholder="${esc(T(lang, "Írd ide a választ…"))}">${esc(base)}</textarea>`) +
    `<div class="con-rep__cnt" data-rep-cnt></div>` +
    `<div class="con-rep__arr" data-rep-arr hidden>${esc(T(lang, "Poe közben letett egy javaslatot — a te szövegedet nem írta felül."))}` +
    `<button type="button" class="con-btn" data-rep-load>${esc(T(lang, "Betöltöm a javaslatot"))}</button></div>` +
    `<div class="con-rep__row"><button type="submit" class="con-rep__send" data-rep-send>${icf("send", 13)}` +
    (foreign
      ? `<span data-rep-sendl data-l-tr="${esc(T(lang, "Lefordíttatom és elküldöm"))}" data-l-send="${esc(T(lang, "Elküldöm"))}">${esc(T(lang, "Lefordíttatom és elküldöm"))}</span>`
      : esc(T(lang, "Elküldöm"))) +
    `</button>` +
    `<button type="button" class="con-btn" data-rep-cancel>${esc(T(lang, "Mégse"))}</button></div></form>`;
  return bubbles + repOwnerPlan(r, lang) + view + editor + poe;
}

/** „Re: <subject>” of the incoming letter (or of ours when the reply had none). */
function replySubjectOf(r: ReplyView): string {
  const s = (r.subject ?? r.oursSubject ?? "").trim();
  return /^re:/i.test(s) ? s : `Re: ${s}`.trim();
}

/** Poe's suggestion form — a plain POST with his own account (ADR-0329 ④ pattern). */
function repPoeForm(r: ReplyView, hidden: string, lang: string): string {
  const s = r.suggestion;
  return (
    `<details class="con-rep__poe"><summary>${esc(T(lang, "Javaslat letétele (Poe)"))}</summary>` +
    `<form method="post" action="/replies/${esc(r.id)}/suggest">${hidden}` +
    `<label>${esc(T(lang, "A javasolt válasz szövege"))}<textarea name="text" class="con-rep__ta" required>${esc(s?.text ?? "")}</textarea></label>` +
    (r.channel === "email" ? `<label>${esc(T(lang, "Tárgy"))}<input name="subject" maxlength="300" value="${esc(s?.subject ?? replySubjectOf(r))}"></label>` : "") +
    `<label>${esc(T(lang, "Mire alapozott (soronként egy)"))}<textarea name="basis" rows="3">${esc((s?.basis ?? []).join("\n"))}</textarea></label>` +
    `<button type="submit" class="con-btn">${esc(T(lang, "Javaslat letétele"))}</button></form></details>`
  );
}

/** The toast after the redirect of a send / suggestion (README ⑧ wording). */
function replyToast(r: ReplyView | null, n: ReplyNotice | null | undefined, lang: string): string {
  if (!r || !n) return "";
  const text =
    n.kind === "sent"
      ? T(lang, "Kiment — {lead} · megválaszoltnak jelölve", { lead: r.leadName })
      : n.kind === "queued"
        ? T(lang, "Sorban — a modem-sáv viszi ki · {lead}", { lead: r.leadName })
        : n.kind === "scheduled"
          ? T(lang, "Sorba állítva — {when} megy ki · {lead}", { when: n.at ? whenAhead(n.at, lang) : "—", lead: r.leadName })
          : n.kind === "translating"
            ? T(lang, "Bábel lefordítja, utána magától kimegy · {lead}", { lead: r.leadName })
          : n.kind === "untranslated"
            ? T(lang, "Visszavonva — nem megy ki · {lead}", { lead: r.leadName })
          : n.kind === "suggested"
            ? T(lang, "Javaslat letéve — {lead}", { lead: r.leadName })
            : n.kind === "translated"
              ? T(lang, "Fordítás letéve — {lead}", { lead: r.leadName })
            : n.kind === "blocked"
              ? T(lang, "Elutasítónak jelölve — {lead} többé semmilyen üzenetet nem kap", { lead: r.leadName })
              : n.kind === "unblocked"
                ? T(lang, "Az elutasító-jel levéve — {lead}", { lead: r.leadName })
              : n.kind === "erased"
                ? `${T(lang, "Törölve — {lead}: a bemutató oldal nem nyílik meg többé. Most írd meg a megerősítést.", { lead: r.leadName })}${n.detail ? ` · ${n.detail}` : ""}`
            : `${T(lang, "Nem ment ki — a tétel megválaszolatlan maradt")}${n.detail ? ` · ${n.detail}` : ""}`;
  return `<div class="con-rep__toast${n.kind === "failed" ? " is-err" : ""}" role="status" data-rep-toast>${esc(text)}</div>`;
}

function replyPanel(r: ReplyView, q: RepliesQuery, selected: boolean, lang: string, thread: readonly ReplyView[] = [r]): string {
  const pill = r.answeredAt
    ? `<span class="con-rep__pill is-done">${icf("check", 12)}${esc(T(lang, "Megválaszolva"))}</span>`
    : `<span class="con-rep__pill is-open">${esc(T(lang, "Megválaszolatlan"))}</span>`;
  const hidden = `<input type="hidden" name="f" value="${q.filter}" data-rep-fin>`;
  const acts = r.answeredAt
    ? `<span class="con-rep__meta">${esc(T(lang, "Megválaszolta: {who} · {at}", { who: r.answeredBy ?? "—", at: whenShort(r.answeredAt.toISOString(), lang) }))}` +
      `${r.sends.some((x) => x.status === "sent") ? ` ${esc(T(lang, "(elküldött válasz)"))}` : ""} · ` +
      `<form method="post" action="/replies/${esc(r.id)}/undo">${hidden}<button type="submit" class="ghost con-rep__undo">${esc(T(lang, "Visszavonás"))}</button></form></span>`
    : `<form method="post" action="/replies/${esc(r.id)}/answered">${hidden}<button type="submit" class="ghost con-rep__do">${icf("check", 13)}${esc(T(lang, "Megválaszoltam"))}</button></form>`;
  return (
    `<div class="con-rep__p" data-rep-p="${esc(r.id)}"${selected ? "" : " hidden"}>` +
    `<div class="con-rep__dh"><a class="con-btn con-btn--sm con-rep__back" href="${esc(repliesHref({ filter: q.filter }))}" data-rep-back>${icf("back", 13)}${esc(T(lang, "Vissza"))}</a>` +
    `<span class="con-rep__pn">${esc(r.leadName)}</span>${repIso(r, lang)}` +
    `<span class="con-rep__who">${esc([r.country ? countryDisplayName(r.country, lang) : null, r.place, replySender(r)].filter(Boolean).join(" · "))}</span>${pill}</div>` +
    (r.outreach
      ? messengerThread(r, thread, lang)
      : r.pageQuestion
        ? `<div class="con-rep__bub is-in"><span class="con-rep__lbl">${esc(T(lang, "Kérdés a terv lapjáról"))} · ${esc(T(lang, "válasz: {ch}", { ch: repChName(r.channel, lang) }))} · ${esc(whenShort(r.receivedAt.toISOString(), lang))}</span>${trText(r, "body", r.body, lang)}</div>`
        : `<div class="con-rep__bub is-out"><span class="con-rep__lbl">${esc(oursLabel(r, lang))}</span>${trText(r, "ours", r.oursText ?? "", lang, { cut: (x) => (x.length > OURS_MAX ? replyExcerpt(x, OURS_MAX) : x) })}</div>` +
        `<div class="con-rep__bub is-in"><span class="con-rep__lbl">${esc(repChName(r.channel, lang))} · ${esc(whenShort(r.receivedAt.toISOString(), lang))}${r.mailbox ? ` · ${esc(T(lang, "postafiók: {box}", { box: r.mailbox }))}` : ""}</span>${trText(r, "body", r.body, lang)}</div>`) +
    // „Törlés-kérés” (2026-12-28): the one written confirmation passes the block — its editor stays, with the rule above it.
    (r.erasure?.confirmOpen
      ? `<p class="con-rep__hint"><b>${esc(T(lang, "Írd meg a törlés megerősítését."))}</b> ${esc(T(lang, "Ez az egyetlen üzenet, ami még kimehet neki; utána semmi."))}</p>`
      : "") +
    (r.block && !r.erasure ? "" : replyAnswer(r, q, hidden, lang)) +
    (q.translateForm ? repBabelForm(r, hidden, lang) : "") +
    `<div class="con-rep__acts">${acts}<a class="con-btn" href="/lead/${esc(r.leadId)}">${esc(T(lang, "Lead lapja"))}${icf("fwd", 13)}</a></div>` +
    replyBlock(r, hidden, lang) +
    `</div>`
  );
}

/**
 * „Elutasító / nem érintett — ne keressük” (ADR-0421, coordinator decision 2026-11-03): a
 * reasoned block mark on the lead. NOT „has replied” — paying customers reply too. Once set,
 * the answer editor is gone and nothing can be sent to the lead from anywhere in the console.
 */
function replyBlock(r: ReplyView, hidden: string, lang: string): string {
  return replyBlockMark(r, hidden, lang) + replyErasure(r, hidden, lang);
}

/**
 * „Törlés-kérés” (brief torles-keres-gomb, Ferenc „Mehet” 2026-12-28): the lead asked us to delete its demo page and
 * photos and to confirm it in writing. One step (src/replies/erasure.ts) for the lead and its twins; the confirmation is
 * the operator's own answer afterwards. Same element pattern as the block mark; done → one line.
 */
function replyErasure(r: ReplyView, hidden: string, lang: string): string {
  if (r.erasure)
    return (
      `<div class="con-rep__block is-on">${icf("lock", 14)}<span><b>${esc(T(lang, "Törlés-kérés teljesítve"))}</b> · ` +
      `${esc(whenShort(r.erasure.at.toISOString(), lang))} · ${esc(r.erasure.by)}</span></div>`
    );
  return (
    `<details class="con-rep__block"><summary>${icf("lock", 13)}${esc(T(lang, "Törlés-kérés — töröljük a bemutató oldalát és a képeit"))}</summary>` +
    `<form method="post" action="/replies/${esc(r.id)}/erase" onsubmit="return confirm('${esc(jsStr(T(lang, "Biztosan törlöd? A bemutató oldalak és a képek véglegesen törlődnek, ez nem vonható vissza.")))}')">${hidden}` +
    `<p class="con-rep__meta">${esc(T(lang, "Egy lépésben: ennek a leadnek és az azonos szállás többi leadjének minden bemutató oldala megszűnik (a link nem nyílik meg), a fájlok és a képek törlődnek, és ezután semmilyen üzenet nem megy neki. Egyetlen kivétel: a törlés írásos megerősítése, amit utána te írsz meg és küldesz el."))}</p>` +
    `<button type="submit" class="con-btn con-rep__blockbtn">${esc(T(lang, "Törlöm és megjelölöm"))}</button></form></details>`
  );
}

function replyBlockMark(r: ReplyView, hidden: string, lang: string): string {
  if (r.block)
    return (
      `<div class="con-rep__block is-on">${icf("lock", 14)}<span><b>${esc(T(lang, "Elutasító / nem érintett — nem keressük"))}</b> · ` +
      `${esc(whenShort(r.block.at.toISOString(), lang))} · ${esc(r.block.by)}${r.block.reason ? ` · „${esc(r.block.reason)}”` : ""}</span>` +
      `<form method="post" action="/replies/${esc(r.id)}/unblock">${hidden}<button type="submit" class="ghost con-rep__undo">${esc(T(lang, "Jelölés levétele"))}</button></form></div>`
    );
  return (
    `<details class="con-rep__block"><summary>${icf("lock", 13)}${esc(T(lang, "Elutasító / nem érintett — ne keressük"))}</summary>` +
    `<form method="post" action="/replies/${esc(r.id)}/block">${hidden}` +
    `<p class="con-rep__meta">${esc(T(lang, "Ezután semmilyen üzenet nem megy neki: megkeresés, válasz és kézi levél vagy SMS sem. A megkeresésekről le is iratkoztatjuk."))}</p>` +
    `<label>${esc(T(lang, "Miért? (pl. „nem kéri”, „nem ő a tulajdonos”)"))}<input name="reason" maxlength="300" required></label>` +
    `<button type="submit" class="con-btn con-rep__blockbtn">${esc(T(lang, "Megjelölöm — ne keressük"))}</button></form></details>`
  );
}

/** README ⑨: „Javaslat kész” / „Javaslatra vár” on the open rows, „Válasz elküldve” on the sent ones. */
function replyListTag(r: ReplyView, lang: string, extra = ""): string {
  if (r.sends.some((x) => x.status === "sent") && (r.answeredAt || !r.suggestion))
    return `<span class="con-rep__tags"><span class="con-rep__tag is-sent">${icf("check", 11)}${esc(T(lang, "Válasz elküldve"))}</span>${extra}</span>`;
  if (r.answeredAt) return extra ? `<span class="con-rep__tags">${extra}</span>` : "";
  if (r.sends[0]?.status === "translating")
    return `<span class="con-rep__tags"><span class="con-rep__tag is-wait">${esc(T(lang, "Fordításra vár"))}</span>${extra}</span>`;
  return r.suggestion
    ? `<span class="con-rep__tags"><span class="con-rep__tag is-sug">${icf("pen", 11)}${esc(T(lang, "Javaslat kész"))}</span>${extra}</span>`
    : r.suggestionOverdue
    ? `<span class="con-rep__tags"><span class="con-rep__tag is-late">${esc(T(lang, "Javaslat elakadt"))}</span>${extra}</span>`
    : `<span class="con-rep__tags"><span class="con-rep__tag is-wait">${esc(T(lang, "Javaslatra vár"))}</span>${extra}</span>`;
}

/** The „Válaszok a megkeresésekre" block at the top of the home (README ①–⑧). */
export function repliesBlockHtml(b: RepliesBlock, q: RepliesQuery, lang: string, now: Date = new Date()): string {
  const all = b.replies;
  // Under „Megválaszolatlan" an answered reply stays visible while it is the one being
  // looked at — otherwise „Megválaszoltam" would make the conversation (and its
  // „Visszavonás") vanish under the operator's finger.
  const ch = q.channel ?? "all";
  const visible = (r: ReplyView) => (ch === "all" || r.channel === ch) && (q.filter === "all" || !r.answeredAt || r.id === q.reply);
  const sel = all.find((r) => r.id === q.reply && visible(r)) ?? all.find(visible) ?? null;
  const anyVisible = all.some(visible);
  const emptyText =
    T(lang, "Nincs megválaszolatlan válasz.") + (b.total > b.open ? ` ${T(lang, "A korábbiak a „Mind” szűrőn.")}` : "");
  const chip = (f: "open" | "all", label: string) =>
    `<a class="con-rep__chip" href="${esc(repliesHref({ filter: f, channel: ch }))}" data-rep-f="${f}"${q.filter === f ? ' aria-current="true"' : ""}>${esc(label)}</a>`;
  // ADR-0430: the channel filter — counts follow the open/all filter's base (every reply here).
  const chChip = (c: "all" | ReplyChannel, label: string) => {
    const n = c === "all" ? all.length : all.filter((r) => r.channel === c).length;
    return `<a class="con-rep__chip${n === 0 && c !== "all" ? " is-off" : ""}" href="${esc(repliesHref({ filter: q.filter, channel: c }))}" data-rep-c="${c}"${ch === c ? ' aria-current="true"' : ""}>${esc(label)} ${n}</a>`;
  };
  const chChips =
    chChip("all", T(lang, "Minden csatorna")) +
    chChip("email", T(lang, "E-mail")) +
    chChip("sms", "SMS") +
    chChip("viber", "Viber") +
    chChip("whatsapp", "WhatsApp");
  const items = all
    .map((r) => {
      // Plan orszag-szuro-forditas ⑧⑨: the excerpt from Bábel's translation once it is there.
      const tr = translationOf(r.translations?.body, r.body, r.lang ?? null, lang);
      const first = (r.pageQuestion ? `${T(lang, "Kérdés a terv lapjáról")}: ` : "") + replyExcerpt(tr ? tr.text : r.body, 160);
      const trTag = needsTranslation(r.body, r.lang ?? null, lang)
        ? `<span class="con-rep__trtag">${esc(tr ? T(lang, "fordítva: {from}", { from: repLangName(r.lang!, lang) }) : T(lang, "fordítás készül"))}</span>`
        : "";
      // 0168: an answer to a system mail (not an outreach) says so on the row.
      const platTag = r.context === "platform" ? `<span class="con-rep__trtag">${esc(T(lang, "rendszerlevélre"))}</span>` : "";
      return (
        `<a class="con-rep__it${r.answeredAt ? " is-done" : ""}" href="${esc(repliesHref({ filter: q.filter, reply: r.id, channel: ch }))}" data-rep-id="${esc(r.id)}" data-done="${r.answeredAt ? 1 : 0}" data-ch="${r.channel}"` +
        `${sel?.id === r.id ? ' aria-current="true"' : ""}${visible(r) ? "" : " hidden"}>` +
        `<span class="con-rep__d"></span><span class="con-rep__nm">${repIso(r, lang)}${esc(r.leadName)}</span>` +
        `<span class="con-rep__when"><span class="con-rep__ch">${ic(r.channel === "email" ? "mail" : "sms", 13)}${esc(repChName(r.channel, lang))}</span>${esc(whenShort(r.receivedAt.toISOString(), lang, now))}</span>` +
        `<span class="con-rep__ex">${esc(first)}</span>${replyListTag(r, lang, platTag + trTag)}</a>`
      );
    })
    .join("");
  const badge = b.open
    ? `<span class="con-rep__badge" data-rep-badge>${esc(T(lang, "{n} megválaszolatlan", { n: b.open }))}</span>`
    : `<span class="con-rep__badge is-zero" data-rep-badge>${esc(T(lang, "mind megválaszolva"))}</span>`;
  return (
    REPLIES_MSG_CSS +
    `<section class="con-rep" id="replies" data-replies data-filter="${q.filter}" data-ch="${ch}" data-rep-l="${esc(JSON.stringify(replyEditorLabels(lang)))}">` +
    `<div class="con-rep__h"><span class="con-rep__t">${ic("sms", 16)}${esc(T(lang, "Válaszok a megkeresésekre"))} ${badge}</span>` +
    `<span class="con-rep__chips">${chip("open", `${T(lang, "Megválaszolatlan")} ${b.open}`)}${chip("all", `${T(lang, "Mind")} ${b.total}`)}</span>` +
    `<span class="con-rep__chips" data-rep-chs>${chChips}</span>` +
    repliesFreshness(b, lang, now) +
    `</div>` +
    `<div class="con-rep__b" data-open="${q.reply && sel ? "true" : "false"}">` +
    `<div class="con-rep__list">${items}<div class="con-rep__empty" data-rep-empty${anyVisible ? " hidden" : ""}>${esc(emptyText)}</div></div>` +
    `<div class="con-rep__det">${all
      .map((r) =>
        replyPanel(
          r,
          q,
          sel?.id === r.id,
          lang,
          r.outreach ? all.filter((x) => x.leadId === r.leadId && x.channel === r.channel) : [r],
        ),
      )
      .join("")}` +
    `<div class="con-rep__empty" data-rep-none${sel ? " hidden" : ""}>${esc(T(lang, "Nincs megválaszolatlan válasz."))}</div></div>` +
    `</div>${replyToast(sel, q.notice, lang)}</section>` +
    REPLIES_JS +
    REPLY_EDITOR_JS
  );
}

/** ADR-0430: the messenger bits of the replies block (image bubble, receipt, dimmed empty channel chip). */
const REPLIES_MSG_CSS =
  `<style>.con-rep__chip.is-off{opacity:.45}.con-rep__bub--msg .con-rep__img{display:block;width:100%;max-width:420px;border-radius:8px;margin:6px 0 8px;border:1px solid var(--citui-line)}` +
  `.con-rep__rcpt{display:block;text-align:right;font-size:11.5px;font-weight:700;color:var(--citui-muted);margin-top:4px}.con-rep__rcpt.is-read{color:var(--citui-link-ink)}</style>`;

// ── ADR-0430: the dashboard's „Messenger-út” block (plan messenger-felulet ④, A + no cap) ──

const pct = (n: number, d: number): string => (d > 0 ? `${Math.round((n / d) * 100)}%` : "—");

export function messengerBlockHtml(st: MessengerStats, lang: string): string {
  const c = st.config;
  const today = st.today.viber + st.today.whatsapp;
  const w = st.week;
  const total = w.viber.sent + w.whatsapp.sent + w.mms.sent;
  const readAll = w.viber.read + w.whatsapp.read;
  const sentMsg = w.viber.sent + w.whatsapp.sent;
  const repAll = w.viber.replied + w.whatsapp.replied;
  const share = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const brake = c.brake
    ? `<div class="con-msg__st is-bad"><span class="con-msg__dot"></span><b>${esc(T(lang, "Leállt"))}</b></div>` +
      `<p class="con-msg__mut">${esc(c.brake.reason)}${c.brake.at ? ` · ${esc(whenShort(c.brake.at, lang))}` : ""}. ${esc(T(lang, "Minden megkeresés MMS + SMS-ben megy, amíg fel nem oldod."))}</p>` +
      `<form method="post" action="/messenger/fek"><button type="submit" class="con-btn">${esc(T(lang, "Fék feloldása"))}</button></form>`
    : `<div class="con-msg__st is-ok"><span class="con-msg__dot"></span><b>${esc(T(lang, "Aktív"))}</b></div>` +
      `<p class="con-msg__mut">${esc(T(lang, "Olvasás 7 nap: {r} · válasz {a}. A fék magától leáll, ha a fiók korlátozást kap, vagy az olvasási / válasz-arány a felére esik.", { r: pct(readAll, sentMsg), a: pct(repAll, sentMsg) }))}</p>`;
  const sw =
    `<form method="post" action="/messenger/kapcsolo" class="con-msg__sw"><input type="hidden" name="on" value="${c.enabled ? "0" : "1"}">` +
    `<button type="submit" class="ghost con-msg__tg${c.enabled ? " is-on" : ""}" role="switch" aria-checked="${c.enabled ? "true" : "false"}" aria-label="${esc(T(lang, "Messenger-út"))}"><span></span></button>` +
    `<span><b>${esc(T(lang, "Messenger-út"))}</b> ${esc(c.enabled ? T(lang, "bekapcsolva") : T(lang, "kikapcsolva — minden MMS + SMS-ben megy"))}</span></form>`;
  const tile = (key: "viber" | "whatsapp" | "mms", name: string, readLabel: string) => {
    const x = w[key];
    return (
      `<div class="con-msg__ch con-msg__ch--${key}"><div class="con-msg__chh"><span class="con-msg__sq"></span><b>${esc(name)}</b> <span class="con-msg__mut">${esc(T(lang, "{n} db · 7 nap", { n: x.sent }))}</span></div>` +
      `<div class="con-msg__rates"><div><b>${esc(pct(x.delivered, x.sent))}</b><span>${esc(T(lang, "kézbesítve"))}</span></div>` +
      `<div><b>${esc(key === "mms" ? "n/a" : pct(x.read, x.sent))}</b><span>${esc(readLabel)}</span></div>` +
      `<div><b>${esc(pct(x.replied, x.sent))}</b><span>${esc(T(lang, "válasz"))}</span></div></div></div>`
    );
  };
  return (
    MESSENGER_BLOCK_CSS +
    `<section class="con-msg" id="messenger"><div class="con-msg__h"><h2>${esc(T(lang, "Messenger-út"))}</h2>` +
    `<p class="con-msg__mut">${esc(T(lang, "Viber → WhatsApp → MMS + SMS, az S10-ről. Csak hétköznap 9–16 küld."))}</p></div>` +
    `<div class="con-msg__top">` +
    `<div class="con-msg__t"><div class="con-msg__lbl">${esc(T(lang, "Ma kiküldve messengeren"))}</div><div class="con-msg__big">${today} <small>${esc(T(lang, "megkeresés"))}</small></div>` +
    `<div class="con-msg__leg"><span class="con-msg__sq is-viber"></span>Viber <b>${st.today.viber}</b> <span class="con-msg__sq is-wa"></span>WhatsApp <b>${st.today.whatsapp}</b></div>` +
    `<p class="con-msg__mut con-msg__nolim">${esc(T(lang, "Korlátlan: ami jóvá van hagyva, kimegy (hétköznap 9–16)."))}</p></div>` +
    `<div class="con-msg__t"><div class="con-msg__lbl">${esc(T(lang, "Fék"))}</div>${brake}<div class="con-msg__sep"></div>${sw}</div>` +
    `<div class="con-msg__t"><div class="con-msg__lbl">${esc(T(lang, "Csatorna-megoszlás · elmúlt 7 nap"))}</div><div class="con-msg__big">${total} <small>${esc(T(lang, "megkeresés"))}</small></div>` +
    `<div class="con-msg__bar">${total ? `<span class="is-viber" style="flex:${w.viber.sent}"></span><span class="is-wa" style="flex:${w.whatsapp.sent}"></span><span class="is-mms" style="flex:${w.mms.sent}"></span>` : ""}</div>` +
    `<div class="con-msg__leg"><span class="con-msg__sq is-viber"></span>Viber <b>${w.viber.sent}</b> ${share(w.viber.sent)}% <span class="con-msg__sq is-wa"></span>WhatsApp <b>${w.whatsapp.sent}</b> ${share(w.whatsapp.sent)}% <span class="con-msg__sq is-mms"></span>MMS + SMS <b>${w.mms.sent}</b> ${share(w.mms.sent)}%</div></div>` +
    `</div><div class="con-msg__chs">` +
    tile("viber", "Viber", T(lang, "megtekintve")) +
    tile("whatsapp", "WhatsApp", T(lang, "olvasott")) +
    tile("mms", T(lang, "MMS + kísérő SMS"), T(lang, "olvasás")) +
    `</div></section>`
  );
}

const MESSENGER_BLOCK_CSS =
  `<style>.con-msg{margin:18px 0 22px}.con-msg__h h2{margin:0 0 2px;font-size:1.2rem}.con-msg__mut{color:var(--citui-muted);font-size:13px;line-height:1.5;margin:4px 0}` +
  `.con-msg__top,.con-msg__chs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:12px}` +
  `.con-msg__t,.con-msg__ch{background:var(--citui-panel);border:1px solid var(--citui-line);border-radius:var(--citui-radius-sm);padding:14px}` +
  `.con-msg__lbl{font-size:13px;font-weight:600;color:var(--citui-muted);margin-bottom:6px}.con-msg__big{font-size:28px;font-weight:800;line-height:1.1}.con-msg__big small{font-size:14px;font-weight:500;color:var(--citui-muted)}` +
  `.con-msg__leg{font-size:13px;margin-top:8px;display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center}.con-msg__sq{display:inline-block;width:10px;height:10px;border-radius:2px;background:var(--citui-muted);margin-right:4px}` +
  `.con-msg__sq.is-viber,.con-msg__bar .is-viber,.con-msg__ch--viber .con-msg__sq{background:var(--citui-glow-blue)}.con-msg__sq.is-wa,.con-msg__bar .is-wa,.con-msg__ch--whatsapp .con-msg__sq{background:var(--citui-cyan-400)}.con-msg__sq.is-mms,.con-msg__bar .is-mms,.con-msg__ch--mms .con-msg__sq{background:var(--citui-warn)}` +
  `.con-msg__ch--viber{border-top:3px solid var(--citui-glow-blue)}.con-msg__ch--whatsapp{border-top:3px solid var(--citui-cyan-400)}.con-msg__ch--mms{border-top:3px solid var(--citui-warn)}` +
  `.con-msg__bar{display:flex;gap:2px;height:20px;border-radius:4px;overflow:hidden;margin-top:10px;background:var(--citui-surface-2)}` +
  `.con-msg__nolim{border-top:1px solid var(--citui-line);padding-top:8px;margin-top:10px}.con-msg__sep{border-top:1px solid var(--citui-line);margin:10px 0}` +
  `.con-msg__st{display:flex;align-items:center;gap:8px}.con-msg__dot{width:12px;height:12px;border-radius:50%;background:var(--citui-ok)}.con-msg__st.is-bad .con-msg__dot{background:var(--citui-bad)}.con-msg__st.is-bad b{color:var(--citui-bad-ink)}` +
  `.con-msg__sw{display:flex;align-items:center;gap:10px;margin:0;font-size:14px}` +
  `.con .con-msg__sw button.con-msg__tg.ghost{width:44px;height:24px;min-height:0;border-radius:12px;border:0;background:var(--citui-line-strong);position:relative;padding:0;flex:none}` +
  `.con .con-msg__sw button.con-msg__tg.ghost.is-on{background:var(--citui-ok)}` +
  `.con-msg__tg span{position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;background:var(--citui-panel);box-shadow:0 1px 2px color-mix(in srgb,var(--citui-ink) 30%,transparent);transition:left .15s}.con-msg__tg.is-on span{left:23px}` +
  `.con-msg__chh{font-size:14px;margin-bottom:8px}.con-msg__rates{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}.con-msg__rates div{background:var(--citui-surface-2);border-radius:6px;padding:8px}` +
  `.con-msg__rates b{display:block;font-size:20px}.con-msg__rates span{font-size:12px;color:var(--citui-muted)}` +
  `@media (max-width:900px){.con-msg__top,.con-msg__chs{grid-template-columns:1fr}}</style>`;

// ── ADR-0430: the lead page's messenger card (plan messenger-meres A, ①–④) ──

type MsgState = "queued" | "sent" | "read" | "mms" | "failed";

function msgState(m: MessengerOutreachView): MsgState {
  if (m.status === "failed" || m.status === "unknown") return "failed";
  if (m.status !== "sent") return "queued";
  if (m.channel === "mms" || m.channel === null) return "mms";
  return m.readAt || m.receipt === "read" ? "read" : "sent";
}

/**
 * The messenger half of the „Mobil-megkeresés” card: which channel carried it and why, the 4-step
 * rule with the chosen step ticked, the outgoing image + caption, and the measurement ladder
 * Sorban → Elküldve → Kézbesítve → Megtekintve/Olvasott → Válasz (vertical on a phone).
 */
export function messengerCardHtml(m: MessengerOutreachView, prospectId: string, smsText: string, lang: string): string {
  const st = msgState(m);
  const name = m.channel === "viber" ? "Viber" : m.channel === "whatsapp" ? "WhatsApp" : m.channel === "mms" ? T(lang, "MMS + SMS") : "—";
  const yesNo = (v: string) => (v === "yes" ? T(lang, "van") : v === "no" ? T(lang, "nincs") : T(lang, "nem tudni"));
  const when = (d: Date | null) => (d ? whenShort(d.toISOString(), lang) : "");
  const p = m.presence;
  // Which step carried it (s10_send.py pick_channel): fresh Viber → WhatsApp → old Viber → MMS.
  const freshViber = m.channel === "viber" && !!m.peerSeenBefore && !/régen/i.test(m.peerSeenBefore);
  const chosen = m.channel === "viber" ? (freshViber ? 1 : 3) : m.channel === "whatsapp" ? 2 : m.channel === "mms" ? 4 : 0;
  const why =
    m.channel === "viber"
      ? T(lang, "Viber — utoljára aktív {t}", { t: m.peerSeenBefore ?? "—" })
      : m.channel === "whatsapp"
        ? p?.viber === "yes"
          ? T(lang, "WhatsApp-fiók van; a Viberen régen volt aktív")
          : T(lang, "WhatsApp-fiók van, Viber nincs")
        : m.channel === "mms"
          ? T(lang, "egyik messengert sem találta, vagy a messenger-út ki volt kapcsolva — MMS + SMS ment, együtt")
          : st === "failed"
            ? T(lang, "nem ment ki: {why}", { why: m.lastError ?? "—" })
            : T(lang, "kiküldéskor a telefon nézi meg: Viber → WhatsApp → MMS + SMS");
  const stepNote = (n: number): string => {
    if (chosen === n) return T(lang, "ezt választottuk");
    if (chosen === 0) return "";
    if (n < chosen) {
      if (n === 1 && chosen !== 3) return p?.viber === "no" ? T(lang, "nincs Viber-fiók") : T(lang, "nem volt friss Viber-aktivitás");
      if (n === 2) return T(lang, "nincs WhatsApp-fiók");
      if (n === 3) return T(lang, "nincs Viber-fiók");
      return T(lang, "nem volt friss Viber-aktivitás");
    }
    return T(lang, "nem kellett");
  };
  const steps = [
    T(lang, "Viber, ha van fiók és ≤ 30 napja aktív"),
    T(lang, "WhatsApp, ha van fiók"),
    T(lang, "Viber akkor is, ha régi az aktivitás"),
    T(lang, "MMS + kísérő SMS (a régi pár)"),
  ]
    .map(
      (label, i) =>
        `<li class="${chosen === i + 1 ? "is-on" : ""}"><span class="con-mc__n">${chosen === i + 1 ? icf("check", 12) : i + 1}</span><span>${esc(label)}</span><small>${esc(stepNote(i + 1))}</small></li>`,
    )
    .join("");
  const pill =
    st === "read"
      ? T(lang, "elolvasva")
      : st === "sent"
        ? T(lang, "kiment ezen: {ch}", { ch: name })
        : st === "mms"
          ? T(lang, "MMS + SMS ment")
          : st === "failed"
            ? T(lang, "hiba")
            : T(lang, "sorban áll");
  const seen = m.peerSeenBefore
    ? T(lang, "Viber-aktivitás a küldés előtt: {t}", { t: m.peerSeenBefore })
    : p
      ? T(lang, "Ellenőrizve {t}: WhatsApp {w}, Viber {v}", { t: when(p.checkedAt), w: yesNo(p.whatsapp), v: yesNo(p.viber) })
      : "";
  const text = m.channel === "mms" || (!m.text && st !== "queued") ? smsText : (m.text ?? smsText);
  const ladder: { label: string; at: Date | null; done: boolean; note: string }[] = [
    { label: T(lang, "Sorban"), at: m.createdAt, done: true, note: "" },
    { label: T(lang, "Elküldve"), at: m.sentAt, done: !!m.sentAt, note: m.sentAt ? `S10 · ${name}` : "" },
    {
      label: T(lang, "Kézbesítve"),
      at: m.deliveredAt,
      done: !!m.deliveredAt || m.channel === "mms",
      note: m.channel === "mms" ? T(lang, "az MMSC befogadta") : m.deliveredAt ? T(lang, "két pipa") : "",
    },
    {
      label: m.channel === "viber" ? T(lang, "Megtekintve") : T(lang, "Olvasott"),
      at: m.readAt,
      done: !!m.readAt,
      note:
        m.channel === "mms"
          ? T(lang, "MMS-nél nem mérhető")
          : m.readAt
            ? T(lang, "kék pipa")
            : !m.sentAt
              ? ""
              : m.checkedAt
              ? T(lang, "még nem · óránként nézzük, utoljára {t}", { t: when(m.checkedAt) })
              : T(lang, "még nem"),
    },
    { label: T(lang, "Válasz"), at: m.reply?.at ?? null, done: !!m.reply, note: m.reply ? repChName(m.reply.channel as ReplyChannel, lang) : "" },
  ];
  const lad = ladder
    .map(
      (x) =>
        `<li class="${x.done ? "is-done" : ""}"><span class="con-mc__bar"></span><b>${x.done ? icf("check", 12) : ""}${esc(x.label)}</b>` +
        `<span>${esc(x.at ? when(x.at) : x.done ? "" : "—")}</span><small>${esc(x.note)}</small></li>`,
    )
    .join("");
  const reply = m.reply
    ? `<div class="con-mc__rep"><span class="con-msg__mut">${esc(T(lang, "Válasz"))} · ${esc(repChName(m.reply.channel as ReplyChannel, lang))} · ${esc(when(m.reply.at))}</span>` +
      `<p>„${esc(replyExcerpt(m.reply.body, 400))}”</p><a class="con-btn con-btn--sm" href="/?reply=${esc(m.reply.id)}&replies=all#replies">${esc(T(lang, "Ugrás a Válaszok blokkra"))}${icf("fwd", 12)}</a></div>`
    : "";
  const fail =
    st === "failed"
      ? `<div class="con-mc__fail">${icf("alert", 14)}<span>${esc(T(lang, "Nem ment ki: {why}", { why: m.lastError ?? "—" }))}</span>` +
        `<form method="post" action="/prospect/${esc(prospectId)}/send-pair"><button type="submit" class="con-btn">${esc(T(lang, "Újra a sorba"))}</button></form></div>`
      : "";
  const fb = m.fallback
    ? `<p class="con-msg__mut">${esc(m.fallback.sentAt ? T(lang, "Tartalék MMS + SMS kiment: {t}", { t: when(m.fallback.sentAt) }) : T(lang, "Tartalék MMS + SMS a sorban"))}</p>`
    : "";
  return (
    MESSENGER_CARD_CSS +
    `<div class="con-mc"><div class="con-mc__grid">` +
    `<div class="con-mc__card"><div class="con-mc__hd"><b>${esc(T(lang, "Mobil-megkeresés"))}</b><span class="con-mc__pill is-${st}">${esc(pill)}</span></div>` +
    `<div class="con-mc__ch"><span class="con-mc__ic is-${m.channel ?? "none"}">${ic(m.channel === "mms" ? "photos" : "sms", 18)}</span><div><span class="con-msg__mut">${esc(st === "queued" ? T(lang, "Várható csatorna") : st === "failed" ? T(lang, "Nem ment ki") : T(lang, "Kiment ezen"))}</span><b>${esc(st === "queued" ? T(lang, "a telefon dönt kiküldéskor") : st === "failed" ? T(lang, "hiba a küldésnél") : name)}</b><span>${esc(why)}</span></div></div>` +
    `<ol class="con-mc__steps">${steps}</ol>` +
    (seen ? `<p class="con-msg__mut">${esc(seen)}</p>` : "") +
    fb +
    `</div>` +
    `<div class="con-mc__card"><div class="con-mc__hd"><b>${esc(T(lang, "Kimenő üzenet"))}</b><span class="con-mc__tag">${esc(st === "queued" ? T(lang, "így megy ki") : T(lang, "így ment ki"))}</span></div>` +
    (m.status === "sent" || m.status === "queued" || m.status === "sending"
      ? `<img class="con-mc__img" src="/messenger/kep/${esc(m.outboxId)}" alt="${esc(T(lang, "a kimenő kép"))}" loading="lazy">`
      : "") +
    `<div class="con-mc__txt">${esc(text)}</div>` +
    `<p class="con-msg__mut">${esc(m.channel === "viber" || m.channel === "whatsapp" ? T(lang, "Messengeren egy kép + egy szöveg; kísérő SMS és tulaj-másolat nem megy.") : T(lang, "MMS-ben a kép, utána a kísérő SMS a linkkel — mindig együtt."))}</p></div>` +
    `</div>` +
    `<div class="con-mc__card con-mc__meas"><div class="con-mc__hd"><b>${esc(T(lang, "Mérés"))}</b><span class="con-msg__mut">${esc(T(lang, "Elküldve → Kézbesítve → Olvasott, időpontokkal"))}</span></div>` +
    `<ol class="con-mc__lad">${lad}</ol>${reply}${fail}</div></div>`
  );
}

const MESSENGER_CARD_CSS =
  `<style>.con-mc{margin:14px 0}.con-mc__grid{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:12px}` +
  `.con-mc__card{background:var(--citui-panel);border:1px solid var(--citui-line);border-radius:10px;padding:14px;min-width:0}.con-mc__meas{margin-top:12px}` +
  `.con-mc__hd{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px}.con-mc__pill{font-size:12px;font-weight:700;border-radius:var(--citui-radius-pill);padding:2px 9px;background:var(--citui-surface-2)}` +
  `.con-mc__pill.is-read,.con-mc__pill.is-sent{background:var(--citui-ok-soft);color:var(--citui-ok-ink)}.con-mc__pill.is-failed{background:color-mix(in srgb,var(--citui-bad) 12%,transparent);color:var(--citui-bad-ink)}.con-mc__pill.is-mms{background:color-mix(in srgb,var(--citui-warn) 16%,transparent)}` +
  `.con-mc__tag{font-size:12px;border:1px solid var(--citui-line-strong);border-radius:var(--citui-radius-pill);padding:1px 8px}` +
  `.con-mc__ch{display:flex;gap:12px;align-items:center;background:var(--citui-surface-2);border:1px solid var(--citui-line);border-radius:8px;padding:12px}.con-mc__ch div{display:flex;flex-direction:column;gap:2px}.con-mc__ch b{font-size:16px}.con-mc__ch span:last-child{font-size:13px}` +
  `.con-mc__ic{width:36px;height:36px;border-radius:8px;display:flex;align-items:center;justify-content:center;color:var(--citui-white);background:var(--citui-muted);flex:none}.con-mc__ic.is-viber{background:var(--citui-glow-blue)}.con-mc__ic.is-whatsapp{background:var(--citui-cyan-400)}.con-mc__ic.is-mms{background:var(--citui-warn)}` +
  `.con-mc__steps{list-style:none;margin:10px 0 6px;padding:0}.con-mc__steps li{display:grid;grid-template-columns:26px 1fr auto;gap:8px;align-items:center;padding:7px 0;border-top:1px solid var(--citui-line);font-size:13.5px;color:var(--citui-muted)}` +
  `.con-mc__steps li.is-on{color:var(--citui-ink);font-weight:600}.con-mc__steps small{font-size:12px;font-weight:400;color:var(--citui-muted)}` +
  `.con-mc__n{width:20px;height:20px;border-radius:50%;border:1px solid var(--citui-line-strong);display:flex;align-items:center;justify-content:center;font-size:11px}.con-mc__steps li.is-on .con-mc__n{background:var(--citui-navy-900);color:var(--citui-white);border-color:var(--citui-navy-900)}` +
  `.con-mc__img{display:block;max-width:260px;width:100%;border-radius:8px;border:1px solid var(--citui-line);margin-bottom:8px}` +
  `.con-mc__txt{border:1px solid var(--citui-line);border-radius:8px;padding:10px;font-size:13.5px;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--citui-surface-2)}` +
  `.con-mc__lad{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px}` +
  `.con-mc__lad li{display:flex;flex-direction:column;gap:3px;font-size:13px;color:var(--citui-muted)}.con-mc__lad li b{color:var(--citui-ink);display:flex;gap:4px;align-items:center}` +
  `.con-mc__bar{height:4px;border-radius:2px;background:var(--citui-line);margin-bottom:6px}.con-mc__lad li.is-done .con-mc__bar{background:var(--citui-ok)}.con-mc__lad li.is-done b{color:var(--citui-ok-ink)}.con-mc__lad small{font-size:12px}` +
  `.con-mc__rep{margin-top:12px;border-left:3px solid var(--citui-ok);background:var(--citui-ok-soft);border-radius:8px;padding:10px 12px}.con-mc__rep p{margin:4px 0 8px}` +
  `.con-mc__fail{margin-top:12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;background:color-mix(in srgb,var(--citui-bad) 10%,transparent);color:var(--citui-bad-ink);border-radius:8px;padding:10px}.con-mc__fail form{margin:0 0 0 auto}` +
  `@media (max-width:760px){.con-mc__grid{grid-template-columns:1fr}.con-mc__lad{grid-template-columns:1fr}.con-mc__lad li{display:grid;grid-template-columns:4px 1fr auto;gap:2px 10px}.con-mc__bar{grid-row:1/span 2;height:auto;width:4px;margin:0}.con-mc__lad small{grid-column:2/4}}</style>`;

/** The editor script's words — from the server, so the i18n catalog owns them (§B.18). */
function replyEditorLabels(lang: string): Record<string, string> {
  return {
    count: T(lang, "{n} karakter · {p} SMS-rész"),
    one: T(lang, "(max. 70 karakter)"),
    many: T(lang, "(67 karakter/rész)"),
    uni: T(lang, "Ékezetes szöveg: mindig unicode SMS"),
    over: T(lang, "{max} résznél hosszabb — rövidíts", { max: SMS_MAX_PARTS }),
    mail: T(lang, "A beérkezett levél szálában megy (Re:)."),
  };
}

/**
 * The in-place editor (README ④⑤⑥): „Szerkesztem” / „Megírom magam” open it, „Mégse”
 * closes it; the live SMS counter disables „Elküldöm” past 5 parts or on empty text; the
 * draft survives a reload (sessionStorage); while the operator writes without a suggestion
 * it asks the server every 30 s, and a landed one is OFFERED („Betöltöm a javaslatot”),
 * never written over the operator's text. The server re-checks everything (answerTextError).
 */
const REPLY_EDITOR_JS =
  `<script>(function(){var R=document.querySelector('[data-replies]');if(!R)return;var L={};try{L=JSON.parse(R.getAttribute('data-rep-l')||'{}')}catch(x){}` +
  `var MAX=${SMS_MAX_PARTS};function parts(t){var n=Array.from(t).length;return n===0?0:n<=70?1:Math.ceil(n/67)}` +
  `function key(f){return 'rep-draft:'+f.getAttribute('data-rep-ed')}` +
  `function store(f,v){try{if(v===null)sessionStorage.removeItem(key(f));else sessionStorage.setItem(key(f),v)}catch(x){}}` +
  `function load(f){try{return sessionStorage.getItem(key(f))}catch(x){return null}}` +
  `function esc(t){return String(t).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}` +
  `function upd(f){var t=f.querySelector('textarea[name=text]').value,c=f.querySelector('[data-rep-cnt]'),ok=t.trim().length>0;` +
  `if(f.getAttribute('data-ch')==='sms'){var n=Array.from(t).length,p=parts(t),over=p>MAX;if(over)ok=false;` +
  `c.innerHTML='<span>'+esc(L.count||'').replace('{n}','<b>'+n+'</b>').replace('{p}','<b'+(over?' class="is-over"':'')+'>'+p+'</b>')+' '+esc(p>1?L.many:L.one)+'</span><span'+(over?' class="is-over"':'')+'>'+esc(over?L.over:L.uni)+'</span>'}` +
  `else c.innerHTML='<span>'+esc(L.mail||'')+'</span>';f.querySelector('[data-rep-send]').disabled=!ok;` +
  `var e=f.querySelector('[data-rep-edited]'),s=f.getAttribute('data-sug');if(e)e.hidden=!s||t===s;` +
  // 0167: another-language conversation — a changed text goes to Bábel first; the button and the hint say so.
  `if(f.getAttribute('data-tr')){var chg=!s||t.trim()!==s.trim(),h1=f.querySelector('[data-rep-trch]'),h2=f.querySelector('[data-rep-trsame]'),sl=f.querySelector('[data-rep-sendl]');` +
  `if(h1)h1.hidden=!chg;if(h2)h2.hidden=chg;if(sl)sl.textContent=sl.getAttribute(chg?'data-l-tr':'data-l-send')}}` +
  `function poll(f){if(f._poll||f.getAttribute('data-sug'))return;var id=f.getAttribute('data-rep-ed');f._poll=setInterval(function(){if(f.hidden){clearInterval(f._poll);f._poll=null;return}` +
  `fetch('/replies/'+id+'/suggestion',{credentials:'same-origin'}).then(function(r){return r.json()}).then(function(j){if(!j||!j.text)return;clearInterval(f._poll);f._poll=null;` +
  `f.setAttribute('data-sug',j.text);f.setAttribute('data-sugsub',j.subject||'');f.querySelector('[data-rep-arr]').hidden=false}).catch(function(){})},30000)}` +
  `function open(id,own){var f=R.querySelector('[data-rep-ed="'+id+'"]'),v=R.querySelector('[data-rep-view="'+id+'"]');if(!f)return null;` +
  `var ta=f.querySelector('textarea[name=text]');if(own)ta.value='';f.hidden=false;if(v)v.hidden=true;upd(f);if(own||!f.getAttribute('data-sug'))poll(f);return f}` +
  `R.addEventListener('click',function(e){var t=e.target.closest('[data-rep-edit],[data-rep-own],[data-rep-cancel],[data-rep-load]');if(!t)return;` +
  `if(t.hasAttribute('data-rep-edit')||t.hasAttribute('data-rep-own')){var f=open(t.getAttribute('data-rep-edit')||t.getAttribute('data-rep-own'),t.hasAttribute('data-rep-own'));if(f)f.querySelector('textarea[name=text]').focus();return}` +
  `var f=t.closest('[data-rep-ed]');if(!f)return;var ta=f.querySelector('textarea[name=text]');` +
  `if(t.hasAttribute('data-rep-cancel')){ta.value=ta.defaultValue;var sj=f.querySelector('input[name=subject]');if(sj)sj.value=sj.defaultValue;store(f,null);f.hidden=true;f.querySelector('[data-rep-arr]').hidden=true;` +
  `var v=R.querySelector('[data-rep-view="'+f.getAttribute('data-rep-ed')+'"]');if(v)v.hidden=false;return}` +
  `ta.value=f.getAttribute('data-sug')||'';var sj2=f.querySelector('input[name=subject]');if(sj2&&f.getAttribute('data-sugsub'))sj2.value=f.getAttribute('data-sugsub');f.querySelector('[data-rep-arr]').hidden=true;store(f,ta.value);upd(f)});` +
  `R.addEventListener('input',function(e){var f=e.target.closest&&e.target.closest('[data-rep-ed]');if(!f||e.target.name!=='text')return;store(f,e.target.value);upd(f)});` +
  `R.addEventListener('submit',function(e){var f=e.target.closest('[data-rep-ed]');if(f)store(f,null)});` +
  `[].slice.call(R.querySelectorAll('[data-rep-ed]')).forEach(function(f){var d=load(f);if(d!==null&&d!==f.querySelector('textarea[name=text]').defaultValue){var g=open(f.getAttribute('data-rep-ed'),false);if(g)g.querySelector('textarea[name=text]').value=d;upd(f)}});` +
  `var T=R.querySelector('[data-rep-toast]');if(T)setTimeout(function(){T.hidden=true},5000);` +
  // A „Sorban” send settles server-side after the page was rendered: ask every 15 s, reload once it did.
  `var P=[].slice.call(R.querySelectorAll('[data-rep-pending]')).map(function(e){return e.getAttribute('data-rep-pending')});` +
  `if(P.length){var pt=setInterval(function(){P.forEach(function(id){fetch('/replies/'+id+'/pending',{credentials:'same-origin'}).then(function(r){return r.json()})` +
  `.then(function(j){if(j&&j.pending===false){clearInterval(pt);location.reload()}}).catch(function(){})})},15000)}})();</script>`;

/** Speeds the block up in place (filter, select, back); every action also works as a plain link. */
const REPLIES_JS =
  `<script>(function(){var R=document.querySelector('[data-replies]');if(!R)return;var B=R.querySelector('.con-rep__b');` +
  `var its=function(){return [].slice.call(R.querySelectorAll('[data-rep-id]'))};` +
  `function sel(id,open){var any=false;its().forEach(function(a){var on=a.getAttribute('data-rep-id')===id;if(on)any=true;if(on)a.setAttribute('aria-current','true');else a.removeAttribute('aria-current')});` +
  `[].slice.call(R.querySelectorAll('[data-rep-p]')).forEach(function(p){p.hidden=p.getAttribute('data-rep-p')!==id});` +
  `R.querySelector('[data-rep-none]').hidden=any;B.setAttribute('data-open',open&&any?'true':'false')}` +
  `function filt(f,ch){if(f)R.setAttribute('data-filter',f);else f=R.getAttribute('data-filter');if(ch)R.setAttribute('data-ch',ch);else ch=R.getAttribute('data-ch')||'all';` +
  `[].slice.call(R.querySelectorAll('[data-rep-f]')).forEach(function(c){if(c.getAttribute('data-rep-f')===f)c.setAttribute('aria-current','true');else c.removeAttribute('aria-current')});` +
  `[].slice.call(R.querySelectorAll('[data-rep-c]')).forEach(function(c){if(c.getAttribute('data-rep-c')===ch)c.setAttribute('aria-current','true');else c.removeAttribute('aria-current')});` +
  `[].slice.call(R.querySelectorAll('[data-rep-fin]')).forEach(function(i){i.value=f});var first=null,cur=null;` +
  `its().forEach(function(a){a.hidden=(f==='open'&&a.getAttribute('data-done')==='1')||(ch!=='all'&&a.getAttribute('data-ch')!==ch);if(!a.hidden&&!first)first=a;if(!a.hidden&&a.getAttribute('aria-current'))cur=a});` +
  `R.querySelector('[data-rep-empty]').hidden=!!first;var c=cur||first;sel(c?c.getAttribute('data-rep-id'):'',false)}` +
  `R.addEventListener('click',function(e){var t=e.target.closest('[data-rep-f],[data-rep-c],[data-rep-id],[data-rep-back]');if(!t||e.metaKey||e.ctrlKey)return;e.preventDefault();` +
  `if(t.hasAttribute('data-rep-f'))filt(t.getAttribute('data-rep-f'),null);else if(t.hasAttribute('data-rep-c'))filt(null,t.getAttribute('data-rep-c'));else if(t.hasAttribute('data-rep-id'))sel(t.getAttribute('data-rep-id'),true);else B.setAttribute('data-open','false');` +
  `try{history.replaceState(null,'',t.getAttribute('href'))}catch(x){}})})();</script>`;

/** The console home — Irányítópult: greeting, one widget per module, what needs attention. */
export function dashboardPage(d: HubData): string {
  const lang = consoleLang();
  const widgets = navGroups(navTree(lang))
    .map((g) => hubWidget(g.id, d, lang))
    .filter(Boolean)
    .join("");
  const body =
    `<div class="con-ph"><h1>${esc(T(lang, "Irányítópult"))} ${helpLink("console.dashboard")}</h1>` +
    `<p>${esc(T(lang, "Szia, {name}! Ami ma figyelmet kér, itt sorban áll — a részletek a modulokban.", { name: d.operatorName }))}</p></div>` +
    repliesBlockHtml(d.replies, d.repliesQuery, lang) +
    (d.messenger ? messengerBlockHtml(d.messenger, lang) : "") +
    (d.openChannels ? openChannelsCard(d.openChannels, ic("mail", 16), lang) : "") +
    (d.stockDays
      ? `<div class="ls-period" id="period">${stockChips(d.stockDays, (k) => `/?days=${k}#period`, lang)}<span>${esc(T(lang, "Az időszak a Lead-állomány és a Megkeresések kártyára hat."))}</span></div>`
      : "") +
    `<div class="con-wgrid">${widgets}</div>` +
    attentionHtml(attentionRows(d, lang), lang);
  return layout(T(lang, "Irányítópult"), body, { active: "/" });
}

/**
 * A module's OWN dashboard (`/hub/<id>`): its widget, its attention rows and its
 * function list — the page the sidebar's module row opens. Unknown id → null (404).
 */
export function modulePage(groupId: string, d: HubData): string | null {
  const lang = consoleLang();
  const g = findGroup(groupId, navTree(lang));
  if (!g) return null;
  const counts = navCountsOf(consoleNav(), lang);
  const list = g.children
    .map((n) =>
      n.kind === "leaf"
        ? `<a href="${esc(n.href)}">${ic(g.icon, 16)}<span>${esc(n.label)}</span>${navMark(n.id, counts)}<span class="con-fl__go">${icf("fwd", 14)}</span></a>`
        : `<a href="${esc(n.href)}">${ic(n.icon, 16)}<span>${esc(n.label)}</span><span class="con-nav__n">${n.children.length}</span><span class="con-fl__go">${icf("fwd", 14)}</span></a>`,
    )
    .join("");
  const widget = hubWidget(g.id, d, lang);
  const body =
    `<div class="con-ph"><h1>${esc(g.label)}</h1><p>${esc(g.role)}</p></div>` +
    (widget ? `<div class="con-wgrid con-wgrid--one">${widget}</div>` : "") +
    attentionHtml(
      attentionRows(d, lang).filter((r) => r.group === g.id),
      lang,
    ) +
    `<div class="con-fl" data-functions><div class="con-fl__h">${esc(T(lang, "Funkciók"))} <span class="con-att__cnt">${g.children.length}</span></div>${list}</div>`;
  return layout(g.label, body, { active: g.href });
}

// ── Scrape areas + map (0018) ───────────────────────────────────────────────

/** Leaflet from CDN — same version the public site's map picker already uses. */
const LEAFLET_HEAD =
  `<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">`;
const LEAFLET_JS = `<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>`;

/** Marker colour per website qualification — what makes a lead worth contacting.
 *  Literal mirrors of the citui semantic tokens (bad/warn/ok/muted): Leaflet writes
 *  these into SVG presentation attributes, where var() does not resolve. Keep in
 *  sync with public/assets/ui/citui.css. */
const QUAL_COLOR: Record<string, string> = {
  no_site: "#e5484d", // --citui-bad — no website at all = the prime target
  outdated: "#d29922", // --citui-warn
  modern: "#2fa96b", // --citui-ok
  unknown: "#5a6d82", // --citui-muted
};
const QUAL_LABEL = (lang = "hu"): Record<string, string> => ({
  no_site: T(lang, "nincs honlapja"),
  outdated: T(lang, "elavult honlap"),
  modern: T(lang, "modern honlap"),
  unknown: T(lang, "ismeretlen"),
});

/**
 * Map of everything scraped so far: one dot per geo-located lead (coloured by
 * website qualification) plus the scrape areas as rectangles — so coverage and
 * blank spots are visible at a glance.
 */
export function mapPage(
  leads: ReadonlyArray<import("./data.js").MapLead>,
  regions: ReadonlyArray<import("./data.js").RegionRow>,
): string {
  const lang = consoleLang();
  const legend = Object.entries(QUAL_LABEL(lang))
    .map(
      ([k, label]) =>
        `<span class="mut small" style="margin-right:14px"><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${QUAL_COLOR[k]};margin-right:5px"></span>${esc(label)}</span>`,
    )
    .join("");
  const body = `
    ${scrapeTabs("/scrape/map")}
    <div class="panel">
      <h2>${T(lang, "Eddig felderített leadek")} ${helpLink("console.scrape")}</h2>
      <p class="mut small" style="margin:-2px 0 10px">${T(lang, "{l} lead a térképen · {r} terület", { l: leads.length, r: regions.length })}</p>
      <div>${legend}</div>
      <div id="map" style="height:70vh;min-height:420px;margin-top:12px;border-radius:10px;overflow:hidden"></div>
      ${leads.length ? "" : `<p class="mut" style="margin-top:12px">${T(lang, "Még nincs koordinátás lead. Indíts egy scrape-et a")} <a href="/scrape">Scrape</a> oldalon.</p>`}
    </div>
    ${LEAFLET_JS}
    <script>
      var LEADS = ${jsonForScript(leads)};
      var AREAS = ${jsonForScript(regions)};
      var COLORS = ${jsonForScript(QUAL_COLOR)};
      var LABELS = ${jsonForScript(QUAL_LABEL(lang))};
      var map = L.map('map').setView([47.16, 19.5], 7);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
        { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
      var bounds = [];
      AREAS.forEach(function (a) {
        // Circular areas (0019); legacy rows fall back to their bbox centre.
        var lat = a.centerLat != null ? a.centerLat : (a.south + a.north) / 2;
        var lon = a.centerLon != null ? a.centerLon : (a.west + a.east) / 2;
        var km = a.radiusKm != null ? a.radiusKm : 5;
        var c = L.circle([lat, lon], {
          radius: km * 1000, color: '#1fb6d6', weight: 1.5, fillOpacity: 0.05,
        }).bindTooltip(a.label + ' — ' + km.toFixed(1) + ' km · ' + a.leadCount + ' lead').addTo(map);
        var b = c.getBounds();
        bounds.push([b.getSouth(), b.getWest()], [b.getNorth(), b.getEast()]);
      });
      LEADS.forEach(function (l) {
        var c = COLORS[l.qualification] || COLORS.unknown;
        L.circleMarker([l.lat, l.lon], {
          radius: 6, color: '#fff', weight: 1.5, fillColor: c, fillOpacity: 0.95,
        }).bindPopup(
          '<b>' + l.name + '</b><br>' + (LABELS[l.qualification] || '') +
          '<br><span style="color:var(--citui-muted)">' + (l.address || '') + '</span>' +
          '<br><a href="/lead/' + l.id + '">${T(lang, "Lead megnyitása")}</a>'
        ).addTo(map);
        bounds.push([l.lat, l.lon]);
      });
      if (bounds.length) map.fitBounds(bounds, { padding: [30, 30] });
    </script>`;
  return layout(T(lang, "Térkép"), body, { active: "/scrape/map", head: LEAFLET_HEAD });
}

/**
 * Scrape-area admin: define WHERE we hunt, the way an operator thinks about it —
 * search for a town/address, then set how many kilometres around it to sweep.
 * The area is a CIRCLE (0019); the enclosing bbox is derived server-side.
 */
export function regionsPage(
  regions: ReadonlyArray<import("./data.js").RegionRow>,
  notice?: string,
): string {
  const lang = consoleLang();
  const rows = regions.length
    ? regions
        .map(
          (r) => `<tr${r.active ? "" : ' style="opacity:.5"'}>
        <td><b>${esc(r.label)}</b><div class="mut small"><code>${esc(r.id)}</code></div></td>
        <td class="mut small">${
          r.radiusKm != null && r.centerLat != null && r.centerLon != null
            ? `${T(lang, "{km} km sugár", { km: r.radiusKm.toFixed(1) })}<br>${r.centerLat.toFixed(4)}, ${r.centerLon.toFixed(4)}`
            : `${r.south.toFixed(3)}, ${r.west.toFixed(3)} — ${r.north.toFixed(3)}, ${r.east.toFixed(3)}`
        }</td>
        <td>${r.leadCount}</td>
        <td>${r.active ? '<span class="pill approved">${T(lang, "aktív")}</span>' : '<span class="pill">${T(lang, "inaktív")}</span>'}</td>
        <td class="small">
          <button type="button" class="btn-link" onclick='citEditArea(${esc(jsonForScript(r))})'>Szerkeszt</button>
          ${
            r.active
              ? `<form method="post" action="/scrape/regions/${esc(r.id)}/deactivate" style="display:inline">
                   <button type="submit" class="btn-link">Kivon</button></form>`
              : ""
          }
        </td></tr>`,
        )
        .join("")
    : `<tr><td colspan="5" class="mut">${T(lang, "Még nincs terület.")}</td></tr>`;

  const body = `
    ${scrapeTabs("/scrape/regions")}
    ${notice ? `<div class="panel" style="margin-bottom:14px"><span class="pill approved">${esc(notice)}</span></div>` : ""}
    <div class="panel">
      <h2 style="margin-top:0">${T(lang, "Scrape-terület kijelölése")}</h2>
      <p class="mut small" style="margin-top:0">Írj be egy települést vagy címet, majd állítsd be,
        hány kilométeres körzetben keressünk. A térképre kattintva is áthelyezheted a középpontot.</p>

      <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:10px">
        <input id="q" placeholder="${T(lang, "Település vagy cím — pl. Eger, Kossuth utca 5")}" style="flex:1;min-width:260px">
        <button type="button" class="btn" onclick="citSearch()">${T(lang, "Keresés")}</button>
        <span id="qmsg" class="mut small" style="align-self:center"></span>
      </div>

      <div id="map" style="height:52vh;min-height:340px;border-radius:10px;overflow:hidden;margin-bottom:12px"></div>

      <form method="post" action="/scrape/regions" id="areaForm">
        <div class="row" style="gap:12px;flex-wrap:wrap;align-items:flex-end">
          <div><label class="small mut" for="label">${T(lang, "Terület neve")}</label><br>
            <input id="label" name="label" required placeholder="${T(lang, "pl. Eger és környéke")}" style="min-width:240px"></div>
          <div><label class="small mut" for="id">${T(lang, "Azonosító (URL-barát)")}</label><br>
            <input id="id" name="id" required pattern="[a-z0-9-]+" placeholder="eger" style="min-width:160px"></div>
        </div>
        <div style="margin-top:14px">
          <label class="small mut" for="radiusKm">${T(lang, "Keresési sugár:")} <b id="rval">10</b> km</label><br>
          <input id="radiusKm" name="radiusKm" type="range" min="1" max="50" step="1" value="10"
                 style="width:min(420px,100%);accent-color:var(--citui-cyan-500)">
          <div class="mut small">${T(lang, "Nagyobb sugár = több találat, de több Google Places-hívás (költség).")}</div>
        </div>
        <div class="row" style="gap:10px;flex-wrap:wrap;margin-top:12px;align-items:flex-end">
          <div><label class="small mut" for="centerLat">${T(lang, "Középpont szélesség")}</label><br>
            <input id="centerLat" name="centerLat" required readonly style="width:140px"></div>
          <div><label class="small mut" for="centerLon">${T(lang, "Középpont hosszúság")}</label><br>
            <input id="centerLon" name="centerLon" required readonly style="width:140px"></div>
          <label class="small mut" style="align-self:flex-end"><input type="checkbox" name="active" checked> ${T(lang, "aktív")}</label>
        </div>
        <div style="margin-top:14px"><button type="submit">${T(lang, "Terület mentése")}</button>
          <span class="mut small" style="margin-left:10px">${T(lang, "Meglévő azonosító = felülírás.")}</span></div>
      </form>
    </div>
    <div class="panel">
      <h2>${T(lang, "Területek")} ${helpLink("console.scrape")}</h2>
      <div class="tblwrap"><table class="tbl"><thead><tr>
        <th>${T(lang, "Név")}</th><th>${T(lang, "Terület")}</th><th>Lead</th><th>${T(lang, "Állapot")}</th><th></th>
      </tr></thead><tbody>${rows}</tbody></table></div>
    </div>
    ${LEAFLET_JS}
    <script>
      var AREAS = ${jsonForScript(regions)};
      var map = L.map('map').setView([47.16, 19.5], 7);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
        { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);

      // Saved areas as circles (fall back to the bbox centre for legacy rows).
      var bounds = [];
      AREAS.forEach(function (a) {
        var lat = a.centerLat != null ? a.centerLat : (a.south + a.north) / 2;
        var lon = a.centerLon != null ? a.centerLon : (a.west + a.east) / 2;
        var km = a.radiusKm != null ? a.radiusKm : 5;
        var c = L.circle([lat, lon], {
          radius: km * 1000, color: a.active ? '#1fb6d6' : '#5a6d82',
          weight: 1.5, fillOpacity: 0.06,
        }).bindTooltip(a.label + ' — ' + km.toFixed(1) + ' km · ' + a.leadCount + ' lead').addTo(map);
        bounds.push(c.getBounds());
      });
      if (bounds.length) map.fitBounds(bounds.reduce(function (a, b) { return a.extend(b); }), { padding: [30, 30] });

      // The area being edited: a solid circle + concentric guide rings at 1/3 and 2/3
      // of the radius, so the scale is readable at a glance.
      var center = null, ring = null, guides = [], marker = null;
      function radius() { return Number(document.getElementById('radiusKm').value); }
      function draw() {
        if (!center) return;
        [ring].concat(guides).forEach(function (l) { if (l) map.removeLayer(l); });
        guides = [];
        var km = radius();
        ring = L.circle(center, { radius: km * 1000, color: '#e5484d', weight: 2, fillOpacity: 0.08 }).addTo(map);
        [1 / 3, 2 / 3].forEach(function (f) {
          guides.push(L.circle(center, {
            radius: km * 1000 * f, color: '#e5484d', weight: 1, opacity: 0.45,
            dashArray: '4,6', fill: false,
          }).addTo(map));
        });
        if (marker) map.removeLayer(marker);
        marker = L.circleMarker(center, { radius: 4, color: '#e5484d', fillColor: '#e5484d', fillOpacity: 1 }).addTo(map);
        document.getElementById('centerLat').value = center[0].toFixed(5);
        document.getElementById('centerLon').value = center[1].toFixed(5);
        document.getElementById('rval').textContent = km;
      }
      function setCenter(lat, lon, zoom) {
        center = [lat, lon];
        draw();
        map.setView(center, zoom || Math.max(map.getZoom(), 11));
        map.fitBounds(ring.getBounds(), { padding: [30, 30] });
      }
      map.on('click', function (e) { setCenter(e.latlng.lat, e.latlng.lng); });
      document.getElementById('radiusKm').addEventListener('input', draw);

      // Address/town search — Nominatim (same free geocoder as the public site).
      window.citSearch = function () {
        var q = (document.getElementById('q').value || '').trim();
        var msg = document.getElementById('qmsg');
        if (!q) return;
        msg.textContent = 'Keresés…';
        fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(q),
              { headers: { 'Accept': 'application/json' } })
          .then(function (r) { return r.json(); })
          .then(function (d) {
            if (!d || !d.length) { msg.textContent = 'Nincs találat.'; return; }
            msg.textContent = d[0].display_name.slice(0, 70);
            setCenter(parseFloat(d[0].lat), parseFloat(d[0].lon), 12);
            var labelEl = document.getElementById('label');
            if (!labelEl.value) {
              labelEl.value = d[0].display_name.split(',')[0] + ' és környéke';
              labelEl.dispatchEvent(new Event('input'));
            }
          })
          .catch(function () { msg.textContent = 'A keresés nem sikerült.'; });
      };
      document.getElementById('q').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); citSearch(); }
      });

      window.citEditArea = function (a) {
        document.getElementById('id').value = a.id;
        document.getElementById('label').value = a.label;
        document.getElementById('id').dataset.touched = '1';
        document.getElementById('radiusKm').value = a.radiusKm != null ? Math.round(a.radiusKm) : 10;
        setCenter(
          a.centerLat != null ? a.centerLat : (a.south + a.north) / 2,
          a.centerLon != null ? a.centerLon : (a.west + a.east) / 2
        );
        document.getElementById('areaForm').scrollIntoView({ behavior: 'smooth' });
      };

      // Auto-suggest the slug from the name (until the operator types their own).
      document.getElementById('label').addEventListener('input', function (ev) {
        var idEl = document.getElementById('id');
        if (idEl.dataset.touched) return;
        idEl.value = ev.target.value.normalize('NFD').replace(/[̀-ͯ]/g, '')
          .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
      });
      document.getElementById('id').addEventListener('input', function (ev) { ev.target.dataset.touched = '1'; });
    </script>`;
  return layout(T(lang, "Területek"), body, { active: "/scrape/regions", head: LEAFLET_HEAD });
}

/**
 * DUPLICATE REVIEW — the machine proposes groups, the operator rules once per
 * group.
 *
 * Ruling, not merging-on-sight: the same signals cover a real duplicate, one
 * hotel's six buildings, one owner's two businesses and a chain sharing a
 * website. Only a human separates those, and the wrong automatic call either
 * fuses two hotels or mails the same owner twice.
 *
 * The three verdicts map to what actually happens next:
 *   · duplicate  → one record kept (it absorbs the others' contacts), rest out
 *   · same_owner → all kept, flagged as one owner: ONE outreach, several sites
 *   · unrelated  → coincidence, never raise this group again
 */
// ── Súgó (ADR-0045/e): searchable knowledge base, help-center layout ────────
// Approved plan: design-refs/console/help-center (owner pick "B", 2026-09-02).
// TWO-TIER model (owner decree): the internal user sees EVERYTHING — operator
// guides AND the tenant guides (labeled), because support means seeing what the
// customer sees. The tenant admin help stays tenant-only on its own surface.

export interface KbTopicView {
  readonly id: string;
  readonly title: string;
  readonly snippet: string;
  /** Súgó-kategória (kbCategories.ts) — a lista EBBŐL csoportosít. */
  readonly category: string;
}

/** View model for helpPage — entries are loaded/filtered by the caller (server.ts). */
export interface ConsoleHelpView {
  readonly operatorTopics: ReadonlyArray<KbTopicView>;
  readonly tenantTopics: ReadonlyArray<KbTopicView>;
  readonly open: { id: string; title: string; html: string; updated: string } | null;
  readonly query: string;
}

/** Help-center page: no-JS GET search + grouped topic list ALWAYS beside the
 *  open article on desktop (the approved contract), single column on phone. */
export function helpPage(help: ConsoleHelpView): string {
  const lang = consoleLang();
  const activeId = help.open?.id ?? null;
  const qParam = help.query ? `&q=${encodeURIComponent(help.query)}` : "";
  const topicLink = (t: KbTopicView): string =>
    `<a href="/help?topic=${encodeURIComponent(t.id)}${qParam}#kb-art"${t.id === activeId ? ` class="act"` : ""}>` +
    `${esc(t.title)}<small>${esc(t.snippet)}…</small></a>`;
  // A lista MUNKAFOLYAMAT szerint csoportosul (tulajdonosi döntés, 2026-09-12) — 35
  // cikk egyetlen falban olvashatatlan volt. A csoport a cikk `category` ADATÁBÓL jön
  // és a kategória-regiszter SORRENDJÉBEN áll, nem a nézetbe írt slug-listából: egy új
  // cikk így nem tud némán kicsúszni a szerkezetből (a kb-check kötelezi a mezőt).
  // A tenant-csoportok megtartják a jelölést, hogy az operátor lássa: ezt az ügyfél is olvassa.
  const sections: ReadonlyArray<{ label: string; tag: string | null; topics: KbTopicView[] }> = [
    ...kbCategoriesFor("operator").map((c) => ({
      label: T(lang, c.label),
      tag: null,
      topics: help.operatorTopics.filter((t) => t.category === c.id),
    })),
    ...kbCategoriesFor("tenant").map((c) => ({
      label: T(lang, c.label),
      tag: T(lang, "ügyfél is látja"),
      topics: help.tenantTopics.filter((t) => t.category === c.id),
    })),
  ].filter((s) => s.topics.length > 0);
  const articleCount = sections.reduce((n, s) => n + s.topics.length, 0);
  // ÖSSZECSUKHATÓ csoport — JÓVÁHAGYOTT terv (assets/design-refs/console/help-start/).
  // ⛔ `<details>`, nem kattintás-kezelő div: a súgó JS NÉLKÜL is működik (a keresése is
  // sima GET), és egy összecsukott lista, amit csak JS tud kinyitni, no-JS-en HASZNÁLHATATLAN
  // súgót adna. A nyitás/csukás így natív, a „Mindet kinyitom/becsukom" a JS-es ráadás.
  // ⛔ AZ ELSŐ CSOPORT NYITVA ÉRKEZIK (2026-09-13 tulaj-döntés, felülírja a 09-12-i „mind
  // csukva" pontot): mind a kilenc csukva NULLA cikkcímet mutatott, miközben a jobb hasáb
  // „Válassz témát a listából"-t kért — a felület olyat kért, amit maga nem kínált.
  // KERESÉSKOR MIND NYITVA: a találatos csoport `open`-nel renderel — különben a lap „N
  // találatot" állítana, és közben csukott fejléceket mutatna. Mindkettő SZERVER-oldalon
  // dől el, ezért JS nélkül is igaz.
  const searching = help.query.trim() !== "";
  const group = (
    s: { label: string; tag: string | null; topics: readonly KbTopicView[] },
    i: number,
  ): string =>
    `<details class="con-kb-g"${searching || i === 0 ? " open" : ""}>` +
    `<summary class="con-kb-ghead">${esc(s.label)} <span class="n">${s.topics.length}</span>` +
    `${s.tag ? ` <span class="tag">${esc(s.tag)}</span>` : ""}` +
    `<svg class="cv" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" ` +
    `stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>` +
    `</summary>${s.topics.map(topicLink).join("")}</details>`;
  // ⛔ ÜRES LISTA: a „Nincs találat a keresésre" mondat csak akkor igaz, ha tényleg KERESTÜNK.
  // Keresés nélküli üres tudástárnál (fixture, friss telepítés) a felület olyan műveletre
  // hivatkozott, amit a felhasználó nem végzett el.
  const emptyMsg = searching
    ? T(lang, "Nincs találat a keresésre — próbáld más szóval körülírni.")
    : T(lang, "Még nincs egyetlen útmutató sem a tudástárban.");
  const toc =
    sections.map(group).join("") || `<p class="mut small" style="padding:8px 12px">${emptyMsg}</p>`;
  // INDULÓLAP a jobb hasábban (jóváhagyott terv „C"): a képernyő nagyobbik fele addig egyetlen
  // felszólítást tartalmazott („Válassz témát…"), 500 px üresség fölött. Most témakör-kártyák
  // állnak ott MINDEN cikkcímmel — így a felszólítás végrehajtható, és nem kell találgatni,
  // melyik csoport mögött lehet a keresett cikk. Szerver-oldalon renderel → JS nélkül is áll.
  // ⚠️ TELEFONON a kártyák nem jelennek meg (CSS): ott a lista MAGA az indulólap, a kártya
  // ugyanazoknak a címeknek a második példánya lenne egy képernyőn.
  // ⛔ AZ ELIGAZÍTÓ MONDAT VISSZAKERÜLT. A kártyákkal együtt kidobtam a régi doboz szövegét is
  // („…a cikk itt nyílik meg, a lista közben kéznél marad"), és ezzel a lapról ELTŰNT az
  // egyetlen mondat, ami megmondta, hova nyílik a kattintott cikk (Elek FK-000, 2026-09-13).
  // Most már IGAZ is: a bal lista tényleg kínál választható témát, a kártyák pedig kattinthatók.
  const startMap =
    `<p class="mut small con-kb-startlead">${T(lang, "Válassz témát — a cikk itt, ezen a helyen nyílik meg, a bal oldali lista közben kéznél marad.")}</p>` +
    `<div class="con-kb-start">` +
    sections
      .map(
        (s) =>
          `<div class="con-kb-sc"><h3>${esc(s.label)}` +
          `${s.tag ? ` <span class="tag">${esc(s.tag)}</span>` : ""}</h3><ul>` +
          s.topics
            .map(
              (t) =>
                `<li><a href="/help?topic=${encodeURIComponent(t.id)}${qParam}#kb-art">${esc(t.title)}</a></li>`,
            )
            .join("") +
          `</ul></div>`,
      )
      .join("") +
    `</div>`;
  const art = help.open
    ? `<article class="con-kb-article">
         <h1 style="font-size:1.25rem;margin:8px 0 4px">${esc(help.open.title)}</h1>
         ${help.open.html}
         ${help.open.updated ? `<p class="mut small">${T(lang, "Frissítve:")} ${esc(help.open.updated)}</p>` : ""}
       </article>`
    : // ⛔ Üres listánál a jobb hasáb HALLGAT: a bal oszlop már kimondta ugyanazt, és két
      // példányban ugyanaz a mondat egy képernyőn nem több információ, csak zaj.
      sections.length
      ? startMap
      : "";
  const body = `
    <div class="panel">
      <h2>${T(lang, "Súgó")}</h2>
      <p class="mut small con-inline-ic" style="margin:0 0 12px">${T(lang, "Lépésről lépésre útmutatók a konzol minden képernyőjéhez és az ügyfél-admin felülethez. Ugyanide jutsz a képernyőkön látható")} ${ic("help", 14)} ${T(lang, "ikonokkal is.")}</p>
      <form method="get" action="/help" class="con-kb-search">
        <input type="search" name="q" value="${esc(help.query)}"
          placeholder="${esc(T(lang, "Mit keresel? (pl. mock, kuráció, fotó)"))}" aria-label="${esc(T(lang, "Keresés a súgóban"))}">
        <button type="submit">${T(lang, "Keresés")}</button>
      </form>
      <div class="con-kb-cols">
        <div class="con-kb-side">
          <!-- ⛔ A gombpár A LISTA FÖLÉ tartozik, mert arra hat: korábban a jobb (üres)
               hasáb fölé volt igazítva, vagyis vizuálisan nem ahhoz az oszlophoz, amit vezérel.
               A darabszám KÍVÜL van a rejtett dobozon: az JS nélkül is igaz információ. -->
          <div class="con-kb-bar">
            <span class="mut small">${T(lang, "{n} útmutató, {m} csoportban", { n: articleCount, m: sections.length })}</span>
            <!-- A gombpárt a JS teszi ki: JS nélkül nem működne, és a halott gomb rosszabb,
                 mint a hiányzó (a natív nyitás/csukás enélkül is megvan). -->
            <div class="con-kb-tools" hidden id="kb-tools">
              <button type="button" data-kb-all="1">${T(lang, "Mindet kinyitom")}</button> ·
              <button type="button" data-kb-all="0">${T(lang, "Mindet becsukom")}</button>
            </div>
          </div>
          <nav class="con-kb-toc" id="kb-toc">${toc}</nav>
        </div>
        <div class="con-kb-art" id="kb-art">${art}</div>
      </div>
      <!-- ⛔ A LISTA UTÁN: a script korábban a nav ELŐTT futott, így a kb-toc elem még nem
           létezett, a gombpár néma maradt — és ezt semmilyen képernyőkép nem mutatta volna. -->
      <script>
        (function () {
          var tools = document.getElementById("kb-tools");
          var toc = document.getElementById("kb-toc");
          if (!tools || !toc || !toc.querySelector("details")) return;
          tools.hidden = false;
          tools.addEventListener("click", function (e) {
            var b = e.target.closest("[data-kb-all]");
            if (!b) return;
            var open = b.getAttribute("data-kb-all") === "1";
            toc.querySelectorAll("details").forEach(function (d) { d.open = open; });
          });
          // ⛔ KETTŐZÉS-BONTÁS (tulaj-döntés, Elek FK-000: ugyanaz a 9 csoport és 35 cikk
          // KÉTSZER szerepelt egy képernyőn). Ha az indulólap-rács LÁTSZIK, ő a tartalom-
          // jegyzék — a bal oszlop ilyenkor a kilenc csoportfejre zár.
          //
          // ⚠️ MIÉRT ÍGY, ÉS MIÉRT NEM SZERVER-OLDALON: a details-open a HTML-ben dől el,
          // a képernyő szélességét viszont a szerver nem ismeri. Ha alapból CSUKVA rendernénk
          // és JS nyitná ki telefonon, akkor a JS nélküli telefonos olvasó NULLA cikkcímet
          // kapna — pontosan a bejelentett hiba. Ezért az alapállapot marad a NYITOTT (mindig
          // van látható tartalom), és a JS csak ELVESZ egy redundanciát ott, ahol a rács amúgy
          // is mindent kiír. A degradáció iránya a lényeg: JS nélkül fölösleg, nem hiány.
          //
          // ⚠️ A FELTÉTEL A RÁCS TÉNYLEGES LÁTHATÓSÁGA, nem egy ide másolt töréspont-szám:
          // a display-érték egyszerre hordozza az „elég széles" és a „nincs megnyitott cikk"
          // feltételt. Egy 720px-es másolat itt a CSS-től függetlenül tudna elcsúszni.
          var start = document.querySelector(".con-kb-start");
          var searching = new URLSearchParams(location.search).get("q");
          if (start && !searching && getComputedStyle(start).display !== "none") {
            toc.querySelectorAll("details[open]").forEach(function (d) { d.open = false; });
          }
        })();
      </script>
    </div>`;
  return layout(T(lang, "Súgó"), body, { active: "/help" });
}

export function duplicatesPage(clusters: DupClusterView[]): string {
  const lang = consoleLang();
  const SIGNAL_LABEL: Record<string, string> = {
    website: T(lang, "közös honlap"),
    phone: T(lang, "közös telefon"),
    email: T(lang, "közös e-mail"),
    proximity: "egy helyen",
  };
  const cards = clusters
    .map((c) => {
      const rows = c.leads
        .map(
          (l, i) => `<label class="dup-lead">
            <input type="radio" name="kept" value="${esc(l.id)}"${i === 0 ? " checked" : ""}>
            <span class="dup-lead__b">
              <a href="/lead/${esc(l.id)}" target="_blank" rel="noopener">${esc(l.name)}</a>
              <span class="mut small">${esc(l.city ?? "—")} · ${esc(l.qualification)}</span>
              <span class="mut small">${esc(l.email ?? "nincs e-mail")} · ${esc(l.phone ?? "nincs telefon")}</span>
              ${l.website ? `<a class="mut small" href="${esc(l.website)}" target="_blank" rel="noopener">${esc(l.website.slice(0, 46))}</a>` : ""}
            </span>
          </label>`,
        )
        .join("");
      const sig = c.signals.map((s) => `<span class="pill">${esc(SIGNAL_LABEL[s] ?? s)}</span>`).join(" ");
      // A geographically scattered group is the shape a shared agency website
      // produces — worth flagging, because it is usually NOT one business.
      const far =
        c.maxDistanceM != null && c.maxDistanceM > 1000
          ? `<p class="small" style="margin:6px 0 0;color:var(--citui-bad-ink)">⚠️ ${T(lang, "{km} km választja el őket — több telephely vagy közös ügynökségi oldal lehet, nem ugyanaz az üzlet.", { km: (c.maxDistanceM / 1000).toFixed(1) })}</p>`
          : "";
      return `<div class="panel dup-card">
        <h2>${T(lang, "{n} összetartozónak látszó rekord", { n: c.leads.length })}</h2>
        <p class="small mut" style="margin:0 0 8px">Jelek: ${sig}${
          c.maxDistanceM != null ? ` · ${T(lang, "legtávolabbi pár: {m} m", { m: c.maxDistanceM })}` : ""
        }</p>
        ${far}
        <form method="post" action="/duplicates/rule">
          <input type="hidden" name="cluster" value="${esc(c.id)}">
          <input type="hidden" name="pairs" value="${esc(JSON.stringify(c.pairs))}">
          <input type="hidden" name="signal" value="${esc(c.signals.join("+"))}">
          <div class="dup-leads">${rows}</div>
          <p class="small mut" style="margin:8px 0 6px">${T(lang, "A rádiógomb csak az „ugyanaz” döntéshez kell: azt jelöld be, amelyiket MEGTARTJUK — a többi elérhetősége átkerül hozzá.")}</p>
          <div class="row dup-actions">
            <button type="submit" name="verdict" value="duplicate">${T(lang, "Ugyanaz — összevonás")}</button>
            <button type="submit" name="verdict" value="same_owner" class="ghost">${T(lang, "Egy tulaj több egysége")}</button>
            <button type="submit" name="verdict" value="unrelated" class="ghost">${T(lang, "Nem tartozik össze")}</button>
          </div>
        </form>
      </div>`;
    })
    .join("");
  const body = `
    <div class="panel">
      <h2>${T(lang, "Duplikátum-ellenőrzés")} ${helpLink("console.duplicates")}</h2>
      <p class="small mut" style="margin:0">Ugyanaz a vállalkozás többször is bekerülhet a listába — más néven,
        a tulaj neve alatt, vagy épületenként. A gép csak <b>javasol</b>; a döntést te hozod, és megjegyezzük,
        így ugyanazt a csoportot nem kérdezzük meg még egyszer.</p>
    </div>
    ${cards || `<div class="panel"><p class="mut">${T(lang, "Nincs eldöntetlen gyanús csoport.")}</p></div>`}`;
  return layout(T(lang, "Duplikátumok"), body, { active: "/duplicates" });
}

/** View model for duplicatesPage (mirrors DupCluster, decoupled from the DB layer). */
export interface DupClusterView {
  readonly id: string;
  readonly signals: string[];
  readonly maxDistanceM?: number;
  readonly pairs: { a: string; b: string }[];
  readonly leads: ReadonlyArray<{
    id: string;
    name: string;
    city?: string;
    website?: string;
    email?: string;
    phone?: string;
    qualification: string;
  }>;
}

/**
 * /lead/:id/curate — „Generálás kurátori szöveggel” on its own page (Poe's entrance from
 * Neo's ticket; `?t=a,b` pre-ticks the templates). The SAME component as the lead-page panel.
 */
export function curatePage(
  lead: { readonly id: string; readonly name: string },
  opts: { readonly preselect: readonly string[]; readonly running: boolean },
): string {
  const lang = consoleLang();
  const aiSpend = consoleAi();
  const blocked = aiSpend && spendLevel(aiSpend) === "blocked" ? capReachedMessage(aiSpend) : null;
  const body = `
    <a class="con-back" href="/lead/${esc(lead.id)}#ls-mocks"><span aria-hidden="true">←</span> ${esc(lead.name)}</a>
    <div class="panel">
      <h2>${ic("texts", 18)} ${T(lang, "Generálás kurátori szöveggel")}</h2>
      <p class="small mut" style="margin:0 0 12px"><a href="/lead/${esc(lead.id)}#ls-source">${T(lang, "Forrás-csomag")} →</a></p>
      ${curatorForm({ leadId: lead.id, lang, blockedMessage: blocked, preselect: opts.preselect, running: opts.running })}
    </div>`;
  return layout(lead.name, body, { active: "/leads" });
}
