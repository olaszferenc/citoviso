# Meglévő domain bekötése — JÓVÁHAGYOTT TERV (ADR-XXXX)

**Tulajdonosi döntés, 2026-12-01** („Domain: ok mehet”, a koordinátor cit96bd8170 javaslatára):
(1) a Cím lépésen az **A elrendezés** (lista, a kiválasztott sor kinyílik); (2) a meglévő domain bekötése
**0 Ft, hűség nélkül**; (3) a hozzáférés sorrendje: Domain Connect → szolgáltatói belépés a felületen, biztonságos
mezőben (e-mailben soha) → végső esetben átvétel hozzánk; (4) a `domain@citoviso.com` postafiók (Zoho) létrehozható.

`JOVAHAGYOTT-meglevo-domain.html` — egy fájl, felül váltható: 1. Rendelés – cím (A/B; **A a jóváhagyott**),
2. Árazás (konzol), 3. Webcím (vevő-admin, 6 állapot), 4. Levelek; Mobil 390px / Asztali.

## Amit a terv KÖT (elvárt viselkedés)

1. **Három lehetőség egy listában** a rendelés Cím lépésén: Citoviso-s cím · Új saját cím · „Van már domainem /
   honlapom — átkötném”. A kiválasztott sor nyílik ki; a csomag-tartalom saját cím előre kijelölve marad (ADR-0395).
2. **A harmadik opció felismer:** a beírt címet a konfigurátor szabályával tisztítja (`normalizeCustomDomain`), és
   kiírja, ki kezeli (NS), hol a levelezés (MX — „nem nyúlunk hozzá”), van-e régi honlap. **Senki nevén lévő névre
   nem kínál átkötést**, helyette „Új saját cím ezzel a névvel”. Amíg nincs felismert, valós név, a „Tovább” zárva.
3. **Díjmentes, hűség nélkül**; az Árazás oldalon piaconként egy kapcsoló („Meglévő domain bekötése”). A mock
   díj/hűség/küszöb mezői a tulaj 0/0 döntése miatt nem kerültek be (nincs mit állítani; ha kell, új kör).
4. **Webcím fül:** egy mondat felül, négy szakasz (Felismerés · Hozzáférés · Beállítás · Élesítés), lépéslista
   időponttal, egyetlen teendő-doboz (belépés / kód / semmi), és a **kérdés-válasz szál**, ami e-mailben is megy.
5. **A belépést CSAK itt kérjük**, titkosítva tároljuk, a beállítás végén töröljük. Üzenetbe (felület vagy e-mail)
   írt jelszót a gép kitakar, nem használ, és a biztonságos mezőt kéri.
6. **Csak a honlap címe változik** (a `@` és a `www` A-rekordja); az MX és minden más rekord marad.
7. **Az élesítést a gép dönti el méréssel** (A-rekord = a szerverünk, érvényes tanúsítvány), nem kattintás.
8. **A gyors út (Domain Connect) csak akkor kínálható**, ha a szolgáltatónál a sablonunk él
   (`DOMAIN_CONNECT_PROVIDERS`) — ma egyiknél sem, ezért a felület nem ígéri.
