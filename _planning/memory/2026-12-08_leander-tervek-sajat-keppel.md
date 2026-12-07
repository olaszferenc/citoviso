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
(a land/élesítés után kitöltve — lásd a MEMORY.md Tények sorát)
