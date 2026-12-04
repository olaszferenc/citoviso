// E-mail search on free public result pages, in a headless browser, from the box it runs on (ADR-0545, coordinator
// 2026-12-03). Query: "<lodging name>" <town> <e-mail word>. The engines a country uses come from its lexicon
// (contactSearchEngines: HU google, HR yandex); measured from the dev box 2026-12-02/03:
//   - Google (HU): ~1 200 queries/day without a captcha at a 40–80 s gap with a persistent profile; 22–24 % of the
//     e-mail-less leads got a "sure" address (the dev pool, out/eg-pool.log).
//   - Yandex (HR): no block for 40 queries at ~30 s, then a SmartCaptcha after ~50 in a day; an &lang= parameter
//     gets the captcha at once.
// A block is reported, never retried here: the caller stops that engine for the day.
//
// The result is the result blocks (link + visible text): the caller reads addresses out of the text and hands the
// links to the evidence gate as pages to read. Nothing here decides whether an address belongs to a lodging.

import { config } from "../../config.js";

export type ContactSearchEngine = "google" | "yandex";
export const CONTACT_SEARCH_ENGINES: readonly ContactSearchEngine[] = ["google", "yandex"];

export interface SerpBlock {
  /** The result's page off the engine; null when the engine's redirect could not be resolved (the snippet still counts). */
  readonly link: string | null;
  readonly text: string;
}
export type SerpOutcome =
  | { readonly kind: "ok"; readonly blocks: readonly SerpBlock[] }
  | { readonly kind: "blocked"; readonly why: string }
  | { readonly kind: "error"; readonly why: string };

/** Minimum gap between two queries of one engine (a burst trips the bot check), plus up to the same again at random. */
export const ENGINE_GAP_MS: Record<ContactSearchEngine, number> = { google: 40_000, yandex: 30_000 };

const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const ENGINE_HOST = /(^|\.)(google\.[a-z.]+|gstatic\.com|googleusercontent\.com|yandex\.[a-z.]+|ya\.ru|yastatic\.net)$/i;

/** A result link that leads off the engine (its own pages and redirect wrappers are dropped), or null. */
export function externalLink(href: string): string | null {
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;
  if (ENGINE_HOST.test(u.hostname)) {
    const q = u.searchParams.get("q") ?? u.searchParams.get("url");
    return q && /^https?:\/\//.test(q) && u.pathname === "/url" ? externalLink(q) : null;
  }
  return u.href;
}

/** The query of a lead: its name quoted, its town, the country's e-mail word. */
export function contactQuery(name: string, town: string | null, emailWord: string): string {
  const n = name.replace(/["“”„]/g, "").trim();
  return [`"${n}"`, town?.trim() ?? "", emailWord.trim() || "email"].filter(Boolean).join(" ");
}

type Context = import("playwright-core").BrowserContext;
let ctxP: Promise<Context> | null = null;
const pages = new Map<ContactSearchEngine, import("playwright-core").Page>();

async function context(locale: string): Promise<Context> {
  if (!ctxP) {
    ctxP = import("playwright-core").then(async ({ chromium }) => {
      const ctx = await chromium.launchPersistentContext(config.contactSearchProfileDir, {
        executablePath: config.chromiumPath,
        headless: true,
        args: ["--disable-blink-features=AutomationControlled"],
        locale,
        userAgent: UA,
        viewport: { width: 1280, height: 900 },
      });
      await ctx.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => undefined }));
      return ctx;
    });
    ctxP.catch(() => {
      ctxP = null;
    });
  }
  return ctxP;
}

/** Close the browser (the end of a run). */
export async function closeContactSearch(): Promise<void> {
  const p = ctxP;
  ctxP = null;
  pages.clear();
  await p?.then((c) => c.close()).catch(() => {});
}

/** Google's opaque result redirect (/goto?url=<token>, seen on prod 2026-12-03): the target is only in its 302. */
export function engineRedirect(href: string): string | null {
  try {
    const u = new URL(href);
    return /(^|\.)google\.[a-z.]+$/i.test(u.hostname) && u.pathname === "/goto" ? u.href : null;
  } catch {
    return null;
  }
}

/** How many opaque redirects one query resolves (each is one more request to the engine). */
const REDIRECTS_PER_QUERY = 5;

async function resolveRedirect(page: import("playwright-core").Page, href: string): Promise<string | null> {
  const r = await page.request.get(href, { maxRedirects: 0, timeout: 10_000 }).catch(() => null);
  const loc = r?.headers().location;
  if (!loc) return null;
  try {
    return externalLink(new URL(loc, href).href);
  } catch {
    return null;
  }
}

/**
 * One query on one engine. `consentTexts` = the country's consent-button labels (lexicon chainConsentRejectText),
 * clicked when Google shows its consent page first.
 */
