// Runtime injector (UI-CONTRACT, ADR-0011). Generated mocks are standalone HTML
// (emailed / hosted / opened from file://), so the shared module runtime is
// INLINED into each document rather than linked — no external dependency, works
// everywhere. The generator emits only the theme tokens (:root) + module slots
// (data-cit-module); this helper injects the CSS + JS before </body>. Idempotent:
// a second pass swaps the runtime for today's instead of stacking a second copy.

import { readFile } from "node:fs/promises";

import { config } from "../config.js";
import type { RenderPhase } from "../engine/recipe.js";
import { huArticleLower } from "../hu.js";
import { packForClientAsync } from "../i18n/packs.js";
import { T } from "../i18n/mail.js";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { jsonForScript } from "../text/jsonForScript.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUNTIME_DIR = path.resolve(HERE, "../../assets/runtime");

let cached: string | null = null;

async function runtimeBlock(): Promise<string> {
  if (cached) return cached;
  const css = await readFile(path.join(RUNTIME_DIR, "cit-modules.css"), "utf8");
  // The money rule travels WITH the widget: a generated mock is opened from
  // file:// and out of e-mail clients, so nothing may be fetched separately.
  const money = await readFile(path.join(RUNTIME_DIR, "cit-money.js"), "utf8");
  // The season rule travels with it for the same reason — and one stronger one: the
  // SERVER freezes this rule's answer onto the booking request and mails it, so the
  // browser must run the very same bytes, not a second implementation that happens to
  // agree today. Inlined BEFORE cit-runtime.js, which calls CitSeason.
  const season = await readFile(path.join(RUNTIME_DIR, "cit-season.cjs"), "utf8");
  const js = await readFile(path.join(RUNTIME_DIR, "cit-runtime.js"), "utf8");
  cached =
    `<style data-cit-runtime>\n${css}\n</style>\n` +
    `<script data-cit-runtime>\n${money}\n${season}\n${js}\n</script>\n`;
  return cached;
}

const SVG_MAIL =
  '<svg viewBox="0 0 24 24" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" ' +
  'aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>';

function readAttr(tag: string, name: string): string {
  const m = new RegExp(`${name}="([^"]*)"`, "i").exec(tag);
  return m ? m[1]! : "";
}

/**
 * No-JS fallback for the booking slot (QA fix, 2026-07-11). The interactive
 * booking widget is built by the inline runtime script; where that script does
 * NOT run (email clients strip <script>, JS disabled, CSP, injection miss) the
 * empty <section data-cit-module="booking"></section> would leave a visible
 * empty band next to the contact column. We deterministically seed each EMPTY
 * booking slot with a themed static enquiry card (uses the same --cit tokens).
 * The runtime clears the slot (slot.textContent="") before mounting the full
 * widget, so with JS the fallback is transparently replaced. Honesty: it only
 * offers real contact (mailto if a real email exists) — no fake availability.
 */
function fillBookingFallback(html: string): string {
  return html.replace(
    /<section([^>]*\bdata-cit-module="booking"[^>]*)>\s*<\/section>/gi,
    (_whole, attrs: string) => {
      const name = readAttr(attrs, "data-cit-name");
      const email = readAttr(attrs, "data-cit-email");
      const lead = name
        ? // ⛔ ADR-0101 ①: a névelő a szállás NEVÉBŐL dől el, nem „a(z)"-zel kerüljük ki.
          `Vegye fel a kapcsolatot ${huArticleLower(name)} ${name} szállással időpont-egyeztetéshez.`
        : "Vegye fel a kapcsolatot időpont-egyeztetéshez.";
      const cta = email
        ? `<a class="cit-book__submit" href="mailto:${email}?subject=${encodeURIComponent(
            "Érdeklődés" + (name ? ` — ${name}` : ""),
          )}">Érdeklődés e-mailben</a>`
        : "";
      const fallback =
        `<div class="cit-book cit-book--card" data-cit-fallback>` +
        `<p class="cit-book__title">${SVG_MAIL}<span>Érdeklődés</span></p>` +
        `<p class="cit-book__note">${lead}</p>` +
        cta +
        `<p class="cit-book__note">Előzetes érdeklődés — nem végleges foglalás. A szállás visszaigazol.</p>` +
        `</div>`;
      return `<section${attrs}>${fallback}</section>`;
    },
  );
}

// Selectors for scroll-reveal / entrance-animation content that archetypes tend
// to hide by default (opacity:0 / transform) and reveal with JS. Broad, class-
// name-agnostic net so no-JS contexts (email clients strip <script>) never end
// up with 76%-invisible pages. Covers the common conventions + inline opacity:0.
const REVEAL_NET_SEL =
  '[class*="reveal"],[class*="fade"],[class*="inview"],[class*="in-view"],' +
  '[class*="appear"],[class*="animate"],[class*="scroll-anim"],' +
  '[style*="opacity:0"],[style*="opacity: 0"]';

