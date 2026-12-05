# 2026-12-05 — Adatbázis → „hol van szállás” kereső: mérés és fizetési modell (gondolkodás, nem döntés)

**Session:** `citf00c2c98` · **Brief:** `~/rc-briefs/adatb-zis-20261204-074628.md` · **Kód:** nem változott · **Élesen:** semmi

## Kiváltó
A tulaj felvetése: a magyar szállás-adatbázisunk talán jobb, mint a portáloké; lehetne-e belőle kereső, ami a szállásadókat hozzánk csatornázza, és mi lenne az üzleti modell.

## Mért tények (2026-12-04, éles DB, csak olvasás)
- Lead: 35 317 HU, 25 040 HR (`lead` + LEAD_COUNTRY_SQL).
- HU-mezők: saját honlap 20 782 (59%), telefon 22 770 (64%), e-mail 15 023 (43%), 23 214 különböző cím.
- KSH 2025. június: 32 737 szálláshely fogadott vendéget (2 924 kereskedelmi, 29 813 magán/egyéb), forrás: infostart 2025-07-29, KSH-adat.
- Következtetés: a HU-adatbázis nagyságrendileg a teljes aktív magánszállás-állomány, hotelek nélkül.

## Tulaj-pontosítás
Nem a Bookinggal akar versenyezni, hanem kereshetővé tenni, hol van egyáltalán szállás. A kérdése: ha mindent megosztunk a keresőben, mi ösztönzi a szállást előfizetésre.

## Javasolt modell (tulaj-döntés még nincs)
- Ingyen minden szállásnál: név, település, típus, link a Google-kártyára, a lista alján. Telefonszám, érdeklődés-gomb, portálfotó nem.
- Előfizetéssel: fotók, leírás, szobák, elérhetőség, ár, kiemelt kártya, „Foglalok” a saját oldalra, jutalék nélkül.
- A kereső forgalmi száma (településenkénti keresés, a sor megnézése) a hideg levél és az „igényeld” lap érve; a tenantnak havi riport.
- A megjelenés a szabványos előfizetés része, nem külön modul.

## Nyitott
- Az irányra igen/nem a tulajtól. Igen esetén: település-lap + kétféle kártya terve a §2b terv-kapun.

## Módosított fájlok
- `MEMORY.md` (Tények és döntések: két tétel; Nyitott kérdések: egy tétel; frissítés-sor)
- `_planning/memory/2026-12-05_adatbazis-kereso-irany.md` (ez)
