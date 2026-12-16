// BOOKING-ADATLAP KERESŐMOTOR NÉLKÜL (koordinátor 2026-12-16: „a Booking-adatlapot keresés NÉLKÜL is keresd: … a Booking
// saját keresője név+település alapján”). Regiszteres országban (src/scraper/registers/list.ts) az e-mail nélküli,
// tárolt Booking-oldal nélküli leadre: a neve (ha kell, + település) a Booking SAJÁT úti cél-kiegészítőjébe megy (a
// booking.com keresőmezője, az oldal saját GraphQL-hívása); a válasz szállásai (HOTEL) koordinátával jönnek, és csak az a
// lead szállása, amelyik ott áll, ahol a lead (src/scraper/bookingSuggest.ts pickSuggestion: ≤ 0,3 km + név-fedés ≥ 0,5,
// vagy ≤ 2 km + név-fedés ≥ 0,8; két jelölt = kétes, nincs). Az adatlap címét a Booking saját találati listája adja
// (?dest_type=hotel, a szállás címével egyező kártya) — slugot nem találunk ki. Írja: raw.portalSuggest
// ({booking: {url, destId, title, km, coverage} | null, why?, at}); az oldalt a portal-page-read olvassa (változatlan
// azonossági kapu), és az kiírt licencszámmal köt a regiszterhez (lodgingRegister.ts).
// Mérve 2026-12-16 (dev, PT honlap nélküli / elavult, 148 lead): 72 talált (keresőmotor 107, oldaltérkép 35).
//
// TISZTESSÉG: azonosított UA (PORTAL_USER_AGENT), egy böngésző, sorosan, leadenként ≥ 4 s köz; bot-fal / 403 / 429 → a
// futás leáll, nem kerüljük meg. Fék: STOP-fájl (~/portal-booking-suggest.STOP) és --budget-min = leáll; terhelés /
// memória fölött VÁR (a portal-page-read szabálya).
//
//   npx tsx scripts/portal-booking-suggest.mts                     # száraz: keres, kiírja, nem ír
//   npx tsx scripts/portal-booking-suggest.mts --go --limit 120     # ír (dev / éles DB a .env szerint)
//   npx tsx scripts/portal-booking-suggest.mts --ids <id>,<id>      # célzottan (esedékességtől függetlenül)
//   opciók: --budget-min 25 · --gap-ms 4000 · --out eredmeny.jsonl

import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { availableParallelism, freemem, homedir, loadavg } from "node:os";
import { sql } from "kysely";
import { chromium, type Page } from "playwright-core";
import { config } from "../src/config.js";
import { PORTAL_USER_AGENT } from "../src/scraper/sources/portals/politeness.js";
import { leadListingUrl, memAvailableMb, pageReadLoadMax } from "../src/scraper/portalPageRead.js";
import { REGISTER_COUNTRIES } from "../src/scraper/lodgingRegister.js";
import {
  AUTOCOMPLETE_QUERY,
  autocompleteInput,
  pageOfCards,
  parseAutocomplete,
  pickSuggestion,
  suggestDue,
  type StoredSuggest,
} from "../src/scraper/bookingSuggest.js";

