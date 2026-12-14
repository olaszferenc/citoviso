// long-work-check — a konzol és a public szerver CSAK rövid kérést szolgál ki; minden hosszú
// munka bejegyzett feladat-fajta, a dolgozó végzi (ADR-0513, tulaj 2026-11-28: „minden hosszú
// munka a dolgozóba”; folytatja az ADR-0497-et).
//
// Miért: a konzol folyamatában futó hosszú munkát (felderítés, mock-generálás, szöveg-újraírás)
// minden konzol-restart — minden deploy — megölte, és a memóriában tartott állapota (Map) vele
// együtt veszett el; a recopy ráadásul a fájlt előbb írta, a DB-t egy AI-hívással később, így
// egy restart közte elcsúsztatta a kettőt. A dolgozó (src/worker/main.ts) a DB-ből folytatja.
//
// Amit állít (forrás-szinten, DB és hálózat nélkül, ~1 s):
//   ① src/console/** és src/server/** alatt nincs child_process (ALLOW: indoklással)
//   ② ugyanott nincs a hosszú munka függvénye (generateEngineMock, generateMock, recopyArtifact,
//      runStaggered, run.ts-indítás) — ezek CSAK a feladat-fajta registryn át (src/worker/kinds.ts)
//   ③ ugyanott minden elengedett háttér-hívás (`void …(`, `void (async`, `void import(`) és minden
//      ismert háttér-indító (startHeroShot, requestLanguagePack, startOutreachPair,
//      runDomainProvisioning, warmApprovalShots, approvalShot) az ALLOW-listán van, okkal
//   ④ ugyanott nincs modulszintű futás-állapot (Map/Set: generating, recopying, outcome, running,
//      jobs, inflight…) — ALLOW: rövid cache-dedup, okkal
//   ⑤ a registry teljes: minden fajta deklarálja az egységet, az idempotencia-kulcsot, a folytatás
//      módját, a mellékhatásokat (mind okkal), a gyerek-szkript létezik; a migráció CHECK-je
//      pontosan a registry fajtáit engedi; a dolgozó a registryből indít, sávonként
//   ⑥ az áthelyezett utak: a konzol a generálást és a recopyt SORBA TESZI (enqueueWork)
//   ⑦ recopy: a fájl és a DB nem csúszhat el — ideiglenes fájl → DB-commit (a lap hash-ével) →
//      rename; a job előbb befejezi a félbemaradt írást. Generálás: az artefaktum-azonosító a
//      jobból és a sablonból SZÁRMAZIK (a folytatott egység nem csinál második mockot)
//   ⑧ modem (MMS+SMS): a konzolból indított pár sor-módban (MMS_PROVIDER=queue) csak az
//      mms_outbox-ba ír; más módban a claim (mms_sent_at) a küldés ELŐTT áll — restart nem küld kétszer
//
//   npx tsx scripts/long-work-check.mts
//   npx tsx scripts/long-work-check.mts --self-test
//     ⛔ NEGATÍV FUTÁS (visszarontás): ugyanezek az állítások a RÉGI forrásra (c3f6cafc: a konzol
//     in-process startGenerateRun / void recopyArtifact mintája, a fájlt előbb író recopy, a
//     régi registry nélküli dolgozó) és szintetikus rossz mintákra (spawn a konzolban, elengedett
//     hosszú hívás, mellékhatás ok nélkül) → mindnek PIROSNAK kell lennie.
//
// A viselkedés valós folyamatokkal: scripts/work-restart-probe.mts (konzol-restart, kill -9,
// deploy-jelző, minden fajtára — 0 elveszett, 0 duplikátum, 0 elcsúszott fájl).

// gate-runner: land-blocking

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const SELF_TEST = process.argv.includes("--self-test");
const LEGACY = "c3f6cafc"; // origin/main before ADR-0513: in-process generation + fire-and-forget recopy
const ROOT = path.join(import.meta.dirname, "..");
let failures = 0;
function check(name: string, ok: boolean, detail?: unknown): void {
  const want = SELF_TEST ? !ok : ok;
  if (want) console.log(`  ✓ ${name}${SELF_TEST ? " (helyesen PIROS a régi/rossz mintán)" : ""}`);
  else {
    failures++;
    console.log(
      `  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}${SELF_TEST ? " ← az önteszten ZÖLD maradt: ez az állítás nem mér semmit" : ""}`,
    );
  }
}
const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");
const legacy = (p: string) => execFileSync("git", ["show", `${LEGACY}:${p}`], { cwd: ROOT, encoding: "utf8" });

