// TOWN-PHOTO AUDIT — the stored town sets under the 12-18 place rules (coordinator: 16 of the 66 held PT plans showed another
// place's picture: „Lisboa (…).jpg” filed under Grândola, „Praia da Ursa, Portugal” geotagged near Zambujeira, a Zambujeira
// hostel as São Teotónio, the Spanish Sierra Salvada, Santa Cruz de Tenerife).
//
// The picker (src/media/townPick.ts) now refuses such pictures on a new pick; this applies the same rules to the sets
// already stored, without a new pick or a judge call:
//   ① a lodging named in the file title (BAD_FILE_NAME: hostel, guest house, alojamento, pousada, resort, B&B …);
//   ② a gallery landscape „of the area” (tier land) without a coordinate (a stored hero passed the judge: it stays);
//   ③ a title naming a place Wikidata knows only farther than NAMED_FAR_KM (namesElsewhere).
// A dropped picture leaves the set's heroes / gallery; every not-approved, not-rejected plan that carries it is marked
// inputs.townRepickDue (mockRefresh takes the town picture anew from the cleaned set). An owner-approved plan is not touched.
// The set is stamped stats.audit = {v, at, dropped} and not audited again under the same version.
//
// Usage: CIT_DB=prod|dev npx tsx scripts/town-photo-audit.mts [--cc PT,HR] [--go] [--limit N]
//   without --go: lists what would leave, writes nothing.
import { execFileSync } from "node:child_process";
import { langForCountry } from "../src/i18n/lang.js";
import { BAD_FILE_NAME, LAND_MAX_KM, namesElsewhere, type TownPick } from "../src/media/townPick.js";

export const TOWN_AUDIT_VERSION = 1;

const DB = String(process.env.CIT_DB ?? "").trim().toLowerCase();
if (DB !== "prod" && DB !== "dev") {
  console.error(`CIT_DB must be "prod" or "dev" (got "${process.env.CIT_DB ?? ""}") — nothing done`); // i18n-exempt: operator log
  process.exit(2);
}
const args = process.argv.slice(2);
const val = (k: string): string | undefined => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const go = args.includes("--go");
const ccs = (val("--cc") ?? "").split(",").map((x) => x.trim().toUpperCase()).filter((x) => /^[A-Z]{2}$/.test(x));
const limit = Number(val("--limit") ?? "100000");

const SSH = ["-i", `${process.env.HOME}/.ssh/citoviso_hetzner`, "-o", "BatchMode=yes", "root@77.216.131.165"];
const DEV = ["-h", process.env.CIT_DEV_PGHOST ?? "/tmp", "-p", process.env.CIT_DEV_PGPORT ?? "5433", "-U", "postgres", "-d", process.env.CIT_DEV_PGDB ?? "citoviso_dev"];
function psql(sqlText: string): string {
  return DB === "dev"
    ? execFileSync("psql", [...DEV, "-At", "-v", "ON_ERROR_STOP=1"], { input: sqlText, timeout: 120000, maxBuffer: 1 << 28 }).toString()
    : execFileSync("ssh", [...SSH, "cd /tmp && sudo -u postgres psql -d citoviso -At -v ON_ERROR_STOP=1"], { input: sqlText, timeout: 120000, maxBuffer: 1 << 28 }).toString();
}
const dq = (x: string): string => {
  let tag = "q";
  while (x.includes(`$${tag}$`)) tag += "x";
  return `$${tag}$${x}$${tag}$`;
};

// Wikidata, ≤ 2 requests a second, every answer cached for the run (the same phrase recurs across towns)
const memo = new Map<string, unknown>();
let last = 0;
const net = {
  async wikidata(p: Record<string, string>): Promise<any> {
    const url = "https://www.wikidata.org/w/api.php?" + new URLSearchParams({ format: "json", formatversion: "2", ...p }).toString();
    if (memo.has(url)) return memo.get(url);
    for (let i = 0; i < 4; i++) {
      const wait = last + 500 - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      last = Date.now();
      try {
        const r = await fetch(url, { headers: { "user-agent": "citoviso-town-audit/1.0 (+https://citoviso.com)" }, signal: AbortSignal.timeout(20000) });
        if (r.status === 429 || r.status >= 500) throw new Error(String(r.status));
        const j = await r.json();
        memo.set(url, j);
        return j;
      } catch {
        await new Promise((r) => setTimeout(r, 3000 * (i + 1)));
      }
    }
    throw new Error("wikidata: no answer");
  },
};

