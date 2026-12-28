// Dev-box disk GC (lemez-gc) — keeps the chain's regenerable data from filling the disk, without a human.
// Cron, hourly, from the main tree (ops/lanc/crontab.txt, `# lanc:lemez-gc`):
//   23 * * * * cd /home/citoviso/citoviso && /usr/bin/flock -n /home/citoviso/.citoviso/lemez-gc.lock /usr/bin/nice -n 15 \
//     /usr/bin/ionice -c3 /usr/bin/npx tsx ops/lanc/lemez-gc.mts >> /home/citoviso/.claude/lemez-gc.log 2>&1
//
// Why (2026-12-11, Production coordinator citfbdcee94): / hit 100 % (627 MB free) and three colleagues stopped; the
// reviewer's per-lead photo downloads alone grow ~2 GB a day. A manual clean-up is a code defect: this run does it.
//
// ONLY PROVABLY DISPOSABLE, REGENERABLE DATA — every rule names the reader that refetches it:
//   esetfoto   ~/rc-briefs/egylepes-elo{,/dev}/cases/<lead8>/photos/* + the case's `ok` mark, once the whole case is
//              older than the age. fetch.py skips a case only while `ok` exists and re-downloads every missing photo, so
//              photos are never deleted without the mark (a case with `ok` but no photos would be reviewed blind by
//              run2.py). The case's JSON/text files (result-live.json read by watch-fill.sh, manifest, mocks) stay.
//              A lead in the running round's input (in.txt / set.json) is never touched. Symlinked cases (the cold
//              archive on /mnt/hdd) are not touched.
//   jegyzek    ~/rc-briefs/uj-lanc/kontakt/cache{,-dev}/jegyzek/pages/*.html — jegyzek.py's page cache; an entry older
//              than JEGYZEK_CACHE_DAYS (7) is refetched anyway, so normal mode deletes only those (zero change); the
//              hard mode deletes from 2 days (a politer-than-needed refetch, nothing lost).
//   pixabay    ~/rc-briefs/nyitokep-pixabay/apicache/*.json — stock-harvest-pixabay.mts's API cache, 24 h TTL: an
//              older entry is never read again.
//   bongeszo   Chrome HTTP/code/GPU caches (Default/Cache, Code Cache, GPUCache) of the chain's own profiles, only while
//              no process uses the profile (no live SingletonLock owner, no process naming the profile). Cookies and
//              logins are never touched.
//   naplo      a *.log over the size limit under ~/rc-briefs (depth ≤ 4) or ~/.claude: the whole file is kept gzipped
//              as <log>.1.gz (replacing the previous one), the file keeps its last 5 MB in place (appending writers go on).
//   archiv     a closed contact-run directory (~/rc-briefs/uj-lanc/kontakt/out/{jegyzek-<CC>-,tomeges-,run[-x]-}<ts>,
//              written only by its own run; the state lives in the *-done.txt files) whose newest file is older than the
//              age (7 days, hard 2) MOVES to the cold disk (/mnt/hdd/citoviso/rc-briefs-data/<same relative path>) and a
//              symlink stays in its place, so every reader (valaszt.mjs --backfill) still finds it. Copy → verify size →
//              delete; only while the cold disk keeps ≥ 20 GB free. Nothing is deleted. (2026-12-26: 4.5 GB left on /,
//              these run dirs held ~4 GB.) The same move takes a discovery re-walk directory
//              (~/rc-briefs/uj-lanc/felderito/out{,/most}/<area>-ujra-<YYYYMMDDHH>): 2026-12-28 300 of them held 3.4 GB
//              and / was down to 4.8 GB again.
// Never touched: state files, result JSON, run directories (other than the archive move above), the discovery's raw walk files (read back by elesit.py,
// galeria_potlas.py, kartya_potlas.py), the worktrees (~/wt: the RC watchdog), the transcripts.
//
// Levels by the free space of the filesystem a rule's data lives on: ≥ 15 GB normal (2 days), < 15 GB hard (1 day,
// lower log limit), < 5 GB also an alarm: the state file ~/.citoviso/lemez-gc.json is read by the stall guard
// (ops/lanc/allas-or.mts → allasOr.decideDisk), which types one line into the coordinator's idle pane.
// Output: ONE line per run (what, how much). STOP: ~/rc-briefs/uj-lanc/STOP-lemez-gc.
// Flags: --dry (measure and print what would go; nothing deleted, no state written) · --selftest (temp tree, asserts).

