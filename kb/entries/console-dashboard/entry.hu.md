---
id: console-dashboard
title: Irányítópult — a konzol kezdőlapja és a bal oldali menü
audience: operator
category: system
anchors: console.dashboard
updated: 2026-12-01
---

Az **„Irányítópult”** a konzol kezdőlapja. Bal oldalt az oldalsáv a teljes szerkezetet mutatja
(a modulokat és bennük a funkciókat), a lap közepén a számok és az, ami MA figyelmet kér.
A köszöntés: **„Szia, {name}! Ami ma figyelmet kér, itt sorban áll — a részletek a modulokban.”**

![Képernyőkép: az Irányítópult telefonon](assets/hu/screen.png)

## A bal oldali menü (asztali gépen) és a Menü (telefonon)

A menü egy fa: **„Irányítópult”**, alatta a modulok — **CRM**, **„Pénzügy”**, **„Riport”**,
**„Rendszer”** —, legalul a **„Súgó”**.

- **A modul sorára koppintva** a modul saját irányítópultja nyílik meg (lásd lejjebb), és a
  modul funkciói lenyílnak alatta. A többi modul ilyenkor csukva marad — egyszerre azt látod
  nyitva, ahol dolgozol.
- **A sor végén álló nyíl** csak kinyitja vagy becsukja a listát, nem lép sehova.
- A funkciók mellett élő darabszám áll (például **„Lead-sor”** mellett a felmért szereplők
  száma, **„Partnerek”** mellett a partnerek száma), az **„Árazás”** mellett pedig egy jelvény
  mutatja, hány modul eladható a katalógusból (például „13/14 eladó”).
- Asztali gépen a bal felső nyíllal az oldalsáv keskeny ikonsávvá csukható; a választás
  megmarad. A sáv alján a világos/sötét váltó és a **„Kilépés”**.
- **Telefonon** az alsó sávon az **„Irányítópult”**, a **CRM**, a **„Pénzügy”** és a **„Riport”**
  egy koppintásra van; minden más a **„Menü”** alatt, bal oldali fiókban — ugyanaz a fa, ugyanígy
  nyitható-csukható, alul a **„Megjelenés”** (**„Sötét mód”** / **„Világos mód”**), a
  **„Nyelv”** és a **„Kilépés”**.

## A fejléc minden képernyőn

- **← (vissza)** — egy szinttel feljebb visz: egy funkcióról a modul irányítópultjára, onnan a
  kezdőlapra. Az Irányítópulton nincs hova, ott a gomb nem látszik.
- **Útvonal** — megmutatja, hol vagy: `Konzol › CRM › Lead-sor`; egy lead saját lapján a lead
  neve zárja a sort. Minden tagja koppintható. Telefonon a sor rövidebb: csak az eggyel
  feljebb lévő szint és az aktuális lap látszik (például `Partnerek › Vendégház Panoráma…`).
- **„Ugrás funkcióra…”** — a funkció-kereső (asztali gépen; a ⌘K / Ctrl+K billentyű is ide
  ugrik). Gépelj bele („bizonylat”, „partner”, „térkép”), és a találatok közül nyíllal vagy
  koppintással válassz; ha nincs ilyen funkció, azt mondja: **„Nincs ilyen funkció”**.
- A világos/sötét váltó, a konzol nyelve és a **„Súgó”** gomb.

## Az Irányítópult tartalma

