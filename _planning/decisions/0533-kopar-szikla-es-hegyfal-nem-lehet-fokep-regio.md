## ADR-0533 — Kopár szikla és hegyfal nem lehet főkép: régió-arány három nézetben, minden forrásra

- **Dátum:** 2026-12-01
- **Státusz:** elfogadva (koordinátor `cit96bd8170`, brief `~/rc-briefs/hero-kopar-szikla-vis-20261201.md`; SUB `cit1d37b0be`)
- **Kiegészíti:** ADR-0517 (a bíró a vágatot ítéli), ADR-0519 (alap hős), ADR-0524 (nyitókép-mérce)
- **Érinti:** `src/media/heroRegions.ts` + `heroRegionLabels.json` (új), `src/media/heroCrop.ts` (`SCREEN_VIEW`, harmadik vágat), `src/media/townJudge.ts` (`CROP_RULE`), `src/media/townPick.ts` (mérés a bíró előtt, `TownPick.barren`), `src/media/townCurated.ts`, `src/engine/stock.ts` (`heroBarren`), `src/outreach/mockRenderGate.ts` (v21), `src/outreach/mockPhotoGate.ts`, `src/generator/mockRefresh.ts` (`markBarrenHeroPlans`), `scripts/outreach-dispatch.mts`, `scripts/town-photo-gather.mts`, `scripts/stock-hero-regions.mts` (új), `scripts/stock-build.mts`, `scripts/hero-barren-check.mts` (új), `public/assets/stock/manifest.json`

### A tulaj jelzése (12-01, /jovahagyas)
- „Vis településnek a lead ormótlan nagy szikla a hőse. Egy kopár szikla.”
- „Makarska is még mindig egy hegy, és egy pici része a településből, ami látszik.”

### Mért ok (élesen, csak olvasva)
1. **Vis:** a település-készlet üres (`tier none`), ezért a Vis-i tervek az alap hőst kapták: a stock `landscape-coast-c83500ec984` egy kopár karsztcsúcs az ég előtt (Apartmani Luan, Apartman Vojković; Makarska / Villa Marina is). A stock-tárra semmilyen kép-tartalmi szabály nem futott: a `stock-build` névlista, ember / jármű / felirat szűrővel. A render-kapu a jelölt, mozgó stockot elfogadta. Ugyanilyen gyenge volt a `landscape-coast-ce415b40713` (kőhalom és földút; Vis: Maricin most, EllaVis).
2. **Makarska:** a hős a Makarska IMG 8341 (kikötő a Biokovo alatt), fókusz 100/100, a bíró szerint „jó”. A bíró és a fókusz csak a 2,4 : 1-es asztali sávot és a telefon-vágatot látta (ADR-0517). A Parallax sablon asztalon viszont ~1,5 : 1-es, teljes képernyős. Ott a kép szinte egésze látszik: a felső ~55 % a hegyfal, a település alul a cím és a sötét átmenet alatt van. A harmadik nézetet senki nem mérte.

### Döntés
1. **Régió-arány (`heroRegions.ts`, helyi CLIP, $0).** A kép nézetenként ~12 közel négyzetes csempére oszlik, három nézetben: asztali sáv, teljes asztali képernyő, telefon. Minden csempe hat osztályba sorolódik: település (házak, tetők, kikötő, utca), víz, növényzet, hegy, ég, csupasz szikla (sziklafal, kőtömb, kopár csúcs, kőfal). A szövegcímkék beágyazása ugyanaz a Xenova CLIP-B/32 q8 modell (`heroRegionLabels.json`), mint a meglévő `townPickLabels.json`-é. A szabály (`barrenVerdict`), bármelyik nézetben:
   - **kopár szikla:** szikla ≥ 30 % és több, mint a település → semmilyen hős (saját, település, alap hős);
   - **hegy uralja (település-kép):** a cím fölötti felső kétharmadban hegy + szikla ≥ 40 % és több, mint a település 1,5-szerese → nem település-hős (Makarska);
   - **a település kis része (település-kép):** település < 15 %, kivéve az öblöt (település ≥ 10 % és település + víz ≥ 40 %);
   - **táj (alap hős, környék):** település + víz + növényzet + hegy ≥ 40 %, ég < 50 %; tengerparti tájon víz ≥ 15 % (a tenger látszik), ha a kép települést nem mutat.
