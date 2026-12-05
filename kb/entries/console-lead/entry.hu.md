---
id: console-lead
title: Lead-lap — a munkafolyamat: adat, mock, kuráció, megkeresés, konverzió
audience: operator
category: lead-path
anchors: console.lead
updated: 2026-11-29
---

A lead-lap a napi munka szíve: itt fut végig egy szereplő a teljes láncon —
adat-ellenőrzés → mock-generálás → kurátori döntés → megkeresés → konverzió.

![Képernyőkép: a lead-lap telefonon](assets/hu/screen.png)

## A fejléc — mielőtt bármit csinálsz

A név melletti badge a honlap-kvalifikáció; a tény-sávban ország, város, **„Régió”**, cím, a talált
honlap (kattintható), és a legutóbbi mock állapota.

### A munkamenet-sáv — hol tart ez a lead?

2026-09-14 óta a fejléc alatt egy **hat állomásos sáv** áll: **„Begyűjtve”**, **„Mock”**,
**„Jóváhagyva”**, **„Kiküldve”**, **„Rendelés”**, **„Fizetve”**. Ez a lap első kérdésére felel:
hol tart ez a lead, és mi a következő lépés.

- Minden állomás vagy **dátumot** mond, vagy azt, hogy **„még nem”** — üres gondolatjel sehol.
- A soron következő állomás kiírja magáról, hogy **„ez a következő”**, hogy ne kelljen keresned.
- Kivétel: ha a lead már **ügyfél** (próbát indított, vagy saját oldala van, vagy fizetett), a
  **Kiküldve** állomás ezt írja: **„nem kell — már ügyfél (próba vagy saját oldal)”**, és nem lesz
  „ez a következő”. Neki hideg megkeresés nem mehet; a próbázót a próba-kampány keresi meg.
- Ha a lead **próbázik**, a **Rendelés** állomás ezt írja: **„próba fut — lent”**, és egyik állomás sem
  „ez a következő”: a folytatás (a fizetés) a tulaj lépése, nem a tiéd. A részletek a sáv alatti
  ügyfél-kártyán állnak (lásd lent).
- ⭐ Újragenerálás közben a **Mock** állomás vált futás-állapotra (eltelt idővel), a
  **Jóváhagyva** állomás viszont **a helyén marad a dátumával** — a megkeresés ugyanis attól
  mehet ki, és ez a tény nem tűnhet el csak azért, mert épp készül egy újabb mock.

A sáv alatt egy sor mondja meg az **adat-megbízhatóságot**, és mindig kimondja, mi következik
belőle: ha nincs mért egyezés, akkor azt, hogy kiküldés előtt nézd át az Adatok fület.
⚠️ A **0,85** a képlet **alapértéke**, nem mért egyezés — a lead-listánál leírt szabály itt is áll.

### Próba és foglalások — az ügyfél-kártya

2026-10-14 óta a sáv alatt egy kártya mondja meg, hol tart a lead ügyfélként (Elek 10-13: addig a lap
csak „jóváhagyva”-t írt, a próba és a foglalás sehol nem látszott). A kártya akkor jelenik meg, ha a lead:
- próbázik, vagy valaha próbázott;
- előfizető (akkor is, ha a díjjal késésben van);
- vagy az élő oldalára foglalási kérés érkezett.

Egy saját oldal előfizetés és foglalás nélkül nem kap kártyát.

- A kártya címe az állapot:
  - próbánál „Próbázik — még N nap”, az utolsó két napon „holnap lejár” / „ma lejár”. Ha legfeljebb
    3 nap van hátra, a keret és a csík sárga;
  - **„Előfizető — élő oldal”**;
  - vagy „A próba lejárt N napja”.

  Próbánál egy csík mutatja, hányadik napnál tart.

  **Ha a próbázó a 4. naptól sem lépett be**, a kártya feje piros: **„Nem lépett be — {n}. nap”**, alatta
  „Próbázik, még N nap · <dátum>-ig · jelszót nem állított be”. Ilyenkor a kártyán „A próba 14 napja — mit küldtünk, mi jön”
  rész (a próba hosszával) is van:
  - egy napcsík: minden nap egy cella, a mai keretes, a hátralévők csíkosak; a pontok színe a lépés
    fajtája (levél / SMS, riasztás, MMS, személyes levél, elakadt, lejárat előtti levél — a jelmagyarázat
    alatta);
  - alatta lépésenként: hányadik nap, mi (belépő levél, emlékeztető e-mail + SMS, piros jelzés, MMS az
    élő oldal képével + kísérő SMS, személyes levél a segítő nevével, „Elakadt”, lejárat előtti levelek),
    mikor, és az állapota: **„kiment”**, **„most”** (sárga sor, épp megy vagy sorban áll), **„jön”**
    (dátummal), **„kimaradt”** (okkal), **„hiba”** (okkal), a jelzéseknél **„jelezve”**. A hétvége miatt
    kimaradt emlékeztető nem külön sor: a kiment emlékeztető mellett áll („a 2., 4., 6. napi kimaradt”).

  **Mit tegyél:** semmit — a lépések maguktól mennek. Ha egy sor „hiba”, az oka mellette áll (pl. az
  élő oldal képe nem készült el); ha ugyanaz tartósan ismétlődik, szólj a fejlesztőnek. Részletek: az
  Ingyenes próba súgójának „Ha a próbázó nem lép be” része.
- Az **„Élő oldal”** gomb új lapon nyitja a szállás élő oldalát (lejárt próbánál nincs, mert az
  oldal szünetel).
- Próbánál a kártya ezeket írja ki:
  - mikor **indult** és mikor **jár le**;
  - a **„Folytatási kedvezmény”** százalékát, ha még érvényes;
  - a **„Kapcsolattartó (a próba-űrlapról)”** nevét, e-mailjét és telefonját;
  - hogy előtte ment-e ki hozzá megkeresés (**„Honnan indította”**).

  Lejárt próbánál azt is, mikor törlődnek az adatok (a lejárat után 90 nappal).
- A **„Foglalások”** táblázat az élő oldalra érkezett kéréseket mutatja, a legújabbal kezdve,
  legfeljebb 10-et.
  - Oszlopok: kód, időszak, vendég, ellátás, összeg, állapot, és mikor érkezett.
  - Állapotok: **„válaszra vár”**, **„ajánlat kiment”**, **„visszaigazolva”**, **„elutasítva”**,
    **„lejárt”**, **„lemondva”**.
  - Telefonon a táblázat soronként kártyává áll.
- ⚠️ Ha a tulaj egy kérésre **24 órája nem válaszolt**, sárga sor jelenik meg. Megmondja, mennyi ideje
  vár a vendég, és mikor jár le magától a kérés (a webhely beállítása szerint, alapból 48 óra után).
  A sor ezzel zárul: **„Érdemes felhívni.”** Hívd fel a tulajt: a próba alatt egy elveszett vendég a
  legrosszabb első élmény.

**Értesítés.** Az értesítések a **Beállítások** lap **„Üzemi riasztások — ide szól a rendszer”**
panelén megadott **„E-mail címek”** és **„SMS-szám”** mezőkbe mennek.

- **Új próba indulásakor** levél megy („Citoviso: új ingyenes próba — …”), és egy rövid, ékezet
  nélküli SMS a lejárattal és az élő oldal címével.
  - Az SMS-re ugyanazok a szabályok állnak, mint minden riasztó SMS-re: ugyanarról 6 órán belül nem
    jön második, óránként legfeljebb 4 megy ki (a többi csak levélben). Részletek a Beállítások súgójában.
  - Éjjel 22 és 07 óra között az SMS vár, és reggel 7-kor egy összesítőben érkezik a többi éjszakai
    riasztással. A levél ilyenkor is azonnal megy.
  - SMS csak az éles rendszerből megy.
- **Ha a tulaj egy foglalási kérésre 24 órája nem válaszolt**, arról egy levél jön (SMS nem),
  kérésenként egyszer.
  - Nem jön levél, ha a webhelyen a kérés 24 órán belül magától lejár (akkor már nincs mit tenni).
  - Akkor sem jön, ha a kérés 7 napnál régebbi.

⚠️ **A „Régió” itt a GYŰJTÉS doboza, nem a szállás földrajza.** Az az azonosító, amivel a
felderítés felvette a szereplőt — nyers alakban (például `balaton-north`). Ne olvasd
partoldalnak vagy tájegységnek: egy „balaton-north" dobozba déli parti és parttól távoli
település is kerülhet, mert a doboz a keresési terület, nem a fekvés. A lead-lista
**„Terület”** oszlopa ugyanezt az értéket mutatja, ott emberi néven — a listánál leírt
szabály itt is áll.

⚠️ A **„mock:”** jelölés a lead **legerősebb** mock-állapotát mondja — ugyanazt, amit a
lead-lista **„Mock”** oszlopa: **„jóváhagyva”**, ha van jóváhagyott mockja (akkor is, ha később
újabb változatok készültek); különben **„legenerálva”**, ha van döntésre váró; **„elutasítva”**,
ha mind elutasított. Több mocknál a jelölés elemleírása megmondja, mi van még (például
„3 mockból: 1 jóváhagyva, 2 elutasítva”). Futó generálás alatt **„mock: generálás fut”** áll
ott — ilyenkor, ha a leadnek van jóváhagyott mockja, mellette a **„van jóváhagyott mock”**
jelölés mondja ki: a megkeresés ATTÓL mehet ki, a levél kiküldhető.

A jelvény pontosan annyit mond, amennyi TÖRTÉNT, és megnevezi, MIT számol:
„2 követett link · még egyik sem ment ki”, „2 követett link · ebből 1 ment ki (bármely
csatornán)”, vagy — és csak ekkor zölden — „2 követett link · mind kiküldve (valamelyik
csatornán)”. ⚠️ A szám **követett linkeket** számol, nem megkereséseket: egy leadhez több link
is készülhet (pl. új mock), hideg levél viszont **címenként egyszer** megy ki.

## Mi ment ki ezen a linken — és honnan a forgalom?

A Megkeresés fülön minden követett link sora a SAJÁT csatorna-bélyegéből beszél:
**„E-mail elküldve”**, **„Mobil (MMS+SMS) elküldve”** (mindkettő a dátummal), a félbemaradt párosra
**„Mobil: FÉLBEMARADT páros”**, és ha semmi nem ment ki: **„még egyik csatornán sem ment ki”**.
Ez azért fontos, mert a mobil-páros és a levél KÜLÖN csatorna — az egyik kiküldése nem jelenti,
hogy a másik is elment.

