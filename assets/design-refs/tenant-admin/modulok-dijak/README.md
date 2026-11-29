# Modulok és díjak: csomag-lépcső („B”) — JÓVÁHAGYOTT TERV

**Jóváhagyva:** 2026-11-29, tulaj: „B. maradhat a 7 napos”. Négy tervkör: (1) A Számla / B Csomag-lépcső / C Kártyák+mérleg;
(2) havi vagy éves látszódjon görgetés közben, új szakaszcím; (3) csak a fejléc kiemelt, leírás + kipróbálás kell;
(4) sötétítő réteg ki, a „Megnézem az oldalamon” (ADR-0089) vissza, minta-adatokkal kitöltve.
**Hatókör:** src/server/adminViews.ts · src/tenant/moduleTry.ts · src/server/public.ts · src/tenant/editor.ts · src/moduleDetails.ts · src/payment/accountMail.ts · src/email/billingEmail.ts
**Kiváltó ok:** a tulaj a horvát vonal tesztjén: a bérlőnek „teljesen átláthatatlan, hogy mi van megvéve, mi nincs megvéve, mi mennyibe kerül”.
**Kapcsolódó:** ADR-XXXX (ez a döntés), ADR-0089 (modul-előnézet), ADR-0360 (csomag × modul, `package_module`), ADR-0080/0113 (le- és feliratkozás, első díj a fordulónapig), ADR-0255 (kosár), ADR-0354/0398 (próba, „Megrendelem”), ADR-0443/0450 (régió, pénznem).

Az `approved.html` a megvalósítás **KONTRAKTUSA (elvárt viselkedés, nem stílus-javaslat)**. A fájl a három változatot is tartalmazza a mock-sávban; **csak a „B · Csomag-lépcső” a jóváhagyott**, az A és a C a döntés előzménye. Képek: `01-elofizeto-*`, `02-reszletek-*`, `03-megnezem-az-oldalamon-*`, `04-proba-alatt-*` (mobil + asztali).

## Amit a terv KÖT

### 1. Egy szám és a csomag neve fent
Az „Az Ön díja most” kártya: **a díj egy számban** (alapdíj + modulok, a bérlő pénznemében) · alatta **a csomag neve és a külön vett modulok** („Ajánlott csomag + Online foglalás”) · a következő terhelés dátuma és a kártya. A csomag neve a legnagyobb olyan csomag, amelynek minden modulja megvan (`package_module`); ami azon felül van, az „külön”. Egyik csomag sem teljes → „Egyedi összeállítás”.

### 2. Havi vagy éves — görgetés közben is
- Ragadós sáv a lap tetején: **„Minden ár itt:”** **„Havonta”** | **„Évente — {n} hónap ajándék”**, mellette kimondva: **„HAVI díj”** / **„ÉVES díj — {paid} havi díj 12 hónapért”** (a mockban „2 hónap ajándék” és „10 havi díj”: `{n}` = a régió ajándékhónapjai, `{paid}` = 12 − n). A sáv nem színeződik át.
- **Minden** ár mellett ott a mértékegység (`/hó`, `/év`, `egyszer`), a tételsorokban is.
- A váltó **megjelenítés**: az árakat mutatja abban az időszakban. A fizetési időszak tényleges váltása a meglévő „Váltok éves fizetésre” úton marad.

### 3. Csomag-lépcső
Asztalin a három csomag egymás mellett, árral és havi/éves egységgel. Az övé ki van emelve („Ön ezt használja”), a mellette lévőkön **„Erre váltok”**, és a különbözet a mostanihoz képest („+3,00 € a mostanihoz”). Soronként a modul, mellette az ára külön véve. Pipa: benne van a csomagban; **„+ külön”**: a csomagján felül megvette. A modul nevére kattintva a „Megnézem az oldalamon” nyílik. Mobilon a csomagok fülek, a lista a kiválasztott csomagé.

