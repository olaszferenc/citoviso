// "wordmark-grow" art template (ADR-0027 + ADR-0115) — the thebendclub.com
// reference direction the owner brought in as a quality bar.
//
// The signature moves, measured on the reference (its own class names name them):
//   • `hero-loader__word` → the wordmark draws in, letter by letter;
//   • `hero-loader__growing-image` → a SMALL photo frame sits INSIDE the wordmark,
//     cycles photographs, and then GROWS into the hero — the whole idea of the page;
//   • `hero-fade-word` → headlines then reveal WORD BY WORD;
//   • Lenis smooth scroll + calm, rounded portrait photo cards, cream ground.
//
// The growing-frame intro lives in motion.ts (shared), because it is the piece the
// owner picked as the house style: 0.6× playback, first session view only.
//
// This template is the QUIET one of the three: rounded portrait cards, generous
// white space, alternating text/photo rows — it carries an ordinary photo set
// without ever asking it to fill a screen.

import { starIcon } from "../icons.js";
import { ratingScale } from "../rating.js";
import {
  introCss,
  introHtml,
  introJs,
  mo,
  motionCss,
  motionJs,
  parallax,
  words,
} from "../motion.js";
import { isSamePicture } from "../samePicture.js";
import { slotMarker } from "../moduleSections.js";
import type { Recipe, RenderPhase, SiteData } from "../recipe.js";
import { depthHeroAttr, depthHeroJs } from "../depthHero.js";
import { renderSeoHead, seoTitle } from "../seo.js";
import { renderSkinFontLinks, renderSkinVars, SKINS } from "../skins.js";
import { isStockPhoto } from "../stock.js";
import { statedRoomCount, unitsTitle, showsSpaces, roomsLabel as roomsNavLabel, accented, heroFocusVars, copyHook, highlightHook, hookPick, bookingCardCss, bookingSlot, copyOf, esc, firstSentence, heroPhoto, honestStarCount, photoFill, roomDetails, roomHint, roomsFor, roomShell, T, galleryOrder, galleryPager, hasBookingSurface, type ArtTemplate, galleryPhotos, fitsSlot, heroWordFit } from "../templateKit.js";

/** A drawn four-point star — the reference's section mark. Inline SVG (§B.4). */
const SPARK = `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M12 2c.5 5 2.5 7.5 8 8-5.5.5-7.5 3-8 8-.5-5-2.5-7.5-8-8 5.5-.5 7.5-3 8-8Z"/></svg>`;

