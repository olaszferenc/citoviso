## ADR-0520 — A küldő sáv külön fut a karbantartástól; a hideg felfutás adagja a valós eltelt időből jön

**Dátum:** 2026-11-30 · **Kérte:** a koordinátor (a tulaj 08:36-kor: „Tíz percenként megy ki egy levél. Mi a fasz van?”)

### Mért helyzet (élesen, 2026-11-30)
- A napi keret 100 volt (a fék 100-on tartott), 08:36-ig 4 levél ment ki.
- A `citoviso-outreach-dispatch.service` egy futása kb. 9 percig tartott („Consumed 9min CPU”), mert ugyanabban a futásban ment a küldés után a kapu-újramérés, a mock-frissítés, a halott képek nézése és az újratervezés is.
- A `tickAllowance` fix 2 perces ütemet feltételezett (`TICK_MINUTES`), ezért futásonként ~1 levelet engedett (`{"kind":"paced","sent":1,"allowance":1}`). Így 9 percenként ment ki 1 levél.

### Döntés
1. **Két egység.**
   - A `citoviso-outreach-dispatch` (2 perces időzítő, `tick`) CSAK küld.
   - A karbantartás a saját egységében fut: `citoviso-outreach-maintain` (`maintain` parancs: e-mail nélküli sorok, újratervezés, halott képes tervek, mock-frissítés, kapu-újramérés). Ennek is 2 perces az időzítője, alacsony CPU-súllyal.
   - A két egység nem vár egymásra.
2. **Az adag a valós időből jön.** A futás adagja: hátralévő × rés / hátralévő percek, lefelé kerekítve.
   - A rés = az idő az aznapi utolsó küldés óta. Ha ma még nem volt küldés, az ablak nyitása óta számít.
   - A rést 2 és 30 perc közé szorítjuk: a lassú futás pótol, de az órákig üres sor nem zúdul ki egyszerre.
   - A lefelé kerekítés egyenletes közöket ad. A korábbi felfelé kerekítés minden 2 perces futásnak 1 levelet adott, így egy 100-as nap ~11:30-ra elfogyott volna.
3. **Kapu:** a `scripts/cold-ramp-selftest.mts` ellenőrzi, hogy 2, 5, 9, 11 és 15 perces futásokkal teli sor mellett a napi keret ≥95%-a kimegy az ablakban. A keretet soha nem lépi túl, és a nap közepéig a keret 40–60%-a megy ki. A `chain-supply-check` ellenőrzi, hogy a tick csak küld.
4. **A felfutás számai nem változnak** (holdCap, növekedés, küszöbök): ezek a kézbesíthetőség fékjei.
   - A 11-30-i tartás a kód szerint jogos: a 11-27-i Gmail-nézési arány 12,5%. Ez a befagyasztás 10%-os küszöbe fölött, de a feloldás 15%-os küszöbe alatt van, ezért a tartás marad.

### Következmény
- Az élesítés (deploy GATE 6) telepíti és engedélyezi az új időzítőt.
- A dev gépen a `citoviso-outreach-maintain` egységet külön kell telepíteni. Amíg nincs fent, ott a karbantartás nem fut.
