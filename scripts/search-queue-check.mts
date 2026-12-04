/**
 * KÖZÖS BÖNGÉSZŐS KERESŐSOR KAPU (ADR-0565, brief kereso-sor-adagolas-20261204). Az önteszt DB, hálózat és valódi
 * keresés nélkül, ÁL-ÓRÁVAL hajtja a tiszta szabályokat (src/scraper/searchQueue.ts), ~1 s.
 *
 *   npx tsx scripts/search-queue-check.mts --self-test   # csak a tiszta szabályok (pozitív + negatív esetek)
 *   npx tsx scripts/search-queue-check.mts               # önteszt + forrás-bekötés (minden hívó a soron megy át)
 *   npx tsx scripts/search-queue-check.mts --status      # a sor élő állapota + az utolsó 24 óra (DB, csak olvas)
 *   npx tsx scripts/search-queue-check.mts --set-rate N  # az ütem kézi átállítása (DB-írás; a padló/plafon közé)
 *
 * Amit állít:
 *   ① az ütem betartása: egy órában legfeljebb `rate` keresés, egyenletesen (két engedély között ≥ 3600/rate s)
 *   ② visszalépés: tiltás vagy időtúllépés → szünet 1 h → 3 h → 12 h, az ütem a felére (a padlóig); szünet alatt
 *      senki nem kap helyet; a szünet alatt beérkező, még futó keresés tiltása nem lépteti tovább
 *   ③ visszanövés: 24 óra tiltás nélkül → az ütem nő (a plafonig), a szint egyet csökken; 24 órán belül nem nő
 *   ④ prioritás: várakozó rank-check mellett a portál-felmérés nem kap helyet; a rank-check igen
 *   ⑤ két párhuzamos hívó (közös állapot, összefésült kérések) együtt sem lépi túl a keretet, egyik sem kap
 *      ugyanarra a résre kettőt
 *   ⑥ 48 óra találat nélkül → EGY riasztás az adott száraz időszakra; találat után újra élesedik
 *   ⑦ óra-zárás: az óra végén a lezárt összesítő kijön
 *   ⑧ bekötés (önteszt nélkül): a böngészős kereső minden útja a soron megy át; a rank-check `rank`, a
 *      portál-felmérés `portal` osztállyal; a timer deklarálva; a régi folyamatonkénti szünet eltűnt
 */
// gate-runner: land-blocking — az éles szerver IP-jét védi (a kitiltás a heti helyezés-mérést is viszi)
import { readFileSync } from "node:fs";

import {
  DEFAULT_PARAMS,
  dryAlertDue,
  freshState,
  normalizeState,
  reportOutcome,
  rollHour,
  slotIntervalMs,
  tryAcquire,
  type QueueState,
  type SearchPriority,
} from "../src/scraper/searchQueue.js";
import { classifySearchError } from "../src/scraper/sources/webSearchBrowser.js";

const argv = process.argv.slice(2);
const SELF_ONLY = argv.includes("--self-test");
const H = 3_600_000;
const T0 = Date.UTC(2026, 11, 4, 10, 0, 0);

if (argv.includes("--status") || argv.includes("--set-rate")) {
  const { db } = await import("../src/db/client.js");
  const { readQueueState, setQueueRate } = await import("../src/scraper/searchQueueDb.js");
  const { describeState, describeHour } = await import("../src/scraper/searchQueue.js");
  const i = argv.indexOf("--set-rate");
  if (i >= 0) {
    const n = Number(argv[i + 1]);
    if (!Number.isFinite(n) || n <= 0) throw new Error("--set-rate <keresés/óra>");
    const s = await setQueueRate(n);
    console.log(`ütem átállítva → ${s.rate}/óra (padló ${DEFAULT_PARAMS.minRate}, plafon ${DEFAULT_PARAMS.maxRate})`);
  }
  console.log(describeState(await readQueueState(), Date.now()));
  const rows = await db
    .selectFrom("search_queue_hour")
    .selectAll()
    .where("hour_start", ">=", new Date(Date.now() - 24 * H))
    .orderBy("hour_start")
    .execute();
  for (const r of rows) {
    console.log(
      "  " +
        describeHour(
          { start: new Date(r.hour_start).getTime(), searches: r.searches, ok: r.ok, empty: r.empty, blocks: r.blocks, errors: r.errors },
          r.rate,
        ),
    );
  }
  await db.destroy();
  process.exit(0);
}

let fails = 0;
function ok(cond: boolean, label: string): void {
  if (cond) console.log(`  ok  ${label}`);
  else {
    fails++;
    console.error(`  ⛔  ${label}`);
  }
}

