/**
 * A PORTÁLOS LEVÉL CÉLZÁSA — egy kapcsoló (ADR-0566, tulaj 2026-12-04). Az app_setting `portal_letter_target`:
 *   portal (alap) = csak a nagy portálon (Booking / Szállás.hu / Airbnb, közepes vagy erősebb jel) talált lead kapja;
 *   all           = minden lead a portálos levelet kapja.
 * Deploy nélkül hat (a küldés minden levélnél olvassa).
 *
 *   npx tsx scripts/portal-letter-target.mts            # kiírja a mostani állást
 *   npx tsx scripts/portal-letter-target.mts portal|all # átállítja
 */
import { getSetting, setSetting } from "../src/console/appSettings.js";
import { PORTAL_LETTER_TARGET, portalLetterTarget } from "../src/outreach/searchProof.js";
import { db } from "../src/db/client.js";

const want = process.argv[2];
try {
  if (want !== undefined) {
    if (want !== "portal" && want !== "all") throw new Error("használat: portal-letter-target.mts [portal|all]");
    await setSetting(PORTAL_LETTER_TARGET, want);
    console.log(`portál-levél célzás → ${want}`);
  } else {
    console.log(`portál-levél célzás: ${await portalLetterTarget()} (tárolt érték: ${(await getSetting(PORTAL_LETTER_TARGET)) ?? "—"})`);
  }
} finally {
  await db.destroy();
}
