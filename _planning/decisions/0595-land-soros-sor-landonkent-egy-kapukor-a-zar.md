## ADR-0595 — Land: soros sor, landonként egy kapukör (a zár előtti előkör kivezetve) (2026-12-08)

- **Státusz:** elfogadva (tulaj, 2026-12-08: „ok nézzük”)
- **Érinti:** `scripts/land.sh`, `scripts/land-lock.sh` (a `land_pregate_valid` kikerült), `scripts/land-lock-check.mts` (③ új alak, ⑥ új visszarontások, ⑩ kikerült); felülírja: ADR-0494 (optimista előkör)

### Mérés (2026-12-01 – 12-08, `cit-land-times.log`, 341 land)
- Az előkör (zár nélkül) 71,1 kapu-órát futott. A landok felénél (162/325) érvénytelen lett, mert közben mozdult a main, és ilyenkor a kapuk a zár alatt újrafutottak: további 38,5 óra.
- Egyszerre legfeljebb 15 land futtatott tsc-t és kapusort, ezért egymást is lassították. A land medián ideje 846 s volt.
- Visszajátszás ugyanazokkal az érkezési időkkel, 465 s-os kapukörrel (a mai, terhelt medián):
  - soros sor: ~44 kapu-óra (−60%), várakozás medián 8 / p90 16 / max 36 perc;
  - csoportos sor: 42 óra, de a bukott csoportban meg kellene keresni a hibás landot, és ezt nem éri meg.

### Döntés
1. A land zár nélkül csak fetchel, és megnézi, van-e mit landolni. A zár alatt fetchel újra, aztán rebase, tsc, kapusor, push és visszaellenőrzés jön, pontosan egyszer (push-elutasításnál újra, mint eddig).
2. Előkör, előkör-elfogadó predikátum és kapukihagyó kapcsoló nincs. Az őr (③ / ⑥) pirosat ad a zár elé tett, a zár alól kivett és a feltételhez kötött kapukörre.
3. A ledger sora marad; a `pregate=` mezőbe ezentúl `serial<kísérlet>` kerül.

### Miért nem lazít
Minden pusholt fán pontosan egyszer, a zár alatt futnak a kapuk, és pontosan arra a fára, amelyik feltolódik. A push-őr (ADR-0485) változatlan.

### Ára
A legsűrűbb órákban egy land hosszabban várhat a sorban (szimulálva legfeljebb ~36 perc). Az élesítés utáni napon a `cit-land-times.log`-ból újramérjük, mennyi lett a kapu-óra és a várakozás.
