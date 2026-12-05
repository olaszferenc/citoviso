// Stall guard of the production line (allas-or) — the dev-box runner. Cron, every 30 minutes, from the main tree:
//   */30 * * * * cd /home/citoviso/citoviso && /usr/bin/npx tsx ops/lanc/allas-or.mts >> /home/citoviso/.claude/allas-or.log 2>&1
// Measures with scripts/futoszalag.mts --json on prod, READ ONLY (the script forces a read-only DB session; it is piped
// through stdin, nothing is written on the box), keeps a 6-hour history (~/.citoviso/allas-or.json) and alerts by
// typing one line into the coordinator's and the affected station owner's tmux pane (ops/lanc/allasOr.ts decides).
// The business owner is never alerted. Flags: --dry (measure + print the alerts; no state write, nothing sent).

import { execFileSync, execSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { appendHistory, COORDINATOR, decide, due, type GuardState, type Measurement, type Station } from "./allasOr.js";

const HOME = process.env.HOME ?? "/home/citoviso";
const STATE = `${HOME}/.citoviso/allas-or.json`;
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

/** The live tmux target of a session name („cit74042cf5”): the session registry entry whose cwd is ~/wt/<name>. */
function tmuxOf(name: string): string | null {
  const dir = `${HOME}/.claude/sessions`;
  if (!existsSync(dir)) return null;
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
    try {
      const s = JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) as { pid?: number; cwd?: string; tmux?: string };
      if (!s.tmux || !s.cwd || basename(s.cwd) !== name || !s.pid) continue;
      try { process.kill(s.pid, 0); } catch { continue; }
      return s.tmux.split(":")[0];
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
for (const a of alerts) {
  const text = `Őr (allas-or, ${stamp} UTC): ${a.text}. Nézd meg és indítsd el; a tulajnak ne menjen.`;
  for (const who of a.to) {
    const name = who === COORDINATOR ? COORD : who;
    const t = tmuxOf(name);
    const sent = !DRY && !!t && type(t, text);
    console.log(`${stamp} ${DRY ? "SZÁRAZ " : ""}${a.key} → ${name} (${t ?? "nincs élő panel"})${sent ? "" : " — nem ment"}: ${a.text}`);
  }
  lastAlert[a.key] = now.toISOString();
}
if (!DRY) {
  mkdirSync(dirname(STATE), { recursive: true });
  writeFileSync(STATE, JSON.stringify({ history, lastAlert }, null, 1));
}