⚠️ Ha egy soron az áll, hogy még nem ment ki, DE mégis látsz rajta megnyitásokat és eseményeket,
a felület ezt külön kiírja: **„Ez a link még egyik csatornán sem ment ki, tehát ez a forgalom NEM
a megkeresés címzettjétől van”**. Ilyenkor a szám a te (vagy egy kolléga) saját megnyitásaidból,
előnézetből vagy tesztből származik — nem lead-érdeklődés, és nem is szabad annak olvasni.

## Begyűjtött adatok

A **„Begyűjtött adatok — szerkeszthető”** panelben pótolhatod és javíthatod, amit a scrape hozott;
a mentett érték a következő mock-generáláskor már érvényes. Azt, hogy melyik mező honnan jött
(forrás + konfidencia, kattintható forrás-linkkel), az **Audit** fülön a **„Honnan jött az adat”**
lenyíló táblázat mutatja. Ha az adat hiányos vagy gyanús, az **„Adatok újragyűjtése”** gomb
friss webes keresést futtat erre az egy leadre.

⚠️ **Az „Adatok újragyűjtése” fizetős lekéréseket indít** (Google Places, webes keresés), ezért
csak akkor használható, ha a fizetős scrape-API-k be vannak kapcsolva. Kikapcsolt állapotban a
gomb szürke, és alatta ez áll: *Fizetős lekérés — a fizetős scrape-API-k ki vannak kapcsolva (SCRAPE_PAID_APIS), ezért most nem futtatható.* Ilyenkor a hiányzó adatot a panelben kézzel
pótold; képhez a Fotók fülön a **„Fotók behúzása linkről”** díjmentes.

Ha a lead az OpenStreetMap-ből jött, a **Források** alatt és a **„Honnan jött az adat”**
táblázat alatt a **„© OpenStreetMap-közreműködők · ODbL”** sor áll. Ez a kötelező
forrás-feltüntetés (az OSM-adat ODbL-licenc alatt van); a link az OSM szerzői jogi oldalát nyitja.

⚠️ **A mentés mindent vagy semmit.** A szállás címe minden mockon és honlapon megjelenik, ezért a
rendszer nem enged bele vevő-számlázási adatot. Az űrlapon a böngésző automatikus kitöltése ki
van kapcsolva (az a saját számlázási adatainkat írná ide); a biztos védelem mégis ez a szabály:

- a **cím** mezőben nem állhat érvényes magyar adószám, sem 10–12 jegyű, telefonszám-formájú szám
  (a szóközzel vagy kötőjellel tagolt számot is egyben vizsgálja);
- az **ország** mezőbe kétbetűs kód kell (például HU); a „Magyarország” és a „Hungary” alakot a
  rendszer magától HU-ra alakítja;
- az **e-mail-címek** mindegyike érvényes cím legyen, és ugyanaz a postafiók csak egyszer
  szerepelhet (a kis- és nagybetű, valamint a `+` utáni címke nem számít). Nem menthető olyan cím,
  amely nem a szállás saját postafiókja: foglaló- vagy hirdetési portál címe, tourinform, no-reply,
  panaszkezelő, adatvédelmi, visszaélés-bejelentő vagy minta-cím, vagy egy hivatal címe (önkormányzat,
  polgármesteri hivatal, jegyző, állami hivatal, a település saját domainje, ingyenes levelezőn a település nevéből álló cím hivatali rövidítéssel vagy irányítószámmal, vagy a település honlapján közölt cím, vagy egy másik, messzi település szállásának címe (névrokon szállásé); ha a szállást a település
  üzemelteti, a szállás saját postafiókja a település domainjén elfogadható, pl. kulcsoshaz@morahalom.hu) — ilyenkor a piros sávban
  „Nem menthető: …” áll. Keresd meg a szállás saját címét, vagy hagyd üresen a mezőt, mert a levél
  a portálhoz menne, nem a szállásadóhoz.

Ha bármelyik mező hibás, **semmi nem mentődik** — a többi mezőbe írt változtatás sem (például a
tulaj-bemutatkozás) —, és a lap tetején piros sáv jelenik meg, „Nem mentettem:” kezdettel, utána
a hiba okával. Javítsd a jelzett mezőt, és írd be újra a többi változtatást is.

### Több e-mail-cím

Egy leadnek több e-mail-címe is lehet. Az **„E-mail-címek”** részben minden cím külön sorban áll:

- Új címet a **„További e-mail”** linkkel adsz hozzá; a sor végén lévő **×** törli a címet.
- Több címet egyszerre is beilleszthetsz egy sorba (például `info@szallas.hu; tulaj@gmail.com`) —
  a „;”, a „,” és a szóköz mentén külön sorokra bomlik. Ha egy cím már szerepel a listán, nem
  kerül be még egyszer, és a lista alatt ez áll: **„Kihagyva, mert ugyanaz a postafiók már a
  listán van:”**, mögötte a kihagyott címmel.
- A **„Megkeresés ide”** jelölésű cím az **elsődleges**: ez jelenik meg a mockon és a honlapon.
  Ha egy másik sorban jelölöd be, az a sor a lista elejére kerül. A megkeresés címzettjét a
  **Megkeresés** fülön, a **„Követett link készítése”** gomb melletti mezőben adod meg:
  - ha a leadnek **egy** e-mail-címe van, a mezőben már ott áll — ellenőrizd, és ha kell, írd át;
  - ha **több** címe van, a mező üres: te döntöd el, melyikre menjen a levél (általában az
    elsődlegesre), és azt írd be.
  A többi cím a lead adata: a rendszer **nem küld rá levelet**, és sehol nem jelenik meg
  nyilvánosan.
- A lap tetején az **E-mail** mellett a további címek száma látszik (például „+2”). Gépen, ha
  föléviszed az egeret, megmutatja a címeket; telefonon az **Adatok** fülön látod mindet.
- Ha minden sort kiürítesz és mentesz, a leadnek nem lesz e-mail-címe.
- **Új elsődleges címet csak forrással mentünk.** A címek alatti **„Az új cím forrása”** mezőbe
  írd be annak az oldalnak a címét (URL), ahol az e-mail-címet láttad (például a szállás
  honlapjának kapcsolat-oldala, egy portál-adatlap vagy a Facebook-oldal). A rendszer ezt az
  oldalt olvassa el, és csak akkor küld a címre, ha az oldalon tényleg ott áll.
  - Forrás nélkül az új elsődleges cím **nem mentődik**, a többi adat igen. A mentés után ez áll:
    **„Az új elsődleges e-mail-címet nem mentettem: add meg az oldal címét (URL), ahol láttad („Az új
    cím forrása”). A többi adatot elmentettem.”** A **„Vissza a leadhez”** linkkel térsz vissza.
  - Nem kell forrás, ha az elsődleges cím nem változik (csak a további címeket írod át), ha a
    listát kiüríted, vagy ha a címnek már van forrása a leaden (az **Elérhetőségek** fülön forrással
    szerepel).
  - Ha egy további címet teszel elsődlegessé („Megkeresés ide”), az is új elsődleges cím: forrás kell hozzá.

Az **„Adatok újragyűjtése”** a mentett e-mail-címeidet nem írja felül, nem törli, és az általad
törölt címet sem tölti vissza; az újonnan talált címek csak az **Elérhetőségek** fülre kerülnek,
a listádba nem. Ha a gyűjtés olyan címet talált, ami a listádon további címként szerepel, ott
**„további”** jelölést kap. A kézzel beírt, de a gyűjtés által nem talált cím ott nem jelenik meg.

## Mock-generálás

⚠️ **Ha ezen a leaden már van mock, a generáló panel CSUKVA van.** A mock-kártyák állnak elöl,
a generálás pedig egy összecsukott sor mögé került — kattints erre, és kinyílik:

> ▸ **Új mock generálása, forrás és szöveg-újraírás**

(Ha még egy mock sincs, a panel eleve nyitva áll — nincs mit elé tenni.)

A generáló panelben a **„Kinézet-típus”** kártyákon választod ki, milyen elrendezéssel
készüljön a mock, majd a gombbal indítod. Az elkészült mock az „előnézet ▸” linken nyílik —
ez a mock-kártyán, **a pillanatkép jobb alsó sarkában**, egy sötét pirulán ül (a képen, nem
mellette). Ha még nincs kép, ugyanott találod, a magyarázó doboz sarkában.

⚠️ **Legalább egy kinézetet ki kell választanod.** A választó többszörös, és alapból egy sincs
bejelölve; amennyi kártyát bejelölsz, annyi külön mock készül. Új mockhoz csak a **Parallax**, a
**Kapunyitás** és a **Névből növő** választható. Ha egyet sem jelölsz be, a generálás nem indul el:
a panel elutasító üzenetben kéri, hogy válassz. Alapértelmezett kinézet szándékosan nincs —
a rendszer soha nem dönt helyetted.

⚠️ **A Kapunyitás egy második képet kér.** Ennél a kinézetnél a nyitó-animációban egy kép kétfelé
nyílik, és mögötte a nyitókép marad — a kettő sosem lehet ugyanaz. A szétnyíló kép a szállás
fotóinak **második** képe, és különböznie kell a nyitóképtől (egy portálon újraközölt másolata sem
jó). Ha nincs ilyen, ez a mock nem készül el. A generálás eredménysorában (piros sáv) a hiba oka
áll, a sáv elején „A generálás elbukott:”, több kinézetnél „… mock készült el; a többi elbukott:”
után: „Kapunyitás: nincs a nyitóképtől különböző második kép…” vagy „Kapunyitás: a második kép a
nyitóképpel azonos…”. Ilyenkor két út van: **gyűjts további képet** a leadhez, vagy **válassz
másik kinézetet** (Parallax vagy Névből növő). Ha a második kép a nyitókép másolata, a több kép
önmagában nem biztos, hogy segít — ilyenkor a másik kinézet a biztos út.

### Napi AI-költségplafon

A generáló gomb alatt a **„Mai AI-költség”** sáv mutatja, mennyit költött ma a
mock-generálás, és mennyibe kerülnek nagyjából a kijelölt kinézetek. Ha a kijelölés
átlépné a plafont, figyelmeztet; a futás ilyenkor még elindul, de utána aznap már
nem indíthatsz újat.

