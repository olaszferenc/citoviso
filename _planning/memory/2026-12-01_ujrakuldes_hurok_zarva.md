# 2026-12-01 — Újraküldés-hurok zárva: egy lead, egy nap, egy hideg levél (citb9715c2c)

Brief: `~/rc-briefs/ujrakuldes-hurok-20261201.md` (koordinátor cit96bd8170). Döntés: ADR-XXXX (egy-lead-egy-nap…).

## Ok (élesen olvasva)
- Nyugi-lak: a .hu ÉS a .com is 5.1.1. A .com DSN után a `correctedAddress` a lead másik címét (.hu) adta „javított címnek”
  (csak az aznapi DSN-csomag hibáit zárta ki) → ping-pong. A `requeueResend` „már újraküldésre jelölve” védelme a sor-jegyzetet
  nézte, amit a sikeres küldés felülírt. A visszavett levél (`email_sent_at` NULL) se a napi keretbe, se a cím-szintű
  egy-lövésbe (`emailAlreadyMailed`) nem számított. ~2 perc/levél = a gyűjtő percenkénti köre + a kiküldő tickje.
- Káma (citromail): feladó-oldali spam-elutasítás → `applySenderBlocks` ugyanarra a címre sorolt vissza, ugyanígy hurokban.

## Mérés (éles napló, `[email:smtp:cold]`, 11-30 00:00 UTC-től)
- 12-01: Nyugi-lak 131 (gmail.com 66, gmail.hu 65), Káma 6.
- 11-30: Nyugi-lak 30 (15+15), Káma 3; Aranyoroszlán 2 (címkés cím javítva), Liget Panzió 2 (gmail.hu → gmail.com);
  további 43 lead 2-2 levél ugyanarra a címre — az eXpurgate-blokk (10:56–13:04) utáni szándékos újraküldés (az első el sem ment).

## Javítás
- `migrations/0172_cold_mail_log.sql` + `src/outreach/coldMailLog.ts`; bekötve: `sendBatch.ts` (claim: napi őr + napló,
  Message-ID, hibánál törlés), `autoDispatch.ts` (claim kivárja a napot; egy újraküldés; sorban álló elhasznált → held),
  `bounceResend.ts` (DSN a saját levelére, egyszer; végleges tartás; minden valaha elbukott cím kizárva),
  `replies/bounce.ts` + `replies-collect.mts` + `server/public.ts` (eredeti Message-ID a DSN-ből).
- Önteszt: `scripts/cold-once-check.mts` (pre-commit), `bounce-not-delivered-check.mts` két sora az új párosításra.
- A 0172 visszatöltése élesen (csak olvasva szimulálva): Nyugi-lak 2 levél → végleg tartva lesz; a többi 8 sorban álló
  ÚJRAKÜLDÉS 1 levél → egyszer mehet.

## Nyitott
- Élesítés a koordinátoré; utána a kiküldés visszakapcsolása (`outreach-dispatch.mts on`).
