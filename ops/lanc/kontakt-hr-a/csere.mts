// CSERE — a NEW, page-proven address for a lead whose current address the gate handed back (contact_unproven).
//
// Why (coordinator + áteresztés 12-05): 272 finished plans wait for the owner's page only because the address is not
// proven; „a mostani címet ne válaszd újra”. From the dev box: candidate PAGES for the lodging, then every other
// address on them judged by the gate's own code as if it were the lead's (findContactEvidence, curator source = that
// page, no search). Only a page-backed pass is written: apply.mjs op "data" with precheck.replaceEmail (the handed-back
// address, alone, never on a contacted lead — apply.mjs checks) and the page as emailSource; prod's runner judges again.
//
// Candidate pages: (1) tourist-board directory entries (jegyzek.py cache) whose phones carry the lead's phone, or whose
// text carries the lead's distinctive name words; (2) one search „"name" town” with the lead country's engines.
//
// Usage (cwd = main repo): npx tsx ops/lanc/kontakt-hr-a/csere.mts --file ids.txt [--part A|B] [--session cit…] [--out DIR] [--no-search]

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { chromium } from "playwright-core";
// @ts-expect-error — the chain's plain ESM helpers
import * as L from "/home/citoviso/rc-briefs/uj-lanc/kontakt/lib.mjs";
// @ts-expect-error — the chain's plain ESM helpers
import { makeSearcher } from "/home/citoviso/rc-briefs/uj-lanc/kontakt/kereso.mjs";
import {
  distinctiveNameWords,
  emailsOnPage,
  evidenceLeadFromRaw,
  findContactEvidence,
  hostOf,
  httpFetcher,
  normEmail,
} from "../../../src/scraper/contactEvidence.js";

// State (out/, done marks, STOP) lives OUTSIDE the repo; the chain's shared helpers still live in the uj-lanc tree.
const UJ = process.env.UJ_LANC ?? "/home/citoviso/rc-briefs/uj-lanc";
const STATE = process.env.KONTAKT_HR_A_STATE ?? join(UJ, "kontakt-hr-a");
const argv = process.argv.slice(2);
const arg = (k: string, d: string): string => {
  const i = argv.indexOf(k);
  return i >= 0 ? argv[i + 1] : d;
};
const FILE = arg("--file", "");
const PART = arg("--part", "A").toUpperCase();
const SESSION = arg("--session", "citd679e207");
const OUT = arg("--out", join(STATE, "out", "csere-" + new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)));
const NO_SEARCH = argv.includes("--no-search");
const FOGLALAS = join(UJ, "kontakt", "foglalas.jsonl");
const STOP = join(STATE, "STOP");
// id \t ISO \t old address: a lead looked at is looked at again only after CSERE_RECHECK_HOURS or with another address
// (the cron ran the same 49 every 30 min, 12-05)
const DONE = join(STATE, "out", "done-csere.tsv");
const RECHECK_H = Number(process.env.CSERE_RECHECK_HOURS ?? 24);
const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
if (!FILE) throw new Error("--file ids.txt");
const lines = (f: string): string[] => (existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean) : []);
const inPart = (id: string): boolean => (PART === "A" ? id < "8" : id >= "8");

// the partition key is md5(id) (agreed with cit97b73b2b), checked in SQL; reservations by others are skipped
const ids = [...new Set(readFileSync(FILE, "utf8").match(ID) ?? [])];
const taken = new Set<string>();
for (const l of lines(FOGLALAS)) {
  try {
    const r = JSON.parse(l) as { lead_id?: string; session?: string; ts?: string };
    if (r.lead_id && r.session !== SESSION && Date.parse(r.ts ?? "") > Date.now() - 24 * 3600e3) taken.add(r.lead_id);
  } catch {
    /* torn line */
  }
}
const doneCsere = new Map<string, { at: string; email: string }>();
for (const l of lines(DONE)) {
  const [id, at, email] = l.split("\t");
  if (id && at) doneCsere.set(id, { at, email: email ?? "" });
}
const rows = (
  ids.length
    ? (L.prodQuery(`select json_build_object('id', l.id, 'h', left(md5(l.id::text),1), 'name', l.name, 'lat', l.lat, 'lng', l.lng, 'raw', l.raw)
        from lead l where l.id in (${ids.map((x) => L.sqlStr(x)).join(",")})`) as string[])
    : []
)
  .map((x) => JSON.parse(x) as { id: string; h: string; name: string; lat: number | null; lng: number | null; raw: Record<string, unknown> })
  .filter((r) => inPart(r.h) && !taken.has(r.id))
  .filter((r) => {
    const d = doneCsere.get(r.id);
    return !d || d.email !== normEmail(String(r.raw.email ?? "")) || Date.now() - Date.parse(d.at) > RECHECK_H * 3600e3;
  })
  .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
console.error(`[csere ${PART}] lista ${ids.length} · szeletben, nem foglalt ${rows.length}`);
if (!rows.length) process.exit(0);
const ts = new Date().toISOString();
for (const r of rows) appendFileSync(FOGLALAS, JSON.stringify({ lead_id: r.id, session: SESSION, ts }) + "\n");
mkdirSync(OUT, { recursive: true });
const log = (o: Record<string, unknown>): void => appendFileSync(join(OUT, "log.jsonl"), JSON.stringify({ at: new Date().toISOString(), ...o }) + "\n");

// directory entries (jegyzek.py crawl cache), every country that has one
interface Entry { email: string; url: string; text: string; title: string; phones: string[] }
const entries: Entry[] = [];
for (const c of ["hr", "hu"]) {
  for (const l of lines(join(UJ, "kontakt", "cache", "jegyzek", `${c}-entries.jsonl`))) {
    try {
      const r = JSON.parse(l) as Partial<Entry>;
      if (r.email && r.url) entries.push({ email: normEmail(r.email), url: r.url, text: String(r.text ?? ""), title: String(r.title ?? ""), phones: (r.phones ?? []).map(String) });
    } catch {
      /* torn line */
    }
  }
}
const fold = (s: string): string => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();

