// Stall guard of the production line (allas-or) — the pure decision part. Replaces the dead watch/keret15.sh,
// allas.sh and szivveres.sh (stopped 11-05 by the owner's „Stop”; they typed into retired panes). Input: the
// scripts/futoszalag.mts --json measurements (owner of the format: cita715e15a; stable fields only: stations[].no,
// name, owner, waiting, stuck, target, belowTarget, stations[no=6].byCountry). Output: alerts for the coordinator and
// the affected station's owner — NEVER the owner of the business (station 6's „a tulaj” is not a session).

export interface Station {
  readonly no: string;
  readonly name: string;
  readonly owner?: string;
  readonly waiting: number;
  readonly stuck: number;
  /** futoszalag.mts: rows the station passed on today (resets at local midnight). */
  readonly movedOnToday?: number;
  readonly target?: number;
  readonly belowTarget?: boolean;
  readonly byCountry?: Record<string, { readonly waiting: number; readonly target?: number }>;
  /** futoszalag.mts stuckReasons: reason text → count (the supply step a reason points at is in SUPPLIERS). */
  readonly stuckReasons?: Readonly<Record<string, number>>;
}
export interface Measurement {
  readonly at: string; // ISO — when the guard ran
  readonly ok: boolean;
  readonly error?: string;
  readonly dayTarget?: number;
  readonly stations?: readonly Station[];
}
export interface GuardState {
  readonly history: readonly Measurement[];
  readonly lastAlert: Readonly<Record<string, string>>; // alert key → ISO
}
export interface Alert {
  readonly key: string;
  /** Set on a supply alert: the runner makes sure the supplier session runs (restart / wake), not only tells it. */
  readonly supplier?: Supplier;
  readonly to: readonly string[]; // session names „cit<8 hex>”; COORDINATOR is resolved by the runner
  readonly text: string;
}

export const COORDINATOR = "coordinator";
const HOUR = 3600_000;
/** The owner's page must grow within this window while it is below the day target. */
export const PAGE_STALL_MS = 2 * HOUR;
/** No alert of the same key more often than this. */
export const ALERT_EVERY_MS = HOUR;
/** History kept (enough for the stall window and the trends). */
export const KEEP_MS = 6 * HOUR;

/**
 * THE SUPPLY STEPS BEHIND A STUCK REASON (owner 2026-12-10: „egybefüggő láncnak kell lennie: ha valami akad, annak azonnal
 * triggerelnie kéne a dolgokat”). The hero gatherer died on 12-08 with an API error; 1286 plans waited for an opening
 * picture by 12-10 and the guard only typed into the dead station owners' panes („nincs élő panel — nem ment”). A reason
 * listed here is watched by itself: when it grows, the runner makes sure its supplier session is alive and working —
 * restarts it from its brief in its own tree when no live pane is there, wakes it when its pane is idle — and the
 * coordinator hears it only when the count still grows SUPPLY_EFFECT_MS after that action.
 */
export interface Supplier {
  /** Matched against the stuck reason texts of every station (substring, case-insensitive). */
  readonly reason: string;
  readonly name: string;
  /** Worktree name under ~/wt (the session registry finds the live pane by its cwd). */
  readonly tree: string;
  /** Brief under ~/rc-briefs, sent as the first prompt of a restarted session. */
  readonly brief: string;
}
export const SUPPLIERS: readonly Supplier[] = [
  { reason: "nyitóképre vár", name: "Nyitókép-utánpótlás", tree: "cit617c72bb", brief: "nyitokep-utanpotlas-20261210.md" },
  // 12-08 → 12-10 the „e-mail nélkül, 24 órája nem keresett” count sat at ~1620: flat, never growing, nobody working it
  // 12-10: the measure split it — only the rows no searcher looked at are this supplier's job; the exhausted ones („kimerült:
  // … minden kereső nézte”) drain only by a new source, so a flat count there is no stall.
  { reason: "e-mail nélkül, egyik kereső sem nézte", name: "E-mail nélküli kontakt", tree: "cit97b73b2b", brief: "email-nelkuli-20261208.md" },
  // 12-11: the evidence retry (contact-evidence-run pass 2) picked 0 rows in every run for days (a NULL rule test) and 459
  // rows waited unretried; the contact gate's owner session was archived — the retry is this station's now
  { reason: "nem igazolt, 24 órája nem próbált újra", name: "Kontakt-igazolás újrapróba", tree: "cit97b73b2b", brief: "kontakt-igazolas-ujraproba-20261211.md" },
];
/** The window a supply reason's growth is measured over, and the wait before an action's effect is judged. */
export const SUPPLY_WINDOW_MS = 2 * HOUR;
export const SUPPLY_EFFECT_MS = 2 * HOUR;

