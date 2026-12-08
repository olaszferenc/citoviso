-- A LEAD SAJÁT SZEZONJA A VÁLASZÁBÓL (tulaj 2026-12-08, Leander Vendégház: „A vendégház csak 2027. április 01-től
-- 2027. október 31-ig van nyitva” → „1. szerintem igen”: a terv mutassa). Gépi szabály olvassa ki a válaszból
-- (src/replies/ownerSeason.ts), a lead terve a nyitvatartással újrarenderelődik (src/generator/ownerPlan.ts).
-- 'MM-DD' napok, év nélkül (a szezon ismétlődik).
ALTER TABLE lead_owner_plan ADD COLUMN IF NOT EXISTS open_from text CHECK (open_from IS NULL OR open_from ~ '^\d\d-\d\d$');
ALTER TABLE lead_owner_plan ADD COLUMN IF NOT EXISTS open_until text CHECK (open_until IS NULL OR open_until ~ '^\d\d-\d\d$');
-- a válasz mondata, amiből a szezon jött (a terv Forrás-nyoma)
ALTER TABLE lead_owner_plan ADD COLUMN IF NOT EXISTS season_evidence text;
