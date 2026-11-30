## ADR-0518 — Lead-képek: a Maps-kártya teljes galériája bejelentkezett, tartós böngészőprofillal (az ADR-0509 „Elvetett: bejelentkezett böngésző” pontja visszavonva)

- **Dátum:** 2026-11-30
- **Státusz:** elfogadva (tulaj-döntés 2026-11-30: „Mindenképp kell. Növeli az elköteleződést.”; koordinátor `cit9b4690e3`, brief `maps-galeria-belepve-20261130`)
- **Felülírja:** ADR-0509 „Elvetett” szakaszának első pontját („Bejelentkezett böngésző a teljes galériához … nincs belépés”). Az ADR-0509 többi része érvényes: a kártya nyitóképe, a portál-pótlás és a vízjeles host kizárása marad.
- **Érinti:** `src/generator/placesCache.ts` (`via: "maps_gallery"`), `src/generator/generate.ts` (a galéria-válasz nem fizetett válasz), `scripts/maps-card-photos.mts` (`--via maps_gallery`, legfeljebb 40 kép, `material.placesPhotosAt`), `src/generator/mockRefresh.ts` (`replanUnfitQueue`: a terv után érkezett galéria-képek „késő” képek); lánc: `felderito/galeria.mjs`, `felderito/galeria_potlas.py`, `felderito/galeria.sh` (új), `atallas-galeria.sh`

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
   - (1) Akinek tartott kiküldési sora van: a gépi kapu vagy a jóváhagyás előtt áll.
   - (2) Akinek élő terve van.
   - (3) Terv nélküli e-mailes lead.
   - Szakaszon belül HR és HU (minden nyitott piac) váltakozva, no_site előbb, a legkevesebb saját képű elöl.
   - Egyszer olvasott kártya 90 napig nem nyílik újra; a hibás olvasást legfeljebb háromszor próbálja.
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

### Visszafordíthatóság
🔄
- A galéria-válasz egy `lead_places_cache` sor (`via = 'maps_gallery'`); a törlése után a lead a portálképeire esik vissza.
- A lánc-átállásnak saját `rollback`-je van: kiveszi a cron-sort és az új fájlokat; a profil és az eredmények maradnak.

### Elvetett
- **A Google belső fotó-végpontjának közvetlen hívása:** továbbra is elvetve (ADR-0509). Az olvasó csak azt olvassa, amit a megnyitott galéria mutat.
- **Gépi fiók-létrehozás (a modem SIM-jével):** a fiók a tulajé. A SIM az outreach feladója, nem kötjük egy kaparó fiókhoz.
