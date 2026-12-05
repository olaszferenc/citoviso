-- 0183 A NEM NYITÓKNAK SZÓLÓ LEVÉL VISSZA, ORSZÁGONKÉNT 50 (tulaj 2026-12-05, szó szerint: „Mindenképp kapcsold
-- vissza országonként 50.”; ADR-0442, ADR-XXXX).
--
-- Minden aktív kiküldési ország (Indulás megnyomva, nincs szüneteltetve) sorában a nem-nyitó levél bekapcsol, és
-- a napi kerete 50. Élesen előtte (2026-12-05 21:58 UTC, csak olvasva): HU nonopener_on = false, cap 0;
-- HR nonopener_on = true, cap 1. Utána: mindkettő true / 50. A nem aktív sorok (BG, ES, FR, IT, PT) változatlanok.
--
-- Az ütem kódban (nonOpenerFollowup.nonOpenerTickShare): országonként a nap maradéka egyenletesen a hétköznapi
-- ablak hátralévő óránkénti köreire, nem egy órában kilőve. Az ablak hétköznap marad (a hétvége csak az első levélé).
-- Idempotens. Visszakapcsolás: a konzol Országok › Kiküldés fülén.

UPDATE country
   SET nonopener_on = true, nonopener_daily_cap = 50
 WHERE launched_at IS NOT NULL AND paused_at IS NULL
   AND (nonopener_on IS DISTINCT FROM true OR nonopener_daily_cap IS DISTINCT FROM 50);
