-- ELAKADT JAVASLAT (brief 2026-12-01, Villamandala 8bd9065b): a visszamenőleg begyűjtött válasz a
-- konzolon napokig „Javasolt válasz · készül — Poe dolgozik rajta” állapotban állt, és erről senki nem tudott.
-- Ha Poe a jegy kiírása után SUGGESTION_OVERDUE_MINUTES percen belül nem tesz le javaslatot, a felület
-- „elakadt”-at mutat, a ház EGY riasztó levelet kap — ez a bélyeg rögzíti, hogy az a levél már elment
-- (egy válaszra legfeljebb egyszer; a javaslat letétele után nincs több).
ALTER TABLE outreach_reply ADD COLUMN IF NOT EXISTS suggestion_overdue_alerted_at timestamptz;
