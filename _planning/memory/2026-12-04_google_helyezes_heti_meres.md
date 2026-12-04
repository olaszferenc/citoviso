# 2026-12-04 — Google-helyezés heti mérése, automatikus javítás, mért ígéret a levélben (cit9e0f586e)

Brief: `~/rc-briefs/google-helyezes-heti-meres-igeret-20261204.md`, a koordinátor `citbc5ac2c7` két kiegészítésével: AI-mondat, termék neve nélkül. Döntés: ADR-XXXX (`_planning/decisions/XXXX-google-helyezes-heti-meres-es-mert-igeret.md`).

## Elkészült
- Mérés: `src/visibility/rankCheck.ts` (tiszta szabályok) és `src/visibility/rankCheckRun.ts` (DB, keresés, javítás). Futtató: `scripts/rank-check-tick.mts`, tábla: `site_rank_check` (0178).
- Időzítés: `deploy/systemd/citoviso-rank-check.{service,timer}` (prod, a deploy kapcsolja be).
- Kereső: `browserSearchOrganic` (`webSearchBrowser.ts`). Állapotot ad vissza (ok, empty, blocked, error, disabled), és a Startpage `.result.h` segédsorát kihagyja.
- Generátor (`src/engine/seo.ts`): a meta description-ben benne van a név és a település, a JSON-LD-ben `hasMap`.
- Levél és ajánlat: `partnerProofSentences` (`experimentCopy.ts`) és `cachedPartnerProof` / `AI_PROOF` (`searchProof.ts`). A mondat a C-levél p2-jében, a portálos lead tulaj-levelében (`sendBatch.ts`) és a konfigurátor ajánlat-blokkjában (`cit-pend__proof`) jelenik meg.
- Admin: a Forgalom fülön egy „Google: »…« → N. hely (múlt héten M.)” sor.
- Kapu: `scripts/rank-check-check.mts` (pre-commit).

## Mérés
Dev-gépről, Startpage, 2026-12-04:
- „Duna Vibe House Dömsöd” → a saját oldal a 4. organikus találat.
- „dunavibehouse dömsöd” → 1.

Az élesben a mondat tehát csak akkor jelenik meg, ha a gép mérése 1–3. helyet ad.

## Duna Vibe House — mit változtatna a javítási szabály
Az élő oldalt csak olvasva néztem meg (dunavibehouse.hu, 2026-12-04):
- `<title>`: „Duna Vibe House — Dömsöd”, rendben → nincs változás.
- Meta description: „Saját stég, jakuzzi és szauna a Duna-parton, Dömsödön.” — hiányzik belőle a név. Újrarenderelés után: „Duna Vibe House — Dömsöd. Saját stég, jakuzzi és szauna a Duna-parton, Dömsödön.”
- JSON-LD: a name és a település rendben van. Hiányzik a `hasMap` (Térkép-link); újrarenderelés után bekerül, ha az oldalnak van koordinátája.
- Search Console: a sitemap újrabeküldése (a cél visszaáll pending-re, a negyedórás tick beküldi).
- Ezek mind élesi írások, a szabály az első éles heti futásnál magától lépi meg őket (a deploy és a timer a koordinátoré). Őszintén: ezek oldalon belüli jelzések. A szallas.hu és a hovamenjek.hu előnye főleg a domain-tekintélyükből jön, ezért az 1. hely nem garantált tőlük.

## Nyitott
- A Térkép-adatlapról az oldalra mutató link a tulaj GBP-fiókjában él, nem automatizálható.
- Élesítés és a timer bekapcsolása: a koordinátor dönt róla. Élesen `WEB_SEARCH_BROWSER=on` és Chromium kell, különben a futás „disabled” állapottal megáll, és nem tárol semmit.
