# FUTÓSZALAG — a teljes gyártósor kötelező leírása (⛔ MEGKERÜLHETETLEN)

> Tulaj, 2026-12-05: „Az jön le, hogy nincsen szabályszerűen rögzítve a teljes production pipeline, hanem tök ad hoc az egész.
> … megkerülhetetlenül rögzítve” — jóváhagyva: „naná!!!!!!!!!!!”.
> Kiváltó: az OSM HR-ben SOHA nem futott, HU-ban 3 megye kimaradt, és senki nem vette észre; a lánc szkriptjei és időzítései
> a repón kívül (`~/rc-briefs/uj-lanc/`, crontab) éltek, verzió nélkül.

Állomások, gazdák, szabályok 1–6: **ADR-0547**. Ez a fájl a gyártósor TELJES leírása: állomásonként bemenet, kimenet,
források országonként és területenként, hol fut, milyen ütemben, milyen őrrel, mi állítja meg, ki a gazdája és mit mérünk.
Gazdája: a mérőlap gazdája (📊, cita715e15a).

## A leírás egy helyen él, és a gép tartja vele egyben a láncot

| mi | hol | ki/mi tartja |
|---|---|---|
| állomások, futások, források × ország × terület | `src/pipeline/registry.ts` (gépi rész) | a kapu (lent) |
| a dev gép crontabjának lánc-blokkja | `ops/lanc/crontab.txt` (minden sor előtt `# lanc:<id>`) | `npx tsx ops/lanc/crontab-install.mts` (`--go`: telepít, mentéssel) |
| az éles időzítők | `deploy/systemd/` | `scripts/deploy-prod.sh` |
| a lánc szkriptjei | `ops/lanc/<állomás>/…` (átköltözés alatt, lent) | land |
| a táblák ebben a fájlban | generált blokk (lent) | `npx tsx scripts/futoszalag-doc.mts build` |
| lefedettség + napi mérőlap | `scripts/futoszalag.mts` + `src/pipeline/coverage.ts` | `bash ops/lanc/meres.sh` |

## Szabályok (mindenkire)

1. **Ami a láncon fut, az le van írva.** Cron-sor, éles időzítő, forrás, ország vagy terület CSAK a `registry.ts` bejegyzésével
   EGYÜTT változhat, egy commitban. Az `ops/lanc/crontab.txt` minden sorának `# lanc:<id>` címkéje egy leírt dev-cron futás; a
   `deploy/systemd/` minden időzítője vagy leírt lánc-futás, vagy a „nem lánc” listán áll. **Kapu:**
   `scripts/futoszalag-doctrine-check.mts` (land-blocking) — leíratlan, átírt ütemű vagy más belépőt hívó sor, besorolatlan új
   időzítő, futtató nélküli vagy szótár nélküli országú forrás, elavult tábla, hiányzó CLAUDE.md-hivatkozás → a commit bukik.
2. **Változás csak land után megy a gépre.** A dev crontabot a `crontab-install.mts --go` állítja az `origin/main`-en lévő fájlból
   (máshonnan elutasít); kézzel a lánc-sorokat nem szerkesztjük. Az élesre a koordinátor visz verziót (`deploy-prod.sh`, CLAUDE.md §0).
3. **Lefedettség naponta kétszer (08:00, 20:00).** `bash ops/lanc/meres.sh` → állomásonként a mérőlap, alatta minden forrás ×
   ország × terület és minden futás. **PIROS:** soha nem futott · régebbi, mint a forrás határa (alapból 24 óra) · a leírás szerint
   nem éri el az élest (`live: false` — ismert hiány, addig piros, amíg meg nem oldják) · halott, csendes vagy csak kézzel indított
   futás · a gép crontabja eltér a fájltól. A koordinátor a piros cellát a gazdájához viszi; a gazda a saját pirosát magától látja és lép.
4. **Új forrás, ország vagy terület = előbb a leírásba, `live: false`-szal.** Így amíg nem fut élesen, a mérőlapon piros, és nem
   felejtődik el. Ország a szótár (`src/countryLexicon/<cc>.json`) megye-listájával kerül be; a terület-id a scraperé
   (`megye-<kód>` HU, `terulet-<cc>-<kód>` más ország).
5. **Minden futásnak van gazdája, STOP-kapcsolója vagy indoka, hogy miért nincs, terhelés- és memória-őre, ha nehéz.** A gép terhelt
   (load 50+): nehéz futás `nice`-szal, `LOADMAX` / `MEMMIN` őrrel, legfeljebb 1 böngészővel futásonként.
6. **Kézi session-futás nem a lánc része.** Ami csak akkor fut, ha egy session elindítja, a mérőlapon piros („csak kézi futás”),
   amíg cron-sort vagy időzítőt nem kap.
7. Marad minden korábbi: §2c (egy hiba = egy általános szabály), élesen kézzel semmi, jóváhagyás CSAK a tulaj Mehet-je, ADR-0547
   szabály 4 (új kapu előtt élesen mért lapszám).

## Átköltözés a repóba (a gazdák hozzák, a 📊 gazda méri)

A dev-oldali lánc ma (2026-12-05) a `~/rc-briefs/uj-lanc/` alatt él (kb. 40 szkript); a táblában `repóban: NEM`. Minden gazda a saját
futásait hozza át az `ops/lanc/<állomás>/` alá, a crontab-sort az új útvonalra írja, és EGY landban a registry `entry`/`inRepo` mezőjét
is; a kapu ezt tartja egyben. Sorrend és határidő:

| # | futás | gazda | határidő |
|---|---|---|---|
| 1 | kontakt: `futtato`, `tomeges`, `eg-pool`, `email-google-pending`, `eg-apply`, `ketes-review`, `honlapcheck`, és a kézi `kontakt-tz`, `kontakt-ft`, `kontakt-stamp`, `kontakt-hr-a`, `eg-forras` cron-sorral | cit74042cf5, cit97b73b2b, cita974f8ee, citd679e207, citd23bfeb2 | 2026-12-07 |
| 2 | felderítés + galéria: `felderites-orzo` (`felderito/`), `galeria` | cit09f1d8f0 (+ citac9073ad) | 2026-12-08 |
| 3 | terv-lánc: `lanc` (`lanc.sh` + `fo-terv/`, `masodik-terv/`, `egylepes-elo/`, `uj-lanc-javito/`) | cit1d37b0be | 2026-12-09 |
| 4 | őrök: a halott `keret15`/`allas`/`szivveres` helyett egy, a mérőlap `--json` kimenetére épülő őr | cit2fe66e73 | 2026-12-08 |
| 5 | `sorba`, `masodik-terv`, `pipemeter`: kivezetés vagy áthozás | cit2fe66e73, cit1d37b0be, cita715e15a | 2026-12-09 |

## A lánc ma — generált táblák (forrás: `src/pipeline/registry.ts`)

<!-- futoszalag:generalt:eleje — kézzel ne szerkeszd: npx tsx scripts/futoszalag-doc.mts build -->

### Állomások

| # | állomás | bemenet | kimenet | gazda | mérőszám | visszaküldés |
|---|---|---|---|---|---|---|
| 1 | Felderítés | a nyitott piacok (country.launched_at, nem szüneteltetett) területei a szótárból + a főoldali előnézet-kérés (név, település, e-mail: a meglévő leadhez kötve, a beírt cím igazolt kontakt — utána ugyanez a lánc) | új szállás-lead (kártya, pont, név, város) élesen, Maps-azonosítóval | citfbdcee94 | területenként: utolsó futás, lead összesen, lead 24 h (lefedettség) | —: az első állomás; a captcha / Overpass-hiba a saját sorában ismétlődik |
| 2 | Kontakt | a felderített lead (no_site → outdated → modern sorrend) | igazolt e-mail (ADR-0539 pozitív bizonyítékkal) | cit97b73b2b | vár · ma igazolt · ma visszaküldve szabály szerint · elakadt (nincs e-mail) | igazolás bukott (szabály N) → a kontakt-utánpótlás sorába (handback); új kurátor-/Facebook-forrás → vissza a keresésbe (staleSource) |
| 3 | Képek | a lánc lapra közeli sorai elöl (a tulaj lapja → gépi kapura vár → új fő tervre vár, a legrégebbi elöl; 12-07), utána az igazolt e-mailes lead | a szállás saját fotói (Maps-galéria, 3 fiók) | citfbdcee94 | ma galériázott · kép-hiányos félretett · elakadt | kevés saját kép → településképes nyitó (cit617c72bb) vagy félretéve okkal |
| 4 | Terv | lead saját fotókkal | 2 kész terv jó hőssel | cit617c72bb, citfbdcee94 | vár · ma generált · elakadt (REPLAN, FŐKÉP, 2. terv…) | hős-kapu bukott → új hős-választás; régi generátor → frissítés ugyanazon a linken (citc5d2ddc9) |
| 5 | Gépi kapu | kész terv | a tulaj lapjára engedett terv (render-ítélet) | citfbdcee94 | ma átment · ma visszaküldve kódonként · ítélet nélkül > 24 h | render-kapu leletkódja → 4 Terv; kimerült próbák → ↺ Javítás |
| 6 | Tulaj | listPendingApprovals() országonként | Mehet / Nem mehet ki / Hibás | tulaj | a lapon országonként / cél (HU 100, HR 50) · ma Mehet · ma Hibás | Hibás → ↺ Javítás (fixMark, általános szabály) |
| 7 | Kiküldés | Mehet-tel sorba tett levél | elküldött levél (napi keret országonként) | cit2fe66e73, cite84a26a8 | ma elküldve / keret · sorban · küldés > 1 h · visszapattant | visszapattant → 2 Kontakt; tartva (ablak, ország-keret) → a sorban marad |
| ↺ | Javítás | Hibás jelölés (fix_mark) | általános szabály → vissza a 4 Tervre | citfbdcee94 | nyitott fix_mark · > 24 h | — |
| ⚙ | Áteresztés | a teljes tölcsér mérése | erő a szűk állomásra | cit2fe66e73 | a mérőlap cél-alatti állomásai | — |
| 📊 | Mérőlap + doktrína | a futószalag élő állapota | napi mérőlap 08/20 + lefedettség + ez a leírás | cita715e15a | piros cellák száma (lefedettség), cél alatti állomások | — |

### Futások (hol, mikor, mi, milyen őrrel)

#### dev gép · cron (ops/lanc/crontab.txt)