A plafon elérésekor a gomb szürke, fölötte az „Elérted a napi
AI-költségplafont” kezdetű szöveg áll. Tenni nincs mit: holnap 0:00-tól (budapesti idő) újra
generálhatsz. A plafont a konzolról nem lehet átállítani.

Ugyanezt minden oldal fejlécében is látod: az **„AI ma”** pirulára kattintva
ott van a „Mai mock”, az „Átlag / mock” és a „Maradék”. Telefonon a pirulán nincs
felirat, csak a dollárösszeg és egy keskeny sáv látszik — arra koppints.

### Honnan tudod, hogy fut, és mikor bukott el

A generálás 1–2 percig tart, ezért **a lap tetején** — közvetlenül a szállás neve alatti sötét
sáv alatt — végig ott van egy világoskék csík: **„Mock generálása fut”**, mellette az **eltelt
idő** (percre-másodpercre ketyeg) és a „~1-2 perc — a lap magától frissül” felirat. Amíg fut:

- ha a csík azt írja: **„Mock generálása sorban vár”** — „a dolgozó hamarosan indítja”, akkor
  a generálást a háttérben futó **dolgozó** (a szerver külön munkafolyamata, ami a hosszú
  munkákat sorban végzi) még nem kezdte el, mert épp egy másik munkán dolgozik. Ilyenkor sincs
  teendőd: amint sorra kerül, a felirat „Mock generálása fut”-ra vált. Az óra a várakozás
  alatt is ketyeg, ezért ilyenkor az eltelt idő az 1–2 percnél több is lehet;
- ha ugyanerre a leadre közben újra megnyomod a generálást, ezt az üzenetet kapod:
  **„Erre a leadre már fut egy generálás.”** — nem indul második, várd meg az elsőt;
- a sáv megnevezi, HOL TART — de kétféleképpen, attól függően, hány kinézetet indítottál:
  **egy kinézetnél** a szakaszt írja ki (**„adatok betöltése”** → **„fotók gyűjtése és
  szűrése”** → **„szöveg generálása”** → **„oldal renderelése”**), **több kinézetnél** pedig
  azt, hány van kész a sokból (például „2/5 mock kész”). A kettő kizárja egymást: ha egyszerre
  több kártyát jelöltél be, a szakasz-feliratok helyett a darabszámot látod. Mindkettő valós
  adat — a motor jelenti, nem becsült százalék;
- a fejléc mock-pirulája nem „approved”-ot mond, hanem **„mock: generálás fut”** az eltelt idővel
  — a régi állapot nem állíthatja magáról, hogy ez a friss;
- a **„Mock és generálás”** fülön lüktető pötty jelzi, hogy ott dolgozik valami — akkor is
  látod, ha épp másik fülön állsz;
- a lap magától újratölt, nem kell frissítened.

✅ **A végét is kimondjuk.** Amikor kész, a sáv zöldre vált, kiírja, mennyi ideig tartott, és
ad egy **„Megnézem a mockot”** linket (több mock esetén **„A lead mockjai”**). Így akkor is
látod a végeredményt, ha közben máshol dolgoztál — nem tűnik el abban a pillanatban, ahogy
befejeződött.

⚠️ **Meddig marad ott?** Körülbelül **fél óráig**, utána magától eltűnik. Az eredményt a
rendszer elmenti, ezért a sáv a szerver újraindulása után is visszajön, a bukás oka is. Az **„Elrejtem”**
(×) gombbal magad is bezárhatod, de az csak a képernyőről veszi le: ha a fél órán belül
újratöltöd a lapot, visszajön. Ha a mock kell, ne a sávot keresd, hanem a **„Mock és generálás”**
fület — ott a lista nem évül el.

⛔ **Ha elbukik, azt is a lap tetején mondjuk meg.** Ugyanaz a sáv pirosra vált, és kiírja az
okot (például *„A generálás elbukott: Your credit balance is too low to access the Anthropic
API.”*). A kimenet a gomb fölött is ott marad, hogy ne ugyanazt a gombot nyomogasd egy olyan
hibára, amit előbb máshol kell orvosolni.

### A jobb oldali előnézet ENNEK a leadnek az adata

A kártyák mellett élő keretben látod, hogy néz ki **ennek a szállásnak** a lapja a kijelölt
kinézeten — a legutóbbi mock szövegével és képeivel, új generálás nélkül. Másik kártyát
jelölsz be, a keret azonnal átvált rá.

⚠️ Ha a leadhez **még nincs egyetlen generált mock sem**, nincs mit renderelni: ilyenkor egy
**MÁSIK szállás** mintája látszik ezen a kinézeten, és a kép alatti felirat ezt ki is mondja.
Az első mock után a saját lapja kerül a helyére.

### Régi „Séta a kapun át” mockok: a „Séta” sor

A **„Séta a kapun át”** kinézet új mockhoz már **nem választható** (a választóban nincs ilyen
kártya). A korábban vele készült mockok megmaradnak, és ugyanúgy megnyílnak. Ez a kinézet a
szállás fotóiból „sétát” épített: görgetés közben egymás után jönnek a különböző tárgyú képek
(**A ház kívülről**, **Kert és udvar**, **A kilátás**, **Asztalnál**, **Odabent**). Ehhez legalább
3 különböző tárgy kellett; ha kevesebb volt, a séta **elmaradt**, és a lap egy egyszerű,
egyhasábos oldal lett, ugyanezen a néven. Ez szándékos volt, nem hiba.

Egy ilyen régi mock kártyáján a **„Séta”** sor mondja meg az eredményt: **„elmaradt”** (sárga, a
tárgyak számával), vagy zölden, hány lépésből áll a séta.

## A nyitókép felülbírálása

A rendszer maga választ nyitóképet — **a legjobbat, nem a legnagyobbat** —, és minden képnél
kiírja, mit lát rajta. Ha nem értesz egyet vele, felülbírálhatod.

**Két helyen tudsz jelölni, és másképp néznek ki:**

- A **Fotók panelen** minden képnél ott a pontszám és az indoklás, a kép alatt pedig a
  **„Legyen ez a nyitókép”** gomb; az aktuálison **„ez a nyitókép”** áll. Kockázatos
  választásnál megerősítést kér.
- **„A mock szövege”** panelen egy sáv mutatja a nagy aktuális nyitóképet — rajta a
  **„NYITÓKÉP”** címke —, mellette a többi kép alkalmasság szerint. Itt a bélyegre magára
  kattintasz: „Kattints, ha mást akarsz a lap tetejére — a mock azonnal újrarenderelődik.”

- A jelölés **a leadhez tapad**, és a mock **azonnal újrarenderelődik** vele — a sáv ki is írja:
  „Kézi nyitókép — … választotta. A mock már ezzel van renderelve.”
- ⛔ **Kiküldött mockot NEM cserél ki alattad.** Ha a mock már ki lett ajánlva a leadnek, a
  csere elmarad, és a lap tetején piros sávban megjelenik az indok: *„Ez a mock már ki lett
  ajánlva a leadnek — a nyitóképét nem cseréljük ki alatta. A választást elmentettük: a
  következő generálás már ezzel készül.”* Amit a szállásadó egyszer megkapott, azt utólag nem
  írjuk át — a jelölésed viszont nem vész el.
- A **„Vissza a gépi választásra”** gombbal visszavonod a jelölést. Ez **nem a korábbi állapotot
  állítja vissza**, hanem újra lefuttatja a szabályt — az eredmény lehet más kép is, mint ami
  a jelölés előtt volt.
- Ha egy képről nincs ítéletünk, a sáv ezt kimondja („Erről a képről nincs ítéletünk — a mock
  kurátor-sorban marad”), nem találgat.

**⚠️ „nem ítélt” és „nem tölthető be” — KÉT KÜLÖNBÖZŐ dolog.** Könnyű összekeverni, pedig
egészen mást jelentenek:

- **„nem ítélt”** = nincs róla gépi véleményünk (nem néztük meg, vagy nem fért bele a
  pontozott képek körébe). A kép attól még tökéletes lehet.
- **piros sor a csempe alatt** = a képet MAGÁT nem sikerült betölteni, és ott áll az ok is —
  például *„Ez a kép már nincs meg a forrásnál — 404-et ad (hovamenjek.hu).”* Ilyenkor a
  csempén egy piros háromszög és a **„nincs kép”** felirat látszik, nem a böngésző
  törött-kép ikonja.

⛔ **Ha van ilyen kép, a választó alatt piros összegző sor jelenik meg:** *„N kép forrása nem
érhető el — ezek a képek a LEADNEK kiküldött lapon is törötten jelennek meg.”* Ez nem
szépséghiba: **ugyanezek a képek hiányoznak a szállásadónak megmutatott lapról is.** Ilyenkor a
Fotók fülön a **„Portál-fotók újragyűjtése”** a következő lépés, és utána új mock. Ha a fizetős
scrape-API-k ki vannak kapcsolva, ez a gomb szürke; ilyenkor a **„Fotók behúzása linkről”**
mezőbe másold be a portál-adatlap vagy a saját honlap linkjét (díjmentes).

### Közepes egyezés: „Jóváhagyom az egyezést”

Ha a beolvasott portál-adatlap csak **közepes egyezést** ad (pl. a név alig egyezik, de a
település és a cím igen), előbb a gép dönt. **Erősnek** veszi az egyezést, ha a név legalább
0,80-ig egyezik, és a hely az alábbi három út egyikén igazolódik:

- egyezik a **házszám**, vagy
- a térképi pont legfeljebb **50 m**-re van, vagy
- egyezik a **telefonszám**, és a térképi pont legfeljebb **150 m**-re van.

Akkor sem erős, ha a telefonszám eltér, vagy más az utca és a pont nincs 50 m-en belül; a
feloldatlan típusszó-eltérés (pl. „panzió” ↔ „apartman”) is a kurátornál marad. Erős egyezésnél a
fotók kérdés nélkül a leadhez kerülnek, és az okok között ez áll: *„közepes sáv, gépi döntés: ERŐS
(…) — fotók tulajdonítva”*.

Ha a gép **gyengének** ítéli (*„közepes sáv, gépi döntés: GYENGE (…) — fotók NEM tulajdonítva”*),
az adatlapot rögzítjük, a fotóit viszont nem adjuk a leadhez, amíg valaki meg nem nézi. Ilyenkor
a Fotók fülön, a link-mező alatt ez áll: *Közepes egyezés — kurátori jóváhagyásra vár:* és az
adatlap linkje, mellette az egyezés pontszáma és az okai.

