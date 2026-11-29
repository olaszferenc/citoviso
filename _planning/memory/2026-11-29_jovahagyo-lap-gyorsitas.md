# 2026-11-29 — Jóváhagyó lap: kattintásra azonnal a következő lead (élesen)

Session: `cita6a07369` · brief: `~/rc-briefs/j-v-hagy-sok-20261128-232131.md` · commit `5625ca77` · éles tag `prod/20261129-0034`

## Tulaj kérése
„A kiküldés előtti jóváhagyás felülete extrémre lassú … ha rákattintok, menni kéne a következőre.” Menet közben: „a gombok megnyomása nincs is animálva”, „a belső navigálás is” lassú.

## Mért ok (élesen, citoviso-2, 11-28 este)
- `listPendingApprovals()` 453 leadnél 4,5–6,4 s a lánc terhelése alatt. Ezt minden listakattintás 1×, minden Mehet 2× (POST + a következő lap), a menü-számláló (navCounts) minden konzol-oldalon fizette. A 11-28-i párhuzamosítás (`c1592d93`, „7,8 → 3,3 s”) ezt nem oldotta meg.
- A levél-piszkozat (loadContext) leadenként kétszer épült (panel + levél-link).
- Gombnyomásra semmi nem jelzett.

## Javítás
- `cachedPendingApprovals()` (approvalQueue.ts): közös pillanatkép a lapnak és a menü-számlálónak; 20 mp-ig friss, utána háttér-frissítés; a döntés azonnal kiveszi a leadet, és egy a döntés előtt indult frissítés nem hozza vissza. Indításkor előtöltve. A `decideApproval` maga ellenőrzi a sort, ezért egy elavult kép semmit nem küldhet ki. Az autoApprove az élő listát használja tovább.
- `approvalView()` (approvalCopy.ts): panel + levél egy piszkozat-építésből, 5 percig gyorsítótárban; a következő 2 lead előkészítve; szöveg mentésekor törlődik.
- Kliens: pörgő „Mentés…”, a gombok letiltása, halványítás, felső csík, a listasor áthúzása; a listasor kattintásra azonnal kijelölődik; a következő terv rejtett iframe-ben előtöltve.

## Élesen mérve (484 lead, a szerveren belül)
Lap 0,13–0,37 s · előkészített / már látott lead 0,04–0,23 s · távoli ugrás a listában 0,8–2,4 s · főoldal 0,4 s. Előtte minden lépés 5 s felett. Éles „Mehet” nem lett megnyomva (sorba tenné a leadet). Tulaj: „Sokat javult”.

## Módosított fájlok
`src/console/approvalQueue.ts`, `src/console/approvalCopy.ts`, `src/console/server.ts`, `src/console/navCounts.ts`, `MEMORY.md`

## Lehetséges következő lépés
Ha a távoli ugrás zavar: a lista első ~20 leadjének előkészítése.
