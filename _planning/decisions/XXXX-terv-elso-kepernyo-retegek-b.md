## ADR-XXXX — A terv első képernyője szabad: ajánlat a rendelősávban, „mintaadatokkal” sor a főkép alatt, sütikérdés a fizetésnél

**Dátum:** 2026-12-01 · **Döntött:** tulaj („Réteg: B”, a koordinátor cit96bd8170 briefje:
`~/rc-briefs/mock-retegek-mobil-20261201.md`) · **Terv:** `assets/design-refs/prospect-page/first-screen-layers/` ·
**Felülírja részben:** ADR-0335 (a szerkeszthetőség-sáv helye), ADR-0088/escalation-topbar (a felső csík a lebegő
rendelősávos lapon), first-screen-compact (2026-09-26: a sütisáv az első görgetésre)

**Kontextus.** A tulaj a bella-vendeghaz-3 tervének telefonos képeiről: „90-es évek pop-up őrülete”. Mérve élesen
(2026-12-01, 390×844): az első görgetés után a főkép 39 %-át takarta négy réteg — felül a „−30% · még HH:MM:SS ·
Megrendelem · ×” csík, alatta a „mintaadatokkal” kártya, alul a rendelősáv és a Barion-sütisáv. A terv-körben három
javaslat (A: egy alsó sáv mindig · B: sáv csak a főkép után · C: ajánlat a felső sorban); a tulaj a B-t választotta.

**Döntés.**
1. A lebegő rendelősávos terv-lapon **nincs felső ajánlat-csík**: a döntés-segítő −X% és a visszaszámláló a sáv
   „Megrendelem” gombjának kis sorában ketyeg (a sáv a főkép után jön, mint eddig). A mérés-események jelentése
   megmarad: a sáv megjelenése az ajánlattal = `escalation_shown`, a gomb = `escalation_cta`, az ajánlattal nyitott
   panel rendelés nélküli bezárása = `escalation_dismiss` (utána a „Mi tartotta vissza?” kérdés, ADR-0322).
2. A „mintaadatokkal” közlés (ADR-0335) **egy sor a főkép alatt**, a lap folyamában, betöltéstől, bezárható.
3. A Barion-sütikérdés a kiküldött lapon **a rendelő panel megnyitásakor** jön (a kártyás fizetés lépése); a próba
   (kártya nélkül) nem kérdez. Jogi őr (jog-provenance-or, 2026-12-01) feltételei teljesítve: a `<noscript>`
   Barion-kép kikerült minden saját lapról (JS nélkül hozzájárulás nélkül hívta a Bariont); a kérdés előtt gyűlt
   Pixel-események a kérdéskor eldobódnak; a tájékoztató szövege nem változik.
4. **Általános szabály, gép méri** (§2c): minden sablonon, 390 és 1280 px-en, a saját rétegeink a főkép látható
   részének ≤ 12 %-át takarják betöltéskor és az első görgetés után; a sütisáv csak a panellel jön; az ajánlat nem
   felső csík; a „mintaadatokkal” sor a folyamban áll. Őr: `scripts/hero-clear-check.mts` (pre-commit, piros
   önteszt: a régi rétegek visszarontva 17–24 % → piros). Mérve a 21 sablonon: 0–1 % a legtöbbön, legfeljebb 9,4 %
   (a card-sidebar és a tilted-gallery futtatókörnyezet-vezérelt foglalás-sávja a telefonos első képernyőn).
5. Mellékjavítás: a főkép-kereső (`findHeroBlock`) a `<body id="top">` sablonon (card-sidebar) eddig a `<html>`-t
   adta — a rendelősáv ott soha nem jött elő. Most a `<body>` első, legalább negyed képernyős folyam-gyereke.

**Visszafordíthatóság:** 🔄 olcsó — a futtatókörnyezetben él, kiszolgáláskor kerül a lapra (a mockfájlokhoz nem
nyúltunk); a régi csík a kérdés-blokk nélküli lapon ma is megvan.

**Elvetett alternatívák:** A (egy vékony alsó sáv mindig — 2–7 % takarás, a tulaj nem ezt választotta); C (ajánlat a
főkép fölötti sorban). A sütikérdés teljes elhagyása (a Barion csalásmegelőző sütije a kártyás fizetéshez kell).

**Státusz:** megvalósítva, élesítés a koordinátor útján.
