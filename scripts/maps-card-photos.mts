/**
 * MAPS-KÁRTYA FOTÓ → LEAD — the photo the scout READ off a place's own Google Maps card goes onto
 * the lead as its stored Places answer (`lead_places_cache`, via "maps_card"), at $0.
 *
 * MIÉRT (koordinátor 2026-11-27, HR lead-képek): élesen a 354 e-mailes HR leadből egynek sincs
 * Places-fotója (a Places-fotó API fizetős, ADR-0413), pedig a felderítő a lánc elején MINDEN szállás
 * Maps-kártyáját megnyitja. Bejelentkezés nélkül a Google „korlátozott nézetet” ad (mérve 2026-11-27:
 * a kártya galériája nem nyílik, a „Fotografije” sávban csak a Street View), így a kártyáról a
 * NYITÓKÉP olvasható: kártyánként legfeljebb egy kép. A felderítő (maps_crawl.mjs) ezt jegyzi fel,
 * ez a szkript teszi a leadre.
 *
 * Bemenet (fájl vagy stdin, TSV): `<lead_id> \t <kép-URL> \t <owner|guest>` — soronként egy kép.
 *   owner = a szállás saját fiókja töltötte fel (a kártya adatában „bizbuilder”) → jogállás `places`
 *   guest = vendég / más felhasználó töltötte fel → jogállás `guest` (ADR §A.3, demóra mindkettő mehet)
 *   A partner-portál képét (Booking.com-proxy, vízjeles) a felderítő már ki sem írja.
 *
 * Szabályok:
 *   · a FIZETETT Places-válasz érinthetetlen: ha a leadnek már van más forrású tárolt válasza, kimarad;
 *   · a kép-URL a Google képszerverén 1200 px-re kérve kerül tárolásra (kulcs nélkül szolgálja ki);
 *   · `material.placesPhotos` a tárolt képek száma lesz (a lánc fotószámlálója ebből és a hirdetés-
 *     képekből adódik, ADR-0504) — a generátor mért száma a tárolt szám változásával érvényét veszti,
 *     és a következő terv újramér.
 *
 * GALÉRIA (tulaj 2026-11-30, „Mindenképp kell. Növeli az elköteleződést.”): `--via maps_gallery` = ugyanez az út a
 * BEJELENTKEZETT böngésző galéria-olvasójával (lánc `felderito/galeria.mjs`): leadenként legfeljebb 40 kép, a tulaj
 * fiókjáé elöl. Elsőbbség: fizetett > galéria > kártya — a galéria-válasz a kártyaválasz helyére léphet, a kártya
 * a galériáéra soha (a kevesebb kép nem írja felül a többet). `material.placesPhotosAt` = az írás ideje: az
 * újratervező (mockRefresh.replanUnfitQueue) ebből látja, hogy a képek a terv UTÁN jöttek.
 *
 * LEZÁRT OLVASÁS (ADR-0518, koordinátor 2026-12-01): a tulaj jóváhagyó lapja csak azt a leadet mutatja, akinél a galéria-
 * olvasás lezárult (src/outreach/galleryGate.ts). Ezért a galéria MINDEN kimenete jelet kap a leaden: `material.galleryAt`
 * + `material.galleryResult` — `kep` (ez az írás), illetve `--settled` sorral a kép nélküliek: `nincs_kep`, `csak_partner`,
 * `csak_streetview`, `nem_azonosithato` (keresett kártya, nem biztosan a leadé), `hiba3` (háromszor hibás olvasás). Minden
 * éles galéria-írás a szívverést is frissíti (app_setting `maps_gallery_heartbeat`): ha az 6 óránál régebbi, a galéria áll,
 * a lap a meglévő tervekkel nyílik, és a ház riasztást kap (stallWatch „gallery”).
 *
 * Futtatás:
 *   npx tsx scripts/maps-card-photos.mts --file kartya.tsv          # DRY-RUN: mit írna
 *   npx tsx scripts/maps-card-photos.mts --file kartya.tsv --go     # ír (élesen csak a lánc --go-jával)
 *   … --file -                                                      # a TSV a stdin-en
 *   … --via maps_gallery                                            # a galéria-olvasó válasza (alap: maps_card)
 *   … --settled lezart.tsv [--go]                                   # `<lead_id> \t <eredmény>`: kép nélküli lezárt olvasás
 */
