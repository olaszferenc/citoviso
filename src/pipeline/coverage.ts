// FUTÓSZALAG COVERAGE (doctrine: ops/lanc/DOKTRINA.md) — every source × country × area
// of the registry (src/pipeline/registry.ts) and every scheduled run: did it run, when last, how
// much did it bring. A cell is RED when it never ran, its last run is older than the source's
// maxAgeH, or the registry itself says it does not reach production (live: false — a known gap
// stays red until it is fixed, so nobody can forget it the way OSM-HR was forgotten).
//
// Two halves, because the line lives on two machines:
//   · measureDb()    — the prod DB (scrape runs per area, gallery stamps per country, systemd units).
//                      READ ONLY: the caller owns the session (scripts/futoszalag.mts sets
//                      default_transaction_read_only=on before the pool exists).
//   · measureLocal() — the dev machine: the cron runs' log freshness, the contact chain's
//                      source-health log, and the crontab drift against ops/lanc/crontab.txt.
// evaluate() joins whatever was measured; a half that was not measured shows as „nem mérve”, never green.

import { existsSync, readFileSync, statSync, openSync, readSync, closeSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { RUNS, SOURCES, lexiconAreaId, type CountryCell, type SourceDef } from "./registry.js";

export interface Cell {
  source: string;
  label: string;
  station: string;
  country: string;
  area: string;
  live: boolean;
  maxAgeH: number;
  note?: string;
}

export interface CellMeasure {
  lastAt: string | null;
  runs: number;
  hits: number;
  hits24h: number;
}

export interface CellVerdict extends Cell, Partial<CellMeasure> {
  measured: boolean;
  red: boolean;
  why: string;
}

/** The subdivision codes of a country, read from its lexicon file (cwd-relative: the app root on both machines). */
export function subdivisionCodes(cc: string, root = process.cwd()): string[] {
  const p = join(root, "src", "countryLexicon", `${cc.toLowerCase()}.json`);
  if (!existsSync(p)) return [];
  const lex = JSON.parse(readFileSync(p, "utf8")) as { subdivisions?: { code: string }[] };
  return (lex.subdivisions ?? []).map((s) => s.code);
}

function areasOf(cc: string, cell: CountryCell, root?: string): string[] {
  if (cell.areas === "country") return [cc];
  if (cell.areas === "lexicon") return subdivisionCodes(cc, root).map((code) => lexiconAreaId(cc, code));
  return [...cell.areas];
}

/** Every cell the registry promises: source × country × area. */
export function expectedCells(sources: readonly SourceDef[] = SOURCES, root?: string): Cell[] {
  const out: Cell[] = [];
  for (const s of sources)
    for (const [cc, cell] of Object.entries(s.countries))
      for (const area of areasOf(cc, cell, root))
        out.push({ source: s.id, label: s.label, station: s.station, country: cc, area, live: cell.live, maxAgeH: s.maxAgeH, ...(cell.note ? { note: cell.note } : {}) });
  return out;
}

export const cellKey = (source: string, country: string, area: string): string => `${source}|${country}|${area}`;

type Q = (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;

/**
 * The prod half. `q` runs one SQL text (the caller's read-only session). Returns measures keyed by cellKey,
 * plus the systemd units' last run (only where `systemctl` answers — i.e. on the box itself).
 */
export async function measureDb(q: Q): Promise<{ cells: Record<string, CellMeasure>; units: Record<string, string | null> }> {
  const cells: Record<string, CellMeasure> = {};
  const scraperKeys = [...new Set(SOURCES.flatMap((s) => (s.measure.kind === "scraper" ? [s.measure.key] : [])))];
  for (const key of scraperKeys) {
    const rows = await q(
      `select d.country, d.region,
              count(distinct r.id)::int as runs,
              max(coalesce(r.finished_at, r.heartbeat_at, r.started_at)) as last_at,
              (select count(*)::int from lead l join scrape_run r2 on r2.id = l.scrape_run_id
                 join scraper_definition d2 on d2.id = r2.scraper_definition_id
                where d2.country = d.country and d2.region = d.region and d2.sources ? $1) as hits,
              (select count(*)::int from lead l join scrape_run r2 on r2.id = l.scrape_run_id
                 join scraper_definition d2 on d2.id = r2.scraper_definition_id
                where d2.country = d.country and d2.region = d.region and d2.sources ? $1
                  and l.created_at > now() - interval '24 hours') as hits24h
         from scraper_definition d left join scrape_run r on r.scraper_definition_id = d.id
        where d.sources ? $1
        group by d.country, d.region`,
      [key],
    );
    for (const src of SOURCES.filter((s) => s.measure.kind === "scraper" && s.measure.key === key))
      for (const r of rows) {
        // a region id may carry the source as a suffix (`megye-ba:magellan`) — the area is the part before it
        const area = String(r.region).split(":")[0]!;
        const k = cellKey(src.id, String(r.country), area);
        const prev = cells[k];
        const last = r.last_at ? new Date(r.last_at as string).toISOString() : null;
        cells[k] = {
          lastAt: [prev?.lastAt ?? null, last].filter(Boolean).sort().pop() ?? null,
          runs: (prev?.runs ?? 0) + Number(r.runs),
          hits: (prev?.hits ?? 0) + Number(r.hits),
          hits24h: (prev?.hits24h ?? 0) + Number(r.hits24h),
        };
      }
  }
  if (SOURCES.some((s) => s.measure.kind === "gallery")) {
    const rows = await q(
      `select upper(coalesce(nullif(trim(l.raw->>'country'),''), d.country)) as country,
              max((l.raw->'material'->>'galleryAt')::timestamptz) as last_at,
              count(*)::int as hits,
              count(*) filter (where (l.raw->'material'->>'galleryAt')::timestamptz > now() - interval '24 hours')::int as hits24h
         from lead l join scrape_run r on r.id = l.scrape_run_id join scraper_definition d on d.id = r.scraper_definition_id
        where l.raw->'material'->>'galleryAt' is not null
        group by 1`,
    );
    for (const src of SOURCES.filter((s) => s.measure.kind === "gallery"))
      for (const r of rows)
        cells[cellKey(src.id, String(r.country), String(r.country))] = {
          lastAt: r.last_at ? new Date(r.last_at as string).toISOString() : null, runs: 0, hits: Number(r.hits), hits24h: Number(r.hits24h),
        };
  }
  // The discovery lane's scout pass (osszes.sh osm_pass → elesit.py): its places sit in scout_place under the area id, their
  // run under the area's Maps definition — counted here by the link host, merged into the source's cells (cit09f1d8f0, 12-06).
  for (const src of SOURCES) {
    const m = src.measure;
    if (m.kind !== "scraper" || !m.scoutLinkHost) continue;
    const rows = await q(
      `select region, max(created_at) as last_at,
              count(distinct date_trunc('hour', created_at))::int as runs,
              count(*) filter (where status = 'lead')::int as hits,
              count(*) filter (where status = 'lead' and created_at > now() - interval '24 hours')::int as hits24h
         from scout_place where link like $1 group by region`,
      [`https://${m.scoutLinkHost}/%`],
    );
    for (const r of rows) {
      const area = String(r.region);
      const cc = area.startsWith("megye-") ? "HU" : (/^terulet-([a-z]{2})-/.exec(area)?.[1] ?? "").toUpperCase();
      if (!cc) continue;
      const k = cellKey(src.id, cc, area);
      const prev = cells[k];
      const last = r.last_at ? new Date(r.last_at as string).toISOString() : null;
      cells[k] = {
        lastAt: [prev?.lastAt ?? null, last].filter(Boolean).sort().pop() ?? null,
        runs: (prev?.runs ?? 0) + Number(r.runs),
        hits: (prev?.hits ?? 0) + Number(r.hits),
        hits24h: (prev?.hits24h ?? 0) + Number(r.hits24h),
      };
    }
  }
  const units: Record<string, string | null> = {};
  const unitNames = [
    ...RUNS.filter((r) => r.where === "prod-timer" || r.where === "prod-service").map((r) => r.id),
    ...SOURCES.flatMap((s) => (s.measure.kind === "timer" ? [s.measure.unit] : [])),
  ];
  for (const u of [...new Set(unitNames)]) units[u] = unitLastRun(u);
  for (const src of SOURCES) {
    if (src.measure.kind !== "timer") continue;
    const at = units[src.measure.unit] ?? null;
    for (const cc of Object.keys(src.countries)) if (at) cells[cellKey(src.id, cc, cc)] = { lastAt: at, runs: 1, hits: 0, hits24h: 0 };
  }
  return { cells, units };
}

/** The last time a systemd unit ran (start of its last run), or null where systemctl does not know it / is absent. */
export function unitLastRun(unit: string): string | null {
  try {
    const out = execFileSync("systemctl", ["show", `${unit}.service`, "-p", "ExecMainStartTimestamp", "-p", "LoadState", "-p", "SubState"], {
      encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"],
    });
    if (/LoadState=not-found/.test(out)) return null;
    // a long-running service that is running right now is alive now — its start time is only its last restart
    if (/SubState=running/.test(out)) return new Date().toISOString();
    // a oneshot timer service is inactive between runs; its last start still proves the run
    const m = /ExecMainStartTimestamp=(.+)/.exec(out);
    const t = m?.[1]?.trim() ? new Date(m[1].trim()) : null;
    return t && !Number.isNaN(t.getTime()) ? t.toISOString() : null;
  } catch {
    return null;
  }
}

const expandHome = (p: string): string => (p.startsWith("~/") ? join(homedir(), p.slice(2)) : p);

/** Reads at most the last `bytes` of a file (the source-health log grows without bound). */
function tail(path: string, bytes: number): string {
  const size = statSync(path).size;
  const fd = openSync(path, "r");
  try {
    const len = Math.min(size, bytes);
    const buf = Buffer.alloc(len);
    readSync(fd, buf, 0, len, size - len);
    return buf.toString("utf8");
  } finally {
    closeSync(fd);
  }
}

export interface LocalMeasure {
  /** run id → last log write (ISO) or null when the log is missing. */
  runs: Record<string, string | null>;
  cells: Record<string, CellMeasure>;
  /** crontab drift vs ops/lanc/crontab.txt: missing = in the file, not installed; extra = installed lane line, not in the file. */
  crontab: { checked: boolean; missing: string[]; extra: string[] };
}

export const FORRAS_LOG = "~/rc-briefs/uj-lanc/forras-egeszseg.jsonl";

/** True when this machine carries the dev half of the line (the cron runs' tree). */
export const hasLocalHalf = (): boolean => existsSync(expandHome("~/rc-briefs/uj-lanc"));

/** The dev half: run-log freshness, the contact source-health log (last 72 h), crontab drift. */
export function measureLocal(repoRoot = process.cwd(), crontabText?: string): LocalMeasure {
  const runs: Record<string, string | null> = {};
  for (const r of RUNS) if (r.log) {
    const p = expandHome(r.log);
    runs[r.id] = existsSync(p) ? statSync(p).mtime.toISOString() : null;
  }
  const cells: Record<string, CellMeasure> = {};
  const logPath = expandHome(FORRAS_LOG);
  if (existsSync(logPath)) {
    const since = Date.now() / 1000 - 72 * 3600;
    const day = Date.now() / 1000 - 24 * 3600;
    const agg = new Map<string, { last: number; n: number; ok: number; ok24: number }>();
    for (const line of tail(logPath, 8 << 20).split("\n")) {
      if (!line.startsWith("{")) continue;
      let d: { t?: number; src?: string; cc?: string; kind?: string };
      try { d = JSON.parse(line); } catch { continue; }
      if (!d.t || d.t < since || !d.src || !d.cc) continue;
      const k = `${d.src}|${d.cc}`;
      const a = agg.get(k) ?? { last: 0, n: 0, ok: 0, ok24: 0 };
      a.n++;
      if (d.kind === "ok") { a.ok++; if (d.t > day) a.ok24++; a.last = Math.max(a.last, d.t); }
      agg.set(k, a);
    }
    for (const src of SOURCES) {
      if (src.measure.kind !== "forras") continue;
      const key = src.measure.key;
      for (const cc of Object.keys(src.countries)) {
        // a source key may be a prefix family (`tz` → `tz:<host>`)
        const hits = [...agg.entries()].filter(([k]) => k === `${key}|${cc}` || (k.startsWith(`${key}:`) && k.endsWith(`|${cc}`)));
        const sum = hits.reduce((s, [, a]) => ({ last: Math.max(s.last, a.last), n: s.n + a.n, ok: s.ok + a.ok, ok24: s.ok24 + a.ok24 }), { last: 0, n: 0, ok: 0, ok24: 0 });
        const cellAreas = src.countries[cc]!.areas;
        const areas = cellAreas === "country" ? [cc] : areasOf(cc, src.countries[cc]!, repoRoot);
        for (const area of areas)
          cells[cellKey(src.id, cc, area)] = { lastAt: sum.last ? new Date(sum.last * 1000).toISOString() : null, runs: sum.n, hits: sum.ok, hits24h: sum.ok24 };
      }
    }
  }
  const crontab = crontabDrift(repoRoot, crontabText);
  return { runs, cells, crontab };
}

/** The lane lines of ops/lanc/crontab.txt (comments and blanks dropped), keyed by their `# lanc:<id>` tag. */
export function laneLines(text: string): Map<string, string> {
  const out = new Map<string, string>();
  let tag: string | null = null;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\s+$/, "");
    const m = /^# lanc:([a-z0-9-]+)$/.exec(line);
    if (m) { tag = m[1]!; continue; }
    if (!line || line.startsWith("#")) continue;
    if (tag) { out.set(tag, line); tag = null; } else out.set(`(címke nélkül) ${line.slice(0, 40)}`, line);
  }
  return out;
}

