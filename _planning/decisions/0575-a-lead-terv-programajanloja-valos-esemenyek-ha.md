## ADR-0575 — A lead-terv programajánlója: valós események, ha a heti gyűjtésben vannak; a minta nem ígér dátumot és forrást (2026-12-06)

**Dátum:** 2026-12-06 · **Státusz:** elfogadva (megvalósítva, élesítés a koordinátoré) · **Kapcsolódó:** ADR-0214 (heti
programajánló), ADR-0218 ① ③ (kitöltött minta), ADR-0300 (dátum nélküli minta, „Minta” címke), §B.17, CLAUDE.md §2c.
Kontraktus: `assets/design-refs/public-site/programajanlo/minta/README.md`.

**Kontextus.** A koordinátor 12-06-án jelezte, a QA-2 teljes lapos mintáiból: az Apartman Németh és az Ulics
Vendégház tervében a „Programok a környéken” blokk felirata ezt ígérte: „a következő két hét valós eseményeit
Zalacsány 30 km-es körzetéből, dátummal és forrással”. Alatta dátum és forrás nélküli program-típusok álltak,
mindkét lapon ugyanazok. Mérés élesen, csak olvasva (12-06): a tulaj lapján 146/146 terv mutatta ezt a feliratot.
53 tervnél lett volna valós esemény 30 km-en belül. A heti gyűjtés nem áll (az utolsó futás 12-02, 638 kész futás
30 nap alatt), de csak a vevők körzetét gyűjti, mert településenként fizetős.

**Döntés.**
1. **Valós események, ha vannak.** A lead-terv renderelésekor (`generateEngine`, `mockRefresh`) a
   `src/events/leadPrograms.ts` kiolvassa a heti gyűjtés eseményeit (`local_event`) a lead 30 km-es körzetéből a
   következő 14 napra. Ha van ilyen, a terv a jóváhagyott A blokkot mutatja, ugyanazzal a szabállyal, mint a vevőé:
   - minden sor dátummal és forrással;
   - a saját település „Helyben”, a többi km-rel;
   - a 10 legközelebbi esemény, dátum szerint rendezve.

   Az adat csak a renderhez kell, a tárolt `siteData`-ba nem kerül.
2. **A terv pillanatkép.** Minden valós sor viseli az utolsó napját (`data-cit-ev-end`). A megnyitáskor a runtime
   (`dropExpiredPrograms`) kiveszi a lejárt sorokat. Ha egy sem marad, a blokk a `<template>`-ben hozott jelölt
   mintára vált, a „Minta” címkével. JS nélkül a render napi sorok maradnak.
3. **Ha nincs valós esemény,** a blokk marad (ADR-0218 ①), a tételek „Minta” címkét kapnak (ADR-0300), és a mintán
   nincs bevezető mondat. Új mondat azért nem került a helyére, mert minden nyelvi csomagban fordítás nélkül, magyarul
   állna; a „Minta” címke és a sorok már le vannak fordítva.
4. **A gyűjtés köre nem változik.** Leadekre nem gyűjtünk, mert az fizetős. A lead tehát csak ott kap valós
   eseményt, ahol a körzete átfed egy már gyűjtött vevői körzettel.

**Vak mérés (§2c),** élesen, csak olvasva, 40 eddig nem látott leaden (26 HU, 14 HR):
- 12 lead kap valós sorokat; mind a 12 jó (van forrása, a dátum a 14 napos ablakban van, 30 km-en belül), gyenge 0, rossz 0;
- a többi 28 a jelölt mintát kapja, ígérő felirat nélkül.

**Őrök.** `scripts/module-render-check.mts` (land-blocking):
- a mintán nincs dátumot vagy forrást ígérő felirat;
- a sor-szabály ellenőrzése: csak a 30 km-es körből, csak forrással, Helyben, a 10 legközelebbi, dátum szerint;
- a pillanatkép-sorok dátummal, forrással és lejárat-jellel jönnek, a minta csak a `<template>`-ben van, és élesre
  egyik sem szivárog.

**Kiegészítés (2026-12-06, koordinátor: „ne kézi mockRefresh legyen élesen: kösd a lánchoz szabályként”):** a terveket nem
kézzel rendereljük újra, hanem a lánc maga. Szabály-bélyeg: `MOCK_PROGRAMS_RULE_STAMP` (`inputs.programsRuleAt`). Ezt
mindkét render írja (`generateEngine`, `refreshMock`). A `MOCK_PROGRAMS_STALE_SQL` szerint a diszpécser frissítő lépése
(`refreshStaleQueue`) és a pár 2. terve (`secondPlanOf` → due) minden ez alatti várakozó tervet újrarenderel. A tulaj
lapján állókat is, és azokat elsőként (`PAGE_FIRST_ORDER` rétege). A tulaj élő Mehet-je marad (`MOCK_OWNER_KEPT_SQL`).
Az újrarenderelt terv visszamegy a gépi kapuhoz, és onnan tér vissza a lapra. Őr: `scripts/chain-supply-check.mts`.
