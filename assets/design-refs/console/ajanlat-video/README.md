# „Mit kap?” videó a tervoldalon (jóváhagyott terv)

**Jóváhagyva:** 2026-12-11, tulajdonosi döntés (§2b terv-kapu), több körben a „Zója Apartmanház” terven.
A tulaj utolsó szava: „Igen de úgy, hogy mérni kell, hogy mikor mi történik: a videót hányan nézik végig,
úgy zárják be, mikor zárják be, hol zárják be stb.”
**Döntés:** ADR-0605. **Az ajánlat története:** a tulaj 12-10-i szavai (`MEMORY.md`, „Tények és döntések”).
**Vázlat:** `terv.html` (a történet, a jelenetek, az időzítés és a lejátszó). Az A változat (gombra nyíló,
magától felugró átfedés) KÖT. A B változatot (beágyazva a lapba) a tulaj elvetette.
**Megvalósítás:** `assets/runtime/cit-offer-video.js` (a lejátszó) · `assets/runtime/cit-configurator.js`
(sáv-gomb + híd) · `assets/runtime/cit-configurator.css` (`.cit-pbar__vid`) · `src/generator/configurator.ts`
(`OfferVideoEntry`, beillesztés) · `src/console/server.ts` (`offerVideoEntry`) · `src/console/views.ts`
(esemény-feliratok) · `src/console/reportData.ts` + `reportViews.ts` (Viselkedés → „Mit kap?” videó).

## Mit KÖT ez a terv (nem stílus-javaslat)

1. **A történet (tulaj, 12-10):** a vendég a Bookingon a TELEPÜLÉSRE keres, megtetszik neki a szállás
   (lapoz, szívecske). Új lapon a Google-ben rákeres a „<név> <település>”-re, és megtalálja a szállás
   SAJÁT oldalát a javasolt saját domainen (nem citoviso.com). Ott foglal. A naptár mindkét irányban
   szinkronban van, a jutalék megmarad. A zárás: „Próbálja ki!”.
2. **Hat jelenet, ebben a sorrendben, ezekkel a feliratokkal:**
   1/5 „A vendég a Bookingon keres — megtetszik neki a szállása” ·
   2/5 „Új lapon rákeres a nevére, és megtalálja a saját oldalát” (a Cornell-kártya: 75%) ·
   3/5 „A saját oldalán foglal, közvetlenül Önnél” ·
   4/5 „A foglalási portálokon (pl. Booking) is automatikusan lezárulnak a napok”, majd
   „És ha a portálon foglalnak, a saját oldalán is lezárul — nincs dupla adminisztráció” ·
   5/5 „A jutalék Önnél marad” · „Próbálja ki!” (3 pipa: „Az oldala kész” /
   „Ha módosítana, pár kattintással testre szabhatja” / „Már a próba alatt feltesszük a Google-találatok közé”;
   gombok: „Kipróbálom {n} napig ingyen” + „Megrendelem”).
3. **Csak a terv SAJÁT adata:** név, település, a lap saját fotói, az első javasolt saját domain,
   a nyitókép (a gyorsítótárazott hero-képernyőkép, ha kész; különben a fő fotó a névvel), és a 3. meg a
   4. jelenetben a terv VALÓDI foglalási naptára. A videó a lap naptárát klónozza, a lap saját
   stílusával. (A tulaj 12-11-én: „itt nincs a mockban ilyen”: kitalált naptár nem lehet.)
   Az ár a naptár minta-ára a lap pénznemében (`cit-runtime.js` `DEMO_SAMPLE`; HU: 3 éj × 24 000 Ft).
   A jutalék 15%, és évi 30 foglalással számol.
   AI-hívás és leadenkénti renderelés nincs, a videó leadenként 0 tokenbe kerül.
4. **A lejátszó:** fix méretű, ablakhoz skálázott színpad (asztali 960×540, mobil 390 széles), sötét háttér,
   macOS-szerű böngészőkeret, kattintható és tekerhető folyamatsáv, szünet ↔ lejátszás ikon, hang
   ki/be, újra. Keretben (iframe) a „Hanggal: új lapon ↗” link is megjelenik.
5. **Nyitás:** a megrendelő-sáv „Tetszik a terv?” helyén áll a „Mit kap? · 1 perc” gomb, és a videó
   egyszer magától is felugrik (laponként, munkamenetenként egyszer): 2026-12-12 óta a Foglalás-rész UTÁN (amikor az alja
   már a képernyő felső felébe ért), legkorábban 20 mp után; Foglalás-rész nélkül ~1,2 képernyő után.
   Bezárás: X, mellé kattintás, Esc.
6. **Zene:** „City Sunshine” (Kevin MacLeod, FreePD, CC0), a tulaj választása („Zene 2”), 80 mp-re
   vágva, `public/assets/runtime/cit-offer-video.mp3`. Kódból generált zene nem lehet.
7. **Mérés (a tulaj 12-11-i kérése):** minden lépés a lap meglévő `mock_event`-folyamába megy
   (`track()`). Új végpont és migráció nincs. A `?sajat=1` nézet nem mér.
   `video_open {via: auto|button}` · `video_scene {n}` (a legmélyebb elért jelenet) ·
   `video_end {s}` · `video_close {via: x|backdrop|esc|leave|cta, n, max, t, s, ended}` ·
   `video_pause {on, n, s}` · `video_seek {from, to}` · `video_replay` · `video_sound {on}` ·
   `video_hidden {n, t}` · `video_cta {kind: trial|order}`.
   Ahol látszik: a lead Tevékenység-lapján olvasható felirattal, és a riport Viselkedés-lapján egy
   „Mit kap?” videó blokkban. A blokk mutatja, hányan indították el (magától vagy gombbal), jelenetenként
   hányan jutottak el addig és hányan zárták be ott, hányan nézték végig (medián idővel), hogyan zárták
   be, és hányan nyomtak gombot a végén.
8. **Mikor nincs videó:** ha a tervnek nincs foglalási modulja vagy települése, vagy a lead
   piacán nincs javasolható domain. Ilyenkor a sávban a régi „Tetszik a terv?” felirat marad.
