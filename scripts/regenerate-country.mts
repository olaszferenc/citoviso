// ONE COUNTRY'S WAITING OFFERS RE-RENDERED WITH THE TOWN'S CURRENT PICTURE (coordinator cit9b4690e3 2026-11-29, owner's
// request: after the town-picture rule fixes — 0c4982e7 / f44297d1 „v7” — every waiting HR offer, the owner's page and the
// chain's held rows, comes again with a town picture picked under the new rules, the owner's page rows first). General:
// any country, any later picker change.
//
// HOW — ON THE PATH ALREADY LIVE (829f79a5, no deploy needed): the dispatcher's refresh step (mockRefresh.refreshStaleQueue)
// re-renders a waiting plan in place whenever its town picture carries an old picker stamp (TOWN_PICK_STALE_SQL), taking the
// town's CURRENT set (townHero.townPhotosForMock), and puts the row back to the quality colleague (QA_WAIT_NOTE) → machine
// gate → owner's page. So this script:
//   ① picks AGAIN, on this box (CLIP + the subscription judge, $0), the set of every town of the chosen rows that was
//     picked before --since (default: f44297d1, the v7 rules) or under older rules than TOWN_PICK_RULES (the crop rules, 7) — the owner's page rows' towns first. A source that did not
//     answer, or a judge error, keeps the old set (retried next run).
//   ② right after EACH town (and once before the first), marks the plans of the rows whose towns now all have a fresh set: townPhoto.pick.version → „stale” and townRepickAt
//     removed (the refresh takes them at its next firing); the lead's SECOND plan also loses its current-generator stamp
//     (terhatasAt / renderGate), so the refresh re-renders the pair together (secondPlanOf → !current).
//   ②b A BAD PICTURE NEVER STAYS (coordinator 11-29): a row whose town has NO good hero under the new rules loses the
//     old town picture in the same run — townPhoto / townGallery are taken off its plans (kept in inputs.townPhotoDropped
//     for undo) and the row is held by the machine gate with the reason (GATE_HOLD_PREFIX: off the owner's page at once,
//     never sent). The live re-plan step (mockRefresh.replanUnfitQueue: a town-page plan with no town pick fails
//     DISPATCH_PHOTOS_OK_SQL) then takes the lead to the chain's fallback way (re-plan → the town step's fallback /
//     set aside with the reason), as for any plan without a usable picture.
//   ③ prints one summary line: towns re-picked / without a good hero / failed, rows marked, rows left out and why.
// No new mock, no new copy. ONLY rows waiting for the chain (mockRefresh.CHAIN_ROWS) of a lead with an e-mail: never a
// sent row, a rejected plan, a disqualified or contact-blocked lead. Rows held for another reason are listed, not touched.
// RESUMABLE: a town picked after --since is not picked again; a re-run marks only what is still unmarked.
// Long (a few minutes a town): --bg runs detached and prints the log path (~/rc-briefs/regenerate-country/<CC>-<time>.log).
//
//   CIT_DB=prod|dev npx tsx scripts/regenerate-country.mts --country HR [--status pending|waiting] [--since <ISO>] [--go [--bg]]
//     dry run (default, read only): the rows, their towns' state, what --go would do.
//     --status pending = only the rows on the owner's page (JÓVÁHAGYÁSRA VÁR); waiting (default) = every chain row.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, openSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { langForCountry } from "../src/i18n/lang.js";
import { pickTownPhotos, TOWN_PICK_RULES } from "../src/media/townPick.js";
import { townKey, townSetUpsertSql, townSetValues } from "../src/media/townPhotoSet.js";
import { APPROVAL_PENDING_NOTE, CHAIN_WAIT_NOTES, GATE_HOLD_PREFIX, QA_HOLD_PREFIX } from "../src/outreach/mockQaReview.js";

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
const country = String(val("--country") ?? "").trim().toUpperCase();
if (!/^[A-Z]{2}$/.test(country)) {
  console.error("--country XX kötelező (ISO-2)"); // i18n-exempt: operator log
  process.exit(2);
}
const status = val("--status") ?? "waiting";
if (status !== "pending" && status !== "waiting") {
  console.error("--status pending|waiting"); // i18n-exempt: operator log
  process.exit(2);
}
const go = args.includes("--go");
// f44297d1 (v7 rules) — a set picked before this is picked again
const since = new Date(val("--since") ?? "2026-11-29T13:32:24+01:00");
if (Number.isNaN(since.getTime())) {
  console.error("--since: ISO időpont kell"); // i18n-exempt: operator log
  process.exit(2);
}
if (go && args.includes("--bg")) {
  const dir = path.join(os.homedir(), "rc-briefs", "regenerate-country");
  mkdirSync(dir, { recursive: true });
  const log = path.join(dir, `${country}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "")}.log`);
  const fd = openSync(log, "a");
  const child = spawn(process.execPath, [...process.execArgv, process.argv[1]!, ...args.filter((a) => a !== "--bg")], { detached: true, stdio: ["ignore", fd, fd], env: process.env });
  child.unref();
  console.log(`háttérben fut (pid ${child.pid}) · napló: ${log}`); // i18n-exempt: operator log
  process.exit(0);
}

