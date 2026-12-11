// Riport module pages — Tölcsér (B: question-first) and Viselkedés — rendered from ONE
// ReportData object (src/console/reportData.ts). The frozen plan is the contract:
// assets/design-refs/console/riport/ (README ③–⑲). Server-rendered, no client JS: the
// filters are links, the note is a form, the charts are inline SVG / CSS bars with
// <title> tooltips — the same no-JS vocabulary the partner page's monthly chart uses.
//
// Colours: tokens only (ADR-0021). Emphasis form — one hue (link-ink) + a ghost gray —
// everywhere except the device panel (3 classes, direct-labelled). Every chart has its
// number next to it, so colour never carries meaning alone (dataviz rule + README ⑥).

import { esc, eventDetail, eventLabel, EVENT_BAD, EVENT_STRONG, helpLink, layout, videoSceneName } from "./views.js";
import { APP_TZ, partsIn, todayIn } from "../text/zoneTime.js";
import { T } from "../i18n/mail.js";
import type { LeadStock } from "./leadStock.js";
import { leadStockReportBody, stockChips, type StockPreset } from "./leadStockViews.js";
import { consoleLang } from "./i18nCtx.js";
import { SKINS } from "../engine/skins.js";
import { allCountriesSync, countryConfigSync } from "../country.js";
import { countryDisplayName } from "../i18n/lang.js";
import { EXIT_REASONS, EXPECTED_STATED, STATED_REASONS, type ExitReason, type StatedReason } from "../analytics/exitReason.js";
import {
  MOCK_CHANNELS,
  MOCK_MIN_SENDS,
  MOCK_PAGE,
  MOCK_SORTS,
  MOCK_STEPS,
  MOCK_WEIGHTS,
  mockRowMatches,
  sortMockRows,
  type MockCard,
  type MockChannelFilter,
  type MockReport,
  type MockRow,
  type MockSort,
  type MockStep,
  EXIT_SECTIONS,
  REPORT_DIMS,
  REPORT_RANGES,
  REPORT_SEGS,
  type Channel,
  type Device,
  type ExitSection,
  type Hypothesis,
  PANEL_FILTERS,
  summarizePanel,
  PANEL_VIAS,
  type PanelVia,
  type PanelAct,
  type PanelFilter,
  type PanelSession,
  type ReportData,
  type ReportDim,
  type ReportDays,
  type ReportSeg,
  type ReturnRow,
  REPORT_PRESETS,
  type ReportPeriod,
  type ReportPresetKey,
  type StageCounts,
  type OpenSource,
  type CountryCount,
  type ReportCountry,
} from "./reportData.js";

export type ReasonMode = "inf" | "said" | "both";

// ── formatting ────────────────────────────────────────────────────────────────
const pct = (a: number, b: number): string => (b ? `${Math.round((a / b) * 100)}%` : "–");
const pct1 = (a: number, b: number): string => (b ? `${((a / b) * 100).toFixed(1).replace(".", ",")}%` : "–");
const pctV = (v: number): string => (Number.isFinite(v) ? `${v.toFixed(1).replace(".", ",")}%` : "–");
const dec1 = (v: number): string => (Number.isFinite(v) ? v.toFixed(1).replace(".", ",") : "–");
function fmtH(h: number, lang: string): string {
  if (!Number.isFinite(h)) return "–";
  if (h < 1) return T(lang, "{n} perc", { n: Math.round(h * 60) });
  if (h < 48) return T(lang, "{n} óra", { n: dec1(h) });
  return T(lang, "{n} nap", { n: dec1(h / 24) });
}
function fmtS(s: number, lang: string): string {
  if (!Number.isFinite(s)) return "–";
  const r = Math.round(s);
  return r < 60 ? T(lang, "{n} mp", { n: r }) : T(lang, "{m} p {s} mp", { m: Math.floor(r / 60), s: r % 60 });
}
/** Time on the page over a lead's visits, e.g. "1 p 12 mp a lapon" (owner, 2026-12-02). */
const dwellLabel = (lang: string, s: number): string => T(lang, "{t} a lapon", { t: fmtS(s, lang) });
/** "+3,7" / "−2" with the ok/bad TEXT token; null = no comparison (Összes). */
function delta(cur: number, prev: number | null, lang: string, lowerIsBetter = false): string {
  if (prev === null || !Number.isFinite(prev) || !Number.isFinite(cur)) return `<span class="rp-delta rp-delta--flat">—</span>`;
  const d = cur - prev;
  if (Math.abs(d) < 0.05) return `<span class="rp-delta rp-delta--flat">± 0</span>`;
  const good = lowerIsBetter ? d < 0 : d > 0;
  const unit = lowerIsBetter ? T(lang, "óra") : T(lang, "pont");
  return `<span class="rp-delta ${good ? "rp-delta--up" : "rp-delta--dn"}" title="${esc(T(lang, "változás az előző, ugyanakkora időszakhoz"))}">${d > 0 ? "+" : "−"}${dec1(Math.abs(d))} ${esc(unit)}</span>`;
}
const dayLabel = (iso: string): string => `${Number(iso.slice(5, 7))}. ${Number(iso.slice(8, 10))}.`;

// ── labels (data values → words; raw DB values never reach the screen, ADR-0141) ──
const SEG_LABEL = (lang: string): Readonly<Record<string, string>> => ({
  nincs_honlap: T(lang, "Nincs honlap"),
  "0_labnyom": T(lang, "0 lábnyom"),
  van_labnyom: T(lang, "Van lábnyom"),
  elavult: T(lang, "Elavult honlap"),
  ismeretlen: T(lang, "Ismeretlen"),
});
const CHANNEL_LABEL = (lang: string): Readonly<Record<Channel, string>> => ({
  email: T(lang, "E-mail"),
  sms: T(lang, "SMS"),
  mms: T(lang, "MMS"),
  email_sms: T(lang, "E-mail + SMS/MMS"),
  manual: T(lang, "Kézi jelölés"),
});
const DEVICE_LABEL = (lang: string): Readonly<Record<Device, string>> => ({
  mobile: T(lang, "Mobil"),
  tablet: T(lang, "Tablet"),
  desktop: T(lang, "Asztali"),
  bot: T(lang, "Robot"),
  unknown: T(lang, "Ismeretlen"),
});
export const DIM_LABEL = (lang: string): Readonly<Record<ReportDim, string>> => ({
  segment: T(lang, "Szegmens"),
  channel: T(lang, "Csatorna"),
  device: T(lang, "Eszköz"),
  style: T(lang, "Mock-stílus"),
  hour: T(lang, "Küldési óra"),
  country: T(lang, "Ország"),
  mailbox: T(lang, "Címzett postafiókja"),
});
/** The recipient mailbox groups of the letter-open split ("none" = no e-mail went out). */
const MAILBOX_LABEL = (lang: string): Readonly<Record<string, string>> => ({
  gmail: T(lang, "Gmail"),
  other: T(lang, "Egyéb levelező"),
  none: T(lang, "Nem ment e-mail"),
});
/** A country key as the operator reads it: the layer row's name, else the code; "" = unknown. */
function countryLabel(iso: string, lang: string): string {
  if (!iso) return T(lang, "Ismeretlen");
  return countryDisplayName(iso, lang);
}
export const REASON_LABEL = (lang: string): Readonly<Record<ExitReason, string>> => ({
  no_hook: T(lang, "Nem fogta meg"),
  browsed: T(lang, "Nézelődött, nem lépett"),
  played: T(lang, "Konfigurált, nem vette komolyan"),
  price_shock: T(lang, "Ár-sokk"),
  billing_friction: T(lang, "Számlázási súrlódás"),
  domain_gate: T(lang, "Domain-kapu"),
  module_dependency: T(lang, "Modul-függőség"),
  payment_stall: T(lang, "Fizetés-elakadás"),
  escalation_dismissed: T(lang, "Eszkaláció elvetve"),
  technical: T(lang, "Technikai"),
});
export const STATED_LABEL = (lang: string): Readonly<Record<StatedReason, string>> => ({
  expensive: T(lang, "Drága"),
  not_now: T(lang, "Nem időszerű"),
  distrust: T(lang, "Nem bízom / nem értem"),
  have_site: T(lang, "Van honlapom"),
  other: T(lang, "Más"),
});
const SECTION_LABEL = (lang: string): Readonly<Record<ExitSection, string>> => ({
  hero: T(lang, "Hős / főcím"),
  gallery: T(lang, "Galéria"),
  rooms: T(lang, "Szobák / bemutatkozás"),
  booking: T(lang, "Foglalás"),
  amenities: T(lang, "Szolgáltatások"),
  reviews: T(lang, "Vélemények"),
  map: T(lang, "Térkép"),
  contact: T(lang, "Kapcsolat"),
  seam: T(lang, "A honlap-terv vége"),
  plans: T(lang, "Melyik terv legyen?"),
  price: T(lang, "Ár-kártya"),
  faq: T(lang, "Kérdése van?"),
  panel: T(lang, "Ár-panel"),
  billing: T(lang, "Számlázás"),
  payment: T(lang, "Fizetés (Barion)"),
});
function dimValueLabel(dim: ReportDim, key: string, lang: string): string {
  if (dim === "segment") return SEG_LABEL(lang)[key] ?? key;
  if (dim === "channel") return CHANNEL_LABEL(lang)[key as Channel] ?? key;
  if (dim === "device") return DEVICE_LABEL(lang)[key as Device] ?? key;
  if (dim === "style") return SKINS[key]?.label ?? (key === "ismeretlen" ? T(lang, "Ismeretlen") : key);
  if (dim === "country") return countryLabel(key, lang);
  if (dim === "mailbox") return MAILBOX_LABEL(lang)[key] ?? key;
  return key;
}

// ── shell: tabs + filter row ──────────────────────────────────────────────────
const RANGE_LABEL = (d: ReportDays, lang: string): string => (d ? T(lang, "{n} nap", { n: d }) : T(lang, "Összes"));
const PRESET_LABEL = (k: ReportPresetKey, lang: string): string => (k === "today" ? T(lang, "Ma") : RANGE_LABEL(Number(k) as ReportDays, lang));
/** The period as query params: a preset → `days`, a custom window → `from` + `to`. */
const periodParams = (p: ReportPeriod): Record<string, string> =>
  p.key === "custom" ? { from: p.from!, to: p.to! } : { days: p.key };
const qs = (d: ReportData, extra: Record<string, string> = {}): string => {
  // mb = the conversion tree's mailbox filter (ADR-0510): it rides along so the page's other filters keep it.
  const mb: Record<string, string> = d.tree && d.tree.mailbox !== "all" ? { mb: d.tree.mailbox } : {};
  const base: Record<string, string> = { ...periodParams(d.period), dim: d.dim, ...(d.seg === "all" ? {} : { seg: d.seg }), ...ctryParam(d), ...(d.round === "re" ? { kor: "ujra" } : {}), ...mb };
  // A preset chip in `extra` replaces a custom window (and vice versa).
  if ("days" in extra) { delete base.from; delete base.to; }
  const p = new URLSearchParams({ ...base, ...extra });
  return `?${p.toString()}`;
};
/** The country filter as a query param (absent = every country). */
/** "" (no known country) travels as "-" — an empty param would read as "every country". */
const ctryValue = (iso: string): string => (iso === "" ? "-" : iso);
const ctryParam = (d: ReportData): Record<string, string> => (d.country !== undefined && d.country !== "all" ? { ctry: ctryValue(d.country) } : {});
const ctryHidden = (d: ReportData): string =>
  d.country !== undefined && d.country !== "all" ? `<input type="hidden" name="ctry" value="${esc(ctryValue(d.country))}">` : "";
/** Hidden inputs that carry the period through a GET/POST form. */
const periodHidden = (p: ReportPeriod): string =>
  Object.entries(periodParams(p)).map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join("");

export type ReportTab = "/report" | "/report/behaviour" | "/report/mock" | "/report/trial" | "/report/revenue" | "/report/tenants" | "/report/leads" | "/report/experiments";

/**
 * `href` with the shared country filter set (or removed for "all") — every tab link and every
 * in-page filter link carries it, so the choice survives a tab switch (orszag-szuro-forditas ③).
 */
export function withCtry(href: string, ctry: ReportCountry | undefined): string {
  const i = href.indexOf("?");
  const path = i < 0 ? href : href.slice(0, i);
  const p = new URLSearchParams(i < 0 ? "" : href.slice(i + 1));
  if (ctry === undefined || ctry === "all") p.delete("ctry");
  else p.set("ctry", ctryValue(ctry));
  const q = p.toString();
  return q ? `${path}?${q}` : path;
}
/** The country filter as a hidden input of an in-page GET form ("" for every country). */
export function ctryHiddenInput(ctry: ReportCountry | undefined): string {
  return ctry !== undefined && ctry !== "all" ? `<input type="hidden" name="ctry" value="${esc(ctryValue(ctry))}">` : "";
}

/** The Riport tab row — Tölcsér · Viselkedés · Mock (mock-tab README ①) · the coming rounds. */
export function reportTabs(active: ReportTab, funnelQs: string, mockQs: string, lang: string, ctry: ReportCountry = "all"): string {
  const a = (href: ReportTab, q: string, label: string): string =>
    `<a href="${esc(withCtry(`${href}${q}`, ctry))}"${active === href ? ' class="active"' : ""}>${esc(label)}</a>`;
  return (
    `<nav class="con-tabs">` +
    a("/report", funnelQs, T(lang, "Tölcsér")) +
    a("/report/behaviour", funnelQs, T(lang, "Viselkedés")) +
    a("/report/mock", mockQs, T(lang, "Mock")) +
    // ADR-0407: the trial's inside (frozen plan: design-refs/console/proba-riport/).
    a("/report/trial", mockQs.startsWith("?days=") ? mockQs.replace(/&.*$/, "") : "", T(lang, "Próba")) +
    // Subscribers / income / cash-flow forecast (frozen plan: design-refs/console/elofizetok-riport/).
    a("/report/revenue", "", T(lang, "Előfizetők")) +
    // Tenant activity + site visits (frozen plan: design-refs/console/tenant-aktivitas/, 2A).
    a("/report/tenants", "", T(lang, "Tenantok")) +
    // Lead-állomány (frozen plan: design-refs/console/lead-allomany/, 2026-11-12).
    a("/report/leads", "", T(lang, "Lead-állomány")) +
    // Kísérletek — the cold letter's variants (frozen plan: design-refs/console/kiserletek/, ADR-0462).
    a("/report/experiments", "", T(lang, "Kísérletek")) +
    `</nav>`
  );
}

