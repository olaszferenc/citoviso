## ADR-0600 — A küldés-kapu biztos tartásai a lánc elején: küldhetetlen lead nem kap tervet, kaput és átnézést (2026-12-09)

- **Státusz:** elfogadva (Production-koordinátor, `~/rc-briefs/kuldhetetlen-elore-20261209.md`)
- **Érinti:** `src/pipeline/sendHolds.ts` (`chainSendHolds`, `withoutSendHolds`), `src/outreach/sharedContactGate.ts` (`TwinHoldOpts.certain` az `emailHoldsFor` / `phoneHoldsFor` / `lodgingTwinHoldsFor` / `decideSharedEmailHolds` függvényben), `src/generator/mockRefresh.ts` (`regateRows`, `exhaustedRejudgeRows`, `refreshStaleQueue`), `scripts/chain-holds.mts`, a dev-lánc `~/rc-briefs/uj-lanc/lanc.sh` (`holdf`: fo, p2, ck); őr: `scripts/chain-send-holds-check.mts`; leírás: `src/pipeline/registry.ts` → `ops/lanc/DOKTRINA.md`

### Mérés (éles, 2026-12-09 ~22:40 helyi idő, csak olvasva, read-only tranzakció)
- **57 jóváhagyott, „JÓVÁHAGYÁSRA VÁR” sorból 37-et a küldés-kapu biztosan tart:** 19 közös e-mailes iker, 6 közös telefonos iker, 4 közvetítő száma, 6 hivatali vagy idegen postafiók, 2 szállás-egyezés hiánya. Ezekre két terv, két render és egy átnézés már elment.
- **A lánc várakozó sorai (263 lead):** 45 biztosan tartott. **A teljes kétterves állomány (3 590 lead):** 291 (8%): 103 telefonos iker, 61 e-mailes iker, 23 szállás-iker, 60 hivatali/idegen postafiók, 19 közvetítő, 25 csak-településnév vagy távoli tű.
- **Téves tartás: 0.** Mind a 291 + 45 + 37 tartást a lap saját ítélete (a kérdezett halmazra) és a küldés-kapué (`wholeGroup`) is tartja (`notInPageVerdict = notInSendVerdict = 0`). 40 indokot egyenként is átnéztem: településnevek („Kocsér”, „Komló”), hivatali címek (`jegyzo.…`, `polgarmester@…`, `…police.hu`), 41–399 km-re eső tűk. Egyik sem szállás saját címe.
- Futásidő: 6–11 mp hívásonként (a tsx indulása és a telefon-állomány egy olvasása).

### Döntés
1. **Ugyanazok a függvények, nem másolatok.** A lap és a küldés `emailHoldsFor`, `phoneHoldsFor`, `lodgingTwinHoldsFor` és `lodgingMatchHold` függvénye fut a fő terv, a 2. terv és az átnéző előtt (a `lanc.sh` `holdf` lépése, VPS `scripts/chain-holds.mts`), valamint a render-kapu sora, a kimerült sorok újramérése és a frissítés előtt (`mockRefresh`).
2. **Csak a biztos tartás (`certain`).** Iker-csoportnál csak akkor tart, ha egy másik tag már megy (sorban vagy elküldve), vagy azt a tulaj már megítélte (Mehet / Nem / Hibás). Ha egyik sem igaz, mindkét iker kap tervet, mert az dönti el, melyik jut a lapra, hogy melyik terve megy át. A postafiók-, közvetítő-, elutasító- és szállás-egyezés tartás mindig biztos.
3. **Nincs írás.** A tartott lead csak kimarad: nem kerül a tried-listára, és a sora sem változik. Amint a tartás oka megszűnik (például a kontakt-állomás új címet ad, az ikreket függetlennek ítélik, vagy a közvetítő címe lekerül), a következő olvasáskor magától visszajön. Napló: `~/rc-briefs/uj-lanc/kuldes-tartas.log` és `lanc.log` („küldés-tartás (…) n lead kihagyva”).
4. **A kontakt-igazolás nem kerül előre** (tulaj 12-07: „Szarok a kontakt igazolásra”). Az ADR-0539 igazolása továbbra is csak a küldésnél fut. Az őr bukik, ha a `sendHolds` az igazolást olvasná.
5. **Élesítés előtt nem csinál semmit.** A `holdf` csak akkor szűr, ha a `scripts/chain-holds.mts` már az éles gépen van; ssh- vagy tsx-hiba esetén a lista változatlan marad.

### Várható hatás
- A lánc a küldhetetlen leadekre szánt gépidőt (a kétterves állomány 8%-át, a várakozó sorok 17%-át) a küldhető leadekre fordítja. A lapon ülő 57-ből a 37 biztosan tartott sor továbbra sem jut a lapra (eddig sem jutott), de az ilyenekre nem gyártunk újat.
- A tulaj lapja ettől önmagában nem ugrik meg. A maradék 20 sort más okok tartják (javítás-mérés, elavult 2. terv, QA), és a tényleges lap/óra csak élesítés után mérhető (lásd a memória-jegyzetet).
