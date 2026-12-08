# 03 — INVARIÁNSOK (Citoviso ontológia)

> Szabályok, amiknek MINDIG igaznak kell lenniük. Megsértésük bug vagy jogi/üzleti kockázat. Kód-review + generálás előtt ellenőrizd.

## §A — Kép & tartalom jogállás (provenance)
1. Élesre mehet: **(a)** `owner` (vagy explicit írásos engedélyű) kép; **VAGY (b)** **BÁRMELY** demó-kép (`guest` | `portal` | `places` | `streetview`), **HA** a tenant a szerződés/fizetés kapujában **jogi önnyilatkozatot** tesz — kijelenti, hogy a demóban látható képek szerzői joga felett **teljes körűen rendelkezik**, **+ szavatosság + kártalanítás** —, ÉS a fizetés előtt volt lehetősége lecserélni (testre szabás/feltöltés/előnézet). Indok (**tulajdonosi döntés, 2026-08-20**): a képek a tenant SAJÁT ingatlanát/szolgáltatását ábrázolják, tehát ő vagy megbízottja töltötte fel valahova → a szerzőség az övé; a nyilatkozat + szavatosság + kártalanítás nála telepíti a jogi felelősséget. `generated`: külön (a miénk, licenc a tenantnak).
   - **Következmény — nincs üres oldal:** ha a tenant nyilatkozott, de NEM tölt fel saját képet, akkor **a mockban szereplő képek kerülnek az élő oldalra**. A go-live SOHA nem eredményezhet kép nélküli oldalt (ez sértené a §I szállítási invariánst: amit megajánlottunk, azt kapja).
