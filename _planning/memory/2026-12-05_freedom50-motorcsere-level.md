# 2026-12-05 — Freedom 50: kivezetett sablon → parallax, hosszabbítás, bocsánatkérő levél

## Elvégezve
- ADR-0568 élesen (deploy 519bf5e0, 12-04): `src/tenant/retiredTemplateSites.ts`, amelyet a `booking-maintenance` órás köre hív. A kivezetett sablonon élő/provisioned oldalt a link legkisebb sorszámú, elérhető, jóváhagyott sablonú tervére állítja (`switchSitePlan`, actor `system:retired-template`). Ha nincs ilyen terv: napi riasztás 07 UTC-kor. Kézi futtatás: `scripts/retired-template-sites.mts` (alapból száraz, `--go`).
- Szobagaléria-javítás (`src/tenant/editor.ts`): egyetlen, az egészet képviselő egységnél a ház összes fotója a szoba galériájába kerül.
- Élesen: Freedom 50 a parallaxon (d93ed47a). `free_trial.trial_until` és `offer.expires_at` → 2026-12-18. A levél kiment a szilagyimarci@ és a freedom50apartman@ címre a platformMail-keretben, asztali és mobil képpel; a `tenant_message` naplóban rögzítve.

## Tanulság
- A tulaj kifogása a letiltott motor volt, nem a kép. Diagnózisnál előbb a sablon-tiltás grepje.
- Egyedi levél sem mehet nyers HTML-ben: mindig `platformMail()`.

## Nyitott
- A tls-proba (fullbleed) marad, mert nincs a linkjén jóváhagyott terv; a napi riasztás jelzi.
