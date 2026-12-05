// gate-runner: land-blocking — the production line may only change together with its description (owner 2026-12-05)
//
// FUTÓSZALAG DOCTRINE GATE (ops/lanc/DOKTRINA.md, src/pipeline/registry.ts). The owner:
// „nincsen szabályszerűen rögzítve a teljes production pipeline … tök ad hoc az egész”; OSM never
// ran for HR and three HU counties were missed, and nobody noticed. This gate makes the line and
// its description move together:
//   A · every lane line of ops/lanc/crontab.txt carries a `# lanc:<id>` tag that is a dev-cron run
//       of the registry (and every dev-cron run has its line), with the same schedule and entry;
//   B · every timer in deploy/systemd/ is either a prod-timer run of the registry (same schedule,
//       its ExecStart holds the entry) or listed as NOT part of the line — a new timer must choose;
//       prod-service runs have their unit with the entry; dev-service runs have their systemd --user unit under
//       ops/lanc/ (<id>.service, ExecStart holds the entry), and every such unit is a described run;
//   C · every source has ≥ 1 country, a known measure kind, resolvable areas (a lexicon with
//       subdivisions), runners that exist, and a station that exists; every run's station exists;
//       every station has an owner; ids are unique;
//   D · the doctrine's generated tables match the registry (scripts/futoszalag-doc.mts build);
//   E · CLAUDE.md points every session to the doctrine.
// Pure text checks — no DB, no network. `--self-test` proves each rule bites on a mutated copy.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import * as REG from "../src/pipeline/registry.js";
import { laneLines } from "../src/pipeline/coverage.js";
import { DOC_PATH, withTables, renderTables } from "../src/pipeline/doc.js";

type Registry = Pick<typeof REG, "RUNS" | "SOURCES" | "STATIONS" | "NOT_PIPELINE_TIMERS">;
interface Inputs {
  reg: Registry;
  crontab: string;
  units: Record<string, string>; // file name → text (deploy/systemd)
  devUnits: Record<string, string>; // ops/lanc/**/<name>.service → text (file name, no dir)
  doc: string;
  claude: string;
  subdivisions: (cc: string) => number;
  render: () => string;
}

