## ADR-0615 — Levél-felezés valódi címzetteken: a 12-06-i levél (A) a mai ellen (B), a 12-14-i újraküldés maradékán (2026-12-15)

**Kontextus:** 12-13 óta összeomlott a megnyitás. A mai napi keret (75) elfogyott, a 12-14-i hibás levelek
újraküldése fut. Production (Ferenc döntése, 12-15): „FELEZÉS valódi címzetteken”. Az újraküldés maradéka leadenként
váltakozva két ágra megy, és rögzítjük, ki melyiket kapta. Tesztfiók nem bizonyíték.

**Mért eltérés (2026-12-15):** a 12-06-i éles buildet (360496b0) és a mait ugyanarra a két leadre (HU, HR) legyártottuk,
és nyers MIME-ben helyi gyűjtőbe küldtük; kifelé semmi nem ment. A két levél pontosan két dologban tér el:
① a link: 12-06-án csupasz `https://<címke>.citoviso.com`, ma `…/<kód>` (ADR-0578, 12-07);
② a próba-belépés blokk (ADR-0593, 12-08): csak a mai levélben van.
Ezen kívül bájtra azonos a két levél: a fejlécek (List-Unsubscribe egyikben sincs), a tárgy, a szöveg, az aláírás,
a lábléc és a követőkép (a nyitókép, kep.jpg). A 12-06-i logó és jel CID-csatolmány volt; ez a 12-14-i mérés
miatt az A-ágban sem jön vissza.

**Döntés:**
1. **A = a 12-06-i levél:** csupasz címke-link, próba-belépés nélkül. A feladó neve mindig az országos személynév,
   a címe az `ajanlat@`. **B = a mai levél,** változatlan, a lead 12-11-es feladónév-ágával együtt.
   Más nem változik: CID-mentesség, címszűrő és minden küldési kapu marad.
2. **Csak az újraküldésben:** `sendOutreachMail(…, { replaceSpamLetter, letterArm })`. A rendes kiküldés nem kap
   ágat. A sorrend leadenként váltakozik (`letterArmAt`), az ág a levéllel egy tranzakcióban rögzül
   (`letter_ab_arm`, 0195). Ha a küldés elbukik, a sor vele együtt törlődik.
3. **A csupasz link CSAK az A-ágban:** a §C-kapu a kód-szabályt (ADR-0578) csak az A-ág jelzésével engedi el, és csak
   a csupasz hoszt alakra. A szerver a csupasz címkét csak az A-ágas leadnek nyitja meg
   (`legacyProspectTokenForLabel`). Ez az ADR-0578 kivétele erre a pár tucat leadre, Production döntése alapján.
4. **Mérce:** gmailes és nem gmailes megnyitás, valamint tervnézés a kiküldéstől számított 150 percen belül, ágonként,
   csak valódi címzetteken.
5. A 010fc97ee (egy állandó hoszt, `citoviso.com/<kód>`) ebben NINCS benne, és Production döntéséig nem megy ki.

**Kapu:** `scripts/letter-arm-check.mts` (land-blocking, `--self-test`).

**Kiegészítés (2026-12-15 délután, Production, Ferenc döntése):** a teszt NEM az újraküldésen fut („az újraküldés torzít”).
- **Címzettek:** a kiküldési sorban álló, jóváhagyott, még soha meg nem keresett, gmailes című HU és HR leadek.
  Leadenként váltakozva a / b / c, ma áganként 25, összesen 75, a napi kereten felül.
- **C = az A szövege a citoviso@gmail.com fiókból,** a webes Gmailen, új levélként. A feladó a fiók neve.
  A levélben nincs nyitókép-követő, ezért a C mércéje a tervnézés.
- **Az újraküldés** a régi módon megy tovább, a teszttől külön.
- **Megvalósítás:** a `dispatchSplitLetter` (autoDispatch.ts) a sor minden kapuját lefuttatja. A c ág a `deliver`
  kézbesítővel megy, és minden bélyeg ugyanúgy íródik, mint egy rendes küldésnél. A `letter_ab_arm` ágai: a, b, c (0196).
  A csupasz link az a és a c ágnak nyitja meg a tervet.

### Kiegészítés (2026-12-15 délután): a C ág leáll, jön a D ág (Production, Ferenc döntése)

- **Mérés, amiből a döntés jött** (élesen, csak olvasva): az első gmailes levelek 150 perces megnyitása 12-07-én
  minden kontakt-forrásnál egyszerre zuhant. A névvel egyező gmail-címeknél 33%-ról 8%-ra, a saját honlapnál 31%-ról
  10%-ra, a portálnál 26%-ról 3%-ra. A cím forrása tehát nem magyarázza az esést.
- **Vetőfiókok, 16:35:** sc1-ben és sc2-ben az A és a B az Elsődlegesbe esett, a C (citoviso@gmail.com) a Spambe.
  **A C ág leállt**, 18 levéllel.
- **D ág = az A levél, ugyanabból a postafiókból (ajanlat@), egyetlen különbséggel: a levélben nincs citoviso.com.**
  Ami átkerül a getcitoviso.com-ra:
  - a tervlink: `https://getcitoviso.com/p/<címke>/<kód>`, a csatornajellel; a lead saját kódja miatt a tervnézés
    mérhető marad;
  - a nyitókép-pixel, a leiratkozás, az adatkezelés és a lábléc felirata;
  - a márkaképek is ide vannak hosztolva.
- **A getcitoviso.com** ugyanarra a szerverre fut (`/p/`, `/privacy`, `/assets/`), új webszerver nem kell.
- **Ha citoviso.com maradna** a D levélben, a levél nem megy ki (`dArmLeftover`).
- **A `letter_ab_arm` ágai:** a, b, c, d (0197).
- **Friss leadeken** A és D váltakozik; ma D-ből 20.
