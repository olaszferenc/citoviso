-- 0175 DIRECT-GUEST MEASURE (tulaj 2026-12-03, ADR-0550): "előbb magunknak mérni", whether a live site brings guests
-- past the portals — the evidence behind any promise the cold letter makes ("ha beírják a nevét a Google-be, Ön
-- jön fel", "egy hónap alatt X közvetlen foglalás").
--
-- ① site_guest_contact: one row per guest booking request / enquiry on a live site, with WHERE the guest came from
--    (the referrer host of that visitor's first page today, from site_visit; 'direct' when none). The enquiry is not
--    stored anywhere else (it is a mail), so this is its only count.
-- ② search_console_query: the Search Console search-analytics rows per site · day · query (clicks, impressions,
--    average position), pulled daily for every verified property (free API, the same service account).
--
-- ⛔ ADDITIVE: two new tables, nothing else changes.

CREATE TABLE IF NOT EXISTS site_guest_contact (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id            uuid NOT NULL REFERENCES site(id) ON DELETE CASCADE,
  kind               text NOT NULL,
  source             text NOT NULL,
  booking_request_id uuid REFERENCES booking_request(id) ON DELETE SET NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  -- Named, not inline: long-work-check reads an inline "kind text NOT NULL CHECK (kind IN …)" as the work-job kinds.
  CONSTRAINT site_guest_contact_kind_check CHECK (kind IN ('booking', 'enquiry'))
);
CREATE INDEX IF NOT EXISTS site_guest_contact_site_idx ON site_guest_contact (site_id, created_at DESC);

CREATE TABLE IF NOT EXISTS search_console_query (
  site_id     uuid NOT NULL REFERENCES site(id) ON DELETE CASCADE,
  property    text NOT NULL,
  day         date NOT NULL,
  query       text NOT NULL,
  clicks      integer NOT NULL,
  impressions integer NOT NULL,
  position    real NOT NULL,
  fetched_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (site_id, day, query)
);