/** Drive one caller: poll at every `step` ms from `from` to `to`, granting when allowed; returns grant times. */
function drive(s0: QueueState, from: number, to: number, step: number, prio: SearchPriority): { s: QueueState; grants: number[] } {
  let s = s0;
  const grants: number[] = [];
  for (let t = from; t < to; t += step) {
    s = rollHour(s, t).state;
    const r = tryAcquire(s, t, prio);
    s = r.state;
    if (r.decision.kind === "go") {
      grants.push(t);
      s = reportOutcome(s, t + 1, "ok");
    }
  }
  return { s, grants };
}

function maxInWindow(times: number[], win: number): number {
  let best = 0;
  for (let i = 0, j = 0; i < times.length; i++) {
    while (times[i]! - times[j]! >= win) j++;
    best = Math.max(best, i - j + 1);
  }
  return best;
}

// ── ① rate ────────────────────────────────────────────────────────────────────────────────────────────────────
{
  const s0 = freshState(T0);
  const { grants } = drive(s0, T0, T0 + 3 * H, 1_000, "portal");
  ok(maxInWindow(grants, H) <= s0.rate, `① egy órában legfeljebb ${s0.rate} keresés (mért: ${maxInWindow(grants, H)})`);
  ok(grants.length >= s0.rate * 3 - 1, `① a keret ki is használható (3 óra alatt ${grants.length} ≥ ${s0.rate * 3 - 1})`);
  const gaps = grants.slice(1).map((g, i) => g - grants[i]!);
  ok(gaps.every((g) => g >= slotIntervalMs(s0.rate)), "① egyenletes: két engedély között ≥ 3600/ütem mp (nincs sorozat)");
  // negative control: a caller that ignores the queue would break the window check
  const burst = Array.from({ length: 30 }, (_, i) => T0 + i * 3_000);
  ok(maxInWindow(burst, H) > s0.rate, "① negatív kontroll: a 3 mp-es sorozat a mérőn elbukna");
}

// ── ② backoff ─────────────────────────────────────────────────────────────────────────────────────────────────
{
  let s = freshState(T0);
  let r = tryAcquire(s, T0, "portal");
  s = reportOutcome(r.state, T0 + 1_000, "blocked");
  ok(s.pausedUntil === T0 + 1_000 + 1 * H && s.rate === 10 && s.level === 1, "② 1. tiltás → 1 óra szünet, ütem 20 → 10");
  const during = tryAcquire(s, T0 + 30 * 60_000, "rank");
  ok(during.decision.kind === "paused", "② szünet alatt a rank-check sem kap helyet");
  const inflight = reportOutcome(s, T0 + 2_000, "timeout");
  ok(inflight.level === 1 && inflight.pausedUntil === s.pausedUntil && inflight.rate === s.rate, "② a szünet alatt beérkező (még futó) keresés tiltása nem léptet tovább");
  r = tryAcquire(s, s.pausedUntil + 1, "portal");
  ok(r.decision.kind === "go", "② a szünet végén újra van hely");
  s = reportOutcome(r.state, s.pausedUntil + 2, "timeout");
  ok(s.level === 2 && s.rate === 5 && s.pausedUntil - (T0 + 1_000 + H + 2) === 3 * H, "② 2. (időtúllépés) → 3 óra szünet, ütem 10 → 5");
  const t3 = s.pausedUntil + 1;
  s = reportOutcome(tryAcquire(s, t3, "portal").state, t3 + 1, "blocked");
  ok(s.level === 3 && s.pausedUntil === t3 + 1 + 12 * H && s.rate === 2, "② 3. → 12 óra szünet, ütem 5 → 2");
  const t4 = s.pausedUntil + 1;
  s = reportOutcome(tryAcquire(s, t4, "portal").state, t4 + 1, "blocked");
  ok(s.level === 3 && s.pausedUntil === t4 + 1 + 12 * H && s.rate === DEFAULT_PARAMS.minRate, "② 4. → 12 óra marad, az ütem a padlón");
  const e = reportOutcome(freshState(T0), T0, "error");
  ok(e.pausedUntil === 0 && e.rate === 20, "② sima hiba (nem tiltás) nem léptet vissza");
  ok(classifySearchError("blocked") === "blocked" && classifySearchError("timeout") === "timeout", "② a kereső saját jelzései: blocked / timeout");
  ok(classifySearchError("page.goto: Timeout 30000ms exceeded.") === "timeout", "② a Playwright időtúllépése tiltásnak számít");
  ok(classifySearchError("browserType.launch: Executable doesn't exist") === "error", "② a böngésző-indítási hiba nem tiltás");
}

