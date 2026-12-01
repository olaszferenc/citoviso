# 2026-12-01 — A terv első képernyője szabad („Réteg: B”)

**Session:** `cit06c39338` · koordinátor `cit96bd8170` · brief `~/rc-briefs/mock-retegek-mobil-20261201.md`

## Mi történt
- A tulaj a bella-vendeghaz-3 tervén a sok lebegő réteget „90-es évek pop-up őrületének” látta. Élesen mérve
  (390×844, első görgetés után): a főkép 39 %-a takart (felső ajánlat-csík + „mintaadatokkal” kártya + rendelősáv +
  Barion-sütisáv).
- Terv-kör: egy mock-fájl, négy állapot (Ma · A · B · C), mobil/asztali, élő takarás-mérő
  (`assets/design-refs/prospect-page/first-screen-layers/plan.html`). Tulaj: **B**.
- Jogi őr (jog-provenance-or): a sütikérdés halasztása a fizetésig jogszerű, négy feltétellel — mind teljesítve
  (noscript-kép ki, kérdés minden kártyás belépés előtt, a kérdés előtti Pixel-sor eldobva, régi őrök átírva).
- Megvalósítás: `assets/runtime/cit-configurator.{js,css}` (ajánlat a sávban, `mountBarOffer`; „mintaadatokkal”
  sor a főkép alatt; `findHeroBlock` a `<body id="top">` sablonra is; `citConsentAsk()` a panel `open()`-jében),
  `public/assets/runtime/cit-consent.js` (fizetésig halasztott mód), `src/server/consent.ts` (noscript ki),
  `src/console/prospectNotice.ts` (`deferConsentUntilPayment`).
- Új kapu: `scripts/hero-clear-check.mts` — 21 sablon × 390/1280, a saját rétegeink ≤ 12 % a főképen (betöltés + első
  görgetés), sütisáv csak a panellel, ajánlat a sávban, sor a folyamban; piros önteszt (régi rétegek: 17–24 %).
  Átírva: `lead-mobile-check` R7, `mock-trial-overlay-check` (sütisáv a fizetési lépésre, ⑩ = sor a folyamban),
  `proba-c-checkout-check` ⑥ (ajánlat a sávban; a fixture-mock kapott főképet).
- KB: `console-pricing`, `console-outreach-draft`, `console-report` súgó igazítva (tudasbazis-or FLAG után).

## Mellékhatás, amit tudni kell
- A „Mi tartotta vissza?” kérdés kiváltója: az ajánlattal megnyitott rendelő panel rendelés nélküli bezárása
  (a régi csík × helyett). Az `escalation_*` események jelentése megmaradt.
- A card-sidebar sablonon a rendelősáv eddig soha nem jött elő (a főkép-kereső a `<html>`-t adta) — javítva.

## Nyitott
- Élesítés: a koordinátor viszi.
