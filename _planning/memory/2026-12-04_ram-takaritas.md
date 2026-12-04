# 2026-12-04 — RAM-takarítás: kész SUB-ok leállítása (session `cit941daadb`)

- **Kérés:** tulaj, brief `~/rc-briefs/takar-t-s-20261130-225803.md` („elfogyott 32 GB RAM, nézd át a sessionöket”).
- **Mérés 11-30 22:58:** swap 9,9/9,9G, load ~20; 62 claude-folyamat a gépen (~16G; CIT 38 db ~9,8G), node 2,9G, headless Chrome 2,7G, mariadb 2,4G.
- **Elvégezve:**
  - 11-30: 14 kész SUB (landolt, tiszta fa, zárójelentés szerint nincs teendő, 13–48 óra tétlen) leállítva + archiválva: 8acda5c6, 2f53aa77, aa4fc27c, ab2df38a, 9b957558, 2e8967b4, 07e65cb4, cdea7777, 5fa6de1f, c00b6cf8, de287eec, 45bca899, 9d514f15, f7d06751.
  - 11-30: a `cit d68cb3c0` 4 napos gazdátlan tsx-folyamatai (zz-probe, test-lead-clone-e2e, ~1G) leölve.
  - 11-30: a duplán elküldött brief másik sessionje (`61d6001b`) leállítva.
  - 12-02 (tulaj „mehet”): 6 élesítésre váró, 41–60 órája tétlen SUB leállítva + archiválva: 660f125d, 2031c8a8, 6a024e7b, f2359c67, 085c26fd, c51342f6.
- **Eredmény:** 11-30 swap → 8,1G; 12-02 szabad RAM 9,4 → 13G, load 27 → 10 (részben a háttérmunka lecsengése).
- **Szándékosan maradt:** munkatársak (Poe, Bábel, Minőségi kolléga), koordinátorok, a c5273523 (a Koordinátor számon tartja; commitolatlan `MEMORY.md` a saját fájában).
- **Fájlok:** csak `MEMORY.md` és ez a jegyzet; kód nem változott, élesen semmi.
- **Nyitott:** tartósan kevés a 32G a mostani párhuzamos SUB- és crawl-terheléshez (kevesebb párhuzamos SUB vagy több RAM).
