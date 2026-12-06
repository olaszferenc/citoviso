// FORRÁS-IGAZOLÓ — finds the PAGE that proves a lead's existing, unproven e-mail address, from the dev box.
//
// Why (kontakt HR-A, 2026-12-05): the prod evidence runner proves an address with its own web search
// (`"address"`), but prod's Google answers empty pages / 429 (reference: prod IP refused), so ~90 of the 103 HR
// rows waiting for the owner's page with an approved plan were „searched” and handed back without a real search.
// From the dev box the chain's free engines (lexicon chainKontaktSearchEngines: Startpage = Google's index) do find
// the pages (probe 12-05: 3 of 6 free mailboxes had a portal / own-site page showing address + lodging + town).
//
// How: the lead is judged by the GATE'S OWN code (findContactEvidence + httpFetcher, the prod runner's reader) with
// the dev box's search. Only a page-backed evidence counts (own_site / own_domain / portal / named_web with a URL):
// its URL goes to the console as emailSource for the SAME address (apply.mjs op "source") → a ledger row
// { source: "curator", sourceUrl } that the prod runner reads again (②a) and judges by itself. Nothing here is
// evidence on its own; a page prod cannot read proves nothing there either.
//
// Partition (with cit97b73b2b, 12-05): left(md5(id),1) < '8' = A, else B; every lead taken is reserved first in
// ../kontakt/foglalas.jsonl (24 h), and a lead another session reserved is skipped.
//
// ⛔ prod READ-ONLY here. Output: <out>/writes.jsonl (op "source"), <out>/log.jsonl, <out>/summary.json.
//
// Usage (cwd = the main repo, so the gate's code is the landed one):
//   cd ~/citoviso && nice -n 10 npx tsx ops/lanc/kontakt-hr-a/forras-igazolo.mts \
//       --country HR --part A --session citd679e207 [--limit 40] [--out DIR] [--dry-select]

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { chromium } from "playwright-core";
// @ts-expect-error — the chain's plain ESM helpers
import * as L from "/home/citoviso/rc-briefs/uj-lanc/kontakt/lib.mjs";
// @ts-expect-error — the chain's plain ESM helpers
import { makeSearcher } from "/home/citoviso/rc-briefs/uj-lanc/kontakt/kereso.mjs";
import {
  addressConflict,
  emailsOnPage,
  evidenceLeadFromRaw,
  findContactEvidence,
  hostOf,
  namesTheLodging,
  namesTheTown,
  pageText,
  siteOf,
  townPageTies,
  withoutHostWords,
  httpFetcher,
  normEmail,
  type Searcher,
} from "../../../src/scraper/contactEvidence.js";

// State (out/, done marks, STOP) lives OUTSIDE the repo; the chain's shared helpers still live in the uj-lanc tree.
const UJ = process.env.UJ_LANC ?? "/home/citoviso/rc-briefs/uj-lanc";
const STATE = process.env.KONTAKT_HR_A_STATE ?? join(UJ, "kontakt-hr-a");
const argv = process.argv.slice(2);
const arg = (k: string, d: string): string => {
  const i = argv.indexOf(k);
  return i >= 0 ? argv[i + 1] : d;
};
const COUNTRY = arg("--country", "HR").toUpperCase();
const PART = arg("--part", "A").toUpperCase();
const SESSION = arg("--session", "citd679e207");
const LIMIT = Number(arg("--limit", "40"));
const OUT = arg("--out", join(STATE, "out", new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)));
const DRY_SELECT = argv.includes("--dry-select");
// --file f: exactly these lead ids (coordinator's priority list, partitioned by the supply owner), in file order —
// country and partition come from the list, not from --country / --part
const FILE = arg("--file", "");
// --no-search: only the pages the lead already has + directory entries (fast, no engine) — a run over the whole slice
const NO_SEARCH = argv.includes("--no-search");
const RECHECK_DAYS = Number(process.env.IGAZOLO_RECHECK_DAYS ?? (argv.includes("--no-search") ? 1 : 7));
const FOGLALAS = join(UJ, "kontakt", "foglalas.jsonl");
// id \t ISO \t email \t outcome — the search pass and the no-search pass (pages already known + directories) keep
// their own marks: a lead the fast pass looked at is still searched once later
const DONE = join(STATE, "out", argv.includes("--no-search") ? "done-nosearch.tsv" : "done.tsv");
const STOP = join(STATE, "STOP");
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
if (!/^[A-Z]{2}$/.test(COUNTRY) || !["A", "B"].includes(PART)) throw new Error("--country XX --part A|B");

