## ADR-0560 — Közvetlen-vendég garancia: országonként állítható idő és ingyen hónapok, a mi mérésünk szerint

**Dátum:** 2026-12-03 · **Döntött:** a tulaj (a koordinátoron, a `citbc5ac2c7` sessionön át) · **Épít rá:** ADR-0556 (a közvetlen vendég mérése: `site_guest_contact`)

### A tulaj szavai (2026-12-03)
- „ha egy év alatt nem kap direkt foglalást, akkor a következő 4 hónapot mi álljuk” (ötlet; a koordinátor javaslata: 6 hónap / 6 ingyen hónap)
- „szerintem a mind a kettő ország adminban lehessen állítani adott országhoz: mennyi idő alatt, és mennyi az ingyen hónap.”
- „ÁSZF: mi mérjük. ha a rendszer azt mutatja hogy: elküldték az érdeklődést / foglalást”
- „Nem jóváírás kell, hanem x darab hónap ingyen”

### Döntés
1. **Országonkénti beállítás.** Az ország sorában két új szám: `guarantee_months` (ennyi hónap alatt kell legalább egy vendég-megkeresésnek jönnie) és `guarantee_free_months` (ennyi hónapot nem számlázunk, ha nem jött). Alapból minden ország 0/0, vagyis nincs garancia. **HU: 6/6** (a koordinátor javaslata), az adminban átállítható. Felület: „Országok” › ország › **Kiküldés** fül, „8. Vendég-garancia” kártya. A meglévő mentés-előtti összesítő a változást is mutatja. A szabály: mindkét szám 0 (kikapcsolva), vagy mindkettő legalább 1. Az idő legfeljebb 36, az ingyen hónap legfeljebb 24.
2. **A vásárláskori számok kötnek.** A garancia a fizetős előfizetés SZÜLETÉSEKOR rögzül (`tenant_guarantee`, tenantonként egy sor): az ország akkori számai, a feltétel-dokumentum verziója és az ablak: `[anchor_date, anchor_date + guarantee_months)`. Egy későbbi admin-állítás a már vállalt garanciát nem írja át. A funkció előtt született előfizetésnek nincs garanciája (nem fogadta el a feltételeit), és egy régi előfizető későbbi modulvásárlása sem kap garanciát.
3. **Mérce = a mi mérésünk.** A garancia teljesül, ha az ablakban a tenant honlapjára jött legalább 1 `booking_request` VAGY 1 `site_guest_contact` (`booking` | `enquiry`). A `booking_request` minden foglalási kérést számol, a 0175 előttieket is. A napok a szállás időzónájában számítanak.
4. **A döntés ideje.** Az ablak vége utáni első megújulás dönt, a rendelés kiállításakor (T−3). A havi ablak megújulási napon zárul, ezért a döntés az utolsó 3 napot még nem látja. Az ott érkező megkeresés miatt az ügyfél nem veszíti el az ingyen hónapokat: a hiba mindig az ő javára dől.
5. **X hónap ingyen, NEM jóváírás.** Ha 0 megkeresés jött, a megújulás nem állít ki rendelést és nem terhel: az előfizetés periódusa egy lépésben `guarantee_free_months` hónappal díj nélkül meghosszabbodik. A garancia-sorra `free_from` és `free_until` kerül, egy tranzakcióban a periódus léptetésével. Utána a normál díj megy. Egyszer tenantonként (`applied_at`). Az ügyfél levelet kap (`buildGuaranteeFreeMonthsEmail`, `T()`, a tenant üzenetei közé naplózva).
   - **Éves fizetésnél** az ingyen hónapok a már kifizetett év után jönnek, a következő éves díj előtt. A következő éves periódus tehát F hónappal később kezdődik. Az ablak évközben zárul, de a döntés az év végi megújuláskor születik.
   - Egy már kiállított megújítási rendelés a saját ciklusára igaz marad. A garancia csak az új rendelés kiállítását előzi meg.
   - Lemondott vagy díjtartozás miatt megszűnt előfizetésnél nincs megújulás, ezért ingyen hónap sincs (a feltételek ezt kimondják).
6. **Feltételek = külön dokumentum** (`GUARANTEE_TERMS_V1`, `/garancia`, verzió 1.0, hatályos 2026-12-03). ⛔ Az `ASZF_V1` és az `ASZF_VERSION` nem változik: a verzió a `LEGAL_PACK_BASE` része, az emelése minden külföldi jogi csomagot elavulttá tenne, és a HR (élő) piac bezárna, amíg Bábel újra nem fordít. A dokumentum paraméteres ({hónap}, {ingyen hónap}), és kimondja, hogy a megkeresést a Szolgáltató rendszere méri. Csak a garanciás országban él: máshol a `/garancia` 404. A külföldi csomag-teljesség csak bekapcsolt garanciánál kéri (`legalSources`, a `guarantee` dokumentum). Most csak magyarul él (§H.22), a fordítás Bábelé, amikor egy külföldi országban bekapcsolják.

### Visszafordíthatóság
🔄 Az ország két számának 0-ra állítása az új előfizetőknek kikapcsolja. 🚪 A már rögzített garanciák élnek tovább: ezt vállaltuk.

### Elvetett
- **Jóváírás vagy visszatérítés:** a tulaj kifejezetten nem kérte.
- **ÁSZF-fejezet:** a HR piacot bezárná (lásd 6.).
- **Mindig az ország MAI számai:** egy lefelé állítás a már eladott garanciát vonná vissza.

### Ellenőrzés
`scripts/guarantee-check.mts` (`--self-test` = csak a tiszta szabályok), bekötve a `hooks/pre-commit`-be. Ellenőrzi az ablak-számítást, a „0 megkeresés → ingyen”, „1 megkeresés → nincs” és a kikapcsolt ország esetét, az egyszeriséget és a bekötést: az árazás előtt kérdez, csak a születés vesz fel, a feltétel külön dokumentum, a migráció alapértékei, és hogy a `PURGE_TABLES` tartalmazza a táblát.
