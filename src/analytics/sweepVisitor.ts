// SWEEP visitor: ONE machine that opens MANY different leads' plans in a row.
//
// ⛔ WHY (tulaj 2026-12-21, „Mi az, hogy mindenki egyszerre nyitotta meg a linket pár
// másodpercre???”): on 12-20 21:52–22:02 (Budapest) 38 different leads' plans were "opened"
// within ten minutes, 6–28 s each, all Windows Firefox, none through the sent link (no channel
// letter, the bare `<label>.citoviso.com/` root), in near-alphabetical order of the subdomain.
// nginx: one User-Agent for all of them — "Windows NT 10.0; rv:109.0 … Firefox/109.0", the
// frozen UA of a common headless crawler — walking the subdomains one by one. It ran the page's
// JS (so ADR-0291's human-sign gate passed), the clock was real (fastClock.ts did not trip), the
// UA is no known bot string (userAgent.ts BOT_PATTERN). The only tell is the SHAPE: a lead opens
// ITS OWN plan; nobody but a machine (or one of us) opens three different leads' plans within
// half an hour from the same address and the same browser.
//
// Live rule: the same client (IP + exact User-Agent, held in memory only, never stored — the
// mock view keeps no address, ADR-0322 ③) opening ≥ SWEEP_MIN_PROSPECTS distinct prospects
// within SWEEP_WINDOW_MS → every one of those views is a machine view, and so is every further
// view of that client for SWEEP_FLAG_TTL_MS. A restart forgets the memory — the backfill rule
// below (coarser: no address is stored) catches a sweep after the fact.
//
//   npx tsx src/analytics/sweepVisitor.ts --self-test

import { fileURLToPath } from "node:url";

/** Distinct prospects one client must open within the window to be a sweep. */
export const SWEEP_MIN_PROSPECTS = 3;
/** The window those opens must fall in. */
export const SWEEP_WINDOW_MS = 30 * 60_000;
/** A flagged client stays flagged this long (its later views are machine views at once). */
export const SWEEP_FLAG_TTL_MS = 12 * 3600_000;
/** Memory bound: at most this many clients are remembered (the oldest are dropped). */
const MAX_CLIENTS = 20_000;

interface Seen {
  readonly prospectId: string;
  readonly viewId: string;
  readonly at: number;
}

interface Client {
  seen: Seen[];
  flaggedAt: number | null;
  lastAt: number;
}

/** In-memory sweep detector. One instance per process (`sweepDetector` below). */
export class SweepDetector {
  private readonly clients = new Map<string, Client>();

  /**
   * Note one recorded view. Returns the view ids that are now known machine views: empty
   * for a normal visit; on the visit that completes a sweep, every view of the sweep so far;
   * afterwards, just the new view.
   */
  note(clientKey: string, prospectId: string, viewId: string, at: number): string[] {
    if (!clientKey) return [];
    let c = this.clients.get(clientKey);
    if (c && c.flaggedAt !== null && at - c.flaggedAt > SWEEP_FLAG_TTL_MS) c.flaggedAt = null;
    if (!c) {
      c = { seen: [], flaggedAt: null, lastAt: at };
      this.clients.set(clientKey, c);
      this.bound();
    }
    c.lastAt = at;
    // Refresh insertion order so the bound drops the least recently seen clients.
    this.clients.delete(clientKey);
    this.clients.set(clientKey, c);
    if (c.flaggedAt !== null) return [viewId];
    c.seen = c.seen.filter((s) => at - s.at <= SWEEP_WINDOW_MS);
    c.seen.push({ prospectId, viewId, at });
    const distinct = new Set(c.seen.map((s) => s.prospectId)).size;
    if (distinct < SWEEP_MIN_PROSPECTS) return [];
    c.flaggedAt = at;
    const ids = c.seen.map((s) => s.viewId);
    c.seen = [];
    return ids;
  }

  private bound(): void {
    while (this.clients.size > MAX_CLIENTS) {
      const oldest = this.clients.keys().next().value;
      if (oldest === undefined) break;
      this.clients.delete(oldest);
    }
  }
}

/** The process-wide detector the view endpoint uses. */
export const sweepDetector = new SweepDetector();

// ── After the fact: stored views carry no address ────────────────────────────────
//
// Without the address the only stored fingerprint is device + OS + browser, which thousands of
// people share — so the stored rule is deliberately stricter: ≥ SWEEP_STORED_MIN_PROSPECTS
// distinct prospects, all through an UNTAGGED link (no channel letter: not the sent link), the
// same device/OS/browser, each within SWEEP_STORED_GAP_MS of the previous one. A send wave's real
// opens come through the tagged link, so they never form such a chain.

export const SWEEP_STORED_MIN_PROSPECTS = 5;
export const SWEEP_STORED_GAP_MS = 3 * 60_000;

export interface StoredView {
  readonly viewId: string;
  readonly prospectId: string;
  readonly at: number;
  readonly fingerprint: string;
  readonly tagged: boolean;
}

