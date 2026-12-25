// THE CHAIN STEP that picks the towns' pictures (coordinator 2026-11-26, decision „a”; ADR-0479).
//
// Runs on THIS box — the one with the local CLIP model and the subscription judge (media/townJudge.ts) — as a step of
// the collection chain: after the contact finder, before the main plan, just in time, ONLY for the towns of e-mail
// leads with no / few own photos whose town has no CURRENT set yet. The result goes to `town_photo_set` of the chosen
// DB along the chain's existing path (psql: locally for dev, over ssh for prod — like the contact apply). The live
// generator only READS a finished set; a lead whose town has none waits for this step.
//
// ONE code for prod and dev (the uj-lanc-hr pattern): CIT_DB picks the database, nothing else differs.
//   CIT_DB=dev  npx tsx scripts/town-photo-gather.mts [--limit 20] [--leads <file of lead ids>] [--check]
//   CIT_DB=prod …   (only after the owner's word: the live DB must carry migration 0153)
// JUST IN TIME (coordinator 2026-11-26, owner rule 11-25 — no back-fill): the chain passes the leads the main plan
// reaches NEXT (--leads, in the main plan's order); the towns are then taken in THAT order, the countries interleaved
// (one town per country in turn, so a small market is never crowded out by the home market's long list), and
// --budget-min stops starting new towns after that many minutes (the chain runs this step in the background).
// Without --leads (operator use) the old order stays: most waiting leads first.
// The lead's country is countryOf's (raw.country or the scrape area's, aliases too) — the key fo-cand.sql reads.
// SET ASIDE WITH A REASON (coordinator 2026-11-26): --skip-file <tsv> collects the leads that must not wait in vain —
//   · the town's CURRENT set has no „jó” hero (the picker already tried the town → the landscape around, own country
//     only → the region; owner's order: none of them → not sent): reason „nincs jó kép”;
//   · the city field names no settlement there (OSM: no settlement of that name within 25 km — an address fragment
//     like „Ajtó”, „277-es számú ajtó”): the lead's real settlement from its coordinate; when OSM confirms THAT one,
//     the lead's city is corrected (raw.city, the old value kept in raw.cityFromSource) and it comes back next round
//     under its real town; otherwise reason „érvénytelen településnév”.
//   One line per lead: id · country · town · reason · pick version · date. Lines of an older pick version are dropped
//   (a rule change retries them); the chain's waiting list (telepkep/varo.py) leaves the listed leads out.
// UPGRADE (brief hr-telepuleskep-minoseg, 2026-11-29): --upgrade <n> re-picks, after the just-in-time towns and inside the
//   same time budget, up to n towns whose stored set was judged before the crop rules (stats.rules < TOWN_PICK_RULES) and
//   that have WAITING plans (a queued / held dispatch whose plan shows the town's hero) — countries interleaved, most
//   waiting plans first. The new set is written, and the town's plans get inputs.townRepickDue, so the refresh
//   (mockRefresh) takes the hero anew from it — or drops it when the crop judge found none. The set's version stays (the
//   send gate keeps the waiting pages), so nothing is held meanwhile.
// NONE ONCE MORE (12-18): a current no-hero set with ≥ 10 set-aside leads, ≥ 20 h old, is judged once more (stats.noneRetry);
//   a „none” line whose town now has a hero is dropped every run.
// --check lists what it would pick and writes nothing. Exit 0 always on a finished run (a town that failed is
// logged and retried next run); exit 2 when the DB is unreachable or CIT_DB is not prod|dev.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { langForCountry } from "../src/i18n/lang.js";
import { pickTownPhotos, settlementAtPoint, settlementNamed, TOWN_PICK_RULES, TOWN_PICK_THRESHOLD, TOWN_PICK_VERSION, type TownPick } from "../src/media/townPick.js";
import { townKey, townName, townSetUpsertSql, townSetValues } from "../src/media/townPhotoSet.js";
import { CLOSED_NAME_SQL_PATTERN } from "../src/scraper/closedPlace.js";
import { DEFAULT_MIN_OWN_PHOTOS } from "../src/outreach/mockPhotoGate.js";
import { islandAt, shoreMapLoaded } from "../src/engine/shore.js";
import { JUDGE_VERSION } from "../src/media/townJudge.js";

const DB = String(process.env.CIT_DB ?? "").trim().toLowerCase();
if (DB !== "prod" && DB !== "dev") {
  console.error(`CIT_DB must be "prod" or "dev" (got "${process.env.CIT_DB ?? ""}") — nothing done`); // i18n-exempt: operator log
  process.exit(2);
}
const args = process.argv.slice(2);
const val = (k: string): string | undefined => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};
const limit = Number(val("--limit") ?? "20");
const check = args.includes("--check");
const leadsFile = val("--leads");
const skipFile = val("--skip-file");
const budgetMs = val("--budget-min") ? Number(val("--budget-min")) * 60000 : Infinity;
const upgradeMax = Math.max(0, Number(val("--upgrade") ?? "0") || 0);
const t0 = Date.now();

const SSH = ["-i", `${process.env.HOME}/.ssh/citoviso_hetzner`, "-o", "BatchMode=yes", "root@77.216.131.165"];
const DEV = ["-h", process.env.CIT_DEV_PGHOST ?? "/tmp", "-p", process.env.CIT_DEV_PGPORT ?? "5433", "-U", "postgres", "-d", process.env.CIT_DEV_PGDB ?? "citoviso_dev"];

/** Run SQL on the chosen DB (stdin), -At output. */
function psql(sqlText: string): string {
  return DB === "dev"
    ? execFileSync("psql", [...DEV, "-At", "-v", "ON_ERROR_STOP=1"], { input: sqlText, timeout: 120000 }).toString()
    : execFileSync("ssh", [...SSH, "cd /tmp && sudo -u postgres psql -d citoviso -At -v ON_ERROR_STOP=1"], { input: sqlText, timeout: 120000 }).toString();
}