**„Válaszok a megkeresésekre”** — a lap tetején, a kártyák fölött: ide kerül minden SMS,
e-mail, Viber- és WhatsApp-üzenet, amivel egy lead a megkeresésünkre válaszolt. Ide kerül az a
levél is, amellyel egy már próbázó vagy előfizető ügyfél a neki küldött **rendszerlevélre** (ár-hiány
értesítő, számla, próba-levél, belépés) válaszolt. Ezt nem a megkeresésre írta, ezért a listában a
során **„rendszerlevélre”** címke áll, a beszélgetésben pedig a mi buborékunk felirata **„Kiküldött
rendszerlevél (nem megkeresés)”**. A gép az SMS-eket percenként, a postafiókjainkat két percenként
nézi meg, a Spam és a szűrők mappáit is; a Viber- és WhatsApp-csevegéseket a telefon
másfél percenként nézi végig (a friss megkeresést óránként, az egy napnál régebbit 6 óránként, egy hétig); a blokk alján lévő sor mutatja, mikor nézte utoljára (ha 10 percnél
régebben, a sor borostyán — a gyűjtés akadt el, nem a válaszok maradtak el). Csak olyan levél
jelenik meg, amely nekünk szól: olyan feladótól, akinek mi írtunk, vagy olyan válasz a mi levelünkre,
amelyet a cég egy másik címéről (kolléga, továbbítás) küldtek. Más SMS vagy levél nem kerül ide.

**Kérdés a terv lapjáról** — a kiküldött lapon a lead a „Kérdése van?” részen azonnal kész választ kap
(ár, további költség, mi van benne, mi lesz a próba után, lemondás, kik vagyunk…). Ha olyat ír be a
„Más kérdése van? Írja be…” mezőbe, amire nincs kész válasz, az is ide kerül. A listában a sor
szövege így kezdődik: „Kérdés a terv lapjáról:”. Megnyitva felül nincs „mi üzenetünk”, csak a kérdés,
„Kérdés a terv lapjáról · válasz: E-mail” (vagy SMS) felirattal. A csatorna az, amin a leadet elértük
(e-mail, ha van, különben SMS), a válaszod is azon megy ki. A gép semmit nem válaszol helyetted.
Leadenként naponta legfeljebb 5 ilyen kérdés kerül ide. Leiratkozott lead kérdése nem kerül ide, és az
sem, amit te írsz be, amikor a lead lapjáról a saját előnézetedben nézed a tervet.

- A cím mellett a jelvény: **„{n} megválaszolatlan”** (piros), vagy ha nincs ilyen,
  **„mind megválaszolva”** (zöld). Alatta két szűrő: **„Megválaszolatlan”** (ez az alap) és
  **„Mind”**, mellettük a darabszám.
- Mellettük a csatorna-szűrő: **„Minden csatorna”**, E-mail, SMS, Viber, WhatsApp, mindegyiken a
  darabszám (a 0-s halványan áll). A két szűrő együtt dolgozik: például a megválaszolatlan Viber-válaszok.
- **Viber- és WhatsApp-válasznál** a jobb oldalon a teljes csevegés áll, időrendben: legfelül a mi
  kiküldött megkeresésünk (a kép és alatta a szöveg a linkkel), alatta az állapota (**„Megnézve”** az
  időponttal, **„Kézbesítve”** vagy **„Elküldve”**), utána a lead válaszai és a mi elküldött
  válaszaink.
- **Asztali gépen** bal oldalt a lista, a legújabb felül: piros pötty = megválaszolatlan, zöld
  karika = megválaszolt, a lead neve, a csatorna (SMS, E-mail, Viber vagy WhatsApp), az időpont és a válasz eleje. Jobb oldalt
  a kiválasztott beszélgetés: felül a MI kiküldött üzenetünk (melyik csatornán, mikor, levélnél a
  tárgy), alatta a válasz teljes szövege. Levélnél a válasz felirata azt is megmondja, melyik
  postafiókunkba érkezett (a felirat végén: „postafiók:” és a fiók címe). Ebből látod, melyik fiókunkkal levelezik az illető.
- **Melyik országból jött:** a lead neve előtt kis keretben az országa kétbetűs kódja (pl. **HR**,
  **SI**); a megnyitott beszélgetés fejlécében mellette az ország teljes neve is.
