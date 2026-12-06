## ADR-XXXX — A lead-link kitalálhatatlan kóddal: `<címke>.citoviso.com/<kód>` (az ADR-0330 ① felülírása)

- **Kiváltó (tulaj, 2026-12-06, szó szerint):** „nem adhatunk ki, csak domaines linket. Lófasz. Saját magunkat
  köpjük, és hazudjuk tele az egész világot, hogy nem láthatja senki más." · „aldomain.citoviso.com, mert mögötte
  egy kitalálhatatlan egyedi kód. Csak akkor működik az aldomain.citoviso.com, hogyha megrendeli az oldalt. … Vagy
  hogyha próbázik." · „megállunk minden kiküldéssel, amíg a linkkérés nincsen kijavítva." (kiküldés élesen KI 13:26)
- **Ma (ADR-0330 ①):** a link `https://<címke>.citoviso.com` volt, kód nélkül — a szállás nevéből kitalálható
  (villa-elisabeth.citoviso.com), bárki megnyithatta a tervet.
- **Döntés:**
  1. **Minden kimenő lead-link `https://<címke>.citoviso.com/<kód>`**, ahol a kód a prospect meglévő tokenje
     (`randomBytes(18)`, 24 jel, 144 bit). EGY függvény adja: `previewLink(label, token, base)`
     (`src/outreach/previewLabel.ts`); kód nélkül nem ad címke-hostot. Ebből jön a hideg levél, az SMS, a pár-SMS (MMS mellé), a
     messenger-felirat, a nem-nyitó, a viselkedés-, az eszkalációs, a javító- és a próbaidős levél, a tulaj-terv
     válasza (`leadPlanLink`) és a konzol előnézete. Platformon kívül (dev) a `/p/<slug>/<token>` marad.
  2. **A csupasz `<címke>.citoviso.com` CSAK akkor nyit oldalt, ha a lead megrendelte vagy próbázik** — ekkor a
     címkén élő tenant-site van, és az nyer (ADR-0017). Minden más esetben „Ez az oldal még nem érhető el."
     (404, `noindex`, `no-store`).
  3. **Rossz kód, más lead kódja, nem létező címke → bájtra ugyanaz a lap**, így semmi nem árulja el, hogy a
     címke létezik. A címke-host többi útja (konzol-előtagok, `/assets`, `/api` …) MINDEN címke-hoston egyformán
     működik, címke-lekérdezés nélkül — ez sem árul el semmit; a terv csak a kóddal (vagy a `/p/<token>`-nel) nyílik.
  4. A kódos link a rendelt/próbázó lead hostján is a `/p/<token>` lapot adja helyben (a konzol tudja, mit lát ott
     egy tulajdonos) — a rendelés előtt kiküldött levél linkje nem hal meg.
  5. **A már kiküldött csupasz linkek megszűnnek** (nem tartjuk nyitva a tulaj szava nélkül; a szám a
     koordinátoré, ld. lent). A `/p/…` alakú régi linkek változatlanul működnek.
- **Mérés (élesen, csak olvasva, 2026-12-06):** címkés, kiküldött, nem rendelt, nem próbázó lead 3649; ebből
  csupasz linket kaphatott ~2030 (levél 11-26 óta, amikor a hideg levél alapja citoviso.com lett: 813; SMS/MMS:
  1217; az `sms_outbox` szövegében igazoltan 968 különböző címke). A többi 1619 `/p/` linket kapott (getcitoviso),
  az él. Rendelt/próbázó a címkén: 8 — azoké megmarad.
- **Őr (land-blocking):** `scripts/lead-link-code-check.mts` (minden küldési út valódi renderelője kódos linket ad,
  szövegben nincs csupasz címke-host, a §C-kapu méri, statikus: kézzel összerakott `<x>.citoviso.com` nincs a
  kijelölt élő-site helyeken kívül; `--self-test`) + `scripts/preview-host-code-http-check.mts` (élő public +
  konzol: csupasz / rossz kód / idegen kód / ismeretlen címke / jó kód / próbázó / rendelt). A §C-kapu
  (`checkOutreachDraft`, `checkOutreachSms`) a kód nélküli linket elutasítja (`LINK_NO_CODE`).
- **Elvetett:** új, leadenkénti kód-oszlop (migráció; a token már kitalálhatatlan, és pontosan a kiküldött tervet
  nevezi meg) · a csupasz linkek nyitva tartása (a tulaj kifejezett tiltása).
- **Visszafordíthatóság:** 🔄 kód-szinten igen; a kiküldött csupasz linkek megszűnése a deploy után a leadeknél
  látszik (a szám fent).
- **Státusz:** ELFOGADVA (tulaj, 2026-12-06). Felülírja: ADR-0330 ① és ③ (a csupasz host `/`-je).
