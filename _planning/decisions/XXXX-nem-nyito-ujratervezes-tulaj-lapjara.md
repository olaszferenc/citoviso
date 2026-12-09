## ADR-XXXX — Nem-nyitó újratervezés: két friss terv a tulaj lapjára, a levél csak a Mehet után (2026-12-09)

- **Státusz:** elfogadva (tulaj, 2026-12-08 este, a Production-koordinátoron át: „igen, építsd meg az újratervezést, az új leadek után”; az ADR-0596 2. pontjának megvalósítása)
- **Érinti:** `src/outreach/nonOpenerReplan.ts` (új), `src/outreach/nonOpenerFollowup.ts` (`nonOpenerContactSkip`, `coldLetterReached`, `replan_rejected`), `migrations/0187_nonopener_replan.sql`, `scripts/nonopener-replan.mts`, `deploy/systemd/citoviso-nonopener-replan.{service,timer}`, `src/console/approvalQueue.ts` + `server.ts` (Nem-nyitó fül); őr: `scripts/nonopener-replan-check.mts`

### Háttér
- ADR-0596 óta a nem-nyitó levél csak tulaj által jóváhagyott, mai sablonú tervet linkel. Mérve 12-08: 1379 jogosult HU nem-nyitóból 0 mehet (1333 jóváhagyatlan, 46 kivezetett sablonú; mind ~11-06-os terv).
- Élesen 12-09: minden nem-nyitó tervnek van `copyManual` szövege (2367/2367) → az újratervezés író-hívás nélkül, $0-ért megy.
- A chain-supply futása telített (~430 s; a régi mock újragenerálása 0 keretet kap), ezért az újratervezés NEM oda kerül.

### Döntés
1. **Szabály, nem kézi lépés** (CLAUDE.md §2c; a javító levél mintája, ADR-0508): ① jogosult nem-nyitó, akit a kontakt-kapuk átengednek, és akinek élő tervét a terv-kapu tartja → egy `nonopener_replan` sor (leadenként egyszer); ② a mai generátor két tervet készít a lead kurátori szövegéből (parallax + egy másik engedett sablon), mindkettő a render-kapun át, a főterv kurátori jóváhagyást kap; link még nincs; ③ a tulaj a „Nem-nyitó” fülön régit és újat egymás mellett látja: **Mehet** → tulaj-jóváhagyás mindkét fájlon, új prospect (saját link) viszi a két tervet, ez lesz az élő link; **Nem** → a lead soha nem kap nem-nyitó levelet (`replan_rejected`); ④ a küldés a régi nem-nyitó tick, minden küldéskori ellenőrzéssel.
2. **Az új leadek előbb:** saját időzítő (10 percenként, `CPUWeight=5`, `Nice=19`, `IOWeight=5` — a chain-supply 10/15 alatt). Nem gyárt, ha a kapunak új munkája vár (`gateWorkBacklog() > 0`), a CPU ≥70% vagy kevés a memória. A tulajra váró sorok száma legfeljebb 2× az országos napi nem-nyitó keret (HU 50 → 100).
3. **A hideg levél bizonyítéka** (`coldLetterReached`): a postázott prospect kézbesítése. A Mehet utáni élő link új prospect; a cím egyezését az `address_changed` kizárás garantálja, a visszapattanást a postázott prospecten nézzük.
4. **Félkész link nem marad:** a döntés előbb lefoglalja a sort; ha a link vagy a 2. terv kötése bukik, a félkész prospect törlődik (küldetlen), a sor újra döntésre vár az okkal.

### Visszafordíthatóság
🔄 `NONOPENER_REPLAN=off` a `.env`-ben leállítja a gyártást; a fül és a döntések maradnak. A tábla (0187) csak CREATE TABLE.
