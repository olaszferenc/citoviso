## ADR-0518 — Lead-képek: a Maps-kártya teljes galériája bejelentkezett, tartós böngészőprofillal (az ADR-0509 „Elvetett: bejelentkezett böngésző” pontja visszavonva)

- **Dátum:** 2026-11-30
- **Státusz:** elfogadva (tulaj-döntés 2026-11-30: „Mindenképp kell. Növeli az elköteleződést.”; koordinátor `cit9b4690e3`, brief `maps-galeria-belepve-20261130`)
- **Felülírja:** ADR-0509 „Elvetett” szakaszának első pontját („Bejelentkezett böngésző a teljes galériához … nincs belépés”). Az ADR-0509 többi része érvényes: a kártya nyitóképe, a portál-pótlás és a vízjeles host kizárása marad.
- **Érinti:** `src/generator/placesCache.ts` (`via: "maps_gallery"`), `src/generator/generate.ts` (a galéria-válasz nem fizetett válasz), `scripts/maps-card-photos.mts` (`--via maps_gallery`, legfeljebb 40 kép, `material.placesPhotosAt`), `src/generator/mockRefresh.ts` (`replanUnfitQueue`: a terv után érkezett galéria-képek „késő” képek), `src/outreach/galleryGate.ts` + `src/console/approvalQueue.ts` (a jóváhagyó lap galéria-kapuja), `src/console/stallWatch.ts` (riasztás); lánc: `felderito/galeria.mjs`, `felderito/galeria_potlas.py`, `felderito/galeria.sh` (új), `atallas-galeria.sh`

### Mérve (2026-11-30, élesen olvasva)
- Okt. 5. óta a leadek Places-fotója 0 (a fizetős Places-fotó kivezetve, ADR-0413). Bejelentkezés nélkül a böngésző a kártyáról csak a nyitóképet kapja (ADR-0509).
- HR: 13 458 lead, ebből 1 795-nek van legalább 1 Maps-képe; 87/333-nak van legalább 5 használható képe. HU: 10-05 óta ~30 000 lead, Maps-kép 0.
- Tárolt Maps-azonosító (ftid, `sourceRefs.magellan`) a no_site/outdated leadek közül: HR 9 633/9 633, HU 10 303/23 562 (az e-mailesek közül 2 871/7 826).
- A galéria-sor élesen olvasva 19 404 lead (a kiegészítés után a ftid nélküliekkel 30 403) (ftid van, nincs fizetett vagy galéria-válasz, még nem kerestük meg). Ebből a jóváhagyó lap előtt vár 1 111 (HR 199, HU 912), kész terve van 1 391-nek, terv nélküli e-mailes 582.
- Belépés erről a gépről: a Google belépőlapja Chrome for Testing + Xvfb mellett nem blokkol, az azonosító lépés lefut. A kijelentkezett profilt a „limited view” szöveg jelzi; ezt az olvasó felismeri és leáll.

### Döntés
1. **Dedikált fiók, tartós profil.** Egy csak erre a célra használt Google-fiók (nem outreach- és nem céges postafiók), saját `userDataDir`-rel (`~/.cache/maps-galeria-profile`), amit más nem használ. A belépést a gép végzi (`galeria.mjs login`, belépési adat: `~/.config/citoviso/maps-galeria-google.txt`, 600). A tulajtól csak a fiók adatai kellenek, és ha a Google kéri, egy jóváhagyás a telefonján.
2. **Galéria-olvasó.** A lead tárolt ftid-jével (`https://www.google.com/maps?ftid=…&hl=en`) megnyitja a kártyát, a galériát, és a galéria saját füleivel osztályoz:
   - „By owner” = a szállás saját fiókja → `places`;
   - „All” a fentiek nélkül = vendég → `guest` (§A.3, csak demóra);
   - a „Videos” és a „Street View & 360°” fül képei kiesnek: videó-állókép és gömbpanoráma nem oldal-fotó;
   - minden partner-proxy kiesik, és ki sem íródik: a Google `/<x>-proxy/` útvonala (`/grass-proxy/` = Booking.com-vízjel, ADR-0509; `/gps-proxy/` = Google Vacation Rentals partner-hirdetés, legfeljebb 678 px — az első bejelentkezett próbán egy HR-kártya mind a 13 képe ilyen volt, 2026-11-30). Ez nem a tulaj és nem a vendég feltöltése.
   Leadenként legfeljebb 40 kép kerül tárolásra, a tulajé elöl, 1200 px-en.
