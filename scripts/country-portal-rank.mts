/**
 * ORSZÁG-INDÍTÁS: MELYIK A LEGHASZNÁLATOSABB HELYI PORTÁL? (ADR-0538, tulaj 2026-12-02: „ha egy új országot
 * indítunk, meg tudjuk határozni, melyek az adott országban leghasználatosabb portálok a nemzetköziken kívül”)
 *
 * MIÉRT: a portál-jelenlét (melyik szállás él portálról) a megkeresés új vetülete; a nagy nemzetközi
 * portálokat (Booking, Airbnb, Tripadvisor…) a kód ismeri, de minden ország saját portálokat is használ
 * (HU: szallas.hu, HR: apartmanija.hr…). Új ország indításakor ezt nem fejből írjuk az ország sorába
 * (`country.portal_domains`), hanem MÉRJÜK.
 *
 * KÉT FORRÁS, mindkettő $0:
 *   ① az ország MÁR gyűjtött leadjei: a keresési találataik (`raw.listings`), a beolvasott portál-adatlapjaik
 *      (`raw.portalProfiles`) és a Maps-weboldaluk (`raw.website`). Hosztonként megszámolja, HÁNY KÜLÖNBÖZŐ
 *      leadnél és hány településen fordul elő — egy portál sok szállásnál, sok településen jelenik meg; egy
 *      szállás saját honlapja egynél.
 *   ② --search N: az ország N leggyakoribb településére a webes kereső (ADR-0026/0463 sorrend, kulcs nélküli
 *      böngésző-tartalékkal) „<szállás-szó> <település>” kérdést kap, és a találatok hosztjait számolja — ez
 *      akkor is működik, amikor az országban még nincs lead (akkor a --town lista adja a településeket).
 *
 * KIMENET: rangsor hosztonként — leadek / települések / keresési találat / állapot:
 *   ismert (a globális listán vagy egy MÁSIK ország sorában) · ország-sor (már a country.portal_domains-ban) · ÚJ (jelölt).
 * A szkript NEM ír az ország sorába: a jelölt felvétele az ország-indítás lépése (`--sql` kiírja a
 * frissítő utasítást, amit az indító session a migrációba / az ország-szerkesztőbe visz).
 *
 * Futtatás:
 *   npx tsx scripts/country-portal-rank.mts --country HR
 *   npx tsx scripts/country-portal-rank.mts --country HR --search 15
 *   npx tsx scripts/country-portal-rank.mts --country SI --search 20 --town "Bled,Piran,Ljubljana"
 *   … --min 5 (legalább ennyi leadnél; alap 3) · --top 40 · --sql · --json
 */
import { sql } from "kysely";

import { db } from "../src/db/client.js";
import { countryConfig, countryOf, refreshCountries } from "../src/country.js";
import { classifyWebsite, isPortalReferrerHost } from "../src/scraper/qualify.js";
import { webSearch, webSearchAvailable, webSearchBackend } from "../src/scraper/sources/webSearch.js";

