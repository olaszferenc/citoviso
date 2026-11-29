# 2026-11-29 — Konzol-lassúság az új gépen: a fő szál fulladt le (riport, duplikátumok, lead-lista)

Session: `cit11d8a04b`. Brief: `~/rc-briefs/lass-s-g-20261129-003142.md` („olyan rohadt lassú a belső adminfelület … nézem a monitort”).
Tulaj: „Mehet” (éles CPU-profil), „Élesíts” ×2, „a minőség az prioritás”, „igen kérem!” (külön szál), „MEHET”.

## Mérés (élesen, citoviso-2, 8 vCPU)
- A 8 mag nem számított: a konzol EGY Node-szálon fut. A futó konzolról vett 60 mp-es CPU-profil (SIGUSR1 + inspector,
  utána bezárva): a fő szál ~30 mp-enként 6–8 mp-ig 100%; pg sor-feldolgozás 8,6 s + GC 8,9 s / 60 s.
- Előtte: `/` 1–16 s, `/duplicates` 0,3–28 s, `/report` 4–6 s, `/hub/*` 0,2–6 s, `/leads` 7–15 s.
- A `pg_stat_activity` (\watch 0.1, a konzol backendjeire szűrve) mutatta a tetteseket.

## Okok és javítás
1. Duplikátum-kereső: minden nyitott lead teljes `raw`-ja (élesen 25 s) + `countryOfLeads` ~40 ezer id-s IN-listával →
   csak a használt mezők, ország ugyanabból a sorból.
2. `countryOfLead(s)`: a teljes `raw` a `country`-ért → csak `raw->country`.
3. `getTreeFreshness`: minden Irányítópultnál `git` spawn (élesen nincs fő fa) → 60 s cache, fa nélkül kihagy.
4. `/report`: kétszer az összes kiküldés-tény minden kattintásra → ≤ 60 s SWR, csak a futó konzolban (szkriptek frissen).
5. `/leads`: kollátor minden összehasonlításnál (Név szerint 16 s), `Intl.NumberFormat` cellánként, fölösleges Date-ek →
   egy kollátor, formázó-cache, dátum SQL-ből ISO-szövegként (44 989 leaden 0 eltérés).
6. `/leads` külön worker-szálon (`leadListPool.ts`, `leadListWorker.ts`, `.boot.mjs` — a tsx a worker-be nem öröklődik),
   a kérés kontextusával; hiba → konzol-szál, 5 perc szünet; `CIT_LEADS_WORKER=0` kikapcsol.

## Minőség-igazolás
- Dev DB-n: duplikátum-jelöltek és országok bájtra azonosak.
- Éles DB-másolaton (`citoviso_perf_1129`, a session végén törölve): a lead-lista 6 nézetben (alap, összes, Név, fotó,
  Match, kizártak) és hu/en nyelven minden sor, fejléc, lap-alj azonos; a sorrend azonos, kivéve a holtversenyeket
  (azonos `created_at` µs-ra / kollációban azonos név), amelyeket a DB a régi kóddal is futásonként másképp adott.

## Élesítések
- `536ec2b8` (prod/20261129-0952): 1–4 + a `0f3320a6` dolgozós generálás elavult console-lead KB-szövegének javítása
  (a tudasbazis-or FLAG-je miatt), mások landolt munkájával (ADR-0513, Bábel 2 felirat).
- `2dd9fa97` (prod/20261129-1106): 5 + a HR tölcsér-javítás (ADR-0514).
- `4072ce41` (prod/20261129-1529): 6.
- Utána élesen: `/report` 0,4–0,65 s, `/duplicates` 0,16–0,3 s, `/hub/*` 0,2–0,5 s, `/` 0,3–1,9 s; a teljes lista
  Név szerint építése (13–23 s) KÖZBEN a `/hub/system` többnyire 0,3–0,8 s, egy-egy 1,5–2,2 s tüske; `/leads` maga 5,8–9 s.

## Módosított fájlok
`src/country.ts`, `src/console/duplicates.ts`, `src/console/treeFreshness.ts`, `src/console/reportData.ts`,
`src/console/openChannels.ts`, `src/console/server.ts`, `src/console/leadFilters.ts`, `src/console/data.ts`,
`src/console/views.ts`, `src/console/leadListPool.ts` (új), `src/console/leadListWorker.ts` (új),
`src/console/leadListWorker.boot.mjs` (új), `kb/entries/console-lead/entry.hu.md`, `MEMORY.md`.

## Nyitott
- A `/leads` saját ideje (5–9 s) a 18,9 MB HTML-ből jön (ADR-0188, lapozás nélkül); érdemben csak lapozás / fokozatos
  betöltés segítene — tulaj-döntés, nem nyúltam hozzá.
- A dev gép 11-29 délután tartósan load 20–35 (Plex-átkódolás + sessionök buildjei); a land így 40+ percig tartott.
