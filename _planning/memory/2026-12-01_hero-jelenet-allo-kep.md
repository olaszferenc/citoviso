# Álló kép, rossz jelenet, vezeték, idegen minta, városnál táj nem főkép — 2026-12-01

SUB `cit1d37b0be`, koordinátor `cit96bd8170` (a tulaj 12-01 17:00-s jelzései a jóváhagyó lapon + a Hostel Cool-kérés). Döntés: ADR-XXXX (`_planning/decisions/XXXX-hero-jelenet-allo-kep-vezetek-varos-nem-nyit.md`).

## Diagnózis (élesen, csak olvasva)
- **Hostel Cool (Vodice), Apartmani Janja (Postira), Apartman Tino (Pučišća), Ferienwohnung Tomo (Maslinica):** a saját hős álló (3 : 4, 9 : 16) telefonfotó. A széles asztali sáv a kép 23–31 %-át mutatja: homlokzat-csíkot, illetve a naplemente üres egét (a Postira „szürke-barna gradiense”), oldalsó sikátort teregetéssel, olajfa-lombot.
- **Apartments Arbanasic (Hvar):** fekvő kép, a vezeték az ég előtt fut át. A CLIP ezt 7 %-ra méri, a pixel-detektor a szélesség 87 %-ára.
- **NaZsa (Siófok):** a településkép a „Siófok Fő tér”. A telefonos vágatát a víztorony uralja (CLIP: 96 %). A település stílusa „rural”, mert a vízpartot csak tengerként ismeri a rendszer.
- **Mórici tanya (Móricgát):** nincs saját kép, a településtár üres. Az alap hős a stock `landscape-village-20597613`, egy pincesor máshonnan.
- **Apartman Mija (Split):** a Split-készlet `tier none`. A saját kép a mérce alatt volt, ezért a stock `ce415b40713` nyitott, amelyet az ADR-0533 már jelölt. A karbantartó nem nézte meg, mert a tervnek nem volt `baseHero` jele.

## Kalibráció
- **Geometria:** a sáv által mutatott képrész. Fekvő 4 : 3 → 55 %, 3 : 2 → 62 %, négyzet → 41 %, álló 3 : 4 → 31 %, 9 : 16 → 23 %. Küszöb: 40 %.
- **Jelenet** (`heroSceneLabels.json`: 14 hibacímke 18 jó-címke ellen, nézetenként):
  - a jelzett esetek: lepukkant / hátsó homlokzat 58–70 %, víztorony 96 %;
  - 25 korábban jónak ítélt település-hős: legfeljebb 31 % (Sinj, „építkezés”).

  Küszöb: 40 %. Kivett címkék:
  - „gyári kémény”: a Kučište-képen egy felhőt füstnek vett, 66 %;
  - a CLIP-vezetékcímkék: egy búzamező csíkos felhőit vették vezetéknek.
- **Vezeték:** vékony, sötét vonal világos háttér előtt.
  - Arbanasic: 87 %. A jó település-képek legfeljebb 62 %, de az a horizont, a kép alsó felében.
  - Szabály: a szélesség ≥ 75 %-án, a kép felső 60 %-ában.
- **Idegen minta-település:** a település ≥ 40 %, a három nézetből legalább kettőben.
  - Egy nézet nem elég: a vitorlás csónakjai a sávban 52 %-ra mérnek.
  - Bukik: városkép 49/59/49 %, pincesor 65 %.
- **Stock:** 35 tájképből 9 nem lehet alap hős (lásd a manifestet). Új jelölés: a pincesor, egy városkép-panoráma (`33943997`), egy szélmalom (műtárgy). A tengerparti tárból 2 jelöletlen kép marad (`c41c10fecb7`, `c570ed6ff2c`), a síkvidékiből 1 (`64102`).

## Vak mérés (30 új, eddig nem látott várakozó terv élesről: 18 HR, 12 HU)
Kiértékelés: mit mutatna a lap a gép létrája után (saját kép: mérce + nézetek → településtár → alap hős), asztali vágatban, saját szemmel.
- **Előtte: 14 jó · 15 gyenge · 1 rossz** (a rossz: Kocsola, az idegen pincesor).
- **Utána: 25 jó · 5 gyenge · 0 rossz.**
- 12 hős cserélődött:
  - saját kép: Omiš (oldalsó erkély klímával), Donja Krušica, Okrug Gornji (álló), Sümeg (homlokzat közelről);
  - stock: Podstrana (ég + víz), Kocsola, Baja (főleg ég);
  - településkép: Verőce, Ásotthalom, Kisköre, Drašnice (ADR-0533-szabály).
- Nem bukott jó kép. A Kisköre Tisza-képe helyett jövő általános dombos minta vitatható (gyenge → gyenge).
- A megmaradt gyengék: kert közelről (Primošten, Komiža), üres ég sok tengerrel (Baška Voda), udvar kopasz fával. Ezek a jelenlegi küszöbök alatt maradnak.

## Nyitott
- **Kevés tengerparti és síkvidéki stock.** Bővíteni kell a `stock-build` névlistáját.
- **Split-féle nagyvárosi `tier none`.** A pontozatlan jelöltek külön vizsgálatot kérnek. Addig a városi terv nem megy ki: városnál a render-kapu bukik minta-tájra.
- **Vízparti üdülőhely (tó).** Csak a bíró-szöveg és a víztorony-szabály kezeli. Tavi vízpart-felismerés nincs.
