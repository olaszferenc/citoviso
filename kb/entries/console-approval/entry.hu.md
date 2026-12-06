---
id: console-approval
title: Jóváhagyás — mehet-e ki a megkeresés, és hol
audience: operator
category: lead-path
anchors: console.approval
updated: 2026-12-05
---

A **„Jóváhagyás”** lapon döntöd el, hogy egy megkeresés kimehet-e a leadnek. A listán csak az a lead
jelenik meg, amelyiknek **mindkét terve** végigment a teljes láncon: a mostani generátorral készült
(a folyamat a régebbieket magától újragenerálja), legalább 5 saját fotója van — vagy kevesebb, ha a terve teli bemutató: a saját képek elöl állnak, a hiányzó helyeken (galéria, sávok, szobák ablakai) MINTA-jelölt képek, minta-leírás és -felszereltség állnak, a nyitókép pedig a lead saját képe vagy egy helyhez kötött táj- vagy településkép —, és a gépi ellenőrzésen
(a render-kapun) átment, és van e-mail-címe. E-mail-cím nélküli lead nem kerül ide, mert levelet nem
kaphat; ha később kerül hozzá e-mail-cím, magától visszalép. A lead csak akkor kerül ide, ha a gép a Google Térképen már végignézte a szállás galériáját, és ha onnan elég saját fotó jött, a terv már ezekkel a képekkel készült. Ha a szállásnak saját honlapja van (vagy a gép talált neki egyet), és még nincs elég saját fotója, a lead csak akkor kerül ide, ha a gép a honlapot is elolvasta. Ha onnan saját fotók jöttek, a terv ezekkel újrakészül; ha a honlapon nincs használható fotó, a terv a szokásos nyitókép-szabályokkal marad. Ha a galéria 6 óránál régebben nem jelentkezett, a lap a meglévő tervekkel nyílik meg, és a rendszer riasztást kap. Akkor sem kerül ide, ha az e-mail-címe nem a szállásé: egy foglaló- vagy hirdetési portál címe, tourinform, no-reply, panaszkezelő, adatvédelmi vagy minta-cím, vagy egy hivatal címe (önkormányzat, polgármesteri hivatal, jegyző, állami hivatal, a település saját domainje, pl. jegyzo@kocser.hu). Akkor sem kerül ide, ha maga a cím hibás: nem érvényes formátumú, elgépelt levelezőn van (például gmail.hu, gmial.com), vagy egy csak szállás-szavakból álló gyűjtő-domainen (például info@hostels.hu). Ilyenkor a gép magától másik címet keres. A linkből bemásolt maradékot (például „mailto:” vagy egy „%20”) a gép magától levágja. Hivatalinak számít az is, ha a település postafiókja ingyenes levelezőn van, és a neve csak a település nevéből áll, legfeljebb egy hivatali rövidítéssel vagy irányítószámmal (pl. phbenk@…, nemesbuk8371@gmail.com egy nemesbüki leadnél), és az a cím is, amely a település saját honlapján szerepel. Kétes esetben a gép nem küld: ha egy vendégház saját postafiókja csak a falu nevéből és egy irányítószámból áll, add meg a lead egy másik címét, vagy egy olyat, amelyben a szállás neve is szerepel. Ha a szállást a település maga üzemelteti, a szállás saját postafiókja a település domainjén is lehet jó (pl. kulcsoshaz@morahalom.hu), de csak akkor kerül ide, ha a cím a szállás saját honlapján, portáloldalán vagy térképi adatlapján szerepel. A cím neve, a domain, vagy a település (például turisztikai) oldala ehhez nem elég. Ilyen címre a levél nem a szálláshoz, hanem a portálhoz vagy a hivatalhoz menne. Javítsd a címet a lead **Adatok** fülén, a **Begyűjtött adatok** panelen; a lead ezután magától visszakerül ide. Akkor sem kerül ide a lead, ha a neve csak egy település neve (pl. „Kocsér”), vagy ha a megadott városa több mint 40 km-re esik a térképi pontjától: ilyenkor nem biztos, hogy szállásról van szó. Javítsd a lead nevét vagy városát az **Adatok** fülön; utána magától visszakerül ide. A gép minden lead e-mail-címénél megnézi, van-e **bizonyíték**, hogy ez ennek a szállásnak a címe, ezen a helyen: a cím szerepel a szállás saját honlapján, Google Térkép-adatlapján vagy OpenStreetMap-adatlapján; vagy a szállás Facebook-oldalán, ha a gép el tudja olvasni az oldalt, és az a címet, a szállás nevét és a települését is mutatja (ha a Facebook bejelentkezést kér, az oldal nem igazol); vagy a cím domainje maga a szállás honlapja (a domain a szállás nevét viseli, pl. recepcio@centralvendeghaz.hu, és az oldal megnevezi a szállást és a települését, vagy a lead utcáját és házszámát mutatja). Ha ez az oldal nem a leadnél megadott honlap, és a településen egy másik postacímet ad, az egy másik hely honlapja, és nem igazol; ha pedig a szállás neve csak egyetlen hétköznapi szó (pl. „Central”), az oldalnak a lead utcáját is mutatnia kell; vagy ugyanennek a szállásnak egy portáloldalán (a név és a település is egyezik), vagy a cím a szállás nevét viseli, és egy forrás a lead településén mutatja, vagy a cím a szállás nevét viseli egy ingyenes levelezőn (pl. gmail, freemail). Egy más oldalon (például egy keresőben talált vagy a kurátor által megadott oldalon) a település neve önmagában nem köti a címet a szálláshoz. Ha az oldal a cím vagy a szállás neve közelében egy másik postacímet mutat a településen (más utcát vagy házszámot), az egy másik hely oldala, és nem igazol. Ha pedig a szállás saját utcáját nem mutatja, akkor szállásként kell megneveznie: a neve mellett szállás-, szoba- vagy foglalás-szónak kell állnia. Ha a szállás neve csak egyetlen hétköznapi szó (pl. „Otthon”), a névegyezés semmit nem igazol. Ha a cím domainje a szállás nevéből van képezve (pl. info@borostyan-panzio.hu egy „Borostyán Vendégház”-nál), a név maga nem bizonyíték, mert a domain egy másik település névrokon szállásáé is lehet. Ilyen címet csak egy oldal igazol, amely a lead településéhez köti: a szállás saját honlapja vagy portáloldala, a térképi adatlapja, vagy egy oldal, amely a címet a lead településével együtt mutatja, és a fenti postacím-szabálynak is megfelel (a domain saját honlapja is, ha megnevezi a lead települését, és nem ad ott másik postacímet). Amíg ilyen nincs, a lead nem jelenik meg, és a gép másik címet keres. Ha a domain saját oldala egy másik települést nevez meg a helyeként (például a címsorában vagy egy irányítószám mellett), a címet portáloldal vagy keresőben talált oldal sem igazolja. Ehhez elég, ha a címben a szállás nevének egy megkülönböztető szava szerepel (legalább 4 betű, pl. pimpo@… a „Pimpó Vendégház”-nál), vagy a nevének két szava, vagy egy szava a település nevével együtt. Egy keresztnév egyedül (pl. ljubica@), egy hétköznapi szó (például „sweet”, „place”, „napfény”), egy szállástípus-szó (például „apartman”, „vendégház”) vagy egy ismert helynév (például „palermo”, „sóstó”) nem elég. Az sem megkülönböztető szó, ha a szállás nevében egy utca neve (pl. a „Zárda utcai Apartman” „zárda” szava) vagy a település melléknévi alakja (pl. „Kaposvári”) áll: ilyen szót bárki viselhet abban az utcában vagy településen. Ha a cím egy más tevékenységű vállalkozásé (például „dental”, „fogaszat”, „szerviz”, „ugyved”, „ingatlan”, vagy egy cégforma: „bt”, „kft”, „doo”), a névegyezés nem elég: csak a szállás saját honlapja vagy térképi adatlapja igazolhatja (egy portáloldal nem, mert ott a vállalkozás a saját hirdetését is feladhatja) (pl. a zardadental@gmail.com a „Zárda utcai Apartman”-nál nem igazolt). Kivétel a szállás saját cége: ha egy ingyenes postafiókon a cégforma mellett a szállás nevének megkülönböztető szava áll (pl. perle.vin11kft@… a „Perle Vendégház”-nál), a cím elfogadható. Egy hétköznapi vagy szállástípus-szóval (pl. csaladipanziokft@), vagy egy cég saját domainjén (pl. …@unikornkft.hu) ez sem elég. Ha a címben egy másik nyelv szállástípus-szava (például „room”, „casa”) egy olyan szóval áll, amely nem a szállás nevéből való (pl. aliceroompalermo@ a „Palermo Kert Vendégház”-nál), az egy másik szállás címe, és nem igazol. Ha a lead neve egy utcanév (pl. „Dákó utca”), a nevére hivatkozva semmilyen cím nem fogadható el. Egy ország saját ingyenes levelezője (pl. freemail.hu, net.hr) csak az adott ország szállásánál számít; a gmail és a többi nemzetközi levelező mindenhol. Ha ez a szabály változik, a gép a korábban megnézett címeket újra megnézi, ezért egy lead később lekerülhet a lapról, vagy visszakerülhet rá. Egy szervezet domainje (pl. egy nemzeti parké) ehhez nem elég. Ha a gép megnézte a címet, és nem talált bizonyítékot (például egy kézzel beírt, sehol nem szereplő cím), a lead nem jelenik meg; ezért lehet a lapon kevesebb lead, mint amennyi elkészült. A még meg nem nézett cím sem jelenik meg a lapon: a gép a következő futásában megnézi, és ha igazolja, a lead magától ide kerül. Ha egy szabály változik, a régebbi szabállyal igazolt lead is lekerül a lapról, amíg a gép az új szabállyal újra meg nem nézi. Ha egy ingyenes postafiók egy másik szállás nevét viseli (pl. ruttkaivendeghaz@gmail.com egy „Nadins Guesthouse” nevű leadnél), vagy egy cím a szállás nevét egy másik szállástípussal viseli (pl. info@hotelhelikon.hu egy „Helikon Terasz Apartman”-nál), a lead nem jelenik meg. Ilyen címet csak az enged át, ha a szállás saját honlapján, saját portáloldalán vagy térképi adatlapján szerepel; a névegyezés, és az sem elég, ha a cím domainjén lévő oldal megnevezi a szállást. A gép 20 percenként tovább keres forrást. Ha ugyanarra a címre kétszer sem talál bizonyítékot, a szállásnak egy másik címét keresi; ha talál igazolható címet, a lead magától ide kerül. Ha te tudsz a szállásnak egy olyan címet, amely a saját honlapján vagy portáloldalán szerepel, vagy a szállás nevét viseli, írd be a lead **Adatok** fülén, a **Begyűjtött adatok** panelen. Ha ugyanaz az e-mail-cím vagy telefonszám több leadnél is szerepel (egy gazda több szállása), a lapon közülük legfeljebb egy látszik: ha valamelyiküknek már elment vagy sorban áll a levele, egyik sem; különben az, amelyiknek a tervére már „Mehet”-et mondtál, és ha ilyen nincs, a legrégebben sorba állított. A többi „TARTVA iker”, mert egy gazdának egy megkeresés megy. Ez nem hiba, nincs vele teendőd. Ha a csoport egyik szállása elutasított vagy „ne keressük” jelölést kapott, a közös elérhetőségre senki nem kap levelet (telefonszámnál a lapon sem jelenik meg egyikük sem). Telefonszámnál akkor sem jelenik meg egyikük sem, ha a Duplikátumok lapon valamelyikükre a „Nem tartozik össze” gombot nyomtad, vagy ha a szám egy teszt-leadé is. Ha a cím vagy a szám sok (hét vagy több) szálláson szerepel, az egy közvetítő vagy iroda elérhetősége, és egyik lead sem jelenik meg; ilyenkor add meg a lead saját elérhetőségét a **Begyűjtött adatok** panelen. A lapon olyan lead is lehet, amelyik már kapott tőlünk egy levelet, de az valószínűleg nem ért célba (például a spam-mappába került). Az ilyen második levél ugyanúgy csak a „Mehet”-eddel megy ki. A gép előre kiveszi azt, aki válaszolt, leiratkozott, elutasított, rendelt, megnyitotta a tervét, akinek a levele visszapattant, mert a cím nem létezik (ha a levelet a küldő oldali spam-szűrő utasította vissza, a lead ide kerül második levélre), vagy aki az egyetlen újraküldését már megkapta. A minőségi kolléga jóváhagyása nem feltétel; ha viszont ő egy változatot
rossznak ítélt, az addig nem kerül ide, amíg újra nem készül. Második terv nélkül
megkeresés nem megy ki. Ami ezek közül bármelyiken elakadt, az nem kerül ide, és a menüben látható
szám sem számolja. Megkeresés csak a te jóváhagyásod után megy ki. Hogy egy országban a te
jóváhagyásod kell-e, azt országonként az **Országok / Árazás** lapon, az ország **„Kiküldés”** fülén, a
**„4. Jóváhagyás”** szakaszban állítod: **„Tulaj-jóváhagyás”** esetén az ország leadjei itt várnak a
**„Mehet”**-re (ma minden országban ez az alapérték), **„Automata”** esetén a gép 20 percenként jóváhagyja a
feltételeknek megfelelőket (ha az automata jóváhagyás főkapcsolója be van kapcsolva), és azok nem várnak rád.

