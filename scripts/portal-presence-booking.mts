/**
 * BOOKING-JELENLÉT A NYILVÁNOS OLDALTÉRKÉPBŐL — minden leadre, $0 (ADR-0538, brief booking-port-l-20261202).
 *
 * MIÉRT: a hideg levél ugyanaz a Bookingon/Szállás.hu-n élő szállásadónak és annak, akinek nincs online
 * csatornája; a portálos félelme más („miért váltsam le, ami működik?”). A portál-jelenlétet eddig csak
 * keresési találatból láttuk, és a leadek többségét sosem kerestük (élesen 2026-12-02: 2453 e-mailezett
 * leadből 1939-nél a portál-olvasás sosem futott). A Booking minden szálláshely címét közzéteszi a
 * robots.txt-ben listázott oldaltérképeiben; a címben a szállás neve áll → névre párosítható, leadenként
 * egyetlen kérés nélkül. A szállás OLDALÁT nem olvassuk (az challenge_protected marad, registry.ts).
 *
 * MIT CSINÁL
 *   (alap, READ-ONLY)  letölti (vagy a mai gyorsítótárból olvassa) az oldaltérképet, párosít, kiírja a
 *                      találatokat országonként és sávonként — a DB-hez nem ír.
 *   --go               a leadek `raw.portalPresence.booking`-jába írja a találatot ({url, band, via, at}),
 *                      a `raw.portalPresenceAt.booking`-ba a futás idejét; a már nem talált régi bejegyzést
 *                      leveszi. Csak ezt a két kulcsot érinti (`raw || patch`), a kurátori szerkesztés marad.
 *   --country HU,HR    csak ezek az országok (alap: a country tábla minden sora).
 *   --lang hu          melyik nyelvű oldaltérkép-fájlokat olvassa (alap: hu; mérve: a hu fájlok minden
 *                      ország szállásait tartalmazzák).
 *   --refresh          a mai gyorsítótár helyett újra letölt.
 *
 * Udvariasság: azonosított UA (PORTAL_USER_AGENT), a robots.txt ellenőrzése az oldaltérkép-útvonalakra,
 * kérések sorban, 1,5 mp szünettel (~80 fájl ≈ 3 perc).
 *
 * Futtatás:
 *   npx tsx scripts/portal-presence-booking.mts              # mérés
 *   npx tsx scripts/portal-presence-booking.mts --go         # írás (dev DB; élesen csak tulaj-engedéllyel)
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { sql } from "kysely";

import { db } from "../src/db/client.js";
import { allCountriesSync, countryOf, refreshCountries } from "../src/country.js";
import { PORTAL_USER_AGENT, parseRobots, robotsAllows } from "../src/scraper/sources/portals/politeness.js";
import { bookingSlug, bookingUrlOf, buildBookingIndex, matchBookingSlug } from "../src/scraper/portalPresence.js";

const argv = process.argv.slice(2);
const GO = argv.includes("--go");
const REFRESH = argv.includes("--refresh");
const argOf = (k: string): string | null => {
  const i = argv.indexOf(k);
  return i >= 0 ? (argv[i + 1] ?? null) : null;
};
const LANG = (argOf("--lang") ?? "hu").toLowerCase();
const GAP_MS = 1500;
const ROBOTS_URL = "https://www.booking.com/robots.txt";

await refreshCountries();
const countries = new Set(
  (argOf("--country") ?? allCountriesSync().map((c) => c.iso2).join(","))
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^[A-Z]{2}$/.test(s)),
);
if (!countries.size) throw new Error("⛔ nincs ország (a country tábla üres, vagy rossz a --country)");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function get(url: string): Promise<Buffer> {
  const res = await fetch(url, { headers: { "User-Agent": PORTAL_USER_AGENT } });
  if (!res.ok) throw new Error(`⛔ ${res.status} ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

// ── 1. the sitemap (today's cache or a fresh download) ─────────────────────────────────────────
const day = new Date().toISOString().slice(0, 10);
const cacheDir = path.join(os.homedir(), ".cache", "citoviso", "booking-sitemap", `${day}-${LANG}`);
// Compact cache: "<CC> <slug>" lines, only the countries the country table knows (~30 MB, not 250).
const urlsFile = path.join(cacheDir, "hotel-slugs.txt");
const known = new Set(allCountriesSync().map((c) => c.iso2.toUpperCase()));

async function download(): Promise<string[]> {
  const robotsText = (await get(ROBOTS_URL)).toString("utf8");
  const policy = parseRobots(robotsText);
  const indexes = [...robotsText.matchAll(/^Sitemap:\s*(https:\/\/www\.booking\.com\/sitembk-hotel-\d+-index\.xml)\s*$/gim)].map((m) => m[1]!);
  if (!indexes.length) throw new Error("⛔ a robots.txt nem listáz szálloda-oldaltérképet — a forrás megváltozott, nézd meg kézzel");
  const files: string[] = [];
  for (const ix of indexes) {
    if (!robotsAllows(policy, new URL(ix).pathname)) throw new Error(`⛔ a robots.txt tiltja: ${ix}`);
    const xml = (await get(ix)).toString("utf8");
    const re = new RegExp(`<loc>(https://www\\.booking\\.com/sitembk-hotel-\\d+-${LANG}\\.\\d+\\.xml\\.gz)</loc>`, "g");
    files.push(...[...xml.matchAll(re)].map((m) => m[1]!));
    await sleep(GAP_MS);
  }
  if (!files.length) throw new Error(`⛔ nincs „${LANG}” nyelvű oldaltérkép-fájl`);
  console.log(`oldaltérkép: ${indexes.length} index, ${files.length} „${LANG}” fájl — letöltés (~${Math.ceil((files.length * (GAP_MS + 800)) / 60000)} perc)…`);
  const out: string[] = [];
  let i = 0;
  for (const f of files) {
    if (!robotsAllows(policy, new URL(f).pathname)) throw new Error(`⛔ a robots.txt tiltja: ${f}`);
    const xml = gunzipSync(await get(f)).toString("utf8");
    for (const m of xml.matchAll(/<loc>https:\/\/www\.booking\.com\/hotel\/([a-z]{2})\/([a-z0-9-]+)[^<]*<\/loc>/g)) {
      const cc = m[1]!.toUpperCase();
      if (known.has(cc)) out.push(`${cc} ${m[2]}`);
    }
    if (++i % 10 === 0) console.log(`  ${i}/${files.length} fájl, ${out.length} cím (ismert országokból)`);
    await sleep(GAP_MS);
  }
  return out;
}

let urls: string[];
if (!REFRESH && existsSync(urlsFile)) {
  urls = readFileSync(urlsFile, "utf8").split("\n").filter(Boolean);
  console.log(`oldaltérkép a mai gyorsítótárból: ${urls.length} cím (${urlsFile})`);
} else {
  urls = await download();
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(urlsFile, urls.join("\n"));
  // keep only the newest cached day
  const root = path.dirname(cacheDir);
  for (const d of readdirSync(root).sort().slice(0, -1)) {
    rmSync(path.join(root, d), { recursive: true, force: true });
  }
}
const index = buildBookingIndex(
  urls.map((l) => {
    const [cc, slug] = l.split(" ");
    return bookingUrlOf(cc!, slug!);
  }),
  countries,
);
for (const cc of countries) console.log(`  ${cc}: ${index.get(cc)?.size ?? 0} Booking-szállás az oldaltérképen`);

// ── 2. the leads ─────────────────────────────────────────────────────────────────────────────
const rows = await db
  .selectFrom("lead")
  .select([
    "lead.id",
    "lead.name",
    sql<unknown>`lead.raw->'country'`.as("country"),
    sql<string | null>`lead.raw->>'city'`.as("city"),
    sql<string | null>`lead.raw->'portalPresence'->'booking'->>'url'`.as("prevUrl"),
    sql<boolean>`exists(select 1 from prospect p where p.lead_id = lead.id and (p.email_sent_at is not null or p.sms_sent_at is not null or p.sent_at is not null))`.as("sent"),
  ])
  .where(sql<boolean>`coalesce((lead.raw->>'isLead')::boolean, true)`)
  .where("lead.lifecycle_status", "<>", "disqualified")
  .execute();

const leads = rows
  .map((r) => ({ ...r, cc: countryOf({ country: r.country }) }))
  .filter((r): r is typeof r & { cc: string } => !!r.cc && countries.has(r.cc));

const shared = new Map<string, number>();
for (const l of leads) {
  const k = `${l.cc}|${bookingSlug(l.name)}`;
  shared.set(k, (shared.get(k) ?? 0) + 1);
}

type Hit = { id: string; url: string; band: "high" | "medium" | "ambiguous" };
const hits: Hit[] = [];
const cleared: string[] = [];
const stat = new Map<string, Record<string, number>>();
const bump = (cc: string, k: string) => {
  const s = stat.get(cc) ?? {};
  s[k] = (s[k] ?? 0) + 1;
  stat.set(cc, s);
};
for (const l of leads) {
  bump(l.cc, "lead");
  if (!l.sent) bump(l.cc, "ki nem küldött");
  const m = matchBookingSlug({ name: l.name, city: l.city }, index.get(l.cc) ?? new Set(), shared.get(`${l.cc}|${bookingSlug(l.name)}`) ?? 1);
  if (m) {
    hits.push({ id: l.id, url: bookingUrlOf(l.cc, m.slug), band: m.band });
    bump(l.cc, m.band);
    if (!l.sent && m.band !== "ambiguous") bump(l.cc, "ki nem küldött · high+medium");
  } else if (l.prevUrl) cleared.push(l.id);
}
console.log("\nTalálatok (high = név+település, medium = egyedi név, ambiguous = közös vagy egyszavas név):");
for (const [cc, s] of stat) console.log(`  ${cc}: ${JSON.stringify(s)}`);
console.log(`  levenni (korábban talált, most nem): ${cleared.length}`);

// ── 3. write ─────────────────────────────────────────────────────────────────────────────────
if (!GO) {
  console.log("\n(mérés — a DB-hez nem írtam; írás: --go)");
  await db.destroy();
  process.exit(0);
}
const at = new Date().toISOString();
const BATCH = 500;
let done = 0;
for (let i = 0; i < hits.length; i += BATCH) {
  await db.transaction().execute(async (trx) => {
    for (const h of hits.slice(i, i + BATCH)) {
      const val = JSON.stringify({ url: h.url, band: h.band, via: "sitemap", at });
      await trx
        .updateTable("lead")
        .set({
          raw: sql`raw || jsonb_build_object(
            'portalPresence', (coalesce(raw->'portalPresence', '{}'::jsonb) - 'booking') || jsonb_build_object('booking', ${val}::jsonb),
            'portalPresenceAt', coalesce(raw->'portalPresenceAt', '{}'::jsonb) || jsonb_build_object('booking', ${at}::text))`,
        })
        .where("id", "=", h.id)
        .execute();
      done++;
    }
  });
}
const hitIds = new Set(hits.map((h) => h.id));
const checkedIds = leads.map((l) => l.id).filter((id) => !hitIds.has(id));
for (let i = 0; i < checkedIds.length; i += BATCH) {
  await db
    .updateTable("lead")
    .set({
      raw: sql`raw || jsonb_build_object(
        'portalPresence', coalesce(raw->'portalPresence', '{}'::jsonb) - 'booking',
        'portalPresenceAt', coalesce(raw->'portalPresenceAt', '{}'::jsonb) || jsonb_build_object('booking', ${at}::text))`,
    })
    .where("id", "in", checkedIds.slice(i, i + BATCH))
    .execute();
}
console.log(`\n✅ írva: ${done} találat, ${checkedIds.length} lead „nincs a Booking-oldaltérképen” jelöléssel (${at})`);
await db.destroy();
