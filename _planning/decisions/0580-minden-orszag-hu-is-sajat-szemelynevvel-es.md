## ADR-0580 — Minden ország (HU is) saját személynévvel és saját postafiókról küld; a tulaj neve és a „sender” kísérlet kivezetve

**Dátum:** 2026-12-06 · **Döntött:** tulaj (a kiküldés-koordinátor citf3c80cf2 közvetítésével, szó szerint: „Minden ország
saját személynév-specifikus feladóként szerepel, és úgy megy ki a levél. Külön generált e-mail-címről, amit figyelünk
megállás nélkül, hogy generál választ, és megérkezik az irányító pontra.”) · **Felülírja részben:** ADR-0521 (1–2. pont:
a HU az alapnévvel ír alá), ADR-0529 (1. pont: HU az `ajanlat@`-ról; a Módosítás: postafiók nélkül a közös fiókról megy),
ADR-0442 (a „sender” kísérleti dimenzió) · **Előzmény:** 12-06 reggel a viselkedés-üzenet „Kiss Eszter” néven ment ki (f4125ab2/a69d34b5).

**Kontextus.** 12-06-án a 6 külföldi országnak saját személyneve és postafiókja volt, a HU sornak egyik sem: a HU hideg
levél a közös `ajanlat@` fiókról, a tulaj saját nevével (env `OUTREACH_FOLLOWUP_SENDER_NAME`) ment, a kísérlet „sender”
dimenziója a From-ot „Citoviso”-ra vagy a `OUTREACH_SENDER_NAME`-re tehette, a hideg levél aláírása (`senderParts`) a
márkát vitte, és a postafiók nélküli ország a közös fiókról küldött.

**Döntés.**
1. **Egy szabály, minden ország, minden lead-levél:** a kijelzett feladó = az ország személyneve (`countrySenderName`:
   a sor `sender_name`-je, különben az `OUTREACH_FOLLOWUP_SENDER_NAME_<CC>` vészkapcsoló); a cím = az ország saját
   postafiókja (`country.sender_mailbox`). A HU nem kivétel. A tulaj neve (`OUTREACH_FOLLOWUP_SENDER_NAME`) többé
   nem feladó: csak azt jelöli, mi NEM kerülhet egyik levélbe sem (a sorba írva sem számít névnek; az űrlap nem menti).
2. **Kényszerítés egy helyen** (`src/email/sender.ts`): a hideg sáv minden levelén a kijelzett nevet a küldő maga
   állítja az ország nevére (`coldDisplayName`) — bármit adott az építő (márka, régi kísérleti név) —, a címet a
   `resolveSendFrom` az ország postafiókjára. **Név vagy postafiók nélkül a levél NEM megy ki** (a küldés hibát dob, a
   közös fiók soha nem helyettesíti); postafiók nélkül a ház naponta egyszer riasztást kap, és a gép megpróbálja
   létrehozni a fiókot (ADR-0529 önjavítás), így a következő levél már onnan megy. Az aláírás (`senderParts`: hideg
   levél, próbaidős kampány, eszkalációs levél) is az ország neve; név nélkül a hangos `[KÜLDŐ NEVE …]` jelölő, amit a
   §C-kapu kidob.
3. **A „sender” kísérleti dimenzió kivezetve** (`DIMENSIONS`, `ASSIGN_ORDER`): nem oszt, nem riportol; a katalógus-sorok
   és a statisztika történetnek a DB-ben maradnak. `senderNameOf` minden kulcsra az ország nevét adja.
4. **HU név a géptől:** a névtár (`senderNameBank.ts`) magyar nevet is javasol (családnév elöl; a HU-tiltás ki). Az
   ország-űrlap a HU sort név nélkül is menti (a sor érvényessége nyitja a hazai piacot — a rendelés nem állhat le a
   feladó-beállítás miatt); a tulaj neve egyik soron sem menthető. Meglévő sorra: `npx tsx scripts/country-mailbox.mts --fill-name HU`
   (száraz) → `--go` (a sorba írja a javaslatot, majd ugyanabban a futásban létrehozza a postafiókot).
5. **Készenlét:** név nélkül a külföldi ország csatornája piros (változatlan); a HU-é SÁRGA — a hazai piac rendelése a
   feladó-beállítás miatt soha nem áll le; a hiányzó postafiók minden országban SÁRGA (a levél áll, a rendelés nem).
6. **Válaszok:** a válaszolvasó a szerver `replyMailboxes()` listájából minden ország fiókját olvassa — a HU fiók a
   létrehozása után magától bekerül (mérve 12-06: a dev-gép 6 külföldi fiókot olvas, a HR-fiókba jött válasz 12-02 óta a
   konzol válasz-lapján van, `outreach_reply.mailbox = ana.kovacic@getcitoviso.com`).
7. **Kapuk (land-blocking):** `country-sender-name-check` (HU név nélkül nem menthető, a tulaj neve sehol, a HU-javaslat
   magyar és családnév-elöl), `country-mailbox-check` (minden sorra: postafiók nélkül a levél nem megy ki + egy riasztás,
   a kijelzett név mindig az ország személyneve, a platform-levél érintetlen; HU név nélkül megáll).

**Élesítés.** Deploy után, amíg a HU sornak nincs neve és postafiókja, HU hideg levél nem megy ki (a kiküldés 12-06-án
amúgy is KI). Lépés (tulaj-engedéllyel, élesi írás): az éles gépen `npx tsx scripts/country-mailbox.mts --fill-name HU`
(száraz: kiírja a nevet és a címet) → `--fill-name --go HU`. Ezután HU-ra a válaszolvasó a következő körben olvas.
