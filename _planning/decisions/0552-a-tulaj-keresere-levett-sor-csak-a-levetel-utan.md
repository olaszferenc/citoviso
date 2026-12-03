## ADR-0552 — A tulaj kérésére levett sor csak a levétel után újrarenderelt tervvel jön vissza a lapra

**Dátum:** 2026-12-03 · **Kérte:** a koordinátor (`cit96bd8170`), az áteresztés (`cit2fe66e73`) mérése alapján · **Kapcsolódik:** ADR-0541 (FŐKÉP-sorok a láncban), a tájegység-csomag (`cit1d37b0be`), a szoba-szabály (`cit5dd8e1d4`)

### Helyzet
A koordinátor a tulaj kérésére sorokat vett le a jóváhagyó lapról, „… levéve a lapról (YYYY-MM-DD) …” jegyzettel. 12-03-án élesen 146 „FŐKÉP:” sor (stock tájkép) és 108 „SZOBÁK:” sor (minta-helyiségek) állt így. Egy óra alatt egyik sem jött vissza:
- A „jegyzet követi az ítéletet” lépés (`regateStaleQueue`) csak a „gépi kapura vár” és a „render-kapu:” jegyzetről léptet a lapra (APPROVAL_PENDING). A levett sorok jegyzetéről nem, a lap pedig csak a lánc-várakozó jegyzeteket mutatja.
- A „FŐKÉP:” sorok 136-ja aktuális, pass-os terven ült. Ha a jegyzetet egyszerűen felvesszük a léptetésbe, a tulaj által elutasított terv változatlanul visszajön.

### Döntés
1. A karbantartás (`stampTakedownHolds`, `outreach-dispatch maintain`) a levett jegyzetre egyszer ráírja, mikor látta először: „ · félretéve <ISO>”. A jegyzet eleje nem változik, a lánc a „FŐKÉP:” előtag szerint továbbra is felveszi.
2. A jegyzet-követés a levett sort akkor lépteti a lapra (APPROVAL_PENDING), ha MINDKÉT terve a bélyeg UTÁN készült, és mindkettő átment a kapun a mostani fájlján. A szokásos feltételek is állnak: a fő terv jóváhagyott, a minőségi kolléga nem buktatta, a második terv végigjárta a láncot.
3. A bélyeg később kerül fel, mint a tényleges levétel. Ez csak késleltethet, az elutasított tervet soha nem engedi vissza.
4. Az újrarenderelés nem ennek a szabálynak a része. A „FŐKÉP:” sorokat a tájegység-csomag jelöli és rendereli újra (BARREN_RULES 5), a „SZOBÁK:” sorokat a szoba-szabály (MOCK_ROOMS_STALE_SQL). A „SZOBÁK:” sor a lánc-sorok közé a szoba-szabállyal kerül; a léptetés onnantól rá is vonatkozik.

### Ellenőrzés
`scripts/approval-chain-e2e.mts` ⑦: a bélyeg előtt a sornak nincs ideje (nem léphet), a karbantartás egyszer bélyegez, és a bélyeg nem íródik felül.
