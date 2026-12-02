# Az ismétlődő stock alap hős kivezetve és szórva; sok település közös képe nem nyit — 2026-12-02

SUB `cit1d37b0be`, koordinátor `cit96bd8170`. Döntés: ADR-0541 (`_planning/decisions/XXXX-ismetlodo-stock-hos-kivezetve-kozos-kep-nem-nyit.md`).

## Kiváltó ok
A tulaj a jóváhagyó lapon:
- „Szedd ki! Ne kelljen ezeket egyesével jóváhagynom” — Sanikó, Csárdaszállás: erdős domboldal;
- „EZ PL PAKS!!!!” — Elnöki Szállás: skanzen-tanya gémeskúttal.

A koordinátor élesen 427 stock hősös sort tett félre, majd 233-at visszatett. A tulaj csak a két ismétlődő képet akarta levenni. Az élest a koordinátor `f396ea66`-ra görgette vissza (ADR-0539 miatt, nem ez a szál).

## Mérés élesen (csak olvasva)
- Félretett sorok hős-fájlja (a koordinátor `/opt/citoviso/backups/stockhero-20261202-151619/hero-files.txt` mentéséből): `cc812681ef6` 103, `c62a2dc45f6` 91, `c570ed6ff2c` 33, `c41c10fecb7` 32, a többi 24 kép 1–20.
- Ok: az ADR-0534 kopár-jelölése után a falusi tárban 2 használható kép maradt, és a lead-sorrend a saját fajtát veszi előre.
- Legalább 3 település közös településkép-hőse: HU 21 terv / 11 lead, HR 10 / 6. Példák: Boldogkő-vár 10 településen, Vela Luka-látkép 5-ön.
- 262 alap hős leadből 62-nek nincs készlete (a javító mérése).

## Javítás
- `public/assets/stock/manifest.json`: a két kép `retired` lett.
- `src/engine/stock.ts`: `stockLibraryHas`. A `BASE_HERO_SPREAD_MIN` (4) alatti fajta a tartalék fajtákkal együtt szóródik.
- `src/outreach/mockRenderGate.ts`: a kivezetett tájkép bukik; a legalább 3 település közös hőse bukik (`sharedHeroRefusal`).
- `src/generator/mockRefresh.ts`: `BARREN_RULES` 3. A közös hőst és a kivezetett képet jelöli; a „FŐKÉP:” sorok a lánc részei (`HERO_HOLD_PREFIX`).
- `src/media/townPhotoSet.ts`: `SHARED_HERO_TOWNS` és `townsSharingHero`.
- `scripts/town-photo-gather.mts`: a kép nélküli várakozó tervek települése előbb válogatásra megy.
- Kapuk: `hero-barren-check` (benne szórás-mérés 200 leaden: 7 kép, max 18%) és `town-photo-check`.

## Nyitott (következő land)
- Régió-lépcső: a közeli térség igazoltan onnan származó, a település típusához illő képe.
- Legjellemzőbb kép: Wikivoyage-banner horgony, típus szerinti jelenet, konszenzus, minőség, `TOWN_PICK_RULES` 8.
- Tengerparti stock: 2 használható kép maradt, több kell.
