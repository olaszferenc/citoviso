## ADR-0559 — A „C” portálos levél a kísérlet-motorban (body_style `kereses`), és a portál-jelölés a jóváhagyó lapon

**Dátum:** 2026-12-03 · **Döntött:** a tulaj („A C levél jó.”; a Cornell-mondat marad; „Legutóbbi ügyfelünk … 8 vendég” bekerül; garancia-mondat a végére; „azt is kérem, hogy a megkeresés jóváhagyási felületen legyen jelölve, hogy adott lead portálos-e”) · **Épít rá:** ADR-0556 (a „név + település” találati sorrend mérése, `serpPortalAhead`), ADR-0538 (portál-jelenlét), ADR-0462 (kísérlet-motor)

### Helyzet
A hideg levél (a tulaj levele) minden leadnek ugyanazt a Cornell-bekezdést mondja: „a vendégek többsége a Bookingon talál rá … aztán megkeresi a saját honlapját”. A mért leadeknél ennél konkrétabbat is tudunk: a lead nevére és településére a Google-ben ma a portál áll elöl.

### Döntés
1. **Új kísérlet-változat:** `body_style` = `kereses` (seed: `migrations/0177_outreach_variant_kereses.sql`, bekapcsolva). A tulaj levele, csak a második bekezdés más (`experimentCopy.searchParagraph`):
   „Kipróbáltam: ha ma valaki beírja a Google-be, hogy „{a mért keresés}”, az első találat a {portál}. Aki onnan foglal, annak a foglalása után Ön jutalékot fizet. Pedig a vendégek nagy része pont így keres: a {portálon} kiválasztja a szállást, aztán a nevére rákeresve a saját oldalát keresi. {Cornell-mondat a linkkel, változatlanul} {szám-mondat} A saját honlappal erre a keresésre az Ön oldala is megjelenik, és aki ott foglal, az után nincs jutalék. {garancia-mondat}”
   A 2–3. helyen: „az első találatok között a {portál} áll”. A keresés szövege a MÉRT lekérdezés (`serp.query`), nem utólag összerakott név.
2. **Ki kapja:** csak az a lead, akinek a mért találati oldala (`raw.portalSearch.serp`) Google-motoros, nagy portált mutat az első háromban, és a saját oldala nem előzi meg (`serpPortalAhead`). Minden más lead a mai levelet kapja. A változat a kísérlet-motor rendes osztásában fut, a mérőszám a meglévő (kattintás).
3. **Szám-mondat** („Legutóbbi ügyfelünk honlapján az első hónapban {n} vendég küldött foglalási kérést.”): MÉRT, nem beégetett (`searchProof.latestClientFirstMonthGuests`). A legutóbb élesedett, legalább 30 napja élő, előfizetéses (nem próba, nem teszt) site első 30 napja: `booking_request` + `site_guest_contact` (kind `enquiry`). 3 alatt a mondat kimarad. Régebbi ügyfél nagyobb számát nem használjuk. Név soha.
4. **Garancia-mondat:** csak ha az ország `guarantee_months > 0` és `guarantee_free_months > 0` (a garancia-szál mezői). A mezők nélküli adatbázison a mondat kimarad.
5. **Fordítás:** minden mondat külön `T()`-literál, portálonként és helyenként (a ragok miatt). Külföldi levél csak teljes fordítással kapja a változatot (a meglévő `inLang` szabály), különben a kontrollt.
6. **Kapuk:** a §C-kapu a kész levelet változatlanul ítéli, FLAG esetén kontroll-levél megy. A HTML csak azt mutatja, ami a kapuzott szövegben van (§I).
7. **Portál-jelölés a jóváhagyó lapon** (`/jovahagyas`): a listában a portál neve jelvényként, a kiválasztott lead fejlécében kattintható jelvény: „Portálon: Booking · biztos / erős jel / közepes jel” (a portál-URL nyílik). Ha van Google-mérés, mellette: „Google: a Booking az 1. találat”. A `weak` jel nem jelenik meg „portálos”-ként, mert lehet egy azonos nevű másik szállás is.

### Visszafordíthatóság
🔄 A változat a Riport › Kísérletek alatt kikapcsolható, és a kísérlet-őr is leállítja, ha rosszul teljesít. A jelvény tisztán megjelenítés.

### Elvetett
- Beégetett „8 vendég”: elavulna, és nem lenne igaz.
- Brave-találatból sorrend: a Brave saját index, ezért nem állíthatjuk róla, hogy „a Google-ben”.

### Ellenőrzés
`scripts/kereses-letter-check.mts` (pre-commit): jogosultság (Brave → nem, 4. hely → nem, saját oldal előzi → nem), a bekezdés pontos szövege mindhárom portálra 1. és 2–3. helyen, szám < 3 → kimarad, garancia 0 → kimarad, csak a p2 más, §C PASS, §I, valamint a portál-jelvény szabályai.
