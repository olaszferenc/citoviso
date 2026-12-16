# Vendég-idézet a terven: Booking / Airbnb szó szerint (2026-12-16)

**Kérés (tulaj-döntés 12-16, a koordinátoron át):** a Booking- és az Airbnb-vélemények szövege a terven is jelenjen meg, ne csak az
előfizető oldalán. A Google a terven MINTA marad. Döntés: ADR-0614 6. pont.

## Mit csinál a kód
- `src/scraper/portalPageRead.ts`:
  - `parseBookingReviews`: a Booking saját „Nézze meg, mit imádtak a legjobban a vendégek” válogatása. Két oldal-változat
    van: a nagyobbikban a `featuredReviews` adat is benne van (pont, dátum, név, ország, nyelv, a pozitív szöveg), a
    kisebbikben csak a kártyák (név, zászló, szöveg). A kártya a hosszú szöveget kb. 250 karakternél „...”-tal vágja,
    ezt „[…]”-ra cseréljük.
  - `parseAirbnbReviews`: az oldal saját StaysPdpReviewsQuery válaszából a vendég EREDETI szövege; a `localizedReview`
    (gépi fordítás) soha nem kerül át.
  - `storedReviews`: csak igazolt azonosságú, nem egység-oldalról tárol; minden más esetben `[]` kerül a mezőbe.
  - `portalGuestQuotes`: a terv és az előfizetői oldal közös szabálya.
  - `readingDue`: a vélemény-mező nélküli, pontszámos olvasás egyszer újra esedékes.
- `scripts/portal-page-read.mts`:
  - Airbnb: ugyanabban a látogatásban a vélemény-részhez görget, és az oldal saját hívásának válaszát veszi át. Ha ez a
    hívás 403-at vagy 429-et kap, a futás leáll.
  - A mezők: `raw.bookingReviews` és `raw.airbnbReviews`.
- `src/engine/guestQuotes.ts` `planGuestQuotes`:
  - A valódi Booking- / Airbnb-idézetek állnak elöl.
  - Ha egy forrásnak nincs a szabálynak megfelelő valódi idézete, annak a mintája marad. A Google mindig minta.
  - A Booking pont nélküli válogatása csak 8/10 vagy jobb szállás-pont mellett kerül a sorba; a kártyán ilyenkor nincs saját pont.
- Az adat útja: `generateEngine` / `mockRefresh` → `SiteData.portalQuotes`.

## Vak mérés (új éles tervek, csak olvasva, a dev gépről, száraz futás)
- **1. minta** (38 terv, HU 33 / HR 5): az első kódváltozat 40 oldalból csak 4-nél hozott véleményt.
  - Ok: a Booking kisebbik oldal-változatában nincs `featuredReviews` adat, csak a kártyák.
  - Ok: az Airbnb-válasz a terhelt gépen (load ~42) 10 mp-nél tovább jött.
  - Javítás: a kártya-olvasás és hosszabb várakozás az Airbnb-válaszra.
- **2. minta** (34 új terv, az első mintától diszjunkt; 30 renderelve, 3 betöltési hiba):
  - Valódi idézettel: **17 terv** (47 kártya).
  - Csak minta-kártya: 6 terv.
  - Idézet-sor nélkül: 7 terv. Ezeknél nincs megjeleníthető pontszám, ami a helyes viselkedés.
  - **Rossz forrás-egyezés: 0.** Minden valódi kártya linkje a lead saját hirdetésének vélemény-oldala, és a szövege a lead
    saját oldaláról jött, másikéról nem.
  - Az Airbnb gyengébb: 9 Airbnb-oldalból 1 hozott véleményt. A többi azonosság-bukás, egység-oldal, vagy az oldal nem adott választ.

## Nyitott
- Az élesítés után a ~1057 korábbi pontszámos olvasás egyszer újra esedékes. Az óránkénti futás ezeket a 45 perces keretén belül
  dolgozza fel; ha fal jön, leáll.
