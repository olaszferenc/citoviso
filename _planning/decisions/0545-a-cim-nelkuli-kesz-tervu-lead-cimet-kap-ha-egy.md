## ADR-0545 — A cím nélküli, kész tervű lead címet kap, ha egy forrása mutatja, és a bizonyíték-kapu igazolja

- **Dátum:** 2026-12-02
- **Státusz:** elfogadva. Kérte: a koordinátor (`cit96bd8170`, brief `email-nelkuli-1772-20261202.md`). Végrehajtotta: `cit97b73b2b`.
- **Kiegészíti:** ADR-0539 (pozitív kontakt-bizonyíték).
- **Érinti:**
  - új: `src/scraper/contactDiscover.ts`, `scripts/contact-discover-run.mts`, `scripts/contact-discover-check.mts`;
  - módosul: `src/scraper/contactEvidence.ts` (`withoutHostWords`, a `hostOf`/`siteOf` exportja), `deploy/systemd/citoviso-contact-evidence.service` (második ExecStart, TimeoutStartSec 1200), `hooks/pre-commit`.

### A helyzet (élesen mérve 2026-12-02 este, csak olvasva)
- 1772 sor várt „TARTVA: e-mail-cím nélkül nem küldünk” megjegyzéssel. Mindegyikhez jóváhagyott terv tartozik, de egyiknek sincs címe.
- Ország: HU 1768, HR 4. Típus: no_site 1503, outdated 269. Honlap (`websiteStatus`):
  - nincs: 1029;
  - csak portál vagy aggregátor (bluepillow, freecancellations …): 469;
  - saját: 270.
- 1765 leadnek van telefonszáma, 704-nek portál-adatlapja.
- A repón kívüli kontaktkereső (`uj-lanc/kontakt`) az 1772-ből 1770-et már megnézett, a többségét 11-13 és 11-30 között. Utolsó ítélete:
  - e-mail „nincs”: 1343;
  - „kétes”: 342 (a cím nem íródik be);
  - „biztos”: 34 (egy részét utólag levette egy tiltószabály).
- Az ADR-0539 kapu (`contact-evidence-run`) csak a már címmel bíró leadeket nézi. A cím nélküli lead így soha nem kapott esélyt arra, hogy a forrásai által mutatott címet a pozitív kapu igazolja.

### Döntés
1. **Felfedezés:** egy lead címjelöltjeit a saját forrásai adják:
   - a kontakt-napló (`raw.contacts`), bármilyen ítélettel;
   - a saját honlap nyitó- és kapcsolat-oldalai;
   - ugyanannak a szállásnak a portál-adatlapjai (és azok tárolt e-mailje);
   - a listázó oldalak (legfeljebb 6).

   Minden jelölt átmegy a tiltószabályokon (`foreignMailboxReason`), utána az ADR-0539 kapun (`findContactEvidence`, webes keresés nélkül). A legerősebb bizonyítékú cím íródik be. A sorrend: saját domain, saját oldal, névvel a saját oldalon, Maps, portál, névvel a weben, névviselő postafiók. Döntetlennél a saját honlap domainjén lévő cím nyer.
2. **Ahol nem egy ember választotta a címet, négy további őr kell:**
   - **Katalógus nem saját honlap:**
     - Az a domain, amely legalább 3 különböző nevű lead honlapjaként szerepel, katalógus (tata.kornyeke.hu → info@kornyeke.hu).
     - Katalógus-bejegyzés az az oldal is, amely a gyökér alatt van (útvonallal vagy lekérdezéssel), és a domainje nem viseli a szállás nevét (kulcsoshaz.hu/kulcsoshaz.php?sorszam=…, kartolinatravel.com/?…&objekt=405). Egy ilyen oldalon a domain saját címe, és a szállás nevét nem viselő ingyenes postafiók is, a katalógusé vagy az irodáé.
   - **Harmadik fél címe nem a szállásé** (`thirdPartyMailbox`):
     - Portál oldalán a portál saját márkájú címe a portálé (support@booked.net a *.booked.hu adatlapokon).
     - Egyébként a cím a saját honlap domainjén legyen, ingyenes levelezőn, vagy viselje a szállás nevét.
     - Így kiesik a webügynökség vagy a PMS lábléc-címe (hello@vortexpms.com, info@hellovaio.com) és egy másik szállás címe (info@chiantiapartments.hu a „Napsugár” portál-oldalán).
   - **Közös cím nem íródik:** ha egy cím ebben a körben két leadnél is előjön, vagy egy másik leadnél már szerepel, egyikre sem íródik be. Ez kiszűri az űrlap-helyőrzőt (azonemailcime@gmail.com) és a több szállást vivő üzemeltetőt (hwellkft@gmail.com öt pécsi apartmannál). Az utóbbinál az „egy gazda, egy megkeresés” szabály dönt.
   - **Ráragadt számjegyek:** a telefonszám vége néha a cím elé tapad („185foglalas@” a „foglalas@” mellett). Ilyenkor csak a tiszta cím marad.