## „Jóváhagyásra vár”

Bal oldalt a lista. Felül keresőmező (név vagy település), alatta szűrés honlap szerint
(**„Nincs honlap”** / **„Elavult honlap”**); a **„Szűrők törlése”** mindent visszaállít. Ha a
listában több ország leadje vár, a honlap-szűrő fölött egy **„Ország”** szűrősor is megjelenik
(országonként egy gomb), a lista tetején pedig országonként látod, hány lead vár — minden
országnak saját küldési ablaka és napi kvótája van. A leadek sorában ilyenkor az ország kódja
is ott áll a település előtt. Hogy a kiküldés ne álljon le, a lapon országonként legalább a napi keretnél 20%-kal több lead vár; ha a galéria még nem nézett végig ennyit, a gép olyan leadeket is ide tesz, amelyeknél még nem futott. Ezek sorában a település után **„galéria még nem futott”** áll. Jóváhagyhatod őket. Ha a galéria a jóváhagyásod előtt elég saját fotót hoz, a lead egy időre eltűnik a listáról, és az új képekkel készült tervvel tér vissza. Ez nem hiba, teendőd nincs. A jobb oldalon mindig a szűrt lista egyik leadje látszik: ha a
kiválasztott lead kiesik a szűrőből, a szűrt lista első leadje nyílik meg. Telefonon felül a
kiválasztott lead áll (döntési sor és terv), a lista és a szűrők alatta.

