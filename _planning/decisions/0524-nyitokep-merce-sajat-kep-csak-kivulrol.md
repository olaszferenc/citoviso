## ADR-0524 — Nyitókép-mérce: saját kép csak kívülről, világosan, élesen nyit

**Dátum:** 2026-11-30 · **Kérte:** a tulaj, a koordinátoron át. Példa: Galagonya Vendégház, Bogyoszló: sötét, csipkefüggönyös belső fotó nyitott, holott a település- vagy tájkép sokkal profibb lett volna.

A tulaj szavai: „van saját kép de fos a begyűjtött alternatív hero-hoz képest”; „a wow hatásnak az elérése … a nyitóképnek a minősége … profi”; „ha egy konyhakép van … a nyitóképen, az az egésznek a professzionalitását így elviszi”.

**Szabály** (`photoKind.ownHeroBarWhy`, egy helyen).
- A szállás saját képe csak akkor nyit, ha kívülről mutatja a helyet: ház, kert vagy terasz, medence, dézsa, pergola, kilátás. A kültéri címkék tömege legalább 0,30, és nagyobb a beltéri tömegnél (szoba, konyha, fürdő, étkező, folyosó, függöny, tévé, párna, lámpa…).
- Világos legyen: fényerő ≥ 80. Éles legyen: Laplace-variancia ≥ 120. Átmegy a meglévő nyitókép-szabályon is (`fitsHero`).
- Ha egyik saját kép sem megy át:
  - a település nyitóképe nyit;
  - ha az sincs, a stock alap hős (mozgó, „MINTA” jelöléssel);
  - a saját képek a galériában és a szobáknál maradnak.

**Bekötés.**
- **Képválasztó** (`photoCurate`): a mércén átmenő legjobb saját kép kerül előre. Ha egy sem megy át, `heroBelowBar`. Ha nincs képítélet (nincs modell), nincs állítás.
- **Generátor és frissítő:** a település képét a darabszámtól függetlenül megkérik. Ha nincs, a `siteData.ownHeroBelowBar` jel miatt a `render.withBaseHero` az alap hőst teszi előre.
- **Render-kapu:** a mérce alatti saját nyitókép bukás („a saját nyitókép a nyitókép-mérce alatt”), a visszapróba a település képére lép.
- **Várakozó tervek:** a karbantartó tick (`markWeakHeroPlans`, futásonként 60 terv, legfeljebb 1 perc) egyszer megnézi őket, a tulaj lapjának ajánlatait elöl. A mérce alattiak `weakOwnHero` jelet kapnak: nem aktuálisak, és a frissítő a létrával újrarendereli őket.

**Kalibráció (2026-11-30, 160 várakozó terv saját nyitóképe).**
- A csak „ház kívülről” címkekészlet kiejtette a teraszt, a dézsát, a pergolát és a panzió feliratos homlokzatát, ezért bővült a kültéri készlet.
- A 81–88 fényerejű, mélykék égű napos homlokzatok jó képek, ezért a fényerő-küszöb marad 80.
- Eredmény: 92 megy át, mind kültéri; 68 nem, köztük minden szoba, konyha és nappali.

**Vak mérés (2026-11-30, 30 új, korábban nem látott várakozó terv: 15 HU, 15 HR; a választó élesben, a település-képtár élesről).**

| Ítélet | Darab | Esetek |
|---|---|---|
| jó | 23 | 16 saját kültéri kép maradt vagy jobb saját kültérire cserélődött; 8 esetben szoba, konyha, fürdő vagy túl kicsi saját kép helyett a település képe vagy az alap hős nyit |
| gyenge | 5 | Debrecen: alkonyati erkély · Tóalmás: kövezett udvar · Miskolc: a feliratos homlokzat helyett a település képe · Jagodna: szép, de 480 px-es tengeres saját kép helyett stock tengerpart · Imotski: 1024×652-es medence helyett a Kék-tó |
| rossz | 0 | |
| nem ellenőrizhető | 2 | a kép nem töltődött le az összevetéshez |

A horvát kiesések oka a meglévő méretszabály (a mozgó nyitóképhez ≥ 1000×700 px kell). Eddig ezek a render-kapun buktak, most a létra a település képére vagy az alap hősre lép.
