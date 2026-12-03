## ADR-XXXX — Az alap-hős tájegységhez kötött: könyvtári tájkép csak a lead saját tájegységében nyit; törölt helyi fájl = halott kép; szürke, fátyolos vagy gyenge tájkép nem nyit

**Dátum:** 2026-12-03 · **Szál:** `cit1d37b0be` · **Kérte:** a koordinátor (`cit96bd8170`), a tulaj aznapi jelzései nyomán · **Előzmény:** ADR-0519, ADR-0534, ADR-0541, ADR-0543, ADR-0549 · **Felülírja:** az ADR-0519 „ha nincs jó településkép, legyen valami alap hero” részét és az ADR-0541 fajta-szórását

### Kontextus
A tulaj 2026-12-03-i jelzései:
- **Melomi** (Sárvár) és **Anonymus** (Siófok): „csak egy szürke háttér”.
- **Beregi Apartman** (Tiszaújváros): a hős egy dombvidéki kép volt, több száz km-ről. A tulaj szavai: „ez azt jelenti, hogy nem jó a hero szerzési folyamatunk, mert ilyet nem lehetne”.
- **Villa Bonavia** (Gornje Sitno, Split mögötti hegyvidék): tengerparti kép. „ez a kép megint visszajött”.
- A tulaj összegzése: „szerintem nem elég részletes a település besorolás, hogy jó hero jöjjön” · „ez egy nagyon komoly strukturális hiba”.
- A koordinátor ezután két körben 51 + 23 sort vett le a lapról.

Mért okok (élesen, csak olvasva):
- **Melomi:** a hős a kivezetett `landscape-hills-18312864` volt. A fájl élesen 404-et ad, de sem a kapu, sem a halott-kép kereső nem látta. A kapu tárolt pass-a ugyanarra a fájl-mtime-ra érvényes maradt. A kereső csak a `siteData` képeit nézte, a renderkor választott alap-hőst pedig semmi nem tárolja.
- **Beregi:** a terv `townStyle` értéke rural volt, tehát a besoroló nem hibázott. A dombos kép a fajta-szórás tartalékán jött be (ADR-0541: kevés kép → a kategóriák közt szórva).
  - A fajta (domb / alföld / tenger / falu) egyáltalán nem mond helyet. A könyvtár képeinek nagy része hely nélküli volt (Pexels, általános cím).
  - Élesen 1145 sorban álló vagy tartott terv nyitott könyvtári tájképpel. Ebből 315 egyetlen hely nélküli búzamezővel (`landscape-plain-64102`), 101 egyetlen brelai tengerparttal.
- **Anonymus:** elmosódott, vonatablakból fotózott badacsonyi tájkép. A tárban emellett két szürke tókép és egy fátyolos tengerpart is volt.

### Döntés
A lépcső: település-kép → **a lead saját tájegységének könyvtári tájképe** → képre vár. Távoli tájkép soha.

1. **Tájegység-kulcs** (`src/engine/landscapeUnit.ts`):
   - A lead koordinátájából számol, az országán belüli legközelebbi tájpont szerint, legfeljebb 80 km-ig.
   - **HU:** közép- és kistájak, például Pesti-síkság, Kiskunság, Borsodi-Mezőség és Tisza mente, Hortobágy, Bükkalja, Bükk, Mátra, Balaton, Balaton-felvidék, Őrség és Göcsej, Mecsek.
   - **HR:** Isztria, Kvarner-part, Kvarner-szigetek, Észak-, Közép- és Dél-Dalmácia partja és szigetei külön, Lika–Velebit, Gorski kotar, Zagora, valamint a kontinentális egységek.
   - A tár képei ugyanezt a kulcsot kapják a saját helyükből (`scripts/stock-build.mts` PLACES). A hely a Commons-fájl GPS-e, ennek hiányában a fájl címében szereplő hely koordinátája.
   - **Hely nélküli kép soha nem nyit.**
2. **Kemény szabály** (`stock.baseHeroInReach`):
   - A kép tájegysége azonos a leadével, ÉS legfeljebb 60 km-re van (`BASE_HERO_MAX_KM`).
   - Tájegység nélküli lead (más ország): azonos ország és legfeljebb 35 km.
   - Koordináta nélküli lead: nincs tájkép.
   - A fajta csak sorrendet ad, átengedni nem enged. Az elhalványított háttérkép (`stockHeroBackdrop`) is csak ezt a készletet használja.
3. **Ismétlés-plafon:** egy kép egy országban egy napon legfeljebb `BASE_HERO_DAILY_MAX = 8` leadnél nyithat, a többi a következő jelöltet kapja.
   - A terv napra bélyegzi a nyitóképét (`inputs.baseHeroFile` + `baseHeroDay`).
   - A korlátot csak rendereléskor adjuk át, nem tárolódik (`src/generator/baseHeroCap.ts`).
4. **Kapu és újranézés:**
   - A render-kapu buktatja a tájegységen kívüli vagy hely nélküli könyvtári hőst (`stockHeroOutOfReach`, kapu-verzió 27; a 23-as és a 24-es előfolt — hely nélküli tájkép és bármely más könyvtári kép nem nyit — már a mainen van).
   - Buktatja a mérce alatti saját képpel nyitó lapot is, ha a lépcső semmit nem adott (Fehér galamb, Gyál): „nincs nyitókép … (képre vár)”.
   - A várakozó terveket a `BARREN_RULES = 5` újranézi, és a tájegységen kívüli hős újrarenderelődik. A tulaj Mehet-jével jóváhagyott ajánlat marad (ADR-0549).
5. **Törölt helyi fájl = halott kép** (`markDeadPhotoPlans`): a renderelt lap hiányzó `/assets/…` fájlja az `inputs.deadPhotos`-ba kerül, és a terv újrarenderelődik, a jóváhagyott is, mert ez törött kép (ADR-0549). A detektor a render-kapué (cit36a0a5b8, `missingLocalAssetsInHtml`).
6. **A könyvtári tájkép minőségi mércéje** (`dullLandscapeWhy`, jele a `heroBarren`). Bukik, és soha nem nyit:
   - szürke: telítettség < 0,15;
   - fátyolos: `hazyHeroWhy`;
   - gyenge: esztétika < 5,0.

   A heroAppeal „semmitmondó” mutatóját szándékosan nem használja: azt saját szállásképekre hangolták, és jó tájképet (búzamező, hegyi rét) is elutasított.
7. **A tulaj által levett képek** (`OWNER_REFUSED`): `plain-64102`, `coast-c41c10fecb7`, `balaton-cd550b7896f`. Szabálytól függetlenül soha nem nyitnak.

### A tár
- Forrás és jogállás ugyanaz, mint a meglévő stocké: Wikimedia Commons, csak CC0 vagy közkincs, forrásmegjelölés nélkül.
- Folyamat: helynév-alapú keresés, gépi előszűrés, majd szemmel válogatás kontaktlapon. Végül a build mércéje dönt.
- **A CC BY / BY-SA nem jöhet ide:** a településkép-tár forrásmegjelöléssel jelenik meg, a stock-tár szándékosan megjelölés nélküli.
- A magyar belső tájakra CC0/PD kép alig van: a helynév- és kategória-keresésből kb. 12 használható jött ki (Mátra, Börzsöny, Zemplén, Zselic, Hollókő). Ezeken a leadeken a településkép a fő forrás, és ahol az sincs, a terv képre vár.
