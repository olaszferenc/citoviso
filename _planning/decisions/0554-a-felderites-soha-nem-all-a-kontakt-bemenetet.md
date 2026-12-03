## ADR-0554 — A felderítés soha nem áll: a Kontakt bemenetét tölti, nincs darabszám-cél

**Dátum:** 2026-12-03 · **Döntött:** a tulaj (a koordinátoron, cit96bd8170 át, 16:3x) · **Gazda:** a futószalag 1. állomása (cit09f1d8f0)

### Mi volt a baj
- A tulaj szavai: „nem az a cél, hogy 200 új magyar meg horvát szállás, hanem ami a csövön kifér. A felderítőnek tudtommal más dolga nincsen. Miért állunk meg egyáltalán? Miért nem megy a Horvátország gőzerővel?”
- A 16:0x-es mérés szerint 24 óra alatt HR 3953, HU 105 új lead jött. A HU Maps-terület mind a 20 megyében bejárva, a pótlólagos keresőszavak hozama csempénként 0–2 lead.
- Mérve 12-02 20:45 és 12-03 14:33 között: a HU sáv tízszer állt két munka között, alkalmanként 2–28 percig, összesen ~3 órát. Az ok: az `osszes.sh` egy keresőszó-kör végén kilépett, és az `orzo.sh` (cron */30) csak a következő félórás körben indította újra.
- A HR sáv ma nem állt (a HR-13 12-01 21:16 óta megy), de egy böngészővel fut, és részenként ~65–80 perc alatt 1–3 csempét jár be (a kártyanyitás a szűk keresztmetszet, ~13 mp/kártya).

### Döntés (doktrína)
1. **A felderítés SOHA nem áll meg, és nincs darabszám-cél.** Országonként addig tölt, amíg a Kontakt-állomás bemenete tele van.
   - Mérce: a Kontakt várakozó sora országonként legalább 2 napi feldolgozásnak feleljen meg.
   - Ha a sor ez alá megy, a felderítés gyorsít.
2. **Egy terület vége nem állás.** Azonnal jön a következő terület vagy forrás. A kifogyott keresőszó vagy terület helyére új keresőszó vagy forrás jön, nem várakozás.
3. **HR teljes gőzzel, HU minden ingyenes forrással.** Fizetős forrás nem.
4. **Jelentés** (08:00 / 20:00 futószalag-jelentés): országonként az új lead/óra, a Kontakt bemeneti sora (darab és napban), és minden állás oka percre pontosan, ha volt.

### Megvalósítás
- **Folytonos sáv** (`~/rc-briefs/uj-lanc/felderito/osszes.sh`, `again()`, élesítve 2026-12-03 16:27):
  - Amikor egy sáv befejez egy munkát (terület, új keresőszó, sűrítés vagy újrajárás), nem lép ki, hanem azonnal újraindítja magát (`exec`). A zárját az új példány veszi át.
  - Napló: `<CC>: következő munka azonnal (folytonos sáv, N. lánc-lépés)`.
  - Ha egy terület nem kapott `ELESITVE` jelet (hiba vagy tesztkorlát), nincs újraindítás, mert az pörgésbe vinne. Ilyenkor marad az őr félórás köre.
  - Plafon: `OSSZES_AGAIN_MAX`, alapból 500 lánc-lépés. Utána az őr indít új láncot.
  - Az `orzo.sh` változatlan: a leállt sávot továbbra is ő indítja újra.
- **Kontakt-mérce:** a várakozó sor = az ország `contact_checked_at IS NULL` leadjei, a feldolgozás = az elmúlt 24 óra `contact_checked_at` bélyegei.
  - Mérve 12-03 16:2x: HR 12 827 vár, 603/nap, ez ~21 nap. HU 14 020 vár, 685/nap, ez ~20 nap.
  - Mindkét ország bőven a 2 napos küszöb fölött van. A teljes áteresztést ma a Kontakt-állomás korlátozza, nem a felderítés.
- **Új HU források** (OSM, Balaton-kelet, a települések szálláslistái, szálláskategóriák kisebb rácson): a 2. pont szerint következnek, ha a Maps-keresőszavak kifogynak. Ugyanazon az `elesit.py`-úton írnak, a meglévő dedup-pal.
