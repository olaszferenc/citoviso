## ADR-0617 — Bemelegítő küldő-domainek: HU a citoviso.hu-ról, a többi a citoviso.eu-ról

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

### Kiegészítés 2026-12-16 — a bemelegítő fiókok VÁRHATÓ MEGNYITÁS szerint választanak (tulaj, Production útján)

A bemelegítő fiók jelöltjei (rang ≤ 0, az ország fiókjában van hely) nem a sor rendjében, hanem a várható 24 órás
megnyitás szerint mennek (`src/outreach/openEstimate.ts`). A becslés szegmensenként a saját levelekből jön: címzett-típus
(gmail / saját domain / egyéb ingyenes) × címforrás. Az alap a `outreach_open_estimate_window` ablak (alapból
2026-12-01..12-12) nem újraküldött hideg levelei. Megnyitás = `email_open` kind='open', nem saját, 24 órán belül. Kimarad
a visszapattant vagy elutasított cím, és ami nem az első levél a címnek vagy a leadnek. A kis szegmenst 20 levélnyi súllyal
a szülőjére húzza (a típus- és a forrás-arány együtt). Bemelegítő fiókról nem megy: visszapattant vagy már levelet kapott
cím, már levelet kapott, válaszolt vagy tiltott lead. Kódban nincs arány-szám. Mért kép élesen (12-16): alap 1078 levél,
32,9 %; saját domain + saját honlap 37,3 %, gmail + saját honlap 34,9 %, gmail + portál 23,4 %, freemail + portál 11,7 %.

### Kiegészítés 2026-12-16 este — bemelegítő levélben citoviso.com nem lehet (tulaj, Production útján)

Mérve 12-16 este (változatonként az sc1-be): ha a levélben bármilyen citoviso.com-os link van (a tervlink
`<címke>.citoviso.com/<kód>`, a `citoviso.com/privacy`), a levél nyomtalanul eltűnik. A küldő szerver 250-nel elfogadja,
visszapattanás nincs, és még a saját ajanlat@citoviso.eu fiókunkba sem ér el. Ugyanez getcitoviso.com, citoviso.eu vagy
külső linkkel, illetve link nélkül 1 percen belül Elsődleges. A nyilvános feketelistákon a citoviso.com tiszta. Ezért a
bemelegítő fiók (citoviso.hu / citoviso.eu) minden levele a D ág link-cseréjével megy (`dArmText`: tervlink a kódos
alakkal is, saját nézet, leiratkozás, adatkezelés, lábléc, márkaképek → getcitoviso.com). Ha citoviso.com-os cím
maradna a szövegben, a HTML-ben vagy a fejlécben, a levél nem megy ki. Kapu: `letter-arm-check`. A bemelegítést továbbra
is az `outreach_warm` beállítás kapcsolja (KI), a tulaj igenjével.

### Kiegészítés 2026-12-16 éjjel — saját domainos linkek, fék csak a sávra, day_max=0 (tulaj, Production útján)

- **Linkek a küldő saját domainjén:** a citoviso.hu-ról küldött levél minden linkje citoviso.hu, a citoviso.eu-ról
  küldötté citoviso.eu (`warmLinkHost`, a `dArmText` a hosttal). Kapu: bemelegítő levélben 0 citoviso.com és
  0 getcitoviso.com (`warmLinkLeftover`, a szövegben, a HTML-ben és a fejlécekben). Küldés előtt a gép minden saját
  domainos útvonalat lekér (`warmLinkProblem`: a /p/ címeket saját nézetként, `?sajat=1`, így nem számít megnyitásnak),
  és csak akkor küld, ha mind 200, átirányítás nélkül. A gyökér (/) 301-gyel a citoviso.com-ra irányít (tulaj).
- **Élesen (12-16 21:50–22:00):**
  - A `tls-proba` próbaoldalról lekerült a citoviso.hu (a régi érték: `/opt/citoviso/resend-cit62/tls-proba-site-before.txt`).
  - A citoviso.eu A @/www rekordja 77.216.131.165, az AAAA @/www rekordokat töröltük; a levelezés rekordjai változatlanok.
  - A citoviso.eu Let's Encrypt tanúsítványt kapott (webroot).
  - Az nginx-blokk: `deploy/nginx/citoviso-own-domains.conf` → `/etc/nginx/sites-enabled/citoviso-own-domains`.
- **day_max=0:** csak a getcitoviso.com-sávot zárja; a bemelegítő fiók saját kerete ettől független.
- **Éjféli fék:** a fék csak a sáv leveleit méri (`LANE_LETTER_SQL`, a `sender_box`-os levél kimarad), és leállításkor
  `stoppedBy: "brake"`-et ír. Ilyenkor bekapcsolt bemelegítő tervnél csak a sáv áll, a bemelegítő fiókok küldenek.
  Kézi KI vagy a spam/feketelista-őr továbbra is mindent leállít.
- **Bemelegítő fiók csak jóváhagyott piacra:** a `*` fiók nem küld GR-re és a jóváhagyatlan ország-sorokra.
