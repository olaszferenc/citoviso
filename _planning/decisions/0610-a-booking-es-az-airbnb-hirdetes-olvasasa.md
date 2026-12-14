## ADR-0610 — A Booking- és az Airbnb-hirdetés olvasása feloldva: pontszám és a szállás saját képei a tervbe (2026-12-14)

- **Státusz:** elfogadva (tulaj, 2026-12-14, a koordinátoron át). Felülírja az ADR-0298 3. pontját (booking.com = `challenge_protected`) az itt leírt, KÜLÖN pontszám- és képolvasóra; kiegészíti az ADR-0607-et (a forrás eldőlt).
- **Érinti:** `src/scraper/portalPageRead.ts` (új, tiszta rész), `scripts/portal-page-read.mts` (új, futtató), `src/scraper/bookingRating.ts` (vélemény-link), `src/engine/moduleSections.ts` (mobil vélemény-horgony), `src/scraper/portalPhotos.ts` (`galleryOrder`), `src/scraper/sources/portals/photoQuality.ts` (a portál saját képtárhelye), `src/outreach/galleryGate.ts` (`PAGE_PHOTOS_LATE_SQL`), `src/generator/mockRefresh.ts` (újraterv), `src/pipeline/registry.ts`, `deploy/systemd/citoviso-portal-page-read.{service,timer}`, `scripts/portal-page-read-check.mts` (új őr), `scripts/booking-rating-check.mts`, `hooks/pre-commit`

### A tulaj szavai
- „oldjuk fel. sőt! basszus... ha ott megtaláljuk a szállást annál erősebb nem is lenne szerintem mint az ott használt képeit raknánk be a tervbe”
- „van arra mód, hogy a booking / airbnb értékelést is berakjuk a mockba?”
- „és ha rákattint: tud nyitni mint a google értékelés?”

### Döntés
1. **A lead SAJÁT tárolt hirdetését olvassuk, egyenként.** Booking: `raw.portalPresence.booking` (`high`/`medium` sáv) `/hotel/<cc>/<slug>`; Airbnb: a tárolt jelek közül a legalább közepes erősségű `/rooms/<id>` (`portalPresence.bigPortalPresence`). Keresés, lista-oldal, más szállás oldala nincs.
   - A `registry.ts` `booking_com` bejegyzése `challenge_protected` marad: a portál-olvasó (jelölt-gyűjtés, beolvasás) továbbra sem nyúl hozzá. Ez egy külön olvasó, csak pontszámra és képekre.
2. **Egy olvasásból két dolog jön.**
   - **Pontszám:** `raw.bookingRating` (10-es skála) / `raw.airbnbRating` (5-ös skála), a `StoredBookingRating` alakban (`via: "page"`). Hiány: `miss: identity | no-score | not-found`, és 30 nap után újraolvassuk.
   - **Képek:** egy `booking_com` / `airbnb` portál-profil `raw.portalProfiles`-ban, `high` sávval, `provenance: "portal"`, a szállás saját feltöltéseivel. A Booking képei a lap `hotelPhotos` tömbjéből jönnek, a legnagyobb méretben (`max1280x900`); az Airbnb képei a hirdetés saját `Hosting-<id>` mappájából, `im_w=1200` méretben. Vendégfotó nincs.
3. **AZONOSSÁG (§B.17) — írás előtt kötelező.** Egyezik a tétel-kulcs (az átirányítás után is), a lap neve fedi a lead márkanevét (`nameCoverage ≥ 0,8`), és a lap a lead települését nevezi meg (a cím, a település-mező vagy a lap címe). Ha bármelyik bukik, nincs se pontszám, se kép (`miss: "identity"`), és a portál korábbi profilja is lekerül. Ha ugyanez a hirdetés már egy másik lead igazolt profilja, nem írjuk egyikhez sem.
   - Mérve 12-14: a Booking JSON-LD-je az utcát az `addressLocality`-be teszi („Rákóczi út 59”), a település a `streetAddress`-ben és a lap címében áll. Ezért a település-próba mindhármat nézi.
4. **A képek a terv elsődleges forrása (`galleryOrder`).** Az igazolt Booking-profil a portál-profilok élére kerül, utána az Airbnb, a többi a régi sorrendben marad. Ez EGY általános szabály, nem lead-specifikus. A sorrend csak az alap: a nyitókép-szabályok (vision-pontszám, fotó-fajta, daru/felirat, nyitó-léc, render-kapu, mozgó hős) ugyanúgy döntenek ezekről a képekről is.
   - A `bstatic.com` / `muscache.com` a portál saját képtárhelye, ezért nem „idegen domain” (`isPortalImageCdn`). Minden más CDN továbbra is az.