3. **Egy írási út.** `scripts/maps-card-photos.mts --via maps_gallery`, ugyanaz a `lead_places_cache` sor.
   - Elsőbbség: fizetett > galéria > kártya. A kártya a galéria-választ soha nem írja felül.
   - `material.placesPhotos` = a tárolt képszám, `material.placesPhotosAt` = az írás ideje.
   - A kurátor fizetős gombja a galéria-válasz helyére is vehet újat.
4. **Újratervezés a meglévő úton.** A `replanUnfitQueue` a `placesPhotosAt`-ból látja, hogy a képek a terv UTÁN jöttek („késő”). Így a régi tervet nem méri vissza kevés képesnek, hanem saját képes úton újraterveti; a lánc `replan.py`-ja leveszi a leadet a tried-listákról.
5. **Fiókvédelem.**
   - Egy böngésző, egy fül, szigorúan sorban.
   - Emberi tempó: kártyánként 12–35 mp szünet, 5–9 kártyánként 1–3 perc, lassú görgetés.
   - Plafon fiókszinten, futásokon át (napló: `~/.cache/maps-galeria-state/ledger.txt`): óránként 30, éjjel (23–7) 12, naponta 300; env-vel állítható.
   - Captcha, „unusual traffic”, belépési vagy „verify it's you” kihívás, korlátozott nézet (kijelentkezett profil) vagy letiltott fiók esetén AZONNAL leáll.
   - Ilyenkor `STOP.json` íródik, és a lánc riasztója (`riaszt.py`) szól a koordinátornak.
   - Automatikus újrapróba: kihívás után 12 óra, és minden ismétlés duplázza (legfeljebb 1 hét). Kijelentkezés után 2 óra, és egy automatikus újrabelépés; ha az bukik, riasztás.
   - Megkerülés nincs.
6. **Szűrő és sorrend.**
   - **Csak e-mail-címes lead kerül sorra.** E-mail-cím a `raw.email` vagy bármelyik `raw.otherEmails`, ugyanaz, amiből a kiküldés dolgozik. Tulaj, 2026-11-30: „google képes keresés: csak ott ahol van email cím! egyébként felesleges”.
     - E-mail nélküli lead akkor se kerül sorra, ha van terve vagy kiküldési sora.
     - Aki később kap e-mailt, a következő újratervezéskor (6 óránként) sorra kerül.
     - Mérve 11-30: a sor 30 403 helyett 6 123 lead.
   - (1) Akinek a sora a tulaj jóváhagyó lapján áll, a lap saját rendjében: no_site előbb, utána a legrégebbi sor (2026-12-01, lásd lent).
   - (2) Akinek más tartott kiküldési sora van (gépi kapu, félretéve).
   - (3) Akinek élő terve van.
   - (4) Terv nélküli e-mailes lead.
   - (5) Utolsóként a már jóváhagyott, küldésre váró (`queued`) sor: a levele a jóváhagyott tervvel megy, a galéria ezen nem változtat.
   - A 2–4. szakaszon belül HR és HU (minden nyitott piac) váltakozva, no_site előbb, a legkevesebb saját képű elöl. A sor óránként frissül.
   - Egyszer olvasott kártya 90 napig nem nyílik újra. A megnyílt, de galéria nélküli (csak Street View) kártya elsőre lezárul; a hibás olvasást legfeljebb háromszor próbálja.
