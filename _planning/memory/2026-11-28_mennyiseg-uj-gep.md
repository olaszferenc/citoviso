# 2026-11-28 — Mennyiség az új gépen (citoviso-2, 8 vCPU) + eszkalációs utánkövető elutasítóra

SUB `citf2359c67`, koordinátor `cit96bd8170-14`. Élesen csak olvasás (diagnosztika).

## Mérve (éles, 2026-11-28 19:00 UTC, új gép: load 1,7, RAM 21/24 GB szabad)
- Jóváhagyó lap: **380** kész ajánlat (HU 357, HR 23); kiküldési sor (tulaj-igen után): 20. A hétfő 8:00-ás 100-as HU-kerethez a lap elég — a szűk keresztmetszet a tulaj jóváhagyása (automata jóváhagyás tilos).
- A 877 e-mailes lánc-sorból: 380 kész (mindkét terv pass, approved) · 19 queued · **334 fotószabályon ragad: kevés saját képes településlap, a településkép választás-bélyeg nélküli** (régi egyszeri Wikipédia-keresés; 422 várakozó településlapon nincs pick) · 133 régi generátoros · néhány saját-kép/mock-kép eltérés.
- A frissítő és a kapu tétlen volt (0 aktuális, ítélet nélküli terv), a lánc-utánpótlás mégis „szünetel — a kapu sora 297”: a fék a fotószabályon bukott sorokat is számolta.
## Szabályok (landolva)
- `gateWorkBacklog` csak a valódi munkát számolja (frissítés vagy fotószabályon átmenő, ítélet nélküli aktuális terv).
- `TOWN_PICK_STALE_SQL` + `refreshMock`: az elavult településkép-választású lap frissül, a település mai készletéből (townHero.townPhotosForMock) új képet kap; készlet híján 24 óra múlva újra próbálja (`townRepickAt`). Scratch: 3/3 átment a fotószabályon (előtte soha), a kapun 1 pass, 2 szöveg-ismétlés.
- `escalationFollowup.leadRejected`: az utánkövető kihagyja az elutasítót (bármely prospect leiratkozása, vagy Poe „elutasító / nem érintett” minősítése a javaslat indoklásának első sorában); őr: escalation-config-check ⑨c.

## A nyitókép-cím kiemelt sora (minőségi kolléga 11-28 12:47: Horizont, Káma, Napfény)
A kapu a h1 `<em>` sorát a mögötte lévő képhez méri: a betűk egy pillanatra átlátszók, árnyék nélkül, a háttér világosabb negyede (75. percentilis), 3:1. Bukáskor a fehér és a sötét tartalék közül a jobban olvashatót írja elő (`fix`), az újrapróba azzal rendereli (`siteData.heroAccentTone` → Parallax `.t-em-light/.t-em-dark`). Kép- és sablonváltás nincs, bélyeg- és kapu-verzió-emelés sincs (csak új / újrarenderelt tervre). Mellékesen: a kapu a `color-mix()` színét („color(srgb …)”) nem olvasta, a kiemelést mérés nélkül engedte → `cssRgb`. Mérve: Horizont 2,36 · Napfény 2,80 bukik, fehérrel átmegy; Káma mobilon 4,07 (rendben); vak 24 új Parallax: 2 találat (Agria Retúr, Viola), szemmel mindkettő valódi, 0 téves.

## Beáramlás-mérés 21:31 UTC (élesen, olvasás)
Tulaj lapja 425 (HU 402, HR 23; 19:00-kor 380). Újraválasztott településlap 334, ebből 119 kapott v6 képet; a lapra még egyik sem ért, mert a kapu sorában állnak (798 sor „gépi kapura vár”). A kapu 8 percenként ~14 tervet ítél meg, párhuzamosság 2, ~68 mp/terv, és 19 GB szabad a 8 magon → a kapu az első blokkoló. Javítás: REGATE_CONCURRENCY_DEFAULT = a magok fele (8 magon 4), a memória-padló marad.

## Kísérlet-őr: a panasz-jel csak a ránk tett panasz (Production-koordinátor, 11-29)
A `COMPLAINT_PATTERN` (src/outreach/experiment.ts) a „panasz” tövet bárhol jelezte → a 11-26-i gyászos válasz („panaszaimmal terheltem”) téves riasztást adott. Új szabály: a ránk tett panasz (`panaszt` + szóhatár, „panasszal”, „bejelentést tesz”, spam, zaklat, feljelent, NAIH, adatvédelmi hatóság, jogi lépés). A saját panasz („panaszaim”, „panaszom”) és a „nem panaszkodhatunk” nem jelez. Postgres-regexként is fut, ezért nincs benne lookaround. Vak mérés az összes éles válaszon (93 db, 87 lead, 10-07 és 11-28 között): a régi szabály 1 riasztást adott (téves), az új 0-t; a rokon szavak („töröljék”, „leiratkozás”) a leiratkozás-ágé, valódi panasz nincs köztük.

