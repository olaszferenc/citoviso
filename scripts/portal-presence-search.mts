/**
 * PORTÁL-JELENLÉT KERESÉSSEL — Szállás.hu / Airbnb / Booking, a kiküldési sor ELŐTT haladva, $0
 * (ADR-0538 4. pont, brief booking-port-l-20261202).
 *
 * MIÉRT: a Booking-jelenlét az oldaltérképből jön (portal-presence-booking.mts), de a Szállás.hu
 * oldaltérképe robotvédelem mögött van, az Airbnb címeiben pedig nincs név — ezekhez leadenként egy
 * webes keresés kell. A meglévő portál-olvasó (enrichPortal) a Booking- és Airbnb-találatot eldobja,
 * mert az oldalt nem tudja beolvasni; a JELENLÉTHEZ viszont maga a találat elég, ha a címében/kivonatában
 * a szállás neve (és lehetőleg a települése) áll.
 *
 * A keresés lassú (a kulcs nélküli böngészős kereső ~80 lead/óra, ADR-0463), ezért nem az egész állományt
 * futtatjuk előre, hanem SORRENDBEN, a kiküldés előtt:
 *   1. a kiküldési sorban álló (outreach_dispatch queued)   2. a tartott (held)
 *   3. kész mockos, még nem kiküldött                          4. a többi e-mail-címes, nem kiküldött lead
 *   5. regiszteres országban (src/scraper/registers/list.ts) az e-mail NÉLKÜLI lead, a honlap nélküli elöl — ott az
 *      adatlap kiírt licencszáma vezet a regiszter-adatlapig és a címig (koordinátor 2026-12-16, PT); csak a maradék keretből
 * A KÉRDÉS a vendég keresése (tulaj 2026-12-03): „<szállásnév> <település>” — a portálon kiválasztott szállást
 * így keresi meg a Google-ben. Ugyanabból a találati oldalból két dolog lesz: a portál-jelenlét (hits) és a
 * SORREND (`serp`: ki áll elöl — a portál vagy a szállás saját oldala). A levél csak Google-találatból
 * (Startpage) állíthat sorrendet; a Brave saját index, abból csak jelenlét lesz (serpPortalAhead).
 * Egy lead egyszer kerül sorra (`raw.portalSearch.serp`); üres találati lista NEM számít kereséssnek — azt a
 * következő futás újrapróbálja.
 *
 * KÖZÖS KERESŐSOR (ADR-0565, 2026-12-04): a google-motor minden keresése a közös, adagolt soron megy át
 * (src/scraper/searchQueue.ts) a LEGALSÓ osztályban: az ügyfelek heti helyezés-mérése és minden más hívó előbb
 * megy, ez csak a maradék keretből fut. A 2026-12-03/04-i kézi 150-es körök (hozam 136, 148, 5, 6, 0, 0) helyett
 * a citoviso-portal-search.timer óránként indítja: a futás annyit keres, amennyit a sor enged (`--budget-min`
 * percig), és ha a sor tiltás után szünetel, kilép — a következő ablak folytatja. Nincs „8 üres → végleg megállok”.
 *
 *   (alap, READ-ONLY)  kiírja a sorrendet és a becsült időt, a DB-hez nem ír, nem keres.
 *   --go               keres és ír: `raw.portalSearch = {at, backend, hits:[{portal,url,band}], serp:{engine,query,top,firstBig,ownRank}}`.
 *   --engine google|auto  google = csak a böngészős (Startpage = Google-találat) kereső; auto (alap): google, ha
 *                      a böngészős kereső be van kapcsolva, különben a webSearch sorrendje (Brave).
 *   --limit N          legfeljebb N lead ebben a futásban (alap: 80).
 *   --budget-min M     a google-motorral legfeljebb M percig fut (alap: 50 — az óránkénti timer alatt marad).
 *   --country HU,HR    csak ezek az országok.
 *
 * Futtatás:
 *   npx tsx scripts/portal-presence-search.mts
 *   npx tsx scripts/portal-presence-search.mts --go --limit 80
 */
