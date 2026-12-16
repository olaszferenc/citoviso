// Tenant-set module content, rendered ONCE for every art template (ADR-0044).
//
// WHY ONE SHARED BLOCK AND NOT 16 TEMPLATE EDITS: the architecture doctrine
// (ADR-0016) is a single token-themed module set precisely so a new section costs
// O(1), not O(templates). Writing an amenities section into all 16 templates would
// be the 100×N trap, and the 17th template would silently ship without it.
//
// ADR-0059 integration doctrine: a shared block is the FALLBACK, not the default.
// Where the template natively renders a content type (rooms, selling points), the
// module data flows INTO that native section (render.ts weave) and the shared block
// carries only the measured leftover — one content type appears ONCE on a page.
//
// These sections are pure TENANT CONTENT: what the owner typed in the admin. They
// carry no invented facts — an empty setting renders nothing at all rather than a
// plausible placeholder (§B.17). Every block is anchored with data-cit-module so
// detection, the configurator and the runtime can find it, and every colour comes
// from the skin's --cit-* contract, so the block inherits whatever template it
// lands in instead of fighting it.

import { calendarSyncPortals, countryConfigSync } from "../country.js";
import type { RenderPhase, SiteData } from "./recipe.js";
import { T, bookableUnits, ctaLabel, esc, roomDetails, roomHint, roomsAreSample, roomShell, sampleRooms, showsSpaces } from "./templateKit.js";
import { amenityIconSvg, catalogueIdFor, catalogueLabel, STANDARD_FACILITY_FILL } from "./amenityIcon.js";
import { matchIcon } from "./icons.js";
import { sampleAmenityItems } from "./sampleFromSource.js";
import { standardFillFor } from "./standardFill.js";
import { mapEmbed } from "./primitives.js";
import { formatMoney } from "../text/money.js";
import { honestStars } from "./rating.js";
import { type GuestQuote, pickGuestQuotes, planGuestQuotes, quoteFirstName, shortenQuote } from "./guestQuotes.js";
import { SOURCE_MARK } from "./sourceMarks.js";

/** Scoped styles for the shared blocks; emitted once, only when something renders. */
const CSS = `<style data-cit-modsec>
/* The 16 templates do not agree on a global box-sizing reset, so every box here
   states its own. Measured, not assumed: without this the amenity cards overran
   their section by 27px on fullbleed and pushed editorial into a 12px horizontal
   scroll — a sideways-scrolling page is the classic broken-on-a-phone symptom. */
.cit-modsec,.cit-modsec *{box-sizing:border-box}
/* Template-native contract (ADR-0057): each art template overrides these vars to its
   OWN section rhythm, so a paid module reads as part of the site instead of a generic
   grey appendix. The defaults reproduce the pre-contract look verbatim, so a template
   that sets nothing renders byte-identically to before. This is O(templates) one-liners
   per template, NOT the O(templates × modules) trap — the module MARKUP stays single-
   source here; only the section's rhythm/card treatment is themed per template. */
.cit-modsec{
  --_py:var(--cit-modsec-py,56px);
  --_maxw:var(--cit-modsec-maxw,1120px);
  --_px:var(--cit-modsec-px,4vw);
  --_align:var(--cit-modsec-head-align,left);
  --_head-mb:var(--cit-modsec-head-mb,22px);
  --_head-size:var(--cit-modsec-head-size,clamp(1.3rem,3.2vw,1.9rem));
  --_head-weight:var(--cit-modsec-head-weight,700);
  --_card-bg:var(--cit-modsec-card-bg,var(--cit-bg));
  --_card-border:var(--cit-modsec-card-border,1px solid var(--cit-line));
  --_card-radius:var(--cit-modsec-card-radius,calc(var(--cit-radius) * 0.6));
  --_card-pad:var(--cit-modsec-card-pad,12px 14px);
  padding:var(--_py) 0;border-top:var(--cit-modsec-divider,1px solid var(--cit-line));
  overflow-x:hidden}
.cit-modsec__in{width:100%;max-width:var(--_maxw);margin:0 auto;padding:0 var(--_px)}
.cit-modsec h2{font-family:var(--cit-font-display,inherit);font-size:var(--_head-size);
  font-weight:var(--_head-weight);text-align:var(--_align);
  margin:0 0 var(--_head-mb);color:var(--cit-ink)}
.cit-modsec__grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(220px,1fr))}
.cit-modsec__item{display:flex;align-items:flex-start;gap:10px;padding:var(--_card-pad);
  border:var(--_card-border);border-radius:var(--_card-radius);
  background:var(--_card-bg);color:var(--cit-ink)}
.cit-modsec__item svg{flex:0 0 auto;width:18px;height:18px;stroke:var(--cit-accent);
  fill:none;stroke-width:1.8;margin-top:2px}
.cit-modsec__facts{display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(190px,1fr))}
.cit-modsec__fact{padding:var(--_card-pad);border:var(--_card-border);
  border-radius:var(--_card-radius);background:var(--_card-bg)}
.cit-modsec__fact b{display:block;font-size:1.25rem;color:var(--cit-ink)}
.cit-modsec__fact span{font-size:.8rem;text-transform:uppercase;letter-spacing:.06em;
  color:var(--cit-muted);font-weight:600}
.cit-modsec__note{margin:16px 0 0;color:var(--cit-muted)}
.cit-modsec__badge{margin:0 0 16px}
.cit-modsec table{width:100%;border-collapse:collapse;table-layout:fixed}
.cit-modsec th,.cit-modsec td{text-align:left;padding:11px 12px;border-bottom:1px solid var(--cit-line);
  overflow-wrap:anywhere}
.cit-modsec th{font-size:.78rem;text-transform:uppercase;letter-spacing:.06em;color:var(--cit-muted)}
.cit-modsec td{color:var(--cit-ink)}
/* A 3-column price table cannot shrink below its content, which pushed a narrow
   template into horizontal scroll (measured: 23px on card-sidebar). On a phone the
   right answer is not a scrollable table but stacked rows, each labelled. */
@media (max-width:560px){
  .cit-modsec table,.cit-modsec tbody,.cit-modsec tr,.cit-modsec td{display:block;width:100%}
  .cit-modsec thead{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
  .cit-modsec tr{padding:12px 0;border-bottom:1px solid var(--cit-line)}
  .cit-modsec td{border:0;padding:2px 0}
  .cit-modsec td:first-child{font-weight:600}
  .cit-modsec td:empty{display:none}
  /* ⛔ "each labelled" — the comment above promised it, the CSS never delivered it.
     While the cells were an EMPTY one (hidden by :empty) and a self-describing
     money amount, nothing showed. The sample table's B form (owner's choice,
     2026-09-14) carries a dashed placeholder and „Ön írja be" — two cells that mean
     NOTHING without their column name once the header row is hidden. Measured at
     390 px: „Főszezon / ▭▭▭▭ / Ön írja be", and no way to tell which is the date and
     which is the price. A cell that needs its column says so. */
  .cit-modsec td[data-cit-col]::before{content:attr(data-cit-col) " ";
    font-size:.72rem;text-transform:uppercase;letter-spacing:.06em;
    color:var(--cit-muted);font-weight:600;font-style:normal}
}
.cit-news{display:flex;gap:10px;flex-wrap:wrap;margin-top:16px}
.cit-news input{flex:1;min-width:220px;font:inherit;padding:12px 14px;color:var(--cit-ink);
  background:var(--cit-bg);border:1px solid var(--cit-line);
  border-radius:calc(var(--cit-radius) * 0.6)}
/* Review form: one column on a phone, two where there is room. minmax(0,1fr) not
   1fr — a bare 1fr refuses to shrink below its content and re-creates the sideways
   scroll the box-sizing note above describes. */
.cit-rev-f{display:grid;gap:14px;grid-template-columns:1fr;margin-top:6px}
@media (min-width:620px){.cit-rev-f{grid-template-columns:repeat(2,minmax(0,1fr))}}
.cit-rev-f__wide{grid-column:1/-1}
.cit-rev-f__lbl{display:flex;flex-direction:column;gap:6px;font-size:.86rem;
  color:var(--cit-muted);font-weight:600}
.cit-rev-f input,.cit-rev-f select,.cit-rev-f textarea{font:inherit;padding:12px 14px;
  color:var(--cit-ink);background:var(--cit-bg);border:1px solid var(--cit-line);
  border-radius:calc(var(--cit-radius) * 0.6);width:100%;max-width:100%}
.cit-rev-f textarea{resize:vertical}
/* ADR-0110: the publication-consent tick-box. A checkbox must NOT inherit the
   full-width input rule above, or it renders as a giant square. */
.cit-rev-f__consent{display:flex;align-items:flex-start;gap:10px;font-size:.86rem;
  line-height:1.5;color:var(--cit-ink)}
.cit-rev-f__consent input[type=checkbox]{width:18px;height:18px;flex:0 0 auto;
  margin-top:2px;padding:0;accent-color:var(--cit-accent)}
.cit-rev-f__consent a{color:var(--cit-accent)}
/* Google rating badge — a number and a way to verify it. */
.cit-grat{display:inline-flex;align-items:center;gap:14px;text-decoration:none;
  padding:14px 20px;border:1px solid var(--cit-line);background:var(--cit-bg);
  border-radius:calc(var(--cit-radius) * 0.6);color:var(--cit-ink);max-width:100%}
.cit-grat__icon svg{width:26px;height:26px;stroke:var(--cit-accent);fill:none;stroke-width:1.8}
.cit-grat__num{font-size:1.7rem;font-weight:700;line-height:1}
.cit-grat__meta{display:flex;flex-direction:column;gap:2px;font-size:.85rem;color:var(--cit-muted)}
.cit-grat__meta em{font-style:normal;color:var(--cit-accent);font-weight:600}
/* Tenant decision B (design-refs/tenant-site/reviews-card, 2026-11-05): with no own
   reviews yet, the section is ONE card — the real Google number with honest stars,
   a way to read the reviews at the source, and a way to write one. The form opens
   under the card in the same section (no second heading, no empty band between). */
.cit-rvc{display:flex;flex-wrap:wrap;gap:20px;align-items:center;justify-content:space-between;
  padding:24px;border:1px solid var(--cit-line);border-radius:var(--cit-radius);
  background:var(--cit-bg);color:var(--cit-ink)}
.cit-rvc__score{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.cit-rvc__num{font-size:2.6rem;font-weight:700;line-height:1}
.cit-rvc__stars{display:inline-flex;gap:3px}
.cit-rvc__stars svg{width:22px;height:22px;stroke:var(--cit-accent);stroke-width:1.6;fill:none}
.cit-rvc__stars svg.on{fill:var(--cit-accent)}
.cit-rvc__count{flex-basis:100%;margin:0;color:var(--cit-muted);font-size:.95rem}
.cit-rvc__acts{display:flex;flex-wrap:wrap;gap:10px}
.cit-modsec .cit-rvc__acts .cit-btn{text-align:center}
.cit-modsec .cit-rvc__acts .cit-rvc__write{background:transparent;color:var(--cit-ink);
  border:1px solid currentColor}
/* .cit-btn sets display, which outranks the UA's [hidden] rule. */
.cit-modsec .cit-rvc__acts .cit-rvc__write[hidden],.cit-modsec .cit-rvc__wr[hidden]{display:none}
/* Booking next to Google (owner 12-12, design-refs/console/booking-ertekeles, variant C): the source with more
   reviews is the big number with its own link, the other a small linked pill under it. */
.cit-rvc__score--multi{flex:1;min-width:0}
.cit-rvc__src{display:flex;flex-direction:column;gap:6px;min-width:0;flex:1}
.cit-rvc__row{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}
.cit-rvc__logo{font-weight:800;font-size:.8rem;letter-spacing:.06em;text-transform:uppercase;color:var(--cit-muted)}
.cit-rvc__of{font-size:1.1rem;font-weight:600;color:var(--cit-muted)}
.cit-rvc__src .cit-rvc__count{flex-basis:auto}
.cit-rvc__link{display:inline-flex;align-items:center;gap:6px;font-weight:600;color:var(--cit-ink);
  text-decoration:underline;text-underline-offset:3px}
.cit-rvc__link svg,.cit-rvc__pill svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2}
.cit-rvc__pill{display:inline-flex;align-items:center;gap:8px;padding:8px 12px;border:1px solid var(--cit-line);
  border-radius:999px;background:var(--cit-surface);font-size:.95rem;color:var(--cit-ink);text-decoration:none;
  margin-top:6px;flex-wrap:wrap;align-self:flex-start;max-width:100%}
.cit-rvc__pv{white-space:nowrap}
@media (max-width:560px){.cit-rvc__pill{border-radius:16px}}
.cit-rvc__pills{display:flex;flex-wrap:wrap;gap:8px}
.cit-rvc__pill b{font-size:1.05rem}
.cit-rvc__intro{margin:0 0 12px;font-weight:600;color:var(--cit-ink)}
.cit-rvc + .cit-rvc__wr{margin-top:24px}
@media (max-width:560px){.cit-rvc__acts,.cit-rvc__acts .cit-btn{width:100%}}
/* Guest quotes (owner 12-14, design-refs/console/vendeg-idezetek — variant B swipe row + emphasis 1 card): the card
   gets its own accent-tinted ground, an accent strip and a shadow (it melted into the page), and a swipeable row of
   quote cards under the score. Only with quotes: without them the card stays exactly as it was. */
.cit-rvc--quotes{background:color-mix(in srgb,var(--cit-accent) 9%,var(--cit-surface));
  border:1px solid color-mix(in srgb,var(--cit-accent) 28%,var(--cit-line));border-top:5px solid var(--cit-accent);
  box-shadow:0 26px 50px -24px color-mix(in srgb,var(--cit-ink) 55%,transparent),0 3px 10px color-mix(in srgb,var(--cit-ink) 10%,transparent)}
.cit-rvc--quotes .cit-rvc__score{flex:1 1 auto;min-width:0}
.cit-gq{flex:1 1 100%;min-width:0;container-type:inline-size;margin-top:6px}
.cit-gq__row{display:flex;gap:12px;overflow-x:auto;scroll-snap-type:x mandatory;padding:4px 2px 12px;scrollbar-width:none}
.cit-gq__row::-webkit-scrollbar{display:none}
.cit-gq__row .cit-gq__q{flex:0 0 86%;scroll-snap-align:start}
.cit-gq__row .cit-gq__q:only-child{flex-basis:100%}
@container (min-width:720px){.cit-gq__row .cit-gq__q{flex-basis:calc((100% - 24px) / 2.25)}}
.cit-gq__nav{display:flex;align-items:center;justify-content:center;gap:12px;margin-top:2px}
.cit-gq__nav[hidden]{display:none}
.cit-gq__dots{display:flex;gap:8px}
.cit-gq__dots i{width:8px;height:8px;border-radius:50%;background:var(--cit-line)}
.cit-gq__dots i.on{background:var(--cit-accent)}
.cit-gq__btn{width:44px;height:44px;border-radius:50%;border:1px solid var(--cit-line);background:var(--cit-surface);
  color:var(--cit-ink);display:none;align-items:center;justify-content:center;cursor:pointer;padding:0}
.cit-gq__btn svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2}
.cit-gq__btn:disabled{opacity:.35;cursor:default}
@container (min-width:720px){.cit-gq__btn{display:inline-flex}.cit-gq__nav{justify-content:flex-end}}
.cit-gq__q{margin:0;display:flex;flex-direction:column;gap:10px;padding:16px 16px 14px;border:1px solid var(--cit-line);
  border-radius:var(--cit-radius);background:var(--cit-surface);color:var(--cit-ink);min-width:0}
.cit-gq__q--sample{border-style:dashed}
.cit-gq__head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.cit-gq__mark{width:22px;height:22px;flex:0 0 auto;border-radius:6px;display:inline-block}
.cit-gq__src{font-weight:800;font-size:.72rem;letter-spacing:.06em;text-transform:uppercase;color:var(--cit-muted)}
.cit-gq__head .cit-modsec__minta{margin-left:0;font-size:.62rem;padding:1px 7px}
.cit-gq__score{margin-left:auto;display:inline-flex;align-items:center;gap:4px;font-weight:700;font-size:.92rem;white-space:nowrap}
.cit-gq__score small{font-weight:600;color:var(--cit-muted);font-size:.8rem}
.cit-gq__score svg{width:14px;height:14px;fill:var(--cit-accent);stroke:var(--cit-accent);stroke-width:1.6}
.cit-gq__b10{padding:2px 7px;border-radius:6px 6px 6px 0;background:var(--cit-ink);color:var(--cit-bg)}
.cit-gq__q blockquote{margin:0;font-size:1rem;line-height:1.55;quotes:"„" "”"}
.cit-gq__q blockquote::before{content:open-quote}
.cit-gq__q blockquote::after{content:close-quote}
.cit-gq__q figcaption{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center;justify-content:space-between;
  font-size:.88rem;color:var(--cit-muted);margin-top:auto}
.cit-gq__q figcaption a{display:inline-flex;align-items:center;gap:5px;color:var(--cit-ink);font-weight:600;
  text-decoration:underline;text-underline-offset:3px;min-height:32px}
.cit-gq__q figcaption a svg{width:13px;height:13px;fill:none;stroke:currentColor;stroke-width:2}
.cit-gq + .cit-modsec__note{flex-basis:100%;margin:0}
/* ADR-0061 — the honest sample marker on a NATIVE-styled demo section (§B.17): the
   module is the real one, only its data is representative. Same pill language as the
   booking demo ribbon, token-themed. */
.cit-modsec__minta{display:inline-block;vertical-align:middle;margin-left:12px;
  font-family:var(--cit-font-body);font-size:.58em;font-weight:700;
  letter-spacing:.08em;text-transform:uppercase;
  color:var(--cit-accent-text, color-mix(in srgb, var(--cit-accent) 70%, var(--cit-ink)));
  border:1px solid color-mix(in srgb, var(--cit-accent) 45%, transparent);
  border-radius:100px;padding:3px 10px;white-space:nowrap}
/* Per-room price switcher (owner decree 2026-08-23): with several rooms the guest
   reads ONE room's prices at a time. The tabs are built by the runtime; without JS
   every block stays visible under its own heading (nothing hides behind a script). */
.cit-price__tabs{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 18px}
.cit-price__tab{font:inherit;font-size:.86rem;font-weight:600;cursor:pointer;
  padding:9px 16px;border:1px solid var(--cit-line);background:var(--cit-bg);
  color:var(--cit-muted);border-radius:100px;transition:.15s}
.cit-price__tab:hover{border-color:var(--cit-accent);color:var(--cit-ink)}
.cit-price__tab[aria-selected="true"]{background:var(--cit-accent);
  border-color:var(--cit-accent);color:var(--cit-on-accent)}
.cit-price__unit[hidden]{display:none}
.cit-price__min{color:var(--cit-muted);font-size:.82rem;font-weight:500}
[data-cit-route] a{color:var(--cit-accent);font-weight:600;text-decoration:underline;text-underline-offset:3px}
/* With tabs the block's own heading is redundant — the selected tab names it. */
.cit-price--tabbed .cit-price__name{display:none}
.cit-price--tabbed .cit-price__unit table{margin-top:0}
/* The SAMPLE price table (owner's choice „B — kitöltendő mezők", 2026-09-14): a cell
   the owner will fill LOOKS like one. It used to be an empty <td> and an em dash, so
   the lead read a finished table that happened to be blank — and the caption talked
   about prices that were not on the screen at all. The dashed rule is a placeholder,
   not data: nothing here can be mistaken for a number. */
.cit-price__fill{display:inline-block;min-width:110px;max-width:100%;height:10px;
  border-radius:3px;vertical-align:middle;
  background:repeating-linear-gradient(90deg,var(--cit-line) 0 9px,transparent 9px 15px)}
.cit-price__you{color:var(--cit-muted);font-style:italic;white-space:nowrap}
/* ── Heti programajánló (poi) — approved contract A, design-refs/public-site/programajanlo/.
   Mobile: 5 rows + a show-more toggle; ≥720px CONTAINER: two columns, all rows. The
   toggle is a CSS checkbox, so the rest opens without JS (no-JS empty-band rule). */
.cit-ev{container-type:inline-size}
.cit-ev__lead{margin:-8px 0 20px;color:var(--cit-muted)}
.cit-ev__minta{color:var(--cit-ink)}
.cit-ev__list{list-style:none;margin:0;padding:0;display:grid}
.cit-ev__row{display:grid;grid-template-columns:56px 1fr;gap:14px;padding:14px 0;border-bottom:1px solid var(--cit-line)}
/* ADR-0300: the mock sample lists program TYPES — no date tile, one column */
.cit-ev__row--type{grid-template-columns:1fr;padding:10px 0}
.cit-ev__date{text-align:center;border:1px solid var(--cit-line);border-radius:var(--_card-radius);padding:6px 0;
  background:var(--cit-surface,var(--_card-bg));align-self:start}
.cit-ev__date b{display:block;font-family:var(--cit-font-display,inherit);font-size:1.6rem;line-height:1;color:var(--cit-ink)}
.cit-ev__date span{font-size:.72rem;text-transform:uppercase;letter-spacing:.06em;color:var(--cit-accent);font-weight:700}
.cit-ev__row h3{margin:0;font-family:var(--cit-font-body,inherit);font-size:1.02rem;line-height:1.3;color:var(--cit-ink);overflow-wrap:anywhere}
.cit-ev__meta{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;margin:6px 0 0;font-size:.88rem;color:var(--cit-muted)}
.cit-ev__where{display:inline-flex;align-items:center;gap:4px}
.cit-ev svg{width:14px;height:14px;fill:none;stroke-width:1.8;flex:0 0 auto}
.cit-ev__where svg{stroke:var(--cit-accent)}
.cit-ev__dist{display:inline-block;padding:2px 8px;border-radius:999px;border:1px solid var(--cit-line);
  font-size:.78rem;font-weight:600;color:var(--cit-ink)}
.cit-ev__dist.is-here{background:var(--cit-accent);border-color:var(--cit-accent);color:var(--cit-on-accent);
  text-transform:uppercase;letter-spacing:.05em}
.cit-ev__src{margin:6px 0 0;font-size:.8rem;color:var(--cit-muted)}
.cit-ev__src a{display:inline-flex;align-items:center;gap:3px;color:var(--cit-muted);text-decoration:underline;text-underline-offset:2px}
.cit-ev__src a svg{stroke:currentColor}
.cit-ev__row.is-more{display:none}
/* Visually hidden but FOCUSABLE: a keyboard user tabs to it and toggles with space. */
.cit-ev__toggle{position:absolute;width:1px;height:1px;opacity:0;margin:0;pointer-events:none}
.cit-ev__toggle:checked ~ .cit-ev__list .cit-ev__row.is-more{display:grid}
.cit-ev__more{display:inline-block;margin-top:16px;padding:10px 18px;border-radius:var(--_card-radius);
  border:1px solid var(--cit-accent);color:var(--cit-accent);font-weight:600;font-size:.95rem;cursor:pointer}
.cit-ev__toggle:checked ~ .cit-ev__more{display:none}
.cit-ev__toggle:focus-visible ~ .cit-ev__more{outline:2px solid var(--cit-accent);outline-offset:2px}
@container (min-width:720px){
  .cit-ev__list{grid-template-columns:1fr 1fr;column-gap:40px}
  .cit-ev__row.is-more{display:grid}
  .cit-ev__more,.cit-ev__toggle{display:none}
}
/* ADR-0378 — meal plans (approved plan tenant-admin/ellatas ⑦): name and surcharge on ONE
   line, the description and the child price under it. Chips on the shared room card. */
.cit-meals{display:grid;gap:10px;margin:0;padding:0;list-style:none}
.cit-meals li{padding:var(--_card-pad);border:var(--_card-border);border-radius:var(--_card-radius);background:var(--_card-bg)}
.cit-meals__h{display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap}
.cit-meals__h b{white-space:nowrap}
.cit-meals small{display:block;color:var(--cit-muted);font-size:.86rem;margin-top:3px;line-height:1.45}
.cit-meals__in{margin:12px 0 0;color:var(--cit-muted)}
.cit-mchips{display:flex;flex-wrap:wrap;gap:5px;margin-top:4px}
.cit-mchip{font-size:.76rem;font-weight:600;border:1px solid var(--cit-line);border-radius:999px;padding:2px 8px;color:var(--cit-ink)}
.cit-mchip--in{border-color:var(--cit-accent)}
</style>`;

