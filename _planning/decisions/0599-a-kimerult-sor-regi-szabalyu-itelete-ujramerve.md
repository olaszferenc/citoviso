## ADR-0599 — A kimerült sor régi szabályú ítélete újramérve, a generátor önjavító lépései nem fogynak el (2026-12-09)

- **Státusz:** elfogadva (Production-koordinátor, `~/rc-briefs/lap-utanpotlas-20261209.md`: a tulaj lapja 17-en áll, cél 150)
- **Érinti:** `src/generator/mockRefresh.ts` (`regateStaleQueue`, `exhaustedRejudgeRows`, `staleRuleFail`, `EXHAUSTED_REJUDGE_PER_FIRING`), `src/generator/chainSupply.ts` (`retryPlanFor`, `SELF_FIX_PHOTO_MAX`, `freshNamed`); őr: `scripts/chain-supply-check.mts`

### Mérés (éles, 2026-12-09 16:30–17:30 UTC, csak olvasva)
- **A lap 64 „JÓVÁHAGYÁSRA VÁR” sorából 17 látszik. Ez nem szűrőhiba.** 23 sort az e-mail-, 9-et a telefon-kapu tart: 15 iker-szállás gazdája már kapott levelet, a többi hivatali vagy ügynökségi cím, illetve közvetítő telefonszáma. 10 sor a javítás mérésére vár (ugyanaz a nyitókép, mint a jelöléskor; ADR-0597). 2 sornál a 2. terv elavult, 2-nél nincs szállás-egyezés, 1-nél nincs ítélet.
- **A 137 „gépi kapura vár” sor nem kapacitáshiány.** 113 a fotószabályon bukik (`DISPATCH_PHOTOS_OK_SQL`), ezért a kapu-újramérés nem is veszi fel. A kapu körönként 1–14 tervet mér (8 párhuzamos, ~40 mp auditonként), tehát szinte üresjáratban fut.
- **1 105 „az automata újrapróba kimerült” sorból 906-ban nincs mai szabály szerint bukott terv.** A bukott terveiket a kapu v22–27 ítélte meg (ma v30). A kapu-újramérés kimerült sort nem vesz fel, a létra pedig régi ítéleten csak a település-, a könyvtár-, az elutasítás- és az ismétlés-utat nézi. A közben javított generátor-lépések (oldal-szöveg, címváltás, szókötés, elutasított kép) így sosem értek el hozzájuk.
- **Vak minta 1 (25 sor, mai kapu, írás nélkül):** 0/25 terv megy át azonnal. 13 sor oldal-szövegen bukik, ezt a létra szöveg-lépése egyszer újrarendereli, próba-költség nélkül. 8 sor a cím halvány során vagy a nyitókép tárgyán bukik, ezt ma a lead próbakorlátja (4) tartja. A többi adathiány.

### Döntés
1. **A kimerült sor régi szabályú bukása újramérendő.** Ha egy kimerült sor minden bukott tervének ítélete régebbi szabályverzió szerinti, a terv fájlja azóta nem változott, és egyik tervének sincs mai bukása, akkor a kapu-újramérés újraítéli. A várakozó sorok után következik, körönként legfeljebb 8 sor (`EXHAUSTED_REJUDGE_PER_FIRING`, véletlen sorrendben). A sor a friss ítéletet úgy követi, mint bármely várakozó: bukásnál a létrára kerül (`GATE_HOLD_PREFIX`), két átment tervvel a lap felé indul. Tervenként és szabályverziónként egy audit. A kapu-fék (`gateBacklogOver`) ezeket a sorokat nem számolja, így a frissítés nem áll le miattuk.
2. **A generátor önjavító lépései nem fogynak el.** A cím-váltás (kiemelés vagy fedőréteg) egyszeri render, ezért a lead próbakorlátjára sem vár. Az először megnevezett kép (olyan, amelyet a terv még nem vett ki) a próbakorlátok után is kikerül, és a következő jelölt jön a helyére. Ennek terv-szintű felső korlátja 6 képes próba (`SELF_FIX_PHOTO_MAX`). A végét a saját képek minimuma adja: ha kevesebb kép marad, sablonváltás, településkép vagy indokolt tartás következik, mint eddig. Már kivett kép újbóli megnevezésére ez a lépés nem lép (nem pörög). Az adathiány (kevés kép) indokkal tartva marad.

### Igazolás (vak minta 2: 25 új, nem látott kimerült sor, mai kapu, írás nélkül)
- A változás előtt 0/25 sor mozdul: régi ítéleten „nincs új út”.
- A változással 20/25 sor kap új utat. 12 oldal-szöveg újrarendert, 4 elutasított-hős újrarendert (ADR-0597), 4 kép- vagy cím-önjavítást (ebből 2 sor csak az önjavító szabállyal mozdul).
- 5/25 tartva marad: kevés kép vagy renderhiba.
- A lapra kerülést az újrarender utáni kapu dönti el, ez a mérésben még nem látszik.

### Ami nem változik
- A tulaj Mehet-je érvényben marad (`ownerKeepsLive`). A daru-, felirat- és régiószabály a kapuban marad.
- Nincs kézi, leadre szóló csere.
- Élesi DB-hez a mérés nem nyúlt.

### Visszafordíthatóság
🔄 Kódváltozás, migráció nincs. `EXHAUSTED_REJUDGE_PER_FIRING = 0` kikapcsolja az újramérést. `SELF_FIX_PHOTO_MAX = GATE_RETRY_PHOTO_MAX` visszaállítja a régi létrát.
