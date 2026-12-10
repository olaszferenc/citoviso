// "parallax" art template (ADR-0027) — the 06-immersive-parallax reference direction.
// Full-height fixed-background photo panels (pinned by script on mobile/touch, 2026-11-23), a side dot-nav,
// loud uppercase display type, an accent-ruled stat band (REAL stats only), alternating
// photo+highlight feature rows, an amenity grid, a dark review band, the booking slot embedded
// in a dark dock under the hero, a scrolled menu bar (desktop), and a rich dark footer.
// All styling dresses from the 11 --cit-* tokens
// (+ color-mix derivations) — see templateKit.ts for contracts. Neutral blacks/whites are used
// only for the photo scrims (skin-agnostic legibility, same convention as fullbleed).

import { iconSvg, matchIcon, starIcon } from "../icons.js";
import { amenityIconSvg, catalogueIdFor, catalogueLabel, STANDARD_FACILITY_FILL } from "../amenityIcon.js";
import { standardFillFor } from "../standardFill.js";
import { slotMarker } from "../moduleSections.js";
import { depthHeroAttr, depthHeroJs } from "../depthHero.js";
import { contourAttr, contourShadow, heroContourCss } from "../heroContour.js";
import type { Recipe, RenderPhase, SiteData } from "../recipe.js";
import { headingKey } from "../../text/headingKey.js";
import { renderSeoHead, seoTitle } from "../seo.js";
import { renderSkinFontLinks, renderSkinVars, SKINS } from "../skins.js";
import { accented, heroFocusVars, allotPhotos, bookingSlot, copyHook, copyOf, ctaLabel, esc, firstSentence, hasBookingSurface, HERO_FIT_CSS, heroFit, highlightHook, honestStarCount, hookPick, mastheadCss, mastheadHtml, MOBCTA_CSS, mobCtaStat, T, type ArtTemplate, type MastheadLink } from "../templateKit.js";

