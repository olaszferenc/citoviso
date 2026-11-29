# 2026-11-29 · Codex mint frontend-tervező — első teszt (belső konzol, öt irány)

Session: `cit1d229d7a` · brief: `~/rc-briefs/design-20261128-232651.md` · kód nem változott.

## Elvégezve
- 1. kör: a Codex (`codex exec -s workspace-write`) nyitott promptot kapott → 5 önálló HTML mock. A tulaj egy fájlt kért, ezért az öt mock egy önhordó fájlba került (`~/rc-briefs/codex-konzol-20261128/codex-konzol-mock.html`, srcdoc + váltó + mobil/asztali).
- A tulaj kérdésére visszanézve: a Codex a mai konzolt egyszer sem látta (4 olvasó parancs, 0 megnyitott kép). Kitalált adatból és rossz szerepekből tervezett (pl. Poe = tervező).
- 2. kör: kontextuscsomag — a mai konzol 28 route-ja mobilon és asztalon (`ui-shot`, 56 kép) + `KONTEXTUS.md` (ki használja, a tulaj döntései, a kollégák valódi szerepe, a folyamat, a keretek; a megoldás és a stílus NEM). A Codexnek 9 képet `-i`-vel csatoltunk, és kértük, hogy előbb írja le a megfigyeléseit. A futást a session zárása eredmény előtt leállította.

## Tanulság (a MEMORY.md Tények közé is felvéve)
- A kontextus = képek + szerepek + valódi adat + keretek; a Claude saját véleménye nem (a „mai gondok” listát kivettük, mert a Claude-é volt, nem a tulajé).
- A tulajnak EGY mockfájl megy.

## Nyitott
- A 2. kör újraindítása: `~/rc-briefs/codex-konzol-20261128/codex-ctx/` (`codex-prompt2.md`, `imgs.txt`).
- A Claude→Codex átadás szabályrendszere (tulaj-cél, ha a teszt beválik).

## Fájlok
- `MEMORY.md` (Tények: Codex = frontend-tervező; Nyitott kérdések)
- `_planning/memory/2026-11-29_codex-konzol-tervezo-teszt.md`
