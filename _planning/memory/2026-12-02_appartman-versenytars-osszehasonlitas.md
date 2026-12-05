# Appartman.hu versenytárs-elemzés — cég, termék, árak, szerződés, marketing, referencia-oldalak, ügymenet (2026-12-02, teljes riport)

Brief: `~/rc-briefs/appartman-hu-20261202-175203.md` (tulaj: „nézd meg, mivel jobb, ügyesebb; a referencia-honlapjait is; hasonlítsd össze a mi ügymenetünkkel”).
Első, rövid változat ugyanezen a napon landolt (`3e7854bb`); a tulaj kevesellte („Ennyi???”), ez a teljes riport váltja.

**Forrás és módszer (minden csak olvasás, regisztráció és űrlapküldés nélkül):** appartman.hu mind a 121 sitemap-oldala letöltve; az
árválasztó és a GYIK Playwrighttal renderelve mind az 5 egységsávban; ÁSZF v1.4 (2025-09-15), adatkezelési tájékoztató és
adatfeldolgozói lista PDF-ből; a regisztrációs és belépő oldal mezői kiolvasva (nem beküldve); Akadémia (Ghost) sitemap, YouTube,
LinkedIn, cégadatbázisok (Opten, Nemzeti Cégtár, Companywall, Cégcontrol); **24 referencia-szállás** honlapja feloldva és lemérve
asztali 1366 px + mobil 390 px nézetben (145 képernyőkép); a demó (`mintaapartman.hu`) és egy élő ügyféloldal (`egedcottage.hu`)
foglalási folyamata a fizetési lépésig végigkattintva; a mi oldalunk a kódból (`src/`), az ADR-ekből és az éles DB-ből (csak SELECT).
Ami nem volt igazolható, az **[nem igazolt]** jelet kapott. Nyers anyag a session scratchpadjében (`app2/{inventory,sites,terms,ours}/REPORT.md`).

⚠️ A brief „apartment.hu”-t ír, a címe Appartman.hu. Az **apartman.hu** egy foglaló-PORTÁL (5 950 Ft + áfa/hó vagy jutalék, nálunk
69 lead forrása, MEMORY 11-13) — az nem versenytárs, hanem lead-forrás. Ez a riport az Appartmanról szól.

---

## 0. Vezetői összefoglaló

1. **Az Appartman nem honlap-készítő, hanem szálláshelykezelő (PMS)**, amelynek a honlap csak egy modulja. Azért fizetnek neki havi
   nettó 6 500–43 500 Ft-ot (+ áfa, + jutalék), mert a szállásadó NAPI kínjait veszi le: NTAK/VIZA-jelentés okmányolvasóval, a
   Booking/Szállás.hu/Airbnb naptárak összehangolása API-n, előleg-beszedés Stripe-on, számla Billingóval. A honlap ebben „ráadás”.
2. **Amiben tényleg jobb:** a foglalási folyamat (4 lépés, előleg-zárolás, SZÉP-kártya, kupon, extrák, 5 automata levél), a
   bizalomépítés (szállásadó-alapító, saját Facebook-csoport, 150 cikkes Akadémia, 12 videós ügyfél-interjú, díj, 9 név szerinti
   vélemény, Kft + befektetők), az önkiszolgáló belépés emberi hátországgal (4 mezős regisztráció, chat, Calendly-demó, 45 perces
   beállítás, 59+62 súgócikk), és a generált oldal SEO-alapja (`hivatalos webhely` cím, Hotel+FAQPage+ItemList JSON-LD, 8 nyelv
   hreflang, Google-értékelés a fejlécben, Fő tudnivalók / Házirend / GYIK blokk).
3. **Amiben gyenge, és mi jobbak vagyunk:** a honlap-termék. A 24 referenciából csak **8** készült az ő varázslójukkal; a 8 oldal
   egyetlen szerkezet három bőrben, egyedi szekció nélkül; üres térkép-doboz, nincs lazy-load (6–10 MB oldalak), sitemap/robots 403,
   a fordítás csak a felületre vonatkozik, a tulaj szövege magyar marad, a német oldalon angol maradékok; mobilon nincs állandó CTA; a
   süti-modál letakarja a lapot; minden ügyféloldalon az Appartman jelvénye és az Appartman Kft. ÁSZF-je. A szállásadónak dolgoznia
   kell (regisztráció, adatbevitel, „25 perc” + 45 perces hívás). Nálunk a kész, egyedi arculatú oldal ELŐRE megvan, nulla munkával.
4. **Ár:** 1–2 egységre a mi Teljes csomagunk (7 000 Ft/hó, áfa nélkül, éves 70 000) a Startjuk alá megy (éves 60 000 + 1,9 % jutalék
   + áfa = ~137 000 Ft egy 2,5 M Ft-os forgalmú szállásnál), a Pro (175 000 bruttó) két és félszer drágább. A Start jutaléka a Booking
   jutaléka FÖLÖTT jön, a lemondott foglalás után is, a fiók törlése után is; újracsatlakozás 35 000 Ft + áfa; rendelkezésre állás 90 %.
5. **Cég:** Appartman PMS Technologies Kft., Bükkszentkereszt/Miskolc, 2021; 2025: 54–82 M Ft bevétel, **−24 M Ft** eredmény, 2–4
   bejelentett fő (honlap: 7); tulajdonosok közt BNL Start Partners, OXO Labs, Hotrun Holdings (kockázati tőke), 28,8 M Ft startup-pályázat.
   Most **B2B értékesítőt és customer success-t vesz fel** (hideghívás, RO/SK/PL nyelv, többegységes szállások): kifelé és felfelé megy.
   Nemzetközi tükörmárka: GoDirect (7 nyelv, affiliate 30 %).
6. **Ügymenet:** ők inbound (SEO, Akadémia, videó, közösség) + önkiszolgáló regisztráció + emberi segítség; mi outbound hideg mock
   (élesen 2 472 e-mail → 702 mock-megnyitás → 13 próba → 4 fizetés → 1 aktív előfizetés), nulla humán. A két ügyfélkör csak részben fedi
   egymást: aki már portálon van és NTAK-kal küzd (a leadjeink ~15 %-a), annak ő többet ad; a portál nélküli 85 %-nak a mi „kész
   honlap + láthatóság” utunk az egyetlen, amihez nem kell dolgoznia.
7. **Átvehető olcsón** (5. fejezet): `hivatalos webhely` cím, FAQPage/ItemList JSON-LD, Fő tudnivalók + Házirend + GYIK blokk
   (portál-adatból előtöltve, adminban szerkeszthető), Google-értékelés a fejlécben, naptár a hősben, fizetési módok (SZÉP) szövegként,
   és a hideg levélben kimondani, mi NEM vagyunk (PMS) és mi igen. **Döntést igényel:** az éles domain-hűség 1 hónap, az ADR-0109 12-t mond.

