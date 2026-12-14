## ADR-XXXX — Küldés előtt kiesik a relénket elutasító fogadó és a mért halott-postafiókos domain nem igazolt címe

**Dátum:** 2026-12-14 · **Döntött:** Production-koordinátor kérésére a megnyitás-zuhanás SUB (`cit62527e9c`), mérés alapján ·
**Kiegészíti:** a 12-09-i címszűrést (`addressDeliverable.ts`: MX + korábbi végleges visszapattanás).

**Kontextus.** 12-13/14-én a hideg levelek ~6%-a visszapattant (Gmail-tűrés ~2%). A `cold_mail_log` szerint (12-07..12-14, 45 visszapattanás):
- citromail.hu: 16 levélből 14 visszapattant; a mailcore-rendszer (citromail, indamail) a tárhely-relé IP-jét listán tartja („listing 5.7.1”), és a rendszer másnap ugyanoda újra küldött (6 ismétlés);
- 5.7.x-szel elutasító címre másnap újra ment levél (pension-gradina.de, boutiquehotelcenter.hu);
- régi HU postafiók-szolgáltatóknál a név/portál alapján talált cím végleg megszűnt: freemail.hu 8/30, citromail.hu 8/26; a szállás saját honlapján szereplő cím 0/9; Gmail minden forrásból 0,5–1,7%.
SMTP RCPT-próba nincs: a 25-ös port a dev gépen és élesen is zárt (mérve 12-14), a küldő reléről pedig címgyűjtésnek számítana.

**Döntés.** A küldés előtti címszűrő (`undeliverableReason`, a lead azonosítójával) három új szabállyal:
1. a cím 5.7.x / listing elutasítása után **30 napig** nem megy rá levél;
2. egy domain — vagy a preferált MX szerinti csoportja (mailcore.net: citromail ↔ indamail) — **≥2 „listing”** elutasítása után **14 napig** nem megy oda levél (egyetlen jelzés nem zár);
3. **mért halott-postafiókos domain** (90 nap, csak a küldő út sorai, nem friss forrású címek: ≥5 levél és ≥20% végleges visszapattanás): csak saját honlapról / domainről igazolt vagy a lead által kért cím mehet.

**Visszamérés** (12-01..12-14, 1586 levél, a küldés pillanatának adataival; a küszöbök ugyanezen az adaton születtek, tehát nem vak): 5,9% → 3,7% (12-13: 5,7 → 3,3; 12-14: 5,0 → 2,3); 62 levél esett volna ki, ebből 24 kézbesült volna. A maradék visszapattanás első alkalmas, egyedi cím (megszűnt saját domain, betelt postafiók); a ≤2%-hoz RCPT-próba kellene, amihez nincs 25-ös portos gépünk.

**Kapu.** `scripts/receiver-refusal-check.mts` (land-blocking, `--self-test`).
