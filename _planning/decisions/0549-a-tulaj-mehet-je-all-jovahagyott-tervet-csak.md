## ADR-0549 — A tulaj Mehet-je áll: jóváhagyott tervet csak törött kép renderel újra

**Dátum:** 2026-12-03 · **Döntött:** koordinátor (cit96bd8170), minőségi döntés, nem a tulajé · **Gazda:** ⚙ Áteresztés (cit2fe66e73)

### Mi volt a baj
A tulaj által a lapon jóváhagyott (Mehet) tervet a lánc utólag újrarenderelte ízlés-jel miatt. Ilyen jel a gyenge vagy kopár hős (nyitókép-mérce, kopár-hős vizsgálat), az elavult településkép-választás (TOWN_PICK_STALE), a bélyeg vagy a generátor-verzió. Az újrarenderelés megváltoztatta a fájl mtime-ját, a jóváhagyás elévült, a sor visszament a lapra. Élesen mérve 2026-12-03 04:35-kor: 6 óra alatt 48 jóváhagyott terv íródott át, 61 kétszeresen jóváhagyott sor került vissza a lapra, a kiküldési sor egy óra alatt 182-ről 172-re csökkent. A következő körre 124 jóváhagyott terv várt újrarenderelésre, ebből 36 kiküldésre sorba állított soron.

### Döntés
1. A tulaj által jóváhagyott és törött kép nélküli tervet (`MOCK_OWNER_KEPT_SQL` / `ownerKeeps`) a gép aktuálisnak tekinti, bármilyen ízlés-jelet hordoz.
   - Nem nyúl hozzá: frissítés (`refreshStaleQueue`, a pár-frissítés és a 2. terv frissítése), településkép-újraválasztás, régi készlet újragenerálása (`regenerateOldQueue`), gate-újrapróba (`retryFailedPlan`).
   - A `refreshMock` maga is elutasítja (hátvéd).
   - A kopár-hős jelölés a jóváhagyott ajánlat egyik tervét sem jelöli meg. A gyenge-hős jelölést a cit36a0a5b8 igazította.
2. Csak a törött kép (`deadPhotos`) renderel újra. Ilyenkor a nyitókép marad, ha a fájlja él: nincs településkép-újraválasztás és nincs nyitókép-léc csere. Csak halott hős után jön a következő jelölt. A Mehet ilyenkor elévül, a sor a lapra megy.
3. Miért nem ütközik a tulaj 11-29-i „a hibás hős automatikusan újra” szabályával: az a tulaj elé kerülés előtti szűrő. A jóváhagyott tervet a tulaj a saját szemével ítélte meg, ezt a gép utólag nem bírálja felül.
4. Változatlan:
   - A tulaj „Hibás” / „Rossz főkép” jelölése (javító-út), mert az nem Mehet-es sor.
   - A fotószabályon bukó, ki nem küldhető jóváhagyott terv újratervezése.
   - Az ADR-0518 galéria-újratervezése a jóváhagyás előtt (93c00a4b: jóváhagyás után nem).
5. Visszamenőleg: a 66 elavult jóváhagyású sor mindegyikénél legalább az egyik jóváhagyott fájlt felülírta a frissítés. A jóváhagyott változathoz nem tudunk visszamenni, ezért ezek a lapon maradnak újra-jóváhagyásra. Backfill nem kell (0 visszaállítható).

### Mérés
- Előtte élesen: 124 jóváhagyott terv újrarenderelésre jelölve (36 a kiküldési sorban).
- Az új szabállyal: 0.
- Célérték: óránként 0 átírt jóváhagyott terv, kivéve a törött képet.
- e2e: `scripts/approval-chain-e2e.mts` ⑥.

### Kiegészítés (2026-12-03 reggel): csak az ÉLŐ jóváhagyás véd
A puszta `ownerApproval` bélyeg újrarenderelés után elavultan a terven marad. Ezt cit36a0a5b8 találta, a koordinátor döntött. Ezért a védelem csak élő jóváhagyásra jár (`ownerApprovalLiveOf`): a bélyeg mtime-ja egyezik a fájl adatbázisban ismert mtime-jával. Ezt a `refreshMock` 12-03 óta minden íráskor `inputs.fileMtime`-ként menti. Ha nincs, a kapu-ítélet mtime-ja (`renderGate.mtime`) számít. Kódban (`ownerKeepsLive`) a tényleges fájl-mtime dönt.

Az elavult bélyegű terv újra a tulaj elé kerül, ezért minden ízlés-szabály ugyanúgy fut rá. Érintett:
- `MOCK_OWNER_KEPT_SQL`,
- a kopár-hős szűrő,
- a galéria-újratervezés (93c00a4b),
- a `refreshMock` hátvédje,
- a kapu-újrapróba.

Élesen mérve 08:47-kor, a queued és held sorok jóváhagyott tervein:
- 188 elavult bélyegű terv kapott tévesen védelmet, ezek most nem védettek.
- 304 queued és 181 held terv élő, ezek maradnak védettek.
- 35 held terv fájlja változott, de a kapu még nem ítélte újra. Átmenetileg védett, az újramérés után nem az.
- 3 terv élő, de az SQL nem látja. Ezeket a `refreshMock` hátvédje óvja.
