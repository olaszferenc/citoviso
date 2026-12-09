## ADR-XXXX — „Javítás alatt” nem végállomás: az elutasított nyitókép a generátorban is kiesik, álló szabály nélkül is van újratervezés, az elakadt javítás indokkal lezárul (2026-12-09)

- **Státusz:** elfogadva (Production-koordinátor, `~/rc-briefs/javitas-alatt-elakadas-20261209.md`; a tulaj szava: „48 javítás alatt terv van és nem nőnek a jóváhagyandók. Már megint...”)
- **Érinti:** `src/generator/photoCurate.ts` (`refusedHeroKeysOf`, a hősjelöltek és a nyitókép-mérce), `src/generator/townHero.ts` (`townPhotosForMock`), `src/outreach/refusedHero.ts` (`ownerRefusedPhotos`), `src/generator/chainSupply.ts` (`retryFailedPlan` elutasított-hős lépés, `retryFailedQueue` mindkét terv + megjelöltek előre), `src/outreach/fixMark.ts` (`GENERAL_REPLAN_RULE`, `settleStuckFixMarks`, `LADDER_RULE_STAMP`), `scripts/chain-supply.mts`; őrök: `scripts/chain-supply-check.mts`, `scripts/fix-mark-auto-check.mts`

### Mérés (éles, 2026-12-09 este, csak olvasva)
- Nyitott jelölés: 233 „újragenerálva”, 11 „vár”, 1 „szabály készül”. Az „újragenerálva” jelölések leadjeinek sora: 107 „az automata újrapróba kimerült” (ebből 58 „a tulaj „Rossz főkép”-nek jelölte”), 73 „nyitóképre vár”, 16 „új fő tervre vár”, 20 már a lapon.
- A 58 „Rossz főkép” sor oka három, mind általános:
  1. A generátor fotólépése (`curateMockPhotos`) és a település-képválasztó (`townPhotosForMock`) nem ismerte a tulaj elutasítását. Minden újrarenderelés (frissítés, újratervezés) visszatette a legvonzóbbnak mért, elutasított képet a nyitóképre.
  2. A lánc képpróbái a jelölés előtt más leletekre fogytak el, vagy az elutasított kép méret-ikrére (más URL, ugyanaz a fájl). Utána a sor kimerült, és a kimerült sor elavult ítéletére csak a település-út maradt.
  3. Ha a fő terv kimerült, a második tervet a lánc meg sem nézte. 20-nál több második terv egyetlen próba nélkül bukott az elutasított képen.
- A 14 álló szabály nélküli jelölés (szöveg, régi „Megjelenés”, többi kép, címzett) legfeljebb hat napja várt javító sessionre, és ilyen session nem futott.
- Egy „újragenerálva” jelölés addig maradt nyitva, amíg a tulaj újra nem döntött a leadről. Ha a lánc nem tudta a lapra hozni a leadet, a jelölés örökre „Javítás alatt” maradt.

### Döntés
1. **Az elutasított nyitókép a generátorban is kiesik.** A tulaj által egy leadnél elutasított kép (`ownerRefusedHeroes`, fájlkulcs szerint, a méret-ikrekkel együtt) nem lehet hősjelölt, és nem mehet át a nyitókép-mércén. Ha mégis ő maradna elöl, mert nincs más jelölt, a lap a mérce alatti útra lép: település-kép, utána tájegység-kép. A település-képválasztó sem nyit vele, és nem hagyja rajta a saját képet. A galériában maradhat. A „Többi kép” részben megjelölt képek (`ownerRefusedPhotos`) a lead minden lapjáról lekerülnek.
2. **Az elutasítás új tény, nem újrapróba.** Ha a kapu lelete a tulaj elutasítása, a lánc a tervet elutasítás-halmazonként egyszer újrarendereli (`refusedHeroSig`). Ez akkor is megtörténik, ha a sor kimerült, vagy ha az ítélet elavult. Az elutasított település-kép lekerül, a település újra választ. A terv saját képpróbái újraindulnak. A kapu az új lapot ítéli meg.
3. **Mindkét bukott terv sorra kerül.** A fő terv kimerülése nem rejti el a második tervet. A tulaj által megjelölt leadek kimerült sorai a kimerültek között elöl állnak.
4. **Álló szabály nélküli jelölésre sem várunk emberre.** Egy nap után a lánc általános újratervezést indít: a szöveget az író újraírja, a képeket újraosztja, a tulaj által megjelölt képek nélkül (`GENERAL_REPLAN_RULE`). Kivétel a címzett-rész, mert arra az új terv nem válasz; az ilyen jelölés a kontakt-állomásra vár.
5. **Az elakadt javítás indokkal lezárul.** Ha a jelölés 48 órája „újragenerálva”, és a lead sora végállapotban van, a jelölés „kizárva” állapotba kerül, kimenetként a sor saját indokával („kiesett: a lánc nem tudta a lapra hozni — …”). Végállapot: kimerült sor, amelyre a mai létra az utolsó napban nem talált új utat (`LADDER_RULE_STAMP`); „nyitóképre vár”; vagy képkapus félretétel. Ez a jelölés már nem számít „Javítás alatt”-nak. A sor a helyén marad: ha egy képforrás változik (régiótár, település, saját kép), a lánc magától visszahozza.

### Ami nem változik
- A tulaj Mehet-je érvényben marad: jóváhagyott tervet ez a lépés nem renderel újra.
- Leadre szóló kézi csere nincs. Minden szabály minden leadre ugyanúgy hat.
- A daru-, építkezés- és feliratszabály, valamint a könyvtári hős tájegység-egyezése a meglévő kapukban marad.

### Visszafordíthatóság
🔄 Kódváltozás, adatmigráció nincs. A lezárt jelölés kimenete szöveg; a sor állapotához a lépés nem nyúl.
