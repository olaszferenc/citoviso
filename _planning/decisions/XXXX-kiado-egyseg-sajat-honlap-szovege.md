## ADR-XXXX — Kiadó egység: a saját honlap szövege is dönt (ADR-0584 kiegészítése) (2026-12-07)

**Dátum:** 2026-12-07 · **Státusz:** elfogadva (megvalósítva; élesítés a Terv-és-kép koordinátoré, tulaj-engedéllyel) ·
**Döntött:** a Terv-és-kép koordinátor (cite6addd91-17), a minőség-koordinátor (citbc687ce9) tudtával · **Kiegészíti:**
ADR-0584, CLAUDE.md §2c. **Önteszt:** `scripts/egyben-kiado-check.mts` ⑨.

### Mi volt a baj
- „Csak egyben kiadó / samo u cijelosti” állt az Apartment Bakarić és a Hajós Ház tervén. A saját honlapjuk több lakást ír
  („Dva apartmana … Oba apartmana”, „Két apartman”), de a név egyes számú vagy semleges, a portál-leírás nem szól az
  egységekről, a saját oldalt pedig a képolvasó csak fotóként tárolta, vagy sosem olvasta.
- Élesen mérve, csak olvasva (12-07): a várakozó, saját honlapos tervek közül 971 mutatott csak-egyben sávot, ebből 134 a
  tulaj lapján.

### Döntés
1. A lánc időzítője (`chain-supply` → `ownSiteUnitStep`) a várakozó terv leadjének SAJÁT honlapját egyszer elolvassa, és az
   egység-szöveget a `raw.ownSiteUnits`-ba írja (`unitText.ownUnitTextOf`). A képolvasó saját-oldal profilja is megkapja
   (`unitText`).
2. Csak a lead saját oldala adhat szöveget: a domain a lead nem helynévi, nem köznévi márkaszavát viseli (nem csak az
   útvonal, nem egy szállás- vagy hotelhálózat aldomainje), nem turista-portál, nem gyűjtő (legalább 3 más szállásnév), nem
   ügynökség (egy sorban 3 különböző szállásfajta), nem más szállás szövege, és a lead nem egy számozott egység
   („LIZO 1”, „Vendégház 2.”, „Villa Hedera XVI”). A `<head>`, a lábléc és az ajánlatkérő sablonszöveg kimarad.
3. A saját oldal szövege megjelölve (`OWN_PAGE_MARK`) CSAK a lakás-többest táplálja: megszámolt lakás („két apartman”,
   „4 apartmana”), „mindkét / oba / both / beide”, számozott fejléc („Apartman 1”, „Apartman 2:”), birtokos többes
   („apartmanjaink”, „naši apartmani”, „unsere Appartements”). A menü magában és a saját oldal bármely szoba-olvasata NEM
   dönt (vak mérés: egy villa „Apartments” szakasza és a hálószobák adták a rosszak felét).
4. Az egész ház egyben foglalása erősebb a megszámolt többesnél (HU/HR/DE/EN: „kizárólagosan foglalható”, „Cijela kuća samo
   za Vas”, „nisu dijeljeni s drugim gostima”, „nur als Ganzes buchbar”): a sáv marad, a szoba- vagy lakásszám a leírásé.
   Az egy házat leíró forrás (nyaraló / privát / teljes vendégház, holiday home, kuća za odmor) a szoba-prózát és a
   szobaszámot is a ház szobáinak olvassa.
5. Hamis többes: a „2 hálószoba”, „dvije spavaće sobe”, „Apartman ima 2 sobe”, „Apartman 2+2”, „Soba 1, Soba 2” egy
   lakáson belül nem két egység; a név száma („Petőfi 35”, „Royal 27 apartman Keszthely”) nem darabszám.
6. A render-kapu (`PAGE_TEXT_RULE` 6) a tárolt terveket is méri; a lánc újrarenderel, a tulaj Mehet-je megmarad (unitsSwap).

### Igazolás (§2c, vak)
16 egymást követő, mindig új minta (~3 900 HU/HR lead; DE ország a DB-ben nincs, a német nyelvű oldalak HR-leadeken). Az
utolsó, új 300-as minta: 94 olvasható saját oldal, 15 sávváltás → 12 jó, 2 gyenge, 1 rossz (portfólió testvérlakása,
„happy home WOW”). Laphatás (becslés): a 971 csak-egyben tervből ~8–12% kap egység-kártyát; terv nem esik ki.

### Nyitva (következő kör, szabályként)
- Portfólió közös márkával: a lead a tulaj több lakásának egyike, és a domain a közös márkát viseli (happyhomebudapest.com,
  mineralapartman.hu „Smaragd”, hedera-estate.com).
- Marketing-többes egylakásos oldalon („apartmanjaink” egyetlen lakásra).
