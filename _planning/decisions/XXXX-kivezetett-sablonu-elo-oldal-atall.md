## ADR-XXXX — Kivezetett sablonon élő oldal nem maradhat: a gép átállítja

**Dátum:** 2026-12-04 · **Döntő:** tulaj („nem azzal van a baj, hogy kép nélkül …, hanem hogy rossz motort használtunk, olyat, ami le van már tiltva” → „igen”)

**Helyzet.** Az ADR-0423 a generálást, az ADR-0481 a kiküldést és a próba-indítást zárta le a kivezetett sablonok elől. A már felépült, élő oldal a kivezetett sablonon maradt: a Freedom 50 próbaoldala (11-24, horizontal) kapott egy választó levelet a két új tervvel, a próbázó nem váltott, és 12-04-én is a tiltott motoron futott.

**Döntés.** Látható (`live` / `provisioned`) oldal nem futhat kivezetett sablonon. Az órás `booking-maintenance` kör (`src/tenant/retiredTemplateSites.ts`) átállítja a linkje legkisebb számú, elérhető, tulaj-sablonú tervére, ugyanazzal a `switchSitePlan`-nal, amit a Kinézet fül használ: minden admin-módosítás megmarad, a régi terv a naplóból visszavonható (`actor = system:retired-template`). Ha nincs ilyen terv, az oldal marad, és a ház naponta egy riasztást kap. Felfüggesztett és megszüntetett oldalhoz nem nyúl. Kézi nézet: `npx tsx scripts/retired-template-sites.mts [--go]`.
