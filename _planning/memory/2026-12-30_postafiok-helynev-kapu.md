# Postafiók-helynév kapu: más ország helye (RULE 11) és idegen tájegység (RULE 12)

**Dátum:** 2026-12-28 – 2026-12-30 · **Session:** `citb2168332` (SUB, koordinátor: Production) · **Brief:** `~/rc-briefs/postafiok-helynev-kapu.md`

## Eset
- QA-1 12-28: „Agave Suites Szeged” ← agavesuiteschania@gmail.com (a krétai chaniai Agave Suites címe), named_mailbox.
- QA-1 12-30: „DolceVita”, Vinkovci ← istria.dolcevita@gmail.com (Isztria ~365 km), named_mailbox, forrás nélkül.

## Elvégzett munka
1. `7ee6359dd` (élesen prod/20261228-2321): `mailboxTownMismatch.otherTownInMailbox` más ország VÁROSAIT (OSM place=city|town, új `src/countryLexicon/towns/<cc>.json`) és tájszavait (landscapeWords) is olvassa, 35 km-en túl → `foreignMailboxReason` (tulaj lapja + küldés-kapu, élőben). NAMED_MAILBOX_RULE 11.
   A teljes falulista 7 hamis találatot adott (Berek, Varos, Porti, Milina, Gravia, Palma) → csak városok.
2. `4cf0a3392` (élesen prod/20261230-0124): új `src/scraper/mailboxRegion.ts` + `src/countryLexicon/areas/<cc>.json` (tájszavak + horgony-települések; homonimánál a táj magjához legközelebbi pont). Ha a lead 30 km-en belül van egy horgonyhoz, az a saját tája. A `namedMailboxEvidence` nem ad névegyezést. NAMED_MAILBOX_RULE 12.
3. Vak mérés élesen (csak olvasás): 11 808 held/queued/sent sor → 1 találat (Agave), 0 téves; 2 863 named_mailbox → 58 visel tájszót, 1 találat (DolceVita), 0 téves.
4. Újraítélés élesen: mindkét emelés után az első futtatói kör (~2,5 perc) végzett; Agave és DolceVita bizonyítéka visszavonva (tried rule 12), a küldés tartja.

## Módosított fájlok
`src/scraper/mailboxTownMismatch.ts`, `src/scraper/settlementGazetteer.ts`, `src/scraper/mailboxRegion.ts` (új), `src/scraper/contactEvidence.ts`, `src/countryLexicon/towns/*.json` (új), `src/countryLexicon/areas/*.json` (új), `scripts/public-body-mailbox-check.mts`, `scripts/contact-evidence-check.mts`.

## Nyitott
- A régi szabályú névegyezések nagy része (~2600) nem küldésre váró lead: a futtató csak akkor nézi, amikor a lánc elé kerül; a küldés addig tartja.
- Új ország: `towns/<cc>.json` + `areas/<cc>.json` kell.