- **Fordítás a saját nyelvedre:** ha az üzenet nem a te konzol-nyelveden íródott (a jobb felső
  nyelvválasztó), a buborékban felül „Fordítás (horvát) · Bábel” felirattal a fordítás áll, alatta
  szaggatott vonal után halványan az „Eredeti · horvát” szöveg — mindig mindkettő. Ugyanígy
  fordul a kiküldött megkeresésünk és Poe javaslata is; a javaslatnál az eredeti mellett ott áll:
  **„ez megy ki”** — ha nem írod át, az „Elküldöm” a lead nyelvén küldi, nem a fordítást (átírt
  válasznál lásd lent: „Válasz idegen nyelvű beszélgetésben”). A listában a válasz eleje
  is a fordításból látszik, alatta „fordítva: horvát”.
- A fordítást Bábel, a fordító munkatárs készíti (a gép maga nem fordít). Amíg nincs kész, a buborékban
  „Bábel fordítja (magyar)… addig az eredeti (horvát)” áll, a listában **„fordítás készül”**;
  általában néhány percen belül megérkezik, frissítsd a lapot.
- **Telefonon** csak a lista látszik; egy sorra koppintva a beszélgetés nyílik meg helyette, a
  **„Vissza”** gomb hozza vissza a listát.
- Ha válaszoltál a leadnek (telefonon, SMS-ben, levélben), koppints a **„Megválaszoltam”**
  gombra: a jelölés **„Megválaszolva”** lesz, mellette, hogy ki és mikor jelölte
  (**„Megválaszolta: {who} · {at}”**), és egy **„Visszavonás”**, ha tévedtél. Levélnél a gép
  magától is megválaszoltnak jelöli, ha a válasz után a postafiókból levél ment ugyanarra a címre
  (ilyenkor a jelölő „postafiók”) — de amit visszavontál, azt nem jelöli vissza.
- **„Lead lapja”** — a lead saját lapjára visz.
- Ha minden válasz meg van válaszolva: **„Nincs megválaszolatlan válasz.”** — a korábbiak a
  **„Mind”** szűrőn megmaradnak.

### Válaszolás a konzolról, Poe javaslatával

A beszélgetésben, a lead válasza ALATT (a **„Megválaszoltam”** gomb fölött) szaggatott keretes
buborék áll: ez még NEM ment ki.

- **„Új terv a lead adataival”** — akkor jelenik meg, ha a lead a válaszában megírta, hány szobája vagy
  apartmanja van, vagy saját képeket küldött. Ilyenkor a gép újrakészíti a tervét ezekkel az adatokkal.
  A doboz kiírja, mire épül (például: „5 apartman · 2 saját kép — a válaszából: „5 apartmannal””), mellette
  az állapot: **„készül”** (a gép dolgozik rajta, nem kell tenned semmit), **„elkészült”** vagy **„elakadt”**.
  Ha elkészült, a **„Megnyitás”** linkkel megnézheted. Alatta: „Ugyanaz a link, amit a lead már kapott — a
  válaszba ezt írd.” A lead ugyanazon a linken már a saját adataival látja a tervet, új linket nem kap.
  A dobozból semmi nem megy ki magától: a linket te írod bele a válaszba (Poe javaslatában már benne van).
  Ha **„elakadt”**: „A gép többszöri próbára sem tudta elkészíteni; a ház riasztást kapott. A válaszba addig
  ne ígérd az új tervet.” — a hiba oka a **„Részletek”** alatt.
- **„Javasolt válasz”** — Poe, a szövegkurátor kolléga írta (mellette a neve és az időpont).
  Alatta címkékben, mire alapozott (például: élő árlista, a beszélgetés kérdése). Kiírja a
  csatornát és a címzettet — a válasz MINDIG ugyanazon a csatornán megy, ahol a lead írt, és
  annak a számára/címére; levélnél a beérkezett levél szálában, „Re: …” tárggyal. SMS-nél azt
  is, hány részből áll. Viber- és WhatsApp-válasznál a választ a telefon írja be ugyanabba a
  csevegésbe — SMS nem megy, részszámláló és tárgy nincs.