### 4. „A csomagon kívül megvásárolható modulok”
- A szakasz címe szó szerint ez. Alcím: „Ezek nincsenek benne az Ön csomagjában. Egyenként is megrendelheti vagy ingyen kipróbálhatja.” **Csak a fejléc kiemelt** (halvány sáv). A sorok, a keret és a háttér semlegesek.
- Soronként: név, egysoros leírás, állapot („Nincs meg” / „Megvan — fizet érte” / „Kipróbálja — <dátum>-ig”), ár egységgel, gomb.
- Minden sorban, lenyitás nélkül: **„Megnézem az oldalamon”** és **„Részletek”**.
- A „Részletek” **a sorban nyílik le, sötétítő réteg és oldalpanel NINCS**. Tartalma: **Mit kap** (3–4 konkrét pont) · **Mit kell Önnek beállítania** (+ becsült idő, ha nem nulla) · **Mennyibe kerül** (ára, ha most megrendeli: mennyit fizet most a fordulónapig, a díja így: régi → új) · gombok: „Megnézem az oldalamon”, „Megrendelem — most X”, **„Kipróbálom 7 napig ingyen”**. Alatta egy mondat: a kipróbálás alatt a vendégek is látják, utána magától kikapcsol, kártyaterhelés nélkül.

### 5. „Megnézem az oldalamon” (ADR-0089, a meglévő viselkedés)
A bérlő **saját oldala**, a modul bekapcsolva: **odaugrik a szakaszhoz és keretezi**, a meg nem vett szakaszon „MINTA — az Ön adataival töltjük fel” jel. **Ami adat hiányzik, minta-adattal töltődik fel**, minden modulnál; üres szakasz vagy „beállítás után jelenik meg” szöveg nem maradhat. Felül sáv: „Vissza a modulokhoz” · „Előnézet: így nézne ki az oldala ezzel: <modul> · <ár>” · „Megrendelem — most X” · „Kipróbálom 7 napig ingyen” (megvett modulnál: „Ez már él az oldalán”). Az előnézet kattintható (a minta-űrlapok nem küldenek valódi kérést).

### 6. 7 napos ingyenes kipróbálás (ÚJ)
- Előfizető bérlő bármelyik meg nem vett, rendelhető modult **egyszer** kipróbálhatja **7 napig**: azonnal él az oldalán, a díjában nem szerepel.
- A sorban és a kártyán: „Kipróbálja — <dátum>-ig”. Gombok: „Megtartom — most X” (a rendes első díj, ADR-0113) és „Kikapcsolom most”.
- A 7. nap végén, ha nem tartotta meg, **magától kikapcsol, terhelés nélkül**. Egy nappal előtte levél: holnap kikapcsol, megtartja-e (link a Modulok lapra).

### 7. Próba alatt (oldal-próba)
Ugyanez a lap. Fent „Ingyenes próba: még N nap”, a díj helyén **„A próba után”** és az összeg. A csomagoknál „Ezt választom”, a külön moduloknál pipa. Alul sáv: „A próba után: <csomag + külön> · <összeg>”, „Most 0 € · az első terhelés <próba vége> után”, gomb: **„Megrendelem — {price}”** (az összeg a választásból). A választást a meglévő rendelési útnak adja át, előre kitöltve.

### 8. Változtatás csak megerősítéssel
A csomagváltás, hozzáadás és lemondás az alsó sávban gyűlik (ADR-0080 B, ADR-0255 kosár): soronként a következmény („azonnal él · most 1,00 € (december 14-ig)” / „december 14-ig még él”), a következő számla új összege és a különbözet, „Most fizetendő”, „Fizetek és alkalmazom” / „Elvetem”.

## A mock és a megvalósítás határa
- A mock minta-árai a dev DB horvát sorai (`pricing_config` HR, `module_price_region`); a megvalósítás a bérlő régiójának árait olvassa (`computeMonthly`, `getModulePrice`).
- A „Mit kap / beállítás” szövegek a mockban kézzel írtak; a megvalósításban a modul-katalógus mezői, `T()`-vel (Bábel fordítja, hiányzó fordítás magyar fallback).
- A mock előnézete egy rajzolt oldal; a megvalósítás a meglévő `renderTenantModulePreview` + `decoratePreview`, a hiányzó minta-szakaszokkal kiegészítve.
- A „Hamarosan” (Saját e-mail cím) és az „Egyszeri vásárlás” (Többnyelvű honlap) a mostani helyén és viselkedésével marad.
