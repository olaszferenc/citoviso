## ADR-0577 — Könyvtári nyitókép: legfeljebb 3 élő terv, településenként egy; a tulaj által elutasított tárkép minden leadnél kiesik

**Dátum:** 2026-12-06 · **Állapot:** elfogadva (a tulaj panasza 14:27, a minőség-koordinátor citbc687ce9 briefje, a mérés után „mehet így”)
**Kiegészíti:** ADR-0519 (alap hős), ADR-0541 (kivezetett tájkép), ADR-0558 (tájegység-szabály), ADR-0561 (elutasított főkép leadenként)
**Kód:** `src/generator/baseHeroCap.ts` · `src/engine/stock.ts` (`baseHeroPool`, `SiteData.baseHeroBan`) · `src/outreach/refusedHero.ts`
(`ownerRefusedLibraryHeroes`) · `src/outreach/mockRenderGate.ts` · `scripts/outreach-dispatch.mts` · önteszt `scripts/library-hero-cap-check.mts`
· mérés `scripts/library-hero-cap.mts`

### Kiváltó ok

A tulaj a jóváhagyó lapon (Vitamin K73 Vendégház, Boldogkőváralja) ezt írta: „ez már 10000000000000000000000 jön a kép, majdnem olyan szar mint a balaton,
a régióra ezt a települést adja be állandóan”. A zempléni kép a tár `landscape-upland-cc512c7070e.jpg` tájképe volt, és 13 élő leadnél nyitott
8 településen. A 12-03-i napi plafon (8 lead / nap / ország, `BASE_HERO_DAILY_MAX`) csak hátrébb sorolta a képet, nem tiltotta. A tájegységek tára
kicsi (1–5 kép), ezért egy kép az egész tájegységet bejárta. Az elutasított főkép tiltása (ADR-0561) leadenként szólt, így a tulaj ugyanazt a
tárképet leadenként újra és újra elutasította. Élesen 12-06-án 15 tárképet jelölt rossznak.

### Döntés

1. **Ismétlési plafon.** Egy könyvtári kép egyszerre legfeljebb **3 élő tervnél** nyithat, és egy településen belül soha nem kétszer.
   Élő az a terv, amelyik nincs elutasítva, a leadjének még nem ment levél, és a kiküldési sorban, a tulaj lapján vagy egy lánc-tartásban
   áll, vagy az utolsó 3 napban renderelődött. A plafon fölött a választó a lead saját tájegységének következő kiváló képét veszi.
   Ha nincs ilyen, a lead **nyitóképre vár**: gyengébb kép vagy más tájegység képe nem jön.
   Ki tartja meg a képet: első a tulaj élő Mehet-je, utána a sor, a lap, végül a friss terv, azon belül a korábbi.
2. **Elutasított tárkép globálisan.** Ha a tulaj egy tárképes nyitóképre képi okkal ad Hibás-t (`hero.appeal`, `hero.region`, `hero.dark`,
   `hero.motion`, `hero.crop`, `hero.text_person`), az a kép a tárból minden leadnél kiesik. A tiltott kép a jelölésben bepipált tárkép.
   12-06 óta a panel a tárképet is mutatja (`planPhotos`). Ha nincs bepipált kép, a tiltott kép az, amelyen a terv a jelöléskor nyitott,
   feltéve, hogy a terv azóta nem renderelődött újra. Ha a tulaj saját vagy településképet pipált be, az nem tárkép-tiltás.
3. **A tárolt tervekre is érvényes.** A diszpécser minden körben `barrenHero` jelet tesz a sértő élő tervekre (`markLibraryHeroPlans`).
   A meglévő újrahős-út ezután veszi le őket a lapról, és rendereli újra a tiltással. A render-kapu a gyorsítótár előtt is bukatja a
   tiltott tárképes tervet. **A tulaj élő Mehet-je áll** (ADR-0549): ehhez a két szabály nem nyúl.
4. **A várakozók sorrendben kapnak képet** (koordinátor): ha egy tájegységben újra van hely, a várakozó tervek (`inputs.baseHeroWait`)
   sorrendben kapnak jelet: előbb a sor, aztán a lap vagy lánc, aztán a korábbi. Csak annyi kap jelet, amennyi befér,
   így egy később érkezett lead nem veheti el a korábbi elől a képet.
5. **Kínálat-jelzés.** A várakozó terv bélyege a tájegységét viszi (`baseHeroWait`). A diszpécser óránként kiírja a tájegységenkénti
   számot az `out/library-hero-wait.jsonl` fájlba. A pillanatnyi szám a `library-hero-cap.mts supply` paranccsal kérhető le,
   az előzmények a `history` paranccsal. Ezt a számot kapja a Pixabay-gyűjtő.
6. **Szórás.** Egy másik élő terven már nyitó kép a még nem használt képek mögé kerül; a plafon alatt még nyithat.

### Mérés (élesen, csak olvasva, 2026-12-06 délután)

- Élő tárképes terv: 736 terv, 381 lead.
- Előtte: 233 lead nyitott elutasított tárképen, 72 lead volt a plafon fölött.
- A tulaj lapján (`listPendingApprovals`) 138 ajánlat állt, ebből 22-t érint a két szabály (20 tiltott kép, 2 plafon). Utána ~116 ajánlat marad.
- A tulaj élő Mehet-jével 34 terv marad a tiltott képen.
- Szimulált utóállapot: a 305 érintett leadből 10 kap más képet, 295 vár. Balaton 147, Közép-Dalmácia 34, Észak-Dalmácia 33, Zemplén 25,
  Keszthely–Hévíz 18, a többi tájegység ≤ 8.
- Vak minta: 25 nem látott dev-lead 10 tájegységből, az éles állapotra rárakva. 25 vár, 0 kap plafon fölötti képet, 0 kap tiltott képet.
  Üres élő állapotnál ugyanebből 5 nyit 5 különböző képpel, egy településen egy kép; a zempléniek ott is várnak, mert mindkét zempléni tárkép tiltott.

### Következmény

A tárkép mostantól kínálat-korlátos erőforrás. A lap a gyűjtő ütemében töltődik vissza; elsőként a Balaton, a Dalmácia és a Zemplén kell.
