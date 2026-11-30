## ADR-0525 — Csak a kézbesült megkeresés számít kiküldöttnek (riport, tölcsér, irányítópult, keret, kísérlet)

**Dátum:** 2026-11-30 · **Kérte:** a tulaj („csak az minősüljön valós megkeresésnek, ahol nem tudunk arról, hogy nem kapta meg … ha visszapattan … a Websupport levélszűrője spamnek minősít, akkor az ne kalkulálódjon bele”; korábban: „Ne vegyük már kiküldöttnek a kézbesítetlen feneket!”)

**Szabály.** Egy megkeresés akkor számít kiküldöttnek, ha elküldtük, ÉS nem tudunk róla kézbesítési hibát (kemény visszapattanás, a küldő szolgáltató spam-elutasítása 554 5.7.1, bármely 5.x.x DSN). A nem kézbesült levél külön sorban látszhat („Nem kézbesült”), de semmilyen arány nevezőjében nincs benne.

**Egy definíció, egy helyen:** `src/outreach/delivered.ts` (TS-predikátumok + SQL-töredékek). Erre áll minden számláló:
- konzol-riport és minden panelje (tölcsér, konverziós fa, nyitási csatornák, kohorszok, mock-riport) — `loadProspectFacts`;
- irányítópult „Megkeresések” csempe (időszakos és összesítő; új sor: „Nem kézbesült (nem számít bele)”), a lead-állomány „kiküldött” oszlopa;
- az ország-hub indulási lépése (`marketLaunchStatus`), a kiküldési sor állapot-számai (`dispatchStatus`: a nem kézbesült 'sent' sor „undelivered”);
- a hideg sáv napi kerete (`sentToday`, `sentTodayIn`) és fék-aránya (`coldHealthOf`);
- a levél-kísérlet karjai (`loadVariantStats`) és a Kísérletek riport;
- a térhatású hős kísérlet-riportja (`scripts/depth-hero-report.mts`).

**Honnan tudjuk** (bounce-tábla nincs). A DSN-gyűjtő (ADR-0523, `bounceResend.ts`) 11-30 délután óta a nem kézbesült küldést VISSZAVESZI (`email_sent_at` NULL, a sor nem 'sent'), így minden számláló magától kihagyja. A régebbi ág csak jegyzetet írt („VISSZAPATTANT …” egy 'sent' soron, `email_sent_at` kitöltve) — ezt a definíció a meglévő jegyzetből zárja ki, DB-írás nélkül. Sikeres újraküldés után a levél újra számít.

**Mérve (éles, 2026-11-30, csak olvasás):** a mai 100 „sent” hideg levélből a definíció szerint 43 kézbesült; 57 sor 'sent' + „VISSZAPATTANT (visszapattant 5.7.1 …)” — a kimenő spamszűrő dobta vissza.

**Önteszt:** `scripts/delivered-outreach-check.mts` (kézbesült · kemény bounce · spam-elutasítás régi és új alakban · nincs másik cím · később sikeres újraküldés · visszapattant e-mail SMS-sel); a TS és az SQL ugyanarra az eredményre jut.

**Nem változott:** a Messenger/MMS-számlálók (ott nincs DSN-adat; a 'failed' sor eddig sem számított), az utánkövető levél napi kerete, az egyes leadek küldési kapui.

🔄 Olcsón visszavonható (egy fájl). Elvetett: kézi DB-javítás a régi sorokon (tilos, és a gyűjtő úgyis visszaveszi őket).
