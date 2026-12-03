## ADR-0548 — A nyitókép a legvonzóbb saját fotó, nem a portál első képe; a gagyi jelenet nem nyit

**Dátum:** 2026-12-02 · **Státusz:** elfogadva (javító kolléga, koordinátor cit96bd8170)

### Kontextus
A tulaj 12-02 este 24 „Rossz főkép” jelölést tett a /jovahagyas lapon, mind a Parallax-terv nyitóképén. A pontosítása
(a koordinátoron át): „nem a stílusra vonatkozik … hanem hogy rossz főkép lett kiválasztva. Nagyon gagyi lett a főkép.
Nincs semmi bajom a parallaxal.” (Az első, sablon-tervre vonatkozó olvasat — `parallax-hos` mock — tárgytalan.)

A választó (`photoKind.withBestHeroFirst`) a saját fotókat azzal rangsorolta, MIT ábrázolnak (a „ház kívülről”,
„kert terasszal”… címkék valószínűség-tömege, `heroScore`), és a portál első képét megtartotta, ha a legjobbtól 0,15-nél
kevesebbel maradt el. Egy utcafront garázskapuval, a ház csupasz oldala a gyep fölött, egy panelház a fák mögött, egy
elhanyagolt kertsarok ugyanúgy „ház kívülről / kert” — és nyitott, miközben ugyanannál a leadnél ott várt egy napos
terasz vagy egy virágos kert. A 22 saját fotós jelölt leadből (2 stock-hősű a hős-kollégához ment) a mai választás 6-nál
volt elfogadható.

### Döntés
1. **Vonzerő-mérés** (`src/media/heroAppeal.ts`, helyi, $0, a meglévő CLIP ViT-B/32 kép-beágyazáson):
   - **esztétikai pont** — a LAION aesthetic predictor ViT-B/32 lineáris feje (MIT, `heroAppealHead.json`);
   - **jelenet** — „hívogató szállás” vs. „gagyi jelenet” szöveg-címkék (csupasz fal, garázskapu, utca parkoló
     autókkal, épületsarok, fa az épület előtt, üres mező, kerítés …; `heroAppealLabels.json`, a többi címkefájllal
     azonos módon, a CLIP szövegkódolóval beágyazva).
2. **Rangsor** — a választó (`photoCurate.curateMockPhotos`) a mércén átmenő saját fotókat `esztétika + 0,5 × hívogató`
   szerint rendezi; az első, amelyik minden szabályon átmegy (`passesAll`), nyit. A portál sorrendje és a címke-tömeg
   nem dönt többé. A kolléga kézi választása (lead_hero_override) továbbra is nyer, ha átmegy.
3. **Mérce, csak a szélsőségre** — a `ownHeroFit.ownHeroViewWhy` a párás kép után a vonzerőt is kéri: a gagyi jelenet
   (≥ 0,8) és a gyenge fotó (esztétika < 4,5) nem nyit; ha egyik saját kép sem marad, a meglévő lépcső jön
   (település képe → alap hős). A szigorú mérce (0,3 / 5,8) a 22 jelöltön 17-et adott volna, de a várakozó tervek
   saját nyitóképeinek 69 %-át (147-ből 102) lépcsőre dobta volna, többnyire rendes, napos házakat — ezért csak a
   szélsőség esik ki, a javulást a rangsor hozza.
4. **Várakozó tervek** — `mockRefresh.HERO_BAR_RULES = 5`: minden saját nyitóképes várakozó terv egyszer újranéződik;
   ha a nyitókép a mérce alatt van, VAGY a terv másik, mércén átmenő saját fotója `REPICK_MARGIN = 0,5`-tel vonzóbb,
   a terv újrarenderelődik (a választó akkor a vonzóbbal nyit).
5. **A tulaj lapján lévő ajánlat marad** (koordinátor 12-02): az újrarenderelés a tervet a kapu új ítéletéig leveszi a
   lapról, ezért a vonzerő-okok (gagyi jelenet, gyenge fotó, vonzóbb saját kép) a lapon lévő, nem jelölt ajánlatot NEM
   jelölik (`ON_PAGE_UNMARKED_SQL`; `inputs.heroRepickDeferred` őrzi az okot) — a tulaj dönt róla, a „Hibás” jelölés
   úgyis újratervezi. **12-03 kiegészítés:** a lapon lévő ajánlatot az újranézés semmilyen okból nem jelöli (a régi
   szabályok — sötét, belső tér, pára, nézetek, kivágás — sem), mert a koordinátor feltétele: „a régi terv marad a lapon,
   amíg az új át nem megy a kapun”. Élesen mérve 12-03 02:50: a lapon 70 ajánlat (140 terv), ebből 15-nél van vonzóbb saját
   kép, 1 ajánlat (2 terv) a mai modellekkel egy régi szabályon bukna — egyik sem esik le: előtte 70 · közben 70 · utána
   70 + a lapon kívül újrarenderelt, kapun átmenő tervek.

