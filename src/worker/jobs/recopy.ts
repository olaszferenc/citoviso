// The worker's text-rewrite job (kind `recopy`, src/worker/kinds.ts; ADR-XXXX, tulaj 2026-11-28).
// It used to be a fire-and-forget promise of the console (`void recopyArtifact(…)`): a console
// restart killed it between the file write and the row update, and the page carried new words
// under the old recipe and verdicts.
//
// UNIT = the whole rewrite of one mock (one AI copy call + the guards). File and DB switch
// together (recopy.ts commitRecopy: temp file → DB commit with the page's hash → rename). A
// resumed job first finishes what the interrupted one left (finishPendingRecopy), and a job
// whose own stamp is already in the row (inputs.recopyJob) is done — it never rewrites twice.

import { db } from "../../db/client.js";
import { finishPendingRecopy, recopyArtifact } from "../../generator/recopy.js";
import { setProgress, type RecopyPayload } from "../queue.js";
import { errText, loadOwnJob } from "./common.js";
import { fakeRecopy, probeFakeEngine } from "./probeFake.js";

async function main(): Promise<number> {
  const job = await loadOwnJob();
  const p = job.payload as unknown as RecopyPayload;
  const startedAt = Date.now();
  const pending = await finishPendingRecopy(p.artifact);
  if (pending !== "none") console.log(`[recopy] ${p.artifact.slice(0, 8)}: megszakadt írás → ${pending}`); // i18n-exempt: operator log
  const row = await db.selectFrom("mock_artifact").select("inputs").where("id", "=", p.artifact).executeTakeFirst();
  if (((row?.inputs ?? {}) as { recopyJob?: string }).recopyJob === job.id) {
    await setProgress(job.id, {
      outcome: { ok: true, message: "Új szöveg elkészült — a kinézet, a fotók és az elrendezés változatlan.", durationMs: Date.now() - startedAt },
    });
    return 0;
  }
  await setProgress(job.id, { stage: "copy" });
  const r = probeFakeEngine(p)
    ? await fakeRecopy(p, job.id)
    : await recopyArtifact(p.artifact, p.prompt ?? undefined, { workJob: job.id });
  console.log(`[recopy] ${p.artifact.slice(0, 8)}: ${r.message}`); // i18n-exempt: operator log
  await setProgress(job.id, { stage: null, outcome: { ok: r.ok, message: r.message, durationMs: Date.now() - startedAt } });
  return 0;
}

main()
  .then(async (code) => {
    await db.destroy().catch(() => {});
    process.exit(code);
  })
  .catch(async (e) => {
    console.error(`[recopy] hiba: ${errText(e)}`); // i18n-exempt: operator log
    const id = process.env.CIT_WORK_JOB;
    if (id) {
      await setProgress(id, { stage: null, outcome: { ok: false, message: `A szöveg-újragenerálás elszállt: ${errText(e)}`, durationMs: 0 } }).catch(() => {});
    }
    await db.destroy().catch(() => {});
    process.exit(1);
  });
