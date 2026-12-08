## ADR-0596 — Nem-nyitó levél: csak tulaj által jóváhagyott, mai sablonú terv; a kör nem akad el a sor elején (2026-12-08)

- **Státusz:** elfogadva (tulaj, 2026-12-08, a Production-koordinátoron át, szó szerint: „nem lehet benne régi mock típus. sem olyan amit nem hagytam jóvá. Ha van kell jóváhagyom”; a kör- és kontakt-rész: Production-koordinátor, `~/rc-briefs/nem-nyito-level-20261208.md`)
- **Érinti:** `src/outreach/nonOpenerFollowup.ts` (`nonOpenerPlanBlocks`, `coldLetterReached`, olcsó kapuk, kör-keret), `src/outreach/trialCampaign.ts` (`artifactBlocks` `ownerApproved`), `src/scraper/contactEvidence.ts` (`contradictionHold` `deliveredBefore`), `src/outreach/sharedContactGate.ts`; őr: `scripts/nonopener-followup-check.mts` ⑥

### Mérés (éles, 2026-12-08, csak olvasva)
- Óránként 5–6 levél ment ki. Ennyi az ország napi 50-es keretének egy órára jutó része, és mind tulaj-jóváhagyás nélküli terv volt.
- Közben óránként 21–38 kihagyás volt, mindig ugyanazok a leadek a sor elején. A kör legfeljebb „hely × 4” jelöltet néz meg, és ezt a tartósan tartott leadek elfogyasztották.
- 1379 jogosult nem-nyitó (mind HU): **0** tervnek van élő tulaj-Mehet-je, **1333** mai sablonon van, de nincs jóváhagyva, **46** kivezetett sablonon készült.
- Az első 60 jelöltből a kontakt-kapu 14-et tartott: 10-et bizonyíték-hiány miatt (a szállás nevéből képzett domain településkötés nélkül), 4-et ellenbizonyíték miatt.

### Döntés
1. **A terv:** a nem-nyitó levél csak olyan tervet linkel, amelyet a TULAJ MAGA hagyott jóvá. A jóváhagyásnak erre a fájlra kell szólnia (`ownerApprovalBlock`; egy későbbi újrarenderelés új Mehet-et kér). Vera-ítélet vagy más gépi pass ezt nem helyettesíti. Kivezetett sablonú terv soha nem mehet. A tulaj Mehet-je a Vera-ítéletet pótolja: a „pending” review nem tart, a mostani szövegre adott FLAG és az őr-lelet viszont igen.
2. **Ami nincs jóváhagyva:** a gép újratervezi a mai sablonnal (a kivezetett sablonúakat), és a tervet a tulaj jóváhagyó lapjára teszi. A levél csak a Mehet után megy. Ez külön lépés; amíg nincs kész, a nem-nyitó levél nem megy ki.
3. **A cím:** oda, ahová a hideg levél megérkezett (nincs DSN, nincs „VISSZAPATTANT”), a kontakt-kapu bizonyíték-hiány szabályai nem tartják a levelet: gyenge névegyezés, névből képzett domain településkötés nélkül. Ami a cím ellen szól, továbbra is tart: sablon-helyőrző, hibás cím, hivatali vagy települési domain, más tevékenység címe, más szállás neve, portál- vagy irodacím, elutasító a közös címen, ikerszállás-szabály.
4. **A kör:** a „hely × 4” keretbe csak az a lead számít, amelyiknél a levél elkészült. Az olcsó kapukon (csak DB-olvasás) elbukó lead nem fogyasztja a keretet.

### Visszafordíthatóság
🔄 A kapcsolók (`ownerApproved`, `deliveredBefore`) csak a nem-nyitó útvonalon kapnak igazat.