- **„Elküldöm”** — kiküldi a szöveget úgy, ahogy van.
- **„Szerkesztem”** — a szöveg (levélnél a **„Tárgy”** is) helyben szerkeszthetővé válik, ott
  **„Elküldöm”** vagy **„Mégse”**. SMS-nél egy számláló mutatja a karaktereket és a részeket:
  70 karakterig 1 SMS, fölötte 67 karakterenként egy rész (minden SMS így számol, ékezettől függetlenül).
  5 résznél hosszabb vagy üres szöveg nem küldhető — a gomb ilyenkor nem nyomható. Ha
  átírtad Poe szövegét, **„átírva”** jelzés áll mellette.
- **Ha még nincs javaslat**, a buborékban **„készül”** áll, és hogy Poe mióta dolgozik rajta.
  Ha nem vársz rá: **„Megírom magam”** — üres szövegmező. Ha Poe közben leteszi a javaslatát,
  a felület felajánlja (**„Betöltöm a javaslatot”**), de a te szövegedet magától nem írja felül.
- **Ha Poe egy órán belül sem írta meg**, a buborékban a **„készül”** helyett **„elakadt”** áll, alatta:
  „Poe … óta nem készítette el; a ház riasztást kapott. Írd meg te.” Ilyenkor nem érdemes várni:
  a **„Megírom magam”** gombbal te írod meg a választ. A hibát a ház közben javítja, neked nincs vele dolgod.
- **Küldés-ablak:** a válasz csak a lead országának munkanapjain, 8 és 17 óra között megy ki, az
  ország idejében. Ablakon kívül az **„Elküldöm”** sorba állítja, és kiírja, mikor indul (például: holnap 8:00).
  A sorban álló választ (**„Válasz a sorban”**) már nem lehet szerkeszteni vagy visszavonni (kivétel:
  a Bábelre váró **„Fordításra vár”**, lent), és
  amíg ott áll, újabb válasz sem küldhető ugyanerre — ezért este, hétvégén küldés előtt olvasd át.
- **Állapot:** SMS-nél először **„Sorban — a modem-sáv viszi ki”**, amíg a modem ki nem küldi;
  Viber- és WhatsApp-válasznál **„Válasz a sorban”**, mellette az app neve, amíg a telefon be nem
  írja a csevegésbe (általában néhány percen belül).
  Sikeres küldés után a buborék helyén az **„Elküldött válasz”** áll (csatorna — SMS-nél a részek
  száma, levélnél a tárgy —, idő, ki küldte), és a tétel MAGÁTÓL **„Megválaszolva”** lesz, a te neveddel — a **„Megválaszoltam”**-ot
  ilyenkor nem kell megnyomni. Ha nem ment ki: piros sor az okkal és **„Újraküldés”** gomb; a
  tétel megválaszolatlan marad.
- **A listában** a megválaszolatlan soroknál **„Javaslat kész”**, **„Javaslatra vár”**,
  **„Javaslat elakadt”** (Poe egy órán belül sem írta meg — írd meg te) vagy **„Fordításra vár”**,
  az elküldötteknél **„Válasz elküldve”** címke áll.

### Válasz idegen nyelvű beszélgetésben — a saját nyelveden írod

Ha a lead nem a te konzol-nyelveden ír (pl. horvátul, németül), a választ akkor is a saját
nyelveden írod; Bábel, a fordító munkatárs fordítja le a lead nyelvére.

- **„Szerkesztem”** — a szövegmezőben Poe javaslata a TE nyelveden áll („A válasz szövege · magyar”).
  Mellette (telefonon a szövegmező alatt, lenyitva) „Poe eredetije · horvát (tájékoztató)”: ez az,
  amit Poe a lead nyelvén írt.
