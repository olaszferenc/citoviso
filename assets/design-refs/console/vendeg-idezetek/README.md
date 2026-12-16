# Vendég-idézetek a „Vendégek véleménye” kártyában (jóváhagyott terv, 3. kör)

**Jóváhagyva:** 2026-12-14, a tulaj döntése (§2b terv-kapu), a koordináló sessionön keresztül. A 3. kör a terv:
B (lapozós sor) + az 1-es Kártya kiemelés, vegyes forrás, forrás-váltó.
A tulaj: „lapozóst kértem … és kártya legyen … mi van ha van booking/airbnb és google is”, majd:
„addig ne terheljünk valós adattal és annak beszerzésével semmit amíg nem lesz előfizető… legyen minta aztán kész”.
**Vázlat:** `terv.html` (a Három Huszár Apartments terve 3 sablonon; váltó: csak Google / Google + Booking / mindhárom, Mobil/Asztali, üres eset).
A vázlatban minden idézet MINTA, ugyanazokkal a minta-szövegekkel, amiket a motor renderel.

## Mit KÖT ez a terv (nem stílus-javaslat)

1. **⛔ A megkeresés tervén MINTA — kivéve a tárolt Booking- és Airbnb-véleményeket** (tulaj 12-16, ADR-0614 6. pont: ha
   az oldal-olvasó az igazolt hirdetésről eltárolta őket, a terven szó szerint, Minta-jel nélkül, elöl állnak, a kártya
   alakja ugyanaz, mint az előfizetőnél). A Google-kártya a terven mindig minta. A többi idézet-kártya minta-idézet:
   - a „Minta” címkét viseli, szaggatott keretű, és a sor alatt jegyzet áll („Minta — az éles oldalon itt a szállás
     valódi vendég-véleményei állnak…”);
   - a szöveg általános, egyetlen szállásról sem szól, és nem a szállás valódi véleménye;
   - a tervhez külön semmit nem olvasunk be: a Booking / Airbnb szöveg a meglévő oldal-olvasásból jön, Google-szöveg soha;
   - csak annak a forrásnak van minta-kártyája, amelynek a száma a kártyán áll (Google, Booking, Airbnb).
2. **Valódi idézet CSAK az előfizető élő oldalán** (ADR-0614, az ADR-0106 tilalmát erre feloldja):
   - Google: a tárolt `lead.raw.guestReviews`, 30 napos frissességgel. A régebbi készlet nem jelenik meg; az óránkénti
     `booking-maintenance` a lejárat előtt újraolvassa, és az oldalt újrarendereli.
   - Booking / Airbnb: a tárolt `lead.raw.bookingReviews` / `airbnbReviews`, ha az olvasó hozza; csak igazolt, friss
     pontszám-olvasás mellett.
   - Szó szerint; rövidítés csak „[…]” jellel. Idegen nyelvű idézet eredeti nyelven; fordítást csak Bábel adhat.
3. **Egy kártya, kiemelve.** Az idézetek a meglévő `reviews-pending` kártyába kerülnek a pontszám alá (nem külön szekció).
   Idézettel a kártya saját, akcent-árnyalatú hátteret, 5 px-es akcent felső csíkot és árnyékot kap (`.cit-rvc--quotes`).
   A pontszám-rész a jóváhagyott `booking-ertekeles` C változat, változatlanul.
4. **Lapozós sor.** Mobilon ~86%-os kártyák, ujjal lapozható (scroll-snap), alatta pöttyök. Asztalon (`@container` ≥ 720 px)
   2¼ kártya látszik, nyilakkal. JS nélkül a sor kézzel görgethető.
5. **Minden kártyán:**
   - a forrás jele (Google G, Booking B., Airbnb A — a forrás saját színében) és címkéje („Google-vendég” …);
   - a vélemény SAJÁT pontszáma a forrás skáláján (★ x / 5, illetve x / 10);
   - keresztnév · hónap (a megjelenített név első szava; a mintán „Vendég”);
   - „Teljes vélemény a …-on ↗” a forrás vélemény-oldalára, új lapon, `rel="noopener nofollow"`; a Booking-link a mobil
     vélemény-horgonyt is viszi.
6. **Válogatás:**
   - csak pozitív: ≥ 4/5, illetve ≥ 8/10; pontszám nélküli vélemény soha;
   - forrásonként legfeljebb 2, egyetlen forrásnál legfeljebb 3, összesen legfeljebb 6;
   - forráson belül a legfrissebb elöl; a források váltakoznak, a legfrissebb idézetű forrás kezd.
7. **Nincs idézet → nincs sor és nincs kiemelés:** a kártya pontosan a régi.
8. **Márkaszínek:** a forrásjelek színei token-kivételek (`src/engine/sourceMarks.ts`, `design-token-lint` ALLOW). Minden
   más szín a `--cit-*` tokenekből jön; minden felirat `T(d, "…")`.

## Kód és őrök
- `src/engine/guestQuotes.ts` — válogató, rövidítés, minta-készlet; `src/engine/moduleSections.ts` `guestQuoteRow`.
- `src/reviews/guestQuotes.ts` — az előfizetői oldal adatai (`guestQuotesForSite`) és a 30 napos frissítés (`maintainGuestQuotes`).
- `scripts/guest-quotes-check.mts` — mind a 21 sablonon: a mock nem mutat valódi szöveget, a minta jelölt, 3 / 4 kártya váltakozva, linkek; az élő lap szó szerint; a 30 napos szabály; `--self-test` = piros kontroll.
- `scripts/rating-once-check.mts`, `scripts/booking-rating-check.mts` — az idézet-kártya linkje a szöveg forrása, nem a pontszám ismétlése: ezek a pontszám linkjeit számolják.
