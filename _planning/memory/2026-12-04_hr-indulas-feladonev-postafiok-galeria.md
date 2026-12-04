# 2026-11-29 – 12-04 · HR-indulás koordinátor (cit9b4690e3): helyi feladónév, országos postafiók, Maps-galéria, takarékos Brave

## Elvégzett munka
- **Közvetítő-cím + településnév takarítás** (élesen, tulaj „Mindkettő mehet”): 489+1 közvetítő e-mail le, 159 HR településnév az ország nyelvén; a visszaíró töltést a közvetítő-napló kapuja zárja.
- **Brave takarékos keresés** (tulaj: „4 óra alatt elfogyott a brave API”): csak megkereshető leadek, előbb ingyenes jelek, napi plafon (708/nap). Lánc-átállás 11-30 04:57.
- **Maps-galéria bejelentkezett fiókkal** (tulaj: „Mindenképp kell. Növeli az elköteleződést.”, ADR-0518): vak mérés 40 új leaden: ≥5 saját kép 7→22, átlag 3,1→11,1, partnerkép a kimenetben 0, tiltás 0. Tulaj 11-30: csak e-mailes lead (sor ~6 100). Élesen 11-30 17:39.
- **Helyi feladónév** (tulaj SOS 11-30 08:00 előtt): hotfix `07e2781f` (env `OUTREACH_FOLLOWUP_SENDER_NAME_<CC>`), végleges `country.sender_name` (0166, ADR-0521, SUB `citf7d06751`): új ország név nélkül nem menthető, gépi névjavaslat (`src/outreach/senderNameBank.ts`), kapu `scripts/country-sender-name-check.mts`.
- **Országos postafiók** (tulaj „Ok”, ADR-0529, SUB `cit893df207`): 0169, `src/outreach/countryMailbox.ts`, 6 fiók élesen; tartalék: hiányzó fiók → közös hideg fiók + riasztás; kapu `scripts/country-mailbox-check.mts`.

## Módosított fájlok (saját commitok)
- `src/outreach/experimentCopy.ts`, `src/outreach/experiment.ts`, `src/outreach/sendBatch.ts`, `src/outreach/nonOpenerFollowup.ts` (hotfix)
- `MEMORY.md` (Tények: Brave takarékos, saját képek, horvát feladónév, országos postafiók)
- Lánc (gitben kívül): `~/rc-briefs/uj-lanc-hr/takaritas-kozvetito-telepules.sh`, `atallasok-sorban-20261129.sh`
- Briefek: `~/rc-briefs/honlapcheck-brave-takarekos-20261130.md`, `maps-galeria-belepve-20261130.md`, `orszagonkenti-felado-20261130.md`, `orszagos-postafiok-20261130.md`

## Nyitott
Lásd a `MEMORY.md` „Nyitott kérdések” 2026-12-04-i sorait (semleges válaszcím, kész SUB-ok, ellenőrizetlen utómérések, galéria figyelése).