- **Ha nem írod át**, a gomb **„Elküldöm”**, és Poe eredetije megy ki, azonnal (a küldés-ablakon belül).
- **Ha átírod** (vagy a **„Megírom magam”**-mal magad írod), a gomb **„Lefordíttatom és elküldöm”**, alatta:
  „Átírtad — Bábel lefordítja (horvát), utána a válasz magától kimegy. Újra nem kell jóváhagynod.”
- Küldés után a buborék helyén **„Fordításra vár”** áll, benne **„A te szöveged”**. Amíg Bábel nem
  végzett (általában néhány perc), a **„Visszavonom”** gombbal visszaveheted: nem megy ki, a szöveged
  megmarad, és **„Újraküldés”**-sel újra elküldheted. Amint Bábel letette a fordítást, a válasz a lead
  országának küldés-ablakában magától kimegy — ezután már nem vonható vissza.
- **Kiment válasz:** az **„Elküldött válasz”** buborékban felül **„A te szöveged”**, alatta halványan
  „Ez ment ki · horvát · Bábel fordítása” — ezt kapta meg a lead.

A **„Visszavonás”** csak a megválaszolt-jelölést veszi vissza — a kiment üzenetet nem. Ilyenkor
Poe javaslata már nem áll ott újra (az egyszer kiment); ha folytatnád a beszélgetést, a
**„Megírom magam”** gombbal írod meg a következő üzenetet.
Poe soha nem küld: a küldés mindig a te gombnyomásod.

### Elutasító / nem érintett — ne keressük

Ha a lead elutasította az ajánlatot, vagy kiderül, hogy nem érintett (nem ő a tulajdonos,
nem kiadó a ház), a beszélgetés alján nyisd le az **„Elutasító / nem érintett — ne keressük”**
sort, írd be, miért (**„Miért? (pl. „nem kéri”, „nem ő a tulajdonos”)”**), és nyomd meg a
**„Megjelölöm — ne keressük”** gombot. Ettől kezdve:

- semmilyen üzenet nem megy neki: megkeresés, a válaszára adott válasz, és a partner-lap
  **„Üzenetváltások”** füléről írt kézi levél vagy SMS sem;
- a megkeresésekről is leiratkoztatjuk, a tétel megválaszolt lesz, és ami a sorban várt neki,
  az nem megy ki;
- a beszélgetésben piros sáv mutatja: **„Elutasító / nem érintett — nem keressük”**, mikor,
  ki jelölte és az indok. Ha tévedésből jelölted: **„Jelölés levétele”** (a leiratkozás
  ilyenkor megmarad — azt a lead lapján, indokkal lehet visszavenni).

⚠️ Nem az számít elutasítónak, aki bármit válaszolt — a fizető vevő is válaszolt. A jelölés
mindig a te döntésed.

A megválaszolatlanok száma a menüben is ott áll, az **„Irányítópult”** sor mellett piros
jelvényként; 0-nál eltűnik.

**Egy kártya modulonként** a legfontosabb számokkal, mindegyik sor a saját listájára visz:

- **CRM** — a felmért szereplők száma (a diszkvalifikáltakkal együtt), alatta a kvalifikált
  leadek, a jóváhagyott mockok és az eladó modulok száma, és a két mock-sor, LEADENKÉNT
  számolva (a diszkvalifikáltak nélkül):
  - **„Generált, jóvá nem hagyott mock (lead)”** — hány leadnek van legenerált mockja, de még
    egy sincs jóváhagyva. Koppintva a Lead-sor a Mock oszlop **„legenerálva”** szűrőjével nyílik.
  - **„Jóváhagyott, ki nem küldött mock (lead)”** — hány leadnek van jóváhagyott mockja, de
    még egy csatornán sem ment ki hozzá megkeresés. Koppintva a Lead-sor a
    **„jóváhagyva, nincs kiküldve”** szűrővel nyílik.

  Mindkét szám pontosan annyi, ahány sort a link mögötti lista mutat.