7. **Lánc-bekötés.** Csak új fájlok és egy saját cron-sor (`*/20`, saját zár, memória-őr, STOP-fájl). Az élő lánc egyetlen fájlja sem változik. `atallas-galeria.sh check|go|rollback`.

### Igazolás
Vak mérés, 2026-11-30, bejelentkezett dedikált fiókkal, valós tempóban (fiókvédelem: óránként 30, egy fül). A minta 40 új, eddig nem látott lead, véletlen húzás a sorból: HR ftid 14, HU ftid 14, HU ftid nélkül (név + település keresés) 12. Az „előtte” a tárolt saját kép (portál + Places) az éles DB-ben, az „utána” ugyanez a galéria képeivel. Élesen nem íródott semmi.

| | előtte | utána |
|---|---|---|
| ≥ 5 saját kép | 7 / 40 | 22 / 40 |
| átlagos képszám | 3,1 | 11,1 |

- A 322 kimenő kép megoszlása: tulaj 100, vendég 222. Mind a Google saját feltöltés-tárhelye (`/gps-cs-s/`), és 1200 px-ben is lejön.
- Partnerkép: a galériákban 189 látszott, a kimenetbe 0 került. A kártyák egy része Google Vacation Rentals partner-hirdetés, amelynek minden képe `/gps-proxy/`; erről a leadről semmi nem íródik.
- 9 kártyán nincs feltöltött kép, csak Street View. Ez helyes 0, nem hiba.
- A 12 keresett kártyából 12 találat, 0 kétes, 0 téves.
- Tiltás, captcha, kijelentkeztetés: 0. Tempó: 40 kártya 72 perc alatt, ≈ 33 kártya/óra, a fiók-plafon alatt.

Az első bejelentkezett próba két olvasóhibát mutatott, mindkettő általános szabály lett:
- A fülsáv borítóképei és a rejtett előtöltések csempének számítottak, így a Street View fül 1 képe 10-nek látszott, a tulaj fülébe pedig mások képe került volna. Ezek kiszűrve.
- A „From visitors” fül is beolvasódik.

### Kiegészítés (2026-11-30, koordinátor): a tárolt ftid nélküli lead kártyája
A koordinátor döntése: „nem tulaj-kérdés, csináld meg”. Ez a ftid nélküli HU no_site/outdated leadeket érinti: 13 259 leadet, ebből 4 929 e-mailes. Közülük 1 678-nak van tárolt Google place id-ja.
- **Megnyitás.** A tárolt place id-vel (`/maps/place/?q=place_id:…`), különben Maps-kereséssel „név település” a lead pinjénél. Ha a place id-s kártya nem nyílik meg, keresésre esik vissza. Találati listából a legjobb név- és távolság-jelöltet nyitja meg.
- **Elfogadás** (`galeria.mjs judge`, általános szabály), ha az alábbiak egyike teljesül:
  - egyezik a telefon (utolsó 9 számjegy);
  - a név legalább 0,5-re egyezik, ÉS egyezik az utca + házszám;
  - a név legalább 0,75-re egyezik, ÉS a pin legfeljebb 150 m-re van; ha a két telefonszám ellentmond egymásnak, legfeljebb 50 m-re.
- **Kétes / téves:** a kártyáról nem íródik semmi, a galériáját meg sem nyitja.
- **A két szigorítás a vak mintákból jön, általános szabályként:**
  - 1. minta, „Helikon Terasz” ↔ „Helikon Beach Apartment”: egyetlen közös, helyben gyakori szó + 51 m nem bizonyíték;
  - 2. minta, „Silver Apartman”: ellentmondó telefon + 142 m.

**Vak mérés** (kijelentkezett, eldobható profillal; a fiókot nem érinti; minden kör új, eddig nem látott mintán):

