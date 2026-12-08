-- 0186 PRÓBA HOSSZA ORSZÁGONKÉNT (tulaj 2026-12-08, ADR-0593):
--   „lehet, hogy nem érné meg két hónapot adni … elvileg beküldjük a Google-nek indexálásra ezt az aldomaint.
--    Akkor azért két hónap csak kéne rá, nemhogy látható eredmények legyenek, meg kattintások” → 2 hónap,
--   országonként állítható (a „Kiküldés” fülön, a garancia mellett).
--
-- country.trial_days — az ingyenes próba hossza napban ebben az országban (1–90; a /pricing régi globális
-- `free_trial.days` értéke ezentúl csak a tartalék annak, akinek nincs ország-sora). Alap: 60 nap = 2 hónap.
-- A már futó próbák vége NEM változik (free_trial.trial_until az indításkor rögzült).
--
-- ⛔ ADDITÍV: egy új oszlop alapértékkel, más nem változik.

ALTER TABLE country ADD COLUMN IF NOT EXISTS trial_days integer NOT NULL DEFAULT 60;
DO $$ BEGIN
  ALTER TABLE country ADD CONSTRAINT country_trial_days_check CHECK (trial_days BETWEEN 1 AND 90);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
