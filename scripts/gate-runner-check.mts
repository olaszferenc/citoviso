// gate-runner: land-blocking — a kapu-futtató saját őre; nem indít böngészőt, csak a szövegében szerepel a szó
// GATE-RUNNER GUARD — a párhuzamos kapu-futtatás (ADR-0227) nem ad-e hamis zöldet, és nem
// tüntet-e el bukást.
//
// MIT VÉD. A `hooks/pre-commit` párhuzamos módban a kapukat csak FELJEGYZI, és a hook végén a
// `scripts/lib/gate-runner.mjs` futtatja le őket: ① párhuzamosan, Postgres-kényszerített
// csak-olvasó módban, ② az írókat sorosan. Ez a gyorsítás CSAK akkor vállalható, ha:
//   · minden feljegyzett kapu TÉNYLEG lefut (egy le nem futó kapu = néma zöld),
//   · a kapu ugyanazt kapja, amit soros módban: argv, `VAR=x` előtag, pipe-olt stdin,
//   · a bukás kilépési kódja és KIMENETE eljut az operátorhoz (ADR-0171 doktrína),
//   · az 1. fázisban a DB tényleg csak-olvasó, és az írni PRÓBÁLÓ kapu (akkor is, ha a hibát
//     lenyeli és zölden kilép) a 2. fázisban normál módban újrafut — az 1. fázisbeli ítélete
//     eldobva,
//   · ugyanaz a szkript sosem fut önmagával párhuzamosan (`x --self-test` és `x` közös
//     munkafa-kulcsú scratch-útvonalakon osztozik),
//   · a párhuzamosság valódi (különben a mechanika csak költség),
//   · a ② fázis író-sávja (ADR-0229) CSAK a `// gate-lane: own-fixture-only` jelölt írókat futtatja
//     egymással párhuzamosan, a jelöletlen író pedig UTÁNUK, egyedül indul,
//   · a GÉPI slot-szemafor (ADR-0230) valóban futtatók KÖZÖTT korlátoz (két futtató, 1 slot:
//     egyetlen kapu sem fed át, és mindkettő végigér — nincs holtpont), a futtató halálával
//     (kill -9) a slot magától felszabadul, a slot alatt indított beágyazott futtató nem kér
//     újat, és slot nélkül (CIT_GATE_SLOTS=0) is ugyanúgy kapuz,
//   · egy szkript önmagával csak INDOKOLT `// gate-runner: self-overlap-safe — …` jelöléssel fed át,
//   · `gate_flush` nélkül a hook NEM zárulhat zölden,
//   · a zöld-gyorsítótár (land ≠ commit duplikáció) CSAK azonos fán + diffen + argv/stdin/
//     környezeten hasznosít újra, követetlen fájl mellett nem, piros ítéletet sosem tárol, és
//     a módot/diffet olvasó kaput sosem hagyja ki — viszont egy commit landolásakor tényleg
//     újrahasznosít (különben csak költség),
//   · (ADR-0268, ADR-0269) egy CIT_GATE_JOB_SILENCE ideje NÉMA kapu HANGOSAN PIROS (124, „IDŐTÚLLÉPÉS”
//     + utolsó kimenet), a TELJES folyamatfája (a külön folyamatcsoportú unoka is — mint a Playwright
//     Chromiuma) halott, a többi kapu lefut, és se zöld-gyorsítótár, se kapuidő-előzmény nem íródik;
//     a LASSÚ, de folyamatosan író kapu — és a kimenetét a végéig PUFFERELŐ, de egységenként
//     szívverő poolos kapu (CIT_GATE_HEARTBEAT) — a csend-korlátnál tovább futva is ZÖLD (nincs hamis piros),
//     és csak a teljes-idő plafon (CIT_GATE_JOB_MAX) állítja meg,
//   · (ADR-0432, ADR-0446) commit-módban a böngészős kapu (forrásában `playwright`/`chromium`) HANGOSAN
//     halasztva; LAND-módban (LAND_RANGE) a jelöletlen böngészős kapu NEM fut (hangosan „óránként fut”),
//     a `// gate-runner: land-blocking — <ok>` jelölésű viszont blokkol; az óránkénti mód
//     (CIT_GATE_HOURLY=1) CSAK a land-en nem futókat futtatja; CIT_FULL_COMMIT=1 / CIT_FULL_LAND=1
//     mindet; és a hook CSAK commit-módú blokkjaiban nincs böngészős kapu (azt se a land, se az
//     óránkénti futás nem futtatná),
//   · (ADR-0446) a bukó kapu EGYSZER újrafut: zöld újrafutás = zöld, hangos „↻” sorral és az első hiba
//     kimenetével + statisztika-sorral; piros újrafutás = piros, az első futás kimenetével együtt;
//     CIT_GATE_RETRY=0 mellett nincs újrafutás, és időtúllépés után sincs (J),
//   · (ADR-0483) az óránkénti futás CIT_GATE_RED_OUT-tal NEM áll meg az első pirosnál (minden kapu
//     ítéletet kap), PONTOSAN a pirosakat adja át (+ DONE jel), az átadott könyvtár újrafuttatása csak
//     azokat futtatja, és land-módban a kapcsoló hatástalan (M),
//   · (ADR-0265) az 1. fázis a kapuidő-ELŐZMÉNY szerint a leghosszabb kaput indítja először, az
//     előzmény nélküli kaput a legelején; az előzményt minden futás tartósan frissíti, és egy
//     sérült előzmény-fájl nem bukás.
//
// ⛔ A mérés a hookból KIVÁGOTT, ténylegesen szállított mechanikán és a valódi futtatón fut,
// fixture-kapukkal egy eldobható könyvtárban — nem egy újraírt másolaton (gate-output-check
// tanulsága: a másolat az ÉN elképzelésemet bizonyítaná).
//
// Futtatás:       npx tsx scripts/gate-runner-check.mts
// Piros önteszt:  npx tsx scripts/gate-runner-check.mts --self-test
//   (harminchárom visszarontás — az óránkénti átadó mód megáll az első pirosnál · a pirosak nem adódnak át · a böngészős kapu a land-en is blokkol · a land-blocking jelölés hatástalan ·
//    az óránkénti mód mindent futtat · az újrafuttatás ki · időtúllépés is újrafut · a commit-módú halasztás ki · csak-olvasó opció ki · író-jelölő ki · flush-őr ki · szkript-kizárás ki ·
//    a bukás kiírása ki · piros ítélet tárolása · diffet olvasó kapu tárolása · a követetlen-fájl
//    feltétel ki · pipefail ki a kulcs-diffből · a git exec-path a hash-elt PATH-ban · a teljes PATH
//    kihagyva · a self-overlap jelölés hatástalan · indok nélküli jelölés is elég · a sáv-jelölés vak · minden író a sávba · gépi slot
//    ki · a slot nem szabadul a futtató halálával · a leghosszabb-először rendezés ki · az előzmény
//    nélküli kapu hátra sorolva · a csend-korlát ki · teljes idő a csend helyett · a szívverés ki · a plafon ki ·
//    csak a közvetlen gyerek ölve · a beragadás ideje az előzménybe kerül —, mindegyiknek pirosat KELL adnia.)

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { cpus, loadavg, tmpdir } from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const SELF_TEST = process.argv.includes("--self-test");

const hookText = readFileSync(path.join(ROOT, "hooks/pre-commit"), "utf8");
const runnerText = readFileSync(path.join(ROOT, "scripts/lib/gate-runner.mjs"), "utf8");
const preloadText = readFileSync(path.join(ROOT, "scripts/lib/gate-ro-preload.mjs"), "utf8");

/** The shipped mechanism: from `GATE_LOG=` through the end of `gate_flush()`. */
function extractBlock(text: string): string {
  const start = text.indexOf('GATE_LOG="$(mktemp');
  const fl = text.indexOf("gate_flush() {");
  const end = fl < 0 ? -1 : text.indexOf("\n}\n", fl);
  if (start < 0 || end < 0) throw new Error("a hookban nem található a GATE_LOG … gate_flush() blokk");
  return text.slice(start, end + 3);
}

type Variant = { hook: string; runner: string; preload: string; withFlush: boolean };

const GATES = String.raw`
echo "[pre-commit] ok-quiet…"
node scripts/okq.mjs >"$GATE_LOG" || gate_failed
echo "[pre-commit] ok-loud…"
node scripts/okl.mjs
echo "[pre-commit] env-prefix…"
FIX_PREFIX=bar node scripts/env.mjs >"$GATE_LOG" || gate_failed
echo "[pre-commit] piped-stdin…"
printf 'a\nb\n' | node scripts/stdin.mjs
echo "[pre-commit] same-script A…"
node scripts/same.mjs A >"$GATE_LOG" || gate_failed
echo "[pre-commit] same-script B…"
node scripts/same.mjs B >"$GATE_LOG" || gate_failed
echo "[pre-commit] par-1…"
node scripts/par1.mjs 1 >"$GATE_LOG" || gate_failed
echo "[pre-commit] par-2…"
node scripts/par2.mjs 2 >"$GATE_LOG" || gate_failed
echo "[pre-commit] swallowing-writer…"
npx tsx scripts/writer.mts >"$GATE_LOG" || gate_failed
`;
const FAILING = String.raw`
echo "[pre-commit] failing-one…"
node scripts/fail7.mjs 7 >"$GATE_LOG" || gate_failed
echo "[pre-commit] failing-two…"
node scripts/fail5.mjs 5 >"$GATE_LOG" || gate_failed
`;