/**
 * Head-injected guards (QA fix, 2026-07-11 — scroll-reveal empty-band):
 *  1) A synchronous <script> that adds `cit-anim` to <html> BEFORE the archetype
 *     CSS is parsed. New archetypes gate their hidden state behind `.cit-anim`
 *     (content visible by default → visible without JS; hidden only when JS runs
 *     and will animate it back in). No flash: the class is set before first paint.
 *  2) A <noscript> net that force-shows any hide-by-default reveal content — a
 *     safety belt for existing corpus designs that hide unconditionally.
 */
/**
 * ⛔ THE NET HAD A HOLE: THE OPENING ANIMATION (measured 2026-09-14).
 *
 * The ADR-0115 intro overlays (`.cit-fintro` on arch-frames, `.cit-intro` on
 * wordmark-grow) are `position:fixed; inset:0` with an OPAQUE background, and the
 * name inside them only becomes visible once JS adds `.cit-on`. The element is
 * removed by JS too. With scripts off, therefore, neither happens: the visitor
 * gets a FULL-SCREEN BLANK PANEL over the whole page. Photographed at 390 px —
 * an empty cream rectangle, nothing else, on both templates.
 *
 * The rule above cannot reach it: it force-SHOWS hidden content, and the problem
 * here is the opposite — an overlay that should never have appeared. Without JS
 * there is no animation to play, so the overlay has no reason to exist.
 */
const NO_JS_INTRO_KILL = ".cit-fintro,.cit-intro{display:none!important}";

const HEAD_GUARDS =
  `<script data-cit-runtime>document.documentElement.classList.add('cit-anim')</script>` +
  `<noscript data-cit-runtime><style>${REVEAL_NET_SEL}` +
  `{opacity:1!important;transform:none!important;visibility:visible!important}` +
  NO_JS_INTRO_KILL +
  `</style></noscript>`;

function injectHeadGuards(html: string): string {
  if (/<head[^>]*>/i.test(html)) return html.replace(/(<head[^>]*>)/i, (m) => m + HEAD_GUARDS);
  if (/<html[^>]*>/i.test(html)) return html.replace(/(<html[^>]*>)/i, (m) => m + HEAD_GUARDS);
  return HEAD_GUARDS + html;
}

// Citoviso credit strip — a subtle, clickable "made by" line under the page footer, on both
// the mock and the live tenant site (growth + attribution). Skin-agnostic neutral colors so it
// reads on any background; a real anchor to citoviso.com (openable, as requested).
// MOCK: off unless MOCK_CITOVISO_CREDIT=1 (owner, 2026-10-04, ADR-0318); LIVE: always on.
const CIT_CREDIT =
  `<div data-cit-runtime style="font:400 13px/1.5 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;` +
  `text-align:center;padding:16px 20px;color:#8a8a8a;border-top:1px solid rgba(128,128,128,.22)">` +
  `Ezt az oldalt a <a href="https://citoviso.com" target="_blank" rel="noopener" ` +
  `style="color:inherit;text-decoration:underline">Citoviso</a> készítette — modern honlap percek alatt.` +
  `</div>`;

const CREDIT_LINK = `<a href="https://citoviso.com" target="_blank" rel="noopener" style="color:inherit;text-decoration:underline">Citoviso</a>`;

/**
 * The credit strip in the page's language (ORSZÁG-RÉTEG 3/6). Hungarian → CIT_CREDIT, byte for byte;
 * any other language → the same strip, the sentence through T() (until 2026-11-17 a Bulgarian live
 * page closed on a Hungarian sentence). `data-cit-credit` marks it so a refresh can find it again.
 */
function creditStrip(lang: string | undefined): string {
  if (!lang || lang === "hu") return CIT_CREDIT;
  return (
    `<div data-cit-runtime data-cit-credit style="font:400 13px/1.5 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;` +
    `text-align:center;padding:16px 20px;color:#8a8a8a;border-top:1px solid rgba(128,128,128,.22)">` +
    T(lang, "Ezt az oldalt a {brand} készítette — modern honlap percek alatt.", { brand: CREDIT_LINK }) +
    `</div>`
  );
}