const argv = process.argv.slice(2);
const argOf = (k: string): string | null => {
  const i = argv.indexOf(k);
  return i >= 0 ? (argv[i + 1] ?? null) : null;
};
const CC = (argOf("--country") ?? "").toUpperCase();
if (!/^[A-Z]{2}$/.test(CC)) {
  console.error("használat: npx tsx scripts/country-portal-rank.mts --country HR [--search 15] [--town a,b] [--min 3] [--top 40] [--sql] [--json]");
  process.exit(2);
}
const SEARCH_N = Number(argOf("--search") ?? 0);
const MIN = Number(argOf("--min") ?? 3);
const TOP = Number(argOf("--top") ?? 40);
const TOWNS_ARG = (argOf("--town") ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

await refreshCountries();
const cfg = await countryConfig(CC);
if (!cfg) console.warn(`⚠️ ${CC}: nincs ország-sor — a ② keresés nyelve/szava ismeretlen, csak az ① fut (ha van lead)`);

/** Hosts that are never a lodging portal (search engines, maps, encyclopedias, social video…). */
const NOT_A_PORTAL = /(^|\.)(google\.[a-z.]+|goo\.gl|bing\.com|yahoo\.com|wikipedia\.org|wikimedia\.org|wikidata\.org|youtube\.com|youtu\.be|openstreetmap\.org|mapy\.cz|waze\.com|apple\.com|linkedin\.com|x\.com|twitter\.com|tiktok\.com|pinterest\.[a-z.]+|gov\.[a-z]{2}|startpage\.com)$/;

/** The registrable domain of a host: last two labels, three under a two-letter ccTLD with co/com/org/net. */
function registrable(rawHost: string): string {
  const labels = rawHost.toLowerCase().replace(/^www\./, "").split(".").filter(Boolean);
  if (labels.length <= 2) return labels.join(".");
  const tld = labels[labels.length - 1]!;
  const sld = labels[labels.length - 2]!;
  return (tld.length === 2 && ["co", "com", "org", "net", "gov", "ac"].includes(sld) ? labels.slice(-3) : labels.slice(-2)).join(".");
}
const hostOf = (u: unknown): string | null => {
  if (typeof u !== "string") return null;
  try {
    return new URL(u).hostname;
  } catch {
    return null;
  }
};

interface Tally {
  leads: Set<string>;
  towns: Set<string>;
  search: number;
  example: string;
}
const tally = new Map<string, Tally>();
const add = (host: string, lead: string | null, town: string | null, url: string, search = false): void => {
  const d = registrable(host);
  if (!d || NOT_A_PORTAL.test(d)) return;
  const t = tally.get(d) ?? { leads: new Set(), towns: new Set(), search: 0, example: url };
  if (lead) t.leads.add(lead);
  if (town) t.towns.add(town.toLowerCase());
  if (search) t.search++;
  tally.set(d, t);
};

// ── ① the country's stored leads ──────────────────────────────────────────────────────────────
const rows = await db
  .selectFrom("lead")
  .select([
    "id",
    sql<unknown>`raw->'country'`.as("country"),
    sql<string | null>`raw->>'city'`.as("city"),
    sql<string | null>`raw->>'website'`.as("website"),
    sql<unknown>`raw->'listings'`.as("listings"),
    sql<unknown>`raw->'portalProfiles'`.as("profiles"),
  ])
  .execute();
const own = new Set<string>(); // registrable domains that are SOME lead's own site
const leads = rows.filter((r) => countryOf({ country: r.country }) === CC);
const townFreq = new Map<string, number>();
for (const r of leads) {
  if (r.city) townFreq.set(r.city, (townFreq.get(r.city) ?? 0) + 1);
  const wh = hostOf(r.website);
  if (wh) {
    if (classifyWebsite(r.website ?? undefined) === "has_own") own.add(registrable(wh));
    else add(wh, r.id, r.city, r.website!);
  }
  for (const l of Array.isArray(r.listings) ? (r.listings as { url?: unknown }[]) : []) {
    const h = hostOf(l.url);
    if (h) add(h, r.id, r.city, String(l.url));
  }
  for (const p of Array.isArray(r.profiles) ? (r.profiles as { url?: unknown; portalHost?: unknown }[]) : []) {
    const h = typeof p.portalHost === "string" ? p.portalHost : hostOf(p.url);
    if (h) add(h, r.id, r.city, String(p.url ?? h));
  }
}
console.log(`① ${CC}: ${leads.length} tárolt lead (${leads.filter((r) => Array.isArray(r.listings) && (r.listings as unknown[]).length).length} keresési találat-listával)`);

// ── ② web search per town ─────────────────────────────────────────────────────────────────────
if (SEARCH_N > 0) {
  const trade = cfg?.searchKeywords.accommodation?.[0];
  const towns = (TOWNS_ARG.length ? TOWNS_ARG : [...townFreq.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t)).slice(0, SEARCH_N);
  if (!cfg || !trade) console.warn("⚠️ ② kihagyva: az ország sorában nincs szállás-keresőszó (search_keywords.accommodation)");
  else if (!webSearchAvailable()) console.warn("⚠️ ② kihagyva: nincs webes kereső (Brave-kulcs vagy WEB_SEARCH_BROWSER=on)");
  else if (!towns.length) console.warn("⚠️ ② kihagyva: nincs település (adj --town listát)");
  else {
    console.log(`② keresés: ${towns.length} település × „${trade} <település>” (${webSearchBackend()})…`);
    for (const town of towns) {
      const res = await webSearch(`${trade} ${town}`, undefined, undefined, 20, cfg.searchLang);
      for (const r of res) {
        const h = hostOf(r.link);
        if (h) add(h, null, town, r.link, true);
      }
    }
  }
}

// ── rank ──────────────────────────────────────────────────────────────────────────────────────
const localRow = new Set((cfg?.portalDomains ?? []).map((d) => registrable(d.replace(/\/.*$/, "").replace(/\.$/, ""))));
type Row = { host: string; leads: number; towns: number; search: number; status: "ismert" | "ország-sor" | "ÚJ"; example: string };
const ranked: Row[] = [...tally.entries()]
  .filter(([d, t]) => !own.has(d) && (t.leads.size >= MIN || t.search >= MIN) && t.towns.size >= 2)
  .map(([d, t]) => {
    const status: Row["status"] = localRow.has(d) ? "ország-sor" : isPortalReferrerHost(d) ? "ismert" : "ÚJ";
    return { host: d, leads: t.leads.size, towns: t.towns.size, search: t.search, status, example: t.example };
  })
  .sort((a, b) => b.leads + b.search - (a.leads + a.search))
  .slice(0, TOP);

if (argv.includes("--json")) {
  console.log(JSON.stringify({ country: CC, leads: leads.length, ranked }, null, 2));
} else {
  const share = (n: number) => (leads.length ? `${((100 * n) / leads.length).toFixed(1)}%` : "—");
  console.log(`\nRangsor (legalább ${MIN} lead vagy keresési találat, ≥2 település; saját honlapok kiszűrve):`);
  console.log("  #  hoszt                          leadek   arány  települések  keresés  állapot      példa");
  ranked.forEach((r, i) =>
    console.log(
      `  ${String(i + 1).padStart(2)} ${r.host.padEnd(30)} ${String(r.leads).padStart(6)} ${share(r.leads).padStart(7)} ${String(r.towns).padStart(12)} ${String(r.search).padStart(8)}  ${r.status.padEnd(11)}  ${r.example.slice(0, 70)}`,
    ),
  );
  const fresh = ranked.filter((r) => r.status === "ÚJ");
  console.log(`\nÚj jelölt (nincs sem a globális listán, sem az ország sorában): ${fresh.length}`);
  console.log("⚠️ A jelöltet felvétel előtt nézd meg: a település-hivatal, a hírportál és a program-oldal is sok leadnél fordul elő, de nem foglalási portál.");
  if (argv.includes("--sql") && fresh.length) {
    const arr = fresh.map((r) => `"${r.host}"`).join(", ");
    console.log(`\n-- jelöltek az ország sorába (az indító session migrációja / ország-szerkesztő):\nUPDATE country SET portal_domains = portal_domains || '[${arr}]'::jsonb WHERE iso2 = '${CC}';`);
  }
}
await db.destroy();
