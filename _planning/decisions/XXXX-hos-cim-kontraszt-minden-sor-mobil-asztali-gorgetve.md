## ADR-XXXX — A hős-cím minden sora a mögötte álló képrészhez mérve, mobilon és asztalin, görgetve is; bukáskor a gép lép

**Dátum:** 2026-12-06 · **Döntő:** koordinátor (QA-3, ismétlődő hiba: Réti Panzió, Békéscsaba dc0453d1 „KISÁLLATTAL IS” barnás-bézs a világos égen; Orgona Vendégház, Golop d8bc3e8d „SZAUNÁS PIHENÉS” halvány kékesszürke)

**Helyzet.** A render-kapu ⑮ szabálya (11-28) a cím kontrasztját csak a telefon első képernyőjén mérte, 0-s görgetésnél. Az asztali lap minden képet letiltott, így ott nem is mérhetett. A parallax sablon asztali hőse `background-attachment: fixed`: görgetéskor a cím a mozdulatlan fotón csúszik feljebb, és a kiemelt `<em>` sor (`color-mix(akcent 60%, #fff)`) az égre kerül. Mérve az éles fájlokon (az új méréssel): Réti kiemelt sor telefonon 3,96:1, **asztalin 1,43:1**; Orgona 2,91:1 és 2,2:1. A régi kapu mindkettőt átengedte.

**Döntés.**
1. **Minden címsor mérve** (`heroLinesContrast`, `src/outreach/mockRenderGate.ts`): a h1 saját szövege és minden `<em>` sora, valamint a sablon `hero.lead` sora. Akcentes az a sor, amelynek színe eltér a szülőjéétől. A mérési módszer a 11-28-as kalibrációé: a betűk átlátszók, az árnyék kikapcsolva, a hátteret a világosabb negyed (75. percentilis) adja, a küszöb WCAG 3:1 (`HERO_TITLE_MIN_CONTRAST`).
2. **A vágat szerint, mobilon ÉS asztalin, görgetve is:** a mérés 390×844-en és 1216×760-on fut, 0-s görgetésnél, a cím fölötti hely felénél és egészénél (`room = top − 120`, ha > 60 px). Az asztali lap a telefonos lap már letöltött képeit kapja (`bodies`), a térkép továbbra is tiltva. Soronként a legrosszabb arány számít (`mergeHeroLines`).
3. **Bukáskor a gép lép** (`fix` a leleten, `heroLineFix`): ha az akcentes sor fehérrel vagy sötét tintával átmenne, akkor **világos / sötét akcent** (`hero-accent-light` / `hero-accent-dark` → `heroAccentTone`). Egyébként **erősebb fedőréteg** (`hero-veil` → `siteData.heroVeil`, mind a 3 engedett sablonban: parallax, kapunyitás, névből növő). Ha ez sem elég, jön a lánc meglévő következő lépése: másik kép vagy másik vágat (chainSupply ⑤ képcsere / sablonváltás, a fedőréteg tervenként egyszer). A kiküldött terv frissítője (`withoutFailedPictures`) ugyanezt alkalmazza.
4. **A parallax fedőrétege csak asztali** (`min-width: 901px`), és ott a cím teljes útján legalább 60%-os (62/60/74/92%). Asztalin a hős rögzített, görgetéskor a cím a fotó felső negyedébe csúszik; egy ott 40%-os változatnál a fixture-kapu Lugas Apartman mintája bukott (2,13:1, 124 px-nél). Telefonon a fotó a címmel együtt gördül, ott nincs ez az ok, a fedőréteg pedig a telefonos nyitóképernyőt a „sötét / fakó nyitókép” szabály alá vitte (Lugas, Magdi). Ha telefonon egy sort akcent-váltás sem tesz olvashatóvá, a lánc következő foka jön: másik kép, másik sablon.
5. **Az általános szövegkontraszt-szabály (WCAG 4.5:1) a színátmenetet is képnek veszi** (a rögzített / sticky sávok kivételével, ott a szín mérése marad). Eddig átugrotta, és a kép nélküli hős sötét színátmenetén álló fehér címet a lap fehéréhez mérte. Ezért bukott élesen 777 tárolt terv „halvány szöveg … 1:1 / 1,13:1 (h1)” lelettel (Furó Vendégház, Fülöp; Vezér Birtok), pedig a cím jól olvasható. Ezek a tervek a „nincs nyitókép-fotó” ok miatt amúgy is bukottak; a hős címét a pixeles mérés (1.) ítéli meg. Levendula Vendégház (világos színátmenet) asztalin valóban halvány, 2,12:1 → fedőréteg.
6. **A tárolt terveken is fut:** `RENDER_GATE_VERSION` 27 → 28. A régi ítéletek érvényüket vesztik, az újrakapuzó sor újraméri őket.

**Mérés.** Gépi igazolás a Réti és Orgona eredeti fájlján (asztali, görgetve). Fehér akcenttel: 3,69 és 6,1. Csak fedőréteggel, színes akcenttel (az első, gyengébb fedőréteggel): 3,03 és 3,98.

**Vak minta** (§2c): 24 eddig nem látott kiküldött terv (parallax HU 8 / HR 5, kapunyitás HU 3 / HR 2, névből növő HU 3 / HR 3), emberi beavatkozás nélkül, a kiküldött terv frissítőjén át.
- A kapu az eredeti fájlokon 3 címet fogott meg: Petőfi Sétány 2,01, Joó House 2,1, Valentina Tisno 2,93.
- A létra közben 10 tervnél világos akcentet, 3-nál fedőréteget tett fel.
- Utána **0 cím-kontraszt lelet** maradt. 22 terv átment, 2 más okból bukik és nem megy ki: Villa Mária kevés képpel, Vezér Birtok üres sávval és nyitókép nélkül, ezek a koordinátor listájára kerülnek.
- Szemmel, asztalin 3 görgetési helyzetben és mobilon 2-ben nézve: **jó 22 / gyenge 0 / rossz 0**; a 2 bukott terv nem ment ki.

A render-fixture kapu (`scripts/mock-render-fixtures-check.mts`) a lánc létráját követi: előbb akcent-váltás, majd fedőréteg, legfeljebb két körben.

**Visszafordíthatóság:** 🔄 a `heroVeil` / `heroAccentTone` adatmező, a kapu-verzió visszaléptethető.

**Elvetett alternatíva:** a két terv kézi átszínezése (§2c tiltja); a cím fix sötét színe minden sablonon (a sötét képeken rontana).