1. Nyisd meg a linket, és nézd meg: tényleg ennek a szállásnak az adatlapja? (név, cím, képek)
2. Ha igen, kattints a **„Jóváhagyom az egyezést”** gombra. A rendszer újraolvassa az adatlapot
   (díjmentes, csak ezt az oldalt), és a fotói a leadhez kerülnek; a fenti üzenet megmondja a
   fotószámot előtte és utána.
3. Ha nem ennek a szállásnak az adatlapja, ne hagyd jóvá — a fotói így sosem kerülnek a mockra.

⚠️ Ha az adatlap közben megváltozott, és már gyenge egyezést ad, a jóváhagyás nem megy át, és az
üzenet megmondja, miért.

### ⛔ Törött képpel a rendszer NEM ENGEDI ki a mockot

Ez nem figyelmeztetés, hanem kapu. Amíg a mocknak törött képe van, **négy művelet meg van
tagadva**, és mindegyik megmondja az okát:

- a **jóváhagyás**,
- a **követett link** készítése,
- a megkeresés **e-mailben**,
- a megkeresés **SMS-ben**.

A lap képenként felsorolja, melyik kép miért nem érhető el — így látod, mit kell pótolni.

**A kiút attól függ, mit mond a kapu-doboz:**

1. **A rendes út** — friss képeket kell szerezni. A kapu-doboz maga az **„Adatok újragyűjtése”**
   gombra irányít (Adatok fül); ugyanezt a Fotók fülön a **„Portál-fotók újragyűjtése”** teszi.
   Mindkettő fizetős lekérés: ha a fizetős scrape-API-k ki vannak kapcsolva, a két gomb szürke.
   Ilyenkor a díjmentes út a Fotók fülön a **„Fotók behúzása linkről”**. Utána új mock, és a
   lead ép lapot kap.
2. **A kivételes út** — a **„Tudomásul veszem — törött képekkel hagyom jóvá”** gombbal
   átléphetsz a kapun. ⚠️ Csak akkor válaszd, ha tudod, mit vállalsz: a szállásadó **tényleg
   törött képeket fog látni** azon a lapon, amit róla készítettünk.

⚠️ **Ez a második gomb nem mindig van ott.** Csak akkor jelenik meg, ha a rendszer BIZTOSAN
tudja, hogy a kép törött. Van egy másik eset is: amikor a mockhoz **nincs renderelt lap**, amit
megnézhetnénk — ilyenkor nem a képekkel van baj, hanem nincs mit megvizsgálni. A doboz ezt ki is
mondja: *„Ehhez a mockhoz nincs megnézhető renderelt lap — generáld újra, a tudomásulvétel itt
nem segít.”* A teendő tehát **új mock generálása**, nem a fotók újragyűjtése.

**A reklámbannerek nem választhatók.** Ha egy képről kiderült, hogy egy MÁSIK cég hirdetése, a
csempéje halványan ott marad — a felirata **„kizárva”**, és megnevezi, mit lát rajta
(**„nem kerül a lapra”**) —, de nem lehet rákattintani: a generált oldalra sem kerül ki.

⚠️ **A „nem találtunk fotót” a LEADRŐL szól, nem rólunk.** Ha nálunk akad el valami (például
elfogy a kép-forrás napi kerete), azt a panel külön mondja meg — olyankor a lead ártatlan, és
érdemes később újrapróbálni.

## A Fotók fül — portál-képek és Google Places-képek

A Fotók fül **két sávban** mutatja a lead képeit: balra a **„Portál-adatlap”** képeit (amit a
foglaló-portálon a szállásadó maga tett ki), jobbra a **„Google Places”** képeit (ezek többnyire
vendégek fotói). Asztali gépen a két sáv egymás mellett áll, telefonon egymás alatt — így a
kettőt közvetlenül össze tudod vetni.

**A Google Places-kép pénzbe kerül, ezért a rendszer magától nem kéri le.** A lap megnyitása
és frissítése soha nem fizet: a Places-sáv csak azt mutatja, ami már el van tárolva. Két eset
van, amikor mégis lekérjük:

- **Neked kell döntened:** ha a portál-képeket gyengének látod, a Places-sávban a
  **„Places-fotók lekérése”** gombbal kérhetsz Google-fotót. Ha a fizetős scrape-API-k ki
  vannak kapcsolva, a gomb (és a **„Places-fotók újrakérése”** is) szürke, alatta ugyanaz a
  *„Fizetős lekérés — …”* mondat áll; ilyenkor Places-fotó nem kérhető. A gombon ott a **„fizetős”**
  címke: ez egy fizetős Google-lekérés (1 hely-lekérdezés + legfeljebb 6 fotó), de
  **leadenként csak egyszer** — az eredményt eltároljuk, és újra nem fizetünk érte.
- **Ha a leadnek egyáltalán nincs portál-fotója**, a generálás egyszer magától lekéri a
  Places-fotókat (különben üres lenne a mock). A sáv ezt ki is írja: *„Ennek a leadnek nincs
  portál-fotója, ezért a rendszer egyszer, automatikusan lekérte a Google Places-fotókat”*.

A Places-sáv fejlécén egy címke mondja meg, hol tart a Places-rész:

- **„Places: nincs lekérve”** — ez a kiinduló állapot: még senki nem fizetett érte. Itt áll a
  **„Places-fotók lekérése”** gomb.
- **„Places: lekérés…”** — a lekérés folyamatban van. Ne frissítsd a lapot, a képek ugyanide
  érkeznek; ilyenkor nincs gomb, így kétszer sem kérheted.
- **„Places: lekérve · tárolva”** — megvannak a képek; újra csak akkor kérjük le, ha a lead
  neve vagy helye megváltozik, vagy a tárolt képek elérhetetlenné válnak.
- **„Places: auto-lekérve · tárolva”** — ugyanez, csak a képeket a generálás kérte le magától,
  mert a leadnek nem volt portál-fotója.
- **„Places: nincs fotó · tárolva”** — a Google nem talált fotót (vagy talált egy helyet, de
  nem biztos, hogy ez a szállás, ezért a képeit nem használjuk). Ez is eredmény, el van
  tárolva — ugyanezért nem fizetünk újra.
- **„Places: elavult”** — a tárolt eredmény egy korábbi névre vagy helyre szól, vagy a képei
  elérhetetlenné váltak. A **„Places-fotók újrakérése”** gombbal kérheted újra (ez is fizetős).
- **„Places: nincs hely-adat”** — a leadnek nincs helykoordinátája, ezért a Google Places nem
  kérdezhető, és gomb sincs.
- **„Places nem elérhető”** — a Google-tól nem kaptunk választ: elfogyott a napi kvótánk, a
  Google elutasította a kulcsunkat, hálózati hiba volt, vagy ezen a gépen nincs beállítva
  API-kulcs. A doboz megnevezi, melyik történt. Ez a mi korlátunk, nem a lead hibája;
  **ezért a lekérésért nem fizettünk**, és semmi nem tárolódott. Az **„Újrapróbálom”** gombbal
  később újra megpróbálhatod — ez ugyanúgy **fizetős** lekérés, mint az első.
- **„Places: frissítsd a lapot”** — a mi kérésünk szakadt meg útközben (például elment a
  hálózat), ezért nem tudjuk, lefutott-e a lekérés. Frissítsd a lapot: ha lefutott, az
  eredmény már tárolva van, és nem fizetünk érte újra; ha nem, a sáv újra a gombot mutatja.

Ha egy sávban több kép van, mint amennyi elfér, a sáv a dobozon belül görgethető: alatta a
*„még N kép lent — görgess a rácsban”* sor jelzi, hogy van még kép.

### Fotók behúzása linkről — díj nélkül

Ha böngészés közben megtalálod a szállás **portál-adatlapját** vagy a **saját honlapját**, a
képeit közvetlenül a leadhez kötheted. A Fotók fül alján a szövegmezőbe illeszd be a linket
(soronként egyet, egyszerre legfeljebb tízet), és kattints a **„Fotók behúzása linkről”**
gombra.

- **Nem kerül pénzbe:** csak a megadott oldalakat olvassuk be — nincs webes keresés és nincs
  Google Places-lekérés. (A **„Portál-fotók újragyűjtése”** gomb ezzel szemben keresést is
  indíthat, ha a leadnek kevés ismert adatlapja van.)
- **Portál-adatlapnál** ugyanaz az ellenőrzés fut, mint a gyűjtésnél: a rendszer csak akkor
  köti a képeket a leadhez, ha az oldal igazolja, hogy ez ugyanaz a szállás. Ha csak
  közepesen biztos, az adatlapot megjegyzi, de a képeit nem teszi ki. A szallas.hu linkjét
  annak nyílt párján (booked.hu) olvassuk.
- **Saját honlapnál** a rendszer a főoldal és a galéria-oldal képeit gyűjti, és kiszűri a
  logókat, ikonokat, hirdetéseket és a túl kicsi képeket. A honlapot három esetben fogadja el:
  ha az a leadnél tárolt honlap; ha a **domain neve** viseli a szállás nevét, és az oldalon
  szerepel a szállás települése; vagy ha az oldalon a szállás neve mellett a lead
  **telefonszáma** is ott áll. Az nem elég, hogy a szállás neve szerepel valahol az oldalon —
  egy település- vagy gyűjtőoldal több szállást is felsorolhat. ⚠️ Turisztikai vagy úti-portál
  jellegű oldalnál, és ha a szállás neve csak helynevekből áll, a „domain + település” nem elég:
  ilyenkor csak a **telefonszám** vagy az **utca és házszám** igazolja. Ezek a képek a rácsban
  **„saját honlap”** forrással jelennek meg.
- **Ha a link nem igazolódik saját honlapként,** a rendszer **idegen adatlapként** olvassa újra,
  és ehhez kemény azonosító kell: telefonszám, házszám vagy legfeljebb 150 m-es térképi pont.
  Az eredménysorban ilyenkor ezek állhatnak: *„nem saját honlap, adatlapként: …”* (idegen adatlapnak
  elfogadva, de csak közepes egyezéssel: a fotók a **„Jóváhagyom az egyezést”** után kerülnek a
  leadhez; ha az adatlap egyértelműen átmegy, nincs üzenet, csak nő a fotószám), *„…; adatlapként sem: …”* (egyik úton sem
  igazolódott), *„idegen oldal, kemény azonosító nélkül …”* vagy *„egy idegen oldal főoldala nem
  adatlap”* — ilyenkor az adatlap pontos linkjét másold be, ne a főoldalt.
