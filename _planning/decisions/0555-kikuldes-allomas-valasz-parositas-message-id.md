## ADR-0555 — Kiküldés-állomás: válasz-párosítás Message-ID-ből és a lead domainjéből; a késve olvasott DSN; az IP-tiltólista napi újrapróbája; elírt domainre nem küldünk

**Dátum:** 2026-12-03 · **Kérte:** a koordinátor (`cit96bd8170`) egy csak-olvasó vizsgálat alapján; mérés és kód: az áteresztés (`cit2fe66e73`) · **Kapcsolódik:** ADR-0339 (válaszok), ADR-0532 (egy újraküldés), ADR-0551 (a tulaj döntésére tartott újraküldés)

### 1. Válasz-párosítás
**Eset:** 12-02 17:43, egy HR válasz (Pension Perišić) „nem lead”-ként eldobódott. A levelünk a kontakt@pension-perisic.de címre ment, a válasz @perisic.com-ról jött (a lead saját honlapja), In-Reply-To nélkül.

**Szabály** (`classifyReply`), ha a feladó és a levelünk címzettje nem egyezik:
- A válasz In-Reply-To / References fejlécében szereplő Message-ID az egyik hideg levelünké (`cold_mail_log.message_id`) → a válasz annak a levélnek a leadjéé.
- Ha nincs ilyen egyezés: a feladó domainje a megkeresett lead SAJÁT domainje (a nem freemail címei és a saját honlapja, portál soha) → a legutóbb megkeresett ilyen leadé.
- A freemail-domain soha nem egyezés.

**Utólagos felvétel:** a gyűjtő átadja a fejléceket (`refs`), a REPLY_RULE 3 lesz. Így a gyűjtő egyszer 35 napra visszaolvas, és a már eldobott válasz is bekerül.

### 2. A késve olvasott DSN
**Eset:** a 11-30/12-01-i DSN-eket a régi szabály még a levél-napló (0172) előtt dolgozta fel. A 11-30 08:50–11:10 UTC között levelet kapott 59 leadből 54 sora ma is „e-mail kiment”, vagyis kiküldöttnek számít.

**Szabály:**
- A BOUNCE_RULE 3 lesz: a gyűjtő egyszer 14 napra visszaolvas, és a DSN a saját levelére talál (Message-ID, ennek hiányában cím és időablak, `bounceLetter`).
- A 24 óránál régebben érkezett, feladó-oldali spam-ítélet NEM kerül automatikusan vissza a sorba. „TARTVA: újraküldés (…, késve feldolgozva)” jegyzetet kap, és az ADR-0551 útján, friss ajánlatként a tulaj lapjára megy: kizárásokkal, a tulaj Mehet-jével.
- Akinek azóta levele ment (`superseded`), annál a régi DSN-nek nincs hatása.

### 3. IP-tiltólista: vár, és naponta egyszer újrapróbál
**Eset:** a citromail / indamail / vipmail (mx.dka.mailcore.net) 12-03-án 5 levélből 5-öt elutasított, mert a szolgáltató kimenő IP-je szerepel a cbl.mailcore tiltólistáján.

**Döntés (koordinátor):** saját VPS-ről közvetlen MX-kézbesítés most NEM lesz.

**Szabály:**
- Az ilyen elutasítás a levélnél `listing …` jelölést kap, a sor pedig „VÁR (IP-tiltólista) …” jegyzetet. A nem kézbesült levelek közé számít.
- A sor 24 óra múlva újraküldésként visszamegy a kiküldési sorba (`releaseListingWaits`). A tulaj igen-je már fedi, a cím nem lesz rossznak jelölve.
- A tiltólistás elutasítás nem használja el az egyszeri újraküldést (`oneResendUsed`).
- Hetente mérjük; ha tartós, a koordinátor visszahozza döntésre.

### 4. Elírt szolgáltató-domain
**Eset:** a Finta Vendégház kiküldési sorban állt fintaildiko@gmail.hu címmel. A gmail.hu-nak van MX-e, de a postafiókjai nem léteznek; ez okozta a 11-30-i visszapattanás-hurkot is.

**Szabály** (`typoVerdict`):
- A listás elírt domainre (gmail.hu, gmail.co, gmial.com, gmai.com, gnail.com, hotmial.com, freemial.hu …) SOHA nem megy levél.
- A javított párra (gmail.com …) csak akkor, ha a lead más forrása igazolja: a lead többi címe, vagy egy elfogadott, nem portálról származó kontakt.
- Igazolás nélkül a sor tartást kap: „elírt e-mail-domain (…)”.
- A DNS nem dönt. A tárolt elírást a karbantartás is csak igazolással javítja.

### Ellenőrzés
- `scripts/outreach-reply-check.mts` ⑪ (rontott változattal)
- `scripts/cold-once-check.mts` (a tiltólistás elutasítás nem újraküldés; bekötés)
- `scripts/email-label-check.mts` (elírás: tartás / igazolt pár)