export async function searchContacts(
  engine: ContactSearchEngine,
  query: string,
  opts: { readonly hl: string; readonly gl: string; readonly locale: string; readonly consentTexts: readonly string[] },
): Promise<SerpOutcome> {
  const ctx = await context(opts.locale);
  // ONE TAB PER ENGINE: the engines run side by side, and on a shared tab one engine's navigation aborted the
  // other's (prod 2026-12-03 11:01: Yandex net::ERR_ABORTED, Google "0 results" on every query).
  let page = pages.get(engine);
  if (!page || page.isClosed()) {
    page = await ctx.newPage();
    pages.set(engine, page);
  }
  const url =
    engine === "google"
      ? `https://www.google.com/search?hl=${encodeURIComponent(opts.hl)}&gl=${encodeURIComponent(opts.gl)}&q=${encodeURIComponent(query)}`
      : // no &lang=: with it Yandex answers its captcha page (measured 2026-12-02)
        `https://yandex.com/search/?text=${encodeURIComponent(query)}`;
  let status = 0;
  try {
    status = (await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 }))?.status() ?? 0;
  } catch (e) {
    // Yandex first serves a JS "checking your browser" page (/showcaptchafast) that redirects by itself; the
    // redirect aborts goto's own navigation. That is no failure: wait for where it lands.
    if (!/ERR_ABORTED/.test(String((e as Error).message)) || !/showcaptchafast/.test(page.url())) return { kind: "error", why: String((e as Error).message ?? e).split("\n")[0]!.slice(0, 120) };
  }
  if (engine === "yandex" && /showcaptchafast/.test(page.url())) {
    await page.waitForURL((u) => !/showcaptchafast/.test(u.href), { timeout: 20_000 }).catch(() => {});
    await page.waitForLoadState("domcontentloaded").catch(() => {});
  }
  if (engine === "google" && page.url().includes("consent.google") && opts.consentTexts.length) {
    await page
      .locator(opts.consentTexts.map((t) => `button:has-text("${t.replace(/"/g, "")}")`).join(", "))
      .first()
      .click({ timeout: 8_000 })
      .catch(() => {});
    await page.waitForLoadState("domcontentloaded").catch(() => {});
  }
  await page.waitForTimeout(2_500);
  const at = page.url();
  // /showcaptchafast still here after the wait = the browser check did not let us through: a block too.
  if (status === 403 || status === 429 || /\/sorry\/|showcaptcha/.test(at)) return { kind: "blocked", why: status ? `HTTP ${status} ${new URL(at).pathname}` : new URL(at).pathname };
  if (status >= 400) return { kind: "error", why: `HTTP ${status}` };
  // Still on the consent page (the country's button label not found): no result page was read — an error, retried.
  if (at.includes("consent.google")) return { kind: "error", why: "a Google hozzájárulás-oldala nem zárult be" };
  const raw = await page
    .evaluate((eng) => {
      const sel = eng === "google" ? "#rso .MjjYud, #rso > div" : "li.serp-item";
      const blocks = [...document.querySelectorAll(sel)]
        .filter((e) => eng !== "yandex" || !e.querySelector(".label_theme_direct, [data-fast-name='direct']"))
        .map((e) => ({ hrefs: [...e.querySelectorAll("a[href]")].map((a) => (a as HTMLAnchorElement).href), text: (e as HTMLElement).innerText ?? "" }));
      return { blocks, body: (document.body?.innerText ?? "").slice(0, 600), title: document.title ?? "", list: !!document.querySelector(eng === "google" ? "#rso" : ".serp-list, ul#search-result") };
    }, engine)
    .catch(() => null);
  if (!raw) return { kind: "error", why: "az oldal nem olvasható" };
  if (!raw.blocks.length && /captcha|not a robot|unusual traffic|automated|szokatlan forgalm|robot/i.test(raw.body)) return { kind: "blocked", why: "bot-ellenőrzés" };
  // Google now links every result through an opaque /goto redirect (prod 2026-12-03: all 20 blocks, so every query
  // read as "0 results"). The snippet text is the evidence and counts on its own; the link is resolved from the
  // redirect for the first few results (the hit pages the run opens).
  const blocks: SerpBlock[] = [];
  const seen = new Set<string>();
  let redirects = 0;
  for (const b of raw.blocks) {
    const text = b.text.trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    let link = b.hrefs.map(externalLink).find((x): x is string => !!x) ?? null;
    const via = link ? null : b.hrefs.map(engineRedirect).find((x): x is string => !!x);
    if (via && redirects < REDIRECTS_PER_QUERY) {
      redirects++;
      link = await resolveRedirect(page, via);
    }
    blocks.push({ link, text: b.text });
  }
  // A real "name town email" query for a real lodging never has zero results: an empty page is no evidence. The
  // page's path, title and whether it had a result list at all go into the reason (prod 2026-12-04 21:13: 7 of 8
  // queries came back empty from the prod IP while the same queries gave 9 results from the dev box).
  if (blocks.length) return { kind: "ok", blocks };
  const where = `${new URL(at).pathname} · „${raw.title.slice(0, 60)}”`;
  return { kind: "error", why: `${EMPTY_PAGE} · ${raw.list ? "üres találati lista" : "nincs találati lista"} · ${where}` };
}

/** The reason prefix of a result page with no result on it (see EMPTY_STREAK_BLOCK). */
export const EMPTY_PAGE = "0 találat (nem bizonyíték)";
/**
 * Consecutive empty result pages after which an engine counts as blocked for the day. Real "name town email"
 * queries are almost never empty (dev 2026-12-04: 0 of 150 in a night); a run of them is a soft block the engine
 * gives without a captcha (prod 2026-12-04 21:13: 7 of 8 empty), and every further query would only burn the cap.
 */
export const EMPTY_STREAK_BLOCK = 3;

/** The next empty-page streak of an engine after an outcome: +1 on an empty page, 0 on a page with results. */
export function nextEmptyStreak(streak: number, out: SerpOutcome): number {
  if (out.kind === "ok") return 0;
  return out.kind === "error" && out.why.startsWith(EMPTY_PAGE) ? streak + 1 : streak;
}
