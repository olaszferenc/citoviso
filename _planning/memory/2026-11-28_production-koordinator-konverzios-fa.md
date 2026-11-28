# 2026-11-28/29 — Production-koordinátor: konverziós fa, szerverváltás utáni élesítések, Codex-dizájn

## Elvégezve
- **Konverziós mechanizmusfa** (ADR-0510): a tulaj kézi skiccéből közös modell — állapot · ok · mérés · kar;
  gerinc 0–10, a 2 és 3 külön, a megmaradásig, egyelőre csak e-mail. Élő doksi: `_planning/DOMAIN/07-CONVERSION-TREE.md`.
- **Riport-szekció** (B · Folyam, animáció nélkül): SUB `cit0fe2afff` megépítette, élesen van (47e4cadf, 18:44-es deploy);
  migráció 0163 (`conversion_task`), CLI `scripts/conversion-task.mts`. A riport számai: pilot 1797 → 328 → 224 → 32 → 1 → 0
  (robot-nyitás nélkül).
- **Élesítések a tulaj „mehet”-jére:** `2be8eb60` (prod/20261128-2059: /jovahagyas párhuzamos ellenőrzés 7,8 s → 3,3 s,
  lánc mennyiségi javításai, deploy-prod.sh az új gépen, „Jóváhagyom az egyezést” idegen adatlapra, console-lead súgó),
  `1468c3fa` (prod/20261128-2230: nyitókép-cím halvány kiemelt sora fehér/sötét tartalékkal). A kapu-párhuzamosság (af3c0b4a)
  egy másik szál 23:09-es deployjával kiment (éles: 974d8c14).
- **Deploy-szkript hiba** (citoviso-2): rootként „dubious ownership” → hamis első szinkron; javítva (sudo -u citoviso).
- **Codex-dizájn** (tulaj kérése, `~/.local/bin/codex`): a riport-szekció animált dizájnját a Codex tervezi szabad kézzel.
  4 kör: `assets/design-refs/_drafts/konverzios-fa-codex/terv{,-2,-3,-4}.html` (mentés `~/rc-briefs/konverzios-fa-codex/`).
  ⛔ A 2. körben a saját elutasított folyam-tervemet adtam át „animáld” — a tulaj ezt keményen kifogásolta; a 4. kör tiszta
  lap (csak a tulaj szavai + tartalom + szabályok). A `terv-4.html` a tulajnál van, véleményére vár.

## Nyitott
- A `terv-4.html` véleményezése; a tulaj szavait szó szerint kell továbbadni a Codexnek, saját formai javaslat nélkül.
- Kísérlet-őr téves riasztás: a `COMPLAINT_PATTERN` (`src/outreach/experiment.ts:248`) a „panaszaimmal” szót is panasznak
  vette (11-26-i gyászos válasz) → szabály-pontosítás a lánc-SUB-nak, következő csomaggal élesre.
- Hétfő 11-30 8:00: első kiküldés az új gépről — kézbesítés figyelése, SPF/DKIM/DMARC fejléc átnézése (a [TESZT] levél spambe ment).
- Hetzner tartalék 11-29 estig (felmondás a tulajé); a dev crontab „szamitasi-szerver meres UJ GEP” sora 11-29 után törlendő.
- A jóváhagyó lapon 402 HU ajánlat; a hétfői 100-as kerethez a tulaj jóváhagyása kell.
- Első aktív feladat kiválasztása a fán (conversion-task add).
