// THE SHARED BROWSER-SEARCH QUEUE — pure rules (ADR-XXXX, brief kereso-sor-adagolas-20261204).
//
// WHY: the keyless browser search (Startpage = Google results, ADR-0463) is one IP's goodwill. Measured on the live
// server 2026-12-03/04: the portal survey got a bot check after ~250 searches, then ran on in 150-search waves every
// 70 minutes; the waves' yield went 136, 148, 5, 6, 0, 0 — the IP was being banned harder each round — and the first
// live run of the clients' weekly Google-rank measurement (ADR-0563) measured nothing ("timeout"). Each process had
// its own 3 s gap and its own 1 h cooldown; nobody saw the total.
//
// So EVERY browser search asks this queue first, and the queue's state lives in ONE database row
// (search_queue_state, locked per decision), so every process sees the same budget:
//   ① a global rate: at most `rate` searches per hour, EVENLY spaced (one slot every 3600/rate s), never a burst;
//   ② adaptive backoff: a bot check or a timeout pauses everyone (1 h → 3 h → 12 h, one level per hit) and halves
//      the rate (not below the floor); a block reported while already paused does not escalate again;
//   ③ slow regrowth: 24 h without a block → the rate grows by a quarter (up to the ceiling) and the backoff
//      level drops one step;
//   ④ priority: a waiting caller of a higher class holds every lower class back — the clients' rank check first,
//      the other callers (webSearch fallback) next, the portal survey only from what is left;
//   ⑤ measurement: per clock hour searches / results / blocks, closed into search_queue_hour; 48 h without a
//      single result → ONE house alert per dry spell.
// Everything here is a pure function of (state, now): the gate (scripts/search-queue-check.mts) drives it with a
// fake clock, no search, no database.

export type SearchPriority = "rank" | "normal" | "portal";
/** Lower = served first. */
export const PRIORITY_ORDER: Record<SearchPriority, number> = { rank: 0, normal: 1, portal: 2 };

/** What one search ended with, as the queue counts it. `timeout` counts as a block (the brief: the IP ban shows
 *  as timeouts first); `error` (a crash unrelated to the engine) is only counted. */
export type SearchOutcome = "ok" | "empty" | "blocked" | "timeout" | "error";

export interface QueueParams {
  /** Searches per hour on a fresh state. */
  readonly startRate: number;
  readonly minRate: number;
  readonly maxRate: number;
  /** The pause per backoff level (1st block, 2nd, 3rd and later). */
  readonly backoffMs: readonly number[];
  /** Block-free time after which the rate grows one step. */
  readonly cleanGrowMs: number;
  readonly growFactor: number;
  /** A waiting caller's mark holds lower classes back this long after its last poll. */
  readonly waiterTtlMs: number;
  /** No result for this long → one house alert. */
  readonly dryAlertMs: number;
}

const HOUR = 3_600_000;

/**
 * The starting values. Measured (ADR-0463, 2026-11-22 dev box; 2026-12-03/04 live): ~200 searches in ~2.5 h
 * (~80/h) and ~250 in a row both got a bot check; 150 per 70 min held twice on a fresh IP, then collapsed. The
 * survey alone needs nothing near that: 20/h is ~480 a day, ten times the weekly rank check. The ceiling stays
 * well under the measured ban zone; the floor keeps a trickle so a lifted ban is noticed.
 */
export const DEFAULT_PARAMS: QueueParams = {
  startRate: 20,
  minRate: 2,
  maxRate: 40,
  backoffMs: [1 * HOUR, 3 * HOUR, 12 * HOUR],
  cleanGrowMs: 24 * HOUR,
  growFactor: 1.25,
  waiterTtlMs: 60_000,
  dryAlertMs: 48 * HOUR,
};

export interface HourStats {
  /** Start of the clock hour (epoch ms). */
  readonly start: number;
  readonly searches: number;
  readonly ok: number;
  readonly empty: number;
  readonly blocks: number;
  readonly errors: number;
}

export interface QueueState {
  readonly rate: number;
  /** Earliest time the next slot may be granted (epoch ms). */
  readonly nextSlotAt: number;
  readonly pausedUntil: number;
  /** Backoff level: 0 = clean, n = the n-th block in a row (capped at backoffMs.length). */
  readonly level: number;
  readonly lastBlockAt: number;
  readonly lastGrowAt: number;
  readonly lastOkAt: number;
  /** When the state was created — the clean / dry clocks start here when nothing happened yet. */
  readonly sinceAt: number;
  /** The dry-spell start an alert was already sent for (0 = none). */
  readonly dryAlertedFor: number;
  /** Last poll time of a waiting caller per priority class. */
  readonly waiters: Partial<Record<SearchPriority, number>>;
  readonly hour: HourStats;
}

