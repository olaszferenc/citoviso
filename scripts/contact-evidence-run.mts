// Find POSITIVE EVIDENCE for the contact of every lead waiting for the owner's approval page
// (src/scraper/contactEvidence.ts, ADR-XXXX). Run by citoviso-contact-evidence.timer every 20 min.
//
// Picks the leads whose plan waits in the approval chain (outreach_dispatch held with a chain-wait
// note, the plan approved, an e-mail on the lead) and whose CURRENT e-mail has no evidence yet,
// leaving out those already tried for that address within RETRY_HOURS. For each: stored evidence,
// the own website, the same lodging's portal pages, and — at most CONTACT_EVIDENCE_SEARCHES per run,
// once per address — the open web for the exact address. Found → raw.contactEvidence + a
// lead_provenance row (field contact_evidence); not found → raw.contactEvidenceTried. Sends nothing;
// the approval page reads the evidence (listPendingApprovals).
//
// Usage: npx tsx scripts/contact-evidence-run.mts [--dry] [--limit N]
import { sql } from "kysely";
import { db } from "../src/db/client.js";
import { CHAIN_WAIT_NOTES } from "../src/outreach/mockQaReview.js";
import { isTestLeadName } from "../src/outreach/ownerTestPhone.js";
import {
  findContactEvidence,
  httpFetcher,
  normEmail,
  RETRY_HOURS,
  type ContactEvidence,
  type EvidenceLead,
  type Searcher,
} from "../src/scraper/contactEvidence.js";
import { webSearch, webSearchAvailable } from "../src/scraper/sources/webSearch.js";

const dry = process.argv.includes("--dry");
const li = process.argv.indexOf("--limit");
const LIMIT = li > 0 ? Number(process.argv[li + 1]) : Number(process.env.CONTACT_EVIDENCE_LIMIT ?? 40);
const SEARCHES = Number(process.env.CONTACT_EVIDENCE_SEARCHES ?? 4);

interface Row {
  id: string;
  name: string;
  lat: number | null;
  lng: number | null;
  raw: Record<string, unknown>;
}

async function main(): Promise<void> {
  const rows = (
    await sql<Row>`
      select distinct on (l.id) l.id, l.name, l.lat, l.lng, l.raw
        from outreach_dispatch d
        join lead l on l.id = d.lead_id
        join mock_artifact a on a.id = d.artifact_id
       where d.status = 'held' and d.note in (${sql.join(CHAIN_WAIT_NOTES)})
         and a.status = 'approved'
         and coalesce(btrim(l.raw->>'email'), '') <> ''
         and coalesce(l.raw->'contactEvidence'->>'email', '') <> lower(btrim(l.raw->>'email'))
         and not (coalesce(l.raw->'contactEvidenceTried'->>'email', '') = lower(btrim(l.raw->>'email'))
                  and (l.raw->'contactEvidenceTried'->>'at')::timestamptz > now() - make_interval(hours => ${RETRY_HOURS}))
       order by l.id, d.queued_at asc
       limit ${LIMIT}`.execute(db)
  ).rows.filter((r) => !isTestLeadName(r.name));

  const fetchPage = httpFetcher();
  let searchesLeft = webSearchAvailable() ? SEARCHES : 0;
  let found = 0;
  for (const r of rows) {
    const raw = r.raw;
    const email = normEmail(raw.email as string);
    const tried = raw.contactEvidenceTried as { email?: string; searched?: boolean } | undefined;
    // The open web once per address: a search that found nothing will not find it tomorrow either.
    const maySearch = searchesLeft > 0 && !(normEmail(tried?.email) === email && tried?.searched);
    let searched = false;
    const search: Searcher | null = maySearch
      ? async (q, lang) => {
          searched = true;
          searchesLeft--;
          return webSearch(q, undefined, undefined, 5, lang);
        }
      : null;
    const lead: EvidenceLead = {
      name: (raw.name as string) || r.name,
      email,
      city: (raw.city as string) ?? null,
      country: (raw.country as string) ?? null,
      lat: r.lat,
      lng: r.lng,
      website: (raw.website as string) ?? null,
      contacts: Array.isArray(raw.contacts) ? (raw.contacts as EvidenceLead["contacts"]) : [],
      portalProfiles: Array.isArray(raw.portalProfiles) ? (raw.portalProfiles as EvidenceLead["portalProfiles"]) : [],
      listings: Array.isArray(raw.listings) ? (raw.listings as EvidenceLead["listings"]) : [],
    };
    const ev: ContactEvidence | null = await findContactEvidence(lead, fetchPage, search, new Date());
    console.log(`${ev ? "✅ igazolt" : "· nincs bizonyíték"} ${r.id.slice(0, 8)} ${lead.name} (${lead.city ?? "-"}) ${email}${ev ? ` — ${ev.kind} ${ev.url ?? ""}` : searched ? " (webes kereséssel)" : ""}`);
    if (dry) continue;
    if (ev) {
      found++;
      await db.transaction().execute(async (trx) => {
        await sql`update lead set raw = jsonb_set(raw, '{contactEvidence}', ${JSON.stringify(ev)}::jsonb) where id = ${r.id}`.execute(trx);
        await trx
          .insertInto("lead_provenance")
          .values({
            lead_id: r.id,
            field: "contact_evidence",
            value: `${ev.email} — ${ev.kind}`,
            source: "contact_evidence",
            matched_entity: JSON.stringify({ url: ev.url ?? null, kind: ev.kind }),
            confidence: null,
          })
          .execute();
      });
    } else {
      const t = { email, at: new Date().toISOString(), searched: searched || (normEmail(tried?.email) === email && !!tried?.searched) };
      await sql`update lead set raw = jsonb_set(raw, '{contactEvidenceTried}', ${JSON.stringify(t)}::jsonb) where id = ${r.id}`.execute(db);
    }
  }
  console.log(`[contact-evidence] ${rows.length} lead, ${found} igazolt${dry ? " (dry: írás nélkül)" : ""}`);
  await db.destroy();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
