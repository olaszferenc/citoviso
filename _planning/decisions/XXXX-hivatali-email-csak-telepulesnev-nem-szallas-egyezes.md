## ADR-XXXX — Hivatali e-mail-cím nem szállás-kontakt; a puszta településnév és a pontjától messze eső város nem szállás-egyezés

- **Dátum:** 2026-12-02
- **Státusz:** elfogadva (koordinátor `cit96bd8170`, brief `hivatali-email-nem-kontakt-20261202.md`; minőségi kolléga `cit4155cc10` jelzése; SUB `cit74042cf5`)
- **Felülírja:** a 2026-11-29-es kivételt (`foreignMailbox.ts`, `foreign-mailbox-check` „onkormanyzat@fuzer.hu” saját-cím kontroll): „egy városháza futtathat saját hostelt, ezért a hivatali címet nem utasítjuk el”.
- **Érinti:** `src/scraper/publicBodyMailbox.ts` (új), `src/scraper/lodgingMatch.ts` (új), `src/scraper/settlementGazetteer.ts` (új) + `src/countryLexicon/settlements/{hu,hr}.json` (új adat), `src/countryLexicon/{hu,hr}.json` (4 új kulcs), `src/scraper/foreignMailbox.ts`, `src/scraper/enrichWebSearch.ts` (`isBusinessEmail`), `src/console/leadContactRules.ts` + `src/console/data.ts` (kurátori mentés), `src/outreach/sharedContactGate.ts`, `src/console/approvalQueue.ts`, `src/outreach/sendBatch.ts`, `scripts/public-body-mailbox-check.mts` (új őr), `scripts/foreign-mailbox-check.mts`, `hooks/pre-commit`.

### A jelzés
A „Kocsér” lead (élesen `1dd93031`) terve a jóváhagyó lapon állt, egyetlen kontaktja `jegyzo@kocser.hu`. A név egy település neve, a lead városa Nagybörzsöny (Széchenyi u. 7), szállásadat nincs (mintakép, mintaszobák).

### Diagnózis (élesen, csak olvasva)
- **A név:** a Magellan-felderítés (Pest megye, `lead_provenance` discovery = „Kocsér”, Maps-hely `0x476a8d005011929f:0x300d9089a1546fb2`, 11-16) a Maps-bejegyzés nevét vette át. Egy puszta településnév egy nagybörzsönyi ponton nem szállás neve, de a felderítés ezt nem vizsgálta.
- **Az e-mail:** Neo kurátorként írta be 11-25 03:00-kor (`lead_activity` data.edit, `raw.emailCuratedAt`). A kurátori mentés (`checkLeadContact` → `foreignMailboxReason`) a hivatali címet a 11-29-es kivétel miatt nem utasította el. A scrape-szűrő `PUBLIC_BODY_EMAIL_RE`-je csak az `onkormanyzat` szót és a `.gov` domaint ismerte, a `jegyzo@`, `hivatal@`, `titkarsag@<település>.hu` alakokat nem.
- A sor 11-25 03:24 óta `held` / „JÓVÁHAGYÁSRA VÁR” állapotban van.

### Döntés
1. **Hivatali postafiók soha nem szállás-kontakt** (`publicBodyMailboxReason`, a `foreignMailboxReason` része, így a kurátori mentés, a scrape-szűrő, a jóváhagyó lap és minden küldés-kapu olvassa). Mindhárom jel országonként adat a szótárban, és minden ország mintája minden címre érvényes:
   - ① a helyi rész hivatalt nevez meg (`publicBodyMailLocalRegex` — HU: jegyzo, polgarmester, hivatal, onkormanyzat, varoshaza, pmh…; HR: opcina, grad, nacelnik, procelnik…), bármely domainen;
   - ② állami vagy önkormányzati domain (`publicBodyMailDomainRegex` — gov.hu, police.hu, *onkormanyzat*; gov.hr, opcina-*.hr, grad-*.hr, mup.hr; és minden `*.gov` / `*.gov.<cc>`);
   - ③ a domain maga egy település neve az ország ccTLD-je alatt (kocser.hu, harkany.hu, mail.totkomlos.hu, dubrovnik.hr; a településlista dönt). **Kivétel:** ha a helyi rész szállást nevez meg (`lodgingMailboxWords`: kulcsoshaz@morahalom.hu, zarandokszallas@fajsz.hu, camping-trsteno@trsteno.hr) vagy a lead nevének egy saját szavát viseli (deakkuria@ a „Deák-kúria” leadnél). A város által üzemeltetett szállás így a saját postafiókján elérhető marad, a jegyzőé viszont nem kontakt. Ez a 11-29-es kivétel jogos fele.
2. **Puszta településnév nem szállás-egyezés** (`lodgingMatch.bareSettlementName`): ha a név egy település neve, és legfeljebb közigazgatási szavak állnak mellette (`bareTownAdminWords`: község, város, polgármesteri hivatal…; grad, općina…), a lead nem kerül a jóváhagyó lapra, és nem megy ki levél. Szálláslét jelölő szóval („Hotel Visegrád”, „Harkány Panzió”) a név szállásé marad.
3. **Kétes egyezés = a lead városa messze van a saját térképi pontjától** (`cityFarFromPin`, 40 km fölött, a legközelebbi azonos nevű településhez mérve). Ilyenkor a város vagy a pont másé, és a lead nem megy ki. Azért 40 km, mert a horvát szigeti leadek városa gyakran a sziget városa (Korčula ↔ Blato, 25–31 km).
4. **Nem lett szabály (mérve, túl zajos):** a név belsejében álló, a ponttól messze eső településnév. A falunevek közszavak és keresztnevek is (Liget, Szarvas, Marina, Balaton): 1891 találat, szinte mind valódi szállás. Ugyanígy a címszövegben álló település: a horvát cím a településrészt írja (Bilo, Varoš, Dolac), amely egy 150 km-re lévő falu névrokona.
5. **Semmi nem íródik a leadre.** A szabály a lapon és a küldéskor ítél, ezért a már fent lévő érintett leadek a következő lap-frissítéskor (≤ 20 mp) maguktól lekerülnek, a kijavított név vagy város pedig felszabadítja a leadet. A `[TESZT]` lead kivétel.
6. **Településlista adatként:** HU: Wikidata, minden KSH-kódos (P939) település a koordinátájával (3177); HR: OSM place=city|town|village (6021 név). Új ország = új adatfájl. Ahol nincs lista, ott a 2. és a 3. szabály, valamint az 1/③ nem ítél. Az őr megköveteli, hogy minden szótáras országnak legyen listája.

### Mérés élesen (2026-12-02, csak olvasva, aktív leadek, a végleges szabályokkal)
| ország | hivatali e-mail | csak-településnév | város messze a ponttól | bármelyik | ebből a jóváhagyó lapon | ebből már kiment |
|---|---|---|---|---|---|---|
| HU | 195 | 318 | 21 | 488 | 4 | 24 |
| HR | 10 | 93 | 38 | 137 | 0 | 0 |

A lapon a „JÓVÁHAGYÁSRA VÁR” sorok közül négy esik ki: Kocsér (`1dd93031`), Szuha Panzió (hivatal@szuha.hu), Hét vezér turistaszálló (webmester@gelse.hu), Harka (a név csak település; az e-mailje harkaapartmanhaz@gmail.com, a nevét kell javítani). Ez felső becslés, mert a lap további szűrői közül néhányat már a többi kapu is kivesz.