export function hourStart(now: number): number {
  return Math.floor(now / HOUR) * HOUR;
}

function emptyHour(now: number): HourStats {
  return { start: hourStart(now), searches: 0, ok: 0, empty: 0, blocks: 0, errors: 0 };
}

export function freshState(now: number, p: QueueParams = DEFAULT_PARAMS): QueueState {
  return {
    rate: p.startRate,
    nextSlotAt: 0,
    pausedUntil: 0,
    level: 0,
    lastBlockAt: 0,
    lastGrowAt: 0,
    lastOkAt: 0,
    sinceAt: now,
    dryAlertedFor: 0,
    waiters: {},
    hour: emptyHour(now),
  };
}

/** A state read back from the database: any missing / broken field falls back to the fresh value. */
export function normalizeState(raw: unknown, now: number, p: QueueParams = DEFAULT_PARAMS): QueueState {
  const f = freshState(now, p);
  if (!raw || typeof raw !== "object") return f;
  const r = raw as Record<string, unknown>;
  const num = (k: string, d: number): number => (typeof r[k] === "number" && Number.isFinite(r[k]) ? (r[k] as number) : d);
  const h = (r.hour && typeof r.hour === "object" ? r.hour : {}) as Record<string, unknown>;
  const hn = (k: string): number => (typeof h[k] === "number" && Number.isFinite(h[k]) ? (h[k] as number) : 0);
  const waiters: Partial<Record<SearchPriority, number>> = {};
  if (r.waiters && typeof r.waiters === "object") {
    for (const k of Object.keys(PRIORITY_ORDER) as SearchPriority[]) {
      const v = (r.waiters as Record<string, unknown>)[k];
      if (typeof v === "number" && Number.isFinite(v)) waiters[k] = v;
    }
  }
  return {
    rate: Math.min(p.maxRate, Math.max(p.minRate, num("rate", f.rate))),
    nextSlotAt: num("nextSlotAt", 0),
    pausedUntil: num("pausedUntil", 0),
    level: Math.min(p.backoffMs.length, Math.max(0, Math.round(num("level", 0)))),
    lastBlockAt: num("lastBlockAt", 0),
    lastGrowAt: num("lastGrowAt", 0),
    lastOkAt: num("lastOkAt", 0),
    sinceAt: num("sinceAt", now),
    dryAlertedFor: num("dryAlertedFor", 0),
    waiters,
    hour: hn("start") > 0 ? { start: hn("start"), searches: hn("searches"), ok: hn("ok"), empty: hn("empty"), blocks: hn("blocks"), errors: hn("errors") } : emptyHour(now),
  };
}

/** The even spacing between two slots at the given rate. */
export function slotIntervalMs(rate: number): number {
  return Math.ceil(HOUR / Math.max(1e-6, rate));
}

/** Close the hour bucket if the clock moved past it. `closed` = the finished hour to log and store. */
export function rollHour(s: QueueState, now: number): { state: QueueState; closed: HourStats | null } {
  if (hourStart(now) === s.hour.start) return { state: s, closed: null };
  return { state: { ...s, hour: emptyHour(now) }, closed: s.hour };
}

export type AcquireDecision =
  | { readonly kind: "go" }
  | { readonly kind: "wait"; readonly ms: number; readonly why: "rate" | "priority" }
  | { readonly kind: "paused"; readonly until: number };

/**
 * One caller asks for a slot. `go` = search now (the slot is taken in the returned state); `wait` = poll again
 * after `ms` (the caller's waiting mark is in the returned state); `paused` = the queue is in backoff — the
 * caller gives up for now (a batch run exits, the next window continues).
 */
export function tryAcquire(
  s0: QueueState,
  now: number,
  prio: SearchPriority,
  p: QueueParams = DEFAULT_PARAMS,
): { state: QueueState; decision: AcquireDecision } {
  const waiters: Partial<Record<SearchPriority, number>> = {};
  for (const [k, t] of Object.entries(s0.waiters) as [SearchPriority, number][]) {
    if (now - t < p.waiterTtlMs) waiters[k] = t;
  }
  const s: QueueState = { ...s0, waiters };
  if (now < s.pausedUntil) return { state: s, decision: { kind: "paused", until: s.pausedUntil } };
  const mark = (): QueueState => ({ ...s, waiters: { ...waiters, [prio]: now } });
  const higherWaiting = (Object.keys(waiters) as SearchPriority[]).some((k) => PRIORITY_ORDER[k] < PRIORITY_ORDER[prio]);
  if (higherWaiting) {
    return { state: mark(), decision: { kind: "wait", ms: Math.min(slotIntervalMs(s.rate), Math.floor(p.waiterTtlMs / 2)), why: "priority" } };
  }
  if (now < s.nextSlotAt) return { state: mark(), decision: { kind: "wait", ms: s.nextSlotAt - now, why: "rate" } };
  // The grant keeps this caller's mark: a priority caller's run (with its own pauses) keeps holding lower classes
  // back until the mark expires.
  const granted: QueueState = {
    ...mark(),
    nextSlotAt: now + slotIntervalMs(s.rate),
    hour: { ...s.hour, searches: s.hour.searches + 1 },
  };
  return { state: granted, decision: { kind: "go" } };
}