const lines = (f: string): string[] => (existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean) : []);

/** Leads another session reserved in the last 24 h. */
function reservedByOthers(): Set<string> {
  const out = new Set<string>();
  const since = Date.now() - 24 * 3600e3;
  for (const l of lines(FOGLALAS)) {
    try {
      const r = JSON.parse(l) as { lead_id?: string; session?: string; ts?: string };
      if (r.lead_id && r.session !== SESSION && Date.parse(r.ts ?? "") > since) out.add(r.lead_id);
    } catch {
      /* a torn line is no reservation */
    }
  }
  return out;
}
/** id → { at, email } of this finder's last look (an address looked at within RECHECK_DAYS is not searched again). */
function doneMap(): Map<string, { at: string; email: string }> {
  const m = new Map<string, { at: string; email: string }>();
  for (const l of lines(DONE)) {
    const [id, at, email] = l.split("\t");
    if (ID.test(id)) m.set(id, { at, email });
  }
  return m;
}

// ---------------------------------------------------------------- selection (prod, read-only)
// Group 0: an approved plan waiting for the owner's page / queued / held for its contact (the page's own gate);
// group 1: any other lead with a plan; group 2: the rest. Only leads with an address that is not proven.
const partSql = PART === "A" ? `left(md5(l.id::text),1) < '8'` : `left(md5(l.id::text),1) >= '8'`;
const fileIds = FILE ? readFileSync(FILE, "utf8").match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) ?? [] : [];
const scopeSql = FILE
  ? `l.id in (${fileIds.length ? fileIds.map((x) => L.sqlStr(x)).join(",") : "null"})`
  : `upper(coalesce(l.raw->>'country','')) = ${L.sqlStr(COUNTRY)} and ${partSql}`;
const rows: string[] = L.prodQuery(`select l.id, (case
      when exists (select 1 from outreach_dispatch d join mock_artifact a on a.id = d.artifact_id
                    where d.lead_id = l.id and a.status = 'approved'
                      and (d.status = 'queued' or (d.status = 'held' and (d.note like 'JÓVÁHAGYÁSRA VÁR%' or d.note like 'gépi kapura vár%' or d.note like 'KONTAKT-TARTÁS:%')))) then 0
      when exists (select 1 from mock_artifact a where a.lead_id = l.id and a.status <> 'rejected') then 1
      else 2 end) grp, lower(btrim(l.raw->>'email'))
    from lead l
   where ${scopeSql}
     and l.contact_block_at is null
     and coalesce(btrim(l.raw->>'email'),'') <> ''
     and coalesce(l.raw->'contactEvidence'->>'email','') <> lower(btrim(l.raw->>'email'))
     and not exists (select 1 from prospect p where p.lead_id = l.id and coalesce(p.sent_at,p.email_sent_at,p.sms_sent_at,p.mms_sent_at) is not null)
   order by 2, l.created_at desc`);
if (FILE) rows.sort((a, b) => fileIds.indexOf(a.split("|")[0]) - fileIds.indexOf(b.split("|")[0]));
const taken = reservedByOthers();
const done = doneMap();
const fresh = (id: string, email: string): boolean => {
  const d = done.get(id);
  return !d || d.email !== email || Date.now() - Date.parse(d.at) > RECHECK_DAYS * 86400e3;
};
const cand = rows
  .map((r) => r.split("|"))
  .filter(([id, , email]) => ID.test(id) && !taken.has(id) && fresh(id, email));
const byGroup = cand.reduce<Record<string, number>>((a, [, g]) => ((a[g] = (a[g] ?? 0) + 1), a), {});
console.error(`[igazoló ${FILE ? "lista " + fileIds.length : COUNTRY + "-" + PART}] jelölt ${rows.length} · más foglalta/nemrég nézve kihagyva ${rows.length - cand.length} · sor ${cand.length} (csoportok ${JSON.stringify(byGroup)})`);
const batch = cand.slice(0, LIMIT).map(([id, grp]) => ({ id, grp: Number(grp) }));
if (DRY_SELECT || !batch.length) process.exit(0);

// reserve before touching (append-only, one short line each = atomic)
const ts = new Date().toISOString();
for (const b of batch) appendFileSync(FOGLALAS, JSON.stringify({ lead_id: b.id, session: SESSION, ts }) + "\n");