- **A kiválasztott lead fejlécében** a neve és a települése mellett a **„Keresés”** gomb új ablakban
  megnyitja a Google-t a szállás nevével, a településsel és az e-mail-címmel; alatta az
  elérhetőségei jelvényként, benne az adattal. A megkeresés mindig e-mailben megy,
  országtól függetlenül. SMS, MMS és Viber nem megy ki, akkor sem, ha a leadnek van mobilszáma.
  Ezzel nincs teendőd — a „Mehet” az e-mailt engedi ki.
- **Portál-jelölés:** ha a lead fent van egy nagy foglalóportálon (Booking, Szállás.hu, Airbnb), a listában
  a sorában ott áll a portál neve, a fejlécben pedig egy **„Portálon”** jelvény a portál nevével és azzal, mennyire biztos a gép, hogy ez ugyanaz
  a szállás: **„biztos”**, **„erős jel”** vagy **„közepes jel”** (például „Portálon: Booking · biztos”). Ha a gép ismeri a szállás portál-oldalának címét, a jelvényre koppintva
  megnyílik a portál-oldal; különben a jelvény csak felirat. A gyenge jelet (például csak egy azonos nevű szállás) a lap nem jelöli. Ha a gép
  a Google-ben is rákeresett a szállás nevére és településére, mellette az is látszik, hányadik találat a portál
  (például „Google: a Booking az 1. találat”). Ha a portál az első
  három találat között van, és a szállás saját honlapja nincs előtte, a gép a megkeresésben egy másik bekezdést is
  kipróbálhat: ez elmondja a tulajnak, hogy a nevére keresve ma a portál áll elöl, és hogy a saját honlappal az ő oldala
  is megjelenik. Hogy ez a bekezdés bekerül-e, azt a gép sorsolja (kísérlet). Jelölés nélkül a lead nem biztos, hogy nincs portálon: lehet, hogy még nem kerestük.