const dq = (x: string): string => {
  let tag = "q";
  while (x.includes(`$${tag}$`)) tag += "x";
  return `$${tag}$${x}$${tag}$`;
};
// The photos the generator can put on the page — the SAME expression as mockPhotoGate.LEAD_OWN_PHOTOS_SQL and the chain's
// fo-cand.sql: the generator's MEASURED count (material.usablePhotos.n) while it was measured on today's stored count, else
// the stored count (Places + listings; no material.websiteImages). ⛔ 2026-11-29 (coordinator cit9b4690e3): this script still
// summed the STORED count only, so the 4 leads the chain's waiting list passed (measured 3–4 usable, 6 stored) were
// filtered out here — „0 település” every run since the 11-27 photo-count change, while the leads waited forever.
const STORED_PHOTOS = `(case when jsonb_typeof(l.raw->'material'->'placesPhotos') = 'number' then (l.raw->'material'->>'placesPhotos')::int else 0 end
  + case when jsonb_typeof(l.raw->'material'->'portalPhotos') = 'number' then (l.raw->'material'->>'portalPhotos')::int else 0 end)`;
const OWN_PHOTOS = `(case
  when jsonb_typeof(l.raw->'material'->'usablePhotos'->'n') = 'number'
   and jsonb_typeof(l.raw->'material'->'usablePhotos'->'stored') = 'number'
   and (l.raw->'material'->'usablePhotos'->>'stored')::int = ${STORED_PHOTOS}
  then (l.raw->'material'->'usablePhotos'->>'n')::int
  else ${STORED_PHOTOS} end)`;

// countryOf in SQL (src/country.ts): raw.country, else the scrape area's country
const LEAD_CC = `coalesce(nullif(upper(trim(l.raw->>'country')), ''), (select upper(sd.country) from scrape_run sr join scraper_definition sd on sd.id = sr.scraper_definition_id where sr.id = l.scrape_run_id))`;

let ids: string[] = [];
if (leadsFile) ids = readFileSync(leadsFile, "utf8").split(/\s+/).filter((x) => /^[0-9a-f-]{36}$/i.test(x));

// THE CORRECTION LETTER's leads go first (src/outreach/fixLetter.ts, ADR-0508): a selected correction waits for its
// town's current set, and it is never in the main plan's list the chain passes — without this it would wait forever.
// A DB without migration 0161 (no fix_letter table) simply adds nothing.
if (leadsFile) {
  try {
    const fix = psql(`select case when to_regclass('public.fix_letter') is null then '' else (select coalesce(string_agg(lead_id::text, ' '), '') from fix_letter where status = 'selected') end;`)
      .split(/\s+/)
      .filter((x) => /^[0-9a-f-]{36}$/i.test(x));
    ids = [...new Set([...fix, ...ids])];
  } catch (e) {
    console.warn(`a javító levelek leadjei nem olvashatók: ${(e as Error).message.slice(0, 160)}`); // i18n-exempt: operator log
  }
}

// ONE TOWN A RUN FOR THE CHAIN'S ROWS WAITING FOR AN OPENING PICTURE WITH A SENDABLE ADDRESS (12-25, Production coordinator — the
// HU warm box sent 1 of its 20 on 12-24): a row the chain regenerated with no own photo, no town picture and no library landscape
// in reach is held „lánc-utánpótlás: nyitóképre vár” (chainSupply.REGEN_NO_HERO_NOTE) and wakes only when a picture source
// changes — its town's set is the one this step makes. It is never in the main plan's list the chain passes (fo-cand.sql leaves
// out every lead with a dispatch row), and the plans' bare-lead list below comes after that list, so with 0–6 towns a run its
// towns were not reached. Measured on prod 12-25: 464 HU rows held so with a sendable address (rank 0), 82 of them in a town
// with no set at all; the run's 20 towns were all the main plan's (PT, 1–52 new leads each). The first place of every run goes
// to the town with the most such rows whose address may go out (the house's source floor; the same ranks as
// autoDispatch.sourceRankSql) and that has no current set; the rest of the run keeps the chain's order — the main plan's many
// new leads a town are not pushed back (a whole run of 1-lead villages would be: HU picks found a hero in 8 of 119 sets, 12-19..25).
const SOURCE_RANK_OF_LEAD = `(case
    when coalesce(l.raw->'contactEvidence'->>'kind', '') = 'requested' then -1
    when coalesce(l.raw->'contactEvidence'->>'kind', '') in ('own_site', 'own_domain', 'named_mailbox', 'named_site') then 0
    when coalesce(l.raw->'contactEvidence'->>'kind', '') = 'portal' then 2
    else 1 end)`;
const SOURCE_FLOOR = `coalesce((select btrim(s.value)::int from app_setting s where s.key = 'outreach_source_max_rank' and btrim(s.value) ~ '^-?[0-2]$'), 2)`;
/** The leads of the chain's rows waiting for an opening picture whose address may go out. */
let heroWaitSendable = new Set<string>();
/** The run's leads without them — the chain's order is built from these alone. */
let chainIds: Set<string> | null = null;
if (leadsFile) {
  try {
    heroWaitSendable = new Set(
      psql(`select coalesce(string_agg(distinct d.lead_id::text, ' '), '') from outreach_dispatch d join lead l on l.id = d.lead_id
           where d.status = 'held' and d.note like 'lánc-utánpótlás: nyitóképre vár%' and ${SOURCE_RANK_OF_LEAD} <= ${SOURCE_FLOOR};`)
        .split(/\s+/)
        .filter((x) => /^[0-9a-f-]{36}$/i.test(x))
        .map((x) => x.toLowerCase()),
    );
    chainIds = new Set(ids.map((x) => x.toLowerCase()));
    ids = [...new Set([...ids, ...heroWaitSendable])];
  } catch (e) {
    console.warn(`a nyitóképre váró lánc-sorok leadjei nem olvashatók: ${(e as Error).message.slice(0, 160)}`); // i18n-exempt: operator log
  }
}

