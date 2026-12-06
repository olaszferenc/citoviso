## ADR-0563 — A Google-helyezés heti mérése, automatikus javítása és a mért ígéret a levélben

**Dátum:** 2026-12-04 · **Döntött:** a tulaj (a koordinátor `citbc5ac2c7` briefjén és üzenetein át) · **Kód:** `cit9e0f586e` · **Kapcsolódik:** ADR-0556 (C portálos levél, serpPortalAhead), ADR-0415 (Search Console), ADR-0463 (böngészős kereső), CLAUDE.md §2c

### Eset
A tulaj: „a partnereink Google-ös keresésben első helyen vannak … aki portálról keresi direktben, biztos megtalálja”. A vendég a portálon kiválasztja a szállást, aztán a Google-be beírja: „{szállásnév} {település}”. Ezt az ügyfeleknek hetente mérni kell, és a levélben csak mért, igaz állapotban állíthatjuk.

### Döntés
- **Mérce: az ORGANIKUS rang** a Google-találati oldalon (Startpage = Google-találat). A szponzorált hirdetés nem hely (tulaj 13:44, képernyőkép: felül egy Szallas.hu-hirdetés, utána a dunavibehouse.hu → „nekem első hely”). A Search Console átlagpozíciója csak kiegészítő adat. Mérve 2026-12-04: a Startpage a hirdetéseket külön iframe-ben adja, a találati listába nem kerülnek. A `.result.h` sor a Startpage saját segédsora, nem találat.
- **Heti mérés:** minden élő, fizetős (előfizetéses), nem teszt ügyfél, ügyfelenként egy keresés → `site_rank_check` (0178). A bot-ellenőrzés, az üres oldal, a hiba és a kikapcsolt kereső NEM kerül tárolásra. A timer 4 óránként fut (2026-12-06 óta; a csak hajnali futás élesen két napig mindig a közös keresősor tiltás utáni szünetébe esett), és csak a 7 napnál régebben mért ügyfelet keresi, így a kimaradt ügyfelet a következő futás újrapróbálja. Bot-ellenőrzésnél a futás megáll.
- **Másodlagos mérés** (koordinátor, 2026-12-04): az egybeírt név + település („dunavibehouse dömsöd”) is mérődik és tárolódik (`alt_query`, `alt_own_rank`), de CSAK tájékoztató; a mondatot és a javítási kört kizárólag a szóközös, valódi név dönti el, mert a vendég így gépel.
- **Javítási szabály (cél: 1. hely), ügyfelenkénti kézi csere nélkül:**
  - a generátor mindig beírja a nevet és a települést a `<title>`-be, a meta description-be és a JSON-LD-be (name, addressLocality), a JSON-LD-ben `hasMap` Google Térkép-link áll;
  - ha az élő lapból ezek közül bármi hiányzik → újrarenderelés;
  - ha van Search Console-cél → a sitemap újrabeküldése;
  - a 2. egymást követő tévesztésnél egyetlen ház-riasztás megy.
- **Mért ígéret, két fokozatban:** ha minden ügyfél az 1. → „a Google első helyén áll”; ha mind az 1–3. hely között → „első három találata között van”; különben a mondat kimarad. Feltétel: legalább 1 ügyfél, és minden ügyfél legutóbbi mérése ≤14 napos. Hely: a C-levél p2-je a Cornell-mondat után, a portálos lead mai tulaj-levele, és a mock ajánlat-blokkja. A lefordítatlan mondat kimarad, a levelet sosem tartja vissza.
- **AI-mondat** (tulaj: „MINDENKÉPP”, „ChatGPT-t vegyük ki”): „2026 decemberében a mesterséges intelligencia is elsőként ügyfelünket ajánlotta a településén, a saját honlapjával, nem a portál oldalával.”
  - Forrás: a tulaj 2026-12-04-i képernyőképe, nem gépi mérés, ezért szerepel benne dátum.
  - Nincs benne település-, ügyfél- vagy terméknév.
  - Kapcsoló: `AI_PROOF.enabled`. Gépi kikapcsolás: `app_setting ai_proof_sentence=off` (`rank-check-tick.mts --ai-proof off`).

### Nem automatizálható
A Térkép-adatlapról az oldalra mutató link a tulaj GBP-fiókjában él, ehhez nincs hozzáférésünk (VISIBILITY.md §2). Az oldalról a Térképre mutató linket a gép teszi ki.

### Ellenőrzés
`scripts/rank-check-check.mts` (`--self-test` + bekötés, pre-commit).
