## ADR-XXXX — Válasz minden postafiókból és minden levelünkre: a platform-levélre jött válasz is az irányítópult válasz-listájába kerül

**Dátum:** 2026-11-30 · **Döntött:** a tulaj (17:16): „derítsünk fényt, hogy az hogy fordulhat elő, hogy ezen lead megkeresés, válasz, kérés, reklamáció nincs benne az irányító pult levelezőlistájában. Figyeljük-e az összes e-mailt, amiről kiment, és válaszolhatnak rá? … Ennek fényében nézzük is át, hogy van-e megválaszolatlan tételünk”

**Mi volt.** A válaszgyűjtő (`scripts/replies-collect.mts`) a két postafiókot olvasta (platform: a Zoho-fiók, amelyre a `foglalas@` / `info@` is érkezik; hideg sáv: `ajanlat@getcitoviso.com`), de mindkettőben CSAK az INBOX-ot. A szerver (`src/replies/store.ts`) csak a megkeresett lead címéről jött levelet fogadta el, a többit „nem lead”-ként eldobta. Három rés, élesen mérve 11-30 (35 nap):
1. A próbázónak / tenantnak / vevőnek küldött rendszerlevélre (ár-hiány értesítő, próba, belépés, számla) jött válasz elveszett: a címe se nem megkeresett lead-cím, se nem partner (élesen 3 partner van). Eset: 11-30 12:14 „Nem tartok igényt … töröljön a névsorából” egy „1 szobájának nincs ára” értesítőre.
2. A mi levelünkre („Re: …”) a vállalkozás MÁSIK címéről jött válasz elveszett (10-28 „nem kérem”, 11-16 egy kérdés).
3. A Zoho saját szűrői a „Notification” / „Newsletter”, a spamszűrő a „Kéretlen levél” mappába tesz leveleket (35 nap alatt 26 + 104 db) — ezeket senki nem nézte.

**Szabály.**
1. **Minden mappa.** A gyűjtő minden olyan mappát olvas, amelybe levél érkezhet (INBOX, Kéretlen, Kuka, a szűrő-mappák), kivéve Elküldött / Piszkozat / Sablonok (`replyFolders`). Csak EXAMINE + BODY.PEEK, a \Seen nem változik.
2. **Minden levelünk címzettje.** Válasz az is, ami olyan címről jön, amelyre PLATFORM-levelet küldtünk (`tenant_message`, a tenant belépési címe, a próba űrlap-címe, a rendelés vevő- és számlázási címei) — a mögötte álló leadhez, `context = 'platform'` jelöléssel (`loadPlatformContacts`, `classifyReply`). A megkeresésre jött válasz `'outreach'` marad; ugyanannak a leadnek a platform-postafiókba jött levele `'platform'`, a hideg sávéba jött `'outreach'`.
3. **Más cím, a mi levelünkre.** Ha a feladó egyik listán sincs, de a levél a mi levelünkre válaszol (In-Reply-To az Elküldött mappában), a mi levelünk CÍMZETTJE dönt (a saját címeink soha).
4. **Robot nem válasz.** Saját domainjeink (`citoviso.com`, `getcitoviso.com`), a no-reply jellegű feladók és az automatikus válaszok (Auto-Submitted, X-Autoreply, X-Autorespond, Precedence: auto_reply) kiesnek; a DSN-eket a visszapattanás-olvasó kezeli, külön.
5. **A postafiók látszik.** `outreach_reply.mailbox` + `context` (0167); a konzolon a sor „rendszerlevélre” jelölést, a buborék „postafiók: …” címkét kap.
6. **Elutasító = semmilyen üzenet.** A meglévő „Elutasító / nem érintett — ne keressük” jelölés (ADR-0421) mostantól a nem kötelező tenant-leveleket is tartja: heti programok, ár-hiány és szezon-emlékeztető, havi forgalmi levél (`tenantContactBlocked`). A kötelező levelek (számla, belépés, fizetés, vendég-foglalás) mennek tovább.
7. **Visszamenőleges átnézés kód útján.** A szerver minden válaszában jelzi a szabályát (`replyRule: 2`); a gyűjtő az első ilyen válasz után EGYSZER 35 napra visszaolvas minden mappát (idempotens a kulcson, a „Megválaszoltam” jelölést nem érinti). Amíg a szerver régi, a gyűjtő a régi módon csak az INBOX-ot olvassa, így a deploy előtt semmi nem vész el. Kézi visszaolvasás: `--since-days N`.

**Kapu.** `scripts/outreach-reply-check.mts` ⑩ (önteszttel: a régi párosító, a csak-INBOX mappalista és a régi robot-szabály PIROS).

**Visszafordíthatóság:** 🔄 olcsó (a két oszlop elhagyható, a párosítás egy függvény). **Elvetett:** a próbázók partnerré tétele, hogy a meglévő partner-szálba kerüljenek (a partner-tábla könyvelési entitás, a válasz pedig az irányítópultra való); a tulaj postafiók-szabályainak átírása (a Zoho-szűrő a tulajé, a gyűjtő igazodik hozzá).