// THE TOWN BEFORE ANY FALLBACK (coordinator 12-02, the fixer cit36a0a5b8's measurement: 62 of 262 waiting base-hero leads had
// NO town set — the town way was never tried, still a library landscape opened their page): the leads of the waiting plans
// that have neither an own photo nor a town picture go into this run too, their towns are picked first, and a new set marks
// those plans for the re-pick (townRepickDue → mockRefresh) — a library landscape never opens a page (mockPhotoGate).
if (leadsFile) {
  try {
    const bare = psql(`select coalesce(string_agg(distinct a.lead_id::text, ' '), '') from mock_artifact a
        where a.status <> 'rejected' and a.inputs->'siteData'->'townPhoto' is null
          and coalesce(jsonb_array_length(case when jsonb_typeof(a.inputs->'siteData'->'photos') = 'array' then a.inputs->'siteData'->'photos' end), 0) = 0
          and exists (select 1 from outreach_dispatch d where d.lead_id = a.lead_id and d.status in ('queued', 'held'));`)
      .split(/\s+/)
      .filter((x) => /^[0-9a-f-]{36}$/i.test(x));
    ids = [...new Set([...ids, ...bare])];
    for (const x of bare) chainIds?.add(x.toLowerCase());
  } catch (e) {
    console.warn(`a kép nélküli várakozó tervek leadjei nem olvashatók: ${(e as Error).message.slice(0, 160)}`); // i18n-exempt: operator log
  }
}

interface LeadRow {
  id: string;
  city: string;
  country: string;
  lat: number | null;
  lng: number | null;
}
let leads: LeadRow[];
let sets: { country: string; k: string; v: number; t: string; h: number; city: string; lat: number | null; lon: number | null; age: number; retried: boolean }[];
try {
  leads = JSON.parse(
    psql(`select coalesce(json_agg(x), '[]') from (
      select l.id, l.raw->>'city' as city, cy.iso2 as country, l.lat, l.lng
        from lead l
        join country cy on (cy.iso2 = ${LEAD_CC} or cy.aliases ? ${LEAD_CC})
       where btrim(coalesce(l.raw->>'email', '')) <> ''
         and l.contact_block_at is null
         and l.lifecycle_status not in ('disqualified', 'terminated')
         and coalesce(l.raw->>'city', '') <> ''
         and l.name !~* ${dq(CLOSED_NAME_SQL_PATTERN)}
         and ${OWN_PHOTOS} < ${DEFAULT_MIN_OWN_PHOTOS}
         ${ids.length ? `and l.id in (${ids.map((i) => `'${i}'`).join(",")})` : ""}
    ) x;`).trim() || "[]",
  ) as LeadRow[];
  sets = JSON.parse(psql(`select coalesce(json_agg(json_build_object('country', country, 'k', city_key, 'v', version, 't', threshold, 'h', jsonb_array_length(heroes), 'city', city, 'lat', lat, 'lon', lon, 'age', extract(epoch from now() - picked_at) / 3600, 'retried', stats ? 'noneRetry')), '[]') from town_photo_set;`).trim() || "[]");
} catch (e) {
  console.error(`a(z) ${DB} adatbázis nem olvasható: ${(e as Error).message.slice(0, 200)}`); // i18n-exempt: operator log
  process.exit(2);
}

const currentSets = sets.filter((s) => s.v === TOWN_PICK_VERSION && s.t === TOWN_PICK_THRESHOLD);
const current = new Set(currentSets.map((s) => `${s.country}|${s.k}`));
const noHero = new Set(currentSets.filter((s) => !s.h).map((s) => `${s.country}|${s.k}`));

