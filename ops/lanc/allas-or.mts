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
import { alertKey, appendHistory, COORDINATOR, decide, decideDisk, due, paneIdle, paneWedged, reasonCount, SUPPLY_EFFECT_MS, supplyNoEffect, type Alert, type DiskState, type GuardState, type Measurement, type Station, type Supplier } from "./allasOr.js";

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
      ...(typeof s.movedOnToday === "number" ? { movedOnToday: s.movedOnToday } : {}),
      ...(s.byCountry ? { byCountry: s.byCountry } : {}),
      ...(s.stuckReasons ? { stuckReasons: s.stuckReasons } : {}),
    }));
    return { at: now.toISOString(), ok: true, dayTarget: j.dayTarget, stations };
  } catch (e) {
    const msg = String((e as { stderr?: string }).stderr || (e as Error).message).trim().split("\n").pop() ?? "ismeretlen hiba";
    return { at: now.toISOString(), ok: false, error: msg.slice(0, 200) };
  }
}

interface Pane {
  readonly tmux: string;
  readonly sessionId?: string;
  readonly idle: () => boolean;
  /** How long the transcript has been still (null: unknown). */
  readonly stillMs: () => number | null;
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
      const stillMs = (): number | null => { try { return Date.now() - statSync(transcript).mtimeMs; } catch { return null; } };
      return {
        tmux: s.tmux.split(":")[0],
        sessionId: s.sessionId,
        stillMs,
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

type SupplyActions = Record<string, { at: string; count: number; what: string }>;
const state: GuardState & { actions?: SupplyActions } = (() => {
  try { return JSON.parse(readFileSync(STATE, "utf8")) as GuardState & { actions?: SupplyActions }; } catch { return { history: [], lastAlert: {} }; }
})();
const actions: SupplyActions = { ...(state.actions ?? {}) };

/** The last screen lines of a pane (empty when unreadable). */
function paneTail(target: string): string {
  try { return execFileSync("tmux", ["capture-pane", "-p", "-t", target, "-S", "-40"], { encoding: "utf8" }); } catch { return ""; }
}

/**
 * Make sure a supplier session works (owner 2026-12-10, the chain must trigger itself): no live pane in its tree → a
 * fresh session there from its brief (a notice line on top: what grew and why it was started); an idle pane that is wedged
 * (API error on screen, or still for an hour) → one line typed in; a working pane → left alone. Returns what was done.
 */
function ensureSupplier(sup: Supplier, why: string, coordSid: string | undefined): string {
  const pane = paneOf(sup.tree);
  if (pane) {
    if (!pane.idle()) return "dolgozik";
    if (!paneWedged(paneTail(pane.tmux), pane.stillMs())) return "tétlen, nem akadt el";
    if (DRY) return "SZÁRAZ: felébreszteném";
    return type(pane.tmux, `Őr (allas-or, ${stamp} UTC): ${why}. Folytasd a briefed (~/rc-briefs/${sup.brief}) szerint, és jelents a koordinátornak; a tulajnak ne menjen.`)
      ? "felébresztve" : "a felébresztés nem ment";
  }
  const brief = `${HOME}/rc-briefs/${sup.brief}`;
  if (!existsSync(brief)) return `nincs élő session, és a brief hiányzik (${brief})`;
  if (DRY) return "SZÁRAZ: újraindítanám a briefből";
  const notice = `${HOME}/rc-briefs/allas-or-restart-${sup.tree}.md`;
  writeFileSync(notice, `> Őr (allas-or, ${stamp} UTC): a sessionöd nem futott, miközben ${why}. Újraindítottalak a briefedből — folytasd, a commitolatlan munkád a fádban van.\n\n${readFileSync(brief, "utf8")}`);
  try {
    execFileSync(`${HOME}/bin/rc-new.sh`, [...(coordSid ? ["--parent", coordSid] : []), "--dir", `${HOME}/wt/${sup.tree}`, "--brief", notice, sup.name],
      { encoding: "utf8", timeout: 5 * 60_000, stdio: ["ignore", "pipe", "pipe"] });
    return "újraindítva a briefből";
  } catch (e) {
    return `az újraindítás bukott: ${String((e as { stderr?: string }).stderr || (e as Error).message).trim().split("\n").pop()}`;
  }
}
const m = measure();
const history = appendHistory(state.history, m, now);
// the dev-box disk (ops/lanc/lemez-gc.mts writes it hourly): below 5 GB after the clean-up → the coordinator
const disk = (() => {
  try { return JSON.parse(readFileSync(`${HOME}/.citoviso/lemez-gc.json`, "utf8")) as DiskState; } catch { return null; }
})();
const alerts = due([...decide(history, now), ...decideDisk(disk, now)], state.lastAlert, now);
const page = m.stations?.find((s) => s.no === "6")?.waiting;
console.log(`${stamp} mérés ${m.ok ? `ok, lap ${page}` : `BUKOTT: ${m.error}`} · riasztás ${alerts.length}`);

const lastAlert = { ...state.lastAlert };
const log = (line: string) => {
  console.log(line);
  if (!DRY) try { appendFileSync(LOG, line + "\n"); } catch { /* the log is a copy */ }
};
// supply alerts: act on the supplier first; the coordinator hears only an action that did not take
const coordSid = paneOf(COORD)?.sessionId;
const toCoord: Alert[] = [];
for (const a of alerts.filter((x) => x.supplier)) {
  const sup = a.supplier!;
  const count = m.ok ? reasonCount(m, sup.reason) : 0;
  const prev = actions[sup.name];
  if (supplyNoEffect(prev, now, count)) {
    toCoord.push({ key: `supply-noeffect:${sup.name}`, to: [COORDINATOR], text: `${sup.name}: ${prev!.at.slice(11, 16)} UTC óta (${prev!.what}) a „${sup.reason}” tovább nő ${prev!.count} → ${count} — a beavatkozás nem hatott, lépj` });
  }
  const what = ensureSupplier(sup, a.text, coordSid);
  log(`${stamp} ${a.key}: ${a.text} → ${what}`);
  // the baseline of the effect check stays the first action of a run of them (a wake every hour must not reset it)
  if (!DRY && /újraindítva|felébresztve/.test(what) && (!prev || now.getTime() - Date.parse(prev.at) >= SUPPLY_EFFECT_MS)) {
    actions[sup.name] = { at: now.toISOString(), count, what };
  }
  lastAlert[alertKey(a.key, COORDINATOR)] = now.toISOString();
}
// one pending line per recipient pane; delivered when that pane is idle. A station owner with no live pane is not
// dropped silently (12-07…12-10: every stuck:4 line went to two archived sessions) — the coordinator gets it instead.
const lines = [...alerts.filter((x) => !x.supplier), ...due(toCoord, state.lastAlert, now)];
// the coordinator named as a station owner too (12-10: stations 4, 5 and ↺ have no other live owner) gets one line, not two
// the coordinator's pane is read by the business owner too (owner 12-11: „Miért spammeled tele a sessiont?”): a station's
// growing stuck count is the station owner's line only, and the supply rule acts on its own — the coordinator gets a line
// only when it must act (a dead owner, an action that did not take, a blind guard, a page that stopped)
const quiet = (a: Alert, name: string): boolean => name === COORD && a.key.startsWith("stuck:");
for (const a of lines) for (const who of a.to) if (quiet(a, who === COORDINATOR ? COORD : who)) log(`${stamp} ${a.key} (csak napló): ${a.text}`);
const pending = lines.flatMap((a) => [...new Map(a.to.map((who) => [who === COORDINATOR ? COORD : who, who] as const))]
  .filter(([name]) => !quiet(a, name)).map(([name, who]) => ({ a, who, name })));
for (let i = 0; i < pending.length; i++) {
  const p = pending[i];
  const pane = paneOf(p.name);
  if (!pane) {
    log(`${stamp} ${p.a.key} → ${p.name}: nincs élő panel — nem ment: ${p.a.text}`);
    if (p.who !== COORDINATOR && !pending.some((q) => q.a.key === `dead:${p.name}`)) {
      const a: Alert = { key: `dead:${p.name}`, to: [COORDINATOR], text: `az állomásgazda ${p.name} nem él (${p.a.text}) — indíts gazdát, vagy vedd fel a SUPPLIERS közé` };
      if (due([a], state.lastAlert, now).length) pending.push({ a, who: COORDINATOR, name: COORD });
    }
    continue;
  }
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
  writeFileSync(STATE, JSON.stringify({ history, lastAlert, actions }, null, 1));
}
