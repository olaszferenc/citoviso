-- 0194 HONLAPOS SZÁLLÁSNAK NE TERVEZZÜNK, ORSZÁGONKÉNT (tulaj 2026-12-14 a koordinátoron át: „honlapos szállásnak ne
-- tervezzünk”; GR-en most csak no_site; országonkénti beállítás, nem kódba égetve).
--
-- country.plan_qualifications: a lead-minősítések (no_site / outdated / modern), amelyeknek az ország tervei a tulaj
-- jóváhagyó lapjára (és így a honlapos automata jóváhagyásra) kerülhetnek, és amelyeknek a nem a tulaj által jóváhagyott
-- sor kimehet (approvalQueue.listPendingApprovals, autoDispatch.runDispatchTick — country.planQualificationOk).
-- A tulaj saját „Mehet”-je marad (a már jóváhagyott sor kimegy). NULL = nincs szűkítés (a mai viselkedés).
-- ⛔ ADDITÍV: új oszlop NULL-lal (HU, HR és a többi ország változatlan); GR = ["no_site"], csak ha még NULL.
ALTER TABLE country ADD COLUMN IF NOT EXISTS plan_qualifications jsonb;
UPDATE country SET plan_qualifications = '["no_site"]'::jsonb WHERE iso2 = 'GR' AND plan_qualifications IS NULL;
