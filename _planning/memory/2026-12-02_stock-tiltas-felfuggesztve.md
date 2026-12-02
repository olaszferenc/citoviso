# 2026-12-02 — A stock-tiltás felfüggesztve, a kapu-újramérés gyorsítva (ADR-0544)

**Szál:** `cit1d37b0be` · **Kérte:** a tulaj a koordinátoron (`cit96bd8170`) át

## Elvégezve
- Az ADR-0543 ② (4-nél kevesebb képes fajta nem ad alap hőst) és ③ (legfeljebb 4 terv képenként, `stockHeroShare`) visszavonva: a tulaj szerint a stockkal nem mindig van baj. Az erdős domb kivezetése marad.
- `regateStaleQueue`: az ítélet nélküli sorok előre, a párhuzamosság alapértéke magonként egy.

## Fájlok
`src/engine/stock.ts`, `src/engine/recipe.ts`, `src/generator/generateEngine.ts`, `src/generator/mockRefresh.ts`, `src/outreach/mockRenderGate.ts`,
`src/outreach/stockHeroShare.ts` (törölve), `scripts/hero-barren-check.mts`, `scripts/chain-supply-check.mts`, `scripts/own-hero-bar-check.mts`

## Nyitott
- A tulajjal átgondolandó stock-szabály: a stock akkor maradhat, ha illik a település típusához és tájához, és nem ismétlődik túl sokszor. Addig új stock-szabály nem készül.
- A kapu körönkénti ítéletszámát élesítés után kell mérni (cél ~45).
