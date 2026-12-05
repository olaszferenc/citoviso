## ADR-XXXX — Vak minőség-benchmark: a tulaj lapjára csak a minőségügyes kolléga ítéletével bíró ajánlat kerül, a tulaj · QA · gép döntése kategóriánként összemérve

- **Dátum:** 2026-12-05
- **Státusz:** elfogadva (tulaj 12-05: „Igen, egyetértek, mehet! Valahol látni szeretném az eredményeket!”; koordinátor `cit96bd8170`, brief `minoseg-benchmark-20261205.md`; SUB `cit1f129066`; a kategória-bővítés és az operátor-fiók módja: koordinátor 12-05)
- **Felülírja részben:** ADR-0495 ①: a kolléga ítélete a kapcsoló bekapcsolása után ISMÉT feltétele a tulaj lapjának, de nem kapuként (a Hibás ítélet nem tart semmit), hanem mérési pontként
- **Érinti:** `migrations/0182_qa_verdict.sql`, `migrations/0183_qa_operators.sql` (új), `src/db/schema.ts`, `src/outreach/qaVerdict.ts` (új), `src/console/qaQueue.ts` (új), `src/console/approvalQueue.ts`, `src/console/server.ts`, `src/outreach/fixMark.ts` + `src/console/fixMarkViews.ts` (3 új okkód), `kb/entries/console-approval/entry.hu.md`, `src/i18n/catalog*.json`, `scripts/qa-verdict-check.mts` (új)

### A jelzés
A tulaj (12-05): „Egy minőségügyi szakértő kolléga emberi szemmel nézze meg a jóváhagyandó megkereséseket, és hasonlítsuk össze azzal, hogy én mit csinálok vele. … Csak azok jöhetnek hozzám, amelyeket így már megmértünk. … legyen egy összehasonlító, kvázi benchmarkunk arról, hogy az én értékminőségi ítéletem mennyire egyezik a leírt szabályokkal. Hol lehetnek az esetleges lyukak? Ha ezt a két döntési mechanizmust közelíteni tudjuk egymáshoz, akkor … tényleg mehet tömegével.”

### Döntés
1. **Három döntés ugyanarról a tételről:** a tulajé (Mehet / Nem mehet ki / Hibás + okok, a meglévő úton), a minőségügyes kollégáé (Mehet / Hibás + okok, új `qa_verdict` tábla), és a gépé (a kapuk: ami a tulaj lapjáig eljut, azt a gép átengedte; ha később egy új szabály visszaveszi, a gép utólag fogta).
2. **VAK:** a kolléga a tulaj előtt ítél, a sorában csak döntetlen lead van; a tulaj lapján a kolléga ítélete NEM látszik.
3. **Egy kategórialista, mindkét embernek:** a tulaj „Hibás” paneljének részei és okkódjai (`fixMark.ts FIX_PARTS`), ugyanazzal a `checkFixMark` ellenőrzéssel. A kolléga gyakori jelzéseiből három új okkód került a közös listára (koordinátor 12-05): `hero.contrast` (olvashatatlan cím a képen), `rooms.bookable` (helyiség foglalható, vagy téves „csak egyben kiadó”), `contact.missing` (nincs elérhetőség a lapon). Ezek a tulaj paneljén is megjelennek.
4. **Az ítélet a két terv-FÁJLHOZ kötődik** (mtime, mint a tulaj jóváhagyása és a render-kapu gyorsítótára): újrarender vagy kicserélt második terv után elévül, és a lead visszakerül a kolléga sorába.
5. **A Hibás ítélet nem tart semmit,** és nem megy a javítóhoz: a tulaj ugyanúgy megkapja a tételt, mert a mérés mindkét ítéletet ugyanarról a tételről kéri. Az eltérésből új gépi szabály vagy QA-kalibráció lesz (napi riport).
6. **Kapcsoló, nem azonnali váltás:** `app_setting.qa_gate_since` = egy időpont. Az ennél később a láncba érkezett (`outreach_dispatch.queued_at`) lead csak friss ítélettel kerül a tulaj lapjára, a korábbiak a régi úton fogynak el, így a lap nem ürül ki egyik pillanatról a másikra. Üres = KI (alapállapot); egy régi időpont = minden lead. Állítása a konzolon: `POST /qa-itelet/kapcsolo since=now|off|<ISO idő>` (operátor; a `qa` szerepű fiók nem állíthatja: az ítélő nem dönti el, mit lát a tulaj).
7. **A kolléga a konzol rendes végpontján ítél, operátor-fiókkal,** soha nem közvetlen DB-írással:
   - `GET /qa-itelet/sor.json?n=10`: a következő leadek ennek az ítélőnek, 30 percre lefoglalva, így két ítélő nem kapja ugyanazt (lead, név, település, ország, címzett, a két terv id-je, útvonala és konzol-URL-je);
   - `GET /qa-itelet/okok.json`: a részek és okkódok;
   - `POST /qa-itelet`: `lead`, `plan1`, `plan2`, `verdict=go|fix`, `w`, `cat`…, `r.<rész>`…, `n.<rész>`, `i.<rész>`…, `free`. Ugyanazok a mezők, mint a tulaj Hibás-űrlapján. Ha a lead már nem vár, vagy a tervpár közben megváltozott, a válasz 409, és a kolléga újra lekéri a sort.
8. **Operátor-fiókok kóddal, nem kézzel** (koordinátor 12-05: „kézzel élesbe nem írunk”): a `0183` migráció hozza létre a `qa1`, `qa2` és `qa3` fiókot (`role = 'qa'`). Gépi jelszó (24 véletlen bájt), a repóban csak a scrypt-hash él; a jelszó a dev gépen: `~/.config/citoviso/qa1|qa2|qa3-prod-operator.txt`. Csere: `scripts/operator-user.ts`.
9. **Szűk keresztmetszet:** a tulaj napi 116–196 leadet hagy jóvá, és 26–60-at jelöl Hibásnak (élesi mérés, 12-01..05), vagyis a QA-nak napi ~250 tétel kell. Egy kolléga ma óránként 6–12-t bír, ezért három ítélő dolgozik (a koordinátor indítja; a sor akárhány ítélőt kezel). A kapcsoló csak akkor kapcsol be, ha a QA-sor bírja.
10. **Riport-oldal (konzol):** egyezés % összesen és kategóriánként, tulaj × QA × gép mátrix, eltérés-lista, napi trend. Új felület, ezért CLAUDE.md §2b: mock → tulaj-jóváhagyás → kód (külön lépés).
11. **Átállás mintavételes jóváhagyásra** (pl. gép ≈ tulaj ≥95% néhány száz elemen): a TULAJ döntése, ez az ADR nem dönt róla.

### Adat
`qa_verdict`: `lead_id`, `artifact_id` / `alt_artifact_id` (a két terv, ahogy a tulaj lapja mutatná), `main_mtime` / `alt_mtime` (a frissesség kulcsa), `verdict` (go · fix), `seen_in`, `categories` (FixMarkCategory[], a tulaj fix_mark-jával azonos alak), `free_text`, `judged_by` (az operátor felhasználóneve), `created_at`. Egy leadre több ítélet is lehet (újrarender után újra); mindig a legutolsó, friss ítélet számít.