// ── ③ regrowth ────────────────────────────────────────────────────────────────────────────────────────────────
{
  let s = reportOutcome(tryAcquire(freshState(T0), T0, "portal").state, T0 + 1, "blocked"); // rate 10, level 1
  const tBlock = T0 + 1;
  s = reportOutcome(s, tBlock + 23 * H, "ok");
  ok(s.rate === 10 && s.level === 1, "③ 23 órával a tiltás után még nem nő");
  s = reportOutcome(s, tBlock + 24 * H, "ok");
  ok(s.rate > 10 && s.rate <= 13 && s.level === 0, `③ 24 óra tiszta → az ütem lassan nő (10 → ${s.rate}), a szint 0`);
  const r1 = s.rate;
  s = reportOutcome(s, tBlock + 30 * H, "ok");
  ok(s.rate === r1, "③ a következő lépés újabb 24 óra után jön, nem minden találatnál");
  let g = freshState(T0);
  for (let d = 1; d <= 30; d++) g = reportOutcome(g, T0 + d * 24 * H, "ok");
  ok(g.rate === DEFAULT_PARAMS.maxRate, `③ a visszanövés a plafonnál (${DEFAULT_PARAMS.maxRate}/óra) megáll`);
}

// ── ④ priority ────────────────────────────────────────────────────────────────────────────────────────────────
{
  let s = freshState(T0);
  s = { ...s, nextSlotAt: T0 + 30_000 };
  s = tryAcquire(s, T0, "rank").state; // rank waits for the rate slot
  const p = tryAcquire(s, T0 + 30_000, "portal");
  ok(p.decision.kind === "wait" && p.decision.why === "priority", "④ várakozó rank-check mellett a portál-felmérés vár");
  const r = tryAcquire(p.state, T0 + 30_001, "rank");
  ok(r.decision.kind === "go", "④ a rank-check megkapja a felszabaduló helyet");
  const n = tryAcquire(s, T0 + 30_000, "normal");
  ok(n.decision.kind === "wait", "④ a többi hívó is enged a rank-checknek");
  const late = tryAcquire(s, T0 + DEFAULT_PARAMS.waiterTtlMs + 1, "portal");
  ok(late.decision.kind === "go", "④ egy rég eltűnt rank-check jele lejár (nem fogja meg örökre a sort)");
  // a full mixed run: the rank caller polls every 20 s, the portal one every 1 s
  let st = freshState(T0);
  const got: Record<string, number[]> = { rank: [], portal: [] };
  let rankLeft = 6;
  for (let t = T0; t < T0 + H; t += 1_000) {
    for (const who of ["portal", "rank"] as const) {
      if (who === "rank" && (rankLeft === 0 || (t - T0) % 20_000 !== 0)) continue;
      const d = tryAcquire(st, t, who);
      st = d.state;
      if (d.decision.kind === "go") {
        got[who]!.push(t);
        if (who === "rank") rankLeft--;
      }
    }
  }
  ok(got.rank!.length === 6, `④ vegyes futásban a rank-check mind a 6 keresése lement (${got.rank!.length})`);
  ok(got.rank!.length + got.portal!.length <= 20, "④ együtt sem lépik túl az órás keretet");
  const lastRank = got.rank![got.rank!.length - 1]!;
  ok(got.portal!.filter((t) => t < lastRank).length <= 1, "④ amíg a rank-check vár, a portál legfeljebb az első, előtte elvitt helyet kapta");
}

// ── ⑤ two parallel callers ────────────────────────────────────────────────────────────────────────────────────
{
  // Shared state, interleaved requests at uneven moments (two processes, each serialized on the row lock).
  let s = freshState(T0);
  const grants: number[] = [];
  const owners: string[] = [];
  let seed = 7;
  const rnd = (): number => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const next = { A: T0, B: T0 + 500 };
  while (Math.min(next.A, next.B) < T0 + 4 * H) {
    const who: "A" | "B" = next.A <= next.B ? "A" : "B";
    const t = next[who];
    s = rollHour(s, t).state;
    const d = tryAcquire(s, t, "portal");
    s = d.state;
    if (d.decision.kind === "go") {
      grants.push(t);
      owners.push(who);
      s = reportOutcome(s, t + 1, "ok");
      next[who] = t + 1_000 + Math.floor(rnd() * 3_000);
    } else if (d.decision.kind === "wait") {
      next[who] = t + Math.min(d.decision.ms, 20_000) + Math.floor(rnd() * 900);
    } else next[who] = t + 60_000;
  }
  ok(maxInWindow(grants, H) <= DEFAULT_PARAMS.startRate, `⑤ két párhuzamos hívó együtt is ≤ ${DEFAULT_PARAMS.startRate}/óra (mért: ${maxInWindow(grants, H)})`);
  ok(new Set(grants).size === grants.length, "⑤ ugyanarra a résre nincs két engedély");
  ok(owners.includes("A") && owners.includes("B"), "⑤ mindkét hívó kap helyet (nincs kiéheztetés)");
  // negative control: two processes with their OWN state (the old per-process gap) would double the budget
  const a = drive(freshState(T0), T0, T0 + H, 1_000, "portal").grants;
  const b = drive(freshState(T0), T0 + 500, T0 + H, 1_000, "portal").grants;
  ok(maxInWindow([...a, ...b].sort((x, y) => x - y), H) > DEFAULT_PARAMS.startRate, "⑤ negatív kontroll: külön állapottal a két hívó túllépné a keretet");
}

