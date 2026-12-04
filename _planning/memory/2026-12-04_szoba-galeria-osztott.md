# 2026-12-04 — Egység-ablak galéria: „A · Osztott” (a kép nem vágott)

**Kiváltó:** a tulaj a Lucia (Biograd) lapon: a szobák/apartmanok felugró galériájában „nem látni semmit a képből” — a kép ~230 px magas, teljes szélességű csík volt (`.cit-rd__stage` max-height 230/250px, object-fit: cover).

**Terv-kör:** 3 változat egy fájlban (A osztott · B kép először · C mozaik). A tulaj: **A**.

**Megvalósítás:**
- `assets/runtime/cit-runtime.js` (`ensureRoomPopover`): a képek scroll-snap sávban (`.cit-rd__track` / `.cit-rd__ph`), elmosott háttér-másolat + contain kép; pöttysor; nagyítás-gomb (`tr("Nagyítás")`, a HR csomagban megvan); a számláló a görgetésből olvas.
- `assets/runtime/cit-modules.css`: mobilon az egész lap görget, 4:3 kép (max 72vh — fekvő telefon), nyíl/indexkép nincs; ≥ 900 px konténeren grid: kép bal 62% teljes magasságban + indexkép-sáv, adatok jobb saját görgetéssel, Foglalás alattuk.
- `scripts/room-details-check.mts`: új leletek (`a-kep-vagott`, `a-kep-szinpad-csik`, `nincs-pottysor`, `nem-huzhato-a-kepsav`, `lepteto-nyil-mobilon`), új visszarontás („a kép újra vágott csík”); mobilon a felszereltségből ≥ 2 tétel a hajtás fölött (a régi 6 a kép rovására ment).
- Kontraktus: `assets/design-refs/tenant-site/szoba-galeria/` (README + jóváhagyott terv); a `rooms-card/README.md` galéria-pontja felülírva-jelölve.

**Mérés:** room-details-check 42/42 zöld (21 sablon × 2 szélesség); guest-mobile-check 0 HIBA (parallax, arch-frames, 3 nézőablak).

**Élesen:** nincs (élesítés külön).
