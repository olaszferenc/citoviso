-- 0195 A LEVÉL-FELEZÉS ÁGA (Production 2026-12-15, Ferenc döntése: „FELEZÉS valódi címzetteken”).
--
-- A 12-14-i újraküldés maradéka leadenként váltakozva két ágra megy:
--   a = a 12-06-án kiment levél (kód nélküli címke-link, próba-belépés nélkül, az országos személynév a feladó);
--   b = a mai levél.
-- Soronként egy kiment levél: melyik kísérlet, melyik ág, melyik cold_mail_log sor. A mérés (gmailes / nem gmailes
-- megnyitás, tervnézés 150 percen belül) innen olvassa, ki melyiket kapta; az a-ágas lead kód nélküli címke-linkje
-- ebből a sorból nyit (previewLabel.ts legacyProspectTokenForLabel).
-- ⛔ ADDITÍV: új tábla, meglévő adathoz nem nyúl.
CREATE TABLE IF NOT EXISTS letter_ab_arm (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  experiment       text NOT NULL,
  arm              text NOT NULL CHECK (arm IN ('a', 'b')),
  lead_id          uuid NOT NULL,
  prospect_id      uuid NOT NULL,
  cold_mail_log_id uuid REFERENCES cold_mail_log (id) ON DELETE CASCADE,
  sent_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (experiment, lead_id)
);
CREATE INDEX IF NOT EXISTS letter_ab_arm_prospect ON letter_ab_arm (prospect_id, arm);