/**
 * THE shared country strip of the Riport (frozen plan: design-refs/console/orszag-szuro-forditas/,
 * „Riport — közös ország-sáv” ①–⑥) — one renderer for all 8 tabs, under the tab row. `counts` =
 * the tab's own rows per country before the country filter (Tölcsér: sent links, Mock: mocks, …);
 * `here` = the tab's current URL (its own filters), each chip only swaps `ctry` on it. Listed: the
 * countries in the data + every live country-layer row (0 = dimmed); unknown only when it has rows.
 * Always shown, even with one country. Links, no JS.
 */
export function reportCountryStrip(here: string, counts: readonly CountryCount[], ctry: ReportCountry | undefined, lang: string): string {
  const sel = ctry ?? "all";
  const by = new Map<string, number>();
  for (const c of counts) by.set(c.iso, (by.get(c.iso) ?? 0) + c.n);
  for (const row of allCountriesSync()) if (!by.has(row.iso2)) by.set(row.iso2, 0);
  if (sel !== "all" && !by.has(sel)) by.set(sel, 0);
  const total = counts.reduce((s, c) => s + c.n, 0);
  // The chosen country stands right after „Mind” — on a phone a 0-count choice would otherwise
  // sit at the far end of the scrolling strip, out of sight.
  const list = [...by.entries()].sort(
    (a, b) => Number(b[0] === sel) - Number(a[0] === sel) || b[1] - a[1] || (a[0] === "" ? 1 : b[0] === "" ? -1 : a[0].localeCompare(b[0])),
  );
  const chip = (key: ReportCountry, inner: string, n: number, title: string): string => {
    const on = key === sel;
    // Dimmed = a country with no rows here; „Mind” never dims.
    return (
      `<a class="rp-cc${n || key === "all" ? "" : " rp-cc--off"}${on ? " on" : ""}" href="${esc(withCtry(here, key))}"${on ? ' aria-current="true"' : ""}${title ? ` title="${esc(title)}"` : ""}>` +
      `${inner} <span class="rp-cc__n">${n}</span></a>`
    );
  };
  const chips =
    chip("all", esc(T(lang, "Mind")), total, "") +
    list
      .map(([iso, n]) => {
        const name = countryLabel(iso, lang);
        return chip(iso, `<span class="rp-cc__iso">${esc(iso || "?")}</span><span class="rp-cc__nm">${esc(name)}</span>`, n, name);
      })
      .join("");
  const scope =
    sel === "all"
      ? esc(T(lang, "Minden ország együtt. A választás minden riport-fülre érvényes."))
      : `<b>${esc(T(lang, "Csak {c}", { c: countryLabel(sel, lang) }))}</b> — ${esc(T(lang, "minden riport-fülön, amíg vissza nem állítod „Mind”-re."))}`;
  return (
    `<div class="rp-cbar" role="group" aria-label="${esc(T(lang, "Ország"))}"><span class="rp-cbar__l">${esc(T(lang, "Ország"))}</span>${chips}</div>` +
    `<p class="rp-cscope">${scope}</p>`
  );
}

function shell(d: ReportData, active: "/report" | "/report/behaviour", body: string, lang: string): string {
  // The Mock/Próba tabs know only the rolling presets: hand them over when one is on.
  const mockQs = ["7", "30", "90", "0"].includes(d.period.key) ? `?days=${d.period.key}` : "";
  const tabs = reportTabs(active, qs(d), mockQs, lang, d.country);
  const base = active;
  // The shared country strip (orszag-szuro-forditas ①): sent links per lead country in the window.
  const strip = reportCountryStrip(`${base}${qs(d)}`, (d.countries ?? []).map((c) => ({ iso: c.iso, n: c.sent })), d.country, lang);
  const ranges = REPORT_PRESETS.map(
    (r) => `<a href="${base}${qs(d, { days: r })}"${r === d.period.key ? ' class="on"' : ""}>${esc(PRESET_LABEL(r, lang))}</a>`,
  ).join("");
  // Custom window: two date fields, own GET form (no JS needed); the other filters ride along.
  const today = todayIn(APP_TZ, d.now);
  const custom = d.period.key === "custom";
  const re = d.round === "re";
  const korHidden = re ? `<input type="hidden" name="kor" value="ujra">` : "";
  const dates =
    `<form class="rp-dates${custom ? " on" : ""}" method="get" action="${base}" aria-label="${esc(T(lang, "Egyedi időszak"))}">` +
    `<input type="hidden" name="dim" value="${esc(d.dim)}">${d.seg === "all" ? "" : `<input type="hidden" name="seg" value="${esc(d.seg)}">`}${ctryHidden(d)}${korHidden}` +
    `<input type="date" name="from" value="${esc(d.period.from ?? "")}" max="${today}" required aria-label="${esc(T(lang, "Kezdőnap"))}">` +
    `<span aria-hidden="true">–</span>` +
    `<input type="date" name="to" value="${esc(d.period.to ?? "")}" max="${today}" required aria-label="${esc(T(lang, "Utolsó nap"))}">` +
    `<button type="submit" class="citui-btn citui-btn--ghost">${esc(T(lang, "Szűrés"))}</button></form>`;
  const dims = REPORT_DIMS.map(
    (k) => `<option value="${k}"${k === d.dim ? " selected" : ""}>${esc(T(lang, "Bontás: {dim}", { dim: DIM_LABEL(lang)[k].toLowerCase() }))}</option>`,
  ).join("");
  const segOpt = (k: ReportSeg, label: string): string => `<option value="${k}"${k === d.seg ? " selected" : ""}>${esc(label)}</option>`;
  const segs =
    segOpt("all", T(lang, "Lead típus: mind")) +
    REPORT_SEGS.map((k) => segOpt(k, T(lang, "Lead típus: {s}", { s: SEG_LABEL(lang)[k]!.toLowerCase() }))).join("");
  // The country rides along as a hidden input (the shared strip above sets it).
  const filter =
    `<form class="rp-filt" method="get" action="${base}">` +
    periodHidden(d.period) + korHidden + ctryHidden(d) +
    `<div class="rp-chips" role="group" aria-label="${esc(T(lang, "Időszak"))}">${ranges}</div>` +
    `<select name="seg" aria-label="${esc(T(lang, "Lead típus"))}" onchange="this.form.submit()"${d.seg === "all" ? "" : ' class="on"'}>${segs}</select>` +
    `<select name="dim" aria-label="${esc(T(lang, "Bontás"))}" onchange="this.form.submit()">${dims}</select>` +
    `<noscript><button type="submit" class="citui-btn citui-btn--ghost">${esc(T(lang, "Alkalmaz"))}</button></noscript>` +
    (re
      ? `<span class="rp-filt__n"><b class="rp-kor-tag">${esc(T(lang, "Újrakeresés"))}</b>${esc(T(lang, "{n} utánkövető levél ment ki az időszakban · mind olyan leadnek, aki az első megkeresés linkjét 14 napig nem nyitotta meg", { n: d.counts.sent }))}</span>`
      : `<span class="rp-filt__n">${esc(T(lang, "{n} követett link az időszakban · csak KIKÜLDÖTT linkek (saját megnyitás, teszt nem számít)", { n: d.counts.sent }))}</span>`) +
    `</form>`;
  // „Melyik kör?” (frozen plan: assets/design-refs/console/ujrakereses-meres/, A) — Tölcsér only.
  const korSwitch = d.peer
    ? (() => {
        const nFirst = re ? d.peer.counts.sent : d.counts.sent;
        const nRe = re ? d.counts.sent : d.peer.counts.sent;
        const link = (k: "first" | "re", label: string, n: number): string => {
          const p = new URLSearchParams(qs(d).slice(1));
          if (k === "re") p.set("kor", "ujra");
          else p.delete("kor");
          const q = p.toString();
          return `<a href="${base}${q ? `?${q}` : ""}" class="rp-kor__b${k === "re" ? " rp-kor__b--re" : ""}${(k === "re") === re ? " on" : ""}"${(k === "re") === re ? ' aria-current="true"' : ""}>${esc(label)} <small>${n}</small></a>`;
        };
        const why = re
          ? T(lang, "Az utánkövető levél: csak a levél kiküldése utáni események, a reakcióidő a levél küldésétől.")
          : T(lang, "Az első kiküldés: e-mail, SMS/MMS, Viber, WhatsApp. Az utánkövető levél utáni események nem számítanak bele.");
        return (
          `<div class="rp-kor"><span class="rp-kor__l">${esc(T(lang, "Melyik kör?"))}</span>` +
          `<div class="rp-kor__seg" role="group" aria-label="${esc(T(lang, "Melyik kör?"))}">${link("first", T(lang, "Első megkeresés"), nFirst)}${link("re", T(lang, "Újrakeresés"), nRe)}</div>` +
          `<span class="rp-kor__why">${esc(why)}</span></div>`
        );
      })()
    : "";
  const periodNote = custom
    ? T(lang, "Kiküldve {a} – {b} között", { a: dayLabel(d.period.from!), b: dayLabel(d.period.to!) })
    : d.period.key === "today"
      ? re
        ? T(lang, "Ma kiment utánkövető levelek ({a})", { a: dayLabel(today) })
        : T(lang, "Ma kiküldött megkeresések ({a})", { a: dayLabel(today) })
      : "";
  return layout(
    T(lang, "Megkeresés-riport"),
    `<div class="con-ph"><h1>${esc(T(lang, "Megkeresés-riport"))} ${helpLink("console.report")}</h1></div>${tabs}${strip}${korSwitch}${filter}<div class="rp-filt rp-filt--dates">${dates}${periodNote ? `<span class="rp-filt__n">${esc(periodNote)}</span>` : ""}</div>${body}`,
    { active },
  );
}

// ── small chart pieces ────────────────────────────────────────────────────────
function sparkline(vals: readonly number[]): string {
  const w = 120;
  const h = 26;
  const mx = Math.max(1, ...vals);
  const n = Math.max(2, vals.length);
  const pts = vals.map((v, i) => `${((i / (n - 1)) * w).toFixed(1)},${(h - 2 - (v / mx) * (h - 4)).toFixed(1)}`).join(" ");
  return `<svg class="rp-spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="var(--citui-link-ink)" stroke-width="2" stroke-linejoin="round"/></svg>`;
}
/** Heat cell: one hue, intensity = ratio / max (sequential, dataviz rule). */
const heatCell = (ratio: number, maxRatio: number, label: string): string => {
  // The mix is capped at 40 % so --citui-ink stays ≥ 4.5:1 on the deepest cell in BOTH
  // themes (console-dark-scan 2026-10-04: a 70 % cell with inverse ink measured 2.94:1 dark).
  const a = Math.max(0, Math.min(1, maxRatio ? ratio / maxRatio : 0));
  const mix = Math.round(a * 40);
  return `<span class="rp-heat" style="background:color-mix(in srgb, var(--citui-link-ink) ${mix}%, var(--citui-panel))">${esc(label)}</span>`;
};
const bar = (widthPct: number, cls = ""): string =>
  `<i class="rp-bar__fill ${cls}" style="width:${Math.max(0, Math.min(100, widthPct)).toFixed(1)}%"></i>`;

// ── Tölcsér page (B — question-first) ─────────────────────────────────────────
const HYP_TEXT = (lang: string): Readonly<Record<Hypothesis["key"], { q: string; m: string }>> => ({
  mail_open_rate: { q: T(lang, "Megnyitotta-e a levelet?"), m: T(lang, "levél-megnyitás / kiküldött levél") },
  open_rate: { q: T(lang, "Megfogja-e a levél?"), m: T(lang, "megnyitás / kiküldött") },
  return_rate: { q: T(lang, "Visszatér-e?"), m: T(lang, "visszatérő / megnyitó") },
  deep_rate: { q: T(lang, "Belenyúl-e a modulokba?"), m: T(lang, "elmélyülő / megnyitó") },
  trial_rate: { q: T(lang, "Kipróbálja-e?"), m: T(lang, "próba / kiküldött") },
  order_rate: { q: T(lang, "Megrendeli-e?"), m: T(lang, "rendelés / kiküldött") },
  paid_rate: { q: T(lang, "Ki is fizeti?"), m: T(lang, "fizetve / rendelés") },
  first_open_hours: { q: T(lang, "Gyorsan reagál-e?"), m: T(lang, "medián küldés → 1. megnyitás") },
});
const VERDICT = (lang: string): Readonly<Record<Hypothesis["verdict"], { label: string; cls: string }>> => ({
  above: { label: T(lang, "cél felett"), cls: "ok" },
  near: { label: T(lang, "közelít"), cls: "warn" },
  below: { label: T(lang, "cél alatt"), cls: "bad" },
  none: { label: T(lang, "nincs adat"), cls: "" },
});