const KINDS = new Set(["scraper", "forras", "gallery", "timer"]);
// `~/x` and `/home/<user>/x` name the same file in a cron line
const norm = (p: string): string => p.replace(/^~\//, "").replace(/^\/home\/[^/]+\//, "");

export function check(i: Inputs): string[] {
  const err: string[] = [];
  const { RUNS, SOURCES, STATIONS, NOT_PIPELINE_TIMERS } = i.reg;
  const stationNos = new Set(STATIONS.map((s) => s.no));
  const runIds = new Set<string>();
  for (const r of RUNS) {
    if (runIds.has(r.id)) err.push(`C · kétszer szereplő futás-id: ${r.id}`);
    runIds.add(r.id);
    if (!stationNos.has(r.station)) err.push(`C · a(z) ${r.id} futás állomása (${r.station}) nincs az állomások között`);
    if (!r.owner) err.push(`C · a(z) ${r.id} futásnak nincs gazdája`);
  }
  for (const s of STATIONS) if (!s.owners.length) err.push(`C · a(z) ${s.no} ${s.name} állomásnak nincs gazdája`);

  // A · crontab ↔ dev-cron runs
  const lines = laneLines(i.crontab);
  const devRuns = new Map(RUNS.filter((r) => r.where === "dev-cron").map((r) => [r.id, r]));
  for (const [tag, line] of lines) {
    const run = devRuns.get(tag);
    if (!run) { err.push(`A · ops/lanc/crontab.txt: a(z) „${tag}” sornak nincs leírása a registry-ben (dev-cron futás ezzel az id-vel): ${line.slice(0, 80)}`); continue; }
    const sched = line.trim().split(/\s+/).slice(0, 5).join(" ");
    if (sched !== run.schedule) err.push(`A · ${tag}: a crontab ütemezése (${sched}) ≠ a leírásé (${run.schedule})`);
    if (!line.includes(run.entry) && !norm(line).includes(norm(run.entry)) && !line.includes(norm(run.entry)))
      err.push(`A · ${tag}: a crontab-sor nem a leírt belépőt hívja (${run.entry})`);
  }
  for (const id of devRuns.keys()) if (!lines.has(id)) err.push(`A · a(z) ${id} dev-cron futás le van írva, de nincs sora az ops/lanc/crontab.txt-ben`);

  // B · deploy/systemd ↔ prod runs
  const timers = Object.keys(i.units).filter((f) => f.endsWith(".timer")).map((f) => f.slice(0, -6));
  const prodTimers = new Map(RUNS.filter((r) => r.where === "prod-timer").map((r) => [r.id, r]));
  const notPipe = new Set(NOT_PIPELINE_TIMERS);
  for (const t of timers) {
    const run = prodTimers.get(t);
    if (!run && !notPipe.has(t)) { err.push(`B · deploy/systemd/${t}.timer: sem a lánc futásai, sem a „nem lánc” lista nem írja le`); continue; }
    if (run && notPipe.has(t)) err.push(`B · ${t}: egyszerre lánc-futás és „nem lánc”`);
    if (!run) continue;
    const sched = /^(?:OnCalendar|OnUnitActiveSec)=(.+)$/m.exec(i.units[`${t}.timer`]!)?.[1]?.trim();
    if (sched !== run.schedule) err.push(`B · ${t}: az időzítő ütemezése (${sched ?? "—"}) ≠ a leírásé (${run.schedule})`);
    const svc = i.units[`${t}.service`] ?? "";
    if (!svc.includes(run.entry)) err.push(`B · ${t}.service ExecStart-ja nem a leírt belépőt hívja (${run.entry})`);
  }
  for (const id of prodTimers.keys()) if (!timers.includes(id)) err.push(`B · a(z) ${id} éles időzítő le van írva, de nincs deploy/systemd/${id}.timer`);
  for (const id of notPipe) if (!timers.includes(id)) err.push(`B · a „nem lánc” listán szereplő ${id} időzítő nincs a deploy/systemd/-ben`);
  for (const r of RUNS.filter((x) => x.where === "prod-service")) {
    const svc = i.units[`${r.id}.service`];
    if (!svc) err.push(`B · a(z) ${r.id} szolgáltatás le van írva, de nincs deploy/systemd/${r.id}.service`);
    else if (!svc.includes(r.entry)) err.push(`B · ${r.id}.service ExecStart-ja nem a leírt belépőt hívja (${r.entry})`);
  }

  // B · dev-box systemd --user services (ops/lanc/**)
  const devSvc = RUNS.filter((x) => x.where === "dev-service");
  for (const r of devSvc) {
    const u = i.devUnits[`${r.id}.service`];
    if (!u) err.push(`B · a(z) ${r.id} dev-szolgáltatás le van írva, de nincs ops/lanc/…/${r.id}.service`);
    else if (!u.split("\n").some((l) => l.startsWith("ExecStart=") && l.includes(r.entry))) err.push(`B · ${r.id}.service ExecStart-ja nem a leírt belépőt hívja (${r.entry})`);
  }
  const devIds = new Set(devSvc.map((r) => r.id));
  for (const f of Object.keys(i.devUnits)) {
    const id = f.replace(/\.service$/, "");
    // a unit that only supports a described run (its tunnel, …) is named <run-id>-<part>
    if (!devIds.has(id) && ![...devIds].some((d) => id.startsWith(`${d}-`))) err.push(`B · ops/lanc/…/${f}: dev-szolgáltatás leírás nélkül (registry dev-service futás kell)`);
  }

  // C · sources
  const srcIds = new Set<string>();
  for (const s of SOURCES) {
    if (srcIds.has(s.id)) err.push(`C · kétszer szereplő forrás-id: ${s.id}`);
    srcIds.add(s.id);
    if (!stationNos.has(s.station)) err.push(`C · a(z) ${s.id} forrás állomása (${s.station}) nincs az állomások között`);
    if (!KINDS.has(s.measure.kind)) err.push(`C · a(z) ${s.id} forrás mérése ismeretlen (${s.measure.kind}) — a lefedettség nem méri`);
    if (s.measure.kind === "timer" && !prodTimers.has(s.measure.unit)) err.push(`C · a(z) ${s.id} forrás egysége (${s.measure.unit}) nem leírt éles időzítő`);
    if (!Object.keys(s.countries).length) err.push(`C · a(z) ${s.id} forrásnak nincs országa`);
    for (const [cc, c] of Object.entries(s.countries)) {
      if (!/^[A-Z]{2}$/.test(cc)) err.push(`C · ${s.id}: hibás országkód „${cc}”`);
      if (c.areas === "lexicon" && i.subdivisions(cc) === 0) err.push(`C · ${s.id} × ${cc}: „minden megye”, de a(z) ${cc} szótárában nincs megye-lista — a lefedettség üres lenne`);
      if (Array.isArray(c.areas) && !c.areas.length) err.push(`C · ${s.id} × ${cc}: üres terület-lista`);
      if (!c.live && !c.note) err.push(`C · ${s.id} × ${cc}: nem éles, de nincs megírva, miért`);
    }
    for (const r of s.runBy) if (!runIds.has(r)) err.push(`C · a(z) ${s.id} forrást futtató „${r}” nincs a futások között`);
  }

  // D · generated tables
  try {
    if (withTables(i.doc) !== i.doc) err.push(`D · ${DOC_PATH}: a generált táblák elavultak — npx tsx scripts/futoszalag-doc.mts build`);
  } catch (e) {
    err.push(`D · ${(e as Error).message}`);
  }
  // E · CLAUDE.md
  if (!i.claude.includes(DOC_PATH)) err.push(`E · a CLAUDE.md nem hivatkozik a doktrínára (${DOC_PATH})`);
  return err;
}

function liveInputs(): Inputs {
  const dir = "deploy/systemd";
  const units: Record<string, string> = {};
  for (const f of readdirSync(dir)) if (/\.(timer|service)$/.test(f)) units[f] = readFileSync(join(dir, f), "utf8");
  const devUnits: Record<string, string> = {};
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name));
      else if (e.name.endsWith(".service")) devUnits[e.name] = readFileSync(join(d, e.name), "utf8");
    }
  };
  if (existsSync("ops/lanc")) walk("ops/lanc");
  return {
    reg: REG,
    crontab: readFileSync("ops/lanc/crontab.txt", "utf8"),
    units,
    devUnits,
    doc: existsSync(DOC_PATH) ? readFileSync(DOC_PATH, "utf8") : "",
    claude: readFileSync("CLAUDE.md", "utf8"),
    subdivisions: (cc) => {
      const p = `src/countryLexicon/${cc.toLowerCase()}.json`;
      return existsSync(p) ? ((JSON.parse(readFileSync(p, "utf8")) as { subdivisions?: unknown[] }).subdivisions ?? []).length : 0;
    },
    render: renderTables,
  };
}

