-- 0200 TÖRLÉS-KÉRÉS A VÁLASZ-KÁRTYÁN (Ferenc „Mehet” 2026-12-28; brief torles-keres-gomb): a lead kérte, hogy töröljük a
-- bemutató oldalát és a képeit, és erősítsük meg írásban. A gomb (src/replies/erasure.ts) a lead és ikrei mockjait leveszi,
-- a fájlokat törli, a leadeket „ne keressük”-jellel zárja, és ERRE a válaszra beírja, mikor és ki tette. Amíg erre a válaszra
-- a megerősítés nem ment ki, a sendAnswer EGY választ enged a tiltott leadnek (a megerősítést) — utána semmit.
-- ⛔ ADDITÍV: két új, üres oszlop; meglévő sorhoz nem nyúl.
ALTER TABLE outreach_reply ADD COLUMN IF NOT EXISTS erasure_at timestamptz;
ALTER TABLE outreach_reply ADD COLUMN IF NOT EXISTS erasure_by text;
