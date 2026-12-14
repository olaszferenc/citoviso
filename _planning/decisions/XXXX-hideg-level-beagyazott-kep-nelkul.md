## ADR-XXXX — A hideg levél beágyazott (CID) kép nélkül megy: az arculati képek a nyilvános szerverről

**Dátum:** 2026-12-14 · **Döntött:** a megnyitás-zuhanás SUB (`cit62527e9c`, brief `megnyitas-zuhanas-20261214`), mérés alapján · **Kiegészíti:** ADR-0604.

**Kontextus.** A Gmail-címzettek megnyitása 12-12: 26/86 (30%) → 12-13: 4/86 (5%) → 12-14: 1/64; a bot-pixel és a nem-Gmail
kliensek nem estek. A levél 12-12 → 12-13 között NEM változott (kód, változat-sorsolás, feladó ajanlat@, SPF/DKIM, a
Websupport `X-purgate` jele azonos, URL-feketelisták és Safe Browsing tiszták). Mérés 2026-12-14, két velünk sosem levelező
Gmail-fiók (citoviso.sc1/sc2; 12-09-én ugyanott a levél Elsődleges volt), ugyanaz a levél, ugyanarról a fiókról:
- a levél, ahogy kimegy (HTML + 2 CID-inline arculati PNG: logó + aláírás-jel) → SPAM (4/4 + 4 kiküldés előtti minta);
- ugyanaz a HTML a két kép nélkül → Beérkezett (4/4); a két kép https://citoviso.com-ról hivatkozva → Beérkezett (2/2);
- csak szöveg a linkekkel (belépővel vagy anélkül) → Beérkezett; linkek nélküli szöveg / rövid semleges levél → Spam.
Következtetés: a feladó megítélése határeset lett (12-13-tól), és a beágyazott képrészek billentik spambe.

**Döntés.** A hideg sáv minden levele (`lane: "cold"`, a sávra terelt platformlevél is) az ismert arculati CID-képeket
(`citoviso-logo`, `citoviso-jel`) a nyilvános szerverről hivatkozott https-képként viszi, csatolmány nélkül
(`src/email/hostedBrandImages.ts`, az SMTP-adapter küldési pontján). A levél kinézete változatlan; a nyitókép eddig is
távoli kép volt (a megnyitás-mérés marad). A platform-sáv (ügyfél-levelek) CID-képei maradnak. A logó PNG-je
`public/assets/brand/citoviso-logo-email.png` alá került.

**Kapu.** `scripts/cold-hosted-images-check.mts` (land-blocking, `--self-test`).
