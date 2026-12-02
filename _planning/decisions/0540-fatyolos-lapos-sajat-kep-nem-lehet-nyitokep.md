## ADR-0540 — Fátyolos, lapos saját kép nem lehet nyitókép (helyi kontraszt)

**Dátum:** 2026-12-02 · **Kérte:** a tulaj „Hibás” jelölése a jóváhagyó lapon (5e8c03e7, „Rossz főkép: homályos, sötét”), koordinátor `cit96bd8170`, javító kolléga `cit36a0a5b8` (ADR-0537 hurok) · **Előzmény:** ADR-0534 (saját kép nézet-szabálya)

### Kontextus
A Bárándpusztai Kutyás Fogadó tervein a szállás honlapjának „környék” oldaláról vett, 2006-os teleobjektíves erdőkép nyitott. Párás, fátyolos kép. A nyitókép-mérce átengedte: a fényereje 147 (a padló 80), a Laplace-élessége 343 (a padló 120), mert a lombozat apró textúrája „élesnek” mér. A szem viszont azt látja, hogy a kép legkontrasztosabb része is lágy.

### Döntés
1. **Új mérés:** a szürkeárnyalatos, 512 px-es kép 16 px-es blokkjainak szórása; ennek a 90. percentilise a helyi kontraszt (`ownHeroFit.topLocalContrast`).
2. **Szabály:** ha ez 25 alatt van, a szállás saját képe nem nyithat (`hazyHeroWhy`, „fátyolos, lapos kép”). A nézet-szabály (`ownHeroViewWhy`) elsőként ezt kéri, így a válogatás (`photoCurate`), a település-ág (`townHero`), a várakozó tervek (`markWeakHeroPlans`) és a render-kapu ugyanazt látja. Bukáskor a létra lép: a következő átmenő saját kép, a település képe vagy az alap hős.
3. **Verziók:** `OWN_HERO_VIEW_RULES` 1 → 2 (a gyorsítótárazott ítéletek újramérődnek), `HERO_BAR_RULES` 2 → 3 (minden várakozó terv saját nyitóképe egyszer újra át lesz nézve).

### Mérés (12-02, élesről csak olvasva, helyi számítás, $0)
- **Kalibráció:** 577 várakozó terv saját nyitóképe. A helyi kontraszt mediánja 47, az 1. percentilise 24. A 25 alatti képek mind tompák vagy fátyolosak voltak: párás folyó, ködös naplemente, lágy fák, sötét szobák. Egy éles, napos tengeri kép 28 lett. A fényességi jelek (sötét csatorna, p5) nem választanak szét: a fehér falú, napos képeket is elkapnák.
- **Vak mérés:** 568 eddig nem látott várakozó saját nyitókép (HU + HR), emberi beavatkozás nélkül. A szabály 8 képet ejtett ki. Ezeket és a küszöb fölött épp átengedett 17 legfakóbbat (6 HR, 11 HU) szemmel néztem át, összesen 25 döntést:
  - **jó: 23.** A kiejtettből 7 valóban rossz nyitókép: sötét szoba, havas éjszakai utca, ködös naplemente, árnyékos faház, ellenfényes ösvény, piros függönyös szoba, kanapé. Az átengedett 17-ből 16 rendben van.
  - **gyenge: 1.** Egy dombon álló ház kissé párás, de vállalható képe is kiesett. Helyette a létra következő foka nyit.
  - **rossz: 1.** Egy fejjel lefelé álló vízi tükörkép átment. Ez másik hiba-fajta, nem pára.
- A megjelölt kép helyi kontrasztja 18,9, kiesik.

### Visszafordíthatóság
🔄 Olcsó: a `HAZE_LC90_MIN` lejjebb vihető, vagy a `hazyHeroWhy` hívás kivehető, és a verzió-emelés újranézeti a terveket.