---

## 1. A cég

| adat | érték | forrás |
|---|---|---|
| cég | Appartman PMS Technologies Kft., 3557 Bükkszentkereszt, Dózsa u. 2.; ügyfélfogadás 3525 Miskolc, Kazinczy u. 32. | ÁSZF |
| cg. / adószám | 05-09-034686 / 27441792-2-05; TEÁOR 5829; jegyzett tőke 3–5 M Ft | ÁSZF, Opten |
| alapítás | 2021-09-09 | Cégcontrol, Companywall |
| ügyvezető, alapítók | Mátyás Krisztián (maga is szállásadó volt) és Bezerédy Bence (webdizájn-múlt); a Covid alatt indult „Szállásadók szakmai közössége” FB-csoportból | /about, cégtár |
| tulajdonosok | Mátyás K., Bezerédy B., **BNL Start Partners Kft., OXO Labs Zrt., Hotrun Holdings Zrt.** (arányok [nem igazolt]) | Companywall |
| pályázat | 2020-1.1.4-STARTUP/BNL-004, támogatás 28,8 M Ft, összköltség 36 M Ft (2021-11 – 2022-07) | /palyazat |
| létszám | honlap „7 fős csapat”; Nemzeti Cégtár 3–4; Companywall 4 (2023) → 2 (2024) → 2 (2025); LinkedIn 2–10, 5 profil | |
| pénzügy | 2023: 37,3 M bevétel / −20,6 M eredmény; 2024: 39,5 M / +4,3 M; **2025: 54,2 M nettó árbevétel (Opten) ill. 82,4 M összes bevétel (Companywall) / −23,8 M; saját tőke 102 M** (ugrás → tőkeemelés [következtetés]) | cégtárak |
| ügyfélszám | „több száz ügyfél” (saját állítás, szám nincs); 54 M/év ÷ ~11 000 Ft/hó átlagdíj ≈ **~400 fizető szálláshely [becslés]** | /pricing, /about |
| díj | Az Év Honlapja 2024 — „Az Év Technológiai megoldása” **különdíj** (fődíj másé); 2025-ben neveztek, nem nyertek | azevhonlapja.hu |
| nemzetközi | **GoDirect** (godirect.website, 7 nyelv: „1,9 % commission or min. €17/property/month”, setup €320 11 egységtől, újracsatlakozás €90), affiliate 30 % 6 hónapig | /become-an-affiliate |
| karrier | **Customer Success Specialista** (onboarding, chat/e-mail/telefon, Akadémia-írás, lemorzsolódás-megelőzés, upsell; előny RO/SK/PL) és **Értékesítési tanácsadó B2B SaaS** (hideghívás, demó, MiniCRM/HubSpot, „többegységes szálláshelyek … itthon és a környező országokban”) | /karrier |

**Olvasat:** veszteséges, befektetői pénzből növekvő startup, amely a tartalom-marketinget már megcsinálta, és most **outbound
értékesítést** és **nemzetközi (RO/SK/PL) + többegységes** irányt épít. Ez a két irány a miénkkel METSZ: mi is outbound vagyunk, és mi is
megyünk HR/IT/ES felé — de ők hívnak (ember), mi levelet küldünk (gép).

## 2. A termék — teljes funkcióleltár

Pozicionálás szó szerint: „Szállásadók univerzális szálláshelykezelő szoftvere — Channel Manager, foglalási rendszer, weboldal-varázsló és
NTAK–VIZA adatszolgáltatás egy helyen. Kevesebb macera, több foglalás – nem csak a hoteleknek.” USP-hármas minden oldalon: „Egyszerű
regisztráció, ingyenesen segítünk a beállításokban · Chaten elérhető, magyar nyelvű ügyfélszolgálat · Modern, folyamatosan fejlődő felület”.

### 2.1 Channel Manager
API-s, „másodpercek alatt” szinkron Szállás.hu / Booking / Airbnb (iCal „4–48 óra” ellenpéldaként); árak és foglalási szabályok szinkronja;
**csatornánkénti %-os felár** („te szabod meg, melyik közvetítőn mennyiért”); foglaló-adatok átvitele; meglévő foglalások áthozhatók
regisztrációkor; Start max. 1, Pro max. 3 csatorna, All-in korlátlan; a csatorna-beállítás ingyenes (~45 perces online megbeszélés).
OTA-lista: 8 kiemelt (Szállás.hu, Booking, Airbnb, Agoda, Travelminit, Expedia, Vrbo, Hostelworld) + **485 név** „további támogatott”
(köztük „Google Hotel Ads through Channex.io” → a háttér valószínűleg Channex [következtetés]). 2026-os changelog: **Üzenetek
integráció** (Booking + Airbnb üzenetek egy helyen, 3 hónap ingyen).

### 2.2 Foglalómotor
Beágyazás iFrame/HTML/link (WordPress, Webnode, Facebook, Google Cégem); szín/betű illesztés; **szabad/foglalt napok vendégszám
alapján**; ársávok létszámra, egységre, vendégéjszakára; szezon, hétvégi ár, min. éjszaka, érkezési nap, gördülő előre-foglalhatóság,
felkészülési idő; **kupon** (publikus/privát, %-os, napszak-korlát), automatikusan érvényesülő kedvezmény; **extrák** (reggeli/fő/éj,
takarítás, transzfer); **Stripe-előleg** (50 %, zárolás, csak a tulaj visszaigazolása után terhelés; Apple/Google Pay), **SZÉP-kártya**
(OTP/K&H/MBH) és átutalás mint „más mód”; manuális visszaigazolás opció; 5 automata e-mail (visszaigazolás, érkezés előtti,
be-/kijelentkezés, értékeléskérés); konverziómérés köszönő-oldallal; linkelhető ajánlatok; gyermekkorok; IFA külön soron.

### 2.3 Weboldal-varázsló
„Weboldal percek alatt” / „25 perc alatt”; 3 sablon (máshol 4; 2026-11-10 óta „Otthonos, Luxus, Vízparti”), „8 betűtípus, végtelen szín”;
max. 5 aloldal fix típusokból (Galéria, Rólunk, Programok, Egyéb/Ajándékkártya); drag-and-drop elemsorrend; nyelvenként egyedi meta
cím/leírás; sötét mód; mobil-külön hero kép/videó; Google-vélemények szinkronizálva; GTM / Meta Pixel / Google Ads; Consent Mode v2
sütisáv; sablon adatkezelési tájékoztató („nem kell fizetned egy jogásznak”); tárhely az árban; saját domaint a szállásadó hozza.
Összehasonlító landing Webnode és WordPress ellen.

