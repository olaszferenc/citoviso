-- ORSZÁGONKÉNTI FELADÓNÉV (tulaj 2026-11-30: „Minden országban az adott országhoz tartozó névvel legyen
-- az aláírás … egy magyar, teljesen ismeretlen [név] … teljesen bizalmatlanságot fog okozni.”).
--
-- A személyes levél (a tulaj levele, a személyes változat, a nem-nyitó levél) látható feladója és
-- aláírása az ország SORÁBÓL jön. NULL = az országnak nincs saját neve:
--   · HU: a beállított alapnév (OUTREACH_FOLLOWUP_SENDER_NAME) — a tulaj neve sosem kerül a repóba;
--   · minden más ország: NINCS személyes levél (a kiküldés megmondja, miért) — a magyar név SOHA.
-- Visszatöltés: a 2026-11-30-i SOS-javítás éles env-értékei (OUTREACH_FOLLOWUP_SENDER_NAME_<CC>), hogy
-- a migráció után a levél pontosan ugyanazzal a névvel menjen, mint előtte. A konzol
-- Országok › Kiküldés lapján szerkeszthető.
ALTER TABLE country ADD COLUMN IF NOT EXISTS sender_name text
  CHECK (sender_name IS NULL OR (btrim(sender_name) <> '' AND length(sender_name) <= 80));

UPDATE country SET sender_name = v.name
  FROM (VALUES
    ('HR', 'Ana Kovačić'),
    ('BG', 'Мария Иванова'),
    ('ES', 'Lucía Martínez'),
    ('FR', 'Camille Laurent'),
    ('IT', 'Giulia Rossi'),
    ('PT', 'Ana Ferreira')
  ) AS v(iso2, name)
 WHERE country.iso2 = v.iso2 AND country.sender_name IS NULL;
