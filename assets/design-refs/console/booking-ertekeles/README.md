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

## Adatforrás — ELDŐLT (tulaj 2026-12-14, ADR-0610)

A tulaj feloldotta a Booking-oldal olvasását: a `scripts/portal-page-read.mts` a lead SAJÁT tárolt Booking- (és Airbnb-)
hirdetését olvassa, igazolt azonossággal (tétel-kulcs + név + település), és a `raw.bookingRating`-et (és a `raw.airbnbRating`-et)
írja. Ugyanebből az olvasásból jönnek a szállás saját képei is.

**A link a véleményekre nyílik** (tulaj 12-14, élőben mérve mobilon és asztalin): a Booking asztali horgonya `#tab-reviews` (ez a
vélemény-panel), a mobil lapé `#reviews-block-mobile` (`data-cit-mobile-href` + kis szkript a kártyában). Az Airbnb-é `/rooms/<id>/reviews`.

**Az Airbnb-pontszám** még nem jelenik meg: harmadik forrásként megváltoztatná ezt a kártyát, ezért előbb mock megy a tulajnak a
koordinátoron át.

## Őrök
- `scripts/booking-rating-check.mts` — a C változat mind a 21 sablonon (fő szám, címke, linkek egyszer, küszöb, változatlan kártya Booking nélkül, a link a vélemény-horgonyra mutat és viszi a mobil horgonyt); `--self-test` = piros kontroll.
- `scripts/portal-page-read-check.mts` — az olvasó: elemzés, azonosság, fal, képsorrend, a portál képtárhelye, vélemény-linkek.
- `scripts/rating-once-check.mts` — a Google-vélemény link egyszer a lapon (Booking-szám mellett is).
- `scripts/chain-supply-check.mts` „Booking-pontszám szabály a láncban”.
