// Shared bits of the worker's job children (src/worker/jobs/*, ADR-XXXX).

import { createHash } from "node:crypto";
import { db } from "../../db/client.js";
import { WORK_JOB_ENV } from "../../scraper/jobSpec.js";

/** The job this child runs (the worker passes its id in the env; the payload lives in the DB). */
export async function loadOwnJob(): Promise<{ id: string; payload: Record<string, unknown>; progress: Record<string, unknown> }> {
  const id = process.env[WORK_JOB_ENV];
  if (!id) throw new Error(`${WORK_JOB_ENV} hiányzik — ezt a szkriptet a dolgozó indítja (src/worker/main.ts)`); // i18n-exempt: operator log
  const row = await db.selectFrom("work_job").select(["id", "payload", "progress"]).where("id", "=", id).executeTakeFirst();
  if (!row) throw new Error(`nincs ilyen job: ${id}`); // i18n-exempt: operator log
  return { id: row.id, payload: row.payload as unknown as Record<string, unknown>, progress: (row.progress ?? {}) as Record<string, unknown> };
}

/**
 * The artifact id of ONE unit of a generate job, derived from (job, index, template): the same
 * unit always gets the same id — a resumed unit overwrites its own file and finds its own row,
 * a second mock is impossible. UUID-shaped (version nibble 8 = custom, RFC 9562 variant).
 */
export function unitArtifactId(jobId: string, index: number, template: string | null | undefined): string {
  const h = createHash("sha256").update(`generate:${jobId}:${index}:${template ?? ""}`).digest("hex");
  const variant = ((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** The usable sentence of an error (the provider's inner `message`, not its JSON wrapper). */
export function errText(e: unknown): string {
  const raw = e instanceof Error ? e.message : typeof e === "string" ? e : JSON.stringify(e);
  const inner = /"message"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(raw ?? "");
  const text = inner ? inner[1]!.replace(/\\"/g, '"').replace(/\\n/g, " ") : raw;
  return (text || "ismeretlen hiba").slice(0, 200);
}