function hypothesisCards(d: ReportData, lang: string): string {
  const tx = HYP_TEXT(lang);
  const vd = VERDICT(lang);
  return `<div class="rp-hyp">${d.hypotheses
    .map((h) => {
      const lower = h.direction === "lower";
      const value = lower ? fmtH(h.value, lang) : pctV(h.value);
      const mx = lower ? Math.max(h.target * 2, Number.isFinite(h.value) ? h.value : 0, 1) : 100;
      const fill = Number.isFinite(h.value) ? Math.min(100, (h.value / mx) * 100) : 0;
      const mark = Math.min(100, (h.target / mx) * 100);
      const v = vd[h.verdict];
      const sub = lower
        ? T(lang, "{n} megnyitás · a kisebb a jobb", { n: h.num })
        : `${h.num} / ${h.den}`;
      const change = delta(h.value, h.prevValue, lang, lower);
      // The follow-up round compares with the first round over the same window (plan A, point 5).
      const peerH = d.round === "re" ? d.peer?.hypotheses.find((x) => x.key === h.key) : undefined;
      const changeNote = peerH
        ? esc(T(lang, "az első körben: {v}", { v: lower ? fmtH(peerH.value, lang) : pctV(peerH.value) }))
        : !d.days
        ? change
        : d.period.key === "today"
          ? T(lang, "{d} a tegnapihoz", { d: change })
          : T(lang, "{d} az előző {n} naphoz", { d: change, n: d.days });
      return (
        `<div class="rp-hcard rp-hcard--${v.cls || "none"}" data-hyp="${h.key}"><div class="rp-hcard__q">${esc(tx[h.key].q)}</div><div class="rp-hcard__m">${esc(tx[h.key].m)}</div>` +
        `<div class="rp-hcard__v"><b>${esc(value)}</b><span class="rp-pill rp-pill--${v.cls}"><i></i>${esc(v.label)}</span></div>` +
        `<div class="rp-meter" title="${esc(T(lang, "cél: {t}", { t: lower ? fmtH(h.target, lang) : `${h.target}%` }))}">${bar(fill)}<em style="left:${mark.toFixed(1)}%" data-l="${esc(T(lang, "cél {t}", { t: lower ? fmtH(h.target, lang) : `${h.target}%` }))}"></em></div>` +
        `<div class="rp-hcard__m rp-hcard__sub">${esc(sub)} · ${changeNote}</div>${mailCardExtra(d, h.key, lang)}${sparkline(h.weekly)}</div>`
      );
    })
    .join("")}</div>`;
}

/** The letter-open lines under two cards: the mailbox split + the informational fetches on the
 *  letter card, „kattintott / megnyitotta a levelet” on the mock-open card. */
function mailCardExtra(d: ReportData, key: Hypothesis["key"], lang: string): string {
  const c = d.counts;
  if (key === "mail_open_rate") {
    if (!c.mailSent) {
      return `<div class="rp-hcard__m rp-hcard__sub">${esc(d.round === "re" ? T(lang, "Az utánkövető levélben nincs mérhető kép.") : T(lang, "Az időszakban nem ment ki mért levél."))}</div>`;
    }
    const g = d.mailByDomain.gmail;
    const o = d.mailByDomain.other;
    const split = T(lang, "Gmail {g} ({gn}/{gd}) · egyéb {o} ({on}/{od})", { g: pct(g.mailOpened, g.mailSent), gn: g.mailOpened, gd: g.mailSent, o: pct(o.mailOpened, o.mailSent), on: o.mailOpened, od: o.mailSent });
    const info = T(lang, "nem számít megnyitásnak: Apple-előtöltés {a} · robot {b}", { a: c.mailPrefetch, b: c.mailBot });
    const since = d.mailSince ? T(lang, "{d} óta mérjük; képblokkoló levelezőnél alulszámol", { d: dayLabel(d.mailSince) }) : "";
    return (
      `<div class="rp-hcard__m rp-hcard__sub">${esc(split)}</div>` +
      `<div class="rp-hcard__m rp-hcard__sub rp-hcard__faint">${esc(info)}</div>` +
      (since ? `<div class="rp-hcard__m rp-hcard__sub rp-hcard__warn">${esc(since)}</div>` : "")
    );
  }
  if (key === "open_rate" && c.mailSent) {
    const unseen = c.mailClickedUnseen ? ` · ${T(lang, "+{n} kattintó levél-megnyitás nélkül", { n: c.mailClickedUnseen })}` : "";
    return `<div class="rp-hcard__m rp-hcard__sub">${esc(T(lang, "kattintott / megnyitotta a levelet: {p} ({a}/{b})", { p: pct1(c.mailClicked, c.mailOpened), a: c.mailClicked, b: c.mailOpened }))}${esc(unseen)}</div>`;
  }
  return "";
}

function returnsPanel(d: ReportData, lang: string): string {
  const total = d.counts.opened;
  const srcLab = OPEN_SOURCE_LABEL(lang);
  const label = (k: ReturnRow["visits"]): string =>
    k === "1" ? T(lang, "1 látogatás") : k === "2" ? T(lang, "2 látogatás") : k === "3" ? T(lang, "3 látogatás") : T(lang, "4+ látogatás");
  // Each bucket opens (no JS, <details>) into the leads behind it; a name leads to that
  // lead's activity report (owner, 2026-11-04).
  const rows = d.returns
    .map((r, i) => {
      const w = total ? Math.max(1.5, (r.prospects / total) * 100) : 0;
      const lb = label(r.visits);
      const row =
        `<div class="rp-frow__l">${esc(lb)}<small>${esc(T(lang, "{n} rendelés", { n: r.ordered }))}</small></div>` +
        `<div class="rp-bar rp-bar--tall">${bar(w, `rp-ramp-${i + 2}`)}<b class="rp-bar__n${w > 18 ? "" : " rp-bar__n--out"}"${w > 18 ? "" : ` style="left:calc(${w.toFixed(1)}% + 8px)"`}>${r.prospects}</b><span class="rp-bar__r">${esc(T(lang, "rendel: {p}", { p: pct(r.ordered, r.prospects) }))}</span></div>`;
      const title = esc(T(lang, "{label}: {n} lead, ebből rendelt {o}", { label: lb, n: r.prospects, o: r.ordered }));
      if (!r.leads.length) return `<div class="rp-frow" title="${title}">${row}</div>`;
      const items = r.leads
        .map(
          (l) =>
            `<li><a href="/prospect/${esc(l.prospectId)}/activity">${esc(l.leadName)}</a>` +
            `${l.ordered ? ` <span class="rp-pill rp-pill--ok rp-pill--xs">${esc(T(lang, "rendelt"))}</span>` : ""}` +
            l.sources
              .map(
                (s) =>
                  ` <span class="rp-pill rp-pill--xs rp-src" title="${esc(T(lang, "{n} látogatás ezen a linken: {c}", { n: s.visits, c: srcLab[s.source] }))}"><b class="rp-os-dot rp-os-${s.source}"></b>${esc(srcLab[s.source])}${s.visits > 1 && l.sources.length > 1 ? ` ×${s.visits}` : ""}</span>`,
              )
              .join("") +
            `<span class="rp-ret__m">${esc(T(lang, "{n} látogatás", { n: l.visits }))}${l.lastVisitAt ? ` · ${esc(T(lang, "utoljára {t}", { t: whenLabel(l.lastVisitAt) }))}` : ""} · ${esc(dwellLabel(lang, l.dwellSeconds))} · <a href="/lead/${esc(l.leadId)}">${esc(T(lang, "lead-lap"))}</a> · <a href="/prospect/${esc(l.prospectId)}/megkereso" target="_blank" rel="noopener">${esc(T(lang, "Megkereső link megnyitása (nem számít kattintásnak)"))}</a></span></li>`,
        )
        .join("");
      return `<details class="rp-ret"><summary class="rp-frow" title="${title}">${row}</summary><ul class="rp-ret__list">${items}</ul></details>`;
    })
    .join("");
  const e = d.escalation;
  const note = e.shown
    ? T(lang, "Eszkalációs ajánlat (N. látogatás, kedvezménnyel): {s} leadnek jelent meg, {c} kattintott rá ({p}), {o} rendelt belőlük. Elvetette: {x}.", { s: e.shown, c: e.cta, p: pct(e.cta, e.shown), o: e.ordered, x: e.dismissed })
    : T(lang, "Eszkalációs ajánlat ebben az időszakban még nem jelent meg senkinek.");
  return `<div class="panel"><h2>${esc(T(lang, "Visszatérés"))} <span class="rp-q">${esc(T(lang, "— hányadik látogatásnál születik a rendelés"))}</span></h2><div class="rp-fun">${rows}</div><p class="mut small rp-note">${esc(T(lang, "Egy sávra kattintva: a leadek névsora; a névre kattintva a lead riportja."))}</p><p class="mut small rp-note">${esc(note)}</p></div>`;
}

function dimPanel(d: ReportData, lang: string): string {
  const mx = Math.max(1, ...d.dims.map((r) => r.counts.sent));
  const row = (label: string, c: StageCounts, tot = false): string =>
    `<tr${tot ? ' class="rp-tot"' : ""}><td>${esc(label)}</td><td class="num"><span class="rp-mini" style="width:${((c.sent / mx) * 48).toFixed(0)}px"></span>${c.sent}</td><td class="num"${c.mailSent ? ` title="${esc(`${c.mailOpened} / ${c.mailSent}`)}"` : ""}>${pct(c.mailOpened, c.mailSent)}</td><td class="num">${pct(c.opened, c.sent)}</td><td class="num">${pct(c.deep, c.opened)}</td><td class="num">${pct1(c.trialed, c.sent)}</td><td class="num">${pct1(c.ordered, c.sent)}</td><td class="num">${pct1(c.paid, c.sent)}</td></tr>`;
  return (
    `<div class="panel"><h2>${esc(T(lang, "Bontás"))} <span class="rp-q">${esc(T(lang, "— {dim} szerint", { dim: DIM_LABEL(lang)[d.dim].toLowerCase() }))}</span></h2>` +
    `<div class="tblwrap"><table class="rp-tbl"><thead><tr><th>${esc(DIM_LABEL(lang)[d.dim])}</th><th class="num">${esc(T(lang, "Kiküldve"))}</th><th class="num">${esc(T(lang, "Levelet megnyitotta"))}</th><th class="num">${esc(T(lang, "Megnyitva"))}</th><th class="num">${esc(T(lang, "Elmélyült"))}</th><th class="num">${esc(T(lang, "Próba"))}</th><th class="num">${esc(T(lang, "Rendelés"))}</th><th class="num">${esc(T(lang, "Fizetve"))}</th></tr></thead>` +
    `<tbody>${row(T(lang, "ÖSSZES"), d.counts, true)}${d.dims.map((r) => row(dimValueLabel(d.dim, r.key, lang), r.counts)).join("")}</tbody></table></div>` +
    `<p class="mut small rp-note">${esc(T(lang, "A tölcsér sosem lép vissza: a szám azt jelenti, hogy a lead LEGALÁBB eddig eljutott."))}</p>` +
    (d.counts.openedUncertain
      ? `<p class="mut small rp-note">${esc(T(lang, "Bizonytalan, nem számít megnyitásnak: {n} lead mock-nézése a tulaj Gmail-másolatából jöhetett (2026-11-09 és 11-30 között a másolat linkje nem volt saját nézésnek jelölve; Android + Chrome a Gmail-appból). A régebbi számok a tulaj nézéseit is tartalmazhatják.", { n: d.counts.openedUncertain }))}</p>`
      : "") +
    `<p class="mut small rp-note">${esc(T(lang, "„Levelet megnyitotta”: a mért levelek közül hányat nyitott meg egy ember (a levél képe letöltődött), csak e-mailnél. A „Megnyitva” a mock megnyitása. Képblokkoló levelezőnél a levél-megnyitás nem látszik, ezért alulszámol."))}</p></div>`
  );
}

function cohortPanel(d: ReportData, lang: string): string {
  const rows = d.cohorts
    .map(
      (c) =>
        `<tr><td>${esc(dayLabel(c.weekStart))} – ${esc(dayLabel(c.weekEnd))}${c.open ? ` <span class="rp-pill rp-pill--warn rp-pill--xs" title="${esc(T(lang, "A 30 napos ablak még nem telt le"))}">${esc(T(lang, "nyitott"))}</span>` : ""}</td>` +
        `<td class="num">${c.sent}</td><td class="num">${heatCell(c.opened7 / c.sent, 0.7, pct(c.opened7, c.sent))}</td><td class="num">${heatCell(c.trialed14 / c.sent, 0.12, pct(c.trialed14, c.sent))}</td><td class="num">${heatCell(c.ordered14 / c.sent, 0.12, pct(c.ordered14, c.sent))}</td><td class="num">${heatCell(c.paid30 / c.sent, 0.1, pct(c.paid30, c.sent))}</td><td>${esc(fmtH(c.firstOpenMedianHours, lang))}</td></tr>`,
    )
    .join("");
  return (
    `<div class="panel"><h2>${esc(T(lang, "Kohorsz"))} <span class="rp-q">${esc(T(lang, "— küldési hét szerint: javul-e a kör, nem csak az összeg"))}</span></h2>` +
    `<div class="tblwrap"><table class="rp-tbl"><thead><tr><th>${esc(T(lang, "Küldés hete"))}</th><th class="num">${esc(T(lang, "Kiküldve"))}</th><th class="num">${esc(T(lang, "Megnyitás 7 n."))}</th><th class="num">${esc(T(lang, "Próba 14 n."))}</th><th class="num">${esc(T(lang, "Rendelés 14 n."))}</th><th class="num">${esc(T(lang, "Fizetve 30 n."))}</th><th>${esc(T(lang, "1. megnyitás"))}</th></tr></thead><tbody>${rows || `<tr><td colspan="7" class="mut">${esc(T(lang, "Még nincs kiküldött megkeresés."))}</td></tr>`}</tbody></table></div>` +
    `<p class="mut small rp-note">${esc(T(lang, "A friss hetek ablaka még nyitott — a sor jelzi, ha a 30 nap nem telt le."))}</p></div>`
  );
}

