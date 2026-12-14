# 2026-12-14 — Booking- és Airbnb-oldal olvasó: pontszám + a szállás saját képei (ADR-XXXX)

**Brief:** `~/rc-briefs/booking-ertekeles-olvaso.md` (+ két kiegészítés: Airbnb is; a link a véleményekre nyíljon). Tulaj-döntés: ADR-0298 3. pontja feloldva.

## Elkészült
- `src/scraper/portalPageRead.ts` (tiszta rész): Booking JSON-LD + `hotelPhotos` (max1280/max1024), Airbnb JSON-LD `VacationRental`; azonosság = tétel-kulcs + név-fedés ≥0,8 (a település szavai nélkül) + a település minden szava a lap címében (bármely sorrendben); egység-oldal („… 2”, „IV.”, „(2. szoba)”) = kép igen, pontszám nem (`miss:"unit"`); megszűnt hirdetés = not-found.
- `scripts/portal-page-read.mts` (futtató): egy böngésző, soros, ≥5 mp köz; 403/429/WAF = leáll; STOP-fájl, LOADMAX/MEMMIN; `--from-json` vak méréshez; atomi jsonb-merge írás (`raw.bookingRating`/`raw.airbnbRating` + `raw.portalProfiles`).
- Képsorrend: `galleryOrder` (Booking high → Airbnb high → többi portál), portál-CDN kivétel a cross-site szabályban; galéria-újraterv a később jött képekre (`PAGE_PHOTOS_LATE_SQL`), tulaj-Mehet nem íródik felül.
- Vélemény-linkek: Booking asztali `#tab-reviews`, mobil `#reviews-block-mobile` (`data-cit-mobile-href` + kis szkript), Airbnb `/rooms/<id>/reviews`.
- Futószalag: `citoviso-portal-page-read` (registry, `live:false`, timer :35) + `deploy/systemd/*`; őr `scripts/portal-page-read-check.mts` (pre-commit).

## Vak mérés
Két független éles minta, számok az ADR-ben. Téves egyezés: 0. Airbnb: a hirdetés-címek gyakran leírások → sok helyes elutasítás.

## Nyitott
- Az Airbnb-PONTSZÁM megjelenítése a koordinátor/tulaj mock-döntésére vár (`_drafts/bk/airbnb-harom-forras-mock.html`, Kardos Villa valós adat).
- Élesítés a koordinátoré; a timer csak a `live:true` után kerüljön élesre.
