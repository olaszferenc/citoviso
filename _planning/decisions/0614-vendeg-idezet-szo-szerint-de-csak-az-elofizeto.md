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

**Terv:** `assets/design-refs/console/vendeg-idezetek/` · **Őr:** `scripts/guest-quotes-check.mts`.
