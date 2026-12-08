# 2026-12-08 — Próba felhasználónévvel és ideiglenes jelszóval a levélben (ADR-XXXX)

**Tulaj-döntés (ebben a sessionben):** a jelszó nélküli „Szerkesztem” kódos link helyett a hideg levél felhasználónevet +
ideiglenes jelszót visz, az első belépéskor egy képernyőn: aldomain (javaslat név-település + Google-infó), saját jelszó, pipa →
indul a próba, 2 hónap, országonként állítható. A terv lap szalagsávja átírva, „Belépés” gombbal.

**Elvégezve:**
- `src/trial/trialLogin.ts` (származtatott jelszó, jegy, javasolt aldomain, újraküldés) · `src/trial/firstLogin.ts` (képernyő + indítás)
- `startTrial`: `preferredSlug`, `ownerPassword`, `ownerResponsibility` · `authenticate` e-mail ág
- a publikus szerver: `/login` második ajtó, `/login/elso/<jegy>`, `/login/help` újraküldés · `firstLoginPage` (`adminViews.ts`)
- levél: `trialLoginParagraph` (`experimentCopy.ts`), `parts.login` (`draft.ts`), `loginBox` (`outreachEmail.ts`), `buildTrialLoginEmail` (`loginEmail.ts`)
- terv lap: `trial.loginUrl` (konzol + `configurator.ts`, `cit-configurator.js/.css`)
- `country.trial_days` (0186, `country.ts`, `countryDispatch.ts`, `countryHub.ts` 9. kártya, `trialDaysForLead`) · `free-trial-e2e` a 14 napot az ország-sorba írja

**Mérve:** `scripts/trial-login-check.mts` 31/31 zöld; free-trial-check, free-trial-e2e, proba-c-checkout, dispatch-settings,
kereses-letter, outreach-gate-selftest, lead-link-code, login-hardening, password-link zöld. A `guarantee-e2e` a mainen is piros
(a 0180 HU 6/3-at ír, a teszt 6/6-ot vár — nem ennek a munkának a hibája).

**Nyitott:** ÁSZF 1.6 felelősség-pont; a kezdőlap „14 nap” marketing-szövege (`src/server/homepage.ts`) még 14-et mond.
