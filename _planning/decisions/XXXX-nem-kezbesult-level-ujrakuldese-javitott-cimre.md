## ADR-XXXX — A nem kézbesült levél ugyanaz a megkeresés a javított címre (nem második megkeresés)

**Dátum:** 2026-11-30 · **Kérte:** a koordinátor (a 08:46-os levél az „e-mailaranyoroszlanpanzio@invitel.hu” címre ment, és visszapattant)

**Szabály.** Ha a levél a címzetthez soha nem jutott el, a gép ugyanazt a megkeresést újra kiküldi a javított címre. Ez nem második megkeresés: a valódi címzett soha nem kapta meg.

**Mikor tudjuk, hogy nem jutott el.**
- A cím maga rossz: a cím elé címke ragadt (ADR-0522). A karbantartó tick (`repairLabelledEmails`) a már kiküldött ilyen prospectet is átadja.
- Végleges visszapattanás jött: DSN `Status 5.x.x`, `Action failed` a hideg sáv postafiókjában. A válasz-gyűjtő (`scripts/replies-collect.mts`) saját UID-jellel olvassa (`bounceUid`; első futáskor 14 napra visszamenőleg), és a `/api/replies/ingest`-re küldi (`bounces`). A 4.x.x késleltetés nem számít.

**Mit tesz a gép** (`src/outreach/bounceResend.ts`).
- A javított cím: a címke levágva, különben a lead egy másik címe. Nem lehet sem a hibás, sem egy szintén visszapattant cím.
- Ha van ilyen cím: `requeueResend` (minden kapu újra lefut, a „már megkerestük” kapu kivételével ennél a sornál), és a prospect címzettje a javított cím lesz.
- Ha nincs: a kiküldött sor jegyzete `VISSZAPATTANT (…) — a leadnek nincs másik használható e-mail-címe`. A gép nem találgat.
- A `requeueResend` „megnézte a tervet” őre a tulaj jelöletlen másolat-nézését (ADR-0522) nem tekinti kézbesítésnek.

**Mért helyzet (2026-11-30, hideg postafiók, 14 nap).** 688 rendszer-levél érkezett, ebből 110 végleges visszapattanás, 37 lead-címre. Kettő címkés cím, négy `@gmail.hu` elírás.