// Own SVG set — emoji icons are forbidden (§B.4).
const ICON_PIN = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11Z"/><circle cx="12" cy="10" r="2.6"/></svg>`;
const ICON_STAR = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 4 2.3 4.9 5.2.7-3.8 3.6 1 5.2-4.7-2.6-4.7 2.6 1-5.2L4.5 9.6l5.2-.7Z"/></svg>`;

/** The page language's number locale (ORSZÁG-RÉTEG 3/6) — Hungarian = the "hu-HU" every page always
 *  used (4,7); a Bulgarian/Czech page its own. (Not lang.ts dateLocale: the engine stays free of the
 *  country layer's import-time DB read.) */
function numberLocale(lang: string | undefined): string {
  return !lang || lang === "hu" ? "hu-HU" : lang;
}

function listBlock(
  d: SiteData,
  module: string,
  heading: string,
  items: readonly string[],
  icon: string | ((item: string) => string),
): string {
  if (!items.length) return "";
  const iconFor = typeof icon === "function" ? icon : () => icon;
  const li = items
    .map((t) => `<li class="cit-modsec__item">${iconFor(t)}<span>${esc(t)}</span></li>`)
    .join("");
  return (
    `<section class="cit-modsec" data-cit-module="${module}">` +
    `<div class="cit-modsec__in"><h2>${heading}</h2>` +
    `<ul class="cit-modsec__grid" style="list-style:none;margin:0;padding:0">${li}</ul>` +
    `</div></section>`
  );
}

/**
 * ADR-0061 sample marking: the SAME native-styled section, with a "Minta" pill in
 * the heading and a plain sentence about what replaces it. The §B.17 label lives
 * ON the section, not a screenful below it (the ADR-0048 lesson).
 */
function asSample(html: string, d: SiteData, note: string): string {
  if (!html) return "";
  return html
    .replace("</h2>", `<span class="cit-modsec__minta">${T(d, "Minta")}</span></h2>`)
    .replace("</div></section>", `<p class="cit-modsec__note">${esc(note)}</p></div></section>`);
}

function hoursBlock(d: SiteData): string {
  const h = d.hours;
  if (!h) return "";
  const facts: string[] = [];
  const season = h.openFrom && h.openUntil ? `${seasonDay(d, h.openFrom)} – ${seasonDay(d, h.openUntil)}` : "";
  if (season) facts.push(`<div class="cit-modsec__fact"><b>${esc(season)}</b><span>${T(d, "Nyitva")}</span></div>`);
  const times = !!(h.checkInFrom || h.checkInTo || h.checkOutUntil);
  if (h.checkInFrom || h.checkInTo) {
    const range = [h.checkInFrom, h.checkInTo].filter(Boolean).join(" – ");
    facts.push(`<div class="cit-modsec__fact"><b>${esc(range)}</b><span>${T(d, "Érkezés")}</span></div>`);
  }
  if (h.checkOutUntil) {
    facts.push(
      `<div class="cit-modsec__fact"><b>${esc(h.checkOutUntil)}</b><span>${T(d, "Távozás eddig")}</span></div>`,
    );
  }
  if (!facts.length && !h.note) return "";
  return (
    `<section class="cit-modsec" data-cit-module="hours">` +
    // a season alone (the lead told us its season, not its times) is headed as what it is
    `<div class="cit-modsec__in"><h2>${season && !times ? T(d, "Nyitvatartás") : T(d, "Érkezés és távozás")}</h2>` +
    (facts.length ? `<div class="cit-modsec__facts">${facts.join("")}</div>` : "") +
    (h.note ? `<p class="cit-modsec__note">${esc(h.note)}</p>` : "") +
    `</div></section>`
  );
}

