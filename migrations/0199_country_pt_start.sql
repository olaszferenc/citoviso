-- 0199 PORTUGÁLIA INDÍTÁSA (Ferenc 2026-12-16 a koordinátoron át: „legelőször aktiválni kell Portugáliát”; brief
-- pt-inditas/A-portugal-alap). A GR minta (0190, 0193, 0194) — de a PT sor és az ár-réteg már él a 0150 óta (a HR árak
-- egy az egyben: alapdíj 5 €, modulok, .com a csomagban), így ez a migráció a meglévő sort hozza indítható állapotba.
--
-- ① Search keywords: Portuguese first (the Maps UI is read in pt-PT, browser_locale pt-PT). The Alojamento Local
--    register's own words (alojamento local; the RNAL modalities moradia / quartos / apartamento), the rural forms
--    (turismo rural, casa de campo) and the guests' words (casa de férias, guest house, villa, apartments). „hotel” and
--    „parque de campismo” are dropped: hotels are not a target (planExcludeNameWords) and a campsite is not a no-site
--    lodging host. The per-word yield is measured on the first dev crawl (PT dev-próba) — a later migration reorders.
-- ② Local portals MEASURED (scripts/country-portal-rank.mts --country PT --search 12, towns Lagos, Albufeira, Tavira,
--    Funchal, Ponta Delgada, Ericeira, Sintra, Peniche, Nazaré, Porto, Óbidos, Monsaraz; 2026-12-16, brave):
--    traventia.pt 8/12 · accoportugal.pt 6/12 · mediaferias.com 4/12 · portugal-alojamento.pt 3/12 — national lodging
--    portals / holiday-rental listings. Left out: cozycozy, kayak, trivago, momondo, destinia, logitravel, hoteis.com
--    (meta-search / global OTAs), almadeviajante / vagamundos / timeout (travel blogs), flatio (mid-term rental).
-- ③ Public holidays 2026 + 2027 from the automatic source (Nager.Date, national „Public” only — src/holidaySource.ts),
--    as full dates (the 0150 row carried month-day pairs): Ano Novo, Sexta-feira Santa, Páscoa, 25 de Abril, 1 de Maio,
--    Corpo de Deus, 10 de Junho, 15 de Agosto, 5 de Outubro, 1 de Novembro, 1 e 8 de Dezembro, Natal. Carnaval is
--    optional (not „Public”); the Azores / Madeira regional days are not national.
-- ④ The owner's rules for a new country (0193 / 0194, GR): the first 30 plans wait on the owner's page
--    (site_auto_after 30), plans only for no-site lodgings (plan_qualifications ["no_site"]), every weekday (127, the
--    HR / GR row), daily quota 0 until the owner approved 20 PT plans (owner 12-16: „élesítéskor napi keret 0; Ferenc 20
--    PT tervet jóváhagy, utána 40”).
--
-- ⛔ The market stays SHUT: no `market` row here (the start is the coordinator's step, with the owner's leave).
-- ⛔ Touches ONLY a PT row that was never launched (launched_at IS NULL) and still holds the 0150 values it replaces —
--    a row the owner already edited on the console is kept as it is. HU / HR / GR and the others are not touched.
UPDATE country SET
  search_keywords = '{"accommodation": ["alojamento local", "casa de férias", "turismo rural", "quartos", "apartamentos", "moradia", "casa de campo", "guest house", "villa", "apartments"]}'::jsonb,
  updated_at = now()
WHERE iso2 = 'PT' AND launched_at IS NULL
  AND search_keywords = '{"accommodation": ["alojamento", "hotel", "alojamento local", "casa de hóspedes", "turismo rural", "apartamentos turísticos", "parque de campismo"]}'::jsonb;

UPDATE country c
   SET portal_domains = c.portal_domains || (
         SELECT coalesce(jsonb_agg(h ORDER BY o), '[]'::jsonb)
           FROM jsonb_array_elements_text(
                  '["traventia.pt", "accoportugal.pt", "mediaferias.com", "portugal-alojamento.pt"]'::jsonb
                ) WITH ORDINALITY AS t(h, o)
          WHERE NOT c.portal_domains ? h
       )
 WHERE c.iso2 = 'PT';

UPDATE country SET
  public_holidays = '[
    "2026-01-01", "2026-04-03", "2026-04-05", "2026-04-25", "2026-05-01", "2026-06-04", "2026-06-10", "2026-08-15",
    "2026-10-05", "2026-11-01", "2026-12-01", "2026-12-08", "2026-12-25",
    "2027-01-01", "2027-03-26", "2027-03-28", "2027-04-25", "2027-05-01", "2027-05-27", "2027-06-10", "2027-08-15",
    "2027-10-05", "2027-11-01", "2027-12-01", "2027-12-08", "2027-12-25"
  ]'::jsonb,
  holiday_source = 'Nager.Date (date.nager.at)',
  holiday_fetched_at = now(),
  updated_at = now()
WHERE iso2 = 'PT' AND launched_at IS NULL AND coalesce(holiday_source, '') = '';

UPDATE country SET send_weekdays = 127, daily_quota = 0, updated_at = now()
WHERE iso2 = 'PT' AND launched_at IS NULL AND send_weekdays = 31 AND daily_quota = 40;

UPDATE country SET site_auto_after = 30 WHERE iso2 = 'PT' AND site_auto_after = 0;
UPDATE country SET plan_qualifications = '["no_site"]'::jsonb WHERE iso2 = 'PT' AND plan_qualifications IS NULL;
