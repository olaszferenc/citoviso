## ADR-XXXX — Feladónév-mérés: fele az ország személyneve, fele „Citoviso” (2026-12-11)

**Dátum:** 2026-12-11 · **Státusz:** elfogadva (megvalósítva) · **Kapcsolódó:** ADR-0462 (kísérlet-motor), ADR-0521
(országonkénti feladónév), ADR-0529 (országos postafiók), a 12-06-i „mindig az ország személyneve” szabály
(`src/email/sender.ts` `coldDisplayName`). Brief: `~/rc-briefs/felado-ab-20261211.md`.

**Kontextus.** A tulaj 12-11-én a Production-koordinátoron át: „mérjünk: mostantól fele - fele menjen országos egyedi név és
citoviso. Hátha van eltérés”. Élesen mérve: a válaszok és a tervnézések 11-30 óta visszaestek (11-16-i hét 1189 levél / 21
válasz → 12-07-i hét 443 / 2). Ez egybeesik azzal, hogy 12-06 óta minden hideg levél feladójában az ország személyneve áll.
A kísérlet-motor „sender” dimenzióját 12-06-án kivezettük, a katalógusa és a statisztikája a DB-ben maradt.

**Döntés.**
1. **Fix 50/50, nem Thompson.** Minden hideg levél (minden ország) feladóneve két ág egyike: `orszag_nev` = az ország
   személyneve (a mai levél, kontroll), `citoviso` = „Citoviso”. A cím (az ország postafiókja), az aláírás és a szöveg
   mindkét ágon azonos, csak a From neve más.
2. **Leadenként egyszer sorsolva, rögzítve.** A sorsolás a lead azonosítójából jön (`senderArmDraw`, tehát a jóváhagyó lap
   előnézete ugyanazt mutatja). Az első levéllel együtt az `outreach_send_variant`-ba íródik (dimenzió: `sender`). Minden
   későbbi levél ezt az ágat kapja a küldési ponton (`personalizeMessage` → `withSenderArm`): a nem-nyitó levél, a válasz,
   a próba- és belépő-levelek is.
3. **A mérés előtt már megírt lead kimarad.** Ha a leadnek van korábbi címkézett levele, az ország személynevét kapja, és nem
   rögzül ága. Már látta azt a nevet, tehát nem tiszta minta.
4. **Új ágak, régi sorok félre.** A 0188-as migráció két új katalógus-sort ad (`orszag_nev` kontroll, `citoviso`). A régi
   sender-sorok (`control`, `szemelyes`, …) kikapcsolva maradnak a DB-ben, mert más nevet jelentettek.
5. **Az őr csak jelez** a két ágon, nem kapcsol ki (a fele-fele a tulaj döntése). Kézi vészfék: az `outreach_variant.enabled`
   egyik ágon false → minden új lead a másik ágat kapja.
6. **Riport:** Riport › Kísérletek „Feladó” sora a két ágat mutatja (küldés, levélnyitás 24 óra, link 72 óra csak az érett,
   ≥72 órás leveleken, válasz, leiratkozás). Az ország-sávval országonként is szűrhető.
7. Ország saját személynév nélkül a „citoviso” ágon sem küld. A mérés nem nyit meg új országot.

**Következmény.** Kb. 3 nap múlva, ha mindkét ágon legalább 150 érett levél van, a két ág számait a koordinátor kapja meg. A
győztes ág véglegesítése a tulaj döntése.
