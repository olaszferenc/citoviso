## ADR-0607 — Booking-pontszám a Google mellett: a megjelenítés kész, a forrás nyitott (2026-12-12)

- **Státusz:** a megjelenítés elfogadva (tulaj, 2026-12-12: „Oké, mehet”, C változat). A forrás tulaj-döntésre vár (koordinátor viszi).
- **Érinti:** `src/engine/moduleSections.ts` (`reviewsPendingBlock`), `src/engine/recipe.ts` (`SiteData.bookingRating`), `src/engine/render.ts` (mock-küszöb), `src/scraper/bookingRating.ts` (új, kapu), `src/generator/generateEngine.ts` + `src/generator/mockRefresh.ts` (a lead mostani olvasása, `bookingRatingAt`), `src/outreach/mockPhotoGate.ts` (`MOCK_BOOKING_RATING_STALE_SQL`), `src/outreach/secondPlan.ts`, `scripts/booking-rating-check.mts` (új), `scripts/chain-supply-check.mts`
- **Terv:** `assets/design-refs/console/booking-ertekeles/` (README + `terv.html`)

### Háttér
A tulaj 12-10-i kérdése: „Ha valaki fent van bookingon miért nem mutatjuk az értékelést?” 12-12-én a C változatot hagyta jóvá. Ebben a „Vendégek véleménye” kártyában az a forrás a fő szám, amelyiknek több értékelése van, a másik kis linkes címke alatta.

### Döntés
1. **Megjelenítés (kész).** A C változat a `reviews-pending` kártyában.
   - A pontszám csak a lead saját, tárolt Booking-URL-jéhez tartozó olvasásból jöhet (`portalPresence.booking`, csak `high`/`medium` sáv), legfeljebb 90 napos olvasásból.
   - Mockon a Google-lal azonos küszöb érvényes: 10-es skálán 8,0, és legalább 3 értékelés.
   - A Google-vélemény link a lapon továbbra is egyszer áll. Booking-szám mellett a kártyán belül van, a külön gomb ilyenkor elmarad.
   - Ha a sablon a Google-számot maga írja ki (walk-through, gate-opening), a kártyában a Booking egyedül a fő szám.
   - Booking-szám nélkül a kártya bájtra a régi.
2. **Frissítés (kész).** Ha a lead a terv renderelése óta Booking-olvasást kapott, a tervet a frissítő út újrarendereli (`bookingRatingAt` bélyeg). Mindkét render a lead MOSTANI olvasását veszi, a tulaj Mehet-je marad.
3. **Forrás: NYITOTT.**
   - A Booking-oldalt nem olvassuk: a booking.com `challenge_protected`, az ADR-0298 tilalma áll (koordinátor, 2026-12-12). A brief a WAF-kihívást headless Chromiummal engedte volna át; ezt elvetettük.
   - A keresőtalálatos utat megmértük (2026-12-12, dev gép, közös Startpage-sor). Amikor a saját Booking-oldal volt a találat, 0/2 sorban volt pontszám. Ennek szerkezeti oka van: a Startpage-sor címet, URL-t és leírást ad, a Google értékelés-sorát nem. Pontszám csak a település-listaoldalak leírásában áll, ott a település átlaga, nem a szállásé.
   - A 4. keresésnél a Startpage tiltotta a dev IP-t (403). A közös sor szabályosan visszalépett: 1 óra szünet, 20 → 10/óra.
   - A tulaj elé megy: Booking partner/affiliate feed (jogtiszta), vagy az ADR-0298 feloldása. Addig semmi nem írja a `raw.bookingRating`-et.

### Visszafordíthatóság
🔄 Olcsó. Adat nélkül semmi nem változik a lapokon. A `bookingRatingForSite` egy kapu; ha null-t ad, minden a régi.

### Elvetett alternatíva
- **A Booking-oldal headless olvasása (WAF-kihívás átengedése):** az ADR-0298 tiltja, a jogtiszta út a partner-megállapodás.
- **Más kereső:** a Google captchát ad, a Bing mérgezett, a DDG és a Yahoo bot-ellenőrzést (webSearchBrowser.ts, 11-22 mérés).
