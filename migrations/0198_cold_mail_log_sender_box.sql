-- 0198 BEMELEGÍTŐ KÜLDŐ-DOMAINEK (Ferenc 2026-12-15): a hideg levél melyik fiókról ment (ajanlat@citoviso.hu /
-- ajanlat@citoviso.eu — src/outreach/warmSender.ts); NULL = a sáv saját fiókja (ajanlat@getcitoviso.com), mint eddig.
-- A bemelegítő fiók napi kerete ebből számol.
-- ⛔ ADDITÍV: új, üres oszlop + részindex; meglévő sorhoz nem nyúl.
ALTER TABLE cold_mail_log ADD COLUMN IF NOT EXISTS sender_box text;
CREATE INDEX IF NOT EXISTS cold_mail_log_sender_box_sent_idx ON cold_mail_log (sender_box, sent_at) WHERE sender_box IS NOT NULL;
