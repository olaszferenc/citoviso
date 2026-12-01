# 2026-11-30 — Válaszfigyelés minden postafiókra és minden levelünkre (ADR-0528)

Brief: `~/rc-briefs/valaszfigyeles-minden-postafiok-20261130.md` · session `cit9684cfa9` · koordinátor `cit96bd8170`.

## Leltár (feladó / Reply-To → melyik postafiók)
| cím | szerep | hol érkezik a válasz | olvassa a gyűjtő? |
|---|---|---|---|
| `olasz.ferenc@citoviso.com` (`OUTREACH_FROM`, `OUTREACH_SENDER_EMAIL`, `LEGAL_ENTITY_EMAIL`, SMTP_URL fiók) | platform-levelek: tenant-értesítő, próba, belépés, számla, utókövetés; régi hideg levelek | a Zoho-fiók | igen (SMTP_URL → imappro) |
| `foglalas@citoviso.com` (`BOOKING_FROM`) | vendég-foglalási levél feladója; Reply-To = a szállásadó | a vendég válasza a szállásadóhoz megy | n/a |
| `info@citoviso.com` (`SUPPORT_EMAIL` alap, a rendelés/számla Reply-To-ja) | ügyfél-támogatás | ugyanabba a Zoho-fiókba (35 nap: 281 levél To: info@) | igen |
| `ajanlat@getcitoviso.com` (`COLD_OUTREACH_FROM`) | hideg sáv | Websupport IMAP | igen (`COLD_REPLIES_IMAP_URL`) |
| `elek@citoviso.com` | tesztelő | Zoho-fiók | igen (saját domain → kiszűrve) |

## A rés (mérve)
- A gyűjtő csak az INBOX-ot olvasta; a Zoho „Notification” (22) / „Newsletter” (4) / „Kéretlen levél” (104) mappáit nem (35 nap).
- A szerver csak a megkeresett lead címét és a 3 partner címét ismerte; a próba / tenant / rendelés címe „nem lead” lett.
- A vállalkozás másik címéről jött „Re:” is elveszett.

## Visszamenőleges átnézés (35 nap, száraz futás + éles DB olvasás, 17:50)
Jelölt: platform 68, hideg sáv 15. Már bent volt 59. Kimaradt, most bekerül (deploy után a gyűjtő magától visszaolvas):
1. 2026-10-28 14:01 · kaved.kft@gmail.com → Kereki Levendula Apartman (levelünk: foglalas@kerekiapartman.hu) · „Re: Kereki Levendula Apartman – 2 honlap-terv” · „Köszönöm megkeresését, nem kérem.” · MEGVÁLASZOLATLAN, elutasító, jelöletlen.
2. 2026-11-16 15:28 · almosurlaubungarn@gmail.com → Villamandala (levelünk: hello@villamandala.hu) · „Re: Villamandala – kész honlap” · az ajánlat szimpatikus, kérdése van (5 apartman) · MEGVÁLASZOLATLAN.
3. 2026-11-30 12:14 · gallyasera@gmail.com → Móriczka Apartman (próba-tenant) · „Re: 1 szobájának nincs ára — a vendég nem lát árat” · nem tart igényt, törlést kér · MEGVÁLASZOLATLAN.
4. 2026-11-12 07:01 · info@retroradio.hu → Retro Apartman · automatikus válasz („Köszönjük leveledet! Munkatársaink…”) fejléc-jelölés nélkül — robot, nem kell rá válasz (a listába bekerül, a tulaj „Megválaszoltam”-mal zárhatja).
A többi 23 nem párosuló levél szolgáltatói értesítő (Websupport, Számlázz.hu, Stripe, Barion, domain.hu, subreg) — helyesen marad ki.
Kereki és Villamandala nem kapott azóta további levelet (nonopener_followup, behavior_message: 0 sor).

