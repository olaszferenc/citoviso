// Self-test of the plan cards' picture filler (src/outreach/planShots.ts, Production coordinator 12-14):
// which plans are due for a render, and the wiring (unit → script → module, registry). No DB, no browser.
//
//   npx tsx scripts/plan-shots-check.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { duePlanShots, PLAN_SHOT_RETRY_MS, type PlanShotCandidate } from "../src/outreach/planShots.js";

const now = 1_800_000_000_000;
const c = (art: string, n: number, state: PlanShotCandidate["state"], mtime: number | null = 100, prospectId = "p1"): PlanShotCandidate => ({
  prospectId,
  plan: { n, artifactId: art, artifactPath: `sites/${art}.html` },
  mtime,
  state,
});

// plan 2 never shot → due; plan 1 ready → not
let due = duePlanShots([c("a1", 1, { kind: "ready", path: "x" }), c("a2", 2, { kind: "none" })], {}, now);
assert.deepEqual(due.map((d) => d.plan.artifactId), ["a2"], "only the missing shot is due");
// running render / no mock file / dead artifact → not due
due = duePlanShots([
  c("r", 2, { kind: "running" }),
  c("nofile", 2, { kind: "none" }, null),
  c("gone", 2, { kind: "failed", fail: { code: "no-mock-file", detail: "x" } }),
  c("noart", 2, { kind: "failed", fail: { code: "no-artifact" } }),
], {}, now);
assert.equal(due.length, 0, "running / no file / no artifact are not rendered");
// a failure of THIS mock file within the window is not retried; an older one, or a new file, is
const memo = {
  f1: { mtime: 100, at: now - 3600_000, code: "broken-images" },
  f2: { mtime: 100, at: now - PLAN_SHOT_RETRY_MS - 1, code: "error" },
  f3: { mtime: 99, at: now - 60_000, code: "error" },
};
due = duePlanShots([c("f1", 2, { kind: "none" }), c("f2", 2, { kind: "none" }), c("f3", 2, { kind: "none" })], memo, now);
assert.deepEqual(due.map((d) => d.plan.artifactId), ["f2", "f3"], "the retry window holds only the same file");
// an in-process failure (broken images) is still due — the memo decides, not the process
due = duePlanShots([c("b", 2, { kind: "failed", fail: { code: "broken-images", detail: "u" } })], {}, now);
assert.equal(due.length, 1, "a broken-image failure without a memo is retried");
// order kept, one artifact once (two links sharing a plan)
due = duePlanShots([c("x", 2, { kind: "none" }, 100, "q"), c("y", 1, { kind: "none" }, 100, "q"), c("x", 2, { kind: "none" }, 100, "r")], {}, now);
assert.deepEqual(due.map((d) => d.plan.artifactId), ["x", "y"], "priority order kept, duplicates dropped");

// wiring
const svc = readFileSync("deploy/systemd/citoviso-plan-shots.service", "utf8");
assert.match(svc, /ExecStart=.*tsx scripts\/plan-shots\.mts tick/, "the unit runs the tick");
assert.match(svc, /OnFailure=citoviso-alert@%n\.service/, "the house hears of a failure");
assert.match(readFileSync("deploy/systemd/targets.json", "utf8"), /"citoviso-plan-shots\.timer": \{ "target": "prod" \}/, "the timer is a prod timer");
assert.match(readFileSync("scripts/plan-shots.mts", "utf8"), /fillPlanShots\(BUDGET_MS/, "the script calls the filler");
const mod = readFileSync("src/outreach/planShots.ts", "utf8");
assert.match(mod, /ensureHeroShotDetailed\(c\.plan\.artifactId\)/, "renders through the one heroShot path");
assert.doesNotMatch(mod, /\.(insertInto|updateTable|deleteFrom)\(/, "writes nothing to the DB");
// the page keeps reading the cache only (Elek FK-004 H1): its cards show a thumb only for a ready shot
const page = readFileSync("src/console/server.ts", "utf8");
assert.match(page, /thumb: \(await heroShotState\(p\.artifactId\)\)\.kind === "ready" \? planThumbUrl\(i\.token, p\.n\) : null/, "the page's cards read the cache");

console.log("✅ plan-shots-check: a hiányzó mintaképek kiválasztása és a bekötés rendben");
process.exit(0);
