# 2026-11-28 — Poe válasz-javaslata: halott böngésző, szabványos előfizetés, tanulás a kiment válaszokból

Session: `citc7753588` · brief: `~/rc-briefs/leve-l-20261128-150346.md` („Még nincs Poe javaslata”)

## Elvégzett munka

1. **Afamado Panzió (reply `94362052`) javaslata 6 órát állt.** Ok: Poe sessionjében a `poe-chrome` projekt-MCP szerver leállt („failed to connect”), és a CLI nem indítja újra. Poe 08:42-től óránként csak annyit jelentett, hogy „TARTVA, futtasd a /mcp-t”. Kézzel `/mcp` → poe-chrome → Reconnect után 15:07-kor a javaslat letéve (élesen ellenőrizve).
2. **Önjavítás:** a `~/rc-briefs/watch/valasz-watch.py` (gitben nincs, mentés `valasz-watch.py.bak-20261128`) átadás előtt megnézi, van-e élő `chrome-devtools-mcp` Poe claude-folyamata alatt. Ha nincs, a panelen végighajtja a `/mcp` → poe-chrome → Reconnect lépéseket, és naplózza.
3. **Szabványos előfizetés (tulaj):** „mint egy Netflix, nem tailor made”. Egyedi feltételt vagy írásos külön megállapodást nem ígérünk. Helye: DOMAIN 03-INVARIANTS §E.12e és Poe RUNBOOK §6b. Az Afamado-javaslat újra letéve az „írásban is megküldünk” mondat nélkül.
4. **Poe a kiment válaszokból tanul (tulaj „mehet”, élesítve „élesíts”-re):** 0162 (`outreach_reply_send.suggestion_*`), `src/replies/sampleFile.ts`, ingest `sentSamples` (csak új kiküldésnél), gyűjtő → `~/poe/mintak/kikuldott-valaszok.md` (utolsó 50). RUNBOOK §6b: javaslat előtt 2–3 hasonló minta; átírásból általános tanulság a `tanulsagok.md`-be. Őr: `outreach-reply-check` ⑨ (+ önteszt). Éles `5e91963c` (`prod/20261128-1657`); a szerverváltás után a citoprod `974d8c14`-e is tartalmazza, a 0162 fent van.
5. **Nem landolt fák:** a `cit5980e14c` félkész kódja patch-ben: `~/rc-briefs/unlanded-cit5980e14c-20261126.patch`; a három minőségi kolléga-fában csak `_qa/` kimenet volt.

## Módosított fájlok

- `migrations/0162_reply_send_suggestion.sql` (új), `src/replies/sampleFile.ts` (új)
- `src/replies/answer.ts`, `src/replies/store.ts`, `src/server/public.ts`, `src/db/schema.ts`
- `scripts/replies-collect.mts`, `scripts/outreach-reply-check.mts`
- `poe/charter/RUNBOOK.md`, `_planning/DOMAIN/03-INVARIANTS.md`, `MEMORY.md`
- gitben kívül: `~/rc-briefs/watch/valasz-watch.py`

## Nyitott kérdések

- A válasz-figyelő automatikus Reconnect ága élő hibán nem futott le. Ha Poe böngészője újra leáll, a `valasz-watch.log` `poe-chrome halott volt … SIKERES/SIKERTELEN` sora mutatja.
- Poe javaslata a mintafájlban csak a 11-28 16:57 utáni küldéseknél látszik. Az első átírt minta után érdemes megnézni, felvette-e Poe a tanulságot.
- A dev DB-re a 0162-vel együtt a már landolt 0158–0161 is felment (a 0160 adatot ír, a main szándéka szerint).