- **A döntési sor** (a **„Mehet”**, a **„Nem mehet ki”** és a **„Hibás”** gomb) görgetéskor a felső menü alatt marad,
  így a terv alján is egy koppintással döntesz. A sorban álló jelvény a lead honlapját mutatja:
  **„Van honlap”**, **„Elavult honlap”** vagy **„Nincs honlap”**. Ha a leadnek van talált honlapja, a
  jelvényre koppintva új lapon megnyílik, így a döntés előtt megnézheted, mit váltana ki az ajánlat.
- **Telefonon** a lap a döntési sorral kezdődik, alatta rögtön az 1. terv tölti ki a képernyőt, így
  görgetés nélkül döntesz. A **„Mehet”** vagy a **„Nem mehet ki”** után magától a következő lead nyílik,
  a döntésedet visszaigazoló sor a döntési sor fölött áll. A lead adatai, a lista és a szűrők a terv alatt
  vannak, legalul a lap fülei (például a **„Javító levél”**). A többi fül telefonon a régi sorrendben marad.
- **A megkeresés szövege** (alapból összecsukva, a címére kattintva nyílik le): a levél tárgya és
  bekezdései, szerkeszthetően. Ha átírsz valamit, nyomd meg a **„Mentés”** gombot, mielőtt a
  **„Mehet”**-re koppintasz — a „Mehet” a szöveget nem menti el. Üresen hagyott mező = a gépi szöveg megy; ha már elmentettél saját szöveget, a **„Vissza a gépi szövegre”** gomb visszaállítja. Ha a mentés nem sikerül, piros
  **„Nem mentettem”** sáv sorolja fel az okokat. Ha a panel tetején sárga dobozban figyelmeztetés áll (például hogy a jogszerűségi kapu megállítaná a levelet, vagy a leadnek több e-mail-címe van), előbb javítsd a szöveget vagy válaszd ki a címet a lead lapján — ha nem javítható, nyomd a **„Nem mehet ki”** gombot.
