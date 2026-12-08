---
id: console-countries
title: Országok / Árazás — az országok táblázata, egy ország három füle, és mikor indítható
audience: operator
category: system
anchors: console.countries
updated: 2026-12-06
---

Az **„Országok / Árazás”** lapon (CRM › Országok / Árazás) kezeled az országokat és az áraikat
egy helyen. Ez a korábbi két lapot váltja ki: az **„Árazás és értékesítés”** és az **„Országok”**
lapot. A régi címek (például egy elmentett könyvjelző) ide visznek. Itt veszel fel új országot,
itt látod, hol tart, itt állítod az árát, és itt nézed meg, hogyan megy ki benne a megkeresés.

![Képernyőkép: az Országok / Árazás lap telefonon — kártyák; asztalon ugyanez egy táblázat](assets/hu/screen.png)

## A táblázat: egy sor egy ország

Felül négy összesítő szám áll: **„felvett ország”**, **„összes lead”**, **„aktív előfizető”**
(a szüneteltetettek külön, „+” jellel) és **„ma kiküldve / napi keret”**. Ha az automata kiküldés
főkapcsolója ki van kapcsolva, alatta piros sáv mondja ki, hogy egyik országban sem megy ki megkeresés.

A táblázat oszlopai:

- **„Ország”** és **„Pénznem”**;
- **„Árazás”**: **„kész”**, ha az ország ársora teljes; **„hiányos”**, ha valamelyik ár hiányzik
  (asztalon az egeret fölé víve látod, melyik; telefonon a kártya **„Következő:”** sora mondja meg, ha
  ez az első hiány; az ország „Árazás” fülén mindig ott a teljes lista). Hiányos ársorral rendelés nem jön létre;
- **„Státusz”**: **„Felvéve”** (az ország fel van véve, de még nem indult el) → **„Indulás”** (elindítva:
  a gép viszi a leadgyűjtést, de még van hiányzó zárófeltétel, ezért a kiküldés áll) → **„Fut”** (minden
  feltétel teljes, a kiküldés mehet; Magyarországnál **„Fut · hazai”**). Mellette **„Szünetel”**: kézzel
  megállítva — ilyenkor a leadgyűjtés és a kiküldés áll, a meglévő előfizetők megújulása megy tovább;
- **„Leadgyűjtés”** és **„Kiküldés”**: **„megy”**, **„áll”** vagy **„nem indult”**. A leadgyűjtés
  akkor megy, ha az országot elindítottad (**„Indulás”**), nem szünetel, és a gép még járja a csempéit; a
  kiküldés akkor, ha a piac fut (minden zárófeltétel teljes), az automata kiküldés be van kapcsolva, és az
  országnak van napi kerete;
- **„Lead”**, **„Előfizető”**, **„Napi keret”**, **„Ma kiküldve”** (az ország saját napján).

Egy sorra kattintva megnyílik az ország. Telefonon a sorok helyett kártyák vannak, rajtuk a
**következő teendő**: az első hiányzó feltétel. A táblázat alatti sor szerint a **„Globális”** ársor nem
ország: a bejelentkezés nélküli főoldal-látogató ezt látja. Ezt a **„Globális ársor szerkesztése”**
linkről szerkeszted. Ha van olyan ország, amellyel már találkoztunk (van hozzá terület vagy vevő), de
még nincs sora, az is ott áll a táblázat alatt; rákattintva felveheted.

## Egy ország: három fül