// Two DIFFERENT scripts each: the runner rightly never overlaps a script with itself.
const PAR = `import { appendFileSync } from "node:fs";
    const t0 = Date.now(); await new Promise((r) => setTimeout(r, 1200));
    appendFileSync(process.env.FIX_OUT + "/par", process.argv[2] + " " + t0 + " " + Date.now() + "\\n");`;
const FAIL = `console.log("FAIL-STDOUT-" + process.argv[2]); process.exit(Number(process.argv[2]));`;
// Slot scenarios: two par gates (1.2 s each) per runner; one slow gate to be killed under.
const SLOT_GATES = String.raw`
echo "[pre-commit] par-1…"
node scripts/par1.mjs 1 >"$GATE_LOG" || gate_failed
echo "[pre-commit] par-2…"
node scripts/par2.mjs 2 >"$GATE_LOG" || gate_failed
`;
const SLOW_GATES = String.raw`
echo "[pre-commit] slow…"
node scripts/slow.mjs >"$GATE_LOG" || gate_failed
`;

const CACHE_GATES = String.raw`
echo "[pre-commit] counted…"
node scripts/count.mjs >"$GATE_LOG" || gate_failed
echo "[pre-commit] mode-aware…"
node scripts/modeaware.mjs >"$GATE_LOG" || gate_failed
echo "[pre-commit] flaky…"
node scripts/flaky.mjs >"$GATE_LOG" || gate_failed
`;
// ── K: browser gates (ADR-0432, ADR-0446). One plain browser gate, one land-blocking browser gate,
// one plain gate.
const BROWSER_GATES = String.raw`
echo "[pre-commit] browser…"
node scripts/browser.mjs >"$GATE_LOG" || gate_failed
echo "[pre-commit] browser-blocking…"
node scripts/browserblock.mjs >"$GATE_LOG" || gate_failed
echo "[pre-commit] counted…"
node scripts/count.mjs >"$GATE_LOG" || gate_failed
`;
// ── M: the hourly hand-off (ADR-0483). Two red browser gates and one green one, two threads: the
// hourly runner with CIT_GATE_RED_OUT must judge ALL three (no stop at the first red) and hand over
// exactly the two red ones, which a direct runner call on that dir re-runs (and nothing else).
const HOURLY_RED_GATES = String.raw`
echo "[pre-commit] hred-7…"
node scripts/hred7.mjs 7 >"$GATE_LOG" || gate_failed
echo "[pre-commit] hred-5…"
node scripts/hred5.mjs 5 >"$GATE_LOG" || gate_failed
echo "[pre-commit] hgreen…"
node scripts/hgreen.mjs >"$GATE_LOG" || gate_failed
`;
// ── L: one automatic re-run (ADR-0446). `flip` fails on its first run only; `always` always fails.
const RETRY_GATES = String.raw`
echo "[pre-commit] flip…"
node scripts/flip.mjs >"$GATE_LOG" || gate_failed
echo "[pre-commit] counted…"
node scripts/count.mjs >"$GATE_LOG" || gate_failed
`;
const ALWAYS_GATES = String.raw`
echo "[pre-commit] always…"
node scripts/always.mjs >"$GATE_LOG" || gate_failed
`;
// ── F: writer lanes. Three KNOWN writers (pre-registered, so they go straight to phase ②):
// two carry the lane marker and must overlap; the unmarked one must start only after both ended.
const LANE_GATES = String.raw`
echo "[pre-commit] lane-1…"
node scripts/lane1.mjs lane1 >"$GATE_LOG" || gate_failed
echo "[pre-commit] lane-2…"
node scripts/lane2.mjs lane2 >"$GATE_LOG" || gate_failed
echo "[pre-commit] strict-1…"
node scripts/strict1.mjs strict1 >"$GATE_LOG" || gate_failed
`;
const LANE_MARK = "// gate-lane: own-fixture-only";
const WRITER_TIMED = (marked: boolean): string =>
  `${marked ? LANE_MARK : "// (no lane marker)"}
    import { appendFileSync } from "node:fs";
    const t0 = Date.now(); await new Promise((r) => setTimeout(r, 1200));
    appendFileSync(process.env.FIX_OUT + "/lane", process.argv[2] + " " + t0 + " " + Date.now() + "\\n");`;

// ── H: self-overlap. A script with the reasoned marker may overlap ITSELF; one whose marker has
// no real reason may not (it falls back to the default exclusion).
const SELF_GATES = String.raw`
echo "[pre-commit] self-ok-a…"
node scripts/sameok.mjs a >"$GATE_LOG" || gate_failed
echo "[pre-commit] self-ok-b…"
node scripts/sameok.mjs b >"$GATE_LOG" || gate_failed
echo "[pre-commit] self-noreason-a…"
node scripts/samenr.mjs a >"$GATE_LOG" || gate_failed
echo "[pre-commit] self-noreason-b…"
node scripts/samenr.mjs b >"$GATE_LOG" || gate_failed
`;
const SAME_HOLD = (name: string, marker: string): string =>
  `${marker}
    import { openSync, rmSync, appendFileSync } from "node:fs";
    const lock = process.env.FIX_OUT + "/${name}.lock";
    try { openSync(lock, "wx"); } catch { appendFileSync(process.env.FIX_OUT + "/${name}-overlap", "x"); }
    await new Promise((r) => setTimeout(r, 2500)); rmSync(lock, { force: true });`;

// ── I: longest first. Five gates, two threads; the history (pre-seeded, keyed by argv) says the
// fourth is by far the longest, the fifth has none. Each gate appends its name when it STARTS and
// holds its thread 1.5 s, so the third starter can only begin after one of the first two ENDED:
// the first two lines of `order` are the two gates the runner started first — read, not timed.
const ORDER_GATES = String.raw`
echo "[pre-commit] short-1…"
node scripts/o1.mjs >"$GATE_LOG" || gate_failed
echo "[pre-commit] short-2…"
node scripts/o2.mjs >"$GATE_LOG" || gate_failed
echo "[pre-commit] short-3…"
node scripts/o3.mjs >"$GATE_LOG" || gate_failed
echo "[pre-commit] long…"
node scripts/olong.mjs >"$GATE_LOG" || gate_failed
echo "[pre-commit] unknown…"
node scripts/onew.mjs >"$GATE_LOG" || gate_failed
`;
const ORDER_SEED = { "node scripts/o1.mjs": 1, "node scripts/o2.mjs": 2, "node scripts/o3.mjs": 3, "node scripts/olong.mjs": 100 };
const STARTS = (name: string): string =>
  `import { appendFileSync } from "node:fs"; appendFileSync(process.env.FIX_OUT + "/order", "${name}\\n");
    await new Promise((r) => setTimeout(r, 1500));`;

// ── J: job time limit (silence-based). The hanging gate prints a last line, then spawns a grandchild
// in its OWN process group (as Playwright launches Chromium) and both sleep HANG_S — "forever"
// against a 3 s silence limit, but finite, so a mutated runner without a limit ends (green: exactly
// the danger) instead of leaving orphans behind. Each start is counted (the pass cache must not
// skip it). The trickle gate runs 2× the silence limit but prints every second: slow, progressing
// → must stay GREEN; under a 4 s total cap it must be stopped.
const HANG_S = 25;
const JOB_LIMIT = "3";
const TRICKLE_GATES = String.raw`
echo "[pre-commit] trickle…"
node scripts/trickle.mjs >"$GATE_LOG" || gate_failed
`;
// A POOLED gate (scripts/lib/gate-pool.mts, the real one) buffers every line until its replay at
// the end: 20 units × 1 s on one worker = 20 s without a byte, but a heartbeat after every unit.
// It must stay GREEN under an 8 s silence limit (the tsx start-up before the first beat took >3 s
// on a loaded machine), with its lines replayed unchanged and in order.
// 15 s (2026-11-13; 8 s volt): load 15–30 mellett a tsx indulása az első szívverés előtt 8 s fölé ment, és
// a J forgatókönyv rc=124-gyel HAMIS PIROSAT adott (külön futtatva zöld). 15 < 20 s kimenet nélkül, tehát a
// szívverés nélküli futtató így is piros (a „szívverés ki” visszarontás méri).
const POOL_SILENCE = "15";
const POOLED_GATES = String.raw`
echo "[pre-commit] pooled…"
npx tsx scripts/pooled.mts
`;
const HANG_GATES = String.raw`
echo "[pre-commit] hang…"
node scripts/hang.mjs >"$GATE_LOG" || gate_failed
echo "[pre-commit] par-1…"
node scripts/par1.mjs 1 >"$GATE_LOG" || gate_failed
echo "[pre-commit] par-2…"
node scripts/par2.mjs 2 >"$GATE_LOG" || gate_failed
`;
const HANG = `import { spawn } from "node:child_process"; import { appendFileSync } from "node:fs";
    appendFileSync(process.env.FIX_OUT + "/hang-runs", "x");
    const g = spawn(process.execPath, ["-e", "setTimeout(() => {}, ${HANG_S * 1000})"], { detached: true, stdio: "ignore" });
    appendFileSync(process.env.FIX_OUT + "/hang-pids", process.pid + " " + g.pid + "\\n");
    console.log("✓ HANG-LAST-LINE minden ellenőrzés kiírva");
    await new Promise((r) => setTimeout(r, ${HANG_S * 1000}));`;

