// FUTÓSZALAG REGISTRY — the machine-readable half of the production-line doctrine
// (ops/lanc/DOKTRINA.md; owner 2026-12-05: „nincsen szabályszerűen rögzítve a teljes
// production pipeline … tök ad hoc az egész”). Every station, every scheduled run (dev cron,
// prod systemd timer, prod service, manual session run) and every data source × country × area
// of the line lives HERE, once:
//   · the doctrine's tables are generated from it (scripts/futoszalag-doc.mts build),
//   · the coverage measurement reads it (src/pipeline/coverage.ts, scripts/futoszalag.mts),
//   · the land-blocking gate holds the line to it (scripts/futoszalag-doctrine-check.mts):
//     a cron line (ops/lanc/crontab.txt), a pipeline timer (deploy/systemd/) or a source that
//     changes without its entry here fails the commit.
// Text fields are operator-facing Hungarian (the coordinator and the station owners read them);
// nothing here reaches a guest or a customer.

export type StationNo = "1" | "2" | "3" | "4" | "5" | "6" | "7" | "↺" | "⚙" | "📊";

export interface StationDef {
  readonly no: StationNo;
  readonly name: string;
  readonly input: string;
  readonly output: string;
  /** Session id(s) of the owner(s); the first is accountable (ADR-0547 rule 1). */
  readonly owners: readonly string[];
  /** What the daily sheet measures for it (scripts/futoszalag.mts). */
  readonly metric: string;
  /** Why an item goes back from here, and to which station (ADR-0547 rule 2). */
  readonly sendBack: readonly string[];
}

/** dev-service: a long-running systemd --user unit on the dev box, unit file in ops/lanc/<dir>/<id>.service (proof of life: `log`). */
export type RunWhere = "dev-cron" | "dev-service" | "prod-timer" | "prod-service" | "manual";
export type RunStatus = "fut" | "halott" | "kézi" | "csendes";

export interface RunDef {
  /** dev-cron: the `# lanc:<id>` tag in ops/lanc/crontab.txt; prod-timer/-service: the unit name. */
  readonly id: string;
  readonly station: StationNo;
  readonly where: RunWhere;
  /** dev-cron: the five cron fields exactly; prod-timer: the OnCalendar / OnUnitActiveSec value. */
  readonly schedule: string;
  /** The entry point that must appear in the cron line / ExecStart (path or script name). */
  readonly entry: string;
  /** The chain behind the entry (what it calls), in order. */
  readonly chain: string;
  /** Whether the entry's code is versioned in this repo (false = still under ~/rc-briefs/, to be moved to ops/lanc/). */
  readonly inRepo: boolean;
  readonly writes: string;
  readonly guards: string;
  /** The STOP switch (a file whose presence stops the run), or null. */
  readonly stop: string | null;
  readonly threads: string;
  readonly owner: string;
  /** Dev path whose mtime proves the run is alive (dev-cron/manual); null = no log. */
  readonly log: string | null;
  /** Hours of log silence after which the run is red on the sheet. */
  readonly maxSilentH: number;
  readonly status: RunStatus;
  readonly note?: string;
}

/** How a source × country cell is measured. */
export type Measure =
  /**
   * scrape runs + leads of scraper_definition rows whose `sources` hold `key`, per area (prod DB). `scoutLinkHost`: the
   * discovery lane's pass writes its places into scout_place under the AREA (elesit.py → run.ts --scout), so its runs
   * land under the area's Maps definition — the places whose link is on this host are this source's (12-06, OSM).
   */
  | { readonly kind: "scraper"; readonly key: string; readonly scoutLinkHost?: string }
  /** the contact chain's source-health log (dev: ~/rc-briefs/uj-lanc/forras-egeszseg.jsonl), `src` = key. */
  | { readonly kind: "forras"; readonly key: string }
  /** leads stamped by the gallery step (raw.material.galleryAt), per country (prod DB). */
  | { readonly kind: "gallery" }
  /** the last run of a prod systemd unit (prod journal). */
  | { readonly kind: "timer"; readonly unit: string };

export interface CountryCell {
  /** "lexicon" = every first-level subdivision of the country (src/countryLexicon/<cc>.json); or explicit area ids; or "country" = no area split. */
  readonly areas: "lexicon" | "country" | readonly string[];
  /** false = the source does not reach production for this country today (a known gap: red until fixed). */
  readonly live: boolean;
  readonly note?: string;
}

export interface SourceDef {
  readonly id: string;
  readonly station: StationNo;
  readonly label: string;
  readonly measure: Measure;
  /** Hours since the last run / hit after which a cell is red. */
  readonly maxAgeH: number;
  readonly countries: Readonly<Record<string, CountryCell>>;
  readonly runBy: readonly string[];
}

const UJ = "~/rc-briefs/uj-lanc";

export const STATIONS: readonly StationDef[] = [
  {
    no: "1", name: "Felderítés", input: "a nyitott piacok (country.launched_at, nem szüneteltetett) területei a szótárból + a főoldali előnézet-kérés (név, település, e-mail: a meglévő leadhez kötve, a beírt cím igazolt kontakt — utána ugyanez a lánc)",
    output: "új szállás-lead (kártya, pont, név, város) élesen, Maps-azonosítóval",
    owners: ["citfbdcee94"], metric: "területenként: utolsó futás, lead összesen, lead 24 h (lefedettség)",
    sendBack: ["—: az első állomás; a captcha / Overpass-hiba a saját sorában ismétlődik"],
  },
  {
    no: "2", name: "Kontakt", input: "a felderített lead (no_site → outdated → modern sorrend)",
    output: "igazolt e-mail (ADR-0539 pozitív bizonyítékkal)",
    owners: ["cit97b73b2b"],
    metric: "vár · ma igazolt · ma visszaküldve szabály szerint · elakadt (nincs e-mail)",
    sendBack: ["igazolás bukott (szabály N) → a kontakt-utánpótlás sorába (handback)", "új kurátor-/Facebook-forrás → vissza a keresésbe (staleSource)"],
  },
  {
    no: "3", name: "Képek", input: "a lánc lapra közeli sorai elöl (a tulaj lapja → gépi kapura vár → új fő tervre vár, a legrégebbi elöl; 12-07), utána az igazolt e-mailes lead",
    output: "a szállás saját fotói (Maps-galéria, 3 fiók)",
    owners: ["citfbdcee94"], metric: "ma galériázott · kép-hiányos félretett · elakadt",
    sendBack: ["kevés saját kép → településképes nyitó (cit617c72bb) vagy félretéve okkal"],
  },
  {
    no: "4", name: "Terv", input: "lead saját fotókkal", output: "2 kész terv jó hőssel",
    owners: ["cit617c72bb", "citfbdcee94"],
    metric: "vár · ma generált · elakadt (REPLAN, FŐKÉP, 2. terv…)",
    sendBack: ["hős-kapu bukott → új hős-választás", "régi generátor → frissítés ugyanazon a linken (citc5d2ddc9)"],
  },
  {
    no: "5", name: "Gépi kapu", input: "kész terv", output: "a tulaj lapjára engedett terv (render-ítélet)",
    owners: ["citfbdcee94"],
    metric: "ma átment · ma visszaküldve kódonként · ítélet nélkül > 24 h",
    sendBack: ["render-kapu leletkódja → 4 Terv", "kimerült próbák → ↺ Javítás"],
  },
  {
    no: "6", name: "Tulaj", input: "listPendingApprovals() országonként", output: "Mehet / Nem mehet ki / Hibás",
    owners: ["tulaj"], metric: "a lapon országonként / cél (HU 100, HR 50) · ma Mehet · ma Hibás",
    sendBack: ["Hibás → ↺ Javítás (fixMark, általános szabály)"],
  },
  {
    no: "7", name: "Kiküldés", input: "Mehet-tel sorba tett levél", output: "elküldött levél (napi keret országonként)",
    owners: ["cit2fe66e73", "cite84a26a8"], metric: "ma elküldve / keret · sorban · küldés > 1 h · visszapattant",
    sendBack: ["visszapattant → 2 Kontakt", "tartva (ablak, ország-keret) → a sorban marad"],
  },
  {
    no: "↺", name: "Javítás", input: "Hibás jelölés (fix_mark)", output: "általános szabály → vissza a 4 Tervre",
    owners: ["citfbdcee94"], metric: "nyitott fix_mark · > 24 h", sendBack: ["—"],
  },
  {
    no: "⚙", name: "Áteresztés", input: "a teljes tölcsér mérése", output: "erő a szűk állomásra",
    owners: ["cit2fe66e73"], metric: "a mérőlap cél-alatti állomásai", sendBack: ["—"],
  },
  {
    no: "📊", name: "Mérőlap + doktrína", input: "a futószalag élő állapota", output: "napi mérőlap 08/20 + lefedettség + ez a leírás",
    owners: ["cita715e15a"], metric: "piros cellák száma (lefedettség), cél alatti állomások", sendBack: ["—"],
  },
];

