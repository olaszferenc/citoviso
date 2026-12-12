# Booking-értékelés a Google mellett — „Vendégek véleménye” kártya (jóváhagyott terv, C változat)

**Jóváhagyva:** 2026-12-12, a tulaj döntése (§2b terv-kapu), a koordináló sessionön keresztül: „Oké, mehet” a **C** változatra.
A tulaj ötlete (2026-12-10): „Ha valaki fent van bookingon miért nem mutatjuk az értékelést?”
**Vázlat:** `terv.html` — a Zója Apartmanház (Nagykanizsa) valódi terve. A felső sávban A/B/C és Mobil/Asztali váltó van; **a C köt**, az A-t és a B-t elvetettük.

## Mit KÖT ez a terv (nem stílus-javaslat)

1. **Egy kártya.** A Booking-pontszám ugyanabba a „Vendégek véleménye” kártyába kerül, ahol a Google-szám áll
   (`reviews-pending` modul). Nem kap külön szekciót, és nem kerül a lap más pontjára.
2. **A több értékelés a fő szám.** Az a forrás lesz a fő szám, amelyiknek több értékelése van.
   - A fő szám alakja: Booking esetén „9,9 / 10”, Google esetén „5,0” + az őszinte csillagsor.
   - Alatta: „N vendég értékelte a Bookingon/Google-on · Vélemények a …-on ↗” (link).
   - Alatta a másik forrás kis linkes címke (pill): forrás-felirat, szám (Google: „★”, Booking: „/ 10”), „· N értékelés”, ↗.
   - Egyenlő darabszámnál a Google a fő szám, mert az a meglévő viselkedés.
3. **Csak igazolt egyezés.** Booking-szám CSAK akkor jelenik meg, ha a forrása bizonyítottan ugyanerről a szállásról szól:
   - a lead tárolt Booking-URL-je (`raw.portalPresence.booking`, csak `high` / `medium` sáv, az `ambiguous` soha);
   - a név és a település egyezik.
   Bukott egyezésnél nincs Booking-szám, és erről a lap semmit nem mond.
4. **Linkek.** Mindkét link új lapon nyílik, `rel="noopener nofollow"`. A Google-link a meglévő (`src/reviews/reviewsUrl.ts`).
5. **Csak szám, minősítés nélkül.** Nincs „Kiváló”, „Fantasztikus” vagy más szöveges minősítés, csak a szám és a darabszám (§B.17).
   A Booking 10-es skálája nem alakul át csillaggá.
6. **Ha nincs Booking-szám,** a kártya pontosan a mai Google-kártya marad (a renderelés bájtra változatlan).
   **Ha nincs Google-szám, de van Booking-szám,** a Booking a fő szám, címke nélkül.
7. **i18n és tokenek.** Minden felirat `T(d, "…")`, a színek a `--cit-*` téma-tokenekből jönnek. Emoji nincs, a ↗ inline SVG.

## Adatforrás — NYITOTT (tulaj-döntés, ADR-XXXX)

A Booking-oldalt NEM olvassuk: a booking.com `challenge_protected` (ADR-0298, `src/scraper/sources/portals/registry.ts`), a tilalom áll
(koordinátor, 2026-12-12). A keresőtalálatos út nem hozza a pontszámot (mérve 2026-12-12, ADR-XXXX). Amíg a tulaj a forrásról nem dönt
(Booking partner-/affiliate-feed, vagy az ADR-0298 feloldása), semmi nem írja a `raw.bookingRating`-et, és minden lap pontosan a régi.
A megjelenítés, a kapu (`src/scraper/bookingRating.ts` → `bookingRatingForSite`) és a frissítő-bélyeg (`MOCK_BOOKING_RATING_STALE_SQL`) kész, és vár.

## Őrök
- `scripts/booking-rating-check.mts` — a C változat mind a 21 sablonon (fő szám, címke, linkek egyszer, küszöb, változatlan kártya Booking nélkül); `--self-test` = piros kontroll.
- `scripts/rating-once-check.mts` — a Google-vélemény link egyszer a lapon (Booking-szám mellett is).
- `scripts/chain-supply-check.mts` „Booking-pontszám szabály a láncban”.
