# 2026-12-02 — „Kiküldési sor” fül a jóváhagyó lapon (visszavonással)

**Kérés (tulaj, brief `kik-ld-s-20261202-192008.md`):** plusz fül, ahol a kiküldési sorban lévő, még ki nem küldött
megkeresés visszavonható, darabszámmal.

**Elkészült:**
- `/jovahagyas?tab=sor` — bal oldalt az `outreach_dispatch.status = 'queued'` sorok (újraküldés elöl, aztán sorba kerülés
  szerint; több ország esetén országonkénti darabszám), jobb oldalt a jóváhagyott terv, „Visszavonás” gomb (megerősítéssel).
- A fül darabszáma a lap minden fülén látszik (`pageTop(..., queued)`).
- `POST /jovahagyas/sor/:lead` → `withdrawQueued()` (src/outreach/autoDispatch.ts): CSAK `queued` → `cancelled`; az
  automata által már felvett sor `sending`, így a visszavonás és a küldés nem eshet egybe. Lead-napló: `dispatch.withdraw`.
  A visszavont sor a lead lapján („requeue”) újra sorba tehető.

**Fájlok:** src/console/approvalQueue.ts, src/console/server.ts, src/outreach/autoDispatch.ts, src/i18n/catalog*.json

**Élesen:** FENT a 2026-12-02 21:13-as élesítéssel (prod/20261202-2113, d2b9a794); akkor 155 sor állt a kiküldési sorban.