/** ADR-0061: representative check-in/out times, clearly marked — the module shown
 *  as the REAL section it will be, never as a generic sample card. */
function hoursSampleBlock(d: SiteData): string {
  const demo = { checkInFrom: "14:00", checkInTo: "20:00", checkOutUntil: "10:00" };
  return asSample(
    hoursBlock({ ...d, hours: demo }),
    d,
    // Formal address on purpose: every other note on this page says "Ön", and a
    // single informal "rended" among them reads as two people writing the page
    // (Elek FK-004b, 2026-09-13).
    T(d, "Minta-időpontok — ide az Ön saját érkezési és távozási rendje kerül."),
  );
}

/** A season day ('MM-DD') in the page's language with the month's name: „április 1.”, „1. travnja”, „1 April”. */
function seasonDay(d: SiteData, md: string): string {
  const day = new Date(Date.UTC(2001, Number(md.slice(0, 2)) - 1, Number(md.slice(3, 5))));
  try {
    return new Intl.DateTimeFormat(d.lang || "hu", { month: "long", day: "numeric", timeZone: "UTC" }).format(day);
  } catch {
    return niceDay(md);
  }
}

/** 'MM-DD' → "06. 15." so a guest is not asked to read a database format. */
function niceDay(md: string): string {
  return `${md.slice(0, 2)}. ${md.slice(3, 5)}.`;
}

/**
 * A price-table date in the PAGE's language (nemzetközi audit 2026-11-27: a Croatian guest
 * read the Hungarian "2026. 06. 15." year-first order). Hungarian keeps the exact strings the
 * table always printed (byte-identical); any other language its own numeric day-month order
 * via Intl ("15. 06. 2026." hr, "15/06/2026" en-GB …). `iso` is 'YYYY-MM-DD' or 'MM-DD'.
 */
function priceDay(d: SiteData, iso: string, withYear: boolean): string {
  const md = iso.length > 5 ? iso.slice(5, 10) : iso;
  if (!d.lang || d.lang === "hu") return withYear ? `${iso.slice(0, 4)}. ${niceDay(md)}` : niceDay(md);
  const year = iso.length > 5 ? Number(iso.slice(0, 4)) : 2000;
  const at = new Date(Date.UTC(year, Number(md.slice(0, 2)) - 1, Number(md.slice(3, 5))));
  try {
    return new Intl.DateTimeFormat(d.lang, {
      timeZone: "UTC",
      day: "2-digit",
      month: "2-digit",
      ...(withYear ? { year: "numeric" as const } : {}),
    }).format(at);
  } catch {
    return withYear ? `${iso.slice(0, 4)}. ${niceDay(md)}` : niceDay(md);
  }
}

/** A dated season's span: Hungarian names the year up front once (the old form), every other
 *  language closes the span with it — "15. 06. – 31. 08. 2026." — and repeats it when it changes. */
function priceSpan(d: SiteData, start: string, end: string): string {
  const crosses = end.slice(0, 4) !== start.slice(0, 4);
  if (!d.lang || d.lang === "hu") return `${priceDay(d, start, true)} – ${priceDay(d, end, crosses)}`;
  return `${priceDay(d, start, crosses)} – ${priceDay(d, end, true)}`;
}

/** The price on the generated page. Same rule as everywhere else — before this,
 *  anything that was not EUR printed as "Ft", whatever it actually was. */
function money(amount: number, currency?: string, lang?: string): string {
  return formatMoney(amount, currency, lang);
}

/** ADR-0378: a meal plan's name in the page's language (literal keys for the catalogue). */
/** ORSZÁG-RÉTEG 3/9: the sample widget's currency on a foreign mock; HU pages carry none (unchanged). */
function demoCurrencyAttr(d: SiteData): string {
  return (
    (d.currency && /^[A-Z]{3}$/.test(d.currency) && d.currency !== "HUF" ? ` data-cit-currency="${esc(d.currency)}"` : "") +
    demoPortalsAttr(d)
  );
}

/** 3/10: the sample widget's calendar-sync portals — no attribute on a Hungarian page (the
 *  runtime's own list, every HU page byte-identical); a foreign page gets its country's list
 *  (a page re-rendered from pre-3/10 inputs knows only its language → the cross-border pair). */
function demoPortalsAttr(d: SiteData): string {
  if (!d.lang || d.lang === "hu") return "";
  const country = d.country && /^[A-Z]{2}$/.test(d.country) ? d.country : null;
  // 3/10 (Elek HR: around midnight the sample calendar offered yesterday — the mock had no zone,
  // so its „today” was the UTC day): a foreign mock carries its country's zone, like a live page.
  const tz = country ? countryConfigSync(country)?.timeZone : null;
  return ` data-cit-portals="${esc(JSON.stringify(calendarSyncPortals(country)))}"` + (tz ? ` data-cit-tz="${esc(tz)}"` : "");
}

function mealName(d: SiteData, id: "none" | "bb" | "hb" | "fb"): string {
  return id === "bb"
    ? T(d, "Reggeli")
    : id === "hb"
      ? T(d, "Félpanzió")
      : id === "fb"
        ? T(d, "Teljes panzió")
        : T(d, "Csak szállás");
}

/** "+ 9 000 Ft / fő / éj" — or what the base means: "az alapár" / "benne az árban". */
function mealPriceText(d: SiteData, m: NonNullable<SiteData["meals"]>, p: NonNullable<SiteData["meals"]>["plans"][number]): string {
  if (p.id === m.base) return m.base === "none" ? T(d, "az alapár") : T(d, "benne az árban");
  const per = p.per === "person" ? T(d, "fő / éj") : T(d, "szoba / éj");
  return `+ ${money(p.price ?? 0, m.currency, d.lang)} / ${per}`;
}

/** ADR-0378 ⑦: the meal chips of one room card — the base, then the surcharged plans. */
export function mealChips(d: SiteData, unitId: string | undefined): string {
  const m = d.meals;
  if (!m || !unitId) return "";
  if (m.off.includes(unitId)) return `<span class="cit-mchips"><span class="cit-mchip">${T(d, "Ellátás nem kérhető")}</span></span>`;
  return (
    `<span class="cit-mchips">` +
    m.plans
      .map((p) =>
        p.id === m.base
          ? `<span class="cit-mchip cit-mchip--in">${m.base === "none" ? T(d, "Ellátás nélkül az alapár") : T(d, "{name} az árban", { name: mealName(d, p.id) })}</span>`
          : `<span class="cit-mchip">${mealName(d, p.id)} ${esc(mealPriceText(d, m, p))}</span>`,
      )
      .join("") +
    `</span>`
  );
}

/**
 * ADR-0378 ⑧ — the booking widget's meal data: the plans a guest can choose with their
 * names and price texts in the page's language (the runtime adds no wording of its own
 * for them), the child age and the units without meals. Absent → no meal field at all.
 */
function mealsAttr(d: SiteData): string {
  const m = d.meals;
  if (!m || !m.plans.length) return "";
  const data = {
    base: m.base,
    plans: m.plans.map((p) => ({
      id: p.id,
      name: mealName(d, p.id),
      priceText: mealPriceText(d, m, p),
      per: p.per,
      ...(p.price !== undefined ? { price: p.price } : {}),
      ...(p.child !== undefined ? { child: p.child } : {}),
      // Elek 10-13 T-6: the child price under the booking form's plan picker — the same words
      // the "Ellátás" section uses, so the two never disagree.
      ...(p.id !== m.base && p.child !== undefined && m.childAge
        ? {
            childText: T(d, "Gyermeknek ({age} éves korig): {price}", {
              age: m.childAge,
              price: p.child ? `${money(p.child, m.currency, d.lang)} / ${T(d, "fő / éj")}` : T(d, "ingyenes"),
            }),
          }
        : {}),
      ...(p.desc ? { desc: p.desc } : {}),
    })),
    ...(m.childAge ? { childAge: m.childAge } : {}),
    off: m.off,
  };
  return ` data-cit-meals="${esc(JSON.stringify(data))}"`;
}

/**
 * ADR-0378 ⑦ — the "Ellátás" section: one row per plan a guest can choose (name and
 * surcharge on one line, the description and the child price under it), what else the
 * price includes, and which rooms offer no meals. Renders on every template (showcase
 * slot), because 12 of them draw their own room cards.
 */
function mealsBlock(d: SiteData): string {
  const m = d.meals;
  if (!m || !m.plans.length) return "";
  // A lone "Csak szállás" row with nothing else to say is not a section.
  if (m.plans.length === 1 && m.base === "none" && !m.plans[0]!.desc && !m.includes) return "";
  const rows = m.plans
    .map((p) => {
      const kid =
        p.id !== m.base && p.child !== undefined && m.childAge
          ? `<small>${T(d, "Gyermeknek ({age} éves korig): {price}", {
              age: m.childAge,
              price: p.child ? `${money(p.child, m.currency, d.lang)} / ${T(d, "fő / éj")}` : T(d, "ingyenes"),
            })}</small>`
          : "";
      return (
        `<li data-cit-meal="${p.id}"><div class="cit-meals__h"><span>${mealName(d, p.id)}</span>` +
        `<b>${esc(mealPriceText(d, m, p))}</b></div>` +
        (p.desc ? `<small>${esc(p.desc)}</small>` : "") +
        kid +
        `</li>`
      );
    })
    .join("");
  const offNames = (d.rooms ?? []).filter((r) => r.unitId && m.off.includes(r.unitId)).map((r) => r.name);
  return (
    `<section class="cit-modsec" data-cit-module="meals">` +
    `<div class="cit-modsec__in"><h2>${T(d, "Ellátás")}</h2>` +
    `<ul class="cit-meals">${rows}</ul>` +
    (m.includes ? `<p class="cit-meals__in"><b>${T(d, "Az árban benne van:")}</b> ${esc(m.includes)}</p>` : "") +
    (offNames.length ? `<p class="cit-meals__in">${T(d, "Ellátás nem kérhető: {rooms}.", { rooms: esc(offNames.join(", ")) })}</p>` : "") +
    `</div></section>`
  );
}

/**
 * ADR-0059 §2 (unit-first): when every priced unit has ONLY a base price and the
 * room cards already carry a price line, the season table would restate the same
 * numbers one screen lower — the "same content type twice" the doctrine forbids.
 * The table earns its place only when it adds what the cards cannot hold: seasons,
 * or a pricing note, or a priced unit the rooms list does not show.
 */
export function pricingCoveredByRooms(d: Pick<SiteData, "pricing" | "rooms">): boolean {
  const p = d.pricing;
  if (!p || p.note || !p.units?.length || !d.rooms?.length) return false;
  const pricedRooms = new Set(d.rooms.filter((r) => r.price).map((r) => r.name));
  return p.units.every((u) => !u.seasons?.length && pricedRooms.has(u.name));
}

/**
 * Does the guest page carry the separate price TABLE? The renderer's own answer —
 * the tenant admin's Árak screen reads THIS to tell the owner where their prices show
 * (owner ruling 2026-09-28: "infót adjunk a tenantnak a felületen"), so the sentence
 * on that screen can never drift from what the page actually does.
 */
export function siteShowsPriceTable(d: Pick<SiteData, "pricing" | "rooms">): boolean {
  return Boolean(d.pricing) && !pricingCoveredByRooms(d);
}

/**
 * Prices, grouped BY UNIT — one small table per room/apartment. A single flat table
 * cannot answer "which of the three apartments costs what", which is the only
 * question a guest actually has here.
 */
function pricingBlock(d: SiteData): string {
  const p = d.pricing;
  if (!p || !siteShowsPriceTable(d)) return "";
  const unitLabel =
    p.unit === "per_person_night"
      ? T(d, "fő / éjszaka")
      : p.unit === "per_stay"
        ? T(d, "a teljes tartózkodásra")
        : T(d, "éjszakánként");

  // Elek F-2 (2026-10-14): the minimum stay was nowhere on the page — the guest met it
  // after submitting. Each row names the minimum that applies to it (the season's own, else
  // the booking module's), only when it is more than one night and only with booking on.
  const siteMin = d.booking?.minNights ?? 1;
  const minNote = (n: number | null | undefined): string => {
    const m = d.booking ? (n ?? siteMin) : 1;
    return m > 1 ? `<br><small class="cit-price__min">${T(d, "legalább {n} éj", { n: m })}</small>` : "";
  };
  const groups = (p.units ?? [])
    .map((u) => {
      const rows: string[] = [];
      for (const s of u.seasons ?? []) {
        // 0074: one YEAR of a season that has a year price — named and dated with the
        // year, so the table never promises this year's price for the next one.
        const when =
          s.start && s.end
            ? esc(priceSpan(d, s.start, s.end))
            : `${esc(priceDay(d, s.from, false))} – ${esc(priceDay(d, s.to, false))}`;
        rows.push(
          `<tr><td>${esc(s.label)}${s.year ? ` ${esc(s.year)}` : ""}${minNote(s.minNights)}</td><td>${when}</td>` +
            `<td>${esc(money(s.amount, p.currency, d.lang))}</td></tr>`,
        );
      }
      if (u.base) {
        // 0072: a DATED base says when it ends — otherwise the table would promise a
        // price for stays the owner never priced (the widget asks for a quote there).
        const until = u.baseUntil
          ? `– ${esc(priceDay(d, u.baseUntil, true))}`
          : "";
        rows.push(
          `<tr><td>${T(d, "Egyéb időszakban")}${minNote(null)}</td><td>${until}</td>` +
            `<td>${esc(money(u.base, p.currency, d.lang))}</td></tr>`,
        );
      } else if (u.onRequest) {
        // ADR-0208 ⑥.2 — the owner's stated decision, in the row where the base would
        // stand: with seasons it covers "the rest of the year", alone the whole year.
        rows.push(
          `<tr data-cit-onrequest><td>${u.seasons?.length ? T(d, "Egyéb időszakban") : T(d, "Egész évben")}</td><td></td>` +
            `<td><em>${T(d, "Egyedi ajánlat alapján")}</em></td></tr>`,
        );
      }
      if (!rows.length) return "";
      // Every unit is its own block, named — with several of them the runtime turns
      // the names into tabs so the guest reads ONE room's prices at a time (owner
      // decree 2026-08-23). Without JS all blocks stay visible under their headings,
      // which is exactly the old behaviour: nothing is hidden behind a script.
      const multi = (p.units?.length ?? 0) > 1;
      // The unit heading is dropped for a single-unit site: naming "A szállás egésze"
      // above its own price is noise the owner never wrote.
      const heading = multi
        ? `<h3 class="cit-price__name" style="margin:26px 0 8px;font-size:1.02rem">${esc(u.name)}</h3>`
        : "";
      return (
        `<div class="cit-price__unit" data-cit-unit="${esc(u.name)}">` +
        heading +
        `<table><thead><tr><th>${T(d, "Időszak")}</th><th>${T(d, "Mikor")}</th>` +
        `<th>${esc(unitLabel)}</th></tr></thead><tbody>${rows.join("")}</tbody></table>` +
        `</div>`
      );
    })
    .filter(Boolean)
    .join("");

  if (!groups && !p.note) return "";
  return (
    `<section class="cit-modsec" data-cit-module="pricing">` +
    `<div class="cit-modsec__in"><h2>${T(d, "Árak")}</h2>` +
    `<div class="cit-price">${groups}</div>` +
    (p.note ? `<p class="cit-modsec__note">${esc(p.note)}</p>` : "") +
    `</div></section>`
  );
}