/** Sends/opens per day + the owner's notes as markers. Two SVGs (wide / narrow), the container picks one. */
function timelineSvg(d: ReportData, lang: string, W: number): string {
  const H = 150;
  const padL = 26;
  const padB = 20;
  const iw = W - padL - 6;
  const ih = H - padB - 8;
  const days = d.timeline;
  const n = days.length;
  const mx = Math.max(2, ...days.map((p) => Math.max(p.sent, p.opened)));
  const bw = iw / n;
  const y = (v: number): number => 8 + ih - (v / mx) * ih;
  const bars = days
    .map(
      (p, i) =>
        `<g><title>${esc(T(lang, "{day} · kiküldve {s} · megnyitás {o}", { day: dayLabel(p.day), s: p.sent, o: p.opened }))}</title>` +
        `<rect x="${(padL + i * bw).toFixed(1)}" y="0" width="${bw.toFixed(1)}" height="${H}" fill="transparent"/>` +
        `<rect x="${(padL + i * bw + 1).toFixed(1)}" y="${y(p.sent).toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${(ih + 8 - y(p.sent)).toFixed(1)}" rx="2" fill="color-mix(in srgb, var(--citui-muted) 22%, var(--citui-panel))"/></g>`,
    )
    .join("");
  const line = days.map((p, i) => `${(padL + i * bw + bw / 2).toFixed(1)},${y(p.opened).toFixed(1)}`).join(" ");
  const grid = [0, 0.5, 1]
    .map((f) => `<line x1="${padL}" x2="${W - 6}" y1="${y(mx * f).toFixed(1)}" y2="${y(mx * f).toFixed(1)}" stroke="color-mix(in srgb, var(--citui-muted) 18%, transparent)" stroke-width="1"/><text x="${padL - 4}" y="${(y(mx * f) + 3).toFixed(1)}" text-anchor="end" font-size="9" fill="var(--citui-muted)">${Math.round(mx * f)}</text>`)
    .join("");
  const step = Math.ceil(n / (W < 520 ? 4 : 7));
  const labs = days.map((p, i) => (i % step === 0 ? `<text x="${(padL + i * bw + bw / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="9" fill="var(--citui-muted)">${esc(dayLabel(p.day))}</text>` : "")).join("");
  const notes = d.notes
    .map((nt) => {
      const i = days.findIndex((p) => p.day === nt.day);
      if (i < 0) return "";
      const x = padL + (i + 0.5) * bw;
      const txt = nt.text.length > 34 ? `${nt.text.slice(0, 33)}…` : nt.text;
      return `<g><title>${esc(`${dayLabel(nt.day)} — ${nt.text}`)}</title><line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="6" y2="${ih + 8}" stroke="var(--citui-warn)" stroke-width="2" stroke-dasharray="3 3"/><text x="${(x + 4).toFixed(1)}" y="14" font-size="9" fill="var(--citui-warn-ink)">${esc(txt)}</text></g>`;
    })
    .join("");
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(T(lang, "Kiküldés és megnyitás naponta"))}">${grid}${bars}<polyline points="${line}" fill="none" stroke="var(--citui-link-ink)" stroke-width="2" stroke-linejoin="round"/>${notes}${labs}</svg>`;
}

function timelinePanel(d: ReportData, lang: string, today: string): string {
  return (
    `<div class="panel"><h2>${esc(T(lang, "Pilot-napló"))} <span class="rp-q">${esc(T(lang, "— mi történt, és mi változott utána"))}</span></h2>` +
    `<div class="rp-chart rp-chart--wide">${timelineSvg(d, lang, 720)}</div><div class="rp-chart rp-chart--narrow">${timelineSvg(d, lang, 360)}</div>` +
    `<div class="rp-legend"><span><i style="background:color-mix(in srgb, var(--citui-muted) 22%, var(--citui-panel))"></i>${esc(T(lang, "kiküldés / nap"))}</span><span><i class="rp-legend__ln" style="background:var(--citui-link-ink)"></i>${esc(T(lang, "megnyitás / nap"))}</span><span><i class="rp-legend__ln" style="background:var(--citui-warn)"></i>${esc(T(lang, "jegyzet (a te megjegyzésed)"))}</span></div>` +
    `<form class="rp-notes" method="post" action="/report/note">${periodHidden(d.period)}<input type="hidden" name="dim" value="${esc(d.dim)}"><input type="hidden" name="seg" value="${esc(d.seg)}">${ctryHidden(d)}` +
    `<input type="date" name="day" value="${esc(today)}" aria-label="${esc(T(lang, "Nap"))}" required>` +
    `<input type="text" name="text" maxlength="80" required placeholder="${esc(T(lang, "Jegyzet, pl. „Tárgymező csere: személyes megszólítás”"))}" aria-label="${esc(T(lang, "Jegyzet"))}">` +
    `<button type="submit" class="citui-btn citui-btn--ghost">${esc(T(lang, "Jegyzet hozzáadása"))}</button></form></div>`
  );
}

// ── Honnan nyitották (frozen plan: assets/design-refs/console/honnan-nyitottak/, B) ──
const OPEN_SOURCE_LABEL = (lang: string): Readonly<Record<OpenSource, string>> => ({
  email: T(lang, "E-mail"),
  sms: T(lang, "SMS"),
  viber: T(lang, "Viber"),
  whatsapp: T(lang, "WhatsApp"),
  followup: T(lang, "Utánkövető levél"),
  behavior: T(lang, "Viselkedés-üzenet"),
  unknown: T(lang, "Nem eldönthető"),
});
/** Toggles a row's lead list (the table cannot hold a <details>); measurement-free. */
const OPEN_SOURCE_JS =
  `document.querySelectorAll('[data-os-tbl]').forEach(function(t){t.addEventListener('click',function(e){` +
  `if(e.target.closest('a'))return;var tr=e.target.closest('tr');var b=tr&&tr.querySelector('button[data-os]');if(!b)return;var s=t.querySelector('[data-os-sub="'+b.dataset.os+'"]');if(!s)return;` +
  `s.hidden=!s.hidden;b.setAttribute('aria-expanded',String(!s.hidden))})});` +
  // The dashboard's „Megnyitás csatornánként” tile links here with #os-<channel>: unfold that row.
  `(function(){var m=/^#os-(\\w+)$/.exec(location.hash);if(!m)return;var b=document.querySelector('button[data-os="'+m[1]+'"]');var s=document.querySelector('[data-os-sub="'+m[1]+'"]');` +
  `if(b&&s){s.hidden=false;b.setAttribute('aria-expanded','true')}})()`;

function openSourcePanel(d: ReportData, lang: string): string {
  const lab = OPEN_SOURCE_LABEL(lang);
  const openers = d.counts.opened;
  // The first round is cut at the follow-up letter, so its row would only ever read 0 (plan point 3).
  const rows = d.round === "re" ? d.openSources.filter((r) => r.source === "followup" || r.got !== 0 || r.openers) : d.openSources.filter((r) => r.source !== "followup");
  const total = rows.reduce((a, r) => a + r.openers, 0);
  const stack = rows
    .filter((r) => r.openers)
    .map((r) => {
      const w = total ? (r.openers / total) * 100 : 0;
      return `<i class="rp-os-${r.source}" style="width:${w.toFixed(2)}%" title="${esc(`${lab[r.source]}: ${r.openers}`)}">${w > 12 ? r.openers : ""}</i>`;
    })
    .join("");
  const legend = rows
    .map((r) => `<span${r.openers ? "" : ' class="rp-os-dim"'}><b class="rp-os-${r.source}"></b>${esc(lab[r.source])} ${r.openers}</span>`)
    .join("");
  const body = rows
    .map((r) => {
      const unk = r.source === "unknown";
      const rate = unk ? T(lang, "{p}*", { p: pct1(r.openers, openers) }) : r.got ? pct1(r.openers, r.got) : "–";
      const basis = unk || !r.openers
        ? "—"
        : [r.sure ? T(lang, "biztos {n}", { n: r.sure }) : "", r.inferred ? T(lang, "következtetett {n}", { n: r.inferred }) : ""].filter(Boolean).join(" · ");
      const name = r.openers
        ? `<button type="button" class="rp-os-btn" data-os="${r.source}" aria-expanded="false"><b class="rp-os-${r.source} rp-os-dot"></b>${esc(lab[r.source])}</button>`
        : `<b class="rp-os-${r.source} rp-os-dot"></b>${esc(lab[r.source])}`;
      const tr =
        `<tr id="os-${r.source}"${r.openers ? "" : ' class="rp-os-dim"'}><td>${name}</td><td class="num">${r.got === null ? "—" : r.got}</td>` +
        `<td class="num"><b>${r.openers}</b></td><td class="num">${esc(rate)}</td><td class="num rp-os-hm">${r.views}</td><td class="rp-os-hm small mut">${esc(basis)}</td></tr>`;
      if (!r.openers) return tr;
      const items = r.leads
        .map(
          (l) =>
            `<li><a href="/prospect/${esc(l.prospectId)}/activity">${esc(l.leadName)}</a>` +
            `${l.sure ? ` <span class="rp-pill rp-pill--ok rp-pill--xs">${esc(T(lang, "biztos"))}</span>` : ""}` +
            `<span class="rp-ret__m">${esc(T(lang, "{n} megnyitás", { n: l.visits }))} · ${esc(T(lang, "utoljára {t}", { t: whenLabel(l.lastVisitAt) }))} · ${esc(dwellLabel(lang, l.dwellSeconds))} · <a href="/lead/${esc(l.leadId)}">${esc(T(lang, "lead-lap"))}</a> · <a href="/prospect/${esc(l.prospectId)}/megkereso" target="_blank" rel="noopener">${esc(T(lang, "Megkereső link megnyitása (nem számít kattintásnak)"))}</a></span></li>`,
        )
        .join("");
      return `${tr}<tr class="rp-os-sub" data-os-sub="${r.source}" hidden><td colspan="6"><ul class="rp-ret__list">${items}</ul></td></tr>`;
    })
    .join("");
  const note = T(
    lang,
    "Egy sorra kattintva: a leadek névsora; a névre kattintva a lead riportja. Egy lead több sorban is szerepelhet (pl. előbb az e-mailből, később az SMS-ből nyitott). „Biztos” = a link csatorna-jelet hordozott (2026-11-09 óta minden kiküldésnél); „következtetett” = régebbi küldés: a megnyitás előtt csak ez az egy csatorna vitte ki a linket, vagy a levelezőprogram küldte át. „Nem eldönthető” = régebbi küldés, amely előtt több csatornán is ugyanaz a link ment ki. * a megnyitók arányában.",
  );
  return (
    `<div class="panel" id="honnan"><h2>${esc(T(lang, "Honnan nyitották"))} <span class="rp-q">${esc(T(lang, "— a {n} megnyitó lead csatorna szerint", { n: openers }))}</span></h2>` +
    (total ? `<div class="rp-os-stack">${stack}</div>` : "") +
    `<div class="rp-os-leg">${legend}</div>` +
    `<table class="rp-tbl rp-os-tbl" data-os-tbl><thead><tr><th>${esc(T(lang, "Csatorna"))}</th><th class="num">${esc(T(lang, "Kapta"))}</th><th class="num">${esc(T(lang, "Megnyitotta innen"))}</th><th class="num">${esc(T(lang, "Arány"))}</th><th class="num rp-os-hm">${esc(T(lang, "Megnyitás"))}</th><th class="rp-os-hm">${esc(T(lang, "Alap"))}</th></tr></thead><tbody>${body}</tbody></table>` +
    `<p class="mut small rp-note">${esc(note)}</p><script>${OPEN_SOURCE_JS}</script></div>`
  );
}

export function reportFunnelPage(d: ReportData, today: string): string {
  const lang = consoleLang();
  // Owner 2026-12-01: the conversion tree section is off the page (it only distracted).
  const body =
    hypothesisCards(d, lang) +
    `<div class="rp-grid2 rp-grid2--stack">${returnsPanel(d, lang)}${dimPanel(d, lang)}</div>` +
    openSourcePanel(d, lang) +
    cohortPanel(d, lang) +
    timelinePanel(d, lang, today);
  return shell(d, "/report", body, lang);
}

// ── Viselkedés page ───────────────────────────────────────────────────────────
const kbox = (t: string, v: string, sub: string): string =>
  `<div class="con-kbox"><div class="con-kbox__t">${esc(t)}</div><div class="con-kbox__r"><span class="con-kbox__v">${esc(v)}</span></div><div class="con-kbox__s">${esc(sub)}</div></div>`;

function behaviourKpis(d: ReportData, lang: string): string {
  const b = d.behaviour;
  const dev = DEVICE_LABEL(lang);
  const mob = b.devices.find((x) => x.device === "mobile")?.openers ?? 0;
  const tab = b.devices.find((x) => x.device === "tablet")?.openers ?? 0;
  const dsk = b.devices.find((x) => x.device === "desktop")?.openers ?? 0;
  return (
    `<div class="con-kstrip rp-kstrip">` +
    kbox(T(lang, "Medián időtöltés"), fmtS(b.dwellMedian, lang), T(lang, "p90: {v}", { v: fmtS(b.dwellP90, lang) })) +
    kbox(T(lang, "Medián görgetés"), Number.isFinite(b.scrollMedian) ? `${Math.round(b.scrollMedian)}%` : "–", T(lang, "{p} ért a lap aljáig", { p: pctV(b.scrollBottomShare) })) +
    kbox(T(lang, "Mobilról"), pct(mob, b.openers), `${dev.tablet.toLowerCase()} ${pct(tab, b.openers)} · ${dev.desktop.toLowerCase()} ${pct(dsk, b.openers)}`) +
    kbox(T(lang, "Ár-panelig jutott"), pct(b.panelReached, b.openers), T(lang, "{n} megnyitóból", { n: b.openers })) +
    kbox(T(lang, "Fizetésnél elakadt"), String(b.paymentStalled), T(lang, "rendelt, de nem fizetett · {p}", { p: pct(b.paymentStalled, d.counts.ordered) })) +
    kbox(T(lang, "Kimondott ok"), String(b.statedCount), T(lang, "kérdőív-válasz · {p} a nem vásárlókból", { p: pct(b.statedCount, b.nonBuyers) })) +
    `</div>`
  );
}

