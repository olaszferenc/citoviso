# 2026-11-29 — Idegen postafiók nem megy ki (portál / panasz / közös cím)

**Kérés (tulaj, brief `email-20261129-094726.md`):** a jóváhagyó lapon többször látott szemre rossz címet,
pl. Négyfenyő panzió (Kaposvár) ← `info@bedsandhotels.com`.

**Ok (élesen mérve, csak olvasás):** a címet Neo kurátorként írta be 11-06-án (`raw.emailCuratedAt`),
így egyetlen scrape-oldali szűrő (`isBusinessEmail`, igazolás) sem nézte. 17 061 éles címből 207 a
szabály szerint idegen; a jóváhagyásra váró 169 leadből 34 címe másik, nem összevont leaden is szerepel.
Mellék-hiba: `isCorroboratedEmail` a portál-aldomain „honlapot” (pl. `pelsowellnesshotel.bedsandhotels.com`)
igazolásnak vette a portál postafiókjára.

**Megoldás (általános szabály, §2c):**
- `src/scraper/foreignMailbox.ts` — `foreignMailboxReason()`: katalogizált portál-domain (`isPortalMailDomain`,
  qualify.ts; csak teljes domain / márka-címke) + `isNeverLodgingMailbox` (tourinform, no-reply, minta,
  abuse/dpo/privacy/complaint/legal szerepcím). Önkormányzat/egyetem nem tiltott. Teszt-domainek (RFC 2606) kivéve.
- Kurátori mentés (`checkLeadContact`) elutasítja okkal → Neo tovább keres.
- Küldés-kapu (`sharedContactBlocks`) tartja → minden e-mail-küldő út.
- Jóváhagyó lap (`listPendingApprovals` ← `emailHoldsFor`): nem kínálja az idegen és a más leaden is szereplő
  (nem összevont) címet; egy lekérdezés, élesen ~0,3 s a háttérfrissítésben.
- Őr: `scripts/foreign-mailbox-check.mts` (pre-commit), 4 mutációval igazolva.

**Vak mérés (20 új, fixtúrán kívüli cím):** 14 jó · 6 gyenge (portál-továbbító postafiókok) · 0 rossz.

**Élesítve (tulaj: „Mehet élesre, töröljük ki. Neo kereshet újat.”):** `d852efce`, tag `prod/20261129-1040`
(KB-őr PASS a súgó-kiegészítés után). Takarítás: `scripts/foreign-mailbox-purge.mts --go` élesen 207 leadről
207 címet vett le (206 cím nélkül maradt, 1-nek maradt saját címe), mentés
`/opt/citoviso/backups/foreign-mailbox-purge/foreign-mailbox-purge-20261129T094138/leads.json`; utóellenőrzés zöld.
Futtatás élesen: `sudo -u citoviso env CIT_BACKUP_DIR=<citoviso-írható mappa> npx tsx …` (a backups gyökere root-é).

**Fájlok:** src/scraper/{foreignMailbox,qualify,enrichWebSearch}.ts · src/console/{approvalQueue,leadContactRules}.ts ·
src/outreach/sharedContactGate.ts · scripts/foreign-mailbox-check.mts · hooks/pre-commit · MEMORY.md
