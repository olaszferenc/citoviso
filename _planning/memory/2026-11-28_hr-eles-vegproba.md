# 2026-11-28 — HR éles végpróba [TESZT]-leaddel (lezárva)

Session: `citd68cb3c0` (SUB, koordinátor: 🟨3 Nemzetközi Terjeszkedés). Brief: `~/rc-briefs/hr-eles-vegproba-20261126.md`. ADR-0498.

## Elvégzett munka
- Forrás: Apartments Ruza (Makarska) — az első HR-lead, amelynek két terve átment a render-kapun és a kép-szabályon (az Apartmani Malinának egy terve volt; a /jovahagyas csak két tervvel mutat sort).
- Két [TESZT]-másolat (`scripts/test-lead-clone.mts`): a saját próba és a tulaj példánya (utóbbi a tulaj kérésére Gmail-címre, a prod `.env` `COLD_OUTREACH_COPY_TO`-jából olvasva).
- Levél a valódi úton (kapu → /jovahagyas Mehet a konzol végpontján → kiküldő tick), horvát tartalom ellenőrizve (EUR, nincs Ft/.hu/Szállás.hu, horvát leiratkozás és jogi sor, citoviso.com linkek).
- Próba, horvát belépő levél, horvát vevő-admin (jelszólap, varázsló, műszerfal).
- A tulaj fizetett: első rendelés 0,10 € (számla: CITO-2026-8 a koordinátor újrapróbájával), többnyelvűség-bővítés 0,10 € (automatikus számla: CITO-2026-9).
- Ismétlődő terhelés leállítva kódúton (`setSubscriptionCancel` + `revokeAutoCharge`), visszautalás + sztornó mindkét fizetésre (`scripts/payment-refund.mts`: CITO-2026-10, -11), takarítás mentéssel (`scripts/test-lead-purge.mts`, 242 sor).

## Talált hibák → általános szabály (mind landolt)
- 00b1a543: a jóváhagyott [TESZT]-sor a valódi sor elé kerül a kiküldésben; a másoló a kapun bukott másolatot nem jelenti késznek.
- 936726eb: csak e-mailes országban (HR) a próba telefonszáma nem kötelező, és az űrlap nem ígér SMS-t.
- c9fa4650: a másoló a lánc által közben felvett kiküldési sort használja.
- 4fb84457: [TESZT]-rendelés soha nem vesz valódi domaint; a [TESZT]-lap a valódi terhelést mutatja; a levél csak akkor ígér saját domaint, ha az a legolcsóbb csomag tartalma; a köszönőoldal előnézete a megvett terv képe, amíg az élő kép nem kész.
- 3d0fe00b: a bizonylat nélküli kifizetett tétel főcíme „Fizetve — a számla készül”.

## Módosított fájlok
`src/payment/testCharge.ts`, `src/payment/refund.ts`, `src/console/server.ts`, `src/domains/provisionDomain.ts`, `src/generator/configurator.ts`, `assets/runtime/cit-configurator.js`, `src/outreach/autoDispatch.ts`, `src/outreach/experimentCopy.ts`, `src/trial/start.ts`, `src/server/adminViews.ts`, `scripts/test-lead-clone.mts`, `scripts/test-charge-check.mts`, `scripts/trial-phone-channel-check.mts`, `scripts/experiment-selftest.mts`, `scripts/admin-list-labels-check.mts`, `hooks/pre-commit`, `assets/design-refs/tenant-admin/fk001-dokumentumok-uzenetek/README.md`, `src/i18n/catalog*.json`, `MEMORY.md`.

## Nyitott kérdések
- /pricing: a „Saját domain” pirula egyik csomagban sincs (tulaj-beállítás); addig a .com +3 €/hó minden csomagban.
- Bábel: „Fizetve — a számla készül” fordítása.
- A csonka logó a /pay/done-on nem volt előidézhető.
- A tulaj első (citoviso.com-os) hideg levele nem érkezett meg; az SMTP elfogadta, SPF/DKIM/DMARC rendben, a postafiók-olvasást az őr-hook tiltja — valószínűleg a Zoho spamszűrője.
