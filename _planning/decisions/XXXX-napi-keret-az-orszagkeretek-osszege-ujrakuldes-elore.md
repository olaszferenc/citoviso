## ADR-XXXX — A napi kiküldési keret legalább a nyitott országok keretének összege; az újraküldések mennek elsőnek

**Dátum:** 2026-11-30 · **Döntött:** a tulaj (15:30): „nem tudom, hogy hogy a faszomba számolódik a kiküldési keret, mert Horvátországra 50, Magyarországra meg 100 van. Az nekem 150. Nem tudom, miért állt meg 100-nál … És a visszapattantakkal kezdjük. Hogy azok menjenek el”

**Mi volt.** A hideg sáv feladó-domainjének közös rampja (`coldRamp.ts`) minden országra együtt korlátozott. A fék 11-27-i ítélete óta a `holdCap` 100 volt, így a HU 100 + HR 50 keret mellett is legfeljebb 100 levél ment ki naponta, a két ország ~67:33 arányban osztozott rajta. Az ÚJRAKÜLDÉS-sorok (visszapattant / javított címre újra sorba tett levelek, ADR-0523) a rangsorban vegyesen jöttek.

**Szabály.**
1. **Napi keret ≥ a nyitott országok kvótáinak összege.** Nyitott ország: a piaca jóváhagyott (`market.legal_status = 'approved'`, a konzol „megy” kapuja), és az ország-sora nincs szüneteltetve. Ma élesen HU 100 + HR 50 = **150**. A ramp ennél feljebb nőhet, alá nem mehet, a fék tartása (`holdCap`) sem viheti alá. A fék LEÁLLÍTÁSA (kapcsoló KI) ezután is megállítja a sávot, ezt a padló nem írja felül. (`countryQuotaSum`, `rampCapOn(…, countryFloor)`, `autoDispatch.dayCapOf` / `openQuotaCountries`.)
2. **A hazai piac a maradékot kapja,** nem az egészet: a HU kerete = napi keret − a többi nyitott ország kvótája (150 − 50 = 100; 1 000-es rampnál 950). Így a padló nem eszi meg a HR részét (`homeRampCap`).
3. **Az ÚJRAKÜLDÉS-sorok elöl.** A claim-sorrend: [TESZT]-lead → ÚJRAKÜLDÉS-sor (`RESEND_FIRST`) → rangsor (`DISPATCH_PRIORITY`) → `queued_at`. Az országok közti forgatás (`rotateByCountry`) stabil rendezés, így minden országban a saját újraküldései mennek elsőnek.

**Élesen teendő.** Nincs DB-írás: a tárolt `holdCap` 100 maradhat, a kód a 150-es padlóval számol. A tartás teljes feloldása (a ramp növekedése 150 fölé) továbbra is `npx tsx scripts/outreach-dispatch.mts ramp release`, ez külön döntés.

**Kapuk.** `scripts/cold-ramp-selftest.mts` (padló, tartás, tick-adag), `scripts/dispatch-country-rotation-check.mts` ⑤ (újraküldés elöl, 150-es nap: HU 100 + HR 50).

**Visszafordíthatóság:** 🔄 olcsó (a padló egy paraméter). **Elvetett:** a `holdCap` kézi átírása 150-re (a következő fék-ítélet visszaírná, és új ország nyitásakor újra kézi lépés kellene).