import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import {
  accessSync, chmodSync, constants as fsConstants, closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readlinkSync, readSync,
  renameSync, rmSync, statfsSync, statSync, truncateSync, unlinkSync, utimesSync, writeFileSync, writeSync, type Stats,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { createGzip } from "node:zlib";
import { createReadStream, createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const DAY = 86400_000;
export const HARD_FREE = 15 * GB;
export const ALARM_FREE = 5 * GB;
const LOG_KEEP_TAIL = 5 * MB;

export type Level = "normal" | "kemeny" | "riaszt";
export const levelOf = (free: number): Level => (free < ALARM_FREE ? "riaszt" : free < HARD_FREE ? "kemeny" : "normal");
const hard = (l: Level) => l !== "normal";

export interface Paths {
  readonly home: string;
  readonly cases: readonly string[]; // case roots; their parent holds in.txt / set.json of the running round
  readonly jegyzek: readonly string[];
  readonly pixabay: readonly string[];
  readonly profiles: readonly string[]; // Chrome user-data dirs (globs resolved by the caller)
  readonly logRoots: readonly { readonly dir: string; readonly depth: number }[];
  readonly archive: readonly { readonly dir: string; readonly re: RegExp }[]; // closed run dirs → cold disk
  readonly hot: string; // the tree the archive mirrors (relative paths are kept under `cold`)
  readonly cold: string;
  readonly stop: string;
  readonly state: string;
}

export function defaultPaths(home: string): Paths {
  const rb = join(home, "rc-briefs");
  const uj = join(rb, "uj-lanc");
  const ls = (dir: string, re: RegExp) => (existsSync(dir) ? readdirSync(dir).filter((x) => re.test(x)).map((x) => join(dir, x)) : []);
  return {
    home,
    cases: [join(rb, "egylepes-elo", "cases"), join(rb, "egylepes-elo", "dev", "cases")],
    jegyzek: [join(uj, "kontakt", "cache", "jegyzek", "pages"), join(uj, "kontakt", "cache-dev", "jegyzek", "pages")],
    pixabay: [join(rb, "nyitokep-pixabay", "apicache")],
    profiles: [
      ...ls(join(uj, "honlapcheck", "kereso"), /^profile-/),
      ...ls(join(home, ".cache"), /^(maps-galeria-profile(-[a-z0-9]+)?|email-google-profile)$/),
    ],
    logRoots: [{ dir: rb, depth: 4 }, { dir: join(home, ".claude"), depth: 1 }],
    archive: [
      { dir: join(uj, "kontakt", "out"), re: RUN_DIR_RE },
      { dir: join(uj, "felderito", "out"), re: REWALK_DIR_RE },
      { dir: join(uj, "felderito", "out", "most"), re: REWALK_DIR_RE },
    ],
    hot: rb,
    cold: "/mnt/hdd/citoviso/rc-briefs-data",
    stop: join(uj, "STOP-lemez-gc"),
    state: join(home, ".citoviso", "lemez-gc.json"),
  };
}

export const RUN_DIR_RE = /^(jegyzek-[A-Z]{2}|tomeges|run(-[a-z]+)?)-\d{8}(-\d{4,6})?$/;
/** A discovery re-walk of one area (<area>-ujra-<YYYYMMDDHH>): written once by its own run, later only read. */
export const REWALK_DIR_RE = /^[a-z0-9-]+-ujra-\d{10}$/;
export const COLD_MIN_FREE = 20 * GB;

export const freeOf = (p: string): number => {
  const s = statfsSync(p);
  return Number(s.bavail) * Number(s.bsize);
};
/** The nearest existing ancestor (a rule root may be missing; its filesystem is still the parent's). */
const existing = (p: string): string => (existsSync(p) ? p : p === dirname(p) ? p : existing(dirname(p)));
const used = (p: string): number => {
  try { return lstatSync(p).blocks * 512; } catch { return 0; }
};

export interface Tally { files: number; bytes: number; skipped: number; note?: string }
const tally = (): Tally => ({ files: 0, bytes: 0, skipped: 0 });

interface Ctx { readonly now: number; readonly dry: boolean; readonly levelAt: (p: string) => Level }

/** Delete one file (dry: count only). */
function drop(t: Tally, f: string, dry: boolean): void {
  const b = used(f);
  if (!dry) { try { unlinkSync(f); } catch { return; } }
  t.files++; t.bytes += b;
}

// ── esetfoto ────────────────────────────────────────────────────────────────────────────
/** The lead8s of the running round (kor.sh writes in.txt / set.json into the case root's parent before it fetches). */
export function roundLeads(caseRoot: string): Set<string> {
  const out = new Set<string>();
  for (const f of ["in.txt", "set.json", "ok.txt", "klok-kor.txt", "kl-kor.txt"]) {
    const p = join(dirname(caseRoot), f);
    if (!existsSync(p)) continue;
    for (const m of readFileSync(p, "utf8").matchAll(/\b([0-9a-f]{8})-[0-9a-f]{4}-/g)) out.add(m[1]);
  }
  return out;
}

/** Newest mtime of the case dir, its files and its photos (ms). */
function caseNewest(d: string): number {
  let n = statSync(d).mtimeMs;
  for (const sub of [d, join(d, "photos")]) {
    if (!existsSync(sub)) continue;
    n = Math.max(n, statSync(sub).mtimeMs);
    for (const f of readdirSync(sub)) {
      try { n = Math.max(n, lstatSync(join(sub, f)).mtimeMs); } catch { /* vanished */ }
    }
  }
  return n;
}

export function gcCases(root: string, ctx: Ctx, t: Tally): void {
  if (!existsSync(root) || lstatSync(root).isSymbolicLink()) return;
  const age = (hard(ctx.levelAt(root)) ? 1 : 2) * DAY;
  let busy = roundLeads(root);
  let n = 0;
  for (const id of readdirSync(root)) {
    const d = join(root, id);
    let st;
    try { st = lstatSync(d); } catch { continue; }
    if (st.isSymbolicLink() || !st.isDirectory()) continue; // the cold archive on /mnt/hdd: not ours
    const photos = join(d, "photos");
    const pf = existsSync(photos) ? readdirSync(photos) : [];
    const ok = join(d, "ok");
    if (!pf.length && !existsSync(ok)) continue; // already cleaned
    if (ctx.now - caseNewest(d) < age) continue;
    if (++n % 100 === 0) busy = roundLeads(root); // a round may have started meanwhile
    if (busy.has(id.slice(0, 8))) { t.skipped++; continue; }
    // the mark first: from here on a new round re-downloads the photos instead of reviewing without them
    if (existsSync(ok)) drop(t, ok, ctx.dry);
    for (const f of pf) {
      const p = join(photos, f);
      if (lstatSync(p).isFile()) drop(t, p, ctx.dry);
    }
  }
}

// ── jegyzek / pixabay: TTL caches ───────────────────────────────────────────────────────
export function gcFlat(dir: string, ext: RegExp, ageDays: number, ctx: Ctx, t: Tally): void {
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) {
    if (!ext.test(f)) continue;
    const p = join(dir, f);
    let st;
    try { st = lstatSync(p); } catch { continue; }
    if (st.isFile() && ctx.now - st.mtimeMs >= ageDays * DAY) drop(t, p, ctx.dry);
  }
}

// ── bongeszo ────────────────────────────────────────────────────────────────────────────
const pidAlive = (pid: number): boolean => {
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; }
};
/** Is a Chrome profile in use? A live SingletonLock owner, or any process whose command line names the profile. */
export function profileInUse(profile: string, cmdlines: readonly string[]): boolean {
  const lock = join(profile, "SingletonLock");
  try {
    const target = readlinkSync(lock); // "<host>-<pid>"
    const pid = Number(target.split("-").pop());
    if (pid > 0 && pidAlive(pid)) return true;
  } catch { /* no lock */ }
  return cmdlines.some((c) => c.includes(profile));
}
function cmdlines(): string[] {
  const out: string[] = [];
  for (const p of readdirSync("/proc")) {
    if (!/^\d+$/.test(p)) continue;
    try { out.push(readFileSync(`/proc/${p}/cmdline`, "utf8").replace(/\0/g, " ")); } catch { /* gone */ }
  }
  return out;
}
function walkFiles(dir: string, fn: (p: string, st: Stats) => void): void {
  let es: string[];
  try { es = readdirSync(dir); } catch { return; }
  for (const e of es) {
    const p = join(dir, e);
    let st;
    try { st = lstatSync(p); } catch { continue; }
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) walkFiles(p, fn);
    else if (st.isFile()) fn(p, st);
  }
}
export function gcProfile(profile: string, procs: readonly string[], ctx: Ctx, t: Tally): void {
  if (!existsSync(profile)) return;
  if (profileInUse(profile, procs)) { t.skipped++; return; }
  const age = (hard(ctx.levelAt(profile)) ? 1 : 2) * DAY;
  for (const c of ["Cache", "Code Cache", "GPUCache"]) {
    walkFiles(join(profile, "Default", c), (p, st) => {
      if (ctx.now - st.mtimeMs >= age) drop(t, p, ctx.dry);
    });
  }
}

