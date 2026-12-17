// REG-PLACES — the register's lodgings the Maps walk did not list, looked up on Maps one by one (coordinator 2026-12-17,
// the CSV start (3); rule: src/scraper/registerPlaces.ts). Per area of a register country:
//   rows: the register's small lodgings (smallLodging) of the area (the register's region = the lexicon subdivision by
//         name), with a coordinate, NOT already a lead (the lead → register name tie, matchRegisterRows, ≤ 1.5 km), not
//         tried in 30 days (<out>/tried.json);
//   each: the record page (RegisterFetcher, ≤ 1/s, cached 30 days) → a PERSON holder with an e-mail, else skipped →
//         a Maps search of its name + locality opened at its coordinate → the place standing there (coordinate + name)
//         → <out>/cards.jsonl {key: ftid, href, reg} — the walk's own card path takes it from there:
//         maps_crawl.mjs --cards → maps_felderito (lodging / category / duplicate filters) → elesit.py (osszes.sh).
// One browser, serial, 3–6 s between searches; a captcha / "unusual traffic" page stops the run at once (exit 3, never
// worked around); the register's 403 / 429 brakes it (RegisterBlocked, exit 4).
//   CIT_DB=dev → the dev DB's leads; unset → the live DB's (read through ssh, as reg-match).
//
//   npx tsx ops/lanc/kontakt-reg/reg-places.mts --cc PT --area 02 --out <dir> [--limit 40]
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright-core";
import { config } from "../../../src/config.ts";
import { countryLexicon } from "../../../src/countryLexicon.ts";
import { indexRows, lodgingRegister, matchRegisterRows, RegisterBlocked, RegisterFetcher } from "../../../src/scraper/lodgingRegister.ts";
import { personWithMail, placeOfRow, rowDue, smallLodging, type MapsOffer } from "../../../src/scraper/registerPlaces.ts";

const opt = (k: string, d = ""): string => {
  const i = process.argv.indexOf(k);
  return i >= 0 ? (process.argv[i + 1] ?? d) : d;
};
const CC = opt("--cc", "PT").toUpperCase();
const AREA = opt("--area").toUpperCase();
const OUT = opt("--out");
const LIMIT = Number(opt("--limit", "40"));
const DB = process.env.CIT_DB ?? "prod";
if (!AREA || !OUT) {
  console.error("--area <kód> és --out <könyvtár> kell"); // i18n-exempt: operátori CLI
  process.exit(2);
}
const reg = lodgingRegister(CC);
const lex = countryLexicon(CC) as unknown as Record<string, unknown> & { subdivisions?: { code: string; name: string }[] };
if (!reg || !lex) {
  console.log(`${CC}: nincs regiszter — semmi dolgom`); // i18n-exempt: operátori CLI
  process.exit(0);
}
mkdirSync(OUT, { recursive: true });
const CARDS = path.join(OUT, "cards.jsonl");
const TRIED = path.join(OUT, "tried.json");
const LOG = path.join(OUT, "reg-places.jsonl");
const tried: Record<string, string> = existsSync(TRIED) ? JSON.parse(readFileSync(TRIED, "utf8")) : {};

function sql(q: string): string[] {
  const out = DB === "dev"
    ? execFileSync("psql", ["-X", "-A", "-t", "-q", "-f", "-"], { input: q, encoding: "utf8", maxBuffer: 1 << 30, env: { ...process.env, PGHOST: process.env.PGHOST ?? "/tmp", PGPORT: process.env.PGPORT ?? "5433", PGUSER: process.env.PGUSER ?? "postgres", PGDATABASE: "citoviso_dev" } })
    : execFileSync("ssh", ["citoprod", "cd /tmp && sudo -u citoviso psql -d citoviso -X -A -t -q -f -"], { input: q, encoding: "utf8", maxBuffer: 1 << 30 });
  return out.split("\n").filter((l) => l.length);
}

// ---- the rows -----------------------------------------------------------------------------------------------------
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const areaName = (lex.subdivisions ?? []).find((s) => s.code.toUpperCase() === AREA)?.name;
if (!areaName) {
  console.error(`${CC}-${AREA}: nincs ilyen terület a szótárban`); // i18n-exempt: operátori CLI
  process.exit(2);
}
const all = reg.rows();
const inArea = all.filter((r) => fold(r.region) === fold(areaName) && r.lat != null && r.lon != null && smallLodging(r));
const leads = sql(`select json_build_object('name',name,'lat',lat,'lng',lng,'city',raw->>'city') from lead
  where upper(coalesce(raw->>'country',''))='${CC}' and lat is not null;`).map((l) => JSON.parse(l) as { name: string; lat: number; lng: number; city: string | null });