const COUNTER = (name: string, extra = ""): string =>
  `import { appendFileSync, existsSync } from "node:fs"; appendFileSync(process.env.FIX_OUT + "/${name}", "x");${extra}`;

const HRED = (name: string): string =>
  `${COUNTER(name, " /* drives Chromium via playwright-core (fixture) */")} await new Promise((r) => setTimeout(r, 300)); process.exit(Number(process.argv[2]));`;
const FIXTURES: Record<string, string> = {
  "count.mjs": COUNTER("count"),
  // M: red browser gates (slow enough that the green one is still queued when the first goes red).
  "hred7.mjs": HRED("hred7"),
  "hred5.mjs": HRED("hred5"),
  "hgreen.mjs": `await new Promise((r) => setTimeout(r, 600)); ${COUNTER("hgreen", " /* drives Chromium via playwright-core (fixture) */")}`,
  // K: a browser gate by the runner's rule (the word in its source) — deferred to the land at commit time.
  "browser.mjs": COUNTER("browser", " /* drives Chromium via playwright-core (fixture) */"),
  // K: the same, but marked land-blocking WITH a reason — the land must still wait for it.
  "browserblock.mjs":
    "// gate-runner: land-blocking — content gate: the land must never let this through\n" +
    COUNTER("browserblock", " /* drives Chromium via playwright-core (fixture) */"),
  // L: red on the first run (with a recognisable last line), green on every later one.
  "flip.mjs": COUNTER("flip", ` import { readFileSync } from "node:fs"; if (readFileSync(process.env.FIX_OUT + "/flip", "utf8").length === 1) { console.log("FLIP-FIRST-FAIL terhelés alatt"); process.exit(6); }`),
  "always.mjs": COUNTER("always", ` console.log("ALWAYS-BAD-" + readFileSync(process.env.FIX_OUT + "/always", "utf8").length); process.exit(9);`).replace("{ appendFileSync, existsSync }", "{ appendFileSync, existsSync, readFileSync }"),
  // Mentions the mode variable, so its verdict is not a function of the tree alone.
  "modeaware.mjs": COUNTER("modeaware", " const mode = process.env.LAND_RANGE;"),
  "flaky.mjs": COUNTER("flaky", ` if (existsSync(process.env.FIX_OUT + "/fail-flag")) process.exit(4);`),

  "okq.mjs": `console.log("OKQ-STDOUT"); console.error("OKQ-STDERR");`,
  "okl.mjs": `console.log("OKL-STDOUT");`,
  "env.mjs": `if (process.env.FIX_PREFIX !== "bar") { console.log("PREFIX-MISSING"); process.exit(1); }`,
  "stdin.mjs": `import { readFileSync } from "node:fs"; const s = readFileSync(0, "utf8");
    if (s !== "a\\nb\\n") { console.log("STDIN-WRONG " + JSON.stringify(s)); process.exit(1); }`,
  // 2,5 s hold: under loadavg ~24 a 700 ms hold let two node start-ups drift apart and the
  // "same script never overlaps itself" red control went GREEN once (2026-09-25); quiet machine 3/3 red.
  "same.mjs": `import { openSync, rmSync, appendFileSync } from "node:fs";
    const lock = process.env.FIX_OUT + "/same.lock";
    try { openSync(lock, "wx"); } catch { appendFileSync(process.env.FIX_OUT + "/overlap", "x"); }
    await new Promise((r) => setTimeout(r, 2500)); rmSync(lock, { force: true });`,
  "sameok.mjs": SAME_HOLD("sameok", "// gate-runner: self-overlap-safe — renders in memory, writes no file and no row"),
  "samenr.mjs": SAME_HOLD("samenr", "// gate-runner: self-overlap-safe — ok"),
  "par1.mjs": PAR,
  "par2.mjs": PAR,
  "hang.mjs": HANG,
  "pooled.mts": `const { pool, out, replay } = await import(${JSON.stringify(path.join(ROOT, "scripts/lib/gate-pool.mts"))});
    const res = await pool(Array.from({ length: 20 }, (_, i) => i), async (i) => { out("egység " + i); await new Promise((r) => setTimeout(r, 1000)); return i; }, 1);
    for (const r of res) { replay(r.lines); if (!r.ok) process.exit(1); }`,
  "trickle.mjs": `for (let i = 0; i < 7; i++) { console.log("haladok " + i); await new Promise((r) => setTimeout(r, 1000)); }`,
  "slow.mjs": `await new Promise((r) => setTimeout(r, 4000));`,
  "lane1.mjs": WRITER_TIMED(true),
  "lane2.mjs": WRITER_TIMED(true),
  "strict1.mjs": WRITER_TIMED(false),
  "o1.mjs": STARTS("o1"),
  "o2.mjs": STARTS("o2"),
  "o3.mjs": STARTS("o3"),
  "olong.mjs": STARTS("olong"),
  "onew.mjs": STARTS("onew"),
  "fail7.mjs": FAIL,
  "fail5.mjs": FAIL,
  // Writes inside a rolled-back transaction (nothing persists), SWALLOWS any error and exits 0 —
  // the worst case: a gate that would go green on a fixture it never managed to set up.
  "writer.mts": `import { appendFileSync } from "node:fs";
    const { pool } = await import(${JSON.stringify(path.join(ROOT, "src/db/client.ts"))});
    const c = await pool.connect();
    let ro = "?";
    try {
      ro = (await c.query("show default_transaction_read_only")).rows[0].default_transaction_read_only;
      await c.query("begin"); await c.query("create temp table _gate_runner_probe(a int)"); await c.query("rollback");
    } catch { try { await c.query("rollback"); } catch {} }
    c.release(); await pool.end();
    appendFileSync(process.env.FIX_OUT + "/writer", ro + "\\n");`,
};

type Run = { rc: number; out: string; dir: string; read: (f: string) => string };
type Fixture = {
  dir: string;
  out: string;
  slots: string;
  run: (extra?: Record<string, string>) => Run;
  start: (extra?: Record<string, string>) => Promise<Run>;
  git: (...a: string[]) => string;
  /** `git commit` with the fixture hook installed as a REAL pre-commit hook — git, not this guard,
   *  builds the hook's environment (it prepends its exec-path to PATH, among others). */
  commitViaGit: (msg: string) => Run;
};

function cleanEnv(): Record<string, string> {
  // ⛔ No GIT_* leaks into the fixture (feedback_hook_guard_inherits_git_dir) — and no
  // inherited runner knobs: the fixture decides its own parallelism.
  const env: Record<string, string> = {};
  for (const [k, val] of Object.entries(process.env)) {
    // LAND_RANGE too: under `land.sh` this guard itself runs with origin/main...HEAD exported,
    // a range that does not exist in the fixture repo (measured: it broke scenario E).
    if (val === undefined || k.startsWith("GIT_") || k.startsWith("CIT_GATE_") || k === "NODE_OPTIONS" || k === "PGOPTIONS" || k === "LAND_RANGE") continue;
    env[k] = val;
  }
  return env;
}

/** A throw-away project: the fixture gates, the shipped runner/preload, a hook built from the
 *  shipped block. With `repo`, it is also a git repository (for the pass-cache key). */
