// ⛔ A STORE-DEDUP RÁCSOS INDEXE UGYANAZT DÖNTI, MINT A TELJES ÖSSZEVETÉS (2026-12-05).
//
// A MÉRT LELET. A partitionNewLeads minden bejövő helyet az ÖSSZES tárolt leaddel
// összevetett (O(n·m)). Élesen ~62 000 lead × Horvátország 7 964 OSM-objektuma 25 perc
// alatt sem végzett, a száraz futás eredmény nélkül állt le. A rács (≈ 278 m-es cellák,
// a 250 m-es egyezéshez a szomszéd cellák) ugyanazt a két szabályt alkalmazza.
//
// Amit kimond — DB és hálózat nélkül, szintetikus adaton:
//   ① a rácsos partitionNewLeads ugyanazt a fresh / duplicates listát adja, ugyanabban a
//      sorrendben, ugyanazzal a scriptTwinOf névvel, mint a régi teljes összevetés —
//      sűrű fürtben, 249/252 m-es észak–déli és kelet–nyugati határesetben, koordináta
//      nélküli leaddel, 46° és 65° szélességen, cirill–latin ikerrel;
//   ② a rács nagy halmazon nagyságrendekkel gyorsabb: 20 000 × 4 000 egy percen belül (a teljes
//      összevetésnek ez a terhelt gépen órák — 12-05, load ~70: 7 851 × 1 599 = 24 perc);
//   ③ a láncba írt OSM-sor (link = az OSM-objektum oldala) forrása „osm”, hivatkozása az
//      objektum (osmRefOf), a Maps-sor marad „magellan” — így az ODbL-forrásmegjelölés és a
//      lefedettség-mérés követi;
//   ④ az OSM-forrású sorra is ráfekszik a munkalap ítélete (applyScoutExtras);
//   ⑤ a felderítési telefon ledger-forrása a lead saját forrása (12-05 előtt minden nem-Places
//      lead telefonja „osm” volt: élesen 31 183 Maps-kártyás telefon, a zamárdi étterem-szám
//      OSM-összevonásnak látszott).
//
// Futtatás: npx tsx scripts/scrape-dedupe-index-check.mts

import { isSamePlayer, partitionNewLeads, sameNameOtherScript, type LeadIdentity } from "../src/scraper/dedupe.js";
import { applyScoutExtras, osmRefOf, type ScoutExtra } from "../src/scraper/sources/magellan.js";
import type { QualifiedLead } from "../src/scraper/types.js";
import { discoveryPhoneSource } from "../src/scraper/enrichContact.js";

let failures = 0;
function check(label: string, ok: boolean, detail?: unknown): void {
  console.log(`${ok ? "✓" : "✗"} ${label}${ok || detail === undefined ? "" : ` — ${JSON.stringify(detail).slice(0, 300)}`}`);
  if (!ok) failures++;
}

/** The pre-2026-12-05 full scan, kept here as the reference the index must equal. */
function fullScan(incoming: QualifiedLead[], existing: LeadIdentity[]) {
  const near = (a: LeadIdentity, b: LeadIdentity) => isSamePlayer({ name: "x", lat: a.lat, lon: a.lon }, { name: "x", lat: b.lat, lon: b.lon });
  const store = [...existing];
  const fresh: QualifiedLead[] = [];
  const duplicates: QualifiedLead[] = [];
  for (const lead of incoming) {
    const id: LeadIdentity = { name: lead.name, lat: lead.lat, lon: lead.lon };
    if (store.some((e) => isSamePlayer(id, e))) duplicates.push(lead);
    else {
      const twin = store.find((e) => sameNameOtherScript(id.name, e.name) && near(id, e));
      fresh.push(twin ? { ...lead, scriptTwinOf: twin.name } : lead);
      store.push(id);
    }
  }
  return { fresh, duplicates };
}

let seed = 20261205;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const NAMES = ["Villa Ana", "Apartmani Marko", "Vendégház Rózsa", "Panzió Tó", "Вила Марија", "Vila Marija", "Kuća za odmor", "Apartman Eva"];
const lead = (name: string, lat: number | null, lon: number | null): QualifiedLead =>
  ({ name, lat: lat ?? undefined, lon: lon ?? undefined, websiteStatus: "none", sources: ["osm"], industry: "accommodation", region: "t", isLead: true }) as unknown as QualifiedLead;
const key = (r: { fresh: QualifiedLead[]; duplicates: QualifiedLead[] }) =>
  JSON.stringify([r.fresh.map((x) => [x.name, x.lat, x.lon, x.scriptTwinOf ?? null]), r.duplicates.map((x) => [x.name, x.lat, x.lon])]);