const PARALLAX_CSS = `
  *{margin:0;padding:0;box-sizing:border-box}
  html{scroll-behavior:smooth}
  body{font-family:var(--cit-font-body);color:var(--cit-ink);background:var(--cit-bg);line-height:1.65}

  /* shared module sections (.cit-modsec) themed to this template's rhythm (ADR-0057):
     loud left-aligned uppercase display heads, .t-wrap container, no top divider, radius:6px */
  body.cit-tpl-parallax{
    --cit-modsec-py:96px;
    --cit-modsec-maxw:1180px;
    --cit-modsec-px:28px;
    --cit-modsec-divider:0;
    --cit-modsec-head-align:left;
    --cit-modsec-head-mb:18px;
    --cit-modsec-head-size:clamp(30px,4.8vw,54px);
    --cit-modsec-head-weight:800;
    --cit-modsec-card-radius:6px;
    --cit-modsec-card-pad:24px 22px}

  img{display:block;max-width:100%}
  a{color:inherit;text-decoration:none}
  .t-wrap{max-width:1180px;margin:0 auto;padding:0 28px}
  h1,h2,h3{font-family:var(--cit-font-display);font-weight:800;text-transform:uppercase;letter-spacing:-.5px;line-height:1.05}
  .t-eyebrow{font-size:12px;letter-spacing:4px;text-transform:uppercase;color:var(--cit-accent);font-weight:700;margin-bottom:14px}
  h2{font-size:clamp(30px,4.8vw,54px);margin-bottom:18px}
  h2 em{font-style:normal;color:var(--cit-accent)}
  .t-lead{color:var(--cit-muted);max-width:580px;font-size:17px}
  section.t-sec{padding:96px 0}
  .cit-btn{display:inline-block;background:var(--cit-accent);color:var(--cit-on-accent);padding:14px 30px;letter-spacing:2px;text-transform:uppercase;font-size:13px;font-weight:700;border-radius:4px;border:1px solid var(--cit-accent);transition:.25s;cursor:pointer}
  .cit-btn:hover{filter:brightness(1.12);transform:translateY(-2px);box-shadow:0 12px 28px color-mix(in srgb, var(--cit-accent) 35%, transparent)}
  .cit-btn-ghost{background:transparent;border-color:rgba(255,255,255,.55);color:#fff}
  .cit-btn-ghost:hover{border-color:#fff;filter:none;box-shadow:none}

  /* PARALLAX PANELS — fixed background on desktop; on touch/small screens PARALLAX_PIN_JS keeps the
     photo behind (owner 2026-11-23); reduced motion: plain scroll */
  .t-par{min-height:92svh;background-size:cover;background-position:center;background-attachment:fixed;display:flex;align-items:center;position:relative}
  .t-par--band{min-height:60svh}
  /* a band without a photo is a quote strip, not an empty screen (11-26) */
  .t-par--band.t-par--flat{min-height:0;padding:72px 0}
  .t-par::after{content:"";position:absolute;inset:0;background:rgba(10,12,14,.48)}
  /* owner 2026-12-10 „NE LEGYEN SÖTÉTÍTÉS”: a photo band is not darkened either — its words carry the dark letter contour */
  .t-par--band::after{background:none}
  .t-par--band .t-parin,.t-par--band .t-parin *{text-shadow:${contourShadow()}}
  .t-par .t-parin{position:relative;z-index:2;color:#fff;width:100%}
  .t-par--flat{background-image:linear-gradient(160deg, color-mix(in srgb, var(--cit-ink) 88%, black), color-mix(in srgb, var(--cit-accent) 45%, var(--cit-ink)))}
  @media(max-width:900px){.t-par{background-attachment:scroll;min-height:78svh}.t-par--band{min-height:52svh}
    /* masthead needs its own air above the bottom-anchored copy on small screens */
    .t-par--hero{min-height:100svh}.t-hero h1{font-size:min(30px,var(--cit-hero-cap,999px))}}
  @media(prefers-reduced-motion:reduce){.t-par{background-attachment:scroll}}
  @supports (-webkit-touch-callout: none){.t-par{background-attachment:scroll}}

  /* SIDE DOT NAV (desktop only; anchors work without JS, JS only marks the active one) */
  .t-dots{position:fixed;right:20px;top:50%;transform:translateY(-50%);z-index:70;display:none;flex-direction:column;gap:14px}
  @media(min-width:1000px){.t-dots{display:flex}}
  .t-dots a{width:10px;height:10px;border-radius:50%;background:transparent;border:2px solid var(--cit-ink);display:block;transition:background .2s,border-color .2s}
  .t-dots a.on,.t-dots a:hover{background:var(--cit-accent);border-color:var(--cit-accent)}

  /* MASTHEAD dialect (owner contract 2026-08-30): the centered lockup replaces the old
     corner top-bar and speaks this template's loud uppercase display voice */
  .cit-mast{--mast-weight:800;--mast-track:1px}
  body.cit-tpl-parallax .cit-mast-name{text-transform:uppercase}
  body.cit-tpl-parallax .cit-mast-links{max-width:720px}

  /* HERO — masthead contract: copy sits low so the top of the photo belongs to the name */
  .t-par--hero{align-items:flex-end;background-position:var(--cit-hero-fx,50%) var(--cit-hero-fy,35%)}
  /* lower band strengthened for legible accent headline on a BRIGHT photo
     (contract: design-refs/engine/hero-contrast, guard: hero-contrast-check) */
  /* lighter upper half (11-26, quality colleague: the chosen wow photo was „erősen sötétítve”) — the copy
     is bottom-anchored, so the dark end stays where the text is */
  /* owner 2026-12-10 „NE LEGYEN SÖTÉTÍTÉS”: no scrim over the photo where the copy sits — only a thin top fade for the
     menu; the title and its lines carry a dark letter contour (heroContour.ts, always on the hero) */
  .t-par--hero::after{background:linear-gradient(180deg,rgba(10,12,14,.38) 0%,rgba(10,12,14,0) 18%)}
  .t-hero{padding-top:140px;padding-bottom:88px}
  /* short desktop (a 150%-scaled laptop is ~1320×570, 2026-09-30): the centred copy outgrows the
     panel and rests on this padding, but the overlay masthead reaches 163px — clear it */
  @media(min-width:901px) and (max-height:760px){.t-hero{padding-top:190px}}
  .t-hero h1{font-size:min(clamp(36px,5.5vw,72px),var(--cit-hero-cap,999px));color:#fff;margin-bottom:18px;max-width:max(var(--cit-hero-measure,16ch),var(--cit-hero-wmeasure,0px));text-shadow:0 2px 14px rgba(10,12,14,.6),0 1px 3px rgba(10,12,14,.5)}
  /* landscape phone (844×390, 2026-09-27): 5 lines × 46px ended 6px above the fold on Laguna — a
     barely-passing value is a dead rule; vh-bound size after the base rule, portrait/desktop untouched */
  @media(max-height:500px) and (min-width:701px){
    /* the copy is bottom-anchored under an OVERLAY masthead: a shorter screen pushed the headline's
       first line under the masthead's chip (measured on the first landscape pass). As in dark-luxury
       and cinematic, the masthead joins the flow and the hero grows with its content. */
    .t-par--hero{height:auto;min-height:100svh;flex-direction:column;align-items:stretch;justify-content:flex-start}
    .t-par--hero .cit-mast{position:relative;inset:auto}
    .t-hero{padding-top:16px;padding-bottom:40px}
    .t-hero h1{font-size:clamp(26px,8vh,36px);max-width:24ch}
  }
  /* the accent line over the photo: a tint of the accent on white (12-07, prod: since gate v28 measured every hero line, 100 of
     103 parallax contrast fails asked for the light tone — the 60 % mix read 1.3–2.9:1 where the white title read 4.6:1; at 20 %
     the hue stays and it reads ≥ 3.2:1 wherever white reads 4.5:1, so the first render passes instead of a ladder round) */
  .t-hero h1 em{font-style:normal;color:color-mix(in srgb, var(--cit-accent) 20%, #fff)}
  /* the render gate measured the accent line too faint on THIS photo (siteData.heroAccentTone): dark on a light ground
     (with a light halo), white on a dark one */
  .t-hero h1.t-em-dark em{color:#16181a;text-shadow:0 1px 14px rgba(255,255,255,.7),0 0 2px rgba(255,255,255,.6)}
  .t-hero h1.t-em-light em{color:#fff}
  /* the render gate measured a title line faint even so (siteData.heroVeil): a DESKTOP veil. There the hero is fixed and a
     scrolled title slides up into the photo's top quarter, so it is at least 60 % over the whole way the copy travels
     (Lugas, 12-06). A phone scrolls the photo with the copy — the cause is not there, and a veil made its opening screen
     too dark for the dull-opening rule (Lugas, Magdi); a phone line no tone carries goes to the chain's next picture. */
  /* owner 2026-12-10: no darkening veil any more — the faint title gets a dark letter contour (heroContour.ts) */
  ${heroContourCss(".t-par--hero")}
  .t-herosub{max-width:540px;font-size:18px;margin-bottom:34px;opacity:.92}
  .t-heroctas{display:inline-flex;gap:14px;flex-wrap:wrap}

  /* BOOKING DOCK — the canonical booking slot lives inside this dark band (in flow under the hero;
     the scrolled menu bar below carries the booking button once the hero is gone) */
  .t-dock{position:relative;z-index:60;background:var(--cit-band);box-shadow:0 8px 24px rgba(10,12,14,.25)}
  .t-dock .cit-book{background:none;border:0;box-shadow:none}
  /* the hydrated enquiry form (no booking module) sits on this DARK band: the shared form is
     inked for a light card, so its title read dark-on-dark (measured rgb(13,27,36) on the dock,
     2026-10-04) — re-ink it for the dark ground, the brutalism console's way */
  .t-dock .cit-book{color:var(--cit-on-band)}
  .t-dock .cit-book__title{color:inherit;font-family:var(--cit-font-display);text-transform:uppercase;letter-spacing:2px}
  .t-dock .cit-book__label{color:var(--cit-on-band-soft)}
  .t-dock .cit-book__note,.t-dock .cit-book__note a{color:var(--cit-on-band-soft)}
  .t-dock .cit-enquiry-bar-inner{max-width:1180px;margin:0 auto;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:1rem;padding:1.05rem 28px}
  .t-dock .cit-enquiry-bar-title{margin:0;font-family:var(--cit-font-display);font-weight:800;text-transform:uppercase;letter-spacing:2px;font-size:15px;color:var(--cit-on-band)}

  /* SCROLLED MENU BAR (owner pick „A”, 2026-10-04): the masthead scrolls away with the hero, so
     on a desktop this slim bar slides in after it — name · the masthead's section links · booking.
     The dock no longer sticks: in the enquiry state it is a 227px form, too tall to pin. A phone
     keeps the shared menu button + bottom bar (ADR-0253), so the bar is never shown there. */
  .t-bar{position:fixed;top:0;left:0;right:0;z-index:65;background:var(--cit-band);
    box-shadow:0 8px 24px rgba(10,12,14,.25);transform:translateY(-100%);opacity:0;pointer-events:none;transition:transform .3s,opacity .3s}
  .t-bar.t-on{transform:none;opacity:1;pointer-events:auto}
  .t-barin{max-width:1180px;margin:0 auto;display:flex;align-items:center;gap:28px;padding:12px 28px}
  .t-barname{min-width:0;flex:0 1 auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-family:var(--cit-font-display);
    font-weight:800;text-transform:uppercase;letter-spacing:2px;font-size:15px;color:var(--cit-on-band)}
  .t-barlinks{display:flex;gap:24px;margin-left:auto}
  .t-barlinks a{color:var(--cit-on-band-soft);font-size:12px;font-weight:600;text-transform:uppercase;
    letter-spacing:2px;white-space:nowrap;min-height:44px;display:inline-flex;align-items:center;transition:color .2s}
  .t-barlinks a:hover{color:var(--cit-accent-on-band)}
  .t-barcta{flex:none;display:inline-flex;align-items:center;padding:10px 22px}
  @media(max-width:960px){.t-barlinks{gap:16px}.t-barlinks a{letter-spacing:1px}}
  @media(max-width:700px),(max-height:500px){.t-bar{display:none}}
  /* QUOTE / IMAGE BANDS between sections */
  .t-quote{font-family:var(--cit-font-display);font-weight:800;font-size:clamp(22px,3.6vw,40px);text-transform:uppercase;max-width:22ch;text-align:center;margin:0 auto;line-height:1.15}

  /* STATS band — accent-ruled real numbers */
  .t-stats{display:grid;grid-template-columns:repeat(2,1fr);gap:26px;margin-top:50px}
  @media(min-width:800px){.t-stats{grid-template-columns:repeat(4,1fr)}}
  .t-stat{border-left:4px solid var(--cit-accent);padding-left:18px}
  .t-stat b{display:flex;align-items:baseline;gap:8px;font-family:var(--cit-font-display);font-size:clamp(28px,3.4vw,38px);font-weight:800;text-transform:uppercase}
  .t-stat b svg{width:20px;height:20px;color:var(--cit-accent);flex:none;align-self:center}
  .t-stat span{font-size:13px;color:var(--cit-muted);text-transform:uppercase;letter-spacing:1.5px}

  /* FEATURE ROWS — alternating photo + highlight pairs */
  .t-row{display:grid;gap:34px;grid-template-columns:1fr;align-items:center;margin-top:64px}
  @media(min-width:900px){.t-row{grid-template-columns:1.1fr .9fr}.t-row.t-flip .t-rowimg{order:2}}
  .t-rowimg{aspect-ratio:4/3;overflow:hidden;border-radius:6px}
  .t-rowimg img{width:100%;height:100%;object-fit:cover;transition:transform .6s ease}
  .t-row:hover .t-rowimg img{transform:scale(1.04)}
  .t-rowbody svg{width:34px;height:34px;color:var(--cit-accent);margin-bottom:16px}
  .t-rowbody h3{font-size:clamp(22px,2.6vw,30px);margin-bottom:12px}
  .t-rowbody p{color:var(--cit-muted);margin-bottom:20px}
  .t-rowbody a{display:inline-block;background:var(--cit-band);color:var(--cit-on-band);font-weight:700;font-size:13px;text-transform:uppercase;letter-spacing:1.5px;padding:12px 24px;border-radius:4px;transition:.25s}
  .t-rowbody a:hover{background:var(--cit-accent);color:var(--cit-on-accent)}

  /* AMENITY GRID with hover lift */
  .t-amen{display:grid;grid-template-columns:repeat(2,1fr);gap:14px;margin-top:50px}
  @media(min-width:820px){.t-amen{grid-template-columns:repeat(4,1fr)}}
  .t-am{background:var(--cit-surface);border:1px solid var(--cit-line);border-radius:6px;padding:24px 22px;transition:transform .2s,border-color .2s,box-shadow .2s}
  .t-am:hover{transform:translateY(-4px);border-color:var(--cit-accent);box-shadow:var(--cit-shadow)}
  .t-am svg{width:28px;height:28px;color:var(--cit-accent);margin-bottom:12px}
  .t-am p{font-size:14.5px;font-weight:600;line-height:1.45}
  .t-am--minta{position:relative;border-style:dashed}
  .t-am__minta{position:absolute;top:10px;right:10px;padding:2px 7px;border-radius:4px;font-size:10.5px;font-weight:700;letter-spacing:.08em;color:var(--cit-muted);border:1px solid var(--cit-line)}
  .t-amnote{margin-top:16px;font-size:13px;color:var(--cit-muted)}

  /* GALLERY grid (img-based → lightbox runtime hook) */
  .t-gal{display:grid;grid-template-columns:repeat(4,1fr);grid-auto-rows:220px;gap:14px;margin-top:50px}
  .t-gal figure{position:relative;border-radius:6px;overflow:hidden}
  .t-gal img{width:100%;height:100%;object-fit:cover;transition:transform .6s ease}
  .t-gal figure:hover img{transform:scale(1.06)}
  .t-gal figure:nth-child(1){grid-column:span 2;grid-row:span 2}
  .t-gal figure:nth-child(6){grid-column:span 4}
  @media(max-width:760px){.t-gal{grid-template-columns:1fr 1fr;grid-auto-rows:180px}.t-gal figure:nth-child(1){grid-column:span 2}.t-gal figure:nth-child(6){grid-column:span 2}}

  /* REVIEW band — dark, contrast-derived from the token pair */
  .t-rev{background:var(--cit-band);color:var(--cit-on-band)}
  .t-rev h2{color:var(--cit-on-band)}
  .t-rev .t-eyebrow{color:var(--cit-accent-on-band)}
  .t-revscore{display:flex;align-items:center;gap:16px;margin-bottom:8px}
  .t-revscore b{font-family:var(--cit-font-display);font-size:clamp(38px,5vw,56px);font-weight:800}
  .t-stars{display:flex;gap:4px}
  .t-stars svg{width:20px;height:20px;color:var(--cit-accent-on-band)}
  .t-revscore span{font-size:14px;opacity:.65}
  .t-revgrid{display:grid;gap:22px;grid-template-columns:1fr;margin-top:44px}
  @media(min-width:840px){.t-revgrid{grid-template-columns:repeat(3,1fr)}}
  .t-rv{background:color-mix(in srgb, var(--cit-ink) 78%, black);border:1px solid color-mix(in srgb, var(--cit-accent) 25%, transparent);border-radius:6px;padding:26px}
  .t-rv p{font-size:15px;opacity:.92;margin-bottom:16px;line-height:1.6}
  .t-rv strong{font-size:13.5px;text-transform:uppercase;letter-spacing:1px}
  .t-rv em{display:block;font-style:normal;font-size:12px;color:var(--cit-accent-on-band);margin-top:2px}
  .t-sample{margin-top:30px;font-size:12.5px;opacity:.55;letter-spacing:.5px;text-align:center}

  /* CONTACT split */
  /* minmax(0,1fr): the photo column's min-content pushed the grid to 390px on a 360px phone (2026-09-26) */
  .t-congrid{display:grid;gap:40px;grid-template-columns:minmax(0,1fr);margin-top:44px;align-items:center}
  @media(min-width:920px){.t-congrid{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}
  .t-conphoto{min-width:0}
  .t-conline{display:flex;align-items:center;gap:16px;padding:16px 0;border-top:1px solid var(--cit-line);font-size:16px}
  .t-conline svg{width:22px;height:22px;color:var(--cit-accent);flex:none}
  /* an unbreakable e-mail in the bold line was the column's min-content (324px): at 360px the
     page grew to 390 and zoomed out (guest-mobile-check, 2026-09-26) */
  .t-conline>*{min-width:0}.t-conline b,.t-conline small{overflow-wrap:anywhere}
  .t-conline b{font-family:var(--cit-font-display);font-weight:800;font-size:16px;text-transform:uppercase;letter-spacing:.5px}
  .t-conline small{color:var(--cit-muted);font-size:13px;display:block;text-transform:none;letter-spacing:0}
  /* the e-mail as typed (lower case, no tracking) and smaller on a phone; a break, if one is still
     needed, lands before the @ (<wbr>) — never „…GMAIL.CO / M” (quality colleague, 2026-11-25) */
  .t-conline b a.t-mail{text-transform:none;letter-spacing:0;font-size:clamp(13px,3.6vw,16px)}
  .t-conphoto img{border-radius:6px;box-shadow:var(--cit-shadow);aspect-ratio:4/3;object-fit:cover;width:100%}

  /* FOOTER — dark, multi-column */
  .t-foot{background:var(--cit-band);color:var(--cit-on-band-soft);padding:64px 0 30px}
  .t-footgrid{display:grid;grid-template-columns:1fr;gap:36px;padding-bottom:44px;border-bottom:1px solid color-mix(in srgb, var(--cit-bg) 12%, transparent)}
  @media(min-width:800px){.t-footgrid{grid-template-columns:2fr 1fr 1fr}}
  .t-foot .t-fbrand{font-family:var(--cit-font-display);font-weight:800;font-size:20px;text-transform:uppercase;letter-spacing:1px;color:var(--cit-on-band)}
  .t-foot p{font-size:14.5px;margin-top:12px;max-width:320px}
  .t-foot h4{color:var(--cit-on-band);font-size:12px;font-weight:800;letter-spacing:2.5px;text-transform:uppercase;margin-bottom:14px;font-family:var(--cit-font-body)}
  .t-foot a{display:block;font-size:14.5px;padding:5px 0;transition:.25s}
  .t-foot a:hover{color:var(--cit-accent-on-band)}
  .t-footlegal{display:flex;justify-content:space-between;gap:16px;padding-top:24px;font-size:12.5px;flex-wrap:wrap}

  /* MOBILE fixed CTA bar */
  .t-mobcta{display:none;position:fixed;bottom:var(--citui-consent-h,0px);left:0;right:0;z-index:80;background:color-mix(in srgb, var(--cit-ink) 94%, black);padding:12px 16px;gap:12px;align-items:center;justify-content:space-between}
  .t-mobcta span{color:var(--cit-on-band);font-size:14px}
  .t-mobcta b{color:var(--cit-accent-on-band)}
  .t-mobcta .cit-btn{padding:11px 20px}
  @media(max-width:700px){.t-mobcta{display:flex}body{padding-bottom:64px}}
`;

