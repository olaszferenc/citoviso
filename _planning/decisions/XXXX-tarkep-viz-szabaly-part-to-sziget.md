## ADR-XXXX — Tárkép víz-szabálya: tengeri kép csak a part közelében, tavi kép csak a saját tava partján, szigeti kép csak a saját szigetén

**Dátum:** 2026-12-06 · **Státusz:** ELFOGADVA (minőség-koordinátor citbc687ce9, brief `sub-part-kozelseg`; a terv-és-kép
koordinátor cite6addd91 jóváhagyta, hogy a hős-választó gazdája helyett ez a szál vigye) · **Kapcsolódó:** ADR-0577 (tárkép-plafon
és globális tiltás), a 12-03-i tájegység-szabály (`engine/landscapeUnit.ts`), CLAUDE.md §2c (hiba = automata szabály, vak mérés).

### Kiváltó (QA a tulaj lapján, 12-06)

- Villa Vilma, **Trilj** (a belső Cetina-völgy): a splitì Kasjuni strand zsúfolt képe nyitott. A Trilj a „Közép-Dalmácia partja”
  tájegységbe esik (a legközelebbi horgony 24 km), és a 60 km-es plafon alatt van, így átjutott, pedig 19,4 km-re van a tengertől.
- **Kukljica** (Ugljan) és Iž házai a **zadari** szárazföldi látképpel nyitottak: a tájegység a szigetet és a szemközti partot nem
  választja szét.
- **Hegymagas** (a Szent György-hegy alatt, 4,2–5,8 km-re a parttól) és **Balatonfőkajár** (2,9–5,0 km) balatoni vitorlás-, illetve
  fürdőzős képet kapott, mert a „Balaton és partja” tájegység a hátországot is lefedi.
- A **Pipitér** (Balatongyörök) „tengeri naplementéje” valójában balatoni kép (Balatonboglár, a háttérben a tanúhegyek), és a lead a
  parton van, így ezt a szabály helyesen átengedi. A QA a dalmát naplementével (`landscape-coast-c5f98047203`, Zadar) tévesztette össze.

### Döntés

1. **A kép vize a kép saját adatából jön, nem kézi listából.** Egy tárkép tengeri vagy tavi, ha a fajtája `landscape-coast` /
   `landscape-balaton`, vagy ha a helyi CLIP-régiók (`media/heroRegions.ts`) szerint a három hős-nézet közül legalább egyben a víz
   aránya eléri a **0,15**-öt (`StockEntry.waterShare`, `scripts/stock-water.mts`, a tár-építés minden futáskor méri). Hogy tenger vagy
   melyik tó, azt a kép saját koordinátája dönti el az OSM-parttérképen: a 8 km-en belüli tenger vagy nagy tó közül a közelebbi. Ennél
   messzebb a vizes kép folyó vagy tavacska, erre nincs szabály.
2. **Tengeri kép csak olyan leadnél nyithat, amely legfeljebb 2 km-re van az Adriától** (a lead saját koordinátája az OSM-partvonalon
   mérve). Tavi vagy belső leadnél soha.
3. **Tavi kép csak akkor nyithat, ha a lead legfeljebb 2 km-re van az ADOTT tó partjától.** Más tó leadje vagy tengeri lead soha nem kapja.
4. **Sziget:** a szigeten készült kép csak ugyanannak a szigetnek a leadjét nyithatja, szigeti lead pedig csak a saját szigetén készült
   képet kaphatja. Az 1 km² alatti szirt a partjához tartozik (például Trogir óvárosa, 0,11 km²).
5. **A szabály mindenhol ugyanaz.** A `stock.shoreRefusal` a `baseHeroInReach` elején fut: hatálya alá esik az alap hős medencéje, a
   tipográfiai hős háttere és a településhez kötött tárkép is, továbbá a render-kapu (`stockHeroOutOfReach`, megnevezett okkal) és a
   várakozó tervek újranézése (`BARREN_RULES` 8). A sértő terv a meglévő újrahős-úton készül újra: a tájegység következő képe jön,
   vagy a lead vár. A tulaj élő Mehet-je érvényben marad (ADR-0549).
6. **Parttérkép:** `src/engine/shoreData.json` (az Adria szárazföldi partvonala, 350 sziget, 64 nagy tó; 40 m-re egyszerűsítve, © OSM, ODbL),
   `scripts/shore-build.mts` építi az Overpassból. A mérés hálózat nélkül fut (`engine/shore.ts`), egy lead mérése ~1 ms.

### Miért 2 km (élesen, csak olvasva mérve, 12-06)

- **Tenger:** a 1 636 élő horvát lead közül 1 408 legfeljebb 1 km-re van a tengertől. Az 1–2 km-es sávba a parti városok felső utcái
  esnek (Zadar, Makarska, Kaštela, Šibenik), a 2–8 km-esbe a hátországi falvak (Bast és Slime a Biokovo alatt, Žrnovnica, Solin, Bilice).
  Trilj 19,4 km-re van.
- **Balaton:** a 3 250 balatoni lead közül a parti falvak leadjei legfeljebb 2 km-re vannak a parttól (Csopak ≤ 1,97, Balatonkeresztúr ≤ 1,99,
  Szigliget ≤ 1,49). A nem parti falvak 2,4 km-nél kezdődnek (Salföld 2,4–3,5, Balatonfőkajár 2,9–5,0, Hegymagas 4,2–5,8).

### Igazolás

Önteszt: `scripts/shore-check.mts` (land-blocking; parti, belső, hátországi, tóparti, nem tóparti, más tavi, szigeti és szárazföldi eset,
valamint a bekötés). Az élesi előtte/utána mérés és a vak minta a land-commit üzenetében és a session-jegyzetben szerepel.
