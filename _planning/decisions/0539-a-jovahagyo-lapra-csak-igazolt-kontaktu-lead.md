## ADR-0539 — A jóváhagyó lapra csak igazolt kontaktú lead kerül (pozitív bizonyíték a tiltólisták helyett)

- **Dátum:** 2026-12-02
- **Státusz:** elfogadva. A koordinátor (`cit96bd8170`) kérte a tulaj irányváltása nyomán („betelt a jelzésenkénti foltozással”); végrehajtó SUB: `cit74042cf5`.
- **Kiegészíti:** ADR-0535 és ADR-0536. Ezek tiltószabályai második védvonalként maradnak.
- **Érinti:**
  - új: `src/scraper/contactEvidence.ts`, `scripts/contact-evidence-run.mts`, `deploy/systemd/citoviso-contact-evidence.{service,timer}`, `scripts/contact-evidence-check.mts`, `src/scraper/mailboxTownMismatch.ts`;
  - módosul: `src/console/approvalQueue.ts`, `src/scraper/qualify.ts` (az `isPortalHost` exportja), `deploy/systemd/targets.json`, `hooks/pre-commit`, `src/scraper/foreignMailbox.ts`, `src/countryLexicon/{hu,hr}.json` (`landscapeWords`, `commonPlaceWords`).

### A jelzés
A 12-02-i minőségi jelzések mind olyan címek voltak, amelyekre egyetlen tiltószabály sem számított:
- Kocsér ← jegyzo@kocser.hu
- Igar ← igarphiv@gmail.com
- Nemesbük ← nemesbuk8371@gmail.com
- Várvölgy ← varvolgy@t-online.hu
- Ecséd ← ecsed.ph@gmail.com
- Klára Vendégház (Somlóvásárhely) ← klaravendeghazkisleta@gmail.com, egy kislétai névrokoné

Mérés élesen: a lapra váró sorok kontaktjának 73%-át kurátor írta be, és a lead nem rögzíti, honnan.

### Döntés
1. **A lapra csak bizonyítottan ehhez a szálláshoz, ezen a helyen tartozó cím kerül** (`listPendingApprovals` → `hasContactEvidence`). Legalább egy bizonyíték kell a következők közül:
   - **① saját honlap vagy Maps-kártya:**
     - a cím a szállás saját honlapjának nyitó- vagy kapcsolat-oldalán áll; a honlap csak akkor számít a szállásénak, ha a települést nevezi meg, vagy a szállás nevét egy szállásszóval együtt;
     - a cím domainje a honlapé;
     - a domain a szállás nevét és egy szállásszót visel (hederapartman.hu);
     - a kontakt-napló a Maps-kártyán látta;
   - **② ugyanannak a szállásnak a portál-adatlapja:** az adatlap a szállás nevét viseli, és a települése vagy ≤ 1 km-es pontja egyezik a leadével; adatlistánál az oldal a szállást és a települést is megnevezi;
   - **③ a nevét viselő cím, és a forrás ugyanerre a településre mutat:**
     - a szállás saját honlapja megnevezi a szállást és a települést is (a cím ott képként vagy űrlap mögött állhat);
     - vagy a pontos címre keresve talált oldal mutatja a címet és megnevezi a települést.
2. **Kontakt nem igazolt:** az a lead, amelyre nincs bizonyíték, nem kerül a lapra. Ide tartozik a forrásnyom nélküli kurátori beírás, a csak névegyezés és a más település szállásáé.
   - A `citoviso-contact-evidence.timer` (20 percenként, élesen) újraolvassa a forrásokat.
   - A talált bizonyíték a leadre kerül: `raw.contactEvidence` + `lead_provenance` „contact_evidence”. Ezzel a lead magától felkerül a lapra.
   - A sikertelen próba helye a `raw.contactEvidenceTried`; 24 óra múlva jön újra sorra.
   - A webes keresésből címenként egy próba jár, körönként legfeljebb 4, mert a Brave-keret közös.
3. **Harmadik fél oldala nem igazolhat olyan címet, amely a település nevét viseli, a szállásét nem** (`townNotLodgingMailbox`): az a hivatalé vagy a turisztikai ponté. Ilyen címet csak a szállás saját honlapja igazolhat (a 14:xx-es Paks-eset). Ez általános feltétel, nem szólista.
4. **A bizonyíték a címhez kötött:** a megváltozott e-mailhez új bizonyíték kell.
5. **A tiltószabályok maradnak** (ADR-0535/0536, `foreignMailboxReason`). Bekerült egy újabb tiltószabály is, második védvonalként: a cím egy másik település nevét viseli egy szállásszó mellett, a lead helyétől 35 km-en túl (`mailboxTownMismatch.ts`, a Klára-eset).
   - Hamis találatok ellen:
     - kell mellette szállásszó;
     - legalább 5 betűs név;
     - nem tájnév és nem közszó (`landscapeWords`, `commonPlaceWords`);
     - nem a lead összetett településnevének része.
   - Mért élesen: 25 lead, ebből 2 a lapon, 6 már kiment.

### Mérés élesen (2026-12-02, csak olvasva; a sorok a jóváhagyó lap láncában vártak; a lap többi szűrője előtt)
| ország | „JÓVÁHAGYÁSRA VÁR” sorok | igazolt (marad) | nem igazolt (kiesik) |
|---|---|---|---|
| HU | 512 | 193 | 319 |
| HR | 188 | 75 | 113 |

- Webes keresés nélkül mérve. Egy 40-es mintán a keresés a kiesők 40%-át igazolta; az időzítő ezt fokozatosan pótolja.
- A 12-02-i hat rossz címzett, a chevrolet@molnar.hu és az informaciospont.paks@gmail.com (Elnöki Szállás · Paks, a település információs pontja) mind kiesik.
- **Vak minta** (30 új, véletlen lap-lead, kereséssel): 22 marad, 8 kiesik.
  - A kiesőkből 2–3 valószínűleg jó (a szállás nevét viselő gmail, forrás nélkül): ez a hamis negatív, kb. 7–10%.
  - 2 helyesen kiesett rossz cím, 3 bizonytalan.

## Javítás 2026-12-02 este — a nem kiértékelt lead nem esik ki

Az első élesítés (9a09c88d) után a jóváhagyó lap élesen 0 leadet mutatott: a kapu minden leadet kizárt, amelyre még nem volt tárolt bizonyíték, és az éles DB-ben ilyen akkor szinte nem volt. A koordinátor visszagörgetett f396ea66-ra.

- A lap csak azt a leadet tartja vissza, amelynek a JELENLEGI címét a futtató már megnézte, és nem talált bizonyítékot (`contactUnproven`). A még nem nézett lead a lapon marad.
- A futtató minden köre a **backfill**-lel kezd: az összes még nem nézett lead, webes keresés nélkül, 8 párhuzamosan, időkerettel (`CONTACT_EVIDENCE_BACKFILL_SECS`, 600 s). A deploy GATE 6-ja indítja az időzítőt, így az első kör maga a backfill. Kézzel: `scripts/contact-evidence-run.mts --backfill`.
- Mérés élesen, csak olvasva, a valódi `listPendingApprovals()`-szal (helyi kód, SSH-híd az éles DB-hez read-only tranzakcióval, a mock-fájlok mtime-jával): f396ea66 = 180 (HU 120, HR 60); 9a09c88d = 0 (az éles hibát pontosan visszaadja); a javítás a deploy pillanatában = 180.
- **④ A szállás nevét viselő postafiók (koordinátor 2026-12-02, B-döntés szigorítással):** a tisztán pozitív kapu a backfill után a lap kétharmadát vitte volna (HU 120→43, HR 60→12), többnyire a tulajok saját, névviselő gmailjét, amelynek a weben nincs oldala. Ezért bizonyíték az is, ha a cím a szállás nevét viseli, és (a) ingyenes levelezőn van (gmail, freemail, citromail, t-online, net.hr …), vagy (b) maga a domain is a szállás nevét viseli, és egyetlen tiltószabály sem szól ellene (`foreignMailboxReason`: hivatal, turisztikai pont, másik település szállása, szerepcím). Szervezeti domain a név miatt nem elég (tavasbarlang@bfnp.hu, a nemzeti parké). Hálózat nélkül dől el, webes keresést nem költ (`namedMailboxEvidence`, `named_mailbox`).
- Mérés élesen, csak olvasva, a valódi `listPendingApprovals()`-szal: a deploy pillanatában 180 (HU 120, HR 60), a backfill után HU 82, HR 38. Az Apartmani Vekic (giuseppe.hvar1@) és az Estella Villa (villa.blanka.rogoznica@) kiesik.