- **„Ország”**: az **„Alapadatok”** (státusz, pénznem, ár-régió, nyelv, időzóna, hívószám, fizetés,
  csatorna, kiküldési ablak, napi keret, lead és előfizető), mellette az **„Indítás”** doboz (**„Indulás”**, **„Szüneteltetés”**,
  **„Folytatás”**), alatta **„Az indulás állapota”**: minden feltétel és a lánc minden lépése
  sorrendben (régió-felbontás, csempék, felderítés, lead, kontakt, mock, kiküldés). A **„Nyelvi csomag
  (Bábel)”** sor alatt négy rész áll darabszámmal, százalékkal és sávval: **„Felület”**, **„Levelek”**,
  **„Jogi csomag”**, **„Súgó”**. A kontakt sor az e-mailes és a telefonos leadek számát is mutatja, a mock
  sor azt, hány ment át a gépi kapun, a kiküldés sor pedig, amíg áll, hogy miért. Ami nem kész, annál
  ott áll: **„Mi hiányzik, ki pótolja:”**. Ember csak két helyen kell: a kezdő ár jóváhagyásánál és a
  fizetési tárca megnyitásánál, mindkettő a tulaj döntése. A többit a gép vagy egy munkatárs (például
  Bábel, a fordító) végzi. Az **„Adatok szerkesztése”** link (a doboz jobb felső sarkában) nyitja meg az ország adatainak szerkesztőjét.
- **„Árazás”**: az ország ársora. Ugyanaz az űrlap, ami korábban az „Árazás és értékesítés” lapon
  volt (csomagok, modulok, alapdíj, saját domain, ajánlatok és próba); a részleteit külön súgó írja le.
  Ha több ország ugyanazt az ársort használja, a fül kiírja, melyek, mert a módosítás náluk is érvényes.
- **„Kiküldés”**: hogyan megy ki a megkeresés ebben az országban — itt **állítod** országonként. Az
  alapérték a korábbi működés, tehát amíg nem nyúlsz hozzá, semmi nem változik. Részletesen lent, a
  „Kiküldés fül” résznél.

![Képernyőkép: egy ország „Ország” füle telefonon — az „Alapadatok” doboz](assets/hu/open-step.png)

## A Kiküldés fül

Felül négy szám: **„lead felel meg (holnaptól)”** (a még meg nem keresett, nem tiltott, e-mail címes
leadek, a mostani beállítással), **„megkeresés naponta”**, **„első küldési nap”** és **„küldési nap alatt
fogy el”**. Amit átírsz, azt a számok azonnal követik. A mock- és a render-kapu ezen felül szűr, ezért a
ténylegesen kimenő szám kisebb lehet.

Alatta kilenc szakasz:

1. **„Milyen lead mehet”**: a **„Legalább ennyi saját kép”** szám, és egy választó: **csak saját képes**
   (a kevesebb képes lead nem megy ki), vagy **saját képes + kevés képes is, településképes
   nyitóképpel**. A teli bemutató tervre (ahol a hiányzó képek helyén MINTA-jelölt képek állnak) ez a választó nem vonatkozik: az kevés saját képpel is kimehet, „csak saját képes” beállítás mellett is. Alatta látod a bontást: *„ebből saját képpel: … · településképpel: …”*. Itt dől el az is,
   hogy a MINTA-jelölt szoba- és galériakép mehet-e, és hogy a honlap szerinti körök (nincs honlap,
   elavult, modern, besorolatlan) milyen sorrendben menjenek. A sorrendet a ↑ ↓ gombokkal állítod; a ki
   nem pipált kör nem megy ki.
2. **„Csatornák sorrendben”**: csak az az ország adataiban élő csatorna kapcsolható be, a többi
   **„nem él”**. Az e-mail be van zárva, nem vehető ki: a kiküldő ma csak e-mailt küld. Egy bekapcsolt
   SMS, MMS, Viber vagy WhatsApp ma **semmit nem küld**, mert az „e-mail cím nélkül nem küldünk” szabály
   él. A lap ezt sárgán ki is írja, amint egy mobilcsatornát bepipálsz.
3. **„Napi keret”**: hány megkeresés megy ki naponta az ország saját napján. A napi összkeret
   pontosan a nyitott országok kereteinek összege (Magyarország 100 + Horvátország 50 → 150): a
   felfutás nem viszi fölé, és nem is szűkíti; a fék a kiküldést legfeljebb leállíthatja. Több levelet
   naponta csak egy ország keretének emelésével lehet kiküldeni. Ha a felfutás él, a hazai keret a
   plafonból a többi nyitott ország kerete után megmaradó rész (plafon 150, Horvátország 50 → itthon
   100); a szakasz mindkét számot kiírja.
