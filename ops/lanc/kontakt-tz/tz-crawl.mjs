#!/usr/bin/env node
// TZ-CRAWL — walks each verified tourist-board / town-portal host (out/hosts.json, tz-hosts.mjs) and keeps every page
// that shows an e-mail address: out/pages/<host>.jsonl, one {url, host, town, emails, text} per page (text = the page's
// plain text, ≤ 20 000 chars, what the evidence gate reads). The index the matcher (tz-match.mjs) looks addresses and
// lodgings up in. HR-B kontakt-kereső 2026-12-05.
//
// Polite: one request at a time per host, 400 ms apart, at most --pages pages a host (lodging / contact links first),
// html only, same registrable site only. A host crawled within --days days is skipped (re-crawl keeps the index fresh).
// Guards (the chain's): STOP file out/STOP; a load / memory guard waits before each host (LOADMAX, MEMMIN_MB).
//
// Usage: node tz-crawl.mjs [--hosts N] [--pages P] [--par K] [--days D] [--only host]
import { readFileSync, writeFileSync, existsSync, mkdirSync, appendFileSync, renameSync } from "node:fs";
import { fileURLToPath } from "node:url";
import os from "node:os";
import path from "node:path";
import { UA } from "./tz-hosts.mjs";

const D = path.dirname(fileURLToPath(import.meta.url));
// The data (page index, state, run dirs, logs) lives OUTSIDE the repo; TZ_OUT overrides.
const OUT = process.env.TZ_OUT ?? "/home/citoviso/rc-briefs/uj-lanc/kontakt-tz/out";
const PAGES = path.join(OUT, "pages");
mkdirSync(PAGES, { recursive: true });
const STATE = path.join(OUT, "crawl-state.json");
const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const MAX_HOSTS = Number(opt("--hosts", 1000));
const MAX_PAGES = Number(opt("--pages", 1500));
const PAR = Number(opt("--par", 4));
const DAYS = Number(opt("--days", 14));
const ONLY = opt("--only", null);
const LOADMAX = Number(process.env.LOADMAX ?? 30);
const MEMMIN_MB = Number(process.env.MEMMIN_MB ?? 3072);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stopped = () => existsSync(path.join(OUT, "STOP"));
const memAvailMb = () => {
  const m = readFileSync("/proc/meminfo", "utf8").match(/MemAvailable:\s+(\d+)/);
  return m ? Number(m[1]) / 1024 : 99999;
};
async function guard() {
  while (os.loadavg()[0] > LOADMAX || memAvailMb() < MEMMIN_MB) {
    if (stopped()) return;
    await sleep(30000);
  }
}

const siteOf = (host) => {
  const l = host.replace(/^www\./, "").split(".");
  return (l.length > 2 && l[l.length - 2].length <= 3 ? l.slice(-3) : l.slice(-2)).join(".");
};
const SKIP_EXT = /\.(jpe?g|png|gif|webp|svg|pdf|docx?|xlsx?|zip|rar|mp4|mp3|ico|css|js|xml|json|ics|avif|heic)(\?|$)/i;
const SKIP_PATH = /\/(wp-json|wp-admin|wp-login|feed|cart|checkout|login|register|search|tag|author|cdn-cgi)\b|[?&](replytocom|share|print|lang=)|\/(de|it|fr|pl|cs|sk|sl|hu|nl|ru|es|sv|no|da)\//i;
const PRIORITY = /smjestaj|smje[sš]taj|accommodation|privat|apartman|apartment|villa|vila|kuca|house|sobe|rooms|room|kamp|camp|hostel|domacin|iznajmljiv|unterkunft|kontakt|contact|objekt|ponud/i;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const ASSET_RE = /\.(png|jpe?g|gif|webp|svg)$|@\d+x\b|sentry|wixpress|example\.(com|org)|domain\.(com|hr)|yourmail|email\.com$/i;

