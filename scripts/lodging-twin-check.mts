// ONE LODGING, ONE ROW on the owner's page (owner 2026-12-09: „ezt már egyszer tuti jóváhagytam” — Fülöp Vendégház,
// Bogács, on two Maps pins: the owner marked one „Hibás”, its twin came to his page).
//
// What this proves, on the real pure rules (no DB):
//   ① pickTwinKeeper: a member the owner RULED on (Mehet / Nem / Hibás) is the group's one row over the WHOLE group —
//      even when the page offers only its twin; a going member still wins; an approved one beats a merely ruled one;
//      with nobody ruled the page's offer decides as before;
//   ② siteTwinKey: the own site's host (scheme, www, path, trailing dot off), a portal / Facebook / empty → no key;
//   ③ nameTownTwinKey: folded name (room suffix off) + folded town; a name of trade words only → no key;
//   ④ discovery dedup: a same-name pair on one own domain is ONE lead at any distance (partitionNewLeads, within the
//      batch and against the store); another name on the domain, or the same name on a portal, stays two leads.
//
// Run: npx tsx scripts/lodging-twin-check.mts

import { nameTownTwinKey, pickTwinKeeper, siteTwinKey, type TwinState } from "../src/outreach/sharedContactGate.js";
import { isSamePlayer, partitionNewLeads } from "../src/scraper/dedupe.js";
import type { QualifiedLead } from "../src/scraper/types.js";

let failures = 0;
const check = (label: string, pass: boolean, detail?: unknown): void => {
  if (!pass) failures++;
  console.log(`  ${pass ? "✓" : "✗"} ${label}${pass || detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
};
const st = (o: Partial<TwinState> & { order: string }): TwinState => ({ going: false, ...o });

console.log("① a tulaj-döntéses iker a csoport egy sora");
{
  const hibas = "87b5", lapon = "9350";
  const g = new Map([
    [hibas, st({ order: "2026-12-09T16:23|87b5", ruled: true })],
    [lapon, st({ order: "2026-12-09T16:56|9350" })],
  ]);
  check("a Hibás-jelölt iker marad, a lapon kínált ikre nem (csak a lap kínálata alapján is)", pickTwinKeeper(g, [lapon]) === hibas, pickTwinKeeper(g, [lapon]));
  check("a teljes csoportból is ő", pickTwinKeeper(g) === hibas);
  const going = new Map([...g, ["x", st({ order: "2026-12-10|x", going: true })]]);
  check("ami már megy, az nyer a döntéses előtt", pickTwinKeeper(going, [lapon]) === "x");
  const appr = new Map([...g, ["y", st({ order: "2026-12-10|y", approved: true, ruled: true })]]);
  check("a Mehet-es nyer a csak jelölt előtt", pickTwinKeeper(appr, [lapon]) === "y");
  const none = new Map([
    ["a", st({ order: "2026-12-01|a" })],
    ["b", st({ order: "2026-12-02|b" })],
  ]);
  check("döntés nélkül a lap kínálata dönt (mint eddig)", pickTwinKeeper(none, ["b"]) === "b" && pickTwinKeeper(none) === "a");
}

console.log("② saját honlap kulcsa");
check("http://fulopvendeghaz.hu/ = http://www.fulopvendeghaz.hu/", siteTwinKey("http://fulopvendeghaz.hu/") === "fulopvendeghaz.hu" && siteTwinKey("http://www.fulopvendeghaz.hu/") === "fulopvendeghaz.hu");
check("séma nélkül, úttal, záró ponttal is", siteTwinKey("www.Fulopvendeghaz.hu./szobak?x=1") === "fulopvendeghaz.hu", siteTwinKey("www.Fulopvendeghaz.hu./szobak?x=1"));
check("portál / Facebook / üres → nincs kulcs", siteTwinKey("https://szallas.hu/fulop-vendeghaz-bogacs") === null && siteTwinKey("https://www.facebook.com/fulopvendeghaz") === null && siteTwinKey("") === null && siteTwinKey(null) === null, [siteTwinKey("https://szallas.hu/fulop-vendeghaz-bogacs"), siteTwinKey("https://www.facebook.com/fulopvendeghaz")]);

console.log("③ név a településen");
check("ékezet és szobanév-farok nélkül azonos", nameTownTwinKey("Fülöp Vendégház", "Bogács", "HU") === nameTownTwinKey("FÜLÖP vendégház - Deluxe szoba", "bogacs", "HU") && nameTownTwinKey("Fülöp Vendégház", "Bogács", "HU") !== null);
check("más település → más kulcs", nameTownTwinKey("Fülöp Vendégház", "Bogács", "HU") !== nameTownTwinKey("Fülöp Vendégház", "Eger", "HU"));
check("csak szakszó a név („Apartman”, „Vendégház Bogács”) → nincs kulcs", nameTownTwinKey("Apartman", "Siófok", "HU") === null && nameTownTwinKey("Vendégház Bogács", "Bogács", "HU") === null, [nameTownTwinKey("Apartman", "Siófok", "HU"), nameTownTwinKey("Vendégház Bogács", "Bogács", "HU")]);
check("település nélkül nincs kulcs", nameTownTwinKey("Fülöp Vendégház", "", "HU") === null);

console.log("④ felderítés: egy név egy saját domainen = egy lead, távolságtól függetlenül");
{
  // two pins ~1.2 km apart (Arany János u. ↔ Zöldváralja u.)
  const a = { name: "Fülöp Vendégház", lat: 47.9025, lon: 20.5310, website: "http://fulopvendeghaz.hu/" };
  const b = { name: "Fülöp Vendégház", lat: 47.9125, lon: 20.5360, website: "http://www.fulopvendeghaz.hu/" };
  check("isSamePlayer: azonos név + azonos saját domain, 1 km-en túl", isSamePlayer(a, b));
  check("isSamePlayer: honlap nélkül 1 km-en túl két lead (a régi szabály)", !isSamePlayer({ ...a, website: null }, { ...b, website: null }));
  check("isSamePlayer: más név ugyanazon a domainen két lead", !isSamePlayer(a, { ...b, name: "Fülöp Apartman" }));
  check("isSamePlayer: azonos név portálon 1 km-en túl két lead", !isSamePlayer({ ...a, website: "https://szallas.hu/x" }, { ...b, website: "https://szallas.hu/x" }));
  const q = (l: typeof a): QualifiedLead => ({ ...l, industry: "lodging", source: "magellan" }) as unknown as QualifiedLead;
  const batch = partitionNewLeads([q(a), q(b)], []);
  check("egy kötegben: az első új, a második iker", batch.fresh.length === 1 && batch.duplicates.length === 1, { fresh: batch.fresh.length, dup: batch.duplicates.length });
  const store = partitionNewLeads([q(b)], [{ name: a.name, lat: a.lat, lon: a.lon, website: a.website }]);
  check("a tárolthoz képest is iker", store.fresh.length === 0 && store.duplicates.length === 1);
  const other = partitionNewLeads([q({ ...b, website: "http://masikhaz.hu/" })], [{ name: a.name, lat: a.lat, lon: a.lon, website: a.website }]);
  check("más domainnel 1 km-en túl új lead marad", other.fresh.length === 1);
}

if (failures) {
  console.log(`\n⛔ lodging-twin-check: ${failures} hiba`);
  process.exit(1);
}
console.log("\n✅ lodging-twin-check: a tulaj-döntéses iker tartja a helyét, a saját domain / név a településen ikret fog, a felderítés nem vesz fel ikret.");
process.exit(0);
