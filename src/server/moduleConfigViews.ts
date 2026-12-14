// Per-module settings UI for the tenant admin (ADR-0044).
//
// This is the screen the whole config layer exists for: the owner who PAID for a
// module gets to set it. Two renderers:
//   · a generic form driven by MODULE_CONFIG_REGISTRY fields — covers most modules;
//   · a bespoke editor where a form cannot express the job (the booking calendar).
//
// ERGONOMICS — the target owner has no digital footprint in 2026, and uses this on
// a phone (~390px). The rules applied here:
//   · one screen = one module. No endless settings page.
//   · the calendar is plain checkbox+label, so a tap fills the day INSTANTLY with
//     zero JavaScript. No spinner, no "saving…", no way to be left uncertain.
//   · imported (portal) days are visibly different and not tappable — the owner is
//     never invited to "free up" a day the portal considers sold.
//   · jargon is banned: "Mikor nem kiadó?", never "availability"; the word iCal
//     never appears — the owner sees "Booking.com összekötése".
//   · every screen states what happens next in plain terms.
//
// Colours/typography come only from the design core (--citui-*), per ADR-0021 ①.

import {
  MODULE_CONFIG_REGISTRY,
  isCatalogDefaultText,
  type ModuleConfigValues,
  type ModuleField,
} from "../moduleConfig.js";
import { currencySign } from "../text/money.js";
import { BOOKING_DESC_NO_LOCAL_PORTAL } from "../generator/configurator.js";
import { viewToday, viewZone } from "../tenant/zoneCtx.js";
import { formatMinor, formatMoney, formatNumber } from "../text/money.js";
import { getCurrency, HU_PRICING_REGION } from "../pricing.js";
import { MODULE_CATALOG } from "../modules.js";
import { formatDay } from "../text/day.js";
import type { MonthView } from "../tenant/availability.js";
import { DEFAULT_UNIT_NAME, guestUnits, type UnitDeletionImpact } from "../tenant/units.js";
import { bookingRef } from "../booking/requests.js";
import type { UnitPriceStatus } from "../tenant/prices.js";
import type { PhotoEdit } from "../tenant/editor.js";
import { icAdmin as ic } from "../ui/icons.js";
import type { PriceSiteView } from "../tenant/priceSiteView.js";
import { SHRINK_JS } from "../tenant/photoUpload.js";
import { CONTACT_CSS, placeCard, placeScript, saveBar, type ContactView } from "./contactViews.js";
import { readFileSync } from "node:fs";
import { SEASON_JS, seasonRule } from "../tenant/seasonRule.js";
import { huArticle, huArticleLower } from "../hu.js";
import { T } from "../i18n/mail.js";
import { PGUIDE_CSS, portalGuide } from "./portalGuide.js";
import { honestStars } from "../engine/rating.js";
import { OWN_AHEAD_DAYS, OWN_PLACE_MAX, OWN_TITLE_MAX, type OwnProgram } from "../events/ownPrograms.js";
import { MAX_SPAN_DAYS, WINDOW_DAYS } from "../events/gates.js";
import {
  AMENITY_CATALOG,
  AMENITY_CATEGORIES,
  amenityByLabel,
  amenitySvg,
  splitAmenities,
  type AmenityItem as AmenityItem_,
} from "../tenant/amenityCatalog.js";
import { jsonForScript } from "../text/jsonForScript.js";
import { MEAL_CHILD_PRICING, MEAL_PLAN_IDS, mealPlanLabel, type MealPlanId, type MealsSetting } from "../tenant/meals.js";
import { dateLocale } from "../i18n/lang.js";
import { LEGACY_CURRENCY } from "../text/legacyCurrency.js";

// ADR-0067: tenant-facing module settings — every label from the language pack.
// eslint-disable-next-line
function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );
}

/** Styles for the settings screens; loaded only on this tab. */
export const MODCFG_STYLE = `<style>${PGUIDE_CSS}
/* ── Automata heti programajánló (poi) — approved contract B,
   assets/design-refs/console/programajanlo/. Two panes need 720px of CONTAINER
   width (@container, not @media: the admin column is narrower than the window). */
.pa{container-type:inline-size}
.pa-intro b{color:var(--citui-ink)}
.pa-tabs{display:flex;gap:6px;margin-bottom:12px}
.pa-tabs button{flex:1;border:1px solid var(--citui-line-strong);background:var(--citui-panel);
  border-radius:var(--citui-radius-pill);padding:9px 8px;font:700 .82rem/1 var(--citui-font-text);
  color:var(--citui-muted);cursor:pointer}
.pa-tabs button.is-on{background:var(--citui-navy-900);border-color:var(--citui-navy-900);color:var(--citui-white)}
.pa-cols{display:grid;grid-template-columns:1fr;gap:16px}
.pa-pane{min-width:0;display:flex;flex-direction:column}
.pa-pane.is-hide{display:none}
@container (min-width:720px){
  .pa-tabs{display:none}
  .pa-cols{grid-template-columns:1fr 1fr;gap:20px;align-items:stretch}
  .pa-pane.is-hide{display:flex}
}
.pa-paneh{display:flex;align-items:baseline;gap:8px;margin-bottom:8px}
.pa-paneh h3{margin:0;font:700 .92rem/1.3 var(--citui-font-display);color:var(--citui-ink)}
.pa-c{font-size:.8rem;color:var(--citui-muted);font-variant-numeric:tabular-nums}
.pa-c.is-full{color:var(--citui-warn-ink);font-weight:700}
.pa-box{border:1px solid var(--citui-line);border-radius:var(--citui-radius-sm);background:var(--citui-surface);
  padding:6px;flex:1;display:flex;flex-direction:column}
.pa-box--sel{background:var(--citui-ok-soft);border-color:color-mix(in srgb,var(--citui-ok) 28%,transparent)}
.pa-empty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;
  padding:22px 12px;text-align:center;color:var(--citui-muted);font-size:.84rem;line-height:1.5;min-height:140px}
.pa-empty svg{color:var(--citui-line-strong)}
.pa-it{display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center;background:var(--citui-panel);
  border:1px solid var(--citui-line);border-radius:11px;padding:9px 10px;margin:5px 0}
.pa-body{min-width:0}
.pa-d{font:700 .72rem/1 var(--citui-font-display);color:var(--citui-link-ink);letter-spacing:.3px}
.pa-n{font:600 .88rem/1.3 var(--citui-font-text);margin-top:3px;overflow-wrap:anywhere;color:var(--citui-ink)}
.pa-n[contenteditable=true]{outline:2px solid var(--citui-cyan-500);outline-offset:2px;border-radius:4px}
.pa-m{font-size:.75rem;color:var(--citui-muted);margin-top:2px;overflow-wrap:anywhere}
.pa-m a{color:var(--citui-link-ink);text-decoration:underline;text-underline-offset:2px}
.pa-dist.is-here{font-weight:700;color:var(--citui-ok-ink)}
.pa-acts{display:flex;gap:5px;align-items:center}
.pa-ctrl{display:flex;flex-direction:column;gap:3px}
.pa-ctrl button{width:28px;height:24px;border:1px solid var(--citui-line-strong);background:var(--citui-panel);
  border-radius:7px;font:700 .8rem/1 var(--citui-font-text);color:var(--citui-ink);cursor:pointer;padding:0}
.pa-ctrl button:disabled,.pa-add:disabled{opacity:.3;cursor:not-allowed}
.pa-add{width:30px;height:30px;border-radius:50%;border:1px solid var(--citui-cyan-500);background:var(--citui-panel);
  color:var(--citui-link-ink);font:700 1.05rem/1 var(--citui-font-text);cursor:pointer;padding:0}
.pa-add:disabled{border-color:var(--citui-line-strong);color:var(--citui-muted)}
.pa-rm{width:30px;height:30px;border-radius:50%;border:1px solid var(--citui-line-strong);background:var(--citui-panel);
  color:var(--citui-muted);font:700 1rem/1 var(--citui-font-text);cursor:pointer;padding:0}
.pa-pen{border:1px solid var(--citui-line-strong);background:var(--citui-panel);border-radius:7px;
  padding:2px 8px;font:600 .7rem/1.35 var(--citui-font-text);cursor:pointer;color:var(--citui-ink)}
.pa-full{background:color-mix(in srgb,var(--citui-warn) 10%,var(--citui-panel));
  border:1px solid color-mix(in srgb,var(--citui-warn) 45%,transparent);border-radius:11px;
  padding:9px 11px;font:700 .8rem/1.4 var(--citui-font-text);color:var(--citui-warn-ink);margin-bottom:8px}
.pa-full[hidden],.pa-saved[hidden],.pa-auto[hidden]{display:none}
.pa-auto{margin:0 0 10px;font-size:.84rem;color:var(--citui-muted)}
.pa-foot{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:18px;padding-top:16px;border-top:1px solid var(--citui-line)}
.pa-sp{flex:1}
.pa-saved{display:inline-flex;align-items:center;gap:6px;color:var(--citui-ok-ink);font-weight:700;font-size:.88rem}
.pa-nochg{font-size:.8rem;color:var(--citui-muted)}
.pa-nochg[hidden],.pa-guest[hidden]{display:none}
.pa-guest{display:flex;gap:6px;align-items:flex-start;margin:10px 0 0;font-size:.8rem;color:var(--citui-ok-ink)}
.pa-guest svg{flex:0 0 auto;margin-top:2px}
/* approved plan programajanlo-gyujtes A: the gathering state inside the "Javasolt" column */
.pa-gath{flex:1;display:flex;flex-direction:column;gap:8px;padding:16px 14px;min-height:150px;justify-content:center}
.pa-gath__h{display:flex;align-items:center;gap:8px;font:700 .9rem/1.3 var(--citui-font-display);color:var(--citui-ink)}
.pa-gath__h svg{color:var(--citui-link-ink);flex:0 0 auto}
.pa-gath p{margin:0;font-size:.84rem;color:var(--citui-muted);line-height:1.5}
.pa-gath p b{color:var(--citui-ink)}
.pa-dots{display:inline-flex;gap:3px;margin-left:2px}
.pa-dots i{width:5px;height:5px;border-radius:50%;background:var(--citui-cyan-500);opacity:.35;animation:pa-dot 1.2s infinite}
.pa-dots i:nth-child(2){animation-delay:.2s}.pa-dots i:nth-child(3){animation-delay:.4s}
@keyframes pa-dot{50%{opacity:1}}
@media (prefers-reduced-motion:reduce){.pa-dots i{animation:none;opacity:.8}}
.pa-refresh{margin:14px 0 0;background:var(--citui-surface-2);border-radius:var(--citui-radius-sm);
  padding:11px 13px;font-size:.82rem;color:var(--citui-muted);line-height:1.5}
.pa-refresh b{color:var(--citui-ink)}
/* ADR-0238 — order line + the owner's own programs (contract programajanlo-sajat/) */
.pa-ord{margin-left:auto;font-size:.76rem;color:var(--citui-muted);text-align:right}
.pa-lnk{border:0;background:none;padding:0;color:var(--citui-link-ink);font:600 .76rem/1.3 var(--citui-font-text);
  text-decoration:underline;text-underline-offset:2px;cursor:pointer}
.pa-new{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;margin:5px 0;padding:11px 10px;min-height:44px;
  border:1.5px dashed color-mix(in srgb,var(--citui-cyan-500) 60%,transparent);border-radius:11px;background:transparent;
  color:var(--citui-link-ink);font:700 .86rem/1.2 var(--citui-font-text);cursor:pointer}
.pa-new:disabled{opacity:.4;cursor:not-allowed}
.pa-new--pool{margin-top:auto}
.pa-it.is-own{border-color:color-mix(in srgb,var(--citui-cyan-500) 45%,transparent)}
.pa-badge{display:inline-block;border-radius:6px;padding:1px 6px;font:700 .68rem/1.4 var(--citui-font-text);
  background:var(--citui-accent-soft);color:var(--citui-link-ink)}
.pa-later{margin-top:4px;font-size:.72rem;color:var(--citui-warn-ink)}
.pa-form{background:var(--citui-panel);border:1.5px solid var(--citui-cyan-500);border-radius:11px;padding:12px;margin:5px 0}
.pa-fh{font:700 .8rem/1.3 var(--citui-font-display);color:var(--citui-link-ink);margin-bottom:8px;letter-spacing:.3px;text-transform:uppercase}
.pa-f{display:block;margin-bottom:10px}
.pa-f>span:first-child{display:block;font:600 .76rem/1.3 var(--citui-font-text);color:var(--citui-muted);margin-bottom:4px}
.pa-f>span:first-child i{font-style:normal;font-weight:400}
.pa-f input[type=text],.pa-f input[type=date],.pa-f input[type=url]{width:100%;min-width:0;max-width:100%;font:16px/1.3 var(--citui-font-text);
  color:var(--citui-ink);background:var(--citui-field);border:1px solid var(--citui-line-strong);border-radius:9px;padding:9px 10px;min-height:44px}
.pa-f input:focus{outline:2px solid var(--citui-cyan-500);outline-offset:1px}
.pa-f input.is-bad{border-color:var(--citui-bad)}
.pa-f input[hidden]{display:none}
.pa-dates{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px}
@container (max-width:480px){.pa-dates{grid-template-columns:minmax(0,1fr);gap:0}}
.pa-seg{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px}
.pa-seg label{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--citui-line-strong);border-radius:var(--citui-radius-pill);
  padding:7px 12px;font-size:.84rem;cursor:pointer;min-height:40px;color:var(--citui-ink)}
.pa-seg label:has(input:checked){border-color:var(--citui-cyan-500);background:var(--citui-accent-soft)}
.pa-seg input{margin:0}
.pa-err{display:block;font-size:.76rem;color:var(--citui-bad-ink);margin-top:4px}
.pa-hint{display:block;font-size:.74rem;color:var(--citui-muted);margin:0 0 6px}
.pa-err[hidden],.pa-hint[hidden]{display:none}
.pa-fbtns{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:4px}
.pa-del{background:transparent;color:var(--citui-bad-ink);border:0;margin-right:auto;padding-left:4px}
.mcfg-back{display:inline-flex;align-items:center;gap:6px;color:var(--citui-muted);
  text-decoration:none;font-size:.92rem;margin-bottom:12px}
.mcfg-back:hover{color:var(--citui-ink)}
.mcfg-price{font-size:.82rem;color:var(--citui-muted)}
.mcfg-note{background:var(--citui-surface-2);border:1px solid var(--citui-line);
  border-radius:var(--citui-radius-sm);padding:12px 14px;color:var(--citui-muted);
  font-size:.92rem;margin:0 0 18px}
/* Állapot-függő emlékeztető: NEM hiba (az üres mező jogos állapot, §B.17 szerint
   inkább nincs szám, mint kitalált), ezért borostyán és nem piros — de nem is néma. */
.mcfg-empty{display:flex;align-items:flex-start;gap:8px;margin:8px 0 0;padding:10px 12px;
  border-radius:var(--citui-radius-sm);font-size:.88rem;line-height:1.55;
  color:var(--citui-ink);
  background:color-mix(in srgb,var(--citui-warn) 10%,var(--citui-panel));
  border:1px solid color-mix(in srgb,var(--citui-warn) 38%,transparent)}
.mcfg-empty svg{flex:0 0 auto;margin-top:2px;color:var(--citui-warn)}
/* ADR-0208 ⑥.2: the owner's STATED decision is not a warning — same shape, calm colour. */
.mcfg-empty--said{background:var(--citui-surface-2);border-color:var(--citui-line)}
.mcfg-empty--said svg{color:var(--citui-cyan-500)}
/* „Hol látják a vendégek az árait?" (approved plan price-where-2) */
.pr-where{display:grid;gap:8px;margin:0 0 14px;padding:14px 16px;border-radius:12px;border:1px solid var(--citui-line);background:var(--citui-panel)}
.pr-where__t{display:flex;gap:8px;align-items:center;font:600 .95rem/1.25 var(--citui-font-display);color:var(--citui-ink);margin:0}
.pr-where__t svg{width:16px;height:16px}
.pr-where p{margin:0;font-size:.88rem;line-height:1.55;color:var(--citui-ink)}
.pr-where ul{margin:0;padding:0 0 0 18px;font-size:.86rem;line-height:1.55;color:var(--citui-ink)}
.pr-where__cards{display:flex;flex-wrap:wrap;gap:6px}
.pr-where__cards span{display:inline-flex;gap:6px;align-items:baseline;padding:5px 9px;border-radius:var(--citui-radius-pill);
  background:var(--citui-surface-2);border:1px solid var(--citui-line);font-size:.8rem}
.pr-where__cards b{font-weight:600}
.pr-where .pr-where__miss{display:flex;gap:8px;align-items:flex-start;padding:8px 10px;border-radius:10px;font-size:.86rem;line-height:1.45;
  background:color-mix(in srgb,var(--citui-warn) 14%,var(--citui-panel));color:var(--citui-warn-ink)}
.pr-where__miss svg{flex:none;margin-top:2px}
.pr-where__miss a{color:inherit;font-weight:600}
.pr-decl{display:flex;align-items:flex-start;gap:10px;margin:0 0 12px;padding:11px 12px;
  border:1px solid var(--citui-line-strong);border-radius:var(--citui-radius-sm);cursor:pointer;
  font-size:.92rem;line-height:1.45}
.pr-decl input{width:20px;height:20px;margin:1px 0 0;flex:none;accent-color:var(--citui-navy-800)}
.pr-decl strong{display:block;font-weight:600}
.pr-decl span span{display:block;color:var(--citui-muted);font-size:.84rem;margin-top:2px}
.pr-decl.is-off{opacity:.55;cursor:not-allowed}
.mcfg-err{background:color-mix(in srgb,var(--citui-bad) 10%,transparent);
  border:1px solid color-mix(in srgb,var(--citui-bad) 40%,transparent);
  border-radius:var(--citui-radius-sm);padding:12px 14px;margin:0 0 18px}
.mcfg-err ul{margin:0;padding-left:18px}
.mcfg-sub{font-family:var(--citui-font-display);font-size:1.02rem;margin:26px 0 10px}
.mcfg-sub:first-child{margin-top:0}
.mcfg-row{display:flex;align-items:center;justify-content:space-between;gap:14px;
  padding:12px 0;border-bottom:1px solid var(--citui-line)}
.mcfg-row:last-child{border-bottom:0}
.mcfg-row__txt strong{display:block;font-weight:600}
.mcfg-row__txt span{display:block;color:var(--citui-muted);font-size:.86rem;margin-top:2px}
.mcfg-suffix{display:flex;align-items:center;gap:8px}
.mcfg-suffix .citui-input{max-width:110px}
.mcfg-suffix>span{color:var(--citui-muted);font-size:.9rem}
.mcfg-bkline a{display:inline-block;margin-top:6px;font-weight:600;white-space:nowrap}
/* Approved plan B (design-refs/console/pricing-rooms-link): the note is a row — text
   left, the rooms button right; below 640px of ITS OWN width the button drops under
   the text and spans it. @container on the note itself (the admin column is narrower
   than the window, so @media would lie). */
.mcfg-note--act{container-type:inline-size;display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;justify-content:space-between}
.mcfg-note--act>span{flex:1 1 320px}
.mcfg-note--act .citui-btn{flex:0 0 auto;white-space:nowrap}
@container (max-width:639px){.mcfg-note--act .citui-btn{width:100%}}

/* ── calendar: COLLAPSIBLE card (owner, 2026-09-08) ───────────────── */
/* A wide screen gets the legend + save BESIDE the grid; the grid itself stops
   growing at ~500px (approved contract §3). Below that: one column, as before. */
.cal-two{display:grid;gap:16px}
@media(min-width:900px){
  .cal-two{grid-template-columns:minmax(0,500px) 1fr;align-items:start}
  .cal-two__side .cal-save{flex-direction:column;align-items:stretch;border-top:0;
    padding-top:0;margin-top:14px}
  .cal-two__side .cal-save .citui-btn{width:100%}
}
.cal-card{padding-top:6px}
.cal-sum{display:flex;align-items:center;gap:12px;padding:10px 0;cursor:pointer;list-style:none;
  min-height:44px}
.cal-sum::-webkit-details-marker{display:none}
.cal-sum .adm-ico{flex:0 0 auto}
.cal-sum__txt{flex:1;min-width:0}
.cal-sum__txt strong{display:block;font-family:var(--citui-font-display);font-size:1rem}
.cal-sum__txt span{display:block;font-size:.82rem;color:var(--citui-muted);margin-top:2px}
/* Closed, the badge still answers the question the card asks. */
.cal-sum__badge{font-size:.78rem;padding:5px 11px;border-radius:var(--citui-radius-pill);
  background:var(--citui-navy-800);color:var(--citui-white);white-space:nowrap}
.cal-sum__badge.is-free{background:var(--citui-surface-2);color:var(--citui-muted)}
.cal-sum__chev{display:inline-flex;color:var(--citui-muted);transition:var(--citui-transition)}
details[open] > .cal-sum .cal-sum__chev{transform:rotate(180deg)}

/* ── calendar ─────────────────────────────────────────────────────── */
.cal-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px}
.cal-head a{display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;
  border:1px solid var(--citui-line);border-radius:var(--citui-radius-sm);
  text-decoration:none;color:var(--citui-ink);font-size:1.1rem}
.cal-head b{font-family:var(--citui-font-display);font-size:1.05rem}
.cal-dow,.cal-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:6px}
.cal-dow span{text-align:center;font-size:.74rem;color:var(--citui-muted);padding-bottom:4px}
.cal-cell{position:relative}
.cal-cell input{position:absolute;opacity:0;width:0;height:0}
.cal-cell label{display:flex;align-items:center;justify-content:center;
  aspect-ratio:1/1;min-height:42px;border:1px solid var(--citui-line);
  border-radius:var(--citui-radius-sm);cursor:pointer;font-size:.95rem;
  transition:var(--citui-transition);background:var(--citui-surface)}
.cal-cell label:hover{border-color:var(--citui-line-strong)}
/* Tapped = full — instant, no JS, no round trip. */
/* Tapped by the OWNER: solid, and re-tappable. Deliberately a lighter navy than a
   guest booking — the two used to be pixel-identical while behaving differently
   (one frees the night, the other opens a card). */
.cal-cell input:checked+label{background:var(--citui-navy-700);color:var(--citui-white);
  border-color:var(--citui-ink);font-weight:600}
.cal-cell input:focus-visible+label{outline:2px solid var(--citui-cyan-400);outline-offset:2px}
.cal-cell--blank{visibility:hidden}
.cal-cell--past label{color:var(--citui-muted);background:var(--citui-surface-2);
  cursor:default;opacity:.5}
/* Portal-owned: striped, clearly not the owner's to change here. */
.cal-cell--locked label{cursor:not-allowed;color:var(--citui-ink);
  border-color:var(--citui-line-strong);
  background:repeating-linear-gradient(135deg,var(--citui-surface-2),
    var(--citui-surface-2) 5px,color-mix(in srgb,var(--citui-navy-800) 16%,transparent) 5px,
    color-mix(in srgb,var(--citui-navy-800) 16%,transparent) 10px)}
.cal-legend{display:flex;flex-wrap:wrap;gap:16px;margin-top:14px;font-size:.85rem;
  color:var(--citui-muted)}
.cal-legend i{display:inline-block;width:16px;height:16px;border-radius:4px;
  border:1px solid var(--citui-line);vertical-align:-3px;margin-right:6px}
.cal-legend i.is-manual{background:var(--citui-navy-700);border-color:var(--citui-navy-700)}
.cal-legend i.is-full{background:var(--citui-navy-950);border-color:var(--citui-navy-950)}
.cal-legend i.is-portal{background:repeating-linear-gradient(135deg,var(--citui-surface-2),
  var(--citui-surface-2) 4px,color-mix(in srgb,var(--citui-navy-800) 16%,transparent) 4px,
  color-mix(in srgb,var(--citui-navy-800) 16%,transparent) 8px)}

/* ── taken days: a LINK, because something stands behind them ─────── */
.cal-cell--booked a,.cal-cell--linked a,.cal-cell--portal a{display:flex;align-items:center;
  justify-content:center;aspect-ratio:1/1;min-height:42px;border:1px solid var(--citui-line);
  border-radius:var(--citui-radius-sm);font-size:.95rem;text-decoration:none;
  transition:var(--citui-transition);color:var(--citui-ink);background:var(--citui-surface)}
/* A GUEST holds it: the darkest tone + the cyan signature dot, so it reads apart
   from the owner's own block at a glance. */
.cal-cell--booked a{background:var(--citui-navy-950);color:var(--citui-white);
  border-color:var(--citui-navy-950);font-weight:600;position:relative}
.cal-cell--booked a::after{content:"";position:absolute;right:6px;bottom:6px;width:6px;height:6px;
  border-radius:50%;background:var(--citui-cyan-400)}
.cal-cell--booked a:hover{background:var(--citui-navy-900)}
/* ADR-0114: another unit holds it — visible, explainable, but not releasable here. */
.cal-cell--linked a{border-color:var(--citui-line-strong);
  background:repeating-linear-gradient(135deg,var(--citui-surface-2),var(--citui-surface-2) 5px,
    color-mix(in srgb,var(--citui-navy-800) 18%,transparent) 5px,
    color-mix(in srgb,var(--citui-navy-800) 18%,transparent) 10px)}
.cal-cell--portal a{border-color:var(--citui-line-strong);
  background:repeating-linear-gradient(45deg,var(--citui-surface-2),var(--citui-surface-2) 5px,
    color-mix(in srgb,var(--citui-cyan-500) 22%,transparent) 5px,
    color-mix(in srgb,var(--citui-cyan-500) 22%,transparent) 10px)}
.cal-cell--linked a:hover,.cal-cell--portal a:hover{border-color:var(--citui-cyan-500)}
.cal-legend i.is-linked{background:repeating-linear-gradient(135deg,var(--citui-surface-2),
  var(--citui-surface-2) 4px,color-mix(in srgb,var(--citui-navy-800) 18%,transparent) 4px,
  color-mix(in srgb,var(--citui-navy-800) 18%,transparent) 8px)}

/* ── the day's detail card: a CENTERED pop-up, as the owner asked for on
      2026-09-08 (see the approved contract in design-refs/tenant-admin/
      booking-screen). The :target selector = zero JS, so it also works when a
      script fails — same rule as the calendar cells. ─────────────────── */
.daycard{display:none}
.daycard:target{display:block}
.daycard__bg{position:fixed;inset:0;background:color-mix(in srgb,var(--citui-navy-950) 45%,transparent);
  z-index:59}
.daycard__box{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:60;
  width:min(440px,calc(100vw - 28px));max-height:calc(100vh - 40px);overflow:auto;
  background:var(--citui-surface);border-radius:var(--citui-radius);padding:16px;
  box-shadow:var(--citui-shadow-md)}
.daycard__head{display:flex;align-items:flex-start;gap:10px;margin-bottom:10px}
.daycard__head strong{font-family:var(--citui-font-display);font-size:1.02rem;flex:1;min-width:0}
.daycard__close{text-decoration:none;color:var(--citui-muted);font-size:1.35rem;line-height:1;
  padding:0 4px;min-height:32px;display:inline-flex;align-items:center}
.daycard__tag{font-size:.72rem;padding:4px 10px;border-radius:var(--citui-radius-pill);
  white-space:nowrap;background:var(--citui-surface-2);color:var(--citui-muted);
  border:1px solid var(--citui-line-strong)}
.daycard__tag--ok{background:color-mix(in srgb,var(--citui-ok) 14%,#fff);
  color:color-mix(in srgb,var(--citui-ok) 80%,black);
  border-color:color-mix(in srgb,var(--citui-ok) 40%,transparent)}
.daycard dl{display:grid;grid-template-columns:auto 1fr;gap:7px 14px;margin:0 0 12px;font-size:.88rem}
.daycard dt{color:var(--citui-muted)}
.daycard dd{margin:0}
.daycard__note{font-size:.82rem;color:var(--citui-muted);line-height:1.5;margin:0 0 12px}
.daycard__acts{display:flex;gap:8px;flex-wrap:wrap}
.daycard__acts .citui-btn{font-size:.86rem}
/* Deliberately NOT sticky. A sticky bar collides with the fixed mobile nav bar
   (measured: it buried 65px of the save button), and sticky cannot lift itself
   above the end of its own containing block anyway. The rest of the admin ends
   its cards with a plain button and .adm-main__inner already reserves 96px at
   the bottom for the nav — so the boring version is the reliable one. */
.cal-save{background:var(--citui-surface);padding:14px 0 4px;
  margin-top:16px;border-top:1px solid var(--citui-line);display:flex;
  align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}

/* ── portal links ─────────────────────────────────────────────────── */
.plink{display:flex;align-items:center;gap:12px;padding:14px;border:1px solid var(--citui-line);
  border-radius:var(--citui-radius-sm);margin-bottom:10px}
.plink__txt{flex:1}
.plink__txt strong{display:block}
.plink__txt span{color:var(--citui-muted);font-size:.85rem}
.plink--ok{border-color:color-mix(in srgb,var(--citui-ok) 45%,transparent);
  background:color-mix(in srgb,var(--citui-ok) 7%,transparent)}
.plink--bad{border-color:color-mix(in srgb,var(--citui-warn) 50%,transparent);
  background:color-mix(in srgb,var(--citui-warn) 8%,transparent)}

/* ── portal sync cards (ADR-0361, plan „portal-sync” variant 1) ─────── */
.psync{display:grid;grid-template-columns:1fr;gap:10px;container-type:inline-size}
@container (min-width:760px){.psync{grid-template-columns:1fr 1fr;align-items:start}}
.psync__card{border:1px solid var(--citui-line);border-radius:var(--citui-radius-sm);padding:14px;background:var(--citui-panel)}
.psync__card--ok{border-color:color-mix(in srgb,var(--citui-ok) 45%,transparent)}
.psync__card--bad{border-color:color-mix(in srgb,var(--citui-bad) 55%,transparent)}
.psync__top{display:flex;align-items:center;gap:8px}
.psync__top strong{flex:1}
.psync__pill{font-size:.75rem;border-radius:var(--citui-radius-pill);padding:2px 9px;background:var(--citui-hover);color:var(--citui-muted);white-space:nowrap}
.psync__pill--ok{background:var(--citui-ok-soft);color:var(--citui-ok-ink)}
.psync__pill--bad{background:color-mix(in srgb,var(--citui-bad) 12%,transparent);color:var(--citui-bad-ink)}
.psync__help{margin-top:10px;border:1px solid var(--citui-line);border-radius:12px;background:var(--citui-surface)}
.psync__help summary{cursor:pointer;padding:9px 12px;font-weight:600;font-size:.85rem;color:var(--citui-link-ink);display:flex;align-items:center;gap:8px}
.psync__help ol{margin:0;padding:0 12px 12px 32px;font-size:.85rem}
.psync__help li{margin:4px 0}
.psync__step{margin-top:12px}
.psync__t{margin:0;font-weight:600;font-size:.88rem}
.psync__n{display:inline-grid;place-items:center;width:20px;height:20px;border-radius:50%;background:var(--citui-navy-900);color:var(--citui-white);font-size:.7rem;font-weight:700;margin-right:6px}
.psync__where{margin:4px 0 6px 26px;font-size:.8rem;color:var(--citui-muted)}
.psync__where code{background:var(--citui-hover);border-radius:6px;padding:1px 5px}
.psync__fld{display:flex;gap:6px;margin:0 0 0 26px}
.psync__fld .citui-input{flex:1;min-width:0}
.psync__status{margin:10px 0 0;font-size:.82rem;color:var(--citui-muted)}
.psync__status--bad{color:var(--citui-bad-ink)}
.psync__status--warn{color:var(--citui-warn-ink)}
.psync__fld--wrap{flex-wrap:wrap}
.psync__fld .u-delx{flex-basis:auto;order:0}
.psync__fld .u-delx[open]{flex-basis:100%}
.psync__fld .u-delx[open]>summary{margin-left:auto;display:flex;width:max-content}
.psync__fld-err{margin-left:26px}
.psync__note{margin:0 12px 8px;font-size:.82rem;color:var(--citui-muted)}
.psync__warn summary,.psync__log summary{color:var(--citui-ink)}
.psync__clash{margin-top:10px;border:2px solid var(--citui-bad);border-radius:12px;padding:10px 12px;
  background:color-mix(in srgb,var(--citui-bad) 8%,var(--citui-panel))}
.psync__clash-t{margin:0;display:flex;gap:8px;align-items:flex-start;font-weight:700;font-size:.86rem;color:var(--citui-bad-ink)}
.psync__clash ul{margin:6px 0 4px;padding-left:20px;font-size:.85rem}
.psync__clash .psync__note{margin:4px 0 0}
.psync__limits{margin:14px 0 0;padding:10px 0 0 18px;border-top:1px solid var(--citui-line);font-size:.8rem;color:var(--citui-muted)}
.psync__limits li{margin:2px 0}

/* ── module header: ONE block, not five scattered lines (approved 2026-09-08) ─ */
.mhead{background:var(--citui-navy-900);color:var(--citui-white);border-radius:var(--citui-radius-sm);
  padding:14px 15px;margin:0 0 14px}
.mhead__top{display:flex;align-items:center;gap:10px}
.mhead__top h2{font-family:var(--citui-font-display);font-size:1.06rem;margin:0;flex:1;min-width:0;
  color:inherit}
.mhead__ico{display:inline-flex;color:var(--citui-cyan-400)}
.mhead__price{font-size:.78rem;padding:4px 10px;border-radius:var(--citui-radius-pill);
  background:color-mix(in srgb,var(--citui-white) 16%,transparent);white-space:nowrap}
/* Measured (Elek FK-013 26, 2026-09-28): the global h1–h4 rule (ink-brand) and the price
   list's own ink/muted colours won over the header's white — dark text on navy, unreadable.
   Inside this dark block the title and the price take the block's colour. */
.mhead__price .adm-price__lead,.mhead__price .adm-price__alt{color:inherit}
.mhead__links{display:flex;gap:14px;margin-top:9px;font-size:.82rem;flex-wrap:wrap}
.mhead__links a{color:var(--citui-white);opacity:.82;text-decoration:none}
.mhead__links a:hover{opacity:1;text-decoration:underline}

/* ── unit tabs: only rendered when there really is more than one ───── */
.unit-tabs-card{padding-bottom:0}
.unit-tabs__h{font-family:var(--citui-font-display);font-size:1rem;margin:0 0 3px}
.unit-tabs{display:flex;overflow-x:auto;border-bottom:1px solid var(--citui-line);margin-top:10px}
.unit-tabs a{flex:0 0 auto;padding:11px 14px 10px;text-decoration:none;color:var(--citui-muted);
  font-size:.92rem;white-space:nowrap;border-bottom:2.5px solid transparent;min-height:44px}
.unit-tabs a small{display:block;font-size:.72rem;color:var(--citui-muted);font-weight:400}
.unit-tabs a[aria-current="true"]{color:var(--citui-ink);font-weight:600;
  border-bottom-color:var(--citui-cyan-500)}

/* (ADR-0224: the Fotók tab's photo kit moved to citui-admin.css — .adm-t / .adm-r) */

/* ── unit rows ──────────────────────────────────────────────────────── */
.unit-row{display:flex;align-items:center;gap:10px;padding:12px 0;
  border-bottom:1px solid var(--citui-line);flex-wrap:wrap}
.unit-row--new{border-bottom:0;padding-top:16px}
.unit-row__name{flex:1;min-width:160px}
.unit-row__cap{width:90px}
.unit-row__price{width:130px}
.unit-row--new .pr-decl{flex-basis:100%;margin:0}
/* ── új szoba (jóváhagyott terv room-add-B): csukott sáv → kiemelt doboz ── */
.unit-sec{margin:16px 0 0;font:600 .78rem/1.2 var(--citui-font-display);letter-spacing:.02em;
  text-transform:uppercase;color:var(--citui-muted)}
.unit-more{margin-top:16px}
.unit-more>summary{list-style:none;cursor:pointer;display:flex;gap:8px;align-items:center;justify-content:center;
  padding:14px;border:1.5px dashed var(--citui-line-strong);border-radius:12px;font-weight:600;color:var(--citui-link-ink)}
.unit-more>summary::-webkit-details-marker{display:none}
.unit-more>summary svg,.unit-new>h3 svg{width:16px;height:16px}
.unit-more:hover>summary{border-color:var(--citui-cyan-500)}
.unit-more[open]>summary{display:none}
.unit-new{padding:14px;border:1.5px solid var(--citui-cyan-500);border-radius:12px;background:var(--citui-accent-soft)}
.unit-new>h3{margin:0 0 4px;font:600 1rem/1.25 var(--citui-font-display);color:var(--citui-ink);display:flex;gap:8px;align-items:center}
.unit-new>p{margin:0 0 12px;font-size:.84rem;line-height:1.5;color:var(--citui-muted)}
.unit-new__room{flex-basis:100%;margin:0;font-size:.84rem;line-height:1.5;color:var(--citui-muted)}
.unit-new .unit-row{border-bottom:0;padding:0}
.unit-new__go{flex:1 1 100%;display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center}
.unit-new__err{flex:1 1 100%;margin:0;display:flex;gap:8px;align-items:flex-start;padding:10px 12px;border-radius:10px;
  background:color-mix(in srgb,var(--citui-bad) 12%,var(--citui-panel));color:var(--citui-bad-ink);
  font-size:.86rem;line-height:1.45;font-weight:600}
.unit-new__err[hidden]{display:none}
.unit-new__price{display:contents}
.unit-new__noprice{flex:1 1 100%;margin:0;padding:10px 12px;border-radius:10px;background:var(--citui-surface-2);color:var(--citui-muted);font-size:.86rem;line-height:1.45}
/* ADR-0392 (approved plan whole-house-simple): the whole-house card — its price form and
   the one box. Layout comes from .rs-wcard; these are the parts it did not have. */
.rs-house__price{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:10px;font-size:.84rem;color:var(--citui-ink)}
.rs-house__price .citui-input{width:120px}
.rs-house__more{flex-basis:100%;font-size:.8rem}
.rs-house__saved{display:flex;gap:6px;align-items:center;margin:8px 0 0;font-size:.82rem;font-weight:600;color:var(--citui-ok-ink)}
.rs-house .rs-wcard__c{align-self:start;grid-template-columns:minmax(0,1fr) auto}
.rs-house .rs-wq__o{background:var(--citui-panel)}
.unit-new__err svg{flex:none;margin-top:1px}
.rs-wq.is-missing{border-color:var(--citui-bad);box-shadow:0 0 0 3px color-mix(in srgb,var(--citui-bad) 22%,transparent)}
.rs-wq.is-missing legend{color:var(--citui-bad-ink)}
.nu-flash{margin:0 0 16px;scroll-margin-top:16px}
.nu-flash .mcfg-empty{margin:0}
.nu-flash__acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
.nu-flash__acts form{margin:0}
.unit-row__del{color:var(--citui-bad);border-color:color-mix(in srgb,var(--citui-bad) 35%,transparent)}

/* ── prices, one card per unit ───────────────────────────────────────── */
.price-row{display:flex;align-items:center;gap:12px;padding:11px 0;
  border-bottom:1px solid var(--citui-line);flex-wrap:wrap}
.price-row__txt{flex:1;min-width:150px}
.price-row__txt strong{display:block}
.price-row__txt span{color:var(--citui-muted);font-size:.85rem}
.price-row__amt{font-weight:600;white-space:nowrap}
.price-new{padding-top:14px}
/* Season fields — approved plan season-datepicker: a label ABOVE every field (the
   unlabelled row with a lone minimum unit was part of what the owner found unclear).
   The layout follows the FORM's own width (@container), not the viewport: the admin
   sidebar takes a third of a laptop screen. */
.pn-wrap{container-type:inline-size}
.pn-grid{display:flex;flex-wrap:wrap;gap:10px 12px;align-items:flex-end;position:relative}
.pn-f{display:flex;flex-direction:column;gap:5px;min-width:0}
.pn-l{font-size:.84em;font-weight:600;color:var(--citui-muted)}
.pn-f .citui-input{min-width:0}
.pn-name{flex:1.3 1 150px}
.pn-dates{flex:1.9 1 230px}
.pn-amt{flex:1 1 120px}
.pn-min{flex:.8 1 96px}
.pn-go{flex:0 0 auto}
.pn-full{flex:1 1 100%;min-width:0}
/* desktop: every field in one row, the notes and the preview under it */
.pn-grid>.sdp-near,.pn-grid>.sdp-took{order:1}
.pn-grid>.sdp-year{order:2}
.pn-grid>[data-sprev]{order:3}
.pn-grid .mcfg-suffix .citui-input{flex:1 1 0;width:0;max-width:none}
.pn-grid .mcfg-suffix>span{white-space:nowrap;color:var(--citui-muted)}
.price-new__dates{display:flex;align-items:center;gap:6px}
.price-new__dates .citui-input{flex:1 1 0;width:0;text-align:center}
@container (max-width:619px){
  /* Measured 2026-09-23 @390px: flex items default to min-width:auto, so the inputs'
     intrinsic width won and the second date field was cut off — every row shrinks. */
  .pn-name,.pn-dates,.pn-go{flex:1 1 100%}
  .pn-amt,.pn-min{flex:1 1 40%}
  .pn-go{order:5}
  .pn-grid>.sdp-near,.pn-grid>.sdp-took{order:1}
  .pn-name{order:0}
  .pn-dates{order:2}
  .pn-grid>.sdp-cal{order:3}
  .pn-amt,.pn-min{order:4}
  .pn-grid>.sdp-year,.pn-grid>[data-sprev]{order:6}
}
@media(max-width:520px){
  .price-row__amt{margin-left:auto}
}

/* ── booking requests inbox ─────────────────────────────────────────── */
.breq{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;
  padding:14px 0;border-bottom:1px solid var(--citui-line);flex-wrap:wrap}
.breq:last-child{border-bottom:0}
.breq__who{flex:1;min-width:180px}
.breq__who strong{display:block;font-size:1.02rem}
.breq__who span{display:block;color:var(--citui-muted);font-size:.88rem;margin-top:2px}
.breq__msg{font-style:italic}
.breq__act form{display:flex;gap:8px;flex-wrap:wrap}
/* ── module list row: switch + a separate "settings" affordance ───── */
.adm-modrow{display:flex;align-items:center;gap:8px}
.adm-modrow .adm-mod{flex:1;min-width:0}
.adm-mod__cfg{display:inline-flex;align-items:center;gap:6px;flex-shrink:0;
  padding:8px 12px;border:1px solid var(--citui-line);border-radius:var(--citui-radius-sm);
  text-decoration:none;color:var(--citui-ink);font-size:.86rem;white-space:nowrap}
.adm-mod__cfg:hover{border-color:var(--citui-line-strong);background:var(--citui-surface-2)}
/* Replaced module (booking took over enquiry's slot): visibly inactive but still
   listed, with the reason — hiding it would read as "my module disappeared". */
.adm-modrow.is-replaced{opacity:.62}
.adm-chip--off{background:var(--citui-surface-2);color:var(--citui-muted)}
/* KB help row (ADR-0045 §J): textual entry into the guide for THIS screen */
.mcfg-adv{margin:14px 0}.mcfg-adv>summary{cursor:pointer;font-weight:600;padding:10px 0;color:var(--citui-link-ink)}.mcfg-adv[open]>summary{margin-bottom:8px}
.mcfg-help{margin:2px 0 14px}
.mcfg-help a{display:inline-flex;align-items:center;gap:7px;color:var(--citui-ink);text-decoration:none;
  font-size:.88rem;border:1px solid var(--citui-line);border-radius:var(--citui-radius-pill);padding:7px 14px}
.mcfg-help a:hover{border-color:var(--citui-cyan-500)}
@media(max-width:520px){
  .mcfg-row{flex-direction:column;align-items:stretch}
  .mcfg-suffix .citui-input{max-width:none}
  .adm-mod__cfg span{display:none}
  .adm-mod__cfg{padding:8px 10px}
  .cal-save{flex-direction:column;align-items:stretch;gap:8px}
  .cal-save .citui-btn{width:100%}
  .unit-row{flex-direction:column;align-items:stretch}
  .unit-row__cap{width:100%}
  .unit-row__price{width:100%}
  .breq__act,.breq__act form{width:100%}
  .breq__act .citui-btn{flex:1}
}

/* ══ SZOBA-SZERKESZTŐ — a jóváhagyott D kontraktus (ADR-0198) ══════════════════
   assets/design-refs/tenant-admin/room-editor/README.md. Kártyarács + felugró +
   fülek. A felugró :target-tel nyílik és rádió-gombos fülekkel vált, tehát
   JavaScript NÉLKÜL is teljes — ugyanaz a szabály, mint a naptáré. */
.rs-head{display:flex;align-items:flex-start;gap:10px;margin:0 0 14px}
.rs-head h1{margin:0;font:600 1.15rem/1.25 var(--citui-font-display);color:var(--citui-ink)}
.rs-head p{margin:4px 0 0;color:var(--citui-muted);font-size:.85rem;line-height:1.5}
.rs-head .adm-ico{display:grid;place-items:center;width:36px;height:36px;border-radius:11px;flex:none;
  background:var(--citui-navy-900);color:var(--citui-cyan-300)}
@media(min-width:900px){.rs-head h1{font-size:1.45rem}.rs-head p{font-size:.92rem}}

/* ── a rács: mobilon KÉT oszlop (mind a négy szoba egy képernyőn), asztalin négy ── */
.rs-grid{display:grid;gap:10px;grid-template-columns:1fr 1fr}
@media(min-width:900px){.rs-grid{grid-template-columns:repeat(4,1fr);gap:14px}}
.rs-gcard{background:var(--citui-panel);border:1px solid var(--citui-line);
  border-radius:var(--citui-radius-sm);overflow:hidden;text-align:left;padding:0;
  font:inherit;color:var(--citui-ink);text-decoration:none;
  display:flex;flex-direction:column;transition:var(--citui-transition)}
.rs-gcard:hover{border-color:var(--citui-cyan-500);box-shadow:var(--citui-shadow-sm)}
.rs-gcard:focus-visible{outline:2px solid var(--citui-cyan-500);outline-offset:2px}
.rs-gim{position:relative;width:100%;aspect-ratio:4/3;background:var(--citui-surface-2)}
.rs-gim img{width:100%;height:100%;object-fit:cover;display:block}
.rs-cover__none{display:grid;place-items:center;height:100%;color:var(--citui-muted);
  font-size:.7rem;text-align:center;padding:8px;line-height:1.3}
.rs-gcount{position:absolute;right:6px;bottom:6px;display:inline-flex;align-items:center;gap:4px;
  background:color-mix(in srgb,var(--citui-navy-950) 74%,transparent);color:var(--citui-white);
  font:700 .62rem/1 var(--citui-font-text);padding:5px 8px;border-radius:var(--citui-radius-pill)}
.rs-gcount svg{width:11px;height:11px}
.rs-gbd{padding:9px 10px 11px;display:grid;gap:5px}
.rs-gbd b{font:600 .88rem/1.25 var(--citui-font-display);overflow:hidden;text-overflow:ellipsis;
  white-space:nowrap}
/* ⛔ A :not(.rs-b) KELL: a .rs-gbd span (0,1,1) VERNÉ a .rs-b--ok/--warn (0,1,0)
   színét, és mind a négy státusz-jelvény semleges szürke lenne — a szín elvesztené a
   jelentését (mérve a terv-körben: a kontraszt 5,5-ről 4,2-re esett). Ugyanaz a fajta
   ütközés, mint amikor egy link-szabály ette meg a gomb színét. */
.rs-gbd>span:not(.rs-b){color:var(--citui-muted);font-size:.74rem}
/* a jelvény a SZÖVEGÉIG érjen, ne a kártya széléig (rács-cellában a nyújtás az alap) */
.rs-gbd>.rs-b{justify-self:start}
@media(min-width:900px){.rs-gbd b{font-size:1rem}.rs-gbd>span:not(.rs-b){font-size:.8rem}}

/* ⛔ NINCS white-space:nowrap — azzal a hosszú állapot-szöveg darabja a kártya
   overflow:hidden-je alá esne, vagyis pont AZT nem lehetne elolvasni, AMI HIÁNYZIK.
   A jelvény inkább TÖRJÖN KÉT SORBA. */
.rs-b{display:inline-flex;align-items:flex-start;gap:4px;
  font:600 .68rem/1.35 var(--citui-font-text);border-radius:12px;padding:5px 9px;
  white-space:normal;text-align:left;max-width:100%}
.rs-b svg{width:12px;height:12px;flex:none;margin-top:1px}
.rs-b--ok{background:var(--citui-ok-soft);color:var(--citui-ok-ink)}
.rs-b--warn{background:color-mix(in srgb,var(--citui-warn) 15%,var(--citui-panel));
  color:var(--citui-warn-ink)}
.rs-b--clash{background:color-mix(in srgb,var(--citui-bad) 12%,var(--citui-panel));
  color:var(--citui-bad-ink)}

/* ── új egység: a rács alatt, egyetlen szaggatott vezérlő ── */
.rs-new{border:1.5px dashed var(--citui-line-strong);border-radius:var(--citui-radius-sm);
  margin-top:12px;background:transparent}
.rs-new>summary{display:flex;align-items:center;gap:9px;padding:13px;cursor:pointer;
  font:600 .88rem/1 var(--citui-font-text);color:var(--citui-link-ink);list-style:none}
.rs-new>summary::-webkit-details-marker{display:none}
.rs-new>summary svg{width:18px;height:18px}
.rs-new:hover{border-color:var(--citui-cyan-500)}
.rs-new .unit-row{padding:0 13px 13px;margin:0}

/* ── a felugró: :target = nulla JS ── */
.rs-modal{display:none}
.rs-modal:target{display:block}
.rs-backdrop{position:fixed;inset:0;z-index:59;
  background:color-mix(in srgb,var(--citui-navy-950) 62%,transparent)}
/* KÖT: mobilon majdnem teljes képernyő, de LÁTHATÓ kerettel — ha kitöltené, már nem
   felugrónak, hanem másik oldalnak olvasódna. */
.rs-pop{position:fixed;z-index:60;left:9px;right:9px;top:15px;
  bottom:max(15px,env(safe-area-inset-bottom));display:flex;flex-direction:column;
  overflow:hidden;background:var(--citui-panel);border-radius:18px;
  box-shadow:var(--citui-shadow-md);border:1px solid var(--citui-line-strong)}
/* KÖT: asztalin NEM lapot borít — középre zárt párbeszéd, a rács ott marad mögötte. */
@media(min-width:900px){
  .rs-pop{left:50%;right:auto;transform:translateX(-50%);width:min(960px,92%);top:34px;bottom:34px}
}
.rs-pop__top{flex:none;display:flex;align-items:center;gap:10px;padding:11px 12px;
  background:var(--citui-navy-900);color:var(--citui-white)}
.rs-pop__top b{font:600 .98rem/1.2 var(--citui-font-display);flex:1;overflow:hidden;
  text-overflow:ellipsis;white-space:nowrap}
.rs-pop__meta{font-size:.76rem;color:var(--citui-cyan-300);white-space:nowrap;flex:none}
.rs-pop__x{width:34px;height:34px;border-radius:50%;border:1px solid var(--citui-line-strong);
  background:transparent;color:var(--citui-white);cursor:pointer;display:grid;place-items:center;
  flex:none;text-decoration:none}
.rs-pop__x:hover{background:var(--citui-cyan-500);color:var(--citui-navy-950);
  border-color:var(--citui-cyan-500)}
@media(min-width:900px){.rs-pop__top{padding:14px 18px}.rs-pop__top b{font-size:1.15rem}}
.rs-pop__body{flex:1;overflow-y:auto;padding:14px 12px}
@media(min-width:900px){.rs-pop__body{padding:20px 22px}}
/* KÖT: a Mentés RÖGZÍTETT lábazatban — a törzs görget, a lábazat nem mozdul. */
.rs-pop__foot{flex:none;border-top:1px solid var(--citui-line);background:var(--citui-panel);
  padding:10px 12px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
@media(min-width:900px){.rs-pop__foot{padding:12px 22px}}
.rs-del{margin-left:auto;background:transparent;border:0;cursor:pointer;color:var(--citui-muted);
  font:600 .76rem/1 var(--citui-font-text);text-decoration:underline;text-underline-offset:3px}
.rs-del:hover{color:var(--citui-bad)}
/* Elek A-1 (approved plan m1-elek-javitasok ①): the delete opens a confirmation IN
   PLACE — details/summary, so it works without JS — modelled on the booking verdict. */
.u-delx{flex-basis:100%;order:9}
.u-delx>summary{list-style:none;display:inline-flex;align-items:center;min-height:44px;cursor:pointer}
.u-delx>summary::-webkit-details-marker{display:none}
.rs-pop__foot .u-delx{flex-basis:auto;order:0;margin-left:auto}
.rs-pop__foot .u-delx[open]{flex-basis:100%;margin-left:0}
.rs-pop__foot .u-delx[open]>summary{margin-left:auto;display:flex;width:max-content}
.u-delx[open]>summary{color:var(--citui-bad)}
.u-cf{margin-top:4px;border:2px solid var(--citui-bad);border-radius:13px;padding:12px;
  background:color-mix(in srgb,var(--citui-bad) 8%,var(--citui-panel));text-align:left}
.u-cf--block{border-color:var(--citui-warn);background:color-mix(in srgb,var(--citui-warn) 10%,var(--citui-panel))}
.u-cf__q{margin:0;font-size:.98rem;font-weight:800;line-height:1.35;color:var(--citui-ink)}
.u-cf__c{margin:6px 0 0;font-size:.84rem;line-height:1.5;color:var(--citui-ink)}
.u-cf ul{margin:6px 0 0;padding-left:18px;font-size:.84rem;line-height:1.55;color:var(--citui-ink)}
.u-cf__row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px;margin-top:12px}
.u-cf__row .citui-btn{min-height:44px;justify-content:center;text-align:center}
.u-cf__yes{background:var(--citui-bad);border-color:var(--citui-bad);color:var(--citui-on-bad)}

/* ── fülek: rádió-gomb + label, tehát JS nélkül is váltanak ── */
.rs-tabin{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
.rs-tabs{flex:none;display:flex;gap:4px;border-bottom:1px solid var(--citui-line);padding:0 10px;
  overflow-x:auto;background:var(--citui-surface)}
.rs-tab{padding:11px 10px 9px;font:600 .8rem/1 var(--citui-font-text);color:var(--citui-muted);
  white-space:nowrap;border-bottom:2.5px solid transparent;margin-bottom:-1px;cursor:pointer}
.rs-tab:hover{color:var(--citui-ink)}
.rs-tab em{font-style:normal;font-weight:700;opacity:.7;margin-left:4px}
@media(min-width:900px){.rs-tabs{padding:0 16px}.rs-tab{padding:13px 14px 11px;font-size:.88rem}}
.rs-pane{display:none}
.rs-tabin--alap:checked~.rs-tabs .rs-tab--alap,
.rs-tabin--kep:checked~.rs-tabs .rs-tab--kep,
.rs-tabin--fel:checked~.rs-tabs .rs-tab--fel{color:var(--citui-link-ink);
  border-bottom-color:var(--citui-cyan-500)}
.rs-tabin--alap:checked~.rs-pop__body .rs-pane--alap,
.rs-tabin--kep:checked~.rs-pop__body .rs-pane--kep,
.rs-tabin--fel:checked~.rs-pop__body .rs-pane--fel{display:block}

/* ── szakaszok a felugróban ── */
.rs-sec{display:grid;gap:10px}
.rs-sec>h4{margin:0;font:600 .8rem/1.2 var(--citui-font-text);color:var(--citui-ink);
  display:flex;align-items:center;gap:6px}
.rs-sec>h4 svg{width:15px;height:15px;color:var(--citui-cyan-500)}
.rs-why{margin:0;color:var(--citui-muted);font-size:.76rem;line-height:1.5}
.rs-row2{display:grid;gap:10px;grid-template-columns:1fr}
@media(min-width:560px){.rs-row2{grid-template-columns:1fr 130px}}
/* asztali külön tervezői döntés: űrlap BAL + élő vendég-előnézet JOBB */
@media(min-width:900px){
  .rs-two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.05fr);gap:22px;
    align-items:start}
}
.rs-gcard--preview{max-width:290px;border-style:dashed}
.rs-gcard--preview:hover{box-shadow:none;border-color:var(--citui-line)}

/* ── a nagy borító-előnézet ── */
.rs-hero{position:relative;border-radius:12px;overflow:hidden;background:var(--citui-surface-2);
  border:1px solid var(--citui-line);aspect-ratio:16/10}
@media(min-width:900px){.rs-hero{aspect-ratio:16/7}}
.rs-hero img{width:100%;height:100%;object-fit:cover;display:block}
.rs-hero .rs-cover__none{font-size:.82rem;padding:14px;line-height:1.4}
.rs-herolab{position:absolute;left:8px;top:8px;display:inline-flex;align-items:center;gap:5px;
  background:color-mix(in srgb,var(--citui-navy-950) 76%,transparent);color:var(--citui-white);
  font:600 .68rem/1 var(--citui-font-text);padding:6px 9px;border-radius:var(--citui-radius-pill)}
.rs-herolab svg{width:12px;height:12px;color:var(--citui-cyan-300)}

/* ── feltöltés: elsődleges gomb a fül TETEJÉN (nem a szalag végén, ahol kiszorul) ── */
.rs-acts{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.rs-upbtn{display:inline-flex;align-items:center;gap:6px;cursor:pointer}
.rs-upbtn svg{width:15px;height:15px}
.rs-upbtn input{position:absolute;width:1px;height:1px;opacity:0}

/* ── üzenet-sávok ── */
.rs-msg{display:flex;align-items:flex-start;gap:7px;border-radius:10px;padding:8px 10px;
  font-size:.77rem;line-height:1.45}
.rs-msg svg{width:14px;height:14px;flex:none;margin-top:1px}
.rs-msg--ok{background:var(--citui-ok-soft);color:var(--citui-ok-ink)}
.rs-msg--bad{background:color-mix(in srgb,var(--citui-bad) 10%,var(--citui-panel));
  color:var(--citui-bad-ink)}
.rs-msg--warn{background:color-mix(in srgb,var(--citui-warn) 14%,var(--citui-panel));
  color:var(--citui-warn-ink)}
.rs-msg b{font-weight:700}

/* ── a ház KÖZÖS képtára ── */
.rs-lib{border:1px solid var(--citui-line);border-radius:12px;padding:10px;
  background:var(--citui-surface)}
.rs-libgrid{display:grid;gap:8px;grid-template-columns:repeat(3,1fr)}
@media(min-width:560px){.rs-libgrid{grid-template-columns:repeat(4,1fr)}}
/* KÖT: asztalin HAT oszlop — a szélesebb hely vigyen is valamit */
@media(min-width:900px){.rs-libgrid{grid-template-columns:repeat(6,1fr)}}
.rs-libcell{position:relative;display:block;cursor:pointer}
/* KÖT: a nem hozzárendelt kép HALVÁNY — ránézésre látszik, mi tartozik ide */
.rs-libcell img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:9px;display:block;
  border:1px solid var(--citui-line);opacity:.45;transition:var(--citui-transition)}
.rs-libcell input{position:absolute;opacity:0;width:1px;height:1px}
.rs-libtick{position:absolute;left:5px;top:5px;width:20px;height:20px;border-radius:50%;
  display:grid;place-items:center;background:var(--citui-panel);
  border:1px solid var(--citui-line-strong);color:var(--citui-muted)}
.rs-libcell input:checked~.rs-libtick{background:var(--citui-cyan-500);
  border-color:var(--citui-cyan-500);color:var(--citui-navy-950)}
.rs-libcell input:checked~img{opacity:1;border-color:var(--citui-cyan-500);
  box-shadow:0 0 0 2px color-mix(in srgb,var(--citui-cyan-500) 40%,transparent)}
.rs-libtick svg{width:12px;height:12px}
.rs-libcov{position:absolute;right:4px;bottom:4px;border:0;border-radius:var(--citui-radius-pill);
  padding:4px 7px;display:inline-flex;align-items:center;gap:3px;cursor:pointer;
  background:color-mix(in srgb,var(--citui-navy-950) 70%,transparent);color:var(--citui-white);
  font:700 .6rem/1 var(--citui-font-text)}
.rs-libcov svg{width:11px;height:11px}
.rs-libcov[data-on=true]{background:var(--citui-cyan-500);color:var(--citui-navy-950)}
.rs-libcov:hover{background:var(--citui-cyan-400);color:var(--citui-navy-950)}
.rs-libfoot{margin:9px 0 0;color:var(--citui-muted);font-size:.74rem;line-height:1.5}

/* ── felszereltség: kompakt csempék + egy gombra nyíló katalógus ── */
.rs-ams{display:flex;flex-wrap:wrap;gap:6px}
.rs-am{display:inline-flex;align-items:center;gap:5px;border:1px solid var(--citui-line);
  border-radius:var(--citui-radius-pill);padding:5px 9px;background:var(--citui-panel);
  font-size:.75rem;color:var(--citui-ink)}
.rs-am svg{width:14px;height:14px;color:var(--citui-cyan-500);flex:none}
.rs-am--other svg{color:var(--citui-muted)}
.rs-amcat{border:1px solid var(--citui-line);border-radius:12px;background:var(--citui-surface);
  margin-top:4px}
.rs-amcat>summary{display:inline-flex;align-items:center;gap:6px;padding:9px 13px;cursor:pointer;
  font:600 .78rem/1 var(--citui-font-text);color:var(--citui-link-ink);list-style:none}
.rs-amcat>summary::-webkit-details-marker{display:none}
.rs-amcat>summary svg{width:13px;height:13px}
.rs-amcat .ampick{padding:0 10px 10px}
/* ── Review inbox — approved contract B, assets/design-refs/console/reviews-inbox/.
   Grouped by state; rows lay out in three columns once the CONTAINER is 640px. */
.rv-inbox{container-type:inline-size}
.rv-flash{margin:0 0 12px}
.rv-group{margin-top:18px}
.rv-group:first-of-type{margin-top:6px}
.rv-group__h{display:flex;align-items:center;gap:8px;margin:0 0 8px;font:700 .8rem/1 var(--citui-font-display);
  letter-spacing:.5px;text-transform:uppercase;color:var(--citui-muted)}
.rv-group__h .n{font-variant-numeric:tabular-nums;background:var(--citui-surface-2);border-radius:var(--citui-radius-pill);
  padding:3px 8px;color:var(--citui-ink)}
.rv-group--wait .rv-group__h{color:var(--citui-ink)}
.rv-group--wait .rv-group__h .n{background:var(--citui-cyan-500);color:var(--citui-navy-950)}
.rv-group__rows{border:1px solid var(--citui-line);border-radius:var(--citui-radius-sm);overflow:hidden;background:var(--citui-panel)}
.rv-group--wait .rv-group__rows{border-color:color-mix(in srgb,var(--citui-cyan-500) 55%,transparent)}
.rv-row{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;padding:14px 16px}
.rv-row + .rv-row{border-top:1px solid var(--citui-line)}
.rv-row__who strong{font:700 .98rem/1.3 var(--citui-font-text);color:var(--citui-ink);overflow-wrap:anywhere}
.rv-row__meta{display:block;font-size:.8rem;color:var(--citui-muted)}
.rv-row__text{min-width:0}
.rv-row__body{margin:2px 0 4px;font-size:.92rem;line-height:1.55;color:var(--citui-ink);overflow-wrap:anywhere}
.rv-row__body--clamp{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.rv-row__tgl{position:absolute;opacity:0;width:1px;height:1px;pointer-events:none}
.rv-row__tgl:checked + .rv-row__body--clamp{display:block;-webkit-line-clamp:unset;overflow:visible}
.rv-row__more{display:inline-block;color:var(--citui-link-ink);font:600 .82rem/1.4 var(--citui-font-text);cursor:pointer}
.rv-row__tgl:focus-visible ~ .rv-row__more{outline:2px solid var(--citui-cyan-500);outline-offset:2px;border-radius:4px}
.rv-more-close{display:none}
.rv-row__tgl:checked ~ .rv-row__more .rv-more-open{display:none}
.rv-row__tgl:checked ~ .rv-row__more .rv-more-close{display:inline}
.rv-row__acts{display:flex;gap:8px;flex-wrap:wrap;margin:4px 0 0}
.rv-row__acts .citui-btn{padding:9px 16px;font-size:.88rem}
.rv-group--off .rv-row{background:var(--citui-surface)}
.rv-group--off .rv-row__body{color:var(--citui-muted)}
.rv-group__empty{margin:0;padding:12px 16px;font-size:.86rem;color:var(--citui-muted)}
@container (min-width:640px){
  .rv-row{grid-template-columns:190px minmax(0,1fr) auto;column-gap:20px;align-items:start}
  .rv-row__who{grid-column:1;grid-row:1}
  .rv-row > .rv-stars{grid-column:1;grid-row:2}
  .rv-row__text{grid-column:2;grid-row:1 / span 2}
  .rv-row__acts{grid-column:3;grid-row:1 / span 2;flex-direction:column;align-items:stretch;margin:0}
}
.rv-stars{display:inline-flex;align-items:center;gap:8px;white-space:nowrap}
.rv-stars__g{font-size:1.02rem;letter-spacing:1px;line-height:1}
.rv-stars__g .on{color:var(--citui-warn)}
.rv-stars__g .off{color:var(--citui-line-strong)}
.rv-stars__n{font:700 .82rem/1 var(--citui-font-text);font-variant-numeric:tabular-nums;color:var(--citui-ink);
  background:var(--citui-surface-2);border-radius:var(--citui-radius-pill);padding:4px 8px}
.rv-stars--low .rv-stars__n{background:color-mix(in srgb,var(--citui-bad) 14%,transparent);color:var(--citui-bad-ink)}
.rv-gr{display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin:0 0 10px}
.rv-gr__num{font:700 2rem/1 var(--citui-font-display);color:var(--citui-ink)}
.rv-gr__cnt{font-size:.88rem;color:var(--citui-muted)}
.rv-gr.is-off > *{opacity:.45}
.rv-gr-state{display:flex;gap:8px;align-items:flex-start;margin:0 0 10px;padding:10px 12px;border-radius:12px;font-size:.88rem;line-height:1.5}
.rv-gr-state svg{flex:none;margin-top:2px}
.rv-gr-state--on{background:var(--citui-ok-soft);color:var(--citui-ok-ink)}
.rv-gr-state a{color:inherit;font-weight:700}
.rv-gr-state--off{background:color-mix(in srgb,var(--citui-warn) 14%,transparent);color:var(--citui-warn-ink)}
/* ── 0074 season editor + year strip — approved plan season-year-price (B·1),
   assets/design-refs/tenant-admin/season-year-price/. The strip measures ITS OWN
   width (@container), so the phone gets one card + a peeking edge, a desktop ~2⅓. */
.season-block{border-bottom:1px solid var(--citui-line);padding-bottom:14px;margin-bottom:4px;scroll-margin-top:80px}
.season-block .price-row{border-bottom:0}
.season-act{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.season-act form{margin:0}
.s-move{display:inline-flex;flex-direction:column;gap:2px}
.s-move button{width:30px;height:22px;display:grid;place-items:center;padding:0;border-radius:7px;
  border:1px solid var(--citui-line-strong);background:var(--citui-panel);color:var(--citui-ink);cursor:pointer}
.s-move button:disabled{opacity:.3;cursor:default}
.s-move .up svg{transform:rotate(180deg)}
.s-edit{background:var(--citui-surface-2);border-radius:var(--citui-radius-sm);padding:12px;margin:4px 0 10px}
.s-edit .pn-grid [data-sprev]:empty{display:none}
.s-prev{margin:10px 0 0;font-size:.86rem;line-height:1.5;padding:9px 11px;border-radius:var(--citui-radius-sm);
  background:var(--citui-panel);border:1px solid var(--citui-line)}
.s-prev b{color:var(--citui-ink)}
.s-prev--bad{color:var(--citui-bad);border-color:color-mix(in srgb,var(--citui-bad) 40%,transparent)}
.s-warn{margin:8px 0 0;font-size:.84rem;line-height:1.5;padding:9px 11px;border-radius:var(--citui-radius-sm);
  background:color-mix(in srgb,var(--citui-warn) 10%,var(--citui-panel));border:1px solid color-mix(in srgb,var(--citui-warn) 38%,transparent)}
.s-btns{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}
.s-flash{color:var(--citui-ok-ink);font-size:.84rem;font-weight:600;margin:6px 0 0}
.s-err{color:var(--citui-bad);font-size:.84rem;margin:6px 0 0}
.s-prev__next{color:var(--citui-muted)}
/* ── the date pickers, the name list, the year calendar (cit-season-editor.js) ── */
/* the admin's own field look (citui-admin.css .citui-input), so the two date buttons
   sit in the row like the fields next to them */
.sdp-btn{flex:1 1 0;min-width:0;display:flex;align-items:center;gap:7px;align-self:stretch;padding:8px 10px;
  border:1px solid var(--citui-line);border-radius:6px;background:var(--citui-field);
  color:var(--citui-ink);font:inherit;font-size:.95em;cursor:pointer;text-align:left;white-space:nowrap;overflow:hidden}
.sdp-btn svg{flex:none;color:var(--citui-link-ink)}
.sdp-btn span{overflow:hidden;text-overflow:ellipsis}
.sdp-btn.is-ph{color:var(--citui-muted)}
.sdp-btn.is-on,.sdp-btn:focus-visible{border-color:var(--citui-cyan-500);outline:0;
  box-shadow:0 0 0 3px color-mix(in srgb,var(--citui-cyan-500) 22%,transparent)}
.sdp-dash{color:var(--citui-muted)}
.sdp-cal{position:fixed;z-index:30;width:540px;max-width:calc(100vw - 16px);box-sizing:border-box;padding:14px;
  background:var(--citui-panel);border:1px solid var(--citui-line-strong);border-radius:12px;
  box-shadow:0 18px 50px color-mix(in srgb,var(--citui-navy-950) 22%,transparent);color:var(--citui-ink);font-weight:400}
.sdp-cal[hidden]{display:none}
.sdp-cal.is-inline{position:static;width:auto;max-width:none;flex:1 1 100%;box-shadow:none}
.sdp-ycal{position:static;width:auto;max-width:none;margin:4px 0 6px;box-shadow:none}
.sdp-top{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;margin-bottom:10px}
.sdp-top h4{margin:0 0 2px;font-size:.95rem}
.sdp-step{font-size:.85rem;font-weight:600}
.sdp-nav{display:flex;gap:6px;flex:none}
.sdp-nav button{width:36px;height:36px;border-radius:8px;border:1px solid var(--citui-line);background:var(--citui-panel);
  color:var(--citui-ink);cursor:pointer;display:grid;place-items:center;padding:0}
.sdp-months{display:grid;grid-template-columns:1fr 1fr;gap:18px}
.sdp-cal.is-inline .sdp-months,.sdp-cal.is-one .sdp-months{grid-template-columns:1fr}
.sdp-mon h5{margin:0 0 8px;font-size:.92rem;font-weight:700;color:var(--citui-ink)}
.sdp-cal:not(.sdp-ycal) .sdp-mon h5::first-letter{text-transform:uppercase}
.sdp-wk{display:grid;grid-template-columns:repeat(7,1fr);gap:3px;margin-bottom:3px;text-align:center;
  font-size:.72rem;font-weight:700;color:var(--citui-muted)}
.sdp-wk .we{color:var(--citui-link-ink)}
.sdp-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:3px}
.sdp-grid button{height:36px;border:0;border-radius:7px;background:transparent;color:var(--citui-ink);
  font:500 .88rem var(--citui-font-text);cursor:pointer;padding:0}
.sdp-grid button:hover:not(:disabled){background:var(--citui-hover,var(--citui-surface-2))}
.sdp-grid button:disabled{color:var(--citui-muted);opacity:.4;cursor:default}
.sdp-grid button.we{font-weight:700}
.sdp-grid button.in{background:color-mix(in srgb,var(--citui-cyan-500) 18%,var(--citui-panel));border-radius:0}
.sdp-grid button.end{background:var(--citui-cyan-500);color:var(--citui-accent-ink,var(--citui-navy-900));font-weight:700;border-radius:7px}
.sdp-grid button.oth{box-shadow:inset 0 -3px 0 color-mix(in srgb,var(--citui-warn) 70%,transparent)}
.sdp-pad{height:36px}
.sdp-foot{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:12px;padding-top:10px;
  border-top:1px solid var(--citui-line);font-size:.8rem;color:var(--citui-muted);flex-wrap:wrap}
.sdp-key{display:inline-block;width:14px;height:3px;margin-right:5px;vertical-align:middle;
  background:color-mix(in srgb,var(--citui-warn) 70%,transparent)}
.sdp-sum{color:var(--citui-ink);font-size:.84rem;line-height:1.5;flex:1 1 260px}
.sdp-muted{color:var(--citui-muted)}
.sdp-acts{display:flex;gap:8px;flex-wrap:wrap}
@container (max-width:619px){
  .sdp-grid button,.sdp-pad{height:40px}
  .sdp-foot .citui-btn{flex:1 1 auto}
}
.sdp-year__lbl{font-size:.78rem;font-weight:600;color:var(--citui-muted);margin:2px 0 5px}
.sdp-year__bar{position:relative;display:grid;grid-template-columns:repeat(12,minmax(0,1fr));height:58px;
  border:1px solid var(--citui-line);border-radius:8px;overflow:hidden}
.sdp-year__bar>button{border:0;border-right:1px solid var(--citui-line);background:var(--citui-panel);color:var(--citui-muted);
  font:600 .7rem var(--citui-font-text);cursor:pointer;display:flex;justify-content:center;align-items:flex-start;padding:5px 0 0;
  text-transform:capitalize;min-width:0;overflow:hidden}
.sdp-year__bar>button:nth-child(12){border-right:0}
.sdp-seg{position:absolute;height:11px;border-radius:4px;pointer-events:none}
.sdp-seg.is-new{bottom:7px;background:var(--citui-cyan-500)}
.sdp-seg.is-other{bottom:23px;background:color-mix(in srgb,var(--citui-warn) 55%,var(--citui-panel))}
.sdp-year__key{display:flex;gap:6px 14px;flex-wrap:wrap;margin-top:6px;font-size:.76rem;color:var(--citui-muted)}
.sdp-year__key i{display:inline-block;width:14px;height:8px;border-radius:2px;margin-right:5px;vertical-align:middle}
.sdp-year__key i.is-new{background:var(--citui-cyan-500)}
.sdp-year__key i.is-other{background:color-mix(in srgb,var(--citui-warn) 55%,var(--citui-panel))}
.pn-name{position:relative}
.sdp-lb{position:absolute;z-index:25;top:100%;left:0;margin:4px 0 0;padding:6px;list-style:none;box-sizing:border-box;
  min-width:100%;width:max-content;max-width:min(420px,100cqw);max-height:320px;overflow:auto;
  background:var(--citui-panel);border:1px solid var(--citui-line-strong);border-radius:10px;
  box-shadow:0 18px 50px color-mix(in srgb,var(--citui-navy-950) 22%,transparent)}
.sdp-lb[hidden]{display:none}
.sdp-lb__h{padding:6px 10px 4px;font-size:.7rem;font-weight:700;letter-spacing:.03em;text-transform:uppercase;color:var(--citui-muted)}
.sdp-lb li[role=option]{display:flex;justify-content:space-between;align-items:center;gap:14px;min-height:40px;padding:8px 10px;
  border-radius:7px;cursor:pointer;color:var(--citui-ink);font-size:.9rem;font-weight:600}
.sdp-lb li[role=option] small{font-size:.76rem;font-weight:500;color:var(--citui-muted);text-align:right}
.sdp-lb li[aria-selected=true],.sdp-lb li[role=option]:hover{background:var(--citui-hover,var(--citui-surface-2))}
.sdp-lb li[aria-disabled=true]{cursor:default;color:var(--citui-muted)}
.sdp-lb li[aria-disabled=true]:hover{background:none}
.sdp-lb mark{background:none;color:var(--citui-link-ink);font-weight:800}
@container (max-width:619px){.sdp-lb{width:100%;max-width:100%}}
.sdp-near{margin:0;padding:8px 12px;border-radius:8px;background:var(--citui-surface-2);color:var(--citui-ink);
  font-size:.86rem;line-height:2.1;font-weight:400}
.sdp-near[hidden],.sdp-took[hidden]{display:none}
.sdp-chip{display:inline-flex;align-items:center;min-height:34px;margin-left:8px;padding:0 12px;vertical-align:middle;
  border:1px solid var(--citui-line-strong);border-radius:999px;background:var(--citui-panel);color:var(--citui-ink);
  font:600 .84rem var(--citui-font-text);cursor:pointer}
.sdp-took{margin:0;font-size:.82rem;color:var(--citui-muted);font-weight:400}
.ys-cell.is-act{box-shadow:0 0 0 3px color-mix(in srgb,var(--citui-cyan-500) 30%,transparent)}
.wrap-tag{display:inline-block;margin-left:6px;font-size:.72rem;font-weight:700;padding:1px 7px;border-radius:999px;
  background:color-mix(in srgb,var(--citui-cyan-400) 16%,var(--citui-panel));color:var(--citui-ink)}
.ys-head{display:flex;align-items:center;gap:8px;margin:6px 0 8px}
.ys-head__t{flex:1;font-size:.84rem;color:var(--citui-muted)}
.ys-head__t b{color:var(--citui-ink)}
.ys-arrow{width:36px;height:36px;flex:0 0 36px;border-radius:50%;border:1px solid var(--citui-line-strong);
  background:var(--citui-panel);display:grid;place-items:center;cursor:pointer;color:var(--citui-ink);padding:0}
.ys-arrow[hidden]{display:none}
.ys-arrow:disabled{opacity:.35;cursor:default}
.ys-arrow--l svg{transform:rotate(90deg)}
.ys-arrow--r svg{transform:rotate(-90deg)}
.ys-wrap{position:relative;container-type:inline-size}
.ys{display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x mandatory;padding:2px 2px 12px;
  scrollbar-width:thin;overscroll-behavior-x:contain}
.ys-cell{flex:0 0 80%;scroll-snap-align:start;border:1px solid var(--citui-line);border-radius:var(--citui-radius-sm);
  padding:10px 12px;background:var(--citui-panel);box-sizing:border-box;margin:0}
@container (min-width:560px){.ys-cell{flex-basis:calc((100% - 20px) / 2.35)}}
.ys-wrap::after{content:"";position:absolute;top:0;right:0;bottom:12px;width:44px;pointer-events:none;
  background:linear-gradient(to right,transparent,var(--citui-white))}
.ys-cell.is-own{border-color:color-mix(in srgb,var(--citui-cyan-400) 70%,transparent);
  background:color-mix(in srgb,var(--citui-cyan-400) 7%,var(--citui-panel))}
.ys-cell__y{display:flex;justify-content:space-between;gap:6px;font-weight:700;font-size:.95rem}
.ys-cell__y em{font-style:normal;font-weight:600;font-size:.74rem;color:var(--citui-muted);align-self:center}
.ys-cell.is-own .ys-cell__y em{color:var(--citui-ink)}
.ys-cell__d{font-size:.78rem;color:var(--citui-muted);margin:2px 0 8px}
.ys-cell .mcfg-suffix .citui-input{max-width:none;flex:1;min-width:0}
.ys-cell__act{display:flex;gap:8px;margin-top:8px;flex-wrap:wrap}
.ys-cell__act .citui-btn{padding:6px 12px;font-size:.82rem}
.ys-days>summary{font-size:.8rem;font-weight:600;color:var(--citui-link-ink);padding:6px 0 0;cursor:pointer;
  text-decoration:underline;text-underline-offset:3px;list-style:none}
.ys-days>summary::-webkit-details-marker{display:none}
.ys-days__in{display:flex;align-items:center;gap:6px;margin-top:6px}
.ys-days__in .citui-input{width:74px;text-align:center;padding-left:6px;padding-right:6px}
.ys-more{flex:0 0 60px;display:grid;place-items:center;color:var(--citui-muted)}
.ys-more svg{transform:rotate(-90deg)}
/* ── ADR-0378 meal plans — approved plan tenant-admin/ellatas (B: table + drop-down).
   The table measures ITS OWN width (@container): below 560px each row breaks into
   labelled cells, price + basis + child price side by side. */
.ml{container-type:inline-size}
.ml-base{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 6px}
.ml-base label{display:flex;align-items:center;gap:7px;border:1.5px solid var(--citui-line-strong);border-radius:var(--citui-radius-pill);
  padding:7px 13px;font-size:.9rem;font-weight:600;cursor:pointer;background:var(--citui-panel)}
.ml-base label:has(input:checked){border-color:var(--citui-cyan-500);background:color-mix(in srgb,var(--citui-cyan-400) 12%,var(--citui-panel))}
.ml-base input{accent-color:var(--citui-cyan-500);margin:0}
.ml-tbl{width:100%;border-collapse:collapse;font-size:.9rem}
.ml-tbl th{text-align:left;font-size:.72rem;text-transform:uppercase;letter-spacing:.05em;color:var(--citui-muted);
  padding:6px;border-bottom:1px solid var(--citui-line);font-weight:700}
.ml-tbl td{padding:9px 6px;border-bottom:1px solid var(--citui-line);vertical-align:middle}
.ml-tbl tr.is-off td:not(:first-child):not(:last-child){opacity:.45}
.ml-tbl .mcfg-suffix .citui-input{max-width:100px;text-align:right}
.ml-tbl select.citui-input{padding-top:8px;padding-bottom:8px}
.ml-name{display:flex;align-items:center;gap:8px;font-weight:700}
.ml-name input{width:18px;height:18px;accent-color:var(--citui-cyan-500);margin:0}
.ml-tag{display:inline-block;font-size:.74rem;font-weight:700;padding:2px 9px;border-radius:var(--citui-radius-pill);
  background:color-mix(in srgb,var(--citui-ok) 14%,var(--citui-panel));color:var(--citui-ok-ink)}
.ml-desc>summary{font-size:.82rem;font-weight:600;color:var(--citui-link-ink);cursor:pointer;
  text-decoration:underline;text-underline-offset:3px;list-style:none}
.ml-desc>summary::-webkit-details-marker{display:none}
.ml-desc textarea{margin-top:8px;width:100%;min-height:58px}
.ml-ferr{color:var(--citui-bad-ink);font-size:.8rem;font-weight:600;margin:5px 0 0}
.citui-input.is-bad{border-color:var(--citui-bad)}
.ml-units{display:flex;flex-wrap:wrap;gap:6px}
.ml-units label{display:flex;align-items:center;gap:6px;font-size:.86rem;border:1px solid var(--citui-line);
  border-radius:var(--citui-radius-pill);padding:5px 11px;cursor:pointer}
.ml-units label:has(input:not(:checked)){color:var(--citui-muted);text-decoration:line-through}
.ml-units input{accent-color:var(--citui-cyan-500);margin:0}
.ml-age{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:.9rem}
.ml-age .citui-input{width:64px;text-align:center}
.ml textarea.citui-input{width:100%;min-height:62px;resize:vertical}
@container (max-width:560px){
  .ml-tbl thead{display:none}
  .ml-tbl,.ml-tbl tbody,.ml-tbl tr,.ml-tbl td{display:block;width:100%;box-sizing:border-box}
  .ml-tbl tr{border-top:1px solid var(--citui-line);padding:6px 0}
  .ml-tbl td{border:0;padding:5px 2px}
  .ml-tbl td[data-l]::before{content:attr(data-l);display:block;font-size:.7rem;text-transform:uppercase;
    letter-spacing:.05em;color:var(--citui-muted);font-weight:700;margin-bottom:3px}
  .ml-tbl td.ml-c{display:inline-block;width:auto;vertical-align:top;margin-right:10px}
}
</style>`;

// ADR-0450: a module fee is our money — minor units of the tenant's currency (ADR-0443).
const moneyIn = (currency: string | undefined, lang: string) => (n: number) => formatMinor(n, currency || getCurrency(HU_PRICING_REGION), lang);

/** ADR-0045 §J: contextual guide link for a module settings screen. Textual on purpose
 *  (the IT-novice owner reads words, not icons); the data-kb-anchor is the coverage
 *  hook — a screen carrying it MUST have a KB entry (kb-check --coverage). */
function helpLink(anchor: string, lang = "hu"): string {
  return (
    `<p class="mcfg-help"><a data-kb-anchor="${anchor}" ` +
    `href="/admin?tab=sugo&topic=${encodeURIComponent(anchor)}">${ic("help", 16)}` +
    `<span>${T(lang, "Útmutató ehhez a képernyőhöz")}</span></a></p>`
  );
}

/** The same KB anchor, worn as a plain link inside the module header block. */
function helpLinkInHead(anchor: string, lang = "hu"): string {
  return (
    `<a data-kb-anchor="${anchor}" href="/admin?tab=sugo&topic=${encodeURIComponent(anchor)}">` +
    `${T(lang, "Útmutató ehhez a képernyőhöz")}</a>`
  );
}

/**
 * MODULE HEADER — one block instead of five scattered lines.
 *
 * Owner, 2026-09-08: "az egységek és a naptár teljesen gagyi kinézetű felül". The screen
 * opened with a title, the property name, a back link, a help pill, a price line and a
 * "Melyik egység?" label, each on its own row — six starts before the first real control.
 * The approved contract (assets/design-refs/tenant-admin/booking-screen/) puts the four
 * that matter into one navy block: what this module is, what it costs, back, and help.
 */
/** A module fee in the period the account is billed in — the twin of the Modulok
 *  tab's `priceForm` (adminViews.ts). On an annual plan a bare "/hó" understates
 *  what the owner pays by 10× (Elek FK-002 Z1).
 *
 *  ⭐ APPROVED CONTRACT 2026-09-14 (modules-quiet-list §6–7): this screen is reached
 *  from a module the tenant ALREADY OWNS, so it carries no „+" — and on an annual
 *  account the YEARLY figure leads. ⛔ The twin must move with its pair: leaving the
 *  old „+490 Ft/hó = 4 900 Ft/év" here would put two different price languages one
 *  click apart (the modules-annual-pricing contract binds this file too). */
function priceInPeriod(monthly: number, annualMult: number, lang: string, currency?: string): string {
  const huf = moneyIn(currency, lang);
  const price = esc(huf(monthly));
  if (annualMult <= 0) return `<b class="adm-price__lead">${T(lang, "{price}/hó", { price })}</b>`;
  return (
    `<b class="adm-price__lead">${T(lang, "{yearly}/év", { yearly: esc(huf(monthly * annualMult)) })}</b>` +
    ` <em class="adm-price__alt">${T(lang, "{price}/hó", { price })}</em>`
  );
}

function moduleHeader(
  title: string,
  priceMonthly: number | null,
  anchor: string,
  lang = "hu",
  annualMult = 0,
  currency?: string,
): string {
  return (
    `<div class="mhead">` +
    `<div class="mhead__top"><span class="mhead__ico">${ic("modules", 20)}</span>` +
    `<h2>${esc(title)}</h2>` +
    (priceMonthly && priceMonthly > 0
      ? `<span class="mhead__price">${priceInPeriod(priceMonthly, annualMult, lang, currency)}</span>`
      : "") +
    `</div>` +
    `<div class="mhead__links"><a href="/admin?tab=modulok">‹ ${T(lang, "Vissza a modulokhoz")}</a>` +
    helpLinkInHead(anchor, lang) +
    `</div></div>`
  );
}

/**
 * Portal calendar sync by iCal link. Dark from 2026-08-21 (ADR-0044: out of scope for
 * the pilot), switched on by ADR-0361 (tulaj, 2026-10-11): the leads live on portals,
 * and a site that means a second calendar to keep is a chore, not an offer. Calendar
 * only — prices and content stay on the portal, and the card says so (§B.17).
 * Engine: src/booking/sync.ts + ical.ts, hourly import via booking-maintenance.
 */
export const PORTAL_SYNC_UI = true;

/** One declarative field → an input the owner understands.
 *  `moduleId` + `currency` (NEMZETKÖZI, HR dev-próba 2026-11-25): a value still equal to the
 *  catalog default is shown in the site's language, and a money unit in the site's currency. */
function renderField(f: ModuleField, value: unknown, lang = "hu", moduleId = "", currency?: string): string {
  const id = `cfg_${f.key}`;
  const v = isCatalogDefaultText(moduleId, f.key, value) ? T(lang, value) : (value ?? "");
  const label = `<label class="citui-label" for="${id}">${esc(T(lang, f.label))}</label>`;
  // ⛔ ÁLLAPOT-FÜGGŐ EMLÉKEZTETŐ (tulaj kérése, 2026-09-14). A `help` az időtlen
  // szabály; ez azt mondja meg, mit lát a vendég MOST, amíg a mező üres. Üresnek
  // számít a hiányzó érték, az üres string és a 0 — a szám-mezők alapértéke 0, tehát
  // a „kitöltetlen" ott nullaként érkezik, nem undefined-ként.
  // ⛔ A 0 NEM üresség (KB-őr FLAG, 2026-09-14): szám-mezőnél a 0 lehet a tulaj
  // kimondott nyilatkozata („nálam nincs idegenforgalmi adó"). Ha üresnek vennénk, az
  // emlékeztető ÖRÖKRE ott ragadna nála — és hazudna is. Üres = üres string / hiány.
  const isEmpty = v === "" || v === null || v === undefined;
  const emptyNote =
    f.emptyNote && isEmpty
      ? `<p class="mcfg-empty" data-cfg-empty="${esc(f.key)}">${ic("alert", 15)}` +
        `<span>${esc(T(lang, f.emptyNote))}</span></p>`
      : "";
  const help =
    (f.help ? `<p class="citui-hint" style="margin:6px 0 0">${esc(T(lang, f.help))}</p>` : "") +
    emptyNote;
  const ph = f.placeholder ? ` placeholder="${esc(T(lang, f.placeholder))}"` : "";

  if (f.type === "toggle") {
    return (
      `<div class="mcfg-row"><span class="mcfg-row__txt"><strong>${esc(T(lang, f.label))}</strong>` +
      (f.help ? `<span>${esc(T(lang, f.help))}</span>` : "") +
      emptyNote +
      `</span>` +
      `<span class="adm-switch"><input type="checkbox" id="${id}" name="${esc(f.key)}" value="1"` +
      `${v ? " checked" : ""} aria-label="${esc(T(lang, f.label))}"><span class="tr"></span><span class="th"></span></span>` +
      `</div>`
    );
  }
  if (f.type === "select") {
    const opts = (f.options ?? [])
      .map(
        (o) =>
          `<option value="${esc(o.value)}"${String(v) === o.value ? " selected" : ""}>${esc(T(lang, o.label))}</option>`,
      )
      .join("");
    return `<div class="citui-field">${label}<select class="citui-input" id="${id}" name="${esc(f.key)}">${opts}</select>${help}</div>`;
  }
  if (f.type === "textarea") {
    return `<div class="citui-field">${label}<textarea class="citui-textarea" id="${id}" name="${esc(f.key)}" style="min-height:120px"${ph}>${esc(v)}</textarea>${help}</div>`;
  }
  if (f.type === "lines") {
    const text = Array.isArray(v) ? v.join("\n") : String(v);
    return `<div class="citui-field">${label}<textarea class="citui-textarea" id="${id}" name="${esc(f.key)}" style="min-height:130px"${ph}>${esc(text)}</textarea>${help}</div>`;
  }
  if (f.type === "number") {
    const attrs =
      (f.min === undefined ? "" : ` min="${f.min}"`) + (f.max === undefined ? "" : ` max="${f.max}"`);
    // inputmode=numeric brings up the number pad on a phone without the desktop spinner quirks.
    return (
      `<div class="citui-field">${label}<span class="mcfg-suffix">` +
      `<input class="citui-input" id="${id}" name="${esc(f.key)}" type="number" inputmode="numeric"${attrs} value="${esc(v)}">` +
      (f.suffix ? `<span>${esc(fieldSuffix(f, lang, currency))}</span>` : "") +
      `</span>${help}</div>`
    );
  }
  const type = f.type === "email" ? "email" : f.type === "time" ? "time" : "text";
  // Approved plan 2026-09-06 ④: notify addresses may be a comma-separated LIST —
  // without `multiple` the browser's type=email validation rejects the comma.
  const multi = f.type === "email" ? " multiple" : "";
  return `<div class="citui-field">${label}<input class="citui-input" id="${id}" name="${esc(f.key)}" type="${type}"${multi}${ph} value="${esc(v)}">${help}</div>`;
}

/** A module's catalog description, minus the portals the lodging's country is not told about
 *  (HR dev-próba 2026-11-25: „Szállás.hu” on a Croatian owner's screens). */
export function moduleDescFor(id: string, publicDesc: string, syncPortals: readonly string[] | undefined): string {
  return id === "booking" && syncPortals && !syncPortals.includes("Szállás.hu") // i18n-exempt: portal brand name
    ? BOOKING_DESC_NO_LOCAL_PORTAL
    : publicDesc;
}

/** A number field's unit: a money unit follows the site's currency; forint keeps `suffix` as is. */
function fieldSuffix(f: ModuleField, lang: string, currency: string | undefined): string {
  const sign = currencySign(currency);
  if (f.currencySuffix && sign && sign !== "Ft") return `${sign} / ${T(lang, f.currencySuffix)}`; // i18n-exempt: currency sign compare
  return T(lang, f.suffix ?? "");
}

/** Day label for the detail card ("szept. 12.") — same shape the Foglalások tab uses. */
function dayLabel(iso: string, lang: string): string {
  const M = [
    T(lang, "jan."), T(lang, "febr."), T(lang, "márc."), T(lang, "ápr."),
    T(lang, "máj."), T(lang, "jún."), T(lang, "júl."), T(lang, "aug."),
    T(lang, "szept."), T(lang, "okt."), T(lang, "nov."), T(lang, "dec."),
  ];
  return `${M[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}.`;
}

function dayRange(from: string, to: string, lang: string): string {
  return `${dayLabel(from, lang)} – ${dayLabel(to, lang)}`;
}

/**
 * WHAT HOLDS THIS NIGHT — the card that opens when the owner taps a taken day.
 *
 * Owner's request (2026-09-08): "ha foglalt napra kattint, tudja megnézni a foglalások
 * részleteit"; the hordozó is a CENTERED pop-up ("felugró ablak de középre igazítva").
 * Approved contract: assets/design-refs/tenant-admin/booking-screen/.
 *
 * ZERO JS, like the calendar itself: the day is an anchor, the card is `:target`.
 * A modal that needs a script would be dark exactly when the script fails.
 */
function dayDetailCard(c: MonthView["cells"][number], moduleId: string, unitId: string, lang: string): string {
  const d = c.detail;
  if (!d) return "";
  const id = `nap-${c.day}`;
  const close = `<a class="daycard__close" href="#cit-naptar" aria-label="${T(lang, "Bezárás")}">×</a>`;
  const linked = c.source === "linked";
  const holder = d.otherUnitName ?? "";

  let head: string;
  let body: string;
  if (d.kind === "booking" && d.booking) {
    const b = d.booking;
    const rows =
      `<dl><dt>${T(lang, "Időszak")}</dt><dd>${esc(dayRange(b.from, b.to, lang))} · ${T(lang, "{n} éjszaka", { n: b.nights })}</dd>` +
      `<dt>${T(lang, "Létszám")}</dt><dd>${T(lang, "{n} fő", { n: b.guests })}</dd>` +
      // §B.17: a request without a frozen price shows NO price line at all.
      (b.amount ? `<dt>${T(lang, "Ár")}</dt><dd>${esc(b.amount)}</dd>` : "") +
      `<dt>${T(lang, "E-mail")}</dt><dd><a href="mailto:${esc(b.guestEmail)}">${esc(b.guestEmail)}</a></dd>` +
      (b.guestPhone
        ? `<dt>${T(lang, "Telefon")}</dt><dd><a href="tel:${esc(b.guestPhone.replace(/\s+/g, ""))}">${esc(b.guestPhone)}</a></dd>`
        : "") +
      (linked && holder ? `<dt>${T(lang, "Melyik szoba")}</dt><dd>${esc(holder)}</dd>` : "") +
      `</dl>` +
      (b.message ? `<p class="daycard__note"><b>${T(lang, "A vendég üzenete:")}</b> ${esc(b.message)}</p>` : "");
    head =
      `<strong>${esc(b.guestName)}</strong>` +
      `<span class="daycard__tag daycard__tag--ok">${T(lang, "Visszaigazolva")}</span>`;
    body =
      rows +
      (linked && holder
        ? // ⛔ ADR-0101 ①: az egység NEVÉBŐL dől el a névelő, nem „a(z)"-zel kerüljük ki.
          `<p class="daycard__note">${T(lang, "Ezért nem foglalható itt: {art} {unit} erre a napra el van adva.", { art: huArticleLower(holder), unit: esc(holder) })}</p>`
        : "") +
      `<div class="daycard__acts">` +
      `<a class="citui-btn citui-btn--primary" href="/admin?tab=foglalasok&q=${encodeURIComponent(b.id)}">${T(lang, "Foglalás megnyitása")}</a>` +
      (linked && d.otherUnitId
        ? `<a class="citui-btn citui-btn--ghost" href="/admin?tab=modulok&m=${encodeURIComponent(moduleId)}&e=${encodeURIComponent(d.otherUnitId)}&ho=${c.day.slice(0, 7)}">${T(lang, "Átváltok a naptárára")}</a>`
        : `<a class="citui-btn citui-btn--ghost" href="mailto:${esc(b.guestEmail)}">${T(lang, "Írok a vendégnek")}</a>`) +
      `</div>`;
  } else if (d.kind === "ical") {
    const provider = d.provider ?? T(lang, "portál");
    head = `<strong>${esc(dayLabel(c.day, lang))}</strong><span class="daycard__tag">${esc(provider)}</span>`;
    body =
      `<p class="daycard__note">${T(lang, "Ez a foglalás {art} {provider} naptárában él, ezért itt nem módosítható — ott tudja kezelni.", { art: huArticleLower(provider), provider: esc(provider) })}</p>`;
  } else {
    // Manual block on ANOTHER unit: nothing is booked, but this screen still cannot
    // free it — and the owner has to be told WHERE it can be freed.
    head =
      `<strong>${esc(dayLabel(c.day, lang))}</strong>` +
      (holder ? `<span class="daycard__tag">${esc(holder)}</span>` : "");
    body =
      `<p class="daycard__note">${T(lang, "Ezt a napot {art} {unit} naptárában jelölte nem kiadónak, ezért itt sem adható ki.", { art: huArticleLower(holder), unit: esc(holder) })}</p>` +
      (d.otherUnitId
        ? `<div class="daycard__acts"><a class="citui-btn citui-btn--ghost" href="/admin?tab=modulok&m=${encodeURIComponent(moduleId)}&e=${encodeURIComponent(d.otherUnitId)}&ho=${c.day.slice(0, 7)}">${T(lang, "Átváltok a naptárára")}</a></div>`
        : "");
  }

  return (
    `<div class="daycard" id="${id}" role="dialog" aria-label="${esc(dayLabel(c.day, lang))}">` +
    `<a class="daycard__bg" href="#cit-naptar" aria-label="${T(lang, "Bezárás")}"></a>` +
    `<div class="daycard__box"><div class="daycard__head">${head}${close}</div>${body}</div>` +
    `</div>`
  );
}

/** The Monday-first month grid. Checkbox+label = instant tap feedback, zero JS. */
function calendar(mv: MonthView, moduleId: string, unitId: string, lang = "hu"): string {
  const dow = ["H", "K", "Sz", "Cs", "P", "Sz", "V"]
    .map((d) => `<span>${d}</span>`)
    .join("");
  const blanks = Array.from(
    { length: mv.leadingBlanks },
    () => `<div class="cal-cell cal-cell--blank"></div>`,
  ).join("");
  const cells = mv.cells
    .map((c) => {
      const id = `d_${c.day}`;
      if (c.past) {
        return `<div class="cal-cell cal-cell--past" title="${T(lang, "Elmúlt nap")}"><label>${c.dom}</label></div>`;
      }
      if (!c.editable) {
        // Taken by a guest, a portal or another unit — NOT this screen's to release,
        // but tappable: behind it stands a person, and the owner may need the phone
        // number more urgently than the calendar itself (owner, 2026-09-08).
        const cls =
          c.source === "linked" ? "cal-cell--linked" : c.source === "ical" ? "cal-cell--portal" : "cal-cell--booked";
        const who =
          c.detail?.booking?.guestName ??
          (c.source === "ical"
            ? (c.detail?.provider ?? T(lang, "portál"))
            : (c.detail?.otherUnitName ?? T(lang, "másik szoba")));
        const title = T(lang, "{who} — koppintson a részletekért", { who: esc(who) });
        return (
          `<div class="cal-cell ${cls}">` +
          `<a href="#nap-${c.day}" title="${esc(title)}" aria-label="${esc(title)}">${c.dom}</a></div>`
        );
      }
      return (
        `<div class="cal-cell">` +
        `<input type="checkbox" id="${id}" name="day" value="${esc(c.day)}"${c.blocked ? " checked" : ""}>` +
        `<label for="${id}">${c.dom}</label></div>`
      );
    })
    .join("");
  const detailCards = mv.cells
    .filter((c) => !c.past && !c.editable && c.detail)
    .map((c) => dayDetailCard(c, moduleId, unitId, lang))
    .join("");

  const navBase =
    `/admin?tab=modulok&m=${encodeURIComponent(moduleId)}&e=${encodeURIComponent(unitId)}`;
  return (
    `<div class="cal-head">` +
    `<a href="${navBase}&ho=${mv.prevMonth}" aria-label="${T(lang, "Előző hónap")}">‹</a>` +
    `<b>${esc(mv.label)}</b>` +
    `<a href="${navBase}&ho=${mv.nextMonth}" aria-label="${T(lang, "Következő hónap")}">›</a>` +
    `</div>` +
    `<div class="cal-dow">${dow}</div>` +
    `<div class="cal-grid">${blanks}${cells}</div>` +
    detailCards
  );
}

/**
 * The legend — its own block because on a wide screen it sits BESIDE the grid, not
 * under it: a month stretched to 1100px is not more information, only bigger
 * (approved contract §3; feedback_size_inflation_is_not_design).
 */
function calendarLegend(mv: MonthView, lang = "hu"): string {
  const linkedCount = mv.cells.filter((c) => c.source === "linked").length;
  const portalNames = [
    ...new Set(mv.cells.filter((c) => c.source === "ical" && c.detail?.provider).map((c) => c.detail!.provider!)),
  ];
  return (
    `<div class="cal-legend">` +
    `<span><i></i>${T(lang, "Szabad")}</span>` +
    // Two different things used to share one legend entry — and one of them is
    // re-tappable while the other is not (KB guard, 2026-09-08).
    `<span><i class="is-manual"></i>${T(lang, "Ön jelölte: nem kiadó")}</span>` +
    `<span><i class="is-full"></i>${T(lang, "Vendég foglalása")}</span>` +
    // ADR-0114: a night another unit holds looks different, because it behaves
    // differently — it cannot be released here.
    (linkedCount > 0 ? `<span><i class="is-linked"></i>${T(lang, "Másik szoba foglalása")}</span>` : "") +
    // Elek 2026-10-11 A11: the stripes say WHICH portal sent them.
    (mv.importedCount > 0
      ? `<span><i class="is-portal"></i>${T(lang, "Portálról érkezett")}${
          portalNames.length ? `: ${esc(portalNames.join(", "))}` : ""
        }</span>`
      : "") +
    `</div>`
  );
}

export interface EditorUnit {
  readonly id: string;
  readonly name: string;
  readonly capacity: number | null;
  readonly description: string | null;
  readonly slug?: string | null;
  readonly amenities?: string[];
  /** How many photos the owner has assigned to this unit (drives the subpage note). */
  readonly photoCount?: number;
  /** URLs assigned to THIS unit — the picker's checked state. */
  readonly photoUrls?: readonly string[];
  /** ADR-0198: the picture the public room card shows — the owner's own pick if they
   *  made one, otherwise the first assigned photo. Resolved by ONE function
   *  (`unitCoverPhoto`), the same the renderer uses, so the admin and the page can
   *  never disagree about which picture is out there. */
  readonly coverUrl?: string | null;
  /** "Csak a felsorolt időszakokban adom ki" (ADR-0049). */
  readonly seasonalOnly?: boolean;
  /** ADR-0208 ⑥.2: "nem adok meg árat" — the owner's stated decision (0075). */
  readonly priceOnRequest?: boolean;
  /** ADR-0114 — this unit IS the whole place; it and the rooms exclude each other.
   *  The unit tabs say so, because it changes what a blocked day MEANS. */
  readonly isWholeProperty?: boolean;
  /** ADR-0257 — the place is let ONLY as one (set on the whole unit): the other units are
   *  rooms shown for presentation — not bookable, no price asked. */
  readonly wholeOnly?: boolean;
  /** `bookableUnits` — can a guest book it? Only these get a calendar tab (undefined = yes). */
  readonly bookable?: boolean;
  /** ADR-0256: the unit stands for the whole place (vs. a room the owner named). Elek A-2:
   *  only such a unit is asked „mi a viszonyuk" when the second one is added. */
  readonly representsWhole?: boolean;
  /** Elek A-1: what deleting it takes along — the confirmation states it in numbers. */
  readonly deletion?: UnitDeletionImpact;
}

/**
 * Elek A-1 (approved plan design-refs/tenant-admin/m1-elek-javitasok ①, owner's choice B,
 * 2026-10-02): the delete button no longer deletes on one tap. It opens a confirmation in
 * place that names the room and says in numbers what goes with it (site_unit cascades to
 * the calendar, prices, calendar sync and every request). An open request or a confirmed
 * future stay turns the panel into a stop: the guest must get an answer first. The server
 * refuses the same cases (deleteUnit), so a stale page cannot route around it.
 */
function unitDeleteControl(u: EditorUnit, label: string, summaryClass: string, lang: string): string {
  const d = u.deletion;
  const name = esc(u.name);
  const no = `<button class="citui-btn citui-btn--ghost" type="button" onclick="this.closest('details').open=false">${T(lang, "Mégsem")}</button>`;
  const head = `<details class="u-delx" data-u-del="${esc(u.id)}"><summary class="${summaryClass}">${label}</summary>`;
  if (d && (d.openRequests.length || d.futureAccepted)) {
    const lines = d.openRequests
      .map((r) => {
        const what = `<b>${esc(bookingRef(r.id))} · ${esc(dayRange(r.dateFrom, r.dateTo, lang))} · ${esc(r.guestName)}</b>`;
        return r.status === "offered"
          ? T(lang, "Egy árajánlata vár a vendég válaszára erre a szobára: {what}. Amíg a vendég nem dönt, vagy az ajánlat le nem jár, a szoba nem törölhető.", { what })
          : T(lang, "Egy foglalási kérés vár a döntésére erre a szobára: {what}. Előbb igazolja vissza vagy utasítsa el, hogy a vendég választ kapjon, utána törölheti a szobát.", { what });
      })
      .map((t) => `<p class="u-cf__c">${t}</p>`)
      .join("");
    const accepted = d.futureAccepted
      ? `<p class="u-cf__c">${T(lang, "Ehhez a szobához még van {n} elfogadott, le nem zárult foglalás. Amíg ez fennáll, a szoba nem törölhető.", { n: d.futureAccepted })}</p>`
      : "";
    return (
      head +
      `<div class="u-cf u-cf--block" role="group"><p class="u-cf__q">${T(lang, "{Art} „{name}” még nem törölhető", { Art: huArticle(u.name), name })}</p>` +
      lines +
      accepted +
      `<div class="u-cf__row">${no}<a class="citui-btn citui-btn--primary" href="/admin?tab=foglalasok">${T(lang, "Foglalások")}</a></div></div></details>`
    );
  }
  const items: string[] = [];
  if (d?.blockedDays) items.push(T(lang, "a naptárából {n} lezárt nap", { n: d.blockedDays }));
  if (d?.hasBasePrice && d.seasonPrices) items.push(T(lang, "az alapár és {n} időszaki ár", { n: d.seasonPrices }));
  else if (d?.hasBasePrice) items.push(T(lang, "az alapár"));
  else if (d?.seasonPrices) items.push(T(lang, "{n} időszaki ár", { n: d.seasonPrices }));
  if (d?.calendarImports.length)
    items.push(T(lang, "a naptár-szinkron ({names})", { names: esc(d.calendarImports.join(", ")) }));
  if (d?.closedRequests) items.push(T(lang, "{n} korábbi (lezárt) foglalás a listából", { n: d.closedRequests }));
  const list = items.length
    ? `<p class="u-cf__c">${T(lang, "A szobával együtt végleg törlődik:")}</p><ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul>`
    : `<p class="u-cf__c">${T(lang, "A szobához nem tartozik lezárt nap, ár vagy foglalás.")}</p>`;
  return (
    head +
    `<div class="u-cf" role="group"><p class="u-cf__q">${T(lang, "Törli {art} „{name}” szobát?", { art: huArticleLower(u.name), name })}</p>` +
    list +
    `<p class="u-cf__c">${T(lang, "A képei a galériában maradnak. A honlapról a szoba azonnal eltűnik. Ezt nem lehet visszacsinálni.")}</p>` +
    `<div class="u-cf__row">${no}<button class="citui-btn u-cf__yes" type="submit" formaction="/admin/units/delete" formnovalidate>${T(lang, "Igen, törlöm")}</button></div></div></details>`
  );
}

/**
 * Per-unit content: description + its own amenities. This is what turns a unit from
 * a line in a list into something worth its own page — and the note underneath says
 * plainly whether the page will exist, because an owner should not have to guess why
 * their apartment has no address.
 */

/**
 * AMENITY PICKER (owner-approved plan F, 2026-08-26 — the frozen contract is
 * assets/design-refs/tenant-admin/amenity-picker-f*.html): E's head (selected
 * items as removable chips + a search box) over D's body (icon tiles per
 * category, two columns even at 390px).
 *
 * Selection is plain <label><input type=checkbox> — it works with ZERO
 * JavaScript, same rule as the calendar and the photo picker. JS adds the
 * conveniences on top: live search, the chip row, the counter. The checkbox
 * VALUE is the catalogue's Hungarian label, because the label is what the
 * storage holds (see amenityCatalog.ts) — the id never leaves the code.
 *
 * `inherited` (per-unit mode): the site-wide picks are offered at the room TOO,
 * toggleable, with an "a ház egészénél is" tag for orientation (owner decision
 * 2026-09-25, ADR-0232 — replaces the greyed, untogglable tiles: a room may list
 * what the house also has, the guest reads the room page on its own).
 */
interface AmenityPickerOpts {
  /** "property" offers property+both, "unit" offers unit+both. */
  readonly scope: "property" | "unit";
  /** Currently stored catalogue labels (checked state). */
  readonly selected: readonly string[];
  /** Stored free-text lines (the Egyéb box). */
  readonly other: readonly string[];
  /** Site-wide picks — offered (toggleable) and tagged in unit mode. */
  readonly inherited?: readonly string[];
  /** Unique DOM id prefix — several pickers may share a page (one per room). */
  readonly idPrefix: string;
  /** Field names to POST: checked labels under `checkName`, textarea under `otherName`. */
  readonly checkName: string;
  readonly otherName: string;
  readonly lang: string;
}

function amenityPicker(o: AmenityPickerOpts): string {
  const lang = o.lang;
  const sel = new Set(o.selected.map((s) => s.trim()));
  const inh = new Set((o.inherited ?? []).map((s) => s.trim()));
  const fits = (a: AmenityItem_): boolean =>
    o.scope === "property" ? a.scope !== "unit" : a.scope !== "property";
  let tiles = "";
  let selectable = 0;
  for (const cat of AMENITY_CATEGORIES) {
    const items = AMENITY_CATALOG.filter((a) => a.category === cat.key && (fits(a) || inh.has(a.label)));
    if (!items.length) continue;
    selectable += items.length;
    // ADR-0397: every category is one tonal block with an anchor (the screen's table of contents).
    tiles +=
      `<div class="adm-blk" id="${esc(o.idPrefix)}-cat-${esc(cat.key)}">` +
      `<h3 class="ampick__cat">${T(lang, cat.label)}</h3><div class="ampick__grid">` +
      items
        .map(
          (a) =>
            `<label class="ampick__tile${inh.has(a.label) ? " ampick__tile--house" : ""}" data-t="${esc(T(lang, a.label).toLowerCase())}">` +
            `<input type="checkbox" name="${esc(o.checkName)}" value="${esc(a.label)}"${sel.has(a.label) ? " checked" : ""}>` +
            `<span class="ampick__ico">${amenitySvg(a)}</span><span>${T(lang, a.label)}` +
            (inh.has(a.label) ? `<span class="ampick__inhtag">${T(lang, "a ház egészénél is")}</span>` : "") +
            `</span></label>`,
        )
        .join("") +
      `</div></div>`;
  }
  const p = esc(o.idPrefix);
  return (
    `<div class="ampick" id="${p}">` +
    `<div class="ampick__chips" data-empty="${T(lang, "Még nincs kiválasztott tétel — koppintson a csempékre, vagy keressen rá.")}"></div>` +
    `<div class="ampick__search">${ic("zoom")}` +
    `<input type="search" placeholder="${T(lang, "Keresés — pl. medence, wifi, stég…")}" autocomplete="off"></div>` +
    `<div class="ampick__count" data-total="${selectable}"></div>` +
    `<div class="ampick__list">${tiles}` +
    `<p class="ampick__empty" hidden>${T(lang, "Nincs ilyen tétel a listában — írja be lentebb az „Egyéb” mezőbe.")}</p></div>` +
    `<div class="ampick__foot"><label class="citui-label" for="${p}_o">${T(lang, "Egyéb, ami nincs a listában")}</label>` +
    `<textarea class="citui-textarea" id="${p}_o" name="${esc(o.otherName)}" style="min-height:64px" ` +
    `placeholder="${T(lang, "Soronként egy — pl. „saját mólóhasználat”")}">${esc(o.other.join("\n"))}</textarea>` +
    `<p class="citui-hint" style="margin:6px 0 0">${T(lang, "A listás tételeket a vendég a honlap nyelvén látja; a szabad szöveg úgy jelenik meg, ahogy beírja.")}</p></div>` +
    `</div>`
  );
}

/** One shared runtime for every picker on the page (chips + search + counter).
 *  Progressive enhancement only — selection itself is native checkboxes. */
function amenityPickerScript(lang: string): string {
  const one = T(lang, "{n} kiválasztva");
  const more = T(lang, "{n} további választható");
  return (
    `<script>(function(){document.querySelectorAll(".ampick").forEach(function(pk){` +
    `var chips=pk.querySelector(".ampick__chips"),count=pk.querySelector(".ampick__count"),` +
    `q=pk.querySelector(".ampick__search input"),empty=pk.querySelector(".ampick__empty"),` +
    `list=pk.querySelector(".ampick__list");` +
    `function boxes(){return [].slice.call(list.querySelectorAll("input[type=checkbox]"))}` +
    `function render(){var on=boxes().filter(function(b){return b.checked});` +
    `var total=Number(count.dataset.total||0);` +
    `count.textContent=${jsonForScript(one)}.replace("{n}",on.length)+(total-on.length>0?" · "+${jsonForScript(more)}.replace("{n}",total-on.length):"");` +
    `chips.innerHTML="";if(!on.length){chips.classList.add("ampick__chips--empty");chips.textContent=chips.dataset.empty;return}` +
    `chips.classList.remove("ampick__chips--empty");` +
    `on.forEach(function(b){var t=b.closest(".ampick__tile"),c=document.createElement("button");` +
    `c.type="button";c.className="ampick__chip";` +
    `c.innerHTML=t.querySelector(".ampick__ico").innerHTML+"<span>"+t.textContent.trim()+"</span><span class=\\"ampick__chip-x\\">×</span>";` +
    `c.onclick=function(){b.checked=false;render()};chips.appendChild(c)})}` +
    `list.addEventListener("change",render);` +
    `if(q)q.addEventListener("input",function(){var v=q.value.trim().toLowerCase(),hit=0;` +
    `[].slice.call(list.querySelectorAll(".ampick__tile")).forEach(function(t){` +
    `var m=!v||(t.dataset.t||"").indexOf(v)>-1;t.hidden=!m;if(m)hit++});` +
    `[].slice.call(list.querySelectorAll(".ampick__grid")).forEach(function(g){` +
    `var any=[].slice.call(g.children).some(function(t){return !t.hidden});` +
    `g.hidden=!any;if(g.previousElementSibling)g.previousElementSibling.hidden=!any});` +
    `if(empty)empty.hidden=hit>0});` +
    `render()})})();</script>`
  );
}

/**
 * The room card's amenity block when the Felszereltség module is NOT bought
 * (approved plan F-locked): a conversion surface, not an error — the offer on
 * top, real but faded tiles underneath so the owner sees what the module gives.
 */
function amenityLockedPanel(lang: string): string {
  const preview = AMENITY_CATEGORIES.slice(0, 2)
    .map((cat) => {
      const items = AMENITY_CATALOG.filter((a) => a.category === cat.key && a.scope !== "property").slice(0, 4);
      if (!items.length) return "";
      return (
        `<h3 class="ampick__cat">${T(lang, cat.label)}</h3><div class="ampick__grid">` +
        items
          .map(
            (a) =>
              `<div class="ampick__tile"><span class="ampick__ico">${amenitySvg(a)}</span><span>${T(lang, a.label)}</span></div>`,
          )
          .join("") +
        `</div>`
      );
    })
    .join("");
  return (
    `<div class="amlock">` +
    `<h3>${T(lang, "Mutassa meg, mi van ebben a szobában")}</h3>` +
    `<p>${T(lang, "A vendég a szoba adatlapján külön is látja, mit kap: saját fürdőszoba, erkély, klíma, konyhasarok. Ma csak a szoba nevét és leírását olvassa — a felszereltséget nem.")}</p>` +
    `<a class="citui-btn citui-btn--primary" href="/admin?tab=modulok">${T(lang, "Felszereltség modul bekapcsolása")}</a>` +
    `<div class="amlock__prev">${preview}` +
    `<p class="amlock__cap">${T(lang, "…és további {n} tétel, ikonnal és keresővel — {c} kategóriában.", { n: AMENITY_CATALOG.length - 8, c: AMENITY_CATEGORIES.length })}</p></div>` +
    `</div>`
  );
}

/**
 * ADR-0198 — THE ROOM EDITOR (jóváhagyott D kontraktus, tulaj 2026-09-22).
 * Kontraktus: assets/design-refs/tenant-admin/room-editor/README.md
 *
 * Mit vált le és miért (mind MÉRT tény, nem ízlés):
 *   · a 4 szoba egyetlen, 9 103 px hosszú görgetés volt mobilon → kártyarács;
 *   · egy szoba KÉT űrlapon élt (név+férőhely a „Mit ad ki?"-on, a többi külön) →
 *     egy felugró, három füllel;
 *   · a 70 tételes felszereltség-választó mind a négy szobánál kinyitva ült;
 *   · borítókép-fogalom NEM volt: a honlap a szobához rendelt ELSŐ képet mutatta a
 *     KÖZÖS galéria sorrendjében, ezért két szoba ugyanazt a fotót kapta, és a
 *     tulajnak nem volt eszköze orvosolni.
 *
 * A felugró `:target`-tel nyílik, a fülek rádió-gombok, a vezérlők ugyanannak az
 * egy űrlapnak a submit-gombjai — tehát a felület JavaScript NÉLKÜL is teljes
 * (ugyanaz a szabály, mint a naptárnál). A JS csak rátesz: ESC-zárás, élő számlálók
 * és élő vendég-előnézet, és a helyben feltöltés.
 */

/** A kártya és az Alapok fül ugyanazt a mondatot mondja: mi hiányzik a saját oldalhoz. */
function roomGate(u: EditorUnit): { ok: boolean; missing: ("photo" | "text")[] } {
  const hasText = Boolean(u.description?.trim()) || (u.amenities?.length ?? 0) > 0;
  const hasPhoto = (u.photoCount ?? 0) > 0;
  const missing: ("photo" | "text")[] = [];
  if (!hasPhoto) missing.push("photo");
  if (!hasText) missing.push("text");
  return { ok: hasPhoto && hasText, missing };
}

function roomMeta(u: EditorUnit, units: readonly EditorUnit[], lang: string): string {
  const bits = [
    u.capacity ? T(lang, "{n} fő", { n: u.capacity }) : T(lang, "férőhely nincs megadva"),
    // ADR-0232: with one unit the concept is invisible — a renamed default ("Apartman 1")
    // must not carry "az egész ház" on a screen where there is nothing else.
    u.isWholeProperty && units.length > 1 ? T(lang, "az egész ház") : "",
    // ADR-0257: let only as one — the card says which is the offer and which only shows.
    u.wholeOnly && units.length > 1 ? T(lang, "csak egyben kiadó") : "",
    !u.isWholeProperty && units.some((o) => o.wholeOnly) ? T(lang, "csak bemutatásra") : "",
  ].filter(Boolean);
  return bits.join(" · ");
}

/**
 * ADR-0392 (approved plan tenant-admin/whole-house-simple, owner 2026-10-15: the three-state
 * card with its „melyik szoba" picker was „túl van bonyolítva"). The whole house is its own
 * card above the rooms grid — never one of the rooms. The owner's only choice is „Csak egyben
 * adom ki". ADR-0393: otherwise the guest ticks one or more rooms in one request, and the house
 * has no price of its own; the price field shows only when the place is let only as one.
 * Two plain forms: works with zero JS (the box also saves itself on change when JS runs).
 */
function houseCard(units: readonly EditorUnit[], nu: NewUnitView | undefined, lang: string): string {
  const house = units.find((u) => u.representsWhole && u.isWholeProperty);
  const rooms = units.filter((u) => u !== house);
  if (!house || !rooms.length) return "";
  const only = !!house.wholeOnly;
  const caps = rooms.map((u) => u.capacity ?? 0);
  const capSum = caps.reduce((a, b) => a + b, 0);
  const capText = capSum
    ? caps.every((c) => c > 0)
      ? T(lang, "{n} fő", { n: capSum })
      : T(lang, "legalább {n} fő", { n: capSum })
    : "";
  const h = nu?.house ?? null;
  const cur = esc(currencySign(nu?.currency ?? LEGACY_CURRENCY));
  const saved = h?.saved
    ? `<p class="rs-house__saved" role="status">${ic("check", 14)}<span>` +
      ({
        ar: T(lang, "Mentve: az egész ház ára."),
        nincsar: T(lang, "Az ár törölve — a vendég árajánlatot kér."),
        csak: T(lang, "Mentve: csak az egész ház foglalható."),
        mindketto: T(lang, "Mentve: a vendég szobánként foglal — egy kérésben akár az összes szobát."),
      } as Record<HouseSaved, string>)[h.saved] +
      `</span></p>`
    : "";
  const priceNow = h?.base
    ? `<b>${esc(formatNumber(h.base))} ${cur}</b>`
    : `<b>${T(lang, "nincs megadva — a vendég árajánlatot kér")}</b>`;
  // ADR-0393: beside its rooms the house has no price of its own any more (the guest ticks
  // every room); the price field belongs to the „Csak egyben adom ki" mode only.
  const price = nu?.pricingActive && only
    ? `<form method="POST" action="/admin/units/whole" class="rs-house__price" novalidate>` +
      `<input type="hidden" name="what" value="price">` +
      `<span>${T(lang, "Alapára:")} ${priceNow}</span>` +
      `<span class="mcfg-suffix"><input class="citui-input" name="price" inputmode="numeric" ` +
      `value="${h?.base ? esc(formatNumber(h.base)) : ""}" placeholder="${T(lang, "pl. 60 000")}" ` +
      `aria-label="${T(lang, "Az egész ház alapára")}"><span>${cur}</span></span>` +
      `<button class="citui-btn citui-btn--ghost citui-btn--sm" type="submit">${T(lang, "Ár mentése")}</button>` +
      (h?.otherPrices
        ? `<a class="rs-house__more" href="/admin?tab=modulok&m=pricing#ar-${esc(house.id)}">` +
          `${T(lang, "Időszakos árai is vannak — Árak, szezonok")}</a>`
        : "") +
      `</form>`
    : "";
  return (
    `<section class="rs-wcard rs-house is-on" id="egesz-haz" data-cit-whole-card data-cit-whole-mode="${only ? "only" : "also"}">` +
    `<div class="rs-wcard__t"><b>${ic("modules", 15)}${T(lang, "Az egész ház")}</b>` +
    `<p>` +
    (only
      ? T(lang, "A vendég csak az egész házat foglalhatja. A szobák a honlapon képpel és felszereltséggel látszanak, de külön nem foglalhatók, és nem kell áruk.")
      : T(lang, "A vendég egy vagy több szobát foglalhat egy kérésben — akár mind a {n} szobát. Az egész háznak nincs külön ára: aki az egészet kéri, minden szobát kijelöl, és a szobák árát fizeti.", { n: rooms.length })) +
    `</p>` +
    `<p>${T(lang, "{n} szoba", { n: rooms.length })}${capText ? ` · ${capText}` : ""} · ` +
    `<a href="#szoba-${esc(house.id)}" data-rs-card="${esc(house.id)}">${T(lang, "Képek, leírás")}</a></p>` +
    saved +
    price +
    `</div>` +
    `<form method="POST" action="/admin/units/whole" class="rs-wcard__c" data-cit-house-only>` +
    `<input type="hidden" name="what" value="only">` +
    `<label class="rs-wq__o"><input type="checkbox" name="only" value="1"${only ? " checked" : ""}>` +
    `<span><b>${T(lang, "Csak egyben adom ki")}</b>` +
    `<small>${T(lang, "Pipálja be, ha a szobákat külön soha nem adja ki — akkor csak az egész ház foglalható.")}</small></span></label>` +
    `<button class="citui-btn citui-btn--ghost citui-btn--sm" type="submit" data-cit-house-save>${T(lang, "Mentés")}</button>` +
    `</form>` +
    `<script>(function(){var f=document.querySelector("[data-cit-house-only]");if(!f)return;` +
    `var b=f.querySelector("[data-cit-house-save]");if(b)b.style.display="none";` +
    `f.only.addEventListener("change",function(){f.submit()})})()</script>` +
    `</section>`
  );
}

/**
 * ADR-0392: the question asked when the SECOND unit is added — only when the lone unit so far
 * stands for the place AND carries a name the owner gave it: then only he knows whether it is
 * the whole house or his first room. The default-named unit is the house; nothing is asked.
 * Required radios inside the add form, so it works without JS; the server refuses a form
 * without the answer before writing anything.
 */
function wholeQuestion(
  units: readonly { id: string; name: string; representsWhole?: boolean }[],
  lang: string,
): string {
  if (units.length !== 1) return "";
  const first = units[0]!;
  if (!first.representsWhole || first.name === DEFAULT_UNIT_NAME) return "";
  const name = `<b>${esc(first.name)}</b>`;
  const opt = (value: string, title: string, why: string): string =>
    `<label class="rs-wq__o"><input type="radio" name="first" value="${value}" required>` +
    `<span><b>${title}</b><small>${why}</small></span></label>`;
  return (
    `<fieldset class="rs-wq" data-cit-whole-q><legend>${T(lang, "Mi az eddigi „{name}”?", { name: esc(first.name) })}</legend>` +
    opt(
      "egesz",
      T(lang, "Az egész ház"),
      T(lang, "{name} marad az egész ház, a most felvett pedig az első szobája. A vendég egy szobát vagy az egész házat foglalhatja.", { name }),
    ) +
    opt(
      "szoba",
      T(lang, "Az első szobám"),
      T(lang, "{name} szoba lesz — a naptára, képei és ára megmarad. Az egész házat külön felvesszük, ár nélkül: az árát utána a ház kártyáján adja meg.", { name }),
    ) +
    `</fieldset>`
  );
}

/** The badge the GUEST sees on the public room card — the admin shows the same words.
 *  ⛔ Soha nem „1 kép": az galériát ígérne (rooms-card kontraktus §1). */
function roomCountBadge(n: number, lang: string): string {
  return n > 1 ? T(lang, "{n} kép", { n }) : n === 1 ? T(lang, "Részletek") : T(lang, "nincs kép");
}

/** Ugyanaz a kép két egység borítója? Ez a MAI, valódi hiba egyetlen látható jelzése. */
function coverClash(u: EditorUnit, units: readonly EditorUnit[], lang: string): string {
  if (!u.coverUrl) return "";
  const others = units.filter((o) => o.id !== u.id && o.coverUrl === u.coverUrl).map((o) => o.name);
  if (!others.length) return "";
  return (
    `<span class="rs-b rs-b--clash">${ic("alert", 12)}` +
    `${T(lang, "ugyanaz a borító, mint: {names}", { names: esc(others.join(", ")) })}</span>`
  );
}

/** ONE room card in the grid: exactly what the guest gets on the public page. */
function roomCard(u: EditorUnit, units: readonly EditorUnit[], lang: string): string {
  const g = roomGate(u);
  const n = u.photoCount ?? 0;
  const cover = u.coverUrl
    ? `<img src="${esc(u.coverUrl)}" alt="" loading="lazy">`
    : `<span class="rs-cover__none">${T(lang, "nincs borítókép")}</span>`;
  return (
    `<a class="rs-gcard" href="#szoba-${esc(u.id)}" data-rs-card="${esc(u.id)}">` +
    `<span class="rs-gim">${cover}` +
    `<span class="rs-gcount">${ic("photos", 11)}${esc(roomCountBadge(n, lang))}</span></span>` +
    `<span class="rs-gbd"><b>${esc(u.name)}</b><span>${esc(roomMeta(u, units, lang))}</span>` +
    `<span class="rs-b rs-b--${g.ok ? "ok" : "warn"}">${ic(g.ok ? "check" : "alert", 12)}` +
    `${g.ok ? T(lang, "Van saját oldala") : T(lang, "Hiányos")}</span>` +
    coverClash(u, units, lang) +
    `</span></a>`
  );
}

/** Mi hiányzik a saját oldalhoz — a hiányzó részek NEVÉVEL, nem „nem elég adat"-tal. */
function roomMissingText(u: EditorUnit, lang: string): string {
  const parts = roomGate(u).missing.map((m) =>
    m === "photo" ? T(lang, "fotó") : T(lang, "leírás vagy felszereltség"),
  );
  return T(lang, "Nincs saját oldala — hiányzik: {mi}", { mi: parts.join(T(lang, " és ")) });
}

/** Az állapot-sáv az Alapok fülön: vagy a kész oldal címe, vagy ami hiányzik hozzá. */
function roomStatus(u: EditorUnit, lang: string): string {
  const g = roomGate(u);
  if (g.ok) {
    return (
      `<div class="rs-msg rs-msg--ok" data-rs-status>${ic("check", 14)}<div>` +
      `${T(lang, "Saját oldala: {url} — a keresők külön is megtalálják.", { url: `<b>/apartman/${esc(u.slug ?? "")}</b>` })}</div></div>`
    );
  }
  return (
    `<div class="rs-msg rs-msg--warn" data-rs-status>${ic("alert", 14)}<div>` +
    `${esc(roomMissingText(u, lang))} ${T(lang, "Üres oldallal többet ártanánk, mint használnánk.")}</div></div>`
  );
}

/** ÉLŐ vendég-előnézet (asztali külön tervezői döntés): pontosan az, amit a vendég a
 *  szoba-rácsban lát — borító, név, férőhely, jelvény, és SEMMI MÁS
 *  (assets/design-refs/tenant-site/rooms-card/README.md §1). */
function roomGuestPreview(u: EditorUnit, lang: string): string {
  const n = u.photoCount ?? 0;
  const cover = u.coverUrl
    ? `<img src="${esc(u.coverUrl)}" alt="" loading="lazy">`
    : `<span class="rs-cover__none">${T(lang, "nincs borítókép")}</span>`;
  return (
    `<div class="rs-sec"><h4>${ic("preview", 15)}${T(lang, "Ezt látja a vendég a honlapon")}</h4>` +
    `<div class="rs-gcard rs-gcard--preview" aria-hidden="true">` +
    `<span class="rs-gim">${cover}` +
    (n ? `<span class="rs-gcount">${ic("photos", 11)}${esc(roomCountBadge(n, lang))}</span>` : "") +
    `</span><span class="rs-gbd"><b data-rs-prev-name>${esc(u.name)}</b>` +
    `<span data-rs-prev-cap>${esc(u.capacity ? T(lang, "{n} fő", { n: u.capacity }) : T(lang, "férőhely nincs megadva"))}</span>` +
    `</span></div>` +
    `<p class="rs-why">${T(lang, "A jelvény felirata a képek számától függ: több képnél a darabszám, egyetlen képnél „Részletek” — mert az „1 kép” galériát ígérne.")}</p></div>`
  );
}

/** „Alapok" fül — a név, a férőhely és a leírás EGY helyen (eddig két űrlapon volt). */
function roomBasicsPane(u: EditorUnit, lang: string): string {
  const form =
    `<div class="rs-sec"><h4>${ic("texts", 15)}${T(lang, "Alapadatok")}</h4>` +
    `<div class="rs-row2">` +
    `<div class="citui-field" style="margin:0"><label class="citui-label" for="n_${esc(u.id)}">${T(lang, "A szoba neve")}</label>` +
    `<input class="citui-input" id="n_${esc(u.id)}" name="name" value="${esc(u.name)}" data-rs-name></div>` +
    `<div class="citui-field" style="margin:0"><label class="citui-label" for="c_${esc(u.id)}">${T(lang, "Férőhely")}</label>` +
    `<input class="citui-input" id="c_${esc(u.id)}" name="capacity" type="number" min="1" max="50" ` +
    `inputmode="numeric" value="${u.capacity ?? ""}" data-rs-cap></div></div>` +
    `<div class="citui-field" style="margin:0"><label class="citui-label" for="d_${esc(u.id)}">${T(lang, "Leírás")}</label>` +
    `<textarea class="citui-textarea" id="d_${esc(u.id)}" name="description" style="min-height:96px" ` +
    `placeholder="${T(lang, "Mi jellemzi ezt a szobát? Mit szeretnek benne a vendégek?")}" data-rs-desc>${esc(u.description ?? "")}</textarea></div></div>`;
  // ⭐ KÉT KÜLÖN TERVEZŐI DÖNTÉS: 390 px-en egy hasáb, 1280 px-en űrlap BAL + élő
  // vendég-előnézet JOBB. Egyetlen 1200 px széles mezősor nem elrendezés.
  return (
    `<div class="rs-two"><div class="rs-sec">${form}</div>` +
    `<div class="rs-sec">${roomGuestPreview(u, lang)}${roomStatus(u, lang)}</div></div>`
  );
}

/** A művelet nyugtázása, a szerver ÁLLAPOTÁBÓL — nem a kattintás szándékából. */
function roomNotice(u: EditorUnit, notice: string | null | undefined, lang: string): string {
  if (!notice) return "";
  const box = (kind: string, icon: string, html: string): string =>
    `<div class="rs-msg rs-msg--${kind}" data-rs-notice>${ic(icon, 14)}<div>${html}</div></div>`;
  // ⛔ NEM „a(z)": a névelőt a NÉV dönti el, és azt a ház függvénye tudja (src/hu.ts).
  // A zárójeles alak azt kérné a tulajtól, hogy ő ragozzon helyettünk.
  const cover = T(lang, "A honlap ezentúl ezt a képet mutatja {art} {name} kártyáján.", {
    art: huArticleLower(u.name),
    name: `<b>${esc(u.name)}</b>`,
  });
  switch (notice) {
    case "borito":
      return box("ok", "check", cover);
    case "boritoplus":
      return box(
        "ok",
        "check",
        cover + " " + T(lang, "Egyben hozzá is rendeltem ehhez a szobához."),
      );
    // A levétel HÁROM külön tényállás — és a tulaj mindháromban mást kell hogy tudjon.
    case "le":
      return box("ok", "check", T(lang, "A kép lekerült erről a szobáról. A közös képtárban benne marad, más szobánál is állhat."));
    case "lekov":
      return box(
        "ok",
        "check",
        T(lang, "A kép lekerült erről a szobáról. A közös képtárban benne marad, más szobánál is állhat.") +
          " " +
          T(lang, "Ez volt a borítókép, ezért a sorban következő lépett a helyébe."),
      );
    case "lenincs":
      return box(
        "warn",
        "alert",
        T(lang, "A kép lekerült erről a szobáról. A közös képtárban benne marad, más szobánál is állhat.") +
          " " +
          T(lang, "Ez volt a borítókép — most nincs borító, a honlap kártyáján nem lesz kép."),
      );
    default:
      return "";
  }
}

/** „Képek" fül — a terv magja: nagy borító-előnézet → feltöltés → a KÖZÖS képtár. */
function roomPhotosPane(
  u: EditorUnit,
  units: readonly EditorUnit[],
  library: readonly PhotoEdit[],
  notice: string | null | undefined,
  lang: string,
): string {
  const picked = new Set(u.photoUrls ?? []);
  const hero = u.coverUrl
    ? `<img src="${esc(u.coverUrl)}" alt="" data-rs-hero>`
    : `<span class="rs-cover__none">${T(lang, "Ennek a szobának még nincs borítóképe — a honlap kártyáján nem lesz kép.")}</span>`;
  const clashNames = u.coverUrl
    ? units.filter((o) => o.id !== u.id && o.coverUrl === u.coverUrl).map((o) => o.name)
    : [];
  const warn = clashNames.length
    ? `<div class="rs-msg rs-msg--warn">${ic("alert", 14)}<div>` +
      T(lang, "Ez a kép {names} borítója is — a honlapon két kártya ugyanazt mutatja. Válasszon másikat lent.", {
        names: `<b>${esc(clashNames.join(", "))}</b>`,
      }) +
      `</div></div>`
    : "";
  // ⛔ A feltöltő vezérlő a fül TETEJÉN áll, nem a képek végén: ott a negyedik kép
  // után kiszorult a vízszintes görgetésbe, vagyis a tulaj LEGFŐBB kérése a képen
  // nem is látszott.
  const acts =
    `<div class="rs-acts">` +
    `<label class="citui-btn citui-btn--primary citui-btn--sm rs-upbtn">${ic("plus", 15)}` +
    `${T(lang, "Kép feltöltése")}` +
    `<input type="file" multiple accept="image/jpeg,image/png,image/webp" data-rs-upload="${esc(u.id)}"></label>` +
    `<span class="rs-why" style="align-self:center">${T(lang, "A feltöltött kép a közös képtárba kerül, és ehhez a szobához rendelem.")}</span></div>`;

  const cells = library
    .map((p) => {
      const on = picked.has(p.url);
      const isCover = u.coverUrl === p.url;
      const owners = units
        .filter((o) => o.id !== u.id && (o.photoUrls ?? []).includes(p.url))
        .map((o) => o.name);
      const title = owners.length
        ? T(lang, "Ehhez is tartozik: {names}", { names: esc(owners.join(", ")) })
        : T(lang, "Még nincs szobához rendelve");
      return (
        `<label class="rs-libcell${on ? " is-on" : ""}" title="${title}">` +
        `<input type="checkbox" name="photo" value="${esc(p.url)}"${on ? " checked" : ""}>` +
        `<img src="${esc(p.url)}" alt="${esc(p.alt ?? "")}" loading="lazy">` +
        `<span class="rs-libtick">${ic("check", 12)}</span>` +
        // ⛔ A csillag egy még NEM hozzárendelt képen hozzá is rendel — tiltott,
        // semmit nem csináló gomb helyett az értelmes dolgot teszi.
        `<button class="rs-libcov" type="submit" name="set_cover" value="${esc(p.url)}" ` +
        `data-on="${isCover}" title="${T(lang, "Ez legyen a borítókép")}">${ic("star", 11)}` +
        `${isCover ? T(lang, "borító") : ""}</button>` +
        `</label>`
      );
    })
    .join("");

  const lib = library.length
    ? `<div class="rs-lib"><div class="rs-libgrid">${cells}</div>` +
      `<p class="rs-libfoot">${T(lang, "A halvány képek még nem tartoznak ehhez a szobához. A pipa rendeli hozzá, a csillag teszi borítóvá (a csillag hozzá is rendeli, ha még nem volt). A képtár a ház ÖSSZES képét tartalmazza — egy kép több szobánál is állhat.")}</p></div>`
    : `<p class="rs-why">${T(lang, "Még nincs kép a képtárban. Töltsön fel egyet a fenti gombbal — rögtön ehhez a szobához is rendelem.")}</p>`;

  return (
    `<div class="rs-sec">` +
    `<div class="rs-hero">${hero}` +
    `<span class="rs-herolab">${ic("preview", 12)}${T(lang, "Ezt mutatja a honlap ezen a kártyán")}</span></div>` +
    warn +
    acts +
    `<div data-rs-msg>${roomNotice(u, notice, lang)}</div>` +
    `<h4>${ic("photos", 15)}${T(lang, "A ház közös képtára")}</h4>` +
    `<p class="rs-why">${T(lang, "A {tick} rendeli a képet ehhez a szobához, a {star} teszi borítóvá. Egy kép több szobánál is állhat — ezért tölt fel egyszer, és jelöli meg, hova tartozik.", { tick: `<b>${T(lang, "pipa")}</b>`, star: `<b>${T(lang, "csillag")}</b>` })}</p>` +
    lib +
    `</div>`
  );
}

/** „Felszereltség" fül — kompakt csempék, a katalógus egy gombra nyílik.
 *  ⛔ ÜRES felszereltségnél RÖGTÖN nyitva: csukva a fül egy nagy fehér semmi volt
 *  egyetlen gombbal (a tartalom a doboz 21 %-át töltötte ki). */
function roomAmenityPane(u: EditorUnit, ctx: UnitAmenityContext | undefined, lang: string): string {
  if (!ctx) return "";
  if (!ctx.active) return `<div class="rs-sec">${amenityLockedPanel(lang)}</div>`;
  const stored = splitAmenities(u.amenities ?? []);
  const chips =
    stored.selected
      .map((label) => {
        const item = amenityByLabel(label);
        return (
          `<span class="rs-am${item ? "" : " rs-am--other"}">` +
          `${item ? amenitySvg(item) : ic("texts", 14)}${esc(T(lang, label))}</span>`
        );
      })
      .join("") +
    stored.other
      .map((label) => `<span class="rs-am rs-am--other">${ic("texts", 14)}${esc(label)}</span>`)
      .join("");
  const total = stored.selected.length + stored.other.length;
  // A csempesor SZERVER-oldalon születik, hogy JS nélkül is látszódjon, mi van
  // kiválasztva — a picker saját szkriptje utána élővé teszi ugyanezt a sort.
  return (
    `<div class="rs-sec"><h4>${ic("modules", 15)}${T(lang, "Felszereltség")}</h4>` +
    `<p class="rs-why">${T(lang, "Jelölje, ami EBBEN a szobában van — akkor is, ha a Felszereltség lapon a ház egészénél is szerepel: a vendég a szoba adatlapján külön látja.")}</p>` +
    (total ? `<div class="rs-ams" data-rs-chips>${chips}</div>` : "") +
    `<details class="rs-amcat"${total ? "" : " open"}>` +
    // ⛔ A felirat NEM írja bele a katalógus darabszámát: a „70 tételes lista" attól
    // a pillanattól hazudik, hogy a katalógus bővül — és a súgó is azt idézné.
    `<summary>${ic("plus", 13)}${T(lang, "Hozzáadás a listából")}</summary>` +
    amenityPicker({
      scope: "unit",
      selected: stored.selected,
      other: stored.other,
      inherited: ctx.siteSelected,
      idPrefix: `amp_${u.id}`,
      checkName: "am",
      otherName: "amenities_other",
      lang,
    }) +
    `</details></div>`
  );
}

/** A felugró: fejléc + fülek + törzs + RÖGZÍTETT lábazat (a Mentés görgetés nélkül). */
function roomPopup(
  u: EditorUnit,
  units: readonly EditorUnit[],
  library: readonly PhotoEdit[],
  ctx: UnitAmenityContext | undefined,
  view: RoomsView,
  lang: string,
): string {
  const openTab = view.openUnitId === u.id && (view.tab === "kep" || view.tab === "fel") ? view.tab : "alap";
  const notice = view.openUnitId === u.id ? view.notice : null;
  const n = u.photoCount ?? 0;
  const amCount = (u.amenities ?? []).filter((a) => a.trim()).length;
  const radio = (t: string): string =>
    `<input class="rs-tabin rs-tabin--${t}" type="radio" name="fl" value="${t}" ` +
    `id="fl_${esc(u.id)}_${t}"${openTab === t ? " checked" : ""}>`;
  const tab = (t: string, label: string, count: number | null): string =>
    `<label class="rs-tab rs-tab--${t}" for="fl_${esc(u.id)}_${t}" role="tab">${esc(label)}` +
    (count === null ? "" : `<em data-rs-count="${t}">${count}</em>`) +
    `</label>`;
  return (
    `<div class="rs-modal" id="szoba-${esc(u.id)}" data-rs-modal="${esc(u.id)}">` +
    `<a class="rs-backdrop" href="#szobak" aria-label="${T(lang, "Bezárás")}"></a>` +
    `<form class="rs-pop" method="POST" action="/admin/units/content" role="dialog" aria-modal="true" ` +
    `aria-label="${esc(u.name)}">` +
    `<input type="hidden" name="id" value="${esc(u.id)}">` +
    // Marker: distinguishes "never opened the picker" from "opened and cleared it",
    // so a save cannot silently wipe an assignment the owner did not touch.
    `<input type="hidden" name="photos_touched" value="1">` +
    radio("alap") +
    radio("kep") +
    radio("fel") +
    `<div class="rs-pop__top">` +
    `<a class="rs-pop__x" href="#szobak" aria-label="${T(lang, "Bezárás")}">${ic("close", 16)}</a>` +
    `<b>${esc(u.name)}</b><span class="rs-pop__meta">${esc(roomMeta(u, units, lang))}</span></div>` +
    `<div class="rs-tabs" role="tablist">` +
    tab("alap", T(lang, "Alapok"), null) +
    tab("kep", T(lang, "Képek"), n) +
    (ctx?.active ? tab("fel", T(lang, "Felszereltség"), amCount) : tab("fel", T(lang, "Felszereltség"), null)) +
    `</div>` +
    `<div class="rs-pop__body">` +
    `<div class="rs-pane rs-pane--alap">${roomBasicsPane(u, lang)}</div>` +
    `<div class="rs-pane rs-pane--kep">${roomPhotosPane(u, units, library, notice, lang)}</div>` +
    `<div class="rs-pane rs-pane--fel">${roomAmenityPane(u, ctx, lang)}</div>` +
    `</div>` +
    `<div class="rs-pop__foot">` +
    `<button class="citui-btn citui-btn--primary" type="submit">${T(lang, "Mentés")}</button>` +
    // ADR-0232: every unit is deletable while another remains — the whole place too
    // (afterwards the rooms are independent). The last one has no button: a site with
    // nothing bookable is not a state we allow (deleteUnit says so).
    (units.length > 1
      ? `<input type="hidden" name="back" value="rooms">` +
        unitDeleteControl(u, T(lang, "Szoba törlése"), "rs-del", lang)
      : "") +
    `</div></form></div>`
  );
}

/** ADR-0198 — melyik szoba van nyitva, melyik fülön, és mi történt az imént. */
export interface RoomsView {
  readonly openUnitId?: string | null;
  readonly tab?: string | null;
  readonly notice?: string | null;
}

/** ADR-0208 ⑥.3 — the new-unit row's price state and the flash after a save. */
export interface NewUnitView {
  /** Is the pricing module on? Off → the row stays name + capacity, as before. */
  readonly pricingActive: boolean;
  /** The pricing module's currency — the suffix reads what the price table will. */
  readonly currency: string;
  /** Which screen the row lives on — the save comes back HERE, where the flash is read. */
  readonly back: "rooms" | "booking";
  readonly flash?: {
    readonly state: "ar" | "ajanlat" | "kimondva" | "nincs" | "rossz";
    readonly unitId: string;
    readonly unitName: string;
  } | null;
  /** ADR-0392: the whole-house card's base price, its other price rows (seasons, dated
   *  prices — edited on Árak), and what the card just saved. null → there is no house. */
  readonly house?: {
    readonly base: number | null;
    readonly otherPrices: number;
    readonly saved: HouseSaved | null;
  } | null;
}

/** ADR-0392: the whole-house card's last save (the `haz` query flag). */
export type HouseSaved = "ar" | "nincsar" | "csak" | "mindketto";

/**
 * The price half of the new-unit row: an amount, or the stated "nem adok meg árat".
 * ⛔ Nothing here is `required` — the save never refuses a unit (ADR-0193 ①); the
 * flash says what a unit without either means.
 */
function newUnitPriceFields(nu: NewUnitView | undefined, lang: string): string {
  const back = `<input type="hidden" name="back" value="${nu?.back ?? "booking"}">`;
  if (!nu?.pricingActive) return back;
  return (
    back +
    `<span class="mcfg-suffix"><input class="citui-input unit-row__price" name="price" inputmode="numeric" ` +
    `placeholder="${T(lang, "Alapár")}" aria-label="${T(lang, "Alapár")}"><span>${esc(currencySign(nu.currency))}</span></span>`
  );
}

function newUnitDecl(nu: NewUnitView | undefined, lang: string): string {
  if (!nu?.pricingActive) return "";
  return (
    `<label class="pr-decl"><input type="checkbox" name="price_on_request" value="1">` +
    `<span><strong>${T(lang, "Nem adok meg árat — egyedi ajánlatot küldök")}</strong>` +
    `<span>${T(lang, "Később az Árazás lapon bármikor megadhatja.")}</span></span></label>`
  );
}

/**
 * The "new room" form — ONE component for the rooms screen (1 or more rooms) and the
 * booking screen (approved plan `assets/design-refs/tenant-admin/room-add-B/`).
 *
 * ⛔ Measured 2026-09-28 (phone night-run FK-013): with one room already there, the
 * required "whole place?" question stood ABOVE the fields, off-screen at 390 px, so
 * „Hozzáadás" did NOTHING visible — the browser's validation jumped to a field the owner
 * could not see. Now every decision of the form sits between the fields and the button,
 * and a missing answer is said in words right under the button.
 *
 * The radios stay `required` (the no-JS path keeps the browser's own message); with JS the
 * `invalid` event is taken over, so the other fields' native checks still run.
 */
function newUnitForm(
  units: readonly { id: string; name: string; wholeOnly?: boolean; representsWhole?: boolean }[],
  nu: NewUnitView | undefined,
  lang: string,
): string {
  const q = wholeQuestion(units, lang);
  // ADR-0257: the place is let only as one → the new room is presentation: no price field,
  // no "nem adok meg árat" — one sentence says why. At the second room the same happens
  // the moment "Csak egyben" is picked (CSS `:has`, works without JS; the server ignores
  // a price sent with that answer).
  const wholeOnly = units.some((u) => u.wholeOnly);
  const noPrice = (attr: string): string =>
    `<p class="unit-new__noprice" ${attr}>` +
    `${T(lang, "Ennek a szobának nem kell ár: a vendég csak az egész házat foglalja, árat csak arra kérünk.")}</p>`;
  return (
    `<details class="unit-more" id="uj-szoba"><summary>${ic("plus")}${T(lang, "Új szoba felvétele")}</summary>` +
    `<div class="unit-new"><h3>${ic("plus")}${T(lang, "Új szoba felvétele")}</h3>` +
    `<p>${wholeOnly ? T(lang, "Adja meg a nevét és férőhelyét — a vendég a honlapon külön kártyán látja, a ház részeként.") : T(lang, "Adja meg a nevét, férőhelyét és alapárát — a vendég a honlapon külön kártyán látja.")}</p>` +
    `<form method="POST" action="/admin/units/save" class="unit-row unit-row--new" data-cit-new-unit>` +
    `<input class="citui-input unit-row__name" name="name" placeholder="${T(lang, "Pl. Kertre néző apartman")}" aria-label="${T(lang, "Új szoba neve")}">` +
    `<span class="mcfg-suffix"><input class="citui-input unit-row__cap" name="capacity" type="number" ` +
    `inputmode="numeric" min="1" max="50" placeholder="2" aria-label="${T(lang, "Férőhely")}"><span>${T(lang, "fő")}</span></span>` +
    (wholeOnly
      ? `<input type="hidden" name="back" value="${nu?.back ?? "booking"}">` +
        (nu?.pricingActive ? noPrice("data-cit-new-noprice") : "")
      : `<span class="unit-new__price" data-cit-new-price>` + newUnitPriceFields(nu, lang) + newUnitDecl(nu, lang) + `</span>`) +
    q +
    `<div class="unit-new__go">` +
    `<button class="citui-btn citui-btn--primary" type="submit">${T(lang, "Hozzáadás")}</button>` +
    (q
      ? `<p class="unit-new__err" role="alert" data-cit-whole-err hidden>${ic("alert", 16)}<span>` +
        `${T(lang, "Még egy döntés hiányzik: mi az eddigi szobája? Válasszon, és nyomja meg újra a „Hozzáadás”-t.")}` +
        `</span></p>`
      : "") +
    `</div></form></div></details>` +
    (q
      ? `<script>(function(){document.querySelectorAll("form[data-cit-new-unit]").forEach(function(f){` +
        `var q=f.querySelector("[data-cit-whole-q]"),e=f.querySelector("[data-cit-whole-err]");if(!q||!e)return;` +
        `q.addEventListener("invalid",function(ev){ev.preventDefault();e.hidden=false;q.classList.add("is-missing");` +
        // The MESSAGE is brought into view (the question sits right above it); the page's
        // scroll-padding keeps it clear of the consent bar and the bottom bar.
        `e.scrollIntoView({block:"nearest"});},true);` +
        `f.addEventListener("change",function(ev){if(ev.target.name==="first"){q.classList.remove("is-missing");e.hidden=true}});` +
        `})})()</script>`
      : "")
  );
}

/** The flash after the save — one of four outcomes, each saying what the guest now sees. */
function newUnitFlash(nu: NewUnitView | undefined, lang: string): string {
  const f = nu?.flash;
  if (!f) return "";
  return newUnitFlashBox(f, nu!.back, lang);
}

function newUnitFlashBox(
  f: NonNullable<NewUnitView["flash"]>,
  back: NewUnitView["back"],
  lang: string,
): string {
  const name = esc(f.unitName);
  if (f.state === "ar") {
    return (
      `<div class="nu-flash" id="nu-flash" data-nu-flash="ar"><p class="mcfg-empty mcfg-empty--said">${ic("check", 16)}<span>` +
      `<strong>${T(lang, "Felvettük: {name}.", { name })}</strong> ` +
      `${T(lang, "Az alapára mentve, a vendég azonnal látja.")}</span></p></div>`
    );
  }
  if (f.state === "ajanlat" || f.state === "kimondva") {
    return (
      `<div class="nu-flash" id="nu-flash" data-nu-flash="${f.state}"><p class="mcfg-empty mcfg-empty--said">${ic("check", 16)}<span>` +
      `<strong>${f.state === "ajanlat" ? T(lang, "Felvettük: {name}.", { name }) : T(lang, "Rendben: {name}.", { name })}</strong> ` +
      `${T(lang, "Árat nem ad meg: a vendég árajánlatot kér, és Ön a rendszerből válaszol.")}</span></p></div>`
    );
  }
  const unit = encodeURIComponent(f.unitId);
  return (
    `<div class="nu-flash" id="nu-flash" data-nu-flash="${f.state}"><div class="mcfg-empty">${ic("alert", 16)}<span>` +
    `<strong>${T(lang, "Felvettük: {name} — de nincs ára.", { name })}</strong> ` +
    (f.state === "rossz" ? `${T(lang, "A beírt árat nem tudtuk értelmezni, ezért nem mentettük.")} ` : "") +
    `${T(lang, "A vendég nem lát rá árat, és árajánlatot kér. Amíg nem ad meg árat, vagy nem jelöli, hogy nem ad meg, hetente emlékeztetjük.")}` +
    `<span class="nu-flash__acts">` +
    `<a class="citui-btn citui-btn--primary citui-btn--sm" href="/admin?tab=modulok&m=pricing#ar-${unit}">${T(lang, "Árat adok meg")}</a>` +
    `<form method="POST" action="/admin/prices/request">` +
    `<input type="hidden" name="unit" value="${esc(f.unitId)}"><input type="hidden" name="on" value="1">` +
    `<input type="hidden" name="back" value="${back}">` +
    `<button class="citui-btn citui-btn--ghost citui-btn--sm" type="submit">${T(lang, "Nem adok meg árat")}</button></form>` +
    `</span></span></div></div>`
  );
}

/** A teljes szoba-szerkesztő: vezető mondat + kártyarács + felugrók + új egység. */
function roomsEditor(
  units: readonly EditorUnit[],
  library: readonly PhotoEdit[],
  ctx: UnitAmenityContext | undefined,
  view: RoomsView,
  lang: string,
  nu?: NewUnitView,
  hasRules = true,
): string {
  // ADR-0392: the whole house has its own card above the grid — it is not one of the rooms.
  const house = units.find((u) => u.representsWhole && u.isWholeProperty);
  const rooms = house && units.length > 1 ? units.filter((u) => u !== house) : units;
  const cards = rooms.map((u) => roomCard(u, units, lang)).join("");
  const pops = units.map((u) => roomPopup(u, units, library, ctx, view, lang)).join("");
  // ADR-0397: the screen's map — the house card, the grid, the add form, the rules.
  const toc: TocItem[] = [];
  if (house && units.length > 1) toc.push({ id: "egesz-haz", label: T(lang, "Az egész ház") });
  toc.push({ id: "szobak", label: T(lang, "A szobái") });
  toc.push({ id: "uj-szoba", label: T(lang, "Új szoba felvétele") });
  if (hasRules) toc.push({ zone: T(lang, "Az egész szállásra") }, { id: "szabalyok", label: T(lang, "Szabályok") });
  return (
    `<div class="adm-mcfg">` +
    tocNav(toc, lang) +
    `<div class="adm-mcfg__body"><div class="adm-zone">` +
    // A `.rs-wrap` a felugrók NÉLKÜLI rész: ez a súgó-kép tárgya is (a felugró
    // fixed pozíciójú, és egy teljes-lapos kép a rács fölé festené).
    `<div class="rs-wrap">` +
    `<div class="rs-head"><span class="adm-ico">${ic("modules")}</span><div>` +
    `<h1>${T(lang, "A szobái")}</h1>` +
    `<p>${T(lang, "A kártya azt mutatja, amit a vendég lát a honlapon. Koppintson rá — a szerkesztő felugrik.")}</p></div></div>` +
    newUnitFlash(nu, lang) +
    houseCard(units, nu, lang) +
    `<div class="rs-grid" id="szobak">${cards}</div>` +
    // The add form: collapsed under the grid, the SAME component as on the booking screen
    // (approved plan room-add-B).
    newUnitForm(units, nu, lang) +
    `</div></div>` +
    (hasRules ? `<div class="adm-zone"><h2 class="adm-zone__h">${T(lang, "Az egész szállásra")}</h2>${RULES_MARK}</div>` : "") +
    `</div></div>` +
    pops
  );
}

/** What the room card needs to know about the amenities module (owner decision
 *  2026-08-26: per-unit amenities require the rooms AND the amenities module). */
export interface UnitAmenityContext {
  /** Is the Felszereltség module active? false → conversion panel, no inputs. */
  readonly active: boolean;
  /** Site-wide catalogue picks — offered (toggleable) and tagged on the room card. */
  readonly siteSelected: readonly string[];
}

/**
 * A szoba-szerkesztő JS-RÁTÉTE — a felület nélküle is teljes (`:target` felugró,
 * rádió-gombos fülek, submit-gombos vezérlők). Ez a szkript hármat tesz hozzá:
 *   · ESC-zárás (a kontraktus köti; billentyűzet nélkül nincs más útja),
 *   · élő számlálók + élő vendég-előnézet gépelés közben,
 *   · helyben feltöltés (a termék ma sem tud JS nélkül feltölteni — nincs
 *     multipart-értelmezőnk —, tehát ez nem VESZTESÉG a JS nélküli úton, hanem
 *     ugyanaz, amit a Fotók fül nyújt).
 * A felhasználónak szóló szövegek SZERVER-oldalon fordulnak (ADR-0067).
 */
function roomEditorScript(lang: string): string {
  // ⚠️ A T() hívás LÁTHATÓ alakban kell maradjon (az i18n-őr a forrás-stringet a
  // T() argumentumából gyűjti): a `j(T(lang,"…"))` burkolás azt adja, a saját
  // rövidítő segéd (s("…")) viszont ELREJTENÉ a kulcsot a katalógus elől.
  const j = (v: string): string => jsonForScript(v);
  return (
    `<script>(function(){` +
    // ESC: a felugró a :target-en ül, tehát a bezárás = a horgony elhagyása.
    // ⛔ A history.replaceState NEM értékeli újra a :target-et: az ESC „megtörtént",
    // a felugró meg nyitva maradt (mérve az őrrel). A horgonyt TÉNYLEGESEN el kell hagyni.
    `document.addEventListener("keydown",function(e){` +
    `if(e.key!=="Escape")return;if(!document.querySelector(".rs-modal:target"))return;` +
    `location.hash="#szobak"});` +
    // Élő előnézet + számlálók: a beírt név/férőhely azonnal látszik ott, ahol a
    // vendég is látni fogja.
    `document.addEventListener("input",function(e){` +
    `var el=e.target,pop=el.closest&&el.closest(".rs-pop");if(!pop)return;` +
    `if(el.hasAttribute("data-rs-name")){var t=pop.querySelector("[data-rs-prev-name]");` +
    `if(t)t.textContent=el.value;var h=pop.querySelector(".rs-pop__top b");if(h)h.textContent=el.value;` +
    `var c=document.querySelector('[data-rs-card="'+pop.querySelector('[name=id]').value+'"] .rs-gbd b');` +
    `if(c)c.textContent=el.value}` +
    `if(el.hasAttribute("data-rs-cap")){var p=pop.querySelector("[data-rs-prev-cap]");` +
    `if(p)p.textContent=el.value?el.value+${j(T(lang, " fő"))}:${j(T(lang, "férőhely nincs megadva"))}}` +
    `});` +
    // A Képek fül számlálója a PIPÁKAT követi (azt menti a Mentés).
    `document.addEventListener("change",function(e){` +
    `var el=e.target,pop=el.closest&&el.closest(".rs-pop");if(!pop)return;` +
    `if(el.type==="checkbox"&&el.name==="photo"){` +
    `var n=pop.querySelectorAll('input[name=photo]:checked').length;` +
    `var c=pop.querySelector('[data-rs-count=kep]');if(c)c.textContent=n;` +
    `var cell=el.closest(".rs-libcell");if(cell)cell.classList.toggle("is-on",el.checked)}` +
    `if(el.type==="checkbox"&&el.name==="am"){` +
    `var m=pop.querySelectorAll('input[name=am]:checked').length;` +
    `var d=pop.querySelector('[data-rs-count=fel]');if(d)d.textContent=m}` +
    `});` +
    // Helyben feltöltés. A korlátok a SZERVER mért korlátai; a hiba MEGNEVEZI a
    // fájlt és az okot, és hibaként jelenik meg — nem sikerként.
    `${SHRINK_JS}` +
    `function read(f){return new Promise(function(res,rej){var r=new FileReader();` +
    `r.onload=function(){res(r.result)};r.onerror=rej;r.readAsDataURL(f)})}` +
    `function esc(s){return String(s).replace(/[&<>"]/g,function(c){` +
    `return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})}` +
    `document.addEventListener("change",async function(e){` +
    `var inp=e.target;if(!inp.hasAttribute||!inp.hasAttribute("data-rs-upload"))return;` +
    `var unit=inp.getAttribute("data-rs-upload"),files=[].slice.call(inp.files||[]);` +
    `if(!files.length)return;` +
    `var pop=inp.closest(".rs-pop"),slot=pop.querySelector("[data-rs-msg]");` +
    `slot.innerHTML='<div class="rs-msg rs-msg--n">'+${j(T(lang, "Feltöltés…"))}+'</div>';` +
    `var bad=[],good=[];` +
    `for(var i=0;i<files.length;i++){var f=files[i];` +
    `if(["image/jpeg","image/png","image/webp"].indexOf(f.type)<0){` +
    `bad.push("<b>"+esc(f.name)+"</b> "+${j(T(lang, "nem kép (JPEG, PNG vagy WEBP kell)"))});continue}` +
    `good.push(f)}` +
    // One request per file: the server reads at most one photo's worth of body.
    // Converted in the browser first (SHRINK_JS): the 6 MB cap is checked on what is SENT.
    `try{var res={count:0,becameCover:false,errors:[]};for(var j=0;j<good.length;j++){` +
    `var b=await citShrink(good[j]);if(b.size>6000000){bad.push("<b>"+esc(good[j].name)+"</b> "+(b.size/1000000).toFixed(1).replace(".",",")+" MB — "+` +
    `${j(T(lang, "a legnagyobb feltölthető méret 6 MB"))});continue}` +
    `var r1=await (await fetch("/admin/photos",{method:"POST",headers:{"Content-Type":"application/json"},` +
    `body:JSON.stringify({images:[{dataUrl:await read(b),name:good[j].name,alt:""}],unit:unit})})).json();` +
    `if(!r1||r1.ok===false)r1={count:0,errors:[{file:good[j].name,reason:${j(T(lang, "a feltöltés nem sikerült"))}}]};` +
    `res.count+=r1.count||0;res.becameCover=res.becameCover||!!r1.becameCover;res.errors=res.errors.concat(r1.errors||[])}` +
    `(res.errors||[]).forEach(function(er){bad.push((er.file?"<b>"+esc(er.file)+"</b> ":"")+esc(er.reason))});` +
    `var parts=[];` +
    `if(res.count)parts.push(${j(T(lang, "{n} kép bekerült a közös képtárba, és hozzárendeltem ehhez a szobához."))}.replace("{n}",res.count));` +
    `if(res.becameCover)parts.push(${j(T(lang, "Mivel nem volt borítóképe, az első feltöltött lett a borító."))});` +
    `if(bad.length)parts.push(bad.join(" "));` +
    // A részleges sikert MINDKÉT felével megőrizzük az újratöltés után: a rácsnak
    // és a képtárnak a szerver igazsága kell, az üzenetnek meg a teljes története.
    `sessionStorage.setItem("citRsMsg",JSON.stringify({u:unit,kind:bad.length?(res.count?"warn":"bad"):"ok",html:parts.join(" ")}));` +
    `if(res.count){location.href="/admin?tab=modulok&m=rooms&saved=1&e="+encodeURIComponent(unit)+"&fl=kep#szoba-"+unit}` +
    `else{show(slot,unit)}}` +
    `catch(err){sessionStorage.setItem("citRsMsg",JSON.stringify({u:unit,kind:"bad",html:${j(T(lang, "Hiba a feltöltéskor."))}}));show(slot,unit)}});` +
    `function show(slot,unit){var raw=sessionStorage.getItem("citRsMsg");if(!raw)return;` +
    `sessionStorage.removeItem("citRsMsg");var m=JSON.parse(raw);if(m.u!==unit)return;` +
    `slot.innerHTML='<div class="rs-msg rs-msg--'+m.kind+'" data-rs-notice>'+m.html+'</div>'}` +
    `var raw=sessionStorage.getItem("citRsMsg");` +
    `if(raw){var m=JSON.parse(raw);var slot=document.querySelector('[data-rs-modal="'+m.u+'"] [data-rs-msg]');` +
    `if(slot)show(slot,m.u);else sessionStorage.removeItem("citRsMsg")}` +
    `})();</script>`
  );
}

export interface EditorRequest {
  readonly id: string;
  readonly unitName: string;
  readonly guestName: string;
  readonly guestEmail: string;
  readonly guestPhone: string | null;
  readonly dateFrom: string;
  readonly dateTo: string;
  readonly guests: number;
  readonly message: string | null;
  readonly status: string;
  readonly token: string;
}

export interface BookingEditorData {
  readonly month: MonthView;
  /** Every bookable unit of the site (always at least one). */
  readonly units: EditorUnit[];
  /** The unit currently being edited. */
  readonly unitId: string;
  readonly links: {
    id: string;
    provider: string;
    direction: string;
    /** The portal's own feed (import direction) — shown back so the owner sees WHAT is connected. */
    url: string | null;
    lastSyncAt: Date | null;
    lastError: string | null;
    lastDayCount: number | null;
    /** K7: the last SUCCESSFUL sync. */
    lastOkAt?: Date | null;
    /** A5: parser warnings of the last successful sync. */
    lastWarnings?: string[];
    /** A4: an empty calendar released this many nights. */
    emptiedFrom?: number | null;
  }[];
  /** K1: per link, the nights a portal reported that an accepted booking of ours holds. */
  readonly conflicts?: ReadonlyMap<string, readonly { day: string; guestName: string | null }[]>;
  /** K7: per link, the short sync log (newest first). */
  readonly runs?: ReadonlyMap<string, readonly { at: Date; ok: boolean; dayCount: number | null; error: string | null }[]>;
  /** ADR-0371: per import link, the other rooms of the place that hold the SAME link. */
  readonly sharedLinks?: ReadonlyMap<string, readonly string[]>;
  /** A12: a link the server refused to save — shown inside THAT portal's card. */
  readonly linkError?: { readonly provider: string; readonly message: string } | null;
  /** Our own feed URL for THIS unit, handed to a portal (export direction). */
  readonly exportUrl: string | null;
  /** A6: the feed URL per portal (provider → URL) — each portal gets back everything but its own nights. */
  readonly exportUrls?: Readonly<Record<string, string>>;
  readonly requests: EditorRequest[];
  /** NEMZETKÖZI C: the portals the lodging's country may be told about (calendarSyncPortals);
   *  absent = all of them (a Hungarian or country-less site — the old card, unchanged). */
  readonly syncPortals?: readonly string[];
}

function huDay(iso: string): string {
  return `${iso.slice(0, 4)}. ${iso.slice(5, 7)}. ${iso.slice(8, 10)}.`;
}

/** Pending requests, at the very top — this is the one thing that needs an answer. */
function requestsCard(reqs: EditorRequest[], multiUnit: boolean, lang = "hu"): string {
  const pending = reqs.filter((r) => r.status === "pending");
  if (!pending.length) return "";
  const rows = pending
    .map(
      (r) =>
        `<div class="breq">` +
        `<div class="breq__who"><strong>${esc(r.guestName)}</strong>` +
        `<span>${esc(huDay(r.dateFrom))} — ${esc(huDay(r.dateTo))} · ${T(lang, "{n} fő", { n: r.guests })}` +
        (multiUnit ? ` · ${esc(r.unitName)}` : "") +
        `</span>` +
        (r.guestPhone ? `<span>${esc(r.guestPhone)}</span>` : "") +
        (r.message ? `<span class="breq__msg">„${esc(r.message)}"</span>` : "") +
        `</div>` +
        `<div class="breq__act">` +
        `<form method="POST" action="/admin/booking/decide">` +
        `<input type="hidden" name="token" value="${esc(r.token)}">` +
        `<button class="citui-btn citui-btn--primary" type="submit" name="verdict" value="accepted">Elfogadom</button>` +
        `<button class="citui-btn citui-btn--ghost" type="submit" name="verdict" value="declined">Nem szabad</button>` +
        `</form></div></div>`,
    )
    .join("");
  return (
    `<div class="adm-card">` +
    `<div class="adm-card__head"><span class="adm-ico">${ic("alert")}</span>` +
    `<h2>${T(lang, "Válaszra vár ({n})", { n: pending.length })}</h2></div>` +
    `<p class="adm-lead">${T(lang, "A vendég csak azután kap visszaigazolást, hogy Ön döntött. Ugyanezt a levélben is elintézheti.")}</p>` +
    rows +
    `</div>`
  );
}

/**
 * Unit switcher — rendered ONLY when there is genuinely more than one unit.
 *
 * Approved contract (assets/design-refs/tenant-admin/booking-screen/, owner 2026-09-08):
 * TABS, not floating pills. Two lines per tab — the name, and under it what the owner
 * needs to tell them apart: the capacity, and for the whole place the fact that it IS
 * the whole house (ADR-0114 made it the unit the others hang off).
 */
function unitSwitcher(booking: BookingEditorData, moduleId: string, lang = "hu"): string {
  // ADR-0257 open point (Elek FK-013): a presentation room or the hidden whole place kept a
  // calendar here although no booking can land on it. Only bookable units get a tab, and the
  // left-out ones are NAMED, so the owner does not look for a room that "disappeared".
  const tabUnits = booking.units.filter((u) => u.bookable !== false);
  const left = booking.units.filter((u) => u.bookable === false);
  // Let only as one → the left-out units are presentation rooms; otherwise it is the whole
  // place, which beside its rooms takes no request of its own (ADR-0256, ADR-0393).
  const wholeOnlySite = booking.units.some((u) => u.wholeOnly);
  const leftNames = esc(left.map((u) => u.name).join(", "));
  const leftNote = (margin: string): string =>
    left.length
      ? `<p class="adm-lead" style="margin:${margin}" data-cit-unit-nocal>${
          wholeOnlySite
            ? T(lang, "{names}: a házzal együtt foglalható, ezért nincs külön naptára.", { names: leftNames })
            : // ADR-0393: the whole place is booked by ticking every room — its nights are theirs.
              T(lang, "{names}: aki az egészet kéri, minden szobát kijelöl, ezért nincs külön naptára.", { names: leftNames })
        }</p>`
      : "";
  // ADR-0393: the whole house beside its rooms has no tab, but its calendar opens from a direct
  // link (an older booking or block on it) — say whose calendar this is, or the owner reads it
  // as one of the rooms'.
  const offTab = booking.units.find((u) => u.id === booking.unitId && !tabUnits.includes(u));
  const offTabNote = offTab
    ? `<p class="adm-lead" style="margin:0 0 8px" data-cit-unit-offtab>${T(lang, "Most ezt a naptárat látja: {name}. Itt az egész házra szóló régebbi foglalások és zárások kezelhetők; új foglalás a szobák naptárába érkezik.", { name: esc(offTab.name) })}</p>`
    : "";
  if (tabUnits.length < 2) {
    return left.length || offTabNote ? `<div class="adm-card unit-tabs-card">${offTabNote}${leftNote("0")}</div>` : "";
  }
  const tabs = tabUnits
    .map((u) => {
      const meta = [
        u.capacity ? T(lang, "{n} fő", { n: u.capacity }) : T(lang, "férőhely nincs megadva"),
        u.isWholeProperty ? T(lang, "az egész ház") : "",
      ]
        .filter(Boolean)
        .join(" · ");
      return (
        `<a href="/admin?tab=modulok&m=${encodeURIComponent(moduleId)}&e=${encodeURIComponent(u.id)}"` +
        `${u.id === booking.unitId ? ' aria-current="true"' : ""}>${esc(u.name)}` +
        `<small>${esc(meta)}</small></a>`
      );
    })
    .join("");
  return (
    `<div class="adm-card unit-tabs-card">` +
    // Elek 10-17 (Marika): "Mit ad ki?" stood twice on one screen (here and on the rooms
    // card below); this card picks a CALENDAR, and now says so.
    `<h3 class="unit-tabs__h">${T(lang, "Melyik szoba naptárát nézi?")}</h3>` +
    `<div class="unit-tabs" role="tablist">${tabs}</div>${offTabNote ? `<div style="margin-top:12px">${offTabNote}</div>` : ""}${leftNote("12px 0 0")}</div>`
  );
}

/** Add / rename / remove the bookable units. */
function unitsCard(booking: BookingEditorData, lang = "hu", nu?: NewUnitView): string {
  const multi = booking.units.length > 1;
  const wholeOnlySite = booking.units.some((u) => u.wholeOnly);
  const rows = booking.units
    .map((u) =>
      // ADR-0393 (Elek 10-17, Marika): the old whole-house unit beside the rooms stood here as
      // one more room with a capacity and a Mentés — under a sentence saying it has no
      // calendar. It is named for what it is now; only its removal is offered.
      multi && !wholeOnlySite && u.isWholeProperty && u.bookable === false
        ? // A form only for the delete control's formaction (it posts this row's id).
          `<form method="POST" action="/admin/units/delete" class="unit-row unit-row--whole" data-cit-unit-whole>` +
          `<input type="hidden" name="id" value="${esc(u.id)}">` +
          `<input type="hidden" name="back" value="${nu?.back ?? "booking"}">` +
          // deleteUnit refuses the whole house while two or more rooms remain — no delete
          // control (and no "törölheti") is offered there, so the row never promises a refusal.
          (u.representsWhole && booking.units.filter((x) => !x.representsWhole).length >= 2
            ? `<p class="adm-lead" style="margin:0"><b>${esc(u.name)}</b> — ${T(lang, "nem külön ajánlat: aki az egész házat kéri, minden szobát kijelöl. A régebbi foglalásai miatt marad meg, amíg több szobája van.")}</p>`
            : `<p class="adm-lead" style="margin:0"><b>${esc(u.name)}</b> — ${T(lang, "nem külön ajánlat: aki az egész házat kéri, minden szobát kijelöl. A régebbi foglalásai miatt maradt meg; ha már nincs rajta foglalás, törölheti.")}</p>` +
              unitDeleteControl(u, T(lang, "Törlés"), "citui-btn citui-btn--ghost unit-row__del", lang)) +
          `</form>`
        :
        `<form method="POST" action="/admin/units/save" class="unit-row">` +
        `<input type="hidden" name="id" value="${esc(u.id)}">` +
        // Elek 10-13 T-5: the save comes back to the screen the row is on — with ONE unit the
        // Szobák screen shows this card too, and a missing `back` sent the owner to booking.
        `<input type="hidden" name="back" value="${nu?.back ?? "booking"}">` +
        `<input class="citui-input unit-row__name" name="name" value="${esc(u.name)}" aria-label="${T(lang, "Szoba neve")}">` +
        `<span class="mcfg-suffix"><input class="citui-input unit-row__cap" name="capacity" type="number" ` +
        `inputmode="numeric" min="1" max="50" value="${u.capacity ?? ""}" aria-label="${T(lang, "Férőhely")}"><span>${T(lang, "fő")}</span></span>` +
        `<button class="citui-btn citui-btn--ghost" type="submit">${T(lang, "Mentés")}</button>` +
        // ADR-0232: every unit is deletable while another remains — the whole place too.
        (multi
          ? unitDeleteControl(u, T(lang, "Törlés"), "citui-btn citui-btn--ghost unit-row__del", lang)
          : "") +
        `</form>`,
    )
    .join("");

  return (
    `<div class="adm-card" id="mit-ad-ki">` +
    `<div class="adm-card__head"><span class="adm-ico">${ic("modules")}</span><h2>Mit ad ki?</h2></div>` +
    newUnitFlash(nu, lang) +
    `<p class="adm-lead">` +
    (multi
      ? T(lang, "Minden szobának külön naptára van, így külön telhet be.")
      : T(lang, "Ha nem egy egészet, hanem több szobát vagy apartmant ad ki, vegye fel őket külön — mindegyiknek saját naptára lesz.")) +
    `</p>` +
    // Approved plan room-add-B: the existing row(s) are LABELLED, so the two look-alike
    // forms can no longer be mistaken for each other (measured: the first night-run
    // attempt typed the new room into the existing one's fields).
    `<h3 class="unit-sec">${multi ? T(lang, "Meglévő szobái") : T(lang, "Meglévő szobája")}</h3>` +
    rows +
    newUnitForm(booking.units, nu, lang) +
    `</div>`
  );
}

/**
 * The owner's review inbox (ADR-0046). The e-mail is the primary door — this is the
 * second one, for an owner who is already logged in or wants to take something down
 * later. A published review can still be withdrawn: the page is theirs.
 */
function reviewsEditor(data: ReviewsEditorData, showGoogle: boolean, lang = "hu"): string {
  const numLocale = dateLocale(lang);
  // Approved contract: assets/design-refs/console/reviews-inbox/README.md.
  // The filled and the empty star are DIFFERENT glyphs and the count is written out,
  // so a 1-star review can never read as five — with or without colour.
  const stars = (n: number): string =>
    `<span class="rv-stars${n <= 2 ? " rv-stars--low" : ""}" role="img" data-rv-stars="${n}" ` +
    `aria-label="${esc(T(lang, "{n} csillag az 5-ből", { n }))}">` +
    `<span class="rv-stars__g" aria-hidden="true"><span class="on">${"★".repeat(n)}</span>` +
    `<span class="off">${"☆".repeat(5 - n)}</span></span>` +
    `<span class="rv-stars__n" aria-hidden="true">${n}/5</span></span>`;

  const row = (r: ReviewsEditorData["items"][number]): string => {
    const meta = [r.stayMonth, r.unitName].filter(Boolean).join(" · ");
    // Long words only get a toggle when there is something to unfold (≈3 lines).
    const long = r.body.length > 180;
    const tgl = `rvt_${esc(r.id)}`;
    // Both directions stay available whatever the current state: taking a published
    // review down must not require finding the original e-mail.
    const actions =
      `<form method="POST" action="/admin/review/decide" class="rv-row__acts">` +
      `<input type="hidden" name="id" value="${esc(r.id)}">` +
      (r.status !== "published"
        ? `<button class="citui-btn citui-btn--primary" type="submit" name="verdict" value="published">${T(lang, "Kiteszem")}</button>`
        : "") +
      (r.status !== "rejected"
        ? `<button class="citui-btn citui-btn--ghost" type="submit" name="verdict" value="rejected">` +
          (r.status === "published" ? T(lang, "Leveszem") : T(lang, "Nem teszem ki")) +
          `</button>`
        : "") +
      `</form>`;
    return (
      `<div class="rv-row" id="rv-${esc(r.id)}" data-rv="${esc(r.id)}" data-rating="${r.rating}">` +
      `<div class="rv-row__who"><strong>${esc(r.authorName)}</strong>` +
      (meta ? `<span class="rv-row__meta">${esc(meta)}</span>` : "") +
      `</div>` +
      stars(r.rating) +
      `<div class="rv-row__text">` +
      (long ? `<input type="checkbox" class="rv-row__tgl" id="${tgl}">` : "") +
      `<p class="rv-row__body${long ? " rv-row__body--clamp" : ""}">„${esc(r.body)}"</p>` +
      (long
        ? `<label class="rv-row__more" for="${tgl}"><span class="rv-more-open">${T(lang, "Teljes szöveg")}</span>` +
          `<span class="rv-more-close">${T(lang, "Kevesebb")}</span></label>`
        : "") +
      `</div>` +
      actions +
      `</div>`
    );
  };

  const groups: readonly [string, string, string][] = [
    ["pending", "wait", T(lang, "Döntésre vár")],
    ["published", "ok", T(lang, "Az oldalon")],
    ["rejected", "off", T(lang, "Nem került ki")],
  ];
  const waiting = data.items.filter((r) => r.status === "pending");
  const list = groups
    .map(([status, tone, label]) => {
      const rows = data.items.filter((r) => r.status === status);
      // The waiting group always shows (its zero is news); the others only when used.
      if (!rows.length && status !== "pending") return "";
      return (
        `<section class="rv-group rv-group--${tone}" data-rv-group="${status}">` +
        `<h3 class="rv-group__h">${label} <span class="n">${rows.length}</span></h3>` +
        `<div class="rv-group__rows">` +
        (rows.length
          ? rows.map(row).join("")
          : `<p class="rv-group__empty">${T(lang, "Nincs döntésre váró vélemény.")}</p>`) +
        `</div></section>`
      );
    })
    .join("");

  // What the last tap did, named — the owner should not have to find the row to check.
  const doneRow = data.done ? data.items.find((r) => r.id === data.done!.id) : undefined;
  const flash = doneRow
    ? `<p class="adm-saved rv-flash" role="status">${ic("check", 18)} <span>${
        data.done!.verdict === "published"
          ? T(lang, "{name} véleménye kikerült az oldalára.", { name: esc(doneRow.authorName) })
          : data.done!.verdict === "withdrawn"
            ? T(lang, "{name} véleményét levette az oldaláról.", { name: esc(doneRow.authorName) })
            : T(lang, "{name} véleménye nem kerül ki.", { name: esc(doneRow.authorName) })
      }</span></p>`
    : "";

  // A Google average is always on Google's five-point scale (scale absent = 5).
  const googleStars = data.google ? honestStars({ rating: { value: data.google.value } }) : 0;
  // The Google card mirrors the owner's toggle: with it off the number is REMOVED from
  // the page (tenant/editor.ts), so "this is on your page now" would be false.
  const googleCard = data.google
    ? `<div class="adm-card" data-rv-google="${showGoogle ? "on" : "off"}">` +
      `<div class="adm-card__head"><span class="adm-ico">${ic("star")}</span><h2>${T(lang, "Google-értékelés")}</h2></div>` +
      `<div class="rv-gr${showGoogle ? "" : " is-off"}"><span class="rv-gr__num">${data.google.value
        .toLocaleString(numLocale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</span>` +
      // The page's own rule (engine/rating.ts honestStars) — this row shows what the visitor sees.
      `<span class="rv-stars" role="img" aria-label="${esc(T(lang, "{n} csillag az oldalon", { n: googleStars }))}">` +
      `<span class="rv-stars__g" aria-hidden="true"><span class="on">${"★".repeat(googleStars)}</span></span></span>` +
      `<span class="rv-gr__cnt">${T(lang, "{n} értékelés a Google-on", { n: data.google.count })}</span></div>` +
      (showGoogle
        ? `<p class="rv-gr-state rv-gr-state--on">${ic("check", 16)}<span>${T(lang, "Ez látszik most az oldalán. A vendég rákattintva a Google-véleményekhez jut.")}</span></p>`
        : `<p class="rv-gr-state rv-gr-state--off">${ic("alert", 16)}<span>${T(lang, "Ez most nem látszik az oldalán: kikapcsolta lent, a Szabályok között („{label}”).", { label: T(lang, "A Google-értékelés csillagai az oldalon") })} ` +
          `<a href="#cfg_showGoogleRating">${T(lang, "Ugrás a kapcsolóhoz")}</a></span></p>`) +
      `<p class="citui-hint">${T(lang, "A vélemények SZÖVEGÉT a Google feltételei miatt nem másolhatjuk át az oldalára — csak az átlagot és a darabszámot mutathatjuk, ezért visz a kattintás a Google-re.")}</p>` +
      `<p style="margin:14px 0 0"><a class="citui-btn citui-btn--ghost" href="${esc(data.google.url)}" ` +
      `target="_blank" rel="noopener">${T(lang, "Megnézem, mit írnak a Google-on")}</a></p>` +
      `</div>`
    : "";

  return (
    googleCard +
    `<div class="adm-card rv-inbox" id="velemenyek">` +
    `<div class="adm-card__head"><span class="adm-ico">${ic("modules")}</span><h2>${T(lang, "Vendégvélemények")}</h2></div>` +
    flash +
    (data.items.length
      ? `<p class="adm-lead">${
          waiting.length
            ? T(lang, "{n} vélemény vár a döntésére.", { n: waiting.length })
            : T(lang, "Minden véleményről döntött.")
        }</p>` + list
      : `<p class="adm-lead">${T(lang, "Még nem érkezett vélemény. Az oldalán van egy űrlap, ahol a vendégek írhatnak — amint jön egy, e-mailt kap róla, és egy koppintással eldöntheti, kikerüljön-e.")}</p>`) +
    `</div>`
  );
}

/**
 * The portals the owner can connect by calendar link (ADR-0361 ⑤). Only portals whose
 * iCal export AND import is verified are NAMED (§B.17): Booking.com and Airbnb from
 * their official help, Szállás.hu from third-party guides. `provider` is the stored
 * `calendar_link.provider` value; `where` and `steps` are the portal's own menu path in the
 * TENANT's language (the portals localise their extranet to the host's account language —
 * owner, 2026-10-21), with the English labels in parentheses for hosts who run it in English.
 * Only VERIFIED labels are quoted as labels (§B.17): Airbnb's Hungarian path is from its own
 * help (airbnb.hu article 99); Booking's Hungarian tab names („Árak és elérhetőség”, „Naptár”)
 * are from its Hungarian partner help, its button names are NOT verified in Hungarian, so they
 * stay quoted in English.
 */
function syncPortals(lang: string): readonly {
  readonly provider: string;
  readonly where: string;
  readonly steps: readonly string[];
}[] {
  return [
    {
      provider: "Booking.com",
      where: T(lang, "Extranet › Árak és elérhetőség › Naptár › naptár-szinkronizálás (Rates & Availability › Sync calendars › Add calendar connection)"),
      steps: [
        T(lang, "Booking.com extranet: Árak és elérhetőség › Naptár › naptár-szinkronizálás (Rates & Availability › Sync calendars)."),
        T(lang, "Új naptárkapcsolat („Add calendar connection”) → illessze be a 2. lépés linkjét (így az itteni foglalások ott is lezárnak)."),
        T(lang, "A Booking megmutatja a saját naptár-linkjét („export”) → másolja ide, az 1. lépés mezőjébe."),
      ],
    },
    {
      provider: "Szállás.hu", // i18n-exempt: stored calendar_link.provider value + brand name
      where: "Admin › Árak és kapacitás › Naptár szinkron (iCal)", // i18n-exempt: the portal's own menu labels
      steps: [
        T(lang, "Szállás.hu admin: Árak és kapacitás › Naptár szinkron (iCal). Több szobánál előbb válassza ki a szobatípust."),
        T(lang, "„Naptár exportálása” → a kapott linket másolja ide, az 1. lépés mezőjébe."),
        T(lang, "„Naptár importálása” → illessze be a 2. lépés linkjét, és nevezze el (például „honlap”)."),
      ],
    },
    {
      provider: "Airbnb",
      where: T(lang, "Naptár › a hirdetés › Foglalhatóság › Naptárak bekötése › Csatlakozás egy másik webhelyhez (Calendar › Availability › Connect calendars › Connect to another website)"),
      steps: [
        T(lang, "Airbnb: Naptár › a hirdetés › Foglalhatóság › Naptárak bekötése (Calendar › Availability › Connect calendars)."),
        T(lang, "„Csatlakozás egy másik webhelyhez” (Connect to another website) → illessze be a 2. lépés linkjét, nevezze el, majd „Naptár hozzáadása”."),
        T(lang, "Ugyanott másolja ki az Airbnb-naptár hivatkozását (Export calendar), és illessze ide, az 1. lépés mezőjébe."),
      ],
    },
  ];
}

/** One portal = one card with the two steps (approved plan „portal-sync”, variant 1). */
function portalSyncCard(booking: BookingEditorData, lang: string, multi: boolean): string {
  const imported = booking.links.filter((l) => l.direction === "import");
  const only = booking.syncPortals;
  const portals = syncPortals(lang).filter((p) => !only || only.includes(p.provider));
  const known = new Set(portals.map((p) => p.provider));
  const unitField = `<input type="hidden" name="unit" value="${esc(booking.unitId)}">`;
  const loc = dateLocale(lang);
  const when = (d: Date | string): string => new Date(d).toLocaleString(loc, { timeZone: viewZone() });
  // A6: each portal gets its own address of our feed (it leaves out that portal's nights).
  const exportField = (provider: string): string => {
    const url = booking.exportUrls?.[provider] ?? booking.exportUrl;
    return url
      ? `<div class="psync__fld"><input class="citui-input" readonly value="${esc(url)}" onclick="this.select()">` +
          `<button class="citui-btn citui-btn--ghost" type="button" data-copy="${esc(url)}" ` +
          `onclick="navigator.clipboard&&navigator.clipboard.writeText(this.dataset.copy);this.textContent=this.dataset.done" ` +
          `data-done="${esc(T(lang, "Másolva"))}">${T(lang, "Másolás")}</button></div>`
      : "";
  };
  const unlinkForm = (id: string): string =>
    `<form id="unlink_${esc(id)}" method="POST" action="/admin/calendar-link/delete">` +
    `<input type="hidden" name="id" value="${esc(id)}">${unitField}</form>`;
  // A9: unlinking releases every night the link brought — a confirmation in place, the
  // same details/summary pattern as the room delete (Elek A-1), so it works without JS.
  const unlinkControl = (l: (typeof imported)[number], cls: string): string => {
    const n = l.lastDayCount ?? 0;
    return (
      `<details class="u-delx psync__unl"><summary class="${cls}">${T(lang, "Leválasztás")}</summary>` +
      `<div class="u-cf" role="group"><p class="u-cf__q">${esc(T(lang, "Leválasztja {art} {portal} naptárát?", { art: huArticleLower(l.provider), portal: l.provider }))}</p>` +
      `<p class="u-cf__c">${esc(
        n
          ? T(lang, "A portálról áthozott {n} foglalt nap felszabadul az Ön naptárában, és a vendégei foglalhatnak rájuk.", { n })
          : T(lang, "A portál foglalásai ezután nem jutnak át ide."),
      )}</p>` +
      `<div class="u-cf__row"><button class="citui-btn citui-btn--ghost" type="button" onclick="this.closest('details').open=false">${T(lang, "Mégsem")}</button>` +
      `<button class="citui-btn u-cf__yes" type="submit" form="unlink_${esc(l.id)}">${T(lang, "Igen, leválasztom")}</button></div></div></details>`
    );
  };
  const state = (l: (typeof imported)[number]): string => {
    const parts: string[] = [];
    if (l.lastError) {
      // A2: a human sentence, the time, and what still holds — never a bare HTTP code.
      parts.push(
        `<p class="psync__status psync__status--bad">${esc(
          T(lang, "Nem sikerült frissíteni ({date}): {err}", {
            date: l.lastSyncAt ? when(l.lastSyncAt) : "—",
            err: l.lastError,
          }),
        )}</p>`,
      );
      const kept =
        l.lastDayCount !== null && l.lastDayCount > 0
          ? T(lang, "A korábban áthozott {n} foglalt nap érvényben marad.", { n: l.lastDayCount })
          : "";
      const lastOk = l.lastOkAt
        ? T(lang, "Utoljára sikeresen frissült: {date}.", { date: when(l.lastOkAt) })
        : T(lang, "Ezzel a linkkel még egyszer sem sikerült frissíteni.");
      parts.push(`<p class="psync__status">${esc([kept, lastOk].filter(Boolean).join(" "))}</p>`);
      parts.push(
        `<p class="psync__status">${esc(T(lang, "Ha a portálon új linket kapott: válassza le ezt, és kösse össze az újjal. Ha egy napig nem javul, e-mailben is szólunk."))}</p>`,
      );
    } else {
      parts.push(
        `<p class="psync__status">` +
          (l.lastSyncAt
            ? esc(T(lang, "Összekötve · utoljára frissült: {date}", { date: when(l.lastSyncAt) })) +
              // A11: the card counts every future night — it says so; the month badge counts one month.
              (l.lastDayCount !== null ? esc(T(lang, " · a mai naptól összesen {n} foglalt napot hoztunk át", { n: l.lastDayCount })) : "")
            : esc(T(lang, "Még nem frissült"))) +
          `</p>`,
      );
    }
    // A4: an empty calendar after nights — lawful (all cancelled), but say it once.
    if (!l.lastError && l.emptiedFrom) {
      parts.push(
        `<p class="psync__status psync__status--warn">${esc(
          T(lang, "Figyelem: a portál most üres naptárat adott, ezért az eddig áthozott {n} foglalt nap felszabadult. Ha ott nem mondták le ezeket a foglalásokat, nézze meg a portál naptárát.", { n: l.emptiedFrom }),
        )}</p>`,
      );
    }
    // ADR-0371 (Szállás.hu trap): the portal's room picker jumps back to the first room, so
    // one room's link easily lands under two rooms. Said, never refused — a shared link can
    // be deliberate.
    const shared = booking.sharedLinks?.get(l.id) ?? [];
    if (shared.length) {
      parts.push(
        `<p class="psync__status psync__status--warn" data-shared-link>${esc(
          T(lang, "Figyelem: ugyanezt a linket másik szobánál is megadta ({rooms}). A portálon minden szobának saját naptár-linkje van; ha a portál szobaválasztója visszaugrott az első szobára, mindkét szobánál ugyanannak a foglalásai jelennek meg. Nézze meg a portálon, és ha kell, válassza le ezt, és kösse össze a szoba saját linkjével.", { rooms: shared.join(", ") }),
        )}</p>`,
      );
    }
    // A5: entries we could not read exactly — counted, with the details one tap away.
    // (stored already filtered to what matters to the owner — sync.ts ownerRelevantWarnings)
    const warns = l.lastWarnings ?? [];
    if (!l.lastError && warns.length) {
      parts.push(
        `<details class="psync__help psync__warn"><summary>${ic("alert", 16)}${esc(
          T(lang, "{n} bejegyzést nem tudtunk pontosan értelmezni", { n: warns.length }),
        )}</summary><p class="psync__note">${esc(
          T(lang, "Ezeket kihagytuk, vagy egy éjszakának vettük. Ha egy portálon látott foglalás itt hiányzik, ez lehet az oka."),
        )}</p>` +
          `<ol>${warns.slice(0, 12).map((w) => `<li>${esc(w)}</li>`).join("")}</ol></details>`,
      );
    }
    // K1: a night we already sold came in from the portal. Nothing was deleted.
    const clash = booking.conflicts?.get(l.id) ?? [];
    if (clash.length) {
      parts.push(
        `<div class="psync__clash" role="alert"><p class="psync__clash-t">${ic("alert", 16)}${esc(
          T(lang, "Ütközés: {art} {portal} olyan éjszakát jelez foglaltnak, amelyre Ön nálunk már elfogadott egy foglalást.", { art: huArticleLower(l.provider), portal: l.provider }),
        )}</p><ul>${clash
          .map((c) => `<li><b>${esc(huDay(c.day))}</b> — ${esc(c.guestName ?? T(lang, "elfogadott foglalás"))}</li>`)
          .join("")}</ul><p class="psync__note">${esc(
          T(lang, "Egyik foglalást sem töröltük. Döntse el, melyik vendéget tudja fogadni, és a másikkal a portálon vagy a Foglalásoknál rendezze."),
        )}</p></div>`,
      );
    }
    // K7: the short log — when it worked, when it did not.
    const runs = booking.runs?.get(l.id) ?? [];
    if (runs.length) {
      parts.push(
        `<details class="psync__help psync__log"><summary>${ic("clock", 16)}${esc(
          T(lang, "Szinkron-napló (utolsó {n} frissítés)", { n: runs.length }),
        )}</summary><ol>${runs
          .map(
            (r) =>
              `<li>${esc(when(r.at))} — ${esc(
                r.ok
                  ? T(lang, "rendben, {n} foglalt nap", { n: r.dayCount ?? 0 })
                  : T(lang, "hiba: {err}", { err: r.error ?? "—" }),
              )}</li>`,
          )
          .join("")}</ol></details>`,
      );
    }
    return parts.join("");
  };

  const cards = portals.map((p) => {
    const l = imported.find((x) => x.provider === p.provider);
    const pill = !l
      ? `<span class="psync__pill">${T(lang, "Nincs összekötve")}</span>`
      : l.lastError
        ? `<span class="psync__pill psync__pill--bad">${T(lang, "Hiba")}</span>`
        : `<span class="psync__pill psync__pill--ok">${T(lang, "Összekötve")}</span>`;
    const help =
      `<details class="psync__help"><summary>${ic("help", 16)}${T(lang, "Segítség: így köti össze lépésről lépésre")}</summary>` +
      `<ol>${p.steps.map((t) => `<li>${esc(t)}</li>`).join("")}</ol></details>`;
    const step1 =
      `<div class="psync__step"><p class="psync__t"><span class="psync__n">1</span>${T(lang, "Hozza ide a portál naptár-linkjét")}</p>` +
      `<p class="psync__where">${T(lang, "Hol találja:")} <code>${esc(p.where)}</code></p>` +
      (l
        ? `<div class="psync__fld psync__fld--wrap"><input class="citui-input" readonly value="${esc(l.url ?? "")}">` +
          unlinkControl(l, "citui-btn citui-btn--ghost") + `</div>` +
          unlinkForm(l.id)
        : `<form class="psync__fld" method="POST" action="/admin/calendar-link">${unitField}` +
          `<input type="hidden" name="provider" value="${esc(p.provider)}">` +
          `<input class="citui-input" name="url" type="url" inputmode="url" placeholder="https://…" required ` +
          `aria-label="${esc(T(lang, "{portal} naptár-linkje", { portal: p.provider }))}">` +
          `<button class="citui-btn citui-btn--primary" type="submit">${T(lang, "Összekötés")}</button></form>` +
          // A12: a link the server refused is answered HERE, in the card it was typed into.
          (booking.linkError && booking.linkError.provider === p.provider
            ? `<p class="psync__status psync__status--bad psync__fld-err" role="alert">${esc(booking.linkError.message)}</p>`
            : "")) +
      `</div>`;
    const step2 = booking.exportUrl
      ? `<div class="psync__step"><p class="psync__t"><span class="psync__n">2</span>${T(lang, "Ezt a linket adja meg a portálon")}</p>` +
        `<p class="psync__where">${T(lang, "Ugyanott, a naptár importálásánál — így az itteni foglalások ott is lezárnak.")}</p>` +
        exportField(p.provider) +
        `</div>`
      : "";
    return (
      `<div class="psync__card${l ? (l.lastError ? " psync__card--bad" : " psync__card--ok") : ""}">` +
      `<div class="psync__top">${ic("link", 16)}<strong>${esc(p.provider)}</strong>${pill}</div>` +
      help + step1 + step2 + (l ? state(l) : "") +
      `</div>`
    );
  }).join("");

  // Links saved before the per-portal cards (provider „Egyéb” or a free name) stay
  // visible and removable — a hidden link would keep blocking nights nobody can explain.
  const others = imported
    .filter((l) => !known.has(l.provider))
    .map(
      (l) =>
        `<div class="plink ${l.lastError ? "plink--bad" : "plink--ok"}">` +
        `<span class="adm-ico">${ic(l.lastError ? "alert" : "check", 18)}</span>` +
        `<span class="plink__txt"><strong>${esc(T(lang, "{provider} összekötve", { provider: l.provider }))}</strong>` +
        `<span>${esc(l.url ?? "")}</span></span>` +
        unlinkControl(l, "citui-btn citui-btn--ghost") +
        unlinkForm(l.id) +
        `</div>`,
    )
    .join("");

  return (
    // id: the sync-failure letter's button lands here (Elek 10-12 N2).
    `<div class="adm-card" id="portal-naptar">` +
    `<div class="adm-card__head"><span class="adm-ico">${ic("external")}</span><h2>${T(lang, "Hirdeti máshol is?")}</h2></div>` +
    `<p class="adm-lead">${esc(
      !only || only.includes("Szállás.hu") // i18n-exempt: portal brand name (calendarSyncPortals value)
        ? T(lang, "Ha {what} a Booking.com-on, a Szállás.hu-n vagy az Airbnb-n is fent van, kösse össze a naptárakat: ami ott foglalt, itt is lezár — és fordítva. Az árakat a portálon továbbra is ott állítja.", { what: multi ? T(lang, "ez a szoba") : T(lang, "a szállása") })
        : T(lang, "Ha {what} a Booking.com-on vagy az Airbnb-n is fent van, kösse össze a naptárakat: ami ott foglalt, itt is lezár — és fordítva. Az árakat a portálon továbbra is ott állítja.", { what: multi ? T(lang, "ez a szoba") : T(lang, "a szállása") }),
    )}</p>` +
    // The tutorial (video + steps with screenshots) — the most asked phone question (owner, 2026-11-03).
    portalGuide(lang, only) +
    `<div class="psync">${cards}</div>` +
    others +
    `<ul class="psync__limits">` +
    `<li>${T(lang, "Minden szobát külön kell összekötni — a portálokon is szobánként van naptár.")}</li>` +
    `<li>${T(lang, "A foglalt napok mennek át, az ár és a vendég adatai nem.")}</li>` +
    `<li>${T(lang, "Nem azonnali: mi óránként nézzük meg a portált, a Booking.com kétóránként a mi naptárunkat (ott „Import now” gombbal azonnal is frissíthető).")}</li>` +
    `<li>${T(lang, "Booking.com: a naptár-összekötés csak akkor érhető el, ha ott egy szobatípus egy szobát jelent, és nem használ channel managert.")}</li>` +
    `</ul>` +
    `</div>`
  );
}

/** Where the booking screen's guided card + advanced form go (ADR-0397, see moduleSettingsSection). */
const GUIDED_MARK = "<!--cit:guided-->";

function bookingEditor(
  moduleId: string,
  booking: BookingEditorData,
  lang = "hu",
  nu?: NewUnitView,
  hasRules = true,
): string {
  const mv = booking.month;
  const multi = booking.units.length > 1;
  const unitName = booking.units.find((u) => u.id === booking.unitId)?.name ?? "";
  // ADR-0397: three zones — the calendar, the portals, the rooms + settings — and their map.
  const toc: TocItem[] = [{ id: "cit-naptar", label: T(lang, "Mikor nem kiadó?") }];
  if (PORTAL_SYNC_UI) toc.push({ zone: T(lang, "Portálok") }, { id: "portal-naptar", label: T(lang, "Hirdeti máshol is?") });
  toc.push({ zone: T(lang, "Szobák és beállítások") }, { id: "mit-ad-ki", label: T(lang, "Mit ad ki?") }, { id: "beallitas", label: T(lang, "Foglalás beállítása") });
  if (hasRules) toc.push({ id: "halado", label: T(lang, "Haladó beállítások") });

  return (
    `<div class="adm-mcfg">` +
    tocNav(toc, lang) +
    `<div class="adm-mcfg__body"><div class="adm-zone">` +
    // Approved plan 2026-09-06: the requests moved to their OWN "Foglalások" tab
    // (badge, time order, overlap chooser). ONE place decides — this screen points
    // there instead of keeping a second, weaker inbox.
    (booking.requests.filter((r) => r.status === "pending").length
      ? `<div class="adm-card"><p class="adm-lead" style="margin:0">` +
        `${T(lang, "{n} foglalási kérés vár döntésre.", { n: booking.requests.filter((r) => r.status === "pending").length })} ` +
        `<a class="citui-btn citui-btn--primary" style="margin-left:10px" href="/admin?tab=foglalasok">${T(lang, "Foglalások megnyitása")}</a>` +
        `</p></div>`
      : "") +
    unitSwitcher(booking, moduleId, lang) +

    // ① the calendar of the selected unit — COLLAPSIBLE (owner, 2026-09-08), and
    // closed it still answers the question: how full is this month. <details> does
    // it with zero JS, same rule as the day cells.
    `<details class="adm-card cal-card" id="cit-naptar" open>` +
    `<summary class="cal-sum">` +
    `<span class="adm-ico">${ic("overview")}</span>` +
    `<span class="cal-sum__txt"><strong>${T(lang, "Mikor nem kiadó?")}${multi ? ` — ${esc(unitName)}` : ""}</strong>` +
    `<span>${esc(mv.label)}</span></span>` +
    `<span class="cal-sum__badge${mv.blockedCount === 0 ? " is-free" : ""}">${
      mv.blockedCount === 0
        ? T(lang, "minden nap kiadó")
        : T(lang, "{n} nap nem kiadó", { n: mv.blockedCount })
    }</span>` +
    `<span class="cal-sum__chev">${ic("chevron-down", 18)}</span>` +
    `</summary>` +
    `<p class="adm-lead">${T(lang, "Koppintson azokra a napokra, amikor nem tud vendéget fogadni. A sötét napokra a vendég nem tud foglalni.")}</p>` +
    `<form method="POST" action="/admin/availability">` +
    `<input type="hidden" name="month" value="${esc(mv.month)}">` +
    `<input type="hidden" name="unit" value="${esc(booking.unitId)}">` +
    `<div class="cal-two"><div class="cal-two__main">` +
    calendar(mv, moduleId, booking.unitId, lang) +
    `</div><div class="cal-two__side">` +
    calendarLegend(mv, lang) +
    `<div class="cal-save">` +
    `<span class="citui-hint" style="margin:0">${T(lang, "A foglalt napra koppintva látja, ki foglalta.")}</span>` +
    `<button class="citui-btn citui-btn--primary" type="submit">${T(lang, "Naptár mentése")}</button>` +
    `</div></div></div></form></details>` +
    `</div>` +

    // ② portal connections (ADR-0361; approved plan assets/design-refs/console/portal-sync, variant 1)
    (!PORTAL_SYNC_UI ? "" : `<div class="adm-zone"><h2 class="adm-zone__h">${T(lang, "Portálok")}</h2>${portalSyncCard(booking, lang, multi)}</div>`) +

    // ③ units + the guided setup and the advanced form (set in by moduleSettingsSection)
    `<div class="adm-zone"><h2 class="adm-zone__h">${T(lang, "Szobák és beállítások")}</h2>` +
    unitsCard(booking, lang, nu) +
    GUIDED_MARK +
    `</div></div></div>`
  );
}

export interface EditorPrice {
  readonly id: string;
  readonly label: string;
  readonly from: string | null;
  readonly to: string | null;
  readonly amount: number;
  readonly isBase: boolean;
  /** Minimum stay inside this period (ADR-0049); null → the module-wide minimum. */
  readonly minNights: number | null;
  /** 0072: year-bound window ('YYYY-MM-DD'); null = timeless / recurring. */
  readonly validFrom?: string | null;
  readonly validTo?: string | null;
  /** 0074: the recurring season this row is one YEAR's price of. */
  readonly parentId?: string | null;
}

export interface PricingEditorData {
  readonly units: EditorUnit[];
  /** unit id → its price rows (base first is not required; order is the owner's). */
  readonly prices: Record<string, EditorPrice[]>;
  readonly currency: string;
  /**
   * Is the booking module active? The per-period minimum and the "only in the
   * listed periods" switch act on the booking calendar alone; without it the guest
   * sends an enquiry the owner decides, so both would be switches that do nothing.
   * Required on purpose: a caller that forgets it must fail the type check.
   */
  readonly bookingActive: boolean;
  /**
   * Is the rooms module active? A module settings screen opens ONLY for an active
   * module (serveAdmin), so the "edit your rooms" button on top of this screen must
   * know where to send the owner: the rooms editor, or the Modulok tab to switch the
   * module on first (approved plan design-refs/console/pricing-rooms-link, 2026-09-25).
   * Required for the same reason as `bookingActive`.
   */
  readonly roomsActive: boolean;
  /**
   * Where the owner's prices show on the GUEST page (owner ruling 2026-09-28, approved
   * plan `design-refs/tenant-admin/price-where-2`). Built from the FINAL page data and
   * the renderer's own `siteShowsPriceTable()` — never re-derived here, so the sentence
   * cannot say something the page does not do. null = the site has no page data yet.
   */
  readonly siteView: PriceSiteView | null;
  /** ADR-0256 ③: units the guest never sees — no missing-price line on their card. */
  readonly guestHidden?: readonly string[];
  /** ADR-0257: rooms shown for PRESENTATION only (the place is let only as one) — the
   *  screen asks no price for them: no card, one sentence says why. */
  readonly presentationRooms?: readonly string[];
  /** 0074: the season open for editing (`?edit=`), the one just saved (`?sv=`), and
   *  the year card just saved or refused (`?ev=<seasonId>-<year>`). */
  readonly editSeason?: string | null;
  readonly savedSeason?: string | null;
  readonly yearFocus?: string | null;
  /** A refusal that belongs next to the edited season / year card, not on top. */
  readonly inlineErrors?: string[];
  /** Tests pin the day; the page uses the real one. */
  readonly today?: string;
  /**
   * ADR-0208 ⑥.2–⑥.4: unit id → how complete its price list is, from the ONE
   * predicate (`unitPriceStatus`) the overview to-do and the reminder also read.
   * Required: a card that cannot say "hiányos" would contradict the to-do row.
   */
  readonly status: Readonly<Record<string, UnitPriceStatus>>;
  /** ADR-0378: the "Ellátás" table — absent in old fixtures (then no table). */
  readonly meals?: MealsEditorView;
}

/** What the "Ellátás" table shows: the stored setting, or the owner's refused input. */
export interface MealsEditorView {
  readonly setting: MealsSetting | null;
  /** "Mi van még benne az árban?" — the booking module's `priceIncludes`, edited here. */
  readonly priceIncludes: string;
  /** After a refused save: the raw form, so nothing the owner typed is lost. */
  readonly form?: MealsFormEcho;
  readonly errors?: Readonly<Record<string, string>>;
  readonly saved?: boolean;
}

/** The raw "Ellátás" form, echoed back after a refused save. */
export interface MealsFormEcho {
  readonly base: string;
  readonly childAge: string;
  readonly plans: Readonly<Record<string, { on: boolean; price: string; per: string; child: string; desc: string }>>;
  readonly unitsOn: readonly string[];
  readonly includes: string;
}

/** "28 000" — grouped, no currency (the field shows the unit next to it). */
function grouped(n: number): string {
  // ADR-0452 (0138 tizedes szobaár): a fractional price keeps its two decimals ("45,50");
  // a whole one — every forint — is formatNumber exactly as before.
  if (Number.isInteger(n) || !Number.isFinite(n)) return formatNumber(n);
  const [, frac = "00"] = n.toFixed(2).split(".");
  return `${formatNumber(Math.trunc(n))},${frac}`;
}

/** "2027. 06. 15." — the admin's full-date spelling (the dated-base row uses it too). */
function isoNice(iso: string): string {
  return `${iso.slice(0, 4)}. ${iso.slice(5, 7)}. ${iso.slice(8, 10)}.`;
}

/**
 * The fields of a season — the add form and the edit form share them (approved plan
 * season-datepicker, assets/design-refs/tenant-admin/season-datepicker/): a label
 * ABOVE every field, and the days as plain month-day text fields that the script
 * (cit-season-editor.js) turns into two calendar buttons. Without the script the text
 * fields work as before, which is why the month-day hint stays for that case only.
 */
function seasonFields(
  key: string,
  lang: string,
  cur: string,
  bk: boolean,
  v: { label: string; from: string; to: string; amount: string; minNights: number | null },
  add?: { unit: string },
): string {
  return (
    `<div class="pn-wrap"><div class="pn-grid">` +
    `<div class="pn-f pn-name"><label class="pn-l" for="sn-${esc(key)}">${T(lang, "Időszak neve")}</label>` +
    `<input class="citui-input" id="sn-${esc(key)}" name="label" value="${esc(v.label)}" placeholder="${T(lang, "Pl. Holtszezon")}"></div>` +
    `<div class="pn-f pn-dates"><span class="pn-l">${T(lang, "Mettől meddig")}</span>` +
    `<span class="price-new__dates" data-sdates>` +
    `<input class="citui-input" name="from" value="${esc(v.from)}" placeholder="11-01" maxlength="7" aria-label="${T(lang, "Kezdet (hónap-nap)")}">` +
    `<span>–</span>` +
    `<input class="citui-input" name="to" value="${esc(v.to)}" placeholder="03-01" maxlength="7" aria-label="${T(lang, "Vég (hónap-nap)")}">` +
    `</span></div>` +
    `<label class="pn-f pn-amt"><span class="pn-l">${T(lang, "Ár / éjszaka")}</span><span class="mcfg-suffix">` +
    `<input class="citui-input" name="amount"${add ? ` type="number" min="0"${cur === "Ft" ? "" : ` step="any"`}` : ""} inputmode="${cur === "Ft" ? "numeric" : "decimal"}" value="${esc(v.amount)}" placeholder="0"><span>${esc(cur)}</span></span></label>` +
    // ADR-0049: the period carries its own minimum stay. Booking-only: without the
    // calendar nothing would ever ask for it.
    (bk
      ? `<label class="pn-f pn-min"><span class="pn-l">${T(lang, "Legalább")}</span><span class="mcfg-suffix">` +
        `<input class="citui-input" name="min_nights"${add ? ` type="number" min="1" max="60"` : ""} inputmode="numeric" value="${v.minNights ?? ""}" placeholder="—" ` +
        `aria-label="${T(lang, "Legrövidebb foglalás ebben az időszakban")}"><span>${T(lang, "éj")}</span></span></label>`
      : "") +
    (add ? `<button class="citui-btn citui-btn--primary pn-go" type="submit">${T(lang, "Hozzáadás")}</button>` : "") +
    `<div class="sdp-cal" data-scal hidden></div>` +
    (add ? `<div class="sdp-year pn-full" data-syear hidden></div>` : "") +
    `<div class="pn-full" data-sprev></div>` +
    `</div></div>`
  );
}

/**
 * One recurring season on the Árazás page — approved plan season-year-price (B·1):
 * the season row (move · Szerkesztés · Törlés) or its edit form, then the YEAR STRIP:
 * one card per year, the next card always peeking at the right edge, endless to the
 * right (the script appends years as the owner scrolls). A card holds ONE year's own
 * price; empty, the recurring price holds that year — nothing breaks without one.
 */
function seasonBlock(
  s: EditorPrice,
  index: number,
  count: number,
  rows: readonly EditorPrice[],
  data: PricingEditorData,
  cur: string,
  lang: string,
  today: string,
): string {
  const bk = data.bookingActive;
  const from = s.from!;
  const to = s.to!;
  const wraps = from > to;
  const children = new Map<number, EditorPrice>();
  for (const r of rows) if (r.parentId === s.id && r.validFrom) children.set(Number(r.validFrom.slice(0, 4)), r);
  const editing = data.editSeason === s.id;
  const focus = data.yearFocus?.startsWith(`${s.id}-`) ? Number(data.yearFocus.slice(s.id.length + 1)) : null;
  const inlineErr = (data.inlineErrors ?? []).map((e) => `<p class="s-err" role="alert">${esc(e)}</p>`).join("");

  let head: string;
  if (editing) {
    const kept = [...children.values()].map((c) => seasonRule.occurrence(c.from!, c.to!, Number(c.validFrom!.slice(0, 4))).label);
    head =
      `<form method="POST" action="/admin/prices/season/edit" class="s-edit" data-sedit="${esc(s.id)}">` +
      `<input type="hidden" name="id" value="${esc(s.id)}">` +
      seasonFields(s.id, lang, cur, bk, { label: s.label, from, to, amount: grouped(s.amount), minNights: s.minNights }) +
      (kept.length
        ? `<p class="citui-hint" style="margin:8px 0 0">${T(lang, "Az évre szóló árak ({years}) megmaradnak. Ahol nem adott meg saját napokat, ott az új napokra vonatkoznak.", { years: kept.join(", ") })}</p>`
        : "") +
      inlineErr +
      `<div class="s-btns"><button class="citui-btn citui-btn--primary" type="submit">${T(lang, "Mentés")}</button>` +
      `<a class="citui-btn citui-btn--ghost" href="/admin?tab=modulok&amp;m=pricing#s-${esc(s.id)}">${T(lang, "Mégse")}</a></div>` +
      `</form>`;
  } else {
    const move =
      count > 1
        ? `<form method="POST" action="/admin/prices/season/move" class="s-move">` +
          `<input type="hidden" name="id" value="${esc(s.id)}">` +
          `<button class="up" type="submit" name="dir" value="up"${index === 0 ? " disabled" : ""} aria-label="${T(lang, "Feljebb")}" title="${T(lang, "Feljebb")}">${ic("chevron-down", 16)}</button>` +
          `<button type="submit" name="dir" value="down"${index === count - 1 ? " disabled" : ""} aria-label="${T(lang, "Lejjebb")}" title="${T(lang, "Lejjebb")}">${ic("chevron-down", 16)}</button>` +
          `</form>`
        : "";
    head =
      `<div class="price-row">` +
      `<span class="price-row__txt"><strong>${esc(s.label)}</strong>` +
      // Elek A-3: the same "jún. 15." the picker and the Foglalások tab say, never "06-15".
      `<span>${esc(dayRange(`2000-${from}`, `2000-${to}`, lang))} · ${T(lang, "minden évben")}` +
      (wraps ? `<span class="wrap-tag">${T(lang, "átnyúlik az év végén")}</span>` : "") +
      `</span></span>` +
      `<span class="price-row__amt">${esc(grouped(s.amount))} ${esc(cur)}` +
      (bk && s.minNights ? `<em style="display:block;font-style:normal;font-size:.8rem;color:var(--citui-muted)">${T(lang, "min. {n} éj", { n: s.minNights })}</em>` : "") +
      `</span>` +
      `<span class="season-act">${move}` +
      `<a class="citui-btn citui-btn--ghost" data-sedit-link href="/admin?tab=modulok&amp;m=pricing&amp;edit=${esc(s.id)}#s-${esc(s.id)}">${T(lang, "Szerkesztés")}</a>` +
      `<form method="POST" action="/admin/prices/delete"><input type="hidden" name="id" value="${esc(s.id)}">` +
      `<button class="citui-btn citui-btn--ghost unit-row__del" type="submit">${T(lang, "Törlés")}</button></form>` +
      `</span></div>` +
      (data.savedSeason === s.id ? `<p class="s-flash">${T(lang, "Mentve.")}</p>` : "");
  }

  // The strip: from the first year not yet over, at least six cards, and always one
  // past the last year that has a price (and past the card just saved or refused).
  const first = seasonRule.firstOpenYear(from, to, today);
  const lastOwn = Math.max(first, ...children.keys(), focus ?? first);
  const n = Math.max(6, lastOwn - first + 2);
  const cells: string[] = [];
  for (let y = first; y < first + n; y++) {
    cells.push(yearCell(s, y, children.get(y) ?? null, focus === y ? data : null, cur, lang));
  }
  const firstLabel = seasonRule.occurrence(from, to, first).label;
  return (
    `<div class="season-block" id="s-${esc(s.id)}">` +
    head +
    `<div class="ys-head"><span class="ys-head__t" data-ys-t><b>${esc(firstLabel)}</b> · ${T(lang, "húzza oldalra a további évekért")}</span>` +
    `<button class="ys-arrow ys-arrow--l" type="button" data-ys-prev hidden aria-label="${T(lang, "Előző év")}">${ic("chevron-down", 18)}</button>` +
    `<button class="ys-arrow ys-arrow--r" type="button" data-ys-next hidden aria-label="${T(lang, "Következő év")}">${ic("chevron-down", 18)}</button></div>` +
    `<div class="ys-wrap"><div class="ys" data-strip data-sid="${esc(s.id)}" data-label="${esc(s.label)}" data-from="${esc(from)}" data-to="${esc(to)}" ` +
    `data-amount="${esc(grouped(s.amount))}" data-last="${first + n - 1}">` +
    cells.join("") +
    `<div class="ys-more" aria-hidden="true">${ic("chevron-down", 18)}</div>` +
    `</div></div>` +
    // approved plan season-datepicker ⑨: one year's own days on a real calendar
    `<div class="sdp-cal sdp-ycal" data-ycal hidden></div>` +
    `</div>`
  );
}

/** One year of the strip — a form of its own, so it works without the script too. */
function yearCell(
  s: EditorPrice,
  y: number,
  own: EditorPrice | null,
  focusData: PricingEditorData | null,
  cur: string,
  lang: string,
): string {
  const ownDays = !!own && (own.from !== s.from || own.to !== s.to);
  const o = seasonRule.occurrence(own?.from ?? s.from!, own?.to ?? s.to!, y);
  const errs = focusData?.inlineErrors ?? [];
  const saved = !!focusData && !errs.length;
  return (
    `<form method="POST" action="/admin/prices/year" class="ys-cell${own ? " is-own" : ""}" id="ev-${esc(s.id)}-${y}" data-y="${y}" data-ylabel="${esc(o.label)}">` +
    `<input type="hidden" name="season" value="${esc(s.id)}"><input type="hidden" name="year" value="${y}">` +
    `<div class="ys-cell__y">${esc(o.label)}<em>${own ? T(lang, "saját ár") : T(lang, "az ismétlődő ár")}</em></div>` +
    `<div class="ys-cell__d">${esc(isoNice(o.start))} – ${esc(isoNice(o.end))}${ownDays ? ` · ${T(lang, "saját napok")}` : ""}</div>` +
    `<span class="mcfg-suffix"><input class="citui-input" name="amount" inputmode="numeric" value="${own ? esc(grouped(own.amount)) : ""}" ` +
    `placeholder="${esc(grouped(s.amount))}" aria-label="${T(lang, "{season} {year} ára", { season: s.label, year: o.label })}"><span>${esc(cur)}</span></span>` +
    `<details class="ys-days"><summary>${ownDays ? T(lang, "Napok módosítása") : T(lang, "Más napokon ebben az évben")}</summary>` +
    `<div class="ys-days__in"><input class="citui-input" name="from" value="${esc(own?.from ?? s.from)}" maxlength="7" aria-label="${T(lang, "Kezdet ebben az évben")}">` +
    `<span>–</span><input class="citui-input" name="to" value="${esc(own?.to ?? s.to)}" maxlength="7" aria-label="${T(lang, "Vég ebben az évben")}"></div></details>` +
    `<div class="ys-cell__act"><button class="citui-btn citui-btn--primary" type="submit">${T(lang, "Mentés")}</button>` +
    (own ? `<button class="citui-btn citui-btn--ghost" type="submit" name="op" value="clear">${T(lang, "Vissza az ismétlődőre")}</button>` : "") +
    `</div>` +
    errs.map((e) => `<p class="s-err" role="alert">${esc(e)}</p>`).join("") +
    (saved
      ? `<p class="s-flash">${
          own
            ? T(lang, "Mentve — {season} {year}: {amount}. A honlap frissül.", { season: s.label, year: o.label, amount: `${grouped(own.amount)} ${cur}` })
            : T(lang, "Mentve — {year}: az ismétlődő ár érvényes ({amount}).", { year: o.label, amount: `${grouped(s.amount)} ${cur}` })
        }</p>`
      : "") +
    `</form>`
  );
}

/** One recurring season of the place, for the name list (any unit). */
interface SeasonName {
  readonly label: string;
  readonly from: string;
  readonly to: string;
  readonly unit: string;
  readonly unitName: string;
}

/**
 * The client side of the season editor: cit-season-editor.js (date pickers, name
 * list, year calendar — approved plan season-datepicker). Read once at start, like
 * SEASON_JS; its words are the `L` strings below, wrapped in T() here.
 */
const SEASON_EDITOR_JS = readFileSync(new URL("../../assets/runtime/cit-season-editor.js", import.meta.url), "utf8");

/**
 * The strip and the live previews. Plain ES5, like the other editors' scripts. The
 * season rule (cit-season.cjs) rides along INLINE, so the preview names and dates a
 * year, and normalises "11.01", exactly as the server will store it. `today` is the
 * editor's day (tests pin it), so the preview's "Legközelebb" names the same year the
 * server's strip starts with.
 */
function seasonEditorScript(lang: string, today: string, names: readonly SeasonName[]): string {
  const L = {
    drag: T(lang, "húzza oldalra a további évekért"),
    rec: T(lang, "az ismétlődő ár"),
    otherDays: T(lang, "Más napokon ebben az évben"),
    save: T(lang, "Mentés"),
    priceOf: T(lang, "{season} {year} ára"),
    startY: T(lang, "Kezdet ebben az évben"),
    endY: T(lang, "Vég ebben az évben"),
    wrapRange: T(lang, "{from} – a következő év {to}"),
    nextEx: T(lang, "Legközelebb: {example}"),
    overlap: T(lang, "Átfed ezzel: {name} ({range}). A közös napokon a listán feljebb álló időszak ára számít: {winner}."),
    thisNew: T(lang, "ez az időszak (az új)"),
    thisOne: T(lang, "ez az időszak"),
    // approved plan season-datepicker (cit-season-editor.js)
    start: T(lang, "Kezdete"),
    end: T(lang, "Vége"),
    pickStart: T(lang, "Válassza ki a kezdő napot"),
    pickEnd: T(lang, "Most a záró napot"),
    pickEndAfter: T(lang, "Most a záró napot ({from} után)"),
    prevMonth: T(lang, "Előző hónap"),
    nextMonth: T(lang, "Következő hónap"),
    done: T(lang, "Kész"),
    othersKey: T(lang, "másik időszak napjai ({names})"),
    endMissing: T(lang, "A záró nap még hiányzik."),
    needDays: T(lang, "Válassza ki a kezdő és a záró napot."),
    every: T(lang, "Minden évben {range}"),
    wraps: T(lang, "átnyúlik az év végén"),
    yearLbl: T(lang, "Az év, egy pillantásra"),
    newOne: T(lang, "az új időszak"),
    usedNames: T(lang, "Eddig használt nevek"),
    hereNames: T(lang, "Ennél a szobánál már van"),
    editAbove: T(lang, "fent szerkeszthető"),
    took: T(lang, "A napokat átvettük ({unit}): {range}"),
    tookHint: T(lang, "Ha ennél a szobánál más, kattintson a dátumra."),
    nearExact: T(lang, "Ez a név már szerepel {name} alakban. Egységesen írjuk?"),
    nearSimilar: T(lang, "Hasonló név már van: {name}. Erre gondolt?"),
    nearHere: T(lang, "Ennél a szobánál már van {name} időszak — a fenti listán szerkesztheti."),
    goThere: T(lang, "Ugrás oda"),
    yearTitle: T(lang, "{season} {year} — saját napok"),
    days: T(lang, "{n} nap"),
    recDays: T(lang, "Ismétlődő napok ebben az évben: {range}"),
    onlyThisYear: T(lang, "Ez csak erre az évre szól, a többi év nem változik."),
    cancel: T(lang, "Mégse"),
    saveDays: T(lang, "Napok mentése"),
  };
  return (
    `<script type="application/json" data-season-l>${jsonForScript({ lang, L, today })}</script>` +
    `<script type="application/json" data-season-names>${jsonForScript(names)}</script>` +
    `<script>${SEASON_JS}</script>` +
    `<script>(function(){` +
    `var D=JSON.parse(document.querySelector("[data-season-l]").textContent),L=D.L,S=window.CitSeason;if(!S)return;` +
    `function nice(i){return i.slice(0,4)+". "+i.slice(5,7)+". "+i.slice(8,10)+"."}` +
    `function esc(x){return String(x).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/"/g,"&quot;")}` +
    `function sub(t,o){return t.replace(/\\{(\\w+)\\}/g,function(m,k){return o[k]!=null?o[k]:m})}` +
    // ── year strips ──
    `function cell(st,y){var o=S.occurrence(st.dataset.from,st.dataset.to,y),sid=st.dataset.sid;` +
    `return '<form method="POST" action="/admin/prices/year" class="ys-cell" id="ev-'+esc(sid)+'-'+y+'" data-y="'+y+'" data-ylabel="'+esc(o.label)+'">'` +
    `+'<input type="hidden" name="season" value="'+esc(sid)+'"><input type="hidden" name="year" value="'+y+'">'` +
    `+'<div class="ys-cell__y">'+esc(o.label)+'<em>'+esc(L.rec)+'</em></div>'` +
    `+'<div class="ys-cell__d">'+nice(o.start)+' – '+nice(o.end)+'</div>'` +
    `+'<span class="mcfg-suffix"><input class="citui-input" name="amount" inputmode="numeric" value="" placeholder="'+esc(st.dataset.amount)+'" aria-label="'+esc(sub(L.priceOf,{season:st.dataset.label,year:o.label}))+'"><span>'+esc(st.dataset.cur||"")+'</span></span>'` +
    `+'<details class="ys-days"><summary>'+esc(L.otherDays)+'</summary><div class="ys-days__in"><input class="citui-input" name="from" value="'+esc(st.dataset.from)+'" maxlength="7" aria-label="'+esc(L.startY)+'"><span>–</span><input class="citui-input" name="to" value="'+esc(st.dataset.to)+'" maxlength="7" aria-label="'+esc(L.endY)+'"></div></details>'` +
    `+'<div class="ys-cell__act"><button class="citui-btn citui-btn--primary" type="submit">'+esc(L.save)+'</button></div></form>'}` +
    `function sync(st){var b=st.closest(".season-block"),cs=st.querySelectorAll(".ys-cell"),left=st.scrollLeft,f=cs[0];` +
    `for(var i=0;i<cs.length;i++){if(cs[i].offsetLeft-st.offsetLeft+cs[i].offsetWidth/2>left){f=cs[i];break}}` +
    `var t=b.querySelector("[data-ys-t]");if(t&&f)t.innerHTML="<b>"+esc(f.dataset.ylabel)+"</b> · "+esc(L.drag);` +
    `var p=b.querySelector("[data-ys-prev]");if(p)p.disabled=left<4;` +
    `if(left+st.clientWidth>st.scrollWidth-260){var more=st.querySelector(".ys-more"),last=+st.dataset.last,h="";` +
    `for(var y=last+1;y<=last+4;y++)h+=cell(st,y);more.insertAdjacentHTML("beforebegin",h);st.dataset.last=last+4}}` +
    `document.querySelectorAll("[data-strip]").forEach(function(st){` +
    `var cur=st.querySelector(".mcfg-suffix span");if(cur)st.dataset.cur=cur.textContent;` +
    `var b=st.closest(".season-block");["prev","next"].forEach(function(k){var a=b.querySelector("[data-ys-"+k+"]");a.hidden=false;` +
    `a.addEventListener("click",function(){var c=st.querySelector(".ys-cell");st.scrollBy({left:(k==="next"?1:-1)*(c.offsetWidth+10),behavior:"smooth"})})});` +
    `st.addEventListener("scroll",function(){sync(st)},{passive:true});sync(st)});` +
    // a mail link or a save lands on #ev-<season>-<year>: bring that card into view
    `var h=location.hash.slice(1),el=h&&h.indexOf("ev-")===0?document.getElementById(h):null;` +
    `if(el){var st=el.closest("[data-strip]");st.scrollLeft=el.offsetLeft-st.offsetLeft-2;el.scrollIntoView({block:"center"});` +
    // ⛔ The browser's own jump to the #fragment runs AFTER this script and resets focus to
    // <body> (measured) — so the cursor goes in once the page has loaded.
    `if(!/[?&]saved=1/.test(location.search)){var inp=el.querySelector('input[name="amount"]');` +
    `if(inp){var go=function(){setTimeout(function(){el.scrollIntoView({block:"center"});inp.focus({preventScroll:true})},0)};if(document.readyState==="complete")go();else window.addEventListener("load",go)}}sync(st)}` +
    `})();</script>` +
    // the pickers, the name list, the year calendar (approved plan season-datepicker)
    `<script>${SEASON_EDITOR_JS}</script>`
  );
}

/**
 * ADR-0208 ⑥.2 — approved plan price-on-request, variant A: the "nem adok meg alapárat"
 * box under the base field, and ONE state line saying where the unit stands.
 *
 * The box is off while a timeless base exists: with it every night is priced, so the
 * decision would mean nothing (and saving a base clears it — see setBasePrice). It
 * saves on toggle, like the seasonal switch below; <noscript> keeps a button.
 * ⛔ "hetente emlékeztetjük" is a PROMISE on this screen: the weekly reminder
 * (priceGap.ts) reads the same status, so the sentence and the mail cannot drift.
 */
function priceDecision(
  u: EditorUnit,
  hasBase: boolean,
  hasSeasons: boolean,
  status: UnitPriceStatus,
  lang: string,
  /** The page shows NO price for this room anywhere (siteView.nowhere). */
  nowhere = false,
  /** ADR-0256 ③: the guest never sees this unit — a missing price is no gap. */
  hidden = false,
): string {
  const box =
    `<form method="POST" action="/admin/prices/request">` +
    `<input type="hidden" name="unit" value="${esc(u.id)}">` +
    `<label class="pr-decl${hasBase ? " is-off" : ""}">` +
    `<input type="checkbox" name="on" value="1"${u.priceOnRequest && !hasBase ? " checked" : ""}` +
    `${hasBase ? " disabled" : ""} onchange="this.form.submit()">` +
    `<span><strong>${T(lang, "Nem adok meg alapárat — ahol nincs ár, egyedi ajánlatot küldök")}</strong>` +
    `<span>${
      hasBase
        ? T(lang, "Alapárral minden éjszakának van ára — ehhez előbb törölje az alapárat.")
        : T(lang, "A vendég ilyenkor árajánlatot kér, és Ön a rendszerből válaszol.")
    }</span></span></label>` +
    `<noscript><button class="citui-btn citui-btn--ghost" type="submit">${T(lang, "Mentés")}</button></noscript>` +
    `</form>`;
  const line = hidden
    ? ""
    : status === "on_request"
      ? `<p class="mcfg-empty mcfg-empty--said" data-price-state="on_request">${ic("check", 16)}<span>` +
        `<strong>${T(lang, "Kimondva: nem ad meg alapárat.")}</strong> ` +
        (hasSeasons
          ? T(lang, "Az időszaki árak érvényesek, a többi éjszakára a vendég árajánlatot kér.")
          : T(lang, "A vendég árajánlatot kér, és Ön a rendszerből válaszol.")) +
        ` ${T(lang, "Emlékeztetőt erről a szobáról nem küldünk.")}</span></p>`
      : status === "none" || status === "partial"
        ? `<p class="mcfg-empty" data-price-state="${status}">${ic("alert", 16)}<span>` +
          `<strong>${status === "none" ? T(lang, "Nincs ára.") : T(lang, "Az év egy részére nincs ára.")}</strong> ` +
          // Approved plan price-where-2: said HERE too, so the owner need not scroll up.
          (status === "none" && nowhere
            ? `<b data-cit-price-nowhere>${T(lang, "A honlapon a szobakártyáján nem lesz ár, és az ártáblázatban sem szerepel.")}</b> `
            : "") +
          (status === "none"
            ? T(lang, "A vendég nem lát árat, és árajánlatot kér.")
            : T(lang, "Ott a vendég nem lát árat, és árajánlatot kér.")) +
          ` ${T(lang, "Adjon meg alapárat, vagy jelölje be, hogy nem ad meg. Amíg egyik sincs, hetente emlékeztetjük.")}</span></p>`
        : "";
  return box + (line ? `<div style="margin:0 0 18px">${line}</div>` : "");
}

/**
 * Prices, one card per unit. The owner prices a ROOM, so the screen is organised by
 * room and never asks them to think in a season × unit matrix — a grid is unusable
 * on a phone and unreadable to someone who has never met one.
 * Seasons are recurring MONTH-DAY, so a high season is entered once and holds every
 * year; making them re-enter it each January would guarantee stale prices.
 */
/**
 * „Hol látják a vendégek az árait?" — approved plan price-where-2 (owner, 2026-09-28).
 *
 * The owner pays for the Árak module and, with base prices only, finds no price table on
 * the page: ADR-0059 §2 leaves it out because the room cards already carry the same
 * numbers. The RULE stays; this box is the missing information. Every sentence is chosen
 * by the renderer's own answer (`siteView`), so it says what the page does.
 */
function priceWhereBox(v: PriceSiteView | null, lang: string): string {
  if (!v) return "";
  const cards = v.cards.length
    ? `<div class="pr-where__cards">` +
      v.cards.map((c) => `<span>${esc(c.name)} <b>${esc(c.price)}</b></span>`).join("") +
      `</div>`
    : "";
  const missing = v.unpriced.length
    ? `<p class="pr-where__miss">${ic("alert", 16)}<span>${T(lang, "Ár nélkül:")} ` +
      v.unpriced.map((u) => `<a href="#ar-${esc(u.id)}">${esc(u.name)}</a>`).join(", ") +
      ` — ${T(lang, "a kártyáján nem lesz ár, a vendég árajánlatot kér.")}</span></p>`
    : "";
  let body: string;
  if (v.table) {
    const why =
      v.tableBecause.seasons && v.tableBecause.note
        ? T(lang, " — mert van időszaki ára, és megjegyzést írt az árakhoz.")
        : v.tableBecause.seasons
          ? T(lang, " — mert van időszaki ára.")
          : v.tableBecause.note
            ? T(lang, " — mert megjegyzést írt az árakhoz.")
            : ".";
    body = v.cards.length
      ? `<p>${T(lang, "A honlapján az árai két helyen látszanak: a szobakártyákon, és egy külön ártáblázatban is")}${why}</p>` +
        cards +
        missing
      : `<p>${T(lang, "A honlapján az árai egy külön ártáblázatban látszanak")}${why}</p>` + missing;
  } else if (v.cards.length) {
    body =
      `<p>${T(lang, "Most a szobakártyákon — ezekkel az árakkal:")}</p>` +
      cards +
      missing +
      `<p>${T(lang, "Külön ártáblázat ezért nem jelenik meg — ugyanezeket a számokat mutatná még egyszer, egy képernyővel lejjebb.")}</p>` +
      `<p>${T(lang, "Az ártáblázat magától megjelenik, amint")}</p><ul>` +
      `<li>${T(lang, "bármelyik szobához időszaki árat ad meg (lent, az „Időszaki árak” résznél), vagy")}</li>` +
      `<li>${T(lang, "kitölti a „Megjegyzés az árakhoz” mezőt (a lap alján).")}</li></ul>`;
  } else {
    body = `<p>${T(lang, "Még egyetlen ára sem látszik a honlapján — adja meg lent az alapárakat.")}</p>` + missing;
  }
  return (
    `<div class="pr-where" id="hol-latjak" data-cit-price-where="${v.table ? "table" : "cards"}">` +
    `<p class="pr-where__t">${ic("preview", 16)}${T(lang, "Hol látják a vendégek az árait?")}</p>` +
    body +
    `</div>`
  );
}

/** Where the generic rules form goes on a screen whose editor lays out zones (ADR-0397). */
const RULES_MARK = "<!--cit:rules-->";

export type TocItem = { readonly id: string; readonly label: string } | { readonly zone: string };

/** The sticky table of contents (ADR-0397): chips under the top bar on a phone, a rail on a wide screen. */
export function tocNav(items: readonly TocItem[], lang: string): string {
  return (
    `<nav class="adm-toc" data-cit-toc aria-label="${esc(T(lang, "Ezen a lapon"))}">` +
    `<p class="adm-toc__t">${T(lang, "Ezen a lapon")}</p><ol>` +
    items
      .map((it) =>
        "zone" in it
          ? `<li class="adm-toc__z">${esc(it.zone)}</li>`
          : `<li><a href="#${esc(it.id)}">${esc(it.label)}</a></li>`,
      )
      .join("") +
    `</ol></nav>`
  );
}

/** Scroll-spy for the table of contents: the section in view is marked, on the list and on itself. */
export function tocScript(): string {
  return (
    `<script>(function(){var n=document.querySelector("[data-cit-toc]");if(!n)return;` +
    `var as=[].slice.call(n.querySelectorAll("a[href^='#']")),ts=as.map(function(a){return document.getElementById(a.getAttribute("href").slice(1))}),cur=null;` +
    `function spy(){var y=window.scrollY+120,best=null,bd=1e9;ts.forEach(function(t){if(!t)return;var r=t.getBoundingClientRect(),top=r.top+window.scrollY,d=Math.abs(top-y);if(top<=y+r.height&&d<bd){bd=d;best=t}});` +
    `if(!best)best=ts[0];if(window.innerHeight+window.scrollY>=document.documentElement.scrollHeight-2)best=ts[ts.length-1];if(best===cur)return;cur=best;` +
    `ts.forEach(function(t,i){if(t)t.classList.toggle("is-current",t===best);as[i].classList.toggle("is-current",t===best)});}` +
    `window.addEventListener("scroll",spy,{passive:true});window.addEventListener("resize",spy);spy();})();</script>`
  );
}

/** One line under a room's title: the base price and how many seasons it has (ADR-0397). */
function roomSummary(base: number | null, seasons: number, cur: string, lang: string): string {
  const b = base !== null ? T(lang, "Alapár {amount} {cur}", { amount: grouped(base), cur: esc(cur) }) : T(lang, "Még nincs alapár");
  return `${b} · ${T(lang, "{n} időszak", { n: seasons })}`;
}

function pricingEditor(data: PricingEditorData, lang = "hu"): string {
  // ⛔ Was `=== "EUR" ? "€" : "Ft"`, i.e. ANY other currency printed as forint.
  const cur = currencySign(data.currency);
  const bk = data.bookingActive;
  // ADR-0257 (owner: „szobák nem kérnek árát"): a presentation room gets no price card.
  const shown = new Set(data.presentationRooms ?? []);
  // ADR-0393: beside its rooms the whole house is no offer of its own — no price card for it
  // (the guest ticks every room); it is priced only when the place is let only as one.
  const offered = new Set(
    guestUnits(
      data.units.map((u) => ({ ...u, representsWhole: !!u.representsWhole, isWholeProperty: !!u.isWholeProperty })),
    ).map((u) => u.id),
  );
  const priced = data.units.filter((u) => !shown.has(u.id) && offered.has(u.id));
  const cards = priced
    .map((u) => {
      // 0072: a lapsed dated row can never price a night again — it is not shown
      // (the maintenance tick removes it). The "Alapár" field is the TIMELESS base
      // only; a dated base from the offer page is its own row below, with its dates,
      // so saving the field can neither overwrite it nor hide it.
      const today = data.today ?? viewToday(); // the accommodation's today (ADR-0290)
      const rows = (data.prices[u.id] ?? []).filter((r) => !r.validTo || r.validTo >= today);
      const base = rows.find((r) => r.isBase && !r.validFrom);
      // 0074: a year price hangs under its season (parentId); only RECURRING seasons
      // are rows of their own. A year-bound season without a parent cannot be made
      // from this screen, but is still listed (with its dates) rather than hidden.
      const seasons = rows.filter((r) => !r.isBase && !r.parentId && !r.validFrom);
      const looseYearSeasons = rows.filter((r) => !r.isBase && !r.parentId && r.validFrom);
      const datedBases = rows.filter((r) => r.isBase && r.validFrom && r.validTo);
      const datedRows = datedBases
        .map(
          (b) =>
            `<div class="price-row">` +
            `<span class="price-row__txt"><strong>${T(lang, "Alapár, dátummal")}</strong>` +
            `<span>${esc(isoNice(b.validFrom!))} – ${esc(isoNice(b.validTo!))}</span></span>` +
            `<span class="price-row__amt">${esc(grouped(b.amount))} ${esc(cur)}</span>` +
            `<form method="POST" action="/admin/prices/delete">` +
            `<input type="hidden" name="id" value="${esc(b.id)}">` +
            `<button class="citui-btn citui-btn--ghost unit-row__del" type="submit">${T(lang, "Törlés")}</button>` +
            `</form></div>`,
        )
        .join("");

      const seasonRows = seasons.length || looseYearSeasons.length
        ? seasons.map((sn, i) => seasonBlock(sn, i, seasons.length, rows, data, cur, lang, today)).join("") +
          looseYearSeasons
            .map(
              (sn) =>
                `<div class="price-row"><span class="price-row__txt"><strong>${esc(sn.label)}</strong>` +
                `<span>${esc(isoNice(sn.validFrom!))} – ${esc(isoNice(sn.validTo!))}</span></span>` +
                `<span class="price-row__amt">${esc(grouped(sn.amount))} ${esc(cur)}</span>` +
                `<form method="POST" action="/admin/prices/delete"><input type="hidden" name="id" value="${esc(sn.id)}">` +
                `<button class="citui-btn citui-btn--ghost unit-row__del" type="submit">${T(lang, "Törlés")}</button></form></div>`,
            )
            .join("")
        : `<p class="citui-hint" style="margin:6px 0 12px">${T(lang, "Nincs külön időszaki ár — mindig az alapár érvényes.")}</p>`;

      return (
        `<div class="adm-card adm-card--sec" id="ar-${esc(u.id)}" data-seasons="${esc(JSON.stringify(seasons.map((x) => ({ id: x.id, label: x.label, from: x.from, to: x.to }))))}">` +
        `<div class="adm-card__head"><span class="adm-ico">${ic("pricing")}</span>` +
        `<h2>${esc(u.name)}</h2>` +
        // ADR-0397: one line of the current values under the title (what the owner scans for).
        `<span class="adm-card__sum">${roomSummary(base?.amount ?? null, seasons.length, cur, lang)}</span></div>` +
        // ① base price — the first tonal block; its title says „Alapár", so the field's own
        // label is left to screen readers (a sighted owner would read the word twice).
        `<div class="adm-blk"><h3 class="adm-blk__h">${T(lang, "Alapár")}</h3>` +
        `<form method="POST" action="/admin/prices/base" class="unit-row" style="border-bottom:0">` +
        `<input type="hidden" name="unit" value="${esc(u.id)}">` +
        `<label class="citui-label" style="flex:1;min-width:150px"><span class="adm-vh">${T(lang, "Alapár")}</span>` +
        `<span class="mcfg-suffix" style="margin-top:5px">` +
        `<input class="citui-input" name="amount" type="number" inputmode="${cur === "Ft" ? "numeric" : "decimal"}" min="0"${cur === "Ft" ? "" : ` step="any"`} ` +
        `value="${base ? base.amount : ""}" placeholder="0"><span>${esc(cur)}</span></span></label>` +
        `<button class="citui-btn citui-btn--ghost" type="submit">${T(lang, "Mentés")}</button>` +
        `</form>` +
        `<p class="citui-hint" style="margin:0 0 14px">${T(lang, "Ez érvényes, amikor egyik időszak sem.")}</p>` +
        // ADR-0257: let only as one, the rooms have no price to add up — no hint.

        priceDecision(
          u,
          Boolean(base),
          seasons.length > 0,
          data.status[u.id] ?? "none",
          lang,
          Boolean(data.siteView?.nowhere.includes(u.id)),
          Boolean(data.guestHidden?.includes(u.id)),
        ) +
        (datedRows
          ? datedRows +
            `<p class="citui-hint" style="margin:6px 0 18px">${T(lang, "A dátumos alapár az árajánlatból került ide: csak a kért éjszakákra szól, ahol nincs időszaki ár, és a tartózkodás után magától lekerül.")}</p>`
          : "") +
        `</div>` +
        // ② seasons — the second tonal block (the „csak a felsorolt időszakokban" switch is its last row)
        `<div class="adm-blk"><h3 class="mcfg-sub">${T(lang, "Időszaki árak")}</h3>` +
        `<p class="citui-hint" style="margin:0 0 6px">${T(lang, "Egy időszakot elég egyszer megadni: minden évben ugyanazokon a napokon érvényes. Egy adott évre az alatta lévő évsávon adhat más árat vagy más napokat.")}</p>` +
        seasonRows +
        `<form method="POST" action="/admin/prices/season" class="price-new" data-sadd>` +
        `<input type="hidden" name="unit" value="${esc(u.id)}">` +
        seasonFields(`new-${u.id}`, lang, cur, bk, { label: "", from: "", to: "", amount: "", minNights: null }, { unit: u.id }) +
        `</form>` +
        // Only without the script: with it, the days are picked on a calendar and the
        // sentence under the fields says what they mean (approved plan ④).
        `<p class="citui-hint" data-sdp-nojs style="margin-top:10px">${T(lang, "A dátumot hónap-nap alakban kérjük (11-01). Ha a vége korábbi, mint az eleje (11-01 – 03-01), az időszak átnyúlik az év végén. Minden évben ugyanígy érvényes.")}</p>` +
        (bk
          ? `<p class="citui-hint" style="margin-top:10px">${T(lang, "A „Legalább … éj” mező nem kötelező. Üresen hagyva az Online foglalás modulban beállított legrövidebb foglalás érvényes.")}</p>`
          : "") +
        // ③ is this unit let all year, or only in the listed periods? Booking-only,
        // like the minimum: without booking the switch would flip and change nothing,
        // so it is not offered — one line says what booking would add (approved plan B).
        (bk
          ? `<form method="POST" action="/admin/units/seasonal" class="mcfg-row" style="margin-top:16px">` +
            `<input type="hidden" name="unit" value="${esc(u.id)}">` +
            `<span class="mcfg-row__txt"><strong>${T(lang, "Csak a felsorolt időszakokban adom ki")}</strong>` +
            `<span>${T(lang, "Bekapcsolva a többi napot a vendég nem is tudja kiválasztani. Kikapcsolva egész évben foglalható.")}</span></span>` +
            `<label class="adm-switch"><input type="checkbox" name="seasonal_only" value="1"` +
            `${u.seasonalOnly ? " checked" : ""} onchange="this.form.submit()" ` +
            `aria-label="${T(lang, "Csak a felsorolt időszakokban adom ki")}">` +
            `<span class="tr"></span><span class="th"></span></label>` +
            `<noscript><button class="citui-btn citui-btn--ghost" type="submit">${T(lang, "Mentés")}</button></noscript>` +
            `</form>`
          : `<p class="citui-hint mcfg-bkline" data-cit-booking-only style="margin-top:16px">` +
            `<span class="adm-ico" style="vertical-align:middle">${ic("bookings")}</span> ` +
            `${T(lang, "Online foglalással azt is megadhatja, hogy csak ezekben az időszakokban adja ki, és időszakonként hány éjszaka a minimum.")} ` +
            `<br><a href="/admin?tab=modulok">${T(lang, "Online foglalás")} ›</a></p>`) +
        `</div></div>`
      );
    })
    .join("");

  // Approved plan B (design-refs/console/pricing-rooms-link, 2026-09-25): the note
  // keeps its sentence and gains a secondary button — the owner who wants to price
  // ROOMS rather than the whole property must add them first, and this screen had
  // no way there. A module screen opens only for an ACTIVE module (serveAdmin), so
  // without the rooms module the button goes to the Modulok tab to switch it on.
  const roomsHref = data.roomsActive ? "/admin?tab=modulok&m=rooms" : "/admin?tab=modulok";
  const roomsLabel = data.roomsActive
    ? T(lang, "Szobák, apartmanok szerkesztése")
    : T(lang, "Szobák modul bekapcsolása");

  const note =
    `<p class="mcfg-note mcfg-note--act"><span>` +
    // ADR-0257: let only as one, the price is the HOUSE's — "per room" would contradict the note below.
    (shown.size
      ? T(lang, "A házat csak egyben adja ki: árat csak az egész házra kérünk.")
      : `${T(lang, "Az árat szobánként adja meg — a vendég is így látja majd.")} ` +
        (data.units.length > 1
      ? T(lang, "Minden szobának/apartmannak saját ára lehet.")
      : T(lang, "Ha több szobát ad ki külön, előbb vegye fel őket a „Szobák, apartmanok” modulnál."))) +
    `</span>` +
    `<a class="citui-btn citui-btn--ghost citui-btn--sm" data-cit-rooms-link href="${roomsHref}">${roomsLabel}</a>` +
    `</p>`;

  // ADR-0397 (approved plan tenant-admin/szakasz-hierarchia, „E"): the screen is three ZONES —
  // the intro box, the rooms side by side on a wide screen, and what holds for the whole
  // place (meals + rules) — with a sticky table of contents grouped the same way.
  const zoneRooms = shown.size ? T(lang, "Az egész ház ára") : T(lang, "Szobánkénti árak");
  const zoneAll = T(lang, "Az egész szállásra");
  const toc: TocItem[] = [];
  if (data.siteView) toc.push({ id: "hol-latjak", label: T(lang, "Hol látják a vendégek?") });
  toc.push({ zone: zoneRooms });
  for (const u of priced) toc.push({ id: `ar-${u.id}`, label: u.name });
  toc.push({ zone: zoneAll });
  if (data.meals) toc.push({ id: "ellatas", label: T(lang, "Ellátás") });
  toc.push({ id: "szabalyok", label: T(lang, "Szabályok") });

  return (
    note +
    `<div class="adm-mcfg">` +
    tocNav(toc, lang) +
    `<div class="adm-mcfg__body">` +
    (data.siteView ? `<div class="adm-zone adm-zone--intro">${priceWhereBox(data.siteView, lang)}</div>` : "") +
    `<div class="adm-zone"><h2 class="adm-zone__h">${esc(zoneRooms)}` +
    (shown.size ? "" : `<span class="adm-zone__n">${T(lang, "{n} szoba", { n: priced.length })}</span>`) +
    `</h2><div class="adm-zone__grid">${cards}</div></div>` +
    `<div class="adm-zone"><h2 class="adm-zone__h">${esc(zoneAll)}</h2>` +
    (data.meals ? mealsCard(data.meals, priced, cur, lang) : "") +
    RULES_MARK +
    `</div>` +
    (shown.size
      ? `<p class="mcfg-note" data-cit-presentation-note>${T(lang, "A házat csak egyben adja ki, ezért árat csak az egész házra kérünk. A {n} szoba csak bemutatásra van: a vendég képpel és felszereltséggel látja őket, de külön nem foglalhatja — áruk nem kell.", { n: shown.size })}</p>`
      : "") +
    `</div></div>` +
    tocScript() +
    seasonEditorScript(
      lang,
      data.today ?? viewToday(),
      data.units.flatMap((u) =>
        (data.prices[u.id] ?? [])
          .filter((r) => !r.isBase && !r.parentId && !r.validFrom && r.from && r.to && r.label)
          .map((r) => ({ label: r.label, from: r.from!, to: r.to!, unit: u.id, unitName: u.name })),
      ),
    )
  );
}

/**
 * ADR-0378 — the "Ellátás" table (approved plan tenant-admin/ellatas, variant B). What the
 * base price includes, which richer plans a guest may add for a surcharge (per person or
 * per room, optional child price), which rooms offer meals, and "Mi van még benne az
 * árban?". One form, one POST (/admin/prices/meals); the rule lives in src/tenant/meals.ts.
 * No JS: every row is shown and the server ignores the rows at or below the base.
 */
/** The words for a meal-form error code (src/tenant/meals.ts) — unknown code → generic. */
function mealErrText(lang: string, code: string): string {
  switch (code) {
    case "base": return T(lang, "Válassza ki, mit tartalmaz az alapár.");
    case "empty": return T(lang, "Adja meg a felárat, vagy vegye ki a pipát.");
    case "num": return T(lang, "Csak egész számot írjon, például 3 500.");
    case "big": return T(lang, "Ez túl nagy összeg — ellenőrizze a nullákat.");
    case "pos": return T(lang, "A felár legyen több nullánál — ami ingyenes, azt jelölje az alapárban.");
    case "childOver": return T(lang, "A gyerekár nem lehet több a felnőtt-árnál.");
    case "age": return T(lang, "Egy életkort írjon 1 és 17 között, például 12.");
    case "ageMissing": return T(lang, "Adja meg, hány éves korig számít valaki gyermeknek.");
    default: return T(lang, "Ellenőrizze ezt a mezőt.");
  }
}

function mealsCard(v: MealsEditorView, units: readonly EditorUnit[], cur: string, lang: string): string {
  const st = v.setting;
  const grp = (n: number | null) => (n === null ? "" : grouped(n));
  const f: MealsFormEcho = v.form ?? {
    base: st?.base ?? "none",
    childAge: st?.childAge != null ? String(st.childAge) : "",
    plans: Object.fromEntries(
      MEAL_PLAN_IDS.map((id) => {
        const p = st?.plans[id];
        return [id, { on: p?.on ?? false, price: grp(p?.price ?? null), per: p?.per ?? "person", child: grp(p?.child ?? null), desc: p?.desc ?? "" }];
      }),
    ),
    unitsOn: units.filter((u) => !(st?.off ?? []).includes(u.id)).map((u) => u.id),
    includes: v.priceIncludes,
  };
  const err = v.errors ?? {};
  const b = Math.max(0, MEAL_PLAN_IDS.indexOf(f.base as MealPlanId));
  const name = (id: MealPlanId) => mealPlanLabel(lang, id);
  const ferr = (k: string) => (err[k] ? `<p class="ml-ferr">${esc(mealErrText(lang, err[k]!))}</p>` : "");
  const money = (n: string, val: string, bad: boolean) =>
    `<span class="mcfg-suffix"><input class="citui-input${bad ? " is-bad" : ""}" name="${n}" inputmode="numeric" ` +
    `value="${esc(val)}" placeholder="0"><span>${esc(cur)}</span></span>`;
  const rows = MEAL_PLAN_IDS.map((id, i) => {
    const p = f.plans[id] ?? { on: false, price: "", per: "person", child: "", desc: "" };
    const hidden = i < b ? " hidden" : "";
    const isBase = i === b;
    const desc =
      id === "none"
        ? ""
        : `<details class="ml-desc"${p.desc ? " open" : ""}><summary>${T(lang, "Mit tartalmaz?")}</summary>` +
          `<textarea class="citui-input" name="desc_${id}" maxlength="200" placeholder="${esc(T(lang, "Például: reggeli és vacsora, italok nélkül"))}">${esc(p.desc)}</textarea></details>`;
    if (isBase) {
      return (
        `<tr data-ml-row="${id}" data-ml-i="${i}"${hidden}>` +
        `<td data-l="${esc(T(lang, "Ellátás"))}"><span class="ml-name">${name(id)}</span></td>` +
        `<td colspan="${MEAL_CHILD_PRICING ? 3 : 2}" data-ml-cells><span class="ml-tag">${T(lang, "az alapár része")}</span></td>` +
        `<td>${desc}</td></tr>`
      );
    }
    return (
      `<tr data-ml-row="${id}" data-ml-i="${i}" class="${p.on ? "" : "is-off"}"${hidden}>` +
      `<td data-l="${esc(T(lang, "Ellátás"))}"><label class="ml-name"><input type="checkbox" name="on_${id}" value="1"${p.on ? " checked" : ""}>${name(id)}</label></td>` +
      `<td class="ml-c" data-l="${esc(T(lang, "Felár"))}">${money(`price_${id}`, p.price, Boolean(err[`price:${id}`]))}${ferr(`price:${id}`)}</td>` +
      `<td class="ml-c" data-l="${esc(T(lang, "Mire"))}"><select class="citui-input" name="per_${id}">` +
      `<option value="person"${p.per !== "room" ? " selected" : ""}>${T(lang, "fő / éj")}</option>` +
      `<option value="room"${p.per === "room" ? " selected" : ""}>${T(lang, "szoba / éj")}</option></select></td>` +
      (MEAL_CHILD_PRICING
        ? `<td class="ml-c" data-l="${esc(T(lang, "Gyermeknek"))}" data-ml-child${p.per === "room" ? " hidden" : ""}>${money(`child_${id}`, p.child, Boolean(err[`child:${id}`]))}${ferr(`child:${id}`)}</td>`
        : "") +
      `<td>${desc}</td></tr>`
    );
  }).join("");
  const anyErr = Object.keys(err).length > 0;
  return (
    `<div class="adm-card adm-card--sec ml" id="ellatas">` +
    `<div class="adm-card__head"><span class="adm-ico">${ic("pricing")}</span><h2>${T(lang, "Ellátás")}</h2></div>` +
    `<p class="adm-lead">${T(lang, "Reggeli, félpanzió, teljes panzió — mit tartalmaz az ár, és mi kérhető felárral. Minden szobára ugyanez érvényes, kivéve, amelyiket alul kiveszi.")}</p>` +
    (v.saved ? `<p class="s-flash" role="status" style="margin:0 0 12px">${T(lang, "Elmentve — a honlapon és a foglalásnál már így látszik.")}</p>` : "") +
    (anyErr ? `<div class="mcfg-err" role="alert">${T(lang, "Javítsa a pirossal jelölt mezőt — semmi nem mentődött.")}</div>` : "") +
    `<form method="POST" action="/admin/prices/meals" data-ml-form>` +
    // ADR-0397: every question of the form is one tonal block.
    `<div class="adm-blk"><h3 class="mcfg-sub">${T(lang, "Mit tartalmaz az alapár?")}</h3>` +
    `<p class="citui-hint" style="margin:0 0 10px">${T(lang, "A szobák árai (fent) ezzel az ellátással értendők. Ami ennél több, azt felárral kínálhatja.")}</p>` +
    `<div class="ml-base" role="radiogroup">` +
    MEAL_PLAN_IDS.map((id) => `<label><input type="radio" name="base" value="${id}"${f.base === id ? " checked" : ""}>${name(id)}</label>`).join("") +
    `</div>${ferr("base")}</div>` +
    `<div class="adm-blk"><h3 class="mcfg-sub">${T(lang, "Választható ellátás")}</h3>` +
    `<p class="citui-hint" style="margin:0 0 10px">${T(lang, "Pipálja be, amit kínál, és adja meg a felárát.")}</p>` +
    `<table class="ml-tbl"><thead><tr><th>${T(lang, "Ellátás")}</th><th>${T(lang, "Felár")}</th><th>${T(lang, "Mire")}</th>` +
    (MEAL_CHILD_PRICING ? `<th>${T(lang, "Gyermeknek")}</th>` : "") +
    `<th></th></tr></thead><tbody>${rows}</tbody></table></div>` +
    (MEAL_CHILD_PRICING
      ? `<div class="adm-blk"><h3 class="mcfg-sub">${T(lang, "Gyerekár")}</h3>` +
        `<p class="ml-age">${T(lang, "Gyermeknek számít")} <input class="citui-input${err.childAge ? " is-bad" : ""}" name="childAge" inputmode="numeric" value="${esc(f.childAge)}"> ${T(lang, "éves korig.")}</p>` +
        ferr("childAge") +
        `<p class="citui-hint" style="margin:6px 0 0">${T(lang, "Ahol a gyerekár üres, ott a gyermek is felnőtt-árat fizet. A 0 azt jelenti: ingyenes.")}</p></div>`
      : "") +
    (units.length > 1
      ? `<div class="adm-blk"><h3 class="mcfg-sub">${T(lang, "Mely szobákhoz kérhető ellátás?")}</h3>` +
        `<p class="citui-hint" style="margin:0 0 10px">${T(lang, "Ahol kiveszi, ott a vendég nem lát ellátás-választást.")}</p>` +
        `<div class="ml-units">` +
        units.map((u) => `<label><input type="checkbox" name="unit" value="${esc(u.id)}"${f.unitsOn.includes(u.id) ? " checked" : ""}>${esc(u.name)}</label>`).join("") +
        `</div></div>`
      : units.map((u) => `<input type="hidden" name="unit" value="${esc(u.id)}">`).join("")) +
    `<div class="adm-blk"><h3 class="mcfg-sub">${T(lang, "Mi van még benne az árban?")}</h3>` +
    `<p class="citui-hint" style="margin:0 0 10px">${T(lang, "Pl. „takarítás, ágynemű, törölköző”. A vendég a szobáknál és a foglalásnál is olvassa, a tételes ár alatt. Üresen hagyva ez a sor elmarad.")}</p>` +
    `<textarea class="citui-input" name="includes" maxlength="200">${esc(f.includes)}</textarea></div>` +
    `<div style="margin-top:18px"><button class="citui-btn citui-btn--primary" type="submit">${T(lang, "Mentés")}</button></div>` +
    `</form>` +
    // Progressive: the base hides the rows below it and turns its own row into "az alapár része";
    // the tick dims a row. Without JS the server's rendering stands and the POST ignores those rows.
    `<script>(function(){var f=document.querySelector("[data-ml-form]");if(!f)return;` +
    `var tag=${jsonForScript(T(lang, "az alapár része"))};` +
    `function sync(){var c=f.querySelector("input[name=base]:checked");var b=c?["none","bb","hb","fb"].indexOf(c.value):0;` +
    `f.querySelectorAll("[data-ml-row]").forEach(function(r){var i=+r.getAttribute("data-ml-i");r.hidden=i<b;` +
    `var on=r.querySelector("input[type=checkbox]");if(on)r.classList.toggle("is-off",!on.checked&&i!==b);` +
    `var cells=r.querySelectorAll("td.ml-c");var t=r.querySelector("[data-ml-tag]");` +
    `if(i===b&&cells.length){cells.forEach(function(c){c.hidden=true});if(on)on.hidden=true;if(!t){t=document.createElement("span");t.className="ml-tag";t.setAttribute("data-ml-tag","");t.textContent=tag;r.children[0].appendChild(document.createTextNode(" "));r.children[0].appendChild(t);}}` +
    `else{cells.forEach(function(c){c.hidden=false});if(on)on.hidden=false;if(t){t.remove();}}` +
    // A child price only counts per person — on a "szoba / éj" row the field would do nothing.
    `var per=r.querySelector("select[name^=per_]"),kid=r.querySelector("[data-ml-child]");if(per&&kid&&i!==b)kid.hidden=per.value==="room";});}` +
    `f.addEventListener("change",sync);sync();})();</script>` +
    `</div>`
  );
}

/**
 * The rooms screen's top note, with the way BACK to the pricing screen — the mirror
 * of the pricing screen's rooms button (approved plan B, design-refs/console/
 * pricing-rooms-link; the mirror by owner exception, 2026-09-25). Same rule: a module
 * screen opens only for an ACTIVE module, so without the pricing module the button
 * goes to the Modulok tab. `newUnit` carries the pricing state the server already
 * resolves for this screen (tenantHasModule = active in the tenant's module list);
 * a caller without it (a bare fixture) gets the note without the button — never a
 * button that claims a state nobody measured.
 */
function roomsNote(lang: string, nu: NewUnitView | undefined): string {
  const text = T(lang, "Ezek jelennek meg az oldalán. Ugyanezeket a szobákat használja a foglalás és az árazás is, tehát elég egy helyen karbantartani.");
  if (!nu) return `<p class="mcfg-note">${text}</p>`;
  const href = nu.pricingActive ? "/admin?tab=modulok&m=pricing" : "/admin?tab=modulok";
  const label = nu.pricingActive ? T(lang, "Árak, szezonok szerkesztése") : T(lang, "Árak modul bekapcsolása");
  return (
    `<p class="mcfg-note mcfg-note--act"><span>${text}</span>` +
    `<a class="citui-btn citui-btn--ghost citui-btn--sm" data-cit-pricing-link href="${href}">${label}</a></p>`
  );
}

export interface ModuleSettingsOpts {
  readonly values: ModuleConfigValues;
  /** ADR-0241 — Térkép module: the shared address + pin card rides on this screen too. */
  readonly place?: ContactView;
  readonly errors?: string[];
  readonly canRestore?: boolean;
  readonly booking?: BookingEditorData;
  /** Units for the rooms editor (the same site_unit rows booking uses). */
  readonly units?: EditorUnit[];
  readonly pricing?: PricingEditorData;
  readonly priceMonthly?: number;
  /** ADR-0450: ISO 4217 of priceMonthly (the tenant's region); absent = the home region's. */
  readonly priceCurrency?: string;
  /** Invoice months per year on an ANNUAL subscription (12 − free months, today
   *  10); 0 on a monthly account. Approved contract: a price shown to the owner
   *  is shown in the period he is actually billed in — the Modulok tab chips and
   *  this screen must not disagree (design-refs/console/modules-annual-pricing/). */
  readonly annualMult?: number;
  /** Guest reviews awaiting or past the owner's verdict (ADR-0046). */
  readonly reviews?: ReviewsEditorData;
  /** The weekly program recommender's picker (`poi`, approved contract B). */
  readonly programs?: ProgramsEditorData;
  /** The shared photo library, so a ROOM CARD can assign pictures without
   *  sending the owner to the Fotók tab (approved plan B, 2026-08-25). */
  readonly photoLibrary?: readonly PhotoEdit[];
  /** Rooms screen: state of the amenities module for the per-unit picker
   *  (owner decision 2026-08-26: unit amenities need rooms AND amenities). */
  readonly unitAmenities?: UnitAmenityContext;
  /** ADR-0198 — which room is open, on which tab, and what the last action did.
   *  A POST round trip carries these back, so a star-click does not dump the owner
   *  on the first tab of a closed editor. */
  readonly roomsView?: RoomsView;
  /** ADR-0208 ⑥.3 — the new-unit row asks for a price when pricing is on, and the
   *  flash after a save says where the new unit stands (approved plan price-on-request ②). */
  readonly newUnit?: NewUnitView;
  /** ADR-0067: the site's own language — the settings screens render in it. */
  readonly lang?: string;
  /** ISO 4217 of the site's room prices (siteCurrency) — money units on the generic form
   *  (tourist tax) read it; absent = the forint wording a Hungarian site always had. */
  readonly siteCurrency?: string;
  /** The lodging country's calendar-sync portals (TenantModuleView.syncPortals); absent = catalog wording. */
  readonly syncPortals?: readonly string[];
}

export interface ReviewsEditorData {
  readonly items: readonly {
    id: string;
    authorName: string;
    rating: number;
    body: string;
    stayMonth: string | null;
    unitName: string | null;
    status: string;
    verified: boolean;
    token: string;
  }[];
  /** The Google badge currently on the page, if any — shown so the owner can see
   *  what the visitor sees rather than having to trust the toggle. */
  readonly google?: { value: number; count: number; url: string } | null;
  /** The owner's last tap on this screen (PRG round trip), so the page can name it. */
  readonly done?: { id: string; verdict: "published" | "rejected" | "withdrawn" } | null;
}

/**
 * The weekly program recommender's picker (`poi`). APPROVED CONTRACT:
 * assets/design-refs/console/programajanlo/README.md — every "KÖT" line there is
 * behaviour this editor owes, and the guard (scripts/programs-editor-check.mts)
 * runs the README's measured list against THIS screen.
 */
export interface ProgramsEditorData {
  /** ok · no_location (the lead has no coordinates → no circle) · not_gathered
   *  (the first weekly run has not reached this tenant's settlements yet). */
  readonly state: "ok" | "no_location" | "not_gathered";
  readonly pool: readonly {
    id: string;
    start: string;
    end: string | null;
    name: string;
    settlement: string;
    /** null = "Helyben" (the tenant's own settlement). */
    distanceKm: number | null;
    sourceUrl: string;
    sourceHost: string;
  }[];
  /** The stored choice, in the stored order (contract ③). Ids whose program has
   *  expired are already filtered out by the caller — they fell off by themselves.
   *  An `own` entry is the owner's own program (ADR-0238) with its resolved place. */
  readonly picks: readonly (
    | { id: string; title?: string }
    | { id: string; own: OwnProgram; settlement: string; distanceKm: number | null; away: boolean }
  )[];
  /** ADR-0238: "date" (default) keeps the list in date order; "manual" = the arrows. */
  readonly order?: "date" | "manual";
  /** The tenant's own settlement — the "Helyben (…)" choice of the own-program card. */
  readonly ownSettlement?: string;
  /** The circle's settlements with their distance — the "Máshol" suggestions. */
  readonly places?: readonly { name: string; km: number | null }[];
  /** Budapest today (ISO) — the card's date rules count from it. */
  readonly today?: string;
  readonly saved?: boolean;
}

/** Contract ②: at most this many programs go on the page. */
export const PROGRAMS_MAX = 10;

function programsEditor(data: ProgramsEditorData, lang = "hu"): string {
  const j = (v: unknown): string => jsonForScript(v);
  const head =
    `<div class="adm-card__head"><span class="adm-ico">${ic("bookings")}</span>` +
    `<h2>${T(lang, "Automata heti programajánló")}</h2></div>`;
  if (data.state === "no_location") {
    const msg = T(lang, "Nem ismerjük a szállás pontos helyét, ezért nem tudjuk, melyik környék programjait gyűjtsük. Írjon nekünk, és beállítjuk.");
    return `<div class="adm-card">${head}<p class="adm-lead">${msg}</p></div>`;
  }
  // Approved plan programajanlo-gyujtes A (owner, 2026-09-28): while the first gathering
  // runs, the picker is ALREADY the picker — the "Javasolt" column says what is happening
  // and when, and the owner can add own programs, which go on the page at once. When the
  // programs arrive nothing moves: the column fills.
  const gathering = data.state === "not_gathered";
  const place = data.ownSettlement ?? "";
  const gathBox =
    `<div class="pa-gath" data-pa-gathering>` +
    `<div class="pa-gath__h">${ic("clock", 18)}${T(lang, "Gyűjtjük a programokat")}<span class="pa-dots" aria-hidden="true"><i></i><i></i><i></i></span></div>` +
    `<p>${
      place
        ? T(lang, "Most gyűjtjük {place} és a környéke programjait. <b>Körülbelül egy órán belül</b> itt lesznek, és akkor választhat közülük.", { place: esc(place) })
        : T(lang, "Most gyűjtjük a környéke programjait. <b>Körülbelül egy órán belül</b> itt lesznek, és akkor választhat közülük.")
    }</p>` +
    `<p>${T(lang, "<b>Addig is felvehet saját programot</b> — a saját rendezvényét, vagy amiről Ön tud. Az már most kikerül a honlapjára.")}</p>` +
    `</div>`;
  // Every owner-facing string is born here, through T(), and handed to the client
  // as data — the i18n guard reads the T() argument, a client literal would escape it.
  const L = {
    here: T(lang, "Helyben"),
    km: T(lang, "{n} km"),
    add: T(lang, "Felveszem"),
    remove: T(lang, "Leveszem"),
    up: T(lang, "Feljebb"),
    down: T(lang, "Lejjebb"),
    edit: T(lang, "átírom"),
    done: T(lang, "kész"),
    programs: T(lang, "{n} program"),
    emptyPool: T(lang, "Minden javasolt programot felvett."),
    autoFill: T(lang, "A szabad {n} helyre automatikusan a legközelebbi programok kerülnek, amíg Ön nem választ."),
    noneThisWeek: T(lang, "Ezen a héten nem találtunk programot a környékén. Hétfő reggel újra keresünk."),
    emptySel: T(lang, "Még nincs kiválasztva program. Vegyen fel a javasoltak közül — legfeljebb 10-et."),
    // approved plan programajanlo-gyujtes A
    gathering: T(lang, "gyűjtés alatt"),
    emptySelGath: T(lang, "Még nincs saját programja. A javasolt programok a gyűjtés után jönnek."),
    guestAfter: T(lang, "Mentés után a honlapján megjelenik a „Programok a környéken” szakasz a saját programjaival (a következő két hétből). A gyűjtött programok a gyűjtés után mellé kerülnek."),
    guestNow: T(lang, "A honlapján látszik a „Programok a környéken” szakasz a saját programjaival (a következő két hétből). A gyűjtött programok a gyűjtés után mellé kerülnek."),
    // ADR-0238 — order and the owner's own programs (contract programajanlo-sajat/)
    byDate: T(lang, "dátum szerint"),
    manual: T(lang, "saját sorrend"),
    resort: T(lang, "dátum szerint rendezem"),
    newSel: T(lang, "Saját program hozzáadása"),
    newPool: T(lang, "Nincs a listán? Saját program"),
    ownBadge: T(lang, "Saját ajánlás"),
    editOwn: T(lang, "szerkesztem"),
    formNew: T(lang, "Új saját program"),
    formEdit: T(lang, "Saját program szerkesztése"),
    fTitle: T(lang, "Cím"),
    fTitlePh: T(lang, "pl. Borkóstoló a teraszunkon"),
    fStart: T(lang, "Kezdete"),
    fEnd: T(lang, "Vége"),
    fEndNote: T(lang, "(ha több napos)"),
    fWhere: T(lang, "Hol lesz?"),
    fHere: T(lang, "Helyben ({place})"),
    fAway: T(lang, "Máshol"),
    fPlacePh: T(lang, "Település neve"),
    fUrl: T(lang, "Webcím"),
    fUrlNote: T(lang, "(nem kötelező — pl. a Facebook-esemény)"),
    fUrlPh: T(lang, "facebook.com/events/…"),
    urlSaved: T(lang, "Így mentjük: {url}"),
    later: T(lang, "Megjelenik a honlapon: {day} (a blokk mindig a következő két hetet mutatja)."),
    del: T(lang, "Törlöm"),
    cancel: T(lang, "Mégse"),
    addOwn: T(lang, "Felveszem az oldalra"),
    saveOwn: T(lang, "Kész"),
    eTitle: T(lang, "Adjon címet a programnak."),
    eTitleLong: T(lang, "Legfeljebb 120 karakter."),
    eStart: T(lang, "Adja meg, mikor lesz."),
    ePast: T(lang, "Ez a nap már elmúlt."),
    eFar: T(lang, "Legfeljebb 90 nappal előre vehet fel programot."),
    eEnd: T(lang, "A vége nem lehet a kezdete előtt."),
    eSpan: T(lang, "Legfeljebb 31 napos program lehet."),
    ePlace: T(lang, "Írja be a település nevét."),
    eUrl: T(lang, "Ez nem webcím. Például: facebook.com/…"),
  };
  const empty = (t: string): string =>
    `<div class="pa-empty">${ic("bookings", 30)}<span>${esc(t)}</span></div>`;
  return (
    `<div class="adm-card pa" data-pa-max="${PROGRAMS_MAX}">` +
    head +
    `<p class="adm-lead pa-intro">${T(lang, "A héten összegyűjtött programokból válassza ki, <b>melyik 10 jelenjen meg a honlapján</b>. Alapból dátum szerint soroljuk őket; a nyilakkal Ön is átrendezheti — ami felül van, az kerül legelőre.")}</p>` +
    `<div class="pa-tabs" role="tablist">` +
    `<button type="button" class="is-on" data-pa-tab="pool" role="tab">${T(lang, "Javasolt")} (<span data-pa-n="pool">0</span>)</button>` +
    `<button type="button" data-pa-tab="sel" role="tab">${T(lang, "Az Ön oldalán")} (<span data-pa-n="sel">0</span>)</button>` +
    `</div>` +
    `<p class="pa-auto" data-pa-auto></p>` +
    `<div class="pa-full" data-pa-full hidden>${T(lang, "Betelt a 10 hely. Vegyen le egyet, ha mást szeretne felvenni.")}</div>` +
    `<div class="pa-cols">` +
    `<div class="pa-pane" data-pa-pane="pool"><div class="pa-paneh"><h3>${T(lang, "Javasolt programok")}</h3><span class="pa-c" data-pa-c="pool"></span></div>` +
    `<div class="pa-box" data-pa-list="pool">${gathering ? gathBox : empty(L.emptyPool)}</div></div>` +
    (gathering ? `<template data-pa-gath>${gathBox}</template>` : "") +
    `<div class="pa-pane is-hide" data-pa-pane="sel"><div class="pa-paneh"><h3>${T(lang, "Az Ön oldalán")}</h3><span class="pa-c" data-pa-c="sel"></span><span class="pa-ord" data-pa-ord></span></div>` +
    `<div class="pa-box pa-box--sel" data-pa-list="sel">${empty(L.emptySel)}</div></div>` +
    `</div>` +
    `<datalist id="pa-places">${(data.places ?? []).map((x) => `<option value="${esc(x.name)}"></option>`).join("")}</datalist>` +
    `<form method="POST" action="/admin/programs" class="pa-foot">` +
    `<input type="hidden" name="picks" value="">` +
    `<input type="hidden" name="order" value="">` +
    // The disabled button says WHY it is disabled, and the save says WHERE it went
    // (FK-013 finding: "a Mentés a honlapra nem ad visszajelzést").
    `<span class="pa-nochg" data-pa-nochg${data.saved ? " hidden" : ""}>${T(lang, "Nincs mentetlen változás.")}</span>` +
    `<span class="pa-sp"></span>` +
    `<span class="pa-saved"${data.saved ? "" : " hidden"}>${ic("check", 16)} ${T(lang, "Mentve — kint van a honlapján")}</span>` +
    `<button class="citui-btn citui-btn--primary" type="submit" data-pa-save disabled>${T(lang, "Mentés a honlapra")}</button>` +
    `</form>` +
    `<p class="pa-guest" data-pa-guest hidden>${ic("check", 14)}<span></span></p>` +
    `<p class="pa-refresh"><b>${T(lang, "Következő frissítés:")}</b> ${T(lang, "hétfő reggel. Az Ön választása és sorrendje megmarad; a lejárt programok — a sajátjai is — maguktól lekerülnek a honlapjáról.")}</p>` +
    `<script type="application/json" data-pa-data>${j({
      pool: data.pool,
      picks: data.picks,
      order: data.order ?? "date",
      own: data.ownSettlement ?? "",
      places: data.places ?? [],
      today: data.today ?? viewToday(),
      gathering,
      rules: { ahead: OWN_AHEAD_DAYS, span: MAX_SPAN_DAYS, window: WINDOW_DAYS, titleMax: OWN_TITLE_MAX, placeMax: OWN_PLACE_MAX },
      lang,
      L,
    })}</script>` +
    `</div>` +
    programsEditorScript()
  );
}

/**
 * The picker's behaviour. Plain ES5-ish in a string, like the other editors' scripts.
 * The own-program rules MIRROR src/events/ownPrograms.ts for instant feedback — the
 * save route re-runs the real ones and drops whatever they refuse.
 */
function programsEditorScript(): string {
  return `<script>${String.raw`(function(){
var root=document.querySelector(".pa");if(!root)return;
var D=JSON.parse(root.querySelector("[data-pa-data]").textContent),L=D.L,R=D.rules,MAX=+root.dataset.paMax;
var byId={};D.pool.forEach(function(e){byId[e.id]=e});
var sel=[],titles={},order=D.order==="manual"?"manual":"date",editing=null,isNew=false;
D.picks.forEach(function(p){if(sel.indexOf(p.id)>=0)return;
 if(p.own){byId[p.id]=ownRow(p.id,p.own,p);sel.push(p.id)}
 else if(byId[p.id]){sel.push(p.id);if(p.title)titles[p.id]=p.title}});
var fmt;try{fmt=new Intl.DateTimeFormat(D.lang,{month:"short",day:"numeric",timeZone:"UTC"})}catch(_){fmt=new Intl.DateTimeFormat("hu",{month:"short",day:"numeric",timeZone:"UTC"})}
function day(s){return fmt.format(new Date(s+"T12:00:00Z"))}
function when(e){return e.end?day(e.start)+" – "+day(e.end):day(e.start)}
function plus(s,n){var d=new Date(s+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
function esc(s){return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/"/g,"&quot;")}
function fold(s){return String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g,"").trim()}
function hostOf(u){try{return new URL(u).hostname.replace(/^www\./,"")}catch(_){return""}}
function ownRow(id,o,at){var r={id:id,own:o,name:o.title,start:o.start,end:o.end,sourceUrl:o.url||"",sourceHost:o.url?hostOf(o.url):""};
 if(at){r.settlement=at.settlement;r.distanceKm=at.distanceKm;r.away=at.away}
 else if(o.place===null){r.settlement=D.own;r.distanceKm=null;r.away=false}
 else{var m=null;D.places.forEach(function(x){if(!m&&fold(x.name)===fold(o.place))m=x});
  r.settlement=m?m.name:o.place;r.distanceKm=m?m.km:null;r.away=!m}
 return r}
function dist(e){return e.away?"":e.distanceKm==null?L.here:L.km.replace("{n}",e.distanceKm)}
function byDate(a,b){var x=byId[a],y=byId[b];return x.start<y.start?-1:x.start>y.start?1:(x.end||x.start)<(y.end||y.start)?-1:(x.end||x.start)>(y.end||y.start)?1:(x.distanceKm||0)-(y.distanceKm||0)}
function settle(){if(order==="date")sel.sort(byDate)}
function state(){return sel.map(function(id){var e=byId[id];return e.own?{id:id,own:e.own}:titles[id]?{id:id,title:titles[id]}:{id:id}})}
settle();
var initial=JSON.stringify([order,state()]);
function normUrl(v){v=String(v||"").trim();if(!v)return{ok:true,url:null};if(!/^[a-z][a-z0-9+.-]*:/i.test(v))v="https://"+v;
 try{var u=new URL(v);if(!/^https?:$/.test(u.protocol)||!/\.[a-z]{2,}$/i.test(u.hostname))throw 0;return{ok:true,url:u.href}}catch(_){return{ok:false}}}
function laterDay(start){return start>plus(D.today,R.window)?day(plus(start,-R.window)):""}
function readForm(f){var q=function(n){return f.querySelector('[name="'+n+'"]')};var pm=f.querySelector("input[type=radio]:checked");
 return{title:q("title").value,start:q("start").value,end:q("end").value,away:!!(pm&&pm.value==="away"),place:q("place").value,url:q("url").value}}
function check(d,fresh){var e={},t=d.title.replace(/\s+/g," ").trim();
 if(!t)e.title=L.eTitle;else if(t.length>R.titleMax)e.title=L.eTitleLong;
 if(!d.start)e.start=L.eStart;else if(fresh&&d.start<D.today)e.start=L.ePast;else if(d.start>plus(D.today,R.ahead))e.start=L.eFar;
 if(d.end&&d.start){if(d.end<d.start)e.end=L.eEnd;else if(d.end>plus(d.start,R.span))e.end=L.eSpan}
 var p=d.place.replace(/\s+/g," ").trim();if(d.away&&(!p||p.length>R.placeMax))e.place=L.ePlace;
 var u=normUrl(d.url);if(!u.ok)e.url=L.eUrl;
 return{errors:e,own:{title:t,start:d.start,end:d.end&&d.end!==d.start?d.end:null,place:d.away?p:null,url:u.ok?u.url:null}}}
function fresh(f){var id=f.getAttribute("data-pa-form"),old=byId[id];return !old||old.start!==readForm(f).start}
function paint(f,all){var d=readForm(f),c=check(d,fresh(f));
 f.querySelectorAll("[data-pa-err]").forEach(function(el){var k=el.getAttribute("data-pa-err"),inp=f.querySelector('[name="'+k+'"]'),m=c.errors[k],show=!!(m&&(all||(inp&&inp.getAttribute("data-t"))));
  el.hidden=!show;el.textContent=m||"";if(inp)inp.classList.toggle("is-bad",show)});
 var u=normUrl(d.url),h=f.querySelector("[data-pa-hint=url]");h.hidden=!(u.ok&&u.url&&!/^https?:/i.test(d.url.trim()));h.textContent=u.url?L.urlSaved.replace("{url}",u.url):"";
 var lh=f.querySelector("[data-pa-hint=later]"),ld=d.start&&!c.errors.start?laterDay(d.start):"";lh.hidden=!ld;lh.textContent=ld?L.later.replace("{day}",ld):"";
 f.querySelector("[name=place]").hidden=!d.away;return c}
function form(id){var e=byId[id],o=e?e.own:{title:"",start:"",end:null,place:null,url:null},away=o.place!==null;
 var fld=function(n,label,note,input){return'<label class="pa-f"><span>'+esc(label)+(note?' <i>'+esc(note)+'</i>':"")+'</span>'+input+'<span class="pa-err" data-pa-err="'+n+'" hidden></span></label>'};
 return'<div class="pa-form" data-pa-form="'+id+'"><div class="pa-fh">'+esc(e?L.formEdit:L.formNew)+'</div>'
 +fld("title",L.fTitle,"",'<input type="text" name="title" maxlength="140" value="'+esc(o.title)+'" placeholder="'+esc(L.fTitlePh)+'">')
 +'<div class="pa-dates">'+fld("start",L.fStart,"",'<input type="date" name="start" min="'+D.today+'" max="'+plus(D.today,R.ahead)+'" value="'+esc(o.start)+'">')
 +fld("end",L.fEnd,L.fEndNote,'<input type="date" name="end" min="'+D.today+'" value="'+esc(o.end||"")+'">')+'</div>'
 +'<div class="pa-f"><span>'+esc(L.fWhere)+'</span><div class="pa-seg">'
 +'<label><input type="radio" name="pm-'+id+'" value="here"'+(away?"":" checked")+'> '+esc(L.fHere.replace("{place}",D.own))+'</label>'
 +'<label><input type="radio" name="pm-'+id+'" value="away"'+(away?" checked":"")+'> '+esc(L.fAway)+'</label></div>'
 +'<input type="text" name="place" list="pa-places" maxlength="80" value="'+esc(away?o.place:"")+'" placeholder="'+esc(L.fPlacePh)+'"'+(away?"":" hidden")+'>'
 +'<span class="pa-err" data-pa-err="place" hidden></span></div>'
 +fld("url",L.fUrl,L.fUrlNote,'<input type="url" name="url" inputmode="url" value="'+esc(o.url||"")+'" placeholder="'+esc(L.fUrlPh)+'">')
 +'<span class="pa-hint" data-pa-hint="url" hidden></span><span class="pa-hint" data-pa-hint="later" hidden></span>'
 +'<div class="pa-fbtns">'+(e?'<button type="button" class="citui-btn pa-del" data-pa-act="fdel" data-id="'+id+'">'+esc(L.del)+'</button>':"")
 +'<button type="button" class="citui-btn citui-btn--ghost" data-pa-act="fcancel">'+esc(L.cancel)+'</button>'
 +'<button type="button" class="citui-btn citui-btn--primary" data-pa-act="fok">'+esc(e?L.saveOwn:L.addOwn)+'</button></div></div>'}
function item(e,where,i){var ctrl=where==="pool"
 ?'<button type="button" class="pa-add" data-pa-act="add" data-id="'+e.id+'" title="'+esc(L.add)+'" aria-label="'+esc(L.add+": "+e.name)+'"'+(sel.length>=MAX?" disabled":"")+'>+</button>'
 :'<div class="pa-ctrl"><button type="button" data-pa-act="up" data-id="'+e.id+'" title="'+esc(L.up)+'" aria-label="'+esc(L.up)+'"'+(i===0?" disabled":"")+'>&#9650;</button>'
 +'<button type="button" data-pa-act="down" data-id="'+e.id+'" title="'+esc(L.down)+'" aria-label="'+esc(L.down)+'"'+(i===sel.length-1?" disabled":"")+'>&#9660;</button></div>'
 +'<button type="button" class="pa-rm" data-pa-act="remove" data-id="'+e.id+'" title="'+esc(L.remove)+'" aria-label="'+esc(L.remove+": "+e.name)+'">&times;</button>';
 var name=where==="sel"&&titles[e.id]?titles[e.id]:e.name,d=dist(e);
 var src=e.own?'<span class="pa-badge">'+esc(L.ownBadge)+'</span>'+(e.sourceUrl?' · <a href="'+esc(e.sourceUrl)+'" target="_blank" rel="noopener nofollow">'+esc(e.sourceHost)+'</a>':"")
 :'<a href="'+esc(e.sourceUrl)+'" target="_blank" rel="noopener nofollow">'+esc(e.sourceHost)+'</a>';
 var pen=where!=="sel"?"":e.own?' · <button type="button" class="pa-pen" data-pa-act="editown" data-id="'+e.id+'">'+esc(L.editOwn)+'</button>'
 :' · <button type="button" class="pa-pen" data-pa-act="edit" data-id="'+e.id+'">'+esc(L.edit)+'</button>';
 var ld=where==="sel"&&e.own?laterDay(e.start):"";
 return'<div class="pa-it'+(e.own?" is-own":"")+'" data-pa-item="'+e.id+'"'+(e.own?' data-pa-own':"")+'><div class="pa-body"><div class="pa-d">'+esc(when(e))+'</div>'
 +'<div class="pa-n" data-pa-name="'+where+'">'+esc(name)+'</div>'
 +'<div class="pa-m">'+esc(e.settlement)+(d?' · <span class="pa-dist'+(e.distanceKm==null?" is-here":"")+'">'+esc(d)+'</span>':"")+' · '+src+pen+'</div>'
 +(ld?'<div class="pa-later">'+esc(L.later.replace("{day}",ld))+'</div>':"")
 +'</div><div class="pa-acts">'+ctrl+'</div></div>'}
var emptyIcon=root.querySelector(".pa-empty svg");emptyIcon=emptyIcon?emptyIcon.outerHTML:"";
var PLUS='<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
function newRow(label,cls){return'<button type="button" class="pa-new'+(cls?" "+cls:"")+'" data-pa-act="new"'+(sel.length>=MAX||editing?" disabled":"")+'>'+PLUS+esc(label)+'</button>'}
function render(){var keep=null,f0=root.querySelector("[data-pa-form]");if(f0){keep=readForm(f0);keep.t=[].map.call(f0.querySelectorAll("[data-t]"),function(x){return x.name})}
 var pool=D.pool.filter(function(e){return sel.indexOf(e.id)<0});
 var gt=root.querySelector("template[data-pa-gath]");
 root.querySelector('[data-pa-list=pool]').innerHTML=(D.gathering&&gt?gt.innerHTML+newRow(L.newSel,"pa-new--pool"):(pool.length?pool.map(function(e){return item(e,"pool")}).join(""):'<div class="pa-empty">'+emptyIcon+"<span>"+esc(D.pool.length?L.emptyPool:L.noneThisWeek)+"</span></div>")+newRow(L.newPool,"pa-new--pool"));
 var rows=sel.map(function(id,i){return editing===id&&!isNew?form(id):item(byId[id],"sel",i)}).join("");
 root.querySelector('[data-pa-list=sel]').innerHTML=(editing&&isNew?form(editing):newRow(L.newSel))+(rows||'<div class="pa-empty">'+emptyIcon+"<span>"+esc(D.gathering?L.emptySelGath:L.emptySel)+"</span></div>");
 root.querySelector('[data-pa-c=pool]').textContent=D.gathering?L.gathering:L.programs.replace("{n}",pool.length);
 var c=root.querySelector('[data-pa-c=sel]');c.textContent=sel.length+" / "+MAX;c.classList.toggle("is-full",sel.length>=MAX);
 root.querySelector("[data-pa-ord]").innerHTML=order==="date"?esc(L.byDate):esc(L.manual)+' · <button type="button" class="pa-lnk" data-pa-act="resort">'+esc(L.resort)+'</button>';
 root.querySelector('[data-pa-n=pool]').textContent=D.gathering?"…":pool.length;root.querySelector('[data-pa-n=sel]').textContent=sel.length;
 root.querySelector("[data-pa-full]").hidden=sel.length<MAX;
 var au=root.querySelector("[data-pa-auto]");au.hidden=sel.length>=MAX||!D.pool.length;au.textContent=L.autoFill.replace("{n}",MAX-sel.length);
 var st=JSON.stringify([order,state()]);root.querySelector("input[name=picks]").value=JSON.stringify(state());root.querySelector("input[name=order]").value=order;
 root.querySelector("[data-pa-save]").disabled=st===initial||!!editing;
 var sv=root.querySelector(".pa-saved");if(st!==initial&&sv)sv.hidden=true;
 root.querySelector("[data-pa-nochg]").hidden=st!==initial||!!editing||!(sv&&sv.hidden);
 var own=sel.some(function(id){var e=byId[id];return e.own&&e.start<=plus(D.today,R.window)}),gu=root.querySelector("[data-pa-guest]");gu.hidden=!D.gathering||!own;
 gu.querySelector("span").textContent=st!==initial?L.guestAfter:L.guestNow;
 var f=root.querySelector("[data-pa-form]");if(f){if(keep&&keep.t){var q=function(n){return f.querySelector('[name="'+n+'"]')};
  ["title","start","end","place","url"].forEach(function(n){q(n).value=keep[n]});f.querySelector('input[type=radio][value="'+(keep.away?"away":"here")+'"]').checked=true;
  keep.t.forEach(function(n){var x=q(n);if(x)x.setAttribute("data-t","1")})}paint(f,false)}}
function commitEdit(){var t=root.querySelector('[data-pa-name=sel][contenteditable=true]');if(!t)return;
 var id=t.closest("[data-pa-item]").getAttribute("data-pa-item");var v=t.textContent.replace(/\s+/g," ").trim().slice(0,120);
 if(v&&v!==byId[id].name)titles[id]=v;else delete titles[id]}
function showTab(t){root.querySelectorAll("[data-pa-tab]").forEach(function(x){x.classList.toggle("is-on",x.getAttribute("data-pa-tab")===t)});
 root.querySelectorAll("[data-pa-pane]").forEach(function(p){p.classList.toggle("is-hide",p.getAttribute("data-pa-pane")!==t)})}
function focusForm(){var t=root.querySelector("[data-pa-form] [name=title]");if(t)t.focus()}
function openNew(){if(sel.length>=MAX||editing)return;commitEdit();editing="own-"+(Math.random().toString(36).slice(2)+"00000000").slice(0,8);isNew=true;showTab("sel");render();focusForm()}
function closeForm(){editing=null;isNew=false;render()}
function commitForm(f){f.querySelectorAll("input[name]").forEach(function(x){x.setAttribute("data-t","1")});
 var c=paint(f,true);if(Object.keys(c.errors).length){var b=f.querySelector(".is-bad");if(b)b.focus();return}
 var id=f.getAttribute("data-pa-form");byId[id]=ownRow(id,c.own,null);if(sel.indexOf(id)<0)sel.push(id);
 settle();editing=null;isNew=false;render()}
root.addEventListener("click",function(ev){var b=ev.target.closest("button[data-pa-act],button[data-pa-tab]");if(!b)return;
 if(b.getAttribute("data-pa-tab")){showTab(b.getAttribute("data-pa-tab"));return}
 var id=b.getAttribute("data-id"),a=b.getAttribute("data-pa-act"),k=sel.indexOf(id);
 if(a==="new")return openNew();
 if(a==="fok")return commitForm(b.closest("[data-pa-form]"));
 if(a==="fcancel")return closeForm();
 if(a==="fdel"){sel.splice(sel.indexOf(id),1);delete byId[id];return closeForm()}
 if(a==="editown"){if(editing)return;commitEdit();editing=id;isNew=false;render();focusForm();return}
 if(a==="edit"){var t=b.closest("[data-pa-item]").querySelector("[data-pa-name]");
  if(t.getAttribute("contenteditable")==="true"){commitEdit();render()}
  else{commitEdit();t.setAttribute("contenteditable","true");b.textContent=L.done;t.focus()}return}
 commitEdit();
 if(a==="resort"){order="date";settle()}
 else if(a==="add"&&k<0&&sel.length<MAX){sel.push(id);settle()}
 else if(a==="remove"&&k>=0){sel.splice(k,1);delete titles[id];if(byId[id].own)delete byId[id]}
 else if(a==="up"&&k>0){sel[k]=sel[k-1];sel[k-1]=id;order="manual"}
 else if(a==="down"&&k>=0&&k<sel.length-1){sel[k]=sel[k+1];sel[k+1]=id;order="manual"}
 render()});
root.addEventListener("input",function(ev){var f=ev.target.closest("[data-pa-form]");if(!f)return;
 if(ev.target.type==="radio"&&ev.target.value==="away"){paint(f,false);f.querySelector("[name=place]").focus();return}paint(f,false)});
root.addEventListener("focusout",function(ev){var f=ev.target.closest&&ev.target.closest("[data-pa-form]");if(!f||!ev.target.name||ev.target.type==="radio")return;
 if(ev.target.value)ev.target.setAttribute("data-t","1");paint(f,false)});
root.addEventListener("keydown",function(ev){var f=ev.target.closest&&ev.target.closest("[data-pa-form]");
 if(f&&ev.key==="Escape"){ev.preventDefault();closeForm();return}
 if(f&&ev.key==="Enter"&&ev.target.tagName==="INPUT"){ev.preventDefault();commitForm(f);return}
 if(ev.key==="Enter"&&ev.target.matches("[contenteditable=true]")){ev.preventDefault();commitEdit();render()}});
root.querySelector("form.pa-foot").addEventListener("submit",function(ev){if(editing){ev.preventDefault();return}commitEdit();render()});
render()})();`}</script>`;
}

/** The settings screen for ONE module. */
export function moduleSettingsSection(moduleId: string, opts: ModuleSettingsOpts): string {
  const lang = opts.lang ?? "hu";
  const def = MODULE_CONFIG_REGISTRY[moduleId];
  const cat = MODULE_CATALOG.find((m) => m.id === moduleId);
  if (!def || !cat) {
    return `<div class="adm-card"><p class="citui-hint">${T(lang, "Ez a modul nem található.")}</p></div>`;
  }
  const back = `<a class="mcfg-back" href="/admin?tab=modulok">‹ ${T(lang, "Vissza a modulokhoz")}</a>`;
  const errs = opts.errors?.length
    ? `<div class="mcfg-err"><strong>Nem tudtuk menteni:</strong><ul>` +
      opts.errors.map((e) => `<li>${esc(e)}</li>`).join("") +
      `</ul></div>`
    : "";

  // AMENITIES (approved plan F): the module keeps its `items` lines storage, but
  // the screen is the icon picker, not a textarea. The picker posts `am` (checked
  // catalogue labels) + `other` free lines; the route composes them back into
  // `items` — storage, guest render and the multilang path stay untouched.
  const amenityStored = moduleId === "amenities" ? splitAmenities(
    Array.isArray(opts.values.items) ? (opts.values.items as unknown[]).map(String) : [],
  ) : null;

  const bespoke =
    def.editor === "booking" && opts.booking
      ? bookingEditor(moduleId, opts.booking, lang, opts.newUnit, def.fields.length > 0)
      : def.editor === "rooms" && opts.units
        ? // ADR-0198 — a kártyarács + felugró + fülek szerkesztő. EGY egységnél a mai
          // képernyő marad: ott nincs mit „átlátni", és saját aloldal sem születik
          // (a szoba-oldal feltétele több egység), tehát a rács állapot-jelvénye
          // olyat állítana, ami egy egységnél nem igaz.
          // Owner 2026-12-14: one unit too — otherwise its photos and amenities had nowhere to be set.
          opts.units.length >= 1
          ? roomsNote(lang, opts.newUnit) +
            roomsEditor(
              opts.units,
              opts.photoLibrary ?? [],
              opts.unitAmenities,
              opts.roomsView ?? {},
              lang,
              opts.newUnit,
              def.fields.length > 0,
            ) +
            amenityPickerScript(lang) +
            roomEditorScript(lang) +
            tocScript()
          : // ADR-0397: one room — the units card and the rules, with the same map.
            roomsNote(lang, opts.newUnit) +
            `<div class="adm-mcfg">` +
            tocNav(
              [{ id: "mit-ad-ki", label: T(lang, "Mit ad ki?") }, ...(def.fields.length ? [{ id: "szabalyok", label: T(lang, "Szabályok") }] : [])],
              lang,
            ) +
            `<div class="adm-mcfg__body">` +
            unitsCard({ units: opts.units, unitId: opts.units[0]?.id ?? "" } as BookingEditorData, lang, opts.newUnit) +
            (def.fields.length ? RULES_MARK : "") +
            `</div></div>` +
            tocScript()
        : def.editor === "pricing" && opts.pricing
          ? pricingEditor(opts.pricing, lang)
          : def.editor === "reviews" && opts.reviews
            ? reviewsEditor(opts.reviews, opts.values.showGoogleRating !== false, lang)
            : def.editor === "programs" && opts.programs
              ? programsEditor(opts.programs, lang)
              : amenityStored
              ? // ADR-0397: the categories are the screen's sections — chips under the top bar on a phone.
                `<div class="adm-mcfg">` +
                tocNav(
                  AMENITY_CATEGORIES.filter((c) => AMENITY_CATALOG.some((a) => a.category === c.key && a.scope !== "unit"))
                    .map((c) => ({ id: `amp_site-cat-${c.key}`, label: T(lang, c.label) })),
                  lang,
                ) +
                `<div class="adm-mcfg__body">` +
                `<form method="POST" action="/admin/module-config" class="adm-card">` +
                `<input type="hidden" name="module" value="amenities">` +
                `<div class="adm-card__head"><span class="adm-ico">${ic("settings")}</span><h2>${esc(T(lang, cat.publicLabel))}</h2></div>` +
                `<p class="adm-lead">${T(lang, "Koppintson arra, ami az egész szállásra igaz. A szobánkénti eltéréseket a Szobák modulban, az adott szobánál állítja be.")}</p>` +
                amenityPicker({
                  scope: "property",
                  selected: amenityStored.selected,
                  other: amenityStored.other,
                  idPrefix: "amp_site",
                  checkName: "am",
                  otherName: "other",
                  lang,
                }) +
                `<div style="margin-top:20px"><button class="citui-btn citui-btn--primary" type="submit">${T(lang, "Beállítások mentése")}</button>` +
                (opts.canRestore
                  ? ` <button class="citui-btn citui-btn--ghost" type="submit" formaction="/admin/module-config/restore">${T(lang, "Vissza az előzőre")}</button>`
                  : "") +
                `</div></form></div></div>` +
                amenityPickerScript(lang) +
                tocScript()
              : "";

  // Literal anchors on purpose: the coverage gate extracts the helpLink call sites.
  const help =
    def.editor === "booking" && opts.booking
      ? helpLink("admin.modules.booking", lang)
      : def.editor === "rooms" && opts.units
        ? helpLink("admin.modules.rooms", lang)
        : def.editor === "pricing" && opts.pricing
          ? helpLink("admin.modules.pricing", lang)
          : def.editor === "programs" && opts.programs
            ? helpLink("admin.modules.programs", lang)
            : amenityStored
            ? helpLink("admin.modules.amenities", lang)
            : def.editor === "reviews" && opts.reviews
              ? helpLink("admin.modules.reviews", lang)
              : helpLink("admin.modules.settings", lang);

  // amenityStored set → the picker above IS the form; the generic one would duplicate it.
  // ADR-0241 (approved plan design-refs/tenant-admin/elerhetoseg): the Térkép screen opens
  // with the SAME address + pin card as the Elérhetőség tab, and ONE save covers both —
  // the route saves the place first, then the module fields.
  const locationForm =
    moduleId === "location" && opts.place && def.fields.length
      ? CONTACT_CSS +
        (opts.place.failed
          ? `<div class="adm-banner adm-banner--bad" role="alert">${ic("alert", 18)} ${T(lang, "A mentés nem sikerült, semmi nem változott. Próbálja újra, vagy írjon nekünk.")}</div>`
          : "") +
        `<form method="POST" action="/admin/module-config" id="pl_form" novalidate>` +
        `<input type="hidden" name="module" value="location">` +
        placeCard(opts.place, T(lang, "Ezt a pontot mutatja a térkép a vendégnek, és ide vezet az „Útvonal” gomb.")) +
        `<section class="adm-card"><div class="adm-card__head"><span class="adm-ico">${ic("settings")}</span><h2>${T(lang, "Megközelítés")}</h2></div>` +
        `<p class="adm-lead">${T(lang, "Amit a vendég a térkép mellett olvas.")}</p>` +
        `<div class="adm-blk adm-blk--plain">` +
        def.fields
          .map((f) =>
            renderField(f, opts.values[f.key], lang, moduleId, opts.siteCurrency).replace(
              `id="cfg_${f.key}"`,
              `id="cfg_${f.key}" data-watch="${esc(T(lang, f.label).toLowerCase())}"`,
            ),
          )
          .join("") +
        `</div></section>` +
        `<p class="citui-hint" style="margin:14px 0 0">${T(lang, "A telefonszám és az e-mail az {link} menüpontban szerkeszthető.", { link: `<a href="/admin?tab=elerhetoseg">${T(lang, "Elérhetőség")}</a>` })}</p>` +
        saveBar(
          lang,
          opts.canRestore
            ? `<button class="citui-btn citui-btn--ghost" type="submit" formaction="/admin/module-config/restore">${T(lang, "Vissza az előzőre")}</button>`
            : "",
        ) +
        `</form>` +
        placeScript(opts.place)
      : "";

  // ADR-0397: on the pricing screen the rules card is a SECTION of the „Az egész szállásra"
  // zone (big title, fields in one tonal block, reachable from the table of contents).
  const secForm = Boolean(bespoke);
  const form = locationForm || (def.fields.length && !amenityStored
    ? `<form method="POST" action="/admin/module-config" class="adm-card${secForm ? " adm-card--sec" : ""}"${secForm ? ' id="szabalyok"' : ""}>` +
      `<input type="hidden" name="module" value="${esc(moduleId)}">` +
      `<div class="adm-card__head"><span class="adm-ico">${ic("settings")}</span>` +
      `<h2>${bespoke ? T(lang, "Szabályok") : esc(T(lang, cat.publicLabel))}</h2></div>` +
      (bespoke
        ? `<p class="adm-lead">${T(lang, "Ezeket ritkán kell módosítani — alapból működnek.")}</p>`
        : `<p class="adm-lead">${esc(T(lang, moduleDescFor(cat.id, cat.publicDesc, opts.syncPortals)))}</p>`) +
      `<div class="adm-blk adm-blk--plain">` +
      def.fields.map((f) => renderField(f, opts.values[f.key], lang, moduleId, opts.siteCurrency)).join("") +
      `</div>` +
      `<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:20px">` +
      `<button class="citui-btn citui-btn--primary" type="submit">${T(lang, "Beállítások mentése")}</button>` +
      (opts.canRestore
        ? `<button class="citui-btn citui-btn--ghost" type="submit" formaction="/admin/module-config/restore">${T(lang, "Vissza az előzőre")}</button>`
        : "") +
      `</div></form>`
    : "");

  // ADR-0397 (szakasz-hierarchia): the head's meta row carries the price only — the h1
  // right above it already says the module's name.
  const priceNote =
    opts.priceMonthly && opts.priceMonthly > 0
      ? `<span class="mcfg-price">${priceInPeriod(opts.priceMonthly, opts.annualMult ?? 0, lang, opts.priceCurrency)}</span>`
      : "";

  // An editor that is declared but not built yet is stated plainly, at the bottom,
  // rather than leaving the owner staring at a screen that seems to be missing something.
  const pendingNote =
    def.editor && !IMPLEMENTED_EDITORS.has(def.editor) && def.editorNote
      ? `<p class="mcfg-note" style="margin:18px 0 0">${esc(def.editorNote)}</p>`
      : "";

  // The booking screen wears the approved HEADER BLOCK (owner, 2026-09-08): the same
  // four things — what this is, what it costs, back, help — but as one block instead
  // of four stacked rows. The other settings screens keep their current opening,
  // because their KB screenshots are frozen against it.
  if (def.editor === "booking" && opts.booking) {
    // ADR-0380 (approved plan foglalas-kerdezz-felelek, owner 2026-10-13): the rules are set
    // on the guided "Foglalás beállítása" page; this form stays, folded behind "Haladó
    // beállítások" — open when a save of it just failed, or when a link asks for #halado.
    // The card sits BELOW the calendar and the requests: those are the daily screen
    // (booking-screen contract), the setup is occasional.
    const guided =
      `<section class="adm-card mcfg-guided" id="beallitas"><div class="adm-card__head"><span class="adm-ico">${ic("settings")}</span>` +
      `<h2>${T(lang, "Foglalás beállítása")}</h2></div>` +
      `<p class="adm-lead">${T(lang, "Szobák, árak, időszakok és foglalási szabályok — kérdésről kérdésre, egy oldalon. Ha elakad, a Segítő elmagyarázza.")}</p>` +
      `<a class="citui-btn citui-btn--primary" href="/admin/booking-setup">${T(lang, "Beállítom kérdésről kérdésre")}</a></section>`;
    const advanced = form
      ? `<details class="mcfg-adv" id="halado"${errs ? " open" : ""}><summary>${T(lang, "Haladó beállítások")}</summary>${form}</details>` +
        `<script>(function(){var d=document.getElementById("halado");if(d&&location.hash==="#halado")d.open=true;})();</script>`
      : "";
    return (
      moduleHeader(
        T(lang, cat.publicLabel),
        opts.priceMonthly ?? null,
        "admin.modules.booking",
        lang,
        opts.annualMult ?? 0,
        opts.priceCurrency,
      ) +
      errs +
      // ADR-0397: the guided card and the advanced form are sections of the last zone.
      `<div class="adm-mod">` +
      (bespoke.includes(GUIDED_MARK) ? bespoke.replace(GUIDED_MARK, guided + advanced) : bespoke + guided + advanced) +
      pendingNote +
      `</div>` +
      tocScript()
    );
  }
  // ADR-0397 (approved plan tenant-admin/szakasz-hierarchia, owner „E" 2026-10-21): the
  // MODULE's name is the page's h1, the back link is its kicker, price + guide share one
  // meta row. A bespoke editor that opens a zone for the rules card leaves RULES_MARK in
  // it; the generic form is set there, so the card is a section of that zone.
  const head =
    `<div class="adm-mhead">${back}<h1>${esc(T(lang, cat.publicLabel))}</h1>` +
    `<div class="adm-mhead__m">${priceNote}${help}</div></div>`;
  const [body, tail] = bespoke.includes(RULES_MARK) ? [bespoke.replace(RULES_MARK, form), ""] : [bespoke, form];
  return head + errs + `<div class="adm-mod">` + body + tail + pendingNote + `</div>`;
}

/**
 * What the owner sees after tapping ACCEPT / DECLINE in the notification e-mail.
 * Standalone and login-free by design: this page is the end of a one-tap flow, so
 * it says plainly what just happened and what the guest was told. Opening the link
 * twice is normal (mail clients prefetch), hence the "already decided" wording
 * instead of an error.
 */
export function bookingVerdictPage(r: {
  ok: boolean;
  outcome: string;
  guestName?: string;
  dateFrom?: string;
  dateTo?: string;
  /** ADR-0067: reader's language (the site's own). */
  lang?: string;
  /** Accept only: overlapping pending requests auto-declined alongside. */
  autoDeclined?: number;
}): string {
  const lang = r.lang ?? "hu";
  const who = r.guestName ? esc(r.guestName) : T(lang, "a vendég");
  const when =
    r.dateFrom && r.dateTo ? `${esc(huDay(r.dateFrom))} — ${esc(huDay(r.dateTo))}` : "";

  const auto =
    r.outcome === "accepted" && (r.autoDeclined ?? 0) > 0
      ? " " +
        T(
          lang,
          "Az időszakot kérő {n} másik kérést automatikusan elutasítottuk — azok a vendégek is e-mailt kaptak.",
          { n: r.autoDeclined! },
        )
      : "";
  const M: Record<string, { title: string; body: string; tone: string }> = {
    accepted: {
      title: "Elfogadva",
      body:
        T(lang, "Visszaigazoltuk {who} foglalását{when}, és e-mailben értesítettük. A napok mostantól foglaltak a naptárban.", { who, when: when ? ` (${when})` : "" }) + auto,
      tone: "ok",
    },
    declined: {
      title: T(lang, "Elutasítva"),
      body: T(lang, "Értesítettük {who}, hogy a kért időpont{when} nem szabad. A naptár nem változott.", { who, when: when ? ` (${when})` : "" }),
      tone: "muted",
    },
    already: {
      title: T(lang, "Erről már döntött"),
      body: T(lang, "Ezt a kérést korábban már elintézte, nem történt újabb változás."),
      tone: "muted",
    },
    conflict: {
      title: T(lang, "Ezek a napok időközben elkeltek"),
      body: T(lang, "Nem tudtuk elfogadni, mert {when}időközben foglalttá vált. A vendég nem kapott visszaigazolást — kérjük, egyeztessen vele közvetlenül.", { when: when ? `${when} ` : "" }),
      tone: "bad",
    },
    unknown: {
      title: T(lang, "Ez a link már nem él"),
      body: T(lang, "Lehet, hogy régi levélből nyitotta meg. A foglalási kéréseit az admin felületen is megtalálja."),
      tone: "bad",
    },
  };
  const m = M[r.outcome] ?? M.unknown!;
  const color =
    m.tone === "ok" ? "var(--citui-ok)" : m.tone === "bad" ? "var(--citui-bad)" : "var(--citui-muted)";

  return (
    `<!doctype html><html lang="${esc(lang || "hu")}"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="robots" content="noindex">` +
    `<link rel="stylesheet" href="/assets/ui/citui.css">` +
    `<title>${esc(m.title)}</title></head><body>` +
    `<div class="citui-container" style="max-width:460px;padding:64px 20px;text-align:center">` +
    `<div class="citui-card">` +
    `<h1 style="font-size:1.5rem;color:${color};margin-top:0">${esc(m.title)}</h1>` +
    `<p style="font-size:1.02rem;line-height:1.7">${m.body}</p>` +
    `<p style="margin-top:26px"><a class="citui-btn citui-btn--ghost" href="/admin?tab=foglalasok">${T(lang, "Foglalások megnyitása")}</a></p>` +
    `</div></div></body></html>`
  );
}

/* ── Owner verdict CONFIRM screens (Elek V-1, 2026-10-01) ────────────────────
   ⛔ Measured live: the owner's one-tap mail links decided on GET, and mail-link
   scanners (Outlook Safe Links, Gmail prefetch, antivirus) open every link without
   a click. The GET now shows the request and ONE button; the POST to the same URL
   decides — the guest-cancel pattern below. Old mails keep working: same URL. */

/** Shared shell for the owner's mail-link pages: same card as bookingVerdictPage. */
function ownerLinkShell(title: string, inner: string, adminHref: string, adminLabel: string, lang = "hu"): string {
  // The page's language on <html> (nemzetközi audit 2026-11-27: a Croatian page marked lang="hu"
  // makes the browser offer "translate from Hungarian"); Hungarian byte-identical.
  return (
    `<!doctype html><html lang="${esc(lang)}"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="robots" content="noindex">` +
    `<link rel="stylesheet" href="/assets/ui/citui.css">` +
    // Elek 2026-10-11 A13 (ADR-0145 ④ pattern): the consent bar publishes its measured
    // height (--citui-consent-h); the page keeps that much room below its card, so the bar
    // never sits on the decide button or the "Amíg nem nyomja meg…" line under it.
    `<title>${esc(title)}</title></head><body style="padding-bottom:var(--citui-consent-h,0px)">` +
    `<div class="citui-container" style="max-width:500px;padding:48px 20px">` +
    `<div class="citui-card">${inner}` +
    `<p style="margin:18px 0 0"><a class="citui-btn citui-btn--ghost" href="${esc(adminHref)}" style="text-decoration:none">${adminLabel}</a></p>` +
    `</div></div></body></html>`
  );
}

/** One fact row of the confirm card: label left, value right, wraps on a phone. */
function factRow(label: string, value: string): string {
  return (
    `<div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 14px;padding:7px 0;` +
    `border-bottom:1px solid var(--citui-line)">` +
    `<span style="color:var(--citui-muted)">${label}</span><b style="text-align:right">${value}</b></div>`
  );
}

/** The decide button: the accept is the primary action, the refusal carries the "bad" tone. */
function decideForm(action: string, label: string, tone: "ok" | "bad"): string {
  const cls = tone === "ok" ? "citui-btn citui-btn--primary" : "citui-btn";
  const fill =
    tone === "bad" ? "background:var(--citui-bad);border-color:var(--citui-bad);color:var(--citui-on-bad);" : "";
  return (
    `<form method="post" action="${esc(action)}" style="margin:16px 0 0">` +
    `<button type="submit" class="${cls}" style="${fill}width:100%">${label}</button></form>`
  );
}

/** GET /foglalas/<token>/elfogadom|elutasitom — nothing has happened yet. */
export function bookingDecideConfirmPage(
  v: {
    outcome: string;
    guestName?: string;
    dateFrom?: string;
    dateTo?: string;
    lang?: string;
    unitName?: string;
    guests?: number;
    children?: number;
    capacity?: number;
    ref?: string;
    quotedTotal?: number;
    currency?: string;
  },
  token: string,
  verdict: "accepted" | "declined",
): string {
  // Already decided / dead link: the same page the one-tap flow ended on.
  if (v.outcome !== "confirm") return bookingVerdictPage({ ok: false, ...v });
  const lang = v.lang ?? "hu";
  const accept = verdict === "accepted";
  const nightsN = Math.round((Date.parse(`${v.dateTo}T00:00:00Z`) - Date.parse(`${v.dateFrom}T00:00:00Z`)) / 86_400_000);
  const title = accept ? T(lang, "Elfogadja ezt a foglalást?") : T(lang, "Elutasítja ezt a kérést?");
  const facts =
    factRow(T(lang, "Vendég:"), esc(v.guestName ?? "")) +
    factRow(
      T(lang, "Időszak:"),
      // Each date unbreakable: on a phone the row wraps between them, never inside one.
      `<span style="white-space:nowrap">${esc(huDay(v.dateFrom!))} —</span> ` +
        `<span style="white-space:nowrap">${esc(huDay(v.dateTo!))}</span>`,
    ) +
    factRow(T(lang, "Éjszakák:"), T(lang, "{n} éj", { n: nightsN })) +
    (v.unitName ? factRow(T(lang, "Egység:"), esc(v.unitName)) : "") +
    (v.guests
      ? factRow(
          T(lang, "Létszám:"),
          v.children ? T(lang, "{n} fő, ebből {k} gyermek", { n: v.guests, k: v.children }) : T(lang, "{n} fő", { n: v.guests }),
        )
      : "") +
    (v.quotedTotal ? factRow(T(lang, "Ár összesen:"), esc(formatMoney(v.quotedTotal, v.currency ?? LEGACY_CURRENCY, lang))) : "") +
    (v.ref ? factRow(T(lang, "Hivatkozás:"), esc(v.ref)) : "");
  const what = accept
    ? T(lang, "Ha elfogadja, a vendég e-mailben visszaigazolást kap, és a napok foglalttá válnak a naptárban. Ha erre az időszakra más kérés is érkezett, azt a rendszer automatikusan elutasítja.")
    : T(lang, "Ha elutasítja, a vendég e-mailt kap, hogy a kért időpont nem szabad. A naptár nem változik.");
  return ownerLinkShell(
    title,
    `<h1 style="font-size:1.4rem;margin-top:0;color:var(--citui-navy-900)">${title}</h1>` +
      `<div style="font-size:.95rem;margin:12px 0 14px">${facts}</div>` +
      // ADR-0389: an over-capacity request says so before the owner confirms it.
      (v.capacity && v.guests
        ? `<p data-cap-warn style="font-size:.95rem;line-height:1.55;margin:0 0 12px;padding:10px 12px;border-radius:8px;` +
          `border-left:4px solid var(--citui-bad);background:color-mix(in srgb, var(--citui-bad) 10%, transparent)"><b>` +
          `${T(lang, "Figyelem: a vendég {g} főre kér, a férőhely {n} fő.", { g: v.guests, n: v.capacity })}</b></p>`
        : "") +
      `<p style="font-size:.95rem;line-height:1.65;margin:0">${what}</p>` +
      decideForm(
        `/foglalas/${token}/${accept ? "elfogadom" : "elutasitom"}`,
        accept ? T(lang, "Igen, elfogadom") : T(lang, "Igen, elutasítom"),
        accept ? "ok" : "bad",
      ) +
      `<p style="font-size:.82rem;color:var(--citui-muted);line-height:1.6;margin:12px 0 0">${T(lang, "Amíg nem nyomja meg a gombot, semmi nem változik — a kérés döntésre vár.")}</p>`,
    "/admin?tab=foglalasok",
    T(lang, "Foglalások megnyitása"),
    lang,
  );
}

/** GET /velemeny/<token>/kiteszem|nem-teszem-ki — nothing has happened yet. */
export function reviewDecideConfirmPage(
  v: { outcome: string; authorName?: string; lang?: string; rating?: number; body?: string; unitName?: string | null },
  token: string,
  verdict: "published" | "rejected",
): string {
  if (v.outcome !== "confirm") return reviewVerdictPage({ ok: false, ...v });
  const lang = v.lang ?? "hu";
  const publish = verdict === "published";
  const title = publish ? T(lang, "Kiteszi ezt a véleményt?") : T(lang, "Elrejti ezt a véleményt?");
  const quote =
    `<div style="background:var(--citui-panel);border:1px solid var(--citui-line);border-radius:13px;` +
    `padding:12px 14px;margin:12px 0 14px;font-size:.95rem;line-height:1.6">` +
    `<b>${esc(v.authorName ?? "")}</b>` +
    (v.rating ? ` · ${T(lang, "{n}/5 csillag", { n: v.rating })}` : "") +
    (v.unitName ? ` · ${esc(v.unitName)}` : "") +
    `<br>${esc(v.body ?? "")}</div>`;
  const what = publish
    ? T(lang, "Ha kiteszi, a vélemény megjelenik az oldalán. Ha a vendég megadta az e-mail címét, értesítjük róla.")
    : T(lang, "Ha elrejti, a vélemény nem jelenik meg az oldalán. A vendég erről nem kap értesítést.");
  return ownerLinkShell(
    title,
    `<h1 style="font-size:1.4rem;margin-top:0;color:var(--citui-navy-900)">${title}</h1>` +
      quote +
      `<p style="font-size:.95rem;line-height:1.65;margin:0">${what}</p>` +
      decideForm(
        `/velemeny/${token}/${publish ? "kiteszem" : "nem-teszem-ki"}`,
        publish ? T(lang, "Igen, kiteszem") : T(lang, "Igen, nem teszem ki"),
        publish ? "ok" : "bad",
      ) +
      `<p style="font-size:.82rem;color:var(--citui-muted);line-height:1.6;margin:12px 0 0">${T(lang, "Amíg nem nyomja meg a gombot, semmi nem változik — a vélemény döntésre vár.")}</p>`,
    "/admin?tab=modulok&m=reviews",
    T(lang, "Vélemények megnyitása"),
    lang,
  );
}

/* ── Guest cancel screens (approved plan C, 2026-09-06) ─────────────────────
   The cancel link in the confirmation mail opens a CONFIRM page — a stray tap
   must never end a booking. The POST frees the nights; the done page says so. */

/**
 * Shared shell for the guest-facing cancel pages (site language, citui tokens).
 *
 * Elek FK-007 (2026-09-11): these pages were unbranded dead-ends. The guest opens a
 * link from a mail signed by "ELEK-TESZT Vendégház" and lands on a white card that
 * never names the property — immediately above an irreversible red button. So the
 * shell carries the host's name at the top and a way BACK to their page at the
 * bottom. Both are optional: a stale token resolves neither, and half a header is
 * better than an invented one (§B.17).
 */
export function guestPageShell(
  title: string,
  inner: string,
  /** `lang` (3/10, Elek HR: a Croatian cancel page marked `lang="hu"`): the page's language. */
  opts: { host?: string | null; back?: string | null; backLabel?: string; lang?: string } = {},
): string {
  const head = opts.host
    ? `<p style="font-weight:800;font-size:1rem;color:var(--citui-navy-900);margin:0 0 14px;` +
      `padding-bottom:12px;border-bottom:1px solid var(--citui-line)">${esc(opts.host)}</p>`
    : "";
  const foot =
    opts.back && opts.backLabel
      ? `<p style="margin:18px 0 0"><a href="${esc(opts.back)}" class="citui-btn citui-btn--ghost" ` +
        `style="text-decoration:none">${esc(opts.backLabel)}</a></p>`
      : "";
  return (
    `<!doctype html><html lang="${esc(opts.lang || "hu")}"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="robots" content="noindex">` +
    `<link rel="stylesheet" href="/assets/ui/citui.css">` +
    `<title>${esc(title)}</title></head><body>` +
    `<div class="citui-container" style="max-width:520px;padding:48px 20px">` +
    `<div class="citui-card">${head}${inner}${foot}</div></div></body></html>`
  );
}

export interface GuestCancelView {
  readonly outcome: string;
  readonly guestName?: string;
  readonly dateFrom?: string;
  readonly dateTo?: string;
  readonly hostName?: string;
  readonly lang?: string;
  /** The property's own page — the door out of these pages. */
  readonly siteUrl?: string;
  /** Booking reference, so the guest can see WHICH stay this is about. */
  readonly ref?: string;
  /** The host's phone (printed form) and e-mail, from the property's own contact data. */
  readonly hostPhone?: string;
  readonly hostEmail?: string;
}

/**
 * Elek FK-016 (2026-09-28): the cancel page told the guest to "write to the host" and gave
 * no way to — the only route to CHANGE a stay was a dead sentence. Tappable tel:/mailto:
 * buttons from the property's own contact data; nothing is rendered for a missing fact.
 */
function guestReach(v: GuestCancelView, lang: string): string {
  // A long address breaks after the "@" first (<wbr>), mid-word only as a last resort.
  const btn = (href: string, text: string) =>
    `<a class="citui-btn citui-btn--ghost citui-btn--sm" href="${esc(href)}" ` +
    `style="text-decoration:none;max-width:100%;overflow-wrap:anywhere;padding-block:6px;line-height:1.35">${esc(text).replace("@", "@<wbr>")}</a>`;
  const items = [
    v.hostPhone ? btn(`tel:${v.hostPhone.replace(/[^\d+]/g, "")}`, v.hostPhone) : "",
    v.hostEmail ? btn(`mailto:${v.hostEmail}`, v.hostEmail) : "",
  ].filter(Boolean);
  if (!items.length) return "";
  return (
    `<div data-cit-host-reach style="margin:0 0 14px">` +
    `<p style="font-weight:700;font-size:.88rem;margin:0 0 8px">${T(lang, "A szállásadó elérhetősége")}</p>` +
    `<div style="display:flex;gap:9px;flex-wrap:wrap">${items.join("")}</div></div>`
  );
}

/** GET /foglalas/<token>/lemondom — the confirm step (nothing has happened yet). */
export function guestCancelConfirmPage(v: GuestCancelView, token: string): string {
  const lang = v.lang ?? "hu";
  if (v.outcome === "unknown" || v.outcome === "not_accepted" || v.outcome === "already") {
    // Loud dead-end (approved contract): a used or stale link says so, no silent nothing.
    const msg =
      v.outcome === "already"
        ? T(lang, "Ezt a foglalást korábban már lemondták — nincs újabb teendő.")
        : T(lang, "Ez a lemondó-link már nem él. Ha kérdése van, válaszoljon a foglalásról kapott levélre.");
    return guestPageShell(
      T(lang, "A link már nem él"),
      `<h1 style="font-size:1.4rem;margin-top:0">${T(lang, "A link már nem él")}</h1>` +
        `<p style="font-size:1rem;line-height:1.7">${msg}</p>`,
      { host: v.hostName, back: v.siteUrl, backLabel: T(lang, "Vissza a szállás oldalára"), lang },
    );
  }
  const when = `${esc(formatDay(v.dateFrom!, lang))} — ${esc(formatDay(v.dateTo!, lang))}`;
  return guestPageShell(
    T(lang, "Foglalás lemondása"),
    `<h1 style="font-size:1.4rem;margin-top:0;color:var(--citui-navy-900)">${T(lang, "Biztosan lemondja a foglalását?")}</h1>` +
      `<div style="background:color-mix(in srgb,var(--citui-bad) 7%,var(--citui-panel));` +
      `border:1px solid color-mix(in srgb,var(--citui-bad) 30%,transparent);border-radius:13px;` +
      `padding:14px 16px;margin:14px 0;font-size:.95rem;line-height:1.6">` +
      `<b>${esc(v.guestName ?? "")} · ${when}</b>${v.ref ? ` · ${esc(v.ref)}` : ""}<br>` +
      `${T(lang, "A lemondás végleges: a napok felszabadulnak, és a szállásadó azonnal értesítést kap. Ha csak módosítani szeretne, inkább írjon a szállásadónak.")}` +
      `</div>` +
      guestReach(v, lang) +
      `<form method="post" action="/foglalas/${esc(token)}/lemondom">` +
      `<label style="display:block;font-weight:700;font-size:.88rem;margin-bottom:6px">${T(lang, "Üzenet a szállásadónak (nem kötelező)")}</label>` +
      `<textarea name="uzenet" maxlength="1000" style="width:100%;box-sizing:border-box;border:1.5px solid var(--citui-line);border-radius:11px;padding:10px 12px;font:inherit;min-height:72px"></textarea>` +
      `<div style="display:flex;gap:9px;flex-wrap:wrap;margin-top:14px">` +
      `<button type="submit" class="citui-btn" style="background:var(--citui-bad);border-color:var(--citui-bad)">${T(lang, "Igen, lemondom a foglalást")}</button>` +
      // "Zárja be ezt az oldalt" is not a way out, it is the absence of one — and it
      // sat under the red button as the only alternative (Elek FK-007). The way back
      // must be a BUTTON next to the irreversible one, not a sentence below it.
      (v.siteUrl
        ? `<a href="${esc(v.siteUrl)}" class="citui-btn citui-btn--ghost" style="text-decoration:none">${T(lang, "Mégsem — megtartom")}</a>`
        : "") +
      `</div></form>` +
      `<p style="font-size:.82rem;color:var(--citui-muted);line-height:1.6;margin-top:16px">${T(lang, "Amíg nem nyomja meg a piros gombot, a foglalása változatlanul él.")}</p>`,
    {
      host: v.hostName,
      // No second exit at the bottom: the "Mégsem" above IS the way back, and two
      // buttons doing the same thing on one short page read as two choices.
      backLabel: undefined,
      lang,
    },
  );
}

/** POST result — the nights are free, both sides told. */
export function guestCancelDonePage(v: GuestCancelView): string {
  const lang = v.lang ?? "hu";
  if (v.outcome !== "cancelled") return guestCancelConfirmPage(v, "");
  const reach = guestReach(v, lang);
  const when = `${esc(formatDay(v.dateFrom!, lang))} — ${esc(formatDay(v.dateTo!, lang))}`;
  return guestPageShell(
    T(lang, "Foglalása lemondva"),
    `<h1 style="font-size:1.4rem;margin-top:0;color:var(--citui-navy-900)">${T(lang, "Foglalása lemondva")}</h1>` +
      `<div style="background:var(--citui-ok-soft);border:1px solid color-mix(in srgb,var(--citui-ok) 35%,transparent);` +
      `border-radius:13px;padding:14px 16px;font-size:.95rem;line-height:1.7">` +
      T(lang, "A {when} közötti foglalás lemondva, a napok felszabadultak. A szállásadó értesítést kapott, és Ön is kap egy megerősítő e-mailt.", { when }) +
      (v.ref ? `<br><span style="font-size:.85rem">${T(lang, "Hivatkozás:")} ${esc(v.ref)}</span>` : "") +
      `</div>` +
      (reach ? `<div style="margin-top:14px">${reach}</div>` : ""),
    { host: v.hostName, back: v.siteUrl, backLabel: T(lang, "Vissza a szállás oldalára"), lang },
  );
}

/** The owner's one-tap verdict on a guest review (ADR-0046), same shape as booking. */
export function reviewVerdictPage(r: {
  ok: boolean;
  outcome: string;
  authorName?: string;
  /** ADR-0067: reader's language (the site's own). */
  lang?: string;
}): string {
  const lang = r.lang ?? "hu";
  const who = r.authorName ? esc(r.authorName) : T(lang, "a vendég");
  const M: Record<string, { title: string; body: string; tone: string }> = {
    published: {
      title: T(lang, "Kikerült az oldalra"),
      body: T(lang, "{who} véleménye mostantól látható az oldalán. Ha megadta az e-mail címét, értesítettük róla.", { who }),
      tone: "ok",
    },
    rejected: {
      title: T(lang, "Nem tesszük ki"),
      body: T(lang, "{who} véleménye nem jelenik meg az oldalán. A vendég erről nem kap értesítést.", { who }),
      tone: "muted",
    },
    already: {
      title: T(lang, "Erről már döntött"),
      body: T(lang, "Ezt a véleményt korábban már elintézte, nem történt újabb változás."),
      tone: "muted",
    },
    unknown: {
      title: T(lang, "Ez a link már nem él"),
      body: T(lang, "Lehet, hogy régi levélből nyitotta meg. A véleményeket az admin felületen is megtalálja."),
      tone: "bad",
    },
  };
  const m = M[r.outcome] ?? M.unknown!;
  const color =
    m.tone === "ok" ? "var(--citui-ok)" : m.tone === "bad" ? "var(--citui-bad)" : "var(--citui-muted)";

  return (
    `<!doctype html><html lang="${esc(lang)}"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="robots" content="noindex">` +
    `<link rel="stylesheet" href="/assets/ui/citui.css">` +
    `<title>${esc(m.title)}</title></head><body>` +
    `<div class="citui-container" style="max-width:460px;padding:64px 20px;text-align:center">` +
    `<div class="citui-card">` +
    `<h1 style="font-size:1.5rem;color:${color};margin-top:0">${esc(m.title)}</h1>` +
    `<p style="font-size:1.02rem;line-height:1.7">${m.body}</p>` +
    `<p style="margin-top:26px"><a class="citui-btn citui-btn--ghost" href="/admin?tab=modulok&m=reviews">${T(lang, "Vélemények megnyitása")}</a></p>` +
    `</div></div></body></html>`
  );
}

/**
 * What the GUEST sees after submitting. Deliberately honest that a human still has
 * to approve it — a "köszönjük, megjelent!" would be a small lie, and the guest
 * would come back to look for words that are not there yet.
 */
export function reviewThanksPage(opts: { errors?: string[]; backUrl: string; lang?: string }): string {
  const lang = opts.lang ?? "hu";
  const bad = opts.errors?.length;
  const title = bad ? T(lang, "Nem sikerült elküldeni") : T(lang, "Köszönjük a véleményét");
  const body = bad
    ? `<ul style="text-align:left;line-height:1.8">${opts.errors!.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>`
    : `<p style="font-size:1.02rem;line-height:1.7">${T(lang, "Elküldtük a szállásadónak. A véleménye azután jelenik meg az oldalon, hogy jóváhagyta.")}</p>`;
  return (
    `<!doctype html><html lang="${esc(lang)}"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="robots" content="noindex">` +
    `<link rel="stylesheet" href="/assets/ui/citui.css">` +
    `<title>${esc(title)}</title></head><body>` +
    `<div class="citui-container" style="max-width:460px;padding:64px 20px;text-align:center">` +
    `<div class="citui-card">` +
    `<h1 style="font-size:1.5rem;color:${bad ? "var(--citui-bad)" : "var(--citui-ok)"};margin-top:0">${esc(title)}</h1>` +
    body +
    `<p style="margin-top:26px"><a class="citui-btn citui-btn--ghost" href="${esc(opts.backUrl)}">Vissza az oldalra</a></p>` +
    `</div></div></body></html>`
  );
}

/**
 * Bespoke editors that ACTUALLY EXIST. A module may DECLARE an editor it has not
 * been given yet; counting that as "configurable" is how a guard ends up lying —
 * exactly what it is there to prevent. So availability is judged on what renders.
 */
export const IMPLEMENTED_EDITORS: ReadonlySet<string> = new Set([
  "booking",
  "rooms",
  "pricing",
  "reviews",
  "programs",
]);

/** Can the owner set anything on this module TODAY? (Drives the link and the lint.) */
export function hasSettingsScreen(moduleId: string): boolean {
  const def = MODULE_CONFIG_REGISTRY[moduleId];
  if (!def) return false;
  return def.fields.length > 0 || (def.editor !== undefined && IMPLEMENTED_EDITORS.has(def.editor));
}