// ── archiv ──────────────────────────────────────────────────────────────────────────────
/** Newest mtime and total allocated bytes of a directory tree (symlinks not followed). */
function treeStat(d: string): { newest: number; bytes: number; files: number } {
  let newest = lstatSync(d).mtimeMs, bytes = 0, files = 0;
  const walk = (dir: string) => {
    for (const e of readdirSync(dir)) {
      const p = join(dir, e);
      let st;
      try { st = lstatSync(p); } catch { continue; }
      newest = Math.max(newest, st.mtimeMs);
      if (st.isDirectory()) walk(p);
      else { bytes += st.blocks * 512; files++; }
    }
  };
  walk(d);
  return { newest, bytes, files };
}
const apparent = (d: string): number => Number(execFileSync("du", ["-sb", "--apparent-size", d], { encoding: "utf8" }).split("\t")[0]);
export function archiveRuns(P: Paths, ctx: Ctx, t: Tally, coldFree: (p: string) => number): void {
  for (const { dir, re } of P.archive) {
    if (!existsSync(dir) || !dir.startsWith(P.hot + "/")) continue;
    const age = (hard(ctx.levelAt(dir)) ? 2 : 7) * DAY;
    for (const e of readdirSync(dir).sort()) {
      if (!re.test(e)) continue;
      const src = join(dir, e);
      const st = lstatSync(src);
      if (st.isSymbolicLink() || !st.isDirectory()) continue;
      const ts = treeStat(src);
      if (ctx.now - ts.newest < age) continue;
      const dst = join(P.cold, src.slice(P.hot.length + 1));
      if (!existsSync(existing(P.cold)) || coldFree(existing(P.cold)) - ts.bytes < COLD_MIN_FREE) { t.skipped++; t.note = "hideg lemez kevés"; return; }
      if (existsSync(dst)) { t.skipped++; continue; }
      if (ctx.dry) { t.files += ts.files; t.bytes += ts.bytes; continue; }
      const tmp = `${dst}.tmp-lemez-gc`;
      rmSync(tmp, { recursive: true, force: true });
      mkdirSync(dirname(dst), { recursive: true });
      try {
        execFileSync("cp", ["-a", src, tmp]);
        if (apparent(tmp) !== apparent(src)) throw new Error("méret-eltérés a másolat után");
        renameSync(tmp, dst);
      } catch (err) {
        rmSync(tmp, { recursive: true, force: true });
        console.log(`archiv: kihagyva ${src} — ${(err as Error).message}`);
        t.skipped++; continue;
      }
      // swap: the hot dir becomes a symlink to the cold copy (rename first, so a reader never sees a gap without data)
      const old = `${src}.old-lemez-gc`;
      renameSync(src, old);
      execFileSync("ln", ["-s", dst, src]);
      rmSync(old, { recursive: true, force: true });
      t.files += ts.files; t.bytes += ts.bytes;
    }
  }
}

