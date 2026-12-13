---
id: console-free-trial
title: Ingyenes próba — a teljes út az indulástól a folytatásig, a törlésig és a riasztásokig
audience: operator
category: lead-path
anchors: console.free_trial
updated: 2026-12-13
---

Az ingyenes próba a **rendelés alternatívája**: a kiküldött tervet megnyitó lead kártya és fizetés
nélkül kipróbálhatja a saját oldalát. Ez a cikk végigköveti, mi történik egy próbával, hol látod a
konzolon, és mit kell tenned, ha a rendszer riaszt.

## Mi a próba, röviden

- **E-mailben megkeresett lead (2026-12-08 óta):** a hideg levél az ár után felhasználónevet és ideiglenes
  jelszót ad („Amennyiben az Ön szállása, ezzel a felhasználónévvel és jelszóval belépve … napig ingyenesen
  módosíthatja az adatait próbaként”). A terv lapjának sávja és próba-gombjai a belépésre visznek. Az első
  belépéskor egy képernyő nyílik: a honlap címe (javaslat: szállásnév + település), név, telefon, saját jelszó
  kétszer, egy pipa (a szállás az övé, ő felel a tartalomért + ÁSZF és fotó-nyilatkozat), **„Indítsa el”**. Ekkor
  indul a próba, az oldal a választott címen él, ő bent van a kezelőfelületen; jelszó-beállító levél nem megy.
  Az ideiglenes jelszó ettől kezdve nem érvényes; később az e-mail-címével (vagy a honlap címével) és a saját
  jelszavával lép be. Aki a régi levelet kapta, az „Elfelejtett jelszó?” gombbal kéri a belépőt: a levél csak
  arra a címre megy, ahová a megkeresésünk ment.
- Ahol a levélben nincs belépő (mobil-lead, le nem fordított nyelv), az alábbi út marad:
- A lead a kiküldött terv lapján (a követett linken) az „Indítsa el” gombbal indítja a próbát. Az
  indító lap a lead adataival előre kitöltve mutatja a nevet (a szállás nevét), a telefonszámot és az
  e-mail-címet (ahová a megkeresés ment); a „Módosítom” gombbal átírhatja őket. Külön pipa nincs: a gomb alatti egy mondat mondja ki, hogy az indítással elfogadja az ÁSZF-et és a
  fotó-nyilatkozatot. Fizetési adatot nem kérünk.
- Az oldala azonnal **él** a citoviso.com aldomainjén — azon a címen, amit a lap előre megmutatott.
  Ha a lead a lapon csomagot vagy modulokat választott, a próba **azzal a készlettel** indul; ha nem,
  a **beállított próba-csomag moduljai** vannak bekapcsolva (az ország Árazás fülén, **„A próbázó ezt kapja”**
  mezője; mentés előtt minden modul). Belépő-levelet is kap a kezelőfelületéhez. A próba-űrlap, a
  belépő-levél és a próbázó Modulok füle ezt a csomagot nevezi meg a benne lévő modulokkal; „minden
  funkció” csak akkor áll ott, ha a próba tényleg minden modult ad. Ha a csomagban nincs online foglalás,
  a próbázó Foglalások füle ezt kimondja, és a „Megrendelem” gombra mutat.
- Régi (HTML-másolat) tervből próba nem indítható: az ilyen terv lapja nem kínál próbát.
- Számla nem készül, előfizetés nem születik, terhelés nincs. Egy szállás (lead) **egyszer** próbázhat:
  aki már próbázott vagy vásárolt, annak a lapja nem kínál új próbát.
- Ha a lead korábban kedvezményes ajánlatot kapott (megkeresés, eszkaláció), az a próba indulásakor
  lejár: a próba a kedvezmény HELYETT választható. Helyette a próba saját kupont ad az első fizetésre.

A próba hosszát **országonként** állítod: az ország **„Kiküldés”** fülén, a **„9. Ingyenes próba”** kártyán
(alapból 60 nap = 2 hónap, 1–90). A levél, a terv lapja és a próba vége ezt a számot használja; a már futó
próbák vége nem változik. Az Árazás fül „A próba hossza” mezője csak tartalék annak, akinek az országa nincs a
listában. A kupon százalékát (alapból 25%) az Árazás súgója írja le.

## Hol látod a próbát a konzolon