/**
 * ADR-0061 §2 sample table, in the shape the owner picked — „B — kitöltendő mezők"
 * (2026-09-14; the other two candidates were season DATES with an empty amount, and
 * dropping the table for a promise card). Contract:
 * `assets/design-refs/prospect-page/pricing-sample/`.
 *
 * WHAT IT REPLACES, AND WHY THAT WAS WRONG (Elek FK-004b): the row used to be
 * `<td>Főszezon</td><td></td><td>—</td>` — an EMPTY "Mikor" cell and an em dash —
 * under a caption that spoke about „nem valós árak". So the lead met a finished-
 * looking table that happened to be blank, and a sentence about prices that were
 * not on the screen at all. Neither half said what it was.
 *
 * Now every cell the owner will fill LOOKS like a cell to fill: a dashed rule where
 * the dates go, and „Ön írja be" where the amount goes. §B.17 is satisfied the
 * strongest way available — there is not one number on the table to misread.
 */
function pricingSampleBlock(d: SiteData): string {
  // The column names are written ONCE and used in both places they appear: the
  // header row, and the per-cell label a phone needs after the header is hidden.
  // Two hand-written copies is how a header and its cells drift apart.
  const COL_WHEN = T(d, "Mikor");
  const COL_RATE = T(d, "éjszakánként");
  const fill = `<span class="cit-price__fill" aria-hidden="true"></span>`;
  const rows = [T(d, "Főszezon"), T(d, "Elő- és utószezon"), T(d, "Téli időszak")]
    .map(
      (label) =>
        `<tr><td>${label}</td><td data-cit-col="${esc(COL_WHEN)}">${fill}</td>` +
        `<td class="cit-price__you" data-cit-col="${esc(COL_RATE)}">${T(d, "Ön írja be")}</td></tr>`,
    )
    .join("");
  const table =
    `<table><thead><tr><th>${T(d, "Időszak")}</th><th>${esc(COL_WHEN)}</th>` +
    `<th>${esc(COL_RATE)}</th></tr></thead><tbody>${rows}</tbody></table>`;
  // The sample shows the per-room switcher too — with several rooms that IS the
  // feature being sold, and the lead has to see it working (ADR-0015/0061).
  // Only what a guest can book (bookableUnits): a presentation card — a space of a house let only as one — has no price.
  const units = bookableUnits(d);
  const blocks =
    units.length > 1
      ? units
          .map(
            (u) =>
              `<div class="cit-price__unit" data-cit-unit="${esc(u.name)}">` +
              `<h3 class="cit-price__name" style="margin:26px 0 8px;font-size:1.02rem">${esc(u.name)}</h3>` +
              table +
              `</div>`,
          )
          .join("")
      : `<div class="cit-price__unit">${table}</div>`;
  const html =
    `<section class="cit-modsec" data-cit-module="pricing">` +
    `<div class="cit-modsec__in"><h2>${T(d, "Árak")}</h2>` +
    `<div class="cit-price">${blocks}</div>` +
    `</div></section>`;
  // ⛔ A CAPTION MAY ONLY DESCRIBE WHAT IS ACTUALLY ON THE SCREEN. The old one said
  // „ezek nem valós árak" about a table that carried NO prices — a disclaimer for
  // something that was not there, which reads as if numbers had been shown and
  // disowned. This one states the two facts the picture really contains: the dates
  // and the amounts are the owner's to type, and nothing here is a price.
  return asSample(
    html,
    d,
    T(d, "Minta — az időszakokat és az árakat Ön tölti ki; ezen az előnézeten szándékosan nincs egyetlen ár sem."),
  );
}

/**
 * ADR-0061 sample checklist: the facilities module in its real dress, filled ONLY with the
 * source's own offers (ADR-0338, ADR-0404) — the section carries the "Minta" pill and says
 * the owner ticks the real ones. Never generic padding; nothing sourced → the empty frame.
 */
/**
 * The facility items the page does NOT already show (11-26, quality colleague, 31/31 then Laura / BaBo): not the
 * same text, not the same facility kind (icon) as a highlight or a selling point, and not one without a facility
 * icon (an empty ring). Used for the sourced sample AND for the lead's own amenity list on the mock.
 */
export function notShownYet(d: SiteData, items: readonly string[]): string[] {
  const norm = (t: string): string => t.toLocaleLowerCase("hu").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const shown = [...(d.highlights ?? []), ...(d.usp ?? [])];
  const shownText = shown.map(norm).filter(Boolean);
  const shownKind = new Set(shown.map((t) => catalogueIdFor(t, d.amenityIconMap)).filter(Boolean));
  const seen = new Set<string>();
  return items.filter((it) => {
    const k = catalogueIdFor(it, d.amenityIconMap);
    const n = norm(it);
    // a STANDARD item only (owner 2026-11-26), not shown above, one per catalogue item
    return k !== null && !shownKind.has(k) && !seen.has(k) && Boolean(seen.add(k)) && !shownText.some((x) => x === n || x.includes(n) || n.includes(x));
  });
}

/** The facilities module is topped up to this many cards (sourced first, then STANDARD_FACILITY_FILL) — ⑬. */
export const SAMPLE_AMENITY_MIN = 4;

/** `items` topped up to SAMPLE_AMENITY_MIN with the standard catalogue items the page does not show yet (⑬). */
function withStandardFill(d: SiteData, items: readonly string[]): string[] {
  const out = [...items];
  if (out.length >= SAMPLE_AMENITY_MIN) return out;
  // The fill this lodging may wear (standardFill.ts): type-contradicted items (a kitchen at a hotel / camp site) and
  // source-denied ones are out — the MINTA mark does not unsay a fill the lodging's type contradicts (QA 12-06).
  const allowed = new Set(standardFillFor(d));
  const fill = STANDARD_FACILITY_FILL.filter((k) => allowed.has(k))
    .map((k) => catalogueLabel(k))
    .filter((l): l is string => !!l)
    .map((l) => T(d, l));
  const kinds = new Set(out.map((t) => catalogueIdFor(t, d.amenityIconMap)));
  for (const l of notShownYet(d, fill)) {
    if (out.length >= SAMPLE_AMENITY_MIN) break;
    const k = catalogueIdFor(l, d.amenityIconMap);
    if (kinds.has(k)) continue;
    kinds.add(k);
    out.push(l);
  }
  return out;
}

function amenitiesSampleBlock(d: SiteData): string {
  // Never an item the page already shows (11-26, quality colleague, 31/31 plans: Jázmin's highlights and
  // Kevikincses' about chips came back in „Amit kínálunk”) — the same text, or the same facility kind (icon) —
  // and never one without a facility icon (an empty ring stood beside „Horgászatot kedvelőknek”).
  const sourced = notShownYet(d, sampleAmenityItems(d.sampleAmenities ?? [], d.sampleAmenityDeny ?? []));
  // ALWAYS A FULL SECTION (owner 11-27 via the coordinator, ⑬: „a mock terv, szakasz nem maradhat üres”; Magic Stone
  // 7c5af613 showed „OPREMA / UZORAK” with only the note). The four 11-26 drop rules (no list next to facility highlights,
  // every sourced item already shown, a 1–3-card stub, nothing sourced → the empty frame + the „no invented service”
  // note) are replaced by ONE rule: the sourced items first, then the standard catalogue items the page does not show
  // yet, up to SAMPLE_AMENITY_MIN — marked as a sample, the owner ticks the real ones after buying.
  const items = withStandardFill(d, sourced);
  return asSample(
    listBlock(d, "amenities", T(d, "Felszereltség"), items, (t) => amenityIconSvg(t, d.amenityIconMap)),
    d,
    T(d, "Minta — a tényleges szolgáltatásait Ön jelöli be."),
  );
}

