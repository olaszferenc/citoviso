#!/usr/bin/env node
// TZ-HOSTS — the Croatian towns' tourist-board / town-portal hosts, found from common host patterns and verified by
// the home page (HR-B kontakt-kereső 2026-12-05). Most proven HR portal evidence comes off such pages (prod 12-05:
// kastela-info.hr, visitsolta.com, visithvar.hr, gradac.hr, tz-lastovo.hr …): they list the private hosts with the
// owner's address, street and town. Search engines refuse this box (Google /sorry/, DuckDuckGo captcha), so the
// hosts are guessed, not searched.
//
// A candidate is kept when it answers and either (a) its home names a tourist board, or (b) its FINAL host (after
// redirects) is itself one of the patterns and the home speaks of lodging. A redirect to any other host is dropped.
//
// Usage: node tz-hosts.mjs [--towns N] [--min-leads M] [--refresh]
//   reads the HR towns from prod (read-only, lead counts), writes out/hosts.json { town: [hosts…] } (cached per town;
//   --refresh re-probes the towns already known, --retry-empty only those cached without a host).
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const D = path.dirname(fileURLToPath(import.meta.url));
// The data (page index, state, run dirs, logs) lives OUTSIDE the repo; TZ_OUT overrides.
const OUT = process.env.TZ_OUT ?? "/home/citoviso/rc-briefs/uj-lanc/kontakt-tz/out";
mkdirSync(OUT, { recursive: true });
const HOSTS = path.join(OUT, "hosts.json");
const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(k) ? Number(argv[argv.indexOf(k) + 1]) : d);
const TOWNS = opt("--towns", 400);
const MIN_LEADS = opt("--min-leads", 10);
const REFRESH = argv.includes("--refresh");
// --retry-empty: re-probe only the towns cached with no host (after the host patterns grew)
const RETRY_EMPTY = argv.includes("--retry-empty");
// --prune: re-apply the keep rule to the cached hosts.json without probing (an entry kept by an older rule)
const PRUNE = argv.includes("--prune");
export const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

export const fold = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();

/** prod read-only query (psql -A -t), one row per line */
export function prodQuery(sqlText) {
  const out = execFileSync("ssh", ["citoprod", "cd /tmp && sudo -u citoviso psql -d citoviso -X -A -t -q -f -"], { input: sqlText, encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });
  return out.split("\n").filter((l) => l.length);
}

async function get(u) {
  try {
    const r = await fetch(u, { redirect: "follow", signal: AbortSignal.timeout(10000), headers: { "user-agent": UA, accept: "text/html" } });
    if (!r.ok || !/html/i.test(r.headers.get("content-type") ?? "html")) return null;
    return { url: r.url, html: (await r.text()).slice(0, 500000) };
  } catch {
    return null;
  }
}

/** The host patterns a Croatian town's tourist board / portal is usually on. */
export function candidates(town) {
  const k = fold(town).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const j = k.replace(/-/g, "");
  return [...new Set([
    `tz-${k}.hr`, `tz${j}.hr`, `tzg-${k}.hr`, `tzo-${k}.hr`, `tzg${j}.hr`, `tzo${j}.hr`, `tzgrada${j}.hr`, `tz${j}.com`,
    `visit${j}.hr`, `visit${j}.com`, `visit-${k}.hr`, `visit-${k}.com`, `${k}.hr`, `${j}.hr`, `${j}.com`,
    `${k}-info.hr`, `${k}-info.com`, `${j}info.hr`, `${j}-tourism.com`, `${j}tourism.com`,
    // Kvarner / Istria / Lika boards (12-07): info<town>.hr, <town>-visit.com, <town>riviera.info, <town>.info …
    `info${j}.hr`, `info${j}.com`, `${j}info.com`, `${k}-visit.com`, `${j}visit.com`, `${j}.info`, `${k}.info`,
    `${j}riviera.info`, `${j}riviera.com`, `${j}-riviera.com`, `riviera${j}.com`, `my${j}.com`, `tz${j}.info`,
  ])];
}

const TB_RE = /turisticka zajednica|turisticke zajednice|turistickoj zajednici|tourist board|tourismusverband/;
const SM_RE = /smjestaj|accommodation|privatni smjestaj|apartman|unterkunft/;

/** Verified hosts of one town (final hosts, deduplicated). */
export async function probeTown(town) {
  const key = fold(town).replace(/[^a-z0-9]+/g, "");
  const found = new Map();
  await Promise.all(candidates(town).map(async (h) => {
    const p = (await get(`https://${h}/`)) ?? (await get(`http://${h}/`));
    if (!p) return;
    const fin = new URL(p.url).host.replace(/^www\./, "");
    const t = fold(p.html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " "));
    const tb = TB_RE.test(t);
    // Without a tourist-board mark only a host OF the patterns counts (town.hr, visittown.com …): a redirect to a
    // business that carries the town in its name (dubrovnik.com → taxiservicedubrovnik.com, 12-05) is no directory.
    const pattern = candidates(town).includes(fin);
    if (tb || (pattern && SM_RE.test(t))) found.set(fin, { host: fin, tb, start: p.url });
  }));
  return [...found.values()];
}

async function main() {
  const known = existsSync(HOSTS) ? JSON.parse(readFileSync(HOSTS, "utf8")) : {};
  if (PRUNE) {
    let gone = 0;
    for (const [town, list] of Object.entries(known)) {
      known[town] = list.filter((h) => h.tb || candidates(town).includes(h.host));
      gone += list.length - known[town].length;
    }
    writeFileSync(HOSTS, JSON.stringify(known, null, 1));
    console.log(`prune: ${gone} host kiesett`);
    return;
  }
  const rows = prodQuery(`select raw->>'city', count(*) from lead where upper(raw->>'country')='HR' and coalesce(raw->>'city','')<>''
    group by 1 having count(*) >= ${MIN_LEADS} order by 2 desc limit ${TOWNS};`).map((l) => l.split("|"));
  const todo = rows.map(([c]) => c).filter((c) => REFRESH || !(c in known) || (RETRY_EMPTY && !known[c].length));
  console.log(`${rows.length} város (≥${MIN_LEADS} lead), ebből most próbálandó ${todo.length}`);
  const POOL = 4;
  let i = 0;
  await Promise.all(Array.from({ length: POOL }, async () => {
    while (i < todo.length) {
      const town = todo[i++];
      known[town] = await probeTown(town);
      console.log(`${town} → ${known[town].map((h) => h.host + (h.tb ? "*" : "")).join(", ") || "—"}`);
      writeFileSync(HOSTS, JSON.stringify(known, null, 1));
    }
  }));
  const n = Object.values(known).filter((v) => v.length).length;
  console.log(`kész: ${n}/${Object.keys(known).length} városnak van hostja`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main();
