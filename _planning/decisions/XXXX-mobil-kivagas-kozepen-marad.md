## ADR-XXXX — A saját főkép mobil-kivágása középen marad, hacsak a közép nem üres

**Dátum:** 2026-12-02 · **Kérte:** a tulaj „Hibás” jelölése a jóváhagyó lapon (e3602f1e, Nyírfás Motel, „Rossz főkép: rossz kivágás”), koordinátor `cit96bd8170`, javító kolléga `cit36a0a5b8` (ADR-0537 hurok) · **Előzmény:** 11-26 fókuszpont (photoKind.photoFocusX), ADR-0540

### Kontextus
A Nyírfás Motel főképe egy jó kép: napos medence a kertben, középen. A telefonos álló kivágás mégis a bal szélre került (`focusX` 20), a zsúfolt fészerre és falra, a medence kimaradt. Ennek oka, hogy a 11-26-os szabály a legtöbb élt tartalmazó oszlopsávra vág, csak enyhe (10%-os) középre húzással. Egy zsúfolt szél így legyőzi a sima, egyszínű tárgyat.

### Döntés
1. **A kivágás középen marad** (`focusX` 50). Csak akkor mozdul a részlet felé, ha a középső sáv élenergiája a legrészletesebb sávé 65%-a alatt van (`FOCUS_CENTRE_EMPTY`). Ez az eredeti 11-26-i esetre szól, amikor a közép üres fal vagy ég volt.
2. **Gyorsítótár:** `focus-v2`, a fókuszok újramérődnek.
3. **Várakozó tervek:** a saját-főkép újranézés (`markWeakHeroPlans`, `HERO_BAR_RULES` 4) az átmenő hősnél a tárolt fókuszt is összeveti a mostanival. Ha legalább 15 pontot eltér (`REFOCUS_MIN`), a terv `weakOwnHero` („rossz kivágás”) jelet kap, a frissítő újrarendereli (a válogatás újraveszi a fókuszt), és a render-kapu újra megítéli.
4. **Elvetett út:** a kivágásokat a helyi CLIP „hely-tömege” (`heroScore`) szerint pontozni. Mérve 39 képen a rossz mozdulatok (aszfalt, oszlop, ereszcsatorna) ugyanakkora pontnövekedést kaptak, mint a jók, így küszöbbel sem választható szét.

### Mérés (12-02, élesről csak olvasva, helyi számítás, $0)
- **Kalibráció:** 39 várakozó saját főkép (15 HR, 24 HU). A régi szabály 16-nál vitte oldalra a kivágást. Ezeknél a középső sáv a legjobb sáv részletességének 63–82%-át hordozta, vagyis a közép sosem volt üres. Az oldalra vitt kivágások zöme rosszabb volt a középnél: oszlop, fatörzs, napernyőrúd, illetve a megjelölt képen a fészer (79%).
- **Vak mérés:** 148 eddig nem látott várakozó saját főkép (50 HR, 98 HU), emberi beavatkozás nélkül. 115 kivágás változatlan, 33 eltér. A 33 eltérőt szemmel néztem át, a régi és az új kivágást egymás mellett:
  - **jobb: 10.** A ház látszik, nem egy fatörzs, oszlop vagy rúd takarja.
  - **azonos: 21.**
  - **rosszabb: 2.** Egy tengerparti és egy grillezős kép kicsit kevesebbet mutat.

  Az új szabály a 148 képből 4-nél vitte el a kivágást a középről.
- A megjelölt kép új fókusza 50, a medence középen.
- Élesen 281 várakozó terv (186 lead) tárolt kivágása tér el legalább 15 ponttal a középtől (felső becslés). Ezek közül az újranézés csak azokat rendereli újra, ahol az új fókusz is eltér.

### Visszafordíthatóság
🔄 Olcsó: a `FOCUS_CENTRE_EMPTY` 0-ra állításával a régi viselkedés jön vissza. Ehhez kell a gyorsítótár-kulcs emelése és egy `HERO_BAR_RULES`-emelés.
