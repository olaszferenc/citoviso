## ADR-XXXX — A szállás → helyiségek: adat nélkül bemutató kártyák, csak egyben kiadó

**Dátum:** 2026-12-03 · **Döntött:** a tulaj (a koordinátoron, cit96bd8170 át, a mock-feltoltes-demo terv ajánlott változataival) · **Terv:** `assets/design-refs/tenant-site/szallas-helyisegek/`

### Mi volt a baj
- Ha egy leadről nem tudtuk, milyen egységei vannak, a mock „Szobák, apartmanok” szekciójában minta-kártyák álltak.
  - Ilyen volt a Hálószoba / Fürdőszoba / Terasz (a településképes ág), vagy „Szálláslehetőség”.
  - Mindegyiken „Foglalás” gomb volt, és az árlista meg a foglalási űrlap is egységként kínálta őket: fürdőszobát lehetett foglalni.
- A tulaj szavai 12-03 11:25-kor: „fürdőszoba foglalható????? NEM MÁR!!!! … ILYENKOR NEM KÜLÖN FOGLALHATÓ CSAK EGYBEN KIADHATÓ.” 11:33-kor: „vedd le! legyen rá szabály és újra sorba.”
- A koordinátor 108 sort levett a lapról, a lap 118 sorról ~10-re fogyott.
- Élesen mérve (cit36a0a5b8): 869 várakozó terv hordozott ilyen kártyát.

### Döntés
1. Ha nincs adat külön kiadó egységekről, a mock-render (`render.ts` → `templateKit.mockUnitsUnknown` / `spaceRooms`) a szállás helyiségeit mutatja.
   - Adat = valós szobalista, a tulaj darabszáma, a leírásban szereplő egységnév, -darabszám vagy -fajta.
   - A helyiségek: hálószoba, nappali, konyha, fürdőszoba, terasz.
   - Mindegyik bemutató kártya: kép (saját, ha a képelemzés szerint az a helyiség, különben jelölt stock), egy általános sor, „Minta” felszereltség, foglalás-gomb nélkül.
   - Egy foglalható egység van: „Az egész szállás”, a meglévő ADR-0257 „Csak egyben kiadó” sávval. Az ártábla és a foglalási űrlap is csak ezt kínálja (`bookableUnits`).
   - A szekció címe minden sablonon „A szállás”.
   - Szám nincs: nincs „N szoba” tény (`statedRoomCount`), és nincs „N szoba” mondat a sávban.
2. Valós egység, amelynek a neve helyiség (portál „Konyha”), szintén bemutató kártya (`withSpaceNamedUnits`). Ha így nem marad foglalható egység, „Az egész szállás” az egyetlen.
3. A forrás által állított minta-egység (név, darabszám, fajta) továbbra is foglalható. A jele `Room.stated` / `data-cit-room-stated`.
4. **Kapu:** a render-kapu (v25, `sampleUnitBookingWhy`) buktatja a forrás nélküli, foglalható minta-egységet, és azt a foglalási űrlapot, amely bemutató helyiséget kínál.
5. **Újrasorolás a láncban** (`MOCK_ROOMS_STALE_SQL`, `inputs.roomsRuleAt`):
   - A frissítő magától újrarendereli a valós szobalista nélküli, a szabály előtti terveket, párostul.
   - Elöl a „SZOBÁK:” jegyzettel levett sorok.
   - A tulaj lapján lévő terv a régi fájllal a lapon marad. Az aktuálisság-feltételbe a szabály szándékosan nem került, különben a lapról azonnal eltűnne.
   - Az élő Mehet áll (ADR-0549).
6. A régi településképes „Hálószoba / Fürdőszoba / Terasz” foglalható kártya-ág kivezetve.

### Visszafordíthatóság
🔄 Render-idejű szabály: egy rerender visszaállítja. Élő (tenant) oldalt nem érint, csak a mock fázist.

### Elvetett alternatíva
- **Felszereltség B változat** („Ön állítja be”, üres): elvetve, az A marad.
- **Portál éjszakai árak kirakása:** elvetve, marad az „Ön írja be”.
