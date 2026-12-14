// BACKGROUND SNAPSHOTS for the console's heavy read-only numbers.
//
// History: owner 2026-11-26 („rákattintok valamire oszt malmozhatok míg bármi is betölt”) → a
// stale-while-revalidate cache: a click got the last answer and STARTED a recomputation when it was
// old. Owner 2026-12-14 („strukturálisan szar valami” — the „Országok” lap stood ~20 s, a country ~25 s)
// → the rule now: A PAGE ONLY READS. In the console process (`startSnapshotRefresher()`, called at boot)
// the recomputation is the REFRESHER's job, a timer that walks the registered snapshots one at a time:
//
//   - a snapshot is registered by its first read (key + max age + compute); that first read of a
//     process waits for the first answer — the boot warms the default ones (server.ts), so an
//     operator does not;
//   - every later read returns the stored value at once and never starts a computation;
//   - the refresher recomputes a snapshot older than its `ttlMs`, but only while somebody looks at it
//     (read within IDLE_MS); one at a time, so the database sees one heavy count, not a burst;
//   - a page that just WROTE something its snapshot shows calls `swrRefresh(key)` → recomputed in the
//     background now, not at the next tick;
//   - a failed recomputation keeps the last good value (logged) and is retried at the next tick;
//   - a snapshot nobody read for DROP_MS is forgotten (keyed variants — a period, a country — do not pile up).
//
// Outside the console (scripts, checks — no refresher) the old behaviour stays: a stale read returns
// the stored value and starts one background recomputation.

interface Entry<T> {
  value?: T;
  at: number;
  pending: Promise<T> | null;
  ttlMs: number;
  compute: () => Promise<T>;
  lastRead: number;
}

const entries = new Map<string, Entry<unknown>>();

/** Recompute only what was read this recently (nobody on the console → no load). */
const IDLE_MS = 30 * 60_000;
/** Forget a snapshot nobody read for this long. */
const DROP_MS = 6 * 60 * 60_000;
/** How often the refresher looks for due snapshots. */
const TICK_MS = 10_000;

let refresherOn = false;

function refresh<T>(key: string, entry: Entry<T>): Promise<T> {
  if (!entry.pending) {
    const started = Date.now();
    entry.pending = entry
      .compute()
      .then((v) => {
        entry.value = v;
        entry.at = Date.now();
        const took = entry.at - started;
        if (took > 2000) console.log(`[snapshot] ${key} ${took} ms`);
        return v;
      })
      .finally(() => {
        entry.pending = null;
      });
  }
  return entry.pending;
}

/**
 * The snapshot of `key` (computed by `compute`, kept at most `ttlMs` old by the refresher). Only the
 * first read of a process waits; every later read returns the stored value at once.
 */
export async function swr<T>(key: string, ttlMs: number, compute: () => Promise<T>): Promise<T> {
  let e = entries.get(key) as Entry<T> | undefined;
  if (!e) {
    e = { at: 0, pending: null, ttlMs, compute, lastRead: 0 };
    entries.set(key, e as Entry<unknown>);
  }
  const entry = e;
  entry.ttlMs = ttlMs;
  entry.compute = compute; // the latest closure (a keyed caller may capture fresh arguments)
  entry.lastRead = Date.now();
  if (!("value" in entry)) return refresh(key, entry);
  if (!refresherOn && Date.now() - entry.at > ttlMs) refresh(key, entry).catch(() => undefined);
  return entry.value as T;
}

/**
 * Recompute `key` (or every key starting with `key` + ".") in the background NOW — after a write
 * the page's snapshot shows. Reads go on returning the previous value until the new one is ready.
 */
export function swrRefresh(key: string): void {
  for (const [k, e] of entries) {
    if (k === key || k.startsWith(`${key}.`)) {
      refresh(k, e).catch((err: unknown) => console.error(`[snapshot] ${k} hiba:`, err)); // i18n-exempt: operátori napló
    }
  }
}

/** Drop `key` (or every key) — the next call recomputes and waits. For tests and explicit invalidation. */
export function swrForget(key?: string): void {
  if (key === undefined) entries.clear();
  else entries.delete(key);
}

let ticking = false;

async function tick(): Promise<void> {
  if (ticking) return;
  ticking = true;
  try {
    const now = Date.now();
    for (const [key, e] of [...entries]) {
      if (now - e.lastRead > DROP_MS && !e.pending) {
        entries.delete(key);
        continue;
      }
      if (!("value" in e) || e.pending) continue; // the first read computes it
      if (now - e.lastRead > IDLE_MS) continue;
      if (Date.now() - e.at <= e.ttlMs) continue;
      // One at a time: wait for this one before looking at the next.
      await refresh(key, e).catch((err: unknown) => console.error(`[snapshot] ${key} hiba (a régi érték marad):`, err)); // i18n-exempt: operátori napló
    }
  } finally {
    ticking = false;
  }
}

/**
 * Console boot: from now on reads never recompute; the refresher keeps the snapshots fresh. Idempotent.
 * The timer does not keep the process alive.
 */
export function startSnapshotRefresher(): void {
  if (refresherOn) return;
  refresherOn = true;
  const t = setInterval(() => void tick(), TICK_MS);
  t.unref();
}

/** Test seam: run one refresher pass now (the check scripts; the timer does the same in the console). */
export async function snapshotTickForTest(): Promise<void> {
  await tick();
}

/** Test seam: switch the refresher mode without a timer. */
export function setRefresherModeForTest(on: boolean): void {
  refresherOn = on;
}
