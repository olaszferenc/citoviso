## ADR-0606 — Honlapos lead: automata jóváhagyás, a tulaj csak a honlap nélkülieket nézi

**Dátum:** 2026-12-12 · **Döntött:** a tulaj („ok” a koordinátor javaslatára)

### Helyzet
A tulaj lapján délutánra csak honlapos leadek maradtak (minősítés `outdated` / `modern`). A tulaj: „kétszázat átnézni úgy,
hogy van honlapjuk, és jó is, teljesen felesleges”. Az „elavult” besorolás sokszor hibás (jó honlapot jelöl elavultnak).

### Mérés (élesen, 2026-12-12, összes eddigi kiküldés)
| honlap | kiküldve | válaszolt |
|---|---|---|
| nincs (`no_site`) | 3003 | 56 (1,9%) |
| elavult (`outdated`) | 1188 | 17 (1,4%) |
| modern | 188 | 10 (5,3%) |

A honlaposok közel azonos arányban válaszolnak, ezért a levevésük a kiküldés kb. harmadát vinné el. Az ajánlat (Booking → névre
keres → nálunk foglal) a jó honlapú szállásnak is szól.

### Döntés
- `outreach_auto.siteAuto = true` mellett a kiküldési időzítő minden futása jóváhagyja a tulaj lapján álló, honlapos
  (`outdated` | `modern`) leadeket (`src/outreach/autoApprove.ts` `runSiteAutoApprove`). A lap listája már minden gépi kaput
  tartalmaz, a jóváhagyás pedig a tulaj „Mehet”-jével azonos úton (`decideApproval` → kontakt-kapu) megy.
- A honlap nélküli (`no_site`) és a besorolatlan lead továbbra is a tulaj „Mehet”-jére vár.
- A 2026-11-26-i „jóváhagyás csak a tulaj Mehet-je” szabályt ez CSAK a honlapos leadekre oldja fel.
- Az „elavult” besorolás javítása nem feladat: a kiküldést már nem befolyásolja.

### Visszavonás
`outreach_auto.siteAuto` → `false` (vagy a kulcs törlése).