const WORD_CSS = `
/* shared module sections dressed to this template's rhythm (ADR-0057) */
:root{
  --cit-modsec-py:108px;
  --cit-modsec-maxw:1140px;
  --cit-modsec-px:26px;
  --cit-modsec-divider:0;
  --cit-modsec-head-align:left;
  --cit-modsec-head-mb:40px;
  --cit-modsec-head-size:clamp(26px,4vw,44px);
  --cit-modsec-head-weight:400;
  --cit-modsec-card-radius:20px;
  --cit-modsec-card-pad:28px;
  --cit-modsec-card-bg:var(--cit-surface);
  --cit-modsec-card-border:1px solid var(--cit-line)}
/* soft, generously rounded cards with a lifted shadow — the quiet one */
/* ── module LAYOUT: a wide, airy three-column card grid (owner's call) ──
   The widest measure of the three, left-aligned headings, soft lifted cards. */
.cit-tpl-wordmark-grow .cit-modsec__in{max-width:1180px}
.cit-tpl-wordmark-grow .cit-modsec__grid{grid-template-columns:repeat(3,1fr);gap:20px}
.cit-tpl-wordmark-grow .cit-modsec__facts{grid-template-columns:repeat(2,1fr);gap:20px}
.cit-tpl-wordmark-grow .cit-modsec__item,
.cit-tpl-wordmark-grow .cit-modsec__fact{
  box-shadow:0 18px 40px -32px color-mix(in srgb,var(--cit-ink) 60%,transparent)}
.cit-tpl-wordmark-grow .cit-modsec h2{letter-spacing:-.015em}
.cit-tpl-wordmark-grow .cit-modsec table{border-radius:20px;overflow:hidden;
  background:var(--cit-surface);border:1px solid var(--cit-line)}
.cit-tpl-wordmark-grow .cit-modsec th,
.cit-tpl-wordmark-grow .cit-modsec td{padding-left:20px;padding-right:20px}
@media(max-width:900px){.cit-tpl-wordmark-grow .cit-modsec__grid{grid-template-columns:1fr 1fr}}
@media(max-width:640px){.cit-tpl-wordmark-grow .cit-modsec__grid,
  .cit-tpl-wordmark-grow .cit-modsec__facts{grid-template-columns:1fr}}
*{box-sizing:border-box}
body{margin:0;background:var(--cit-bg);color:var(--cit-ink);font-family:var(--cit-font-body);
  font-size:17px;line-height:1.7}
img{display:block;max-width:100%}
/* ADR-0500 ⑦: not the buttons — this unlayered rule outranked the shared (layered) .cit-btn colour, and the enquiry bar's
   button read the page ink on a dark accent (2.4:1, measured 11-27) */
a:where(:not(.cit-btn)){color:inherit}
.w-wrap{width:min(1140px,88vw);margin-inline:auto}
h1,h2,h3{font-family:var(--cit-font-display);font-weight:400;margin:0;letter-spacing:-.01em}
section{padding:clamp(70px,10vh,124px) 0}
.w-kick{font-size:11px;letter-spacing:.28em;text-transform:uppercase;color:var(--cit-muted)}
.w-spark{color:var(--cit-accent);display:block;margin-bottom:20px}


/* ── own header: minimal bar, wordmark centred, booking pill right ── */
.w-nav{position:sticky;top:0;z-index:50;display:grid;grid-template-columns:1fr auto 1fr;
  align-items:center;gap:14px;padding:15px 26px;
  background:color-mix(in srgb,var(--cit-bg) 88%,transparent);backdrop-filter:blur(8px);
  border-bottom:1px solid color-mix(in srgb,var(--cit-line) 60%,transparent)}
.w-nav a{color:var(--cit-ink);text-decoration:none;font-size:12.5px;letter-spacing:.02em}
.w-nav .w-links,.w-nav .w-right{display:none;gap:24px;align-items:center}
@media(min-width:880px){.w-nav .w-links,.w-nav .w-right{display:flex}}
/* Phone (guest-mobile-check, 2026-09-26): the pill and the links were hidden below 880px —
   no booking start on the first screen, 0 links. Brand + ink pill in one row, the two links
   in a quiet second row; the wordmark opening below is untouched. */
@media(max-width:879px){
  .w-nav{grid-template-columns:1fr auto;grid-template-areas:"brand right" "links links";row-gap:0;padding:6px 18px 2px}
  .w-nav .w-brand-s{grid-area:brand;text-align:left}
  .w-nav .w-right{display:flex;grid-area:right}
  .w-nav .w-right a:not(.w-pill){display:none}
  .w-nav .w-links{display:flex;grid-area:links;gap:20px;overflow-x:auto;scrollbar-width:none}
  .w-nav .w-links::-webkit-scrollbar{display:none}
  .w-nav a{display:inline-flex;align-items:center;min-height:44px;white-space:nowrap}
  .w-nav .w-pill{min-height:44px;padding:0 20px;box-sizing:border-box}
}
/* landscape phone: one row, links folded (guest-mobile-check ⑤, 2026-09-26) */
@media(max-width:879px) and (max-height:500px){.w-nav{grid-template-areas:"brand right";padding:2px 18px}.w-nav .w-links{display:none}}
/* .w-nav a (0,1,1) beat .w-pill (0,1,0): ink text on the ink pill, an invisible label (measured 2026-09-26) */
.w-nav a.w-pill{color:var(--cit-bg)}
@media(max-width:879px){
}
.w-nav .w-right{justify-content:flex-end}
.w-nav .w-brand-s{text-align:center;font-family:var(--cit-font-display);font-size:17px;
  white-space:nowrap}
.w-pill{background:var(--cit-ink);color:var(--cit-bg);font-size:12px;padding:10px 22px;
  border-radius:999px;text-decoration:none;display:inline-block}

/* hero */
.w-hero{position:relative;height:66vh;min-height:420px;overflow:hidden}
.w-hero img{width:100%;height:118%;object-fit:cover;object-position:var(--cit-hero-fx,50%) var(--cit-hero-fy,35%);position:absolute;inset:-9% 0}
/* Bottom-weighted veil only — the top of the photo stays open (the reference
   keeps its hero bright); the copy gets its floor from the lower gradient. */
.w-hero::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,
  color-mix(in srgb,#000 30%,transparent) 0,transparent 26%,transparent 44%,
  color-mix(in srgb,#000 78%,transparent))}
/* the render gate measured a hero line faint on this photo (siteData.heroVeil): the lower veil darker and higher */
.w-hero.w-hero--veil::after{background:linear-gradient(180deg,
  color-mix(in srgb,#000 40%,transparent) 0,color-mix(in srgb,#000 22%,transparent) 26%,color-mix(in srgb,#000 55%,transparent) 50%,
  color-mix(in srgb,#000 88%,transparent))}
/* copy sits BOTTOM-LEFT, not centred — this is the reference's stance */
.w-hero-copy{position:absolute;left:0;right:0;bottom:8%;z-index:3;text-align:left;
  width:min(1140px,88vw);margin-inline:auto;
  /* ADR-0503 ⑮ (Natura c717f8a7: the dark on-accent ink of a light skin stood on a dark lawn): text on a PHOTO is light,
     over the dark veil below it — never the accent's ink colour (the Parallax hero's own rule) */
  color:#fff;text-shadow:0 2px 26px rgba(0,0,0,.55),0 1px 3px rgba(0,0,0,.5)}
.w-hero-copy h1{font-size:min(clamp(28px,5.4vw,64px),var(--cit-hero-wcap,999px));line-height:1.1;max-width:max(16ch,var(--cit-hero-wmeasure,0px));margin:0}
.w-hero-copy .w-hero-line{font-family:var(--cit-font-display);
  font-size:clamp(16px,2.2vw,24px);line-height:1.34;max-width:26ch;margin:.55em 0 0;
  color:color-mix(in srgb,#fff 92%,transparent)}
.w-hero-copy .w-kick{color:color-mix(in srgb,#fff 90%,transparent);margin-bottom:12px}
/* LANDSCAPE PHONE (844×390, 2026-09-27): the 420px hero minimum put the bottom-left copy at the fold
   (guest-mobile-check ②főcím-hajtás, +45px on the fixture; −15px on the live mocks — a barely-passing
   value is a dead rule). The hero fits the screen under the one-row nav, the copy sits higher, the
   sizes are vh-bound; portrait (≤640) and desktop untouched. */
@media(max-height:500px) and (min-width:641px){
  .w-hero{height:calc(100svh - 52px);min-height:0}
  .w-hero-copy{bottom:10%}
  .w-hero-copy h1{font-size:min(clamp(26px,9vh,40px),var(--cit-hero-wcap,999px))}
  .w-hero-copy .w-hero-line{font-size:clamp(14px,4.2vh,18px)}
}

/* NO OWN PHOTO (owner 2026-11-07, plan design-refs/tenant-site/stock-fill/): a TYPOGRAPHIC hero —
   the name and the town large, in the skin's colours, over a faded, watermarked regional landscape
   (stock, mock only). The veil is the page ground, so the type reads on every skin. */
.w-hero--type{height:auto;min-height:62vh;display:flex;align-items:center;background:var(--cit-surface)}
.w-hero--type::after{content:none}
.w-hero--type .w-hero-back{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.32;filter:saturate(.55)}
.w-hero--type::before{content:"";position:absolute;inset:0;z-index:1;background:linear-gradient(180deg,
  color-mix(in srgb,var(--cit-bg) 55%,transparent),color-mix(in srgb,var(--cit-bg) 88%,transparent))}
.w-type{position:relative;z-index:2;width:min(1140px,88vw);margin:0 auto;padding:72px 0}
.w-type .w-kick{font-size:13px;letter-spacing:.24em;text-transform:uppercase;color:var(--cit-accent);margin-bottom:14px}
.w-type h1{font-family:var(--cit-font-display);font-size:min(clamp(44px,10vw,132px),var(--cit-hero-wcap,999px));line-height:.95;margin:0;
  color:var(--cit-ink);max-width:max(12ch,var(--cit-hero-wmeasure,0px));letter-spacing:-.01em}
.w-type .w-hero-line{font-family:var(--cit-font-display);max-width:46ch;margin:22px 0 0;font-size:clamp(16px,2vw,22px);
  line-height:1.4;color:color-mix(in srgb,var(--cit-ink) 78%,transparent)}
/* no own photo: the about row has no picture — one centred column, never an empty frame */
.w-row--solo{grid-template-columns:1fr;max-width:760px}

/* alternating rows: rounded portrait card + copy */
.w-row{display:grid;grid-template-columns:1fr 1fr;gap:min(72px,7vw);align-items:center}
.w-row.rev .w-fig{order:2}
.w-card{position:relative;aspect-ratio:4/5;overflow:hidden;border-radius:20px;
  box-shadow:0 30px 64px -38px color-mix(in srgb,var(--cit-ink) 66%,transparent)}
.w-card img{width:100%;height:100%;object-fit:cover;position:absolute;inset:0}
/* gallery strip — contract design-refs/tenant-site/wordmark-grow-b (owner, 2026-10-04; it
   replaced the gallery-cap deck): ONE swipeable row of landscape 4:3 cards, three at once on a
   desktop, one + the next peeking on a phone; the shared runtime (data-cit-gstrip) adds the
   „1 / N” pager. Without JS it stays a native swipe row. The track pads its foot so the cards'
   shadow is not clipped by the scroller (measured: a grey band under the row). */
.w-gal-head{max-width:44ch;margin-bottom:34px}
.w-gal-head h2{font-size:clamp(26px,4vw,46px);line-height:1.16;margin:0 0 .3em}
.w-gal-head p{margin:0;color:color-mix(in srgb,var(--cit-ink) 86%,transparent)}
.w-gtrack{display:flex;gap:20px;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;
  -webkit-overflow-scrolling:touch;padding:4px 0 30px;margin-bottom:-22px}
.w-gtrack::-webkit-scrollbar{display:none}
.w-gtrack .w-gcard{flex:0 0 calc((100% - 40px) / 3);aspect-ratio:4/3;scroll-snap-align:start;
  box-shadow:0 18px 26px -20px color-mix(in srgb,var(--cit-ink) 55%,transparent)}
.w-gstrip .cit-gpager{margin-top:22px}
@media(max-width:860px){.w-gtrack{gap:14px}.w-gtrack .w-gcard{flex-basis:86%}}
.w-row h2{font-size:clamp(26px,4vw,46px);line-height:1.16;margin-bottom:.5em}
.w-row p{margin:0 0 1em;max-width:44ch;color:color-mix(in srgb,var(--cit-ink) 86%,transparent)}
@media(max-width:860px){.w-row,.w-row.rev{grid-template-columns:1fr;gap:30px}
  .w-row.rev .w-fig{order:0}}

/* statement line */
.w-say{text-align:center}
.w-say p{font-family:var(--cit-font-display);font-size:clamp(22px,3.6vw,40px);line-height:1.35;
  max-width:22ch;margin:0 auto}

/* facts */
.w-facts{display:grid;grid-template-columns:repeat(4,1fr);gap:18px;margin-top:56px}
.w-facts div{background:var(--cit-surface);border:1px solid var(--cit-line);border-radius:18px;
  padding:24px 18px;text-align:center}
.w-facts b{display:block;font-family:var(--cit-font-display);font-size:32px;font-weight:400;line-height:1.1}
.w-facts span{font-size:10.5px;letter-spacing:.2em;text-transform:uppercase;color:var(--cit-muted)}
@media(max-width:820px){.w-facts{grid-template-columns:1fr 1fr}}

/* room cards */
.w-rooms{display:grid;grid-template-columns:repeat(3,1fr);gap:min(30px,3.5vw);margin-top:48px}
/* One or two rooms must not leave empty columns beside them (Poe3, Panna c552c2d0, 2026-11-04):
   one card is centred at ≤640 px, two share the row. The phone rule below still wins. */
.w-rooms.w-rooms--one{grid-template-columns:minmax(0,640px);justify-content:center}
.w-rooms.w-rooms--two{grid-template-columns:repeat(2,1fr)}
.w-rooms figure{margin:0}
.w-rooms figcaption{padding-top:14px;font-size:14px}
.w-rooms .w-note{display:block;font-size:12.5px;color:var(--cit-muted)}
@media(max-width:860px){.w-rooms,.w-rooms.w-rooms--one,.w-rooms.w-rooms--two{grid-template-columns:1fr}}

/* amenity chips */
.w-chips{display:flex;flex-wrap:wrap;gap:9px;margin-top:22px}
.w-chips span{font-size:13px;padding:8px 15px;border:1px solid var(--cit-line);border-radius:999px;
  background:var(--cit-surface)}

/* review */
.w-rev{text-align:center}
.w-rev .w-score{font-family:var(--cit-font-display);font-size:60px;line-height:1}
.w-rev .w-of{color:var(--cit-muted);font-size:20px}
.w-stars{color:var(--cit-accent);display:inline-flex;gap:2px}
/* viewBox-only SVGs: sized here, or the row is 0×0 px (measured 2026-09-28). */
.w-stars svg{width:20px;height:20px}
.w-rev small{display:block;color:var(--cit-muted);font-size:12.5px;margin-top:10px}
.w-quotes{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:26px;margin-top:46px}
.w-quotes figure{margin:0;background:var(--cit-surface);border:1px solid var(--cit-line);
  border-radius:20px;padding:26px;text-align:left}
.w-quotes blockquote{margin:0;font-size:16px;line-height:1.6}
.w-quotes figcaption{margin-top:14px;font-size:11px;letter-spacing:.16em;text-transform:uppercase;
  color:var(--cit-muted)}

/* footer */
.w-foot{background:var(--cit-surface);border-top:1px solid var(--cit-line);padding:64px 0 26px;font-size:14px}
.w-fgrid{display:grid;grid-template-columns:1.3fr 1fr 1fr;gap:34px}
@media(max-width:820px){.w-fgrid{grid-template-columns:1fr;gap:24px}}
.w-foot .w-brand{font-family:var(--cit-font-display);font-size:22px}
.w-legal{border-top:1px solid var(--cit-line);margin-top:34px;padding-top:16px;display:flex;
  flex-wrap:wrap;gap:18px;font-size:12px;color:var(--cit-muted)}
`;

