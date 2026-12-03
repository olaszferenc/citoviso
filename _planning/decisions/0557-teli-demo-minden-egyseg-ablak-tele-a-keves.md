## ADR-0557 — Teli-demó: minden egység-ablak tele, a kevés saját képes terv is mehet

**Dátum:** 2026-12-03 · **Döntött:** a tulaj (a koordinátoron, cit96bd8170 át: 14:33, 14:40, 16:3x) · **Előzmény:** ADR-0553 (a szállás → helyiségek)

### Mi volt a baj
- Jáde Panzió (Budapest): a VALÓS egység („Ikerszoba közös fürdőszobával”) részletek-ablakában 1 kép volt, alatta „Ehhez az egységhez még nincs leírás és felszereltség megadva.” A tulaj: „ez még így nem techdemo… nincs feltöltve a szoba galéria”.
- A vezérelv (14:40): „nem a valósághűség a lényeg, hanem hogy lásd, hogy hú bazmeg, itt mindent be lehet állítani.” A minta-jelölés a jogi őrszem, nem ok a kihagyásra.
- A „kevés saját kép a tervben” szűrő 134 sort tartott a lapon kívül (éles mérés 12-03 16:40: 90 terv 0, 41 terv 1–4 saját fotóval). A tulaj 16:3x-kor igent mondott rájuk.

### Döntés
1. **Egység-ablak tele** (`templateKit.fullUnitRooms`, mock): minden egység ablakában ≥4 kép.
   - Elöl az egység saját képei, utána a szállás saját, a képelemzés szerint illő fotói (hálószoba / fürdő / konyha / nappali; a nyitókép soha).
   - A hiányt jelölt (vízjeles) stock tölti, az egység fajtája szerint: szoba = háló + fürdő, apartman/stúdió = háló, nappali, konyha, fürdő, az egész szállás = mind.
   - Leírás: a forrásé, különben a „Minta — ide kerül …” mondat. Felszereltség: a forrásé, különben a terek típus-listája „Minta-felszereltség” címmel.
   - A `sampleRooms` maga is ezen át adja a kártyákat, így minden sablon-út teli.
2. A tenant-admin üres állapot mondata („még nincs leírás és felszereltség megadva”) a mockon soha (`Room.filled`).
3. **Kapu (render-kapu v26, `unitWindowWhy`):** bukik, ha egy egység-ablakban 4-nél kevesebb kép van, vagy az üres-állapot mondat látszik.
4. **Kevés saját kép:** a teli renderelt terv (`MOCK_FULL_DEMO_SQL`, `inputs.roomsRuleAt` ≥ `2026-12-03-teli1`) átmegy a lap fotó-szabályán (`DISPATCH_PHOTOS_OK_SQL`).
   - A saját fotók elöl, a galéria hiányát a meglévő stock-töltés adja.
   - A nyitókép marad a render-kapué (saját, vagy helyhez kötött táj- / településkép, v24).
5. **Lánc:** a `MOCK_ROOMS_STALE_SQL` minden, a bélyeg előtti tervet újrarenderel (nem csak a szobalista nélkülieket). A lapon lévő terv marad; az élő Mehet áll (ADR-0549).
6. **Határ:** forrás nélküli HARD tény (szám, ár, díj, csillag, m²) valósként nem kerül be (§B.17).

### Vak mérés
24 új, eddig nem látott terv (HU 16, HR 8; valós egységes, egység nélküli, csak fajtát/darabszámot mondó, <5 saját képes):
- **jó 17 / gyenge 7 / rossz 0**.
- A gyenge mind HR lap: a minta-leírás még nincs lefordítva (Bábelre vár), ezért kimarad; kép és felszereltség ott is van.

### Visszafordíthatóság
🔄 Render-idejű szabály: egy rerender visszaállítja. Élő (tenant) oldalt nem érint.