// ── Rendelés-panel (frozen plan: assets/design-refs/console/rendeles-panel/, A + B) ──
const PANEL_VIA_LABEL = (lang: string): Readonly<Record<PanelFilter, string>> => ({
  all: T(lang, "Mind"),
  ask: T(lang, "Kérdés"),
  price: T(lang, "Ár"),
  pkg: T(lang, "Csomagok"),
  plan: T(lang, "Terv-választó"),
  trial: T(lang, "Próba"),
  order: T(lang, "Rendelés-panel"),
});
/** Lower-case route names for the list's „Hogyan” column. */
const PANEL_VIA_SHORT = (lang: string): Readonly<Record<PanelVia, string>> => ({
  ask: T(lang, "kérdés"),
  price: T(lang, "ár"),
  pkg: T(lang, "csomagok"),
  plan: T(lang, "terv-választó"),
  trial: T(lang, "próba"),
  order: T(lang, "rendelés-panel"),
});
/** The funnel's rows (PANEL_FUNNEL order): label, sub-line, and the branch heading it opens. */
const PANEL_STEPS = (lang: string): readonly { t: string; s: string; branch?: string }[] => [
  { t: T(lang, "Megnyitotta"), s: T(lang, "kérdés, ár, csomag, terv, próba vagy rendelés") },
  { t: T(lang, "Próba-űrlap"), s: T(lang, "megnyitotta az ingyenes próbát"), branch: T(lang, "Próba") },
  { t: T(lang, "Próba-űrlap elküldve"), s: T(lang, "beküldte az adatait") },
  { t: T(lang, "Próba indult"), s: T(lang, "az oldala élesedett") },
  { t: T(lang, "Árat / csomagot nézett"), s: T(lang, "ár-kártya, csomagok vagy rendelés-panel"), branch: T(lang, "Rendelés") },
  { t: T(lang, "Számlázás"), s: T(lang, "számlázási adatok lépés") },
  { t: T(lang, "Elküldte"), s: T(lang, "megrendelés beküldve") },
  { t: T(lang, "Fizetésre ment"), s: T(lang, "átirányítva a Barionra") },
  { t: T(lang, "Fizetett"), s: T(lang, "a fizetés beérkezett") },
];
const PANEL_ACT_LABEL = (lang: string): Readonly<Record<PanelAct, string>> => ({
  ask: T(lang, "Kész választ nyitott meg"),
  ask_free: T(lang, "Saját kérdést írt"),
  price: T(lang, "Megnézte az árat"),
  pkg_tier: T(lang, "Csomagot választott"),
  pkg_module: T(lang, "Modult kapcsolt a csomaglapon"),
  plan_pick: T(lang, "Tervet választott"),
  trial_invalid: T(lang, "Hibás adat a próba-űrlapon"),
  trial_send_failed: T(lang, "A próba indítása nem sikerült"),
  preset: T(lang, "Csomagot váltott"),
  module: T(lang, "Modult be-/kikapcsolt"),
  period: T(lang, "Fizetési ciklust váltott (havi/éves)"),
  info: T(lang, "Megnyitotta egy modul leírását"),
  domain: T(lang, "Domaint keresett / választott"),
  own_domain: T(lang, "Saját domaint ellenőrzött"),
  collapse: T(lang, "Összecsukta a panelt (visszajött a gomb)"),
  billing_invalid: T(lang, "Hibás számlázási adat"),
  order_send_failed: T(lang, "A beküldés nem sikerült"),
});
/** Events the panel timeline leaves out: page-level noise, not something done in the panel. */
const PANEL_TL_SKIP: readonly string[] = ["scroll", "dwell", "section_seen", "open"];

const pad2 = (n: number): string => String(n).padStart(2, "0");
/** "MM-DD HH:MM", Budapest time. */
const whenLabel = (d: Date): string => {
  const z = partsIn(d, APP_TZ);
  return `${pad2(z.month)}-${pad2(z.day)} ${pad2(z.hour)}:${pad2(z.minute)}`;
};
/** "HH:MM:SS", Budapest time. */
const clockLabel = (d: Date): string => {
  const z = partsIn(d, APP_TZ);
  return `${pad2(z.hour)}:${pad2(z.minute)}:${pad2(z.second)}`;
};

/** Two dot groups: the trial branch (3) and the order branch (5). */
function panelDots(s: PanelSession, lang: string): string {
  const group = (reached: number, total: number, paidLast: boolean): string => {
    let h = "";
    for (let i = 1; i <= total; i++) h += `<i${i <= reached ? ` class="${paidLast && i === total ? "paid" : "f"}"` : ""}></i>`;
    return h;
  };
  const label = T(lang, "próba: {a}/3 · rendelés: {b}/5", { a: s.trialStep, b: s.orderStep });
  return (
    `<span class="rp-op__dots" role="img" aria-label="${esc(label)}" title="${esc(label)}">` +
    group(s.trialStep, 3, false) +
    `<b class="rp-op__dsep" aria-hidden="true">|</b>` +
    group(s.orderStep, 5, s.paid) +
    `</span>`
  );
}

/** The furthest step of the session: a sent order beats a trial, a trial beats browsing the price. */
function panelLastStep(s: PanelSession, lang: string): string {
  const steps = PANEL_STEPS(lang);
  if (s.paid) return `<span class="rp-pill rp-pill--ok rp-pill--xs">${esc(steps[8]!.t)}</span>`;
  if (s.trialStarted && s.orderStep < 3) return `<span class="rp-pill rp-pill--ok rp-pill--xs">${esc(steps[3]!.t)}</span>`;
  const label =
    s.orderStep >= 3 ? steps[4 + s.orderStep - 1]!.t
    : s.trialStep > 0 ? steps[s.trialStep]!.t
    : s.orderStep > 0 ? steps[4 + s.orderStep - 1]!.t
    : steps[0]!.t;
  if (s.error && !s.ordered) return `<span class="rp-pill rp-pill--bad rp-pill--xs">${esc(label)} · ${esc(T(lang, "hiba"))}</span>`;
  return `<span class="rp-pill rp-pill--xs">${esc(label)}</span>`;
}

function panelTimeline(s: PanelSession, lang: string): string {
  const rows = s.events
    .filter((e) => !PANEL_TL_SKIP.includes(e.type))
    .map((e) => {
      const at = e.occurredAt instanceof Date ? e.occurredAt : new Date(e.occurredAt);
      const cls = EVENT_STRONG.includes(e.type) ? "strong" : EVENT_BAD.includes(e.type) ? "bad" : e.type === "dwell_end" || e.type === "panel_collapse" || e.type === "panel_close" ? "mut" : "";
      const det = eventDetail(e.type, e.payload, lang);
      return `<li${cls ? ` class="${cls}"` : ""}><time>${esc(clockLabel(at))}</time><span>${esc(eventLabel(e.type, e.payload, lang))}${det ? ` <small>${det}</small>` : ""}</span></li>`;
    });
  if (s.paid && s.paidAt) rows.push(`<li class="strong"><time>${esc(clockLabel(s.paidAt))}</time><span>${esc(T(lang, "Fizetett"))}${partsIn(s.paidAt, APP_TZ).day !== partsIn(s.startedAt, APP_TZ).day ? ` <small>${esc(whenLabel(s.paidAt))}</small>` : ""}</span></li>`);
  return `<ul class="rp-op__tl">${rows.join("")}</ul>`;
}

function orderPanelPanel(d: ReportData, lang: string, via: PanelFilter, mode: ReasonMode): string {
  const P = d.behaviour.panel;
  const sum = summarizePanel(P.sessions, via);
  const vl = PANEL_VIA_LABEL(lang);
  const vs = PANEL_VIA_SHORT(lang);
  const dev = DEVICE_LABEL(lang);
  const steps = PANEL_STEPS(lang);
  const openers = d.behaviour.openers;
  const keep = (pv: PanelFilter): Record<string, string> => ({ ...(mode === "inf" ? {} : { rs: mode }), ...(pv === "all" ? {} : { pv }) });
  const chips = PANEL_FILTERS.map(
    (f) => `<a href="/report/behaviour${qs(d, keep(f))}"${f === via ? ' class="on" aria-current="true"' : ""}>${esc(vl[f])}</a>`,
  ).join("");
  const kpis =
    `<div class="con-kstrip rp-kstrip rp-op__k">` +
    kbox(T(lang, "Az ajánlathoz nyúlt"), `${P.touched} / ${openers}`, T(lang, "{p} a megnyitókból", { p: pct(P.touched, openers) })) +
    kbox(
      T(lang, "Ajánlat-látogatás"),
      String(sum.n),
      via === "all"
        ? PANEL_VIAS.map((v) => `${vs[v]} ${sum.byVia[v]}`).join(" · ")
        : T(lang, "szűrve: {v}", { v: vs[via] }),
    ) +
    kbox(T(lang, "Medián idő utána a lapon"), fmtS(sum.secondsMedian, lang), T(lang, "p90: {v}", { v: fmtS(sum.secondsP90, lang) })) +
    kbox(T(lang, "Próba és rendelés nélkül"), String(sum.leftWithout), T(lang, "{p} · ebből hibába futott: {e}", { p: pct(sum.leftWithout, sum.n), e: sum.leftWithError })) +
    `</div>`;
  const head =
    `<h2>${esc(T(lang, "Ajánlat"))} <span class="rp-q">${esc(T(lang, "— hozzányúlt-e az ajánlathoz (kérdés, ár, csomag, terv, próba, rendelés), és meddig jutott"))}</span></h2>` +
    `<div class="rp-chips rp-chips--mb" role="group" aria-label="${esc(T(lang, "Hogyan nyitotta meg"))}">${chips}</div>` +
    kpis;
  if (!sum.n) {
    const empty = via === "all"
      ? T(lang, "Ebben az időszakban senki nem nyúlt az ajánlathoz.")
      : T(lang, "Ebben az időszakban senki nem nyúlt az ajánlathoz így: {v}.", { v: vs[via] });
    return `<div class="panel rp-op">${head}<p class="mut rp-op__empty">${esc(empty)}</p></div>`;
  }

  // A — the steps inside the panel + what the visitor did meanwhile.
  const fun = steps
    .map((st, i) => {
      const reach = sum.reach[i]!;
      const w = sum.n ? (reach / sum.n) * 100 : 0;
      // The count sits inside only on a wide fill — a phone's bar is ~90 px, „4 · 29%” overflows it.
      const inside = w >= 50;
      const stop = sum.stopped[i]!;
      const end = i === 3 || i === 8;
      const drop = !end
        ? `<div class="rp-op__drop${i === sum.hottest ? " rp-op__drop--hot" : ""}"><b>${stop}</b>${esc(T(lang, "itt abbahagyta"))}</div>`
        : `<div class="rp-op__drop"><b class="mut">—</b></div>`;
      return (
        (st.branch ? `<div class="rp-op__branch">${esc(st.branch)}</div>` : "") +
        `<div class="rp-op__row" title="${esc(T(lang, "{s}: {n} munkamenet ({p})", { s: st.t, n: reach, p: pct(reach, sum.n) }))}">` +
        `<div class="rp-op__lab">${esc(st.t)}<small>${esc(st.s)}</small></div>` +
        `<div class="rp-bar rp-bar--tall">${bar(w)}<b class="rp-bar__n${inside ? "" : " rp-bar__n--out"}"${inside ? "" : ` style="left:calc(${w.toFixed(1)}% + 8px)"`}>${reach} · ${pct(reach, sum.n)}</b></div>` +
        drop +
        `</div>`
      );
    })
    .join("");
  const al = PANEL_ACT_LABEL(lang);
  // Rows nobody did are left out (the old order panel's acts are 0 since the bar, 2026-11-16).
  const acts = (Object.keys(al) as PanelAct[])
    .filter((a) => sum.acts[a] > 0)
    .map((a) => `<tr${a === "billing_invalid" || a === "order_send_failed" || a === "trial_invalid" || a === "trial_send_failed" ? ' class="rp-op__warn"' : ""}><td>${esc(al[a])}</td><td class="num">${esc(T(lang, "{n} fő", { n: sum.acts[a] }))}</td></tr>`)
    .join("");
  const partA =
    `<div class="rp-op__split"><div><h3>${esc(T(lang, "Meddig jutott az ajánlatban"))}</h3><div class="rp-op__fun">${fun}</div>` +
    `<p class="mut small rp-note">${esc(T(lang, "A sáv = hányan értek el ide (az ajánlathoz nyúlók közül). Jobbra: hányan hagyták itt abba — a legtöbbet vesztő lépés piros. A próba és a rendelés két külön ág: aki próbát indított, a rendelés-ágon nem számít abbahagyónak."))}</p></div>` +
    `<div><h3>${esc(T(lang, "Mit csinált közben"))}</h3>${acts ? `<table class="rp-tbl rp-op__acts"><tbody>${acts}</tbody></table>` : `<p class="mut small">${esc(T(lang, "Semmi más."))}</p>`}` +
    `<p class="mut small rp-note">${esc(T(lang, "Egy lead több sort is ad. Piros = hiba, amibe belefutott."))}</p></div></div>`;

  // B — per lead: one <details> per session (no JS), a table row on a desk, a card on a phone.
  const hdr =
    `<div class="rp-op__r rp-op__r--h" aria-hidden="true"><span>${esc(T(lang, "Lead"))}</span><span>${esc(T(lang, "Mikor"))}</span><span>${esc(T(lang, "Eszköz"))}</span><span>${esc(T(lang, "Hogyan"))}</span><span>${esc(T(lang, "Idő utána"))}</span><span>${esc(T(lang, "Lépések"))}</span><span>${esc(T(lang, "Utolsó lépés"))}</span></div>`;
  const list = sum.sessions
    .map(
      (s) =>
        `<details class="rp-op__lead"><summary class="rp-op__r">` +
        `<span class="rp-op__c rp-op__c--lead"><a href="/prospect/${esc(s.prospectId)}/activity">${esc(s.leadName)}</a></span>` +
        `<span class="rp-op__c rp-op__c--when">${esc(whenLabel(s.startedAt))}</span>` +
        `<span class="rp-op__br" aria-hidden="true"></span>` +
        `<span class="rp-op__c rp-op__c--dev">${esc(dev[s.device])}</span>` +
        `<span class="rp-op__c rp-op__c--via">${esc(s.vias.map((v) => vs[v]).join(", "))}</span>` +
        `<span class="rp-op__c rp-op__c--sec">${esc(fmtS(s.seconds, lang))}</span>` +
        `<span class="rp-op__c rp-op__c--dots">${panelDots(s, lang)}</span>` +
        `<span class="rp-op__c rp-op__c--last">${panelLastStep(s, lang)}</span>` +
        `</summary>${panelTimeline(s, lang)}</details>`,
    )
    .join("");
  const sentence = via === "all"
    ? T(lang, "{n} látogatás nyúlt az ajánlathoz · {t} próba indult · {o} elküldte a rendelést · {p} fizetett. Sorra kattintva: mi történt utána.", { n: sum.n, t: sum.trialStarted, o: sum.submitted, p: sum.paid })
    : T(lang, "{n} látogatás nyúlt az ajánlathoz ({v}) · {t} próba indult · {o} elküldte a rendelést · {p} fizetett. Sorra kattintva: mi történt utána.", { n: sum.n, v: vs[via], t: sum.trialStarted, o: sum.submitted, p: sum.paid });
  const legend =
    `<div class="rp-legend rp-op__legend"><span><span class="rp-op__dots"><i class="f"></i></span> ${esc(T(lang, "elérte"))}</span><span><span class="rp-op__dots"><i></i></span> ${esc(T(lang, "nem érte el"))}</span><span><span class="rp-op__dots"><i class="paid"></i></span> ${esc(T(lang, "fizetett"))}</span>` +
    `<span>${esc(T(lang, "Pöttyök: próba {a} | rendelés {b}", { a: steps.slice(1, 4).map((x) => x.t).join(" · "), b: steps.slice(4).map((x) => x.t).join(" · ") }))}</span></div>`;
  const partB = `<p class="rp-op__sum">${esc(sentence)}</p><div class="rp-op__list">${hdr}${list}</div>${legend}`;
  return `<div class="panel rp-op">${head}${partA}${partB}</div>`;
}

