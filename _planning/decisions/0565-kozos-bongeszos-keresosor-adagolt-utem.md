## ADR-0565 — Közös böngészős keresősor: adagolt ütem, visszalépés tiltásra, prioritás

**Dátum:** 2026-12-04 · **Döntött:** a koordinátor (`citbc5ac2c7`) briefje (`~/rc-briefs/kereso-sor-adagolas-20261204.md`) · **Kód:** `citbb04b4e4` · **Kapcsolódik:** ADR-0463 (böngészős kereső), ADR-0538 (portál-felmérés), ADR-0563 (Google-helyezés heti mérése)

### Eset
A kulcs nélküli böngészős keresés (Startpage = Google-találat) egyetlen IP jóindulata. Élesen mérve 2026-12-03/04:
- a portál-felmérés (`portal-presence-search.mts --engine google`) kb. 250 keresés után bot-ellenőrzést kapott;
- utána 70 percenként 150-es körökben futott; a körök hozama 136, 148, 5, 6, 0, 0 volt, az IP egyre jobban tiltva;
- ugyanez vitte el az ügyfelek heti helyezés-mérését: az első éles futás „timeout” miatt nem mért.
Az ok: minden folyamatnak saját 3 mp-es szünete és saját 1 órás hűtése volt, a teljes terhelést senki nem látta.

### Döntés
- **Minden böngészős keresés egy közös soron megy át** (`src/scraper/sources/webSearchBrowser.ts` → `searchQueueDb.ts`). A sor állapota egy DB-sorban él (`search_queue_state`, 0179), minden döntés sor-zár alatt (`FOR UPDATE`) születik, így minden folyamat ugyanazt a keretet látja. Hiba esetén ZÁRTAN bukik: ha az állapot nem olvasható, nincs keresés.
- **Ütem:** legfeljebb N keresés óránként, egyenletesen (két keresés között ≥ 3600/N mp). Induló érték 20/óra, padló 2, plafon 40.
- **Visszalépés:** bot-ellenőrzés vagy időtúllépés → mindenki szünetel 1 óra → 3 óra → 12 óra (szintenként), az ütem a felére csökken. A szünet alatt beérkező, még futó keresés tiltása nem léptet tovább.
- **Visszanövés:** 24 óra tiltás nélkül → az ütem negyedével nő (a plafonig), a szint egyet csökken.
- **Prioritás:** várakozó magasabb osztályú hívó mellett az alacsonyabb nem kap helyet. Sorrend: ügyfelek heti helyezés-mérése (`rank`) → minden más hívó (`normal`, a webSearch böngészős tartaléka) → portál-felmérés (`portal`, csak a maradékból, a kiküldési sorban állók elöl).
- **A portál-felmérés folyamatos szolgáltatás:** `citoviso-portal-search.timer` (prod), óránként; egy futás legfeljebb 50 percig keres, amennyit a sor enged. Ha a sor szünetel, kilép, és a következő óra folytatja. A „8 üres → megállok” szabály megszűnt (a tiltást a sor ismeri fel, az üres lap valódi üres lap).
- **Mérés és riasztás:** óránkénti összesítő (keresés, találat, üres, tiltás, hiba, ütem) a naplóba és a `search_queue_hour` táblába. 48 óra találat nélkül → EGY ház-riasztás az adott száraz időszakra.
- **Kapu:** `scripts/search-queue-check.mts` (`--self-test`: ál-óra, valódi keresés nélkül), bekötve a pre-commitba, land-blokkoló. Állapot: `--status`, kézi ütem: `--set-rate N`.

### Miért nem más
- Fizetős kereső-API: tilos (a tulaj szabálya).
- Folyamatonkénti korlát: pont ez bukott meg — két folyamat két keretet használt.
- Több IP / proxy: nincs rá keret, és a tiltást csak eltolná.

### Következmény
- A rank-check egy keresésre akár 40 percet is várhat (a padlón 30 percenként van hely), ezért a service `TimeoutStartSec` 6 óra.
- Élesítés és timer-indítás: a koordinátor viszi, a tulaj engedélyével (CLAUDE.md §0).
