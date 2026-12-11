## ADR-XXXX — Minden hideg levél a sáv bejáratott postafiókjáról (ajanlat@) megy, az ország személynevével; az országos fiók nem küld hideg levelet

**Dátum:** 2026-12-11 · **Döntött:** Production-koordinátor (citfbdcee94), a tulaj Gmail-mérései alapján · **Felülírja részben:**
ADR-0529 (1. pont: az ország hideg levele a saját postafiókjáról megy), ADR-0580 (1. pont: „a cím = az ország saját postafiókja”).
A név-szabály (ADR-0580: minden ország saját személynévvel, a tulaj neve soha) VÁLTOZATLAN.

**Kontextus.** 12-06 óta minden hideg levél az ország saját, személynevű postafiókjáról ment (HU: `nagy.judit@getcitoviso.com`,
12-07-én létrehozva). A 90 perces emberi megnyitás 12-03 34% → 12-11 0%. Mérés 2026-12-11:
- hitelesítés rendben (SPF/DKIM d=getcitoviso.com/DMARC PASS); Postmaster Tools: panasz 0,00%, auth 100%, delivery error 0%,
  „Not enough outgoing email”; mail-tester 9,4/10, egyetlen levonás a domain kora;
- friss Gmail-fiók (aniko.profit@, kattintás nélkül), UGYANAZ az élő levél, ugyanaz a domain és tárhely-IP:
  A) Nagy Judit <nagy.judit@> → SPAM · B) nagy.judit@ csak szöveggel → SPAM · C) Citoviso <ajanlat@getcitoviso.com> → Elsődleges ·
  Citoviso <olasz.ferenc@citoviso.com> → Elsődleges · D) Nagy Judit név az ajanlat@-ról → Elsődleges ·
  E) Citoviso név a nagy.judit@-ról → SPAM.
- Következtetés: a NÉV nem számít, a POSTAFIÓK igen — a nulla történetű új fiókot a Gmail spamnek veszi; ugyanez várható minden
  új országos fiókra (ana.kovacic@ …). Az `ajanlat@` 11-18 óta küld.

**Döntés.**
1. A hideg sáv MINDEN levele (minden ország hideg levele, nem-nyitó, próba-kampány, viselkedés-üzenet, a sávra terelt platformlevél)
   a sáv bejáratott postafiókjáról megy: a From címe a `COLD_OUTREACH_FROM` címe (`resolveSendFrom`), a kijelzett név az ország
   személyneve (`coldDisplayName` / `countrySenderName`, változatlan).
2. A levél aláírásának / §C azonosító-sorának e-mailje ugyanez a cím (`coldSenderEmail`) — a válasz az `ajanlat@`-ra jön,
   amit a válaszgyűjtő már olvas.
3. Az országos fiókok (`country.sender_mailbox`) megmaradnak: a válaszolvasás és a kézi levelezés fiókjai (a beérkezett válaszra
   adott felelet onnan megy, ahová a válasz jött — `answerMailbox`). Hideg levelet nem küldenek. A létrehozásuk és a
   készenléti szabály (fiók nélkül az ország nem küld) változatlan.
4. Új feladó-cím vagy -domain bevezetése hírnév nélkül indul: csak új mérés (friss Gmail, ugyanaz a levél) után.

**Kapu.** `scripts/country-mailbox-check.mts` (land-blocking): a hideg levél From-ja és aláírás-címe = a sáv-fiók, nem az ország
friss fiókja; a kijelzett név az ország személye; az önteszt a 12-06..12-11-i szabályt pirosnak látja.
`scripts/country-sender-name-check.mts`: a név-szabály változatlan.
