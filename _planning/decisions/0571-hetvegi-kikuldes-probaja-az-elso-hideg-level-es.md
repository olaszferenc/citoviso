## ADR-0571 — Hétvégi kiküldés próbája (az első hideg levél) és a nem nyitóknak szóló levél országonként 50, egyenletesen

**Dátum:** 2026-12-05 · **Döntéshozó:** tulaj (a koordinátor cit96bd8170 közvetítésével) · **Gazda:** cit2fe66e73 (⚙ kiküldés) · **Épít:** ADR-0334 (mock-ablak), ADR-0442 (nem-nyitó levél), ADR-0456 (ország-réteg)

### Kontextus
- A tulaj döntése (12-05): „hétvégi kiküldés próbája, ugyanakkora adaggal, mint hétköznap (HU 100 + HR 50/nap), hogy összevethető legyen”;
  ünnepnap továbbra is zárva; a nem nyitóknak szóló levél és a viselkedés-üzenet ablakát ne érintse. Két hétvége után összevetjük.
- A tulaj döntése (12-05, szó szerint): „Mindenképp kapcsold vissza országonként 50.” — a nem-nyitó levél (ADR-0442). Élesen előtte:
  HU kikapcsolva (keret 0), HR bekapcsolva, keret 1; a globális 5 levél / óra a hétköznapi 8–17-es ablakban napi ~45-öt engedett az összes országra.

### Döntés
1. **Hétvégi napok a sor hétnap-maszkjából.** A hideg első levél napjai az ország során élnek (`send_weekdays`, 0155; a konzol Országok › Kiküldés
   fülén kapcsolható). A 0182 a HU és a HR sort hétfő–vasárnapra bővíti (csak az érintetlen hétfő–pénteki sort). Az óra és a napi keret ugyanaz, az
   ünnepnap-kapcsoló és a sor ünnepnap-listája változatlan. Kódba égetett dátum nincs.
2. **A követő levelek hétköznapon maradnak.** A nem-nyitó levél és a próba-üzenetek ablaka (`leadClock.mockWindowBlocksIn`) a sor maszkjából csak a
   hétfő–péntek biteket olvassa (`weekdaysOnlyOf`); a viselkedés-üzenet eleve hétköznapi.
3. **Mérés jelölő oszlop nélkül.** A levél napja (hétvége / hétköznap) a `prospect.email_sent_at`-ból és a lead országának zónájából számolódik
   (`weekendTrial.sendDayKind`); a `scripts/weekend-trial-report.mts` a két adag nyitását, link-nyitását, válaszát és próbáját mutatja egymás mellett,
   levelenként 7 napos ablakkal, csak az érett leveleken. Alapsor (élesen, 12-05): HU hétköznap 2172 levél, ebből 1759 érett — nyitás 5,0 %, link 15,0 %,
   válasz 2,4 %, próba 0,1 %.
4. **Nem-nyitó levél: országonként 50, egyenletesen.** A 0183 minden aktív kiküldési országban (Indulás megnyomva, nincs szünet) bekapcsolja,
   keret 50. Az óránkénti kör országonként a nap maradékát osztja el az ablak hátralévő köreire (`nonOpenerTickShare`; 8–17 → 9 kör, 6/6/6/6/6/5/5/5/5),
   nem egy órában kilőve.

### Visszafordíthatóság
🔄 Mindkettő a konzol Kiküldés fülén visszakapcsolható (a napok és a nem-nyitó kapcsoló / keret), kódváltozás nélkül.

### Elvetett alternatíva
- Külön app_setting a hétvégére: a napok már országonként élnek a soron; egy második kapcsoló két igazságot adna.
- A konzolon kézzel bekapcsolni a hétvégét: ugyanez a maszk nyitotta volna a nem-nyitó levelet és a próba-üzeneteket is hétvégén.
- Jelölő oszlop / kísérlet-változat a hétvégi sorokra: a küldés napja visszamenőleg is kiszámolható, és a hétköznapi alapsor így a mostani adat.

**Státusz:** elfogadva (tulaj 12-05); két hétvége után összevetés.
