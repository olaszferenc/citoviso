# 2026-12-07 — Kiküldési napok levéltípusonként az ország-adminban (cit856e3697, zárás)

## Elvégezve
- A tulaj kérése (12-05): „az ország adminban a kiküldési napokat is lehessen beállítani, hogy a hét melyik napján menjen ki levél.” A mock három változatából a tulaj a „B”-t választotta (12-06): minden levéltípus külön nap-sort kap.
- Az Országok › Kiküldés fül „5. Kiküldési napok” kártyáján öt nap-sor van: hideg első levél, nem nyitóknak szóló levél, próba-levelek, viselkedés-üzenet, eszkalációs emlékeztető. Soronként „H–P” és „Minden nap” gomb, „heti N nap” és a „Következő:” nap látszik. Nap nélküli sor nem menthető.
- A 0185 migráció négy oszlopot ad: `nonopener_weekdays`, `trial_weekdays`, `behavior_weekdays`, `escalation_weekdays`. Az alapérték a mai működés, ezért semmi nem mozdul. A levelek órája `leadClock.letterDaysOf`-ból számol; a `weekdaysOnlyOf` vágás megszűnt. Az őr a `dispatch-settings-check` ⑥, és a `weekend-trial-check` bővült.
- ADR-0576. Landolva: 3782297d (IGAZOLTAN FENT). Élesítésre átadva a koordinátornak (cit96bd8170-bb).
- Az adatmodellt a cit2fe66e73-mal egyeztettem (hétvégi próba, 48962b5c).

## Mellékszál
- 12-05 este a watchdog balance-költözése (B→A) három SUB-ot „Branched session” névvel hagyott, felhő-híd nélkül. Kettőt `/rename`-mel visszaneveztem; a c5d2ddc9-hez az OF kérésére nem nyúltam. A hibát jelentettem az OF-nak, aki egy briefben vette fel.
- A tulaj 12-06-i döntése: a súgó semmit nem állít meg; helyette heti gépi egyeztetés fut. A megvalósítást a 🔴 SUB „Súgó heti egyeztetés” (cit7a9a35b7) vitte. A kiküldési napok súgó-képe ezért utólag jön.

## Módosított fájlok
migrations/0185_letter_weekdays.sql, src/country.ts, src/db/schema.ts, src/outreach/leadClock.ts, src/outreach/nonOpenerFollowup.ts, src/trial/escalation.ts, src/countryDispatch.ts, src/console/countryHub.ts, src/console/countryData.ts, src/console/server.ts, src/i18n/catalog.json, src/i18n/catalog-context.json, scripts/dispatch-settings-check.mts, scripts/weekend-trial-check.mts, scripts/country-layer-check.mts, scripts/nemzetkozi-b-e2e.mts, scripts/kb-check.mts, kb/entries/console-countries/entry.hu.md, kb/entries/console-outreach-draft/entry.hu.md, assets/design-refs/console/kikuldesi-napok/, _planning/decisions/0576-kikuldesi-napok-leveltipusonkent-az-orszag.md, MEMORY.md

## Nyitott
- Élesítés: a koordinátoré.
- Súgó-kép (out-tab.png): a heti súgó-kör hozza.
