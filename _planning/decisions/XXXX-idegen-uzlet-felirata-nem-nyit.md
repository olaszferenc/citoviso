## ADR-XXXX — Idegen üzlet felirata nem nyithat oldalt, sem saját képen, sem tárképen (2026-12-07)

**Kérés:** minőség-koordinátor, 2026-12-07. Előzmény: az ADR-0585 vak mintájában egy belvárosi apartman nyitóképe a földszinti „CENTRAL ÉTTEREM” homlokzata lett volna.

**Miért kellett új olvasó:**
- A CLIP molinó-szonda erre a képre 0,01-et adott.
- A meglévő Tesseract (dokumentum-olvasó) semmit nem olvasott el a képen, 2400 px-en és ritka-szöveg módban sem.

**Döntés:**
1. **Jelenetszöveg-olvasó** (`src/media/sceneText.ts`):
   - PaddleOCR PP-OCRv4 szövegdetektor (4,7 MB) és PP-OCRv3 angol felismerő (9 MB), ONNX formátumban, onnxruntime-node-dal, helyben. Licenc: Apache-2.0, költség: 0.
   - A modell nincs gitben. Letöltés rögzített sha256-tal: `scripts/scene-text-model-fetch.mts`. Ezt **élesen is le kell futtatni**, különben a szabály nem olvas, és nem is tilt semmit.
2. **Az ítélet** (`src/media/foreignSign.ts`, tiszta függvény, képenként egyszer olvasva, gyorsítótárazva):
   - Nem szállás jellegű üzletszó nagy betűvel (étterem/restoran, kávézó, pizzeria, bank, patika/ljekarna, bolt/shop, utazási iroda, copyright…) → idegen. Kivételek:
     - a lead neve maga üzletet nevez meg, összetett szóban is („Borbár”, „Kávézó”);
     - szálloda vagy panzió jellegű lead saját vendéglátóhelye (étterem, bár, kávézó).
   - Szállásszó (hotel, villa, apartman, panzió…) → idegen, ha a felirat többi szava nem a lead saját neve. A leíró szavak („4 bedroom villa”) nem számítanak névnek.
   - Tárképnél és településképnél nincs saját név: minden üzlet- vagy szállásfelirat idegen.
   - Az ékezetek nélkül olvasó felismerő miatt a hosszú szavaknál egy betű eltérést elnéz; a rövid szavakat (bar, bank) csak biztos olvasásnál fogadja el.
3. **Bekötés:**
   - **Képválogató** (`photoCurate`): a feliratos saját kép nem nyit, a következő átmenő saját kép jön; ha nincs ilyen, a létra (település → alap hős).
   - **Render-kapu:** a tárolt `pass` előtt nézi a nyitóképet, csak a gyorsítótárból olvasva, hogy a tulaj lapja ne várjon modellre.
   - **Tárépítő:** a feliratos tájképet megjelöli (`markForeignSigns`).
   - **Söprés** (`markForeignSignPlans`, diszpécser): a várakozó és a kiküldött tervekre. Egy terv nyitóképenként és szabályverziónként egyszer kerül sorra. A tulaj Mehet-je marad (`foreignSignSwap`), a kiküldött terv ugyanazon a linken frissül. Napló: `_foreign-sign.jsonl`.

**Mérés (12-07, éles adat, csak olvasva, az OCR helyben futott):**
- Első minta, 300 nem látott saját nyitókép (220 HU, 80 HR): a Villa Nera utazásiiroda-vízjelét tiltja, ez jó. A lead saját kávézójának feliratát átengedi.
- Tulaj lapja: 237 saját és 147 településképes nyitókép. Az első futás 2 téves tiltást adott, ezek a kivételek most kezelik:
  - portál-felirat egy saját villán („4 bedroom villa”);
  - egy szálloda saját „ÉTTEREM” felirata.
- 467 véletlen településkép: 1 kép tiltva, 3 terv használja („PATIKA / GYÓGYSZERTÁR” homlokzat), helyes tiltás.
- Tárkép: 152 tájképből 0.
- Második vak minta, 258 nem látott kép (fele HR): az első futás 1 téves tiltást adott (egy borbár saját „WINE SHOP&BAR” felirata). Ebből lett az „a lead neve maga üzlet” kivétel; utána 0 tiltás.
- A végleges szabály a mért halmazokon: 3 helyes tiltás (CENTRAL ÉTTEREM, utazási iroda, PATIKA), 0 téves.
- A javítás közben talált 3 téves tiltást már nem lehet vaknak tekinteni.