### 2.4 NTAK + VIZA
„Hivatalos NTAK szoftverszolgáltató”; **távoli okmányadat-bekérő** e-mail-linken (app nélkül, csoportos link), okmányolvasás szoftveresen
(Regula, bármely nemzetiségű igazolvány/útlevél); automatikus napi zárás; **IFA-statisztika** településenként; 8 lakóegység/16 férőhely
felett is; privát zárolás NTAK nélkül. Ez a modul az, ami **egyetlen más honlap-készítőnél sincs**, és ami miatt magyar szállásadó
havi díjat fizet.

### 2.5 Számlázás, egyéb
Billingo / Számlázz.hu: előtöltött számla, IFA-kalkuláció, NAV automatikus; díjbekérő/előleg/végszámla a súgóban; Pricelabs /
RoomPriceGenie dinamikus árazás; jogosultságkezelés (admin, **takarító**, takarítási naptár) béta; több szállás egy appban; PWA
push-értesítés; 25 changelog-tétel 2026-09-17 és 11-30 között (**heti tempó**). NINCS: SMS, smart lock, bevétel-riport, ajándékkártya-modul
(csak szöveges blokk az oldalon).

## 3. Árak (nettó, + 27 % áfa; élő /pricing 2026-12-02 = ÁSZF-díjtábla)

Az oldal alapból az **éves** (−25 %) havi egyenértéket mutatja, kapcsolóval vált havira.

| lakóegység / szálláshely | Start havi | Start éves (havi egyenérték) | Pro havi | Pro éves (havi egyenérték) |
|---|---|---|---|---|
| 1–2 | 6 500 Ft + **1,9 % jutalék** | 60 000 Ft/év (5 000) + 1,9 % | 15 000 Ft, 0 % | 138 000 Ft/év (11 500) |
| 3–5 | 8 500 + 1,9 % | 78 000 (6 500) + 1,9 % | 26 500 | 234 000 (19 500) |
| 6–10 | 15 000 + 1,9 % | 138 000 (11 500) + 1,9 % | 31 500 | 282 000 (23 500) |
| 11–20 | 20 000 + 1,9 % | 180 000 (15 000) + 1,9 % | 43 500 | 390 000 (32 500) |
| 21– | egyedi | egyedi | egyedi | egyedi |

- **Start vs Pro különbség CSAK:** valós idejű szinkron a közvetítők felé (Start ✗), csatornaszám 1 vs 3, Stripe (Start ✗), számlázás-integráció
  (Start ✗), dinamikus árazás (Start ✗). Minden más (NTAK, varázsló, foglalómotor, kupon, extrák, levelek) a Startban is benne van.
- **All-in:** egyedi ár, 0 % jutalék = Pro + ügynökségi marketing (stratégia, egyedi webfejlesztés, FB/IG/Google hirdetés, tartalom, fotó/videó).
- **Jutalék-alap (Start):** a saját motoron, az adminban felvitt ÉS a channel managerrel kötött portálokról jövő foglalás értéke → a Booking
  12–18 %-a FÖLÖTT még 1,9 %; iCal és zárolás után nem. Lemondott foglalás után is jár, csak a havi díj mértékéig írják jóvá; a foglalás
  után törölt fióknál is esedékes a leutazás utáni fordulónapon (ÁSZF 8.; a GYIK a beérkezés hónapját mondja — ellentmondás).
- **Egyéb költségek:** teljes körű beállítás 120 000 Ft + áfa/alkalom (11 egységtől kötelező); **újracsatlakozás 35 000 Ft + áfa**
  (szüneteltetés = Startra váltás, de lemondás utáni visszatérésnél fizetendő); Stripe 1,5 % + 85 Ft/tranzakció; Billingo 3 080 Ft + áfa;
  Számlázz.hu 1 690 + 2 690 Ft + áfa/hó; fizetős webinár 15 000 Ft + áfa (ügyfélnek 3 000). Elavult, de élő oldal: „1,9 %, min. 3 500 Ft;
  weboldal 4 500 Ft” (/how-godirect-works).

**Példaszámítás — 1–2 egységes szállás, 2,5 M Ft/év foglalási érték a rendszeren át (bruttó, a kis szállásadó áfát nem igényel vissza):**

| | nettó/év | bruttó/év |
|---|---|---|
| Appartman Start, havi | 78 000 + 47 500 = 125 500 | **159 385** |
| Appartman Start, éves | 60 000 + 47 500 = 107 500 | **136 525** |
| Appartman Pro, havi | 180 000 | 228 600 |
| Appartman Pro, éves | 138 000 | **175 260** |
| Citoviso Teljes, éves (2 hónap ingyen) | 70 000 | **70 000** (AAM) |
| Citoviso Teljes, havi | 84 000 | 84 000 |
| Citoviso Ajánlott / Alap, éves | 47 400 / 27 800 | ugyanannyi |

5 M Ft forgalomnál a Start éves 196 850 Ft bruttó. A Stripe-előleg díja ezen felül. Vagyis **a mi legdrágább csomagunk az ő legolcsóbbjának
a fele**, de ők ezért PMS-t adnak, mi honlapot + láthatóságot — nem ugyanazt a munkát végzi a két díj.

## 4. Szerződéses feltételek (ÁSZF v1.4, 2025-09-15) — ügyfélbarát és ügyfél-ellenes

**Ügyfélbarát:** nincs minimum futamidő, azonnali hatályú felmondás az adminból; 14 napos próba **kártya nélkül**; regisztráció 4 mező
(vezetéknév, keresztnév, e-mail, jelszó) vagy Google-fiók, cégadat/telefon/szállásadat nélkül, egy elmosott, kitöltött demó-admin fölött
(a termék „látszik” regisztráció előtt); szezonon kívül Startra visszaváltás a fiók és a honlap megtartásával; éves −25 %; tárhely az
árban; GDPR-ban rendes adatfeldolgozói szerződés (EU-s tárolás: AWS Luxembourg + Azure Írország; kilépéskor a személyes adatok
visszajárnak); külső díjak nyíltan a GYIK-ban.