## Egylépéses átnéző: a Minta-blokk nem TARTVA-ok (Production-koordinátor, 11-29 01:00)
Mérve (kor.log 11-28 00:00 és 11-29 00:40 között): 208 ítéletből TARTVA 131 lett, ennek döntő része Minta- vagy szolgáltatás-tétel miatt, ellentétben a tulaj 11-27-i „mock = terv, tölts” döntésével. Igazítva a ~/rc-briefs/egylepes-elo alatt (rules-v2.md, prompt2-v2.md, prompt2.md, rules.md, rules-v2-orszag.md; mentés: bak-20261129/):
- A Minta-tétel, az üres forrás-csomag és a betűs hős nem TARTVA-ok.
- TARTVA csak: törött lap, név/szállás-hiba, nem magánszállás, Minta-n kívüli HARD tény, tiltott sablon, orszag_hiba.
- A Minta-n kívüli adottság- és tájszó: fix.

Vak mérés 24 leaden (13 HU, 11 HR), régi → új szabállyal:
- MEHET 7 → 6
- MEHET+levétel 3 → 8
- levétel 7 → 2
- TARTVA 7 → 8

A Minta-ok eltűnt (HR „Što nudimo” standard tételek). A maradó TARTVA-okok: név, idegen településfotó, temető, utazási iroda.

Újrafuttatás: 1202 TARTVA-sorból az a 595, amelynek oka a megszűnt szabályra hivatkozik; 573 kikerült a lánc check-tried.txt-jéből, a cron újranézi őket.

Nyitott: a Parallax standard rácsán nincs „Minta” felirat; ez felület-változás lenne.

## Településkép: a nyitókép magát a települést mutassa (koordinátor, 11-29)
Jelzés: Tiszaújváros (alföldi város) nyitóképe Boldogkő vára és a Zempléni-hegység. Ok: a választó ③ régió-szintje a megye Wikidata-képét vette át, és ugyanez a kép 15 település nyitóképe lett. Élesen mérve 11-29-én: 30 tár nyitott régióképpel, egyikük 254 km-re (Vela Luka). A 72 „környék” nyitóképből 51 5–21 km-re készült (Győr Rábaszentmihálynál, Tihany Balatonszárszónál).

Szabály (`townCurated.townHeroRefusal`): nyitókép csak az lehet, ami a települést mutatja:
- a település saját képe (v4 település-határ szabály), vagy
- legfeljebb 5 km-re készült környékkép (`TOWN_HERO_LAND_MAX_KM`), vagy
- olyan fájl, amelynek a címe megnevezi a települést.

A régiókép nem öröklődik. A tulaj kézi tára (`townCurated.json`) kivétel.

Bekötve négy helyen:
- a választóba (`goodOf`: a bíró elé sem kerül);
- a tár olvasásába (`readTownPhotoSet` → `townHeroesOnly`: a távoli környékkép a galériába kerül, a régiókép kiesik; DB-írás nincs);
- a lánc újraosztásába (csak települést mutató kép léphet fel nyitóképnek);
- a render-kapuba (`subject` lelet, a régi „pass” elévül a `townHeroRule` jelzőig).

Hatás az éles tárra: 374 v6-tárból 75 változik, 88 nyitókép esik ki, és 69 település marad nyitókép nélkül. Ezek a leadek tartalékra mennek: a következő jelölt, ennek híján a betűs vagy stock hős.

Vak mérés 24 új településen (10 HR, 14 HU), a választó az új szabállyal:
- 7 kapott nyitóképet:
  - jó 4: Biševo, Kaštel Stari, Mórágy, Szendrő;
  - gyenge 1: Siverić (a szomszéd Drniš 3,6 km-re);
  - rossz 2:
    - Kamensko: Ohrid (Észak-Macedónia), település-szintű hiba, nem ez a szabály;
    - Rakamaz: a Kopasz-hegyről a Zemplén felé néző kép 4 km-en belül; a kamera közel van, a látvány nem.
