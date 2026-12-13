// THE REVIEWER'S PHOTO TAKE-DOWN ON THE DEV DATABASE (12-13, GR 2. dev-próba). The single-pass reviewer
// (~/rc-briefs/egylepes-elo, kor.sh) answers „KL” — take these pictures down, then check again — and its tool for that
// (kl2.sh) writes the PROD database over ssh only; so a dev trial stopped at the reviewer and never reached the owner's page.
// This is the same take-down on the LOCAL database: the named pictures leave the lead's photo stores — raw.portalProfiles[].photos
// (what kl2.sh edits) and the Maps photo cache (lead_places_cache.result.match.photoUrls + photoProvenance: a lead whose pictures
// came from the Maps gallery has them only there) — and every plan of the lead that carries them (inputs.siteData.photos,
// inputs.photos); those plans are re-rendered (scripts/rerender-mock.mts, as kl2.sh does).
//
// ⛔ Local database only: refused when DATABASE_URL is set (the prod / managed connection) or PGDATABASE is not a *_dev one.
//
//   npx tsx scripts/lead-photo-takedown.mts <leadId> <url | file name>[;…] …
import { execFileSync } from "node:child_process";
import { sql } from "kysely";
import { db } from "../src/db/client.js";

if ((process.env.DATABASE_URL ?? "").trim() || !/_dev$/.test(process.env.PGDATABASE ?? "citoviso_dev")) {
  console.error("lead-photo-takedown: csak a helyi dev adatbázison fut (DATABASE_URL üres, PGDATABASE *_dev)"); // i18n-exempt: operator log
  process.exit(2);
}
const [leadId, ...rest] = process.argv.slice(2);
const names = rest.flatMap((x) => x.split(";")).map((x) => x.trim()).filter(Boolean);
if (!leadId || !names.length) {
  console.error("használat: lead-photo-takedown.mts <leadId> <url | fájlnév>[;…] …"); // i18n-exempt: operator log
  process.exit(2);
}
/** The file name of a picture URL, without its query (what kl2.sh matches: `…/<file name>`). */
// A Google photo URL ends in its size option (`…=w1200`, `…=s0`): the same picture at another size is the same picture.
const fileOf = (u: string): string => decodeURIComponent(String(u).split(/[?#]/)[0]!.split("/").pop() ?? "").replace(/=[a-z][\w-]*$/i, "");
const gone = new Set(names.map(fileOf));
const hit = (u: unknown): boolean => typeof u === "string" && gone.has(fileOf(u));

const lead = await db.selectFrom("lead").select(["id", "raw"]).where("id", "=", leadId).executeTakeFirst();
if (!lead) {
  console.error(`nincs ilyen lead: ${leadId}`); // i18n-exempt: operator log
  process.exit(2);
}
const raw = structuredClone((lead.raw ?? {}) as { portalProfiles?: { photos?: { url?: string }[] }[] });
let fromLead = 0;
for (const p of raw.portalProfiles ?? []) {
  if (!Array.isArray(p.photos)) continue;
  const before = p.photos.length;
  p.photos = p.photos.filter((ph) => !hit(ph?.url));
  fromLead += before - p.photos.length;
}
if (fromLead) await db.updateTable("lead").set({ raw: JSON.stringify(raw) as never }).where("id", "=", leadId).execute();

const cache = await db.selectFrom("lead_places_cache").select(["result"]).where("lead_id", "=", leadId).executeTakeFirst();
let fromCache = 0;
if (cache) {
  const result = structuredClone(cache.result as { match?: { photoUrls?: string[]; photoProvenance?: Record<string, unknown> } | null });
  const m = result.match;
  if (m && Array.isArray(m.photoUrls)) {
    const before = m.photoUrls.length;
    m.photoUrls = m.photoUrls.filter((u) => !hit(u));
    fromCache = before - m.photoUrls.length;
    if (m.photoProvenance) for (const k of Object.keys(m.photoProvenance)) if (hit(k)) delete m.photoProvenance[k];
    if (fromCache) await db.updateTable("lead_places_cache").set({ result: JSON.stringify(result) as never }).where("lead_id", "=", leadId).execute();
  }
}

const plans = await db.selectFrom("mock_artifact").select(["id", "inputs"]).where("lead_id", "=", leadId).where("status", "<>", "rejected").execute();
const touched: string[] = [];
for (const a of plans) {
  const inputs = structuredClone((a.inputs ?? {}) as { siteData?: { photos?: { url?: string }[] }; photos?: unknown });
  const ph = inputs.siteData?.photos;
  if (!Array.isArray(ph)) continue;
  const kept = ph.filter((x) => !hit(x?.url));
  if (kept.length === ph.length) continue;
  inputs.siteData!.photos = kept;
  if (typeof inputs.photos === "number") inputs.photos = kept.length;
  await db.updateTable("mock_artifact").set({ inputs: sql`${JSON.stringify(inputs)}::jsonb` as never }).where("id", "=", a.id).execute();
  touched.push(a.id);
}
await db.destroy();
for (const id of touched) execFileSync("npx", ["tsx", "scripts/rerender-mock.mts", id], { stdio: "ignore" });
console.log(`LEVÉVE ${leadId.slice(0, 8)}: ${gone.size} név · a leadből ${fromLead} + a Maps-tárból ${fromCache} kép · ${touched.length} terv újrarenderelve`); // i18n-exempt: operator log