## Szigorítás 2026-12-02 este — köznevek, két névszó, a levelező országa (NAMED_MAILBOX_RULE = 2)

A koordinátor kérésére (a minőségi kolléga mintái: mariasplace2@ → „Loyal Hidden Place”, villasweetdreams5@ → „Villa Sweet Holiday”, ljubica@freemail.hu → „Apartmani Ljubica”, Baćina):
- **Köznév nem lehet egyedüli egyező szó:** a nevek köznevei (`nameCommonWords`: place, sweet, holiday, sunny, garden, view … arany, csendes … more, sunce, plava … haus, sonne …) és típus/szoba-szavai (`nameTypeWords`: apartmanok, apartmani, lodge, suite, studio, bedroom, zimmer, sobe …) nem sajátos szavai a névnek. A csupa köznévből álló név akkor illeszkedik, ha a cím minden köznevét viseli, és legalább kettőt, vagy egyet a településsel; a portál szobatípus-utótagja („ - Two-Bedroom House”) nem számít.
- **A névviselő postafiókhoz két névszó kell, vagy egy a település nevével.** A név saját szállásszava beleszámít, ha a cím ismétli (pimpovendeghaz@ = „Pimpó Vendégház”); a csupasz keresztnév nem elég (ljubica@).
- **Egy ország ingyenes levelezője (freemail.hu, citromail.hu, net.hr, t-com.hr …) csak annak az országnak a szállásán bizonyíték;** a világszintűek (gmail, yahoo, hotmail) mindenhol.
- **A már elmentett névviselő bizonyíték újraértékelődik:** a bizonyíték viseli a szabály változatát (`rule`); a futtató backfill-köre a régebbi változattal mentetteket újra megítéli, és ami már nem áll meg, azt visszavonja (`raw - 'contactEvidence'`, `lead_provenance` „visszavonva”), a lead „kontakt nem igazolt” lesz.
- **Mérés élesen, csak olvasva (7437e3eb mellett, a backfill után):** 954 váró leadből a névviselő elfogadás 517 → 342. A teljes állományon az elmentett 336 régi névviselő bizonyítékból 131-et vonna vissza, 205 marad. A jóváhagyó lap valódi `listPendingApprovals()`-szal mért 180 leadjéből 37 esik ki: HU 120 → 96, HR 60 → 47.

## Kiegészítés 2026-12-02 este — utcanév mint név, apróhirdetési portálok

A minőségi kolléga 18:17-es mintája (élesen, csak olvasva ellenőrizve, a mostani szabállyal mind a három kiesik; a két rés, amin átjuthattak volna, általánosan bezárva):
- **Az utcanév nem szállásnév** (`isStreetName`): ha a név utca-szót visel (`chainKontaktStreetStopWords`: utca, út, tér, köz … ulica, cesta, trg, put, obala …), és szállás- vagy típusszót nem, akkor rá semmi nem illeszkedik („Dákó utca” ← ferenc.dako@h36.hu, egy azonos vezetéknevű magánszemélyé).
- **Az apróhirdetési portálok portálok** (migráció 0174, additív): HR njuskalo.hr, index.hr, oglasnik.hr; HU jofogas.hu, ingatlan.com, maxapro.hu. A címük soha nem kontakt (`foreignMailboxReason` → `isPortalMailDomain`), az oldaluk soha nem saját honlap („Vila Agneza” ← block@njuskalo.hr).
- **Más ország levelezője:** a libero.it nincs az ingyenes levelezők listáján, ezért szervezeti domainnek számít, és azon a név nem elég („Villa Rosa” ← villa-rosa.biz@libero.it); a gmail-kivétel nem terjed ki más ország levelezőire.
- Mérés élesen, csak olvasva (e55dfd02 mellett): 934 váró leadből 3 neve utcanév, 1 címe apróhirdetési; bizonyítéka egyiknek sincs. A jóváhagyó lap a valódi `listPendingApprovals()`-szal 180 (HU 120, HR 60), ebből egy sem esik ki.
- **A botvédelmi és captcha-oldal soha nem honlap, és a róla vett cím soha nem kontakt és nem bizonyíték** (koordinátor 2026-12-02, a „Vila Agneza” gyökere: a honlapkereső, `enrichPresence.probeLead`, az átirányítás végső URL-jét, a validate.perfdrive.com oldalt mentette honlapnak, a saját-oldal kontaktolvasó, `enrichContact`, pedig az URL paraméteréből vette fel „own_site” forrással a block@njuskalo.hr címet). `isBotWallUrl` (qualify.ts, országfüggetlen gyártólista: perfdrive, captcha-delivery/datadome, challenges.cloudflare, hcaptcha, perimeterx, arkose, kasada, imperva; útvonalak: /cdn-cgi/challenge-platform, /sorry/, /_incapsula_resource, /captcha, __cf_chl_). A `classifyWebsite` rá „none”-t ad, a honlapkereső kihagyja, a kontaktolvasó nem olvas róla, a `foreignMailboxReason` elutasítja az URL-jéből vett címet (a lap és a küldés-kapu átadja a honlapot), a bizonyíték nem veszi saját honlapnak, és a róla jött ledger-találatot sem fogadja el. Élesen 1 lead érintett (a Vila Agneza).

## Lazítás 2026-12-02 este — egy megkülönböztető névszó elég (NAMED_MAILBOX_RULE = 3)

A 2. változat után élesen a 252 jóváhagyásra váró sorból 175 „nem igazolt” lett, a tulaj lapja szinte kiürült (a render-kapu 22-es változatának újrafutásával együtt 8 lead). A koordinátor döntése: **egyetlen megkülönböztető névszó is elég** — nem köznév (`nameCommonWords`), nem szállás-/szobatípus-szó (`nameTypeWords`), legalább 4 betű, és nem csupasz keresztnév (új lexikonkulcs: `givenNames`, HU + HR + gyakori nemzetközi nevek, a lánc `chainKontaktGivenNames`-ével együtt olvasva). A két névszó vagy egy + település továbbra is elég (a név szállásszava beleszámít); a levelező-ország szabály, a köznév-lista és a tiltószabályok maradnak.
- A sikertelen próba is viseli a szabály változatát (`contactEvidenceTried.rule`): a régebbi változattal sikertelenül megnézett leadet — köztük a 2. változat 135 visszavonását — a futtató backfill-köre újra megítéli.
- Mérés élesen, csak olvasva (a futtató `--dry --backfill` körével, e55dfd02 + render-kapu 22 mellett): a jóváhagyásra váró 251 sorból kontakt-ok 77 → 112 (HU 75, HR 37). A render-kapun most 50 sor megy át, mindkettőn 15. A mai rossz címzettek közül, amelyik még vár (Villa Rosa, Vekic, Estella, njuskalo, „Dákó utca”), mind kiesik. A maradék kieső zöme a tulaj személyes postafiókja a szállás neve nélkül: ezt csak a saját honlap vagy a webes keresés igazolhatja.

## Hivatali aldomain — 2026-12-02 este

A minőségi kolléga mintájában egy pécsi apartmanhoz a polgármesteri hivatal levelezőszerverén lévő, köztisztviselői munkahelyi cím került (`<személynév>@ph.pecs.hu`). A 0535/0536 a település domainjét már kizárta, de a „város által üzemeltetett szállás” kivétele átengedte, mert a cím helyi része véletlenül a szállás nevét visszhangozta. **Szabály:** ha egy település saját domainjén (`settlementOfDomain`) az aldomain egy hivatali rövidítés (`publicBodyMailAbbrevs`: ph, pmh, phiv, onk …; HR: grad, opcina …), a cím mindig kizárt, a helyi résztől függetlenül (`officeSubdomainLabel`, publicBodyMailbox.ts). A `*.gov.hu`, `*.gov.hr`, `grad-*.hr`, `onkormanyzat` és `polgarmesteri` a domainben már eddig is kizárt volt. A település-feltétel véd egy szervezet saját `titkarsag.<szervezet>.hu` címének téves kizárása ellen. Őr: public-body-mailbox-check 2b. A jóváhagyó lap az `emailHoldsFor` → `foreignMailboxReason` úton azonnal alkalmazza, újraértékelés nem kell.

## Futószalag 2. állomás — domain-bizonyíték, forrás-objektum, visszaküldés (2026-12-02 éjjel)

