# 2026-11-30 — Idegen nyelvű válasz: a saját nyelveden írod, Bábel visszafordítja

- Session: `citd3989be0`, brief `~/rc-briefs/ford-t-s-20261130-132632.md`.
- Kérdés: horvát válasznál a magyarul szerkesztett Poe-javaslat visszafordul-e? **Nem fordult**: a „Szerkesztem” az
  idegen eredetit nyitotta, magyarul átírva magyarul ment volna ki.
- Tulaj: „bármilyen nyelvről legyen szó” · terv-kör (A/B) után: „Csak a saját nyelvemen írok választ.” → A.
- Megvalósítva (ADR-0527): migráció 0167 (`outreach_reply_send.status` + `translating`, `source_text`, `source_lang`),
  `src/replies/answer.ts` (sendAnswer konzol-nyelvvel, layAnswerTranslation, cancelAnswerTranslation),
  `src/replies/translation.ts` (Bábel-jegy `answer` tétel), `scripts/replies-collect.mts` (jegy-szöveg), konzol
  (`views.ts`, `server.ts` `/untranslate`, CSS), `partnerMessages.ts` (adatlap + elutasító-jel).
- Őr: `scripts/reply-backtranslation-check.mts` 39/39 zöld, `--shot` valódi konzolon kattintva (390px + asztali, 0 JS-hiba);
  `reply-translation-check` zöld. Terv befagyasztva: `assets/design-refs/console/valasz-visszaforditas/`.
- Élesen NINCS (deploy a Koordinátoré / tulaj „mehet”-je; a 0167 migráció a deployjal megy).
- Nyitott: a válaszok irányítópultjához nincs súgó-bejegyzés (ez előtte sem volt).