function devicePanel(d: ReportData, lang: string): string {
  const b = d.behaviour;
  const lab = DEVICE_LABEL(lang);
  const rows = b.devices
    .map((r, i) => {
      const w = b.openers ? Math.max(2, (r.openers / b.openers) * 100) : 0;
      return (
        `<div class="rp-drow" title="${esc(T(lang, "{d}: {n} megnyitó, fizetett {p}", { d: lab[r.device], n: r.openers, p: r.paid }))}"><div>${esc(lab[r.device])}</div>` +
        `<div class="rp-bar rp-bar--tall">${bar(w, `rp-cat-${i + 1}`)}<b class="rp-bar__n${w > 22 ? "" : " rp-bar__n--out"}"${w > 22 ? "" : ` style="left:calc(${w.toFixed(1)}% + 8px)"`}>${r.openers}</b><span class="rp-bar__r">${esc(T(lang, "fizet: {p}", { p: pct1(r.paid, r.openers) }))}</span></div></div>`
      );
    })
    .join("");
  const mob = b.devices.find((x) => x.device === "mobile")!;
  const dsk = b.devices.find((x) => x.device === "desktop")!;
  const note = b.openers
    ? T(lang, "A mobil hozza a megnyitások {m}-át, de a fizetésig {mp} jut el, asztalin {dp} — ha a különbség tartós, a mobil checkout a gyanús.", { m: pct(mob.openers, b.openers), mp: pct1(mob.paid, mob.openers), dp: pct1(dsk.paid, dsk.openers) })
    : T(lang, "Még nincs megnyitás az időszakban.");
  return `<div class="panel"><h2>${esc(T(lang, "Eszköz"))} <span class="rp-q">${esc(T(lang, "— mivel nézik, és melyiken vesznek"))}</span></h2><div class="rp-dev">${rows}</div><p class="mut small rp-note">${esc(note)}</p></div>`;
}

/** ADR-XXXX: the „Mit kap?” offer video — who starts it, how far they get, where and how they close it. */
function videoPanel(d: ReportData, lang: string): string {
  const v = d.behaviour.video;
  const b = d.behaviour;
  const how: Record<string, string> = {
    x: T(lang, "X gombbal"),
    backdrop: T(lang, "mellé kattintva"),
    esc: T(lang, "Esc billentyűvel"),
    leave: T(lang, "elhagyta az oldalt"),
    cta: T(lang, "gombot nyomott"),
  };
  const kpi = (label: string, val: string, sub: string): string =>
    `<div class="rp-ex"><div class="rp-ex__s">${esc(label)}<small>${esc(sub)}</small></div><div class="rp-ex__p">${esc(val)}</div></div>`;
  const mxStop = Math.max(1, ...v.stopped);
  const rows = v.reached
    .map((r, i) => {
      const x = v.stopped[i] ?? 0;
      return (
        `<div class="rp-ex${x === mxStop && x > 0 ? " rp-ex--hot" : ""}">` +
        `<div class="rp-ex__s">${esc(videoSceneName(i + 1, lang))}</div>` +
        `<div class="rp-ex__t"><div class="rp-ex__reach" style="width:${(v.opened ? (r / v.opened) * 100 : 0).toFixed(1)}%"></div><div class="rp-ex__exit" style="width:${(v.opened ? (x / v.opened) * 100 : 0).toFixed(1)}%"></div></div>` +
        `<div class="rp-ex__p">${pct(x, v.opened)}<small>${esc(T(lang, "{n} ért ide", { n: r }))}</small></div></div>`
      );
    })
    .join("");
  const closes = Object.entries(v.closeHow)
    .sort((a, c) => c[1] - a[1])
    .map(([k, n]) => `${esc(how[k] ?? k)}: ${n}`)
    .join(" · ");
  return (
    `<div class="panel"><h2>${esc(T(lang, "„Mit kap?” videó"))} <span class="rp-q">${esc(T(lang, "— hányan indítják, meddig nézik, hol zárják be"))}</span></h2>` +
    `<div class="rp-exitmap">` +
    kpi(T(lang, "Elindította"), `${v.opened}`, T(lang, "{p} a megnyitókból · {a} magától, {g} gombbal", { p: pct(v.opened, b.openers), a: v.auto, g: v.button })) +
    kpi(T(lang, "Végignézte"), pct(v.ended, v.opened), T(lang, "{n} lead · medián {s} mp", { n: v.ended, s: v.secondsMedian })) +
    kpi(T(lang, "A végén gombot nyomott"), `${v.ctaTrial + v.ctaOrder}`, T(lang, "próba {t} · megrendelés {o}", { t: v.ctaTrial, o: v.ctaOrder })) +
    `</div><div class="rp-exitmap">${rows}</div>` +
    `<div class="rp-legend"><span><i style="background:color-mix(in srgb, var(--citui-link-ink) 22%, var(--citui-panel))"></i>${esc(T(lang, "eljutott ide"))}</span><span><i style="background:var(--citui-link-ink)"></i>${esc(T(lang, "itt zárta be, és nem nézte végig"))}</span></div>` +
    (closes ? `<p class="rp-q">${esc(T(lang, "Hogyan zárták be:"))} ${closes}</p>` : "") +
    `</div>`
  );
}

function exitMapPanel(d: ReportData, lang: string): string {
  const b = d.behaviour;
  const sl = SECTION_LABEL(lang);
  const mxExit = Math.max(1, ...b.exits.map((e) => e.exited));
  const rows = b.exits
    .map((e, i) => {
      const kind =
        e.section === "payment" ? T(lang, "a Barion oldalán")
        : e.section === "panel" || e.section === "billing" ? T(lang, "konfigurátor")
        : e.section === "seam" || e.section === "plans" || e.section === "price" || e.section === "faq" ? T(lang, "Citoviso-ajánlat")
        : T(lang, "mock-szekció");
      return (
        `<div class="rp-ex${e.exited === mxExit && e.exited > 0 ? " rp-ex--hot" : ""}" title="${esc(T(lang, "{s}: ide eljutott {r} ({rp}), itt lépett ki {x}", { s: sl[e.section], r: e.reached, rp: pct(e.reached, b.openers), x: e.exited }))}">` +
        `<div class="rp-ex__s">${esc(sl[e.section])}<small>${esc(kind)}</small></div>` +
        `<div class="rp-ex__t"><div class="rp-ex__reach" style="width:${(b.openers ? (e.reached / b.openers) * 100 : 0).toFixed(1)}%"></div><div class="rp-ex__exit" style="width:${(b.openers ? (e.exited / b.openers) * 100 : 0).toFixed(1)}%"></div></div>` +
        `<div class="rp-ex__p">${pct(e.exited, b.openers)}<small>${esc(T(lang, "{n} ért ide", { n: e.reached }))}</small></div></div>`
      );
    })
    .join("");
  return (
    `<div class="panel"><h2>${esc(T(lang, "Kilépési térkép"))} <span class="rp-q">${esc(T(lang, "— a mock szekciói: ki jut el ide, ki lép itt ki"))}</span></h2><div class="rp-exitmap">${rows}</div>` +
    `<div class="rp-legend"><span><i style="background:color-mix(in srgb, var(--citui-link-ink) 22%, var(--citui-panel))"></i>${esc(T(lang, "eljutott ide"))}</span><span><i style="background:var(--citui-link-ink)"></i>${esc(T(lang, "itt lépett ki"))}</span></div></div>`
  );
}

function reasonsPanel(d: ReportData, lang: string, mode: ReasonMode, via: PanelFilter): string {
  const b = d.behaviour;
  const rl = REASON_LABEL(lang);
  const sl = STATED_LABEL(lang);
  const nSaid = b.stated.reduce((s, r) => s + r.count, 0);
  const chips = (["inf", "said", "both"] as const)
    .map((m) => `<a href="/report/behaviour${qs(d, via === "all" ? { rs: m } : { rs: m, pv: via })}"${m === mode ? ' class="on"' : ""}>${esc(m === "inf" ? T(lang, "Következtetett") : m === "said" ? T(lang, "Kimondott") : T(lang, "Egymás mellett"))}</a>`)
    .join("");
  const rowR = (label: string, v: number, base: number, said: boolean, extra = ""): string =>
    `<div class="rp-rr"><div class="rp-rr__l"><b>${esc(label)}</b><div class="rp-bar">${bar(base ? (v / base) * 100 : 0, said ? "rp-said" : "")}</div></div><div class="rp-rr__v">${v} <small>${pct(v, base)}</small>${extra}</div></div>`;
  let rows: string;
  let note: string;
  if (mode === "inf") {
    rows = b.reasons.map((r) => rowR(rl[r.reason], r.count, b.nonBuyers, false, `<div class="rp-conf">${esc(r.count && r.sure === r.count ? T(lang, "biztos jel") : r.count && r.sure === 0 ? T(lang, "közepes jel") : r.count ? T(lang, "{s} biztos · {m} közepes", { s: r.sure, m: r.count - r.sure }) : "")}</div>`)).join("");
    note = T(lang, "{n} nem vásárló megnyitó, mindegyik kap egy címkét a lapon hagyott jelekből (görgetés, idő, panel, lépés, hiba). A „biztos” jel egy konkrét eseményhez kötött, a „közepes” időzítésből következtet.", { n: b.nonBuyers });
  } else if (mode === "said") {
    rows = b.stated.map((r) => rowR(sl[r.reason], r.count, nSaid, true)).join("");
    note = T(lang, "{n} kimondott ok (eszkaláció elvetése, leiratkozó lap, emlékeztető-link). Kevés, de ez az egyetlen, amit nem mi találtunk ki.", { n: nSaid });
  } else {
    rows = STATED_REASONS.map((s) => {
      const infSum = b.reasons.filter((r) => expectedStated(r.reason) === s).reduce((x, r) => x + r.count, 0);
      const saidN = b.stated.find((r) => r.reason === s)?.count ?? 0;
      return (
        `<div class="rp-rr"><div class="rp-rr__l"><b>${esc(sl[s])}</b><div class="rp-bar rp-bar--thin">${bar(b.nonBuyers ? (infSum / b.nonBuyers) * 100 : 0)}</div></div><div class="rp-rr__v">${pct(infSum, b.nonBuyers)} <small>${esc(T(lang, "gép"))}</small></div></div>` +
        `<div class="rp-rr rp-rr--pair"><div class="rp-rr__l"><b class="rp-hidden">${esc(sl[s])}</b><div class="rp-bar rp-bar--thin">${bar(nSaid ? (saidN / nSaid) * 100 : 0, "rp-said")}</div></div><div class="rp-rr__v">${pct(saidN, nSaid)} <small>${esc(T(lang, "vendég"))}</small></div></div>`
      );
    }).join("");
    note = T(lang, "A gépi címkék a kimondott kategóriákra vetítve (ár-sokk + eszkaláció → „Drága” stb.) — ha a két oszlop széttart, a szabályok küszöbeit hangoljuk.");
  }
  return `<div class="panel"><h2>${esc(T(lang, "Miért lépett ki"))} <span class="rp-q">${esc(T(lang, "— következtetett ok (minden látogatás) és kimondott ok (kérdőív)"))}</span></h2><div class="rp-chips rp-chips--mb">${chips}</div><div class="rp-rs">${rows}</div><p class="mut small rp-note">${esc(note)}</p></div>`;
}
const expectedStated = (r: ExitReason): StatedReason => EXPECTED_STATED[r];

function calibrationPanel(d: ReportData, lang: string): string {
  const b = d.behaviour;
  const rl = REASON_LABEL(lang);
  const sl = STATED_LABEL(lang);
  const cols = EXIT_REASONS.filter((r) => b.calibration.some((c) => c.inferred === r));
  const statedRows = STATED_REASONS.filter((s) => b.calibration.some((c) => c.stated === s));
  const cell = (s: StatedReason, r: ExitReason): string => {
    const v = b.calibration.find((c) => c.stated === s && c.inferred === r)?.count ?? 0;
    const hit = v > 0 && expectedStated(r) === s;
    return `<td class="num${hit ? " rp-hit" : v ? "" : " rp-miss"}">${v || "·"}</td>`;
  };
  const table = statedRows.length
    ? `<div class="tblwrap"><table class="rp-tbl rp-calib"><thead><tr><th>${esc(T(lang, "Kimondta ↓ / gép tippje →"))}</th>${cols.map((r) => `<th class="num">${esc(rl[r])}</th>`).join("")}</tr></thead><tbody>${statedRows
        .map((s) => `<tr><td><b>${esc(sl[s])}</b> <span class="mut">(${b.calibration.filter((c) => c.stated === s).reduce((x, c) => x + c.count, 0)})</span></td>${cols.map((r) => cell(s, r)).join("")}</tr>`)
        .join("")}</tbody></table></div>`
    : "";
  const note = b.calibrationTotal
    ? T(lang, "{n} látogatásnál van kimondott ok is: a gép {h}-ban ({p}) ugyanazt tippelte (zöld cella). Ami nem egyezik, azon a szabályon kell tekerni — pl. ha a „Drága” sorban a gép „nézelődött”-et mondott, az ár-sokk küszöbe (20 mp) túl szoros.", { n: b.calibrationTotal, h: b.calibrationHits, p: pct(b.calibrationHits, b.calibrationTotal) })
    : T(lang, "Még nincs olyan látogatás, ahol kimondott ok is lenne — a kalibráció a kérdőív első válaszaival indul.");
  return `<div class="panel"><h2>${esc(T(lang, "Kalibráció"))} <span class="rp-q">${esc(T(lang, "— ahol kimondták, mit tippelt a gép"))}</span></h2>${table}<p class="mut small rp-note">${esc(note)}</p></div>`;
}

