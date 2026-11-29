## ADR-0514 — HR tölcsér: a lánc nem akad el (a jegyzet követi az ítéletet, a kimerült újrapróbának van következő útja, időkorlát a kontakt-tömegesen, a feladott tétel visszajön, a honlap-kapu Brave nélkül is halad)

- **Dátum:** 2026-11-29
- **Státusz:** elfogadva (tulaj „Igen” a javaslatcsomagra a koordinátoron át, `cit9b4690e3`; brief `~/rc-briefs/hr-tolcser-javitas-20261129.md`)
- **Kiegészíti:** ADR-0499 (a várakozó sor a lapra jut vagy okkal félreáll), ADR-0500 ⑤ (bukás utáni újrapróba), ADR-0501, ADR-0506
- **Érinti:** `src/generator/chainSupply.ts` (`retryPlanFor`, `retryFailedPlan`, `retryFailedQueue`, `townHeroFor`), `src/generator/mockRefresh.ts` (`regateStaleQueue` jegyzet, településkép-újraválasztás), `src/outreach/mockPhotoGate.ts` (`TOWN_HERO_FALLBACK`, `MOCK_OWN_PHOTOS_OK_SQL`), `scripts/chain-supply-check.mts`, `scripts/approval-chain-e2e.mts`; lánc (`~/rc-briefs/uj-lanc-hr/tolcser/`, átállás `atallas-tolcser.sh`): `kontakt/tomeges.sh`, `tried.py`, `replan.py`, `lanc.sh`, `honlapcheck/{kor.sh,hc-cand.sql,web_check.py}`, mérő: `tolcser/meres-tolcser.py`

### Mért helyzet (éles, csak olvasva, 2026-11-29 09:00–10:20)
A tulaj szerint „tegnap este óta 20 darab plusz horvát jóváhagyandó lead jött”. A diagnózis (`cit9d514f15`) négy dugót nevezett meg; mindegyiket megmértem:

1. **„33 sor órákig a gépi kapura vár”:** a 33 HR sorból 32 mindkét terve átment a jelenlegi fájlon, a fő terv approved, vagyis **a tulaj lapján voltak**. A jegyzet nem követte az ítéletet. A kapu nem volt szűk: tüzelésenként a sor végéig ért (`left: 0`).
2. **„29 sor az új fő tervre vár” (46–61 óra):** az új fő és 2. terv 11-27/28-án elkészült. Az átnéző azonban három egymás utáni körben átmeneti hibán bukott (konzol-kiesés, a letöltő nem kapott manifestet). A `tried.py` ezután a párt **végleg** feladta. A sor a régi, elutasított mockra mutatott, és senki nem nézett rá újra. Ugyanez a letöltés 11-29-én hibátlanul lefut. Összesen 52 ilyen pár volt (HR 29, HU 23).
3. **Kimerült render-kapu, 22 HR sor (összesen 96):** 18-nál a Parallax nyitóképe bukott:
   - 9 sor: „nem való nyitóképnek” két képcsere után, pedig a leadnek 8–21 saját képe van;
   - 5 sor: „kevés saját kép marad”;
   - 5 sor: a „kiemelt sor halvány” lelet egyszer sem próbálódott. A kiemelés-váltás csak akkor futott, ha MINDEN lelet javítható volt, és a halvány kiemelés mindig nyitókép-lelettel együtt jött.

   A már kimerült sort a lépés soha többé nem vette elő.
4. **Kontakt-tömeges:** a 06:30-as futás 60/66-nál 3+ órát állt. Ok: a terhelés-fék a swap < 90 %-ra várt (93 % volt), miközben 13 G RAM volt szabad. A swap tétlen sessionök lapjait tartja, és nem ürül. Időkorlát nem volt, és amíg egy futás él, minden későbbi cron-kör a zárnál kilép. Ugyanez korábban is megtörtént: 11-26-án 21 óra, 11-27-én 30 óra.
5. **Saját-honlap ítélet:**
   - Minden Brave-kulcs 402-t ad, ezért NINCS-ítélet nem születik: a böngészős réteg NINCS-e GYANUS lesz, a fő terv pedig NINCS-et kér.
   - Minden második kör 6 lead után leállt („all engines cooling down”), a másik ~100-at járt be.
   - 257 HR e-mailes no_site lead ítélet nélkül várt a mobilos leadek mögött.