export const RUNS: readonly RunDef[] = [
  // ── dev gép, cron (ops/lanc/crontab.txt) ──────────────────────────────────────────────
  {
    id: "felderites-orzo", station: "1", where: "dev-cron", schedule: "*/30 * * * *", entry: `${UJ}/felderito/orzo.sh`,
    chain: "orzo.sh → országonként egy sáv (osszes.sh COUNTRY=<CC>) → teruletek.py (éles discovery-areas.mts) → maps_crawl.mjs (Playwright Maps) → elesit.py --go → éles run.ts <terület> --scout → maps-card-photos.mts; bejárt területenként OSM-menet (bármely sáv, a terület ELESITVE-jele után azonnal, és a terület-ciklusban a még OSM nélküli bejárt területekre): felderito.py (Overpass, csak szállás-objektum, dedup friss pillanatkép ellen) → elesit.py --rows-from --go → éles run.ts --scout (forrás „osm”, ODbL)",
    inRepo: false, writes: "éles scout_place, scout_tile, lead (mentés /opt/citoviso/backups/maps-<ts>)",
    guards: "sávonkénti zár out/.osszes-<CC>.lock; területenként .walk.lock; rész: CHUNK=10 csempe vagy 45 perc; pótsáv: MEM_MIN_MB=5000, LOAD_MAX=3×nproc; captcha → a sáv kilép; OSM-menet: területenként .osm.lock, load > 3×nproc fölött kimarad, Overpass-hiba után 180 perc, OSM=off kikapcsolja",
    stop: `${UJ}/felderito/out/OSSZES-STOP`, threads: "országonként 1 sáv (+ out/SAVOK: HR 2 — a pótsáv csak első bejárást végez)", owner: "cit09f1d8f0",
    log: `${UJ}/felderito/out/osszes.log`, maxSilentH: 2, status: "fut",
  },
  {
    id: "galeria", station: "3", where: "dev-cron", schedule: "*/5 * * * *", entry: `${UJ}/felderito/galeria.sh`,
    chain: "galeria.sh → galeria_potlas.py tick → galeria.mjs (bejelentkezett böngésző, fiók: fo/sc1/sc2) → repó maps-card-photos.mts --via maps_gallery",
    inRepo: false, writes: "éles lead_places_cache, lead.raw.material.galleryAt",
    guards: "fiók-keret fo 300/nap 30/óra, sc1/sc2 100/nap 15/óra; GALERIA_MEMMIN_MB=1500",
    stop: "~/.cache/maps-galeria-STOP · ~/.cache/maps-galeria-state{,-sc1,-sc2}/galeria-STOP · lanc-STOP", threads: "fiókonként 1 böngésző",
    owner: "cit09f1d8f0", log: `${UJ}/felderito/out/galeria/galeria.log`, maxSilentH: 2, status: "fut",
  },
  {
    id: "kontakt-futtato", station: "2", where: "dev-cron", schedule: "*/10 * * * *", entry: `${UJ}/kontakt/futtato.sh`,
    chain: "valaszt.mjs → felre.mjs (csak nyitott piac) → kontakt.mjs → apply.mjs --go", inRepo: false,
    writes: "éles lead.raw.contacts / email (apply.mjs, konzolon át)", guards: "flock; BATCH=30, BACKLOG=300", stop: null, threads: "1",
    owner: "cit74042cf5", log: `${UJ}/kontakt/out/futtato.log`, maxSilentH: 1, status: "fut",
  },
  {
    id: "kontakt-tomeges", station: "2", where: "dev-cron", schedule: "*/30 * * * *", entry: `${UJ}/kontakt/tomeges.sh`,
    chain: "valaszt.mjs → kontakt.mjs (WORKERS=6, CHUNK=10) → apply.mjs --go", inRepo: false,
    writes: "éles lead kontakt-mezők", guards: "LOADMAX=24, MEMMIN_MB=5120, SWAPMAX=101, RUN_MAX=3000, ITEM_SEC=300, STRIKES=2",
    stop: `${UJ}/kontakt/out/TOMEGES-STOP`, threads: "6 worker", owner: "cit74042cf5",
    log: `${UJ}/kontakt/out/tomeges.log`, maxSilentH: 1, status: "fut", note: "terhelés > 24 alatt nem indít új köteget",
  },
  {
    id: "eg-pool", station: "2", where: "dev-cron", schedule: "*/15 * * * *", entry: `${UJ}/kontakt/eg-pool.sh`,
    chain: "eg-pool.sh → eg-valaszt.mjs (élesből töltődő pool) → email-google.mjs, országonként 100-as köteg", inRepo: false,
    writes: "out/eg-pool-* (találat-fájl; beírás: eg-apply)", guards: "saját zár (out/.eg-cron.lock); captcha → 60 perc szünet",
    stop: `${UJ}/kontakt/out/EG-POOL-STOP`, threads: "1", owner: "cit97b73b2b",
    log: `${UJ}/kontakt/out/eg-pool.log`, maxSilentH: 1, status: "fut",
    note: "12-05 óta a jóváhagyásra várókat is ez viszi (eg-valaszt.mjs pendRows); a külön óránkénti email-google --pending sor kivezetve",
  },
  {
    id: "eg-apply", station: "2", where: "dev-cron", schedule: "*/30 * * * *", entry: `${UJ}/kontakt/eg-apply.sh`,
    chain: "eg-apply.sh → apply.mjs --only data|source --go", inRepo: false, writes: "éles lead kontakt-mezők",
    guards: "—", stop: null, threads: "1", owner: "cit97b73b2b", log: `${UJ}/kontakt/out/eg-apply.log`, maxSilentH: 1, status: "fut",
  },
  {
    id: "ketes-review", station: "2", where: "dev-cron", schedule: "25 * * * *", entry: `${UJ}/kontakt/ketes-review/run.sh`,
    chain: "build.py → claude --print --tools \"\" --model sonnet (3 párhuzamos) → éles psql → apply.mjs --go", inRepo: false,
    writes: "éles lead kontakt-ítélet", guards: "—", stop: null, threads: "3", owner: "cit74042cf5",
    log: `${UJ}/kontakt/ketes-review/run.log`, maxSilentH: 2, status: "fut",
  },
  {
    id: "honlapcheck", station: "2", where: "dev-cron", schedule: "*/30 * * * *", entry: `${UJ}/honlapcheck/kor.sh`,
    chain: "hc-cand.sql (éles) → ingyenes_jel.py → free_site.mjs → brave_check.py → web_check.py (Startpage)", inRepo: false,
    writes: "éles lead.raw.ownSiteCheck", guards: ".kor.lock; LIM=500", stop: null, threads: "1", owner: "cit74042cf5",
    log: `${UJ}/honlapcheck/out/kor.log`, maxSilentH: 2, status: "fut",
  },
  {
    id: "contact-checked-push", station: "2", where: "dev-cron", schedule: "*/20 * * * *", entry: "scripts/contact-checked-push.mts --go",
    chain: "repó contact-checked-push.mts (ADR-0487): a kontakt-ellenőrzés jele a konzolba", inRepo: true,
    writes: "éles lead.contact_checked_at", guards: "—", stop: null, threads: "1", owner: "cit74042cf5",
    log: "~/.claude/contact-checked-push.log", maxSilentH: 1, status: "fut",
  },
  {
    id: "lanc", station: "4", where: "dev-cron", schedule: "*/5 * * * *", entry: `${UJ}/lanc.sh`,
    chain: "lanc.sh szakaszai saját zárral (≤ 1500 s): elo (telepkep + településkép-átvizsgálás (scripts/town-photo-audit.mts, 12-18: szálláshely / messzi hely a fájlcímben, koordináta nélküli tájkép ki, a terv újraválaszt), nevjav, replan.py, tried.py --release, forras-orzo.py, kontakt/jegyzek.sh, uj-lanc-javito/javito-atnezo.sh + javito-iro.sh) · fo (fo-terv.sh: write.py + claude -p → VPS zz-foterv.mts, köteg 8) · p2 (masodik-terv/plan2.mts → VPS zz-plan2.mts, köteg 40) · ck (egylepes-elo/kor.sh: claude -p → fill-live.mts → MEHET, köteg 15) · fo, p2 és ck előtt küldés-tartás szűrő (holdf → VPS scripts/chain-holds.mts, src/pipeline/sendHolds.ts: a lap és a küldés-kapu biztos tartásai — idegen/hivatali postafiók, közvetítő címe/száma, elutasító a számon, már ment vagy tulaj által megítélt iker, csak-településnév / távoli tű; a kontakt-igazolás NEM): a tartott lead gépidőt nem kap, nem kerül a tried-listára, a tartás megszűntével magától visszajön (kuldes-tartas.log)",
    inRepo: false, writes: "éles mock_artifact, outreach_dispatch (jóváhagyási lap), town_photo_set",
    guards: "keret: 5 órás < 80 %, heti < 90 %; MAX_BACKLOG=4000 országonként; nyitott piac (orszag.py open-sql); konzol-süti (suti.sh); telepkep nice 0 (12-17 koordinátor: a kép a szűk keresztmetszet, a CLIP nice 10-en 2,4× lassabb)",
    stop: `${UJ}/lanc-STOP`, threads: "fo · p2 · ck párhuzamosan", owner: "cit1d37b0be",
    log: `${UJ}/lanc.log`, maxSilentH: 1, status: "fut",
  },
  {
    id: "masodik-terv", station: "4", where: "dev-cron", schedule: "*/10 * * * *", entry: "/home/citoviso/rc-briefs/watch/masodik-terv.sh",
    chain: "masodik-terv.sh (régi 2. terv-sor)", inRepo: false, writes: "—", guards: "—", stop: null, threads: "1", owner: "cit1d37b0be",
    log: "/home/citoviso/rc-briefs/watch/masodik-terv.log", maxSilentH: 24 * 365, status: "csendes",
    note: "10-27 óta üres a bemenete (a lanc.sh p2 szakasza váltotta ki)",
  },
  {
    id: "sorba", station: "7", where: "dev-cron", schedule: "*/10 * * * *", entry: "/home/citoviso/rc-briefs/watch/sorba.sh",
    chain: "sorba.sh: kikuldesi-sor-<nap>.txt → éles sor (régi fájl-alapú sorba tétel)", inRepo: false, writes: "éles outreach_dispatch (queued)",
    guards: "éles memória < 800 MB → kihagy", stop: null, threads: "1", owner: "cit2fe66e73",
    log: "/home/citoviso/rc-briefs/watch/sorba.log", maxSilentH: 24 * 365, status: "csendes", note: "11-28 óta üres a bemenete",
  },
  {
    id: "pipemeter", station: "📊", where: "dev-cron", schedule: "3 * * * *", entry: "/home/citoviso/rc-briefs/watch/pipemeter.py",
    chain: "pipemeter.py --log (óránkénti tölcsér-pillanatkép)", inRepo: false, writes: "watch/pipemeter.jsonl", guards: "—", stop: null,
    threads: "1", owner: "cita715e15a", log: "/home/citoviso/rc-briefs/watch/pipemeter.jsonl", maxSilentH: 2, status: "fut",
  },
  {
    id: "terheles-naplo", station: "⚙", where: "dev-cron", schedule: "*/5 * * * *", entry: "load-5min.log",
    chain: "loadavg + MemAvailable ötpercenként (a kontaktlánc időzítéséhez)", inRepo: true, writes: `${UJ}/kontakt/out/load-5min.log`,
    guards: "—", stop: null, threads: "—", owner: "cit2fe66e73", log: `${UJ}/kontakt/out/load-5min.log`, maxSilentH: 1, status: "fut",
  },
  {
    id: "keret15", station: "⚙", where: "dev-cron", schedule: "*/10 * * * *", entry: "/home/citoviso/rc-briefs/watch/keret15.sh",
    chain: "keret-őr", inRepo: false, writes: "—", guards: "—", stop: "/home/citoviso/rc-briefs/watch/keret15-DONE", threads: "1",
    owner: "cit96bd8170", log: null, maxSilentH: 24 * 365, status: "halott", note: "11-05 óta a keret15-DONE megállítja (tulaj „Stop”); kiváltja: allas-or",
  },
  {
    id: "allas", station: "⚙", where: "dev-cron", schedule: "*/10 * * * *", entry: "/home/citoviso/rc-briefs/watch/allas.sh",
    chain: "stall-őr (álló csapat ébresztése)", inRepo: false, writes: "—", guards: "—", stop: "/home/citoviso/rc-briefs/watch/keret15-DONE",
    threads: "1", owner: "cit96bd8170", log: null, maxSilentH: 24 * 365, status: "halott", note: "11-05 óta a keret15-DONE megállítja; kiváltja: allas-or",
  },
  {
    id: "szivveres", station: "⚙", where: "dev-cron", schedule: "*/20 * * * *", entry: "/home/citoviso/rc-briefs/watch/szivveres.sh",
    chain: "koordinátor-szívverés", inRepo: false, writes: "—", guards: "—", stop: "/home/citoviso/rc-briefs/watch/keret15-DONE",
    threads: "1", owner: "cit96bd8170", log: null, maxSilentH: 24 * 365, status: "halott", note: "11-05 óta a keret15-DONE megállítja; kiváltja: allas-or",
  },
  {
    id: "allas-or", station: "⚙", where: "dev-cron", schedule: "*/30 * * * *", entry: "ops/lanc/allas-or.mts",
    chain: "állás-őr: scripts/futoszalag.mts --json élesen, csak olvasva → ops/lanc/allasOr.ts (lap 2 órája nem nő a cél alatt · állomás elakadt-száma két mérés óta vagy 2 óra alatt nő · a mérés kétszer bukik) → egy sor a koordinátor és az állomásgazda TÉTLEN tmux-paneljébe, a tulajnak soha; halott gazda helyett a koordinátor kapja. Utánpótlás-lánc (tulaj 12-10): az allasOr.SUPPLIERS elakadás-okai (nyitóképre vár → Nyitókép-utánpótlás, e-mail nélkül → E-mail nélküli kontakt), ha 2 óra alatt nem fogynak, az őr MAGA gondoskodik a gazdáról: nincs élő session → rc-new.sh a briefjéből a saját fájában; tétlen és elakadt (API-hiba / 1 órája áll) → felébreszti; ha 2 órával a beavatkozás után is nő → koordinátor", inRepo: true,
    writes: "~/.citoviso/allas-or.json, ~/rc-briefs/allas-or.log (élesen semmit)", guards: "csak tétlen panel (session-regiszter status), kulcsonként és címzettenként óránként egyszer", stop: null, threads: "1", owner: "citfbdcee94",
    log: "~/.claude/allas-or.log", maxSilentH: 1, status: "fut", note: "a halott keret15/allas/szivveres helyett (koordinátor 12-05)",
  },
  {
    id: "lemez-gc", station: "⚙", where: "dev-cron", schedule: "23 * * * *", entry: "ops/lanc/lemez-gc.mts",
    chain: "lemez-gc.mts: csak bizonyítottan újratölthető adat, kor szerint (szabad hely ≥ 15 GB: 2 nap · < 15 GB: 1 nap) — esetfoto: az átnéző lezárt esetének letöltött fotói + az ok-jel (fetch.py újratölti; az eredmény-JSON marad; a futó kör in.txt-beli leadje és a HDD-re költözött symlinkes eset nem) · jegyzek: kontakt jegyzék-oldal gyorsítótár a 7 napos lejárat után (szűkösnél 2 nap) · pixabay: API-gyorsítótár a 24 órás lejárat után · bongeszo: a lánc Chrome-profiljainak Cache/Code Cache/GPUCache-e, csak ha a profilt semmi nem használja (süti, belépés soha) · naplo: 200 MB (szűkösnél 50 MB) fölötti *.log → <log>.1.gz + az utolsó 5 MB helyben; < 5 GB takarítás után → ~/.citoviso/lemez-gc.json → az allas-or riasztja a koordinátort (allasOr.decideDisk)", inRepo: true,
    writes: "a dev gép ~/rc-briefs és ~/.cache alatti gyorsítótárai (törlés), ~/.citoviso/lemez-gc.json (élesen semmit)", guards: "flock; nice 15, ionice idle; a futó átnéző-kör leadjei kihagyva; használt böngészőprofil kihagyva; állapotfájl, eredmény, futás-mappa, felderítő-nyersanyag, munkafa, átirat soha", stop: "~/rc-briefs/uj-lanc/STOP-lemez-gc", threads: "1", owner: "citfbdcee94",
    log: "~/.claude/lemez-gc.log", maxSilentH: 2, status: "fut", note: "12-11: a / 100 %-on, három munkatárs állt; az átnéző esetfotói ~2 GB/nap",
  },
  {
    id: "production-heartbeat", station: "⚙", where: "dev-cron", schedule: "17 * * * *", entry: "/home/citoviso/rc-briefs/watch/production-heartbeat.sh",
    chain: "koordinátor-szívverés: óránként egy sor a Production-koordinátor TÉTLEN tmux-paneljébe (mérj, javítsd a legszűkebb pontot, a tulaj döntésére váró sessiont push-értesítésben tedd elé)", inRepo: false,
    writes: "~/rc-briefs/watch/production-heartbeat.log", guards: "csak tétlen panel, flock; cél-panel: ~/rc-briefs/watch/production-pane", stop: "/home/citoviso/rc-briefs/watch/production-heartbeat-STOP", threads: "1", owner: "citfbdcee94",
    log: "~/rc-briefs/watch/production-heartbeat.log", maxSilentH: 2, status: "fut", note: "tulaj 12-08: „ha nem írok, nem ébredsz fel és kussban maradsz”",
  },
  // ── éles VPS, systemd (deploy/systemd/) ───────────────────────────────────────────────
  {
    id: "citoviso-chain-supply", station: "4", where: "prod-timer", schedule: "*:0/5", entry: "scripts/chain-supply.mts tick",
    chain: "chain-supply.mts tick: terv-utánpótlás a láncnak", inRepo: true, writes: "éles mock_artifact / outreach_dispatch", guards: "Nice=15",
    stop: null, threads: "1", owner: "cit1d37b0be", log: null, maxSilentH: 1, status: "fut",
  },
  {
    id: "citoviso-nonopener-replan", station: "4", where: "prod-timer", schedule: "*:0/10", entry: "scripts/nonopener-replan.mts tick",
    chain: "nonopener-replan.mts tick → nonOpenerReplanStep: a tulaj-jóváhagyás nélküli / kivezetett sablonú tervű nem-nyitó lead két friss tervet kap (parallax + másik sablon, render-kapu) a jóváhagyó lap Nem-nyitó fülére; a levél csak a tulaj Mehet-je után megy (ADR-0596 folytatása)",
    inRepo: true, writes: "éles nonopener_replan / mock_artifact (Mehet-kor prospect)",
    guards: "CPUWeight=5, Nice=19; nem gyárt, ha a kapunak új munkája vár, a CPU ≥70% vagy kevés a memória; a tulajra váró sorok ≤ 2× az országos napi nem-nyitó keret",
    stop: "NONOPENER_REPLAN=off (.env)", threads: "1", owner: "cit004141af", log: null, maxSilentH: 1, status: "fut",
  },
  {
    id: "citoviso-outreach-maintain", station: "5", where: "prod-timer", schedule: "*:1/2", entry: "scripts/outreach-dispatch.mts maintain",
    chain: "outreach-dispatch.mts maintain: render-kapu, hős-mércék, lap-karbantartás; a render-kapu sora, a kimerült sorok újramérése és a frissítés a küldés biztos tartásait kihagyja (pipeline/sendHolds.ts, 12-09)", inRepo: true, writes: "éles outreach_dispatch / mock inputs",
    guards: "Nice=10", stop: null, threads: "1", owner: "cit1d37b0be", log: null, maxSilentH: 1, status: "fut",
  },
  {
    id: "citoviso-plan-shots", station: "7", where: "prod-timer", schedule: "*:4/10", entry: "scripts/plan-shots.mts tick",
    chain: "plan-shots.mts tick → outreach/planShots.fillPlanShots: a kiküldött (90 nap) és a sorban álló linkek minden tervének hiányzó nyitókép-pillanatképe a heroShot-úton (a lap terv-kártyáinak és a váltó gombjainak mintaképe; a sor elöl, majd a legfrissebb kiküldött); a bukott render 24 óráig nem próbálkozik újra ugyanarra a mock-fájlra (Production 12-14)",
    inRepo: true, writes: "éles sites/_outreach-shots (csak kép, DB-írás nincs)",
    guards: "CPUWeight=10, Nice=15; egyszerre egy Chromium (heroShot render-sorompó); futásonként 6 perc", stop: "PLAN_SHOTS=off (.env)", threads: "1",
    owner: "cit7476b273", log: null, maxSilentH: 1, status: "fut",
  },
  {
    id: "citoviso-outreach-dispatch", station: "7", where: "prod-timer", schedule: "*:0/2", entry: "scripts/outreach-dispatch.mts tick",
    chain: "outreach-dispatch.mts tick (ADR-0405): a sor kiküldése a napi keretig, hétköznap 8–17", inRepo: true,
    writes: "levél + éles outreach_dispatch", guards: "napi keret országonként; küldési ablak", stop: "app_setting outreach_auto", threads: "1",
    owner: "cit2fe66e73", log: null, maxSilentH: 1, status: "fut",
  },
  {
    id: "citoviso-contact-evidence", station: "2", where: "prod-timer", schedule: "*:7/20", entry: "scripts/contact-evidence-run.mts",
    chain: "contact-evidence-run.mts → contact-discover-run.mts (ADR-0539)", inRepo: true, writes: "éles lead.raw.contactEvidence(Tried)",
    guards: "Nice=10", stop: null, threads: "1", owner: "cit74042cf5", log: null, maxSilentH: 1, status: "fut",
  },
  {
    id: "citoviso-contact-search", station: "2", where: "prod-timer", schedule: "*:13/30", entry: "scripts/contact-search-run.mts",
    chain: "contact-search-run.mts: e-mail-keresés az éles IP-ről, napi plafonnal (ADR-0545)", inRepo: true, writes: "éles lead kontakt-mezők",
    guards: "Nice=10; napi plafon; 3 üres Google-oldal = stop", stop: null, threads: "1", owner: "cit97b73b2b", log: null, maxSilentH: 1, status: "fut",
  },
  {
    id: "citoviso-portal-search", station: "2", where: "prod-timer", schedule: "*-*-* *:05:00", entry: "scripts/portal-presence-search.mts",
    chain: "portal-presence-search.mts --go --engine google --limit 1000 --budget-min 50 (közös keresősor); a regiszteres országok e-mail nélküli 5. sora párhuzamosan a dev gép saját keresősorán (citoviso-fetch-relay /search, futásonként ≤ 40, koordinátor 12-16: külön IP = külön tiltás-keret), ugyanaz az ítélet és írás", inRepo: true,
    writes: "éles lead.raw.portalPresence", guards: "közös böngészős keresősor (adagolt)", stop: null, threads: "1", owner: "cit74042cf5",
    log: null, maxSilentH: 2, status: "fut",
  },
  {
    id: "citoviso-portal-page-read", station: "4", where: "prod-timer", schedule: "*-*-* *:35:00", entry: "scripts/portal-page-read.mts",
    chain: "portal-page-read.mts --go --limit 300 --budget-min 45: a lead saját Booking- / Airbnb-hirdetése → pontszám (raw.bookingRating / airbnbRating) + a szállás saját képei (raw.portalProfiles booking_com / airbnb, high sáv) + a vendégek véleménye szó szerint (raw.bookingReviews / airbnbReviews — a Booking kiemeltjei, az Airbnb az oldal saját vélemény-hívásából ugyanabban a látogatásban; a terven idézetként, ADR-0614 6.) igazolt azonosságnál (tétel-kulcs + név ≥ 0,8 + település; ADR-0610); a később jött képek a galéria-újratervvel kerülnek a tervbe (PAGE_PHOTOS_LATE_SQL, a tulaj Mehet-je marad)",
    inRepo: true, writes: "éles lead.raw.bookingRating / airbnbRating / portalProfiles",
    guards: "egy böngésző, sorosan, ≥ 5 s köz; bot-fal / 403 / 429 → a futás leáll; terhelés > 2×nproc vagy MemAvailable < 1500 MB → vár (nem áll le); Nice=19, CPUWeight=5",
    stop: "~/portal-page-read.STOP", threads: "1", owner: "cita10b26d8", log: null, maxSilentH: 2, status: "fut",
    note: "tulaj 12-14: élesre mehet, óránként (a megkeresés előtt a terv saját Booking/Airbnb-képet + pontszámot kap); a timert a koordinátor élesítése indítja",
  },
  {
    id: "citoviso-portal-booking-suggest", station: "4", where: "prod-timer", schedule: "*-*-* *:20:00", entry: "scripts/portal-booking-suggest.mts",
    chain: "portal-booking-suggest.mts --go --limit 120 --budget-min 12: regiszteres országban az e-mail nélküli, Booking-oldal nélküli lead neve (+ település) a Booking SAJÁT úti cél-kiegészítőjébe; a lead helyén álló szállás (≤ 0,3 km + név ≥ 0,5, vagy ≤ 2 km + név ≥ 0,8; két jelölt = kétes; src/scraper/bookingSuggest.ts) oldalát a Booking saját találati listája adja → raw.portalSuggest; a :35-ös portal-page-read olvassa (azonossági kapu), a kiírt licencszám köt a regiszterhez (koordinátor 12-16: keresőmotor nélkül)",
    inRepo: true, writes: "éles lead.raw.portalSuggest",
    guards: "egy böngésző, azonosított UA, sorosan, ≥ 4 s köz; bot-fal / 403 / 429 → a futás leáll; terhelés > 2×nproc vagy MemAvailable < 1500 MB → vár; Nice=19, CPUWeight=5",
    stop: "~/portal-booking-suggest.STOP", threads: "1", owner: "cit10b0f46a", log: null, maxSilentH: 2, status: "fut",
    note: "koordinátor 12-16 (a Brave-kulcs élesre NEM — fizetős kereső-API tilos): a Booking-adatlap keresőmotor nélkül; mérés dev 148 PT leaden",
  },
  {
    id: "citoviso-behavior-message", station: "7", where: "prod-timer", schedule: "*:0/10", entry: "scripts/behavior-message.mts",
    chain: "viselkedés-üzenet (ADR-0439)", inRepo: true, writes: "levél a visszatérőknek", guards: "főkapcsoló (11-18 óta KI)",
    stop: "app_setting", threads: "1", owner: "cite84a26a8", log: null, maxSilentH: 1, status: "fut",
  },
  {
    id: "citoviso-worker", station: "1", where: "prod-service", schedule: "folyamatos", entry: "src/worker/main.ts",
    chain: "dolgozó: a DB-feladatsor hosszú munkái (felderítés, scrape, mock-generálás, szöveg-újraírás)", inRepo: true,
    writes: "éles scrape_run, lead, mock_artifact", guards: "—", stop: null, threads: "1", owner: "cit09f1d8f0", log: null, maxSilentH: 24, status: "fut",
  },
  // ── kézi session-futások (cron nélkül) ────────────────────────────────────────────────
  {
    id: "kontakt-hr-a", station: "2", where: "dev-cron", schedule: "*/30 * * * *", entry: "ops/lanc/kontakt-hr-a/forras-run.sh",
    chain: "forras-run.sh → forras-igazolo.mts (gyors, --no-search: meglévő oldalak + TZ-jegyzék + kontakt-tz lapjai; majd keresés ≤10, a jóváhagyásra várók elöl) → csere.mts (CSERE_FILE lista, csak a lead telefonjával egy oldalon) → apply.mjs --only source|data; ítél: a landolt kapukód (findContactEvidence + httpFetcher)", inRepo: true,
    writes: "éles lead kontakt-mezők", guards: "flock; LOADMAX=70 (cron), MEMMIN 3072 MB; FAST_LIMIT 150, SEARCH_LIMIT 10; timeout 2400/1800; nice 10",
    stop: `${UJ}/kontakt-hr-a/STOP`, threads: "1", owner: "citd679e207", log: `${UJ}/kontakt-hr-a/out/run.log`, maxSilentH: 2, status: "fut",
    note: "SLICE=A (md5-partíció), COUNTRY=HR, a 271-es csere-lista; állapot (out/, kész-jelek, STOP) a repón kívül: ~/rc-briefs/uj-lanc/kontakt-hr-a",
  },
  {
    id: "kontakt-tz", station: "2", where: "dev-cron", schedule: "*/30 * * * *", entry: "ops/lanc/kontakt-tz/tz-run.sh",
    chain: "tz-run.sh → tz-prio.py → tz-crawl.mjs (háttér, nice 10; hostok: tz-hosts.mjs — minták, a többszavas név változatai, és a tz-osm.mjs OSM-ből vett TZ/önkormányzati webcímei) → tz-match.mts (a landolt kapu ítél; PROOF: op source, SUPPLY: op data tz:<url>) → kontakt/apply.mjs (adat: kontakt-tz/out, a repón kívül)", inRepo: true,
    writes: "éles lead kontakt-mezők", guards: "flock (szeletenként); LOADMAX 48, MEMMIN 3072 MB; crawl --par 8 --pages 1500",
    stop: `${UJ}/kontakt-tz/out/STOP`, threads: "1 (+ crawl 8 kérés)", owner: "cita974f8ee", log: `${UJ}/kontakt-tz/out/run.log`, maxSilentH: 2, status: "fut",
    note: "SLICE=B (md5-partíció); SUPPLY 12-06 17:15 óta újra BE (vak 35/0/0); 12-07 óta új cím élesen csak a SUPPLY_AREAS területein, a többi minta",
  },
  {
    id: "kontakt-tz-a", station: "2", where: "dev-cron", schedule: "*/30 * * * *", entry: "ops/lanc/kontakt-tz/tz-run.sh",
    chain: "tz-run.sh (SLICE=A) → tz-match.mts (a közös TZ-index, a bejárást a kontakt-tz indítja) → apply: op source + op data (e-mail nélküli HR-A lead címe tz:<url> forrással; visszaküldött cím precheck.replaceEmail)", inRepo: true,
    writes: "éles lead kontakt-mezők", guards: "flock (szeletenként, .run-A.lock); LOADMAX 48, MEMMIN 3072 MB; foglalás a HR-A nevén (SESSION=citd679e207)",
    stop: `${UJ}/kontakt-tz/out/STOP`, threads: "1", owner: "citd679e207", log: `${UJ}/kontakt-tz/out/run-A.log`, maxSilentH: 2, status: "fut",
    note: "SLICE=A (md5 < '8'); a HR-A kérésére a SUPPLY újranyitásával (12-06); a PASS a tz-run.sh alapértéke",
  },
  {
    id: "kontakt-ft", station: "2", where: "dev-cron", schedule: "17 */2 * * *", entry: "ops/lanc/kontakt-ft/ft-run.sh",
    chain: "ft-run.sh → ft-match.mts (országos szállásjegyzék: falusiturizmus.eu lista + adatlapok, 7 napos gyorsítótár; e-mail nélküli, TARTVA-sorú lead: a slug jellemző szavai pontosan a név jellemző szavai (típus- és településszó nélkül) + a lap megnevezi a települést; a landolt kapu ítél, pontosan egy igazolt cím, amit más lead nem visel → op data falusiturizmus:<adatlap>) → kontakt/apply.mjs --only data (adat: kontakt-ft/out, a repón kívül)", inRepo: true,
    writes: "éles lead kontakt-mezők (csak üres e-mail)", guards: "flock; LOADMAX 60, MEMMIN 3072 MB; nice 19, timeout 3000; egy lead 7 naponként",
    stop: `${UJ}/kontakt-ft/out/STOP`, threads: "1", owner: "cit97b73b2b", log: `${UJ}/kontakt-ft/out/run.log`, maxSilentH: 4, status: "fut",
    note: "12-07: vak 36 jelölt → 25 igazolt, 0 rossz; 12-08 pontos szóegyezéssel 28 jelölt → 24 igazolt, 0 rossz, ebből 12 cím már más leadnél (ikersor) → 12 írás; --go: címzett-koordinátor 12-07",
  },
  {
    id: "kontakt-reg", station: "2", where: "dev-cron", schedule: "29 */2 * * *", entry: "ops/lanc/kontakt-reg/reg-run.sh",
    chain: "reg-run.sh → reg-pages.mts (12-18: a lead saját Booking-oldala ezen a gépen olvasva, az éles olvasó azonosság-kapujával, DB-írás nélkül, ≤40 oldal/kör → kontakt-reg/out/pages) → reg-match.mts (az ország szállás-regisztere, src/scraper/lodgingRegister.ts — PT: RNAL nyílt CSV + adatlap, ≤1 kérés/mp, 30 napos gyorsítótár, 403/429 → 1 órás fék; e-mail nélküli lead: kötés ELŐSZÖR a saját, azonosság-ellenőrzött hirdetésén kiírt regiszter-azonosítóval (raw.registerIds, a portal-page-read írja, vagy a reg-pages olvasta: Booking „License number: 12345/AL”), tartalékként a név pontos tartalomszavai ≤1,5 km (a regiszter oldalán a helységnév nélkül is; a lead oldalán a település szava soha), vagy a teljes név ≤0,3 km (12-18); bizonyítás: azonosító + település, név + település vagy telefon; cég-gazda (NIPC 5/6/9) KEZELŐ-jelölés, nem írjuk; több gazda egy névre = kétes; a landolt kapu ítél („register”), pontosan egy igazolt cím, amit más lead nem visel → op data <regiszter>:<adatlap>) → kontakt/apply.mjs --only data (adat: kontakt-reg/out, a repón kívül)", inRepo: true,
    writes: "éles lead kontakt-mezők (csak üres e-mail) az apply.mjs-en át (konzol POST /lead/:id/data); a többi lead TARTVA (tartva.jsonl)", guards: "flock; LOADMAX 60, MEMMIN 3072 MB; nice 19, timeout 3000; egy lead 7 naponként; regiszter-fék (forras-egeszseg src rnal)",
    stop: `${UJ}/kontakt-reg/out/STOP`, threads: "1", owner: "cit10b0f46a", log: `${UJ}/kontakt-reg/out/run.log`, maxSilentH: 4, status: "fut",
    note: "12-16 PT alap: Maps-indulás mérés (m2, 111 honlap nélküli PT hely) — a számok a jelentésben; élesítés a koordinátoron át (CIT_DB nélkül az éles DB-t olvassa, az apply élesre ír)",
  },
  {
    id: "kontakt-stamp", station: "2", where: "dev-cron", schedule: "41 * * * *", entry: "ops/lanc/kontakt-stamp/stamp-run.sh",
    chain: "stamp-run.sh → stamp.mts (az e-mail nélküli, TARTVA-sorú leadek közül, amit a Google-pool (email-google-done.txt) vagy a tömeges kereső (tomeges-done.txt, done.txt) már nézett, és annak a keresőnek a nyoma még nincs rajta → op searched) → kontakt/apply.mjs --only searched (konzol POST /lead/:id/contact-search-tried → raw.contactSearchTried; a futószalag ebből választja szét a „egyik kereső sem nézte” és a „kimerült” sorokat) (adat: kontakt-stamp/out, a repón kívül)", inRepo: true,
    writes: "éles lead raw.contactSearchTried (csak nyom, cím nem)", guards: "flock; nice 15, timeout 600; egy forrás egy leadre egyszer",
    stop: `${UJ}/kontakt-stamp/out/STOP`, threads: "1", owner: "cit97b73b2b", log: `${UJ}/kontakt-stamp/out/run.log`, maxSilentH: 2, status: "fut",
    note: "12-10: a mérő addig csak a contact-discover-run nyomát látta, így az 1882 várakozóból 1880-at, amit a Google már nézett, „24 órája nem keresett”-nek mutatott, és az állás-őr kétóránként újraindította az állomást",
  },
  {
    id: "zart", station: "7", where: "dev-cron", schedule: "47 */2 * * *", entry: "ops/lanc/zart/zart-run.sh",
    chain: "zart-run.sh → zart-check.mts (a tulaj lapja + a kiküldési sor a Google Maps-en, név + település, hl=hu; a lead helye = a jellemző névszavak a címben + ≤ 2 km a lead tűjétől; „Végleg bezárt” → op disqualify; „Ideiglenesen bezárt” csak jelentés, idény-zárás) → kontakt/apply.mjs --only disqualify (konzol POST /lead/:id/disqualify; a várakozó sorok lezárva „kizárva — …”) (adat: zart/out, a repón kívül)", inRepo: true,
    writes: "éles lead életciklus (disqualified) + a várakozó outreach_dispatch sor lezárva", guards: "flock; LOADMAX 60, MEMMIN 3072 MB; nice 19, timeout 3000; ≤ 40 hely futásonként, 4 mp szünet; 3 elutasított oldal egymás után = stop; egy lead 30 naponként",
    stop: `${UJ}/zart/out/STOP`, threads: "1", owner: "cit97b73b2b", log: `${UJ}/zart/out/run.log`, maxSilentH: 4, status: "fut",
    note: "12-08: a terv-oldal kérdőívén 15 „egyéb” válaszból 4 megszűnt szállás; Maps-próba: ebből 1 „Végleg bezárt” (a másik 3 a Maps-en nyitva); száraz kör 12-08: 400 lap/sor-jelöltből 4 végleg bezárt (mind tűegyezéses), vak 40 (HU+HR): 0 téves kizárás, 8 eldöntetlen; --go: Production-koordinátor 12-08",
  },
  // ── dev-szolgáltatások (systemd --user a dev gépen, egységfájl: ops/lanc/<mappa>/<id>.service) ─────
  {
    id: "citoviso-fetch-relay", station: "2", where: "dev-service", schedule: "folyamatos", entry: "ops/lanc/fetch-relay/server.mts",
    chain: "server.mts (127.0.0.1:4791, csak GET, nyilvános cím, hoszt- és napi plafon) ← citoviso-fetch-relay-tunnel (fordított SSH-alagút: éles 127.0.0.1:4791) ← az éles kontakt-kapu httpFetchere CSAK 403/429 után (src/scraper/fetchRelay.ts); + GET /search (koordinátor 12-16): a dev gép SAJÁT böngészős keresősora (webSearchBrowser.ts, a szünet / visszalépés a dev DB-ben = a dev IP saját tiltás-kerete) az éles portál-keresés regiszteres 5. sorának",
    inRepo: true, writes: "semmit (csak olvas; a szöveget az éles kapu ítéli)",
    guards: "nice 10, MemoryMax 2G (a /search Chromiumot futtat); 4 olvasás egyszerre, keresés egyszerre 1; hosztonként 40/nap, összesen 3000/nap, keresés 400/nap; 2 MB; titok a fejlécben",
    stop: `${UJ}/STOP-fetch-relay`, threads: "4 olvasás", owner: "citd23bfeb2", log: "~/.citoviso/fetch-relay.log", maxSilentH: 1, status: "fut",
    note: "életjel: 10 percenként „alive” sor, csak ha élesről az alagút válaszol; kiesésnél a kapu régi viselkedése marad",
  },
  {
    id: "eg-forras", station: "2", where: "manual", schedule: "kézi", entry: `${UJ}/kontakt/eg-forras.mts`,
    chain: "eg-forras.mts (timeout 1500)", inRepo: false, writes: "éles lead kontakt-forrás", guards: "timeout 1500",
    stop: null, threads: "1", owner: "citd23bfeb2", log: null, maxSilentH: 24, status: "kézi",
  },
  {
    id: "kontakt-ceg", station: "2", where: "manual", schedule: "kézi", entry: "ops/lanc/kontakt-ceg/ceg-run.sh",
    chain: "ceg-run.sh → ceg-match.mts (üzleti adatlap, src/scraper/businessRecord.ts: az Airbnb-hirdetés EU-DSA „üzleti házigazda” blokkja — a lead tűje körüli térképes keresés, csak a „Business host” kártyák ≤0,6 km, legközelebbi elöl, ≤8 olvasás — és az ország cégjegyzéke (GR: ΓΕΜΗ autocomplete + company/details JSON); országonként a szótár businessRecordSources-a; sima HTTP, token és belépés nélkül, Airbnb ≥6 s, GEMI ≥3 s, 30 napos HDD-gyorsítótár, 403/429 → 1 órás fék; e-mail nélküli no_site lead: bizonyítás a lead telefonja VAGY a név pontos jellemző szavai + település a cím-mezőben; csak a gazda SAJÁT postafiókja (ingyenes szolgáltató vagy a vállalkozást/szállást megnevező domain), a kezelő-postafiók jelölve; a landolt kapu ítél („register”, ②a szerkezeti olvasás), egy cím egy lead, egy vállalkozás több szállása → egy megkeresés (TARTVA)) → kontakt/apply.mjs --only data (adat: kontakt-ceg/out, a repón kívül)", inRepo: true,
    writes: "éles lead kontakt-mezők (csak üres e-mail) az apply.mjs-en át, APPLY_GO=1 mellett; a többi lead TARTVA (tartva.jsonl)", guards: "flock; LOADMAX 60, MEMMIN 3072 MB; nice 19, timeout 6000; CEG_LIMIT 25 lead/ország/futás; egy lead 14 naponként; forrás-fék (forras-egeszseg src airbnb_business / gemi)",
    stop: `${UJ}/kontakt-ceg/out/STOP`, threads: "1", owner: "cit786c2242", log: `${UJ}/kontakt-ceg/out/run.log`, maxSilentH: 24, status: "kézi",
    note: "12-16 GR források (C): kód + vak mérés; cron-sor és élesítés a koordinátor döntése (a GR a dev-láncon szünetel: orszag-szunetel.txt)",
  },
];

