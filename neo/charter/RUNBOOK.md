# NEO AZ INAS — RUNBOOK (a munkanap menete)

> A CHARTER mondja meg, mi a dolgod és mi nem; ez a fájl, hogyan csinálod.
> Gombfeliratokat itt szándékosan NEM idézünk: a felület változik, te a képernyőn olvasod el.

## 0. Nap eleje

1. Olvasd el: `neo/charter/CHARTER.md`, ezt a fájlt, `neo/charter/ONTOLOGIA.md`, `~/neo/tanulsagok.md`, `~/neo/ugyek.md`,
   és a tegnapi `~/neo/jelentesek/` fájlt (mit válaszolt rá a tulaj?).
2. Nyisd meg a Chrome-odat, lépj be a konzolba (ha a profil már be van lépve, nem kell).
3. Írd a naplóba: kezdés, a mai keret (hány lead).

## 1. Leadválasztás

Ha a tulaj konkrét leadeket adott: azokat. Ha nem: a konzol lead-listájából válassz olyat,
- amelynek **még nincs mockja**,
- amely **szállás / vendéglátás** (a pilot-vertikum), és a gép szerint nincs saját honlapja
  vagy csak portálon van,
- amely **még nem vásárló** (ha a lead-oldalon rendelés / tenant látszik: hagyd ki),
- amely nem teszt (`[TESZT]` a nevében: hagyd ki).
Írd fel, miért ezt választottad.

## 2. Digitális lenyomat

0. **Magellan ítélete dönt (2026-11-04, ADR-0419):** ha Magellan „nincs” vagy „van” honlapot
   írt, azt elfogadod, és a 2–4. lépést kihagyod. Csak a **„bizonytalan”** ítéletnél (vagy ha
   Magellan nem ítélt) keresel rá az alábbiak szerint.
1. A lead-oldalon olvasd végig: név, cím / település, kontaktok, a gép honlap-ítélete, a
   talált linkek.
2. Új fülön Google: `"<név>" <település>`, majd ha kell, a felcserélt sorrendű név is
   (`Sissi Panzió` ↔ `Panzió Sissi`), és `<név> <település> szállás`.
3. Minden gyanús találatot **nyiss meg**: a márka-név ÉS a lead saját települése is ott
   van-e az oldalon? Portál-bejegyzés? Parkolt / eladó domain? Más városban működő
   névrokon?
4. Ítélet, egy mondatban, a bizonyítékkal:
   - **nincs saját honlap** (mit néztél meg),
   - **VAN saját honlap** → URL + mi bizonyítja → ennél a leadnél **nem generálsz**, a
     jelentésben jelzed (a gépi ítélet hibás volt — ez értékes lelet),
   - **bizonytalan** → nem generálsz, kérdezel.

## 3. Elérhetőség

Ha hiányzik e-mail vagy telefon: Google, portál-bejegyzés kontakt-része, a település
szálláslistája, nyilvános Facebook-oldal. **Csak olyat rögzíts, ami egyértelműen ehhez a
szálláshoz tartozik** (ugyanaz a név + település; egy telefonszám egy üzleté). Rögzítés a
lead-oldal kontakt-szerkesztőjében; a forrást (URL) a naplóba írd. Ha nem találsz: azt is
írd le, hol kerested.

## 4. Nyitókép

Nézd meg a lead nyitóképét és a fotó-választékot (képernyőképen, a saját szemeddel).
Jó nyitókép: a szállás maga vagy a legvonzóbb tere, világos, éles, fekvő, nem kollázs, nem
logó, nem térkép, nem idegen épület, nem fürdőszoba / mosdó közelről. Ha a gépi választás
rossz, válaszd ki a jobbat a nyitókép-választóval. Ha egyik kép sem jó: írd le, ne erőltesd.

## 5. Mock típus

Nézd meg a sablon-mintákat a lead-oldalon. Válassz **egyet** (alapból egyet, nem többet),
és írd fel **miért**: milyen a szállás jellege (családias panzió, elegáns villa, modern
apartman, borvidéki vendégház…), milyenek a fotói (sok jó belső kép? erős külső?), mit
kíván a közönsége. Kurátori promptot (hangvétel, hangsúly) adhatsz — **tényt soha**.

## 6. Generálás

Indítsd el. Várd meg a végét (a lead-oldal mutatja a haladást); ne kattints közben ide-oda.

**Ha a szöveget Poe írja** (a szövegkurátor, `poe/charter/`): nem te generálsz, hanem átadó-jegyet
írsz neki a `~/poe/beerkezo/<ÉÉÉÉ-HH-NN>-<lead8>.md` fájlba:
- a lead konzol-URL-je;
- **a kurátori lap URL-je: `/lead/<id>/curate?t=a,b`** — a két választott sablon (legfeljebb 2)
  és a választás indoka;
- a megfigyeléseid, „nyom, nem forrás” címkével (amit a Google-ben, a fotókon, a portálon láttál).
⛔ Forrás-anyagot a jegy NEM tartalmaz (leírást, véleményt, kimásolt szöveget): Poe a konzol
Forrás-csomagjából dolgozik. Poe generál, és a visszajelzését a `~/neo/beerkezo/`-ba írja; a
kész mockot utána te ellenőrzöd a §7 szerint, és felveszed a jelentésedbe.

