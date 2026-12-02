## ADR-0543 — Az erdős domb fajta kivezetve; szórhatatlan fajta nem ad alap hőst; egy tájkép legfeljebb 4 várakozó tervet nyit

**Dátum:** 2026-12-02 · **Szál:** `cit1d37b0be` · **Kérte:** a tulaj a koordinátoron (`cit96bd8170`) át · **Előzmény:** ADR-0519, ADR-0534, ADR-0541

### Kontextus
Az ADR-0541 után a tulaj újra jelzett: Parádóhuta Apartman (Parád) és Sike Vendégház (Felsőtárkány) erdős domb stock hőssel
nyitott („Ebből a típusból is ez már a sokadik. Vedd ki!” · „Már ez is rossz nagyon.”). A koordinátor élesen levett 42
domb-hősös és utána minden további stock tájkép-hősös sort (195, „FŐKÉP:” note). A tulaj igent mondott arra, hogy minden
ismétlődő stock tájkép-hős lekerüljön („szórás ide vagy oda, a tulaj az ismétlődést látja”).

Mért tény: a kopár-szabály (ADR-0534) után a használható tájképek: Balaton 7, hegy 8, tenger 2, falu 0, alföld 1. A domb
kivezetésével a falusi + alföldi tartalék 1 képre fogyott volna, és minden kép nélküli falusi lead azt kapta volna.

### Döntés
1. **Az erdős domb (landscape-hills) fajta kivezetve.** A 6 kép a manifestben `retired`, a fájlok törölve. A
   `stock.RETIRED_KINDS` fajta képe a könyvtárba se töltődik, és a dombos lead más fajta képét sem kapja helyette. A
   `stock-build` a kivezetett fajtát és a `retired[].file` képet újraépítéskor sem hozza vissza.
2. **Szórhatatlan fajta nem ad alap hőst.** Ha egy fajtának tartalék fajtáival együtt is kevesebb mint
   `BASE_HERO_SPREAD_MIN` (4) használható tájképe van, nincs alap hős. Ma ez a falusi, az alföldi, a dombos és a
   tengerparti fajta. Ilyenkor a lead saját települési vagy térségi képe nélkül nem kerül a lapra: a render-kapu a hős
   nélküli lapot visszatartja.
3. **Egy tájkép legfeljebb 4 várakozó tervet nyit** (`outreach/stockHeroShare`, `STOCK_HERO_PLANS_MAX = 5`).
   - A generátor a felső határon álló képeket kihagyja (`SiteData.baseHeroAvoid`): a választó a fajta következő képét adja, ha nincs, nem ad alap hőst. A választott fájlt `inputs.baseHeroFile` rögzíti.
   - A render-kapu (`stockCap`) és a karbantartó (`markBarrenHeroPlans`, `BARREN_RULES` 4) elbuktatja azt a lapot, amelynek a hőse ≥ 5 várakozó terv nyitóképe lenne.
4. A cél a település vagy a térség saját képe (a következő land, a „legjellemzőbb kép” és a régió-lépcső). Annak híján a
   lead nem kerül a lapra.

### Következmény
- Ma alap hőst csak a Balaton és a hegy fajta ad. A többi kép nélküli lead a településkép-választásra vár.
- A `mock-render-fixtures-check` a hős nélkül maradó mintát „kiesik a kiküldésből” jelzéssel kihagyja, ez nem kódhiba.
- Kapuk: `hero-barren-check`, `chain-supply-check`, `stock-fill-check`, `mock-render-fixtures-check`.
