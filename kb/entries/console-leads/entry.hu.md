---
id: console-leads
title: Lead-lista — szűrés, rendezés, számok, diszkvalifikáltak
audience: operator
category: lead-path
anchors: console.leads
updated: 2026-11-05
---

A lead-lista két nézetből áll: az **„Aktív leadek”** a munka-lista, a
**„Diszkvalifikált leadek”** pedig az elutasítottaké. Mindig látszik a képernyő tetején, melyikben
vagy — a cím mondja ki, nem egy apró vissza-link.

![Képernyőkép: a lead-lista telefonon](assets/hu/screen.png)

## Hány sort látsz, és mihez képest?

A táblázat **ALATT** egyetlen sor áll, és az mondja meg mindkét számot:
„1–100. sor a 260 találatból — 596 aktív lead közül.”

- Az **első két szám** azt mondja meg, hányadik sortól hányadikig látod most a találatokat
  (egy lapon legfeljebb 100 sor van).
- A **második** a szűrő összes találata — az egész állományban, nem csak ezen a lapon.
- A **harmadik** az a készlet, amiből szűrtél: az aktív (nem diszkvalifikált) leadek.
  Erre azért van szükség, mert a lista **alapból szűr** — enélkül a 260 úgy nézne ki,
  mintha ennyi lead lenne összesen.
- Ha **nincs** aktív szűrő, a sor rövidebb: „1–100. sor, összesen 596.”
  Ilyenkor nincs mihez viszonyítani.

Az irányítópult **„kvalifikált lead”** jelzője ugyanezt a szűrést számolja, mint amit a rákattintva
kapott lista mutat — a két szám nem térhet el.

## Az alapértelmezett szűrés

Üres `/leads` megnyitásakor a lista nem a teljes állományt mutatja, hanem a ma
megszólíthatókat: **nincs honlapja vagy elavult**, és **van legalább 1 összegyűjtött képe**.

Hogy ez fut, két dologról látod:

1. az érintett oszlopfejlécen (**„Kvalifikáció”**, **„Anyag”**) **cián tölcsér** áll egy
   jelvénnyel. **Koppints rá** — a felugró megmutatja, pontosan mi van kipipálva
   (a Kvalifikációnál a „nincs honlap” és az „elavult”), a szám-oszlopoknál pedig a
   beírt „legalább” érték (az Anyagnál 1);
2. a cím sorában ott a **„Szűrők törlése”** link, ami szűrés nélkül **nincs** ott.

⚠️ A feltétel az **„Anyag”** oszlopon ül, nem a **„Fotók”**-on — ezért látsz a listában 0 fotós
sorokat is. Ez szándékos: egy szállásnak lehet 13 képe portál-profilból úgy, hogy a Places
egyet sem adott; a mock az összes összegyűjtött képből készül.

## Szűrés és rendezés a fejlécből

A táblázat fejléce nem csak felirat — szűrő **és** rendező is. A kettő egymás mellett van, ezért
érdemes tudni, melyik mit csinál.

⚠️ **A vezérlők alapból nem látszanak** — egéren. A fejléc fölé húzva jelennek meg, aktív
szűrőnél pedig ciánnal kigyulladnak. Ez szándékos: 11 oszlopnyi mindig látható ikon zajt csinál,
és elveszi a figyelmet az adattól.

⭐ **Érintőképernyőn viszont MINDIG ott vannak, halványan** — telefonon és tableten, **álló és
fekvő tartásban egyaránt**. Ott nincs „fölé húzás", tehát egy rejtett ikonra nem lehetne
rákoppintani. A megkülönböztetés nem a képernyő SZÉLESSÉGÉN múlik, hanem azon, van-e egered.

- **Szűrés:** az oszlopnév melletti **tölcsér ikonra** koppintva nyílik le a szűrő.
  A kategorikus oszlopoknál (Terület, Ország, Város, Kvalifikáció, Kontakt, Mock) pipálható
  lista jön élő darabszámmal — hosszú listánál (Terület, Város) egy **„keresés…”** mező is, amivel
  szűkíthetsz. A szám-oszlopoknál (Fotók, Anyag, Match) egy **„legalább”** mező van. Amint pipálsz
  vagy beírsz egy számot, a lista **azonnal újratöltődik** — nincs külön „Alkalmaz” gomb.
- **Miről szól egy aktív szűrő:** **koppints a kigyulladt tölcsérre** — a felugróban ott
  vannak kipipálva a kiválasztott értékek (szám-oszlopnál a beírt „legalább” szám). Ez az út
  **telefonon is működik**, és ez a mérvadó: amit a felugró mutat, az fut.
  ⭐ Számítógépen ugyanez egérrel, kattintás nélkül is megjelenik, ha a tölcsér fölé húzod —
  ilyenkor egy mondatban írja ki, pl. „Anyag: legalább 1”. Ez csak kényelem: **érintőképernyőn
  nincs rámutatás**, ezért a felugró az igazi út.