- **„Mehet”** — a jóváhagyásod mindkét tervre, ebben a mostani állapotukban szól. A lead visszakerül a
  kiküldési sorba, és a hétköznapi küldési ablakban (reggel 8-tól) kimegy. Ha bármelyik terv a jóváhagyásod után
  megváltozik (például a folyamat újragenerálja), nem megy ki, hanem újra a jóváhagyásodra vár. Ha a lead e-mail-címe a mai szabályok szerint nem igazolt (például egy szabály azóta kizárja), a „Mehet” után a lead nem a kiküldési sorba kerül, hanem tartásba: a soron „KONTAKT-TARTÁS: …” áll, mellette az ok. A jóváhagyásod megmarad: amint a gép igazolja a címet, a sor magától visszaáll, nem kell újra jóváhagynod. Közvetlenül a kiküldés előtt is újra megnézi a címet a mai szabályokkal.
  **„Nem mehet ki”** — a megkeresés törlődik. Mindkettő után a szűrt lista következő leadje nyílik meg, a
  szűrő (ország, honlap, keresés) megmarad.
- Alul a nézet: **„1. terv”** / **„2. terv”** a terv teljes oldala, **„Levél”** pedig pontosan az a
  levél, amit a lead megkap, képpel együtt. **„Asztali”** / **„Mobil”** a szélesség.
  A „Levél” nézet tetején a „Változat:” sor mondja meg, melyik levél-változat megy ki ennek a leadnek (például „kontroll — a tulaj levele”).
  A változatot a gép leadenként rögzíti, ezért amit itt látsz, pontosan az megy ki. Ha a levél most nem küldhető, levél helyett
  az „Ez a levél most nem menne ki:” mondat jelenik meg, utána az ok. Ilyen ok, ha a jogi ellenőrzés nem engedi ki, ha nincs
  feladó az adott országra, vagy ha a fordítás még hiányzik.
