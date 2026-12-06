## ADR-XXXX — Választási / reklám-molinó, óriásplakát, nagy felirat soha nem kerül oldalra (tárolt képre és kész tervre is)

**Dátum:** 2026-12-06 · **Kérte:** minőség-koordinátor (citbc687ce9) a Koordinátor 2-n át (cite6addd91) · **Státusz:** elfogadva

### Kiváltó eset
Az Illaberek Panzió (Eger) tervének sávképén („Ha Egerbe utazik…”) olvasható pártpolitikai molinó volt („Habis László ·
FIDESZ-KDNP”). A kép egy tárolt Wikimedia-településkép (Jókai utca), több terven is szerepelhet. Hírnév-kockázat.

### Döntés (általános szabály, nem egri folt)
1. **Egy predikátum:** `src/media/signage.ts` — a helyi CLIP-lenyomat molinó/óriásplakát/transzparens/nagy felirat címkéinek
   tömege (`signageLabels.json`, kontraszt: település- és tájjelenetek). `SIGNAGE_MAX` fölött a kép nem kerül oldalra.
2. **Választó + kapu:** a településkép-szabály (`townPick.townVerdict`) ezzel kezd — a választó nem veszi fel, a render-kapu
   (`judgeTownPicture`: nyitókép és sávkép) elbuktatja, a lánc a következő képre lép.
3. **Tárolt készlet:** a diszpécser lépése (`mockRefresh.markSignagePictures`) minden tárolt településképet egyszer megnéz
   (`stats.signRules`), a tulaj lapján álló tervek településeivel kezdve; a molinós kép jelölést kap (`TownPick.sign`), a
   készlet egyik oldalnak sem adja (`townCurated.townHeroesOnly`).
4. **Kész tervek:** minden várakozó terv, amely jelölt képet mutat, `inputs.deadPhotos`-ba kapja + településkép-újraválasztás;
   a frissítés kiveszi és a következő képet veszi. **A tulaj Mehet-je MARAD** (koordinátor 12-06, ahogy a tulaj a Baracs
   Pusztánál döntött): csak a feliratos kép cserélődik, a jóváhagyás átöröklődik az új fájlra (`ownerApprovalCarried`), a
   terv újra átmegy a gépi kapun, és utána a tulaj újabb jóváhagyása nélkül megy a küldési sorba; ha a kapun nem megy át,
   a következő újrarendereléssel a jóváhagyás elévül, és az ajánlat visszaesik a lapra.
4b. **Kiküldött tervek:** a már kiküldött linken álló jelölt kép ugyanígy deadPhotos-ba kerül, és a kiküldött-terv frissítő
   (`sentPlanRefresh`) újra esedékesnek veszi: ugyanazon a linken cseréli, új megkeresés nélkül. Élesen 12-06: 8 terv
   (4 lead, mind az egri kép).
5. **OCR nem viszi:** a helyi Tesseract (eng fast) az egri molinóból semmit nem olvas, kivágva sem (mérve 12-06) — ezért CLIP.

### Mérés (2026-12-06, élesen csak olvasva)
- **Előtte:** mind a 2 780 tárolt településkép (town_photo_set hősök + galéria) lenyomata. `SIGNAGE_MAX` 0,5 fölött **3 kép**:
  az egri kampánymolinó (0,85), a szigligeti vár feliratos ismertető táblája (0,57), egy miskolci óriásplakát (0,55).
  Ezeket **48 várakozó terv** mutatja (37 az egri kép), ebből **9 a tulaj lapján**, **14 tulaj-jóváhagyással**.
  A régiótár 165 tájképe: max 0,24, egyik sem érintett.
- **Vak ellenőrzés:** a küszöböt az egri kép adta; a többi 2 779 képet senki nem nézte meg előre. A 3 elutasított közül
  3 jogos (téves tiltás 0). A küszöb alatti 24 legmagasabb (0,49–0,22) szemmel nézve: molinó / plakát 0; kis olvasható
  felirat 2 (útjelző tábla, kerékpár-márkanév). A kis feliratot a CLIP nem választja el a tiszta képtől (0,33-nál már
  tiszta strand- és mezőképeket vágna), ehhez szövegdetektor kell.
- **Utána:** a deploy után a lánc lépése (markSignagePictures) jelöli a 3 képet, a 48 terv deadPhotos-t kap és újrarenderelődik,
  a várt érték 0 molinós kép a lapon. A diszpécser napló-sora: `molinós településkép: {…}`.

### Kapu
`scripts/signage-check.mts` (land-blocking, pre-commit): a szabály, a két valós minta (Eger, Miskolc) elutasítva, a tár
tájképei nem, és a bekötés.
