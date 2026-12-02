## ADR-XXXX — A település postafiókja ingyenes levelezőn és a település honlapján szereplő cím sem szállás-kontakt

- **Dátum:** 2026-12-02
- **Státusz:** elfogadva (koordinátor `cit96bd8170`, a minőségi kolléga `cit4155cc10` második jelzése; SUB `cit74042cf5`)
- **Kiegészíti:** ADR-0535 (hivatali e-mail nem szállás-kontakt).
- **Érinti:** `src/scraper/publicBodyMailbox.ts` (④ ⑤), `src/countryLexicon/{hu,hr}.json` (`publicBodyMailAbbrevs`), `src/countryLexicon/townOfficeMailboxes/{hu,hr}.json` (új adat), `scripts/town-office-mailboxes-build.mts` (új gyűjtő), `src/scraper/foreignMailbox.ts`, `src/outreach/sharedContactGate.ts`, `src/console/approvalQueue.ts`, `src/console/leadContactRules.ts`, `src/console/data.ts`, `scripts/public-body-mailbox-check.mts`.

### A jelzés
Újabb hivatali címek csúsztak át, ezúttal ingyenes levelezőn: `igarphiv@gmail.com` („phiv” = polgármesteri hivatal, az igar.hu-n a hivatal@igar.hu mellett), `nemesbuk8371@gmail.com` (a nemesbuk.hu egyetlen címe, 8371 = irányítószám), `varvolgy@t-online.hu`. Mindhármat kurátor írta be, forrásnyom (kontakt-napló) nincs róluk.

### Döntés
Két új jel a `publicBodyMailboxReason`-ben (így a kurátori mentés, a jóváhagyó lap és minden küldés-kapu olvassa; a lead helyét — város, ország, térképi pont — mostantól mind átadja):
- **④ Ingyenes vagy szolgáltatói postafiók a település nevére.** A helyi rész egy település neve, és legfeljebb egy hivatali rövidítés (`publicBodyMailAbbrevs`: phiv, pmh, ph, onk…; opcina, opc, grad…) vagy az ország irányítószám-alakja (`chainPostcodeRegex`) áll mellette.
  - Rövidítéssel: mindig hivatali.
  - Csak névvel vagy irányítószámmal: akkor hivatali, ha a település a lead saját helye (a városa, vagy a pontja 10 km-en belül van, `OWN_PLACE_KM`).
  - Mérve: a távoli névegyezés rövidítés nélkül szinte mindig kereszt- vagy családnév volt (davor1304@, kokeny1949@, egyed66@), az évszám vagy sorszám pedig magánszemélyé (harkany11@, velaluka07@). Ezek ezért kimaradnak.
- **⑤ A település saját honlapján szereplő cím.** Adatfájl országonként: a település Wikidatában rögzített hivatalos honlapjának (P856) nyitólapja, plusz legfeljebb 4 kapcsolat- vagy hivatal-oldal; a turisztikai és szálláslistás oldalakat a gyűjtő nem olvassa. HU: 1996/2850 oldal, 8195 cím; HR: 439/554 oldal, 2491 cím. Újragyűjtés: `npx tsx scripts/town-office-mailboxes-build.mts HU|HR`.
  - Kivétel (mint ③-nál): ha a helyi rész szállást vagy a lead nevének egy saját szavát nevezi meg. Új: a melléknévképzős név töve is számít („Kakasvári Vendégház” ← kakasvar@).
- **Kétes = nem küldjük:** a valódi szállás falunevű magáncíme is fennakad. A leadre semmi nem íródik, a lapról maguktól lekerülnek, és a kurátor a szállás saját címével felszabadítja őket.

### Mérés élesen (2026-12-02 este, csak olvasva, aktív leadek, az ADR-0535 által már fogott címek nélkül)
| ország | (a) ingyenes, település nevére | (b) a település honlapján | a lapon | már kiment |
|---|---|---|---|---|
| HU | 15 | 53 | 6 (a: 3, b: 3) | 3 (mind b) |
| HR | 3 | 1 | 0 | 0 |

Ismert áldozatok (b), valódi vállalkozás saját címe a település oldalán: info@grossmannhaz.hu (Mádi Kúria Hotel), info@radpuszta.hu (Gasztro Élménybirtok), néhány magán-gmail (koronkaizoli@, kata.simor@). Kétes = nem megy ki; a kurátor másik címmel feloldhatja.
