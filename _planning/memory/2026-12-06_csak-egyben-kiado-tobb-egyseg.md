# 2026-12-06 — „Csak egyben kiadó” csak egyetlen egységen; nem-egység kártyán nincs Foglalás (SUB cit500afcff)

Koordinátor: citbc687ce9 (Minőség), másolat: cite6addd91. Döntés: ADR-0584 (`_planning/decisions/XXXX-kiado-egyseg-tobbes-szam-nem-csak-egyben.md`).

## Elvégezve
- `src/engine/sampleFromSource.ts`: nyelvenkénti lexikon (név, forrás-többes szám, számolt egységek, szobát kiadó típus, kemping);
  `sampleUnitKindOf` = a generátor és a kapu közös döntése; új egységfajta `"units"` (kemping/tábor → „Szálláslehetőség” kártya).
- `src/generator/generateEngine.ts`: a minta-jel a `sampleUnitKindOf`-ból; `resampledSiteData` (tárolt terv minta-jelei a forrásból).
- `src/engine/templates/parallax.ts`: a „Kiemelt” sorokból kikerült a Foglalás gomb.
- `src/outreach/mockRenderGate.ts`: `wholeOnlySeveralWhy`, `featureBookingWhy` oldal-szöveg leletként, `PAGE_TEXT_RULE` 4.
- `src/generator/chainSupply.ts` + `mockRefresh.ts`: a szöveg-lépés újraszámolja a minta-jeleket, a Mehet átszáll (`unitsSwap`).
- `scripts/egyben-kiado-check.mts`: önteszt (HU+HR+EN/DE/IT/SL, egyes szám piros ikre, minden sablon renderje, kapu, bekötés).

## Mérés (élesen csak olvasva, 12-06 este)
- Előtte: tulaj-lap 32/78 ajánlat (34 terv csak-egyben többegységesen, 16 terv Foglalás jellemző-kártyán); sor 81/216.
- Utána (ugyanaz a 130 terv az új kóddal): 0 / 0.
- Vak minta 26 új lead: 23 jó · 3 gyenge · 0 rossz (gyenge: kemping szekciócíme a sablonban beégetve „Szobák”).

## Nyitott
- A sablonok (wordmark-grow, gate-opening …) a szoba-szekció címét beégetve „Szobák”-nak írják, ha nem helyiségek állnak
  ott; kempingnél ez gyenge. Külön feladat lehet (a felirat a meglévő „A szállás” vagy egy Bábel-fordított új kulcs).