// ── naplo ───────────────────────────────────────────────────────────────────────────────
const SKIP_DIRS = new Set(["cases", "cache", "cache-dev", "apicache", "node_modules", "photos", "__pycache__", ".git"]);
export function bigLogs(root: string, depth: number, limit: number): string[] {
  const out: string[] = [];
  const walk = (dir: string, d: number) => {
    let es: string[];
    try { es = readdirSync(dir); } catch { return; }
    for (const e of es) {
      const p = join(dir, e);
      let st;
      try { st = lstatSync(p); } catch { continue; }
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) {
        if (d < depth && !SKIP_DIRS.has(e) && !e.startsWith("profile")) walk(p, d + 1);
      } else if (st.isFile() && e.endsWith(".log") && st.size > limit) out.push(p);
    }
  };
  walk(root, 1);
  return out;
}
/** Rotate: the whole log gzipped to <log>.1.gz, the last LOG_KEEP_TAIL bytes stay in the file (from a line start). */
export async function rotate(f: string, ctx: Ctx, t: Tally, keepTail = LOG_KEEP_TAIL): Promise<void> {
  // a log this user cannot write (e.g. root's service log in our home) cannot be cut in place: skip it, never abort the run
  try { accessSync(f, fsConstants.W_OK); } catch { console.log(`naplo: kihagyva, nem írható: ${f}`); return; }
  const size = statSync(f).size;
  const before = used(f) + used(`${f}.1.gz`);
  if (ctx.dry) { t.files++; t.bytes += Math.max(0, size - keepTail); return; }
  const tmp = `${f}.1.gz.tmp`;
  await pipeline(createReadStream(f, { start: 0, end: size - 1 }), createGzip({ level: 6 }), createWriteStream(tmp));
  // the tail kept in place: the last LOG_KEEP_TAIL bytes of what was gzipped, cut at a line start
  const keep = Math.min(keepTail, size);
  const buf = Buffer.alloc(keep);
  const fd = openSync(f, "r");
  readSync(fd, buf, 0, keep, size - keep);
  closeSync(fd);
  const nl = keep < size ? buf.indexOf(10) : -1;
  const tail = nl >= 0 ? buf.subarray(nl + 1) : buf;
  renameSync(tmp, `${f}.1.gz`);
  // lines appended after `size` (a writer kept going) come along; then the file is replaced in place (same inode, so
  // an O_APPEND writer goes on writing into it)
  const now = statSync(f).size;
  const extra = Buffer.alloc(Math.max(0, now - size));
  if (extra.length) { const fd2 = openSync(f, "r"); readSync(fd2, extra, 0, extra.length, size); closeSync(fd2); }
  truncateSync(f, 0);
  const w = openSync(f, "a");
  writeSync(w, tail);
  if (extra.length) writeSync(w, extra);
  closeSync(w);
  t.files++;
  t.bytes += Math.max(0, before - used(f) - used(`${f}.1.gz`));
}