/** Words of a caption (letters / digits runs). */
const captionWords = (t: string): number => (t.match(/[\p{L}\p{N}]+/gu) ?? []).length;
/**
 * A band caption: a SENTENCE (≥ 4 words) that is not one of the page's section titles; else none (ADR-0503 ⑪).
 * `headings` are the titles it may not repeat (case, spacing and punctuation folded).
 */
export function bandCaption(text: string | undefined, headings: readonly (string | undefined)[]): string {
  const t = (text ?? "").trim();
  if (!t || captionWords(t) < 4) return "";
  const k = headingKey(t);
  return headings.some((h) => h && headingKey(h) === k) ? "" : t;
}

// Tiny behavior layer: the side dot-nav gets its active state marked while scrolling.
// Progressive enhancement only — the dots are plain anchors and work without it.
// The active dot is the section under a line 40% down the screen (the last one whose top
// has passed it) — by position, not by IntersectionObserver ratio: a 2 000 px section
// never reached a 40% ratio, and a section LEAVING the screen also fired as intersecting,
// so the first dot stayed lit down to the booking block (owner 2026-10-04). At the very
// bottom the last section on screen wins (a short closing section never reaches the line).
// THE PHOTO STAYS BEHIND ON EVERY SCREEN (owner 2026-11-23, plan
// design-refs/tenant-site/generator-javitas: „Mehet”). Desktop keeps the browser's own
// background-attachment:fixed; where the browser cannot (phones, iOS, ≤900px — the CSS falls back to
// `scroll` there), each panel's photo moves into a layer the script pins to the viewport, so the
// content slides over it exactly as on desktop. The moving hero (ADR-0472 depth canvas) is pinned
// the same way on every size — inside the hero it would otherwise scroll away with the content.
// Reduced motion / data-cit-no-motion → nothing moves (the static fallback stays).
const PARALLAX_PIN_JS = `
  (function(){
    var root=document.documentElement;
    try{if(root.hasAttribute('data-cit-no-motion')||(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches))return;}catch(e){return;}
    var panels=[].slice.call(document.querySelectorAll('.t-par'));if(!panels.length)return;
    var items=[];
    panels.forEach(function(p){
      var cs=getComputedStyle(p),bg=cs.backgroundImage;
      if(cs.backgroundAttachment==='fixed'||!bg||bg.indexOf('url(')<0)return;
      var l=document.createElement('div');l.setAttribute('aria-hidden','true');
      // the panel's own position (the hero's focus point, --cit-hero-fx), not a forced centre
      l.style.cssText='position:absolute;left:0;top:0;width:100%;z-index:-1;background:'+bg+' '+(cs.backgroundPosition||'center')+'/cover no-repeat;will-change:transform;pointer-events:none';
      p.style.isolation='isolate';p.style.overflow='hidden';p.style.backgroundImage='none';
      p.insertBefore(l,p.firstChild);items.push({p:p,l:l});
    });
    var hero=document.querySelector('.t-par--hero');
    function tick(){
      var vh=innerHeight;
      // A BAND on a portrait phone: a screen-tall window over a landscape photo shows a third of its
      // width — a bed became a pillow, a shower a shutter (quality colleague, 2026-11-25). There the
      // layer is the band's own height + 25 % and drifts through it (still moving, the photo whole).
      var tall=vh>innerWidth;
      for(var i=0;i<items.length;i++){var it=items[i],r=it.p.getBoundingClientRect();if(r.bottom<-50||r.top>vh+50)continue;
        if(tall&&it.p.classList.contains('t-par--band')){var h=Math.round(r.height*1.25),k=Math.min(1,Math.max(0,(vh-r.top)/(vh+r.height)));
          it.l.style.height=h+'px';it.l.style.transform='translate3d(0,'+Math.round(-(h-r.height)*k)+'px,0)';continue;}
        it.l.style.height=vh+'px';it.l.style.transform='translate3d(0,'+(-r.top)+'px,0)';}
      var c=hero&&hero.querySelector('canvas');
      if(c){var hr=hero.getBoundingClientRect();hero.style.overflow='hidden';c.style.transform='translate3d(0,'+Math.max(0,-hr.top)+'px,0)';}
    }
    var queued=false;function on(){if(queued)return;queued=true;requestAnimationFrame(function(){queued=false;tick();});}
    addEventListener('scroll',on,{passive:true});addEventListener('resize',on);tick();
    // the depth canvas arrives after its textures load — pin it from its first frame
    if(hero&&'MutationObserver' in window)new MutationObserver(on).observe(hero,{childList:true});
  })();`;