4. **„Jóváhagyás”**: **„Tulaj-jóváhagyás”** (minden levél a Jóváhagyás lapon vár a „Mehet”-re), vagy
   **„Automata”** (a gép hagyja jóvá, ha a pipált feltételek teljesülnek). Az alapérték minden
   országban a tulaj-jóváhagyás. Az öt feltétel:
   - **„két mock saját képpel vagy településképpel”** — csak az mehet, akinek mindkét terve a szállás
     saját képeivel (vagy a település képével) készült;
   - **„településképes mock MMS-ben nem megy”** — a település képével készült terv nem mehet képes
     üzenetben (MMS), csak más csatornán (a tulaj szabálya, 2026-11-12);
   - **„akinek van e-mailje, csak e-mailt kap”** — e-mail címes leadnek nem megy mobilüzenet;
   - **„ellenőrizetlen mobilú lead e-mailben mehet”** — ha a mobilszámát még nem ellenőriztük, az
     e-mail nem vár erre;
   - **„e-mail cím nélkül nem küldünk”** — e-mail cím nélkül semmi nem megy ki. Ez a feltétel nem vehető ki: ezt a
     kiküldő maga tartja.

   ⚠️ Az „Automata” csak akkor hagy jóvá bármit, ha az automata jóváhagyás
   főkapcsolója be van kapcsolva (a kiküldő ütemében fut, 20 percenként). Ezt nem ezen a lapon kapcsolják,
   hanem az élesítéskor, egyszer, minden országra. Amíg ki van kapcsolva, a szakasz alja ezt kiírja
   (*„… addig az »Automata« beállítás sem hagy jóvá semmit”*), és minden levél a Jóváhagyás lapon vár.
5. **„Kiküldési napok”**: a hét mely napjain mehet ki levél ebben az országban, **levéltípusonként**. Öt sor van,
   mindegyikben a hét hét napja (**H K Sze Cs P Szo V**) — a kék nap be van kapcsolva, a szaggatott keretes a hétvége:
   - **„Hideg első levél”** — az első megkeresés a mockkal;
   - **„Nem nyitóknak szóló levél”** — ha a hideg levelet nem nyitotta meg;
   - **„Próba-levelek”** — a próbahónap levelei a regisztrálónak;
   - **„Viselkedés-üzenet”** — a kattintás vagy nyitás után;
   - **„Eszkalációs emlékeztető”** — a válaszolatlan ajánlat emlékeztetője.

   Koppints egy napra a be- vagy kikapcsoláshoz; a **„H–P”** gomb a hétköznapokat, a **„Minden nap”** az egész hetet
   állítja be egy mozdulattal. A sor jobb oldalán (telefonon alatta) látod, hány nap van bekapcsolva (*„heti 5 nap”*),
   melyik órákban megy, és a **„Következő:”** napot, amikor az a levél legközelebb kimehet. Egy sorban legalább egy
   napnak bekapcsolva kell maradnia — ha mindet kiveszed, a sor pirosra vált, és a lap nem ment (*„Legalább egy nap
   kell — különben ez a levél soha nem megy ki.”*). Az **„eddig a kódban”** jel annál a két levélnél áll, amelynek a
   napjait korábban a program rögzítette (viselkedés-üzenet: hétköznap; emlékeztető: minden nap) — most ezek is itt
   állíthatók.

   A sorok alatt az **„Órák”**: ebben az ablakban megy a hideg levél, a nem nyitóknak szóló levél és a próba-levél, az
   ország időzónája szerint. A viselkedés-üzenet és az emlékeztető 8–20 óra között megy. Az ünnepnap-pipa
   (*„az ország … ünnepnapján nem küldünk”*) az első háromra vonatkozik; a viselkedés-üzenet és az emlékeztető
   ünnepnapon soha nem megy ki.
