## ADR-XXXX — A főoldali előnézet-kérés egy lead-bemenet: ugyanaz a lánc, mint minden megkeresésnél

**Dátum:** 2026-12-07 · **Döntött:** tulaj (a kiküldés-koordinátor közvetítésével, szó szerint: „ugyanolyan lead keresést
kéne két tervvel küldeni ilyen esetben, mintha egy normál megkeresés lenne… minden úgy megy mintha lead megkeresés
lenne! ugyanaz a folyamat mindenben”) · **Felülírja:** ADR-0022 kiszállítási része (a közvetlen „Kész az ingyenes
előnézete” levél), a 2026-11-08-i kurátori ág (`curator_queue`)

**Kontextus.** 12-07 10:13-kor a Leander Vendégház (Keszthely) a főoldalon kért előnézetet. A kérés új leadet csinált
(431a96f1), a 10-26 óta meglévő 4ee84a07 helyett, és egy külön, régi sablonú levél ment ki, ár és próba nélkül. Élesen
mérve: ugyanerre a címre 08:04-kor már kiment egy hideg levél a sárvári „Leander Apartman” leadnek (név-alapú egyezés),
vagyis a kérő a saját, valódi szállásáról kérdezett.

**Döntés.**
1. A `POST /api/mock-request` csak egy lead-bemenet. A kérést a meglévő leadhez kötjük: azonos név (kis-nagybetű, ékezet,
   írásjel nélkül) + azonos település, vagy 2 km-en belüli pont (`matchExistingLead`). Ha nincs ilyen lead, a beazonosított
   helyből új lead készül (a minősítés a valódi honlap-állapotból, nem fixen „nincs honlap”).
2. A beírt e-mail a lead igazolt kontaktja: `raw.email`, `raw.contactEvidence.kind = "requested"` (a szállás maga adta meg
   a saját űrlapunkon) + egy provenance-sor. Egy korábbi, eltérő cím a lead adatai közé kerül (`otherEmails`), címzett
   soha. A `requested` bizonyítékot csak a cím saját hibája tartja (helyőrző, hibás alak, elgépelt szolgáltató); egy MÁSIK
   leadnek korábban rá kiküldött levél (rossz egyezés) nem tartja az iker-szabályban.
3. Onnan pontosan a rendes lánc: képek, két terv, kapuk, a tulaj lapja, a tulaj Mehet-je, a rendes megkereső levél (ár,
   próba, kódos link, az ország személye). Nincs elsőbbség, nincs „maga kérte” jelölés, nincs külön ág.
4. Megszűnik: a `mockRequestEmail` levél, a `deliverInboundMock` küldése (régi hívónak üres művelet), a Vera-PASS utáni
   kiküldés, a kiküldési sor `mock_request`-kivétele. A régi ágon várakozó kéréseket a lánc-utánpótlás (chain-supply
   tick) adja át (`handOverPendingRequests`).
5. Kapu: `scripts/mock-request-chain-check.mts` (land-blocking).