const ICON_EXT = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>`;

/** Mobile shows this many rows before "Még N program" (owner, 2026-09-23). */
const PROGRAMS_MOBILE_FIRST = 5;

/**
 * "Heti programajánló" — approved contract A (design-refs/public-site/programajanlo/).
 * Each row: date column · title · settlement + distance ("Helyben" / "N km") + weekday
 * or range · source link (§B.17 — no source, no row). The owner's OWN program
 * (ADR-0238) is the one exception: its source is the house itself, and the row SAYS
 * so ("A szállás ajánlja") instead of a link. Order = the content builder's (date
 * by default, the tenant's arrows when he used them).
 */
function programsBlock(d: SiteData): string {
  const items = (d.poi ?? []).filter((e) => e.sourceUrl || e.own);
  if (!items.length) return "";
  const lang = d.lang || "hu";
  const fmt = (o: Intl.DateTimeFormatOptions) => {
    try {
      return new Intl.DateTimeFormat(lang, { ...o, timeZone: "UTC" });
    } catch {
      return new Intl.DateTimeFormat("hu", { ...o, timeZone: "UTC" });
    }
  };
  const mon = fmt({ month: "short" });
  const dm = fmt({ month: "short", day: "numeric" });
  const wd = fmt({ weekday: "long" });
  const at = (iso: string) => new Date(`${iso}T12:00:00Z`);
  const rows = items
    .map((e, i) => {
      const when = e.end ? `${dm.format(at(e.start))} – ${dm.format(at(e.end))}` : wd.format(at(e.start));
      const dist = e.away ? "" : e.distanceKm == null ? T(d, "Helyben") : T(d, "{n} km", { n: String(e.distanceKm) });
      const link = e.sourceUrl
        ? `<a href="${esc(e.sourceUrl)}" target="_blank" rel="noopener nofollow">${esc(e.sourceHost)}${ICON_EXT}</a>`
        : "";
      const src = e.own
        ? `<p class="cit-ev__src">${T(d, "A szállás ajánlja")}${link ? ` · ${link}` : ""}</p>`
        : `<p class="cit-ev__src">${T(d, "Forrás:")} ${link}</p>`;
      // A lead plan's snapshot row carries its last day: the runtime drops it once that day has passed.
      const endAttr = d.poiSnapshot ? ` data-cit-ev-end="${esc(e.end ?? e.start)}"` : "";
      return (
        `<li class="cit-ev__row${i >= PROGRAMS_MOBILE_FIRST ? " is-more" : ""}"${endAttr}>` +
        `<div class="cit-ev__date"><b>${Number(e.start.slice(8, 10))}</b><span>${esc(mon.format(at(e.start)))}</span></div>` +
        `<div><h3>${esc(e.title)}</h3>` +
        `<p class="cit-ev__meta"><span class="cit-ev__where">${ICON_PIN}${esc(e.settlement)}</span>` +
        (dist ? `<span class="cit-ev__dist${e.distanceKm == null ? " is-here" : ""}">${esc(dist)}</span>` : "") +
        `<span>${esc(when)}</span></p>` +
        src +
        `</div></li>`
      );
    })
    .join("");
  const rest = items.length - PROGRAMS_MOBILE_FIRST;
  return (
    `<section class="cit-modsec cit-ev" data-cit-module="poi"${d.poiSnapshot ? " data-cit-ev-snapshot" : ""}><div class="cit-modsec__in">` +
    `<h2>${T(d, "Programok a környéken")}</h2>` +
    (d.poiArea
      ? `<p class="cit-ev__lead">${T(d, "A következő két hét, {area} 30 km-es körzetéből.", { area: esc(d.poiArea) })}</p>`
      : "") +
    (rest > 0 ? `<input type="checkbox" id="cit-ev-more" class="cit-ev__toggle">` : "") +
    `<ol class="cit-ev__list">${rows}</ol>` +
    (rest > 0
      ? `<label for="cit-ev-more" class="cit-ev__more">${T(d, "Még {n} program", { n: String(rest) })}</label>`
      : "") +
    `</div>` +
    // The marked sample, inert until every real row has expired (cit-runtime.js dropExpiredPrograms): the runtime puts
    // the pill on the block's own title and swaps the rows (a second <h2> would be taken out by the heading pass).
    (d.poiSnapshot
      ? `<template class="cit-ev__fallback"><span class="cit-modsec__minta">${T(d, "Minta")}</span>${programsSampleRows(d)}</template>`
      : "") +
    `</section>`
  );
}

/**
 * The mock's "Heti programajánló" — the approved A block, filled with program TYPES
 * (design-refs/public-site/programajanlo/minta/, ADR-0218 ①).
 *
 * ADR-0300 (owner's decision 2026-10-02, overrides ADR-0218 ②③): NO date and NO
 * weekday. A typed row with a real date ("okt. 3. Borkóstoló est") read as an event
 * that exists, and a lead-sentence label was too weak to undo it. The section now
 * carries the same "Minta" pill as every other sample section (ADR-0061). Still no
 * invented place, distance or source (§B.17): the where-slot says "a környéken".
 *
 * ⚠️ The runtime's shiftSampleDates() stays: mocks already SENT carry dated rows
 * (data-cit-ev-shift) and load the shared runtime — removing it would freeze their dates.
 */
function programsSampleRows(d: SiteData): string {
  const titles = [
    T(d, "Termelői piac"),
    T(d, "Borkóstoló est"),
    T(d, "Kézműves vásár"),
    T(d, "Esti koncert"),
    T(d, "Családi nap"),
    T(d, "Vezetett túra"),
    T(d, "Színházi előadás"),
    T(d, "Gasztronap"),
    T(d, "Táncház"),
    T(d, "Kiállítás-megnyitó"),
  ];
  const rows = titles
    .map(
      (title, i) =>
        `<li class="cit-ev__row cit-ev__row--type${i >= PROGRAMS_MOBILE_FIRST ? " is-more" : ""}">` +
        `<div><h3>${esc(title)}</h3>` +
        `<p class="cit-ev__meta"><span class="cit-ev__where">${ICON_PIN}${T(d, "a környéken")}</span></p></div></li>`,
    )
    .join("");
  const rest = titles.length - PROGRAMS_MOBILE_FIRST;
  // Coordinator 12-06 (§B.17): no lead line. It promised "a következő két hét valós eseményeit … dátummal és forrással"
  // above rows that have neither, and read as a promise about THESE rows; the "Minta" pill marks the section.
  return (
    `<input type="checkbox" id="cit-ev-more" class="cit-ev__toggle">` +
    `<ol class="cit-ev__list">${rows}</ol>` +
    `<label for="cit-ev-more" class="cit-ev__more">${T(d, "Még {n} program", { n: String(rest) })}</label>`
  );
}

function programsSampleBlock(d: SiteData): string {
  return (
    `<section class="cit-modsec cit-ev" data-cit-module="poi"><div class="cit-modsec__in">` +
    `<h2>${T(d, "Programok a környéken")}<span class="cit-modsec__minta">${T(d, "Minta")}</span></h2>` +
    programsSampleRows(d) +
    `</div></section>`
  );
}

function locationBlock(d: SiteData, opts: { sampleMap?: boolean } = {}): string {
  const l = d.location;
  // ADR-0061: the map is REAL content even on a mock — the lead's own coordinates or
  // address feed the click-to-load embed (privacy facade in the runtime). No location
  // config yet + sampleMap → the map still shows, because the data behind it is true.
  const showMap = l ? l.showMap !== false : opts.sampleMap === true;
  const query = showMap ? (d.geo ? `${d.geo.lat},${d.geo.lon}` : (d.contact.address ?? "")) : "";
  if (!l?.approachNote && !l?.parkingNote && !query) return "";
  return (
    `<section class="cit-modsec" data-cit-module="map"${query ? ` data-cit-query="${esc(query)}"` : ""}>` +
    `<div class="cit-modsec__in"><h2>${T(d, "Megközelítés")}</h2>` +
    // Rendered here, server-side — see mapEmbed() for why the click-to-load facade went.
    //
    // THE FRAME IS NOT ALONE IN THIS SECTION (Elek FK-004b H-1, measured 2026-09-13).
    // A third-party iframe can fail to paint, and it does so in TWO different ways —
    // both measured 2026-09-14:
    //   · it never starts (lazy-loaded 6 500 px down the page, or a slow line): the
    //     frame stays TRANSPARENT. That is what the lead was photographed receiving —
    //     a 1120×340 px framed void. The pin card sits UNDER the frame and shows
    //     through, so the box names the property instead of saying nothing.
    //   · it is refused (blocker, proxy, offline): Chromium paints its OWN opaque grey
    //     error page into the frame, which covers anything placed behind it. Nothing in
    //     the parent page can detect this — a cross-origin error page fires `load` just
    //     like a map does. So the address ALSO rides below the box, outside the frame,
    //     where no third party can paint over it.
    // Guard: scripts/lead-page-surface-check.mts ① (frame hung AND frame refused).
    (query
      ? `<div class="cit-map-box">` +
        mapEmbed(query, d.name) +
        // The card behind the frame carries the NAME only; the address belongs to the
        // row below, where it survives an opaque error page too. Putting it in both
        // printed the same street twice within 200 px whenever the frame was blank.
        `<div class="cit-map-pin">${ICON_PIN}<strong>${esc(d.name)}</strong></div></div>` +
        `<ul class="cit-modsec__grid" style="list-style:none;margin:16px 0 0;padding:0">` +
        (d.contact.address ? `<li class="cit-modsec__item">${ICON_PIN}<span>${esc(d.contact.address)}</span></li>` : "") +
        // Elek F-8 (2026-10-14): the box had no way to plan the trip — a guest on a phone wants
        // the route, not a picture. Same position the map shows; outside the frame, so it
        // works when the frame is blocked too.
        `<li class="cit-modsec__item" data-cit-route>${ICON_PIN}<a href="https://www.google.com/maps/dir/?api=1&amp;destination=${encodeURIComponent(query)}" ` +
        `target="_blank" rel="noopener">${T(d, "Útvonaltervezés ide")}</a></li></ul>`
      : "") +
    (l?.approachNote ? `<p class="cit-modsec__note">${esc(l.approachNote)}</p>` : "") +
    (l?.parkingNote
      ? `<ul class="cit-modsec__grid" style="list-style:none;margin:16px 0 0;padding:0">` +
        `<li class="cit-modsec__item">${ICON_PIN}<span>${esc(l.parkingNote)}</span></li></ul>`
      : "") +
    `</div></section>`
  );
}

function newsletterBlock(_d: SiteData, _opts: { demo?: boolean; sample?: boolean } = {}): string {
  // ⛔⛔ TULAJDONOSI DÖNTÉS 2026-09-14 (kontraktus: design-refs/tenant-site/
  // booking-price-clarity ⑩): a hírlevél-modul LEKERÜL A POLCRÓL, amíg nincs mögötte
  // működő út. Mérve: az űrlap a `/api/hirlevel` címre POST-olt, ami a nyilvános
  // kiszolgálón NEM LÉTEZIK (a teljes route-lista: /api/erdeklodes, /api/foglalas,
  // /api/velemeny, /api/sms-relay/*, /api/mock-request), és feliratkozó-tábla sincs a
  // migrációkban. A futásidő csak a `data-cit-demo` űrlapokat fogja el — élő bérlői
  // oldalon a vendég beírta a címét, megnyomta a gombot, és elhagyta az oldalt.
  // A modul közben 490 Ft/hó volt.
  //
  // ⛔ Hozzájárulás-pipát SEM teszünk rá: nem kérünk hozzájárulást olyasmihez, amit
  // nem tudunk teljesíteni — az jogi dísz lenne egy halott úton.
  //
  // A korábbi törzs (űrlap + minta-keret) szándékosan TÖRÖLVE, nem elérhetetlenné
  // téve: a holt kód ugyanúgy azt sugallná, hogy a funkció létezik. Amint a végpont +
  // tábla + megerősítő levél + leiratkozás elkészül, ez a blokk újraírandó — a modul
  // visszakapcsolása a `src/modules.ts` listájából indul.
  return "";
}

/**
 * All tenant-set module sections for this site, in a stable order, or "" when the
 * owner has set nothing. The CSS rides along only when something actually renders,
 * so a page with no configured modules is byte-identical to before.
 */
/**
 * The units the owner rents out, as cards. Only used as a FALLBACK: 7 of the 16 art
 * templates have no rooms section of their own, and a tenant who bought the rooms
 * module must not get nothing just because of which template their site drew.
 * The caller decides (see `alreadyShown`) so we never print the rooms twice.
 */
/**
 * The whole place as its own band beside the rooms — contract
 * `design-refs/tenant-site/whole-unit-band/` (owner: „C”, 2026-09-28).
 *
 * Measured before (FK-014, Három Huszár): the whole place stood FIRST in the room grid,
 * with no price and no capacity, yet with a "Foglalás" button — the guest's first read
 * was an empty card instead of the rooms' prices. The band says what it is ("Egyben is
 * kiadó", all N rooms together) and, without a price, that the owner quotes one.
 *
 * `slot`: on the 12 templates that draw their own rooms markup the band is a SEPARATE
 * `[data-cit-module="rooms"]` slot (the runtime mounts every slot on its own), inserted
 * after the template's rooms container; inside the shared fallback section it is not.
 * `data-cit-whole-mode` is the one switch the sibling thread (ADR-0257, "main": the house
 * is the only offer) reuses — one system, two states.
 */
export function wholeBandBlock(
  d: SiteData,
  phase: RenderPhase = "live",
  opts: { slot?: boolean } = {},
): string {
  const r = d.wholeBand;
  if (!r) return "";
  // The band's index follows the cards', so inside the fallback section (one slot) the
  // runtime never pairs it with a card's data.
  const idx = d.rooms?.length ?? 0;
  const n = d.rooms?.length ?? 0;
  const mode = r.wholeOnly ? "main" : "band";
  const main = mode === "main";
  const spaces = showsSpaces(d);
  const canAsk = Boolean(d.contact.email || d.contact.phone);
  const priced = Boolean(r.price);
  // ADR-0257 (contract whole-only ⑧): "main" — the house is the ONLY offer. The label says
  // so, and the sentence counts the rooms the guest sees below (never an invented figure).
  const inner =
    `<p class="cit-wholeband__brow">${main ? T(d, "Csak egyben kiadó") : T(d, "Egyben is kiadó")}</p>` +
    `<p class="cit-wholeband__t">${esc(r.name)}</p>` +
    // The spaces of a house no source counts (spaceRooms) are no „N szoba” — no count is stated (§B.17).
    (spaces
      ? ""
      : `<p class="cit-wholeband__all">${
          main
            ? T(d, "Az egész ház az Önöké: {n} szoba.", { n })
            : T(d, "Mind a {n} egység egyben — csak az Önök társaságáé.", { n })
        }</p>`) +
    (r.capacity ? `<p class="cit-wholeband__cap">${esc(r.capacity)}</p>` : "") +
    (priced
      ? `<p class="cit-wholeband__price">${esc(r.price!)}</p>`
      : `<p class="cit-wholeband__custom"><b>${T(d, "Egyedi ár")}</b>` +
        `<span>${T(d, "A szállásadó árajánlattal válaszol.")}</span></p>`);
  // ⛔ Without a price the band does not say "Foglalás": the booking box answers with a
  // quote request on this unit, so the button names what will happen — and opens the
  // details first, whose own button is "Árajánlatot kérek" (the runtime's word for it).
  // "main" without a price: the house IS the offer, so the button goes straight to the
  // booking box (which answers with a quote request on it) — "Árajánlatot kérek", the
  // box's own word; there is no other unit the details would need to be compared with.
  const cta = !canAsk
    ? ""
    : priced || main
      ? `<a class="cit-wholeband__cta" href="#cit-enquiry"` +
        (r.unitId ? ` data-cit-room-unit="${esc(r.unitId)}"` : "") +
        `>${priced ? esc(ctaLabel(d, phase)) : T(d, "Árajánlatot kérek")}</a>`
      : `<button class="cit-wholeband__cta" type="button" data-cit-room="${idx}">` +
        `${T(d, "Részletek és árajánlat")}</button>`;
  return (
    `<div class="cit-wholeband" data-cit-whole-mode="${mode}"` +
    // The popover's capacity line reads this: the sentence, not a made-up head count.
    ` data-cit-whole-all="${esc(spaces ? T(d, "Csak egyben kiadó") : main ? T(d, "{n} szoba, egyben", { n }) : T(d, "Mind a {n} egység egyben", { n }))}"` +
    (opts.slot ? ` data-cit-module="rooms"` : "") +
    `><div class="cit-wholeband__in">` +
    roomShell(d, r, idx, "cit-wholeband__txt", inner) +
    cta +
    `</div>` +
    roomDetails(d, r, idx) +
    `</div>`
  );
}

function roomsBlock(d: SiteData, phase: RenderPhase = "live"): string {
  const rooms = d.rooms ?? [];
  if (!rooms.length) return "";
  // ⛔ MÉRVE 2026-09-22: a közös tartalék kártyáin NULLA foglalás-gomb volt, vagyis a
  // hét tartalékra bízott sablonon az a folyamat — „a szobánál a Foglalásra kattintok,
  // és leugrom a naptárhoz" — EGYÁLTALÁN NEM LÉTEZETT. A 12 saját szoba-szekciót rajzoló
  // sablonon végig megvolt; itt csendben hiányzott.
  // ⛔ A FÁZIST ÁT KELL ADNI. Az első változatom `ctaLabel(d)`-t hívott (alapértelmezett
  // „live" fázis), és a MOCKON „Érdeklődés"-t írt, miközben a lap minden más gombja
  // „Foglalás"-t — pontosan az ADR-0048 egy-szó-egy-folyamat szabályának megsértése.
  // Egy IDEGEN őr (module-slot-check) fogta meg, hat sablonon.
  const canAsk = Boolean(d.contact.email || d.contact.phone);
  const cta = (r: (typeof rooms)[number], i = 0): string =>
    // ADR-0257: a presentation room is not booked — its button opens the details, whose
    // own button books the house.
    r.presentation
      ? `<button class="cit-modsec__roomcta cit-modsec__roomcta--more" type="button" data-cit-room="${i}">${T(d, "Részletek")}</button>`
      : canAsk
      ? `<a class="cit-modsec__roomcta" href="#cit-enquiry"` +
        (r.unitId ? ` data-cit-room-unit="${esc(r.unitId)}"` : "") +
        `>${esc(ctaLabel(d, phase))}</a>`
      : "";
  // ⛔ KONTRAKTUS ⑨ (ADR-0114): EGYETLEN egységnél nincs egy-kártyás rács. Mérve az
  // éles lapon: 229 px magas „Szobák, apartmanok" szekció egyetlen apró kártyával és
  // egy „6 fő" felirattal — a rács üzenete („válasszon a szobák közül") hamis, ha
  // nincs miből választani. Az „egész szállás" teljes szélességű panelt kap, és CSAK
  // azok a cellák jelennek meg, amelyekhez van adat: üres cella nem kerül ki.
  // With the whole place in its own band, a single remaining card is a ROOM — the
  // one-unit "A szállás" panel would call it the whole place.
  if (rooms.length === 1 && !d.wholeBand) {
    const r = rooms[0]!;
    const facts: [string, string][] = [];
    if (r.capacity) facts.push([T(d, "Férőhely"), r.capacity]);
    if (r.price) facts.push([T(d, "Ár"), r.price]);
    const cells = facts
      .map(([k, v]) => `<li><b>${esc(k)}</b>${esc(v)}</li>`)
      .join("");
    // ⛔ The description and the amenities are NOT on the panel (rooms-card contract
    // §1) — they open in the popover. The single unit is anchored too: without it the
    // whole-property site would be the one place where they are simply gone.
    return (
      `<section class="cit-modsec" data-cit-module="rooms">` +
      `<div class="cit-modsec__in"><h2>${T(d, "A szállás")}</h2>` +
      roomShell(
        d,
        r,
        0,
        "cit-whole",
        (r.photo?.url
          ? `<div class="cit-whole__imwrap">` +
            `<img src="${esc(r.photo.url)}" alt="${esc(r.photo.alt || r.name)}" loading="lazy" ` +
            `class="cit-whole__img">` +
            roomHint(d, r) +
            `</div>`
          : "") +
          `<div class="cit-whole__txt"><p class="cit-whole__t">${esc(r.name)}</p>` +
          (cells ? `<ul class="cit-whole__facts">${cells}</ul>` : "") +
          `</div>`,
      ) +
      (cta(r) ? `<p class="cit-whole__cta">${cta(r)}</p>` : "") +
      roomDetails(d, r, 0) +
      `</div></section>`
    );
  }
  const cards = rooms
    .map(
      (r, i) =>
        `<li class="cit-modsec__item" style="flex-direction:column;gap:6px">` +
        roomShell(
          d,
          r,
          i,
          "cit-modsec__room",
          // The card wears the unit's photo when there is one — imagery is where the
          // wow lives (ADR-0059/0061), on the shared fallback card too.
          (r.photo?.url
            ? `<div class="cit-modsec__roomim">` +
              `<img src="${esc(r.photo.url)}" alt="${esc(r.photo.alt || r.name)}" loading="lazy" ` +
              `style="width:100%;aspect-ratio:3/2;object-fit:cover;display:block;` +
              `border-radius:calc(var(--cit-radius) * 0.4)">` +
              roomHint(d, r) +
              `</div>`
            : "") +
            `<strong>${esc(r.name)}</strong>` +
            (r.capacity ? `<span style="color:var(--cit-muted)">${esc(r.capacity)}</span>` : "") +
            (r.price ? `<span style="font-weight:600">${esc(r.price)}</span>` : "") +
            (r.presentation ? "" : mealChips(d, r.unitId)),
        ) +
        cta(r, i) +
        roomDetails(d, r, i) +
        `</li>`,
    )
    .join("");
  return (
    `<section class="cit-modsec" data-cit-module="rooms">` +
    // ADR-0257 (contract whole-only A): "main" — the house leads, its rooms follow under
    // their own sub-heading, so the guest reads the offer first and then what is in it.
    // Spaces (spaceRooms): „A szállás”, its spaces, then the one offer — the whole place, let only as one.
    `<div class="cit-modsec__in"><h2>${showsSpaces(d) ? T(d, "A szállás") : d.wholeBand?.wholeOnly ? T(d, "A ház és a szobái") : T(d, "Szobák, apartmanok")}</h2>` +
    // "band" follows the rooms; "main" (ADR-0257: the house is the only offer) leads them.
    (d.wholeBand?.wholeOnly && !showsSpaces(d)
      ? wholeBandBlock(d, phase) + `<h3 class="cit-modsec__sub">${T(d, "A ház szobái")}</h3>`
      : "") +
    `<ul class="cit-modsec__grid" style="list-style:none;margin:0;padding:0">${cards}</ul>` +
    (d.wholeBand && (!d.wholeBand.wholeOnly || showsSpaces(d)) ? wholeBandBlock(d, phase) : "") +
    `</div></section>`
  );
}

