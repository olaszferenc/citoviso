// THE SHARED BROWSER-SEARCH QUEUE — the database side (ADR-XXXX). The rules are pure in searchQueue.ts; this file
// keeps their state in ONE row (search_queue_state, engine = 'startpage'), locked for every decision, so two
// processes (the rank-check timer, the portal survey, a console enricher) can never both take the same slot.
//
//   acquireSearchSlot(prio, maxWaitMs) — polls until a slot is granted, the queue is paused, or maxWait runs out.
//   reportSearchOutcome(outcome)       — the search's result: backoff / regrowth / hourly counters.
// A closed hour is logged and stored (search_queue_hour); 48 h without any result fires one house alert.
// ⛔ Fail CLOSED: when the queue's database is unreachable, the search does not run (the IP is worth more than one
// search; the callers already treat "no result" as "retry later").

import { sql } from "kysely";

import { db } from "../db/client.js";
import {
  DEFAULT_PARAMS,
  describeHour,
  describeState,
  dryAlertDue,
  normalizeState,
  reportOutcome,
  rollHour,
  tryAcquire,
  type AcquireDecision,
  type HourStats,
  type QueueState,
  type SearchOutcome,
  type SearchPriority,
} from "./searchQueue.js";

export const QUEUE_ENGINE = "startpage";
/** The longest single sleep between two polls (a higher-priority caller's mark is re-checked this often). */
const MAX_POLL_MS = 20_000;

type Mutator<T> = (s: QueueState, now: number) => { state: QueueState; result: T };

/** Read-modify-write the queue row under a row lock. Closed hours and a due dry alert are handled here. */
async function withState<T>(mutate: Mutator<T>): Promise<T> {
  let closed: { h: HourStats; rate: number; pausedUntil: number } | null = null;
  let alert: QueueState | null = null;
  const out = await db.transaction().execute(async (trx) => {
    await trx.insertInto("search_queue_state").values({ engine: QUEUE_ENGINE, state: "{}" }).onConflict((oc) => oc.column("engine").doNothing()).execute();
    const row = await trx.selectFrom("search_queue_state").select(["state"]).where("engine", "=", QUEUE_ENGINE).forUpdate().executeTakeFirstOrThrow();
    const now = Date.now();
    const rolled = rollHour(normalizeState(row.state, now, DEFAULT_PARAMS), now);
    if (rolled.closed) closed = { h: rolled.closed, rate: rolled.state.rate, pausedUntil: rolled.state.pausedUntil };
    const m = mutate(rolled.state, now);
    let next = m.state;
    const due = dryAlertDue(next, now, DEFAULT_PARAMS);
    if (due) {
      next = due;
      alert = due;
    }
    await trx
      .updateTable("search_queue_state")
      .set({ state: JSON.stringify(next), updated_at: new Date(now) })
      .where("engine", "=", QUEUE_ENGINE)
      .execute();
    if (closed) {
      const c = closed as { h: HourStats; rate: number; pausedUntil: number };
      await trx
        .insertInto("search_queue_hour")
        .values({
          engine: QUEUE_ENGINE,
          hour_start: new Date(c.h.start),
          searches: c.h.searches,
          ok: c.h.ok,
          empty: c.h.empty,
          blocks: c.h.blocks,
          errors: c.h.errors,
          rate: c.rate,
          paused_until: c.pausedUntil > now ? new Date(c.pausedUntil) : null,
        })
        .onConflict((oc) =>
          oc.columns(["engine", "hour_start"]).doUpdateSet({
            searches: sql`search_queue_hour.searches + excluded.searches`,
            ok: sql`search_queue_hour.ok + excluded.ok`,
            empty: sql`search_queue_hour.empty + excluded.empty`,
            blocks: sql`search_queue_hour.blocks + excluded.blocks`,
            errors: sql`search_queue_hour.errors + excluded.errors`,
            rate: sql`excluded.rate`,
          }),
        )
        .execute();
    }
    return m.result;
  });
  if (closed) {
    const c = closed as { h: HourStats; rate: number };
    console.log(`[${new Date().toISOString()}] ${describeHour(c.h, c.rate)}`);
  }
  if (alert) {
    const a = alert as QueueState;
    const { alertHouse } = await import("../console/houseAlert.js");
    await alertHouse({
      tag: "search-queue",
      subject: "Böngészős keresés: 48 órája egyetlen találat sincs",
      text:
        `A közös böngészős keresősor (Startpage = Google-találat) 48 órája egyetlen találatot sem hozott ` +
        `(utolsó találat: ${a.lastOkAt ? new Date(a.lastOkAt).toISOString() : "még soha"}).\n` +
        `Állapot: ${describeState(a, Date.now())}\n` +
        `A sor magától lassít és szünetel; ha a tiltás nem oldódik, a heti helyezés-mérés és a portál-felmérés nem mér. ` +
        `Ez a riasztás ugyanerre a száraz időszakra nem ismétlődik. Részletek: npx tsx scripts/search-queue-check.mts --status`,
    });
  }
  return out;
}