const PARALLAX_JS = `
  (function(){
    var dots=[].slice.call(document.querySelectorAll('.t-dots a'));if(!dots.length)return;
    var pairs=dots.map(function(a){return [a,document.querySelector(a.getAttribute('href'))]}).filter(function(p){return p[1]});
    var queued=false;
    function mark(){
      queued=false;var line=innerHeight*.4,end=scrollY+innerHeight>=document.documentElement.scrollHeight-2,on=null;
      pairs.forEach(function(p){var r=p[1].getBoundingClientRect();if(!r.height)return;
        if(r.top<=line||(end&&r.top<innerHeight))on=p[0];});
      if(!on&&pairs.length)on=pairs[0][0];
      dots.forEach(function(d){d.classList.toggle('on',d===on)});
    }
    function queue(){if(!queued){queued=true;requestAnimationFrame(mark)}}
    addEventListener('scroll',queue,{passive:true});addEventListener('resize',queue);mark();
  })();
  // The scrolled menu bar: on once the hero (and its masthead menu) has left the screen.
  // Without JS the bar never shows — the masthead and the side dots still navigate.
  (function(){
    var bar=document.querySelector('.t-bar'),hero=document.getElementById('top');
    if(!bar||!hero||!('IntersectionObserver' in window))return;
    new IntersectionObserver(function(es){bar.classList.toggle('t-on',!es[es.length-1].isIntersecting)},{rootMargin:'-80px 0px 0px 0px'}).observe(hero);
  })();
`;

