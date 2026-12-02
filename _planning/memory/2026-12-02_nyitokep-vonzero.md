# 2026-12-02 · Nyitókép: a legvonzóbb saját fotó nyit (javító kolléga)

## Kiváltó
A tulaj 12-02 18:03 után 24 „Rossz főkép” jelölést adott a /jovahagyas lapon, mind a Parallax-terven (plan1). Első olvasatom
(a Parallax nyitókép kialakítása: álló sáv, sötét fátyol, felnagyított kép) téves volt — a tulaj a koordinátoron át:
„nem a stílusra vonatkozik … rossz főkép lett kiválasztva. Nagyon gagyi lett a főkép. Nincs semmi bajom a parallaxal.”
A `parallax-hos` mock (A/B sáv-változatok) TÁRGYTALAN, nem kell a tulajnak.

## Diagnózis
- 22 saját fotós jelölt (Luan, Portina stock-hős → a hős-kolléga cit1d37b0be „A” szabályához kötve).
- A választó a címke-tömeggel (`heroScore`) rangsorolt, és a portál első képét megtartotta 0,15-ön belül. A „ház
  kívülről / kert” címke a gagyi külső képekre is magas: utcafront garázskapuval (Mátyás Király), csupasz fal a gyep
  fölött (Nagyerdei), panelház a fák mögött (Firpo), elhanyagolt kertsarok (Cseppecske), fakorona a faházak előtt
  (Thermal Village), tájkép apró házakkal (Szakal).
- A CLIP-címke (gagyi vs. hívogató) a tartalmat méri, a fotó minőségét nem → a LAION esztétikai fej (ViT-B/32, MIT,
  helyi) hozzáadva. Egyik sem tökéletes egyedül; együtt rangsorolnak.

## Mérések
- Hangoló (22 jelölt, szemmel ítélt elfogadható választás): ma 6/22; szigorú mércével 17/22; a végleges
  (csak-szélsőség mérce + rangsor) 13/22.
- A szigorú mérce (gagyi ≥ 0,3, esztétika < 5,8) a várakozó tervek saját nyitóképeinek 69 %-át (147-ből 102) ejtette
  volna ki — a képlapon többnyire rendes, napos házak. A végleges (≥ 0,8 / < 4,5): 5/147 (3,4 %).
- A várakozó nyitóképek esztétikai pontja: p10 4,84 · p25 5,10 · medián 5,59 · p75 6,05.
- Vak (36 új lead, 24 HU + 12 HR, valódi curateMockPhotos): új 24 jó / 12 gyenge / 0 rossz; régi ugyanezen 15/12/9;
  javult 16, azonos 19, romlott 1 (Vila Doni: tengerre néző kert → kerti kemence — a „kültéri konyha / grill” jelenet
  túl magas esztétikát kap; ha visszajön, a hívogató címkékhez kell egy „kilátás a tengerre a kertből” súly).
- A tulaj lapja élesen (olvasva, 22:40): 51 (34 HU, 17 HR), 0 nyitott jelöléssel; a lapon lévő ajánlatot a vonzerő-szabály
  nem veszi le (koordinátor feltétele) → előtte 51 · közben 51 · utána 51 + az újrarenderelt, kapun átmenők.

## Szabály
`src/media/heroAppeal.ts` (+ `heroAppealHead.json`, `heroAppealLabels.json`), `ownHeroFit.ownHeroViewWhy` (a vonzerő a
pára után; `OWN_HERO_VIEW_RULES = 3`), `photoCurate.curateMockPhotos` (rangsor), `mockRefresh` (`HERO_BAR_RULES = 5`,
`REPICK_MARGIN = 0,5`: vonzóbb saját fotó esetén is újrarenderel), őr: `own-hero-bar-check.mts` ⑤. ADR-XXXX.

## Eszköz (a repón kívül)
A CLIP szöveg-címkéket a hős-kolléga scratchpad-eszközével (`@huggingface/transformers` tokenizáló + Xenova
`text_model_quantized.onnx`, a repó `onnxruntime-node`-ja) ágyaztam be; a LAION fejet a `.pth` zipből torch nélkül
olvastam ki (`archive/data/0` = 512 súly, `data/1` = eltolás). A repóba csak a kész JSON került.

## Nyitott
- Sötét napnyugtás sziluett (Daša, Gere) a vonzerőn átmegy — ha a vak mérésben visszajön, külön szabály.
- Egyetlen képes leadek (Turista Park ChatGPT-kép, Villa Slavica): a választó nem segít; a Villa Slavica a mércén
  (gagyi 1,00) lépcsőre megy.
- A 24 jelölés: rule + requeue CSAK a deploy után (koordinátor).
