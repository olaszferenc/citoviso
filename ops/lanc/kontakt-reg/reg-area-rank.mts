// REG-AREA-RANK — where to walk first, measured from the country's lodging register (src/scraper/lodgingRegister.ts;
// PT: RNAL). Coordinator 2026-12-16 (PT dev-próba: the first area was Faro's city centre, 36 leads → 1 address — the
// centre is run by companies). General rule, for every country with a register extract: the discovery order is ranked
// by the share of PERSON holders (PT: NIF 1/2/3 — not a company's NIPC 5/6/9) who publish an address, and by the number
// of SMALL lodgings; company-run town centres go to the back.
//
// Per municipality of the extract (≥ --min rows): a fixed sample (--per records, the ids ordered by sha1 — the same
// sample every run, served from the fetcher's 30-day cache on the next) is read; for each record:
//   person  = it has a holder and none of its holders is collective (adapter.collectiveHolder);
//   reach   = person AND a holder publishes an e-mail address;
// small (from the WHOLE extract, no sample) = a private-home modality (not an establishment / hostel) for ≤ 8 guests.
// estimate = small × reach share = the private, reachable small lodgings of the municipality.
// The area (the register's region = the lexicon subdivision by name) sums its municipalities' estimates; its reach share
// is the estimate-weighted mean. Ranked by reach share among areas with ≥ --area-min small lodgings, then the rest.
//
// Reads only (≤ 1 request a second, a 403 / 429 brakes the source for an hour — the run then stops and reports).
// Usage (cwd = repo root): npx tsx ops/lanc/kontakt-reg/reg-area-rank.mts [--cc PT] [--per 10] [--min 30] [--area-min 300]
//                          [--out FILE.json]   → JSON (areas + municipalities) to FILE, a table to stdout
//                          [--apply]   → the ranked area order and each area's start point into the country lexicon
//                                        (src/countryLexicon/<cc>.json: chainFelderitoDiscoveryOrder, chainFelderitoAreaStart
//                                        — src/scout/discoveryAreas.ts reads them); only after a complete run
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { countryLexicon } from "../../../src/countryLexicon.ts";
import { lodgingRegister, RegisterBlocked, RegisterFetcher, type RegisterRow } from "../../../src/scraper/lodgingRegister.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);
const CC = opt("--cc", "PT").toUpperCase();
const PER = Number(opt("--per", "10"));
const MIN = Number(opt("--min", "30"));
const AREA_MIN = Number(opt("--area-min", "300"));
const OUT = opt("--out", "");

const reg = lodgingRegister(CC);
if (!reg) {
  console.error(`nincs regiszter: ${CC}`); // i18n-exempt: operátori CLI
  process.exit(2);
}
const lex = countryLexicon(CC);
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const areaCode = new Map((lex?.subdivisions ?? []).map((s) => [fold(s.name), s.code]));

/** A private home let to few guests — not an establishment (guest house / hostel). */
export const smallLodging = (r: RegisterRow): boolean =>
  !/estabelecimento|hostel|hospedagem/i.test(r.modality) && r.guests !== null && r.guests <= 8;

const rows = reg.rows();
const byMun = new Map<string, RegisterRow[]>();
for (const r of rows) {
  if (!r.municipality) continue;
  const k = `${r.region}|${r.municipality}`;
  (byMun.get(k) ?? byMun.set(k, []).get(k)!).push(r);
}

const fetcher = new RegisterFetcher(reg);
interface Mun {
  area: string; areaCode: string | null; municipality: string; rows: number; small: number;
  sampled: number; found: number; person: number; reach: number; reachShare: number; estimate: number;
  lat: number | null; lon: number | null;
}
const muns: Mun[] = [];
let stopped = "";
const list = [...byMun].filter(([, rs]) => rs.length >= MIN).sort((a, b) => b[1].length - a[1].length);
for (const [k, rs] of list) {
  const [area, municipality] = k.split("|") as [string, string];
  const sample = [...rs].sort((a, b) => (sha(a.id) < sha(b.id) ? -1 : 1)).slice(0, PER);
  let found = 0, person = 0, reach = 0;
  for (const r of sample) {
    if (stopped) break;
    try {
      const rec = await fetcher.record(r.id);
      if (!rec.found || !rec.holders.length) continue;
      found++;
      if (rec.holders.some((h) => h.collective || reg.collectiveHolder(h.taxId))) continue;
      person++;
      if (rec.holders.some((h) => h.emails.length)) reach++;
    } catch (e) {
      if (e instanceof RegisterBlocked) stopped = String(e.message);
      else console.error(`${r.id}: ${(e as Error).message}`);
    }
  }
  if (stopped) break;
  const small = rs.filter(smallLodging);
  const share = found ? reach / found : 0;
  const pts = small.filter((r) => r.lat !== null && r.lon !== null);
  muns.push({
    area, areaCode: areaCode.get(fold(area)) ?? null, municipality, rows: rs.length, small: small.length,
    sampled: sample.length, found, person, reach, reachShare: round(share), estimate: Math.round(small.length * share),
    lat: pts.length ? round(median(pts.map((r) => r.lat!)), 4) : null,
    lon: pts.length ? round(median(pts.map((r) => r.lon!)), 4) : null,
  });
  process.stderr.write(`\r${muns.length}/${list.length} ${municipality}            `);
}
process.stderr.write("\n");

