## ADR-XXXX — Üzleti adatlap mint kontakt-forrás (Airbnb EU-DSA cégadat + ország-cégjegyzék, GR: ΓΕΜΗ); a builder-oldal honlap marad

**Dátum:** 2026-12-16 · **Döntött:** az „Új ország (EUR)” koordinátor briefje (gr-inditas/C-gorog-forrasok, Ferenc GR-célja alapján) ·
**Állapot:** kód kész, kézi futás (`kontakt-ceg`), élesítés és cron a koordinátor döntése

### Kiváltó

GR-ben nincs a PT RNAL-hoz hasonló nyilvános szállás-regiszter (ΜΗΤΕ nem nyilvános, AADE ΑΜΑ belépéses). A 12-16-i
módszer-próba (`~/rc-briefs/orszag-meres-eur/modszer-gr.md`) 30 honlap nélküli GR szállásból 17-nek talált e-mailt; ebből
5 builder-/saját oldal (honlapos), 3 a ΓΕΜΗ cégjegyzékből, 2 az Airbnb „üzleti házigazda” blokkjából.

### Döntés

1. **Üzleti adatlap = általános kontakt-forrás** (`src/scraper/businessRecord.ts`, lépés: `ops/lanc/kontakt-ceg/`). Egy adatlap a
   szállást üzemeltető vállalkozás törvény szerint nyilvános rekordja: név, cím, e-mail, telefon. Adapterek:
   - `airbnb_business` — az Airbnb-hirdetés EU-DSA blokkja (PROFESSIONAL_HOST_DETAILS_MODAL); a lead tűje körül az Airbnb térképes
     keresése (kis doboz, telítettnél negyedelve, majd egy szélesebb), csak a „Business host” kártyák ≤ 0,6 km, legközelebbi elöl;
   - `gemi` — a görög ΓΕΜΗ (publicity.businessportal.gr): név-autocomplete → company/details JSON, token nélkül.
   Országonként a szótár `businessRecordSources` kulcsa kapcsolja (GR: mindkettő).
2. **Bizonyítás** (`businessRecordProvesLead`): az adatlap telefonja = a lead telefonja, VAGY a vállalkozás neve / kereskedelmi címe /
   hirdetés-címe a lead nevének pontos jellemző szavait viseli ÉS a címe a lead településén van (görög és latin írás egyben).
   Törölt cég nem bizonyít. Csak a gazda SAJÁT postafiókja: ingyenes szolgáltató, vagy a vállalkozást / szállást megnevező domain; a
   kezelő iroda postafiókja jelölve, soha nem írjuk.
3. **A kapu szerkezetileg olvas:** a `findContactEvidence` ②a lépése az adatlap-URL-t (Airbnb `/rooms/<id>`, GEMI `/company/<id>`)
   a forrás saját olvasójával nyitja meg, és ugyanezt a szabályt alkalmazza; igazolt cím fajtája `register`.
4. **Udvariasság:** sima HTTP, belépés és token nélkül; Airbnb ≥ 6 s, GEMI ≥ 3 s két kérés között; 30 napos HDD-gyorsítótár
   (`/mnt/hdd/citoviso/rc-briefs-data/uzleti-adatlap/`); 403/429 → 1, 3, 10 perc múlva újra, csak az utolsó elutasítás után 1 órás fék.
5. **A builder-oldal honlap marad** (ADR-0037, ADR-0307, koordinátor 12-06): a wixsite / webnode / site123 / weebly / jimdo / blogspot
   aldomain a szállás saját (gyenge) honlapja; ha a honlapcheck megtalálja, a lead kiesik a no_site körből (`foundSiteStep` →
   outdated/modern). Ezért a builder-oldal no_site-ra nem kontakt-forrás; a GR mérésben a builder-oldalas helyek eleve honlaposak voltak.

### Mérés (vak, 2026-12-16/17, emberi beavatkozás nélkül)

Minta: 91 új GR no_site szállás (61 a B-vak bejárásból 7 régióban: Rethymno, Kalambaka, Parga, Thassos, Nafplio, Korfu, Naxos;
30 véletlen élő GR-M no_site e-mail nélkül; a modszer-gr.md 30 szállása kizárva). Futás: `ceg-match.mts --cc GR --jsonl`, ~2,8 perc/szállás.

- **Igazolt saját e-mail: 5/91 = 5,5%** (airbnb_business 4, gemi 1); kézi átnézés: 5 jó · 0 gyenge · 0 rossz.
- Telefonnal bíró lead 28/91 → 3 igazolt (11%); telefon nélküli 63 → 2 (név + település).
- 55 leadnél volt „Business host” kártya ≤ 0,6 km-en, de a kötés (telefon vagy pontos név + település) nem állt meg: a
  hirdetésnév eltér a Maps-névtől, és telefon nélkül nincs második kulcs.
- A builder-oldal próba (a név alapján kitalált wixsite/site123/webnode/weebly/jimdo/sites.google aldomain, név + település/telefon a lapon): 0/91.

Következtetés: a forrás pontos (0 rossz), de GR-ben egyedül nem viszi a 20%-ot. A legnagyobb rés a lead telefonszáma (69% hiányzik);
a következő általános szabály a lead telefonjának megszerzése a kontakt előtt (Maps-adatlap), utána ugyanez a lépés újrafut.