| id | áll. | ütem | belépő → lánc | ír | őrök · szálak | STOP | gazda | repóban | állapot |
|---|---|---|---|---|---|---|---|---|---|
| felderites-orzo | 1 | `*/30 * * * *` | ~/rc-briefs/uj-lanc/felderito/orzo.sh — orzo.sh → országonként egy sáv (osszes.sh COUNTRY=<CC>) → teruletek.py (éles discovery-areas.mts) → maps_crawl.mjs (Playwright Maps) → elesit.py --go → éles run.ts <terület> --scout → maps-card-photos.mts; bejárt területenként OSM-menet (bármely sáv, a terület ELESITVE-jele után azonnal, és a terület-ciklusban a még OSM nélküli bejárt területekre): felderito.py (Overpass, csak szállás-objektum, dedup friss pillanatkép ellen) → elesit.py --rows-from --go → éles run.ts --scout (forrás „osm”, ODbL) | éles scout_place, scout_tile, lead (mentés /opt/citoviso/backups/maps-<ts>) | sávonkénti zár out/.osszes-<CC>.lock; területenként .walk.lock; rész: CHUNK=10 csempe vagy 45 perc; pótsáv: MEM_MIN_MB=5000, LOAD_MAX=3×nproc; captcha → a sáv kilép; OSM-menet: területenként .osm.lock, load > 3×nproc fölött kimarad, Overpass-hiba után 180 perc, OSM=off kikapcsolja · országonként 1 sáv (+ out/SAVOK: HR 2 — a pótsáv csak első bejárást végez) | ~/rc-briefs/uj-lanc/felderito/out/OSSZES-STOP | cit09f1d8f0 | **NEM** | fut |
| galeria | 3 | `*/5 * * * *` | ~/rc-briefs/uj-lanc/felderito/galeria.sh — galeria.sh → galeria_potlas.py tick → galeria.mjs (bejelentkezett böngésző, fiók: fo/sc1/sc2) → repó maps-card-photos.mts --via maps_gallery | éles lead_places_cache, lead.raw.material.galleryAt | fiók-keret fo 300/nap 30/óra, sc1/sc2 100/nap 15/óra; GALERIA_MEMMIN_MB=1500 · fiókonként 1 böngésző | ~/.cache/maps-galeria-STOP · ~/.cache/maps-galeria-state{,-sc1,-sc2}/galeria-STOP · lanc-STOP | cit09f1d8f0 | **NEM** | fut |
| kontakt-futtato | 2 | `*/10 * * * *` | ~/rc-briefs/uj-lanc/kontakt/futtato.sh — valaszt.mjs → felre.mjs (csak nyitott piac) → kontakt.mjs → apply.mjs --go | éles lead.raw.contacts / email (apply.mjs, konzolon át) | flock; BATCH=30, BACKLOG=300 · 1 | — | cit74042cf5 | **NEM** | fut |
| kontakt-tomeges | 2 | `*/30 * * * *` | ~/rc-briefs/uj-lanc/kontakt/tomeges.sh — valaszt.mjs → kontakt.mjs (WORKERS=6, CHUNK=10) → apply.mjs --go | éles lead kontakt-mezők | LOADMAX=24, MEMMIN_MB=5120, SWAPMAX=101, RUN_MAX=3000, ITEM_SEC=300, STRIKES=2 · 6 worker | ~/rc-briefs/uj-lanc/kontakt/out/TOMEGES-STOP | cit74042cf5 | **NEM** | fut — terhelés > 24 alatt nem indít új köteget |
| eg-pool | 2 | `*/15 * * * *` | ~/rc-briefs/uj-lanc/kontakt/eg-pool.sh — eg-pool.sh → eg-valaszt.mjs (élesből töltődő pool) → email-google.mjs, országonként 100-as köteg | out/eg-pool-* (találat-fájl; beírás: eg-apply) | saját zár (out/.eg-cron.lock); captcha → 60 perc szünet · 1 | ~/rc-briefs/uj-lanc/kontakt/out/EG-POOL-STOP | cit97b73b2b | **NEM** | fut — 12-05 óta a jóváhagyásra várókat is ez viszi (eg-valaszt.mjs pendRows); a külön óránkénti email-google --pending sor kivezetve |
| eg-apply | 2 | `*/30 * * * *` | ~/rc-briefs/uj-lanc/kontakt/eg-apply.sh — eg-apply.sh → apply.mjs --only data\|source --go | éles lead kontakt-mezők | — · 1 | — | cit97b73b2b | **NEM** | fut |
| ketes-review | 2 | `25 * * * *` | ~/rc-briefs/uj-lanc/kontakt/ketes-review/run.sh — build.py → claude --print --tools "" --model sonnet (3 párhuzamos) → éles psql → apply.mjs --go | éles lead kontakt-ítélet | — · 3 | — | cit74042cf5 | **NEM** | fut |
| honlapcheck | 2 | `*/30 * * * *` | ~/rc-briefs/uj-lanc/honlapcheck/kor.sh — hc-cand.sql (éles) → ingyenes_jel.py → free_site.mjs → brave_check.py → web_check.py (Startpage) | éles lead.raw.ownSiteCheck | .kor.lock; LIM=500 · 1 | — | cit74042cf5 | **NEM** | fut |
| contact-checked-push | 2 | `*/20 * * * *` | scripts/contact-checked-push.mts --go — repó contact-checked-push.mts (ADR-0487): a kontakt-ellenőrzés jele a konzolba | éles lead.contact_checked_at | — · 1 | — | cit74042cf5 | igen | fut |
| lanc | 4 | `*/5 * * * *` | ~/rc-briefs/uj-lanc/lanc.sh — lanc.sh szakaszai saját zárral (≤ 1500 s): elo (telepkep, nevjav, replan.py, tried.py --release, forras-orzo.py, kontakt/jegyzek.sh, uj-lanc-javito/javito-atnezo.sh + javito-iro.sh) · fo (fo-terv.sh: write.py + claude -p → VPS zz-foterv.mts, köteg 8) · p2 (masodik-terv/plan2.mts → VPS zz-plan2.mts, köteg 40) · ck (egylepes-elo/kor.sh: claude -p → fill-live.mts → MEHET, köteg 15) · fo, p2 és ck előtt küldés-tartás szűrő (holdf → VPS scripts/chain-holds.mts, src/pipeline/sendHolds.ts: a lap és a küldés-kapu biztos tartásai — idegen/hivatali postafiók, közvetítő címe/száma, elutasító a számon, már ment vagy tulaj által megítélt iker, csak-településnév / távoli tű; a kontakt-igazolás NEM): a tartott lead gépidőt nem kap, nem kerül a tried-listára, a tartás megszűntével magától visszajön (kuldes-tartas.log) | éles mock_artifact, outreach_dispatch (jóváhagyási lap), town_photo_set | keret: 5 órás < 80 %, heti < 90 %; MAX_BACKLOG=4000 országonként; nyitott piac (orszag.py open-sql); konzol-süti (suti.sh) · fo · p2 · ck párhuzamosan | ~/rc-briefs/uj-lanc/lanc-STOP | cit1d37b0be | **NEM** | fut |
| masodik-terv | 4 | `*/10 * * * *` | /home/citoviso/rc-briefs/watch/masodik-terv.sh — masodik-terv.sh (régi 2. terv-sor) | — | — · 1 | — | cit1d37b0be | **NEM** | csendes — 10-27 óta üres a bemenete (a lanc.sh p2 szakasza váltotta ki) |
| sorba | 7 | `*/10 * * * *` | /home/citoviso/rc-briefs/watch/sorba.sh — sorba.sh: kikuldesi-sor-<nap>.txt → éles sor (régi fájl-alapú sorba tétel) | éles outreach_dispatch (queued) | éles memória < 800 MB → kihagy · 1 | — | cit2fe66e73 | **NEM** | csendes — 11-28 óta üres a bemenete |
| pipemeter | 📊 | `3 * * * *` | /home/citoviso/rc-briefs/watch/pipemeter.py — pipemeter.py --log (óránkénti tölcsér-pillanatkép) | watch/pipemeter.jsonl | — · 1 | — | cita715e15a | **NEM** | fut |
| terheles-naplo | ⚙ | `*/5 * * * *` | load-5min.log — loadavg + MemAvailable ötpercenként (a kontaktlánc időzítéséhez) | ~/rc-briefs/uj-lanc/kontakt/out/load-5min.log | — · — | — | cit2fe66e73 | igen | fut |
| keret15 | ⚙ | `*/10 * * * *` | /home/citoviso/rc-briefs/watch/keret15.sh — keret-őr | — | — · 1 | /home/citoviso/rc-briefs/watch/keret15-DONE | cit96bd8170 | **NEM** | halott — 11-05 óta a keret15-DONE megállítja (tulaj „Stop”); kiváltja: allas-or |
| allas | ⚙ | `*/10 * * * *` | /home/citoviso/rc-briefs/watch/allas.sh — stall-őr (álló csapat ébresztése) | — | — · 1 | /home/citoviso/rc-briefs/watch/keret15-DONE | cit96bd8170 | **NEM** | halott — 11-05 óta a keret15-DONE megállítja; kiváltja: allas-or |
| szivveres | ⚙ | `*/20 * * * *` | /home/citoviso/rc-briefs/watch/szivveres.sh — koordinátor-szívverés | — | — · 1 | /home/citoviso/rc-briefs/watch/keret15-DONE | cit96bd8170 | **NEM** | halott — 11-05 óta a keret15-DONE megállítja; kiváltja: allas-or |
| allas-or | ⚙ | `*/30 * * * *` | ops/lanc/allas-or.mts — állás-őr: scripts/futoszalag.mts --json élesen, csak olvasva → ops/lanc/allasOr.ts (lap 2 órája nem nő a cél alatt · állomás elakadt-száma két mérés óta vagy 2 óra alatt nő · a mérés kétszer bukik) → egy sor a koordinátor és az állomásgazda TÉTLEN tmux-paneljébe, a tulajnak soha; halott gazda helyett a koordinátor kapja. Utánpótlás-lánc (tulaj 12-10): az allasOr.SUPPLIERS elakadás-okai (nyitóképre vár → Nyitókép-utánpótlás, e-mail nélkül → E-mail nélküli kontakt), ha 2 óra alatt nem fogynak, az őr MAGA gondoskodik a gazdáról: nincs élő session → rc-new.sh a briefjéből a saját fájában; tétlen és elakadt (API-hiba / 1 órája áll) → felébreszti; ha 2 órával a beavatkozás után is nő → koordinátor | ~/.citoviso/allas-or.json, ~/rc-briefs/allas-or.log (élesen semmit) | csak tétlen panel (session-regiszter status), kulcsonként és címzettenként óránként egyszer · 1 | — | citfbdcee94 | igen | fut — a halott keret15/allas/szivveres helyett (koordinátor 12-05) |
| lemez-gc | ⚙ | `23 * * * *` | ops/lanc/lemez-gc.mts — lemez-gc.mts: csak bizonyítottan újratölthető adat, kor szerint (szabad hely ≥ 15 GB: 2 nap · < 15 GB: 1 nap) — esetfoto: az átnéző lezárt esetének letöltött fotói + az ok-jel (fetch.py újratölti; az eredmény-JSON marad; a futó kör in.txt-beli leadje és a HDD-re költözött symlinkes eset nem) · jegyzek: kontakt jegyzék-oldal gyorsítótár a 7 napos lejárat után (szűkösnél 2 nap) · pixabay: API-gyorsítótár a 24 órás lejárat után · bongeszo: a lánc Chrome-profiljainak Cache/Code Cache/GPUCache-e, csak ha a profilt semmi nem használja (süti, belépés soha) · naplo: 200 MB (szűkösnél 50 MB) fölötti *.log → <log>.1.gz + az utolsó 5 MB helyben; < 5 GB takarítás után → ~/.citoviso/lemez-gc.json → az allas-or riasztja a koordinátort (allasOr.decideDisk) | a dev gép ~/rc-briefs és ~/.cache alatti gyorsítótárai (törlés), ~/.citoviso/lemez-gc.json (élesen semmit) | flock; nice 15, ionice idle; a futó átnéző-kör leadjei kihagyva; használt böngészőprofil kihagyva; állapotfájl, eredmény, futás-mappa, felderítő-nyersanyag, munkafa, átirat soha · 1 | ~/rc-briefs/uj-lanc/STOP-lemez-gc | citfbdcee94 | igen | fut — 12-11: a / 100 %-on, három munkatárs állt; az átnéző esetfotói ~2 GB/nap |
| production-heartbeat | ⚙ | `17 * * * *` | /home/citoviso/rc-briefs/watch/production-heartbeat.sh — koordinátor-szívverés: óránként egy sor a Production-koordinátor TÉTLEN tmux-paneljébe (mérj, javítsd a legszűkebb pontot, a tulaj döntésére váró sessiont push-értesítésben tedd elé) | ~/rc-briefs/watch/production-heartbeat.log | csak tétlen panel, flock; cél-panel: ~/rc-briefs/watch/production-pane · 1 | /home/citoviso/rc-briefs/watch/production-heartbeat-STOP | citfbdcee94 | **NEM** | fut — tulaj 12-08: „ha nem írok, nem ébredsz fel és kussban maradsz” |
| kontakt-hr-a | 2 | `*/30 * * * *` | ops/lanc/kontakt-hr-a/forras-run.sh — forras-run.sh → forras-igazolo.mts (gyors, --no-search: meglévő oldalak + TZ-jegyzék + kontakt-tz lapjai; majd keresés ≤10, a jóváhagyásra várók elöl) → csere.mts (CSERE_FILE lista, csak a lead telefonjával egy oldalon) → apply.mjs --only source\|data; ítél: a landolt kapukód (findContactEvidence + httpFetcher) | éles lead kontakt-mezők | flock; LOADMAX=70 (cron), MEMMIN 3072 MB; FAST_LIMIT 150, SEARCH_LIMIT 10; timeout 2400/1800; nice 10 · 1 | ~/rc-briefs/uj-lanc/kontakt-hr-a/STOP | citd679e207 | igen | fut — SLICE=A (md5-partíció), COUNTRY=HR, a 271-es csere-lista; állapot (out/, kész-jelek, STOP) a repón kívül: ~/rc-briefs/uj-lanc/kontakt-hr-a |
| kontakt-tz | 2 | `*/30 * * * *` | ops/lanc/kontakt-tz/tz-run.sh — tz-run.sh → tz-prio.py → tz-crawl.mjs (háttér, nice 10; hostok: tz-hosts.mjs — minták, a többszavas név változatai, és a tz-osm.mjs OSM-ből vett TZ/önkormányzati webcímei) → tz-match.mts (a landolt kapu ítél; PROOF: op source, SUPPLY: op data tz:<url>) → kontakt/apply.mjs (adat: kontakt-tz/out, a repón kívül) | éles lead kontakt-mezők | flock (szeletenként); LOADMAX 48, MEMMIN 3072 MB; crawl --par 8 --pages 1500 · 1 (+ crawl 8 kérés) | ~/rc-briefs/uj-lanc/kontakt-tz/out/STOP | cita974f8ee | igen | fut — SLICE=B (md5-partíció); SUPPLY 12-06 17:15 óta újra BE (vak 35/0/0); 12-07 óta új cím élesen csak a SUPPLY_AREAS területein, a többi minta |
| kontakt-tz-a | 2 | `*/30 * * * *` | ops/lanc/kontakt-tz/tz-run.sh — tz-run.sh (SLICE=A) → tz-match.mts (a közös TZ-index, a bejárást a kontakt-tz indítja) → apply: op source + op data (e-mail nélküli HR-A lead címe tz:<url> forrással; visszaküldött cím precheck.replaceEmail) | éles lead kontakt-mezők | flock (szeletenként, .run-A.lock); LOADMAX 48, MEMMIN 3072 MB; foglalás a HR-A nevén (SESSION=citd679e207) · 1 | ~/rc-briefs/uj-lanc/kontakt-tz/out/STOP | citd679e207 | igen | fut — SLICE=A (md5 < '8'); a HR-A kérésére a SUPPLY újranyitásával (12-06); a PASS a tz-run.sh alapértéke |
| kontakt-ft | 2 | `17 */2 * * *` | ops/lanc/kontakt-ft/ft-run.sh — ft-run.sh → ft-match.mts (országos szállásjegyzék: falusiturizmus.eu lista + adatlapok, 7 napos gyorsítótár; e-mail nélküli, TARTVA-sorú lead: a slug jellemző szavai pontosan a név jellemző szavai (típus- és településszó nélkül) + a lap megnevezi a települést; a landolt kapu ítél, pontosan egy igazolt cím, amit más lead nem visel → op data falusiturizmus:<adatlap>) → kontakt/apply.mjs --only data (adat: kontakt-ft/out, a repón kívül) | éles lead kontakt-mezők (csak üres e-mail) | flock; LOADMAX 60, MEMMIN 3072 MB; nice 19, timeout 3000; egy lead 7 naponként · 1 | ~/rc-briefs/uj-lanc/kontakt-ft/out/STOP | cit97b73b2b | igen | fut — 12-07: vak 36 jelölt → 25 igazolt, 0 rossz; 12-08 pontos szóegyezéssel 28 jelölt → 24 igazolt, 0 rossz, ebből 12 cím már más leadnél (ikersor) → 12 írás; --go: címzett-koordinátor 12-07 |
| kontakt-stamp | 2 | `41 * * * *` | ops/lanc/kontakt-stamp/stamp-run.sh — stamp-run.sh → stamp.mts (az e-mail nélküli, TARTVA-sorú leadek közül, amit a Google-pool (email-google-done.txt) vagy a tömeges kereső (tomeges-done.txt, done.txt) már nézett, és annak a keresőnek a nyoma még nincs rajta → op searched) → kontakt/apply.mjs --only searched (konzol POST /lead/:id/contact-search-tried → raw.contactSearchTried; a futószalag ebből választja szét a „egyik kereső sem nézte” és a „kimerült” sorokat) (adat: kontakt-stamp/out, a repón kívül) | éles lead raw.contactSearchTried (csak nyom, cím nem) | flock; nice 15, timeout 600; egy forrás egy leadre egyszer · 1 | ~/rc-briefs/uj-lanc/kontakt-stamp/out/STOP | cit97b73b2b | igen | fut — 12-10: a mérő addig csak a contact-discover-run nyomát látta, így az 1882 várakozóból 1880-at, amit a Google már nézett, „24 órája nem keresett”-nek mutatott, és az állás-őr kétóránként újraindította az állomást |
| zart | 7 | `47 */2 * * *` | ops/lanc/zart/zart-run.sh — zart-run.sh → zart-check.mts (a tulaj lapja + a kiküldési sor a Google Maps-en, név + település, hl=hu; a lead helye = a jellemző névszavak a címben + ≤ 2 km a lead tűjétől; „Végleg bezárt” → op disqualify; „Ideiglenesen bezárt” csak jelentés, idény-zárás) → kontakt/apply.mjs --only disqualify (konzol POST /lead/:id/disqualify; a várakozó sorok lezárva „kizárva — …”) (adat: zart/out, a repón kívül) | éles lead életciklus (disqualified) + a várakozó outreach_dispatch sor lezárva | flock; LOADMAX 60, MEMMIN 3072 MB; nice 19, timeout 3000; ≤ 40 hely futásonként, 4 mp szünet; 3 elutasított oldal egymás után = stop; egy lead 30 naponként · 1 | ~/rc-briefs/uj-lanc/zart/out/STOP | cit97b73b2b | igen | fut — 12-08: a terv-oldal kérdőívén 15 „egyéb” válaszból 4 megszűnt szállás; Maps-próba: ebből 1 „Végleg bezárt” (a másik 3 a Maps-en nyitva); száraz kör 12-08: 400 lap/sor-jelöltből 4 végleg bezárt (mind tűegyezéses), vak 40 (HU+HR): 0 téves kizárás, 8 eldöntetlen; --go: Production-koordinátor 12-08 |

