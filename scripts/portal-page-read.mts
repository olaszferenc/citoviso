// PORTÁL-OLDAL OLVASÓ (ADR-0610, tulaj 2026-12-14: a Booking-oldal olvasása feloldva, „sőt! … az ott használt képeit
// raknánk be a tervbe”; ugyanaznap az Airbnb is). A lead SAJÁT tárolt hirdetését olvassa (Booking /hotel/<cc>/<slug>,
// Airbnb /rooms/<id>), és egy olvasásból írja:
//   · raw.bookingRating / raw.airbnbRating — a pontszám (src/scraper/portalPageRead.ts storedReading),
//   · raw.portalProfiles[] — egy booking_com / airbnb profil a szállás saját képeivel (provenance portal, high sáv),
//   · raw.registerIds — az oldalon kiírt szállás-regiszter azonosító (PT: „License number: 12345/AL”; minta az ország
//     szótárában: lodgingRegisterIdPatterns) — a regiszter-forrás (lodgingRegister.ts) ezzel köti a leadet az adatlaphoz.
// AZONOSSÁG (§B.17) írás előtt: tétel-kulcs + név-fedés ≥ 0,8 + település; bukásnál miss: "identity", se szám, se kép,
// és a korábbi profilja is lekerül. Ugyanaz a hirdetés MÁSIK leaden is → miss: "identity" (melyiké? nem tudjuk).
//
// TISZTESSÉG: egy böngésző, sorosan, oldalak között ≥ 5 s; fal (bot-kihívás) / 403 / 429 → a FUTÁS leáll, nem kerüljük
// meg (a feloldás az olvasásra szól). Fék: STOP-fájl és --budget-min = leáll; LOADMAX (1 perces terhelés, alapból 2×mag)
// és MEMMIN (elérhető MB) fölött VÁR (percenként újranéz), nem áll le — egy nice-19-es, egy böngészős olvasó (koordinátor
// 12-14: a fix LOADMAX=6 a 8 magos éles gépen minden óránkénti futást az első oldal előtt leállított).
// Sorrend: a küldési sor (queued), a tulaj lapja (held, volt a lapon), a többi tartott sor, végül a többi lead.
//
//   npx tsx scripts/portal-page-read.mts                         # száraz: olvas, kiírja, nem ír
//   npx tsx scripts/portal-page-read.mts --go --limit 200        # ír (dev / éles DB a .env szerint)
//   npx tsx scripts/portal-page-read.mts --from-json minta.json --out eredmeny.jsonl   # vak mérés: DB nélkül
//   npx tsx scripts/portal-page-read.mts --go --ids <id>,<id>   # célzottan ezek (esedékességtől függetlenül)
//   forrás: a tárolt oldaltérképes Booking-találat és Airbnb /rooms/; REGISZTERES országban (src/scraper/registers/list.ts)
//   a vendég-keresés Booking-találata is (raw.portalSearch, high/medium — searchBookingUrl; koordinátor 12-16), mert az
//   oldal kiírt licencszáma köti a szállást a regiszter-adatlapjához; az azonosság-kapu ugyanaz. Harmadik forrás: a Booking
//   saját név-kiegészítője a lead koordinátáján (raw.portalSuggest — portal-booking-suggest.mts, keresőmotor nélkül).
//   opciók: --portal booking|airbnb|both (alap both) · --budget-min 50 · --gap-ms 5000

import { existsSync, readFileSync, appendFileSync } from "node:fs";
import { availableParallelism, freemem, homedir, loadavg } from "node:os";
import { sql } from "kysely";
import { chromium, type Browser } from "playwright-core";
import { config } from "../src/config.js";
import { PORTAL_USER_AGENT } from "../src/scraper/sources/portals/politeness.js";
import {
  canonicalListingUrl,
  judgePageIdentity,
  leadListingUrl,
  PAGE_PORTAL_ID,
  parseAirbnbReviews,
  parseListingPage,
  profileOfPage,
  RATING_FIELD,
  REVIEWS_FIELD,
  readingDue,
  memAvailableMb,
  pageReadLoadMax,
  storedReading,
  storedReviews,
  unitPage,
  type PagePortal,
  type PageReading,
} from "../src/scraper/portalPageRead.js";
import { listingRegisterIds, REGISTER_COUNTRIES, type StoredRegisterId } from "../src/scraper/lodgingRegister.js";