A Kontakt állomás gazdája (futószalag, tulaj-jóváhagyás 12-02 este) élesen mérte a sort: a 766 jóváhagyásra váró leadből 388 nem igazolt; az újrapróba körönként 40-ből 0–2-t igazolt (ugyanaz a keresés ugyanarra a címre). Három általános szabály:
- **Domain-egyezés (koordinátor):** ha a cím a saját honlap domainjén van, az érdemi szövegű honlap akkor igazol, ha a lead településéről VAGY szállásról szól (a molnar.hu-féle idegen oldal egyikről sem). Ha a honlap nem tölt be, vagy szinte üres (szkript-váz), a domain nevének kell a szállás nevét viselnie (`domainNamesLodging`: a név 4+ betűs szava, nem típusszó, nem köznév, nem a település, nem településnév).
- **A cím saját domainje mint honlap:** ha a tárolt honlap portál vagy hiányzik, a cím domainjét olvassuk, de csak ha a domain a szállás nevét viseli (szolgáltatói levelező — ohb.hu, sztgnet.hu — soha), csupasz keresztnév nem elég (annagrandhotel.hu ≠ „Anna Vendégház”), és a kezdőlap a szállást ÉS a települést is megnevezi. Településnévből álló szó nem jel (cerovacke-spilje.hr a barlangoké, nem a „Cerovac” szobáké).
- **Saját forrás-objektum:** ha a lead saját OSM-objektuma vagy Maps-kártyája (`raw.sources[0]` ∈ osm / google_places / magellan) hordozza a jelenlegi címet (`raw.scrapedContact.email`), az ① `maps` bizonyíték, olvasás nélkül. Élesen 456 lead hordozza így a címét (OSM 365), 441 nem igazolt — a jóváhagyási láncban most egy sem, tehát a lapot ma nem mozdítja, de a láncba érkezőket azonnal igazolja.
- **Visszaküldés (futószalag 2. szabály):** a futtató `CONTACT_EVIDENCE_HANDBACK_AFTER` (2) sikertelen nézés után `raw.contactEvidenceTried.handback = {at, reason, email}` jelölést tesz, és az újrapróba kihagyja. A cit97b73b2b felfedezője ebből veszi a sort, és másik címet keres; az új címet a backfill-kör azonnal elbírálja. Végleges jegyzet nincs: új cím vagy szabályváltozás visszahozza.
- Mérés élesen, csak olvasva, a valódi `listPendingApprovals()`-szal (az új modul betöltő-horoggal, írás nélkül): a lap 53 → 56 (HU 36 → 37, HR 17 → 19); a 388 nem igazoltból 23 cím igazolódik (own_domain 22, own_site 3). A lapot továbbra is a render-kapu szűkíti.

## Ellentmondó cím — másik szállás neve a postafiókban (2026-12-03)

A minőségi kolléga jelzése: „Nadins Guesthouse” (Székesfehérvár) ← `ruttkaivendeghaz@gmail.com`, a cím egy MÁSIK szállás („Ruttkai Vendégház”) nevét viseli — ugyanaz a minta, mint az Estella ↔ Blanka eset. A lead nem jutott át a kapun (a futtató 12-02-án megnézte, bizonyíték nincs, a lapról levéve), csak a láncban ült. **Szabály (`contradictingMailbox`):** ingyenes postafiók, amelynek helyi része a szó szélén szállás-típusszót visel (vendeghaz, apartman, panzio, villa, house, kuca …; a lexikon `typeWords` / `lodgingMailboxWords` / `portalTypeWords`), mellette egy szót, és a cím a lead nevének EGYETLEN szavát sem hordozza → ellentmondó. Nem ellentmondó a szó, ha keresztnév vagy becenév (`givenNames`, kiegészítve: laci, gyuszi, sziszi …), funkciószó (új lexikonkulcs `mailboxFunctionWords`: info, foglalas, booking, free …), a lead települése vagy egy település neve. A régi szállásnév is ide tartozik: forrás nélkül nem hisszük el.
- Ellentmondó címet csak forráshoz kötött bizonyíték enged át (saját honlap, saját portál-lap, saját OSM-objektum / Maps-kártya, saját domain); névegyezés (named_site, named_mailbox, named_web) soha.
- A kapuk (`contradictionHold`) a futtató ítéletétől FÜGGETLENÜL tartják: a jóváhagyó lap, a küldés (`sharedContactBlocks`) és a második terv utáni visszaengedés (`releaseAttachHolds`). Mérve élesen 12-03: a kiküldési sorban 3 tulaj-jóváhagyta sor ült, amelyet a futtató sosem nézett (lulavendeghaz@ — „Luna Apartmanház”, melbavendeghaz@ — „KisPagony Apartman”, meggyesipanzio@ — „Margitka Faház”): ezek eddig kimentek volna.
- A futtató az ellentmondó, bizonyíték nélküli leadet AZONNAL visszaküldi az utánpótlásnak (handback, ok: „a cím egy másik szállás nevét viseli”).
- Mérés élesen, csak olvasva, a valódi `listPendingApprovals()`-szal: a lap 138 → 138 (ilyen cím ma nincs a lapon); a kiküldési sorból 3 sor tartva; a láncban 18 ilyen lead vár, ezek a következő körben az utánpótláshoz mennek.

## Keresés a visszaküldés előtt (2026-12-03 reggel)

Élesen mérve (12-03 08:00, csak olvasva): 00:47 óta 344 leadet küldött vissza a futtató az utánpótlásnak, közülük 303-at a nyílt weben SOSEM keresett — a visszaküldés 2 nézés után jött, a körönkénti keresési keret (CONTACT_EVIDENCE_SEARCHES, 4) nem ért oda. A webes keresés az utolsó 24 órában a keresett címek kb. 25%-át igazolta (39 named_web / portal ~153 keresésből). Szabály: a visszaküldés csak az egyszeri webes keresés UTÁN jön (kivétel az ellentmondó cím, és ha a keresés ki van kapcsolva); a már visszaküldött, de még nem keresett lead is megkapja a keresését; a kör keresései először a még sosem keresett címekre mennek. Új költség nincs: a keret ugyanaz.

## Aggregátor-oldalról olvasott cím nem „saját oldalas” kontakt (2026-12-03)

Az áteresztés-állomás jelzése: a „Tamás Apartmanház” leadjén négy vendég gmail-címe ült elfogadott „own_site” kontaktként, egy freecancellations.com/search oldalról olvasva, mert a Places azt adta meg a szállás „honlapjaként”. Ezek miatt 98 sor „TARTVA iker” tartásba ment. **Szabály (`ownSiteSightingIsForeign`, qualify.ts):** az „own_site” forrású kontaktnapló-sor idegen, ha az oldala portál, aggregátor vagy botvédelmi oldal (az egyetlen igazságforrás az `isPortalHost` / `isBotWallUrl`). Az ilyen sor nem elfogadott kontakt: nem bizonyíték (`storedEvidence`), nem iker-kulcs (`contactKeysOf`), és nem is olvasunk le belőle új címet (`enrichContact`). Az olvasó oldalon érvényes, ezért a már beírt sorokra is: élesen kézzel semmit nem kell átírni. Élesen mérve (csak olvasva): 12 301 elfogadott own_site sorból 272 idegen oldalról jött, 133 leaden (bluepillow 104, deals.vio 76, e-domizil 26, laganini 11, freecancellations 8 …).

## Ellentmondó cím: típusszó + keresztnév, és a másik szállás oldala (2026-12-03 délután, CONTRA_RULE 2)

A minőségi kolléga jelzése: „Apartmani Mia Šolta” (Nečujam) ← `apartmanikazimir@gmail.com` a jóváhagyó lapon ült. Az ellentmondást a szabály felismerte („kazimir”), de a pótolt webes keresés „portal” bizonyítékot talált: a visitsolta.com az „Apartmani Kažimir” lapja volt, és a lead nevét a sziget neve („Šolta”) adta ki. Két általános finomítás:
- **Típusszó + keresztnév is szállásnév** (koordinátor): `apartmani|kazimir`, `laci|apartman`, `apartman|ilona` ellentmondó, hacsak a lead neve nem tartalmazza. Nem ellentmondó a lead nevének rövidített alakja vagy beceneve (`arany` ← „Aranytó”, `zsofi` ← „Zsófia”), és a csupasz keresztnév típusszó nélkül (`kazimir.horvat@`).
- **A másik szállás oldala nem bizonyíték:** ha egy portálprofil vagy weboldal a cím idegen nevét viseli, az a másik szállás oldala, nem ennek a leadnek az igazolása. Az ellentmondó cím bizonyítéka az ítélő szabály változatát viseli (`contraRule`). A régebbi szabállyal talált portál-bizonyítékot a kapuk nem fogadják el; a futtató az 1. menetben újraítéli, és ha már nem igaz, visszavonja.
- Mérve élesen (csak olvasva, a valódi `listPendingApprovals()`-szal, betöltő-horoggal): a lap 22 → 21 (kiesik a 3049331d „Apartmani Mia Šolta”). A kiküldési sorban nincs új tartás. A láncban 21 ellentmondó című lead vár; ebből 5 új a keresztnév-szabálytól (laci, ilona, sziszi, gina, niko), és 1 régi portál-bizonyítékú (Abaligeti Tó ← barivendeghaz@) kerül újraítélésre.