/** Is the outcome a sign the engine refuses us (→ backoff)? */
export function isBlockOutcome(o: SearchOutcome): boolean {
  return o === "blocked" || o === "timeout";
}

/** A finished search reports back. Applies the backoff or the regrowth and counts the hour. */
export function reportOutcome(s: QueueState, now: number, outcome: SearchOutcome, p: QueueParams = DEFAULT_PARAMS): QueueState {
  const hour: HourStats = {
    ...s.hour,
    ok: s.hour.ok + (outcome === "ok" ? 1 : 0),
    empty: s.hour.empty + (outcome === "empty" ? 1 : 0),
    blocks: s.hour.blocks + (isBlockOutcome(outcome) ? 1 : 0),
    errors: s.hour.errors + (outcome === "error" ? 1 : 0),
  };
  if (isBlockOutcome(outcome)) {
    // A search that was already in flight when another one tripped the pause is the same ban, not a new one.
    if (now < s.pausedUntil) return { ...s, hour, lastBlockAt: now };
    const level = Math.min(p.backoffMs.length, s.level + 1);
    const pause = p.backoffMs[level - 1] ?? p.backoffMs[p.backoffMs.length - 1] ?? HOUR;
    return {
      ...s,
      hour,
      level,
      rate: Math.max(p.minRate, Math.floor(s.rate / 2)),
      pausedUntil: now + pause,
      nextSlotAt: Math.max(s.nextSlotAt, now + pause),
      lastBlockAt: now,
    };
  }
  let next: QueueState = { ...s, hour, lastOkAt: outcome === "ok" ? now : s.lastOkAt };
  if (outcome === "ok" || outcome === "empty") next = maybeGrow(next, now, p);
  return next;
}

/** 24 h without a block → one growth step (rate × growFactor, up to the ceiling) and one backoff level down. */
export function maybeGrow(s: QueueState, now: number, p: QueueParams = DEFAULT_PARAMS): QueueState {
  const cleanSince = Math.max(s.lastBlockAt, s.lastGrowAt, s.sinceAt);
  if (now - cleanSince < p.cleanGrowMs) return s;
  if (s.rate >= p.maxRate && s.level === 0) return s;
  return {
    ...s,
    rate: Math.min(p.maxRate, Math.max(s.rate + 1, Math.round(s.rate * p.growFactor))),
    level: Math.max(0, s.level - 1),
    lastGrowAt: now,
  };
}

/**
 * 48 h with no result (a paused queue counts too: nothing came back) → alert ONCE for this dry spell. Returns the
 * state with the spell marked, or null when no alert is due.
 */
export function dryAlertDue(s: QueueState, now: number, p: QueueParams = DEFAULT_PARAMS): QueueState | null {
  const spellStart = Math.max(s.lastOkAt, s.sinceAt);
  if (now - spellStart < p.dryAlertMs) return null;
  if (s.dryAlertedFor === spellStart) return null;
  return { ...s, dryAlertedFor: spellStart };
}

/** One operator line about the queue (log + --status). */
export function describeState(s: QueueState, now: number): string {
  const paused = now < s.pausedUntil ? `SZÜNETEL még ${Math.ceil((s.pausedUntil - now) / 60_000)} percig` : "fut";
  const last = (t: number): string => (t ? new Date(t).toISOString().slice(0, 16).replace("T", " ") : "—");
  return (
    `keresősor: ${paused} · ütem ${s.rate}/óra · visszalépési szint ${s.level} · utolsó tiltás ${last(s.lastBlockAt)} · ` +
    `utolsó találat ${last(s.lastOkAt)} · ebben az órában ${s.hour.searches} keresés / ${s.hour.ok} találat / ${s.hour.blocks} tiltás`
  );
}

export function describeHour(h: HourStats, rate: number): string {
  return (
    `keresősor óra ${new Date(h.start).toISOString().slice(0, 13).replace("T", " ")}h: ${h.searches} keresés · ` +
    `${h.ok} találat · ${h.empty} üres · ${h.blocks} tiltás · ${h.errors} hiba · ütem ${rate}/óra`
  );
}
