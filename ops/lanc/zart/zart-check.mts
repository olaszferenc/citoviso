// ZART-CHECK — a closed lodging gets no cold mail (Production-koordinátor 2026-12-08: the plan page's questionnaire,
// prospect_feedback „other” answers: „Végleg bezárt, nem működik”, „Megszűnt a vendégház!”, „Megszünt a kiadás 3 éve!”).
//
// The rule: before the send, every lead on the owner's page (held, waiting for the owner / QA) and in the send queue
// (queued) is looked up on Google Maps by name + town. When the search opens ONE place page that is this lead —
//   · every distinctive word of the lead's name is in the place's title (contactEvidence.distinctiveNameWords), and
//   · the place pin is ≤ 2 km from the lead's own pin (when the lead has one) —
// and that page says „Végleg(esen) bezárt” / „Permanently closed”, the lead is ruled out (apply.mjs op disqualify →
// the console's POST /lead/:id/disqualify, the reason names the source). The send path then holds it („kizárt lead”,
// outreach/autoDispatch.ts) and it leaves the owner's page.
//   „Ideiglenesen bezárt” is NOT a closing: seasonal lodgings close every winter — reported, never acted on.
//   A list of results (no single place), a title that is another lodging, or a pin far away = no verdict.
// Measured 12-08 (read-only, the page + queue rows and the 4 „closed” answers): see ops/lanc/DOKTRINA.md.
//
// Country-agnostic: Maps is read with hl=hu, so the closing reads the same in every country.
// Free: a headless browser on the dev machine, no API, ≤ LIMIT places per run, a pause between them; 3 empty /
// refused pages in a row stop the run (Google throttling) — the next run goes on. A lead is looked at again
// after RECHECK_DAYS (local ledger out/checked.jsonl; nothing is written to prod for an open place).
//
// Usage: npx tsx ops/lanc/zart/zart-check.mts [--limit N] [--dry] [--ids <file>]   (repo root as cwd; zart-run.sh wraps it)
//   --ids: one lead id per line instead of the page + queue (a blind measurement); the ledger is not consulted.
// Output: out/run-<ts>/writes.jsonl ({op:"disqualify", lead, path, reason, why}) + report.txt; last line `writes: <file>`.

