#!/usr/bin/env node
// TZ-OSM — the Croatian tourist-board and municipality websites that OpenStreetMap records, as an extra host source
// for tz-hosts.mjs (HR-A kontakt-kereső 2026-12-07). The town-name patterns (tz-<town>.hr, visit<town>.com …) miss
// the boards on other hosts: measured 12-07 in counties 13 and 15, every uncovered town with leads was "probed, no
// host" (Starigrad 374 leads → rivijera-paklenica.hr, Sali 276 → dugiotok.hr, Vodice → vodice.hr). OSM tags the
// boards themselves (name/operator "Turistička zajednica …", office=tourism, tourism=information) and the
// municipalities (admin_level 7) with their website.
//
// Each website is filed under the town it belongs to: the object's addr:city when that is a known settlement, else
// the nearest settlement of the country gazetteer (src/countryLexicon/settlements/hr.json) to the object's centre;
// a municipality relation under its own name without the "Grad"/"Općina" prefix when that is a settlement.
// tz-hosts.mjs probes these hosts with the same keep rule as its own patterns (tourist-board words, or the lodging
// words on an attested host) and writes hosts.json; tz-match already pairs a lead with the indexed towns near it.
//
// Usage: node tz-osm.mjs [--max-km K]   → out/osm-tz.json { town: [host…] } (TZ_OUT overrides out/)
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const D = path.dirname(fileURLToPath(import.meta.url));
const OUT = process.env.TZ_OUT ?? "/home/citoviso/rc-briefs/uj-lanc/kontakt-tz/out";
const argv = process.argv.slice(2);
const MAX_KM = argv.includes("--max-km") ? Number(argv[argv.indexOf("--max-km") + 1]) : 8;
const OVERPASS = process.env.OVERPASS_URL ?? "https://overpass-api.de/api/interpreter";

const fold = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();
const key = (s) => fold(s).replace(/[^a-z0-9]/g, "");

/** Social and aggregator hosts are no board's own directory. */
const NOT_OWN = /(^|\.)(facebook|instagram|twitter|x|youtube|google|booking|tripadvisor|airbnb|wikipedia|linktr)\.[a-z]+$/;

const QUERY = `[out:json][timeout:240];
area["ISO3166-1"="HR"][admin_level=2]->.h;
(
  nwr(area.h)["name"~"[Tt]uristi[čc]k[aeoi]j? zajednic"];
  nwr(area.h)["operator"~"[Tt]uristi[čc]k[aeoi]j? zajednic"];
  nwr(area.h)["office"="tourism"];
  nwr(area.h)["tourism"="information"]["website"];
  rel(area.h)["boundary"="administrative"]["admin_level"="7"]["website"];
);
out tags center;`;

async function overpass() {
  for (let i = 0, wait = 20; i < 6; i++, wait *= 2) {
    try {
      const r = await fetch(OVERPASS, {
        method: "POST",
        body: new URLSearchParams({ data: QUERY }),
        headers: { "user-agent": "citoviso-dev/1.0" },
        signal: AbortSignal.timeout(300000),
      });
      if (r.ok) return (await r.json()).elements;
      console.error(`overpass ${r.status}, újra ${wait} mp múlva`);
    } catch (e) {
      console.error(`overpass hiba (${e.message}), újra ${wait} mp múlva`);
    }
    await new Promise((res) => setTimeout(res, wait * 1000));
  }
  throw new Error("overpass: 6 próba után sem válaszolt");
}

function hostOf(u) {
  try {
    const h = new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`).host.toLowerCase().replace(/^www\./, "");
    return /\./.test(h) && !NOT_OWN.test(h) ? h : null;
  } catch {
    return null;
  }
}

function km(a, b) {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

async function main() {
  const gaz = JSON.parse(readFileSync(path.join(D, "../../../src/countryLexicon/settlements/hr.json"), "utf8")).settlements;
  const byKey = new Map();
  const pts = [];
  for (const row of gaz) {
    const name = String(row[0]);
    if (!byKey.has(key(name))) byKey.set(key(name), name);
    for (let i = 1; i + 1 < row.length; i += 2) pts.push([name, [Number(row[i]), Number(row[i + 1])]]);
  }
  const nearest = (c) => {
    let best = null, bd = Infinity;
    for (const [n, p] of pts) { const d = km(c, p); if (d < bd) { bd = d; best = n; } }
    return bd <= MAX_KM ? best : null;
  };

  const els = await overpass();
  const out = {};
  let kept = 0, noTown = 0, noSite = 0;
  for (const e of els) {
    const t = e.tags ?? {};
    const host = hostOf(t.website ?? t["contact:website"] ?? t.url ?? "");
    if (!host) { noSite++; continue; }
    let town = null;
    if (e.type === "relation" && t.admin_level === "7") town = byKey.get(key(String(t.name ?? "").replace(/^(Grad|Općina|Opcina)\s+/i, ""))) ?? null;
    if (!town && t["addr:city"]) town = byKey.get(key(t["addr:city"])) ?? null;
    const c = e.center ? [e.center.lat, e.center.lon] : e.lat != null ? [e.lat, e.lon] : null;
    if (!town && c) town = nearest(c);
    if (!town) { noTown++; continue; }
    const list = (out[town] ??= []);
    if (!list.includes(host)) { list.push(host); kept++; }
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(path.join(OUT, "osm-tz.json"), JSON.stringify(out, null, 1));
  console.log(`osm-tz: ${els.length} objektum · ${kept} host ${Object.keys(out).length} településen · webcím nélkül ${noSite} · település nélkül ${noTown}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main();
