## ADR-0534 — Álló kép, rossz jelenet, vezeték, idegen minta-település és városnál táj nem lehet főkép; a saját képre is

- **Dátum:** 2026-12-01
- **Státusz:** elfogadva (koordinátor `cit96bd8170`: a tulaj 12-01 17:00-s jelzései + a Hostel Cool-kérés; SUB `cit1d37b0be`)
- **Kiegészíti:** ADR-0533 (régió-arány három nézetben), ADR-0524 (nyitókép-mérce), ADR-0519 (alap hős)
- **Érinti:**
  - `src/media/heroRegions.ts` (`frame`, `scene`, `wire`, `foreign`) + `heroSceneLabels.json` (új)
  - `src/media/ownHeroFit.ts` (új)
  - `src/generator/photoCurate.ts`, `src/generator/townHero.ts`
  - `src/generator/mockRefresh.ts` (`markWeakHeroPlans` v2, `markBarrenHeroPlans` v2)
  - `src/outreach/mockRenderGate.ts` (v22)
  - `src/media/townPick.ts` (`CITY_POPULATION_MIN`, `stats.population`, `wikidataPopulation`), `src/media/townJudge.ts`
  - `scripts/stock-hero-regions.mts`, `public/assets/stock/manifest.json`, `scripts/hero-barren-check.mts`

### A tulaj jelzései (12-01, /jovahagyas, éles `cc17c81b`)
1. „tuti víztorony a legjobb kép siófokra?” (NaZsa, Siófok)
2. „Mórcgát?” (Mórici tanya: alap hős, egy pincesor máshonnan)
3. „Splitre ez a jó kép?” (Apartman Mija: bozótos domboldal és tenger)
4. „van itt még szürke-barna gradient” (Apartmani Janja, Postira)
5. „meg légkábel” (Apartments Arbanasic, Hvar)
6. „lepukkant épület oldalról, egy másikon egy félkész viskó” (Apartman Tino, Pučišća)
7. A koordinátor korábbi kérése: Hostel Cool, Vodice — sötét homlokzatrészlet alulnézetből (saját kép).

### Mért ok (élesen, csak olvasva)
- **Álló saját képek.** A Hostel Cool, a Janja, a Tino és a Ferienwohnung Tomo hőse is álló (3 : 4, 9 : 16) telefonfotó. A széles asztali sáv ezekből a kép 23–31 %-át mutatja. Ez a Hostel Coolnál egy homlokzat-csík, a Janjánál a naplemente fölötti üres ég: a „szürke-barna gradient” valójában ez, nem a színátmenetes tartalék. A nyitókép-mérce (`ownHeroBarWhy`) csak az egész képet ítélte (kint / bent, fényerő, élesség), a vágatot nem.
- **Arbanasic.** Fekvő kép, a vezeték az ég előtt fut át. A CLIP egész-kép címkéi ezt nem látják (7 %).
- **Tino.** Hátsó sikátor, ajtó, szárítóállvány. Álló kép is.
- **Siófok.** A településkép a „Siófok Fő tér”, amelynek telefonos vágatát a víztorony uralja (CLIP: 96 %). A Siófok stílusa „rural”, mert a vízpart-felismerés csak a tengerpartot nézi.
- **Móricgát.** Nincs saját kép és településkép (`tier none`). A stock alap hős (`landscape-village-20597613`, egy pincesor) egy másik település nevezetessége.
- **Split.** A településtár üres (`tier none`, a jelöltek nagy része pontozatlan). A saját kép a mérce alatt volt (`ownHeroBelowBar`), ezért az alap hős nyitott: a `landscape-coast-ce415b40713`, amelyet az ADR-0533 már kopárnak jelölt. A karbantartó (`markBarrenHeroPlans`) mégsem nézte meg, mert csak a `baseHero` jelű terveket kereste.

