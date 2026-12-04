# „Hibás” jelölés — előbb a rész, aztán az ok (jóváhagyott terv)

**Jóváhagyta:** a tulaj, 2026-12-03 11:58 körül („jóváhagyom a tervet”), a koordinátoron át.
**Fájl:** `hibas-reszek.html` — működő mock (mobil 390px / asztali váltó, „Mostani” változat összevetésre),
valós minta-adattal (Apartmani Tonković, Imotski). A megvalósítás: `src/console/fixMarkViews.ts` (panel) és
`src/outreach/fixMark.ts` (`FIX_PARTS`, a tárolás és a javító-csomag).

Ez a terv **kontraktus**: a lenti viselkedést köti, nem stílus-javaslat.

## Mit köt

1. **Sorrend:** „Hol látod?” (1. terv · 2. terv · Mindkét terv · Levél, alapból a nézett fül) → **„Melyik részen?”**
   (hat csempe, több is választható) → minden kijelölt rész alatt a rész doboza: a rész rövid okai (több is), a
   kép- vagy cím-kijelölés, ahol van, és egy sor szöveg.
2. **A részek és okaik szó szerint** (a gombfeliratok a súgóban — `kb/entries/console-approval` — is így állnak):
   lásd a táblát. Sablonra vagy színvilágra érthető szó („Megjelenés”, „stílus”) a panelen nem lehet: 12-03-án egy
   „Megjelenés” jelölés a képet jelentette, és a sablon felé ment el.
3. **Gépi kód:** minden ok egy `<rész>.<ok>` kódot küld (`r.<rész>` mező). A javító-út a kódot olvassa, nem a
   feliratot; a `fix-marks.mts pending --json` kódot (`reasons`) és állomást (`routes`) ad ki.
4. **Kép-kijelölés:** a „Főkép”-nél a terv nyitóképe alapból megjelölve (egy koppintás leveszi), a „Többi kép”-nél a
   terv többi képe; a megjelölt kép URL-je a jelöléssel együtt tárolódik. Ha a tulaj a főkép pipáját leveszi (a kép
   jó, a hiba máshol van), semmi nem tiltódik. **A „Főkép”-ként megjelölt kép ennél a
   leadnél többé nem nyithat** (render-kapu bukás → a lánc a következő jelöltet veszi, a mércén át) — kivéve, ha a
   jelölés CSAK „rossz kivágás”: akkor a kép marad, a kivágás változik.
5. **„→” sor:** a kiválasztott ok alatt halványan látszik, melyik állomáshoz és milyen szabályhoz megy (a tábla
   harmadik oszlopa).
6. **Ellenőrzés (a szerver ugyanezt nézi):** rész nélkül: „Válaszd ki, melyik részen van a hiba.”; egy kijelölt rész
   ok és szöveg nélkül: „<Rész>: válassz okot, vagy írj egy sort.”; „Egyéb” szöveg nélkül: „Egyéb: írd le röviden,
   mi a hiba.”. A hibás rész doboza piros keretet kap; ok vagy szöveg után azonnal leveszi.
7. **Bezárás:** „Mégse” vagy Esc, semmit nem ment. Küldés után a 8 mp-es „Visszavonás” sáv változatlan.
8. **„Javítva”** csak mért javítás után (a jelölt főkép helyett más nyit, és átmegy a mércén; kivágásnál a kivágás
   változott és átmegy).
9. **Mobil:** a csempék 2 oszlopban, a dobozok egymás alatt; asztalin 6 csempe egy sorban, a dobozok két oszlopban.

## Rész → ok → állomás · szabálytípus

| Rész | Rövid ok (felirat) | Kód | Állomás · szabálytípus |
|---|---|---|---|
| Főkép | nem ez a hely | `hero.region` | Hős-állomás · tájegység / régió-szabály |
| | gagyi, csúnya kép | `hero.appeal` | Hős-állomás · vonzerő-mérce |
| | sötét, szürke, üres | `hero.dark` | Render-kapu · betöltés- és fényerő-mérce |
| | rossz kivágás | `hero.crop` | Hős-állomás · telefonos kivágás-szabály |
| | felirat, tábla vagy ember a képen | `hero.text_person` | Kép-szűrő · felirat- és személy-felismerés |
| | elmosódik a mozgástól | `hero.motion` | Render-kapu · mozgás-elmosódás mérce (a térhatású borító szétcsúszik-e) — 12-04 kiegészítés |
| Többi kép | más szállásé | `photos.foreign` | Kép-állomás · forrás-egyezés |
| | nem ide való (étel, logó, térkép, hirdetés) | `photos.offtype` | Kép-szűrő · képfajta-szabály |
| | csúnya, gagyi, régimódi kép | `photos.ugly` | Kép-szűrő · vonzerő-mérce (galéria, sáv) |
| | felirat, vízjel a képen | `photos.watermark` | Kép-szűrő · felirat- és vízjel-felismerés |
| | ugyanaz a kép többször | `photos.repeat` | Render-kapu · ismétlés-szabály |
| Szállás / szobák | üres vagy félkész („minta”) | `rooms.empty` | Terv-állomás · szakasz-töltés szabály |
| | rossz szoba-adat (férőhely, ár, szobaszám) | `rooms.data` | Adat-állomás · forrás-szabály |
| | rossz szobakép | `rooms.photo` | Kép-szűrő · szoba-kép szabály |
| Szöveg | kitalált tény | `text.invented` | Szöveg-állomás · tényhűség-kapu |
| | túlzó állítás | `text.overclaim` | Szöveg-állomás · tényhűség-kapu |
| | rossz nyelv vagy ország | `text.lang` | Szöveg-állomás · ország- és nyelv-szabály (Bábel) |
| | hibás név, cím, telefon | `text.lead_data` | Adat-állomás · lead-adat szabály |
| | helyesírás, nyelvtan | `text.spelling` | Szöveg-állomás · nyelvi kapu |
| Címzett / e-mail | nem a szállás címe | `contact.not_own` | Kontakt-állomás · pozitív bizonyíték szabály |
| | portál vagy hivatali cím | `contact.portal` | Kontakt-állomás · forrás-kizárás |
| | elírt cím | `contact.typo` | Kontakt-állomás · cím-ellenőrzés |
| | nem ez a szállás (rossz lead) | `contact.wrong_lead` | Egyezés-kapu · lead–szállás azonosság; ha nem szállás: kizárás |
| Egyéb | (egy sor szöveg, kötelező) | `other` | Javító · kézi besorolás a szöveg alapján |

A 12-03 előtti jelölések (kilenc kategória) a régi feliratukkal látszanak a „Javítás alatt” listában; kódjuk nincs.