// the set-aside file: keep only this pick version's lines
const TAG = `${TOWN_PICK_VERSION}/${TOWN_PICK_THRESHOLD}`;
const REASON_NONE = "nincs jó kép: se a település, se a környék (saját ország), se a régió — nem küldjük ki"; // i18n-exempt: operator log
const REASON_NAME = "érvénytelen településnév: ilyen nevű település nincs a lead közelében, és a koordinátán sem azonosítható"; // i18n-exempt: operator log
const skipLines = new Map<string, string>(); // lead id → line
if (skipFile && existsSync(skipFile)) {
  for (const line of readFileSync(skipFile, "utf8").split("\n")) {
    const f = line.split("\t");
    if (f.length >= 6 && f[4] === TAG) skipLines.set(f[0]!, line);
  }
}
// A TOWN THAT HAS A HERO NOW keeps none of its leads aside (12-18: Siófok 30, Hajdúszoboszló 29, Zagreb 18 leads sat in the file
// as „nincs jó kép” while the town's current set held a hero — an upgrade re-pick found it, and nothing took the lines back,
// so the chain's waiting list left those leads out for good). Every run: a „none” line whose town's current set has a hero
// is dropped, and the lead comes back to the waiting list.
let unSetAside = 0;
for (const [id, line] of skipLines) {
  const f = line.split("\t");
  const k = `${f[1]}|${townKey(f[2]!)}`;
  if (f[3] === REASON_NONE && current.has(k) && !noHero.has(k)) {
    skipLines.delete(id);
    unSetAside++;
  }
}
const setAside = (l: { id: string; country: string }, town: string, why: string): void => {
  if (!skipLines.has(l.id)) skipLines.set(l.id, [l.id, l.country, town, why, TAG, new Date().toISOString().slice(0, 10)].join("\t"));
};
const byId = new Map<string, LeadRow>();
const towns = new Map<string, { city: string; country: string; lats: number[]; lons: number[]; leads: number; first: number; ids: string[] }>();
const pos = new Map(ids.map((id, i) => [id.toLowerCase(), i] as const));
if (ids.length) leads.sort((a, b) => (pos.get(a.id.toLowerCase()) ?? 1e9) - (pos.get(b.id.toLowerCase()) ?? 1e9));
for (const [i, l] of leads.entries()) {
  const name = townName(l.city);
  if (!name || !l.country) continue;
  const k = `${l.country}|${townKey(name)}`;
  if (noHero.has(k)) setAside(l, name, REASON_NONE);
  if (current.has(k)) continue;
  byId.set(l.id, l);
  const e = towns.get(k) ?? { city: name, country: l.country, lats: [], lons: [], leads: 0, first: i, ids: [] };
  e.leads++;
  e.ids.push(l.id);
  if (l.lat != null && l.lng != null) {
    e.lats.push(Number(l.lat));
    e.lons.push(Number(l.lng));
  }
  towns.set(k, e);
}
// A BIG TOWN WITH NO HERO, ONCE MORE THE NEXT DAY (12-18, coordinator — Vila Nova de Milfontes, 28 waiting leads: the prod pick
// at 06:27 ended with no hero after 35 judge calls, the same pick on dev at 08:20 gave the church in 239 s — the judge's verdict
// on a borderline picture is not stable, and one „none” set aside every lead of the town for good). A current set with no hero,
// at least NONE_RETRY_MIN_LEADS leads set aside under it, picked ≥ NONE_RETRY_AFTER_H ago and never retried goes to the judge
// ONCE more (the caches make it minutes); the new set carries stats.noneRetry, so it is never retried again. One a run.
const NONE_RETRY_MIN_LEADS = 10;
const NONE_RETRY_AFTER_H = 20;
const noneRetry = (() => {
  const byTown = new Map<string, string[]>();
  for (const [id, line] of skipLines) {
    const f = line.split("\t");
    if (f[3] !== REASON_NONE) continue;
    const k = `${f[1]}|${townKey(f[2]!)}`;
    byTown.set(k, [...(byTown.get(k) ?? []), id]);
  }
  return currentSets
    .filter((s) => !s.h && !s.retried && s.age >= NONE_RETRY_AFTER_H && s.lat != null && s.lon != null && (byTown.get(`${s.country}|${s.k}`)?.length ?? 0) >= NONE_RETRY_MIN_LEADS)
    .map((s) => ({ city: s.city, country: s.country, lat: Number(s.lat), lon: Number(s.lon), leads: byTown.get(`${s.country}|${s.k}`)!.length, ids: byTown.get(`${s.country}|${s.k}`)!, retry: true }))
    .sort((a, b) => b.leads - a.leads)[0];
})();
const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? NaN;
/** The chain's order, countries interleaved: the 1st town of each country (by its first lead), then the 2nd … */
function fairOrder<T extends { country: string; first: number }>(xs: T[]): T[] {
  const by = new Map<string, T[]>();
  for (const x of [...xs].sort((a, b) => a.first - b.first)) by.set(x.country, [...(by.get(x.country) ?? []), x]);
  const queues = [...by.values()].sort((a, b) => a[0]!.first - b[0]!.first);
  const out: T[] = [];
  for (let r = 0; out.length < xs.length; r++) for (const q of queues) if (q[r]) out.push(q[r]!);
  return out;
}
const waiting = [...towns.values()].filter((t) => t.lats.length);
// NEW MARKET FIRST (12-17, coordinator — the gallery's / the main plan's rule for a newly opened country): a country with fewer
// than NEW_MARKET_SETS town sets is a new market; its waiting towns go to the front (in the chain's order), so its first
// plans do not wait behind the home markets' towns. Measured 12-17: PT (opened 12-16 22:32) had 0 sets, HU 543, HR 327.
const NEW_MARKET_SETS = 30;
const setsPer = new Map<string, number>();
for (const s of sets) setsPer.set(s.country, (setsPer.get(s.country) ?? 0) + 1);
const newMarket = (c: string): boolean => (setsPer.get(c) ?? 0) < NEW_MARKET_SETS;
const inChain = chainIds ? waiting.filter((t) => t.ids.some((id) => chainIds!.has(id.toLowerCase()))) : waiting;
const ordered = ids.length ? fairOrder(inChain) : inChain.sort((a, b) => b.leads - a.leads || a.city.localeCompare(b.city));
// the chain's picture-waiting town with the most sendable rows takes the first place (ONE TOWN A RUN …, above)
const heroWaitTown = waiting
  .map((t) => ({ t, n: t.ids.filter((id) => heroWaitSendable.has(id.toLowerCase())).length }))
  .filter((x) => x.n > 0)
  .sort((a, b) => b.n - a.n || a.t.first - b.t.first)[0]?.t;
const todo = [...(heroWaitTown ? [heroWaitTown] : []), ...[...ordered.filter((t) => newMarket(t.country)), ...ordered.filter((t) => !newMarket(t.country))].filter((t) => t !== heroWaitTown)]
  .slice(0, limit)
  .map((t) => ({ city: t.city, country: t.country, lat: median(t.lats), lon: median(t.lons), leads: t.leads, ids: t.ids, retry: false }));