## Jóváhagyott sor kontakt-tartása, a tulaj Mehet-je megmarad (2026-12-03 délután)

A rés: a kiküldési sorban álló „Margitka Faház” újraküldés-sora (`meggyesipanzio@citromail.hu`, ellentmondó cím) a küldés-kapuban elakadt, de a futtató csak a láncban váró sorokat nézte, ezért sosem került visszaküldésre. **Szabály (`src/outreach/contactHold.ts`, koordinátor):** a futtató a jóváhagyott, sorban álló sorokat (újraküldést is) és a saját maga által tartottakat is megnézi.
- Ha a cím nem igazolt (`contactUnproven`) vagy ellentmondó (`contradictionHold`), a sor „KONTAKT-TARTÁS: <ok>” megjegyzéssel tartásba kerül, és nem megy ki; a régi megjegyzése megmarad. A még meg nem nézett sort előbb a futtató nézi meg.
- A tulaj Mehet-je a LEADRE szól, nem vész el: amint a lead címe igazolt (új cím az utánpótlástól, vagy ugyanaz igazolva), a sor a régi megjegyzésével (újraküldés marad újraküldés) magától visszaáll a sorba. A terv nem változott, ezért az ADR-0549 szerint a jóváhagyás él; a küldés ezt továbbra is ellenőrzi.
- A visszaküldés az utánpótlásnak a megszokott módon megy.
- Mérve élesen, csak olvasva: a sorban álló 17 sorból most 1-et tart a szabály (Margitka); 8 újraküldés-sort a futtató még sosem nézett, ezek a következő körben kerülnek sorra.

### Kétszer annyi webes keresés körönként (12-03 este)

Élesen mérve (12-03 19:50, csak olvasva): 332 jóváhagyott, nem igazolt cím (HU 279, HR 53) már átesett a lapnézésen, de még nem kapott webes keresést. A körönkénti 4 keresés miatt 08:00 óta csak 85 keresés ment le, és ez fogja vissza a jóváhagyó lapot (az áteresztés mérése szerint 156 sort). **Döntés (koordinátor):** a `CONTACT_EVIDENCE_SEARCHES` alapértéke a kódban 8 lett; az env továbbra is felülírhatja, kézi `.env`-írás nincs. Ára: a felderítéssel közös Brave-keret gyorsabban fogy. Ha elfogy, a böngészős keresés veszi át (ADR-0463).

### Hivatali és település-domainen lévő cím csak forráshoz kötött bizonyítékkal (12-04)

A minőségi kolléga jelezte a tulaj lapjáról: a „Sóstó Apartman” (Székesfehérvár) címe `sosto@szekesfehervar.hu`, vagyis a város domainje, valószínűleg a városi Sóstó-terület postafiókja. A bizonyítéka `named_web` volt a város saját turisztikai oldaláról (`turizmus.szekesfehervar.hu/sosto`), és a „sosto” névegyezés engedte át. **Szabály (koordinátor, a 12-02-i hivatali szabály kiterjesztése; `publicBodyDomainOf` / `publicDomainOf`):**
- Állami (`*.gov`, gov.hu …), önkormányzati (lexikon `publicBodyMailDomainRegex`), hivatali levelezőszerveren (ph.pecs.hu) vagy egy település saját domainjén lévő címet csak a szállás saját oldala, portál-lapja vagy térképes adatlapja (`own_site`, `portal`, `maps`) igazolhat.
- Nem igazolhatja névegyezés (`named_site`, `named_mailbox`, `named_web`), a domain (`own_domain`), és egy közintézmény saját oldala sem.
- Webes keresés nem megy rá, és bizonyíték nélkül azonnal visszamegy az utánpótlásnak.
- A bizonyítékán `contraRule` bélyeg van, a három kapu (lap, küldés, második terv) csak a bélyeges forrás-bizonyítékot hiszi el. A régi bizonyítékot a futtató az első körben újraítéli, és visszavonja, ha nem áll meg.
- Mérve élesen, csak olvasva (12-04, fd1f53cd + a szabály): a tulaj lapja 149 → 148 (csak a Sóstó esik le); a sorban álló 64 sorból egy sem kerül tartásba. Élesen további 4 lead tárol ilyen bizonyítékot: Regöly, Tiszasüly, Termál Kemping (`udulohazak@szentes.hu`) és Horváth tanya (`horvath.anita@mezotur.hu`). Egyik sincs a lapon; a futtató újraítéli őket.

### Közintézményi domain és sablon-helyőrző cím (12-04 hajnal)

A minőségi kolléga újabb két tételt jelzett a tulaj lapjáról. **Szabályok (koordinátor):**

1. **Közintézményi domain.** A „Tapolcai Barlang Apartman” címe `tavasbarlang@bfnp.hu` volt: a Bükki Nemzeti Park, egy másik tájegység intézményének címe, „barlang”-névegyezéssel.
   - A 3c9a51ae szabálya kiterjed a közintézményekre: nemzeti park, múzeum, egyetem, iskola, egyházi intézmény.
   - A minták a lexikon `institutionMailDomainRegex` kulcsában vannak, országonként.
   - Ugyanúgy csak forráshoz kötött bizonyíték igazolja (`own_site` / `portal` / `maps`).
   - Ha a domain regisztrált neve szállás-szót visel (museumhotel.hu, uni-hotel.hu), az a szállásé, nem az intézményé.
2. **Sablon-helyőrző cím.** A „Little Sea House” (Tkon) címe `contact@yourmail.com` volt, a saját honlapján maradt sablonból, valódi MX-szel.
   - Sablon-cím soha nem kontakt, és akkor sem bizonyíték, ha a saját oldalról jött. A futtató a régi bizonyítékát visszavonja, a lead azonnal visszamegy az utánpótlásnak.
   - Sablon-domainek: yourmail, yourdomain, mydomain, domain, example, valamint az email.com egészében. Az `email.t-com.hr` a horvát Telekom valódi levelezője, ezért csak a teljes `email.com` számít.
   - Sablon-helyirészek: your…, name, email, user, username, firstname, ime.
   - Az RFC szerint fenntartott tesztdomainek (example.com …) a ház fixture-jei maradnak: a küldő ezeket amúgy is elutasítja.

Mérve élesen, csak olvasva (12-04):
- A tulaj lapja 164 → 162: csak a két jelzett lead esik le. A sorban álló 64 sorból egy sem kerül tartásba.
- Ilyen bizonyítékot élesen még egy lead tárol, és nincs a lapon: Aggteleki Szalamandra Vendégház (`szalamandra.haz@anpi.hu`, named_web). Ez valószínűleg a nemzeti park saját vendégháza; a szabály szerint forrás kell hozzá.
- Vak minta mind a 19 914 élesi lead-címen. Az új sablon-minta 11 címre illik (pl. `info@yoursite.com`, `john.smith@yourmail.com`, `name@email.com`), köztük a vitatható `yourapartment1@gmail.com` és `vas@email.com` is. A közintézményi minta 32 címre illik, ebből 1 hamis találat maradt (`budapestmuseumcentral.com`, szállás-szó nélküli szállodanév); ennek is csak forrás kell.

### Űrlap-helyőrző helyi rész, országonként (12-04)

Az „Apartman Berki” (Hévíz) címe `azonemailcime@gmail.com` volt („az Ön e-mail címe”): egy űrlap helyőrzője. A 68f269bd sablon-szabálya főleg a domaint nézte. **Szabály (koordinátor):**
- Az űrlap-helyőrző helyi rész országonként a lexikon `placeholderMailLocalParts` kulcsában van.
  - HU: azonemailcime, onemailcime, sajatemail, emailcim(e), valaki, pelda, minta.
  - HR: vasemail, vasa.email, primjer, email.adresa.
  - Angol, a kódban: youremail, yourname, name, email, mail, example, test.
