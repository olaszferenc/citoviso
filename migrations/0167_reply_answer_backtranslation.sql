-- 0167 IDEGEN NYELVŰ VÁLASZ: AZ OPERÁTOR A SAJÁT NYELVÉN ÍR, BÁBEL VISSZAFORDÍTJA (tulaj, 2026-11-30,
-- brief ford-t-s-20261130-132632.md: „bármilyen nyelvről legyen szó” · „Csak a saját nyelvemen írok
-- választ.”; terv assets/design-refs/console/valasz-visszaforditas/, A változat).
--
-- MIÉRT KELL. Egy idegen nyelvű beszélgetésben (a lead országa adja a nyelvet) az operátor a konzol-
-- nyelvén szerkeszti a választ. Ha a szöveg eltér Poe javaslatától, nem mehet ki így: Bábel (a fordító
-- munkatárs, ADR-0412 — a kód nem fordít) lefordítja a lead nyelvére, és a válasz UTÁNA, magától megy ki.
-- Addig a küldés 'translating' állapotban áll: a body üres (semmi nem mehet ki belőle), a source_text
-- az operátor szövege, a source_lang a nyelve.
ALTER TABLE outreach_reply_send DROP CONSTRAINT IF EXISTS outreach_reply_send_status_check;
ALTER TABLE outreach_reply_send ADD CONSTRAINT outreach_reply_send_status_check
  CHECK (status IN ('translating', 'scheduled', 'queued', 'sent', 'failed'));

ALTER TABLE outreach_reply_send
  ADD COLUMN IF NOT EXISTS source_text text,
  ADD COLUMN IF NOT EXISTS source_lang text;

COMMENT ON COLUMN outreach_reply_send.source_text IS 'Az operátor szövege a saját konzol-nyelvén, ha Bábel fordította a lead nyelvére (NULL = a body maga az operátor szövege vagy Poe eredetije).';
COMMENT ON COLUMN outreach_reply_send.source_lang IS 'A source_text nyelve (az operátor konzol-nyelve a küldéskor).';
