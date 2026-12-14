# 2026-12-14 — GR honlap nélküli szállás e-mail-forrása: felmérés, nincs nyilvános jegyzék (SUB cit36c7da0a)

**Brief:** `~/rc-briefs/gr-inditas/B-gorog-email-forras.md` (koordinátor: „CIT ➕ Új ország (EUR)”, rc-65c551bb).

## Elvégezve
- Forrás-felmérés a honlap nélküli görög szállások e-mail-címéhez. Részletek: `~/rc-briefs/gr-inditas/B-out/forras-felmeres.md`.
- Kód nem készült: forrás híján a kontakt-<forrás> futás, a vak mérés és a registry-sor nem indult.

## Mérések (2026-12-13)
| forrás | eredmény |
|---|---|
| xo.gr, vrisko.gr | 403 (Cloudflare / Akamai) a dev és az éles IP-ről is, headless böngészővel is |
| gtp.gr | az e-mail egy „reveal” gomb és bot-ellenőrzés mögött; az ÁSZF tiltja a tömeges másolást; a mintanevekre 0/4 találat |
| ΞΕΕ (grhotels), ΜΗΤΕ (EOT), AADE ΑΜΑ | nincs nyilvános kereső e-maillel |
| greeka, nikana, grckainfo, onparnassos, greecetravel, e-ktel, visitgreece | tulaj-e-mail 0 |
| webes keresés „név + település + email” (működő keresővel) | 0/8 honlap nélküli mintaszállás |
- A 12-13-i országmérés „0/43”-a részben műtermék: a GR email-google futás a 3. leadnél leállt, mert minden kereső blokkolt. A 0/8 szerint a cím valóban nincs fent: ezek a szállások Bookingon, Airbnb-n és telefonon érhetők el.

## Döntés (Ferenc, 2026-12-14, a koordinátoron át)
Viber/WhatsApp nincs. A délelőtti „GR csak honlapos” VISSZAVONVA: a honlap nélküli GR szállásokat is e-mailen kell elérni; a feladat folytatódik (bármilyen ingyenes, nyilvános út, vak mérés ≥20 szálláson).

## Módosított fájlok
- `MEMORY.md` (Tények és döntések: egy sor)
- `_planning/memory/2026-12-14_gr-honlap-nelkuli-email-forras.md` (új)