**Ügyfél-ellenes / támadható pontok (szó szerint):**
1. „A Rendszer rendelkezésre állása **90 %**. … folyamatos hozzáférést nem biztosít, az ezzel kapcsolatos felelősségét kizárja” (~3 nap/hó kiesés jóváírás nélkül).
2. „…szétkapcsolás és újrakapcsolás esetén – **35.000 Ft + ÁFA / alkalomba** kerül.”
3. „…nem jogosult az Appartman.hu rendszerének a használatára **beleértve az Üzemeltető által létrehozott weboldalt**” — kilépéskor a honlap nem vihető, exportról egy szó sincs, minden tartalom/kód a szolgáltató szellemi tulajdona; **a domainről az ÁSZF hallgat**.
4. „Az ÁSZF mindenkori módosításai … a közzététel időpontjától kezdődően hatályos” — ár- és feltételváltozás azonnal, értesítési idő és rendkívüli felmondás nélkül.
5. Felelősség „**legfeljebb a … havidíj kétszerese** erejéig”, elmaradt haszon kizárva — egy túlfoglalás vagy NTAK-hiba kára ennek a sokszorosa.
6. „A lemondott foglalások a tárgyhavi jutalékalapot csökkentik **maximum a havi előfizetési díj mértékéig**.”
7. Jutalék akkor is, ha a szállásadó a foglalás után, de a leutazás előtt törli a fiókját.
8. Telefonos ügyfélfogadás „**hétfő 10–11**”; panaszra 15 (+15) nap; hiba-SLA nincs; telefonos támogatás csak a (honlapon nem is hirdetett) Max csomagban.
9. A szolgáltató 15 napos határidővel felmondhat, ha a szállásadó „bármely okból … már nem jogosult”.
10. Az Üzemeltető jogosult a szállást a Google Vacation Rentals / Google Travel felületén megjeleníteni (jog, nem opció).

**Minőség-jelek:** „június 31.-én esedékes”; nem létező 14–15. pontra hivatkozás; az ÁSZF-ben kért születési adatok a valódi űrlapon
nincsenek; a JSON-LD GYIK egyik válasza angol; az adatkezelési tájékoztatóban **kitöltetlen helyőrző** („<Kontakt személy neve, postai
cím, e-mail>”); a honlap GA/GTM/Google Ads/Meta Pixel/Hotjar/Intercom/OptiMonk/CookieYes/Trustindex/Tally/Plausible/Calendly
eszközöket tölt, az adatfeldolgozói listán csak Regula, AWS, Azure (+ a tájékoztatóban Hotjar, Meta) szerepel.

## 5. A marketing-gépezet (ez az, ami „ügyesebb”)

| csatorna | mérve 2026-12-02 |
|---|---|
| **Akadémia** (akademia.appartman.hu, Ghost; a szallasadok.com ide mutat) | **150 cikk** 2023-06 → 2026-11-29; 2026-ban **63** (2026-06 óta havi 5–14 = heti ritmus); kategóriák: Vendégszerzés 75, Hatékonyság/admin 47, Jog 23, Hírek 10, Számlázás 9, NTAK 8, Minősítés 6…; szerző 111-ből Mátyás Krisztián |
| ügyfél-interjúk | **12** (Velegi Kaland Tanya, Lámpás az Úton, Tábornokhoz, Bándi Kuckó, Molla Villa, Söréttorony, Három Dió, Noszvaj, Halháza, Haluza, Gyepszél, Bükk Hill Garden) — mind YouTube-videóval |
| régi blog | 26 cikk 2021–2024, átköltözött az Akadémiára |
| **YouTube** @appartmanHQ | 227 feliratkozó, **130 videó**, 68 551 megtekintés (2021-12 óta); legnézettebb 1,6 ezer |
| Facebook | saját oldal + „Szállásadók szakmai közössége” csoport (alapító = admin); taglétszám **[nem igazolt]** (login-fal) |
| LinkedIn | 2–10 fő, 5 profil |
| súgó | appartman.hu/help **59 cikk** 11 kategória + sugo.appartman.hu (Intercom) **62 cikk**; nyilvános **changelog** |
| lead-magnet | e-book „Töltsük meg együtt a foglalási naptárad”, „Szállásindítás gyorstalpaló”, minősítési e-book, hírlevél, magic-link tagság, „Szakértők” partneroldal, Black Friday, fizetős webinár |
| social proof | 15 logó a főoldalon, 9 név szerinti vélemény (/customer-reviews), JSON-LD aggregateRating 5/20 (önbevallás), „21 országban” (Spabook 2024), sajtó: Spabook (2 promóciós cikk), FATOSZ, Turizmus.com [nem igazolt] |
| külső értékelés | Trustpilot/Capterra/G2: nincs profil [valószínű]; Google Cégprofil [nem igazolt] |
| eszközpark | GTM, GA4, Google Ads, Meta Pixel, Hotjar, **Intercom** (chat + súgó), **OptiMonk** (popup), CookieYes, Trustindex, Tally, **Calendly** (demó-időpont), Plausible az appban |
| SEO-cél | „szálláshelykezelő szoftver”, „channel manager”, „NTAK szoftver”, „szobafoglalási rendszer magánszálláshelyeknek”, **„szálláshely weboldal készítés”**, Webnode/WordPress-összehasonlító landingek, Airbnb-host / városi apartman / vidéki vendégház oldalak; SoftwareApplication + Organization + FAQPage JSON-LD; 8 nyelv hreflang |

**Olvasat:** aki ma rákeres, hogyan csináljon szálláshely-honlapot vagy hogyan NTAK-ozzon, az Appartman tartalmába fut. Nekünk egy
landing oldalunk van (hős, példa, hogyan, megtérülés, árak, 6 GYIK, mintakérő), blog/referencia/testimonial/rólunk nélkül. Ez nem baj
addig, amíg az outbound hozza a leadet — de az ő inboundja ingyen hoz olyan szállásadót, aki már ELDÖNTÖTTE, hogy kell neki valami.

## 6. Ügymenet: a szállásadó útja náluk és nálunk

