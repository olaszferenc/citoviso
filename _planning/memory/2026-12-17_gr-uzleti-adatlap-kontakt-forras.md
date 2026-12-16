# 2026-12-17 — GR kontakt: üzleti adatlap (Airbnb DSA + ΓΕΜΗ) mint általános forrás, vak mérés 5,5%

**Brief:** `~/rc-briefs/gr-inditas/C-gorog-forrasok.md` (koordinátor: „CIT ➕ Új ország (EUR)”). **ADR:** ADR-XXXX (üzleti adatlap mint kontakt-forrás).

## Elvégezve
- Általános üzleti-adatlap forrás (`src/scraper/businessRecord.ts`): Airbnb EU-DSA cégblokk + ország-cégjegyzék adapter (GR: ΓΕΜΗ), országonként a szótár `businessRecordSources` kulcsa kapcsolja; udvarias ütem, 30 napos HDD-cache, 403/429 visszavárás + fék.
- Kapu: `findContactEvidence` ②a az adatlap-URL-t szerkezetileg olvassa (`register`).
- Lánc-lépés: `ops/lanc/kontakt-ceg/` (kézi, registry + DOKTRINA egy commitban; cron/élesítés a koordinátoré).
- Builder-oldal: döntés — honlap marad (ADR-0037); a kitalált-aldomain próba 0/91.

## Mérés
Vak 91 GR no_site: 5/91 = 5,5% igazolt saját e-mail (4 Airbnb, 1 ΓΕΜΗ), 0 rossz. 20% alatt → GR szünet marad.
Adat: `~/rc-briefs/gr-inditas/C-out/` (vak.jsonl, vak-run/). HU/HR száraz mérés: `hu-run/`, `hr-run/` (külön jelentve).

## Nyitott
- Következő általános szabály: lead-telefon a kontakt előtt (a minta 69%-a telefon nélkül).
- Élesítés / cron: a koordinátor döntése.
