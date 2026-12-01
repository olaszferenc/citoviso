# Kopár szikla és hegyfal nem főkép (Vis, Makarska) — 2026-12-01

SUB `cit1d37b0be`, koordinátor `cit96bd8170`, brief `~/rc-briefs/hero-kopar-szikla-vis-20261201.md` (+ a koordinátor Makarska-bővítése). Döntés: ADR-0533 (`_planning/decisions/XXXX-hero-kopar-szikla-hegyfal-nem-nyit.md`).

## Diagnózis (élesen, csak olvasva)
- **Vis:** `town_photo_set` vis = `tier none`, üres. A jóváhagyó lap Vis-i sorai közül az Apartmani Luan és az Apartman Vojković (és Makarska / Villa Marina) alap hőse: `landscape-coast-c83500ec984` (kopár karsztcsúcs az ég előtt). A Maricin most és az EllaVis hőse: `landscape-coast-ce415b40713` (kőhalom, földút). A stock-tárra képtartalmi szabály nem futott.
- **Makarska:** a hős a `Makarska IMG 8341` (fókusz 100/100, a bíró szerint „jó”). A bíró a 2,4 : 1-es sávot és a telefont látta. A Parallax asztali képernyője (~1,5 : 1) szinte a teljes képet mutatja: felül a Biokovo, alul a település a cím alatt. Ellenőrizve ui-shot-tal a La Stella tervén.

## Javítás
Lásd az ADR-t: `heroRegions.ts` (csempénkénti CLIP-régióarány, 3 nézet), a bíró harmadik vágata, a választó előszűrése, a stock `heroBarren`, a render-kapu v21, `markBarrenHeroPlans` a várakozó tervekre, a készlet `barren` jele és a visszaküldés a frissítő-sávba.
- A CLIP-szövegcímkék beágyazása helyben készült: `@huggingface/transformers` tokenizálóval + a Xenova `text_model_quantized.onnx`-szel, a repó `onnxruntime-node`-jával. Ellenőrizve: a meglévő `townPickLabels.json` címkéit 0,999-es koszinusszal adja vissza. Az eszköz a repón kívül volt (scratchpad), a repóba csak a kész JSON került.

## Kalibráció (12-01, 29 település + 18 stock + Makarska / Rukavac / Komiža)
- A kalibráló minta élesről, véletlen sorrendben: 29 település-hős (HR + HU) + 18 stock-tájkép + Makarska / Rukavac / Komiža. A gép terhelése miatt nem futott végig mind a 100 tervezett.
- Kiszűrve, és saját szemmel is gyenge vagy rossz:
  - Makarska IMG 8341: a cím fölött hegy + szikla 57 %, település 33 %;
  - Kučište: keskeny település-sáv a hegy alatt;
  - Loviště: légifotó, kicsi település;
  - Komin: kopár karszthegy a cím fölött.
- Átment, és jó: Komiža (zöld hegy), Zaostrog, Hvar, Zlarin, Splitska, Jelsa, Bol, Sinj, Fonyód, Siófok, Budapest stb.
- Határeset, átment: Baška Voda (a Biokovo a felső 40 %-on, de a település a kép nagyobb fele).
- Hangolás:
  - külön „hegy” osztály kell: a „rocky mountain slope” címke a zöld hegyeket is sziklának vette (Komiža 27 %);
  - a település-küszöb 20 → 15 % (Tihany apátsága hamisan bukott);
  - tengerparti tájon a víz-feltétel csak település nélküli képre vonatkozik (Donje Selo faluképe hamisan bukott);
  - a táj-küszöb 50 → 40 % (a síkvidéki és a balatoni stock nagy ege miatt mind bukott volna).

## Vak mérés
- Minta: 28 eddig nem látott település élesről (18 HR: 12 tengerparti, 6 belső; 10 HU: vidék, város), a kalibrálótól elkülönítve. Értékelés: amit a lap a szabály után ténylegesen mutatna (a kiszűrt hős helyén a készlet következő képe, ha az is bukik, az alap hős), saját szemmel.
- **Előtte** (élesen tárolt hős): **10 jó · 11 gyenge · 7 rossz**. A rosszak:
  - a Krk kopár öble négy településnél (Ivan Dolac, Mirca, Okrug Donji, Vrbanj);
  - Budaörs fehér sziklás dombja;
  - Mimice és Tučepi: a Biokovo-fal.
- **Utána:** **10 jó · 17 gyenge · 1 rossz**.
  - 10 hős kiszűrve. Mimice a készlet következő képére lépett (Biokovo-part tengerrel, gyenge). A többi az alap hősre lépett: tengerparti stock (`c41c10fecb7`, `c570ed6ff2c`), illetve domb / falu.
  - A megmaradt rossz a Vrbanj: a 200 km-re lévő Krk kopár öble régióképként. Belső (nem tengerparti) település, így a táj-szabály átengedi. Az ok a régió-távolság (koordináta nélküli kép). Ezt ez a szabály nem fogja: nyitott (lásd lent).
- Stock: lásd a manifest `heroBarren` jeleit. A tengerparti tárból 2 kép marad (`c41c10fecb7`, `c570ed6ff2c`). Kiesik: `c83500ec984` (a Vis-i kopár csúcs), `ce415b40713` (kőhalom), `c7bf098f622` és `cd750c37724` (szinte csak ég és víz); a síkvidékiből `1095831` és `c606bee65ee` (ég ≥ 50 %), egy marad, mögötte a falusi tár.

## Nyitott
- Régióképként távoli táj (Vrbanj ← Krk öble, ~200 km, koordináta nélkül): a ≤ 60 km-es régió-szabály csak koordinátás képre fut.
- A tengerparti alap hősből kevés kép marad (lásd fent). Több tengerparti stock kell (a `stock-build` névlistájába; a szabály magától mér).
- A gép terhelése (load 25–31) miatt egy kép mérése ~40 s volt a dev-gépen; élesen (8 mag) gyorsabb, a karbantartó percenként legfeljebb ~40 tervet néz.