import { sql } from "kysely";

import { db } from "../src/db/client.js";
import { countryConfig, countryOf, refreshCountries } from "../src/country.js";
import { deaccent } from "../src/scraper/enrichPresence.js";
import { judgeSearchHit, summarizeSerp, type SearchHit, type SerpSummary } from "../src/scraper/portalPresence.js";
import { nameCoverage } from "../src/scraper/sources/portalListing.js";
import { webSearch, webSearchAvailable, webSearchBackend } from "../src/scraper/sources/webSearch.js";
import { browserSearchEnabled, browserSearchWithStatus } from "../src/scraper/sources/webSearchBrowser.js";
import { relaySearcher } from "../src/scraper/fetchRelay.js";
import { readQueueState } from "../src/scraper/searchQueueDb.js";
import { REGISTER_COUNTRIES } from "../src/scraper/registers/list.js";
import { describeState } from "../src/scraper/searchQueue.js";

const argv = process.argv.slice(2);
const GO = argv.includes("--go");
const argOf = (k: string): string | null => {
  const i = argv.indexOf(k);
  return i >= 0 ? (argv[i + 1] ?? null) : null;
};
const LIMIT = Number(argOf("--limit") ?? 80);
const BUDGET_MS = Number(argOf("--budget-min") ?? 50) * 60_000;
const ENGINE_ARG = (argOf("--engine") ?? "auto").toLowerCase();
const ONLY = new Set(
  (argOf("--country") ?? "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean),
);
/** Consecutive crashes (not blocks — those pause the shared queue) after which the run stops. */
const MAX_ERROR_STREAK = 3;
/** At most this many 5th-tier leads a run sends to the dev box queue (it paces itself; this bounds one run). */
const RELAY_LIMIT = Number(argOf("--relay-limit") ?? 40);
/** Brave runs ~1.1 s/query; the browser runs at the shared queue's rate (read live below). */
const SEC_PER_QUERY = { brave: 1.5, browser: 180, google_cse: 1.5, none: 0 } as const;

await refreshCountries();

const rows = await db
  .selectFrom("lead")
  .leftJoin("outreach_dispatch as d", "d.lead_id", "lead.id")
  .select([
    "lead.id",
    "lead.name",
    sql<unknown>`lead.raw->'country'`.as("country"),
    sql<string | null>`lead.raw->>'city'`.as("city"),
    sql<string | null>`case when lead.raw->>'websiteStatus' = 'has_own' then lead.raw->>'website' end`.as("ownSite"),
    sql<string | null>`d.status`.as("dispatch"),
    sql<boolean>`exists(select 1 from mock_artifact m where m.lead_id = lead.id)`.as("hasMock"),
    sql<string | null>`d.queued_at::text`.as("queuedAt"),
    sql<boolean>`coalesce(lead.raw->>'email', '') <> ''`.as("hasEmail"),
    sql<string | null>`lead.qualification`.as("qualification"),
  ])
  .where(sql<boolean>`coalesce((lead.raw->>'isLead')::boolean, true)`)
  .where("lead.lifecycle_status", "<>", "disqualified")
  .where("lead.contact_block_at", "is", null)
  // e-mail-less leads only in a country with a lodging register (5th tier): there the listing is the way to the address
  .where(sql<boolean>`(coalesce(lead.raw->>'email', '') <> '' or upper(coalesce(lead.raw->>'country', '')) = any(${[...REGISTER_COUNTRIES]}::text[]))`)
  .where(sql<boolean>`not coalesce(lead.raw->'portalSearch' ? 'serp', false)`)
  .where(
    sql<boolean>`not exists(select 1 from prospect p where p.lead_id = lead.id and (p.sent_at is not null or p.email_sent_at is not null or p.sms_sent_at is not null))`,
  )
  .execute();

const tier = (r: (typeof rows)[number]): number =>
  !r.hasEmail ? 5 : r.dispatch === "queued" ? 1 : r.dispatch === "held" ? 2 : r.hasMock ? 3 : 4;
// 5th tier, no_site first: an e-mail-less lead of a register country — its listing prints the licence number that ties
// it to its register record (portal-page-read → reg-match); it runs only on what the e-mail tiers leave of the budget
const noSiteFirst = (r: { tier: number; qualification: string | null }): number => (r.tier === 5 && r.qualification !== "no_site" ? 1 : 0);
const todo = rows
  .map((r) => ({ ...r, cc: countryOf({ country: r.country }), tier: tier(r) }))
  .filter((r) => r.cc && (!ONLY.size || ONLY.has(r.cc)))
  .sort((a, b) => a.tier - b.tier || noSiteFirst(a) - noSiteFirst(b) || String(a.queuedAt ?? "").localeCompare(String(b.queuedAt ?? "")));
const byTier = [1, 2, 3, 4, 5].map((t) => todo.filter((r) => r.tier === t).length);
// google = Startpage (Google's results): the only engine a "first result" sentence may rest on.
const useGoogle = ENGINE_ARG === "google" || (ENGINE_ARG === "auto" && browserSearchEnabled());
if (ENGINE_ARG === "google" && !browserSearchEnabled()) {
  console.error("⛔ --engine google: a böngészős kereső ki van kapcsolva (WEB_SEARCH_BROWSER=on kell)");
  await db.destroy();
  process.exit(1);
}
const backend = useGoogle ? "browser" : webSearchBackend();
const engine: SerpSummary["engine"] = useGoogle ? "google" : "brave";
const run = todo.slice(0, LIMIT);
console.log(
  `Keresendő (nem kiküldött, még nem keresett): ${todo.length} — sorban álló ${byTier[0]} · tartott ${byTier[1]} · kész mockos ${byTier[2]} · többi ${byTier[3]} · regiszteres ország, e-mail nélkül ${byTier[4]}`,
);
console.log(
  `Kereső: ${backend} · ebben a futásban ${run.length} lead · becsült idő ~${Math.round((run.length * SEC_PER_QUERY[backend]) / 60)} perc · a teljes listára ~${Math.round((todo.length * SEC_PER_QUERY[backend]) / 3600)} óra`,
);
if (!GO) {
  console.log("(mérés — nem kerestem, nem írtam; íráshoz: --go)");
  await db.destroy();
  process.exit(0);
}
if (!webSearchAvailable()) {
  console.error("⛔ nincs webes kereső (Brave-kulcs vagy WEB_SEARCH_BROWSER=on) — nem futok");
  await db.destroy();
  process.exit(1);
}

if (useGoogle) console.log(describeState(await readQueueState(), Date.now()));
const runStart = Date.now();
let done = 0;
let found = 0;
const tally: Record<string, number> = {};
type Row = (typeof todo)[number];
type Results = readonly { title: string; link: string; snippet: string }[];
type Search = (query: string, searchLang: string, left: number) => Promise<{ status: string; results: Results }>;

/** One lead's results → its judged hits → raw.portalSearch (the same gate for both lanes). */
async function judgeAndWrite(r: Row, query: string, results: Results, laneBackend: string): Promise<void> {
  const town = deaccent((r.city ?? "").toLowerCase());
  const hits = new Map<string, SearchHit>();
  for (const res of results) {
    const text = `${res.title} ${res.snippet}`;
    const h = judgeSearchHit(res, {
      coverage: nameCoverage(r.name, text, [], r.cc),
      townInText: !!town && deaccent(text.toLowerCase()).includes(town),
    });
    if (!h) continue;
    const cur = hits.get(h.portal);
    if (!cur || (cur.band === "medium" && h.band === "high")) hits.set(h.portal, h);
  }
  const serp: SerpSummary = { engine, query, ...summarizeSerp(results.map((x) => x.link), r.ownSite) };
  const value = { at: new Date().toISOString(), backend: laneBackend, hits: [...hits.values()], serp };
  await db
    .updateTable("lead")
    .set({ raw: sql`raw || jsonb_build_object('portalSearch', ${JSON.stringify(value)}::jsonb)` })
    .where("id", "=", r.id)
    .execute();
  done++;
  if (hits.size) found++;
  if (serp.firstBig) tally[`elöl:${serp.firstBig.portal}#${serp.firstBig.rank}`] = (tally[`elöl:${serp.firstBig.portal}#${serp.firstBig.rank}`] ?? 0) + 1;
  for (const h of hits.values()) tally[`${h.portal}:${h.band}`] = (tally[`${h.portal}:${h.band}`] ?? 0) + 1;
  if (done % 10 === 0) console.log(`  ${done} keresve · portálon talált: ${found} · ${JSON.stringify(tally)}`);
}

/** One lane: its leads in order through its own search, until its queue says stop or the run's time is up. */
async function lane(name: string, list: readonly Row[], search: Search | null, laneBackend: string): Promise<string> {
  let errorStreak = 0;
  for (const r of list) {
    const left = BUDGET_MS - (Date.now() - runStart);
    if (useGoogle && left <= 0) return `${name}: a futás ideje lejárt — a következő ablak folytatja`;
    const cfg = await countryConfig(r.cc);
    const trade = cfg?.searchKeywords.accommodation?.[0];
    if (!cfg || !trade) continue;
    // The guest's own search: name + town (the trade word only when the town is unknown).
    const query = `${r.name} ${r.city ?? trade}`.replace(/\s+/g, " ").trim();
    let results: Results;
    if (search) {
      const out = await search(query, cfg.searchLang, left);
      if (out.status === "blocked" || out.status === "busy" || out.status === "disabled") {
        return out.status === "blocked"
          ? `${name}: a keresősor tiltás után szünetel — a következő ablak folytatja`
          : out.status === "busy"
            ? `${name}: a keresősor nem adott több helyet ebben az ablakban`
            : `${name}: a böngészős kereső ki van kapcsolva`;
      }
      if (out.status === "error") {
        if (++errorStreak >= MAX_ERROR_STREAK) return `${name}: ${MAX_ERROR_STREAK} egymás utáni keresési hiba`;
        continue;
      }
      errorStreak = 0;
      results = out.results;
    } else {
      results = await webSearch(query, undefined, undefined, 10, cfg.searchLang);
    }
    if (!results.length) continue; // not marked: the next run retries it
    await judgeAndWrite(r, query, results, laneBackend);
  }
  return "";
}

// The shared queue (prod IP): the lowest class, it waits for a slot at most until the run's budget ends.
const ownSearch: Search | null = useGoogle
  ? (query, lang, left) => browserSearchWithStatus(query, 10, lang, { priority: "portal", maxWaitMs: left })
  : null;
// The dev box's own queue (coordinator 12-16: "a dev gép saját IP-jén egy második böngészős keresősor a regiszteres
// országok 5. sorára … külön IP = külön tiltás-keret"): with the relay configured (FETCH_RELAY_URL / _SECRET) the 5th tier
// runs there, beside the e-mail tiers, from the whole list (not the run's cut — the e-mail tiers fill that first); the rows
// come back here and the same gate judges them.
const relay = useGoogle ? relaySearcher() : null;
const relayList = relay ? todo.filter((r) => r.tier === 5).slice(0, RELAY_LIMIT) : [];
const ownList = relay ? run.filter((r) => r.tier !== 5) : run;
if (relay) console.log(`Második keresősor (dev gép, saját IP): regiszteres ország, e-mail nélkül — ${relayList.length} lead ebben a futásban`);
const stops = await Promise.all([
  lane("saját sor", ownList, ownSearch, backend),
  relay ? lane("dev-sor", relayList, (query, lang) => relay(query, 10, lang), "browser-relay") : Promise.resolve(""),
]);
const stopWhy = stops.filter(Boolean).join(" · ");
console.log(
  `✅ kész: ${done} lead keresve, ${found} nagy portálon (${JSON.stringify(tally)})` +
    (stopWhy ? ` · megálltam: ${stopWhy}` : "") +
    ` · hátra ${Math.max(0, todo.length - done)}`,
);
if (useGoogle) console.log(describeState(await readQueueState(), Date.now()));
await db.destroy();
