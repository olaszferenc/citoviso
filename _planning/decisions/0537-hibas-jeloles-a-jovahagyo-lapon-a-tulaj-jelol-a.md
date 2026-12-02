## ADR-0537 — „Hibás” jelölés a jóváhagyó lapon: a tulaj jelöl, a javító általános szabályt ír, a lead újratervezve visszajön

- **Dátum:** 2026-12-02
- **Státusz:** elfogadva (tulaj 12-02: „Igen, mehet a terv.”, majd „A) Lenyíló kell.”; koordinátor `cit96bd8170`, brief `hibas-gomb-mock-20261202.md`; SUB `cit25c03ab6`)
- **Jóváhagyott terv:** `assets/design-refs/console/hibas-jeloles/` (A változat, README köti a viselkedést)
- **Érinti:** `migrations/0173_fix_mark.sql` (új tábla), `src/db/schema.ts`, `src/outreach/fixMark.ts` (új), `src/console/fixMarkViews.ts` (új), `src/console/approvalQueue.ts`, `src/console/server.ts`, `scripts/fix-marks.mts` (új, a javító eszköze), `scripts/kb-check.mts` (nézet-csoport), `kb/entries/console-approval/entry.hu.md`, `src/i18n/catalog*.json`.

### A jelzés
A tulaj (12-02): „Rengeteg hibázási tételt látok a jóváhagyandó kiküldéseknél… a „mehet”- meg „nem mehet ki” gomb mellett valami hiba… megjelölést… kattintgatással megjelölni a hiba kategóriákat, okokat? A rendszerben az erre dedikált javító session: átnézni és szabályba rögzíteni… Újra sorba teszi generálásra vagy javításra.” A „Nem mehet ki” csak lezárta a leadet: a hiba oka sehol nem rögzült, a gép nem tanult belőle, és a következő hasonló leadnél ugyanaz jött.

### Döntés
1. **Harmadik döntés a lapon: „Hibás”.** Kilenc kategória (több is), hol látta (1./2. terv, mindkettő, levél), kategóriánként gyors okok, opcionális megjegyzés, a hibás elem kattintással (főkép, a terv képei, az e-mail-cím), szabad szöveg. Kategória nélkül, illetve „Egyéb” megjegyzés nélkül nem küldhető (a lap és a szerver is ellenőrzi).
2. **A jelölés leveszi a leadet a lapról, de nem dönt róla.** A kiküldési sor `held` marad, jegyzete `FIX_MARK_HOLD_NOTE`; a lánc egyetlen lépése sem veszi fel ezt a jegyzetet. A tulaj 8 mp-ig visszavonhatja (a szerver 120 mp-ig, és csak amíg a javító fel nem vette): ilyenkor a régi jegyzet áll vissza.
3. **A javító ÁLTALÁNOS szabályt ír (§2c), nem a leadet javítja.** A javító session a `scripts/fix-marks.mts` csomagjaiból dolgozik (lead + terv-azonosítók + kategóriák + jelölt elemek), a szabályt a választóba, a kapuba vagy a generátorba teszi, és új, eddig nem látott ≥20 elemű vak mintán igazolja. Kézi csere, lead- vagy település-specifikus javítás tilos.
4. **Újragenerálás = a meglévő újratervezési út.** A `requeue` ugyanazt teszi, mint a `replanUnfitQueue`: a lead tervei `rejected`, `lead.raw.replan` (`route: "fix"`, `fixMark`), a sor `REPLAN_NOTE`-tal vár; a lánc `replan.py`-ja leveszi a próbált listákról, a fő terv újratervezi, a kitöltés átállítja a sort, a gépi kapu után a lead visszakerül a lapra. Nem csak a jelölt lead: a `--also` minden olyan leadet újratervez, amit a szabály érint (csak még nem küldött, `held` sort, és soha nem egy másik tulaj-jelölés alatt állót).
5. **A tulaj végig látja:** „Javítás alatt” lista (vár → szabály készül → újragenerálva → újra a lapon, illetve kizárva + indok), a visszatért lead „Javítva” címkét és a szabály szövegét kapja; az új döntése (Mehet / Nem mehet ki) lezárja a jelölést (`done`).
6. **Kizárás, ha nem szabály-hiba** (nem szállás, puszta településnév…): `exclude` → a sor `cancelled` az indokkal, `--disqualify`-jal a lead `disqualified`; a lista mutatja, hová került. A javító dönt, a tulajhoz nem megy vissza kérdés.
7. **A javító session indítása a koordinátoré;** a kód semmit nem indít és semmit nem küld.

### Adat
`fix_mark`: `lead_id`, `artifact_id` / `alt_artifact_id` (a nézett két terv), `seen_in`, `categories` (jsonb: `k`, `tags`, `note`, `items`), `free_text`, `status` (waiting · rule · requeued · excluded · done), `rule_text`, `outcome`, `marked_by`, `fixer`, `prev_note` (visszavonáshoz), időbélyegek. Az „újra a lapon” nem tárolt állapot: a `requeued` jelölés, amelynek leadje a lapon áll.