3. **A kapu rése, mindkét úton javítva** (`withoutHostWords`, `contactEvidence.ts`): harmadik fél oldalán a regisztrálható domain szavai nem nevezik meg a szállást. Példa: a croatian-adriatic.eu minden oldala „megnevezte” a „The Villa Adriatic” szállást, holott az oldal a Villa Bosacé volt. A szállásonkénti aldomain (napsugar-apartman-sarvar.booked.hu) neve megmarad.
4. **Írás** (csak akkor, ha a leadnek még nincs címe):
   - `raw.email`, `raw.contactEvidence` (ugyanarra a címre, így a jóváhagyó lap kapuja azonnal igazoltnak látja);
   - egy elfogadott kontakt-napló sor;
   - `lead_provenance` sorok („email”, „contact_discover” forrás; „contact_evidence”).

   A sor ezután magától kilép a tartásból (`syncNoEmailHolds` → gépi kapu → a tulaj lapja). Sikertelen próbánál `raw.contactDiscoverTried` íródik, és a lead 7 nap múlva jön újra sorra. Ha egy oldala nem töltött be, akkor már 24 óra múlva.
5. **Futás:** a `citoviso-contact-evidence.service` második lépése, 20 percenként, 240 s-os időkerettel, 8 párhuzamos szállal. Fizetős forrást nem használ, levelet nem küld.

### Mérés (száraz futás, az éles adatok exportjával; az írás élesen a deploy után indul)
- **A 1772-es TARTVA-sor:** 389 leadnél van forrás-cím.
  - Az első változat 164 címet igazolt, ebből 109 a support@booked.net volt. Ebből lett a harmadikfél-szabály.
  - A végleges szabályokkal 21 cím íródik be, és 20 közös cím nem íródik be (a többségük egy már megkeresett iker-lead címe).
- **Vak minta 1** (600 új, véletlen, e-mail nélküli lead, HU 371 / HR 229): 18 beírható cím.
  - 14 jó, 3 gyenge (üzemeltető titkársága, irodai domain, regionális oldal ISP-címe), 1 rossz (Villa Adriatic, ebből lett a 3. pont).
- **Vak minta 2** (800 új, az előzőek nélkül, a 3. pont után): 17 beírható cím.
  - 15 jó, 1 gyenge (a tulaj munkahelyi címe), 1 rossz (kartolinatravel, ebből lett a katalógus-bejegyzés ingyenes postafiók-szabálya).
- **Együtt:** 35 találatból 29 jó, 4 gyenge, 2 rossz. Mindkét rossz címre általános szabály született.
  - Az újrafuttatás a 93 korábbi találaton csak a szándékolt címeket ejtette ki.
  - Néhány további lead azért esett ki, mert az oldala nem töltött be (0 jelölt). Ezért jött a 24 órás újrapróba.
  - A kartolina-szabályt csak ezen az egy eseten igazoltuk, új vak mintán még nem.
- **A hozam alacsony:** forrással bíró leadeken ~2–3% (35/1400), a TARTVA-soron 21/1772.
  - A fő ok: az 1029 honlap nélküli leadnél nincs olyan forrás, amely e-mailt mutatna.
  - A portálok (booking, szallas.hu, bluepillow) nem mutatnak címet.
  - A repón kívüli kereső webes keresése jelenleg üres („minden webes keresés üres / hibás” minden leadnél, 12-02 este).

## Kiegészítés 2026-12-02 éjjel — a kapu visszaküldött leadjei, és a Yandex mint HR-kereső

- **Handback** (futószalag 2. szabály; a kapu sessionje `cit74042cf5`, ef3131ee): ha a bizonyíték-futtató kétszer sikertelenül nézte meg a lead címét, a leadre `raw.contactEvidenceTried.handback = {at, reason, email}` kerül.
  - A felfedező ezeket a leadeket is felveszi, ha a handback óta nem nézte őket.
  - A visszaküldött címet soha nem választja újra (`discoverContact(…, exclude)`).
  - Egy másik igazolt cím csak akkor lép a helyére, ha a lead címe még mindig a visszaküldött cím.
  - A régi cím a kontakt-naplóba kerül: `accepted: false`, „nem igazolt (a kapu visszaküldte), helyette …”.
- **HR webes kereső** (`src/countryLexicon/hr.json` `chainKontaktSearchEngines`): a sorrend mostantól Yandex → Startpage → Qwant. A repón kívüli kereső-modul (`uj-lanc/kontakt/kereso.mjs`) kapott egy `yandex` motort.
  - Mérés 2026-12-02 23:00 és 23:40 között erről a gépről: 40 HR lead-név keresés motoronként, ~30 s tempóval.
    - Yandex: 40/40, blokk nincs, 39 találatos, releváns.
    - Startpage: 14 lead után blokk.
    - Qwant|HR: halottnak jelölve.
    - Mojeek: azonnal 403.
    - DuckDuckGo html: ~13 keresésenként ellenőrzés, ~90 után tartósan.
  - Az `&lang=` paraméterre a Yandex captchát ad, ezért nincs benne.
  - Mellékhatás, szándékos: a forrás-bélyeg változik, ezért a kontaktkereső a HR-leadeket újra kiválasztja („új forrás”). Ezeket eddig blokkoló keresővel nézte.

