-- 0189 MEGLÉVŐ DOMAIN BEKÖTÉSE (ADR-0608, az ADR-0020 `own` ágának megvalósítása; tulaj 2026-12-01
-- „Domain: ok mehet”): a vevő a SAJÁT, már meglévő domainjét köti az új honlapjára. Díjmentes,
-- hűség nélkül. Nincs regisztráció és nincs pénz: a folyamat egy ügyintézési szál, amit a digitális
-- kolléga (Neo) visz végig — a vevő a Webcím fülön (és e-mailben) a szolgáltatói belépést adja meg,
-- a kolléga beállítja az A-rekordokat, a gép ellenőrzi (DNS → tanúsítvány) és élesíti.
--
-- Additív: új tábla-pár + egy piaci kapcsoló a pricing_config-on.

-- A piac kínálja-e a harmadik opciót (Árazás → Saját domain panel). Alapból igen.
ALTER TABLE pricing_config ADD COLUMN IF NOT EXISTS own_domain_offered boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS domain_connection (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  site_id         uuid NOT NULL REFERENCES site(id) ON DELETE CASCADE,
  order_intent_id uuid NULL REFERENCES order_intent(id) ON DELETE SET NULL,
  domain          text NOT NULL,
  -- awaiting_access → access_given → (question ↔ access_given) → verifying → live
  -- transfer_requested: a vevő inkább átadja a nevet (a kolléga intézi), utána verifying → live
  -- cancelled: lezárva élesítés nélkül (a vevő vagy az operátor)
  status          text NOT NULL DEFAULT 'awaiting_access'
                  CHECK (status IN ('awaiting_access','access_given','question','transfer_requested','verifying','live','cancelled')),
  -- Felismerés (a rendeléskor és a sor születésekor): ki kezeli a DNS-t, hol a levelezés, van-e régi honlap.
  dns_provider    text NULL,
  nameservers     text[] NULL,
  mail_provider   text NULL,
  had_site        boolean NULL,
  -- A szolgáltató Domain Connect-végpontja (csak felismerés; a gyors út CSAK akkor kínálható, ha a
  -- szolgáltatónál a sablonunk él — lásd DOMAIN_CONNECT_PROVIDERS).
  domain_connect  text NULL,
  -- A belépés TITKOSÍTVA (AES-256-GCM, DOMAIN_CRED_KEY). A beállítás végén (verifying) TÖRLŐDIK.
  cred_enc        text NULL,
  cred_given_at   timestamptz NULL,
  cred_cleared_at timestamptz NULL,
  -- A szolgáltató egyszer használatos kódja (2FA), szintén titkosítva, a felhasználás után törölve.
  code_enc        text NULL,
  -- A kolléga utoljára mikor kapta meg a szálat (a relé ehhez mér: új vevő-esemény = új jegy).
  handed_at       timestamptz NULL,
  -- Az utolsó vevő-oldali esemény (belépés, üzenet, kód, átadás kérése).
  tenant_event_at timestamptz NULL,
  verifying_since timestamptz NULL,
  dns_ok_at       timestamptz NULL,
  live_at         timestamptz NULL,
  -- 24 órás várakozás után egy operátor-riasztás (egyszer).
  alerted_at      timestamptz NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
-- Tenantonként legfeljebb EGY nyitott átkötés.
CREATE UNIQUE INDEX IF NOT EXISTS domain_connection_one_open
  ON domain_connection (tenant_id) WHERE status NOT IN ('live','cancelled');
CREATE INDEX IF NOT EXISTS domain_connection_status ON domain_connection (status);

CREATE TABLE IF NOT EXISTS domain_connection_message (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES domain_connection(id) ON DELETE CASCADE,
  author        text NOT NULL CHECK (author IN ('tenant','colleague','system')),
  via           text NOT NULL DEFAULT 'ui' CHECK (via IN ('ui','email')),
  body          text NOT NULL,
  -- E-mailes bejövő levél forrás-kulcsa (a válaszgyűjtő ugyanazt kétszer is hozhatja).
  source_key    text NULL UNIQUE,
  -- A kolléga/rendszer üzenete e-mailben is kiment-e a vevőnek.
  mailed_at     timestamptz NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS domain_connection_message_conn ON domain_connection_message (connection_id, created_at);