mkdirSync(OUT, { recursive: true });
mkdirSync(dirname(DONE), { recursive: true });
const log = (o: Record<string, unknown>): void => appendFileSync(join(OUT, "log.jsonl"), JSON.stringify({ at: new Date().toISOString(), ...o }) + "\n");

// ---------------------------------------------------------------- the dev box's search (chain engines, headless)
const browser = NO_SEARCH ? null : await chromium.launch({ headless: true });
const ctx = browser ? await browser.newContext({ userAgent: L.UA, locale: "en-US" }) : null;
let P: { engines: string[]; iso: string } | null = null; // the current lead's country profile (lib.mjs profile())
const searchWith = makeSearcher({ minGapMs: 8000, log: (s: string) => console.error(s) });
let searches = 0;
let lastLinks: string[] = [];
let searchFails = 0;
const search: Searcher = async (query) => {
  if (!P || !ctx) return [];
  searches++;
  const r = await searchWith(P.engines, query, P, async () => {
    const page = await ctx.newPage();
    return { page, done: () => page.close() };
  });
  if (!r.engine) searchFails++;
  lastLinks = (r.links as string[]).slice(0, 5);
  return (r.links as string[]).map((link) => ({ link, title: "", snippet: "" }));
};
const blocked = new Set<string>();
const rawFetch = httpFetcher(15_000, (u) => blocked.add(u));
const pageCache = new Map<string, string | null>();
const fetchPage = async (u: string): Promise<string | null> => {
  if (!pageCache.has(u)) pageCache.set(u, await rawFetch(u));
  return pageCache.get(u) ?? null;
};
/** Why each searched page did not prove the address (the gate's own sub-tests) — the pattern finder's input. */
async function diag(lead: ReturnType<typeof evidenceLeadFromRaw>): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  for (const u of lastLinks) {
    const p = await fetchPage(u);
    if (!p) { out.push({ u, read: false, blocked: blocked.has(u) }); continue; }
    const t = withoutHostWords(pageText(p), u);
    out.push({ u, email: emailsOnPage(p).includes(lead.email), name: namesTheLodging(t, lead.name, lead.city, true), town: namesTheTown(t, lead.city), ties: townPageTies(t, lead), conflict: !!addressConflict(t, lead) });
  }
  return out;
}

// ---------------------------------------------------------------- directory entries (jegyzek.py crawl cache)
// A tourist board's host list that shows the very address is a candidate page (12-05: 405 of 5 095 unproven HR
// addresses stand in hr-entries.jsonl): offered to the gate as a curator source, judged by its ②a like prod will.
const dirPages = new Map<string, string[]>();
for (const f of ["hr", "hu"].map((c) => join(UJ, "kontakt", "cache", "jegyzek", `${c}-entries.jsonl`))) {
  for (const l of lines(f)) {
    try {
      const r = JSON.parse(l) as { email?: string; url?: string };
      const e = normEmail(r.email);
      if (!e || !r.url || !/^https?:\/\//.test(r.url)) continue;
      const a = dirPages.get(e) ?? [];
      if (!a.includes(r.url) && a.length < 3) a.push(r.url);
      dirPages.set(e, a);
    } catch {
      /* torn line */
    }
  }
}

// The general tourist-board crawl of cita974f8ee (../kontakt-tz/out/pages/<host>.jsonl: {url, host, town, emails[],
// text}; the .tmp being written is never read). An office address (on > 4 pages of its host, or on the host's own
// domain) is no host's.
{
  const dir = join(UJ, "kontakt-tz", "out", "pages");
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".jsonl")) : [];
  for (const f of files) {
    const recs: { url: string; host: string; emails: string[] }[] = [];
    for (const l of lines(join(dir, f))) {
      try { const r = JSON.parse(l); if (r.url && Array.isArray(r.emails)) recs.push(r); } catch { /* torn line */ }
    }
    const per = new Map<string, number>();
    for (const r of recs) for (const e of new Set(r.emails.map(normEmail))) per.set(e, (per.get(e) ?? 0) + 1);
    for (const r of recs) {
      const hostDom = String(r.host ?? "").replace(/^www\./, "");
      for (const e0 of new Set(r.emails.map(normEmail))) {
        if (!e0 || (per.get(e0) ?? 0) > 4 || (hostDom && e0.endsWith("@" + hostDom))) continue;
        const a = dirPages.get(e0) ?? [];
        if (!a.includes(r.url) && a.length < 3) a.push(r.url);
        dirPages.set(e0, a);
      }
    }
  }
}

