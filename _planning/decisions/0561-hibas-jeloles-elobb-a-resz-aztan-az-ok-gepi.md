## ADR-0561 — „Hibás” jelölés: előbb a rész, aztán az ok gépi kóddal; a tulaj által elutasított főkép annál a leadnél többé nem nyit

**Dátum:** 2026-12-03 · **Állapot:** elfogadva (a tulaj jóváhagyta a tervet 12-03 11:58 körül, a koordinátor cit96bd8170 közvetítésével)
**Kiegészíti:** ADR-0537 (a „Hibás” jelölés), ADR-0550 („Javítva” csak mért javítással)
**Terv (kontraktus):** `assets/design-refs/console/hibas-reszek/` (README + működő mock)

### Kiváltó ok

12-03-án a tulaj egy Tonković-terven a „Megjelenés / elrendezés hibás” kategóriát jelölte. A javító ezt a sablonra és a
színvilágra értette, és újra-skinelt. A tulaj szava (11:33): „NEM A SZÍNVILÁG… A KÉP / MEGJELENÉS”, vagyis egy kép volt a
csúnya. A kilenc régi kategória közül több (Megjelenés, Kitalált vagy hibás szöveg, Hibás név / cím / adat) nem mondta
meg, HOL a hiba, és a javító-út szövegből találgatott. Ugyanezen a napon 38 újrasorolt jelölésből 20 ugyanazzal a
nyitóképpel tért vissza, mint amit a tulaj rossznak jelölt (ADR-0550 mérése).

### Döntés

1. **Előbb a rész.** A panel „Melyik részen?” kérdése hat részt kínál: Főkép · Többi kép · Szállás / szobák · Szöveg ·
   Címzett / e-mail · Egyéb. Sablonra vagy színvilágra érthető szó („Megjelenés”, „stílus”) a panelen nem lehet.
2. **Utána a rész saját rövid okai, gépi kóddal** (`<rész>.<ok>`, pl. `hero.appeal`, `contact.portal`). A tárolt
   jelölés (`fix_mark.categories[]`) a kódot (`reasons`) és a feliratot (`tags`) is viszi; a javító-csomag
   (`fix-marks.mts pending`) kódot és állomást (`routes`) ad ki. A javító-út a kódot olvassa, a feliratot soha.
   A kód → állomás · szabálytípus tábla a terv README-jében és a `FIX_PARTS` regiszterben él (egy forrás).
3. **Minden kijelölt résznél ok vagy egy sor szöveg kötelező**, az Egyébnél a szöveg; a szerver ugyanezt ellenőrzi
   (`checkFixMark`: none · other · reason:<rész>), a lap a hiányzó rész dobozát pirossal jelzi.
4. **A tulaj által elutasított főkép annál a leadnél többé nem nyit** (koordinátor 12-03). Forrása a „Főkép” rész
   kijelölt képe (a terv saját kép-URL-je). Ha a tulaj a pipát leveszi (a kép jó, a hiba máshol van), semmi nem tiltódik;
   a 12-03 előtti, kód nélküli jelölésnél a terv(ek) nyitóképe, amelyiken a tulaj látta. A render-kapu (`renderGateFor`) ezt a gyorsítótárazott ítélet ELŐTT nézi, mert a jelölés a pass után
   jön, a lapfájl pedig nem változik: a terv „nyitókép: a tulaj „Rossz főkép”-nek jelölte” okkal bukik, a hiba a kép
   URL-jét nevezi meg, így a lánc újrapróbája kihagyja, és a következő jelöltet veszi a mércén át. Ez minden jelölésre
   ugyanígy fut, nem leadenkénti kézi csere.
   **Kivétel:** a csak „rossz kivágás” (`hero.crop`) jelölés nem tilt: a kép marad, a kivágása változik (ADR-0550 ⑥).
5. **A régi jelölések** (12-03 előtt, kód nélkül) a régi feliratukkal látszanak a „Javítás alatt” listában.
6. **A tanulság (új szabály) a kép-szintű jelölésekből jön**, nem találgatásból: a Tonković-féle „előtér-asztal” címke
   vak mérésen nem választott szét (a 148 várakozó nyitóképből 9 kapott legalább akkora pontot, vegyesen jó képek),
   ezért arra szabály nem készült; a tiltólista (4.) a sort mégsem hagyja beragadni.

### Mérés

- Működés-próba (Playwright, a valódi `fixPanel` + CSS + szkript, 390 px és asztali): 42/42 — rész nélkül, ok nélkül,
  szöveg nélküli Egyéb nem küldhető; a „→” sor csak a kiválasztott okhoz jelenik meg; elküldve a szerver a kódokat és a
  kijelölt kép-URL-eket fogadja el; Esc / Mégse bezár; JS-hiba 0.
- Élesen mérve (12-03, csak olvasás): 58 jelölés, ebből 56 főképes, 12 csak kivágás (ezek nem tiltanak). A maradék
  jelölések leadjei közül **18 várakozó fő terv ma is a tulaj által rossznak jelölt képpel nyit** (2 a jóváhagyási
  lapon): ezek az élesítés után a kapun buknak, és a lánc a következő jelöltet adja. A tiltólista a 12-03 előtti
  jelölésekre is érvényes (a kép nélküli jelölésnél a látott terv nyitóképe tiltódik).