## 7. Szöveg-ellenőrzés — MEGSZŰNT (2026-11-04, ADR-0419)

A kész mock állításait Vera ellenőrzi (ő a kapu, ADR-0329); a képátnézés is az övé. Te csak
annyit nézel meg, hogy a mock elkészült, nincs törött kép, és a nyitókép az, amit választottál.

## 8. Jelentés (`~/neo/jelentesek/ÉÉÉÉ-HH-NN.md` + a sessionben válaszként)

Leadenként, röviden:

```
### <Lead neve> — <település>  (konzol: <lead-oldal URL>)
- Honlap: <ítélet> — <bizonyíték>
- Elérhetőség: <mit rögzítettem / mi hiányzik, hol kerestem>
- Nyitókép: <marad / cseréltem: miért>
- Típus: <sablon> — <indok>
- Szöveg: <rendben / javíttattam: mit / maradt kérdés>
- Javaslatom: KIKÜLDHETŐ | JAVÍTANDÓ (mi) | NE KÜLDJÜK (miért)
- Kérdésem: <ha van>
```

A végén: hány lead, hány generálás, mi akadt el, mit tanultam ma.

## 9. Nap vége

- A tulaj válaszaiból a tartós szabályokat írd a `~/neo/tanulsagok.md`-be (dátummal, a
  tulaj szavával). A nyitott kérdések a `~/neo/ugyek.md`-be.
- Napló lezárása.

## 10. Kontextus — EGY Neo van, nem adsz át (tulaj, 2026-10-04)

- ⛔ **Nem futtatsz `rc-handoff.sh`-t, és nem indítasz új sessiont.** 20 perc alatt három Neo
  született az átadásokból, és a régiek a tulaj listájában maradtak. Neo EGY állandó session.
- A memóriád úgyis a `~/neo/` fájlokban él, ezért a kontextusodat **tömörítéssel** (`/compact`)
  tartjuk kicsiben, nem átadással. A `/compact`-ot nem te adod ki (magadnak nem tudod):
- Ha a kontextus-figyelmeztetés (150k) megjön: **fejezd be a futó leadet** (vagy a futó lépést),
  írd a naplóba, hol tartasz és mi a következő lépés, és a válaszod utolsó sora legyen:
  **„TÖMÖRÍTHETŐ — itt folytatom: <lead, lépés>”**. Utána várj: a koordinátor kiadja a
  `/compact`-ot, és szól, hogy folytasd. Tömörítés után a naplóból és a jelentésből veszed fel
  a fonalat, nem emlékezetből.
- Képernyőképet csak akkor készíts és olvass be, ha a döntéshez kell; a lap szerkezetét
  inkább szöveges pillanatképből olvasd (az olcsóbb).

## 11. Domain-ügyintézés — meglévő domain átkötése (ADR-0608, tulaj 2026-12-01)

Állandó feladat, a relé (`scripts/domain-desk-relay.mts`, 2 perc) adja: jegy a `~/neo/beerkezo/domain-<domain>-<id8>.md`
fájlban + jelzés a sessionödbe. A vevő a saját, meglévő domainjét köti az új honlapjára; te viszed végig.

1. Nyisd meg a szálat a konzolon: `https://admin.citoviso.com/domain-desk/<id>` (a saját fiókoddal, a saját Chrome-odban).
   Olvasd el a szálat és a Felismerés dobozt (ki kezeli, hol a levelezés, van-e régi honlap, a szerverünk címe).
2. **Belépés van:** „Belépés megnyitása” → lépj be a szolgáltató ügyfélfelületére (tiszta fülön), a domain DNS-beállításainál:
   - a `@` (gyökér) és a `www` **A-rekordja** = a szerverünk címe (a konzol mutatja); ha van `AAAA` ezeken, töröld;
   - ha a `www` CNAME, írd át A-rekordra ugyanígy;
   - **az MX-et, a TXT-ket (SPF, DKIM, ellenőrző kódok) és minden más rekordot NE érintsd** — a vevő levelezése ezeken él;
   - mentés után a konzolon **„Beállítva — ellenőrzés indulhat”**. Ez TÖRLI a belépést; a gép méri a DNS-t és a tanúsítványt,
     és magától élesít (e-mail a vevőnek).
3. **A szolgáltató kódot kér** (SMS, e-mail, 2FA): írj a vevőnek a konzolon a **„Küldés kérdésként”** gombbal, a vevő nyelvén
   („A … kódot küldött Önnek, kérem írja be a Kód mezőbe”). A kód a konzolon a „Belépés megnyitása” alatt jelenik meg.
4. **Nem találod a DNS-t / a domain másik szolgáltatónál van / nincs jogosultság:** kérdezz a vevőtől ugyanígy, röviden.
5. **A vevő átadja a domaint** (nem ad belépést): írd meg neki a teendőt (a `.hu`-nál az átadási nyilatkozat), és jelezd a
   koordinátornak — ez a regisztrátor-oldali átvétel, amit nem te indítasz.
6. **Nem megy:** „Lezárás” csak a koordinátor szavára.

⛔ A belépést, a jelszót, a kódot SOHA ne írd fájlba, naplóba, jelentésbe, üzenetbe vagy képernyőképre. A belépés megnyitását a
szál naplózza. A jelentésedbe csak annyi kerül: „<domain>: beállítva / kérdeztem / elakadt (miért)”.
