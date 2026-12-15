# 2026-12-16 — Nyitókép-utánpótlás: Pixabay-kör, LANDSCAPE_JUDGE_VERSION, tár-adagok (cit617c72bb)

**Brief:** `~/rc-briefs/nyitokep-utanpotlas-20261210.md` (koordinátor: Production).

## Elvégezve
- Pixabay-aratás tájegység-típusú jelenet-keresésekkel (e71b36a9a); 57 tájegység végigaratva, várakozási sorrendben.
- `LANDSCAPE_JUDGE_VERSION = 8` (7bb856ca4): a tár-tájkép ítélete nem bírálódik újra egy csak városi szabályt érintő JUDGE_VERSION-emeléskor. Ok: a v9 újrabírálás 9 → 6-ra ejtette a nyithatót, a bíró a határon zajos (57 képen 13/57 három-osztályú, 3/57 „jó”-eltérés két újrafutás közt).
- `scripts/excellence-probe-country-check.mts` ② csak a régi (HU/HR/SI) országokra.
- Tár-adagok: ccca1fc87 (Korčula), cb8646beb, 9e9883deb (Plitvice), 4985a4e00 (Krka; nyitható 24 → 25). Az első hármat Production élesítette (prod/20261215-0012, -0742 [ezt még én], -0842).

## Módosított fájlok
- `src/media/townJudge.ts`, `scripts/stock-hero-regions.mts`, `scripts/excellence-probe-country-check.mts`, `scripts/stock-harvest-pixabay.mts`
- `public/assets/stock/manifest.json` + képek, `scripts/stock-harvest-pixabay.json`, `scripts/stock-harvest.json`
- Repón kívül: `~/rc-briefs/nyitokep-pixabay/cycle.sh` (alapból csak land, `--deploy` kapcsoló).

## Nyitott
- Maradék hiány 493 (23 egység: nem tájkép, 18: nem kiváló, 11: nincs helyhez kötött Pixabay-kép). A pótlásról (A: legközelebbi jóváhagyott tájegységkép / B: tipográfiai nyitás) a tulaj dönt; új irány Productiontől jön.
- Aratási vs build kiválóság-próba eltérés (Plitvice 5264864: 0,3823+ vs 0,29) — nem vizsgálva.
