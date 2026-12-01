## ADR-0529 — Országonkénti feladó-postafiók a hideg levélnek; semleges válasz- és platform-feladó

**Dátum:** 2026-11-30 · **Döntött:** tulaj („Ok”, a koordinátor cit9b4690e3 briefje: `~/rc-briefs/orszagos-postafiok-20261130.md`) ·
**Folytatja:** ADR-0521 (országonkénti feladónév az ország sorában) · kapcsolódik: ADR-0459 (hideg sáv)

**Kontextus.** Az ADR-0521 után a horvát levél „Ana Kovačić” névvel ír alá, de a címe a közös
`ajanlat@getcitoviso.com`; a válasz a tulaj személyes postafiókjáról (`OUTREACH_FROM`, a helyi rész a tulaj
neve) ment vissza — minden ország válaszlevelében a magyar személynév látszott. Mérve 2026-11-30 (élesi olvasás):
a `getcitoviso.com` a Websupport-hosting (`olaszferenc_1`, id 26458344) alatt van, domain-id 5054889, egyetlen
postafiók az `ajanlat@` (countryCheck=false); a citoviso.com Zoho-fiókján az `info@` alias él (355 bejövő), és a
`foglalas@` aliasról az SMTP-fiók már küld (183 levél) — tehát alias-feladóként küldhető.

**Döntés.**
1. **Ország = saját postafiók** (`src/outreach/countryMailbox.ts`): a cím az ország SAJÁT feladónevéből (a sor
   `sender_name`-je, különben az `OUTREACH_FOLLOWUP_SENDER_NAME_<CC>` vészkapcsoló; a HU alapnév SOHA) átírással:
   ékezet nélkül, cirill/görög latinul (bolgár: Streamlined System, szóvégi „-ия” → „-ia”), szavak ponttal:
   `ana.kovacic@`, `maria.ivanova@`, `lucia.martinez@`. A From kijelzett neve az eredeti írásmód. HU saját név
   nélkül marad az `ajanlat@` (a tulaj neve nem lesz postafiók). Szerep-nevek (`ajanlat`, `info`, `postmaster`…) tiltva.
2. **A gép hozza létre** (migráció 0169: `country.sender_mailbox`, `country.sender_mailbox_old`): az ország mentése
   (`countryStore.saveCountry`) után `ensureCountryMailbox` — `COLD_MAILBOX_PROVIDER=websupport` mellett a hosting
   postafiók-API-jával (létrehozás `countryCheck=false`-szal, a már létezőnek a jelszó újra beállítva: idempotens),
   `mock` mellett (dev, kapuk) csak felírja. A sorba csak SIKER után kerül. **Jelszó nincs tárolva:** minden fiók
   jelszava egy titokból származik (`COLD_MAILBOX_KEY`, HMAC-SHA256 címenként) — az éles gép ezzel küld, a dev-gép
   válaszolvasója ezzel olvas. A meglévő országokra: `npx tsx scripts/country-mailbox.mts [--go]` (alapból száraz).
3. **Kész csak postafiókkal** (⚠️ felülírva, lásd a Módosítást lent): a hideg sávon a nem HU ország postafiók nélkül NEM kész (`countryReadiness`
   „Kiküldési csatorna” PIROS, a piac-kapu zárva), a Kiküldés fül nem kapcsol be keretet/nem-nyitó levelet
   (`countryDispatch`), és a küldés hibát dob — soha nem esik vissza a közös vagy a tulaj fiókjára.
   **Átnevezés:** az új név új fiókot kér; amíg az nincs meg, az ország nem kész; a régi cím a
   `sender_mailbox_old`-ba kerül, és a válaszai tovább olvasva vannak. Hideg sáv nélkül (dev) nincs postafiók-fogalom.
4. **Küldés** (`src/email/sender.ts` `resolveSendFrom` — ezzel küld az SMTP-adapter, ezt írja a mock): a hideg
   levél (tulaj levele, személyes változat, nem-nyitó, eszkalációs, viselkedés-levél) az építőtől kapja a lead
   országát (`EmailMessage.country`), és az ország postafiókjáról megy, a saját belépésével (a sáv szervere és
   DKIM-kulcsa — ugyanaz a domain). Az aláírás válaszcíme ugyanez (`coldSenderEmail(country)`).