- Az összevetés elválasztók és záró számok nélkül történik.
- A legalább 8 betűs szó egyértelmű előtagként is számít (youremailaddress@).
- A rövidebb szó csak teljes egyezésként számít, és csak ingyenes szolgáltatónál. A mail.kovacs@ így személy marad, a mail@<saját domain> pedig a szálláé.
- A vak mintán (16 975 egyedi élesi cím) ez a feltétel kellett: nélküle 19 valódi `mail@<szállás-domain>` cím esett volna bele.

Mérve élesen, csak olvasva: a szabály 2 új címet talál. Az egyik az `azonemailcime@gmail.com` (Berki, a lapon: lekerül). A másik a `minta@gmail.com`, ennek nincs kiküldési sora. A sorban álló sorokból egyet sem tart vissza.

### Névegyezés, 4. változat: idegen típusszó idegen szóval, helynév egymagában (12-04)

A nap harmadik névegyezéses téves címzettje a tulaj lapján a „Palermo Kert Vendégház” (Dabas) volt, `aliceroompalermo@gmail.com` címmel: valószínűleg egy szicíliai „Alice Room” címe. **Szabály (koordinátor, `NAMED_MAILBOX_RULE` 4):**
- **(a)** A lead országa nyelvén kívüli típusszó nem igazol, ha a cím mellette a leadhez nem tartozó szót is visel (`foreignTypeWithStranger`).
  - Idegen típusszó: room, rooms, casa, és HU-leadnél az apartments is. Nem idegen, amit a lead saját országának lexikona felsorol, és ami a lead nevében szerepel.
  - Nem számít idegen szónak a lead nevének bármely szava, a település, és az ismert helynevek.
- **(b)** Ismert helynév egymagában nem különleges névszó (`isPlaceWord`); mellé kell egy második egyező szó vagy forrás. A helynevek a lexikon `mailboxPlaceWords` kulcsában vannak: külföldi városok, országok és régiók, valamint a sosto.
- A régi névegyezéses bizonyítékot a futtató újraítéli. A bizonyíték nélküli megnézéseket nem nézi újra, mert a 4. változat csak szigorít (`NAMED_MAILBOX_LOOSENED` 3).

Mérve az élesen tárolt 588 named_mailbox bizonyítékon (csak olvasva):
- Első változat: a (b) a teljes településlistával (HU, HR) 8 újabbat vont volna vissza. Ezek többsége a tulaj saját, vezetéknevet viselő címe volt (`mnkbulic@`, `gerendascsur@`, `szekelyfogado@`, `residencebiocic@`), ezért a (b) csak a lexikon listáját használja.
- A hazai régiószavak (balaton, tisza, istra …) kimaradtak, mert az `m16balaton@` a tulajé.
- A végleges szabály 2 bizonyítékot von vissza: `aliceroompalermo@` (a lapról lekerül) és `rivieravizisport@` a „Riviera Apartmanok”-nál (Abádszalók, egy vízisport-cég címe; a sorban álló sorát a kontakt-tartás tartja). Hamis találat a kézi átnézés szerint: 0.

### Második kereső a bizonyítékhoz, közös napi keretből; FB-oldal mint forrás (12-04)

Élesen mérve (12-04 05:xx, csak olvasva): a tulaj lapjára váró, nem igazolt 267 lead közül 236 a Brave-keresését már megkapta, 232 visszament az utánpótlásnak. A több Brave-keresés tehát nem segít. **Döntés (koordinátor):**
- **Bizonyíték-szakasz** a `contact-search-run.mts`-ben (az éles IP-s Google/Yandex, ADR-0545), a második lépésben.
  - Ugyanaz a folyamat, böngésző, gap és napi számláló (a `raw.contactEvidenceSearchTried` jelölő a `contactSearchTried` mellett számít), és ugyanaz a blokk-stop.
  - A lekérdezés maga a cím idézőjelben, a találati oldalakat a `findContactEvidence` ítéli meg.
  - Keret: `CONTACT_SEARCH_EVIDENCE_CAP_GOOGLE` 30, ez a próba. Ha a hozam legalább 15%, napi 50 lesz. Amit a bizonyíték-szakasz nem használ fel, az az utánpótlásé.
  - Saját jelölőt kap, hogy a visszaküldött leadet az utánpótlás továbbra is kereshesse. Hivatali-domainű és sablon-címre nem keres.
- **FB-oldal:** az utánpótlás által `{ source: "facebook", sourceUrl: <facebook.com/…> }` alakban írt, elfogadott ledger-sor a szállás saját oldalaként (`own_site`) igazol. A ledger-írást az utánpótlás a konzol adat-végpontján köti be. A 267-ből ma 31-nek van FB-URL-je.

### Más szállástípus közös márkanéven: ellentmondó cím (12-04, CONTRA_RULE 3)

A nap negyedik névegyezéses téves címzettje a tulaj lapján a „Helikon Terasz Apartman” és a „Helikon Terrace Susanne Apartment” (Keszthely) volt, mindkettő `info@hotelhelikon.hu` címmel, ami a Hotel Helikoné. **Szabály (koordinátor, `otherTypeMailbox` a `contradictingMailbox`-ban):**
- Ha a cím (az ingyenes postafiók helyi része vagy a domain) más szállástípus-osztályt nevez meg, mint a lead neve, és a kettőnek legfeljebb egy közös különleges szava van (a márka), akkor a cím a másik szállásé. Ilyenkor ellentmondó címnek számít, és csak forráshoz kötött bizonyíték igazolja.
  - Az osztályok országonként a lexikon `lodgingTypeClasses` kulcsában vannak: hotel, kemping és magánszállás (apartman, vendégház, villa …).
  - A panzió és a motel semleges.
- A cím saját domainje, ha a lead honlapja nem az, nem bizonyíték az ellentmondó címre (`own_domain` csak a lead saját tárolt honlapjáról).
- A régi `portal` és `own_domain` bizonyítékot a kapuk nem hiszik el, a futtató újraítéli (`CONTRA_RULE` 3).

Mérve az élesen tárolt 1194 bizonyítékon (csak olvasva):
- Az első változat 10 címet talált. A „panzió ↔ hotel” párok (`wolfhotel.hu` a „Wolf panzió”-nál, `gondolahotel.hu`, `laczhazyhotelinfo@`) valószínűleg ugyanazé a gazdáé, ezért a panzió és a motel semleges lett.
- A végleges szabály 5 címet talál, mind a jelzett hibafajta: Helikon ×2, `annagrandhotel.hu` (Anna Vendégház), `thermalhotelszivek@` (Szivek Apartman) és `hotelkovacs@` (Kovács nyaraló). Hamis találat a kézi átnézés szerint: 0.
- A lapon most 2 van belőlük, az Anna Vendégház és a Helikon Terrace; mindkettő lekerül.

**Két lapsor egy címre:** élesen mérve az `emailHoldsFor` jól dönt. A „Helikon” csoport 5 leadje közül a lapon most csak a Helikon Terrace áll, a Helikon Terasz „TARTVA iker” okkal tartva: egy gazda, egy megkeresés. A közös cím maga nem tartja a lapról az első tagot, mert a szabály a gazda több szállására egy levelet enged. A hiba tehát a téves cím volt, nem a közös-kontakt kapu.

### A szállás nevéből képzett domain csak a település megnevezésével igazol (2026-12-04, `CONTRA_RULE` 4)

**Kiváltó eset** (a minőségi kolléga jelzése, aznap a 6. ilyen): a Borostyán Vendégház (Répáshuta) a kiküldési sorban állt az `info@borostyan-panzio.hu` címmel. A domain a debreceni „Borostyán Szálláshely Debrecen” oldalára irányít. A cím névegyezéssel igazolódott (`named_mailbox`).

**Szabály (pozitív bizonyíték):**
- Ha a cím domainje a szállás nevéből van képezve (`namedDomainOf`: nem ingyenes szolgáltató, nem hivatali domain, és a domain neve a szállás nevét viseli), a név maga nem bizonyíték. Nem igazol `named_mailbox`, nem igazol `named_site`, és oldal-olvasás nélkül `own_domain` sem.
- Igazol:
  - a domain saját oldala, ha a végső oldal (az átirányítás után) megnevezi a szállást és a lead települését (`own_domain` / `own_site`, `contraRule: 4`);
  - a szállás saját oldala, portál-lapja vagy térképes adatlapja, ha a címet mutatja;
  - a nyílt web oldala, ha a címet mutatja és a települést megnevezi (`named_web`).