// ── one run ─────────────────────────────────────────────────────────────────────────────
export interface RunResult {
  readonly at: string;
  readonly dry: boolean;
  readonly filesystems: { readonly path: string; readonly free: number; readonly level: Level }[];
  readonly level: Level;
  readonly rules: Record<string, Tally>;
  readonly freed: number;
}

export interface RunOpts {
  readonly now?: number;
  readonly dry?: boolean;
  readonly free?: (p: string) => number;
  readonly procs?: string[];
  /** Free bytes on the cold disk (the archive move). */
  readonly coldFree?: (p: string) => number;
  /** Log rotation: the size limit in normal / hard mode and the tail kept in place (bytes). */
  readonly log?: { readonly normal: number; readonly hard: number; readonly keepTail: number };
}

export async function run(P: Paths, opts: RunOpts = {}): Promise<RunResult> {
  const now = opts.now ?? Date.now();
  const dry = !!opts.dry;
  const free = opts.free ?? freeOf;
  const fsCache = new Map<number, { path: string; free: number }>();
  const levelAt = (p: string): Level => {
    const e = existing(p);
    const dev = statSync(e).dev;
    if (!fsCache.has(dev)) fsCache.set(dev, { path: e, free: free(e) });
    return levelOf(fsCache.get(dev)!.free);
  };
  levelAt(P.home);
  const ctx: Ctx = { now, dry, levelAt };
  const R: Record<string, Tally> = { esetfoto: tally(), jegyzek: tally(), pixabay: tally(), bongeszo: tally(), naplo: tally(), archiv: tally() };
  for (const c of P.cases) gcCases(c, ctx, R.esetfoto);
  for (const j of P.jegyzek) gcFlat(j, /\.html$/, hard(levelAt(j)) ? 2 : 7, ctx, R.jegyzek);
  for (const x of P.pixabay) gcFlat(x, /\.json$/, 1, ctx, R.pixabay);
  const procs = opts.procs ?? cmdlines();
  const logL = opts.log ?? { normal: 200 * MB, hard: 50 * MB, keepTail: LOG_KEEP_TAIL };
  for (const p of P.profiles) gcProfile(p, procs, ctx, R.bongeszo);
  archiveRuns(P, ctx, R.archiv, opts.coldFree ?? freeOf);
  for (const { dir, depth } of P.logRoots) {
    if (!existsSync(dir)) continue;
    for (const f of bigLogs(dir, depth, hard(levelAt(dir)) ? logL.hard : logL.normal)) { try { await rotate(f, ctx, R.naplo, logL.keepTail); } catch (e) { console.log(`naplo: forgatás sikertelen, kihagyva: ${f} — ${(e as Error).message}`); } }
  }
  // free space after the run (a fresh measurement)
  const filesystems = [...fsCache.values()].map((x) => {
    const f = dry ? x.free : free(x.path);
    return { path: x.path, free: f, level: levelOf(f) };
  });
  const level: Level = filesystems.some((x) => x.level === "riaszt") ? "riaszt" : filesystems.some((x) => x.level === "kemeny") ? "kemeny" : "normal";
  const freed = Object.values(R).reduce((s, t) => s + t.bytes, 0);
  return { at: new Date(now).toISOString(), dry, filesystems, level, rules: R, freed };
}