- **Az eredményt a lap tetején egy sor mondja meg:** hány fotója volt a leadnek előtte és
  utána, és melyik link miért nem adott képet (például *„az oldal elutasította a gépi
  olvasást”*, *„az oldal nem létezik”*, vagy hogy az oldal nem igazolja a szállás nevét és a
  települését). A már kiküldött mockot ez nem írja felül — a képek a következő mockban
  jelennek meg.

## „A mock szövege” — a szöveg-panel

Az **„A mock szövege”** panelen látod, amit a szállásadó olvasni fog — és itt kérhetsz rajta
változtatást. Két chip-csoport van, és **csak az alsó kattintható**:

- **„Ezeket a hirdetésből eladja”** — amit a szöveg már említ. Ezek csak tájékoztatnak,
  nem lehet rájuk koppintani.
- **„Ezeket nem említi — koppintson, hogy bekerüljön”** — a kimaradt tények. **Ezek a
  kattinthatók.**

⚠️ A koppintás **nem cseréli le a szöveget**, hanem beírja a tételt az alatta lévő utasítás-mezőbe
(**„Mit csináljon másképp? (elhagyható — vagy koppintson a fenti pontokra)”**) — ugyanoda,
ahova te is írhatsz saját kérést. A panel ezt maga is kimondja. A tényleges átírást a
**„Szöveg újragenerálása”** gomb indítja. Az átírás a háttérben fut, kb. egy percig. Ha közben
újra megnyomod, a lap tetején egy üzenet jelzi, hogy ehhez a mockhoz már fut egy átírás. Nem
indul második: várd meg, amíg a futó befejeződik (kb. 1 perc), és frissítsd a lapot.

A forrás-panel „igazolt tény kimaradt” sora is ide mutat vissza, és **pontosan ugyanazt a
listát** mutatja, mint a fenti chipek — ugyanannyi tételt, ugyanazokkal a nevekkel. Ha a kettő
eltérne, az hiba: jelezd, ne találgass, melyik az igaz. (Korábban a lenti sor a nyers listát
írta ki, a fenti pedig a megszűrtet, így ugyanaz a lap két különböző számot mondott.)

⛔ **Meddig írható át?** Nem a jóváhagyás a határ — az után is újragenerálhatod. A szöveg
abban a pillanatban fagy be, amikor a Megkeresés fülön megnyomod a
**„Követett link készítése”** gombot: onnantól a mock ki van ajánlva a leadnek, és nem
írjuk át a címzett alatt. ⚠️ **Ez a küldés ELŐTT történik** — hiába nem ment még ki levél,
a link elkészítése után már elutasítást kapsz. Ilyenkor a kiút: **generálj új mockot**, ha
másik ajánlatot akarsz adni.

### Kézzel átírni — mezőnként vagy a mock-előnézeten

Ha csak egy szó, egy elírás vagy egy túl hosszú alcím zavar, nem kell az egész szöveget
újraíratni az AI-val: a mock szövegét **kézzel is átírhatod**. Két út van, ugyanazt az adatot
írják, és ugyanúgy mentődnek.

**A) Mezőnként, a mock-kártyán.** Nyisd ki a kártyát (**„Részletek ▾”**), és nyisd ki
**„A mock szövege — kézi átírás”** blokkot. A kártya ilyenkor a teljes sort kapja. Benne minden
mező: főcím, dőlt kiemelés, alcím, felső sor, bemutatkozás, kiemelések, szakasz-címek. Mezőnként
ott áll, hol jelenik meg — ami az adott sablonon nem látszik, annál ez:
**„ezen a sablonon NEM látszik”** (attól még átírhatod; másik sablonon látszhat).

- Az átírt mező **„kézzel átírva”** jelet kap, alatta az eredeti AI-szöveg.
- **„Eredeti visszaállítása”** — csak azt az egy mezőt.
- **„Minden mező vissza az eredetire”** — mindet (megerősítés után; utána **„Mentés”**).
- **„Elvetem a változásokat”** — a még nem mentett gépelést dobja el, a legutóbb mentett
  állapotra áll vissza.
- Kiemelést a **„+ Új kiemelés”** gombbal adsz hozzá, a sor melletti × törli.

**B) Helyben, a mock-előnézeten.** A kártya képén a **„szöveg szerkesztése ▸”** link a mockot
egy kurátori előnézetben nyitja — **új fülön** (a lead-lap a régi fülön marad; a lead ezt soha
nem látja, a sima előnézet-link változatlan). Felül nyomd meg a **„Szöveg szerkesztése”** gombot:
a szerkeszthető szövegek szaggatott keretet kapnak. Gépen kattints rá, és írd át ott, ahol áll —
**Enter** = kész, **Esc** = elveti. Telefonon a lap ezt írja: **„Koppintson egy keretes
szövegre”** — a koppintásra a szöveg szerkeszthető lesz, és a **„Kész”** gombbal zárod le (Esc
telefonon nincs). A főcímben jelölj ki egy részt, és a **„Dőlt”** gombbal az lesz a dőlt
kiemelés. Alul a sáv mutatja, hány mezőt írtál át; telefonon a **„Részletek”** nyitja a listát
és az őrök eredményét. A sáv **„Elvetem a változásokat”** gombja itt is a még nem mentett
átírásokat dobja el; a **„Vissza a leadhez”** gombbal jutsz vissza a lead-lapra (vagy zárd be
a fület). Üresen nem hagyható a főcím, az alcím és a bemutatkozás, és **legalább egy kiemelés**
kell — a lap ezt mondja: **„Legalább egy kiemelés kell.”**
Itt csak azt írhatod át, ami az adott sablonon látszik — a többit a sáv megnevezi, azt az A)
úton írd át. Ha a sablon a bemutatkozónak csak az első mondatát mutatja, az átírás csak azt a
mondatot cseréli, a bekezdés többi része marad.

**Mentéskor** csak a szöveg cserél (kinézet, fotók, elrendezés marad). Gépi (AI-) őr a kézi
szövegen **nem fut**: a mentés utáni visszajelzés (az előnézeten a sáv) azt írja, hogy **„Vera ítélete
kell a küldéshez”**, és a
mock kártyáján a **„Vera-ellenőrzés”** jelvény **„hiányzik”** értékre vált. Amíg erre a szövegre
nincs ítélet, a mock nem küldhető ki (lásd lent: *Vera-ellenőrzés a kurátori mockon*). A korábbi
ítélet és a korábbi kiküldéskori nyugtázás a szöveg-cserével érvényét veszti.
Korlátok: főcím 140, alcím 160, bemutatkozás 600, szakasz-cím 90 karakter, legfeljebb 6
kiemelés (egyenként 80 karakter); a főcím, az alcím és a bemutatkozás nem lehet üres.

⚠️ A **„Szöveg újragenerálása”** (AI) a kézzel átírt mezőket **nem írja felül** — azok
rögzítve maradnak, az AI csak a többit írja újra. Teljesen **új mock** generálásakor viszont a
kézi szöveg nem vándorol át. A befagyás szabálya ugyanaz, mint fent: kiajánlott mock szövegét
kézzel sem lehet átírni.

## „Honnan tudjuk?” — a szöveg forrásai

A **„Mock és generálás”** fülön, a szöveg-panel alatt a **„Honnan tudjuk? — a szöveg forrásai”**
panel mutatja, MIBŐL dolgozott a generátor ennél a mocknál (a generáláskori pillanatképből — ha
azóta újragyűjtöttél, az itt nem látszik, csak a következő mockban). A panel csak azokon a
mockokon jelenik meg, amelyek **a forrás-panel élesítése ÓTA** készültek: a korábbiakhoz nincs
pillanatkép, ezért panel sincs — generálj újat, és megjelenik.

![Képernyőkép: a „Honnan tudjuk?” forrás-panel](assets/hu/source-panel.png)

1. Fent négy forrás-kártya: portál-adatlapok, vendég-vélemények, tulaj-bemutatkozás, képek —
   számokkal. A szaggatott szegélyű kártya hiányzó forrást jelent (pl. „nincs megadva”
   tulaj-bemutatkozás): ez nem hiba, de ha pótolható, pótold — a tulaj-bemutatkozást az
   **„Adatok”** fülön, a **„Begyűjtött adatok — szerkeszthető”** blokk **„Tulaj-bemutatkozás”**
   mezőjében írhatod be; a hiányzó portál-adatra pedig ugyanott indíthatsz újragyűjtést.
2. Alatta a mock szöveg-elemei tény-chipekkel — főcím, bemutatkozó, kiemelések és így tovább.
   ⚠️ Itt **csak az az elem jelenik meg, amelyikhez tartozik chip**: ha egy elemre (tipikusan
   az alcímre) egyetlen tény sem illeszkedik, az a sor némán kimarad a panelről. Ne lepődj meg,
   ha nem látod mindegyiket — a képen sincs rajta mind.
   A chip színpöttye a forrás: cián = vendég-vélemény, zöld = tulaj-bemutatkozás,
   piros = forrástalan, **sötétkék = minden más** (jellemzően a portál-adatlap, de ide esik a
   szállás saját leírásából kinyert és a be nem azonosított forrású tény is).
   **A chipre kattintva megnyílik a forrás-doboz**, négyféle tartalommal:
   ① szó szerinti, gépileg ellenőrzött idézet a forrás nevével;
   ② **„A szolgáltatás-listájában szerepel (nincs külön szöveg-idézet).”**;
   ③ **„A leírás-elemző nyerte ki a szövegből (ehhez nem készül szó szerinti idézet).”**;
   ④ a PIROS chipnél **„FORRÁSTALAN”** — **„Ezt az állítást egyik forrás sem támasztja alá —
   a tényhűség-őr jelölte. Újragenerálás vagy kézi javítás javasolt.”**
   A ② és ③ nem hiba (ott nincs mit idézni), a ④ viszont **cselekvést kér** — ez az egyetlen,
   amivel dolgod van. Újabb kattintás csukja.
3. A zöld sáv azt igazolja, hogy nincs forrás nélküli állítás; ha lenne, piros sávot látsz a
   tételekkel. Alatta az „igazolt tény kimaradt” sor: ezek benne vannak a forrásokban, de a
   szövegből kimaradtak — a fenti szöveg-panelen egy koppintással visszaadhatod őket az
   újragenerálásnak.
