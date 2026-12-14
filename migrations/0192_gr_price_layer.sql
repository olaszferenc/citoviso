-- 0192 A GÖRÖG ÁR-RÉTEG (tulaj 2026-12-14 a koordinátoron át: „GR árak migrációval, a horvát árak egy az egyben, a 0149
-- mintájára”). A görög indulás utolsó lépése (0190 ②: az üres, jóvá nem hagyott 'gr' ár-régió).
--
-- A horvát réteg (0149) EGY AZ EGYBEN, euróban — élesen és dev-en mérve 2026-12-14 (olvasás), a 0149 óta változatlan:
--   alapdíj 5 €, 2 ingyen hónap éves fizetésnél, saját domain csomagon kívül 3 €/hó, jóváhagyva;
--   modulok: képek 1 · szobák 2 · felszereltség 1 · árak 1 · térkép 1 · nyitvatartás 1 · miért mi 1 · vélemények 2 ·
--   programajánló 1 · online foglalás 2 · e-mail 1 · többnyelvűség 13 / 6 nyelv 16 / 28 nyelv 21 €;
--   Alap 7 € · Ajánlott 13 € · Teljes 18 € (a csomagár a kódban alapdíj + modulok, pricing.ts computeMonthly).
-- Saját domain: .com (NEM .gr), a csomag része; beszerzés 4 899 Ft/év nettó (Websupport-mérés 2026-10-11), a költség a
-- regisztrátor pénznemében (HUF), plafon 6 200 Ft; vállalás 1 hónap, mint a HR sorban.
--
-- Összegek a pénznem MINOR egységében (a 0190 sor minor_units = true: 1 € = 100).
-- ⛔ ADDITÍV: a 0190 ÜRES gr sorát tölti (csak ha még üres és nem jóváhagyott); máshol semmit nem ír át — a konzolon már
--    szerkesztett sor marad. A HU / HR sorokhoz nem nyúl.
-- ⛔ A piac ettől még ZÁRVA (market sor nincs) — élesre a deployjal kerül, a piacnyitás külön döntés.

INSERT INTO pricing_config (
  region, currency, base_monthly, annual_free_months, custom_domain_monthly, pricing_confirmed,
  domain_max_price_eur, domain_min_commitment_months, domain_min_package_monthly, domain_buyout_price,
  domain_free_in_package, minor_units, updated_at
) VALUES ('gr', 'EUR', 500, 2, 300, true, 15, 1, 500, 5400, true, true, now())
ON CONFLICT (region) DO UPDATE SET
  currency = EXCLUDED.currency,
  base_monthly = EXCLUDED.base_monthly,
  annual_free_months = EXCLUDED.annual_free_months,
  custom_domain_monthly = EXCLUDED.custom_domain_monthly,
  pricing_confirmed = EXCLUDED.pricing_confirmed,
  domain_max_price_eur = EXCLUDED.domain_max_price_eur,
  domain_min_commitment_months = EXCLUDED.domain_min_commitment_months,
  domain_min_package_monthly = EXCLUDED.domain_min_package_monthly,
  domain_buyout_price = EXCLUDED.domain_buyout_price,
  domain_free_in_package = EXCLUDED.domain_free_in_package,
  minor_units = EXCLUDED.minor_units,
  updated_at = now()
WHERE pricing_config.base_monthly = 0 AND NOT pricing_config.pricing_confirmed;

INSERT INTO module_price_region (region, module_id, price_monthly) VALUES
  ('gr', 'gallery', 100),
  ('gr', 'rooms', 200),
  ('gr', 'amenities', 100),
  ('gr', 'pricing', 100),
  ('gr', 'location', 100),
  ('gr', 'hours', 100),
  ('gr', 'usp', 100),
  ('gr', 'reviews', 200),
  ('gr', 'poi', 100),
  ('gr', 'booking', 200),
  ('gr', 'email', 100),
  ('gr', 'multilang', 1300),
  ('gr', 'multilang6', 1600),
  ('gr', 'multilang28', 2100)
ON CONFLICT (region, module_id) DO NOTHING;

INSERT INTO domain_tld (
  region, tld, offered, cost_net, cost_currency, cost_measured_at, max_cost, monthly_fee, free_in_package, sort, minor_units
) VALUES ('gr', '.com', true, 4899, 'HUF', '2026-10-11T09:30:00Z', 6200, 300, true, 0, true)
ON CONFLICT (region, tld) DO NOTHING;
