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
 * A KÉRDÉS a vendég keresése (tulaj 2026-12-03): „<szállásnév> <település>” — a portálon kiválasztott szállást
 * így keresi meg a Google-ben. Ugyanabból a találati oldalból két dolog lesz: a portál-jelenlét (hits) és a
 * SORREND (`serp`: ki áll elöl — a portál vagy a szállás saját oldala). A levél csak Google-találatból
 * (Startpage) állíthat sorrendet; a Brave saját index, abból csak jelenlét lesz (serpPortalAhead).
 * Egy lead egyszer kerül sorra (`raw.portalSearch.serp`); üres találati lista NEM számít kereséssnek (a kereső
 * lehet, hogy éppen tilt) — azt a következő futás újrapróbálja. 8 egymás utáni üres eredmény után a futás
 * megáll (valószínű tiltás), és ezt hangosan kiírja.
 *
 *   (alap, READ-ONLY)  kiírja a sorrendet és a becsült időt, a DB-hez nem ír, nem keres.
 *   --go               keres és ír: `raw.portalSearch = {at, backend, hits:[{portal,url,band}], serp:{engine,query,top,firstBig,ownRank}}`.
 *   --engine google|auto  google = csak a böngészős (Startpage = Google-találat) kereső; auto (alap): google, ha
 *                      a böngészős kereső be van kapcsolva, különben a webSearch sorrendje (Brave).
 *   --limit N          legfeljebb N lead ebben a futásban (alap: 80 ≈ egy óra böngészős keresővel).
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
import { browserSearch, browserSearchEnabled } from "../src/scraper/sources/webSearchBrowser.js";

const argv = process.argv.slice(2);
const GO = argv.includes("--go");
const argOf = (k: string): string | null => {
  const i = argv.indexOf(k);
  return i >= 0 ? (argv[i + 1] ?? null) : null;
};
const LIMIT = Number(argOf("--limit") ?? 80);
const ENGINE_ARG = (argOf("--engine") ?? "auto").toLowerCase();
const ONLY = new Set(
  (argOf("--country") ?? "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean),
);
/** Consecutive empty answers after which the run stops: the search backend is most likely refusing. */
const MAX_EMPTY_STREAK = 8;
/** Measured 2026-11-22 (ADR-0463): ~200 browser queries in ~2.5 h. Brave runs ~1.1 s/query. */
const SEC_PER_QUERY = { brave: 1.5, browser: 45, google_cse: 1.5, none: 0 } as const;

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
  ])
  .where(sql<boolean>`coalesce((lead.raw->>'isLead')::boolean, true)`)
  .where("lead.lifecycle_status", "<>", "disqualified")
  .where("lead.contact_block_at", "is", null)
  .where(sql<boolean>`coalesce(lead.raw->>'email', '') <> ''`)
  .where(sql<boolean>`not coalesce(lead.raw->'portalSearch' ? 'serp', false)`)
  .where(
    sql<boolean>`not exists(select 1 from prospect p where p.lead_id = lead.id and (p.sent_at is not null or p.email_sent_at is not null or p.sms_sent_at is not null))`,
  )
  .execute();

const tier = (r: (typeof rows)[number]): number =>
  r.dispatch === "queued" ? 1 : r.dispatch === "held" ? 2 : r.hasMock ? 3 : 4;
const todo = rows
  .map((r) => ({ ...r, cc: countryOf({ country: r.country }), tier: tier(r) }))
  .filter((r) => r.cc && (!ONLY.size || ONLY.has(r.cc)))
  .sort((a, b) => a.tier - b.tier || String(a.queuedAt ?? "").localeCompare(String(b.queuedAt ?? "")));
const byTier = [1, 2, 3, 4].map((t) => todo.filter((r) => r.tier === t).length);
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
  `Keresendő (nem kiküldött, e-mailes, még nem keresett): ${todo.length} — sorban álló ${byTier[0]} · tartott ${byTier[1]} · kész mockos ${byTier[2]} · többi ${byTier[3]}`,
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

let done = 0;
let found = 0;
let emptyStreak = 0;
const tally: Record<string, number> = {};
for (const r of run) {
  const cfg = await countryConfig(r.cc);
  const trade = cfg?.searchKeywords.accommodation?.[0];
  if (!cfg || !trade) continue;
  // The guest's own search: name + town (the trade word only when the town is unknown).
  const query = `${r.name} ${r.city ?? trade}`.replace(/\s+/g, " ").trim();
  const results = useGoogle ? await browserSearch(query, 10, cfg.searchLang) : await webSearch(query, undefined, undefined, 10, cfg.searchLang);
  if (!results.length) {
    if (++emptyStreak >= MAX_EMPTY_STREAK) {
      console.error(`⛔ ${MAX_EMPTY_STREAK} egymás utáni üres találat — a kereső valószínűleg tilt; megállok (${done} lead kész)`);
      break;
    }
    continue; // not marked: the next run retries it
  }
  emptyStreak = 0;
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
  const value = { at: new Date().toISOString(), backend, hits: [...hits.values()], serp };
  await db
    .updateTable("lead")
    .set({ raw: sql`raw || jsonb_build_object('portalSearch', ${JSON.stringify(value)}::jsonb)` })
    .where("id", "=", r.id)
    .execute();
  done++;
  if (hits.size) found++;
  if (serp.firstBig) tally[`elöl:${serp.firstBig.portal}#${serp.firstBig.rank}`] = (tally[`elöl:${serp.firstBig.portal}#${serp.firstBig.rank}`] ?? 0) + 1;
  for (const h of hits.values()) tally[`${h.portal}:${h.band}`] = (tally[`${h.portal}:${h.band}`] ?? 0) + 1;
  if (done % 10 === 0) console.log(`  ${done}/${run.length} · portálon talált: ${found} · ${JSON.stringify(tally)}`);
}
console.log(`✅ kész: ${done} lead keresve, ${found} nagy portálon (${JSON.stringify(tally)})`);
await db.destroy();