2. **Vízjeles** portál-fotó élesre **SOHA** — a látható idegen vízjel önmagában kizáró ok, az önnyilatkozattól függetlenül; élesre a tulaj tiszta eredetije vagy csere.
3. Minden kép-assetnek KÖTELEZŐ provenance-osztálya (owner|guest|portal|website|places|streetview|generated). A `website` (ADR-0337) = a szállás SAJÁT honlapjáról, operátor által megadott linkről olvasott kép: nem licenc, élesítési szabálya a `portal`-éval azonos (§A.1/b nyilatkozattal mehet élesre).
3b. **Go-live = ÚJRA-RENDER §A-policyvel; a live státusz-flip CSAK sikeres render UTÁN.** A `provisioned`→`live` átbillentés nem szolgálhat ki privát `provisioned` (noindex, demó-fotós) snapshotot. Az élesítéskor kötelező egy `applyLivePhotoPolicy`-vel szűrt LIVE-fázisú újra-render (`index,follow`), és a `status='live'` flip CSAK a sikeres render után történhet meg — hibás render SOHA nem hagyhat maga után demó-fotós vagy noindex live site-ot (a kockázat aszimmetrikus, §G.20). Strukturálisan nem-szűrhető artifact (legacy HTML-másolat) → az auto-aktiválás MEGTAGADVA, paid+provisioned marad kurátori rendezésig. Igazságforrás: `src/payment/service.ts` (`rerenderTenantSnapshot(..., { as: "live" })` ELŐBB, `.set({ status: "live", live_at })` UTÁNA), `src/tenant/editor.ts rerenderTenantSnapshot`.

   **Enforce-olható kontraktus** (a jog/provenance-őr erre horgonyoz — FÁZIS-kötött):
   - **Provenance × fázis mátrix.** A megengedettség a FÁZISTÓL függ, nem magától a képtől:
     - **MOCK/DEMO fázis** (a kiküldött előzetes terv): owner | guest | portal | places | streetview | generated **mind megengedett**, DE **KÖTELEZŐ a demo-framing** — a mock deklarálja magát előzetes tervnek (lábléc: „Előzetes terv — készült a Citoviso motorral"), és SEM szövegben, SEM meta-adatban NEM adja ki magát a tulaj hivatalos, élő oldalának, sem a képeket a tulaj tulajdonának.
     - **LIVE/TENANT fázis** (konverzió után, élő Site): **owner** (vagy explicit írásos engedélyű) asset; **VAGY guest | portal | places | streetview**, ha a tenant a fizetési kapuban **jogi önnyilatkozatot** tett (teljes körű rendelkezés a szerzői joggal + szavatosság + kártalanítás) ÉS volt lehetősége lecserélni (§A.1/b). Az EGYETLEN feltétlen kizáró ok a **vízjeles** fotó (§A.2). `generated`: külön licenc.
   - **Igazságforrás:** minden kép-asset provenance-osztályt kap az ingest/feltöltés pontján. ✅ **ÉL** (a korábbi „DEFERRED — a mező a kódban MA NINCS" megjegyzés mérve hamis volt, 2026-09-17-én újramérve): a `Photo.provenance` a render-bemeneten hordozza az osztályt (`src/engine/recipe.ts`), a LIVE-él kapuja `src/engine/photoPolicy.ts` (`isLiveSafePhoto` / `applyLivePhotoPolicy`), a `src/tenant/editor.ts`-ből hívva; a nyilatkozat bizonyítéka `order_intent.photo_rights_declared_at` + `photo_rights_text` (`src/db/schema.ts`, írja `src/console/data.ts`). ⚠️ Ami HIÁNYZIK: önálló data-plane asset-tábla — a provenance ma a pillanatkép-adaton utazik, nem külön entitásként. ✅ **A §A.2 2026-09-19 óta ÉLŐ KAPU** (ADR-0200). Korábban itt az állt, hogy a `watermarked` flaget „semmi nem állítja `true`-ra, tehát a §A.2 csak típusdefiníció" — ez mérve IGAZ volt: a fék be volt építve (`photoPolicy.ts`), a pedál működött, de soha senki nem nyomta meg, vagyis vízjeles portál-fotó kimehetett egy FIZETŐ ügyfél élő oldalára. Ma a vízjel-ítéletet a MÁR FUTÓ vision-kör adja (`heroPick.ts`, prompt-verzió `v3-watermark`, KÜLÖN `watermarked` mező — nem `subject` kategória, mert a vízjel ortogonális a tartalomra: egy vízjeles kép is lehet a szállás tökéletes külső fotója), a bélyeg a `dropNeverShown`-ban ragad rá (mind a NÉGY renderelő út ezt hívja), és a `toSitePhotos` viszi tovább a kiszállított `Photo`-ig. ⚠️ KIMONDOTT KORLÁT: az élesítés cache-ből dolgozik, fizetős hívás nélkül — egy `v3` ELŐTT legyártott mock pillanatképén nincs ítélet, és a §A.2 ott nem fut le; a `provision.ts` ezt HANGOSAN kiírja, a pótlás `scripts/rescore-photo-verdicts.mts` (alapból száraz). A detektálás PONTOSSÁGA címkézett korpuszon nincs mérve — az őr a LÁNCOT bizonyítja (ítélet → bélyeg → kizárás), nem a modell találati arányát.
   - **⛔⛔ IDEGEN HIRDETÉS SEMMILYEN provenance-osztály alatt nem mehet ki (ADR-0116).** Mérve 2026-09-11: egy másik cég reklámbannere ment ki a FIZETŐ ügyfél szállás-lapján, a szállás nevével feliratozva — **és a JSON-LD `image` tömbjében is**, tehát a Google felé. A vision-réteg 2026-09-09 óta HELYESEN ítélte `ad_banner`-nek, az ítélet ott ült a `photo_hero_score` cache-ben; csakhogy a `NEVER_HERO` szándékosan csak HÁTRASOROLT. **Megvett ítéletet nem dobunk el: a hátrasorolás és a kizárás KÜLÖN kérdés, és ami nem ezé a szereplőé, azt semmilyen sorrendben nem igaz ráírni.** A kizárás mind a NÉGY renderelő úton érvényes, nem csak a generálásnál: `generate` · `provision` (élesítés) · `tenant/editor::assembleEffective` · `heroOverride`. Igazságforrás: `NEVER_SHOWN` + `dropNeverShown` (`src/generator/heroPick.ts`), mind a négy hívóhely ellenőrizve. ⚠️ A „csak az első N fotó kap ítéletet" rés zárva: `HERO_SCORE_CAP = 24` a KISZÁLLÍTOTT halmazhoz (`PORTAL_PHOTO_CAP`) igazodik, nem a hero élmezőnyéhez — a nem-nézett kép nem semleges, hanem SZŰRETLEN.
   - **Enforce NOW:** a generált mock demo-framinget hordoz (lábléc-jelölés jelen; nincs „hivatalos oldal"/owner-tulajdon állítás) → determinisztikus check a generált HTML-en + a jog/provenance-őr review-ja.
   - **Enforce NOW (konverziós asset-kapu):** élesítéskor (nyilvános go-live, ADR-0014) a nem-owner képre kötelező (a) a fizetési kapuban rögzített **jogi önnyilatkozat** (`order_intent.photo_rights_declared_at` + a nyilatkozat SZÖVEGE `photo_rights_text`-ben, bizonyítékként megőrizve), VAGY (b) csere owner-assetre. Nyilatkozat megléte esetén a demó-képek **maradnak** (§A.1 következmény). Feltétlen kizárás: vízjeles. A **privát `provisioned` előnézet** (fizetés/nyilatkozat ELŐTT) még demó-fázisú → ott a demó-kép mindig megengedett.
   - ⛔ **LEZÁRT KÉRDÉS — nem újranyitható (tulajdonosi rendelet, 2026-08-20).** A fenti fotó-jogállási szabály **üzleti/jogi döntés, a tulajdonos hatásköre**. Az AI-asszisztens ebben **nem nyilatkozik, nem mérlegel, nem javasol alternatívát, és nem nyitja újra** — sem „ToS-kockázat", sem „biztonságosabb út" címén. A feladat kizárólag a szabály HŰ implementálása. Ha az implementáció során tényszerű ELTÉRÉST észlel a kód és e szabály között, azt jelenti — de a szabályt nem vitatja.

## §B — Dizájn
4. **NINCS emoji-ikon.** Csak saját SVG-sprite ikon (`currentColor`, stroke).
5. Minden generált oldalon KÖTELEZŐ a `Property.unique` szekció valós, megkülönböztető adattal — generikus töltelék TILOS.
6. A paletta a szállás SAJÁT fotóiból jön (analyze), nem fix sablon-szín. ⚠️ De a fotó-akcent NEM nyersen kerül be: csak a HUE jön a fotóból, a luminanciát a skin saját akcentjének WCAG-luminanciájához igazítjuk (bináris keresés HSL-lightness-en, `harmonizeAccent`, `src/engine/palette.ts`) → a skin világos/sötét karaktere és kontraszt-garanciái sértetlenek (a dark-luxury sosem világosodik ki), egyetlen token cserélődik (`--cit-accent`). Determinisztikus → a `mock=live` megmarad; érvénytelen HEX vagy kontraszt-bukás → skin-akcent fallback (nincs regresszió). ⚠️ A kódban rögzített PADLÓ `MIN_CONTRAST = 3.0` (`palette.ts`), NEM a memóriákban emlegetett „≥6" — a 6 az ÉSZLELT eredmény (a harmonizált akcent a kézzel hangolt skin-akcent luminanciáját örökli), a 3.0 az a küszöb, ami alatt visszaáll a fallback. Számot ide csak a kódból írj.

6b. **A MÉRET nem a TARTALOM — a nyitókép választása nem lehet proxy-metrikán.** Évekig a legnagyobb pixelméretű fotó lett a hero (`generate.ts` best-first → minden sablon `photos[0]`), mert a méret volt az egyetlen ingyen kéznél lévő jel. Mérve: a Farkas apartman heroja **fürdőszoba**, a Berta Apartmanházé a portál **fejléc-grafikája**; 35 leadből **16-nál (46%)** a méret-rendezés nem a portál saját galéria-sorrendjének első képét emelte előre. **A portál galéria-SORRENDJE a tulaj borító-választása** — ingyenes jel, amit a méret-rendezés minden körben felülírt.
   - A ma élő szabály (ADR-0115/0116): ① portál galéria-sorrend, ② vision-pontszám (0–100 + tárgy-kategória), **fotó-URL-re cache-elve** (`photo_hero_score`, migráció 0060), ③ `NEVER_HERO` strukturális plafon. A cache `model` mezője **prompt-verziót is hordoz** (`PROMPT_VERSION`) — bővülő kategória-listánál a régi ítéletek különben beragadnának.
   - **Ha egy döntés proxy-metrikán ül, MÉRD MEG a különbséget** a proxy és a valódi cél között valós adaton, mielőtt megvédenéd. A szám dönt, nem az intuíció.
   - **Az operátori felülbírálat VISSZAVONÁSA nem „hagyd, ahogy van".** Az előző választás a mentett `siteData.photos` SORRENDJÉT is átírta (a pillanatképben a sorrend maga az adat), ezért a jelölés törlése némán semmit nem csinált, miközben a sáv „visszaállt"-at írt. Ha egy művelet a KANONIKUS állapotot mutálja, a visszavonása = a **SZABÁLY újrafuttatása**, nem a jelölés törlése. (`src/generator/heroOverride.ts`, migráció 0061.)
   - **A POZÍCIÓ sem a tartalom.** A sablon képhelye nem lehet „az utolsó kép” vagy „`photos[3]`”. Mérve: a Parallax / Fullbleed / Dopamine / Dark-luxury sablon a kapcsolat-szekcióba „<név> környezete” alttal a csomag utolsó vagy 4. képét tette, így 567 érintett mockból 276-on fürdőszoba vagy WC állt ott. A képhely a mentett vision-tárgyból (`photos[].subject`) választ, render-időben: `contactPhotoOf` (`src/engine/templateKit.ts`).

6c. **Térköz-ritmus — nincs holt függőleges sáv (ADR-0012).** A generált oldal reszponzív ritmust tart: `padding-block: clamp()` (nincs fix 6rem+), a NON-hero szekció magassága a tartalmat kövesse (csak a hero teljes-magasságú), belső rés ≤ ~2,5rem, ~85% kitöltés-cél. A „lágy airiness" (szekció-magasság − tartalom-kiterjedés = holt sáv, mobilon jellemző) mérve: `src/generator/qaAiriness.ts` (`auditAiriness`, render-alapú, tag-agnosztikus sáv-detektálás) → `airinessDeadPct` az artifactba. ⚠️ **A mérés MA best-effort és NEM blokkol** (`src/generator/generate.ts`: 22% fölött csak `⚠️ levegős` konzol-flag, headless-hiba esetén kihagyva; `scripts/qa-airiness.ts` a kézi futtató). A célzott regenerálás NINCS megépítve — ne hivatkozz rá kapuként. Ha kapuvá tesszük: célzott regen, NEM vak runtime CSS-felülírás és NEM auto-regen.

6d. **Minőség-mérce (wow) — a kraft adat-független, kötelezően maximum.** MINDEN generált mockot a repóbeli referencia-mércéhez hasonlítunk (`assets/design-refs/reference-quality/` + `README.md` kraft-standard; screenshot: `npx tsx scripts/engine-shot.ts <fájl> --width=1440`). Kraft-standard: immerzív 100svh hero (full-bleed kép + scrim + eyebrow + óriás display-cím + CTA) · szerif-display + sans body · **prominens** foglaló/érdeklődés-sáv (üveg/dock/sticky, sosem árva) · gazdag szekciók (sticky nav · szoba-kártyák · amenity-rács SVG-ikonokkal · vélemény-sáv · GYIK · térkép · gazdag lábléc) · szekció-padding 90–110px · hover/reveal. ⚠️ **A fő csapda: a ROSSZ TENGELY optimalizálása** — a wow-t a **gazdag kézműves szekció-készlet** adja, NEM egy vékony primitív-váz kombinatorikája (skin×archetípus×variáns). A kraft **adat-független** → azonnal mehet; a gazdag szekciók adat-fedezetére a §B.17 fázis-kapu vonatkozik (mock: jelölt minta; live: valós adat).

6e. **(adat-kezelés) Nem törlünk, olvasáskor ítélünk — a szűrő legyen auditálható.** Egy pipeline-szűrő SOHA ne dobja el némán a jelöltet: az elvetett sor (kontakt-jelölt, portál-fotó) BENNE marad az adatban, az elvetés INDOKÁVAL. Ok: (1) az operátor nem tudja megkülönböztetni a „nem találtunk semmit"-et a „találtunk hármat és a jót dobtuk el"-től; (2) a „melyik forrás jobb?" csak MÉRÉSSEL dönthető el, ahhoz az elvetett sorok is kellenek. Egy szigorúbb szűrő nem törölheti a már használt adatot; a `firstSeen` sosem íródik felül. A védelem nem a szigorúbb szabály, hanem a LÁTHATÓSÁG. (Alkalmazás: kontakt-főkönyv `src/scraper/contactLedger.ts`; portál-fotó minőség `src/scraper/sources/portals/photoQuality.ts` — a méret a fájl FEJLÉCÉBŐL, a lemérhetetlen kép MEGMARAD.)

7. `review` csak VALÓS, szó szerinti vendégvéleménnyel tölthető ki (kitalált nem; a `SAMPLE_REVIEWS` fabrikált idézetek kivezetve). **A Google/Places vélemény SZÖVEGE nem tárolható és nem jeleníthető meg** — a Places-feltételek egyetlen korlátlanul megőrizhető mezője a `place_id` (`src/reviews/placeRating.ts`: „the place_id we are allowed to keep"), a futásidejű szöveg-lehívás ~$25/1000 → a modul veszteséges. A vélemény SZÖVEGE tehát first-party (a mi oldalunkon hagyott). **A SZÁM (★-átlag + értékelés-szám) más kategória: TÉNY, nem szerzői mű → megjeleníthető**, két kapu mögött: `match_confidence ≥ 0,7` (EGY szabály: `scraper/confidence.ts` `ratingAttributable` — a generált mock és az élő jelvény is ezt kérdezi, ADR-0317; a fotó-kapu közepes sávja NEM elég a számhoz) — fals párosításnál a SZOMSZÉD csillagai mennének ki (§F.17b/§B.17) — ÉS 30 napos frissesség (`MAX_AGE_DAYS`). ⚠️ Amit NEM ígérünk: csillagos rich-result a találati listában — a moderált first-party vélemény sem ad rá jogosultságot (ADR-0046).
17. **Tényhűség — sosem fabrikálunk tényt.** Ár, szoba, m², értékelés, NTAK-szám és minden hard adat CSAK valós forrásból. Ismeretlen adat → a szekció **kihagyva**, NEM naiv fill. Elv: „bizonytalanság → kevesebb, sosem hamis." (Az AI szabad a SZERKEZETEN, kötött a TÉNYEKEN.)

   **Enforce-olható kontraktus** (a tényhűség-őr erre horgonyoz — nem a hangulatra):
   - **HARD tény (verifikálandó):** szám vagy ellenőrizhető állítás — ár, m², szoba/kapacitás, ★/értékelés + értékelés-szám, évszám, NTAK/nyilvántartási szám, díj/minősítés, konkrét távolság („200 m a strandtól"), cím, telefon, e-mail, nyitvatartás. **SOFT tartalom (szabad):** hangulat, jelző, elrendezés, paletta, hívogató szöveg.
   - **Igazságforrás — az EGYETLEN megengedett bemenet HARD tényhez:** (a) a scraper strukturált mezői: `QualifiedLead` (`name`, `address`, `phone`, `email`, `website`, `lat/lon`, `photoCount`, `matchConfidence`, `material`), `WebsiteAssessment`, `RawLead`; VAGY (b) a briefnek átadott fotókon **EGYÉRTELMŰEN LÁTHATÓ** jellemző (image-grounded). Más semmi.
   - **Tiltott kimenet:** (1) bármely HARD tény, ami sem strukturált mezőből, sem látható képi jellemzőből nem vezethető le (LLM-becsempészés a `GeneratedBrief.intro/highlights/tagline` szabad szövegébe — ma ez az EGYETLEN valós szivárgási pont, mert strukturált ár/m²/szoba mező még nincs); (2) ismeretlen mező „naiv" kitöltése hihető értékkel; (3) generikus töltelék a `unique` mag helyén; (4) `matchConfidence` low sávú lead fotó-/jellemző-tulajdonítása (lásd §F.17b); (5) **ÖSSZEVONT állítás** — két forrásolt tény egy új viszonnyá kötve, tipikusan helyhatározóval: „a szállás kerttel … reggelit szolgál fel” → „reggeli a kertben”, egy lapos szolgáltatás-listán álló „Uszoda” → „uszoda a helyszínen”. A viszony maga a tény; a két szó együttállása egy forrás-mondatban NEM bizonyítja (ADR-0317, `guestCritic.ts` `placedClaims` — a kritikus és a generátor-kapu ugyanazt a függvényt hívja).
   - **Bizonyíték-kötelezettség:** minden kiadott HARD ténynek visszavezethetőnek kell lennie egy forrás-mezőre VAGY „image#N látható" jelölésre. Nincs bizonyíték → a tény/szekció **KIMARAD** (nem puhítjuk, nem tippeljük).
   - **Ellenőrzés (őr-eljárás):** a generált copyból (`GeneratedBrief.intro/highlights/tagline`) kiemeljük a HARD-tény-jelölteket (számok, ★, felső fok konkrét állítással, nevesített amenity/díj) → mindegyikhez forrás-mező- vagy kép-illesztést keresünk → illesztetlen = sértés → a szekció eldobva vagy a lead flag-elve.
   - **A grounding-fotó FELBONTÁSA tényhűség-tengely, nem költség-tengely (ADR-0085).** A modell HARD tényt olvas a képről (image-grounded ág), és a felbontás csökkentése MÉRTEN fabrikációt/kihagyást okoz: ugyanaz a „légkondicionált" állítás teljes felbontáson 3/3 helyes, 1024px-en 0/3 (+egyszer „ventilátoros szobák" fabrikálva). Ezért a grounding-pixelek maradnak; kicsinyítés CSAK akkor indokolt, ha az alternatíva a fotó teljes ELEJTÉSE (>3 MB inline-korlát → nyers URL = Cloudflare-blokk = elveszett grounding). „§B.17 > költség." Igazságforrás: `src/generator/images.ts` — a `shrinkForVision` CSAK a `raw.length > MAX_INLINE_BYTES` (3 000 000) ágon fut, a `VISION_MAX_EDGE` a normál grounding-fotót nem érinti.
   - **Cross-site kép = idegen kreatív, nem a szállás fotója — ELVETENDŐ (ADR-0096 ④).** A listázó oldal HOSZTJÁTÓL eltérő domainen tárolt kép (reklám-banner, kampány-kreatív) NEM lehet a mock fotója/heroja, MÉG vouch-olt/hitelesített adatlapról sem (mért eset: `balaton.hu`-hosztolt Mirabella-camping banner egy másik szállás adatlapján). Igazságforrás a listázó host (`site2()` összevetés, `src/scraper/sources/portals/photoQuality.ts`); a hoszt-lista átmeneti réteg ezen a szinten, tartós helye a platform-registry. ⚠️ **Kivétel: a SAJÁT honlap oldalépítő-CDN-je** (`provenance === "website"` + `isSiteBuilderMedia`: wixstatic.com, squarespace-cdn.com, `*-cdnwnd.com`). A Wix/Squarespace/Webnode-oldal a képeit ott tárolja, ezért ez nem idegen kreatív (mérve: 10 lead, 211 kép esett ki tévesen). Portál-adatlapon ugyanez a hoszt továbbra is idegen. Egy lista szolgál ki két kaput: a link-behúzót és a képszűrőt. Ikertétele a §A idegen-hirdetés kizárása — ott a VISION ítél, itt a HOSZT.
   - **Az adathiányos ág NE legyen csendes átengedés.** Minden őrnél, aminek van „ha van adat / ha nincs adat" ága: a nincs-adat ág a VAK ág, épp ahol a kimenet a legrosszabb (kevesebb tény = több hely a tölteléknek). Tedd fel legalább a leggyengébb kérdést (nevez-e meg BÁRMIT, ami a felhasználónak érték?), és bukj rá; az INDOKLÁS mutasson az adathiányra, de a verdikt akkor is bukás. Kié a hiba (scrape vs szövegírás), az nem változtat azon, hogy kimehet-e. Kapcsolódó enforce: a `factVerdict="error"` is BLOKKOLJA a küldést mindkét csatornán — ellenőrizetlen ≠ küldhető (`src/outreach/sendBatch.ts`, `src/outreach/sendOutreachSms.ts`; a blokkoló lista: `designVerdict`, `demoFraming`, `factVerdict`, `marketVerdict`).
   - **⚠️ Fázis-határ — minta-modul az előnézetben (ADR-0015):** a fenti tiltás a HARD tény **valósként való feltüntetésére** vonatkozik. Külön eset a **modul-KONFIGURÁTOR keretezett, fizetés-ELŐTTI előnézete**: ott egy adat nélküli modul **reprezentatív/minta-állapottal MEGmutatható** — a *sales* megköveteli (láthatatlan modult nem lehet eladni). Feltétel: **félreérthetetlen minta-jelölés** (pl. „minta — így néz ki, ha lesz X"), a demó-fotókkal azonos demo-framing logika. **KŐBE VÉSVE:** minta-tartalom a **nyilvános ÉLŐ oldalra SOHA** nem másolódik át adat-fedezet nélkül — vétel *enged*, valós adat (vagy a tulaj admin-feltöltése) *tölt*. Az élő oldal marad teljesen adat-kapuzott (17. pont).
   - **⛔ A MINTA-tartalom is állítás — csak a forrás ÁLLÍTÁSÁBÓL születhet (ADR-0404).** A „minta” jelölés a FORMÁT engedi (így néz ki a modul), a TÉTELEKET nem: egy „Reggeli” vagy „Étterem” chip a mintán is azt állítja, hogy ez a szállás nyújtja. Mért hibacsalád (Vera J-leletei, 2026-10-21…26): a generikus feltöltés (wifi/parkolás/reggeli/klíma…) „Reggelit” tett olyan szállásra, amelyik ellátást nem biztosít; a „közelben található étterem” mondat igenlőként „Étterem” lett; a „3 db szoba légkondicionált” mondatból szobaszám lett, miközben a szöveg 9 szobát mond. Szabályok (`src/engine/sampleFromSource.ts`, generátor és `--resample` közös belépője: `sampleHintsOf`, `src/generator/generateEngine.ts`):
     ① **Nincs generikus feltöltés** (`sampleAmenityItems`). A tagadott szolgáltatás tiltott („önellátó”, „ellátást nem biztosítunk” → nincs reggeli).
     ② **Közelségi jelző idegenné teszi a létesítményt** (a közelben, környéken, sétatávolság, N m-re, N perc sétára — `proseAffirms`, `src/generator/marketCheck.ts`). Kivételek a hely-szavak: strand, vízpart, kilátás, panoráma, stég, móló. Többes/városi alak („a város strandjain”) nem a szállás strandja.
     ③ **Ellentmondott szám = nincs szám.** Ha a forrás két szobaszámot mond, a minta szám nélküli. Az `1` egység nem számozott kártya (egy egység = az egész szállás). A „csak egyben adjuk ki” (`wholeLetOnly`) ház sosem kap szobakártyát.
     ④ **Egységfajta:** „Az egész szállás” kártya a szállás egészben kiadását ÁLLÍTJA, ezért több egységről szóló forrásnál `unitKindOf` → „Szobák” / „Apartmanok” / „Szobák és apartmanok”. Adat nélkül marad a tulaj alapértelmezése, „az egész szállás” (2026-09-08).
     ⑤ **Mock-fázisban a portál idegen nyelvű egységneve magyarítva jelenik meg** (`hungarianRoomName`, `src/engine/roomNames.ts`, determinisztikus szótár, ismeretlen angol név → „Szoba”). Az élő lap a tulaj saját egységneveit mutatja.
     Őr: `scripts/sample-from-source-check.mts` (valós forrás-szövegek + ellenpróbák).
   - **⛔ VALÓDISÁG — az állítás nem lehet NAGYOBB a forrásánál, és embernek kell írnia (ADR-0292, 2026-10-01).** A forrás-idézet LÉTE nem elég: a Muschel-mock minden kifogásolt sora forrásolt volt, és mégis hamis lett — „also borrowing us bicycles” → „bérelhető kerékpárok”, „Cooked breakfast” → „főtt reggeli” (nem létező fogalom), „Sufficient parking” → „bőséges saját parkoló”. Szabályok: (1) **Vendég-véleményből** ÁLLANDÓ adottság állítható, PONTOSAN a vélemény erejéig (elegendő ≠ bőséges, parkoló ≠ saját parkoló); egy vendég egyszeri élménye vagy a házigazda szívessége SOHA nem lesz szolgáltatás, és véleményből NEM lesz „bérelhető / ingyenes / foglalható” ajánlat — ajánlathoz a szállás SAJÁT hirdetése kell (tulajdonosi döntés „B”). (2) **A vendég-oldal MAGÁZ** (tulajdonosi döntés) — a generált és a fix sablon-szöveg egyaránt; a ház T/1-ben („mi”) beszélhet magáról. (3) A mérce: „kiírná-e ezt egy normális magyar szállásadó a honlapjára?” — tükörfordítás, „X várja a vendégeket”, ál-idézet, felfújt távolság tilos. **Enforce:** `src/generator/guestCritic.ts` (vendég-kritikus ↔ író kör, max 2 javítás, a legjobb kritizált kör megy ki; determinisztikus ikre: megszólítás, ismert tükörfordítások/nyitások, ajánlat-szó forrás nélkül), a `guestCriticVerdict` FLAG/ERROR-ja a kiküldést blokkolja (`mockVerdictGate`); őr: `scripts/guest-critic-check.mts`. Csak magyar oldalon fut.

   **Enforce-olható — dizajn-doktrína** (a dizájn-őr determinisztikusan ellenőrzi a generált HTML-en; részletes kontraktus: [06-UI-CONTRACT.md](06-UI-CONTRACT.md)):
   - **Emoji-tilalom (§B.4):** a HTML-ben NINCS emoji (`\p{Extended_Pictographic}`) — ikon KIZÁRÓLAG inline SVG.
   - **Téma-token kontraktus (06-UI-CONTRACT A):** a `:root` KÖTELEZŐEN kiadja mind a 11 tokent (`--cit-accent`, `--cit-on-accent`, `--cit-ink`, `--cit-muted`, `--cit-bg`, `--cit-surface`, `--cit-line`, `--cit-radius`, `--cit-font-display`, `--cit-font-body`, `--cit-shadow`). Hiányzó token = sértés (a widgetek nem öltöznek fel).
   - **Modul-horog (06-UI-CONTRACT B):** a GERINC érdeklődés-CTA jelen (`data-cit-module="booking"`); a modul-slotok stabil `data-cit-module` horgot viselnek.

17c. **⛔⛔ A tényhűség MAGUNKRA IS ÁLL — nem csak a generált tartalomra.** A §B.17 alanya
   nem a mock, hanem MINDEN állítás, amit a rendszer kiad: a saját felületünk, a levélszövegünk,
   az audit-naplónk, a kód nevei és az ígéreteink. Hét mért eset ugyanebből a családból:
   - **Paraméter csak FORRÁSSAL helyes.** A `CUSTOM_DOMAIN_YEARLY = 6900` placeholder volt
     („owner sets it"), mégis a vevő képernyőjére, a rendelésbe és a számlába sétált — mert a
     NEVE (`custom_domain_yearly`, „Domain díja (1 év)") hitelesnek látszott. Pénz-paramétert
     addig nem szabad helyesnek nyilvánítani, amíg meg nem található, KI és MIKOR mondta ki
     (`git log -S`, session-átiratok). Ha nincs ilyen: **nyitott kérdés**, nem „meglévő beállítás".
   - **Modellváltáskor NEVEZD ÁT, ne csak értékeld át** (`custom_domain_yearly` →
     `custom_domain_monthly`, `domain_free_min_monthly` → `domain_min_package_monthly`). Egy
     „free min" nevű oszlop, ami már nem ad semmit ingyen, a következő félreértés magja.
   - **A felület nem állíthat olyan mellékhatást, ami nem történik.** A leiratkozott ágon a
     követett jogi lábazat azt állította, „a megtekintés adatai rögzülnek" — azon az úton nem
     mérünk. Külön, opted-out lábazat jár (§C).
   - **Nem ígérhetünk meg nem épített funkciót.** „Csapatunk újraindítja" addig hazugság, amíg
     nincs, ami újraindítsa (ADR-0118); a felület nem ígérhet visszautalást, amíg 0 refund-ág
     van megírva (mérve) — akkor sem, ha a szolgáltatónak VAN refund-API-ja.
   - **Üres állapot > fabrikált sor.** Az audit-napló (`prospect_optout_log`) a bekapcsolás
     napjától él; visszamenőleges „actor" egy jogi bizonyítékban rosszabb az üres doboznál.
   - **A kód KOMMENTJE is állítás.** A „cheapest-first" kommentű függvény csökkenő ár szerint
     válogatott, és 220 Ft/hó-val többet adott el, láthatatlanul.
   - **Leltár/státusz-sor nem mérés, hanem egy régi mérés emléke.** Ami olcsó csak-olvasó úton
     ÚJRAMÉRHETŐ, azt ne idézd — 4 állításból 3 elavult volt 3 nap alatt. Dátum nélküli állítás
     státusz-jelentésben hazugság-gyanús.

18. **Nyelvi-csomag doktrína (ADR-0036) — a nyelv PARAMÉTER, a felirat SOHA nem beégetett.**
   Minden VEVŐ-oldali felület (sablon, widget, konfigurátor, fizetőoldal, e-mail-váz) a feliratait
   **nyelvi csomagból olvassa** — szerver-oldalon `T(d, "…")` (templateKit), kliens-oldalon `tr("…")`
   (CIT_I18N / manifest-i18n). A kulcs maga a magyar forrás-string; a katalógust az extractor
   (`scripts/extract-i18n.mts`) gyűjti, a csomagot az `ensureLanguagePack` tölti (`language_pack` tábla,
   placeholder-őrzéssel) — ⛔ KIZÁRÓLAG Bábel commitolt magjából (`src/i18n/babel/packs/`), mert
   **fordítás API-hívással TILOS** (tulaj, 2026-10-27, ADR-0412): fordításra csak Bábel előfizetéses
   sessionje költhet, kontextusban. Ami a magból hiányzik, az magyar fallback, amíg Bábel le nem fordítja.
   - **ÚJ felület/felirat CSAK burkolva születhet** — beégetett vevő-felirat = doktrína-sértés,
     mert némán magyar marad egy lengyel oldalon.
   - A per-lead AI-szövegek (brief/copywriter) a cél-nyelvet paraméterként kapják — ott nincs csomag.
   - **A nyelv FORRÁSA felületenként eltér** (nem `hu`-alapértelmezés, ADR-0067): vevő-oldal +
     VENDÉG-levelek → a SITE nyelve; lead-/outreach-levél → a MOCKja nyelve; tenant-admin → a
     site nyelve; **belső operátor-konzol → az EMBER fiókja** (`operator_user.lang`, migráció
     0037; olvasó: `consoleLang()`, `src/console/i18nCtx.ts`), NEM a piacé. Jogi szöveg és a
     számla-BIZONYLAT tétele KIVÉTEL (§H.22 / §K).
   - JOGI szöveg ≠ fordítás: az outreach jogalap/leiratkozás-szöveg országonkénti JOGI CSOMAG,
     tulaj-jóváhagyással (§C ország-kapu) — azt tilos „csak lefordítani".
   - Őr: `scripts/i18n-lint.mts` (determinisztikus forrás-lint a vevő-felület fájlokon).
   - Ismert adósság: a kompozíciós fallback-út (`primitives.ts`/`chrome.ts`) és a tenant-admin/konzol
     még burkolatlan (post-pilot); új kód ott is csak burkolva írható.

19. **KONVERZIÓS DRAMATURGIA — a FŐ MOTIVÁCIÓ, aminek fényében MINDEN felület-döntés születik
   (tulaj-rendelet, 2026-08-23, ADR-0062).** Az oldal célja nem az, hogy egy funkció „ki legyen
   pipálva", hanem hogy a látogatóban VÁGYAT építsen, és a vágy csúcsán konvertáljon. Az ív
   KÖTELEZŐ sorrend: **① elcsábítás** (hero, képek, a hely története — itt SEMMI nem kér még
   semmit) → **② ajánlat** (szobák, élmények, árak) → **③ bizalom** (vélemények, valós számok)
   → **④ konverzió** (a TELJES foglalási/érdeklődési felület) a lap ALSÓ, döntési zónájában.
   - A teljes konverziós űrlap (foglalás-widget, naptár) az első képernyőn TILOS — „foglalj,
     mielőtt bármit láttál volna" a vágy-építés ellentéte. Fent CSAK könnyű, karcsú CTA él
     (gomb/sáv), ami a konverziós szekcióhoz UGRIK.
   - Egy funkció LÉTE nem érv az elhelyezésére: minden új felület-elem helyét a dramaturgiai
     ív dönti el, és leszállítás előtt a kimenetet LÁTOGATÓ-szemmel kell megítélni
     (screenshot, 390px is), nem feature-listával.
   - Őr: `native-content-check` dramaturgia-kapuja — a teljes foglalási felület a forrás-
     sorrendben a galéria/szoba-tartalom UTÁN áll; az első zónában csak CTA-horgony.

19b. **⛔⛔ ÁR-IGAZSÁG a saját felületeinken — a képernyő ne zsugorítson és ne döntsön helyette
   (tulaj-rendeletek, 2026-09-08/11/12).** Ez NEM a 17c: ott az állítás HAMIS volt, itt IGAZ,
   de HIÁNYOS — a felület kevesebbet mondott, vagy helyette döntött.
   - **A lap legnagyobb száma = amit a vevő FIZET.** Ha egy tétel nem fér bele, akkor sem
     lóghat a totálon KÍVÜL: legyen bontás („ebből …"), ne kiegészítés („+ …"). Mérve: a vevő
     6 430 Ft-ot fizetett és 5 430-at olvasott a lap legnagyobb betűivel — a tulaj ebből
     „extrázott csomag az alapcsomag ára alatt"-ot olvasott ki.
   - **Egyszeri összeg mellé KÖTELEZŐ odaírni, mi jön utána.** Egy „/hó" felirat alatti akciós
     ár állítás a jövőről. Helyes alak: „Most fizetendő" fejléc + áthúzott későbbi teljes díj +
     „Egyszeri kedvezmény — utána {X} / hó a díj."
   - **Egykattintásos „segítség" ne változtasson azon, MIT vesz a vevő**, hacsak tételesen meg
     nem nevezi. Ha mégis választ helyette, a **legolcsóbb elegendő** halmazt válassza. (A
     „Bekapcsolom (+2 370 Ft/hó)" gomb 3 modult tett a kosárba megnevezés nélkül, csökkenő ár
     szerint — 220 Ft/hó-val többet adott el, mint amennyi a küszöbhöz kellett.)
   - **EGY képernyőn EGY igazság lehet egy számról.** Két másolat közül az egyik mindig lemarad
     egy feltétellel, és a felület nem hibát ad, hanem KÉT egyformán magabiztos számot
     (mérve: 60 700 vs 53 800 Ft egy lapon). A definíció EGYETLEN exportált függvény
     (`isBilledModule`, `src/tenant/modules.ts`; hívói `src/server/adminViews.ts` +
     `src/tenant/subscriptionAdmin.ts`), és ⚠️ **az ÉRTÉK egy forrásra kötése NEM elég, ha a
     PREDIKÁTUM duplán marad** — a periódus-feltétel duplikációja tízszeres eltérést adott
     (5 570 vs 55 700). Az érték és a rá vonatkozó feltétel EGYÜTT egy szabály.
   - **Döntés ELŐTT a megmutatás legyen TELJES.** Visszafordíthatatlan lépés előtt (kiküldés,
     fizetés) rögzített magasságú előnézet csak akkor, ha bizonyítottan elfér. A csonkolás
     mindig a VÉGÉT veszi el — ott pedig a jogi rész áll (aláírás, leiratkozó-link, jogalap):
     mérve 560px keret vs. 785/1056px levél, görgetősáv nélkül. A fail-safe irány: a beégetett
     méret nagyvonalú **PADLÓ**, amit a JS lefelé igazít.

<!-- distill:begin 487c31735b0022cf 20261019T060329Z -->
### ⏳ Desztillált javaslat — ELHELYEZÉSRE VÁR (20261019T060329Z)
> **Kért hely a review szerint:** §B — Dizájn (6e után, új betűs alpont)
> **Forrás-memória:** 2026-10-04_tobb_email_cim_egy_leadhez.md · 2026-10-04_mock_szoveg_kezi_atiras.md · 2026-10-04_generator_tenyhuseg_3hiba.md
> **Review:** `_inbox/20261011T020001Z.md` (113. sor)
> A gép a SZAKASZ végére tette; a pont-szintű helyet ember dönti el. Elfogadás = a keret-kommentek és ez az idézet-blokk törlése.

6f. **A kurátor keze erősebb a gépi újrafuttatásnál; az elutasított jelölt nem jut a vendég elé.** (a) Amit egy ember
   kézzel megváltoztatott, azt egyetlen gépi út sem írja felül: a kurátor e-mailje (`raw.emailCuratedAt`) után a
   re-enrich/backfill/scrub a `raw.email`/`raw.otherEmails`-t nem mozdítja, csak a kontakt-naplóba ADHAT
   (`src/scraper/curatorEmail.ts`, ADR-0321 ③); a kézi mock-szöveg (`inputs.copyManual`) az AI-recopy UTÁN is
   rávetül (ADR-0323 D3). Az ürítés is kurátori döntés — az üresen hagyott mező üres marad. (b) A 6e auditálható
   elvetése a KIMENETRE is köt: a főkönyvben elutasított kontakt nem kerül a vendég-oldalra
   (`guestVisibleContact`, `src/engine/siteData.ts`). ⚠️ Az elutasítás minősége is mérendő: az ISP-postafiókot
   (`axelero.hu`, `t-email.hu`) a hiányos FREEMAIL-lista „idegen domain”-nek ítélte.
<!-- distill:end -->


<!-- distill:begin 385ae37b5f00e2cc 20261019T060329Z -->
### ⏳ Desztillált javaslat — ELHELYEZÉSRE VÁR (20261019T060329Z)
> **Kért hely a review szerint:** §B — Dizájn (a 17. pont alpontjai közé, a VALÓDISÁG után)
> **Forrás-memória:** 2026-10-05_piac_vk_elsobbseg.md
> **Review:** `_inbox/20261011T020001Z.md` (107. sor)
> A gép a SZAKASZ végére tette; a pont-szintű helyet ember dönti el. Elfogadás = a keret-kommentek és ez az idézet-blokk törlése.

   - **Tényhűség > piaci vonzerő (ADR-0328, tulajdonosi döntés).** Ha a vendég-kritikus forrás-alapon kifogásol egy tételt, a piaci kapu azt nem hiányolhatja számon: a tétel kikerül a Piac `missed` listájából, és a csak-hiányra épülő Piac-FLAG PASS lesz, ha nem marad tétel (`subordinateToCritic`, `src/generator/marketCheck.ts`). A piaci bíró csak FORRÁS-tényt hiányolhat (`isSourcedMiss`), és a forrás-egyezés tagmondat-szintű ÁLLÍTÁS, nem szóegyezés (`proseAffirms`: tagadás, „reggeli után”, „állatkert” ≠ kert, ≥1 km ≠ közel). Két őr ellentmondásánál a sorrend kötött, nem esetenkénti.
<!-- distill:end -->


<!-- distill:begin a5d37640b6b4afd8 20261019T060329Z -->
### ⏳ Desztillált javaslat — ELHELYEZÉSRE VÁR (20261019T060329Z)
> **Kért hely a review szerint:** §B — Dizájn (a 6b pont ① felsorolásának végére, negyedik rétegként)
> **Forrás-memória:** `2026-09-26_elek_lead_telefonon.md`
> **Review:** `_inbox/20260927T020001Z.md` (65. sor)
> A gép a SZAKASZ végére tette; a pont-szintű helyet ember dönti el. Elfogadás = a keret-kommentek és ez az idézet-blokk törlése.

   - ④ **KÉPMINŐSÉG A TELJES KÉPEN — determinisztikus, AI nélkül (2026-09-26).** A vision-pontszám
     a képnek AZT a részét ítéli, amit kérdezünk: a Laguna Places-fotója **92 pontot** kapott
     („tiszta égbolt"), miközben az ALSÓ FELE 85 %-ban fekete volt (átlag-luma 23) — posterizált
     sötétkék folt, és a 19 stílusból 12-ben ez lett az első kép. A modell az EGET ítélte, a
     talajt nem. Ezért a pontszám determinisztikus levonást kap (`src/generator/photoHealth.ts`,
     sharp, 320 px-en): fél-fekete (`BLACKOUT_DARK_PCT = 60` % sötét **ÉS** `BLACKOUT_MEAN_L = 45`
     alatti átlag) → **−45**; egészében sötét → **−15**.
     ⭐ **A levonás a TÁROLT verdiktbe kerül** (`scoreHeroCandidates` a már letöltött bájtokból;
     `healthAdjustCachedScores` a régi sorokat idempotensen javítja `[képminőség]` jellel) — így
     mind a NÉGY olvasó (generálás · élesítés · szerkesztő · felülbírálat) ugyanazt látja, és a
     sorrend nem billen vissza. Mérve: a Laguna-hero 92 → 47 (a kurátori küszöb alá), az új hero a
     2. Places-kép; Tihany 19/19 változatlan (nincs levonás). ⚠️ Ez a §B.6b „a MÉRET nem a
     TARTALOM" tételének ikre: a **pontszám sem a tartalom**, ha a modellt a kép egy részére
     kérdeztük.
<!-- distill:end -->


<!-- distill:begin 2ebe3c10a3a6bc2e 20261019T060329Z -->
### ⏳ Desztillált javaslat — ELHELYEZÉSRE VÁR (20261019T060329Z)
> **Kért hely a review szerint:** §B.18 (új felsorolás-pont a „A nyelv FORRÁSA felületenként eltér" után)
> **Forrás-memória:** `feedback_widening_a_shared_list_needs_per_consumer_decision.md`
> **Review:** `_inbox/20260920T020001Z.md` (75. sor)
> A gép a SZAKASZ végére tette; a pont-szintű helyet ember dönti el. Elfogadás = a keret-kommentek és ez az idézet-blokk törlése.

   - **A nyelv-HALMAZ is felületenként más — két lista, két kérdés (ADR-0128).**
     `siteLangs()` = mit adhatunk el a VENDÉGNEK (a `LANG_NAME` kulcsai, a multilang-modul
     célhalmaza); `uiLangs()` = miben van MEGÍRVA a saját felületünk. ⛔ A másodikat **VEZESD
     LE, ne írd meg kézzel**: az `uiLangs()` a `COUNTRY_LANG` értékeiből származik — *piacot
     nyitni az, ami UI-nyelvet érdemel* (§H.27). Két kézzel karbantartott lista előbb-utóbb
     elcsúszik; egy levezetett nem tud. Kód: `src/i18n/lang.ts`.
   - **Adat-térképből jövő NÉV is vevő-oldali felirat.** A nyelvek neve nyers magyar
     adat-térképből jött, tehát egy lengyel tulaj magyarul olvasta volna. A `T()` katalógus-
     kinyerő CSAK literált lát, ezért egy `T(lang, adat.name)` egyetlen nevet sem fordítana le
     — külön lokalizáló kell (`langNameLocalized`, `src/i18n/mail.ts`).
   - **Egy közös lista BŐVÍTÉSE sosem „csak adat".** Mielőtt elemet adsz hozzá, **sorold fel a
     fogyasztóit, és mindegyiknél KÜLÖN mondd ki, hogy a bővítés neki is helyes-e.** Mérve: a
     `LANG_NAME` 10 → 29 bővítése négy fogyasztóból **háromnál** némán rontott volna (üres
     zászló-SVG ismeretlen kódra · 28 konzol-nyelv, mind AI-csomagot indítva · magyar nyelvnevek
     idegen tulajnak). Amelyik fogyasztót nem nézted meg, ott lesz a csendes rontás.
<!-- distill:end -->


## §C — Outreach (jog)
8. Hideg megkeresés = célzott, személyre szabott, **leiratkozható** (nem tömeg-spam). GDPR/Grt.-tudatos.
9. Külön küldő-domain + SPF/DKIM/DMARC (deliverability), a fő domain égetése tilos.
9b. **Országonkénti feladónév (ADR-0521, tulaj 2026-11-30).** A személyes levelet (a tulaj levele, a személyes
   változat, a nem-nyitó levél: From + aláírás + törzs) az ORSZÁG helyi személyneve írja alá (`country.sender_name`).
   ⛔ Külföldi levélben a magyar feladó neve SOHA; ország saját név nélkül = nincs kész, levél nem megy ki (nem a magyar
   név helyettesíti). Új ország felvételénél a feladónév KÖTELEZŐ mező (a gép az ország nyelvén előre kitölti).
   Őr: `scripts/country-sender-name-check.mts`.

   **Enforce-olható kontraktus** (a jog/provenance-őr erre horgonyoz — FÁZIS-kötött):
   - **Minden kiküldött hideg megkeresés KÖTELEZŐ elemei:** (1) működő, egy-kattintásos **leiratkozó-link**; (2) azonosítható, valós **feladó-identitás** (ki ír, milyen jogalapon — Grt. jogos érdek + GDPR-tájékoztatás elérhető); (3) **személyre szabott** tartalom (a konkrét lead adatára/mockjára hivatkozik — NEM azonos tömeg-szöveg); (4) nem félrevezető tárgy/feladó (nem tettet létező kapcsolatot). A küldés külön domainről, SPF/DKIM/DMARC-kal.
   - **A KÖTELEZŐK HORDOZÓJA csatornánként más (ADR-0112, tulajdonosi döntés 2026-09-08).** A négy elem a MEGKERESÉS EGÉSZÉBEN kötelező, nem feltétlenül az üzenet-szövegben: a levélben (1)+(2) a levél testében van, a MOBIL úton (MMS+SMS pár) a szöveg meghívás, és (1)+(2) a linkelt előnézet-oldal lábazatában él. Amit ez KÖT:
     - a szövegben MARAD (3) a lead neve **prózában** és (4) a terv-keretezés — ⛔ a linkben lévő olvasható slug és a saját domainünk NEM számít bele (a kapu a prózán mér, nem a nyers szövegen; 2026-09-08-án mérve egy névtelen tömeg-szöveg PASS-t kapott az URL-je miatt);
     - a link a kötelezők EGYETLEN hordozója, ezért elérhetetlen/hiányzó link = kiút nélküli megkeresés → küldés-tiltó;
     - a hordozó oldalnak a **megkeresés** jogalapját is ki kell mondania (a „megtekintés adatai rögzülnek" a TRACKING jogalapja — nem ugyanaz), és meg kell neveznie a hirdetőt;
     - a hiba-ágak (hiányzó mock-fájl, 404) is viszik a lábazatot, amíg a token érvényes;
     - **A LEIRATKOZÁS PUSH-TILALOM, NEM KIZÁRÁS (tulajdonosi döntés, 2026-09-08):** a leiratkozott ember a kapott linket megnyithatja, a tervet megnézheti és meg is rendelheti — de ezen az úton NEM mérünk (nincs `recordView`, nincs esemény-beacon) és NEM nyomunk (nem keletkezik új ajánlat, nincs döntés-segítő kártya, nincs utókövetés). ⭐ Az ÁR viszont a már meglévő ajánlatot követi (2026-09-25, ADR-0112 módosítás): a lap ugyanazt mutatja, amit a rendelés terhel — a levélben írásban ígért kedvezményt a leiratkozás nem vonja vissza. ⛔ A lap ilyenkor nem viselheti a követett lábazatot: az azt állítja, hogy rögzítjük a megtekintést — §B.17 magunkra is áll.
     - **A KIÚT ÚTVONALA (tulajdonosi döntés, 2026-09-08 — nem újratárgyalandó):** a mobil úton a leiratkozás **a mért oldal megnyitásával** történik, a link az oldal **legalján**. A §C.1 „egy-kattintásos" követelménye tehát a levél-úton betű szerint, a mobil-úton EZEN AZ ÚTON teljesül. Vállalt következmény: a leiratkozás-szándékú megnyitás is beleszámít az ADR-0088 §4 hármas küszöbébe (a harmadikra jár a −50% ajánlat); további küldést ez nem eredményez, mert a leiratkozás után a suppression zár.
     - **A TÖRÖTT PÁR MAGÁTÓL HELYREÁLL (ADR-0112, tulajdonosi rendelet):** ha az MMS kiment és a kísérő SMS nem, a címzettnél kiút nélküli reklám-kép marad — ezért ① a pár EL SEM INDULHAT, ha kevesebb mint 60 perc van a küldési ablak végéig (az MMS visszavonhatatlan, éjjel pedig nem javítunk), ② percenkénti automata újraküldés backoff-fal, ahol az „ablak zárva"/„modem foglalt" NEM használ el próbálkozást, ③ a sorozat végén EGYSZER riasztás az operátornak SMS-ben ÉS e-mailben. Időközbeni leiratkozás LEZÁRJA a párt (a kiút megvan). ⚠️ A STOP-válasz feldolgozása továbbra sem létezik.
     - **A FELADÓ-AZONOSÍTÁST A KONFIGURÁCIÓN MÉRJÜK, NEM A SZAVAKON (ADR-0130, 2026-09-13 mérve):** a kiküldött levél lábazata azt mondta magáról, hogy „**(nem valódi)**", és a kapu zöld PASS-t adott rá — mert minden §C.2 szabály a SZÖVEGET mérte, a szöveg pedig pontosan azt írta, amit a config diktált. A kapu ezért mezőnként méri a ténylegesen KINYOMTATOTT azonosító-értékeket: ① kitöltött-e, ② **valódi alakú-e** (adószám ellenőrző számjegy, nyilvántartási szám-alak, szabvány szerint FENNTARTOTT levél-domain — RFC 2606/6761, megjegyzést viselő bejegyzett név), ③ nem a `.env.example` minta-értéke. ⛔ **Szó-feketelista tilos** (kétszer sült el helyes értékre: `xXx` token, valós adószám) — a kérdés nem az, hogy „teszt-szagú-e", hanem hogy **lehet-e valódi**. A lelet STRUKTURÁLT (melyik env, mit nyomtatna a levél, mit mért a kapu). A hamis FLAG ugyanolyan bukás, mint a hamis PASS, ezért az ÉLES konfig-értékek pozitív esetként ki vannak tűzve az önteszten.
     - **⛔⛔ MINDEN outreach-garancia ALANYA az EMBER, nem a rekord (ADR-0122/0123).** A rekord a
       mi könyvelésünk belügye; a címzett akkor is EGY ember, ha nálunk két sorban szerepel.
       Következmények, mind mérve:
       - **Suppression személy-szintű**: bármely sor ugyanazzal a (normalizált) címmel vagy
         számmal + opt-out → tilt (`isEmailSuppressed` / `isPhoneSuppressed`,
         `src/outreach/sendBatch.ts`). Ez élesben HELYES viselkedés, nem hiba. ⚠️ Következmény a
         teszt-parkra: a teszt-leadek a tulaj saját adatait hordozzák, ezért **egyetlen kattintás
         lezárhatja az egész parkot** — ha „mindenkinél leiratkozott van", ne a kódot keresd
         először, hanem számold meg, hány sor van ténylegesen leiratkozva.
       - **Egy-lövés CÍM-szinten, nem sor-szinten**: a `WHERE stamp IS NULL` két külön soron
         mindkettőt átengedi, READ COMMITTED alatt két párhuzamos küldő is szabadnak olvassa →
         a claim a normalizált címre vett `pg_advisory_xact_lock(hashtext(addressKey))`-ban fut,
         és a küldhető LISTA is címenként EGY sort kínál.
       - **Illesztés normalizált alakon, az ÖSSZEHASONLÍTÁSNÁL is** (`normalizeEmail`,
         `src/email/address.ts`), ne csak íráskor. ⚠️ A nyers egyenlőség évekig VÉLETLENÜL
         tartott: minden scraper-út kisbetűsít, ezért 397/397 cím kanonikus volt — **az adat a
         hibát ki sem tudta fejezni**. A lyuk a KEZELŐ ÁLTAL GÉPELT mező volt. Ahol két tévedés
         ára eltér (túl-illesztés = egy elmaradt hideg levél; alul-illesztés = jogsértés), az
         olcsóbb hiba felé kell dönteni. ⛔ De a hatókört KI KELL MONDANI: nincs plus-alcímzés-
         és nincs Gmail-pont-összevonás — az harmadik fél postafiók-szemantikájáról szóló, nem
         mért állítás (a pont a Gmailen kívül MÁS embert tiltana). Az őr negatív állítással pinezi.
       - **A VISSZAVONÁS annyira érjen el, amennyire a tiltás — de egy tapodtat sem tovább.**
         Cím-szintű tiltás + egy sort mozdító visszavonás = a felület azt írja, „újra küldhető",
         miközben a küldés tiltott marad (élőben mérve: `ok:true` + `isEmailSuppressed → true`).
         Oldd fel az összes sort, amit a tiltás OLVAS, mindet naplózva, majd **mérd újra** a valódi
         predikátumokat — és ha más kulcs (telefon) még tilt, NEVEZD MEG, ne oldd fel csendben.
         A túl-visszavonás a veszélyes irány.
       - **A szabály és amit a képernyő mond róla, UGYANAZ legyen.** A tiltást a kártya a
         KATTINTÁS ELŐTT mondja ki, ne a visszautasító sávban — különben az operátor egy
         „nem vonható vissza" megerősítést nyom le egy HALOTT gombon.
       - **A szabály előtti adat marad.** Az őr TÉNYKÉNT írja ki, mi ment ki kétszer, nem
         bukásként — megtörtént, nem visszavonható.
     - **Ismétlődő kártyás megbízás = pecsételt hozzájárulás + visszavonhatóság (ADR-0088 ⑨).**
       Automata, ismétlődő kártyaterhelés (MIT) CSAK explicit, PECSÉTELT vevő-hozzájárulással
       indítható (ÁSZF-verzió + checkout-hozzájárulás rögzítve: `order_intent.recurring_consent_at`
       / `recurring_consent_text`, a szöveg `RECURRING_MANDATE_V1`, `src/legal.ts`), és a vevőnek
       elérhető **kétlépéses visszavonás** kell, ami a tokent **TÖRLI** (`revokeAutoCharge`,
       `src/payment/subscription.ts`) — megtartott token mellett egy későbbi kód újra terhelhetne.
       ⛔ Egykattintásos „bekapcsolás" NEM adható: a kártyaséma a tárolt hitelesítőt 3DS-kihívott,
       VEVŐ-INDÍTOTT fizetéshez köti — a megbízást a következő fizetési link kiegyenlítése adja
       újra. Élesítés-kötés: az ÁSZF-szöveg és az admin-visszavonás EGYÜTT megy ki.
   - **Enforce NOW:** ha bármilyen outreach-drafot (email/SMS szöveg) írunk, a jog/provenance-őr ELŐBB ellenőrzi a fenti 4 elemet + a §A demo-framing állítást (a linkelt mock előzetes terv, nem „a te oldalad kész").
   - **Enforce NOW (küldő-pipeline kapu — MEGÉPÜLT 2026-08-01, újramérve 2026-09-17):** EGYETLEN őrzött küldő-út (`sendOutreachMail`, `src/outreach/sendBatch.ts`) — konzol-gomb + batch + CLI mind ezen konvergál; minden előfeltétel a küldés pillanatában újra fut. A §C ma **KILENC kapu EGYIKE** ezen az úton, ezért a „küldhető" jelvény önmagában nem verdikt: a döntő sornak a művelet SAJÁT predikátumát kell lefuttatnia száraz módban (`sendOutreachMail(id, { dryRun: true, probe: true })`). ⛔ **Suppression SZEMÉLY-szintű** (lásd fent). `List-Unsubscribe` + `List-Unsubscribe-Post: One-Click` fejléc nélkül a pipeline nem ad át levelet az adapternek (RFC 8058; `src/email/outreachEmail.ts`, ellenőrzés `sendBatch.ts`). Atomi `created→sent` claim a küldés előtt (nincs duplázás). `SmtpEmailSender` valós (nodemailer, `src/email/sender.ts`; hiányzó `SMTP_URL`/`OUTREACH_FROM` → konstruktorban bukik), lokálban `ReservedRecipientGuard` védi. A korábbi „ma nincs küldő-modul, `smtpUrl` üres" megjegyzés ELAVULT.
   - **⛔⛔⛔ Aki VÁLASZOLT és elutasított / jelezte, hogy nem érintett, SEMMILYEN további megkeresést nem kap (tulajdonosi rendelet, 2026-10-26).** Se próba-kampány, se emlékeztető, se eszkalációs ajánlat, se „új terv”. Mérve 2026-10-26: az újrakereső próba-levél kiment négy olyan címre, aki korábban elutasított vagy jelezte, hogy nem az ő szállása (az egyik kétszer kért törlést). A SUB az ADR-0348 „az elutasítás nem leiratkozás, megkapja” pontjára hivatkozott. **A jogi minősítés és a küldési gyakorlat KÜLÖN kérdés:** jogilag a válasz továbbra sem opt-out (nem suppression-esemény), a küldésből viszont kizár. Minden tömeges vagy ismételt küldés előtt az `outreach_reply`-s leadek kiesnek, kivéve a kifejezetten érdeklődőket. **Kétes esetben NEM küldünk.** Az ADR-0348 „megkapja” pontja küldésre érvénytelen. Kód (nem teljes lista): `src/outreach/trialCampaign.ts` (`repliedLeads`), `src/outreach/autoDispatch.ts` (`outreach_reply`-kapu); minden új ismételt küldési útnak ugyanez a kapu kell.

<!-- distill:begin 2bc9fd2f2c09a87c 20261019T060329Z -->
### ⏳ Desztillált javaslat — ELHELYEZÉSRE VÁR (20261019T060329Z)
> **Kért hely a review szerint:** §C (új alpont) — a „már ügyfél” kapu
> **Forrás-memória:** 2026-10-13_elek_eles_teszt_harom_szerep.md, 2026-10-13_elek_eles_leletek_javitasa.md
> **Review:** `_inbox/20261019T060001Z.md` (33. sor)
> A gép a SZAKASZ végére tette; a pont-szintű helyet ember dönti el. Elfogadás = a keret-kommentek és ez az idézet-blokk törlése.

- **⛔ Hideg megkeresés ügyfélnek SOHA (O-1, 2026-10-13).** Ha a lead SAJÁT oldallal rendelkezik
  (tenant vagy kifizetett első rendelés, `ownedSiteForLead`) VAGY van BÁRMILYEN `free_trial` sora
  (aktív, lejárt, konvertált vagy purge-ölt), a hideg „itt egy terv” levél/SMS/MMS tilos. Az ilyen
  embert a próba-kampány kezeli. EGY predikátum minden hideg úton: `alreadyCustomerBlocks`
  (`src/outreach/customerGate.ts`), hívói `sendOutreachMail` (`sendBatch.ts`) és a mobil kapuk
  (`sendOutreachSms.ts`), a konzol munkasávja ugyanezt mondja („nem kell — már ügyfél”).
  Mérve: előtte egyetlen küldő-kapu sem kérdezte a próbát, a piszkozat „minden kapu zöld”-et írt
  egy próbázó tulajra.
<!-- distill:end -->


<!-- distill:begin 95a3a3a03c7f1a6d 20261019T060329Z -->
### ⏳ Desztillált javaslat — ELHELYEZÉSRE VÁR (20261019T060329Z)
> **Kért hely a review szerint:** §C — Outreach (jog)
> **Forrás-memória:** 2026-10-05_sajat_megnyitas_nem_szamit.md · project_after_deploy_mock_view_backfill.md · 2026-10-04_riport_modul_1_kor.md
> **Review:** `_inbox/20261011T020001Z.md` (101. sor)
> A gép a SZAKASZ végére tette; a pont-szintű helyet ember dönti el. Elfogadás = a keret-kommentek és ez az idézet-blokk törlése.

   - **A mérés alanya is az EMBER — és csak az, akit mérni állítunk.** (1) A saját megnyitás nem lead-látogatás: a pilot-másolat, a konzol-link és a levél-előnézet `?sajat=1` jelölést kap, a lap beacon nélkül szolgálódik ki (ADR-0327; mérve: a tulaj SMS-másolatának megnyitása a lead látogatásaként számolódott). (2) A `mock_view` nyers User-Agentet/referrert NEM tárol, csak kinyert mezőket (`device`/`os`/`browser`/`referrer_host`, migráció 0087, ADR-0322 ③) — a mock-lap adatkezelési tájékoztatója ezt állítja, tehát §B.17c alapján a régi sorok backfillje nélkül hamis lenne (`scripts/mock-view-backfill-ua.mts`). (3) Gépi megnyitás (link-ellenőrző, headless) és bot nem számít (ADR-0291).
<!-- distill:end -->


<!-- distill:begin b97ef0e3e0a3610c 20261019T060329Z -->
### ⏳ Desztillált javaslat — ELHELYEZÉSRE VÁR (20261019T060329Z)
> **Kért hely a review szerint:** §C — Outreach (jog)
> **Forrás-memória:** feedback_outreach_legal_basis_settled.md
> **Review:** `_inbox/20261011T020001Z.md` (94. sor)
> A gép a SZAKASZ végére tette; a pont-szintű helyet ember dönti el. Elfogadás = a keret-kommentek és ez az idézet-blokk törlése.

   - **⛔ LEZÁRT KÉRDÉS — a megkeresés jogalapja (tulajdonosi rendelet, 2026-10-09).** A Grt. / jogos érdek / e.v.-vs-cég kérdés ELDÖNTVE, a megkeresés megy; a jog-őr ilyen FLAG-jét nem visszük a tulaj elé, és nem nyitjuk újra (a §A.20 mintájára). A fenti négy kötelező elem (leiratkozás, feladó, személyre szabás, nem félrevezető) ettől VÁLTOZATLANUL kötelező.
   - **Válasz ≠ leiratkozás — JOGILAG.** Az elutasító vagy bármilyen válasz (`outreach_reply`) nem opt-out és nem suppression; csak a leiratkozó-link vagy a kifejezett leiratkozási kérés az. ⛔ A KÜLDÉSBŐL viszont kizár: elutasító vagy nem érintett válaszoló semmilyen további megkeresést nem kap (2026-10-26, lásd a §C „Aki VÁLASZOLT és elutasított” pontot).
<!-- distill:end -->


<!-- distill:begin 52f9bef26a208e4f 20261019T060329Z -->
### ⏳ Desztillált javaslat — ELHELYEZÉSRE VÁR (20261019T060329Z)
> **Kért hely a review szerint:** §C — Outreach (jog)
> **Forrás-memória:** reference_mms_relay_cuts_pair_sms_link.md · 2026-10-06_mms_par_modem_sav.md · 2026-10-07_mms_kuldo_javitas.md · 2026-10-09-ingyenes-proba-C2b-sms-eles.md
> **Review:** `_inbox/20261011T020001Z.md` (88. sor)
> A gép a SZAKASZ végére tette; a pont-szintű helyet ember dönti el. Elfogadás = a keret-kommentek és ez az idézet-blokk törlése.

   - **A „sent” = IGAZOLT kiküldés, nem átadás (ADR-0332).** Mérve 2026-10-06: tömeges pár-küldésnél a relay az MMS-hez leállította a modemet, a 3–4 részes kísérő SMS LINKES vége elveszett, az `sms_outbox` mégis `sent`-et mondott — csak az injektálást nyugtázta. A címzett kiút nélküli reklám-képet kapott. Szabály: az MMS és a kísérő SMS egy egység a modem-sávon (`src/sms/modemLane.ts`: MMS csak üres sávon indul; a következő lead csak a pár igazolt kiküldése után), és a státusz CSAK a gammu `sentitems` minden részre kiterjedő igazolása után lesz `sent`. Ez a §B.17c alkalmazása a csatornára: a saját státusz-mezőnk is állítás. Kapcsolódó kapuk: mobil-pár és hideg SMS CSAK magyar mobilszámra (`isHuMobileE164`); a végleges elutasítás (2517) `failed` + riasztás.
<!-- distill:end -->


<!-- distill:begin d5e1ddd343cc87da 20261019T060329Z -->
### ⏳ Desztillált javaslat — ELHELYEZÉSRE VÁR (20261019T060329Z)
> **Kért hely a review szerint:** §C — Outreach (jog)
> **Forrás-memória:** feedback_mock_send_window_weekday_9_16.md · 2026-10-06_mock_kuldesi_ablak_hetkoznap_9_16.md · 2026-10-08_valasz_az_iranyitopultrol.md · 2026-10-09-ingyenes-proba-C-lejarat-folytatas.md
> **Review:** `_inbox/20261011T020001Z.md` (82. sor)
> A gép a SZAKASZ végére tette; a pont-szintű helyet ember dönti el. Elfogadás = a keret-kommentek és ez az idézet-blokk törlése.

   - **KÜLDÉSI ABLAK — megkeresés CSAK hétköznap 9:00–16:00 (Europe/Budapest) (ADR-0334, tulajdonosi rendelet 2026-10-06).** Hideg megkeresés (e-mail, MMS-pár, önálló SMS) ezen kívül nem indul, a sor áll, és a következő hétköznap 9-kor folytatódik. Ugyanez az ablak vonatkozik a megkeresésre adott konzol-válaszra (ADR-0340) és a próba-értesítőkre. ⛔ Az élő-teszt kapcsoló (`MOBILE_SEND_WINDOW_OFF`) ezt NEM oldja fel — az csak a régi 8–20-as mobil-ablakot kapcsolja. Kivétel: a már elindult pár kísérő SMS-e és a pár-javítás (a kiút helyreállítása nem új megkeresés). Igazságforrás: `MOCK_OUTREACH_WINDOW` (`src/sms/sendWindow.ts`), szerver-kapuk: `sendOutreachMail` / `startOutreachPair` / `sendOutreachSms`.
<!-- distill:end -->


## §D — Deploy (a CLAUDE.md §0 tükre)
10. Lokál-először; élesre **VERZIÓ megy, nem fájl-másolat** (ADR-0053): az élesítés egy
    MEGNEVEZETT COMMIT kicsekkolása + a verzió felírva az éles gépre, `bash
    scripts/deploy-prod.sh <commit> [--go]`-val (csak `origin/main`-en lévő commit; dry-run
    alapból). ⛔ A korábbi „csak a módosított fájlokat visszük" szabály FELÜLÍRVA — az termelte,
    hogy az éles 8 különböző dátum fájljaiból összeálló kollázst futtatott, ami egyetlen
    commitban sem létezett és sehol nem lett tesztelve. A diff-before-deploy elve ATTÓL MÉG ÁLL.
    Push-onként ÚJ scope-olt engedély (CLAUDE.md §0.3). Zárás = tételes commit + `scripts/land.sh`;
    a „felküldve" csak az `origin/main` igazolt tartalmazása után mondható ki.
    **Az éles cél ÉL** (Hetzner CX23/Debian13, `/opt/citoviso/app`, `citoviso-public` :4800 /
    `citoviso-console` :4600, ADR-0024 óta) — a „TBD" nem áll.
    - ⚠️ **A zöld deploy nem garantálja, hogy a látogató az újat kapja.** A CDN a statikus
      css/js-t órákig a régivel szolgálja ki (mérve `max-age=14400` = 4 óra, `cf-cache-status:
      HIT`, purge-kulcs nincs a prod `.env`-ben) → a HTML új, a stíluslap régi. Ellenszer:
      tartalom-hasított asset-URL (`?v=<sha1 8 jegy>`, `withAssetVersions`), és CSS/JS-t érintő
      deploy után az **ÉLESEN kiszolgált** fájlt mérd, ne a lokálisat.
    > A kanonikus deploy-doktrína a `CLAUDE.md` §0; ez a pont annak a tükre. Ha a kettő eltér,
    > a `CLAUDE.md` nyer — és ezt a sort kell javítani.

## §E — Üzleti pozicionálás
11. A kommunikáció horga a **booking-jutalék megtakarítása**, nem a honlap ára.
12. A skálázhatóság feltétele az **önkiszolgáló admin** (support ~0). Ha egy feature növeli a per-tenant supportot, az invariáns-sértés.
12b. **A publikus honlap/kommunikáció a VEVŐ hasznáról szól, nem a mi mechanizmusunkról.** A célszemélyt nem érdekli a technikai hátterünk (pipeline, motor, iparág-agnoszticitás, „konfidencia-kapu") — minden szekció vevő-ELŐNYT mutat (több vendég, profi + mobil megjelenés, megtalálhatóság), nem folyamatot. A lap GERINCE a **minta (mock) igénylése** — a személyre szabott előnézet a fő horog. A technikai büszkeség legfeljebb egy halk mondat, nem szekció. Bizalom customer-nyelven („a saját adataidból, a te jóváhagyásoddal, kockázatmentesen"), nem fejlesztő-nyelven.
12c. **Modult CSAK láthatóan adunk el (ADR-0015).** Az entitlement önmagában — vizuális bizonyíték nélkül — NEM konvertál („sosem-látott modulért nem áldoz pénzt senki"). A konverzió szíve a **vizuális modul-konfigurátor + élő előnézet**, nem a provisioning-gerinc (az a rá ülő kereskedelmi réteg). Az adat nélküli modul az előnézetben minta-állapottal MEGmutatható (félreérthetetlen minta-jelöléssel, a demó-fotó-logikával — §B.17 fázis-határ), de az élő oldalra soha adat-fedezet nélkül.
12d. **A kiküldési SORREND a horgot követi: honlap nélküli → elavult → modern (ADR-0409, tulajdonosi döntés 2026-10-27).** A termék horga a gyenge vagy hiányzó online jelenlét, ezért a modern saját honlapos lead csak akkor kerül sorra, ha a `no_site` és az `outdated` elfogyott. Mérve 2026-10-27: 116 modern honlapos lead ment ki, a tulaj kifogásolta. Honlap-osztály: `no_site` = `qualification='no_site'` vagy `raw.websiteStatus ∈ {none, portal_only}`, aztán `outdated`, `modern`, besorolatlan. A sorrendet ma a lead ORSZÁG-sorának `dispatch_sites` listája adja (alapból no_site → outdated → modern → besorolatlan; a listán nem szereplő osztály nem kerül sorra), osztályon belül az e-mail-címes lead megy előbb (`src/outreach/autoDispatch.ts`). Ugyanez a sorrend köti a kurátori előkészítést, a szövegírást és az ítélet-sort is.
12e. **Szabványos előfizetés, nem egyedi szerződés (tulaj, 2026-11-28).** A Citoviso olyan, mint egy Netflix-előfizetés: bekapcsolod, használod, ameddig akarod, és lemondod, ha megunod, drágállod vagy nem tetszik. Mindenkinek ugyanaz a csomag és ugyanazok a feltételek. Egyedi szerződést, egyedi feltételt vagy leadenként írásban rögzített külön megállapodást NEM vállalunk: a tömegre megyünk, nem a testre szabott megoldásra. Következmény: válasz-javaslat (Poe), automata válasz és bármely vevő felé menő szöveg soha nem ígér egyedi megállapodást, egyedi feltételt vagy azok írásos rögzítését. Ha a lead ilyet kér, a javaslat ezt nem ígéri, és nem is utasítja el kerek perec; a tulaj dönti el, felhívja-e (a telefon a vevő-információ gyűjtésére jó, nem alkura). Ez a szabály különösen fontos, amikor a válaszok tömege miatt automata válasz megy ki. Forrás: Afamado Panzió válasza („bármilyen konkretizálás… írásban kell rögzíteni”), Poe tervezete ezt megígérte, a tulaj: „az, hogy egyedileg rögzítünk minden feltételt, azt nem”.

## §F — Saját-honlap detektálás (presence)
13. **A „nincs saját honlap" állítás bizonyítást igényel, nem a hiány feltételezését.** A Google Maps `websiteUri` hiánya NEM bizonyíték — csak azt jelenti, hogy a Maps-profilhoz nincs kötve honlap. A leadet aktívan verifikálni kell (domain-guess + HTTP-proba, kiegészítő web-search a farokra).
14. **Talált honlap CSAK geo/kontextus-egyezéssel érvényes.** Egy domain akkor számít az adott lead saját honlapjának, ha a lekért oldal a márka-magot ÉS a lead **SAJÁT VÁROSÁT** (nem a régió-címkét) is korroborálja — a város **HELYETTESÍTI** a régió-tokeneket, SOHA nem uniózik velük (egy sugaras régió sok települést fog át → az unió fals pozitívot enged; ADR-0043, kódban kimondva: `src/scraper/enrichPresence.ts`). A cím szabad szövege TILOS horgony (a `hungary` token 40/56 leadnél szerepel). Korrobációs rétegek: (a) **márka-a-domainben** (a saját oldal a cégről van elnevezve; köznév és FÖLDRAJZI token nem korroborál), (b) white-label **aldomain-farmok** kizárása (property-név az aldomainben: `x.hungaryhotel.net`), (c) **megosztott-kontakt őr** (egy telefonszám egy üzleté). **Brand-only egyezés = COLLISION, elvetendő** — a cégnév ütközhet másik településen működő, teljesen más vállalkozással (bizonyított: Rózsakő ház/Badacsony ↔ Rózsakő Étterem/Kisvárda). Ez az A4 konfidencia-kapu tükre a presence-rétegben.
14c. **Magyar nevek szabadon flip-elnek — a domain-guess-nek a FORDÍTOTT token-sorrendet is próbálnia kell.** A „típus-szó + tulajdonnév" magyar cégnevek megcserélődhetnek a domainben („Panzió Sissi" ↔ „Sissi Panzió" → a valós domain `panziosissi.hu`, nem `sissipanzio`). Csak a név-sorrendű host-tippelés **fals negatívot** ad (van saját oldala, mégis `no_site`). Ez a §F.14 ikertétele: a 14. a fals POZITÍVot (brand-collision) tiltja, a 14c a fals NEGATÍVot (elmulasztott flip) fogja el. Kód: `candidateHosts` (`src/scraper/enrichPresence.ts`) a reverzált token-sorrendet is generálja.
15. **Parkolt / eladó / builder-placeholder oldal nem saját honlap** („ez a honlap eladó", domain-parking) → `none` marad.
15b. **Portál-besorolás hoszt-CÍMKE szintű, sosem naiv substring.** A domain akkor „portál", ha (a) a hoszt-CÍMKE egyezik egy ismert portál-márkával (`labels.includes(brand)`, ill. `host === d || host.endsWith("." + d)`), VAGY (b) az útvonal katalógus-BEJEGYZÉST tartalmaz (`/szallashelyek/<entry>`). Naiv substring-egyezés HAMIS POZITÍVOT ad: `danubiushotels.com ⊃ "hotels.com"` → a lánc SAJÁT oldala „portál" lett. Fordítva: egy vállalkozás saját `/szallas/` aloldala az Ő tartalma, nem idegen katalógus-bejegyzés — csak konkrét bejegyzés-minta után minősül portálnak. Kód: `isPortalHost` (`src/scraper/qualify.ts`).
16. **Geo-verifikáció nélküli presence-check TILOS élesíteni:** hamis pozitívja jó leadet dob el („van már honlapja"). A naiv guess ezen a mintán 4/4 hamis pozitívot adott.
17b. **Soha ne tulajdoníts fotót vagy jellemzőt ellenőrzött entitás-párosítás nélkül — jobb NINCS fotó, mint téves.** Az A4 match-konfidencia low sávja (⛔) dobja a leadet; a medium sáv kontextuális felülvizsgálatot igényel. **A medium sávot KIZÁRÓLAG kurátori jóváhagyás oldja fel** („Jóváhagyom az egyezést”, `approvePortalMatch` → `readPortalListing(…, { curatorApproved })`). A jóváhagyás az adatlapot ÚJRAOLVASSA ($0), sikertelen olvasásnál a lead érintetlen marad, low sávot SOHA nem old fel. Feloldó út nélkül a medium sáv csendes örök TARTVA volt (fotó nélkül rögzítve, gomb nélkül). Őr: `scripts/portal-approve-check.mts`. (Piroska-eset: valódi 1,0★/27 vs. téves párosítás 4,6★/5 — a rating/vélemény-szám eltérése azonnal flag-elte volna.)

17d. **⛔ A SAJÁT KIMARADÁSUNK nem lelet a rekordról.** Az elérhetetlen adatforrás nem állítás
    az entitásról. Mérve 2026-09-09: a Places napi kvótánk kimerült (429), a `placesLookup`
    `if (!res.ok) return null`-lal néma nullává tette, a route catch-e üres tömbbé, a panel
    pedig ebből azt írta ki, hogy **„Ehhez a leadhez nem találtunk fotót."** — a tulaj a LEADET
    hibáztatta, miközben a lista mellette 10 képet mutatott. Ez a §F.13 általánosítása minden
    külső forrásra:
    - **`null` = „megkérdeztük, nincs találat".** Amit meg sem tudtunk kérdezni, az KÜLÖN TÍPUS
      az okkal (`PlacesUnavailableError` + `quota | auth | network | upstream`), és végigmegy a
      láncon a felületig (`src/scraper/sources/googleMaps.ts`, `enrichPlaces.ts`,
      `src/generator/images.ts`, `generate.ts`). A negatív ágat is tesztelni kell, különben
      minden üres terület „kimaradás" lesz.
    - **RÉSZLEGES kimaradásnál a szöveg is részleges legyen.** „A fotók nem tölthetők be" 14
      látható fotó fölött igaz a Places-re és hamis a képernyőre → ok-fél mondat + két külön
      keret (semmi jött / csak az egyik fél jött).
    - **Tárolt szám ≠ friss hívás.** Ahol két felület ugyanarra a szóra („kép") két külön
      forrást használ (tárolt `material.placesPhotos` vs. élő fizetős hívás), ott a felhasználó
      ellentmondást lát — és ezt a felületnek ki kell mondania.
    - **Két különböző kudarc = két külön mondat.** A „nem ítélt" (nincs vision-verdiktünk) és a
      „nem tölthető be" (404 a forráson) NEM ugyanaz; ha egy elágazás dönt róluk, az olcsóbban
      kiírható lesz a magyarázat, és a kurátor vakon dönt a lap legfontosabb képéről. Ha a hiba
      a KISZÁLLÍTOTT termékre is kihat, azt a felület mondja ki — a néma csonkítás
      „mindent kiszállítottunk"-nak olvasódik (§I.24).

17e. **A régió/keresési CÍMKE egy KERESÉSI TERÜLET, sosem a lead pozíciós ténye — és rétegenként
    újratermelődik.** A sugaras régió (pl. „Balaton északi part", bbox az egész tóra) sok
    települést fog át. A verify-rétegen ez már megoldott (a lead VÁROSA horgonyoz, nem a
    régió-token — §F.14 / ADR-0043); de a COPY-rétegen visszaszivárgott: a sweep-címke
    „északi part"-ként FÖLDRAJZI TÉNYKÉNT került 5 DÉLI parti lead tagline-jába
    (meta/og/JSON-LD/hero). A `region.label`-t TILOS pozíciós állításként a briefnek/
    copywriternek adni; ha kell hely, a lead saját városát add. ⚠️ Determinisztikus kapu erre ma
    NINCS (part-oldal geometriát igényelne) — csak prompt-szabály véd, tehát statisztikus. Ha
    megint előjön: a factCheck kapjon földrajz-ellenőrzést. (§B.17 és §F metszete.)

<!-- distill:begin 1b4b3b64c7cb10a8 20261019T060329Z -->
### ⏳ Desztillált javaslat — ELHELYEZÉSRE VÁR (20261019T060329Z)
> **Kért hely a review szerint:** §F (új alpont a 17e után)
> **Forrás-memória:** `feedback_outage_recorded_as_permanent_loss.md`, `2026-09-13_dead_photo_liveness.md`, `reference_source_portal_photos_die.md`
> **Review:** `_inbox/20260920T020001Z.md` (18. sor)
> A gép a SZAKASZ végére tette; a pont-szintű helyet ember dönti el. Elfogadás = a keret-kommentek és ez az idézet-blokk törlése.

17f. **⛔⛔ AZ IDEGEN FORRÁS KIMARADÁSA SEM lelet a rekordról — és a rá épülő írásnak vissza
    kell tudnia görgetni.** A §F.17d a MI kimaradásunkról szól; ez az ikertétele: egy
    PILLANATNYI 404 nem bizonyítja, hogy a forrás elveszett. Mérve 2026-09-13, ugyanazzal a
    mérőeszközzel, három adatbázis-pillanatképből **bájtra igazoltan azonos** URL-halmazon:
    ~21:05-kor **72 halott (8%)**, 21:45-kor **21 halott (2%)**; a hovamenjek-mintán
    **59/73 → 2/73**. A portálnak részleges kimaradása volt — és ezt két szál is
    „a portál letörölte a fotóit" TÉNYKÉNT írta ADR-be, memóriába, commit-üzenetbe.
    - **Gazdagép-szintű fék:** ha egy hoszt képeinek TÖBBSÉGE bukik egyszerre (legalább 3 mért
      képnél), az **kimaradás-aláírás**, nem tömeges törlés → arról a hosztról EGYET SEM ejtünk;
      a kész lapról a kiküldés-kapu (§I.24) döntsön, hangosan. **Csendben elszegényíteni
      rosszabb, mint hangosan megállni.** Kód: `src/generator/photoLiveness.ts`.
    - **Csak a VÉGLEGES hiba ejt.** 404/410 igen; 429/hálózat/upstream SOHA — a múlandó hiba
      miatt fotót dobni fordítva ugyanakkora kár. A portál a párhuzamos kép-burstre ad 429-et,
      ezért gazdagépenként sorosíts.
    - **A romboló írás legyen visszagörgethető:** pillanatkép → írás → **ÚJRAMÉRÉS** → ha nem
      lett JOBB, VISSZAÁLLÍTÁS. Így a „javítás" szerkezetileg nem tud rontani. Élesben kétszer
      bizonyított: egy feltétel nélküli `--fix` **0 visszanyert élő fotó** mellett a Mákszem
      45 élő képét 0-ra írta volna (másodszorra a fék állította vissza).
    - **Mintából ne általánosíts MECHANIZMUSRA.** A „404-et ad" és a „megszűnt a séma" két külön
      állítás: az elsőhöz 8 URL elég, a másodikhoz a TELJES halmaz kell (73 kérés ~40 mp). A
      `select distinct … limit 8` leadenként CSOMÓSODIK, nem szór.
<!-- distill:end -->


## §G — Izoláció, jog, ember a hurokban
18. **A Vendég (a tulaj ügyfele) NEM a mi üzleti aktorunk.** Következmény: kötelező **tenant-izoláció** — minden Site vendég-adata (PII) tenantonként elkülönül (RLS + per-tenant titkosítás; prémium: külön séma/DB). A megvalósítás architektúra-döntés, de az izoláció-elv nem alkudható.
19. **Mi legfeljebb technikai adatfeldolgozó vagyunk, NEM adatkezelő a vendég felé.** Agentek a control plane-ben élnek; a **vendég-PII-hez üzletileg nem férnek hozzá** (data plane izolált). Két fizetési sík is elkülönül: Tenant→Citoviso (a mi bevételünk) ↔ Vendég→Tulaj (a tulaj fiókján folyik, nem rajtunk át — jogi tisztaság).
20. **Kivétel-alapú ember a hurokban, amely idővel önmagát vonja vissza.** Az ember SOHA nem a fősodorban áll (az automata), csak a bizonytalan/kockázatos kivételeknél (kuráció, pénzügyi felügyelet, support); a fősodor betanulásával az emberi lefedettség csökken. A kockázat aszimmetrikus (kiküldött hibás mock ≫ visszatartott) → bizonytalanság esetén ember.
20b. **Gyűjtés: a robots.txt válaszát az RFC 9309 szerint olvassuk (ADR-0410, tulajdonosi döntés 2026-10-27).** 4xx (a 429 kivételével) = „nem elérhető” = nincs korlátozás (mint fájl nélkül). 429, 5xx, hálózati hiba vagy időtúllépés = „nem elérhető, de nem bizonyított” = TELJES tiltás. Ha nem tudjuk bizonyítani, hogy szabad, nem töltjük le. Kód: `src/scraper/sources/portals/politeness.ts`, őr `scripts/robots-policy-check.mts`.

## §I — Ígéret ⇔ Szállítás hűség (WYSIWYG a nulladik ponton) — NEM ALKUDHATÓ

23. **⛔⛔ Amit a leadnek MEGAJÁNLUNK, PONTOSAN azt kell megkapnia fizetés után. Az áteresztés (bait-and-switch) a nulladik ponton ABSZOLÚT TILOS — üzletileg öngyilkos ÉS jogilag súlyos (megtévesztő kereskedelmi gyakorlat / Fttv., szerződésszegés).** A kiküldött outreach-mock a fő üzleti horog: ha a lead erre kattint és ezért fizet, akkor az élő (LIVE/TENANT fázisú) oldalnak **vizuálisan és minőségileg legalább ekvivalensnek kell lennie** — nem lehet lebutított/„80%-os" változat. A mock a szerződés vizuális tárgya, nem csali.
    - **Következmény a motorra:** a `mock → live` átmenet NEM ronthatja a minőséget. Ezért a `mock=live` (egy motorból, ADR-0016) az ALAPÉRTELMEZETT út. Ha valaha bespoke/HIBRID utat választunk a horog wow-jáért, az CSAK akkor megengedett, ha az élő oldal ugyanazt a minőséget szállítja (pl. a bespoke-kimenet maga válik szerkeszthető live-vá) — a downgrade-csapda tilos.
    - **A tényhűségtől külön invariáns:** §B.17 arról szól, hogy a mock tartalma ne fabrikáljon tényt; §I arról, hogy a megajánlott FORMA/MINŐSÉG a fizetés után is megmaradjon. A kettő együtt: *igaz tartalom + hű szállítás.*
    - **Enforce:** minden mock→live architektúra-döntésnél kötelező visszamérési pont (a horog-mock és az élő oldal screenshot-ekvivalenciája). Eltérés → invariáns-sértés, nem mehet élesbe.
24. **⛔⛔ A MEGAJÁNLÁS PILLANATÁBAN is áll a hűség: törött képes mock NEM hagyható jóvá és NEM küldhető ki (ADR-0134).** Mérve (2026-09-13, Elek FK-003b L01): a kurátor-lap SAJÁT piros sávja kimondta, hogy „a képek a LEADNEK kiküldött lapon is törötten jelennek meg" — a jóváhagyás mégis akadálytalanul átment, és a felület azonnal felkínálta a követett linket. A 23. pont a *fizetés utáni* szállításról szól; a lyuk a nulladik ponton volt: egy üres kép-helyekkel érkező hideg megkeresés a bizalom azonnali elvesztése.
    - **A mérce a RENDERELT artefaktum** (`mock_artifact.path`), nem a generálás bemeneti fotólistája — a kapu azon az úton mérjen, amin az adat tényleg kimegy.
    - **A mérés a KIKÜLDÉS pillanatában fut**, nem a jóváhagyáskori emlékből: a forrás-portál azóta is elrohaszthatta a TÁROLT URL-t (a hovamenjek.hu átnevezte a fájljait: mérve 73 tárolt URL-ből 59 halott, miközben az adatlapok élnek).
    - **Az ember a hurokban marad (§G.20), de KIMONDOTTAN:** a kurátor tudomásul veheti a törést, a tudomásulvétel azonban NÉVSORRA szól — ami azóta esett ki, arra nem érvényes. A „nincs renderelt lap" eset nem nyugtázható le, azt újra kell generálni.

<!-- distill:begin f192c5a01b321c86 20261019T060329Z -->
### ⏳ Desztillált javaslat — ELHELYEZÉSRE VÁR (20261019T060329Z)
> **Kért hely a review szerint:** §I — Ígéret ⇔ Szállítás hűség (új 25. pont a 24. után)
> **Forrás-memória:** `feedback_atomicity_without_redrive_moves_the_silence.md` · `feedback_idempotency_made_the_second_charge_worthless.md` · `2026-09-20_owned_prospect_link.md` · `2026-09-22_upsell_atomicity_and_billing_predicate.md`
> **Review:** `_inbox/20260927T020001Z.md` (34. sor)
> A gép a SZAKASZ végére tette; a pont-szintű helyet ember dönti el. Elfogadás = a keret-kommentek és ez az idézet-blokk törlése.

25. **⛔⛔ A PÉNZ BEÉRKEZÉSE NEM KÉZBESÍTÉSI BIZONYÍTÉK (ADR-0191/0196).** A `payment.status='paid'`
    azt mondja, hogy fizettek — nem azt, hogy a vevő megkapta, amit vett. A kettő összekeverése
    két, egymást kiegészítő kárt termel, mindkettő MÉRVE:
    - **Az idempotencia elrejti a kár IRÁNYÁT.** Egy már vásárolt lead újra megnyitotta a
      megkeresés linkjét és újra fizetett: `convertLead` idempotens a `lead_id`-ra,
      `ensureSubscriptionForOrder` `onConflict(tenant_id).doNothing()` (a fordulónap NEM tolódik),
      `issueAndSendTenantLogin` `existingLogin` ág — vagyis minden „védelem" némán elnyelte a
      második futást, **csak a nem-idempotens ágak futottak végig: a TERHELÉS és a SZÁMLA.**
      A vevő fizet, VALÓDI számlát kap, és semmit nem kap — még hosszabb előfizetést sem. A kár
      tehát NEM „kétszer kapja meg". ⭐ Duplikált/ismételt művelet vizsgálatakor menj végig a
      MINDEN write-on, és írd fel, melyik idempotens és melyik nem.
    - **Az atomicitás újrahajtás nélkül csak ODÉBB TOLJA a némaságot.** A nem-atomi
      `activateUpsell()` után a vevő a kifizetett modulok egy RÉSZÉT kapta meg; egy puszta
      tranzakció TELJES visszagörgetést adott volna, amit senki nem hajt újra, mert a webhook
      első sora `if (payment.status === "paid") return { alreadySettled: true }`. Az
      idempotencia-őr tehát ne a PÉNZRE, hanem a KÉZBESÍTÉSRE nézzen. **Három réteg kell, egy
      sem elég:** ① atomi írás ② újrahajtás a VALÓDI úton (`undeliveredUpsellModules()`,
      `src/tenant/moduleUpsell.ts:240`; a replay `redeliverUpsellIfNeeded`,
      `src/payment/service.ts:742`) ③ ember-riasztás a végén.
    - **Amiért nem tudunk szállítani, ne vegyünk el pénzt.** A már ügyfél leadnek NINCS `initial`
      pay-link: egy predikátum, két hívó (képernyő + pénz-út), két lábbal — tenant VAGY fizetett
      `initial` (`src/conversion/owned.ts`; `requestPayment()` megtagad). A második láb a
      fontosabb: a megakadt aktiválású vevő FIZETETT és nincs oldala — pont ő nyitja meg újra a
      levelet. A tiltás a rendelés RÖGZÍTÉSE ELŐTT áll, különben `order_intent` + operátori
      riasztás keletkezne egy nem-problémából.
<!-- distill:end -->


<!-- distill:begin f443e2eb5a74741f 20261019T060329Z -->
### ⏳ Desztillált javaslat — ELHELYEZÉSRE VÁR (20261019T060329Z)
> **Kért hely a review szerint:** §I (új alpont `24b`, a 24. közvetlen ikre)
> **Forrás-memória:** `feedback_gate_must_not_refuse_the_paying_customer.md`
> **Review:** `_inbox/20260920T020001Z.md` (46. sor)
> A gép a SZAKASZ végére tette; a pont-szintű helyet ember dönti el. Elfogadás = a keret-kommentek és ez az idézet-blokk törlése.

24b. **⛔⛔ A KAPU A KIKÜLDÉST ŐRIZZE, NE A PÉNZTÁRT (ADR-0129).** A 24. pont azt mondja ki,
    hogy gyenge mock nem mehet ki; ez a párja: ugyanaz a szabály a FIZETÉSNÉL már azt tagadja
    meg, aki a számlázási adatait begépelte és fizetni akar. Mérve 2026-09-13: **3 beküldött
    `initial` rendelés ült egyetlen `payment` sor nélkül**, mind `generated` mockon — pénz az
    asztalon, amiről senki nem tudott. **Egy kapu, amit a happy path is megüt, nem kapu, hanem
    fal.** A kurátori kapu a szerepét a KIKÜLDÉSNÉL betöltötte: a vevő a saját szemével látta
    azt a mockot, és pont azt kérte — **a vevő rendelése maga a jóváhagyás**.
    - ⛔ **A kimondott emberi NEM viszont marad NEM.** A `rejected` státusz a kurátor kimondott
      nemje a TARTALOMRA (pl. §B.17 ténysértés); azt a vevői szándék nem írja felül —
      különben a mock hibáját emelnénk a vevő ÉLES honlapjára. Kód: `curateArtifact`
      (`src/console/data.ts`), a fulfilment-kapu `src/payment/service.ts`.
    - **A „nem mehet tovább" ág HÁROM tartozást ró le, nem egyet:** ① a vevőnek IGAZAT mond
      (a megtagadó szöveg csak azt állíthatja, amit kód tényleg megtesz — az „e-mailben
      elküldjük" mondathoz nem tartozott küldő kód, teljes grep: nem létezik; §B.17c),
      ② egy EMBERT riaszt (egy `console.warn` a szerver stdout-jában nem értesítés),
      ③ megnézi, hogy a kapu a HELYES lépésnél áll-e.
    - **A helyreállítási utat ugyanúgy MÉRD, mint a fő utat.** A riasztáshoz írt súgó valódi
      feliratokat idézett, és a kódban egyik lépés sem működött (elutasított mockon nincs
      újradöntő gomb; a bent ragadt `pending` sor eltünteti az egyetlen gombot). Egy „mit tegyél,
      ha baj van" szakasz, ami nem viszi át az embert, pontosan az a hiba, ami miatt a kapu
      megszólalt (§J.24).
<!-- distill:end -->


## §H — Láthatóság, SEO, lokalizáció
21. **A honlap szükséges, de nem elegendő — a generátornak ALAPBÓL felfedezhető (SEO-optimális) oldalt kell gyártania.** Kötelező, automatizált réteg: technikai SEO (sebesség/mobil/sitemap/HTTPS/canonical) + **Schema.org strukturált adat (LocalBusiness/Hotel/Restaurant JSON-LD)** egyenesen a strukturált lead-adatból + meta. GBP-kezelés és Search Console-indexelés tulaj-hozzáférést igényel → konverzió UTÁN. ⚠️ Reális keret: a láthatóság időigényes és nem garantált top-találat — a kontrollálható emelőket optimalizáljuk, nem „#1 helyet ígérünk".
21b. **A tenant-SEO URL-TERMELÉS, és a `*.citoviso.com` hálózat reputációja KÖZÖS vagyon (ADR-0041).**
    (a) Feloldatlan platform-aldomain → **404**, SOHA nem eshet át a marketing-landingre: különben
    bármennyi kitalált aldomain azonos tartalommal 200-at adna (duplikált tartalom / *scaled content
    abuse* az egész hálózaton), ÉS a frissen fizetett tulaj a saját linkjén a MI oldalunkat látná
    (`isUnclaimedTenantHost`, `src/server/public.ts`). Fenntartott labelek (`www/admin/api/mail/app/
    static/assets`), apex és IP-hoszt viselkedése változatlan. (b) Slug→saját domain váltásnál
    KÖTELEZŐ permanens **301 + canonical-átállás** (a rangsor-jelek átvitele; enélkül az upsell
    SEO-büntetés) — kód: `res.writeHead(301, …)` a slug-hoszton, ha él a `custom_domain`.
    ⚠️ Lokálban a 301 szándékosan ki van kapcsolva (a teszt-domain nincs a DNS-ben), élesben fut.
    (c) Nyers, tenantonként azonos program-/tartalom-scrape TILOS = *scaled content abuse*; helyette
    geo-horgonyzott környezet-modul a saját POI-vagyonból (a koordináta tenantonként egyedi ⇒ nem
    duplicate).
22. **Ország-lokalizáció = Nyelv (Bábel, kontextusban) | Jog+formátum+pénznem (determinisztikus).** A tartalmi/marketing szöveget Bábel, a fordító munkatárs fordítja a saját előfizetéses sessionjében, a teljes ontológia és a felület-kontextus birtokában. A kód csak a commitolt magot alkalmazza; ⛔ fordítás API-hívással TILOS (ADR-0412). A per-lead generált szöveg a cél-nyelvet paraméterként kapja (az generálás, nem fordítás). ⚠️ A **jogi szöveg + formátum + pénznem determinisztikus, ország-szabály-táblából** — SOHA nem fordító-AI-ra bízva. A multilanguage-igény MINDEN felületre kiterjed — nemcsak a generált tenant-Site-okra, hanem a tenant-adminra ÉS a belső operátor-konzolra is (a nyelv FORRÁSA felületenként más, §B.18). **A kód/útvonal/azonosító/DB-mező alapnyelve MINDIG angol** (magyar slug tilos); a megjelenített szöveg lehet magyar.

27. **PIAC-KAPU — a piac kulcsa az ORSZÁG, nem a nyelv (ADR-0111, 2026-09-08).**
   A jogi csomag JOGRENDSZERHEZ tartozik: AT és DE nyelve közös, joga nem — nyelv szerint egy
   megnyitás kettőt nyitna ki. A piac állapota adat (`market` + append-only `market_log`,
   migráció 0057; a `HU` sor `approved`), a döntéshez **kötelező indoklás szerver-oldalon is**,
   az actor a bejelentkezett operátor. Kód: `src/markets.ts` (`isMarketApproved`).
   - **Három FAIL-CLOSED kapu:** ① hideg megkeresés (a verdikt HIÁNYA is tiltás,
     `src/outreach/draft.ts`), ② pay-link kiadása, ③ az élesítés — a `status:"live"` kapcsoló
     ELŐTT, hangos megtagadással (`src/payment/service.ts`).
   - **A MEGÚJULÁS KIVÉTEL.** Egy piac lezárása nem teheti fizetésképtelenné a meglévő
     ügyfelet: a szerződés nyitott piacon jött létre, a visszavonás a JÖVŐRE hat. Zárt piacon is
     átmegy a `renewal` (`oi.kind !== "renewal" && !isMarketApproved(...)`).
   - **Zárt piacon is szabad:** lead-gyűjtés, mock-gyártás, mintaoldal — mert egyik sem ajánlat
     és egyik sem publikál jogi dokumentumot. A kapu az AJÁNLATON és a PUBLIKÁLÁSON ül.
   - ⚠️ A kapu csak a KÉRDÉST teszi fel a megfelelő pillanatban; a jogi csomag TARTALMA
     országonként még nem létezik (`src/legal.ts` ma egy magyar csomagot ismer). A második piac
     megnyitása előtt a szövegeknek ország szerint kell szétválniuk.

<!-- distill:begin 7725731d0cebab97 20261019T060329Z -->
### ⏳ Desztillált javaslat — ELHELYEZÉSRE VÁR (20261019T060329Z)
> **Kért hely a review szerint:** §H — Láthatóság, SEO, lokalizáció (a 21b pont végére, új (d) alpont)
> **Forrás-memória:** `feedback_dev_play_hides_host_bound_bugs.md` (`feedback_dev_path_hides_host_bound_bugs.md`) + `2026-09-24_elek_vendeg_szemevel.md`
> **Review:** `_inbox/20260927T020001Z.md` (13. sor)
> A gép a SZAKASZ végére tette; a pont-szintű helyet ember dönti el. Elfogadás = a keret-kommentek és ez az idézet-blokk törlése.

    (d) **⛔⛔ A TENANT HOST NEM CSAK A GYÖKERET SZOLGÁLJA — a levél-linkek is rajta élnek
    (pilot-blokkoló volt, mérve 2026-09-24/25).** A vendég- és tulaj-levelek linkjei a KÉRÉS
    hostjából épülnek (`publicBaseUrl(req)`), a vendég viszont a `<slug>.citoviso.com`-on foglal
    → a link a tenant hostra mutat. A `serveTenantHost()` korábban MINDEN nem-gyökér útra 404-et
    adott, és `/assets/`-et sem szolgált: élesben SEM a tulaj elfogad/elutasít, SEM a vendég
    lemondó/ajánlat/vélemény linkje nem működött — **12 zöld FK-007 futás mellett**. Ma egyetlen
    lista dönt (`servesOnTenantHostToo`, `src/server/mailLinkRoutes.ts`: `/foglalas/<t>/lemondom`
    · `/ajanlat/<t>` · `/foglalas/<t>/ajanlat` · `/foglalas/<t>/(elfogadom|elutasitom)` ·
    `/velemeny/<t>/(kiteszem|nem-teszem-ki)`), és az elosztó ezeket + az `/assets/`-et átengedi a
    platform-kezelőkhöz (`src/server/public.ts:1938`); a „nem birtokolt aldomain" 404 CSAK
    FELOLDATLAN hostra üt (`!tenantSite && isUnclaimedTenantHost`, `:1967`).
    ⛔ **Következmény a mérésre:** a dev `/t/<slug>/` út a PLATFORM hoston fut, ezért minden
    host-függő ág (elosztó, aldomain-kapu, asset-kiszolgálás, link-építés) ott láthatatlan. A
    vendég-utat nyers `http.request`-tel, `Host: <slug>.citoviso.com` fejléccel is mérni kell (a
    `fetch` a Host-ot eldobja) — minta: `scripts/guest-link-host-check.mts`.
<!-- distill:end -->


## §J — Tudásbázis & felhasználó-vezetés (ADR-0045)
24. **Tenant-felé néző admin-funkció nem születhet súgó nélkül.** Minden felület-szekció/folyamat
    KB-lefedettséggel jön (`data-kb-anchor` + `kb/entries/` bejegyzés: folyamatleírás + screenshot) —
    ez a §E.12 (önkiszolgáló admin, support≈0) előfeltétele. Mérce: az IT-kezdő tulaj TELEFONRÓL,
    segítség nélkül végigmegy a folyamaton. A súgó a TÉNYLEGES felületet írja le (valós gombfeliratok,
    valós sorrend) — elavult súgó rosszabb, mint a hiányzó. **Hol kényszerítve (ADR-XXXX, tulaj
    2026-12-06):** NEM kapu — a súgó semmit nem állít meg (se commitot, se landot, se élesítést).
    Hetente egyszer gépi kör (`ops/sugo/heti.sh`, vasárnap 03:00): `kb-check --coverage` (anchor↔entry
    bijekció + **„label”**-drift a view-forrás ellen) + `kb-shot --check-committed` (képek); eltérésnél
    egy kolléga-session csomagban javít (+ `tudasbazis-or` az ítélet-igényű részre) és landol.
25. **A KB nyelvi teljessége KIKÉNYSZERÍTETT, nem manuális fegyelem — de a fordítást Bábel végzi, nem gép (ADR-0412).**
    KB-entry változás → a `kb_translation` csak Bábel commitolt magjából töltődik
    (`src/i18n/babel/kb/<nyelv>/<cikk>.json`), és csak egyező `source_hash` + ép szerkezet mellett
    (`src/i18n/kbPacks.ts`). A változott magyar forrás = „elavult” = hiány. A hiányt a deploy GATE 5
    méri; bukáskor jegy megy Bábel postaládájába. Új nyelv/régió aktiválása = UI-csomag + KB-fordítás EGY ensure-hívásból — a
    lengyel tulaj nem kaphat magyar súgót, és a KB nem maradhat ki egy új nyelvből azért, mert valaki
    elfelejtette. (A §B.18 tükre dokumentum-szinten; jogi szöveg = determinisztikus csomag.) **Hol kényszerítve (ADR-0207, módosítva 2026-09-23):
    a DEPLOY-nál** (`deploy-prod.sh` GATE 5, az éles DB-n, megvárva és visszaellenőrizve) — a
    commit NEM kér fordítást, mert a közös dev-DB-ben a fák egymás fordítását írják felül, és
    a `main` vevőt nem szolgál ki.
26. **Screenshot csak reprodukálható lehet.** A súgó-képek script-generáltak (Playwright, nyelv-
    paraméteres) — a heti súgó-egyeztetésben és új nyelvnél újragenerálódnak (ADR-XXXX). Kézi kép csak átmeneti és
    nyelv-jelölt; külső (repón kívüli) képhivatkozás tilos. Ok: a kézi kép elavul és nyelv-hamis.

<!-- distill:begin 8521e8a248a02ea2 20261019T060329Z -->
### ⏳ Desztillált javaslat — ELHELYEZÉSRE VÁR (20261019T060329Z)
> **Kért hely a review szerint:** §J (új alpont) — visszatalálás a belépéshez
> **Forrás-memória:** 2026-10-15_belepes_visszatalalas.md, feedback_test_return_path_as_fresh_user.md
> **Review:** `_inbox/20261019T060001Z.md` (140. sor)
> A gép a SZAKASZ végére tette; a pont-szintű helyet ember dönti el. Elfogadás = a keret-kommentek és ez az idézet-blokk törlése.

24b. **A tulaj visszatalál a belépéshez — a levélből, cím ismerete nélkül.** Minden szállásadói
    levél a platform-keretben viseli a „Belépés a szerkesztő felületre: citoviso.com/login” sort
    (`platformMail`, egy URL-forrás `tenantLoginUrl(lang)`, inline tulaj-levélben `ownerLoginLine()`,
    `src/email/platformLayout.ts`). Kivétel csak `ownerLogin:false`-szal: a belépő-levelek (ott a
    dobozban áll) és a fizetés előtti rendelés-levelek (még nincs fiók). A szünetelő oldalon is él a
    `/admin`/`/login`. Mérve: a tulaj ablak-zárás után nem talált vissza, mert három tesztkör
    „tudta” a címet. Őr: `scripts/owner-login-mail-check.mts`.
<!-- distill:end -->


## §K — Számlázási identitás & bizonylat (ADR-0055)

28. **A számla vevője SOHA nem fabrikálható marketing-adatból.** A Google Maps megjelenítési
    neve NEM jogi név; a `lead.address`-ből regexszel vágott mező NEM számlázási cím; az adószám
    nem hagyható `null`-on. A vevő jogi identitása a fizetés ELŐTT bekért, **explicit
    nyilatkozat** (magánszemély vagy cég, jogi név + cím + adószám), amit az `order_intent`-re
    **immutábilisan** rábélyegzünk — a §A fotó-jog mintája a pénzügyi oldalon: a tényt ÉS az
    elfogadott szöveget megőrizzük.
    - **DB-szinten kényszerítve, nem alkalmazás-logikában:** cég ⇒ adószám kötelező;
      `reverse_charge` (Áfa tv. 37. §) ⇒ cég + közösségi adószám + VIES `valid`. Kód:
      `migrations/0029_order_billing_identity.sql` CHECK-ek, `src/billing/{buyer,taxId}.ts`
      (HU ellenőrzőszám: súlyok 9,7,3,1,9,7,3 — a képlet a 01-CALC-MODELS-ben él).
      Ok: cég adószám nélküli számlát kap → nála költségként elszámolhatatlan, a NAV Online
      Számlában láthatatlan → azonnali sztornó az első pilot-vevőnél.
    - **Egy heurisztika HELYE dönti el, hiba-e.** A `parseHuAddress` tippje SZÁMLA-forrásként
      jogilag törött, checkout-PREFILLKÉNT hasznos (a vevő 2 mp alatt javítja). Ezért a
      számla-útról KIVEZETVE, `src/billing/prefill.ts`-ben él, és a fájl fejléce kimondja, miért
      nem térhet vissza. Döntő kérdés: *ha ez téved, ki veszi észre és mibe kerül?*
    - **Következmény:** minden `0029` ELŐTT kiállított bizonylat fabrikált vevőt hordoz → NEM
      minta a helyes bizonylatra.
29. **A mock bizonylat-provider ugyanazt utasítja el, amit az éles (Számlázz.hu) is.** Enélkül a
    mock engedékenysége elrejti az éles hibát, és a hiba a valós fiókban jelentkezik
    (elszámolhatatlan költségszámla, NAV-láthatatlanság, sztornó-kérés). ⚠️ Élesítés-előfeltétel:
    ÁSZF-dokumentum (`config.termsUrl`) + könyvelői jóváhagyás az EU-s (közösségi adószámos) ágra.

## §L — Egyedi domain & elköteleződés (ADR-0071/0078/0093/0094/0109)

30. **A FIZETÉS a domain-beszerzés triggere — nincs operátori jóváhagyás.** A `handleWebhook`
    `paid` ága indítja a provisioninget (`kind='domain_upgrade'` / `'domain_settlement'`). A
    biztonság a registrar **atomi check-and-register**-jéből jön, nem emberi kapuból (ha időközben
    elkelt, a vétel elhasal, nem veszünk rosszat). A live adapterek **őszinte stubok**: kulcs
    nélkül a konstruktorban dobnak — nincs néma mock-fallback. Kód: `src/domains/provisionDomain.ts`.
31. **A domain a ZÁLOG — átszállás csak maradéktalan rendezés után.** Hűségidő alatt nincs rendes
    felmondás; a korai kilépés kötbért von maga után (a képlet a 01-CALC-MODELS „Domain-kötbér"
    szakaszában, egyetlen olvasó: `settlementQuote()`, `src/domains/domainSettlement.ts` — a
    tenant sosem fizet mást, mint amit látott). A behajtás **önvégrehajtó** (a domain
    visszatartása + előfizetés-freeze), NEM külön jogi lépés. ⛔ A megtartási/kedvezmény-ajánlat
    NEM pótolja a hiányzó kötelmet — szankció nélkül a felület csak ellentmondást szül.
    A csomag-padló (`order_intent.committed_min_monthly`) rendeléskor BEFAGY; a modulváltás
    (`applyModuleChange`) ATOMIAN elutasítja a padló alá csökkentést (`activeDomainCommitment()`,
    `src/domains/domainCommitment.ts`).
32. **Nem ígérünk visszautalást, amit nem építettünk meg.** Sikertelen beszerzésnél nincs
    auto-refund: a tenant másik nevet választ, arra fordítjuk az összeget. A felület ezért NEM
    ígér visszautalást — §B.17c magunkra is áll: nem állítunk olyan képességet, ami nincs. Indok:
    nem képtelenség (a Barionnak van Refund API-ja), hanem **meg-nem-épített funkció**.
33. **Az ár-plafon őr fail-closed.** A `RegistrarAdapter.getYearlyPriceEur` plafon feletti (vagy
    stub-dobó) ára → ajánlat-szűrés (`src/domains/domainAdmin.ts`) + kemény kapu a `register()`
    ELŐTT (`provisionDomain.ts`) és a rendelés felvételénél (`domainUpgrade.ts`); plafon felett
    `failed`, **pénz nem mozog**.
33b. **A domain regisztrálója MINDIG a Citoviso — soha a partner (ADR-0103 ⑤).** A registrant a
    Citoviso Websupport-fiókjának alapértelmezett kontaktja; a partner a szolgáltatás alatt
    HASZNÁLJA a nevet, tőle domain-használói vagy okmányadatot NEM kérünk, és a Nyilvántartó levele
    sem hozzá megy. ⛔ ÁSZF-mondatból („lemondáskor a név az Öné lesz”) a regisztrálóra
    következtetni tilos: az a név későbbi ÁTADÁSÁRÓL szól, nem a regisztrálásról. A modell
    megkérdőjelezése tulaj-döntés.
    - **A regisztráló azonosítója a fiók DOMAIN-PROFILJÁBAN él, EGYSZER** (`PUT /v1/user/{id}/domainProfile/{profileId}`,
      `ident*` mezők; a `.hu` magánszemélytől EGY azonosítót kér). A rendelési kérés
      (`{services:[{type:"domain",domain}]}`) semmilyen regisztrálói adatot nem visz — a Nyilvántartó
      a profilból veszi. Ha a profil hiányos, a Websupport be sem adja az igénylést, de az API-ból
      ez NEM látszik (a service `active`, a kredit levonva); csak egy emberi support-levél jelzi.
      ⛔ A „válaszolj a supportnak az adattal” megoldás soha nem folyamat: a „hiányzó adat” a MI
      profilunk egyszeri hiánya, nem partner-adat.
    - **Vétel-kapu: `registrar.readiness()`** (fiók-kontakt = `WEBSUPPORT_EXPECTED_REGISTRANT`, ÁSZF,
      kredit > 0, profil-név + e-mail + legalább egy azonosító; hálózati hiba is probléma = fail-closed).
      A `register()` ezzel kezd; hiány → `RegistrarNotReadyError` → a sor `pending`-be megy vissza
      (NEM `failed`, NEM tenant-levél, mert senki nem vitte el a nevet), és a ház naponta egyszer
      riasztást kap. Kód: `src/domains/registrar/websupport.ts::readiness`, `src/domains/provisionDomain.ts`. ADR-0400.
33c. **A domain-vásárlás egyszerre egy futásban történhet: atomi claim, és a „Duplicate order” sosem `failed`.**
    A fizetési webhook és a 2 perces resume-időzítő ugyanazt a sort veheti fel, ezért a vásárlás
    feltételes UPDATE-tel kezdődik: `status='registering' WHERE status='pending' OR (registering ∧
    registrar_ref IS NULL ∧ 15 percnél régebbi)`. A vesztes nem vásárol. A regisztrátor saját
    rendelésünkre adott „Duplicate order” válasza NEM „elkelt a név”. Ha egy másik futás lezárta a
    vételt, annak az állapota áll. Ha senki nem zárta le, a rendelés-azonosító a sorra kerül, egy
    operátor-riasztás megy ki, a sor `registering` marad, és a claim azt (mert van `registrar_ref`-je)
    soha nem vásárolja újra. Mért kár a zár előtt (2026-10-21, overseer.hu): az egyik ág megvette a
    nevet, a másik ág `failed`-et írt, és a tenant hamis „a választott webcím időközben elkelt” levelet kapott.
    ⇒ A tenant „elkelt” levele CSAK valódi `DomainTakenError`-ra mehet ki. Kód: `src/domains/provisionDomain.ts` (claim + catch-ág).

## §M — A tenant-oldal jogi lábazata (ADR-0110)

34. **Adatot GYŰJTŐ élő oldal nem létezhet jogi lábazat nélkül.** Minden élő tenant-Site
    kötelezően viszi: `/adatvedelem` + `/impresszum` a **szállás SAJÁT skinjében**, és egy
    **állandó lábléc jogi sáv** MINDEN lapon (a fizetett nyelvi verziókon is) — ez az egyetlen
    hordozója az impresszum-linknek a template-úton, ezért akkor is megjelenik, ha a tenantnak
    még nincs jogi adata. Hiányzó KÖTELEZŐ mező (Eker. tv. 4. §, vevő-típus szerint) a lapon
    hangosan „— nincs megadva —"; a nem kötelező üres sor egyszerűen nem jelenik meg. Kód:
    `src/engine/legalPages.ts` (`renderLegalStrip` / `withLegalStrip` / `renderTenantLegalPage`),
    `src/tenant/legalIdentity.ts`, migráció `0056_tenant_legal.sql`.
35. **Az űrlap-jogalapok NEM keverhetők.** Foglalás = szerződés-teljesítés (GDPR 6(1)b) →
    MONDAT elég. Vélemény = hozzájárulás (6(1)a) → KÖTELEZŐ PIPA, és a kapu **szerver-oldali**
    (`form.get("consent") !== "1"` → 400, nincs DB-sor; `src/server/public.ts`). A kliens-oldali
    `required` NEM kapu.
36. **A süti-kérdés MÉRÉSHEZ kötött, nem szokáshoz.** Ma NINCS süti-sáv, mert mérve **0 süti**
    (friss profil, teljes végiggörgetés; az `output=embed` Google-térkép sem ír sütit/
    localStorage-ot), a `cit_session`/`cit_op_session` pedig HttpOnly, technikailag szükséges.
    ⛔ Süti-sávot kitenni oda, ahol nincs süti, „cookie-theatre" — hozzájárulást kérünk olyanra,
    ami nem történik, és ELFEDI a valódi hiányt (§B.17c). **Enforce:** tracker-detektor
    (`scripts/tenant-legal-check.mts`) — ha GA/`gtag(`/`fbq(`/matomo/hotjar kerül a motor
    kimenetébe, az őr bukik, és akkor a süti-kérdés is újranyílik.

## §N — Az őr hitelessége (az „Enforce" klauzulák előfeltétele)

> Minden §-unk „Enforce"-klauzulával zárul, tehát az invariánsok betartatása MÁR itt él — **egy
> vak őr pedig nem betartatás, hanem betartatás-LÁTSZAT**, vagyis magának az invariánsnak a
> sérülése. Ezért tartozik ez az ontológiába, nem csak a munkamódba.

37. **Egy vak őr is zöld — ezért minden Enforce-klauzula csak akkor számít, ha az őr bizonyítja,
    hogy tud PIROSRA menni.** Mért hibaminták:
    - **Az őr NE hívja azt, amit vizsgál.** A rendezés-őr a saját `compareSortKeys`-ével mért,
      ezért a visszarontott (ékezet-vak) rendezésre ZÖLD maradt: a mérés és a hiba egyetértett.
      Független referenciával (`new Intl.Collator("hu")`) ugyanaz **5 bukás**. Gyanújel: az őr
      `import`-ja ugyanabból a modulból jön, amit véd.
    - **PIROS ÖNTESZT kötelező**, és a hibát a **TERMÉK** oldalán állítsd elő. ⚠️ Egy mutáció,
      ami nem változtat (nem létező mintára célzott), NEM bizonyít semmit — ezt az önteszt
      jelezze. ⚠️ Több fokozatban futtasd: a `pg_restore --exit-on-error` 50%-os csonkolásra
      bukik, **95 és 99%-osra EXIT 0-t ad, egyező sorszámokkal** — ha az 50%-nál megállsz, azt
      hitted volna, működik a védelem.
    - **A fixture bizonyítsa a SAJÁT ÚTJÁT.** Egy elgépelt kulcs (`templateId` vs `template`)
      miatt 17 sablon × 2 mérés mind UGYANAZT az archetípus-lapot mérte, csupa zölddel. A
      darabszám magabiztosságot ad, lefedettséget nem. ⛔ A fixture ne szögezze le azt a mezőt,
      ami a hibát okozza (`cancelAtPeriodEnd: false` minden soron → a bukó ág sosem futott).
    - **Az őr HATÓKÖRE = a doktrína.** Ami lemarad a fájllistáról, az nem „konvertálatlan",
      hanem **őrizetlen** (ADR-0067/0070). ⚠️ És a fordítottja ugyanolyan vak: az EGÉSZ
      kódbázisban kereső `contract-drift-check` zöld maradt egy szándékos visszarontáson, mert
      a keresett felirat máshol is szerepelt. **Mindenhol keresni = sehol sem keresni.**
    - **Felületi szöveg-szabályhoz RENDERELT réteg kell.** A felület szövegének csak a fele van
      a kódban; a másik fele migrációs seed, DB-sor, operátor által gépelt mező, külső API
      válasza. Mérve: AST-szintű teljes forrás-grep TISZTÁT jelentett, miközben a `/settings`
      lap két ADR-számot mutatott (a `0057_market.sql` INSERT-jéből). A statikus scan a gyors
      iker, nem a döntőbíró — és **mondd ki, melyik réteg mit lát**. Igazold a rétegek
      szükségességét külön-külön negatív próbával: ami semmilyen visszarontásra nem pirul
      egyedül, az a réteg dísz.
    - **PIXEL-verdikt: `elementFromPoint`, nem `display`/`isVisible()`.** A DOM zöld lehet 0
      kifestett pixel mellett (`overflow:auto` ős levágja az abszolút pozicionált leszármazottat
      — a legördülő SOHA nem látszott, miközben `display:block`, nem-üres `getBoundingClientRect`,
      Playwright `isVisible()=true` és a kattintás is NAVIGÁLT). Ugyanez fordítva: az
      `isVisible()` igazat mond egy 12 560px-re elgörgetett elemre is. ⚠️ Rokon csapdák: a
      `[hidden]` **nulla specificitású**, tehát bármely `display:flex/grid` felülírja (a „rejtett"
      elem LÁTSZIK, a képen konzisztensnek tűnve); és a link-alakú gomb megkapja a keretes
      `.con a` (0,1,1) szabály színét a saját `.citui-btn--*` (0,1,0) variánsa ellenére —
      **kontrasztot MÉRJ, ne nézz**.
    - **A mérés ne mozdítsa el, amit mér.** A Playwright `check()`/`click()` actionability
      auto-scrollja az `overflow:hidden` konténert is elgörgeti — egy szándékosan elrontott
      fizetés-sáv (`top:2200px`) emiatt 390px-en ZÖLDRE mért. Láthatóság-mérés előtt nullázd a
      görgetést, és állapotot `page.evaluate()`-tel állíts.
    - **A teszt NEVE nem lefedettség.** Az `ad_banner` fixture a „Mirabella-banner" szóval volt
      zöld, de `portalHost`-ot hazudott — a valós adatban kép-host === portál-host, tehát a
      cross-site szabály **szerkezetileg nem tudott tüzelni**. Ha egy teszt neve szerint lefedi
      az esetet, nézd meg a BEMENŐ ÉRTÉKEIT.
    - **A nulla összehasonlítás nem zöld.** Ha egy oldalt sem sikerült megmérni, az HIBA, nem
      „minden rendben". Hasonlóság-mérőhöz **kalibráló önkontroll** kell (ugyanaz a bemenet
      önmagával = 100%) — egy 24×16-os szürkeárnyalatos aláírás három világos lapon vak volt
      (90,8% → 90,6% egy teljes elrendezés-átírásra).
38. **Mielőtt őrt írsz arra, amit a rendszer csinál, nézd meg, mit KÉRTÉL tőle — és honnan jött
    a BEMENET.** A hero-lead négy körön át volt hangulati töltelék, és két kör ment el az őr
    élesítésével, miközben a prompt ÉS a séma-mező leírása szó szerint „költői, HANGULATI"
    mondatot rendelt a lap legolvasottabb sorába. Prompt-javítás után az ELSŐ generálás jó lett.
    A prompt a KÉRÉS, az őr a háló; rossz kérésre erősebb hálót építeni = a rendszer
    folyamatosan hulladékot gyárt, amit drágán szűrünk ki. Ugyanígy: mielőtt szabályt írsz arra,
    ami a KIMENETEN megjelenik, keresd meg, HONNAN jött az adat — egyszer egy „a telefonszám ne
    legyen benne" szabály egy helyes mechanizmust bénított volna le teszt-adat miatt.

---

> ⚠️ **Számozás.** A pontok történetileg nőttek, ezért a 18/19/20 és a 24 KÉTSZER szerepel
> (§B↔§G, illetve §I↔§J). Az új pontok 27-től folytonosak (§H.27 → §K.28–29 → §L.30–33 →
> §M.34–36 → §N.37–38); ahol a beszúrás egy meglévő pont KÖZVETLEN folytatása, ott betűs alpont
> (`3b`, `6b–6e`, `12b`, `12c`, `14c`, `15b`, `17c`, `17d`, `17e`, `19b`, `21b`) — így nem
> keletkezik ÚJ ütközés: minden címke a fájlban egyedi. ⚠️ A `17b` történetileg a §F-é, ezért a
> §B tényhűség-alpontja `17c`-vel indul, a §F új alpontjai pedig `17d`/`17e` — a betű nem
> jelent sorrendet a §-ok között. Egy teljes átszámozás külön, önálló kör legyen, ne új pontok
> mellékterméke.

> Új invariáns felbukkanásakor ide vedd fel, és linkeld a memóriában.

<!-- distill:begin b558989c48fbc416 20261019T060329Z -->
### ⏳ Desztillált javaslat — ELHELYEZÉSRE VÁR (20261019T060329Z)
> **Kért hely a review szerint:** §N.37 — Az őr hitelessége (a mért hibaminták listájának végére)
> **Forrás-memória:** `feedback_pipe_to_tail_makes_gate_unfailable.md` · `feedback_phone_widens_layout_viewport_not_scrolls.md`
> **Review:** `_inbox/20260927T020001Z.md` (182. sor)
> A gép a SZAKASZ végére tette; a pont-szintű helyet ember dönti el. Elfogadás = a keret-kommentek és ez az idézet-blokk törlése.

    - **⛔⛔ A CSŐ ELNYELI A KILÉPÉSI KÓDOT — így a kapu nem tud BUKNI.** `cmd 2>&1 | tail -12
      || fail` a `tail` kódját látja: mérve az éles gépen `sh -c 'exit 1' | tail -12` → **0**,
      `set -o pipefail`-lel → **1**. A `deploy-prod.sh`-ban **hat blokkolónak szánt kapu** volt
      így némán zöld: `pg_dump` (üres mentés!), `db:migrate` (restart bukott migráció után),
      `npm install`, GATE 5/5b (súgó-fordítás), és egy helyi `| sort` (ssh-hibánál üres lista) —
      és épp aznap helyeztük a súgó-fordítás EGYETLEN kényszerét erre a kapura. A kimenet
      (az utolsó 12 sor) olvasható, ezért a kapu MŰKÖDŐNEK LÁTSZIK.
      ⭐ **Szabály: felelősséget kapura áthelyezni csak azután szabad, hogy bebizonyítottad,
      BUKNI tud** — futtasd egy garantáltan bukó paranccsal, és nézd a kilépési kódot.
      `pipefail` soronként (távoli: a parancs elején; helyi: `( set -o pipefail … )` alhéjban),
      globálisan ne (a `| grep -q` SIGPIPE-ja hamis bukást ad). Őr: `scripts/deploy-pipe-check.mts`.
    - **A TELEFON NEM GÖRGET OLDALRA, HANEM KISZÉLESÍTI A LAYOUT VIEWPORTOT.** A klasszikus
      túlfolyás-próba (`scrollWidth − innerWidth`) **0-t ad**, mert a lap nem görgethető oldalra —
      csak SZÉLESEBB: mérve a brutalism marquee-ja a 390 px-es készüléken **515 px**-es layout
      viewportot rakott ki, és ezzel MINDEN `position:fixed` réteg (süti-sáv, konfigurátor-pirula)
      a széles dobozra került → a süti-sáv nem volt a képernyőn, a pirula fele levágva,
      koppinthatatlan. **Mobil-mérésnél az igazság `window.innerWidth === készülék-szélesség`;
      ha nem az, az MAGA a hiba.** Javítás a kiszolgáló rétegben `html,body{overflow-x:clip}`
      (⛔ NEM `hidden`: az scroll-konténert csinál és megöli a sticky-t).
      ⚠️ Ikercsapda: a sablonok `scroll-behavior:smooth`-a miatt egy `scrollTo` ANIMÁL, és a próba
      fél úton olvas → hamis „nem érhető el a lap alja" lelet (`behavior:"instant"` + ismétlés,
      amíg a `scrollHeight` stabil). És egy 1280-on betöltött, majd 390-re méretezett lap NEM
      bizonyítja a ≤560 px-es betöltési ágat: friss betöltés kell (isMobile+touch).
<!-- distill:end -->


<!-- distill:begin 80f4e80ca3568bd7 20261019T060329Z -->
### ⏳ Desztillált javaslat — ELHELYEZÉSRE VÁR (20261019T060329Z)
> **Kért hely a review szerint:** §N.37 (új felsorolás-pont, a „A nulla összehasonlítás nem zöld" mellé)
> **Forrás-memória:** `feedback_restructure_blinds_a_foreign_guard.md`, `feedback_my_edit_emptied_my_negative_control.md`, `feedback_label_change_breaks_its_quoters.md`
> **Review:** `_inbox/20260920T020001Z.md` (97. sor)
> A gép a SZAKASZ végére tette; a pont-szintű helyet ember dönti el. Elfogadás = a keret-kommentek és ez az idézet-blokk törlése.

    - **AZ ÜRES HALMAZON A NEGATÍV ÁLLÍTÁS MINDIG IGAZ — és a felület ÁTSZERVEZÉSE üríti ki.**
      A felirat átírása eltöri az IDÉZŐIT (súgó, fixture, forgatókönyv, i18n-katalógus); egy
      szinttel lejjebb a SZERKEZET átírása eltöri a **szelektorra kötött IDEGEN** mérőt — és a
      kár **aszimmetrikus**: a pozitív állítás pirosra megy (látszik), a `every()` /
      `filter().length === 0` alakú VALÓDI állítás viszont **üresen zöldre** (nem látszik).
      Mérve: egy másik szál aznap landolt őre 34 pass / 1 fail lett, és a fail nem a hiba volt,
      hanem a VAKSÁG jele — önbizonyító ág nélkül az őr 35/35 zöldet jelentett volna egy
      MÉRETLEN lapra. Ugyanez visszafelé: a **negatív kontroll a vizsgált kód ALAKJÁRA épül**,
      tehát ugyanaz a javítás teheti vakká, ami miatt megírtad (egy `replace()` semmire nem
      illeszkedett → a kontroll csendben megszűnt kontrollnak lenni).
      - Felület-átszervezés **ELŐTT grepeld a SZELEKTORAIDAT is** az `scripts/`-ben, ne csak a
        feliratokat — és minden találatnál KÜLÖN döntsd el, mi legyen (a megosztott lista
        bővítésének szerkezeti párja, §B.18).
      - **Minden mérés mondja ki a saját ELŐFELTÉTELÉT:** ha a próbált érték üres, a minta nem
        illeszkedett, vagy 0 esetet mért — az **BUKÁS**, nem kihagyás.
      - Negatív kontrollt **injektálással** írj, ne cserével: a hibás állapotot ÁLLÍTSD ELŐ, ne
        abban bízz, hogy van mit lecserélni. Ha a kör közben a vizsgált kódot módosítod,
        **futtasd újra a kontrollt**, és nézd meg, még mindig PIROSRA tudja-e vinni a szabályt.
      - A piros KONTROLLT is át kell vinni az új helyre — különben a zöld önteszt „lefedettnek"
        mutat egy le sem futó állítást.
<!-- distill:end -->



<!-- distill:begin 3097885408007d9a 20261019T060329Z -->
### ⏳ Desztillált javaslat — ELHELYEZÉSRE VÁR (20261019T060329Z)
> **Kért hely a review szerint:** (új szakasz) §O — Nem megbízható bemenet a kimenetben
> **Forrás-memória:** 2026-10-11_json_for_script_xss.md, 2026-10-12_modell_html_injekcio.md, 2026-10-14_elek_it_eles_teszt.md, 2026-10-14_teszt3_javito_szal.md
> **Review:** `_inbox/20261019T060001Z.md` (46. sor)
> A gép a SZAKASZ végére tette; a pont-szintű helyet ember dönti el. Elfogadás = a keret-kommentek és ez az idézet-blokk törlése.

## §O — Nem megbízható bemenet a saját kimenetünkben (ADR-0365/0370/0391)

39. **A scrape-elt, vendég által írt és modell által írt szöveg idegen bemenet — nem kerülhet
    futtatható pozícióba.** Mért esetek: egy `</script><img onerror>` nevű Google-cég a konzol
    lead-térképén LEFUTOTT; a vendég nevében küldött `<img onerror>` a tulaj-admin Foglalások fülén
    minden betöltéskor lefutott; az AI-HTML út egy prózai prompt-injekcióra `<script>`-et és
    `onload`-ot írt a mockba.
    - **Inline `<script>`-be írt JSON CSAK `jsonForScript()`-en át** (`src/text/jsonForScript.ts`:
      `<` `>` `&` `'` U+2028/2029 escape, értéktartó). A `JSON.stringify` magában nem elég. Őr:
      `scripts/json-for-script-check.mts`.
    - **Modell által írt HTML kiszolgálás előtt szűrve** (`sanitizeModelHtml`,
      `src/generator/modelHtml.ts`, tokenizáló + újraszerializálás), a runtime-injektálás ELŐTT, és
      minden kiszolgáló úton (`servableMockHtml`). Az engine-út escape-el, ott nincs mit szűrni.
      Őr: `scripts/model-html-sanitize-check.mts`.
    - **Állapotváltó kérés csak a saját eredetből** (ADR-0391, `crossOriginRefusal`,
      `src/server/originGuard.ts`): a nem biztonságos metódusoknál Origin (ennek hiányában Referer)
      host = `Host`, routolás ELŐTT. A `SameSite=Lax` NEM elég, mert minden `*.citoviso.com` aldomain
      azonos site. A Host az nginx `Host $host`-ja; `X-Forwarded-Host`-ra tilos építeni (hamisítható).
      Fejléc nélküli kérés átmegy; a webhook és a relay kivétel.
<!-- distill:end -->