// ---------------------------------------------------------------- judge
const PAGE_KINDS = new Set(["own_site", "own_domain", "portal", "named_web"]);
const tally = { looked: 0, source: 0, noPageNeeded: 0, none: 0, searchDown: 0, changed: 0 };
const writes: Record<string, unknown>[] = [];
try {
  for (const b of batch) {
    if (existsSync(STOP)) { console.error("STOP-fájl → kilépek"); break; }
    const [row] = L.prodQuery(`select json_build_object('name', l.name, 'lat', l.lat, 'lng', l.lng, 'raw', l.raw) from lead l where l.id = ${L.sqlStr(b.id)}`);
    if (!row) continue;
    const { name, lat, lng, raw } = JSON.parse(row) as { name: string; lat: number | null; lng: number | null; raw: Record<string, unknown> };
    const base = evidenceLeadFromRaw(name, lat, lng, raw);
    const cands = (dirPages.get(base.email) ?? []).map((u) => ({ kind: "email", value: base.email, source: "curator", sourceUrl: u, accepted: true, candidate: true }));
    const lead = cands.length ? { ...base, contacts: [...(base.contacts ?? []), ...cands] as typeof base.contacts } : base;
    P = L.profile(L.O.leadCountry(lead.country, null) ?? lead.country ?? COUNTRY);
    if (!lead.email || normEmail(lead.contactEvidence?.email) === lead.email) { tally.changed++; continue; }
    tally.looked++;
    const before = { searches, searchFails };
    lastLinks = [];
    const ev = await findContactEvidence(lead, fetchPage, NO_SEARCH ? null : search, new Date());
    const searchDown = searches > before.searches && searchFails - before.searchFails === searches - before.searches;
    let outcome: string;
    if (ev && ev.url && PAGE_KINDS.has(ev.kind) && normEmail(ev.email) === lead.email) {
      const already = (base.contacts ?? []).some(
        (c) => c.kind === "email" && c.source === "curator" && c.sourceUrl === ev.url && normEmail(c.value as string) === lead.email,
      );
      // The lead's own website is the prod runner's first read (①): an own-site page there is sent only once prod
      // looked and could not prove it (a refused / unreadable site) — not for a lead it never looked at (12-05: 780 of
      // the 850 fast-pass sources were own-site pages prod reads by itself).
      const onWebsite = ev.kind === "own_site" && !!lead.website && siteOf(hostOf(ev.url)) === siteOf(hostOf(lead.website));
      const prodTried = normEmail((raw.contactEvidenceTried as { email?: string } | undefined)?.email) === lead.email;
      if (already) outcome = "már forrásolt";
      else if (onWebsite && !prodTried) {
        outcome = "saját honlap — az éles futtató maga olvassa";
        tally.noPageNeeded++;
      } else {
        writes.push({ op: "source", lead: b.id, email: lead.email, emailSource: ev.url, kind: ev.kind, grp: b.grp, path: `/lead/${b.id}/data` });
        outcome = `forrás ${ev.kind}`;
        tally.source++;
      }
    } else if (ev) {
      outcome = `oldal nélküli bizonyíték (${ev.kind}) — élesen a futtató is megtalálja`;
      tally.noPageNeeded++;
    } else if (searchDown) {
      outcome = "kereső nem válaszolt";
      tally.searchDown++;
    } else {
      outcome = "nincs oldal";
      tally.none++;
    }
    const why = !ev && lastLinks.length ? await diag(lead) : undefined;
    log({ lead: b.id, grp: b.grp, name: lead.name, city: lead.city, address: lead.address, email: lead.email, outcome, url: ev?.url ?? null, kind: ev?.kind ?? null, why });
    console.error(`  ${b.id.slice(0, 8)} ${lead.name} (${lead.city}) ${lead.email} → ${outcome}${ev?.url ? " " + ev.url : ""}`);
    // a search outage is no answer: not marked, the lead comes back next run
    if (!searchDown) appendFileSync(DONE, `${b.id}\t${new Date().toISOString()}\t${lead.email}\t${outcome}\n`);
  }
} finally {
  await browser?.close();
}
writeFileSync(join(OUT, "writes.jsonl"), writes.map((w) => JSON.stringify(w)).join("\n") + (writes.length ? "\n" : ""));
const summary = { country: COUNTRY, part: PART, batch: batch.length, ...tally, searches, searchFails, blockedPages: blocked.size };
writeFileSync(join(OUT, "summary.json"), JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary));
