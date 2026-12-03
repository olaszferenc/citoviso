-- 0176 KÖZVETLEN-VENDÉG GARANCIA (tulaj 2026-12-03, ADR-XXXX; a mérés: ADR-0556):
--   „ha egy év alatt nem kap direkt foglalást, akkor a következő 4 hónapot mi álljuk” ·
--   „mind a kettő ország adminban lehessen állítani adott országhoz: mennyi idő alatt, és mennyi az ingyen hónap” ·
--   „ÁSZF: mi mérjük. ha a rendszer azt mutatja hogy: elküldték az érdeklődést / foglalást” ·
--   „Nem jóváírás kell, hanem x darab hónap ingyen”.
--
-- ① country.guarantee_months       — ennyi hónap alatt kell legalább egy vendég-megkeresésnek jönnie a honlapra
--                                     (0 = az országban nincs garancia);
--    country.guarantee_free_months  — ennyi hónapot nem számlázunk, ha nem jött.
--    Alap: minden ország 0/0 (kikapcsolva), HU 6/6 (a koordinátor javaslata; a tulaj az adminban átállítja).
-- ② tenant_guarantee — tenantonként EGY sor: a fizetős előfizetés születésekor rögzített feltételek (az ország
--    akkori értékei és a feltétel-dokumentum verziója — egy későbbi admin-állítás a már vállalt garanciát nem
--    írja át), a döntés (met = jött megkeresés, free = nem jött → ingyen hónapok) és az ingyen hónapok
--    tényleges időszaka, amikor a megújítás alkalmazta.
--
-- ⛔ ADDITÍV: két új oszlop alapértékkel + egy új tábla; a HU sor két új oszlopa kap értéket, más nem változik.

ALTER TABLE country ADD COLUMN IF NOT EXISTS guarantee_months integer NOT NULL DEFAULT 0;
ALTER TABLE country ADD COLUMN IF NOT EXISTS guarantee_free_months integer NOT NULL DEFAULT 0;
DO $$ BEGIN
  ALTER TABLE country ADD CONSTRAINT country_guarantee_months_check CHECK (guarantee_months BETWEEN 0 AND 36);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE country ADD CONSTRAINT country_guarantee_free_months_check CHECK (guarantee_free_months BETWEEN 0 AND 24);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

UPDATE country SET guarantee_months = 6, guarantee_free_months = 6
 WHERE iso2 = 'HU' AND guarantee_months = 0 AND guarantee_free_months = 0;

CREATE TABLE IF NOT EXISTS tenant_guarantee (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL UNIQUE REFERENCES tenant(id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES subscription(id) ON DELETE SET NULL,
  country         text NOT NULL,
  window_months   integer NOT NULL,
  free_months     integer NOT NULL,
  terms_version   text NOT NULL,
  -- [window_start, window_end): the paid subscription's start (subscription.anchor_date) + window_months.
  window_start    date NOT NULL,
  window_end      date NOT NULL,
  status          text NOT NULL DEFAULT 'pending',
  -- The guest contacts the measurement counted in the window when it decided (booking_request + site_guest_contact).
  contacts        integer,
  decided_at      timestamptz,
  -- The free period as the renewal applied it: [free_from, free_until), no order, no charge.
  free_from       date,
  free_until      date,
  applied_at      timestamptz,
  notified_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  -- Named, not inline: long-work-check reads an inline "… text NOT NULL CHECK (… IN …)" as the work-job kinds.
  CONSTRAINT tenant_guarantee_status_check CHECK (status IN ('pending', 'met', 'free')),
  CONSTRAINT tenant_guarantee_months_check CHECK (window_months > 0 AND free_months > 0),
  CONSTRAINT tenant_guarantee_window_check CHECK (window_end > window_start)
);
CREATE INDEX IF NOT EXISTS tenant_guarantee_pending_idx ON tenant_guarantee (window_end) WHERE status = 'pending';
