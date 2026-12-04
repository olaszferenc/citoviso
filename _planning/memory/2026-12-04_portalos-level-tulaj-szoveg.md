# 2026-12-04 — A portálos levél a tulaj szó szerinti szövegével, HU garancia 6/3

Session `cit6ff8c5ce`, koordinátor `citbc5ac2c7`, brief `~/rc-briefs/portalos-level-tulaj-szoveg-20261204.md` + a koordinátor egyszerűsítése (fix „első hely + 8” mondat, célzás kapcsolón). ADR-XXXX.

## Elvégezve
- A `kereses` változat = a tulaj diktált levele (`experimentCopy.portalParagraphs`, `portalPriceSentence`, `ownerLetter(..., portal)`); a 12-03-i „C” bekezdés és a mért szám-mondat kódja kivezetve.
- Célzás egy kapcsolón: `app_setting portal_letter_target` (`portal` alap / `all`), `scripts/portal-letter-target.mts`; a célzott lead sorsolás nélkül kapja.
- HU garancia 6/3: `migrations/0180_hu_guarantee_6_3_portal_letter.sql` (+ a változat címkéje).
- HTML: a tulaj levelében a p2 több bekezdése külön `<p>` (`outreachEmail.ts`).
- Kapuk: `scripts/kereses-letter-check.mts` átírva, `scripts/rank-check-check.mts` igazítva.

## Fájlok
src/outreach/experimentCopy.ts · src/outreach/experiment.ts · src/outreach/searchProof.ts · src/outreach/sendBatch.ts · src/email/outreachEmail.ts · src/i18n/catalog.json · src/i18n/catalog-context.json · migrations/0180_hu_guarantee_6_3_portal_letter.sql · scripts/portal-letter-target.mts · scripts/kereses-letter-check.mts · scripts/rank-check-check.mts · _planning/decisions/XXXX-portalos-level-a-tulaj-szo-szerinti-szovegevel.md

## Nyitott
- A célzás (csak portálos vagy mindenki): a tulaj dönt; a kapcsoló alapból `portal`.
- Bábel: az új mondatok 23 nyelvre (addig külföldön a mai levél megy).
- Élesítés: a koordinátor viszi (a 0180 migrációval).
