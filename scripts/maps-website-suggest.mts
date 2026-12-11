/**
 * MAPS WEBHELY-JAVASLAT (tulaj 2026-12-11, ADR-0602) — a fizető ügyfelek Google Maps-adatlapjának „Webhely” mezőjébe
 * a saját oldalukat javasolja („Suggest an edit” → Website → Submit), ha a mező üres vagy portálra / foglalási
 * gyűjtőre mutat. A tulaj MÁSIK saját oldalát soha nem írja felül. A dev gépen fut (citoviso-maps-website.timer),
 * a belépett citoviso.sc1@gmail.com profillal (a Maps-galéria sc1-profilja, ~/.cache/maps-galeria-profile-sc1),
 * a galéria zárja alatt — egy böngésző egyszerre.
 *
 *   (alap, READ-ONLY)  kiírja az ügyfeleket, az állapotukat és hogy esedékesek-e; böngészőt nem nyit.
 *   --look             megnyitja az esedékesek adatlapját és kiírja, mit tenne — NEM küld javaslatot, állapotot nem ír.
 *   --go               olvas, javasol, és írja a saját állapotfájlját (~/.cache/maps-website-state/ledger.json).
 *   --site <uuid>      csak ez az ügyfél (esedékességtől függetlenül).
 *   --probe "<név>|<település>|<cím>|<javasolt url>"   egy NEM ügyfél adatlapján végigmegy a javaslat-ablakon és
 *                      kitölti a mezőt, de a Submit gombot NEM nyomja meg (a folyamat próbája; képernyőkép a state/shots alá).
 *   --self-test        a tiszta szabályok öntesztje (src/visibility/mapsWebsite.ts), hálózat és DB nélkül.
 *
 * Az ügyfél-listát az éles DB-ből OLVASSA (ssh citoprod, csak-olvasó tranzakció); élesen semmit nem ír.
 * Fék: a sc1-fiók galéria-STOP-ja (kihívás / captcha) itt is megállít, és ha itt jön kihívás, ugyanazt a STOP-ot
 * írja (a fiók gyanús → a galéria is pihen vele); napi legfeljebb MAX_SUGGESTIONS_PER_DAY javaslat; minden
 * megnyitott adatlap a sc1 galéria-naplójába is beíródik (a közös órás plafon miatt).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

import {
  MAX_SUGGESTIONS_PER_DAY,
  MAX_TRIES,
  classifyListing,
  hostOf,
  isCloneHost,
  isDue,
  isSameLodging,
  nameSim,
  nextStep,
  ourUrl,
  type EntryStatus,
  type LedgerEntry,
} from "../src/visibility/mapsWebsite.js";

const argv = process.argv.slice(2);
const argOf = (k: string): string | null => {
  const i = argv.indexOf(k);
  return i >= 0 ? (argv[i + 1] ?? null) : null;
};
const GO = argv.includes("--go");
const LOOK = GO || argv.includes("--look");
const ONLY = argOf("--site");
const PROBE = argOf("--probe");
const stamp = (): string => new Date().toISOString();

const HOME = os.homedir();
const PROFILE = process.env.MAPS_WEBSITE_PROFILE || path.join(HOME, ".cache", "maps-galeria-profile-sc1");
const GALERIA_STATE = process.env.MAPS_WEBSITE_GALERIA_STATE || path.join(HOME, ".cache", "maps-galeria-state-sc1");
const STATE = process.env.MAPS_WEBSITE_STATE || path.join(HOME, ".cache", "maps-website-state");
const LEDGER = path.join(STATE, "ledger.json");
const SENT_LOG = path.join(STATE, "sent.txt"); // one epoch-ms per sent suggestion (daily cap)
const CHROME = process.env.MAPS_WEBSITE_CHROME || path.join(HOME, "chrome", "linux-153.0.8010.36", "chrome-linux64", "chrome");
const PLATFORM = "citoviso.com";

// ── self-test ──────────────────────────────────────────────────────────────────────────────────────────────
function selfTest(): number {
  let bad = 0;
  const ok = (c: boolean, what: string): void => {
    console.log(`  ${c ? "ok " : "HIBA"}  ${what}`);
    if (!c) bad++;
  };
  const portal = (u: string): boolean => /(^|\.)(booking\.com|szallas\.hu|vio\.com|airbnb\.[a-z.]+)$/.test(hostOf(u) ?? "");
  ok(hostOf("dunavibehouse.hu") === "dunavibehouse.hu", "csupasz host");
  ok(hostOf("http://www.dunavibehouse.hu/") === "dunavibehouse.hu", "www. le, séma le");
  ok(hostOf("") === null && hostOf("nincs") === null, "üres / pont nélküli = null");
  ok(ourUrl("duna", "dunavibehouse.hu", true, PLATFORM) === "https://dunavibehouse.hu/", "élő saját domain nyer");
  ok(ourUrl("duna", "dunavibehouse.hu", false, PLATFORM) === "https://duna.citoviso.com/", "nem élő domain → aldomain");
  ok(classifyListing("dunavibehouse.hu", ["https://dunavibehouse.hu/", "duna.citoviso.com"], portal) === "ok", "már a miénk → ok");
  ok(classifyListing("duna.citoviso.com", ["https://dunavibehouse.hu/", "duna.citoviso.com"], portal) === "ok", "az aldomainünk is ok");
  ok(classifyListing(null, ["x.citoviso.com"], portal) === "suggest", "üres mező → javasol");
  ok(classifyListing("deals.vio.com", ["x.citoviso.com"], portal) === "suggest", "foglalási gyűjtő → javasol");
  ok(classifyListing("booking.com", ["x.citoviso.com"], portal) === "suggest", "portál → javasol");
  ok(classifyListing("leandervendeghaz.hu", ["x.citoviso.com"], portal) === "own-site", "a tulaj másik saját oldala → NEM írjuk felül");
  const clone = (h: string): boolean => isCloneHost(h, "Fehér Rózsa Apartman", "HU");
  ok(classifyListing("feher-rozsa-apartman.com.es", ["x.citoviso.com"], portal, clone) === "suggest", "névből gyártott klón idegen végződésen → javasol (tulaj 12-11)");
  ok(isCloneHost("feher-rozsa-apartman.com.es", "Fehér Rózsa Apartman", "HU"), "klón: .com.es");
  ok(isCloneHost("feherrozsaapartman.pt", "Fehér Rózsa Apartman", "HU"), "klón: idegen ccTLD, egybeírva");
  ok(!isCloneHost("feherrozsaapartman.hu", "Fehér Rózsa Apartman", "HU"), "a saját ország végződése → nem klón");
  ok(!isCloneHost("feher-rozsa-apartman.com", "Fehér Rózsa Apartman", "HU"), "általános végződés (.com) → nem klón");
  ok(!isCloneHost("feher-rozsa-apartman.com.hr", "Fehér Rózsa Apartman", "HR"), "HR szállás .com.hr-en → nem klón");
  ok(!isCloneHost("valami-mas.com.es", "Fehér Rózsa Apartman", "HU"), "más nevű idegen oldal → nem klón (nem bizonyítja)");
  ok(!isCloneHost("vila.es", "Vila", "HU"), "túl rövid név → nem dönt");
  const now = new Date("2026-12-20T10:00:00Z");
  const e = (status: EntryStatus, daysAgo: number, tries = 0): LedgerEntry => ({ status, at: new Date(now.getTime() - daysAgo * 86_400_000).toISOString(), tries, seen: null });
  ok(isDue(undefined, now), "új ügyfél esedékes");
  ok(!isDue(e("suggested", 3, 1), now) && isDue(e("suggested", 7, 1), now), "javaslat után 7 nap múlva újranéz");
  ok(!isDue(e("ok", 29), now) && isDue(e("ok", 30), now), "rendben → 30 naponta");
  ok(!isDue(e("rejected", 400, 2), now), "feladott → soha");
  ok(isDue(e("error", 1), now) && isDue(e("no-card", 1), now), "hiba / nincs adatlap → másnap újra");
  ok(nextStep("suggest", undefined) === "send", "első javaslat megy");
  ok(nextStep("suggest", e("suggested", 7, 1)) === "send", "1 elutasítás után még egyszer");
  ok(nextStep("suggest", e("suggested", 7, MAX_TRIES)) === "give-up", `${MAX_TRIES} próba után feladja`);
  ok(nextStep("ok", e("suggested", 7, 1)) === "none" && nextStep("own-site", undefined) === "none", "ok / saját oldal → nincs teendő");
  ok(nameSim("Duna Vibe House", "Duna Vibe House") === 1 && nameSim("Fehér Rózsa Apartman", "Feher Rozsa Apartman") === 1, "név-egyezés ékezet nélkül");
  ok(isSameLodging({ name: "Duna Vibe House", address: "Dömsöd, Napos part 108, 2344" }, { name: "Duna Vibe House", town: "Dömsöd" }), "ugyanaz a szállás");
  ok(!isSameLodging({ name: "Duna Vibe House", address: "Ráckeve, Fő u. 1" }, { name: "Duna Vibe House", town: "Dömsöd" }), "más település → nem az");
  ok(!isSameLodging({ name: "Viktória Apartmanház", address: "Dömsöd" }, { name: "Duna Vibe House", town: "Dömsöd" }), "más név → nem az");
  ok(isSameLodging({ name: "White Rose Apartment", address: "Cserszegtomaj, Pajtika u. 21, 8372" }, { name: "Fehér Rózsa Apartman", town: "Cserszegtomaj", address: "Pajtika u. 21" }), "lefordított név, de azonos utcacím → az");
  ok(!isSameLodging({ name: "White Rose Apartment", address: "Cserszegtomaj, Pajtika u. 23, 8372" }, { name: "Fehér Rózsa Apartman", town: "Cserszegtomaj", address: "Pajtika u. 21" }), "más házszám → nem az");
  ok(isSameLodging({ name: "White Rose Apartment", address: "Cserszegtomaj, Pajtika u. 21, 8372" }, { name: "Fehér Rózsa Apartman", town: "Cserszegtomaj", address: "Pajtika utca 21" }), "„utca” = „u.”");
  ok(!isSameLodging({ name: "White Rose Apartment", address: "Cserszegtomaj, Pajtika u., 8372" }, { name: "Fehér Rózsa Apartman", town: "Cserszegtomaj", address: "Pajtika utca" }), "házszám nélkül a cím nem bizonyít");
  console.log(bad ? `❌ maps-website: ${bad} hibás állítás` : "✅ maps-website: minden állítás rendben (önteszt)");
  return bad ? 1 : 0;
}

// ── clients (prod, read-only) ──────────────────────────────────────────────────────────────────────────────
interface Client {
  siteId: string;
  name: string;
  town: string | null;
  address: string | null;
  country: string | null;
  slug: string | null;
  customDomain: string | null;
  customLive: boolean;
}

const CLIENT_SQL = `set default_transaction_read_only = on;
select coalesce(json_agg(x), '[]'::json) from (
  select s.id as "siteId", coalesce(l.name, t.display_name) as name, l.raw->>'city' as town, l.address, upper(coalesce(l.raw->>'country', 'HU')) as country,
         s.slug, s.custom_domain as "customDomain", s.custom_domain_status = 'live' as "customLive"
    from site s
    join tenant t on t.id = s.tenant_id
    left join lead l on l.id = t.lead_id
   where s.status = 'live'
     and exists(select 1 from subscription x where x.tenant_id = t.id and x.status in ('active', 'past_due'))
   order by s.live_at nulls last) x;`;

function readClients(): Client[] {
  const r = spawnSync(
    "ssh",
    ["-o", "BatchMode=yes", "-o", "ConnectTimeout=20", "citoprod", "sudo -u citoviso psql -d citoviso -h /var/run/postgresql -X -q -At -v ON_ERROR_STOP=1"],
    { input: CLIENT_SQL, encoding: "utf8", timeout: 60_000 },
  );
  if (r.status !== 0) throw new Error(`az éles ügyfél-lista nem olvasható: ${(r.stderr || r.error?.message || "").slice(0, 300)}`);
  const line = r.stdout.split("\n").find((l) => l.trim().startsWith("["));
  if (!line) throw new Error("az éles ügyfél-lista üres választ adott");
  const all = JSON.parse(line) as Client[];
  // test clients never: „[TESZT] …” and the Elek park's fixture (rankCheck.ts isRankTestClient rule)
  return all.filter((c) => !/^\s*\[TESZT\]/.test(c.name ?? "") && !/^\s*ELEK-TESZT\b/.test(c.name ?? ""));
}

// ── state ──────────────────────────────────────────────────────────────────────────────────────────────────
function readLedger(): Record<string, LedgerEntry> {
  try {
    return JSON.parse(fs.readFileSync(LEDGER, "utf8")) as Record<string, LedgerEntry>;
  } catch {
    return {};
  }
}
function writeLedger(l: Record<string, LedgerEntry>): void {
  fs.mkdirSync(STATE, { recursive: true });
  const tmp = `${LEDGER}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(l, null, 1));
  fs.renameSync(tmp, LEDGER);
}
function sentToday(): number {
  const cut = Date.now() - 86_400_000;
  try {
    return fs.readFileSync(SENT_LOG, "utf8").split("\n").map(Number).filter((t) => t > cut).length;
  } catch {
    return 0;
  }
}
function accountStopped(): string | null {
  for (const f of [path.join(GALERIA_STATE, "STOP.json")]) {
    try {
      const rec = JSON.parse(fs.readFileSync(f, "utf8")) as { until?: string; what?: string };
      if (!rec.until || new Date(rec.until).getTime() > Date.now()) return rec.what ?? "STOP";
    } catch {
      // no stop file → fine
    }
  }
  if (fs.existsSync(path.join(GALERIA_STATE, "galeria-STOP")) || fs.existsSync(path.join(STATE, "STOP"))) return "kézi STOP";
  return null;
}
function stopAccount(what: string): void {
  const f = path.join(GALERIA_STATE, "STOP.json");
  let strikes = 0;
  try {
    strikes = (JSON.parse(fs.readFileSync(f, "utf8")) as { strikes?: number }).strikes ?? 0;
  } catch {
    strikes = 0;
  }
  strikes++;
  const hours = Math.min(12 * 2 ** (strikes - 1), 168);
  fs.writeFileSync(f, JSON.stringify({ at: stamp(), what: `maps-website: ${what}`.slice(0, 300), until: new Date(Date.now() + hours * 3_600_000).toISOString(), strikes }, null, 1));
}

// ── browser ────────────────────────────────────────────────────────────────────────────────────────────────
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const human = (a: number, b: number): Promise<void> => sleep(a + Math.random() * (b - a));
class Doubt extends Error {}
const BLOCK_URL = /\/sorry\/|recaptcha|accounts\.google\.com\/.*(?:challenge|rejected|speedbump|disabled)/i;
const BLOCK_TEXT = /unusual traffic|not a robot|our systems have detected|verify it'?s you|confirm it'?s you|account (?:has been )?disabled|suspicious activity|couldn'?t sign you in/i;
const LIMITED = /limited view of Google Maps/i;

type Page = import("playwright-core").Page;
type Ctx = import("playwright-core").BrowserContext;

async function launch(): Promise<{ ctx: Ctx; page: Page }> {
  const { chromium } = await import("playwright-core");
  const ctx = await chromium.launchPersistentContext(PROFILE, {
    headless: false, // under xvfb-run — a headless Chrome is the first thing a bot check looks at
    executablePath: fs.existsSync(CHROME) ? CHROME : undefined,
    args: ["--disable-blink-features=AutomationControlled", "--no-first-run", "--no-default-browser-check", "--password-store=basic"],
    ignoreDefaultArgs: ["--enable-automation"],
    locale: "en-GB",
    timezoneId: "Europe/Budapest",
    viewport: { width: 1366, height: 900 },
  });
  const pages = ctx.pages();
  const page = pages[0] ?? (await ctx.newPage());
  for (const p of pages.slice(1)) await p.close().catch(() => {});
  return { ctx, page };
}

async function check(page: Page): Promise<void> {
  if (BLOCK_URL.test(page.url())) throw new Doubt(`kihívás/captcha: ${page.url().slice(0, 120)}`);
  const txt = await page.evaluate(() => document.body?.innerText?.slice(0, 5000) ?? "").catch(() => "");
  if (BLOCK_TEXT.test(txt)) throw new Doubt(`gyanú-szöveg: ${(BLOCK_TEXT.exec(txt) ?? [""])[0]}`);
  if (LIMITED.test(txt)) throw new Doubt("korlátozott nézet (a profil kijelentkezett)");
}

interface CardFacts {
  name: string;
  address: string;
  website: string | null;
}

async function cardFacts(page: Page): Promise<CardFacts | null> {
  // A string, not a function: tsx/esbuild wraps named inner functions in a __name() helper that does not exist in
  // the page, and the evaluate would fail silently.
  const raw = await page
    .evaluate(
      `(() => {
        const h1 = (document.querySelector("h1")?.textContent ?? "").trim();
        if (!h1) return null;
        const labels = [...document.querySelectorAll("button,a")].map((b) => b.getAttribute("aria-label") ?? "");
        const pick = (re) => { const l = labels.find((x) => re.test(x)); return l ? l.replace(re, "").trim() : null; };
        return { name: h1, address: pick(/^Address:\\s*/i) ?? "", website: pick(/^Website:\\s*/i) };
      })()`,
    )
    .catch(() => null);
  return (raw as CardFacts | null) ?? null;
}

/** What the last openCard saw when it gave up (for the ledger note). */
let lastSeen = "";

/** Opens the client's Maps card; null when no card of the same lodging could be found (never guesses). */
async function openCard(page: Page, c: Client): Promise<CardFacts | null> {
  // name + street address + town (lead.address often has no town: „Napos part 108”)
  const addr = c.address ?? "";
  const town = c.town && !addr.toLowerCase().includes(c.town.toLowerCase()) ? c.town : "";
  const q = [c.name, addr, town].filter(Boolean).join(" ");
  lastSeen = "";
  await page.goto(`https://www.google.com/maps/search/${encodeURIComponent(q)}?hl=en`, { waitUntil: "domcontentloaded", timeout: 45_000 });
  if (/consent\.google/.test(page.url())) {
    const b = page.getByRole("button", { name: /reject all/i });
    if (await b.count()) await b.first().click();
  }
  await human(5000, 8000);
  await check(page);
  fs.mkdirSync(GALERIA_STATE, { recursive: true });
  fs.appendFileSync(path.join(GALERIA_STATE, "ledger.txt"), `${Date.now()}\n`); // the shared hourly ceiling
  if (!/\/maps\/place\//.test(page.url())) {
    // a result list: open the one whose name matches best (≥ 0.6), else give up
    const links = await page.$$eval('a[href*="/maps/place/"]', (as) => as.map((a) => ({ href: (a as HTMLAnchorElement).href, label: a.getAttribute("aria-label") ?? "" })));
    const best = links.map((l) => ({ ...l, s: nameSim(l.label, c.name) })).sort((a, b) => b.s - a.s)[0];
    if (!best || best.s < 0.6) {
      lastSeen = `találati lista, legjobb: „${best?.label ?? "—"}”`;
      return null;
    }
    await page.goto(best.href, { waitUntil: "domcontentloaded", timeout: 45_000 });
    await human(4000, 7000);
    await check(page);
  }
  const f = await cardFacts(page);
  if (!f || !isSameLodging(f, { name: c.name, town: c.town ?? "", address: c.address })) {
    lastSeen = f ? `adatlap: „${f.name}” · ${f.address || "cím nélkül"}` : `nem adatlap (${page.url().slice(0, 80)})`;
    return null;
  }
  return f;
}

