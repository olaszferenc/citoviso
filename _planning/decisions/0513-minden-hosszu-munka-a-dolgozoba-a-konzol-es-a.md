## ADR-0513 — Minden hosszú munka a dolgozóba: a konzol és a public szerver csak rövid kérést szolgál ki

- **Dátum:** 2026-11-28
- **Státusz:** elfogadva — tulaj IGEN (11-28, a koordinátor `citd231e4fd` briefje: `~/rc-briefs/minden-hosszu-munka-dolgozoba-20261128.md`). Folytatja az ADR-0497-et (felderítés / scrape a dolgozóban).
- **Forrás:** tulaj (a brief); mérés: `scripts/work-restart-probe.mts`; őr: `scripts/long-work-check.mts`
- **Érinti:** `src/worker/kinds.ts` (új, registry), `src/worker/jobs/{generate,recopy,common,probeFake}.ts` (új), `src/worker/{main,queue,resume}.ts`, `src/worker/staggeredBatch.ts` (a `src/console/`-ból áthelyezve), `src/console/server.ts`, `src/console/views.ts`, `src/generator/{generateEngine,recopy}.ts`, `src/db/schema.ts`, `migrations/0164_work_job_kinds.sql`, `scripts/deploy-prod.sh` (GATE 4), `deploy/systemd/citoviso-worker.service`, őrök: `scripts/long-work-check.mts` (új), `scripts/{batch-stagger,ai-daily-cap,work-queue}-check.mts`

### A baj
A konzol folyamatában futott a mock-generálás (`startGenerateRun`: elengedett promise, állapota két `Map`-ben) és a szöveg-újraírás (`void recopyArtifact(…)`). Minden konzol-restart — minden deploy — megölte a futást **és** elfelejtette: a kurátor se mockot, se okot nem látott. A recopy ráadásul a mock fájlját írta felül előbb, és a DB-sort egy AI-hívással (tényhűség-kapu) később: egy restart a kettő között az új szöveget a régi recept és ítéletek alatt hagyta a lapon (elcsúszott fájl).

### A döntés
1. **Szabály:** a konzol (`src/console/**`) és a public szerver (`src/server/**`) csak rövid kérést szolgál ki. Ami pár másodpercnél tovább tart, az **bejegyzett feladat-fajta** a `work_job` sorban, és a dolgozó (`citoviso-worker`) végzi, saját gyerekfolyamatban.
2. **Registry** (`src/worker/kinds.ts`): minden fajta deklarálja az **egységet** (a legkisebb folytatható lépés), az **idempotencia-kulcsot** (ugyanaz a munka kétszer = egy élő job), a **folytatás módját**, a **mellékhatásokat** (fájl / DB / külső küldés) és hogy azok ismételhetők-e, okkal. Fajták ma: `scrape`, `scout` (ADR-0497), `generate`, `recopy`.
3. **Sávok:** a dolgozó sávonként egy jobot futtat; a `scrape` sáv (felderítés, scrape) és a `mock` sáv (generálás, recopy) egymás mellett megy — egy kétórás scrape nem tart vissza egy kétperces mockot.
4. **Mock-generálás** (`generate`): egység = egy sablon. Az artefaktum-azonosító a jobból és a sablonból **származik** (`unitArtifactId`): a kész sablont (van sora) a folytatás kihagyja, a félbemaradt ugyanarra az azonosítóra és fájlra renderel újra — második mock és sor nélküli fájl nem keletkezhet. A bukott sablon ítélet, nem ismétlődik. A deploy-jelzőre a még el nem indult sablon vár (exit 75), a futók befejeződnek. A konzol a `work_job.progress`-ből mutatja: **sorban vár / fut (szakasz, kész/összes) / kész (idővel, linkkel) / bukott (okkal)**. A gomb azonnal visszajelez; az elutasítás (napi plafon, rossz sablon-választás) a lap tetején, a kérésben.
5. **Szöveg-újraírás** (`recopy`): a fájl és a DB **együtt** vált — ideiglenes fájl → EGY `UPDATE` (az új inputok + a lap hash-e, `recopyHtmlSha`, + a job bélyege, `recopyJob`) → `rename`. A folytatott job előbb befejezi a félbemaradt írást (a hash egyezik → rename; különben az ideiglenes fájl eldobva), a saját bélyegét felismeri (kész, nem ír át kétszer).
6. **Modemes MMS+SMS:** a konzolból indított pár sor-módban (`MMS_PROVIDER=queue`) csak az `mms_outbox`-ba ír (a relay küld); más módban a claim (`mms_sent_at`) a küldés előtt áll, restart nem küld kétszer, a megszakadt SMS-felet a `pairRepair` fejezi be. Átrakni nem kellett; az őr ezt az alakot tartja.
7. **Kivételek** (ALLOW, okkal, az őrben): rövid, idempotens háttér-hívások — hero-kép (2–6 s, fájl-cache), jóváhagyási kép, nyelvi csomag (advisory lock), riasztás-küldés, a domain-beszerzés indító rúgása (perzisztált állapotgép + folytató időzítő, ADR-0071), a fő fa frissesség-jelzője (`git`, 5 s, csak olvas).
8. **GATE 4** minden fajtára: a restart után a dolgozó él, az új kódon fut, és **egyetlen** fajtájú megszakadt job sem vár átvételre (`work_job.status='interrupted'` a jelzés óta = 0), a feladott job piros; tájékoztatásul fajtánként kiírja, mit visz át.

### Igazolás (dev, 2026-11-28, `scripts/work-restart-probe.mts`, a próba saját dolgozójával, AI nélküli helyettes motorral)
- **generate** (4 sablon): kill -9 egy kész + három futó egységnél → az új dolgozó a kész egységet kihagyta, 4/4 mock, 0 fájl nélküli sor, 0 sor nélküli fájl · deploy-jelző a vezető sablon közben → 1 kész, 3 várt, exit 75; az „új kód” befejezte: 4/4 · konzol-restart: a job érintetlen, 4/4.
- **recopy:** kill -9 a DB-commit és a rename között → a folytatás befejezte a rename-et: 1 átírás a lapon = 1 a sorban, a hash egyezik, ideiglenes fájl nem maradt · deploy-jelző → a job befejeződött, a dolgozó átállt, ugyanez.
- **Visszarontás** (`--legacy`, a régi viselkedés): generate kill -9 → **5 mock 4 sablonra** (duplikátum) · recopy kill -9 → **2 átírás a lapon, 1 a sorban** (elcsúszott fájl). Mindkettő piros.
- Őr: `scripts/long-work-check.mts` (①–⑧) zöld; `--self-test` a régi forráson (c3f6cafc: `startGenerateRun`, `void recopyArtifact`, a fájlt előbb író recopy) és szintetikus rossz mintákon minden állításra piros.

### Visszafordíthatóság
🔄 — a konzol két útja egy-egy sorba tételre cserélődött; a dolgozó leállítható, a sor megmarad. A migráció csak bővít (szélesebb CHECK, egy nullázható oszlop, két index).

### Ismert maradék
- A kézi szöveg-mentés (`/artifact/:id/copy`, ADR-0323) szándékosan szinkron (az őrök a mentés ELŐTT ítélnek): kérésben fut, nem háttérben; ha hosszúnak bizonyul, a következő fajta.
- Az első éles deploy pillanatában a régi konzolban futó generálás még a régi módon vész el (memóriában élt, nincs nyoma) — utána nem.
