## ADR-XXXX — Modulok és díjak: csomag-lépcső, egy szám fent, 7 napos ingyenes modul-kipróbálás

- **Dátum:** 2026-11-29
- **Státusz:** elfogadva (a terv) — tulaj: „B. maradhat a 7 napos” (2026-11-29, brief `~/rc-briefs/modulok-20261129-094408.md`, session `cit712a6242`). A megvalósítás külön lépés.
- **Forrás:** tulaj (a horvát vonal tesztje után: „a Tanentnek teljesen átláthatatlan, hogy mi van megvéve, mi nincs megvéve, mi mennyibe kerül”); terv: `assets/design-refs/tenant-admin/modulok-dijak/` (`approved.html` + README, ez a KONTRAKTUS)
- **Érinti (tervezett):** `src/server/adminViews.ts` (`modulesSection`, `trialModulesTab`), `src/modules.ts` (modul-leírás mezők), `src/packages.ts`, `src/tenant/editor.ts` (`renderTenantModulePreview` minta-kitöltés), `src/server/modulePreview.ts`, új migráció (kipróbálás), lejárati időzítő + levél, súgó (KB)

### A baj (mérve a kódból, 2026-11-29)
- A fizetett Modulok lap **sehol nem nevezi meg a csomagot**: a `subscription`-ben nincs csomag, csak a rendelésnél (`order_intent.preset`).
- **Próba alatt a Modulok lapon nincs egyetlen ár sem**; a „Megrendelem” az adminból kivisz a külső konfigurátorba.
- Az Áttekintés előfizetés-kártyáján nincs összeg.
- Éves nézetben az árak egy része egység nélkül állt („+10,00 €”), görgetés után nem derült ki, havi vagy éves.
- A megvásárolható modulnál nem volt konkrét leírás, és nem lehetett kipróbálni.

### A döntés
1. **Egy szám és a csomag neve fent:** díj = alapdíj + modulok a bérlő pénznemében; alatta „<csomag> csomag + <külön modulok>” (a legnagyobb teljesen meglévő csomag a `package_module` szerint; különben „Egyedi összeállítás”).
2. **Havi/éves ragadós sáv**, minden árnál egységgel (`/hó`, `/év`, `egyszer`). A váltó megjelenítés; a fizetési időszak váltása a meglévő úton marad.
3. **Csomag-lépcső:** a három csomag egymás mellett (mobilon fülek), az övé kiemelve, „Erre váltok” különbözettel, a külön vett modul „+ külön” jellel.
4. **„A csomagon kívül megvásárolható modulok”:** csak a fejléc kiemelt. Soronként „Megnézem az oldalamon” + „Részletek”, ami a sorban nyílik le (mit kap, mit kell beállítani, mennyibe kerül). Oldalpanel és sötétítő réteg nincs.
5. **„Megnézem az oldalamon” marad (ADR-0089)**, és **minden** modulnál minta-adattal töltődik fel, ami hiányzik. A „Miért Önt válasszák” is mintát kap a mai „beállítás után jelenik meg” szöveg helyett. A MINTA-jel marad.
6. **ÚJ: 7 napos ingyenes kipróbálás** előfizetőnek, modulonként egyszer: azonnal él, a díjban nem szerepel, a 7. nap végén terhelés nélkül kikapcsol, előtte egy nappal levél. „Megtartom” = a rendes első díj (ADR-0113).
7. **Próba alatt** ugyanez a lap: „A próba után” összeg, csomagválasztás az adminban, „Megrendelem” a meglévő rendelési útra, előre kitöltve.

### Visszafordíthatóság
🔄 A felület olcsón visszavonható. A kipróbálás egy új adat (melyik modult próbálta ki, meddig); a kikapcsoló időzítő nélkül nem élesíthető.

### Elvetett alternatívák
- **A · Számla** (csak tételes lista, csomag-összevetés nélkül) és **C · Kártyák + mérleg** (modulonkénti kártya, azonnali megerősítés): a tulaj a B-t választotta.
- Oldalsó részlet-panel sötétítő réteggel: a tulaj elutasította (takarja az admint); a részlet a sorban nyílik.
- Kipróbálás nélkül, csak előnézettel: a tulaj szerint a vásárló nem tudja kipróbálni, mit vesz meg.