import { readFileSync, existsSync, mkdirSync, appendFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { chromium } from "playwright-core";
import { config } from "../../../src/config.ts";
import { distinctiveNameWords } from "../../../src/scraper/contactEvidence.ts";
import { CHAIN_WAIT_NOTES } from "../../../src/outreach/mockQaReview.ts";

const OUT = process.env.ZART_OUT ?? "/home/citoviso/rc-briefs/uj-lanc/zart/out";
const argv = process.argv.slice(2);
const DRY = argv.includes("--dry");
const LIMIT = argv.includes("--limit") ? Number(argv[argv.indexOf("--limit") + 1]) : 40;
const IDS = argv.includes("--ids") ? argv[argv.indexOf("--ids") + 1] : null;
const RECHECK_DAYS = 30;
// An undecided verdict (a result list without our place, another place) is looked at again sooner: live, under
// nice -n 19, Maps had often not settled yet, and a 30-day cache kept 3 of 4 known closed places out (2026-12-09).
const UNDECIDED_RECHECK_DAYS = 3;
const MAX_KM = 2;
const GAP_MS = 4000;

/** Maps' own words for a permanent closing (hl=hu; the English form for a page Google serves in English). */
export const PERMANENT_CLOSED = /V[ée]glegesen bez[áa]rt|V[ée]gleg bez[áa]rt|Permanently closed/i;
/** A seasonal / temporary closing — never a reason to rule a lodging out. */
export const TEMPORARY_CLOSED = /Ideiglenesen (?:bez[áa]rt|z[áa]rva)|Temporarily closed/i;

const fold = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Is the Maps place this lead? The distinctive words of the lead's name (a word may carry a suffix) all in the
 *  title — or, with both pins known and ≤ MAX_KM apart, the title's distinctive words all in the lead's name (a lead
 *  named for two houses, „Kódisállás és Fagerendás Vendégház”, is found as „Kódisállás vendégház”). A name of only
 *  generic words must be the same folded name. Pins > MAX_KM apart are never the same place. */
export function samePlace(lead: { name: string; city: string | null; lat: number | null; lon: number | null }, title: string, at: [number, number] | null): { ok: boolean; why: string } {
  const t = fold(title);
  if (!t) return { ok: false, why: "nincs cím" };
  const has = (words: string[], inText: string) => {
    const tw = inText.split(" ");
    return words.every((w) => tw.some((x) => x.startsWith(w) || (w.startsWith(x) && x.length >= 4)));
  };
  const near = lead.lat != null && lead.lon != null && at != null;
  if (near) {
    const km = haversineKm(lead.lat!, lead.lon!, at![0], at![1]);
    if (km > MAX_KM) return { ok: false, why: `messze: ${km.toFixed(1)} km` };
  }
  const mine = distinctiveNameWords(lead.name, lead.city);
  const theirs = distinctiveNameWords(title, lead.city);
  const nameOk = mine.length
    ? has(mine, t) || (near && theirs.length > 0 && has(theirs, fold(lead.name)))
    : fold(lead.name) === t;
  return nameOk ? { ok: true, why: "" } : { ok: false, why: `más név: „${title}”` };
}

function haversineKm(a: number, b: number, c: number, d: number): number {
  const r = Math.PI / 180;
  const x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}

function prodQuery(sqlText: string): string[] {
  const out = execFileSync("ssh", ["citoprod", "cd /tmp && sudo -u citoviso psql -d citoviso -X -A -t -q -f -"], { input: sqlText, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return out.split("\n").filter((l) => l.length);
}
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;

type Lead = { id: string; name: string; city: string | null; lat: number | null; lon: number | null; k: string };

/** One Maps lookup: the verdict of the place this query opens (or of the matching card of the result list). */
async function lookUp(page: import("playwright-core").Page, lead: Lead, query: string): Promise<{ verdict: string; why: string; url: string }> {
  let verdict = "", why = "", url = "";
  try {
        const resp = await page.goto(`https://www.google.com/maps/search/${encodeURIComponent(query)}?hl=hu`, { waitUntil: "domcontentloaded", timeout: 25000 });
        // Wait until Maps has settled on either a single place (/maps/place/) or a result feed, instead of a fixed
        // pause: under load the client-side redirect to the place page came after the pause (2026-12-09).
        await Promise.race([
          page.waitForURL(/\/maps\/place\//, { timeout: 20000 }),
          page.locator('div[role="feed"] a[href*="/maps/place/"]').first().waitFor({ timeout: 20000 }),
        ]).catch(() => {});
        await page.waitForTimeout(2500);
        url = page.url();
        if (!resp || resp.status() >= 400 || /\/sorry\//.test(url)) {
          verdict = "refused"; why = `HTTP ${resp?.status() ?? "-"}`;
        } else if (!url.includes("/maps/place/")) {
          // a list of results: each card carries its name (aria-label), its pin (!3d…!4d… in the link) and its status
          verdict = "list"; why = "nem egy hely nyílt meg";
          const cards = await page.locator('div[role="feed"] a[href*="/maps/place/"]').all().catch(() => []);
          if (!cards.length) { verdict = "refused"; why = "nem töltődött be (se hely, se lista)"; }
          for (const a of cards.slice(0, 8)) {
            const title = (await a.getAttribute("aria-label").catch(() => "")) ?? "";
            const href = (await a.getAttribute("href").catch(() => "")) ?? "";
            const pin = /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(href);
            const same = samePlace(lead, title, pin ? [Number(pin[1]), Number(pin[2])] : null);
            if (!same.ok) continue;
            const card = ((await a.locator("xpath=..").innerText({ timeout: 3000 }).catch(() => "")) || "").replace(/\s+/g, " ");
            url = href;
            if (PERMANENT_CLOSED.test(card)) { verdict = "closed"; why = `lista: „${title}” — ${card.match(PERMANENT_CLOSED)![0]}`; }
            else if (TEMPORARY_CLOSED.test(card)) { verdict = "temporary"; why = `lista: „${title}” — ${card.match(TEMPORARY_CLOSED)![0]}`; }
            else { verdict = "open"; why = `lista: „${title}”`; }
            break;
          }
        } else {
          const title = (await page.locator("h1").first().innerText({ timeout: 4000 }).catch(() => "")).trim();
          const main = ((await page.locator('div[role="main"]').first().innerText({ timeout: 5000 }).catch(() => "")) || "").replace(/\s+/g, " ");
          const m = /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(url);
          const same = samePlace(lead, title, m ? [Number(m[1]), Number(m[2])] : null);
          if (!main) { verdict = "refused"; why = "üres oldal"; }
          else if (!same.ok) { verdict = "nomatch"; why = same.why; }
          else if (PERMANENT_CLOSED.test(main)) { verdict = "closed"; why = `„${title}” — ${main.match(PERMANENT_CLOSED)![0]}`; }
          else if (TEMPORARY_CLOSED.test(main)) { verdict = "temporary"; why = `„${title}” — ${main.match(TEMPORARY_CLOSED)![0]}`; }
          else { verdict = "open"; why = `„${title}”`; }
        }
      } catch (e) {
        verdict = "refused"; why = String((e as Error).message ?? e).slice(0, 120);
      }
    return { verdict, why, url };
}

if (process.argv[1] && import.meta.url === `file://${path.resolve(process.argv[1])}`) await main();

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const RUN = path.join(OUT, `run-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`);
  mkdirSync(RUN, { recursive: true });
  const WRITES = path.join(RUN, "writes.jsonl");
  const LEDGER = path.join(OUT, "checked.jsonl");
  const report: string[] = [];
  const tally = { candidates: 0, looked: 0, closed: 0, temporary: 0, open: 0, noMatch: 0, list: 0, refused: 0 };

  const recent = new Set<string>();
  if (!IDS && existsSync(LEDGER))
    for (const l of readFileSync(LEDGER, "utf8").split("\n")) {
      try {
        const o = JSON.parse(l);
        const days = o.verdict === "list" || o.verdict === "nomatch" ? UNDECIDED_RECHECK_DAYS : RECHECK_DAYS;
        if (Date.now() - Date.parse(o.at) < days * 864e5 && o.verdict !== "refused") recent.add(o.lead);
      } catch { /* a torn line */ }
    }

  const cols = `json_build_object('id', l.id, 'name', l.name, 'city', l.raw->>'city', 'lat', l.lat, 'lon', l.lng, 'k', %K%)`;
  // queued first (it goes out next), then the owner's page; never a customer or an already ruled-out lead
  const rows = (IDS
    ? prodQuery(`select ${cols.replace("%K%", "'ids'")} from lead l where l.id in (${readFileSync(IDS, "utf8").split(/\s+/).filter((s) => /^[0-9a-f-]{36}$/i.test(s)).map(q).join(",")});`)
    : prodQuery(`select ${cols.replace("%K%", "d.status")}
      from outreach_dispatch d join lead l on l.id = d.lead_id
     where (d.status = 'queued' or (d.status = 'held' and d.note in (${CHAIN_WAIT_NOTES.map(q).join(",")})))
       and l.lifecycle_status in ('qualified', 'mock_curation', 'outreach')
     order by (d.status = 'queued') desc, d.queued_at;`)
  ).map((l) => JSON.parse(l) as Lead);
  const seen = new Set<string>();
  const todo = rows.filter((r) => !seen.has(r.id) && (seen.add(r.id), true) && !recent.has(r.id));
  tally.candidates = todo.length;

  const browser = await chromium.launch({ headless: true, executablePath: config.chromiumPath });
  const ctx = await browser.newContext({ locale: "hu-HU", userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" });
  // the consent wall is answered once (the „reject all” cookie), as a visitor would
  await ctx.addCookies([{ name: "SOCS", value: "CAISHAgBEhJnd3NfMjAyNDAxMDEtMF9SQzIaAmh1IAEaBgiA_LyuBg", domain: ".google.com", path: "/" }]);
  ctx.setDefaultTimeout(8000);
  const page = await ctx.newPage();
  let refusedRun = 0;
  for (const lead of todo.slice(0, LIMIT)) {
    tally.looked++;
    const query = `${lead.name} ${lead.city ?? ""}`.trim();
    let { verdict, why, url } = await lookUp(page, lead, query);
    // a name of two houses („Kódisállás és Fagerendás Vendégház”) finds nothing whole, and the Maps lodging list leaves a
    // closed place out — the first distinctive word with the town is asked once more
    const words = distinctiveNameWords(lead.name, lead.city);
    if ((verdict === "list" || verdict === "nomatch") && words.length >= 2) {
      await page.waitForTimeout(GAP_MS);
      const again = await lookUp(page, lead, `${words[0]} ${lead.city ?? ""}`.trim());
      if (again.verdict !== "list" && again.verdict !== "nomatch") ({ verdict, why, url } = again);
    }
    if (verdict === "refused") { tally.refused++; refusedRun++; } else refusedRun = 0;
    if (verdict === "closed") tally.closed++;
    if (verdict === "temporary") tally.temporary++;
    if (verdict === "open") tally.open++;
    if (verdict === "nomatch") tally.noMatch++;
    if (verdict === "list") tally.list++;
    report.push(`${verdict.toUpperCase().padEnd(9)} ${lead.id.slice(0, 8)} [${lead.k}] ${lead.name} (${lead.city ?? "—"}) ${why}`);
    if (!DRY && !IDS) appendFileSync(LEDGER, JSON.stringify({ at: new Date().toISOString(), lead: lead.id, verdict, why, url: url.slice(0, 300) }) + "\n");
    if (verdict === "closed") {
      appendFileSync(WRITES, JSON.stringify({
        op: "disqualify", lead: lead.id, path: `/lead/${lead.id}/disqualify`,
        reason: `Megszűnt szállás: a Google Maps szerint végleg bezárt (${url.split("/data=")[0]})`, why,
      }) + "\n");
    }
    if (refusedRun >= 3) { report.push("STOP: 3 elutasított / üres oldal egymás után (Google fékez) — a következő futás folytatja"); break; }
    await page.waitForTimeout(GAP_MS);
  }
  await browser.close();
  writeFileSync(path.join(RUN, "report.txt"), report.join("\n") + "\n");
  console.log(report.join("\n"));
  console.log(`zárt-ellenőrzés: jelölt ${tally.candidates} · megnézve ${tally.looked} · végleg bezárt ${tally.closed} · ideiglenesen ${tally.temporary} · nyitva ${tally.open} · más hely ${tally.noMatch} · lista ${tally.list} · elutasítva ${tally.refused}${DRY ? " · DRY" : ""}`);
  console.log(`writes: ${existsSync(WRITES) ? WRITES : ""}`);
}