- **„Megkereső link megnyitása (nem számít kattintásnak)”** — új lapon megnyitja azt az oldalt, amire
  a levél linkje visz (a „Levél” fül és ez a gomb akkor látszik, ha a levél elkészíthető). A te megnyitásod nem számít a lead kattintásának; a „Levél” nézetben lévő
  linkek ugyanígy.

## „Hibás” — ha valami rossz a terven

Ha a terven vagy a levélen hibát látsz, ne a **„Nem mehet ki”**-t nyomd, hanem a **„Hibás”** gombot a döntési
sorban. A **„Nem mehet ki”** csak lezárja a leadet; a **„Hibás”** jelölésből a gép tanul: a javító kolléga
**általános szabályt** ír belőle, ami minden hasonló leadre érvényes, nem csak erre az egyre.

1. Koppints a **„Hibás”** gombra. A döntési sor alatt lenyílik a **„Mi a hiba?”** panel, a terv lejjebb csúszik.
2. **„Hol látod?”**: **„1. terv”**, **„2. terv”**, **„Mindkét terv”** vagy **„Levél”**. Alapból az van kijelölve,
   amelyik fület éppen nézed.
3. **„Melyik részen?”**: koppints arra a részre, ahol a hiba van — **„Főkép”**, **„Többi kép”**,
   **„Szállás / szobák”**, **„Szöveg”**, **„Címzett / e-mail”** vagy **„Egyéb”**. Több rész is lehet.
   Minden kijelölt rész alatt megjelenik egy doboz:
   - a rész rövid okai, amelyekre rákoppinthatsz:
     - **„Főkép”**: „nem ez a hely”, „gagyi, csúnya kép”, „sötét, szürke, üres”, „rossz kivágás”,
       „felirat, tábla vagy ember a képen”, „elmosódik a mozgástól”, „olvashatatlan cím a képen”;
     - **„Többi kép”**: „más szállásé”, „nem ide való (étel, logó, térkép, hirdetés)”, „csúnya, gagyi, régimódi kép”,
       „felirat, vízjel a képen”, „ugyanaz a kép többször”;
     - **„Szállás / szobák”**: „üres vagy félkész („minta”)”, „rossz szoba-adat (férőhely, ár, szobaszám)”,
       „rossz szobakép”, „helyiség foglalható, vagy téves „csak egyben kiadó””;
     - **„Szöveg”**: „kitalált tény”, „túlzó állítás”, „rossz nyelv vagy ország”, „hibás név, cím, telefon”,
       „helyesírás, nyelvtan”;
     - **„Címzett / e-mail”**: „nem a szállás címe”, „portál vagy hivatali cím”, „elírt cím”,
       „nem ez a szállás (rossz lead)”, „nincs elérhetőség a lapon”;
   - a **„Főkép”**-nél a nyitókép, a **„Többi kép”**-nél a terv többi képe: koppints a rossz képre, piros keretet
     kap (a főkép alapból meg van jelölve, egy koppintás leveszi — ha a kép maga jó, és a hiba máshol van). A megjelölt
     főkép ennél a leadnél többé nem lehet nyitókép — kivéve, ha csak a „rossz kivágás”-t jelölted: akkor a kép marad, a kivágása változik;
   - a **„Címzett / e-mail”**-nél a lead e-mail-címe, alapból megjelölve (áthúzva);
   - minden kiválasztott ok alatt egy halvány „→” sor mutatja, melyik gépi állomáshoz és milyen szabályhoz megy (az
     **„Egyéb”**-nél mindig látszik: azt a javító a szövege alapján sorolja be);
   - egy sor szöveg, ha kell. Az **„Egyéb”**-nél ez kötelező.
4. **„Javításra küldöm”**. Ha nincs kijelölt rész, a panel szól („Válaszd ki, melyik részen van a hiba.”); ha egy
   kijelölt résznél sem ok, sem szöveg nincs, azt kéri („…: válassz okot, vagy írj egy sort.”), és a rész doboza
   piros keretet kap; ha az **„Egyéb”** szövege üres: „Egyéb: írd le röviden, mi a hiba.”. A **„Mégse”** vagy az
   Esc bezárja a panelt, nem ment semmit.

