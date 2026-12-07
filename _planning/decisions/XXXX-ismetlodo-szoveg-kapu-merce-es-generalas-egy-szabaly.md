## ADR-XXXX — Ismétlődő szöveg: a kapu és a generálás egy mércével mér, a kimerült sor visszatér a sorba

**Dátum:** 2026-12-07 · **Döntő:** koordinátor (Terv-kép, cite6addd91-3d). Élesen 127 sor állt véglegesen tartva „az automata újrapróba kimerült: ismétlődő szöveg” okkal.

**Helyzet.** Élesből, csak olvasva mérve: a 127 sorból 97-nél az ismétlés az egyetlen lelet, 95 régi (kapu v18–22) render, címlépés-bélyeg nélkül. Modulpárok szerint:
- **H1 ↔ tagline (46 sor):** mindkettő ugyanazt az utcanevet mondja („Pihenés Budapesten, a Promontor utcában” ↔ „… nálunk a Promontor utcában szállhat meg”). Ez valódi ismétlés. A generálás (`withoutRepeatedLines`) az utcacímet tulajdonnévként kivette az összevetésből, a kapu nem, ezért a generálás átengedte, a kapu megbuktatta.
- **Lap ↔ program- vagy szobakártya (11 sor):** a kapu téved. A kártya nevet mond („Családi nap”), és a rövid kártyacím szavait a hosszú mondathoz mérve számolta: „Néhány nap, amikor nem a naptár diktál.” ↔ „Családi nap” 1,0 átfedést adott.
- **A többi pár** (rólunk ↔ szolgáltatás, rólunk ↔ USP …) régi render; a 12-02-i címlépés (`withUniqueSectionHeadings` + `repeatsText`) ma már kezeli, de a kimerült sor sosem kapott új renderet. A „nincs új út” ág a címlépés-újrarender előtt tért vissza.

**Döntés.**
1. **Egy mérce.** A generálás tulajdonnevei azonosak a kapuéval (a szállás neve és a település), utcacím nélkül (`render.ts withoutRepeatedLines`). Ami a kapunak ismétlés, azt a generálás már nem engedi ki.
2. **A kártya nevet mond, nem állítást.** A szoba-, egység- és programkártyák (`rooms` / `units` / `poi`) kimaradnak az ismétlés-szabályból. Két sor átfedése a rövidebb sor szavain számol: egy szó egyszer számít (`textOverlap.ts`).
3. **A tagline nem visszhangozza a lap címsorát.** Ha a végső lapon a tagline-t hordozó `<p>` egy h2/h3 címsort ismétel, lekerül a lapról. Ilyen a sablon saját „Így talál meg minket” címe is. A H1-hez a szabály nem nyúl (`withTaglineNotEchoingHeadings`, mindhárom sablonra).
4. **A kimerülés nem végállapot.** Az ismétlés-leletes bukott sor a „nincs új út” ág ELŐTT egyszer újrarenderelődik az új szabállyal (`HEADING_RULE_STAMP` = `2026-12-07-repeat-proper`, `chainSupply.retryFailedPlan`), és visszakerül a QA-sorba. A tulaj által jóváhagyott (Mehet) tervhez nem nyúl (`ownerKeepsLive`), a Mehet marad.
5. **A körvonalas „Részletek” gomb felirata az olvasható akcent-tónust kapja** (`--cit-accent-text`, `cit-modules.css .cit-modsec__roomcta--more`). A gomb felirata a lap alapján áll, nem az akcenten. A vak mintában világos akcent mellett 2,94:1 lett, és a kapu emiatt tartotta a lapot.
6. **`RENDER_GATE_VERSION` 29 → 30.** A tárolt ítéletek újramérődnek.

**Vak minta** (§2c): 30 eddig nem látott kimerült sor élesből (17 HU, 13 HR), a mai generátorral újrarenderelve és a v30 kapuval ítélve, emberi beavatkozás nélkül.
- Az első körben 30-ból 29-nél nem maradt ismétlés-lelet. A maradék egy valódi ismétlés volt: Kövirózsa, tagline ↔ „Így talál meg minket”. Erre jött a 3. pont.
- Végeredmény a lánc javító lépéseivel (kiemelt sor színe, fedőréteg) és az 5. ponttal: **30-ból 0 ismétlés-lelet.**
  - **18 terv átmegy és a tulaj lapjára kerül** (HU 8, HR 10). Ez a **jó**.
  - **12 terv gyenge.** Más szabály tartja őket: saját nyitókép a mérce alatt, nem szállás-kép, kevés kép, nincs nyitókép-fotó, tárkép koordináta nélkül. Ezek a lánc meglévő képcsere / település / sablon létráján mennek tovább, nem ismétlés miatt állnak.
  - **Rossz, ami a tulajhoz kerülne: 0.**
