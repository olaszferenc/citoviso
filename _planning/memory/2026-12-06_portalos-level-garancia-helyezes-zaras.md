# 2026-12-06 — Portálos levél mindenkinek, garancia 6/3, heti Google-helyezés, keresősor (koordinátor citbc5ac2c7, zárás)

## Elvégezve (élesen)
- Portálos levél = a tulaj saját szövege (ADR-0566). A tulaj 12-05-i döntésével MINDENKI ezt kapja: élesen `portal-letter-target.mts all`. Az ár-doboz (áthúzott ár, −25%) marad.
- Garancia HU 6 hónap / 3 ingyen hónap (migráció 0180); a már rögzített `tenant_guarantee` sorok változatlanok.
- Heti Google-helyezés mérés az ügyfeleknek (ADR-0563, `citoviso-rank-check.timer`), közös adagolt keresősor (ADR-0565, `citoviso-portal-search.timer`, ütem 10/óra).
- A mintaküldő és a jóváhagyó lap előnézete a valódi levelet adja képpel (b5e1453d, élesen).
- Súgó: admin-traffic Google-sor 23 nyelven (Bábel 555f2ec6), a közös telefonszámos ikrek a jóváhagyás súgójában (819f0ab4).

## Tanulság
- A tulajnak mintalevél CSAK képpel mehet: az első két minta kép nélkül ment ki („OSZT A KÉP HOL VAN”). Az éles küldés kép nélkül nem indul.
- Magától értetődő termékdöntést (garancia-link a fizetésnél, kikapcsolt űrlap) a koordinátor dönt el, nem kérdez.

## Nyitott
- Helyezés-mérés javítva és élesítve (38408f14 → prod/20261206-1427, timer 4 óránként). 12-06 16:36 első mérés: „Duna Vibe House Dömsöd” → 2. hely (egybeírva 1.); a levél „első hely” szövege fix marad (tulaj).
- SUB „Garancia: link a fizetésnél + kikapcsolt űrlap” fut (brief: ~/rc-briefs/garancia-checkout-link-urlap-20261206.md); élesítés utána külön tulaj-engedéllyel.

## Fájlok (ez a session)
- MEMORY.md, kb/entries/console-approval/entry.hu.md (korábbi landok), scripts/gate-runner-check.mts, scripts/trial-report-check.mts
