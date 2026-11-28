// work-restart-probe — does EVERY long job kind survive what a deploy (and worse) does to it?
// (ADR-0513, tulaj 2026-11-28: „minden hosszú munka a dolgozóba”; the scout/scrape kinds have
// their own probe since ADR-0497: scripts/scrape-restart-probe.mts — `--kind scout` runs it.)
//
// Dev machine only (the shared dev DB; the fő fa console :4600 for the console scenario). A
// throw-away lead (fixture parent) and a scratch dir; the WORKER is spawned by this probe with its
// own scope (CIT_WORKER_ONLY_REGION = payload.probe — a real worker never claims these jobs), its
// own deploy marker, and the probe's stand-in engine (src/worker/jobs/probeFake.ts: the real job
// scripts, ids, resume and temp-file commit — no AI call, no real lead):
//
//   --kind generate  one job, 4 templates (units); the leader alone, then 3 in parallel
//   --kind recopy    one mock, one rewrite; the hit lands between the DB commit and the rename
//   --kind scout     → scripts/scrape-restart-probe.mts with the same --scenario
//
//   --scenario console   `sudo systemctl restart citoviso-console` mid-job → untouched
//   --scenario kill9     `kill -9` of the worker and its child mid-unit → a new worker continues
//   --scenario deploy    the deploy marker mid-job → stop at the unit boundary, marker removed →
//                        the worker exits 0, a new one („new code”) continues
//
// Verdict: generate — 4 mocks for 4 templates, each row's file exists, no file without a row, no
// second mock of a template; recopy — exactly one rewrite in the page AND in the row, the page's
// hash = the row's, no temp file left. → `continued`; else `lost` / `duplicated` / `drifted`.
//
//   npx tsx scripts/work-restart-probe.mts --kind generate --scenario kill9
//   … --legacy           the OLD behaviour (random id per attempt; the rewrite writes the page
//                        first, the row later) — the visszarontás: must NOT come out `continued`
//   … --expect continued|lost|duplicated|drifted   exit 1 when the verdict differs (default continued)

import { createHash, randomUUID } from "node:crypto";
import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { sql } from "kysely";
import { db } from "../src/db/client.js";
import { enqueueWork } from "../src/worker/queue.js";
import { createFixtureParent } from "./lib/fixture-parent.mts";

const BASE = process.env.CIT_CONSOLE_URL ?? "http://localhost:4600";
const argv = process.argv.slice(2);
const opt = (k: string, d: string) => {
  const i = argv.indexOf(k);
  return i >= 0 && argv[i + 1] ? argv[i + 1]! : d;
};
const KIND = opt("--kind", "generate");
const SCENARIO = opt("--scenario", "kill9");
const EXPECT = opt("--expect", "continued");
const LEGACY = argv.includes("--legacy");
const WAIT_S = Number(opt("--wait", "120"));
const ROOT = path.join(import.meta.dirname, "..");

if (KIND === "scout") {
  const r = spawnSync(process.execPath, ["--import", "tsx", "scripts/scrape-restart-probe.mts", "--scenario", SCENARIO, "--expect", EXPECT], { cwd: ROOT, stdio: "inherit" });
  process.exit(r.status ?? 1);
}
if (!["generate", "recopy"].includes(KIND)) throw new Error(`ismeretlen --kind: ${KIND}`);
if (!["console", "kill9", "deploy"].includes(SCENARIO)) throw new Error(`ismeretlen --scenario: ${SCENARIO}`);

const PROBE = `zz-restart-${randomUUID().slice(0, 8)}`;
const WORKER = `probe-${PROBE.slice(-8)}`;
const SCRATCH = path.join(process.env.CLAUDE_CODE_TMPDIR || tmpdir(), `cit-probe-${PROBE}`);
const MARKER = path.join(SCRATCH, "DEPLOYING");
const TEMPLATES = ["t1", "t2", "t3", "t4"];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const log = (s: string) => console.log(`+${((Date.now() - t0) / 1000).toFixed(0).padStart(3)}s ${s}`);

