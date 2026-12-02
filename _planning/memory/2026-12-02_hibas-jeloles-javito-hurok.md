# 2026-12-02 — „Hibás” jelölés a jóváhagyó lapon + javító-hurok (SUB `cit25c03ab6`)

Koordinátor: `cit96bd8170`, brief `~/rc-briefs/hibas-gomb-mock-20261202.md`. Terv: `assets/design-refs/console/hibas-jeloles/` (A változat, a tulaj jóváhagyta). Döntés: ADR-0537 (`_planning/decisions/XXXX-hibas-jeloles-a-jovahagyo-lapon-javito-szabaly-hurok.md`).

## Elvégezve
- §2b mock (A/B változat egy fájlban, valós minta-adat), ui-shot + Playwright; a tulaj az A-t választotta.
- Megvalósítás: „Hibás” gomb + lenyíló panel (9 kategória, hol látta, ok-címkék, kép- és cím-jelölés, megjegyzés, szabad szöveg, kliens- és szerver-oldali ellenőrzés), 8 mp-es visszavonás, „Javítás alatt” lista (vár → szabály készül → újragenerálva → újra a lapon / kizárva), „Javítva” címke + szabály-sáv, az új döntés lezárja a jelölést.
- Javító eszköze: `scripts/fix-marks.mts` (csomagok, felvétel, szabály, újratervezés a szabály által érintett leadekkel, kizárás).
- KB: `kb/entries/console-approval` új „Hibás” szakasza; i18n-katalógus frissítve.

## Ellenőrzés
- A lap valós renderje minta-adattal, Playwright 390px + asztali: panel, hibaüzenetek, Esc, POST-mezők; JS-hiba 0.
- DB-logika eldobható scratch DB-n (`citoviso_fm_scratch`, a dev sémájával): jelölés, kettős jelölés tiltása, visszavonás, felvétel után nincs visszavonás, szabály nélkül nincs requeue, requeue + érintett leadek, `raw.replan`, „újra a lapon”, lezárás, kizárás + disqualify; minden zöld. A közös dev DB-n csak a `fix_mark` tábla jött létre (CREATE IF NOT EXISTS, adat nem változott).

## Módosított / új fájlok
migrations/0173_fix_mark.sql, src/db/schema.ts, src/outreach/fixMark.ts, src/console/fixMarkViews.ts, src/console/approvalQueue.ts, src/console/server.ts, scripts/fix-marks.mts, scripts/kb-check.mts, kb/entries/console-approval/entry.hu.md, src/i18n/catalog.json, src/i18n/catalog-context.json, assets/design-refs/console/hibas-jeloles/*, _planning/decisions/XXXX-hibas-jeloles-…md, MEMORY.md.

## Nyitott
- A dedikált javító session indítása a koordinátoré (brief-vázlat a zárójelentésben).
- Élesítés külön tulaj-döntéssel (a 0173 migrációval együtt).
