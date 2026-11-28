// The worker's mock-generation job (kind `generate`, src/worker/kinds.ts; ADR-0513, tulaj
// 2026-11-28: „minden hosszú munka a dolgozóba”). It used to be the console's in-process
// background run (startGenerateRun): a console restart — every deploy — killed it, and its
// state (a Map in the console's memory) died with it, so the curator saw neither the mock nor
// a reason.
//
// UNIT = one template. Each template's artifact id is DERIVED from (job, index, template)
// (common.unitArtifactId): a template whose mock_artifact row exists is done and skipped on a
// resume; an unfinished one re-renders onto the same id — the same file path — so a repeat can
// never make a second mock or leave an orphan file. A failed template is a verdict, kept in the
// job's progress, and not retried by a resume.
//
// The deploy marker stops the job at a unit boundary: a template not yet started is deferred,
// the running ones finish, and the job exits 75 (interrupted) — the worker on the new code
// continues it with the deferred templates only.
//
// The live state (stage, done/total, outcome) goes to work_job.progress; the console reads it.

import { db } from "../../db/client.js";
import { generateEngineMock, type GenStageKey } from "../../generator/generateEngine.js";
import { loadLead } from "../../generator/persist.js";
import { ensureHeroShot } from "../../outreach/heroShot.js";
import { logLeadActivity, type Actor } from "../../console/leadActivity.js";
import { runStaggered } from "../staggeredBatch.js";
import { DEPLOY_REFUSED_EXIT, deployInProgress } from "../../scraper/jobSpec.js";
import { setProgress, type GeneratePayload } from "../queue.js";
import { errText, loadOwnJob, unitArtifactId } from "./common.js";
import { fakeEngineMock, probeFakeEngine } from "./probeFake.js";

class Deferred extends Error {
  constructor() {
    super("deploy-jelzés: a sablon a következő dolgozóra vár"); // i18n-exempt: operator log
  }
}

async function main(): Promise<number> {
  const job = await loadOwnJob();
  const p = job.payload as unknown as GeneratePayload;
  const prev = job.progress as { failed?: Record<string, string>; firstStartedAt?: number; done?: number };
  const firstStartedAt = prev.firstStartedAt ?? Date.now();
  const failed: Record<string, string> = { ...(prev.failed ?? {}) };
  const units = p.templates.map((t, i) => ({ i, template: t ?? undefined, artifactId: unitArtifactId(job.id, i, t) }));
  const existing = new Set(
    (await db.selectFrom("mock_artifact").select("id").where("id", "in", units.map((u) => u.artifactId)).execute()).map((r) => r.id),
  );
  const todo = units.filter((u) => !existing.has(u.artifactId) && failed[String(u.i)] === undefined);
  let done = units.length - todo.length - Object.keys(failed).length;
  const curated = !!p.curatorCopy;
  await setProgress(job.id, { total: units.length, done, stage: null, curated, firstStartedAt, failed, resumedSkip: existing.size });
  console.log(`[generate] ${p.lead.slice(0, 8)}: ${units.length} sablon, ${existing.size} már kész, ${todo.length} fut most`); // i18n-exempt: operator log

  const fake = probeFakeEngine(p);
  const loaded = fake ? null : await loadLead(p.lead);
  const extra = {
    ...(p.curatorPrompt ? { curatorPrompt: p.curatorPrompt } : {}),
    ...(p.curatorCopy ? { curatorCopy: p.curatorCopy as never } : {}),
  };
  let deferred = 0;
  // STAGGERED (src/worker/staggeredBatch.ts): the first template runs alone through its "copy"
  // stage (the cache-writing calls), the rest start when it reaches "render".
  const results = await runStaggered(todo.length, (k, warm) => {
    const u = todo[k]!;
    if (deployInProgress()) {
      deferred += 1;
      return Promise.reject(new Deferred());
    }
    const onStage = (stage: GenStageKey) => {
      void setProgress(job.id, { stage }).catch(() => {});
      if (stage === "render") warm();
    };
    const run: Promise<{ artifactId: string }> = fake
      ? fakeEngineMock(p, u.artifactId, job.id, onStage)
      : generateEngineMock(loaded!, undefined, {
          ...(u.template ? { template: u.template } : {}),
          ...extra,
          artifactId: u.artifactId,
          workJob: job.id,
          onStage,
        });
    return run.then(
      async (r) => {
        done += 1;
        await setProgress(job.id, { done });
        // ⛔⛔ The image is not a separate request (ADR-0203): the curator picks from pictures.
        if (!fake) await ensureHeroShot(r.artifactId).catch(() => null);
        await logLeadActivity({
          leadId: p.lead,
          tab: "ls-mocks",
          action: p.curatorCopy ? "mock.generate_curated" : "mock.generate",
          actor: p.actor as unknown as Actor,
          subjectId: r.artifactId,
        });
        return r;
      },
      async (e) => {
        if (!(e instanceof Deferred)) {
          console.error(`[generate] ${p.lead.slice(0, 8)} sablon ${u.template ?? "?"} hiba:`, e); // i18n-exempt: operator log
          failed[String(u.i)] = errText(e);
          await setProgress(job.id, { failed });
        }
        throw e;
      },
    );
  });

  if (deferred > 0) {
    await setProgress(job.id, { stage: null });
    console.log(`[generate] deploy-jelzés: ${deferred} sablon a következő dolgozóra vár`); // i18n-exempt: operator log
    return DEPLOY_REFUSED_EXIT;
  }
  void results;
  // The OUTCOME over every unit of the job, from the DB (earlier attempts included).
  const made = (await db.selectFrom("mock_artifact").select("id").where("id", "in", units.map((u) => u.artifactId)).execute()).map((r) => r.id);
  const nFailed = Object.keys(failed).length;
  const durationMs = Date.now() - firstStartedAt;
  const artifactId = made.length === 1 ? made[0]! : null;
  const why = Object.values(failed)[0] ?? "";
  const outcome = !nFailed
    ? { ok: true, message: units.length > 1 ? `Kész: ${units.length} mock legenerálva.` : "Kész: a mock legenerálva.", durationMs, artifactId }
    : {
        ok: false,
        message: nFailed === units.length ? `A generálás elbukott: ${why}` : `${units.length - nFailed}/${units.length} mock készült el; a többi elbukott: ${why}`,
        durationMs,
        artifactId,
      };
  await setProgress(job.id, { stage: null, done: made.length, outcome });
  return made.length === 0 ? 1 : 0;
}

main()
  .then(async (code) => {
    await db.destroy().catch(() => {});
    process.exit(code);
  })
  .catch(async (e) => {
    console.error(`[generate] el sem indult: ${errText(e)}`); // i18n-exempt: operator log
    const id = process.env.CIT_WORK_JOB;
    if (id) {
      await setProgress(id, { stage: null, outcome: { ok: false, message: `A generálás el sem indult: ${errText(e)}`, durationMs: 0, artifactId: null } }).catch(() => {});
    }
    await db.destroy().catch(() => {});
    process.exit(1);
  });