interface SetRow { country: string; k: string; city: string; lat: number; lon: number; heroes: TownPick[]; gallery: TownPick[] }
const rows = JSON.parse(
  psql(`select coalesce(json_agg(json_build_object('country', country, 'k', city_key, 'city', city, 'lat', lat, 'lon', lon, 'heroes', heroes, 'gallery', gallery) order by country, city), '[]')
          from town_photo_set
         where lat is not null and lon is not null
           ${ccs.length ? `and country in (${ccs.map(dq).join(",")})` : ""}
           and coalesce((stats->'audit'->>'v')::int, 0) < ${TOWN_AUDIT_VERSION};`).trim() || "[]",
) as SetRow[];

const why = async (s: SetRow, p: TownPick, hero: boolean): Promise<string | null> => {
  const title = String(p.title ?? "");
  if (BAD_FILE_NAME.test(`File:${title}`) && /hostel|guest ?house|alojamento|albergue|pousada|resort|b ?& ?b|bed and breakfast/i.test(title)) return "szálláshely a fájlnévben";
  // gallery only: a stored HERO passed the judge, and 38 HR/HU towns would lose every hero (12-18 measurement) — a new pick
  // refuses such a landscape for both (townPick.ts)
  if (!hero && p.tier === "land" && typeof p.lat !== "number") return "a környék tája koordináta nélkül";
  if (p.tier === "region") return null;
  const far = await namesElsewhere(net, { city: s.city, country: s.country, lat: s.lat, lon: s.lon, lang: langForCountry(s.country) ?? "en" }, title, { placedNear: (typeof p.km === "number" && p.km <= LAND_MAX_KM) || (p as { proven?: boolean }).proven === true });
  return far ? `a fájlcím másik helyet nevez meg („${far}”)` : null;
};

const sum = { sets: 0, pictures: 0, dropped: 0, changedSets: 0, plans: 0, failed: 0 };
for (const s of rows.slice(0, limit)) {
  sum.sets++;
  try {
    const dropped: { title: string; url: string; pageUrl: string; reason: string }[] = [];
    const keep = async (list: TownPick[], hero: boolean): Promise<TownPick[]> => {
      const out: TownPick[] = [];
      for (const p of list) {
        sum.pictures++;
        const r = await why(s, p, hero);
        if (r) dropped.push({ title: String(p.title ?? ""), url: String(p.url ?? ""), pageUrl: String(p.pageUrl ?? ""), reason: r });
        else out.push(p);
      }
      return out;
    };
    const heroes = await keep(s.heroes ?? [], true);
    const gallery = await keep(s.gallery ?? [], false);
    for (const d of dropped) console.log(`  ✗ ${s.city} (${s.country}): ${d.title} — ${d.reason}`); // i18n-exempt: operator log
    sum.dropped += dropped.length;
    if (dropped.length) sum.changedSets++;
    if (!go) continue;
    const stamp = JSON.stringify({ v: TOWN_AUDIT_VERSION, at: new Date().toISOString(), dropped: dropped.map((d) => ({ title: d.title, reason: d.reason })) });
    let q = `update town_photo_set set ${dropped.length ? `heroes = ${dq(JSON.stringify(heroes))}::jsonb, gallery = ${dq(JSON.stringify(gallery))}::jsonb, ` : ""}stats = stats || jsonb_build_object('audit', ${dq(stamp)}::jsonb)
              where country = ${dq(s.country)} and city_key = ${dq(s.k)};`;
    const urls = dropped.flatMap((d) => [d.url, d.pageUrl]).filter(Boolean);
    if (urls.length) {
      q += `\nwith m as (update mock_artifact a set inputs = a.inputs || '{"townRepickDue": true}'::jsonb
                where a.status not in ('rejected', 'approved')
                  and (${urls.map((u) => `strpos(a.inputs::text, ${dq(u)}) > 0`).join(" or ")})
                returning 1) select count(*) from m;`;
    }
    const out = psql(q).trim().split("\n").filter(Boolean);
    const n = urls.length ? Number(out[out.length - 1] ?? 0) : 0;
    sum.plans += n;
    if (dropped.length) console.log(`↺ ${s.city} (${s.country}): ${dropped.length} kép ki · ${n} terv újraválasztásra jelölve`); // i18n-exempt: operator log
  } catch (e) {
    sum.failed++;
    console.log(`✗ ${s.city} (${s.country}): ${(e as Error).message.slice(0, 160)} — a következő futás újra`); // i18n-exempt: operator log
  }
}
console.log(`[${DB}] ${go ? "" : "(próba, nincs írás) "}településkép-átvizsgálás: ${sum.sets} készlet · ${sum.pictures} kép · ki ${sum.dropped} (${sum.changedSets} készletből) · terv jelölve ${sum.plans} · hiba ${sum.failed}`); // i18n-exempt: operator log
