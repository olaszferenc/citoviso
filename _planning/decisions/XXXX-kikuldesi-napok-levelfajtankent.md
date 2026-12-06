## ADR-XXXX — Kiküldési napok levéltípusonként, az ország során (2026-12-06)

**Dátum:** 2026-12-06 · **Státusz:** elfogadva (megvalósítva, élesítés a koordinátoré) · **Kapcsolódó:** ADR-0571 (hétvégi
kiküldés próbája), 0155 „Országok / Árazás” 4. fázis (az ország kiküldési szabályai), ADR-0287 (eszkalációs emlékeztető),
ADR-0439 (viselkedés-üzenet), ADR-0334 (nem-nyitó levél), ADR-0425 (próba-eszkaláció).
Kontraktus: `assets/design-refs/console/kikuldesi-napok/README.md`.

**Kontextus.** A tulaj 2026-12-05-én ezt kérte: „az ország adminban a kiküldési napokat is lehessen beállítani, hogy a hét
melyik napján menjen ki levél.” Az ország soron eddig egyetlen hétnap-maszk volt (`send_weekdays`). A hideg első levél ezt
olvasta, a nem-nyitó levél és a próba-levelek ugyanezt hétfő–péntekre vágva (ADR-0571, `weekdaysOnlyOf`). A
viselkedés-üzenet napjai (hétköznap) és az emlékeztetőé (minden nap) a kódban voltak. A tulaj három változatból a „B”-t
választotta (12-06): minden levéltípusnak saját nap-sora van.

**Döntés.**
1. **Öt nap-sor az ország során.** A hideg első levél továbbra is a `send_weekdays`-t olvassa (a 0182 hétvégi próba
   változatlan). A 0185 négy új oszlopot ad, ugyanazokkal a bitekkel (H=1 … V=64): `nonopener_weekdays`, `trial_weekdays`,
   `behavior_weekdays`, `escalation_weekdays`.
2. **A migráció a mai működést írja be:**
   - a nem-nyitó levél és a próba-levelek: a sor maszkja hétfő–péntekre vágva;
   - a viselkedés-üzenet: hétfő–péntek;
   - az emlékeztető: a hét minden napja.

   Ezért a migráció után semmi nem mozdul. A HU sor mondata alapértékkel bájtra a régi budapesti mondat.
3. **A levelek órája a sorból számol** (`leadClock`): `nonOpenerWindowBlocksIn`, `trialWindowBlocksIn`,
   `behaviorWindowBlocksIn`, `followupWindowBlocksIn`. Mindegyik a saját napjait olvassa (`letterDaysOf`). A
   `weekdaysOnlyOf` vágás és a `weekdaysOnly` jelző megszűnt. Az órák és az ünnepnap-szabály nem változik: az első három
   levél a sor küldési ablakát és ünnepnap-pipáját követi, a viselkedés-üzenet és az emlékeztető 8–20 között megy, és
   ünnepnapon soha nem megy ki.
4. **A Kiküldés fül** „5. Kiküldési napok” kártyáján levéltípusonként egy nap-sor van, „H–P” és „Minden nap” gombbal, a
   „heti N nap” számlálóval és a „Következő:” nappal. Nap nélküli sor nem menthető.
5. **Őr:** a `scripts/dispatch-settings-check.mts` ⑥ szerint kódba égetett nap sehol nincs, és mind az öt sor az ország
   sorából jön. A `scripts/weekend-trial-check.mts` továbbra is tartja, hogy alapértéken hétvégén a nem-nyitó és a
   próba-levél zárva van, és új esetként ellenőrzi a levelenként nyitható hétvégét.

**Visszafordíthatóság:** 🔄 olcsó. Az oszlopok alapértéke a régi működés; a fülön egy kattintással visszaállítható.

**Elvetett alternatívák:**
- „A” (3 sor; a próba-levél, a viselkedés-üzenet és az emlékeztető egy közös sorban): az emlékeztető ma hétvégén is megy,
  a közös sor ezt elvette volna.
- „C” (egy közös nap-sor + levéltípusonként egy „hétvégén is” kapcsoló): hétköznapot nem lehetett volna levéltípusonként
  kivenni.