// A TOWN THAT OUTLASTED THE RUN GOES LAST (12-17, coordinator — PT: no town finished 14:40–19:00; Grândola alone takes
// 28 min, 699 CLIP runs, 17 judge calls; the reserved towns + upgrades start whatever the clock says, the chain's hard cap
// (telepkep.sh: budget + 20 min) killed the run inside the first town, and the next run started with the SAME town again —
// the queue never moved). The town being picked is written to <skip-file>.inflight.json; a run that finds it there (its
// predecessor died inside that town) counts a strike for it, and a town with strikes goes behind every other one (fewest
// strikes first) — the rest of the queue flows, the long town comes back to the front once the shorter ones are done.
// A finished town loses its strikes. One strike: the town first runs once more ALONE (12-18, see the run order below).
const inflightFile = skipFile ? `${skipFile.replace(/\.tsv$/, "")}.inflight.json` : null;
/** A town killed this many seconds or more into the run only started late — no strike (it comes first next run anyway). */
const STRIKE_STARTED_WITHIN_S = 600;
const runT0 = Date.now();
const inflight: { now: Record<string, number>; strikes: Record<string, number> } = (() => {
  try {
    const j = inflightFile && existsSync(inflightFile) ? JSON.parse(readFileSync(inflightFile, "utf8")) : null;
    return { now: j?.now && typeof j.now === "object" ? j.now : {}, strikes: j?.strikes ?? {} };
  } catch {
    return { now: {}, strikes: {} };
  }
})();
if (!check) {
  for (const [key, into] of Object.entries(inflight.now)) {
    if (into >= STRIKE_STARTED_WITHIN_S) continue;
    inflight.strikes[key] = (inflight.strikes[key] ?? 0) + 1;
    console.log(`⏱ ${key}: az előző kör elején indult, és az időkorlát előtt nem végzett vele (${inflight.strikes[key]}×) — ${inflight.strikes[key] === 1 ? "most egyedül, a kör elején" : "a sor végére kerül"}`); // i18n-exempt: operator log
  }
  inflight.now = {};
}
const saveInflight = (): void => {
  if (inflightFile && !check) writeFileSync(inflightFile, JSON.stringify(inflight));
};
saveInflight();
const strikesOf = (country: string, city: string): number => inflight.strikes[`${country}:${city}`] ?? 0;
todo.sort((a, b) => strikesOf(a.country, a.city) - strikesOf(b.country, b.city)); // stable: the chain's order otherwise
/** Run one town's work with the in-flight mark (see above). */
async function marked(country: string, city: string, work: () => Promise<void>): Promise<void> {
  const key = `${country}:${city}`;
  inflight.now[key] = Math.round((Date.now() - runT0) / 1000);
  saveInflight();
  console.log(`▶ ${city} (${country})`); // i18n-exempt: operator log
  await work();
  delete inflight.now[key];
  delete inflight.strikes[key];
  saveInflight();
}
/**
 * TOWNS IN PARALLEL (12-17, same measurement): a town's time is mostly the subscription judge's answer (Grândola: 3 min of
 * CLIP, 21 min for 17 judge calls) — waiting, not work. PARALLEL towns run at once (--parallel, default 2), each its own
 * pick; the budget is checked when a town starts, as before.
 */
const PARALLEL = Math.max(1, Number(val("--parallel") ?? 2) || 1);
async function inParallel<T>(xs: readonly T[], work: (x: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(PARALLEL, xs.length) }, async () => {
    while (i < xs.length) await work(xs[i++]!);
  }));
}

// THE UPGRADE LIST: towns whose set predates the crop rules and whose plans wait (see the header).
interface UpgradeRow {
  country: string;
  k: string;
  city: string;
  lat: number;
  lon: number;
  plans: number;
  /** rules 10: the town's leads with a live plan (the heroes it needs: ⌈leads / 3⌉), its stored heroes, the set's rules */
  leads?: number;
  heroes?: number;
  rules?: number;
  approved?: number;
  blocked?: number;
  /** rules 12: heroes judged under an older criteria version (townJudge.JUDGE_VERSION). */
  stale?: number;
}
let upgrades: UpgradeRow[] = [];
if (upgradeMax > 0) {
  try {
    const rows = JSON.parse(
      psql(`select coalesce(json_agg(x), '[]') from (
        select tps.country, tps.city_key as k, tps.city, tps.lat, tps.lon, count(distinct a.id) as plans,
               count(distinct a.lead_id) as leads, jsonb_array_length(tps.heroes) as heroes, coalesce((tps.stats->>'rules')::int, 0) as rules,
               (select count(*) from jsonb_array_elements(coalesce(tps.heroes, '[]'::jsonb)) h where coalesce((h->>'judgeV')::int, 0) < ${JUDGE_VERSION}) as stale,
               count(distinct a.id) filter (where a.inputs ? 'ownerApproval') as approved,
               -- 12-13 (coordinator): every plan whose row waits for a picture counts, not only the owner-approved ones
               count(distinct a.id) filter (where exists (select 1 from outreach_dispatch d2
                 where d2.lead_id = a.lead_id and d2.status = 'held' and d2.note like '%nyitóképre vár%')) as blocked
          from town_photo_set tps
          -- …or a base-hero page of the town (brief hero-kopar-szikla-vis, 12-01: its barren town hero left — mockRefresh.markBarrenHeroPlans)
          -- …or (rules 8, 12-05) a plan with no town picture at all, of a town whose set came out empty (the where clause below;
          -- one join key — an OR in the join condition took the query from 1 s to over 100 s on prod)
          join mock_artifact a on coalesce(a.inputs->'siteData'->'townPhoto'->>'city', case when a.inputs->>'baseHero' = 'true' or a.inputs ? 'barrenHero' or a.inputs->'siteData'->'townPhoto' is null then coalesce(a.inputs->'siteData'->>'city', a.inputs->'siteData'->'place'->>'city') end) = tps.city and a.status <> 'rejected'
          join lead l on l.id = a.lead_id
          join country cy on (cy.iso2 = ${LEAD_CC} or cy.aliases ? ${LEAD_CC})
         where cy.iso2 = tps.country
           and (a.inputs->'siteData'->'townPhoto' is not null or a.inputs->>'baseHero' = 'true' or a.inputs ? 'barrenHero' or jsonb_array_length(tps.heroes) = 0)
           and tps.version = ${TOWN_PICK_VERSION} and tps.threshold = ${dq(TOWN_PICK_THRESHOLD)}
           -- the crop rules (7) re-pick every older set; rules 8 / 9 only an EMPTY set (rules 9, 12-06: the judge now takes every
           -- scored town picture and a crop variant before a town is left empty — measured 12-06: all 459 waiting rows' towns
           -- held an empty current set, 3 of them with 66 / 35 / 36 pictures never scored)
           -- rules 10 (coordinator 12-06): a set with fewer heroes than its live leads need (⌈leads / 3⌉ — the town picture's
           -- ceiling) or of an island town (the island rule) — filtered below, the island needs the shore map
           and coalesce((tps.stats->>'rules')::int, 0) < ${TOWN_PICK_RULES}
           and tps.lat is not null and tps.lon is not null
           and exists (select 1 from outreach_dispatch d where d.lead_id = a.lead_id and d.status in ('queued', 'held'))
         group by 1, 2, 3, 4, 5
      ) x;`).trim() || "[]",
    ) as UpgradeRow[];
    const due = (r: UpgradeRow): boolean => {
      const rules = Number(r.rules ?? 0);
      const heroes = Number(r.heroes ?? 0);
      if (rules < 7 || (rules < 9 && heroes === 0)) return true;
      // rules 12 (12-08): a hero judged under older criteria (a crane / scaffolding / big sign was not refused) is judged again
      if (rules < 12 && Number(r.stale ?? 0) > 0) return true;
      // rules 13 (12-10, owner: a proven picture of the town opens every lead of it): every town with a waiting plan is picked
      // again under the proven-picture rules (its category tree, its articles' pictures)
      if (rules < 13) return true;
      // rules 14 (12-11 Siófok: 536 candidates, 0 heroes): a picture whose coordinate / title ties it to the town is proven too;
      // a town still without a hero is picked again
      if (rules < 14 && heroes === 0) return true;
      return heroes < Math.ceil(Number(r.leads ?? 0) / 3) || (shoreMapLoaded() && islandAt(Number(r.lat), Number(r.lon)) !== null);
    };
    rows.splice(0, rows.length, ...rows.filter(due));
    // --cities a,b,c (12-11, coordinator: the rules-13 re-pick starts with the big cities): only these towns
    const only = (val("--cities") ?? "").split(",").map((x) => x.trim().toLocaleLowerCase()).filter(Boolean);
    if (only.length) rows.splice(0, rows.length, ...rows.filter((r) => only.includes(r.city.toLocaleLowerCase())));
    // --shard i/n (12-11, the rules-13 re-pick of ~600 towns): parallel runs take disjoint towns (a stable hash of the town key)
    const shard = /^(\d+)\/(\d+)$/.exec(val("--shard") ?? "");
    if (shard) {
      const [i, n] = [Number(shard[1]), Number(shard[2])];
      const h = (k: string): number => [...k].reduce((a, c) => (a * 31 + c.codePointAt(0)!) >>> 0, 7);
      rows.splice(0, rows.length, ...rows.filter((r) => h(`${r.country}:${r.k}`) % n === i));
    }
    // most waiting plans first, the countries interleaved (a small market is not crowded out by the home market)
    // the towns of owner-approved plans held for an opening picture first, then of owner-approved plans (12-05: their page is
    // the owner's word, it must not wait), then the most plans
    const ranked = rows.sort((a, b) => Number(b.blocked ?? 0) - Number(a.blocked ?? 0) || Number(b.approved ?? 0) - Number(a.approved ?? 0) || b.plans - a.plans || a.city.localeCompare(b.city)).map((r, i) => ({ ...r, first: i }));
    // 12-13 (coordinator): strictly by waiting rows — the country round-robin put an 8-plan Croatian town before an 80-plan one
    upgrades = ranked.slice(0, upgradeMax);
  } catch (e) {
    console.warn(`a frissítendő települések nem olvashatók: ${(e as Error).message.slice(0, 160)}`); // i18n-exempt: operator log
  }
}

