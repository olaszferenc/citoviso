## ADR-0609 — Egy közös nyitókép elutasítása minden tervet visz: a lapon várók a jelöléssel együtt javításra mennek, a többinél a render-kapu ejti (2026-12-13)

- **Státusz:** elfogadva (a tulaj kérése, `~/rc-briefs/jav-t-sok-20261213-154716.md`: „ha egy képre (99% nyitókép), amit több helyen is más leadeknél használunk és visszaküldöm javításra, ne kelljen már minden egyes leadnél megtenni, hanem az összes többi terv is menjen javításra. Ezzel a javítást is lehetne gyorsítani”)
- **Érinti:** `src/outreach/fixMark.ts` (`markSharedHeroFollowers`, `sharedHeroPart`, `planOpeningUrl`, `followerNote`, `sharedHeroFollowers`, `createFixMark`, `undoFixMark`), `src/outreach/refusedHero.ts` (`SHARED_HERO_REASONS`, `ownerRefusedSharedHeroes`, `refusedSharedFromMarks`), `src/outreach/mockRenderGate.ts` (`refusedHeroFinding`), `src/console/server.ts` (`POST /jovahagyas/:lead/hibas`, a toast száma), `src/console/fixMarkViews.ts` (`fixToast`); őr: `scripts/shared-hero-mark-check.mts`
- **Előzmény:** ADR-0561 (a tulaj által elutasított nyitókép annál a leadnél többé nem nyit), ADR-0597 (a generátor is ejti), a 12-06-i könyvtári szabály (`ownerRefusedLibraryHeroes`: a könyvtári tájkép minden leadnél kiesik).

### Mérés (éles, 2026-12-13, csak olvasva)
- A jóváhagyó lapon 184 lead vár. Közülük 80 lead terve 17 olyan nyitóképen nyit, amelyen legalább két lead osztozik; a legnagyobb közös kép 18 tervet nyit, a következők 12, 7, 6 és 6 tervet.
- 550 „Főkép” jelölés van. 371 kép kapott a képre szóló okot (gagyi, nem ez a hely, sötét, mozgás, felirat/ember). Ezek közül most **55 lapon várakozó** és **153 láncban lévő** lead nyit olyan képen, amelyet a tulaj egy MÁSIK leadnél már elutasított. Az elutasítás eddig csak a jelölt leadre szólt (a könyvtári tájkép kivétel), a településképre nem.

### Döntés
1. **A lapon várók a jelöléssel együtt mennek.** Ha a tulaj egy terv nyitóképét „Hibás”-nak jelöli, és a kép maga a baj (`SHARED_HERO_REASONS`: gagyi, nem ez a hely, sötét/üres, mozgás-elmosódás, felirat/ember), akkor ugyanabban a tranzakcióban minden más lead is javításra megy, amely még a lapon vár, és amelynek valamelyik terve ugyanezen a képen nyit (a fájlkulcs szerint, a méret-ikrekkel együtt). Melyik képen nyit egy terv: ugyanaz az olvasat, amit a jelölő panel mutat (településkép → első saját fotó → könyvtári tájkép).
   Minden ilyen lead saját jelölést kap, ugyanazzal a „Főkép” résszel és képpel (`marked_by`: „… · közös kép”, a szövege a tulaj jelölésére mutat). Ezért ugyanaz a gépi út viszi tovább, mint a tulaj jelölését: az álló hős-szabály újratervez (`autoRouteFixMarks`), a kép annál a leadnél többé nem nyit (`ownerRefusedHeroes`), a „Javítás alatt” listán látszik.
2. **A többi leadnél a render-kapu ejti a képet.** A láncban lévő, még nem a lapon várakozó terv a render-kapuban bukik, ha a tulaj által BÁRMELY leadnél képre szóló okkal elutasított képen nyit (`ownerRefusedSharedHeroes`, a gyorsítótár előtt, mint a könyvtári szabály). A lánc újrapróbája a következő jelöltet veszi. A tulaj élő Mehet-je az adott tervre áll (ADR-0549).
3. **Nem visz:** a csak kivágásra szóló jelölés (a kép jó, ADR-0542), az olvashatatlan cím (a lap hibája), a régi, ok nélküli jelölés, és az a jelölés, amelyben a tulaj kivette a pipát a képről.
4. **Visszavonás:** a tulaj visszavonása (a jelölés utáni pár másodperc) a vele ment leadeket is visszateszi a lapra, ha a gép még nem vette fel őket.
5. **Jelzés a lapon:** a jelölés utáni sáv kiírja, hány további terv ment vele („+ N további terv ugyanezzel a nyitóképpel”), és a lap a következő MEGMARADÓ leadet nyitja.

### Miért
Egy településkép vagy könyvtári tájkép sok lead tervét nyitja. Eddig a tulajnak minden leadnél külön kellett ugyanazt a képet visszaküldenie, mert az elutasítás csak az adott leadre szólt (a településkép a többi lead tervén a lapon maradt). Így a kép egy jelöléssel mindenhonnan lekerül, és a javítás egy körben indul az összes érintett leadre.

**Kiegészítés (2026-12-14, tulaj):** „rákattintottam, hogy rossz kép, és újra jóvá kell egy másikat hagynom ugyanezzel a képpel” — a
csak „rossz kivágás” okú jelölés is viszi a lapon váró, ugyanazon a képen nyitó terveket, csak kivágás-jelölésként: a kép a tárban
marad (a render-kapu nem ejti), a tervek mobil-kivágása változik.