6. **A tulaj által jóváhagyott (Mehet) ajánlat** terveit az újranézés nem jelöli (12-03, a cit2fe66e73 általános
   szabályához igazítva: jóváhagyás után csak törött kép renderel újra; 6 óra alatt 48 jóváhagyás veszett el ízlés-jelek
   miatt). A hős-mérce a jóváhagyás ELŐTT szűr.

7. **A Mehet-szűrő az ÉLŐ jóváhagyást nézi** (12-03, a tulaj Alfa / Mandala jelölései): csak a sorban álló
   (`status = 'queued'`, „tulaj jóváhagyta” jegyzet) ajánlat marad ki; a puszta `ownerApproval`-bélyeg újrarenderelés
   után elavultan is a terven marad, és a lapra visszakerült tervet is kihagyta az újranézésből.
8. **A tornácról nézett kert nem nyit elöl** (12-03, Mandala: tornác-korlát a gyep előtt, a szállás nem látszik — az
   esztétika szerint mégis az első volt): két „gagyi jelenet” címke („kert a tornácról nézve”, „tornác-korlát a kert
   előtt”; `APPEAL_RULES = 3`, `HERO_BAR_RULES = 6`). A 148 várakozó nyitókép közül egy sem éri el a Mandala értékét.
   Mérve: a Mandala a fedett terasszal nyit; a 22-es hangoló készletből 2 választás változik, mindkettő jobb (Niki:
   utcára néző erkélykorlát → kerti tűzrakó; Forrai: farakásos pergola → virágos boltíves tornác); a várakozó
   nyitóképek mérce alatti aránya 5 → 6 / 148. **Vak** (40 új, eddig nem látott lead, 26 HU + 14 HR): 32-nek van
   kültéri saját képe; 31-nél a választás nem változik, 1-nél jobb lett (játszóteres kert ház nélkül → a ház boltíves
   tornáca), 0 romlott, lépcsőre 0 → 0. A tulaj lapja élesen (olvasva, 12-03 09:50): 180 ajánlat — a lapon lévőt az
   újranézés nem veszi le (5. pont), így előtte 180 · közben 180 · utána 180 + a lapon kívül újrarenderelt, átmenő tervek.

### Mérés
- Hangoló készlet (a 22 jelölt, szemmel ítélt elfogadható választás): ma 6/22 → 13/22.
- **Vak** (36 új, eddig nem látott, saját fotós várakozó lead — 24 HU + 12 HR —, a valódi `curateMockPhotos`, emberi
  beavatkozás nélkül, utána szemmel ítélve): **új 24 jó / 12 gyenge / 0 rossz**; ugyanezen a régi választás 15 / 12 / 9.
  16 javult, 19 azonos, 1 romlott (Vila Doni: tengerre néző kert → kerti kemence). A 12 gyengéből 6 a meglévő belső-tér- /
  közmű-szabály miatti lépcső; az új mérce 1 leadet küldött lépcsőre (Hattyú Panzió, kocsibeálló, esztétika 4,47).
- A mércén ma kieső várakozó nyitóképek aránya (147-es minta): 5/147 = 3,4 % (a szigorú változatnál 69 % lett volna).
- **A tulaj lapja** (élesen, csak olvasva, 12-02 22:40): 51 terv (34 HU, 17 HR), egyiken sincs nyitott jelölés.

### Ami NEM ez
- Nem sablon-kérdés: a Parallax kinézete marad.
- Nem lead-specifikus csere: egyetlen kép sem került kézzel sehova; a szabály a választóban, a mércében és a
  várakozó tervek újranézésében él.
- A sötét napnyugtás sziluett (Daša Tučepi, Gere ArteVino) a vonzerő-mérésen még átmegy — külön szabály kell hozzá,
  ha a vak mérésben is visszajön.

### Őr
`scripts/own-hero-bar-check.mts` ⑤ (a gagyi jelenet, az esztétikai küszöb, a rangsor, a bekötés: `ownHeroViewWhy →
appealWhy`, a választó `appealRank`-ja, `HERO_BAR_RULES ≥ 5`); a pre-commit a `heroAppeal*` és az `ownHeroFit`
változására is futtatja.
