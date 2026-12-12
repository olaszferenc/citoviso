# Naptár-összekötés a beállító varázslóban — portálonként, saját videóval

**Jóváhagyva:** tulaj, 2026-12-12 („A” forma, előválasztóval, portálonként külön videóval; „1 ok”).
**Terv:** `terv.html` (egy fájl; felül váltó: magyar/horvát szállás, előválasztó/Booking/Szállás.hu/Airbnb, mobil/asztali, elrejthető).
**Kód:** `src/server/setupSteps.ts` (`calendarSteps`, `portalStepHtml`, `portalFlow`), `src/server/setupWizard.ts` (a mi linkjeink feloldása a lépés előtt).

## Mit köt a terv (elvárt viselkedés)

1. **Előválasztó** — „Hol hirdeti még a szállást?”: a szállás országában ellenőrzött portálok (`calendarSyncPortals`;
   magyar: Booking.com, Szállás.hu, Airbnb; horvát: Booking.com, Airbnb) + „Sehol máshol”. Több is bejelölhető.
   „Sehol máshol” = a téma kész. Semmi bejelölve = „Jelöljön be legalább egyet.”
2. **Bejelölt portálonként EGY lépés**, címe „<portál> összekötése”. Felül a portál SAJÁT bemutatója
   (`portalGuide`, videó + „Leírás képekkel”), alatta foglalható szobánként egy kártya, két számozott mezővel.
3. **A két mező sorrendje a portál saját sorrendje:**
   - Booking.com: ① a mi linkünk (Másolás gomb) → Bookingon „Import calendar”; ② a Booking „Export calendar” linkje ide.
   - Szállás.hu: ① a Szállás.hu „Naptár exportálása” linkje ide; ② a mi linkünk → „Naptár importálása”.
   - Airbnb: ① az Airbnb „Csatlakozás egy másik webhelyhez” ablakának linkje ide; ② a mi linkünk ugyanoda, majd „Naptár hozzáadása”.
4. **Mentés:** a beillesztett linket azonnal összeköti és szinkronizálja (`addCalendarLink` + `syncCalendarLink`);
   hibás link → „A link nem érvényes webcím…”; egyetlen link sincs és még nincs összekötve → „Illessze be a linket —
   vagy lépjen vissza, és vegye ki ezt a portált.” Összekötött szobánál: „Összekötve · N foglalt nap”.
5. A régi külön „Fordítva is: a mi naptárunk a portálba” lépés megszűnt — a mi linkünk a portál lépésében van.

## Nyitott (a terv része, külön munka)

- **Videó minden ország nyelvén, saját hanggal** (tulaj, 2026-12-12). Ma a bemutató videója csak magyar
  (`portalGuide`: más nyelven csak a képes leírás). Hang: Piper helyben (`scripts/portal-guide/voice.mjs`);
  horvát, ír, máltai Piper-hang nincs (mérve 2026-12-12) — a horvát hang forrása tulaj-döntésre vár.
