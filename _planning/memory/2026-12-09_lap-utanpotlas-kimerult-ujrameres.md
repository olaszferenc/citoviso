# 2026-12-09 — Lap-utánpótlás: kimerült sorok újramérése + generátor-önjavítás (ADR-0599)

- Brief: `~/rc-briefs/lap-utanpotlas-20261209.md` (koordinátor: CIT ➕ 🟦1 Production). Session: cit410df849.
- Mérés, döntés, vak igazolás: `_planning/decisions/XXXX-kimerult-sor-regi-itelete-ujramerve-generator-onjavitas.md`.
- Módosított fájlok: `src/generator/mockRefresh.ts`, `src/generator/chainSupply.ts`, `scripts/chain-supply-check.mts`, `MEMORY.md`.
- Mérőszkriptek (élesen, csak olvasva; DB-írás elnyelve + read-only tranzakció): a session scratchpadjében voltak (funnel / exh2 / blind / after).
- Nyitott: (1) a 113 fotószabályon bukó „gépi kapura vár” sor — a re-plan (replanUnfitQueue) gazdájáé; (2) a „render” kódú „egység-ablak üres állapottal” lelet a létrán tartás — generátor-oldali hiány lehet.
