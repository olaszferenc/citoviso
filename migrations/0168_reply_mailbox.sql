-- VÁLASZ MINDEN POSTAFIÓKBÓL (tulaj 2026-11-30: „Figyeljük-e az összes e-mailt, amiről kiment, és válaszolhatnak rá?”).
--
-- Eddig csak a megkeresett lead címéről jött válasz került az irányítópult „Válaszok a megkeresésekre”
-- listájába; a próba / tenant / rendelés címéről érkező válasz egy platform-levélre (ár-hiány értesítő,
-- számla, próba, belépés) a szerveren „nem lead”-ként eldobódott (2026-11-30: egy próba-tenant
-- „töröljön a névsorából” levele így nem jelent meg). Mostantól az is ide kerül, két jelöléssel:
--   mailbox — melyik postafiókunkba érkezett (pl. a platform- vagy a hideg sáv postafiókja); NULL = régi sor / SMS;
--   context — 'outreach' (megkeresésre jött) | 'platform' (a tenantnak küldött rendszerlevélre jött).
ALTER TABLE outreach_reply ADD COLUMN IF NOT EXISTS mailbox text;
ALTER TABLE outreach_reply ADD COLUMN IF NOT EXISTS context text NOT NULL DEFAULT 'outreach'
  CHECK (context IN ('outreach', 'platform'));