// ① equivalence on a mixed store: two latitudes, dense clusters, missing coordinates
const store: LeadIdentity[] = [];
for (const [clat, clon] of [[46.9, 17.9], [43.5, 16.4], [65.0, 25.5]] as const) {
  for (let i = 0; i < 500; i++) {
    const spread = i < 200 ? 0.002 : 0.05;
    store.push({ name: NAMES[Math.floor(rnd() * NAMES.length)] + (i % 7 === 0 ? "" : ` ${i % 40}`), lat: clat + (rnd() - 0.5) * spread, lon: clon + (rnd() - 0.5) * spread * 1.4 });
  }
}
for (let i = 0; i < 50; i++) store.push({ name: NAMES[i % NAMES.length], lat: null, lon: null });
const incoming: QualifiedLead[] = [];
for (let i = 0; i < 800; i++) {
  const e = store[Math.floor(rnd() * store.length)];
  const k = rnd();
  const dLat = e.lat == null ? 0 : (rnd() < 0.5 ? 1 : -1) * (k < 0.25 ? 120 : k < 0.5 ? 249 : k < 0.75 ? 252 : 400) / 111_195;
  const dLon = e.lat == null ? 0 : (rnd() < 0.5 ? 1 : -1) * (k < 0.5 ? 249 : 252) / (111_195 * Math.cos(((e.lat as number) * Math.PI) / 180));
  const ns = rnd();
  const name = ns < 0.6 ? e.name : ns < 0.7 ? e.name.toUpperCase() : ns < 0.8 ? (e.name === "Vila Marija" ? "Вила Марија" : e.name === "Вила Марија" ? "Vila Marija" : e.name) : `Új hely ${i}`;
  const ew = rnd() < 0.5;
  incoming.push(lead(name, rnd() < 0.03 || e.lat == null ? null : (e.lat as number) + (ew ? 0 : dLat), e.lon == null ? null : (e.lon as number) + (ew ? dLon : 0)));
}
const a = fullScan(incoming, store);
const b = partitionNewLeads(incoming, store);
check(`① a rács = a teljes összevetés (${incoming.length} bejövő: ${a.fresh.length} új, ${a.duplicates.length} ismert, ${a.fresh.filter((x) => x.scriptTwinOf).length} iker)`, key(a) === key(b));
check("① a próba mindkét ágat és az ikret is érinti", a.fresh.length > 50 && a.duplicates.length > 50 && a.fresh.some((x) => x.scriptTwinOf));

// ② speed on a prod-sized store
const big: LeadIdentity[] = [];
for (let i = 0; i < 20_000; i++) big.push({ name: `Hely ${i % 900}`, lat: 42 + rnd() * 6, lon: 13 + rnd() * 10 });
const many: QualifiedLead[] = [];
for (let i = 0; i < 4000; i++) many.push(lead(`Hely ${i % 900}`, 42 + rnd() * 6, 13 + rnd() * 10));
const t0 = Date.now();
partitionNewLeads(many, big);
const ms = Date.now() - t0;
check(`② 20 000 tárolt × 4 000 bejövő: ${ms} ms (< 60 000)`, ms < 60_000);

// ③ the OSM ref of a worksheet row
check("③ OSM node-oldal → node/123", osmRefOf("https://www.openstreetmap.org/node/123") === "node/123");
check("③ OSM way-oldal (http, www nélkül, záró /) → way/45", osmRefOf("http://openstreetmap.org/way/45/") === "way/45");
check("③ Maps-link → nincs OSM-hivatkozás", osmRefOf("https://www.google.com/maps/place/?q=place_id:abc") === null);
check("③ üres link → nincs", osmRefOf(null) === null && osmRefOf("") === null);
check("③ más oldal az OSM-en (nem objektum) → nincs", osmRefOf("https://www.openstreetmap.org/node/123/history") === null);

// ④ the worksheet verdict lands on an OSM-sourced lead too
const extras = new Map<string, ScoutExtra>([["node/9", { placeId: "p", verdict: "unsure", portalLinks: [], ownSite: null, rating: null, mapsUrl: null } as ScoutExtra]]);
const [osmLead] = applyScoutExtras([{ ...lead("Villa X", 45, 15), sourceRefs: { osm: "node/9" } } as QualifiedLead], extras);
check("④ az OSM-forrású sorra is ráfekszik a munkalap „bizonytalan” ítélete", osmLead.websiteStatus === "unknown" && osmLead.isLead === false, osmLead);

// ⑤ the discovery phone's ledger source
check("⑤ Maps-kártyás (magellan) lead telefonja → magellan, nem osm", discoveryPhoneSource(["magellan"]) === "magellan");
check("⑤ OSM-lead → osm · Places-lead → places", discoveryPhoneSource(["osm"]) === "osm" && discoveryPhoneSource(["osm", "google_places"]) === "places");

if (failures) {
  console.error(`\n⛔ scrape-dedupe-index-check: ${failures} állítás piros.`);
  process.exit(1);
}
console.log("\n✅ scrape-dedupe-index-check: a rácsos store-dedup ugyanazt dönti, az OSM-sor OSM-forrású.");
