## ADR-0546 — Áteresztés: településképes nyitó a saját képek fölött, egy fotókészlet = részhalmaz, lánc-hiba újrapróbája generátor-verziónként

Dátum: 2026-12-02 · Kontextus: a tulaj lapján 38 jóváhagyható (tulaj: „miért van csak 18 jóváhagyandóm???”), brief `atbocsatas-napi150-20261202`.

### Mérés (élesen, csak olvasva, 12-02 21:5x)
JÓVÁHAGYÁSRA VÁR 356 sor → a lapon 38. Kumulált kiesés: fotó-kapu 134, kontakt nem igazolt 139 (ADR-0539, más szál), generátor-verzió 17, e-mail-tartás 13, render-kapu 15 (171 sornál nincs ítélet). Held „kimerült / lánc” okok: Kapunyitás-hiba 70, második terv different-inputs 55, „hibás képek nélkül kevés saját kép” 54, „kevés kép a lapon” ~65, ismétlődő szöveg ~30.

### Döntések (általános szabályok, egyik sem lead-specifikus)
1. **Fotó-kapu:** ≥ min saját képes mockon a mai választó-bélyegű településképes nyitókép `fallback` jel nélkül is átmegy (az ország kapcsolója nyitva). Ilyen lapot csak a „saját képek elbuktak nyitóképnek” utak gyártanak (kapu-újrapróba town lépése, nyitókép-mérce 11-30), a saját képek a lapon vannak, tehát nem a Zsejka-eset. A generátor és a frissítő mérce-ága mostantól jelöli is (`fallback: own-hero`). Mérve: 26 sor (HR 18, HU 8) csak ezen ragadt.
2. **Egy fotókészlet (§B.17):** a terv-pár akkor „ugyanazokból a képekből” való, ha a legszélesebb terv készlete tartalmazza a többiét (`samePhotoPool`). A kapu újrapróbája csak az egyik tervből veszi ki a bukott képet, ezért a bájtra-egyezés 55 tulaj-jóváhagyott levelet tartott a kiküldésnél véglegesen. A karbantartó lépés (`releaseAttachHolds`) ezeket visszateszi a sorba, CSAK ha mindkét mai fájlon a tulaj jóváhagyása áll (új jóváhagyást nem gyárt). Mérve: 53/55 menne.
3. **Lánc-hiba újrapróbája:** a „lánc-utánpótlás: az újragenerálás hibára futott” / „mindkét terv …” sor generátor-verziónként (MOCK_HEROFIX_STAMP) egyszer visszakerül az újragenerálásba; az új hiba a jegyzetbe írja a bélyeget. Mérve: 70 sor 11-27 reggel óta állt (a Kapunyitás → Névből növő tartalék aznap délután jött).
4. **Kevés saját kép marad:** ha a bukott képek kivétele a minimum alá vinné a saját képeket, a létra a településképes utat akkor is megnézi, ha nem a nyitókép bukott; ha a lap már mai településképpel nyit, a képek kimennek és a mért szám rögzül (nincs tartás). Mérve: 54 sor.

### Nem érintett
Kontakt-kapu (cit74042cf5), render-kapu áteresztése / ítélet nélküli sorok (cit1d37b0be), hős-választó.
