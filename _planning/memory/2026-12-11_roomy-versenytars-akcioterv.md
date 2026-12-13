# 2026-12-11 — Roomy.hu versenytárs: akcióterv és megvalósíthatóság

**Brief:** `~/rc-briefs/roomy-20261211-130441.md` · **Döntési anyag:** `~/rc-briefs/roomy-20261211/akcioterv.html` · kód nem változott.

## Mért tények (2026-12-11)
- Roomy: Séra Gábor e.v.; 5 990 / 12 990 Ft/hó bruttó; próba-kártya ellentmondás (főoldal: kell, ÁSZF 4.: nem); meghívó −10 %/fő, max −90 %;
  iCal „comingSoon”, SimplePay sandbox, Moodora 0 szállás, og:image localhost → ügyfél nem látszik. Adatvédelmi 2.5: „Roomy Studio” kézzel készített demóoldalak.
- NTAK és VIZA ma is kötelező (nem 2027-től); VENDÉGEM ingyen ≤8 szoba/16 férőhely.
- ADR-0185 tiltja a beépített vendégfizetést; külső link megengedett.
- citoviso.com: 0 JSON-LD, nincs llms.txt; tenant oldal: LodgingBusiness JSON-LD van, llms.txt nincs.

## Rangsor (érték · nap)
1. Online foglalás az Ajánlottba (H · ~0,5, config) — Ferenc igenje
2. Fő üzenet: kész oldal gépi, .hu domain, Szállás.hu-szinkron, egységfüggetlen ár (H · 0,5) — Ferenc szavai
3. JSON-LD a citoviso.com-ra + FAQ/szoba-jelölés + llms.txt (M · 1–2)
4. Külső fizetési link + SZÉP-jelölés (M · 1–2)
5. Lemondás/előleg/házirend szöveg + visszaigazoló levél (M · 3–4, terv-kapu)
6. Érkezés előtti + távozás utáni vendéglevél (M · 2–3, terv-kapu)
7. EN+DE a Teljesben (M · 1–2, Bábel)
8. Meghívó program ≥20 fizetőnél (L · 2–3) · 9. csapat/2FA/több szállás (L · 5–8)
10. NTAK (15–25 + MTÜ hetek) · 11. VIZA (20–30) · 12. beépített fizetés (10–15 + ÁSZF + Barion) — NEM MOST

## Nyitott (Ferenc)
Lásd MEMORY.md „Tények és döntések” 2026-12-11 Roomy-akcióterv sor: 3 döntés.

## v2 (2026-12-12, tulaj: túl magyar; rangsor; gépi előleg)
Anyag: `~/rc-briefs/roomy-20261211/akcioterv-v2.html`. Nemzetközi rangsor; a gépi vendégfizetés = Stripe Connect (szállásadó saját fiókja,
Stripe-hosted KYC, platform-díj 0 a „Stripe handles pricing” modellben, előleg zárolással a kéréskor → elfogadáskor levonás, lemondási
lépcső szerinti automatikus visszatérítés, 10–15 nap; előfeltétel ADR-0185 felülírása). Részletek: MEMORY.md 2026-12-12 sor.

## Zárás (2026-12-13)
Tulaj: a két döntés NYITOTT marad, később folytatjuk. Kód nem változott, élesen semmi. Nyitott: (1) online foglalás az Ajánlottba;
(2) gépi vendégfizetés Stripe Connecttel + ADR-0185 felülírása. A döntési anyag: `~/rc-briefs/roomy-20261211/akcioterv-v2.html`.