const g = (b: number) => (b / GB).toFixed(b >= 10 * GB ? 0 : 1);
const m = (b: number) => (b >= GB ? `${g(b)}G` : `${Math.round(b / MB)}M`);
export function line(r: RunResult): string {
  const parts = Object.entries(r.rules).filter(([, t]) => t.files || t.skipped).map(([k, t]) => `${k} ${t.files} fájl ${m(t.bytes)}${t.skipped ? ` (kihagyva ${t.skipped})` : ""}`);
  const fs = r.filesystems.map((x) => `${x.path === "/" ? "/" : x.path} ${g(x.free)}G szabad`).join(", ");
  return `${r.at.slice(0, 16).replace("T", " ")} lemez-gc${r.dry ? " SZÁRAZ" : ""} [${r.level}] ${r.dry ? "felszabadítana" : "felszabadítva"} ${m(r.freed)} · ${parts.join(" · ") || "nincs teendő"} · ${fs}`;
}

// ── selftest ────────────────────────────────────────────────────────────────────────────
async function selftest(): Promise<void> {
  const H = mkdtempSync(join(tmpdir(), "lemez-gc-"));
  const P: Paths = { ...defaultPaths(H), cold: join(H, "cold"), profiles: [join(H, ".cache", "maps-galeria-profile"), join(H, ".cache", "email-google-profile")] };
  const now = Date.now();
  const old = (p: string, days: number) => { const t = (now - days * DAY) / 1000; utimesSync(p, t, t); };
  const mk = (p: string, body = "x".repeat(5000), days = 0) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, body); old(p, days); };
  const cases = P.cases[0];
  const mkCase = (id: string, days: number) => {
    const d = join(cases, id);
    mk(join(d, "photos", "p01.jpg"), undefined, days); mk(join(d, "ok"), "", days); mk(join(d, "result-live.json"), "{}", days);
    old(join(d, "photos"), days); old(d, days);
  };
  mkCase("aaaaaaaa", 3); // old → photos + ok go, result stays
  mkCase("bbbbbbbb", 0.5); // fresh → stays
  mkCase("cccccccc", 3); // old, but in the running round → stays
  writeFileSync(join(dirname(cases), "in.txt"), "cccccccc-1111-2222-3333-444444444444|x|y|Név|no_site|held\n");
  mkdirSync(join(H, "hdd", "dddddddd", "photos"), { recursive: true });
  mk(join(H, "hdd", "dddddddd", "photos", "p01.jpg"), undefined, 9);
  execFileSync("ln", ["-s", join(H, "hdd", "dddddddd"), join(cases, "dddddddd")]); // the cold archive → untouched
  mk(join(P.jegyzek[0], "a.html"), undefined, 8); mk(join(P.jegyzek[0], "b.html"), undefined, 3);
  mk(join(P.pixabay[0], "a.json"), undefined, 1.5); mk(join(P.pixabay[0], "b.json"), undefined, 0.2);
  mk(join(P.profiles[0], "Default", "Cache", "Cache_Data", "f1"), undefined, 3);
  mk(join(P.profiles[0], "Default", "Cookies"), "c", 30);
  mk(join(P.profiles[1], "Default", "Cache", "Cache_Data", "f1"), undefined, 3); // in use (named by a process) → stays
  const bigLog = join(H, "rc-briefs", "uj-lanc", "kontakt", "out", "futtato.log");
  mk(bigLog, Array.from({ length: 3000 }, (_, i) => `sor ${i} ${"y".repeat(900)}`).join("\n") + "\n"); // ~2.7 MB
  const log = { normal: 2 * MB, hard: 1 * MB, keepTail: 256 * 1024 };
  const procs = [`chrome --user-data-dir=${P.profiles[1]}`];
  const ample = () => 50 * GB;
  const out = P.archive[0].dir;
  mk(join(out, "tomeges-20261201-120000", "run-1", "aaaaaaaa.json"), "{}", 9); // closed, old → cold + symlink
  old(join(out, "tomeges-20261201-120000", "run-1"), 9); old(join(out, "tomeges-20261201-120000"), 9);
  mk(join(out, "jegyzek-HR-20261225-120000", "x.json"), "{}", 1); // fresh → stays
  mk(join(out, "tomeges-done.txt"), "id\n", 30); // state file → never
  const fout = P.archive[2].dir; // felderito/out/most
  mk(join(fout, "terulet-hr-17-maps-ujra-2026121903", "walk.jsonl"), "{}\n", 9); old(join(fout, "terulet-hr-17-maps-ujra-2026121903"), 9); // old re-walk → cold
  mk(join(fout, "terulet-hr-17-maps", "walk.jsonl"), "{}\n", 9); old(join(fout, "terulet-hr-17-maps"), 9); // the area's own dir → never
  mkdirSync(join(H, "cold"), { recursive: true });

  const dry = await run(P, { now, dry: true, free: ample, procs, log, coldFree: ample });
  assert.equal(dry.rules.esetfoto.files, 2, "dry counts photo + ok of the old case");
  assert.ok(existsSync(join(cases, "aaaaaaaa", "photos", "p01.jpg")), "dry deletes nothing");
  assert.ok(!existsSync(P.state));
  assert.equal(dry.rules.archiv.files, 2, "dry counts the old run dir and the old re-walk");
  assert.ok(!lstatSync(join(out, "tomeges-20261201-120000")).isSymbolicLink(), "dry moves nothing");

  const r = await run(P, { now, free: ample, procs, log, coldFree: ample });
  assert.ok(!existsSync(join(cases, "aaaaaaaa", "photos", "p01.jpg")) && !existsSync(join(cases, "aaaaaaaa", "ok")), "old case cleaned, mark gone");
  assert.ok(existsSync(join(cases, "aaaaaaaa", "result-live.json")), "results stay");
  assert.ok(existsSync(join(cases, "bbbbbbbb", "photos", "p01.jpg")), "fresh case stays");
  assert.ok(existsSync(join(cases, "cccccccc", "photos", "p01.jpg")) && existsSync(join(cases, "cccccccc", "ok")), "running round's case stays");
  assert.equal(r.rules.esetfoto.skipped, 1);
  assert.ok(existsSync(join(H, "hdd", "dddddddd", "photos", "p01.jpg")), "symlinked archive untouched");
  assert.ok(!existsSync(join(P.jegyzek[0], "a.html")) && existsSync(join(P.jegyzek[0], "b.html")), "jegyzek: only past the 7-day TTL in normal mode");
  assert.ok(!existsSync(join(P.pixabay[0], "a.json")) && existsSync(join(P.pixabay[0], "b.json")), "pixabay: past the 24 h TTL");
  assert.ok(!existsSync(join(P.profiles[0], "Default", "Cache", "Cache_Data", "f1")), "idle profile cache cleaned");
  assert.ok(existsSync(join(P.profiles[0], "Default", "Cookies")), "cookies never touched");
  assert.ok(existsSync(join(P.profiles[1], "Default", "Cache", "Cache_Data", "f1")), "profile in use untouched");
  assert.ok(statSync(bigLog).size <= log.keepTail && statSync(bigLog).size > 0, "log rotated, tail kept");
  assert.ok(readFileSync(bigLog, "utf8").startsWith("sor "), "tail starts at a line");
  assert.ok(existsSync(`${bigLog}.1.gz`), "rotated copy gzipped");
  assert.equal(r.level, "normal");
  const moved = join(out, "tomeges-20261201-120000");
  assert.ok(lstatSync(moved).isSymbolicLink(), "old run dir → symlink");
  assert.equal(readlinkSync(moved), join(H, "cold", "uj-lanc", "kontakt", "out", "tomeges-20261201-120000"));
  assert.equal(readFileSync(join(moved, "run-1", "aaaaaaaa.json"), "utf8"), "{}", "readable through the link");
  assert.ok(!lstatSync(join(out, "jegyzek-HR-20261225-120000")).isSymbolicLink(), "fresh run dir stays");
  assert.ok(lstatSync(join(out, "tomeges-done.txt")).isFile(), "state file stays");
  const rw = join(fout, "terulet-hr-17-maps-ujra-2026121903");
  assert.ok(lstatSync(rw).isSymbolicLink() && readFileSync(join(rw, "walk.jsonl"), "utf8") === "{}\n", "old re-walk → cold, readable");
  assert.ok(!lstatSync(join(fout, "terulet-hr-17-maps")).isSymbolicLink(), "area dir stays");
  mk(join(out, "tomeges-20261202-120000", "a.json"), "{}", 9); old(join(out, "tomeges-20261202-120000"), 9);
  const lowCold = await run(P, { now, free: ample, procs, log, coldFree: () => 10 * GB });
  assert.equal(lowCold.rules.archiv.files, 0, "cold disk under 20 GB → nothing moves");
  assert.ok(!lstatSync(join(out, "tomeges-20261202-120000")).isSymbolicLink());

  // hard mode: < 15 GB → jegyzek from 2 days, cases from 1 day; < 5 GB → riaszt
  mkCase("eeeeeeee", 1.5);
  const h = await run(P, { now, free: () => 10 * GB, procs, log, coldFree: ample });
  assert.equal(h.level, "kemeny");
  assert.ok(!existsSync(join(P.jegyzek[0], "b.html")), "hard: jegyzek from 2 days");
  assert.ok(!existsSync(join(cases, "eeeeeeee", "ok")), "hard: case from 1 day");
  assert.equal((await run(P, { now, dry: true, free: () => 4 * GB, procs, log, coldFree: ample })).level, "riaszt");
  assert.match(line(r), /lemez-gc \[normal\] felszabadítva/);
  // a log this user cannot write is skipped, the run does not abort (12-23: root's log in our home stopped every run)
  writeFileSync(bigLog, "sor x\n".repeat(Math.ceil((log.normal + 1) / 6)));
  const roSize = statSync(bigLog).size;
  chmodSync(bigLog, 0o444);
  const ro = await run(P, { now, free: ample, procs, log, coldFree: ample });
  assert.equal(statSync(bigLog).size, roSize, "read-only log left as it is");
  assert.equal(ro.level, "normal", "the run finished");
  chmodSync(bigLog, 0o644);
  rmSync(H, { recursive: true, force: true });
  console.log("lemez-gc selftest OK");
}

// ── main ────────────────────────────────────────────────────────────────────────────────
const isMain = process.argv[1] && basename(process.argv[1]).startsWith("lemez-gc");
if (isMain) {
  if (process.argv.includes("--selftest")) {
    await selftest();
  } else {
    const P = defaultPaths(process.env.HOME ?? "/home/citoviso");
    const dry = process.argv.includes("--dry");
    if (existsSync(P.stop)) {
      console.log(`${new Date().toISOString().slice(0, 16).replace("T", " ")} lemez-gc STOP (${P.stop}) — semmi`);
    } else {
      const r = await run(P, { dry });
      console.log(line(r));
      if (!dry) {
        mkdirSync(dirname(P.state), { recursive: true });
        writeFileSync(P.state, JSON.stringify({ at: r.at, level: r.level, filesystems: r.filesystems, freed: r.freed }, null, 1));
      }
    }
  }
}