| kör | minta | elfogadva | kétes | téves (elutasítva) | elfogadva, de rossz kártya (kézi átnézés) | kártya/óra |
|---|---|---|---|---|---|---|
| 1 (régi szabály) | 50 (20 place id + 30 keresés, e-mailes) | 40 | 8 | 2 | 1 (Helikon) → szabály | 207 |
| 2 (+ erős név a csak-pinhez, place id → keresés) | 50, ugyanígy | 47 | 2 | 1 | 1 (Silver) → szabály | 218 |
| 3 (+ ellentmondó telefon) | 40 (12 + 28, e-mail nélküliek is) | 37 | 3 | 0 | 0 | 170 |

A kártya/óra itt a 3–7 mp-es mérési tempó. Élesben a fiók tempója és plafonja érvényes (30/óra).

### Kiegészítés (2026-12-01, koordinátor): a jóváhagyó lap csak lezárt galériával
A tulaj kérdése: „a Google Photos és a Portal Photos képbeszerzés megy, hogy a wow hatást fokozzuk …? … csak városképes cuccok és mintaképek voltak.”

**Mérve élesen (2026-12-01 08:25, csak olvasva):**
- A galéria indulása (11-30 17:39) óta jóváhagyott vagy kiküldött 43 leadből a galéria egyet sem olvasott: a sorban a 338.–4 655. helyen álltak, a bejárás 260 kártyánál tartott.
  - Kiment 32: 19 mockjában ≥5 saját (portál-) kép, 13 csak városképes.
  - Jóváhagyva, még nem ment ki 11: ebből 10 csak városképes.
  - Ok: a sor 1. szakasza az összes tartott sor volt (~2 950), nem a lap rendje; a jóváhagyott `queued` sor a 2. szakaszba esett.
- 260 kártya, 208 különböző: képes 106, csak partner 76, csak Street View 22, háromszor hibás 4. A 22 Street View-os kártyára 66 megnyitás ment: a „nincs galéria” hibának számított, és kétszer újrapróbálta.
- A 106 galéria-képes leadből 48-nak lett új terve (19 a lapon). ≥5 képpel régi terven ragadt 15 „render-kapu: az automata újrapróba kimerült” sor (az újratervező nem nézte), 5 egyszer már újratervezett lead („kétszer soha”), és 7 várt az új fő tervre.
- A tempó korlátja a fiók napi 300-as plafonja: a vak mérés megnyitásaival együtt betelt.

**Döntés (koordinátor, 12-01: „az A+B+C mehet egy csomagban”; a plafon marad):**
- **A · sorrend:** a galéria-sor a jóváhagyó lap sorait veszi elöl, a lap rendjében (6. pont).
- **B · kapu a lapon** (`galleryGate.ts`): a tulaj lapja csak azt a leadet mutatja, akinél a galéria-olvasás lezárult. Ha a galéria a terv UTÁN legalább annyi saját képet hozott, amennyi a saját képes tervhez kell, akkor csak az utána készült új tervvel.
  - Lezárt olvasásnak számít:
    - minden kimenet a leaden jelölve (`material.galleryAt` + `galleryResult`: `kep`, `nincs_kep`, `csak_partner`, `csak_streetview`, `nem_azonosithato`, `hiba3`; `maps-card-photos.mts`, a kép nélküliek `--settled` sorral);
    - vagy a galéria nem ennek a leadnek a lépése: nem no_site/outdated, fizetett Places-válasz van, vagy nincs mit megnyitni (se Maps-azonosító, se pin + település).
  - A lezáratlan lead nem vész el: a sora érintetlen, csak vár.
  - **Ha a galéria nem fut:** minden éles galéria-írás és minden tiszta lánc-kör frissíti a szívverést (`app_setting maps_gallery_heartbeat`). A plafonra váró, 0 kártyás kör is tiszta kör. Mérve 12-01: a gördülő 300/nap plafon 09:51–17:40 között állította a bejárást, és csak írásra vert szívveréssel a kapu 16:20-kor hamisan nyitott volna. Kézi STOP, élő kihívás-STOP vagy hibás kör nem ver. Ha 6 óránál régebbi, a kapu nyit, a lead a meglévő tervvel kerül a lapra, és a ház egyszer levelet kap (`stallWatch` „gallery”). Szívverés nélkül (a galéria sosem írt abba a DB-be: dev, scratch) nincs kapu.
