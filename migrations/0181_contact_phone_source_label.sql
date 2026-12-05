-- 0181 A FELDERÍTÉSI TELEFON LEDGER-FORRÁSA (koordinátor 2026-12-05, zamárdi „balaton parti apartmanok”).
--
-- 12-05-ig az enrichContact minden nem-Places lead felderítési telefonját "osm" forrással írta a ledgerbe
-- (raw.contacts): élesen 31 183 telefon-bejegyzés Maps-kártyás (magellan) leaden „OpenStreetMap”-ként látszott,
-- és egy Maps-kártya étterem-száma OSM-összevonásnak tűnt. A kód (992c670d, discoveryPhoneSource) már a lead
-- saját felderítési forrását írja; ez a tárolt bejegyzéseket igazítja ugyanígy: a telefon-bejegyzés "osm"
-- forrása azon a leaden, amelynek raw.sources-a NEM tartalmazza az "osm"-et → "places", ha Places-lead,
-- különben a lead első forrása (pl. "magellan").
--
-- ⛔ Csak a címke változik: az érték, az ítélet (accepted), a sorrend és minden más bejegyzés érintetlen.
-- Idempotens: a második futás egy sort sem talál. Séma-változás nincs.

UPDATE lead l
   SET raw = jsonb_set(
         l.raw,
         '{contacts}',
         (SELECT jsonb_agg(
                   CASE WHEN e->>'kind' = 'phone' AND e->>'source' = 'osm'
                        THEN jsonb_set(e, '{source}', to_jsonb(
                               CASE WHEN l.raw->'sources' ? 'google_places' THEN 'places'
                                    ELSE coalesce(l.raw->'sources'->>0, 'korábbi adat') END))
                        ELSE e END
                   ORDER BY t.ord)
            FROM jsonb_array_elements(l.raw->'contacts') WITH ORDINALITY AS t(e, ord)))
 WHERE jsonb_typeof(l.raw->'contacts') = 'array'
   AND NOT coalesce(l.raw->'sources', '[]'::jsonb) ? 'osm'
   AND l.raw->'contacts' @> '[{"kind":"phone","source":"osm"}]'::jsonb;
