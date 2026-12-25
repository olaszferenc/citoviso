# 2026-12-21 — Sorozat-látogató robot kiszűrése a terv-megnyitásokból

**Kiváltó ok:** a tulaj a Riport › Visszatérés panelen látta, hogy 12-20 22:00 körül sok lead „egyszerre, pár másodpercre” megnyitotta a linkjét.

**Lelet (éles DB + nginx, csak olvasás):** 12-20 21:52–22:02 (Budapest) 38 különböző lead mock_view-ja, 6–28 mp, mind desktop/Windows/Firefox, `open_via` NULL (nem a kiküldött link), a csupasz `<címke>.citoviso.com/` gyökér, közel ábécérendben; nginx: egyetlen UA, `rv:109.0 … Firefox/109.0` (fagyasztott crawler-UA), +32 terv nélküli aldomain 404-gyel. A JS lefutott, valós órával → a UA-lista, a fastClock és az árnyék-szabály nem fogta. Valódi kliens-IP nincs naplózva (az nginx csak a Cloudflare-élt látja), a crawler kiléte ismeretlen.

**Hatás:** 33 lead hamisan 'opened' (a nem-nyitó utólevélből kiesett volna, viselkedés-üzenetet kaphatott volna — nem ment ki), 5 db −30% eszkalációs ajánlat kiadva, a riport felfújva.

**Javítás:**
- `src/analytics/sweepVisitor.ts` — élő szabály: azonos kliens (IP + pontos UA, csak memóriában) 30 percen belül ≥3 különböző prospect → mind gépi (`markViewAsMachine`), a kliens 12 óráig gépi. Tárolt szabály (`storedSweeps`): ≥5 prospect, címke nélküli link, azonos eszköz/OS/böngésző, ≤3 perces közök. Önteszt: `npx tsx src/analytics/sweepVisitor.ts --self-test`.
- `src/console/server.ts` — a `/p/<token>/view` út hívja.
- `scripts/sweep-visitor-backfill.mts` — visszamenőleges jelölés (száraz alapból, `--go`). Az éles teljes történeten pontosan a 38-at fogja.

**Élesítés:** `6e77a061f` → prod/20261221-1035 (tulaj „mehet”); backfill `--go`: 38 jelölve, 0 maradt; 33 → 'sent', 5 ajánlat lejárt.

**Nyitott kérdés:** nincs.
