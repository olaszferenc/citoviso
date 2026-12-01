# 2026-12-01 — Maps-galéria: a jóváhagyó lap csak lezárt galériával, keret-alj, szívverés (cit5e3262eb)

Koordinátor: `cit96bd8170`. A tulaj kérdése: „a Google Photos és a Portal Photos képbeszerzés megy …? … csak városképes cuccok és mintaképek voltak.” Döntések és számok: ADR-0518, a „Kiegészítés (2026-12-01)” szakasz.

## Mérés (élesen, csak olvasva)
- A galéria indulása (11-30 17:39) óta jóváhagyott vagy kiküldött 43 lead közül a galéria egyet sem olvasott; a sorban a 338.–4 655. helyen álltak.
  - Kiment 32: 19 mockjában portálkép volt, 13 csak városképes.
  - A 11 jóváhagyottból 10 csak városképes.
- 208 olvasott kártya: képes 106, csak partner 76, csak Street View 22, háromszor hibás 4. A Street View-os kártyák 3× nyíltak meg: 66 megnyitásból 44 felesleges.
- A portálfotó-ág fut: 24 óra alatt 887 portál-lapot olvasott.

## Megvalósítva
- **A · sorrend:** elöl a lap sorai, a lap rendjében; a jóváhagyott `queued` sor a végén, mert a levele úgyis a jóváhagyott tervvel megy. A sor óránként frissül.
- **B · kapu** (`src/outreach/galleryGate.ts` → `approvalQueue`):
  - csak lezárt galéria-olvasású lead kerül a lapra; ha késői galéria-kép jött, csak az új tervvel;
  - minden kimenet jelet kap: `material.galleryAt` + `galleryResult`, a kép nélküliek a `maps-card-photos.mts --settled` ágon.
- **Keret-alj:** országonként a napi keret + 20% (`country.daily_quota`) a nem olvasottak legjobbjaival töltődik fel, „galéria még nem futott” jelöléssel.
- **C · újratervezés:** a késői, elég galéria-kép a kimerült és az egyszer már tervezett sort is újraterveti, galéria-írásonként egyszer.
- **Szívverés:** `app_setting maps_gallery_heartbeat`.
  - Minden írás és minden tiszta lánc-kör frissíti, a plafonra váró 0 kártyás is.
  - 6 óránál régebbi szívverésnél a kapu nyit, és a ház egyszer riasztást kap (`stallWatch` „gallery”).
- **Mellékjavítások:**
  - a main `stall-alert-check` kapuja 00–10 UTC között bukott;
  - az `atallas-galeria.sh` öntesztje nem állt meg a közbülső bukásra;
  - a `rollback` frissítéskor kivette volna a cron-sort.

## Élesítés (a koordinátoré)
- Éles: `b4a7926a` (10:06), `go` 10:07, majd a szívverés-javítás `go`-ja 10:51.
- Az első kör (10:20) 113 kép nélküli kártyát zárt le.
- A lap élesen: HR 62 sor ment át a kapun (töltő nem kell); HU 16 ment át + 104 töltő = 120.
- A 11:00-s 0 kártyás kör is vert szívet.
- Commitok: repó `8104b319`, `f7f778de`, `55ca1e59`; lánc (`uj-lanc-hr`) `887b7d2`, `544865d`.

## Nyitott / figyelni
- A gördülő 300/nap plafont a 30/óra kb. 10 óra alatt kimeríti, utána napi ~14 óra üresjárat (12-01: 09:51–17:40). A napi számot ez nem változtatja; a D (plafon) a koordinátor döntése szerint marad.
- A lap jelölt sorai (HU ~104) a galéria tempójában fogynak: ~105 lead ≥5 képpel naponta.