- **A jelvény két alakja két külön dolgot jelent:** a **kerek, kitöltött cián pötty** DARABSZÁM
  (hány értéket pipáltál ki), a **szögletes, körvonalas `≥` jelvény** pedig KÜSZÖB (alsó határ).
  Az alapértelmezett nézetben mindkettő látszik egyszerre: `2` a Kvalifikáción, `≥1` az Anyagon.
- **Match-szűrés:** a Match 0 és 1 közti pontszám, ezért itt tizedes értéket adsz meg (0,05-ös
  lépésekkel, pl. `0.9`). ⚠️ A küszöb beállításával a **„nincs találat” sorok kiesnek** —
  helyesen, mert egy portál-találat nélküli lead nem éri el a küszöböt. Ha azokat is látni
  akarod, vedd ki a Match-szűrőt. (A cella ugyanezt a szót írja, nem gondolatjelet.)
- **Név-keresés:** a Név oszlop **nagyító ikonja** alatt gépelhetsz, és a lista a meglévő nevekből
  ajánl.
- **Rendezés:** **bármelyik oszlop nevére** koppintva rendezel. Amelyik oszlopnév mellett halvány
  **↕** áll, az rendezhető — vagyis mind. Érkezéskor a **„Felmérve”** oszlop nyila áll ↓-on: ez a
  lista alap-sorrendje, nem „rendezetlenség”. Koppintás után a nyíl a valódi irányt mutatja
  (↑ növekvő, ↓ csökkenő), és az oszlopnév kiemelt színű lesz; újabb koppintás megfordítja.
  Ha csak szűrni akartál, ügyelj rá, hogy a tölcsért találd el, ne a nevet.
  A szöveges oszlopok a **magyar ábécé** szerint rendeződnek, tehát az Á, É, Ó, Ö, Ü kezdetű nevek
  a helyükön vannak, nem a lista végén. Ahol nincs adat („–”), azok a sorok növekvő rendezésnél
  elöl, csökkenőnél hátul csoportosulnak.
- **Mindig látod, mi szerint olvasod a listát:** a kiemelt színű oszlopnév és a nyila mondja meg,
  melyik oszlop rendez és melyik irányba — nem külön mondat a cím alatt.

A szűrésed akkor is megmarad, ha közben **kiürítesz** egy fejléc-szűrőt: a
**„Szűrők törlése”**-vel kapott teljes listáról nem esel vissza az alapértelmezettre.
- Ha elveszett a fonál: a cím sorában a **„Szűrők törlése”** minden szűrőt egyszerre enged el, és
  ezzel a teljes aktív állományt kapod meg.

A szűrésed **átmegy a nézetváltáson**: ha a **„diszkvalifikáltak ▸”**-ra, majd az
**„◂ aktív leadek”**-re kattintasz, ugyanazt a szűrt listát kapod vissza, amiből elindultál.

⚠️ **Ha a 11 oszlop nem fér ki**, a táblázat vízszintesen görgethető, és a lap ezt ki is írja a
táblázat fölött: **„Oldalra görgetve jön a többi oszlop — a Név oszlop közben a helyén marad.”**
**A Név oszlop közben a helyén marad** (oldalra húzva sem csúszik el), így minden érték mellett
látod, melyik szállásról szól. Telefonon ez mindig így van; számítógépen csak akkor, ha tényleg
nem fér ki minden oszlop — széles képernyőn se ragadás, se ez a mondat nincs.

⚠️ **A fejléc-sor a helyén marad lefelé görgetve is.** Egy lapon 100 sor van — a lap alján
is látod, melyik oszlopot nézed.

## Mit jelentenek az oszlopok és a jelölések?

A cím mellett **egyetlen „?” gomb** áll. Rákoppintva felugrik a teljes jelmagyarázat:
**„Mit jelentenek az oszlopok és a jelölések?”** — mind a 11 oszlop, és minden cellán belüli
jelölés. A felugrót az **×**, az **ESC** vagy a háttérre koppintás zárja, és a lábában ott a
**„Részletes súgó a tudásbázisban”** link, ami ide, ehhez a szócikkhez hoz vissza.

Érintőképernyőn ez az egyetlen út a jelentéshez: az egérrel megjeleníthető elemleírás
(rámutatás) telefonon nem elérhető.

![Képernyőkép: a jelmagyarázat felugró ablaka](assets/hu/legend.png)

