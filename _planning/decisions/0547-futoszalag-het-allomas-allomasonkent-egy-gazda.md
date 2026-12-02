## ADR-0547 — Futószalag: hét állomás, állomásonként egy gazda, mérő szkript

- **Dátum:** 2026-12-02
- **Státusz:** elfogadva. A tulaj jóváhagyta 2026-12-02 este („Igen”, brief `~/rc-briefs/futoszalag-20261202.md`). Kérte: a koordinátor (`cit96bd8170`). Végrehajtotta: `cita715e15a` (mérőlap-kolléga).
- **Érinti:** új `scripts/futoszalag.mts` (mérő szkript, élesen csak olvas). A konzol „Futószalag” lapja §2b-terv; kód a tulaj jóváhagyása után készül.

### A helyzet
A tulaj szavai: „még mindig nincsen meg a production flow, hogy ami átmegy valamin, azon folytassuk a munkát. Nincsen sorba rendezve a katonáink. Hogyha kapnak egy feladatot, azt csinálják meg, és hogyha valamit megcsináltak, adják tovább. Hámozzuk a fingát… mint valami manufaktúrába.”

2026-12-02-én egész nap szűrés folyt (kontakt-kapuk, hős-kapuk), de senki nem felelt azért, hogy a nap végén a tulaj lapján legyen 150 jóváhagyható terv. A 11-27 óta „végleges” jegyzettel álló 70 sort senki nem próbálta újra.

### Döntés

**Állomások.** Minden állomás egy kimenetet ad tovább a következőnek:

| # | Állomás | Kimenet (ezt adja tovább) | Gazda (session) |
|---|---|---|---|
| 1 | Felderítés | új szállás-lead (kártya, pont, név, város) | `cit09f1d8f0` |
| 2 | Kontakt | igazolt e-mail (ADR-0539 bizonyítékkal) | `cit74042cf5` (kapu) + `cit97b73b2b` (e-mail nélküli utánpótlás) |
| 3 | Képek | a szállás saját fotói (Maps-galéria, 3 fiók) | `cit09f1d8f0` |
| 4 | Terv | 2 kész terv jó hőssel | `cit1d37b0be` (hős/jellemző kép) + `cit36a0a5b8` (hős-választó a saját fotókból) |
| 5 | Gépi kapu | a lapra engedett terv (render-ítélet) | `cit1d37b0be` |
| 6 | Tulaj | Mehet / Nem mehet ki / Hibás | a tulaj |
| 7 | Kiküldés | elküldött levél (150/nap: HU 100 + HR 50) | automata; elakadásnál `cit2fe66e73` |
| ↺ | Javítás | „Hibás” → általános szabály → vissza a 4-esre | `cit36a0a5b8` |
| ⚙ | Áteresztés | a teljes tölcsér; a szűk állomásra tesz erőt | `cit2fe66e73` |
| 📊 | Mérőlap | állomásonként: vár / ma továbbment / elakadt | `cita715e15a` |

**Szabályok (mindenkire):**
1. Minden állomásnak EGY gazdája van. A gazda felel azért, hogy a kimenete elérje a napi célt. A közös cél: reggelente legalább 150 jóváhagyható terv a tulaj lapján, a valódi `listPendingApprovals()` szerint.
2. Ami egy állomáson elbukik, OKKAL visszamegy az előző állomásra, és ott újra sorra kerül. Semmi nem állhat a sorban „végleges”, soha újra nem próbált jegyzettel.
3. A gazda a saját állomása sorát magától figyeli (háttér-figyelő, éjjel-nappal). Ha a kimenete a cél alá esik, vagy a sora nő, azonnal lép, nem vár jelzésre.
4. Új szabály vagy kapu csak akkor élesedhet, ha előtte élesen, csak olvasva megmértük, mennyi marad a lapon. A koordinátor ezt a számot kéri minden SHA mellé.
5. A tulaj nem kap állomás-részletet. A koordinátor a mérőlapot nézi, és a szűk állomásra tesz erőt.
6. A §2c marad: egy hiba = egy általános szabály; élesen kézzel semmit; jóváhagyás CSAK a tulaj Mehet-je.

