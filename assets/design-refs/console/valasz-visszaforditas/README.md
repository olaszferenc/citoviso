# Idegen nyelvű válasz: a saját nyelveden írod, Bábel visszafordítja — JÓVÁHAGYOTT TERV (A változat)

**Tulaj, 2026-11-30** (brief `ford-t-s-20261130-132632.md`): „Igen, pont erre lenne szükségem … nem csak horvát,
hanem bármilyen nyelvről legyen szó.” · változat: „Csak a saját nyelvemen írok választ.” → **A**.
A `terv.html` mindkét kört mutatja; a **B** (kapcsoló „a lead nyelvén írom”) ELVETVE.

## Mit KÖT a terv (elvárt viselkedés, nem stílus-javaslat)

1. **Bármely nyelv.** A beszélgetés nyelve a lead országából jön (`outreach_reply.lang`); ha eltér az operátor
   konzol-nyelvétől, az alábbi szabályok élnek — horvát, német, szlovén … egyformán.
2. **Szerkesztő = a konzol nyelve.** A „Szerkesztem” a Poe-javaslat Bábel-fordítását nyitja (magyar konzolon
   magyarul). Ha még nincs fordítás: üres szerkesztő, a javaslat a megjelenésekor felajánlva. Mellette
   (asztali) / alatta lenyitva (mobil) Poe idegen nyelvű eredetije, csak tájékoztatónak.
3. **Változatlanul → azonnal.** Poe javaslata változtatás nélkül (eredetiben vagy a fordításában) Poe
   eredetijét küldi, most — ahogy eddig.
4. **Átírva → Bábel.** Bármilyen eltérésnél a gomb „Lefordíttatom és elküldöm”, a tipp: „Átírtad — Bábel
   lefordítja (…), utána a válasz magától kimegy. Újra nem kell jóváhagynod.” Küldés után „Fordításra vár”
   kártya az operátor szövegével és „Visszavonom”-mal; a listában „Fordításra vár” címke.
5. **Bábel letette → magától megy**, újabb jóváhagyás nélkül, a lead helyi idejében, a küldés-ablakon belül
   (ablakon kívül: „Sorban”, a következő nyitáskor).
6. **Elküldött buborék:** „A te szöveged” felül, alatta halványan „Ez ment ki · <nyelv> · Bábel fordítása”.
7. **A kód nem fordít** (ADR-0412): Bábel jegyet kap (`~/babel/beerkezo/*-forditas-*.md`, az operátor válasza
   ELSŐBBSÉGES tételként), és a konzolon, a `babel` fiókkal teszi le.

Megvalósítás: migráció `0167`, `src/replies/answer.ts` (`sendAnswer` / `layAnswerTranslation` /
`cancelAnswerTranslation`), őr `scripts/reply-backtranslation-check.mts` (`--shot`: valódi konzol, kattintva).
