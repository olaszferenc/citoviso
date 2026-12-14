// THE PLAN CARDS' PICTURES — the timer of src/outreach/planShots.ts (Production coordinator 12-14).
//
//   tsx scripts/plan-shots.mts tick          # render the missing hero shots of the openable links' plans (budget)
//   tsx scripts/plan-shots.mts status        # counts only, renders nothing
//
// PLAN_SHOTS=off in the environment (.env) stops the tick. Own unit, low CPU weight: one Chromium at a time
// (heroShot.acquireRenderSlot), the console and the send lane come first.
import { fillPlanShots } from "../src/outreach/planShots.js";

/** One firing's render budget (TimeoutStartSec=600, with air for the measurement before it). */
const BUDGET_MS = 6 * 60_000;

const cmd = process.argv[2] ?? "tick";
if (cmd !== "tick" && cmd !== "status") {
  console.error("használat: plan-shots.mts tick|status"); // i18n-exempt: operator CLI
  process.exit(2);
}
if (cmd === "tick" && (process.env.PLAN_SHOTS ?? "").toLowerCase() === "off") {
  console.log("plan-shots: PLAN_SHOTS=off, kihagyva"); // i18n-exempt: operator log
  process.exit(0);
}
const r = await fillPlanShots(BUDGET_MS, { dryRun: cmd === "status" });
console.log(`plan-shots ${cmd} @ ${new Date().toISOString()}: ${JSON.stringify(r)}`); // i18n-exempt: operator log
process.exit(0);
