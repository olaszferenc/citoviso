## ADR-0608 — Meglévő domain bekötése: harmadik domain-opció, a digitális kolléga viszi végig (az ADR-0020 `own` ága)

**Dátum:** 2026-12-01 · **Döntött:** tulaj („Oké, mehet!” a briefre; a terv után „Domain: ok mehet”, a koordinátor cit96bd8170
javaslatára) · **Folytatja:** ADR-0020 (③ meglévő saját domain = támogatott eset), ADR-0395 (Cím lépés), ADR-0372/0394
(DNS/TLS-várakozás, tanúsítvány) · **Terv:** `assets/design-refs/console/meglevo-domain/` (A elrendezés).

**Kontextus.** Az ADR-0020 a meglévő saját domaint (`own`) támogatott esetnek mondta, de nem volt megvalósítva: a konfigurátor
csak aldomaint és nálunk vett nevet kínált, a szerver az `own`-t csendben aldomainre cserélte, a Webcím fül csak vételt ismert.
A tulaj: „három opciót kell … feltüntetni … a megrendelésnél: .hu saját domain · a Citoviso-s aldomain · van honlapom,
átregisztrálnám”, és „egy botnak … vagy egy digitális kollegának ezt az egészet … menedzselnie a felhasználót”. Korábbi szabály
(11-04): a tulaj csak belépést ad, a kolléga Chrome-ban mindent beállít; „tulaj-lépések” útmutató tilos.

**Döntés.**
1. **Három lehetőség** a rendelés Cím lépésén egy listában (A): Citoviso-s cím · Új saját cím · „Van már domainem / honlapom —
   átkötném”. A harmadik **díjmentes, hűség nélkül**; piaconként kapcsolható (`pricing_config.own_domain_offered`, Árazás →
   Saját domain panel). A Webcím fülön a már előfizető is kérheti („Van már domainje / honlapja?”).
2. **Felismerés** (`src/domains/ownDomain.ts`): a konfigurátor tisztító szabálya, majd NS → szolgáltató, MX → levelezés, A → régi
   honlap, regisztráció (NS vagy RDAP). Senki nevén lévő név **nem köthető át** (felajánljuk a vételt); al-név és a platform-cím
   elutasítva. A szerver a rendeléskor újra felismer — hamis POST nem nyit szálat nem létező névre (409 `domain_refused`).
3. **A szál** (migráció 0189: `domain_connection` + `domain_connection_message`): fizetés után magától nyílik (indító levél),
   tenantonként egy nyitott. Állapotok: belépésre vár → belépés megadva / átvételt kért → (kérdés ↔) → beállítva (ellenőrzés)
   → él. A kérdés-válasz **a Webcím fülön és e-mailben** fut; minden levél tárgya `[DC-xxxxxxxx]`, a válasz ezzel talál vissza
   (`ingestReplies`), az idézett rész levágva. Feladó: `DOMAIN_DESK_EMAIL` (a Zoho-fiók aliasa); üresen a platform-feladó.
4. **Hozzáférés-sorrend:** Domain Connect (csak a `DOMAIN_CONNECT_PROVIDERS` listán szereplő szolgáltatónál — ma üres, mert a
   sablonunkat a szolgáltatóknál be kell jegyeztetni; addig a felület nem ígéri) → **szolgáltatói belépés a Webcím fülön**,
   AES-256-GCM-mel lezárva (`DOMAIN_CRED_KEY`; kulcs nélkül a gép nem fogad belépést, a ház riasztást kap) → tartalék: a vevő
   átadja a domaint (a kolléga intézi, .hu-nál nyilatkozattal). **E-mailben jelszót soha nem kérünk**; üzenetbe írt jelszót a
   gép kitakar, nem használ, és erről levelet küld.
5. **A digitális kolléga (Neo)** a konzol `/domain-desk` lapján dolgozik a saját fiókjával, a saját Chrome-jában: a belépést
   szándékosan nyitja meg (a szálban naplózva), csak a `@` és a `www` A-rekordját állítja a szerverre (az MX és minden más marad),
   a vevőnek a vevő nyelvén ír (kérdés = a vevőre várunk), majd „Beállítva”. A „Beállítva” **törli a belépést és a kódot**.
   A dev-gépen a relé (`scripts/domain-desk-relay.mts`, 2 perc) minden új vevő-eseményt jegyként és jelzésként ad át neki
   (titok a jegyben soha); RUNBOOK §11.
6. **Élesítés méréssel** (a 2 perces `resume-domains`): A-rekord = `DOMAIN_TARGET_IP` → a név a tanúsítvány-listára kerül
   (`tenant-tls-domains`) → érvényes tanúsítvány → `site.custom_domain` + újrarenderelés + kész-levél. 24 óra állás → egy
   operátor-riasztás.

**Elvetett.** A díj/hűség/küszöb mezők a meglévő domainhez (a mockban szerepeltek): a tulaj 0/0-t döntött, nincs mit állítani.
Jelszó e-mailben: nem — a postafiók nem titok-tár, és a levél továbbítható.

**Őr.** `scripts/own-domain-check.mts` (land-blocking, saját scratch DB): titkosítás, kitakarás, felismerés, a szál végig,
kulcs nélküli elutasítás, e-mailes válasz a szálba, levelek, bekötés; `--self-test` szabotázzsal piros.

**Élesítés (külön engedéllyel).** Deploy + 0189 (additív). Éles `.env`: `DOMAIN_CRED_KEY` (32 bájt, hex/base64);
a Zoho-alias `domain@citoviso.com` létrehozása után `DOMAIN_DESK_EMAIL=domain@citoviso.com`. Dev-gép: cron a reléhez.