function renderWordmark(recipe: Recipe, data: SiteData, phase: RenderPhase): string {
  const skin = SKINS[recipe.skin] ?? SKINS["coastal-fresh"] ?? Object.values(SKINS)[0]!;
  const photos = data.photos;
  const hero = heroPhoto(data);
  const rooms = roomsFor(data, phase);
  const heroCopy = copyOf(recipe, "hero");
  const roomsCopy = copyOf(recipe, "rooms");
  const featCopy = copyOf(recipe, "features");
  const galCopy = copyOf(recipe, "gallery");
  const place = data.place?.city ?? "";
  const lede = firstSentence(data.intro, 200) || data.tagline;
  // What is LEFT of the intro after the lede — printing the whole intro again
  // repeats the same sentence when the intro is short (measured).
  const rest = data.intro.startsWith(lede) ? data.intro.slice(lede.length).trim() : data.intro;

  // The about frame: the second own photo; a town page without one (plan kepnelkuli-hero) takes the town's first
  // LOCAL picture — never the hero again (dev run 2026-11-25: the town hero twice failed the send gate); with
  // neither, no frame. A lead with one own photo and no town pictures keeps the old frame (its hero).
  const localPics = (data.stock?.gallery ?? []).filter((p) => !isStockPhoto(p));
  // Not a photo a room card already wears (Pirkadat fixture, 11-26: numbered cards took photos[1] too).
  const cardUrls = new Set((rooms ?? []).map((r) => r.photo?.url).filter(Boolean));
  const aboutPic = photos.slice(1).find((p) => !cardUrls.has(p.url)) ?? photos[1] ?? localPics[0] ?? (photos.length && !data.townPhoto && !hero?.baseHero ? hero : undefined);
  const card = (p: { url: string; alt: string } | undefined, alt: string, delay = 0) =>
    `<div class="w-card" ${mo("rise", delay)}>${
      p ? `<img src="${esc(p.url)}" alt="${esc(p.alt || alt)}" loading="lazy">` : photoFill(alt)
    }</div>`;

  const facts: { n: string; l: string }[] = [];
  // Only a count the source states or real units — never the spaces / samples of the mock (statedRoomCount).
  if (statedRoomCount(data))
    facts.push({ n: String(statedRoomCount(data)), l: T(data, "szoba") });
  // Skip a stat that repeats a fact we already counted (the demo lead shows
  // "3 szoba" from sampleRoomCount and "9 szoba" from stats — the same label
  // twice reads as a contradiction).
  const taken = new Set(facts.map((f) => f.l.toLowerCase()));
  for (const s of data.stats ?? []) {
    if (facts.length >= 4) break;
    if (taken.has(s.label.toLowerCase())) continue;
    taken.add(s.label.toLowerCase());
    facts.push({ n: s.value, l: s.label });
  }

  const c0 = data.contact;
  const nav = `<nav class="w-nav" data-cit-ownnav>
    <span class="w-links">
      <a href="#cit-about">${T(data, "A ház")}</a>
      ${rooms ? `<a href="#cit-rooms">${showsSpaces(data) ? roomsNavLabel(data) : unitsTitle(data)}</a>` : ""}
    </span>
    <span class="w-brand-s">${esc(data.name)}</span>
    <span class="w-right">
      ${c0.phone ? `<a href="tel:${esc(c0.phone.replace(/\s+/g, ""))}">${esc(c0.phone)}</a>` : ""}
      <a class="w-pill" href="#cit-enquiry">${T(data, "Foglalás")}</a>
    </span>
  </nav>`;

  // The hero copy is revealed word by word — the intro hands over to it when the
  // growing frame has filled the screen (data-cit-hero-copy is that handshake).
  // No own photo → the typographic hero over the faded regional landscape (data.stock.backdrop,
  // mock only). ⛔ Never a stock INTERIOR as the cover: the backdrop is a landscape, behind the type.
  const backdrop = hero ? undefined : data.stock?.backdrop;
  const heroBlock = backdrop
    ? `${nav}
  <header class="w-hero w-hero--type">
    <img class="w-hero-back" src="${esc(backdrop.url)}" alt="${esc(backdrop.alt)}" aria-hidden="true">
    <div class="w-type cit-words" data-cit-hero-copy ${mo("in", 100)}>
      ${place ? `<div class="w-kick">${esc(place)}</div>` : ""}
      <h1${heroWordFit(data.name)}>${esc(data.name)}</h1>
      ${heroCopy.lead ? `<p class="w-hero-line"${copyHook("hero.lead")}>${accented(heroCopy.lead, heroCopy.accent)}</p>` : ""}
    </div>
  </header>`
    : `${nav}
  <header class="w-hero${data.heroVeil ? " w-hero--veil" : ""}">
    ${hero ? `<img ${parallax(0.7)} data-cit-hero-img${depthHeroAttr(data, hero.url)}${heroFocusVars(hero) ? ` style="${heroFocusVars(hero).slice(1)}"` : ""} src="${esc(hero.url)}" alt="${esc(hero.alt)}">` : photoFill(data.name)}
    <div class="w-hero-copy cit-words" data-cit-hero-copy ${mo("in", 100)}>
      ${place ? `<div class="w-kick">${esc(place)}</div>` : ""}
      <h1${heroWordFit(data.name)}>${esc(data.name)}</h1>
      ${heroCopy.lead ? `<p class="w-hero-line"${copyHook("hero.lead")}>${accented(heroCopy.lead, heroCopy.accent)}</p>` : ""}
    </div>
  </header>`;

  const about = `<section id="cit-about">
    <div class="w-wrap">
      <div class="w-row${photos.length ? "" : " w-row--solo"}">
        ${aboutPic ? `<div class="w-fig">${card(aboutPic, data.name)}</div>` : ""}
        <div>
          <span class="w-spark">${SPARK}</span>
          ${
            // ⛔ Nincs szöveg → nincs elem. Az üres `<h2>` DOBOZA 0 magas, a MARGÓJA
            // viszont helyet foglal (mérve: 527×23px kósza térköz), tehát a vendég egy
            // megmagyarázhatatlan hézagot lát a szekció-cím helyén. A `data.tagline`
            // üres, valahányszor nincs AI-szöveg és a régió-tartalék is üres — ami a
            // korpusz 89%-án igaz. Ugyanaz az őrzés, mint a `rest`-nél két sorral lejjebb.
            (featCopy.title ?? data.tagline)
              ? `<h2${hookPick(["features.title", featCopy.title], ["tagline", data.tagline])} ${mo("up")}>${esc(featCopy.title ?? data.tagline)}</h2>`
              : ""
          }
          <p${hookPick(["intro", firstSentence(data.intro, 200), { part: "first-sentence" }], ["tagline", data.tagline])} ${mo("up", 90)}>${accented(lede, heroCopy.accent)}</p>
          ${rest ? `<p${rest === data.intro ? copyHook("intro") : ""} ${mo("up", 150)}>${esc(rest)}</p>` : ""}
          ${
            data.highlights.length
              ? `<div class="w-chips" ${mo("up", 210)}>${data.highlights
                  .slice(0, 8)
                  .map((h, i) => `<span${highlightHook(data, i)}>${esc(h)}</span>`)
                  .join("")}</div>`
              : ""
          }
        </div>
      </div>
      ${
        facts.length
          ? `<div class="w-facts" ${mo("rise", 120)}>${facts
              .map((f) => `<div><b>${esc(f.n)}</b><span>${esc(f.l)}</span></div>`)
              .join("")}</div>`
          : ""
      }
    </div>
  </section>`;

  const roomsBlock = rooms
    ? `<section id="cit-rooms" data-cit-module="rooms" style="padding-top:0">
    <div class="w-wrap">
      <span class="w-spark">${SPARK}</span>
      <h2 style="font-size:clamp(26px,4vw,46px)"${hookPick(["rooms.title", roomsCopy.title])} ${mo("up")}>${esc(
        roomsCopy.title ?? (showsSpaces(data) ? roomsNavLabel(data) : unitsTitle(data)),
      )}</h2>
      <div class="w-rooms${rooms.length === 1 ? " w-rooms--one" : rooms.length === 2 ? " w-rooms--two" : ""}">
        ${rooms
          // EVERY room, never the first three: the 3-column grid wraps. Measured 2026-09-28
          // (price-where-check, kemences-vendeghaz): `.slice(0, 3)` dropped the 4th room from
          // the page — card, photo and price — while the booking widget still offered it.
          .map(
            (r, i) => `<figure>${roomShell(
              data,
              r,
              i,
              "w-roomlink",
              `<span class="cit-rmbox">${card(r.photo, r.name, i * 140)}${roomHint(data, r)}</span>
          <figcaption>${esc(r.name)}${
            r.capacity ? `<span class="w-note">${esc(r.capacity)}</span>` : ""
          }${r.price ? `<span class="w-note w-price">${esc(r.price)}</span>` : ""}</figcaption>`,
            )}${roomDetails(data, r, i)}</figure>`,
          )
          .join("")}
      </div>
    </div>
  </section>`
    : "";

  // Contract: assets/design-refs/tenant-site/wordmark-grow-b (owner, 2026-10-04 — „a Képek
  // résznél asztali nézeten látszódjon 3 kép egyszerre. Mobilon lehessen a képeket oldal
  // irányba pöckölni”; it replaced the gallery-cap deck). ONE swipeable row holding EVERY photo
  // (the shared lightbox pages through all), a „1 / N” pager under it. Order: photos the page
  // does not show elsewhere first (`galleryOrder`, called below once the other sections
  // exist). The section ALWAYS renders — with no photo a designed fill card — or the module
  // hook would vanish on a data-poor lead (measured by configurator-placement-check).
  // The line under the gallery heading: the copy's eyebrow, else the tagline.
  const galHeadSub = galCopy.eyebrow ?? data.tagline ?? "";
  const galleryOf = (ordered: readonly { url: string; alt: string }[]): string => `<section data-cit-module="gallery" style="padding-top:0">
      <div class="w-wrap">
        <div class="w-gal-head">
          <span class="w-spark">${SPARK}</span>
          ${
            // The gallery's OWN title heads the gallery (Poe3, Renáta b07890e4 / Panna c552c2d0,
            // 2026-11-04: it stood alone in a band under the booking strip, the carousel headed
            // by a bare „Képek”). „Képek” only when the copy gave no title.
            galCopy.title
              ? `<h2${copyHook("gallery.title")} ${mo("up")}>${esc(galCopy.title)}</h2>`
              : `<h2 ${mo("up")}>${T(data, "Képek")}</h2>`
          }
          ${
            galHeadSub
              ? `<p${hookPick(["gallery.eyebrow", galCopy.eyebrow], ["tagline", data.tagline])} ${mo("up", 90)}>${esc(galHeadSub)}</p>`
              : ""
          }
        </div>
        <div class="w-gstrip" data-cit-gstrip>
          <div class="w-gtrack" data-cit-gtrack>${
            ordered.length
              ? ordered
                  .map((p) => `<div class="w-card w-gcard"><img src="${esc(p.url)}" alt="${esc(p.alt || data.name)}" loading="lazy"></div>`)
                  .join("")
              : `<div class="w-card w-gcard">${photoFill(data.name)}</div>`
          }</div>
          ${ordered.length ? galleryPager(data, ordered.length) : ""}
        </div>
      </div>
    </section>`;

  // ⛔ Az EGÉSZ sáv elmarad, ha nincs mit mondania. Ez a szekció EGYETLEN tartalma egy
  // nagy, kiemelt mondat; szöveg nélkül egy üres `<section>` maradna a lapon (saját
  // belső térközzel), vagyis pont az a néma hézag, amit a §2b üres-sáv tilalom tilt.
  // The gallery title now heads the gallery; the big line only carries the tagline, and only
  // when the gallery heading did not already show it — never the same words twice.
  const sayText = data.tagline && data.tagline !== galHeadSub ? data.tagline : "";
  const say = sayText
    ? `<section class="w-say"><div class="w-wrap">
    <p class="cit-words"${copyHook("tagline")} ${mo("in")}>${words(esc(sayText))}</p>
  </div></section>`
    : "";

  // Real guest quotes only — a sample review must never reach a page (§B.17).
  const quotes = (data.reviews ?? []).slice(0, 3);
  const quoteBlock = quotes.length
    ? `<div class="w-quotes">${quotes
        .map(
          (q, i) => `<figure ${mo("up", i * 110)}>
        <blockquote>${esc(q.quote)}</blockquote>
        ${q.author ? `<figcaption>${esc(q.author)}</figcaption>` : ""}</figure>`,
        )
        .join("")}</div>`
    : "";

  const rating = data.rating;
  const review =
    rating || quoteBlock
      ? `<section class="w-rev"><div class="w-wrap">
      ${
        rating
          ? `<div class="w-stars" ${mo("in")} aria-hidden="true">${starIcon().repeat(honestStarCount(data))}</div>
      <div class="w-score" ${mo("up", 90)}>${esc(
        String(rating.value).replace(".", ","),
      )}<span class="w-of"> / ${ratingScale(data)}</span></div>
      ${
        rating.count
          ? `<small ${mo("in", 170)}>${T(data, "{n} vendégértékelés átlaga", {
              n: rating.count,
            })}</small>`
          : ""
      }`
          : ""
      }
      ${quoteBlock}
    </div></section>`
      : "";

  const c = data.contact;
  const footer = `<footer class="w-foot" id="cit-contact">
    <div class="w-wrap">
      <div class="w-fgrid">
        <div>
          <div class="w-brand">${esc(data.name)}</div>
          ${data.tagline ? `<p style="color:var(--cit-muted);max-width:34ch"${copyHook("tagline")}>${esc(data.tagline)}</p>` : ""}
        </div>
        ${c.address ? `<div><div class="w-kick">${T(data, "Cím")}</div><p>${esc(c.address)}</p></div>` : ""}
        <div><div class="w-kick">${T(data, "Kapcsolat")}</div>
          ${c.phone ? `<p><a href="tel:${esc(c.phone.replace(/\s+/g, ""))}">${esc(c.phone)}</a></p>` : ""}
          ${c.email ? `<p><a href="mailto:${esc(c.email)}">${esc(c.email)}</a></p>` : ""}
        </div>
      </div>
      <div class="w-legal">
        <a href="/adatvedelem">${T(data, "Adatvédelmi tájékoztató")}</a>
        <a href="/impresszum">${T(data, "Impresszum")}</a>
        <span>© ${esc(data.name)}</span>
      </div>
    </div>
  </footer>`;

  // The one-shot intro flash is NOT "shown on the page" — it is gone after two seconds.
  // No photo at all (the typographic-hero lead): no gallery section — never one empty frame.
  const galList = galleryPhotos(data);
  // Each picture once (2026-11-24): nothing unseen left → no gallery section, never a repeat strip.
  const galOrdered = galList.length ? galleryOrder(galList, [heroBlock, about, roomsBlock, review, footer].join("")) : [];
  const gallery = galOrdered.length ? galleryOf(galOrdered) : "";

  // Contract wordmark-grow-b: with a booking surface the slim band sits right after the
  // photos (the full calendar closes the page); the enquiry bar keeps its old place.
  const bandMid = hasBookingSurface(data, phase);

  const intro = {
    name: esc(data.name),
    place: esc(place || data.tagline),
    // Owner 2026-11-23 (variant B, design-refs/tenant-site/generator-javitas): FOUR photos
    // cycle in the big frame, none of them the hero; the hero fades in inside the frame as it
    // starts to grow, and is the picture the page keeps — what grows is never what stays.
    // Never a kitchen/bathroom shot in the frame (2026-11-24) — the opening slot's rule (fitsSlot, 11-27: the
    // render gate's fitsOpening; a missing verdict = not fit).
    photos: photos.filter((p) => fitsSlot(p, "opening") && p.url !== hero?.url && !isSamePicture(p.dhash, hero?.dhash)).slice(0, 4).map((p) => p.url),
    ...(hero ? { hero: hero.url } : {}),
  };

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

${WORD_CSS}
${bookingCardCss("wordmark-grow", "0 0 clamp(70px,10vh,124px)")}
${motionCss("calm")}
${intro.photos.length || intro.hero ? introCss() : ""}
  </style>
</head>
<body class="cit-tpl-wordmark-grow">
  ${heroBlock}
  ${about}
  ${roomsBlock}
  ${slotMarker("showcase")}
  ${gallery}
  ${bandMid ? bookingSlot(data, phase) : ""}
  ${say}
  ${slotMarker("trust")}
  ${review}
  ${slotMarker("practical")}
  ${bandMid ? "" : bookingSlot(data, phase)}
  ${slotMarker("closing")}
  ${footer}
  ${intro.photos.length || intro.hero ? introHtml(intro) : ""}
  <script>${motionJs()}${intro.photos.length || intro.hero ? introJs(intro) : ""}</script>${hero && !backdrop && depthHeroJs(data, hero.url) ? `\n  <script>${depthHeroJs(data, hero.url)}</script>` : ""}
</body>
</html>`;
}

export const WORDMARK_GROW: ArtTemplate = {
  id: "wordmark-grow",
  label: "Névből növő — csendes kártyák, szavankénti felfedés (referencia: The Bend Club)", // i18n-exempt: operator-facing (console template picker)
  skins: ["coastal-fresh", "sand-cream-airy", "clay-soft", "editorial-warm"],
  render: renderWordmark,
};