/**
 * "Írjon véleményt" — the collection form (ADR-0046).
 *
 * WHY IT IS A PLAIN FORM POST and not a hydrated widget: it must work without JS,
 * like the newsletter block, and a guest typing on a phone should not depend on a
 * script having loaded.
 *
 * WHY IT LIVES HERE AND NOT IN THE 16 REVIEW SECTIONS: those only render when
 * reviews already exist, so a tenant switching the module on would have nowhere to
 * receive the FIRST one — the form would appear only once it was no longer needed.
 */
function reviewFormMarkup(d: SiteData, opts: { demo?: boolean; sample?: boolean } = {}): string {
  const f = d.reviewForm ?? (opts.sample ? {} : null);
  if (!f) return "";
  const units = f.units ?? [];
  const unitPicker = units.length
    ? `<label class="cit-rev-f__lbl">${T(d, "Hol szállt meg nálunk?")}` +
      `<select name="unit"><option value="">${T(d, "Az egész szállásra vonatkozik")}</option>` +
      units.map((u) => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join("") +
      `</select></label>`
    : "";

  // A native <select> beats a custom star widget on a phone: it is the OS picker,
  // it is reachable by screen readers, and it cannot break without JS.
  const scale: [number, string][] = [
    [5, T(d, "5 — Kiváló")],
    [4, T(d, "4 — Jó")],
    [3, T(d, "3 — Megfelelő")],
    [2, T(d, "2 — Gyenge")],
    [1, T(d, "1 — Rossz")],
  ];

  // ADR-0061: on the mock the form is try-able end to end but never posts —
  // the runtime intercepts submit and answers with this message.
  const demoAttr = opts.demo
    ? ` data-cit-demo="${esc(T(d, "Ez kipróbálás volt — az éles oldalon a vélemény Önhöz érkezik jóváhagyásra."))}"`
    : "";
  // ⛔ §B.17 — THE PAGE MAY NOT CLAIM TO RECORD WHAT IT DOES NOT RECORD (Elek
  // FK-004b, 2026-09-13). On the mock this form posts nowhere: the runtime swallows
  // the submit and answers with `data-cit-demo`. That answer arrives AFTER the
  // visitor has typed their name, their experience and their e-mail address and
  // ticked a consent box — so up to that point the only sentence under the button
  // promised publication ("a véleménye azután jelenik meg…"), which is true of the
  // live site and false of this page. The honest sentence has to stand BEFORE the
  // click, next to the button, not in the dismissal that follows it.
  const afterSubmit = opts.demo
    ? T(d, "Ez egy előnézet: a beküldés most nem rögzít és nem küld el semmit.")
    : T(d, "A véleménye azután jelenik meg, hogy a szállásadó jóváhagyta.");
  return (
    `<form class="cit-rev-f" method="POST" action="/api/velemeny"${demoAttr}>` +
    `<label class="cit-rev-f__lbl">${T(d, "Az Ön neve")}` +
    `<input type="text" name="name" required maxlength="160"></label>` +
    `<label class="cit-rev-f__lbl">${T(d, "Értékelés")}` +
    `<select name="rating" required>` +
    scale.map(([v, l]) => `<option value="${v}">${l}</option>`).join("") +
    `</select></label>` +
    unitPicker +
    `<label class="cit-rev-f__lbl cit-rev-f__wide">${T(d, "Az élménye")}` +
    `<textarea name="body" required rows="4" maxlength="2000"></textarea></label>` +
    `<label class="cit-rev-f__lbl">${T(d, "E-mail cím (nem jelenik meg)")}` +
    `<input type="email" name="email" maxlength="200"></label>` +
    // ADR-0110 ⑤: HERE consent really is the legal basis — publishing a name is not
    // needed to answer anything, the visitor chooses it (GDPR 6(1)(a)). So this one IS
    // a tick-box, it blocks submission, and /api/velemeny rejects a post without it:
    // a client-side `required` is a hint, not a gate.
    `<label class="cit-rev-f__consent cit-rev-f__wide">` +
    `<input type="checkbox" name="consent" value="1" required>` +
    `<span>${T(d, "Hozzájárulok, hogy a nevem és a véleményem megjelenjen a honlapon.")} ` +
    `<a href="/adatvedelem">${T(d, "Adatkezelési tájékoztató")}</a></span></label>` +
    `<div class="cit-rev-f__wide">` +
    `<button class="cit-btn" type="submit">${T(d, "Vélemény elküldése")}</button>` +
    `<p class="cit-modsec__note">${afterSubmit}</p>` +
    `</div></form>`
  );
}

/** The sample note the mock's review form carries (ADR-0061, §B.17). */
function reviewFormSampleNote(d: SiteData): string {
  return T(d, "Minta — az éles oldalon a vendégei ezen az űrlapon írnak véleményt, és Ön hagyja jóvá őket.");
}

/**
 * The standalone "write a review" section — used when the page already shows real
 * reviews (the template's own review section carries them). With no reviews yet the
 * form lives inside the reviews card instead (reviewsPendingBlock, decision B).
 */
function reviewFormBlock(d: SiteData, opts: { demo?: boolean; sample?: boolean } = {}): string {
  const form = reviewFormMarkup(d, opts);
  if (!form) return "";
  const html =
    `<section class="cit-modsec" data-cit-module="review-form">` +
    `<div class="cit-modsec__in">` +
    `<h2>${T(d, "Járt már nálunk? Írja meg, milyen volt")}</h2>` +
    form +
    `</div></section>`;
  // The newsletter and the price table next to it BOTH carry the "Minta" pill; this
  // form — the one that asks for a name, an e-mail and a consent tick — carried
  // nothing. The lead read an unmarked, live-looking guest form on a page where
  // everything else was labelled. Same helper, same dress as the other samples.
  return opts.sample ? asSample(html, d, reviewFormSampleNote(d)) : html;
}

/**
 * The Google rating as a NUMBER, with the click going to Google's own reviews
 * (ADR-0046). The texts are NOT copied: Places content may not be stored, and
 * fetching it per view costs more than the module sells for. The link doubles as
 * the attribution the policy requires.
 *
 * Only renders when the data layer already applied both gates (match confidence +
 * freshness) — a badge is a factual claim about this business (§B.17).
 */
function googleRatingBlock(d: SiteData, ratingAlreadyLinked = false): string {
  const g = d.googleRating;
  // The template's own review section already shows this number with the same link.
  if (!g || ratingAlreadyLinked) return "";
  const value = g.value.toLocaleString(numberLocale(d.lang), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return (
    `<section class="cit-modsec" data-cit-module="google-rating">` +
    `<div class="cit-modsec__in">` +
    `<a class="cit-grat" href="${esc(g.url)}" target="_blank" rel="noopener nofollow" data-cit-popup="reviews">` +
    `<span class="cit-grat__icon">${ICON_STAR}</span>` +
    `<span class="cit-grat__num">${esc(value)}</span>` +
    `<span class="cit-grat__meta">${T(d, "{count} Google-értékelés", { count: g.count })}` +
    `<em>${T(d, "Megnézem a Google-on")}</em></span>` +
    `</a></div></section>`
  );
}

/**
 * WHERE a module block belongs on the page (ADR-0047).
 *
 * Until now every block was concatenated into ONE lump dropped in front of the
 * enquiry slot. Measured consequence: on `editorial` the enquiry slot sits near the
 * TOP (it is the coupon), so ten modules landed ahead of the gallery and the
 * reviews — the template's composition broken by a uniform grey list, live pages
 * included. A paid module has to look like part of the site, not an appendix.
 *
 * FOUR slots, not one per module. Ten slots would mean ten decisions per template
 * (160 in total, and the 17th template silently wrong); four MEANINGFUL groups is
 * one line each per template and still puts every block somewhere sensible.
 */
export type ModuleSlot = "showcase" | "trust" | "practical" | "closing";

export const MODULE_SLOTS: readonly ModuleSlot[] = ["showcase", "trust", "practical", "closing"];

/** The marker a template plants where a slot's blocks should be rendered. */
export function slotMarker(slot: ModuleSlot): string {
  return `<div data-cit-slot="${slot}"></div>`;
}

/**
 * Module blocks grouped by slot. Empty groups are omitted, so a template with
 * nothing to place in a slot renders byte-identically to before.
 */
/**
 * The honest stand-in where guest reviews will go (ADR-0048).
 *
 * WHAT THIS REPLACES: the engine used to fill an empty review section with
 * SAMPLE_REVIEWS — three invented quotes attributed to "Péter" and "a Kovács
 * család", on a REAL business's page, directly under that business's REAL Google
 * average. The combination read as "three of those 143 reviews". The sample marker
 * existed but sat ~1200 characters below, off-screen at the moment of reading.
 *
 * Invented praise about a named business is not a placeholder, it is a false claim
 * (§B.17). What replaces it is stronger anyway: the owner's ACTUAL Google rating,
 * plus a plain sentence about what the section will hold.
 */
/** Booking's MOBILE page shows its reviews in this block (measured live 12-14; the desktop panel is #tab-reviews). */
export const BOOKING_MOBILE_REVIEWS_ANCHOR = "#reviews-block-mobile";
export function bookingMobileReviewsUrl(url: string): string {
  return `${url.split("#")[0]}${BOOKING_MOBILE_REVIEWS_ANCHOR}`;
}
/** A phone's browser gets the mobile anchor of a portal link (data-cit-mobile-href); without JS the desktop one stays. */
const MOBILE_HREF_JS =
  `<script data-cit-mobile-href>(function(){if(!/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent))return;` +
  `document.querySelectorAll('a[data-cit-mobile-href]').forEach(function(a){a.href=a.getAttribute('data-cit-mobile-href')})})()</script>`;

const ICON_PREV = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>`;
const ICON_NEXT = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>`;
/** The swipe row's arrows + dots (desktop arrows, phone swipe). Without JS the row still scrolls by hand. */
const QUOTE_ROW_JS =
  `<script data-cit-gq>(function(){document.querySelectorAll('[data-cit-quotes]').forEach(function(w){` +
  `var row=w.querySelector('.cit-gq__row'),dots=w.querySelectorAll('.cit-gq__dots i'),b=w.querySelectorAll('.cit-gq__btn'),nav=w.querySelector('.cit-gq__nav');` +
  `if(!row||!nav)return;nav.hidden=false;` +
  `function upd(){var c=row.children,best=0,bd=1e9;for(var i=0;i<c.length;i++){var x=Math.abs(c[i].offsetLeft-row.offsetLeft-row.scrollLeft);if(x<bd){bd=x;best=i}}` +
  `var end=row.scrollLeft+row.clientWidth>=row.scrollWidth-4;if(end)best=c.length-1;` +
  `for(var j=0;j<dots.length;j++)dots[j].classList.toggle('on',j===best);b[0].disabled=row.scrollLeft<=2;b[1].disabled=end}` +
  `row.addEventListener('scroll',upd,{passive:true});addEventListener('resize',upd);` +
  `[].forEach.call(b,function(x){x.addEventListener('click',function(){row.scrollBy({left:(+x.getAttribute('data-d'))*(row.children[0].offsetWidth+12),behavior:'smooth'})})});` +
  `upd()})})()</script>`;

/**
 * The swipeable quote row (owner 12-14, design-refs/console/vendeg-idezetek, variant B): one card per quote —
 * the source's mark and label, the review's OWN score on the source's scale, the words (verbatim, a cut marked
 * „[…]”), first name · month, and „Teljes vélemény a …-on ↗” to the source's review page. A sample (outreach plan)
 * wears the „Minta” pill and says so under the row. No quote → "" (no row, no emphasis).
 */
function guestQuoteRow(d: SiteData, quotes: readonly GuestQuote[]): string {
  if (!quotes.length) return "";
  const label: Record<GuestQuote["source"], string> = {
    google: T(d, "Google-vendég"),
    booking: T(d, "Booking-vendég"),
    airbnb: T(d, "Airbnb-vendég"),
  };
  const more: Record<GuestQuote["source"], string> = {
    google: T(d, "Teljes vélemény a Google-on"),
    booking: T(d, "Teljes vélemény a Bookingon"),
    airbnb: T(d, "Teljes vélemény az Airbnb-n"),
  };
  const month = new Intl.DateTimeFormat(numberLocale(d.lang), { year: "numeric", month: "long" });
  const ext = ICON_EXT;
  const star = ICON_STAR;
  const num = (v: number): string => v.toLocaleString(numberLocale(d.lang), { maximumFractionDigits: 1 });
  const cards = quotes.map((q) => {
    const v = num(q.rating ?? 0);
    const score =
      q.rating === undefined
        ? "" // a curated pick without its own score (GuestQuote.curated): no number is invented
        : q.scale === 10
        ? `<span class="cit-gq__score" role="img" aria-label="${esc(T(d, "{value} / 10", { value: v }))}"><span class="cit-gq__b10">${esc(v)}</span><small>/ 10</small></span>`
        : `<span class="cit-gq__score" role="img" aria-label="${esc(T(d, "{value} / 5 csillag", { value: v }))}">${star}${esc(v)}<small>/ 5</small></span>`;
    const t = Date.parse(q.at ?? "");
    const who = q.sample
      ? T(d, "Vendég")
      : [quoteFirstName(q.author), Number.isFinite(t) ? month.format(new Date(t)) : ""].filter(Boolean).map(esc).join(" · ");
    const mobile = q.source === "booking" ? ` data-cit-mobile-href="${esc(bookingMobileReviewsUrl(q.url))}"` : "";
    return (
      `<figure class="cit-gq__q${q.sample ? " cit-gq__q--sample" : ""}" data-cit-quote="${q.source}">` +
      `<div class="cit-gq__head">${SOURCE_MARK[q.source]}<span class="cit-gq__src">${label[q.source]}</span>` +
      (q.sample ? `<span class="cit-modsec__minta">${T(d, "Minta")}</span>` : "") +
      score +
      `</div>` +
      `<blockquote>${esc(shortenQuote(q.text))}</blockquote>` +
      `<figcaption><span>${who}</span>` +
      `<a href="${esc(q.url)}" target="_blank" rel="noopener nofollow"${mobile}>${more[q.source]}${ext}</a></figcaption>` +
      `</figure>`
    );
  });
  const nav =
    quotes.length > 1
      ? `<div class="cit-gq__nav" hidden>` +
        `<button type="button" class="cit-gq__btn" data-d="-1" aria-label="${esc(T(d, "Előző"))}">${ICON_PREV}</button>` +
        `<span class="cit-gq__dots">${quotes.map((_, i) => `<i${i ? "" : ` class="on"`}></i>`).join("")}</span>` +
        `<button type="button" class="cit-gq__btn" data-d="1" aria-label="${esc(T(d, "Következő"))}">${ICON_NEXT}</button>` +
        `</div>`
      : "";
  return (
    `<div class="cit-gq" data-cit-quotes>` +
    `<div class="cit-gq__row" tabindex="0" role="region" aria-label="${esc(T(d, "Vendégek szavai, lapozható"))}">${cards.join("")}</div>` +
    nav +
    `</div>` +
    (quotes.some((q) => q.sample)
      ? `<p class="cit-modsec__note">${T(d, "Minta — az éles oldalon itt a szállás valódi vendég-véleményei állnak, szó szerint, a forrás linkjével.")}</p>`
      : "") +
    (nav ? QUOTE_ROW_JS : "")
  );
}

function reviewsPendingBlock(
  d: SiteData,
  opts: { ratingAlreadyLinked?: boolean; demo?: boolean; sampleForm?: boolean; sampleQuotes?: boolean } = {},
): string {
  if (d.reviews?.length) return ""; // real words — nothing to stand in for
  // Either source is the SAME real Google number: `googleRating` on a live tenant
  // page (gated on match confidence + freshness), `rating` on a mock built from the
  // lead or read by the Magellan scout. Both are facts about this business.
  const g = d.googleRating ?? (d.rating?.count ? { value: d.rating.value, count: d.rating.count } : null);
  const url = d.googleRating?.url ?? d.rating?.url ?? "";
  // The template's own review section, right above the trust slot, already states the
  // number with the link (walk-through, gate-opening): never say it twice (ADR-0057 ②).
  const showScore = Boolean(g) && !opts.ratingAlreadyLinked;
  const bk = d.bookingRating ?? null;
  const ab = d.airbnbRating ?? null;
  const form = reviewFormMarkup(d, { demo: opts.demo, sample: opts.sampleForm });
  // GUEST QUOTES (owner 12-14, design-refs/console/vendeg-idezetek; 12-16 ADR-0614 amended): the outreach plan quotes
  // the stored Booking / Airbnb guests verbatim and shows MARKED SAMPLES for the rest of the sources its score card
  // names (Google always); a subscriber's page shows the stored real words of every source.
  const quotes = opts.sampleQuotes
    ? planGuestQuotes(d, { google: g && url ? url : undefined, booking: bk?.url, airbnb: ab?.url })
    : pickGuestQuotes(d.guestQuotes ?? []);

  // ⛔ DECISION B (owner, 2026-11-05 — design-refs/tenant-site/reviews-card): the
  // section used to be a small static badge, then a sentence ABOUT the section ("Itt a
  // vendégek véleményei jelennek meg…"), then a second section with its own heading
  // and an always-open form. On the live Duna Vibe House page that read as a
  // placeholder nobody finished, the badge could not be clicked, and two tall empty
  // bands framed it. Now: ONE card — the real number with honest stars, "read them on
  // Google", "write one" — and the form opens beneath it in the same section.
  if (!showScore && !bk && !ab && !form && !quotes.length) {
    // Nothing real to show (no Google number, collection switched off). Keep the anchor
    // a template's "Vélemények" nav link targets, with the plain sentence it always had.
    return (
      `<section class="cit-modsec" id="t-reviews" data-cit-module="reviews-pending">` +
      `<div class="cit-modsec__in">` +
      `<h2>${T(d, "Vendégek véleménye")}</h2>` +
      `<p class="cit-modsec__note" style="margin-top:0">` +
      `${T(d, "Itt a vendégek véleményei jelennek meg. Minden vélemény valódi vendégtől származik, és közzététel előtt a szállásadó hagyja jóvá.")}</p>` +
      `</div></section>`
    );
  }

  let card = "";
  if (bk || ab || (showScore && g) || quotes.length) {
    const fmt = (v: number): string =>
      v.toLocaleString(numberLocale(d.lang), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const gShown = showScore && g ? g : null;
    const value = gShown ? fmt(gShown.value) : "";
    // §B.17 — the same honest star count every star row on the page uses (4,4 → 4).
    const on = gShown ? honestStars({ rating: { value: gShown.value } }) : 0;
    const stars = [0, 1, 2, 3, 4]
      .map((i) => ICON_STAR.replace("<svg ", `<svg class="${i < on ? "on" : "off"}" `))
      .join("");
    const acts =
      // With a Booking score the Google link lives inside the score (link or pill) — once on the page (rating-once).
      (url && gShown && !bk && !ab
        ? `<a class="cit-btn" href="${esc(url)}" target="_blank" rel="noopener nofollow" data-cit-popup="reviews">` +
          // A non-breaking hyphen: at 390 px the label broke as "GOOGLE- / ON".
          `${T(d, "Vélemények a Google-on").replace(/-/g, "\u2011")}</a>`
        : "") +
      // Hidden until the runtime wires it: without JS the form simply stands open below.
      (form
        ? `<button type="button" class="cit-btn cit-rvc__write" data-cit-rev-open="cit-rev-write" hidden>` +
          `${T(d, "Én is írok")}</button>`
        : "");
    // No Booking score: the card is byte-identical to the Google card it always was.
    const googleNum =
      `<span class="cit-rvc__num">${esc(value)}</span>` +
      `<span class="cit-rvc__stars" role="img" aria-label="${esc(T(d, "{value} / 5 csillag", { value }))}">${stars}</span>`;
    const googleCount = gShown
      ? `<p class="cit-rvc__count">${T(d, "{count} vendég értékelte a Google-on", { count: gShown.count ?? 0 })}</p>`
      : "";
    let score: string;
    if (!bk && !ab && !gShown) {
      // Quotes under a number the template already stated above (ratingAlreadyLinked): no second score here.
      score = "";
    } else if (!bk && !ab) {
      score = `<div class="cit-rvc__score">${googleNum}${googleCount}</div>`;
    } else {
      // VARIANT C (owner 12-12) + B for the third source (owner 12-14, Airbnb with stars): the source with the MOST
      // reviews is the big number with its own link, the others small linked pills — side by side, wrapping on a phone.
      // A tie keeps the earlier source in front (Google, Booking, Airbnb: the card as it was). A template that already
      // states the Google number with its link (ratingAlreadyLinked) gets the portal scores alone — Google is said once.
      const ext = ICON_EXT.replace("<svg ", `<svg class="cit-rvc__ext" `);
      const link = (href: string, label: string, popup = ""): string =>
        `<a class="cit-rvc__link" href="${esc(href)}" target="_blank" rel="noopener nofollow"${popup}>${label}${ext}</a>`;
      const pill = (href: string, attrs: string, logo: string, num: string, count: number): string =>
        `<a class="cit-rvc__pill" href="${esc(href)}" target="_blank" rel="noopener nofollow"${attrs}>` +
        `<span class="cit-rvc__logo">${logo}</span><span class="cit-rvc__pv">${num} · ` +
        `${T(d, "{count} értékelés", { count })}</span>${ext}</a>`;
      type Src = { readonly count: number; readonly main: string; readonly pill: string };
      const srcs: Src[] = [];
      if (gShown) {
        srcs.push({
          count: gShown.count ?? 0,
          main:
            `<div class="cit-rvc__row">${googleNum}</div>` +
            `<p class="cit-rvc__count">${T(d, "{count} vendég értékelte a Google-on", { count: gShown.count ?? 0 })}` +
            (url ? ` · ${link(url, T(d, "Vélemények a Google-on"), ` data-cit-popup="reviews"`)}` : "") +
            `</p>`,
          pill: url ? pill(url, ` data-cit-popup="reviews"`, "Google", `<b>${esc(value)}</b> ★`, gShown.count ?? 0) : "",
        });
      }
      if (bk) {
        // THE LINK OPENS THE REVIEWS (owner 12-14, „tud nyitni mint a google értékelés?”): the desktop page opens its
        // review panel on #tab-reviews, the mobile page (Booking serves it by user agent) scrolls to
        // #reviews-block-mobile — measured live 12-14 (ADR-0610). The phone gets its own anchor from the script below.
        const bkValue = fmt(bk.value);
        const bkMobile = ` data-cit-mobile-href="${esc(bookingMobileReviewsUrl(bk.url))}"`;
        srcs.push({
          count: bk.count,
          main:
            `<span class="cit-rvc__logo">Booking.com</span>` +
            `<div class="cit-rvc__row"><span class="cit-rvc__num">${esc(bkValue)}</span><span class="cit-rvc__of">/ 10</span></div>` +
            `<p class="cit-rvc__count">${T(d, "{count} vendég értékelte a Bookingon", { count: bk.count })} · ` +
            `${link(bk.url, T(d, "Vélemények a Bookingon"), bkMobile)}</p>`,
          pill: pill(bk.url, bkMobile, "Booking.com", `<b>${esc(bkValue)}</b> / 10`, bk.count),
        });
      }
      if (ab) {
        // Airbnb (owner 12-14, variant B): a five-point score, so the same honest stars as Google; the link opens the
        // listing's reviews (/rooms/<id>/reviews: desktop dialog, phone page — measured live 12-14, ADR-0610).
        const abValue = fmt(ab.value);
        const abOn = honestStars({ rating: { value: ab.value } });
        const abStars = [0, 1, 2, 3, 4]
          .map((i) => ICON_STAR.replace("<svg ", `<svg class="${i < abOn ? "on" : "off"}" `))
          .join("");
        srcs.push({
          count: ab.count,
          main:
            `<span class="cit-rvc__logo">Airbnb</span>` +
            `<div class="cit-rvc__row"><span class="cit-rvc__num">${esc(abValue)}</span>` +
            `<span class="cit-rvc__stars" role="img" aria-label="${esc(T(d, "{value} / 5 csillag", { value: abValue }))}">${abStars}</span></div>` +
            `<p class="cit-rvc__count">${T(d, "{count} vendég értékelte az Airbnb-n", { count: ab.count })} · ` +
            `${link(ab.url, T(d, "Vélemények az Airbnb-n"))}</p>`,
          pill: pill(ab.url, "", "Airbnb", `<b>${esc(abValue)}</b> ★`, ab.count),
        });
      }
      const main = srcs.reduce((m, x) => (x.count > m.count ? x : m));
      const pills = srcs.filter((x) => x !== main && x.pill).map((x) => x.pill);
      score =
        `<div class="cit-rvc__score cit-rvc__score--multi"><div class="cit-rvc__src">` +
        main.main +
        (pills.length === 1 ? `<div>${pills[0]}</div>` : pills.length ? `<div class="cit-rvc__pills">${pills.join("")}</div>` : "") +
        `</div></div>`;
    }
    const quoteRow = guestQuoteRow(d, quotes);
    card =
      `<div class="cit-rvc${quoteRow ? " cit-rvc--quotes" : ""}">` +
      score +
      (bk || quotes.some((q) => q.source === "booking") ? MOBILE_HREF_JS : "") +
      (acts ? `<div class="cit-rvc__acts">${acts}</div>` : "") +
      quoteRow +
      `</div>`;
  }

  // The form keeps its own module anchor (review-form) on a wrapper, so the
  // unbought-module cut and the paid-anchor checks find it exactly as before.
  const write = form
    ? `<div class="cit-rvc__wr" id="cit-rev-write" data-cit-module="review-form">` +
      `<p class="cit-rvc__intro">${T(d, "Járt már nálunk? Írja meg, milyen volt")}` +
      (opts.sampleForm ? `<span class="cit-modsec__minta">${T(d, "Minta")}</span>` : "") +
      `</p>` +
      form +
      (opts.sampleForm ? `<p class="cit-modsec__note">${esc(reviewFormSampleNote(d))}</p>` : "") +
      `</div>`
    : "";

  // Stable anchor so a template's "Vélemények" nav link always has a target here (the
  // real-reviews section carries the same id; the two are mutually exclusive).
  return (
    `<section class="cit-modsec" id="t-reviews" data-cit-module="reviews-pending">` +
    `<div class="cit-modsec__in">` +
    `<h2>${T(d, "Vendégek véleménye")}</h2>` +
    card +
    write +
    `</div></section>`
  );
}

/**
 * The FULL booking surface — form + availability calendar — as a native-styled
 * section in the page's CLOSING zone (ADR-0062 konverziós dramaturgia): the guest
 * meets it at the decision point, after the wow and the offer, never on the first
 * screen. The template-placed band (templateKit.bookingSlot) only JUMPS here.
 * The inner div is the runtime's hydration target; its static content is the
 * no-JS fallback CTA ladder. Demo mode (mock): sample units with non-bookable ids.
 */
function bookingSectionBlock(d: SiteData, opts: { sample?: boolean } = {}): string {
  const b = d.booking;
  if (!b && !opts.sample) return "";
  const email = d.contact.email ?? "";
  const phone = d.contact.phone ?? "";
  const demoUnits = b
    ? null
    : bookableUnits(d).map((r, i) => {
        const cap = /^\d+/.exec(r.capacity ?? "");
        return { id: `minta-${i + 1}`, name: r.name, ...(cap ? { capacity: Number(cap[0]) } : {}) };
      });
  // SAMPLE render (module not owned — preview/mock) always carries the demo
  // flag, even when the tenant already HAS booking config: the runtime then
  // shows the clearly-labelled minta-foglaltság instead of the real (typically
  // empty) availability. Measured 2026-09-08: the Dencs preview rendered an
  // all-free calendar because a default unit existed, so the sample days the
  // owner expected never appeared. Real config still lends its units/limits so
  // the preview looks like THEIR page, not a generic one.
  const attrs =
    b && !opts.sample
      ? ` data-cit-units="${esc(JSON.stringify(b.units))}"` +
        ` data-cit-min-nights="${b.minNights}" data-cit-max-nights="${b.maxNights}"` +
        ` data-cit-horizon="${b.horizonMonths}" data-cit-lead-days="${b.leadTimeDays}"` +
        (b.responseNote ? ` data-cit-note="${esc(b.responseNote)}"` : "") +
        // ⛔ KONTRAKTUS ④ + három állapot: az attribútum akkor kerül ki, ha a tulaj
        // NYILATKOZOTT — a 0 is nyilatkozat („nálam nincs IFA"). Hiányzó attribútum =
        // nem tudjuk. Egy szám, amit nem ő írt be, nem jelenhet meg a neve mellett.
        (b.touristTaxPerPersonNight === undefined
          ? ""
          : ` data-cit-ifa="${esc(String(b.touristTaxPerPersonNight))}"`) +
        // ADR-0450: no attribute = the Hungarian rule (every HU page unchanged).
        (b.touristTaxRule === "none" ? ` data-cit-tax-rule="none"` : "") +
        (b.timeZone ? ` data-cit-tz="${esc(b.timeZone)}"` : "") +
        (b.priceIncludes ? ` data-cit-includes="${esc(b.priceIncludes)}"` : "") +
        mealsAttr(d)
      : b
        ? ` data-cit-demo="1" data-cit-units="${esc(JSON.stringify(b.units))}"` +
          ` data-cit-min-nights="${b.minNights}" data-cit-max-nights="${b.maxNights}"` +
          ` data-cit-horizon="${b.horizonMonths}" data-cit-lead-days="${b.leadTimeDays}"` +
          demoCurrencyAttr(d)
        : ` data-cit-demo="1" data-cit-units="${esc(JSON.stringify(demoUnits))}"` +
          ` data-cit-min-nights="1" data-cit-max-nights="30"` +
          ` data-cit-horizon="12" data-cit-lead-days="0"` +
          demoCurrencyAttr(d);
  const fallback = email
    ? `<p class="cit-modsec__note" style="margin:0 0 12px">${T(d, "Küldjön foglalási kérést — a szállásadó visszaigazolja.")}</p>` +
      `<a class="cit-btn" href="mailto:${esc(email)}">${T(d, "Foglalási kérés küldése")}</a>`
    : phone
      ? `<a class="cit-btn" href="tel:${esc(phone.replace(/\s+/g, ""))}">${T(d, "Hívás: {phone}", { phone: esc(phone) })}</a>`
      : `<span class="cit-btn cit-btn-disabled">${T(d, "Kapcsolat hamarosan")}</span>`;
  // The SECTION carries the booking module's own anchor (the inner div keeps
  // "booking" for the runtime): the configurator must be able to show/hide the
  // paid calendar surface, and the enquiry backbone shares the "booking" anchor.
  return (
    `<section class="cit-modsec" id="cit-booking" data-cit-module="booking-section">` +
    `<div class="cit-modsec__in">` +
    // ⛔ KONTRAKTUS ⑧: ez volt az EGYETLEN modul-szekció cím nélkül. Mérve az éles
    // generált lapon: 100 px üres sáv állt a kártya fölött (390-en és 1280-on is) —
    // pontosan ott, ahol minden más szekció a saját <h2>-jét hordja.
    `<h2>${T(d, "Foglalás")}</h2>` +
    `<div data-cit-module="booking" data-cit-variant="request" data-cit-name="${esc(d.name)}"${
      email ? ` data-cit-email="${esc(email)}"` : ""
    }${phone ? ` data-cit-phone="${esc(phone)}"` : ""}${attrs}>${fallback}</div>` +
    `</div></section>`
  );
}

export function moduleSectionGroups(
  d: SiteData,
  opts: {
    roomsAlreadyShown?: boolean;
    /** The template's own output already links the Google rating (measured in render.ts):
     *  the shared badge would state the same number twice (ADR-0057 ②). */
    ratingAlreadyLinked?: boolean;
    sellingLeftover?: readonly string[];
    /** ADR-0061: module ids to render as MARKED, native-styled sample sections
     *  when the data is absent (mock all-in). Never overrides real data. */
    samples?: ReadonlySet<string>;
    /** ADR-0061: mock forms are try-able but never submit (runtime intercept). */
    demo?: boolean;
    /** Owner 12-14: the outreach plan's quote row shows MARKED SAMPLES, never the property's real words. */
    sampleQuotes?: boolean;
  } = {},
): { css: string; groups: Partial<Record<ModuleSlot, string>> } {
  const s = opts.samples ?? new Set<string>();
  const bySlot: Record<ModuleSlot, string[]> = {
    // What the guest is buying: the rooms, what they cost, what is included.
    // ADR-0059 §1: the usp/amenities DATA is woven into the template's native
    // selling-points section before render (render.ts weave); the shared block here
    // renders ONLY the measured leftover — the items the template's own section did
    // not fit. One merged block, never a second section of the same content type.
    showcase: [
      // ADR-0061: a template with no native rooms section still demos the rooms
      // module — the shared card block, dressed with the lead's real photos and
      // marked as sample (the same cards the 9 native templates show).
      opts.roomsAlreadyShown
        ? ""
        : d.rooms?.length
          ? roomsAreSample(d) && opts.demo
            ? asSample(roomsBlock(d, "mock"), d, T(d, "Minta — ide az Ön szobái, fotói és árai kerülnek."))
            : roomsBlock(d, opts.demo ? "mock" : "live")
          : s.has("rooms")
            ? ((rs) =>
                // ⑱ the sample rooms block always stands; picture-less cards wear a marked stock bedroom (withStockCards)
                asSample(roomsBlock({ ...d, rooms: rs }, opts.demo ? "mock" : "live"), d, T(d, "Minta — ide az Ön szobái, fotói és árai kerülnek.")))(sampleRooms(d))
            : "",
      d.amenities?.length
        ? // Per-item icons — the same 70-icon catalogue the admin picker uses
          // (owner order 2026-08-27); free-text falls back to the keyword matcher.
          // On the MOCK: only what the page does not show yet (Laura, BaBo 11-26: „Légkondicionálás”, „Grillezési
          // lehetőség” word for word under „Egy pillantásra” and again here) — nothing new → no block.
          // ⑬ (owner 11-27): on the mock a short or fully-shown list is TOPPED UP with standard items (marked), never dropped.
          ((items) =>
            items.length ? listBlock(d, "amenities", T(d, "Felszereltség"), items, (t) => amenityIconSvg(t, d.amenityIconMap)) : "")(
            opts.demo ? withStandardFill(d, notShownYet(d, d.amenities)) : [...d.amenities],
          )
        : s.has("amenities")
          ? amenitiesSampleBlock(d)
          : "",
      // ADR-0059 leftover: usp items the template's native section did not fit.
      listBlock(d, "usp", T(d, "Miért minket válasszon?"), opts.sellingLeftover ?? [], ICON_STAR),
      d.pricing ? pricingBlock(d) : s.has("pricing") ? pricingSampleBlock(d) : "",
      mealsBlock(d),
    ],
    // Why they should believe it — next to the template's own review section.
    trust: [
      // With real reviews: the template shows them, the Google badge and the form
      // follow as before. Without: ONE card section carries the number and the form.
      ...(d.reviews?.length
        ? [
            googleRatingBlock(d, opts.ratingAlreadyLinked),
            reviewFormBlock(d, { demo: opts.demo, sample: s.has("review-form") }),
          ]
        : [
            reviewsPendingBlock(d, {
              ratingAlreadyLinked: opts.ratingAlreadyLinked,
              demo: opts.demo,
              sampleForm: s.has("review-form"),
              sampleQuotes: opts.sampleQuotes,
            }),
          ]),
    ],
    // Practicalities they check before deciding.
    practical: [
      d.hours ? hoursBlock(d) : s.has("hours") ? hoursSampleBlock(d) : "",
      locationBlock(d, { sampleMap: s.has("map") }),
      d.poi?.length
        ? programsBlock(d)
        : s.has("poi")
          ? programsSampleBlock(d)
          : "",
    ],
    // The decision point (ADR-0062): the FULL booking surface, then the newsletter.
    closing: [
      bookingSectionBlock(d, { sample: s.has("booking") }),
      newsletterBlock(d, { demo: opts.demo, sample: s.has("newsletter") }),
    ],
  };

  const groups: Partial<Record<ModuleSlot, string>> = {};
  let any = false;
  for (const slot of MODULE_SLOTS) {
    const html = bySlot[slot].filter(Boolean).join("");
    if (html) {
      groups[slot] = html;
      any = true;
    }
  }
  return { css: any ? CSS : "", groups };
}

/**
 * All blocks as one lump — the FALLBACK for a template that plants no slot markers.
 * Kept so an un-migrated template still shows everything the tenant paid for; the
 * slot-coverage guard is what stops this from quietly becoming the normal path.
 */
export function moduleSections(
  d: SiteData,
  opts: Parameters<typeof moduleSectionGroups>[1] = {},
): string {
  const { css, groups } = moduleSectionGroups(d, opts);
  const all = MODULE_SLOTS.map((s) => groups[s] ?? "").join("");
  return all ? css + all : "";
}
