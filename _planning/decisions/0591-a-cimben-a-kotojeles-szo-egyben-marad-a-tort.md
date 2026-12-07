## ADR-0591 — A címben a kötőjeles szó egyben marad; a tört szavas tartott sor egyszer újrarenderelődik

**Dátum:** 2026-12-07 · **Döntő:** koordinátor (Terv-kép, cite6addd91). Élesen 110 tartott sor viseli a „két sorba tört szó a címben” okot, mind parallax.

**Helyzet.** Élesből, csak olvasva mérve: a tört szavak döntő többsége kötőjeles összetétel („foralltbor-főzőverseny” 16×, „Atlanti-óceánban:” 13×, „Zempléni-hegységben”, „süthet-főzhet.”, „klima-uređajem”, „Ana-Marija”, „Ond-Hunyadi”). A böngésző a kötőjelet sortörési lehetőségnek veszi, ezért az összetétel két sorra esett, és a kapu (h1, h2, h3, .t-quote; egy szó két sortetején) jogosan buktatta. A meglévő illesztés (`FIT_WORDS_JS`) a betűméretet csökkentette, de a kötőjelnél törő szót ez nem hozta egy sorba: a sor ugyanott tört kisebb betűvel is. A mai kóddal 25 sorból álló fejlesztési mintán 5 tört még, mind kötőjelnél.

**Döntés.**
1. **A kötőjel nem sortörés a címben** (`render.ts withJoinedCompounds`, a közös befejező lépésben, mindhárom sablonra, mindkét fázisban). Minden h1–h3 és `.t-quote` szövegében a két betű közötti kötőjel után szóösszekötő (U+2060) áll. Az összetétel így egy szóként kerül a következő sorba. Ha ott sem fér ki, a meglévő illesztés a betűméretet csökkenti az alsó határig: 60%, legalább 16 px. A kötőjel szám között („2-3 fő”), attribútumban és törzsszövegben érintetlen marad.
2. **A tartott sor nem végállapot.** A tört szavas bukott terv, a kimerült sor tárolt ítélete is, egyszer újrarenderelődik a szabállyal (`WORD_RULE_STAMP` = `2026-12-07-word-joiner`, `chainSupply.retryFailedPlan`), a „nincs új út” ág előtt, és visszakerül a QA-sorba. A tulaj által jóváhagyott tervhez nem nyúl (`ownerKeepsLive`), a Mehet marad.
3. A kapu mércéje nem változik: továbbra is minden két sorba eső szót bukásnak vesz.

**Vak minta** (§2c): 30 eddig nem látott tartott sor élesből (HU 23, HR 7). Mind a 30 korábban tört szóval bukott. A mai generátorral újrarenderelve, a lánc javító lépéseivel (kiemelt sor színe, fedőréteg), mobil 390 px és asztali nézetben ítélve:
- **0 tört szó maradt.**
- **19 átmegy és a tulaj lapjára kerül** (HU 15, HR 4). Ez a **jó**.
- **11 gyenge.** Képszabály tartja őket: nincs nyitókép-fotó, saját nyitókép a mérce alatt, nem odavaló kép, kevés kép, üres sáv. A meglévő képcsere / település / sablon létrán mennek tovább.
- **Rossz, ami a tulajhoz kerülne: 0.**

Saját szemmel is megnézve (Bárka Vendégház, 390 px és asztali): a „Baradla-barlangrendszer” egy sorban áll, látható jel nélkül; mobilon a betűméret csökkent.