// ── the narrow ALLOW lists (file → token → reason) ───────────────────────────────────────────
const ALLOW_CHILD_PROCESS: Record<string, string> = {
  "src/console/treeFreshness.ts": "read-only `git -C <main tree>` with a 5 s timeout (the test surface's freshness banner) — nothing to continue",
};
const ALLOW_BACKGROUND: Record<string, Record<string, string>> = {
  "src/console/scrapeJob.ts": {
    "(async": "language-pack seed in the background: seconds, advisory-locked, idempotent; generateEngineMock re-ensures it",
    requestLanguagePack: "the same seed (one run per language, never awaited)",
  },
  "src/console/data.ts": { checkShadowView: "one DB judgement after a timer; a restart leaves it to the backfill (fastClock.ts)" },
  "src/console/keyDeath.ts": { import: "one alert dispatch (mail + SMS), not work" },
  "src/console/approvalQueue.ts": {
    "p.finally": "the screenshot cache's in-flight dedupe cleanup",
    approvalShot: "approval-card screenshot (seconds, file cache) — lost on restart = rendered on the next view",
    warmApprovalShots: "the same screenshots pre-warmed",
    refreshPending: "stale-while-revalidate of the waiting-list snapshot: one read-only query (~5 s), lost on restart = rebuilt by the next request",
  },
  "src/console/qaQueue.ts": {
    refresh: "stale-while-revalidate of the quality colleagues' queue snapshot (ADR-0573): one read-only listPendingApprovals (~5 s), lost on restart = rebuilt by the next request",
  },
  "src/console/server.ts": {
    alertWebhookFailure: "one alert mail (rate-limited), not work",
    "(async": "boot-time language-pack sync: seconds, idempotent, re-runs at every boot",
    startHeroShot: "hero PNG render 2–6 s, cache keyed by artifact id + file mtime (ADR-0203); a restart = the next page view restarts it",
    startOutreachPair: "modem pair: queue mode only inserts mms_outbox (the relay sends); other modes claim mms_sent_at BEFORE sending — never twice; the SMS half is finished by pairRepair",
    approvalShot: "approval-card screenshot (seconds, file cache)",
    cachedPendingApprovals: "boot-time warm of the waiting-list snapshot: read only, seconds, rebuilt on demand",
    warmConsoleSnapshots: "boot-time warm of the pages' read-only snapshots (swrCache.ts), one after the other; lost on restart = the next boot warms again",
  },
  "src/console/swrCache.ts": {
    tick: "the snapshot refresher (2026-12-14): read-only recounts of the pages' numbers, one at a time; holds no state a restart could lose",
  },
  "src/console/leadListWorker.ts": {
    listLeadPage: "boot-time warm of the list thread's lead-row snapshot: one read-only query, rebuilt by the next list",
  },
  "src/server/public.ts": {
    "(async": "boot-time language-pack sync: seconds, idempotent, re-runs at every boot",
    runDomainProvisioning: "persisted state machine (ADR-0071): every step is stored before the next; the resume timer (scripts/resume-domains.mts) continues it — the in-request kick only shortens the wait",
  },
};
const ALLOW_STATE: Record<string, Record<string, string>> = {
  "src/console/approvalQueue.ts": { shotInFlight: "screenshot dedupe of concurrent requests (seconds), no run state" },
  "src/console/photoProxy.ts": { inflight: "photo-fetch dedupe of concurrent requests, no run state" },
};

const LONG_FNS = ["generateEngineMock", "generateMock", "recopyArtifact", "runStaggered"];
const BG_STARTERS = ["startHeroShot", "requestLanguagePack", "startOutreachPair", "runDomainProvisioning", "warmApprovalShots", "approvalShot"];
const STATE_NAME = /generat|recopy|running|outcome|^jobs$|inflight/i;

/** Source without comments (line + block) and without string/template contents — code only. */
function codeOnly(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1")
    .replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, '""');
}

interface Finding {
  readonly file: string;
  readonly token: string;
  readonly line: number;
}

function lineOf(src: string, idx: number): number {
  return src.slice(0, idx).split("\n").length;
}

