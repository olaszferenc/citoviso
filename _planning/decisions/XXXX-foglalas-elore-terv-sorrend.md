## ADR-XXXX — A terven a Foglalás előre: a Szobák után (egy egységnél a nyitókép után), a Térkép és a Kapcsolat a végén

**Dátum:** 2026-12-11 · **Státusz:** elfogadva (tulajdonosi döntés, a Production-koordinátoron át) · **Módosítja:** ADR-0062 3. pontját (a foglalás helye) · **Kapcsolódó:** ADR-0575 (programajánló-szabály mint újrarenderelési minta)

### Probléma (tulaj, 2026-12-11)

A Viselkedés-riport kilépési térképe szerint a látogatók ~78%-a a Térképnél elhagyta a tervet. A teljes foglalási
felület (naptár, portál-szinkron, jutalék nélkül) — a terv fő ajánlata — az ADR-0062 óta a záró zónában, a Térkép és a
Kapcsolat UTÁN állt. A tulaj szavai: „78% térképnél offol. Nem lehet azért mert ezzel szoktak zárni a honlapok? biztos,
hogy ez a jó modul sorrend?” és „a látogatók min 78%-a nem látta ezt a részt!”

### Döntés

1. **Sorrend a terven:** a teljes foglalási szekció (`#cit-booking`) közvetlenül a Szobák után áll; egy foglalható
   egységnél (`bookableUnits(d).length <= 1`) a nyitókép után (a nyitóképhez tartozó karcsú „Szabad időpontot kérek”
   sáv marad előtte). A Térkép közvetlenül a Kapcsolat előtt, a lap végén. A felső menük linkjei az oldal sorrendjét követik.
2. **Az ADR-0062 tilalma marad:** a teljes foglalás sosem az első képernyőn (a nyitóképben) — a „galéria után” kikötés
   viszont megszűnik.
3. **Hatókör:** minden új és újrarenderelt terv (mock fázis); az élő tenant-oldalak sorrendje nem változik.
4. **Megvalósítás egy helyen:** `src/engine/sectionOrder.ts` a kész oldalon (mind a 21 sablonra), nem sablononként.
5. **Mérés:** a kilépési térképen külön sor a Foglalás (`booking-section`, `t-book`, `t-enquiry`), a Térkép és a Kapcsolat.
6. **Átvezetés:** `MOCK_ORDER_RULE_STAMP` — a lapon és a sorban álló tervek az újrarenderelő úton maguktól frissülnek
   (a lapon állók elöl); a tulaj élő Mehet-je marad (ADR-0549).
7. **Kapuk:** `scripts/section-order-check.mts` (sorrend, land-blocking), `native-content-check` (első képernyő tilalma),
   `chain-supply-check` (a bélyeg bekötése).

### Visszafordíthatóság

🔄 Egy hívás a `render.ts`-ben (`bookingFirstOrder`); a bélyeg visszaléptetése nélkül a már újrarenderelt tervek maradnak.