export type SlotResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly why: "paused"; readonly until: number }
  | { readonly ok: false; readonly why: "busy" | "db" };

const warned = new Set<string>();

/**
 * Wait for a search slot of the given priority. `busy` = no slot within maxWaitMs (the caller retries later),
 * `paused` = the queue is in backoff, `db` = the queue's state could not be read (fail closed).
 */
export async function acquireSearchSlot(prio: SearchPriority, maxWaitMs: number): Promise<SlotResult> {
  const deadline = Date.now() + Math.max(0, maxWaitMs);
  for (;;) {
    let d: AcquireDecision;
    try {
      d = await withState((s, now) => {
        const r = tryAcquire(s, now, prio, DEFAULT_PARAMS);
        return { state: r.state, result: r.decision };
      });
    } catch (e) {
      const msg = String((e as Error)?.message ?? e).slice(0, 200);
      if (!warned.has(msg)) {
        warned.add(msg);
        console.error(`⛔ KERESŐSOR: az állapota nem olvasható (${msg}) — a böngészős keresés kimarad.`);
      }
      return { ok: false, why: "db" };
    }
    if (d.kind === "go") return { ok: true };
    if (d.kind === "paused") return { ok: false, why: "paused", until: d.until };
    const left = deadline - Date.now();
    if (left <= 0 || (d.why === "rate" && d.ms > left)) return { ok: false, why: "busy" };
    await new Promise((r) => setTimeout(r, Math.min(d.ms, MAX_POLL_MS, left)));
  }
}

/** Report one finished search. Never throws (a lost report only costs one count). */
export async function reportSearchOutcome(outcome: SearchOutcome): Promise<void> {
  try {
    const before = await withState((s, now) => {
      const next = reportOutcome(s, now, outcome, DEFAULT_PARAMS);
      return { state: next, result: { s, next } };
    });
    if (before.next.pausedUntil > before.s.pausedUntil) {
      console.error(
        `⛔ KERESŐSOR: ${outcome === "timeout" ? "időtúllépés" : "bot-ellenőrzés"} → minden böngészős keresés szünetel ` +
          `${new Date(before.next.pausedUntil).toISOString()}-ig, az ütem ${before.s.rate} → ${before.next.rate}/óra (szint ${before.next.level}).`,
      );
    } else if (before.next.rate > before.s.rate) {
      console.log(`✅ KERESŐSOR: 24 órája nincs tiltás → az ütem ${before.s.rate} → ${before.next.rate}/óra.`);
    }
  } catch (e) {
    console.error(`⚠️ KERESŐSOR: az eredmény nem írható vissza (${String((e as Error)?.message ?? e).slice(0, 200)})`);
  }
}

/** The current state, read-only (for --status). */
export async function readQueueState(): Promise<QueueState> {
  const row = await db.selectFrom("search_queue_state").select(["state"]).where("engine", "=", QUEUE_ENGINE).executeTakeFirst();
  return normalizeState(row?.state, Date.now(), DEFAULT_PARAMS);
}

/** Operator override of the rate (clamped to the floor/ceiling); the backoff state stays. */
export async function setQueueRate(rate: number): Promise<QueueState> {
  return withState((s) => {
    const next = normalizeState({ ...s, rate }, Date.now(), DEFAULT_PARAMS);
    return { state: { ...next, lastGrowAt: Date.now() }, result: next };
  });
}
