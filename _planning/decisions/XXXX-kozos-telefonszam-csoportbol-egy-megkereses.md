## ADR-XXXX — Közös telefonszám: a csoportból egy megkeresés, a többi „TARTVA iker”

**Dátum:** 2026-12-04 · **Döntött:** a koordinátor (`cit96bd8170`) · **Mérés és kód:** áteresztés (`cit2fe66e73`) · **Épít rá:** a 10-09-es „egy gazda több szállása: a go-sor megy, a többi tartva” szabály, a 11-29-es közös e-mail-cím szabály (pickTwinKeeper), „elutasító soha többé” (10-26)

### Eset
12-04 15:35-kor 14 tulaj-jóváhagyott sor állt a küldésnél ezzel a jegyzettel: „ez a telefonszám egy másik szálláshoz is tartozik”. A közös telefonszámnál a küldés-kapu a csoport MINDEN tagját tartotta, és kézi Duplikátumok-jelölést kért. A jóváhagyó lap közben felkínálta ezeket a terveket. Így holtpont alakult ki: a csoportból senki nem kapott levelet.

### Döntés
1. **Csoportból egy (küldés):** egy kis csoportnak (kevesebb mint INTERMEDIARY_MIN szállás egy számon) pontosan egy tagja megy. Sorrend:
   - az a tag, amelyik már úton van (kiküldve vagy sorban áll);
   - ha nincs ilyen, az, amelyik tulaj-Mehet-et kapott (`TwinState.approved`);
   - ha ilyen sincs, a sorrendben első.

   A többi tag „TARTVA iker” jegyzetet kap, és a jegyzet megnevezi, ki kapja a levelet. Ugyanez a sorrend érvényes a közös e-mail-címre is (`pickTwinKeeper`).
2. **A lap sem kínálja (`phoneHoldsFor`):** a tartott tagok lekerülnek a tulaj lapjáról. Ugyanúgy, mint a küldésnél: egy elutasító szállás a számon, a közvetítő-szám és egy „független”-ként ítélt tag a csoport mindegyik tagját leveszi.
3. **Elutasító soha többé:** ha a számon (vagy e-mail-címen) olyan szállás is szerepel, amely leiratkozott vagy „ne keressük” jelet kapott, a csoport egyik tagja sem kap levelet, életciklustól függetlenül (`refusedHoldersOf`).
4. **„Független” ítélet:** ha egy ember két tagot független tulajnak ítélt, egyikük sem megy. A szám legalább az egyiküknek idegen.
5. **A már tartott sorok:** a kiküldő karbantartása (`releaseSharedPhoneHolds`, futásonként legfeljebb 20) újraítéli a közös számon tartott sorokat:
   - ha a kapu elengedi, a tulaj-jóváhagyott terv visszakerül a kiküldési sorba, a többi a láncba;
   - ha nem, a jegyzet a mai okra frissül.
6. **Marad:** a közvetítő-szabály (INTERMEDIARY_MIN = 7) és a „már ment megkeresés” iker-tartás.

### Kockázat
Ha a szám valójában a szomszédé, a csoportból egy szállás akkor is megkapja a levelet. A közös e-mail-címnél 11-29 óta így működik. A koordinátor vállalta.

### Ellenőrzés
`scripts/shared-contact-gate-check.mts` ⑬:
- pontosan egy tag megy;
- a lap ugyanazt az ikret veszi le;
- „független” → egyik sem megy;
- Mehet-es tag előnyben, az úton lévő megelőzi;
- elutasító → az egész csoport áll (a lapon is);
- bekötés: a lap és a karbantartás.
