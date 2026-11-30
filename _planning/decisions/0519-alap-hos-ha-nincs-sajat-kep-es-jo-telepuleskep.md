## ADR-0519 — Alap hős: ha nincs saját kép és jó településkép, a táj stock-képe nyit (MINTA, mozog)

- **Dátum:** 2026-11-29
- **Státusz:** elfogadva — tulaj, 2026-11-29 ~18:00, a koordinátoron át (`cit96bd8170`): „akkor ha nincs jó település kép legyen
  valami alap hero” · kiegészítés: „Meg több ilyen általános stock kép”
- **Felülírja:** a `src/engine/stock.ts` ① szabályát („stock soha nem hős”) — EGY kivétellel: az alap hős; és a 11-25-i „nincs jó kép =
  nincs levél” szabályt a saját kép és településkép nélküli leadekre
- **Érinti:** `src/engine/stock.ts` (`landscapeCategory`, `stockBaseHero`, `hasBaseHeroLibrary`), `src/engine/render.ts`
  (`withBaseHero`, `renderedHeroUrl`, `withSampleMarks` a háttérképes nyitóképre), `src/generator/generateEngine.ts` (`baseHero`),
  `src/generator/townHero.ts` (a település stílusa kép nélkül is), `src/generator/depthArm.ts` (a tár fájlja a lemezről),
  `src/outreach/mockRenderGate.ts` (jelölt stock-nyitókép), `src/outreach/mockPhotoGate.ts` (`MOCK_TOWN_PICK_OK_SQL`),
  `scripts/stock-build.mts` (Commons CC0 / közkincs tájképek), `public/assets/stock/landscape-*`

### Mért helyzet
Élesen 11-29: 194 e-mailes, honlap nélküli lead (HU 166, HR 28) nem kapott tervet: kevesebb mint 5 saját képe van, és a
településének sincs jó nyitóképe. A második terv kép nélkül nem készült el (a „Névből növő” mindkét tervre kényszerült).

### Döntés
1. Saját kép és a lapon lévő településkép nélkül a nyitókép a lead tájához illő stock-tájkép: tenger (a település stílusa
   „mediterranean”, vagy horvát lead az Adria felől), hegy (horvát „alpine”), Balaton, domb, alföld, vidék.
2. Tájtípusonként több kép; a választás leadenként determinisztikus (a lead saját sorrendje, mint a településkép-szétosztás).
3. Csak a mockon; „MINTA” jelöléssel a nyitóképen; mozog (mélységtérkép a tár fájljából); más képhelyre nem kerül; nem tárolódik.
4. A render-kapu elfogadja, ha jelölve van és mozog; jelöletlen stock-nyitókép továbbra is bukás.
5. Ezzel bármelyik sablon elkészülhet, így a kétterves ajánlat is. Az alap hős csak a végigjárt létra után jön (saját kép →
   település → alap hős): a terv `inputs.baseHero` jelet kap (generátor, illetve a halott képek utáni frissítés), és a
   kiküldési szabály csak a jelölt tervet engedi; a településutat ki sem próbált kép nélküli terv újratervezésre megy.
6. Általános tájat mutat, felismerhető várost nem (nem állítja, hogy a szállás ott van). Forrás: Wikimedia Commons, csak CC0 /
   közkincs, gépi szűrés (ember, jármű, felirat, sötét kép) és szemmel válogatva (a felismerhető települést mutató tengerparti képek kimaradtak).
7. A lap úgy töltődik, mint egy településlap: a település galériaképei (ha vannak; a 11-29-i mintában mind a 25 település-
   nek volt galériaképe, jó nyitóképe egyiknek sem), utána a MINTA-szobák — legalább 12 kép (a render-kapu településlap-küszöbe).
   A kiküldési szabály (`MOCK_TOWN_PICK_OK_SQL`) a település galériáját is engedi az alap hős mellett, ha a választója aktuális.

### Visszafordíthatóság
🔄 Olcsó: a `render.withBaseHero` kikapcsolásával a tipográfiai nyitókép visszajön; a képek a tárból törölhetők.
