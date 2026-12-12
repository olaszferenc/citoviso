# 2026-12-11 · Google-helyezés a beküldött lapoknál + próbások heti mérése + Maps webhely-javaslat robot

**Session:** `cit80a790bc` (brief `~/rc-briefs/google-20261210-223701.md`)

## Elvégezve
- **Mérés (12-10):** „{név} {település}” organikus helyezés a Search Console-ba beküldött 8 valódi szállásnál (Startpage = Google-találat, az éles IP-ről; a dev IP-t a Google és a Startpage is tiltja). Csak a Duna Vibe House (dunavibehouse.hu) van az első 10-ben: 3. A többi 7 (*.citoviso.com aldomain) nincs benne; a próbás lapok `site:` keresésre sem adnak találatot. GSC-megjelenés csak a dunavibehouse.hu-nak (47 / 1 kattintás).
- **Heti rank-check a próbásokra is** (`7d4590cff`, élesítve `prod/20261211-0001`): aktív free_trial is sorra kerül; javítás (újrarenderelés, sitemap-újrabeküldés) igen, ház-riasztás nem; a levél-ígéret és a tulaj-felület helyezés-sora csak fizetős. 12-11-én 4 próbás mérve (Freedom 50, Fehér Rózsa, Leander, Hermina Panzió): egyik sincs az első 10-ben → resubmit.
- **Maps webhely-javaslat robot** (ADR-0602, `85b9823f6` + `6df4dab17`): fizető ügyfél Maps-adatlapjának üres / portálos / klón (névből gyártott, idegen végződésű) „Webhely” mezőjébe a saját oldalunkat javasolja; a tulaj valódi saját oldalát nem írja felül; próbásnál soha. Dev-gép, `citoviso-maps-website.timer` (naponta, telepítve + első futás OK), citoviso.sc1@gmail.com a galéria sc1-profiljával és zárjával; élesből csak olvas.

## Módosított fájlok
`src/visibility/rankCheckRun.ts`, `scripts/rank-check-tick.mts`, `src/server/public.ts`, `src/visibility/mapsWebsite.ts`, `scripts/maps-website-suggest.mts`, `deploy/systemd/citoviso-maps-website.service` + `.timer`, `deploy/systemd/targets.json`, `ops/lanc/DOKTRINA.md`, `src/pipeline/registry.ts`, `_planning/decisions/0602-maps-webhely-javaslat-a-fizeto-ugyfeleknek-a.md`, `MEMORY.md`

## Nyitott
- A Google beküldés utáni visszaigazolását és az üres Webhely-mezős ablakot még nem láttuk élesben (az egyetlen fizető, a Duna Vibe adatlapja már rendben) → az első új előfizetőnél derül ki; hibánál `error` + képernyőkép a `~/.cache/maps-website-state/shots/` alatt.
- A Google hány javaslatot fogad el az sc1-fiókból: `~/.cache/maps-website-state/ledger.json` suggested → ok arány.
- A próbás aldomainek indexelése: a heti mérés hetente resubmitol; ha hetek múlva sincsenek az indexben, külön vizsgálat (Search Console URL-vizsgálat).
- Üzleti, nem döntött: saját domain a próbához (a tulaj szerint az ár része, a fizetéskor jár).