- **Lead-lista**: a próbázó lead neve alatt „próbázik · még N nap” jelvény áll (a 4. naptól, ha még
  nem lépett be, mellette piros „nem lépett be · {n}. nap”), és a cím alatti
  szűrő-sor **„Próbázik”** gombja csak a próbázókat mutatja (részletek a Lead-lista súgójában).
- **A lead lapja**: a munkamenet-sáv alatt az ügyfél-kártya mutatja a hátralévő napokat, az élő
  oldalt, a próba-űrlap kapcsolattartóját és az élő oldalra érkezett foglalásokat (részletek a
  Lead-lap súgójában).
- **Értesítés**: új próba indulásakor levél és SMS jön a Beállítások „Üzemi riasztások” címzettjeinek.
- **Riport → „Tölcsér”**: a **„Kipróbálja-e?”** kártya (próba / kiküldött, cél 5%) a
  **„Megrendeli-e?”** mellett — ugyanarra a nevezőre mér, hogy a két út egymás mellett olvasható
  legyen. A **„Bontás”** táblában a **„Próba”**, a **„Kohorsz”** táblában a **„Próba 14 n.”** oszlop.
  Egy próba akkor számít, ha az oldala tényleg elindult (a félbemaradt indítás nem).
- **Riport → „Viselkedés” → Ajánlat**: a **„Próba”** szűrő a próbához nyúló látogatásokat mutatja,
  a lépcső **„Próba”** ága pedig azt, meddig jutottak: **„Próba-űrlap”** → **„Próba-űrlap elküldve”**
  → **„Próba indult”**.
- **A lead Tevékenység-lapja**: a próba lépései saját sorokként, a látogatás idővonalán:
  **„Megnyomta az ingyenes próba gombját”**, **„Hibás adat a próba-űrlapon”**,
  **„Elküldte a próba-űrlapot”**, **„Bezárta a próba-űrlapot”**, piros sorként
  **„A próba indítása nem sikerült”**, és kiemelve **„ELINDÍTOTTA AZ INGYENES PRÓBÁT”**. Ez az utolsó
  sor csak akkor jelenik meg, ha a próba ténylegesen elindult.

## Ha a próbázó nem lép be — emlékeztetők és eszkaláció

Amíg a próbázó nem állít be jelszót (nem lép be), a rendszer magától próbálkozik — neked nincs teendőd,
a lead-lapon látod, mi ment ki:

- **Indulás:** a belépő levél mellé SMS a jelszó-linkkel.
- **2., 4., 6., 8. nap:** e-mail és SMS „Még nem lépett be” — minden üzenetben új, egyszer használható
  link. Hétvége után csak a legkésőbbi esedékes megy, a kimaradt nem.
- **4. nap — piros jelzés:** a lead-listán piros „nem lépett be · {n}. nap” jelvény, a lead-lapon a
  próba-kártya piros („Nem lépett be — {n}. nap”), az Irányítópulton piros sor („N próbázó nem lépett
  be”). Ez csak jelzés, üzenet nem megy vele.
- **5. nap — MMS az élő oldal képével:** az oldaluk nyitóképe telefon-méretben, alul „EZ MÁR AZ ÖN
  HONLAPJA” és a webcím; utána SMS a jelszó-linkkel (csak miután az MMS kiment).
- **7. nap — személyes levél:** „Segíthetek a belépésben? – <szállás>” tárgyú levél egy helyi nevű
  ügyfélsegítő nevében (magyarul „Kiss Eszter · Citoviso”), friss linkkel és a felhasználónévvel.
  Telefonos segítséget nem ajánl: arra kéri, írja meg válaszként, hol akadt el.
- **10. nap — „Elakadt”:** a Riport Próba fülén „Elakadt: nem lépett be” — külön kategória a
  „Hol szakad meg a próba?” panelen.

Az üzenetek hétköznap 9 és 16 óra között mennek; ami hétvégére esik, hétfőn. Mindegyik egyszer. Ha a
leadet a Válaszok panelen **„Elutasító / nem érintett — ne keressük”** jellel jelölted, semmilyen üzenetet
nem kap tőlünk: se emlékeztetőt, se MMS-t, se személyes levelet, se lejárat előtti levelet (a lead-lapon
„kimaradt: ne keressük (contact_block)” áll mellettük); a piros jelzés ettől még megjelenik. Egyetlen kivétel: a próba indulásakor a
belépő adatai (azt ő maga kérte az űrlappal). A törlés előtti levelet sem kapja meg; az adatai ettől
még a 90 nap leteltével törlődnek.

