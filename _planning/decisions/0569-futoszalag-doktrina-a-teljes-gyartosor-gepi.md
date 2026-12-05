## ADR-0569 — Futószalag-doktrína: a teljes gyártósor gépi leírása, lefedettség-mérés és kapu a leíratlan változás ellen

**Dátum:** 2026-12-05 · **Döntéshozó:** tulaj („naná!!!!!!!!!!!”), koordinátor cit96bd8170 · **Gazda:** cita715e15a (📊) · **Kiterjeszti:** ADR-0547

### Kontextus
A tulaj: „nincsen szabályszerűen rögzítve a teljes production pipeline, hanem tök ad hoc az egész … be van baszva a best practice
alapján a briefbe. Aztán lesz ami lesz.” A 12-05-i leltár (`~/rc-briefs/futoszalag-leltar-20261205.md`) élesen mérve:
- az OSM a láncban soha nem ír élesbe (`osszes.sh` csak dryrun, a `run.ts --scout` csak Magellan); HR-ben soha, HU-ban egy 10-08-i
  kézi futás (HE, JN, NO nélkül);
- HR 21 megyéjéből 16 bejáratlan, köztük a tengerparti HR-08 és HR-09 (területként sincs felvéve);
- 3 halott őr 11-05 óta, egy cron-sor 12-02 óta mindig kilép a zár miatt, 3 kontakt-futás csak kézzel indul;
- a dev-oldali lánc (kb. 40 szkript + crontab) a repón kívül él, verzió nélkül.

### Döntés
1. **Egy gépi leírás:** `src/pipeline/registry.ts` — állomások (bemenet, kimenet, gazdák, mérőszám, visszaküldés), futások (hol:
   dev cron / éles időzítő / éles szolgáltatás / kézi; ütem, belépő → lánc, mit ír, őrök, szálak, STOP, gazda, repóban-e, állapot),
   források (állomás, mérés módja, határ órában, ország → területek, éles-e, ki futtatja). A doktrína
   (`ops/lanc/DOKTRINA.md`) táblái ebből GENERÁLÓDNAK (`scripts/futoszalag-doc.mts build`). CLAUDE.md §2d hivatkozik rá.
2. **A dev crontab lánc-blokkja a repóban:** `ops/lanc/crontab.txt` (sor előtt `# lanc:<id>`), telepítő `ops/lanc/crontab-install.mts`
   (alapból csak eltérést jelez; `--go` mentéssel, csak `origin/main`-en lévő fáról). A szkriptek az `ops/lanc/<állomás>/` alá
   költöznek, a gazdák hozzák, határidő 12-07 és 12-09 között (a doktrína táblája).
3. **Lefedettség a mérőlapon:** `src/pipeline/coverage.ts` + `scripts/futoszalag.mts` — forrás × ország × terület (a szótár
   megye-listájából) és minden futás; piros: soha / határnál régebbi / `live: false` (ismert hiány) / halott, csendes, kézi futás /
   crontab-eltérés. Két fél: éles DB (scrape-futások területenként, galéria-bélyeg, systemd-egységek) és dev (futás-naplók,
   forrás-egészség napló, crontab). Egyben: `bash ops/lanc/meres.sh`; telepítés előtt az éles fél stdin-en megy
   (`ops/lanc/prod-bundle.mjs`, csak a `src/pipeline/*` van becsomagolva — a teljes src-csomag a top-level awaiteken holtpontra fut,
   mérve: exit 13).
4. **Kapu (land-blocking):** `scripts/futoszalag-doctrine-check.mts` — leíratlan / átírt ütemű / más belépőt hívó cron-sor, besorolatlan
   új `deploy/systemd` időzítő, futtató nélküli vagy szótár nélküli országú forrás, indoklás nélküli nem-éles cella, elavult tábla,
   hiányzó CLAUDE.md-hivatkozás → a commit bukik. Önteszt: 12 szabály, mutált másolaton.

### Első mérés (élesen, csak olvasva, 2026-12-05 18:26)
102 cella, piros 70 (OSM HU 20 + HR 21 nem éles; Maps HR 17 terület soha, 3 HR + 3 HU > 24 h; Places 3; Google e-mail HR; TZ 2) ·
28 futás, piros 6 (3 halott őr, 3 kézi). A tulaj lapján 4 terv (HU 4/100, HR 0/50).

### Miért
A hiány nem a szabályban, hanem a láthatóságban volt: a láncot senki nem látta egészben, ezért a kimaradt forrás csendben maradt
ki. A leírás és a lánc egy gépi forrásból él, és a mérés ugyanazt a forrást olvassa, ezért egy leírt, de nem futó cella piros.

### Elvetett
- Csak szöveges doktrína (tábla a markdownban): elavul, és semmi nem veti össze a valósággal — pont ez volt a helyzet.
- A teljes crontab repóba vétele: a gépen nem-lánc sorok is futnak (RC-gépezet, mineral, Bábel); a telepítő csak a lánc-blokkot kezeli.
- A szkriptek átköltöztetése most, egy kézben: a gazdák ismerik a saját futásaikat; a kapu tartja egyben a registry-vel.
