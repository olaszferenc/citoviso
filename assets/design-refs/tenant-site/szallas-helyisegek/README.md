# A szállás → helyiségek (mock) — JÓVÁHAGYOTT TERV

Jóváhagyva: 2026-12-03, a tulaj a koordinátoron át (cit96bd8170), a javasolt változatokkal.
A tulaj szavai: „még mindig nem látok olyan tervet, ahol szépen fel lenne töltve képekkel, leírással és felszereltséggel a szállás / szobák / apartmanok szekció” (12-03 11:27); „fürdőszoba foglalható????? NEM MÁR!!!! HA NINCSENEK KÜLÖN KIADÓ SZOBÁK AKKOR LEHESSEN ÉS KELL IS KÜLÖN SZOBÁKAT FELTÖLTENI DE ABBAN MARADUNK, HOGY ILYENKOR NEM KÜLÖN FOGLALHATÓ CSAK EGYBEN KIADHATÓ.” (12-03 11:25).

Terv: `terv-JOVAHAGYOTT.html`. Egy fájl, két valódi lead (Napház Apartman: van adat; Astala vista: nincs adat), mai/új, mobil/asztali.

## Mit köt a terv (elvárt viselkedés, nem stílusjavaslat)

1. **Ha van valós adat a külön kiadó egységekről** (portál-szobalista, a tulaj saját darabszáma, a leírásban szereplő egységnevek vagy -darabszám), azok az egységek, egyenként foglalhatók.
2. **Ha nincs**, a szekció címe **„A szállás”**. Alatta a klasszikus helyiségek: hálószoba, nappali, konyha, fürdőszoba, terasz.
   - Mindegyiknek van képe: a lead saját képe, ha a képelemzés szerint az a helyiség (a nyitókép soha), különben jelölt stock-illusztráció.
   - Mindegyiken van egy általános sor a kártyán, a részletekben a jellemző felszereltség „Minta” címmel.
   - **Egyiken sincs foglalás-gomb.** Bemutató kártyák: „A ház része — a házzal együtt foglalható.”
3. **Egy foglalható egység van: „Az egész szállás”,** a „Csak egyben kiadó” sávval (a meglévő ADR-0257 modell és a meglévő, lefordított felirat), egy „Árajánlatot kérek” gombbal, a helyiségek után. Az ártábla és a foglalási űrlap is csak ezt kínálja.
4. **Darabszámot, m²-t, árat, létszámot nem állítunk** (§B.17): nincs „N szoba” tény, nincs „Az egész ház az Önöké: N szoba” mondat.
5. **Valós egység, amelynek a neve helyiség** (pl. egy portál „Konyha” nevű egysége), az is csak bemutató kártya. Ha így nem marad foglalható egység, „Az egész szállás” az egyetlen.
6. **Felszereltség adat nélkül:** az A változat (valószínű alapok „Minta” jelöléssel). Ezt a mock-render már tudja (⑬, ADR-0503).
7. **Árak:** marad az „Ön írja be”. A „Privát medence” forrás nélkül kimarad.
8. **Kapu:** a render-kapu (`sampleUnitBookingWhy`, v25) buktatja azt a mockot, amelyben egy forrás nélküli minta-egység foglalható, vagy amelyben a foglalási űrlap bemutató helyiséget kínál egységként.
9. **Mindhárom kiküldési sablonra** (parallax, wordmark-grow, gate-opening) és a többire is egy helyen érvényes: `render.ts` → `templateKit.spaceRooms` / `withSpaceNamedUnits`.
10. **Újrasorolás:** a lánc maga rendereli újra a régi, minta-szobás terveket (`MOCK_ROOMS_STALE_SQL`).
    - Elöl a „SZOBÁK:” jegyzettel levett sorok.
    - A tulaj lapján lévő terv a régi fájllal marad, amíg a lánc oda nem ér.
    - Az élő Mehet-jóváhagyás áll (ADR-0549).
