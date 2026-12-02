# 2026-12-02 — Az erdős domb kivezetve, ismétlődő stock tájkép nem nyit (ADR-XXXX)

**Szál:** `cit1d37b0be` · **Kérte:** a tulaj a koordinátoron (`cit96bd8170`) át

## Elvégezve
- A `landscape-hills` fajta kivezetve: a manifestben `retired`, a 6 fájl törölve. Bekerült a `stock.RETIRED_KINDS`-ba, a `stock-build` sem hozza vissza.
- A szórhatatlan fajta (tartalékkal együtt kevesebb mint 4 használható kép) nem ad alap hőst.
- Egy tájkép legfeljebb 4 várakozó tervet nyit. Ezt a választó (`baseHeroAvoid`), a render-kapu (`stockCap`) és a karbantartó (`BARREN_RULES` 4) is érvényesíti, az új modul: `src/outreach/stockHeroShare.ts`.
- Élesen nem írtam semmit. A sorokat a koordinátor vette le: `stockhills-20261202-175329`, `stockall-20261202-175450`.

## Fájlok
`public/assets/stock/manifest.json`, `public/assets/stock/landscape-hills/*` (törölve), `src/engine/stock.ts`, `src/engine/recipe.ts`,
`src/outreach/stockHeroShare.ts` (új), `src/outreach/mockRenderGate.ts`, `src/generator/mockRefresh.ts`, `src/generator/generateEngine.ts`,
`scripts/stock-build.mts`, `scripts/stock-fill-check.mts`, `scripts/hero-barren-check.mts`, `scripts/chain-supply-check.mts`, `scripts/mock-render-fixtures-check.mts`

## Nyitott
- Ma alap hőst csak a Balaton és a hegy fajta ad. A többi kép nélküli lead a településkép-választásra vár (LAND 2: a legjellemzőbb kép és a régió-lépcső).