- Ha a végső oldal másik települést nevez meg, nem tölt be, vagy botvédelmi lap, a cím nem igazolt. A lánc a következő jelöltre / az utánpótlásra lép.
- A kapuk (lap, kiküldés, második terv) a név-alapú bizonyítékot azonnal nem hiszik el. A 4. szabály előtti `own_site` / `own_domain` bizonyítékot a futtató a következő futásában újraítéli, és visszavonja, ha a településszabály nem igazolja. Addig a kapu elhiszi, mert a lapon és a sorban álló 41 ilyen sorból 32 újra igazolódik, és a lap közben nem ürülhet ki.
- Az ellentmondó és a hivatali címek szabálya nem változott: a 3. szabállyal igazolt bizonyítékuk érvényes marad (`CONTRA_SINCE`).
- Két általános javítás, amit a mérés hozott elő:
  - A futtató a lap saját karakterkészletével dekódol: a Latin-2 oldalon („Pécs”) UTF-8-cal olvasva elveszett a település.
  - Ha a tárolt honlap egy be nem töltő mélylink ugyanazon a domainen, a domain gyökerét olvassa.
  - A név a portál szobatípus-utótagja nélkül számít („ - Four-Bedroom House”).

**Mérés élesen, csak olvasva (2026-12-04 este):**
- A lapon 85 sor, a sorban 74. Közülük 41 visel a szállás nevéből képzett domaint (lap 22, sor 19).
- A kapu azonnal leveszi: a lapról 2-t, a sorból 3-at (a névegyezésesek; köztük a Borostyán).
- Az újraítélés után lekerül: a lapról 3, a sorból 4.
  - Borostyán (Debrecen), Nyírfás Motel (`nyirfascamping.hu`, a domain halott), Camping Farkas (`campingfarkas.nl`, holland blog);
  - Andiamo (404), Villa Gumonca (üres, szkriptes oldal), Villa Opus (az oldal „Korčula”-t nevez, a lead Žrnovo), Apartmani Marin (szkriptes, vékony oldal).
- **Vak minta** (30, eddig nem nézett, nem lapon / nem sorban álló, HU + HR, névből képzett domain):
  - 18 igazolt településes oldallal. Átnézve 17 jó, 1 gyenge (`fonixkonyv.hu` a „Főnix panzió”-nál: Pápa, de könyvesbolt).
  - 12 nem igazolt:
    - 5 rossz cím elkapva: `feher-galamb-vendeghaz.hu` (Tolmács, a lead Gyál), `kiskakasetterem.hu` (Székesfehérvár, a lead Tótvázsony), `edinavendeghaz.hu` (Mosonmagyaróvár, a lead Balatonboglár), `townhallbudapest.com` (szerencsejáték-oldalra irányít), `vagabondhotels.com` (lánc, másik szálloda címe);
    - 4–5 halott domain, 2 botvédelmi lap;
    - 1 valószínűleg jó, de nem igazolható (`villa-sisa.com`, vékony oldal).
  - A régi szabály a rossz címek közül kettőt igazolt (`named_mailbox`, `named_site`); ezeket a futtató visszavonja.

### Az olvashatatlan oldal nem dönt (2026-12-04 este, `CONTRA_RULE` 5)

**Mit mértünk élesen a 4. szabály után:** a Borostyán és a hat várt sor lekerült (handback 7). Az éles IP-t (Contabo) viszont sok magyar tárhely 403-mal elutasítja, böngésző-azonosítóval is. Ilyen például a `notafaeger.hu`, az `almafaapartmanhaz.hu`, a `gondolaetterem.hu` és a `maywald.hu`; a dev gépről mind 200-at ad. A futtató az elutasítást „nincs bizonyíték”-nak vette, és nagyjából 12 jó címet is visszavont. A sorban 19 sor került KONTAKT-TARTÁS-ba. Levél rossz címre nem ment, csak késett.

**Szabály:**
- Az elutasító vagy nem válaszoló oldal nem dönt. Ide tartozik a 401, 403, 429, 451, 5xx válasz és az időtúllépés; a futtató `onBlocked`-ja jelzi. A nem létező domain és a 404 viszont dönt.
- Ha a lead saját honlapja a cím domainjén van, és elutasít, igazol (`own_domain`, `unread: true`). Ehhez a honlapnak a lead saját forrás-objektumáról kell jönnie (Maps / OSM adatlap, `scrapedContact.website`). Kontaktkeresésből vagy a címből képzett honlap nem igazol. Így a cím nem igazolhatja önmagát: a koordinátor feltétele, mert a Borostyán is így ment volna át.
- Elutasító oldalnál a tárolt bizonyíték csak akkor marad, ha látta a címet (`own_site`, `portal`, `maps`, `named_web`). A név-alapú nem marad (`named_mailbox`, `named_site`, és az `own_domain` sem, mert az oldal-olvasás nélküli formája nem különböztethető meg).
- A portál- és a Maps-bizonyítékot a településszabály nem ítéli újra.
- A 4. szabállyal bizonyíték nélkül megnézett, névből képzett domainű leadet a futtató újra megnézi (`contactEvidenceTried.contra`).

**Mérve élesen, a javított kóddal, csak olvasva** (55 névből képzett domainű lead: a sor, a kontakt-tartottak és a vak minta):
- 33 igazolt.
- A tévesen tartottak közül visszajön a Nótafa, az Almafa, a Della Strada, a Club Hotel Pegasus és a Boros Kastély.
- A Maywald és a Villa Nisa tartva marad: a bizonyítékukat a 4. szabály már törölte, a portál-, illetve a saját oldaluk az éles IP-nek elutasító.
- A rossz címek továbbra is kiesnek: Borostyán, Fehér Galamb (Tolmács), Kiskakas (Székesfehérvár), Edina (Mosonmagyaróvár), `townhallbudapest.com`, `vagabondhotels.com`.

### A kurátori cím forrással igazolható; a forrást a gép keresi (2026-12-04 este)

**Mérés élesen, csak olvasva:** 418 jóváhagyásra vagy QA-ra váró sor akadt el „nem igazolt kontakt” miatt (HU 359, HR 59). Közülük 390 címet kurátor-kolléga írt be a konzolon (`raw.emailCuratedAt`), forrás nélkül: sem a `raw.contacts`, sem a `lead_provenance` nem mondja meg, hol látta. 309 közülük személynevű ingyenes postafiók. Ezt semmilyen név- vagy domain-szabály nem igazolja.

**Döntés (koordinátor, 2026-12-04):**
1. A konzol mentése (`POST /lead/:id/data`) `emailSource` mezőt kap: hol látta a kurátor az elsődleges címet. Ez ledger-sorként kerül a leadhez (`source: "curator"`, `sourceUrl`).
   - A futtató elolvassa a forrás-oldalt. Ha a cím rajta van, és az oldal a szállást (a portál szobatípus-utótagja nélkül) és a lead települését is nevezi, az portál-bizonyíték, vagy saját-oldal bizonyíték, ha a lead saját honlapjáé.
   - A kurátor által megadott Facebook-oldal az FB-szabállyal számít.
   - A forrás-link magában nem bizonyíték.
2. A meglévő kurátori címekre a gép maga keres forrást, kézi pótlásra nem várunk.
   - A Google-bizonyíték szakasza (éles IP, a cím szó szerint) a kurátori címet előzetes nyílt webes keresés nélkül is azonnal sorra veszi, és elsőként.
   - A lead saját forrásait (Maps, FB-sor, portál-adatlap) a futtató eddig is olvasta.
   - Ha nincs forrás, a lead a meglévő úton az utánpótláshoz kerül (handback, új jelölt).
3. A Google-keret a hozamtól függ: ha legalább 15%, 50.

**Kiegészítés (2026-12-04 este, a koordinátor „csak pozitív bizonyíték” döntése szerint, az utánpótlás kérésére):**
- Az FB-sor (`source: "facebook"`) és a kurátori sor (`source: "curator"`) önmagában nem bizonyíték, az FB-oldal sem. A futtató mindkettő oldalát elolvassa.
- Ha a cím rajta van, és az oldal a szállást és a települést is nevezi, igazol (`portal`, a lead saját honlapjánál `own_site`).
- Az olvashatatlan oldal nem ad bizonyítékot: ilyen az FB bejelentkezési fala és a 403.
- A korábbi „FB-oldal = `own_site`” szabály kivezetve. Élesen 0 ilyen tárolt bizonyíték és 0 ilyen ledger-sor volt, visszavonni nincs mit.

