## ADR-0614 — Vendég-idézet szó szerint, de csak az előfizető oldalán; a megkeresés tervén minta (2026-12-14)

**Kontextus:** a tulaj 12-14-én jóváhagyta a „Vendégek véleménye” kártya lapozható vendég-idézeteit (3. kör: B lapozós sor
+ Kártya kiemelés, vegyes forrás — Google, Booking, Airbnb). A mock-körökben a valódi szövegek beszerzése (Booking-oldal
kézi olvasása, Airbnb-hirdetés keresése) aránytalan munka volt. A tulaj: „Szerintem addig ne terheljünk valós adattal és
annak beszerzésével semmit amíg nem lesz előfizető… legyen minta aztán kész”.
Az **ADR-0106** 2. pontja kimondta: a vendég-vélemény „tény- és hangnem-forrás, nem másolható szöveg”, és a
`GuestReview` típus szerint „never copied onto a mock”.

**Döntés:**
1. **A megkeresés tervén (mock) minta.** A kártyák MINTA-jelölt minta-idézetek (a „Minta” címke + jegyzet a sor alatt),
   általános szöveggel, ami egyetlen szállásról sem szól. A szállás valódi véleménye a tervre SOHA nem kerül, és a tervhez
   semmit nem olvasunk be. A minta-kártya csak annál a forrásnál jelenik meg, amelynek a száma a kártyán áll (Google,
   Booking, Airbnb).
2. **Az előfizető oldalán szó szerint.** Az ADR-0106 „nem másolható szó szerint” tilalma az előfizető élő oldalára
   FELOLDVA: ott a tárolt vélemények szó szerint jelennek meg, a forrás linkjével. A rövidítés csak „[…]” jellel történhet,
   átfogalmazás soha (§B.17).
   - Google: a `lead.raw.guestReviews`, a 30 napos frissességi szabállyal (régebbi készlet nem jelenik meg). A frissítést
     az óránkénti `booking-maintenance` végzi az élő, vélemény-modulos oldalaknak, a lejárat előtt 3 nappal, futásonként
     legfeljebb 40 hívással, utána az oldal újrarenderelődik.
   - Booking és Airbnb: a `lead.raw.bookingReviews` / `airbnbReviews` (`GuestReview[]`), ha a portál-olvasó tárolja őket;
     csak igazolt és friss pontszám-olvasás mellett (`bookingRatingForSite` / `airbnbRatingForSite`).
3. **Válogatás:** csak pozitív (≥ 4/5, ≥ 8/10; pontszám nélküli soha), forrásonként ≤ 2, egyetlen forrásnál ≤ 3, összesen
   ≤ 6, forráson belül a legfrissebb elöl, a források váltakoznak. Nincs idézet → nincs sor és nincs kiemelés.
4. **A forrásjelek márkaszínei** token-kivételek (`src/engine/sourceMarks.ts`, a `design-token-lint` ALLOW-listáján).
5. **Fordítás:** idegen nyelvű idézet eredeti nyelven jelenik meg; fordítást csak Bábel adhat (API-fordítás tilos).

6. **Kiegészítés 2026-12-16 (tulaj-döntés, a koordinátoron át): a megkeresés tervén a Booking és az Airbnb vendég
   szó szerint.** Az 1. pont a Booking- és az Airbnb-idézetre FELOLDVA; a Google a terven MINTA marad, ahhoz nem kérünk
   le semmit.
   - **Forrás:** a portál-oldal olvasó (ADR-0610) ugyanabból az oldal-olvasásból menti a vendégek véleményét, új oldal
     betöltése nélkül, a `lead.raw.bookingReviews` / `airbnbReviews` mezőbe (`GuestReview[]`: szöveg, keresztnév,
     ország ha van, pont, dátum, nyelv). Booking: a „Nézze meg, mit imádtak a legjobban a vendégek” blokk, vagyis a Booking
     saját válogatása. Az oldalnak két változata van (mérve 12-16). A nagyobbikban a blokk adata is benne van
     (`featuredReviews`: pont, dátum, név, ország, nyelv, a vendég pozitív szövege). A kisebbikben csak a kártyák vannak
     (név, zászló, szöveg, pont és dátum nélkül). A kártya a hosszú szöveget kb. 250 karakternél „...”-tal vágja, ezt
     „[…]”-ra cseréljük. Airbnb: a
     szöveg nincs a HTML-ben; az oldal a vélemény-rész láthatóvá válásakor maga kéri le, ezért az olvasó ugyanabban a
     látogatásban odagörget, és az oldal saját válaszát veszi át. Erre a hívásra kapott 403 vagy 429 ugyanúgy leállítja
     a futást, mint bármely más fal.
   - **Szó szerint, eredeti nyelven:** az Airbnb által gépi fordítással adott szöveg (`localizedReview`) soha nem kerül
     át, csak a vendég eredeti szövege.
   - **Csak igazolt azonosságnál:** véleményt csak a lead saját hirdetéséről tárolunk (tétel-kulcs, név-fedés, település),
     egység-oldalról nem. Bukott olvasásnál a mező üres, így régi készlet nem marad meg. A terven a forrás idézete csak
     akkor áll, ha a forrás pontszáma is a kártyán áll (`bookingRatingForSite` / `airbnbRatingForSite`: ugyanaz a hirdetés,
     friss olvasás). A közös szabály: `portalGuestQuotes` (`src/scraper/portalPageRead.ts`); az előfizetői oldal is ezt
     használja.
   - **Pont nélküli Booking-vélemény (a 3. pont kivétele):** a Booking saját „imádták” válogatása pont nélkül is
     pozitívnak számít, de csak akkor kerül a sorba, ha a szállás Booking-pontja legalább 8/10. Ahol a pont látszik, ezek
     9–10-esek. A kártyán ilyenkor saját pont és dátum nem áll, csak a keresztnév; számot nem találunk ki. Más pont nélküli
     vélemény továbbra sem kerülhet a sorba.
   - **A terv sora:** a 3. pont válogatása egyébként változatlan (pozitív, forrásonként ≤ 2, egyetlen forrásnál ≤ 3, összesen ≤ 6).
     A valódi idézetű forrás áll elöl. Ha egy forrásnak nincs a szabálynak megfelelő valódi idézete, annak a forrásnak a
     MINTA-kártyája marad (`planGuestQuotes`). A kattintás a forrás vélemény-oldalára visz: Booking `#tab-reviews`
     (mobilon `#reviews-block-mobile`), Airbnb `/rooms/<id>/reviews`.
   - **Vak mérés:** `_planning/memory/2026-12-16_vendeg-idezet-portal-terven.md`.

**Terv:** `assets/design-refs/console/vendeg-idezetek/` · **Őr:** `scripts/guest-quotes-check.mts`.
