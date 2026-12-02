# 2026-12-02 — Javító kolléga: fátyolos, lapos saját nyitókép (ADR-0540)

- **Bemenet:** 11 „Hibás” jelölés a tulajtól (ADR-0537 hurok). A 10 „Rossz főkép / nem jellemző a térségre” jelölés mind alap hős stock-tájkép volt, 7 településnek készlete sem volt. Ezeket a koordinátor döntése szerint a hős-kolléga (`cit1d37b0be`) landja viszi. A javító ezeket csak felvette (`take`), a `rule` és a `requeue` az ő deployja után jön.
- **Saját szabály:** 5e8c03e7, Kutyás Fogadó: homályos, párás saját főkép. Helyi kontraszt-küszöb (lc90 < 25) a saját kép nézet-szabályában (`src/media/ownHeroFit.ts`), és `HERO_BAR_RULES` 3 (`src/generator/mockRefresh.ts`).
- **Vak mérés:** 568 nem látott várakozó saját nyitókép, 25 szemmel átnézett döntés: 23 jó / 1 gyenge / 1 rossz.
- **Módosított fájlok:** `src/media/ownHeroFit.ts`, `src/generator/mockRefresh.ts`, `scripts/own-hero-bar-check.mts`, `_planning/decisions/XXXX-fatyolos-lapos-sajat-kep-nem-nyit.md`.
- **Nyitott:** deploy után `rule 5e8c03e7` + `requeue --also` (a `markWeakHeroPlans` a várakozó terveket magától újranézi, a requeue a jelölt leadé). Mellékes, nem javított: a fejjel lefelé álló tükörkép mint nyitókép.