function prepare(v: Variant, gates: string, jobs: string, repo = false): Fixture {
  const dir = mkdtempSync(path.join(tmpdir(), "cit-gate-runner-check-"));
  const out = mkdtempSync(path.join(tmpdir(), "cit-gate-runner-check-out-"));
  mkdirSync(path.join(dir, "scripts/lib"), { recursive: true });
  symlinkSync(path.join(ROOT, "node_modules"), path.join(dir, "node_modules"));
  for (const [f, src] of Object.entries(FIXTURES)) writeFileSync(path.join(dir, "scripts", f), src);
  writeFileSync(path.join(dir, "scripts/lib/gate-runner.mjs"), v.runner);
  writeFileSync(path.join(dir, "scripts/lib/gate-ro-preload.mjs"), v.preload);
  const hook =
    `#!/usr/bin/env bash\nset -e\ncd ${JSON.stringify(dir)}\n` +
    extractBlock(v.hook) +
    gates +
    (v.withFlush ? "gate_flush\n" : "") +
    `echo "[pre-commit] ✅ minden kapu zöld"\n`;
  writeFileSync(path.join(dir, "hook"), hook);
  const git = (...a: string[]): string => {
    const r = spawnSync("git", ["-C", dir, ...a], { env: cleanEnv(), encoding: "utf8" });
    if (r.status !== 0) throw new Error(`git ${a.join(" ")}: ${r.stderr}`);
    return r.stdout;
  };
  if (repo) {
    writeFileSync(path.join(dir, ".gitignore"), "node_modules\n");
    writeFileSync(path.join(dir, "tracked.txt"), "v1\n");
    git("init", "-q");
    git("-c", "user.name=fixture", "-c", "user.email=fixture@example.com", "add", "-A");
    git("-c", "user.name=fixture", "-c", "user.email=fixture@example.com", "commit", "-qm", "fixture");
  }
  const read = (f: string): string => {
    try {
      return readFileSync(path.join(out, f), "utf8");
    } catch {
      return "";
    }
  };
  // ⛔ The fixture never touches the REAL machine queue (/run/lock/claude-gate-slots): a private one.
  const slots = path.join(out, "slots");
  const envFor = (extra: Record<string, string>): Record<string, string> => {
    const env = cleanEnv();
    env.FIX_OUT = out;
    env.CIT_GATE_WRITERS_FILE = path.join(out, "writers");
    // ⛔ Never the real run-time history (<git-common-dir>/cit-gate-history.json): a private one.
    env.CIT_GATE_HISTORY_FILE = path.join(out, "history.json");
    env.CIT_GATE_SLOTS = slots;
    // ⛔ Never the real re-run statistic (<git-common-dir>/cit-gate-retries.log): a private one.
    env.CIT_GATE_RETRY_LOG = path.join(out, "retries.log");
    if (jobs) env.CIT_GATE_JOBS = jobs;
    Object.assign(env, extra);
    return env;
  };
  const run = (extra: Record<string, string> = {}): Run => {
    const r = spawnSync("bash", [path.join(dir, "hook")], { env: envFor(extra), encoding: "utf8", timeout: 120_000 });
    return { rc: r.status ?? -1, out: `${r.stdout}${r.stderr}`, dir, read };
  };
  const start = (extra: Record<string, string> = {}): Promise<Run> =>
    new Promise((resolve) => {
      const ch = spawn("bash", [path.join(dir, "hook")], { env: envFor(extra), stdio: ["ignore", "pipe", "pipe"] });
      let text = "";
      ch.stdout.on("data", (d) => (text += d));
      ch.stderr.on("data", (d) => (text += d));
      const timer = setTimeout(() => ch.kill("SIGKILL"), 120_000);
      ch.on("close", (code) => {
        clearTimeout(timer);
        resolve({ rc: code ?? -1, out: text, dir, read });
      });
    });
  const commitViaGit = (msg: string): Run => {
    // Outside the repo: an untracked hooks dir would (rightly) empty the pass-cache key.
    const hooks = path.join(out, "githooks");
    mkdirSync(hooks, { recursive: true });
    writeFileSync(path.join(hooks, "pre-commit"), `#!/usr/bin/env bash\nexec bash ${JSON.stringify(path.join(dir, "hook"))}\n`, { mode: 0o755 });
    const r = spawnSync(
      "git",
      ["-C", dir, "-c", `core.hooksPath=${hooks}`, "-c", "user.name=fixture", "-c", "user.email=fixture@example.com", "commit", "-qm", msg],
      { env: envFor({}), encoding: "utf8", timeout: 120_000 },
    );
    return { rc: r.status ?? -1, out: `${r.stdout}${r.stderr}`, dir, read };
  };
  return { dir, out, slots, run, start, git, commitViaGit };
}
function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return !readFileSync(`/proc/${pid}/stat`, "utf8").includes(") Z ");
  } catch {
    return false;
  }
}
function dispose(f: Fixture): void {
  // A mutated runner may leave the hang fixture's processes alive — by PID, never by pattern.
  try {
    for (const p of readFileSync(path.join(f.out, "hang-pids"), "utf8").split(/\s+/).filter(Boolean).map(Number)) {
      try {
        if (pidAlive(p)) process.kill(p, "SIGKILL");
      } catch {}
    }
  } catch {}
  // A holder a mutated runner may have left behind carries the private slot path in its argv.
  spawnSync("pkill", ["-f", f.slots], { stdio: "ignore" });
  rmSync(f.dir, { recursive: true, force: true });
  rmSync(f.out, { recursive: true, force: true });
}
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** Is the private slot <n> free right now? (flock -n from outside the runner.) */
function slotFree(slots: string, n: number): boolean {
  return spawnSync("flock", ["-n", path.join(slots, String(n)), "true"], { stdio: "ignore" }).status === 0;
}
function parIntervals(f: Fixture): number[][] {
  let text = "";
  try {
    text = readFileSync(path.join(f.out, "par"), "utf8");
  } catch {
    text = "";
  }
  return text
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((l) => l.split(" ").map(Number));
}
function runVariant(v: Variant, gates: string, jobs: string): Run & { fx: Fixture } {
  const fx = prepare(v, gates, jobs);
  return { ...fx.run(), fx };
}

