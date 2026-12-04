# 2026-12-04 — Jóváhagyás telefonon görgetés nélkül; a Konverziós mechanizmusfa kikerült a riportból

Session: `citfba75bbb`. Mindkettő ÉLESEN.

## Elvégzett munka
- **Jóváhagyás, telefon** (tulaj 12-01: „ne kelljen állandóan görgetgetnem”): ≤900 px-en a döntési sor (Mehet / Nem mehet ki) áll felül, alatta rögtön az 1. terv a képernyő aljáig (`fitFrame`: ablakmagasság − terv teteje − alsó menü), a lead adatai, a lista és a szűrők alatta, a fülek legalul. A visszajelző sor a döntési sor fölött. Csak a döntési lapra hat (`:has(.aq-bar)`), a többi fül régi sorrendben. Commit 5e447586, éles `prod/20261201-1408`, visszagörgetés 885afa24.
- **Riport → Tölcsér:** a „Konverziós mechanizmusfa” doboz kikerült (tulaj: „csak zavaró”). Törölve: `src/console/conversionTreeViews.ts`, a hozzá tartozó CSS a `citui-console.css` végéről, a `kb/entries/console-report-tree/` súgó, az `assets/design-refs/console/konverzios-fa/` terv (a contract-drift-check miatt). A `conversion-tree-fold-check.mts` már csak az adatszámítást ellenőrzi. Éles 66fabb30 (`prod/20261201-1602`), visszagörgetés cc17c81b.

## Fájlok
`src/console/approvalQueue.ts`, `src/console/reportViews.ts`, a konzol szerver-belépője (`src/console/serv*.ts`), `public/assets/ui/citui-console.css`, `scripts/kb-check.mts`, `scripts/kb-shot.mts`, `scripts/conversion-tree-fold-check.mts`, `scripts/conversion-task.mts`, `kb/entries/console-approval/entry.hu.md`, `kb/entries/console-report/entry.hu.md`, `kb/entries/admin-modules-amenities/assets/hu/screen.png`, `src/i18n/catalog*.json`.

## Nyitott
- A `reportData.ts` még kiszámolja a már nem megjelenített `d.tree`-t; a `conversion_task` adat a koordinátoré, ezért szándékosan maradt.