- 17 nem kapott nyitóképet. Régió- vagy megyekép egyiknél sem jelent meg.

Nyitott:
- Kamensko: a település-szintű kép országát is ellenőrizni kell.
- Rakamaz: síkvidéki település hegyi tájképet kap.

## Településkép v7: ország, magasság, személy, galéria (koordinátor, 11-29)
Commitok: f44297d1 (élesítésre kész) és 9621f8d1 + v7b (a következő csomag).

(a) A település-szintű kép országa a leadé, ha van koordinátája. Koordináta nélkül csak a település saját Commons-kategóriája (Wikidata P373, „… in <település>”, „<település> in 2011”) igazol; ha ilyen kategória nincs, a kép nem számít a település képének. Kamensko a „Dormition … Kamensko Church” (Ohrid) kategórián át kapta az ohridi képet.

(b) A kamera ≥150 m-rel a település fölött: hegyről készült kép, nyitóképnek és galériába sem jó (SRTM, OpenTopoData). Síkvidéki településen a CLIP hegyi tájkép (≥0,5) sem jó. Rakamaz: 394 m.

(1) Személy nem lehet településkép:
- személy-kategória;
- a település neve egy személynévhez ragadva a címben (a „Foto/IMG/DSC” fotós-tag kivétel);
- CLIP portré-tömeg ≥0,02 (a Trebitsch-portré 0,033, 40 valódi településkép ≤0,004);
- ember-detektor (peopleMass). Ez a portrét önmagában nem látta (0,06, „virágágyás”).

(2) A 0c4982e7-es szabály a galériára is vonatkozik. Kiesik a galériából az a környékkép is, amelyik egy másik településen készült, és a címe azt a települést nevezi meg (Doboz, Mindszentkálla, Tokaj).

Hatás az éles tárra (olvasás): 1573 galériaképből 373 esik ki (334 túl messze, 35 hely-adat nélkül, 1 személynév).

Vak mérések:
- 24 település (a,b): 7 kapott képet, ebből 4 jó, 1 gyenge, 2 rossz. A 2 rosszat javítja a v7/v7b.
- 20 új település (v7b): 8 jó, 6 gyenge, 2 rossz, 4-nek nincs képe. A 2 rossz galériakép:
  - Harka: „Bagage el harka”;
  - Nagyrécse: „Zalasárszeg02”, a kamera Nagyrécsén áll.
- Ellenőrző esetek: Gyula, Kamensko, Rakamaz, Gyulakeszi rendben.

## Termelés 11-29 este: saját honlapkép, talált honlap, kapu-gyorsítás, Startpage-NINCS (koordinátor)
- 50a02969: az elavult honlapos lead tárolt honlapjának képeit a chain-supply tick beolvassa (ownSitePhotoStep, attachPhotoLinks útján, provenance "website"). Leadenként egyszer fut (raw.ownSiteRead), a tartott ajánlatot újragenerálja. Vak mérés 24 leaden: 12-nél ≥5 saját kép, 7-nél nyitóképnek alkalmas saját fotó.
- e30f312d: a honlap-kapu által talált honlap (VAN_HONLAP) csak igazolt azonosság után lesz a lead honlapja, és ekkor minősül át (foundSiteStep, raw.foundSiteRead). Vak mérés 25 leaden: 16 igazolt honlap, ebből 2 elavult és 14 modern; 9 nem igazolható.
- 85cf8a35: a felirat-olvasó OCR egyetlen workeren futott, és ez fogta vissza a kapu-újramérést. Most worker-készlet fut (OCR_WORKERS = magok−2), a kapu-párhuzamosság magok−2. Dev-mérés: 8 kép 74 s → 25 s.
- Fő terv-utánpótlás (mérve 17:40): a fo-cand 48 jelöltet adott, és mind kipróbált volt. A dugó a 194 lead, amelynek nincs saját képe és a településének sincs jó nyitóképe. A tulaj szava: „legyen valami alap hero”; ezt a cit085c26fd viszi, a fo-cand.sql-t neki adtam át.
- Brave nélkül (a ~/rc-briefs/uj-lanc/honlapcheck alatt, mentés: *.bak-20261129-sp):
  - A Startpage egyedüli NINCS-ítélete megáll; kb. 3% hamis NINCS (31-ből 1), a koordinátor vállalta.
  - A korábbi GYANÚS-ok egyszer újra sorra kerülnek (rule='sp1').
  - Bing, Yahoo és DuckDuckGo második keresőnek nem használható: tiltanak vagy kihívást adnak.
