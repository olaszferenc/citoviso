## ADR-0594 — A súgó semmit nem állít meg: commit-, land- és deploy-kapu helyett heti gépi egyeztetés (2026-12-06)

**Dátum:** 2026-12-06 · **Státusz:** elfogadva; a 12-06-i munka commitolatlanul maradt egy archivált munkafában, 2026-12-08-án landolva · **Felülírja:** ADR-0045 blokkoló
részeit (a pre-commit `kb-check --coverage`, a PostToolUse `kb-scan.mjs`, a deploy GATE 1c `kb-check` + tudasbazis-or
verdikt-token, `kb-gate.mjs`), ADR-0220 (súgó-kép frissessége deploy-kapu). **Kapcsolódó:** ADR-0432 (kb-shot pass-cache),
ADR-0207/0412 (a KB-fordítás a deploy GATE 5-ön, ma sem blokkol), §J.24/§J.26.

**Kontextus.** A súgó-kapuk (feliratok egyezése a felülettel, a súgó-képek pixel-frissessége, a tudásbázis-őr verdiktje)
újra és újra megfogták a commitot, a landot és az élesítést, akkor is, ha a változás a vevőnek semmit nem rontott. A tulaj
2026-12-06-án: „szarok rá majd utólag súgózol … NEM ÉRDEKEL BAZDMEG A SÚGÓ!!!!! Állandóan ezen a Súgón bukik el mindig
minden. Tököm bele már! Miért nem csináljuk azt, hogy hetente egyszer Súgó reconciliation? Miért kell állandóan emiatt
baszni a kurva anyánkat?” A javaslatra („nem blokkol, hetente egy gépi kör, az eltérést egy kolléga csomagban javítja, a
tulaj semmit nem lát”) „igen”-t mondott.

**Döntés.**
1. **A súgó nem kapu.** Commitnál, landnál és élesítésnél semmi súgó-ellenőrzés nem buktat:
   - `hooks/pre-commit`: a `kb-check --coverage` csak akkor fut, ha maga az ellenőrző (`scripts/kb-check.mts`) változik,
     és akkor is `--advisory` módban (a lelet kiíródik, a kilépési kód 0; csak az összeomlás bukik). A
     `kb-translation-integrity-check` a súgó-szöveg változására nem indul, csak a saját változásakor, öntesztként.
   - A PostToolUse `scripts/kb-scan.mjs` hook kivezetve (törölve).
   - `scripts/deploy-prod.sh`: a GATE 1c (kb-check a cél-commiton + tudasbazis-or token) és a GATE 1c/kép (kb-shot
     `--check-committed`) kivezetve; a deploy egy sorban kiírja, hány súgó-releváns fájl változott. A `KB_SHOT_GATE_WAIVE`
     és a `--full-kb-shots` deploy-kapcsoló megszűnt; a képek mérése külön is futtatható: `deploy-prod.sh --kb-shot-gate
     <commit> [--full-kb-shots]`. A `scripts/kb-gate.mjs` (verdikt-token) törölve.
   - A `tudasbazis-or` agent nem „commit előtti” lépés; a heti javító session használja.
   - (2026-12-08, élesítéskor) A két land-blokkoló szövegőr (`hu-machine-form-check`, `internal-ref-check`) a súgó-cikkekben
     talált leletet csak kiírja („⚠ súgó (nem kapu)”), nem buktat; a felület-szövegre változatlanul kapu.
2. **Hetente egyszer gépi egyeztetés.** `ops/sugo/heti.sh`, a dev gép crontabjából vasárnap 03:00-kor (nem a futószalag
   része, ezért nem az `ops/lanc/crontab.txt`-ben él; a cron-sor a szkript fejlécében áll). Az `origin/main` egy eldobható
   munkafájában lefuttatja a `kb-check --coverage`-et (feliratok, horgonyok) és a `kb-shot --check-committed`-et (a képek
   újragyártása ideiglenes könyvtárba, pixel-összevetés). Zöldnél egy naplósor. Eltérésnél briefet ír a `~/rc-briefs/` alá,
   és EGY javító kolléga-sessiont indít (`~/bin/rc-new.sh`, saját munkafa): az újragyártja a képeket, a cikkeket a felület
   mai feliratához igazítja, landol, és archiválja magát. Amíg az előző javító nyitott (7 napnál fiatalabb jelölő), új nem
   indul. STOP: `~/.cache/sugo-heti/STOP`; napló: `~/.cache/sugo-heti/`.
3. **A tulaj semmit nem lát** belőle, hacsak nem kérdezi. A sessionök a súgót soha nem említik hiányzó lépésként.

**Visszafordíthatóság:** 🔄 olcsón visszavonható (a kapuk sorai git-történetből visszahozhatók).

**Elvetett alternatívák.**
- *A kapuk gyorsítása vagy enyhítése* (csak WARN, rövidebb képkör): a tulaj kérése nem a lassúság, hanem hogy a súgó
  egyáltalán ne állítson meg semmit.
- *Napi egyeztetés:* a súgó-eltérés a vevőnek nem sürgős; a heti csomag egy kolléga-futás, nem hét.
- *A javítás közvetlenül a cron-futásból (automata commit + land):* a felirat-javítás ítéletet kér (melyik szöveg a jó),
  ezt egy session végzi, nem egy szkript.