const browser = NO_SEARCH ? null : await chromium.launch({ headless: true });
const ctx = browser ? await browser.newContext({ userAgent: L.UA, locale: "en-US" }) : null;
const searchWith = makeSearcher({ minGapMs: 8000, log: (s: string) => console.error(s) });
const rawFetch = httpFetcher(15_000);
const pageCache = new Map<string, string | null>();
const fetchPage = async (u: string): Promise<string | null> => {
  if (!pageCache.has(u)) pageCache.set(u, await rawFetch(u));
  return pageCache.get(u) ?? null;
};
const PAGE_KINDS = new Set(["own_site", "own_domain", "portal", "named_web"]);
const writes: Record<string, unknown>[] = [];
const tally = { leads: 0, found: 0, none: 0, pages: 0 };
try {
  for (const r of rows) {
    if (existsSync(STOP)) break;
    tally.leads++;
    const lead = evidenceLeadFromRaw(r.name, r.lat, r.lng, r.raw);
    const old = lead.email;
    const P = L.profile(L.O.leadCountry(lead.country, null) ?? lead.country);
    const deny = P?.emailDeny ?? null;
    const phone = String(r.raw.phone ?? "");
    const pkey = phone && P ? L.phoneKeyIn(L.normPhoneIn(phone, P), P) : "";
    const words = distinctiveNameWords(lead.name, lead.city).map(fold).filter((w) => w.length >= 4);
    // (1) directory entries of this lodging
    const pages = new Set<string>();
    for (const e of entries) {
      const byPhone = !!pkey && e.phones.some((p) => P && L.phoneKeyIn(L.normPhoneIn(p, P), P) === pkey);
      const t = fold(`${e.title} ${e.text}`);
      const byName = words.length > 0 && words.every((w) => new RegExp(`\\b${w}\\b`).test(t));
      if ((byPhone || byName) && e.email !== old) pages.add(e.url);
    }
    // (2) one search for the lodging's pages
    if (ctx && P?.engines?.length && lead.city) {
      const q = `"${lead.name.split(/\s+[-–—|]\s+/)[0]}" ${lead.city}`;
      const res = await searchWith(P.engines, q, P, async () => {
        const page = await ctx.newPage();
        return { page, done: () => page.close() };
      });
      const skip = P.skipHost ?? null;
      for (const u of (res.links as string[]).slice(0, 6)) if (!(skip && skip.test(hostOf(u)))) pages.add(u);
    }
    let hit: { email: string; url: string; kind: string } | null = null;
    const tried: string[] = [];
    for (const u of [...pages].slice(0, 10)) {
      const html = await fetchPage(u);
      tally.pages++;
      if (!html) continue;
      // A NEW address needs the lead's own phone on the same page (12-05: the gate's name + town test passed
      // silic.renata@ of „Amare apartments”, Bobovišće, for „Apartman Renata”, Supetar — a given name and a clinic's
      // town). The phone ties the page to THIS lodging; without the lead's phone no address is taken from it.
      const pagePhones = P ? (L.phonesInRow(html.replace(/<[^>]+>/g, " "), P) as string[]).map((x) => L.phoneKeyIn(x, P)) : [];
      if (!pkey || !pagePhones.includes(pkey)) continue;
      for (const ce of emailsOnPage(html)) {
        if (ce === old || tried.includes(ce) || (deny && deny.test(ce))) continue;
        tried.push(ce);
        const cand = { ...lead, email: ce, contactEvidence: null, contacts: [...(lead.contacts ?? []), { kind: "email", value: ce, source: "curator", sourceUrl: u, accepted: true }] as typeof lead.contacts };
        const ev = await findContactEvidence(cand, fetchPage, null, new Date());
        if (ev?.url && PAGE_KINDS.has(ev.kind) && normEmail(ev.email) === ce) {
          hit = { email: ce, url: ev.url, kind: ev.kind };
          break;
        }
      }
      if (hit) break;
    }
    if (hit) {
      tally.found++;
      writes.push({
        op: "data",
        lead: r.id,
        path: `/lead/${r.id}/data`,
        fills: { email: hit.email },
        precheck: { emptyBefore: [], replaceEmail: old },
        sources: { email: [`${hit.kind === "own_site" || hit.kind === "own_domain" ? "own" : "portal"}:${hit.url}`] },
        form: { name: String(r.raw.name ?? r.name ?? ""), website: String(r.raw.website ?? ""), city: String(r.raw.city ?? ""), country: String(r.raw.country ?? "") },
        why: `csere: ${old} → ${hit.email} (${hit.kind}, ${hit.url})`,
      });
    } else tally.none++;
    appendFileSync(DONE, `${r.id}\t${new Date().toISOString()}\t${old}\n`);
    log({ lead: r.id, name: lead.name, city: lead.city, old, pages: [...pages].slice(0, 10), tried, hit });
    console.error(`  ${r.id.slice(0, 8)} ${lead.name} (${lead.city}) ${old} → ${hit ? `${hit.email} [${hit.kind}] ${hit.url}` : `nincs (${pages.size} oldal, ${tried.length} jelölt cím)`}`);
  }
} finally {
  await browser?.close();
}
writeFileSync(join(OUT, "writes.jsonl"), writes.map((w) => JSON.stringify(w)).join("\n") + (writes.length ? "\n" : ""));
writeFileSync(join(OUT, "summary.json"), JSON.stringify(tally, null, 1));
console.log(JSON.stringify(tally));