5. **Válaszok:** a betöltő minden válasznak felírja, melyik fiókba jött (`outreach_reply.mailbox`); az ingest válasza
   felsorolja az összes ország-postafiókot (mostani + régi), a válaszolvasó (`scripts/replies-collect.mts`) az
   `ajanlat@` után mindegyiket olvassa. A konzolról küldött válasz abból a fiókból megy, ahová a levél jött
   (`answerMailbox`); a platform-fiókba jött válasz a platform-fiókból.
6. **Semleges válasz- és platform-feladó:** a platform-levelek és a válaszok feladója soha nem a tulaj személyes
   postafiókja: ha az `OUTREACH_FROM` (vagy egy platform-alias) a HU alapnév bármely szavát hordozza a címben vagy
   a kijelzett névben, helyette `Citoviso <SUPPORT_EMAIL>` (alapból `info@citoviso.com`, a Zoho-fiók aliasa).
   Az éles env-et ennek megfelelően érdemes átírni (`OUTREACH_FROM`, `OUTREACH_SENDER_EMAIL`), de a kód nélküle is véd.
7. **Kapu (§2c):** `scripts/country-mailbox-check.mts` (land-blocking) — minden ország-sorra a várt cím, a hideg
   levél és a viselkedés-levél From-ja, az aláírás válaszcíme, a készenlét és a Kiküldés postafiók nélkül,
   az átnevezés, a válaszolvasó fióklistája, a válasz-fiók, a semleges platform-feladó (a legrosszabb esettel:
   `OUTREACH_FROM` = a tulaj személyes címe, őrszem-névvel), és a bekötés (minden hideg-levél-építő hívás
   átadja az országot). `--self-test`: a régi, ország nélküli szabályt elkapja.

**Következmény / élesítés.** Deploy + 0168–0169 migráció (additív). Éles `.env`: `COLD_MAILBOX_PROVIDER=websupport`,
`COLD_MAILBOX_KEY=<titok>`, `COLD_MAILBOX_HOSTING_ID=26458344`, `COLD_MAILBOX_DOMAIN_ID=5054889`; ajánlott:
`OUTREACH_FROM=Citoviso <info@citoviso.com>`, `OUTREACH_SENDER_EMAIL=info@citoviso.com`. Dev `.env`: ugyanaz a
`COLD_MAILBOX_KEY` (a válaszolvasónak). Utána az élesen: `npx tsx scripts/country-mailbox.mts` (száraz), majd
`--go` — a 6 külföldi országnak (HR, BG, ES, FR, IT, PT) létrehozza a fiókot. Amíg ez nem fut le, a hideg sávon a
külföldi országok NEM készek (a kiküldésük áll) — ezért a deploy és a `--go` egy lépésben menjen.
Hosting-korlát: 300 levél/óra/fiók, 2000/óra összesen (mostantól országonként külön kvóta).

**Módosítás (2026-11-30, koordinátor cit9b4690e3 — a 3. pont felülírva).** Hiányzó postafiók NEM állítja le az
ország kiküldését. Ha az ország postafiókja nincs kész (nincs létrehozva, átnevezés után az új még nincs meg, vagy
hiányzik a `COLD_MAILBOX_*` env), a levél a hideg sáv közös fiókjáról megy (`COLD_OUTREACH_FROM`; a kijelzett név
az ország saját feladóneve — a tulaj fiókja SOHA), és a ház riasztást kap (`alertHouse`, `house_alert_once`
`mailbox-fallback:<CC>:<nap>` — országonként naponta egyszer, csak az éles gépen). A készenlét „Kiküldési csatorna”
SÁRGA, a Kiküldés kerete és a nem-nyitó levél bekapcsolható. Új ország mentésekor a gép továbbra is létrehozza a
fiókot. Így bármely deploy biztonságos a `--go` előtt is. A kapu ezt is méri (postafiók nélkül és env nélkül: a
közös fiókról megy, egy riasztással, sárga).

**Kiegészítés (2026-12-01, tulaj: „a folyamatnak új ország nyitása … részének kell lennie”).** A postafiók kézi lépés
nélkül jön létre: az ország mentésekor (`saveCountry`), indításakor (`launchCountry`) és folytatásakor
(`resumeCountry`) is `ensureCountryMailbox`; ha mégis közös fiókról menne levél, az éles gép a napi riasztás előtt
megpróbálja létrehozni a hiányzó fiókot, és a riasztás megmondja, sikerült-e. A kapu a bekötést is méri.