- **„Kvalifikáció”** — a honlap-helyzet badge-e: **„nincs honlap”** (fő célcsoport),
  **„elavult”**, **„modern”**, **„ismeretlen”**. Diszkvalifikált leadnél itt áll az áthúzott
  **„diszkvalifikálva”** jelölés.
- **„Fotók”** — CSAK a Google Places-ből letöltött szállás-fotók száma. ⚠️ **A 10 PLAFON, nem
  darabszám:** a Google legfeljebb 10 fotót ad vissza, ezért ott a szám mellett a
  **„plafon”** jelölés áll, a szám pedig 10+ alakot vesz fel — annyit jelent, hogy ennyinél
  több is lehet. (2026-09-14-én mérve: 595 leadből 365 állt pontosan itt.)
- **„Anyag”** — MINDEN összegyűjtött kép (Places + portál-profil + Street View). A mock ebből
  készül, ezért az alapszűrés is ezt méri.
- **„Match”** — 0 és 1 közti pontszám: mennyire biztos, hogy a megtalált portál-profil tényleg
  ehhez a szálláshoz tartozik. Ahol **„nincs találat”** áll, ott a gyűjtés nem talált
  portál-profilt (2026-09-14-én mérve: 595-ből 109 ilyen). ⚠️ A **0,85** aláhúzva a képlet
  **alapértéke** —
  nem mért egyezés, hanem a kiinduló súly (2026-09-14-én mérve: 54 lead állt pontosan itt). Szűrhető („legalább”
  küszöbbel) és rendezhető is.

**Rendezni MINDEN oszlop szerint lehet** (a fejlécre koppintva). Szűrni majdnem mindegyik
szerint — két kivétellel: a **„Név”** oszlopban keresel (nem pipálsz), a **„Felmérve”**
oszlopnak pedig nincs szűrője, csak rendezése. Ha időszakra akarsz szűkíteni, rendezz a
Felmérve szerint, és felülről olvasd a listát.
- **„Kontakt”** — a legjobb csatorna a megkereséshez (e-mail / SMS / telefon / nincs).
- **„Mock”** — a lead mock-állapota: **jóváhagyva**, ha van jóváhagyott mockja (akkor is,
  ha később készült elutasított változat); különben **legenerálva**, ha van döntésre váró;
  **elutasítva**, ha mind elutasított; **nincs**, ha még nem készült mock. Több mocknál a
  pirulára mutatva látod, mi van még (pl. „4 mockból: 1 jóváhagyva, 3 elutasítva”).
  (2026-10-04 előtt a LEGKÉSŐBB készült mock állapota látszott — egy kiküldött, jóváhagyott
  mock mellett is állhatott ott „elutasítva”.)
- **„Felmérve”** — mikor vette fel a gyűjtés a szereplőt. **Alapból ez a lista sorrendje**
  (a legutóbb felmért áll elöl), ezért a fejlécén nyíl mutatja az irányt. A cellában a dátum
  áll, a pontos időpontot az elemleírás (rámutatás) adja.
- **„Terület”** — **melyik gyűjtési terület (kereső-doboz) hozta be a leadet.** Ez a
  terület NEVE, **nem a lead földrajzi besorolása**: egy terület doboza több települést, akár
  egy tó mindkét partját lefedi. Ha azt akarod tudni, *hol van* a szállás, az **Ország** és a
  **Város** oszlopot nézd. Ahol a gyűjtési körhöz nincs felvett terület-rekord, ott
  **„nincs besorolás”** áll — a belső azonosító az elemleírásban van, nem a cellában.
- **„Ország”** / **„Város”** — a gyűjtésből; ha az nem hozott értéket, „–” áll ott.

Cellán belüli jelölések:

- **SV** a Fotók mellett — Street View-felvétel is elérhető a címről (tartalék nyitókép).
- **„✓ kiküldve”** a Mock oszlopban — a megkeresés már elment ehhez a leadhez, **bármelyik
  csatornán** (e-mail, SMS vagy MMS). A jelre mutatva az elemleírás megmondja, mikor ment ki
  először és melyik csatornán.
  **Szűrni is lehet rá:** a Mock oszlop tölcsérében a **„✓ kiküldve”** opció csak a
  kiküldött leadeket hagyja meg, bármi a mockjuk állapota. Egy állapottal együtt pipálva
  „vagy”-ként működik (pl. „elutasítva vagy ✓ kiküldve”).
  **Küldésre váró leadek:** a **„jóváhagyva, nincs kiküldve”** opció azokat hagyja meg,
  akiknek van jóváhagyott mockja, de még egy csatornán sem ment ki hozzájuk megkeresés. A
  döntésre váró leadeket a **„legenerálva”** opció adja (van mockja, de egy sincs jóváhagyva).
  Mindkettő az Irányítópult CRM-kártyájáról is egy koppintás. Mock szerint rendezve a
  kiküldött sorok a nem kiküldöttek mögött (növekvő) / előtt (csökkenő) állnak.
