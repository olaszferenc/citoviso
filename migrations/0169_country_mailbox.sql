-- ORSZÁGONKÉNTI FELADÓ-POSTAFIÓK (tulaj 2026-11-30: „Ok” — a koordinátor briefje, ADR-0529; az ADR-0521 folytatása).
--
-- Minden ország hideg levele a SAJÁT helyi nevű postafiókjáról megy (pl. ana.kovacic@<hideg domain>):
-- a név az ország sorának `sender_name`-je (0166), ékezet és cirill betű nélkül, átírással.
--
--   country.sender_mailbox      — a postafiók teljes címe, amelyet a gép LÉTREHOZOTT (a létrehozás után írja,
--                                 soha kézzel). NULL = nincs postafiók → a nem HU ország nem kész.
--   country.sender_mailbox_old  — a korábbi nevek postafiókjai: a név változásakor új fiók készül, a régiek
--                                 válaszait a válaszolvasó továbbra is olvassa.
--
-- Additív: új oszlopok, adat nem változik. (Melyik postafiókba jött a válasz: outreach_reply.mailbox, 0168.)
ALTER TABLE country ADD COLUMN IF NOT EXISTS sender_mailbox text
  CHECK (sender_mailbox IS NULL OR sender_mailbox ~ '^[a-z0-9][a-z0-9.-]{0,62}@[a-z0-9.-]+\.[a-z]{2,}$');
ALTER TABLE country ADD COLUMN IF NOT EXISTS sender_mailbox_old text[] NOT NULL DEFAULT '{}';
