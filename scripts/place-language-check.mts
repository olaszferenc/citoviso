// placeLanguage.ts (2026-11-29): a place read in another country's language gets its town and address in its own
// country's language. Offline: Nominatim is a stub carrying the answers measured on prod (megye-so, 11-29).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { refreshCountries } from "../src/country.js";
import { foreignCountryWord, nativePlace, STREET_LIKE, stripCountry, type NominatimFetch } from "../src/scraper/placeLanguage.js";
import { countryConfigSync } from "../src/country.js";

await refreshCountries();
const hr = countryConfigSync("HR");
assert.ok(hr, "a HR ország-sor kell a próbához");
let n = 0;
const ok = (msg: string) => { n++; console.log(`✓  ${msg}`); };

assert.equal(foreignCountryWord("Horvátország", hr!), true);
assert.equal(foreignCountryWord("Virovitica, Horvátország", hr!), true);
assert.equal(foreignCountryWord("Ulica Ljudevita Gaja 10, Virovitica, Hrvatska", hr!), false);
assert.equal(foreignCountryWord("Ulica Ljudevita Gaja 10", hr!), false);
ok("idegen nyelvű országnév a címben: Horvátország igen, Hrvatska (a saját neve) nem");

assert.equal(stripCountry("Virovitica, Horvátország", hr!), "Virovitica");
assert.equal(STREET_LIKE.test("Ul. Ljudevita Gaja 10"), true);
assert.equal(STREET_LIKE.test("Vijenac ul."), true);
assert.equal(STREET_LIKE.test("Puričani"), false);
assert.equal(STREET_LIKE.test("Trgovište"), false);
ok("utca a település mezőben: házszám vagy önálló utca-szó (ul., trg …), a Trgovište nem az");

const answers: Record<string, unknown> = {
  "reverse:45.8307": { address: { country_code: "hr", road: "Ulica Ljudevita Gaja", house_number: "10", town: "Virovitica", municipality: "Grad Virovitica" } },
  "search:Verőce": [{ name: "Virovitica", lat: "45.83", lon: "17.38", namedetails: { name: "Virovitica", "name:hu": "Verőce" } }],
  "reverse:46.35": { address: { country_code: "hr", village: "Sveti Križ", municipality: "Općina Orehovica" } },
  "search:Szentkereszt": [{ name: "Križ", lat: "45.66", lon: "16.52", namedetails: { name: "Križ" } }],
  "reverse:46.0657": { address: { country_code: "hr", hamlet: "Radunice", village: "Maglenča", municipality: "Općina Veliko Trojstvo" } },
  "search:Maglenča": [{ name: "Maglenča", lat: "46.06", lon: "16.95", namedetails: { name: "Maglenča" } }],
  "reverse:46.1000": { address: { country_code: "hu", village: "Barcs" } },
  "search:Nemlétező": [],
};
const stub: NominatimFetch = async (endpoint, p) =>
  answers[`${endpoint}:${endpoint === "reverse" ? String(p["lat"]).slice(0, 7) : p["q"]}`] ?? null;

assert.deepEqual(
  await nativePlace({ country: "HR", regionCountry: "HU", city: "Verőce", address: "Horvátország", lat: 45.8307, lon: 17.3861 }, stub),
  { why: ["határon túli: a gyűjtés más ország nyelvén olvasta", "a cím más nyelven nevezi az országot"], city: "Virovitica", address: "Ulica Ljudevita Gaja 10" },
);
ok("magyar exonima → natív név (Verőce → Virovitica), a csupasz országnév helyére az OSM utcája");

assert.deepEqual(
  await nativePlace({ country: "HR", regionCountry: "HU", city: "Ul. Ljudevita Gaja 10", address: "Virovitica, Horvátország", lat: 45.8307, lon: 17.3861 }, stub),
  { why: ["határon túli: a gyűjtés más ország nyelvén olvasta", "a cím más nyelven nevezi az országot", "a település mezőben utcacím áll"], city: "Virovitica", address: "Ul. Ljudevita Gaja 10" },
);
ok("utca a település mezőben → a cím nevezte település, az utca a címbe kerül");

const keep = await nativePlace({ country: "HR", regionCountry: "HU", city: "Maglenča", address: "Horvátország", lat: 46.0657, lon: 16.9497 }, stub);
assert.equal(keep?.city, undefined);
assert.equal(keep?.address, "");
assert.equal(
  (await nativePlace({ country: "HR", regionCountry: "HU", city: "Szentkereszt", address: "Horvátország", lat: 46.35, lon: 16.4 }, stub))?.city,
  "Sveti Križ",
);
ok("név szerinti találat csak 10 km-en belül: a távoli Križ helyett a pont települése (Sveti Križ)");
ok("natív falunév marad (Maglenča), nem cseréli a községre; a csupasz országnév kimarad");

assert.equal(await nativePlace({ country: "HR", regionCountry: "HU", city: "Verőce", address: "Horvátország", lat: 46.1, lon: 17.3 }, stub), null);
ok("az OSM más országba teszi a pontot → semmi nem változik");
assert.equal(await nativePlace({ country: "HR", regionCountry: "HR", city: "Split", address: "Milićeva 16", lat: 43.5, lon: 16.4 }, stub), null);
ok("a saját nyelvén olvasott lead nem gyanús: nincs Nominatim-hívás, nincs változás");
assert.equal(await nativePlace({ country: "HR", regionCountry: "HU", city: "Verőce", address: "Horvátország", lat: 45.8307, lon: 17.3861 }, async () => null), null);
ok("a Nominatim nem válaszol (629 / hálózat) → semmi nem változik, nem talál ki semmit");

const geo = readFileSync(new URL("../src/scraper/enrichGeo.ts", import.meta.url), "utf8");
assert.match(geo, /nativePlace\(/);
const chain = "/home/citoviso/rc-briefs/uj-lanc-hr/kontakt/telepules.py";
try {
  const py = readFileSync(chain, "utf8");
  assert.match(py, /place-language\.mts/);
  assert.doesNotMatch(py, /def resolve_town|def settlement/);
  ok("egy példány: az enrichGeo és a lánc telepules.py ugyanazt a placeLanguage.ts-t hívja");
} catch (e) {
  if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  ok("bekötés: az enrichGeo a placeLanguage.ts-t hívja (a lánc-fa ezen a gépen nincs meg)");
}
console.log(`✅ place-language-check: ${n} állítás zöld.`);
process.exit(0);
