// The console background-snapshot guard (2026-12-14: „Országok” ~20 s, a country ~25 s, the behaviour lap
// ~30 s in production — owner: „strukturálisan szar valami”). Read-only. Checks on the dev DB:
//   ① a warm overview and a warm country page are under 3 s on the shared, busy dev machine (production
//     target 1 s, measured 2026-12-14: 0,27 s and 0,24–0,26 s; the console's boot warms the snapshots);
//   ② the overview's chain numbers (background snapshot) equal a fresh count;
//   ③ the overview's market gate (from the row's readiness) equals marketGate();
//   ④ the seeded language-gap memo answers like the unmemoized measure, and a replaced pack is re-measured;
//   ⑤ the „Kiküldés” count folded from the histogram equals the per-draft SQL it replaced, for several drafts;
//   ⑥ the uncorrelated emailBouncedSql counts like the old correlated form;
//   ⑦ swrCache in refresher mode: a read never recomputes, the refresher does, swrRefresh recomputes at once.
//
//   npx tsx scripts/country-overview-speed-check.mts
import { sql } from "kysely";
import { countryOverview, eligibleCount, outreachInfo } from "../src/console/countryData.js";
import { setRefresherModeForTest, snapshotTickForTest, swr, swrForget, swrRefresh } from "../src/console/swrCache.js";
import { touchDeliveredSql } from "../src/outreach/delivered.js";
import { LEAD_COUNTRY_SQL } from "../src/db/leadCountrySql.js";
import { LEAD_OWN_PHOTOS_SQL } from "../src/outreach/mockPhotoGate.js";
import { marketLaunchStatus } from "../src/scout/discoveryAreas.js";
import { marketGate } from "../src/markets.js";
import { applyBabelSeed, buyerCatalog, installPack, loadCatalog, loadPack, missingBuyerPackStrings } from "../src/i18n/packs.js";
import { db } from "../src/db/client.js";

let failed = 0;
const check = (name: string, ok: boolean, detail = ""): void => {
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failed++;
};

