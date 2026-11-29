# Településkép: a bíró a vágott nyitóképet ítéli (HR „sziklás Makarska”) — 2026-11-29

SUB `cit45bca899`, koordinátor `cit9b4690e3`, brief `~/rc-briefs/hr-telepuleskep-minoseg-20261129.md`. Döntés: ADR-XXXX (`_planning/decisions/XXXX-telepuleskep-a-vagatot-itelje-a-biro.md`).

## Ok (file:line)
- A lap fix pontból vág: `object-position: var(--cit-hero-fx,50%) 35%` — `src/engine/templates/wordmarkGrow.ts:123`, `gateOpening.ts:274`, `parallax.ts:81` (a land előtti állapot). A település-herónak nem volt fókusza (`render.ts` `withTownHero`).
- A bíró (`townJudge.ts`) az EGÉSZ képet látta, a vágatot nem. Szempontjai nem ismerték a hely jellegét, a keretezett kép átment, és a környék-gyűrű 22 km-ig, a régiókép 200 km-ig hozott képet.
- HU-n nem volt külön hangolás. Élesen, véletlen mintán (vágott herón): HR 12 jó / 13 gyenge / 5 rossz, HU 11 / 19 / 0.

## Javítás
`heroCrop.ts`: a fókusz a helyre esik (CLIP, $0), a bíró az asztali és a mobil vágatot kapja (`CROP_RULE`), a hely jellegét a stílusból kapja. Keret soha; a környék ≤ 15 km, a régió ≤ 60 km. A verzió marad 6, a szabály `stats.rules = 7`. A lap a választott fókusszal vág (`--cit-hero-fx/fy`, három sablon + mélység-hero). Új készletre a gyűjtő `--upgrade N` vált (`~/rc-briefs/uj-lanc-hr/atallas-vagat.sh`), a frissítő a `townRepickDue` jelet olvassa. Ugyanez a csomag tartalmazza a forrás-kiesés jelzését (`stats.sourceError`).

Közben, a koordinátor kérésére, külön landolva:
- `fb6a5604`: a gyűjtő a MÉRT képszámot nézi („0 település · félretéve 164” oka), a néma kimaradás riaszt.
- `6166692c` + `6b61a49d`: `scripts/regenerate-country.mts --country XX --go [--bg]` — egy ország várakozó ajánlatai az élő frissítő úton, deploy nélkül, településenként azonnali jelöléssel. A rossz kép ugyanabban a futásban lekerül. Élesen HR-re a koordinátor futtatja (11-29 16:04-től).

## Vak igazolás (vágott herón, az egyesített kóddal: vágat + v7)
Minta: 26 eddig nem látott HR település (tengerparti és belső vegyesen) + 10 HU, saját szemmel értékelve.

| | előtte (élesen tárolt hero, fix vágat) | utána |
|---|---|---|
| HR (26) | 14 jó · 8 gyenge · 4 rossz | 10 jó · 5 gyenge · **0 rossz** · 6 tipográfiai tartalék · 5 forráshiba (Commons „too busy”, nem mentődik, újrapróba) |
| HU (10) | 3 jó · 7 gyenge · 0 rossz | **3 jó** · 0 gyenge · 0 rossz · 2 tipográfiai tartalék · 5 forráshiba |

- Rossz kép nem maradt. A korábbi rosszak: Tučepi forráshiba lett, Donja Banda és Duće tartalék, Promajna gyenge.
- A HU jó képei megmaradtak (Dörgicse, Győr, Sárvár).
- Ára: kevesebb „jó” hero. A Vis és a Nerežišća a tipográfiai tartalékra esett, pedig előtte jó volt. Az első utána-futás (v7 nélkül) 2 rosszat még átengedett (Duće: a Pelješac hegye; Kaštel Kambelovac: a spliti Marjan); a v7 környékkép-szabálya ezeket kiszűri.
- Képek: `assets/design-refs/_drafts/vagat/vak/{elotte,utana}-sheet*.jpg` (teljes kép | mobil vágat | asztali vágat), Makarska előtte/utána: `assets/design-refs/_drafts/vagat/makarska-*.png`; másolat `~/rc-briefs/hr-telepuleskep-vagat/`.

## Mellékmérés: „egyetlen (feliratos) épület homlokzata” (88 kapu-bukás, cit660f125d)
7 különböző kép állt a bukások mögött, mind jogosan megfogva (városháza és fürdő felirattal, templomok és egy apátság közelről, vízjeles kápolna). A szabály nem túl szigorú. A régi tervek képei, a mai készletben már nincsenek benne; a kapu újrapróbája (`gateRetry` photos) kiveszi őket.

## Élesítés
Deploy kell: sablonok, `render.ts`, `templateKit.ts`, `depthHero.ts`, `mockRefresh.ts`, `secondPlan.ts`, `townPhotoSet.ts`. Utána a koordinátor futtatja: `bash ~/rc-briefs/uj-lanc-hr/atallas-vagat.sh check|go`. Az addig várakozó tervekre: `regenerate-country.mts --country HR --go --bg --since <a vágat landjának ideje>`. ⚠️ A land után a gyűjtő (fő fa) már a vágat szerint választ, a lap viszont csak a deploy után vág ugyanonnan, ezért a deploy jöjjön röviddel a land után.
