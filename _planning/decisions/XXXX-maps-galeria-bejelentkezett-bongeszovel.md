## ADR-XXXX — Lead-képek: a Maps-kártya teljes galériája bejelentkezett, tartós böngészőprofillal (az ADR-0509 „Elvetett: bejelentkezett böngésző” pontja visszavonva)

- **Dátum:** 2026-11-30
- **Státusz:** elfogadva (tulaj-döntés 2026-11-30: „Mindenképp kell. Növeli az elköteleződést.”; koordinátor `cit9b4690e3`, brief `maps-galeria-belepve-20261130`)
- **Felülírja:** ADR-0509 „Elvetett” szakaszának első pontját („Bejelentkezett böngésző a teljes galériához … nincs belépés”). Az ADR-0509 többi része érvényes: a kártya nyitóképe, a portál-pótlás és a vízjeles host kizárása marad.
- **Érinti:** `src/generator/placesCache.ts` (`via: "maps_gallery"`), `src/generator/generate.ts` (a galéria-válasz nem fizetett válasz), `scripts/maps-card-photos.mts` (`--via maps_gallery`, legfeljebb 40 kép, `material.placesPhotosAt`), `src/generator/mockRefresh.ts` (`replanUnfitQueue`: a terv után érkezett galéria-képek „késő” képek); lánc: `felderito/galeria.mjs`, `felderito/galeria_potlas.py`, `felderito/galeria.sh` (új), `atallas-galeria.sh`

### Mérve (2026-11-30, élesen olvasva)
- Okt. 5. óta a leadek Places-fotója 0 (a fizetős Places-fotó kivezetve, ADR-0413). Bejelentkezés nélkül a böngésző a kártyáról csak a nyitóképet kapja (ADR-0509).
- HR: 13 458 lead, ebből 1 795-nek van legalább 1 Maps-képe; 87/333-nak van legalább 5 használható képe. HU: 10-05 óta ~30 000 lead, Maps-kép 0.
- Tárolt Maps-azonosító (ftid, `sourceRefs.magellan`) a no_site/outdated leadek közül: HR 9 633/9 633, HU 10 303/23 562 (az e-mailesek közül 2 871/7 826).
- A galéria-sor élesen olvasva 19 404 lead (ftid van, nincs fizetett vagy galéria-válasz, még nem kerestük meg). Ebből a jóváhagyó lap előtt vár 1 111 (HR 199, HU 912), kész terve van 1 391-nek, terv nélküli e-mailes 582.
- Belépés erről a gépről: a Google belépőlapja Chrome for Testing + Xvfb mellett nem blokkol, az azonosító lépés lefut. A kijelentkezett profilt a „limited view” szöveg jelzi; ezt az olvasó felismeri és leáll.

### Döntés
1. **Dedikált fiók, tartós profil.** Egy csak erre a célra használt Google-fiók (nem outreach- és nem céges postafiók), saját `userDataDir`-rel (`~/.cache/maps-galeria-profile`), amit más nem használ. A belépést a gép végzi (`galeria.mjs login`, belépési adat: `~/.config/citoviso/maps-galeria-google.txt`, 600). A tulajtól csak a fiók adatai kellenek, és ha a Google kéri, egy jóváhagyás a telefonján.
2. **Galéria-olvasó.** A lead tárolt ftid-jével (`https://www.google.com/maps?ftid=…&hl=en`) megnyitja a kártyát, a galériát, és a galéria saját füleivel osztályoz:
   - „By owner” = a szállás saját fiókja → `places`;
   - „All” a fentiek nélkül = vendég → `guest` (§A.3, csak demóra);
   - a „Videos” és a „Street View & 360°” fül képei kiesnek: videó-állókép és gömbpanoráma nem oldal-fotó;
   - a partner-proxy (`/grass-proxy/`, Booking.com-vízjel, ADR-0509) kiesik, és ki sem íródik.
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
6. **Sorrend.**
   - (1) Akinek tartott kiküldési sora van: a gépi kapu vagy a jóváhagyás előtt áll.
   - (2) Akinek élő terve van.
   - (3) Terv nélküli e-mailes lead.
   - (4) Az összes többi.
   - Szakaszon belül HR és HU (minden nyitott piac) váltakozva, no_site előbb, a legkevesebb saját képű elöl.
   - Egyszer olvasott kártya 90 napig nem nyílik újra; a hibás olvasást legfeljebb háromszor próbálja.
7. **Lánc-bekötés.** Csak új fájlok és egy saját cron-sor (`*/20`, saját zár, memória-őr, STOP-fájl). Az élő lánc egyetlen fájlja sem változik. `atallas-galeria.sh check|go|rollback`.

### Igazolás
A vak mérés (≥ 40 új, eddig nem látott HR+HU lead: előtte/utána ≥ 5 saját kép aránya, átlagos képszám, partnerkép a kimenetben, tiltás/captcha, kártya/óra) a fiók belépése után fut. Az eredmény a zárójelentésbe és ide kerül.

### Visszafordíthatóság
🔄
- A galéria-válasz egy `lead_places_cache` sor (`via = 'maps_gallery'`); a törlése után a lead a portálképeire esik vissza.
- A lánc-átállásnak saját `rollback`-je van: kiveszi a cron-sort és az új fájlokat; a profil és az eredmények maradnak.

### Elvetett
- **A Google belső fotó-végpontjának közvetlen hívása:** továbbra is elvetve (ADR-0509). Az olvasó csak azt olvassa, amit a megnyitott galéria mutat.
- **Gépi fiók-létrehozás (a modem SIM-jével):** a fiók a tulajé. A SIM az outreach feladója, nem kötjük egy kaparó fiókhoz.
- **Kereséses kártya-találat a ftid nélküli HU leadeknek (13 259 lead):** név + cím alapján a rossz kártyát is megnyithatja. Külön döntés, nyitott kérdés.