let worker: ChildProcess | null = null;
function startWorker(label: string): ChildProcess {
  const w = spawn(process.execPath, ["--import", "tsx", "src/worker/main.ts"], {
    cwd: ROOT,
    env: {
      ...process.env,
      CIT_WORKER_NAME: WORKER,
      CIT_DEPLOY_MARKER: MARKER,
      CIT_WORKER_ONLY_REGION: PROBE,
      CIT_PROBE_FAKE_ENGINE: "1",
      CIT_PROBE_DIR: SCRATCH,
      CIT_PROBE_UNIT_MS: "6000",
      CIT_RECOPY_COMMIT_PAUSE_MS: "5000",
      ...(LEGACY ? { CIT_PROBE_LEGACY: "1" } : {}),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const tag = (b: Buffer) => {
    for (const l of b.toString("utf8").split("\n")) if (/\[worker |\[resume\]|\[generate\]|\[recopy\]/.test(l)) log(`   ${label}│ ${l.trim()}`);
  };
  w.stdout?.on("data", tag);
  w.stderr?.on("data", tag);
  log(`   dolgozó indul (${label}, pid ${w.pid})`);
  return w;
}

function childPids(): string[] {
  try {
    return execFileSync("pgrep", ["-f", "src/worker/jobs/[g]enerate\\.ts|src/worker/jobs/[r]ecopy\\.ts"], { encoding: "utf8" })
      .trim()
      .split("\n")
      .filter(Boolean)
      .filter((pid) => {
        try {
          return readFileSync(`/proc/${pid}/environ`, "utf8").includes(`CIT_WORKER_ONLY_REGION=${PROBE}`);
        } catch {
          return false;
        }
      });
  } catch {
    return [];
  }
}

async function job(id: string) {
  return db.selectFrom("work_job").select(["status", "attempts", "progress", "error"]).where("id", "=", id).executeTakeFirstOrThrow();
}

async function consoleUp(maxS: number): Promise<number | null> {
  const start = Date.now();
  while (Date.now() - start < maxS * 1000) {
    try {
      if ((await fetch(`${BASE}/login`, { redirect: "manual" })).status < 500) return Math.round((Date.now() - start) / 1000);
    } catch {
      /* not up yet */
    }
    await sleep(1000);
  }
  return null;
}

const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const markers = (html: string) => (html.match(/<!-- rewrite /g) ?? []).length;

let verdict = "?";
const parent = await createFixtureParent(db as never, "wrprobe");
let leadId = "";
let jobId = "";
let artifactId = "";
try {
  mkdirSync(SCRATCH, { recursive: true });
  leadId = (await db.insertInto("lead").values({ scrape_run_id: parent.runId, name: `_probe ${PROBE}`, raw: JSON.stringify({}) }).returning("id").executeTakeFirstOrThrow()).id;
  if (KIND === "generate") {
    jobId = (await enqueueWork("generate", { lead: leadId, templates: TEMPLATES, actor: { kind: "system" }, probe: PROBE }, "probe"))!;
  } else {
    const file = path.join(SCRATCH, "mock-probe-recopy.html");
    writeFileSync(file, "<!doctype html><title>probe</title><p>eredeti szöveg</p>\n");
    artifactId = (
      await db.insertInto("mock_artifact").values({ lead_id: leadId, path: file, inputs: JSON.stringify({ engine: "probe", rewrites: 0 }) }).returning("id").executeTakeFirstOrThrow()
    ).id;
    jobId = (await enqueueWork("recopy", { artifact: artifactId, lead: leadId, actor: { kind: "system" }, probe: PROBE }, "probe"))!;
  }
  log(`① ${PROBE}: ${KIND} job ${jobId.slice(0, 8)} · forgatókönyv: ${SCENARIO}${LEGACY ? " · RÉGI viselkedés (visszarontás)" : ""}`);
  worker = startWorker("1");

  // ② hit point: generate — the leader has finished, the followers are mid-unit (deploy: the
  // leader is still in its copy stage, the followers have not started); recopy — the window
  // between the DB commit and the rename (legacy: between the page write and the row update).
  const hitReady = async (): Promise<boolean> => {
    const j = await job(jobId);
    const pr = (j.progress ?? {}) as { done?: number; stage?: string };
    if (KIND === "generate") return SCENARIO === "deploy" ? pr.stage === "copy" : (pr.done ?? 0) >= 1 && childPids().length > 0;
    if (SCENARIO !== "kill9") return j.status === "running" && childPids().length > 0;
    if (LEGACY) return markers(readFileSync(path.join(SCRATCH, "mock-probe-recopy.html"), "utf8")) >= 1;
    return existsSync(path.join(SCRATCH, "mock-probe-recopy.html.recopy.tmp"));
  };
  let ready = false;
  for (let i = 0; i < 120 && !ready; i++) {
    ready = await hitReady();
    if (!ready) await sleep(250);
  }
  if (!ready) throw new Error("a találati pont 30 mp alatt sem jött el");
  const pidsBefore = childPids();
  log(`② fut · gyerek pid ${pidsBefore.join(",") || "—"} · progress ${JSON.stringify((await job(jobId)).progress)}`);

  if (SCENARIO === "console") {
    log("   sudo systemctl restart citoviso-console …");
    execFileSync("sudo", ["-n", "systemctl", "restart", "citoviso-console"], { stdio: "inherit" });
    log(`   konzol újra fent: ${(await consoleUp(120)) ?? "NEM"} mp`);
    const alive = pidsBefore.filter((p) => childPids().includes(p));
    log(`   a job-folyamat ${alive.length ? `ÉL (${alive.join(",")}) — a konzol-restart nem érte el` : "MEGHALT"}`);
  } else if (SCENARIO === "kill9") {
    log(`   kill -9 a dolgozóra (pid ${worker.pid}) és a gyerekére — ahogy a systemd a cgroupot …`);
    process.kill(worker.pid!, "SIGKILL");
    for (const p of pidsBefore) process.kill(Number(p), "SIGKILL");
    await sleep(1500);
    worker = startWorker("2 (a systemd Restart=always helyett)");
  } else {
    writeFileSync(MARKER, new Date().toISOString());
    log("   deploy-jelző kint — a futó egység befejeződik, új nem indul; a deploy NEM vár");
    for (let i = 0; i < 90 && childPids().length; i++) await sleep(1000);
    const j = await job(jobId);
    log(`   a job megállt: ${childPids().length ? "NEM (90 mp)" : "igen"} · ${j.status} · progress ${JSON.stringify(j.progress)}`);
    await sleep(3000);
    rmSync(MARKER, { force: true });
    log("   deploy-jelző le — a dolgozó kilép, az „új kód” indul");
    const old = worker;
    await new Promise<void>((r) => (old.exitCode !== null ? r() : old.once("exit", () => r())));
    log(`   az 1. dolgozó kilépett (exit ${old.exitCode})`);
    worker = startWorker("2 (új kód)");
  }

  // ③ until the job is finished
  const deadline = Date.now() + WAIT_S * 1000;
  let last = "";
  while (Date.now() < deadline) {
    const j = await job(jobId);
    const line = `${j.status} (${j.attempts}. indítás) · ${JSON.stringify(j.progress)}`;
    if (line !== last) log(`③ ${line}`);
    last = line;
    if (j.status === "done" || j.status === "failed") break;
    await sleep(1000);
  }
  const j = await job(jobId);

  // ④ the verdict
  if (KIND === "generate") {
    const rows = await db.selectFrom("mock_artifact").select(["id", "path"]).where("lead_id", "=", leadId).execute();
    const files = readdirSync(SCRATCH).filter((f) => f.startsWith("mock-probe-") && f.endsWith(".html"));
    const missingFile = rows.filter((r) => !r.path || !existsSync(r.path));
    const orphanFiles = files.filter((f) => !rows.some((r) => r.path && path.basename(r.path) === f));
    log(`④ mock: ${rows.length} sor / ${TEMPLATES.length} sablon · fájl nélküli sor: ${missingFile.length} · sor nélküli fájl: ${orphanFiles.length} · job: ${j.status}`);
    // a second mock of a template is the worse finding: checked first
    verdict =
      rows.length > TEMPLATES.length || orphanFiles.length
        ? "duplicated"
        : j.status !== "done" || rows.length < TEMPLATES.length || missingFile.length
          ? "lost"
          : "continued";
  } else {
    const row = await db.selectFrom("mock_artifact").select(["path", "inputs"]).where("id", "=", artifactId).executeTakeFirstOrThrow();
    const html = readFileSync(row.path!, "utf8");
    const inputs = (row.inputs ?? {}) as { rewrites?: number; recopyHtmlSha?: string };
    const tmpLeft = existsSync(`${row.path}.recopy.tmp`);
    const shaOk = inputs.recopyHtmlSha ? inputs.recopyHtmlSha === sha(html) : null;
    log(`④ a lapon ${markers(html)} átírás · a sorban rewrites=${inputs.rewrites ?? 0} · hash egyezik: ${shaOk ?? "—"} · ideiglenes fájl maradt: ${tmpLeft} · job: ${j.status}`);
    verdict =
      j.status !== "done" || markers(html) === 0
        ? "lost"
        : markers(html) !== Number(inputs.rewrites ?? 0) || shaOk === false || tmpLeft
          ? "drifted"
          : markers(html) > 1
            ? "duplicated"
            : "continued";
  }
  log(`ÍTÉLET (${KIND} · ${SCENARIO}${LEGACY ? " · régi" : ""}): ${verdict === "continued" ? "✅ magától végigment — 0 elveszett, 0 duplikátum, 0 elcsúszott fájl" : `❌ ${verdict}`}`);
} catch (e) {
  verdict = `error: ${(e as Error).message}`;
  console.error(`HIBA: ${(e as Error).message}`);
} finally {
  if (worker && worker.exitCode === null) {
    worker.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 3000));
  }
  for (const p of childPids()) process.kill(Number(p), "SIGKILL");
  await db.deleteFrom("work_job").where(sql<boolean>`payload->>'probe' = ${PROBE}`).execute().catch(() => {});
  await db.deleteFrom("worker_state").where("name", "=", WORKER).execute().catch(() => {});
  if (leadId) await db.deleteFrom("mock_artifact").where("lead_id", "=", leadId).execute().catch(() => {});
  await parent.drop().catch(() => {});
  rmSync(SCRATCH, { recursive: true, force: true });
  if (SCENARIO === "console") log(`⑤ konzol: ${(await consoleUp(60)) === null ? "NEM ÁLL" : "fent"}`);
  log(`⑤ takarítva (${PROBE})`);
  await db.destroy();
}
if (verdict !== EXPECT) {
  console.error(`✗ várt: ${EXPECT}, mért: ${verdict}`);
  process.exit(1);
}