### Döntés
1. **A jegyzet követi az ítéletet** (`regateStaleQueue`). Ha egy várakozó sor átment a lap teljes próbáján, a jegyzete `JÓVÁHAGYÁSRA VÁR` lesz. A lap próbája: a fő terv approved, a minőségi kolléga nem fogta meg, mindkét terv a jelenlegi fájlon pass. Ha egy félretett sor mindkét terve átment, ugyanez a jegyzet jár neki.
2. **A kimerült újrapróbának van következő útja** (`retryPlanFor`):
   - **(a)** A képlelet és a javítható halvány kiemelés EGY renderben javul: a hibás képek kikerülnek, és a kiemelés átvált. A kiemelés-váltás egyszer jár, a képes próbáktól függetlenül.
   - **(b)** Ha a képes próbák (és a 2. tervnél a másik sablon) elfogytak, de a NYITÓKÉP bukik, a település jóváhagyott képe nyitja a lapot (`town` lépés, tervenként egyszer, a leadenkénti korlát után is). A saját képek a lapon maradnak, a településkép jelölést kap (`townPhoto.fallback = "own-hero"`). Ha a minimumnál kevesebb saját kép marad, a lead mért képszáma ez lesz, és a lap a <N-ág településképes lapja.
   - **(c)** A fotószabály ezt a lapot átengedi, ha a választó bélyege mai, és az ország kapcsolója nyitva van (`dispatch_photo_mode = own_town`). Jelölés nélkül marad a Zsejka-szabály: ≥5 saját kép mellett nincs településkép. A frissítés újraválasztáskor megtartja a jelölést, és a bukott saját képet nem teszi vissza nyitóképnek.
   - **(d)** A már kimerült sor is visszakerül a lépcsőre. Csak akkor mozdul, ha a lépcső új utat talál; ha nem, érintetlen marad (nem íródik át, nem pörög).
3. **A kontakt-tömeges nem lóghat** (`tomeges.sh`):
   - Egy lead legfeljebb `ITEM_SEC` (300) másodpercig futhat. A haladás jele: `<id8>.json` vagy egy „!!” sor. Ha nincs, a darab folyamatcsoportja leáll, és a lead strike-ot kap. 2 strike után okkal félreáll (`out/tomeges-felre.txt`).
   - Egy futás legfeljebb `RUN_MAX` (3000) másodpercig tart, a kemény leállítás +900 s-nál jön. A következő kör folytatja a sort.
   - A fék terhelésre és szabad memóriára vár. A tele swap önmagában nem állít meg semmit.
   - Ismétlődő akadás (6 órán belül 3) → riasztás.
4. **A feladás nem végleges** (`tried.py --release`, `lanc.sh` 0t):
   - Ha egy tétel 3 egymás utáni átmeneti hiba miatt kiesett, 6 óra pihenő után visszajön, legfeljebb 3-szor. Utána végleg kiesik („végleg feladva”), és erre riasztás megy.
   - Ha egy újratervezett sor új párja átnézés nélkül maradt, egyszer visszamegy az átnézőhöz (`replan.py`).
5. **A honlap-kapu Brave nélkül is halad:**
   - Az e-mailes lead áll elöl.
   - Tiltott keresőnél a kör vár (`BLOCK_WAIT` 960 s), és folytatja a határidőig (`WEB_RUN_MAX` 6000 s), nem áll le 6 hiba után.
   - Ha egy lead 24 órán belül 2-szer keresési hibára fut, a kör végére kerül.
   - A Brave 402 hangos riasztás (12 óránként), és jelölés minden ítéleten (`ownSiteCheck.brave = "402"`).
   - A `kor.log` óránkénti ítéletszámot ír.

### Ami NEM oldódott meg (döntés kell)
Brave nélkül a böngészős réteg csak VAN-t dönthet. A NINCS-döntő v2/v3 a vak kapun 21,9 % téves NINCS-szel bukott (küszöb 3 %; `atallas-jegyzek.sh honlap`, `gate.txt`). A 23 téves NINCS közül ~10 „igazsága” maga is hibás: portál, önkormányzati lista, más cég vagy külföldi szálloda. A maradék ~13 valódi saját honlap a Startpage találatai közt sem szerepel, tehát ez **keresési lefedettség**, nem pontozási hiba. A no_site HR leadek így ítéletet kapnak, de GYANUS-ok maradnak, és mock nem készül nekik. Az outdated leadeket ez nem érinti. Fizetős kulcs TILOS. Ez a koordinátor és a tulaj döntése; ez az ADR nem lazítja a kaput.

