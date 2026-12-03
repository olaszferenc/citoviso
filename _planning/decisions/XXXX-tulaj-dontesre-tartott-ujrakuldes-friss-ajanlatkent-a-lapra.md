## ADR-XXXX — A tulaj döntésére tartott újraküldés friss ajánlatként a lapra kerül, vagy mért okkal kizárva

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
