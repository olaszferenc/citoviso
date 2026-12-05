## ADR-XXXX — A talált honlap csak kemény azonossággal a lead saját oldala; három állapot (VAN / BIZONYTALAN / NINCS)

**Dátum:** 2026-12-06 · **Döntéshozó:** koordinátor cit96bd8170 (QA-3) · **Gazda:** cit2fe66e73 · **Közös szabály:** cit97b73b2b honlapcheck `azonossag.py` · **Épít:** ADR-0409, ADR-0512

### Kontextus
A 86011d62 (12-05) a „no site” lead e-mail-domainjét is honlapként olvasta. A Pannonia Vintage Apartment (03def80e) honlapja így a
pannonianyp.hu lett, egy nyugdíjpénztár. A domainben ott volt a „Pannonia”, az oldalon pedig a település, ezért azonosnak vette. Az emaildom
ugyanezzel a szabállyal 98 VAN-jelet írt, ebből 27 hamis (ruhabolt, autóház, iskola). A tárolt 1426 igazolt talált honlapból vett mintán
(élesen, csak olvasva, 12-06; a lap-letöltés a fejlesztőgépről): a 12-05 esti olvasásokból 30/121 bukik, a régebbiekből 12/140.

### Döntés
1. **Közös szabály három úton** (`src/scraper/foundSiteProof.ts` = a honlapcheck `azonossag.py`-ja): a talált-honlap lépésen (foundSiteStep), a presence check
   domain-találgatásán (enrichPresence) és a honlapcheck-en. Egy talált domain akkor a lead saját oldala (**VAN**), ha olvasható (≥ 300 látható betű) és
   szállás-oldal, ÉS rajta van a lead telefonja, a házszámos utcacíme, a teljes neve összefüggő kifejezésként (a típusszavak mindkét oldalon kihagyva),
   vagy a domain a teljes nevet adja ki, és az oldal a települést nevezi. A kapcsolat-oldal (legfeljebb kettő) és a JS-renderelt változat is számít.
   Szállás-oldal azonosság nélkül: **BIZONYTALAN**. Nem szállás-oldal: **NINCS**. Olvashatatlan oldal: nincs ítélet.
2. **BIZONYTALAN:** a lead „no site” marad. Ugyanúgy kap sort, mint a többi, de a kiküldési sorrendben a modern helyére kerül (a sor végére). A levele a
   „van honlapja” megfigyelést kapja (`van_labnyom`, a meglévő mondat), honlap-nélküliséget soha nem állít.
3. **A tárolt igazolások újraítélése** (`rejudgeFoundSites`, körönként 12, a lapon és a sorban állókkal kezdve): a régebbi szabállyal igazolt sorokat
   a mai szabállyal újraolvassa. Ha a szabály bukik, visszaáll a lead korábbi honlapja és állapota (`foundSiteRead.before`; enélkül nincs honlap). Az
   onnan hozott képek kikerülnek a profilokból, a minősítés újraszámolódik, és az úton lévő sora (queued vagy láncra váró) újragenerálódik. Hálózati
   hiba nem von vissza igazolást.

### Visszafordíthatóság
🔄 Az igazolás a `foundSiteRead` mezőben él, a régi állapot pedig a `before` mezőben. A szabály verziója (`FOUND_SITE_RULE`) emelésével újraítélhető.

### Elvetett alternatíva
- Csak névszó + település: ez engedte át a nyugdíjpénztárat.
- A bizonytalan oldal kizárása az ellátásból: a lead így soha nem kapna levelet. A sor vége kevesebbet veszít.

**Státusz:** elfogadva (koordinátor, 12-06).
