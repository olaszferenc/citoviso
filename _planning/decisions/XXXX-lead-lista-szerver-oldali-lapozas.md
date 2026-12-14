## ADR-XXXX — A lead-lista szerver-oldalon lapoz: 100 sor egy lapon, a szűrés az egész állományon (2026-12-14)

- **Státusz:** elfogadva (a tulaj szava, 2026-12-14: „javítsd azt is mert így használhatatlan.”)
- **Felülírja:** ADR-0188 ① pontját („Nincs lapozás”). Az ADR-0188 maga halasztotta a kérdést: „ha több száz vagy ezer lesz akkor azt majd kezelni kell”. A többi pontja (EGY „?”, egysoros fejléc, a darabszám egy sorban a tábla alatt) marad.
- **Érinti:** `src/console/data.ts` (`LEAD_PAGE_SIZE`, `LeadQuery.page`, `LeadListResult.paging`, `buildLeadListResult`), `src/console/views.ts` (`leadsPage`: lapozó + darabszám-sor; `leadFacets`, `leadFacetOptionsHtml`, `colFilter` lusta listája, `LEAD_FACET_INLINE_MAX`; `qs` a lapot csak kérésre viszi), `src/console/server.ts` (`GET /leads?page=`, `GET /leads/options`), `src/console/leadListPool.ts` + `leadListWorker.ts` (a szűrő-lista is a lista szálán épül); őrök: `scripts/lead-list-plan-check.mts` ②, `scripts/lead-filter-label-check.mts`; terv: `assets/design-refs/console/lead-list/README.md` ②″; súgó: `kb/entries/console-leads`.

### Mérés
- Élesen (2026-12-14, 1a0b8daba után): 93 368 lead, a `/leads` minden leadet egy HTML-ben küldött (~26 MB); a sorok pillanatképből jöttek (45 ms), a böngésző a dokumentumtól állt.
- Dev-en (7 853 lead): az összes egy lapon 11,7 MB; ~1,5 KB/sor. A Település-szűrő élesen 6 582 értéket kínál — opciónként ~170 bájt, azaz ~1,1 MB minden lapon akkor is, ha a sorok lapozva jönnek.

### Döntés
1. **Egy lapon legfeljebb 100 sor** (`LEAD_PAGE_SIZE`). A szűrők, a név-keresés és a rendezés továbbra is a szerveren, az EGÉSZ állományon futnak; csak a kiküldött sorok szelete változik. A szűrő-opciók darabszámai is a teljes találati halmazt számolják.
2. **Az URL őrzi a lapot és a szűrőt** (`?page=N` + a meglévő szűrő-paraméterek): vissza-gomb, megosztható link. Szűrő, rendezés, nézetváltás, ügyfél-szűrő → 1. lap; a túl nagy lapszám az utolsó lapot adja.
3. **A lapozó a konzol meglévő mintája** (`ctbl-pager`, Bizonylatok-lista): sima linkek, JS nélkül is megy; a tábla alatt, a darabszám-mondattal egy sávban. A mondat: „1–100. sor a N találatból — M aktív lead közül.” (szűrő nélkül: „1–100. sor, összesen N.”).
4. **A 300-nál több opciós szűrő listája a felugró megnyitásakor töltődik** (`GET /leads/options?col=…&<ugyanaz a lekérdezés>`, a lista szálán). A kipipált értékek mindig a lapon vannak, így a szűrő-űrlap nem veszíti el őket.
5. **A név-keresés javaslatlistája** a találati halmaz első 500 neve (a keresés maga az egész állományon fut).

### Miért
A tulaj nem tudta megnyitni a listát. Virtualizáció helyett lapozás: a konzolban van rá minta, JS nélkül is működik, és a lap mérete a lapmérettel arányos, nem az állománnyal.

### Visszafordíthatóság
🔄 A `LEAD_PAGE_SIZE` egy konstans; a lapozó kivétele egy commit.
