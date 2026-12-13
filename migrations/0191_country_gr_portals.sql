-- GR alap (2026-12-13): the Greek local portals MEASURED after the row was in place (ADR-0538, the country-start step).
--   npx tsx scripts/country-portal-rank.mts --country GR --search 10 \
--     --town "Χανιά,Ρέθυμνο,Ηράκλειο,Νάξος,Πάρος,Κέρκυρα,Ζάκυνθος,Ναύπλιο,Καλαμπάκα,Κασσάνδρα" --min 2
-- „ενοικιαζόμενα δωμάτια <town>” on the keyless search (brave), hosts by towns / hits (dev, 2026-12-13):
--   roomingreece.com 7/10 · greekholidayrentals.com 9/9 · filoxeno.com 8/8 · e-kyklades.gr 3/4 ·
--   travelmyth.gr 3/3 · travelgo.gr 2/2 — lodging portals; 11888.gr 2/2 · 4ty.gr 3/3 — business directories
--   (like xo.gr / vrisko.gr already on the row, they list a host's phone and address).
-- Left out: kayak.com (a meta-search over the global portals), spiti24.gr / rentola.gr (long-term flat rental),
-- airbnb.gr / hometogo.gr / holidu.gr / booking.com (already on the global list).
-- Additive and idempotent: only the hosts the row does not carry yet are appended; nothing else changes.
UPDATE country c
   SET portal_domains = c.portal_domains || (
         SELECT coalesce(jsonb_agg(h ORDER BY o), '[]'::jsonb)
           FROM jsonb_array_elements_text(
                  '["roomingreece.com", "greekholidayrentals.com", "filoxeno.com", "e-kyklades.gr", "travelmyth.gr", "travelgo.gr", "11888.gr", "4ty.gr"]'::jsonb
                ) WITH ORDINALITY AS t(h, o)
          WHERE NOT c.portal_domains ? h
       )
 WHERE c.iso2 = 'GR';
