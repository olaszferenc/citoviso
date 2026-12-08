## ADR-0593 — Próba felhasználónévvel és ideiglenes jelszóval a hideg levélben; az első belépéskor indul, 2 hónap, országonként (2026-12-08)

**Dátum:** 2026-12-08 · **Státusz:** elfogadva (megvalósítva) · **Döntött:** a tulaj (2026-12-08, ebben a sessionben) ·
**Felülírja:** ADR-0303 („jelszó e-mailben nem megy”) a hideg levélre; az ADR-0592-t megelőző, jelszó nélküli „Szerkesztem”
kódos-link belépőt (nem landolt, elvetve) · **Módosítja:** ADR-0342/0343 (a próba indítása), ADR-0354 (a kedvezmény határideje
a hosszabb próbával együtt nő — marad: egy határidő = a próba vége) · **Önteszt:** `scripts/trial-login-check.mts`.

### Kiváltó (a tulaj szavai)
- „a biztonságot azért csak nem látom megoldottnak: hogy tudja levédeni, hogy csak ő tudjon belépni … Te ragaszkodtál ahhoz,
  hogy ne menjen felhasználónév, jelszó egy e-mailben, de hogy miért ne … Ez lenne a jó megoldás … amennyiben az Ön szállása,
  úgy ezzel a felhasználónevel és jelszóval belépve tudja módosítani az adatait ingyenesen X napig próbaként … túljogászkodták.”
- „két hónap csak kéne rá” (az indexelés és a látható eredmény miatt) · „az első belépéskor … határozza meg az aldomain nevét,
  jelszó módosítással együtt” · „adjunk neki javaslatot, ami a Google indexáláshoz kedvező, és … egy rövid infót”.

### Döntés
1. **A levélben** (a tulaj levele, `ownerLetter`): az ár után a tulaj mondata — „Amennyiben az Ön szállása, ezzel a
   felhasználónévvel és jelszóval belépve {n} napig ingyenesen módosíthatja az adatait próbaként:” —, alatta felhasználónév,
   ideiglenes jelszó, belépés (`https://citoviso.com/login`). Sima szövegben és HTML-ben ugyanaz (§I). Le nem fordított
   nyelven a blokk kimarad (a levél nem akad meg), a terv lapja akkor a régi próba-belépőt kínálja.
2. **Felhasználónév = `lead.preview_label`** (egyedi, a terv-link aldomainje is). **Ideiglenes jelszó = szó-szó-NNNN,
   SZÁRMAZTATVA** a prospect titkos kódjából (HMAC a session-titokkal) — nem tároljuk, nincs új oszlop. Csak addig érvényes,
   amíg a próba kínálva van (`trialDaysOnOffer`): az első belépés elindítja a próbát, onnan halott.
3. **Első belépés** (`/login` → `/login/elso/<jegy>`, aláírt, 60 perc): EGY képernyő — az oldal címe (javaslat: szállásnév +
   település, ha szabad; alatta a Google-infó), név, telefon (ahol az ország SMS-t kap, kötelező), SAJÁT jelszó kétszer,
   mintaadat-figyelmeztetés, EGY pipa (felelősség-mondat + a meglévő `TRIAL_CLICKWRAP_V1`), „Indítsa el”. Ekkor indul a
   próba (`startTrial`, a választott címen, a saját jelszóval, jelszó-link levél és SMS nélkül), az oldal élő, a Google-beküldő
   tick (ADR-0415) felveszi; a tulaj belépve az `/admin?elso=1`-re ér. A pecsét (`terms_text`) a felelősség-mondatot is tartalmazza.
4. **Utána** a belépés e-mail címmel (vagy a címmel) + saját jelszóval (`authenticate` e-mail ága).
5. **Próba hossza:** `country.trial_days` (0186, alap 60 = 2 hónap, 1–90), a „Kiküldés” fül 9. kártyája; a /pricing globális
   száma csak tartalék. A futó próbák vége nem változik.
6. **A terv lapja:** e-mail címmel bíró, próbára jogosult leadnél a szalagsáv „Ez az Ön szállásának terve, mintaadatokkal. A
   levélben kapott felhasználónévvel és jelszóval belépve {n} napig ingyenesen módosíthatja az adatait próbaként. [Belépés]”,
   és minden próba-belépő a `/login?u=<címke>`-re visz (az egy-kattintásos próbalap helyett).
7. **„Elfelejtett jelszó?”** fiók nélküli leadnek: a belépőt újraküldjük — CSAK a hideg levél címére (régi, belépő nélküli
   levélt kapóknak is ez az út).

### Elvetett
- Jelszó nélküli kódos link mint belépő (tulaj: nem védettebb, csak bonyolultabb; nem tudja lezárni).
- Az ideiglenes jelszó tárolása új oszlopban (a származtatás ugyanazt adja tárolás nélkül).
- Új jogi szöveg a jogi csomagba (minden nem-magyar csomagot hiányossá tenne, a piaci kapu bezárná a próbát).

### Nyitott
- Az ÁSZF szövegébe a felelősség-pont (1.6) — a pecsét addig a pipa mondatát őrzi.