- **„nincs besorolás”** a Terület oszlopban — a gyűjtési körhöz nincs felvett terület-rekord,
  ezért a területnek nincs neve.
- **Szín** a Fotók és a Kontakt oszlopban — zöld = jó (3+ fotó, illetve e-mail), sárga = gyenge,
  piros = nincs.
- **–** bármelyik szám-oszlopban — nincs adat; az Anyag oszlopban a nulla is így jelenik meg.

## Próbázók, előfizetők, foglalások

2026-10-14 óta a lista megmutatja, melyik lead **ügyfél** már (Elek 10-13: addig a próbázó leadnél
is csak „jóváhagyva” állt).

- **A név alatt jelvény** áll:
  - próbánál „próbázik · még N nap”, az utolsó két napon „próbázik · holnap lejár” / „próbázik · ma lejár”.
    Ha legfeljebb 3 nap van hátra, a jelvény sárga. Ha a próbázó a 4. naptól még nem lépett be, előtte
    piros jelvény áll: **„nem lépett be · {n}. nap”** (eltűnik, amint belép — a lead-lapon látod, mit
    küldtünk neki);
  - **„előfizető”**: fizető ügyfél, akkor is, ha a díjjal késésben van;
  - **„próba lejárt”**: a próba folytatás nélkül véget ért.
- Ha az élő oldalra foglalás érkezett, mellette „N foglalás” áll (az összes kérés száma). Ha a tulaj egy
  vagy több kérésről még nem döntött, helyette sárgán „N foglalás válaszra vár” látszik. Ilyenkor N a
  válaszra váró kérések száma.
  **Mit tegyél ilyenkor:** koppints a lead nevére. A lapon az ügyfél-kártya mutatja a kéréseket. Ha ott
  az **„Érdemes felhívni.”** sor is áll, a tulaj egy napja nem válaszolt: hívd fel.
- **A cím alatti szűrő-sor:** **„Mind”**, **„Próbázik”**, **„Foglalás érkezett”**, **„Előfizető”**,
  **„Próba lejárt”**, mindegyik mellett a darabszámmal.
  - A szám mindig az EGÉSZ aktív listára vonatkozik, nem a most szűrt sorokra.
  - Egy gombra koppintva a teljes aktív lista azon része jön be. Az oszlop-szűrők és az alapszűrés
    ilyenkor nem érvényesek: egy saját honlappal rendelkező próbázó is ügyfél, és az alapszűrés kiejtené.
  - A **„Mind”** visszavált.

A részleteket (napok, élő oldal, foglalások táblázata) a lead-lapon az ügyfél-kártya mutatja.

## Lapozás

**Egy lapon legfeljebb 100 sor van** (tulajdonosi döntés, 2026-12-14 — több tízezer lead egy
lapon a böngészőt megfogta). A táblázat alatt, a darabszám-sor mellett áll a lapozó:
**„◀ Előző”**, a lapszámok és **„Következő ▶”**.

- A **szűrők, a név-keresés és a rendezés az egész állományban** dolgoznak, nem csak a látható
  lapon: amit a szűrő kiválaszt, az mind a találatok között van, csak lapokra osztva.
- Szűrő vagy rendezés változtatásakor a lista az **1. lapra** ugrik.
- A lap száma a címsorban (URL) is ott van: a böngésző **vissza** gombja ugyanoda hoz vissza,
  és a link elküldhető — ugyanazt a lapot, ugyanazzal a szűrővel nyitja meg.
- A sok értékű szűrő (pl. **Település**) listája a tölcsér megnyitásakor töltődik be: egy
  pillanatig **„Betöltés…”** állhat a helyén.

Ha sok a lap, **szűrj vagy rendezz**: a fejléc tölcsére és az oszlopnév erre való.

## A lead-lapra

A lead nevére koppintva nyílik a lead-lap — ott zajlik az érdemi munka (adat-ellenőrzés,
mock-generálás, kuráció, megkeresés, konverzió). Erről külön útmutató szól: a Súgóban keresd a
„Lead-lap” témát.

## Diszkvalifikáltak

A cím sorának jobb szélén a **„diszkvalifikáltak ▸”** link az elutasított szereplőket mutatja
(őket az újra-scrape sem hozza vissza); az **„◂ aktív leadek”** visszavált. A diszkvalifikálás
indokkal együtt a lead-lapon történik, és visszavonható.
