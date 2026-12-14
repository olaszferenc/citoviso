// Tenant admin views (ADR-0023) — styled with the design core (citui.css).
// Server-rendered HTML; Post/Redirect/Get for mutations. No framework (node:http).

import type { TenantSession } from "../auth/tenantAuth.js";
import type { PriceGap } from "../tenant/priceGap.js";
import {
  GROUP_LABELS,
  applicableRequirements,
  type ModuleGroup,
  type MultiUnitState,
} from "../modules.js";
import { readFileSync } from "node:fs";
import { budapestIsoDay } from "../text/budapestTime.js";
import { APP_TZ, isoDayDiff, isoDayIn, partsIn } from "../text/zoneTime.js";
import { viewZone } from "../tenant/zoneCtx.js";
import { zonePickerHtml, type ZonePickerData } from "../tenant/zonePicker.js";
import { HU_PRICING_REGION, getCurrency } from "../pricing.js";
import { formatMinor, formatMoney, minorToMajor } from "../text/money.js";
import { DEFAULT_LANG, dateLocale } from "../i18n/lang.js";
import type { PhotoEdit, TenantContentEdits } from "../tenant/editor.js";
import {
  isHideableModule,
  moduleCounts,
  packageOf,
  shownModuleIds,
  type PackageTierView,
  type TenantModule,
  type TenantModuleView,
} from "../tenant/modules.js";
import { moduleDetail } from "../moduleDetails.js";
import { MODULE_TRY_DAYS, moduleTryUntil } from "../tenant/moduleTry.js";
import { MODCFG_STYLE, hasSettingsScreen, moduleDescFor, tocNav, tocScript, type TocItem } from "./moduleConfigViews.js";
import { bookingsSection, hoursLeft } from "./bookingViews.js";
import type { InboxItem } from "../booking/requests.js";
import type { BookingsTabData } from "./bookingViews.js";
import { domAnchorsOf } from "./modulePreview.js";
import type { TrafficReport } from "../analytics/trafficReport.js";
import type { RankLine } from "../visibility/rankCheck.js";
import type { DomainAdminData, DomainCheckResult } from "../domains/domainAdmin.js";
import type { WebcimAvailability } from "../domains/availability.js";
import type { SubscriptionAdminData, SubscriptionSummary } from "../tenant/subscriptionAdmin.js";
import { proratedFirstChargeMonths } from "../tenant/moduleUpsell.js";
import { RETRY_COOLDOWN_MINUTES } from "../payment/retryCharge.js";
import { COUPON_JS, couponRule } from "../payment/couponRule.js";
import { SHRINK_JS } from "../tenant/photoUpload.js";
import type { CountryLegalLocal, TenantLegalIdentity } from "../legal.js";
import { legalTextForLang } from "../legalPack.js";
import { icAdmin as ic } from "../ui/icons.js";
import { threadText } from "../domains/ownDomainText.js";
import type { ConnectionRow, ThreadMessage } from "../domains/ownDomain.js";
import { contactSection, type ContactView } from "./contactViews.js";
import { lookSection, overviewLookButton, overviewLookTag, type LookView } from "./planSwitchViews.js";
import { flagSvg } from "../ui/flags.js";
// ADR-0067: the tenant admin is a CUSTOMER surface — every label reads from the
// language pack. `lang` is the site's own language, threaded from the content.
import { T, langNameLocalized, langRegionName, multilangTierName } from "../i18n/mail.js";
import { loginAddressLabel, tenantLoginUrl } from "../email/platformLayout.js";
import { offerLabel } from "../payment/offers.js";
import { foldIncludes } from "../text/fold.js";
import { huArticle, huArticleLower } from "../hu.js";
// A vevőnek mutatott support-cím EGY forrása (a hívók is ezt adják át).
import { config } from "../config.js";
import { formatDay, formatDayOn, formatDayShortStem, formatDayShortWeekday, formatDayStem, formatDayUntilWeekday, formatMonthDay } from "../text/day.js";
import { TRIAL_WARN_DAYS, type TrialAdminState } from "../trial/admin.js";
import { formatAmount } from "../tenant/prices.js";
// Elek FK-001 E1: WHAT the invoice is for. The label is DERIVED from the order,
// and the SAME register names the item in the covering mail's subject.
import {
  invoiceItemKey,
  invoiceItemLabel,
  invoiceItemPeriod,
  type InvoiceItemKey,
  type InvoiceItemPeriod,
} from "../billing/invoiceItem.js";
import type { WalletAdminData } from "../tenant/wallet.js";
import { threadSubjectLabel, type ThreadPosition } from "../tenant/messageThreads.js";
import { isUnread, type MessageKind } from "../tenant/messages.js";
import { messagePreview } from "../tenant/messagePreview.js";
import {
  MESSAGE_TOPICS,
  isMessageTopic,
  messageTopicLabel,
  type MessageTopic,
} from "../tenant/messageTopics.js";
import { kbCategoriesFor } from "../kb/kbCategories.js";
import { lockup, markThemed } from "../ui/brand.js";
import { jsonForScript } from "../text/jsonForScript.js";
import { depthHeroRuntime } from "../engine/depthHero.js";
import type { HeroMotionState } from "../tenant/heroMotion.js";
import { LEGACY_CURRENCY } from "../text/legacyCurrency.js";

/** Cache-busting asset version: stamped at module load so each deploy serves
 *  fresh CSS through the CDN without a cache purge. */
const ASSET_V = String(Date.now());

type AdminContent =
  | (TenantContentEdits & {
      photos: PhotoEdit[];
      usingOwnPhotos: boolean;
      status: string;
      previewPath: string | null;
      /** ADR-0067: the site's own language — the whole admin renders in it. */
      lang?: string;
    })
  | null;

function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );
}

// A message body is plain text, but the mails we store carry live links (the booking
// request's one-tap „Elfogadom / Nem szabad", invoice and login links). Only
// http(s) URLs become anchors; every other character is escaped as before. The URL
// is matched on the RAW text and each piece escaped separately, so an `&` in a query
// string is never double-escaped. Trailing sentence punctuation stays outside.
const RE_BODY_URL = /https?:\/\/[^\s<>"']+/g;
function linkifyText(s: string): string {
  let out = "";
  let last = 0;
  for (const m of s.matchAll(RE_BODY_URL)) {
    const url = m[0].replace(/[.,;:!?)\]]+$/, "");
    const at = m.index!;
    out += esc(s.slice(last, at)) +
      `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>`;
    last = at + url.length;
  }
  return out + esc(s.slice(last));
}

// The owner's booking-request mail ends in "Elfogadom: <url>" / "Nem szabad: <url>"
// (or "Ajánlatot küldök: <url>") lines. The Üzenetek tab stores the TEXT part of the
// mail, so those arrived here as two raw URLs — while the HTML mail itself already
// carries the approved layout (design-refs/console/booking-email, owner B). Approved
// plan (design-refs/console/mail-links, variant C): the main button goes to the
// Foglalások tab, the one-tap verdicts stay as small icon links — and because each
// is a GET that decides at once and mails the guest, it asks first (a <details>
// box, no JS; the native confirm() is ruled out on this surface).
const RE_BOOKING_ACTION =
  /^(.+?):\s*(https?:\/\/\S+\/foglalas\/[A-Za-z0-9_-]{16,80}\/(elfogadom|elutasitom|ajanlat))\s*$/;
function messageBodyHtml(text: string, lang: string): string {
  const acts: { label: string; url: string; kind: string }[] = [];
  const before: string[] = [];
  const after: string[] = [];
  for (const line of text.split("\n")) {
    const m = RE_BOOKING_ACTION.exec(line);
    if (m) acts.push({ label: m[1]!.trim(), url: m[2]!, kind: m[3]! });
    else (acts.length ? after : before).push(line);
  }
  // FK-015: the guest's phone number in the letter is a tap-to-call link.
  const telLabel = T(lang, "Telefon:");
  const bodyLines = (lines: string[]): string =>
    lines
      .map((l) => {
        if (!l.startsWith(telLabel)) return linkifyText(l);
        const num = l.slice(telLabel.length).trim();
        return num
          ? `${esc(telLabel)} <a href="tel:${esc(num.replace(/[^\d+]/g, ""))}">${esc(num)}</a>`
          : linkifyText(l);
      })
      .join("\n");
  if (!acts.length) return `<p>${bodyLines(text.split("\n"))}</p>`;

  // ADR-0274 ② (FK-015, owner's choice „A", 2026-09-29): the DECISION stands at the
  // TOP of the opened letter — who, when, how much, the 48 px main button, the quick
  // verdict — and the full text follows. Measured before: the main button sat at
  // y≈865–901 on a 390×844 phone (below the fold, ~36 px tall), the quick verdict's
  // confirmation at y≈970–1075, with no way back but the opposite verdict under it.
  // The summary is read off the letter's own labelled lines (the owner's language),
  // so it can never say more than the letter does.
  const field = (label: string): string => {
    const l = before.find((x) => x.startsWith(label));
    return l ? l.slice(label.length).trim() : "";
  };
  const guest = field(T(lang, "Vendég:"));
  const from = field(T(lang, "Érkezés:"));
  const to = field(T(lang, "Távozás:"));
  const count = field(T(lang, "Létszám:"));
  const price = field(T(lang, "Ár összesen (a foglaláskori árlista szerint):"));
  const unit = (before[0] ?? "").split(" — ")[1]?.trim() ?? "";
  // An amount never breaks inside itself („56 / 000 Ft" on a phone, measured).
  const keep = (x: string): string => x.replace(/(\d) (?=\d{3}\b)/g, "$1\u00a0").replace(/ (Ft|EUR|€)\b/g, "\u00a0$1");
  const sumLine = [from && to ? `${from} → ${to}` : "", count, keep(price), unit].filter(Boolean).join(" · ");
  const token = /\/foglalas\/([A-Za-z0-9_-]{16,80})\//.exec(acts[0]!.url)?.[1] ?? "";
  const open = token ? `/admin?tab=foglalasok&k=${encodeURIComponent(token)}#kerelem` : "/admin?tab=foglalasok";

  const quick = acts
    .map((a) => {
      const link = (cls: string, inner: string): string =>
        `<a class="${cls}" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">${inner}</a>`;
      if (a.kind === "ajanlat") return link("adm-msg__qa", `${ic("fwd", 15)}<span>${esc(a.label)}</span>`);
      const yes = a.kind === "elfogadom";
      const q = guest
        ? yes
          ? T(lang, "Elfogadja {name} foglalását? A vendég azonnal visszaigazolást kap.", { name: esc(guest) })
          : T(lang, "Elutasítja {name} kérését? A vendég azonnal értesítést kap róla.", { name: esc(guest) })
        : esc(
            yes
              ? T(lang, "Elfogadja a foglalást? A vendég azonnal visszaigazolást kap.")
              : T(lang, "Elutasítja a kérést? A vendég azonnal értesítést kap róla."),
          );
      return (
        `<details class="adm-msg__qd adm-msg__qd--${yes ? "ok" : "no"}">` +
        `<summary>${ic(yes ? "check" : "close", 15)}<span>${esc(a.label)}</span></summary>` +
        `<div class="adm-confirm"><b>${q}</b>` +
        (sumLine ? `<span class="adm-confirm__s">${esc(sumLine)}</span>` : "") +
        // The one-tap link carries no message — said here, not discovered afterwards.
        `<span class="adm-confirm__n">${esc(T(lang, "Üzenetet a Foglalások fülön írhat mellé."))}</span>` +
        `<div class="adm-confirm__act">` +
        // The way back is its own button — before, the next tappable thing under the
        // box was the OPPOSITE verdict. Without JS it reloads the tab (panel closed).
        `<a class="citui-btn citui-btn--ghost" href="/admin?tab=uzenetek" data-msg-cfno>${esc(T(lang, "Mégsem"))}</a>` +
        link(
          `citui-btn ${yes ? "citui-btn--primary" : "citui-btn--ghost"}`,
          esc(yes ? T(lang, "Igen, elfogadom") : T(lang, "Igen, elutasítom")),
        ) +
        `</div></div></details>`
      );
    })
    .join("");
  const tail = after.join("\n").trim();
  return (
    `<div class="adm-msg__dec">` +
    (guest || sumLine
      ? `<div class="adm-msg__sum">${guest ? `<b>${esc(guest)}</b>` : ""}${sumLine ? `<span>${esc(sumLine)}</span>` : ""}</div>`
      : "") +
    `<div class="adm-msg__acts"><a class="citui-btn citui-btn--dark" href="${esc(open)}">` +
    `${ic("bookings", 16)} ${esc(T(lang, "Foglalások megnyitása"))}</a></div>` +
    `<div class="adm-msg__quick"><span class="adm-msg__qlbl">${esc(T(lang, "Gyors döntés innen is:"))}</span>${quick}</div>` +
    (tail ? `<p class="adm-msg__tail">${linkifyText(tail)}</p>` : "") +
    `</div>` +
    `<p>${bodyLines(before).trimEnd()}</p>` +
    // The opened confirmation is brought into view — on a phone it opens under the
    // button just tapped, i.e. under the fold (measured by booking-phone-check).
    `<script>(function(){document.querySelectorAll(".adm-msg__qd").forEach(function(d){d.addEventListener("toggle",function(){` +
    `if(!d.open)return;var c=d.querySelector(".adm-confirm");if(c&&c.scrollIntoView)c.scrollIntoView({block:"nearest"});});});` +
    `document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("[data-msg-cfno]");` +
    `if(!a)return;var d=a.closest("details");if(!d)return;e.preventDefault();d.open=false;});})();</script>`
  );
}

// The BROWSER half of the money rule (assets/runtime/cit-money.js). Before this,
// each inline script below carried its OWN formatter — and the four copies had
// THREE different spellings of "99 900 Ft" between them.
//
// ⛔ IT TRAVELS WITH THE SCRIPT, NOT WITH THE PAGE. Injecting it once in shell()
// looked tidier and was wrong: multilangSection() and the module editor are also
// rendered as STANDALONE SECTIONS (by their guards, and by any caller that embeds
// one), and those pages never run shell() — measured, multilang-tier-check went
// red with `ReferenceError: CitMoney is not defined` seven times over. Re-running
// the source is harmless (a pure IIFE assigned to a var), a missing dependency is
// not. Same rule generator/runtime.ts follows for the guest widget.
const MONEY_JS = readFileSync(
  new URL("../../assets/runtime/cit-money.js", import.meta.url),
  "utf8",
);

/**
 * Page frame. `opts.head` lands BEFORE the stylesheet (the admin's theme boot runs
 * there so the first paint is already dark when the owner chose dark); `opts.bodyClass`
 * replaces the inline surface background (the admin paints from --citui-bg).
 */
function shell(
  title: string,
  body: string,
  lang = "hu",
  opts: { readonly head?: string; readonly bodyClass?: string } = {},
): string {
  return (
    `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="robots" content="noindex">` +
    (opts.head ?? "") +
    `<link rel="preconnect" href="https://fonts.googleapis.com">` +
    `<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet">` +
    `<link rel="icon" href="/favicon.ico" type="image/svg+xml">` +
    `<link rel="stylesheet" href="/assets/ui/citui.css?v=${ASSET_V}"><title>${esc(title)}</title></head>` +
    (opts.bodyClass
      ? `<body class="${opts.bodyClass}">${body}</body></html>`
      : `<body style="background:var(--citui-surface)">${body}</body></html>`)
  );
}

/** The "B" lockup on the login / help pages (light card; follows the theme like the
 *  frame) — from the one brand source, src/ui/brand.ts (ADR-0236). */
const LOGO = lockup({ on: "themed", href: "/", cls: "citui-lockup--lg" });

/** The bare mark for the admin frame (ADR-0224). Here it stands next to the TENANT's
 *  name, not the word "Citoviso", so it stays an icon, not the letter C (owner,
 *  2026-09-26); the E4 variant follows the theme. */
const LOGO_MARK = markThemed(26);

// Icons come from the shared bespoke set (src/ui/icons.ts) — the admin renders the
// THIN variants (ADR-0224: colour only for meaning, no accent dot in the frame).

/** Admin design system lives in the central design core (ADR-0021 ①):
 *  /assets/ui/citui-admin.css (scoped .adm-*, token-driven on citui.css).
 *  No embedded stylesheet here — change the core, the admin follows. */
const ADM_STYLE = `<link rel="stylesheet" href="/assets/ui/citui-admin.css?v=${ASSET_V}">`;

/** ADR-0045 §J: contextual help on a card head. The data-kb-anchor is the coverage
 *  hook (kb-check --coverage): a section carrying it MUST have a KB entry. */
function helpLink(anchor: string, lang = "hu"): string {
  return (
    `<a class="adm-help" data-kb-anchor="${anchor}" href="/admin?tab=sugo&topic=${encodeURIComponent(anchor)}" ` +
    `title="${T(lang, "Súgó ehhez a részhez")}">${ic("help", 18)}</a>`
  );
}

/* ═══ ADR-0224 — the admin FRAME: theme boot, sidebar, top bar, bottom bar, drawer ═══
   Contract: assets/design-refs/tenant-admin/admin-linear/README.md ②③⑧⑨. */

/**
 * Runs in <head>, before the stylesheet: restores the owner's theme and rail choice
 * so the first paint is already right (no light flash on a dark page). The choice
 * lives in localStorage for now (README ⑧: account setting later).
 */
const THEME_BOOT =
  `<script>(function(){try{var d=document.documentElement,t=localStorage.getItem('citui-theme');` +
  `if(t==='dark'||t==='light')d.setAttribute('data-citui-theme',t);` +
  `if(localStorage.getItem('citui-admin-rail')==='1')d.classList.add('is-rail');}catch(e){}})();</script>`;

/**
 * ADR-0429 — a full-screen admin page (the first-login setup wizard): the admin's own
 * stylesheet and theme, without the frame (sidebar, top bar, bottom nav).
 */
export function adminFullscreenPage(title: string, body: string, lang: string): string {
  return shell(title, ADM_STYLE + body, lang, { head: THEME_BOOT, bodyClass: "adm-body" });
}

/** Short status word for the frame (the widgets keep the full, KB-quoted labels). */
function statusShort(status: string, lang: string): string {
  return status === "live"
    ? T(lang, "Élő")
    : status === "provisioned"
      ? T(lang, "Előnézet")
      : status === "trial_paused"
        ? T(lang, "Szünetel")
        : status === "suspended"
        ? T(lang, "Felfüggesztve")
        : status === "deactivated"
          ? T(lang, "Deaktiválva")
          : T(lang, "Vázlat");
}

interface NavCounts {
  readonly photos: number;
  readonly modules: number;
  readonly unread: number;
  /** ADR-0274 ①: requests WAITING FOR A DECISION (not „not yet seen"). */
  readonly pendingBookings: number;
  /** Module sub-list under „Modulok" (contract: design-refs/tenant-admin/module-subnav). */
  readonly subModules: readonly { readonly id: string; readonly label: string }[];
  /** Modules the owner has NOT bought — the shop's own predicate (module-subnav ⑨). */
  readonly buyModules: readonly { readonly id: string; readonly label: string }[];
  /** The module whose settings screen is open (`?m=`), or null. */
  readonly openModule: string | null;
  /** tervvaltas E: the plan the site runs („1. terv”) — only when there is another to switch to. */
  readonly lookN: number | null;
}

/** Count / badge cell for a nav item — the SAME rule on the sidebar, the drawer and
 *  the bottom bar, so no two places disagree about what is in the mailbox. */
function navMark(id: string, c: NavCounts, lang: string, counts = true): string {
  if (id === "uzenetek" && c.unread > 0)
    return `<span class="adm-bdg" aria-label="${esc(T(lang, "{n} olvasatlan üzenet", { n: c.unread }))}">${c.unread > 99 ? "99+" : c.unread}</span>`;
  if (id === "foglalasok" && c.pendingBookings > 0)
    return `<span class="adm-bdg" aria-label="${esc(T(lang, "{n} kérés vár döntésre", { n: c.pendingBookings }))}">${c.pendingBookings > 99 ? "99+" : c.pendingBookings}</span>`;
  if (!counts) return "";
  // tervvaltas E (contract ①): the Kinézet row names the plan the site runs.
  if (id === "kinezet" && c.lookN !== null) return `<span class="adm-nav__n">${esc(T(lang, "{n}. terv", { n: c.lookN }))}</span>`;
  if (id === "fotok" && c.photos > 0) return `<span class="adm-nav__n">${c.photos}</span>`;
  // module-subnav ⑤: one row, one unit — the badge counts the list right under it.
  if (id === "modulok" && c.subModules.length > 0) return `<span class="adm-nav__n">${c.subModules.length}</span>`;
  return "";
}

/** Grouped sidebar links (README ②): Az oldalam · Vendégek · Üzlet · Fiók. */
function sideNav(active: string, lang: string, c: NavCounts): string {
  let out = "";
  let group = "";
  for (const t of TABS(lang)) {
    if (t.group !== group) {
      group = t.group;
      const label = groupLabel(group, lang);
      if (label) out += `<div class="adm-nav__g">${esc(label)}</div>`;
    }
    const current = t.id === active && !(t.id === "modulok" && c.openModule);
    const link =
      `<a href="/admin?tab=${t.id}"${current ? ' class="is-active" aria-current="page"' : ""} title="${esc(t.label)}">` +
      `${ic(t.icon, 16)}<span>${esc(t.label)}</span>${navMark(t.id, c, lang)}</a>`;
    out += t.id === "modulok" ? moduleSubNav(link, active, lang, c, "side") : link;
  }
  return out;
}

/**
 * The owner's modules under „Modulok" (contract: design-refs/tenant-admin/module-subnav).
 * Open on the Modulok tab and on every module screen (server-side, so it holds without
 * JS), closed elsewhere. The chevron toggles for THIS page only — nothing is remembered,
 * so a click on „Modulok" always lands on an open list (the owner's ask, 2026-09-25).
 * `where`: the sidebar or the phone drawer — same list, same rule.
 */
// ⛔ Literal class names (not `${base}__mod`): the contract's anchors are grepped as written.
const SUBNAV_CLS = {
  side: { mod: "adm-nav__mod", sub: "adm-nav__sub" },
  drawer: { mod: "adm-menu__mod", sub: "adm-menu__sub" },
} as const;

function moduleSubNav(link: string, active: string, lang: string, c: NavCounts, where: keyof typeof SUBNAV_CLS): string {
  const cls = SUBNAV_CLS[where];
  if (c.subModules.length === 0 && c.buyModules.length === 0) return link;
  const open = active === "modulok";
  const own = c.subModules
    .map(
      (m) =>
        `<a href="/admin?tab=modulok&amp;m=${encodeURIComponent(m.id)}"${m.id === c.openModule ? ' class="is-active" aria-current="page"' : ""} title="${esc(m.label)}">` +
        `<span>${esc(m.label)}</span></a>`,
    )
    .join("");
  // module-subnav ⑨ (approved „A", 2026-09-26): what is still for sale, under its own
  // label, muted, with a buy mark. The row leads to the shop card — buying stays there.
  const buy = c.buyModules.length
    ? `<div class="adm-nav__buyh">${T(lang, "Még nem vette meg")} <span>· ${c.buyModules.length}</span></div>` +
      c.buyModules
        .map(
          (m) =>
            `<a href="/admin?tab=modulok#mod-${encodeURIComponent(m.id)}" class="is-buy" data-buy="${esc(m.id)}"` +
            ` title="${esc(T(lang, "{name} — még nem vette meg", { name: m.label }))}">` +
            `<span>${esc(m.label)}</span><i class="adm-nav__plus" aria-hidden="true">${ic("plus", 12)}</i></a>`,
        )
        .join("")
    : "";
  const items = own + buy;
  return (
    `<div class="${cls.mod}${open ? " is-open" : ""}${c.openModule ? " is-parent" : ""}" data-subnav>${link}` +
    `<button type="button" class="adm-nav__tg" data-subtg hidden aria-expanded="${open}" aria-label="${T(lang, "Modulok listája")}">${ic("chevron-down", 14)}</button></div>` +
    `<div class="${cls.sub}">${items}</div>`
  );
}

function groupLabel(group: string, lang: string): string {
  return group === "site"
    ? T(lang, "Az oldalam")
    : group === "guests"
      ? T(lang, "Vendégek")
      : group === "biz"
        ? T(lang, "Üzlet")
        : group === "acct"
          ? T(lang, "Fiók")
          : "";
}

/** The 4 main points + Menü on the phone (README ⑨). ⛔ Exactly five items. */
const BOTTOM_TABS = ["attekintes", "fotok", "foglalasok", "uzenetek"] as const;

function bottomNav(active: string, lang: string, c: NavCounts): string {
  const tabs = TABS(lang);
  const items = BOTTOM_TABS.map((id) => {
    const t = tabs.find((x) => x.id === id)!;
    return (
      `<a href="/admin?tab=${id}"${id === active ? ' class="is-active" aria-current="page"' : ""}>` +
      `${ic(t.icon, 20)}${esc(t.label)}${navMark(id, c, lang, false)}</a>`
    );
  });
  const menuActive = !(BOTTOM_TABS as readonly string[]).includes(active);
  items.push(
    `<a href="#adm-menu" data-drawer-open${menuActive ? ' class="is-active"' : ""}>${ic("menu", 20)}${T(lang, "Menü")}</a>`,
  );
  return `<nav class="adm-bnav" aria-label="${T(lang, "Fő menü")}">${items.join("")}</nav>`;
}

/**
 * The phone's left drawer (README ⑨): every group, the theme row, the slug and
 * Kilépés. Opens with ZERO JavaScript through `:target` (#adm-menu); with JS the
 * same links toggle a class so the URL keeps no hash.
 */
function drawer(active: string, lang: string, c: NavCounts, siteName: string, slug: string | null): string {
  let links = "";
  let group = "";
  for (const t of TABS(lang)) {
    if (t.group !== group) {
      group = t.group;
      const label = groupLabel(group, lang);
      if (label) links += `<div class="adm-menu__g">${esc(label)}</div>`;
    }
    const link =
      `<a href="/admin?tab=${t.id}"${t.id === active && !(t.id === "modulok" && c.openModule) ? ' class="is-active"' : ""}>` +
      `${ic(t.icon, 16)}${esc(t.label)}${navMark(t.id, c, lang, false)}</a>`;
    links += t.id === "modulok" ? moduleSubNav(link, active, lang, c, "drawer") : link;
  }
  return (
    `<div class="adm-drawer" id="adm-menu" role="dialog" aria-modal="true" aria-label="${T(lang, "Menü")}">` +
    `<a class="adm-drawer__veil" href="#" data-drawer-close aria-label="${T(lang, "Bezárás")}"></a>` +
    `<div class="adm-drawer__box"><div class="adm-drawer__h">${LOGO_MARK}<b>${esc(siteName)}</b>` +
    `<a class="adm-ib adm-ib--ghost" href="#" data-drawer-close aria-label="${T(lang, "Bezárás")}">${ic("close", 18)}</a></div>` +
    `<nav class="adm-menu">${links}` +
    `<div class="adm-menu__g">${T(lang, "Megjelenés")}</div>` +
    `<a href="#" class="adm-theme-row" data-theme-toggle hidden><span data-ic>${ic("moon", 16)}</span>` +
    `<span data-when="light">${T(lang, "Sötét mód")}</span><span data-when="dark" hidden>${T(lang, "Világos mód")}</span></a>` +
    `<div class="adm-menu__g">${esc(slug ?? "")}</div>` +
    `<a href="/logout">${ic("logout", 16)}${T(lang, "Kilépés")}</a></nav></div></div>`
  );
}

/**
 * Subscription card (README ④) — REAL data: cadence, the current cycle's bounds and
 * the module count. Annual: 12 segments, filled to the running month. Monthly: a
 * single meter for the running cycle (a 12-segment bar would claim a year that a
 * monthly account never committed to).
 */
function subscriptionCard(
  sum: SubscriptionSummary | null,
  activeModules: number,
  lang: string,
  mobile: boolean,
  now: Date = new Date(),
): string {
  if (!sum) return "";
  const start = new Date(`${sum.periodStart}T00:00:00`);
  const end = new Date(`${sum.periodEnd}T00:00:00`);
  const renews = formatDay(sum.periodEnd, lang);
  let meter: string;
  let line: string;
  if (sum.billingPeriod === "annual") {
    // `start` is a calendar day (periodStart); `now` is read on the accommodation's clock (ADR-0290).
    const z = partsIn(now, viewZone());
    let k = (z.year - start.getFullYear()) * 12 + (z.month - 1 - start.getMonth());
    if (z.day < start.getDate()) k -= 1;
    k = Math.min(12, Math.max(1, k + 1));
    line = sum.cancelAtPeriodEnd
      ? T(lang, "zárul {date}, nem terhelünk · {n} modul aktív", { date: renews, n: activeModules })
      : T(lang, "megújul {date} · {n} modul aktív · {k}. hónap a 12-ből", { date: renews, n: activeModules, k });
    meter = `<div class="adm-plan__bars">${Array.from({ length: 12 }, (_, i) => `<i${i < k ? ' class="on"' : ""}></i>`).join("")}</div>`;
  } else {
    const total = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86_400_000));
    const left = Math.max(0, Math.ceil((end.getTime() - now.getTime()) / 86_400_000));
    const pct = Math.min(100, Math.max(0, Math.round(((total - left) / total) * 100)));
    // Elek P-4: a cancelled subscription does not renew — the card says it closes.
    line = sum.cancelAtPeriodEnd
      ? T(lang, "zárul {date}, nem terhelünk · {n} modul aktív", { date: renews, n: activeModules })
      : T(lang, "megújul {date} · {n} modul aktív · még {d} nap", { date: renews, n: activeModules, d: left });
    meter = `<div class="adm-plan__meter"><i style="width:${pct}%"></i></div>`;
  }
  const title = sum.billingPeriod === "annual" ? T(lang, "Éves előfizetés") : T(lang, "Havi előfizetés");
  return (
    `<div class="adm-plan${mobile ? " adm-plan--m" : ""}" data-plan><b>${ic("card", 14)}${esc(title)}</b>` +
    `<small>${esc(line)}</small>${meter}` +
    `<a class="adm-btn adm-btn--sm" href="/admin?tab=modulok">${T(lang, "Modulok kezelése")}</a></div>`
  );
}

/** The frame's own behaviour: theme + rail toggles, the ← button, the drawer. */
const SHELL_SCRIPT = (lang: string): string =>
  `<script>(function(){var d=document.documentElement;` +
  `var ICO={sun:${jsonForScript(ic("sun", 16))},moon:${jsonForScript(ic("moon", 16))},col:${jsonForScript(ic("collapse", 14))},exp:${jsonForScript(ic("expand", 14))}};` +
  `function $$(s,r){return [].slice.call((r||document).querySelectorAll(s))}` +
  `function subnav(o){$$('[data-subnav]').forEach(function(w){w.classList.toggle('is-open',o);var b=w.querySelector('[data-subtg]');if(b)b.setAttribute('aria-expanded',o?'true':'false')})}` +
  `function theme(){return d.getAttribute('data-citui-theme')==='dark'?'dark':'light'}` +
  `function paint(){var t=theme();$$('[data-theme-toggle]').forEach(function(b){b.hidden=false;var i=b.querySelector('[data-ic]');if(i)i.innerHTML=t==='dark'?ICO.sun:ICO.moon;` +
  `$$('[data-when]',b).forEach(function(s){s.hidden=s.getAttribute('data-when')!==t})});` +
  `var r=document.querySelector('[data-rail]');if(r)r.innerHTML=d.classList.contains('is-rail')?ICO.exp:ICO.col}` +
  // ADR-0407 (Próba riport): the owner opening their own site is a signal — one beacon, the
  // link itself is untouched (no preventDefault, no redirect hop).
  `document.addEventListener('click',function(e){if(e.target.closest('[data-site-link]')){try{navigator.sendBeacon('/admin/activity')}catch(x){}}var b=e.target.closest('[data-theme-toggle]');if(b){e.preventDefault();var t=theme()==='dark'?'light':'dark';d.setAttribute('data-citui-theme',t);try{localStorage.setItem('citui-theme',t)}catch(x){}paint();return}` +
  `var rb=e.target.closest('[data-rail]');if(rb){e.preventDefault();d.classList.toggle('is-rail');try{localStorage.setItem('citui-admin-rail',d.classList.contains('is-rail')?'1':'0')}catch(x){}paint();return}` +
  `var tg=e.target.closest('[data-subtg]');if(tg){e.preventDefault();var o=!tg.parentNode.classList.contains('is-open');subnav(o);return}` +
  `var ml=e.target.closest('[data-subnav]>a');if(ml)subnav(true);` +
  `var bk=e.target.closest('[data-back]');if(bk&&history.length>1&&document.referrer.indexOf(location.origin+'/admin')===0){e.preventDefault();history.back();return}` +
  `var dr=document.getElementById('adm-menu');if(!dr)return;` +
  `if(e.target.closest('a[data-buy]'))dr.classList.remove('on');` +
  `if(e.target.closest('[data-drawer-open]')){e.preventDefault();dr.classList.add('on');return}` +
  `if(e.target.closest('[data-drawer-close]')){e.preventDefault();dr.classList.remove('on');if(location.hash==='#adm-menu')history.replaceState(null,'',location.pathname+location.search)}});` +
  `document.addEventListener('keydown',function(e){if(e.key==='Escape'){var dr=document.getElementById('adm-menu');if(dr)dr.classList.remove('on')}});` +
  `$$('[data-subtg]').forEach(function(b){b.hidden=false});` +
  `paint();})();</script>`;

/* ═══ ADR-0224 ③ — PHOTOS: drop bar, grid / list, hover actions, lightbox, selection ═══
   Contract: README ⑥⑦. Every mutation is a plain POST form (order / caption / units /
   delete / upload) so the tab works without JavaScript; the script adds drag-and-drop,
   the lightbox, selection + bulk delete, per-file upload progress and in-place captions. */

function orderForm(url: string, to: string, icon: string, title: string, disabled: boolean, cls = "adm-ib"): string {
  return (
    `<form method="POST" action="/admin/photos/order"><input type="hidden" name="url" value="${esc(url)}">` +
    `<input type="hidden" name="to" value="${to}"><button class="${cls}" title="${esc(title)}" aria-label="${esc(title)}"${disabled ? " disabled" : ""}>${icon}</button></form>`
  );
}

function deleteForm(url: string, lang: string, cls: string, label = ""): string {
  return (
    `<form method="POST" action="/admin/photos/delete" data-del><input type="hidden" name="url" value="${esc(url)}">` +
    `<button class="${cls}" title="${T(lang, "Törlés")}" aria-label="${T(lang, "Törlés")}">${ic("trash", 15)}${label}</button></form>`
  );
}

function captionForm(p: PhotoEdit, i: number, lang: string): string {
  return (
    `<form method="POST" action="/admin/photos/caption" class="adm-capf"><input type="hidden" name="url" value="${esc(p.url)}">` +
    `<input class="adm-cap" name="alt" maxlength="160" value="${esc(p.alt)}" placeholder="${T(lang, "Mi látszik a képen?")}" ` +
    `aria-label="${T(lang, "Képaláírás")}" data-cap="${i}"></form>`
  );
}

/** ADR-0044/d — ONE shared photo library: the owner ticks where a picture belongs.
 *  Only with several units; a single-unit owner must never meet the concept. */
function unitsForm(p: PhotoEdit, units: readonly { id: string; name: string }[], lang: string): string {
  if (units.length < 2) return "";
  return (
    `<form method="POST" action="/admin/photos/units"><input type="hidden" name="url" value="${esc(p.url)}">` +
    `<span class="adm-units__lbl">${T(lang, "Melyik szobához?")}</span>` +
    units
      .map(
        (u) =>
          `<label><input type="checkbox" name="unit" value="${esc(u.id)}"${(p.units ?? []).includes(u.id) ? " checked" : ""}> ${esc(u.name)}</label>`,
      )
      .join("") +
    `<button class="adm-btn adm-btn--sm" type="submit">${T(lang, "Mentés")}</button></form>`
  );
}

function photoTile(p: PhotoEdit, i: number, n: number, own: boolean, lang: string): string {
  const cover = i === 0;
  return (
    `<figure class="adm-t${cover ? " is-cover" : ""}" data-i="${i}" data-url="${esc(p.url)}" data-alt="${esc(p.alt)}" draggable="true">` +
    `<img src="${esc(p.url)}" alt="${esc(p.alt)}" loading="lazy" data-lb="${i}">` +
    (cover ? `<span class="adm-t__cover">${ic("starf", 11)}${T(lang, "Nyitókép")}</span>` : "") +
    `<span class="adm-t__n">${i + 1}</span>` +
    `<button type="button" class="adm-t__chk" data-sel="${i}" aria-label="${T(lang, "Kijelölés")}">${ic("check", 14)}</button>` +
    `<div class="adm-t__acts">` +
    orderForm(p.url, "cover", ic("star", 15), T(lang, "Legyen ez a nyitókép"), cover) +
    orderForm(p.url, "up", ic("back", 15), T(lang, "Előrébb"), i === 0) +
    orderForm(p.url, "down", ic("fwd", 15), T(lang, "Hátrébb"), i === n - 1) +
    (own ? deleteForm(p.url, lang, "adm-ib adm-ib--del") : "") +
    `</div></figure>`
  );
}

function photoRow(
  p: PhotoEdit,
  i: number,
  n: number,
  own: boolean,
  units: readonly { id: string; name: string }[],
  lang: string,
): string {
  const cover = i === 0;
  const multi = units.length > 1;
  return (
    `<div class="adm-r${cover ? " is-cover" : ""}${multi ? " has-units" : ""}" data-i="${i}" data-url="${esc(p.url)}" data-alt="${esc(p.alt)}" draggable="true">` +
    `<span class="adm-r__g" title="${T(lang, "Húzza a rendezéshez")}">${ic("grip", 16)}${i + 1}</span>` +
    `<button type="button" class="adm-r__chk" data-sel="${i}" aria-label="${T(lang, "Kijelölés")}">${ic("check", 14)}</button>` +
    `<span class="adm-r__img"><img src="${esc(p.url)}" alt="${esc(p.alt)}" loading="lazy" data-lb="${i}"></span>` +
    `<span class="adm-r__cap">${captionForm(p, i, lang)}<span class="adm-cap-saved" data-saved="${i}">${T(lang, "Mentve")}</span></span>` +
    `<span class="adm-r__acts">` +
    (cover
      ? `<span class="adm-covb is-on">${ic("starf", 12)}${T(lang, "Nyitókép")}</span>`
      : orderForm(p.url, "cover", `${ic("star", 12)}${T(lang, "Legyen nyitókép")}`, T(lang, "Legyen ez a nyitókép"), false, "adm-covb")) +
    `<span class="adm-tag adm-tag--mute">${own ? T(lang, "saját") : T(lang, "bemutató")}</span>` +
    orderForm(p.url, "up", ic("back", 15), T(lang, "Előrébb"), i === 0) +
    orderForm(p.url, "down", ic("fwd", 15), T(lang, "Hátrébb"), i === n - 1) +
    (own ? deleteForm(p.url, lang, "adm-ib adm-ib--del") : "") +
    `</span>` +
    (multi ? `<span class="adm-r__units">${unitsForm(p, units, lang)}</span>` : "") +
    `</div>`
  );
}

/** Photos tab (README ⑥⑦). `view` = grid | list (GET `v=`, remembered by the script). */
/**
 * ADR-0472 — the "Mozgó nyitókép" card (contract: design-refs/tenant-admin/terhatas-kapcsolo,
 * variant A). Live preview with the page's own runtime, the shared admin switch (adm-vis), saved
 * in place; while a new cover's map is made the card polls and the preview stays still.
 */
function heroMotionCard(st: HeroMotionState | null, lang: string): string {
  if (!st || st.kind === "unsupported") return "";
  const on = st.wanted;
  const pending = st.kind === "pending";
  const moving = on && !pending && Boolean(st.preview);
  const label = !on ? T(lang, "Álló kép") : pending ? T(lang, "Álló kép, amíg készül") : T(lang, "Így látják a vendégek");
  const stateLine = pending
    ? T(lang, "Új nyitókép: a térhatása készül, általában 1 percen belül kész. Addig álló kép látszik.")
    : on && st.skip === "small"
      ? T(lang, "Ez a nyitókép túl kicsi a mozgáshoz, ezért álló kép marad. Egy nagyobb fotóval mozogni fog.")
      : on && st.skip
        ? T(lang, "Ennél a nyitóképnél a mozgás nem érhető el, ezért álló kép marad.")
        : "";
  const depthAttrs = st.preview
    ? ` data-cit-depth="${esc(st.preview.depth)}" data-cit-depth-img="${esc(st.preview.img)}"`
    : "";
  const L = {
    on: T(lang, "Bekapcsolva"),
    off: T(lang, "Kikapcsolva"),
    saving: T(lang, "Mentés…"),
    savedOn: T(lang, "Mentve. Az oldalán a nyitókép most már mozog."),
    savedOnPending: T(lang, "Mentve. Amint elkészül, a nyitókép mozogni kezd."),
    savedOff: T(lang, "Mentve. Az oldalán a nyitókép most álló kép."),
    fail: T(lang, "Nem sikerült menteni. Próbálja újra."),
    ready: T(lang, "Elkészült, a nyitókép mozog."),
    readyOff: T(lang, "Elkészült. Bekapcsolhatja, ha szeretné."),
    pending: T(lang, "Új nyitókép: a térhatása készül, általában 1 percen belül kész. Addig álló kép látszik."),
    lblStill: T(lang, "Álló kép"),
    lblPending: T(lang, "Álló kép, amíg készül"),
    lblLive: T(lang, "Így látják a vendégek"),
  };
  return (
    `<div class="adm-card adm-hm" id="adm-hm" data-on="${on ? 1 : 0}" data-pending="${pending ? 1 : 0}">` +
    `<div class="adm-hm__prev" id="adm-hm-prev"><img src="${esc(st.cover)}" alt="${T(lang, "A nyitókép előnézete")}"${depthAttrs}${moving ? "" : ` data-still="1"`}>` +
    `<span class="adm-hm__lbl" id="adm-hm-lbl">${label}</span></div>` +
    `<div class="adm-hm__body"><h2>${T(lang, "Mozgó nyitókép")}</h2>` +
    `<p>${T(lang, "A nyitókép finoman, térhatással mozog, mintha a kamera lassan közelítene. A fotóhoz nem teszünk hozzá semmit, csak a saját képe mozog.")}</p>` +
    `<form method="POST" action="/admin/hero-motion" id="adm-hm-form"><input type="hidden" name="on" value="${on ? "0" : "1"}">` +
    `<button type="submit" class="adm-vis${on ? " is-on" : ""}" role="switch" aria-checked="${on ? "true" : "false"}" id="adm-hm-sw" aria-label="${T(lang, "Mozgó nyitókép")}">` +
    `<span class="adm-vis__t" aria-hidden="true"></span><span id="adm-hm-txt">${on ? L.on : L.off}</span></button></form>` +
    `<p class="adm-hm__state${pending ? " is-wait" : ""}" id="adm-hm-state" aria-live="polite">${stateLine}</p>` +
    `<p class="adm-hm__hint">${T(lang, "Akinek a telefonján a mozgás ki van kapcsolva, annak álló kép jelenik meg.")}</p></div></div>` +
    `<script>(function(){var L=${jsonForScript(L)},RT=${jsonForScript(depthHeroRuntime())};` +
    `var card=document.getElementById('adm-hm');if(!card)return;var form=document.getElementById('adm-hm-form'),sw=document.getElementById('adm-hm-sw'),txt=document.getElementById('adm-hm-txt'),st=document.getElementById('adm-hm-state'),lbl=document.getElementById('adm-hm-lbl'),prev=document.getElementById('adm-hm-prev'),img=prev.querySelector('img');` +
    `var started=false;function start(){if(started||!img.hasAttribute('data-cit-depth'))return;started=true;var s=document.createElement('script');s.textContent=RT;document.body.appendChild(s);}` +
    `function paint(){var on=card.dataset.on==='1',pend=card.dataset.pending==='1',c=prev.querySelector('canvas.cit-depth');if(on&&!pend)start();if(c)c.style.visibility=on&&!pend?'visible':'hidden';` +
    `sw.classList.toggle('is-on',on);sw.setAttribute('aria-checked',on?'true':'false');txt.textContent=on?L.on:L.off;form.elements.on.value=on?'0':'1';lbl.textContent=!on?L.lblStill:pend?L.lblPending:L.lblLive;}` +
    `function apply(state){if(!state||state.kind==='unsupported')return;card.dataset.on=state.wanted?'1':'0';card.dataset.pending=state.kind==='pending'?'1':'0';` +
    `if(state.preview&&!img.hasAttribute('data-cit-depth')){img.setAttribute('data-cit-depth',state.preview.depth);img.setAttribute('data-cit-depth-img',state.preview.img);}paint();if(state.kind==='pending')poll();}` +
    `var polling=false;function poll(){if(polling)return;polling=true;var n=0;(function tick(){if(++n>40){polling=false;return;}setTimeout(function(){fetch('/admin/hero-motion',{credentials:'same-origin'}).then(function(r){return r.json();}).then(function(j){var s=j&&j.state;if(s&&s.kind!=='pending'){polling=false;apply(s);st.className='adm-hm__state';st.textContent=s.wanted?L.ready:L.readyOff;}else tick();}).catch(tick);},3000);})();}` +
    `form.addEventListener('submit',function(e){if(!window.fetch)return;e.preventDefault();var want=form.elements.on.value;st.className='adm-hm__state';st.textContent=L.saving;` +
    `fetch('/admin/hero-motion',{method:'POST',credentials:'same-origin',headers:{'x-requested-with':'fetch','content-type':'application/x-www-form-urlencoded'},body:'on='+want}).then(function(r){return r.json();}).then(function(j){if(!j||!j.ok){st.textContent=L.fail;return;}apply(j.state);var s=j.state||{};st.textContent=!s.wanted?L.savedOff:s.kind==='pending'?L.savedOnPending:L.savedOn;if(s.kind==='pending')st.className='adm-hm__state is-wait';}).catch(function(){st.textContent=L.fail;});});` +
    `new MutationObserver(paint).observe(prev,{childList:true});paint();if(card.dataset.pending==='1')poll();})();</script>`
  );
}

function photosCard(
  content: NonNullable<AdminContent>,
  units: readonly { id: string; name: string }[] = [],
  lang = "hu",
  view: "grid" | "list" = "grid",
  heroMotion: HeroMotionState | null = null,
): string {
  const photos = content.photos ?? [];
  const own = content.usingOwnPhotos;
  const n = photos.length;
  const notice = own
    ? `<div class="adm-notice adm-notice--own">${ic("checkc", 18)}<span>${T(lang, "A saját fotói láthatók az oldalán.")} ${T(lang, "{n} / 24 kép a könyvtárban.", { n })}</span></div>`
    : // Owner's ruling 2026-10-02: the buyer DECLARED the photos at checkout (src/legal.ts),
      // so this bar may only offer, never demand or warn (own-photo-pressure-check).
      `<div class="adm-notice adm-notice--demo">${ic("photos", 18)}<span><b>${T(lang, "Ha szeretné, feltölthet saját képeket.")}</b> ${T(lang, "Az első saját feltöltés {b} a mostani {n} képet.", { b: `<b>${T(lang, "lecseréli")}</b>`, n })}</span></div>`;
  // README ⑦: the rules ARE /admin/photos's (ADR-0198) — the bar states them verbatim.
  const drop =
    `<div class="adm-drop" id="adm-drop"><b>${T(lang, "Húzza ide a fotóit")}</b>` +
    `<p>${T(lang, "JPEG, PNG vagy WEBP · max. 6 MB képenként · max. 12 egyszerre · könyvtár: {n} / 24", { n: own ? n : 0 })}</p>` +
    `<div class="adm-drop__acts"><label class="adm-btn adm-btn--p" for="adm-file">${ic("upload", 16)}${T(lang, "Fotók választása")}</label>` +
    `<label class="adm-btn adm-drop__cam" for="adm-file-cam">${ic("camera", 16)}${T(lang, "Fényképezés")}</label></div>` +
    `<div class="adm-prog" id="adm-prog" aria-live="polite"></div></div>`;
  const seg =
    `<span class="adm-seg" data-view-seg>` +
    `<a class="${view === "grid" ? "on" : ""}" href="/admin?tab=fotok&v=grid" data-view="grid">${ic("grid", 14)}${T(lang, "Rács")}</a>` +
    `<a class="${view === "list" ? "on" : ""}" href="/admin?tab=fotok&v=list" data-view="list">${ic("list", 14)}${T(lang, "Lista")}</a></span>`;
  const selBtns = own
    ? `<button type="button" class="adm-btn adm-btn--sm" data-selmode="1">${ic("select", 15)}${T(lang, "Kijelölés")}</button>` +
      `<button type="button" class="adm-btn adm-btn--sm" data-selmode="0" hidden>${T(lang, "Kész")}</button>`
    : "";
  const body = n
    ? `<div class="adm-pgrid">${photos.map((p, i) => photoTile(p, i, n, own, lang)).join("")}</div>` +
      `<div class="adm-rows">${photos.map((p, i) => photoRow(p, i, n, own, units, lang)).join("")}</div>`
    : `<p class="citui-hint">${T(lang, "Még nincs kép.")}</p>`;
  const bulk =
    `<div class="adm-bulk"><span data-selcount>${T(lang, "{n} kijelölve", { n: 0 })}</span><span class="adm-sp"></span>` +
    `<button type="button" class="adm-btn adm-btn--sm" data-selmode="0">${T(lang, "Mégse")}</button>` +
    `<button type="button" class="adm-btn adm-btn--sm adm-btn--danger" data-bulkdel disabled>${ic("trash", 15)}${T(lang, "Törlés")}</button></div>`;
  return (
    `<div class="adm-ph"><div class="adm-ph__row"><div><h1>${T(lang, "Fotók")}${helpLink("admin.photos", lang)}</h1>` +
    `<p>${T(lang, "{n} kép · az első a nyitókép · húzással rendezhető", { n })}</p></div></div></div>` +
    notice +
    heroMotionCard(heroMotion, lang) +
    `<div class="adm-photos" id="adm-photos" data-view="${view}" data-own="${own ? 1 : 0}" data-count="${n}">` +
    `<div class="adm-dropbar">${drop}</div>` +
    `<div class="adm-tb">${seg}<span class="adm-sp"></span>${selBtns}</div>` +
    body +
    bulk +
    `</div>` +
    // ⛔ README ⑥: no visible file field. Both inputs are hidden; the labels above open them.
    `<input type="file" id="adm-file" class="adm-file" accept="image/jpeg,image/png,image/webp" multiple hidden>` +
    `<input type="file" id="adm-file-cam" class="adm-file" accept="image/*" capture="environment" hidden>` +
    `<noscript><p class="citui-hint">${T(lang, "A feltöltéshez JavaScript kell; a sorrend, a képaláírás és a törlés e nélkül is működik.")}</p></noscript>` +
    `<div class="adm-pageover" id="adm-pageover">${T(lang, "Engedje el — feltöltjük")}</div>`
  );
}

/** Shared overlays (lightbox · dialog · toast) — rendered once per page. */
function overlaysHtml(): string {
  return (
    `<div class="adm-lb" id="adm-lb" role="dialog" aria-modal="true"></div>` +
    `<div class="adm-dlg" id="adm-dlg" role="alertdialog" aria-modal="true"></div>` +
    `<div class="adm-toast" id="adm-toast" role="status"></div>`
  );
}

// A FUNCTION of the reader's language (ADR-0067): the inline script's own
// user-visible messages are localized SERVER-side and interpolated in, so the
// browser never has to carry a second translation mechanism.
const PHOTO_SCRIPT = (lang = "hu"): string =>
  `<script>(function(){` +
  `var root=document.getElementById('adm-photos');` +
  `var ICO={alert:${jsonForScript(ic("alert", 18))},ok:${jsonForScript(ic("checkc", 18))},close:${jsonForScript(ic("close", 18))},` +
  `l:${jsonForScript(ic("back", 20))},r:${jsonForScript(ic("fwd", 20))},star:${jsonForScript(ic("star", 16))},starf:${jsonForScript(ic("starf", 16))},` +
  `trash:${jsonForScript(ic("trash", 16))},a16:${jsonForScript(ic("alert", 16))}};` +
  `var L={cover:${jsonForScript(T(lang, "Nyitókép"))},own:${jsonForScript(T(lang, "saját fotó"))},demo:${jsonForScript(T(lang, "bemutató kép"))},close:${jsonForScript(T(lang, "Bezárás"))},prev:${jsonForScript(T(lang, "Előző"))},next:${jsonForScript(T(lang, "Következő"))},` +
  `ph:${jsonForScript(T(lang, "Mi látszik a képen?"))},mkCover:${jsonForScript(T(lang, "Legyen ez a nyitókép"))},isCover:${jsonForScript(T(lang, "Ez a nyitókép"))},del:${jsonForScript(T(lang, "Törlés"))},cancel:${jsonForScript(T(lang, "Mégsem"))},` +
  `capSaved:${jsonForScript(T(lang, "Képaláírás mentve"))},capFail:${jsonForScript(T(lang, "Nem sikerült menteni a képaláírást."))},demoDel:${jsonForScript(T(lang, "A bemutató képeket nem kell törölnie — az első saját feltöltés lecseréli őket."))},` +
  `del1t:${jsonForScript(T(lang, "Fotó törlése"))},del1:${jsonForScript(T(lang, "A fotó lekerül az oldaláról. Ez nem vonható vissza."))},delNt:${jsonForScript(T(lang, "{n} fotó törlése"))},delN:${jsonForScript(T(lang, "A kijelölt {n} fotó lekerül az oldaláról. Ez nem vonható vissza."))},` +
  `selN:${jsonForScript(T(lang, "{n} kijelölve"))},batch:${jsonForScript(T(lang, "Egyszerre legfeljebb 12 képet tölthet fel; {n} kimaradt."))},notImg:${jsonForScript(T(lang, "nem kép (JPEG, PNG vagy WEBP kell)"))},` +
  `tooBig:${jsonForScript(T(lang, "túl nagy ({mb} MB, a határ 6 MB)"))},full:${jsonForScript(T(lang, "a könyvtár tele van (24 kép)"))},done:${jsonForScript(T(lang, "kész"))},upFail:${jsonForScript(T(lang, "a feltöltés nem sikerült"))},` +
  `upN:${jsonForScript(T(lang, "{n} fotó feltöltve"))},rejN:${jsonForScript(T(lang, " — {n} elutasítva"))},none:${jsonForScript(T(lang, "Egy kép sem került fel: {r}"))},allRej:${jsonForScript(T(lang, "minden fájl elutasítva"))}};` +
  `function $(s,r){return (r||document).querySelector(s)}function $$(s,r){return [].slice.call((r||document).querySelectorAll(s))}` +
  `function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}` +
  `function fmt(s,v){return s.replace(/\\{(\\w+)\\}/g,function(_,k){return v[k]})}` +
  `var toastT;function toast(m,bad){var t=$('#adm-toast');if(!t)return;t.className='adm-toast'+(bad?' bad':'');t.innerHTML=(bad?ICO.alert:ICO.ok)+'<span></span>';t.lastChild.textContent=m;` +
  `requestAnimationFrame(function(){t.classList.add('on')});clearTimeout(toastT);toastT=setTimeout(function(){t.classList.remove('on')},2600)}` +
  `function confirmDlg(title,text,ok,cb){var d=$('#adm-dlg');d.innerHTML='<div class="adm-dlg__box"><h3></h3><p></p><div class="adm-dlg__acts"><button type="button" class="adm-btn" data-no></button><button type="button" class="adm-btn adm-btn--danger" data-ok></button></div></div>';` +
  `$('h3',d).textContent=title;$('p',d).textContent=text;$('[data-no]',d).textContent=L.cancel;$('[data-ok]',d).textContent=ok;d.classList.add('on');` +
  `$('[data-no]',d).onclick=function(){d.classList.remove('on')};$('[data-ok]',d).onclick=function(){d.classList.remove('on');cb()};$('[data-ok]',d).focus()}` +
  `function post(action,fields){var f=document.createElement('form');f.method='POST';f.action=action;Object.keys(fields).forEach(function(k){[].concat(fields[k]).forEach(function(v){var i=document.createElement('input');i.type='hidden';i.name=k;i.value=v;f.appendChild(i)})});document.body.appendChild(f);f.submit()}` +
  // ── the photo list, read off the rendered tiles (one source: the server's order)
  `var P=[];$$('.adm-t[data-i], .adm-r[data-i], [data-lb-single]').forEach(function(el){var i=+el.getAttribute('data-i');if(!P[i])P[i]={url:el.getAttribute('data-url'),alt:el.getAttribute('data-alt')||''}});` +
  `var own=root?root.getAttribute('data-own')==='1':false;var lbIdx=-1;` +
  // ── lightbox
  `function renderLb(){var p=P[lbIdx];var lb=$('#adm-lb');if(!p){lb.classList.remove('on');return}` +
  `var units=root?$('.adm-r[data-i="'+lbIdx+'"] .adm-r__units'):null;` +
  `lb.innerHTML='<div class="adm-lb__top"><button type="button" class="adm-ib" data-lb-close aria-label="'+esc(L.close)+'">'+ICO.close+'</button><b>'+(lbIdx+1)+' / '+P.length+(lbIdx===0?' · '+esc(L.cover):'')+'</b><span class="adm-sp"></span><span class="adm-tag">'+esc(own?L.own:L.demo)+'</span></div>'+` +
  `'<div class="adm-lb__img">'+(P.length>1?'<button type="button" class="adm-lb__nav adm-lb__nav--l" data-lb-step="-1" aria-label="'+esc(L.prev)+'">'+ICO.l+'</button>':'')+'<img src="'+esc(p.url)+'" alt="'+esc(p.alt)+'">'+(P.length>1?'<button type="button" class="adm-lb__nav adm-lb__nav--r" data-lb-step="1" aria-label="'+esc(L.next)+'">'+ICO.r+'</button>':'')+'</div>'+` +
  `(root?'<div class="adm-lb__foot"><form method="POST" action="/admin/photos/caption" class="adm-capf adm-lb__capf"><input type="hidden" name="url" value="'+esc(p.url)+'"><input class="adm-cap" name="alt" maxlength="160" value="'+esc(p.alt)+'" placeholder="'+esc(L.ph)+'" data-cap="'+lbIdx+'"></form>'+` +
  `'<div class="adm-lb__acts">'+(lbIdx>0?'<form method="POST" action="/admin/photos/order"><input type="hidden" name="url" value="'+esc(p.url)+'"><input type="hidden" name="to" value="cover"><button class="adm-btn adm-btn--p">'+ICO.star+esc(L.mkCover)+'</button></form>':'<button type="button" class="adm-btn" disabled>'+ICO.starf+esc(L.isCover)+'</button>')+` +
  `(own?'<button type="button" class="adm-btn adm-btn--danger" data-lb-del>'+ICO.trash+esc(L.del)+'</button>':'')+'</div>'+(units?'<div class="adm-lb__units">'+units.innerHTML+'</div>':'')+'</div>':'');` +
  `lb.classList.add('on');bindCaps(lb)}` +
  `function openLb(i){lbIdx=i;renderLb()}function closeLb(){lbIdx=-1;$('#adm-lb').classList.remove('on')}function lbStep(d){lbIdx=(lbIdx+d+P.length)%P.length;renderLb()}` +
  `document.addEventListener('click',function(e){var t=e.target;var img=t.closest('[data-lb]');if(img&&!(root&&root.classList.contains('is-selmode'))){openLb(+img.getAttribute('data-lb'));return}` +
  `if(t.closest('[data-lb-close]'))return closeLb();var st=t.closest('[data-lb-step]');if(st)return lbStep(+st.getAttribute('data-lb-step'));` +
  `if(t.closest('[data-lb-del]'))return del([lbIdx]);` +
  `var s=t.closest('[data-sel]');if(s){toggleSel(+s.getAttribute('data-sel'));return}` +
  `var sm=t.closest('[data-selmode]');if(sm){setSelMode(sm.getAttribute('data-selmode')==='1');return}` +
  `if(t.closest('[data-bulkdel]')){del(Object.keys(sel).map(Number));return}` +
  `var v=t.closest('[data-view]');if(v&&v.closest('[data-view-seg]')){e.preventDefault();setView(v.getAttribute('data-view'));return}` +
  `var chk=t.closest('.is-selmode .adm-t, .is-selmode .adm-r');if(chk&&!t.closest('form,button,input,label')){toggleSel(+chk.getAttribute('data-i'))}});` +
  `document.addEventListener('keydown',function(e){if(lbIdx<0)return;if(e.key==='Escape')closeLb();if(e.key==='ArrowLeft')lbStep(-1);if(e.key==='ArrowRight')lbStep(1)});` +
  `if(!root)return;` +
  // ── selection + bulk delete (own photos only — the demo set has no delete at all)
  `var sel={};function setSelMode(v){root.classList.toggle('is-selmode',v);sel={};$$('.is-sel',root).forEach(function(x){x.classList.remove('is-sel')});$$('[data-selmode]',root).forEach(function(b){if(b.closest('.adm-bulk'))return;b.hidden=(b.getAttribute('data-selmode')==='1')===v});refreshSel()}` +
  `function toggleSel(i){if(!root.classList.contains('is-selmode'))setSelMode(true);if(sel[i])delete sel[i];else sel[i]=1;$$('[data-i="'+i+'"]',root).forEach(function(x){x.classList.toggle('is-sel',!!sel[i])});refreshSel()}` +
  `function refreshSel(){var n=Object.keys(sel).length;var c=$('[data-selcount]',root);if(c)c.textContent=fmt(L.selN,{n:n});var b=$('[data-bulkdel]',root);if(b)b.disabled=!n}` +
  `function del(idxs){if(!own){toast(L.demoDel,true);return}var n=idxs.length;confirmDlg(n>1?fmt(L.delNt,{n:n}):L.del1t,n>1?fmt(L.delN,{n:n}):L.del1,L.del,function(){post('/admin/photos/delete',{url:idxs.map(function(i){return P[i].url})})})}` +
  `$$('form[data-del]',root).forEach(function(f){f.addEventListener('submit',function(e){e.preventDefault();var i=+f.closest('[data-i]').getAttribute('data-i');del([i])})});` +
  // ── grid / list, remembered
  `function setView(v){root.setAttribute('data-view',v);$$('[data-view-seg] [data-view]',root).forEach(function(a){a.classList.toggle('on',a.getAttribute('data-view')===v)});try{localStorage.setItem('citui-admin-photos-view',v)}catch(x){}}` +
  `try{if(location.search.indexOf('v=')<0){var sv=localStorage.getItem('citui-admin-photos-view');if(sv==='list'||sv==='grid')setView(sv)}}catch(x){}` +
  // ── captions: Enter submits the form natively; a change saves in place
  `function bindCaps(scope){$$('.adm-capf',scope).forEach(function(f){if(f.dataset.bound)return;f.dataset.bound='1';var inp=$('.adm-cap',f);` +
  `function save(){fetch(f.action,{method:'POST',headers:{'X-Requested-With':'fetch','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(new FormData(f)).toString()}).then(function(r){if(!r.ok)throw 0;` +
  `var i=+inp.getAttribute('data-cap');if(P[i])P[i].alt=inp.value.slice(0,160);$$('[data-cap="'+i+'"]',document).forEach(function(o){if(o!==inp)o.value=inp.value});$$('[data-i="'+i+'"]',root).forEach(function(o){o.setAttribute('data-alt',inp.value)});` +
  `var s=$('[data-saved="'+i+'"]',root);if(s){s.classList.add('on');setTimeout(function(){s.classList.remove('on')},1400)}if(scope!==root)toast(L.capSaved)}).catch(function(){toast(L.capFail,true)})}` +
  `f.addEventListener('submit',function(e){e.preventDefault();save()});inp.addEventListener('change',save)})}bindCaps(root);` +
  // ── drag-and-drop reorder → POST /admin/photos/order (to = index)
  `var dragI=-1;$$('[data-i]',root).forEach(function(el){el.addEventListener('dragstart',function(e){if(root.classList.contains('is-selmode')){e.preventDefault();return}dragI=+el.getAttribute('data-i');el.classList.add('is-drag');e.dataTransfer.effectAllowed='move';try{e.dataTransfer.setData('text/plain',String(dragI))}catch(x){}});` +
  `el.addEventListener('dragend',function(){el.classList.remove('is-drag');$$('.is-over',root).forEach(function(x){x.classList.remove('is-over')})});` +
  `el.addEventListener('dragover',function(e){if(dragI<0)return;e.preventDefault();el.classList.add('is-over')});el.addEventListener('dragleave',function(){el.classList.remove('is-over')});` +
  `el.addEventListener('drop',function(e){if(dragI<0)return;e.preventDefault();e.stopPropagation();var to=+el.getAttribute('data-i');if(to!==dragI)post('/admin/photos/order',{url:P[dragI].url,to:String(to)});dragI=-1})});` +
  // ── upload: the browser mirrors /admin/photos's rules (ADR-0198), then sends ONE
  //    request per file so each row gets its own progress and its own refusal
  `var LIB=24,BATCH=12,BYTES=6000000;function mb(b){return (b/1e6).toFixed(1).replace('.',',')}` +
  `function read(f){return new Promise(function(res,rej){var r=new FileReader();r.onload=function(){res(r.result)};r.onerror=rej;r.readAsDataURL(f)})}` +
  // converted in the browser first (SHRINK_JS): the 6 MB cap is checked on what is SENT
  `${SHRINK_JS}` +
  `function send(f,row){return citShrink(f).then(function(b){if(b.size>BYTES)return fmt(L.tooBig,{mb:mb(b.size)});return read(b).then(function(d){return new Promise(function(res){var x=new XMLHttpRequest();x.open('POST','/admin/photos');x.setRequestHeader('Content-Type','application/json');` +
  `x.upload.onprogress=function(e){if(e.lengthComputable){var p=Math.round(e.loaded/e.total*100);$('i',row).style.width=p+'%';$('.st',row).textContent=p+'%'}};` +
  `x.onload=function(){var j=null;try{j=JSON.parse(x.responseText)}catch(e){}var err=j&&j.errors&&j.errors.length?j.errors[0].reason:(!j||!j.ok?L.upFail:'');res(err)};x.onerror=function(){res(L.upFail)};` +
  // a stalled request must not hold up the files queued behind it
  `x.timeout=120000;x.ontimeout=function(){res(L.upFail)};` +
  `x.send(JSON.stringify({images:[{dataUrl:d,alt:'',name:f.name}]}))})})})}` +
  `var busy=false;function ingest(files){files=[].slice.call(files||[]);if(!files.length||busy)return;busy=true;var prog=$('#adm-prog');prog.innerHTML='';var errors=[];` +
  `if(files.length>BATCH){errors.push(fmt(L.batch,{n:files.length-BATCH}));files=files.slice(0,BATCH)}var room=own?Math.max(0,LIB-P.length):LIB;var rows=[];` +
  `files.forEach(function(f){var okT=/^image\\/(jpeg|png|webp)$/.test(f.type),reason='';if(!okT)reason=L.notImg;else if(room<=0)reason=L.full;` +
  `var url=okT?URL.createObjectURL(f):'';var row=document.createElement('div');row.className='adm-prog__row'+(reason?' is-bad':'');` +
  `row.innerHTML=(url?'<img src="'+url+'" alt="">':'<span style="width:34px;display:inline-flex;justify-content:center">'+ICO.a16+'</span>')+'<span class="adm-prog__name"></span>'+(reason?'<span class="rs"></span>':'<span class="adm-prog__bar"><i></i></span><span class="st">0%</span>');` +
  `$('.adm-prog__name',row).textContent=f.name;if(reason)$('.rs',row).textContent=reason;prog.appendChild(row);if(reason)return;room--;rows.push({f:f,row:row})});` +
  `var done=0;(function next(k){if(k>=rows.length){finish();return}send(rows[k].f,rows[k].row).then(function(err){var row=rows[k].row;if(err){row.classList.add('is-bad');row.innerHTML=row.innerHTML.replace(/<span class="adm-prog__bar">.*$/,'');var s=document.createElement('span');s.textContent=err;row.appendChild(s)}else{row.classList.add('is-ok');$('i',row).style.width='100%';$('.st',row).textContent=L.done;done++}next(k+1)})})(0);` +
  `function finish(){busy=false;if(done){toast(fmt(L.upN,{n:done})+(done<files.length?fmt(L.rejN,{n:files.length-done}):''));setTimeout(function(){location.href='/admin?tab=fotok&saved=1'},1300)}` +
  `else{toast(fmt(L.none,{r:errors[0]||($('.is-bad .rs, .is-bad span:last-child',prog)||{}).textContent||L.allRej}),true)}}}` +
  `$$('.adm-file').forEach(function(i){i.addEventListener('change',function(){ingest(i.files);i.value=''})});` +
  `var drop=$('#adm-drop');['dragenter','dragover'].forEach(function(ev){drop.addEventListener(ev,function(e){e.preventDefault();drop.classList.add('is-over')})});['dragleave','drop'].forEach(function(ev){drop.addEventListener(ev,function(e){e.preventDefault();drop.classList.remove('is-over')})});` +
  `drop.addEventListener('drop',function(e){if(e.dataTransfer&&e.dataTransfer.files.length)ingest(e.dataTransfer.files)});` +
  `var over=$('#adm-pageover');function hasFiles(e){return e.dataTransfer&&[].slice.call(e.dataTransfer.types||[]).indexOf('Files')>=0}` +
  `['dragenter','dragover'].forEach(function(ev){document.addEventListener(ev,function(e){if(dragI>=0||!hasFiles(e))return;e.preventDefault();over.classList.add('on')})});` +
  `document.addEventListener('dragleave',function(e){if(!e.relatedTarget)over.classList.remove('on')});` +
  `document.addEventListener('drop',function(e){over.classList.remove('on');if(dragI>=0||!hasFiles(e))return;e.preventDefault();ingest(e.dataTransfer.files)});` +
  `})();</script>`;

/** Login page — enter username + password. */
export function loginPage(
  msg?: { text: string; kind: "info" | "bad" },
  consoleLoginUrl = "",
  lang = "hu",
  /** Where to land after login — already vetted by safeAdminNext(); null = the admin. */
  next: string | null = null,
  /** ADR-0593: the username pre-filled (the plan page's „Belépés” carries the letter's username). */
  username = "",
  /** Owner 2026-12-09: arrived from the plan page's free-trial button — say where the temporary password is,
   *  and offer to mail it now (the letters before 12-08 never carried one). */
  trial = false,
): string {
  const trialMode = trial && !!username;
  const note = msg
    ? `<p class="citui-hint" style="text-align:center;color:${msg.kind === "bad" ? "var(--citui-bad)" : "var(--citui-ok)"}">${esc(msg.text)}</p>`
    : "";
  const pwToggle =
    `<script>function citPwT(id,btn){var i=document.getElementById(id);` +
    // 3/10 (Elek HR: „mutat” on a Croatian login): both labels in the page's language.
    `var show=i.type==='password';i.type=show?'text':'password';btn.textContent=show?${jsonForScript(T(lang, "elrejt"))}:${jsonForScript(T(lang, "mutat"))};}</script>`;
  return shell(
    T(lang, "Ügyfél-belépés"),
    `${pwToggle}<div class="citui-container" style="max-width:420px;padding:64px 0">` +
      `<div style="text-align:center;margin-bottom:24px">${LOGO}</div>` +
      `<div class="citui-card">` +
      `<h1 style="font-size:1.5rem;text-align:center">${trialMode ? T(lang, "Ingyenes próba indítása") : T(lang, "Ügyfél-belépés")}</h1>` +
      `<p class="citui-hint" style="text-align:center;margin-bottom:18px">${
        trialMode
          ? T(lang, "A felhasználónevet és az ideiglenes jelszót abban a levélben küldtük, amelyben a tervet kapta.")
          : T(lang, "A honlapja kezeléséhez adja meg a felhasználónevét és a jelszavát.")
      }</p>` +
      `<form method="POST" action="/login">` +
      // ADR-0450: the page's language rides along, so a refusal (429 / wrong password)
      // answers in it. A Hungarian page carries no field — its markup is unchanged.
      (lang && lang !== DEFAULT_LANG ? `<input type="hidden" name="lang" value="${esc(lang)}">` : "") +
      // A mail link to one admin card: the path rides in `next`; the #card part never
      // reaches the server, so the page adds it from its own address before posting.
      (next
        ? `<input type="hidden" name="next" value="${esc(next)}">` +
          `<script>(function(){var h=location.hash;if(!/^#[A-Za-z0-9_-]{1,120}$/.test(h))return;` +
          `var i=document.querySelector('input[name="next"]');if(i&&i.value.indexOf("#")<0)i.value+=h})();</script>`
        : "") +
      `<div class="citui-field"><label class="citui-label" for="username">${T(lang, "Felhasználónév")}</label>` +
      `<input class="citui-input" id="username" name="username" required autocapitalize="none" autocorrect="off"${username ? ` value="${esc(username)}"` : " autofocus"} placeholder="${esc(T(lang, "pl. {p}", { p: "napfeny-panzio" }))}"></div>` +
      `<div class="citui-field"><label class="citui-label" for="password">${T(lang, "Jelszó")}</label>` +
      `<div style="display:flex;gap:8px;align-items:center">` +
      `<input class="citui-input" id="password" name="password" type="password" required${username ? " autofocus" : ""} placeholder="${T(lang, "a jelszava")}" style="flex:1">` +
      `<button type="button" class="citui-btn citui-btn--ghost citui-btn--sm" onclick="citPwT('password',this)">${T(lang, "mutat")}</button></div></div>` +
      `<button class="citui-btn citui-btn--primary" type="submit" style="width:100%">${T(lang, "Belépés")}</button>` +
      `</form>${note}` +
      (trialMode
        ? `<form method="POST" action="/login/help" style="margin-top:12px">` +
          (lang && lang !== DEFAULT_LANG ? `<input type="hidden" name="lang" value="${esc(lang)}">` : "") +
          `<input type="hidden" name="identifier" value="${esc(username)}">` +
          `<button class="citui-btn citui-btn--ghost" type="submit" style="width:100%">${T(lang, "Nincs meg a jelszó? Elküldjük most")}</button></form>`
        : "") +
      `<p class="citui-hint" style="text-align:center;margin-top:16px"><a href="/login/help${lang && lang !== DEFAULT_LANG ? `?lang=${esc(lang)}` : ""}">${T(lang, "Elfelejtett jelszó?")}</a> · <a href="/">${T(lang, "Vissza a főoldalra")}</a></p>` +
      `</div>` +
      (consoleLoginUrl
        ? `<p class="citui-hint" style="text-align:center;margin-top:14px">${T(lang, "Citoviso-munkatárs?")} <a href="${esc(consoleLoginUrl)}">${T(lang, "Belépés a belső konzolba ▸")}</a></p>`
        : "") +
      `</div>`,
    lang,
  );
}

/**
 * Owner finding 2026-10-15 ([TESZT] Matróz): after closing the admin window the owner did not
 * know where to log in again. Every page of the password-link flow names the login address —
 * a framed box, so it reads as "write this down", not as one more hint line.
 */
function loginAddressBox(lang: string, username?: string): string {
  const url = tenantLoginUrl(lang);
  return (
    `<div style="margin:16px 0 4px;padding:12px 14px;border:1px solid var(--citui-line);border-radius:var(--citui-radius);` +
    `background:var(--citui-surface-2);text-align:left" data-login-address>` +
    (username
      ? `<div class="citui-hint" style="margin:0">${T(lang, "Felhasználónév")}: <b>${esc(username)}</b></div>`
      : "") +
    `<div class="citui-hint" style="margin:0">${T(lang, "Belépés később is itt:")} ` +
    `<a href="${esc(url)}" style="font-weight:600">${esc(loginAddressLabel(url))}</a></div>` +
    `<div class="citui-hint" style="margin:4px 0 0">${T(lang, "Érdemes elmenteni a könyvjelzők közé.")}</div>` +
    `</div>`
  );
}

/**
 * Elek T-3 (owner-approved 2026-10-02, B; contract: design-refs/tenant-admin/password-link):
 * the owner SETS their password through a one-time link — the credentials mail no
 * longer carries one. ⛔ The GET of this page spends nothing; only the POST does.
 */
export function setPasswordPage(
  v: { readonly token: string; readonly username: string; readonly siteName: string },
  lang = "hu",
  error: "short" | "mismatch" | null = null,
): string {
  const err =
    error === "short"
      ? T(lang, "Legalább 8 karakter.")
      : error === "mismatch"
        ? T(lang, "A két jelszó nem egyezik.")
        : "";
  return shell(
    T(lang, "Jelszó beállítása"),
    `<div class="citui-container" style="max-width:420px;padding:64px 0">` +
      `<div style="text-align:center;margin-bottom:24px">${LOGO}</div>` +
      `<div class="citui-card">` +
      `<h1 style="font-size:1.4rem">${T(lang, "Jelszó beállítása")}</h1>` +
      `<p class="citui-hint">${T(lang, "Fiók:")} <b>${esc(v.username)}</b> · ${esc(v.siteName)}</p>` +
      `<p class="citui-hint">${T(lang, "Később itt léphet be:")} <b>${esc(loginAddressLabel(tenantLoginUrl(lang)))}</b></p>` +
      `<form method="POST" action="/login/jelszo/${esc(v.token)}" data-pwset>` +
      `<div class="citui-field"><label class="citui-label" for="pw1">${T(lang, "Új jelszó")}</label>` +
      `<input class="citui-input" id="pw1" name="password" type="password" required minlength="8" autocomplete="new-password"></div>` +
      `<div class="citui-field"><label class="citui-label" for="pw2">${T(lang, "Új jelszó még egyszer")}</label>` +
      `<input class="citui-input" id="pw2" name="password2" type="password" required minlength="8" autocomplete="new-password"></div>` +
      `<label class="citui-hint" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-pwshow> ${T(lang, "Jelszó megjelenítése")}</label>` +
      (err ? `<p class="citui-hint" role="alert" style="color:var(--citui-bad)">${esc(err)}</p>` : "") +
      `<button class="citui-btn citui-btn--primary" type="submit" style="width:100%;margin-top:10px">${T(lang, "Beállítom és belépek")}</button>` +
      `</form>` +
      `<p class="citui-hint" style="margin-top:12px">${T(lang, "Legalább 8 karakter. Egy hosszabb mondat is jó (pl. „kilátás a balatonra 2026”).")}</p>` +
      `</div></div>` +
      `<script>(function(){var c=document.querySelector("[data-pwshow]");if(!c)return;c.addEventListener("change",function(){` +
      `["pw1","pw2"].forEach(function(id){var i=document.getElementById(id);if(i)i.type=c.checked?"text":"password"})})})();</script>`,
    lang,
  );
}

/** The first-login screen's input and its refusals (ADR-0593). */
export interface FirstLoginView {
  readonly ticket: string;
  readonly siteName: string;
  readonly days: number;
  /** The subdomain field's value (the suggestion, or what was posted). */
  readonly sub: string;
  readonly name: string;
  readonly phone: string;
  readonly phoneRequired: boolean;
  readonly email: string;
  /** The country's click-wrap sentence (legal pack) the „Indítsa el” button accepts. */
  readonly clickwrap: string;
}
export type FirstLoginErrors = Partial<Record<"sub" | "password" | "name" | "phone" | "terms" | "start", string>>;

/** The owner's responsibility sentence on the first-login tick (owner 2026-12-08), stamped after the click-wrap. */
export function firstLoginResponsibility(lang: string): string {
  return T(lang, "Kijelentem, hogy a szállás az enyém, és a honlapon megjelenő tartalomért (adatok, árak, képek) és annak módosításáért én felelek.");
}

/**
 * ADR-0593 (owner 2026-12-08) — the FIRST LOGIN with the letter's temporary password: ONE screen with
 * the subdomain (suggested: name + town, with the Google note), the owner's own password and the tick;
 * „Indítsa el” starts the trial, the site goes live on the chosen address and the owner is in.
 */
export function firstLoginPage(v: FirstLoginView, lang = "hu", errors: FirstLoginErrors = {}): string {
  const err = (k: keyof FirstLoginErrors): string =>
    errors[k] ? `<p class="citui-hint" role="alert" style="color:var(--citui-bad);margin:4px 0 0">${esc(errors[k]!)}</p>` : "";
  return shell(
    T(lang, "Az ingyenes próba indítása"),
    `<div class="citui-container" style="max-width:480px;padding:48px 0">` +
      `<div style="text-align:center;margin-bottom:24px">${LOGO}</div>` +
      `<div class="citui-card">` +
      `<h1 style="font-size:1.4rem">${T(lang, "Üdvözöljük!")}</h1>` +
      `<p class="citui-hint">${T(lang, "Még egy lépés, és {art} {name} honlapja {days} napig ingyen az Öné: adja meg az oldal címét és a saját jelszavát.", { art: huArticleLower(v.siteName), name: esc(v.siteName), days: v.days })}</p>` +
      err("start") +
      `<form method="POST" action="/login/elso/${esc(v.ticket)}" data-first-login>` +
      `<div class="citui-field"><label class="citui-label" for="fl-sub">${T(lang, "A honlap címe")}</label>` +
      `<div style="display:flex;align-items:center;gap:6px"><input class="citui-input" id="fl-sub" name="sub" required minlength="3" maxlength="40" ` +
      `autocapitalize="none" autocorrect="off" spellcheck="false" value="${esc(v.sub)}" style="flex:1">` +
      `<span class="citui-hint" style="margin:0;white-space:nowrap">.citoviso.com</span></div>` +
      `<p class="citui-hint" style="margin:6px 0 0">${T(lang, "Javasoljuk, hogy a cím a szállás nevét és a települést tartalmazza: így a Google a „szállásnév + település” keresésre könnyebben az Ön oldalát mutatja.")}</p>` +
      err("sub") +
      `</div>` +
      `<div class="citui-field"><label class="citui-label" for="fl-name">${T(lang, "Az Ön neve")}</label>` +
      `<input class="citui-input" id="fl-name" name="name" required autocomplete="name" value="${esc(v.name)}">${err("name")}</div>` +
      `<div class="citui-field"><label class="citui-label" for="fl-phone">${v.phoneRequired ? T(lang, "Telefonszám") : T(lang, "Telefonszám (nem kötelező)")}</label>` +
      `<input class="citui-input" id="fl-phone" name="phone" type="tel" autocomplete="tel"${v.phoneRequired ? " required" : ""} value="${esc(v.phone)}">${err("phone")}</div>` +
      `<div class="citui-field"><label class="citui-label" for="fl-pw1">${T(lang, "Saját jelszó")}</label>` +
      `<input class="citui-input" id="fl-pw1" name="password" type="password" required minlength="8" autocomplete="new-password"></div>` +
      `<div class="citui-field"><label class="citui-label" for="fl-pw2">${T(lang, "Saját jelszó még egyszer")}</label>` +
      `<input class="citui-input" id="fl-pw2" name="password2" type="password" required minlength="8" autocomplete="new-password">` +
      `<label class="citui-hint" style="display:flex;gap:6px;align-items:center;margin-top:6px"><input type="checkbox" data-pwshow> ${T(lang, "Jelszó megjelenítése")}</label>` +
      `<p class="citui-hint" style="margin:4px 0 0">${T(lang, "Legalább 8 karakter. A levélben kapott jelszó ezután már nem érvényes, csak ez.")}</p>` +
      err("password") +
      `</div>` +
      `<p class="citui-hint">${T(lang, "Belépés később: {url}, az e-mail címével ({email}) és ezzel a jelszóval.", { url: esc(loginAddressLabel(tenantLoginUrl(lang))), email: esc(v.email) })}</p>` +
      `<p class="citui-hint" style="padding:10px 12px;border-radius:var(--citui-radius);background:var(--citui-surface-2)">${T(lang, "Az oldalon mintaadatok is lehetnek (árak, szobák, szövegek): belépés után nézze át és javítsa őket.")}</p>` +
      `<label class="citui-hint" style="display:flex;gap:8px;align-items:flex-start;margin-top:12px"><input type="checkbox" name="terms" value="1" required style="margin-top:3px"> ` +
      `<span>${esc(firstLoginResponsibility(lang))} ${esc(v.clickwrap)}</span></label>` +
      err("terms") +
      `<button class="citui-btn citui-btn--primary" type="submit" style="width:100%;margin-top:14px">${T(lang, "Indítsa el")}</button>` +
      `</form>` +
      `</div></div>` +
      `<script>(function(){var c=document.querySelector("[data-pwshow]");if(c)c.addEventListener("change",function(){` +
      `["fl-pw1","fl-pw2"].forEach(function(id){var i=document.getElementById(id);if(i)i.type=c.checked?"text":"password"})});` +
      // The subdomain as the server will normalize it (domains.ts slugify): lower case, no accents, dashes.
      `var s=document.getElementById("fl-sub");if(s)s.addEventListener("change",function(){s.value=s.value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,40)})})();</script>`,
    lang,
  );
}

/**
 * After a successful set: the session is live, every older one ended. The "older
 * logins ended" line only on a CHANGE — on the very first set there were none, and
 * the sentence read as "were we hacked?" (Elek 10-12 N4).
 */
export function passwordSetDonePage(lang = "hu", firstSet = false, username?: string): string {
  return shell(
    T(lang, "Jelszó beállítva"),
    `<div class="citui-container" style="max-width:420px;padding:64px 0;text-align:center">` +
      `<div style="margin-bottom:24px">${LOGO}</div>` +
      `<div class="citui-card"><h1 style="font-size:1.4rem">${T(lang, "Kész — beléptetjük")}</h1>` +
      `<p class="citui-hint">${T(lang, "A jelszava beállítva. Mostantól a felhasználónevével és ezzel a jelszóval léphet be.")}</p>` +
      (firstSet ? "" : `<p class="citui-hint">${T(lang, "Biztonsági okból a korábban megnyitott belépések megszűntek.")}</p>`) +
      loginAddressBox(lang, username) +
      `<p class="citui-hint" data-pw-autogo>${T(lang, "Pár másodperc múlva magától továbblépünk a szerkesztőbe.")}</p>` +
      `<p style="margin-top:14px"><a class="citui-btn citui-btn--primary" href="/admin?elso=1">${T(lang, "Tovább a szerkesztőbe")}</a></p>` +
      `</div></div>` +
      // Elek3 A7 / Elek 10-11 A5: „beléptetjük” must be what happens — the session is already
      // live, so the page goes on by itself after a moment to read, and SAYS so (a reader who
      // saw only a button took it for one more required click). The meta refresh carries it
      // without JS too; the script is the faster path; the button is for the impatient.
      // 2026-10-15: 8 s, not 2.5 — the page now carries the login address to note down, and
      // 2.5 s was too short to read it (the owner closed the admin and could not come back).
      `<meta http-equiv="refresh" content="9;url=/admin">` +
      `<script>setTimeout(function(){location.replace("/admin")},8000);</script>`,
    lang,
  );
}

/** A used / expired / unknown link — one honest page, one way on. */
export function passwordLinkDeadPage(lang = "hu"): string {
  return shell(
    T(lang, "Ez a link már nem érvényes"),
    `<div class="citui-container" style="max-width:420px;padding:64px 0;text-align:center">` +
      `<div style="margin-bottom:24px">${LOGO}</div>` +
      `<div class="citui-card"><h1 style="font-size:1.4rem">${T(lang, "Ez a link már nem érvényes")}</h1>` +
      `<p class="citui-hint">${T(lang, "A jelszó-beállító link lejárt, vagy már felhasználták. Biztonsági okból minden link csak egyszer használható.")}</p>` +
      // 2026-10-15: most readers of this page ALREADY set their password (the link is single-use)
      // and are looking for the way back in — the login is the first way on, a new link the second.
      `<p class="citui-hint">${T(lang, "Ha a jelszavát már beállította, a felhasználónevével és a jelszavával itt léphet be.")}</p>` +
      loginAddressBox(lang) +
      `<p style="margin-top:14px"><a class="citui-btn citui-btn--primary" href="${esc(tenantLoginUrl(lang))}">${T(lang, "Belépés")}</a></p>` +
      `<p style="margin-top:8px"><a class="citui-btn citui-btn--ghost" href="/login/help">${T(lang, "Új linket kérek")}</a></p>` +
      `</div></div>`,
    lang,
  );
}

/** "Elfelejtett jelszó?" — the request form (replaces the old "write to us" page). */
export function forgotPasswordPage(lang = "hu", error = false): string {
  return shell(
    T(lang, "Elfelejtett jelszó"),
    `<div class="citui-container" style="max-width:420px;padding:64px 0">` +
      `<div style="text-align:center;margin-bottom:24px">${LOGO}</div>` +
      `<div class="citui-card"><h1 style="font-size:1.4rem">${T(lang, "Elfelejtett jelszó")}</h1>` +
      `<p class="citui-hint">${T(lang, "Írja be a felhasználónevét vagy a fiókhoz tartozó e-mail címet. Küldünk egy linket, amellyel új jelszót állíthat be.")}</p>` +
      `<form method="POST" action="/login/help">` +
      `<div class="citui-field"><label class="citui-label" for="ident">${T(lang, "Felhasználónév vagy e-mail")}</label>` +
      `<input class="citui-input" id="ident" name="identifier" required autocapitalize="none" autocorrect="off" autocomplete="username"></div>` +
      (error ? `<p class="citui-hint" role="alert" style="color:var(--citui-bad)">${T(lang, "Írja be a felhasználónevet vagy az e-mail címet.")}</p>` : "") +
      `<button class="citui-btn citui-btn--primary" type="submit" style="width:100%">${T(lang, "Küldjék a linket")}</button>` +
      `</form>` +
      `<p class="citui-hint" style="margin-top:14px"><a href="/login">${T(lang, "← Vissza a belépéshez")}</a></p>` +
      `</div></div>`,
    lang,
  );
}

/** The same answer whether or not the account exists (no enumeration). */
export function forgotPasswordSentPage(supportEmail: string, lang = "hu"): string {
  return shell(
    T(lang, "Ha van ilyen fiók, elküldtük"),
    `<div class="citui-container" style="max-width:420px;padding:64px 0">` +
      `<div style="text-align:center;margin-bottom:24px">${LOGO}</div>` +
      `<div class="citui-card"><h1 style="font-size:1.4rem">${T(lang, "Ha van ilyen fiók, elküldtük")}</h1>` +
      `<p class="citui-hint">${T(lang, "Ha a megadott adat egy fiókhoz tartozik, néhány percen belül levelet kap a fiók e-mail címére. A levélben lévő link 7 napig érvényes, egyszer használható.")}</p>` +
      (supportEmail
        ? `<p class="citui-hint">${T(lang, "Nem jött meg? Nézze meg a levélszemét mappát is, vagy írjon nekünk:")} <a href="mailto:${esc(supportEmail)}">${esc(supportEmail)}</a></p>`
        : "") +
      `<p style="margin-top:14px"><a class="citui-btn citui-btn--primary" href="/login">${T(lang, "← Vissza a belépéshez")}</a></p>` +
      `</div></div>`,
    lang,
  );
}

/** After requesting a link. */
export function linkSentPage(lang = "hu"): string {
  return shell(
    T(lang, "Link elküldve"),
    `<div class="citui-container" style="max-width:420px;padding:64px 0;text-align:center">` +
      `<div style="margin-bottom:24px">${LOGO}</div>` +
      `<div class="citui-card"><h1 style="font-size:1.4rem">${T(lang, "Elküldtük a belépő linket")}</h1>` +
      `<p class="citui-hint">${T(lang, "Ha van fiók ezzel az e-mail-címmel, perceken belül megérkezik a belépő link. A link 30 percig érvényes.")}</p></div></div>`,
    lang,
  );
}

export function verifyErrorPage(lang = "hu"): string {
  return shell(
    T(lang, "Érvénytelen link"),
    `<div class="citui-container" style="max-width:420px;padding:64px 0;text-align:center">` +
      `<div class="citui-card"><h1 style="font-size:1.4rem">${T(lang, "A link érvénytelen vagy lejárt")}</h1>` +
      `<p class="citui-hint">${T(lang, "Kérj egy új belépő linket.")}</p>` +
      `<p><a class="citui-btn citui-btn--primary" href="/login">${T(lang, "Új link kérése")}</a></p></div></div>`,
    lang,
  );
}

/** ADR-0080: what POST /admin/modules just applied (flash from redirect params). */
export interface ModuleAppliedFlash {
  readonly added: string[];
  readonly cancelled: string[];
  readonly other: string[];
  /** ADR-0113: modules the instant MIT charge just paid for and switched on. */
  readonly charged?: string[];
  /** The amount that charge took (HUF), for the banner's honesty. */
  readonly chargedAmount?: number;
  /**
   * ADR-0205: the undiscounted total and the coupon percent, so the banner can SHOW
   * the derivation instead of only the end figure. Both 0 when no coupon applied —
   * the banner then says nothing about discounts rather than printing „−0 Ft".
   */
  readonly chargedListPrice?: number;
  readonly chargedOfferPercent?: number;
  /** Elek F-3: which offer it was — named via offerLabel. Absent/coupon = the
   *  welcome coupon, the only purchase-scope offer minted automatically. */
  readonly chargedOfferKind?: "outreach" | "escalation" | "coupon" | "campaign" | "trial" | null;
  /** ADR-0113: the MIT charge is in flight — the callback will activate. */
  readonly chargePending?: boolean;
  /** ADR-0094 ④: the change was refused — it would sink below the domain
   *  commitment's package floor (monthly, HUF). */
  readonly floorBlockedAt?: number | null;
  /** ADR-0119 ⑥: a NEW module could not be added because the site is suspended
   *  for non-payment. Cancellations in the same submit DID go through. */
  readonly frozenBlocked?: boolean;
  /** 0126: the show/hide switch just applied — which module, and is it now shown. */
  readonly visibility?: { readonly id: string; readonly shown: boolean };
  /**
   * The stored card was DECLINED: nothing was charged and these modules did NOT
   * switch on. Empty/absent on every other path — its presence IS the signal.
   */
  readonly payFailedModules?: string[];
  /**
   * The freshly minted pay-link for that same purchase, so the banner can offer a
   * real, clickable exit (charge-retry-note-check ②/③ — a named exit must exist).
   * Null when it could not be minted; the banner then names no exit at all rather
   * than pointing at nothing.
   */
  readonly payFailedUrl?: string | null;
  /** ADR-0515: a 7-day module try just started — these modules are on (with their requirements). */
  readonly tryStarted?: string[];
  /** ADR-0515: „Kikapcsolom most” — these tried modules went off, nothing charged. */
  readonly tryStopped?: string[];
  /** ADR-0515: the try was refused, and why (closed list — see moduleTry.ts). */
  readonly tryRefused?: { readonly reason: string; readonly module: string | null };
}

/** ADR-0094 ② (approved plan B): how the danger zone must behave under a domain
 *  commitment — cancel routes through the interposed settlement page. */
export interface DomainSettleState {
  /** A commitment is running: the cancel button LINKS to the settlement page. */
  readonly commitmentActive: boolean;
  /** A recorded settlement is already PAID: resume is no longer offered. */
  readonly settlementPaid: boolean;
}

/**
 * Modules + subscription (ADR-0080, the approved B plan — the contract lives at
 * assets/design-refs/console/modules-billing/README.md):
 *   • subscription card on top: renewal day, current fee, NEXT invoice (live);
 *   • switches only PROPOSE — a sticky plan bar collects the diffs, states each
 *     consequence, shows the new total AND the delta, and applies on ONE button;
 *   • cancelled module: stays live until the paid period end, rejoin is free;
 *   • payment-state banners (past_due/frozen) with the pay-link;
 *   • whole-subscription cancel in a two-step danger zone (<details> = no-JS safe).
 */
/** Thousand-separated HUF; toLocaleString is unreliable without full ICU on the server. */
// One rule for every amount (text/money.ts, ADR-0162). A parallel thread hoisted
// this out of the page builders on the same day — same instinct, one level short:
// the grouping was still hand-rolled here, and the "Ft" was still hard-coded onto
// whatever currency arrived.
// ⛔ ADR-0443 — FELÜLET-KÖR (ADR-0437 ⑤ sorrend, 2. lépés): the tenant-admin views still
// write in the HOME region's currency. The money path itself (orders, renewals, upsell,
// multilang, module change) prices in the tenant's own region; these screens follow in the
// next round. No non-HU tenant can exist before then — the market gate (ADR-0111) keeps
// every foreign market closed until the owner opens it.
// ⭐ ADR-0450 (ország-réteg 3/2, felület-kör): every amount on these screens is written in the
// TENANT's own currency — the one its data object carries (TenantModuleView.currency,
// SubscriptionAdminData.currency, …, all from regionOfTenant). Amounts are minor units
// (ADR-0443), so formatMinor; for HUF that is byte-for-byte the old formatMoney. A fixture
// without a currency is the HU region's (HUF), which is what every screen printed before.
const viewCurrency = (currency: string | null | undefined): string => currency || getCurrency(HU_PRICING_REGION);
// The reader's language decides the SIGN: a Hungarian reads "Ft" / "49,50 CZK", a Czech "49,50 Kč".
const moneyIn = (currency: string | null | undefined, lang = DEFAULT_LANG) => (n: number) => formatMinor(n, viewCurrency(currency), lang);
const subRegion = (sub: { readonly region?: string } | null | undefined) => sub?.region ?? HU_PRICING_REGION;

/** Whole days from today (Budapest, our billing calendar) to an ISO date — never negative. */
function daysUntil(iso: string): number {
  const day = 86_400_000;
  const target = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(target)) return 0;
  // Our billing calendar (platform, ADR-0290): the freeze/close days are Budapest days.
  const t = budapestIsoDay(new Date());
  const today = Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1, Number(t.slice(8, 10)));
  return Math.max(0, Math.round((target - today) / day));
}

/**
 * ── ADR-0119 second round · approved plan "B — Rendezés-képernyő" ──────────────
 *    (assets/design-refs/console/freeze-state-v2/)
 *
 * The suspension block. Owner ruling 2026-09-14, after seeing three variants:
 * "Fagyás alatt a lap EGY dologról szóljon: tartozás + hátralévő idő nagyban."
 *
 * Two things changed against the first round (ADR-0119 ②):
 *   ① the block now carries the DEADLINE as a figure of its own, next to the
 *      amount — until now the T+30 date was the second bullet of a prose list,
 *      i.e. the one fact that makes the amount urgent was the least visible one;
 *   ② it lives in its OWN function, because it must appear on EVERY tab. The
 *      ADR-0119 ① rule ("the freeze is a STATE, not a box") was only ever
 *      rendered by modulesSection(), so 12 of the 13 tabs — including the one
 *      the owner lands on and the Üzenetek tab — said nothing at all (measured
 *      2026-09-14: 0× any freeze word on the whole Üzenetek page).
 *
 * `compact` drops the deadline column and shrinks the figure: on the tabs that
 * are NOT about money the block states the situation and the way out, without
 * taking over a screen the owner opened for something else.
 */
/**
 * ADR-0344 C2c — the running trial's strip (approved plan „A", owner 2026-10-09;
 * contract: assets/design-refs/console/proba-admin-sav/README.md). On EVERY tab, under
 * the top bar; warn tone from TRIAL_WARN_DAYS before the end; no close button — the
 * date is the one thing the owner must not lose sight of.
 *   The discount sentence only with a LIVE discount (trialDiscount — the same answer the
 * letters and the continuation page get): promising 25 % that the checkout would not give
 * is §B.17. ADR-0354 "C" (mock proba-c/2-belepesi-pontok (a), approved 2026-10-10): the
 * „Próba-kedvezmény" names its ONE deadline — the end of the trial; a pre-C coupon keeps
 * its old sentence.
 */
function trialStrip(t: TrialAdminState, lang: string): string {
  const n = t.daysLeft;
  // Elek3 A1: one phrase („2026. okt. 23., péntekig”) — not „(… (péntek)-ig)”.
  const until = esc(formatDayUntilWeekday(t.untilIso, lang));
  const head =
    n >= 2
      ? T(lang, "<b>Ingyenes próba: még {n} nap</b> ({date}).", { n: String(n), date: until })
      : n === 1
        ? T(lang, "<b>Ingyenes próba: holnap jár le</b> ({date}).", { date: until })
        : n === 0
          ? T(lang, "<b>Ma jár le az ingyenes próba.</b>")
          : // Past trial_until but the daily lapse has not run yet (07:00): the site
            // still answers — say it is over rather than „ma" on the wrong day.
            T(lang, "<b>Az ingyenes próba lejárt.</b>");
  const d = t.discount;
  const offer = !d
    ? ""
    : d.kind === "trial"
      ? // A2 (Elek 10-11): the discount carries its one name here too, in the invoice mail's form.
        " " + T(lang, "Ha a próba végéig megrendeli: Próba-kedvezmény (−{percent}%) az első díjból.", { percent: String(d.percent) })
      : " " + T(lang, "Ha folytatja, {percent}% kedvezményt kap az első díjból.", { percent: String(d.percent) });
  // ADR-0398 (owner 2026-10-21): the strip says what the end of the trial DOES before it
  // sells the discount — the site pauses (ADR-0344: suspended, the admin stays alive)
  // until the owner orders. Said with or without a discount; the button is „Megrendelem".
  const pause = " " + T(lang, "A próba végén a honlap szünetel, amíg nem rendeli meg.");
  const pct = Math.min(100, Math.max(4, Math.round(((t.totalDays - Math.max(n, 0)) / t.totalDays) * 100)));
  return (
    `<div class="adm-trial${n <= TRIAL_WARN_DAYS ? " adm-trial--warn" : ""}" data-trial-strip role="status">` +
    `<div class="adm-trial__in"><span class="adm-trial__t">${head}${pause}${offer}</span>` +
    `<span class="adm-trial__meter" aria-hidden="true"><i style="width:${pct}%"></i></span>` +
    (t.continueUrl
      ? `<a class="citui-btn citui-btn--primary adm-trial__go" href="${esc(t.continueUrl)}">${T(lang, "Megrendelem")}</a>`
      : "") +
    `</div></div>`
  );
}

/**
 * ADR-0344 C2c — the LAPSED trial: the site is paused (suspended, 503 courtesy page) and
 * the admin stays alive. Same red block as the subscription freeze (adm-frz), but the
 * trial owes nothing — the block offers the continuation, never a debt. `compact` (the
 * tabs not about money) keeps the statement, the way out and the guest line.
 */
function trialLapsedBlock(t: TrialAdminState, lang: string, compact: boolean, guestUrl: string | null): string {
  // ADR-0354 "C" (mock proba-c/2-belepesi-pontok (b), approved 2026-10-10): the
  // „Próba-kedvezmény" ends with the trial, so a lapsed trial has none — no box. Only a
  // pre-C coupon that is still live keeps its box (it ran 90 days past the trial).
  const coupon = t.discount?.kind === "coupon" ? t.discount : null;
  // ADR-0356 (mock proba-c/4-nevvaltas (b)): the address may be changed once, free, at
  // continuation — said with the host the guest reaches TODAY (slug host or custom domain).
  const host = guestUrl ? guestUrl.replace(/^https?:\/\//, "").replace(/\/+$/, "") : "";
  const money =
    (coupon
      ? `<div class="adm-owe">` +
        `<div class="adm-owe__l">${T(lang, "A próbához kapott kedvezmény")}</div>` +
        `<div class="adm-owe__v">${esc(String(coupon.percent))}%</div>` +
        `<div class="adm-owe__sub">${T(lang, "az első díjból · {date}-ig használható", { date: esc(formatDayShortStem(coupon.untilIso, lang)) })}</div>` +
        `</div>`
      : "") +
    (host && !compact
      ? `<p class="adm-trial__tip" data-trial-rename>${T(lang, "<b>Tetszik a cím?</b> {host} — folytatáskor ingyen megváltoztathatja.", { host: esc(host) })}</p>`
      : "") +
    (t.continueUrl
      ? `<a class="citui-btn citui-btn--primary adm-owe__pay" href="${esc(t.continueUrl)}" data-trial-go>${T(lang, "Megrendelem — fizetés")}</a>`
      : "") +
    `<p class="adm-owe__note">${T(lang, "Bankkártyával, a Barion biztonságos oldalán. A fizetés után a honlap magától, azonnal visszakapcsol.")}</p>`;
  const kept = compact
    ? ""
    : `<div class="adm-owe__dl">` +
      `<div class="adm-owe__l">${T(lang, "Mi maradt meg")}</div>` +
      `<ul class="adm-trial__kept"><li>${T(lang, "a szerkesztő felülete — most is ebben van")}</li>` +
      `<li>${T(lang, "minden szöveg, kép és beállítás")}</li><li>${T(lang, "a beérkezett üzenetek")}</li></ul>` +
      `<p>${T(lang, "Nem terheltünk semmit, és kártyát sem kértünk.")} ` +
      (t.purgeWarned
        ? T(lang, "Ha nem folytatja, ezeket {date} véglegesen töröljük — erről levelet is küldtünk.", { date: `<b>${esc(formatDayOn(t.purgeIso, lang))}</b>` })
        : T(lang, "Ha nem folytatja, ezeket {date} véglegesen töröljük — előtte levélben szólunk.", { date: `<b>${esc(formatDayOn(t.purgeIso, lang))}</b>` })) +
      `</p>` +
      `</div>`;
  const guest =
    `<p class="adm-frz__guest">` +
    `<b>${T(lang, "Mit lát közben a látogató:")}</b> ` +
    T(lang, "a szállás nevét, települését és az Ön elérhetőségeit — hogy foglalási kérdéssel közvetlenül Önt kereshesse.") +
    (guestUrl
      ? ` <a class="adm-frz__glink" href="${esc(guestUrl)}" target="_blank" rel="noopener">${T(lang, "Megnézem, mit lát a látogató")}</a>`
      : "") +
    `</p>`;
  return (
    `<section class="adm-frz${compact ? " adm-frz--compact" : ""}" data-trial-lapsed>` +
    `<div class="adm-frz__head"><span class="adm-frz__dot"></span>` +
    `<h2>${T(lang, "A honlapja szünetel — a próba {date} lejárt", { date: esc(formatDayShortWeekday(t.untilIso, lang)) })}</h2></div>` +
    `<div class="adm-frz__grid"><div class="adm-frz__money">${money}</div>${kept}</div>` +
    guest +
    `</section>` +
    (compact ? "" : trialModulesCard(t, lang))
  );
}

/**
 * The lapsed trial's „Modulok" card (approved mock proba-C, Áttekintés only): what the trial
 * GAVE and what paying brings back. Rows = the tenant's trial_grant entitlements (real data,
 * §B.17). The spine is in every package, so „fizetéskor vissza" is true for it; anything
 * else the trial switched on was trial-only. No rows → no card (nothing to account for).
 */
function trialModulesCard(t: TrialAdminState, lang: string): string {
  if (!t.modules.length) return "";
  const rows = t.modules
    .map(
      (m) =>
        `<li data-trial-module="${esc(m.id)}"${m.spine ? " data-trial-module-spine" : ""}>` +
        `<span class="adm-trial-mods__n">${esc(T(lang, m.label))}</span>` +
        `<span class="adm-trial-mods__tag">${m.spine ? T(lang, "csomag · fizetéskor vissza") : T(lang, "csak a próbában volt")}</span></li>`,
    )
    .join("");
  return (
    `<section class="adm-card adm-trial-mods" data-trial-modules>` +
    `<div class="adm-card__head"><h2>${T(lang, "Modulok")}</h2></div>` +
    `<p class="adm-trial-mods__note">${T(lang, "Szünet alatt csak olvasható. Fizetéskor a választott csomag kapcsol vissza; amit csak kipróbált, azt a Modulok fülön később is hozzáadhatja.")}</p>` +
    `<ul class="adm-trial-mods__list">${rows}</ul>` +
    `</section>`
  );
}

/**
 * A7 (Elek 10-11) — the Foglalások tab of a trial whose package has no online booking. The
 * generic „…ha a Foglalás modul be van kapcsolva” left the trialist asking „hát nem minden be
 * van kapcsolva?”, while the guests' enquiries sat under Üzenetek. Says the module is not in
 * the trial's package, where the enquiries are, and the existing „Megrendelem” way to add it.
 */
function trialNoBookingCard(t: TrialAdminState, lang: string): string {
  const head = t.pkg?.label
    ? T(lang, "Az online foglalás nincs benne a próba csomagjában ({pkg}).", { pkg: T(lang, t.pkg.label) })
    : T(lang, "Az online foglalás nincs benne a próbában.");
  return (
    `<section class="adm-card adm-trial-keep" data-trial-nobooking>` +
    `<div class="adm-trial-keep__t"><h2>${T(lang, "Foglalások")}</h2>` +
    `<p>${head} ${T(lang, "A vendégek érdeklődését az Üzenetek között találja. A foglalási naptárt a „Megrendelem” gombbal adhatja hozzá.")}</p></div>` +
    `<div class="adm-trial-keep__acts">` +
    `<a class="citui-btn citui-btn--ghost adm-trial-keep__go" href="/admin?tab=uzenetek&amp;t=foglalas">${T(lang, "Érdeklődések az Üzenetekben")}</a>` +
    (t.continueUrl
      ? `<a class="citui-btn citui-btn--primary adm-trial-keep__go" href="${esc(t.continueUrl)}">${T(lang, "Megrendelem — csomag és modulok")}</a>`
      : "") +
    `</div></section>`
  );
}

/**
 * ADR-0354 "C" — the Modulok tab DURING a running trial (mock proba-c/2-belepesi-pontok (a),
 * approved 2026-10-10). Every module is on and nothing is billed, so the tab carries no
 * prices and no per-row buying (the old per-row „Hozzáadom" was a dead end: a trial has no
 * subscription to add to). ONE card says what the button does — the SAME full configurator
 * the strip's „Megrendelem" opens — and the list below only states what is on. A module with
 * a settings screen keeps its „Beállítás" link: the trial is for setting the site up.
 */
/**
 * 0126 · approved plan design-refs/console/modul-lathatosag ("A"): the „Látható / Nem látható"
 * switch of one owned module row. A submit BUTTON bound to the separate `adm-visform`
 * (works without JS, acts at once). The spine shows a locked „Mindig látszik"; a superseded
 * row or a frozen account gets nothing (the list is read-only there).
 */
function visibilitySwitch(m: TenantModule, readOnly: boolean, lang: string): string {
  if (readOnly || !m.active) return "";
  if (m.spine) {
    return (
      `<span class="adm-vis is-on is-locked" aria-disabled="true">` +
      `<span class="adm-vis__t" aria-hidden="true"></span><span>${T(lang, "Mindig látszik")}</span></span>`
    );
  }
  if (!isHideableModule(m.id)) return "";
  const shown = !m.hidden;
  return (
    `<button type="submit" form="adm-visform" name="vis" value="${esc(m.id)}:${shown ? "0" : "1"}"` +
    ` class="adm-vis${shown ? " is-on" : ""}" role="switch" aria-checked="${shown ? "true" : "false"}"` +
    ` aria-label="${esc(T(lang, m.label))}: ${T(lang, "látható az oldalon")}">` +
    `<span class="adm-vis__t" aria-hidden="true"></span>` +
    `<span>${shown ? T(lang, "Látható") : T(lang, "Nem látható")}</span></button>`
  );
}

/** 0126 KÖT ⑦: the notice after a show/hide click — rendered inside the clicked row. */
function visibilityNotice(
  v: { readonly id: string; readonly shown: boolean },
  mv: TenantModuleView,
  lang: string,
  labelOf: (id: string) => string,
): string {
  const name = esc(T(lang, labelOf(v.id)));
  // Hiding the prices while the booking calendar stays on: the guest gets no price (KÖT ⑤).
  const warn = !v.shown && v.id === "pricing" && shownModuleIds(mv).has("booking");
  return (
    `<span class="adm-vis-flash${warn ? " adm-vis-flash--warn" : ""}" role="status">` +
    (v.shown
      ? T(lang, "„{name}” újra látszik az oldalán.", { name })
      : T(lang, "„{name}” most nem látszik az oldalán. Az előfizetése és a beállításai megmaradnak.", { name })) +
    (warn ? " " + T(lang, "A Foglalás továbbra is látszik, de árat nem mutat: a vendég ajánlatot kér.") : "") +
    `</span>`
  );
}

  // ADR-0515: the period switch (§2), the ladder tabs and „Erre váltok” (§3), and the texts that
  // follow a module checkbox from another row (owned extras, the detail's buy button).
  // ⛔ „Erre váltok” only TICKS the cart's boxes and fires their change event — the cart, its
  // dependency rules and its confirmation decide (§8); nothing is bought or cancelled here.
function overviewScript(currency: string, lang: string, withCart = true): string {
  return (
    `<script>(function(){` +
    `${MONEY_JS}` +
    `var CUR=${jsonForScript(currency)};` +
    `var fmt=function(n){return CitMoney.formatMinor(n,CUR,${jsonForScript(lang)})};` +
    `var UM=${jsonForScript(T(lang, "{price}/hó", { price: "\u0001" }))},UY=${jsonForScript(T(lang, "{price}/év", { price: "\u0001" }))};` +
    `var per=document.getElementById("adm-per");` +
    `function paintPer(p){if(!per)return;var mult=+per.dataset.mult||10;per.dataset.per=p;` +
    `[].forEach.call(per.querySelectorAll("[data-per-set]"),function(b){b.setAttribute("aria-pressed",String(b.dataset.perSet===p))});` +
    `[].forEach.call(per.querySelectorAll("[data-per-show]"),function(e){e.hidden=e.dataset.perShow!==p});` +
    `[].forEach.call(document.querySelectorAll(".adm-pp"),function(e){var m=+e.dataset.pm||0,d=+e.dataset.pd||0;` +
    `var v=p==="y"?m*mult+d*12:m+d;var sg=e.dataset.signed?(v>0?"+":v<0?"\u2212":""):e.dataset.plus?"+":"";` +
    `var a=sg+fmt(Math.abs(v));e.textContent=e.dataset.nounit?a:(p==="y"?UY:UM).replace("\u0001",a)})}` +
    `if(per){per.addEventListener("click",function(e){var b=e.target.closest("[data-per-set]");if(!b)return;` +
    `paintPer(b.dataset.perSet);try{localStorage.setItem("cit-adm-per",b.dataset.perSet)}catch(x){}});` +
    `try{var sv=localStorage.getItem("cit-adm-per");if(sv==="m"||sv==="y")paintPer(sv)}catch(x){}}` +
    `var lad=document.getElementById("adm-lad");` +
    `if(lad)lad.addEventListener("click",function(e){var t=e.target.closest("[data-lad-tab]");if(t){lad.dataset.sel=t.dataset.ladTab;` +
    `[].forEach.call(lad.querySelectorAll("[data-lad-tab]"),function(b){b.setAttribute("aria-selected",String(b===t))});return}` +
    // The cart half („Erre váltok”) exists only where there is a cart — not during a trial.
    (withCart
      ?     `var g=e.target.closest("[data-pkg-go]");if(!g)return;var want=g.dataset.pkgMods.split(",");` +
    `var f=document.getElementById("adm-modform");if(!f)return;` +
    // Two passes: set every box first, THEN announce — announcing one by one would let the
    // cart's dependency guard see a half-switched set (pricing off while booking still on).
    `var ch=[];[].forEach.call(f.querySelectorAll('input[name="module"][data-committed]'),function(c){var on=want.indexOf(c.value)>=0;` +
    `if(c.checked!==on){c.checked=on;ch.push(c)}});` +
    `ch.forEach(function(c){c.dispatchEvent(new Event("change",{bubbles:true}))});` +
    `var cart=document.getElementById("adm-cartpill");if(cart&&!cart.hidden&&getComputedStyle(cart).display!=="none")cart.click();` +
    `else{var pb=document.getElementById("adm-planbar");if(pb)pb.scrollIntoView({behavior:"smooth",block:"start"})}});`
      : `});`) +
    `function follow(c){[].forEach.call(document.querySelectorAll('[data-ext-for="'+c.value+'"]'),function(w){` +
    `w.querySelector("[data-ext-on]").hidden=!c.checked;w.querySelector("[data-ext-off]").hidden=c.checked})}` +
    `document.addEventListener("change",function(e){var c=e.target;if(c&&c.name==="module"&&c.type==="checkbox")follow(c)});` +
    `})();</script>`
  );
}

/**
 * ADR-0515 §7 (approved plan modulok-dijak, „Próba alatt”): the same page as the subscriber's —
 * what it will cost AFTER the trial. Until now this tab printed no price at all, and the only
 * way on was the external configurator. Now: the package ladder with „Ezt választom”, a tick for
 * each module on top of it, and a bottom bar „A próba után: … · <összeg>” whose „Megrendelem”
 * hands the choice to the EXISTING continuation (/p/<t>/folytatas?pkg=&mods=, preselected).
 * Nothing is bought here: the price shown is the list price; the trial discount is taken off at
 * the order, which says so. No JS: the plain „Megrendelem — csomag és modulok” button remains.
 */
function trialPlanBlock(mv: TenantModuleView, t: TrialAdminState, lang: string): string {
  const packages = mv.packages ?? [];
  if (!packages.length || !t.continueUrl) return "";
  const money = moneyIn(mv.currency, lang);
  const free = mv.annualFreeMonths ?? 2;
  const mult = 12 - free;
  const orderable = new Set(mv.modules.map((m) => m.id));
  const sellable = mv.modules.filter((m) => !m.spine && m.priceMonthly > 0);
  const pkgMods = (p: PackageTierView) => p.modules.filter((id) => orderable.has(id));
  const pkgMonthly = (p: PackageTierView) =>
    mv.baseMonthly + pkgMods(p).reduce((s, id) => s + (mv.modules.find((m) => m.id === id)?.priceMonthly ?? 0), 0);
  const start =
    packages.find((p) => p.tier === t.pkg.tier) ??
    packageOf(packages, new Set(mv.modules.filter((m) => m.active).map((m) => m.id)), orderable).tier ??
    packages[packages.length - 1]!;
  const pp = (monthly: number, opts: Parameters<typeof periodPrice>[5] = {}) => periodPrice(money, lang, monthly, false, mult, opts);
  const startTotal = pkgMonthly(start);
  const lastDay = formatDay(t.untilIso, lang);

  const perBar =
    `<div class="adm-per" id="adm-per" data-per="m" data-mult="${mult}">` +
    `<span class="adm-per__l">${T(lang, "Minden ár itt:")}</span>` +
    `<span class="adm-per__seg" role="group" aria-label="${esc(T(lang, "Minden ár itt:"))}">` +
    `<button type="button" data-per-set="m" aria-pressed="true">${T(lang, "Havonta")}</button>` +
    `<button type="button" data-per-set="y" aria-pressed="false">${T(lang, "Évente — {n} hónap ajándék", { n: String(free) })}</button>` +
    `</span>` +
    `<b class="adm-per__now" data-per-show="m">${T(lang, "HAVI díj")}</b>` +
    `<b class="adm-per__now" data-per-show="y" hidden>${T(lang, "ÉVES díj — {paid} havi díj 12 hónapért", { paid: String(mult) })}</b>` +
    `</div>`;
  const feeCard =
    `<section class="adm-card adm-fee" id="adm-fee">` +
    `<div class="adm-fee__main"><div class="adm-fee__l">${
      t.daysLeft > 0
        ? T(lang, "Ingyenes próba: még {n} nap", { n: String(t.daysLeft) })
        : T(lang, "Ingyenes próba: ma az utolsó nap")
    } · ${T(lang, "A próba után")}</div>` +
    `<div class="adm-fee__n" data-tp-total>${pp(startTotal)}</div>` +
    `<div class="adm-fee__pkg" data-tp-line>${esc(T(lang, "{name} csomag", { name: T(lang, start.label) }))}</div></div>` +
    `<div class="adm-fee__next">${T(lang, "Most 0 € · az első terhelés {date} után", { date: esc(lastDay) })}</div>` +
    `</section>`;
  const head =
    `<div class="adm-lad__row adm-lad__row--head">` +
    `<div class="adm-lad__name"><h2>${T(lang, "Mi van a csomagokban")}</h2>` +
    `<p class="citui-hint">${T(lang, "Az árban benne van az alapdíj ({base}).", { base: pp(mv.baseMonthly) })}</p></div>` +
    packages
      .map(
        (p) =>
          `<div class="adm-lad__col${p.tier === start.tier ? " is-mine" : ""}" data-col="${esc(p.tier)}">` +
          `<b class="adm-lad__pkg">${esc(T(lang, p.label))}</b><span class="adm-lad__price">${pp(pkgMonthly(p))}</span>` +
          `<button type="button" class="citui-btn citui-btn--ghost adm-lad__go" data-tp-pick="${esc(p.tier)}" aria-pressed="${p.tier === start.tier ? "true" : "false"}">` +
          `<span data-tp-on${p.tier === start.tier ? "" : " hidden"}>${ic("check", 14)} ${T(lang, "Ezt választotta")}</span>` +
          `<span data-tp-off${p.tier === start.tier ? " hidden" : ""}>${T(lang, "Ezt választom")}</span></button>` +
          `</div>`,
      )
      .join("") +
    `</div>`;
  const body = mv.modules
    .filter((m) => m.spine || packages.some((p) => p.modules.includes(m.id)))
    .sort((a, b) => Number(b.spine) - Number(a.spine))
    .map(
      (m) =>
        `<div class="adm-lad__row"><div class="adm-lad__name"><b>${esc(T(lang, m.label))}</b><small>${
          m.spine ? T(lang, "alapdíj része") : `${pp(m.priceMonthly)} ${T(lang, "külön")}`
        }</small></div>` +
        packages
          .map(
            (p) =>
              `<div class="adm-lad__col${p.tier === start.tier ? " is-mine" : ""}" data-col="${esc(p.tier)}">` +
              (p.modules.includes(m.id)
                ? `<span class="adm-lad__yes">${ic("check", 16)}</span>`
                : `<span class="adm-lad__no">—</span>`) +
              `</div>`,
          )
          .join("") +
        `</div>`,
    )
    .join("");
  const ladder =
    `<section class="adm-card adm-lad" id="adm-lad" data-sel="${esc(start.tier)}">` +
    `<div class="adm-lad__tabs" role="tablist">` +
    packages
      .map(
        (p) =>
          `<button type="button" role="tab" data-lad-tab="${esc(p.tier)}" aria-selected="${p.tier === start.tier ? "true" : "false"}">${esc(T(lang, p.label))}</button>`,
      )
      .join("") +
    `</div><div class="adm-lad__grid">${head}${body}</div></section>`;
  const extras =
    `<section class="adm-card adm-extcard" id="adm-extras">` +
    `<div class="adm-ext__head"><h2>${T(lang, "A csomagon kívül megvásárolható modulok")}</h2>` +
    `<p>${T(lang, "Amit a választott csomagon felül megtartana a próba után, pipálja be.")}</p></div>` +
    `<div class="adm-ext adm-tp__list">` +
    sellable
      .map((m) => {
        const inStart = start.modules.includes(m.id);
        return (
          // In the chosen package already → not an extra: the row hides (the ladder shows it).
          `<label class="adm-tp__row" data-tp-mod="${esc(m.id)}"${inStart ? " hidden" : ""}>` +
          `<input type="checkbox" value="${esc(m.id)}"${inStart ? " checked disabled" : ""}>` +
          `<span class="adm-tp__n"><b>${esc(T(lang, m.label))}</b>` +
          `<small data-tp-inpkg${inStart ? "" : " hidden"}>${T(lang, "benne van a választott csomagban")}</small></span>` +
          `<span class="adm-tp__p">${pp(m.priceMonthly, { plus: true })}</span>` +
          (domAnchorsOf(m.id).length
            ? `<a class="adm-ext__link" target="_blank" rel="noopener" href="/admin/modules/preview?on=${encodeURIComponent(m.id)}#focus=${encodeURIComponent(m.id)}">${ic("preview", 16)}<span>${T(lang, "Megnézem az oldalamon")}</span></a>`
            : "") +
          `</label>`
        );
      })
      .join("") +
    `</div></section>`;
  const bar =
    `<div class="adm-tp__bar" id="adm-tp-bar">` +
    `<div><b data-tp-sumline>${T(lang, "A próba után:")} ${esc(T(lang, "{name} csomag", { name: T(lang, start.label) }))} · ${pp(startTotal)}</b>` +
    `<small>${T(lang, "Most 0 € · az első terhelés {date} után", { date: esc(lastDay) })}` +
    (t.discount ? ` · ${T(lang, "A kedvezményt a rendelésnél vonjuk le az első díjból.")}` : "") +
    `</small></div>` +
    `<a class="citui-btn citui-btn--primary" data-tp-go href="${esc(t.continueUrl)}&pkg=${encodeURIComponent(start.tier)}">` +
    `${T(lang, "Megrendelem — {price}", { price: pp(startTotal) })}</a></div>`;
  const data = {
    base: mv.baseMonthly,
    price: Object.fromEntries(mv.modules.map((m) => [m.id, m.spine ? 0 : m.priceMonthly])),
    label: Object.fromEntries(mv.modules.map((m) => [m.id, T(lang, m.label)])),
    pkgs: packages.map((p) => ({ tier: p.tier, name: T(lang, "{name} csomag", { name: T(lang, p.label) }), mods: pkgMods(p) })),
    url: t.continueUrl,
    msg: {
      after: T(lang, "A próba után:"),
      order: T(lang, "Megrendelem — {price}", { price: "\u0001" }),
    },
  };
  const js =
    `<script>(function(){var D=${jsonForScript(data)};var sel=${jsonForScript(start.tier)};` +
    `var root=document.getElementById("adm-tp");if(!root)return;` +
    `function pkg(){return D.pkgs.filter(function(p){return p.tier===sel})[0]}` +
    `function pp(m){var s=document.createElement("span");s.className="adm-pp";s.dataset.pm=String(m);return s}` +
    `function paint(){var p=pkg(),extra=[],sum=D.base;p.mods.forEach(function(id){sum+=D.price[id]||0});` +
    `[].forEach.call(root.querySelectorAll("[data-tp-mod]"),function(r){var id=r.dataset.tpMod,cb=r.querySelector("input"),inP=p.mods.indexOf(id)>=0;` +
    `if(inP){cb.checked=true;cb.disabled=true}else{if(cb.disabled){cb.checked=false}cb.disabled=false;if(cb.checked){extra.push(id);sum+=D.price[id]||0}}` +
    `r.querySelector("[data-tp-inpkg]").hidden=!inP;r.hidden=inP});` +
    `[].forEach.call(root.querySelectorAll("[data-tp-pick]"),function(b){var on=b.dataset.tpPick===sel;b.setAttribute("aria-pressed",String(on));` +
    `b.querySelector("[data-tp-on]").hidden=!on;b.querySelector("[data-tp-off]").hidden=on;b.parentNode.classList.toggle("is-mine",on)});` +
    `[].forEach.call(root.querySelectorAll(".adm-lad__col"),function(c){c.classList.toggle("is-mine",c.dataset.col===sel)});` +
    `var line=[p.name].concat(extra.map(function(id){return D.label[id]})).join(" + ");` +
    `root.querySelector("[data-tp-line]").textContent=line;` +
    `var tot=root.querySelector("[data-tp-total]");tot.innerHTML="";tot.appendChild(pp(sum));` +
    `var sl=root.querySelector("[data-tp-sumline]");sl.textContent=D.msg.after+" "+line+" · ";sl.appendChild(pp(sum));` +
    `var go=root.querySelector("[data-tp-go]");go.href=D.url+"&pkg="+encodeURIComponent(sel)+(extra.length?"&mods="+encodeURIComponent(extra.join(",")):"");` +
    `var parts=D.msg.order.split("\\u0001");go.textContent=parts[0];go.appendChild(pp(sum));if(parts[1])go.appendChild(document.createTextNode(parts[1]));` +
    `var per=document.getElementById("adm-per");if(per){var b=per.querySelector('[aria-pressed="true"]');if(b)b.click()}}` +
    `root.addEventListener("click",function(e){var b=e.target.closest("[data-tp-pick]");if(b){sel=b.dataset.tpPick;paint()}});` +
    `root.addEventListener("change",function(e){if(e.target.closest("[data-tp-mod]"))paint()});` +
    `})();</script>`;
  return `<div id="adm-tp">${perBar}${feeCard}${ladder}${extras}${bar}</div>${js}`;
}

function trialModulesTab(
  mv: TenantModuleView,
  t: TrialAdminState,
  lang: string,
  applied: ModuleAppliedFlash | null = null,
): string {
  const d = t.discount;
  // ADR-0364 (B1, Elek 10-11): „minden modul” only when the trial really got every module
  // (trial/package.ts); otherwise the package it ran on, and that the rest can be added.
  const tail =
    d?.kind === "trial"
      ? T(lang, "Hogy mit tart meg, a gomb mögött választja ki — a próba végéig −{percent}%-kal az első díjból. Amit nem választ, az is bekapcsolva marad a próba végéig.", { percent: String(d.percent) })
      : d
        ? T(lang, "Hogy mit tart meg, a gomb mögött választja ki — −{percent}%-kal az első díjból. Amit nem választ, az is bekapcsolva marad a próba végéig.", { percent: String(d.percent) })
        : T(lang, "Hogy mit tart meg, a gomb mögött választja ki. Amit nem választ, az is bekapcsolva marad a próba végéig.");
  const partial = t.pkg && !t.pkg.everything
    ? (t.pkg.label
        ? T(lang, "A próba csomagja: {pkg}. Az alábbi modulok vannak bekapcsolva, díjat nem számolunk.", { pkg: T(lang, t.pkg.label) })
        : T(lang, "A próbában az alábbi modulok vannak bekapcsolva, díjat nem számolunk.")) +
      " " + tail + " " +
      T(lang, "Ami nincs a próba csomagjában, azt ugyanitt hozzáadhatja.")
    : null;
  const text =
    partial ??
    (d?.kind === "trial"
      ? T(lang, "A próbában minden modul be van kapcsolva, díjat nem számolunk. Hogy mit tart meg, a gomb mögött választja ki — a próba végéig −{percent}%-kal az első díjból. Amit nem választ, az is bekapcsolva marad a próba végéig.", { percent: String(d.percent) })
      : d
        ? T(lang, "A próbában minden modul be van kapcsolva, díjat nem számolunk. Hogy mit tart meg, a gomb mögött választja ki — −{percent}%-kal az első díjból. Amit nem választ, az is bekapcsolva marad a próba végéig.", { percent: String(d.percent) })
        : T(lang, "A próbában minden modul be van kapcsolva, díjat nem számolunk. Hogy mit tart meg, a gomb mögött választja ki. Amit nem választ, az is bekapcsolva marad a próba végéig."));
  const rows = mv.modules
    .filter((m) => m.active)
    .map(
      (m) =>
        `<li id="modrow-${esc(m.id)}" data-modrow="${esc(m.id)}"${m.hidden ? ` class="is-hidden"` : ""}><span class="adm-trial-mods__n">${esc(T(lang, m.label))}` +
        // 0126: the hidden state is said in words too, not only by the switch's colour.
        (m.hidden ? `<small>${T(lang, "Rejtve a vendég elől")}</small>` : "") +
        (applied?.visibility?.id === m.id
          ? visibilityNotice(applied.visibility, mv, lang, (id) => mv.modules.find((x) => x.id === id)?.label ?? id)
          : "") +
        `</span>` +
        (hasSettingsScreen(m.id)
          ? `<a class="adm-trial-keep__cfg" href="/admin?tab=modulok&m=${encodeURIComponent(m.id)}">` +
            `${ic("settings", 14)}<span>${T(lang, "Beállítás")}</span></a>`
          : "") +
        (visibilitySwitch(m, Boolean(m.supersededBy), lang) || `<span class="adm-trial-keep__on">${T(lang, "be")}</span>`) +
        `</li>`,
    )
    .join("");
  // ADR-0515 §7: the cost after the trial and the package choice come first.
  const plan = trialPlanBlock(mv, t, lang);
  return (
    plan +
    (plan ? overviewScript(viewCurrency(mv.currency), lang, false) : "") +
    `<form id="adm-visform" method="POST" action="/admin/module-visibility"></form>` +
    `<section class="adm-card adm-trial-keep" data-trial-keep>` +
    `<div class="adm-trial-keep__t"><h2>${T(lang, "Modulok a próbában")}</h2><p>${text}</p></div>` +
    (t.continueUrl
      ? `<a class="citui-btn citui-btn--primary adm-trial-keep__go" href="${esc(t.continueUrl)}">${T(lang, "Megrendelem — csomag és modulok")}</a>`
      : "") +
    `</section>` +
    (rows ? `<section class="adm-card"><ul class="adm-trial-mods__list adm-trial-keep__list">${rows}</ul></section>` : "")
  );
}

/**
 * A kézi terhelés-újrapróba VISSZAJELZŐ SÁVJÁNAK horgonya — ide tér vissza a redirect.
 *
 * ⚠️ HÁROM MÉRÉS UTÁNI ALAK (2026-09-15, mind 390px-en).
 *  ① Először a mandátum-blokkra mutatott, ahol a két kártya-gomb áll. A gombokat
 *     tényleg odahozta — ⛔ de az ÜZENET közben **1 201 px-szel a képernyő fölé**
 *     került: a tulaj két gombot látott volna anélkül, hogy megtudja, miért.
 *  ② Aztán a fagyás-blokkra, `scroll-margin-top:130px`-szel. Ez közel járt, ⛔ de
 *     mérve **levágta a sáv tetejét** (top=-50), mert a sáv a benne ülő gombbal
 *     90-ről **168 px-re** nőtt — a 130 egy TARTALOMTÓL FÜGGŐ szám volt, tehát egy
 *     hosszabb (vagy lefordított, vagy több sorba törő) üzenetnél némán újra vágna.
 *  ③ Ezért a horgony MAGA A SÁV. A böngésző a sáv tetejét viszi a képernyő tetejére,
 *     így az üzenet TELJESEN látszik — szerkezetileg, nem egy eltalált px-érték miatt.
 *     A tett úgyis a sávon BELÜL van, a tartozás-kártya pedig közvetlenül alatta.
 *
 * ⚠️ A horgony-cél pontosan akkor létezik, amikor van `?ujra=` kód — ha nincs, a
 * böngésző nem görget. Fail-safe.
 */
const RETRY_NOTE_ANCHOR = "terheles-uzenet";

/**
 * Az ELUTASÍTOTT kártyaterhelés sávjának horgonya — ide tér vissza a `payfail=1`.
 *
 * ⛔ MÉRVE (2026-09-22, 390px ÉS 1280px, `ui-shot --fold`): fragment nélkül a
 * redirect a lap TETEJÉRE érkezik, ahol az Előfizetés-kártya áll — a bukás-sáv a
 * Modulok szekcióban, a hajtás ALATT marad. A tulaj tehát visszakerül egy
 * változatlannak látszó lapra, és sehol nem tudja meg, hogy a kártyája elbukott;
 * pontosan az a némaság, amit ez a sáv megszüntetni hivatott.
 *   A horgony MAGA A SÁV — ugyanaz a szerkezeti megoldás, amit a kézi újrapróba
 * ága három mérés után vett fel (lásd RETRY_NOTE_ANCHOR): a böngésző a sáv tetejét
 * viszi a képernyő tetejére, így az üzenet TELJESEN látszik, és nem egy
 * tartalomtól függő px-érték eltalálásán múlik.
 */
export const DECLINED_NOTE_ANCHOR = "kartya-elutasitva";

/**
 * Hová vigyen a kézi terhelés-újrapróba redirectje (`#fragment`), kimenet szerint.
 *
 * ⛔ A leképezés AZÉRT ÁLL ITT, a horgony mellett, mert az a tudás, hogy melyik
 * kimenetnél van-e egyáltalán TEENDŐ, a nézeté — a route-ban második példány lenne
 * belőle (`feedback_one_rule_two_copies`).
 *
 * Ahol nincs tett (sikerült · a bank még nem válaszolt · nincs tartozás), ott NINCS
 * horgony: a lap tetején álló üzenet MAGA a tartalom, és egy horgony elgörgetne
 * előle — pont azt az információt venné el, amiért a tulaj visszaérkezett.
 *
 * ⚠️ Ha a blokk nincs a lapon (pl. `past_due`, ami még nem fagyás), a böngésző
 * egyszerűen nem görget — a tulaj a lap tetején, az üzenetnél marad. Fail-safe.
 */
export function chargeRetryAnchor(code: string): string {
  switch (code) {
    case "t_paid":
    case "t_pending":
    case "nincs_tartozas":
      return "";
    default:
      return `#${RETRY_NOTE_ANCHOR}`;
  }
}

/**
 * A fagyás-blokk befizetés-gombjának FELIRATA — egy forrás, két fogyasztó.
 *
 * ⛔ Azért nem inline literál: a kézi terhelés-újrapróba visszajelző sávja
 * MEGNEVEZI azt a gombot, ahová küld, és egy második példány pontosan azt a hibát
 * szülné, amit ez a kör javít — a sáv olyan feliratra hivatkozna, ami nem ezen a
 * néven (vagy egyáltalán nem) áll a lapon (`feedback_one_rule_two_copies`,
 * `feedback_label_change_breaks_its_quoters`).
 *
 * A két ág nem kozmetika: tartozás-sor nélkül nincs mit összegszerűen kiírni, és
 * egy magabiztos nulla itt állítás lenne (§B.17).
 */
function settleBtnLabel(sub: SubscriptionAdminData, lang: string): string {
  const owed = sub.arrears ? moneyIn(sub.currency, lang)(sub.arrears.amount) : null;
  return owed ? T(lang, "Befizetem — {amount}", { amount: owed }) : T(lang, "Díj rendezése");
}

/** A mandátum-blokk „másik kártya" útjának felirata (ugyanaz a szerep, mint fent). */
function otherCardBtnLabel(lang: string): string {
  return T(lang, "Másik kártyával fizetek");
}

function frozenStateBlock(
  sub: SubscriptionAdminData,
  lang: string,
  compact: boolean,
  guestUrl: string | null = null,
): string {
  const owed = sub.arrears ? moneyIn(sub.currency, lang)(sub.arrears.amount) : null;
  // No arrears row can only mean the ladder has not minted the order yet — say
  // that instead of printing a confident zero (§B.17).
  const money =
    `<div class="adm-owe">` +
    `<div class="adm-owe__l">${T(lang, "Rendezendő tartozás")}</div>` +
    `<div class="adm-owe__v">${owed ? esc(owed) : T(lang, "összesítés alatt")}</div>` +
    (sub.arrears
      ? `<div class="adm-owe__sub">${T(lang, "a {from} – {to} időszak díja", { from: esc(formatDay(sub.arrears.periodStart, lang)), to: esc(formatDay(sub.arrears.periodEnd, lang)) })}</div>`
      : "") +
    `</div>` +
    (sub.payUrl
      ? `<a class="citui-btn citui-btn--primary adm-owe__pay" href="${esc(sub.payUrl)}">` +
        esc(settleBtnLabel(sub, lang)) +
        `</a>`
      : "") +
    `<p class="adm-owe__note">${T(lang, "Bankkártyával, a Barion biztonságos oldalán. A befizetés után a honlap magától, azonnal visszakapcsol.")}</p>`;

  // The deadline panel. The bar fills from the freeze to the close date — both
  // dates come from the subscription, so the bar cannot disagree with the text.
  const left = daysUntil(sub.closesOn);
  const total = sub.frozenOn
    ? Math.max(1, Math.round((Date.parse(sub.closesOn) - Date.parse(sub.frozenOn)) / 86_400_000))
    : 0;
  const pct = total > 0 ? Math.min(100, Math.max(4, Math.round(((total - left) / total) * 100))) : 0;
  // ⚠️ "0 nap" is not a safe default. The close date can already be BEHIND us
  // (the cancel job runs on a schedule, so a tenant can sit past T+30 for a
  // while), and a big "0 nap" over a sentence promising it "can still be
  // settled until <past date>" is two claims that cannot both hold. Say which
  // one is true instead of printing a confident zero (§B.17).
  const expired = Date.parse(`${sub.closesOn.slice(0, 10)}T00:00:00Z`) < Date.now() - 86_400_000;
  const leftLabel = expired
    ? T(lang, "lejárt")
    : left === 0
      ? T(lang, "ma jár le")
      : T(lang, "{n} nap", { n: String(left) });
  const deadline =
    compact
      ? ""
      : `<div class="adm-owe__dl">` +
        `<div class="adm-owe__l">${T(lang, "Hátralévő idő")}</div>` +
        `<div class="adm-owe__dlv">${leftLabel}</div>` +
        `<p>${
          expired
            ? T(lang, "A <b>{date}</b>-i határidő letelt. Írjon nekünk, mielőtt az előfizetés lezárul.", { date: esc(formatDayStem(sub.closesOn, lang)) })
            : T(lang, "<b>{date}</b>-ig rendezhető. Utána az előfizetés lezárul, és a honlap lekerül.", { date: esc(formatDayStem(sub.closesOn, lang)) })
        }</p>` +
        (total > 0
          ? `<div class="adm-owe__bar"><i style="width:${pct}%"></i></div>`
          : "") +
        (sub.frozenOn
          ? `<p>${T(lang, "{date} óta felfüggesztve — a tartalma megvan, nem veszett el.", { date: esc(formatDay(sub.frozenOn, lang)) })}</p>`
          : "") +
        `</div>`;

  // ── ⑨ MIT LÁT KÖZBEN A VENDÉG (tulajdonosi döntés, 2026-09-15) ──────────────
  // ⛔ Két saját hibát javít egyszerre.
  //   ① Az „A → B" elrendezés-csere NÉMÁN elvitte azt a hármas ténylistát, amiben
  //      egyedül szerepelt, hogy a látogató nem üres lapot és nem nyers hibát kap
  //      (feedback_layout_swap_silently_removes_information). A tulaj legnagyobb
  //      félelme épp ez — és a képernyő nem válaszolt rá.
  //   ② A pótolt mondat NEM a régi szöveg: azt MEGMÉRTEM. A vendég-lap ma ezt írja:
  //      „Ez az oldal jelenleg nem érhető el." + szállásnév + település + a tulaj
  //      elérhetőségei. A korábbi „átmenetileg" és a visszatérés-ígéret KIKERÜLT
  //      belőle (ADR-0119 ③ felülírása, 2026-09-14) — mert fizetés híján a 30.
  //      napon a honlap VÉGLEG lekerül. Ugyanazt az ígéretet egy szinttel feljebb
  //      sem írhatom vissza, ezért ez a sor csak TÉNYEKET állít, ígéretet nem.
  //   ⚠️ A felsorolt elemek nem kézzel másolt hasonmások: az őr a VALÓDI vendég-lap
  //      renderjén ellenőrzi, hogy amit itt ígérünk, az tényleg ott van.
  const guest =
    `<p class="adm-frz__guest">` +
    `<b>${T(lang, "Mit lát közben a látogató:")}</b> ` +
    T(lang, "a szállás nevét, települését és az Ön elérhetőségeit — hogy foglalási kérdéssel közvetlenül Önt kereshesse.") +
    (guestUrl
      ? ` <a class="adm-frz__glink" href="${esc(guestUrl)}" target="_blank" rel="noopener">${T(lang, "Megnézem, mit lát a látogató")}</a>`
      : "") +
    `</p>`;

  return (
    `<section class="adm-frz${compact ? " adm-frz--compact" : ""}">` +
    `<div class="adm-frz__head"><span class="adm-frz__dot"></span>` +
    `<h2>${T(lang, "A honlapja jelenleg NEM elérhető")}</h2></div>` +
    `<div class="adm-frz__grid"><div class="adm-frz__money">${money}</div>${deadline}</div>` +
    guest +
    `</section>`
  );
}

/**
 * How many months an annual account is actually billed for (0 = monthly account).
 *
 * ⛔ ONE COPY, because the periodising PREDICATE is exactly what split the screen
 * before: binding the VALUES to one source was not enough — with the predicate
 * duplicated, an armed monthly account showed 5 570 Ft in the summary against
 * 55 700 Ft in the invoice cell. The Áttekintés to-do rows now read it from here too.
 */
function annualMultiplier(sub: SubscriptionAdminData | null): number {
  return sub && (sub.billingPeriod === "annual" || sub.pendingAnnual) ? 12 - sub.annualFreeMonths : 0;
}

/**
 * The price as the account is actually billed.
 *
 * ⭐ APPROVED CONTRACT 2026-09-14 — design-refs/console/modules-quiet-list §6–7:
 *  • the ANNUAL figure LEADS on an annual account. ⛔ This OVERRIDES
 *    modules-annual-pricing §1, which bound the monthly figure as primary and
 *    which the code shipped faithfully (measured: monthly 13.12px/700/navy vs
 *    annual 11.84px/600/muted). The owner overruled it on the principle that
 *    THE BIGGEST NUMBER MUST BE THE ONE HE PAYS — for a 99 900 Ft/év account
 *    that is the yearly total, not the 490 Ft/hó unit price.
 *  • the „+" sign belongs to the SHOP only (`plus`). On an already-owned — or
 *    PAUSED, or cancelled-but-paid — module it read as if a fee were about to
 *    be added to a bill he has already settled.
 *
 * Monthly accounts keep today's wording — an annual figure would be noise.
 *
 * ⛔ MODULE-LEVEL, not a closure, since 2026-09-21: the Áttekintés „kifizette, de üres"
 * rows price modules too, and a second `{price}/hó` literal there would have put two
 * different divisors on one owner's two screens — the same annual account reading
 * 4 900 Ft/év under Modulok and 490 Ft/hó under Áttekintés for the very same module.
 */
/**
 * A shop card's price under a live coupon (ADM3-1, owner ruling „A” 2026-10-03; contract:
 * assets/design-refs/tenant-admin/coupon-first-month/). The coupon is ONE-OFF: the card read
 * „áthúzott 490 Ft, +367 Ft/hó”, which promised a standing monthly fee the next invoice does
 * not carry. So the discounted figure stands for the FIRST fee only, and the standing fee is
 * named next to it. Same floor math as the server (applyOffer); same period as modulePriceForm.
 */
export function couponCardPrice(monthly: number, percent: number, annualMult: number, lang: string, currency?: string): string {
  const hufAmount = moneyIn(currency, lang);
  const per = annualMult > 0 ? annualMult : 1;
  const list = monthly * per;
  const first = Math.floor((monthly * (100 - percent)) / 100) * per;
  const price = esc(hufAmount(list));
  return (
    `<span class="adm-price adm-price--coupon">` +
    `<s>${esc(hufAmount(list))}</s> ` +
    `<b class="adm-price__lead">+${esc(hufAmount(first))}</b> ` +
    (annualMult > 0 ? T(lang, "az első évben") : T(lang, "az első hónapban")) +
    `<em class="adm-price__alt">` +
    (annualMult > 0 ? T(lang, "utána +{price}/év", { price }) : T(lang, "utána +{price}/hó", { price })) +
    `</em></span>`
  );
}

function modulePriceForm(monthly: number, plus: boolean, annualMult: number, lang: string, currency?: string): string {
  const hufAmount = moneyIn(currency, lang);
  const yearly = esc(hufAmount(monthly * annualMult));
  const price = esc(hufAmount(monthly));
  const lead =
    annualMult > 0
      ? plus
        ? T(lang, "+{yearly}/év", { yearly })
        : T(lang, "{yearly}/év", { yearly })
      : plus
        ? T(lang, "+{price}/hó", { price })
        : T(lang, "{price}/hó", { price });
  return (
    `<b class="adm-price__lead">${lead}</b>` +
    // The other period stays readable — dropping it would answer a different
    // question than "what does this module cost me": it is the unit he
    // compares modules on. It is the COMPANION now, not the headline.
    (annualMult > 0 ? `<em class="adm-price__alt">${T(lang, "{price}/hó", { price })}</em>` : "")
  );
}

/**
 * The purchase confirmation — with the DERIVATION when a coupon was applied.
 *
 * ⭐ APPROVED CONTRACT: assets/design-refs/tenant-admin/coupon-visible/ (C változat).
 * Fee → discount → charged, then what happens at renewal. Without a coupon it stays
 * the single sentence it has always been: a receipt whose every line is „−0 Ft" is
 * noise, and the owner ruling was explicit that an empty derivation must not appear.
 *
 * ⛔ THE LIST SEPARATOR IS „ · ", NOT „, ". Six of the fourteen module names contain a
 * comma themselves („Árak, szezonok"), so a comma-joined list of three modules reads
 * as five items — which is exactly how the owner's own screen looked while the
 * invoice next to it said „3 modul".
 */
function chargedNotice(
  applied: ModuleAppliedFlash,
  sub: SubscriptionAdminData | null,
  lang: string,
  huf: (n: number) => string,
  labelOf: (id: string) => string,
): string {
  // ⛔ MINDEN NÉV EGYBEN TÖRIK — a `·` elválasztó önmagában nem elég. Mérve 390 px-en:
  // a sor pont a „Környék, látnivalók" NEVEN BELÜLI vesszőnél tört, lógó vesszővel zárva
  // az első sort, így a három modul megint öt tételnek olvasódott. A `nowrap` a törést az
  // elválasztókra kényszeríti; a leghosszabb név („Amit kínál (felszereltség)") elfér.
  const list = (applied.charged ?? [])
    .map((id) => `<span class="adm-nowrap">${esc(T(lang, labelOf(id)))}</span>`)
    .join(" · ");
  const paid = applied.chargedAmount ?? 0;
  const listPrice = applied.chargedListPrice ?? 0;
  const pct = applied.chargedOfferPercent ?? 0;
  // A kedvezmény csak akkor létezik, ha a listaár TÉNYLEGESEN nagyobb — a paraméter
  // a címsorból jön, és egy kitalált érték hamis levezetést íratna ki.
  const discounted = pct > 0 && listPrice > paid;
  if (!discounted) {
    return T(lang, "A kártyáját megterheltük ({sum}) — mostantól él: {list}. A következő számlán már normál tételként szerepel.", {
      sum: esc(huf(paid)),
      list,
    });
  }
  const row = (k: string, v: string, cls = "") =>
    `<div class="adm-rcpt__row${cls ? ` ${cls}` : ""}"><span>${k}</span><span class="adm-rcpt__v">${v}</span></div>`;
  return (
    T(lang, "Mostantól él: {list}.", { list }) +
    `<div class="adm-rcpt">` +
    row(T(lang, "{n} modul a fordulónapig", { n: String((applied.charged ?? []).length) }), esc(huf(listPrice))) +
    row(
      // ⚠️ The coupon keeps its contract-bound literal (coupon-visible); any OTHER
      // offer is named by offerLabel — the same words as the pay page and invoice.
      !applied.chargedOfferKind || applied.chargedOfferKind === "coupon"
        ? T(lang, "Üdvözlő kedvezmény ({pct}%)", { pct: String(pct) })
        : T(lang, "{name} ({pct}%)", { name: offerLabel(lang, applied.chargedOfferKind), pct: String(pct) }),
      `−${esc(huf(listPrice - paid))}`,
      "adm-rcpt__row--neg",
    ) +
    row(T(lang, "A kártyáját megterheltük"), esc(huf(paid)), "adm-rcpt__row--tot") +
    `</div>` +
    renewalNote(applied.charged ?? [], sub, lang, huf)
  );
}

/**
 * „A kedvezmény egyszeri — …": what the SAME modules will cost on the next invoice.
 *
 * ⛔ MÉRT HIBA (2026-09-28, egy-szállásos telefonos kör, Myrna Haus): a mondat a
 * `chargedListPrice`-ot írta ki — az IDŐARÁNYOS, fordulónapig tartó díjat —, és
 * beégetett „/év"-vel, egy HAVI fiókon. „4 620 Ft/év", miközben a következő számlán a
 * nyolc modul havi listaára áll. Két hiba egy mondatban, mert a mondat a megújítás
 * összegét nem a számlából vette, hanem egy másik számból, ami véletlenül a közelében volt.
 *
 * Now the figure is READ FROM `sub.nextInvoiceItems` — the very rows the „Következő
 * számla" cell totals — × the SAME multiplier that cell uses (annualMultiplier: an
 * annual account or an armed annual switch bills 12 − free months), and the unit
 * follows the account's billing period. One list, one multiplier: the receipt cannot
 * promise a renewal the invoice will not print (feedback_one_rule_two_copies).
 * A charged module that is NOT on the next invoice (cancelled for the period end in
 * the same breath) is not on it here either; with none left, the sentence stays silent
 * rather than promising a number nobody will bill (§B.17).
 */
function renewalNote(
  charged: readonly string[],
  sub: SubscriptionAdminData | null,
  lang: string,
  huf: (n: number) => string,
): string {
  if (!sub) return "";
  const monthly = sub.nextInvoiceItems.filter((i) => charged.includes(i.id)).reduce((s, i) => s + i.price, 0);
  if (monthly <= 0) return "";
  const mult = annualMultiplier(sub);
  const sum = esc(huf(mult > 0 ? monthly * mult : monthly));
  return (
    `<span class="adm-rcpt__note" data-renew-sum="${mult > 0 ? monthly * mult : monthly}">` +
    (mult > 0
      ? T(lang, "A kedvezmény egyszeri — a következő megújításkor {sum}/év díjjal szerepelnek a számlán.", { sum })
      : T(lang, "A kedvezmény egyszeri — a következő megújításkor {sum}/hó díjjal szerepelnek a számlán.", { sum })) +
    `</span>`
  );
}

// ── ADR-0515 · approved plan assets/design-refs/tenant-admin/modulok-dijak („B · Csomag-lépcső”) ──
//
// The owner after testing the Croatian line (2026-11-29): for the tenant it was „teljesen
// átláthatatlan, hogy mi van megvéve, mi nincs megvéve, mi mennyibe kerül”. Measured: the paid
// Modulok tab named no package anywhere, and on an annual view some prices stood without a unit.
// So the top of the tab now answers the three questions in this order:
//   §2 a sticky „Minden ár itt: Havonta | Évente” bar — every price on the page carries its unit
//      and follows the switch (a DISPLAY switch; paying annually stays the „Váltok éves
//      fizetésre” path of the Előfizetés card);
//   §1 the fee in ONE number, and under it the package name + what is bought on top of it;
//   §3 the package ladder: the three packages side by side (tabs on a phone), the tenant's own
//      highlighted, „Erre váltok” with the difference — which only TICKS the cart (§8: every
//      change still passes the cart and its confirmation).

/** What the owner owns and pays for — no trial grant, no try, no pending cancellation. */
function ownedModuleIds(mv: TenantModuleView): Set<string> {
  const out = new Set<string>();
  for (const m of mv.modules) {
    if (m.spine) out.add(m.id);
    else if (m.active && !m.trialGrant && !m.tryUntil && !m.cancelAtPeriodEnd) out.add(m.id);
  }
  return out;
}

/**
 * A price that follows the „Havonta | Évente” switch (§2). `monthly` × the annual multiplier,
 * plus `domainMonthly` × 12 — the own domain is billed for 12 months a year, not (12 − free)
 * (ADR-0109 ⑥). The client re-renders every `.adm-pp` from these attributes.
 */
function periodPrice(
  money: (n: number) => string,
  lang: string,
  monthly: number,
  annual: boolean,
  mult: number,
  opts: { domainMonthly?: number; plus?: boolean; signed?: boolean; noUnit?: boolean } = {},
): string {
  const d = opts.domainMonthly ?? 0;
  const v = annual ? monthly * mult + d * 12 : monthly + d;
  const sign = opts.signed ? (v > 0 ? "+" : v < 0 ? "−" : "") : opts.plus ? "+" : "";
  const amount = sign + money(Math.abs(v));
  const text = opts.noUnit
    ? amount
    : annual
      ? T(lang, "{price}/év", { price: amount })
      : T(lang, "{price}/hó", { price: amount });
  return (
    `<span class="adm-pp" data-pm="${monthly}"${d ? ` data-pd="${d}"` : ""}` +
    `${opts.plus ? ` data-plus="1"` : ""}${opts.signed ? ` data-signed="1"` : ""}${opts.noUnit ? ` data-nounit="1"` : ""}>` +
    `${esc(text)}</span>`
  );
}

function modulesOverview(
  mv: TenantModuleView,
  sub: SubscriptionAdminData,
  lang: string,
  o: {
    readonly renewDate: string;
    readonly previewHref: (focus: string) => string;
  },
): string {
  const packages = mv.packages ?? [];
  const money = moneyIn(mv.currency ?? sub.currency, lang);
  // The subscription's own setting first (the invoice's truth), the region's for a fixture.
  const free = sub.annualFreeMonths ?? mv.annualFreeMonths;
  const mult = 12 - free;
  const annual = sub.billingPeriod === "annual" || sub.pendingAnnual;
  const pp = (monthly: number, opts: Parameters<typeof periodPrice>[5] = {}) =>
    periodPrice(money, lang, monthly, annual, mult, opts);
  const closing = sub.cancelAtPeriodEnd;

  const owned = ownedModuleIds(mv);
  const orderable = new Set(mv.modules.map((m) => m.id));
  const priceOf = (id: string): number => {
    const m = mv.modules.find((x) => x.id === id);
    return m && !m.spine ? m.priceMonthly : 0;
  };
  const labelOf = (id: string): string => T(lang, mv.modules.find((x) => x.id === id)?.label ?? id);
  // The fee as the owner pays it from now on: base + owned modules (a superseded one is not
  // billed — isBilledModule) + the own domain's fee when it is a separate line.
  const modulesFee =
    mv.baseMonthly +
    mv.modules.filter((m) => owned.has(m.id) && !m.spine && !m.supersededBy).reduce((s, m) => s + m.priceMonthly, 0);
  const domainMonthly = sub.domainFee?.monthly ?? 0;
  const { tier: myTier, extras } = packageOf(packages, owned, orderable);
  const tries = mv.modules.filter((m) => m.tryUntil);

  // ── §2 the period bar ──
  const perBar =
    `<div class="adm-per" id="adm-per" data-per="${annual ? "y" : "m"}" data-mult="${mult}">` +
    `<span class="adm-per__l">${T(lang, "Minden ár itt:")}</span>` +
    `<span class="adm-per__seg" role="group" aria-label="${esc(T(lang, "Minden ár itt:"))}">` +
    `<button type="button" data-per-set="m" aria-pressed="${annual ? "false" : "true"}">${T(lang, "Havonta")}</button>` +
    `<button type="button" data-per-set="y" aria-pressed="${annual ? "true" : "false"}">${T(lang, "Évente — {n} hónap ajándék", { n: String(free) })}</button>` +
    `</span>` +
    `<b class="adm-per__now" data-per-show="m"${annual ? " hidden" : ""}>${T(lang, "HAVI díj")}</b>` +
    `<b class="adm-per__now" data-per-show="y"${annual ? "" : " hidden"}>${T(lang, "ÉVES díj — {paid} havi díj 12 hónapért", { paid: String(mult) })}</b>` +
    `</div>`;

  // ── §1 the fee in one number ──
  const pkgName = myTier ? T(lang, "{name} csomag", { name: T(lang, myTier.label) }) : T(lang, "Egyedi összeállítás");
  const pkgLine =
    [pkgName, ...extras.map(labelOf)].join(" + ") +
    (domainMonthly > 0 ? ` + ${T(lang, "Saját webcím")}` : "");
  const tryLine = tries.length
    ? `<div class="adm-fee__try">${T(lang, "Kipróbálja, ingyen: {list}", {
        list: tries
          .map((m) => `${esc(labelOf(m.id))} (${T(lang, "{date}-ig", { date: esc(formatDayStem(m.tryUntil!, lang)) })})`)
          .join(" · "),
      })}</div>`
    : "";
  const nextLine = closing
    ? T(lang, "Az előfizetését lemondta: {date} napján zárul. Nem terhelünk, és fizetési linket sem küldünk.", { date: esc(o.renewDate) })
    : sub.autoCharge
      ? T(lang, "Következő terhelés: {date}", { date: esc(o.renewDate) }) + (sub.cardLabel ? ` · ${esc(sub.cardLabel)}` : "")
      : T(lang, "Következő díjbekérő: {date}", { date: esc(o.renewDate) });
  const feeCard =
    `<section class="adm-card adm-fee" id="adm-fee">` +
    `<div class="adm-fee__main"><div class="adm-fee__l">${T(lang, "Az Ön díja most")}</div>` +
    `<div class="adm-fee__n">${pp(modulesFee, { domainMonthly })}</div>` +
    `<div class="adm-fee__pkg" data-fee-pkg>${esc(pkgLine)}</div>${tryLine}</div>` +
    `<div class="adm-fee__next">${nextLine}</div>` +
    `</section>`;

  if (!packages.length) return perBar + feeCard;

  // ── §3 the package ladder ──
  const pkgMonthly = (p: PackageTierView) =>
    mv.baseMonthly + p.modules.filter((id) => orderable.has(id)).reduce((s, id) => s + priceOf(id), 0);
  const anyDomain = packages.some((p) => p.domain);
  // The base-fee row first (it is in every package), then catalog order — as the plan shows it.
  const rows = mv.modules
    .filter((m) => m.spine || packages.some((p) => p.modules.includes(m.id)) || owned.has(m.id) || m.tryUntil)
    .sort((a, b) => Number(b.spine) - Number(a.spine));
  const sel = myTier?.tier ?? packages[packages.length - 1]!.tier;
  const head =
    `<div class="adm-lad__row adm-lad__row--head">` +
    `<div class="adm-lad__name"><h2>${T(lang, "Mi van a csomagokban")}</h2>` +
    `<p class="citui-hint">${T(lang, "Az árban benne van az alapdíj ({base}).", { base: pp(mv.baseMonthly) })}` +
    (anyDomain ? ` ${T(lang, "A saját webcím a pipával jelölt csomagok része.")}` : "") +
    `</p></div>` +
    packages
      .map((p) => {
        const mine = myTier?.tier === p.tier;
        const diff = pkgMonthly(p) - modulesFee;
        const act = mine
          ? `<span class="adm-lad__mine">${ic("check", 14)}<span>${T(lang, "Ön ezt használja")}</span></span>`
          : closing
            ? ""
            : `<button type="button" class="citui-btn citui-btn--ghost adm-lad__go" data-pkg-go="${esc(p.tier)}"` +
              ` data-pkg-mods="${esc(p.modules.filter((id) => orderable.has(id)).join(","))}">${T(lang, "Erre váltok")}</button>` +
              (diff !== 0
                ? `<span class="adm-lad__diff">${T(lang, "{diff} a mostanihoz", { diff: pp(diff, { signed: true, noUnit: true }) })}</span>`
                : "");
        return (
          `<div class="adm-lad__col${mine ? " is-mine" : ""}" data-col="${esc(p.tier)}">` +
          `<b class="adm-lad__pkg">${esc(T(lang, p.label))}</b>` +
          `<span class="adm-lad__price">${pp(pkgMonthly(p))}</span>${act}</div>`
        );
      })
      .join("") +
    `</div>`;
  const cell = (p: PackageTierView, id: string): string => {
    const mine = myTier?.tier === p.tier;
    const inner = p.modules.includes(id)
      ? `<span class="adm-lad__yes" title="${esc(T(lang, "benne van"))}">${ic("check", 16)}</span>`
      : mine && owned.has(id)
        ? `<span class="adm-lad__extra">${T(lang, "+ külön")}</span>`
        : mine && mv.modules.find((m) => m.id === id)?.tryUntil
          ? `<span class="adm-lad__extra">${T(lang, "kipróbálja")}</span>`
          : `<span class="adm-lad__no" aria-label="${esc(T(lang, "nincs benne"))}">—</span>`;
    return `<div class="adm-lad__col${mine ? " is-mine" : ""}" data-col="${esc(p.tier)}">${inner}</div>`;
  };
  const body = rows
    .map((m) => {
      const sub2 = m.spine
        ? T(lang, "alapdíj része")
        : `${pp(m.priceMonthly)} ${T(lang, "külön")}`;
      const name = domAnchorsOf(m.id).length
        ? `<a href="${o.previewHref(m.id)}" target="_blank" rel="noopener" data-pv="${esc(m.id)}">${esc(labelOf(m.id))}</a>`
        : esc(labelOf(m.id));
      return (
        `<div class="adm-lad__row"><div class="adm-lad__name"><b>${name}</b><small>${sub2}</small></div>` +
        packages.map((p) => cell(p, m.id)).join("") +
        `</div>`
      );
    })
    .join("");
  const domainRow = anyDomain
    ? `<div class="adm-lad__row"><div class="adm-lad__name"><b>${T(lang, "Saját webcím")}</b></div>` +
      packages
        .map(
          (p) =>
            `<div class="adm-lad__col${myTier?.tier === p.tier ? " is-mine" : ""}" data-col="${esc(p.tier)}">` +
            (p.domain
              ? `<span class="adm-lad__yes">${ic("check", 16)}</span>`
              : `<span class="adm-lad__no">—</span>`) +
            `</div>`,
        )
        .join("") +
      `</div>`
    : "";
  const tabs =
    `<div class="adm-lad__tabs" role="tablist">` +
    packages
      .map(
        (p) =>
          `<button type="button" role="tab" data-lad-tab="${esc(p.tier)}" aria-selected="${p.tier === sel ? "true" : "false"}">` +
          `${esc(T(lang, p.label))}${myTier?.tier === p.tier ? ` <small>${T(lang, "az Öné")}</small>` : ""}</button>`,
      )
      .join("") +
    `</div>`;
  const ladder =
    `<section class="adm-card adm-lad" id="adm-lad" data-sel="${esc(sel)}">` +
    tabs +
    `<div class="adm-lad__grid">${head}${body}${domainRow}</div>` +
    `</section>`;
  return perBar + feeCard + ladder;
}

export function modulesSection(
  mv: TenantModuleView,
  sub: SubscriptionAdminData | null,
  applied: ModuleAppliedFlash | null,
  contactEmail: string,
  domainSettle: DomainSettleState | null = null,
  lang = "hu",
  /** freeze-state-v2 ⑨: a felfüggesztett hoszt címe — amit a látogató MA lát. */
  guestViewUrl: string | null = null,
  /**
   * ADR-0192 ④.4 — does this tenant have 2+ bookable units? Handed IN because
   * this render is synchronous, and ⛔ defaulting to "unknown" is the fail-closed
   * reading on purpose: a caller that forgets it shows the dependency, it does not
   * silently drop it.
   */
  multiUnit: MultiUnitState = "unknown",
  /**
   * A RUNNING free trial (Elek 2026-10-09, lelet 6/13): every module is switched on
   * and nothing is owed. Without it the tab spoke the purchase language — „Minden
   * elérhető modult megvett", and a count that did not match the rows below.
   * ADR-0354 "C" (approved 2026-10-10): the tab is then trialModulesTab() — no prices,
   * no per-row buying; the ONE way on is the full configurator behind the button.
   */
  trial: TrialAdminState | null = null,
): string {
  if (trial?.status === "active") return trialModulesTab(mv, trial, lang, applied);
  const huf = moneyIn(mv.currency ?? sub?.currency, lang);
  // The anniversary the owner reads a dozen times on this page. It arrives in
  // STORAGE form (`2027-09-10`) and used to be printed raw into every one of
  // those sentences — an ISO stamp in the middle of Hungarian prose, next to a
  // checkout that writes "2027. 09. 13." (Elek FK-001 H1). Two forms, because
  // the sentence decides: `renewDate` stands alone, `renewDateS` is for the
  // ones that append their own suffix ("-ig", "-án", "-i") and must not carry
  // a dot before it. The raw value stays available for date arithmetic below.
  const renewDateISO = sub?.periodEnd ?? "";
  const renewDate = formatDay(renewDateISO, lang);
  const renewDateS = formatDayStem(renewDateISO, lang);
  // ADR-0113 ②: months the first charge covers — the SAME rule the order is
  // priced with (moduleUpsell), so the bar can never promise a different amount.
  const fcMonths = sub ? proratedFirstChargeMonths(sub.billingPeriod, new Date(renewDateISO), subRegion(sub)) : 1;
  const labelOf = (id: string) => mv.modules.find((m) => m.id === id)?.label ?? id;

  // ── ADR-0080 ⑥ · approved plan "A — Teendő-kártya"
  //    (assets/design-refs/console/freeze-state/) ──
  //
  // The freeze used to be a thin banner INSIDE the subscription card, where the
  // card head's negative top margin (full-bleed navy band) overlapped its bottom
  // edge, and where the amount owed never appeared at all. It is now its own
  // card ABOVE everything: the debt is the biggest figure on the screen and the
  // settle button sits directly under it — not 3 000 pixels away next to a
  // different purchase.
  const frozen = sub?.status === "frozen";
  let stateCard = "";
  if (sub && frozen) {
    stateCard = frozenStateBlock(sub, lang, false, guestViewUrl);
  } else if (sub?.restoredOn) {
    // The return is as loud as the freeze was (ADR-0080 ⑥) — same slot, same
    // weight, green. Until now the only positive signal was an absence.
    stateCard =
      `<section class="adm-card adm-state adm-state--ok">` +
      `<div class="adm-card__head adm-state__head"><span class="adm-sub__dot adm-state__dot"></span>` +
      `<h2>${T(lang, "A honlapja újra elérhető")}</h2></div>` +
      `<div class="adm-state__grid"><div class="adm-state__text">` +
      `<p>${T(lang, "A díj rendezve — {date} óta a látogatói ismét elérik az oldalát, változatlan tartalommal.", { date: esc(formatDay(sub.restoredOn, lang)) })}</p>` +
      // ── Elek FK-006b ZAVAROS-1: MELY IDŐSZAKOT fizette ki? ──────────────────
      // A sáv eddig kimondta, hogy „rendezve", de nem azt, hogy MEDDIG — a tulaj a
      // visszakapcsolás után nem tudta megmondani, meddig van rendezve a
      // szolgáltatása. Az összeg csak akkor áll itt, ha BIZONYLAT igazolja (§B.17).
      (sub.settled
        ? `<p class="adm-state__period">` +
          (sub.settled.amount === null
            ? T(lang, "Ezzel a {from} – {to} időszak van rendezve.", {
                from: esc(formatDay(sub.settled.periodStart, lang)),
                to: esc(formatDay(sub.settled.periodEnd, lang)),
              })
            : T(lang, "Ezzel a {from} – {to} időszak van rendezve, {amount}.", {
                from: esc(formatDay(sub.settled.periodStart, lang)),
                to: esc(formatDay(sub.settled.periodEnd, lang)),
                amount: esc(huf(sub.settled.amount)),
              })) +
          `</p>`
        : "") +
      // ── Elek FK-006b ZAVAROS-2: hivatkozik a számlára, de nem vezet el hozzá ──
      // „Ha a levél nem jött meg, a tulajnak találgatnia kell." A link CSAK akkor
      // áll itt, ha a bizonylatot tényleg megtaláltuk — különben a mondat marad a
      // régi, és nem ígérünk olyan lapot, amit nem tudunk megnyitni.
      (sub.settled?.invoiceId
        ? `<p class="citui-hint">` +
          T(lang, "A számlát elküldtük e-mailben; az automatikus kártyaterhelés a következő fordulónaptól újra él.") +
          `<br><a class="adm-state__doc" href="/admin?tab=dokumentumok&q=${encodeURIComponent(sub.settled.invoiceNumber ?? "")}">` +
          (sub.settled.invoiceNumber
            ? T(lang, "{no} megnyitása a Dokumentumok közt ▸", { no: esc(sub.settled.invoiceNumber) })
            : T(lang, "Megnyitom a Dokumentumok közt ▸")) +
          `</a></p>`
        : `<p class="citui-hint">${T(lang, "A számlát elküldtük e-mailben; az automatikus kártyaterhelés a következő fordulónaptól újra él.")}</p>`) +
      `</div></div></section>`;
  }
  // The past_due warning stays a banner — but OUTSIDE the card, because the card
  // head's negative top margin was eating its bottom border (measured 2026-09-11).
  const banner =
    sub?.status === "past_due"
      ? `<div class="adm-banner adm-banner--warn"><b>${T(lang, "Rendezetlen díj.")}</b> ` +
        `${T(lang, "A {date}-i számla még nincs kifizetve. Kérjük, rendezze, különben a honlapot fel kell függesztenünk.", { date: esc(renewDateS) })}` +
        (sub.payUrl
          ? `<br><a class="citui-btn citui-btn--primary" href="${esc(sub.payUrl)}">${T(lang, "Díj rendezése")}</a>`
          : "") +
        `</div>`
      : "";

  /**
   * What the base fee buys — NAMED FROM THE CURRENT STATE OF THE SPINE SLOT.
   *
   * ⛔ Owner decision, 2026-09-14: the label used to enumerate „időpontkérés"
   * unconditionally, and on a page that ALSO marked that very module „nem
   * számítjuk" because „Online foglalás" had taken its place. Measured on the
   * rendered tab (annual, booking owned): both the OPEN invoice list and the
   * summary said „Alapdíj (honlap + időpontkérés)" — 3 900 Ft and 39 000 Ft —
   * while the Időpontkérés row said it is replaced and not counted. Two labels,
   * one screen, one of them necessarily false.
   *
   * The slot itself is always in the base fee; only its OCCUPANT changes. So the
   * label names the CAPABILITY when the named module is not the one running
   * (`feedback_label_must_derive_from_predicate`) — and the module's own row,
   * right above, says which module stands there now.
   *
   * ⛔ ONE source, TWO consumers (the invoice list and the summary cell): the
   * previous copy-paste is exactly the shape that produced 60 700 vs 53 800 on
   * this very tab (`feedback_one_rule_two_copies`).
   * ⛔ The „nem számítjuk" chip is NOT touched — `modules-billing` §8 binds it
   * („a sor elhalványul, az ok kimondva"). Only the false half is fixed.
   */
  const spineSlot = mv.modules.find((m) => m.spine && m.active) ?? null;
  const baseLabel = !spineSlot
    ? T(lang, "Alapdíj (honlap)")
    : spineSlot.supersededBy
      ? T(lang, "Alapdíj (honlap + kapcsolatfelvétel)")
      : T(lang, "Alapdíj (honlap + időpontkérés)");

  // ── subscription card ──
  let subCard = "";
  if (sub) {
    const dotCls =
      sub.status === "frozen" ? " adm-sub__dot--bad" : sub.status === "past_due" ? " adm-sub__dot--warn" : "";
    const itemRows =
      `<div class="adm-sub__row"><span>${baseLabel}</span><b>${esc(huf(mv.baseMonthly))}</b></div>` +
      sub.nextInvoiceItems
        .map(
          (i) =>
            `<div class="adm-sub__row"><span>${esc(T(lang, i.label))}${i.isNew ? ` <span class="adm-sub__new">· ${T(lang, "új")}</span>` : ""}</span><b>${esc(huf(i.price))}</b></div>`,
        )
        .join("") +
      // Elek B4: the own domain is ON the next invoice (the renewal mint bills it) — the
      // list must show it, or the rows do not add up to the total above them. On an
      // annual invoice it is 12 months, not the (12 − free) of the modules (ADR-0109 ⑥).
      (sub.domainFee
        ? `<div class="adm-sub__row" data-domain-fee><span>${T(lang, "Saját webcím")} (${esc(sub.domainFee.domain)})</span><b>${
            sub.billingPeriod === "annual" || sub.pendingAnnual
              ? T(lang, "{price}/hó × {n} hónap", { price: esc(huf(sub.domainFee.monthly)), n: "12" })
              : esc(huf(sub.domainFee.monthly))
          }</b></div>`
        : "") +
      // Elek K4: package content today — say BEFORE a downgrade that the fee then starts
      // (the configurator's own sentence, ADR-0360 ②).
      (sub.domainInPackage
        ? `<p class="adm-sub__note" data-domain-pkg>${T(lang, "A saját cím a választott csomag része, ezért nincs külön havidíja; ha később kisebb csomagra vált, a díja {price}/hó.", { price: esc(huf(sub.domainInPackage.outsideMonthly)) })}</p>`
        : "");
    // ── ADR-0088 §8 (approved B plan: design-refs/console/period-switch) ──
    // monthly + not armed → savings box with the switch CTA; armed → green
    // confirmation with the HONEST effective date, the finality sentence and
    // the revert button; annual → a quiet cadence line, no revert (the paid
    // year is final — owner ruling 2026-09-01).
    const annual = sub.billingPeriod === "annual";
    const effDate = formatDay(sub.pendingEffectiveDate ?? renewDateISO, lang);
    const nextCell = sub.pendingAnnual
      ? `${esc(huf(sub.annualTotal))} <span class="adm-sub__evchip">${T(lang, "éves")}</span>`
      : esc(huf(annual ? sub.annualTotal : sub.nextInvoiceTotal));
    // "Jelenlegi díj" = the RUNNING period, in both cadences. The annual branch used
    // to print sub.annualTotal, which is the NEXT invoice: with a module cancelled
    // for the period end it showed 53 800 Ft/év under a "jelenlegi" label while the
    // tenant had in fact paid 60 700 Ft for the year — and it printed the very same
    // figure as the cell beside it, so one of the two was necessarily mislabelled.
    // mv.totalMonthly is the current recurring fee: it keeps a cancelled-but-paid
    // module, and already drops the spine, the superseded and the one-off products.
    // 0156: at the prices valid on the running period's START (subscriptionAdmin.currentMonthly) — a scheduled
    // raise that took effect during the period does not rewrite what was paid for it.
    const curMonthly = sub.currentMonthly ?? mv.totalMonthly;
    const currentAnnual = curMonthly * (12 - (sub.currentFreeMonths ?? sub.annualFreeMonths));
    const feeCell = annual
      ? T(lang, "{price}/év", { price: esc(huf(currentAnnual)) })
      : T(lang, "{price}/hó", { price: esc(huf(curMonthly)) });
    let periodBlock = "";
    // ⛔ NEM FAGYÁS ALATT. A SZEMEMMEL találtam meg a szállított lapon (az őröm nem
    // fogta): a felfüggesztés-blokk alatt ott virított a „2 hónap ajándék évente ·
    // 102 700 Ft · Váltok éves fizetésre" ajánlat. Két baj egyszerre: ① eladási
    // ajánlat annak, akit épp dunningolunk (ADR-0119 ⑥ szelleme: a bolt zárva), és
    // ② egy 102 700 Ft-os szám DÖNTÉSI pozícióban, közvetlenül a rendezendő
    // tartozás mellett — épp az a zaj, amit ez a kör megszüntetni hivatott
    // (freeze-state-v2 ①). Az ütem-váltás ráadásul a KÖVETKEZŐ fordulónapon lépne
    // életbe, az pedig addig nem létezik, amíg a tartozás áll.
    if (!frozen && !annual && !sub.pendingAnnual && sub.status !== "cancelled" && !sub.cancelAtPeriodEnd) {
      periodBlock =
        `<div class="adm-annual">` +
        `<h3>${T(lang, "{n} hónap ajándék évente", { n: String(sub.annualFreeMonths) })}</h3>` +
        `<p>${T(lang, "Éves fizetésre váltva 12 hónapot kap {paid} havi díj áráért — a mostani modul-készletével ez {save} megtakarítás évente.", { paid: String(12 - sub.annualFreeMonths), save: esc(huf(sub.annualSavings)) })}</p>` +
        `<div class="adm-annual__nums"><b>${esc(huf(sub.annualTotal))}</b><span>${T(lang, "/ év · {eq}/hó-nak felel meg", { eq: esc(huf(Math.round(sub.annualTotal / 12))) })}</span></div>` +
        `<form method="POST" action="/admin/subscription/period-annual">` +
        `<button class="adm-annual__cta" type="submit">${T(lang, "Váltok éves fizetésre a következő fordulónaptól")}</button>` +
        `</form>` +
        `</div>`;
    } else if (sub.pendingAnnual) {
      periodBlock =
        `<div class="adm-applied" role="status"><b>${T(lang, "Kész.")}</b> ` +
        T(lang, "A váltás a következő fordulónaptól ({date}) él — a következő éves számla {price} lesz (12 hónap, ebből {n} ajándék). Most nem fizet semmit.", {
          date: esc(effDate),
          price: esc(huf(sub.annualTotal)),
          n: String(sub.annualFreeMonths),
        }) +
        ` <b>${T(lang, "A fordulónapig meggondolhatja magát; az éves számla kifizetése után a váltás végleges, az éves díj a teljes évre szól.")}</b>` +
        `<form method="POST" action="/admin/subscription/period-monthly">` +
        `<button class="adm-annual__undo" type="submit">${T(lang, "Mégsem — maradok a havi fizetésnél")}</button>` +
        `</form>` +
        `</div>`;
    } else if (annual) {
      periodBlock = `<p class="adm-annual__now">${T(lang, "Fizetés üteme: éves ({n} hónap ajándékkal) · a következő megújulás: {date}.", { n: String(sub.annualFreeMonths), date: esc(renewDateS) })}</p>`;
    }
    // ── ADR-0088 ⑨ (approved B plan: design-refs/console/mandate-coupon) ──
    // The stored-card mandate has been charging since ADR-0080 ④ while being
    // invisible here. It is now stated, and revoking it is TWO steps: the button
    // opens a confirm dialog that spells out the consequences (owner ruling
    // 2026-09-01) — a one-click revoke would drop the tenant into the dunning
    // ladder without them realising what they gave up.
    // Elek P-4 (2026-10-14): after „Előfizetés lemondása” every surface still promised the
    // next charge („Következő számla … 5 180 Ft”, „díjfizetési kötelezettség változatlan”).
    // A cancelled subscription closes at the period end — that is what each line says now.
    const closing = sub.cancelAtPeriodEnd && !frozen;
    const mandateBlock = sub.autoCharge
      ? frozen
        ? // An "enabled, nothing to do" mandate under a suspension notice is the
          // exact contradiction the owner caught (2026-09-11). Under a freeze the
          // mandate is the reason the ladder ran at all: the charge FAILED. Say so.
          `<div class="adm-mand">` +
          `<div class="adm-mand__ico">${ic("card")}</div>` +
          `<div class="adm-mand__txt">` +
          `<span class="adm-mand__pill adm-mand__pill--off">${T(lang, "NEM SIKERÜLT")}</span>` +
          `<h3>${T(lang, "Az automatikus kártyaterhelés elakadt")}</h3>` +
          // ⛔ ÖTÖDIK „fenti" (tulajdonosi utasítás, 2026-09-15). A bejelentés négy
          // irány-szót sorolt fel a visszajelző sávban; ez az ÖTÖDIK a blokk SAJÁT
          // szövegében ült („A fenti befizetéssel…"), és a horgony 390px-es mérésének
          // képén bukkant elő. Ugyanaz a hibaosztály: az irány a képernyő-magasságtól függ.
          //   ⚠️ DE ITT NEM A GOMB NEVE A MEGOLDÁS, és ezt egy IDEGEN ŐR mérte ki. Az első
          // javításom a `settleBtnLabel`-lel nevezte meg az utat — az viszont az ÖSSZEGET is
          // viseli („Befizetem — 10 270 Ft"), és a `frozen-settle-check` azonnal pirosra ment:
          // a jóváhagyott „B — Rendezés-képernyő" kontraktus szerint a tartozás összege CSAK a
          // fagyás-blokkban állhat (a nagy szám + a gomb felirata), mert egy harmadik
          // előfordulás más felirat alatt azt kelti, hogy KÉTSZER kell fizetni. Ezért ez a
          // mondat nem mutat és nem idéz, hanem a tényt mondja ki — irány, név és szám nélkül.
          // A kattintható kijáratot a visszajelző sáv viszi; ott van neki helye.
          `<p>${T(lang, "A mentett kártyáról nem sikerült levonni a díjat, ezért a terhelés leállt. A díj befizetésével a megbízás újra él — addig a díjat Önnek kell rendeznie.")}</p>` +
          // ⛔ Measured 2026-09-13 (Elek FK-006a): the ONLY control on this block
          // was "Megbízás visszavonása" — on a stuck charge the single offered
          // action was to give up. The plan (freeze-state-v2 §⑤) requires a
          // FORWARD action.
          //   ⚠️ Mindkettő VALÓDI utat kínál — fake gombot nem teszünk ki
          // (feedback_gate_must_not_refuse_the_paying_customer).
          //   ① „Újrapróbálom ezzel a kártyával" → a tárolt kártya ÚJRA terhelése.
          // A leggyakoribb elutasítás a fedezethiány: ha a tulaj közben feltöltötte
          // a kártyát, egy kattintás elég. A létra a FAGYÁS UTÁN már nem próbálkozik,
          // tehát magától SOHA nem jönne vissza érte. A korlátok (türelmi idő,
          // sorozat-vég) a szerveren, egy feltételes UPDATE WHERE-jében ülnek.
          //   ② „Másik kártyával fizetek" → a fizetési link: a tárolt megbízást a
          // kártyatársasági szabály szerint csak 3DS-sel megerősített,
          // ügyfél-kezdeményezett fizetés adhatja meg újra, tehát az OTT megadott
          // kártya lesz az új megbízás.
          `<form method="POST" action="/admin/subscription/retry-charge" style="display:inline">` +
          `<button class="citui-btn citui-btn--primary adm-mand__btn adm-mand__btn--go" type="submit">${T(lang, "Újrapróbálom ezzel a kártyával")}</button>` +
          `</form>` +
          (sub.payUrl
            ? `<a class="citui-btn citui-btn--ghost adm-mand__btn" href="${esc(sub.payUrl)}">${esc(otherCardBtnLabel(lang))}</a>` +
              `<p class="adm-mand__hint">${T(lang, "A „Másik kártyával fizetek” úton megadott kártya lesz az új megbízás — a bankkártyás megerősítés miatt csak így adható meg.")}</p>`
            : "") +
          // The exit stays open (ADR-0119 ⑥) but it is no longer the loudest
          // thing here — and it says out loud what it does NOT do.
          `<p class="adm-mand__hint"><button class="adm-mand__quiet" type="button" data-mand-revoke>${T(lang, "Megbízás visszavonása")}</button> ` +
          `<span>${T(lang, "— a rendezetlen díj ettől nem szűnik meg.")}</span></p>` +
          `</div></div>`
        : `<div class="adm-mand">` +
          `<div class="adm-mand__ico">${ic("card")}</div>` +
          `<div class="adm-mand__txt">` +
          (closing
            ? `<span class="adm-mand__pill adm-mand__pill--off">${T(lang, "LEMONDVA — NEM TERHELÜNK")}</span>`
            : `<span class="adm-mand__pill adm-mand__pill--on">${T(lang, "BEKAPCSOLVA")}</span>`) +
          `<h3>${T(lang, "Automatikus kártyaterhelés")}</h3>` +
          `<p>${closing ? T(lang, "Az előfizetését lemondta: {date} napján zárul. Nem terhelünk, és fizetési linket sem küldünk.", { date: esc(renewDate) }) : T(lang, "A fordulónapon magától levonjuk a díjat a mentett kártyáról — nincs teendője. A terhelés előtt 3 nappal e-mailt küldünk.")}</p>` +
          `<button class="adm-mand__btn" type="button" data-mand-revoke>${T(lang, "Megbízás visszavonása")}</button> ` +
          // ADR-0226 (wallet ⑨): the card itself lives on ONE surface — link, do not copy.
          `<a class="adm-mand__btn" href="/admin?tab=penztarca">${T(lang, "Pénztárca — melyik kártya, csere")}</a>` +
          `</div></div>`
      : `<div class="adm-mand">` +
        `<div class="adm-mand__ico">${ic("card")}</div>` +
        `<div class="adm-mand__txt">` +
        (closing
          ? `<span class="adm-mand__pill adm-mand__pill--off">${T(lang, "LEMONDVA — NEM TERHELÜNK")}</span>`
          : `<span class="adm-mand__pill">${T(lang, "KIKAPCSOLVA")}</span>`) +
        `<h3>${T(lang, "Fizetés díjbekérővel")}</h3>` +
        `<p>${closing ? T(lang, "Az előfizetését lemondta: {date} napján zárul. Nem terhelünk, és fizetési linket sem küldünk.", { date: esc(renewDate) }) : T(lang, "A fordulónapon fizetési linket küldünk e-mailben, amit Önnek kell kiegyenlítenie. A díjfizetési kötelezettség változatlan.")}</p>` +
        // HONEST re-grant: a stored credential is bound by the card scheme to a
        // 3DS-challenged, customer-initiated payment, so there is no button that
        // can switch this back on by itself. The next pay-link payment re-grants
        // it — which is exactly what we say, instead of offering a fake switch.
        // ADR-0226 (wallet ⑨): the re-grant has a real path now — the Pénztárca's
        // "Kártya megadása" (a 3DS round without a purchase). The old sentence
        // ("only at the next pay-link") is no longer the whole truth.
        `<p class="adm-mand__hint">${T(lang, "Újra bekapcsolni a Pénztárcában tud, a „Kártya megadása” gombbal (bankkártyás megerősítéssel) — vagy a következő fizetési link kiegyenlítésekor: az a fizetés is megadja a megbízást.")}</p>` +
        `<a class="adm-mand__btn" href="/admin?tab=penztarca">${T(lang, "Pénztárca — kártya megadása")}</a>` +
        (sub.payUrl
          ? `<a class="adm-mand__btn" href="${esc(sub.payUrl)}">${T(lang, "Díj rendezése és megbízás megadása")}</a>`
          : "") +
        `</div></div>`;

    subCard =
      `<section class="adm-card" id="adm-subcard">` +
      `<div class="adm-card__head"><span class="adm-sub__dot${dotCls}"></span><h2>${T(lang, "Előfizetés")}</h2>${helpLink("admin.subscription", lang)}</div>` +
      `<div class="adm-sub">` +
      `<div class="adm-sub__cell"><div class="adm-sub__l">${T(lang, "Fordulónap")}</div><div class="adm-sub__v">${annual ? T(lang, "évente, {day}", { day: formatMonthDay(sub.renewDay, lang) }) : T(lang, "minden hónap {day}", { day: formatMonthDay(sub.renewDay, lang) })}</div></div>` +
      // ⛔ Fagyás alatt ez a cella UGYANAZT a számot mondta, mint a fenti
      // „Rendezendő tartozás" — mindkettő ugyanabból a modul-készletből jön, tehát
      // egy havi fiókon szükségszerűen egyezik. Két azonos szám két felirat alatt =
      // a tulaj nem tudja, egyszer vagy kétszer fizet (freeze-state-v2 ①).
      //   A cella nem hazudott; egyszerűen NEM EZ a kérdés, amíg tartozás van.
      // Helyette azt mondja meg, ami ilyenkor valóban érdekes: mi lesz a díj,
      // MIUTÁN rendezte — és ehhez nem kell újra kiírni a tartozás összegét.
      (frozen
        ? `<div class="adm-sub__cell"><div class="adm-sub__l">${T(lang, "A honlapja díja")}</div>` +
          `<div class="adm-sub__v adm-sub__v--date">${T(lang, "változatlan")}</div>` +
          `<div class="adm-sub__note">${T(lang, "A felfüggesztés nem drágítja meg — a fenti tartozás rendezésével minden a régi.")}</div></div>`
        : `<div class="adm-sub__cell"><div class="adm-sub__l">${T(lang, "Jelenlegi díj")}</div><div class="adm-sub__v">${feeCell}</div></div>`) +
      // ⛔ FAGYÁS ALATT EZ A CELLA NEM ÍRHAT KI ÖSSZEGET (tulajdonosi döntés,
      // 2026-09-14 — freeze-state-v2 kontraktus ①). Mérve a régi kódon: a cella
      // ugyanazt a 10 270 Ft-ot mutatta, mint a fölötte álló „Rendezendő
      // tartozás" — és a hozzá írt dátum a `periodEnd` volt, vagyis a FAGYÁS
      // ELŐTTI, MÁR ELMÚLT nap. Egy képernyőn két szám, az egyik „következő"
      // néven a múltból: a tulaj nem tudta, egyszer vagy kétszer fizet.
      //   A rendezés utáni fordulónap NEM új számítás: az `arrears.periodEnd`,
      // vagyis pontosan az a nap, ameddig a dunningolt megújulás-order kifizetése
      // előre viszi az előfizetést — ugyanaz a kulcs, amivel a létra dolgozik.
      (frozen
        ? `<div class="adm-sub__cell"><div class="adm-sub__l">${T(lang, "A rendezés után a következő számla")}</div>` +
          // data-nextafter: az ŐR HORGA. A próbám először a lap ELSŐ
          // `.adm-sub__v--date` celláját olvasta, ami azóta a „A honlapja díja /
          // változatlan" lett — zöldet adott, de MÁS elemre. Saját horog nélkül az
          // őr a szomszédját méri (feedback_guard_greenly_defended_the_bug).
          `<div class="adm-sub__v adm-sub__v--date" data-nextafter>${
            sub.arrears
              ? esc(formatDay(sub.arrears.periodEnd, lang))
              : T(lang, "a rendezés napjától")
          }</div>` +
          `<div class="adm-sub__note">${T(lang, "Addig nincs új számla — előbb a fenti tartozás rendezendő.")}</div></div>`
        : // data-base/-mult: the live module-toggle sync recomputes THIS cell — with
          // the annual switch armed (or an annual sub) the base is the annual total
          // and every module delta counts 10× (ADR-0088 §8; a +490 Ft chip on a
          // 10-month invoice would understate the change — §B.17).
          (closing
            ? `<div class="adm-sub__cell" data-closing><div class="adm-sub__l">${T(lang, "Következő számla")}</div>` +
              `<div class="adm-sub__v adm-sub__v--date">${T(lang, "nincs")}</div>` +
              `<div class="adm-sub__note">${T(lang, "Az előfizetését lemondta: {date} napján zárul. Nem terhelünk, és fizetési linket sem küldünk.", { date: esc(renewDate) })}</div></div>`
            : `<div class="adm-sub__cell"><div class="adm-sub__l">${T(lang, "Következő számla ({date})", { date: esc(renewDate) })}</div><div class="adm-sub__v" id="adm-next-total" data-base="${sub.pendingAnnual || annual ? sub.annualTotal : sub.nextInvoiceTotal}" data-mult="${sub.pendingAnnual || annual ? 12 - sub.annualFreeMonths : 1}">${nextCell}</div></div>`)) +
      `</div>` +
      periodBlock +
      mandateBlock +
      // The multiplier is DERIVED, never spelled out: annualFreeMonths is a priced
      // per-region setting (0..11), so a baked-in "10" becomes a lie the day it is
      // tuned — and it would already have been frozen into six language packs.
      // ⭐ APPROVED CONTRACT (modules-quiet-list §5): OPEN by default. The itemised
      // invoice is the answer to "mi ez a szám?", and it sat collapsed at y=684 on
      // a phone — a fold the owner had to know to open.
      // Elek P-4: a cancelled subscription has no next invoice to itemise.
      (closing ? "" : `<details class="adm-sub__items" open><summary>${
        annual || sub.pendingAnnual
          ? T(lang, "A következő számla tételei (éves díj = {n} havi díj)", {
              n: String(12 - sub.annualFreeMonths),
            })
          : T(lang, "A következő számla tételei")
      }</summary>${itemRows}</details>`) +
      `</section>`;
  }

  // ── applied-changes confirmation (after POST, from the redirect params) ──
  let appliedBox = "";
  if (
    applied &&
    (applied.added.length ||
      applied.cancelled.length ||
      applied.other.length ||
      applied.charged?.length ||
      applied.chargePending)
  ) {
    const parts = [
      // ADR-0113: the instant MIT charge — the banner owes the exact amount.
      // ⭐ APPROVED CONTRACT (kupon-lathato, C változat, owner ruling 2026-09-22):
      // when a coupon discounted the purchase, the banner SHOWS THE DERIVATION —
      // fee, discount, charged — instead of only the end figure.
      //
      // THE HOLE IT CLOSES: the owner bought three modules for 14 775 Ft and could
      // not tell whether the figure was right ("nekem kevésnek tűnik"). It was
      // right: 19 700 Ft less a 25 % welcome coupon. But nothing on any screen said
      // so, so the only way to check was to read the database. If the OWNER cannot
      // verify his own charge, a customer certainly cannot.
      applied.charged?.length
        ? chargedNotice(applied, sub, lang, huf, labelOf)
        : "",
      applied.chargePending
        ? T(lang, "A kártya-terhelés folyamatban van — az új modul a jóváíráskor magától élesedik.")
        : "",
      // ADR-0113: `added` now only ever carries FREE modules (a paid one rides
      // the charged/payment path) — no fee to promise.
      applied.added.length
        ? T(lang, "Mostantól él: {list} — díjmentes.", {
            list: applied.added.map((id) => esc(T(lang, labelOf(id)))).join(" · "),
          })
        : "",
      applied.cancelled.length
        ? T(lang, "{date}-ig még aktív: {list} — utána lekerül az oldalról és a számláról.", {
            list: applied.cancelled.map((id) => esc(T(lang, labelOf(id)))).join(" · "),
            date: esc(renewDateS),
          })
        : "",
      applied.other.length
        ? T(lang, "Frissítve: {list}.", {
            list: applied.other.map((id) => esc(T(lang, labelOf(id)))).join(" · "),
          })
        : "",
    ].filter(Boolean);
    appliedBox = `<div class="adm-applied" role="status"><b>${T(lang, "Kész.")}</b> ${parts.join(" ")}</div>`;
  }
  // ADR-0094 ④: refusal notice — the webcím commitment froze a package floor.
  if (applied?.floorBlockedAt) {
    appliedBox =
      `<div class="adm-applied" role="alert" style="background:color-mix(in srgb, var(--citui-bad) 10%, transparent);color:var(--citui-bad)">` +
      `<b>${T(lang, "A módosítás nem ment át.")}</b> ` +
      T(lang, "A saját webcíméhez vállalt hűségidő alatt a csomagja nem csökkenhet {floor}/hó alá. Bővíteni bármikor lehet; a csökkentés a hűségidő letelte után nyílik meg.", {
        floor: esc(huf(applied.floorBlockedAt)),
      }) +
      `</div>`;
  }
  // ── Declined stored card (owner ruling 2026-09-22) ─────────────────────────
  // The MIT charge was refused, so this purchase did NOT happen. Until now the
  // tenant was redirected straight to the gateway's own page and never learned
  // why — this banner is the only place we can tell them.
  //   ⚠️ Three things it deliberately does NOT say:
  //   · no direction words ("fenti"/"lenti") — charge-retry-note-check ①;
  //   · no amount — the sum belongs to ONE place per approved contract, and a
  //     second copy reads as if it had to be paid twice (⑤, frozen-settle-check);
  //   · nothing about the new card becoming the stored mandate: an upsell
  //     pay-link does NOT initiate recurrence (service.ts `wantsToken` covers
  //     `initial`/`renewal` only), so promising it would be a lie.
  if (applied?.payFailedModules?.length) {
    const list = applied.payFailedModules.map((id) => esc(T(lang, labelOf(id)))).join(" · ");
    appliedBox =
      `<div id="${DECLINED_NOTE_ANCHOR}" class="adm-applied" role="alert" style="background:color-mix(in srgb, var(--citui-bad) 10%, transparent);color:var(--citui-bad)">` +
      `<b>${T(lang, "A tárolt kártyáját nem sikerült megterhelni.")}</b> ` +
      T(lang, "Ezért nem kapcsoltuk be: {list} — és terhelés sem történt.", { list }) +
      // The cancellations in the same submit DID land. Same honesty the suspended
      // branch already practises ("A lemondásai viszont érvényesültek.").
      (applied.cancelled.length
        ? " " +
          T(lang, "{date}-ig még aktív: {list} — a lemondása viszont érvénybe lépett.", {
            list: applied.cancelled.map((id) => esc(T(lang, labelOf(id)))).join(" · "),
            date: esc(renewDateS),
          })
        : "") +
      // ③: the banner must CARRY the deed, not describe it. No link ⇒ no promise.
      (applied.payFailedUrl
        ? // Own line, not inline: measured 2026-09-23 on a REAL declined charge at 390px,
          // an inline button inflated the line box mid-sentence and split the text.
          `<div style="margin-top:10px"><a class="citui-btn citui-btn--primary" href="${esc(applied.payFailedUrl)}">${T(lang, "Fizetés kézzel")}</a></div>`
        : ` ${T(lang, "Próbálja meg újra, vagy forduljon hozzánk.")}`) +
      `</div>` +
      // ⛔ A fragment-görgetés KORREKCIÓJA — mérve, nem feltételezve (2026-09-22):
      // a böngésző a betöltés közben görget a horgonyra, és ott a lap fölöttünk lévő
      // része még más magasságú, ezért 48 px-szel odébb áll meg. Eredmény: a sáv
      // teteje 390px-en 32, 1280px-en 9 px-szel a képernyő FÖLÉ kerül — épp a
      // félkövér első mondat, amiért a sáv létezik. A `scroll-margin-top:16px`
      // érvényesül (computed style), de a rossz megállót nem javítja; ugyanez az
      // elem `scrollIntoView()`-val MÉRVE pontosan top=16-ra áll.
      //   Haladás-fokozat: JS nélkül a böngésző saját (pontatlan) görgetése marad,
      // ami még mindig a sáv közelébe visz — a korrekció javít, nem feltétel.
      //   ⚠️ A `load` esemény NEM óvatoskodás: az első változatom `setTimeout(…,0)`-val
      // futott, és MÉRVE semmit nem javított — a lap ekkor még parse alatt áll, tehát
      // ugyanarra a félkész elrendezésre görget, mint amit a böngésző elrontott.
      `<script>(function(){var h=${jsonForScript(`#${DECLINED_NOTE_ANCHOR}`)};` +
      `if(location.hash!==h)return;` +
      `addEventListener("load",function(){var e=document.querySelector(h);if(e)e.scrollIntoView()})})();</script>`;
  }
  // ADR-0119 ⑥: refusal notice — the shop is closed while the site is suspended.
  if (applied?.frozenBlocked) {
    appliedBox =
      `<div class="adm-applied" role="alert" style="background:color-mix(in srgb, var(--citui-bad) 10%, transparent);color:var(--citui-bad)">` +
      `<b>${T(lang, "Az új modult nem kapcsoltuk be.")}</b> ` +
      T(lang, "A honlapja felfüggesztése alatt nem tud új modult felvenni — előbb a rendezetlen díjat kell rendezni a lap tetején. A lemondásai viszont érvényesültek.") +
      `</div>`;
  }

  // ── ADR-0515 §6: the 7-day try — what just happened, said where the owner looks ──
  if (applied?.tryStarted?.length) {
    const ids = applied.tryStarted;
    const until = mv.modules.find((m) => m.id === ids[0])?.tryUntil ?? null;
    appliedBox =
      `<div class="adm-applied" role="status"><b>${T(lang, "Kész.")}</b> ` +
      T(lang, "Kipróbálja: {list}. {date}-ig ingyen él az oldalán, a vendégei is látják; utána magától kikapcsol, kártyaterhelés nélkül. Egy nappal előtte e-mailt küldünk.", {
        list: ids.map((id) => esc(T(lang, labelOf(id)))).join(" · "),
        date: esc(until ? formatDayStem(until, lang) : ""),
      }) +
      (ids.length > 1 ? ` ${T(lang, "A többi modul azért jött vele, mert nélküle nem működne.")}` : "") +
      `</div>`;
  } else if (applied?.tryStopped?.length) {
    appliedBox =
      `<div class="adm-applied" role="status"><b>${T(lang, "Kész.")}</b> ` +
      T(lang, "Kikapcsoltuk: {list} — terhelés nem történt.", {
        list: applied.tryStopped.map((id) => esc(T(lang, labelOf(id)))).join(" · "),
      }) +
      `</div>`;
  } else if (applied?.tryRefused) {
    const name = esc(T(lang, labelOf(applied.tryRefused.module ?? "")));
    const why =
      applied.tryRefused.reason === "already-tried"
        ? T(lang, "„{name}” modult már kipróbálta — modulonként egyszer lehet. Megrendelni bármikor tudja.", { name })
        : applied.tryRefused.reason === "requirement-tried"
          ? T(lang, "Ehhez a modulhoz kell „{name}” is, azt pedig már kipróbálta — ezért együtt nem indítható újra. Megrendelni bármikor tudja.", { name })
          : applied.tryRefused.reason === "owned"
            ? T(lang, "„{name}” már az Öné.", { name })
            : applied.tryRefused.reason === "not-active"
              ? T(lang, "Kipróbálni csak rendezett, futó előfizetés mellett lehet.")
              : T(lang, "Ez a modul most nem próbálható ki.");
    appliedBox =
      `<div class="adm-applied" role="alert" style="background:color-mix(in srgb, var(--citui-warn) 12%, transparent)">` +
      `<b>${T(lang, "A kipróbálás nem indult el.")}</b> ${why}</div>`;
  }

  // ── ① AZ ÉN MODULJAIM / ② BŐVÍTÉS (ADR-0089) ─────────────────────────────
  // The old single list mixed what the tenant OWNS with what they could buy: the
  // first is a work surface (configure it, switch it off), the second is a shop —
  // and a bare switch plus a price chip never told the owner WHAT they would get.
  // A module is only sold if it can be SEEN (ADR-0015), hence the section
  // thumbnails and the full-page preview.
  // The focused module is always ADDED to the previewed set: "show me how it would
  // look" is asked about modules the tenant does not own yet, and a preview
  // rendered without it would answer with the page they already have.
  const previewHref = (focus: string, ids: readonly string[]): string => {
    const on = ids.includes(focus) ? ids : [...ids, focus];
    return `/admin/modules/preview?on=${encodeURIComponent(on.join(","))}#focus=${encodeURIComponent(focus)}`;
  };
  const committedIds = mv.modules.filter((m) => m.active && !m.supersededBy).map((m) => m.id);
  const eyeIcon = ic("preview", 16);

  /** The hidden-but-submitting checkbox every switchable module carries. The
   *  visible controls are <label>s bound to it, so the tab still works with no JS. */
  const cb = (m: TenantModuleView["modules"][number], checkedOn: boolean): string =>
    `<input type="checkbox" class="adm-mod__cb" id="modcb-${esc(m.id)}" name="module" value="${esc(m.id)}"${
      checkedOn ? " checked" : ""
    } data-committed="${checkedOn ? "1" : "0"}" data-price="${m.spine ? 0 : m.priceMonthly}"` +
    // ADR-0113: re-ticking a cancelled-but-still-active module is a FREE rejoin
    // (paid through the period) — the plan bar must not price it as a purchase.
    (m.active && m.cancelAtPeriodEnd ? ` data-rejoin="1"` : "") +
    // ADR-0192: the module's APPLICABLE hard requirements, with the owner-facing
    // sentence straight from the catalogue. The client ticks them and quotes this
    // — it never composes its own explanation (feedback_one_rule_two_copies).
    (() => {
      const reqs = applicableRequirements(m.id, { multiUnit })
        .filter((r) => r.strength === "hard")
        .map((r) => ({ id: r.id, why: T(lang, r.why) }));
      return reqs.length ? ` data-requires="${esc(JSON.stringify(reqs))}"` : "";
    })() +
    ` data-art="${esc(huArticleLower(T(lang, m.label)))}"` +
    ` data-label="${esc(T(lang, m.label))}" aria-label="${esc(T(lang, m.label))}">`;

  // ── approved contract: design-refs/console/modules-annual-pricing/ ──
  // An annual account was priced in "+490 Ft/hó" chips with no conversion and no
  // total (Elek FK-002 Z1/Z2, 2026-09-12): the owner of a 99 900 Ft/év plan could
  // not tell what switching a module on would cost him. The plan bar already spoke
  // the invoice's period (data-mult, ADR-0088 §8) — the STATIC chip did not. Same
  // multiplier, one source: a monthly fee lands (12 − free months) times on an
  // annual invoice.
  // ⚠️ pendingAnnual IS included — the invoice cell (adm-next-total) periodises on
  // `sub.pendingAnnual || annual`, and an armed switch already bills annually next
  // time. Binding only the VALUES to one source was not enough: with the period
  // predicate still duplicated, an armed monthly account showed 5 570 Ft in the
  // summary against 55 700 Ft in the invoice cell — a tenfold split on one screen.
  // ⛔ Both the multiplier and the price wording now live at module level, so the
  // Áttekintés to-do rows price a module EXACTLY as this tab does. See
  // annualMultiplier() / modulePriceForm() for the approved contract they carry.
  const annualMult = annualMultiplier(sub);
  const priceForm = (monthly: number, plus: boolean): string =>
    modulePriceForm(monthly, plus, annualMult, lang, mv.currency ?? sub?.currency);

  const priceChip = (m: TenantModuleView["modules"][number], replacedBy: string | null): string =>
    replacedBy
      ? `<span class="adm-chip adm-chip--off">${T(lang, "nem számítjuk")}</span>`
      : m.spine
        ? `<span class="adm-chip adm-chip--free">${T(lang, "az árban")}</span>`
        : // Elek P-3: a trial module was listed with its monthly price, as if bought.
          m.trialGrant
          ? `<span class="adm-chip adm-chip--free" data-trial-grant>${T(lang, "próbában ingyen")}</span>`
          : `<span class="adm-price">${priceForm(m.priceMonthly, false)}</span>`;

  // ADR-0088 ⑨: in the SHOP the tenant's live coupon must be VISIBLE and priced
  // in — until now it applied silently at checkout, so the discount could not
  // sell anything. Same floor math as the server (applyOffer); owned modules
  // keep the plain chip (their fee is already committed at list price).
  const coupon = sub?.coupon ?? null;
  const shopPriceChip = (m: TenantModuleView["modules"][number]): string => {
    if (m.spine) return `<span class="adm-chip adm-chip--free">${T(lang, "az árban")}</span>`;
    // ⭐ The SHOP keeps the „+": here the fee really IS an addition to the bill
    // (modules-quiet-list §6). Only the owned list drops it.
    if (!coupon || m.priceMonthly <= 0)
      return `<span class="adm-price">${priceForm(m.priceMonthly, true)}</span>`;
    // ADM3-1: the discounted figure is the FIRST fee, the standing fee is named beside it —
    // in the SAME period form as every other card (a monthly figure on an annual account
    // would re-open the gap modulePriceForm closes).
    return couponCardPrice(m.priceMonthly, coupon.percent, annualMult, lang, mv.currency ?? sub?.currency);
  };

  // ① Owned modules — the work surface.
  /**
   * How many rows are in the PLAIN state ("live on your site, nothing to note").
   *
   * ⭐ APPROVED CONTRACT (modules-quiet-list §3): the per-row sentence repeated
   * "Aktív az oldalán." ELEVEN times, which is not information. Only exceptions
   * speak now — but the fact itself may NOT disappear: `FK-006b-thaw-and-expiry`
   * requires `várd: látható "Aktív az oldalán"` after a thaw, i.e. the owner has
   * to SEE that his modules are live again once he pays. So the blocks says it
   * ONCE, above the list, and the number is counted right here, from the very
   * branch that renders the empty state — never re-derived by a second predicate
   * (feedback_label_must_derive_from_predicate, feedback_one_rule_two_copies).
   */
  let plainActive = 0;
  const mineRows = mv.modules
    // ADR-0515: a module on by a 7-day try is not owned — it lives in the extras list below.
    .filter((m) => m.active && !m.tryUntil)
    .map((m) => {
      const replacedBy = m.supersededBy
        ? mv.modules.find((x) => x.id === m.supersededBy)?.label
        : null;
      const state = replacedBy
        ? // ⛔ ADR-0101 ①: „a(z)" tilos — a névelőt a modul nevéből a huArticle dönti el.
          T(lang, "Ezt most {art} „{other}” váltja ki — a kettő ugyanazon a helyen jelenne meg.", {
            art: huArticleLower(T(lang, replacedBy)),
            other: esc(T(lang, replacedBy)),
          })
        : m.spine
          ? T(lang, "Mindig aktív — ezen keresztül keresik meg a vendégek.")
          : m.cancelAtPeriodEnd
            ? T(lang, "Lemondva — {date}-ig aktív marad (a kifizetett időszak végéig).", {
                date: esc(renewDateS),
              })
            : // A module cannot claim to be live on the site while the site answers
              // 503 — measured: 11 rows said exactly that under the suspension
              // notice. The entitlement survives; only its visibility is paused.
              frozen
              ? T(lang, "Szünetel — a felfüggesztés alatt a vendégek nem látják.")
              : // 0126: hidden by the owner — NOT a plain row: the block above counts
                // the modules live on the page, and a hidden one is not.
                m.hidden
                ? T(lang, "Rejtve a vendég elől — az előfizetése és a beállításai megmaradnak.")
                : // Elek P-3 (2026-10-14): after buying only the base package, the trial's modules
                // stood here as „aktív” with their prices, and nothing said they switch off.
                m.trialGrant
                ? mv.trialUntil
                  ? T(lang, "Próba-modul — {date}-ig ingyen él az oldalán, utána kikapcsol, hacsak nem veszi meg.", {
                      date: esc(formatDay(mv.trialUntil, lang)),
                    })
                  : T(lang, "Próba-modul — a próba végéig ingyen él az oldalán, utána kikapcsol, hacsak nem veszi meg.")
                : m.awaitingFirstCharge
                ? T(lang, "Él az oldalán — első díja a {date}-i számlán jelenik meg.", {
                    date: esc(renewDateS),
                  })
                : // PLAIN state — the block says it once, above the list.
                  ((plainActive += 1), "");
      // A superseded ACTIVE module must survive the batch apply — it has no visible
      // control, and "absent" would read as a cancellation.
      //
      // ⛔ UNDER A FREEZE THE SAME RULE APPLIES TO *EVERY* ROW. The approved plan
      // takes the per-module switches away (owner ruling 2026-09-14: "a modul-lista
      // CSAK OLVASHATÓ (a kapcsolók kikerülnek)"), and a row with no checkbox is
      // read by applyModuleChange as a CANCELLATION. So the hidden input is not
      // cosmetic here: without it, opening the frozen page and pressing anything
      // that submits the form would silently cancel all eleven modules.
      const keep =
        (frozen || replacedBy) && !m.spine
          ? `<input type="hidden" name="module" value="${esc(m.id)}">`
          : "";
      // ⭐ APPROVED CONTRACT (modules-quiet-list §2): where the cancel IS offered it
      // is a QUIET TEXT LINK, not a `citui-btn`. Measured: eleven full-weight ghost
      // buttons, identical to „Megnézem"/„Beállítás", gave the one destructive action
      // the largest standing surface on the page. ⛔ It stays ONE CLICK away and
      // visible — the decision is about WEIGHT, not about hiding it (§J).
      // (Under a freeze ADR-0155 removes it entirely: the exit is ONE decision at
      // the bottom of the page, not eleven quiet ones inline.)
      const off =
        // Under a freeze the list states what comes back; it does not offer to
        // take it away. The exit stays open, but as ONE decision at the bottom
        // of the page (cancel the subscription), not eleven quiet ones inline.
        frozen || m.spine || replacedBy
          ? ""
          : `<label class="adm-mine__off">${cb(m, !m.cancelAtPeriodEnd)}` +
            `<span class="adm-when-on">${T(lang, "Kikapcsolom")}</span>` +
            `<span class="adm-when-off">${T(lang, "Mégis megtartom")}</span></label>`;
      const cfg =
        !replacedBy && hasSettingsScreen(m.id)
          ? `<a class="citui-btn citui-btn--ghost" href="/admin?tab=modulok&m=${encodeURIComponent(m.id)}">` +
            `${ic("settings", 16)}<span>${T(lang, "Beállítás")}</span></a>`
          : "";
      // ⭐ APPROVED CONTRACT (modules-quiet-list §1): the row is a GRID with named
      // areas — name / price / actions — never a wrapping flex line. Measured on
      // the real shell (248px rail + 900px cap) the old `flex-wrap` lifted the
      // CANCEL onto its own line at the row's LEFT edge, and not only on the
      // phone: at 1280px too (x=377, below „Megnézem" at x=821).
      // 0126 · approved plan modul-lathatosag "A": the show/hide switch — its own form
      // (adm-visform, outside the cart form), so it acts at once and never reaches the
      // cart's submit handler or applyModuleChange (a missing checkbox = a cancellation).
      const visSw = visibilitySwitch(m, Boolean(frozen || replacedBy), lang);
      // A booking module still on the page while pricing is hidden quotes no price (KÖT ⑤).
      const visNote =
        (m.id === "booking" && !m.hidden && !replacedBy && mv.modules.some((x) => x.id === "pricing" && x.active && x.hidden)
          ? `<span>${T(lang, "Árat nem mutat, mert az Árak rejtve van.")}</span>`
          : "") +
        // KÖT ⑦: the notice of the click lands IN the row the redirect scrolls to — at the
        // top of the tab it would sit a screen away from the switch the owner just pressed.
        (applied?.visibility?.id === m.id ? visibilityNotice(applied.visibility, mv, lang, labelOf) : "");
      return (
        `<div class="adm-mine__row${frozen ? " adm-mine__row--ro" : ""}${m.hidden ? " is-hidden" : ""}" id="modrow-${esc(m.id)}" data-modrow="${esc(m.id)}">${keep}` +
        `<span class="adm-mine__t"><strong>${esc(T(lang, m.label))}` +
        // ⭐ APPROVED CONTRACT (module-dependency §2, C változat): the ROW says WHAT.
        // ⛔ `.adm-mine__t .dep-tag` — the plain `.dep-tag` (0,1,0) loses to
        // `.adm-mine__t span` (0,1,1) and the pill renders as a full-width bar.
        `<span class="dep-tag">${ic("link", 14)}<span>${T(lang, "együtt jár")}</span></span>` +
        `</strong>` +
        // An empty <span> would still draw its 2px top margin on every plain row.
        (state ? `<span>${state}</span>` : "") +
        visNote +
        `</span>` +
        `<span class="adm-mine__v">${visSw}</span>` +
        // ⛔ No price under a freeze (ADR-0155). Measured on the old page: 11 rows
        // of ALREADY-OWNED, paused modules wore a "+490 Ft/hó" sales tag — an
        // upsell label on something the owner is being dunned for. What the modules
        // cost is stated ONCE, in the summary below, as part of the debt. The grid
        // CELL stays (an `auto` track collapses to 0), so the row keeps its shape.
        `<span class="adm-mine__p">${frozen ? "" : priceChip(m, replacedBy ?? null)}</span>` +
        // The explanation itself — filled by the client from data-requires.
        `<span class="dep-rail">${ic("link", 14)}<span data-dep-why></span></span>` +
        `<span class="adm-mine__a">` +
        // Under a freeze the link still works — it is an INTERNAL preview route,
        // not the suspended public host. Renaming it keeps that honest: what it
        // opens is a preview, not the page a guest can reach right now.
        `<a class="citui-btn citui-btn--ghost" data-pv="${esc(m.id)}" target="_blank" rel="noopener"` +
        ` href="${previewHref(m.id, committedIds)}">${eyeIcon}<span>${frozen ? T(lang, "Előnézet") : T(lang, "Megnézem")}</span></a>` +
        cfg +
        off +
        `</span>` +
        `</div>`
      );
    })
    .join("");

  // ── owned-modules SUMMARY (approved contract: modules-annual-pricing) ────────
  // The tab is where the owner looks at his money, and it ended without a total:
  // ~12 priced rows and no answer to "what do these cost me together?" (Elek
  // FK-002 Z2). Three cells in the subscription card's own language, and the
  // biggest number is the one he actually pays.
  //
  // ⛔ The summary is built from sub.nextInvoiceItems — the SAME list the invoice
  // cell totals — and NOT from a second predicate over mv.modules. The first cut
  // did re-derive it, and the two disagreed the moment a module was cancelled for
  // the period end: measured 60 700 Ft in the summary against 53 800 Ft in
  // "Következő számla", on one screen. nextInvoiceItems additionally excludes
  // cancelAtPeriodEnd rows and one-off (billing:"once") products; duplicating that
  // rule here guarantees it drifts. One list, one total, one truth (contract §4).
  const billedCount = sub ? sub.nextInvoiceItems.length : 0;
  /** Rows actually rendered in "Az én moduljaim" — the number the owner COUNTS. */
  const mineCount = moduleCounts(mv).listed;
  /** Modules on the guest's page — the SAME number the sidebar and the Áttekintés print. */
  const liveCount = moduleCounts(mv).live;
  /**
   * The module that explains the gap between the two counts: an active spine that
   * something else currently occupies (0 Ft, so it never reaches the invoice).
   * ⛔ Read from the SAME rows the list renders, not from a second rule — if the
   * gap ever has another cause, this returns null and the sentence stays silent
   * rather than naming the wrong module (§B.17).
   */
  const supersededLabel = (() => {
    const hidden = mv.modules.filter((m) => m.active && m.supersededBy);
    if (hidden.length !== 1) return null;
    const other = mv.modules.find((x) => x.id === hidden[0]!.supersededBy);
    if (!other) return null;
    return { name: T(lang, hidden[0]!.label), other: T(lang, other.label) };
  })();
  const modulesMonthly = sub ? sub.nextInvoiceItems.reduce((s, i) => s + i.price, 0) : 0;
  const totalMonthly = sub ? sub.nextInvoiceTotal : mv.baseMonthly;
  const annualCell = annualMult > 0;
  /** The figure the invoice cell shows — one source, so the two can never differ. */
  const sumTotal = annualCell ? (sub?.annualTotal ?? 0) : totalMonthly;
  // ⚠️ ONE DIVISOR PER ROW (Elek FK-002 újramérés, 2026-09-13 — Z2).
  // The two side cells printed the LIST monthly fee (annual ÷ 10, because two
  // months are a gift) while the total cell printed the TRUE monthly equivalent
  // (annual ÷ 12). Both figures were individually true; side by side under the
  // same „/hó" label they read as arithmetic we cannot do: 6 090 + 3 900 = 9 990,
  // and the screen said 8 325. The row now speaks ONE unit — the fee that is
  // actually invoiced, × (12 − free months) — so the parts add up to the whole on
  // BOTH lines. The ÷12 reading is not deleted (it is what a month really costs):
  // it moves OUT of the additive row into a note that names what it divides.
  const perMonthSub = (monthly: number): string =>
    annualCell
      ? T(lang, "{price}/hó × {n} hónap", { price: esc(huf(monthly)), n: String(annualMult) })
      : T(lang, "{price}/év", { price: esc(huf(monthly * 12)) });
  /** value + the same figure in the OTHER period, so neither reading is missing. */
  const sumCell = (label: string, monthly: number, tone = ""): string =>
    `<div class="adm-sumbar__c${tone}">` +
    `<div class="adm-sumbar__l">${label}</div>` +
    `<div class="adm-sumbar__v">${esc(huf(annualCell ? monthly * annualMult : monthly))}</div>` +
    `<div class="adm-sumbar__s">${perMonthSub(monthly)}</div></div>`;
  // ⛔ FAGYÁS ALATT A VÉGÖSSZEG-CELLA UGYANAZT A SZÁMOT MONDANÁ, mint a fenti
  // „Rendezendő tartozás" — egy havi fiókon szükségszerűen, mert mindkettő
  // ugyanabból a modul-készletből jön. Az őr ezt meg is mérte: a javítás első
  // körében az összeg NÉGYSZER állt a lapon. A RÉSZEK (alapdíj, modulok) viszont
  // KÜLÖNBÖZŐ számok, és épp azt mondják meg, MIBŐL áll a tartozás — azok
  // maradnak (freeze-state-v2 ③). A végösszeg helyére nem másik szám kerül,
  // hanem az, hogy ez UGYANAZ a pénz, tételekre bontva.
  // Elek B4: the own domain is part of what the owner pays (sub.annualTotal / the
  // monthly total carry it, as the renewal does) — so it is a part of the row too, billed
  // 12 months on an annual invoice (never the free months, ADR-0109 ⑥).
  const domMonthly = sub?.domainFee?.monthly ?? 0;
  const domCycle = annualCell ? domMonthly * 12 : domMonthly;
  const domSub = annualCell
    ? T(lang, "{price}/hó × {n} hónap", { price: esc(huf(domMonthly)), n: "12" })
    : T(lang, "{price}/év", { price: esc(huf(domMonthly * 12)) });
  const domCell =
    domMonthly > 0
      ? `<div class="adm-sumbar__c" data-domain-fee>` +
        `<div class="adm-sumbar__l">${T(lang, "Saját webcím")}</div>` +
        `<div class="adm-sumbar__v">${esc(huf(domCycle))}</div>` +
        `<div class="adm-sumbar__s">${domSub}</div></div>`
      : "";
  /** On an annual invoice the domain's 12 months do not divide by the modules' multiplier. */
  const domSuffix = annualCell && domMonthly > 0 ? ` + ${domSub}` : "";
  const totalCell = frozen
    ? `<div class="adm-sumbar__c adm-sumbar__c--tot">` +
      `<div class="adm-sumbar__l">${T(lang, "Együtt")}</div>` +
      `<div class="adm-sumbar__v adm-sumbar__v--ref">${T(lang, "ez a fenti rendezendő tartozás")}</div>` +
      `<div class="adm-sumbar__s">${T(lang, "Nem külön tétel — ugyanaz az összeg, tételekre bontva.")}</div>` +
      `</div>`
    : `<div class="adm-sumbar__c adm-sumbar__c--tot">` +
      `<div class="adm-sumbar__l">${annualCell ? T(lang, "Éves díja összesen") : T(lang, "Havi díja összesen")}</div>` +
      // data-base/-mult are the SAME values the "Következő számla" cell carries —
      // sub.annualTotal, not a locally re-multiplied figure — so the two cells cannot
      // drift apart, either on render or under the live toggle sync.
      `<div class="adm-sumbar__v" id="adm-sum-total" data-base="${sumTotal}" data-mult="${annualCell ? annualMult : 1}" data-dom="${annualCell ? domCycle : 0}">${esc(huf(sumTotal))}</div>` +
      // ⛔ The total's sub-line is DERIVED FROM THE TOTAL (sumTotal ÷ multiplier), not
      // from base+modules: if the two sources ever disagree, the guard must see it on
      // the screen instead of us papering over it here.
      `<div class="adm-sumbar__s" id="adm-sum-eq">${perMonthSub(
        annualCell ? (sumTotal - (annualCell ? domCycle : 0)) / annualMult : sumTotal,
      )}${domSuffix}</div></div>`;
  const sumBar =
    `<div class="adm-sumbar" data-modsum>` +
    sumCell(T(lang, "Modulok együtt ({n} db)", { n: String(billedCount) }), modulesMonthly) +
    sumCell(baseLabel, mv.baseMonthly) +
    domCell +
    totalCell +
    (annualCell && !frozen
      ? // The gift and the true per-month cost, in their own sentence — the place
        // where a divisor may be named without competing with the row above it.
        `<p class="adm-sumbar__note" id="adm-sum-note">${T(lang, "Éves fizetésnél 12 hónap helyett {n} havi díjat számlázunk — {free} hónap ajándék, ezért a fenti éves összeg 12 hónapra elosztva {eq}/hó.", {
          n: String(annualMult),
          free: String(sub!.annualFreeMonths),
          eq: esc(huf(Math.round(sumTotal / 12))),
        })}</p>`
      : "") +
    `</div>`;

  // ⭐ APPROVED CONTRACT (modules-quiet-list §4): the total is reachable BEFORE the
  // scroll. Measured the summary starts at 79 % of the page on a phone
  // (y=4632 / 5874) and 74 % on the desktop (y=2482 / 3372) — a dozen priced rows
  // stand between the owner and the answer to "what do these cost me together?".
  // ⛔ Same `sumTotal` the summary and the invoice cell print, and the toggle sync
  // moves it too (see `adm-mine-now` below): one truth per tab.
  // ⛔ NOT under a freeze (ADR-0155): that page answers ONE question — how much is
  // owed and by when. A second money figure labelled "Jelenleg" beside the heading
  // "Mi kapcsol vissza a befizetéssel" would put the monthly fee and the debt on
  // one screen, which is the contradiction that ADR-0119 closed.
  const headNow =
    sub && !frozen
      ? `<span class="adm-mine__now" id="adm-mine-now" data-base="${sumTotal}" data-mult="${annualCell ? annualMult : 1}">${
          annualCell
            ? T(lang, "Jelenleg {price}/év", { price: esc(huf(sumTotal)) })
            : T(lang, "Jelenleg {price}/hó", { price: esc(huf(sumTotal)) })
        }</span>`
      : "";
  // ⭐ modules-quiet-list §3 — the plain state, said ONCE. `plainActive` is counted
  // in the very branch that renders the empty per-row state, so the sentence can
  // never claim a number the rows do not show. Under a freeze it is 0 and the
  // sentence disappears, which is what `frozen-state-check` requires.
  // (A running trial never reaches this point — trialModulesTab() renders its tab.)
  const plainNote =
    plainActive > 0
      ? `<p class="adm-mine__all" id="adm-mine-all">${T(lang, "Aktív az oldalán mind a {n} modul — alább csak azt jelezzük, ami ettől eltér.", { n: String(plainActive) })}</p>`
      : "";
  // ⭐ modules-quiet-list §8 — the 12 ≠ 11 gap, resolved WHERE THE NUMBER STANDS.
  // Until now only the Áttekintés tile explained it; on this tab twelve rows sat
  // above a summary that counted eleven, with nothing saying why.
  // ⛔ The article comes from `huArticleLower` (ADR-0101 ①, landed 2026-09-14): a
  // hand-written „a(z)" reads as unfinished boilerplate, and a guard now bans it.
  // ⛔ Silent under a freeze — that page is about the debt, not about counting.
  // ⛔ Elek2 #15: the sentence said „{rows} modul él az oldalán" — but the superseded
  // row is exactly the one that does NOT appear on the site, so it printed 11 under
  // „Aktív az oldalán mind a 10 modul". Each number now says what it is: the rows
  // listed, the modules live on the site (moduleCounts().live) and the invoice lines.
  const reconNote =
    sub && !frozen && supersededLabel
      ? `<p class="adm-mine__recon">${T(lang, "A fenti listában {all} modul áll: {live} él az oldalán, és {billed} szerepel a számlán — {art} „{name}” helyén most {art2} „{other}” jelenik meg, ezért azt nem számítjuk.", {
          all: String(mineCount),
          live: String(liveCount),
          billed: String(billedCount),
          art: huArticleLower(supersededLabel.name),
          name: esc(supersededLabel.name),
          art2: huArticleLower(supersededLabel.other),
          other: esc(supersededLabel.other),
        })}</p>`
      : "";
  // Under a freeze the list answers a different question, so it carries a
  // different heading: not "what do I own and what does it cost" (that is a
  // shopping question, and the shop is shut) but "what comes back when I pay".
  // Approved plan B, freeze-state-v2 §③.
  const mineCard =
    `<section class="adm-card">` +
    `<div class="adm-card__head"><span class="adm-ico">${ic("check")}</span>` +
    `<h2>${frozen ? T(lang, "Mi kapcsol vissza a befizetéssel") : T(lang, "Az én moduljaim")}</h2>${helpLink("admin.modules", lang)}${headNow}</div>` +
    (frozen
      ? `<p class="adm-lead">${T(lang, "A honlap fel van függesztve, ezért egyik modul sem jelenik meg a vendégeknek. Az előnézet csak Önnek mutatja meg őket.")}</p>` +
        `<p class="adm-lead">${T(lang, "A befizetés után ezek ugyanígy, azonnal visszakapcsolnak — semmit nem kell újra beállítani. Ezek a tartozás tételei, nem új vásárlás.")}</p>`
      : "") +
    plainNote +
    `<div class="adm-mine">${mineRows}</div>` +
    reconNote +
    // No subscription ⇒ no billing period and no invoice to total up: an "összesen"
    // built on a guessed cadence would be a confident lie (§B.17).
    (sub ? sumBar : "") +
    `</section>`;

  // ② ADR-0515 §4 — „A csomagon kívül megvásárolható modulok” (approved plan
  // assets/design-refs/tenant-admin/modulok-dijak). Until now the shop was a wall of thumbnail
  // cards with a switch and a price chip — the owner: „nem tudja kipróbálni, megnézni, hogy mit
  // vásárol meg. Nincs leírás konkrétan, nincs tesztelési lehetőség, semmi.” Now one row per
  // module OUTSIDE the tenant's package: state, price WITH its unit, „Megnézem az oldalamon”
  // (ADR-0089, the tenant's own page with the module on) and „Részletek”, which opens IN THE ROW
  // (no side panel, no veil — owner ruling round 4): what you get, what you set up, what it
  // costs now and after, and the 7-day free try (§6).
  const extOwned = ownedModuleIds(mv);
  const extPkg = packageOf(mv.packages ?? [], extOwned, new Set(mv.modules.map((m) => m.id)));
  const extInPkg = new Set(extPkg.tier?.modules ?? []);
  const extTried = new Set(mv.triedIds ?? []);
  const canTry = Boolean(sub && sub.status === "active" && !sub.cancelAtPeriodEnd && !frozen);
  const extMult = 12 - (sub?.annualFreeMonths ?? mv.annualFreeMonths ?? 0);
  const extPP = (monthly: number, opts: Parameters<typeof periodPrice>[5] = {}) =>
    periodPrice(huf, lang, monthly, annualMult > 0, extMult, opts);
  const extFee =
    mv.baseMonthly +
    mv.modules.filter((m) => extOwned.has(m.id) && !m.spine && !m.supersededBy).reduce((s, m) => s + m.priceMonthly, 0);
  const tryUntilDay = budapestIsoDay(moduleTryUntil(new Date()));
  /** Text that follows a module checkbox elsewhere on the page (owned extras, the detail's buy). */
  const follow = (id: string, on: string, off: string, checked: boolean): string =>
    `<span data-ext-for="${esc(id)}"><span data-ext-on${checked ? "" : " hidden"}>${on}</span>` +
    `<span data-ext-off${checked ? " hidden" : ""}>${off}</span></span>`;
  // Without package data (a hand-made fixture) nothing owned is „külön” — only stock is listed.
  const hasPkgs = Boolean(mv.packages?.length);
  const extRows = mv.modules
    .filter((m) => !m.spine && !extInPkg.has(m.id) && !(m.active && m.trialGrant && !m.tryUntil))
    .filter((m) => hasPkgs || !m.active || Boolean(m.tryUntil))
    .map((m) => {
      const tryRow = Boolean(m.tryUntil);
      const ownedRow = m.active && !tryRow;
      const descHu = m.publicDesc ? moduleDescFor(m.id, m.publicDesc, mv.syncPortals) : m.publicDesc;
      const desc = descHu ? `<p>${esc(T(lang, descHu))}</p>` : "";
      const hasSurface = domAnchorsOf(m.id).length > 0;
      const tryDate = tryRow ? formatDayStem(m.tryUntil!, lang) : "";
      const state = tryRow
        ? `<span class="adm-chip adm-chip--free adm-ext__st" data-try-until="${esc(m.tryUntil!)}">${T(lang, "Kipróbálja — {date}-ig", { date: esc(tryDate) })}</span>`
        : ownedRow
          ? m.cancelAtPeriodEnd
            ? `<span class="adm-chip adm-ext__st">${T(lang, "Lemondva — {date}-ig él", { date: esc(renewDateS) })}</span>`
            : `<span class="adm-chip adm-chip--free adm-ext__st">${T(lang, "Megvan — fizet érte")}</span>`
          : `<span class="adm-chip adm-ext__st">${T(lang, "Nincs meg")}</span>`;
      const look = hasSurface
        ? `<a class="adm-ext__link" data-pv="${esc(m.id)}" target="_blank" rel="noopener"` +
          ` href="${previewHref(m.id, committedIds)}">${eyeIcon}<span>${frozen ? T(lang, "Előnézet") : T(lang, "Megnézem az oldalamon")}</span></a>`
        : "";
      // The cart checkbox stays THE control (ADR-0255): ticking it = buying, through the cart
      // and its confirmation (§8). A try row's box is unticked — „Megtartom” is a purchase.
      const tryStop =
        `<button class="adm-ext__quiet" type="submit" form="adm-try" formaction="/admin/modules/try-stop" name="module" value="${esc(m.id)}">` +
        `${T(lang, "Kikapcsolom most")}</button>`;
      const action = frozen
        ? ownedRow
          ? ""
          : `<span class="adm-shop__shut">${T(lang, "Rendezés után vehető fel")}</span>`
        : ownedRow
          ? m.cancelAtPeriodEnd || m.supersededBy
            ? ""
            : `<label class="citui-btn citui-btn--ghost adm-ext__btn" for="modcb-${esc(m.id)}">` +
              follow(m.id, T(lang, "Lemondom"), T(lang, "Mégis megtartom"), true) +
              `</label>`
          : `<label class="citui-btn citui-btn--primary adm-shop__add adm-ext__btn">${cb(m, false)}` +
            `<span class="adm-when-off">${tryRow ? T(lang, "Megtartom") : T(lang, "Kosárba teszem")}</span>` +
            `<span class="adm-when-on">${T(lang, "Kiveszem a kosárból")}</span></label>`;

      // ── the inline detail ──
      const det = moduleDetail(m.id);
      const gives = det?.gives.length
        ? `<h4>${T(lang, "Mit kap")}</h4><ul class="adm-ext__gives">` +
          det.gives.map((g) => `<li>${ic("check", 14)}<span>${esc(T(lang, g))}</span></li>`).join("") +
          `</ul>`
        : "";
      const setup = det
        ? `<h4>${T(lang, "Mit kell Önnek beállítania")}</h4><p>${esc(T(lang, det.setup))}` +
          (det.minutes > 0
            ? ` <span class="citui-hint">${T(lang, "Kb. {n} perc, a beállító végigvezeti.", { n: String(det.minutes) })}</span>`
            : "") +
          `</p>`
        : "";
      const first =
        coupon && m.priceMonthly > 0
          ? couponRule.splitFirstCharge([m.priceMonthly], fcMonths, coupon.percent).total
          : m.priceMonthly * fcMonths;
      const firstTxt = esc(huf(first));
      const calc = ownedRow
        ? `<div><span>${T(lang, "Most fizet érte")}</span><b>${extPP(m.priceMonthly)}</b></div>` +
          `<div><span>${T(lang, "Ha lemondja")}</span><b>${T(lang, "{date}-ig még él", { date: esc(renewDateS) })}</b></div>` +
          `<div><span>${T(lang, "A díja utána")}</span><b>${extPP(extFee)} → ${extPP(extFee - m.priceMonthly)}</b></div>`
        : `<div><span>${T(lang, "Ára")}</span><b>${extPP(m.priceMonthly)}</b></div>` +
          (sub
            ? `<div><span>${T(lang, "Ha most megrendeli")}</span><b>${T(lang, "{price} most", { price: firstTxt })}</b></div>` +
              `<p class="citui-hint">${
                fcMonths === 1
                  ? T(lang, "Egy havi díj a következő fordulónapig ({date}), utána a díjában.", { date: esc(renewDate) })
                  : T(lang, "{n} hónap díja a fordulónapig ({date}), utána a díjában.", { n: String(fcMonths), date: esc(renewDate) })
              }${coupon ? " " + T(lang, "A kedvezményt már levontuk.") : ""}</p>` +
              `<div><span>${T(lang, "A díja így")}</span><b>${extPP(extFee)} → ${extPP(extFee + m.priceMonthly)}</b></div>`
            : "");
      const detActs = frozen
        ? ""
        : ownedRow
          ? ""
          : `<label class="citui-btn citui-btn--primary" for="modcb-${esc(m.id)}">` +
            follow(
              m.id,
              T(lang, "Kiveszem a kosárból"),
              tryRow ? T(lang, "Megtartom — most {price}", { price: firstTxt }) : T(lang, "Megrendelem — most {price}", { price: firstTxt }),
              false,
            ) +
            `</label>` +
            (tryRow
              ? tryStop
              : canTry && !extTried.has(m.id)
                ? `<button class="citui-btn citui-btn--ghost adm-ext__try" type="submit" form="adm-try" name="module" value="${esc(m.id)}">` +
                  `${T(lang, "Kipróbálom {n} napig ingyen", { n: String(MODULE_TRY_DAYS) })}</button>`
                : "");
      const tryNote = frozen || ownedRow
        ? ""
        : tryRow
          ? `<p class="citui-hint">${T(lang, "Kipróbálja: {date}-ig ingyen él az oldalán, utána magától kikapcsol, kártyaterhelés nélkül.", { date: esc(tryDate) })}</p>`
          : extTried.has(m.id)
            ? `<p class="citui-hint">${T(lang, "Ezt a modult már kipróbálta — most megrendelheti.")}</p>`
            : canTry
              ? `<p class="citui-hint">${T(lang, "Kipróbálás: {date}-ig ingyen él az oldalán, a vendégei is látják. Utána magától kikapcsol, kártyaterhelés nélkül.", { date: esc(formatDayStem(tryUntilDay, lang)) })}</p>`
              : "";
      const details =
        `<details class="adm-ext__det" data-ext-det="${esc(m.id)}"><summary>${T(lang, "Részletek")}</summary>` +
        `<div class="adm-ext__detbody"><div class="adm-ext__cols">` +
        `<div>${gives}${setup}</div>` +
        `<div><h4>${T(lang, "Mennyibe kerül")}</h4><div class="adm-ext__calc">${calc}</div></div>` +
        `</div>` +
        (detActs || look ? `<div class="adm-ext__acts">${look}${detActs}</div>` : "") +
        tryNote +
        `</div></details>`;
      return (
        `<article class="adm-shop__card adm-ext__row${tryRow ? " is-try" : ""}" id="mod-${esc(m.id)}"${ownedRow ? "" : ` data-modrow="${esc(m.id)}"`}>` +
        (coupon && !ownedRow && m.priceMonthly > 0 ? `<span class="adm-shop__coupon">−${coupon.percent}%</span>` : "") +
        `<div class="adm-shop__body adm-ext__main"><h3>${esc(T(lang, m.label))}` +
        `<span class="dep-tag">${ic("link", 14)}<span>${T(lang, "együtt jár")}</span></span></h3>${desc}` +
        `<div class="adm-ext__links">${look}${details}</div>` +
        `<span class="dep-rail">${ic("link", 14)}<span data-dep-why></span></span>` +
        `<div class="adm-shop__notice" data-dep-notice hidden></div></div>` +
        `<div class="adm-shop__foot adm-ext__side">${state}` +
        (ownedRow || !coupon
          ? `<span class="adm-price"><b class="adm-price__lead">${extPP(m.priceMonthly, { plus: !ownedRow })}</b></span>`
          : shopPriceChip(m)) +
        action +
        `</div></article>`
      );
    })
    .join("");
  // „Everything bought” is judged on what can still be BOUGHT: an owned extra row is
  // information, not stock (admin-module-count-truth ⑦ — the true sentence must stay).
  const extBuyable = mv.modules.some((m) => !m.spine && !m.active && !extInPkg.has(m.id)) || mv.modules.some((m) => m.tryUntil);
  const shopBlocks = extRows && extBuyable ? `<div class="adm-shop adm-ext">${extRows}</div>` : "";
  const extOwnedOnly = extRows && !extBuyable ? `<div class="adm-shop adm-ext">${extRows}</div>` : "";
  // The preview overlay's bar offers the same two decisions as the detail (§5) — same figures.
  const pvFirst = Object.fromEntries(
    mv.modules.map((m) => [
      m.id,
      coupon && m.priceMonthly > 0
        ? couponRule.splitFirstCharge([m.priceMonthly], fcMonths, coupon.percent).total
        : m.priceMonthly * fcMonths,
    ]),
  );
  const pvTryOk = Object.fromEntries(
    mv.modules.map((m) => [m.id, canTry && !m.active && !m.spine && !extTried.has(m.id) && m.priceMonthly > 0]),
  );
  const pvTrying = Object.fromEntries(
    mv.modules
      .filter((m) => m.tryUntil)
      .map((m) => [m.id, T(lang, "Kipróbálja — {date}-ig", { date: formatDayStem(m.tryUntil!, lang) })]),
  );

  // ADR-0088 ⑨ coupon card (contract mandate-coupon: percent, where it came from,
  // until when, no stacking). Elek ADM-2 (2026-10-02): the card printed "kupon" and
  // "Az induló előfizetéséért kapta" for ANY purchase offer, so a 98% campaign wore
  // the welcome coupon's name and reason (ADR-0303 ②: one offer, one name — offerLabel),
  // while the real 25% coupon vanished from the page. The welcome coupon keeps its
  // contract-bound literal; any other kind is named by offerLabel, and every other
  // live offer is said to SURVIVE the purchase (only the applied one is burnt).
  const couponBanner = (
    best: NonNullable<SubscriptionAdminData["coupon"]>,
    kept: SubscriptionAdminData["keptOffers"],
  ): string => {
    const until = (d: string | null): string =>
      d ? T(lang, " — érvényes {date}-ig", { date: esc(d) }) : "";
    const head =
      best.kind === "coupon"
        ? `<b>${T(lang, "−{p}% kupon", { p: String(best.percent) })}</b>` +
          `<span>` +
          T(lang, "Az induló előfizetéséért kapta. A következő vásárlásánál magától levonjuk{until}. Kedvezmények nem adódnak össze; mindig a nagyobb érvényesül.", {
            until: until(best.expiresAt),
          }) +
          `</span>`
        : `<b>−${esc(String(best.percent))}% · ${esc(offerLabel(lang, best.kind))}</b>` +
          `<span>` +
          T(lang, "A következő vásárlásánál magától levonjuk{until}. Kedvezmények nem adódnak össze; mindig a nagyobb érvényesül.", {
            until: until(best.expiresAt),
          }) +
          `</span>`;
    const keptLines = kept
      .map(
        (o) =>
          `<span class="adm-coupon__kept">` +
          T(lang, "{name} (−{p}%{until}) megmarad — ez a vásárlás nem használja fel.", {
            name: esc(offerLabel(lang, o.kind)),
            p: String(o.percent),
            until: o.expiresAt ? T(lang, ", érvényes {date}-ig", { date: esc(o.expiresAt) }) : "",
          }) +
          `</span>`,
      )
      .join("");
    return `<div class="adm-coupon">${head}${keptLines}</div>`;
  };

  // ⛔ Elek2 #14: a module whose sale is switched off (ADR-0102 — the custom e-mail
  // address) is absent from the shop, and the empty state then said „Minden elérhető
  // modult megvett" — while the trial had shown that very module switched on. The
  // module is NOT made sellable here (owner decision); its absence is SAID, by name,
  // and for a continued trial the reason it went off is said too.
  const notOrderable = mv.notOrderable ?? [];
  const naNote = notOrderable.length
    ? `<div class="adm-shop__na" id="adm-shop-na">` +
      notOrderable
        .map(
          (m) =>
            `<p class="adm-lead">${T(lang, "„{name}” most nem rendelhető, ezért nem szerepel itt.", { name: esc(T(lang, m.label)) })} ` +
            (m.heldInTrial
              ? T(lang, "Az ingyenes próbában be volt kapcsolva; a próba folytatásakor kikapcsolt, mert előfizetéssel még nem vehető fel. Amint rendelhető lesz, itt veheti fel.")
              : T(lang, "Amint rendelhető lesz, itt veheti fel.")) +
            `</p>`,
        )
        .join("") +
      `</div>`
    : "";
  // The section NEVER vanishes: the page intro promises it ("amit még hozzáadhat,
  // azt alább"), and after an ALL-IN purchase it disappeared without a trace
  // (Elek FK-002 H1). No stock left → honest empty state.
  const shopCard =
    // ADR-0515 §4: the title word for word; ONLY the header is highlighted (owner round 3:
    // „csak a fejlécet akartam kiemelni”) — rows, frame and background stay neutral.
    `<section class="adm-card adm-extcard" id="adm-extras">` +
    `<div class="adm-ext__head"><h2>${T(lang, "A csomagon kívül megvásárolható modulok")}</h2>${helpLink("admin.modules", lang)}` +
    `<p>${T(lang, "Ezek nincsenek benne az Ön csomagjában. Egyenként is megrendelheti vagy ingyen kipróbálhatja.")}</p></div>` +
    (shopBlocks
      ? // ADR-0119 ⑥: under a freeze the shop stays VISIBLE (so the owner keeps
        // seeing what exists) but states plainly that it is closed, and why. A
        // silently dead button would read as a broken page.
        (frozen
          ? `<p class="adm-lead">${T(lang, "A honlapja felfüggesztése alatt új modult nem tud felvenni — előbb a rendezetlen díjat kell rendezni a lap tetején. Addig is megnézheti, mit kínálunk, és a meglévő moduljait le tudja mondani.")}</p>`
          : "") +
        (coupon && !frozen ? couponBanner(coupon, sub?.keptOffers ?? []) : "") +
        shopBlocks +
        naNote
      : naNote
        ? `<p class="adm-lead">${T(lang, "A most rendelhető modulokat mind megvette. Az egyszeri szolgáltatásokat (például a többnyelvű honlapot) lentebb találja.")}</p>` +
          naNote
        : `<p class="adm-lead">${T(lang, "Minden elérhető modult megvett — jelenleg nincs több bővíthető elem. Az egyszeri szolgáltatásokat (például a többnyelvű honlapot) lentebb találja.")}</p>`) +
    extOwnedOnly +
    `</section>`;

  // ADR-0088 ⑨ confirm dialog for revoking the mandate (approved B plan). A
  // <dialog>-free implementation on purpose: the panel must work with the same
  // no-JS honesty as the rest of the admin — without JS the button is a plain
  // link to the same POST form, so the mandate is still revocable.
  const mandateDialog =
    sub?.autoCharge
      ? `<div class="adm-mdlveil" data-mand-veil hidden></div>` +
        `<div class="adm-mdl" role="dialog" aria-modal="true" aria-labelledby="adm-mand-t" data-mand-modal hidden>` +
        `<h3 id="adm-mand-t">${T(lang, "Biztosan visszavonja az automatikus terhelést?")}</h3>` +
        `<ul>` +
        // Elek P-4: a cancelled subscription has no next turning day to pay on.
        (sub.cancelAtPeriodEnd
          ? `<li>${T(lang, "Az előfizetését lemondta: {date} napján zárul. Nem terhelünk, és fizetési linket sem küldünk.", { date: esc(renewDate) })}</li>`
          : `<li>${T(lang, "Ezután Önnek kell fizetnie minden fordulónapon, a kiküldött fizetési linkkel.")}</li>` +
            `<li>${T(lang, "Ha a díj nem érkezik be, emlékeztetőket küldünk, és a fordulónap után 10 nappal a honlapot átmenetileg felfüggesztjük.")}</li>`) +
        `<li>${T(lang, "A visszavonás nem szünteti meg a fizetési kötelezettséget, és nem mondja le az előfizetést.")}</li>` +
        `<li>${T(lang, "A visszakapcsolás nem egy kattintás: a bankkártyás megerősítés miatt egy új fizetéssel adhat újra megbízást.")}</li>` +
        `</ul>` +
        `<button class="adm-mdl__keep" type="button" data-mand-keep>${T(lang, "Mégsem — marad az automatikus fizetés")}</button>` +
        // The dialog lives INSIDE the module <form>, so its own <form> would be
        // nested — invalid HTML, silently dropped by the browser, and the button
        // would submit the module form instead (measured: the revoke did nothing).
        // Same fix as the cancel/resume pair: an empty form OUTSIDE, referenced
        // by id — which also keeps the no-JS path working.
        `<button class="adm-mdl__go" type="submit" form="adm-mand-off">${T(lang, "Igen, visszavonom a megbízást")}</button>` +
        `</div>`
      : "";

  // ADR-0515: the extras follow the package ladder directly (approved plan); the owned-module
  // work surface (settings, visibility, cancel) comes after them.
  const blocks = shopCard + mineCard + mandateDialog;

  // ── the cart (approved modules-cart contract, B, 2026-09-28) ──────────────
  // Measured before: the old sticky plan bar was 407 px = 48% of a 390×844 phone
  // (the card chooser alone 184 px), and in landscape it reached the header, so
  // no further add button was reachable at any scroll position. Now: an EMPTY
  // cart has no footprint at all; on the phone one small cart button sits at the
  // bottom right (the add buttons are left-aligned, so it never covers them) and
  // opens the summary as a sheet; on the desktop the summary is a sticky column
  // beside the shop. The card chooser moved into the confirm card below — the
  // moment of paying, which every paid submit passes through anyway.
  // JS-driven, with a no-JS fallback submit so the form never becomes a dead end.
  const planBar =
    `<div class="adm-planbar" id="adm-planbar" role="region" aria-labelledby="adm-cart-t">` +
    `<div class="adm-cart__head"><h3 id="adm-cart-t">${T(lang, "Kosár")}</h3>` +
    `<button type="button" class="adm-cart__x" id="adm-cart-x" aria-label="${esc(T(lang, "Bezárom"))}">${ic("close", 16)}</button></div>` +
    `<div id="adm-planrows"></div>` +
    `<div class="adm-planbar__sum">` +
    `<div class="adm-planbar__paynow" id="adm-plan-paynow" hidden><span>${T(lang, "Fizetendő most:")}</span> <b id="adm-plan-paysum"></b></div>` +
    `<div>${T(lang, "Következő számla így:")} <b id="adm-plan-total"></b> <span id="adm-plan-delta"></span></div>` +
    `</div>` +
    `<div class="adm-planbar__foot">` +
    `<button type="button" class="citui-btn citui-btn--ghost" id="adm-plan-reset">${T(lang, "Kiürítem a kosarat")}</button>` +
    `<button class="citui-btn citui-btn--primary" type="submit" id="adm-plan-apply">${T(lang, "Alkalmazom a módosításokat")}</button>` +
    `</div></div>`;
  // Phone only (CSS): the cart button + the veil behind the opened sheet.
  const cartPill =
    `<button type="button" class="adm-cartpill" id="adm-cartpill" aria-controls="adm-planbar" aria-expanded="false" hidden>` +
    `<span class="adm-cartpill__n" id="adm-cartpill-n"></span><span id="adm-cartpill-t"></span>${ic("fwd", 14)}</button>` +
    `<div class="adm-cartveil" id="adm-cartveil" hidden></div>`;
  const planModals =
    `<noscript><div class="adm-total"><span></span><button class="citui-btn citui-btn--primary" type="submit">${T(lang, "Alkalmazom a módosításokat")}</button></div></noscript>` +
    // ADR-0113 approved "B" contract: paid additions confirm on an itemised card
    // BEFORE any money moves. Lives INSIDE the module form on purpose — its pay
    // button submits that form (no nested <form>, the measured silent-drop trap).
    // No-JS path: the card never opens, the form posts directly, and the payment
    // page itself is the confirmation — nothing is charged silently either way.
    `<div class="adm-mdlveil" data-fc-veil hidden></div>` +
    `<div class="adm-mdl" role="dialog" aria-modal="true" aria-labelledby="adm-fc-t" data-fc-modal hidden>` +
    `<h3 id="adm-fc-t">${T(lang, "Fizetés és élesítés")}</h3>` +
    `<div data-fc-lines></div>` +
    // ADR-0226 (wallet ⑧), moved here by the modules-cart contract: WHICH card
    // pays — only with a mandate. "Másik kártyával" is a promise the server keeps:
    // that pay-link initiates a token (requestPayment newCard). The radios stay
    // INSIDE the form (this card is inside it), so the `card` field still posts.
    (sub?.autoCharge
      ? `<div class="adm-fc__card" id="adm-plan-card">` +
        `<label class="adm-fc__opt"><input type="radio" name="card" value="saved" checked><span><b>${
          sub.cardLabel
            ? T(lang, "A mentett kártyámmal — {card}", { card: esc(sub.cardLabel) })
            : T(lang, "A mentett kártyámmal")
        }</b><small>${T(lang, "Azonnal, átirányítás nélkül. Ez marad a mentett kártya.")}</small></span></label>` +
        `<label class="adm-fc__opt"><input type="radio" name="card" value="new"><span><b>${T(lang, "Másik kártyával")}</b><small>${T(lang, "A fizetési szolgáltató oldalán adja meg, bankkártyás megerősítéssel. Ez a kártya lesz ezután a mentett kártya — a jövőbeli díjak erről mennek.")}</small></span></label>` +
        `</div>`
      : "") +
    `<p class="adm-fc__note" data-fc-note></p>` +
    `<button class="adm-mdl__keep" type="button" data-fc-keep>${T(lang, "Mégsem")}</button>` +
    `<button class="adm-mdl__go" type="submit" data-fc-go></button>` +
    `</div>` +
    // ── ADR-0192 ④.2 · a BLOKKOLÓ lemondás (jóváhagyott kontraktus) ───────────
    // Ajánlatot tesz, nem hajt végre: kaszkád NINCS (ADR-0155 ③ — a fagyasztott
    // lap hiányzó mezője lemondásnak olvasódik, ezért egy automatikus ELTÁVOLÍTÓ
    // ág pont a megőrző mezőkkel védett adatvesztés-csapdába nyúlna).
    // ⛔ A gombok type="button": ez a párbeszéd SEMMIT nem küld be, csak a
    // checkboxokat állítja — a beküldés a terv-sáv dolga.
    `<div class="adm-mdlveil" data-dep-veil hidden></div>` +
    `<div class="adm-mdl adm-mdl--dep" role="dialog" aria-modal="true" aria-labelledby="adm-dep-t" data-dep-modal hidden>` +
    `<h3 id="adm-dep-t">${ic("alert", 18)}<span data-dep-t></span></h3>` +
    `<p class="adm-fc__note" data-dep-b></p>` +
    `<ul class="adm-dep__list" data-dep-l></ul>` +
    `<button class="adm-mdl__keep" type="button" data-dep-keep>${T(lang, "Mégsem, marad minden")}</button>` +
    `<button class="adm-mdl__go adm-mdl__go--warn" type="button" data-dep-all></button>` +
    `<p class="adm-fc__note">${T(lang, "A lemondott modulok a kifizetett időszak végéig ({date}) élnek, és a tartalmuk megmarad — bármikor visszakapcsolhatók.", { date: esc(renewDate) })}</p>` +
    `</div>`;

  // ── ③ full-page preview overlay (ADR-0089) ────────────────────────────────
  // Lives OUTSIDE the module form (its controls must never submit it) and shows
  // the tenant's own page rendered with the CURRENT cart — the same experience the
  // lead gets in the cold mock. Mobile/desktop switch + fullscreen: the owner
  // decides on both layouts, and most of them read this on a phone.
  const previewOverlay =
    `<div class="adm-pv" id="adm-pv" hidden>` +
    `<div class="adm-pv__bar">` +
    // ADR-0515 §5: the bar says WHICH module, at WHAT price, and carries the two decisions —
    // „Megrendelem — most X” (into the cart, confirmed there) and „Kipróbálom 7 napig ingyen”.
    `<button type="button" class="adm-pv__back" data-pvx="1">${ic("back", 14)}<span>${T(lang, "Vissza a modulokhoz")}</span></button>` +
    `<span class="adm-pv__ttl" id="adm-pv-ttl"></span>` +
    `<span class="adm-pv__acts" id="adm-pv-acts"></span>` +
    `<span class="adm-pv__tools">` +
    `<button type="button" class="adm-pv__b" data-pvw="phone" aria-pressed="false">${T(lang, "Mobil")}</button>` +
    `<button type="button" class="adm-pv__b" data-pvw="desktop" aria-pressed="true">${T(lang, "Asztali")}</button>` +
    `<button type="button" class="adm-pv__b" id="adm-pv-fs">${T(lang, "Teljes képernyő")}</button>` +
    `</span>` +
    `<button type="button" class="adm-pv__x" id="adm-pv-x" aria-label="${esc(T(lang, "Bezárom"))}">${ic("close", 16)}</button>` +
    `</div>` +
    `<div class="adm-pv__body" id="adm-pv-body" data-vw="desktop">` +
    `<iframe id="adm-pv-frame" title="${esc(T(lang, "Így nézne ki az oldalán"))}"></iframe></div>` +
    `<div class="adm-pv__foot" id="adm-pv-foot"></div></div>`;

  // Inline behaviour — a FUNCTION of the reader's language (ADR-0067 pattern).
  const js =
    `<script>(function(){var f=document.getElementById("adm-modform");if(!f)return;` +
    `var bar=document.getElementById("adm-planbar"),rows=document.getElementById("adm-planrows");` +
    `var tot=document.getElementById("adm-plan-total"),del=document.getElementById("adm-plan-delta");` +
    // mult: with the annual switch armed / an annual sub, a monthly module price
    // lands 10× on the (12−free)-month invoice (ADR-0088 §8) — the delta and the
    // cell must speak in the invoice's own period. next0: the server-rendered
    // cell (incl. the "éves" chip) returns whenever the plan is clean.
    `var next=document.getElementById("adm-next-total");var base=next?+next.dataset.base:0;` +
    // The owned-modules summary reads its own base/mult from the SAME contract the
    // invoice cell uses, so the tab can never show two different totals.
    `var sumT=document.getElementById("adm-sum-total");` +
    `var sumBase=sumT?+sumT.dataset.base:0,sumMult=sumT?(+sumT.dataset.mult||1):1;` +
    // Elek B4: the domain's 12 annual months are outside the modules' multiplier.
    `var sumDom=sumT?(+sumT.dataset.dom||0):0,DOMSFX=${jsonForScript(domSuffix.replace(/&amp;/g, "&"))};` +
    // ⭐ modules-quiet-list §4: the head pill is the SAME number as the summary, so
    // it has to move with the switches too. A header that keeps the old total while
    // the summary below it changes is exactly the "one rule, two copies" failure
    // this tab has already produced twice (60 700 vs 53 800 · 5 570 vs 55 700).
    `var nowP=document.getElementById("adm-mine-now"),nowP0=nowP?nowP.textContent:"";` +
    `var NOWLBL=${jsonForScript(
      annualCell
        ? T(lang, "Jelenleg {price}/év", { price: "" })
        : T(lang, "Jelenleg {price}/hó", { price: "" }),
    )};` +
    `var sumEq=document.getElementById("adm-sum-eq"),sumEq0=sumEq?sumEq.textContent:"";` +
    `var sumNote=document.getElementById("adm-sum-note"),sumNote0=sumNote?sumNote.textContent:"";` +
    `var sumN=document.querySelector("[data-modsum] .adm-sumbar__l"),sumN0=sumN?sumN.textContent:"";` +
    `var sumMod=document.querySelector("[data-modsum] .adm-sumbar__v"),sumMod0=sumMod?sumMod.textContent:"";` +
    `var sumModS=document.querySelector("[data-modsum] .adm-sumbar__s"),sumModS0=sumModS?sumModS.textContent:"";` +
    // Sentinel-substituted templates (the  idiom used by the apply button):
    // the label must stay TRANSLATABLE, so the text comes from T() and only the
    // number is patched in at runtime.
    `var SUMN=${billedCount},SUMMOD=${modulesMonthly};` +
    `var SUMLBL=${jsonForScript(T(lang, "Modulok együtt ({n} db)", { n: "\u0002" }))};` +
    // ONE sub-line template for ALL THREE cells (see perMonthSub): the toggles must
    // not be able to re-introduce the two-divisor row the server no longer renders.
    `var SUMSUB=${jsonForScript(
      annualCell
        ? T(lang, "{price}/hó × {n} hónap", { price: "\u0003", n: String(annualMult) })
        : T(lang, "{price}/év", { price: "\u0003" }),
    )};` +
    `var SUMNOTE=${jsonForScript(
      sub && annualCell
        ? T(
            lang,
            "Éves fizetésnél 12 hónap helyett {n} havi díjat számlázunk — {free} hónap ajándék, ezért a fenti éves összeg 12 hónapra elosztva {eq}/hó.",
            { n: String(annualMult), free: String(sub.annualFreeMonths), eq: "\u0001" },
          )
        : "",
    )};` +
    `var mult=next?(+next.dataset.mult||1):1;var next0=next?next.innerHTML:"";` +
        `${MONEY_JS}` +
        `var CUR=${jsonForScript(viewCurrency(mv.currency ?? sub?.currency))};` +
    `var HUF=function(n){return CitMoney.formatMinor(n,CUR,${jsonForScript(lang)})};` +
    `var cbs=[].slice.call(f.querySelectorAll('input[name="module"][data-committed]'));` +
    // ADR-0113 server-injected constants: the SAME proration and coupon rounding
    // the order is priced with (moduleUpsell.createFirstChargeOrder ↔ applyOffer),
    // so the bar and the confirm card can never promise a different amount.
    `var FCM=${fcMonths},CPCT=${coupon ? coupon.percent : 0},AUTOC=${sub?.autoCharge ? "true" : "false"};` +
    // `remCount` rides out of sync() so the confirm card can warn that the two
    // halves of a mixed submit do NOT share a fate (see fcOpen).
    `var payNow=0,payAdds=[],remCount=0;` +
    // ⛔ THE ROUNDING RULE ARRIVES AS A FILE, it is not retyped here. The line that used
    // to stand in this spot — `Math.floor(p*FCM*(100-CPCT)/100)` PER MODULE, then summed —
    // was a second copy of moduleUpsell.createFirstChargeOrder's whole-basket discount, and
    // measured 2026-09-21 the two disagreed by 1 Ft on live data (1 626 on screen vs 1 627
    // charged). `splitFirstCharge` gives the charged total AND per-module lines that add up
    // to it, so the bar, the confirm card and the order are one arithmetic.
    `${COUPON_JS}` +
    `var fcLine=function(c){return +c.dataset.fcLine||0};` +
    `function fcAllocate(){var sp=CitCoupon.splitFirstCharge(` +
    `payAdds.map(function(c){return +c.dataset.price}),FCM,CPCT);` +
    `payNow=sp.total;payAdds.forEach(function(c,i){c.dataset.fcLine=sp.lines[i]})}` +
    `var apply=document.getElementById("adm-plan-apply"),lastDelta=0;` +
    `var lay=document.getElementById("adm-modlay"),pill=document.getElementById("adm-cartpill");` +
    `var pillN=document.getElementById("adm-cartpill-n"),pillT=document.getElementById("adm-cartpill-t");` +
    `var veil=document.getElementById("adm-cartveil"),cx=document.getElementById("adm-cart-x");` +
    `var PILLPAY=${jsonForScript(T(lang, "Kosár · most {sum}", { sum: "\u007f" }))};` +
    // Phone: the cart opens as a sheet over the page; desktop CSS ignores .open.
    `function cartOpen(){bar.classList.add("open");if(veil)veil.hidden=false;if(pill)pill.setAttribute("aria-expanded","true");if(cx)cx.focus()}` +
    `function cartClose(){if(!bar.classList.contains("open"))return;bar.classList.remove("open");if(veil)veil.hidden=true;if(pill)pill.setAttribute("aria-expanded","false")}` +
    `if(pill)pill.addEventListener("click",cartOpen);if(veil)veil.addEventListener("click",cartClose);if(cx)cx.addEventListener("click",cartClose);` +
    `document.addEventListener("keydown",function(e){if(e.key==="Escape")cartClose()});` +
    `var paybox=document.getElementById("adm-plan-paynow"),paysum=document.getElementById("adm-plan-paysum");` +
    `function sync(){var add=[],rem=[],delta=0;payNow=0;payAdds=[];cbs.forEach(function(c){` +
    `var was=c.dataset.committed==="1",is=c.checked,p=+c.dataset.price;` +
    `var row=c.closest("[data-modrow]");if(row)row.classList.toggle("is-dirty",was!==is);` +
    `if(is&&!was){add.push(c);delta+=p;if(p>0&&!c.dataset.rejoin){payAdds.push(c)}}` +
    `if(!is&&was){rem.push(c);delta-=p}});remCount=rem.length;` +
    // The basket is complete only now, and the discount is a property of the BASKET —
    // so the allocation happens here, once, before anything renders a number from it.
    `fcAllocate();` +
    `var any=add.length+rem.length>0;lastDelta=delta;bar.classList.toggle("show",any);` +
    // modules-cart ①: an EMPTY cart has no footprint — no desktop column, no phone button.
    `if(lay)lay.classList.toggle("has-cart",any);` +
    `if(pill){pill.hidden=!any;pillN.textContent=String(add.length+rem.length);` +
    `pillT.textContent=payNow>0?PILLPAY.replace("\\u007f",HUF(payNow)):"${T(lang, "Kosár")}"}` +
    `if(!any)cartClose();` +
    // ⭐ modules-cart-dependency ②: the cart GROUPS — a driver line, its brought-in
    // modules as indented „ehhez jár” lines (each quoting ITS OWN edge's catalogue
    // sentence), then one summary sentence with the monthly and the now figure.
    // Every line carries data-line-now; they add up to „Fizetendő most” exactly.
    `var lineOf=function(c,via){var p=+c.dataset.price;` +
    `var what=c.dataset.rejoin?"${T(lang, "visszakapcsolás — ki van fizetve {date}-ig", { date: esc(renewDateS) })}"` +
    `:p>0?"${T(lang, "fizetés most:")} <b>"+HUF(fcLine(c))+"</b> ("+FCM+" ${T(lang, "hónap a fordulónapig")})"` +
    `:"${T(lang, "azonnal él — díjmentes")}";` +
    `var na=' data-line-now="'+(c.dataset.rejoin?0:fcLine(c))+'"';` +
    `if(!via)return '<div class="adm-planbar__row"'+na+'><span><span class="adm-planbar__tag adm-planbar__tag--add">+ ${T(lang, "bekapcsol")}</span> · '+c.dataset.label+'</span><span>'+what+'</span></div>';` +
    `var r=((REQ||{})[via.value]||[]).filter(function(x){return x.id===c.value})[0];` +
    `return '<div class="adm-planbar__row adm-planbar__row--sub"'+na+'><span>${T(lang, "ehhez jár:")} <b>'+c.dataset.label+'</b>` +
    `<small class="adm-planbar__why">'+via.dataset.label+' → '+c.dataset.label+': '+(r?r.why:"")+'</small></span>` +
    // The driver line already says what the first charge covers; a sub-line repeating
    // „fizetés most: … (1 hónap a fordulónapig)” squeezed the desktop column (measured).
    `<span class="adm-planbar__amt"><b>'+(c.dataset.rejoin?"—":HUF(fcLine(c)))+'</b><small>'+HUF(p)+'${T(lang, "/hó")}</small></span></div>'};` +
    `rows.innerHTML=groupRows(add,lineOf)+` +
    `rem.map(function(c){return '<div class="adm-planbar__row"><span><span class="adm-planbar__tag adm-planbar__tag--del">− ${T(lang, "lemond")}</span> · '+c.dataset.label+'</span><span>${T(lang, "{date}-ig aktív maradna", { date: esc(renewDateS) })}</span></div>'}).join("");` +
    `if(paybox){paybox.hidden=payNow<=0;if(paysum)paysum.textContent=HUF(payNow)}` +
    // modules-cart ④: the card choice lives on the confirm card now, so the cart's
    // button only says WHERE it leads; which way the money goes is said there.
    `if(apply)apply.textContent=payNow>0?"${T(lang, "Tovább a fizetéshez")}":"${T(lang, "Alkalmazom a módosításokat")}";` +
    `if(tot)tot.textContent=HUF(base+delta*mult);` +
    `if(del){del.textContent=delta?"("+(delta>0?"+":"−")+HUF(Math.abs(delta*mult))+" ${T(lang, "a mostanihoz képest")}"+")":"";` +
    `del.className=delta>0?"adm-planbar__delta--up":"adm-planbar__delta--down"}` +
    `if(next)next.innerHTML=delta?HUF(base+delta*mult):next0;` +
    // ── owned-modules summary moves WITH the switches (approved contract) ──
    // A static server-rendered total that the toggles then contradict is worse
    // than no total: the owner would read a number the page no longer means.
    `if(sumT){var n2=SUMN+add.length-rem.length,m2=SUMMOD+delta;` +
    `sumT.textContent=HUF(sumBase+delta*sumMult);` +
    `if(nowP)nowP.textContent=delta?NOWLBL.replace("\\u0004",HUF(sumBase+delta*sumMult)):nowP0;` +
    `if(sumN)sumN.textContent=delta?SUMLBL.replace("\\u0002",String(n2)):sumN0;` +
    `if(sumMod)sumMod.textContent=delta?HUF(m2*sumMult):sumMod0;` +
    `if(sumModS)sumModS.textContent=delta?SUMSUB.replace("\\u0003",HUF(sumMult>1?m2:m2*12)):sumModS0;` +
    // The TOTAL cell's sub-line rides the SAME template as its two siblings, and
    // its figure is derived from the new total (÷ multiplier) — a toggle must not
    // be able to put two different divisors back into one row.
    `var nt=sumBase+delta*sumMult;` +
    `if(sumEq)sumEq.textContent=delta?SUMSUB.replace("\\u0003",HUF(sumMult>1?(nt-sumDom)/sumMult:nt*12))+DOMSFX:sumEq0;` +
    // Only the annual branch has the note (the ÷12 reading); it must follow too,
    // or the switches would leave a stale "ennyibe kerül havonta" under the bar.
    `if(sumNote&&sumMult>1)sumNote.textContent=delta` +
    `?SUMNOTE.replace("\\u0001",HUF(Math.round(nt/12))):sumNote0;}` +
    `if(window.__citPvSync)window.__citPvSync();}` +
    // ── ADR-0192 ④.1/④.2 · jóváhagyott kontraktus (module-dependency) ──────────
    // A kosár BEPIPÁLJA a függőséget és a SOR kimondja, miért. Azért a kliens és
    // nem a szerver: a terv-sáv és a fizetés-megerősítő a BEPIPÁLT checkboxokon
    // iterál, tehát a helyes ár magától következik — néma szerver-oldali
    // hozzávételnél a vevő 990-et látna és 2 170-et fizetne.
    // ⛔ A szerver-oldali kapu (applyModuleChange) ettől még áll: ez az elsődleges
    // ÚT, nem az egyetlen védelem.
    `var REQ={};cbs.forEach(function(c){try{REQ[c.value]=JSON.parse(c.dataset.requires||"[]")}catch(e){REQ[c.value]=[]}});` +
    // ── modules-cart-dependency (owner „3. B”, 2026-10-02 — Elek ADM-1) ──────────
    `var SUMG=${jsonForScript(T(lang, "{list} — együtt +{monthly}/hó, most {now}.", { list: "\u0001", monthly: "\u0002", now: "\u0003" }))};` +
    `var NT1=${jsonForScript(T(lang, "{module}: ehhez {list} modul is kell — ez is a kosárba került. Együtt most {now}, a havidíj {monthly}.", { module: "\u0001", list: "\u0002", now: "\u0003", monthly: "\u0004" }))};` +
    `var NT2=${jsonForScript(T(lang, "{module}: ehhez {list} modul is kell — ezek is a kosárba kerültek. Együtt most {now}, a havidíj {monthly}.", { module: "\u0001", list: "\u0002", now: "\u0003", monthly: "\u0004" }))};` +
    `var AND=${jsonForScript(" " + T(lang, "és") + " ")},WHYL=${jsonForScript(T(lang, "Mit miért? — a kosárban"))};` +
    // The basket in groups: a root is the owner's own pick (or anything nothing in the
    // basket drives); under it, recursively, what it brought in.
    `function groupRows(add,lineOf){var R=REQ||{},done={},html="";` +
    `function inAdd(id){return add.some(function(c){return c.value===id})}` +
    `function walk(c,via,g){done[c.value]=1;g.push(c);html+=lineOf(c,via);` +
    `(R[c.value]||[]).forEach(function(r){var b=cbFor(r.id);if(b&&inAdd(r.id)&&!done[r.id]&&b.dataset.self!=="1")walk(b,c,g)})}` +
    `function root(c){var g=[];walk(c,null,g);if(g.length<2)return;var mon=0,now=0;` +
    `g.forEach(function(x){mon+=+x.dataset.price;now+=x.dataset.rejoin?0:fcLine(x)});` +
    `html+='<div class="adm-planbar__sum">'+SUMG.replace("\u0001",g.map(function(x){return x.dataset.label}).join(" + "))` +
    `.replace("\u0002",HUF(mon)).replace("\u0003",HUF(now))+'</div>'}` +
    `add.filter(function(c){return c.dataset.self==="1"||!add.some(function(x){return x!==c&&(R[x.value]||[]).some(function(r){return r.id===c.value})})})` +
    `.forEach(function(c){if(!done[c.value])root(c)});` +
    `add.forEach(function(c){if(!done[c.value])root(c)});return html}` +
    // The click notice (B): on the card that brought others in, at the moment of the click.
    `var NOTE=null;` +
    `function paintNote(){[].forEach.call(document.querySelectorAll("[data-dep-notice]"),function(n){n.hidden=true;n.innerHTML=""});` +
    `if(!NOTE)return;var d=cbFor(NOTE.id);if(!d||!d.checked){NOTE=null;return}` +
    `var br=NOTE.br.filter(function(id){var b=cbFor(id);return b&&b.checked&&b.dataset.committed!=="1"});if(!br.length)return;` +
    `var now=fcLine(d),mon=+d.dataset.price;br.forEach(function(id){var b=cbFor(id);now+=fcLine(b);mon+=+b.dataset.price});` +
    `var row=d.closest("[data-modrow]"),n=row&&row.querySelector("[data-dep-notice]");if(!n)return;` +
    `n.innerHTML=(br.length>1?NT2:NT1).replace("\u0001","<b>"+labOf(NOTE.id)+"</b>")` +
    `.replace("\u0002",br.map(function(id){return art(id)+labOf(id)}).join(AND))` +
    `.replace("\u0003","<b>"+HUF(now)+"</b>").replace("\u0004","<b>+"+HUF(mon)+"</b>")` +
    `+'<button type="button" class="adm-shop__why" data-cart-open>'+WHYL+'</button>';n.hidden=false}` +
    `document.addEventListener("click",function(e){var t=e.target&&e.target.closest?e.target.closest("[data-cart-open]"):null;` +
    `if(!t)return;e.preventDefault();cartOpen();if(window.innerWidth>=900&&bar.scrollIntoView)bar.scrollIntoView({block:"nearest"})});` +
    `function cbFor(id){return f.querySelector('input[name="module"][value="'+id+'"][data-committed]')}` +
    `function labOf(id){var b=cbFor(id);return b?b.dataset.label:id}` +
    // A zárvány: fix-pont, hogy a lánc (booking → pricing → rooms) végig lefusson.
    `function closure(ids){var out=ids.slice();for(var g=0;g<12;g++){var add=false;` +
    `out.slice().forEach(function(id){(REQ[id]||[]).forEach(function(r){if(out.indexOf(r.id)<0){out.push(r.id);add=true}})});` +
    `if(!add)break}return out}` +
    `function checkedIds(){return cbs.filter(function(c){return c.checked}).map(function(c){return c.value})}` +
    // Ami ELTÖRNE, ha `id` kikapcsolna — ugyanaz a kérdés, amit a szerver
    // blockersOfRemoving()-ja tesz fel.
    `function blockers(id){return checkedIds().filter(function(x){return x!==id&&(REQ[x]||[]).some(function(r){return r.id===id})})}` +
    // Amit EGYÜTT kell lemondani (tranzitív) — ezt AJÁNLJA a felugró, nem hajtja végre.
    `function removalClosure(id){var ids=checkedIds(),gone=[id];for(var g=0;g<12;g++){var add=false;` +
    `ids.forEach(function(x){if(gone.indexOf(x)>=0)return;` +
    `if((REQ[x]||[]).some(function(r){return gone.indexOf(r.id)>=0})){gone.push(x);add=true}});if(!add)break}` +
    `return ids.filter(function(x){return gone.indexOf(x)>=0})}` +
    // A SOR mondja meg MIT: a pirula + a katalógus mondata. ⛔ Csak arra a sorra,
    // amit a tulaj NEM maga pipált be és nincs kifizetve — egy sajátkezű választás
    // nem „együtt jár".
    `function markDeps(){var ids=checkedIds();cbs.forEach(function(c){` +
    `var row=c.closest("[data-modrow]");if(!row)return;` +
    `var drv=ids.filter(function(x){return x!==c.value&&(REQ[x]||[]).some(function(r){return r.id===c.value})});` +
    `var isDep=c.checked&&drv.length>0&&c.dataset.self!=="1"&&c.dataset.committed!=="1";` +
    `row.classList.toggle("is-dep",isDep);var w=row.querySelector("[data-dep-why]");` +
    `if(isDep&&w){var d=drv[0],r=(REQ[d]||[]).filter(function(x){return x.id===c.value})[0];` +
    `w.textContent=labOf(d)+${jsonForScript(" — " + T(lang, "ehhez jár.") + " ")}+(r?r.why:"")}})}` +
    `cbs.forEach(function(c){c.addEventListener("change",function(){` +
    `if(c.checked){c.dataset.self="1";` +
    `var br=[];closure([c.value]).forEach(function(id){var b=cbFor(id);if(b&&!b.checked){b.checked=true;b.dataset.self="0";br.push(id)}});` +
    `if(br.length)NOTE={id:c.value,br:br};` +
    `}else{if(NOTE&&NOTE.id===c.value)NOTE=null;var bl=blockers(c.value);` +
    `if(bl.length){c.checked=true;depOpen(c.value,removalClosure(c.value));return}` +
    // Visszavesszük, amit ez hozott be: KEEP = a kifizetett + a kézzel pipált
    // modulok zárványa. Ami ezen kívül esik, azért a tulaj nem fizethet.
    `c.dataset.self="0";var keep=closure(checkedIds().filter(function(x){` +
    `var b=cbFor(x);return b&&(b.dataset.committed==="1"||b.dataset.self==="1")}));` +
    `cbs.forEach(function(b){if(!b.checked||b.dataset.committed==="1"||b.dataset.self==="1")return;` +
    `if(keep.indexOf(b.value)<0)b.checked=false})}` +
    `sync()})});` +
    // A BLOKKOLÓ felugró (ADR-0192 ④.2): ajánlat, nem végrehajtás.
    `var dm=document.querySelector("[data-dep-modal]"),dv=document.querySelector("[data-dep-veil]");` +
    `var depGone=null;` +
    `function art(id){var b=cbFor(id);return (b&&b.dataset.art?b.dataset.art:"")+" "}` +
    `function depOpen(id,gone){if(!dm)return;depGone=gone;` +
    `var others=gone.filter(function(x){return x!==id});` +
    `dm.querySelector("[data-dep-t]").textContent=labOf(id)+${jsonForScript(
      " " + T(lang, "nem kapcsolható ki, amíg"),
    )}+" "+others.map(function(x){return art(labOf(x))+labOf(x)}).join(${jsonForScript(
      " " + T(lang, "és") + " ",
    )})+${jsonForScript(" " + T(lang, "él."))};` +
    `var r=null;others.forEach(function(o){(REQ[o]||[]).forEach(function(x){if(x.id===id)r=x})});` +
    `dm.querySelector("[data-dep-b]").textContent=r?r.why:"";` +
    `dm.querySelector("[data-dep-l]").innerHTML=gone.map(function(g){var b=cbFor(g);` +
    `return '<li><span>'+labOf(g)+'</span><b>−'+HUF(b?+b.dataset.price:0)+'</b></li>'}).join("");` +
    `dm.querySelector("[data-dep-all]").textContent=${jsonForScript(
      T(lang, "Mind a {n}-t lemondom", { n: "\u0005" }),
    )}.replace("\u0005",String(gone.length));` +
    `dm.hidden=false;dv.hidden=false;dm.querySelector("[data-dep-keep]").focus()}` +
    `function depClose(){if(!dm)return;dm.hidden=true;dv.hidden=true;depGone=null}` +
    `if(dm){dm.querySelector("[data-dep-keep]").addEventListener("click",depClose);` +
    `dv.addEventListener("click",depClose);` +
    `document.addEventListener("keydown",function(e){if(e.key==="Escape"&&!dm.hidden)depClose()});` +
    `dm.querySelector("[data-dep-all]").addEventListener("click",function(){` +
    `if(!depGone)return;depGone.forEach(function(id){var b=cbFor(id);if(b){b.checked=false;b.dataset.self="0"}});` +
    `depClose();sync()})}` +
    `var _sync0=sync;sync=function(){_sync0();markDeps();paintNote()};` +
    `cbs.forEach(function(c){c.addEventListener("change",sync)});` +
    `[].forEach.call(f.querySelectorAll('input[name="card"]'),function(r){r.addEventListener("change",fcPaint)});` +
    `var rst=document.getElementById("adm-plan-reset");if(rst)rst.addEventListener("click",function(){` +
    `cbs.forEach(function(c){c.checked=c.dataset.committed==="1"});sync()});` +
    // ── ADR-0113 confirm card: a submit that would charge stops here first ──
    `var fcm=document.querySelector("[data-fc-modal]"),fcv=document.querySelector("[data-fc-veil]");` +
    `var fcOk=false;` +
    `function fcOpen(){var lines=fcm.querySelector("[data-fc-lines]");` +
    `lines.innerHTML=payAdds.map(function(c){var p=+c.dataset.price;` +
    `return '<div class="adm-fc__line"><span>'+c.dataset.label+' · '+FCM+' ${T(lang, "hó")} × '+HUF(p)+(CPCT?' − '+CPCT+'%':'')+'</span><b>'+HUF(fcLine(c))+'</b></div>'}).join("")+` +
    `'<div class="adm-fc__line adm-fc__line--total"><span>${T(lang, "Fizetendő most")}</span><b>'+HUF(payNow)+'</b></div>'+` +
    // modules-cart ③: the next-invoice figure's named successor — every paid submit
    // passes this card, so the owner sees what the next invoice becomes before paying.
    `'<div class="adm-fc__next"><span>${T(lang, "Következő számla ({date}) így", { date: esc(renewDate) })}</span><b>'+` +
    `HUF(base+lastDelta*mult)+(lastDelta?' ('+(lastDelta>0?'+':'−')+HUF(Math.abs(lastDelta*mult))+')':'')+'</b></div>';` +
    `cartClose();fcPaint();` +
    `fcm.hidden=false;fcv.hidden=false;fcm.querySelector("[data-fc-keep]").focus();}` +
    // The note and the pay button follow the card choice (ADR-0226 wallet ⑧, now here).
    `function fcPaint(){var cr=f.querySelector('input[name="card"]:checked');var saved=AUTOC&&!(cr&&cr.value==="new");` +
    // ⚠️ A MIXED submit's two halves do NOT share a fate, and this is the last
    // screen where we can still say so: the cancellations are written the moment
    // the form posts, while the purchase only lands if the money does. If the
    // charge is declined (or the tenant walks away from the pay page), the
    // cancellation stays — so a submit meant as a SWAP can leave only the losing
    // half behind. Said BEFORE the click, not in the banner afterwards: a warning
    // that arrives after the deed cannot change the decision, and the pay-page
    // detour would swallow the redirect that carried it anyway.
    `fcm.querySelector("[data-fc-note]").textContent=(saved` +
    `?"${T(lang, "A tárolt kártya-megbízását terheljük. A modul a sikeres terheléskor azonnal élesedik; a következő ({date}) számlán már normál tételként szerepel.", { date: esc(renewDate) })}"` +
    `:"${T(lang, "A fizetőoldalra irányítjuk. A modul CSAK a fizetés beérkezése után jelenik meg az oldalán; a következő ({date}) számlán már normál tételként szerepel.", { date: esc(renewDate) })}")` +
    `+(remCount?" ${T(lang, "A lemondása ettől függetlenül érvénybe lép — akkor is, ha ez a fizetés nem megy végbe.")}":"");` +
    `fcm.querySelector("[data-fc-go]").textContent=(saved?"${T(lang, "Terhelés és élesítés — {sum}", { sum: "\u007f" })}":"${T(lang, "Tovább a fizetéshez — {sum}", { sum: "\u007f" })}").replace("\\u007f",HUF(payNow));}` +
    `function fcClose(){fcm.hidden=true;fcv.hidden=true;}` +
    `if(fcm){f.addEventListener("submit",function(e){if(payNow>0&&!fcOk){e.preventDefault();fcOpen();}});` +
    `fcm.querySelector("[data-fc-keep]").addEventListener("click",fcClose);` +
    `fcv.addEventListener("click",fcClose);` +
    `fcm.querySelector("[data-fc-go]").addEventListener("click",function(){fcOk=true;});` +
    `document.addEventListener("keydown",function(e){if(e.key==="Escape"&&!fcm.hidden)fcClose();});}` +
    `sync();})();</script>` +
    // ADR-0088 ⑨: the revoke button opens the confirm dialog instead of posting.
    // No JS ⇒ no dialog, and the button is inert — so the no-JS path shows the
    // form inside the (then always-visible) dialog rather than silently failing.
    `<script>(function(){var m=document.querySelector("[data-mand-modal]"),v=document.querySelector("[data-mand-veil]");` +
    `if(!m)return;var b=document.querySelector("[data-mand-revoke]");if(!b)return;` +
    `function open(){m.hidden=false;v.hidden=false;var k=m.querySelector("[data-mand-keep]");if(k)k.focus();}` +
    `function close(){m.hidden=true;v.hidden=true;b.focus();}` +
    `b.addEventListener("click",open);v.addEventListener("click",close);` +
    `m.querySelector("[data-mand-keep]").addEventListener("click",close);` +
    `document.addEventListener("keydown",function(e){if(e.key==="Escape"&&!m.hidden)close();});})();</script>` +
    // ── preview: overlay + shop-card thumbnails ──
    `<script>(function(){var f=document.getElementById("adm-modform"),ov=document.getElementById("adm-pv");` +
    `if(!f||!ov)return;` +
    `var body=document.getElementById("adm-pv-body"),frame=document.getElementById("adm-pv-frame");` +
    `var foot=document.getElementById("adm-pv-foot"),ttl=document.getElementById("adm-pv-ttl");` +
    `var base=${mv.baseMonthly},focus=null;` +
        `${MONEY_JS}` +
        `var CUR=${jsonForScript(viewCurrency(mv.currency ?? sub?.currency))};` +
    `var HUF=function(n){return CitMoney.formatMinor(n,CUR,${jsonForScript(lang)})};` +
    `var cbs=[].slice.call(f.querySelectorAll('input[name="module"][data-committed]'));` +
    `var OWNED=${jsonForScript(Object.fromEntries(mv.modules.map((m) => [m.id, m.active])))};` +
    `var LABEL=${jsonForScript(Object.fromEntries(mv.modules.map((m) => [m.id, T(lang, m.label)])))};` +
    `var PRICE=${jsonForScript(Object.fromEntries(mv.modules.map((m) => [m.id, m.spine ? 0 : m.priceMonthly])))};` +
    // ADR-0515 §5/§6: owned = bought (a try is not), the first charge per module (the detail's
    // figure), who may start a try, and the running tries' „Kipróbálja — …-ig”.
    `OWNED=${jsonForScript(Object.fromEntries(mv.modules.map((m) => [m.id, m.active && !m.tryUntil && !m.trialGrant])))};` +
    `var FIRST=${jsonForScript(pvFirst)};var TRYOK=${jsonForScript(pvTryOk)};var TRYING=${jsonForScript(pvTrying)};` +
    `var MSG=${jsonForScript({
      buy: T(lang, "Megrendelem — most {price}", { price: "\u0001" }),
      keep: T(lang, "Megtartom — most {price}", { price: "\u0001" }),
      tryit: T(lang, "Kipróbálom {n} napig ingyen", { n: String(MODULE_TRY_DAYS) }),
      live: T(lang, "Ez már él az oldalán"),
      ttl: T(lang, "Előnézet: így nézne ki az oldala ezzel: {name}{price}", { name: "\u0001", price: "\u0002" }),
      per: T(lang, "{price}/hó", { price: "\u0001" }),
    })};` +
    `function cbOf(id){return f.querySelector('input[name="module"][value="'+id+'"][data-committed]')}` +
    `function wanted(){var ids=[];cbs.forEach(function(c){if(c.checked)ids.push(c.value)});return ids}` +
    `function total(){var s=base;cbs.forEach(function(c){if(c.checked)s+=+c.dataset.price});return s}` +
    // The site is laid out against the iframe's OWN width, then scaled to fit: the
    // desktop layout stays a real desktop layout even on a 390px phone.
    `function fit(){var w=body.clientWidth||390,h=body.clientHeight||600;` +
    `var nat=body.dataset.vw==="phone"?390:1200;var k=Math.min(1,(w-2)/nat);` +
    `frame.style.zoom=String(k);frame.style.height=Math.round(h/k)+"px"}` +
    `function setVw(v){body.dataset.vw=v;` +
    `[].slice.call(ov.querySelectorAll("[data-pvw]")).forEach(function(b){b.setAttribute("aria-pressed",String(b.dataset.pvw===v))});fit()}` +
    // ADR-0119 ⑥: the preview overlay is a SECOND buying path — its footer offers
    // the same add button. The shop card alone would have left this one open
    // (the guard found it: one add label survived in this inline script).
    //
    // Under a freeze the add branch is not emitted AT ALL, rather than emitted
    // and skipped at runtime: an unreachable label is still shipped text, and a
    // guard reading the page cannot tell the difference between a button that is
    // there and one that merely could be. Don't ship what must not happen.
    `var acts=document.getElementById("adm-pv-acts");` +
    `function paint(){var t=total();var a="";` +
    `if(focus&&TRYING[focus]){a='<span class="adm-chip adm-chip--free">'+TRYING[focus]+'</span>'}` +
    `if(focus&&!OWNED[focus]){var c=cbOf(focus),on=c&&c.checked;` +
    (frozen
      ? `a+='<span class="adm-shop__shut">${T(lang, "Rendezés után vehető fel")}</span>';`
      : `a+='<button type="button" class="citui-btn '+(on?"citui-btn--ghost":"citui-btn--primary")+'" data-pvadd="'+focus+'">'+` +
        `(on?'${T(lang, "Kiveszem a kosárból")}':(TRYING[focus]?MSG.keep:MSG.buy).replace("\u0001",HUF(FIRST[focus]||0)))+'</button>';` +
        `if(TRYOK[focus])a+='<button type="submit" class="citui-btn citui-btn--ghost" form="adm-try" name="module" value="'+focus+'">'+MSG.tryit+'</button>';`) +
    `foot.innerHTML='<span class="adm-chip">${T(lang, "Havi díj így:")} '+HUF(t)+'</span>'}` +
    `else{if(focus&&OWNED[focus])a+='<span class="adm-chip adm-chip--free">'+MSG.live+'</span>';` +
    `foot.innerHTML='<span class="adm-chip">${T(lang, "Havi díj így:")} '+HUF(t)+'</span>'}` +
    `acts.innerHTML=a;` +
    `ttl.textContent=focus?MSG.ttl.replace("\u0001",LABEL[focus]).replace("\u0002",OWNED[focus]?"":" · "+MSG.per.replace("\u0001",HUF(PRICE[focus]))):"${T(lang, "Így nézne ki az oldalán")}"}` +
    `function load(){var ids=wanted();if(focus&&ids.indexOf(focus)<0)ids.push(focus);` +
    `frame.src="/admin/modules/preview?on="+encodeURIComponent(ids.join(","))+` +
    `(focus?"#focus="+encodeURIComponent(focus):"")}` +
    `window.__citPvSync=function(){if(ov.hidden)return;paint();load()};` +
    `function open(id){focus=id||null;ov.hidden=false;` +
    `setVw(window.matchMedia("(max-width:820px)").matches?"phone":"desktop");paint();load()}` +
    `function close(){ov.hidden=true;if(document.fullscreenElement)document.exitFullscreen()}` +
    `document.addEventListener("click",function(e){var t=e.target.closest("[data-pv],[data-pvw],[data-pvx],[data-pvadd]");` +
    `if(!t)return;` +
    `if(t.dataset.pv!=null&&t.dataset.pv!==""){e.preventDefault();open(t.dataset.pv);return}` +
    `if(t.dataset.pvw){setVw(t.dataset.pvw);return}` +
    `if(t.dataset.pvx){close();return}` +
    `if(t.dataset.pvadd){var c=cbOf(t.dataset.pvadd);if(c){c.checked=!c.checked;` +
    `c.dispatchEvent(new Event("change",{bubbles:true}));if(c.checked)close()}}});` +
    `document.getElementById("adm-pv-x").addEventListener("click",close);` +
    `var fs=document.getElementById("adm-pv-fs");` +
    `fs.addEventListener("click",function(){if(document.fullscreenElement)document.exitFullscreen();` +
    `else if(ov.requestFullscreen)ov.requestFullscreen()});` +
    `document.addEventListener("fullscreenchange",function(){` +
    `fs.textContent=document.fullscreenElement?"${T(lang, "Kilépek")}":"${T(lang, "Teljes képernyő")}";setTimeout(fit,60)});` +
    `window.addEventListener("resize",fit);` +
    `document.addEventListener("keydown",function(e){if(e.key==="Escape"&&!ov.hidden)close()});` +
    // Shop-card thumbnails: ONE all-in render, clipped per card through the hash.
    // The first frame is primed alone so the rest hit the browser cache instead of
    // firing a dozen parallel renders at the server.
    `var th=[].slice.call(document.querySelectorAll(".adm-shop__thumb iframe[data-src]"));` +
    `function fitTh(){th.forEach(function(i){var w=i.parentElement.clientWidth||300;` +
    `i.style.transform="scale("+(w/620)+")"})}` +
    `fitTh();window.addEventListener("resize",fitTh);` +
    `function go(i){if(!i.dataset.src)return;i.src=i.dataset.src;delete i.dataset.src}` +
    `if(th.length){var rest=th.slice(1);var first=th[0];` +
    `var after=function(){if(!("IntersectionObserver"in window)){rest.forEach(go);return}` +
    `var io=new IntersectionObserver(function(es){es.forEach(function(en){if(en.isIntersecting){go(en.target);io.unobserve(en.target)}})},{rootMargin:"300px"});` +
    `rest.forEach(function(i){io.observe(i)})};` +
    `first.addEventListener("load",after,{once:true});first.addEventListener("error",after,{once:true});go(first)}` +
    `})();</script>`;

  // ── danger zone: whole-subscription cancel (two-step via <details>, no-JS safe) ──
  // ADR-0094 ② (approved plan B): under a RUNNING domain commitment the cancel
  // button does NOT open the two-step confirm — it links to the interposed
  // settlement page, and the cancellation can only be closed from there.
  let danger = "";
  if (sub) {
    danger = sub.cancelAtPeriodEnd
      ? `<div class="adm-danger"><h3>${T(lang, "Előfizetés lemondása")}</h3>` +
        `<div class="adm-danger__done">${T(lang, "Előfizetése {date}-án zárul. Addig minden változatlanul él.", { date: esc(renewDateS) })} ` +
        (domainSettle?.settlementPaid
          ? // The kötbér moved: undoing that is a support act, not a button.
            T(lang, "A hűségidő-elszámolás rendezve — ha mégis folytatná, írjon nekünk.")
          : `<button class="citui-btn citui-btn--ghost" form="adm-sub-resume" type="submit">${T(lang, "Meggondoltam magam — folytatom")}</button>`) +
        `</div></div>`
      : domainSettle?.commitmentActive
        ? `<div class="adm-danger"><h3>${T(lang, "Előfizetés lemondása")}</h3>` +
          `<p class="citui-hint" style="margin:0 0 8px">${T(lang, "A webcíméhez futó hűségidő tartozik, ezért a lemondás elszámolással jár. A tételes elszámolást a következő oldalon mutatjuk meg — dönteni és lemondani is ott tud.")}</p>` +
          `<a class="citui-btn citui-btn--ghost" href="/admin/subscription/settlement">${T(lang, "Előfizetés lemondása…")}</a></div>`
        : `<div class="adm-danger"><h3>${T(lang, "Előfizetés lemondása")}</h3>` +
          // Under a freeze the paid period is already OVER — that is why the site
          // is down. Promising it "stays reachable until then" on the same screen
          // as the suspension notice is the second half of the contradiction the
          // owner caught (2026-09-11).
          //
          // ⛔ The frozen sentence used to be a DOUBLE NEGATIVE ("a rendezetlen díj
          // kiegyenlítése NÉLKÜL SEM kapcsol vissza" — Elek FK-006a, 2026-09-13):
          // the reader has to unwind two negations to extract one fact. Three
          // positive statements instead — what cancelling does NOT do, what it
          // DOES do, and the one way back — because this sentence sits directly
          // above the button that ends the subscription, and ambiguity in front
          // of an irreversible control is a decision made on a misreading.
          `<p class="citui-hint" style="margin:0">${
            frozen
              ? T(lang, "A honlap jelenleg fel van függesztve. A lemondás nem kapcsolja vissza: az oldal felfüggesztve marad, az előfizetés pedig lezárul. Visszakapcsolni a rendezetlen díj befizetésével tud.")
              : T(lang, "A honlap a már kifizetett időszak végéig ({date}) elérhető marad, utána lekerül.", { date: esc(renewDate) })
          }</p>` +
          `<details><summary>${T(lang, "Előfizetés lemondása…")}</summary>` +
          `<p style="font-size:.85rem;margin:8px 0"><b>${T(lang, "Biztos benne?")}</b> ${T(lang, "{date} után a honlapja nem lesz elérhető a vendégeknek.", { date: esc(renewDate) })}</p>` +
          `<button class="citui-btn adm-btn-bad" form="adm-sub-cancel" type="submit">${T(lang, "Igen, lemondom")}</button>` +
          `</details></div>`;
  }
  // The cancel/resume forms live OUTSIDE the module form (nested forms are invalid).
  const dangerForms =
    `<form id="adm-visform" method="POST" action="/admin/module-visibility"></form>` +
    // ADR-0515 §6: the 7-day try (start / „Kikapcsolom most”) — its buttons live inside the
    // module form and point here with form="adm-try", never nested.
    `<form id="adm-try" method="POST" action="/admin/modules/try"></form>` +
    `<form id="adm-sub-cancel" method="POST" action="/admin/subscription/cancel"></form>` +
    `<form id="adm-sub-resume" method="POST" action="/admin/subscription/resume"></form>` +
    (sub?.autoCharge
      ? `<form id="adm-mand-off" method="POST" action="/admin/subscription/auto-charge-off"></form>`
      : "");

  const overviewJs = overviewScript(viewCurrency(mv.currency ?? sub?.currency), lang);
  // ADR-0515 (approved plan modulok-dijak): the money answer FIRST — the period bar, the fee in
  // one number with the package name, the package ladder. Not under a freeze: that page is about
  // the debt (freeze-state-v2 ①), and the shop is shut anyway.
  const overview =
    sub && !frozen
      ? modulesOverview(mv, sub, lang, { renewDate, previewHref: (id) => previewHref(id, committedIds) })
      : "";
  return (
    stateCard +
    banner +
    overview +
    `<form method="POST" action="/admin/modules" id="adm-modform">` +
    // ADR-0113 (approved "B" contract, design-refs/console/modules-pay-gate): say
    // what the switches DO before the click — a paid module appears AFTER its
    // prorated first fee is paid; cancels honour the paid period. §I: the button
    // must never surprise.
    // ⛔ ADR-0119 ① (mérve 2026-09-13, Elek FK-006a HIBA-1): ez a bevezető KÉT
    // elérhetőség-ígéretet tett — „meg is nézheti a saját oldalán" és „a díj
    // kifizetése után jelenik meg az oldalán" — egy olyan lapon, amelynek a saját
    // fejléce kimondja, hogy a honlap NEM elérhető. A fagyasztott változat ugyanazt
    // az információt adja, csak az ígéret nélkül: az előnézet a tulaj MAGÁN nézete,
    // és a rendezésig semmi nem jelenik meg a vendégeknek.
    // ⛔ IRÁNY-HAZUGSÁG (Elek FK-002 újramérés, 2026-09-14): ez a bekezdés „azt
    // fent találja”-t ígért a megvásárolt modulokra — mérve viszont MINDKÉT blokk
    // ALATTA renderel (390 px: bekezdés y=643, „Az én moduljaim” y=915, kirakat
    // y=4242; 1280 px: 432 / 524 / 1763). A bekezdés FÖLÖTT csak az Előfizetés-
    // kártya van, tehát a mondat egy nem létező helyre küldte a tulajt. Előre
    // mutató megfogalmazás, mert a szerkezet előre mutat; az irány-állítást
    // mostantól a `modules-intro-direction-check` őr köti a RENDERELT sorrendhez.
    `<p class="adm-lead">${
      frozen
        ? T(lang, "Amit még hozzáadhatna, azt alább találja; ami már az Öné, azt utána — az előnézet ilyenkor is megmutatja őket, de csak Önnek. A kapcsolók itt még nem élesítenek: a kosárba gyűjtjük, mi változna és mennyibe kerül. A felfüggesztés alatt új modul nem vehető fel, és a meglévők sem jelennek meg a vendégeknek. Amit lemond, a már kifizetett időszak végéig az Öné marad.")
        : T(lang, "Amit még megrendelhet vagy ingyen kipróbálhat, azt alább találja; ami már az Öné, azt utána — és mindegyiket meg is nézheti a saját oldalán, mielőtt dönt. A kapcsolók itt még nem élesítenek: a kosárba gyűjtjük, mi változna és mennyibe kerül. Fizetős modul a díj kifizetése után jelenik meg az oldalán — az első díj időarányos, a fordulónapig szól, utána a modul a normál számláján szerepel. Amit lemond, a már kifizetett időszak végéig aktív marad.")
    }</p>` +
    appliedBox +
    // The desktop cart is a column beside the shop, but only while it holds
    // something (JS sets .has-cart) — an empty cart takes no width.
    `<div class="adm-modlay" id="adm-modlay"><div class="adm-modlay__main">` +
    blocks +
    `</div><aside class="adm-modlay__cart">` +
    planBar +
    `</aside></div>` +
    cartPill +
    planModals +
    `<p class="citui-hint" style="margin-top:14px">${T(lang, "Kérdése van a csomagról? Írjon:")} <a href="mailto:${esc(contactEmail)}">${esc(contactEmail)}</a></p>` +
    `</form>` +
    subCard +
    danger +
    dangerForms +
    previewOverlay +
    js +
    overviewJs
  );
}

/** ADR-0094 ② — the interposed settlement page's view data (public.ts assembles
 *  from settlementQuote/openSettlement; the contract lives at
 *  assets/design-refs/console/domain-settlement/README.md). */
export interface DomainSettlementView {
  readonly domainName: string;
  readonly monthsTotal: number;
  readonly monthsElapsed: number;
  readonly monthsRemaining: number;
  /** Monthly base of the kötbér (the committed minimum), HUF. */
  readonly penaltyBase: number;
  readonly penaltyTotal: number;
  readonly buyoutPrice: number;
  /** ADR-0450: ISO 4217 of every amount here (the tenant's region); absent = HUF (fixtures). */
  readonly currency?: string;
  /** ISO date the site stays reachable until; null = not known yet. */
  readonly accessEndDate: string | null;
  /** A recorded settlement — the done screen renders this DB truth. */
  readonly done: { readonly takeDomain: boolean; readonly total: number } | null;
  readonly error: string | null;
}

/**
 * The settlement page (approved plan B, ADR-0094 ②). What the plan BINDS:
 * loyalty bar with real months + meter; itemised bill (kötbér always, buyout
 * only when the domain is taken); the checkbox flips the bill line, the total,
 * the red button's label AND the consequence text together; "Mégsem" goes back
 * writing nothing; the done screen states payment path, end date, domain fate
 * and the §9 transfer rule. Money truth is server-side (settlementQuote) — the
 * JS only mirrors it live.
 */
export function domainSettlementSection(view: DomainSettlementView, lang = "hu"): string {
  const huf = moneyIn(view.currency, lang);
  const dom = esc(view.domainName);
  const back = `<a class="citui-btn citui-btn--ghost" style="width:100%" href="/admin?tab=modulok">${T(lang, "Vissza")}</a>`;
  const head = (title: string) =>
    `<div class="adm-card__head"><span class="adm-ico">${ic("domain", 20)}</span>` +
    `<h2>${title}</h2>${helpLink("admin.settlement", lang)}</div>`;

  if (view.done) {
    const fate = view.done.takeDomain
      ? T(lang, "{Art} {domain} tulajdonjog-átadását előkészítettük — a lépéseket a fizetés rendezése után e-mailben küldjük.", { Art: huArticle(view.domainName), domain: dom })
      : T(lang, "{Art} {domain} webcím nálunk maradt.", { Art: huArticle(view.domainName), domain: dom });
    return (
      `<div class="adm-card">` +
      head(T(lang, "Elszámolás rögzítve")) +
      `<div class="adm-settle__done">${ic("check", 18)}<span>` +
      T(lang, "Az elszámolást rögzítettük ({total}), a fizetéshez e-mailben küldtük a linket.", { total: esc(huf(view.done.total)) }) +
      ` ` +
      (view.accessEndDate
        ? T(lang, "A honlap {date} napig elérhető marad.", { date: esc(view.accessEndDate) }) + ` `
        : "") +
      `<b>${fate}</b></span></div>` +
      `<p class="citui-hint" style="margin:0 0 14px">${T(lang, "A webcím tulajdonjoga minden esetben csak a teljes elszámolás (kötbér és díjak) maradéktalan rendezése után száll át (ÁSZF 9. pont).")}</p>` +
      back +
      `</div>`
    );
  }

  const pct = Math.max(
    0,
    Math.min(100, Math.round((view.monthsElapsed / Math.max(1, view.monthsTotal)) * 100)),
  );
  const totalNoDomain = huf(view.penaltyTotal);
  const err = view.error
    ? `<div class="adm-saved" role="alert">${ic("alert", 18)} ${esc(view.error)}</div>`
    : "";
  const accessSentence = view.accessEndDate
    ? ` ${T(lang, "A honlap {date} után nem lesz elérhető a vendégeknek.", { date: esc(view.accessEndDate) })}`
    : "";

  return (
    `<div class="adm-card">` +
    head(T(lang, "Lemondás — elszámolás a hűségidőről")) +
    `<p class="adm-lead">${T(lang, "Az „Előfizetés lemondása” gombra kattintva érkezett ide.")}</p>` +
    err +
    `<div class="adm-settle__dombar"><span class="adm-settle__ico">${ic("domain", 20)}</span>` +
    `<div style="flex:1;min-width:0"><b>${dom}</b>` +
    `<span>${T(lang, "saját webcím tőlünk — a vállalt {n} hónapból {m} telt el, {k} van hátra", { n: String(view.monthsTotal), m: String(view.monthsElapsed), k: String(view.monthsRemaining) })}</span>` +
    `<div class="adm-settle__meter"><i style="width:${pct}%"></i></div></div></div>` +
    `<p style="font-size:.88rem;margin:0 0 4px"><b>${T(lang, "A hűségidő alatt a lemondás elszámolással jár.")}</b> ` +
    T(lang, "A hátralévő {k} hónap díja a vállalt minimum tarifán mindenképp fizetendő; a webcímet választása szerint viheti vagy hagyja.", { k: String(view.monthsRemaining) }) +
    `</p>` +
    `<form method="POST" action="/admin/subscription/settlement" id="adm-settle">` +
    `<label class="adm-settle__row" data-domtoggle><input type="checkbox" name="takedomain" value="1">` +
    `<span style="flex:1;min-width:0"><span class="adm-settle__rt">${T(lang, "A webcímet is elviszem")}</span>` +
    // ⛔ ADR-0101 ①: a névelő a WEBCÍM nevéből dől el (huArticle), nem a „(z)"-ből.
    // A {domain} itt <b>-be van csomagolva — a döntést ezért a nyers névre kérjük,
    // különben a „<" karakter döntene névelőt.
    `<span class="adm-settle__rd">${T(lang, "{Art} {domain} tulajdonjoga a fizetés után az Öné, és bárhová elviheti. Enélkül a webcím nálunk marad.", { Art: huArticle(view.domainName), domain: `<b>${dom}</b>` })}</span></span>` +
    `<span class="adm-settle__rp">+ ${esc(huf(view.buyoutPrice))}</span></label>` +
    `<div class="adm-settle__bill"><dl>` +
    `<dt>${T(lang, "Hátralévő hűségidő")}<small>${T(lang, "{k} hónap × {base} (vállalt minimum)", { k: String(view.monthsRemaining), base: esc(huf(view.penaltyBase)) })}</small></dt>` +
    `<dd>${esc(totalNoDomain)}</dd>` +
    `<dt>${T(lang, "Webcím vételára")}<small>${T(lang, "csak ha elviszi")}</small></dt><dd data-domline>—</dd>` +
    `<dt class="adm-settle__total"><strong>${T(lang, "Összesen fizetendő")}</strong></dt>` +
    `<dd class="adm-settle__total" data-total>${esc(totalNoDomain)}</dd>` +
    `</dl></div>` +
    `<div class="adm-settle__conseq"><span data-domfate>${T(lang, "A webcímet nem viszi el: {art} {domain} nálunk marad.", { art: huArticleLower(view.domainName), domain: dom })}</span>${accessSentence}</div>` +
    `<button class="citui-btn adm-btn-bad" style="width:100%;margin-top:12px" type="submit" data-settle>` +
    `${T(lang, "Elszámolás és lemondás — {total}", { total: esc(totalNoDomain) })}</button>` +
    `</form>` +
    `<a class="citui-btn citui-btn--ghost" style="width:100%;margin-top:9px" href="/admin?tab=modulok">${T(lang, "Mégsem mondom le — vissza")}</a>` +
    `</div>` +
    `<script>(function(){` +
    `var row=document.querySelector('[data-domtoggle]');if(!row)return;` +
    `var box=row.querySelector('input');` +
    `var PEN=${view.penaltyTotal},BUY=${view.buyoutPrice};` +
    `${MONEY_JS}` +
    `var CUR=${jsonForScript(viewCurrency(view.currency))};` +
    `function huf(n){return CitMoney.formatMinor(n,CUR,${jsonForScript(lang)})}` +
    `var FATE_ON=${jsonForScript(T(lang, "A webcímet elviszi: {art} {domain} tulajdonjoga a fizetés után az Öné.", { art: huArticleLower(view.domainName), domain: view.domainName }))};` +
    `var FATE_OFF=${jsonForScript(T(lang, "A webcímet nem viszi el: {art} {domain} nálunk marad.", { art: huArticleLower(view.domainName), domain: view.domainName }))};` +
    `var BTN=${jsonForScript(T(lang, "Elszámolás és lemondás — {total}", { total: "@@" }))};` +
    // The row is a <label>: the native click toggles the box itself — only the
    // change event recomputes (a manual toggle here would flip it back; measured
    // double-toggle in the plan mock, 2026-09-03).
    `function sync(){var on=box.checked;row.classList.toggle('is-on',on);` +
    `var total=PEN+(on?BUY:0);` +
    `document.querySelectorAll('[data-domline]').forEach(function(el){el.textContent=on?huf(BUY):'\\u2014'});` +
    `document.querySelectorAll('[data-total]').forEach(function(el){el.textContent=huf(total)});` +
    `document.querySelectorAll('[data-settle]').forEach(function(el){el.textContent=BTN.replace('@@',huf(total))});` +
    `document.querySelectorAll('[data-domfate]').forEach(function(el){el.textContent=on?FATE_ON:FATE_OFF});}` +
    `box.addEventListener('change',sync);sync();` +
    `})();</script>`
  );
}

/**
 * The receipt state of a purchase whose generation has not been delivered yet.
 *
 * ⛔ WHY IT EXISTS (Elek FK-005b, 2026-09-11): the card used to show only the
 * GENERATION's progress, which (a) looked identical to a zombie row left by an
 * earlier run and (b) said nothing about the money. The buyer paid 14 900 Ft and
 * got back the exact screen they started from, pay button included.
 */
export interface MultilangPaidState {
  /**
   * running = reporting in · stalled = silent, the watcher will restart it ·
   * failed = errored but attempts remain · gave_up = the series ran out and a HUMAN
   * now owns it (ADR-0118). ⛔ The last one is a separate phase because the screen
   * must not keep promising an automatic restart once we have actually stopped.
   */
  readonly phase: "running" | "stalled" | "failed" | "gave_up";
  /** Automatic attempts already spent — the card says which one we are on. */
  readonly attempts: number;
  /** Language CODES that were bought (the picker freezes on exactly these). */
  readonly langs: readonly string[];
  readonly langNames: readonly string[];
  readonly amount: number | null;
  /** The reference the buyer can quote to support (gateway ref). */
  readonly ref: string | null;
  readonly paidAt: string;
  /** ADR-0128: WHICH package was bought — the receipt names it, and the language
   *  count cannot stand in for it (a Bővített purchase may hold 4 languages).
   *  Az ID utazik, nem a név: a feliratot a multilangTierName() adja a tenant nyelvén. */
  readonly tierId: string;
}

/** ADR-0063 „Többnyelvű honlap" — the multilang card's view data (multilangCard.ts assembles). */
/** ADR-0128: one sellable tier of the multilang package, priced and ready to render. */
export interface MultilangTierView {
  readonly id: string;
  readonly name: string;
  /** Resolved cap — the "teljes" tier reports the full target count, never null. */
  readonly cap: number;
  /** True for the whole-set tier: there is nothing to pick, so the picker steps aside. */
  readonly isAll: boolean;
  /** List price and the amount actually charged (coupon applied). */
  readonly price: number;
  readonly effPrice: number;
  /** effPrice / cap — this is what makes the tiers comparable. */
  readonly unitPrice: number;
}

export interface MultilangAdminData {
  /** One-time fee of the SELECTED tier (minor unit of `currency`) — the same for first generation,
   *  regeneration and swap (ADR-0063 §3 stands; only the tier decides the amount). */
  readonly price: number;
  /** ADR-0450: ISO 4217 of every amount here (the tenant's region); absent = HUF (fixtures). */
  readonly currency?: string;
  /** Capacity of the selected tier (ADR-0128 replaced the fixed 3). */
  readonly count: number;
  /** All three tiers, priced (ADR-0128). */
  readonly tiers: readonly MultilangTierView[];
  /** Which tier the card opens on. */
  readonly selectedTier: string;
  /** How many target languages exist at all (site's own language excluded). */
  readonly totalTargets: number;
  /** Pickable targets grouped by region — 28 undifferentiated checkboxes is not a choice. */
  readonly regions: readonly {
    /** Stabil kulcs — a FELIRATOT a langRegionName() adja a tenant nyelvén. */
    readonly key: string;
    readonly langs: readonly { code: string; name: string }[];
  }[];
  readonly primaryLangName: string;
  /** The site's own language CODE — its name is shown in the reader's language
   *  (HR dev-próba 2026-11-25: „horvát” on a Croatian admin). Absent = primaryLangName. */
  readonly primaryLang?: string;
  /** Pickable target languages, flat (supported set minus the site's own language). */
  readonly options: readonly { code: string; name: string }[];
  /** The paid state; null = never purchased. */
  readonly state: {
    readonly languages: readonly string[];
    readonly langNames: readonly string[];
    readonly status: "active" | "stale";
    readonly generatedAt: string;
  } | null;
  /**
   * The purchase is PAID but not delivered yet. Non-null ⇒ the card states the
   * receipt and the pay button is dead: the same item must not be buyable twice.
   */
  readonly paid: MultilangPaidState | null;
  /** The latest generation failed with this error (operator-fixable). */
  readonly failedError: string | null;
  /** Live links of the served language versions (only when the site is live). */
  readonly langUrls: readonly { lang: string; url: string }[];
  /**
   * ADR-0088 §6 welcome coupon that WILL redeem on this purchase. It used to
   * apply silently at charge time while the card kept the list price — the card
   * must show the real amount (owner decision, 2026-09-05, Elek FK-005b).
   */
  readonly couponPercent?: number | null;
  readonly couponPrice?: number | null;
  /** Language codes to pre-check (restored after a failed pay redirect). */
  readonly preselect?: readonly string[];
  /** ADR-0119 ⑥: the site is suspended for non-payment — the shop is closed, so
   *  this card may not sell either (the write is gated in createMultilangOrder). */
  readonly frozen?: boolean;
}

/**
 * ADR-0063: one-time paid module — NOT a toggle in the module list (toggling is
 * free there); its own card owns the whole lifecycle: pick 3 languages → pay →
 * generated; content change → stale banner → pay again; swap = new set + pay.
 */
export function multilangSection(ml: MultilangAdminData, lang = "hu"): string {
  const huf = moneyIn(ml.currency, lang);
  // A PAID, undelivered purchase owns the picker: it shows WHAT WAS BOUGHT and
  // is frozen — re-picking languages here could only lead to a second charge for
  // something already paid for.
  const paidLangs = ml.paid ? new Set(ml.paid.langs) : null;
  const checked = paidLangs ?? new Set(ml.preselect?.length ? ml.preselect : (ml.state?.languages ?? []));
  // ADR-0128 kontraktus §7: régiókra tagolva, zászló + magyar név + endonim.
  // A LANG_NAME „magyar (endonim)" alakjából a zárójeles rész az endonim — ugyanaz a
  // bontás, amit a vendég-oldali nyelvváltó is használ (multilangCore), hogy a két
  // felület ne kezdjen el külön értelmezni egyetlen adatot.
  const endonymOf = (name: string): string => /\(([^)]+)\)\s*$/.exec(name)?.[1]?.trim() ?? "";
  const exonymOf = (name: string): string => name.replace(/\s*\([^)]*\)\s*$/, "").trim();
  // ⛔ A nyelv NEVE is VEVŐ-OLDALI FELIRAT (§B.18): egy lengyel tulaj a saját nyelvén
  // várja („niemiecki"), nem magyarul („német"). A `langName()` a nyers magyar
  // adat-térkép — ide a `langNameLocalized()` való. A pszeudo-nyelv kapu ezt élőben
  // fogta meg: a régi fixture-ben EGYETLEN nyelv volt, `name:"de"`, ami a nyelvkód-
  // szabályra illeszkedett, ezért a nevek soha nem lettek megmérve.
  const nameOf = (code: string): string => langNameLocalized(code, lang);
  const tile = (o: { code: string; name: string }): string =>
    `<label class="adm-mlang" data-lang="${esc(o.code)}">` +
    `<input type="checkbox" name="lang" value="${esc(o.code)}"` +
    `${checked.has(o.code) ? " checked" : ""}${ml.paid ? " disabled" : ""}>` +
    flagSvg(o.code, 22) +
    `<span class="adm-mlang__n"><b>${esc(exonymOf(nameOf(o.code)))}</b>` +
    `<span>${esc(endonymOf(nameOf(o.code)))}</span></span></label>`;
  const picker = ml.regions
    .map(
      (r) =>
        `<div class="adm-mlrg"><h3>${esc(langRegionName(r.key, lang))}</h3></div>` +
        `<div class="adm-mlang-grid">${r.langs.map(tile).join("")}</div>`,
    )
    .join("");
  // A warning must not wear the success-green "saved" coat — warn tone, token-only.
  const warnBox =
    `style="background:color-mix(in srgb, var(--citui-warn) 12%, transparent);` +
    `color:var(--citui-warn)"`;
  // Vevő-oldali hangnem: egységesen MAGÁZÓ (Elek FK-002 H2 — a kártya tegezett,
  // miközben a lap többi része magáz).
  // ⛔ THE RECEIPT COMES FIRST (Elek FK-005b, 2026-09-11). The buyer must read the
  // payment off the card — amount, time, reference, what it bought — because the
  // generation's progress alone was indistinguishable from a leftover row and said
  // nothing about the 14 900 Ft that just left their account.
  // ⚠️ .adm-saved is an inline-FLEX row: loose text nodes separated by <br> broke
  // into four ragged columns and wrapped "14 900 Ft" three lines high (measured on
  // the first pass). The receipt therefore lives in ONE block child next to the icon.
  const paidBlock = ml.paid
    ? // .adm-saved is a PILL (radius 999px) sized for one short line; a four-line
      // receipt turned it into an ellipse on 390px. Block radius + block padding.
      `<div class="adm-saved" data-mlang-paid="${esc(ml.paid.phase)}" ` +
      `style="display:flex;align-items:flex-start;border-radius:var(--citui-radius-sm);padding:12px 16px">` +
      `${ic("check", 18)}<div style="text-align:left">` +
      `<div><strong>${T(lang, "Kifizetve")}</strong>${
        ml.paid.amount ? ` — <strong>${esc(huf(ml.paid.amount))}</strong>` : ""
      } · ${esc(ml.paid.paidAt)}</div>` +
      `<div style="margin-top:2px">${T(lang, "Megvásárolt csomag: {tier}", { tier: esc(multilangTierName(ml.paid.tierId, lang)) })}</div>` +
      `<div style="margin-top:2px">${T(lang, "Megvásárolt nyelvek: {langs}", { langs: esc(ml.paid.langs.map((l) => langNameLocalized(l, lang)).join(", ")) })}</div>` +
      (ml.paid.ref
        ? `<div class="citui-hint" style="margin:2px 0 0">${T(lang, "Hivatkozási azonosító: {ref}", { ref: `<code>${esc(ml.paid.ref)}</code>` })}</div>`
        : "") +
      // ⛔ MINDEN MONDAT IGAZ LEGYEN (ADR-0118): amíg van hátra próbálkozás, a
      // rendszer TÉNYLEG újraindítja magától (figyelő + életjel). Amikor a sorozat
      // elfogy, EMBER kapja meg — és a felület abbahagyja az automatika ígéretét.
      // Korábban a „csapatunk újraindítja" üres mondat volt: semmi nem indította újra.
      `<div style="margin-top:6px">${
        ml.paid.phase === "gave_up"
          ? T(lang, "A generálás többszöri próbálkozás után sem sikerült. Munkatársunk már tud róla, és felveszi Önnel a kapcsolatot — újra fizetnie NEM kell.")
          : ml.paid.phase === "running"
            ? ml.paid.attempts > 0
              // ADR-0119 ①: „maguktól megjelennek" fagyás alatt hamis — a fordítás
              // tényleg elkészül, de MEGJELENNI csak a rendezés után fog.
              ? ml.frozen
                ? T(lang, "A fordítás újraindult ({n}. próbálkozás), és készül — a kész nyelvi változatok a felfüggesztés rendezése után jelennek meg a vendégeknek.", { n: ml.paid.attempts })
                : T(lang, "A fordítás újraindult ({n}. próbálkozás), és készül — amint kész, a nyelvi változatok maguktól megjelennek.", { n: ml.paid.attempts })
              : ml.frozen
                ? T(lang, "A fordítás készül — pár percen belül elkészül. A kész nyelvi változatok a felfüggesztés rendezése után jelennek meg a vendégeknek.")
                : T(lang, "A fordítás készül — pár percen belül elkészül, és az oldal nyelvi változatai maguktól megjelennek.")
            : ml.paid.phase === "stalled"
              ? T(lang, "A generálás a vártnál tovább tart — a rendszer néhány percen belül automatikusan újraindítja. Újra fizetnie NEM kell.")
              : T(lang, "A generálás hibára futott — a rendszer automatikusan újrapróbálja. A díjat nem veszítette el, újra fizetnie NEM kell.")
      }</div></div></div>`
    : "";
  const statusBlock =
    paidBlock ||
    (ml.failedError
      ? `<div class="adm-saved" role="alert" ${warnBox}>${ic("alert", 18)} ${T(lang, "A legutóbbi generálás nem sikerült — a díjat nem veszítette el, csapatunk újraindítja. Ha sürgős, írjon nekünk.")}</div>`
      : ml.state
        ? ml.state.status === "stale"
          ? `<div class="adm-saved" role="alert" ${warnBox}>${ic("alert", 18)} <strong>${T(lang, "A fordítások elavultak.")}</strong> ${T(lang, "Módosította az oldala szövegeit, ezért a nyelvi változatok ({langs}) még a korábbi tartalmat mutatják. Az újrageneráláshoz újra ki kell fizetni a generálás díját.", { langs: esc(ml.state.langNames.join(", ")) })}</div>`
          // ADR-0119 ①: „naprakészek" a TARTALOMRÓL igaz marad fagyás alatt is, de a
          // mondat önmagában élő oldalt sugall — ezért a fagyasztott változat kimondja,
          // hogy a vendég most egyiket sem éri el.
          : ml.frozen
            ? `<div class="adm-saved">${ic("check", 18)} ${T(lang, "A fordítások elkészültek és naprakészek: {langs} (generálva: {date}) — a vendégek a felfüggesztés rendezéséig egyiket sem érik el.", { langs: esc(ml.state.langNames.join(", ")), date: esc(ml.state.generatedAt) })}</div>`
            : `<div class="adm-saved">${ic("check", 18)} ${T(lang, "A nyelvi változatok naprakészek: {langs} (generálva: {date}).", { langs: esc(ml.state.langNames.join(", ")), date: esc(ml.state.generatedAt) })}</div>`
        : "");
  const links = ml.langUrls.length
    ? `<p class="citui-hint">${T(lang, "Nyelvi változatok:")} ` +
      ml.langUrls
        .map((u) => `<a href="${esc(u.url)}" target="_blank" rel="noopener">${esc(u.lang.toUpperCase())}</a>`)
        .join(" · ") +
      `</p>`
    : "";
  // The price the buyer will ACTUALLY pay — coupon shown, never silent.
  const effPrice = ml.couponPrice ?? ml.price;
  const priceCell = ml.couponPrice
    ? `<s class="citui-hint" style="margin:0">${esc(huf(ml.price))}</s> <b>${esc(huf(effPrice))}</b> ` +
      `<span class="citui-hint" style="margin:0">${T(lang, "/ generálás · bemutatkozó kedvezmény −{p}%", { p: ml.couponPercent ?? 0 })}</span>`
    : `<b>${esc(huf(effPrice))}</b> <span class="citui-hint" style="margin:0">${T(lang, "/ generálás")}</span>`;
  const btnLabel = ml.state
    ? T(lang, "Újragenerálás fizetéssel ({price})", { price: esc(huf(effPrice)) })
    : T(lang, "Fizetés és generálás ({price})", { price: esc(huf(effPrice)) });
  // ⛔ A PAID item is not buyable again from this card (the write is gated too —
  // multilangPurchaseBlockedReason). The button stays VISIBLE but dead, so the
  // buyer sees that their click landed and nothing new will be charged.
  const payBtn = ml.paid
    ? `<button class="citui-btn citui-btn--ghost" type="submit" disabled aria-disabled="true">` +
      `${T(lang, "Kifizetve — nem kell újra fizetnie")}</button>`
    : // ADR-0119 ⑥: a suspended site may not be sold a new module. Dead button
      // with the REASON on it, not a hidden one — the owner has to be able to see
      // that the purchase exists and what stands between them and it.
      ml.frozen
      ? `<button class="citui-btn citui-btn--ghost" type="submit" disabled aria-disabled="true">` +
        `${T(lang, "Előbb a rendezetlen díjat kell rendezni")}</button>`
      : `<button class="citui-btn citui-btn--primary" type="submit">${btnLabel}</button>`;
  // The money line must state what was ALREADY charged, not re-advertise a price
  // (feedback_screen_must_not_shrink_or_decide: the biggest number is what they pay).
  const totalCell = ml.paid
    ? `<span class="citui-hint" style="margin:0">${T(lang, "Kifizetett egyszeri díj")}</span><br>` +
      `<b>${esc(huf(ml.paid.amount ?? effPrice))}</b>`
    : `<span class="citui-hint" style="margin:0">${T(lang, "Egyszeri díj")}</span><br>${priceCell}`;
  const pickerHead = ml.paid
    ? `<p style="margin:8px 0 4px"><strong>${T(lang, "A megvásárolt nyelvek")}</strong> ` +
      `<span class="citui-hint">${T(lang, "(a választás a fizetéssel véglegessé vált):")}</span></p>`
    : `<p style="margin:8px 0 4px"><strong>${T(lang, "Válasszon legfeljebb {count} nyelvet", { count: ml.count })}</strong> ` +
      `<span class="citui-hint">${T(lang, "(az oldal saját nyelve — {name} — nem számít bele):", { name: esc(ml.primaryLang ? langNameLocalized(ml.primaryLang, lang) : ml.primaryLangName) })}</span></p>`;

  // ── ADR-0128 kontraktus §2: a három sáv kártyaként, egységárral ──────────────
  // Az egységár teszi összehasonlíthatóvá őket; a `cap` és a `totalTargets` a
  // nyelv-listából SZÁRMAZIK, nincs külön beírt szám.
  const tierCards = ml.paid
    ? ""
    : `<div class="adm-mltier">` +
      ml.tiers
        .map((t) => {
          const on = t.id === ml.selectedTier;
          const size = t.isAll
            ? T(lang, "mind a {n} nyelv", { n: ml.totalTargets })
            : T(lang, "legfeljebb {n} nyelv", { n: t.cap });
          const money = t.effPrice !== t.price
            ? `<s class="citui-hint" style="margin:0;font-size:.8rem">${esc(huf(t.price))}</s> ${esc(huf(t.effPrice))}`
            : esc(huf(t.effPrice));
          return (
            `<label class="adm-mltc${on ? " is-on" : ""}">` +
            `<input type="radio" name="tier" value="${esc(t.id)}"${on ? " checked" : ""} hidden>` +
            `<span class="adm-mltc__n">${esc(multilangTierName(t.id, lang))}</span>` +
            `<span class="adm-mltc__p">${money}</span>` +
            `<span class="adm-mltc__c">${size}</span>` +
            `<span class="adm-mltc__u">${T(lang, "{p} / nyelv", { p: esc(huf(t.unitPrice)) })}</span>` +
            `</label>`
          );
        })
        .join("") +
      `</div>`;

  // A sapka-sor: mit tud még, vagy miért nem tud többet (kontraktus §3–§4).
  // ⛔ A KEZDŐ SZÖVEGET A SZERVER ADJA, nem a JS. Az első változatom üres <p>-t küldött,
  // és csak a progresszív script töltötte fel — vagyis JS nélkül a tulaj SEMMILYEN
  // kapacitás-információt nem kapott volna (üres sáv). A kontraktus-sodródás őr fogta
  // meg: a KÖTŐ feliratot a SZÁLLÍTOTT felületen kereste, és nem találta.
  const selTier = ml.tiers.find((t) => t.id === ml.selectedTier) ?? ml.tiers[0];
  const capLeft = (selTier?.cap ?? ml.count) - checked.size;
  const capText = !selTier
    ? ""
    : selTier.isAll
      ? T(lang, "A teljes csomagban nincs mit választani — mind a {n} nyelv elkészül.", {
          n: ml.totalTargets,
        })
      : capLeft > 0
        ? T(lang, "Még {n} nyelvet választhat UGYANEZÉRT az árért.", { n: capLeft })
        : T(lang, "Betelt a csomag — nagyobb csomagra váltva választhat többet.");
  const capLine = ml.paid ? "" : `<p class="adm-mlcap" data-ml-cap>${capText}</p>`;

  // A Teljes sávban nincs mit választani — a picker helyére a tartalom lép (§4).
  const allBox = ml.paid
    ? ""
    : `<div class="adm-mlall" data-ml-all hidden>` +
      `<div class="adm-mlrg"><h3>${T(lang, "A csomag tartalma")}</h3></div>` +
      `<div class="adm-mlchips">` +
      ml.options
        .map((o) => `<span>${flagSvg(o.code, 18)}${esc(exonymOf(nameOf(o.code)))}</span>`)
        .join("") +
      `</div></div>`;
  // "Save your texts before you pay" is advice for a purchase that is still ahead.
  const beforePayNote = ml.paid
    ? ""
    : `<p class="citui-hint" style="color:var(--citui-warn)"><strong>${T(lang, "Fontos:")}</strong> ${T(lang, "a fordítás a most elmentett tartalomból készül. Mielőtt fizet, nézze át és mentse el a szövegeit (Szövegek, Modulok) — azt fordítjuk le, ami el van mentve.")}</p>`;
  return (
    // ⛔ A FORM A KÁRTYA KÖRÉ KERÜLT, nem AZ a kártya (ADR-0128 kontraktus §6).
    // Mérve: a `.adm-card` `overflow:hidden` (a teljes szélességű navy fejléc negatív
    // margóihoz kell, tehát nem vehető el) — és AZ lesz a `position:sticky` elem
    // scroll-konténere, vagyis a kártyán BELÜL a mobil ár-sáv néma no-op. A sáv
    // ezért a kártya TESTVÉRE, de a formon belül marad, hogy beküldje a választást.
    `<form method="POST" action="/admin/multilang" id="tobbnyelvu">` +
    `<div class="adm-card">` +
    `<div class="adm-card__head"><span class="adm-ico">${ic("modules")}</span><h2>${T(lang, "Többnyelvű honlap")}</h2>${helpLink("admin.multilang", lang)}</div>` +
    // ⛔ ADR-0119 ① (mérve, Elek FK-006a HIBA-1): EZ volt a bejelentett mondat —
    // „elérhető lesz" egy felfüggesztett honlapról, két hüvelykkel a „NEM elérhető"
    // alatt. Fagyás alatt a kártya a fordításról beszél (az elkészül), nem az
    // elérhetőségről (az a rendezésen múlik).
    `<p class="adm-lead">${
      ml.frozen
        ? T(lang, "A beírt szövegeit és a teljes felületet lefordítjuk a választott nyelvekre, egyszeri díjért. Választható: {total} nyelv. A honlapja a felfüggesztés alatt a vendégek számára egyik nyelven sem érhető el — a nyelvi változatok a rendezés után válnak láthatóvá. Ha később módosítja a szövegeit, a fordítások nem frissülnek maguktól: az újragenerálás újra ennyibe kerül. A nyelveket ilyenkor cserélheti is.", { total: ml.totalTargets })
        : T(lang, "Az oldala a választott nyelveken is elérhető lesz — a beírt szövegei és a teljes felület lefordítva, egyszeri díjért. Választható: {total} nyelv. Ha később módosítja a szövegeit, a fordítások nem frissülnek maguktól: az újragenerálás újra ennyibe kerül. A nyelveket ilyenkor cserélheti is.", { total: ml.totalTargets })
    }</p>` +
    statusBlock +
    links +
    beforePayNote +
    tierCards +
    pickerHead +
    capLine +
    `<div data-ml-picker>${picker}</div>` +
    allBox +
    `<div class="adm-total"><span>` +
    totalCell +
    `</span>` +
    payBtn +
    `</div>` +
    `</div>` + // .adm-card vége — innentől a kártyán KÍVÜL vagyunk
    // A mobil ár-sáv: ugyanaz a két adat (végösszeg + gomb), csak keskenyen, tapadva.
    // ⚠️ Egy render tölti mindkét példányt (setAll), tehát nem két igazság.
    `<div class="adm-mlbar"><span>` +
    totalCell +
    `</span>` +
    payBtn +
    `</div>` +
    `</form>` +
    // Progressive enhancement (ADR-0128 kontraktus §3–§5). The server validates the
    // tier/cap anyway (createMultilangOrder) — this only makes the rule VISIBLE:
    // the over-cap tiles grey out, the cap line says what is still available, the
    // Teljes tier swaps the picker for its contents, and a downgrade drops the
    // excess ticks out loud rather than silently truncating at submit.
    // ⛔ Skipped on a PAID card: its sync() would re-enable the frozen ticks.
    (ml.paid
      ? ""
      : `<script>(function(){var f=document.getElementById("tobbnyelvu");if(!f)return;` +
        `var TIERS=${jsonForScript(
          ml.tiers.map((t) => ({ id: t.id, cap: t.cap, all: t.isAll, name: t.name, price: t.effPrice })),
        )};` +
        `var TOTAL=${ml.totalTargets};` +
        `var cbs=[].slice.call(f.querySelectorAll('input[name="lang"]'));` +
        `var radios=[].slice.call(f.querySelectorAll('input[name="tier"]'));` +
        `var capEl=f.querySelector('[data-ml-cap]'),pick=f.querySelector('[data-ml-picker]');` +
        // ⚠️ querySelectorALL: a gomb két példányban él (kártyán belül asztalra,
        // kártyán kívül a tapadó mobil sávban) — ha csak az elsőt írnánk át, a két
        // felirat elcsúszna, és a képernyő két árat mondana egyszerre.
        `var allBox=f.querySelector('[data-ml-all]');` +
        `var btns=[].slice.call(f.querySelectorAll('[type=submit]'));` +
        `${MONEY_JS}` +
        `var CUR=${jsonForScript(viewCurrency(ml.currency))};` +
        `function huf(n){return CitMoney.formatMinor(n,CUR,${jsonForScript(lang)})}` +
        `function cur(){var v=(radios.filter(function(r){return r.checked})[0]||{}).value;` +
        `for(var i=0;i<TIERS.length;i++){if(TIERS[i].id===v)return TIERS[i]}return TIERS[0]}` +
        `function sync(){var t=cur();` +
        `if(pick)pick.hidden=!!t.all;if(allBox)allBox.hidden=!t.all;` +
        `var n=cbs.filter(function(c){return c.checked}).length;` +
        `cbs.forEach(function(c){var over=!c.checked&&n>=t.cap;c.disabled=over;` +
        `var l=c.closest('.adm-mlang');if(l){l.classList.toggle('is-off',over);` +
        `l.classList.toggle('is-on',c.checked)}});` +
        `var left=t.cap-n;` +
        `if(capEl)capEl.textContent=t.all` +
        `?${jsonForScript(T(lang, "A teljes csomagban nincs mit választani — mind a {n} nyelv elkészül.")).replace(/\{n\}/, '"+TOTAL+"')}` +
        `:(left>0?${jsonForScript(T(lang, "Még {n} nyelvet választhat UGYANEZÉRT az árért.")).replace(/\{n\}/, '"+left+"')}` +
        `:${jsonForScript(T(lang, "Betelt a csomag — nagyobb csomagra váltva választhat többet."))});` +
        `btns.forEach(function(b){if(!b.disabled)b.textContent=${jsonForScript(
          ml.state
            ? T(lang, "Újragenerálás fizetéssel ({price})")
            : T(lang, "Fizetés és generálás ({price})"),
        ).replace(/\{price\}/, '"+huf(t.price)+"')}});}` +
        // Sávot LEFELÉ váltva a fölös jelölés lekerül — kimondva (a darabszám és az
        // ár azonnal követi), nem a beküldéskor csendben.
        `radios.forEach(function(r){r.addEventListener('change',function(){` +
        `var t=cur();if(!t.all){var on=cbs.filter(function(c){return c.checked});` +
        `on.slice(t.cap).forEach(function(c){c.checked=false})}` +
        `f.querySelectorAll('.adm-mltc').forEach(function(l){` +
        `l.classList.toggle('is-on',l.contains(r)&&r.checked)});sync();})});` +
        `cbs.forEach(function(c){c.addEventListener("change",sync)});sync();})();</script>`) +
    // ADR-0128 kontraktus §2–§7. Csak --citui-* tokenek (ADR-0021 ①).
    `<style>` +
    `.adm-mltier{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:10px 0 6px}` +
    `.adm-mltc{display:block;cursor:pointer;background:var(--citui-panel);padding:14px 15px;` +
    `border:1.5px solid var(--citui-line);border-radius:var(--citui-radius);` +
    `transition:var(--citui-transition)}` +
    `.adm-mltc:hover{border-color:var(--citui-cyan-400)}` +
    `.adm-mltc.is-on{border-color:var(--citui-cyan-500);box-shadow:var(--citui-shadow-sm);` +
    `background:color-mix(in srgb, var(--citui-cyan-500) 6%, var(--citui-white))}` +
    `.adm-mltc__n{display:block;font-family:var(--citui-font-display);font-size:.82rem;` +
    `text-transform:uppercase;letter-spacing:.07em;color:var(--citui-muted)}` +
    `.adm-mltc__p{display:block;font-family:var(--citui-font-display);font-size:1.45rem;` +
    `margin:5px 0 1px;line-height:1.1}` +
    `.adm-mltc__c{display:block;font-size:.85rem;color:var(--citui-muted);line-height:1.4}` +
    `.adm-mltc__u{display:block;font-size:.78rem;color:var(--citui-cyan-500);margin-top:6px;font-weight:600}` +
    `.adm-mlcap{font-size:.83rem;color:var(--citui-cyan-500);margin:9px 0 0;font-weight:600}` +
    `.adm-mlrg{margin:16px 0 7px}` +
    `.adm-mlrg h3{margin:0;font-size:.88rem;font-family:var(--citui-font-display);` +
    `text-transform:uppercase;letter-spacing:.06em;color:var(--citui-muted)}` +
    `.adm-mlchips{display:flex;gap:6px;flex-wrap:wrap;margin:10px 0 0}` +
    `.adm-mlchips span{display:flex;align-items:center;gap:6px;background:var(--citui-panel);` +
    `border:1px solid var(--citui-line);border-radius:var(--citui-radius-pill);` +
    `padding:4px 10px 4px 7px;font-size:.8rem}` +
    `.adm-mlang-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(168px,1fr));gap:7px}` +
    `.adm-mlang{display:flex;align-items:center;gap:9px;padding:9px 11px;min-height:44px;` +
    `border:1.5px solid var(--citui-line);border-radius:var(--citui-radius-sm);cursor:pointer;` +
    `background:var(--citui-panel);transition:var(--citui-transition)}` +
    `.adm-mlang:hover{border-color:var(--citui-cyan-400)}` +
    `.adm-mlang.is-on{border-color:var(--citui-cyan-500);` +
    `background:color-mix(in srgb, var(--citui-cyan-500) 8%, var(--citui-white))}` +
    // A sapkán túli csempe LÁTHATÓAN kikapcsol (§3) — nem némán hatástalan.
    `.adm-mlang.is-off{opacity:.42;cursor:not-allowed}` +
    `.adm-mlang input{width:18px;height:18px;flex:none;margin:0;accent-color:var(--citui-cyan-500)}` +
    `.adm-mlang__n{font-size:.9rem;line-height:1.25;min-width:0}` +
    `.adm-mlang__n b{display:block;font-weight:600}` +
    `.adm-mlang__n>span{display:block;font-size:.76rem;color:var(--citui-muted);` +
    `white-space:nowrap;overflow:hidden;text-overflow:ellipsis}` +
    // A mobil ár-sáv csak keskenyen él; asztalon a kártyán belüli .adm-total viszi.
    `.adm-mlbar{display:none}` +
    `@media (max-width:560px){.adm-card .adm-total{display:none}` +
    `.adm-mlbar{display:flex;align-items:center;gap:12px;flex-wrap:wrap;` +
    // Above the bottom bar AND the consent bar while it is out (--citui-consent-bottom =
    // the bottom bar's height on the phone layout, --citui-consent-h = the bar's measured
    // height, 0 once decided) — at bottom:0 the fixed layers covered the pay button.
    `position:sticky;bottom:calc(var(--citui-consent-bottom,0px) + var(--citui-consent-h,0px));` +
    `z-index:7;margin:-20px 0 20px;padding:11px 15px 13px;` +
    `background:var(--citui-surface-2);border:1px solid var(--citui-line);` +
    `border-radius:var(--citui-radius) var(--citui-radius) 0 0;box-shadow:var(--citui-shadow-md)}` +
    `.adm-mlbar>span{flex:1 1 100%}` +
    `.adm-mlbar .citui-btn{width:100%;font-size:.92rem;padding-left:10px;padding-right:10px}}` +
    `@media (max-width:560px){.adm-mltier{grid-template-columns:1fr}` +
    `.adm-mlang-grid{grid-template-columns:1fr 1fr;gap:6px}` +
    `.adm-mlang{padding:8px 9px;gap:7px}.adm-mlang__n{font-size:.84rem}` +
    `.adm-mlang__n>span{display:none}}` +
    `</style>`
  );
}

// ── ADR-0078 „Webcím" fül — a JÓVÁHAGYOTT B VÁLTOZAT (3 lépés) megvalósítása.
// A kontraktus: assets/design-refs/console/domain/ (HTML + README). Ha ez a szekció
// eltér a befagyasztott képtől, a KÉP a mérce, nem ez a kód.

/** Pénz-formátum a tenant pénznemében (a multilang-kártya mintája). */
function money(n: number, currency: string): string {
  // ADR-0450: domain fees are our money — minor units (ADR-0443); HUF unchanged.
  return formatMinor(n, currency);
}
/** The bare number of a minor-unit amount (the low end of a range whose unit follows). */
function moneyNum(n: number, currency: string): string {
  return formatMoney(minorToMajor(n, currency), null);
}

/** Elérhetőség-jelölő (ADR-0251, jóváhagyott A1 terv). A négy állapot a regisztrátor
 *  HITELES válaszát tükrözi (domains/availability.ts): „Szabad" csak az lehet, amit a
 *  regisztrátor megvehetőnek mond; ami nem ellenőrizhető, az nem kérhető (§B.17). */
function availChip(a: WebcimAvailability, lang: string, fresh = false): string {
  if (a === "taken")
    return `<span class="adm-dchip adm-dchip--taken">${T(lang, "Foglalt")}</span>`;
  if (a === "unavailable")
    return `<span class="adm-dchip adm-dchip--taken">${T(lang, "Nálunk nem igényelhető")}</span>`;
  if (a === "unknown")
    return `<span class="adm-dchip adm-dchip--unknown">${T(lang, "Nem sikerült ellenőrizni")}</span>`;
  return (
    `<span class="adm-dchip adm-dchip--free">${ic("check", 14)} ` +
    `${fresh ? T(lang, "Szabad — most ellenőrizve") : T(lang, "Szabad")}</span>`
  );
}

/** One row of the money-aware status list (approved A1 contract, the 3. Kész screen). */
function dRow(state: "ok" | "no" | "now" | "todo", title: string, sub: string): string {
  const cls = state === "ok" ? " is-done" : state === "no" ? " is-fail" : state === "now" ? " is-now" : "";
  const dot = state === "ok" ? ic("check", 14) : state === "no" ? ic("close", 14) : "";
  return (
    `<div class="adm-dprog__row${cls}"><span class="adm-dprog__dot">${dot}</span>` +
    `<span><strong>${esc(title)}</strong><span>${esc(sub)}</span></span></div>`
  );
}

/** A status row with the time its step completed (owner „B” 2026-10-21) — no time, no column. */
function dRowAt(state: "ok" | "now" | "todo", title: string, sub: string, at: Date | null, lang: string): string {
  const row = dRow(state, title, sub);
  return at && state === "ok" ? row.replace(/<\/div>$/, `<span class="adm-dtime">${esc(fmtShortDateTime(at, lang))}</span></div>`) : row;
}

/** „okt. 21. 15:54” — the step times of the domain status list, on the accommodation's clock. */
function fmtShortDateTime(d: Date, lang: string): string {
  return new Intl.DateTimeFormat(dateLocale(lang), {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: viewZone(),
  }).format(d);
}

/**
 * The in-flight status screen (owner „B” 2026-10-21, contract
 * assets/design-refs/console/domain/allapot-4-webcim-b.html): ONE sentence that says when
 * the site will run on the new name, three phases, and the step list with the time each step
 * completed. Measured case: overseer.hu (2026-10-21) showed „általában néhány perc” for a .hu
 * name that waits up to a day for the registry, with no time and no deadline anywhere.
 * .hu: the expected finish is the purchase + 24 h (the registry's usual approval window),
 * rounded up to the full hour; past that, or once the 24 h operator alert went out
 * (stuck_stage ≥ 1), or in setup_retry, the screen says it takes longer and staff is on it.
 */
function domainStatusB(d: DomainAdminData, lang: string, now: Date = new Date()): string {
  const dom = d.activeDomain ?? "";
  const hu = /\.hu$/i.test(dom);
  const p = d.progress;
  const st = d.status;
  const base = p ? p.boughtAt ?? p.createdAt : null;
  const registryDone = st === "tls_pending";
  const bought = st !== "pending" && st !== "registering";
  const late =
    st === "setup_retry" ||
    (p?.stuckStage ?? 0) >= 1 ||
    (hu && !registryDone && base !== null && now.getTime() - base.getTime() >= 24 * 3_600_000);

  // The rows: done up to `done`, the next one is "now".
  const rows: [string, string, Date | null][] = [
    d.money === "free"
      ? [T(lang, "A csomag része"), T(lang, "A névért külön díjat nem fizet"), p?.createdAt ?? null]
      : [T(lang, "Kifizetve"), T(lang, "A díjat lehívtuk, a számlát e-mailben küldtük"), p?.paidAt ?? null],
    [T(lang, "Megvásároltuk a nevet"), T(lang, "A regisztrátornál, az Ön honlapjához"), p?.boughtAt ?? null],
    ...(hu
      ? [[T(lang, "Bejegyzés a .hu nyilvántartásba"), T(lang, "A .hu neveket a Nyilvántartó hagyja jóvá — 2 percenként ellenőrizzük"), p?.nsActiveAt ?? null] as [string, string, Date | null]]
      : []),
    [T(lang, "A cím a honlapjára mutat"), hu ? T(lang, "Beállítottuk, a bejegyzés után azonnal érvényes") : T(lang, "A név a honlapjára mutat"), p?.nsActiveAt ?? null],
    [T(lang, "Biztonsági tanúsítvány"), T(lang, "Hogy a böngésző lakatot mutasson"), null],
    [T(lang, "A honlap az új címen"), T(lang, "A régi cím ide irányít, a régi linkek is működnek"), null],
  ];
  const done = !bought ? 1 : registryDone ? rows.length - 2 : 2;
  const list = rows.map(([t, sub, at], i) => dRowAt(i < done ? "ok" : i === done ? "now" : "todo", t, sub, at, lang)).join("");

  const Art = huArticle(dom);
  const name = `<strong>${esc(dom)}</strong>`;
  let big: string;
  if (!bought) big = T(lang, "Már intézzük — Önnek nincs teendője.");
  else if (late)
    big = hu && !registryDone
      ? T(lang, "{Art} {domain} az Öné, de a .hu jóváhagyás a vártnál tovább tart — munkatársunk már intézi.", { Art, domain: name })
      : T(lang, "{Art} {domain} az Öné, de a beállítás a vártnál tovább tart — munkatársunk már intézi.", { Art, domain: name });
  else if (hu && !registryDone && base) {
    const eta = new Date(Math.ceil((base.getTime() + 24 * 3_600_000) / 3_600_000) * 3_600_000);
    const sameDay = isoDayIn(eta, viewZone()) === isoDayIn(now, viewZone());
    const day = sameDay ? T(lang, "ma") : new Intl.DateTimeFormat(dateLocale(lang), { weekday: "long", timeZone: viewZone() }).format(eta);
    const hour = new Intl.DateTimeFormat(dateLocale(lang), { hour: "2-digit", minute: "2-digit", timeZone: viewZone() }).format(eta);
    big = T(lang, "{Art} {domain} az Öné. Várhatóan {when}-ig az új címen él a honlapja.", { Art, domain: name, when: `${esc(day)} ${esc(hour)}` });
  } else if (hu && !registryDone)
    big = T(lang, "{Art} {domain} az Öné. A .hu bejegyzés általában 24 órán belül megtörténik, utána néhány perc, és az új címen él a honlapja.", { Art, domain: name });
  else if (hu && registryDone)
    big = T(lang, "{Art} {domain} bejegyezve. Néhány perc, és az új címen él a honlapja.", { Art, domain: name });
  else big = T(lang, "{Art} {domain} az Öné. Néhány perc, és az új címen él a honlapja.", { Art, domain: name });

  const ph = (cls: string, t: string, sub: string) => `<div class="${cls}"><b>${esc(t)}</b>${esc(sub)}</div>`;
  const phases =
    ph(bought ? "is-done" : "is-now", T(lang, "Fizetés"), T(lang, "és vétel")) +
    ph(registryDone ? "is-done" : bought ? (late ? "is-late" : "is-now") : "", T(lang, "Bejegyzés"), hu ? T(lang, ".hu nyilvántartás") : T(lang, "a cím beállítása")) +
    ph(registryDone ? (late ? "is-late" : "is-now") : "", T(lang, "Élesítés"), hu ? T(lang, "cím + tanúsítvány") : T(lang, "tanúsítvány"));

  return (
    `<div class="adm-dstat"><div>` +
    `<p class="adm-dbig">${big}</p>` +
    `<div class="adm-dphase">${phases}</div>` +
    `<p class="citui-hint">${T(lang, "Önnek nincs teendője. Amint kész, e-mailben szólunk.")}</p>` +
    `</div><div class="adm-dside"><details open><summary>${T(lang, "Részletek időponttal")}</summary>` +
    `<div class="adm-dprog">${list}</div></details></div></div>`
  );
}

/**
 * ADR-0108 „Forgalom" fül — jóváhagyott terv: assets/design-refs/tenant-admin/traffic/
 * („A: mondat először", tulaj 2026-09-07).
 *
 * A kontraktus lényege: ez NEM műszerfal. A képernyő egyetlen kérdésre válaszol —
 * „megérte-e?" —, ezért MONDATTAL kezd, és a bontás csak alatta jön. Minden mondat
 * elmarad, amit nem tudunk igazul kimondani (arány minta nélkül, hoszt-bontás saját
 * domain nélkül) — a hiányzó adat itt KIHAGYÁS, sosem „0".
 */
/**
 * ADR-0563: „Google: »Duna Vibe House Dömsöd« → 2. hely (múlt héten 3.)” — the weekly measured ORGANIC rank of
 * the own site (a sponsored ad is not a place). Not in the first 10 → said so; no measurement yet → no line.
 */
function googleRankRow(g: RankLine | null, lang: string): string {
  if (!g) return "";
  const place = (n: number | null): string => (n === null ? T(lang, "nincs az első 10 találatban") : T(lang, "{n}. hely", { n: String(n) }));
  const prev =
    g.prevRank === undefined ? "" : ` ${g.prevRank === null ? T(lang, "(múlt héten: nem volt az első 10-ben)") : T(lang, "(múlt héten {n}.)", { n: String(g.prevRank) })}`;
  return (
    `<div class="adm-trow"><span>${esc(T(lang, "Google: »{query}«", { query: g.query }))}</span>` +
    `<b>${esc(place(g.rank) + prev)}</b></div>`
  );
}

function trafficSection(r: TrafficReport, lang: string, rank: RankLine | null = null): string {
  const rankRow = googleRankRow(rank, lang);
  const head =
    `<div class="adm-card__head"><span class="adm-ico">${ic("report")}</span>` +
    `<h2>${T(lang, "Forgalom")}</h2>${helpLink("admin.traffic", lang)}</div>`;

  // Üres állapot: a bontás, a mondat és minden szám ELTŰNIK — nem 0-kkal töltjük ki a
  // felületet. Ezt látja minden új ügyfél az első hetekben, tehát ez a fő állapot.
  if (r.isEmpty) {
    return (
      `<div class="adm-card">${head}` +
      `<div class="adm-tempty"><b>${T(lang, "Még nincs mit mutatni")}</b>` +
      `<span>${T(lang, "Az oldala nemrég indult. Amint az első vendég megnyitja, itt megjelennek a számok — és havonta levélben is elküldjük.")}</span>` +
      `</div>` +
      (rankRow ? `<div class="adm-blk"><div class="adm-trows">${rankRow}</div></div>` : "") +
      `</div>`
    );
  }

  const per = (days: number, label: string): string =>
    `<a class="adm-per${r.days === days ? " on" : ""}" href="/admin?tab=forgalom&amp;nap=${days}">${esc(label)}</a>`;
  const row = (label: string, value: string): string =>
    `<div class="adm-trow"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;

  const rows =
    row(T(lang, "Megnyitások"), String(r.views)) +
    row(T(lang, "Megkeresés (foglalás, érdeklődés)"), String(r.contacts)) +
    (r.fromGooglePct !== null ? row(T(lang, "Google-ből érkezett"), `${r.fromGooglePct}%`) : "") +
    (r.mobilePct !== null ? row(T(lang, "Telefonon nézte"), `${r.mobilePct}%`) : "") +
    rankRow;

  // A megújításkor ez az egyetlen mondat, ami tényleg érvel — de csak mintával.
  const ratio =
    r.visitorsPerContact !== null
      ? `<b>${T(lang, "Minden {n}. látogatóból lesz megkeresés.", { n: String(r.visitorsPerContact) })}</b><br>`
      : "";
  // Saját domain nélkül ez a mondat KIMARAD — nem írunk ki 0-t olyasmiről, amije nincs.
  const hosts = r.hostSplit
    ? T(lang, "A saját címén ({domain}) {a}, a citoviso-címen {b} megnyitás.", {
        domain: `<b>${esc(r.hostSplit.domain)}</b>`,
        a: String(r.hostSplit.custom),
        b: String(r.hostSplit.slug),
      }) + " "
    : "";

  return (
    `<div class="adm-card">${head}` +
    `<p class="citui-hint">${T(lang, "Hányan találták meg az oldalát, és hányan kerestek meg rajta keresztül.")}</p>` +
    `<div class="adm-pers">${per(30, T(lang, "Elmúlt 30 nap"))}${per(7, T(lang, "Elmúlt 7 nap"))}</div>` +
    `<p class="adm-tbig">${T(lang, "{v} nézte meg az oldalát, és {c} kereste meg Önt.", {
      v: `<em>${T(lang, "{n} vendég", { n: String(r.visitors) })}</em>`,
      c: `<em>${r.contacts}</em>`,
    })}</p>` +
    `<div class="adm-blk"><div class="adm-trows">${rows}</div></div>` +
    `<p class="adm-thint">${ratio}${hosts}${T(lang, "A keresőrobotokat nem számoljuk bele.")}</p>` +
    `</div>`
  );
}

/** A beszerzés négy lépése, ahogy a tulaj látja (kontraktus: allapot-1-folyamatban). */
function domainProgress(done: number, lang: string): string {
  const steps: readonly [string, string][] = [
    [T(lang, "Megvásároljuk a nevet"), T(lang, "A regisztrátornál lefoglaljuk Önnek")],
    [T(lang, "Beállítjuk a címet"), T(lang, "A név a honlapjára mutat")],
    [T(lang, "Biztonsági tanúsítvány"), T(lang, "Hogy a böngésző lakatot mutasson")],
    [T(lang, "Átköltöztetés"), T(lang, "A honlapja az új néven érhető el")],
  ];
  return (
    `<div class="adm-dprog">` +
    steps
      .map(([t, s], i) => {
        const cls = i < done ? " is-done" : i === done ? " is-now" : "";
        return (
          `<div class="adm-dprog__row${cls}"><span class="adm-dprog__dot">${i < done ? ic("check", 14) : ""}</span>` +
          `<span><strong>${esc(t)}</strong><span>${esc(s)}</span></span></div>`
        );
      })
      .join("") +
    `</div>`
  );
}

/** Hány lépés kész az állapotgépből (a site.custom_domain_status-ból). */
function progressDone(status: string): number {
  switch (status) {
    case "pending":
    case "registering":
      return 0;
    case "registered":
    case "setup_retry": // ADR-0362: bought, the setup is being retried
      return 1;
    case "dns_pending":
      return 2;
    case "tls_pending":
      return 3;
    case "live":
      return 4;
    default:
      return 0;
  }
}

export interface DomainViewState {
  /** A 2. lépésre kiválasztott név (query-ből), ha ott tartunk. */
  readonly picked?: string | null;
  /** A „saját ötlet" mező ellenőrzésének eredménye, ha volt. */
  readonly check?: DomainCheckResult | null;
  /** Fizetési hiba a visszatéréskor. */
  readonly payError?: boolean;
  /** ADR-0251: the registrar's FRESH verdict on `picked` (the review step re-checks). */
  readonly pickedAvailability?: WebcimAvailability;
  /** ADR-0251: „Másik név választása" after a released failure → back to step 1. */
  readonly restart?: boolean;
}

/**
 * The custom-name fee line (Elek 10-12 N1 + N6, owner „Mehet” 2026-10-12).
 * N1: the fee of the name SELECTED (its own ending) — before any selection, the band of the
 *     offered endings ("1 000–1 200 Ft/hó, végződéstől függően").
 * N6: the rule as ÁSZF 1.5 §9 and billing.domainFeeForRenewal have it — the name's monthly
 *     fee does NOT stop after the commitment (it runs while the name serves the site, unless
 *     the package carries it), and the name becomes the owner's only when they leave
 *     (no purchase price after the commitment). The old „díjmentesen az Öné, a havidíj …
 *     fut tovább” read as a contradiction.
 */
function domainFeeLine(d: DomainAdminData, lang: string, fee: number | null, listFee: number | null = null): string {
  // Owner „ok” 2026-10-13 (ADR-0381 „kívül marad”): a name the package carries (fee 0, or no
  // selection on a package that carries the name) — never „0 Ft/hó”; the line says what starts
  // on a smaller package: the selected ending's /pricing fee, or the band before a selection.
  if (fee === 0 || (fee === null && d.packageContent)) {
    const r = d.listFeeRange;
    const price = fee === 0 && listFee !== null
      ? money(listFee, d.currency)
      : r.min !== r.max
      ? `${moneyNum(r.min, d.currency)}–${money(r.max, d.currency)}`
      : money(r.min, d.currency);
    return T(
      lang,
      "A név a csomag része, külön díja nincs. Ha kisebb csomagra vált, a név díja ({price}/hó) elindul.",
      { price },
    );
  }
  const tail = { n: d.commitmentMonths };
  if (fee === null && d.feeRange.min !== d.feeRange.max) {
    return T(
      lang,
      "A név díja {range}/hó, végződéstől függően, és {n} hónapos előfizetés vállalásával jár. A havidíj addig jár, amíg a név az Ön honlapjához tartozik; ha a {n} hónap után lemond, a név vételár nélkül az Öné lesz.",
      { range: `${moneyNum(d.feeRange.min, d.currency)}–${money(d.feeRange.max, d.currency)}`, ...tail },
    );
  }
  return T(
    lang,
    "A név díja {price}/hó, és {n} hónapos előfizetés vállalásával jár. A havidíj addig jár, amíg a név az Ön honlapjához tartozik; ha a {n} hónap után lemond, a név vételár nélkül az Öné lesz.",
    { price: money(fee ?? d.feeRange.min, d.currency), ...tail },
  );
}

/**
 * ADR-0608 (frozen plan design-refs/console/meglevo-domain, owner 2026-12-01): connecting the
 * tenant's EXISTING domain — the Webcím tab while the thread is open. One sentence on top, four
 * phases, the step list, the ONE thing the tenant may do now (login / code / nothing), and the
 * question-answer thread (the same thread goes by e-mail). The provider login is asked HERE only.
 */
export interface OwnConnectView {
  readonly c: ConnectionRow;
  readonly thread: readonly ThreadMessage[];
  readonly flash?: string | null;
}

function ownFlash(flash: string | null | undefined, lang: string): string {
  if (!flash) return "";
  const ok = (t: string) => `<p class="adm-oc__flash is-ok">${ic("check", 16)}<span>${esc(t)}</span></p>`;
  const bad = (t: string) => `<p class="adm-oc__flash is-bad">${ic("alert", 16)}<span>${esc(t)}</span></p>`;
  switch (flash) {
    case "login_ok":
      return ok(T(lang, "Köszönjük, megkaptuk. Munkatársunk hamarosan nekiáll; ha kérdése lesz, itt és e-mailben jelez."));
    case "code_ok":
      return ok(T(lang, "Köszönjük, a kódot továbbítottuk."));
    case "msg_ok":
      return ok(T(lang, "Üzenetét elküldtük."));
    case "msg_hidden":
      return bad(T(lang, "Az üzenetben jelszót találtunk — kitakartuk, és nem használjuk. Kérjük, a belépést a lenti biztonságos mezőben adja meg."));
    case "transfer_ok":
      return ok(T(lang, "Rendben, a domain átvételét munkatársunk intézi, és e-mailben jelez a következő lépésről."));
    case "no_key":
      return bad(T(lang, "A belépést most nem tudjuk biztonságosan fogadni. Munkatársunkat értesítettük; kérjük, próbálja meg később."));
    case "bad":
      return bad(T(lang, "A felhasználónév és a jelszó is kell."));
    case "bad_code":
      return bad(T(lang, "A kód 4–12 számjegy vagy betű."));
    default:
      return "";
  }
}

export function ownConnectSection(v: OwnConnectView, lang = "hu"): string {
  const c = v.c;
  const prov = c.provider ?? T(lang, "a domain-szolgáltatója");
  const head = (title: string) =>
    `<div class="adm-card__head"><span class="adm-ico">${ic("domain")}</span>` +
    `<h2>${esc(title)}</h2>${helpLink("admin.domain", lang)}</div>`;
  const s = c.status;
  const headline =
    s === "awaiting_access"
      ? T(lang, "{domain} átkötéséhez a szolgáltatói belépésére van szükségünk — utána mindent mi intézünk.", { domain: c.domain })
      : s === "question"
        ? T(lang, "Egy kérdésünk van, utána folytatjuk — lásd a Kérdés-válasz részt.")
        : s === "transfer_requested"
          ? T(lang, "{domain} átvételét intézzük. Önnek most nincs teendője.", { domain: c.domain })
          : s === "verifying"
            ? T(lang, "Beállítottuk. Most ellenőrizzük, és kérjük a biztonsági tanúsítványt — a változás néhány perc–néhány óra alatt ér el mindenhova.")
            : T(lang, "Munkatársunk most állítja be ezt a címet: {domain}. Önnek nincs teendője.", { domain: c.domain });
  const ph = (i: number) => {
    const done = s === "verifying" ? 3 : s === "awaiting_access" ? 1 : 2;
    const late = s === "question" && i === 2;
    return `adm-oc__ph${i < done ? " is-done" : i === done ? (late ? " is-late" : " is-now") : ""}`;
  };
  const phases =
    `<div class="adm-oc__phases">` +
    [T(lang, "Felismerés"), T(lang, "Hozzáférés"), T(lang, "Beállítás"), T(lang, "Élesítés")]
      .map((t, i) => `<span class="${ph(i)}">${esc(t)}</span>`)
      .join("") +
    `</div>`;
  const accessDone = s !== "awaiting_access";
  const setupDone = s === "verifying";
  const steps =
    `<div class="adm-dprog">` +
    dRowAt("ok", T(lang, "Megrendelés"), T(lang, "Meglévő domain átkötése — díjmentes"), c.createdAt, lang) +
    dRowAt(
      "ok",
      T(lang, "Felismertük"),
      (c.provider ? T(lang, "A szolgáltatója: {provider}.", { provider: c.provider }) + " " : "") +
        (c.mail ? T(lang, "A levelezése ({mail}) marad, ahhoz nem nyúlunk.", { mail: c.mail }) : T(lang, "A címhez nem tartozik levelezés.")),
      c.createdAt,
      lang,
    ) +
    dRowAt(
      accessDone ? "ok" : "now",
      s === "transfer_requested" ? T(lang, "A domain átvétele") : T(lang, "Hozzáférés"),
      s === "transfer_requested" ? T(lang, "A név gondozását mi vesszük át") : T(lang, "A szolgáltatói belépés, biztonságos mezőben"),
      accessDone ? c.credGivenAt : null,
      lang,
    ) +
    dRowAt(
      setupDone ? "ok" : accessDone ? "now" : "todo",
      T(lang, "Beállítás"),
      T(lang, "Csak a honlap címét állítjuk át (a „@” és a „www” bejegyzést); a levelezés marad"),
      setupDone ? c.verifyingSince : null,
      lang,
    ) +
    dRowAt(c.dnsOkAt ? "ok" : setupDone ? "now" : "todo", T(lang, "A cím a honlapjára mutat"), T(lang, "A világ névszerverei néhány perc–néhány óra alatt frissülnek"), c.dnsOkAt, lang) +
    dRow(c.dnsOkAt ? "now" : "todo", T(lang, "Biztonsági tanúsítvány"), T(lang, "Hogy a böngésző lakatot mutasson")) +
    dRow("todo", T(lang, "A honlap az új címen"), T(lang, "E-mailben szólunk, amint kész")) +
    `</div>`;

  let action = "";
  if (s === "awaiting_access" || (s === "question" && !c.hasLogin && !c.credClearedAt)) {
    action =
      `<form class="adm-oc__act" method="POST" action="/admin/domain/connect/login" autocomplete="off">` +
      `<h3>${ic("lock", 16)}${esc(T(lang, "Belépés — {provider}", { provider: prov }))}</h3>` +
      `<p>${esc(T(lang, "Ugyanaz a felhasználónév és jelszó, amivel a szolgáltatója ügyfélfelületére belép."))}</p>` +
      `<label class="citui-field"><span>${T(lang, "Felhasználónév vagy e-mail")}</span><input name="user" required autocomplete="off" maxlength="300"></label>` +
      `<label class="citui-field"><span>${T(lang, "Jelszó")}</span><input name="password" type="password" required autocomplete="new-password" maxlength="500"></label>` +
      `<label class="citui-field"><span>${T(lang, "Megjegyzés (nem kötelező)")}</span><input name="note" maxlength="500" placeholder="${esc(T(lang, "pl. melyik fiókban van a domain"))}"></label>` +
      `<button class="citui-btn citui-btn--primary" type="submit">${T(lang, "Átadom a beállításhoz")}</button>` +
      `<p class="citui-hint">${ic("shield", 14)} ${esc(T(lang, "Titkosítva tároljuk, csak a beállítást végző munkatársunk látja, és a beállítás végén töröljük. Utána a szolgáltatójánál jelszót cserélhet."))}</p>` +
      `</form>` +
      `<form method="POST" action="/admin/domain/connect/transfer" class="adm-oc__alt"><span>${esc(T(lang, "Nem szeretné megadni?"))}</span> ` +
      `<button class="adm-linkbtn" type="submit">${T(lang, "Inkább átadom a domaint a Citoviso-nak")}</button> ` +
      `<span>${esc(T(lang, "— ekkor a név gondozását mi vesszük át (.hu-nál egy aláírt nyilatkozattal), és Önnek akkor sem kell belépést adnia."))}</span></form>`;
  } else if (s === "question") {
    action =
      `<form class="adm-oc__act is-ask" method="POST" action="/admin/domain/connect/code" autocomplete="off">` +
      `<h3>${ic("alert", 16)}${esc(T(lang, "Kérdésünk van"))}</h3>` +
      `<p>${esc(T(lang, "Olvassa el munkatársunk üzenetét a jobb oldalon (mobilon lent). Ha a szolgáltatója kódot küldött Önnek, írja be ide."))}</p>` +
      `<label class="citui-field"><span>${T(lang, "Kód")}</span><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="20" class="adm-oc__code"></label>` +
      `<button class="citui-btn citui-btn--primary" type="submit">${T(lang, "Elküldöm")}</button>` +
      (c.hasLogin
        ? ""
        : `<p class="citui-hint">${esc(T(lang, "Ha a belépést szeretné módosítani, írjon munkatársunknak."))}</p>`) +
      `</form>`;
  } else if (s === "verifying") {
    action =
      `<div class="adm-oc__act"><h3>${ic("shield", 16)}${esc(T(lang, "Ellenőrizzük"))}</h3>` +
      `<p>${esc(
        c.platformHost
          ? T(lang, "Amíg nem kész, a régi honlapja megy tovább, az új pedig már él itt: {host}.", { host: c.platformHost })
          : T(lang, "Amíg nem kész, a régi honlapja megy tovább."),
      )}</p></div>`;
  } else {
    action =
      `<div class="adm-oc__act"><h3>${ic("clock", 16)}${esc(T(lang, "Dolgozunk rajta"))}</h3>` +
      `<p>${esc(T(lang, "Csak a honlap címét állítjuk át. A levelezéséhez és a többi beállításhoz nem nyúlunk. Amint kész, e-mailben szólunk."))}</p></div>`;
  }

  const tr = (hu: string, vars?: Record<string, string>) => T(lang, hu, vars);
  const who = (a: string) =>
    a === "tenant" ? T(lang, "Ön") : T(lang, "Citoviso · domain-ügyintéző");
  const thread =
    `<div class="adm-oc__thread" id="dc-thread">` +
    v.thread
      .map((m) =>
        m.author === "system"
          ? `<div class="adm-oc__sys">${esc(threadText(m.body, tr))} · ${esc(fmtShortDateTime(m.at, lang))}</div>`
          : `<div class="adm-oc__msg is-${m.author === "tenant" ? "me" : "us"}"><small>${esc(who(m.author))} · ${esc(fmtShortDateTime(m.at, lang))}` +
            `${m.via === "email" ? ` · ${ic("mail", 12)} ${esc(T(lang, "e-mail"))}` : ""}</small>${esc(threadText(m.body, tr)).replace(/\n/g, "<br>")}</div>`,
      )
      .join("") +
    `</div>`;
  const compose =
    `<form class="adm-oc__compose" method="POST" action="/admin/domain/connect/message">` +
    `<textarea name="text" rows="2" maxlength="4000" required aria-label="${esc(T(lang, "Üzenet"))}" placeholder="${esc(T(lang, "Írjon nekünk…"))}"></textarea>` +
    `<button class="citui-btn" type="submit">${T(lang, "Küldés")}</button></form>` +
    `<p class="citui-hint">${ic("mail", 14)} ${esc(T(lang, "Ugyanez a szál e-mailben is megy; bármelyik helyen válaszolhat. Jelszót ide se írjon."))}</p>`;

  return (
    `<div class="adm-card">${head(T(lang, "Saját webcím"))}` +
    `<p class="adm-lead">${esc(headline)}</p>` +
    `<p class="citui-hint">${esc(T(lang, "Webcím: {domain} (meglévő cím átkötése)", { domain: c.domain }))}</p>` +
    ownFlash(v.flash, lang) +
    phases +
    `<div class="adm-oc__grid"><div>${steps}${action}</div>` +
    `<div class="adm-oc__side"><h3>${ic("mail", 16)}${esc(T(lang, "Kérdés-válasz"))}</h3>${thread}${compose}</div></div>` +
    `</div>`
  );
}

/** The entry for a tenant without an own address yet: „I already have a domain — connect it”. */
export function ownConnectEntry(lang = "hu", error: string | null = null, value = ""): string {
  return (
    `<div class="adm-card adm-oc__entry" id="dc-entry">` +
    `<div class="adm-card__head"><span class="adm-ico">${ic("link")}</span><h2>${esc(T(lang, "Van már domainje / honlapja?"))}</h2></div>` +
    `<p class="citui-hint">${esc(T(lang, "A meglévő címére tesszük az új honlapot — díjmentes, hűségidő nélkül. A levelezése nem változik."))}</p>` +
    `<form method="POST" action="/admin/domain/connect/start" class="adm-oc__start">` +
    `<input name="domain" required maxlength="253" inputmode="url" autocomplete="off" spellcheck="false" value="${esc(value)}" ` +
    `placeholder="${esc(T(lang, "pelda.hu"))}" aria-label="${esc(T(lang, "Meglévő domain"))}">` +
    `<button class="citui-btn" type="submit">${T(lang, "Átkötést kérek")}</button></form>` +
    (error ? `<p class="adm-oc__flash is-bad">${ic("alert", 16)}<span>${esc(error)}</span></p>` : "") +
    `</div>`
  );
}

const OWN_CONNECT_STYLE =
  `<style>` +
  `.adm-oc__phases{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:12px 0 16px}` +
  `.adm-oc__phases span{border-radius:var(--citui-radius-sm);padding:8px 10px;font-size:.78rem;font-weight:600;` +
  `background:var(--citui-surface-2);color:var(--citui-muted);border-top:4px solid var(--citui-line-strong)}` +
  `.adm-oc__phases .is-done{border-top-color:var(--citui-ok);color:var(--citui-ink)}` +
  `.adm-oc__phases .is-now{border-top-color:var(--citui-cyan-500);color:var(--citui-ink)}` +
  `.adm-oc__phases .is-late{border-top-color:var(--citui-warn);color:var(--citui-ink)}` +
  `.adm-oc__grid{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:16px;align-items:start}` +
  `@media (max-width:860px){.adm-oc__grid{grid-template-columns:minmax(0,1fr)}.adm-oc__phases{grid-template-columns:1fr 1fr}}` +
  `.adm-oc__act{margin-top:14px;padding:16px;border-radius:var(--citui-radius-sm);border:1.5px solid var(--citui-cyan-500);` +
  `background:color-mix(in srgb,var(--citui-cyan-500) 6%,transparent)}` +
  `.adm-oc__act.is-ask{border-color:var(--citui-warn)}` +
  `.adm-oc__act h3,.adm-oc__side h3{display:flex;gap:8px;align-items:center;margin:0 0 6px;font-size:1rem}` +
  `.adm-oc__act p{margin:0 0 10px}` +
  `.adm-oc__act .citui-field{display:block;margin:0 0 10px}` +
  `.adm-oc__act .citui-field input{display:block;width:100%;box-sizing:border-box;margin-top:4px}` +
  `.adm-oc__code{letter-spacing:.3em;font-family:ui-monospace,monospace}` +
  `.adm-oc__alt{margin:10px 0 0;font-size:.85rem;color:var(--citui-muted)}` +
  `.adm-linkbtn{border:0;padding:0;background:none;color:var(--citui-link-ink);font:inherit;font-weight:600;text-decoration:underline;cursor:pointer}` +
  `.adm-oc__side{border:1px solid var(--citui-line);border-radius:var(--citui-radius-sm);padding:14px;background:var(--citui-panel)}` +
  `.adm-oc__thread{display:flex;flex-direction:column;gap:9px;max-height:440px;overflow:auto;margin:6px 0 10px}` +
  `.adm-oc__msg{border-radius:14px;padding:9px 12px;font-size:.88rem;line-height:1.5;max-width:92%;overflow-wrap:anywhere}` +
  `.adm-oc__msg small{display:flex;gap:4px;align-items:center;flex-wrap:wrap;color:var(--citui-muted);font-size:.72rem;margin-bottom:3px}` +
  `.adm-oc__msg.is-us{background:var(--citui-surface-2);align-self:flex-start}` +
  `.adm-oc__msg.is-me{background:color-mix(in srgb,var(--citui-cyan-500) 14%,transparent);align-self:flex-end}` +
  `.adm-oc__sys{align-self:center;font-size:.75rem;color:var(--citui-muted);border:1px dashed var(--citui-line-strong);border-radius:10px;padding:4px 10px;text-align:center}` +
  `.adm-oc__compose{display:flex;gap:8px;align-items:flex-end}` +
  `.adm-oc__compose textarea{flex:1;min-width:0;font:inherit;padding:9px 11px;border:1px solid var(--citui-line-strong);border-radius:10px;resize:vertical}` +
  `.adm-oc__flash{display:flex;gap:8px;align-items:flex-start;margin:10px 0;padding:10px 12px;border-radius:var(--citui-radius-sm);font-size:.88rem}` +
  `.adm-oc__flash.is-ok{background:var(--citui-ok-soft);color:var(--citui-ink)}` +
  `.adm-oc__flash.is-bad{background:color-mix(in srgb,var(--citui-bad) 10%,transparent);color:var(--citui-ink)}` +
  `.adm-oc__start{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}` +
  `.adm-oc__start input{flex:1;min-width:180px;font:inherit;padding:10px 12px;border:1px solid var(--citui-line-strong);border-radius:10px}` +
  `</style>`;

export function domainSection(d: DomainAdminData, st: DomainViewState, lang = "hu"): string {
  const head = (title: string) =>
    `<div class="adm-card__head"><span class="adm-ico">${ic("domain")}</span>` +
    `<h2>${esc(title)}</h2>${helpLink("admin.domain", lang)}</div>`;

  // Mock (lokál) mód: KIMONDJUK, hogy a régi cím marad élő — különben a tesztelő azt
  // hinné, elromlott valami, amikor az új név nem nyílik meg (ADR-0071 lokál-kapu).
  const mockNote = d.mockMode
    ? `<p class="citui-hint" style="color:var(--citui-warn)"><strong>${T(lang, "Teszt mód:")}</strong> ` +
      `${T(lang, "a domaint nem vásároljuk meg élesben, és a honlap a régi címén marad elérhető. A folyamat minden lépése kipróbálható.")}</p>`
    : "";

  // ── ÁLLAPOT-KÉPERNYŐK (kontraktus: allapot-1/2/3) ──
  if (d.status === "live" && d.customDomain) {
    return (
      `<div class="adm-card">${head(T(lang, "Saját webcím"))}` +
      `<p class="adm-lead">${T(lang, "Készen vagyunk.")}</p>` +
      domainProgress(4, lang) +
      `<div class="adm-dlive">${ic("check", 18)}<span>${T(lang, "A honlapja mostantól itt érhető el:")} ` +
      `<b>${esc(d.customDomain)}</b></span></div>` +
      (d.currentHost
        ? `<p class="citui-hint" style="margin-top:12px">${T(lang, "A régi cím ({host}) automatikusan ide irányít, így a korábban kiadott névjegyek és hivatkozások is működnek.", { host: esc(d.currentHost) })}</p>`
        : "") +
      mockNote +
      `</div>`
    );
  }

  // ADR-0251: a HELD order — the status list says where the money is at every
  // step (approved A1 contract): held → bought → charged → address + certificate.
  // Owner „B” 2026-10-21: once the name is bought AND the money taken, the money rows have
  // nothing left to say — the timed status screen below takes over.
  if (
    d.status !== "none" && d.status !== "failed" &&
    (d.money === "reserved" || (d.money === "paid" && progressDone(d.status) < 1))
  ) {
    const bought = progressDone(d.status) >= 1;
    const amt = d.moneyAmount !== null ? money(d.moneyAmount, d.currency) : "";
    const slow = /\.hu$/i.test(d.activeDomain ?? "");
    // ADR-0362 (Elek B2): bought + charged, the setup failed once and is being retried —
    // the name is theirs, nothing for them to do (never "someone else took it").
    const setupSub = d.status === "setup_retry"
      ? T(lang, "A vártnál tovább tart — automatikusan újrapróbáljuk, és munkatársunk is figyeli. Önnek nincs teendője.")
      : slow
      ? T(lang, "A .hu neveknél ez néhány nap — e-mailben jelezzük, amint kész")
      : T(lang, "Általában néhány perc — e-mailben jelezzük, amint kész");
    const rows =
      dRow("ok", T(lang, "Összeg zárolva"), amt) +
      (bought
        ? dRow("ok", T(lang, "Megvásároltuk a nevet"), T(lang, "A regisztrátornál, az Ön nevére tartjuk karban"))
        : dRow("now", T(lang, "Megvásároljuk a nevet"), T(lang, "A regisztrátornál, általában egy percen belül"))) +
      (d.money === "paid"
        ? dRow("ok", T(lang, "Most terheltük a kártyáját"), T(lang, "{amt} — a számlát e-mailben küldjük", { amt }))
        : bought
          ? dRow("now", T(lang, "A zárolt összeget most hívjuk le"), amt)
          : dRow("todo", T(lang, "Csak sikeres vétel után terheljük"), T(lang, "Ha nem sikerül, a zárolást feloldjuk — egy forintot sem fizet"))) +
      dRow(bought ? "now" : "todo", T(lang, "Beállítjuk a címet és a biztonsági tanúsítványt"), setupSub);
    return (
      `<div class="adm-dsteps"><span class="adm-dstep is-done">${T(lang, "1. Név")}</span>` +
      `<span class="adm-dstep is-done">${T(lang, "2. Áttekintés")}</span>` +
      `<span class="adm-dstep is-now">${T(lang, "3. Kész")}</span></div>` +
      `<div class="adm-card">${head(T(lang, "Saját webcím"))}` +
      `<p class="adm-lead">${
        bought && d.activeDomain
          ? T(lang, "Az Öné: {domain}", { domain: `<strong>${esc(d.activeDomain)}</strong>` })
          : T(lang, "Már intézzük — Önnek nincs teendője.")
      }</p>` +
      `<div class="adm-dprog">${rows}</div>` +
      (d.money === "paid"
        ? `<div class="adm-dres adm-dres--ok"><b>${T(lang, "Önnek nincs több teendője.")}</b>` +
          `${T(lang, "A {n} hónapos vállalás a név megvásárlásával indult.", { n: d.commitmentMonths })}</div>`
        : "") +
      mockNote +
      `</div>`
    );
  }

  if (d.status !== "none" && d.status !== "failed") {
    return `<div class="adm-card">${head(T(lang, "Saját webcím"))}` + domainStatusB(d, lang) + mockNote + `</div>`;
  }

  // ── LÉPÉS 2 — ÁTTEKINTÉS (a fizetési döntés önálló képernyője) ──
  // ⛔ ADR-0109 ②/§I: below the entry threshold we do not sell the name — so we
  // must not SHOW an order form for it either. Two versions were wrong before
  // this one: (1) the picker stayed up with a grey footnote underneath — the same
  // bait-and-switch the invariant bans; (2) the gate sat BELOW the `st.picked`
  // branch, so `?d=valami.hu` walked an ineligible tenant straight to a
  // "Fizetés és megrendelés" button for an order the server refuses. The gate
  // therefore stands ABOVE the review step — but BELOW the status branches, so a
  // tenant who already HAS a domain keeps seeing its state if the package drops.
  // ADR-0251: a HELD order whose registration failed — its own screen (approved A1
  // contract, the failure state): what happened, and that NOTHING was charged.
  // Elek B3: a NEW choice (a picked name, a typed one, or „Másik név választása”) is never
  // swallowed by this screen — it used to win over `?d=`, so the buyer looped back here.
  if (d.status === "failed" && d.money === "released" && !st.restart && !st.picked && !st.check) {
    const dom = d.failedDomain ?? d.activeDomain ?? "";
    const taken = /foglalt|taken/i.test(d.error ?? "");
    const amt = d.moneyAmount !== null ? money(d.moneyAmount, d.currency) : "";
    return (
      `<div class="adm-dsteps"><span class="adm-dstep is-done">${T(lang, "1. Név")}</span>` +
      `<span class="adm-dstep is-done">${T(lang, "2. Áttekintés")}</span>` +
      `<span class="adm-dstep is-now">${T(lang, "3. Kész")}</span></div>` +
      `<div class="adm-card">${head(T(lang, "Saját webcím"))}` +
      `<p class="adm-lead">${T(lang, "{Art} {domain} nevet nem tudtuk megvásárolni", { Art: huArticle(dom), domain: `<strong>${esc(dom)}</strong>` })}</p>` +
      `<div class="adm-dprog">` +
      dRow("ok", T(lang, "Összeg zárolva"), amt) +
      (taken
        ? dRow("no", T(lang, "A nevet közben más regisztrálta"), T(lang, "A mi ellenőrzésünk és a vétel között elkelt"))
        : dRow("no", T(lang, "A vásárlás nem sikerült"), T(lang, "A regisztráció nálunk akadt el — nem Ön hibázott"))) +
      dRow("ok", T(lang, "A zárolást feloldottuk — nem terheltünk semmit"), T(lang, "A bankjától függően néhány munkanapon belül eltűnik a számlájáról")) +
      `</div>` +
      `<div class="adm-dres adm-dres--bad"><b>${T(lang, "Nem fizetett érte semmit.")}</b>` +
      `${T(lang, "A kártyáját nem terheltük, a {n} hónapos vállalás nem indult el. Válasszon másik nevet, ha szeretne.", { n: d.commitmentMonths })}</div>` +
      `<a class="citui-btn citui-btn--primary" href="/admin?tab=webcim&amp;uj=1" style="width:100%;display:flex;justify-content:center">` +
      `${T(lang, "Másik név választása")}</a>` +
      mockNote +
      `</div>`
    );
  }

  if (!d.eligible) {
    return (
      `<div class="adm-card">${head(T(lang, "Saját webcím"))}` +
      `<p class="adm-lead">${T(lang, "A saját név (pl. sajatnev.hu) legalább {min}/hó csomag mellé választható, kedvezmények nélkül számítva.", { min: esc(money(d.minPackageMonthly, d.currency)) })}</p>` +
      (d.currentHost
        ? `<div class="adm-dcurrent"><b>${esc(d.currentHost)}</b>` +
          `<span>${T(lang, "most ez a címe")}</span></div>`
        : "") +
      `<p class="citui-hint" style="margin-top:12px">${esc(domainFeeLine(d, lang, null))}</p>` +
      `<a class="citui-btn citui-btn--primary" href="/admin?tab=modulok" style="margin-top:12px">` +
      `${T(lang, "Csomag bővítése")}</a>` +
      mockNote +
      `</div>`
    );
  }

  if (st.picked) {
    const steps =
      `<div class="adm-dsteps"><span class="adm-dstep is-done">${T(lang, "1. Név")}</span>` +
      `<span class="adm-dstep is-now">${T(lang, "2. Áttekintés")}</span>` +
      `<span class="adm-dstep">${T(lang, "3. Kész")}</span></div>`;
    // Elek B3: after a released failure „Vissza” returns to step 1, not to the failure.
    const back =
      `<a class="citui-btn citui-btn--ghost" href="/admin?tab=webcim${d.status === "failed" ? "&amp;uj=1" : ""}" style="width:100%;margin-top:9px;display:flex;justify-content:center">` +
      `${T(lang, "Vissza")}</a>`;
    const verdict = st.pickedAvailability ?? "unknown";
    // ADR-0251: the pay button exists ONLY for a name the registrar just called
    // free. Anything else says why — and never offers a payment it cannot back.
    if (verdict !== "free") {
      const why =
        verdict === "taken"
          ? T(lang, "{Art} {domain} már foglalt — válasszon másikat.", { Art: huArticle(st.picked), domain: `<b>${esc(st.picked)}</b>` })
          : verdict === "unavailable"
            ? T(lang, "{Art} {domain} nálunk nem igényelhető — válasszon másikat.", { Art: huArticle(st.picked), domain: `<b>${esc(st.picked)}</b>` })
            : T(lang, "A regisztrátor most nem válaszolt. Amíg nem tudjuk biztosan, hogy szabad, nem kínáljuk megvételre.");
      return (
        steps +
        `<div class="adm-card">${head(T(lang, "Áttekintés"))}` +
        `<p class="adm-lead">${T(lang, "A választott név:")} <strong>${esc(st.picked)}</strong> ${availChip(verdict, lang)}</p>` +
        `<p class="adm-dmsg ${verdict === "unknown" ? "adm-dmsg--info" : "adm-dmsg--bad"}">${why}</p>` +
        (verdict === "unknown"
          ? `<a class="citui-btn citui-btn--primary" href="/admin?tab=webcim&amp;d=${encodeURIComponent(st.picked)}" style="width:100%;display:flex;justify-content:center;margin-top:12px">` +
            `${T(lang, "Újra")}</a>`
          : "") +
        back +
        `</div>`
      );
    }
    // ADR-0381: the package carries the name (fee 0, ADR-0360) — it is claimed WITHOUT
    // payment and bought by the same automatic beszerzés as a paid one (no fee, no hold).
    // After the POST the tab shows the paid path's own progress / done / failure screens.
    if (d.packageContent) {
      return (
        steps +
        `<form method="POST" action="/admin/domain/order" class="adm-card" id="adm-dorder">${head(T(lang, "Áttekintés"))}` +
        `<p class="adm-lead">${T(lang, "A választott név:")} <strong>${esc(st.picked)}</strong> ${availChip("free", lang, true)}</p>` +
        (st.payError
          ? `<div class="adm-saved" role="alert" style="background:color-mix(in srgb, var(--citui-bad) 10%, transparent);color:var(--citui-bad)">` +
            `${ic("alert", 18)} <span>${T(lang, "Az igénylést nem sikerült elindítani. Kérjük, próbálja újra.")}</span></div>`
          : "") +
        `<input type="hidden" name="domain" value="${esc(st.picked)}">` +
        `<div class="adm-dterms"><dl>` +
        `<dt>${T(lang, "A választott cím")}</dt><dd>${esc(st.picked)}</dd>` +
        `<dt>${T(lang, "A cím díja")}</dt><dd>${T(lang, "a csomag része · {months} hó hűségidő", { months: d.commitmentMonths })}</dd>` +
        `</dl></div>` +
        `<p class="citui-hint">${T(lang, "Nem kell fizetnie, és semmit nem zárolunk: a gombra kattintva azonnal megvásároljuk a nevet, és e-mailben jelezzük, amint a cím él.")}</p>` +
        `<button class="citui-btn citui-btn--primary" type="submit" style="width:100%" ` +
        `data-busy="${esc(T(lang, "Még egyszer ellenőrizzük a nevet…"))}">${T(lang, "Ezt kérem")}</button>` +
        mockNote +
        back +
        // The server re-checks at the registrar first; the button says so and cannot be pressed twice.
        `<script>(function(){var f=document.getElementById("adm-dorder");if(!f)return;` +
        `f.addEventListener("submit",function(){var b=f.querySelector("button[type=submit]");` +
        `if(b){b.disabled=true;b.textContent=b.getAttribute("data-busy");}});})();</script>` +
        `</form>`
      );
    }
    const amt = esc(money(d.priceMonthly, d.currency));
    return (
      steps +
      `<form method="POST" action="/admin/domain/order" class="adm-card" id="adm-dorder">${head(T(lang, "Áttekintés"))}` +
      `<p class="adm-lead">${T(lang, "A választott név:")} <strong>${esc(st.picked)}</strong> ${availChip("free", lang, true)}</p>` +
      (st.payError
        ? `<div class="adm-saved" role="alert" style="background:color-mix(in srgb, var(--citui-bad) 10%, transparent);color:var(--citui-bad)">` +
          `${ic("alert", 18)} <span>${T(lang, "A fizetést nem sikerült elindítani. Kérjük, próbálja újra.")}</span></div>`
        : "") +
      `<input type="hidden" name="domain" value="${esc(st.picked)}">` +
      `<div class="adm-dtwo"><div>` +
      `<div class="adm-dterms"><dl>` +
      `<dt>${T(lang, "A választott cím")}</dt><dd>${esc(st.picked)}</dd>` +
      // ADR-0109 ①: the fee is MONTHLY and flat.
      `<dt>${T(lang, "A cím díja")}</dt><dd>${amt} ${T(lang, "/ hó")}</dd>` +
      `<dt>${T(lang, "Előfizetés vállalása")}</dt><dd>${T(lang, "{n} hónap", { n: d.commitmentMonths })}</dd>` +
      // ADR-0251: nothing is charged here — the amount is HELD (Barion Reservation).
      `<dt class="adm-dtotal"><strong>${T(lang, "Most zárolunk")}</strong>` +
      `<small>${T(lang, "csak sikeres regisztráció után terheljük")}</small></dt>` +
      `<dd class="adm-dtotal">${amt}</dd></dl></div>` +
      (d.currentHost
        ? `<p class="citui-hint" style="margin:0">${T(lang, "A saját nevet mi vásároljuk meg és tartjuk karban. A régi cím ({host}) nem szűnik meg: automatikusan az újra irányít, így a korábbi hivatkozások is működnek tovább.", { host: esc(d.currentHost) })}</p>`
        : "") +
      `</div><div>` +
      `<div class="adm-dguar"><h3>${ic("shield", 20)} ${T(lang, "Csak akkor fizet, ha a név már az Öné")}</h3>` +
      `<ol class="adm-dtl">` +
      `<li><b>${T(lang, "Zároljuk az összeget a kártyáján")}</b><span>${T(lang, "Ez még nem terhelés: a pénz a számláján marad.")}</span></li>` +
      `<li><b>${T(lang, "Azonnal megvásároljuk a nevet")}</b><span>${T(lang, "A regisztrátornál, általában egy percen belül.")}</span></li>` +
      `<li><b>${T(lang, "Csak sikeres vétel után terheljük")}</b><span>${T(lang, "Ha a név közben elkelt, vagy bármi okból nem sikerül, a zárolást feloldjuk — egy forintot sem fizet, és a {n} hónapos vállalás sem indul el.", { n: d.commitmentMonths })}</span></li>` +
      `</ol></div>` +
      mockNote +
      `<button class="citui-btn citui-btn--primary" type="submit" style="width:100%" ` +
      `data-busy="${esc(T(lang, "Még egyszer ellenőrizzük a nevet…"))}">` +
      `${T(lang, "Tovább a fizetéshez (zárolás)")}</button>` +
      `<p class="adm-dlock">${ic("lock", 14)} ${T(lang, "Biztonságos fizetés a Barionnál — a kártyaadatait mi nem látjuk.")}</p>` +
      // ADR-0251 kiegészítés: the Barion page reads „Fizetek: …” for EVERY payment type
      // (its docs: the gateway UI is identical in all scenarios) — say so here, before
      // the buyer meets it, so the hold is not mistaken for a charge.
      `<p class="adm-dlock adm-dlock--note">${T(lang, "A Barion oldalán a gomb felirata „Fizetek: {amt}” — ekkor is csak zároljuk az összeget, és csak bankkártyával lehet fizetni.", { amt })}</p>` +
      back +
      `</div></div>` +
      // The server re-checks at the registrar before the pay-link (public.ts); the
      // button says so while that happens, and cannot be pressed twice.
      `<script>(function(){var f=document.getElementById("adm-dorder");if(!f)return;` +
      `f.addEventListener("submit",function(){var b=f.querySelector("button[type=submit]");` +
      `if(b){b.disabled=true;b.textContent=b.getAttribute("data-busy");}});})();</script>` +
      `</form>`
    );
  }

  // ── LÉPÉS 1 — NÉV VÁLASZTÁSA ──
  // A released hold has its own failure screen above (ADR-0251); after „Másik név
  // választása" step 1 is clean — the legacy text below belongs to an order that was
  // charged up front, where the money really does go to another name (ADR-0078 ②).
  // ADR-0381: a package-content claim (0 Ft) that could not be bought — the same alert, but
  // no money sentence: nothing was paid or held, and the hűségidő did not start.
  const freeFailed = d.status === "failed" && d.money === "free";
  const failedBox =
    freeFailed
      ? `<div class="adm-saved" role="alert" style="background:color-mix(in srgb, var(--citui-bad) 10%, transparent);color:var(--citui-bad)">` +
        `${ic("alert", 18)} <span>` +
        (d.failedDomain
          ? /foglalt|taken/i.test(d.error ?? "")
            ? T(lang, "{Art} {domain} nevet időközben más lefoglalta.", { Art: huArticle(d.failedDomain), domain: `<b>${esc(d.failedDomain)}</b>` })
            : T(lang, "{Art} {domain} nevet nem tudtuk megvásárolni", { Art: huArticle(d.failedDomain), domain: `<b>${esc(d.failedDomain)}</b>` })
          : T(lang, "A választott nevet időközben más lefoglalta.")) +
        `</span></div>` +
        `<p class="citui-hint">${T(lang, "Nem fizetett érte semmit: a saját cím a csomagja része. Válassza ki, melyiket kéri helyette:")}</p>`
      : d.status === "failed" && d.money !== "released"
      ? `<div class="adm-saved" role="alert" style="background:color-mix(in srgb, var(--citui-bad) 10%, transparent);color:var(--citui-bad)">` +
        // Elek A2: .adm-saved is inline-flex — the sentence goes in ONE span, or its
        // text nodes and the <b> become three columns on a phone.
        `${ic("alert", 18)} <span>` +
        (d.failedDomain
          ? T(lang, "{Art} {domain} nevet időközben más lefoglalta.", { Art: huArticle(d.failedDomain), domain: `<b>${esc(d.failedDomain)}</b>` })
          : T(lang, "A választott nevet időközben más lefoglalta.")) +
        `</span></div>` +
        // ⛔ Visszautalást NEM ígérünk: a Barion Refund API létezik, de nálunk nincs
        // megírva (ADR-0078) — §B.17: magunkról sem állítunk valótlant.
        `<p class="citui-hint">${T(lang, "A befizetett összeg nem vész el: egy másik névre fordítjuk. Válassza ki, melyiket kéri helyette:")}</p>`
      : st.payError
      ? // The order could not even be created (POST /admin/domain/order → step 1) —
        // this used to land here silently, under a frame banner about "the new module".
        `<div class="adm-saved" role="alert" style="background:color-mix(in srgb, var(--citui-bad) 10%, transparent);color:var(--citui-bad)">` +
        `${ic("alert", 18)} <span>${T(lang, "A fizetést nem sikerült elindítani. Kérjük, próbálja újra.")}</span></div>`
      : "";

  // Elek B3: after „Másik név választása” both step-1 forms carry `uj=1`, so the next
  // GET is still the new choice — not the failure screen again.
  const restartIn = st.restart ? `<input type="hidden" name="uj" value="1">` : "";

  // A JÓVÁHAGYOTT B terv szerint: rádiógombos lista + EGY „Tovább" gomb — nem soronkénti
  // gomb. (Az első megvalósításom soronkénti gombot adott; a kontraktus-kép a mérce, §2b 5.)
  // A foglalt nevek kikapcsolva jelennek meg — látszik, hogy léteznek, de nem kérhetők.
  // ADR-0251: only a name the registrar called FREE is selectable — "could not
  // check" and "not available here" are shown, but cannot be ordered.
  const firstFree = d.suggestions.findIndex((s) => s.availability === "free");
  const anyFree = firstFree >= 0;
  const list = d.suggestions.length
    ? `<div class="adm-dlist">` +
      d.suggestions
        .map((s, i) => {
          const off = s.availability !== "free";
          return (
            `<label class="adm-dopt${off ? " is-off" : ""}${i === firstFree ? " is-sel" : ""}">` +
            `<input type="radio" name="d" value="${esc(s.domain)}"` +
            // N1: the line under the list follows the selected name's ending.
            (off ? "" : ` data-dline="${esc(domainFeeLine(d, lang, d.feeByDomain[s.domain] ?? null, d.listFeeByDomain[s.domain] ?? null))}"`) +
            `${i === firstFree ? " checked" : ""}${off ? " disabled" : ""}>` +
            `<span class="adm-dopt__name">${esc(s.domain)}</span>` +
            `<span class="adm-dopt__meta">${availChip(s.availability, lang)}</span>` +
            `</label>`
          );
        })
        .join("") +
      `</div>` +
      // Said only when it is TRUE of what is on screen: a "Szabad" chip exists only
      // from the registrar's own answer (domains/availability.ts).
      (anyFree
        ? `<p class="adm-dsrc">${ic("check", 16)}<span>${T(lang, "Az elérhetőséget közvetlenül a domain-regisztrátornál ellenőriztük, most. A „Szabad” azt jelenti: ebben a pillanatban bárki megveheti — mi is.")}</span></p>`
        : "") +
      `<button class="citui-btn citui-btn--primary" type="submit" style="width:100%"${anyFree ? "" : " disabled"}>${T(lang, "Tovább")}</button>`
    : "";

  // A beírt név eredménye: normalizált alak + elérhetőség, vagy sima magyar indoklás.
  const checkBox = st.check
    ? st.check.reason
      ? `<p class="adm-dmsg adm-dmsg--bad">${esc(st.check.reason)}</p>`
      : st.check.domain
        ? st.check.notOffered
          ? // ADR-0360 ③ (Elek K1): the lead configurator's sentence — not "premium".
            `<p class="adm-dmsg adm-dmsg--bad">${T(lang, "Ezt a végződést nem kínáljuk. Választható: {list}", { list: esc(d.offeredTlds.join(", ") || "—") })}</p>`
          : st.check.tooExpensive
          ? // ADR-0093: over the operator-set purchase cap (premium domain) — not offerable.
            `<p class="adm-dmsg adm-dmsg--bad">${T(lang, "{Art} {domain} prémium (emelt díjas) domain, ezért nálunk nem igényelhető — próbáljon másik nevet.", { Art: huArticle(st.check.domain), domain: `<b>${esc(st.check.domain)}</b>` })}</p>`
          : st.check.availability === "taken"
          ? `<p class="adm-dmsg adm-dmsg--bad">${T(lang, "{Art} {domain} már foglalt — válasszon másikat.", { Art: huArticle(st.check.domain), domain: `<b>${esc(st.check.domain)}</b>` })}</p>`
          : st.check.availability === "unavailable"
          ? `<p class="adm-dmsg adm-dmsg--bad">${T(lang, "{Art} {domain} nálunk nem igényelhető — válasszon másikat.", { Art: huArticle(st.check.domain), domain: `<b>${esc(st.check.domain)}</b>` })}</p>`
          : st.check.availability !== "free"
          ? // ADR-0251: no verdict → no order. A retry asks the registrar again.
            `<div class="adm-dopt" style="margin-top:10px">` +
            `<span class="adm-dopt__name">${esc(st.check.domain)}</span>` +
            `<span class="adm-dopt__meta">${availChip("unknown", lang)}</span>` +
            `<a class="citui-btn citui-btn--ghost citui-btn--sm adm-dopt__pick" ` +
            `href="/admin?tab=webcim&amp;check=${encodeURIComponent(st.check.domain)}">${T(lang, "Újra")}</a></div>` +
            `<p class="adm-dmsg adm-dmsg--info">${T(lang, "A regisztrátor most nem válaszolt. Amíg nem tudjuk biztosan, hogy szabad, nem kínáljuk megvételre.")}</p>`
          : `<div class="adm-dopt" style="margin-top:10px">` +
            `<span class="adm-dopt__name">${esc(st.check.domain)}</span>` +
            `<span class="adm-dopt__meta">${availChip("free", lang)}</span>` +
            `<a class="citui-btn citui-btn--primary citui-btn--sm adm-dopt__pick" ` +
            `href="/admin?tab=webcim&amp;d=${encodeURIComponent(st.check.domain)}">${T(lang, "Ezt kérem")}</a></div>`
        : ""
    : "";

  return (
    `<div class="adm-dsteps"><span class="adm-dstep is-now">${T(lang, "1. Név")}</span>` +
    `<span class="adm-dstep">${T(lang, "2. Áttekintés")}</span>` +
    `<span class="adm-dstep">${T(lang, "3. Kész")}</span></div>` +
    `<div class="adm-card">${head(T(lang, "Válasszon nevet"))}` +
    `<p class="adm-lead">${T(lang, "A vendégei ezt a címet fogják beírni és látni a Google-ban.")}</p>` +
    failedBox +
    (d.currentHost
      ? `<div class="adm-dcurrent"><b>${esc(d.currentHost)}</b>` +
        `<span>${T(lang, "most ez a címe")}</span></div>`
      : "") +
    // A választás GET-tel megy a 2. lépésre (?d=<név>) — így a lépés megosztható,
    // frissíthető, és JS nélkül is működik (a rádió+submit natív viselkedés).
    `<form method="GET" action="/admin">` +
    `<input type="hidden" name="tab" value="webcim">` +
    restartIn +
    list +
    `</form>` +
    `<form method="GET" action="/admin" class="adm-down adm-blk">` +
    `<input type="hidden" name="tab" value="webcim">` +
    restartIn +
    `<div class="citui-field"><label class="citui-label" for="dcheck">${T(lang, "Vagy írja be a saját ötletét")}</label>` +
    `<div class="adm-down__row">` +
    `<input class="citui-input" id="dcheck" name="check" value="${esc(st.check?.input ?? "")}" ` +
    `placeholder="${esc(T(lang, "pl. sajatnev.hu"))}" autocapitalize="none" autocorrect="off">` +
    `<button class="citui-btn citui-btn--ghost" type="submit">${T(lang, "Ellenőrzés")}</button>` +
    `</div></div>${checkBox}</form>` +
    `<p class="citui-hint" style="margin-top:14px">` +
    `${
      // ADR-0109 ②/⑧: below the entry threshold we do not sell the name at all —
      // the honest line is the CONDITION, not a price the tenant cannot act on.
      d.eligible
        ? `<span data-dfee-line>${esc(domainFeeLine(
            d,
            lang,
            firstFree >= 0 ? (d.feeByDomain[d.suggestions[firstFree]!.domain] ?? null) : null,
            firstFree >= 0 ? (d.listFeeByDomain[d.suggestions[firstFree]!.domain] ?? null) : null,
          ))}</span>`
        : T(lang, "Saját cím legalább {min}/hó csomag mellé választható (kedvezmények nélkül számítva). Bővítse a csomagját, és a saját név is elérhetővé válik.", { min: esc(money(d.minPackageMonthly, d.currency)) })
    }</p>` +
    (d.eligible
      ? `<script>(function(){var l=document.querySelector("[data-dfee-line]");if(!l)return;` +
        `document.querySelectorAll("input[name=d][data-dline]").forEach(function(r){r.addEventListener("change",function(){if(r.checked)l.textContent=r.dataset.dline})})})();</script>`
      : "") +
    mockNote +
    `</div>`
  );
}

/** A „Webcím" fül saját stílusa — minden szín a dizájn-magból (ADR-0021 ①). */
/**
 * ADR-0108 „Forgalom" fül stílusa (kontraktus: design-refs/tenant-admin/traffic/).
 * A mondat a hangsúly, nem a számok — ezért a nagy kijelző-betű a mondaton ül, és a
 * bontás visszafogott sorokban jön. ⛔ Asztalin a bontás NEM rendeződik több oszlopba:
 * a méret-növelés nem terv (feedback_size_inflation_is_not_design).
 */
const TRAFFIC_STYLE =
  `<style>` +
  `.adm-pers{display:flex;gap:6px;margin:0 0 16px;flex-wrap:wrap}` +
  `.adm-per{font-size:.8rem;padding:7px 13px;border-radius:999px;text-decoration:none;` +
  `border:1px solid var(--citui-line-strong);color:var(--citui-ink)}` +
  `.adm-per.on{background:var(--citui-navy-900);border-color:var(--citui-navy-900);color:var(--citui-white);font-weight:600}` +
  `.adm-tbig{font-family:var(--citui-font-display);font-size:1.65rem;line-height:1.25;margin:0 0 12px}` +
  `.adm-tbig em{font-style:normal;color:var(--citui-cyan-500)}` +
  `.adm-trows{display:grid;gap:9px}` +
  `.adm-trow{display:flex;justify-content:space-between;align-items:baseline;gap:12px;` +
  `padding:11px 13px;border:1px solid var(--citui-line);border-radius:var(--citui-radius-sm)}` +
  `.adm-trow b{font-family:var(--citui-font-display);font-size:1.05rem}` +
  `.adm-blk .adm-trow{background:var(--citui-panel)}` +
  `.adm-thint{margin-top:14px;font-size:.8rem;color:var(--citui-muted);line-height:1.55}` +
  `.adm-tempty{border:1px dashed var(--citui-line-strong);border-radius:var(--citui-radius-sm);` +
  `padding:22px 16px;text-align:center}` +
  `.adm-tempty b{display:block;font-family:var(--citui-font-display);font-size:1.05rem;margin-bottom:6px}` +
  `.adm-tempty span{font-size:.85rem;color:var(--citui-muted);line-height:1.55}` +
  `</style>`;

const DOMAIN_STYLE =
  `<style>` +
  `.adm-dsteps{display:flex;gap:6px;margin:0 0 16px}` +
  `.adm-dstep{flex:1;text-align:center;font-size:.76rem;padding:8px 4px;border-radius:var(--citui-radius-sm);` +
  `background:var(--citui-surface-2);color:var(--citui-muted);border:1px solid var(--citui-line)}` +
  `.adm-dstep.is-now{background:var(--citui-navy-900);color:var(--citui-white);border-color:var(--citui-navy-900)}` +
  `.adm-dstep.is-done{color:var(--citui-ok);border-color:var(--citui-ok)}` +
  `.adm-dcurrent{display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:var(--citui-surface-2);` +
  `border:1px solid var(--citui-line);border-radius:var(--citui-radius);padding:12px 14px;margin:0 0 16px}` +
  `.adm-dcurrent b{font-family:var(--citui-font-display);overflow-wrap:anywhere}` +
  `.adm-dcurrent span{font-size:.85rem;color:var(--citui-muted)}` +
  `.adm-dlist{display:flex;flex-direction:column;gap:9px;margin:0 0 16px}` +
  `.adm-dopt{display:flex;align-items:center;gap:11px;padding:13px 14px;border:1.5px solid var(--citui-line);` +
  `border-radius:var(--citui-radius);background:var(--citui-panel);min-height:56px;flex-wrap:wrap;cursor:pointer;` +
  `transition:var(--citui-transition)}` +
  `.adm-dopt:hover{border-color:var(--citui-cyan-500)}` +
  `.adm-dopt:has(input:checked){border-color:var(--citui-cyan-500);` +
  `background:color-mix(in srgb, var(--citui-cyan-500) 7%, var(--citui-panel))}` +
  `.adm-dopt.is-off{opacity:.55;cursor:not-allowed}` +
  `.adm-dopt.is-off:hover{border-color:var(--citui-line)}` +
  `.adm-dopt input{width:20px;height:20px;flex:none;accent-color:var(--citui-cyan-500)}` +
  `.adm-dopt__name{font-family:var(--citui-font-display);font-size:1.02rem;flex:1;min-width:0;overflow-wrap:anywhere}` +
  `.adm-dopt__pick{margin-left:auto;flex:none}` +
  `.adm-dchip{font-size:.74rem;padding:3px 9px;border-radius:var(--citui-radius-pill);white-space:nowrap;` +
  `display:inline-flex;align-items:center;gap:4px;flex:none}` +
  `.adm-dchip--free{background:var(--citui-ok-soft);color:var(--citui-ok)}` +
  `.adm-dchip--taken{background:color-mix(in srgb, var(--citui-bad) 12%, transparent);color:var(--citui-bad)}` +
  `.adm-dchip--unknown{background:color-mix(in srgb, var(--citui-warn) 15%, transparent);color:var(--citui-warn)}` +
  `.adm-down{border-top:1px solid var(--citui-line);padding-top:15px;margin-top:4px}` +
  `.adm-down__row{display:flex;gap:8px}.adm-down__row .citui-input{flex:1;min-width:0}` +
  `.adm-down.adm-blk{border-top:0;padding-top:12px;margin-top:14px}.adm-down.adm-blk .citui-field{margin-bottom:0}` +
  `.adm-dmsg{margin-top:9px;font-size:.86rem;padding:9px 11px;border-radius:var(--citui-radius-sm)}` +
  `.adm-dmsg--bad{background:color-mix(in srgb, var(--citui-bad) 10%, transparent);color:var(--citui-bad)}` +
  `.adm-dterms{background:var(--citui-surface-2);border:1px solid var(--citui-line);` +
  `border-radius:var(--citui-radius);padding:14px 15px;margin:16px 0}` +
  `.adm-dterms dl{margin:0;display:grid;grid-template-columns:1fr auto;gap:9px 12px;font-size:.9rem}` +
  `.adm-dterms dt{color:var(--citui-muted)}` +
  `.adm-dterms dd{margin:0;text-align:right;font-family:var(--citui-font-display)}` +
  `.adm-dterms .adm-dtotal{border-top:1px solid var(--citui-line-strong);padding-top:9px;font-size:1.05rem}` +
  `.adm-dprog{display:flex;flex-direction:column;margin:6px 0 0}` +
  `.adm-dprog__row{display:flex;align-items:flex-start;gap:11px;padding:11px 0}` +
  `.adm-dprog__row+.adm-dprog__row{border-top:1px solid var(--citui-line)}` +
  `.adm-dprog__dot{width:22px;height:22px;border-radius:50%;flex:none;display:grid;place-items:center;` +
  `border:2px solid var(--citui-line-strong);background:var(--citui-panel);margin-top:1px}` +
  `.adm-dprog__row.is-done .adm-dprog__dot{background:var(--citui-ok);border-color:var(--citui-ok);color:var(--citui-white)}` +
  `.adm-dprog__row.is-now .adm-dprog__dot{border-color:var(--citui-cyan-500);` +
  `background:color-mix(in srgb, var(--citui-cyan-500) 20%, var(--citui-white))}` +
  `.adm-dprog__row strong{display:block;font-size:.95rem}` +
  `.adm-dprog__row span span{display:block;font-size:.82rem;color:var(--citui-muted);margin-top:2px}` +
  `.adm-dlive{display:flex;align-items:center;gap:9px;padding:13px 15px;border-radius:var(--citui-radius);` +
  `background:var(--citui-ok-soft);color:var(--citui-ok);font-size:.92rem;margin-top:14px}` +
  `.adm-dlive b{font-family:var(--citui-font-display);overflow-wrap:anywhere}` +
  // Keskeny nézet: a domain-név NE törjön szó közepén — a jelölő és a gomb csúszik a név alá.
  // A jelölő SAJÁT szélességét tartja; a full-width csak a burkolóra vonatkozik, különben
  // a chip háttere végignyúlna a soron (390px-en mérve).
  `.adm-dopt__meta{flex:none;display:flex}` +
  // ADR-0251 (approved A1): taken reads as neutral, not as an error; the source line,
  // the review's two columns, the guarantee timeline and the result boxes.
  `.adm-dchip--taken{background:var(--citui-surface-2);color:var(--citui-muted)}` +
  `.adm-dchip--unknown{color:var(--citui-ink)}` +
  `.adm-dterms dt.adm-dtotal{color:var(--citui-ink)}` +
  `.adm-dsrc{display:flex;gap:8px;align-items:flex-start;font-size:.84rem;color:var(--citui-muted);margin:0 0 14px}` +
  `.adm-dsrc svg{flex:none;margin-top:1px;color:var(--citui-ok)}` +
  `.adm-dmsg--info{background:var(--citui-surface-2);color:var(--citui-muted)}` +
  `.adm-dterms .adm-dtotal small{display:block;font-size:.76rem;font-weight:400;color:var(--citui-muted);font-family:var(--citui-font-text)}` +
  `.adm-dtwo{display:grid;gap:4px 24px;align-items:start}` +
  `@media (min-width:1000px){.adm-dtwo{grid-template-columns:1.15fr 1fr}.adm-dtwo .adm-dguar{margin-top:16px}}` +
  // Owner „B” 2026-10-21 (design-refs/console/domain/allapot-4-webcim-b.html): one sentence,
  // three phases, the timed step list beside it on a wide screen.
  `.adm-dbig{font-family:var(--citui-font-display);font-size:1.3rem;line-height:1.3;margin:2px 0 10px}` +
  `.adm-dphase{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:6px 0 14px}` +
  `.adm-dphase div{border-radius:var(--citui-radius-sm);padding:9px 8px;font-size:.8rem;text-align:center;` +
  `background:var(--citui-surface-2);color:var(--citui-muted);border:1px solid var(--citui-line)}` +
  `.adm-dphase b{display:block;font-size:.88rem;color:var(--citui-ink)}` +
  `.adm-dphase .is-done{background:var(--citui-ok-soft);color:var(--citui-ok);border-color:transparent}` +
  `.adm-dphase .is-done b{color:var(--citui-ok)}` +
  `.adm-dphase .is-now{border-color:var(--citui-cyan-500);background:color-mix(in srgb, var(--citui-cyan-500) 12%, var(--citui-panel))}` +
  `.adm-dphase .is-late{border-color:var(--citui-warn);background:color-mix(in srgb, var(--citui-warn) 13%, var(--citui-panel))}` +
  `.adm-dside{margin-top:14px}.adm-dside summary{cursor:pointer;font-size:.86rem;padding:8px 0}` +
  `.adm-dprog__row .adm-dtime{margin-left:auto;padding-left:10px;white-space:nowrap;font-family:var(--citui-font-display);font-size:.8rem;color:var(--citui-muted)}` +
  `.adm-dprog__row>span:nth-child(2){flex:1;min-width:0}` +
  `@media (min-width:1000px){.adm-dstat{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:22px;align-items:start}` +
  `.adm-dside{margin-top:0;border-left:1px solid var(--citui-line);padding-left:20px}.adm-dbig{font-size:1.5rem}}` +
  `.adm-dguar{border:1.5px solid var(--citui-ok);background:var(--citui-ok-soft);border-radius:var(--citui-radius);padding:14px 16px;margin:14px 0}` +
  `.adm-dguar h3{display:flex;gap:8px;align-items:center;margin:0 0 10px;font-size:1rem;font-family:var(--citui-font-display)}` +
  `.adm-dguar h3 svg{color:var(--citui-ok);flex:none}` +
  `.adm-dtl{list-style:none;margin:0;padding:0;counter-reset:dtl}` +
  `.adm-dtl li{position:relative;padding:0 0 10px 34px;font-size:.9rem;counter-increment:dtl}` +
  `.adm-dtl li::before{content:counter(dtl);position:absolute;left:0;top:-1px;width:24px;height:24px;border-radius:50%;` +
  `background:var(--citui-panel);border:1.5px solid var(--citui-ok);color:var(--citui-ok);font-weight:700;font-size:.8rem;display:grid;place-items:center}` +
  `.adm-dtl li b{display:block}.adm-dtl li span{color:var(--citui-muted)}` +
  `.adm-dlock{display:flex;gap:7px;align-items:center;justify-content:center;font-size:.82rem;color:var(--citui-muted);margin:10px 0 0;text-align:center}` +
  `.adm-dlock svg{flex:none}` +
  `.adm-dlock--note{margin-top:4px;font-size:.8rem}` +
  `.adm-dprog__row.is-fail .adm-dprog__dot{background:var(--citui-bad);border-color:var(--citui-bad);color:var(--citui-white)}` +
  `.adm-dres{border-radius:var(--citui-radius);padding:13px 15px;margin:12px 0;font-size:.92rem}` +
  `.adm-dres b{display:block;margin-bottom:3px}` +
  `.adm-dres--ok{background:var(--citui-ok-soft)}` +
  `.adm-dres--bad{background:color-mix(in srgb, var(--citui-bad) 10%, transparent)}` +
  `@media (max-width:430px){.adm-dopt__name{flex:1 1 auto}` +
  `.adm-dopt__meta{flex-basis:100%;margin-left:31px}.adm-dopt__pick{margin-left:31px}}` +
  `</style>`;

/** Admin sections — a real sidebar menu instead of one endless scroll (ADR-0034/0035). */
// A FUNCTION, not a const: the labels must be translated at RENDER time (the
// reader's language is only known then), and the T() calls must keep LITERAL
// source strings so the catalog extractor can see them (ADR-0067).
/** The admin's tabs. `group` drives the sidebar / drawer sections (ADR-0224 README ②):
 *  home (no label) · site „Az oldalam" · guests „Vendégek" · biz „Üzlet" · acct „Fiók". */
const TABS = (lang = "hu"): readonly { id: string; label: string; icon: string; group: string }[] => [
  { id: "attekintes", label: T(lang, "Áttekintés"), icon: "overview", group: "home" },
  // tervvaltas E (approved plan design-refs/console/tervvalto-admin, „3.A”): the site's plans,
  // switchable any time — first in „Az oldalam”.
  { id: "kinezet", label: T(lang, "Kinézet"), icon: "layout", group: "site" },
  { id: "szovegek", label: T(lang, "Szövegek"), icon: "texts", group: "site" },
  { id: "fotok", label: T(lang, "Fotók"), icon: "photos", group: "site" },
  // ADR-0241 (approved plan design-refs/tenant-admin/elerhetoseg, „B"): address, map pin,
  // phone and e-mail on their own tab — they are on the page with or without any module.
  { id: "elerhetoseg", label: T(lang, "Elérhetőség"), icon: "contact", group: "site" },
  { id: "modulok", label: T(lang, "Modulok"), icon: "modules", group: "site" },
  // Jóváhagyott terv 2026-09-06: a foglalási kérések SAJÁT felületet kapnak badge-dzsel —
  // a Modulok → Foglalás alá temetve nem látszottak (booking-luka triázs).
  { id: "foglalasok", label: T(lang, "Foglalások"), icon: "bookings", group: "guests" },
  { id: "uzenetek", label: T(lang, "Üzenetek"), icon: "mail", group: "guests" },
  // ADR-0078: a saját webcím önálló fül — a fizetési döntés külön képernyőt kap.
  { id: "webcim", label: T(lang, "Webcím"), icon: "domain", group: "biz" },
  // ADR-0108: a forgalom az ALAPCSOMAG része — saját fül, nem modul mögé rejtve.
  { id: "forgalom", label: T(lang, "Forgalom"), icon: "report", group: "biz" },
  // ADR-0084 (jóváhagyott terv): a bizonylatok és a kommunikáció két külön fül.
  // ⛔ A felirat „Dokumentumok" — tulajdonosi javítás: magyarul nem „Iratok".
  { id: "dokumentumok", label: T(lang, "Dokumentumok"), icon: "docs", group: "biz" },
  // ADR-0226 (jóváhagyott terv: design-refs/console/wallet, „B"): a mentett kártya
  // saját fület kap — látható, cserélhető, visszavonható; nem a Modulok alá bújtatva.
  // ADR-0224 csoport: „Üzlet" — a Dokumentumok mellé, ahova a pénz-ügyek tartoznak.
  { id: "penztarca", label: T(lang, "Pénztárca"), icon: "card", group: "biz" },
  { id: "fiok", label: T(lang, "Fiók"), icon: "account", group: "acct" },
  // ADR-0045: the searchable knowledge base is its own surface, not only per-section icons.
  { id: "sugo", label: T(lang, "Súgó"), icon: "help", group: "acct" },
];

/**
 * The page H1 for a tab. Usually the tab label, but the Dokumentumok tab carries
 * a longer heading than fits the nav (approved plan: nav "Dokumentumok", page
 * "Számlák és dokumentumok").
 */
function tabHeading(tab: string, lang: string): string {
  if (tab === "dokumentumok") return T(lang, "Számlák és dokumentumok");
  return TABS(lang).find((t) => t.id === tab)?.label ?? T(lang, "Áttekintés");
}

/** ADR-0224 ⑤ — what the Áttekintés widgets read. Loaded by the caller (public.ts);
 *  the KB shot feeds a fixture. */
export interface OverviewData {
  /** Unique non-bot visitors over the last 7 days. */
  readonly visitors7: number;
  /** Unique visitors per day, oldest → newest, 7 entries (the sparkline). */
  readonly visitsByDay: readonly number[];
  /**
   * ADR-0274 ①: the requests waiting for the owner's decision, most urgent first —
   * the strip at the top of the tab and one Teendők row each. Absent = no booking module.
   */
  readonly pendingBookings?: { readonly items: readonly InboxItem[]; readonly expireHours: number };
  /** The 3 latest messages, newest first. */
  readonly messages: readonly {
    readonly id: string;
    readonly subject: string;
    readonly sentAt: Date;
    readonly unread: boolean;
  }[];
}

/** „ma" / „tegnap" / a short date — the message widget's right column. */
function relDay(d: Date, lang: string, now: Date = new Date()): string {
  // The accommodation's calendar days (ADR-0290): on the UTC server a 00:30 message was "tegnap".
  const diff = isoDayDiff(isoDayIn(d, viewZone()), isoDayIn(now, viewZone()));
  if (diff <= 0) return T(lang, "ma");
  if (diff === 1) return T(lang, "tegnap");
  return new Intl.DateTimeFormat(dateLocale(lang), { month: "short", day: "numeric", timeZone: viewZone() }).format(d);
}

/** Overview (ADR-0224 ⑤): title · 3 widgets · cover showcase · to-do list · (phone) plan card. */
function overviewSection(
  content: NonNullable<AdminContent>,
  statusText: string,
  siteUrl: string | null,
  previewUrl: string | null,
  mv: TenantModuleView | null,
  lang = "hu",
  /** Paid-for modules with nothing on the live page — one to-do row each. */
  paidEmpty: readonly TenantModule[] = [],
  /** Only to price those rows the way the account is billed (annual vs monthly). */
  sub: SubscriptionAdminData | null = null,
  /** ADR-0208 ⑥.4 — incomplete, undeclared price lists (unitPriceStatus none|partial). */
  priceGaps: readonly PriceGap[] = [],
  /** The widgets' data; null renders the honest empty states. */
  ov: OverviewData | null = null,
  /** The phone's subscription card (README ④: at the bottom of the Áttekintés). */
  subSummary: SubscriptionSummary | null = null,
  now: Date = new Date(),
  /** ADR-0344 C2c — the LAPSED free trial (null otherwise): its paused site owes nothing. */
  lapsedTrial: TrialAdminState | null = null,
  /** A RUNNING free trial: nothing is paid, nothing is billed (Elek 2026-10-09, lelet 1). */
  trialActive = false,
  /**
   * ADR-0429 — the setup strip (src/server/setupWizardViews.ts). When present it OWNS the
   * module items (empty modules, price gaps, the intro text): the Teendők list keeps only the
   * non-module ones (booking requests, the fee, publication, the trial) — approved plan
   * design-refs/tenant-admin/modul-statusz README ①4.
   */
  setupStrip: string | null = null,
  /** tervvaltas E (contract ⑧): the running plan's number when there is another plan — the
   *  cover card's „Kinézet: N. terv” + „Másik terv”. Null: one plan, nothing to say. */
  lookN: number | null = null,
): string {
  const live = content.status === "live";
  // ⛔ ADR-0119 ① reaches THIS tab too, and until now it did not (measured
  // 2026-09-13, Elek FK-006a; re-measured on the rendered page 2026-09-14).
  // 'attekintes' is the tab a logging-in owner LANDS ON, and under a full freeze
  // it said: 0× the debt, 0× the amount, 0× a pay control — and a "Teendők" list
  // whose only open item read "Az oldal még nem publikus — a Citoviso élesíti,
  // amint minden készen áll". That is not a missing fact, it is the wrong one:
  // it hands the cause to US and leaves him nothing to do, on the one screen
  // where the only true answer is "pay, and it comes straight back" (§B.17).
  // ⚠️ The ADR-0119 ⑧ guard could not see it — it renders modulesSection() only.
  const suspended = content.status === "suspended";
  // The two numbers count DIFFERENT things and the label names both (Elek FK-002 GY1):
  // the modules LIVE on the site, and how many of them are billed (the running spine
  // rides in the base fee; a module cancelled for the period end is live but not
  // re-invoiced). ⛔ Elek2 #15: „live" used to be every ACTIVE row, the superseded
  // spine included — which does not render — so the header said 11 while the Modulok
  // tab said 10. Both now come from moduleCounts(), the one definition.
  const counted = mv ? moduleCounts(mv) : { listed: 0, live: 0, billed: 0 };
  const activeCount = counted.live;
  const billedActiveCount = counted.billed;
  const addr = siteUrl
    ? `<a href="${esc(siteUrl)}" target="_blank" rel="noopener" data-site-link>${esc(siteUrl.replace(/^https?:\/\//, ""))}</a>`
    : previewUrl
      ? `<a href="${esc(previewUrl)}" target="_blank" rel="noopener">${T(lang, "privát előnézet")}</a>`
      : `<span class="citui-hint">–</span>`;
  const tabName = (id: string) => TABS(lang).find((t) => t.id === id)?.label ?? id;
  /**
   * One to-do row. `tab` names WHERE it is done (the right column — the sentence no
   * longer carries a parenthesised link). The „Élesítés előtt" chip marks the open
   * rows that gate the go-live, and ONLY while the site is not live yet: on a live
   * site with demo photos the chip would claim a step the site has already passed.
   */
  const todoItem = (done: boolean, html: string, tab: string, gate = false) =>
    `<li class="${done ? "done" : "pending"}"><i class="adm-todo__st"></i><span>${html}</span>` +
    `<em class="adm-todo__m">${!done && gate && !live ? `<span class="adm-tag adm-tag--warn">${T(lang, "Élesítés előtt")}</span>` : ""}` +
    `<a href="/admin?tab=${tab}">${esc(tabName(tab))}</a></em></li>`;
  // ── APPROVED CONTRACT (paid-empty-a, owner ruling 2026-09-21) ────────────────
  // A module he PAYS for that shows the guest nothing gets its own row, with the
  // module name, what it costs, and one click to fill it.
  //
  // THE HOLE IT CLOSES (measured on the owner's own tenant the same day): he bought
  // pricing + poi + booking for 14 775 Ft; booking had content and rendered, the other
  // two were empty and therefore absent from the published HTML entirely — "Árak" and
  // "A környéken" each occurred 0 times on the live page. Every screen stayed silent:
  // the module list said "aktív", and this very list only ever discussed photos,
  // intro text and publication.
  //
  // ⛔ The sentence is per-module, not one generic line: "amíg nincs benne ár" and
  // "amíg nincs benne hely" tell him WHAT to type. Each is its own T() literal — a
  // lookup table indexed by id would be invisible to the i18n extractor (§B.18).
  const emptyNote = (id: string): string =>
    id === "pricing"
      ? T(lang, "Amíg nincs benne ár, a szakasz nem jelenik meg az oldalán.")
      : id === "poi"
        ? T(lang, "Amíg nincs benne hely, a szakasz nem jelenik meg az oldalán.")
        : id === "hours"
          ? T(lang, "Amíg nincs benne időpont, a szakasz nem jelenik meg az oldalán.")
          : id === "amenities"
            ? T(lang, "Amíg nincs benne szolgáltatás, a szakasz nem jelenik meg az oldalán.")
            : T(lang, "Amíg nincs benne szoba, a szakasz nem jelenik meg az oldalán.");
  const annualMult = annualMultiplier(sub);
  // The same preview URL the Modulok tab uses, so the two „Megnézem" buttons open
  // the same thing. Committed = what he actually owns; the focused module is his.
  const committedIds = mv ? mv.modules.filter((m) => m.active && !m.supersededBy).map((m) => m.id) : [];
  const paidEmptyRows = paidEmpty
    .map((m) => {
      // ⛔ The SAME predicate the Modulok tab runs before it offers „Beállítás".
      // Without it this button could point at a settings screen that does not
      // exist — a to-do whose only action is a dead end.
      const fill = hasSettingsScreen(m.id)
        ? `<a class="citui-btn citui-btn--primary citui-btn--sm" href="/admin?tab=modulok&m=${encodeURIComponent(m.id)}">${T(lang, "Kitöltöm")}</a>`
        : `<a class="citui-btn citui-btn--primary citui-btn--sm" href="/admin?tab=modulok">${T(lang, "Kitöltöm")}</a>`;
      const look =
        `<a class="citui-btn citui-btn--ghost citui-btn--sm" target="_blank" rel="noopener"` +
        ` href="/admin/modules/preview?on=${encodeURIComponent(committedIds.join(","))}#focus=${encodeURIComponent(m.id)}">` +
        `${T(lang, "Megnézem")}</a>`;
      return (
        `<li class="pending adm-todo__paid">` +
        `<i class="adm-todo__st"></i>` +
        `<span class="adm-todo__body">` +
        // ⛔ A modul neve is FORDUL: a felület minden más helye `T(lang, m.label)`-t ír
        // (modul-lista, előnézet, árazás). Fordítatlanul hagyva a lengyel tulaj
        // lefordított súgót olvasna lefordított modulnévvel, a képernyőn viszont magyar
        // nevet látna — ugyanarra a modulra két név. Az i18n-lint ezt nem látja: a
        // kulcs itt változó, nem literál (tudásbázis-őr verdikt, 2026-09-21).
        `<strong>${T(lang, "Töltse ki: {module}", { module: esc(T(lang, m.label)) })}</strong> ` +
        // ⛔ Trial (Elek 2026-10-09, lelet 1): he has paid nothing, so no price and no
        // „kifizette" — the module is on because the trial switched it on.
        // Elek P-3: after a purchase made DURING the trial the trial state is gone (converted),
        // but the modules the trial switched on are still not bought — the row says so.
        (trialActive || m.trialGrant
          ? `${T(lang, "— a próbában be van kapcsolva, de üres, ezért a vendég ma nem látja")}`
          : `<span class="adm-todo__price">${modulePriceForm(m.priceMonthly, false, annualMult, lang, mv?.currency ?? sub?.currency)}</span> ` +
            `${T(lang, "— kifizette, de üres, ezért a vendég ma nem látja")}`) +
        `<span class="adm-todo__note">${emptyNote(m.id)}</span>` +
        `<span class="adm-todo__acts">${fill}${look}</span>` +
        `</span></li>`
      );
    })
    .join("");
  // ── ADR-0208 ⑥.4 (approved plan price-on-request ③) ─────────────────────────
  // A unit with unpriced nights ahead, and no "nem adok meg árat" from the owner.
  // The paid-empty row above only fires when pricing has NOTHING; a partly priced
  // site (ADR-0197 ①: 28 000 Ft on one tab, nothing on the next) was silent here.
  // ⛔ The SAME predicate the Árazás card's state line and the weekly reminder read
  // (unitPriceStatus), so the three can never disagree about a unit.
  const priceGapRow = priceGaps.length
    ? `<li class="pending adm-todo__paid" data-todo="price-gap">` +
      `<i class="adm-todo__st"></i>` +
      `<span class="adm-todo__body">` +
      `<strong>${
        priceGaps.length === 1
          ? T(lang, "1 szobájának nincs ára")
          : T(lang, "{n} szobájának nincs ára", { n: priceGaps.length })
      }</strong> ${T(lang, "— a vendég ezekre nem lát árat, és árajánlatot kér")}` +
      `<ul class="adm-todo__list">${priceGaps
        .map(
          (g) =>
            `<li>${esc(g.name)} — ${
              g.status === "none"
                ? T(lang, "egyik éjszakára sincs ár")
                : T(lang, "az év egy részére nincs ár")
            }</li>`,
        )
        .join("")}</ul>` +
      `<span class="adm-todo__note">${T(lang, "Ha szándékosan nem ad meg árat, jelölje be az Árazás lapon — akkor ez a sor eltűnik, és emlékeztetőt sem küldünk.")}</span>` +
      `<span class="adm-todo__acts"><a class="citui-btn citui-btn--primary citui-btn--sm" href="/admin?tab=modulok&m=pricing">${T(lang, "Megadom az árakat")}</a></span>` +
      `</span></li>`
    : "";
  // ── ADR-0274 ① (FK-015, owner 2026-09-29): a request WAITING FOR A DECISION is a
  // to-do. Measured before: the new request stood only as a cut-off Üzenetek line,
  // the Teendők list said nothing about it. One row per request, most urgent first,
  // with the one action it needs; the strip at the top points here, because on a
  // phone this box sits below the cover photo, under the fold.
  const pendingItems = ov?.pendingBookings?.items ?? [];
  const pendingExpire = ov?.pendingBookings?.expireHours ?? 0;
  const pendingRows = pendingItems
    .map((r) => {
      const quote = !r.quotedTotal;
      const left = hoursLeft(r, pendingExpire);
      const nights = Math.max(1, Math.round((Date.parse(r.dateTo) - Date.parse(r.dateFrom)) / 86_400_000));
      const line = [
        `${formatDay(r.dateFrom, lang)} → ${formatDay(r.dateTo, lang)}`,
        T(lang, "{n} éj", { n: nights }),
        T(lang, "{n} fő", { n: r.guests }),
        r.quotedTotal ? formatAmount(r.quotedTotal, r.quotedCurrency ?? LEGACY_CURRENCY, lang) : "",
        r.unitName,
        left != null ? T(lang, "még {n} óra a válaszra", { n: left }) : "",
      ]
        .filter(Boolean)
        .join(" · ");
      const act = quote
        ? `<a class="citui-btn citui-btn--primary citui-btn--sm" href="/foglalas/${encodeURIComponent(r.token)}/ajanlat">${T(lang, "Ajánlatot küldök")}</a>`
        : `<a class="citui-btn citui-btn--primary citui-btn--sm" href="/admin?tab=foglalasok&k=${encodeURIComponent(r.token)}#kerelem">${T(lang, "Döntök")}</a>`;
      return (
        `<li class="pending adm-todo__paid" data-todo="booking-pending">` +
        `<i class="adm-todo__st"></i><span class="adm-todo__body">` +
        `<strong>${
          quote
            ? T(lang, "Árajánlatot vár: {name}", { name: esc(r.guestName) })
            : T(lang, "Döntésre vár: {name}", { name: esc(r.guestName) })
        }</strong>` +
        `<span class="adm-todo__note">${esc(line)}</span>` +
        `<span class="adm-todo__acts">${act}</span>` +
        `</span></li>`
      );
    })
    .join("");
  const soonest = pendingItems.length ? hoursLeft(pendingItems[0]!, pendingExpire) : null;
  const pendingStrip = pendingItems.length
    ? `<a class="adm-pendstrip" href="#teendok" data-pending-strip>${ic("alert", 18)}<span>` +
      `<b>${
        pendingItems.length === 1
          ? T(lang, "1 kérés vár az Ön döntésére")
          : T(lang, "{n} kérés vár az Ön döntésére", { n: pendingItems.length })
      }</b>` +
      `<span>${
        soonest != null
          ? T(lang, "A legsürgősebb {n} óra múlva lejár — lent, a Teendők között.", { n: soonest })
          : T(lang, "Lent, a Teendők között.")
      }</span></span></a>`
    : "";
  const introDone = Boolean(content.intro && content.intro.length > 40);
  // ADR-0429: with the setup strip, the module to-dos (empty modules, price gaps, intro) are the strip's.
  const todo =
    pendingRows +
    (setupStrip ? "" : paidEmptyRows + priceGapRow) +
    // No photo row (owner's ruling 2026-10-02): an „Élesítés előtt” to-do that only an
    // own upload could close made the declared photos look insufficient.
    (setupStrip
      ? ""
      : todoItem(
          introDone,
          introDone
            ? T(lang, "A bemutatkozó szövege kész")
            : `<strong>${T(lang, "Írja meg a bemutatkozó szöveget")}</strong>`,
          "szovegek",
          true,
        )) +
    (suspended && lapsedTrial
      ? // ADR-0344 C2c: a LAPSED TRIAL is paused, not in debt — „Rendezze a díjat" would
        // be false (a trial owes nothing). The row reuses the approved paused-block
        // wording (proba-admin-sav README §7) and its way out, „Megrendelem — fizetés".
        `<li class="pending" data-todo="trial-lapsed"><i class="adm-todo__st"></i><span>` +
        `<strong>${T(lang, "A honlapja szünetel — a próba {date} lejárt", { date: esc(formatDayShortWeekday(lapsedTrial.untilIso, lang)) })}</strong> ` +
        // ADR-0345: the kept data has a deadline — same sentence as the paused block, no open-ended promise.
        `${T(lang, "Nem terheltünk semmit, és kártyát sem kértünk.")} ` +
        (lapsedTrial.purgeWarned
          ? T(lang, "Ha nem folytatja, ezeket {date} véglegesen töröljük — erről levelet is küldtünk.", { date: esc(formatDayOn(lapsedTrial.purgeIso, lang)) })
          : T(lang, "Ha nem folytatja, ezeket {date} véglegesen töröljük — előtte levélben szólunk.", { date: esc(formatDayOn(lapsedTrial.purgeIso, lang)) })) +
        `</span>` +
        `<em class="adm-todo__m">${
          lapsedTrial.continueUrl ? `<a href="${esc(lapsedTrial.continueUrl)}">${T(lang, "Megrendelem — fizetés")}</a>` : ""
        }</em></li>`
      : todoItem(
          live,
          live
            ? T(lang, "Az oldala élő és nyilvános")
            : suspended
              ? // Action first, then cause, then the way back. The old sentence was
                // written for a site that has never been published yet — under a
                // freeze it was simply false, and false in OUR favour.
                `<strong>${T(lang, "Rendezze a díjat — a honlapja fel van függesztve")}</strong> ${T(lang, "— a vendégek most nem érik el. A befizetés után magától, azonnal visszakapcsol")}`
              : T(lang, "Az oldal még nem publikus — a Citoviso élesíti, amint minden készen áll"),
          suspended ? "modulok" : "webcim",
        ));
  const openCount =
    pendingItems.length +
    (setupStrip ? 0 : paidEmpty.length + (priceGaps.length ? 1 : 0)) + (introDone || setupStrip ? 0 : 1) + (live ? 0 : 1);
  // ── the three widgets (README ⑤) ────────────────────────────────────────────
  const statusTag =
    content.status === "live"
      ? "adm-tag--ok"
      : content.status === "suspended"
        ? "adm-tag--bad"
        : content.status === "provisioned"
          ? "adm-tag--info"
          : "adm-tag--mute";
  const wStatus =
    `<div class="adm-wc" data-widget="status"><div class="adm-wc__h">${ic("dot", 12)}${T(lang, "Állapot")}` +
    `<a class="adm-ib" href="/admin?tab=webcim" title="${T(lang, "Webcím")}">${ic("moreh", 14)}</a></div>` +
    `<div class="adm-wc__v"><span class="adm-tag ${statusTag}"><i></i>${esc(statusText)}</span></div>` +
    `<div class="adm-wc__s">${addr}</div>` +
    // Owner 2026-12-14: opening the own page must be obvious, not just the grey address line.
    (siteUrl || previewUrl
      ? `<a class="adm-btn adm-btn--p adm-wc__go" href="${esc((siteUrl ?? previewUrl)!)}" target="_blank" rel="noopener">${ic("external", 14)}${T(lang, "Megnézem az oldalt")}</a>`
      : "") +
    `</div>`;
  const series = ov?.visitsByDay ?? [];
  const max = Math.max(1, ...series);
  const spark = series.length
    ? `<div class="adm-spark" aria-hidden="true">${series
        .map((v) => `<i class="${v ? "" : "z"}" style="height:${Math.max(6, Math.round((v / max) * 100))}%"></i>`)
        .join("")}</div>`
    : "";
  const wVisits =
    `<div class="adm-wc" data-widget="visitors"><div class="adm-wc__h">${ic("report", 14)}${T(lang, "Látogatók · 7 nap")}` +
    `<a class="adm-ib" href="/admin?tab=forgalom" title="${T(lang, "Forgalom")}">${ic("moreh", 14)}</a></div>` +
    `<div class="adm-wc__v">${ov ? ov.visitors7 : "–"}</div><div class="adm-wc__s">${T(lang, "egyedi látogató, robotok nélkül")}</div>${spark}</div>`;
  const msgRows = (ov?.messages ?? [])
    .slice(0, 3)
    .map(
      (m) =>
        `<a class="adm-mrow${m.unread ? "" : " is-read"}" href="/admin?tab=uzenetek&open=${encodeURIComponent(m.id)}"><i></i>` +
        `<span>${esc(m.subject)}</span><em class="d">${esc(relDay(m.sentAt, lang, now))}</em></a>`,
    )
    .join("");
  const wMsgs =
    `<div class="adm-wc" data-widget="messages"><div class="adm-wc__h">${ic("mail", 14)}${T(lang, "Üzenetek")}` +
    `<a class="adm-ib" href="/admin?tab=uzenetek" title="${T(lang, "Üzenetek")}">${ic("moreh", 14)}</a></div>` +
    (msgRows || `<div class="adm-wc__empty">${T(lang, "Még nincs üzenet.")}</div>`) +
    `</div>`;
  // ── the cover showcase (README ⑤, from the Bento round) ─────────────────────
  const cover = content.photos?.[0];
  const own = content.usingOwnPhotos;
  const photoCount = content.photos?.length ?? 0;
  const showcase = cover
    ? `<div class="adm-covc" data-i="0" data-url="${esc(cover.url)}" data-alt="${esc(cover.alt)}" data-lb-single>` +
      `<img src="${esc(cover.url)}" alt="${esc(cover.alt)}" data-lb="0">` +
      `<span class="adm-covc__tag">${ic("starf", 12)}${own ? T(lang, "Saját nyitókép") : T(lang, "Bemutató nyitókép")}</span>` +
      `<span class="adm-covc__meta">${T(lang, "{n} kép", { n: photoCount })}</span>` +
      `<div class="adm-covc__b"><div>${lookN !== null ? overviewLookTag(lookN, lang) : ""}<b>${esc(content.name)}</b><span>${
        own
          ? T(lang, "A saját fotói láthatók az oldalán — így látja a vendég az oldal tetején.")
          : T(lang, "Ha szeretné, feltölthet saját képeket.")
      }${lookN !== null ? ` ${T(lang, "Bármikor válthat a másik tervre — a módosításai megmaradnak.")}` : ""}</span></div><div class="adm-covc__acts">` +
      (lookN !== null ? overviewLookButton(lang) : "") +
      `<a class="adm-btn adm-btn--sm" href="/admin?tab=fotok">${ic("photos", 14)}${T(lang, "Fotók kezelése")}</a>` +
      `<button type="button" class="adm-btn adm-btn--sm" data-lb="0">${ic("preview", 14)}${T(lang, "Nagyítás")}</button>` +
      `</div></div></div>`
    : "";
  return (
    `<section class="adm-ov">` +
    `<div class="adm-ph"><h1>${T(lang, "Áttekintés")}${helpLink("admin.overview", lang)}</h1>` +
    `<p>${T(lang, "Az oldala állapota egy képernyőn — ami teendő, az itt sorban áll.")}</p></div>` +
    pendingStrip +
    (setupStrip ?? "") +
    // E language (ADR-0397 ②): the widgets and the cover are one zone; the to-do list under it is a section.
    `<section class="adm-zone"><h2 class="adm-zone__h">${T(lang, "Egy pillantásra")}</h2>` +
    `<div class="adm-w">${wStatus}${wVisits}${wMsgs}</div>` +
    showcase +
    `</section>` +
    `<div class="adm-todobox" id="teendok"><div class="adm-todo__h">${T(lang, "Teendők")} <span class="cnt">${T(lang, "{n} nyitott", { n: openCount })}</span>` +
    `<span class="adm-sp"></span><span class="cnt">${
      billedActiveCount === activeCount || trialActive
        ? T(lang, "{n} modul", { n: activeCount })
        : T(lang, "{n} modul · {k} számlázott", { n: activeCount, k: billedActiveCount })
    }</span></div>` +
    `<ul class="adm-todo">${todo}</ul></div>` +
    subscriptionCard(subSummary, activeCount, lang, true, now) +
    `</section>`
  );
}

function textsSection(content: NonNullable<AdminContent>, lang = "hu"): string {
  const highlights = (content.highlights ?? []).join("\n");
  return (
    `<form method="POST" action="/admin/text" class="adm-card">` +
    `<div class="adm-card__head"><span class="adm-ico">${ic("texts")}</span><h2>${T(lang, "Szövegek")}</h2>${helpLink("admin.texts", lang)}</div>` +
    `<p class="adm-lead">${T(lang, "Ezek a szövegek jelennek meg az oldalán.")}</p>` +
    `<div class="adm-blk"><label class="citui-label adm-blk__h" for="name">${T(lang, "Vállalkozás neve")}</label>` +
    `<input class="citui-input" id="name" name="name" value="${esc(content.name)}"></div>` +
    `<div class="adm-blk"><label class="citui-label adm-blk__h" for="tagline">${T(lang, "Szlogen (rövid mondat a fejlécben)")}</label>` +
    `<input class="citui-input" id="tagline" name="tagline" value="${esc(content.tagline)}"></div>` +
    `<div class="adm-blk"><label class="citui-label adm-blk__h" for="intro">${T(lang, "Bemutatkozó szöveg")}</label>` +
    `<textarea class="citui-textarea" id="intro" name="intro" style="min-height:140px">${esc(content.intro)}</textarea></div>` +
    `<div class="adm-blk"><label class="citui-label adm-blk__h" for="highlights">${T(lang, "Kiemelések (soronként egy)")}</label>` +
    `<textarea class="citui-textarea" id="highlights" name="highlights" style="min-height:110px">${esc(highlights)}</textarea></div>` +
    `<button class="citui-btn citui-btn--primary" type="submit">${T(lang, "Mentés és frissítés")}</button>` +
    `</form>`
  );
}

/* ══ ADR-0084 — „Dokumentumok" fül ════════════════════════════════════════════
   Kontraktus: assets/design-refs/tenant-admin/dokumentumok-uzenetek-a-README.md.
   Szerver-oldali render, ZÉRÓ JavaScript: a szűrő és a kereső GET-paraméter, mint
   a Súgó fülé — így a no-JS ág is teljes, és a tulaj megoszthatja/könyvjelzőzheti
   a szűrt nézetet. */

/** A hónap/nap formátum a felhasználó nyelvén — sosem beégetett magyar alak. */
function fmtDate(d: Date, lang: string): string {
  return new Intl.DateTimeFormat(dateLocale(lang), {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    // PLATFORM calendar (ADR-0290): every caller is our billing — invoices, agreements,
    // the renewal day — and most pass a Postgres `date` (process-local midnight). Budapest
    // lies east of UTC, so such a value keeps its day; a zone WEST of UTC would print
    // the day before. Instants of the accommodation go through fmtDateTime.
    timeZone: APP_TZ,
  }).format(d);
}

/** Date WITH time — same-day system messages were indistinguishable without it
 *  (Elek FK-001 G2: two mails, one date, no order visible). */
function fmtDateTime(d: Date, lang: string): string {
  return new Intl.DateTimeFormat(dateLocale(lang), {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: viewZone(), // ADR-0290 — the accommodation's clock, not the server's (UTC on prod)
  }).format(d);
}

// ⛔ This used Intl's currency STYLE, which (a) renders EUR as "99 900 EUR" in
// hu-HU instead of the € we print everywhere else and (b) THROWS on a non-ISO
// code — and the configurator hands us those. text/money.ts handles both.
function fmtMoney(amount: number, currency: string, lang: string): string {
  // ADR-0450: invoice amounts are minor units (ADR-0443); for HUF this is formatMoney exactly.
  return formatMinor(amount, currency, lang);
}

/** Kereső + szűrő-chipek sávja. `chips` = [érték, felirat]; az aktív az `active`. */
function filterBar(
  baseUrl: string,
  searchPlaceholder: string,
  q: string,
  chips: readonly (readonly [string, string])[],
  active: string,
  extraParams: Record<string, string>,
  lang: string,
): string {
  const p = (over: Record<string, string>): string => {
    const sp = new URLSearchParams({ ...extraParams, ...over });
    for (const [k, v] of [...sp.entries()]) if (!v) sp.delete(k);
    const s = sp.toString();
    return `${baseUrl}${s ? `&${s}` : ""}`;
  };
  const hidden = Object.entries(extraParams)
    .filter(([, v]) => v)
    .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
    .join("");
  const dirty = Boolean(q) || active !== "mind";
  return (
    `<form class="adm-tools" method="GET" action="/admin">` +
    `<input type="hidden" name="tab" value="${esc(extraParams.tab ?? "")}">` +
    hidden +
    // aria-label, nem külön <span>: a látható duplikált felirat pont az, amit a
    // képernyőolvasó-címke elkerülni hivatott (a KB-screenshoton kétszer állt ott).
    `<span class="adm-search">${ic("zoom", 17)}` +
    `<input name="q" value="${esc(q)}" placeholder="${esc(searchPlaceholder)}" aria-label="${esc(searchPlaceholder)}"></span>` +
    chips
      .map(
        ([val, label]) =>
          `<a class="adm-fchip${val === active ? " is-active" : ""}" href="${esc(p({ f: val === "mind" ? "" : val, q }))}">${esc(label)}</a>`,
      )
      .join("") +
    (dirty
      ? `<a class="adm-clearf" href="${esc(p({ f: "", q: "" }))}">${T(lang, "Szűrés törlése")}</a>`
      : "") +
    `</form>`
  );
}

/** ADR-0110: what the „Jogi adatok" panel shows and edits. `missing` lists the
 *  statutory imprint fields we still do not hold — the panel says so out loud. */
export interface LegalAdminData {
  readonly who: TenantLegalIdentity;
  readonly missing: readonly string[];
  /** Links to the tenant's own published pages, when the site is public. */
  readonly privacyUrl?: string | null;
  readonly imprintUrl?: string | null;
  /** ORSZÁG-RÉTEG 3/7: the lodging country's mandatory local items (none for HU). */
  readonly local?: CountryLegalLocal;
  /** 3/10: the tax id just refused by its check digit (Hungarian source) and what was typed. */
  readonly taxIdError?: string | null;
  readonly taxIdTyped?: string;
}

export interface DocumentsAdminData {
  readonly invoices: readonly {
    readonly id: string;
    readonly invoiceNumber: string | null;
    readonly issuedAt: Date;
    readonly gross: number;
    readonly currency: string;
    readonly status: string;
    readonly vatTreatment: string | null;
    readonly hasPdf: boolean;
    readonly periodStart: Date | null;
    readonly periodEnd: Date | null;
    readonly year: string;
    /** Elek FK-001 E1: WHAT was billed — a stable key, localized by the view. */
    readonly itemKey: InvoiceItemKey;
    readonly itemPeriod: InvoiceItemPeriod;
  }[];
  readonly agreements: readonly {
    readonly key: string;
    readonly acceptedAt: Date;
    readonly year: string;
    readonly text: string | null;
    readonly facts: readonly { readonly key: string; readonly value: string }[];
    readonly currency?: string;
  }[];
  /** Which sub-list is open: 'szamlak' | 'szerzodesek'. */
  readonly sub: string;
  /** Year filter ('mind' = all) and the free-text query. */
  readonly year: string;
  readonly q: string;
  /** Next renewal day, when there is a subscription — shown in the summary strip. */
  readonly nextRenewal: Date | null;
  /**
   * Amit MOST kell kifizetni (kontraktus ⑦) — a `subscription.arrears` mért összege.
   * ⛔ `null`, ha nincs előfizetés, tehát a kérdés fel sem tehető: ilyenkor a cella
   * KIMARAD, nem írunk oda 0-t. Egy ki nem számolt nulla ugyanolyan állítás, mint egy
   * rossz szám (feedback_outage_is_not_a_finding).
   */
  readonly owed: number | null;
}

/** Címke egy szerződés-fajtához. A kulcs stabil, a felirat fordul (ADR-0036). */
function agreementTitle(key: string, lang: string): string {
  return key === "order"
    ? T(lang, "Megrendelés")
    : key === "terms"
      ? T(lang, "Általános Szerződési Feltételek")
      : key === "photo_rights"
        ? T(lang, "Fotó-jogi önnyilatkozat")
        : T(lang, "Elállási jog lemondása");
}

function agreementFactLabel(key: string, lang: string): string {
  return key === "billingPeriod"
    ? T(lang, "Fizetési ütem")
    : key === "price"
      ? T(lang, "Díj")
      : key === "domain"
        ? T(lang, "Webcím")
        : T(lang, "Hűségidő");
}

/** 3/10 (Elek HR: „monthly”, „975”, „1” on the contract card): the stored value in the reader's
 *  form — the period word, the price in the order's currency (minor units), the commitment in months. */
function agreementFactValue(key: string, value: string, currency: string | undefined, lang: string): string {
  if (key === "billingPeriod") return value === "annual" ? T(lang, "Éves") : value === "monthly" ? T(lang, "Havi") : value;
  if (key === "price" && /^\d+$/.test(value)) return formatMinor(Number(value), currency ?? LEGACY_CURRENCY, lang);
  if (key === "commitment" && /^\d+$/.test(value)) return T(lang, "{n} hónap", { n: Number(value) });
  return value;
}

/** Exported for scripts/admin-list-labels-check.mts: the guard measures the
 *  RENDERED list, because every FK-001 finding would have left a unit test
 *  green — the data existed, it just never reached the row. */
export function documentsSection(d: DocumentsAdminData, lang = "hu"): string {
  const base = "/admin?tab=dokumentumok";
  const subUrl = (s: string): string => `${base}&sub=${s}`;
  // Az évek AZ ADATBÓL jönnek — üres évre nem kínálunk gombot (a terv köti).
  const years = [...new Set([...d.invoices.map((i) => i.year), ...d.agreements.map((a) => a.year)])]
    .sort()
    .reverse();
  // Elek FK-001 E6: EGYETLEN évnyi adatnál a „Mind" és a „2026" ugyanazt a listát
  // adja — két gomb, egy eredmény. A szűrő csak akkor szűr, ha van mit szétválasztania,
  // ezért egy év alatt egyáltalán nem kérünk döntést a tulajtól. Ugyanaz az elv, mint
  // egy sorral feljebb (üres évre nincs gomb): a felirat abból származzon, amit a
  // predikátum tényleg el tud dönteni.
  const chips: (readonly [string, string])[] =
    years.length > 1 ? [["mind", T(lang, "Mind")], ...years.map((y) => [y, y] as const)] : [];
  // Ékezet- és kisbetű-érzéketlen keresés a KÖZÖS fold-szabállyal: a DB kollációja
  // `C`, ezért az SQL-oldali ILIKE az ékezetes nagybetűt NEM hajtaná kisbetűre
  // (mérve). Így a „szamla" is megtalálja a „számlá"-t — telefonon ékezet nélkül gépelnek.
  const term = d.q.trim();
  const matchInv = (i: DocumentsAdminData["invoices"][number]): boolean =>
    (d.year === "mind" || i.year === d.year) &&
    foldIncludes(
      [
        i.invoiceNumber ?? "",
        String(i.gross),
        i.vatTreatment ?? "",
        fmtDate(i.issuedAt, lang),
        i.periodStart ? fmtDate(i.periodStart, lang) : "",
        // The item name is now ON the row, so it must be searchable — otherwise
        // the visible word „többnyelvű" would find nothing, and the placeholder
        // would promise a field the predicate never reads.
        invoiceItemLabel(i.itemKey, i.itemPeriod, lang),
      ].join(" "),
      term,
    );
  const matchAgr = (a: DocumentsAdminData["agreements"][number]): boolean =>
    (d.year === "mind" || a.year === d.year) &&
    foldIncludes(
      [agreementTitle(a.key, lang), a.text ?? "", fmtDate(a.acceptedAt, lang)].join(" "),
      term,
    );

  const invHits = d.invoices.filter(matchInv);
  const agrHits = d.agreements.filter(matchAgr);
  const onInvoices = d.sub !== "szerzodesek";
  const hits = onInvoices ? invHits.length : agrHits.length;
  const otherHits = onInvoices ? agrHits.length : invHits.length;

  // Az összegző EGYÜTT MOZOG a szűrővel: szűrt nézetben a teljes összeg félrevezet.
  const issued = invHits.filter((i) => i.status === "issued");
  // ADR-0450: never add two currencies into one number (a tenant that moved region, or a
  // domain bought in EUR) — one total per currency, the newest invoice's currency first.
  const currency = viewCurrency(issued[0]?.currency);
  const totals = new Map<string, number>();
  for (const i of issued) totals.set(i.currency, (totals.get(i.currency) ?? 0) + i.gross);
  if (!totals.size) totals.set(currency, 0);
  const totalText = [...totals].map(([c, n]) => fmtMoney(n, c, lang)).join(" + ");
  const summary =
    // ── Elek FK-001 Z6: az összegző MEGNEVEZI MAGÁT (kontraktus ⑦) ────────────
    // A képernyő legnagyobb, legfeltűnőbb száma „Összesen 1 224 450 Ft" volt,
    // időszak és jelentés nélkül — a valaha KIÁLLÍTOTT számlák halmozott összege.
    // Egy tartozás-értesítők közül idetévedő tulaj ezt fizetendőnek olvassa, és a
    // legnagyobb szám a képernyőn ne az legyen, amit NEM kell kifizetnie.
    // ⛔ A „fizetendő" MÉRT adat (`subscription.arrears`), nem a számla-listából
    // következtetett nulla: ha nem tudjuk, nem írjuk ki (§B.17).
    // E language (ADR-0397 ⑤): the summary is the section's tonal block, its cells the fields on it.
    `<div class="adm-blk adm-blk--plain"><div class="adm-docsum">` +
    `<div><div class="l">${d.year === "mind" ? T(lang, "Kiállított számla") : T(lang, "{year}-ben", { year: d.year })}</div>` +
    `<div class="v">${T(lang, "{n} db", { n: issued.length })}</div></div>` +
    `<div><div class="l">${T(lang, "Eddig kifizetett")}</div><div class="v">${esc(totalText)}</div>` +
    `<div class="n">${T(lang, "a {n} kiállított számla összege — nem tartozás", { n: issued.length })}</div></div>` +
    (d.owed === null
      ? ""
      : `<div><div class="l">${T(lang, "Jelenleg fizetendő")}</div>` +
        `<div class="v">${esc(fmtMoney(d.owed, currency, lang))}</div>` +
        `<div class="n">${
          d.owed > 0
            ? T(lang, "rendezetlen díj — a honlapja emiatt felfüggesztésre kerülhet")
            : T(lang, "minden kiállított számla rendezve")
        }</div></div>`) +
    (d.nextRenewal
      ? `<div><div class="l">${T(lang, "Következő fordulónap")}</div><div class="v">${esc(fmtDate(d.nextRenewal, lang))}</div></div>`
      : "") +
    `</div></div>`;

  const tools = filterBar(
    base,
    T(lang, "Keresés: tétel, számlaszám, összeg, időszak…"),
    d.q,
    chips,
    d.year,
    { tab: "dokumentumok", sub: d.sub },
    lang,
  );

  const dirty = Boolean(term) || d.year !== "mind";
  const countLine = dirty
    ? `<p class="adm-cnt">${T(lang, "{n} találat", { n: hits })}` +
      (otherHits
        ? ` · ` +
          T(lang, "a {other} között további {n} találat", {
            other: `<a href="${esc(`${subUrl(onInvoices ? "szerzodesek" : "szamlak")}&q=${encodeURIComponent(d.q)}&f=${d.year === "mind" ? "" : d.year}`)}">${onInvoices ? T(lang, "Szerződések") : T(lang, "Számlák")}`,
            n: `${otherHits}</a>`,
          })
        : "") +
      `</p>`
    : "";

  const invoiceRows = invHits
    .map((i) => {
      // Elek FK-001 E1: WHAT was billed. 18 near-identical rows (number, date,
      // amount, „Kifizetve · AAM") were in fact TWO different products — 11 annual
      // subscriptions and 7 one-off multilingual fees — and the list said so
      // nowhere, while the ÜZENETEK tab happily described them.
      // Contract: assets/design-refs/tenant-admin/fk001-dokumentumok-uzenetek/.
      const item = invoiceItemLabel(i.itemKey, i.itemPeriod, lang);
      // A kiállítás napja ÉS az időszak kezdete rendszerint ugyanaz — kiírva
      // kétszer ott áll ugyanaz a dátum. Ilyenkor az IDŐSZAK a beszédesebb.
      const period =
        i.periodStart && i.periodEnd
          ? `${fmtDate(i.periodStart, lang)} – ${fmtDate(i.periodEnd, lang)}`
          : "";
      const issued =
        period && i.periodStart && fmtDate(i.periodStart, lang) === fmtDate(i.issuedAt, lang)
          ? ""
          : fmtDate(i.issuedAt, lang);
      const when = [issued, period].filter(Boolean).join(" · ");
      // A sikertelen számlázás NEM hiba a tenantnak: nincs bizonylat, tehát nincs
      // letöltés sem — de az összeg és a „folyamatban" állapot őszintén látszik.
      // ⚠️ CSAK a számmal NEM rendelkező sor „folyamatban": a sztornó ATTÓL MÉG
      // létező bizonylat (száma és PDF-je van), és a tenantnak látnia kell.
      if (i.status === "failed" || !i.invoiceNumber) {
        // The contract keeps the STATE as the headline here: this row has no
        // number, so „mi történik vele" outranks „mit vettem". The item name
        // moves into the muted line so the row still says what it is about.
        return (
          `<div class="adm-inv adm-inv--pending">` +
          `<span class="adm-inv__ico">${ic("clock", 20)}</span>` +
          // The contract keeps the STATE as the headline here: this row has no
          // number, so „mi történik vele" outranks „mit vettem". The item name
          // moves into the muted line, so the row still says what it is about.
          // Owner 2026-11-28 (HR live run): the row is PAID — „Számlázás folyamatban” read as „payment in
          // progress” (HR „Naplata u tijeku”), so the headline says the money is in and the document is coming.
          `<div class="adm-inv__t"><strong>${T(lang, "Fizetve — a számla készül")}</strong>` +
          `<span class="sub">${esc([item, when].filter(Boolean).join(" · "))}</span>` +
          `<span class="adm-chip2 adm-chip2--warn">${T(lang, "Még nincs bizonylat")}</span></div>` +
          `<div class="adm-inv__r"><div class="adm-inv__amt">${esc(fmtMoney(i.gross, i.currency, lang))}</div></div>` +
          `</div>`
        );
      }
      return (
        `<div class="adm-inv">` +
        `<span class="adm-inv__ico">${ic("docs", 20)}</span>` +
        // Owner ruling 2026-09-12: the ITEM is the headline, the number moves to
        // the muted line under it. The list then reads like a real document list
        // — WHAT it was, then which document and when. This deliberately
        // OVERRIDES the ADR-0084 README's „számlaszám · dátum…" ordering.
        `<div class="adm-inv__t"><strong>${esc(item)}</strong>` +
        `<span class="sub">${esc([i.invoiceNumber, when].filter(Boolean).join(" · "))}</span>` +
        `<span class="adm-chip2 adm-chip2--ok">${i.status === "storno" ? T(lang, "Sztornózva") : T(lang, "Kifizetve")}${i.vatTreatment === "aam" ? (lang === "hu" ? " · AAM" : ` · ${T(lang, "alanyi adómentes")}`) : ""}</span></div>` +
        `<div class="adm-inv__r"><div class="adm-inv__amt">${esc(fmtMoney(i.gross, i.currency, lang))}</div>` +
        // A PDF az ELSŐDLEGES művelet: a soron, egy koppintásra (a terv köti).
        (i.hasPdf
          ? `<a class="adm-dl" href="/admin/szamla/${esc(i.id)}.pdf">${ic("docs", 14)} ${T(lang, "PDF")}</a>`
          : "") +
        `</div></div>`
      );
    })
    .join("");

  const agreementCards = agrHits
    .map(
      (a) =>
        `<div class="adm-doc"><h3>${esc(agreementTitle(a.key, lang))}</h3>` +
        `<div class="meta">${T(lang, "{date}-án elfogadva", { date: esc(fmtDate(a.acceptedAt, lang)) })}</div>` +
        (a.facts.length
          ? `<dl>` +
            a.facts
              .map(
                (f) =>
                  `<dt>${esc(agreementFactLabel(f.key, lang))}</dt><dd>${esc(agreementFactValue(f.key, f.value, a.currency, lang))}</dd>`,
              )
              .join("") +
            `</dl>`
          : "") +
        (a.text ? `<div class="quote">„${esc(a.text)}"</div>` : "") +
        `</div>`,
    )
    .join("");

  // ⚠️ KÉT KÜLÖN üres állapot. A „Nincs a keresésnek megfelelő…" csak akkor IGAZ,
  // ha tényleg keresett. Ha egyáltalán nincs bizonylata, ez a mondat félrevezeti
  // („rosszul kerestem?"), holott nincs mit találni — az egyik a szűrőhöz küldi
  // vissza, a másik megnyugtatja. Az élő screenshoton bukott ki: számla nélküli
  // tenantnál keresés nélkül állt ott a „keresésnek megfelelő" szöveg.
  const nothingAtAll = onInvoices ? d.invoices.length === 0 : d.agreements.length === 0;
  const emptyMsg = onInvoices
    ? nothingAtAll
      ? `<div class="adm-empty">${T(lang, "Még nincs számlája.")}<br>${T(lang, "Az első számla az előfizetés megkezdésekor készül el, és itt jelenik meg — e-mailben is megküldjük.")}</div>`
      : `<div class="adm-empty">${T(lang, "Nincs a keresésnek megfelelő számla.")}<br>${T(lang, "Próbáljon más szót vagy másik évet.")}</div>`
    : nothingAtAll
      ? `<div class="adm-empty">${T(lang, "Még nincs elfogadott nyilatkozata.")}<br>${T(lang, "Itt jelennek meg, amint megrendeli a szolgáltatást.")}</div>`
      : `<div class="adm-empty">${T(lang, "Nincs a keresésnek megfelelő szerződés.")}<br>${T(lang, "Próbáljon más szót vagy másik évet.")}</div>`;
  // Üres listán a kereső és az összegző csak zaj — nincs mit szűrni, nincs mit összegezni.
  const maybeTools = nothingAtAll && !dirty ? "" : tools + countLine;

  const body = onInvoices
    ? (d.invoices.length ? summary : "") + maybeTools + (invoiceRows || emptyMsg)
    : `<p class="adm-lead">${T(lang, "Itt gyűjtjük össze, mihez járult hozzá és mikor. Ezeket nem tudja módosítani — a saját nyilvántartása és egy esetleges vita esetére őrizzük meg.")}</p>` +
      maybeTools +
      (agreementCards || emptyMsg);

  return (
    `<div class="adm-card">` +
    `<div class="adm-card__head"><span class="adm-ico">${ic("docs")}</span>` +
    `<h2>${T(lang, "Számlák és dokumentumok")}</h2>${helpLink("admin.documents", lang)}</div>` +
    `<div class="adm-subtabs">` +
    `<a class="${onInvoices ? "is-active" : ""}" href="${esc(subUrl("szamlak"))}">${T(lang, "Számlák")}</a>` +
    `<a class="${onInvoices ? "" : "is-active"}" href="${esc(subUrl("szerzodesek"))}">${T(lang, "Szerződések")}</a>` +
    `</div>` +
    body +
    `</div>`
  );
}

/* ══ ADR-0084 — „Üzenetek" fül ═══════════════════════════════════════════════ */

export interface MessagesAdminData {
  readonly messages: readonly {
    readonly id: string;
    readonly channel: "email" | "sms";
    /** Kontraktus ③: az előnézet-szabály KIND-függő (számlánál az ÖSSZEG áll ott). */
    readonly kind: MessageKind;
    readonly subject: string | null;
    readonly bodyText: string;
    readonly recipient: string;
    readonly attachmentName: string | null;
    readonly relatedKind: string | null;
    readonly relatedId: string | null;
    readonly sentAt: Date;
    readonly readAt: Date | null;
    /** Elek FK-001 Z1 — where this row stands in its state thread. */
    readonly thread: ThreadPosition;
  }[];
  /** Unread across the WHOLE mailbox — the nav badge's number, NOT the button's.
   *  ⚠️ Since 2026-09-13 the „Mind olvasott" button is driven by `unreadCount`
   *  (the unread rows IN SCOPE), because it now marks only what the list shows. */
  readonly unread: number;
  /** '' | 'mind' | MessageTopic — the „Miről szól" row. */
  readonly topic: string;
  /** '' | 'email' | 'sms' — the channel toggle. */
  readonly channel: string;
  /** The „Olvasatlan" toggle. */
  readonly unreadOnly: boolean;
  readonly q: string;
  /**
   * Which state threads the reader has opened (`?sz=` — comma separated keys).
   * Kontraktus ①: a szál csukva áll, de SEMMI nem tűnik el; ez a lista mondja meg,
   * melyik ügy lépései látszanak éppen.
   */
  readonly openThreads: readonly string[];
  /** `?olv=1` — a tömeges jelölés MEGERŐSÍTŐ lépése (kontraktus ⑤). */
  readonly confirmRead: boolean;
  /** Every message before filtering — the „/ N" of the count line. */
  readonly total: number;
  /** The numbers printed on the chips, each already reflecting the OTHER filters. */
  readonly mindCount: number;
  readonly topicCounts: Record<MessageTopic, number>;
  /** Elek FK-001 Z2: the channel toggles carry their number too — see messages.ts. */
  readonly channelCounts: Record<"email" | "sms", number>;
  readonly unreadCount: number;
  /** Which message is open (?open=<id>) — opening it also marks it read. */
  readonly openId: string | null;
}

/** Exported for scripts/admin-list-labels-check.mts — see documentsSection. */
export function messagesSection(m: MessagesAdminData, lang = "hu"): string {
  const base = "/admin?tab=uzenetek";
  // ── Elek FK-001 E2 → a TÉMA-SZŰRŐ (jóváhagyott „A" terv, 2026-09-13) ───────
  // Kontraktus: assets/design-refs/tenant-admin/uzenetek-tema-szuro/README.md.
  // A sáv KÉT SOR, mert két külön kérdés: „miről szól" (egymást kizáró témák) és
  // „szűkítés" (csatorna/olvasottság KAPCSOLÓK, amik a témával EGYÜTT hatnak).
  // A mai egyparaméteres f= ezt nem tudta kifejezni: az „Olvasatlan" kizárta a
  // többit, tehát „olvasatlan számlázás" megfogalmazhatatlan volt.
  const href = (over: Record<string, string>): string => {
    const sp = new URLSearchParams({
      tab: "uzenetek",
      t: m.topic === "mind" ? "" : m.topic,
      c: m.channel,
      u: m.unreadOnly ? "1" : "",
      q: m.q,
      // ⚠️ A kinyitott ÜGY is állapot: enélkül egy szál LÉPÉSÉRE kattintva a szál
      // becsukódna, és a tulaj elveszítené a helyét a listán.
      sz: m.openThreads.join(","),
      ...over,
    });
    for (const [k, v] of [...sp.entries()]) if (!v) sp.delete(k);
    return `/admin?${sp.toString()}`;
  };
  // A chip SZÁMA ugyanabból a predikátumból jön, ami a listát szűri (contract ③):
  // amit ígér, azt szállítja. Két külön számláló-ág = két igazság egy képernyőn.
  const chip = (label: string, active: boolean, url: string, n?: number): string =>
    `<a class="adm-fchip${active ? " is-active" : ""}" href="${esc(url)}"` +
    ` aria-pressed="${active ? "true" : "false"}">${esc(label)}` +
    (n === undefined ? "" : `<em>${esc(String(n))}</em>`) +
    `</a>`;

  const topicRow =
    `<div class="adm-frow"><span class="adm-flab">${T(lang, "Miről szól")}</span>` +
    chip(T(lang, "Mind"), m.topic === "" || m.topic === "mind", href({ t: "" }), m.mindCount) +
    MESSAGE_TOPICS.map((t) =>
      chip(messageTopicLabel(t, lang), m.topic === t, href({ t }), m.topicCounts[t]),
    ).join("") +
    `</div>`;
  // Kapcsolók: az aktívra kattintva KIKAPCSOL (nem zsákutca).
  // ⛔ Elek FK-001 Z2: a két csatorna-chipen NEM ÁLLT SZÁM, csak az „Olvasatlan"-on
  // és a téma-sor chipjein. Mérve: mind a 71 sor e-mail volt, tehát az „SMS" biztosan
  // üres listára vitt — de ezt a felület nem mondta meg előre, miközben a kártya
  // bevezetője „e-mailben és SMS-ben"-t ígér. A szám UGYANABBÓL a predikátumból jön,
  // mint a lista (contract ③): egy chip nem ígérhet mást, mint amit a kattintás ad.
  //
  // ⛔ HÁROM SOR, HÁROM KÉRDÉS (kontraktus ⑥). Az eddigi „Szűkítés" sor KÉT KÜLÖNBÖZŐ
  // FAJTÁT kevert: szállítási csatornát (E-mail/SMS) és olvasottsági állapotot —
  // az Elek Z2 ezt leletként jelentette. Ez MÓDOSÍTJA az ADR-0127 ② két soros
  // elrendezését; a tulaj a 2026-09-14-i körben a három soros tervet hagyta jóvá.
  const narrowRow =
    `<div class="adm-frow"><span class="adm-flab">${T(lang, "Hogyan jött")}</span>` +
    chip(T(lang, "E-mail"), m.channel === "email", href({ c: m.channel === "email" ? "" : "email" }), m.channelCounts.email) +
    chip(T(lang, "SMS"), m.channel === "sms", href({ c: m.channel === "sms" ? "" : "sms" }), m.channelCounts.sms) +
    `</div>` +
    `<div class="adm-frow"><span class="adm-flab">${T(lang, "Állapot")}</span>` +
    chip(T(lang, "Olvasatlan"), m.unreadOnly, href({ u: m.unreadOnly ? "" : "1" }), m.unreadCount) +
    `</div>`;

  const dirty = Boolean(m.q) || Boolean(m.channel) || m.unreadOnly || (m.topic !== "" && m.topic !== "mind");
  const tools =
    `<form class="adm-tools" method="GET" action="/admin">` +
    `<input type="hidden" name="tab" value="uzenetek">` +
    (m.topic && m.topic !== "mind" ? `<input type="hidden" name="t" value="${esc(m.topic)}">` : "") +
    (m.channel ? `<input type="hidden" name="c" value="${esc(m.channel)}">` : "") +
    (m.unreadOnly ? `<input type="hidden" name="u" value="1">` : "") +
    `<span class="adm-search">${ic("zoom", 17)}` +
    `<input name="q" value="${esc(m.q)}" placeholder="${esc(T(lang, "Keresés az üzenetek között…"))}"` +
    ` aria-label="${esc(T(lang, "Keresés az üzenetek között…"))}"></span>` +
    (dirty ? `<a class="adm-clearf" href="${esc(`${base}`)}">${T(lang, "Szűrés törlése")}</a>` : "") +
    `</form>` +
    topicRow +
    narrowRow;

  // ── A találat-sor MEGNEVEZI, mit szűrtünk (contract ④) ─────────────────────
  // Egy puszta szám nem mondja meg, mi maradt ki. A felsorolás UGYANABBÓL az
  // állapotból épül, amiből a szűrés — nem tud mást állítani, mint ami történt.
  const activeParts: string[] = [];
  if (m.topic && m.topic !== "mind" && isMessageTopic(m.topic)) {
    activeParts.push(T(lang, "téma: {x}", { x: messageTopicLabel(m.topic, lang) }));
  }
  if (m.channel) {
    activeParts.push(
      T(lang, "csatorna: {x}", { x: m.channel === "sms" ? T(lang, "SMS") : T(lang, "E-mail") }),
    );
  }
  if (m.unreadOnly) activeParts.push(T(lang, "csak olvasatlan"));
  if (m.q) activeParts.push(T(lang, "keresés: „{x}”", { x: m.q }));
  const countLine =
    `<div class="adm-cnt">` +
    esc(T(lang, "{n} / {total} üzenet", { n: m.messages.length, total: m.total })) +
    (activeParts.length ? esc(` — ${activeParts.join(" · ")}`) : "") +
    `</div>`;

  const renderRow = (x: MessagesAdminData["messages"][number]): string => {
    {
      const open = x.id === m.openId;
      // SMS-nek nincs tárgya — ilyenkor a törzs első sora a cím (nem hazudunk üres tárgyat).
      const title = x.subject ?? x.bodyText.split("\n")[0]!.slice(0, 90);
      // ── Elek FK-001 E3: a TARTALOM, nem a megszólítás ────────────────────
      // Eddig „a törzs első nem-üres sora" volt, az pedig a megszólítás: 19
      // számla-értesítő előnézete betűre azonos volt („Kedves Elek Teszt!").
      // A szabály a KÜLDŐ soraiból származik, nem szöveg-heurisztikából
      // (src/tenant/messagePreview.ts), és a címet nem ismétli meg.
      const preview = messagePreview(x, title, lang);
      // ⛔ A túlhaladott sor NEM olvasatlan (kontraktus ②): a rendszer által maga-
      // elavultnak nyilvánított értesítő nem teendő. UGYANAZ a predikátum, amiből a
      // bal menü jelvénye és az „Olvasatlan" chip száma jön — nem egy másolata.
      const unread = isUnread(x, x.thread);
      // A nyitó-link a TELJES szűrő-állapotot viszi tovább (ugyanaz a `href()`
      // építi, mint a chipeket) — különben egy üzenet megnyitása elejtené a
      // szűrést, és a tulaj a lista tetején találná magát.
      const rowHref = open ? href({ open: "" }) : href({ open: x.id });
      // ── Elek FK-001 Z2: the channel, IN WORDS ────────────────────────────
      // A 19px envelope and a 19px speech bubble are not an answer to "which
      // channel did this come on?" — measured, the owner had to use the filter
      // to find out, on a tab whose own intro promises „e-mailben és SMS-ben".
      const chanLabel = x.channel === "sms" ? T(lang, "SMS") : T(lang, "E-mail");
      // ── Elek FK-001 Z1: is this still the current word? ──────────────────
      // „Honlapja felfüggesztve" stood one row under „Honlapja újra elérhető",
      // with the account live and every invoice paid. The row now says which of
      // the two holds — and the superseded one NAMES its replacement, so the
      // reader can go and check instead of guessing (§B.17).
      const past = x.thread.supersededBy;
      const marks = past
        ? `<span class="adm-chip2 adm-chip2--past">${T(lang, "Túlhaladott")}</span>` +
          `<span class="adm-msg__sup">` +
          T(lang, "Felülírta: „{title}” · {when}", {
            title: esc(past.title),
            when: esc(fmtDateTime(past.sentAt, lang)),
          }) +
          `</span>`
        : x.thread.isLatestOfThread
          ? // ── Elek FK-006b HIBA-1: WHAT is it the latest of? ─────────────────
            // Two rows wore this badge at once (a booking request's head and the
            // dunning ladder's), both at 14:54. Neither claim was false, but the
            // badge named no set, so stacked in one list they read as a
            // contradiction. It now names its thread — and, mirroring the
            // „Felülírta: …" line under the superseded rows, says what it replaced.
            `<span class="adm-chip2 adm-chip2--ok">` +
            (x.thread.subject
              ? T(lang, "Ez a legfrissebb — {subject}", {
                  subject: esc(threadSubjectLabel(x.thread.subject, lang)),
                })
              : T(lang, "Ez a legfrissebb")) +
            `</span>` +
            (x.thread.supersedesTitle
              ? `<span class="adm-msg__sup">` +
                T(lang, "1 korábbi üzenetet ír felül: „{title}”", {
                  title: esc(x.thread.supersedesTitle),
                }) +
                `</span>`
              : x.thread.olderCount
                ? `<span class="adm-msg__sup">` +
                  T(lang, "{n} korábbi üzenetet ír felül", { n: x.thread.olderCount }) +
                  `</span>`
                : "")
          : "";
      return (
        `<div class="adm-msg${unread ? " is-unread" : ""}${past ? " is-past" : ""}` +
        `${x.thread.isLatestOfThread ? " is-current" : ""}" id="uz-${esc(x.id)}">` +
        `<a class="adm-msg__hd" href="${esc(rowHref)}#uz-${esc(x.id)}">` +
        `<span class="adm-msg__ch${x.channel === "sms" ? " adm-msg__ch--sms" : ""}">${ic(x.channel === "sms" ? "sms" : "mail", 19)}</span>` +
        `<span class="adm-msg__t"><strong>${esc(title)}</strong>` +
        `<span class="pv">${esc(preview.slice(0, 90))}</span>${marks}</span>` +
        `<span class="adm-msg__d">${esc(fmtDateTime(x.sentAt, lang))}` +
        `<span class="adm-msg__chan${x.channel === "sms" ? " adm-msg__chan--sms" : ""}">` +
        `${esc(chanLabel)}</span>` +
        // ── Elek FK-001 KK3: a sor MEGMONDJA, hogy megnyitható ──────────────
        // A 90 karakternél csonkolt előnézet mellett semmi nem jelezte, hogy a
        // kártya egyáltalán kattintható — a futás meg sem próbálta megnyitni.
        `<span class="adm-msg__more">${open ? T(lang, "Bezárom ▴") : T(lang, "Megnyitom ▾")}</span>` +
        `</span>` +
        `</a>` +
        (open
          ? `<div class="adm-msg__body">${messageBodyHtml(x.bodyText, lang)}` +
            `<div class="adm-msg__meta">` +
            (x.channel === "sms" ? T(lang, "SMS") : T(lang, "E-mail")) +
            ` · ${esc(x.recipient)} · ${esc(fmtDateTime(x.sentAt, lang))}` +
            (x.attachmentName
              ? `<br>${T(lang, "Melléklet:")} <b>${esc(x.attachmentName)}</b>`
              : "") +
            `</div>` +
            // A melléklet a Dokumentumok fülről tölthető le — egy bizonylat egy helyen.
            (x.attachmentName && x.relatedKind === "invoice" && x.relatedId
              ? `<a class="adm-dl" href="/admin/szamla/${esc(x.relatedId)}.pdf">${ic("docs", 14)} ${T(lang, "Melléklet letöltése")}</a>`
              : "") +
            `</div>`
          : "") +
        `</div>`
      );
    }
  };

  // ── AZ ÜGY A SOR, NEM A LEVÉL (kontraktus ①, tulaj-döntés 2026-09-14) ───────
  // Mérve (Elek FK-001 E1): a 71 soros lista 69%-a túlhaladott dunning-értesítő volt,
  // ugyanannak az EGY előfizetés-ügynek a lépései, 9 körben ismételve — 8817px, ≈9
  // képernyő. Egy állapot-szál mostantól EGY soron áll a mai állapotával; a korábbi
  // lépések nem tűnnek el, hanem egy megnevezett, kinyitható csoportba kerülnek.
  //
  // ⛔ A csoportosítás a `thread.key`-ből jön, amit a `messageThreads.ts` ad — a nézet
  // NEM ismétli meg a szálasítás szabályát (feedback_label_must_derive_from_predicate).
  // ⛔ A SZŰRÉS ÉS A KERESÉS ELŐBB FUT: a csukás csak a MEGJELENÍTÉS, nem a halmaz.
  // Ezért a találat-szám továbbra is ÜZENETET számol, nem sort — egy szűrő, ami
  // elrejtene egy találatot, pontosan az a hibaosztály, ami ezt a kört elindította.
  type Row = MessagesAdminData["messages"][number];
  type Entry = { head: Row; key: string | null; rest: Row[] };
  const entries: Entry[] = [];
  const byKey = new Map<string, Entry>();
  for (const x of m.messages) {
    const key = x.thread.key;
    if (!key) {
      entries.push({ head: x, key: null, rest: [] });
      continue;
    }
    const seen = byKey.get(key);
    // A lista időrendben csökkenő, tehát a szál ELSŐNEK látott tagja a legfrissebb.
    if (seen) seen.rest.push(x);
    else {
      const e: Entry = { head: x, key, rest: [] };
      byKey.set(key, e);
      entries.push(e);
    }
  }

  const rows = entries
    .map((e) => {
      if (!e.key || e.rest.length === 0) return renderRow(e.head);
      const expanded = m.openThreads.includes(e.key);
      // A nyitó a TELJES szűrő-állapotot viszi (ugyanaz a `href()`, mint a chipeknél).
      const toggle = href({
        sz: expanded
          ? m.openThreads.filter((k: string) => k !== e.key).join(",")
          : [...m.openThreads, e.key].join(","),
      });
      const subject = e.head.thread.subject
        ? threadSubjectLabel(e.head.thread.subject, lang)
        : T(lang, "ügy");
      return (
        `<div class="adm-thr${expanded ? " is-open" : ""}">` +
        renderRow(e.head) +
        `<a class="adm-thr__more" href="${esc(toggle)}#uz-${esc(e.head.id)}">` +
        (expanded
          // ⚠️ NINCS „A(z)": a gépi névelő-hack a vevőnek látható mezőben saját
          // lelet (Elek FK-006b ZAVAROS-3/4). A mondat ezért nem kezd névelővel.
          ? T(lang, "▴ Korábbi lépések elrejtése — {subject}", { subject: esc(subject) })
          : T(lang, "▾ Ugyanennek az ügynek a korábbi {n} lépése — {subject}", {
              n: e.rest.length,
              subject: esc(subject),
            })) +
        `</a>` +
        (expanded ? `<div class="adm-thr__steps">${e.rest.map(renderRow).join("")}</div>` : "") +
        `</div>`
      );
    })
    .join("");

  const empty = dirty
    ? `<div class="adm-empty">${T(lang, "Nincs a szűrésnek megfelelő üzenet.")}<br>${T(lang, "Próbáljon más szűrőt vagy keresőszót.")}</div>`
    : // ADR-0084 ③: a napló a bekapcsolás napjától él — ezt kimondjuk, nem úgy
      // teszünk, mintha sosem írtunk volna a tulajnak.
      `<div class="adm-empty">${T(lang, "Itt jelennek meg az értesítéseink — számla, fizetési emlékeztető, a honlapját érintő hírek.")}<br>` +
      `${T(lang, "Egyelőre nincs egy sem: a levelek gyűjtését most kapcsoltuk be, a korábbiak nem szerepelnek itt.")}</div>`;

  return (
    `<div class="adm-card">` +
    `<div class="adm-card__head"><span class="adm-ico">${ic("mail")}</span>` +
    `<h2>${T(lang, "Üzenetek")}</h2>${helpLink("admin.messages", lang)}</div>` +
    `<p class="adm-lead">${T(lang, "Minden értesítés, amit Önnek küldtünk — e-mailben és SMS-ben. Így akkor is megtalálja, ha a levél a levélszemétbe került.")}</p>` +
    // Üres postaládán a kereső csak zaj — ugyanaz a szabály, mint a Dokumentumoknál.
    // ⚠️ Szűrt üres találatnál a sáv VÉGIG LÁTSZIK (contract ⑦): különben nincs mit
    // visszakapcsolni, és a lap úgy nézne ki, mintha a postaláda lenne üres.
    // E language (ADR-0397 ⑤): the search and the three filter rows are one tonal block above the list.
    (m.total === 0 && !dirty ? "" : `<div class="adm-blk adm-blk--plain">${tools}</div>`) +
    (m.total === 0 && !dirty ? "" : countLine) +
    // ── A TÖMEGES JELÖLÉS IGE, ÉS MEGERŐSÍTÉST KÉR (kontraktus ⑤) ────────────
    // ⛔ A régi felirat („Mind olvasott (71)") ÁLLÍTÁS-alakú volt, ige nélkül,
    // közvetlenül az „Olvasatlan 71" SZŰRŐ mellett — ránézésre nem dönthető el,
    // hogy szűrő, kijelzés vagy visszavonhatatlan tömeges művelet (Elek Z4).
    //
    // ⛔ A SZÁM MINDKÉT ÁGON az `unreadCount`: ugyanaz, ami az „Olvasatlan" chipen
    // áll, és amit a `markAllMessagesRead()` ténylegesen billent. Korábban a
    // szűretlen ág a postaláda-szintű `unread`-et mondta — az a két szám azóta
    // SZERKEZETILEG ugyanaz (mindkettő a `projectMessages()` predikátumából jön),
    // tehát a külön ág már csak egy lehetőség lenne az elcsúszásra.
    //
    // A megerősítés JS NÉLKÜL működik: a gomb egy GET-link, ami ezt a lapot kéri
    // vissza `olv=1`-gyel, és CSAK a megerősítő dobozban áll POST. A natív
    // `confirm()` itt nem járható út — a felület stílustalan böngésző-ablakot
    // kapna (ugyanaz a lelet, mint a foglalás-lemondásnál).
    (m.unreadCount
      ? m.confirmRead
        ? `<div class="adm-confirm">` +
          // ⚠️ „ezt a {n} üzenetet" 1-nél „ezt a 1"-et adna. A számnév előtti magyar
          // névelő a kimondott alaktól függ (az 1, a 2, az 5, a 6…) — ez pontosan az
          // a gépi „a(z)" csapda, amit az Elek külön leletként jelentett. A mondat
          // ezért úgy épül, hogy a névelő NE a számhoz tapadjon.
          `<b>${esc(T(lang, "Megjelöli olvasottként a következő {n} üzenetet?", { n: m.unreadCount }))}</b><br>` +
          esc(
            dirty
              ? T(lang, "Csak a most szűrt listára hat — a többi olvasatlan marad.")
              : T(lang, "A teljes postaládára hat."),
          ) +
          ` ${esc(T(lang, "Ez nem törli őket, és később bármikor visszakereshetők."))}` +
          `<div class="adm-confirm__act">` +
          `<form method="POST" action="/admin/uzenetek/olvasott" style="margin:0">` +
          (m.topic && m.topic !== "mind" ? `<input type="hidden" name="t" value="${esc(m.topic)}">` : "") +
          (m.channel ? `<input type="hidden" name="c" value="${esc(m.channel)}">` : "") +
          (m.unreadOnly ? `<input type="hidden" name="u" value="1">` : "") +
          (m.q ? `<input type="hidden" name="q" value="${esc(m.q)}">` : "") +
          `<button class="citui-btn citui-btn--primary" type="submit">${T(lang, "Igen, megjelölöm")}</button>` +
          `</form>` +
          `<a class="citui-btn citui-btn--ghost" href="${esc(href({ olv: "" }))}">${T(lang, "Mégsem")}</a>` +
          `</div></div>`
        : `<p style="margin:-4px 0 12px">` +
          `<a class="citui-btn citui-btn--ghost" href="${esc(href({ olv: "1" }))}">` +
          esc(
            dirty
              ? T(lang, "Megjelölöm olvasottként a szűrt {n} üzenetet", { n: m.unreadCount })
              : T(lang, "Megjelölöm olvasottként — {n} üzenet", { n: m.unreadCount }),
          ) +
          `</a></p>`
      : "") +
    (rows || empty) +
    `</div>`
  );
}

/**
 * ADR-0110 — the legal data the accommodation PUBLISHES on its own imprint and
 * privacy notice.
 *
 * Seeded from the checkout buyer record, so an owner who never opens this panel
 * still publishes a correct imprint. What we cannot know (registry number, NTAK id)
 * is asked for here, and while a statutory field is missing the panel says so —
 * on the page itself the row reads "— nincs megadva —" instead of quietly
 * disappearing, so the gap is visible on both sides (ADR-0110 ⑥).
 */
// ── Pénztárca (ADR-0226, approved contract: design-refs/console/wallet/README.md) ──
// The stored card, VISIBLE and REPLACEABLE. Every sentence here is bound by the
// contract's numbered points; the README says which.

/** "VISA" / "MASTERCARD" for the card face — the brand as the gateway names it,
 *  uppercased; a mask-less mandate (pre-0076 token) gets no brand word. */
function walletBrandWord(brand: string | null): string {
  return brand ? brand.toUpperCase() : "";
}

function walletExp(m: number | null, y: number | null): string {
  return m && y ? `${String(m).padStart(2, "0")}/${y}` : "";
}

export function walletSection(
  w: WalletAdminData | null,
  sub: SubscriptionAdminData | null,
  flash: "ok" | "fail" | "err" | null,
  lang = "hu",
): string {
  // ADR-0450: every amount of the wallet is in the subscription's currency.
  const hufAmount = moneyIn(sub?.currency, lang);
  const head =
    `<div class="adm-card__head"><span class="adm-ico">${ic("card")}</span><h2>${T(lang, "Pénztárca")}</h2>${helpLink("admin.wallet", lang)}</div>`;
  // No subscription yet (site not paid/live): an honest empty state, not a half-working wallet.
  if (!w) {
    return (
      `<div class="adm-card">${head}` +
      `<p class="citui-hint">${T(lang, "A Pénztárca akkor jelenik meg, ha a honlapja már él és van előfizetése.")}</p></div>`
    );
  }
  const d = (iso: string): string => esc(fmtDate(new Date(`${iso}T12:00:00`), lang));
  const card = w.card;
  const maskKnown = !!card?.last4;
  // ── the round that just ended (contract ④: success / refused / nothing changed) ──
  const flashBox =
    flash === "ok"
      ? `<div class="adm-applied" role="status"><b>${T(lang, "Kész: a mentett kártya ezután {card}.", { card: esc(card ? `${walletBrandWord(card.brand)} ····${card.last4 ?? "????"}`.trim() : "") })}</b> ${T(lang, "A megerősítő {sum}-ot azonnal visszautaltuk — a bankja néhány napon, legfeljebb 30 napon belül jóváírja.", { sum: esc(hufAmount(w.verifyAmount)) })}</div>`
      : flash === "fail"
        ? `<div class="adm-applied" role="alert" style="background:color-mix(in srgb, var(--citui-bad) 10%, transparent);color:var(--citui-bad)"><b>${T(lang, "A bank elutasította a megerősítést.")}</b> ${T(lang, "A mentett kártya nem változott.")}</div>`
        : flash === "err"
          ? `<div class="adm-applied" role="alert" style="background:color-mix(in srgb, var(--citui-bad) 10%, transparent);color:var(--citui-bad)"><b>${T(lang, "A kártyacserét most nem tudtuk elindítani.")}</b> ${T(lang, "Semmi nem változott — próbálja meg később, vagy írjon nekünk.")}</div>`
          : "";
  // Elek P-4: a cancelled subscription closes at the period end — no charge, no pay link.
  const closing = Boolean(sub?.cancelAtPeriodEnd) && !w.frozen;
  // ── state pill (contract ③) ──
  // Elek P-4 follow-up (owner, 2026-10-14): „BEKAPCSOLVA” over „nem terhelünk” said two things.
  const pill = closing
    ? `<span class="adm-mand__pill adm-mand__pill--off" data-closing>${T(lang, "LEMONDVA — NEM TERHELÜNK")}</span>`
    : !card
    ? `<span class="adm-mand__pill adm-mand__pill--off">${T(lang, "NINCS MENTETT KÁRTYA")}</span>`
    : w.frozen
      ? `<span class="adm-mand__pill adm-mand__pill--off">${T(lang, "A TERHELÉS NEM SIKERÜLT")}</span>`
      : w.expiring
        ? `<span class="adm-mand__pill adm-mand__pill--warn">${T(lang, "LEJÁR: {exp}", { exp: esc(walletExp(card.expMonth, card.expYear)) })}</span>`
        : `<span class="adm-mand__pill adm-mand__pill--on">${T(lang, "AUTOMATIKUS TERHELÉS BEKAPCSOLVA")}</span>`;
  // ── the card face (contract ②) ──
  const face = card
    ? `<div class="adm-wal__face${/master/i.test(card.brand ?? "") ? " adm-wal__face--mc" : ""}">` +
      `<span class="adm-wal__chip" aria-hidden="true"></span>` +
      `<div class="adm-wal__brand">${esc(walletBrandWord(card.brand)) || T(lang, "MENTETT KÁRTYA")}</div>` +
      `<div class="adm-wal__num">${maskKnown ? `···· ···· ···· ${esc(card.last4!)}` : "···· ···· ···· ····"}</div>` +
      `<div class="adm-wal__foot"><span>${maskKnown && walletExp(card.expMonth, card.expYear) ? T(lang, "Lejárat: {exp}", { exp: esc(walletExp(card.expMonth, card.expYear)) }) : ""}</span>` +
      `<span>${T(lang, "Mentve: {date}", { date: d(card.savedOn) })}</span></div></div>`
    : `<div class="adm-wal__face adm-wal__face--none">` +
      `<div class="adm-wal__brand">${T(lang, "NINCS MENTETT KÁRTYA")}</div>` +
      `<div class="adm-wal__none">${T(lang, "A díjakat fizetési linkkel, e-mailből tudja rendezni.")}</div></div>`;
  // ── what the state MEANS (contract ③ + the mask-less honesty of ②) ──
  const meaning = closing
    ? `<p class="adm-wal__hint" data-closing>${T(lang, "Az előfizetését lemondta: {date} napján zárul. Nem terhelünk, és fizetési linket sem küldünk.", { date: d(w.nextChargeOn) })}</p>`
    : !card
    ? `<p class="adm-wal__hint">${T(lang, "A fordulónapon fizetési linket küldünk e-mailben, amit Önnek kell kiegyenlítenie. A díjfizetési kötelezettség változatlan.")}</p>`
    : (w.frozen
        ? `<p class="adm-wal__hint adm-wal__hint--bad">${T(lang, "A mentett kártyáról nem sikerült levonni a díjat, ezért a terhelés leállt. A díj rendezése a Modulok fülön történik; egy másik kártya megadása itt lehetséges.")} <a href="/admin?tab=modulok">${T(lang, "A díj rendezése →")}</a></p>`
        : w.expiring
          ? `<p class="adm-wal__hint adm-wal__hint--warn"><b>${T(lang, "A kártya a következő terhelés előtt lejár.")}</b> ${T(lang, "Ha nem cseréli, a fordulónapon fizetési linket kap e-mailben.")}</p>`
          : "") +
      (!maskKnown
        ? `<p class="adm-wal__hint">${T(lang, "A kártya mentve van; az utolsó 4 számjegy és a lejárat a következő terheléskor jelenik meg itt.")}</p>`
        : "");
  // ── actions (contract ④ + ⑥) — ONE way to get a card in: through the 3DS round ──
  const changeBtn = w.canChangeCard
    ? `<button class="citui-btn citui-btn--primary adm-wal__btn" type="button" data-wal-change>${card ? T(lang, "Kártya cseréje") : T(lang, "Kártya megadása")}</button>`
    : "";
  const revokeBtn = card
    ? `<button class="adm-mand__btn" type="button" data-mand-revoke>${T(lang, "Megbízás visszavonása")}</button>`
    : "";
  const acts = `<div class="adm-wal__acts">${changeBtn}${revokeBtn}</div>`;
  const storedNote = card
    ? `<p class="adm-wal__hint">${T(lang, "A kártyaadatokat a Barion tárolja, mi csak az utolsó 4 számjegyet és a lejáratot látjuk.")}</p>`
    : `<p class="adm-wal__hint">${T(lang, "A megadás egy bankkártyás megerősítéssel jár (a bank kéri, nem mi). Utána a díjak újra magától mennek.")}</p>`;
  // ── former cards ──
  const history = w.history.length
    ? `<details class="adm-wal__hist"><summary>${T(lang, "Korábbi kártyák ({n})", { n: String(w.history.length) })}</summary><ul>` +
      w.history
        .map((h) => {
          const name = `${walletBrandWord(h.brand)} ····${h.last4 ?? "????"}`.trim();
          return `<li>${esc(name)} — ${T(lang, "mentve {saved}", { saved: d(h.savedOn) })}, ${
            h.reason === "revoked"
              ? T(lang, "visszavonva {date}", { date: d(h.endedOn) })
              : T(lang, "cserélve {date}", { date: d(h.endedOn) })
          }</li>`;
        })
        .join("") +
      `</ul></details>`
    : "";
  // ── right column: next charge (ONE source for the amount: sub.nextChargeTotal — the
  //    cycle's sum, not the monthly rate: Elek3 K2, an annual plan read 9 890 Ft) + charges ──
  const nextVal = card
    ? sub
      ? `${d(w.nextChargeOn)} · ${esc(hufAmount(sub.nextChargeTotal))}`
      : d(w.nextChargeOn)
    : `${d(w.nextChargeOn)} · ${T(lang, "fizetési link e-mailben")}`;
  const next =
    `<div class="adm-sub__cell"><div class="adm-sub__l">${T(lang, "Következő terhelés")}</div>` +
    `<div class="adm-sub__v adm-sub__v--date">${closing ? T(lang, "nincs") : nextVal}</div></div>` +
    (closing ? "" : `<p class="adm-wal__hint">${T(lang, "A terhelés előtt 3 nappal e-mailt küldünk. A díj a csomagja szerint változhat.")}</p>`) +
    // Elek K4: the own domain is package content now — its fee starts with a downgrade.
    (sub?.domainInPackage
      ? `<p class="adm-wal__hint" data-domain-pkg>${T(lang, "A saját cím a választott csomag része, ezért nincs külön havidíja; ha később kisebb csomagra vált, a díja {price}/hó.", { price: esc(hufAmount(sub.domainInPackage.outsideMonthly)) })}</p>`
      : "");
  const rows = w.charges
    .map((c) => {
      const key = invoiceItemKey(c.orderKind);
      const label = invoiceItemLabel(key, invoiceItemPeriod(key, c.billingPeriod), lang);
      return (
        `<tr><td>${d(c.on)}<br><span class="adm-wal__sub">${esc(label)}</span></td>` +
        `<td class="adm-wal__r adm-wal__num2">${esc(hufAmount(c.amount))}</td>` +
        `<td class="adm-wal__r"><span class="${c.status === "paid" ? "adm-wal__ok" : "adm-wal__bad"}">${c.status === "paid" ? T(lang, "sikeres") : T(lang, "elutasítva")}</span></td></tr>`
      );
    })
    .join("");
  const table =
    // Elek P-6: with no card on file the list is the whole payment history — named so.
    `<table class="adm-wal__tbl"><thead><tr><th>${card ? T(lang, "Terhelések ezen a kártyán") : T(lang, "Korábbi fizetések")}</th>` +
    `<th class="adm-wal__r">${T(lang, "Összeg")}</th><th class="adm-wal__r">${T(lang, "Állapot")}</th></tr></thead>` +
    `<tbody>${rows || `<tr><td colspan="3" class="adm-wal__sub">${card ? T(lang, "Még nem volt terhelés.") : T(lang, "Még nem volt fizetés.")}</td></tr>`}</tbody></table>`;
  // ── dialogs (contract ④ / ⑥). Forms live OUTSIDE the dialogs' markup and are
  //    referenced by id, so the no-JS path still posts. ──
  const changeDialog = w.canChangeCard
    ? `<div class="adm-mdlveil" data-wal-veil hidden></div>` +
      `<div class="adm-mdl" role="dialog" aria-modal="true" aria-labelledby="adm-wal-t" data-wal-modal hidden>` +
      `<h3 id="adm-wal-t">${card ? T(lang, "Kártya cseréje") : T(lang, "Kártya megadása")}</h3>` +
      `<p class="adm-fc__note">${T(lang, "Az új kártyát a fizetési szolgáltató (Barion) oldalán adja meg — a kártyaadatokat mi nem látjuk és nem tároljuk.")}</p>` +
      // Contract ⑤: the price of the verification, TRUE to what the gateway does
      // (a Reservation hold that the webhook releases with FinishReservation 0).
      `<div class="adm-wal__gw"><b>${T(lang, "Mi történik:")}</b> ${T(lang, "a bank egy egyszeri megerősítést kér (SMS / banki alkalmazás). A megerősítéshez {sum}-ot terhelünk a kártyán, és azonnal vissza is utaljuk — a visszatérítés a bankjától függően néhány nap, legfeljebb 30 nap alatt jelenik meg. Ezután minden díjat az új kártyáról vonunk, a régit töröljük.", { sum: esc(hufAmount(w.verifyAmount)) })}</div>` +
      `<button class="adm-mdl__keep" type="submit" form="adm-wal-change">${T(lang, "Tovább a bankkártyás megerősítéshez")}</button>` +
      `<button class="adm-mdl__ghost" type="button" data-wal-keep>${T(lang, "Mégsem")}</button>` +
      `</div>` +
      `<form id="adm-wal-change" method="POST" action="/admin/wallet/change-card"></form>`
    : "";
  const revokeDialog = card
    ? `<div class="adm-mdlveil" data-mand-veil hidden></div>` +
      `<div class="adm-mdl" role="dialog" aria-modal="true" aria-labelledby="adm-mand-t" data-mand-modal hidden>` +
      `<h3 id="adm-mand-t">${T(lang, "Biztosan visszavonja az automatikus terhelést?")}</h3>` +
      `<ul>` +
      (closing
        ? `<li>${T(lang, "Az előfizetését lemondta: {date} napján zárul. Nem terhelünk, és fizetési linket sem küldünk.", { date: d(w.nextChargeOn) })}</li>`
        : `<li>${T(lang, "Ezután Önnek kell fizetnie minden fordulónapon, a kiküldött fizetési linkkel.")}</li>` +
          `<li>${T(lang, "Ha a díj nem érkezik be, emlékeztetőket küldünk, és a fordulónap után 10 nappal a honlapot átmenetileg felfüggesztjük.")}</li>`) +
      `<li>${T(lang, "A visszavonás nem szünteti meg a fizetési kötelezettséget, és nem mondja le az előfizetést.")}</li>` +
      // Contract ⑥: the fourth point names the REAL way back (the wallet's own button).
      `<li>${T(lang, "A visszakapcsolás nem egy kattintás: a bankkártyás megerősítés miatt új kártya-megadás kell (a „Kártya megadása” gombbal).")}</li>` +
      `</ul>` +
      `<button class="adm-mdl__keep" type="button" data-mand-keep>${T(lang, "Mégsem — marad az automatikus fizetés")}</button>` +
      `<button class="adm-mdl__go" type="submit" form="adm-mand-off">${T(lang, "Igen, visszavonom a megbízást")}</button>` +
      `</div>` +
      `<form id="adm-mand-off" method="POST" action="/admin/subscription/auto-charge-off"><input type="hidden" name="back" value="penztarca"></form>`
    : "";
  const js =
    `<script>(function(){` +
    `function wire(mSel,vSel,bSel,kSel){var m=document.querySelector(mSel),v=document.querySelector(vSel);if(!m||!v)return;` +
    `var bs=document.querySelectorAll(bSel);if(!bs.length)return;var last=null;` +
    `function open(){m.hidden=false;v.hidden=false;var k=m.querySelector(kSel);if(k)k.focus();}` +
    `function close(){m.hidden=true;v.hidden=true;if(last)last.focus();}` +
    `bs.forEach(function(b){b.addEventListener("click",function(){last=b;open();});});` +
    `v.addEventListener("click",close);var k=m.querySelector(kSel);if(k)k.addEventListener("click",close);` +
    `document.addEventListener("keydown",function(e){if(e.key==="Escape"&&!m.hidden)close();});}` +
    `wire("[data-wal-modal]","[data-wal-veil]","[data-wal-change]","[data-wal-keep]");` +
    `wire("[data-mand-modal]","[data-mand-veil]","[data-mand-revoke]","[data-mand-keep]");` +
    `})();</script>`;
  return (
    `<div class="adm-card">${head}${flashBox}` +
    `<div class="adm-wal__two">` +
    `<div>${face}<div class="adm-wal__pill">${pill}</div>${meaning}${acts}${storedNote}${history}</div>` +
    `<div>${next}${table}</div>` +
    `</div></div>` +
    changeDialog +
    revokeDialog +
    js
  );
}

export function legalSection(legal: LegalAdminData, lang = "hu"): string {
  const field = (
    id: string,
    label: string,
    value: string | null,
    hint?: string,
  ): string =>
    `<div class="citui-field"><label class="citui-label" for="lg_${id}">${esc(label)}</label>` +
    `<input class="citui-input" id="lg_${id}" name="${id}" value="${esc(value ?? "")}" maxlength="200">` +
    (hint ? `<p class="citui-hint" style="margin:4px 0 0">${esc(hint)}</p>` : "") +
    `</div>`;

  const warning = legal.missing.length
    ? // adm-banner--warn is the admin's OWN warning banner. A first pass invented a
      // `citui-note--warn` that exists in no stylesheet, so the warning rendered as
      // plain text — caught by looking at the generated KB screenshot, not by tsc.
      `<div class="adm-banner adm-banner--warn" style="margin-bottom:14px">` +
      `<strong>${T(lang, "Hiányzó kötelező adat")}:</strong> ${esc(legal.missing.map((m) => legalTextForLang(lang, m)).join(", "))}. ` +
      T(
        lang,
        "Ezek a sorok addig „— nincs megadva —” felirattal jelennek meg a honlapja impresszumában. Az elektronikus kereskedelemről szóló törvény kötelezővé teszi őket.",
      ) +
      `</div>`
    : "";

  return (
    `<div class="adm-card" id="jogi-adatok">` +
    `<div class="adm-card__head"><span class="adm-ico">${ic("docs")}</span>` +
    `<h2>${T(lang, "Jogi adatok")}</h2>${helpLink("admin.legal", lang)}</div>` +
    `<p class="adm-lead">${T(lang, "Ezek az adatok jelennek meg a honlapja Impresszum és Adatkezelési tájékoztató oldalán. A megrendeléskor megadott adatokból töltöttük ki előre — ha eltér, itt javíthatja.")}</p>` +
    warning +
    `<form method="POST" action="/admin/legal" class="adm-blk">` +
    field("legal_name", T(lang, "Név vagy cégnév"), legal.who.legalName) +
    field("address", T(lang, "Székhely (irányítószám, település, utca, házszám)"), legal.who.address) +
    field(
      "tax_number",
      legal.local?.taxIdLabel ? legalTextForLang(lang, legal.local.taxIdLabel) : T(lang, "Adószám"),
      legal.taxIdError ? (legal.taxIdTyped ?? "") : legal.who.taxNumber,
    ) +
    (legal.taxIdError
      ? `<p class="adm-banner adm-banner--warn" role="alert" style="margin:-6px 0 12px">${esc(legal.taxIdError)} ${T(lang, "A többi adatot elmentettük; ezt a mezőt nem.")}</p>`
      : "") +
    field(
      "reg_number",
      T(lang, "Nyilvántartási szám"),
      legal.who.regNumber,
      T(lang, "Cégjegyzékszám, vagy egyéni vállalkozói nyilvántartási szám."),
    ) +
    (legal.local?.ntak === false
      ? ""
      : field(
          "ntak_id",
          T(lang, "Szálláshely-azonosító (NTAK)"),
          legal.who.ntakId,
          T(lang, "Nem kötelező az impresszumhoz, de a vendégek bizalmát erősíti."),
        )) +
    // ORSZÁG-RÉTEG 3/7: the country's own registry items (IT CIN, PT AL-szám…), labelled in the
    // country's legal pack — the same wording the imprint prints. None for a Hungarian tenant.
    (legal.local?.fields ?? [])
      .map((f) => field(`local_${f.id}`, legalTextForLang(lang, f.label), legal.who.local?.[f.id] ?? f.default ?? null))
      .join("") +
    field("email", T(lang, "Közzétett e-mail cím"), legal.who.email) +
    field("phone", T(lang, "Közzétett telefonszám"), legal.who.phone) +
    // citui-btn WITHOUT a variant paints nothing (no background, no border): the
    // panel's save button rendered as bold text until the KB screenshot showed it.
    `<button class="citui-btn citui-btn--primary" type="submit">${T(lang, "Jogi adatok mentése")}</button>` +
    `</form>` +
    (legal.privacyUrl
      ? `<p class="citui-hint" style="margin-top:12px">` +
        `<a href="${esc(legal.privacyUrl)}" target="_blank" rel="noopener">${T(lang, "Adatkezelési tájékoztató megtekintése")}</a> · ` +
        `<a href="${esc(legal.imprintUrl ?? "")}" target="_blank" rel="noopener">${T(lang, "Impresszum megtekintése")}</a></p>`
      : "") +
    `</div>`
  );
}

function accountSection(session: TenantSession, lang = "hu"): string {
  return (
    `<div class="adm-card" id="belepes">` +
    `<div class="adm-card__head"><span class="adm-ico">${ic("account")}</span><h2>${T(lang, "Fiók")}</h2>${helpLink("admin.account", lang)}</div>` +
    `<div class="adm-blk">` +
    `<div class="citui-field"><label class="citui-label">${T(lang, "Felhasználónév (belépéshez)")}</label>` +
    `<input class="citui-input" value="${esc(session.username)}" readonly style="background:var(--citui-surface-2)"></div>` +
    // 2026-10-15: the address to come back to — an owner who lost the e-mail finds it here.
    `<div class="citui-field"><label class="citui-label">${T(lang, "Belépés címe")}</label>` +
    `<input class="citui-input" value="${esc(loginAddressLabel(tenantLoginUrl(lang)))}" readonly style="background:var(--citui-surface-2)">` +
    `<p class="citui-hint" style="margin:4px 0 0">${T(lang, "Érdemes elmenteni a könyvjelzők közé.")}</p></div>` +
    `<form method="POST" action="/admin/contact">` +
    `<div class="citui-field"><label class="citui-label" for="contact_email">${T(lang, "Kommunikációs e-mail (ide küldünk értesítést)")}</label>` +
    `<input class="citui-input" id="contact_email" name="contact_email" type="email" value="${esc(session.contactEmail)}" required></div>` +
    `<button class="citui-btn citui-btn--ghost" type="submit">${T(lang, "E-mail mentése")}</button>` +
    `</form></div>` +
    `<form method="POST" action="/admin/password" class="adm-blk">` +
    `<h3 class="adm-blk__h">${T(lang, "Jelszó módosítása")}</h3>` +
    `<div class="citui-field"><label class="citui-label" for="pw_current">${T(lang, "Jelenlegi jelszó")}</label>` +
    `<input class="citui-input" id="pw_current" name="current" type="password" autocomplete="current-password" required></div>` +
    `<div class="citui-field"><label class="citui-label" for="pw_next">${T(lang, "Új jelszó (min. 8 karakter)")}</label>` +
    `<input class="citui-input" id="pw_next" name="next" type="password" autocomplete="new-password" minlength="8" required></div>` +
    `<div class="citui-field"><label class="citui-label" for="pw_next2">${T(lang, "Új jelszó még egyszer")}</label>` +
    `<input class="citui-input" id="pw_next2" name="next2" type="password" autocomplete="new-password" minlength="8" required></div>` +
    `<button class="citui-btn citui-btn--ghost" type="submit">${T(lang, "Jelszó módosítása")}</button>` +
    `</form></div>`
  );
}

/**
 * ADR-0290 — „Szállás időzónája" (frozen plan: assets/design-refs/tenant-admin/szallas-idozona/,
 * variant A): the owner picks the zone their accommodation lives in; every booking/price
 * "today", deadline and shown time follows it. Native select (works without JS), enhanced
 * by the shared picker script; the server validates the IANA name.
 */
function zoneSection(zone: ZonePickerData, lang = "hu", error = false): string {
  return (
    `<div class="adm-card" id="idozona">` +
    `<div class="adm-card__head"><span class="adm-ico">${ic("bookings")}</span><h2>${T(lang, "Szállás időzónája")}</h2>${helpLink("admin.account", lang)}</div>` +
    `<p class="citui-hint" style="margin-top:0">${T(lang, "Ennek az órája szerint számolunk minden napot: mikor „ma” egy foglalás, mikor jár le egy ár vagy egy kérés, és milyen időpontot lát a vendég. Alapból a szállás országa adja; csak akkor változtasd, ha a szállás máshol van.")}</p>` +
    (error
      ? `<div class="adm-saved" role="alert">${ic("alert", 18)} ${T(lang, "Nem mentettük: válassz egy időzónát a listából.")}</div>`
      : "") +
    `<form method="POST" action="/admin/timezone" class="adm-blk">` +
    zonePickerHtml("adm-tz", zone, lang) +
    `<button class="citui-btn citui-btn--primary" type="submit" style="margin-top:12px">${T(lang, "Időzóna mentése")}</button>` +
    `</form></div>`
  );
}

/**
 * ADR-0397 point 9 — the Fiók tab in the „E" language: two zones (the owner's login · the
 * accommodation's own data) and a table of contents over the three cards. The cards, their
 * labels and their forms are unchanged; only the structure is laid over them.
 */
function accountPage(
  session: TenantSession,
  zone: ZonePickerData | null,
  zoneError: boolean,
  legal: LegalAdminData | null,
  lang = "hu",
): string {
  const zLogin = T(lang, "Belépés és értesítés");
  const zPlace = T(lang, "A szállás adatai");
  const toc: TocItem[] = [{ zone: zLogin }, { id: "belepes", label: T(lang, "Fiók") }];
  if (zone || legal) toc.push({ zone: zPlace });
  if (zone) toc.push({ id: "idozona", label: T(lang, "Szállás időzónája") });
  if (legal) toc.push({ id: "jogi-adatok", label: T(lang, "Jogi adatok") });
  return (
    `<div class="adm-mcfg">` +
    tocNav(toc, lang) +
    `<div class="adm-mcfg__body">` +
    `<div class="adm-zone"><h2 class="adm-zone__h">${esc(zLogin)}</h2>${accountSection(session, lang)}</div>` +
    (zone || legal
      ? `<div class="adm-zone"><h2 class="adm-zone__h">${esc(zPlace)}</h2>` +
        (zone ? zoneSection(zone, lang, zoneError) : "") +
        (legal ? legalSection(legal, lang) : "") +
        `</div>`
      : "") +
    `</div></div>` +
    tocScript()
  );
}

/** Searchable knowledge base surface (ADR-0045): topic list + one open guide.
 *  Pure view — the entries are loaded and filtered by the caller (public.ts). */
function helpSection(help: NonNullable<AdminOpts["help"]>, lang = "hu"): string {
  const search =
    `<form method="GET" action="/admin" class="adm-kb-search">` +
    `<input type="hidden" name="tab" value="sugo">` +
    `<input class="citui-input" type="search" name="q" value="${esc(help.query)}" ` +
    `placeholder="${T(lang, "Miben segíthetünk? (pl. fotó, jelszó)")}" aria-label="${T(lang, "Keresés a súgóban")}">` +
    `<button class="citui-btn citui-btn--primary" type="submit">${T(lang, "Keresés")}</button></form>`;
  const inner = help.open
    ? `<a class="adm-kb-back" href="/admin?tab=sugo">${T(lang, "← Minden téma")}</a>` +
      `<article class="adm-kb-article">` +
      `<h2 style="font-size:1.2rem;font-family:var(--citui-font-display);margin:10px 0 4px">${esc(help.open.title)}</h2>` +
      help.open.html +
      (help.open.updated ? `<p class="citui-hint">${T(lang, "Frissítve: {date}", { date: esc(help.open.updated) })}</p>` : "") +
      `</article>`
    : help.topics.length
      ? // A témák MUNKAFOLYAMAT szerinti csoportokban állnak (tulajdonosi döntés,
        // 2026-09-12): 19 cikk egyetlen listában ugyanaz a fal volt, mint a konzolon.
        // A csoport a cikk `category` ADATÁBÓL jön, a kategória-regiszter sorrendjében.
        kbCategoriesFor("tenant")
          .map((c) => ({ c, items: help.topics.filter((t) => t.category === c.id) }))
          .filter((g) => g.items.length > 0)
          .map(
            ({ c, items }, i) =>
              // ÖSSZECSUKHATÓ csoport: `<details>`, hogy JS nélkül is nyíljon — a súgó keresése
              // is sima GET. Keresés közben MIND NYITVA renderel, különben a lap találatot
              // ígérne csukott fejlécek mögött.
              // ⛔ AZ ELSŐ CSOPORT NYITVA ÉRKEZIK (2026-09-13 tulaj-döntés, felülírja a 09-12-i
              // „mind csukva" pontot): mind csukva NULLA cikkcímet mutatott, vagyis a súgó nem
              // árulta el, miből lehet választani.
              `<details class="adm-kb-g"${help.query.trim() || i === 0 ? " open" : ""}>` +
              `<summary class="adm-kb-ghead">${esc(T(lang, c.label))}` +
              `<span class="adm-kb-n">${items.length}</span>` +
              `<svg class="adm-kb-cv" width="15" height="15" viewBox="0 0 24 24" fill="none" ` +
              `stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" ` +
              `aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></summary>` +
              `<div class="adm-kb-list">` +
              items
                .map(
                  (t) =>
                    `<a class="adm-kb-item" href="/admin?tab=sugo&topic=${encodeURIComponent(t.id)}">` +
                    `<strong>${esc(t.title)}</strong><span class="citui-hint">${esc(t.snippet)}…</span></a>`,
                )
                .join("") +
              `</div></details>`,
          )
          .join("") +
        // A gombpárt a JS teszi ki (tulaj kérése): JS nélkül halott gomb lenne, a natív
        // nyitás/csukás viszont enélkül is megvan.
        `<div class="adm-kb-tools" hidden id="adm-kb-tools">` +
        `<button type="button" data-kb-all="1">${T(lang, "Mindet kinyitom")}</button> · ` +
        `<button type="button" data-kb-all="0">${T(lang, "Mindet becsukom")}</button></div>` +
        `<script>(function(){var t=document.getElementById("adm-kb-tools");` +
        `if(!t||!document.querySelector(".adm-kb-g"))return;t.hidden=false;` +
        `t.addEventListener("click",function(e){var b=e.target.closest("[data-kb-all]");if(!b)return;` +
        `var o=b.getAttribute("data-kb-all")==="1";` +
        `document.querySelectorAll(".adm-kb-g").forEach(function(d){d.open=o});});})();</script>`
      : `<p class="citui-hint">${T(lang, "Nincs találat a keresésre. Próbálja meg más szóval körülírni, vagy írjon nekünk — a Fiók fülön megadott e-mailről válaszolunk a leggyorsabban.")}</p>`;
  return (
    `<div class="adm-card"><div class="adm-card__head"><span class="adm-ico">${ic("help")}</span><h2>${T(lang, "Súgó")}</h2></div>` +
    `<p class="adm-lead adm-inline-ic">${T(lang, "Lépésről lépésre útmutatók a kezelőfelület minden részéhez. Ugyanide jut a lapokon látható {icon} ikonokkal is.", { icon: ic("help", 14) })}</p>` +
    search +
    inner +
    `</div>`
  );
}

export interface AdminOpts {
  readonly saved?: boolean;
  /** ADR-0241 — the „Elérhetőség" tab: the public contact facts + the browser maps key. */
  readonly contact?: ContactView | null;
  /**
   * The pay-link for a module upsell could not be issued (0033). Shown because
   * the alternative is a silent no-op: the owner ticks a module, gets bounced
   * back, and sees it switched off with no explanation.
   */
  readonly payError?: boolean;
  readonly previewToken?: string | null;
  readonly modules?: TenantModuleView | null;
  /**
   * Modules the tenant PAYS for that put nothing on the live page — one to-do row
   * each on the Áttekintés tab. Computed by the caller (the emptiness test is the
   * renderer's own async `moduleContentFor()`), see paidButEmptyModules().
   */
  readonly paidEmpty?: readonly TenantModule[];
  /** ADR-0208 ⑥.4 — units whose price list is incomplete and undeclared. */
  readonly priceGaps?: readonly PriceGap[];
  /** ADR-0080: subscription card data for the Modulok tab (null → no card). */
  readonly subscription?: SubscriptionAdminData | null;
  /** ADR-0224 ④: the sidebar's subscription card (every tab) — one cheap row read. */
  readonly subSummary?: SubscriptionSummary | null;
  /** ADR-0224 ⑤: the Áttekintés widgets' data (visitors, latest messages). */
  readonly overview?: OverviewData | null;
  /** ADR-0224 ②③: the site's slug for the frame (`slug · Élő`). */
  readonly siteSlug?: string | null;
  /** ADR-0224 ⑥: the Fotók tab's layout (GET `v=`; the script remembers the choice). */
  readonly photosView?: "grid" | "list";
  /** ADR-0472: the "Mozgó nyitókép" card on the Fotók tab (null → no card). */
  readonly heroMotion?: HeroMotionState | null;
  /** „Now" for the date-relative copy (subscription card, message dates). ADR-0220: the
   *  KB shot pins it, so the same commit always renders the same picture. */
  readonly now?: Date;
  /** ADR-0080: the applied-changes confirmation after POST /admin/modules. */
  readonly moduleApplied?: ModuleAppliedFlash | null;
  /** ADR-0094 ②: domain-commitment state for the danger zone (Modulok tab). */
  readonly domainSettle?: DomainSettleState | null;
  readonly supportEmail?: string;
  /** Active section id (TABS). */
  readonly tab?: string;
  /** Public URL of the live site, when published. */
  readonly siteUrl?: string | null;
  /**
   * freeze-state-v2 ⑨: a FELFÜGGESZTETT hoszt címe — az a lap, amit a vendég MA lát.
   * ⛔ Külön mező, nem a `siteUrl`: az kimondottan azt jelenti, hogy a lap ÉLŐ.
   * Fagyás alatt a tulajnak KÉT különböző kérdése van, és eddig csak az egyikre
   * kapott választ: „mi az enyém?" (belső előnézet) és „mit lát közben a világ?"
   * (az 503-as udvarias lap).
   */
  readonly guestViewUrl?: string | null;
  /** ADR-0344 C2c: the card-less trial (active → strip on every tab, lapsed → paused
   *  block). Null/absent: no trial, or already paid. */
  readonly trial?: TrialAdminState | null;
  /** ADR-0192 ④.4: has the tenant 2+ bookable units? Absent = "unknown" → the
   *  conditional requirement STANDS (fail-closed, and it matches the mock). */
  readonly multiUnit?: MultiUnitState;
  /** freeze-state-v2 ⑤: a kézi terhelés-újrapróba EREDMÉNYE (`?ujra=<kód>`). */
  readonly chargeRetry?: string | null;
  /** ADR-0044: pre-rendered settings screen for ONE module (?m=<id>), when open. */
  readonly moduleSettingsHtml?: string | null;
  /** ADR-0429 — the setup strip on the Áttekintés (owns the module to-dos). */
  readonly setupStrip?: string | null;
  /** ADR-0429 — the setup tiles at the top of the Modulok tab. */
  readonly setupTiles?: string | null;
  /** module-subnav ②: the id of the module whose settings screen is open (`?m=`). */
  readonly openModule?: string | null;
  /** ADR-0044/d: bookable units, so photos can be assigned to them on the Fotók tab. */
  readonly units?: readonly { id: string; name: string }[];
  /** ADR-0045: Súgó tab data — filtered topic list, the open entry (rendered), the query. */
  readonly help?: {
    readonly topics: readonly { id: string; title: string; snippet: string; category: string }[];
    readonly open: { title: string; html: string; updated: string } | null;
    readonly query: string;
  } | null;
  /** ADR-0063: the one-time multilang module's card data (Modulok tab). */
  readonly multilang?: MultilangAdminData | null;
  /** POST /admin/multilang validation error to show on the card. */
  readonly multilangError?: string | null;
  /** ADR-0078: a „Webcím" fül adata (jelenlegi cím, javaslatok, beszerzés-állapot). */
  readonly domain?: DomainAdminData | null;
  /** ADR-0078: melyik lépésnél tartunk a Webcím fülön (választott név / csekk-eredmény). */
  readonly domainView?: DomainViewState;
  /** ADR-0608: an OPEN connection of the tenant's existing domain — replaces the buy flow. */
  readonly ownConnect?: OwnConnectView | null;
  /** ADR-0608: the „connect my existing domain” entry under the buy flow (null = not offered). */
  readonly ownConnectEntry?: { readonly error: string | null; readonly value: string } | null;
  /** ADR-0108: a „Forgalom" fül adata (látogatók, megkeresés, forrás-bontás). */
  readonly traffic?: TrafficReport | null;
  /** ADR-0563: the weekly Google rank of the own site for „{name} {town}” (latest + previous). */
  readonly googleRank?: RankLine | null;
  /** ADR-0084: a „Dokumentumok" fül adata (számlák + elfogadott nyilatkozatok). */
  readonly documents?: DocumentsAdminData | null;
  /** ADR-0110: a „Jogi adatok" panel adata (Fiók fül). */
  readonly legal?: LegalAdminData | null;
  /** ADR-0290: the accommodation's time zone (the „Fiók" tab's picker). */
  readonly zone?: ZonePickerData | null;
  /** The last POST carried no valid IANA zone (nothing was saved). */
  readonly zoneError?: boolean;
  /** ADR-0226: a „Pénztárca" fül adata (mentett kártya, terhelések, előzmény). */
  readonly wallet?: WalletAdminData | null;
  /** ADR-0226: what the card-change round just did (`?card=ok|fail|err`). */
  readonly walletFlash?: "ok" | "fail" | "err" | null;
  /** ADR-0084: az „Üzenetek" fül adata (postaláda + szűrés). */
  readonly messages?: MessagesAdminData | null;
  /** ADR-0084: olvasatlan üzenetek száma — a fülsor jelvénye. */
  readonly unreadMessages?: number;
  /** Jóváhagyott terv 2026-09-06: a „Foglalások" fül adata. */
  readonly bookings?: BookingsTabData | null;
  /** Döntésre váró foglalási kérések — a fülsor jelvénye (ADR-0274 ①; a fül megnyitásától nem tűnik el). */
  readonly pendingBookings?: number;
  /** tervvaltas E: the Kinézet tab's data (loaded for that tab only). */
  readonly look?: LookView | null;
  /** tervvaltas E: the running plan's number and the plan count — the nav badge and the
   *  Áttekintés cover card (every tab; one cheap read). */
  readonly lookNow?: { readonly n: number; readonly count: number } | null;
}

/** module-subnav ④: on a module screen the path is `<site> › Modulok › <module>`. */
function crumbTail(crumbLabel: string, c: NavCounts): string {
  const open = c.openModule ? c.subModules.find((m) => m.id === c.openModule) : undefined;
  return open
    ? `<a href="/admin?tab=modulok">${esc(crumbLabel)}</a>${ic("fwd", 13)}<b>${esc(open.label)}</b>`
    : `<b>${esc(crumbLabel)}</b>`;
}

/**
 * The admin frame around one tab (ADR-0224): desktop sidebar + top bar, phone top bar +
 * bottom bar + drawer, overlays and the frame script. The SAME frame for the no-site
 * page and for every tab, so a guard measuring the frame measures the real one.
 */
function frame(
  lang: string,
  tab: string,
  session: TenantSession,
  siteName: string,
  slug: string | null,
  status: string,
  counts: NavCounts,
  crumbLabel: string,
  actions: string,
  main: string,
  subSummary: SubscriptionSummary | null,
  now: Date,
): string {
  const overview = tab === "attekintes";
  const initials = siteName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  const side =
    `<aside class="adm-side"><div class="adm-side__top">${LOGO_MARK}` +
    `<b>${esc(siteName)}<small>${esc(slug ? `${slug} · ${statusShort(status, lang)}` : statusShort(status, lang))}</small></b>` +
    `<button type="button" class="adm-ib" data-rail title="${T(lang, "Oldalsáv összecsukása")}" aria-label="${T(lang, "Oldalsáv összecsukása")}">${ic("collapse", 14)}</button></div>` +
    `<nav class="adm-nav" aria-label="${T(lang, "Fő menü")}">${sideNav(tab, lang, counts)}</nav>` +
    subscriptionCard(subSummary, counts.modules, lang, false, now) +
    `<div class="adm-user"><span class="adm-user__av">${esc(initials)}</span>` +
    `<span class="adm-user__t">${esc(session.displayName)}<small>${esc(session.username)}</small></span>` +
    `<button type="button" class="adm-ib adm-ib--ghost adm-theme" data-theme-toggle hidden title="${T(lang, "Világos / sötét")}" aria-label="${T(lang, "Világos / sötét")}"><span data-ic>${ic("moon", 16)}</span></button>` +
    `<a class="adm-ib adm-ib--ghost" href="/logout" title="${T(lang, "Kilépés")}" aria-label="${T(lang, "Kilépés")}">${ic("logout", 16)}</a></div></aside>`;
  const top =
    `<div class="adm-top">` +
    `<a class="adm-ib adm-ib--ghost adm-top__menu" href="#adm-menu" data-drawer-open aria-label="${T(lang, "Menü")}">${ic("menu", 18)}</a>` +
    `<a class="adm-ib adm-ib--ghost adm-back${overview ? " is-hidden" : ""}" href="/admin" data-back title="${T(lang, "Vissza")}" aria-label="${T(lang, "Vissza")}"${overview ? ' aria-hidden="true" tabindex="-1"' : ""}>${ic("back", 18)}</a>` +
    `<div class="adm-crumb">${
      overview
        ? `<b>${esc(siteName)}</b>`
        : `<a href="/admin">${esc(siteName)}</a>${ic("fwd", 13)}${crumbTail(crumbLabel, counts)}`
    }</div>` +
    // README ③: the search slot is bound by PLACE only — the search itself is not part of the
    // plan, so no shortcut hint either (a ⌘K that does nothing would be a dead promise, §B.17).
    `<div class="adm-topsearch" aria-hidden="true">${ic("search", 14)}${T(lang, "Keresés…")}</div>` +
    `<button type="button" class="adm-ib adm-ib--ghost adm-theme" data-theme-toggle hidden title="${T(lang, "Világos / sötét")}" aria-label="${T(lang, "Világos / sötét")}"><span data-ic>${ic("moon", 16)}</span></button>` +
    actions +
    `</div>`;
  return (
    ADM_STYLE +
    `<div class="adm-shell">${side}${top}<main class="adm-main"><div class="adm-main__inner">${main}</div></main>` +
    bottomNav(tab, lang, counts) +
    `</div>` +
    drawer(tab, lang, counts, siteName, slug) +
    overlaysHtml() +
    SHELL_SCRIPT(lang)
  );
}

export function adminDashboard(
  session: TenantSession,
  content: AdminContent,
  opts: AdminOpts = {},
): string {
  const {
    saved = false,
    payError = false,
    previewToken = null,
    modules: mv = null,
    // ⛔ A tartalék NEM egy negyedik beégetett cím: ugyanaz az EGY forrás, amit a
    // hívók is adnak (config.supportEmail). A korábbi „hello@citoviso.com" sehol
    // nem volt beállítva — egy fizető ügyfél levele oda a semmibe ment volna.
    supportEmail = config.supportEmail,
    siteUrl = null,
  } = opts;
  // ADR-0067: the owner's own site language drives the WHOLE admin. Falls back to
  // Hungarian only when there is no site yet (nothing to derive it from).
  const lang = content?.lang ?? "hu";
  const tab = TABS().some((t) => t.id === opts.tab) ? opts.tab! : "attekintes";
  // ADR-0084: a Dokumentumok fül fejléce hosszabb, mint ami a navba fér.
  const tabLabel = tabHeading(tab, lang);
  const unread = opts.unreadMessages ?? 0;
  const statusLabel: Record<string, string> = {
    provisioned: T(lang, "Előnézet (még nem publikus)"),
    live: T(lang, "Élő (publikus)"),
    draft: T(lang, "Vázlat"),
    suspended: T(lang, "Felfüggesztve"),
    // A lapsed trial's site is 'suspended' but nothing is owed — every approved trial
    // text says „szünetel", so the status word does too (coordinator, 2026-10-09).
    trial_paused: T(lang, "Szünetel"),
    deactivated: T(lang, "Deaktiválva"),
  };
  const previewUrl = previewToken ? `/site/${previewToken}` : null;
  const counts: NavCounts = {
    photos: content?.photos?.length ?? 0,
    // Elek2 #15: the modules LIVE on the site (moduleCounts) — the same number the
    // Áttekintés and the Modulok tab print. The superseded spine row is not on the page.
    modules: mv ? moduleCounts(mv).live : 0,
    unread,
    pendingBookings: opts.pendingBookings ?? 0,
    // module-subnav ①: the SAME predicate the Modulok tab runs before it offers
    // „Beállítás" — a list entry is never a dead end.
    subModules: mv
      ? mv.modules
          .filter((m) => m.active && !m.supersededBy && hasSettingsScreen(m.id))
          .map((m) => ({ id: m.id, label: T(lang, m.label) }))
      : [],
    // module-subnav ⑨: the SAME predicate the shop („Bővítés") lists its cards by, so
    // every row has a card to land on.
    buyModules: mv
      ? mv.modules.filter((m) => !m.active && !m.spine).map((m) => ({ id: m.id, label: T(lang, m.label) }))
      : [],
    openModule: tab === "modulok" && opts.moduleSettingsHtml ? (opts.openModule ?? null) : null,
    lookN: opts.lookNow && opts.lookNow.count >= 2 ? opts.lookNow.n : null,
  };
  const siteName = session.displayName;
  const head = THEME_BOOT;

  if (!content) {
    return shell(
      T(lang, "Admin"),
      frame(
        lang,
        tab,
        session,
        siteName,
        opts.siteSlug ?? null,
        "draft",
        counts,
        tabLabel,
        "",
        `<div class="adm-card">` +
          `<h1>${T(lang, "Üdv, {name}!", { name: esc(session.displayName) })}</h1>` +
          `<p class="citui-hint">${T(lang, "Ehhez a fiókhoz még nincs szerkeszthető oldal. Amint elkészül az oldala, itt tudja majd szerkeszteni.")}</p>` +
          `</div>`,
        opts.subSummary ?? null,
        opts.now ?? new Date(),
      ),
      lang,
      { head, bodyClass: "adm-body" },
    );
  }

  // An ERROR must look like one — this used to ride the success-green .adm-saved
  // pill with a check icon (Elek FK-005b H4: "vásárlási zsákutca siker-zöldben").
  const savedNote = payError
    ? `<div class="adm-banner adm-banner--bad" role="alert">${ic("alert", 18)} ${T(lang, "A fizetési oldalt nem sikerült megnyitni, ezért az új modult NEM kapcsoltuk be — és nem is számoltunk fel érte semmit. Próbálja újra, vagy írjon nekünk.")}</div>`
    : saved
    ? `<div class="adm-saved">${ic("check", 18)} ${T(lang, "Mentve — az oldala frissült.")}</div>`
    : "";
  const subFrozen = opts.subscription?.status === "frozen";
  // ── freeze-state-v2 ⑨ (tulajdonosi döntés, 2026-09-15) ──────────────────────
  // ⚠️ A BEJELENTETT LELET NEM ÁLLT, és a mérés mást talált. A lelet szerint a gomb
  // „figyelmeztetés nélkül visz a fagyasztott lapra" — mérve NEM: a `public.ts` a
  // `siteUrl`-t CSAK `live` státuszban adja át, fagyás alatt tehát null, és a gomb
  // a BELSŐ előnézetre esik vissza. Törött link nincs.
  //   A valódi baj a felirat, és az ELLENKEZŐ irányba hazudik: az „Oldal
  // megtekintése" azt ígéri, hogy azt látja, ami a VENDÉGNEK megy — közben a tulaj a
  // teljes, működő oldalt kapja, a vendég meg 503-at. A gomb tehát megnyugtatja,
  // hogy „az oldalammal minden rendben", pont amikor nincs. Ez az ADR-0119 ①
  // osztálya, más szavakkal — és a MODUL-SOROK ezt már megoldották („Megnézem" →
  // „Előnézet"); a fejléc-gomb csak kimaradt ugyanabból a javításból.
  // ── freeze-state-v2 ⑤: a kézi terhelés-újrapróba visszajelzése ─────────────
  // ⛔ MINDEN ÁG MÁS ÜZENET. Egy összevont „nem sikerült" pont azt a hibát
  // követné el, amit ez a kör javít: nem mondaná meg, MIT TEHET a tulaj. A
  // visszautasításnak mindig van kiútja — a fizetési link —, és a sikeres ág
  // kimondja azt is, ami ilyenkor a legfontosabb: a honlap visszakapcsolt.
  //
  // ── JAVÍTÁS (tulajdonosi döntés, 2026-09-15): IRÁNY HELYETT NÉV ─────────────
  // ⛔ Négy ág „a fenti gombbal" fordulattal küldött, és mérve MIND LEFELÉ mutatott:
  // a renderelt lapon a sáv a 6 660. bájtnál állt, a hivatkozott gombok a
  // 10 200–10 800. bájtnál. A redirect fragmentet sem vitt, tehát a tulaj a lap
  // TETEJÉRE érkezett, és telefonon fölfelé kereste azt, ami alatta volt.
  //   A tulaj szava: „az irány a képernyő-magasságtól függ, a NÉV nem." Ezért a
  // mondat mostantól MEGNEVEZI az utat — a `varakozas` ág mintájára, ami ezt már
  // eleve jól csinálta.
  //   ⛔⛔ ÉS A NÉV NEM BEÉGETETT FELIRAT, HANEM A LAPON MOST LÉTEZŐ KIÚTBÓL
  // SZÁRMAZIK. Mérve: a `nincs_kartya` ág pontosan akkor áll elő, amikor
  // `payment_method !== 'token'` (retryCharge.ts) — ami BITRE ugyanaz a predikátum,
  // mint az `autoCharge` (subscriptionAdmin.ts:251). Ilyenkor a mandátum-blokk
  // „Másik kártyával fizetek" gombja MEG SEM JELENIK: az egyetlen létező kiút a
  // fagyás-blokk befizetés-gombja. A `?ujra=` ráadásul MINDEN fülön olvasódik
  // (public.ts), a két kártya-gomb viszont csak a Modulok fülön él — más fülön
  // mérve is csak a befizetés-gomb létezik.
  //   Ha EGY kiút sincs a lapon, a mondat NEM MUTAT SEHOVÁ: inkább nincs útbaigazítás,
  // mint olyan gomb megnevezése, ami nincs ott (`feedback_label_must_derive_from_predicate`).
  const retrySub = opts.subscription ?? null;
  /** A mandátum-blokk „másik kártya" gombja — csak a Modulok fülön, fagyás alatt,
   *  tárolt kártyával és kiadott fizetési linkkel áll ott. */
  const wayOtherCard =
    tab === "modulok" && retrySub?.status === "frozen" && retrySub.autoCharge && retrySub.payUrl
      ? otherCardBtnLabel(lang)
      : null;
  /** A fagyás-blokk befizetés-gombja — minden fülön ott van, amíg van fizetési link. */
  const waySettle =
    retrySub?.status === "frozen" && retrySub.payUrl ? settleBtnLabel(retrySub, lang) : null;
  //
  // ── A SÁV MAGA VIGYE A TETTET (tulajdonosi döntés, 2026-09-15) ──────────────
  // A horgony a ~1 200 px-es távolságot nem szüntette meg, csak elrejtette: a
  // megnevezett gomb akkor is máshol van, mint az üzenet. Ezért a sáv nem csak
  // MEGNEVEZI az utat, hanem ODA IS VISZ — így az üzenet és a tett SZERKEZETILEG
  // egy képernyőn van, nem a görgetés szerencséjén múlik.
  //   ⭐ Minta a házból: a zöld visszakapcsoló sáv ugyanígy visz linket
  // („{számlaszám} megnyitása a Dokumentumok közt ▸"). Mintakövetés, nem új elrendezés.
  //   ⛔ A felirat NEM másolat: ugyanaz az EGY forrás (`otherCardBtnLabel` /
  // `settleBtnLabel`), amit a gomb maga is visel — különben a sáv olyan feliratra
  // hivatkozna, amit a gomb már elhagyott.
  //   ⚠️ Azért LINK és nem űrlap: a megnevezett két kiút („Másik kártyával fizetek",
  // „Befizetem — …") egyaránt `<a href="{payUrl}">`. Az „Újrapróbálom ezzel a
  // kártyával" POST-űrlap volna — de arra egyetlen sáv sem küld, és nem is küldhet:
  // amikor a sáv megszólal, az újrapróbálás épp az, amit a szerver elutasított.
  //   ⛔⛔ DE CSAK A TÁVOLI KIJÁRATOT MÁSOLJUK IDE, és ezt egy mérés döntötte el.
  // A befizetés-gomb felirata viseli a TARTOZÁS ÖSSZEGÉT, és a jóváhagyott
  // „B — Rendezés-képernyő" kontraktus szerint az összeg CSAK a fagyás-blokkban
  // állhat (`frozen-settle-check`): egy harmadik előfordulás azt kelti, hogy kétszer
  // kell fizetni. Mérve: a sávba tett befizetés-link a „nincs_kartya" ágon 2-ről
  // **3-ra** vitte az összeg előfordulásait a látható lapon.
  //   Nem is kell: 390px-en mérve a fagyás-blokk befizetés-gombja a sávval EGY
  // KÉPERNYŐN van (a sáv teteje y=16, a gomb ugyanott látszik) — az üzenet és a tett
  // már együtt van. A mandátum-blokk „Másik kártyával fizetek" gombja ezzel szemben
  // ~1 200 px-szel lejjebb ül: EZT érdemes a sávba hozni, és ennek a feliratában
  // nincs összeg.
  const wayHref = retrySub?.payUrl ?? null;
  /** A sáv kattintható kijárata — csak a TÁVOLI út kerül ide, üres egyébként. */
  const wayLink =
    wayOtherCard && wayHref
      ? `<br><a class="citui-btn citui-btn--primary adm-banner__go" href="${esc(wayHref)}">` +
        `${esc(wayOtherCard)} ▸</a>`
      : "";
  /**
   * A KÖZELI kijárat: a fagyás-blokk befizetés-gombja, ami 390px-en mérve a sávval
   * EGY képernyőn van. Nem másoljuk a sávba (az összeget vinné magával), de a mondat
   * tudjon róla — különben ott küldenénk a tulajt „írjon nekünk"-re, ahol egy
   * kattintásnyira ott a fizetés.
   * ⛔ Irány-szó és összeg nélkül hivatkozunk rá: a tartozás számát a kontraktus a
   * fagyás-blokkhoz köti, az irányt pedig a képernyő-magasság billentené.
   */
  const hasNearExit = !!waySettle;
  const retryNote = ((): string => {
    const c = opts.chargeRetry;
    if (!c) return "";
    const bad = (msg: string) =>
      `<div id="${RETRY_NOTE_ANCHOR}" class="adm-banner adm-banner--bad" role="alert">${ic("alert", 18)} ${msg}</div>`;
    const warn = (msg: string) =>
      `<div id="${RETRY_NOTE_ANCHOR}" class="adm-banner adm-banner--warn" role="status">${msg}</div>`;
    switch (c) {
      case "t_paid":
        return `<div id="${RETRY_NOTE_ANCHOR}" class="adm-saved">${ic("check", 18)} ${T(lang, "Sikerült — a díjat levontuk a kártyáról, és a honlapja újra elérhető.")}</div>`;
      case "t_pending":
        return warn(
          T(lang, "A terhelés elindult, a bank még nem válaszolt. Ha sikerül, a honlapja magától visszakapcsol, és e-mailt küldünk — ezt a lapot nem kell nyitva tartania."),
        );
      case "t_failed":
        return bad(
          (wayLink
            ? T(lang, "A bank most is elutasította a kártyát, ezért NEM vontunk le semmit. Próbálja meg később, vagy fizessen másik kártyával:")
            : hasNearExit
              ? T(lang, "A bank most is elutasította a kártyát, ezért NEM vontunk le semmit. Próbálja meg később, vagy rendezze a díjat bankkártyával.")
              : T(lang, "A bank most is elutasította a kártyát, ezért NEM vontunk le semmit. Próbálja meg később, vagy írjon nekünk.")) + wayLink,
        );
      case "varakozas":
        return warn(
          (wayLink
            ? T(lang, "Nemrég már próbálkoztunk ezzel a kártyával. {n} perc múlva újra megpróbálhatja — addig itt tud fizetni:", { n: String(RETRY_COOLDOWN_MINUTES) })
            : hasNearExit
              ? T(lang, "Nemrég már próbálkoztunk ezzel a kártyával. {n} perc múlva újra megpróbálhatja — addig a díjat bankkártyával rendezheti.", { n: String(RETRY_COOLDOWN_MINUTES) })
              : T(lang, "Nemrég már próbálkoztunk ezzel a kártyával. {n} perc múlva újra megpróbálhatja.", { n: String(RETRY_COOLDOWN_MINUTES) })) + wayLink,
        );
      case "sorozat_vege":
        return bad(
          (wayLink
            ? T(lang, "Ezzel a kártyával már többször próbálkoztunk, a bank mindannyiszor elutasította — többet nem kíséreljük meg, hogy ne terheljük fölöslegesen. A díjat így tudja rendezni:")
            : hasNearExit
              ? T(lang, "Ezzel a kártyával már többször próbálkoztunk, a bank mindannyiszor elutasította — többet nem kíséreljük meg, hogy ne terheljük fölöslegesen. A díjat másik bankkártyával rendezheti.")
              : T(lang, "Ezzel a kártyával már többször próbálkoztunk, a bank mindannyiszor elutasította — többet nem kíséreljük meg, hogy ne terheljük fölöslegesen. Írjon nekünk, hogy másik kártyával rendezhesse.")) + wayLink,
        );
      case "nincs_kartya":
        return warn(
          (wayLink
            ? T(lang, "Nincs mentett kártya, amivel újra próbálkozhatnánk — a díjat így tudja rendezni:")
            : hasNearExit
              ? T(lang, "Nincs mentett kártya, amivel újra próbálkozhatnánk — a díjat bankkártyával rendezheti.")
              : T(lang, "Nincs mentett kártya, amivel újra próbálkozhatnánk — írjon nekünk, hogy rendezhesse a díjat.")) + wayLink,
        );
      case "nincs_tartozas":
        return warn(T(lang, "Nincs rendezendő tartozás — nincs mit újrapróbálni."));
      default:
        return bad(
          (wayLink
            ? T(lang, "A terhelést most nem tudtuk elindítani. Ha nem sikerül, írjon nekünk — a díjat addig is így tudja rendezni:")
            : hasNearExit
              ? T(lang, "A terhelést most nem tudtuk elindítani. A díjat bankkártyával rendezheti, vagy írjon nekünk.")
              : T(lang, "A terhelést most nem tudtuk elindítani. Írjon nekünk.")) + wayLink,
        );
    }
  })();

  // README ③: „Oldal" (view) in the top bar — under a freeze it says PREVIEW, because
  // the guest gets a 503 while the owner gets the working page (frozen-guest-view-check).
  const viewBtn = previewUrl
    ? `<a class="adm-viewbtn" href="${esc(siteUrl ?? previewUrl)}" target="_blank" rel="noopener" data-site-link>${ic("external", 14)} ${
        subFrozen ? T(lang, "Előnézet — csak Ön látja") : T(lang, "Oldal")
      }</a>`
    : "";
  // README ③: the page's PRIMARY button, only where the page has one real action.
  // Fotók → Feltöltés (a <label> for the hidden file field, so it works without JS).
  const primaryBtn =
    tab === "fotok"
      ? `<label class="adm-btn adm-btn--sm adm-btn--p" for="adm-file">${ic("upload", 14)}${T(lang, "Feltöltés")}</label>`
      : "";

  // The freeze block for the OTHER tabs. `compact` on every tab that is not
  // about money: it states the situation and the way out without taking over a
  // screen the owner opened for something else. The Modulok tab is excluded —
  // modulesSection() renders the full block itself, and two would be one too many.
  const frozenBar =
    subFrozen && tab !== "modulok"
      ? frozenStateBlock(opts.subscription!, lang, tab !== "attekintes", opts.guestViewUrl ?? null)
      : "";
  // ADR-0344 C2c: the trial speaks on EVERY tab — the running one as a strip, the lapsed
  // one as the paused block (full on Áttekintés, compact elsewhere). A paid trial
  // („converted") reaches here as null: from then on the subscription speaks.
  const shownStatus = content.status === "suspended" && opts.trial?.status === "lapsed" ? "trial_paused" : content.status;
  const trialBar = opts.trial
    ? opts.trial.status === "active"
      ? trialStrip(opts.trial, lang)
      : trialLapsedBlock(opts.trial, lang, tab !== "attekintes", opts.guestViewUrl ?? null)
    : "";

  const section =
    tab === "sugo"
      ? helpSection(opts.help ?? { topics: [], open: null, query: "" }, lang)
      : tab === "kinezet"
      ? (opts.look
          ? lookSection(opts.look, lang, helpLink("admin.look", lang))
          : `<div class="adm-ph"><h1>${T(lang, "Kinézet")}${helpLink("admin.look", lang)}</h1></div>` +
            `<div class="adm-card"><p class="citui-hint">${T(lang, "A kinézet akkor választható, ha a honlapja már elkészült.")}</p></div>`)
      : tab === "szovegek"
      ? textsSection(content, lang)
      : tab === "elerhetoseg"
      ? (opts.contact
          ? contactSection(opts.contact)
          : `<div class="adm-card"><p class="citui-hint">${T(lang, "Az elérhetőségek akkor szerkeszthetők, ha a honlapja már elkészült.")}</p></div>`)
      : tab === "fotok"
        ? photosCard(content, opts.units ?? [], lang, opts.photosView ?? "grid", opts.heroMotion ?? null)
        : tab === "modulok"
          ? // ADR-0044: ?m=<id> opens that module's own settings screen; without it
            // the tab is the on/off list. One screen = one decision.
            (opts.moduleSettingsHtml ??
              (mv
                ? (opts.setupTiles ?? "") +
                  modulesSection(
                    mv,
                    opts.subscription ?? null,
                    opts.moduleApplied ?? null,
                    supportEmail,
                    opts.domainSettle ?? null,
                    lang,
                    opts.guestViewUrl ?? null,
                    opts.multiUnit ?? "unknown",
                    opts.trial ?? null,
                  ) +
                  // ADR-0063: the one-time multilang module has its own card — it is
                  // NOT a free toggle, so it lives outside the toggle form.
                  // proba-c README 3 (Elek3 K4): a RUNNING trial has no single purchase on
                  // this tab — its way on is „Megrendelem — csomag és modulok".
                  (opts.multilang && opts.trial?.status !== "active"
                    ? (opts.multilangError
                        ? `<div class="adm-saved" role="alert">${ic("alert", 18)} ${esc(opts.multilangError)}</div>`
                        : "") + multilangSection(opts.multilang, lang)
                    : "")
                : `<div class="adm-card"><p class="citui-hint">${T(lang, "A modulok jelenleg nem érhetők el.")}</p></div>`))
          : tab === "webcim"
            ? // ADR-0078: a saját webcím fül. Adat nélkül (nincs site) őszinte üzenet —
              // sosem mutatunk félig működő vásárlási felületet.
              (opts.ownConnect
                ? ownConnectSection(opts.ownConnect, lang)
                : opts.domain
                ? domainSection(opts.domain, opts.domainView ?? {}, lang) +
                  (opts.ownConnectEntry ? ownConnectEntry(lang, opts.ownConnectEntry.error, opts.ownConnectEntry.value) : "")
                : `<div class="adm-card"><p class="citui-hint">${T(lang, "A saját webcím akkor rendelhető, ha a honlapja már elkészült.")}</p></div>`)
          : tab === "forgalom"
            ? // ADR-0108: adat nélkül is ÉRTELMES képernyő — a trafficSection maga
              // dönt az üres állapotról; itt csak a hiányzó lekérdezést fogjuk el.
              (opts.traffic
                ? trafficSection(opts.traffic, lang, opts.googleRank ?? null)
                : `<div class="adm-card"><p class="citui-hint">${T(lang, "A forgalmi adatok akkor jelennek meg, ha a honlapja már él.")}</p></div>`)
          : tab === "dokumentumok"
            ? // ADR-0084: számlák + elfogadott nyilatkozatok. Adat nélkül (nincs még
              // fizetés) őszinte üres állapot, nem félig működő lista.
              documentsSection(
                opts.documents ?? {
                  invoices: [],
                  agreements: [],
                  owed: null,
                  sub: "szamlak",
                  year: "mind",
                  q: "",
                  nextRenewal: null,
                },
                lang,
              )
          : tab === "foglalasok"
            ? // Jóváhagyott terv 2026-09-06: kérések + naptár + csempék egy felületen.
              (opts.bookings
                ? bookingsSection(opts.bookings, lang)
                : opts.trial?.status === "active" && opts.trial.pkg && !opts.trial.pkg.moduleIds.includes("booking")
                  ? trialNoBookingCard(opts.trial, lang)
                  : `<div class="adm-card"><p class="citui-hint">${T(lang, "A foglalások akkor jelennek meg itt, ha a Foglalás modul be van kapcsolva.")}</p></div>`)
          : tab === "uzenetek"
            ? messagesSection(
                opts.messages ?? {
                  messages: [],
                  unread: 0,
                  topic: "mind",
                  channel: "",
                  unreadOnly: false,
                  q: "",
                  total: 0,
                  mindCount: 0,
                  topicCounts: { foglalas: 0, szamlazas: 0, honlap: 0, fiok: 0 },
                  channelCounts: { email: 0, sms: 0 },
                  unreadCount: 0,
                  openThreads: [],
                  confirmRead: false,
                  openId: null,
                },
                lang,
              )
          : tab === "penztarca"
            ? walletSection(opts.wallet ?? null, opts.subscription ?? null, opts.walletFlash ?? null, lang)
          : tab === "fiok"
            ? accountPage(session, opts.zone ?? null, opts.zoneError ?? false, opts.legal ?? null, lang)
            : overviewSection(
                content,
                statusLabel[shownStatus] ?? content.status,
                siteUrl,
                previewUrl,
                mv,
                lang,
                opts.paidEmpty ?? [],
                opts.subscription ?? null,
                opts.priceGaps ?? [],
                opts.overview ?? null,
                opts.subSummary ?? null,
                opts.now ?? new Date(),
                opts.trial?.status === "lapsed" ? opts.trial : null,
                opts.trial?.status === "active",
                opts.setupStrip ?? null,
                opts.lookNow && opts.lookNow.count >= 2 ? opts.lookNow.n : null,
              );

  // The Áttekintés and the Fotók render their own page head (title + sentence);
  // every other tab gets the plain H1 here.
  const pageHead =
    tab === "attekintes" || tab === "fotok" || tab === "kinezet"
      ? ""
      : tab === "foglalasok"
        ? // ADR-0274 ②: the guide link moved from the tab body to the title (ADR-0045 §J
          // coverage hook kept) — every line above the first request cost its buttons.
          `<div class="adm-ph"><h1>${esc(tabLabel)}${helpLink("admin.bookings", lang)}</h1></div>`
        : tab === "modulok" && opts.moduleSettingsHtml
          ? // ADR-0397 (szakasz-hierarchia): an open module screen carries its own head —
            // the MODULE's name is the h1, so the tab's „Modulok" h1 would be a second title.
            ""
          : `<div class="adm-ph"><h1>${esc(tabLabel)}</h1></div>`;

  return shell(
    T(lang, "Admin"),
    frame(
      lang,
      tab,
      session,
      siteName,
      opts.siteSlug ?? null,
      shownStatus,
      counts,
      tabLabel,
      viewBtn + primaryBtn,
      trialBar +
        pageHead +
        savedNote +
        retryNote +
        // ── ADR-0119 ① reaches EVERY tab (approved plan B, freeze-state-v2 §⑥) ──
        // The rule has always said the freeze is a STATE, not a box — but only
        // modulesSection() ever rendered it, so 12 of the 13 tabs stayed silent.
        // Measured 2026-09-14 on the rendered page: the Üzenetek tab contained
        // ZERO freeze words while the site was answering 503, and the tab the
        // owner LANDS ON showed no amount and no way to pay.
        //   The Modulok tab renders its own (full) block inside the section, so it
        // is excluded here — otherwise the same block would appear twice.
        frozenBar +
        // ADR-0397 contract point 9: every other tab speaks the module screens' „E" language;
        // the Modulok tab wraps its own screens (`.adm-mod`).
        (tab === "modulok" ? section : `<div class="adm-pg">${section}</div>`),
      opts.subSummary ?? null,
      opts.now ?? new Date(),
    ) +
      (tab === "fotok" || tab === "attekintes" ? PHOTO_SCRIPT(lang) : "") +
      // The module screens share one stylesheet.
      (tab === "modulok" ? MODCFG_STYLE : "") +
      (tab === "webcim" ? DOMAIN_STYLE + OWN_CONNECT_STYLE : "") +
      (tab === "forgalom" ? TRAFFIC_STYLE : ""),
    lang,
    { head, bodyClass: "adm-body" },
  );
}
