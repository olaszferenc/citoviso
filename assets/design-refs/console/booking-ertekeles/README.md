# Booking- és Airbnb-értékelés a Google mellett — „Vendégek véleménye” kártya (jóváhagyott terv, C változat + Airbnb B)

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

## Airbnb harmadik forrásként — JÓVÁHAGYVA (tulaj 2026-12-14, B változat)

**Vázlat:** `airbnb-terv.html` — a Kardos Villa (Szigliget) valódi adataival (Google 4,7/3 · Booking 9,1/41 · Airbnb 4,9/19).
A felső sávban A/B, „Fő szám” és Mobil/Asztali váltó; **a B köt**, az A-t elvetettük. Döntés: a koordinátoron át, „Airbnb-pontszám: B (csillaggal)”.

Mit KÖT (a fenti 1–7. pont mellé):

8. **A fő szám a legtöbb értékelésű forrás** a háromból (Google, Booking, Airbnb). Egyenlőségnél az előbbi marad elöl:
   Google, aztán Booking, aztán Airbnb.
9. **Az Airbnb csillaggal.** Fő számként: „Airbnb” felirat, „4,9” + az őszinte csillagsor (ugyanaz a csillagszabály, mint a
   Google-é), alatta „N vendég értékelte az Airbnb-n · Vélemények az Airbnb-n ↗”. Címkeként: „Airbnb  4,9 ★ · N értékelés ↗”.
10. **Két címke egy sorban.** Ha két kisebb forrás van, a két címke egymás mellett áll, telefonon tördelődik
    (`.cit-rvc__pills`). Egy címke a régi helyén marad, ezért kétforrású kártyánál a renderelés bájtra változatlan.
11. **Csak igazolt egyezés, ugyanúgy.** Airbnb-szám csak a lead saját tárolt Airbnb-hirdetéséből, igazolt azonossággal
    (`airbnbRatingForSite`); a mockon ugyanaz a küszöb, mint a Google-é (`mockRatingShown`: 4,0 / 5 és a darabszám-alsó határ).
12. **A link a véleményekre nyílik:** `https://www.airbnb.com/rooms/<id>/reviews`, új lapon, `rel="noopener nofollow"`.

## Őrök
- `scripts/booking-rating-check.mts` — a C változat és az Airbnb B mind a 21 sablonon (Airbnb fő szám csillaggal, Airbnb-címke, két címke egy sorban, Airbnb-link egyszer, küszöb) (fő szám, címke, linkek egyszer, küszöb, változatlan kártya Booking nélkül, a link a vélemény-horgonyra mutat és viszi a mobil horgonyt); `--self-test` = piros kontroll.
- `scripts/portal-page-read-check.mts` — az olvasó: elemzés, azonosság, fal, képsorrend, a portál képtárhelye, vélemény-linkek.
- `scripts/rating-once-check.mts` — a Google-vélemény link egyszer a lapon (Booking-szám mellett is).
- `scripts/chain-supply-check.mts` „Booking-pontszám szabály a láncban”.
