# 2026-12-02 — Hivatali e-mail nem kontakt; a csak-településnév és a pontjától messze eső város nem egyezés (SUB `cit74042cf5`)

Koordinátor: `cit96bd8170`, brief `~/rc-briefs/hivatali-email-nem-kontakt-20261202.md`. Döntés: ADR-0535 (`_planning/decisions/XXXX-hivatali-email-csak-telepulesnev-nem-szallas-egyezes.md`).

## Elvégezve
- Diagnózis élesen (olvasva): a „Kocsér” (`1dd93031`) nevét a Magellan-felderítés hozta a Maps-ből (11-16). A `jegyzo@kocser.hu` címet Neo írta be kurátorként 11-25-én, és a mentés a 11-29-es „városháza futtathat hostelt” kivétel miatt átengedte.
- Szabályok (országonkénti adat + településlista): `publicBodyMailbox.ts`, `lodgingMatch.ts`, `settlementGazetteer.ts`. Bekötve: kurátori mentés, scrape-szűrő, jóváhagyó lap, küldés-kapu, hideg küldés.
- Őr: `scripts/public-body-mailbox-check.mts` (mutációval igazolva), pre-commit kapu.

## Módosított / új fájlok
src/scraper/{publicBodyMailbox,lodgingMatch,settlementGazetteer}.ts (új), src/countryLexicon/settlements/{hu,hr}.json (új), src/countryLexicon/{hu,hr}.json, src/scraper/{foreignMailbox,enrichWebSearch,enrichContact,enrichPortal,reenrich}.ts, src/console/{approvalQueue,leadContactRules,data}.ts, src/outreach/{sharedContactGate,sendBatch}.ts, scripts/{public-body-mailbox-check,foreign-mailbox-check}.mts, hooks/pre-commit.

## Mérés
Az ADR táblázatában: HU 488 érintett (4 a lapon, 24 már kiment), HR 137 (0 / 0).

## Nyitott
- A lánc saját kontaktkeresője (`~/rc-briefs/uj-lanc*/kontakt/lib.mjs`, a repón kívül) a `chainKontaktMuniHostRegex`-et olvassa, az új kulcsokat nem. A beírt címet a kurátori mentés úgyis elutasítja, de a lánc keresés közben is vethetné. Ez a lánc gazdájának szól.
- Az Overpass a HU-lekérdezésnél túlterhelt volt, ezért a HU-lista a Wikidatából jön (KSH-kód). Új ország esetén ugyanígy adatfájl kell.
