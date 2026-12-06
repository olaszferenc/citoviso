## ADR-XXXX — A rács-töltelék MINTA-jeles és típushű; a helyiség-kártya előbb saját belső fotót kap

**Dátum:** 2026-12-06 · **Döntött:** Minőség-koordinátor (citbc687ce9), brief `koord-20261206/sub-racs-szobafoto.md`; a tulaj 11-27-i „mock = terv, tölts” elve alapján · **Megvalósítás:** CIT SUB cit7bf73816

### Mi volt a baj (QA vak benchmark, 12-06: 470 ítélet, 386 hibás)
1. **text.invented — 271:** a Parallax „Amit kínálunk” / „Što nudimo” rácsa jel nélkül töltötte fel magát a standard négyessel (wifi, konyha, parkolás, terasz). A vendég ezt a ház kínálatának olvasta. Szállodánál, fogadónál és kempingnél még „Teljesen felszerelt konyha” is szerepelt benne.
2. **rooms.photo — 91:** a helyiség-kártyák közül csak a Hálószoba kapott saját fotót, a Nappali, a Konyha és a Fürdőszoba stockot, miközben a galériában más saját belső fotó is látszott. Ennek az oka: a konyha- és a fürdő-kártya csak a vision `subject` mezőt olvasta, az új tervekben viszont ez a mező üres, és csak a helyi `kindLabel` van meg.

### Döntés
1. **A töltelék mindig jelölt** (`src/engine/templates/parallax.ts`): a nem forrásból jött csempe MINTA/UZORAK jelet kap, a szakasz alján pedig ez a mondat áll: „Minta — a tényleges szolgáltatásait Ön jelöli be.” A rács nem marad el, és nem zsugorodik.
2. **A típusnak ellentmondó töltelék jellel sem jelenik meg** (`src/engine/standardFill.ts`, `standardFillFor`):
   - konyha nem kerül a rácsba, ha a név hotelt, szállodát, szállót, panziót, fogadót, motelt vagy hostelt mond, ha a név éttermet vagy vendéglőt tartalmaz, kempingnél, illetve ha `sampleUnitKind = rooms`;
   - kempingnél a klíma, a TV, a hűtő és a kávéfőző sem jelenik meg;
   - a forrás által tagadott típus (`sampleAmenityDeny`) sem jelenik meg.
   A Felszereltség modul-blokk ugyanezt a szabályt használja.
3. **Helyiség-kártya** (`templateKit.spaceRooms`):
   - előbb a kártya fajtájához illő saját fotó jön (a vision-ítélet vagy a helyi címke alapján);
   - utána a háló, a nappali és a konyha kártya általános saját belső fotót kap, illetve a szomszédos tér fölös fotóját (nappali ↔ konyha, kanapé → háló);
   - csak ezek után jön a jelölt stock.
   Más térhez kötött fotó (ágy, WC) soha nem kerül másik kártyára. A Fürdőszoba csak fürdőnek ítélt fotót kap. A Terasz jelölt illusztráció marad, mert a vak futásban a helyi „erkély asztallal” címke egy beltéri étkezőn ült, és egy általános szoba a Fürdőszoba-kártyán étkező volt.

### Őr
`scripts/racs-szobafoto-check.mts` (land-blocking, pre-commit). Az `--self-test` a régi viselkedést várja, és pontosan 3 bukást követel.

### Vak mérés
24 új, a QA által még nem ítélt éles terv, helyben renderelve. Összetétel: HU 16, HR 8; parallax 16, wordmark-grow 5, gate-opening 3; 5 kép nélküli; szálló, fogadó, hotel, panzió, kemping, camper. Összevetve az `origin/main` kódjával:
- **text.invented:** régen 16/16 parallax rácsban volt jel nélküli töltelék, és 9 tervben konyha állt típus-ellentmondással. Most: **jó 24 / gyenge 0 / rossz 0**.
- **rooms.photo** (17 helyiség-kártyás terv):
  - régen 12 tervben csak 1 saját borító volt, és a Nappali/Konyha stock maradt, miközben saját belső fotó látszott a lapon;
  - most **jó 10 / gyenge 7 / rossz 0**: háló, nappali és konyha mindenhol saját, ahol van saját fotó;
  - a 7 gyenge esetben a Fürdőszoba (fürdő-fotó nélkül) és a Terasz szándékosan stock, miközben más téren készült saját fotó látszik a galériában.

### Visszafordíthatóság
🔄 Render-idejű szabály, egy rerender visszaállítja. Élő (tenant) oldalt nem érint.
