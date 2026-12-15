-- 0196 A LEVÉL-FELEZÉS C ÁGA (Production 2026-12-15, Ferenc döntése): a 12-06-i levél szöveges része a citoviso@gmail.com
-- fiókból, a Gmail webes felületén küldve (kód nélküli címke-link, próba-belépés nélkül). A letter_ab_arm (0195) ágai: a, b, c.
-- ⛔ ADDITÍV: csak a CHECK bővül, meglévő sorhoz nem nyúl.
ALTER TABLE letter_ab_arm DROP CONSTRAINT IF EXISTS letter_ab_arm_arm_check;
ALTER TABLE letter_ab_arm ADD CONSTRAINT letter_ab_arm_arm_check CHECK (arm IN ('a', 'b', 'c'));
