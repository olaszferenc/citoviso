# 2026-11-30 — Országonkénti feladó-postafiók + semleges válaszcím (cit893df207)

Brief: `~/rc-briefs/orszagos-postafiok-20261130.md` (koordinátor cit9b4690e3; tulaj „Ok”). ADR-0529 (az ADR-0521 folytatása).

## Elvégezve
- `src/outreach/countryMailbox.ts`: átírás (ékezet, cirill, görög; bolgár „-ия” → „-ia”), várt cím, „kész” szabály,
  átnevezés (új fiók + régi olvasva), származtatott jelszó (`COLD_MAILBOX_KEY`), hosting postafiók-API, idempotens létrehozás.
- Migráció 0169: `country.sender_mailbox`, `country.sender_mailbox_old` (`outreach_reply.mailbox` a cit9684cfa9 0168-ából).
- Küldés: `sender.ts` `resolveSendFrom` + fiókonkénti SMTP; a hideg-levél-építők és hívóik átadják az országot.
- Készenlét / Kiküldés: postafiók (vagy env) nélkül SÁRGA, a levél a közös hideg fiókról megy + napi 1 riasztás országonként (koordinátor 11-30); az ország mentése létrehozza a fiókot.
- Válaszok: az ingest felsorolja a fiókokat, a válaszolvasó mindet olvassa; a válasz abból a fiókból megy, ahová jött.
- Semleges platform-feladó: `platformFrom()` — a tulaj nevét hordozó `OUTREACH_FROM` helyett `Citoviso <info@citoviso.com>`.
- Kapu: `scripts/country-mailbox-check.mts` (land-blocking, pre-commit); létrehozó parancs: `scripts/country-mailbox.mts`.

## Élesítéskor
Deploy + 0168–0169; éles `.env`: `COLD_MAILBOX_PROVIDER=websupport`, `COLD_MAILBOX_KEY`, `COLD_MAILBOX_HOSTING_ID=26458344`,
`COLD_MAILBOX_DOMAIN_ID=5054889` (+ ajánlott `OUTREACH_FROM=Citoviso <info@citoviso.com>`, `OUTREACH_SENDER_EMAIL=info@citoviso.com`);
dev `.env`: ugyanaz a `COLD_MAILBOX_KEY`. Utána élesen `npx tsx scripts/country-mailbox.mts` → `--go`. Addig a külföldi levél a közös fiókról megy, riasztással.

## Nyitott
- A hosting `activewarning` állapotú, lejár 2026-12-19 (autoExtend be) — a fizetési állapotot érdemes megnézni.
