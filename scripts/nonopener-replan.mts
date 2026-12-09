// THE NON-OPENER RE-PLAN's timer (src/outreach/nonOpenerReplan.ts; owner 2026-12-08 „építsd meg az újratervezést, az új
// leadek után”). Own unit (citoviso-nonopener-replan) with a lower CPU weight than the chain's supply; the step itself makes
// nothing while the gate has new-lead work queued, the box is hot or short of memory.
//
//   tsx scripts/nonopener-replan.mts tick          # select + make plans inside the firing's budget
//   tsx scripts/nonopener-replan.mts status        # rows per status, and how many may wait for the owner
//   tsx scripts/nonopener-replan.mts select <n>    # ① only: select up to n leads (no plan made)
//
// NONOPENER_REPLAN=off in the env stops the tick (the unit then does nothing).
import { sql } from "kysely";
import { db } from "../src/db/client.js";
import { allCountriesSync } from "../src/country.js";
import { nonOpenerDailyCapOf } from "../src/outreach/nonOpenerFollowup.js";
import { nonOpenerReplanStep, replanWaitingRoom, selectNonOpenerReplans } from "../src/outreach/nonOpenerReplan.js";

/** The firing's deadline (TimeoutStartSec=600, with air) … */
const TICK_DEADLINE_MS = 480_000;
/** …minus one lead's two plans under load (12-08: a regeneration took over 2 minutes): the last moment a lead may start. */
const ITEM_RESERVE_MS = 180_000;

async function main(): Promise<void> {
  const [cmd, a] = process.argv.slice(2);
  switch (cmd) {
    case "tick": {
      if ((process.env.NONOPENER_REPLAN ?? "").toLowerCase() === "off") {
        console.log("nem-nyitó újratervezés: kikapcsolva (NONOPENER_REPLAN=off)"); // i18n-exempt: operator log
        return;
      }
      const r = await nonOpenerReplanStep(TICK_DEADLINE_MS - ITEM_RESERVE_MS);
      console.log(`${new Date().toISOString()} nem-nyitó újratervezés: ${JSON.stringify(r)}`); // i18n-exempt: operator log
      return;
    }
    case "status": {
      const r = await sql<{ status: string; n: number }>`select status, count(*)::int as n from nonopener_replan group by 1 order by 1`.execute(db);
      for (const x of r.rows) console.log(`${String(x.n).padStart(6)}  ${x.status}`);
      console.log(`várhat egyszerre: ${replanWaitingRoom(allCountriesSync().map((c) => nonOpenerDailyCapOf(c.iso2)))}`); // i18n-exempt: operator log
      return;
    }
    case "select": {
      const n = Number(a);
      if (!(n > 0)) throw new Error("select <n>");
      console.log(JSON.stringify(await selectNonOpenerReplans(n)));
      return;
    }
    default:
      throw new Error("parancs: tick | status | select <n>");
  }
}

main()
  .catch((e) => {
    console.error((e as Error).message);
    process.exitCode = 1;
  })
  .finally(() => db.destroy());
