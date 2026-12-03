## ADR-XXXX — Üres nyitókép: a nem töltődő kép a render-kapu bukása, a hiányzó helyi kép elavulttá teszi a passt

**Dátum:** 2026-12-03 · **Állapot:** elfogadva (koordinátor cit96bd8170, a tulaj „Hibás” jelölései nyomán)

### Kiváltó ok
A tulaj 12-03-i jelölései a jóváhagyó lapon: Villa Lano („Fekete a Hero kép”), Fehér galamb, Homok Kincse, Sike
(„csak egy szürke kép a hero”), Mérföldkő („Fekete”). Mérve: mind a kivezetett `landscape-hills` könyvtári képre mutat
(a3e538f7 a fajtát kivezette, a fájlokat a deploy törölte). A terv akkor ment át a render-kapun, amikor a fájl még megvolt;
a cachelt pass csak a LAP mtime-jához kötött, így a kép eltűnése után is pass maradt. A lapon a sablon szürke/fekete
alapszíne vagy (img-nél) a hibás-kép tartalék-ikonja állt. Élesen (olvasva, 12-03): 104 várakozó terv hivatkozik nem
létező helyi képre, ebből 19 a tulaj lapján.

### Döntés
1. **A pass elavul, ha a lap hivatkozott helyi képe hiányzik** (`mockRenderGate.missingLocalAssets` /
   `missingLocalAssetsInHtml` — egy detektor, a Terv-oldali halott-kép jelölés is ezt hívja). A `cachedRenderGate` új
   `mockPath` paraméterével a lap azonnal lekerül a tulaj lapjáról, az újramérés elbuktatja, a lánc újratervezi.
2. **A tartalék-ikonnal kitöltött kép nem töltődött be**: a `data-cit-filled` kép (render.ts IMG_FALLBACK_JS) eddig
   betöltött képnek számított, mert a src már a placeholder data: SVG; és a hálózaton bukott kép akkor is „nem töltődik
   be”, ha a lap forrása nevezi meg (nem csak a slot-lista).
3. **„üres nyitókép” ok**: ha a telefon első képernyőjét kitöltő kép (a felső 60%-ban, ≥30% magas) nem töltődik be.
4. **Pixel-szórás mércét nem teszünk mellé**: a jó Glóbusz Sarok (égbolt) 65% sima blokkot mér, a szürke Homok Kincse
   79%-ot — nem választható szét biztonságosan; a betöltés-mérés mind az öt jelölt esetet fogja.
5. A `RENDER_GATE_VERSION` nem emelkedik: a szabály csak bukást ad, a régi passokat az 1. pont teszi elavulttá ott, ahol kell.

### Mérés
Teszt (helyben, a valódi auditMockFile-lal): Villa Lano, Fehér galamb, Homok Kincse → „üres nyitókép”; 6 véletlen jó
lapon lévő terv (parallax, saját és könyvtári kép) → egyik sem bukik a szabályon.

### Kiegészítés — „Javítva” csak gépi méréssel (12-03, a tulaj Hajdú ranch-lelete a koordinátoron át)
A Hajdú ranch „Javítva” felirattal ült a lapon, egy felfüggesztett szabály (ADR-0543 ②–③, ADR-0544) szövegével, miközben a
35-szörös búzamezős stock-képpel nyitott. Mérve élesen (12-03 11:05): 38 újrasorolt jelölésből 20-nál a fő terv ugyanazzal a
nyitókép-fájllal nyit, mint a jelöléskor; 12 a lapon „Javítva” (mind a javító ADR-0548-as jelölése — a vonzerő-sorrend
ugyanazt a fotót tartotta legjobbnak, és több jelölés „rossz kivágás” volt).
6. **„Javítva” csak mért javítással** (`fixMark.fixNotMeasuredWhy`, a jóváhagyó lap sora a kapu-pass mellett): „Rossz főkép”
   jelölésű lead csak akkor kerül vissza a lapra, ha a fő terv nyitókép-fájlja MÁS, mint a jelöléskori terv(ek)é (a fájlnév
   számít, a tervenkénti proxy-előtag nem); ha a jelölés csak „rossz kivágás” volt, ugyanaz a kép is mehet, ha a telefonos
   kivágás (`--cit-hero-fx/fy`) megváltozott. Különben „Javítás alatt” marad.
7. **A szabály szövege csak élő ADR-t nevezhet meg** (`fixMark.ruleTextWhyNot`): a `fix-marks.mts rule` elutasítja az ADR
   nélküli, nem létező vagy már nem élő ADR-re hivatkozó szöveget; a „Javítva” sáv és a jelölés-lista nem mutat olyan
   szöveget, amelynek ADR-je azóta nem élő. Nem élő: a saját fejléce visszavontnak / felfüggesztettnek mondja, vagy egy másik
   ADR címe felfüggeszti / visszavonja / kivezeti (részleges felfüggesztés is: akkor az újabb ADR-t kell idézni). Ma: 0080, 0509, 0543.
