-- 0197 A LEVÉL-FELEZÉS D ÁGA (Production 2026-12-15 délután): a c levél (citoviso@gmail.com, sima szöveg), de a levélben
-- nincs *.citoviso.com link — a terv a getcitoviso.com/p/<címke>/<kód> címen, a leiratkozás és az adatkezelés is ott.
-- A letter_ab_arm (0195) ágai: a, b, c, d.
-- ⛔ ADDITÍV: csak a CHECK bővül, meglévő sorhoz nem nyúl.
ALTER TABLE letter_ab_arm DROP CONSTRAINT IF EXISTS letter_ab_arm_arm_check;
ALTER TABLE letter_ab_arm ADD CONSTRAINT letter_ab_arm_arm_check CHECK (arm IN ('a', 'b', 'c', 'd'));