## Gallyas / Móriczka Apartman (brief 4. pont)
Lead `eb04a213` (Móriczka Apartman), 11-05 MMS + SMS megkeresés (e-mail nélkül). 11-07: megnézte a tervet (iOS Chrome). 11-16 09:33: ugyanarról a telefonról megnyitotta, és 21 mp múlva az „Indítsa el” gombbal (click-wrap, ÁSZF + fotójog-nyilatkozat) ingyenes próbát indított a gallyasera@gmail.com címmel → tenant `2c0f0114`, free_trial `eca86fb0` (trial_until 11-30 09:33). Azóta 7 rendszerlevél ment neki (belépés, programok ×2, ár-hiány ×2, „Még 4/3 nap”). Nem általános hiba: próbázó kapott próbázói levelet. Partner-rekord nincs.

## Módosított fájlok
`migrations/0168_reply_mailbox.sql`, `src/db/schema.ts`, `src/replies/store.ts`, `src/replies/imap.ts`, `src/replies/mime.ts`, `scripts/replies-collect.mts`, `src/server/public.ts`, `src/console/views.ts`, `src/trial/contactBlock.ts`, `src/tenant/priceGap.ts`, `src/tenant/seasonNudge.ts`, `src/events/ownerMail.ts`, `src/analytics/trafficMail.ts`, `scripts/outreach-reply-check.mts`, `src/i18n/catalog*.json`, `src/console/leadStock.ts`, `src/console/reportData.ts`, `src/outreach/experiment.ts`, `kb/entries/console-dashboard/entry.hu.md`, `scripts/offer-followup.mts`, `scripts/free-trial-expiry-check.mts`, ADR-0528.

## Lejárt próba még 'active' (koordinátor kiegészítése, 17:4x)
Ok: a lezárást (`lapseExpiredTrials`) csak a napi `citoviso-billing.timer` futtatta, élesen 07:00 UTC-kor. Egy 09:33 UTC-kor lejárt próba így a következő nap 07:00-ig `active` maradt, az oldala élt (~22 óra). Ez a folyamat hibája. Javítás: az óránkénti `offer-followup.mts` is lezár (ugyanaz a kódút, saját try, a figyelmeztetések előtt), ≤ 1 óra késés; őr: `free-trial-expiry-check`. A próbázó a lejáratkor ma NEM kap levelet: csak a T−3 / T−1 figyelmeztetés létezik. Lejárati értesítőhöz új, jóváhagyott szöveg kell (döntési pont a tulajnak).

## Nyitott
- Lejárati értesítő levél: a kód kész (külön land, lent), a SZÖVEG a tulaj jóváhagyására vár; addig a kapcsoló ki.
- A `trial/watch.ts` „lapse_overdue” küszöbe 26 óra (a napi futáshoz méretezve); az óránkénti lezárás mellett szűkíthető lenne.
- Az automatikus válasz fejléc nélkül (Retro) bekerül a listába — nincs biztonságos szöveg-szabály rá.

## Lejárati értesítő levél (koordinátor kérése, külön land, 12-01)
Új lépcső `x0` a `free_trial_notice` naplóban (`migrations/0170_trial_lapse_notice.sql`). Építő: `buildTrialLapseEmail` (`src/email/trialEmail.ts`, i18n `T()`), küldő + napló a tenant postafiókjába: `sendTrialLapseEmail` / `lapseNoticeDeps` (`src/trial/notices.ts`), futtató: `runLapseNotices` (`src/trial/lapseNotice.ts`). Az óránkénti tick a lezárás után futtatja. Szabályok: hétköznap 9–16, a küldés előtt foglal (kétszer nem megy), csak a 4 napon belül lezárt próba kapja (régebbiét a p7 viszi), [TESZT] próba nem, „ne keressük” lead → `skipped` sor. **Kapcsoló: `TRIAL_LAPSE_NOTICE_LIVE=1` (.env), alapból KI** → a tick csak naplózza, ki lenne esedékes, nem küld és nem foglal. Élesítés = a tulaj jóváhagyja a szöveget → a koordinátor beírja az élesi .env-be. Őr: `scripts/free-trial-expiry-check.mts` ③b.