**Jelentés a koordinátornak** (SendMessage), állomásonként naponta 08:00-kor és 20:00-kor:
`<állomás>: bejött N · továbbment N · visszaküldve N (ok: …) · vár N · cél N · teendő: …`

**Mérés.** A számok forrása `scripts/futoszalag.mts`: csak olvas (egy `READ ONLY` tranzakcióban), élesen így fut: `ssh citoprod 'cd /opt/citoviso/app && sudo -u citoviso npx tsx scripts/futoszalag.mts'`. A deploy előtt ugyanez stdin-en át, semmit nem ír a gépre (lásd a szkript fejét). A kimenete egy tömör tábla és (`--json`) JSON. A 6. állomás száma maga a `listPendingApprovals()` országonként, nem egy másolt SQL. A 7. állomásé a mai kiküldés az ország napi keretéhez mérve. Egy állomás kerete akkor piros, ha a kimenete a célja alatt van. Amíg a konzol-lap nincs kész, ezt használja a koordinátor és a gazdák.

**Az első éles mérés (2026-12-02 22:54, csak olvasva):**

| # | Állomás | vár | ma bejött | ma tovább | ma vissza | elakadt (>24 h) | cél |
|---|---|---|---|---|---|---|---|
| 1 | Felderítés | 1 futás | 4128 | 3178 (no_site/outdated) | 0 | 0 | 150 |
| 2 | Kontakt | 2167 | 3178 | 631 igazolt | 460 | 1772 (e-mail nélkül) | 150 |
| 3 | Képek | 566 | 19 | 230 | 151 | 547 | 150 |
| 4 | Terv | 436 | 15 | 274 | 0 | 406 | 150 |
| 5 | Gépi kapu | 416 | 1 | 235 pass | 72 fail | 832 (393 ítélet nélkül + 439 „kimerült”) | 150 |
| 6 | Tulaj | **53** a lapon (HU 35, HR 18) | 5 | 196 Mehet | 41 Hibás | 49 | 150 |
| 7 | Kiküldés | 148 a sorban | 15 | 77 (HU 50/100, HR 27/50) | 7 | 0 | 150 |

A „jóváhagyásra vár” jegyzetű 359 sorból 310 nincs a lapon: kevés saját kép a tervben 139, kontakt nem igazolt 119, egyéb soros szűrő 33, régi generátorral készült terv 16, a galéria új képei után újratervezésre vár 3. A „kimerült” jegyzet a 2. szabályt sérti: ezek a sorok végleges jeggyel állnak.

**A mérő szkript definíciói** (a `lead` és az `outreach_dispatch` táblán nincs `updated_at`): egy sor „mióta” értéke a `queued_at` és a `last_attempt_at` közül a későbbi. Ahol van állomás-bélyeg, az számít: `contactEvidence.at`, `contactEvidenceTried.at`, `material.galleryAt`, `inputs.renderGate.at`, `inputs.ownerApproval.at`, `fix_mark.created_at`. A „ma” a házi nap (Europe/Budapest). A kiküldés kerete csak az elindított, nem szüneteltetett piacoké.

### Miért
- A volumenért eddig senki nem felelt. Minden kapu-változás a lapról vett el, és nem mérte senki, mennyit.
- Egy szám per állomás megmutatja a szűk keresztmetszetet. A tulaj így egy lapot néz, nem hét session jelentését.

### Elvetett
- **Csak a végszám (a tulaj lapja) mérése.** Ebből nem látszik, melyik állomás fogy el, tehát azt sem, ki lépjen.
- **Állomás-részlet a tulajnak.** A tulaj a 2026-12-02-i rendeletében kimondta: a koordinátor szűr, a tulaj csak döntést kap.