| lépés | Appartman | Citoviso (élesen) |
|---|---|---|
| hogyan talál rá | keres (SEO/Akadémia/YouTube), FB-csoport, ajánlás, hamarosan hideghívás | hideg e-mail/SMS/MMS kész mock-linkkel (2 472 e-mail, 1 218 SMS, 1 236 MMS élesen) |
| első érintés | „Kipróbálom ingyen” → regisztráció 4 mező vagy Google-fiók, kártya nélkül; vagy Calendly-demó, Intercom-chat | `/p/<token>`: a KÉSZ, személyre szabott oldal; „Indítsa el” → név, e-mail, telefon; kérdés-panel kész válaszokkal |
| beállítás | a szállásadó viszi be: szállás, egységek, árak, szabályok, képek, sablon, szövegek; „25 perc” honlap; ~45 perces online beállítás a csatornákhoz; súgó 59+62 cikk | nulla: a mock az adatból + képekből kész; az admin csak finomhangolásra (szövegek, fotók, árak, szezonok, programok, naptár-link, sablon-váltás, hős-mozgás) |
| próba | 14 nap, üres rendszer, kártya nélkül | 14 nap, a kész oldallal, kártya nélkül, aldomainen; emlékeztetők 4/5/7/10. nap; T−3/T−1 e-mail+SMS |
| fizetés | admin „Számlázás és előfizetés”, Stripe, havi/éves; számla Billingo/Számlázz | `/folytatas` „Megrendelem” → csomag → cím → Barion, kártya-regisztráció + ismétlődés; Számlázz.hu, AAM; üdvözlő kupon 25 %/90 nap; a lead-ajánlat a próba végéig |
| domain | a szállásadó veszi és köti be | automatikus (Websupport, kártya-zárolás, terhelés sikeres regisztráció után), csomag-tartalom az Alapban |
| foglalás működése | **kérés → tulaj visszaigazol**; előleg-zárolás Stripe-on / SZÉP / átutalás; API-szinkron a portálokkal | **kérés → tulaj e-mailből dönt egy koppintással**; nincs fizetés (ÁSZF 1.2 tiltja, ADR-0185); iCal-szinkron Booking/Airbnb/Szállás.hu, ütközésnél levél |
| segítség | magyar chat (Intercom), 45 perces hívás, telefon hétfő 10–11, FB-közösség | nulla humán (ADR-0425): KB 52 cikk, Segítő (csak magyaráz), info@ |
| kilépés | bármikor; a honlap nem vihető; újracsatlakozás 35 000 Ft | bármikor, a kifizetett időszak végén; domain-hűség (élesen 1 hó, ADR-0109 szerint 12 — tisztázandó), kivásárlás 20 000 |
| mérés | — | prospect 4 556: sent 2 771, opened 648, engaged 25, converted 3; mock_view 702; free_trial 13 (active 2, converted 2, lapsed 9); payment 4 (5 125 Ft); subscription active 1; live site 4 |

**Közös vonás, amit nem gondoltam volna:** mindkét rendszer „foglalási KÉRÉS + tulaj-visszaigazolás” modellt visz, 14 napos kártya nélküli
próbával, bármikor felmondhatóan, Számlázz.hu-val. A különbség a kérés előtti és utáni szakaszban van: ők beszedik az előleget és
jelentenek az NTAK-nak, mi a kérésig vezetjük a vendéget és utána a tulajra bízzuk.

## 7. A referencia-oldalaik — mind a 24 lemérve

### 7.1 Ki használja a honlap-varázslót, és ki csak a foglalómotort

| referencia (főoldal-logó / Akadémia-interjú) | domain | építő | Appartman-honlap? |
|---|---|---|---|
| Eged Cottage (Eger) | egedcottage.hu | Appartman | **igen** |
| Pedal Porta (Nagyvejke) | pedalporta.hu | Appartman | **igen** |
| Szépapám Háza (Horvátzsidány) | szepapamhaza.hu | Appartman | **igen** |
| Haluza Tree Top Vendégház (Bükkszentkereszt) | haluzavendeghaz.hu | Appartman | **igen** |
| Villa Lüef (Mönichkirchen, AT) | villaluef.at | Appartman | **igen** |
| Söréttorony (Kölesd) | jakuzziserdeiszallas.hu | Appartman | **igen** |
| Bándi Kuckó (Bánd) | bandikucko.hu | Appartman | **igen** |
| demó | mintaapartman.hu | Appartman | **igen** |
| Halháza Vendégház | halhaza-vendeghaz.hu | WordPress + Elementor | csak foglalómotor |
| Bonne Vie Cottage | bonneviecottage.hu | WordPress | csak foglalómotor |
| Villa Lena (Balatonederics) | villalena.hu | WordPress | csak foglalómotor |
| Velegi Kaland Tanya | velegikalandtanya.hu | WordPress | csak foglalómotor |
| Három Dió Vendégház (Nyim, 16 szálláshely) | haromdiovendeghaz.hu | egyedi statikus | csak foglalómotor |
| Noszvaj Vendégház | noszvajvendeghaz.hu | Webnode | beágyazott motor |
| Molla Villa | mollavilla.hu | WordPress | csak foglalómotor |
| Stüble Vendégházak | stuble.hu | Hostinger Builder („Készítette: Appartman”) | csak foglalómotor |
| Bódé Weekendhouse | bodeweekendhouse.hu | WordPress + Elementor | nem látszik |
| Heart-a-land | heartaland.hu | Webnode | nem látszik |
| Lámpás az Úton | lampasazuton.hu | Squarespace | nem |
| Paprika Apartments (Bp.) | paprikaapartman.hu | WordPress + Divi | nem látszik |
| Gyepszél Panzió (Tokaj) | gyepszelpanzio.hu | Webnode | nem |
| Bükk Hill Garden (Miskolc) | bukkhillgarden.hu | egyedi | nem |
| Vendégház a Tábornokhoz | vendeghazatabornokhoz.hu | WordPress + Divi | nem |
| Fauna Erdei Vendégház, Maison Bagatell | — | csak Airbnb / csak OTA | nincs honlap |

**24-ből 8 az Appartman-honlap.** A „több száz ügyfél” a PMS-re igaz; a honlap-termékre a saját referenciáiknak is csak a harmada.

### 7.2 Az Appartman-oldalak közös mérése (asztali / mobil)

| oldal | fejléc-értékelés | JSON-LD | hreflang | Fő tudn. / Házirend / GYIK | KB asztali/mobil | kérés | LCP ms (terhelt gép) | ár a kártyán |
|---|---|---|---|---|---|---|---|---|
| mintaapartman.hu | ★4,5 · 4 696 | Hotel+FAQPage+ItemList | 8 | ✔/✔/✔ | 7 370 / 7 286 | 126 | 7 896 | 50–90 000 Ft/éj-től |
| egedcottage.hu | ★4,7 · 39 | ua. | 8 | ✔/✔/✔ | 6 514 / 5 565 | 100 | 1 612 | 48 000; IFA 750 |
| pedalporta.hu | ★5 · 24 | ua. | 8 | ✔/✔/✘ | 8 857 / 5 782 | 163 | 1 436 | 28 000 |
| szepapamhaza.hu | ★5 · 96 | ua. | 8 | ✔/✔/✔ + vélemények | 10 005 / 8 480 | 179 | 2 360 | 15 000; IFA 450 |
| haluzavendeghaz.hu | ★5 · 14 | ua. | 8 | ✔/✔/✘ | 7 398 / 6 079 | 117 | 1 984 | 80 000; IFA 400 |
| villaluef.at | ★4,8 · 48 | ua. | 8 | ✔/✔/✔ | **66 147** / 36 414 (hero-videó) | 137 | 10 768 | 60 €; IFA 3 € |
| jakuzziserdeiszallas.hu | ★4,9 · 40 | ua. | 8 | ✔/✔/✘ | 8 499 / 6 119 | 136 | 2 392 | 56 990; előleg 100 % |
| bandikucko.hu | ★4,9 · 25 | ua. | 8 | ✔/✔/✔ | 7 479 / 5 969 | 108 | 1 260 | 44 900 |