### Mérve
**Előtte** (`meres-tolcser.py --hours 6`, 11-29 04:21–10:21, HR):

| mérőszám | érték |
|---|---|
| lapra jutott ajánlat az ablakban | 20 |
| ragadt most: kapu-kimerülés · új fő tervre vár >6 h · gépi kapura vár >6 h (nincs a lapon) | 22 · 29 · 0 |
| saját-honlap ítélet / óra (minden ország) | 56,7 |
| kontakt-tömeges akadás | 1 (72 óra alatt 3) |

**Döntés-lefedettség a mai 96 kimerült soron** (élesen olvasva; a lépcső döntése, nem a render eredménye):
- 26 sor településképes nyitóképet kap, 27 kép- és kiemelés-próbát, 4 másik sablont, 39 tartva marad;
- HR-en: 9 településkép, 10 kép/kiemelés, 1 sablon, 2 tartva.
- 52 beragadt újratervezett pár megy vissza az átnézőhöz (HR 29).

**Utána:** ugyanezzel a mérővel, 6 órával a lánc átállása (`atallas-tolcser.sh go`) és az app deployja után.

### Visszafordíthatóság
🔄
- A lánc: `atallas-tolcser.sh rollback <tgz>`.
- Az app:
  - a jegyzet-szabály egy ág;
  - a `town` lépés egy ág;
  - a fotószabály kiegészítése egy `or` ág (jelölés nélkül a régi szabály);
  - a kimerült sorok bevonása egy feltétel.
- Migráció nincs.

### ⑥ Bővítés — a kontaktkereső kiválasztása (koordinátor `cit9b4690e3`, 11-29; mérte `cit8da8c4f6` élesen)
**Mért helyzet:**
- 1831 HU lead áll kész, jóváhagyott mockkal „TARTVA: e-mail-cím nélkül nem küldünk” sorban. 1820-nak van mobilja, a kontaktkereső kiválasztása pedig az MMS-korszakból maradt `and not mobileSql(…)` miatt kihagyta őket.
- A done-jel örök volt (28 964 id). Az 1831-ből 1101 rajta van, és a 11-29-én idegen postafiók-címtől megtisztított 207 lead soha nem kerülne újra sorra.

**Döntés** (`kontakt/valaszt.mjs`, a `tomeges.sh` és a `futtato.sh` közös kiválasztása):
- A feltétel az, hogy nincs e-mail: `raw.email` és `raw.otherEmails` (a lap predikátuma). A mobil nem zár ki.
- A sorrend:
  1. az e-mail nélkül TARTVA-n álló, kész mockos leadek;
  2. a felderítő új leadjei;
  3. no_site;
  4. outdated (ez most az első körbe kerül).
- A done-jel lejár. A lead újra sorra kerül, ha nincs e-mailje és:
  - a done óta adatszerkesztés történt rajta (`lead_activity` data.edit, done-at + 3 óra után);
  - az országának új kontaktforrása jött (a lexikon `chainKontaktDirectories`, `…PortalAdapters`, `…SearchEngines`, `…ContactPaths` kulcsainak lenyomata, első észlelése: `out/forras-stamp.tsv`);
  - vagy 30 napnál régebbi a jel.
- A done-at a `out/done-at.tsv` fájlban él. A korábbi jeleket a `go` egyszer visszatölti a futás-mappák `<id8>.json` fájljaiból: 24 535 id, a maradék alapdátumot kap.

**Mérve:**
- Próba élő adatokon: 22 541 jelölt (TARTVA-mockos 1813 · no_site 19 181 · outdated 1547). Az első sor: 3652 új lead (eddig a mobil miatt kimaradt) és 160 szerkesztés miatt visszakerült.
- Egy új HR-forrás lenyomata a HR done-leadeket újra sorba teszi.

**Vak mérés** (40 véletlen TARTVA-mockos lead, mind HU — a TARTVA-sor csak HU —, 36 no_site + 4 outdated, 26 a done-listán; száraz futás, írás nélkül):
- **2 megbízható e-mail (5 %), 0 téves**: a saját honlapról, a név egyezik.
- 9 kétes = nincs e-mail, nem íródik. Közülük legalább 4 nyilvánvalóan rossz lett volna: portál- és aggregátor-cím (bluepillow, freecancellations) vagy önkormányzati lap.
- 29 esetben nincs találat.