const SSH = ["-i", `${process.env.HOME}/.ssh/citoviso_hetzner`, "-o", "BatchMode=yes", "root@77.216.131.165"];
const DEV = ["-h", process.env.CIT_DEV_PGHOST ?? "/tmp", "-p", process.env.CIT_DEV_PGPORT ?? "5433", "-U", "postgres", "-d", process.env.CIT_DEV_PGDB ?? "citoviso_dev"];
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
// countryOf in SQL (src/country.ts): raw.country, else the scrape area's country — as town-photo-gather.mts
const LEAD_CC = `coalesce(nullif(upper(trim(l.raw->>'country')), ''), (select upper(sd.country) from scrape_run sr join scraper_definition sd on sd.id = sr.scraper_definition_id where sr.id = l.scrape_run_id))`;
const HAS_EMAIL = `(coalesce(btrim(l.raw->>'email'), '') <> '' or exists (select 1 from jsonb_array_elements_text(case when jsonb_typeof(l.raw->'otherEmails') = 'array' then l.raw->'otherEmails' else '[]'::jsonb end) oe where btrim(oe) <> ''))`;
// mockRefresh.CHAIN_ROWS in SQL
const CHAIN = `(d.status = 'queued' or d.note in (${CHAIN_WAIT_NOTES.map(dq).join(", ")}) or d.note like ${dq(`${QA_HOLD_PREFIX}%`)} or d.note like ${dq(`${GATE_HOLD_PREFIX}%`)})`;

interface Row {
  dispatch: string;
  lead: string;
  name: string;
  note: string | null;
  status: string;
  chain: boolean;
  pending: boolean;
  plans: { id: string; main: boolean; done: boolean; city: string | null; template: string | null }[];
}
const rows = JSON.parse(
  psql(`select coalesce(json_agg(x order by x.pending desc, x.queued_at), '[]') from (
    select d.id as dispatch, d.lead_id as lead, l.name, d.note, d.status, d.queued_at,
           ${CHAIN} as chain, coalesce(d.note = ${dq(APPROVAL_PENDING_NOTE)}, false) as pending,
           (select coalesce(json_agg(json_build_object('id', a.id, 'main', a.id = d.artifact_id, 'done', (coalesce(a.inputs->'siteData'->'townPhoto'->'pick'->>'version', '') = 'stale' or coalesce((a.inputs->>'townRepickAt')::timestamptz >= ${dq(since.toISOString())}::timestamptz, false)), 'city', a.inputs->'siteData'->'townPhoto'->>'city', 'template', a.inputs->'recipe'->>'template')), '[]')
              from mock_artifact a where a.lead_id = d.lead_id and a.status <> 'rejected' and a.path is not null
               and a.inputs->'siteData'->'townPhoto' is not null) as plans
      from outreach_dispatch d
      join lead l on l.id = d.lead_id
      join country cy on (cy.iso2 = ${LEAD_CC} or cy.aliases ? ${LEAD_CC})
     where cy.iso2 = ${dq(country)}
       and d.status in ('queued', 'held')
       and l.contact_block_at is null
       and l.lifecycle_status not in ('disqualified', 'terminated')
       and ${HAS_EMAIL}
  ) x;`).trim() || "[]",
) as Row[];

