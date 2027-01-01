// THE LIBRARY PICTURE'S CEILING — measure and supply count (owner 12-06; generator/baseHeroCap.ts). Read-only unless `mark`.
//
//   npx tsx scripts/library-hero-cap.mts measure   — the live plans per library picture, the owner's refused pictures, how many
//                                                    plans (on the owner's page / in the queue) the two rules take off, and
//                                                    where each would go (the unit's next picture, or it waits)
//   npx tsx scripts/library-hero-cap.mts supply    — per landscape unit: how many leads wait for an opening picture (inputs.baseHeroWait),
//                                                    and per unit × reason × island (detail: ban = the owner's refusal, cap = the
//                                                    ceiling, shore = the water rule, island = the island rule) — for the gatherer;
//                                                    `sendable` per unit = the waiting leads whose address may go out now (the
//                                                    source floor) — bring those units' pictures first
//   npx tsx scripts/library-hero-cap.mts history   — the dispatcher's hourly waiting counts (out/library-hero-wait.jsonl, last 48)
//   npx tsx scripts/library-hero-cap.mts dry       — what the dispatcher's step would mark now (no write)
//   npx tsx scripts/library-hero-cap.mts mark      — the dispatcher's step by hand (markLibraryHeroPlans)
// OUT=<file>: the JSON result is written there too.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { sql } from "kysely";
import { db } from "../src/db/client.js";
import type { SiteData } from "../src/engine/recipe.js";
import { baseHeroPool, leadUnit } from "../src/engine/stock.js";
import { libraryHeroBan, libraryHeroOverCap, libraryHeroWaitBreakdown, libraryHeroWaitCounts, liveLibraryHeroUses, markLibraryHeroPlans, sendableWaitByUnit, LIBRARY_HERO_LIVE_MAX, LIBRARY_WAIT_LOG } from "../src/generator/baseHeroCap.js";
import { APPROVAL_PENDING_NOTE } from "../src/outreach/mockQaReview.js";
import { ownerRefusedLibraryHeroes } from "../src/outreach/refusedHero.js";

const cmd = process.argv[2] ?? "measure";

async function measure(): Promise<unknown> {
  const [uses, refused] = await Promise.all([liveLibraryHeroUses(), ownerRefusedLibraryHeroes()]);
  const pageRows = await sql<{ lead_id: string }>`select distinct lead_id from outreach_dispatch where status = 'held' and note = ${APPROVAL_PENDING_NOTE}`.execute(db);
  const onPage = new Set(pageRows.rows.map((r) => r.lead_id));
  const over = libraryHeroOverCap(uses.filter((u) => !refused.has(u.file)));
  const perFile = new Map<string, { leads: Set<string>; towns: Set<string>; page: Set<string>; queue: Set<string> }>();
  for (const u of uses) {
    const p = perFile.get(u.file) ?? { leads: new Set(), towns: new Set(), page: new Set(), queue: new Set() };
    p.leads.add(u.leadId);
    if (u.town) p.towns.add(u.town);
    if (onPage.has(u.leadId)) p.page.add(u.leadId);
    if (u.tier === 0) p.queue.add(u.leadId);
    perFile.set(u.file, p);
  }
  const hit = new Map<string, { file: string; why: "refused" | "cap" }>();
  for (const u of uses) {
    if (u.kept) continue;
    if (refused.has(u.file)) hit.set(u.leadId, { file: u.file, why: "refused" });
    else if (over.get(u.leadId)?.file === u.file) hit.set(u.leadId, { file: u.file, why: "cap" });
  }
  // after: each hit lead's render with the ban (the others keep their picture) — the unit's next picture, or it waits
  const after = { next: 0, waits: 0, waitsByUnit: {} as Record<string, number>, nextFiles: {} as Record<string, number> };
  const keptUses = uses.filter((u) => !hit.has(u.leadId));
  for (const [leadId] of hit) {
    const a = await db.selectFrom("mock_artifact").select(["inputs"]).where("lead_id", "=", leadId).where("status", "<>", "rejected").where(sql<boolean>`inputs->>'baseHeroFile' is not null`).executeTakeFirst();
    const sd = (a?.inputs as { siteData?: SiteData } | undefined)?.siteData;
    if (!sd) continue;
    const ban = await libraryHeroBan(sd, leadId, { uses: keptUses, refused });
    const next = baseHeroPool({ ...sd, baseHeroBan: ban } as SiteData)[0];
    if (next) {
      after.next++;
      after.nextFiles[next.file] = (after.nextFiles[next.file] ?? 0) + 1;
    } else {
      after.waits++;
      const unit = leadUnit(sd) ?? String(sd.place?.country ?? "?");
      after.waitsByUnit[unit] = (after.waitsByUnit[unit] ?? 0) + 1;
    }
  }
  const files = [...perFile]
    .map(([file, p]) => ({ file, leads: p.leads.size, towns: p.towns.size, onPage: p.page.size, queued: p.queue.size, refused: refused.has(file) }))
    .sort((a, b) => b.leads - a.leads);
  const hits = [...hit.values()];
  return {
    max: LIBRARY_HERO_LIVE_MAX,
    livePlans: uses.length,
    liveLeads: new Set(uses.map((u) => u.leadId)).size,
    refused: Object.fromEntries(refused),
    before: {
      filesOverCap: files.filter((f) => f.leads > LIBRARY_HERO_LIVE_MAX || f.leads > f.towns).length,
      leadsOnRefused: hits.filter((h) => h.why === "refused").length,
      leadsOverCap: hits.filter((h) => h.why === "cap").length,
      onPageHit: [...hit.keys()].filter((l) => onPage.has(l)).length,
      onPageRefused: [...hit].filter(([l, h]) => onPage.has(l) && h.why === "refused").length,
      onPageOverCap: [...hit].filter(([l, h]) => onPage.has(l) && h.why === "cap").length,
      keptOnRefused: uses.filter((u) => u.kept && refused.has(u.file)).length,
    },
    after,
    files: files.slice(0, 25),
  };
}

function history(): unknown {
  const abs = path.resolve(process.cwd(), LIBRARY_WAIT_LOG);
  // a torn line (a firing killed mid-append) is passed over, never the end of the history (baseHeroCap.lastLogAt)
  const parse = (l: string): unknown => {
    try {
      return JSON.parse(l) as unknown;
    } catch {
      return null;
    }
  };
  return existsSync(abs) ? readFileSync(abs, "utf8").trim().split("\n").filter(Boolean).map(parse).filter((x) => x != null).slice(-48) : [];
}

const out =
  cmd === "supply" ? await (async () => { const detail = await libraryHeroWaitBreakdown(); return { units: await libraryHeroWaitCounts(), sendable: sendableWaitByUnit(detail), detail }; })() : cmd === "history" ? history() : cmd === "mark" ? await markLibraryHeroPlans() : cmd === "dry" ? await markLibraryHeroPlans({ dry: true }) : await measure();
const json = JSON.stringify(out, null, 2);
if (process.env.OUT) writeFileSync(process.env.OUT, json);
console.log(json);
await db.destroy();
