## ADR-0538 — Portál-jelenlét minden leadre: Booking-oldaltérkép ($0) és országonkénti helyi-portál rangsor

- **Dátum:** 2026-12-02
- **Státusz:** elfogadva (tulaj 2026-12-02: „Az egyessel kezdjük… mehet a folyamat”; session `citbc5ac2c7`, brief `booking-port-l-20261202-100953.md`) · **Élesítés:** NINCS (élesi `--go` csak külön tulaj-engedéllyel)
- **Épít:** ADR-0294 (portál-olvasás mindenkinek), ADR-0037 (portál-katalógus), ADR-0437 (ország-réteg, `country.portal_domains`), ADR-0026/0463 (webes kereső, $0), ADR-0416 (portál-jutalék kiváltása).
- **Érinti:** `src/scraper/portalPresence.ts` (új), `scripts/portal-presence-booking.mts` (új), `scripts/country-portal-rank.mts` (új), `scripts/portal-presence-check.mts` (új kapu), `hooks/pre-commit`.

### A kiváltó
A tulaj: a Bookingra, Szállás.hu-ra, Airbnb-re berendezkedett szállásadó félelme más („miért váltsam le, ami működik?”), ezért a portálos leadeket külön kellene kezelni, már a megkeresésben is. Élesen mérve (2026-12-02): 2453 e-mailezett leadből csak 375-nél (15%) volt nagy-portál jel — de ahol egyáltalán kerestünk (1358 lead), ott 27%, ahol nem (1095), ott 0,5%. A „nincs portál” tehát nagyrészt „nem kerestük”: 1939 leadnél a portál-olvasás sosem futott, a Booking-oldalt pedig sosem olvassuk (challenge_protected). Nyitás/kattintás a mérés óta (11-23, 454 levél): portálos 38% / 17%, nem portálos 46% / 18%.

### Döntés
1. **Booking-jelenlét a nyilvános oldaltérképből, minden leadre.** A booking.com robots.txt-je listázza a szálloda-oldaltérképeket (`sitembk-hotel-<n>-index.xml` → nyelvenkénti `.xml.gz`); a címekben a szállás neve áll (`/hotel/<cc>/<slug>`). A szkript a `hu` nyelvű fájlokat tölti le (77 db, ~3 perc, azonosított UA, robots-ellenőrzés, 1,5 mp szünet), és a lead nevéből képzett slugot párosítja:
   - név+település (vagy a névben már benne a település) → `high`
   - egyedi, többszavas név → `medium`
   - több lead közös neve vagy egyszavas név → `ambiguous` (nem tudni, melyik lead van fent)
   A találat a `raw.portalPresence.booking`-ba kerül (`{url, band, via:"sitemap", at}`), a futás ideje a `raw.portalPresenceAt.booking`-ba; a már nem talált régi bejegyzés lekerül. A szállás OLDALÁT nem olvassuk, kihívást nem oldunk meg.
   Mérve (2026-12-02): a már ismert Booking-leadek 60%-át megtalálja; az ismert URL-lel egyezik csak-névnél 89%, név+településnél 97%.
2. **Egy olvasat minden jelre:** `bigPortalPresence(raw)` portálonként (booking / szallas / airbnb) a legerősebb jelet adja a Maps-weboldalból, a beolvasott adatlapból, a keresési találatból és az oldaltérképből (`confirmed` / `strong` / `medium` / `weak`). A levél-szétválasztás (`onBigPortal`) `medium`-tól számol; a puszta keresési kivonat és az `ambiguous` nem elég.
3. **Új ország indításakor a helyi portálokat MÉRJÜK, nem fejből írjuk** (tulaj 2026-12-02): `scripts/country-portal-rank.mts --country XX [--search N]` hosztonként megszámolja, hány leadnél és hány településen fordul elő (keresési találat, adatlap, Maps-weboldal), és `--search`-csel az ország leggyakoribb településeire „<szállás-szó> <település>” keresést is futtat ($0 kereső). A saját honlapokat, a keresőket, térképeket, enciklopédiákat kiszűri; minden hoszt állapotot kap: `ismert` (globális / másik ország sora) · `ország-sor` · `ÚJ`. A szkript nem ír az ország sorába; a `--sql` kiírja a felvételt, amit az ország-indítás visz a migrációba. Mérve HR-en (3 település): új jelölt laganini.com, revngo.com, makarskainfo.com.
4. **Szállás.hu és Airbnb** oldaltérképből nem megy (a Szállás.hu-é Cloudflare-kihívás mögött, az Airbnb listing-URL-je számos): ezekhez a leadenkénti $0 keresés kell, a kiküldési sor előtt haladva (külön lépés).

### Elvetett
- **Booking-oldalak olvasása:** robotvédelem, nem kerüljük meg (registry.ts).
- **Fizetős kereső-API a teljes állományra:** tilos (ADR-0477, feedback_email_outreach_free_only).
- **Az ország portál-listájának kézi összeírása:** a tulaj kifejezetten mérést kért; a lista a mért rangsorból jön.

### Visszafordíthatóság
🔄 Olcsón visszavonható: a jel két `raw`-kulcs (`portalPresence`, `portalPresenceAt`), semmi nem olvassa még küldés-döntéshez; törlése egy `raw - 'portalPresence'` UPDATE.