#### dev gép · systemd --user szolgáltatás (ops/lanc/…/<id>.service)

| id | áll. | ütem | belépő → lánc | ír | őrök · szálak | STOP | gazda | repóban | állapot |
|---|---|---|---|---|---|---|---|---|---|
| citoviso-fetch-relay | 2 | `folyamatos` | ops/lanc/fetch-relay/server.mts — server.mts (127.0.0.1:4791, csak GET, nyilvános cím, hoszt- és napi plafon) ← citoviso-fetch-relay-tunnel (fordított SSH-alagút: éles 127.0.0.1:4791) ← az éles kontakt-kapu httpFetchere CSAK 403/429 után (src/scraper/fetchRelay.ts) | semmit (csak olvas; a szöveget az éles kapu ítéli) | nice 10, MemoryMax 512M; 4 olvasás egyszerre; hosztonként 40/nap, összesen 3000/nap; 2 MB; titok a fejlécben · 4 olvasás | ~/rc-briefs/uj-lanc/STOP-fetch-relay | citd23bfeb2 | igen | fut — életjel: 10 percenként „alive” sor, csak ha élesről az alagút válaszol; kiesésnél a kapu régi viselkedése marad |

#### éles · systemd-időzítő (deploy/systemd/)

| id | áll. | ütem | belépő → lánc | ír | őrök · szálak | STOP | gazda | repóban | állapot |
|---|---|---|---|---|---|---|---|---|---|
| citoviso-chain-supply | 4 | `*:0/5` | scripts/chain-supply.mts tick — chain-supply.mts tick: terv-utánpótlás a láncnak | éles mock_artifact / outreach_dispatch | Nice=15 · 1 | — | cit1d37b0be | igen | fut |
| citoviso-nonopener-replan | 4 | `*:0/10` | scripts/nonopener-replan.mts tick — nonopener-replan.mts tick → nonOpenerReplanStep: a tulaj-jóváhagyás nélküli / kivezetett sablonú tervű nem-nyitó lead két friss tervet kap (parallax + másik sablon, render-kapu) a jóváhagyó lap Nem-nyitó fülére; a levél csak a tulaj Mehet-je után megy (ADR-0596 folytatása) | éles nonopener_replan / mock_artifact (Mehet-kor prospect) | CPUWeight=5, Nice=19; nem gyárt, ha a kapunak új munkája vár, a CPU ≥70% vagy kevés a memória; a tulajra váró sorok ≤ 2× az országos napi nem-nyitó keret · 1 | NONOPENER_REPLAN=off (.env) | cit004141af | igen | fut |
| citoviso-outreach-maintain | 5 | `*:1/2` | scripts/outreach-dispatch.mts maintain — outreach-dispatch.mts maintain: render-kapu, hős-mércék, lap-karbantartás; a render-kapu sora, a kimerült sorok újramérése és a frissítés a küldés biztos tartásait kihagyja (pipeline/sendHolds.ts, 12-09) | éles outreach_dispatch / mock inputs | Nice=10 · 1 | — | cit1d37b0be | igen | fut |
| citoviso-plan-shots | 7 | `*:4/10` | scripts/plan-shots.mts tick — plan-shots.mts tick → outreach/planShots.fillPlanShots: a kiküldött (90 nap) és a sorban álló linkek minden tervének hiányzó nyitókép-pillanatképe a heroShot-úton (a lap terv-kártyáinak és a váltó gombjainak mintaképe; a sor elöl, majd a legfrissebb kiküldött); a bukott render 24 óráig nem próbálkozik újra ugyanarra a mock-fájlra (Production 12-14) | éles sites/_outreach-shots (csak kép, DB-írás nincs) | CPUWeight=10, Nice=15; egyszerre egy Chromium (heroShot render-sorompó); futásonként 6 perc · 1 | PLAN_SHOTS=off (.env) | cit7476b273 | igen | fut |
| citoviso-outreach-dispatch | 7 | `*:0/2` | scripts/outreach-dispatch.mts tick — outreach-dispatch.mts tick (ADR-0405): a sor kiküldése a napi keretig, hétköznap 8–17 | levél + éles outreach_dispatch | napi keret országonként; küldési ablak · 1 | app_setting outreach_auto | cit2fe66e73 | igen | fut |
| citoviso-contact-evidence | 2 | `*:7/20` | scripts/contact-evidence-run.mts — contact-evidence-run.mts → contact-discover-run.mts (ADR-0539) | éles lead.raw.contactEvidence(Tried) | Nice=10 · 1 | — | cit74042cf5 | igen | fut |
| citoviso-contact-search | 2 | `*:13/30` | scripts/contact-search-run.mts — contact-search-run.mts: e-mail-keresés az éles IP-ről, napi plafonnal (ADR-0545) | éles lead kontakt-mezők | Nice=10; napi plafon; 3 üres Google-oldal = stop · 1 | — | cit97b73b2b | igen | fut |
| citoviso-portal-search | 2 | `*-*-* *:05:00` | scripts/portal-presence-search.mts — portal-presence-search.mts --go --engine google --limit 1000 --budget-min 50 (közös keresősor) | éles lead.raw.portalPresence | közös böngészős keresősor (adagolt) · 1 | — | cit74042cf5 | igen | fut |
| citoviso-portal-page-read | 4 | `*-*-* *:35:00` | scripts/portal-page-read.mts — portal-page-read.mts --go --limit 300 --budget-min 45: a lead saját Booking- / Airbnb-hirdetése → pontszám (raw.bookingRating / airbnbRating) + a szállás saját képei (raw.portalProfiles booking_com / airbnb, high sáv) igazolt azonosságnál (tétel-kulcs + név ≥ 0,8 + település; ADR-0610); a később jött képek a galéria-újratervvel kerülnek a tervbe (PAGE_PHOTOS_LATE_SQL, a tulaj Mehet-je marad) | éles lead.raw.bookingRating / airbnbRating / portalProfiles | egy böngésző, sorosan, ≥ 5 s köz; bot-fal / 403 / 429 → a futás leáll; terhelés > 2×nproc vagy MemAvailable < 1500 MB → vár (nem áll le); Nice=19, CPUWeight=5 · 1 | ~/portal-page-read.STOP | cita10b26d8 | igen | fut — tulaj 12-14: élesre mehet, óránként (a megkeresés előtt a terv saját Booking/Airbnb-képet + pontszámot kap); a timert a koordinátor élesítése indítja |
| citoviso-behavior-message | 7 | `*:0/10` | scripts/behavior-message.mts — viselkedés-üzenet (ADR-0439) | levél a visszatérőknek | főkapcsoló (11-18 óta KI) · 1 | app_setting | cite84a26a8 | igen | fut |

