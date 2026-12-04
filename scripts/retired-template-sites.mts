// Visible sites on a retired template — list them, or move them now (owner, 2026-12-04).
// The hourly booking-maintenance run does the same move; this is the manual view of it.
//
//   npx tsx scripts/retired-template-sites.mts        # dry run: what would move where
//   npx tsx scripts/retired-template-sites.mts --go   # switch them now

import { pool } from "../src/db/client.js";
import { migrateRetiredTemplateSites } from "../src/tenant/retiredTemplateSites.js";

const go = process.argv.includes("--go");
try {
  const moves = await migrateRetiredTemplateSites({ dryRun: !go });
  if (!moves.length) console.log("Nincs élő oldal kivezetett sablonon.");
  for (const m of moves) {
    console.log(
      `${m.slug ?? m.tenantId} (${m.fromTemplate ?? "HTML-másolat"}) ` +
        (m.problem ? `MARAD — ${m.problem}` : `${go ? "ÁTÁLLÍTVA" : "átállna"} → ${m.n}. terv (${m.to})`),
    );
  }
  if (!go && moves.some((m) => !m.problem)) console.log("\n(száraz futás — a --go állítja át)");
} finally {
  await pool.end();
}
