# 2026-12-07 — Kiadó egység: a saját honlap szövege is dönt (ADR-XXXX)

- **Feladat:** a Terv-és-kép koordinátor (cite6addd91-17) kérése: Bakarić / Hajós Ház „csak egyben” sávja, pedig a saját
  oldaluk több lakást ír. Előtte: render-kapu kalibráció (thin) — a thin-javítást a cita715e15a-73 landolja.
- **Elvégezve:** saját-oldal egység-szöveg olvasó (`src/scraper/unitText.ts`, `src/scraper/ownSiteUnitStep.ts`, lánc-lépés a
  `scripts/chain-supply.mts`-ben), a döntés (`src/engine/sampleFromSource.ts`), a forrás (`src/generator/writerSources.ts`
  `unitTextsOf`), generátor + kapu bekötés, PAGE_TEXT_RULE 6, önteszt ⑨.
- **Vak mérés:** 16 kör, mindig új minta; minden kör rossza általános szabály lett (gyűjtő, turista-portál, tükör-aldomain,
  portfólió-útvonal, számozott lead, lábléc, ajánlatkérő szöveg, `<head>`, sorhatár, fejléc-szám, egy ház, egész-ház
  foglalás, ügynökség). Utolsó 300: 15 sávváltás → 12 jó / 2 gyenge / 1 rossz.
- **Nyitva:** közös márkájú portfólió testvérlakása; marketing-többes egylakásos oldalon. A d2e760b4e→de69bb1b3 és
  db6ea6d16→5d561f389 vak ellenőrzése még hátra van.