#### éles · systemd-szolgáltatás

| id | áll. | ütem | belépő → lánc | ír | őrök · szálak | STOP | gazda | repóban | állapot |
|---|---|---|---|---|---|---|---|---|---|
| citoviso-worker | 1 | `folyamatos` | src/worker/main.ts — dolgozó: a DB-feladatsor hosszú munkái (felderítés, scrape, mock-generálás, szöveg-újraírás) | éles scrape_run, lead, mock_artifact | — · 1 | — | cit09f1d8f0 | igen | fut |

#### kézi session-futás (cron nélkül)

| id | áll. | ütem | belépő → lánc | ír | őrök · szálak | STOP | gazda | repóban | állapot |
|---|---|---|---|---|---|---|---|---|---|
| eg-forras | 2 | `kézi` | ~/rc-briefs/uj-lanc/kontakt/eg-forras.mts — eg-forras.mts (timeout 1500) | éles lead kontakt-forrás | timeout 1500 · 1 | — | citd23bfeb2 | **NEM** | kézi |

### Források országonként és területenként

| forrás | áll. | mérés | piros, ha régebbi | ország → területek · éles? | futtatja |
|---|---|---|---|---|---|
| Google Maps bejárás (Magellan, API nélkül) | 1 | scrape-futás (magellan) | 24 h | HU: minden megye (szótár) · éles<br>HR: minden megye (szótár) · éles (12-05: 21 megyéből 5 járt (13, 15, 17, 19, 18 indult))<br>GR: minden megye (szótár) · éles (12-14 GR piac élesítve (38acd7f40, 10:03); az első sáv (Kréta, GR-M) 10:36-tól jár — futoszalag.mts 11:16: GR-M lefutott, 13 régió, Kréta elöl (M L F J B K…)) | felderites-orzo, citoviso-worker |
| OpenStreetMap (Overpass) | 1 | scrape-futás (osm) + a lánc scout-helyei (www.openstreetmap.org) | 720 h | HU: minden megye (szótár) · éles (12-05 óta a lánc OSM-menete: minden bejárt megye (HE, JN, NO is), 30 naponta újra; előtte egyetlen futás 10-08)<br>HR: minden megye (szótár) · éles (12-05 óta a lánc OSM-menete: minden bejárt terület (a bejárás után), 30 naponta újra)<br>GR: minden megye (szótár) · éles (12-14 GR piac élesítve; az első OSM-menet (Kréta, GR-M) 11:06-kor élesen lefutott — futoszalag.mts 11:16: 146 GR lead, 20 e-maillel) | felderites-orzo |
| Google Places API (fizetős) | 1 | scrape-futás (google_places) | 8760 h | HU: balaton-kelet, keszthely-es-kornyeke, szekesfehervar · **NEM ÉLES** (2026-10 óta nem fut; a szalag része-e: tisztázandó) | — |
| Maps-galéria (bejelentkezett fiókok) | 3 | galéria-bélyeg | 24 h | HU: egész ország · éles<br>HR: egész ország · éles<br>GR: egész ország · **NEM ÉLES** (12-13 GR alap: szótár + ország-sor kész, a piac nincs elindítva — élesítés a koordinátoron át) | galeria |
| Google e-mail-kereső | 2 | forrás-napló (google-email) | 24 h | HU: egész ország · éles<br>HR: egész ország · **NEM ÉLES** (HR-re nem fut)<br>GR: egész ország · **NEM ÉLES** (12-13 GR alap: szótár + ország-sor kész, a piac nincs elindítva — élesítés a koordinátoron át; a GR szótár contactSearchEngines = google (12-13 mérve: Startpage felfüggesztve, Qwant 403, Yandex captcha, Mojeek 403, DDG blokk)) | eg-pool |
| Bing | 2 | forrás-napló (bing) | 24 h | HU: egész ország · éles<br>GR: egész ország · **NEM ÉLES** (12-13 GR: a kontakt-keresés a Startpage (szótár); a Bing 12-13-án minden országra captchát adott) | kontakt-tomeges, kontakt-futtato |
| Brave | 2 | forrás-napló (brave) | 24 h | HU: egész ország · éles<br>HR: egész ország · éles<br>GR: egész ország · **NEM ÉLES** (12-13 GR alap: szótár + ország-sor kész, a piac nincs elindítva — élesítés a koordinátoron át; 12-13 2. próba óta a GR kontakt-keresés a Startpage (szótár), a Brave itt nem fut) | kontakt-tomeges, kontakt-futtato, honlapcheck |
| Brave (HTML) | 2 | forrás-napló (brave-html) | 24 h | HU: egész ország · éles (11-30 óta blokkolva (forras-allapot.json)) | kontakt-tomeges |
| Startpage | 2 | forrás-napló (startpage) | 24 h | HR: egész ország · éles<br>GR: egész ország · **NEM ÉLES** (12-13 GR 2. próba: a GR szótár kontakt-motorja (chainKontaktSearchEngines), névvel idézőjel nélkül + latin településsel (chainKontaktSearchUnquotedLatin) — mérve 7/7 lead releváns találat; Bing captcha, Yandex/Qwant blokkol; a piac nincs elindítva) | kontakt-tomeges, honlapcheck |
| Yandex | 2 | forrás-napló (yandex) | 24 h | HR: egész ország · éles | kontakt-tomeges |
| Qwant | 2 | forrás-napló (qwant) | 24 h | HR: egész ország · éles (11-30 óta blokkolva) | kontakt-tomeges |
| apartmanija.hr település-index | 2 | forrás-napló (town-index:apartmanija.hr) | 24 h | HR: egész ország · éles | kontakt-tomeges |
| hovamenjek.hu | 2 | forrás-napló (hovamenjek) | 168 h | HU: egész ország · éles | kontakt-tomeges |
| HR turisztikai egyesületek (TZ) szállásjegyzékei | 2 | forrás-napló (tz) | 168 h | HR: terulet-hr-08, terulet-hr-09, terulet-hr-13, terulet-hr-15, terulet-hr-17, terulet-hr-18, terulet-hr-19 · éles (12-07: a tengerparti megyék jegyzékei (hostok: tz-hosts.mjs); új cím élesen csak a vak mintán átment területen (tz-run.sh SUPPLY_AREAS: 17, 19), a többi out/minta.jsonl-be gyűl (≥20 vak, 0 rossz); 08/09/18 HR-B, 13/15 HR-A) | kontakt-tz, kontakt-tz-a |
| falusiturizmus.eu szállásjegyzék (FATOSZ) | 2 | forrás-napló (ft) | 168 h | HU: egész ország · éles (12-07: ~870 adatlap címmel és telefonnal; vak 25/0 (igazolt/rossz)) | kontakt-ft |
| Booking / Airbnb hirdetés-oldal (pontszám + saját képek) | 4 | egység (citoviso-portal-page-read) | 2 h | HU: egész ország · éles (tulaj 12-14: élesre mehet, óránként)<br>HR: egész ország · éles (tulaj 12-14: élesre mehet, óránként)<br>GR: egész ország · **NEM ÉLES** (12-14: a GR leadeknek még nincs tárolt Booking-URL-je (a sitemap-egyeztetés HU/HR)) | citoviso-portal-page-read |
| Portál-jelenlét (Google, közös keresősor) | 2 | egység (citoviso-portal-search) | 2 h | HU: egész ország · éles<br>HR: egész ország · éles<br>GR: egész ország · éles (12-14 GR piac élesítve — futoszalag.mts 11:16: a GR sor élesen fut (10:05)) | citoviso-portal-search |

A lánchoz NEM tartozó éles időzítők: citoviso-backup-dev, citoviso-billing, citoviso-booking-maintenance, citoviso-domain-renewal, citoviso-domain-resume, citoviso-events-pending, citoviso-events, citoviso-gate-hourly, citoviso-google-cost-report, citoviso-maps-website, citoviso-messenger-watch, citoviso-mms-relay, citoviso-multilang-resume, citoviso-offer-followup, citoviso-pair-repair, citoviso-rank-check, citoviso-replies-email, citoviso-replies-sms, citoviso-search-console, citoviso-sms-relay, citoviso-tenant-tls, citoviso-traffic-mail.

<!-- futoszalag:generalt:vege -->