import { readFileSync } from "node:fs";

import { sql } from "kysely";

import { db } from "../src/db/client.js";
import { loadLead } from "../src/generator/persist.js";
import { placesIdentityOf, readPlacesCache, writePlacesCache, type CachedPlaces } from "../src/generator/placesCache.js";
import { setSetting } from "../src/console/appSettings.js";
import { GALLERY_HEARTBEAT_KEY, GALLERY_RESULTS, type GalleryResult } from "../src/outreach/galleryGate.js";

const GO = process.argv.includes("--go");
const fileArg = process.argv.indexOf("--file");
const FILE = fileArg > 0 ? process.argv[fileArg + 1] : undefined;
const settledArg = process.argv.indexOf("--settled");
const SETTLED = settledArg > 0 ? process.argv[settledArg + 1] : undefined;
const viaArg = process.argv.indexOf("--via");
/** --heal: the gallery's stored answers whose stamp / photo count the lead lost (see HEAL below). */
const HEAL = process.argv.includes("--heal");
const VIA = SETTLED ? "maps_gallery" : viaArg > 0 ? process.argv[viaArg + 1] : "maps_card";
if (!HEAL && ((!FILE && !SETTLED) || (FILE && SETTLED) || (VIA !== "maps_card" && VIA !== "maps_gallery"))) {
  console.error("usage: npx tsx scripts/maps-card-photos.mts (--file <tsv|-> [--via maps_card|maps_gallery] | --settled <tsv|-> | --heal) [--go]"); // i18n-exempt: operator CLI
  process.exit(2);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Stamp the lead: its gallery read is over, with this result (the owner's page gate reads it — galleryGate.ts). */
async function stampGallery(id: string, result: GalleryResult): Promise<void> {
  await db
    .updateTable("lead")
    .set({
      raw: sql`jsonb_set(raw, '{material}', coalesce(case when jsonb_typeof(raw->'material') = 'object' then raw->'material' end, '{}'::jsonb)
        || jsonb_build_object('galleryAt', now()::text, 'galleryResult', ${result}::text))` as never,
    })
    .where("id", "=", id)
    .execute();
}

/** The gallery wrote to this database now (a stale heartbeat opens the page gate and alerts the house). */
async function heartbeat(): Promise<void> {
  await setSetting(GALLERY_HEARTBEAT_KEY, new Date().toISOString());
}

// HEAL (coordinator 2026-12-07): a lead keeps the gallery's stored answer (lead_places_cache via maps_gallery) but its
// material lost the stamp and the photo count — a material rebuild (src/scraper/enrichMaterial.ts buildMaterial, fixed
// in 50f70d98d) dropped galleryAt / galleryResult / placesPhotosAt; measured on prod 12-07: 50 such leads. The lead's
// own photos then count as the old Places number, and the plan is made without them. From the stored answer (never a
// manual write): placesPhotos = at least the stored photo count, placesPhotosAt / galleryAt = when it was stored,
// galleryResult = kep. A lead whose stored answer is gone too has no stamp and no answer — the gallery queue reads it
// again (chain galeria_potlas.py PLAN_SQL; a chain row first). Idempotent: a healed lead never matches again.
if (HEAL) {
  const lost = sql<boolean>`(jsonb_typeof(l.raw->'material'->'placesPhotosAt') is distinct from 'string'
    or jsonb_typeof(l.raw->'material'->'galleryAt') is distinct from 'string')`;
  const n = sql<number>`coalesce(jsonb_array_length(case when jsonb_typeof(pc.result->'match'->'photoUrls') = 'array' then pc.result->'match'->'photoUrls' end), 0)`;
  const rows = await db
    .selectFrom("lead as l")
    .innerJoin("lead_places_cache as pc", "pc.lead_id", "l.id")
    .select(["l.id", n.as("n"), "pc.fetched_at as at", sql<number>`coalesce((l.raw->'material'->>'placesPhotos')::int, 0)`.as("was")])
    .where(sql<boolean>`pc.result->>'via' = 'maps_gallery'`)
    .where(lost)
    .execute();
  let photos = 0;
  for (const r of rows) {
    photos += Math.max(0, r.n - r.was);
    if (!GO || r.n <= 0) continue;
    const at = new Date(r.at).toISOString();
    await db
      .updateTable("lead")
      .set({
        raw: sql`jsonb_set(raw, '{material}', coalesce(case when jsonb_typeof(raw->'material') = 'object' then raw->'material' end, '{}'::jsonb)
          || jsonb_build_object('placesPhotos', greatest(coalesce((raw->'material'->>'placesPhotos')::int, 0), ${r.n}::int),
               'placesPhotosAt', coalesce(raw->'material'->>'placesPhotosAt', ${at}::text),
               'galleryAt', coalesce(raw->'material'->>'galleryAt', ${at}::text),
               'galleryResult', coalesce(raw->'material'->>'galleryResult', 'kep')))` as never,
      })
      .where("id", "=", r.id)
      .execute();
  }
  const empty = rows.filter((r) => r.n <= 0).length;
  console.log(`${GO ? "KÉSZ" : "DRY-RUN"} — gyógyítva: ${rows.length - empty}, visszakapott saját kép: ${photos}, üres tárolt válasz: ${empty}`); // i18n-exempt: operator log
  await db.destroy();
  process.exit(0);
}

if (SETTLED) {
  // a read with no photo to store: only the stamp (a stored answer, paid or gallery, is never touched)
  const tally = { stamped: 0, noLead: 0, bad: 0 };
  const seen = new Set<string>();
  for (const line of readFileSync(SETTLED === "-" ? 0 : SETTLED, "utf8").split("\n")) {
    const [id, result] = line.trim().split("\t");
    if (!id) continue;
    if (!UUID.test(id) || !GALLERY_RESULTS.includes(result as GalleryResult) || result === "kep") {
      tally.bad++;
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    const exists = await db.selectFrom("lead").select("id").where("id", "=", id).executeTakeFirst();
    if (!exists) {
      tally.noLead++;
      continue;
    }
    if (GO) await stampGallery(id, result as GalleryResult);
    tally.stamped++;
  }
  if (GO && tally.stamped) await heartbeat();
  console.log(`${GO ? "KÉSZ" : "DRY-RUN"} — lezárva: ${tally.stamped}, nincs lead: ${tally.noLead}, rossz sor: ${tally.bad}`); // i18n-exempt: operator log
  await db.destroy();
  process.exit(0);
}
/** At most this many photos per lead (the gallery may hold hundreds; the generator curates from these). */
const MAX_PHOTOS = 40;
/** Which stored answers this run may replace: never a paid one; the card never replaces the gallery. */
const REPLACEABLE: readonly string[] = VIA === "maps_gallery" ? ["maps_card", "maps_gallery"] : ["maps_card"];

/** Google's image server: a contributed Maps photo, never a partner proxy — /grass-proxy/ (Booking.com, watermarked)
 *  or /gps-proxy/ (Vacation Rentals partner listing, ≤ 678 px; measured 2026-11-30): any /<x>-proxy/ path is out. */
const CONTRIB = /^https:\/\/lh\d\.googleusercontent\.com\/(?![a-z0-9-]*-proxy\/)[^?#\s]+$/i;

/** The same picture at 1200 px on the long edge — the size the generator assumes for a Places photo. */
function mapsPhotoUrl1200(url: string): string {
  return url.replace(/=[^/=]*$/, "") + "=w1200";
}

const byLead = new Map<string, { url: string; kind: "places" | "guest" }[]>();
const text = readFileSync(FILE === "-" ? 0 : (FILE as string), "utf8");
let bad = 0;
for (const line of text.split("\n")) {
  const [id, rawUrl, who] = line.trim().split("\t");
  if (!id) continue;
  if (!UUID.test(id) || !rawUrl || !CONTRIB.test(rawUrl.trim())) {
    bad++;
    continue;
  }
  const url = mapsPhotoUrl1200(rawUrl.trim());
  const list = byLead.get(id) ?? [];
  if (!list.some((p) => p.url === url) && list.length < MAX_PHOTOS) list.push({ url, kind: who === "owner" ? "places" : "guest" });
  byLead.set(id, list);
}

const tally = { written: 0, paid: 0, gallery: 0, noLead: 0, noCoords: 0, same: 0 };
for (const [id, photos] of byLead) {
  const loaded = await loadLead(id).catch(() => null);
  if (!loaded || loaded.id !== id) {
    tally.noLead++;
    continue;
  }
  const identity = placesIdentityOf(loaded.lead);
  if (!identity) {
    // the photos cannot be stored without the lead's coordinates: the read is still over (the page must not wait on it)
    if (GO && VIA === "maps_gallery") await stampGallery(id, "nincs_kep");
    tally.noCoords++;
    continue;
  }
  const stored = await readPlacesCache(id).catch(() => null);
  if (stored && !REPLACEABLE.includes(stored.via)) {
    if (stored.via === "maps_gallery") tally.gallery++;
    else tally.paid++;
    continue;
  }
  const urls = photos.map((p) => p.url);
  if (stored?.match && stored.match.photoUrls.join(" ") === urls.join(" ")) {
    if (GO && VIA === "maps_gallery") await stampGallery(id, "kep");
    tally.same++;
    continue;
  }
  const entry: CachedPlaces = {
    v: 1,
    identity,
    via: VIA,
    match: {
      placeName: loaded.lead.name,
      distanceMeters: 0,
      nameSimilarity: 1,
      score: 1,
      band: "high",
      reasons: [
        VIA === "maps_gallery"
          ? "a felderítő a hely saját Térkép-kártyájának galériáját olvasta" // i18n-exempt: operator audit trail
          : "a felderítő a hely saját Térkép-kártyáját nyitotta meg", // i18n-exempt: operator audit trail
      ],
      photoUrls: urls,
      photoProvenance: Object.fromEntries(photos.map((p) => [p.url, p.kind])),
    },
  };
  if (GO) {
    await writePlacesCache(id, entry);
    await db
      .updateTable("lead")
      .set({
        raw: sql`jsonb_set(raw, '{material}', coalesce(case when jsonb_typeof(raw->'material') = 'object' then raw->'material' end, '{}'::jsonb)
          || jsonb_build_object('placesPhotos', ${urls.length}::int, 'placesPhotosAt', now()::text))` as never,
      })
      .where("id", "=", id)
      .execute();
    if (VIA === "maps_gallery") await stampGallery(id, "kep");
  }
  tally.written++;
  console.log(`${GO ? "írva" : "írná"}  ${id}  ${urls.length} kép (${photos.map((p) => p.kind).join(",")})  ${loaded.lead.name}`); // i18n-exempt: operator log
}
if (GO && VIA === "maps_gallery" && byLead.size) await heartbeat();
console.log(
  `${GO ? "KÉSZ" : "DRY-RUN"} — lead: ${byLead.size}, ${GO ? "írva" : "írná"}: ${tally.written}, fizetett válasz marad: ${tally.paid}, galéria-válasz marad: ${tally.gallery}, ` + // i18n-exempt: operator log
    `változatlan: ${tally.same}, nincs lead: ${tally.noLead}, koordináta nélkül: ${tally.noCoords}, rossz sor: ${bad}`,
);
await db.destroy();
