# 2026-12-02 — Pozitív kontakt-bizonyíték a jóváhagyó lapon (ADR-XXXX)

- **Kérés:** a koordinátor (`cit96bd8170`) a tulaj irányváltása nyomán kérte, hogy a tiltólisták helyett pozitív bizonyíték döntsön.
- **Elvégezve:**
  - `contactEvidence.ts`: a bizonyíték három fajtája, ① saját honlap vagy Maps, ② ugyanannak a szállásnak a portál-adatlapja, ③ a szállás nevét viselő cím a település oldalán;
  - futtató és 20 perces időzítő;
  - a lap szűrője;
  - a Klára-szabály második védvonalként (`mailboxTownMismatch.ts`);
  - őrök: `contact-evidence-check`, valamint a `public-body-mailbox-check` 9. pontja.
- **Mérés (prod, olvasva):**
  - HU: 512 sor, ebből 193 marad, 319 kiesik;
  - HR: 188 sor, ebből 75 marad, 113 kiesik;
  - a keresés a kiesők kb. 40%-át visszahozza;
  - a vak minta hamis negatívja 2–3/30.
- **Nyitott kérdések:**
  - A kurátori mentés nem kér forrás-URL-t. Ha kérne, a kurátor maga adhatná meg a bizonyítékot (felületi változás, terv-kapu kell hozzá).
  - A Brave-keret közös: a háttérfutás körönként legfeljebb 4 keresést indít.
  - A lánc kontaktkeresője a repón kívül él, és nem írja a bizonyítékot.