- **Keret-alj (koordinátor, 12-01, a tulaj szabálya: „a kiküldés menjen, ne álljon”):** a kapu egy ország lapját sem viheti a napi kerete alá.
  - Ha egy országban kevesebb lezárt sor van a lapon, mint a napi kerete (`country.daily_quota`; élesen HU 100, HR 50) + 20%, a lap a még nem olvasottak legjobbjaival töltődik fel, a lap saját rendjében.
  - Ezek jelölést kapnak: „galéria még nem futott” (`PendingApproval.galleryPending`, a lap sorában látszik).
  - Ha a jóváhagyás előtt a galéria elég képet hoz, az újratervező visszaveszi a tervet (C), és a sor lekerül a lapról az új tervig.
  - A galéria előtti tervű (késői) sor sosem töltő: az új terve percek kérdése.
  - Vak mérés a mai lapsorokon (12-01, élesen olvasva, SQL-szinten; az app ezután még a render-kapu és a második terv szerint is szűr):
    - HR: 177 sor → 27 lezárt + 33 töltő = 60 (keret 50 + 20%), 117 vár;
    - HU: 387 sor → 0 lezárt + 120 töltő = 120 (keret 100 + 20%), 267 vár.
- **C · újratervezés:** a terv utáni, a saját képes tervhez elég galéria-kép új bizonyíték. Az újratervező ilyenkor:
  - visszaveszi a fotószabályon átmenő tervet is;
  - a „kimerült” sort is;
  - és az egyszer már tervezett leadet is a saját úton;
  - galéria-írásonként egyszer (`replan.gallery`).

**Igazolás (vakon, a mai éles állapoton, csak olvasva; a kód a valódi SQL-t fordította):**
- A lapon most 585 sor van. A kapuval 28 menne át, 557 várna a galériára, 0 a régi, galéria előtti terv miatt.
- Az új sor (8 mp): a lap-jegyzetű 680 tartott sor elöl (HR 198, HU 482), utána 2 345 más tartott sor; a 154 jóváhagyott `queued` sor a végén.
- Lezárás a már olvasott 208 kártyán:
  - képes 106 (az írás jelöli);
  - kép nélkül lezárva 102: csak partner 76, csak Street View 22, háromszor hibás 4.
  - Street View-nál ezentúl megnyitásonként 1, nem 3.
- Az új újratervező most 32 tartott sort venne vissza: 15 kimerült, 6 egyszer már tervezett, 0 olyan, amelynek a terve a fotószabályon átmegy.
- Scratch DB-n (`approval-chain-e2e.mts` ⑤, 21 eset, a keret-alj 6 esetével): várakozás, átengedés, újratervezés, idempotencia, a kapu nyitása és egyszeri riasztás leálláskor.

### Visszafordíthatóság
🔄
- A galéria-válasz egy `lead_places_cache` sor (`via = 'maps_gallery'`); a törlése után a lead a portálképeire esik vissza.
- A lánc-átállásnak saját `rollback`-je van: kiveszi a cron-sort és az új fájlokat; a profil és az eredmények maradnak.

### Elvetett
- **A Google belső fotó-végpontjának közvetlen hívása:** továbbra is elvetve (ADR-0509). Az olvasó csak azt olvassa, amit a megnyitott galéria mutat.
- **Gépi fiók-létrehozás (a modem SIM-jével):** a fiók a tulajé. A SIM az outreach feladója, nem kötjük egy kaparó fiókhoz.
