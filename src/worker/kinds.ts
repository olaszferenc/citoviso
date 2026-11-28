// The registry of the long job kinds (ADR-XXXX, tulaj 2026-11-28: „minden hosszú munka a
// dolgozóba”; continues ADR-0497). The console and the public server serve SHORT requests only:
// anything that takes more than a few seconds is a kind declared here, enqueued into work_job and
// run by the separate worker (src/worker/main.ts) as its own child process.
//
// Every kind declares, and scripts/work-queue-check.mts holds it to that:
//   unit        — the smallest step that is continued, never repeated, after an interruption;
//   dedupeKey   — the idempotency key: the same work enqueued twice is ONE live job;
//   resume      — how an interrupted job continues from the DB;
//   sideEffects — what it writes (file / DB / external send) and whether a repeat is harmless;
//   lane        — jobs of one lane run one at a time; lanes run side by side (a two-hour scrape
//                 must not hold a two-minute mock generation back);
//   script      — the child the worker starts (`node --import tsx <script> …`).

import path from "node:path";

export type WorkKind = "scrape" | "scout" | "generate" | "recopy";
export type WorkLane = "scrape" | "mock";

export interface SideEffect {
  readonly what: string;
  /** Is repeating it (a resumed unit runs again) harmless? A `false` must say why it cannot repeat. */
  readonly repeatable: boolean;
  readonly why: string;
}

export interface KindSpec {
  readonly kind: WorkKind;
  readonly lane: WorkLane;
  readonly unit: string;
  readonly dedupeKey: (p: Record<string, unknown>) => string;
  readonly resume: string;
  readonly sideEffects: readonly SideEffect[];
  readonly script: string;
  /** Child argv after the script (the job's own payload is read from the DB by job id). */
  readonly args: (p: Record<string, unknown>) => string[];
  /** Extra child env. */
  readonly env?: (p: Record<string, unknown>) => Record<string, string>;
}

const s = (v: unknown): string => (v == null ? "" : String(v));

export const WORK_KINDS: Readonly<Record<WorkKind, KindSpec>> = {
  scrape: {
    kind: "scrape",
    lane: "scrape",
    unit: "one batch of SCRAPE_BATCH_SIZE leads (batchedRun), each committed",
    dedupeKey: (p) => `scrape:${s(p.region)}`,
    resume: "the same job is requeued; the ADR-0331 checkpoint reopens the paid walk and the store-dedup skips every saved batch",
    sideEffects: [
      { what: "lead rows (DB)", repeatable: true, why: "store-dedup by place id — a repeated batch updates, never duplicates" },
      { what: "paid Places calls", repeatable: true, why: "the checkpoint keeps the walk — a resumed run does not buy the same pages twice" },
    ],
    script: path.join("src", "scraper", "run.ts"),
    args: (p) => [s(p.region), ...(Number(p.cap) > 0 ? ["--cap", s(p.cap)] : [])],
  },
  scout: {
    kind: "scout",
    lane: "scrape",
    unit: "one scout tile (its rows still `proc`)",
    dedupeKey: (p) => `scout:${s(p.scout)}`,
    resume: "requeued; the run reads the tile's rows still `proc`, finishScoutTile matches rows to the leads of ANY attempt",
    sideEffects: [{ what: "lead rows + scout_place status (DB)", repeatable: true, why: "store-dedup; a row already matched is not `proc` any more" }],
    script: path.join("src", "scraper", "run.ts"),
    args: (p) => [s(p.region), "--scout", s(p.scout)],
    env: () => ({ SCRAPE_PAID_APIS: "off" }), // the felderítés is free by construction (ADR-0336)
  },
  generate: {
    kind: "generate",
    lane: "mock",
    unit: "one template of the lead (one mock)",
    dedupeKey: (p) => `generate:${s(p.lead)}`,
    resume:
      "requeued; each template's artifact id is derived from (job, template) — a template whose mock_artifact row exists is done and skipped, an unfinished one re-renders onto the SAME id and file",
    sideEffects: [
      { what: "mock HTML file", repeatable: true, why: "the path carries the derived artifact id — a repeat overwrites its own file" },
      { what: "mock_artifact row", repeatable: true, why: "written last, under the derived id; an existing row = the unit is done (never a second insert)" },
      { what: "AI calls (copy + guards)", repeatable: true, why: "only an unfinished unit repeats them — at most one template's cost is lost" },
      { what: "hero shot PNG", repeatable: true, why: "cache keyed by artifact id + file mtime" },
    ],
    script: path.join("src", "worker", "jobs", "generate.ts"),
    args: () => [],
  },
  recopy: {
    kind: "recopy",
    lane: "mock",
    unit: "one mock's text rewrite",
    dedupeKey: (p) => `recopy:${s(p.artifact)}`,
    resume:
      "requeued; a finished rewrite whose rename did not happen is completed from the temp file (its hash is in the committed row), an unfinished one is discarded and redone",
    sideEffects: [
      { what: "mock HTML file", repeatable: true, why: "temp file + rename AFTER the DB commit; the row carries the new html's hash, so file and DB never disagree for good" },
      { what: "mock_artifact.inputs (DB)", repeatable: true, why: "one UPDATE; a redo replaces it as a whole" },
      { what: "AI call (copy + guards)", repeatable: true, why: "a redo costs one more rewrite — never a second mock" },
    ],
    script: path.join("src", "worker", "jobs", "recopy.ts"),
    args: () => [],
  },
};

export const ALL_KINDS = Object.keys(WORK_KINDS) as WorkKind[];

export function laneOf(kind: WorkKind): WorkLane {
  return WORK_KINDS[kind].lane;
}

export function kindsOfLane(lane: WorkLane): WorkKind[] {
  return ALL_KINDS.filter((k) => WORK_KINDS[k].lane === lane);
}

export function dedupeKeyOf(kind: WorkKind, p: Record<string, unknown>): string {
  return WORK_KINDS[kind].dedupeKey(p);
}