### Kiegészítés 12-04 — a mozgástól elmosódó főkép (ugyanez a land)

**Kiváltó ok.** A tulaj (12-04 09:35) a Gabriella Vendégház tervén ezt írta: „Ezt a típusú hírőképet se akarom egyesével visszaküldeni, hogy szar,
elmosódott a mozgás miatt”. A nyitókép a könyvtári landscape-balaton-15227988 volt, térhatással: a fűz ágai az ég előtt hullámos
csíkokra estek szét.

**Döntés.** A mozgás okozta elmosódás gépi mérce (`media/depthSmear.ts`). A mérce a térhatású nyitókép shaderét
(`engine/depthHero.ts`) másolja CPU-n, a mozgás 4 szélső fázisában, asztali 16:9 és mobil 390×844 kivágásban. Azt nézi, hány
képpontnál nem áll be a mélységkövetés: ezeken az utolsó lépés még több mint 0,12-t változtat a szürkeértéken. Ha ez a képpontok
legalább 6%-a (`SMEAR_MAX`), a kép „a mozgás miatt nagyon elmosódott”. Laplace- vagy élességarányt szándékosan nem mér: a 318 élő
borítón mindegyik 0,94–1,00 lett, mert a csíkok ugyanolyan élesek, mint a fotó, csak szétesnek.

A mérce három helyen fut, ugyanazzal a küszöbbel:
1. **Térhatás-ág** (`depthArm.withDepthArm`). Az elmosódó borító nem kap mozgást (`skip:smear`). Mozgó nyitóképes sablonon a
   render-kapu álló-hős szabálya ezután a kép URL-jével buktatja a tervet, a lánc pedig a következő képet veszi. A `skip:smear`
   bekerül a `STILL_HERO_ARMS` közé, vagyis az ilyen terv nem számít késznek.
2. **Render-kapu** (`renderGateFor`, a gyorsítótár előtt, mint a tulaj által elutasított főképnél). Ha egy már kész terv
   térhatású borítója elmosódik, a terv „nyitókép: a mozgás miatt nagyon elmosódott …” okkal bukik, a kép URL-jével. Így lekerül
   a lapról, és a lánc újrapróbája a következő képet adja. A mérés térképenként és folyamatonként egyszer fut.
3. **Tárfelvétel** (`photoSmearWhy`: a mélységtérképet maga számolja, semmit nem tárol). A könyvtári build-be és a
   hero-barren-checkbe a tár gazdája (cit1d37b0be) köti be.

A Hibás-panel „Főkép” okai közé bekerül az **„elmosódik a mozgástól”** (`hero.motion` → Render-kapu · mozgás-elmosódás mérce).

**Mérés (12-04).**
- **Kalibrálás:** a 318 akkor élő térhatású borító (ebből 175 a tulaj lapján), a szimulált képkockákat szemmel is megnéztem.
  - Rossz (biztosan elmosódott): a tulaj mintája 0,138; erkélykorlát 0,107; korlát borospoharakkal 0,098.
  - Gyenge (kettőző pohár, illetve baluszter): 0,062 és 0,066.
  - Tiszta (nyírfa ház előtt, szőlőlevél): 0,052 és az alatt.
  - Összesen: jó 301 · gyenge 12 · rossz 5.
- **A lapon:** 412 terv, mind térhatású. Ebből **20 terv (11 lead) bukik**: 14 terv a fenti könyvtári képpel, 6 terv saját fotóval
  (Hotel Bella Vista, Hostel Sveti Rok, Nagydombi Vendégház).
- **Vak mérés:** 40 új saját fotó, egyiket sem láttam korábban, a mélységtérképet frissen számoltam.
  - Jó (< 0,045): 37.
  - Gyenge (0,044 és 0,055): 2. Enyhe kettőzés egy kerítés tetején és egy korláton; ezek átmennek.
  - Rossz (0,072): 1. A hinta kötele és a lépcsőkorlát kettőzik; ez bukik.
  - A horvát minták letöltése nem sikerült, ezért a vak minta csak magyar fotókból állt.

**Javítás 12-04 délután (élesítés után mérve).** A 9b6843fa után a 20 elmosódó terv továbbra is „pass” ítéletet viselt.
Az ok: a tulaj lapja (`cachedRenderGate`) és az újrakapuzó kör (`mockRefresh.currentVerdict`) csak a tárolt ítéletet olvasta,
a gyorsítótár előtti ellenőrzéseket (elutasított főkép, mozgás-elmosódás) csak a kiküldés futtatta. Ugyanez a rés a tulaj által
elutasított főképre is érvényes volt.

A javítás: az újrakapuzó kör minden tárolt „pass”-ra lefuttatja ezeket az ellenőrzéseket (`preCacheFail`), böngésző nélkül.
A bukást ítéletként tárolja, így a terv lekerül a lapról, és a lánc újrapróbája jön. A mérés eredménye a terven marad
(`inputs.heroSmear`: térkép, szabályverzió, ok), ezért minden képet egyszer mér. Új térképből egy körben legfeljebb 30-at mér,
a többi a következő körre marad.
