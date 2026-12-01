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
- ÉLESÍTVE 11-30 20:32 (`1da789ae`, `prod/20261130-2032`, 0167 fent); súgó: `kb/entries/console-dashboard/entry.hu.md`.
- 12-01 — „Poe miért nem készít javaslatot?”: a 11-30 20:27-i postafiók-újraolvasás 3 régi választ (Kereki 10-28,
  Retro 11-12, Villamandala 11-16) vett fel, a Poe-jegysor viszont csak a 14 napon belül ÉRKEZETTET nézte → soha nem
  kaptak jegyet. Javítva (`src/replies/store.ts` repliesNeedingSuggestion: beérkezett VAGY begyűjtve 14 napon belül,
  őr ⑦); a deploy-kapu (tudasbazis-or) a másik szál ADR-0529-es sárga postafiók-sorát hiányolta a
  `kb/entries/console-countries/entry.hu.md`-ből → pótolva. Élesen `18413eea` (`prod/20261201-0759`), a 3 jegy 08:01-kor
  Poe-nál. Az SMS-válaszgyűjtő 11-26 óta szándékosan áll (tulaj: a SIM a MineReal-é).
- Nyitott: a válaszok irányítópultjához nincs súgó-bejegyzés (ez előtte sem volt).