2. **A bíró a teljes képernyős vágatot is látja** (`heroCrop.SCREEN_VIEW`, 1280 × 800). A szabály-szöveg kimondja: ha egy vágatot hegy vagy sziklafal ural, és a település alul egy sáv, az „gyenge”; kopár, alaktalan sziklafelület épület, víz és növényzet nélkül „rossz”.
3. **Ahol a hiba átjutott, ott él a szabály:**
   - **választó:** a bíró előtt mér, a kopár jelölt bíró nélkül „gyenge”;
   - **stock-tár:** `heroBarren` jel a manifestben (`stock-hero-regions.mts`; a `stock-build` minden építés után futtatja), az alap hős csak jelöletlen tájképet választ;
   - **render-kapu (v21):** a település-, az alap- és a saját hőst is méri, a lap saját fókuszpontjából. Bukáskor a visszapróba a következő képre lép.
4. **A már elkészült tervek maguktól javulnak.** A „pass marad pass” (`MIN_ACCEPTED_PASS_VERSION`) miatt a kapu-verzió nem éri el a kész ajánlatokat, ezért egy karbantartó (`markBarrenHeroPlans`, a diszpécser tick-jében, legfeljebb 1 perc, a tulaj lapja elöl) minden település- vagy alap-hős tervet egyszer megnéz:
   - kopár stock → `barrenHero` jel: a terv nem aktuális, a frissítő a következő tájképpel rendereli újra;
   - kopár település-hős → a készletben `barren` jelet kap (olvasáskor kiesik a hősök közül), a készlet `stats.rules = 0`-val visszamegy a frissítő-sávba (`town-photo-gather --upgrade`: újraválogatás az új szabállyal). A terv `townRepickDue` + `barrenHero` jelet kap: a frissítő a település következő képét teszi fel, ha nincs, az alap hőst. Az újraválogatás után a sáv az alap hősös lapokat is visszajelöli.
5. **A `TOWN_PICK_RULES` nem nő.** Egy emelés minden várakozó település újra-bírálását indítaná (több ezer előfizetéses hívás). A szabály olvasáskor és célzott jelöléssel ér el minden érintett készletet.

### Amit NEM csinálunk
Településenkénti cserét, kézi listát, Vis- vagy Makarska-specifikus javítást nem (§2c). A Vis és a Makarska tervei a karbantartón át, a szabály szerint generálódnak újra.

### Kalibráció és vak mérés
Részletek: `_planning/memory/2026-12-01_hero-kopar-szikla.md`. Vak minta: 28 nem látott település (18 HR, 10 HU), amit a lap a szabály után mutatna.
- Előtte: 10 jó · 11 gyenge · 7 rossz.
- Utána: 10 jó · 17 gyenge · 1 rossz.
- A megmaradt rossz egy távoli, koordináta nélküli régiókép (Vrbanj ← Krk). A gyengék nagy része az alap hős.
- A tengerparti stockból 2 kép marad: több kell (`stock-build` névlista, a szabály magától mér).
- A mérés helyi CLIP-pel fut, nézetenként 12 csempe, 3 nézet (~36 futás képenként). A csempe-eredmény bájt szerint gyorsítótárazott (`sites/_outreach-shots/_regions/`).

### Visszafordíthatóság
🔄 A `barrenVerdict` küszöbei egy helyen vannak. A stock-jel törölhető a manifestből (`heroBarren`). A készletbeli `barren` jel egy JSON-mező.