/** Suggest an edit → website row → fill → Submit. Returns the confirmation text Google showed. */
async function suggestWebsite(page: Page, facts: CardFacts, url: string, shotDir: string, submitIt = true): Promise<string> {
  const shot = (n: string): Promise<unknown> => page.screenshot({ path: path.join(shotDir, `${n}.png`) }).catch(() => null);
  await page.getByRole("button", { name: /^Suggest an edit$/ }).first().click();
  await human(3000, 5000);
  await check(page);
  await shot("1-javaslat");
  // the website row shows the current URL, or an "Add website"-like line when the field is empty
  // the website row: a button whose aria-label is the full current URL (the visible text is cut: „…apartman.c…”),
  // or an „Add website”-like label when the field is empty
  const curHost = hostOf(facts.website);
  const buttons = page.locator("button[aria-label]");
  let row = -1;
  const n = await buttons.count();
  for (let i = 0; i < n && row < 0; i++) {
    const label = ((await buttons.nth(i).getAttribute("aria-label").catch(() => null)) ?? "").trim();
    if (curHost ? hostOf(label) === curHost && /^https?:\/\//i.test(label) : /^add (a )?website$/i.test(label)) row = i;
  }
  if (row < 0) throw new Error(`a javaslat-ablakban nincs webhely-sor (${curHost ?? "üres mező"})`);
  await buttons.nth(row).click();
  await human(3000, 5000);
  // The website field: labelled „Website” / „Add website” (aria-label on one listing, a <label> on another — measured
  // 2026-12-11), else the text field holding the current URL. Several edit frames may exist (a hidden „closed” one too).
  type Loc = import("playwright-core").Locator;
  let input: Loc | null = null;
  let editFrame: import("playwright-core").Frame | null = null;
  for (let t = 0; t < 8 && !input; t++) {
    for (const f of page.frames().filter((x) => /\/local\/place\/rap\/editv2/.test(x.url()))) {
      const byLabel = f.getByLabel(/^(add )?website$/i).first();
      if (await byLabel.isVisible().catch(() => false)) {
        input = byLabel;
        editFrame = f;
        break;
      }
      if (curHost) {
        const texts = f.locator('input[type="text"]');
        const k = await texts.count().catch(() => 0);
        for (let i = 0; i < k && !input; i++) {
          const el = texts.nth(i);
          if (hostOf(await el.inputValue().catch(() => "")) === curHost && (await el.isVisible().catch(() => false))) input = el;
        }
        if (input) {
          editFrame = f;
          break;
        }
      }
    }
    if (!input) await sleep(2000);
  }
  if (!input || !editFrame) {
    await shot("hiba-mezo");
    throw new Error("a webhely-mező nem látszik a szerkesztő-ablakban");
  }
  await input.click();
  await input.fill("");
  await human(400, 900);
  await input.pressSequentially(url, { delay: 60 + Math.random() * 80 });
  await human(1000, 2000);
  await shot("2-kitoltve");
  const submit = editFrame.getByRole("button", { name: /^Submit$/ }); // the same edit frame as the field
  await submit.waitFor({ timeout: 10_000 });
  if (await submit.isDisabled()) throw new Error("a Submit gomb nem aktív (a mező nem változott?)");
  if (!submitIt) return "PRÓBA: kitöltve, a Submit aktív — nem nyomtam meg";
  await submit.click();
  await human(4000, 7000);
  await check(page);
  await shot("3-bekuldve");
  const texts: string[] = [];
  for (const f of page.frames()) texts.push(await f.evaluate(() => document.body?.innerText ?? "").catch(() => ""));
  const conf = texts.join(" | ").match(/thank[^|]{0,160}|edit (?:is )?(?:pending|submitted)[^|]{0,120}|under review[^|]{0,120}/i);
  if (!conf) throw new Error("beküldés után nem jött visszaigazolás (képernyőkép: 3-bekuldve.png)");
  return conf[0].replace(/\s+/g, " ").trim();
}

// ── main ───────────────────────────────────────────────────────────────────────────────────────────────────
async function main(): Promise<number> {
  if (argv.includes("--self-test")) return selfTest();
  if (PROBE) {
    const [name, town, address, url] = PROBE.split("|").map((x) => x.trim());
    if (!name || !town || !url) throw new Error('--probe "<név>|<település>|<cím>|<javasolt url>"');
    if (accountStopped()) throw new Error("az sc1-fiók pihen");
    const { ctx, page } = await launch();
    try {
      const facts = await openCard(page, { siteId: "probe", name, town, address: address || null, country: "HU", slug: null, customDomain: null, customLive: false });
      console.log(`  adatlap: ${facts ? `„${facts.name}” · ${facts.address} · webhely: ${facts.website ?? "üres"}` : `nincs (${lastSeen})`}`);
      if (!facts) return 1;
      const shotDir = path.join(STATE, "shots", `probe-${Date.now()}`);
      fs.mkdirSync(shotDir, { recursive: true });
      console.log(`  ${await suggestWebsite(page, facts, url, shotDir, false)} · képek: ${shotDir}`);
    } finally {
      await ctx.close().catch(() => {});
    }
    return 0;
  }
  const clients = readClients();
  const ledger = readLedger();
  const now = new Date();
  const todo = clients.filter((c) => (ONLY ? c.siteId === ONLY : isDue(ledger[c.siteId], now)));
  console.log(`[${stamp()}] maps-website: ${clients.length} élő fizető ügyfél · esedékes ${todo.length}${GO ? "" : LOOK ? " (PRÓBA: olvas, nem javasol, nem ír)" : " (READ-ONLY: böngészőt nem nyit; --look / --go)"}`);
  for (const c of clients) {
    const e = ledger[c.siteId];
    console.log(`  ${c.siteId} · „${c.name}” · ${ourUrl(c.slug, c.customDomain, c.customLive, PLATFORM) ?? "nincs cím"} · ${e ? `${e.status} (${e.at.slice(0, 10)}, ${e.tries} javaslat)` : "még nem nézte"}`);
  }
  if (!LOOK || !todo.length) return 0;
  if (GO && process.env.GALERIA_LOCK_HELD !== "1") {
    console.error("  ⛔ --go csak a galéria zárja alatt (systemd: flock …/.galeria.lock, GALERIA_LOCK_HELD=1)");
    return 1;
  }
  const stopped = accountStopped();
  if (stopped) {
    console.log(`  ⏸ az sc1-fiók pihen (${stopped}) — a következő futás újrapróbálja`);
    return 0;
  }

  const { ctx, page } = await launch();
  try {
    const cookies = await ctx.cookies("https://www.google.com");
    if (!cookies.some((x) => x.name === "SID" || x.name === "__Secure-1PSID")) {
      console.log("  ⛔ a profil nincs belépve (a galéria belépője: galeria.mjs login, sc1) — kihagyva");
      return 0;
    }
    for (const c of todo) {
      const prev = ledger[c.siteId];
      const url = ourUrl(c.slug, c.customDomain, c.customLive, PLATFORM);
      const set = (status: EntryStatus, seen: string | null, tries: number, note?: string): void => {
        ledger[c.siteId] = { status, at: stamp(), tries, seen, ...(note ? { note } : {}) };
        if (GO) writeLedger(ledger);
        console.log(`  → „${c.name}”: ${status}${note ? ` — ${note}` : ""}`);
      };
      if (!url || !c.town) {
        set("no-card", null, prev?.tries ?? 0, "nincs saját cím vagy település");
        continue;
      }
      try {
        const facts = await openCard(page, c);
        if (!facts) {
          set("no-card", null, prev?.tries ?? 0, `a Mapsen nem található biztosan ez a szállás (${lastSeen})`);
          continue;
        }
        const ours = [url, c.slug ? `${c.slug}.${PLATFORM}` : ""].filter(Boolean);
        const { isPortalHost } = await import("../src/scraper/qualify.js");
        // a name-built clone on a foreign suffix is replaced too (owner 2026-12-11; paying clients only — this list is)
        const verdict = classifyListing(facts.website, ours, isPortalHost, (h) => isCloneHost(h, c.name, c.country));
        const seen = hostOf(facts.website);
        const step = nextStep(verdict, prev);
        if (verdict === "ok") set("ok", seen, prev?.tries ?? 0, "az adatlap már a mi oldalunkra mutat");
        else if (verdict === "own-site") set("own-site", seen, prev?.tries ?? 0, `a tulaj másik saját oldala áll rajta (${seen}) — nem írjuk felül`);
        else if (step === "give-up") set("rejected", seen, prev?.tries ?? MAX_TRIES, `${MAX_TRIES} javaslatot a Google nem fogadott el`);
        else if (!GO) console.log(`  → „${c.name}”: JAVASOLNÁ ${url} (most: ${seen ?? "üres"})`);
        else if (sentToday() >= MAX_SUGGESTIONS_PER_DAY) {
          console.log(`  ⏸ napi plafon (${MAX_SUGGESTIONS_PER_DAY} javaslat) — a többi holnap`);
          break;
        } else {
          const shotDir = path.join(STATE, "shots", `${c.siteId}-${Date.now()}`);
          fs.mkdirSync(shotDir, { recursive: true });
          const conf = await suggestWebsite(page, facts, url, shotDir);
          fs.appendFileSync(SENT_LOG, `${Date.now()}\n`);
          set("suggested", seen, (prev?.tries ?? 0) + 1, `javasolva: ${url} (most: ${seen ?? "üres"}) · Google: „${conf.slice(0, 120)}”`);
        }
      } catch (e) {
        if (e instanceof Doubt) {
          if (GO) stopAccount(e.message);
          console.log(`  ⛔ ${e.message} — az sc1-fiók pihen, a futás itt megáll`);
          break;
        }
        set("error", prev?.seen ?? null, prev?.tries ?? 0, (e as Error).message.slice(0, 200));
      }
      await human(20_000, 45_000);
    }
  } finally {
    await ctx.close().catch(() => {});
  }
  return 0;
}

let code = 0;
try {
  if (!argv.includes("--self-test")) {
    const { refreshCountries } = await import("../src/country.js");
    await refreshCountries().catch(() => {}); // isPortalHost reads the country portal lists
  }
  code = await main();
} catch (e) {
  console.error(`[${stamp()}] maps-website HIBA: ${(e as Error).stack ?? e}`);
  code = 1;
}
if (!argv.includes("--self-test")) {
  const { db } = await import("../src/db/client.js");
  await db.destroy().catch(() => {});
}
process.exit(code);