/** Stored views (any order) → the view ids that belong to a sweep chain. */
export function storedSweeps(views: readonly StoredView[]): string[] {
  const byFp = new Map<string, StoredView[]>();
  for (const v of views) {
    if (v.tagged) continue;
    const list = byFp.get(v.fingerprint) ?? [];
    list.push(v);
    byFp.set(v.fingerprint, list);
  }
  const out: string[] = [];
  for (const list of byFp.values()) {
    list.sort((a, b) => a.at - b.at);
    let chain: StoredView[] = [];
    const flush = () => {
      if (new Set(chain.map((v) => v.prospectId)).size >= SWEEP_STORED_MIN_PROSPECTS) out.push(...chain.map((v) => v.viewId));
      chain = [];
    };
    for (const v of list) {
      const prev = chain[chain.length - 1];
      if (prev && v.at - prev.at > SWEEP_STORED_GAP_MS) flush();
      chain.push(v);
    }
    flush();
  }
  return out;
}

// ── Self-test ─────────────────────────────────────────────────────────────────────
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1] && process.argv.includes("--self-test")) {
  let failures = 0;
  const check = (name: string, cond: boolean, detail?: unknown) => {
    if (cond) console.log(`  ✓ ${name}`);
    else {
      failures++;
      console.error(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
    }
  };
  const t0 = Date.parse("2026-12-20T20:52:52Z");
  const FF = "203.0.113.7|Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:109.0) Gecko/20100101 Firefox/109.0";

  // ① The 12-20 sweep shape: one client, a new lead every ~15 s.
  const d = new SweepDetector();
  check("1. lead: nem gépi", d.note(FF, "p1", "v1", t0).length === 0);
  check("2. lead: nem gépi", d.note(FF, "p2", "v2", t0 + 45_000).length === 0);
  const third = d.note(FF, "p3", "v3", t0 + 88_000);
  check("3. lead: mind a három gépi", third.join() === "v1,v2,v3", third);
  check("4. lead: azonnal gépi", d.note(FF, "p4", "v4", t0 + 100_000).join() === "v4");

  // ② A person: the same lead again and again is never a sweep.
  const p = new SweepDetector();
  const person = "198.51.100.4|Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Safari/604.1";
  let any = 0;
  for (let i = 0; i < 10; i++) any += p.note(person, "pX", `x${i}`, t0 + i * 60_000).length;
  check("egy lead tízszer: nem gépi", any === 0, any);

  // ③ Same address, DIFFERENT browsers (a family / an office NAT): never pooled.
  const n = new SweepDetector();
  const a = n.note("192.0.2.1|UA-a", "pa", "a1", t0).length + n.note("192.0.2.1|UA-b", "pb", "b1", t0 + 1000).length + n.note("192.0.2.1|UA-c", "pc", "c1", t0 + 2000).length;
  check("közös cím, más böngésző: nem gépi", a === 0, a);

  // ④ Two leads in the window, the third after it: not a sweep.
  const w = new SweepDetector();
  const s = w.note("k", "p1", "w1", t0).length + w.note("k", "p2", "w2", t0 + 60_000).length + w.note("k", "p3", "w3", t0 + SWEEP_WINDOW_MS + 120_000).length;
  check("ablakon kívüli 3. lead: nem gépi", s === 0, s);

  // ⑤ The flag expires.
  const e = new SweepDetector();
  e.note("k", "p1", "e1", t0);
  e.note("k", "p2", "e2", t0 + 1);
  e.note("k", "p3", "e3", t0 + 2);
  check("a jel lejár", e.note("k", "p9", "e9", t0 + SWEEP_FLAG_TTL_MS + 10).length === 0);

  // ⑥ Stored rule on the measured 12-20 rows (start times, Windows/Firefox/desktop, untagged).
  const at = (hms: string) => Date.parse(`2026-12-20T${hms}+01:00`);
  const times = ["21:52:52", "21:53:37", "21:54:20", "21:54:32", "21:54:43", "21:54:54", "21:55:03", "21:55:10", "21:55:37", "21:55:43", "21:55:53", "21:56:08", "21:56:11", "21:56:22", "21:56:23", "21:56:32", "21:56:33", "21:57:35", "21:57:37", "21:57:48", "21:58:18", "21:58:31", "21:58:45", "21:58:49", "21:59:25", "21:59:50", "22:01:04", "22:01:30", "22:01:33", "22:01:39", "22:01:48", "22:01:57", "22:02:10", "22:02:10", "22:02:14", "22:02:26", "22:02:32", "22:02:41"];
  const sweep: StoredView[] = times.map((t, i) => ({ viewId: `s${i}`, prospectId: `sp${i}`, at: at(t), fingerprint: "desktop|Windows|Firefox", tagged: false }));
  check("12-20: mind a 38 gépi", storedSweeps(sweep).length === 38, storedSweeps(sweep).length);
  // A send wave: 8 different leads open within minutes, same common phone fingerprint, TAGGED link.
  const wave: StoredView[] = Array.from({ length: 8 }, (_, i) => ({ viewId: `w${i}`, prospectId: `wp${i}`, at: t0 + i * 40_000, fingerprint: "mobile|Android|Chrome", tagged: true }));
  check("küldési hullám (címkés link): nem gépi", storedSweeps(wave).length === 0);
  // Untagged but spread out: 6 leads, one every 10 minutes.
  const spread: StoredView[] = Array.from({ length: 6 }, (_, i) => ({ viewId: `d${i}`, prospectId: `dp${i}`, at: t0 + i * 600_000, fingerprint: "desktop|Windows|Chrome", tagged: false }));
  check("ritkás, címke nélküli: nem gépi", storedSweeps(spread).length === 0);

  if (failures) {
    console.error(`✗ sweepVisitor: ${failures} hiba`);
    process.exit(1);
  }
  console.log("✓ sweepVisitor: minden ellenőrzés zöld");
}