const byId = new Map(all.map((r) => [r.id, r]));
const byName = indexRows(all);
const isLead = new Set<string>();
for (const l of leads) for (const c of matchRegisterRows({ name: l.name, city: l.city ?? "", lat: l.lat, lon: l.lng }, reg, byId, byName)) if (c.tie === "name") isLead.add(c.row.id);
// the browser's locale / time zone / Maps hl: the country row, as the walk (maps_crawl.mjs) opens Maps
const crow = JSON.parse(sql(`select json_build_object('locale',browser_locale,'tz',time_zone,'hl',search_lang) from country where iso2='${CC}';`)[0] ?? "{}") as { locale?: string; tz?: string; hl?: string };
const now = new Date();
const sha = (s: string) => createHash("sha1").update(s).digest("hex");
const todo = inArea.filter((r) => !isLead.has(r.id) && rowDue(tried, r.id, now)).sort((a, b) => sha(a.id).localeCompare(sha(b.id)));
console.log(`${CC}-${AREA} (${areaName}): ${inArea.length} kis szállás · már lead ${inArea.filter((r) => isLead.has(r.id)).length} · esedékes ${todo.length} · ebben a futásban ≤ ${LIMIT} keresés`); // i18n-exempt: operátori CLI

// ---- the lookups --------------------------------------------------------------------------------------------------
const captchaRx = new RegExp(String(lex.chainCaptchaTextRegex ?? "unusual traffic|not a robot"), "i");
const rejectNames = (lex.chainConsentRejectRole as string[] | undefined) ?? ["Reject all"];
const fetcher = new RegisterFetcher(reg);
const t = { searched: 0, noPerson: 0, found: 0, notThere: 0 };
let stop = "";
let code = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const mark = (id: string, rec: Record<string, unknown>) => {
  tried[id] = new Date().toISOString();
  writeFileSync(TRIED, JSON.stringify(tried));
  appendFileSync(LOG, JSON.stringify({ id, at: tried[id], ...rec }) + "\n");
};
const browser = todo.length ? await chromium.launch({ executablePath: config.chromiumPath }) : null;
try {
  const p: Page | null = browser ? await (await browser.newContext({ locale: crow.locale ?? "en-GB", timezoneId: crow.tz ?? "UTC" })).newPage() : null;
  p?.setDefaultTimeout(40_000);
  for (const r of todo) {
    if (!p || t.searched >= LIMIT) break;
    let rec;
    try {
      rec = await fetcher.record(r.id);
    } catch (e) {
      if (e instanceof RegisterBlocked) { stop = `regiszter-fék: ${e.message}`; code = 4; break; }
      continue;
    }
    if (!rec.found || !personWithMail(rec.holders)) { t.noPerson++; mark(r.id, { why: "nincs magánszemély gazda e-maillel" }); continue; }
    const q = `${r.name} ${r.locality || r.municipality}`.replace(/\s+/g, " ").trim();
    await p.goto(`https://www.google.com/maps/search/${encodeURIComponent(q)}/@${r.lat},${r.lon},15z?hl=${crow.hl ?? "en"}`, { waitUntil: "domcontentloaded" });
    if (/consent\.google/.test(p.url())) {
      for (const name of rejectNames) {
        const b = p.getByRole("button", { name });
        if (await b.count()) { await b.first().click(); await p.waitForLoadState("domcontentloaded"); break; }
      }
    }
    await p.waitForTimeout(4000);
    const body = await p.innerText("body").catch(() => "");
    if (/\/sorry\/|recaptcha/i.test(p.url()) || captchaRx.test(body)) { stop = "captcha — leállok, nem kerülöm meg"; code = 3; break; }
    t.searched++;
    const offers: MapsOffer[] = [];
    if (/\/maps\/place\//.test(p.url())) {
      const h1 = (await p.locator("h1").first().innerText().catch(() => "")).trim();
      offers.push({ href: p.url(), label: h1 });
    } else {
      offers.push(...(await p.$$eval('a[href*="/maps/place/"]', (as) => as.slice(0, 20).map((a) => ({ href: (a as HTMLAnchorElement).href, label: a.getAttribute("aria-label") ?? "" })))));
    }
    const hit = placeOfRow(r, CC, offers);
    if (hit) {
      t.found++;
      appendFileSync(CARDS, JSON.stringify({ ...hit.card, reg: r.id }) + "\n");
      mark(r.id, { found: hit.pick.s.title, km: Math.round(hit.pick.km * 1000) / 1000, ftid: hit.card.key });
    } else {
      t.notThere++;
      mark(r.id, { why: `nincs Maps-hely a sor helyén (${offers.length} ajánlat)` });
    }
    console.log(`  ${hit ? "✓" : "–"} ${r.id} ${r.name} (${r.locality}) ${hit ? `→ ${hit.pick.s.title} · ${hit.pick.km.toFixed(2)} km` : ""}`); // i18n-exempt: operátori CLI
    await sleep(3000 + Math.random() * 3000);
  }
} finally {
  await browser?.close().catch(() => {});
}
console.log(`kész: keresve ${t.searched} · Maps-hely ${t.found} · nincs a helyén ${t.notThere} · nem magánszemély / nincs e-mail ${t.noPerson} · regiszter ${JSON.stringify(fetcher.stats)}${stop ? ` · LEÁLLT: ${stop}` : ""}`); // i18n-exempt: operátori CLI
process.exit(code);