5. **Meglévő tervek.** A pontszámot a meglévő út hozza (`MOCK_BOOKING_RATING_STALE_SQL`, újrarenderelés). A képek az ADR-0518 galéria-újratervének útján jönnek: ha egy terv a lead igazolt oldal-profilja ELŐTT készült, és nincs rajta egyetlen képe sem, a terv újratervezésre megy (`PAGE_PHOTOS_LATE_SQL`). Egy olvasásra egyszer, és a tulaj Mehet-jét soha nem írja felül. A 30 napos újraolvasás nem indít újratervet, ha a terven már ott vannak a képek. Generátor-bélyeget nem emeltünk.
6. **A link a véleményekre nyílik.** Élőben mérve 12-14, mobilon (390 px, iPhone-UA) és asztalin:
   - Booking asztali: `…/hotel/<cc>/<slug>.html#tab-reviews` → a vélemény-panel nyílik, listával;
   - Booking mobil: a Booking a mobil lapot böngésző-azonosító szerint adja, és azon a `#tab-reviews` nem görget. A `#reviews-block-mobile` viszont a vélemény-blokkra görget. A link `href`-je ezért az asztali horgony, a `data-cit-mobile-href` a mobilé, és egy kis szkript mobil böngészőben átírja. JS nélkül az asztali horgony marad.
   - Airbnb: `/rooms/<id>/reviews` → asztalin a vélemény-ablak, mobilon a vélemény-oldal nyílik.
   - Mindkét link új lapon nyílik, `rel="noopener nofollow"` (C változat 4. pontja).
7. **Az Airbnb-pontszám megjelenítése: mock előbb.** Egy harmadik forrás (5-ös skála, két címke) megváltoztatja a jóváhagyott C kártyát. Ezért az `airbnbRatingForSite` kész és tárol, de a lapra csak a koordinátornak adott mock jóváhagyása után kerül. Az Airbnb KÉPEI már most a képkészletbe mennek (4. pont).
8. **Ütem és tisztesség.**
   - Egy böngésző, sorosan, oldalanként legalább 5 s köz, a ház azonosított bot-UA-jával (`PORTAL_USER_AGENT`, ahogy a portál-olvasó). A robots.txt mindkét olvasott útvonalat engedi.
   - A Booking minden első kérésre a WAF-ellenőrzéssel válaszol (HTTP 202), amit a böngésző magától elvégez és újratölt. Ha az olvasás erre a köztes lapra esik, EGYSZER megvárjuk (≤ 12 s) a böngésző saját újratöltését. Ha utána is fal, vagy 403 / 429 jön, a futás leáll. Nem oldunk meg kihívást, nem próbálkozunk újra, és nem álcázzuk magunkat.
   - Fékek: STOP-fájl (`~/portal-page-read.STOP`), `LOADMAX`, `MEMMIN`, `--budget-min`, `Nice=19`.
   - Sorrend: a küldési sor, a tulaj lapja, a többi tartott sor, végül a többi lead.
9. **Futószalag:** a 4. állomás mellett, `citoviso-portal-page-read` éles időzítő (óránként, ≤ 45 perc). `live: false`, amíg élesen nem fut; gazda: a koordinátor dönti.

### Vak mérés (§2c)
Két független, korábban nem látott éles minta (md5-szelet, HU/HR × high/medium 7-7-7-7 + 30 Airbnb), csak olvasva, DB-írás nélkül. Az 1. minta után új általános szabályok jöttek (egység-oldal; a lead nevében álló település nem számít a név-fedésbe), a 2. mintán ellenőrizve, utána még két szabály (település szavai bármely sorrendben; „8 fő”/„4 csillagos” nem egységszám; megszűnt hirdetés = not-found).

| minta | oldal | pontszám | képek | azonosság-bukás | megj. |
|---|---|---|---|---|---|
| 1. Booking | 32 (+1 betöltési hiba) | 27 | 30 | 2 (az egyik, „Viktória Vendégház Eplény”, az új szabállyal átmegy) | 3 lapon nincs pontszám |
| 1. Airbnb | 24 | 9 | 9 | 15 | több „nincs név” (leírás-cím / hidratálás) |
| 2. Booking | 17 | 12 | 12 | 5 → szabály után 4 | WAF-fal a 18. lapnál: a futás leállt, ahogy kell |
| 2. Airbnb | 23 | 6 (+3 egység-oldal, abból 2 a szűkített szabállyal már nem az) | 10 | 13 | 2 megszűnt hirdetés (azóta not-found) |

Kézi azonosság-ellenőrzés (név + utca + település a lapon) minden elfogadott tételen: TÉVES EGYEZÉS 0. Az elutasítottak zöme helyes óvatosság: az Airbnb-hirdetések címe sokszor leírás („Önálló, medencés, klímás nyaraló”), azonosság nem bizonyítható, nem vesszük át. A Booking 2. mintában 4 lead más településen álló hirdetésre mutatott (pl. Villa Naomi Vodice → Split) — a település-szabály helyesen tartotta.

### Elvetett
- **Booking partner/affiliate-feed:** a tulaj a feloldást választotta, és nem akar API-költséget.
- **A WAF-kihívás megoldása vagy álcázott UA:** nem. A feloldás az olvasásra szól, nem a megkerülésre.
- **Lead-specifikus képcsere:** nem. Egy általános sorrend-szabály van, és minden meglévő képszabály ítél.