/** A reason's count summed over every station of one measurement. */
export function reasonCount(m: Measurement, reason: string): number {
  const r = reason.toLowerCase();
  let n = 0;
  for (const s of m.stations ?? []) for (const [k, v] of Object.entries(s.stuckReasons ?? {})) if (k.toLowerCase().includes(r)) n += v;
  return n;
}

/** A growth worth acting on over the supply window: at least 10 items and 3 %. */
const grewOver = (a: number, b: number): boolean => b - a >= Math.max(10, Math.ceil(a * 0.03));

/** Not draining over the window: at least SUPPLY_MIN_STUCK items wait and the count did not fall by 10 items / 3 %. */
export const SUPPLY_MIN_STUCK = 20;
const notDraining = (a: number, b: number): boolean => b >= SUPPLY_MIN_STUCK && a - b < Math.max(10, Math.ceil(a * 0.03));

/**
 * The supply alerts (pure): a listed reason that does not drain over SUPPLY_WINDOW_MS (grows, or sits flat — a flat queue is
 * as stalled as a growing one) → the runner makes sure its supplier works. A working supplier pane is left alone.
 */
export function decideSupply(history: readonly Measurement[], now: Date): Alert[] {
  const good = history.filter((m) => m.ok && m.stations);
  const last = good[good.length - 1];
  const base = good.filter((m) => Date.parse(m.at) <= now.getTime() - SUPPLY_WINDOW_MS).pop();
  if (!last || !base) return [];
  return SUPPLIERS.flatMap((sup) => {
    const a = reasonCount(base, sup.reason);
    const b = reasonCount(last, sup.reason);
    return notDraining(a, b) ? [{ key: `supply:${sup.name}`, to: [COORDINATOR], supplier: sup, text: `„${sup.reason}” 2 óra alatt ${a} → ${b}, nem fogy` }] : [];
  });
}

/**
 * The effect check of an earlier supply action: the count when the runner acted and now. Still growing SUPPLY_EFFECT_MS
 * after the action → the action did not take; the coordinator must step in (null: no action yet, too early, or it works).
 */
export function supplyNoEffect(action: { readonly at: string; readonly count: number } | undefined, now: Date, count: number): boolean {
  if (!action) return false;
  return now.getTime() - Date.parse(action.at) >= SUPPLY_EFFECT_MS && grewOver(action.count, count);
}

/**
 * Is the supplier's pane stuck rather than working? An idle pane whose last screen shows an API/connection error, or one
 * idle for over an hour while its reason grows — both are woken (the CLI sits at its prompt after a lost connection).
 */
export function paneWedged(tail: string, idleMs: number | null): boolean {
  return /API Error|Connection lost|Request timed out|overloaded/i.test(tail) || (idleMs != null && idleMs >= HOUR);
}

/** The colleague sessions named in a station's owner text („cit74042cf5 + cit97b73b2b”, „automata · cit2fe66e73”). */
export function ownerSessions(owner: string | undefined): string[] {
  return [...new Set((owner ?? "").match(/\bcit[0-9a-f]{8}\b/g) ?? [])];
}

const pageOf = (m: Measurement): number | null => {
  const s = m.stations?.find((x) => x.no === "6");
  return s ? s.waiting : null;
};

/** A real rise of a stuck count: at least 5 items and 5 %. */
const rose = (a: number, b: number): boolean => b - a >= Math.max(5, Math.ceil(a * 0.05));

