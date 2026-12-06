-- KIKÜLDÉSI NAPOK LEVÉLTÍPUSONKÉNT (tulaj 2026-12-05/06, ADR-0576; terv: assets/design-refs/console/kikuldesi-napok/, „B”).
--
-- Az ország sora eddig EGY hétnap-maszkot hordozott (send_weekdays, 0155) — ma a hideg első levél napjai
-- (a 0182 hétvégi próba HU/HR-en szombatot és vasárnapot is ad). A többi levél napjai a kódban voltak:
--   nonopener_weekdays   ← a nem nyitóknak szóló levél: a maszk hétfő–péntekre vágva (leadClock.weekdaysOnlyOf, 0182)
--   trial_weekdays       ← a próba-levelek: ugyanaz a vágás
--   behavior_weekdays    ← a viselkedés-üzenet: hétfő–péntek (ADR-0439, kódba égetve)
--   escalation_weekdays  ← az eszkalációs emlékeztető: a hét minden napja (ADR-0287, kódba égetve)
-- A bitek ugyanazok, mint a send_weekdays-ben (H=1, K=2, Sze=4, Cs=8, P=16, Szo=32, V=64).
--
-- Az alapérték és a visszatöltés a MAI működés, így a migráció után minden levél pontosan akkor megy, mint előtte:
-- a nem-nyitó és a próba-levél a sor maszkjának hétköznapjai (send_weekdays & 31; a 127-es HU/HR sor → 31).
-- Az ünnepnap-szabályok változatlanok. Idempotens.
ALTER TABLE country
  ADD COLUMN IF NOT EXISTS nonopener_weekdays smallint NOT NULL DEFAULT 31 CHECK (nonopener_weekdays BETWEEN 0 AND 127),
  ADD COLUMN IF NOT EXISTS trial_weekdays smallint NOT NULL DEFAULT 31 CHECK (trial_weekdays BETWEEN 0 AND 127),
  ADD COLUMN IF NOT EXISTS behavior_weekdays smallint NOT NULL DEFAULT 31 CHECK (behavior_weekdays BETWEEN 0 AND 127),
  ADD COLUMN IF NOT EXISTS escalation_weekdays smallint NOT NULL DEFAULT 127 CHECK (escalation_weekdays BETWEEN 0 AND 127);

-- A mai vágás: a sor maszkja hétfő–péntekre (ha a sor egy hétköznapot sem tartalmaz, a vágás 0 — az a mai „zárva”).
UPDATE country SET nonopener_weekdays = send_weekdays & 31, trial_weekdays = send_weekdays & 31
 WHERE nonopener_weekdays = 31 AND trial_weekdays = 31 AND (send_weekdays & 31) <> 31;