Közös technika: Next.js + Chakra UI, képek `appartman.b-cdn.net` webp; canonical, robots index, OG (og:type nélkül), favicon; **nincs natív
lazy-load** (a diavetítés mind a 4–6 képet azonnal tölti); **sitemap.xml és robots.txt 403 minden saját domainen** (csak a demón 200);
Plausible vagy GA4 + Meta Pixel (utóbbinál süti-sáv); JS-hiba 0; TTFB 66–85 ms (edge-cache). Lighthouse nincs telepítve, nem futott.

### 7.3 Szerkezet — ugyanaz a sorrend mind a 8 oldalon
1. sticky fejléc: logó · ★ értékelés/db · település · név (H1) · max. 5 aloldal-gomb · zöld „Foglalás” · nyelv-földgömb;
2. hős: 2 címke + szlogen, teljes szélességű 4–6 képes áttűnő diavetítés (Villa Lüef: videó, a demó: statikus mozaik), **a képbe lógó kéthavi
   naptár**, először „Adja meg a vendégek számát” kártya; 3. **Fő tudnivalók** (A szálláshelyről · Lemondási feltételek · Fizetési módok —
   készpénz, átutalás, OTP/K&H/MBH SZÉP · IFA · Előleg · Foglalási feltételek); 4. Ez vár a szálláshelyen (ikonos felszereltség);
5. Lakóegységeink (kép-slider, férőhely, „Ft/éj-től”, címkék, Foglalás); 6. **Házirend** (érkezés, távozás, kisállat, dohányzás, buli);
7. **GYIK** harmonika; 8. Elhelyezkedés (térkép-blokk); 9. opcionális vélemények / CTA; 10. lábléc (NTAK-szám, Adatkezelés, ÁSZF) +
fix „Appartman szálláshelykezelő szoftver” jelvény. Aloldalak: /gallery, /about-us, /programs, /other-information (ajándékkártya),
/<egység>, /<egység>/terms, **/<egység>/tos = az Appartman Kft. ÁSZF-je**, nem a szállásé.

**Három sablon, egy test:** (1) „klasszikus” balra zárt cím + vonal, lekerekített gomb (Minta, Eged, Haluza, Bándi); (2) „modern” középre
zárt cím, szögletes NAGYBETŰS gomb (Pedal Porta, Söréttorony, Villa Lüef); (3) „editorial” bal oldali színes csík (Szépapám). Betű (Fraunces,
Lora, Playfair, Nunito, Inter, Literata), akcentszín, gomb-rádiusz, hős-típus és fejléc-átlátszóság állítható; **fotón, logón, színen, betűn
kívül a 8 oldal nem különböztethető meg** — egyedi szekció/modul nincs.

### 7.4 Foglalási folyamat (demó 2026-12-15→18, 2 fő; Eged 2027-01-12→15)
0. naptár (cellákban nincs ár, foglalt napok áthúzva) + vendégek (felnőtt / gyerek 3–4 / 2 év alatt); 1. `/select-rooms`: lépésjelző, az
elérhető egység időszaki árral („165 000 Ft · 3 éjszaka · 2 vendég”), a többi szürkén „nem elérhető”, jobb oldalt összegzés; Eged:
„IFA-t nem tartalmazza 750 Ft/fő/éj”; 2. `/select-extra`: borkóstoló 6 000/foglalás, reggeli 2 900/fő/éj, transzfer 30 000; Eged: takarítás
7 000 automatikus tétel; 3. `/reserve` „Foglalási kérés véglegesítése”: cégként foglalok, név, e-mail, ország, irányítószám, város, cím,
telefon, **kupon**, **előleg módja**: Stripe 50 % (MC/Visa/Apple/Google Pay — „zároljuk a kártyáján, csak a szállásadó visszaigazolása után
kerül levonásra”), átutalás, SZÉP-kártya; megjegyzés; 2 jogi pipa; „Foglalási kérés küldése”. Eged (Stripe nélkül): csak átutalás/SZÉP,
„Foglalás véglegesítése”, „a szállásdíj fizetése a rendszerünkön kívül”. **Helyszíni fizetés nincs; a lemondási feltétel a fizetési lépésen
nem jelenik meg**; a demón egy Appartman-reklám modal takarja az űrlapot. JS-hiba 0.

### 7.5 Gyengeségek, amiket mértünk
- **Térkép soha nem jelenik meg** (szürke skeleton-doboz sütielfogadás + újratöltés után is, 0 térkép-kérés) — minden Appartman-oldalon [headless Chromiumban; valódi böngészőben nem ellenőrizve].
- **Fordítás = csak a felület**: Eged /en: „Lazíts a dűlők között!”, leírás, GYIK magyarul; a **német oldalon angol maradékok** („Get close to nature in a cosy chalet”, „Images”, „About us”, „Free cancellation…”).
- **Mobil:** a süti-sáv teljes képernyős modál, amíg nem választasz; **sticky CTA nincs** (csak az Appartman-jelvény fix); a „Foglalás” gomb csak görget.
- 6–10 MB oldalak lazy-load nélkül; Villa Lüef 66 MB (videó), 7,4 s TTFB; demó LCP 7,9 s.
- sitemap/robots 403 a saját domaineken → a Search Console-nak nincs mit beküldeni.
- Demó aloldalain Lorem ipsum és ötször ismétlődő kártya; a demó fejléce és minden ügyféloldal lábléce a szoftvert reklámozza; az ügyféloldal ÁSZF-je az Appartmané.
- Értékelés-widget kattintásra nem csinál semmit; og:type hiányzik; 2 H1 a demón.

### 7.6 A nem Appartman-építésű referenciák
WordPress/Webnode/Squarespace/egyedi oldalak: hreflang 0, JSON-LD többnyire semmi vagy WebPage, 2–25 MB (Bódé 24,7 MB, Bükk Hill 37,6 MB),
H1 0–14 db, több `lang=en-US` magyar oldalon, egy elírt title („Vendágház”). Vagyis **az Appartman-ügyfelek saját honlapjai rosszabbak,
mint az Appartman-generáltak** — a varázsló a WordPress-oldalakhoz képest tényleg javulás, a mi generált oldalunkhoz képest nem.