## A próba vége előtt: T−3 és T−1 értesítés

A próba vége előtt 3 nappal és 1 nappal a próbázó **e-mailt és SMS-t** kap a folytatás linkjével.
Mindkettő csak **hétköznap 8 és 16 óra között** megy ki (az óránkénti ütemezés viszi; ugyanez az ablak, mint a
megkereséseké).

- Ha a lépcső hétvégére esne, **előző pénteken** megy ki — utána már késő lenne.
- Ha a két lépcső ugyanarra a napra esne, csak a T−1 megy ki.
- A cím a valódi hátralévő napokat mondja (egy hétfői lejárat pénteki levele „3 nap múlva” lejáratot
  ír, nem „holnapot”).
- Minden értesítés legfeljebb egyszer megy ki, és a próbázó kezelőfelületének üzenetei között is
  megjelenik.

## A próba vége: legfeljebb egy órán belül szünetel

Az **óránkénti** futás a lejárt próbát **szünetelteti**: az oldal a látogatónak egy udvarias
lapot ad (a szállás neve, települése, elérhetőségei), a csak a próbában kapott modulok kikapcsolnak.
**Nem terhelünk semmit**, a próbázó kezelőfelülete és minden adata megmarad. A próba lejárta után
az oldal így legfeljebb kb. egy óráig él még.

## A lejárati levél

A szüneteltetés után a próbázó **egy e-mailt** kap „Lejárt az ingyenes próba – <szállás neve>”
tárggyal: a honlap szünetel, díjat nem számítunk fel, az adatai a törlés napjáig megmaradnak, és a
„Megrendelem” gombbal azonnal folytathatja. (A levelet egy kapcsoló indítja — `TRIAL_LAPSE_NOTICE_LIVE`;
amíg ki van kapcsolva, a futás csak naplózza, kinek menne, és nem küld.)

- Csak **hétköznap 8 és 16 óra között** megy ki, a lezárás utáni első ilyen órában (egy hétvégi
  lejárat levele hétfőn megy).
- Legfeljebb egyszer megy ki, és a próbázó kezelőfelületének üzenetei között is megjelenik.
- **Nem kapja meg:** a „ne keressük” jelölésű próbázó, a saját [TESZT] próbáink, és az a próba,
  amelyik 4 napnál régebben zárult le — annak a törlés előtti levél szól.
- A konzol próba-lépcsőjén ez a levél nem külön sor: hogy kiment-e, a próbázó kezelőfelületének
  üzenetei között látszik.

## Folytatás = fizetés

A próbázó a kezelőfelületén a „Megrendelem” (lejárt próbánál „Megrendelem — fizetés”) gombbal, vagy
a levél gombjával a `/p/<token>/folytatas` címre jut: a megszokott rendelő panel a próba kuponjával.
Ez ugyanaz az első fizetés, mint egy rendelésnél:

- a fizetés után az oldal azonnal újra él, a választott csomag modulja megmarad, a csak kipróbált
  modulok kikapcsolnak;
- ekkor születik az előfizetés, és a **fordulónap a fizetés napja** (nem a próba indulása);
- a próba kuponja egyszer, ezen a fizetésen ég el; mellé üdvözlő kupon nem jár.

A folytatás linkje csak folytatható próbára működik; mindenki mást (már fizetett, idegen lead) a terv
sima lapjára visz vissza.

## 90 napos megőrzés és törlés

A lejárt, nem folytatott próba adatai a **próba utolsó napjától számított 90 napig** maradnak meg
(ÁSZF 1.4) — ugyanaddig, ameddig a próba kuponja érvényes. A törlés előtt 7 nappal a próbázó
figyelmeztető levelet kap (hétvégére eső levél előző pénteken; ha a levél késve megy, a törlés is
későbbre tolódik, sosem rövidül). Kivétel a **„ne keressük”** jelű lead: ő ezt a levelet sem kapja meg
(a lead-lapon „kimaradt: ne keressük (contact_block)”), az adatai a 90 nap leteltével levél nélkül törlődnek.

⚠️ **Ma még semmi nem törlődik magától.** A figyelmeztető levél szövege jóváhagyásra vár, addig a
levél és a törlés is csak **szárazon** fut (naplóz, nem küld, nem töröl) — és elküldött figyelmeztetés
nélkül a törlés amúgy sem indul (a „ne keressük” jelű leadnél kivételesen igen).

