## ADR-XXXX — Az ADR-0543 ② és ③ felfüggesztve; a kapu-újramérés az ítélet nélküli sorokkal kezd

**Dátum:** 2026-12-02 · **Szál:** `cit1d37b0be` · **Kérte:** a tulaj a koordinátoron (`cit96bd8170`) át

### ① A stock-tiltás felfüggesztve
A tulaj visszaszólt: a stock hőssel nem mindig van baj, sokat jóvá is hagyott, és azt kéri, ne ész nélkül hozzuk a
szabályokat. Ezért az ADR-0543 két szabálya kikerül:
- ② a tartalékkal együtt 4-nél kevesebb képes fajta nem ad alap hőst;
- ③ egy tájkép legfeljebb 4 várakozó tervet nyit (`stockHeroShare`).

Mindkettő a tulajjal átgondolandó szabályig áll. A koordinátor iránya ehhez: a stock akkor maradhat, ha illik a
település típusához és tájához, és nem ismétlődik túl sokszor. Addig új stock-szabály nem készül. Marad az ADR-0543 ①
(az erdős domb fajta kivezetve) és az ADR-0541 (a két ismétlődő falusi kép kivezetve).

Ismert következmény: a falusi és alföldi tartalék-tárban a kopár-szabály után egy használható kép maradt
(`landscape-plain-64102`), domb nélkül ezt kapja minden kép nélküli falusi lead. Ezt az átgondolandó szabály rendezi.

### ② Kapu-újramérés: az ítélet nélküli sorok előre
Élesen mérve (12-02, 18:20–18:38) a karbantartó körönként 12–19 ítéletet hozott 6 párhuzamossal. Egy ítélet ~42 mp
volt, és a kör a 8 magból ~1,5-öt használt (13,8 CPU-perc egy 9 perces körben, a szabad memória 19,7 GB).
- A dolgozók oldalsorrendben a már ítélt sorokat is bejárták, mielőtt a következő ítélet nélküli tervhez értek.
- Most egy olcsó előkör (csak az ítélet-olvasás, 16-osával) előre teszi azokat a sorokat, amelyeknek van ítélendő terve. A már ítéltek jegyzet-követése utánuk jön, ugyanabban a keretben (`toJudge` a naplóban).
- A párhuzamosság alapértéke magonként egy (2–8), a memória-padló továbbra is vág.
