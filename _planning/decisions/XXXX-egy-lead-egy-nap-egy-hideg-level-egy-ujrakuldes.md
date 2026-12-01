## ADR-XXXX — Egy lead, egy nap, egy hideg levél; egy újraküldés; a DSN a saját levelére

**Dátum:** 2026-12-01 · **Döntött:** koordinátor (cit96bd8170), brief `~/rc-briefs/ujrakuldes-hurok-20261201.md` ·
**Kiegészíti:** ADR-0526 (napi keret, újraküldés elöl), a 2026-11-30-i „nem kézbesült = nem kiküldött” szabály
(600df1b5) és a visszapattanás utáni újraküldés (3c423000, b5c8e8db)

**Kontextus.** 2026-12-01 07:00 UTC-től a „Nyugi-lak, Tiszakécske” lead 131 hideg levelet kapott (11-30-án már 30-at),
~2 percenként, felváltva a nyugilak@gmail.hu és a nyugilak@gmail.com címre; a Káma vendégház (citromail) 9-et.
Mérve (éles napló + `outreach_dispatch`): MINDKÉT Nyugi-lak cím 5.1.1-gyel visszapattan. A .hu levél visszapattanása
a lead „javított címére” (.com, szolgáltató-elírás) sorolta újra a megkeresést; a .com visszapattanása a lead MÁSIK
címét — a .hu-t — tekintette javított címnek (`correctedAddress` csak az aznapi DSN-csomag hibáit ismerte). Az
„újraküldésre jelölve” jelet (sor-jegyzet `ÚJRAKÜLDÉS`) a sikeres küldés saját jegyzete felülírta, így minden következő
visszapattanás újra „első” volt; a visszavett levél (`email_sent_at` levéve) a napi keretbe nem számít, és a cím-szintű
egy-lövés (`emailAlreadyMailed`) ugyanezt a levett bélyeget olvassa. A Káma-eset ugyanez a feladó-oldali
spam-elutasítással: ugyanarra a címre sorolt vissza, újra és újra.

**Döntés.**
1. **Minden kiment hideg levél egy sora megmarad** (`cold_mail_log`, 0172 — a „nem kézbesült” visszavétel nem törli):
   lead, prospect, cím-kulcs, Message-ID, újraküldés-e, visszapattant-e. A 0172 visszatölti, amit a DB tud
   (`email_sent_at`, a visszavett sorok utolsó kísérlete, a kísérlet-címke első levele).
2. **Egy lead egy megkeresést legfeljebb EGYSZER kap újraküldéssel** (javított címre, vagy feladó-oldali elutasítás után
   ugyanarra): ha a leadnek már volt újraküldése (vagy két levele), a következő visszapattanás VÉGLEGES — a sor `held`,
   `VISSZAPATTANT … VÉGLEG nem kézbesült`, a bélyeg lekerül (nem számít kiküldöttnek), és nem kerül vissza. Egy már
   sorban álló ÚJRAKÜLDÉS-sor is így jár, ha az újraküldés elhasználódott. A javított cím soha nem lehet a lead egy
   korábban visszapattant címe.
3. **Egy leadre és egy címre 24 órán belül legfeljebb 1 hideg levél, bármilyen úton** — kemény őr a küldés atomi
   claimjében, közvetlenül a sendMail előtt (cím- és lead-zár alatt). Ha elsülne: a levél nem megy ki, a ház azonnal
   riasztást kap (levél + SMS, leadenként 6 óránként egyszer). A kiküldő claim az ilyen sort érintetlenül sorban hagyja,
   amíg a nap le nem telik — ezért a javított címre menő újraküldés a KÖVETKEZŐ napon megy (a tulaj tesztleadje kivétel).
4. **A DSN a saját levelére párosul:** a DSN-ben visszaküldött eredeti Message-ID szerint, ennek híján a cím
   utóbbi 6 órás levelére; ha a leadnek azóta későbbi levele ment, a régi cím DSN-je nem érinti; egy DSN egyszer számít
   (a 14 napos újraolvasás sem alkalmazza újra).

**Következmény.** A napi keret szabálya nem változik (a nem kézbesült továbbra sem számít bele) — a hurkot a fenti négy
szabály zárja, nem a keret. A 2026-11-30-i eXpurgate-blokk utáni ~45 kettős levél (első el sem ment, a második igen)
az új szabállyal a következő napra csúszott volna. Önteszt: `scripts/cold-once-check.mts` (pre-commit).