Az 1831 sorra vetítve várhatóan ~90 lead kap e-mailt. A minta kicsi, a tartomány széles.

### ⑦ Bővítés — a render-kapu kapacitása (koordinátor `cit9b4690e3`, 11-29 17:4x)
**Mért helyzet** (élesen, csak olvasva, 11-29 11:55–17:55):
- A kapu 81,5 tervet ítél óránként. A 44 futásból 33 „cut”-tal ér véget, a kapu sora ~490 terven áll.
- Óránként 1,8 HR-ajánlat jut a lapra. 35 HR-pár vár >6 órája a gépi kapura: a fő terv átment, a 2. tervnek nincs ítélete.
- Az ok az 51e99895 (`textoff1` bélyeg): a mock-frissítés futásonként 18–31 tervet renderel újra, a kapu közben 8–14-et ítél. A régi mock újragenerálása a fékre (`gateWorkBacklog` > 30) már szünetel, a bélyeg-frissítés viszont nem.
- A szűk keresztmetszet egy csak olvasó éles profilban (az audit ugyanaz, mint a `renderGateFor`-ban, ítélet tárolása nélkül, 17 terv):
  - egyesével 32 mp/terv, 6 párhuzamosan 12 mp/terv, 8 párhuzamosan szintén 12 mp/terv → a gép 6 auditnál telítődik (8 mag, 18 GB szabad, load 13);
  - a Node fő szála a profil 75%-ában tétlen (130/173 mp), a munka a natív szálakon és a Chromiumban fut;
  - élesen a kapu 4 párhuzamossal fut (a telepített kód `magok/2`; a `magok − 2` = 6 a 85cf8a35-ben a mainen van, élesítésre vár), és ~31 mp/terv-et ér el;
  - a fix 60 mp-es „hely” mellett a futás végén indított audit (terhelt gépen 60–130 mp) a határidőn eldobódik, a CPU-ja elveszik.

**Döntés:**
1. **Frissítés-fék** (`outreach-dispatch` → `gateBacklogOver`, `refreshStaleQueue({ pageOnly })`). Ha a kapu SAJÁT sora (a kapu-lépés sorainak terve — fő + 2. terv — a jelenlegi fájlra adott ítélet nélkül) > 30, a frissítés csak a lap ajánlatait viszi: a régi passzos sorokat (`OFFER_PROGRESS` ≥ 1) és a település-újraválasztással jelölteket (`TOWN_PICK_STALE`, `regenerate-country`).
   - Nem a `gateWorkBacklog` a mérce, mert az a frissítés munkáját is számolja: az arra fékező frissítés sosem ürítené ki.
   - Napló: `mock-frissítés: szünetel — …`.
2. **Sorrend** (`PAGE_FIRST_ORDER`, a kapu és a frissítés használja): előbb a szint (2 = lapon volt, 1 = félkész, 0 = többi; a frissítésben a jelölt sor 2-es), azon belül az országok felváltva, majd a jelenlegi verziós passz, végül a sor-kor.
   - A `FAIR_ORDER` (előbb az ország, azon belül a szint) a többi lépésben marad.
3. **Keret:**
   - az új audit helye a futás mért átlag-auditja (60–150 mp), nem fix 60 mp;
   - a kapu a futás végéig kap keretet (`REGATE_TAIL_MS` 60 → 30 mp; a kemény határidő keret + 15 mp, a futás ~105 mp-cel a `TimeoutStartSec=600` előtt ér véget);
   - a lépés kiírja az átlag-auditot (`auditS`);
   - a párhuzamosság a 85cf8a35 `magok − 2`-je (6): a mérés szerint a 8 már nem gyorsít.

**Külön jelezve** (nem ennek a csomagnak a dolga): 3 óra alatt 88 bukás egyetlen leletből jön, „a helyi kép elbukik a településkép-szabályon (egyetlen (feliratos) épület homlokzata)”. Ez a 11-29-i településkép-szabály, a profil 17 második terve mind ezen bukott. Ezeket a lánc újrapróbája viszi.

**Mérő:** `tolcser/meres-tolcser.py` ⑤ kapu-ürítés/óra (élő napló), lapra jutott HR/óra. Előtte: 81,5 terv/óra, HR 1,8/óra.