const areas = [...new Set(muns.map((m) => m.area))].map((area) => {
  const ms = muns.filter((m) => m.area === area);
  const small = sum(ms.map((m) => m.small));
  const estimate = sum(ms.map((m) => m.estimate));
  const best = [...ms].sort((a, b) => b.estimate - a.estimate || b.reachShare - a.reachShare)[0]!;
  return {
    area, code: ms[0]!.areaCode, municipalities: ms.length, small, estimate,
    reachShare: small ? round(estimate / small) : 0,
    // the walk starts here: the municipality with the most private, reachable small lodgings
    start: best.lat !== null ? { lat: best.lat, lon: best.lon, municipality: best.municipality } : null,
  };
});
areas.sort((a, b) => Number(b.small >= AREA_MIN) - Number(a.small >= AREA_MIN) || b.reachShare - a.reachShare || b.estimate - a.estimate);
muns.sort((a, b) => b.reachShare - a.reachShare || b.estimate - a.estimate);

const result = {
  cc: CC, register: reg.id, at: new Date().toISOString(), per: PER, min: MIN, areaMin: AREA_MIN, stopped: stopped || null,
  fetch: fetcher.stats, areas, municipalities: muns,
};
if (OUT) writeFileSync(OUT, JSON.stringify(result, null, 1) + "\n");
console.log(`${CC} ${reg.id}: ${muns.length} település (≥${MIN} sor, ${PER} minta), olvasás ${JSON.stringify(fetcher.stats)}${stopped ? ` · LEÁLLT: ${stopped}` : ""}`); // i18n-exempt: operátori CLI
console.log("terület                      kód  kicsi  becsült  elérhető-arány  kezdőpont"); // i18n-exempt: operátori CLI
for (const a of areas) {
  console.log(`${a.area.padEnd(28)} ${String(a.code ?? "?").padEnd(4)} ${String(a.small).padStart(6)} ${String(a.estimate).padStart(8)} ${(a.reachShare * 100).toFixed(0).padStart(10)}%     ${a.start?.municipality ?? "-"}`);
}

if (argv.includes("--apply")) {
  if (stopped) {
    console.error("--apply kihagyva: a mérés nem futott végig"); // i18n-exempt: operátori CLI
    process.exit(1);
  }
  const file = new URL(`../../../src/countryLexicon/${CC.toLowerCase()}.json`, import.meta.url);
  const lx = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  const ranked = areas.filter((a) => a.code).map((a) => a.code!);
  // the order list orders, it never selects (discoveryAreas): a subdivision with no measured area keeps its place after
  const prev = Array.isArray(lx.chainFelderitoDiscoveryOrder) ? (lx.chainFelderitoDiscoveryOrder as string[]) : [];
  lx.chainFelderitoDiscoveryOrder = [...ranked, ...prev.filter((c) => !ranked.includes(c))];
  lx.chainFelderitoAreaStart = Object.fromEntries(areas.filter((a) => a.code && a.start).map((a) => [a.code!, { lat: a.start!.lat, lon: a.start!.lon, municipality: a.start!.municipality }]));
  lx.chainFelderitoRankSource = `ops/lanc/kontakt-reg/reg-area-rank.mts ${result.at.slice(0, 10)} (${reg.id}, ${muns.length} település × ${PER} minta)`;
  writeFileSync(file, JSON.stringify(lx, null, 2) + "\n");
  console.log(`lexikon frissítve: ${file.pathname}`); // i18n-exempt: operátori CLI
}

function sha(s: string): string {
  return createHash("sha1").update(s).digest("hex");
}
function sum(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0);
}
function round(x: number, d = 3): number {
  return Math.round(x * 10 ** d) / 10 ** d;
}
function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}
