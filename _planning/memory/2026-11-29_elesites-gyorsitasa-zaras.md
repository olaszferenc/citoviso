# 2026-11-29 — Élesítés gyorsítása: land-előkör + a deploy nem vár (zárás)

Session: citd231e4fd („Élesítés gyorsítása”), SUB: citb1ab0d5c (🟧4.2).

## Elvégezve
- **Land optimista előkör (ADR-0494):** a kapuk a land-zár ELŐTT futnak; a zár alatt fetch + `land_pregate_valid`, érvényesnél csak push. Mérve: zár alatt 400–900 s → ~5 s (érvényes előkörnél). Napló: `<git-common-dir>/cit-land-times.log`.
- **A deploy nem vár futó munkára (ADR-0497, a0040cd8):** felderítés/scrape a külön `citoviso-worker`-ben, DB-feladatsor (`work_job`), folytatható lépések; GATE 4 a kódcsere előtt jelez (`/opt/citoviso/DEPLOYING`), a restart után igazol; `--ignore-scrape` kivezetve.
- **Minden hosszú munka a dolgozóban (ADR-0513, 1e1f3849):** feladat-fajták `src/worker/kinds.ts` (scrape, scout, generate, recopy), sávonként; commit-őr `scripts/long-work-check.mts` (önteszt a régi forráson piros); `scripts/work-restart-probe.mts`: kill -9 / deploy-jelző / konzol-restart → 0 elveszett, 0 duplikátum, 0 elcsúszott fájl.

## Nyitott
- Élesen még nincs kint: a következő élesítés (Production-koordinátor) viszi; az első deploynál a GATE 6 teszi fel a dolgozó unitját.
- Ország szerinti tömeges újragenerálás (pl. ~60 HR jóváhagyandó) nincs a dolgozóban — a HR-szál (cit9b4690e3) építi `enqueueWork("generate", …)`-ra.
- Élesen `MMS_PROVIDER=mock` szándékos (tulaj 11-25, a SIM a MineREAL-é).