export function scanSources(files: ReadonlyMap<string, string>): { child: Finding[]; long: Finding[]; bg: Finding[]; state: Finding[] } {
  const child: Finding[] = [];
  const long: Finding[] = [];
  const bg: Finding[] = [];
  const state: Finding[] = [];
  for (const [file, raw] of files) {
    const src = codeOnly(raw);
    // ① child_process — the import names a module, so look at the raw text of import lines
    for (const m of raw.matchAll(/^\s*import[^\n]*from\s+["'](?:node:)?child_process["']|require\(\s*["'](?:node:)?child_process["']\s*\)|import\(\s*["'](?:node:)?child_process["']\s*\)/gm)) {
      if (!ALLOW_CHILD_PROCESS[file]) child.push({ file, token: "child_process", line: lineOf(raw, m.index!) });
    }
    if (/["']src\/scraper\/run\.ts["']|scraper\/run\.ts/.test(raw) && /spawn|execFile|fork/.test(src)) {
      child.push({ file, token: "run.ts-indítás", line: 0 });
    }
    // ② the long functions themselves
    for (const fn of LONG_FNS) {
      for (const m of src.matchAll(new RegExp(`\\b${fn}\\b`, "g"))) long.push({ file, token: fn, line: lineOf(src, m.index!) });
    }
    // ③ released background calls
    for (const m of src.matchAll(/\bvoid\s+(\(\s*async|\(\s*\(|import\s*\(|[A-Za-z_$][\w$.]*)\s*\(/g)) {
      const token = m[1]!.replace(/\s+/g, "").replace(/^\(\(/, "(async");
      if (/^res\./.test(token)) continue; // `void res.end(…)` — a synchronous response write, not background work
      if (!ALLOW_BACKGROUND[file]?.[token]) bg.push({ file, token, line: lineOf(src, m.index!) });
    }
    for (const fn of BG_STARTERS) {
      for (const m of src.matchAll(new RegExp(`(?<![\\w$.])${fn}\\s*\\(`, "g"))) {
        // a declaration or an awaited call is not a released one
        const before = src.slice(Math.max(0, m.index! - 40), m.index!);
        if (/(?:function|await|return)\s*$/.test(before)) continue;
        if (!ALLOW_BACKGROUND[file]?.[fn]) bg.push({ file, token: fn, line: lineOf(src, m.index!) });
      }
    }
    // ④ module-level run state
    for (const m of src.matchAll(/^(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=\s*new\s+(?:Map|Set)\b/gm)) {
      const name = m[1]!;
      if (STATE_NAME.test(name) && !ALLOW_STATE[file]?.[name]) state.push({ file, token: name, line: lineOf(src, m.index!) });
    }
  }
  return { child, long, bg, state };
}

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(path.join(ROOT, dir))) {
    const rel = path.join(dir, e);
    if (statSync(path.join(ROOT, rel)).isDirectory()) walk(rel, out);
    else if (rel.endsWith(".ts")) out.push(rel);
  }
  return out;
}

const fmt = (fs: Finding[]) => fs.map((f) => `${f.file}:${f.line} ${f.token}`);

// ── ①–④ the console and the public server ─────────────────────────────────────────────────────
console.log("①–④ src/console/** és src/server/**: rövid kérés, hosszú munka csak a registryn át");
{
  const files = new Map<string, string>();
  for (const f of [...walk("src/console"), ...walk("src/server")]) files.set(f, read(f));
  if (SELF_TEST) {
    // the old console (before ADR-0513) + synthetic bad patterns
    files.set("src/console/server.ts", legacy("src/console/server.ts"));
    files.set("src/console/zz-bad-spawn.ts", 'import { spawn } from "node:child_process";\nspawn(process.execPath, ["src/scraper/run.ts"]);\n');
    files.set("src/server/zz-bad-bg.ts", "export function go(id: string) {\n  void longThing(id);\n  startHeroShot(id);\n}\nconst runningJobs = new Map<string, number>();\n");
  }
  const r = scanSources(files);
  check("① nincs child_process (csak az indokolt kivétel)", r.child.length === 0, fmt(r.child));
  check("② nincs hosszú-munka függvény a kérés-útban (generateEngineMock / recopyArtifact / runStaggered…)", r.long.length === 0, fmt(r.long));
  check("③ minden elengedett háttér-hívás az ALLOW-listán, okkal", r.bg.length === 0, fmt(r.bg));
  check("④ nincs modulszintű futás-állapot (Map/Set)", r.state.length === 0, fmt(r.state));
  if (!SELF_TEST) {
    // the ALLOW lists stay honest: every entry still matches something (a stale exception is a hole)
    const stale: string[] = [];
    for (const [file, toks] of Object.entries(ALLOW_BACKGROUND)) {
      const src = files.get(file) ? codeOnly(files.get(file)!) : "";
      for (const tok of Object.keys(toks)) {
        const needle = tok === "(async" ? /\bvoid\s+\(\s*async/ : tok === "import" ? /\bvoid\s+import\s*\(/ : new RegExp(`\\b${tok.replace(".", "\\.")}\\s*\\(`);
        if (!needle.test(src)) stale.push(`${file} ${tok}`);
      }
    }
    for (const file of Object.keys(ALLOW_CHILD_PROCESS)) if (!/child_process/.test(files.get(file) ?? "")) stale.push(`${file} child_process`);
    check("az ALLOW-lista minden tétele él (elavult kivétel = lyuk)", stale.length === 0, stale);
  }
}

// ── ⑤ the registry ────────────────────────────────────────────────────────────────────────────
console.log("⑤ a feladat-fajta registry teljes, a migráció és a dolgozó illik hozzá");
{
  type Spec = { unit?: string; resume?: string; lane?: string; script?: string; dedupeKey?: unknown; sideEffects?: { what: string; repeatable: boolean; why: string }[] };
  let kinds: Record<string, Spec>;
  if (SELF_TEST) {
    kinds = {
      scrape: { unit: "x", resume: "x", lane: "scrape", script: "src/scraper/run.ts", dedupeKey: () => "k", sideEffects: [] },
      generate: { unit: "", resume: "x", lane: "mock", script: "src/worker/jobs/nincs.ts", dedupeKey: undefined, sideEffects: [{ what: "file", repeatable: false, why: "" }] },
    };
  } else {
    kinds = (await import("../src/worker/kinds.js")).WORK_KINDS as unknown as Record<string, Spec>;
  }
  const bad: string[] = [];
  for (const [k, s] of Object.entries(kinds)) {
    if (!s.unit?.trim()) bad.push(`${k}: nincs egység`);
    if (!s.resume?.trim()) bad.push(`${k}: nincs folytatás-mód`);
    if (typeof s.dedupeKey !== "function") bad.push(`${k}: nincs idempotencia-kulcs`);
    if (!s.lane) bad.push(`${k}: nincs sáv`);
    if (!s.sideEffects?.length) bad.push(`${k}: nincs mellékhatás-lista`);
    for (const e of s.sideEffects ?? []) if (!e.why?.trim()) bad.push(`${k}: „${e.what}” mellékhatás ok nélkül`);
    if (!s.script || !existsSync(path.join(ROOT, s.script))) bad.push(`${k}: a gyerek-szkript nem létezik (${s.script})`);
  }
  check("minden fajta: egység, kulcs, folytatás, sáv, mellékhatás okkal, létező szkript", bad.length === 0, bad);
  // the newest migration that sets work_job_kind_check names exactly the registry's kinds
  const migs = readdirSync(path.join(ROOT, "migrations")).filter((f) => f.endsWith(".sql")).sort();
  let allowed: string[] = [];
  for (const m of migs) {
    const sqlText = read(path.join("migrations", m));
    const c = /work_job_kind_check\s+CHECK\s*\(\s*kind\s+IN\s*\(([^)]*)\)/i.exec(sqlText) ?? /kind\s+text\s+NOT\s+NULL\s+CHECK\s*\(\s*kind\s+IN\s*\(([^)]*)\)/i.exec(sqlText);
    if (c) allowed = [...c[1]!.matchAll(/'([a-z]+)'/g)].map((x) => x[1]!);
  }
  const reg = Object.keys(kinds).sort();
  check("a migráció CHECK-je pontosan a registry fajtáit engedi", allowed.sort().join() === reg.join(), { migration: allowed, registry: reg });
  const main = SELF_TEST ? legacy("src/worker/main.ts") : read("src/worker/main.ts");
  check(
    "a dolgozó a registryből indít, sávonként egyet",
    /WORK_KINDS\[/.test(main) && /kindsOfLane\(/.test(main) && /running\.set\(lane/.test(main),
  );
}

// ── ⑥ the moved paths ─────────────────────────────────────────────────────────────────────────
console.log("⑥ a konzol a generálást és a szöveg-újraírást sorba teszi");
{
  const server = SELF_TEST ? legacy("src/console/server.ts") : read("src/console/server.ts");
  check('a mock-generálás: enqueueWork("generate", …)', /enqueueWork\(\s*"generate"/.test(server));
  check('a szöveg-újraírás: enqueueWork("recopy", …)', /enqueueWork\(\s*"recopy"/.test(server));
  check("a lead-lap az állapotot a DB-ből olvassa (latestJobFor)", /latestJobFor\(\s*"generate"/.test(server) && /latestJobFor\(\s*"recopy"/.test(server));
}

// ── ⑦ idempotent units, file and DB together ─────────────────────────────────────────────────
console.log("⑦ az egységek idempotensek, a fájl és a DB nem csúszik el");
{
  const recopy = SELF_TEST ? legacy("src/generator/recopy.ts") : read("src/generator/recopy.ts");
  const body = codeOnly(recopy);
  const commitAt = body.indexOf("function commitRecopy(");
  const commit = commitAt < 0 ? "" : body.slice(commitAt, body.indexOf("\n}\n", commitAt));
  const iTmp = commit.indexOf("writeFile(tmp");
  const iDb = commit.indexOf("updateTable(");
  const iRen = commit.indexOf("rename(tmp");
  check("recopy: ideiglenes fájl → DB-commit → rename, ebben a sorrendben", iTmp >= 0 && iDb > iTmp && iRen > iDb);
  check("recopy: a DB-sor a lap hash-ét viszi (recopyHtmlSha)", /recopyHtmlSha:\s*htmlSha\(/.test(commit));
  check("recopy: a mock fájlját közvetlenül sehol nem írja felül", !/writeFile\(\s*row\.path/.test(body));
  const job = SELF_TEST ? "" : read("src/worker/jobs/recopy.ts");
  check("recopy-job: előbb befejezi a félbemaradt írást, és a saját bélyegét felismeri", /finishPendingRecopy\(/.test(job) && /recopyJob\s*===\s*job\.id/.test(job));
  const gen = SELF_TEST ? "" : read("src/worker/jobs/generate.ts");
  const engine = SELF_TEST ? legacy("src/generator/generateEngine.ts") : read("src/generator/generateEngine.ts");
  check(
    "generálás: az artefaktum-azonosító a jobból + sablonból származik, a kész egységet kihagyja",
    /unitArtifactId\(\s*job\.id/.test(gen) && /artifactId:\s*u\.artifactId/.test(gen) && /!existing\.has\(/.test(gen) && /opts\.artifactId\s*\?\?\s*newArtifactId\(\)/.test(engine),
  );
  check("generálás: a deploy-jelzőre egységhatáron áll meg (exit 75)", /deployInProgress\(\)/.test(gen) && /DEPLOY_REFUSED_EXIT/.test(gen));
}

// ── ⑧ the modem pair ──────────────────────────────────────────────────────────────────────────
console.log("⑧ modemes MMS+SMS: sor-módban csak sorba ír, különben a claim a küldés előtt áll");
{
  const pair = codeOnly(SELF_TEST ? 'const queueMode = false;\nvoid (async () => { await sendMms({}); })();\nawait trx.updateTable("prospect").set({ mms_sent_at: now });\n' : read("src/outreach/sendOutreachPair.ts"));
  const iQueueRet = pair.search(/if\s*\(\s*queueMode\s*\)\s*\{[\s\S]*?sendMms\([\s\S]*?return\s*\{\s*ok:\s*true/);
  const iBg = pair.search(/\bvoid\s+\(\s*async/);
  const iClaim = pair.search(/set\(\s*\{\s*mms_sent_at:\s*now\s*\}\s*\)/);
  check("sor-módban a pár az mms_outbox-ba megy és visszatér, mielőtt bármi a háttérben futna", iQueueRet >= 0 && iBg > iQueueRet);
  check("más módban a claim (mms_sent_at) a háttér-küldés ELŐTT áll — restart nem küld kétszer", iClaim >= 0 && iBg > iClaim);
}

if (failures) {
  console.error(`\n⛔ long-work-check${SELF_TEST ? " --self-test" : ""}: ${failures} hiba`);
  process.exit(1);
}
console.log(SELF_TEST ? "\n✅ önteszt: minden állítás pirosra megy a régi / rossz mintán" : "\n✅ long-work-check: a konzol és a public szerver csak rövid kérést szolgál ki, minden hosszú munka a dolgozóban");
