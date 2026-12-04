## ADR-XXXX — A portálos levél a tulaj szó szerinti szövegével; a magyar garancia 6/3

**Dátum:** 2026-12-04 · **Döntött:** a tulaj (a szöveg betűre; „70-es évekbeli sales… bullshit” a 12-03-i „C” levélről), pontosítva a koordinátor `citbc5ac2c7` útján („egyetlen egy telementünk van… ne bonyolítsd túl”) · **Felülírja:** ADR-0559 1–5. pontját (a „C” bekezdés, a mért szám-mondat és a Google-lap feltétel) · **Épít rá:** ADR-0538 (portál-jelenlét), ADR-0560 (garancia), ADR-0462 (kísérlet-motor)

### Döntés
1. **A szöveg** (`experimentCopy.portalParagraphs` + `portalPriceSentence`), a tulaj levelének kinézetében (`ownerLetter`, a `portal` paraméterrel); csak a `{…}` helyén van kitöltés:
   „Tisztelt {szállásnév}! / Elkészítettem a szállása honlapját: teljesen működik, csak Ön látja, és telefonon is kipróbálhatja. / {link} / Tudta, hogy a vendégek többsége a Bookingon talál rá egy szállásra, aztán megkeresi a saját honlapját is? A Cornell Egyetem kutatása szerint a közvetlenül foglalók 75%-a előtte egy foglalóoldalon nézte meg a szállást ({cornell-link}). / Amit kínálunk: kész honlap + kiemelt Google-helyezés + online foglalás + összekötés a portálokkal. / Az elmúlt hónap ügyféladatai alapján: a „szállásnév + település” keresésre első hely a Google-ben, és 1 hónap alatt 8 közvetlen megkeresés, illetve foglalás. / Kell garancia? Ha {g} hónap alatt egyetlen vendég sem keresi meg a honlapján keresztül, a következő {f} hónapot mi álljuk. / Ha tetszik: havi {ár}-tól, saját honlapcímmel. / Ha nem Ön a gazda, írjon vissza egy „nem”-et, és nem keresem többet. / Üdvözlettel, {feladó}”
   A tárgy és a lábléc (leiratkozás, adatkezelés, azonosítás, a kedvezmény apró betűje) a mai; a kedvezmény-mondat (p3) nincs benne; az ár-doboz felirata „Ha tetszik:” + „saját honlapcímmel”.
2. **Az ügyfél-mondat FIX** (a koordinátor pontosítása): a „8” beégetett, nincs n<3 szabály és nincs helyezés-feltétel. A 12-03-i mért szám-mondat kódja (`latestClientFirstMonthGuests`) kivezetve.
3. **Garancia-mondat:** az ország `guarantee_months` / `guarantee_free_months` értékéből (a /garancia feltétel is ebből él); bármelyik 0 → a „Kell garancia?” két mondata kimarad. **HU: 6/3** (`migrations/0180`, csak a 0176-os 6/6 alapértéket írja át; a már rögzített `tenant_guarantee` sorok érintetlenek).
4. **Ki kapja — egy kapcsoló** (`app_setting portal_letter_target`, `scripts/portal-letter-target.mts portal|all`, deploy nélkül hat): `portal` (alap) = a nagy portálon (Booking, Szállás.hu, Airbnb) közepes vagy erősebb jellel talált lead (`onBigPortal`; a weak nem számít; Google-lap nem feltétel); `all` = mindenki. A célzott lead SORSOLÁS NÉLKÜL kapja (`assignVariants`: kényszerített `kereses`); a változat-címke és a kattintás-mérés marad. Mindenki más a mai levelet kapja, változatlanul.
5. **Fordítás:** mondatonként egy `T()`-literál; külföldi levél csak teljes fordítással kapja (a meglévő `inLang` szabály), addig a mai levelet. Feladó nélküli országban ugyanaz, mint ma (a levél nem áll össze, a lead tartva).

### Visszafordíthatóság
🔄 A kapcsoló `all` → `portal` azonnal; a `kereses` változat a Riport › Kísérletek alatt kikapcsolható (ekkor minden lead a mai levelet kapja).

### Ellenőrzés
`scripts/kereses-letter-check.mts`: célzás (erős / közepes / biztos / keresés-találat → igen; weak, portál nélkül → mai levél; `all` → mindenki), a pontos szöveg betűre (6/3 és garancia nélkül), pénzjeles ár, nincs p3, a lábléc a mai, §C PASS, §I (minden bekezdés a HTML-ben), bekötés. `scripts/rank-check-check.mts` ⑦: a portálos levél nem kap partner-bizonyítékot.
