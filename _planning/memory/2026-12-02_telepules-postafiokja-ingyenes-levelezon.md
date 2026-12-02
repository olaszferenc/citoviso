# 2026-12-02 — A település postafiókja ingyenes levelezőn és a település honlapján (ADR-XXXX)

- **Kérés:** koordinátor `cit96bd8170` (a minőségi kolléga második jelzése: igarphiv@gmail.com, nemesbuk8371@gmail.com, varvolgy@t-online.hu).
- **Elvégezve:**
  - ④ szabály: település neve ± hivatali rövidítés ± irányítószám, ingyenes vagy szolgáltatói levelezőn.
  - ⑤ szabály: a település hivatalos honlapján szereplő cím, a Wikidata P856 adataiból gyűjtött adatfájl alapján.
  - A lead helye (város, pont) minden e-mail-kapuhoz eljut.
- **Fájlok:**
  - `src/scraper/publicBodyMailbox.ts`, `src/scraper/foreignMailbox.ts`
  - `src/outreach/sharedContactGate.ts`
  - `src/console/{approvalQueue,leadContactRules,data}.ts`
  - `src/countryLexicon/{hu,hr}.json`, `src/countryLexicon/townOfficeMailboxes/{hu,hr}.json`
  - `scripts/town-office-mailboxes-build.mts`, `scripts/public-body-mailbox-check.mts`
- **Mérés (prod, olvasva):**
  - HU: (a) 15, (b) 53; a lapon 6, már kiment 3.
  - HR: (a) 3, (b) 1; a lapon és kiment: 0.
- **Nyitott kérdések:**
  - A címlista egyszeri gyűjtés. Frissítése kézi újrafuttatás, ütemezés még nincs.
  - Új ország bekapcsolásához Wikidata-lekérdezés kell a gyűjtőbe.
