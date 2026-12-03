// direct-guest-check — a közvetlen vendég mérése (ADR-0556, tulaj 2026-12-03 „előbb magunknak mérni”). DB és hálózat nélkül.
//
// Amit állít:
//   ① forrás: a látogató MAI első külső hivatkozója (Google, Facebook…); az oldal saját hosztja (www-vel vagy
//      nélküle) belső lapozás, soha nem forrás; nincs ilyen → „direct”
//   ② Search Console-ablak: 10 nap, 2 napos késéssel (a Google ~2 nap után véglegesít), napra kerekítve
//   ③ a dev-kliens a keresési kérdést is rögzíti, és üres választ ad (dev soha nem hívja a Google-t)
//
//   npx tsx scripts/direct-guest-check.mts
//   npx tsx scripts/direct-guest-check.mts --self-test   (szándékosan rontott elvárásokkal → piros)

import { sourceOfVisits } from "../src/analytics/guestContact.js";
import { pullWindow } from "../src/visibility/searchConsoleQueries.js";
import { mockClient } from "../src/visibility/googleSearchConsole.js";

const SELF_TEST = process.argv.includes("--self-test");
let failures = 0;
let total = 0;
function check(name: string, ok: boolean, detail?: unknown): void {
  total++;
  const pass = SELF_TEST ? !ok : ok;
  if (!pass) failures++;
  console.log(`  ${pass ? "✓" : "✗"} ${name}${pass || detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
}

console.log("① forrás");
const H = "dunavibehouse.hu";
check("az első külső hivatkozó nyer", sourceOfVisits([{ referrer: "google.com", host: H }, { referrer: "facebook.com", host: H }]) === "google.com");
check("saját hoszt = belső lapozás", sourceOfVisits([{ referrer: "dunavibehouse.hu", host: H }, { referrer: "google.com", host: H }]) === "google.com");
check("www-s saját hoszt is belső", sourceOfVisits([{ referrer: "www.dunavibehouse.hu", host: H }]) === "direct");
check("www-s oldal, csupasz hivatkozó is belső", sourceOfVisits([{ referrer: "dunavibehouse.hu", host: "www.dunavibehouse.hu" }]) === "direct");
check("nincs hivatkozó → direct", sourceOfVisits([{ referrer: null, host: H }]) === "direct" && sourceOfVisits([]) === "direct");
check("a www lekerül a forrásról", sourceOfVisits([{ referrer: "www.google.com", host: H }]) === "google.com");

console.log("② Search Console-ablak");
const w = pullWindow(new Date("2026-12-03T10:00:00Z"));
check("2026-12-03 → 11-22…12-01", w.start === "2026-11-22" && w.end === "2026-12-01", w);

console.log("③ dev-kliens");
const m = mockClient();
const r = await m.searchQueries("sc-domain:x.hu", "x.hu", "2026-11-22", "2026-12-01");
check("üres válasz, ok", r.ok && r.rows.length === 0);
check("a hívás rögzítve", m.calls.some((c) => c.op === "searchQueries" && c.args[1] === "x.hu"));

if (SELF_TEST) {
  const stayedGreen = total - failures;
  if (stayedGreen) {
    console.error(`\n⛔ önteszt: ${stayedGreen} állítás ZÖLD maradt rontott elvárással`);
    process.exit(1);
  }
} else if (failures) {
  console.error(`\n⛔ direct-guest-check: ${failures} hiba`);
  process.exit(1);
}
console.log(SELF_TEST ? "\n✅ önteszt: minden állítás pirosra fordult" : "\n✅ direct-guest-check: a közvetlen-vendég mérés logikája rendben");
process.exit(0);