4. A „csak a problémák” pipával a panel elrejti az egészséges részeket, és csak a piros
   chipes elemeket meg a figyelmeztetéseket hagyja fent — gyors ellenőrzéshez.

## Forrás-csomag és generálás kurátori szöveggel (Poe)

Ha a mock szövegét nem az AI-szövegíró írja, hanem egy kurátor (Poe, a digitális munkatárs, vagy
te magad), ezt a két felületet használod. Mindkettő ugyanazt a forrás-adatot mutatja, amit a
generálás a szövegírónak adna — se többet, se kevesebbet.

### A „Forrás-csomag” fül — mit szabad állítani?

A lead-lap **„Forrás-csomag”** füle (a mockok füle után) csak olvas: a megnyitása semmit nem hív
(Places, AI), a lap alján ki is mondja: **„Tárolt adat — a lap megnyitása semmit nem hív (Places, AI).”**
Fentről lefelé:

1. **„Azonosság és hely”** — a név és a hely, amit a szöveg megnevezhet. Ha a régiónak nincs
   adata, kimarad, és a szövegíró sem találhat ki régiót.
2. **„Valós számok”** — szám a szövegben csak innen jöhet (például a Google-átlag). Ami itt
   nincs (szobaszám, m², km, ár), az kitalált tény.
3. **„Igazolt szolgáltatások”** — a portál jellemző-listája és a leírásból kiemelt tételek. A
   „leírásból” jelölésű tétel szó-egyezés: a leírás szövegében ellenőrizd, mielőtt építesz rá.
4. **„Portál-leírások”** — a levágott leírások (a tulaj saját bemutatkozása elöl). Idézet-alapú
   tény csak ebből és a vendég-hangból lehet. A **„Teljes szöveg”** gomb kinyitja a levágott részt.
5. **„Vendég-hang”** — a szövegíróhoz menő vélemények. A kiszűrtek is látszanak, áthúzva, az
   okkal (4★ alatti, túl rövid, duplikátum, a kereten túli). Ha a tárolt Google-vélemények
   30 napnál régebbiek, a fül nem kéri le újra őket — azt írja, hogy **„a generálás frissíti”**.
6. **„A modell által látott fotók”** — a tárolt fotók közül csak az első négyet látja a modell.
   Amit a szöveg a képről állít, annak ezeken kell látszania.
7. **„Kitöltendő mezők sablononként”** — melyik szöveg-mező kerül ki a lapra az egyes
   sablonokon („látszik” / „nem látszik”). Telefonon a táblázat oldalra görgethető.
8. **„Szobák”** — **„a szövegíró NEM látja”**: a szobák egyenesen a szoba-szakaszba kerülnek, a
   szövegben szobaszámot és szobanevet ne írj.
9. **„A csomag nyersen”** — a **„Megnyitom”** gombbal a teljes csomag JSON-ban, ellenőrzéshez.

### Az űrlap — „Generálás kurátori szöveggel”

Két helyről éred el, és mindkettő ugyanaz az űrlap: a **„Mock és generálás”** fülön a
**„Generálás kurátori szöveggel”** lenyíló panel, vagy a mellette álló **„saját lapon”** link
(`/lead/<azonosító>/curate`). A saját lap címe `?t=sablon1,sablon2` résszel előre bepipálja a
sablonokat — Neo ezt az URL-t írja a jegyébe.

1. Válassz **1 vagy 2 sablont** — mindkettő ugyanazt a szöveget kapja. Csak a **Parallax**, a
   **Kapunyitás** és a **Névből növő** választható. A harmadiknál a gomb tiltott: **„Legfeljebb 2
   sablon.”** Sablon nélkül a generálás nem indul el, elutasító üzenet kéri a választást.
2. Töltsd ki a mezőket. Mindegyik alatt zöld címke mutatja, melyik bepipált sablonon látszik;
   a szürke („NEM látszik”) mező azon a sablonon nem kerül ki a lapra. A főcím, az alcím, a
   bemutatkozó bekezdés és legalább egy kiemelés kötelező. A dőlt kiemelésnek szó szerint a
   főcímben kell állnia — az **„Így jelenik meg:”** sor mutatja az eredményt.
3. Kiemelést a **„+ Új kiemelés”**, idézett tényt a **„+ Új tény”** gombbal adsz hozzá. A tény
   idézetének SZÓ SZERINT a forrásban kell lennie (portál-leírás vagy vélemény) — ha nem
   egyezik, a tény kiesik, de a generálás nem áll meg.
4. Gépelés közben a szerver ugyanazokkal a szabályokkal ellenőriz, mint a generálás: alul
   összegző sor áll („… hiba — így nem generálható.” vagy „Generálható · … mock”), alatta a
   figyelmeztetések (például berendezés-leírásból álló kiemelés, ami kiesik).
5. A **„Generálás ezzel a szöveggel”** gomb indít. AI-szövegíró nem fut, és gépi (AI-) őr
   sem: a gép a fotókat és a kinézetet adja, a szöveget Vera ellenőrzi (lásd lent:
   *Vera-ellenőrzés a kurátori mockon*). A haladás-sáv a szöveg-szakaszban ezt írja:
   **„kurátori szöveg ellenőrzése — AI nem ír”**. Ha a napi AI-keret elfogyott, a gomb tiltott.
6. Az elkészült mock kártyáján pirula mondja ki, ki írta a szöveget (Poe-nál: „Poe írta”).

## A mock-kártya pillanatképe

Minden mock a saját **kártyáján** ül, és a kártya tetején egy pillanatkép mutatja, hogyan néz
ki a mock nyitóképernyője — ugyanaz a kép, ami a megkeresésbe is megy. Így nem kell megnyitni
mindegyiket ahhoz, hogy lásd, melyik lett jó.

A kép **nem készül el magától**, mert a legyártása jó néhány másodpercig tart. A kártya
megmondja, hol tart:

- **„Még nem készült pillanatkép”** → a **„Kép kérése”** gombbal indítod.
- **„Pillanatkép készül…”** → fut; frissítsd a lapot kicsit később.
- **„Nincs pillanatkép”** → hibázott, és a kártya megnevezi az okát. Ilyenkor a gomb felirata
  **„Újra”**.

ℹ️ Ha nincs kép, a kártyán **nem jelenik meg törött képikon** — helyette ez a magyarázó doboz
áll. Ez szándékos: egy néma törött ikonból nem derülne ki, hogy kérni kell.

### A „Kapuk” jelvénysor

A kártyán rövid nevekkel látod a mock legenerálásakor futott gépi ellenőrzések verdiktjét:

| Jelvény | Mire felel |
|---|---|
| **Tényhűség** | minden kemény tény (szám, ár, férőhely) forrásból származik-e — nincs-e kitalálva; és nem rakott-e össze a szöveg két külön forrásolt tényből egy harmadikat (lásd lent: összevont hely) |
| **Piac** | a szöveg megnevezi-e azt, amiért egy vendég valóban választ (a rendszer másutt **„Marketing-őr”**, a küldés-felugróban **„Piac-kapu”** néven mutatja ugyanezt). ⚠️ Ennek semmi köze a **Beállítások → „Piacok — jogi csomag”** panelhez |
| **Dizájn** | a generált oldal viseli-e a kötelező szerkezeti szabályokat (ikonok, tokenek, modul-horgonyok) |
| **Nyitókép** | a lap tetejére került fotó elérte-e a minőségi küszöböt (a pontszám és a téma külön is ott áll a kártyán) |
| **Vera-ellenőrzés** | csak a kurátori (Poe-) vagy kézzel átírt szövegű mockon: Vera ítélete a MOSTANI szövegre. Ilyen mockon a Tényhűség, a Piac és a vendég-kritikus nem fut, a jelvényük nem jelenik meg |

**Mit talált a Tényhűség?** Ha a jelvény sárga, a **leletek számát** is mutatja (például
„6 forrás nélküli”, a végén egy ▾ nyíllal). Koppints rá: a kártyán kinyílik a lista, amire az őr nem
talált forrást, alatta a teendő. Újra koppintva becsukódik. Régebbi mockon, ahol a lista nem
volt eltárolva, a jelvényen továbbra is csak **„megjelölve”** áll.

A lap **MINTA-jelölt** szakaszait (minta-szobák, minta-szolgáltatások, minta-programok) a
Tényhűség nem ellenőrzi: azok nem állítanak tényt, ezért nem lehetnek forrás nélküli leletek —
így ugyanaz az adat minden kinézeten ugyanazt az ítéletet kapja. A jelvény ítéletét a talált
tételek listája adja: ha az őr megjelölné a mockot, de egyetlen forrás nélküli tényt sem nevez
meg, a jelvényen `error` áll (nincs ítélet), nem sárga.

**Összevont hely.** Két forrásban álló szó egymás mellett még nem bizonyítja a viszonyukat. Ha a
forrás külön mondja, hogy van kert és hogy van reggeli, a szöveg nem írhatja, hogy „reggeli a
kertben”; ha egy szolgáltatás-listán „Uszoda” áll, nem írhatja, hogy „uszoda a villában”. Ezt a
Tényhűség gépiesen is megjelöli (a jelvény ilyenkor sárga, AI nélkül is), a vendég-kritikus pedig
megállító kifogásnak veszi. A „kerttel”, „kertes”, „teraszos” alak nem számít helyviszonynak. A
javítás: a helyhatározó elhagyása, vagy a két tény külön mondatban.

**A jelvény színe:** zöld = rendben · **sárga = lelet van, vagy nincs ítélet**. Ha egy kapu
lefutott, de nem tudott ítélni, a jelvényen a nyers `error` szó áll — sárga alapon, mert nincs
ítélet. Ugyanígy sárga a **„Vera-ellenőrzés”** jelvény, amíg **„hiányzik”**. Ha egy kapu egyáltalán nem futott, a jelvénye meg sem jelenik.

⛔ **A jelvény nem az utolsó szó — a küldésnél derül ki, mi állít meg.** Ne a jelvények
színéből próbáld kitalálni, kimehet-e a megkeresés: nyomd meg a küldést, és ha a rendszer
akadályt lát, **felugró áll meg elé**, ami MEGNEVEZI a kaput és leírja, mit talált. Ott
döntesz: **„Mégsem”**, vagy **„Kiküldöm mégis”**. A felugró mezője (**„Megjegyzés a naplóba
(nem kötelező)”**) elhagyható — a napló üresen is rögzíti, hogy te vállaltad.

