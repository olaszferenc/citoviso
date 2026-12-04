## ADR-0562 — A küldési fotószabály verzió-ellenőrzése nem vétózza a tulaj Mehet-jét

**Dátum:** 2026-12-04 · **Döntött:** a koordinátor (`cit96bd8170`) · **Mérés és kód:** áteresztés (`cit2fe66e73`) · **Kapcsolódik:** ADR-0479 (településkép-választó), ADR-0518 (galéria-újratervezés: soha nem a tulaj Mehet-je fölött)

### Eset
12-04 09:56–10:08 között 9 HU-sor a tulaj Mehet-je után a küldés pillanatában elakadt, ezzel a jegyzettel: „e-mail nem ment: a leadnek N saját képe van, és a mock nem az aktuális településkép-választással készült — újragenerálandó”. A tulaj ezeket a tervet a v27 / teli-demó élesítés előtt hagyta jóvá, a TOWN_PICK_VERSION azóta nőtt.

Holtpont állt elő:
- A frissítés (TOWN_PICK_STALE_SQL) és az újratervezés szándékosan nem nyúl tulaj-jóváhagyott tervhez.
- A sor jegyzete nincs a lánc sorai (CHAIN_ROWS) között, így semmi nem veszi fel újra.
- A sor örökre áll, a tulaj Mehet-je elveszett.

### Döntés
- **Küldés:** a küldési fotószabály verzió-ágai nem futnak arra a tervre, amelyre a tulaj Mehet-je ÉPP ERRE a fájlra szól (mtime-egyezés, `ownerApprovalBlock` = null). Ezek az ágak: a generátor-verzió, a saját képek száma és az aktuális településkép-választás (`sendBatch.ts`, `ownerYes`). A verzió-ellenőrzés a senki által nem látott tervekre való.
- **Kivétel marad:** a törött kép (`health.broken`) a jóváhagyott tervet is megállítja.
- **Visszaengedés:** a karbantartás a már így tartott sorokat visszateszi a kiküldési sorba (`releaseOwnerApprovedPhotoHolds`), ha a Mehet az aktuális fájlra szól.
- **Ami tartva marad:** a Mehet nélküli sor, és az a sor, amelynek Mehet-je egy azóta megváltozott fájlra szólt.

### Ellenőrzés
`scripts/approval-chain-e2e.mts` ⑧ (Mehet erre a fájlra → a sorba; Mehet nélkül vagy elavult Mehet-tel → marad tartva; bekötés).