/** The client runtime's own visible strings — every `tr("…")` literal of cit-runtime.js. */
let runtimeStringsCache: string[] | null = null;
async function runtimeStrings(): Promise<string[]> {
  if (runtimeStringsCache) return runtimeStringsCache;
  const js = await readFile(path.join(RUNTIME_DIR, "cit-runtime.js"), "utf8");
  // 3/10: trn("…", n) — the plural-aware lookup — names its key the same way.
  runtimeStringsCache = [...new Set([...js.matchAll(/\btrn?\("((?:[^"\\]|\\.)*)"[),]/g)].map((m) => JSON.parse(`"${m[1]}"`) as string))];
  return runtimeStringsCache;
}

/** The language's translations of exactly the runtime's strings (missing ones left out → tr() shows the source). */
async function runtimePack(lang: string): Promise<Record<string, string>> {
  const pack = await packForClientAsync(lang);
  const out: Record<string, string> = {};
  for (const k of await runtimeStrings()) if (pack[k]) out[k] = pack[k];
  return out;
}

/**
 * ORSZÁG-RÉTEG 3/6 (the mock's language gate): which of the strings injectRuntime() adds to a
 * `lang` page would show in Hungarian — the client widgets' `tr()` literals missing from the
 * language's pack, and the credit sentence when the phase shows it. Hungarian → [].
 */
export async function runtimeUntranslated(lang: string | undefined, phase: RenderPhase = "mock"): Promise<string[]> {
  if (!lang || lang === "hu") return [];
  const pack = await packForClientAsync(lang);
  const missing = (await runtimeStrings()).filter((s) => !pack[s]);
  if (phase === "live" || config.mockCitovisoCredit) {
    const credit = "Ezt az oldalt a {brand} készítette — modern honlap percek alatt.";
    if (!pack[credit]) missing.push(credit);
  }
  return missing;
}

/** Every block injectRuntime added: head guards, i18n map, style, script, credit strip. */
const RUNTIME_BLOCKS: readonly RegExp[] = [
  /<script data-cit-runtime>[\s\S]*?<\/script>\n?/g,
  /<style data-cit-runtime>[\s\S]*?<\/style>\n?/g,
  /<noscript data-cit-runtime>[\s\S]*?<\/noscript>\n?/g,
  /<div data-cit-runtime[^>]*>[\s\S]*?<\/div>\n?/g,
];

/** The page without the runtime blocks injectRuntime added (the rest is untouched). */
export function stripRuntime(html: string): string {
  return RUNTIME_BLOCKS.reduce((h, re) => h.replace(re, ""), html);
}

/**
 * Inline the module runtime (CSS+JS) before </body>, seed no-JS fallbacks, add the head
 * guards, and append the Citoviso credit strip (live always; mock only when
 * config.mockCitovisoCredit is on — an unmarked caller counts as a mock, so a forgotten
 * phase can never put the ad back on a lead's preview).
 * `lang` (ADR-0036): non-Hungarian pages get a window.CIT_I18N map injected BEFORE the
 * runtime script, so the client widgets (booking, lightbox) resolve their labels via tr().
 *
 * ⛔ Elek 2026-10-11 K4: an already processed page is REFRESHED, not skipped. The runtime
 * is baked into every stored mock, so "already injected → return" froze each sent mock on
 * the runtime of its send day: the portal-sync band and the „a portálon foglalták” nights
 * never reached the leads the feature was built for. The old blocks are swapped for
 * today's; a page that carried the credit strip keeps it, and the language comes from the
 * page itself when the caller does not know it.
 */
export async function injectRuntime(
  html: string,
  lang?: string,
  phase: RenderPhase = "mock",
): Promise<string> {
  if (html.includes("data-cit-runtime")) {
    const hadCredit = html.includes(">Citoviso</a> készítette") || html.includes("data-cit-credit");
    const pageLang = lang ?? /<html[^>]*\blang="([a-z]{2})"/i.exec(html)?.[1]?.toLowerCase();
    return injectRuntime(stripRuntime(html), pageLang, hadCredit ? "live" : phase);
  }
  let out = fillBookingFallback(html);
  out = injectHeadGuards(out);
  const block = await runtimeBlock();
  // ORSZÁG-RÉTEG 3/6: only the runtime's OWN strings (its `tr("…")` literals — the only tr() calls
  // there are), not the whole pack. Until 2026-11-17 every foreign page carried all ~7000 catalog
  // strings, console texts with ⛔/✅ glyphs among them — so the design gate (no emoji, §B.4) flagged
  // EVERY non-Hungarian mock, and the page shipped our operator vocabulary to the guest.
  const i18n =
    lang && lang !== "hu"
      ? `<script data-cit-runtime>window.CIT_I18N=${jsonForScript(await runtimePack(lang))}</script>\n`
      : "";
  const credit = phase === "live" || config.mockCitovisoCredit ? `${creditStrip(lang)}\n` : "";
  const tail = `${credit}${i18n}${block}`;
  // ⛔ A FUNCTION, never a string: the tail is the runtime JS, and a string replacement expands
  // `$&` / `$'` inside it (2026-12-04: a `"\\$&"` in cit-runtime.js broke every live page).
  if (/<\/body>/i.test(out)) return out.replace(/<\/body>/i, () => `${tail}</body>`);
  return out + "\n" + tail; // no </body> — append as a safe fallback
}