## Kiegészítés 2026-12-03 reggel — nincs hetenkénti újranézés

- Az első éles teljes kör 2026-12-03 03:27 és 05:27 között futott le. 333 TARTVA-leadet nézett meg, 4 igazolt címet talált, ebből 3 közös volt, és 1-et írt be (0,3%).
- A koordinátor (cit96bd8170) kérésére a felfedező a már megnézett leadet nem nézi újra 7 naponta. `DISCOVER_RETRY_DAYS` kivezetve.
- Újra sorra kerül egy lead, ha:
  - új szabályverzió jön (`DISCOVER_RULE`);
  - a kapu visszaküldi (handback);
  - valamelyik oldala nem töltött be (24 óra múlva).
- Az erő a webes keresésé: a Google-pool (HU, TARTVA elöl) és a HR-keresők.

## Kiegészítés 2026-12-03 reggel — e-mail-keresés az éles IP-ről, kapcsolóval (alapból KI)

**Háttér.** A koordinátor (cit96bd8170) a tulaj elé vitte, hogy az éles szerver IP-je keressen e-mail-címet: HU Google és HR Yandex. Erről az IP-ről a Google /sorry/-t ad egy friss profilnak, a Yandex pedig napi ~50 keresés után SmartCaptchát (mérve 12-03). A kódnak előre kész kell lennie, hogy egy „igen” esetén csak be kelljen kapcsolni.

**Mit csinál.**
- `scripts/contact-search-run.mts` + `citoviso-contact-search.timer`, félóránként, körönként legfeljebb 25 perc.
- Az e-mail nélküli leadekre `"név" település email` keresést futtat. A sorrend: TARTVA elöl, aztán no_site, végül outdated.
- A keresőt az ország szótára adja (`contactSearchEngines`: HU google, HR yandex); a motor: `src/scraper/sources/contactSearch.ts`, tartós böngésző-profillal.
- A találati szövegben álló címek, valamint az első 3 találati oldal ugyanazon a pozitív bizonyíték-kapun megy át (`discoverContact` → `findContactEvidence`, ADR-0539).
- Csak igazolt, nem közös cím íródik, és csak cím nélküli leadre. A nyoma: `raw.contactEvidence`, valamint `lead_provenance` `contact_search` forrással.

**Védelem, hogy egy Google-blokk ne érje el az éles többi hívását.**
- Alapból KI: `CONTACT_SEARCH=on` nélkül a futás egy sort ír, és kilép.
- Motoronkénti napi plafon: `CONTACT_SEARCH_CAP_GOOGLE` (alap 300; 2026-12-04, koordinátor: a 150 hajnali 3-ra elfogyott), `CONTACT_SEARCH_CAP_YANDEX` (alap 40). A plafont a nap (Europe/Budapest) `raw.contactSearchTried` jelöléseiből számolja, így egy újraindulás sem lépheti túl.
- A napi keret egyenletesen oszlik el (2026-12-04): minden félórás futás a nap maradékának a hátralévő futásokra jutó részét keresi (`runShare`), így a keret egész nap kitart, és a napközben e-mail nélkülivé vált lead aznap sorra kerül.
- Tiltás-védelem (2026-12-04, élesen az éles IP este üres oldalakat, majd 429-et kapott 176 keresés után): futásonként legfeljebb 10 keresés; egymás után 3 üres találati oldal = aznapi leállás; a napi keret a legutóbbi, 7 napon belüli tiltásos nap keresésszámának 80%-a (legfeljebb a beállított keret).
- Az első blokk után az a motor aznap már nem keres.
- Egy motor egyszerre egy keresést futtat: Google 40–80 s, Yandex 30–60 s szünettel.
- Egy leadet egyszer keres. Motorhiba esetén másnap újra próbálja, blokk esetén a következő napon.
- **Első éles kör (2026-12-03 11:01 UTC, a tulaj igenje után bekapcsolva).** Két hibát javít ez a változtatás:
  - A két motor ugyanazon a böngészőfülön futott, és az egyik betöltése megszakította a másikét: Yandex net::ERR_ABORTED, Google minden keresésre „0 találat”. Mostantól motoronként külön fül van.
  - A Yandex /showcaptchafast JS-ellenőrzése magától továbbirányít, mégis blokknak számított. Most kivárja a végét. Az éles IP-ről a Yandex ezután a valódi /showcaptcha-ra visz, vagyis ott is blokkol (mérve 11:20 UTC).
  - A Google az éles IP-ről HU és HR keresésre is 20 találatot ad, ezért a HR szótár sorrendje google → yandex. A Google napi plafonja (150) a két ország közös kerete.