const arg = (k: string): string | undefined => {
  const i = process.argv.indexOf(k);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const GO = process.argv.includes("--go");
const FROM_JSON = arg("--from-json");
const OUT = arg("--out");
/** Only these leads (comma-separated ids), whether due or not — a targeted re-read. */
const IDS = (arg("--ids") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const LIMIT = Number(arg("--limit") ?? 200);
const BUDGET_MS = Number(arg("--budget-min") ?? 50) * 60_000;
const GAP_MS = Math.max(5_000, Number(arg("--gap-ms") ?? 5_000));
const PORTALS: PagePortal[] = (() => {
  const p = arg("--portal") ?? "both";
  return p === "both" ? ["booking", "airbnb"] : [p as PagePortal];
})();
const STOP_FILE = `${homedir()}/portal-page-read.STOP`;
const LOADMAX = pageReadLoadMax(process.env.LOADMAX, availableParallelism());
const HOLD_STEP_MS = 60_000;
const MEMMIN = Number(process.env.MEMMIN ?? 1500);
const PAGE_TIMEOUT_MS = 40_000;
/** Everything one page may take (goto + settle + the one WAF wait + reading), after which its context is closed. */
const PAGE_HARD_MS = 120_000;

interface LeadRow {
  readonly id: string;
  readonly name: string;
  readonly raw: Record<string, unknown>;
}

const log = (s: string): void => console.log(`${new Date().toISOString().slice(11, 19)} ${s}`);

/** Why the run must stop now, or null (STOP file, time budget). */
function brake(started: number): string | null {
  if (existsSync(STOP_FILE)) return `STOP-fájl (${STOP_FILE})`;
  if (Date.now() - started > BUDGET_MS) return "idő-keret letelt";
  return null;
}

function availMb(): number {
  try {
    return memAvailableMb(readFileSync("/proc/meminfo", "utf8")) ?? Math.round(freemem() / 1_048_576);
  } catch {
    return Math.round(freemem() / 1_048_576);
  }
}

/** Why the machine is too busy for the next page right now, or null. */
function busy(): string | null {
  if (loadavg()[0]! > LOADMAX) return `terhelés ${loadavg()[0]!.toFixed(1)} > LOADMAX ${LOADMAX}`;
  if (availMb() < MEMMIN) return `elérhető memória ${availMb()} MB < MEMMIN ${MEMMIN}`;
  return null;
}

/** Wait while the machine is busy — the run is not stopped by load, only by the STOP file or the time budget. */
async function waitIdle(started: number): Promise<string | null> {
  for (let why = busy(); why; why = busy()) {
    const stop = brake(started);
    if (stop) return `${stop} (várt: ${why})`;
    log(`  … vár: ${why}`);
    tally.waited++;
    await new Promise((r) => setTimeout(r, HOLD_STEP_MS));
  }
  return brake(started);
}

async function loadLeads(): Promise<LeadRow[]> {
  if (FROM_JSON) return JSON.parse(readFileSync(FROM_JSON, "utf8")) as LeadRow[];
  const { db } = await import("../src/db/client.js");
  // Coarse SQL filter (a stored Booking sitemap hit or an Airbnb /rooms/ URL anywhere, reading older than 30 days);
  // the exact rule is readingDue below. The coarse filter lets through leads that are NOT due (a lead read yesterday
  // on Booking passes on its missing Airbnb reading), so the rows are taken page by page until LIMIT due pages are
  // found — a fixed window of LIMIT × 4 rows was filled by held, already-read leads (measured live 12-18: 1174 of the
  // 1200 rows not due, 0–3 pages a run while 5748 leads were due, 519 of them PT leads waiting for their licence number).
  // Within a priority, a register country's lead without an e-mail comes first: its page's licence number is its
  // contact source (lodgingRegister.ts).
  const due = (raw: Record<string, unknown>): number => PORTALS.filter((p) => leadListingUrl(p, raw) && (IDS.length > 0 || readingDue(p, raw))).length;
  const out: LeadRow[] = [];
  let pages = 0;
  const BATCH = Math.max(LIMIT * 4, 400);
  for (let offset = 0; pages < LIMIT; offset += BATCH) {
    const rows = await loadBatch(db, offset, BATCH);
    for (const row of rows) {
      const n = due(row.raw);
      if (!n) continue;
      out.push(row);
      pages += n;
    }
    if (rows.length < BATCH) break;
  }
  return out;
}

async function loadBatch(db: Awaited<typeof import("../src/db/client.js")>["db"], offset: number, batch: number): Promise<LeadRow[]> {
  const r = await sql<LeadRow & { prio: number }>`
    select l.id, l.name, l.raw,
      case when exists (select 1 from outreach_dispatch d where d.lead_id = l.id and d.status = 'queued') then 0
           when exists (select 1 from outreach_dispatch d join mock_artifact hm on hm.lead_id = d.lead_id
                        where d.lead_id = l.id and d.status = 'held' and hm.status <> 'rejected'
                          and hm.inputs->'renderGate'->>'verdict' = 'pass') then 1
           when exists (select 1 from outreach_dispatch d where d.lead_id = l.id and d.status = 'held') then 2
           else 3 end as prio
    from lead l
    where (l.raw->'portalPresence'->'booking'->>'band' in ('high', 'medium') or l.raw::text ~ 'airbnb\\.[a-z.]+/rooms/[0-9]'
           -- a register country: the search's Booking hit too (searchBookingUrl — the page prints the licence number)
           or (upper(coalesce(l.raw->>'country', '')) = any(${[...REGISTER_COUNTRIES]}::text[])
               and l.raw->'portalSearch'->'hits' @> '[{"portal":"booking"}]'::jsonb)
           -- the page Booking's own name lookup found at the lead's coordinate (portal-booking-suggest.mts)
           or l.raw->'portalSuggest'->'booking'->>'url' is not null)
      and (${IDS.length > 0} or coalesce(l.raw->'bookingRating'->>'at', '') < (now() - interval '30 days')::text
           or coalesce(l.raw->'airbnbRating'->>'at', '') < (now() - interval '30 days')::text
           -- a proven reading from before the reviews were kept (owner 12-16): read once more (readingDue)
           or (jsonb_typeof(l.raw->'bookingRating'->'value') = 'number' and not l.raw ? 'bookingReviews')
           or (jsonb_typeof(l.raw->'airbnbRating'->'value') = 'number' and not l.raw ? 'airbnbReviews'))
      and (${IDS.length === 0} or l.id = any(${IDS}::uuid[]))
    order by prio,
      case when upper(coalesce(l.raw->>'country', '')) = any(${[...REGISTER_COUNTRIES]}::text[])
                and btrim(coalesce(l.raw->>'email', '')) = '' then 0 else 1 end,
      l.id
    limit ${batch} offset ${offset}`.execute(db);
  return r.rows;
}

/**
 * One page, the house's identified bot UA (PORTAL_USER_AGENT — the same the portal reader sends). Booking answers every
 * first request with its AWS WAF check (HTTP 202), which a browser completes by itself and reloads the page; when the
 * read lands on that intermediate page, we wait ONCE (≤ 12 s) for the browser's own reload. Still a wall → the caller
 * stops the run: nothing is solved, retried or disguised.
 *
 * Airbnb's guest reviews are not in its HTML: the page asks for them (StaysPdpReviewsQuery) when its review section
 * comes into view. In the SAME visit we scroll that section into view, as a reader would, and keep the page's own
 * answer (owner 12-16). No other page is loaded; a 403/429 on that call is a wall like any other.
 */
async function readPage(
  browser: Browser,
  portal: PagePortal,
  url: string,
): Promise<{ page: PageReading; status: number; size: number; html: string; reviewsStatus: number | null } | null> {
  const ctx = await browser.newContext({ locale: "hu-HU", userAgent: PORTAL_USER_AGENT });
  // a hard ceiling per page: a page that never settles (a content() / navigation that hangs) closes its own context,
  // which fails the pending call → null (a load failure) and the run goes on (measured 12-17: one hung page held a
  // whole run until its timeout — the systemd TimeoutStartSec killed the hour's run with it)
  const guard = setTimeout(() => void ctx.close().catch(() => {}), PAGE_HARD_MS);
  try {
    const p = await ctx.newPage();
    let reviewsJson: unknown = null;
    let reviewsStatus: number | null = null;
    if (portal === "airbnb") {
      p.on("response", (r) => {
        if (!/\/api\/v3\/StaysPdpReviewsQuery\//.test(r.url()) || reviewsStatus !== null) return;
        reviewsStatus = r.status();
        r.json().then((j) => { reviewsJson = j; }, () => {});
      });
    }
    const res = await p.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
    await p.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
    let html = await p.content();
    let page = parseListingPage(portal, html, p.url());
    if (page.challenge) {
      await p.waitForNavigation({ timeout: 12_000 }).catch(() => {});
      await p.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
      html = await p.content();
      page = parseListingPage(portal, html, p.url());
    }
    if (portal === "airbnb" && !page.challenge && page.name) {
      // measured 12-16 on a loaded box: the section can attach late and the answer take > 10 s — wait for both
      const section = p.locator('[data-section-id="REVIEWS_DEFAULT"]');
      await section.waitFor({ state: "attached", timeout: 15_000 }).catch(() => {});
      await section.scrollIntoViewIfNeeded({ timeout: 8_000 }).catch(() => {});
      for (let t = 0; t < 100 && reviewsJson === null && (reviewsStatus === null || reviewsStatus === 200); t++) await p.waitForTimeout(250);
      if (reviewsJson !== null) page = { ...page, reviews: parseAirbnbReviews(reviewsJson) };
    }
    return { page, status: res?.status() ?? 0, size: html.length, html, reviewsStatus };
  } catch {
    return null;
  } finally {
    clearTimeout(guard);
    await ctx.close().catch(() => {});
  }
}

/** Another lead already holds this listing as its own proven profile → this lead's claim is doubtful. */
async function heldByOther(leadId: string, portal: PagePortal, url: string): Promise<boolean> {
  if (FROM_JSON) return false;
  const { db } = await import("../src/db/client.js");
  const r = await sql<{ n: number }>`select count(*)::int n from lead where id <> ${leadId}
    and raw->'portalProfiles' @> ${JSON.stringify([{ portal: PAGE_PORTAL_ID[portal], url }])}::jsonb`.execute(db);
  return (r.rows[0]?.n ?? 0) > 0;
}

async function write(
  leadId: string,
  portal: PagePortal,
  reading: unknown,
  profile: unknown | null,
  registerIds: readonly StoredRegisterId[],
  reviews: readonly unknown[],
): Promise<void> {
  const { db } = await import("../src/db/client.js");
  const field = RATING_FIELD[portal];
  const rfield = REVIEWS_FIELD[portal];
  const pid = PAGE_PORTAL_ID[portal];
  // One statement: the reading merged in, this portal's earlier page profile out, the new one (if any) in. Other fields untouched.
  await sql`update lead set raw = coalesce(raw, '{}'::jsonb) || jsonb_build_object(
      ${field}::text, ${JSON.stringify(reading)}::jsonb,
      ${rfield}::text, ${JSON.stringify(reviews)}::jsonb,
      'portalProfiles', coalesce((select jsonb_agg(e) from jsonb_array_elements(coalesce(raw->'portalProfiles', '[]'::jsonb)) e
                                  where coalesce(e->>'portal', '') <> ${pid}), '[]'::jsonb)
                        || ${JSON.stringify(profile ? [profile] : [])}::jsonb)
    || case when ${registerIds.length > 0} then jsonb_build_object('registerIds', ${JSON.stringify(registerIds)}::jsonb) else '{}'::jsonb end
    where id = ${leadId}`.execute(db);
}

const started = Date.now();
const leads = await loadLeads();
const work: { lead: LeadRow; portal: PagePortal; url: string }[] = [];
for (const lead of leads) {
  for (const portal of PORTALS) {
    const url = leadListingUrl(portal, lead.raw);
    if (!url) continue;
    if (!FROM_JSON && !IDS.length && !readingDue(portal, lead.raw)) continue;
    work.push({ lead, portal, url });
  }
}
const todo = work.slice(0, LIMIT);
log(`portál-oldal olvasó · ${GO ? "ÍR" : "száraz"} · ${todo.length} oldal (${leads.length} lead) · köz ${GAP_MS / 1000} s · fék: terhelés > ${LOADMAX} vagy < ${MEMMIN} MB → vár`);

const GONE_TITLE = /oldal nem tal[aá]lhat[oó]|page not found|stranica nije prona[dđ]ena|seite nicht gefunden/i;
const tally = { reviews: 0, registerIds: 0, waited: 0, score: 0, photos: 0, unit: 0, identity: 0, noScore: 0, notFound: 0, shared: 0, failed: 0 };
let stop: string | null = null;
let failStreak = 0;
let browser: Browser | null = null;
try {
  browser = await chromium.launch({ executablePath: config.chromiumPath });
  for (const [i, w] of todo.entries()) {
    stop = await waitIdle(started);
    if (stop) break;
    if (i > 0) await new Promise((r) => setTimeout(r, GAP_MS));
    const city = typeof w.lead.raw.city === "string" ? w.lead.raw.city : null;
    const country = typeof w.lead.raw.country === "string" ? w.lead.raw.country : null;
    const got = await readPage(browser, w.portal, w.url);
    if (!got) {
      tally.failed++;
      log(`  ✗ ${w.portal} ${w.lead.name} — nem töltött be`);
      if (++failStreak >= 3) { stop = "3 egymás utáni betöltési hiba"; break; }
      continue;
    }
    failStreak = 0;
    if (got.status === 403 || got.status === 429) { stop = `HTTP ${got.status} (${w.portal}) — leállunk, nem kerüljük meg`; break; }
    if (got.reviewsStatus === 403 || got.reviewsStatus === 429) { stop = `HTTP ${got.reviewsStatus} (${w.portal} vélemények) — leállunk, nem kerüljük meg`; break; }
    const page: PageReading = got.page;
    if (page.challenge) { stop = `bot-fal (${w.portal}, HTTP ${got.status}, ${got.size} bájt, ${w.lead.name}) — leállunk, nem kerüljük meg`; break; }
    const at = new Date();
    // a removed listing (HTTP 404/410, or the portal's own "page not found" title) is not-found, not an identity miss
    const gone = got.status === 404 || got.status === 410 || (!page.name && GONE_TITLE.test(page.placeText));
    const found = !gone && (!!page.key || !!page.name);
    const verdict = found ? judgePageIdentity({ name: w.lead.name, city, country }, page, w.url) : null;
    let ok = !!verdict?.ok;
    const canon = page.key ? canonicalListingUrl(w.portal, page.key) : null;
    let why = verdict && !verdict.ok ? verdict.why : found ? "" : "a hirdetés nem létezik (lista / kezdőlap)";
    if (ok && canon && (await heldByOther(w.lead.id, w.portal, canon))) { ok = false; why = "ugyanez a hirdetés másik lead saját profilja"; tally.shared++; }
    const unit = ok && unitPage(w.lead.name, city, page.name);
    if (unit) why = "egység-oldal: a képek a szállásé, a pontszám csak egy egységé — nem vesszük át";
    const reading = storedReading(w.portal, w.url, found ? page : null, found ? { ok, unit } : null, at);
    const profile = ok && verdict?.ok ? profileOfPage(w.portal, page, verdict.coverage, at) : null;
    const reviews = storedReviews(w.portal, found ? page : null, found ? { ok, unit } : null, at);
    if (reviews.length) tally.reviews++;
    if (!found) tally.notFound++;
    else if (!ok) tally.identity++;
    else if (unit) tally.unit++;
    else if (!page.rating) tally.noScore++;
    else tally.score++;
    if (profile) tally.photos++;
    // the lodging-register id the listing prints (Booking „License number: 12345/AL”) — only off a page that IS the
    // lead's (identity ok; a unit page is the same property's): the register source ties the lead by it (lodgingRegister.ts)
    const registerIds = ok ? listingRegisterIds(country, got.html, canon ?? w.url, at) : [];
    if (registerIds.length) tally.registerIds++;
    log(`  ${ok ? "✓" : "–"} ${w.portal} ${w.lead.name} (${city ?? "—"}) · ${page.rating ? `${page.rating.value}/${w.portal === "booking" ? 10 : 5} · ${page.rating.count}` : "pont nincs"} · ${profile ? `${page.photos.length} kép` : "kép nem"} · ${reviews.length} vélemény${why ? ` · ${why}` : ""}`);
    if (OUT) {
      appendFileSync(OUT, JSON.stringify({ id: w.lead.id, name: w.lead.name, city, country, portal: w.portal, url: w.url, ok, why, pageName: page.name, pagePlace: page.placeText.slice(0, 200), key: page.key, rating: page.rating, photos: profile ? page.photos.map((p) => p.url) : [], registerIds: registerIds.map((r) => r.id), reviews, unit, miss: (reading as { miss?: string }).miss ?? null }) + "\n");
    }
    if (GO && !FROM_JSON) await write(w.lead.id, w.portal, reading, profile, registerIds, reviews);
  }
} finally {
  await browser?.close().catch(() => {});
}
log(
  `kész: pontszám ${tally.score} · kép ${tally.photos} · vélemény ${tally.reviews} · azonosság-bukás ${tally.identity} (ebből másik leadé ${tally.shared}) · ` +
    `regiszter-azonosító ${tally.registerIds} · egység-oldal (kép igen, pont nem) ${tally.unit} · terhelés-várakozás ${tally.waited} perc · pont nélkül ${tally.noScore} · nincs hirdetés ${tally.notFound} · betöltési hiba ${tally.failed}${stop ? ` · LEÁLLT: ${stop}` : ""}`,
);
if (!FROM_JSON) {
  const { db } = await import("../src/db/client.js");
  await db.destroy();
}