async function audit(v: Variant): Promise<string[]> {
  const bad: string[] = [];
  const say = (ok: boolean, msg: string): void => {
    if (!ok) bad.push(msg);
  };

  // ── A: a green parallel run ───────────────────────────────────────────────────────
  const a = runVariant(v, GATES, "4");
  say(a.rc === 0, `A · a zöld párhuzamos futás kilépési kódja ${a.rc} (0 várt)\n${a.out.slice(-1500)}`);
  say(a.out.includes("✅ minden kapu zöld"), "A · hiányzik a záró zöld sor");
  say(a.out.includes("[pre-commit] ok-quiet…") && a.out.includes("[pre-commit] swallowing-writer…"), "A · a kapu-feliratok nem jelennek meg");
  say(!a.out.includes("OKQ-STDOUT"), "A · az elnémított (>\"$GATE_LOG\") kapu stdout-ja zöld futásnál kiíródott");
  say(a.out.includes("OKQ-STDERR"), "A · a stderr nem folyt át (soros módban átfolyik)");
  say(a.out.includes("OKL-STDOUT"), "A · a nem elnémított kapu stdout-ja elveszett");
  say(!a.out.includes("PREFIX-MISSING"), "A · a `VAR=x` előtag nem jutott el a kapuhoz");
  say(!a.out.includes("STDIN-WRONG"), "A · a pipe-olt stdin nem jutott el a kapuhoz");
  say(a.read("overlap") === "", "A · ugyanaz a szkript ÖNMAGÁVAL párhuzamosan futott");
  const par = a
    .read("par")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((l) => l.split(" ").map(Number));
  say(par.length === 2, `A · a két par-kapuból ${par.length} futott le`);
  if (par.length === 2) {
    const overlap = Math.min(par[0][2], par[1][2]) - Math.max(par[0][1], par[1][1]);
    say(overlap > 300, `A · a független kapuk NEM futottak párhuzamosan (átfedés ${overlap} ms)`);
  }
  const w = a.read("writer").trim().split("\n");
  say(w[0] === "on", `A · az 1. fázisban a DB NEM volt csak-olvasó (default_transaction_read_only=${w[0]})`);
  say(
    w.length === 2 && w[1] === "off",
    `A · az írni próbáló (és a hibát lenyelő) kapu nem futott újra normál módban (futások: ${JSON.stringify(w)})`,
  );
  let writers = "";
  try {
    writers = readFileSync(path.join(a.fx.out, "writers"), "utf8");
  } catch {
    writers = "";
  }
  say(writers.includes("scripts/writer.mts"), "A · az író kapu nem került az író-gyorsítótárba");
  say(existsSync(path.join(a.fx.slots, "0")), "A · a futtató nem a slot-könyvtárban zárolt (a gépi slot nem is kért)");
  // The default queue is the MACHINE's (both users), not this user's home: /run/lock, 1777, files 0644.
  say(runnerText.includes('"/run/lock/claude-gate-slots"') && runnerText.includes("0o1777") && runnerText.includes("0o644"), "A · a slot-könyvtár alapértéke nem a felhasználók közötti közös út (/run/lock, 1777, 0644)");
  say((statSync(path.join(a.fx.slots, "0")).mode & 0o777) === 0o644, "A · a slot-fájl nem 0644 (a másik user nem tudná megnyitni)");
  say(/\d+ gépi slot, várt rá összesen \d+ s/.test(a.out), "A · az összegző sor nem mondja meg, hány gépi slot volt és mennyit várt rá");
  dispose(a.fx);

  // ── B: failures surface, with their output and exit code ──────────────────────────
  // The two failing gates come FIRST, so both start in the first batch (after the first red the
  // runner schedules nothing new — both outputs are only guaranteed when both already run).
  const b = runVariant(v, FAILING + GATES, "4");
  say(b.rc === 5 || b.rc === 7, `B · a bukó futás kilépési kódja ${b.rc} (a kapu kódja, 5 vagy 7 várt)`);
  say(!b.out.includes("✅ minden kapu zöld"), "B · bukás mellett is kiírta a zöld záró sort");
  say(b.out.includes("EZ A KAPU ELBUKOTT"), "B · a bukás nem a gate_failed blokkal jelent meg");
  say(b.out.includes("FAIL-STDOUT-7") && b.out.includes("FAIL-STDOUT-5"), "B · valamelyik bukó kapu kimenete elveszett");
  say(b.out.includes("[pre-commit] failing-one…") && b.out.includes("[pre-commit] failing-two…"), "B · a bukó kapu felirata hiányzik");
  dispose(b.fx);

  // ── C: serial escape hatch still gates ────────────────────────────────────────────
  const c = runVariant(v, GATES + FAILING, "1");
  say(c.rc === 7, `C · soros módban (CIT_GATE_JOBS=1) a kilépési kód ${c.rc} (7 várt: az első bukó)`);
  say(c.out.includes("FAIL-STDOUT-7"), "C · soros módban a bukó kapu kimenete elveszett");
  dispose(c.fx);

  // ── D: a hook that forgets gate_flush must NOT end green ──────────────────────────
  const d = runVariant({ ...v, withFlush: false }, GATES, "4");
  say(d.rc !== 0, `D · gate_flush nélkül a hook ZÖLDEN zárult (rc=${d.rc}) — a kapuk le sem futottak`);
  dispose(d.fx);

  // ── E: the pass cache reuses ONLY an identical, green measurement ──────────────────
  const e = prepare(v, CACHE_GATES, "4", true);
  const count = (f: string): number => {
    try {
      return readFileSync(path.join(e.out, f), "utf8").length;
    } catch {
      return 0;
    }
  };
  const e1 = e.run();
  say(e1.rc === 0 && count("count") === 1, `E · az első futás nem futtatta le a kaput (rc=${e1.rc}, futás ${count("count")})\n${e1.out.slice(-800)}`);
  const e2 = e.run();
  say(e2.rc === 0 && count("count") === 1, `E · azonos fán + diffen a zöld kapu MÉGIS újrafutott (futás ${count("count")}) — a gyorsítótár nem működik`);
  say(e2.out.includes("zöld volt PONTOSAN"), "E · a kihagyott kapu nem mondja meg, hogy kihagyta és miért");
  say(count("modeaware") === 2, `E · a diffet/módot olvasó kapu gyorsítótárból jött (futás ${count("modeaware")}, 2 várt)`);
  // untracked file → no key → runs
  writeFileSync(path.join(e.dir, "stray.mjs"), "export {};\n");
  e.run();
  say(count("count") === 2, "E · követetlen fájl mellett is a gyorsítótárból jött (egy követetlen fájlt egy kapu importálhat)");
  rmSync(path.join(e.dir, "stray.mjs"));
  // a red run is never stored
  writeFileSync(path.join(e.out, "fail-flag"), "");
  writeFileSync(path.join(e.dir, "tracked.txt"), "v2\n");
  e.git("add", "tracked.txt");
  const e4 = e.run();
  say(e4.rc !== 0, `E · a bukó kapu nem bukott (rc=${e4.rc})`);
  rmSync(path.join(e.out, "fail-flag"));
  const before = count("flaky");
  e.run();
  say(count("flaky") === before + 1, "E · egy PIROS ítélet a gyorsítótárba került — a következő futás le sem futtatta a kaput");
  // commit-mode key == land-mode key for the same single commit (the case the cache is for).
  // The commit-time run is made BY GIT, as in real life: git prepends its exec-path to the hook's
  // PATH, and a guard that ran the hook itself both times never saw that (measured 2026-09-29:
  // 0 of 20 lands reused a single commit-time green).
  writeFileSync(path.join(e.dir, "tracked.txt"), "v2b\n");
  e.git("add", "tracked.txt");
  const cm0 = count("count");
  const cm = e.commitViaGit("v2");
  say(cm.rc === 0 && count("count") === cm0 + 1, `E · a git által futtatott hook nem futtatta le a kaput (rc=${cm.rc}, futás ${cm0}→${count("count")})\n${cm.out.slice(-800)}`);
  const c0 = count("count");
  const e6 = e.run({ LAND_RANGE: "HEAD~1...HEAD" });
  say(e6.rc === 0 && count("count") === c0, `E · a landolás (ugyanaz a fa + diff) nem használta a GIT által futtatott commitkori zöldet (futás ${c0}→${count("count")}) — eltér a két környezet (PATH?)`);
  // …but ONLY git's exec-path is dropped from the hashed PATH: any other PATH change runs again.
  const binDir = path.join(e.out, "bin");
  mkdirSync(binDir, { recursive: true });
  e.run({ LAND_RANGE: "HEAD~1...HEAD", PATH: `${binDir}:${cleanEnv().PATH ?? ""}` });
  say(count("count") === c0 + 1, `E · más PATH mellett is a gyorsítótárból jött (futás ${c0}→${count("count")}) — csak a git exec-path hagyható el`);
  // a FAILED diff (a range that does not exist) must not yield a key — it runs
  const c1 = count("count");
  e.run({ LAND_RANGE: "nincs-ilyen-ag...HEAD" });
  e.run({ LAND_RANGE: "nincs-ilyen-ag...HEAD" });
  say(count("count") === c1 + 2, "E · hibás land-tartományon (elhasaló git diff) a kapu a gyorsítótárból jött — az üres diff hash-e lett a kulcs");
  // a changed tree runs again
  writeFileSync(path.join(e.dir, "tracked.txt"), "v3\n");
  e.git("add", "tracked.txt");
  e.run();
  say(count("count") === c1 + 3, "E · megváltozott fán a kapu a gyorsítótárból jött");
  dispose(e);

  // ── F: the writer lane — marked writers overlap, the unmarked one waits for them ───────
  const f = prepare(v, LANE_GATES, "4");
  writeFileSync(path.join(f.out, "writers"), "scripts/lane1.mjs\nscripts/lane2.mjs\nscripts/strict1.mjs\n");
  const fr = f.run();
  say(fr.rc === 0, `F · a sávos futás kilépési kódja ${fr.rc} (0 várt)\n${fr.out.slice(-1200)}`);
  say(fr.out.includes("2 író-sávban"), "F · az összegző sor nem mondja meg, hány író futott a sávban");
  const lanes = new Map(
    fr.read("lane").trim().split("\n").filter(Boolean).map((l) => {
      const [name, a, b] = l.split(" ");
      return [name, [Number(a), Number(b)]] as const;
    }),
  );
  say(lanes.size === 3, `F · a három író kapuból ${lanes.size} futott le`);
  if (lanes.size === 3) {
    const l1 = lanes.get("lane1")!;
    const l2 = lanes.get("lane2")!;
    const st = lanes.get("strict1")!;
    const overlap = Math.min(l1[1], l2[1]) - Math.max(l1[0], l2[0]);
    say(overlap > 300, `F · a két JELÖLT író NEM futott párhuzamosan (átfedés ${overlap} ms) — a sáv nem működik`);
    say(st[0] >= Math.max(l1[1], l2[1]), `F · a JELÖLETLEN író a sávval EGYSZERRE futott (indult ${st[0] - Math.max(l1[1], l2[1])} ms-mal a sáv vége előtt)`);
  }
  dispose(f);

  // ── H: the reasoned self-overlap marker lets a script overlap itself; a bare one does not ─
  const h = runVariant(v, SELF_GATES, "4");
  say(h.rc === 0, `H · a futás nem zöld (rc=${h.rc})\n${h.out.slice(-800)}`);
  say(h.read("sameok-overlap") !== "", "H · az indokolt self-overlap-safe jelölésű szkript NEM fedett át önmagával — a jelölés hatástalan");
  say(h.read("samenr-overlap") === "", "H · az INDOK NÉLKÜLI jelölésű szkript önmagával átfedett — a jelölés indok nélkül is elég");
  dispose(h.fx);

  // ── I: longest first, from a durable history; unknown gates first; corrupt history ≠ failure ─
  const io = prepare(v, ORDER_GATES, "2");
  const hist = path.join(io.out, "history.json");
  writeFileSync(hist, JSON.stringify(ORDER_SEED));
  const i1 = io.run();
  say(i1.rc === 0, `I · a leghosszabb-először futás nem zöld (rc=${i1.rc})\n${i1.out.slice(-800)}`);
  const order = i1.read("order").trim().split("\n").filter(Boolean);
  say(order.length === 5, `I · az öt kapuból ${order.length} indult el`);
  const firstTwo = order.slice(0, 2).sort().join(",");
  say(firstTwo === "olong,onew", `I · az első két indított kapu ${firstTwo} (olong,onew várt: az előzmény nélküli és a leghosszabb) — sorrend: ${order.join(" ")}`);
  say(/leghosszabb-először \(4\/5 kapunak volt előzménye\)/.test(i1.out), "I · az összegző sor nem mondja meg, hány kapunak volt előzménye");
  let h1: Record<string, unknown> = {};
  try {
    h1 = JSON.parse(readFileSync(hist, "utf8"));
  } catch {
    h1 = {};
  }
  say(typeof h1["node scripts/onew.mjs"] === "number", `I · az előzmény nélküli kapu ideje nem került az előzménybe (${JSON.stringify(h1)})`);
  const longNow = h1["node scripts/olong.mjs"];
  say(typeof longNow === "number" && longNow < 100 && longNow > 1, `I · a lefutott kapu előzménye nem frissült (olong: ${String(longNow)}, 100-ról lefelé várt)`);
  say(!readdirSync(io.out).some((f) => f.endsWith(".tmp")) && readFileSync(hist, "utf8").trim().endsWith("}"), "I · az előzmény-fájl nem ép JSON-ként maradt hátra");
  writeFileSync(hist, "{sérült");
  const i2 = io.run();
  say(i2.rc === 0, `I · sérült előzmény-fájl mellett a futás nem zöld (rc=${i2.rc}) — a sérült előzmény = nincs előzmény\n${i2.out.slice(-600)}`);
  dispose(io);

  // ── J: a gate that never returns is killed after the limit — whole tree, loudly red ────────
  const jx = prepare(v, HANG_GATES, "4", true);
  const jt0 = Date.now();
  const j1 = jx.run({ CIT_GATE_JOB_SILENCE: JOB_LIMIT });
  const jSecs = (Date.now() - jt0) / 1000;
  say(j1.rc === 124, `J · a beragadt kapu futásának kilépési kódja ${j1.rc} (124 várt: időtúllépés) — ${jSecs.toFixed(0)} s\n${j1.out.slice(-1200)}`);
  say(jSecs < HANG_S - 5, `J · a futás ${jSecs.toFixed(0)} s-ig tartott — a ${JOB_LIMIT} s-os korlát nem vágta el a ${HANG_S} s-ig alvó kaput`);
  say(!j1.out.includes("✅ minden kapu zöld"), "J · időtúllépés mellett is kiírta a zöld záró sort");
  say(j1.out.includes(`IDŐTÚLLÉPÉS: a kapu ${JOB_LIMIT} s óta egy bájtot sem írt`), "J · a bukás nem mondja ki hangosan, hogy csend miatti időtúllépés volt, és mennyi után");
  say(/Utolsó kimenet:\n\s+│ ✓ HANG-LAST-LINE/.test(j1.out), "J · a bukás nem mutatja a kapu utolsó kimenetét");
  say(j1.out.includes("EZ A KAPU ELBUKOTT") && j1.out.includes("[pre-commit] hang…"), "J · az időtúllépés nem a gate_failed blokkal, a kapu nevével jelent meg");
  say(parIntervals(jx).length === 2, `J · a többi kapu nem futott le (par: ${parIntervals(jx).length}/2)`);
  const hangPids = j1.read("hang-pids").split(/\s+/).filter(Boolean).map(Number);
  say(hangPids.length === 2, `J · a beragadt kapu pid-jei nem olvashatók (${JSON.stringify(hangPids)})`);
  const survivors = hangPids.filter(pidAlive);
  say(survivors.length === 0, `J · a futtató zöld/piros jelentése után is ÉL a kapu folyamata: ${survivors.join(" ")} (a külön csoportú unoka = a Chromium esete)`);
  let jh: Record<string, unknown> = {};
  try {
    jh = JSON.parse(j1.read("history.json") || "{}");
  } catch {
    jh = {};
  }
  say(!("node scripts/hang.mjs" in jh), `J · az időtúllépés ideje a kapuidő-előzménybe került (${String(jh["node scripts/hang.mjs"])}) — a beragadás nem a kapu hossza`);
  const j2 = jx.run({ CIT_GATE_JOB_SILENCE: JOB_LIMIT });
  say(j2.rc === 124 && j1.read("hang-runs") === "xx", `J · a második futásban a beragadt kapu nem futott újra (rc=${j2.rc}, indulások ${j1.read("hang-runs").length}) — zöldként tárolódott?`);
  dispose(jx);
  // A slow gate that keeps printing is progressing: green past the silence limit; the total cap stops it.
  const tx = prepare(v, TRICKLE_GATES, "4");
  const t1 = tx.run({ CIT_GATE_JOB_SILENCE: JOB_LIMIT });
  say(t1.rc === 0 && !t1.out.includes("IDŐTÚLLÉPÉS"), `J · a LASSÚ, de másodpercenként író kapu (7 s, csend-korlát ${JOB_LIMIT} s) HAMIS PIROS lett (rc=${t1.rc}) — a korlát a teljes időt méri, nem a csendet\n${t1.out.slice(-600)}`);
  const t2 = tx.run({ CIT_GATE_JOB_SILENCE: JOB_LIMIT, CIT_GATE_JOB_MAX: "4" });
  say(t2.rc === 124 && t2.out.includes("teljes-idő plafon: CIT_GATE_JOB_MAX=4 s"), `J · a 4 s-os teljes-idő plafon nem állította meg a 7 s-ig író kaput (rc=${t2.rc})\n${t2.out.slice(-600)}`);
  dispose(tx);
  const px = prepare(v, POOLED_GATES, "4");
  const p1 = px.run({ CIT_GATE_JOB_SILENCE: POOL_SILENCE });
  const units = [...p1.out.matchAll(/^egység (\d+)$/gm)].map((m) => m[1]).join(",");
  const want = Array.from({ length: 20 }, (_, i) => i).join(",");
  say(p1.rc === 0 && !p1.out.includes("IDŐTÚLLÉPÉS"), `J · a PUFFERELŐ, de szívverő poolos kapu (20 s kimenet nélkül, egységenként szívverés, csend-korlát ${POOL_SILENCE} s) HAMIS PIROS lett (rc=${p1.rc}) — a szívverés nem számít haladásnak\n${p1.out.slice(-600)}`);
  say(units === want, `J · a poolos kapu kimenete megváltozott (egységek: „${units}”, „${want}” várt) — a szívverés nem nyúlhat a kimenethez`);
  dispose(px);

  // ── M: hourly keep-going + red hand-off ─────────────────────────────────────────────────
  {
    const m = prepare(v, HOURLY_RED_GATES, "2");
    const rd = (f: string): string => {
      try {
        return readFileSync(path.join(m.out, f), "utf8");
      } catch {
        return "";
      }
    };
    const mn = (f: string): number => rd(f).length;
    const red = path.join(m.out, "red-out");
    const m1 = m.run({ LAND_RANGE: "HEAD~1...HEAD", CIT_GATE_HOURLY: "1", CIT_GATE_JOBS: "2", CIT_GATE_RETRY: "0", CIT_GATE_RED_OUT: red });
    const handed = existsSync(red) ? readdirSync(red).filter((f) => f.endsWith(".argv")).map((f) => readFileSync(path.join(red, f), "utf8").split("\0")[1]).sort() : [];
    say(m1.rc !== 0, `M · két piros kapu mellett az óránkénti futás ZÖLDEN zárult (rc=${m1.rc})`);
    say(mn("hgreen") === 1, `M · az óránkénti átadó módban a futtató az első piros után NEM indította el a hátralévő kaput (hgreen=${mn("hgreen")}) — a többi kapu ítélet nélkül maradt\n${m1.out.slice(-600)}`);
    say(handed.join(",") === "scripts/hred5.mjs,scripts/hred7.mjs", `M · nem PONTOSAN a két piros kapu adódott át (${handed.join(",") || "semmi"})`);
    say(rd("red-out/DONE") === "3\t2\n", `M · a DONE jel hiányzik vagy hamis („${rd("red-out/DONE").trim()}”, „3<tab>2” várt) — az óránkénti szkript nem tudhatja, hogy minden kapu ítéletet kapott`);
    // The handed-over dir re-runs exactly the red ones (a direct runner call, as gate-hourly.sh does).
    const env = { ...cleanEnv(), FIX_OUT: m.out, CIT_GATE_SLOTS: m.slots, CIT_GATE_HISTORY_FILE: path.join(m.out, "history.json"), CIT_GATE_RETRY_LOG: path.join(m.out, "retries.log"), LAND_RANGE: "HEAD~1...HEAD", CIT_GATE_HOURLY: "1", CIT_GATE_JOBS: "2", CIT_GATE_RETRY: "0", CIT_GATE_RED_OUT: path.join(m.out, "red-out-2") };
    const m2 = spawnSync("node", [path.join(m.dir, "scripts/lib/gate-runner.mjs"), red, m.dir], { env, encoding: "utf8", timeout: 120_000 });
    say(m2.status === 3 && mn("hred7") === 2 && mn("hred5") === 2 && mn("hgreen") === 1, `M · az átadott piros kapuk újrafuttatása nem pontosan a két pirosat futtatta (rc=${m2.status}, hred7=${mn("hred7")} hred5=${mn("hred5")} hgreen=${mn("hgreen")})\n${(m2.stdout ?? "").slice(-400)}`);
    // Outside hourly mode CIT_GATE_RED_OUT is ignored: the commit/land still stops at the first red.
    const m3 = m.run({ LAND_RANGE: "HEAD~1...HEAD", CIT_FULL_LAND: "1", CIT_GATE_JOBS: "2", CIT_GATE_RETRY: "0", CIT_GATE_RED_OUT: path.join(m.out, "red-out-3") });
    say(m3.rc !== 0 && !existsSync(path.join(m.out, "red-out-3")), `M · land-módban a CIT_GATE_RED_OUT hatott (rc=${m3.rc}) — az átadó mód csak óránként élhet`);
    dispose(m);
  }

  // ── K: commit mode defers browser gates; the land runs only the land-blocking ones; the hourly
  // run only the others; CIT_FULL_COMMIT=1 / CIT_FULL_LAND=1 run all ───────────────────────
  const k = prepare(v, BROWSER_GATES, "4");
  const kn = (f: string): number => {
    try {
      return readFileSync(path.join(k.out, f), "utf8").length;
    } catch {
      return 0;
    }
  };
  const kState = (): string => `browser=${kn("browser")} browserblock=${kn("browserblock")} count=${kn("count")}`;
  const kc = k.run();
  say(kc.rc === 0 && kState() === "browser=0 browserblock=0 count=1", `K · commit-módban egy böngészős kapu lefutott, vagy a sima nem (rc=${kc.rc}, ${kState()})\n${kc.out.slice(-800)}`);
  say(/⏭ 1 böngészős kapu a LAND-en fut[^\n]*browserblock/.test(kc.out), "K · a land-blocking kapu halasztása nem hangos: nincs „⏭ … a LAND-en fut” sor a nevével");
  say(/⏭ 1 böngészős kapu NEM blokkol: óránként fut[^\n]*browser/.test(kc.out), "K · a jelöletlen böngészős kapu commit-módban nem „óránként fut” sorral halasztódott");
  const kl = k.run({ LAND_RANGE: "HEAD~1...HEAD" });
  say(kl.rc === 0 && kState() === "browser=0 browserblock=1 count=2", `K · LAND-módban a jelöletlen böngészős kapu lefutott, vagy a land-blocking / sima nem (rc=${kl.rc}, ${kState()}; browser=0 browserblock=1 count=2 várt)\n${kl.out.slice(-800)}`);
  say(/⏭ 1 böngészős kapu NEM blokkol: óránként fut az origin\/main-en[^\n]*browser/.test(kl.out), "K · LAND-módban a ki nem futtatott böngészős kapu nincs HANGOSAN kiírva („⏭ … óránként fut” a nevével)");
  const kh = k.run({ LAND_RANGE: "HEAD~1...HEAD", CIT_GATE_HOURLY: "1" });
  say(kh.rc === 0 && kState() === "browser=1 browserblock=1 count=2", `K · az óránkénti mód nem PONTOSAN a land-en nem futó böngészős kaput futtatta (rc=${kh.rc}, ${kState()}; browser=1 browserblock=1 count=2 várt)\n${kh.out.slice(-800)}`);
  const kf = k.run({ CIT_FULL_COMMIT: "1" });
  say(kf.rc === 0 && kState() === "browser=2 browserblock=2 count=3", `K · CIT_FULL_COMMIT=1 mellett nem futott le minden kapu commitnál (rc=${kf.rc}, ${kState()})`);
  const kfl = k.run({ LAND_RANGE: "HEAD~1...HEAD", CIT_FULL_LAND: "1" });
  say(kfl.rc === 0 && kState() === "browser=3 browserblock=3 count=4", `K · CIT_FULL_LAND=1 mellett a land nem futtatott le minden kaput (rc=${kfl.rc}, ${kState()})`);
  dispose(k);
  // …and no gate the REAL hook runs only in commit mode may be a browser gate: the land would
  // never run it, so deferring it would drop it for good.
  const commitOnly = [...v.hook.matchAll(/^if \[ -z "\$\{LAND_RANGE:-\}" \][^\n]*\n([\s\S]*?)^fi$/gm)];
  say(
    // every CODE line testing for an empty LAND_RANGE (comments mention the form too)
    commitOnly.length === v.hook.split("\n").filter((l) => !l.trimStart().startsWith("#") && l.includes('[ -z "${LAND_RANGE')).length,
    "K · a hook egy commit-módú (LAND_RANGE-üres) feltételét az őr nem tudta blokként kiolvasni — a böngészős-kapu tilalom nem mérhető rajta",
  );
  for (const blk of commitOnly) {
    for (const m of blk[0].matchAll(/scripts\/[\w./-]+\.(?:mts|mjs|ts|js)/g)) {
      let src = "";
      try {
        src = readFileSync(path.join(ROOT, m[0]), "utf8");
      } catch {}
      say(!/playwright|chromium/i.test(src), `K · a(z) ${m[0]} CSAK commit-módban fut (LAND_RANGE-üres blokk), mégis böngészős kapu — commitnál halasztódna, a land pedig sosem futtatja`);
    }
  }

  // ── L: a failed gate runs ONCE more; green re-run = green, loudly; red re-run = red, with both ──
  const l = prepare(v, RETRY_GATES, "4");
  const l1 = l.run();
  say(l1.rc === 0, `L · az első futásban bukó, újrafuttatva zöld kapu a futást PIROSRA vitte (rc=${l1.rc}) — nincs újrafuttatás\n${l1.out.slice(-800)}`);
  say(l1.read("flip") === "xx", `L · a bukó kapu nem pontosan egyszer futott újra (indulások: ${l1.read("flip").length}, 2 várt)`);
  say(l1.out.includes("ÚJRAFUTTATVA, ZÖLD") && l1.out.includes("FLIP-FIRST-FAIL"), "L · a zöld újrafuttatás nem hangos: nincs „↻ ÚJRAFUTTATVA, ZÖLD” sor az első hiba kimenetével");
  say(/1 újrafuttatva \(1 lett zöld\)/.test(l1.out), "L · az összegző sor nem mondja meg, hány kapu futott újra és hány lett zöld");
  say(/ZÖLD-ÚJRA\tnode scripts\/flip\.mjs\trc=6\t.*FLIP-FIRST-FAIL/.test(l1.read("retries.log")), `L · az újrafuttatás nem került a statisztika-naplóba (${JSON.stringify(l1.read("retries.log"))})`);
  say(l1.read("count") === "x", `L · a zöld kapu is újrafutott (count: ${l1.read("count").length})`);
  dispose(l);
  const la = prepare(v, ALWAYS_GATES, "4");
  const la1 = la.run();
  say(la1.rc === 9, `L · a mindig bukó kapu kilépési kódja ${la1.rc} (9 várt)\n${la1.out.slice(-800)}`);
  say(la1.read("always") === "xx", `L · a mindig bukó kapu nem pontosan egyszer futott újra (indulások: ${la1.read("always").length})`);
  say(la1.out.includes("ÚJRAFUTTATÁSBAN is bukott") && la1.out.includes("ALWAYS-BAD-1") && la1.out.includes("ALWAYS-BAD-2"), "L · a piros újrafuttatás kimenete nem mutatja MINDKÉT futást (az első hibáját és a másodikét)");
  say(/PIROS-ÚJRA\tnode scripts\/always\.mjs\trc=9/.test(la1.read("retries.log")), "L · a piros újrafuttatás nem került a statisztika-naplóba");
  const la2 = la.run({ CIT_GATE_RETRY: "0" });
  say(la2.rc === 9 && la1.read("always") === "xxx", `L · CIT_GATE_RETRY=0 mellett is újrafutott (indulások: ${la1.read("always").length}, 3 várt)`);
  dispose(la);

  // ── G: machine-wide slots — across runners, deadlock-free, released on death ──────
  // Two runners, ONE shared slot: their four 1.2 s gates must never overlap, both must finish.
  const f1 = prepare(v, SLOT_GATES, "4");
  const f2 = prepare(v, SLOT_GATES, "4");
  const shared = { CIT_GATE_SLOTS: f1.slots, CIT_GATE_SLOT_COUNT: "1" };
  const [r1, r2] = await Promise.all([f1.start(shared), f2.start(shared)]);
  say(r1.rc === 0 && r2.rc === 0, `G · két futtató egy sloton: kilépési kódok ${r1.rc}/${r2.rc} (0/0 várt — holtpont vagy bukás)\n${(r1.out + r2.out).slice(-800)}`);
  const iv = [...parIntervals(f1), ...parIntervals(f2)].sort((x, y) => x[1] - y[1]);
  say(iv.length === 4, `G · a négy par-kapuból ${iv.length} futott le`);
  let overlaps = 0;
  for (let i = 1; i < iv.length; i++) if (iv[i][1] < iv[i - 1][2]) overlaps++;
  say(overlaps === 0, `G · EGY gépi slot mellett ${overlaps} kapu-pár fedett át futtatók KÖZÖTT — a slot nem gép-szintű`);
  const waits = [r1.out, r2.out].map((o) => Number((o.match(/várt rá összesen (\d+) s/) ?? [])[1] ?? -1));
  say(Math.max(...waits) >= 1, `G · a várakozás nem jelenik meg az összegző sorban (várt: ${waits.join("/")} s, ≥1 várt)\n${(r1.out + r2.out).slice(-600)}`);
  dispose(f1);
  dispose(f2);
  // Kill -9 the runner while it holds the only slot: the kernel must release it, no cleanup.
  const f3 = prepare(v, SLOW_GATES, "4");
  const p3 = f3.start({ CIT_GATE_SLOT_COUNT: "1" });
  let held = false;
  for (let i = 0; i < 100 && !held; i++) {
    await sleep(50);
    held = existsSync(path.join(f3.slots, "0")) && !slotFree(f3.slots, 0);
  }
  say(held, "G · a lassú kapu alatt a slot nem volt foglalt (a kill-teszt tárgya hiányzik)");
  const pid = Number(spawnSync("pgrep", ["-f", `gate-runner.mjs .* ${f3.dir}$`], { encoding: "utf8" }).stdout.trim().split("\n")[0]);
  say(pid > 0, "G · a futtató pid-je nem található a kill-teszthez");
  if (pid > 0) process.kill(pid, "SIGKILL");
  let freed = false;
  for (let i = 0; i < 40 && !freed; i++) {
    await sleep(50);
    freed = slotFree(f3.slots, 0);
  }
  say(freed, "G · kill -9 után a slot 2 s-en belül NEM szabadult fel — a zár a futtató halálát túlélte");
  const r3 = await p3;
  say(r3.rc !== 0, `G · a megölt futtató hookja ZÖLDEN zárult (rc=${r3.rc})`);
  dispose(f3);
  // A nested runner (started under a held slot) asks for none; CIT_GATE_SLOTS=0 still gates.
  const f4 = prepare(v, SLOT_GATES, "4");
  const r4 = f4.run({ CIT_GATE_SLOT_HELD: "3" });
  say(r4.rc === 0 && !existsSync(path.join(f4.slots, "0")), `G · a slot alatt indított beágyazott futtató mégis slotot kért (rc=${r4.rc})`);
  const r5 = f4.run({ CIT_GATE_SLOTS: "0" });
  say(r5.rc === 0 && r5.out.includes("gépi slot nélkül") && parIntervals(f4).length === 4, `G · CIT_GATE_SLOTS=0 mellett a futtató nem kapuzott ugyanúgy (rc=${r5.rc})`);
  dispose(f4);
  return bad;
}