### Utca- és településnév nem név, más tevékenységű cím csak forrással (2026-12-05, CONTRA_RULE 4 kiterjesztése)

**Eset (a tulaj lapján, a minőségi kolléga jelezte):** a „Zárda utcai Apartman” (Kaposvár, Zárda u. 17) leadhez a `zardadental@gmail.com` cím tartozott, `named_mailbox` bizonyítékkal. Ez egy Zárda utcai fogászat címe, és forrás nincs rá.

**Szabály (koordinátor):**
- **(a) Utca- és településnév:** a szállás nevében álló utca- és településnév nem megkülönböztető szó (`placeNameWords`). Ide tartozik:
  - a magyar utcaszó (utca, út, tér, köz, sor, ragozva is: utcai, útja, téri) előtti egy-két szó;
  - a horvát utcaszó (ulica, cesta, trg, obala…) utáni egy-két szó;
  - maga az utcaszó;
  - a település mellékneve (Kaposvári, Egri).
  
  Az ilyen szóval egyező postafióknév vagy domain nem lehet `named_mailbox` vagy `named_site` bizonyíték. A kapu a régi, csak ilyen szóval egyező `named_mailbox` bizonyítékot azonnal tartja. A futtató a `NAMED_MAILBOX_RULE` 5. változatával minden régi névegyezéses bizonyítékot újraítél.
- **(b) Más tevékenységre utaló cím:** ha a postafióknévben vagy a domainben más tevékenység szava áll (`tradeMailboxWord`), a cím csak forráshoz kötött bizonyítékkal mehet (`own_site`, `own_domain`, `portal`, `maps`).
  - A szavak: a lexikonok `tradeMailboxWords` listája (HU, HR), plusz angol alap: dental, fogaszat, szerviz, ugyved, ingatlan, bt, kft, doo, ltd…
  - A rövid szó csak önálló szóként számít, a magánhangzó nélküli cégforma (bt, kft) a cím végén is.
  - A lead saját nevében álló szó nem számít.

**Mérés élesen, csak olvasva (prod 14f98674 + a változás):**
- **A lapon és a sorban:** 957 sor. 7 kerül újonnan tartásba, ebből csak 2-nek volt bizonyítéka, a többinek már eddig sem.
  - A 2 bizonyítékos: Zárda utcai Apartman ← `zardadental@`, és Szinva Apartman ← `szinvahouseinvestkft@`.
  - Elengedett sor nincs.
- **Vak minta, (b):** a 20 502 címes leadből 200 akad fenn, 30-as véletlen mintát néztem meg.
  - Kb. 25 más cég, ügynökség vagy ingatlankezelő: gold-agro szerviz@, katona-féle produkciós kft, fitness.travel, butterflyservices, ingatlan@ stb.
  - 5 a szállás saját nevét viselő cégcím (`csaladipanziokft@`, `apartmancentrumkft@`, `hunyadivendeghaz@unikornkft.hu`, `perle.vin11kft@`, `aqua@aquakft.hu`). Ezek mostantól csak forrással mennek.
- **Vak minta, (a):** 283 leadnek van utca- vagy településnév a nevében, 30-as mintát néztem meg.
  - Elkapott idegen cím: `szervezes@katonaszinhaz.hu` a „Katona József utcai Panzió”-nál (egy színház), és `zardadental@`.
  - 6 saját kinézetű cím elveszti a pusztán névből jövő igazolást: tomordivendeghaz.hu, baracsicsarda.hu, galambokironkhaz.hu, kunszentmiklosipanzio.hu, murmann.hu, debreteiharangszo@. Ezek közül 5 saját domain, ezeket a honlap olvasása még igazolhatja.

**Kiegészítés (2026-12-05, koordinátor): a szállás saját cégcíme.** A cégforma (bt, kft, zrt, nyrt, doo, obrt, ltd, llc, gmbh) nem tiltja a névegyezést, ha mindhárom feltétel teljesül:
- ingyenes postafiókról jön;
- a postafiók neve a szállás megkülönböztető szavát viseli, ami 4+ betűs, és nem általános szó, nem szállástípus, nem utca- vagy településnév, és nem puszta keresztnév;
- más tevékenység szava nincs a címben.

Példák:
- `perle.vin11kft@`: mehet.
- `csaladipanziokft@`, `apartmancentrumkft@`: általános szavak, csak forrással mehet.
- `hunyadivendeghaz@unikornkft.hu`: a domain más cégé, csak forrással mehet.

Új szakmai szavak a listában: building, construction, epito, produkcio. A 200 fennakadt címből 24 kerül vissza a névegyezés útjára. Ilyen pl. a `noresakft@` (Noresa Panzió), a `szalmacsardakft@` és a `tavirozsavendeghazkft@`.

**Pontosítás (2026-12-05, koordinátor):** befektetési és vagyonkezelő cégre utaló szakmaszavak is a listára kerülnek: invest, holding, property, management, befektetes, befekteto, vagyonkezelo. A `szinvahouseinvestkft@` így forrás-köteles marad; a 200 fennakadt címből 23 kerül vissza a névegyezés útjára.

**Kiegészítés (2026-12-05, koordinátor): egy hétköznapi szó nem név, a település egyedül nem kötés.** Kiváltó eset: az „Otthon” nevű kaposvári szállás (Petőfi u. 7-9) címzettje az `otthon@pannonmento.hu` lett, ami a Pannon Mentő idősotthonáé (Füredi u. 53). Két általános szabály:
- **Egyszavas hétköznapi név.** Ha a szállás nevének egyetlen jellegzetes szava egy hétköznapi szó („Otthon”, „Otthon Apartman”, „Fészek Vendégház”), a névegyezés semmit nem igazol: sem a postafiók neve, sem a kapu nem fogadja el. Oldalon csak a teljes név számít a szállástípus-szavával együtt (pl. „Central Lodge”). Két hétköznapi szó (pl. „Sunny Garden”) továbbra is név. Új hétköznapi szavak: fészek, otthonos, otthonom, otthonka, menedék, pihenőhely.
- **Címszabály** (ADDRESS_RULE 1). Ez minden harmadik fél oldalára vonatkozik: kurátori forrás, listás oldal, nyílt webes találat.
  - Ha az oldal a lead településén más postacímet mutat (más utca, vagy azonos utca más házszámmal), az ellentmondás, és a cím elutasítandó.
  - Ha az oldal a lead saját utcáját mutatja, az köt.
  - Ha egyik sem, a település csak akkor elég, ha az oldal a szállás nevét szállásként mutatja, vagyis a név mellett 60 karakteren belül szállás-, foglalás- vagy szobaszó áll.
  - A portál más településen lévő székhelye a láblécben nem számít.
- **Újraítélés.** A korábbi portal és named_web bizonyítékot a futtató újraítéli: a tárolt oldalt újraolvassa, keresést nem költ rá. Az elutasító oldal mellett a régi bizonyíték marad. Az egyszavas névre tárolt névegyezést a kapu azonnal tartja.

### Kiegészítés 2026-12-05 (este): más tevékenység szavai országonként (koordinátor, Room Dioklecijan)

- **Eset:** a lead a Room Dioklecijan (Split), a címzett `mjenjacnica.dioklecijan@gmail.com`. A „mjenjačnica” pénzváltót jelent, csak a „Dioklecijan” szó egyezett, és a bizonyíték named_site volt.
- **Szabály:** a más tevékenységre utaló szavak minden ország lexikonjából jönnek (`tradeMailboxWords`), és a kód ékezettel és ékezet nélkül is felismeri őket. A horvát lista bővült: mjenjacnica, frizerski, trgovina, market, apoteka, gradnja, knjigovodstvo, ordinacija, poliklinika, veterinar, optika, zlatarna, cvjecarna, mesnica, pekara, vulkanizer, salonljepote. A csupasz „salon” szó szándékosan kimaradt: a Salona (Solin) szállásneveket hamisan fogná.
- **A szakmaszavas címet név nem igazolja:**
  - a saját honlapon nem kap named_site bizonyítékot;
  - a nyílt weben csak az az oldal köti, amely a címet mutatja ÉS a szállást megnevezi (ez portal bizonyíték, nem named_web).
- **Futtató:**
  - NAMED_MAILBOX_RULE 6;
  - a várakozó láncban a csak névegyezéses (named_mailbox, named_site, named_web) szakmaszavas címeket az 1. menetben újraítéli;
  - bizonyíték nélkül azonnal visszaadja az utánpótlásnak. Az ok: „a cím egy más tevékenységű cím („…”), és sem a szállás saját oldala, sem a portál-lapja nem mutatja”.
