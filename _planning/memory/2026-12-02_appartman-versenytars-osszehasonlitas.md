# Appartman.hu versenytárs-elemzés — szolgáltatás, ár, referencia-oldalak, ügymenet (2026-12-02)

Brief: `~/rc-briefs/appartman-hu-20261202-175203.md` (tulaj: „nézd meg, mivel jobb, ügyesebb; hasonlítsd össze a mi ügymenetünkkel”).
Forrás: appartman.hu (főoldal, /pricing élő árválasztó Playwrighttal, /about, /channel-manager, /ntak-viza…), az ÁSZF PDF
(`Appartman-ASZF.pdf`, díjtáblázat 2025-09-15), 6 referencia-oldal + a demó (`mintaapartman.hu`) asztali + mobil képernyőképpel,
a mi éles árlistánk (éles `pricing_config` / `package_module` / `module_price`, csak SELECT) és a 11-05-i konverzió-elemzés.
⚠️ A brief szövege „apartment.hu”-t ír, a címe Appartman.hu — ez az Appartman (szálláshelykezelő szoftver). Az **apartman.hu** egy
foglaló-PORTÁL (5 950 Ft + áfa/hó vagy jutalék, lásd MEMORY 11-13), nem honlap-készítő; az nem versenytárs, hanem lead-forrás.

## 1. Mi az Appartman

- **Appartman PMS Technologies Kft.**, 3557 Bükkszentkereszt, Dózsa u. 2. · cg. 05-09-034686 · hello@appartman.hu · +36 30 382 4421.
  Alapítók: Mátyás Krisztián (maga is szállásadó volt) és Bence; webdizájn-múlt; a Covid alatt indult „Szállásadók Szakmai
  Közössége” Facebook-csoportból nőtt ki. 7 fős csapat, „több száz ügyfél” (saját állítás), „Az Év Technológiai megoldása”
  különdíj 2024 (saját oldalon). ÁSZF: rendelkezésre állás **90 %**, kártérítés max. 2 havi díj.
- **Termék: szálláshelykezelő (PMS), amelynek a honlap csak egy modulja.** Négy láb: ① Channel Manager (API-s, valós idejű szinkron
  Szállás.hu / Booking / Airbnb / Agoda / Expedia / Vrbo / Hostelworld / Travelminit + ~100 kisebb OTA; ár- és foglalási adat-szinkron,
  csatornánkénti felár), ② saját foglalási rendszer (iFrame/link, szezon- és hétvégi ár, min. éjszaka, kupon, extrák, automatikus
  e-mailek, Stripe-előleg, köszönő-oldalas konverziómérés), ③ **NTAK + VIZA adatszolgáltatás** okmányolvasóval, távoli vendég-adatbekérővel,
  automatikus napi zárással, IFA-statisztikával, ④ weboldal-varázsló (3 sablon, aloldalak, Google-vélemények, GTM/Meta Pixel, GDPR-süti,
  saját domain, tárhely az árban). Plusz Billingo / Számlázz.hu, Pricelabs / RoomPriceGenie integráció, jogosultságkezelés (takarító).
- **Ügymenet (inbound, önkiszolgáló + emberi segítség):** SEO/blog („Akadémia”, ügyfél-interjúk), YouTube-oktatóvideók, FB-közösség →
  14 napos ingyenes próba (regisztráció a foglalas.appartman.hu-n) → a szállásadó MAGA viszi be az adatait, választ sablont →
  ingyenes ~45 perces online beállítási hívás + magyar chat-ügyfélszolgálat → havi/éves díj Stripe-on. Nincs hűségidő, bármikor
  lemondható, szezonon kívül Startra váltva „szüneteltethető”; újracsatlakozás 35 000 Ft + áfa.

## 2. Áraik (nettó, + áfa; élő /pricing 2026-12-02 = ÁSZF díjtáblázat 2025-09-15)

