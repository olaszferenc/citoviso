// The restart probe's stand-in engine (scripts/work-restart-probe.mts; ADR-XXXX). The probe has
// to kill a REAL generate / recopy job child mid-unit — the job scripts, the derived ids, the
// resume, the temp-file commit — without paying for AI calls and without touching a real lead.
//
// Used ONLY when both hold: the job carries `payload.probe` (a real worker never claims such a
// job: queue.scopeSql) AND the probe's own worker set CIT_PROBE_FAKE_ENGINE=1. The stand-in
// keeps every side effect of the real unit that the probe measures: a file at the artifact's
// path, the mock_artifact row written LAST, the stage reports, and for the rewrite the same
// commitRecopy (temp file → DB → rename).

import { randomUUID } from "node:crypto";
import path from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import { db } from "../../db/client.js";
import type { GenStageKey } from "../../generator/generateEngine.js";
import { recordMockArtifact } from "../../generator/persist.js";
import { commitRecopy } from "../../generator/recopy.js";

export function probeFakeEngine(p: { probe?: string | null }): boolean {
  return !!p.probe && process.env.CIT_PROBE_FAKE_ENGINE === "1";
}

const unitMs = (): number => Number(process.env.CIT_PROBE_UNIT_MS) || 4_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The probe's „before” (visszarontás): the old behaviour — a fresh random id per attempt, and a
 *  rewrite that overwrites the page first and updates the row later. The probe must see it fail. */
const legacy = (): boolean => process.env.CIT_PROBE_LEGACY === "1";

export async function fakeEngineMock(
  p: { lead: string; probe?: string | null },
  derivedId: string,
  jobId: string,
  onStage: (s: GenStageKey) => void,
): Promise<{ artifactId: string }> {
  const artifactId = legacy() ? randomUUID() : derivedId;
  const ms = unitMs();
  onStage("load");
  await sleep(ms / 4);
  onStage("copy");
  await sleep(ms / 2);
  onStage("render");
  const file = path.join(process.env.CIT_PROBE_DIR || ".", `mock-probe-${artifactId.slice(0, 8)}.html`);
  await writeFile(file, `<!doctype html><title>probe</title><p>${artifactId}</p>\n`, "utf8");
  await sleep(ms / 4);
  await recordMockArtifact({ id: artifactId, leadId: p.lead, path: file, inputs: { engine: "probe", workJob: jobId, probe: p.probe } });
  return { artifactId };
}

export async function fakeRecopy(p: { artifact: string }, jobId: string): Promise<{ ok: boolean; message: string }> {
  const row = await db.selectFrom("mock_artifact").select(["path", "inputs"]).where("id", "=", p.artifact).executeTakeFirstOrThrow();
  await sleep(unitMs());
  const html = `${await readFile(row.path!, "utf8")}<!-- rewrite ${jobId} -->\n`;
  const inputs = (row.inputs ?? {}) as Record<string, unknown>;
  if (legacy()) {
    // the old order: the page first, the row after the (here simulated) AI guard call
    await writeFile(row.path!, html, "utf8");
    await sleep(Number(process.env.CIT_RECOPY_COMMIT_PAUSE_MS) || 0);
    await db.updateTable("mock_artifact").set({ inputs: { ...inputs, rewrites: Number(inputs.rewrites ?? 0) + 1 } as never }).where("id", "=", p.artifact).execute();
    return { ok: true, message: "Új szöveg elkészült (próba, régi sorrend)." };
  }
  await commitRecopy(p.artifact, row.path!, html, { ...inputs, recopyJob: jobId, rewrites: Number(inputs.rewrites ?? 0) + 1 });
  return { ok: true, message: "Új szöveg elkészült (próba)." };
}