6. **„Utánkövetés”**: a **„Nem-nyitó levél”** be-ki kapcsolója, hány nap után megy, és a napi kerete.
   Ha be van kapcsolva, de a kerete 0, a lap figyelmeztet, mert így egy sem megy ki. Itt kapcsolod az
   **„Eszkalációs ajánlat e-mailben”** levelet is.
7. **„Feladó neve”**: ezen a néven, az ország saját postafiókjáról megy ki minden levél, amit a leadek és a vevők kapnak
   (megkeresés, belépés, számla, rendelés). Aláírásként és a szövegben csak a személyes levélben szerepel; a
   rendszerlevelek aláírása „A Citoviso csapata” marad.
   Itt csak látod; átírni az ország adatainál tudod (**„Megkeresés”** › **„Feladó neve”**), az **„Ország adatai ›”**
   link odavisz. Ha egy országnak (Magyarországnak is) nincs saját feladóneve, ebben az országban a
   kiküldés nem kapcsolható be, és levél sem megy ki. Egy ország neve másik ország levelébe soha nem kerül.
8. **„Vendég-garancia”**: két szám. Az első: **hány hónap alatt** kell legalább egy vendég-megkeresésnek
   jönnie az előfizető honlapjáról. A második: **hány hónap jár ingyen**, ha addig egy sem jött. A **0 / 0** azt
   jelenti, hogy ebben az országban nincs garancia; ha az egyik szám nagyobb 0-nál, a másiknak is annak kell lennie.
   Az idő a fizetős előfizetés első napjától indul. Megkeresésnek a rendszer által mért foglalási kérés és
   érdeklődés számít. Ha egy sem jött, a következő megújuláskor a megadott hónapokat nem számlázzuk (ez nem
   jóváírás), és az ügyfél levelet kap róla. Előfizetőnként egyszer jár, és a vásárláskor érvényes számok kötik:
   ha itt később átírod, a már elindult garanciák nem változnak, csak az új előfizetőkre vonatkozik. Ha a
   hónapszám nagyobb 0-nál, megjelenik **„A garancia feltételei ›”** link, ami a vevőknek szóló feltételeket nyitja.
9. **„Ingyenes próba”**: hány napig tart az ingyenes próba ebben az országban, az első belépéstől (1–90 nap,
   alapból 60 = 2 hónap). A hideg levél, a terv lapja és a próba vége ezt a számot használja; a már futó próbák
   vége nem változik. A „Mentés…” összesítőjében **„Ingyenes próba (nap)”** sorként látszik.

Minden szakasz alján ott áll, mi döntött róla korábban (a kód vagy egy globális beállítás). A
**„döntve”** jel azt mutatja, amiről a tulaj már döntött. Ha módosítasz, alul megjelenik egy sáv:
*„… módosítás — még nincs mentve”*, mellette a **„Visszaállítás”** (eldobja a még nem mentett
módosításokat, és a fül a mentett állapotot mutatja újra) és a **„Mentés…”** gomb. A
„Mentés…” előbb egy összesítőt nyit: hány lead felel meg most és holnaptól, naponta hány megkeresés
megy, mikor az első küldési nap, és a módosítások listája (*Most → Új*). Csak ott, a **„Mentés”**
gombbal kerül a beállítás az országra. Hibás mezőnél (például ha egy levélnél egy nap sincs bepipálva) a lap nem ment.

![Képernyőkép: a Kiküldés fül telefonon, teljes hosszában — a négy szám és a szakaszok (a 9. „Ingyenes próba” kártya még nincs a képen)](assets/hu/out-tab.png)

![Képernyőkép: a „Mentés…” után nyíló összesítő — a számok és a módosítások Most → Új táblája](assets/hu/out-summary.png)

## Új ország felvétele