// the towns' sets: fresh = picked at/after --since
interface TownSet { k: string; city: string; lat: number; lon: number; fresh: boolean; heroes: number }
const readSets = (): Map<string, TownSet> =>
  new Map(
    (JSON.parse(psql(`select coalesce(json_agg(json_build_object('k', city_key, 'city', city, 'lat', lat, 'lon', lon, 'fresh', picked_at >= ${dq(since.toISOString())}::timestamptz and coalesce((stats->>'rules')::int, 0) >= ${TOWN_PICK_RULES}, 'heroes', jsonb_array_length(heroes))), '[]') from town_photo_set where country = ${dq(country)};`).trim() || "[]") as TownSet[]).map((x) => [x.k, x] as const),
  );
let sets = readSets();
const setOf = (city: string | null): TownSet | null => (city ? (sets.get(townKey(city)) ?? null) : null);

const chosen = rows.filter((r) => r.chain && (status === "waiting" || r.pending));
const skipped = rows.filter((r) => !r.chain);
console.log(`[${DB}] ${country} · várakozó sor: ${rows.length} · a láncon: ${rows.filter((r) => r.chain).length} (a lapon: ${rows.filter((r) => r.pending).length}) · más okkal tartva: ${skipped.length} · újraválasztás, ha a készlet ${since.toISOString()} előtti`); // i18n-exempt: operator log

// ① the towns picked before --since, the owner's page rows' towns first (chosen is ordered pending-first)
const needTowns: TownSet[] = [];
for (const r of chosen) for (const p of r.plans) {
  const s = setOf(p.city);
  if (s && !s.fresh && !needTowns.includes(s)) needTowns.push(s);
}
console.log(`① újraválasztandó település: ${needTowns.length}${needTowns.length ? ` (${needTowns.map((t) => t.city).join(", ")})` : ""}`); // i18n-exempt: operator log
const tsum = { picked: 0, none: 0, failed: 0 };
let mark = 0;
let marked = 0;
let already = 0;
let noHero = 0;
let noTown = 0;
const handled = new Set<string>();
const DROP_NOTE = `${GATE_HOLD_PREFIX} a település képe az új szabállyal nem nyitókép — a régi levéve, a lánc újratervezi (tartalék út)`;
const ids = (xs: readonly string[]): string => xs.map(dq).join(", ");

/**
 * ② AT ONCE, TOWN BY TOWN (coordinator 11-29: the owner kept seeing the old Makarska for 1.5 h while the run picked the
 * other 33 towns): every row whose towns are ALL fresh now is settled right away — marked for the live refresh, or its
 * old picture dropped — the owner's page rows first (chosen is ordered pending-first). Dry run: only counts.
 */
function settle(): void {
  for (const r of chosen) {
    if (handled.has(r.dispatch)) continue;
    if (!r.plans.length) {
      handled.add(r.dispatch);
      noTown++;
      continue;
    }
    const st = r.plans.map((p) => setOf(p.city));
    if (st.some((x) => !x || !x.fresh)) continue; // a town still to pick (or picking failed): a later pass / run
    handled.add(r.dispatch);
    if (st.some((x) => !x!.heroes)) {
      noHero++;
      console.log(`  ⚠ ${r.pending ? "LAP " : "lánc"} ${r.name.slice(0, 40)}: ${r.plans.map((p) => p.city).join(", ")} — az új szabállyal nincs jó kép → a régi lekerül, a kapu tartja, a lánc újratervezi (tartalék út)`); // i18n-exempt: operator log
      if (go) {
        psql(`begin;
          update mock_artifact set inputs = jsonb_set(inputs, '{siteData}', (inputs->'siteData') - 'townPhoto' - 'townGallery')
                   || jsonb_build_object('townPhotoDropped', jsonb_build_object('at', now()::text, 'townPhoto', inputs->'siteData'->'townPhoto', 'townGallery', inputs->'siteData'->'townGallery'))
            where id in (${ids(r.plans.map((p) => p.id))}) and status <> 'rejected' and inputs->'siteData'->'townPhoto' is not null;
          update outreach_dispatch set status = 'held', note = ${dq(DROP_NOTE)} where id = ${dq(r.dispatch)} and status in ('queued', 'held');
          commit;`);
      }
      continue;
    }
    // a re-run: plans already marked or already refreshed after --since are not sent round the chain again
    const todo = r.plans.filter((p) => !p.done);
    if (!todo.length) {
      already++;
      continue;
    }
    mark++;
    marked += todo.length;
    console.log(`  ${r.pending ? "LAP " : "lánc"} ${r.lead.slice(0, 8)} ${r.name.slice(0, 40).padEnd(40)} ${todo.map((p) => `${p.template}@${p.city}`).join(", ")}${go ? " → jelölve" : ""}`); // i18n-exempt: operator log
    if (go) {
      // the live refresh's own trigger (TOWN_PICK_STALE_SQL): an old picker stamp, no retry wait
      psql(`update mock_artifact set inputs = jsonb_set(inputs - 'townRepickAt', '{siteData,townPhoto,pick}', coalesce(inputs->'siteData'->'townPhoto'->'pick', '{}'::jsonb) || '{"version": "stale"}'::jsonb)
               where id in (${ids(todo.map((p) => p.id))}) and status <> 'rejected' and inputs->'siteData'->'townPhoto' is not null;`);
      // the second plan: not current any more → re-rendered with its pair (refreshStaleQueue → secondPlanOf → !current)
      const alts = todo.filter((p) => !p.main).map((p) => p.id);
      if (alts.length) psql(`update mock_artifact set inputs = inputs - 'terhatasAt' - 'renderGate' where id in (${ids(alts)}) and status <> 'rejected';`);
    }
  }
}