/**
 * The alerts due after `latest` was appended to the history (pure; rate limit applied by `due`).
 *  (a) the page (station 6) is below the day target and has not grown over PAGE_STALL_MS → coordinator, plus the owners
 *      of the stations 2–5 whose stuck count grew in that window (the likely narrow point);
 *  (b) a station's stuck count rose in two consecutive measurements → coordinator + that station's owners;
 *  (c) the measurement itself failed twice in a row, or no good one for 90 min → coordinator (the heartbeat).
 */
export function decide(history: readonly Measurement[], now: Date): Alert[] {
  const out: Alert[] = [];
  const good = history.filter((m) => m.ok && m.stations);
  const last = history[history.length - 1];
  if (!last) return out;

  const lastGood = good[good.length - 1];
  const fails = [...history].reverse().findIndex((m) => m.ok);
  const failRun = fails === -1 ? history.length : fails;
  if (failRun >= 2 || (lastGood && now.getTime() - Date.parse(lastGood.at) > 1.5 * HOUR)) {
    out.push({ key: "measure", to: [COORDINATOR], text: `a futószalag-mérés ${failRun}× egymás után bukott (${last.error ?? "nincs jó mérés 90 perce"}) — az őr vak` });
  }
  if (!last.ok || !last.stations) return out;

  const page = pageOf(last)!;
  const target = last.dayTarget ?? 150;
  const since = now.getTime() - PAGE_STALL_MS;
  const base = good.filter((m) => Date.parse(m.at) <= since).pop();
  if (base && page < target) {
    const window = good.filter((m) => Date.parse(m.at) >= Date.parse(base.at));
    // ADR-0606 (owner 2026-12-12): a lead with a website is approved straight off the page every 2 minutes, so a page
    // that stays small is not a stall while plans keep leaving it — any rise of station 6's „tovább” between two
    // measurements of the window counts as movement (a drop is the midnight reset, never movement).
    const moved = (m: Measurement): number => m.stations?.find((x) => x.no === "6")?.movedOnToday ?? 0;
    const flowed = window.some((m, k) => k > 0 && moved(m) > moved(window[k - 1]!));
    const grew = flowed || window.some((m) => (pageOf(m) ?? 0) > (pageOf(base) ?? 0));
    if (!grew) {
      const narrow = last.stations.filter((s) => ["2", "3", "4", "5"].includes(s.no)).filter((s) => {
        const b = base.stations?.find((x) => x.no === s.no);
        return b && rose(b.stuck, s.stuck);
      });
      const cc = Object.entries(last.stations.find((s) => s.no === "6")?.byCountry ?? {}).map(([c, v]) => `${c} ${v.waiting}`).join(", ");
      out.push({
        key: "page",
        to: [COORDINATOR, ...new Set(narrow.flatMap((s) => ownerSessions(s.owner)))],
        text: `a tulaj lapja ${page} (${cc}; cél ${target}) — 2 órája nem nőtt` + (narrow.length ? `; nőtt az elakadt: ${narrow.map((s) => `${s.no} ${s.name}`).join(", ")}` : ""),
      });
    }
  }

  if (good.length >= 3) {
    const [a, b] = good.slice(-3);
    const wbase = good.filter((m) => Date.parse(m.at) <= now.getTime() - SUPPLY_WINDOW_MS).pop();
    for (const s of last.stations) {
      // Station 6 is the owner's page: its "stuck" rows are plans waiting for the owner's decision, and rows regated
      // from the old exhausted pool arrive there with their original (>24 h) queue time, so a filling page reads as a
      // growing stuck count (2026-12-09/10: 15 → 22 → 29, then 40 → 53 → 63 while the page grew 8 → 64). Nothing
      // to start there; a page that stops growing is covered by the page alert above.
      if (s.no === "6") continue;
      const sa = a.stations?.find((x) => x.no === s.no);
      const sb = b.stations?.find((x) => x.no === s.no);
      const w = wbase?.stations?.find((x) => x.no === s.no);
      const stepRise = sa && sb && rose(sa.stuck, sb.stuck) && rose(sb.stuck, s.stuck);
      // a big queue grows under the 5 % step rule (12-09: station 4 rose 598 → 1455 in two days, never alerted) → the
      // 2-hour window counts too
      const windowRise = w != null && grewOver(w.stuck, s.stuck);
      if (!stepRise && !windowRise) continue;
      out.push({
        key: `stuck:${s.no}`,
        to: [COORDINATOR, ...ownerSessions(s.owner)],
        text: stepRise
          ? `${s.no} ${s.name}: az elakadt sor két mérés óta nő (${sa!.stuck} → ${sb!.stuck} → ${s.stuck}), vár ${s.waiting}`
          : `${s.no} ${s.name}: az elakadt sor 2 óra alatt ${w!.stuck} → ${s.stuck}, vár ${s.waiting}`,
      });
    }
  }
  return [...out, ...decideSupply(history, now)];
}