1. Koppints az **„Új ország”** gombra a cím alatt. Megnyílik a világ országainak listája.
2. Keress név vagy ISO-kód szerint (**„Keresés név vagy ISO-kód szerint”**). Minden sorban látod az
   ország nevét, a **hivatalos pénznemét**, és a Barion-jelzést:
   - zöld **„van tárca”** — a vevő fizetni tud;
   - sárga **„nincs tárca — felvehető, a kiküldés áll”** — a Barion kezeli a pénznemet, de a mi fiókunkban
     még nincs hozzá pénztárca (ezt a tulaj nyitja meg);
   - piros **„a Barion nem kezeli — fizetni nem lehet, kiküldés nem indul”**.

   A már felvett ország halványan látszik (**„már felvéve”**), nem választható.
3. Koppints a **„Felvétel”** gombra. A gép kitölti a nyilvános adatokat (alapnyelv, időzóna, hívószám,
   belföldi előtag, pénznem, a név magyarul), és létrehozza az ország **saját ár-régióját** a hivatalos
   pénznemével. Kezdő ársort is javasol: a globális (euró) ársort a napi MNB-árfolyammal átváltja, és
   kerek végződésre igazítja. A javaslat **jóváhagyatlan**: amíg a tulaj az Árazás fülön jóvá nem hagyja, az
   ország teljességében a „Ársor és fizetés” sor piros. Az euróövezetben a pénznem **EUR** — Bulgáriában is,
   2026. január 1. óta (BGN-t a lap nem fogad el).
4. Megnyílik az adatok szerkesztője. Töltsd ki a hiányzó mezőket a négy fülön: **„Azonosság és pénz”**,
   **„Felderítés”**, **„Telefonszám-szabály”**, **„Jog”** (a felderítés területét és keresőszavait a nyilvános
   adatokból nem lehet tudni). A fülön látod, hány mező hibás; a hiba a mező alatt jelenik meg.
   A **„Megkeresés”** részben a **„Feladó neve”** kötelező; a gép előre kitölti, ellenőrizd.
5. Koppints az **„Ország felvétele”** gombra. Ha még van hibás mező, a lap nem ment, és a hibás mező helyére
   ugrik. Mentés után az ország **„Felvéve”** státuszú. Az **„Indulás”** külön gomb (lásd lent).

Ünnepnapot a gép nem talál ki. EU-n kívüli országnál a választáskor az idei és a jövő évi hivatalos, országos
ünnepnapokat egy ingyenes nyilvános forrásból (Nager.Date) tölti be, és a gép évente magától hozzáteszi a
következő évet; a teljesség sorában ilyenkor ott áll a forrás neve. Ha a forrás nem ismeri az országot, a
lista üresen indul, és a teljesség pirosan jelzi, amíg valaki fel nem veszi.

![Képernyőkép: az „Új ország” lista — keresés, név, pénznem és Barion-jelzés soronként](assets/hu/picker.png)

## Az adatok szerkesztője

Az ország **„Ország”** fülén az **„Adatok szerkesztése”** link nyitja meg. A panel tetején hat lépés van: **„Adatok”** → **„Ár és fizetés”** → **„Nyelv”** → **„Jog”** →
**„Megkeresés”** → **„Megnyitás”**. A lépés színe a lépés állapota, és írás közben frissül.

- **Gyűjtő-lánc szótára** (az „Adatok” lépésben, külön sorban). Az elindított országban a gép ember
  nélkül keres szállásokat, és ehhez az ország szótára kell: a területei és a keresőszavai. Ha
  megvan, a sor zöld, és kiírja, hány területet fog bejárni (*„21 terület a felderítéshez”*). Ha
  nincs, a sor sárga: *„nincs országszótár … — a felderítés és a kontaktkereső nem tud ezen az
  országon dolgozni”*. Akkor is sárga, ha a szótár megvan, de nincs benne terület: *„a szótárban
  nincs terület (subdivisions) — a felderítés nem tudja, mit járjon be”*. Ez nem zár: az ország a
  szótár nélkül is futhat (próba és fizetés megy), csak a gép nem gyűjt ott leadet. Neked itt
  nincs teendőd: a szótárat a fejlesztés készíti el az ország felvételekor, és amint elkészül, a sor
  magától zöldre vált.
