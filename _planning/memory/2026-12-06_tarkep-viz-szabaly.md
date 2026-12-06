# 2026-12-06 — Tárkép víz-szabálya: part / tó / sziget (SUB part-közelség)

**Brief:** `~/rc-briefs/koord-20261206/sub-part-kozelseg.md` (minőség-koordinátor citbc687ce9, terv-és-kép cite6addd91). ADR-0582 (a land osztja ki).

## Mi volt a baj (gyökérok, élesen olvasva)
- **Trilj** (Villa Vilma 46f087e4): a `landscape-coast-ccd33347968` (Kasjuni strand, Split) nyitott. A Trilj a `HR-central-dalmatia`
  tájegységbe esik, 60 km-en belül, de 19,4 km-re van a tengertől. A tájegység a part és a hátország különbségét nem méri.
- **Kukljica / Ugljan, Iž:** a `landscape-coast-c5f98047203` (Zadar) szigeti leadeken: a tájegység a szigetet és a szemközti partot nem választja szét.
- **Hegymagas** (4,2–5,8 km), **Balatonfőkajár** (2,9–5,0 km): balatoni vitorlás- és fürdőzős kép a `HU-balaton` tájegységből.
- **Pipitér** (38cec073, Balatongyörök): a „tengeri naplemente” valójában valódi balatoni kép (`landscape-balaton-cf56ea1b4a6`, Balatonboglár,
  tanúhegyek a háttérben), a lead pedig 1 km-re van a parttól. A QA a dalmát naplementével (c5f98047203) tévesztette össze; a szabály
  ezt helyesen átengedi.

## Mit csináltam
- `scripts/shore-build.mts` → `src/engine/shoreData.json`: OSM (Overpass) Adria-partvonal (1 szárazföldi lánc, 350 sziget) és 64 nagy tó
  (Balaton, Velencei-tó, Tisza-tó, Fertő, Vransko jezero …), 40 m-re egyszerűsítve, 695 KB.
- `src/engine/shore.ts`: `seaKm`, `islandAt` (1 km² alatti szirt a parthoz tartozik, 0,4 km-es parti ráhúzás), `lakeShoreKm`, `nearestLake`. Hálózat nélkül fut.
- `scripts/stock-water.mts` → `StockEntry.waterShare` (CLIP-víz arány, a 3 hős-nézet maximuma). A tár-építés (`stock-build.mts`) is futtatja.
- `src/engine/stock.ts`: `libraryWater` (tenger + sziget / tó / nincs) és `shoreRefusal` a `baseHeroInReach` elején (a településkép is alá esik),
  valamint okkal a `stockHeroOutOfReach`-ben (render-kapu, várakozó tervek).
- `src/generator/mockRefresh.ts`: `BARREN_RULES` 8 → a várakozó tervek újranézése a víz-szabállyal. A tulaj élő Mehet-je érvényben marad.
- `scripts/shore-check.mts` (land-blocking, pre-commit).

## Küszöbök (élesen mérve)
- Tenger **2 km**: 1 636 horvát leadből 1 408 ≤1 km. Az 1–2 km-es sáv parti városok felső utcái (Zadar, Makarska, Kaštela), a 2–8 km-es hátországi falvak (Bast, Slime, Žrnovnica, Solin, Bilice).
- Tó **2 km**: a Balaton parti falvainak leadjei ≤2 km-re vannak (Csopak ≤1,97, Keresztúr ≤1,99). A nem parti falvak 2,4 km-től kezdődnek (Salföld, Főkajár 2,9+, Hegymagas 4,2+).

## Kínálat-számláló (koordinátor záró kérése)
- `baseHeroStamp` okot ír: `baseHeroWaitWhy` = ban / cap / shore / island, `baseHeroWaitIsland` = a lead szigete (a parttérkép kulcsa).
  A render a tulaj-elutasítást külön adja (`SiteData.baseHeroRefused`, csak renderidőben). `libraryHeroWaitBreakdown` = tájegység × ok × sziget;
  `library-hero-cap.mts supply` → `detail`, az óránkénti `out/library-hero-wait.jsonl` sor is viszi.

## Nyitott
- Településkép-tár (`townPhoto`, Commons) sziget-szabálya NINCS benne: a tárolt `TownPick` csak a település-középponttól mért km-t
  őrzi, a kép koordinátáját nem → a választóban (townPick.ts) kellene eltárolni és a halmazt újraválogatni (TOWN_PICK_RULES). Nem egy lépés.
- A 15 km²-nél kisebb tavak (pl. Crveno jezero, Imotski) nincsenek a térképen: a vizes képük „folyó/tavacska”, szabály nem vonatkozik rájuk.
