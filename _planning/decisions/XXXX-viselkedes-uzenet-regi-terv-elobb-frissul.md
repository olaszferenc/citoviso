## ADR-XXXX — Viselkedés-üzenet: régi tervre nem hív vissza, előbb frissül (a visszatérőkre visszakapcsolás előkészítése)

**Dátum:** 2026-12-05 · **Döntött:** tulaj (a koordinálón át: „Egyetértek, de minden ilyen régi fost nézzünk már át,
főleg itt a visszatérőknél, hogy ha kell, akkor az új motorral generáljunk újat, és akár ez is lehetne a kommunikáció
első körben. De általánosságban a visszatérőkre legyen visszakapcsolva az e-mailezés. Csak kérek három mintát, hogy lássam.”)

**Kontextus.** Az ADR-0439 viselkedés-üzenete 11-18 óta KI (58 üzenet ment ki 11-06 és 11-18 között). A 30 napnál régebben
megkeresett, azóta is visszajáró leadek tervei a régi lánccal készültek (render-kapu ítélet nélkül), vagyis az üzenet egy
olyan lapra hívná vissza őket, amely a mai kapukon elbukna.

**Döntés.**
1. Az üzenet NEVER-listáján új tétel: `stale_plan`. Akkor mehet, ha a lead élő linkjének MINDEN terve (a fő terv és a
   `prospect_variant` ikrei) a mai lánccal frissült, és átment (`sentLinkFresh`, a „Régi tervek frissítése” kolléga
   `src/generator/sentPlanRefresh.ts`-e). Addig a lead vár, a frissítés ugyanazon a linken történik. A küldés előtti
   újramérés is ezt nézi.
2. „A terved frissült” út előkészítve, KIKAPCSOLVA (`src/outreach/behaviorRefreshed.ts`): a kiváltó a terv
   `inputs.sentRefresh.at`-ja, a lista (`scripts/behavior-message.mts --refreshed`) megmutatja, ki kapná meg. Szöveg nincs:
   a tulaj szavait a koordinátor kéri el. Amíg a szöveg `null`, a kapcsoló hatástalan.
3. A saját megnyitás jelölője (`markOwnViewLinks`, `?sajat=1`) a viselkedés-üzenet horgonyos linkjeit is jelöli
   (`?b#kerdes`, `?b#inditas`, `?b&k=ar#ar`, a HTML-ben `&amp;`). Eddig ezek kimaradtak, így a tulaj másolataiban a lead
   élő linkje szerepelt, és a tulaj megnyitása a lead látogatásának számított.
4. Mintalevél a tulajnak: `scripts/behavior-message-sample.mts`. A mai kóddal, egy valódi lead adatával készül, csak az
   env-ben (`BEHAVIOR_SAMPLE_TO`) megadott címekre megy. A linkjei saját-megnyitás jelölésűek, a leiratkozó linkje
   hatástalan, List-Unsubscribe fejléc nélkül, platform-sávon megy. DB-be nem ír.

**Visszakapcsolás (a tulaj OK-ja után a koordinátor):** a konzol CRM → Viselkedés-üzenetek kapcsolója
(`setBehaviorEnabled`): KI→BE váltáskor a `since` = most, tehát csak a bekapcsolás utáni események számítanak. A tárolt
érték ma `since: 2026-11-06` („10 nap visszamenőleg”). Ezt a kapcsoló felülírja, kézzel NE írd vissza a JSON-t. Az
`escalation_followup` (KI) és a `nonopener_followup_daily_cap` (0) külön kulcs, a kapcsoló nem érinti őket. Csatorna:
e-mail vagy SMS, ADR-0439 szerint.

**Visszafordíthatóság:** 🔄 a `stale_plan` tétel egy sor. A „frissült” út nem küld semmit.