upgrades.sort((a, b) => strikesOf(a.country, a.city) - strikesOf(b.country, b.city));

// A SILENT MISS IS AN ALARM (coordinator 2026-11-29): the chain passed waiting leads, and none of them is one this script
// would gather for — the two selections have drifted apart (or the leads changed since); say so loudly, every run.
if (ids.length && !leads.length) {
  console.log(`🚨 RIASZTÁS: a lánc ${ids.length} településképre váró leadet adott, a gyűjtő egyiket sem ismeri fel (e-mail / kevés kép / ország) — a várólista és a gyűjtő feltétele elcsúszott`); // i18n-exempt: operator log
}
console.log(`[${DB}] ${leads.length} e-mailes, kevés képes lead · ${towns.size} település vár válogatásra · most: ${todo.length}${upgradeMax ? ` · vágat-szabály frissítés: ${upgrades.length}` : ""}${check ? " (--check: nincs írás)" : ""}`); // i18n-exempt: operator log
if (check) {
  for (const t of todo) console.log(`  ${t.leads}\t${t.city} (${t.country})`); // i18n-exempt: operator log
  for (const u of upgrades) console.log(`  ↻ ${u.plans} terv\t${u.city} (${u.country})`); // i18n-exempt: operator log
  if (unSetAside) console.log(`  ⤺ ${unSetAside} félretett lead vissza: a településének már van hőse`); // i18n-exempt: operator log
  if (noneRetry) console.log(`  ↺ ${noneRetry.leads} félretett lead\t${noneRetry.city} (${noneRetry.country}) — másnap egyszer újra`); // i18n-exempt: operator log
  process.exit(0);
}

