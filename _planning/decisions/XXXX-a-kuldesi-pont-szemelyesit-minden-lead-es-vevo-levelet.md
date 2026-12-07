## ADR-XXXX — A küldési pont személyesít: minden lead- és vevő-levél az ország személynevével és postafiókjából

**Dátum:** 2026-12-07 · **Döntött:** tulaj (riadó 10:19, „jézusom ez micsoda”; a kiküldés-koordinátor közvetítésével) ·
**Kiterjeszti:** ADR-0580 (minden ország saját személynévvel és postafiókról)

**Kontextus.** 12-07 10:13-kor az önkiszolgáló előnézet-kérésre küldött „Kész az ingyenes előnézete” levél
(`src/email/mockRequestEmail.ts`) a régi sablonnal ment ki: „Citoviso <info@citoviso.com>”, „A Citoviso csapata”,
csupasz kiemelt link, régi kinézet. Az ADR-0580 a hideg sáv leveleire szólt; a platform-sávon induló lead- és
vevő-levelek (előnézet-kérés, belépés, próba-értesítők, rendelés, számla, válasz…) kimaradtak.

**Döntés.**
1. **A küldési pont dönt, nem a levéltípus** (`src/email/sender.ts` `personalizeMessage`, a `PersonalSender` minden
   adaptert beburkol a `getEmailSender`-ben): minden `platform` közönségű levél, amelynek címzettje lead vagy vevő —
   az építő megadta az országot, vagy a cím egy prospect / próba / tenant-felhasználó / előnézet-kérés címe —, a hideg
   sávra kerül az ország kódjával; onnan a kijelzett név az ország személyneve, a cím az ország postafiókja, és név
   vagy postafiók nélkül a levél NEM megy ki (ADR-0580). Egy új levéltípus így magától ide esik.
2. **Kivétel:** a vendég-levél (a tenant vendégeinek, `audience: "guest"`) és a nekünk szóló levél (riasztás,
   összesítő, operátori értesítés, tesztminta — `party: "house"`). Ismeretlen címzett (nem lead, nem vevő) változatlan;
   a címzett-keresés hibája a levelet nem állítja meg (egy ház-riasztás nem halhat el egy DB-akadáson).
3. **Előnézet-kérés levele:** a jóváhagyott keretben (`platformMail`), az ország személyének aláírásával, a kódos
   `<címke>.citoviso.com/<kód>` linkkel (`previewLink`; ehhez a lead+terv prospectet kap kontakt-cím nélkül, így a
   hideg sor sosem küld rá; kiküldéskor a prospect bélyegei). Ország-név nélkül a kérés `sender_missing` jelzéssel vár.
4. **Kapu:** `country-sender-name-check` ④ (land-blocking) a küldő-függvényen mér: ország nélküli új levél lead / vevő
   címzettel → az ország neve és a hideg sáv; ház / vendég / idegen címzett érintetlen; név nélkül nem megy; a
   `getEmailSender` minden ága a `PersonalSender`-rel kezd, és a `src/`-ben nincs más levélküldő.

**Nyitott (a tulajé):** a vevőnek szóló rendszerlevelek (számla, belépés, megújítás…) feladója mostantól az ország
személye, de a szövegük aláírása marad „A Citoviso csapata” — ha a tulaj személyes aláírást kér ott is, levéltípusonként
kell átírni.
