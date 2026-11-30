## ADR-0527 — Idegen nyelvű válasz: az operátor a saját nyelvén ír, Bábel visszafordítja, utána magától kimegy

**Dátum:** 2026-11-30 · **Státusz:** elfogadva (lokál, nem élesítve) · Kiegészíti: ADR-0340 (válaszolás az irányítópultról),
ADR-0412 (fordítás csak Bábel), ADR-0482 (bejövő üzenet fordítása) · Terv: `assets/design-refs/console/valasz-visszaforditas/` (A)

### Kontextus

A tulaj (brief `ford-t-s-20261130-132632.md`) azt kérdezte, hogy egy horvát válaszra adott, általa magyarul
szerkesztett Poe-javaslat visszafordul-e a válaszoló nyelvére. Nem fordult: a „Szerkesztem” az idegen eredetit
nyitotta, és amit oda magyarul írt, az magyarul ment volna ki. Döntés: „bármilyen nyelvről legyen szó”, és
„Csak a saját nyelvemen írok választ.” (A változat; a „lead nyelvén írom” kapcsoló elvetve).

### Döntés

1. Ha a beszélgetés nyelve (`outreach_reply.lang`) eltér az operátor konzol-nyelvétől, a szerkesztő a konzol
   nyelvén van (Poe javaslatának Bábel-fordítása; ha még nincs, üres).
2. A küldés (`sendAnswer`, konzol-nyelvvel hívva): Poe javaslata változatlanul (eredetiben vagy fordításban) →
   Poe eredetije megy, azonnal; egy már Bábel-fordított szöveg újraküldése → az a fordítás; bármi más → új
   állapot `translating` (`outreach_reply_send`, 0167: `body` üres, `source_text` / `source_lang` = az operátor
   szövege és nyelve).
3. Bábel jegyet kap (`repliesNeedingTranslation` `answer` tétel, célnyelv = a beszélgetés nyelve), a konzolon a
   `babel` fiókkal teszi le (`POST /replies/<id>/translate`, `part=answer` → `layAnswerTranslation`): a küldés
   `scheduled` lesz a lead ablakára, és magától kimegy — **újabb tulaj-jóváhagyás nélkül**.
4. Amíg Bábel nem végzett, az operátor visszavonhatja (`POST /replies/<id>/untranslate` → `failed`, a szöveg
   megmarad, újraküldhető). Az elutasító-jel a várakozó választ is leállítja.
5. Az elküldött buborék az operátor szövegét és alatta a kiment fordítást mutatja.

### Elvetett alternatívák

- **B: kapcsoló „a lead nyelvén írom”** — a tulaj csak a saját nyelvén ír.
- **Gépi fordítás küldéskor** — ADR-0412 tiltja; csak Bábel.
- **A fordítás tulaj-jóváhagyása kiküldés előtt** — a tulaj a magyar szöveget hagyta jóvá; a fordítás nem
  tulaj-kérdés (fordításra nincs tulaj-jóváhagyás, 2026-11-23).

### Következmények

- Egy átírt idegen nyelvű válasz Bábel munkájáig vár (jegy ~10 perc + a fordítás).
- Az SMS-hossz a konzol-nyelvű szövegen számolódik; Bábel túl hosszú fordítását a letétel elutasítja.
- A tárgy (e-mail) nem fordul: a beérkezett levél „Re: …” tárgya marad.
- Őr: `scripts/reply-backtranslation-check.mts` (pre-commit). Élesen kell: a 0167 migráció (a deploy viszi).