/**
 * DISK (2026-12-11, Production coordinator: „< 5G → riasztás a koordinátornak az állás-őr útján”). The dev-box disk GC
 * (ops/lanc/lemez-gc.mts, hourly) writes ~/.citoviso/lemez-gc.json after every run; a filesystem still below
 * DISK_ALARM_FREE after its clean-up means the regenerable data is gone and something else fills the disk — the
 * coordinator must act (the chain's colleagues stop when the disk is full). A state older than DISK_STATE_MAX_MS is
 * a dead GC: that alerts too.
 */
export interface DiskState {
  readonly at: string;
  readonly filesystems: readonly { readonly path: string; readonly free: number }[];
}
export const DISK_ALARM_FREE = 5 * 1024 ** 3;
export const DISK_STATE_MAX_MS = 3 * HOUR;
export function decideDisk(disk: DiskState | null, now: Date): Alert[] {
  if (!disk) return [];
  if (now.getTime() - Date.parse(disk.at) > DISK_STATE_MAX_MS) {
    return [{ key: "disk-gc", to: [COORDINATOR], text: `a lemez-takarító (ops/lanc/lemez-gc.mts) ${disk.at.slice(0, 16).replace("T", " ")} UTC óta nem futott — a lemez telítődését senki nem nézi` }];
  }
  const low = disk.filesystems.filter((f) => f.free < DISK_ALARM_FREE);
  if (!low.length) return [];
  return [{
    key: "disk",
    to: [COORDINATOR],
    text: `a dev gép lemeze takarítás után is fogy: ${low.map((f) => `${f.path} ${(f.free / 1024 ** 3).toFixed(1)} GB szabad`).join(", ")} (< 5 GB) — a lánc kollégái megállnak, ha betelik; nézd meg, mi nő (du), és tedd a lemez-gc szabályai közé vagy a HDD-re`,
  }];
}

/** The rate-limit key of one alert to one recipient. */
export const alertKey = (key: string, to: string): string => `${key}>${to}`;

/** The alerts with only the recipients not alerted within ALERT_EVERY_MS for the same key (empty ones dropped). */
export function due(alerts: readonly Alert[], lastAlert: Readonly<Record<string, string>>, now: Date): Alert[] {
  const fresh = (k: string) => !lastAlert[k] || now.getTime() - Date.parse(lastAlert[k]) >= ALERT_EVERY_MS;
  return alerts.map((a) => ({ ...a, to: a.to.filter((t) => fresh(alertKey(a.key, t))) })).filter((a) => a.to.length > 0);
}

/**
 * May a line be typed into this session's pane now? Only an idle one (coordinator 2026-12-05: never into a working
 * session's prompt). The session registry's status decides (idle / busy / shell); without one, a transcript still for
 * 2 minutes counts as idle.
 */
export function paneIdle(status: string | undefined, transcriptAgeMs: number | null): boolean {
  if (status) return status === "idle";
  return transcriptAgeMs != null && transcriptAgeMs >= 2 * 60_000;
}

/** The history with `m` appended and entries older than KEEP_MS dropped. */
export function appendHistory(history: readonly Measurement[], m: Measurement, now: Date): Measurement[] {
  return [...history, m].filter((x) => now.getTime() - Date.parse(x.at) <= KEEP_MS);
}
