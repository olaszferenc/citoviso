## ADR-0541 — Az ismétlődő stock alap hős kivezetve és szórva; sok település közös képe nem nyit; előbb a település

**Dátum:** 2026-12-02 · **Kérte:** a tulaj (12-02), koordinátor `cit96bd8170` · **Kapcsolódik:** ADR-0519 (alap hős), ADR-0533, ADR-0534

### Kontextus
A tulaj a jóváhagyó lapon (12-02): „Extrém mennyiségű jóváhagyandónál ez a háttérkép van… Kurvára semmihez semmi köze nincs… Szedd ki! Ne kelljen ezeket egyesével jóváhagynom, ahol ez a háttérkép.” Egy másik tervről: „EZ PL PAKS!!!!”
- Csárdaszállás tervét egy őszi, erdős domboldal nyitotta.
- Paks tervét egy skanzen-tanya gémeskúttal.

A koordinátor pontosítása (12-02): a tulaj a két konkrét, ismétlődő képet akarta levenni, nem minden stock-tájképet. Az egyedi, a település típusához illő stock-tájkép nyithat.

Mérés élesen (12-02, csak olvasva). A koordinátor élesen félretett 427 stock hősös sora így oszlott meg:

| hős-fájl | sor |
|---|---|
| `landscape-village-cc812681ef6` (erdős domboldal) | 103 |
| `landscape-village-c62a2dc45f6` (skanzen-tanya gémeskúttal) | 91 |
| `landscape-coast-c570ed6ff2c` | 33 |
| `landscape-coast-c41c10fecb7` | 32 |
| a többi 24 kép | 1–20 |

**Ok:** az ADR-0534 kopár-jelölése után a falusi tárban két használható kép maradt. A lead-enkénti sorrend (`stock.baseHeroPool`) mindig a saját kategóriát veszi előre, ezért minden falusi lead e kettő egyikét kapta. Emellett 31 várakozó terv hőse olyan településkép volt, amely legalább 3 település készletében hős: a Boldogkő-vár 10 településen, a Vela Luka-látkép 5-ön. A javító (cit36a0a5b8) mérése szerint a 262 alap hős leadből 62-nek nincs településkép-készlete, vagyis a település útját ki sem próbáltuk.

### Döntés
1. **A két kép kikerül a készletből.** A manifestben `retired` lesz, ujjlenyomattal és okkal.
   - A render-kapu a készletből kivezetett tájképet nyitóképként elbuktatja (`stockLibraryHas`).
   - A karbantartó (`markBarrenHeroPlans`, `BARREN_RULES` 3) a rajta ülő tervet `barrenHero` jellel leveszi a lapról. Az újrarenderelés a következő képet adja.
2. **Szórás.** Ha egy tájkép-fajtának `BASE_HERO_SPREAD_MIN` (4) alatt van a használható képe, a lead sorrendje a tartalék fajtákkal (síkság, domb) együtt szóródik. Mérve 200 falusi leaden: 7 kép, a leggyakoribb 18% (előtte két kép, kb. fele-fele).
3. **Egy kép, sok település.** Ha egy településkép legalább 3 (`SHARED_HERO_TOWNS`) különböző település készletében hős, egyiknek sem jellemző.
   - A render-kapu elbuktatja (`notTown`).
   - A karbantartó a terveket leveszi, a képet minden készletben `barren` jellel látja el, így olvasáskor kiesik a hősök közül.
4. **Előbb a település.** A `town-photo-gather` a várakozó, saját kép és településkép nélküli tervek leadjeit is felveszi a futásba, így a településük előbb kerül válogatásra. Ha az új készletben van hős, ezek a tervek `townRepickDue` jelet kapnak, és a frissítő a település képét teszi fel.
5. **A koordinátor élesen félretett sorai** („FŐKÉP: …” note, `HERO_HOLD_PREFIX`): a lánc (`CHAIN_ROWS`) ezeket újra felveszi. A karbantartó jelöli, a frissítő újrarendereli, a QA-sávon át a gépi kapu dönt. A kivezetett két képpel egyik sem jön vissza.
6. Az egyedi, a település típusához illő stock-tájkép továbbra is nyithat (ADR-0519). A régió-lépcső és a „legjellemzőbb kép” külön landban jön.

### Következmény
- A tulaj a jóváhagyó lapon nem látja többé a két képet, és a falusi alap hősök legalább 7 kép között oszlanak meg.
- Tengerparti stock-tájképből 2 használható maradt (az ADR-0533 / ADR-0534 jelölései után), több kell a `stock-build` névlistájába.