const shipped: Variant = { hook: hookText, runner: runnerText, preload: preloadText, withFlush: true };

function mutate(label: string, src: string, from: string, to: string): string {
  if (!src.includes(from)) {
    console.log(`⛔ AZ ÖNTESZT NEM TUDOTT VISSZARONTANI (${label}): a minta nincs meg — az őr nem a szállított alakot méri.`);
    process.exit(1);
  }
  return src.split(from).join(to);
}

if (SELF_TEST) {
  const reds: [string, Variant][] = [
    ["csak-olvasó opció ki", { ...shipped, runner: mutate("ro", runnerText, "-c default_transaction_read_only=on", "-c application_name=x") }],
    ["író-jelölő ki", { ...shipped, preload: mutate("mark", preloadText, 'if (!err || err.code !== "25006") return;', "return;") }],
    ["flush-őr ki", { ...shipped, hook: mutate("flush", hookText, "      rm -rf \"$GATE_JOBS\"\n      exit 1\n", "      rm -rf \"$GATE_JOBS\"\n") }],
    ["szkript-kizárás ki", { ...shipped, runner: mutate("busy", runnerText, "if (exclusive && busy.has(job.script)) continue;", "") }],
    ["bukás-kiírás ki", { ...shipped, hook: mutate("print", hookText, '    cat "$out" >"$GATE_LOG"\n', "    : >\"$GATE_LOG\"\n") }],
    ["piros ítélet is a gyorsítótárba", { ...shipped, runner: mutate("red-store", runnerText, "function show(job, r) {\n", "function show(job, r) {\n  storePass(job);\n") }],
    ["diffet olvasó kapu is gyorsítótárazva", { ...shipped, runner: mutate("reads-diff", runnerText, 'if (READS_DIFF.test(readFileSync(file, "utf8"))) return null;', "") }],
    ["pipefail ki a kulcs-diffből", { ...shipped, hook: mutate("pipefail", hookText, "diffsum=$(set -o pipefail; ", "diffsum=$(") }],
    ["követetlen-fájl feltétel ki", { ...shipped, hook: mutate("untracked", hookText, '[ -z "$(git status --porcelain', '[ -z "$(true || git status --porcelain') }],
    ["a sáv-jelölés vak", { ...shipped, runner: mutate("lane-mark", runnerText, 'const LANE_MARK = "// gate-lane: own-fixture-only";', 'const LANE_MARK = "// gate-lane: nincs-ilyen";') }],
    ["minden író a sávba", { ...shipped, runner: mutate("lane-all", runnerText, "const lane = serial.filter((j) => laneMarked(j));", "const lane = serial.filter(() => true);") }],
    ["a git exec-path is a hash-elt PATH-ban", { ...shipped, runner: mutate("git-path", runnerText, 'if (k !== "PATH" || !GIT_EXEC_PATH) return v;', "return v;") }],
    ["a teljes PATH kihagyva a hash-ből", { ...shipped, runner: mutate("path-all", runnerText, 'if (k !== "PATH" || !GIT_EXEC_PATH) return v;', 'if (k === "PATH") return ""; if (!GIT_EXEC_PATH) return v;') }],
    ["a self-overlap jelölés hatástalan", { ...shipped, runner: mutate("self-off", runnerText, "const exclusive = !selfOverlapSafe(job);", "const exclusive = true;") }],
    ["indok nélküli self-overlap jelölés is elég", { ...shipped, runner: mutate("self-noreason", runnerText, ".trim().length >= 20)", ".trim().length >= 0)") }],
    ["gépi slot ki", { ...shipped, runner: mutate("slot", runnerText, "const slot = held ?? (await acquireSlot());", "const slot = null;") }],
    ["a slot nem szabadul a futtató halálával", { ...shipped, runner: mutate("holder", runnerText, '"echo 1; exec cat"', '"echo 1; exec sleep 30"') }],
    ["a leghosszabb-először rendezés ki", { ...shipped, runner: mutate("lpt", runnerText, "queue.splice(0, queue.length, ...longestFirst(queue));", "") }],
    ["az előzmény nélküli kapu hátra sorolva", { ...shipped, runner: mutate("lpt-unknown", runnerText, ": Infinity; // unknown = first", ": -1; // unknown = first") }],
    ["a csend-korlát ki", { ...shipped, runner: mutate("silence", runnerText, "if (now - lastGrowth >= JOB_SILENCE_S * 1000)", "if (false)") }],
    ["teljes idő a csend helyett", { ...shipped, runner: mutate("total", runnerText, "        lastGrowth = now;\n", "") }],
    ["a szívverés ki", { ...shipped, runner: mutate("heartbeat", runnerText, "    env.CIT_GATE_HEARTBEAT = beat;\n", "") }],
    ["a teljes-idő plafon ki", { ...shipped, runner: mutate("max", runnerText, "else if (now - t0 >= JOB_MAX_S * 1000)", "else if (false)") }],
    ["csak a közvetlen gyerek ölve", { ...shipped, runner: mutate("tree", runnerText, "const seen = new Set(processTree(root));", "const seen = new Set([root]);") }],
    ["a böngészős kapu a land-en is blokkol", { ...shipped, runner: mutate("off-land", runnerText, "const OFF_LAND = !!process.env.LAND_RANGE && ", "const OFF_LAND = false && ") }],
    ["a land-blocking jelölés hatástalan", { ...shipped, runner: mutate("land-block", runnerText, "const hourlyGate = (job) => browserGate(job) && !landBlocking(job);", "const hourlyGate = (job) => browserGate(job);") }],
    ["az óránkénti átadó mód is megáll az első pirosnál", { ...shipped, runner: mutate("hourly-halt", runnerText, "const halted = () => failed.length > 0 && !RED_OUT;", "const halted = () => failed.length > 0;") }],
    ["a piros kapuk nem adódnak át", { ...shipped, runner: mutate("red-handoff", runnerText, "if (existsSync(from)) copyFileSync(from, path.join(RED_OUT, `${id}${ext}`));", "") }],
    ["az óránkénti mód mindent futtat", { ...shipped, runner: mutate("hourly-all", runnerText, "if (HOURLY && !hourlyGate(j)) {", "if (false) {") }],
    ["az újrafuttatás ki", { ...shipped, runner: mutate("retry-off", runnerText, "if (!RETRY || r1.rc === 0", "if (true || r1.rc === 0") }],
    ["időtúllépés is újrafut", { ...shipped, runner: mutate("retry-timeout", runnerText, "r1.rc === 0 || r1.timedOut ||", "r1.rc === 0 ||") }],
    ["a commit-módú halasztás ki", { ...shipped, runner: mutate("defer-off", runnerText, "if (COMMIT_MODE && browserGate(j)) {", "if (false) {") }],
    ["a beragadás a kapuidő-előzménybe kerül", { ...shipped, runner: mutate("timeout-history", runnerText, "times.filter(([, , , hung]) => !hung)", "times") }],
  ];
  let ok = true;
  for (const [name, v] of reds) {
    const bad = await audit(v);
    console.log(`${bad.length ? "✅ piros, ahogy kell" : "⛔ ZÖLD MARADT"} — ${name}${bad.length ? ` (${bad.length} sértés; első: ${bad[0].split("\n")[0]})` : ""}`);
    if (!bad.length) ok = false;
  }
  if (!ok) {
    console.log("⛔ gate-runner-check ÖNTESZT: legalább egy visszarontás ZÖLD maradt — az őr vak rá.");
    process.exit(1);
  }
  console.log("✅ gate-runner-check önteszt: mind a harminchárom visszarontás pirosat adott.");
  process.exit(0);
}

let bad = await audit(shipped);
// LOAD RULE (2026-12-03: three land runs red on this gate at load 40–55, each time a DIFFERENT timing line —
// A overlap, J "the others did not finish"): the scenarios measure wall-clock overlap and timeouts. On an
// overloaded machine the whole audit runs again, at most twice; a contract break fails EVERY run, a timing miss
// does not — so only a run that is green from start to end makes the gate green.
const overloaded = (): boolean => loadavg()[0]! > cpus().length * 2;
for (let i = 0; i < 2 && bad.length && overloaded(); i++) {
  console.log(`↻ gate-runner-check: ${bad.length} sértés terhelt gépen (load ${loadavg()[0]!.toFixed(0)}) — a teljes ellenőrzés újra (${i + 2}/3)`);
  bad = await audit(shipped);
}
if (bad.length) {
  console.log(`⛔ gate-runner-check: ${bad.length} sértés`);
  for (const b of bad) console.log(`   · ${b}`);
  process.exit(1);
}
console.log("✅ gate-runner-check: a párhuzamos futtató mind a tizenhárom forgatókönyvben (A–M) tartja a soros hook szerződését, az író-sávval, a gépi slottal, a land-mentes böngészős kapukkal és az egyszeri újrafuttatással együtt.");