- **„Pénzügy”** — a nyitott bizonylatok száma (és hogy van-e lejárt), alatta a bizonylatok, a
  partnerek és az AAM-limit kihasználtsága százalékban; ha idén már volt EU-s magánszemélynek
  eladás (vagy az ilyen eladások vissza vannak tartva), alatta az **„OSS-küszöb”** sor is, szintén
  százalékban.
- **„Megkeresések”** — a kiküldött megkeresések száma, alatta a **„Válaszolt”** sor (hány lead
  válaszolt a megkeresésre; a rendszerlevélre jött válaszok nem számítanak bele; koppintva a fenti
  blokk a **„Mind”** szűrővel nyílik, ahol a **„rendszerlevélre”** címkés sorok is látszanak), a megkezdett rendelések és a
  tölcsér megnyitása. Ha a kiválasztott időszakban volt olyan levél, amelyről tudjuk, hogy NEM
  érkezett meg (visszapattant, vagy a levelezőszolgáltatónk szűrője spamnek minősítette és nem
  engedte ki), alatta a **„Nem kézbesült (nem számít bele)”** sor mutatja a számukat. Ezek a
  levelek nem megkeresések: a nagy számban, a tölcsérben és a napi keretben sem szerepelnek, ezért
  a kiküldöttek száma kisebb lehet annál, ahány levelet a gép elindított. Ha a leadnek van másik
  e-mail-címe, a gép magától újraküldi a levelet, és a sikeres újraküldés már beleszámít. Ha a levelet a fogadó szerver nem a cím, hanem a mi levelezőszolgáltatónk IP-címe miatt utasította el (tiltólista), a gép naponta egyszer újrapróbálja ugyanarra a címre; ez nem számít a lead egyetlen újraküldésének. A sor
  csak akkor látszik, ha legalább egy ilyen levél van, és nem kattintható.

**„Figyelmet kér”** — a kártyák alatti lista azt sorolja, ami MA teendőt jelenthet; minden sor a
megfelelő képernyőre visz, a sor jobb szélén a képernyő neve:

- a tesztfelület elmaradása (ha a konzol nem a mai kódot futtatja — a sor megnevezi a blokkoló
  fájlt);
- **„AAM-limit”** (80%-tól borostyán, 100%-tól piros) — az idei nettó árbevétel az alanyi
  adómentesség 18 M Ft-os keretéhez mérve; amíg 80% alatt van, a sor nem jelenik meg — ha
  felbukkan, a rendszer SMS-t/e-mailt is küldött róla (címzettek: Beállítások →
  „Riasztások — keret-kihasználtság”);
- **„OSS-küszöb”** (80%-tól borostyán, piros, ha az eladások vissza vannak tartva) — az idei,
  EU-s (nem magyar) magánszemélyeknek eladott előfizetések összege euróban, a 10 000 €-s uniós
  küszöbhöz mérve, például „OSS-küszöb: 84% (8 400 € / 10 000 €)”. 80% alatt a sor nem jelenik meg.
  Ha a küszöb betelt (vagy nem számolható), mögötte ez áll: „az EU-s magánszemély-eladások
  visszatartva, amíg az OSS-regisztrációról nincs döntés” — ilyenkor az újabb EU-s magánszemély
  vásárlása nem indul el, a magyar és a cégvevők vásárlása zavartalan. **Teendő:** a tulajdonos
  dönt az OSS-regisztrációról (az uniós egyablakos áfa-bevallásról); amíg nincs döntés, a
  visszatartás marad. A sor jobb szélén **„Bizonylat keresése”** — koppintva a bizonylatok lapja nyílik;
- **„próbázó nem lépett be”** (piros) — hány futó próbázó nem lépett be (jelszót sem állított be) a
  próba 4. napjától, a nevükkel és a próba napjával; ha közülük valaki már 10 napja nem lépett be,
  mellette „ebből N elakadt (10 nap belépés nélkül)”. Egy próbázónál a sorra koppintva a lead-lapja
  nyílik, többnél a lead-lista **„Próbázik”** szűrője. **Teendőd nincs:** a rendszer magától küldi az
  emlékeztetőket, az MMS-t és a személyes levelet — a lead-lapon látod, mi ment ki (részletek az
  Ingyenes próba súgójának „Ha a próbázó nem lép be” részében). A sor eltűnik, amint a próbázó belép.
