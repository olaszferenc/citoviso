## ADR-0605 — „Mit kap?” videó minden tervoldalon, a terv saját adataival, végig mérve (2026-12-11)

- **Státusz:** elfogadva (tulaj, 2026-12-11: „Igen de úgy, hogy mérni kell, hogy mikor mi történik: a videót hányan nézik végig, úgy zárják be, mikor zárják be, hol zárják be stb.”)
- **Érinti:** `assets/runtime/cit-offer-video.js` (új), `assets/runtime/cit-configurator.js` (sáv-gomb, `window.CIT_VIDEO_HOST` híd), `assets/runtime/cit-configurator.css` (`.cit-pbar__vid`), `src/generator/configurator.ts` (`OfferVideoEntry`, beillesztés a konfigurátor után), `src/console/server.ts` (`offerVideoEntry`, mp3-típus), `src/server/public.ts` (mp3 bájttartománnyal), `src/console/views.ts` (`video_*` feliratok, `videoSceneName`), `src/console/reportData.ts` (`videoStatsOf`) + `reportViews.ts` („Mit kap?” videó blokk), `scripts/extract-i18n.mts` + `scripts/i18n-sources.mjs` (az új fájl vevő-felület), `public/assets/runtime/cit-offer-video.mp3`
- **Terv:** `assets/design-refs/console/ajanlat-video/` (README + `terv.html`)

### Háttér
A hideg megkeresés tervoldalán a tulaj (a leendő vevő) eddig csak a kész oldalt látta. Azt nem látta, mit nyer vele. Az ajánlat története a tulaj 12-10-i szavaival: a vendég a Bookingon találja meg a szállást, a névre és a településre keres rá, megtalálja a saját oldalt, és ott foglal. A naptár szinkronban van, a jutalék megmarad. Ezt egy egyperces, magától lejátszódó animáció mutatja el, a terv saját adataival.

### Döntés
1. **Minden hideg tervoldalon** (`/p/<token>`, a kérdés-blokkos lap) a megrendelő-sáv „Tetszik a terv?” helyén „Mit kap? · 1 perc” gomb áll. A videó egyszer magától is felugrik, munkamenetenként egyszer: **2026-12-12 óta (tulaj: „túl gyorsan jön fel… a foglalási rész után kéne”) akkor, amikor a Foglalás-rész alja már a képernyő felső felébe ért (végigolvasta), és legkorábban 20 mp után**; Foglalás-rész nélküli lapon a régi ~1,2 képernyő a mérce.
2. **Csak a terv saját adata, leadenként 0 token.**
   - A szerverről jön (`offerVideoEntry`): a név, a település, a lead piacának első javasolt saját domainje (ugyanaz a szabály, mint a domain-lépésben) és a kész nyitókép-képernyőkép (renderelés kérésre soha).
   - A lapról olvassa a videó: a fotókat, a valódi foglalási naptárat (klónozva, a lap saját stílusával) és a minta-árat a lap pénznemében.
   - Ha nincs település, domain vagy foglalási modul, nincs videó.
3. **Mérés a meglévő eseményfolyamban.** A `track()` → `mock_event`, `video_*` típusokkal (lásd a README 7. pontját). Új végpont és migráció nincs, a `?sajat=1` nézet nem mér (ADR-0327). A lead Tevékenység-lapja olvasható feliratot mutat, a riport Viselkedés-lapja a tölcsért:
   - elindítók (magától / gombbal);
   - jelenetenként hányan jutottak el addig és hányan zárták be ott;
   - végignézők, medián idővel;
   - a bezárás módja;
   - gombnyomás a végén.
4. **Zene:** CC0 („City Sunshine”, FreePD), statikus fájl, a nyilvános szerver bájttartománnyal szolgálja ki.

### Visszafordíthatóság
🔄 Olcsó. A szerver `offerVideo` mezője nélkül a gomb sem jelenik meg, a sáv a régi. Az események
megmaradnak a `mock_event`-ben.

### Elvetett alternatívák
- **Beágyazott videó a lapon (B változat):** a tulaj az átfedést választotta.
- **Leadenként renderelt mp4:** gépidő és tárhely leadenként, a naptár pedig nem a lap élő naptára lenne.
- **Kódból generált zene:** a tulaj kétszer elutasította („vállalhatatlan”).
- **Kitalált foglalási naptár a videóban:** a tulaj: „itt nincs a mockban ilyen”.
