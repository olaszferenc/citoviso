## ADR-XXXX — A levél változata a leadhez kötött, és a „Levél” előnézet ugyanazt mutatja, ami kimegy

**Dátum:** 2026-12-04 · **Kérte:** a tulaj („tényleg az látszódjon, ami kimegy”), a koordinátoron (`cit96bd8170`) át · **Kód:** áteresztés (`cit2fe66e73`) · **Épít rá:** ADR-0462 (kísérlet-motor), ADR-0559 (a „C” portálos levél)

### Helyzet
A kísérlet-motor a változatot (kontroll vagy `kereses`) a küldés pillanatában választotta, a napi kerethez mért lemaradás szerint (`pickVariant`). A jóváhagyó lap „Levél” füle ezért nem tudhatta, melyik levél megy ki az adott leadnek. 12-04-ig a fül ráadásul a régi vázlatot mutatta, nyelv nélkül (f469a3b5 javította).

### Döntés
1. **Leadhez kötött sorsolás:** a változat a lead-azonosítóból dől el (`pickVariantFor`). Leadenként és dimenziónként a lead-id hash-éből egy rögzített `u` pont jön a [0, 1) intervallumból. Ezt a nap részesedéseihez mérjük, csak az alkalmazható kulcsok között, újranormálva, rendezett kulcssorrendben. Ugyanaz a lead mindig ugyanazt a változatot kapja. A leadek között az osztás a nap arányában véletlenszerű marad, ezért a mérés nem sérül.
2. **Egy összeállító:** a küldés és az előnézet ugyanazzal a függvénnyel állítja össze a levelet (`composeOutgoingLetter`): változat, §C-kapu, kontrollra visszaesés. A levél opciói is közösek (`outgoingMailOptions`: nyelv, feladó, elrendezés, első sor, ár-doboz, kép).
3. **Változat neve az előnézetben:** a „Levél” fül tetején megjelenik a kimenő változat neve, például „Változat: kereses — a „C” portálos levél”. Ha a levél nem menne ki, a fül az okát mutatja.

### Korlát
A nap részesedései (Thompson-mintavétel) naponta mozdulhatnak. Ha egy lead a jóváhagyás után másnap megy ki, és pont egy határ közelében áll, a változata átfordulhat. A változat nevét a fül mindig a mai osztás szerint mutatja.

### Ellenőrzés
`scripts/kereses-letter-check.mts` ⑥:
- ugyanaz a lead → ugyanaz a változat;
- 4000 leadnél 30% ± 3 pont;
- nem alkalmazható változatot soha nem kap;
- az előnézet és a küldés ugyanazt az összeállítót és ugyanazokat az opciókat hívja;
- az előnézet fejléce megnevezi a változatot.
