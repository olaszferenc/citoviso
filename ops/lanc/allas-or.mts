// Stall guard of the production line (allas-or) — the dev-box runner. Cron, every 30 minutes, from the main tree:
//   */30 * * * * cd /home/citoviso/citoviso && /usr/bin/npx tsx ops/lanc/allas-or.mts >> /home/citoviso/.claude/allas-or.log 2>&1
// Measures with scripts/futoszalag.mts --json on prod, READ ONLY (the script forces a read-only DB session; it is piped
// through stdin, nothing is written on the box), keeps a 6-hour history (~/.citoviso/allas-or.json) and alerts by
// typing one line into the coordinator's and the affected station owner's tmux pane (ops/lanc/allasOr.ts decides).
// Only into an IDLE pane (paneIdle — never into a working session's prompt): a busy one is asked again every minute
// for up to 10 minutes, then left to the next run. Every alert is also written to ~/rc-briefs/allas-or.log.
// The business owner is never alerted. Flags: --dry (measure + print the alerts; no state write, nothing sent).

import { execFileSync, execSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { alertKey, appendHistory, COORDINATOR, decide, due, paneIdle, type GuardState, type Measurement, type Station } from "./allasOr.js";

const HOME = process.env.HOME ?? "/home/citoviso";
const STATE = `${HOME}/.citoviso/allas-or.json`;
const LOG = `${HOME}/rc-briefs/allas-or.log`;
/** How long a run waits for a busy pane to go idle (asked every minute). */
const WAIT_MIN = 10;
/** The coordinator's session name (its worktree is ~/wt/<name>); cit96bd8170 since 2026-12-02. */
const COORD = process.env.ALLAS_OR_COORDINATOR ?? "cit96bd8170";
const DRY = process.argv.includes("--dry");
const now = new Date();
const stamp = now.toISOString().slice(0, 16).replace("T", " ");

function measure(): Measurement {
  try {
    const out = execSync(
      `npx esbuild scripts/futoszalag.mts --format=esm --log-level=warning | sed 's#"\\.\\./src/#"./src/#g' ` +
        `| ssh -o BatchMode=yes -o ConnectTimeout=20 citoprod 'cd /opt/citoviso/app && runuser -u citoviso -- node --import tsx --input-type=module - --json'`,
      { encoding: "utf8", timeout: 15 * 60_000, maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] },
    );
    const j = JSON.parse(out) as { dayTarget?: number; stations: Station[] };
    const stations = j.stations.map((s) => ({
      no: s.no, name: s.name, owner: s.owner, waiting: s.waiting, stuck: s.stuck, target: s.target, belowTarget: s.belowTarget,
      ...(s.byCountry ? { byCountry: s.byCountry } : {}),
    }));
    return { at: now.toISOString(), ok: true, dayTarget: j.dayTarget, stations };
  } catch (e) {
    const msg = String((e as { stderr?: string }).stderr || (e as Error).message).trim().split("\n").pop() ?? "ismeretlen hiba";
    return { at: now.toISOString(), ok: false, error: msg.slice(0, 200) };
  }
}

interface Pane {
  readonly tmux: string;
  readonly idle: () => boolean;
}

/** The live pane of a session name („cit74042cf5”): the session registry entry whose cwd is ~/wt/<name>. */
function paneOf(name: string): Pane | null {
  const dir = `${HOME}/.claude/sessions`;
  if (!existsSync(dir)) return null;
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
    const file = `${dir}/${f}`;
    const read = () => JSON.parse(readFileSync(file, "utf8")) as { pid?: number; cwd?: string; tmux?: string; sessionId?: string; status?: string };
    try {
      const s = read();
      if (!s.tmux || !s.cwd || basename(s.cwd) !== name || !s.pid) continue;
      try { process.kill(s.pid, 0); } catch { continue; }
      const transcript = `${HOME}/.claude/projects/${s.cwd.replace(/[/.]/g, "-")}/${s.sessionId}.jsonl`;
      return {
        tmux: s.tmux.split(":")[0],
        idle: () => {
          let status: string | undefined;
          try { status = read().status; } catch { status = undefined; }
          let age: number | null = null;
          try { age = Date.now() - statSync(transcript).mtimeMs; } catch { age = null; }
          return paneIdle(status, age);
        },
      };
    } catch { /* a half-written entry */ }
  }
  return null;
}

function type(target: string, text: string): boolean {
  try {
    execFileSync("tmux", ["send-keys", "-t", target, "-l", text]);
    execFileSync("sleep", ["1"]);
    execFileSync("tmux", ["send-keys", "-t", target, "Enter"]);
    return true;
  } catch {
    return false;
  }
}

const state: GuardState = (() => {
  try { return JSON.parse(readFileSync(STATE, "utf8")) as GuardState; } catch { return { history: [], lastAlert: {} }; }
})();
const m = measure();
const history = appendHistory(state.history, m, now);
const alerts = due(decide(history, now), state.lastAlert, now);
const page = m.stations?.find((s) => s.no === "6")?.waiting;
console.log(`${stamp} mérés ${m.ok ? `ok, lap ${page}` : `BUKOTT: ${m.error}`} · riasztás ${alerts.length}`);

const lastAlert = { ...state.lastAlert };
const log = (line: string) => {
  console.log(line);
  if (!DRY) try { appendFileSync(LOG, line + "\n"); } catch { /* the log is a copy */ }
};
// one pending line per recipient pane; delivered when that pane is idle
const pending = alerts.flatMap((a) => a.to.map((who) => ({ a, who, name: who === COORDINATOR ? COORD : who })));
for (const p of pending) {
  const pane = paneOf(p.name);
  if (!pane) { log(`${stamp} ${p.a.key} → ${p.name}: nincs élő panel — nem ment: ${p.a.text}`); continue; }
  if (DRY) { log(`${stamp} SZÁRAZ ${p.a.key} → ${p.name} (${pane.tmux}, ${pane.idle() ? "tétlen" : "dolgozik"}): ${p.a.text}`); continue; }
  let sent = false;
  for (let i = 0; i <= WAIT_MIN && !sent; i++) {
    if (i > 0) execFileSync("sleep", ["60"]);
    if (pane.idle()) sent = type(pane.tmux, `Őr (allas-or, ${stamp} UTC): ${p.a.text}. Nézd meg és indítsd el; a tulajnak ne menjen.`);
  }
  log(`${stamp} ${p.a.key} → ${p.name} (${pane.tmux}) ${sent ? "elküldve" : `dolgozik ${WAIT_MIN} perce — a következő futás újra próbálja`}: ${p.a.text}`);
  if (sent) lastAlert[alertKey(p.a.key, p.who)] = new Date().toISOString();
}
if (!DRY) {
  mkdirSync(dirname(STATE), { recursive: true });
  writeFileSync(STATE, JSON.stringify({ history, lastAlert }, null, 1));
}