## 8. Összevetés pontról pontra

| | Appartman | Citoviso (élesen 2026-12-02) | ki jobb |
|---|---|---|---|
| mit ad el | PMS: channel manager + foglalás + NTAK/VIZA + honlap + számla | honlap + láthatóság (SEO, Search Console automatikus), modulos; iparág- és országfüggetlen | más munka; a magyar portálos szállásadónak ő |
| belépő ár (1–2 egység) | Start 6 500 + 1,9 % / Pro 15 000 + áfa | Alap 2 780 / Ajánlott 4 740 / Teljes 7 000, áfa nélkül | mi |
| a díj mire szól | szálláshelyenként, egységsáv szerint | honlaponként, egységtől független | mi |
| próba | 14 nap, kártya nélkül, üres rendszer | 14 nap, kártya nélkül, a KÉSZ oldallal | mi |
| a szállásadó munkája | regisztráció, adatbevitel, sablon, 45 perces hívás | nulla (finomhangolás opcionális) | mi |
| honlap egyedisége | 3 sablon, azonos szerkezet, fix blokkok | 21 sablon, képből származó arculat, mozgó hős, tényhű egyedi mag | mi |
| SEO-fej | „… \| hivatalos webhely”, Hotel+FAQPage+ItemList, hreflang 8, nyelvenként meta | „Név — Település”, LodgingBusiness + AggregateRating; hreflang csak a Többnyelvű modulnál | ő |
| sitemap / indexelés | sitemap/robots 403 az ügyfél-domaineken | robots+sitemap a tenant-hoszton, Search Console automatikus beküldés | mi |
| vendég-döntő blokkok | Fő tudnivalók (lemondás, fizetési mód, IFA, előleg), Házirend, GYIK, ajándékkártya | hours (érkezés/távozás), megközelítés, „mi van az árban”, IFA; GYIK csak mockban, adminban nem szerkeszthető; házirend nincs | ő |
| Google-értékelés | fejlécben, kattintás nélkül | szám + darab a vélemény-sávban vagy külön szekcióban, Google-linkkel, 30 napos frissesség-kapu | ő (hely), mi (frissesség) |
| foglalás | 4 lépés, árazott egységek, extrák, kupon, Stripe-előleg zárolással, SZÉP, átutalás; kérés → tulaj igazol | naptár + kérés → tulaj e-mailből dönt; ár/szezon/ellátás/IFA; nincs fizetés, kupon, extrák | ő |
| portál-szinkron | API, másodpercek, ár-szinkron, felár | iCal, két irány, ütközésnél levél | ő |
| NTAK/VIZA, vendég-számla | van (okmányolvasó, napi zárás, Billingo/Számlázz) | nincs (ADR-ben nincs döntés) | ő |
| nyelvek | 7 felületi nyelv, a tartalom magyar marad, német oldalon angol maradék | 23 Bábel-nyelv (7 teljes), a tartalom is fordul; egyszeri 4 990–7 990 Ft | mi |
| domain | a szállásadó hozza | automatikus beszerzés, csomag-tartalom | mi |
| fizetés nekünk | Stripe, havi/éves −25 % | Barion, havi/éves (2 hónap ingyen), kupon | döntetlen |
| hűség, kilépés | nincs; a honlap nem vihető; 35 000 Ft újracsatlakozás | nincs előfizetés-hűség; domain-hűség (élesen 1 hó) + kötbér; 20 000 kivásárlás | mi (ha a 12 hó nem jön vissza) |
| SLA, felelősség | 90 %, max 2 havi díj | ÁSZF-ben nincs számszerű SLA (nem mértem) | — |
| emberi segítség | chat, hívás, FB-közösség, 121 súgócikk, changelog | nulla humán; KB 52, Segítő | ő (a szállásadó szemével) |
| inbound tartalom | 150 cikk, 130 videó, 12 interjú, e-bookok, webinár | 1 landing, 6 GYIK | ő |
| bizalmi háttér | Kft, befektetők, díj, sajtó, 9 vélemény, 15 logó | e.v., 4 élő oldal, referencia-lista nincs | ő |
| ügyfélszerzés | inbound + (most épülő) hideghívás | outbound gépi: 2 472 levél → 702 mock-nézés → 13 próba → 4 fizetés | ő ma; a miénk skálázható |
| piac | magyar szállás (NTAK-hoz kötve); GoDirect külföldre | HU + HR/IT/ES… iparág-paraméterrel | mi |
| fejlesztési tempó | 25 changelog-tétel 2,5 hónap alatt, 2–7 fő | ADR-számláló 0541, egy koordinátor + kollégák | — |

## 9. Miben jobb, ügyesebb — rangsorolva

1. **A fizetési hajlandóság forrását találta meg:** nem „szép honlapot” ad el, hanem a kötelezőt (NTAK) és a félelmet (túlfoglalás). Ezért tud 15–30 ezret kérni havonta.
2. **A foglalási folyamata eladja a szállást:** árazott egység-kártyák a dátum után, extrák, kupon, előleg-zárolás a kártya nélkül is működő „kérés” modellen; a vendég a lemondási és fizetési feltételt már a főoldalon látja.
3. **Bizalom gyárilag:** alapító-szállásadó története, saját közösség, 12 videós interjú valódi ügyfelekkel, 150 cikk, díj, név szerinti vélemények — a szállásadó „magához hasonlót” lát.
4. **Önkiszolgáló belépés emberi hátországgal:** 4 mező vagy Google-fiók, elmosott demó-admin a regisztráció mögött, chat, Calendly-demó, 45 perces beállítás, 121 súgócikk, nyilvános changelog.
5. **SEO-alap a generált oldalon:** `hivatalos webhely` cím, Hotel + FAQPage + ItemList, hreflang 8, nyelvenként generált meta, Google-értékelés a fejlécben.
6. **A vendégnek döntő tartalom:** Fő tudnivalók, Házirend, GYIK, ajándékkártya, programok — mind fix blokk, a tulaj csak kitölti.
7. **Kereskedelmi rugalmasság a felszínen:** nincs hűség, kártya nélküli próba, szüneteltetés, éves −25 %, All-in ügynökségi felső csomag.
8. **Terjeszkedés:** GoDirect 7 nyelven, affiliate 30 %, B2B sales-hire RO/SK/PL, többegységes szegmens 120 000 Ft-os beállítással.
9. **Fejlesztési tempó**: heti changelog, üzenet-integráció, PWA push, sötét mód, nyelvenkénti meta.