### Döntés
1. **Ugyanabban a három nézetben, minden forrásra** (`heroRegions.barrenVerdict`; a választó, a stock, a render-kapu és a karbantartó mind ezt hívja). Új szabályok:
   - **álló / keskeny kép:** az asztali sáv a kép kevesebb mint 40 %-át mutatja (`frame`, tiszta geometria). Egy 4 : 3-as kép 55 %, egy 3 : 2-es 62 %, egy négyzetes 41 %, egy 3 : 4-es 31 %.
   - **rossz jelenet:** valamelyik nézet egész vágatán egy hibaosztály ≥ 40 % (`heroSceneLabels.json`: 14 hibacímke 18 jó-jelenet címke ellen):
     - teregetett ruha;
     - elhanyagolt, oldalsó vagy hátsó homlokzat, hátsó sikátor;
     - építkezés, félkész épület;
     - szemét, lom;
     - műtárgy vagy közmű (víztorony, szobor, villanyoszlop).

     Mérve: a jó település-hősök ≤ 31 %, a jelzettek 58–96 %. A „gyári kémény” címke kimaradt: a Kučište-képen egy felhőt vett füstnek.
   - **vezeték:** vékony, sötét vonal világos háttér (ég) előtt, a szélesség ≥ 75 %-án, a kép felső 60 %-ában (`wireOf`, pixel-mérés, ±30°). A tetőél és a horizont lépcső, nem vonal, ezért nem számít. A CLIP-alapú vezeték-osztály kimaradt: egy búzamező csíkos felhőit vezetéknek vette.
   - **idegen minta-település** (csak a stock alap hősre, `foreign`): a település ≥ 40 % a három nézetből legalább kettőben. Egy nézet nem elég: a vitorlás csónakjai a széles sávban „kikötőnek” látszanak.
2. **A saját kép egy szabályon megy át** (`ownHeroFit.ownHeroWhy` = a nyitókép-mérce + a nézetek, URL szerint gyorsítótárazva):
   - a `photoCurate` a legjobb (heroScore) olyan saját képet teszi előre, amely mindkettőn átmegy;
   - ha egyik sem, akkor `heroBelowBar`, és jön a létra: településkép, majd alap hős;
   - ugyanezt kéri a `townHero` (a saját kép marad-e), a várakozó-terv karbantartó (`markWeakHeroPlans`, `heroBarRules` 2: a régebben átengedett terveket is újranézi) és a render-kapu.
3. **Városnál nincs táj.** A ≥ 50 000 lakosú település (`CITY_POPULATION_MIN`, Wikidata P1082) lapja városképpel nyit, minta-tájjal soha.
   - **render-kapu:** bukik a lap, ezért nem küldjük ki.
   - **karbantartó:** a terv a település újraválogatására megy (`townRepickDue`).
   - **a lakosság forrása:** a választó a készletben tárolja (`stats.population`, 0, ha a Wikidata nem ad számot). A korábbi készletekbe a karbantartó egyetlen Wikidata-kéréssel írja be, újraválogatás nélkül.
4. **Színátmenetes nyitókép soha.** Ha a lapon nincs nyitókép-fotó, a render-kapu bármely sablonon bukik (eddig csak a mozgó-hős sablonon).
5. **A bíró** (`townJudge.CROP_RULE`) kimondja:
   - a műtárgy vagy közmű uralta vágat „gyenge”;
   - vízparti üdülőhelyen a vízparti kép a jó;
   - az átfutó vezeték, a teregetés, az elhanyagolt vagy hátsó homlokzat, az építkezés és a szemét „rossz”.
6. **A már elkészült tervek maguktól javulnak**, a horvátok elöl:
   - **`markWeakHeroPlans` (v2):** a saját hős újramérve. Ha bukik, a terv `weakOwnHero` jelet kap, és a frissítő a létrával rendereli újra.
   - **`markBarrenHeroPlans` (v2, `barrenRules` 2):** a település- és az alap hős újramérve. Ezt a `ownHeroBelowBar` alap hősre is kiterjeszti, ami a Split-rés volt. Bukáskor `barrenHero` jelet kap (a település-hős a készletben `barren`-t, a készlet a frissítő-sávba megy), városnál `townRepickDue` jelet.
7. **A `TOWN_PICK_RULES` nem nő** (ADR-0533 ⑤). Az új szabályok a választóban élnek, a meglévő készletekhez pedig a karbantartó célzott jelölése juttatja el őket.

### Stock (a manifest `heroBarren` jelei)
Lásd a manifestet; a `stock-hero-regions.mts` a `stock-build` után magától fut.

### Vak mérés
Lásd a session-jegyzetet (`_planning/memory/2026-12-01_hero-jelenet-allo-kep.md`).

### Nyitott
- A stock-tárban kevés jelöletlen tengerparti és síkvidéki kép maradt. A `stock-build` névlistáját bővíteni kell; a szabály az új képeket magától méri.
- A Split-féle nagyvárosi „tier none” készlet oka (pontozatlan jelöltek) külön vizsgálatot kér. Amíg nincs városképe, a terv nem megy ki.
