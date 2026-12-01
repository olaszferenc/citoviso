-- EGY LEAD, EGY NAP, EGY HIDEG LEVÉL (2026-12-01, koordinátor: a „Nyugi-lak, Tiszakécske” lead 07:00 UTC-től
-- 131 hideg levelet kapott, ~2 percenként, felváltva a nyugilak@gmail.hu és a nyugilak@gmail.com címre — mindkettő
-- 5.1.1-gyel visszapattant, és a visszapattanás utáni újraküldés a lead MÁSIK címét tartotta „javított címnek”;
-- az „újraküldésre jelölve” jel a sikeres küldéskor elveszett, a visszavett levél a napi keretbe nem számít).
--
-- cold_mail_log — MINDEN kiment hideg levél egy sora, ami SOHA nem vész el (a prospect.email_sent_at bélyegét a
-- „nem kézbesült = nem kiküldött” szabály leveszi, ez a sor marad). Erre épül (src/outreach/coldMailLog.ts):
--   · a napi egy-levél őr: egy leadre és egy címre 24 órán belül legfeljebb egy levél, a küldés előtti utolsó ponton;
--   · az egyszeri újraküldés: ha a leadnek már volt újraküldött levele, a következő visszapattanás végleges;
--   · a DSN párosítása a SAJÁT levelére (Message-ID, ennek híján cím + idő), egy DSN egyszer számít.
CREATE TABLE IF NOT EXISTS cold_mail_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id uuid NOT NULL,
  prospect_id uuid NOT NULL,
  -- recipientKey(): kisbetűs, trimmelt, +címke nélkül (src/email/address.ts)
  address_key text NOT NULL,
  -- a kimenő levél Message-ID-je (<…@…>); a küldés után kerül rá, a visszatöltött soroknál NULL
  message_id text,
  -- a lead korábbi levele után ment (újraküldés)
  resend boolean NOT NULL DEFAULT false,
  sent_at timestamptz NOT NULL DEFAULT now(),
  -- a levélre jött végleges DSN (egy DSN egyszer számít)
  bounced_at timestamptz,
  bounce_status text,
  -- 'backfill' = a 0172 visszatöltése, 'send' = a küldő út
  source text NOT NULL DEFAULT 'send'
);
CREATE INDEX IF NOT EXISTS cold_mail_log_address_idx ON cold_mail_log (address_key, sent_at DESC);
CREATE INDEX IF NOT EXISTS cold_mail_log_lead_idx ON cold_mail_log (lead_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS cold_mail_log_message_idx ON cold_mail_log (message_id) WHERE message_id IS NOT NULL;

-- Visszatöltés abból, amit a DB tud (a napló ennél pontosabb, de nem SQL-ből olvasható):
-- ① minden prospect, amelynek e-mail-bélyege áll — egy levél a bélyeg idején, a mostani címre;
INSERT INTO cold_mail_log (lead_id, prospect_id, address_key, sent_at, source)
SELECT p.lead_id, p.id, regexp_replace(lower(trim(p.contact_email)), '\+[^@]*@', '@'), p.email_sent_at, 'backfill'
FROM prospect p
WHERE p.email_sent_at IS NOT NULL AND p.contact_email IS NOT NULL AND trim(p.contact_email) <> ''
  AND NOT EXISTS (SELECT 1 FROM cold_mail_log c WHERE c.source = 'backfill');
-- ② a visszavett (nem kézbesült) levelek: a kiküldési sor utolsó kísérlete egy levél volt a sor prospectjének
--    címére (a bélyegét a visszavétel levette, ezért ① nem látja). Az ÚJRAKÜLDÉS-sor levele maga is újraküldés
--    lehetett — ezt a DB nem tudja; a napi őr 24 óráig így is tartja.
INSERT INTO cold_mail_log (lead_id, prospect_id, address_key, sent_at, source)
SELECT d.lead_id, p.id, regexp_replace(lower(trim(p.contact_email)), '\+[^@]*@', '@'), d.last_attempt_at, 'backfill'
FROM outreach_dispatch d
JOIN prospect p ON p.id = d.prospect_id
WHERE d.last_attempt_at IS NOT NULL
  AND (d.note LIKE 'ÚJRAKÜLDÉS (nem kézbesült%' OR d.note LIKE 'VISSZAPATTANT (%')
  AND p.email_sent_at IS NULL AND p.contact_email IS NOT NULL AND trim(p.contact_email) <> ''
  AND NOT EXISTS (SELECT 1 FROM cold_mail_log c WHERE c.lead_id = d.lead_id AND abs(extract(epoch FROM c.sent_at - d.last_attempt_at)) < 900);
-- ③ az első levél ideje a kísérlet-címkéből (prospectenként egyszer íródik, a visszavétel nem törli): így látszik,
--    ha egy ÚJRAKÜLDÉS-sor levele már maga is újraküldés volt (két levél → az egyszeri újraküldés elhasználva).
INSERT INTO cold_mail_log (lead_id, prospect_id, address_key, sent_at, source)
SELECT p.lead_id, p.id, regexp_replace(lower(trim(p.contact_email)), '\+[^@]*@', '@'), v.first_at, 'backfill'
FROM (SELECT prospect_id, min(sent_at) AS first_at FROM outreach_send_variant GROUP BY prospect_id) v
JOIN prospect p ON p.id = v.prospect_id
WHERE p.contact_email IS NOT NULL AND trim(p.contact_email) <> ''
  AND NOT EXISTS (SELECT 1 FROM cold_mail_log c WHERE c.lead_id = p.lead_id AND abs(extract(epoch FROM c.sent_at - v.first_at)) < 900);