function buyersPanel(d: ReportData, lang: string): string {
  const b = d.behaviour;
  const prof = (title: string, p: typeof b.fastBuyers, sub: string): string =>
    `<div class="rp-bprof"><h3>${esc(title)} <span class="mut">· ${esc(T(lang, "{n} vevő", { n: p.n }))}</span></h3><p class="mut small">${esc(sub)}</p><dl>` +
    `<dt>${esc(T(lang, "Látogatás a fizetésig"))}</dt><dd>${esc(dec1(p.visitsAvg))}</dd>` +
    `<dt>${esc(T(lang, "Időtöltés (medián)"))}</dt><dd>${esc(fmtS(p.dwellMedian, lang))}</dd>` +
    `<dt>${esc(T(lang, "Modul-érintés"))}</dt><dd>${esc(dec1(p.modulesAvg))}</dd>` +
    `<dt>${esc(T(lang, "Preset-váltás"))}</dt><dd>${esc(dec1(p.presetsAvg))}</dd>` +
    `<dt>${esc(T(lang, "Megnyitás → fizetés"))}</dt><dd>${esc(fmtH(p.openToPaidMedianHours, lang))}</dd>` +
    `<dt>${esc(T(lang, "Mobilról"))}</dt><dd>${esc(pctV(p.mobileShare))}</dd></dl></div>`;
  return (
    `<div class="panel"><h2>${esc(T(lang, "A vevők elmélyülése"))} <span class="rp-q">${esc(T(lang, "— gyors vevő vs. mély vevő"))}</span></h2><div class="rp-buyers">` +
    prof(T(lang, "Gyors vevő"), b.fastBuyers, T(lang, "6 órán belül fizet az első megnyitástól — a levél és a mock együtt adta el.")) +
    prof(T(lang, "Mély vevő"), b.deepBuyers, T(lang, "Visszajön, végigpróbálja a modulokat — nála a konfigurátor ad el.")) +
    `</div></div>`
  );
}

function heatPanel(d: ReportData, lang: string): string {
  const b = d.behaviour;
  const DN = [T(lang, "H"), T(lang, "K"), T(lang, "Sze"), T(lang, "Cs"), T(lang, "P"), T(lang, "Szo"), T(lang, "V")];
  const HRS = Array.from({ length: 17 }, (_, i) => i + 7);
  let mx = 1;
  let best = { v: 0, d: "", h: 0 };
  b.heat.forEach((row, di) =>
    row.forEach((v, hi) => {
      mx = Math.max(mx, v);
      if (v > best.v) best = { v, d: DN[di]!, h: HRS[hi]! };
    }),
  );
  const grid =
    `<div></div>${HRS.map((h) => `<div class="rp-hm__h">${h}</div>`).join("")}` +
    b.heat
      .map(
        (row, di) =>
          `<div class="rp-hm__d">${esc(DN[di]!)}</div>` +
          row.map((v, hi) => `<div class="rp-hm__c" title="${esc(`${DN[di]} ${HRS[hi]}:00 — ${T(lang, "{n} megnyitás", { n: v })}`)}" style="background:color-mix(in srgb, var(--citui-link-ink) ${Math.round((v / mx) * 85)}%, var(--citui-panel))"></div>`).join(""),
      )
      .join("");
  // More than one country in the grid: one send-hour suggestion PER COUNTRY, each in its own
  // local time (ország-réteg 3/3) — one shared "best hour" would be a Budapest habit again.
  const perCountry = (b.heatBest ?? []).length > 1;
  const note = !best.v
    ? T(lang, "Még nincs megnyitás az időszakban.")
    : perCountry
      ? T(lang, "Legtöbb megnyitás országonként, helyi idő szerint: {list}. A küldési ablakot országonként ehhez igazítjuk.", {
          list: b.heatBest!.map((x) => `${countryLabel(x.country, lang)} ${DN[x.dow]} ${x.hour}:00 (${x.n})`).join(" · "),
        })
      : T(lang, "Legtöbb megnyitás: {d} {h}:00 körül ({n}). A küldési ablakot ehhez igazítjuk, nem a magunk szokásához.", { d: best.d, h: best.h, n: best.v });
  // The grid reads every open in its lead's local time; one Budapest zone keeps the old label.
  const zones = b.heatZones ?? [];
  const sub = zones.every((z) => z === APP_TZ) ? T(lang, "— nap × óra, Budapest-idő") : T(lang, "— nap × óra, a lead helyi ideje szerint");
  return `<div class="panel"><h2>${esc(T(lang, "Mikor nyitják"))} <span class="rp-q">${esc(sub)}</span></h2><div class="rp-hm">${grid}</div><p class="mut small rp-note">${esc(note)}</p></div>`;
}

/** The micro survey as the guest sees it on the mock page — a preview, not a form here. */
function surveyPreview(lang: string): string {
  const opts = [T(lang, "Drágának találom"), T(lang, "Most nem időszerű"), T(lang, "Nem bízom benne, vagy nem értem"), T(lang, "Van már honlapom, nem kell"), T(lang, "Más…")];
  return (
    `<div class="panel"><h2>${esc(T(lang, "A mikro-kérdőív"))} <span class="rp-q">${esc(T(lang, "— így jelenik meg a mock-oldalon, az eszkalációs ajánlat elvetése után"))}</span></h2>` +
    `<div class="rp-survey" aria-label="${esc(T(lang, "Előnézet"))}"><p>${esc(T(lang, "Mi tartotta vissza? Egy koppintás, segít jobbat kínálnunk."))}</p><div class="rp-survey__opts">${opts.map((o) => `<span>${esc(o)}</span>`).join("")}</div>` +
    `<div class="rp-survey__foot"><span class="rp-survey__btn rp-survey__btn--primary">${esc(T(lang, "Elküldöm"))}</span><span class="rp-survey__btn">${esc(T(lang, "Inkább nem"))}</span></div></div>` +
    `<p class="mut small rp-note">${esc(T(lang, "Ugyanez a kérdés a leiratkozó lapon (a visszaigazolás UTÁN, semleges) és az emlékeztető levél linkjéből megnyíló megerősítő lapon (gomb + POST dönt, levél-szkenner nem válaszol helyettünk). A válaszok a „Kimondott” nézetben és a kalibrációban jelennek meg."))}</p></div>`
  );
}

export function reportBehaviourPage(d: ReportData, mode: ReasonMode, via: PanelFilter = "all"): string {
  const lang = consoleLang();
  const body =
    behaviourKpis(d, lang) +
    orderPanelPanel(d, lang, via, mode) +
    `<div class="rp-grid2">${devicePanel(d, lang)}${exitMapPanel(d, lang)}</div>` +
    `<div class="rp-grid2">${reasonsPanel(d, lang, mode, via)}${calibrationPanel(d, lang)}</div>` +
    `<div class="rp-grid2">${buyersPanel(d, lang)}${heatPanel(d, lang)}</div>` +
    videoPanel(d, lang) +
    surveyPreview(lang);
  return shell(d, "/report/behaviour", body, lang);
}

// ── Mock tab (frozen plan: assets/design-refs/console/mock-tab/README.md, B + C hybrid) ──
// Server-rendered and complete without JS (cards, chips, sort and „Több mutatása” are
// links, the search is a GET form). The small script only does the same in place: a card
// click filters the list, the search filters as you type, the sort reorders the rows.
// Every number comes from MockReport (reportData.ts) — this function formats, never counts.

export interface MockPageState {
  readonly tpl: string | null;
  readonly q: string;
  readonly sort: MockSort;
  /** How many rows are shown (README ⑧: 25 at a time). */
  readonly n: number;
}

const MOCK_STEP_LABEL = (lang: string): Readonly<Record<MockStep, string>> => ({
  opened: T(lang, "Megnyitotta"),
  min1: T(lang, "≥1 percet nézte"),
  full: T(lang, "Végiggörgette"),
  returned: T(lang, "Visszatért"),
  engaged: T(lang, "Panel / válasz"),
});
const MOCK_CH_LABEL = (lang: string): Readonly<Record<MockChannelFilter, string>> => ({
  all: T(lang, "Mind"),
  email: T(lang, "E-mail"),
  mobile: T(lang, "MMS / SMS"),
});
const MOCK_SORT_LABEL = (lang: string): Readonly<Record<MockSort, string>> => ({
  score: T(lang, "Legvonzóbb"),
  sent: T(lang, "Legutóbbi"),
  dwell: T(lang, "Leghosszabb idő"),
});
const wholePct = (v: number): string => (Number.isFinite(v) ? `${v}%` : "—");
function fmtDwell(s: number, lang: string): string {
  const r = Math.round(s);
  if (r < 60) return T(lang, "{n} mp", { n: r });
  return r % 60 ? T(lang, "{m} p {s} mp", { m: Math.floor(r / 60), s: r % 60 }) : T(lang, "{m} p", { m: r / 60 });
}
const bpLabel = (d: Date): string => {
  const z = partsIn(d, APP_TZ);
  return `${pad2(z.month)}.${pad2(z.day)}. ${pad2(z.hour)}:${pad2(z.minute)}`;
};

function mockQs(m: MockReport, st: MockPageState, extra: Record<string, string | null> = {}): string {
  const p = new URLSearchParams();
  const ctry = m.country !== undefined && m.country !== "all" ? ctryValue(m.country) : null;
  const v: Record<string, string | null> = { days: String(m.days), ch: m.ch, tpl: st.tpl, q: st.q || null, sort: st.sort === "score" ? null : st.sort, ctry, ...extra };
  for (const [k, x] of Object.entries(v)) if (x) p.set(k, x);
  return `?${p.toString()}`;
}

function mockCardHtml(c: MockCard, all: MockCard, st: MockPageState, m: MockReport, lang: string): string {
  const isAll = c.key === "";
  const sel = isAll ? st.tpl === null : st.tpl === c.key;
  const sl = MOCK_STEP_LABEL(lang);
  const label = isAll ? T(lang, "Minden sablon") : c.key === "ismeretlen" ? T(lang, "Ismeretlen") : c.label;
  const href = `/report/mock${mockQs(m, st, { tpl: isAll || sel ? null : c.key })}`;
  const rows = MOCK_STEPS.map((step, i) => {
    const v = c.steps[i]!;
    const avg = all.steps[i]!;
    const mark = isAll || !Number.isFinite(avg) ? "" : `<u style="left:${avg}%" title="${esc(T(lang, "átlag {p}", { p: `${avg}%` }))}"></u>`;
    return `<div class="rpm-lad__row"><span>${esc(sl[step])}</span><span class="rpm-trk"><i style="width:${Number.isFinite(v) ? v : 0}%"></i>${mark}</span><span class="rpm-lad__v">${wholePct(v)}</span></div>`;
  }).join("");
  const d = c.openDelta;
  const delta = isAll
    ? `<div class="rpm-delta mut">${esc(T(lang, "A vonal a többi kártyán ennek az átlagnak felel meg."))}</div>`
    : `<div class="rpm-delta">${esc(T(lang, "Megnyitás az átlaghoz képest:"))} ${
        !Number.isFinite(d) ? "—" : d >= 0 ? `<span class="rpm-up">+${d} ${esc(T(lang, "pont"))}</span>` : `<span class="rpm-down">−${Math.abs(d)} ${esc(T(lang, "pont"))}</span>`
      }</div>`;
  return (
    `<a class="rpm-card${sel ? " is-sel" : ""}${isAll ? " rpm-card--all" : ""}" href="${esc(href)}" data-t="${esc(c.key)}" data-l="${esc(label)}"${sel ? ' aria-current="true"' : ""}>` +
    `<div class="rpm-card__t"><b>${esc(label)}</b><span class="mut small">${esc(T(lang, "{n} kiküldve", { n: c.sent }))}${c.few ? ` · <span class="rpm-few">${esc(T(lang, "kevés adat"))}</span>` : ""}</span></div>` +
    `<div class="rpm-lad">${rows}</div>${delta}` +
    `<div class="rpm-card__sc"><span>${esc(T(lang, "Átlagos vonzóság"))}</span>${scoreBadge(c.avgScore)}</div></a>`
  );
}

/** The score badge: one hue, intensity = score (0–100 → 0–60 % cyan over the surface). */
const scoreBadge = (v: number): string =>
  v ? `<span class="rpm-score" style="background:color-mix(in srgb, var(--citui-cyan-500) ${Math.round(v * 0.6)}%, var(--citui-surface-2))">${v}</span>` : `<span class="rpm-score is-zero">0</span>`;

function mockVerdictHtml(m: MockReport, lang: string): string {
  const v = m.verdict;
  let head: string;
  if (v.kind === "compare") {
    head =
      T(lang, "Legtöbben a {top} mockot nyitották meg ({p}%, {n} kiküldésből), legkevesebben: {bottom} ({q}%). Az átlag {a}%.", {
        top: `<b>${esc(v.top.label)}</b>`,
        p: v.top.steps[0]!,
        n: v.top.sent,
        bottom: `<b>${esc(v.bottom.label)}</b>`,
        q: v.bottom.steps[0]!,
        a: v.avgOpen,
      }) +
      " " +
      (v.overlap
        ? `<span class="mut">${esc(
            T(lang, "A különbség még belefér a véletlenbe (a 95%-os tartományok átfednek: {a}–{b}% és {c}–{d}%) — több kiküldés kell az ítélethez.", {
              a: v.top.ci![0],
              b: v.top.ci![1],
              c: v.bottom.ci![0],
              d: v.bottom.ci![1],
            }),
          )}</span>`
        : esc(T(lang, "A különbség már nem véletlen (a 95%-os tartományok nem fednek át).")));
  } else {
    head = `<span class="mut">${esc(T(lang, "Ebben a szűrésben még nincs két sablon legalább {n} kiküldéssel — nem lehet összevetni.", { n: MOCK_MIN_SENDS }))}</span>`;
  }
  const foot = T(lang, "A függőleges vonal a sávokon = az összes mock átlaga. A {n}-nél kevesebb kiküldésű sablont nem nevezzük meg nyertesnek. Kattints egy kártyára: a lenti lista a sablon mockjaira szűr.", { n: MOCK_MIN_SENDS });
  return `<div class="panel"><h2>${esc(T(lang, "Mit mondanak a számok?"))}</h2><div class="rpm-verdict">${head}<br><span class="small mut">${esc(foot)}</span></div></div>`;
}

