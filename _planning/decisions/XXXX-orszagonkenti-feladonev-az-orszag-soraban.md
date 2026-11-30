## ADR-XXXX — Országonkénti feladónév az ország sorában; külföldi levél soha nem kapja a magyar nevet

**Dátum:** 2026-11-30 · **Döntött:** tulaj (a koordinátor cit9b4690e3 briefje: `~/rc-briefs/orszagonkenti-felado-20261130.md`) ·
**Kiegészíti:** ADR-0442 (2. pont: „látható feladó és aláírás = SZEMÉLYNÉV, `OUTREACH_FOLLOWUP_SENDER_NAME`”)

**Kontextus.** Tulaj, a horvát indulás reggelén: „Minden országban az adott országhoz tartozó névvel legyen az
aláírás … egy magyar, teljesen ismeretlen [név] … teljesen bizalmatlanságot fog okozni.” A 08:16-kor élesített
SOS-javítás (main 07e2781f) az `OUTREACH_FOLLOWUP_SENDER_NAME_<CC>` env-kulccsal adott a 6 külföldi országnak
saját nevet, de egy név nélküli új ország (pl. DE) VISSZAESETT a magyar névre, és a név nem a konzolban, hanem
az éles `.env`-ben élt.

**Döntés.**
1. **Az ország sorában él** (`country.sender_name`, migráció 0166), és az ország adatai között, a **Megkeresés ›
   Feladó neve** mezőn szerkeszthető; a Kiküldés fül 7. kártyája mutatja (és jelzi, ha hiányzik). A migráció a 11-30-i éles env-nevekkel tölti
   a 6 külföldi országot (HR Ana Kovačić, BG Мария Иванова, ES Lucía Martínez, FR Camille Laurent, IT Giulia Rossi,
   PT Ana Ferreira). A HU sora üres: a HU levél a beállított alapnévvel (`OUTREACH_FOLLOWUP_SENDER_NAME`) ír alá —
   a tulaj neve a repóba nem kerül.
2. **Egy szabály, egy helyen** (`src/outreach/countrySender.ts`): a sor neve → az `OUTREACH_FOLLOWUP_SENDER_NAME_<CC>`
   env (vészkapcsoló, a 0166 előtti DB-t is fedi) → CSAK a HU-nál az alapnév. **Nem HU ország saját név nélkül:
   nincs személyes levél** — a magyar név soha nem lép a helyébe. A tévedésből a külföldi sorra írt magyar név nem
   számít névnek (a konzol el sem menti).
6. **Új ország felvételénél kötelező** (koordinátor, tulaj 11-30: „új ország felvételénél ez ne forduljon legközelebb
   elő”): az ország-űrlap név nélkül nem menti a nem HU országot (személynév kell, nem a márka, nem a magyar név); a gép
   az ország nyelvén előre kitölt egy helyi női nevet (`src/outreach/senderNameBank.ts`: nyelvenként keresztnév- és
   vezetéknév-tár, saját írással és nemi alakkal; a 6 élő ország a saját nevét kapja vissza) — az operátor átírja.
   Név nélkül a készenlét „Kiküldési csatorna” sora PIROS (az ország nincs kész, a piac-kapu zárva), és a Kiküldés fül
   mentése sem kapcsol be napi keretet / nem-nyitó levelet. Minden tesztországot beszúró szkript helyi próbanevet ad.
   A név adat, nem fordítandó szöveg: Bábelnek nincs vele dolga, fordító API nem fut. Dokumentálva: `03-INVARIANTS` §C
   9b, `assets/design-refs/console/orszagok-arazas/README.md` 7b.
3. **Ilyenkor a lead TARTVA, és a kiküldés megmondja, miért** („a(z) DE országnak nincs saját feladóneve
   (Országok › Kiküldés › Feladó neve) …”) — a tulaj levele, a nem-nyitó levél és a személyes változat is. Az ország
   készenlétében a „Kiküldési csatorna” sor piros (6. pont). ⚠️ Eltérés a brieftől: a brief a „márkás /
   kontroll levelet” küldetné ilyenkor, de a kontroll MA maga a tulaj levele (egyes szám első személy, személynév —
   tulaj 11-23: a régi levél soha többé nem megy ki); márkanévvel aláírt első személyű levél nincs, ezért a lead vár.
4. **Minden út ezt a nevet viszi:** a tulaj levele (From + aláírás + törzs), a személyes változat, a feladó-dimenzió
   (`szemelyes`), a nem-nyitó levél. Az azonosító-feladó (`OUTREACH_SENDER_NAME`, ma a márka „Citoviso”) a hideg
   levél, a próbaidős kampány és az eszkalációs levél aláírásában: ha valaha SZEMÉLY kerülne bele, külföldi levélben
   a márka áll helyette (`senderParts(country)`), és a `person` / `person_brand` feladó-változat külföldön nem
   alkalmazható. Poe válaszai a házzal írnak alá („A Citoviso csapata”), személynév nélkül — változatlan.
5. **Kapu (§2c):** `scripts/country-sender-name-check.mts` (land-blocking) — egy próbaország (RO) felvétele név nélkül
   bukik, a javasolt helyi névvel átmegy, a magyar névvel / márkanévvel bukik; a készenlét név nélkül piros; minden
   EU/EGT-ország kap helyi javaslatot. Ezen felül az ország-réteg minden sorára és egy
   név nélküli, sor nélküli országra legyártja az összes fenti levelet a valódi renderelőkkel, és bukik, ha egy nem HU
   levél From-jában, aláírásában vagy törzsében a HU név szerepel; a legrosszabb esettel fut (alapnév =
   `OUTREACH_SENDER_NAME` = ugyanaz a személy, őrszem-névvel). `--self-test`: a régi, visszaeső szabállyal gyártott
   levelet elkapja.

**Következmény.** Élesítés: deploy + a 0166 migráció (additív oszlop + 6 sor kitöltése). Az éles `.env`
`OUTREACH_FOLLOWUP_SENDER_NAME_<CC>` kulcsai maradhatnak (a sor neve előbb jön), később törölhetők. ⚠️ Nyitott, nem
kód: a válasz-levelek (Poe) és a platform-levelek látható feladó-CÍME az `OUTREACH_FROM` postafiók, amelynek helyi
része ma a tulaj személyneve — ez minden ország válaszlevelében látszik; postafiók-/env-döntés.
