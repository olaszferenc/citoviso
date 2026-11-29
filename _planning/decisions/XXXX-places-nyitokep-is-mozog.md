## ADR-XXXX — A Places-nyitókép is mozog: a CDN-címéből mélységtérkép készül, a kulcsos API-hívás továbbra sem

- **Dátum:** 2026-11-29
- **Státusz:** elfogadva — tulaj, 2026-11-29 15:0x, a koordinátoron át (`cit96bd8170`): „csináljunk abból is”
- **Felülírja:** ADR-0472 (`src/media/depthMap.ts` „'paid' — Places media: never fetched for this, never stored as a derivative”)
- **Kiegészíti:** a mozgó nyitókép kötelező (tulaj 11-26), a render-kapu v20 mozdulatlan-nyitókép szabálya (ugyanezen a napon)
- **Érinti:** `src/generator/photoTransport.ts` (`isPlacesApiMedia`), `src/media/depthMap.ts` (`ensureDepthMap`), `src/console/server.ts` (`/configure/:artifactId/photo/:hash`), `src/tenant/heroMotion.ts` (`textureUrlFor`), `scripts/depth-map-check.mts` (④d)

### Mért helyzet (éles, csak olvasva, 2026-11-29)
A jóváhagyó lapon a mozdulatlan nyitóképek egy része `skip:paid`: a nyitókép Places-kép. Az elmúlt 5 nap mind a 151 ilyen terve
`lh3.googleusercontent.com/…=w1200` CDN-címet visel — ezt a mock lapjának böngészője kulcs és díj nélkül tölti le. A fizetős
hívás a kulcsos `places.googleapis.com/…/media?key=…` cím; ilyen nyitókép a mintában nem volt.

### Döntés
1. A Places-kép CDN-címe (`googleusercontent`, `gstatic`) a mélységtérkép-ág szemében közönséges borítókép: letöltjük (kulcs és
   díj nélkül), mélységtérkép készül belőle és tárolódik, a mock saját fotó-útja kiszolgálja azonos eredetű WebGL-textúraként.
2. A kulcsos Places API-hívás (`googleapis.com`) változatlanul kimarad: `skip:paid`, letöltés nélkül. Új fizetős lekérés a mozgás miatt nincs.
3. A kapu-létra marad: ami így sem mozog (kulcsos cím, kicsi kép, letöltési hiba), az a render-kapun bukik, a létra a következő képre lép.
4. A lapon várakozó `skip:paid` tervek a meglévő frissítő úton renderelődnek újra (`mockPhotoGate.STILL_HERO_ARMS`: a kapun
   átment, de mozdulatlan nyitóképű terv nem „aktuális”) — kézi lépés nincs.

### Miért
A tulaj szabálya (11-26): a nyitókép mozog. A Places-képes HR leadeknél ez volt az utolsó ok, ami miatt nem mozgott.
A korábbi tilalom a származékos tárolást is kizárta; ezt a tulaj most kimondottan feloldotta.

### Visszafordíthatóság
🔄 Olcsó: a `depthMap.ts` / `server.ts` / `heroMotion.ts` feltétele visszaállítható `isPaidPhotoHost`-ra, a már elkészült
mélységtérképek a `photo_depth_map` táblából és a `sites/_depth/` mappából URL szerint törölhetők.

### Elvetett alternatíva
Saját képre cserélni a Places-nyitóképet: a HR leadek egy részének nincs más jó nyitóképe, a lap mozdulatlan maradt volna.
