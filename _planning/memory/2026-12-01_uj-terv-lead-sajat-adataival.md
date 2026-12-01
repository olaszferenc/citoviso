# 2026-12-01 — Elakadt Poe-javaslat jelzése + új terv a lead saját egységszámával / képeivel

- Session: `cita6cb5ff3`, brief `~/rc-briefs/poe-beragadt-javaslat-es-egysegszam-terv-20261201.md`, koordinátor `cit96bd8170`.
- Villamandala (8bd9065b, 11-16, begyűjtve 11-30 20:27): a reggeli 79b063ce óta élesen bekerült Poe sorába, a jegy
  12-01 08:01-kor kiment (`~/poe/beerkezo/2026-11-16-72ee1181-valasz-8bd9065b.md`). Mérve élesen: Poe 1–2 perc alatt ad
  javaslatot (30 nap, p99 2,1 perc) → 60 perc után „elakadt” + egy házi riasztás (ADR-XXXX ①, migráció 0170).
- Új terv a lead adataival (ADR-XXXX ②–⑤, migráció 0171): `src/replies/ownerUnits.ts` (egységszám a válaszból, szabály),
  `src/generator/ownerPlan.ts` (tárolás, képek, újrarenderelés a kiküldött terven, link), `src/replies/mime.ts`
  `mailImages` + `scripts/replies-collect.mts` (csatolmányok → `/api/replies/photos`), `src/engine/templateKit.ts`
  (`ownerUnitRooms`: pontosan N kártya), `src/generator/generateEngine.ts` (új generálás is), `scripts/outreach-dispatch.mts`
  (`maintain`: visszaolvasás + renderelés), konzol `views.ts` (`repOwnerPlan`), Poe jegye.
- Ellenőrzés: `scripts/owner-plan-check.mts` zöld (① 17 mondat 8 nyelven, ② 7 fájlnév, ③–⑧), `reply-backtranslation-check` ⑧ zöld;
  előnézet egy dev-terven (Krisztina vendégház, csak olvasva) 5 apartmannal: 5 kártya, a 3.-on saját kép, a többin mintakép,
  390px + asztali, 0 JS-hiba.
- Nyitott: a Villamandala a deploy után a kiküldő óra visszaolvasásával kap 5 apartmanos tervet ugyanazon a linken; a tulaj
  a konzolon látja („Új terv a lead adataival · 5 apartman · elkészült”). A lead képei csak e-mail-csatolmányból jönnek
  (SMS/Viber képet a gyűjtő nem olvas).
