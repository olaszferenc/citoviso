# 2026-12-04 — Közös, adagolt böngészős keresősor (session `citbb04b4e4`)

- **Kérés:** koordinátor `citbc5ac2c7`, brief `~/rc-briefs/kereso-sor-adagolas-20261204.md`.
- **Elvégezve:** ADR-XXXX (`_planning/decisions/XXXX-kozos-bongeszos-keresosor-adagolt-utem-visszalepes.md`).
  - Tiszta szabályok: `src/scraper/searchQueue.ts`; DB-oldal (sor-zár, óra-összesítő, 48 órás riasztás): `src/scraper/searchQueueDb.ts`; migráció `migrations/0179_search_queue.sql`.
  - `webSearchBrowser.ts`: minden Startpage-keresés a soron át; a folyamatonkénti 1 órás hűtés kivezetve; új állapot `busy`.
  - rank-check `rank` osztállyal (40 perc várakozás), a service TimeoutStartSec 6 óra.
  - portál-felmérés `portal` osztállyal, `--budget-min`, új timer `citoviso-portal-search` (prod a targets.json-ban).
  - Kapu: `scripts/search-queue-check.mts` + pre-commit.
- **Próba:** önteszt zöld; integráció külön scratch DB-n (3 párhuzamos hívóból 1 kapott helyet; időtúllépés → 1 óra szünet, ütem 20 → 10).
- **Nyitott:** élesítés + a migráció + a timer engedélyezése a koordinátoré (tulaj-engedéllyel). Az induló ütem élesen `--set-rate`-tel állítható.