| lakóegység / szálláshely | Start havi | Start éves (havi egyenérték) | Pro havi | Pro éves (havi egyenérték) |
|---|---|---|---|---|
| 1–2 | 6 500 Ft + **1,9 % jutalék** | 60 000 Ft/év (5 000) + 1,9 % | 15 000 Ft | 138 000 Ft/év (11 500) |
| 3–5 | 8 500 + 1,9 % | 78 000 (6 500) + 1,9 % | 26 500 | 234 000 (19 500) |
| 6–10 | 15 000 + 1,9 % | 138 000 (11 500) + 1,9 % | 31 500 | 282 000 (23 500) |
| 11–20 | 20 000 + 1,9 % | 180 000 (15 000) + 1,9 % | 43 500 | 390 000 (32 500) |
| 21– | egyedi | egyedi | egyedi | egyedi |

- Start: channel manager max 1 csatorna; a jutalék a saját rendszeren, az adminban felvitt ÉS a channel managerrel kötött
  portálokról jövő foglalás értéke után (iCal és zárolás után nem); lemondott foglalás a havi díjig csökkenti az alapot.
- Pro: 0 % jutalék, max 3 csatorna, Stripe, számlázás-integráció, dinamikus árazás. All-in: egyedi ár (marketing, hirdetés, fotózás).
- Teljes körű beállítás 120 000 Ft + áfa/alkalom (11 egységtől kötelező). Harmadik fél: Stripe 1,5 % + 85 Ft/tranzakció,
  Billingo 3 080 Ft + áfa, Számlázz.hu 1 690–2 690 Ft + áfa/hó. Éves fizetés −25 %. Az /pricing alapból az ÉVES (kedvezményes)
  havi egyenértéket mutatja.

## 3. A referencia-oldalaik (mérve 2026-12-02, Chromium 1366 px + 390 px)

Appartman-építős (Next.js, `appartman.b-cdn.net`): mintaapartman.hu (demó), egedcottage.hu, pedalporta.hu, szepapamhaza.hu.
NEM Appartman-építős, csak a foglalómotor: villalena.hu (WordPress, 11,7 MB), bonneviecottage.hu (WP + AIOSEO), velegikalandtanya.hu (WP).
A 15 logós referenciából tehát több a saját/WordPress-honlap, az Appartman csak a foglalást adja.

Ami az Appartman-oldalakon JÓ (és nálunk hiányzik vagy gyengébb):
- **SEO-alap rendben:** cím `Név | jellemző, jellemző szállás, Település | hivatalos webhely`, meta description, `Hotel` + `FAQPage` + `ItemList`
  JSON-LD, **hreflang 8 nyelv** (hu, en, es, it, de, pl, ro, sk) minden oldalon alapból (a fordítás minőségét nem mértem).
- **Google-értékelés a fejlécben** („4,7/5 · 39 értékelés · Eger”), naptár + vendégszám-választó A HŐSBEN, lakóegység-kártyák
  „48 000 Ft/éj-től” árral és felszereltség-címkékkel, **„Fő tudnivalók”** blokk (lemondási feltétel, fizetési módok — SZÉP-kártya
  is —, IFA, előleg), **Házirend** (érkezés/távozás, kisállat, dohányzás, buli), GYIK, ajándékkártya, Elhelyezkedés.
- Gyors és könnyű: 1,9–4,3 MB, 80–160 kérés, 5–6 s hideg betöltés a mi gépünkről; mobilon hibátlanul tördel.
Ami GYENGE náluk:
- **Minden oldal ugyanaz a sablon** (3 sablon, azonos szerkezet, azonos betű): a 4 mért oldal csak színben és képben tér el;
  nincs egyedi arculat, nincs mozgó hős, nincs a szállásra szabott „mag”-szekció. A demón Lorem ipsum és üres szürke térkép-blokk
  (a térkép sütielutasításkor nem jelenik meg — a mért élő oldalakon is üres maradt).
- A lábléc és a demó fejléce a szoftvert reklámozza („Appartman szálláshelykezelő szoftver”, „Készítsd el saját foglalási oldalad”).
- **A szállásadónak kell dolgoznia:** regisztráció, adatbevitel, sablon, 45 perces hívás. Nincs kész terv előre, nincs hideg megkeresés.

## 4. Összevetés a mi ügymenetünkkel

