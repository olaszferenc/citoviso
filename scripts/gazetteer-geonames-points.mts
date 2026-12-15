// HOMONYM POINTS FROM GEONAMES (2026-12-15, GR coordinator): the OSM gazetteer of a country keeps place=city|town|village
// nodes only, so a hamlet that shares its name with a far village is missing, and lodgingMatch.cityFarFromPin holds a
// sound lead as „kétes egyezés … 642 km” (measured: a Cretan Πέτρες lodging held against Πέτρες, Florina — Rethymno's
// Petrés is a GeoNames PPL, not an OSM village). This adds the GeoNames populated places (feature class P, CC BY 4.0,
// download.geonames.org/export/dump/<CC>.zip) as EXTRA POINTS of the names the gazetteer ALREADY has — never a new name,
// so "is this word a town?" (bareSettlementName, publicBodyMailbox) answers exactly as before; only "is this town near that
// point?" learns the homonyms. A point within 3 km of a known one is not added.
//
//   npx tsx scripts/gazetteer-geonames-points.mts --cc GR --geonames <dir with GR.txt> [--write]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { placeKey, haversineKm } from "../src/scraper/settlementGazetteer.js";

const arg = (k: string): string | undefined => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const cc = (arg("--cc") ?? "").toUpperCase();
const gdir = arg("--geonames");
if (!/^[A-Z]{2}$/.test(cc) || !gdir) {
  console.error("usage: --cc GR --geonames <dir> [--write]");
  process.exit(2);
}
const file = join("src", "countryLexicon", "settlements", `${cc.toLowerCase()}.json`);
const gz = JSON.parse(readFileSync(file, "utf8")) as { iso2: string; source: string; settlements: (string | number)[][] };
const MARK = " + GeoNames (CC BY 4.0) feature class P as extra points of names already listed (homonyms; no new name)";

// the known names and their points, by key; rows added by an earlier run are dropped first (idempotent)
const base = gz.settlements.filter((r) => r[0] !== "" && !String(r[0]).startsWith("⁣"));
const pts = new Map<string, { name: string; p: [number, number][] }>();
for (const row of base) {
  const k = placeKey(String(row[0]));
  if (!k) continue;
  const e = pts.get(k) ?? pts.set(k, { name: String(row[0]), p: [] }).get(k)!;
  for (let i = 1; i + 1 < row.length; i += 2) e.p.push([Number(row[i]), Number(row[i + 1])]);
}

const add = new Map<string, [number, number][]>();
for (const line of readFileSync(join(gdir, `${cc}.txt`), "utf8").split("\n")) {
  const f = line.split("\t");
  if (f.length < 9 || f[6] !== "P" || f[8] !== cc) continue;
  const at: [number, number] = [Number(f[4]), Number(f[5])];
  if (!Number.isFinite(at[0]) || !Number.isFinite(at[1])) continue;
  const names = new Set([f[1], f[2], ...(f[3] ? f[3].split(",") : [])].map((n) => n.trim()).filter(Boolean));
  const keys = new Set([...names].map(placeKey).filter((k) => k && pts.has(k)));
  for (const k of keys) {
    const e = pts.get(k)!;
    if (e.p.some((q) => haversineKm(q, at) < 3)) continue;
    e.p.push(at);
    (add.get(k) ?? add.set(k, []).get(k)!).push(at);
  }
}

// one extra row per name, its name prefixed with an invisible separator (U+2063) so a rerun can drop it; the loader keys
// it by placeKey, which drops the separator → the points join the name's own entry
const extra: (string | number)[][] = [...add].map(([k, ps]) => ["⁣" + pts.get(k)!.name, ...ps.flatMap((q) => [q[0], q[1]])]);
const nPts = extra.reduce((s, r) => s + (r.length - 1) / 2, 0);
console.log(`${cc}: ${pts.size} names · ${extra.length} names got ${nPts} extra GeoNames points`);
if (process.argv.includes("--write")) {
  const source = gz.source.includes(MARK) ? gz.source : gz.source + MARK;
  writeFileSync(file, JSON.stringify({ ...gz, source, settlements: [...base, ...extra] }, null, 0) + "\n");
  console.log(`written ${file}`);
}