/** The installed crontab against the file: every file line installed verbatim, and no lane-looking installed line missing from the file. */
export function crontabDrift(repoRoot: string, installed?: string): LocalMeasure["crontab"] {
  const file = join(repoRoot, "ops", "lanc", "crontab.txt");
  if (!existsSync(file)) return { checked: false, missing: [], extra: [] };
  let text = installed;
  if (text === undefined) {
    try { text = execFileSync("crontab", ["-l"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); } catch { return { checked: false, missing: [], extra: [] }; }
  }
  const want = laneLines(readFileSync(file, "utf8"));
  const have = text.split("\n").map((l) => l.replace(/\s+$/, "")).filter((l) => l && !l.startsWith("#"));
  const haveSet = new Set(have);
  const wantSet = new Set(want.values());
  const missing = [...want.entries()].filter(([, l]) => !haveSet.has(l)).map(([id]) => id);
  const extra = have.filter((l) => isLaneLine(l) && !wantSet.has(l)).map((l) => l.slice(0, 90));
  return { checked: true, missing, extra };
}

/** A crontab line that belongs to the production line (it must then be in ops/lanc/crontab.txt). */
export const isLaneLine = (l: string): boolean => /rc-briefs\/(uj-lanc|watch\/(pipemeter|sorba|masodik-terv|keret15|allas|szivveres))|ops\/lanc\/|contact-checked-push/.test(l);

/** Joins the measured halves into one verdict per expected cell. */
export function evaluate(cells: Cell[], db: Record<string, CellMeasure> | null, local: Record<string, CellMeasure> | null, now = Date.now()): CellVerdict[] {
  return cells.map((c) => {
    const kind = SOURCES.find((s) => s.id === c.source)!.measure.kind;
    const half = kind === "forras" ? local : db;
    if (!half) return { ...c, measured: false, red: !c.live, why: c.live ? "nem mérve ezen a gépen" : `NEM ÉLES${c.note ? ` — ${c.note}` : ""}` };
    const m = half[cellKey(c.source, c.country, c.area)];
    const base = { ...c, ...(m ?? {}), measured: true };
    if (!c.live) return { ...base, red: true, why: `NEM ÉLES${c.note ? ` — ${c.note}` : ""}` };
    if (kind === "forras" && (!m || !m.runs)) return { ...base, red: true, why: "72 órája egyszer sem hívták" };
    if (kind === "forras" && m && !m.lastAt) return { ...base, red: true, why: `72 órában ${m.runs} hívás, egy sem sikerült (blokkolva)` };
    if (!m || !m.lastAt) return { ...base, red: true, why: "soha nem futott" };
    const ageH = (now - new Date(m.lastAt).getTime()) / 3600_000;
    if (ageH > c.maxAgeH) return { ...base, red: true, why: `${Math.round(ageH)} órája nem futott (határ ${c.maxAgeH} h)` };
    return { ...base, red: false, why: "ok" };
  });
}

export interface RunVerdict { id: string; station: string; where: string; status: string; lastAt: string | null; red: boolean; why: string; owner: string }

/** Every run of the registry against its proof of life (dev log mtime / prod unit's last start). */
export function evaluateRuns(local: LocalMeasure | null, units: Record<string, string | null> | null, now = Date.now()): RunVerdict[] {
  return RUNS.map((r) => {
    const base = { id: r.id, station: r.station, where: r.where, status: r.status, owner: r.owner };
    if (r.status === "halott") return { ...base, lastAt: null, red: true, why: `HALOTT${r.note ? ` — ${r.note}` : ""}` };
    if (r.where === "manual") return { ...base, lastAt: null, red: true, why: `csak kézi futás, cron nélkül${r.note ? ` — ${r.note}` : ""}` };
    const at = r.where === "dev-cron" || r.where === "dev-service" ? (local ? local.runs[r.id] ?? null : undefined) : units ? units[r.id] ?? null : undefined;
    if (at === undefined) return { ...base, lastAt: null, red: false, why: "nem mérve ezen a gépen" };
    if (r.status === "csendes") return { ...base, lastAt: at, red: true, why: `CSENDES${r.note ? ` — ${r.note}` : ""}` };
    if (!at) return { ...base, lastAt: null, red: !!r.log || r.where !== "dev-cron", why: r.log ? "nincs napló" : "nincs életjel-forrás" };
    const ageH = (now - new Date(at).getTime()) / 3600_000;
    return ageH > r.maxSilentH
      ? { ...base, lastAt: at, red: true, why: `${ageH.toFixed(1)} órája néma (határ ${r.maxSilentH} h)` }
      : { ...base, lastAt: at, red: false, why: "ok" };
  });
}

/** The measure kind of a registry source id. */
export const kindOf = (source: string): string => SOURCES.find((s) => s.id === source)?.measure.kind ?? "?";