try {
  await countryOverview("hu"); // cold: fills the caches
  const t0 = Date.now();
  const ov = await countryOverview("hu");
  const warm = Date.now() - t0;
  check("① meleg áttekintő 3 mp alatt", warm < 3000, `${warm} ms, ${ov.rows.length} ország`);
  for (const r of ov.rows) await outreachInfo(r.entry.iso);
  for (const r of ov.rows) {
    const t1 = Date.now();
    await countryOverview("hu");
    await outreachInfo(r.entry.iso);
    const ms = Date.now() - t1;
    check(`① meleg ország-lap ${r.entry.iso} 3 mp alatt`, ms < 3000, `${ms} ms`);
  }

  // ⑤ the histogram fold = the per-draft query (the old countEligible, kept here as the reference).
  const oldCount = async (iso: string, d: { minOwnPhotos: number; photoMode: string; sites: string[] }) => {
    const sites = d.sites.length ? d.sites : ["__none__"];
    const r = await sql<{ own: string; few: string }>`
      select count(*) filter (where ${LEAD_OWN_PHOTOS_SQL} >= ${d.minOwnPhotos}) as own,
             count(*) filter (where ${LEAD_OWN_PHOTOS_SQL} < ${d.minOwnPhotos}) as few
        from lead l
       where ${LEAD_COUNTRY_SQL} = ${iso}
         and l.contact_block_at is null
         and l.lifecycle_status not in ('disqualified','terminated')
         and (btrim(coalesce(l.raw->>'email','')) <> ''
              or (jsonb_typeof(l.raw->'otherEmails') = 'array'
                  and exists (select 1 from jsonb_array_elements_text(l.raw->'otherEmails') e where btrim(e) <> '')))
         and (case
               when l.qualification = 'no_site' or l.raw->>'websiteStatus' in ('none', 'portal_only') then 'no_site'
               when l.qualification = 'outdated' then 'outdated'
               when l.qualification = 'modern' then 'modern'
               else 'unclassified' end) in (${sql.join(sites.map((x) => sql`${x}`))})
         and not exists (select 1 from prospect p where p.lead_id = l.id
               and (p.email_sent_at is not null or p.sms_sent_at is not null or p.mms_sent_at is not null))`.execute(db);
    const own = Number(r.rows[0]?.own ?? 0);
    const town = d.photoMode === "own_town" ? Number(r.rows[0]?.few ?? 0) : 0;
    return { own, town, total: own + town };
  };
  const drafts = [
    { minOwnPhotos: 0, photoMode: "own_town", sites: ["no_site", "outdated", "modern", "unclassified"] },
    { minOwnPhotos: 3, photoMode: "own_town", sites: ["no_site"] },
    { minOwnPhotos: 5, photoMode: "own", sites: ["no_site", "outdated"] },
    { minOwnPhotos: 8, photoMode: "own", sites: [] },
  ];
  for (const iso of ["HU", "HR", "GR"]) {
    for (const d of drafts) {
      const a = JSON.stringify(await eligibleCount(iso, d as never));
      const b = JSON.stringify(await oldCount(iso, d));
      check(`⑤ ${iso} min=${d.minOwnPhotos} ${d.photoMode} [${d.sites.join(",")}] hisztogram = régi lekérdezés`, a === b, a === b ? a : `${a} ≠ ${b}`);
    }
  }

  // ⑥ the uncorrelated bounce test = the old correlated one.
  const oldBounced = sql<boolean>`exists (select 1 from outreach_dispatch dlv_d
    where (dlv_d.prospect_id = p.id or (dlv_d.prospect_id is null and dlv_d.lead_id = p.lead_id))
      and dlv_d.status = 'sent' and dlv_d.note like ${"VISSZAPATTANT%"})`;
  const cmp = await sql<{ a: string; b: string }>`
    select count(*) filter (where ${touchDeliveredSql("p")}) as a,
           count(*) filter (where p.sent_at is not null and not (p.email_sent_at is not null and ${oldBounced}
                            and p.sms_sent_at is null and p.mms_sent_at is null)) as b
      from prospect p`.execute(db);
  check("⑥ kézbesített-szám: új = régi (korrelált) forma", cmp.rows[0]?.a === cmp.rows[0]?.b, `${cmp.rows[0]?.a} / ${cmp.rows[0]?.b}`);

  // ⑦ the refresher contract.
  setRefresherModeForTest(true);
  let runs = 0;
  const compute = async () => ++runs;
  swrForget("test.snap");
  const first = await swr("test.snap", 0, compute);
  const second = await swr("test.snap", 0, compute);
  check("⑦ olvasás nem számol újra (frissítő-mód)", first === 1 && second === 1 && runs === 1, `runs=${runs}`);
  await snapshotTickForTest();
  check("⑦ a frissítő újraszámol", runs === 2 && (await swr("test.snap", 0, compute)) === 2, `runs=${runs}`);
  swrRefresh("test");
  await new Promise((r) => setTimeout(r, 20));
  check("⑦ swrRefresh(előtag) azonnal újraszámol", runs === 3, `runs=${runs}`);
  swrForget("test.snap");
  setRefresherModeForTest(false);

  for (const r of ov.rows) {
    const fresh = await marketLaunchStatus(r.entry.iso);
    const a = JSON.stringify(r.launch.steps);
    const b = JSON.stringify(fresh.steps);
    check(`② ${r.entry.iso} lánc-számok = friss számolás`, a === b, a === b ? "" : `${a} ≠ ${b}`);
    check(
      `③ ${r.entry.iso} kapu = marketGate()`,
      r.launch.open === fresh.open && r.launch.launched === fresh.launched && JSON.stringify(r.launch.reasons) === JSON.stringify(fresh.reasons),
    );
    const g = await marketGate(r.entry.iso);
    check(`③ ${r.entry.iso} open = marketGate().open`, r.launch.open === g.open);
  }

  for (const lang of ["hr", "el"]) {
    const pack = await loadPack(lang);
    if (!pack) continue;
    const scope = await buyerCatalog();
    const merged = applyBabelSeed(lang, pack, await loadCatalog()).merged;
    const direct = scope.filter((s) => !merged[s]).length;
    const memo1 = (await missingBuyerPackStrings(lang, { withSeed: true })).length;
    const memo2 = (await missingBuyerPackStrings(lang, { withSeed: true })).length;
    check(`④ ${lang} memo = közvetlen mérés`, memo1 === direct && memo2 === direct, `${direct}`);
    // A replaced pack (provisioning installs a NEW object) must be measured again, not served from the memo.
    const emptied: Record<string, string> = {};
    installPack(lang, emptied);
    const afterEmpty = (await missingBuyerPackStrings(lang, { withSeed: true })).length;
    const seededEmpty = applyBabelSeed(lang, emptied, await loadCatalog()).merged;
    const expect = scope.filter((s) => !seededEmpty[s]).length;
    check(`④ ${lang} lecserélt csomag újramérve`, afterEmpty === expect, `${afterEmpty}`);
    installPack(lang, pack);
  }
} finally {
  await db.destroy();
}
if (failed) {
  console.error(`✗ ${failed} hiba`);
  process.exit(1);
}
console.log("✓ a konzol pillanatképei rendben");
