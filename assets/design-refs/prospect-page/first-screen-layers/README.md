# A terv első képernyője: semmi ne üljön a főképen (JÓVÁHAGYOTT TERV, „B”, 2026-12-01)

A tulaj kérdése a bella-vendeghaz-3 tervének telefonos képernyőképeiről (2026-12-01): „minden egyes
rész a képen igazából fontos információt tartalmaz, de kicsit nekem az ilyen 90-es évek pop-up
őrületére hajaz. Ez szerinted jó így?” Mérve aznap élesen, 390×844-en: az első görgetés után a
főkép **39 %-át** takarta a felső ajánlat-csík, a „mintaadatokkal” kártya, az alsó rendelősáv és a
Barion-sütisáv (`ma-mobil-elso-gorgetes.png`). A terv-körben (`plan.html`, négy állapot váltható:
Ma · A · B · C, mobil/asztali, élő takarás-mérővel) a tulaj döntése: **„Réteg: B”**.
Döntés: ADR-XXXX (`_planning/decisions/*-terv-elso-kepernyo-retegek-b.md`).

**Hatókör:** `assets/runtime/cit-configurator.js` · `assets/runtime/cit-configurator.css` ·
`public/assets/runtime/cit-consent.js` · `src/server/consent.ts` · `src/console/prospectNotice.ts`.
A `/p/<token>` lapra kiszolgáláskor kerül — a mockfájlhoz nem nyúlunk, így a már kiküldött tervek
is megkapják, minden sablonon.

Felülírja: `prospect-page/edit-strip/` 2–3. pontját (a sáv már nem felül úszik be görgetésre), a
`console/escalation-topbar/` felső csíkját a lebegő rendelősávos lapon, és a
`prospect-page/first-screen-compact/` „első görgetésre jön a sütisáv” szabályát.

## Ami KÖT (elvárt viselkedés, nem stílus-javaslat)

1. **Az első képernyőn semmi nem lebeg a főképen.** Mérhető szabály, minden sablonon, 390 és 1280
   px-en: a saját rétegeink a főkép látható részének **legfeljebb 12 %-át** takarják — betöltés
   után ÉS az első görgetés után. Őr: `scripts/hero-clear-check.mts` (pre-commit, piros önteszttel).
   A sablon saját ragadós menüje a honlap dizájnja (az élő oldalon is ott van): kiírjuk, nem ítéljük.
2. **A rendelősáv csak a főkép után csúszik be** („Kérdése van?” · „Megrendelem” · „Indítsa el ·
   1. terv”), mint eddig (p-lap-vegleges).
3. **A döntés-segítő ajánlat a sáv „Megrendelem” gombjában ketyeg:** kis sorban „−30% · még
   69:20:25” (keskeny sávon a „· még” elmarad, az óra marad). Felső csík nincs. A gomb az ajánlat
   CTA-ja (`escalation_cta`, a panel `esc` úton nyílik); a sáv megjelenése az ajánlattal =
   `escalation_shown`; az ajánlattal nyitott panel rendelés nélküli bezárása = `escalation_dismiss`,
   és utána jön a „Mi tartotta vissza?” kérdés (ADR-0322), mint a régi csík ×-e után. Lejártakor a
   gomb visszakapja az eredeti kis sorát, az ár-kártya is listaárra vált.
   Ahol nincs lebegő rendelősáv (kérdés-blokk nélküli lap), a régi felső csík marad.
4. **A „mintaadatokkal” közlés egy sor a főkép ALATT**, a lap folyamában (nem lebegő), betöltéstől
   látszik, bezárható (×, ≥ 44 px), a zárás leadenként megjegyezve. Felirat változatlan (ADR-0335).
5. **A Barion-sütikérdés csak a kártyás fizetés felé lépve jön:** a rendelő panel megnyitásakor
   (minden kártyás fizetés ott kezdődik — a sáv, az ár-kártya „Megrendelem most”, a próba-űrlap
   rendelés-linkje). A 14 napos próba (kártya nélkül) nem kérdez. A döntés nem akadályozza a
   fizetést. A panel a sáv fölött áll (`--citui-consent-h`).
6. **Jogi feltételek (jog-provenance-or, 2026-12-01):** ① a `<noscript>` Barion-kép kikerült (JS
   nélkül hozzájárulás nélkül hívta a Bariont); ② a kérdés minden kártyás belépés előtt jön, a
   próba-úton nem; ③ a kérdés előtt a lap memóriájában gyűlt Pixel-események a kérdéskor
   eldobódnak (az „Elfogadom” a kártyás fizetésre szól, nem a korábbi böngészés visszamenőleges
   kiküldésére); ④ a régi „görgetésre jön” elvárású őrök átírva (lead-mobile-check R7,
   mock-trial-overlay-check, proba-c-checkout-check). A tájékoztató szövege nem változott.

## Képek

`plan-B-mobil.png` · `plan-B-asztali.png` — a jóváhagyott B az első képernyőn.
`ma-mobil-elso-gorgetes.png` — a kiinduló állapot (39 %).
`hero.jpg` — Wikimedia Commons, „Keleti móló (13).jpg” (Balatonmáriafürdő), a bella-vendeghaz-3
élő tervének nyitóképe; csak a terv illusztrációja.