A felugró **többet tud, mint a kártya jelvényei**:
- a **Nyitókép** jelvény önmagában sosem állít meg — sárgán is kimegy a levél. A Tényhűség, a Piac, a Dizájn
  és a Vera-ellenőrzés viszont igen;
- van egy megállító kapu, aminek **nincs jelvénye a kártyán**: a **„Demó-keretezés”** (rajta
  van-e a kiküldendő lapon az „előzetes terv” keretezés, és nem állítja-e a lap magáról, hogy
  már élő, hivatalos oldal). A felugró ezen a néven nevezi meg;
- ugyanígy jelvény nélkül állít meg a **„Vendég-kritikus”**: egy szállóvendég szemével olvassa
  a generált szöveget (tükörfordítás, tegezés, vendég-véleményből lett ígéret, például
  „bérelhető kerékpár” abból, hogy a házigazda egyszer kölcsönadta a biciklijét). Mindig
  megállító kifogás az is, ha a szöveg a forrásban nem álló hely- vagy minőség-részletet tesz
  hozzá egy valódi tényhez — például „grillezés a fedett teraszon”, amikor a forrás csak grillt
  említ, vagy „saját”, „fűtött”, „őrzött” jelzőt, amit semmi nem igazol. Ugyanígy megállít a
  forrásban nem álló kültéri TÁRGY akkor is, ha nem egy tényhez toldották (például terasz, kerti
  bútor, kerti pihenő, grill, bogrács, kemence, jakuzzi, szauna, játszótér, függőágy, stég). Forrásnak
  az adatlap, a leírás vagy a vendég-vélemény számít, a fotó NEM: egy fotón jól látszó teraszt is
  meg kell neveznie valamelyik szöveges forrásnak. A kertre, erkélyre, medencére ez a tárgy-szabály
  nem vonatkozik — de a velük összevont hely-állításra igen: ha a forrás külön mondja a kertet és a
  reggelit, a „reggeli a kertben” megállító kifogás (a felugróban „tulzas_a_forrashoz” jelöléssel),
  mert a forrás a kettő viszonyát nem mondja ki (lásd fent: Összevont hely). Amit talál,
  azt generáláskor az író már kijavítja. A felugró két esetben nevezi meg: ha két javító kör után
  is maradt blokkoló kifogás (ilyenkor felsorolja a kifogásolt szövegrészeket), vagy ha a
  vendég-kritikus nem tudott ítélni (például nem válaszolt az AI) — ekkor azt írja, hogy az őr nem
  tudta ellenőrizni a mockot, és a küldés ugyanúgy megáll. Generáld újra a mockot, hogy az őr
  lefusson. A vendég-kritikus csak magyar nyelvű lapon fut; idegen nyelvű lapon nem állít meg;
- a kártyán a vendég-kritikus indoklása a nem blokkoló, csak **javítandó** kifogásokat is
  felsorolja („… javítandó maradt (nem blokkol, nézd át)”). Ezek nem állítják meg a küldést;
  olvasd el őket, és ha valamelyik zavar, írasd újra a szöveget az **Új mock generálása, forrás
  és szöveg-újraírás** panelen; ha nem zavar, a mock így is kimehet;
- a **Piac** kapu a vendég-kritikus javítása **után**, a ténylegesen kiküldendő szövegen ítél.
  Ha ott nem tud ítélni, az indoklása az, hogy a kiszállított szöveg nem ítélhető, és a felugró
  a **Piac-kapu** néven állítja meg a küldést. Ilyenkor is a mock újragenerálása a teendő;
- a **képek állapotát** sem a jelvények mutatják. Ha a kiszállított lapon törött kép van vagy
  egyetlen szállás-fotó sincs, azt is a felugró mondja meg — **„A kiszállított lap képeivel baj
  van — kiküldöd mégis?”** címmel akkor, ha közben az őrök nem találtak semmit; ha van őr-lelet
  is, a cím az **„Az őr megjelölte ezt a mockot — kiküldöd mégis?”**, és a kép-baj a felsorolásban
  áll. Fotó nélküli mocknál a kártya maga is kiírja: *„Ez a mock használható fotó NÉLKÜL
  készült… Kiküldés előtt gyűjts friss adatot, és generálj újat.”* — ilyenkor a jó válasz az új
  gyűjtés, nem a vállalás. (Ha mégis fotó nélkül küldenél, azt a kártyán, a **„Mégis kiküldöm
  fotó nélkül…”** lenyíló alatt kell vállalni, és ott az indoklás **kötelező**.)

⚠️ **Két esetben NINCS „Kiküldöm mégis”** — ott a küldés nem vállalható, újat kell generálni:
ha a mockhoz **nincs renderelt lap**, vagy ha **egy újabb generálás felülírta a lap fájlját**
(ilyenkor a link már más tartalmat vinne, mint amit jóváhagytál).

⚠️ **Hiányzó Vera-ítéletre sincs „Kiküldöm mégis”.** A felugró kimondja, hogy erre a szövegre
még nincs ítélet, és csak **„Bezárás”** gombot ad: előbb az ítéletet kell rögzíteni a mock
kártyáján. FLAG-ítéletnél viszont a megszokott megerősítés érvényes — a felugró a Vera által
leírt okot és a jelentés helyét mutatja.

### Vera-ellenőrzés a kurátori mockon

A kurátori (Poe-) szövegű és a kézzel átírt mockon gépi őr nem fut — a szöveget Vera, a
tényellenőr digitális munkatárs ítéli meg, a saját jelentése alapján. Az ítéletet a mock
kártyáján rögzíti:

1. Amíg nincs ítélet, a kártyán, a jelvénysor alatt nyitva áll a **„Vera ítélete erre a
   szövegre”** doboz.
2. Válaszd ki: **PASS** (rendben) vagy **FLAG** (sértést talált).
3. A **„Jelentés (fájl a jelentéseid között)”** mezőbe a jelentés helyét írd (például
   `jelentesek/2026-10-05-02dbb6c2.md`) — kötelező, legfeljebb 200 karakter. Ha nem Vera, hanem
   te rögzíted: nyisd meg Vera jelentését a `vera/jelentesek/` mappában, és annak a fájlnevét írd
   be — ítéletet jelentés nélkül ne rögzíts.
4. A **„Megjegyzés”** mező FLAG-nél kötelező: egy mondat arról, mi blokkol (legalább 10
   karakter). PASS-nál elhagyható.
5. **„Ítélet rögzítése”**. Ha valami hiányzik, a hibát a mező alatt látod, és semmi nem mentődik.

Rögzítés után a doboz eltűnik, és egy sor marad: ítélet · ki rögzítette (a bejelentkezett
felhasználó) · mikor · jelentés · megjegyzés. A sor végén az **„új ítélet”** újra kinyitja a
dobozt. Ha a szöveget később kézzel átírod, az ítélet elvész, és a jelvény újra **„hiányzik”** —
az új szövegre újra ítélni kell. A **„Szöveg újragenerálása”** (AI) után a Vera-ítélet és a
jelvény is eltűnik: az AI által írt szöveget ismét a gépi őrök ítélik meg.

A felugró részletes leírása a Súgóban a **„Megkeresés-piszkozat”** témánál, a *„Kiküldöd
mégis?”* szakaszban.

## Kuráció — ember dönt

Minden mockon két gomb: **„Jóváhagyás”** és **„Elutasítás”**. Kiküldeni CSAK jóváhagyott mockot
lehet — ez kőbe vésett szabály, a rendszer nem enged vak auto-sendet. Elutasításnál a mock a
kártya-rácsban **marad**, csak halványan és hátrasorolva, és bármikor generálhatsz újat. A
**„Mock-artefaktumok”** fejléc zárójelben ki is írja, hány aktív és hány elutasított van.

⚠️ **Egy leaden EGY jóváhagyott mock van.** Ha jóváhagysz egy másikat, a korábbi automatikusan
visszakerül „legenerálva” állapotba, és a lap tetején zöld sávban ezt ki is írjuk. Így a fejléc,
a nyitókép-panel és a megkeresés mind ugyanarra a mockra mutat. (Kivétel: amit **már kiküldtünk**
a leadnek, azt nem minősítjük vissza — az az ajánlat áll.) Visszaminősíteni nem baj: a mock
megmarad, bármikor újra jóváhagyhatod.

## Megkeresés

