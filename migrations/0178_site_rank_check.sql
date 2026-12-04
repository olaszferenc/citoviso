-- 0178 GOOGLE-HELYEZÉS HETI MÉRÉSE (tulaj 2026-12-04, ADR-XXXX): minden élő, fizetős ügyfél saját oldala hányadik
-- ORGANIKUS találat a „{szállásnév} {település}” keresésre a Google-találati oldalon (Startpage = Google-találat;
-- a szponzorált hirdetés NEM hely), és ki áll előtte. Kiegészítésül a Search Console átlagpozíciója ugyanarra a
-- keresésre (search_console_query, félrevezető lehet — csak tájékoztató). Egy sor = egy SIKERES mérés: a
-- bot-ellenőrzés, az üres találati lap és a hiba NEM kerül ide (src/visibility/rankCheck.ts storableResults),
-- azt a következő futás újrapróbálja. `actions` = amit a gép a mérés után maga lépett (javítási szabály).
-- Író: scripts/rank-check-tick.mts; olvasó: a levél mért ígéret-mondata (searchProof.ts partnerProof) és az
-- ügyfél-admin Forgalom-sora. A site-tal együtt törlődik (PURGE_TABLES).
CREATE TABLE IF NOT EXISTS site_rank_check (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id      uuid NOT NULL,
  query        text NOT NULL,
  engine       text NOT NULL,
  own_rank     integer NULL,
  first_big    jsonb NULL,
  top          jsonb NOT NULL DEFAULT '[]'::jsonb,
  gsc_position real NULL,
  -- MÁSODLAGOS mérés (koordinátor 2026-12-04): az egybeírt név + település („dunavibehouse dömsöd”) — tárolt
  -- tájékoztató adat; a mondatot és a javítási kört KIZÁRÓLAG a szóközös alak (query / own_rank) dönti el.
  alt_query    text NULL,
  alt_own_rank integer NULL,
  actions      jsonb NOT NULL DEFAULT '[]'::jsonb,
  checked_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT site_rank_check_site_fk FOREIGN KEY (site_id) REFERENCES site(id) ON DELETE CASCADE,
  CONSTRAINT site_rank_check_engine_chk CHECK (engine IN ('google')),
  CONSTRAINT site_rank_check_own_rank_chk CHECK (own_rank IS NULL OR own_rank >= 1),
  CONSTRAINT site_rank_check_alt_own_rank_chk CHECK (alt_own_rank IS NULL OR alt_own_rank >= 1)
);
CREATE INDEX IF NOT EXISTS site_rank_check_site_at_idx ON site_rank_check (site_id, checked_at DESC);