const arg = (k: string): string | undefined => {
  const i = process.argv.indexOf(k);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const GO = process.argv.includes("--go");
const OUT = arg("--out");
const IDS = (arg("--ids") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const LIMIT = Number(arg("--limit") ?? 120);
const BUDGET_MS = Number(arg("--budget-min") ?? 25) * 60_000;
const GAP_MS = Math.max(4_000, Number(arg("--gap-ms") ?? 4_000));
const STOP_FILE = `${homedir()}/portal-booking-suggest.STOP`;
const LOADMAX = pageReadLoadMax(process.env.LOADMAX, availableParallelism());
const MEMMIN = Number(process.env.MEMMIN ?? 1500);
const PAGE_TIMEOUT_MS = 40_000;
const HOME = "https://www.booking.com/index.html";

interface LeadRow {
  readonly id: string;
  readonly name: string;
  readonly lat: number | null;
  readonly lng: number | null;
  readonly qualification: string | null;
  readonly raw: Record<string, unknown>;
}

const log = (s: string): void => console.log(`${new Date().toISOString().slice(11, 19)} ${s}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function availMb(): number {
  try {
    return memAvailableMb(readFileSync("/proc/meminfo", "utf8")) ?? Math.round(freemem() / 1_048_576);
  } catch {
    return Math.round(freemem() / 1_048_576);
  }
}
function brake(started: number): string | null {
  if (existsSync(STOP_FILE)) return `STOP-fájl (${STOP_FILE})`;
  if (Date.now() - started > BUDGET_MS) return "idő-keret letelt";
  return null;
}
async function waitIdle(started: number): Promise<string | null> {
  for (;;) {
    const stop = brake(started);
    if (stop) return stop;
    const why = loadavg()[0]! > LOADMAX ? `terhelés ${loadavg()[0]!.toFixed(1)} > ${LOADMAX}` : availMb() < MEMMIN ? `memória ${availMb()} MB < ${MEMMIN}` : null;
    if (!why) return null;
    log(`  … vár: ${why}`);
    await sleep(60_000);
  }
}

async function loadLeads(): Promise<LeadRow[]> {
  const { db } = await import("../src/db/client.js");
  const r = await sql<LeadRow>`
    select l.id, l.name, l.lat, l.lng, l.qualification, l.raw
    from lead l
    where upper(coalesce(l.raw->>'country', '')) = any(${[...REGISTER_COUNTRIES]}::text[])
      and coalesce(l.raw->>'email', '') = ''
      and l.lat is not null and l.lng is not null
      and (${IDS.length > 0} or coalesce(l.raw->'portalSuggest'->>'at', '') < (now() - interval '30 days')::text)
      and (${IDS.length === 0} or l.id = any(${IDS}::uuid[]))
    order by case l.qualification when 'no_site' then 0 when 'outdated' then 1 else 2 end, l.created_at desc
    limit ${LIMIT * 4}`.execute(db);
  return r.rows;
}

/** A bot wall: Booking's AWS WAF interstitial (HTTP 202, an empty shell with its challenge script). */
async function isWall(p: Page, status: number): Promise<boolean> {
  if (status === 403 || status === 429) return true;
  const html = await p.content();
  return status === 202 && html.length < 20_000;
}

/** Open booking.com once (the WAF check completes in the browser by itself); false = a wall stayed. */
async function openHome(p: Page): Promise<boolean> {
  const res = await p.goto(HOME, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
  await p.waitForLoadState("networkidle", { timeout: 12_000 }).catch(() => {});
  if (await isWall(p, res?.status() ?? 0)) {
    await p.waitForNavigation({ timeout: 12_000 }).catch(() => {});
    await p.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
    if (await isWall(p, 202)) return false;
  }
  return true;
}

/** A call that never answers is a failure, not a stuck run (the in-page fetch has no Playwright timeout). */
function withTimeout<T>(pr: Promise<T>, ms: number, what: string): Promise<T> {
  let t: NodeJS.Timeout | undefined;
  return Promise.race([pr, new Promise<T>((_, rej) => { t = setTimeout(() => rej(new Error(`timeout: ${what}`)), ms); })]).finally(() => clearTimeout(t));
}

async function ask(p: Page, prefix: string): Promise<{ status: number; json: unknown }> {
  const input = autocompleteInput(prefix, randomBytes(16).toString("hex"));
  return withTimeout(p.evaluate(async ([query, inp]) => {
    const r = await fetch("/dml/graphql", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ operationName: "AutoComplete", query, variables: { input: inp } }) });
    let json: unknown = null;
    try { json = await r.json(); } catch { json = null; }
    return { status: r.status, json };
  }, [AUTOCOMPLETE_QUERY, input] as const), 30_000, "a kiegészítő nem válaszolt");
}

/** Booking's result list for one property: its cards (title + link). */
async function cardsOf(p: Page, destId: string): Promise<{ status: number; cards: { title: string; href: string }[] }> {
  const res = await p.goto(`https://www.booking.com/searchresults.html?dest_id=${encodeURIComponent(destId)}&dest_type=hotel&group_adults=2&no_rooms=1&group_children=0`, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
  await p.waitForSelector('[data-testid="property-card"]', { timeout: 25_000 }).catch(() => {});
  const cards = await p.$$eval('[data-testid="property-card"]', (els) => els.slice(0, 6).map((e) => ({
    title: e.querySelector('[data-testid="title"]')?.textContent?.trim() ?? "",
    href: (e.querySelector('a[data-testid="title-link"]') as HTMLAnchorElement | null)?.href ?? "",
  })));
  return { status: res?.status() ?? 0, cards };
}

async function write(id: string, v: StoredSuggest): Promise<void> {
  const { db } = await import("../src/db/client.js");
  await sql`update lead set raw = coalesce(raw, '{}'::jsonb) || jsonb_build_object('portalSuggest', ${JSON.stringify(v)}::jsonb) where id = ${id}`.execute(db);
}

const started = Date.now();
const leads = (await loadLeads()).filter((l) => IDS.length > 0 || (!leadListingUrl("booking", l.raw) && suggestDue(l.raw))).slice(0, LIMIT);
log(`Booking név-kiegészítő · ${GO ? "ÍR" : "száraz"} · ${leads.length} lead · köz ${GAP_MS / 1000} s`);
const tally = { found: 0, noHotel: 0, notNear: 0, noCard: 0, failed: 0 };
let stop: string | null = null;
const browser = await chromium.launch({ executablePath: config.chromiumPath });
try {
  const ctx = await browser.newContext({ locale: "en-GB", userAgent: PORTAL_USER_AGENT });
  const p = await ctx.newPage();
  p.setDefaultTimeout(PAGE_TIMEOUT_MS);
  if (leads.length && !(await openHome(p))) stop = "bot-fal a booking.com kezdőlapján — leállunk, nem kerüljük meg";
  for (const [i, l] of leads.entries()) {
    if (stop) break;
    stop = await waitIdle(started);
    if (stop) break;
    if (i > 0) await sleep(GAP_MS);
    const city = typeof l.raw.city === "string" ? l.raw.city : "";
    const country = typeof l.raw.country === "string" ? l.raw.country : null;
    const at = new Date().toISOString();
    let pick = null as ReturnType<typeof pickSuggestion>;
    let seen = 0;
    try {
      for (const q of city ? [l.name, `${l.name} ${city}`] : [l.name]) {
        const a = await ask(p, q);
        if (a.status === 403 || a.status === 429) { stop = `HTTP ${a.status} a kiegészítőn — leállunk, nem kerüljük meg`; break; }
        const sugs = parseAutocomplete(a.json);
        seen += sugs.length;
        pick = pickSuggestion({ name: l.name, lat: l.lat, lng: l.lng, country }, sugs);
        if (pick) break;
        await sleep(1_500);
      }
    } catch (e) {
      tally.failed++;
      log(`  ✗ ${l.name} — ${String(e).slice(0, 120)}`);
      if (tally.failed >= 3) { stop = "3 hiba"; break; }
      continue;
    }
    if (stop) break;
    let v: StoredSuggest;
    if (!pick) {
      const why = seen ? "nincs a lead helyén álló szállás a javaslatok közt" : "a Booking nem ismer ilyen nevű szállást";
      seen ? tally.notNear++ : tally.noHotel++;
      v = { booking: null, why, at };
    } else {
      const c = await withTimeout(cardsOf(p, pick.s.destId), 120_000, "a találati lista nem töltött be").catch((e) => { log(`  ✗ ${l.name} — ${String(e).slice(0, 100)}`); return null; });
      if (!c) { tally.failed++; if (tally.failed >= 3) { stop = "3 hiba"; break; } continue; }
      if (await isWall(p, c.status)) { stop = `bot-fal a találati listán (HTTP ${c.status}) — leállunk, nem kerüljük meg`; break; }
      const url = pageOfCards(c.cards, pick.s.title);
      if (!url) { tally.noCard++; v = { booking: null, why: `a találati lista nem adta a szállás oldalát (${pick.s.title})`, at }; }
      else {
        tally.found++;
        v = { booking: { url, destId: pick.s.destId, title: pick.s.title, km: Math.round(pick.km * 1000) / 1000, coverage: pick.coverage }, at };
      }
      // back to the home page: the next autocomplete runs from Booking's own page, as the box does
      await p.goto(HOME, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS }).catch(() => {});
    }
    log(`  ${v.booking ? "✓" : "–"} ${l.qualification ?? "?"} ${l.name} (${city || "—"}) → ${v.booking ? `${v.booking.title} · ${v.booking.km} km · ${v.booking.url}` : v.why}`);
    if (OUT) appendFileSync(OUT, JSON.stringify({ id: l.id, name: l.name, city, qualification: l.qualification, ...v }) + "\n");
    if (GO) await write(l.id, v);
  }
} finally {
  await browser.close().catch(() => {});
}
log(`kész: oldal ${tally.found} · Booking nem ismeri ${tally.noHotel} · nem a lead helyén ${tally.notNear} · lista nem adta ${tally.noCard} · hiba ${tally.failed}${stop ? ` · LEÁLLT: ${stop}` : ""}`);
const { db } = await import("../src/db/client.js");
await db.destroy();
