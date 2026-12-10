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
  readonly target?: number;
  readonly belowTarget?: boolean;
  readonly byCountry?: Record<string, { readonly waiting: number; readonly target?: number }>;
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
    const grew = window.some((m) => (pageOf(m) ?? 0) > (pageOf(base) ?? 0));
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
    for (const s of last.stations) {
      // Station 6 is the owner's page: its "stuck" rows are plans waiting for the owner's decision, and rows regated
      // from the old exhausted pool arrive there with their original (>24 h) queue time, so a filling page reads as a
      // growing stuck count (2026-12-09/10: 15 → 22 → 29, then 40 → 53 → 63 while the page grew 8 → 64). Nothing
      // to start there; a page that stops growing is covered by the page alert above.
      if (s.no === "6") continue;
      const sa = a.stations?.find((x) => x.no === s.no);
      const sb = b.stations?.find((x) => x.no === s.no);
      if (!sa || !sb || !rose(sa.stuck, sb.stuck) || !rose(sb.stuck, s.stuck)) continue;
      out.push({
        key: `stuck:${s.no}`,
        to: [COORDINATOR, ...ownerSessions(s.owner)],
        text: `${s.no} ${s.name}: az elakadt sor két mérés óta nő (${sa.stuck} → ${sb.stuck} → ${s.stuck}), vár ${s.waiting}`,
      });
    }
  }
  return out;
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
