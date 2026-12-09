# 2026-12-09 — A küldés-kapu biztos tartásai a lánc elején (ADR-XXXX)

- Brief: `~/rc-briefs/kuldhetetlen-elore-20261209.md` (koordinátor: CIT ➕ 🟦1 Production). Session: cit7b079dc4.
- Mérés, döntés, vak igazolás: `_planning/decisions/XXXX-kuldes-kapu-tartasai-a-lanc-elejen.md`.
- Módosított fájlok: `src/pipeline/sendHolds.ts` (új), `scripts/chain-holds.mts` (új), `scripts/chain-send-holds-check.mts` (új), `src/outreach/sharedContactGate.ts`, `src/generator/mockRefresh.ts`, `scripts/chain-supply-check.mts`, `src/pipeline/registry.ts`, `ops/lanc/DOKTRINA.md`; repón kívül `~/rc-briefs/uj-lanc/lanc.sh` (mentés: `lanc.sh.bak-1209holds`).
- Mérőszkript (élesen, csak olvasva): a session scratchpadjében (`m.mts` + `bundle.mjs`, a két módosított fájl beágyazva).
- Utómérés élesítés után: a `lanc.log` „küldés-tartás” sorai, a `kuldes-tartas.log`, és a 2 órás approve-szám összevetése a lap darabszámával.