| | Appartman | Citoviso (éles, 2026-12-02) |
|---|---|---|
| Mit ad el | PMS: channel manager + foglalás + NTAK/VIZA + honlap | Honlap + láthatóság (SEO, GBP-terv), modulos; iparág-agnosztikus, nemzetközi (HR, IT, ES…) |
| Belépő ár (1–2 egység) | Start 6 500 Ft + 1,9 % / Pro 15 000 Ft + áfa | Alap 2 780 / Ajánlott 4 740 / **Teljes 7 000 Ft** (AAM, nincs áfa); a díj a honlapra szól, nem egységenként |
| Domain | saját domaint a szállásadó veszi | .hu domain az Alapban, 12 havi hűség, 1 000 Ft/hó végződésenként ha nem tartalmazza |
| Próba | 14 nap, regisztráció, üres rendszer | 14 nap Teljes, a KÉSZ tervvel |
| Foglalás | valós idejű API-szinkron, Stripe-előleg, kupon, automata levél | naptár + iCal-szinkron (Booking/Szállás.hu/Airbnb), érdeklődő-űrlap; előleg/fizetés NINCS |
| NTAK / VIZA / számlázás a vendégnek | van (okmányolvasó, napi zárás, Billingo/Számlázz) | NINCS |
| Emberi segítség | chat + 45 perces hívás, FB-közösség, Akadémia | nulla humán (doktrína), KB + Segítő |
| Ügyfélszerzés | inbound (SEO, blog, videó, közösség) | outbound hideg mock (2 472 kiküldött, 4 fizetés, 1 aktív előfizetés, 13 próba élesen 12-02) |
| Elköteleződés | nincs hűségidő, szüneteltethető | domain-hűség 12 hó, kötbér |
| Honlap egyedisége | 3 sablon, egyforma oldalak | egyedi arculat a képekből, mozgó hős, tényhű mag |
| Nyelvek | 8 hreflang alapból | HU + Bábel-fordítás, többnyelvű modul 4 990–7 990 Ft/hó |

**Hol jobb az Appartman:** a szállásadó NAPI kínjait fedi (NTAK-jelentés, portál-naptárak összehangolása, előleg beszedése, számla) —
ez az, amiért havi 15–30 ezer forintot is kifizetnek; a honlapja mellékterméke a rendszernek. Közösség + bizalom (saját szállásadó alapító,
FB-csoport, interjúk, videók). SEO-alap és „Fő tudnivalók / Házirend / GYIK” tartalom a generált oldalon.
**Hol jobbak vagyunk:** nulla munka a szállásadónak (kész, személyre szabott terv ELŐRE), egyedi kinézet, ár (a Teljes 7 000 Ft ≈ az ő
jutalékos Startjuk), iparág- és országfüggetlenség; ők csak magyar szállásnak, magyar NTAK-kal.
**Kockázat:** a leadjeink ~15 %-ánál látunk nagy portált (12-02 mérés) — ezeknek az Appartman többet ad; a többi 85 %-nak a mi
„kész honlap + láthatóság” az út. Az Appartman-ügyfél a mi mockunkra nem vált (ott már a PMS a horog).

## 5. Olcsón átvehető tőlük (javaslat, döntés a tulajé)
1. Generált oldal: `… | hivatalos webhely` cím, `FAQPage` + `ItemList` JSON-LD a Hotel mellé, hreflang a meglévő nyelvekre.
2. „Fő tudnivalók” + „Házirend” blokk (lemondás, fizetési mód, IFA, előleg, érkezés/távozás, kisállat) — nálunk a `hours` 100 Ft-os
   modul csak az érkezést adja; ez a tartalom a vendégnek dönt, és portál-adatból tényhűen kitölthető.
3. Google-értékelés a fejlécben (van `reviews` modulunk, de nem a hősben).
4. A hideg levélben kimondani, ami nálunk nincs és náluk van: „nem PMS, nem NTAK — a honlap és a láthatóság”; a portálos leadnek
   az iCal-szinkront előre.

Képernyőképek: `assets/design-refs/_drafts/appartman/` (land törli) és a scratchpad; a mért adatok a jegyzetben.