- **Mérés élesen (20 729 e-mailes lead, csak olvasás):**
  - 13 új találat van, mind a 13 helyesen tartva. A „market” szó mind a „marketing@”-címeket fogja: színház, szállodalánc, ügynökség. Ide tartozik egy pénzváltó, egy bolt és egy építőcég is.
  - A lap 182 → 182, a sorban 1 új tartás van.
  - A futtató 2 várakozó leadet adna vissza: Room Dioklecijan és City-Apartman (`cityapartmankft@`).

### Kiegészítés 2026-12-05 (reggel): új elsődleges e-mail csak forrás-URL-lel (koordinátor)

- **Miért:** a 401 igazolatlan várakozó leadből 359 címét a kurátor forrás nélkül mentette (Magellan 336, OSM 19, Google Places 12). Mindet átnézte a futtató (saját oldal, portál, egy webes keresés), és egyik sem igazolta őket. A konzol `emailSource` mezője megvolt, de 11-20 és 12-03 között 0 mentés használta; 12-05-én 237-ből 89.
- **Szabály (`saveLeadEdits`, `primaryNeedsSource`):** az új elsődleges cím csak érvényes http(s) forrás-URL-lel mentődik. Új elsődleges cím az, amelyik nem azonos a mostanival, és nem üres.
  - Nem kell forrás, ha a címnek már van forrása a leaden: ledger-sor `sourceUrl`-lel vagy Maps-kártyáról, vagy tárolt bizonyíték.
  - Másik cím elsődlegesbe emelése is új elsődleges cím.
  - A kiürítés és a további címek változása forrás nélkül is mehet.
- **Elutasítás:** a cím nem íródik át, a többi mező mentődik. A válasz HTTP 422, `x-citoviso-refused: emailSource` fejléccel, és az oldal megmondja az okot. Az űrlapon új mező van: „Az új cím forrása”. A súgó (console-lead) a valós feliratokkal leírja.
- **Mérés élesen:** a 12-05-i 237 e-mail-mentésből 148-at utasított volna el. A mentő a „neo” operátor: 3 nap alatt 2402 data.edit.
- **A régi 359** az utánpótlásnál marad (cit97b73b2b), nekik másik cím kell.

### Kiegészítés — 2026-12-05 délután: címszabály a cím saját domainjén is (ADDRESS_RULE 2)

- **Eset (koordinátor):** Central Studio Apartment (Székesfehérvár, Mészöly Géza u. 10.) a tulaj lapján recepcio@centralvendeghaz.hu címmel. A centralvendeghaz.hu az Arany János u. 14-et adja, ez a Central Lodge címe. A bizonyíték az a felfedező-ág volt, amely a cím saját domainjét olvassa honlapként: ott a címszabály (addressConflict) nem futott.
- **Szabály:** ezen az ágon (a domaint csak a neve köti a leadhez) a kezdőlap a településen más postacímet ad → nem igazol, és a futtató azonnal visszaadja az utánpótlásnak. Egyetlen hétköznapi szóból álló névnél („Central”, „Otthon”) az oldalnak a lead saját utcáját kell mutatnia. Ha a lead utcája ÉS házszáma az oldalon áll, az a név egyezése nélkül is köt (a Centrál Vendégház oldala a Central Lodge-ot). Leadenként dönt: egy másik leadnél igazolt cím igazolása nem száll át.
- **Írásmód:** utcanév végi -y = -i („Lónyay” = „Lónyai”), különben hamis címeltérés.
- **Tárolt pass-ok:** a futtató a 2-nél régebbi szabályú, a lead honlapján kívül olvasott own_domain bizonyítékot újraolvassa. Elutasító oldalnál a régi marad. A lead saját honlapján olvasottat olvasás nélkül átbélyegzi. Addig a kapuk (contradictionHold) az egyszavas hétköznapi nevű own_domain bizonyítékot tartják.
- **Mérés (178 élesben tárolt own_domain, dev gépről olvasva, írás nélkül):** 41 olvasott a cím saját domainjén: 37 újra igazolt (a Central Lodge is), 2 címeltérés miatt visszamegy (turr@turr.hu egy bajai iskoláé, bodnar@hegyaljabor.hu egy pincészeté más utcában), 2 visszavéve (a Central Studio, és egy már kiküldött). Élesen, csak olvasva: a lap 210 → 209 (csak a Central Studio), a sor 112-ből 1 átmeneti tartás a következő futásig (Napfény Camping, átbélyegzés).

### Kiegészítés — 2026-12-05 dél: a kiküldési sor is a kapu alá tartozik (ADDRESS_RULE 3)

- **Eset (koordinátor):** a sor 10:35 és 11:35 között 112-ről 178-ra nőtt, és a tulaj Mehet-jei között rossz címzettek is voltak. A kiküldés élőben csak az ellentmondó-cím szabályt hívta (sharedContactBlocks → contradictionHold); azt nem nézte, hogy a cím igazolt-e. A sorba visszatöltő utak (közös telefon, fotószabály, őr-lelet, kézi újrasorolás, a tulaj Mehet-je) egyáltalán nem kérdezték a kontakt-kaput.
- **Kapu a kiküldés pillanatában (contactSendHold):** a mai szabályok (contactHoldReason). Ezen felül a cím IGAZOLT legyen, és a portál/web/saját-domain bizonyíték a mai címszabállyal készüljön. Ami bukik, KONTAKT-TARTÁS lesz (a meglévő út, a Mehet megmarad), és a futtató igazolt címmel visszateszi. **Minden sorba töltő út** ugyanezen megy át (gatedQueueSet): a tulaj Mehet-je, a kézi újrasorolás, a közös telefonos, a fotószabály és az őr-lelet miatti visszatöltés.
- **A cím saját hibái (mailboxDefect, soha nem igazolt, soha nem megy ki, a futtató azonnal visszaadja):**
  - nem érvényes formátum (szigorú szintaxis);
  - elgépelt nagy szolgáltató: a listás elírások, egy betűnyi eltérés vagy rossz TLD (gmail.hu, gmail.co, gmial.com, freemail.com);
  - csak szállás-szavakból álló gyűjtő-domain, többes számmal vagy a „szállás” szóval (hostels.hu, hotelek.hu, szallodak.hu, smjestaj.com.hr).
  - A link-maradékos cím („…@freemail.hu%20n”, „%20info@…”, záró `\`, láthatatlan szóköz, „gmail.coma”) gépi úton tisztul (cleanEmailAddress), ha a tisztított cím hibátlan.
- **Szakmaszó:** + projekt, bau, bauunternehmen, project. Szakmaszavas címet csak a szállás SAJÁT forrása igazol (saját oldal, saját domain, térképes adatlap), a portál-hirdetés nem (improbau.projekt@ a munkásszálló-portálon a Retron Villánál).
- **A cím domainje máshol (ADDRESS_RULE 3):** ha a cím saját domainjének kezdőlapja (átirányítás után) más települést nevez meg helyeként (a lap elején vagy irányítószám után), a lead települését pedig nem, akkor harmadik fél oldala nem igazolja, és a lead azonnal visszamegy. Példa: a borostyan-panzio.hu ma a debreceni Borostyán Szálláshelyé, a répáshutai portál-adat elavult. A régi portál/web bizonyítékot a futtató újraolvassa, ha a domain a szállás nevét viseli; a többit olvasás nélkül átbélyegzi.
- **A Két Gólya (mercato@euromail.hu):** nem a szabály hibája. Az 1hungary.com lapja a címet a Két Gólya Fogadónál, a lead címén (Kalocsa, Móra F. u. 12.) mutatja.
- **Vak mérés:**
  - 20 779 éles lead címén 103 hibás formátumú, 51 elgépelt szolgáltatós és 9 gyűjtő-domaines cím; a hamis találatokat az első kör után szabályként javítottam (mail.com, mail.ohb.hu, villa-porta.de, tanya360.hu, „Familie Klanac”).
  - A cím saját domainjén olvasott 41 bizonyítékon és a sor 10 újraítélendő során a máshol-szabálynak 1 találata van, a Borostyán.
  - Élesen, csak olvasva: a sor 176 sorából 46-ot tart azonnal. Ebből 4 végleges (gyűjtő-domain, szakmaszó, elírt domain, hibás formátum); 42 csak az első futtató-körig áll (régebbi szabályú bizonyíték). A régi szabályú bizonyítékokból 33 olvasás nélkül átbélyegződik, 10 újraolvasásra kerül, és ebből 1 (a Borostyán) megy vissza.
