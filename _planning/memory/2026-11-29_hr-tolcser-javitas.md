# 2026-11-29 — HR tölcsér: a lánc ne akadjon el (cit660f125d, SUB a koordinátor cit9b4690e3 alatt)

**Brief:** `~/rc-briefs/hr-tolcser-javitas-20261129.md` · **ADR:** `_planning/decisions/XXXX-hr-tolcser-a-lanc-nem-akad-el.md`

## Elvégzett munka
- Mérés (éles, olvasva): a 33 „gépi kapura vár” HR-sorból 32 a lapon volt; a 29 „új fő tervre vár” sor új párja átnézés nélkül maradt (tried.py végleges feladás); 22 HR (96 összes) kimerült render-kapu sor, főleg Parallax-nyitókép; kontakt-tömeges swap-fék 3+ óra; Brave 402 → nincs NINCS-ítélet.
- App: `regateStaleQueue` jegyzet-szabály; `retryPlanFor`/`retryFailedPlan` kevert lelet egy próbában + településképes nyitókép-tartalék + kimerült sorok bevonása; `MOCK_OWN_PHOTOS_OK_SQL` `TOWN_HERO_FALLBACK`; `refreshMock` megtartja a jelölést.
- Lánc (staging `~/rc-briefs/uj-lanc-hr/tolcser/`, uj-lanc-hr `ef51289`, `96bfdd8`): `kontakt/tomeges.sh`, `tried.py`, `replan.py`, `lanc.sh`, `honlapcheck/{kor.sh,hc-cand.sql,web_check.py}`; átállás `atallas-tolcser.sh check|go|rollback`; mérő `tolcser/meres-tolcser.py`.

## Módosított fájlok (repo)
- `src/generator/chainSupply.ts`, `src/generator/mockRefresh.ts`, `src/outreach/mockPhotoGate.ts`
- `scripts/chain-supply-check.mts`, `scripts/approval-chain-e2e.mts`
- `_planning/decisions/XXXX-hr-tolcser-a-lanc-nem-akad-el.md`, `MEMORY.md`, ez a jegyzet

## Nyitott
- `atallas-tolcser.sh go` (koordinátor) — a lógó kontakt-futást leállítja és azonnal újraindítja.
- App deploy (koordinátor) — a lánc-átállás sorrendje mindegy (egymástól független részek).
- Utána-mérés 6 órával mindkettő után: `python3 ~/rc-briefs/uj-lanc-hr/tolcser/meres-tolcser.py --hours 6`.
- DÖNTÉS: Brave nélküli NINCS-ítélet (keresési lefedettség) — a no_site HR leadek addig GYANUS-ok.