- **Ár és fizetés.** Az ország ár-régiójának teljes ársora kell, és a fizetési szolgáltatónak
  fogadnia kell az ország pénznemét. Hiányos ársornál a vendég foglalási kérése is elhasalna,
  ezért ez zárófeltétel. Az árakat az ország **„Árazás”** fülén töltöd ki; a régiót és a pénznemet az
  „Adatok” lépésben választod. Nem EU-s ország ebben a körben nem nyitható (a számlázása nincs megoldva).
- **Fizetési tárca** (ugyanebben a lépésben, külön sorban). Hiába fogadja a szolgáltató a pénznemet,
  ha a mi fiókunkban nincs hozzá pénztárca, a vevő pénze nem tud megérkezni. Ez is zárófeltétel.
  Ha hiányzik, a sor piros, és ezt írja: *„nincs EUR pénztárca a barion fiókban — EUR fizetés addig
  nem fogadható; a tárca nyitása a tulaj döntése”* (az ország pénznemével és szolgáltatójával).
  Ezt itt nem tudod megoldani: szólj a tulajnak, ő nyitja meg a tárcát a szolgáltatónál. Ha megvan,
  a sor zöld: *„EUR pénztárca megvan (barion)”*.
- **Nyelv.** Megkeresés, mock és vendégoldal csak az ország alapnyelvén megy. A lap a
  vevő-oldali feliratokat számolja (a konzol saját feliratai nem számítanak, azok magyarul
  maradnak). Ha valami hiányzik, a sor sárga, de nem zár: a piac nyitva marad. Csak az az egy
  levél vagy mock vár („Bábelre vár”), amelynek a saját szövegéből hiányzik a fordítás — a többi
  megy. Neked nincs teendőd: a fordítást Bábel végzi, itt csak a teljességet látod. Zár csak
  akkor, ha az országnak nincs alapnyelve.
- **Jog.** Az ország jogi csomagja az ország nyelvén (ÁSZF, elállás, adatkezelés, DPA,
  impresszum, süti, a megkeresés jogi bekezdése, leiratkozó). Franciaországban és
  Portugáliában a **„Fogyasztói vitarendező”** is megjelenik: ha nincs beállítva,
  magánszemélynek nem adható el, cégnek igen — ezért ez sárga, nem zár.
- **Megkeresés.** **„Csatornák”**, **„Küldési ablak (helyi idő)”**, **„Napi kvóta”** és
  **„Ünnepnapok”**. A „Küldési ablak (helyi idő)” és a „Napi kvóta” ugyanaz az érték, amit az ország
  **„Kiküldés”** fülének **„5. Kiküldési napok”** (napok és órák) és **„3. Napi keret”** szakasza mutat és állít: ha az egyik
  helyen átírod, a másik helyen is az új érték látszik. Az e-mail csatorna kötelező. Az SMS/MMS a magyar SIM-es modemen megy, ezért
  külföldi számra csak helyi mobil-szolgáltatóval menne: amíg nincs, a csak mobilszámos lead
  TARTVA — a lap ezt sárgán jelzi, nem kérdez rá. Ha az ország saját postafiókja még nincs meg, az ország
  nem küld; a gép az első levélnél létrehozza a postafiókot. Közös postafiókról levél nem megy. A **„Feladó neve”** mező ennek az országnak a helyi
  személyneve: ez áll a levél feladójában, aláírásában és szövegében. Külföldi országnál kötelező, a lap enélkül nem ment. Magyarországnál üresen is menthető, de név nélkül Magyarországról egyetlen lead- vagy vevőlevél sem megy ki: se megkeresés, se belépés, se számla, se rendelés-visszaigazolás. A sor ilyenkor sárga. A vendégeknek szóló foglalási levelek ettől függetlenül mennek. A gép az
  ország nyelvén javasol egyet, amit átírhatsz. Mentéskor a gép erről a névről saját postafiókot nyit az
  országnak; ha átírod a nevet, új postafiók készül, a régire érkező válaszokat a gép továbbra is olvassa. Név nélkül az ország nem küld.