// ── ⑥ dry alert ───────────────────────────────────────────────────────────────────────────────────────────────
{
  const s = freshState(T0);
  ok(dryAlertDue(s, T0 + 47 * H) === null, "⑥ 47 óra után még nincs riasztás");
  const a = dryAlertDue(s, T0 + 48 * H);
  ok(a !== null, "⑥ 48 óra találat nélkül → riasztás");
  ok(a !== null && dryAlertDue(a, T0 + 100 * H) === null, "⑥ ugyanarra a száraz időszakra csak egyszer");
  const after = a ? reportOutcome(a, T0 + 101 * H, "ok") : s;
  ok(dryAlertDue(after, T0 + 140 * H) === null && dryAlertDue(after, T0 + 149 * H) !== null, "⑥ találat után az óra újraindul, újabb 48 óra → új riasztás");
  const emptyOnly = reportOutcome(s, T0 + 47 * H, "empty");
  ok(dryAlertDue(emptyOnly, T0 + 48 * H) !== null, "⑥ az üres találati lap nem hozam");
}

// ── ⑦ hour roll ───────────────────────────────────────────────────────────────────────────────────────────────
{
  let s = freshState(T0 + 5 * 60_000);
  s = reportOutcome(tryAcquire(s, T0 + 6 * 60_000, "portal").state, T0 + 6 * 60_000 + 1, "ok");
  const same = rollHour(s, T0 + 59 * 60_000);
  ok(same.closed === null, "⑦ az órán belül nincs zárás");
  const rolled = rollHour(s, T0 + 61 * 60_000);
  ok(rolled.closed !== null && rolled.closed.searches === 1 && rolled.closed.ok === 1 && rolled.state.hour.searches === 0, "⑦ óra-váltáskor a lezárt összesítő kijön, az új óra üres");
  const n = normalizeState({ rate: 999, level: -3, hour: "x" }, T0);
  ok(n.rate === DEFAULT_PARAMS.maxRate && n.level === 0 && n.hour.searches === 0, "⑦ a DB-ből visszaolvasott hibás állapot a korlátok közé kerül");
  ok(normalizeState(null, T0).rate === DEFAULT_PARAMS.startRate, "⑦ üres állapot → induló ütem");
}

// ── ⑧ wiring (source) ─────────────────────────────────────────────────────────────────────────────────────────
if (!SELF_ONLY) {
  const src = (p: string): string => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  const wb = src("src/scraper/sources/webSearchBrowser.ts");
  const startpageCalls = (wb.match(/await startpage\(/g) ?? []).length;
  ok(startpageCalls === 1 && /acquireSearchSlot\([\s\S]*?await startpage\([\s\S]*?reportSearchOutcome\(/.test(wb), "⑧ a Startpage-keresés egyetlen helyről hívódik, a sor engedélye és visszajelzése között");
  ok(!/blockedUntil|BLOCK_COOLDOWN/.test(wb), "⑧ a régi, folyamatonkénti szünet eltűnt (a sor a közös)");
  ok(/priority: "rank"/.test(src("src/visibility/rankCheckRun.ts")) && /RANK_QUEUE\)/.test(src("src/visibility/rankCheckRun.ts")), "⑧ a rank-check `rank` osztállyal kér");
  ok(/priority: "portal"/.test(src("scripts/portal-presence-search.mts")) && !/MAX_EMPTY_STREAK/.test(src("scripts/portal-presence-search.mts")), "⑧ a portál-felmérés `portal` osztállyal kér, nincs „8 üres” megállás");
  ok(/"citoviso-portal-search\.timer": \{ "target": "prod" \}/.test(src("deploy/systemd/targets.json")), "⑧ a portál-felmérés timere deklarálva (prod)");
  ok(/--engine google/.test(src("deploy/systemd/citoviso-portal-search.service")) && /WEB_SEARCH_BROWSER=on/.test(src("deploy/systemd/citoviso-portal-search.service")), "⑧ a service a google-motort kapcsolja");
  ok(/CREATE TABLE IF NOT EXISTS search_queue_state/.test(src("migrations/0179_search_queue.sql")), "⑧ a sor állapot-táblája a migrációban");
  ok(/\.forUpdate\(\)/.test(src("src/scraper/searchQueueDb.ts")), "⑧ a döntés sor-zár alatt születik (FOR UPDATE)");
}

if (fails) {
  console.error(`⛔ search-queue-check: ${fails} hiba`);
  process.exit(1);
}
console.log(`✅ search-queue-check: minden állítás rendben${SELF_ONLY ? " (önteszt)" : ""}`);
