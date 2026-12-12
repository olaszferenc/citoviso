# 2026-12-12 — Booking-pontszám a Google mellett: megjelenítés kész, forrás nyitott (SUB cit0d79bb7d)

**Brief:** `~/rc-briefs/booking-ertekeles-20261212.md` (koordinátor: „Tletek-20261210-174704 rc-brief”). Tulaj: 12-10 ötlet, 12-12 „Oké, mehet” (C változat).

## Elvégezve
- A C terv befagyasztva: `assets/design-refs/console/booking-ertekeles/` (terv.html + README).
- Megjelenítés a „Vendégek véleménye” kártyában. Amelyiknek több értékelése van, az a fő szám, a másik linkes címke. A Google-link a lapon egyszer áll; mockon a küszöb 8,0/10 és ≥3 értékelés.
- Kapu: `src/scraper/bookingRating.ts` → `bookingRatingForSite` (a lead saját high/medium Booking-URL-je, ≤90 napos olvasás).
- Frissítő út: `MOCK_BOOKING_RATING_STALE_SQL` + `bookingRatingAt`. Mindkét render a lead mostani olvasását veszi, a tulaj Mehet-je marad.
- Őrök: `scripts/booking-rating-check.mts` (21 sablon, piros kontroll), `rating-once-check` zöld, `chain-supply-check` új sor.

## Döntések, mérések
- A brief a Booking-oldalt headless Chromiummal olvasta volna (a WAF-kihívás átengedése). Ez ütközik az ADR-0298-cal (`challenge_protected`). A koordinátor 12-12-én leállította: a tilalom áll, és a 12-12-i két próbaolvasása sem ismétlődik.
- A keresőtalálatos utat megmértem: a Startpage-sor a saját Booking-oldalnál 0/2-ben hozott pontszámot (szerkezetileg nincs benne értékelés-sor). A 4. keresésnél 403 jött a dev IP-re, a közös sor szabályosan visszalépett (1 h szünet, 20 → 10/óra).

## Nyitott
- Tulaj-döntés a forrásról: Booking partner/affiliate feed, vagy az ADR-0298 feloldása. Utána csak az olvasó (állomás + registry-leírás) kell, plusz a vak mérés ≥20 leaden.

## Fájlok
src/engine/moduleSections.ts · src/engine/recipe.ts · src/engine/render.ts · src/scraper/bookingRating.ts · src/generator/generateEngine.ts · src/generator/mockRefresh.ts · src/outreach/mockPhotoGate.ts · src/outreach/secondPlan.ts · scripts/booking-rating-check.mts · scripts/chain-supply-check.mts · src/i18n/catalog*.json · assets/design-refs/console/booking-ertekeles/* · _planning/decisions/XXXX-booking-pontszam-a-google-mellett-forras-nyitott.md