settle(); // the rows whose towns were already fresh — before the first pick
if (go) {
  const lang = langForCountry(country) ?? "en";
  for (const t of needTowns) {
    try {
      const r = await pickTownPhotos({ city: t.city, country, lat: Number(t.lat), lon: Number(t.lon), lang });
      if (r.stats.judgeError || (!r.heroes.length && (r.stats as { sourceError?: string }).sourceError)) {
        tsum.failed++;
        console.log(`  ✗ ${t.city}: ${r.stats.judgeError ?? (r.stats as { sourceError?: string }).sourceError} — a régi készlet marad, a következő futás újra`); // i18n-exempt: operator log
        continue;
      }
      psql(townSetUpsertSql(townSetValues({ city: t.city, country, lat: Number(t.lat), lon: Number(t.lon) }, r, "chain")));
      if (r.heroes.length) tsum.picked++;
      else tsum.none++;
      console.log(`  ✓ ${t.city}: ${r.tier} · ${r.heroes.length} „jó” hero · ${r.stats.seconds} s`); // i18n-exempt: operator log
    } catch (e) {
      tsum.failed++;
      console.log(`  ✗ ${t.city}: ${(e as Error).message.slice(0, 160)} — a következő futás újra`); // i18n-exempt: operator log
      continue;
    }
    sets = readSets();
    settle(); // this town's rows at once
  }
}
const oldTown = chosen.filter((r) => !handled.has(r.dispatch)).length;
for (const r of skipped.slice(0, 40)) console.log(`  · nem nyúlok hozzá (${r.status}): ${r.name.slice(0, 40)} — ${(r.note ?? "").slice(0, 80)}`); // i18n-exempt: operator log
const summary = `ÖSSZESÍTŐ ${country} [${DB}]: település újraválasztva ${tsum.picked}${tsum.none ? `, jó kép nélkül ${tsum.none}` : ""}${tsum.failed ? `, hiba ${tsum.failed}` : ""} (kellett ${needTowns.length}) · jelölt sor ${mark} (${marked} terv)${already ? ` · már frissítve ${already} sor` : ""} · régi kép levéve, tartalék útra ${noHero} sor · kimaradt: régi készletű település ${oldTown} sor, településkép nélküli ${noTown} sor, más okkal tartva ${skipped.length} sor`;
if (!go) {
  console.log(summary.replace("ÖSSZESÍTŐ", "SZÁRAZ")); // i18n-exempt: operator log
  console.log("(száraz futás — a --go választ újra és jelöl)"); // i18n-exempt: operator log
  process.exit(0);
}
console.log("✓ a jelölt terveket a kiküldő időzítő frissítő lépése (élesen fut) helyben újrarendereli, a sor a minőségi kollégán és a gépi kapun át megy vissza a lapra; a levett képű sorokat az újratervező lépés a tartalék útra viszi"); // i18n-exempt: operator log
console.log(summary); // i18n-exempt: operator log
process.exit(0);