const sum = { towns: 0, good: 0, none: 0, failed: 0, judgeCalls: 0, judgeCostUsd: 0, seconds: 0, left: 0, badName: 0, fixed: 0 };
const fold = (x: string): string => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
/** The town-name rule: a name OSM does not know near the leads → per lead its real settlement, or set aside. */
async function nameOk(t: (typeof todo)[number]): Promise<boolean> {
  if ((await settlementNamed(t.city, t.country, t.lat, t.lon)) !== false) return true; // known, or OSM did not answer
  sum.badName++;
  for (const id of t.ids) {
    const l = byId.get(id)!;
    const lat = Number(l.lat);
    const lon = Number(l.lng);
    const at = l.lat == null || l.lng == null ? null : await settlementAtPoint(lat, lon);
    const real = at ? townName(at) : null; // „Grad Virovitica” → „Virovitica” (the same cleaning as the key)
    if (real && fold(real) !== fold(t.city) && (await settlementNamed(real, t.country, lat, lon)) === true) {
      psql(`update lead set raw = jsonb_set(jsonb_set(raw, '{cityFromSource}', to_jsonb(raw->>'city')), '{city}', to_jsonb(${dq(real)}::text)) where id = '${id}' and raw->>'city' = ${dq(l.city)};`);
      sum.fixed++;
      console.log(`↺ városnév javítva: „${l.city}” → „${real}” (${t.country}, lead ${id.slice(0, 8)}) — a következő körben a valódi településével jön`); // i18n-exempt: operator log
    } else {
      setAside(l, t.city, REASON_NAME);
      console.log(`⊘ „${l.city}” (${t.country}, lead ${id.slice(0, 8)}): ${REASON_NAME}`); // i18n-exempt: operator log
    }
  }
  return false;
}
const per = new Map<string, { good: number; none: number }>();
// THE UPGRADE: a new pick under the crop rules, then the town's plans are marked for the re-pick (mockRefresh).
let upgraded = 0;
const upgradeOne = async (u: UpgradeRow): Promise<void> => {
  try {
    const before = JSON.parse(psql(`select coalesce(heroes, '[]'::jsonb) from town_photo_set where country = ${dq(u.country)} and city_key = ${dq(u.k)};`).trim() || "[]") as TownPick[];
    // rules 12: the heroes judged under older criteria go back to the judge first (pickTownPhotos prior) — never kept unjudged
    const prior = before.filter((h) => Number(h.judgeV ?? 0) < JUDGE_VERSION).map((h) => ({ title: h.title, tier: h.tier }));
    let r = await pickTownPhotos({ city: u.city, country: u.country, lat: u.lat, lon: u.lon, lang: langForCountry(u.country) ?? "en", heroesWant: Math.ceil(Number(u.leads ?? u.plans) / 3), prior });
    // rules 10 (12-07, blind run: Eger, Kecskemét, Mezőkövesd, Brela, Makarska held 1 hero each and came out EMPTY on the
    // re-pick — the judge's verdict on the same pictures is not stable): a set already judged under the crop rules (rules ≥ 7)
    // keeps its heroes the new pick does not repeat — they passed the same bar — unless the island rule now refuses them; the
    // re-pick only ADDS heroes for the ceiling (⌈leads / 3⌉), it never empties a town
    if (Number(u.rules ?? 0) >= 7 && !r.stats.judgeError) {
      const oldHeroes = before.filter((h) => Number(h.judgeV ?? 0) >= JUDGE_VERSION);
      const island = shoreMapLoaded() ? islandAt(Number(u.lat), Number(u.lon)) : null;
      const have = new Set(r.heroes.map((h) => h.pageUrl));
      const keep = oldHeroes.filter((h) => !have.has(h.pageUrl) && !(shoreMapLoaded() && typeof h.lat === "number" && typeof h.lon === "number" && islandAt(h.lat, h.lon) !== island));
      if (keep.length) {
        r = { ...r, heroes: [...r.heroes, ...keep], ...(r.heroes.length ? {} : { tier: keep[0]!.tier }) };
        console.log(`  ↳ ${u.city}: ${keep.length} korábbi (vágat-szabállyal már elfogadott) hős megmarad`); // i18n-exempt: operator log
      }
    }
    if (r.stats.judgeError || (!r.heroes.length && r.stats.sourceError)) {
      // no verdict (the subscription's limit, a broken answer): the old set stays — a later run tries again
      console.log(`✗ ↻ ${u.city} (${u.country}): ${r.stats.judgeError ?? r.stats.sourceError} — a régi készlet marad`); // i18n-exempt: operator log
      sum.failed++;
      return;
    }
    psql(
      townSetUpsertSql(townSetValues({ city: u.city, country: u.country, lat: u.lat, lon: u.lon }, r, "chain")) +
        `\nupdate mock_artifact a set inputs = a.inputs || '{"townRepickDue": true}'::jsonb
           from lead l join country cy on (cy.iso2 = ${LEAD_CC} or cy.aliases ? ${LEAD_CC})
          where l.id = a.lead_id and cy.iso2 = ${dq(u.country)} and a.status <> 'rejected'
            and (coalesce(a.inputs->'siteData'->'townPhoto'->>'city', case when a.inputs->>'baseHero' = 'true' or a.inputs ? 'barrenHero' then a.inputs->'siteData'->>'city' end) = ${dq(u.city)}
                 or (a.inputs->'siteData'->'townPhoto' is null and coalesce(a.inputs->'siteData'->>'city', a.inputs->'siteData'->'place'->>'city') = ${dq(u.city)}));`,
    );
    upgraded++;
    sum.judgeCalls += r.stats.judgeCalls ?? 0;
    sum.judgeCostUsd += r.stats.judgeCostUsd ?? 0;
    sum.seconds += r.stats.seconds;
    console.log(`↻ ${u.city} (${u.country}, ${u.plans} terv): vágat-szabállyal újraválasztva — ${r.tier} · ${r.heroes.length} „jó” hero · a tervek újraválasztásra jelölve`); // i18n-exempt: operator log
  } catch (e) {
    sum.failed++;
    console.log(`✗ ↻ ${u.city} (${u.country}): ${(e as Error).message.slice(0, 160)} — a következő körben újra`); // i18n-exempt: operator log
  }
};
// RESERVED PLACES (12-05, coordinator: „vágat-szabállyal frissítve 0/6” round after round — the just-in-time towns used up
// the time budget, an owner-approved Kaposvár plan waited on its empty set): the first UPGRADE_RESERVED towns of the
// upgrade list are re-picked BEFORE the just-in-time towns, every run; the rest after them, inside the budget
// …and the just-in-time towns keep RESERVED places too (12-17, coordinator: „miért 0 készült PT-re?”): the two reserved
// upgrades took 25–40 min a run (a re-pick of a town with many plans), the budget was gone before the first new town —
// 11 of the last 12 prod runs made 0 new towns in ANY country (telepkep.log 12-17). The first JIT_RESERVED waiting towns
// (new markets first, above) are picked BEFORE the reserved upgrades, every run; the rest stay inside the budget.
const UPGRADE_RESERVED = 2;
const JIT_RESERVED = 3;
let jit = 0;
const pickTown = async (t: (typeof todo)[number]): Promise<void> => {
  const lang = langForCountry(t.country) ?? "en";
  try {
    if (!(await nameOk(t))) return;
    const picked = await pickTownPhotos({ city: t.city, country: t.country, lat: t.lat, lon: t.lon, lang, heroesWant: Math.ceil(t.leads / 3) });
    const r = t.retry ? { ...picked, stats: { ...picked.stats, noneRetry: new Date().toISOString().slice(0, 10) } } : picked;
    // a source that did not answer (Wikimedia / Nominatim) is „not known”: no empty set is stored, no lead set aside
    if (!r.heroes.length && r.stats.sourceError) {
      sum.failed++;
      console.log(`🚨 RIASZTÁS ${t.city} (${t.country}): forrás nem válaszolt (${r.stats.sourceError}) — nem mentve, a következő körben újra`); // i18n-exempt: operator log
      return;
    }
    // a new set: the town's waiting plans without an own photo or a town picture take it (townRepickDue → mockRefresh)
    psql(
      townSetUpsertSql(townSetValues({ city: t.city, country: t.country, lat: t.lat, lon: t.lon }, r, "chain")) +
        (r.heroes.length
          ? `\nupdate mock_artifact a set inputs = a.inputs || '{"townRepickDue": true}'::jsonb
               where a.status <> 'rejected' and a.lead_id in (${t.ids.map((i) => `'${i}'`).join(",")})
                 and a.inputs->'siteData'->'townPhoto' is null;`
          : ""),
    );
    sum.towns++;
    if (r.heroes.length) {
      sum.good++;
      // the next-day retry found a hero: its set-aside leads come back to the chain's waiting list
      if (t.retry) for (const id of t.ids) skipLines.delete(id);
    } else {
      sum.none++;
      if (!t.retry) for (const id of t.ids) setAside(byId.get(id)!, t.city, REASON_NONE);
    }
    const pc = per.get(t.country) ?? { good: 0, none: 0 };
    if (r.heroes.length) pc.good++;
    else pc.none++;
    per.set(t.country, pc);
    sum.judgeCalls += r.stats.judgeCalls ?? 0;
    sum.judgeCostUsd += r.stats.judgeCostUsd ?? 0;
    sum.seconds += r.stats.seconds;
    console.log(`✓ ${t.city} (${t.country}, ${t.leads} lead): ${r.tier} · ${r.heroes.length} „jó” hero · bíró ${r.stats.judgeCalls ?? 0}× $${(r.stats.judgeCostUsd ?? 0).toFixed(3)}${r.stats.judgeError ? ` · ${r.stats.judgeError}` : ""} · ${r.stats.seconds} s`); // i18n-exempt: operator log
  } catch (e) {
    sum.failed++;
    console.log(`✗ ${t.city} (${t.country}): ${(e as Error).message.slice(0, 160)} — a következő körben újra`); // i18n-exempt: operator log
  }
};
// A STRUCK TOWN ONCE MORE, ALONE (12-18, PT: 7 towns struck — Vila Nova de Milfontes with 27 waiting leads, Monchique 7 —
// none finished: a struck town went behind the others, came back to the front a few runs later and was killed again,
// beside a parallel town). Measured: Vila Nova de Milfontes alone 1957 s (488 candidates, 380 CLIP runs, 24 judge calls,
// a hero), beside another town > 2700 s. So the town with exactly ONE strike and the most waiting leads runs FIRST in the next run, ALONE (its
// cached focus points and embeddings from the killed try make it shorter still); killed again (a second strike) it goes
// behind every other town as before. After it, the reserved towns and upgrades respect the time budget too.
if (noneRetry && !check) {
  console.log(`↺ ${noneRetry.country}:${noneRetry.city}: ${noneRetry.leads} lead várt jó kép nélkül — másnap egyszer újra a bíró elé`); // i18n-exempt: operator log
  await marked(noneRetry.country, noneRetry.city, () => pickTown(noneRetry));
}
const solo = todo.filter((t) => strikesOf(t.country, t.city) === 1).sort((a, b) => b.leads - a.leads)[0];
if (solo) {
  todo.splice(todo.indexOf(solo), 1);
  console.log(`⏱ ${solo.country}:${solo.city}: egyszer kifutott az időből — most egyedül, a kör elején`); // i18n-exempt: operator log
  await marked(solo.country, solo.city, () => pickTown(solo));
}
const inBudget = (): boolean => !solo || Date.now() - t0 < budgetMs;
const jitNow = inBudget() ? todo.slice(0, JIT_RESERVED) : [];
jit = jitNow.length;
await inParallel(jitNow, (t) => marked(t.country, t.city, () => pickTown(t)));
await inParallel(inBudget() ? upgrades.slice(0, UPGRADE_RESERVED) : [], (u) => marked(u.country, u.city, () => upgradeOne(u)));
await inParallel(todo.slice(jit), async (t) => {
  if (Date.now() - t0 >= budgetMs) {
    sum.left++;
    return;
  }
  await marked(t.country, t.city, () => pickTown(t));
});
await inParallel(upgrades.slice(UPGRADE_RESERVED), async (u) => {
  if (Date.now() - t0 >= budgetMs) {
    sum.left++;
    return;
  }
  await marked(u.country, u.city, () => upgradeOne(u));
});
if (skipFile) writeFileSync(skipFile, [...skipLines.values()].map((x) => x + "\n").join(""));
const perTxt = [...per].map(([c, v]) => `${c} ${v.good}/${v.good + v.none}`).join(" ");
console.log(`településkép [${DB}]: ${sum.towns} település${perTxt ? ` (${perTxt} jó)` : ""}${upgradeMax ? ` · vágat-szabállyal frissítve ${upgraded}/${upgrades.length}` : ""}${sum.left ? ` · időkeret: ${sum.left} a következő körre` : ""} · jó hero ${sum.good} · nincs jó ${sum.none}${sum.badName ? ` · rossz városnév ${sum.badName} (javítva ${sum.fixed} lead)` : ""}${unSetAside ? ` · visszavéve ${unSetAside} lead (a településnek már van hőse)` : ""}${skipFile ? ` · félretéve összesen ${skipLines.size} lead (${[...skipLines.values()].filter((x) => x.endsWith(new Date().toISOString().slice(0, 10))).length} ma)` : ""} · hiba ${sum.failed} · bíró ${sum.judgeCalls}× $${sum.judgeCostUsd.toFixed(3)} API-egyenérték · ${sum.seconds} s`); // i18n-exempt: operator log
process.exit(0);