A **„Megkeresés — követett link”** panel prospect-linket készít a jóváhagyott mockhoz. Az
**„E-mail / SMS megnyitása — küldés ▸”** gomb a Megkeresés-piszkozat KÉPERNYŐRE visz — ott fut le
a jogszerűségi kapu, ott választasz csatornát, és onnan küldi ki a levelet maga a rendszer
(részletes útmutató: a Súgóban a „Megkeresés-piszkozat" téma). Ha a megkeresés Viberen vagy
WhatsAppon ment ki, ugyanott a Mobil-megkeresés kártya mutatja a csatornát, a kiment képet és
szöveget, és hogy kézbesült-e, megnézték-e, jött-e válasz. Ha kézzel, a saját leveleződből
küldtél, a **„Megjelölöm kiküldöttként”** gombbal jelzed. ⚠️ A mérés NEM ekkor indul: az a link létrehozása óta fut — a megjelölés azt rögzíti, hogy innentől a forgalom a címzetté
és az aktivitást (Tevékenység-gomb).

## Kiküldési sor (automata)

A jóváhagyott mock kártyáján, Vera ítélete alatt áll a **„Kiküldési sorba (automata)”** gomb. Csak
akkor látszik, ha a mock **jóvá van hagyva**, Vera **PASS**-t adott a mostani szövegére, és a lead
még **nem kapott megkeresést**. Egy kattintás: a lead bekerül a kiküldési sorba — a többit a rendszer
végzi.

**Mit csinál az automata.** A lead országának küldési napjain és óráiban, az ország idejében (ma
Magyarországon hétköznap 8–17) kétpercenként egy leadet küld ki a sorból, a honlap szerinti körök
sorrendjében, azon belül a legrégebben sorba tettel kezdve, az ország napi keretéig. Kivétel: az
újraküldések (a visszapattant levél új címre küldött sora) mindig elsőnek mennek. A napokat, az órákat,
a köröket és a keretet országonként az **Országok / Árazás** lap **„Kiküldés”** fülén állítod. Ugyanazok az ellenőrzések futnak
le, mint a kézi küldésnél (kép-kapu, jogszerűségi kapu, leiratkozás, egyszeri küldés, Vera-ítélet), és
ugyanaz megy ki: a levél és — mobilszámnál — a kép+SMS pár. Ha a messenger-út be van kapcsolva,
a telefon kiküldéskor megnézi, van-e a leadnek Vibere vagy WhatsAppja. Ha van, a kép és a link egy
üzenetben ott megy ki, kísérő SMS nélkül; ha nincs, marad a kép+SMS pár. Hétvégén, este, kikapcsolt automatánál
vagy elért napi keretnél a sor vár.

**Az állapotsor** a gomb helyén mutatja, hol tart a lead, és ki tette sorba:

- **„Kiküldési sorban”** — vár a következő küldési ablakra. Mellette **„Kivétel a sorból”**: ha
  mégsem mehet ki (iker, visszavont kép, új információ), ezzel kiveszed.
- **„Kiküldés folyamatban”** — az automata éppen ezt küldi.
- **„Az automata kiküldte”** — kiment; innentől a „Megkeresés” panel és a riport mutatja.
- **„Az automata visszatartotta — ember dönt”** — egy ellenőrzés megállította, és az automata
  SOHA nem dönt helyetted. Az ok a sor végén áll (pl. „kép-kapu: broken”, „őr-lelet megerősítésre
  vár”, „Vera-ellenőrzés hiányzik vagy elavult”). Teendő: olvasd el az okot, javítsd vagy vállald a
  lead lapján (kép-kapu, Vera új ítélete), majd **„Újra sorba”** — vagy küldd ki kézzel a
  Megkeresés-piszkozat képernyőn, ha ott meg kell erősíteni egy leletet. Kivétel az „őr-lelet megerősítésre vár” ok: ha az őr leletét a gép később maga visszavonja (például a nyelvi kapu tévesen jelzett), a sor magától visszakerül a kiküldési sorba, és a kiküldés előtt minden ellenőrzés újra lefut. Ha a lelet áll, a sor marad, és neked kell döntened. Kivétel a „lánc-utánpótlás: nyitóképre vár” ok is: a lead új terve nem nyílhatna képpel, mert nincs saját fotója, a településéről nincs kép, és a tájegységéhez sincs használható alap-nyitókép (vagy a tájképet a gép levette, mert kopár volt, vagy nem tudni, hol készült). Ilyenkor nincs teendőd, az „Újra sorba” gombot sem kell megnyomnod: amint a lead saját fotót kap, vagy a településéhez, illetve a tájegységéhez új kép kerül a tárba, a gép magától újrageneráltatja a tervet, és a sor visszalép a láncba. Kivétel a „KONTAKT-TARTÁS: …” ok is: a lead e-mail-címe a mai szabályok szerint nem igazolt. Ha az ok a cím saját hibája (hibás formátum, elgépelt levelező, gyűjtő-domain), a gép másik címet keres; különben a futtató megnézi a címet. A tulaj „Mehet”-je megmarad: amint a cím igazolt, a sor magától visszaáll a kiküldési sorba. Az „Újra sorba” ilyenkor nem segít, mert a sorba tétel ugyanezt az ellenőrzést futtatja.
- **„Az automata kihagyta”** — nincs mit küldeni (pl. a lead közben már megkeresést kapott). Ha
  szerinted tévedés, **„Újra sorba”**.
- **„Visszavonva a kiküldési sorból”** — valaki kivette; **„Újra sorba”** visszateszi.

⚠️ Ugyanazt a leadet ne küldd ki kézzel ÉS ne tedd sorba is: a rendszer a második küldést úgyis
megtagadja, de a sorban lévő lead kézi küldése után az automata „kihagyta” állapotba teszi.

## Ha a soron „leiratkozott” áll

A leiratkozott prospect sorában piros címke jelzi a leiratkozást a dátumával, és a küldés-gomb
eltűnik. Alatta egy dobozban látod a leiratkozás-naplót: mikor, ki, és — visszavonásnál — mire
hivatkozva.

⚠️ **Egy leiratkozás több sort is némává tehet.** A tiltás nem a linkhez tartozik, hanem a
SZEMÉLYHEZ: ha ugyanaz az e-mail-cím vagy telefonszám bárhol máshol leiratkozott, a rendszer
oda sem küld. Az e-mail-címnél a `+` utáni címke nem számít: a `nev+valami@domain` és a
`nev@domain` ugyanaz a személy, a tiltás és a visszavonás mindkettőre érvényes. Ezért fordulhat elő, hogy egyetlen kattintás után több leadnél is elakad a küldés
— ilyenkor azt a sort kell megkeresni, ahol a piros címke áll.

### A leiratkozás visszavonása

A doboz **„Leiratkozás visszavonása ▸”** sorára koppintva nyílik ki az űrlap. Írd be az
indoklást, majd **„Visszavonás”**. Az indoklás kötelező — üresen vagy pár betűvel a rendszer
nem engedi el.

⛔ **Ezt csak akkor teheted meg, ha a címzett MAGA kérte** (telefonon, e-mailben, személyesen).
A leiratkozás jogilag a címzetté, nem a miénk. Amit beírsz, a naplóba kerül a felhasználóneveddel
együtt, és ott is marad — ez a bizonyíték arra, hogy volt jogalapod. Ha nincs ilyen kérés,
hagyd a leiratkozást érvényben.

Visszavonás után a piros címke eltűnik, a küldés-gomb visszajön, a napló pedig megmarad a soron.

⭐ **A visszavonás annyira ér el, amennyire a tiltás.** Mivel a tiltás a SZEMÉLYHEZ tartozik, a
visszavonás egyszerre oldja fel az ÖSSZES olyan követett linket, amelyik ugyanarra az e-mail-címre
mutat — a visszajelzés meg is mondja, hányat („Leiratkozás visszavonva 2 követett linken”).
⚠️ Ha a személyt a TELEFONSZÁMA miatt még egy másik lead sora is tiltja, a rendszer ezt KIMONDJA,
és nem ígér küldhetőséget: „a megkeresés MÉG NEM küldhető: …”. Ilyenkor azt a sort is meg kell
keresni. (A cím kis- és nagybetűs alakja ugyanaz a személy: `Info@…` és `info@…` egy postafiók.)

## Konverzió

Ha a tulaj megrendelt, a **„Konvertálás privát előnézetbe ▸”** gomb indítja az élesítést — a
modulok a tulaj konfigurátor-választásából jönnek, nem kézből.

⚠️ **Ez a gomb el van rejtve, amíg ki nem nyitod.** A jóváhagyott mock kártyáján kattints a
**„Részletek ▾”** gombra — a konvertáló űrlap (és a mock törlése, az AI-költség, a recept)
ott nyílik ki. Visszazárni a **„Bezárom ▴”** felirattal lehet, ugyanazon a gombon.

**Időzóna.** A konvertált ügyfél blokkjában (ugyanitt, a **„Részletek ▾”** alatt) az **„Időzóna”** sor
mutatja, melyik zóna órája szerint él a szállás (pl. „Budapest (Europe/Budapest)”, mellette „most
HH:MM”). A **„Módosítás”** ugyanazt a választót nyitja, amit a tulaj a saját **„Fiók”** fülén lát:
keresés, lista, a „Most itt: …” előnézet, figyelmeztetés, ha eltér az ország alapértékétől, és a
**„Vissza az ország alapértékére”** gomb. Az **„Időzóna mentése”** csak valódi időzónát ment; a
mentés után a lap tetején „Időzóna mentve: …” áll. Az új szállás a gyűjtés országának alapzónájával
jön létre; ezen csak akkor kell állítani, ha a szállás máshol van (pl. Kanári-szigetek).

## Ha a számla nem készült el

Ha a vevő fizetett, de a számlázó (Számlázz.hu) nem állította ki a számlát, a lead lapján a
**„Csomag és fizetés”** fülön, a fizetés sora alatt egy piros *számla: sikertelen* jelölés
áll — utána zárójelben, hányszor próbáltuk (pl. 1×) —, mellette a számlázó saját hibaszövege, és
egy **„Számla újra ▸”** gomb. Erről levelet is kapsz (lásd a Beállítások súgójában az üzemi
riasztásokat).

1. **Olvasd el a hibaszöveget.** Ha a Számlázz.hu fiók beállításáról szól (például „össze
   kell kötnöd fiókodat a NAV Online Számla rendszerével”), azt a Számlázz.hu felületén kell
   rendbe tenni — a gomb addig ugyanazzal a hibával bukik.
2. Ha a hiba nem a fiók beállításáról szól, vagy azt már rendbe tetted, koppints a
   **„Számla újra ▸”** gombra. Siker esetén a lap a „Csomag és fizetés” fülre tér vissza, és a
   fizetés sorában a gomb helyén „· számla: …” áll, a kiállított számla számával. A vevő a
   számlát a szokásos számla-levélben kapja meg. Ha most sem sikerült, a lap TETEJÉN, a fülek
   fölött piros sáv mondja meg, miért (és hányadik kísérlet volt).
3. Ha nem nyúlsz hozzá, a rendszer naponta egyszer (a reggeli számlázási futásban) magától is
   újrapróbálja. Az első bukás után **összesen legfeljebb három újrapróba** jár — és ebbe a
   sikertelen gombnyomásaid is beleszámítanak (két sikertelen kattintás után egy automatikus
   próba marad). Amikor a keret elfogy, egy „újrapróbák elfogytak” levél jön; onnantól csak a
   gomb adja ki.

**Nem lesz belőle két számla.** Ha közben már elkészült a számla (például a reggeli futás
kiadta), a gomb nem ad ki újat: a lap a „Csomag és fizetés” fülre tér vissza, és a fizetés
sorában a meglévő számla száma áll. Ha egy korábbi próbánál a
számlázó kiállította a számlát, de a válasza nem ért vissza hozzánk, az újrapróba ugyanazt a
számlát kapja vissza, nem egy másodikat.

**Ha a hiba „Nincs számlázási nyilatkozat az orderen”** — ez egy régi rendelés, amihez a vevő
nem adott meg számlázási adatot. Ilyenkor újrapróba nem segít, és a rendszer magától nem is
próbálkozik: a számlát kézzel kell kiállítani a Számlázz.hu felületén.

## Diszkvalifikálás

Ha a szereplő biztosan nem célpont, a lap alján a **„Diszkvalifikálás”** panelben indokkal
kivezetheted — megmarad, az újra-scrape sem hozza vissza, és bármikor visszavonható.
