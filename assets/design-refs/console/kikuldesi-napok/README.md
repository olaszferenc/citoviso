# Kiküldési napok levéltípusonként — jóváhagyott terv (tulaj 2026-12-06: „B”)

`terv.html` — a három változatot tartalmazó mock; a tulaj a **B · minden levél külön** változatot hagyta jóvá.
Ez a megvalósítás kontraktusa (ADR-XXXX), a Kiküldés fül „5. Kiküldési napok” kártyája:

- **Öt sor**, ebben a sorrendben: Hideg első levél · Nem nyitóknak szóló levél · Próba-levelek · Viselkedés-üzenet ·
  Eszkalációs emlékeztető. Mindegyik a saját oszlopát állítja az ország során (`send_weekdays`, `nonopener_weekdays`,
  `trial_weekdays`, `behavior_weekdays`, `escalation_weekdays`).
- **Soronként a hét hét napja** váltható chipként (H K Sze Cs P Szo V). A hétvége szaggatott keretes, a bekapcsolt nap
  sötét. Soronként egy „H–P” és egy „Minden nap” gyorsgomb.
- **Soronként élő visszajelzés**: „heti N nap”, az órák (az első három: a sor küldési ablaka; a viselkedés-üzenet és az
  emlékeztető: 8–20), és a „Következő:” nap (szerveroldalon számolva, a mentés előtti ellenőrzés frissíti).
- **Az „eddig a kódban” jel** a viselkedés-üzenet és az emlékeztető során áll (ezek napjai a 0185 előtt a kódban voltak).
- **Nap nélküli sor**: piros keret + „Legalább egy nap kell — különben ez a levél soha nem megy ki.”, a mentés nem megy át.
- **Az órák és az ünnepnap-pipa** a kártya alján egyszer szerepel; a mentés a fül közös „Mentés…” összesítőjén át megy
  (Most → Új soronként: „Napok: <levél>”).
- **Elrendezés**: keskeny kártyán (telefon) a sor neve, alatta a 7 nap egyenlő oszlopban, alatta a visszajelzés; széles
  kártyán (≥760 px, container query) három oszlop: név · napok · visszajelzés. A kártya a két oszlopos rácsban a teljes
  szélességet kapja.
