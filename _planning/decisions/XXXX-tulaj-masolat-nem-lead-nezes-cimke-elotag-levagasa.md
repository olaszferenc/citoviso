## ADR-XXXX — A tulaj másolata nem a lead nézése; a cím elé ragadt címke lekerül

**Dátum:** 2026-11-30 · **Kérte:** a koordinátor (tulaj 09:13: a riportban ma 4/8 „megnyitás”, 0 levél-megnyitás mellett)

### 1. A tulaj másolat-levele
**Ok (élesen mérve).** 2026-11-09 óta (ADR-0435) a kiküldött link csatorna-jelet kap (`?e`, `?f`, a bare előnézetnél `/?e`). A másolat `markOwnViewLinks`-je a már query-s linket kihagyta. A tulaj „[Másolat → …]” levelében így a lead saját linkje maradt, és a Gmailből nyitott nézése a lead nézéseként rögzült. Csak a levél képe kapta meg a `?sajat=1` jelet, ezért a levél-megnyitás mutató tiszta maradt.

**Döntés.**
- A másolatban a csatorna-jelet a `?sajat=1` VÁLTJA (oldal-link, előnézet-link, kép). Az így nyitott nézés nem rögzül, tehát minden mutatóból kimarad: megnyitás, megfogás, ramp-fék, viselkedés-alapú levelek, értesítések.
- Visszamenőleg (`src/outreach/ownCopyViews.ts`): **bizonytalan** az a nézés, amelynek
  - levele 2026-11-09 10:26 UTC és `OWN_COPY_MARKED_FROM` (2026-11-30 13:00 UTC) között ment ki,
  - a nézés a küldés után jött,
  - és a tulaj eszköz-profilját viseli (Android + Chrome, referrer `com.google.android.gm`, e-mailes vagy jel nélküli link).
- A riport a bizonytalan nézést nem számolja megnyitásnak, hanem külön sorban mutatja („a régebbi számok a tulaj nézéseit is tartalmazhatják”). A fék nélküle ítél. Egy Androidos Gmail-olvasó lead nézése is ide eshet, ezért a kizárás óvatos (pesszimista).

**A fékre gyakorolt hatás (Gmail, 24 órás nézési arány).**

| Nap | Eddig | Bizonytalanok nélkül | Megjegyzés |
|---|---|---|---|
| 11-27 | 6/48 = 12,5% | 6/48 = 12,5% | a mai (11-30) ítélet nem torzult |
| 11-23 | 15/84 = 17,9% | 10/84 = 11,9% | |
| 11-20 | 15/102 = 14,7% | 9/102 = 8,8% | befagyasztás lett volna |
| 11-19 | 21/218 = 9,6% | 17/218 = 7,8% | |
| 11-16 | 43/183 = 23,5% | 28/183 = 15,3% | |

### 2. Címke a cím elején
**Ok.** Az „E-mail: x@y” szövegként olvasva elválasztó nélkül maradt, a `-` pedig érvényes helyi-rész karakter. Élesen 14 lead és 6 kiküldött prospect érintett (pl. „e-mailaranyoroszlanpanzio@invitel.hu”).

**Döntés.**
- `stripEmailLabel` (leadEmails.ts) levágja az `e-mail`, `email`, `e-posta`, `e-pošta`, `mailto` előtagot. Minden kinyerő ezt használja (honlap, portál-DOM, webes keresés, mailto), és a tárolt cím olvasása is.
- A sima `mail.` / `kontakt` valódi postafiók, marad.
- A küldés előtti kapu (kiküldő + levélküldő) a még címkés címet visszatartja (`gyanús e-mail-cím`).
- A karbantartó tick (`repairLabelledEmails`) kijavítja a tárolt lead-címeket és a még ki nem küldött prospectek címét. A már kiküldött prospect címe a kiküldés rekordja, marad.
