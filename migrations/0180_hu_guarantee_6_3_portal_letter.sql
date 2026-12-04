-- 0180 A PORTÁLOS LEVÉL (tulaj 2026-12-04, ADR-0566) + a magyar garancia 6/3.
--
-- ① A tulaj döntése: Magyarországon 6 hónap az ablak, 3 hónap jár ingyen (a 0176 a koordinátor 6/6 javaslatával
--    indult). Csak akkor írja át, ha a HU sor még a 0176 alapértékén (6/6) áll — egy azóta az adminban beállított
--    értékhez nem nyúl. A már rögzített tenant_guarantee sorok (a vásárláskori számok) érintetlenek.
-- ② A body_style `kereses` változat mostantól a tulaj szó szerinti portálos levele (a 12-03-i „C” levél helyett);
--    csak a címkéje változik, a kulcs és a mérés (kattintás) marad.
--
-- ⛔ ADDITÍV adatjavítás: két UPDATE, séma-változás nincs.

UPDATE country SET guarantee_free_months = 3
 WHERE iso2 = 'HU' AND guarantee_months = 6 AND guarantee_free_months = 6;

UPDATE outreach_variant
   SET label = 'Portálos levél: a tulaj szövege (2026-12-04) — minden portálos lead, sorsolás nélkül'
 WHERE dimension = 'body_style' AND key = 'kereses';