function mockDots(r: MockRow, lang: string): string {
  const f = [r.opened, r.returned, r.min1, r.full, r.panel].map((b) => `<i${b ? ' class="f"' : ""}></i>`).join("");
  const last = r.unsubscribed ? '<i class="x"></i>' : r.replied || r.ordered ? '<i class="g"></i>' : "<i></i>";
  return `<span class="rpm-dots" title="${esc(T(lang, "megnyitotta · visszatért · ≥1 perc · végiggörgette · rendelés-panel · válasz/rendelés"))}">${f}${last}</span>`;
}

function mockRowHtml(r: MockRow, hidden: boolean, lang: string): string {
  // The skin's console label without its description (the part before „ — ”, like the template's).
  const skin = SKINS[r.skin]?.label.split(" — ")[0]!.trim() ?? (r.skin === "ismeretlen" ? T(lang, "Ismeretlen") : r.skin);
  const tpl = r.template === "ismeretlen" ? T(lang, "Ismeretlen") : r.templateLabel;
  const first =
    r.firstOpenHours === null
      ? ""
      : ` · ${r.firstOpenHours < 1 ? T(lang, "első megnyitás 1 órán belül") : T(lang, "első megnyitás {n} óra múlva", { n: Math.round(r.firstOpenHours) })}`;
  const met = (v: string): string => `<span class="rpm-met">${esc(v)}</span>`;
  return (
    `<div class="rpm-row"${hidden ? " hidden" : ""} data-t="${esc(r.template)}" data-n="${esc(r.name.toLowerCase())}" data-s="${r.score}" data-at="${r.sentAt.getTime()}" data-d="${Math.round(r.dwellSeconds)}">` +
    scoreBadge(r.score) +
    `<a class="rpm-nm" href="/lead/${esc(r.leadId)}">${esc(r.name)}</a>` +
    mockDots(r, lang) +
    met(r.opened ? `${r.views}×` : "—") +
    met(r.opened ? fmtDwell(r.dwellSeconds, lang) : "—") +
    met(r.opened ? `${Math.round(r.maxScroll)}%` : "—") +
    `<span class="rpm-sub">${esc(`${tpl} · ${skin} · ${CHANNEL_LABEL(lang)[r.channel]} · ${bpLabel(r.sentAt)}${first}`)}</span></div>`
  );
}

const MOCK_JS = `(function(){var root=document.getElementById("rpm");if(!root)return;
var list=document.getElementById("rpm-rows"),rows=[].slice.call(list.querySelectorAll(".rpm-row")),
cards=[].slice.call(root.querySelectorAll(".rpm-card")),q=document.getElementById("rpm-q"),more=document.getElementById("rpm-more"),
cnt=document.getElementById("rpm-count"),note=document.getElementById("rpm-sel"),empty=document.getElementById("rpm-empty"),
form=document.getElementById("rpm-form"),PAGE=${MOCK_PAGE};
var st={tpl:root.dataset.tpl||"",q:(q.value||"").trim().toLowerCase(),sort:root.dataset.sort,n:+root.dataset.n||PAGE};
function url(){var u=new URL(location.href);["tpl","q","sort","n"].forEach(function(k){u.searchParams.delete(k)});
if(st.tpl)u.searchParams.set("tpl",st.tpl);if(st.q)u.searchParams.set("q",st.q);if(st.sort!=="score")u.searchParams.set("sort",st.sort);
if(st.n>PAGE)u.searchParams.set("n",st.n);history.replaceState(null,"",u);form.tpl.value=st.tpl;form.sort.value=st.sort;}
function apply(){var k=0;rows.forEach(function(r){var ok=(!st.tpl||r.dataset.t===st.tpl)&&(!st.q||r.dataset.n.indexOf(st.q)>=0);
if(ok)k++;r.hidden=!ok||k>st.n;});cnt.textContent=k;more.hidden=k<=st.n;empty.hidden=k>0;
cards.forEach(function(c){var on=c.dataset.t===st.tpl;c.classList.toggle("is-sel",on);if(on)c.setAttribute("aria-current","true");else c.removeAttribute("aria-current");});
note.hidden=!st.tpl;if(st.tpl){var c=cards.filter(function(x){return x.dataset.t===st.tpl})[0];note.querySelector("b").textContent=c?c.dataset.l:st.tpl;}url();}
function sort(){var key=st.sort==="sent"?"at":st.sort==="dwell"?"d":"s";rows.sort(function(a,b){
return (+b.dataset[key]-+a.dataset[key])||(+b.dataset.d-+a.dataset.d)||(+b.dataset.at-+a.dataset.at)});rows.forEach(function(r){list.appendChild(r)});
[].forEach.call(document.querySelectorAll("#rpm-sort a"),function(a){a.classList.toggle("on",a.dataset.s===st.sort)});}
function pick(t){st.tpl=st.tpl===t?"":t;st.n=PAGE;apply();if(window.innerWidth<720)document.getElementById("rpm-list").scrollIntoView({behavior:"smooth",block:"start"});}
cards.forEach(function(c){c.addEventListener("click",function(e){if(e.metaKey||e.ctrlKey||e.shiftKey)return;e.preventDefault();pick(c.dataset.t);});});
note.querySelector("a").addEventListener("click",function(e){e.preventDefault();st.tpl="";st.n=PAGE;apply();});
q.addEventListener("input",function(){st.q=q.value.trim().toLowerCase();st.n=PAGE;apply();});
form.addEventListener("submit",function(e){e.preventDefault();});
more.addEventListener("click",function(e){e.preventDefault();st.n+=PAGE;apply();});
[].forEach.call(document.querySelectorAll("#rpm-sort a"),function(a){a.addEventListener("click",function(e){e.preventDefault();st.sort=a.dataset.s;sort();apply();});});
})();`;

export function reportMockPage(m: MockReport, st: MockPageState): string {
  const lang = consoleLang();
  const tabs = reportTabs("/report/mock", `?days=${m.days}`, mockQs(m, { ...st, tpl: null, q: "", sort: "score" }), lang, m.country);
  // The shared country strip (orszag-szuro-forditas ①): mocks per lead country in the range + channel.
  const strip = reportCountryStrip(`/report/mock${mockQs(m, { ...st, n: MOCK_PAGE })}`, m.countries ?? [], m.country, lang);
  const chip = (on: boolean, href: string, label: string, extra = ""): string => `<a href="${esc(href)}"${on ? ' class="on"' : ""}${extra}>${esc(label)}</a>`;
  const ranges = REPORT_RANGES.map((r) => chip(r === m.days, `/report/mock${mockQs(m, st, { days: String(r) })}`, RANGE_LABEL(r, lang))).join("");
  const chans = MOCK_CHANNELS.map((c) => chip(c === m.ch, `/report/mock${mockQs(m, st, { ch: c === "all" ? null : c })}`, MOCK_CH_LABEL(lang)[c])).join("");
  const filters =
    `<div class="rpm-filters"><div><span class="rpm-flab">${esc(T(lang, "Időszak"))}</span><span class="rp-chips" role="group" aria-label="${esc(T(lang, "Időszak"))}">${ranges}</span></div>` +
    `<div><span class="rpm-flab">${esc(T(lang, "Csatorna"))}</span><span class="rp-chips" role="group" aria-label="${esc(T(lang, "Csatorna"))}">${chans}</span></div></div>`;
  const fact = `<div class="rpm-fact">${T(lang, "Csak a {b}kiküldött{e} linkek számítanak. Nem számít: a gépi megnyitás (link-ellenőrző, headless böngésző), a saját megnyitás ({b}?sajat=1{e} link — a konzolból, a pilot-másolatból nyitva), a ki nem küldött mock. Az idő = a látogatásonként mért oldalon töltött idő összege.", { b: "<b>", e: "</b>" })}</div>`;
  const tplKnown = st.tpl !== null && m.cards.some((c) => c.key === st.tpl);
  const s: MockPageState = { ...st, tpl: tplKnown ? st.tpl : null };
  const cards = `<div class="rpm-grid">${mockCardHtml(m.all, m.all, s, m, lang)}${m.cards.map((c) => mockCardHtml(c, m.all, s, m, lang)).join("")}</div>`;
  const w = MOCK_WEIGHTS;
  const formula = `<p class="rpm-formula">${esc(
    T(lang, "Vonzóság-pont (0–100), mockonként: megnyitotta {a} · visszatért {b} · legalább 1 percet töltött rajta {c} · végiggörgette (≥75%) {d} · megnyitotta a rendelés-panelt {e} · válaszolt {f} · rendelt {g}. Leiratkozás = 0 pont. A kártyán az átlaga.", {
      a: w.opened,
      b: w.returned,
      c: w.min1,
      d: w.full,
      e: w.panel,
      f: w.replied,
      g: w.ordered,
    }),
  )}</p>`;
  const sorted = sortMockRows(m.rows, s.sort);
  let k = 0;
  const rowsHtml = sorted
    .map((r) => {
      const ok = mockRowMatches(r, s.tpl, s.q);
      if (ok) k++;
      return mockRowHtml(r, !ok || k > s.n, lang);
    })
    .join("");
  const selLabel = s.tpl === "ismeretlen" ? T(lang, "Ismeretlen") : s.tpl ? (m.cards.find((c) => c.key === s.tpl)?.label ?? s.tpl) : "";
  const sorts = MOCK_SORTS.map((x) => chip(x === s.sort, `/report/mock${mockQs(m, s, { sort: x === "score" ? null : x })}`, MOCK_SORT_LABEL(lang)[x], ` data-s="${x}"`)).join("");
  const hidden = (n: string, v: string): string => `<input type="hidden" name="${n}" value="${esc(v)}">`;
  const list =
    `<div class="panel" id="rpm-list"><h2>${esc(T(lang, "Mockok"))} <span class="rp-q"><span id="rpm-count">${k}</span> ${esc(T(lang, "db"))}</span></h2>` +
    `<div class="rpm-selnote" id="rpm-sel"${s.tpl ? "" : " hidden"}>${esc(T(lang, "Szűrve:"))} <b>${esc(selLabel)}</b> · <a href="/report/mock${esc(mockQs(m, s, { tpl: null }))}">${esc(T(lang, "Minden sablon"))}</a></div>` +
    `<form class="rpm-toolbar" id="rpm-form" method="get" action="/report/mock">${hidden("days", String(m.days))}${m.ch === "all" ? "" : hidden("ch", m.ch)}${hidden("tpl", s.tpl ?? "")}${hidden("sort", s.sort)}${ctryHiddenInput(m.country)}` +
    `<input id="rpm-q" type="search" name="q" value="${esc(s.q)}" placeholder="${esc(T(lang, "Szállás neve…"))}" aria-label="${esc(T(lang, "Keresés a szállás nevére"))}">` +
    `<span class="rp-chips" id="rpm-sort" role="group" aria-label="${esc(T(lang, "Rendezés"))}">${sorts}</span></form>` +
    `<div class="rpm-head" aria-hidden="true"><span>${esc(T(lang, "Pont"))}</span><span>${esc(T(lang, "Szállás · sablon"))}</span><span>${esc(T(lang, "Jelek"))}</span><span>${esc(T(lang, "Megnyitás"))}</span><span>${esc(T(lang, "Idő"))}</span><span>${esc(T(lang, "Görgetés"))}</span></div>` +
    `<div id="rpm-rows">${rowsHtml}</div>` +
    `<p class="mut small" id="rpm-empty"${k ? " hidden" : ""}>${esc(m.rows.length ? T(lang, "Nincs találat.") : T(lang, "Nincs kiküldött mock ebben a szűrésben."))}</p>` +
    `<a class="rpm-more" id="rpm-more" href="/report/mock${esc(mockQs(m, s, { n: String(s.n + MOCK_PAGE) }))}"${k > s.n ? "" : " hidden"}>${esc(T(lang, "Több mutatása"))}</a>` +
    `<div class="rpm-legend"><span class="rpm-dots"><i class="f"></i></span>${esc(T(lang, "megnyitotta · visszatért · ≥1 perc · végiggörgette · rendelés-panel"))} · <span class="rpm-dots"><i class="g"></i></span> ${esc(T(lang, "válaszolt / rendelt"))} · <span class="rpm-dots"><i class="x"></i></span> ${esc(T(lang, "leiratkozott"))}</div></div>`;
  const body =
    `<div class="rpm" id="rpm" data-tpl="${esc(s.tpl ?? "")}" data-sort="${s.sort}" data-n="${s.n}">${filters}${fact}${mockVerdictHtml(m, lang)}${cards}${formula}${list}</div>` +
    `<script>${MOCK_JS}</script>`;
  return layout(T(lang, "Megkeresés-riport"), `<div class="con-ph"><h1>${esc(T(lang, "Megkeresés-riport"))} ${helpLink("console.report_mock")}</h1></div>${tabs}${strip}${body}`, { active: "/report/mock" });
}

// ── Lead-állomány tab (frozen plan: assets/design-refs/console/lead-allomany/, 2026-11-12) ──
export function reportLeadStockPage(s: LeadStock, days: StockPreset): string {
  const lang = consoleLang();
  const tabs = reportTabs("/report/leads", "", "", lang, s.country);
  // The shared country strip (orszag-szuro-forditas ①): the period's qualified leads per lead country.
  const strip = reportCountryStrip(`/report/leads?days=${days}`, s.countries ?? [], s.country, lang);
  const filter =
    `<div class="rp-filt">${stockChips(days, (k) => withCtry(`/report/leads?days=${k}`, s.country), lang)}` +
    `<span class="rp-filt__n">${esc(T(lang, "Kvalifikált leadek képtípus, állapot és csatorna szerint · az időszakban felmért leadek, a mai állapotukban"))}</span></div>`;
  return layout(
    T(lang, "Megkeresés-riport"),
    `<div class="con-ph"><h1>${esc(T(lang, "Megkeresés-riport"))} ${helpLink("console.report")}</h1></div>${tabs}${strip}${filter}${leadStockReportBody(s, days, lang)}`,
    { active: "/report" },
  );
}
