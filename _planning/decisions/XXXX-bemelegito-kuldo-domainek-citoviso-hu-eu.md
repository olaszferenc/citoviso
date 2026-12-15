## ADR-XXXX — Bemelegítő küldő-domainek: HU a citoviso.hu-ról, a többi a citoviso.eu-ról

**Dátum:** 2026-12-15 · **Döntött:** Ferenc (Production útján) · **Állapot:** kód kész, a kapcsoló KI

### Döntés (Ferenc szavai)

„A citoviso.hu a HU hideg leveleké, a citoviso.eu a HR-é és a többi országé, mindkettő bemelegítéssel (napi 10, hetente
+10, csak a legjobb címforrás). A getcitoviso.com napi 10-zel pihen, a citoviso.com-ról SOHA nem megy hideg levél.”

### Mit jelent a gépben

- **Fiókok** (élesen 2026-12-15 este nyitva, a Smart tárhelycsomag kifizetése után): `ajanlat@citoviso.hu`,
  `ajanlat@citoviso.eu`, a `olaszferenc_1` tárhelyen (domain-id 5074690 / 5074684), jelszó a sáv levezetett jelszava
  (`countryMailbox.mailboxPassword`, HMAC a `COLD_MAILBOX_KEY`-ből, sehol nincs tárolva). DNS mindkét zónán:
  SPF (a regisztrátor include-ja), MX, DMARC `p=none`, DKIM `cit1._domainkey` = a hideg sáv kulcsa.
- **Kapcsoló:** `app_setting.outreach_warm` (JSON) — hiányzik / `"on": false` / hibás = KI, minden levél a sáv
  fiókjáról megy, mint eddig. Példa: `{"on":true,"start":"2026-12-16","base":10,"step":10,"weeks":2,
  "boxes":{"HU":"ajanlat@citoviso.hu","*":"ajanlat@citoviso.eu"}}`. ⛔ citoviso.com-os fiókot a terv nem fogad el.
- **Keret:** fiókonként napi `base + step × (eltelt egész hetek, legfeljebb weeks)` = 10, 20, majd 30 marad; az ország
  munkaidő-ablakában egyenletesen (ugyanaz a `pacedAllowance`). A .eu fiók napja közös a nem HU országok között.
- **Mi megy róla:** csak a legjobb címforrás (`DISPATCH_SOURCE_RANK ≤ 0`: kért honlap, saját honlap / domain,
  névegyezéses postafiók, név a honlapon). A többi sor a sáv fiókjáról, a sáv saját korlátja alatt (`outreach_day_max`,
  ADR-0616 kiegészítés); a bemelegítő fiók levelei a sáv keretébe nem számítanak.
- **Küldés:** az SMTP-adapter a fiók saját belépésével küld, és a fiók SAJÁT domainjével ír alá (DKIM `d=citoviso.hu` /
  `d=citoviso.eu`). Napló: `cold_mail_log.sender_box` (0198). A válaszolvasó a két fiókot is olvassa, amíg a terv be van
  kapcsolva.

### Mellette (ugyanebben a körben)

- A napi korlát (`outreach_day_max`) csak a JÓVÁHAGYOTT piacok között oszlik: 12-15-én élesen minden ország-sor
  között oszlott, a 10-ből HU 3 + HR 1 + 1-1 jutott öt jóvá nem hagyott piacra (sor nélkül) → kb. 4 levél/nap.
- A tulaj jóváhagyó lapja a kiküldés címforrás-rangja szerint rendez (`sourceRankSql`, ugyanaz a függvény), rangon
  belül a korábbi rend (Ferenc 12-15).
