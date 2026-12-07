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
// Two more host sources (HR-A 12-07, counties 13/15: every uncovered town with leads was "probed, no host"):
//  - OpenStreetMap (tz-osm.mjs → out/osm-tz.json): the websites OSM tags on the town's tourist board / municipality.
//    They are attested hosts, so they count like a pattern host (kept with a board mark or with lodging words), but
//    only when the page names the town (a board tags its signposts in the surrounding villages with its own site).
//  - Slug variants of a multi-word town (connectives and "na moru" dropped, Sveti → sv, first word alone): Sveti
//    Filip i Jakov → filipjakov, Biograd na Moru → biograd. Such a host is the town's only when its home names a
//    tourist board AND the town itself (a first word alone is often another place's name).
//
// Usage: node tz-hosts.mjs [--towns N] [--min-leads M] [--refresh] [--retry-empty] [--osm]
//   reads the HR towns from prod (read-only, lead counts), writes out/hosts.json { town: [hosts…] } (cached per town;
//   --refresh re-probes the towns already known, --retry-empty only those cached without a host, --osm those whose
//   OSM hosts are not cached yet).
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
const OSM = argv.includes("--osm");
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

const townKey = (t) => fold(t).replace(/[^a-z0-9]+/g, "");

/** The OSM-tagged board / municipality hosts of a town (out/osm-tz.json), by folded name. */
let osmCache = null;
export function osmHosts(town) {
  if (!osmCache) {
    osmCache = new Map();
    const f = path.join(OUT, "osm-tz.json");
    if (existsSync(f)) for (const [t, hs] of Object.entries(JSON.parse(readFileSync(f, "utf8")))) osmCache.set(townKey(t), hs);
  }
  return osmCache.get(townKey(town)) ?? [];
}

const CONNECTIVES = new Set(["i", "na", "u", "pri", "kod", "od", "moru", "mora"]);
const SAINT = new Set(["sveti", "sveta", "sveto", "sv"]);

/** Shorter names a multi-word town's board may be on: connectives dropped, Sveti → sv / dropped, first word alone. */
export function variants(town) {
  const w = fold(town).split(/[^a-z0-9]+/).filter(Boolean);
  if (w.length < 2) return [];
  const core = w.filter((x) => !CONNECTIVES.has(x));
  const v = new Set([
    core.join(" "),
    core.map((x) => (SAINT.has(x) ? "sv" : x)).join(" "),
    core.filter((x) => !SAINT.has(x)).join(" "),
    core.filter((x) => !SAINT.has(x))[0] ?? "",
  ]);
  v.delete(w.join(" "));
  return [...v].filter((x) => x.replace(/ /g, "").length >= 4);
}

/** The town's name as a page may write it: full, with Sveti as "sv", without the connective tail ("na Moru"). */
function namedOn(text, town) {
  const f = fold(town).replace(/[^a-z0-9]+/g, " ").trim();
  const forms = new Set([f, f.replace(/\bsvet[aio]\b/g, "sv"), f.replace(/\s+(na|u|pri|kod)\s.*$/, "")]);
  const flat = text.replace(/[^a-z0-9]+/g, " ");
  return [...forms].some((x) => x.length >= 4 && new RegExp(`\\b${x.replace(/ /g, "\\s+")}\\b`).test(flat));
}

async function look(h) {
  const p = (await get(`https://${h}/`)) ?? (await get(`http://${h}/`));
  if (!p) return null;
  const fin = new URL(p.url).host.replace(/^www\./, "");
  const t = fold(p.html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " "));
  return { fin, t, tb: TB_RE.test(t), start: p.url };
}

/** Verified hosts of one town (final hosts, deduplicated). */
export async function probeTown(town) {
  const found = new Map();
  // Pattern hosts and the OSM-attested ones: without a tourist-board mark only a host OF these counts (town.hr,
  // visittown.com, the board's own site in OSM …): a redirect to a business that carries the town in its name
  // (dubrovnik.com → taxiservicedubrovnik.com, 12-05) is no directory.
  const own = [...new Set([...candidates(town), ...osmHosts(town)])];
  await Promise.all(own.map(async (h) => {
    const r = await look(h);
    if (!r) return;
    // An OSM-only host must name this town on its page: OSM boards tag their signposts in the surrounding villages
    // with the board's site, so a namesake village elsewhere would inherit it (12-07: coastal Soline → visitogulin.hr).
    if (!candidates(town).includes(h) && !namedOn(r.t, town)) return;
    if (r.tb || (own.includes(r.fin) && SM_RE.test(r.t))) found.set(r.fin, { host: r.fin, tb: r.tb, start: r.start });
  }));
  // Variant hosts: a tourist board that names this very town.
  for (const v of variants(town)) {
    const extra = candidates(v).filter((h) => !own.includes(h));
    await Promise.all(extra.map(async (h) => {
      const r = await look(h);
      if (r && r.tb && namedOn(r.t, town) && !found.has(r.fin)) found.set(r.fin, { host: r.fin, tb: true, start: r.start, via: v });
    }));
  }
  return [...found.values()];
}

async function main() {
  const known = existsSync(HOSTS) ? JSON.parse(readFileSync(HOSTS, "utf8")) : {};
  if (PRUNE) {
    let gone = 0;
    for (const [town, list] of Object.entries(known)) {
      known[town] = list.filter((h) => h.tb || candidates(town).includes(h.host) || osmHosts(town).includes(h.host));
      gone += list.length - known[town].length;
    }
    writeFileSync(HOSTS, JSON.stringify(known, null, 1));
    console.log(`prune: ${gone} host kiesett`);
    return;
  }
  const rows = prodQuery(`select raw->>'city', count(*) from lead where upper(raw->>'country')='HR' and coalesce(raw->>'city','')<>''
    group by 1 having count(*) >= ${MIN_LEADS} order by 2 desc limit ${TOWNS};`).map((l) => l.split("|"));
  const todo = rows.map(([c]) => c).filter((c) => REFRESH || !(c in known) || (RETRY_EMPTY && !known[c].length)
    || (OSM && osmHosts(c).some((h) => !known[c].some((k) => k.host === h))));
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
