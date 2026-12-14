-- 0193 AZ ÚJ ORSZÁG ELSŐ TERVEIT A TULAJ NÉZI MEG (tulaj 2026-12-14 a koordinátoron át: „az első 20–30 GR tervet Ferenc
-- egyszer megnézi: a GR honlapos automata jóváhagyás az első 30 GR tervig ne működjön, azok a tulaj lapján várjanak;
-- általános szabályként, országonkénti beállítással, ne kódba égetve”).
--
-- country.site_auto_after: a honlapos lead automata jóváhagyása (outreach/autoApprove.siteAutoApprove, tulaj 2026-12-12)
-- az ország terveit csak akkor hagyja jóvá, ha a tulaj maga már ennyiről döntött a jóváhagyó lapon („tulaj jóváhagyta” /
-- „tulaj: nem mehet ki”). Addig az ország minden terve a tulaj lapján vár. 0 = nincs várakozás (a mai viselkedés).
-- ⛔ ADDITÍV: új oszlop 0-val (HU, HR és a többi ország változatlan); GR = 30, csak ha még 0.
ALTER TABLE country ADD COLUMN IF NOT EXISTS site_auto_after integer NOT NULL DEFAULT 0;
UPDATE country SET site_auto_after = 30 WHERE iso2 = 'GR' AND site_auto_after = 0;