function selfTest(): number {
  const base = liveInputs();
  const fails: string[] = [];
  const expect = (name: string, inp: Inputs, re: RegExp): void => {
    const e = check(inp);
    if (!e.some((x) => re.test(x))) fails.push(`${name}: nem bukott (${e.length} hiba: ${e.slice(0, 2).join(" | ")})`);
  };
  const firstTag = [...laneLines(base.crontab).keys()][0]!;
  const firstLine = laneLines(base.crontab).get(firstTag)!;
  expect("leíratlan cron-sor", { ...base, crontab: `${base.crontab}\n# lanc:uj-ismeretlen\n*/5 * * * * /bin/true\n` }, /nincs leírása/);
  expect("címke nélküli cron-sor", { ...base, crontab: `${base.crontab}\n*/5 * * * * /bin/bash ~/rc-briefs/uj-lanc/x.sh\n` }, /nincs leírása/);
  expect("átírt ütem", { ...base, crontab: base.crontab.replace(firstLine, firstLine.replace(/^\S+/, "*/7")) }, /ütemezése/);
  expect("törölt cron-sor", { ...base, crontab: base.crontab.replace(`# lanc:${firstTag}\n${firstLine}`, "") }, /nincs sora/);
  expect("más belépő", { ...base, crontab: base.crontab.replace(firstLine, `${firstLine.split(/\s+/).slice(0, 5).join(" ")} /bin/true`) }, /belépőt/);
  expect("új, besorolatlan időzítő", { ...base, units: { ...base.units, "citoviso-uj.timer": "[Timer]\nOnCalendar=hourly\n", "citoviso-uj.service": "ExecStart=x" } }, /sem a lánc/);
  const t = base.reg.RUNS.find((r) => r.where === "prod-timer")!;
  expect("átírt időzítő-ütem", { ...base, units: { ...base.units, [`${t.id}.timer`]: "[Timer]\nOnCalendar=*:0/59\n" } }, /időzítő ütemezése/);
  expect("leíratlan dev-szolgáltatás", { ...base, devUnits: { ...base.devUnits, "citoviso-uj-dev.service": "ExecStart=/bin/true\n" } }, /leírás nélkül/);
  const ds = base.reg.RUNS.find((r) => r.where === "dev-service");
  if (ds) expect("dev-szolgáltatás egységfájl nélkül", { ...base, devUnits: Object.fromEntries(Object.entries(base.devUnits).filter(([k]) => k !== `${ds.id}.service`)) }, /nincs ops\/lanc/);
  expect("forrás ismeretlen futtatóval", { ...base, reg: { ...base.reg, SOURCES: [...base.reg.SOURCES, { ...base.reg.SOURCES[0]!, id: "uj", runBy: ["nincs-ilyen"] }] } }, /nincs a futások között/);
  expect("forrás szótár nélküli országgal", { ...base, reg: { ...base.reg, SOURCES: [...base.reg.SOURCES, { ...base.reg.SOURCES[0]!, id: "uj2", countries: { XX: { areas: "lexicon", live: true } } }] } }, /szótárában/);
  expect("indoklás nélküli nem-éles", { ...base, reg: { ...base.reg, SOURCES: [...base.reg.SOURCES, { ...base.reg.SOURCES[0]!, id: "uj3", countries: { HU: { areas: "country", live: false } } }] } }, /miért/);
  expect("elavult doktrína-táblák", { ...base, doc: base.doc.replace("| 1 | Felderítés |", "| 1 | Felderítés (kézzel átírva) |") }, /elavultak/);
  expect("hivatkozás nélküli CLAUDE.md", { ...base, claude: "" }, /CLAUDE\.md/);
  const live = check(base);
  if (live.length) fails.push(`a valódi állapot sem zöld: ${live.join(" | ")}`);
  if (fails.length) { console.error(`futoszalag-doctrine-check --self-test BUKOTT:\n  ${fails.join("\n  ")}`); return 1; }
  console.log("futoszalag-doctrine-check --self-test: mind a 14 szabály harap, a valódi állapot zöld");
  return 0;
}

if (process.argv.includes("--self-test")) process.exit(selfTest());
const errs = check(liveInputs());
if (errs.length) {
  console.error(`⛔ FUTÓSZALAG-DOKTRÍNA: a lánc a leírása nélkül változott (${errs.length}):\n  ${errs.join("\n  ")}\n` +
    `A lánc csak a leírásával együtt módosítható: src/pipeline/registry.ts + ops/lanc/crontab.txt + deploy/systemd/, utána\n` +
    `  npx tsx scripts/futoszalag-doc.mts build   (doktrína: ${DOC_PATH})`);
  process.exit(1);
}
console.log("futoszalag-doctrine-check: a lánc és a leírása egyezik");
