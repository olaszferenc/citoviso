-- 0177 KÍSÉRLET-MOTOR: a „C” portálos levél (tulaj 2026-12-03: „A C levél jó.”) — body_style `kereses`.
-- A tulaj levele, csak a második bekezdés más: a MÉRT Google-találati oldal (raw.portalSearch.serp, ADR-0556
-- serpPortalAhead) — „ha ma valaki beírja a Google-be, hogy „{név} {település}”, az első találat a {portál}” —,
-- a Cornell-mondat a linkkel változatlanul, a legutóbbi ügyfél mért első havi vendég-száma (3 alatt kimarad) és az
-- ország garanciája (csak ha mindkét száma > 0). Csak a mért leadnél jogosult; minden más lead a mai levelet kapja.
-- A SZÖVEG a kódban él, T()-vel (src/outreach/experimentCopy.ts searchParagraph) — a `template` NULL.
-- BEKAPCSOLVA: a tulaj jóváhagyta; élesre csak a deploy viszi (külön engedéllyel).
INSERT INTO outreach_variant (dimension, key, label, template, enabled) VALUES
  ('body_style', 'kereses', 'Portálos levél (C): „a Google-ben a {portál} az első találat” — csak mért leadnél', NULL, true)
ON CONFLICT (dimension, key) DO NOTHING;
