## ADR-XXXX — A ma minden nyitókép-szabályon átmenő saját kép a település- / tárkép előtt, a tárolt terveken is (2026-12-07)

**Kérés:** minőség-koordinátor, 2026-12-07 (QA-ítélet bf48b136, Hotel Modo, Pula: tengeri naplemente nyit, a galériában saját étterem- és teraszképek).

**Diagnózis (élesen, csak olvasva):**
- Hotel Modo: mind a 6 saját kép 525–642 px széles, beltér (kint 0,14–0,31 / bent 0,65–0,78) vagy erkély (`nem nyitókép`), az egyiken vezeték. A CLIP-kiválóság-szonda −0,92…−2,25 (küszöb 0,38). A tárkép tehát jogosan nyit.
- 18 333 élő (várakozó vagy kiküldött) tervből 9342-t nyit település- vagy tárkép. Ezek közül 1774-nek van saját képe, és 93-nál átmegy egy saját kép a mai mércén és nézeteken. A mai éles kurálás ezekből 83-at saját képpel nyitna (10-nél kevés a saját kép, és az első 1200 px alatti, vagy a mérce alatt marad).
- Az ok: a lánc újrapróbája (chainSupply „town”) a render-kapun bukott nyitóképnél végleg településképre teszi a tervet (`TOWN_HERO_FALLBACK`, 63 terv). A frissítő a tárolt településképet sosem adja vissza, és a régebbi ítélettel kurált tervek is így maradnak.

**Döntés:**
1. A mérce a meglévő saját nyitókép-szabály: `photoCurate` mérce, nézetek és vonzerő; kevés saját képnél a `townHero.ownHeroKeepsOpening` (≥1200 px is). A tájképre tanult CLIP-kiválóság-szonda saját képre nem alkalmas: a jó saját képek is −0,9 és −2,9 között kapnak pontot.
2. `mockRefresh.markOwnHeroRestorePlans` (a diszpécser futtatja, legfeljebb 1 perc, 40 terv egy futásban) a várakozó és a kiküldött terveket nézi, amelyeket település- vagy alap-hős nyit, és van saját képük. Ha a mai kurálás első képe átmegy (`ownOpeningRestores`), és a kapu újrapróbája korábban nem vette ki, a terv újrarenderelődik:
   - a településkép a `deadPhotos`-ba kerül;
   - a `gateRetry` törlődik;
   - az `ownHeroRestore` jel miatt a tulaj Mehet-je átmegy az új fájlra (mint a molinó-cserénél);
   - kiküldött tervnél a frissítő bélyege törlődik, így ugyanazon a linken frissül.
3. Egy tervet állapotonként egyszer néz meg (`ownHeroRestoreKey` = verzió + a nyitó településkép). Ha a visszaadott saját kép újra bukik a kapun, a lánc egyszer még településképre válthat; körbe nem fut.
4. Napló: `sites/_outreach-shots/_own-hero-restore.jsonl`. Kapu: `scripts/own-hero-restore-check.mts` (land-blokkoló).

**Vak minta (26 nem látott nyitó saját kép, 10 HU + 16 HR):** 21 jó, 4 gyenge (sivár hátsókert, közeli nyugágy, erdei tűzrakó, terasz daruval), 1 rossz: egy belvárosi apartman nyitóképe a földszinti „CENTRAL ÉTTEREM” homlokzata. Az osztályozó ezt „erkély asztallal”-nak látja, a felirat-szonda 0,01-et ad rá. Új szabály jelöltje: idegen üzlet nagy felirata nem lehet saját nyitókép.