Küldés után a lead lekerül a listáról, és a szűrt lista következő leadje nyílik meg. Alul 8 másodpercig sötét
sáv áll: a szállás neve, mellette „javításra küldve”, és egy **„Visszavonás”** gomb. Ha mellényúltál, a **„Visszavonás”** visszateszi a
leadet a lapra (amíg a javító fel nem vette, két percig a szerver is elfogadja).

**„Javítás alatt”** — a bal oldali lista alatt (telefonon a lista alatt) látod a jelölt leadeket; a fülsorban a
**„Javítás alatt”** fül melletti szám a még nyitott jelöléseket számolja, rákoppintva a listához ugrik. Minden
sorban a szállás neve, mikor jelölted, a megjelölt részek, és egy négylépéses sáv:

- **„vár”** — a javító kolléga még nem vette fel;
- **„szabály készül”** — dolgozik rajta: a hibából általános szabályt ír, és azt új, eddig nem látott mintákon
  ellenőrzi;
- **„újragenerálva”** — a szabály kész, a lead (és minden más lead, amit a szabály érint) új tervet kap;
- **„újra a lapon”** — az új terv átment a gépi ellenőrzésen, és a gép megmérte, hogy a jelölt hiba eltűnt (például „Rossz főkép” jelölésnél az új terv más képpel nyit, vagy ha csak a kivágás volt rossz, a telefonos kivágás elmozdult). Csak ekkor kerül vissza a lead a jóváhagyásra várók közé; amíg ez nem teljesül, „újragenerálva” állapotban marad.
  A listában **„Javítva”** címkét visel, a fejlécében zöld sáv mutatja, mit jelöltél, és, ha a szabály még érvényben van, milyen szabály született belőle. Ezen újra a **„Mehet”**, **„Nem mehet ki”** vagy **„Hibás”** gombbal döntesz.

Ha a javító szerint nem a gép szabálya hibás, hanem a lead nem való ide (például nem szállás, vagy a neve csak
egy település neve), a sor **„kizárva”** lesz: a lead nem kap levelet, és a sorra koppintva látod, hová került és
miért. A sorra koppintva mindig lenyílnak a részletek (hol láttad, mit jelöltél, a megjegyzéseid, a szabály).
Teendőd ezzel nincs: a javítás és az újragenerálás magától megy.

## „Kiküldési sor”

Ezen a fülön azokat a megkereséseket látod, amelyeket már jóváhagytál (**„Mehet”**), de még nem mentek ki. A fül melletti szám mutatja, hányan várnak. Az automata a küldési ablakban, hétköznap, országonként a napi kerettel viszi őket sorra, a régebben jóváhagyottal kezdve. Ha több ország van a sorban, a lista tetején országonként is látod a darabszámot.

- **A listában** minden sorban a szállás neve, a települése és az, hogy mikor került sorba („sorba került:” és az időpont). Az **„újraküldés”** címkés sor egy elveszett levél egyszeri újraküldése; ezek elöl állnak.
- **Jobb oldalt** a kiválasztott lead e-mail-címe és a terve látszik; a **„lead lapja”** link a lead adatlapját nyitja meg.
- **„Visszavonás”**: ha mégsem akarod, hogy a megkeresés kimenjen, ezzel kiveszed a sorból. A lap előbb rákérdez („Visszavonod? … nem kap megkeresést.”). Utána a lead nem kap levelet, és a következő sor nyílik meg. Ha az automata közben már elvitte, a lap ezt írja ki: „Már nem vonható vissza: az automata közben elvitte, vagy már nincs a sorban.” Ilyenkor a levél már kiment, vagy épp megy.
- Ha egy jóváhagyott lead e-mail-címéről a gép a megnézés után sem talál bizonyítékot, vagy a cím egy másik szállás nevét viseli, és nincs forrás, amely ehhez a szálláshoz köti, a gép nem küldi ki a levelet: a sort tartásba teszi, ezért az eltűnik erről a listáról. A jóváhagyásod nem vész el: amint a lead címe igazolt lesz (a gép talál egy igazolható címet, vagy te írsz be egyet a lead **Adatok** fülén, a **Begyűjtött adatok** panelen), a sor magától visszakerül ide.
- Elírt levelezőcímre (például gmail.hu a gmail.com helyett) a gép nem küld, akkor sem, ha a sorban áll. A javított címre (gmail.com) is csak akkor, ha a lead egy másik forrása is ezt a címet mutatja. Ha nem, javítsd a címet a lead **Adatok** fülén, a **Begyűjtött adatok** panelen.
- Ha a fül üres („A kiküldési sor üres: minden jóváhagyott megkeresés kiment.”), minden jóváhagyott megkeresés kiment.

