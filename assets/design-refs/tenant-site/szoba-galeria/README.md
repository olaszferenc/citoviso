# KONTRAKTUS — egység-ablak galéria (szoba-részletek felugró), „A · Osztott”

**Jóváhagyta:** a tulaj, 2026-12-04 (§2b terv-kapu; „A)”) · **Terv:** `terv-JOVAHAGYOTT.html`
(önhordó, a fenti váltóval mindhárom változat és mindkét méret megnézhető — a köt az **A**)
**Kiváltó ok:** a Lucia (Biograd) lapon az egység-ablak képe egy ~230 px magas, teljes szélességű
csík volt: egy 3:2-es fotóból csak egy vékony szelet látszott („nem látni semmit a képből”).
**Hatókör:** `assets/runtime/cit-runtime.js`, `assets/runtime/cit-modules.css`, `scripts/room-details-check.mts`
(a runtime-ban az `ensureRoomPopover`, a CSS-ben a `.cit-rd__*` szabályok). Felülírja a `../rooms-card/README.md`
galéria-pontjait és a mobilos „6 tétel görgetés nélkül” szabályt.

⚠️ A megvalósítás SZERZŐDÉSE, nem stílus-javaslat.

## KÖT — minden méreten

1. **A kép soha nem vágott.** A fotó teljes egészében látszik (`object-fit: contain`); a maradék
   helyet a kép saját, elmosott másolata tölti ki (nem fekete sáv, nem levágás).
2. A képek **natív, ujjal húzható** sávban állnak (scroll-snap); a nyilak, indexképek, billentyűk
   ugyanezt a sávot görgetik. A számláló („2 / 4”) a görgetésből olvas.
3. Kattintás a képre vagy a nagyítás-gombra → a közös teljes méretű nézet (ESC egy réteget hámoz).
4. Egy képnél nincs halott vezérlő (nyíl, indexkép, pötty, „1 / 1”). Kép nélkül nincs képdoboz.
5. A „Foglalás” gomb mindig látszik, és viszi a szobát (változatlan).

## KÖT — asztali (≥ 900 px konténer)

- Két oszlop: **bal ~62% a kép a panel teljes magasságában**, alatta az indexkép-sáv;
  **jobb ~38% az adatok** saját görgetéssel, alattuk a Foglalás gomb.
- A felszereltségből mind a 9 tétel görgetés nélkül látszik (őr méri).

## KÖT — mobil

- Felül **4:3-as kép**, alatta pöttysor; nyíl és indexkép-sáv nincs (a húzás a lapozó).
- Az egész lap egyben görget; a Foglalás gomb alul rögzítve.
- A felszereltség-lista **eleje** (≥ 2 tétel) görgetés nélkül látszik.

## Őr

`npx tsx scripts/room-details-check.mts` — méri: `a-kep-vagott`, `a-kep-szinpad-csik`,
`nincs-pottysor`, `nem-huzhato-a-kepsav`, `lepteto-nyil-mobilon`, + a régi pontok. Negatív önteszt:
`--selftest` („a kép újra vágott csík” visszarontás).
