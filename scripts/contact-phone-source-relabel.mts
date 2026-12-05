// THE DISCOVERY PHONE'S LEDGER SOURCE, LAID BACK (coordinator 2026-12-05, Zamárdi „balaton parti apartmanok”): until
// 12-05 enrichContact labelled the discovery phone of EVERY non-Places lead "osm" — on prod 31 183 phone entries of
// Maps-card (magellan) leads read „OpenStreetMap”, and a Maps card's restaurant number looked like an OSM merge. The
// label is now the lead's own discovery source (discoveryPhoneSource); this rewrites the stored ledger entries the same
// way: a phone entry with source "osm" on a lead whose raw.sources has no "osm" gets discoveryPhoneSource(raw.sources).
// Only the label changes — the value, the verdict and every other entry stay as they are.
//
//   npx tsx scripts/contact-phone-source-relabel.mts          → dry run: how many entries, by new label
//   npx tsx scripts/contact-phone-source-relabel.mts --go     → writes, in batches of 500, reports the same counts
import { sql } from "kysely";
import { db } from "../src/db/client.js";
import { discoveryPhoneSource } from "../src/scraper/enrichContact.js";

const go = process.argv.includes("--go");

interface Entry {
  kind?: unknown;
  source?: unknown;
  [k: string]: unknown;
}

const rows = await db
  .selectFrom("lead")
  .select(["id", sql<unknown>`raw->'sources'`.as("sources"), sql<unknown>`raw->'contacts'`.as("contacts")])
  .where(sql<boolean>`jsonb_typeof(raw->'contacts') = 'array'`)
  .where(sql<boolean>`NOT coalesce(raw->'sources', '[]'::jsonb) ? 'osm'`)
  .where(sql<boolean>`raw->'contacts' @> '[{"kind":"phone","source":"osm"}]'::jsonb`)
  .execute();

const byLabel = new Map<string, number>();
const updates: Array<{ id: string; contacts: Entry[] }> = [];
for (const r of rows) {
  const sources = Array.isArray(r.sources) ? r.sources.filter((s): s is string => typeof s === "string") : [];
  const label = discoveryPhoneSource(sources);
  if (label === "osm") continue;
  const contacts = (r.contacts as Entry[]).map((c) => (c.kind === "phone" && c.source === "osm" ? { ...c, source: label } : c));
  const n = (r.contacts as Entry[]).filter((c) => c.kind === "phone" && c.source === "osm").length;
  byLabel.set(label, (byLabel.get(label) ?? 0) + n);
  updates.push({ id: r.id, contacts });
}

if (go) {
  for (let i = 0; i < updates.length; i += 500) {
    await db.transaction().execute(async (trx) => {
      for (const u of updates.slice(i, i + 500)) {
        await trx
          .updateTable("lead")
          .set({ raw: sql`jsonb_set(raw, '{contacts}', ${JSON.stringify(u.contacts)}::jsonb)` as never })
          .where("id", "=", u.id)
          .where(sql<boolean>`NOT coalesce(raw->'sources', '[]'::jsonb) ? 'osm'`)
          .execute();
      }
    });
  }
}
const total = [...byLabel.values()].reduce((a, b) => a + b, 0);
console.log(
  `${go ? "ÍRVA" : "SZÁRAZ"}: ${updates.length} lead, ${total} telefon-bejegyzés „osm” → ${[...byLabel].map(([k, v]) => `${k} ${v}`).join(" · ") || "—"}`,
);
await db.destroy();
