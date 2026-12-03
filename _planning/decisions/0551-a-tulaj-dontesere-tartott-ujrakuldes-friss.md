## ADR-0551 — A tulaj döntésére tartott újraküldés friss ajánlatként a lapra kerül, vagy mért okkal kizárva

**Dátum:** 2026-12-03 · **Döntött:** a tulaj (08:23, a koordinátoron át: „Igen, kapjanak második levelet, ha nincs kockázat.”) · **Kiegészíti:** ADR-0532 (egy újraküldés leadenként), ADR-0549 (a tulaj Mehet-je)

### Helyzet
2026-11-27-én 84 lead sora `held` lett „TARTVA: újraküldés (Gmail-spam ablak 11-16…11-18) — csak a tulaj külön döntésére” jegyzettel: a 11-16 és 11-18 közötti hideg levelük kézbesült, de a Gmail spam-mappájába került. A prospect-bélyeget a `requeueResend` már levette. A sorokat semmi nem vitte tovább, a kérdés pedig nem jutott el a tulajhoz.

### Döntés
1. A „TARTVA: újraküldés …” sort a kiküldés karbantartása (`releaseResendDecisionHolds`, `scripts/outreach-dispatch.mts`) kódból méri (`resendDecisionExclusion`). **Kizárva** jár neki, ha:
   - válaszolt, leiratkozott (a lead bármely prospectje vagy maga a cím), Poe „elutasító / nem érintett”-nek sorolta, vagy „ne keressük” jelet kapott;
   - a lead kizárt, nincs e-mailje, vagy nincs kiküldött levele;
   - a levele visszapattant, vagy az egyszeri újraküldése (ADR-0532) már elment;
   - rendelést adott;
   - az első levele után megnyitotta a tervét vagy rákattintott a linkre (a tulaj saját, jelöletlen másolatának megnyitása kivétel). Aki látta, annál nem spam-esetről van szó.
   A kizárt sor jegyzete `TARTVA: újraküldés kizárva — <ok>`, és többé nem kerül elő.
2. Ha nincs kizárás, a sor **friss ajánlatként** a láncba megy (`QA_WAIT_NOTE`): terv-frissítés, kontakt-igazolás, ellentmondó cím, render-kapu, második terv, majd a tulaj lapja. Csak a tulaj Mehet-jére megy ki. Kiküldési sorba közvetlenül nem kerül.
3. A levél jelölése **újraküldés** marad: a `cold_mail_log` `resend`-nek írja, mert a leadnek már volt levele, és ez elhasználja a lead egyetlen újraküldését (ADR-0532).

### Mérés (élesen, csak olvasva, 2026-12-03 ~09:10)
- 84 sor: kizárás 0.
- A lead-kapuk ma: 80 átmegy, 3 ellentmondó cím, 1 e-mail-tartás.
- A tervek 11-07 és 11-17 között készültek, régi generátorral, ezért a lánc újratervezi őket. A lapra a render-kapu passza után kerülnek.

### Ellenőrzés
`scripts/approval-chain-e2e.mts` ⑦: a kizárás nélküli sor a láncba megy, a visszapattant, a megnyitott és a levél nélküli sor okkal kizárva, a kizárt sor nem kerül újra elő.

### Ugyanez az elv: az iker-tartás újramérése (koordinátor, 2026-12-03)
A „TARTVA iker: a közös kontaktra már ment megkeresés (…)” tartást eddig egyszer mérte a gép, a soron kívüli felvételkor, és utána senki nem mérte újra. Élesen 12-03-án a 98 „Tamás Apartmanház” iker-sorból 84-nél már nem volt iker: egy portál-oldal (freecancellations.com) idegen címei kerültek „saját honlap” kontaktként a Tamás-leadre. Ezt a forrás-oldalon a kontakt-állomás javítja.

**Szabály:** a karbantartás minden körben újraméri a tartást ugyanazzal a szabállyal (`releaseStaleTwinHolds` → `twinAlreadyContacted`, a megkeresett leadeket egyszer olvassa be: `contactedLeads`).
- Ha ma nincs iker, a sor visszamegy a láncba (`QA_WAIT_NOTE`). E-mail nélkül az e-mail-nélküli tartás veszi át (`syncNoEmailHolds`), a többit a lánc kapui és a tulaj Mehet-je döntik el, a küldés pedig a felvételkor még egyszer méri az ikret.
- Valódi iker esetén a sor marad.

**Mérés (12-03):** 139 iker-sorból 84-nél ma nincs iker (69 e-mail nélküli, 15 e-mailes), 55 valódi iker marad.
**Ellenőrzés:** `scripts/approval-chain-e2e.mts` ⑦: az elavult iker-tartás a láncba megy, a valódi iker marad.

### Javítás az élesítés után (2026-12-03, prod/20261203-1341)
Élesen mind a 84 sor „kizárva — nincs kiküldött levele” okkal állt meg. A 11-17/18-i leveleik bélyegét a `requeueResend` még a napló (`cold_mail_log`, 0172) visszatöltése előtt levette, így a naplóban nincs soruk. A prospectjük viszont `sent` (83 + 1 `created`).
- **Levél-bizonyíték:** naplósor VAGY `sent` állapotú prospect. Az első levél ideje a látogatás-kizáráshoz a kettő közül a korábbi (a prospect létrehozása).
- **Napló-visszatöltés:** a láncba engedéskor a napló nélküli levél bekerül a naplóba (`source = 'backfill'`, a prospect címe és ideje, mint a 0172-nél), így a következő levél a lead újraküldéseként számít (ADR-0532).
- **Újramérés:** a kizárást a karbantartás minden körben újraméri. A valódi okok (válasz, leiratkozás, visszapattanás, látogatás, elhasznált újraküldés) igazak maradnak, a sor csak akkor jön ki a kizárásból, ha maga a mérés volt hibás.
Az e2e ⑦ új esete: napló nélküli levél, `sent` prospecttel → a láncba megy, és a levele `backfill`-ként a naplóba kerül.
