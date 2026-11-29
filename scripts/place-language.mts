// The place-language rule (src/scraper/placeLanguage.ts) for callers outside the app — the live chain's
// kontakt/telepules.py pipes its leads here, so the rule has ONE copy.
//
//   npx tsx scripts/place-language.mts [--cache <file.jsonl>] < leads.jsonl > fixes.jsonl
//   in : {"id","country","regionCountry","city","address","lat","lon"} per line
//   out: {"id","fills":{"city"?,"address"?},"why":[…]} per changed lead (nothing for an unchanged one)
// --cache: Nominatim answers kept between runs (the free service's 1 request/s policy).
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { refreshCountries } from "../src/country.js";
import { liveNominatim, nativePlace, type NominatimFetch } from "../src/scraper/placeLanguage.js";

const args = process.argv.slice(2);
const cacheFile = args.includes("--cache") ? args[args.indexOf("--cache") + 1] : null;
const cache = new Map<string, unknown>();
if (cacheFile && existsSync(cacheFile)) {
  for (const l of readFileSync(cacheFile, "utf8").split("\n")) {
    if (!l.trim()) continue;
    const x = JSON.parse(l) as { k: string; r: unknown };
    cache.set(x.k, x.r);
  }
}
const nominatim: NominatimFetch = async (endpoint, params) => {
  const k = `${endpoint}?${new URLSearchParams(params).toString()}`;
  if (cache.has(k)) return cache.get(k);
  const r = await liveNominatim(endpoint, params);
  if (r != null) {
    cache.set(k, r);
    if (cacheFile) appendFileSync(cacheFile, JSON.stringify({ k, r }) + "\n");
  }
  return r;
};

await refreshCountries();
const rl = createInterface({ input: process.stdin });
for await (const line of rl) {
  if (!line.trim()) continue;
  const p = JSON.parse(line) as { id: string; country: string; regionCountry?: string | null; city?: string | null; address?: string | null; lat?: number | string | null; lon?: number | string | null };
  const num = (v: unknown) => (v == null || v === "" ? null : Number(v));
  const fix = await nativePlace(
    { country: p.country, regionCountry: p.regionCountry, city: p.city, address: p.address, lat: num(p.lat), lon: num(p.lon) },
    nominatim,
  );
  if (!fix) continue;
  const fills: Record<string, string> = {};
  if (fix.city !== undefined) fills["city"] = fix.city;
  if (fix.address !== undefined) fills["address"] = fix.address;
  process.stdout.write(JSON.stringify({ id: p.id, fills, why: fix.why }) + "\n");
}
process.exit(0);
