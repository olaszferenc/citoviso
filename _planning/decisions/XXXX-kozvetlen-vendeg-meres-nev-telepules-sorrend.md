## ADR-XXXX — Közvetlen vendég mérése: honnan jön a foglalás, mit keresnek a Google-ben, és ki áll elöl a „név + település” keresésre

- **Dátum:** 2026-12-03
- **Státusz:** elfogadva (tulaj 2026-12-03: „Induljon a két mérés meg a levélváltozat.”; session `citbc5ac2c7`) · **Élesítés:** NINCS (a `0175` migráció és a tick a következő main-élesítéssel megy ki; élesi `--go` csak külön tulaj-engedéllyel)
- **Épít:** ADR-0538 (portál-jelenlét), ADR-0108 (first-party forgalommérés, `site_visit`), ADR-0415 (Search Console automata beküldés), ADR-0026/0463 (webes kereső, $0).
- **Érinti:** `migrations/0175_direct_guest_measure.sql` (új), `src/db/schema.ts`, `src/analytics/guestContact.ts` (új), `src/analytics/siteVisit.ts`, a nyilvános szerver foglalás + érdeklődés POST-ja, `src/visibility/googleSearchConsole.ts`, `src/visibility/searchConsoleQueries.ts` (új), `scripts/search-console-tick.mts`, `src/scraper/portalPresence.ts`, `scripts/portal-presence-search.mts`, `scripts/direct-guest-check.mts` (új kapu), `scripts/portal-presence-check.mts`, `hooks/pre-commit`.

### A kiváltó
A tulaj a portálos levél első két változatát elvetette: a „mellé, nem helyette” megnyugtatás nem különbség; a laikus szállásadó kérdése „hogy fognak megtalálni a Google-ben?”. A tulaj megfigyelése: a vendég a portálon választ, aztán „<név> <település>” kereséssel keresi meg a szállás saját oldalát — ennél többet kell ígérni, de előbb magunknak mérni. Duna Vibe House (egyetlen előfizető) első 30 napja: 773 egyedi látogató, ~49 Google, ~150 Facebook, 8 foglalási kérés, 1 elfogadott — a kérés forrása viszont nincs rögzítve, a keresési adatot nem olvassuk.

### Döntés
1. **A saját oldalon: honnan jött a foglaló / érdeklődő vendég.** Minden sikeres foglalási kérés és érdeklődés egy `site_guest_contact` sort kap; a forrás az UGYANAZON látogató (napi `site_visit` hash) mai első külső hivatkozója, az oldal saját hosztja belső lapozás, nincs ilyen → `direct`. Tűz-és-felejts: a vendég kérése sosem vár rá. A napi hash miatt a tegnap Google-ből jött, ma foglaló vendég `direct` — a külső forrást alulszámolja, soha nem felül. Ez az érdeklődés EGYETLEN számlálója (az levélként megy ki, máshol nincs tárolva).
2. **A saját oldalon: mit kerestek a Google-ben.** A Search Console tick (15 perc) oldalanként legfeljebb 12 óránként lekéri a `searchAnalytics.query`-t (dátum + keresés, az oldal hosztjára szűrve, 10 napos ablak 2 nap késéssel, upsert), `search_console_query` táblába. Ingyenes API, a már tulajdonos service account. Minden hívás `search_console_event` (`queries`) sor — az adat nélküli oldal sem kérdeződik 15 percenként.
3. **A leadnél: ki áll elöl a vendég keresésére.** A portál-kereső kérdése a vendégé lett: „<név> <település>” (a szakmaszó csak település nélkül). Ugyanabból a találati oldalból a jelenlét (hits) mellett a SORREND is tárolódik: `raw.portalSearch.serp = {engine, query, top[], firstBig{portal,rank}, ownRank}`. A levél sorrendet CSAK Google-találatból (Startpage, `--engine google`) állíthat; a Brave saját index → csak jelenlét. Levél-szabály (`serpPortalAhead`): Google, nagy portál az első háromban, és a lead saját oldala nem előzi meg; „az első találat” csak az 1. helyen.

### Elvetett
- **A foglalási kérés forrása a böngészőből (UTM / JS):** a vendégoldal JS nélkül is működik (ADR-0108); a szerveroldali napi hash elég, és reklámblokkoló nem veszi el.
- **Fizetős rangkövető (SERP API):** tilos (fizetős eszköz nem, ADR-0477).
- **Brave-sorrend a levélben:** nem a Google sorrendje; a „Google-ben az első” mondat abból hamis lehetne (§B.17).

### Visszafordíthatóság 🔄
Két új tábla, a régiekhez nem nyúl; a tick-lépés és a POST-hívás egy-egy sor. A `serp` csak új kulcs a `raw.portalSearch`-ön.
