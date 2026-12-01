## ADR-0530 — Új terv a lead saját adataival (egységszám a válaszból, saját képek a csatolmányból); elakadt Poe-javaslat jelzése

**Dátum:** 2026-12-01 · **Döntött:** tulaj (a Villamandala-válaszba írt ígéret: „Szívesen küldünk Önnek új tervet,
amelyben már mind az 5 apartman szerepel. Ezt elkészíthetjük mintaképekkel, de ha apartmanonként elküldi a saját
képeit, azokkal készítjük el, és úgy küldjük vissza.”), koordinátor brief `~/rc-briefs/poe-beragadt-javaslat-es-egysegszam-terv-20261201.md` ·
**Kapcsolódik:** ADR-0340 (Poe javaslat-jegyei), ADR-0338 (minta-egységek a forrásból), ADR-0528 (válasz minden postafiókból)

**Kontextus.** (1) A 11-30-i postafiók-újraolvasás régi válaszokat vett fel; a Villamandala 11-16-i kérdése a konzolon
„Javasolt válasz · készül — Poe dolgozik rajta (11.16. óta)” állapotban állt, a jegysor a beérkezés dátumát nézte (javítva
79b063ce), és semmi nem jelezte, hogy a javaslat nem jön. Mérve élesen (30 nap, 12-01): Poe a jegyre 1–2 perc alatt ad
javaslatot (p99 2,1 perc). (2) A mock legfeljebb a portálon talált egységeket mutatja (max. 8, kevés hálószoba-fotónál
egy kártyára esik össze); a lead által közölt egységszámnak és a válaszhoz csatolt képeinek nem volt útja a tervbe.

**Döntés.**
1. **Elakadt javaslat** (migráció 0170 `outreach_reply.suggestion_overdue_alerted_at`): ha a jegy ideje (beérkezés
   VAGY első begyűjtés, a későbbi) után `SUGGESTION_OVERDUE_MINUTES` (60) perccel sincs javaslat, a konzol „elakadt”
   / „Javaslat elakadt” címkét mutat (nem „készül”), a ház EGY riasztó levelet kap (válaszonként egyszer; elbukott
   levél a következő percben újra). A jegysor a legújabbat veszi előre (régi, megválaszolatlan jegyek nem foglalhatják
   el a 20 helyet). Óra: a gyűjtő percenkénti ingest-hívása.
2. **Egységszám a válaszból** (`src/replies/ownerUnits.ts`, szabály, nem AI): szám (számjegy vagy számnév, 12 nyelv)
   közvetlenül egység-főnév előtt (apartman/szoba és megfelelőik), legfeljebb két jelzővel; kapacitás („4 fős”),
   sorszám („5. apartman”), hálószoba-szám, két eltérő szám → semmi. Tartomány 2–20. Tárolás: `lead_owner_plan`
   (migráció 0171), forrás-idézettel (`evidence`). A régi válaszokat a kiküldő óra visszaolvassa (30 nap).
3. **Saját képek a csatolmányból**: a gyűjtő a válasz kép-csatolmányait (JPEG/PNG/WEBP/HEIC, logó-méret alatt nem)
   a `/api/replies/photos` végpontra küldi; a szerver normalizálja, a lead `uploads` mappájába teszi
   (`/uploads/<lead>/…`), `lead_owner_photo` (provenance: owner). Egységhez rendelés: fájlnév („Apartman 3.jpg”) vagy
   a levél egyetlen sorszáma („a 2. apartman képei”); a jelöletlenek sorban töltik a képtelen kártyákat, és a saját
   képek nyitják a lapot.
4. **Újrarenderelés ugyanazon a linken** (`src/generator/ownerPlan.ts`): a kiküldő `maintain` óra a lead KIKÜLDÖTT
   tervét (ennek hiányában a legújabbat) a tulaj-adattal rendereli újra (`SiteData.ownerUnits`: pontosan N számozott
   kártya, a saját kép a saját egységén, a többin mintakép; a portál szobalistája félreáll). Új generáláskor is érvényes.
   Hiba 5 próbáig újra, a konzolon „elakadt”.
5. **A link a válaszba**: Poe jegye és a konzol válasz-panelje („Új terv a lead adataival · 5 apartman · N saját kép ·
   elkészült · Megnyitás”) a lead meglévő linkjét mutatja. Kiküldés csak a tulaj jóváhagyásával (változatlan).

**Visszafordíthatóság:** 🔄 — a `lead_owner_plan` sor törlése után a következő újrarenderelés a régi tervet adja.
**Elvetett:** AI-kinyerés (költség, ellenőrizhetetlen); a válasz-panelbe kézi egységszám-mező (a tulaj kérése szerint a
gép csinálja); új link az új tervnek (a lead a meglévőt ismeri).
**Őr:** `scripts/owner-plan-check.mts` (① kinyerés 17 mondat, ② egység-hozzárendelés, ③–⑧), `scripts/reply-backtranslation-check.mts` ⑧.
