-- 0184 A MINŐSÉGÜGYES ÍTÉLET A TERV TARTALMÁHOZ KÖTŐDIK, NEM A RENDERELÉS IDEJÉHEZ (koordinátor 2026-12-06, QA-2 jelzése:
-- „a tervek kb. óránként újrarenderelődnek, a lap láthatóan nem változik, a korábbi QA-ítélet mégis elavul … ez a sor kb.
-- felét viszi el” → „az ítélet a terv TARTALMÁHOZ kötődjön … tartalmilag azonos újrarendernél maradjon érvényben”; ADR-0573).
--
-- main_sha / alt_sha: a két terv-fájl SHA-256-ja az ítélet pillanatában. Az ítélet friss, ha a fájl mtime-ja változatlan,
-- VAGY a mostani tartalma bájtra azonos a megítélttel (a lánc szabály-bélyeg miatti újrarenderelése ugyanazt a fájlt írja
-- újra — mérve dev-en 12-06: 3/3 terv kétszer renderelve bájtra azonos). A régi sorok hash nélkül az mtime-hoz kötve maradnak.
--
-- ⛔ ADDITÍV: két új, üresen induló oszlop; meglévő sorhoz nem nyúl.
ALTER TABLE qa_verdict ADD COLUMN IF NOT EXISTS main_sha text;
ALTER TABLE qa_verdict ADD COLUMN IF NOT EXISTS alt_sha text;
