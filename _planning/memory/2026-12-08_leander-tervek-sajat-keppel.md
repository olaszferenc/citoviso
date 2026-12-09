# Leander Vendégház (Keszthely) — a kérő leadjének két terve a saját képeivel, az archivált javítások landolása

**Session:** `cit4d876f20` · brief `~/rc-briefs/leander-20261207-234852.md` („Külön készítsd el a direkt megkereső Leander terveit amit újra küldünk majd”) · 2026-12-08 00:00–

## Mi volt élesen (olvasva)
- A főoldali kérés (12-07 09:08, `mock_request ee8f7bcd`) leadje `431a96f1` (Keszthely, Nyárfa u. 21, e-mail `leanderhaz21@gmail.com`, `contactEvidence.kind = requested`). A régi `4ee84a07` (10-26, hovamenjek-profil 7 fotóval, Maps 4,6/19) nem kapcsolódott hozzá: a `matchExistingLead` előszűrése a név leghosszabb szavára („vendégház”) ment, a 200-as plafon 2511 régebbi lead közül levágta.
- Két terv 09:12-kor, 0 saját képpel (`noPhotoAck`): parallax `6b28e514` (approved, Egylépéses átnéző) + wordmark-grow `87184f0d`. 18:59-kor a Maps-galéria 13 saját képet olvasott (`lead_places_cache`, `via = maps_gallery`; `material.placesPhotos = 13`), de a lánc fő-terv lépése élő tervű leadet kihagy → senki nem tervezte újra.
- `ownSiteCheck` VAN_HONLAP `leandervendeghaz.hu` — ez a pákozdi LeAnder Vendégház; `foundSiteRead` „ismeretlen régió: Keszthely” (a kérő leadjének területe a település neve, nem regisztrált terület) → sosem olvasta újra.
- Prospect-sor nincs (a régi „kész az előnézete” levél nem prospect), dispatch-sor nincs.

## Mit tettem
- Az archivált `cite84a26a8` (CIT ➕ 🔴 SUB 🟨3.26) két landolatlan commitját cherry-pickkel ebbe a fába hoztam (`e7f0c3663`, `f0f170786`; egy ütközés a `chain-supply.mts` keret-konstansainál, mindkettő kell):
  1. `matchExistingLead` a név MINDEN ≥3 betűs szavára szűr.
  2. `regenerateGainedPhotoPlans` (⑱, `chainSupply.ts`): a saját kép nélkül készült élő tervű lead, amelynek már van legalább az ország-minimum saját képe, mindkét tervét újra kapja a fő terv szavaiból (tulaj-jóváhagyott, sorban álló, kiküldött soha; a kérő leadje elöl; saját-kép-számonként egyszer, `inputs.ownPhotoRegen`). A lánc-utánpótlás köre futtatja (6 perc keret).
  3. `foundSiteStep`: ismeretlen terület-azonosítójú lead is olvasódik (ország-fallback), a régi „ismeretlen régió” jelűek újra; `FOUND_SITE_RULE = 4`: egyszavas név csak a lead településével a lapon igazol honlapot.
  4. A kérő leadje elöl: `REQUESTED_FIRST_SQL` (frissítés/kapu sorrend), kiküldési prioritás −1000, a tulaj lapján elöl.
- Kapuk: `mock-request-chain-check` ⑥⑦, `chain-supply-check`, `found-site-proof-check` frissítve a commitokban.

## Eredmény
- Landolva `2a08a7a6e` + `dd1237de8` + `783dd9138`, élesítve 01:13 (`prod/20261208-0113`; KB-kapu: tudasbazis-or PASS, kb-shot kapu indokolt kihagyással — a countryHub `letterDays` hiba a tartománytól független, a mainen előbb is fennállt).
- A párhuzamosan indított második „CIT ➕ Leander” session (`cit7876c094`, azonos brief) 00:00-kor már újragenerálta a tervpárt a 8 kurált galéria-képpel (parallax `2d802127` + wordmark-grow `407c75f7`), a kitöltőt kézzel futtatta (00:36), a sor „gépi kapura vár”. Felosztás (üzenetben egyeztetve): tulaj-döntés + sor/lap = `cit7876c094`, lánc-kód = `cit4d876f20`.
- A kapu v30 tartja: nincs nyitókép. Mérés a 13 galéria-képen (letöltve, `file`): 5 fekvő 1200×900 (2 hálószoba, 1 szekrény/TV, 1 italos csendélet, 1 utcakép a sárga házzal — a kapu „nem biztosan szállás-kép (street)”), 7 álló 1200×1600, 1 négyzetes. Az álló külső (ház, erkély, muskátli) élőben szépen nyitja a parallaxot asztalin is, de a 31 %-os álló-sáv szabály dobja. Keszthely `town_photo_set`: 6 verzió, tier none, 0 hős; `townCurated.json`-ban nincs Keszthely; a Balaton alap-pool képei tiltottak.
- Nyitott: a tulaj döntése (településkép-utánpótlás Keszthelyre vagy álló külső kép elmosott kitöltéssel) — utána a szabály ide jön. A lapra kerüléshez ADR-0573 QA-ítélet is kell; QA-session most nincs.

## Zárás (16:40)
- Válasz Turupoli Istvánnénak kiment (tulaj-jóváhagyott szöveg, arculati keret, két terv linkje).
- Új: `answerMail()` (konzolos e-mail-válasz keretben), `ownerSeasonOf()` + 0186 (a lead szezonja a tervén), `scripts/owner-season-check.mts` (pre-commit-be kötve).
- Fájlok: src/replies/answer.ts, src/email/platformLayout.ts, scripts/owner-login-mail-check.mts, src/replies/ownerSeason.ts, src/replies/store.ts, src/generator/ownerPlan.ts, src/engine/moduleSections.ts, src/engine/recipe.ts, src/db/schema.ts, migrations/0186_lead_owner_season.sql, hooks/pre-commit, src/i18n/catalog*.json.
- Nyitott: a 2 új felirat („Nyitva”, „Nyitvatartás”) Bábelre vár (magyar fallback); `plansOf` nem kiküldött prospectnél csak a legújabb tervet rendereli újra (Leandernél a másodikat kézzel).



## 2026-12-09 — a próba átkötése a saját szállására

- **Mi történt:** a 12-08 19:46-os belépő-levél a sárvári névrokon (`leander-apartman-4`, lead 2a5d83f8) nevét adta — a 12-07-i hideg levél a sárvári szállásról ment Leander címére. Leander ezzel lépett be, a próba és az élő oldal a sárvári leadre épült.
- **Javítás élesen (tulaj-utasításra):** tenant 40420e87 + free_trial cb2ce4cf → lead 431a96f1 / prospect 9af11069; site → terv 2d802127, slug és felhasználónév `leander-vendeghaz`; megtartva az ő telefonszáma és a 2 szobás beállítás; a sárvári két prospectről a cím levéve. Mentés: `/opt/citoviso/backups/leander-move-20261209-112434`.
- **Levél:** bocsánatkérő, a helyes címmel/belépéssel, Nagy Judit aláírással, a korábbi szálba (In-Reply-To) — kiment; [TESZT] a tulaj Gmailjére (a citoviso.com-os cím a getcitoviso feladót elutasítja).
- **Nyitott:** nincs. Leander válaszát figyelni.
