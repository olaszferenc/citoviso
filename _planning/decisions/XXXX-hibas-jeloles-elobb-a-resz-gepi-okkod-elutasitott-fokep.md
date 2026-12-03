## ADR-XXXX — „Hibás” jelölés: előbb a rész, aztán az ok gépi kóddal; a tulaj által elutasított főkép annál a leadnél többé nem nyit

**Dátum:** 2026-12-03 · **Állapot:** elfogadva (a tulaj jóváhagyta a tervet 12-03 11:58 körül, a koordinátor cit96bd8170 közvetítésével)
**Kiegészíti:** ADR-0537 (a „Hibás” jelölés), ADR-0550 („Javítva” csak mért javítással)
**Terv (kontraktus):** `assets/design-refs/console/hibas-reszek/` (README + működő mock)

### Kiváltó ok

12-03-án a tulaj egy Tonković-terven a „Megjelenés / elrendezés hibás” kategóriát jelölte. A javító ezt a sablonra és a
színvilágra értette, és újra-skinelt. A tulaj szava (11:33): „NEM A SZÍNVILÁG… A KÉP / MEGJELENÉS”, vagyis egy kép volt a
csúnya. A kilenc régi kategória közül több (Megjelenés, Kitalált vagy hibás szöveg, Hibás név / cím / adat) nem mondta
meg, HOL a hiba, és a javító-út szövegből találgatott. Ugyanezen a napon 38 újrasorolt jelölésből 20 ugyanazzal a
nyitóképpel tért vissza, mint amit a tulaj rossznak jelölt (ADR-0550 mérése).

### Döntés

1. **Előbb a rész.** A panel „Melyik részen?” kérdése hat részt kínál: Főkép · Többi kép · Szállás / szobák · Szöveg ·
   Címzett / e-mail · Egyéb. Sablonra vagy színvilágra érthető szó („Megjelenés”, „stílus”) a panelen nem lehet.
2. **Utána a rész saját rövid okai, gépi kóddal** (`<rész>.<ok>`, pl. `hero.appeal`, `contact.portal`). A tárolt
   jelölés (`fix_mark.categories[]`) a kódot (`reasons`) és a feliratot (`tags`) is viszi; a javító-csomag
   (`fix-marks.mts pending`) kódot és állomást (`routes`) ad ki. A javító-út a kódot olvassa, a feliratot soha.
   A kód → állomás · szabálytípus tábla a terv README-jében és a `FIX_PARTS` regiszterben él (egy forrás).
3. **Minden kijelölt résznél ok vagy egy sor szöveg kötelező**, az Egyébnél a szöveg; a szerver ugyanezt ellenőrzi
   (`checkFixMark`: none · other · reason:<rész>), a lap a hiányzó rész dobozát pirossal jelzi.
4. **A tulaj által elutasított főkép annál a leadnél többé nem nyit** (koordinátor 12-03). Forrása a „Főkép” rész
   kijelölt képe (a terv saját kép-URL-je). Ha a tulaj a pipát leveszi (a kép jó, a hiba máshol van), semmi nem tiltódik;
   a 12-03 előtti, kód nélküli jelölésnél a terv(ek) nyitóképe, amelyiken a tulaj látta. A render-kapu (`renderGateFor`) ezt a gyorsítótárazott ítélet ELŐTT nézi, mert a jelölés a pass után
   jön, a lapfájl pedig nem változik: a terv „nyitókép: a tulaj „Rossz főkép”-nek jelölte” okkal bukik, a hiba a kép
   URL-jét nevezi meg, így a lánc újrapróbája kihagyja, és a következő jelöltet veszi a mércén át. Ez minden jelölésre
   ugyanígy fut, nem leadenkénti kézi csere.
   **Kivétel:** a csak „rossz kivágás” (`hero.crop`) jelölés nem tilt: a kép marad, a kivágása változik (ADR-0550 ⑥).
5. **A régi jelölések** (12-03 előtt, kód nélkül) a régi feliratukkal látszanak a „Javítás alatt” listában.
6. **A tanulság (új szabály) a kép-szintű jelölésekből jön**, nem találgatásból: a Tonković-féle „előtér-asztal” címke
   vak mérésen nem választott szét (a 148 várakozó nyitóképből 9 kapott legalább akkora pontot, vegyesen jó képek),
   ezért arra szabály nem készült; a tiltólista (4.) a sort mégsem hagyja beragadni.

### Mérés

- Működés-próba (Playwright, a valódi `fixPanel` + CSS + szkript, 390 px és asztali): 42/42 — rész nélkül, ok nélkül,
  szöveg nélküli Egyéb nem küldhető; a „→” sor csak a kiválasztott okhoz jelenik meg; elküldve a szerver a kódokat és a
  kijelölt kép-URL-eket fogadja el; Esc / Mégse bezár; JS-hiba 0.
- Élesen mérve (12-03, csak olvasás): 58 jelölés, ebből 56 főképes, 12 csak kivágás (ezek nem tiltanak). A maradék
  jelölések leadjei közül **18 várakozó fő terv ma is a tulaj által rossznak jelölt képpel nyit** (2 a jóváhagyási
  lapon): ezek az élesítés után a kapun buknak, és a lánc a következő jelöltet adja. A tiltólista a 12-03 előtti
  jelölésekre is érvényes (a kép nélküli jelölésnél a látott terv nyitóképe tiltódik).