const CONTACT_ICONS = {
  phone: iconSvg("phone"),
  mail: iconSvg("mail"),
  location: iconSvg("location"),
};

function renderParallax(recipe: Recipe, data: SiteData, phase: RenderPhase): string {
  const skin = SKINS[recipe.skin] ?? SKINS["alpine-bold"]!;
  const heroCopy = copyOf(recipe, "hero");
  const featCopy = copyOf(recipe, "features");
  const galCopy = copyOf(recipe, "gallery");
  const revCopy = copyOf(recipe, "reviews");

  const photos = data.photos;
  // EACH PHOTO ONCE (owner 2026-11-24: 78 of 78 new mocks showed the same photo 3–5 times — the
  // bands, the feature rows, the gallery and the contact all read photos[0..5]). The page's slots
  // now take from ONE pool, in priority order, and a photo leaves the pool when a slot takes it:
  // hero → contact (an outdoor scene first) → band A → band B → gallery (min. 3) → feature rows.
  // The room cards (render.ts sampleRooms) chose before the template — their photos are not in it.
  const plan = allotPhotos(data, { minGallery: 3, maxGallery: 6, maxRows: Math.min(4, data.highlights.length) });
  // The „Egy pillantásra” grid shows only what the photo rows above did NOT (11-26, quality colleague, Kiskúti: the
  // same three items in „Ami nálunk vár” and here), one per facility kind (Jaja: „Játszótér” ≈ „Mászóka, csúszda,
  // hinta”), and only facilities — a text-only tile without an icon („Borkóstolás”, „Nagyobb létszámú csoportoknak”)
  // is no service tile. The hook keeps the highlight's real index.
  // Standard items only (owner 2026-11-26): a line that maps to no catalogue item is not a tile.
  const gridKinds = new Set(data.highlights.slice(0, plan.rows.length).map((h) => catalogueIdFor(h, data.amenityIconMap)).filter(Boolean));
  // …nor what the headline / tagline / intro already lists (11-26, Malomvölgyi: „Parkoló, wifi, bringatároló” in
  // the title, then the same three tiles).
  // …and EVERY section heading (11-26, colleague 2: the „Nálunk” heading „Kert, terasz, parkoló” then the same tiles —
  // ~20 of 27 failures).
  const headings = recipe.sections.flatMap((s) => [s.copy?.title, s.copy?.eyebrow, s.copy?.lead, s.copy?.accent]);
  for (const t of [copyOf(recipe, "hero").lead, data.tagline, firstSentence(data.intro), ...headings]) {
    for (const part of (t ?? "").split(/,|\s+és\s+|\s+and\s+|\s+und\s+|\s+i\s+|·|\//)) {
      const k = catalogueIdFor(part.trim(), data.amenityIconMap);
      if (k) gridKinds.add(k);
    }
  }
  const grid = data.highlights
    .map((h, i) => ({ h, i, k: catalogueIdFor(h, data.amenityIconMap) }))
    .filter((x) => x.i >= plan.rows.length && x.k !== null && !gridKinds.has(x.k) && Boolean(gridKinds.add(x.k)))
    .slice(0, 8);
  // A FULL grid, never a dropped or half-empty one (owner 11-27: „inkább basszuk tele, hogy látszódjon — ez egy minta,
  // techdemo”). When the no-repeat filter above leaves fewer than GRID_FULL tiles, the grid tops up with the lodging's
  // OWN catalogue items it skipped as already seen higher up (real source items, one per kind — nothing invented).
  const GRID_FULL = 4;
  // The fill this lodging may wear (standardFill.ts, QA 12-06 text.invented: 271 of 386 failed verdicts): the items its
  // type contradicts (a fully equipped kitchen at a hotel / panzió / inn / camp site) and the ones the source denies
  // are out; every fill tile below is MARKED as a sample — an unmarked standard four reads as this house's offer.
  const GRID_FILL = STANDARD_FACILITY_FILL.filter((k) => standardFillFor(data).includes(k));
  if (grid.length < GRID_FULL) {
    const inGrid = new Set(grid.map((x) => x.k));
    for (const [i, h] of data.highlights.entries()) {
      if (grid.length >= GRID_FULL) break;
      const k = catalogueIdFor(h, data.amenityIconMap);
      if (k === null || inGrid.has(k)) continue;
      inGrid.add(k);
      grid.push({ h, i, k });
    }
    // Still short: standard facility tiles fill the grid. The mock is a PLAN, not a statement of fact (owner 11-27:
    // „nem valóságkérdés … terv az egész”) — the owner corrects the list in the admin after buying.
    for (const k of GRID_FILL) {
      if (grid.length >= GRID_FULL) break;
      if (inGrid.has(k)) continue;
      const label = catalogueLabel(k);
      if (!label) continue;
      inGrid.add(k);
      grid.push({ h: T(data, label), i: -1, k });
    }
  }
  const heroPhoto = plan.hero?.url;
  const bandAUrl = plan.bandA?.url;
  const bandBUrl = plan.bandB?.url;
  const conPhoto = plan.contact ? { url: plan.contact.url, alt: plan.contactAlt } : null;
  const contactPhoto = conPhoto?.url ?? "";
  const contactAlt = conPhoto?.alt ?? "";
  const galleryList = plan.gallery;

  const h1 = heroCopy.lead || data.tagline || data.name;
  // The hero sub prefers the intro's first sentence: the tagline is saved for the quote band
  // below (the reference's "alt-quote" move), so the same line never appears twice.
  const sub =
    firstSentence(data.intro) || (data.tagline && data.tagline !== h1 ? data.tagline : "");
  const hasContact = Boolean(data.contact.email || data.contact.phone);
  const ratingStat = data.stats?.find((s) => s.icon === "star");

  // Masthead lockup (owner contract 2026-08-30): the name owns the first screen — the old
  // corner top-bar is gone (it had no scrolled state), the masthead IS the header.
  const hasReviews = Boolean(data.reviews && data.reviews.length);
  const mastLinks: MastheadLink[] = [
    ...(grid.length ? [{ label: T(data, "Szolgáltatások"), href: "#t-services" }] : []),
    ...(galleryList.length ? [{ label: T(data, "Galéria"), href: "#t-gallery" }] : []),
    ...(hasReviews ? [{ label: T(data, "Vélemények"), href: "#t-reviews" }] : []),
    ...(data.contact.phone || data.contact.email || data.contact.address
      ? [{ label: T(data, "Kapcsolat"), href: "#t-contact" }]
      : []),
    ...(hasContact ? [{ label: T(data, "Foglalás"), href: "#cit-enquiry", hot: true }] : []),
  ];
  const mast = mastheadHtml(data, { links: mastLinks, place: heroCopy.eyebrow, phoneBar: true });

  // -- hero panel (photo → fixed bg; none → token gradient) -------------------
  // The portrait crop sits on the photo's focus point (photoKind.photoFocusX, set at curation; 11-26:
  // a centred phone crop cut the chosen wow photo to a shed wall).
  const heroFx = heroFocusVars(data.photos.find((p) => p.url === heroPhoto));
  const heroPanelOpen = heroPhoto
    ? `<header class="t-par t-par--hero"${contourAttr(true)} id="top"${depthHeroAttr(data, heroPhoto)} style="background-image:url('${esc(heroPhoto)}')${heroFx}">`
    : `<header class="t-par t-par--hero t-par--flat" id="top">`;
  const hero = `${heroPanelOpen}
    ${mast}
    <div class="t-wrap t-parin t-hero">
      <h1${hookPick(["hero.lead", heroCopy.lead], ["tagline", data.tagline])} ${heroFit(h1)}${data.heroAccentTone ? ` class="t-em-${data.heroAccentTone}"` : ""}>${accented(h1, heroCopy.accent)}</h1>
      ${sub ? `<p class="t-herosub"${hookPick(["intro", firstSentence(data.intro), { part: "first-sentence" }], ["tagline", data.tagline])}>${esc(sub)}</p>` : ""}
      <div class="t-heroctas">
        ${hasContact ? `<a class="cit-btn" href="#cit-enquiry">${T(data, "Szabad időpontot kérek")}</a>` : ""}
        ${galleryList.length ? `<a class="cit-btn cit-btn-ghost" href="#t-gallery">${T(data, "Galéria")}</a>` : ""}
      </div>
    </div>
  </header>`;

  // -- booking dock (the canonical hydrated slot, dressed dark) + scrolled menu bar --
  const barLinks = mastLinks
    .filter((l) => !l.hot)
    .map((l) => `<a href="${esc(l.href)}">${esc(l.label)}</a>`)
    .join("");
  const dock = `<div class="t-dock" id="t-book">
    ${bookingSlot(data, phase)}
  </div>`;
  const bar = `<nav class="t-bar" aria-label="${T(data, "Menü")}"><div class="t-barin">
    <a class="t-barname" href="#top">${esc(data.name)}</a>
    <div class="t-barlinks">${barLinks}</div>
    ${hasContact ? `<a class="cit-btn t-barcta" href="#cit-enquiry">${T(data, "Foglalás")}</a>` : ""}
  </div></nav>`;

  // -- intro + real-stat band -------------------------------------------------
  const statBand = data.stats?.length
    ? `<div class="t-stats">${data.stats
        .map(
          (s) =>
            `<div class="t-stat"><b>${esc(s.value)}${s.icon === "star" ? starIcon() : ""}</b><span>${esc(s.label)}</span></div>`,
        )
        .join("")}</div>`
    : "";
  const intro =
    data.intro || featCopy.title || statBand
      ? `<section class="t-sec" id="t-about">
    <div class="t-wrap">
      ${featCopy.eyebrow ? `<p class="t-eyebrow"${copyHook("features.eyebrow")}>${esc(featCopy.eyebrow)}</p>` : ""}
      ${featCopy.title ? `<h2${copyHook("features.title")}>${accented(featCopy.title, featCopy.accent)}</h2>` : ""}
      ${data.intro ? `<p class="t-lead"${copyHook("intro")}>${esc(data.intro)}</p>` : ""}
      ${statBand}
    </div>
  </section>`
      : "";

  // -- image band A (quote text only from REAL copy/tagline — never invented) --
  // A BAND'S CAPTION IS A SENTENCE (ADR-0503 ⑪, quality colleague 11-27: „GALERIJA”, „FOTÓK A HÁZRÓL” over a band —
  // the gallery's heading fell in when there was no tagline). The tagline only; no sentence → the band goes uncaptioned.
  const bandAText = bandCaption(data.tagline && data.tagline !== h1 && data.tagline !== sub ? data.tagline : "", [galCopy.title, revCopy.title, featCopy.title]);
  // A page WITH photos but no band-fit one → no band A (11-26, quality colleague, Vandus: the wall-mural band was
  // filtered and an empty gradient strip stood in its place). The flat quote strip stays for photo-less pages.
  const bandA =
    bandAUrl || (!photos.length && bandAText)
      ? `<section class="t-par t-par--band${bandAUrl ? "" : " t-par--flat"}"${bandAUrl ? ` style="background-image:url('${esc(bandAUrl)}')"` : ""}>
    <div class="t-wrap t-parin">${bandAText ? `<p class="t-quote"${copyHook("tagline")}>${esc(bandAText)}</p>` : ""}</div>
  </section>`
      : "";

  // -- alternating feature rows: photo + REAL highlight pairs (max 4) ---------
  // A feature („Saját parkoló”, „Napozóterasz”) is no unit: no booking button under it (QA 12-06; the render gate's
  // featureBookingWhy) — a booking is a unit's or the whole place's.
  const rowCount = plan.rows.length;
  const rows = Array.from({ length: rowCount }, (_, i) => {
    const h = data.highlights[i]!;
    const p = plan.rows[i]!;
    return `<div class="t-row${i % 2 ? " t-flip" : ""}">
        <div class="t-rowimg"><img src="${esc(p.url)}" alt="${esc(p.alt)}"></div>
        <div class="t-rowbody">
          ${amenityIconSvg(h, data.amenityIconMap)}
          <h3${highlightHook(data, i)}>${esc(h)}</h3>
        </div>
      </div>`;
  }).join("\n      ");
  const features = rowCount
    ? `<section class="t-sec" id="t-features">
    <div class="t-wrap">
      <p class="t-eyebrow">${T(data, "Kiemelt")}</p>
      <h2>${T(data, "Ami nálunk vár")}</h2>
      ${rows}
    </div>
  </section>`
    : "";

  // -- amenity grid (all real highlights as a compact checklist) --------------
  const amen = grid.length
    ? `<section class="t-sec" id="t-services" style="padding-top:0">
    <div class="t-wrap">
      <p class="t-eyebrow">${T(data, "Szolgáltatások")}</p>
      <h2>${T(data, "Amit kínálunk")}</h2>
      <div class="t-amen">
        ${grid
          .map(({ h, i, k }) => `<div class="t-am${i < 0 ? " t-am--minta" : ""}"${i < 0 ? " data-cit-sample-block" : ""}>${i < 0 ? `<span class="t-am__minta">${T(data, "MINTA")}</span>` : ""}${amenityIconSvg(h, i < 0 && k ? { ...data.amenityIconMap, [h]: k } : data.amenityIconMap)}<p${i < 0 ? "" : highlightHook(data, i)}>${esc(h)}</p></div>`)
          .join("\n        ")}
      </div>
      ${grid.some((x) => x.i < 0) ? `<p class="t-amnote" data-cit-sample-block>${T(data, "Minta — a tényleges szolgáltatásait Ön jelöli be.")}</p>` : ""}
    </div>
  </section>`
    : "";

  // -- image band B -----------------------------------------------------------
  // (the reviews heading stood here and again over the reviews: a band caption is a sentence, not a section's title)
  const bandBText = bandCaption(revCopy.title && revCopy.title !== bandAText ? revCopy.title : "", [galCopy.title, featCopy.title, revCopy.title]);
  // No band-worthy photo → no band B (11-26: an empty grey-brown full screen read as a broken page).
  const bandB =
    photos.length >= 2 && bandBUrl
      ? `<section class="t-par t-par--band${bandBUrl ? "" : " t-par--flat"}"${bandBUrl ? ` style="background-image:url('${esc(bandBUrl)}')"` : ""}>
    <div class="t-wrap t-parin">${bandBText ? `<p class="t-quote"${copyHook("reviews.title")}>${esc(bandBText)}</p>` : ""}</div>
  </section>`
      : "";

  // -- gallery grid (img-based, lightbox runtime hook) ------------------------
  const gallery = galleryList.length
    ? `<section class="t-sec" id="t-gallery">
    <div class="t-wrap">
      ${galCopy.eyebrow ? `<p class="t-eyebrow"${copyHook("gallery.eyebrow")}>${esc(galCopy.eyebrow)}</p>` : `<p class="t-eyebrow">${T(data, "Galéria")}</p>`}
      <h2${hookPick(["gallery.title", galCopy.title && galCopy.title !== bandAText ? galCopy.title : ""])}>${galCopy.title && galCopy.title !== bandAText ? accented(galCopy.title, galCopy.accent) : T(data, "Nézzen körül")}</h2>
      <div class="t-gal" data-cit-module="gallery">
        ${galleryList
          .map((p) => `<figure><img src="${esc(p.url)}" alt="${esc(p.alt)}"></figure>`)
          .join("\n        ")}
      </div>
    </div>
  </section>`
    : "";

  // -- reviews (real → cards; none → MOCK: marked sample, LIVE: dropped §B.17) --
  const realReviews = data.reviews && data.reviews.length ? data.reviews : null;
  const reviewsData = realReviews;
  const starCount = honestStarCount(data);
  const starRowHtml = starCount ? `<div class="t-stars">${starIcon().repeat(starCount)}</div>` : "";
  const reviews = reviewsData
    ? `<section class="t-sec t-rev" id="t-reviews" data-cit-module="reviews">
    <div class="t-wrap">
      ${revCopy.eyebrow ? `<p class="t-eyebrow"${copyHook("reviews.eyebrow")}>${esc(revCopy.eyebrow)}</p>` : `<p class="t-eyebrow">${T(data, "Vendégeink")}</p>`}
      ${
        ratingStat
          ? `<div class="t-revscore"><b>${esc(ratingStat.value)}</b><div>${starRowHtml}<span>${esc(ratingStat.label)}</span></div></div>`
          : `<h2${hookPick(["reviews.title", revCopy.title])}>${revCopy.title ? accented(revCopy.title, revCopy.accent) : T(data, "Vendégeink mondták")}</h2>`
      }
      <div class="t-revgrid">
        ${reviewsData
          .map(
            (r) =>
              `<div class="t-rv"><p>${esc(r.quote)}</p><strong>${esc(r.author)}</strong>${r.meta ? `<em>${esc(r.meta)}</em>` : ""}</div>`,
          )
          .join("\n        ")}
      </div>
      ${realReviews ? "" : `<div class="t-sample">${T(data, "Minta — ide az Ön vendégeinek értékelései kerülnek.")}</div>`}
    </div>
  </section>`
    : "";

  // -- contact ----------------------------------------------------------------
  const c = data.contact;
  const contactLines = [
    c.phone
      ? `<div class="t-conline">${CONTACT_ICONS.phone}<div><b>${esc(c.phone)}</b><small>${T(data, "Hívjon bizalommal")}</small></div></div>`
      : "",
    c.email
      ? `<div class="t-conline">${CONTACT_ICONS.mail}<div><b><a class="t-mail" href="mailto:${esc(c.email)}">${esc(c.email).replace("@", "<wbr>@")}</a></b><small>${T(data, "Írjon nekünk")}</small></div></div>`
      : "",
    c.address
      ? `<div class="t-conline">${CONTACT_ICONS.location}<div><b>${esc(c.address)}</b><small>${T(data, "Megközelítés")}</small></div></div>`
      : "",
  ]
    .filter(Boolean)
    .join("\n        ");
  const contact = contactLines
    ? `<section class="t-sec" id="t-contact">
    <div class="t-wrap">
      <p class="t-eyebrow">${T(data, "Kapcsolat")}</p>
      <h2>${T(data, "Így talál meg minket")}</h2>
      <div class="t-congrid">
        <div>
        ${contactLines}
        ${hasContact ? `<a class="cit-btn" style="margin-top:26px" href="#cit-enquiry">${T(data, "Szabad időpontot kérek")}</a>` : ""}
        </div>
        ${contactPhoto ? `<div class="t-conphoto"><img src="${esc(contactPhoto)}" alt="${esc(contactAlt)}"></div>` : ""}
      </div>
    </div>
  </section>`
    : "";

  // -- footer -----------------------------------------------------------------
  const footer = `<footer class="t-foot">
    <div class="t-wrap">
      <div class="t-footgrid">
        <div>
          <span class="t-fbrand">${esc(data.name)}</span>
          ${data.tagline ? `<p${copyHook("tagline")}>${esc(data.tagline)}</p>` : ""}
        </div>
        <div>
          <h4>${T(data, "Felfedezés")}</h4>
          ${features ? `<a href="#t-features">${T(data, "Kiemelt")}</a>` : ""}
          ${amen ? `<a href="#t-services">${T(data, "Szolgáltatások")}</a>` : ""}
          ${gallery ? `<a href="#t-gallery">${T(data, "Galéria")}</a>` : ""}
          ${reviews ? `<a href="#t-reviews">${T(data, "Vélemények")}</a>` : ""}
        </div>
        <div>
          <h4>${T(data, "Információ")}</h4>
          <a href="#top">${T(data, "Kezdőlap")}</a>
          ${contact ? `<a href="#t-contact">${T(data, "Kapcsolat")}</a>` : ""}
          <a href="/adatvedelem">${T(data, "Adatkezelés")}</a>
        </div>
      </div>
      <div class="t-footlegal">
        <span>© ${esc(data.name)} — ${T(data, "Minden jog fenntartva.")}</span>
        ${c.phone ? `<span>${esc(c.phone)}</span>` : ""}
      </div>
    </div>
  </footer>`;

  // -- side dot nav (anchors to the sections that actually rendered) ----------
  const dotTargets: ReadonlyArray<readonly [string, string, string]> = [
    ["#top", T(data, "Kezdőlap"), hero],
    ["#t-about", T(data, "Bemutatkozás"), intro],
    ["#t-features", T(data, "Kiemelt"), features],
    ["#t-services", T(data, "Szolgáltatások"), amen],
    ["#t-gallery", T(data, "Galéria"), gallery],
    ["#t-reviews", T(data, "Vélemények"), reviews],
    ["#t-contact", T(data, "Kapcsolat"), contact],
    // the closing booking section (moduleSections, #cit-booking) — rendered whenever the
    // booking surface is; the live cut and the configurator drop this link with it
    ["#cit-booking", T(data, "Foglalás"), hasBookingSurface(data, phase) ? "booking" : ""],
  ];
  const dots = `<nav class="t-dots" data-cit-secnav aria-label="${T(data, "Szekciók")}">
    ${dotTargets
      .filter(([, , html]) => Boolean(html))
      .map(([href, label], i) => `<a href="${href}"${i === 0 ? ` class="on"` : ""} aria-label="${esc(label)}"></a>`)
      .join("\n    ")}
  </nav>`;

  const mobcta = hasContact
    ? `<div class="t-mobcta" data-cit-mobbar>
    ${mobCtaStat(data, ratingStat)}
    <a class="cit-btn" href="#cit-enquiry">${ctaLabel(data, phase)}</a>
  </div>`
    : "";

  return `<!doctype html>
<html lang="${data.lang ?? "hu"}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(seoTitle(data))}</title>
  ${renderSeoHead(data, phase)}
  ${renderSkinFontLinks(skin)}
  <style>
  ${renderSkinVars(skin, data.palette?.accent)}
${PARALLAX_CSS}
${mastheadCss("overlay")}
${HERO_FIT_CSS}
${MOBCTA_CSS}
  </style>
</head>
<body class="cit-tpl-parallax">
    ${dots}
    ${bar}
    ${hero}
    ${dock}
    ${intro}
    ${bandA}
    ${features}
    ${amen}
    ${slotMarker("showcase")}
    ${bandB}
    ${gallery}
    ${reviews}
    ${slotMarker("trust")}
    ${slotMarker("practical")}
    ${contact}
    ${slotMarker("closing")}
    ${footer}
    ${mobcta}
    <script>${PARALLAX_JS}${PARALLAX_PIN_JS}</script>${depthHeroJs(data, heroPhoto) ? `
    <script>${depthHeroJs(data, heroPhoto)}</script>` : ""}
</body>
</html>`;
}

export const PARALLAX: ArtTemplate = {
  id: "parallax",
  label: "Parallax — immerzív panelek, pont-nav, stat-sáv (referencia 06)", // i18n-exempt: operator-facing (console template picker)
  // The reference's own alpine identity first, then a cool-fresh and a dark-luxury spread.
  skins: ["alpine-bold", "coastal-fresh", "night-azure-gold"],
  render: renderParallax,
};
