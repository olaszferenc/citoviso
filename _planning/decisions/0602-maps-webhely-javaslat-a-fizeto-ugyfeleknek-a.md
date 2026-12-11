## ADR-0602 — Maps webhely-javaslat a fizető ügyfeleknek: a robot a Térkép-adatlap „Webhely” mezőjébe a saját oldalukat javasolja

**Dátum:** 2026-12-11 · **Döntött:** a tulaj („igen! mehet!”, fiók: „a” = citoviso.sc1@gmail.com) · **Kód:** `cit80a790bc` · **Kapcsolódik:** ADR-0563 (Google-helyezés heti mérése — a „Nem automatizálható” pontját szűkíti), ADR-0518 (Maps-galéria, bejelentkezett profil), ADR-0107 (GBP külön modul — érintetlen)

### Eset
A „{szállásnév} {település}” keresésnél a Google a szálláshoz tartozó weboldalt a Térkép-adatlap „Webhely” mezőjéből tudja meg. Mérve 2026-12-10: a 8 beküldött szállásból csak a saját domaines Duna Vibe House van az első 10 organikus találatban (3.), és az ő adatlapján a dunavibehouse.hu áll. A tulaj (2026-12-10): a Mapsen nem csak a tulajdonos, hanem bárki javasolhat weboldalt, és ezt egy robot meg tudja csinálni.

### Döntés
- **Kit érint:** élő oldal + aktív (vagy `past_due`) előfizetés; teszt-ügyfél, lemondott, befagyasztott nem. **Próbás SOHA** (tulaj 2026-12-11: „próbásnál nem, mert nem választott még saját domaint! az benne van az árban!”).
- **Mit javasol:** az élő saját domaint, különben a `<slug>.citoviso.com`-ot.
- **Mikor:** ha az adatlap „Webhely” mezője üres, vagy portálra / foglalási gyűjtőre mutat (`isPortalHost`). **Klón-oldal is** (tulaj 2026-12-11: „szerintem cserélje”): a szállás nevéből gyártott cím IDEGEN országvégződésen (`feher-rozsa-apartman.com.es` egy magyar szállásnál, `isCloneHost`); a saját ország ccTLD-je és az általános végződések (.com, .eu, .net …) soha nem klón. Ha már a mi oldalunk áll ott → kész. **A tulaj MÁSIK saját oldalát soha nem írja felül** (`own-site`), az a tulaj döntése.
- **Csak biztos egyezésnél:** a Maps-kártya neve ≥ 0,6 szó-egyezés ÉS a település a címében; különben `no-card`, nem találgat.
- **Újranézés:** javaslat után 7 nap; ha a Google nem vette át, még egyszer javasol, a 2. után feladja (`rejected`). Rendben lévő adatlap 30 naponta.
- **Fiók és hely:** a citoviso.sc1@gmail.com (a Maps-galéria három fiókjának egyike), a galéria sc1-profiljával, a dev gépen, a galéria zárja alatt (egy böngésző egyszerre). A citoviso@gmail.com (galéria fő fiók) NEM, hogy egy esetleges tiltás ne állítsa le a képgyűjtést; a privát fiók sem (a javaslat a fiók nyilvános profiljához kötődik).
- **Fék:** napi legfeljebb 5 javaslat; kihívás/captcha → az sc1 galéria-STOP-ja (12 óra, duplázódó), amit a galéria is tisztel; a megnyitott adatlap a sc1 órás plafonjába számít.
- **Élesre nem ír:** az ügyfél-listát az élesből csak-olvasó tranzakcióval olvassa (`ssh citoprod`), az állapota a dev gépen él (`~/.cache/maps-website-state/ledger.json`, képernyőképek a `shots/` alatt).

### Ami nem változik
A GBP-tulajdonosi hozzáférés (ADR-0107) továbbra is külön modul; ez a javaslat nem tulajdonosi módosítás, a Google bírálja el.

### Nyitott
- Mennyit fogad el a Google egy friss fiók javaslataiból — az első javaslatok után a `ledger.json` `suggested` → `ok` aránya mutatja.
- Az üres „Webhely” mezős adatlap javaslat-ablakát még nem láttuk (2026-12-11-én az egyetlen ügyfél adatlapja már rendben volt); a szkript az „Add website” sort keresi, és ha nem találja, `error`-t ír képernyőképpel, nem küld semmit.
- A Google a beküldés UTÁNI visszaigazolását sem láttuk még (a Submit-ig végigpróbálva a próbás Fehér Rózsán, `--probe`, megnyomás nélkül); ha nem jön „thank / pending / under review” szöveg, `error` + képernyőkép.

### Mérve 2026-12-11 (a felület)
- A kártya neve angol felületen fordított lehet („Fehér Rózsa Apartman” → „White Rose Apartment”) → az egyezés a település + (név VAGY pontos utcacím, házszámmal) alapján.
- A „Suggest an edit” ablakban a webhely-sor gombjának aria-label-je a teljes URL (a látható szöveg csonkolt).
- A szerkesztő-keretben (`/local/place/rap/editv2`) a webhely-mező egyszer `aria-label="Add website"`, máskor csak `<label>Website</label>` → a mezőt a címkéje vagy a jelenlegi értéke azonosítja; az oldalon egy rejtett „closed or not here” keret is él.

### Ellenőrzés
`npx tsx scripts/maps-website-suggest.mts --self-test` (a tiszta szabályok); `--look` = olvasás javaslat nélkül; időzítő: `deploy/systemd/citoviso-maps-website.timer` (dev).