## „Javító levél”

Ez a fül csak akkor látszik, ha van javító levél. A régi településkép-választó november 13. és 23. között néhány
megkeresés tervébe hibás nyitóképet tett (mozdonyt, vasútállomást, űrfelvételt). Aki egy ilyen tervet megnézett,
és azóta nem válaszolt, nem iratkozott le és nem ügyfél, egyszer kap egy javító levelet a mai generátor két új
tervével. A fül melletti szám azt mutatja, hány javító levél vár a döntésedre.

- **Bal oldalt a lista**: a szállás neve és egy címke. Asztali gépen a név alatt a település, hogy mikor ment ki a
  hibás levél, hányszor nézte meg és mi volt a hiba is látszik; telefonon ezek a kiválasztott lead fejében állnak.
  A címke mutatja, hol tart:
  - **„Döntésre vár”** — a két új terv kész, a te döntésedre vár.
  - **„Mehet — kiküldésre vár”** — jóváhagytad, a következő kiküldési ablakban megy ki. A jóváhagyás után a lead
    fejében szürke sor csak akkor áll, ha a küldés egy ellenőrzésen akadt el („küldés vár: …”, például Vera ítélete
    hiányzik); ez később magától átmehet, a gép minden kiküldési ablakban újra megpróbálja, teendőd nincs.
  - **„Kiment”** — a javító levél elment.
  - **„Nem megy ki”** — „Nem mehet ki”-t nyomtál.
  - **„Küldéskor kimaradt”** — küldés előtt kiderült, hogy a lead közben leiratkozott, válaszolt vagy ügyfél lett;
    nem kap levelet.
  - **„Készül”** — a két új terv még nem készült el (néhány percen belül elkészül).
  - **„Elakadt — a gép újrapróbálja”** — a két új terv nem készült el; az okát a lead fejében a szürke sor írja ki.
    A gép naponta egyszer magától újrapróbálja (így egy bővült településképtárat is felvesz), új szöveg érkezésekor
    azonnal. Teendőd nincs.
- **Fent** az **„Ami rossz volt”** sor megmondja, mi volt a hibás nyitókép. Ha sárga doboz figyelmeztet, hogy az új
  terv szövegét Vera még nem ellenőrizte, a levél a „Mehet” után is csak Vera ítélete után megy ki.
- **Középen egymás mellett** látod a két oldalt: balra **„Régi — kiküldve”** és a dátum (amit a lead annak idején
  kapott), jobbra **„Új — javított”** (a két új terv). A gombokon a terv száma és a sablon neve áll (például
  „1. terv · Parallax”, „2. terv · Kapunyitás”); ezekkel váltasz. Ha a régi levélben csak egy terv volt, bal
  oldalt csak az az egy gomb van. Telefonon a **„Régi”** / **„Új”** gomb váltja, melyik oldalt látod.
- **Alul** pontosan az a levél áll, amit a lead megkap: feladó, címzett, tárgy, a szöveg, az aláírás és a jogi sor.
- **„Mehet”** — a jóváhagyásod mindkét új tervre ebben a mostani állapotukban szól. A levél a következő kiküldési
  ablakban (hétköznap 8–17) megy ki. Küldés előtt a gép újra megnézi, hogy a lead nem iratkozott-e le (a címre sem),
  nem válaszolt-e bármit, nem ügyfél vagy próbázó-e, és kapott-e már javító levelet. **„Nem mehet ki”** — a lead nem
  kap javító levelet. A döntés után felül egy sor visszajelez („<név>: mehet” vagy „<név>: nem megy ki”), és a
  következő döntésre váró lead nyílik meg; ha nincs több, ugyanaz marad nyitva. Ha a döntés nem sikerült (például
  közben más döntött), a visszajelző sor ezt írja ki, és ugyanaz a lead marad nyitva.
