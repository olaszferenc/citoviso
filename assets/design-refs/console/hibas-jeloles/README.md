# „Hibás” jelölés a jóváhagyó lapon — JÓVÁHAGYOTT TERV (2026-12-02)

**Jóváhagyta:** a tulaj, 2026-12-02, a koordinátoron át (cit96bd8170): „A) Lenyíló kell.” A többi nyitott pontban
a javaslat maradt (9 kategória, „Hol látod?” sor, 8 mp-es visszavonás, „Javítás alatt” a bal lista alatt).
**Terv:** `terv.html` (önhordó, működő mock; a benne lévő „B · oldalsó / alsó lap” változatot a tulaj ELVETETTE,
csak összehasonlításra maradt benne). Képek: `terv-desktop-panel.png`, `terv-mobil-panel.png`,
`terv-desktop-kuldes-utan.png`.
**Megvalósítás:** `src/console/fixMarkViews.ts` (felület), `src/outreach/fixMark.ts` (adat + hurok),
`scripts/fix-marks.mts` (a javító eszköze), `migrations/0173_fix_mark.sql`, ADR-XXXX.

## Mit KÖT a terv (elvárt viselkedés, nem stílus-javaslat)

1. **Harmadik gomb a döntési sorban:** „Mehet” · „Nem mehet ki” · **„Hibás”** (figyelmeztető szín). Telefonon a három
   gomb egy sorban, egyenlő szélességgel; a honlap-jelvény alattuk.
2. **A változat — lenyíló panel:** a „Hibás” a döntési sor ALATT nyitja a „Mi a hiba?” panelt, a terv lejjebb csúszik.
   Újabb koppintás, „Bezár”, „Mégse” vagy Esc zárja; zárva semmi nem mentődik.
3. **„Hol látod?”:** 1. terv / 2. terv / Mindkét terv / Levél — alapból az éppen nézett fül.
4. **Kilenc kategória, több is választható:** Rossz főkép · Rossz / idegen képek · Nem ez a szállás · Rossz e-mail /
   kontakt · Hibás név / cím / adat · Kitalált vagy hibás szöveg · Rossz nyelv / ország · Megjelenés / elrendezés
   hibás · Egyéb. Kijelölt kategóriánként doboz: gyors ok-címkék, opcionális rövid megjegyzés.
5. **A hibás elem kattintással:** Rossz főkép → a nyitókép (alapból jelölve); Rossz / idegen képek → a terv képei
   (koppintásra piros keret + X); Rossz e-mail → a lead címe (alapból jelölve, áthúzva).
6. **Szabad szöveg** („Bármi más (nem kötelező)”).
7. **Hibaüzenetek:** kategória nélkül nem küldhető („Jelölj meg legalább egy hiba-kategóriát.”); „Egyéb” megjegyzés
   nélkül nem küldhető (a mező piros). A szerver ugyanezt ellenőrzi.
8. **Küldés után** a lead lekerül a lapról, a szűrt lista következő leadje nyílik; alul 8 mp-ig „… javításra küldve”
   sáv **„Visszavonás”** gombbal.
9. **„Javítás alatt”** (mellette a nyitott jelölések száma) a bal lista alatt (telefonon a lista alatt), a fülsorban számmal: név, mikor, kategóriák,
   négylépéses sáv **vár → szabály készül → újragenerálva → újra a lapon**, kizárásnál **kizárva** + hová került.
   Koppintásra a részletek (hol, mit jelölt, megjegyzés, szabály).
10. **Visszatérés:** a javított lead a listán „Javítva” címkét, a fejében zöld sávot kap (mit jelölt + a szabály).
11. **A folyamat 1–2 mondatban**, halványan a panel alján: a jelölés a javító sessionhöz megy, ÁLTALÁNOS szabály lesz
    belőle, utána újragenerálás és vissza a lapra; kizárásnál a megfelelő helyre kerül.