## Ünnepnapok

Ünnepnapon a válasz nem megy ki. Válassz napot, és koppints a **„Hozzáad”** gombra. Ha a
**„minden évben”** pipa be van jelölve, a nap minden évben ismétlődik (például január 1.). A
mozgó ünnepeket (húsvét, pünkösd) évenként külön kell felvenni: vedd ki a pipát, ilyenkor a
nap csak abban az évben érvényes, és szaggatott keretet kap. A lap az aktuális és a következő
évet nézi: ha bármelyik **„hiányzik”**, az országból nem mehet ki megkeresés. Évváltáskor a lap egy évvel előrébb
lép. Ha a teljesség sorában „forrás: … évente magától frissül” áll, a következő évet a gép teszi hozzá, neked
nincs teendőd; a kézzel mellé felvett nap megmarad. Ha nem áll ott forrás (kézi lista), a jövő évi mozgó
ünnepeket még az év vége előtt vedd fel, különben a futó ország január 1-jén hiányossá válik, és a kiküldés leáll. Magyarországnál az üres lista csak figyelmeztetés (a hazai ütemezés eddig sem ismert ünnepnapot).

## Indulás, szüneteltetés, folytatás

Az ország **„Ország”** fülének **„Indítás”** dobozában (és a szerkesztő **„Megnyitás”** lépésében):

- **„Felvéve — indítható”**: az **„Indulás”** gomb elindítja az országot. Ehhez **nem kell**, hogy minden
  zárófeltétel zöld legyen: az indulás után a gép magától viszi végig a régió → felderítés → kontakt → mock →
  kiküldés sort, a **kiküldés** viszont csak akkor indul, ha minden zárófeltétel zöld. Ami még hiányzik, azt a
  doboz felsorolja.
- **„Indulás — a gép viszi”**: elindítva, de még hiányzik valami a kiküldéshez (a lista ott áll). Ha minden
  zöld, a doboz **„Fut”**-ra vált.
- **„Szüneteltetés”** (a doboz alján lenyitható): megállítja az országot. A leadgyűjtés és a kiküldés áll,
  új rendelés és élesítés nem indul; a meglévő előfizetők megújulása megy tovább. A hazai piac (HU) nem
  szüneteltethető — a szerver is elutasítja.
- **„Szünetel”**: a **„Folytatás”** gomb újraindítja (ha minden zárófeltétel zöld, újra **„Fut”**).

Az ország MENTETT sorára vonatkozik: nem mentett szerkesztésnél a doboz ezt kéri: „Előbb mentsd az országot”.

Amíg egy ország nem fut (vagy szünetel), a rendszer magától megáll: **hideg megkeresés** nem megy ki (a levél
és az SMS a küldés előtti ellenőrzésen `PIAC:` jelöléssel bukik — ha ezt látod egy lead naplójában, az ország nem
fut, és itt derül ki, miért), **fizetési link** nem adható ki, a megrendelt oldal **nem kapcsol élesre**. A már
futó előfizetések megújulása és a már élő oldalak kiszolgálása szándékosan megy tovább.

Miért ország, és nem nyelv? Mert a jogi csomag jogrendszerhez tartozik: Ausztria és
Németország ugyanazt a nyelvet beszéli, de más a szabályozásuk.

## Napló

Az **„Indítás”** doboz alján a döntések naplója áll: időpont, a bejelentkezett operátor neve és a művelet
(**„elindítva / megnyitva”**, **„szüneteltetve”**, **„folytatva”**, **„lezárva”**). A legutóbbi 6 bejegyzés
látszik; a régebbieket a „+… korábbi bejegyzés” sor lenyitásával nézed meg (a lap a legutóbbi 50 döntést
mutatja). Így a „miért fut / áll ez az ország?” kérdés hónapokkal később is megválaszolható.