## 10. Miben vagyunk jobbak — és mit NEM tud ő

1. **Nulla munka a szállásadónak:** a kész, személyre szabott oldal előre, a próba egy gombbal; náluk a szállásadó a saját idejét fekteti be, mielőtt bármit látna.
2. **Egyedi honlap:** 21 sablon, a képekből származó arculat, mozgó hős, tényhű egyedi mag; náluk 8 oldal egy testben, egyedi szekció nélkül.
3. **Ár:** a Teljes 70 000 Ft/év a Start ~137 000 Ft bruttójának a fele, egységszámtól függetlenül, jutalék és áfa nélkül.
4. **Nincs dupla jutalék, nincs újracsatlakozási díj, nincs 90 %-os SLA, nincs „a honlap a miénk marad”.**
5. **Láthatóság:** Search Console automatikus; náluk a sitemap 403.
6. **Valódi többnyelvűség** (tartalom is), országfüggő ár/pénznem/jog; ők a magyar NTAK-hoz vannak kötve.
7. **Iparág-függetlenség:** a motor nem szállás-specifikus.
8. **Skálázható ügyfélszerzés:** a hideg mock gépi, napi ezrekre tervezve; az ő hideghívásuk emberfüggő.

## 11. Kockázatok a mi ügymenetünkre

- **A „már digitális” szállásadó az övé:** aki Bookingon van és NTAK-ozik (a leadjeink ~15 %-a), annak a mi mockunk „szép, de nem oldja meg a bajomat”. Erre ma nincs válaszunk, és doktrína szerint (ADR-0185 fizetés-tilalom, nulla humán) nem is lesz PMS-ünk.
- **Inbound-vákuum:** aki keres, őt találja. Ha a hideg levél megnyitója rákeres a „szálláshely honlap” kifejezésre mielőtt dönt, az Appartman cikkeibe fut.
- **Hideghívásuk a mi leadjeinket is eléri:** a B2B sales hire a többegységes magyar és RO/SK/PL szállásokat célozza — ugyanazokat, akiket mi levelezünk. Az ember hívása erősebb, mint a gép levele, de százszor drágább.
- **Bizalmi deficit:** e.v. vs Kft+befektetők+díj; 4 élő oldal vs 15 logó. A lead-lapon a bizalmi jelek hiányoznak (referencia, vélemény, „kik vagyunk”).
- **Domain-hűség éles/ADR eltérés** (1 vs 12 hó): ha 12-re áll vissza, az ő „nincs hűségidő”-jük ellenünk fordítható.

## 12. Javaslatok (döntés a tulajé; a doktrínát — nulla humán, fizetés-tilalom, fizetős eszköz tilos — nem sértik)

**A) Olcsó, a generált oldalon (kód, egy kör):**
1. `<title>` végére „| hivatalos webhely”, nyelvenként; `og:type`.
2. JSON-LD bővítés: `Hotel`/`LodgingBusiness` mellé `FAQPage` (ha van GYIK-tartalom) és `ItemList` az egységekre, `Offer` az „éj-től” árral.
3. **Fő tudnivalók + Házirend + GYIK blokk** a sablonokban, portál-adatból és a meglévő mezőkből (érkezés/távozás, IFA, ellátás, fizetési módok SZÖVEGKÉNT — SZÉP-kártya elfogadása is csak felirat, nem integráció) előtöltve, az adminban szerkeszthetően (ma a GYIK csak mock-minta).
4. Google-értékelés a fejlécbe (a 30 napos kapu marad).
5. Naptár/dátumválasztó a hősben a booking modulnál (a kérés-modell marad).
6. A `hreflang` a többnyelvű oldalon már van — a `x-default` + a magyar alapoldalra is kitenni.

**B) A hideg levélben és a lead-lapon (szöveg):**
7. Kimondani, mi nem vagyunk: „nem szálláshelykezelő, nem NTAK — a honlap és a láthatóság, kész, nulla munkával”; portálos leadnek az iCal-szinkront előre.
8. Ellenpontok, amik náluk fájnak: nincs jutalék, nincs egységszám-sáv, nincs újracsatlakozási díj, nem a szoftvercég reklámja az oldal alján, a tartalom is fordul.
9. Bizalmi jelek a lead-lapon: az élő oldalak mint referencia (4), first-party vélemény, „kik vagyunk” egy sorban.

**C) Közepes (külön brief):**
10. Vendég-levelek a kérés után (érkezés előtti infó, értékeléskérés) — az 5 levél-típusukból a 3 hiányzó.
11. Ajándékkártya/ajánlat szöveges blokk (náluk fix aloldal).
12. Kupon a VENDÉGNEK nincs értelme fizetés nélkül — kihagyni.

**D) Stratégiai, tulaj-döntés (nem javaslom, csak jelzem):**
13. NTAK/VIZA és előleg-beszedés = PMS-irány; ADR-0185 és a „honlap + láthatóság” pozicionálás ellen megy; a 15 %-os szegmensért cserébe a teljes termék-fókusz változna.
14. Inbound tartalom (Akadémia-szerű) gépi generálással a nulla-humán doktrínán belül is elképzelhető, de az ő 150 cikkük 3 év emberi munka; a mi utunk az outbound, ezt a riport nem kérdőjelezi meg.
15. **Domain-hűség: 1 vagy 12 hónap?** Az éles `domain_min_commitment_months` = 1, az ADR-0109 és a kód-alapérték 12. Egy szó kell, melyik a szándék.

---

Képek: a session `_drafts/appartman2/report/img/` (land törli) és a scratchpad `app2/sites/` (145 kép), `app2/terms/`, `app2/inventory/`.
Riport-oldal a tulajnak (képekkel): https://claude.ai/artifact/DhxBr4QpPz7cnYmGiZFT6B

## Nyitott kérdések (zárás 2026-12-05, a tulaj „zárjunk így”)
1. **Domain-hűség 1 vagy 12 hónap?** Élesen `domain_min_commitment_months` = 1, az ADR-0109 és a kód 12 hónapot mond; saját domainnél 1 hónap után felmondható, a domain költsége nálunk marad. Tulaj-döntés.
2. **A 12. fejezet olcsó átvételei** („| hivatalos webhely” a címben, FAQPage/ItemList JSON-LD, Fő tudnivalók + Házirend + GYIK blokk, Google-értékelés a fejlécben, naptár a hősben) — a tulaj „mehet”-jére SUB-brief; addig nem indul.
