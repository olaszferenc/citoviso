## ADR-0618 — Az ország szállás-regisztere mint kontakt-forrás (PT: RNAL)

**Dátum:** 2026-12-16 · **Döntött:** Ferenc (az „Új ország (EUR)” koordinátoron át) · **Állapot:** kód kész, dev-láncon

### Döntés

Ha egy ország hivatalos, ingyenes, bejelentkezés nélküli szállás-regisztere rekordonként közzéteszi a gazda e-mailjét
(PT: Turismo de Portugal RNAL, `rnt.turismodeportugal.pt/RNT/RNAL.aspx?nr=<AL>`), az a kontakt-lánc általános forrása.
A jogi kérdés lezárva (ügyvéd: a regiszter felhasználási feltétele nem akadály).

### Szabály (`src/scraper/lodgingRegister.ts`, `ops/lanc/kontakt-reg/`)

- **Kötés:** elsőként a lead SAJÁT, azonosság-ellenőrzött hirdetésén kiírt regiszter-azonosító (`raw.registerIds`, a
  `portal-page-read` írja; minta az ország szótárában: `lodgingRegisterIdPatterns`). Tartalékként a név pontos
  tartalomszavai (≤1,5 km), a „ - ” utáni egységszegmensek nélkül.
- **Bizonyítás:** azonosító + település, név + település, vagy telefon (`recordProvesLead`). A kapu fajtája `register`.
- **Kezelő:** a cég-gazda (PT NIPC 5/6/9) és a magánszemély gazda ügynökség-postafiókja (olyan domain, amely se a
  gazdát, se a szállást nem nevezi meg) soha nem a tulaj címe; ezeket külön jelöljük.
- **Egyértelműség:** ha a névhez több gazda tartozik, a cím kétes. Egy cím egy leadhez tartozik.
- **Udvariasság:** ≤1 kérés/mp, 30 napos gyorsítótár, 403/429 után 1 óra fék; az adat a HDD-n van.

### Mérés (2026-12-16, 111 honlap nélküli PT Maps-hely)

21 egyedi igazolt cím (18,9%): 12 a hirdetésen kiírt AL-számmal, 9 név alapján. A szűk keresztmetszet a portál-oldal
megtalálása: 111-ből csak 42 Booking-oldal van meg.
A nyílt CSV csak a kontinenst tartalmazza; Madeira és az Azori-szigetek csak a hirdetésen kiírt AL-számmal érhetők el.
