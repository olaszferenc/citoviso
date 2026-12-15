## ADR-0616 — Kiküldés: a legjobb címforrás elöl, egyenletes ütem a munkaidőben

**Dátum:** 2026-12-15 · **Döntött:** Ferenc (a Productionön keresztül) · **Hatály:** 2026-12-16 08:00-tól

### Mi volt
- **Sorrend:** a kiküldő a sorból ebben a sorrendben választott: kért honlap → honlap-osztály (`DISPATCH_PRIORITY`,
  ADR-0409: honlap nélküli elöl) → van-e e-mail → `queued_at`. A cím forrása nem számított.
- **Ütem:** a napi keret a munkaidő-ablak elején egyben kiment (12-15: 75 levél 08:00 és 11:00 között).

### Mérés, amiből a döntés jött (élesen, 2026-12-15)
Az első gmailes levelek 150 perces megnyitása forrásonként:

| címforrás | 12-01..06 | 12-07..15 |
|---|---|---|
| saját honlap | 31% | 10% |
| névegyezéses postafiók | 33% | 8% |
| portál | 26% | 3% |

12-07-én minden forrás egyszerre esett. A portál a leggyengébb.

### Döntés
1. **Napi keret:** 60–90 hideg levél az ajanlat@-ről. A mai HU 50 + HR 25 = 75 marad.
2. **Újraküldés:** nincs.
3. **Címforrás-rang (`DISPATCH_SOURCE_RANK`)** a claim-sorrendben, az újraküldés-sor után és a honlap-osztály
   (`DISPATCH_PRIORITY`) ELŐTT:

   | rang | forrás |
   |---|---|
   | −1 | kért honlap |
   | 0 | saját honlap / saját domain / névegyezéses postafiók / név a honlapon |
   | 1 | a többi (web, Maps, napló nélkül) |
   | 2 | portál |

   Ezzel a honlap nélküli elsőbbsége (ADR-0409) egy rangon BELÜL érvényes, a rangok között nem.
4. **Egyenletes ütem (`pacedAllowance`):** egy ország csak annyit küldhet, amennyi a napi keretéből az ablakból
   eltelt idő arányában jár. Az első levél az ablak nyitásakor megy, az utolsó a zárás előtt.
   - Ha előrébb jár, az ország kimarad a körből, és egy későbbi tick viszi.
   - Az ablak a sor `send_window_from/to`-ja (HU 8–17).
5. **Mérés naponta 17:00-kor:** valódi megnyitás 24 órán belül, forrásonként.

Ellenőrzés: `scripts/dispatch-country-rotation-check.mts` (sorrend, rang, ütem).

### Kiegészítés 2026-12-15 este (Ferenc, Production útján)

- **A napi keret és a címforrás-küszöb BEÁLLÍTÁS, nem kód** („ha Ferenc 30-at mond, egy beállítás legyen”):
  `app_setting.outreach_day_max` = a nap összes hideg levele (friss + újraküldés), az országok a saját keretük arányában
  osztoznak rajta (HU 50 / HR 25 mellett a 10 = HU 7 + HR 3); `app_setting.outreach_source_max_rank` = a legrosszabb
  még küldhető címforrás-rang (0 = kért honlap, saját honlap / saját domain / névegyezéses postafiók / név a honlapon;
  1 = a portál kivételével minden; 2 = minden). Üres = nincs korlát (a korábbi működés). 12-16-tól: 10 és 0.
- **Keret-feltöltő újraküldés** (`src/outreach/resendFill.ts`): ha nincs kiküldhető friss sor, a nap maradékát egy
  ablakbeli (pl. 12-07..13), soha meg nem nyitott lead újraküldése tölti (ugyanaz a levél, a sáv fiókjáról); kizárva:
  válaszolt, leiratkozott, ügyfél, tervet nézett, bármely levelét megnyitotta, visszapattant, már kapott újraküldést,
  címszűrő. Az újraküldések a napi keretbe számítanak. Kapcsoló: `app_setting.outreach_resend_fill` =
  `ÉÉÉÉ-HH-NN..ÉÉÉÉ-HH-NN`; üres = KI. Ferenc 12-15 este: NEM indul (a beállítás üres marad).

### Kiegészítés 2026-12-15 késő este — az ablak-tartás sosem végleges (Production)

A 12-15-i A/D futás 17:00 után 33 friss, jóváhagyott sort `held`-be tett a küldési ablak okával, és ezek kiestek a
másnapi sorból. Szabály: ha a küldés CSAK az ablak miatt nem ment (`isWindowHoldNote`: „mock-megkeresés csak …
között megy ki”), a sor `queued` marad, a `queued_at` (helye) és a címforrás-rangja változatlan; a jegyzet
„ABLAKON KÍVÜL, visszatéve a sorba” előtagot kap. Minden kör eleje a korábban így tartott sorokat is visszateszi
(`requeueWindowHeld`). Mindkét írási út (kör, levél-felezés) ezt írja; kapu: `dispatch-country-rotation-check`.