/** deploy/systemd timers that are NOT part of the production line (the gate makes every new timer choose a side). */
export const NOT_PIPELINE_TIMERS: readonly string[] = [
  "citoviso-backup", "citoviso-backup-dev", "citoviso-billing", "citoviso-booking-maintenance", "citoviso-domain-renewal", "citoviso-domain-resume",
  "citoviso-events-pending", "citoviso-events", "citoviso-gate-hourly", "citoviso-google-cost-report", "citoviso-maps-website", "citoviso-messenger-watch",
  "citoviso-mms-relay", "citoviso-multilang-resume", "citoviso-offer-followup", "citoviso-pair-repair", "citoviso-rank-check",
  "citoviso-replies-email", "citoviso-replies-sms", "citoviso-search-console", "citoviso-sms-relay", "citoviso-tenant-tls",
  "citoviso-traffic-mail",
];

export const SOURCES: readonly SourceDef[] = [
  {
    id: "maps-bejaras", station: "1", label: "Google Maps bejárás (Magellan, API nélkül)", measure: { kind: "scraper", key: "magellan" }, maxAgeH: 24,
    countries: { HU: { areas: "lexicon", live: true }, HR: { areas: "lexicon", live: true, note: "12-05: 21 megyéből 5 járt (13, 15, 17, 19, 18 indult)" },
      GR: { areas: "lexicon", live: true, note: "12-14 GR piac élesítve (38acd7f40, 10:03); az első sáv (Kréta, GR-M) 10:36-tól jár — futoszalag.mts 11:16: GR-M lefutott, 13 régió, Kréta elöl (M L F J B K…)" }, PT: { areas: "lexicon", live: true, note: "12-17 + REGISZTER-MENET (osszes.sh reg_area → ops/lanc/kontakt-reg/reg-places.mts → maps_crawl --cards → elesit): a bejárás nem listázta, magánszemély-gazdás, e-mailes kis regiszter-szállás Maps-helye a sor saját koordinátáján; dev PT-06 vak: 30 keresés → 9 hely → 8 no_site lead → 5 gazda-e-maillel; élesen KI, amíg a koordinátor REG=on-t nem ad (orzo.sh) · 12-16 22:32 PT élesen indult; a PT-sáv 23:00-kor indult (orzo.sh), a terület-sorrend a regiszterből mérve (Beja → Leiria → Braga …)" } },
    runBy: ["felderites-orzo", "citoviso-worker"],
  },
  {
    id: "osm", station: "1", label: "OpenStreetMap (Overpass)", measure: { kind: "scraper", key: "osm", scoutLinkHost: "www.openstreetmap.org" }, maxAgeH: 24 * 30,
    countries: {
      HU: { areas: "lexicon", live: true, note: "12-05 óta a lánc OSM-menete: minden bejárt megye (HE, JN, NO is), 30 naponta újra; előtte egyetlen futás 10-08" },
      HR: { areas: "lexicon", live: true, note: "12-05 óta a lánc OSM-menete: minden bejárt terület (a bejárás után), 30 naponta újra" },
      GR: { areas: "lexicon", live: true, note: "12-14 GR piac élesítve; az első OSM-menet (Kréta, GR-M) 11:06-kor élesen lefutott — futoszalag.mts 11:16: 146 GR lead, 20 e-maillel" }, PT: { areas: "lexicon", live: true, note: "12-16 22:32 PT élesen indult; az OSM-sáv (SHARD=osm) 23:00-kor indult" },
    },
    runBy: ["felderites-orzo"],
  },
  {
    id: "google-places", station: "1", label: "Google Places API (fizetős)", measure: { kind: "scraper", key: "google_places" }, maxAgeH: 24 * 365,
    countries: { HU: { areas: ["balaton-kelet", "keszthely-es-kornyeke", "szekesfehervar"], live: false, note: "2026-10 óta nem fut; a szalag része-e: tisztázandó" } },
    runBy: [],
  },
  {
    id: "maps-galeria", station: "3", label: "Maps-galéria (bejelentkezett fiókok)", measure: { kind: "gallery" }, maxAgeH: 24,
    countries: { HU: { areas: "country", live: true }, HR: { areas: "country", live: true }, GR: { areas: "country", live: false, note: "12-13 GR alap: szótár + ország-sor kész, a piac nincs elindítva — élesítés a koordinátoron át" }, PT: { areas: "country", live: true, note: "12-17 koordinátor: BE (új piac-elsőbbség, a GR mintájára); 6 óra alatt 43 PT lead olvasva: 18 kép (átlag 14,4 kép), 24 csak partner-fotó; a 18-ból 14 a láncban" } }, runBy: ["galeria"],
  },
  {
    id: "google-email", station: "2", label: "Google e-mail-kereső", measure: { kind: "forras", key: "google-email" }, maxAgeH: 24,
    countries: { HU: { areas: "country", live: true }, HR: { areas: "country", live: false, note: "HR-re nem fut" }, GR: { areas: "country", live: false, note: "12-13 GR alap: szótár + ország-sor kész, a piac nincs elindítva — élesítés a koordinátoron át; a GR szótár contactSearchEngines = google (12-13 mérve: Startpage felfüggesztve, Qwant 403, Yandex captcha, Mojeek 403, DDG blokk)" }, PT: { areas: "country", live: false, note: "12-16 PT alap: szótár + ország-sor kész, a piac nincs elindítva — dev-próba a láncon, élesítés a koordinátoron át" } }, runBy: ["eg-pool"],
  },
  {
    id: "bing", station: "2", label: "Bing", measure: { kind: "forras", key: "bing" }, maxAgeH: 24,
    countries: { HU: { areas: "country", live: true }, GR: { areas: "country", live: false, note: "12-13 GR: a kontakt-keresés a Startpage (szótár); a Bing 12-13-án minden országra captchát adott" }, PT: { areas: "country", live: false, note: "12-16 PT alap: szótár + ország-sor kész, a piac nincs elindítva — dev-próba a láncon, élesítés a koordinátoron át" } }, runBy: ["kontakt-tomeges", "kontakt-futtato"],
  },
  {
    id: "brave", station: "2", label: "Brave", measure: { kind: "forras", key: "brave" }, maxAgeH: 24,
    countries: { HU: { areas: "country", live: true }, HR: { areas: "country", live: true }, GR: { areas: "country", live: false, note: "12-13 GR alap: szótár + ország-sor kész, a piac nincs elindítva — élesítés a koordinátoron át; 12-13 2. próba óta a GR kontakt-keresés a Startpage (szótár), a Brave itt nem fut" }, PT: { areas: "country", live: false, note: "12-16 PT alap: szótár + ország-sor kész, a piac nincs elindítva — dev-próba a láncon, élesítés a koordinátoron át" } }, runBy: ["kontakt-tomeges", "kontakt-futtato", "honlapcheck"],
  },
  {
    id: "brave-html", station: "2", label: "Brave (HTML)", measure: { kind: "forras", key: "brave-html" }, maxAgeH: 24,
    countries: { HU: { areas: "country", live: true, note: "11-30 óta blokkolva (forras-allapot.json)" } }, runBy: ["kontakt-tomeges"],
  },
  {
    id: "startpage", station: "2", label: "Startpage", measure: { kind: "forras", key: "startpage" }, maxAgeH: 24,
    countries: { HR: { areas: "country", live: true }, GR: { areas: "country", live: true, note: "12-14 élesítve (koordinátor; GR piac 10:03 óta nyitott): a GR szótár kontakt-motorja a kontakt-tomeges és a kontakt-futtato láncban, a honlap nélküli GR lead elöl (valaszt.mjs új-piac-elöl + országonkénti forgás); a dev box minden Startpage-kérése EGY közös zárral és kihátrálással (kereso.mjs, .kereso/startpage.json). Vak mérés 12-14 (61 honlap nélküli GR, 7 új régió, a landolt kapu ítél — ops/lanc/kontakt-gr/gr-kontakt-judge.mts): 7 jó · 11 gyenge · 0 rossz · 32 nincs · 11 keresetlen (közös kihátrálás); a jók a szállás saját Facebook-oldaláról / saját lapjáról. A Google Hotels-ajánló linkje (vio.com, bluepillow, freecancellations) nem a szállás honlapja (szótár: skip/aggregátor/e-mail-tiltás)" }, PT: { areas: "country", live: false, note: "12-16 PT alap: szótár + ország-sor kész, a piac nincs elindítva — dev-próba a láncon, élesítés a koordinátoron át" } }, runBy: ["kontakt-tomeges", "kontakt-futtato", "honlapcheck"],
  },
  {
    id: "yandex", station: "2", label: "Yandex", measure: { kind: "forras", key: "yandex" }, maxAgeH: 24,
    countries: { HR: { areas: "country", live: true } }, runBy: ["kontakt-tomeges"],
  },
  {
    id: "qwant", station: "2", label: "Qwant", measure: { kind: "forras", key: "qwant" }, maxAgeH: 24,
    countries: { HR: { areas: "country", live: true, note: "11-30 óta blokkolva" } }, runBy: ["kontakt-tomeges"],
  },
  {
    id: "apartmanija", station: "2", label: "apartmanija.hr település-index", measure: { kind: "forras", key: "town-index:apartmanija.hr" }, maxAgeH: 24,
    countries: { HR: { areas: "country", live: true } }, runBy: ["kontakt-tomeges"],
  },
  {
    id: "hovamenjek", station: "2", label: "hovamenjek.hu", measure: { kind: "forras", key: "hovamenjek" }, maxAgeH: 24 * 7,
    countries: { HU: { areas: "country", live: true } }, runBy: ["kontakt-tomeges"],
  },
  {
    id: "tz-jegyzek", station: "2", label: "HR turisztikai egyesületek (TZ) szállásjegyzékei", measure: { kind: "forras", key: "tz" }, maxAgeH: 24 * 7,
    countries: { HR: { areas: ["terulet-hr-08", "terulet-hr-09", "terulet-hr-13", "terulet-hr-15", "terulet-hr-17", "terulet-hr-18", "terulet-hr-19"], live: true, note: "12-07: a tengerparti megyék jegyzékei (hostok: tz-hosts.mjs); új cím élesen csak a vak mintán átment területen (tz-run.sh SUPPLY_AREAS: 17, 19), a többi out/minta.jsonl-be gyűl (≥20 vak, 0 rossz); 08/09/18 HR-B, 13/15 HR-A" } },
    runBy: ["kontakt-tz", "kontakt-tz-a"],
  },
  {
    id: "falusiturizmus", station: "2", label: "falusiturizmus.eu szállásjegyzék (FATOSZ)", measure: { kind: "forras", key: "ft" }, maxAgeH: 24 * 7,
    countries: { HU: { areas: "country", live: true, note: "12-07: ~870 adatlap címmel és telefonnal; vak 25/0 (igazolt/rossz)" } },
    runBy: ["kontakt-ft"],
  },
  {
    id: "szallas-regiszter", station: "2", label: "Ország szállás-regisztere (PT: RNAL, Turismo de Portugal)", measure: { kind: "forras", key: "rnal" }, maxAgeH: 24 * 7,
    countries: { PT: { areas: "country", live: true, note: "12-16 22:32 PT élesen indult (0 keret); a nyílt CSV csak a kontinens (111 736 sor; Madeira/Azori adatlapja él, de a CSV-ben nincs — a hirdetésen kiírt AL-szám ott is köt)" } },
    runBy: ["kontakt-reg"],
  },
  {
    id: "uzleti-adatlap", station: "2", label: "Üzleti adatlap (Airbnb EU-DSA cégadat + ország-cégjegyzék, GR: ΓΕΜΗ)", measure: { kind: "forras", key: "airbnb_business" }, maxAgeH: 24 * 7,
    countries: { GR: { areas: "country", live: false, note: "12-16 GR források (C): szótár businessRecordSources = airbnb_business, gemi; kézi futás, élesítés a koordinátoron át (GR a dev-láncon szünetel)" } },
    runBy: ["kontakt-ceg"],
  },
  {
    id: "portal-oldal", station: "4", label: "Booking / Airbnb hirdetés-oldal (pontszám + saját képek + vendég-vélemények)", measure: { kind: "timer", unit: "citoviso-portal-page-read" }, maxAgeH: 2,
    countries: {
      HU: { areas: "country", live: true, note: "tulaj 12-14: élesre mehet, óránként" },
      HR: { areas: "country", live: true, note: "tulaj 12-14: élesre mehet, óránként" },
      GR: { areas: "country", live: false, note: "12-14: a GR leadeknek még nincs tárolt Booking-URL-je (a sitemap-egyeztetés HU/HR)" }, PT: { areas: "country", live: true, note: "12-16 22:32 PT élesen indult; az oldal forrása: vendég-keresés találata (searchBookingUrl) + a Booking saját név-kiegészítője (citoviso-portal-booking-suggest)" },
    },
    runBy: ["citoviso-portal-page-read"],
  },
  {
    id: "portal-jelenlet", station: "2", label: "Portál-jelenlét (Google, közös keresősor)", measure: { kind: "timer", unit: "citoviso-portal-search" }, maxAgeH: 2,
    countries: { HU: { areas: "country", live: true }, HR: { areas: "country", live: true }, GR: { areas: "country", live: true, note: "12-14 GR piac élesítve — futoszalag.mts 11:16: a GR sor élesen fut (10:05)" }, PT: { areas: "country", live: true, note: "12-16 22:32 PT élesen indult; az e-mail nélküli PT lead az 5. sorban (regiszteres ország); a böngészős keresősor tiltás után szünetel — a Booking-oldalt a név-kiegészítő keresőmotor nélkül is hozza" } }, runBy: ["citoviso-portal-search"],
  },
];

/** The area ids of one country's first-level subdivisions as the scraper names them (src/scraper/regions.ts). */
export function lexiconAreaId(cc: string, code: string): string {
  return cc.toUpperCase() === "HU" ? `megye-${code.toLowerCase()}` : `terulet-${cc.toLowerCase()}-${code.toLowerCase()}`;
}