- **„megválaszolatlan válasz a megkeresésekre”** (piros) — hány lead válaszára nem reagáltunk
  még; a fenti blokkra ugrik;
- **„lejárt számla”** (piros) és **„nyitott bizonylat”** (borostyán) — a nyitott tételekre visz;
- hány modul eladó a katalógusból, ha nem mind — a magyar ársorra visz (Országok / Árazás, Magyarország, „Árazás” fül);
- **„kvalifikált lead”** — pontosan annyi, amennyit a Lead-sor a linkre koppintva mutat;
- **„adatgyűjtés”**: **„fut”** vagy **„áll”** — koppintva az Adatgyűjtés indítása képernyő.

### Messenger-út

A Válaszok-blokk alatt a **„Messenger-út”** blokk mutatja, hogyan megy a megkeresés Viberen és
WhatsAppon (a gép a magyar telefonról küld: Viber → WhatsApp → MMS + SMS, csak hétköznap 8–17 között,
budapesti idő szerint — ez a magyar telefon saját ablaka, az országok Kiküldés-beállítása nem érinti; ha a
WhatsApp szünetel: Viber → MMS + SMS, a csak-WhatsAppos leadek a feloldásig várnak).

- **„Ma kiküldve messengeren”** — a mai Viber- és WhatsApp-megkeresések száma. Napi keret nincs:
  ami jóvá van hagyva, kimegy.
- **„Fék”** — **„Aktív”**, vagy **„Leállt”** az okkal. A fék magától leáll, ha a Viber- vagy
  WhatsApp-fiók korlátozást kap, vagy az olvasási / válasz-arány a felére esik; ilyenkor minden
  megkeresés MMS + SMS-ben megy. Újraindítás: **„Fék feloldása”**.
- Alatta a kapcsoló: **„Messenger-út”** bekapcsolva vagy kikapcsolva. Kikapcsolva minden
  megkeresés a régi MMS + SMS páron megy.
- **„Csatorna-megoszlás · elmúlt 7 nap”** — hány megkeresés ment Viberen, WhatsAppon és MMS + SMS-ben.
- Csatornánként egy csempe: hány százalék kézbesült, hányat néztek meg (Viber) vagy olvastak
  (WhatsApp), és hányra jött válasz. MMS-nél az olvasás nem mérhető, ott „n/a” áll; a
  „kézbesítve” ott azt jelenti, hogy a szolgáltató befogadta.

### Megnyitás csatornánként

A Messenger-út alatt a **„Megnyitás csatornánként”** kártya azt mutatja, melyik csatornán kiküldött
linkre kattintanak a leadek. Öt csempe: E-mail, **„SMS / MMS”**, Viber, WhatsApp, és az **„Újrakeresés”** (a **„2. kör”** címkével).

- **A nagy szám** az elmúlt 7 nap aránya: a 7 napban ezen a csatornán kiküldött linkek közül
  hányra kattintottak ebből a csatornából. Alatta a darabszám: „79 megnyitotta a 390 kapottból”.
  Ha az elmúlt 7 napban ezen a csatornán semmi nem ment ki, a nagy szám helyén „—” áll, alatta **„nem ment ki”**.
- **A sáv** az arányt mutatja, 50%-nál van tele.
- **Alul három kis doboz**: a **„Ma”** (éjfél óta), a **„7 nap”** és az **„Összes”** aránya egymás mellett.
  Ahol nem ment ki semmi, ott „—”. A kártya alatti időszak-gomb (Lead-állomány) erre a kártyára nem hat.