**Kézi futtatás** (a szerveren, a projekt mappájában):

- `npx tsx scripts/free-trial-purge.mts` — szárazon kiírja, mi törlődne, mi vár még (nincs elküldött
  figyelmeztetés, vagy még nem telt el 7 nap), és mit **tagad meg**.
- `npx tsx scripts/free-trial-purge.mts --go` — ténylegesen töröl; `--trial <azonosító>` egy próbára
  szűkít. A `--go` sem töröl olyat, amelynek a figyelmeztetése nem ment ki legalább 7 nappal korábban.

**Mi törlődik:** a próbázó oldala, fotói, fiókja, üzenetei és minden hozzá tartozó beállítás. **Mi marad
meg:** a próba nyilvántartása (név, e-mail, telefon, az ÁSZF-elfogadás bizonyítéka) — ez akadályozza
meg, hogy ugyanaz a szállás újra próbázzon. A lead visszakerül **minősített** állapotba, tehát újra
megkereshető, de új ingyenes próbát nem indíthat.

⛔ **Megtagadott törlés:** ha a próbához bármilyen fizetés-nyom tartozik (előfizetés, mentett kártya,
domain, fizetés a rendelésein), a rendszer nem töröl, a napi futás hibával zár, és levelet kapsz.
Ilyenkor kézzel kell megnézni, mi történt — valószínűleg a próbázó közben fizetett.

## Riasztások — ha egy próba elakad

A be nem lépő próbázó NEM ide tartozik: az ő esetét a piros jelzés és az eszkaláció kezeli (lásd fent,
„Ha a próbázó nem lép be”), levél vagy SMS neked róla nem megy — az Irányítópult piros sora mutatja.

Óránként egy őr átnézi a próbákat, és ha valami elakadt, **riasztást küld** a **„Fiók”** lap üzemi
riasztás-címzettjeinek (e-mail és SMS; lásd a Fiók súgóját). Esetenként **egyszer** szól; ha egyszerre
több próba akad el ugyanúgy, egy levélben sorolja fel őket. A levél tárgya „Citoviso: ingyenes próba —”
kezdetű, a teszt-környezetből jövőé elején `[TESZT]` áll. Minden próbánál ott a lead konzol-linkje, a
pontos hiba (**„Mi a baj”**) és a konkrét teendő (**„Teendő”**).

Az öt eset, a levél tárgyában szereplő szöveggel:

1. **„a lejárt próba nem szünetelt (a napi lejáratás nem futott)”** — a próba vége után 26 órával
   az oldal még ingyen él. Valószínűleg az óránkénti és a reggel 7 órás futás is leállt. Teendő: a
   két időzítő (`citoviso-offer-followup.timer`, `citoviso-billing.timer`) állapotának ellenőrzése, majd a levélben megadott paranccsal a pótlás az adott tenantra (többször
   is futtatható, nem okoz kárt).
2. **„a lejárat előtti figyelmeztetés nem ment ki”** — egy T−3/T−1 (vagy a lejárati, vagy a törlés előtti) értesítés
   elbukott, vagy a küldése félbeszakadt. A rendszer ezt **nem küldi újra** (nehogy kétszer menjen ki).
   Teendő: a levél **„Mi a baj”** sora megmondja, melyik lépcső és melyik csatorna (e-mail vagy SMS)
   bukott el, és miért. Ha az áll benne, hogy „a küldés közben leállt”, nem tudni, kiment-e — ilyenkor is úgy kezeld,
   mintha nem ment volna ki. Keresd meg a próbázót (az elérhetősége a lead lapján van), szólj neki a
   próba végéről, és küldd el neki a levélben szereplő folytatás-linket.
3. **„a próba elindult, de az oldala nem él”** — 30 perc után sincs élő oldal. Ha a tenant sem jött
   létre, keresd meg a próbázót, és kérd meg, hogy a terv lapján küldje el újra a próba-űrlapot — a
   rendszer a félbemaradt indítást folytatja; ha a tenant megvan, de az oldal
   nem él, fejlesztői beavatkozás kell (a levél megmondja, mit keress a szervernaplóban).