/** E-mail addresses on a page: plain text, mailto links, and the common "x [at] y" / Cloudflare-protected forms. */
export function pageEmails(html) {
  const out = new Set();
  const plain = html.replace(/&#64;|&#x40;|\s*\[\s*at\s*\]\s*|\s*\(\s*at\s*\)\s*/gi, "@").replace(/&#46;|\s*\[\s*dot\s*\]\s*/gi, ".");
  for (const m of plain.matchAll(EMAIL_RE)) {
    // a lowercase TLD run into the next word („…@gmail.comBroj”, visittrilj.com 12-06): the capital is the word's start
    const e = m[0].replace(/(\.[a-z]{2,})[A-Z][A-Za-z]*$/, "$1").toLowerCase().replace(/^[._%+-]+|[._-]+$/g, "");
    if (!ASSET_RE.test(e)) out.add(e);
  }
  // Cloudflare email protection: data-cfemail="hex"
  for (const m of html.matchAll(/data-cfemail="([0-9a-f]+)"|\/cdn-cgi\/l\/email-protection#([0-9a-f]+)/gi)) {
    const hex = m[1] ?? m[2];
    const k = parseInt(hex.slice(0, 2), 16);
    let s = "";
    for (let i = 2; i < hex.length; i += 2) s += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ k);
    if (/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(s)) out.add(s.toLowerCase());
  }
  return [...out];
}
export const pageText = (html) =>
  html.replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

async function fetchHtml(u) {
  try {
    const r = await fetch(u, { redirect: "follow", signal: AbortSignal.timeout(15000), headers: { "user-agent": UA, accept: "text/html" } });
    if (!r.ok || !/html/i.test(r.headers.get("content-type") ?? "")) return null;
    return { url: r.url, html: (await r.text()).slice(0, 1500000) };
  } catch {
    return null;
  }
}

async function crawlHost(h, town) {
  const site = siteOf(h.host);
  const start = h.start || `https://${h.host}/`;
  const seen = new Set();
  const norm = (u) => {
    try {
      const x = new URL(u);
      x.hash = "";
      // A filter / sort variant of a list (?kapacitet=2, ?mjesto=…) repeats the list: only paging and an id survive.
      for (const k of [...x.searchParams.keys()]) if (!/^(page|paged|p|pg|start|id|objekt|object)$/i.test(k)) x.searchParams.delete(k);
      if (!/^https?:$/.test(x.protocol) || siteOf(x.host) !== site) return null;
      const s = x.toString();
      return SKIP_EXT.test(x.pathname) || SKIP_PATH.test(x.pathname + x.search) ? null : s;
    } catch {
      return null;
    }
  };
  const hi = [];
  const lo = [];
  const push = (u) => {
    const n = norm(u);
    if (!n || seen.has(n)) return;
    seen.add(n);
    (PRIORITY.test(n) ? hi : lo).push(n);
  };
  push(start);
  const file = path.join(PAGES, `${h.host}.jsonl`);
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, "");
  let n = 0;
  let kept = 0;
  let fails = 0;
  while ((hi.length || lo.length) && n < MAX_PAGES && !stopped()) {
    const u = hi.shift() ?? lo.shift();
    n++;
    const p = await fetchHtml(u);
    await sleep(250);
    if (!p) {
      if (++fails >= 25 && kept === 0 && n < 40) break; // a host refusing everything
      continue;
    }
    for (const m of p.html.matchAll(/href\s*=\s*["']([^"'#][^"']*)["']/gi)) {
      try {
        push(new URL(m[1], p.url).toString());
      } catch {}
    }
    const emails = pageEmails(p.html);
    if (emails.length) {
      appendFileSync(tmp, JSON.stringify({ url: p.url, host: h.host, town, emails, text: pageText(p.html).slice(0, 20000) }) + "\n");
      kept++;
    }
  }
  renameSync(tmp, file);
  return { pages: n, kept, left: hi.length + lo.length };
}

async function main() {
  const hosts = JSON.parse(readFileSync(path.join(OUT, "hosts.json"), "utf8"));
  const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {};
  // A walk cut short (STOP, restart) with pages left and under the page cap is not done: it is walked again.
  const fresh = (host) => {
    const st = state[host];
    return !!st && Date.now() - Date.parse(st.at) < DAYS * 864e5 && (st.left === 0 || st.pages >= MAX_PAGES);
  };
  const jobs = [];
  for (const [town, list] of Object.entries(hosts)) for (const h of list) if (!jobs.some((j) => j.h.host === h.host)) jobs.push({ h, town });
  // The towns of the leads waiting for proof go first (out/prio-towns.txt, one town a line, tz-run.sh writes it).
  const PRIO = path.join(OUT, "prio-towns.txt");
  const prio = existsSync(PRIO) ? readFileSync(PRIO, "utf8").split("\n").map((t) => t.trim().toLowerCase()).filter(Boolean) : [];
  const rank = (j) => { const i = prio.indexOf(j.town.toLowerCase()); return i < 0 ? 1e9 : i; };
  const todo = jobs.filter((j) => (ONLY ? j.h.host === ONLY : !fresh(j.h.host))).sort((a, b) => rank(a) - rank(b)).slice(0, MAX_HOSTS);
  console.log(`${jobs.length} host, most bejárandó ${todo.length}`);
  let i = 0;
  await Promise.all(Array.from({ length: PAR }, async () => {
    while (i < todo.length && !stopped()) {
      const j = todo[i++];
      await guard();
      const t0 = Date.now();
      const r = await crawlHost(j.h, j.town);
      const cur = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {};
      cur[j.h.host] = { at: new Date().toISOString(), town: j.town, ...r };
      writeFileSync(STATE, JSON.stringify(cur, null, 1));
      console.log(`${new Date().toISOString()} ${j.h.host} (${j.town}) · ${r.pages} oldal · e-mailes ${r.kept} · maradt ${r.left} · ${Math.round((Date.now() - t0) / 1000)} mp`);
    }
  }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main();