- **Megnyitás** = a lead a linkre kattintott. Azt, hogy a levelet megnyitotta-e, nem mérjük.
  Egy lead több csatornán is kaphatja a linket; mindegyik csatorna azt számolja, ami rajta ment ki,
  és azt a kattintást, ami ABBÓL a csatornából jött (a link végén álló csatorna-jelből, régebbi
  küldésnél kikövetkeztetve).
- **„Nem eldönthető”** — a kártya alján: az elmúlt 7 napban kiküldött leadek közül hány nyitotta meg a
  linket úgy, hogy nem tudni, melyik csatornából (régebben ugyanaz a link ment ki több csatornán is).
- **Egy csempére koppintva** a **„Riport”** Tölcsér lapja nyílik a **„Honnan nyitották”** panelnél, a
  csatorna sora lenyitva: ott látod a megnyitók névsorát. Ha abból a csatornából még senki nem nyitotta
  meg, a sor halványan áll, névsor nélkül — ez nem hiba. A **„Riport ▸ Honnan nyitották”** link a
  kártya fejlécében ugyanide visz. A Riport a kiküldés napja szerint számol, ezért a „Kapta” szám ott
  eltérhet a kártyáétól.
- **Az „Újrakeresés” csempe** (narancs, **„2. kör”** címkével) a nem-nyitóknak (az ország beállítása szerinti napszám, alapból 14 nap után) kiment utánkövető levelet
  méri, az első körtől külön. A nagy szám alatt: „3 megnyitotta a 40 utánkövető levélből” (ha nem ment ki
  levél: **„nem ment ki”**). **Kapta** = az időszakban kiment utánkövető levél, **megnyitotta** = utána
  bármelyik linkjéről rákattintott. Erre koppintva a **„Riport”** Tölcsér lapja nyílik **„Újrakeresés”**
  állásban, 7 napos időszakkal. A kártya alján egy mondat is elmondja, mi az Újrakeresés.

## A modul irányítópultja

A menüben a modul sorára koppintva (vagy telefonon az alsó sáv gombjával) a modul saját lapja
nyílik: a modul neve és egy mondat arról, mire való; a modul kártyája a számokkal; a modul saját
„Figyelmet kér” sorai (ha van ilyen); és a **„Funkciók”** lista — a modul minden képernyője
egy-egy sorban, a darabszámmal vagy jelvénnyel, ahogy a menüben is.

- **CRM** — „Lead-től a megrendelésig”: **„Lead-sor”**, **„Jóváhagyott mockok”**,
  **„Duplikátumok”**, **„Adatgyűjtés indítása”**, **„Térkép (lefedettség)”**, **„Területek”**,
  **„Országok / Árazás”**.
- **„Pénzügy”** — bizonylatok és partnerek: **„Bizonylat keresése”**, **„Új bizonylat rögzítése”**,
  **„Nyitott tételek”**, **„Partnerek”**, **„Új partner rögzítése”**. Az árazás 2026-09-06 óta
  **nem itt** van, hanem a CRM-ben — értékesítési döntés lett belőle.
- **„Riport”** — **„Megkeresés-tölcsér — hol akadnak el”**, **„Viselkedés — eszköz, kilépés, miért”**.
- **„Rendszer”** — **„Beállítások”** (fiók, jelszó, működési beállítások).

## Súgó

A teljes tudástár a menü **„Súgó”** pontján át nyílik — ez az út minden képernyőről működik.
Ott az összes útmutató kereshető, munkafolyamat szerinti csoportokban: a lap érkezéskor az
első csoportot nyitva mutatja, mellette pedig — asztali gépen — az összes témakört a
cikkcímeivel, hogy ne kelljen találgatni, melyik csoport mögött lehet, amit keresel.

Ezen felül minden olyan képernyő fejlécében ott egy kör alakú súgó-ikon, amelyiknek saját
útmutatója van — a Pénzügy lapjain (Partnerek, Partner-lap, Új partner, Bizonylatok, Új
bizonylat) is. Az ikon rövidítés: egyenesen az ADOTT képernyő útmutatóját nyitja meg, nem a listát.