4. **„kifizetett folytatás, de nincs számla / előfizetés”** — a próbázó 30 percnél régebben fizetett,
   de nem készült számla, nem született előfizetés, vagy a próba nem váltott át. **A pénz bent van, a
   vevő nem kapta meg, amit vett** — ezt kezeld elsőként. Számla-hiánynál a levélben megadott újraküldő
   parancs; előfizetés-hiánynál fejlesztői beavatkozás, a fizetés azonosítójával.
5. **„a próbázó nem kapta meg a belépő-levelet”** — 15 perc után sincs belépő-levél, tehát nem tud
   belépni. Ha a fiókja megvan, a bejelentkező oldal **„Elfelejtett jelszó?”** útján új belépő-link
   kérhető az e-mail-címére; ha fiók sincs, fejlesztői beavatkozás kell.

**Ha a próba el sem indul** (például régi, HTML-másolat tervnél, vagy ha az oldal elkészítése közben hiba
történik), a rendszer azonnal visszavonja a félkész indítást: nem marad ott tenant, próba-sor vagy oldal, a
lead a lapján újra elindíthatja a próbát, és a lapja nem írja, hogy „Ez az oldal már az Öné”. Erről a
**„Fiók”** lap riasztási e-mail-címére azonnal levél megy, tárgya: „Citoviso: a próba NEM indult el”
(utána a szállás neve). Teendő: nézd meg a lead tervét — régi HTML-tervnél új terv kell —, és ha kell,
keresd meg a leadet.

Ha nincs beállítva riasztás-címzett, vagy egyik csatorna sem ment ki, a rendszer a riasztást **nem**
jelöli elküldöttnek, és a következő órában újra próbálja.

## Visszamenőleges próba-levél a már megkeresett leadeknek (kampány)

Akik a próba előtt kaptak hideg megkeresést, EGYSZER kapnak egy „14 napig ingyen, élesben” levelet (a
csak-mobilosok ékezet nélküli SMS-t), a saját tervük linkjével. A kampányt parancssorból futtatod a szerveren —
konzol-gomb nincs hozzá, és a nagy élesítés UTÁN, a tulaj külön „mehet”-jével indul.

1. **Nézd meg, kiket érne el (semmi nem megy ki):** `npx tsx scripts/trial-campaign.mts`. Kiírja a megkeresett
   leadek számát, a kimaradókat okonként (leiratkozott, vásárolt, próbázik, rendelési szándék, teszt, archivált,
   operátori kizárás, már megkapta, nincs csatorna, ugyanaz a cím másik leadnél), és a célcsoportot levél/SMS
   bontásban, mintával. A `--kapuk` kapcsolóval minden célpont szövegét átfuttatja a jogi kapun is (szárazon).
2. **Zárd ki, akivel kézzel beszélsz:** `npx tsx scripts/trial-campaign.mts --kizar <prospect- vagy lead-azonosító> --ok "kézi beszélgetés"`.
   A kizárás tartós (a következő futás is kihagyja), az oka megmarad. Aki csak elutasító választ írt, az NEM
   leiratkozás — ő megkapja a levelet.
3. **Küldés:** `npx tsx scripts/trial-campaign.mts --go`. Csak hétköznap 9 és 16 óra között megy, egyesével:
   a levelek között 20 mp, az SMS-ek között legalább 90 mp (a modem tempója). 16 órakor megáll; másnap
   ugyanaz a parancs onnan folytatja, ahol abbahagyta. A napló a `tmp/trial-campaign.log` fájlba is íródik.
   Óvatos indításhoz: `--limit 5`.

Egy lead és egy cím (e-mail vagy telefonszám) **egyszer** kap kampány-üzenetet — ezt az adatbázis kényszeríti,
mert a levél lábléce ígéri: „Erről a próbáról több levelet nem küldünk”. Akinek kiment, annak utána az
eszkalációs emlékeztető sem megy. Kivétel: ha egyik linket sem nyitotta meg, 14 nappal később egyszer
megkapja a nem-nyitó utánkövető levelet (lásd a Riport cikk „Honnan nyitották” részét). Ha egy küldés elbukik, nem számít kiküldöttnek: a következő futás újra próbálja.

A levél „Ha nem érdekli: mi tartja vissza?” gombjai egy kérdőlapot nyitnak (előre kijelölt válasszal); a válasz
csak a lap „Elküldöm” gombjával rögzül, és a Riport megállt-okai között jelenik meg, mint a többi kimondott ok.
