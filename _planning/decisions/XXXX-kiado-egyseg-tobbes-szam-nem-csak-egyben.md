## ADR-XXXX — „Csak egyben kiadó” csak egyetlen kiadó egységen; nem-egység kártyán nincs Foglalás (2026-12-06)

**Dátum:** 2026-12-06 · **Státusz:** elfogadva (megvalósítva, élesítés a koordinátoré) · **Döntött:** a minőség-koordinátor
(citbc687ce9) briefje a QA vak benchmark alapján; a terület eredeti gazdája a cit36a0a5b8 · **Kiegészíti:** ADR-0553
(helyiségek adat nélkül, csak egyben), ADR-0257 (csak-egyben modell), ADR-0338/0404 (minta a forrásból), CLAUDE.md §2c.
**Önteszt:** `scripts/egyben-kiado-check.mts`.

### Mi volt a baj
- QA vak benchmark, `rooms.bookable`: 55 hibás ítélet reggel, este 13 a 115-ből.
  - Horvát „Apartmani …”, „Studio Apartments …”, „Apartments …” lapokon „Cijeli smještaj — samo u cijelosti” állt,
    pedig a név többes számú, és a forrás is többes számban ír („naši apartmani”, „u apartmanima”).
  - Pásti Pincék: a forrás 2 lakást ír. PK Szálló, Badacsony Camping: szálló és kemping nem „csak egyben kiadó”.
  - A parallax „Kiemelt” sorainál (Saját parkoló, Napozóterasz …) minden kártya alatt Foglalás gomb állt.
- Ok: az egységfajta-olvasó (`unitKindOf`) csak magyar szavakat ismert. Ha a forrás nem nevez egységfajtát, a mock
  egyetlen, csak egyben kiadó szállást mutat (ADR-0553), így minden nem magyar többegységes szállás ide esett.
- Élesen mérve, csak olvasva (12-06 este): a tulaj lapján 78 ajánlatból 32 sértette (34 terv csak-egyben sáv
  többegységes szálláson, 16 terv Foglalás jellemző-kártyán); a sorban 216 sorból 81.

### Döntés
1. **„Csak egyben kiadó” CSAK egyetlen kiadó egységen.** Nem az, ha:
   - (a) a név több egységet nevez (Apartmani, Apartments, Apartmanok, Apartmanház, Studios, Rooms, Sobe, Vendégházak,
     Ferienwohnungen, Appartamenti, Apartmaji …);
   - (b) a forrás több egységet számol vagy többes számban ír róluk („2 lakás”, „3 apartmana”, „naši apartmani”,
     „our apartments”, „tri dvokrevetne sobe” …);
   - (c) a típus szobát ad ki (szálló, panzió, hotel, hostel, pansion, fogadó, motel …) vagy kemping / tábor.
   - Ilyenkor a meglévő többegységes bemutatás jön (egység-kártya: Apartmanok / Szobák / Szobák és apartmanok, kempingnél
     „Szálláslehetőség”), nem a csak-egyben sáv.
   - Egy döntés, egy helyen: `sampleFromSource.sampleUnitKindOf` (nyelvenkénti lexikon). Ezt hívja a generátor és a kapu.
   - Egyes szám (Villa, Kuća, Vendégház, „Apartman Mia”) semmit nem állít: marad a helyiségek + csak egyben út.
   - A forrás saját „csak egyben” szava többes név mellett is „egyben” marad (a forrás szava erősebb a névnél).
   - A „kemping” szó a leírásban nem típus (a környék lehet), csak a névben.
2. **Nem-egység kártyán nincs Foglalás és nincs ár.** Helyiség-, szolgáltatás- és kiemelt-jellemző kártyán nincs foglalás.
   Foglalás csak kiadó egységen vagy az egészen lehet. A parallax „Kiemelt” soraiból a gomb kikerült.
3. **Kapu + tárolt tervek** (`mockRenderGate.wholeOnlySeveralWhy`, `featureBookingWhy`, `PAGE_TEXT_RULE` 4):
   - mindkettő oldal-szöveg lelet, a gyorsítótár előtt fut, így a tárolt pass-okat és a tulaj lapján állókat is eléri;
   - a lánc szöveg-lépése (`chainSupply.retryFailedPlan`) egyszer újrarendereli a tervet, a minta-jeleket a forrásból
     újraszámolva (`generateEngine.resampledSiteData`);
   - ha csak ilyen lelete volt, a tulaj Mehet-je az új fájlra száll (`inputs.unitsSwap` → `refreshMock`, mint a molinó-cserénél).

### Mérés
- Utána, ugyanazon a 130 élesi terven az új kóddal renderelve: 0 csak-egyben sáv többegységes szálláson, 0 Foglalás
  jellemző-kártyán.
- Vak minta, 26 új élesi lead (HU+HR; apartmanház, villa, szálló, kemping), 390px + asztali: 23 jó, 3 gyenge, 0 rossz.
  - A gyenge: kempingnél a kártya „Szálláslehetőség”, de a sablonok szekciócíme beégetve „Szobák”.

### Visszafordíthatóság
🔄 Render-idejű szabály és kapu-lelet. Élő (tenant) oldalt nem érint, csak a mock fázist.
