// Find a PROVEN e-mail for the leads that wait with an approved plan and no address
// („TARTVA: e-mail-cím nélkül nem küldünk”) — src/scraper/contactDiscover.ts, ADR-0539's evidence gate.
// Run by citoviso-contact-evidence.service right after the evidence runner (every 20 min).
//
// Picks the NO_EMAIL_HOLD_NOTE rows' leads that have no address and were never tried by the current rule (again after
// FETCH_RETRY_HOURS when one of its pages did not load). No periodic re-look: the first full pass over the 1 769 held
// rows (prod 2026-12-03 03:27–05:27) looked at 333 leads and wrote 1 address — the effort goes to the web-search
// sources (Google pool, HR engines) instead; a new rule (DISCOVER_RULE) or a handback brings a lead back. For each: the candidate addresses of its own sources (contact ledger,
// own website, the same lodging's portal profiles, listings), each put to the evidence gate; the strongest proven
// one is written: raw.email + raw.contactEvidence + a ledger entry (raw.contacts, accepted) + lead_provenance rows
// („email” and „contact_evidence”, source contact_discover). The row then leaves the hold by itself
// (mockRefresh.syncNoEmailHolds → the machine gate → the owner's page). Not found → raw.contactDiscoverTried.
// An address proven for two leads of this run, or carried by another lead already, is written to neither.
// Sends nothing, searches nothing (no paid source: pages only).
//
// HANDBACK (futószalag rule 2, the gate's session cit74042cf5, 2026-12-02 night): a lead whose address the evidence
// runner looked at twice without evidence carries raw.contactEvidenceTried.handback = {at, reason, email}. It is
// picked too (not tried by this rule since the handback); the current address is never chosen, and a proven OTHER
// address replaces it only while raw.email is still the handed-back one; the old one goes to the contact ledger
// (accepted: false, „nem igazolt, helyette …”).
//
// Usage: npx tsx scripts/contact-discover-run.mts [--dry] [--limit N] [--secs S]
//        [--from-file rows.json]   (a dry run over exported rows: [{id,name,lat,lng,raw}], no DB)
//        [--out results.jsonl]     (one line per lead: the verdict, candidates, evidence)
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { sql } from "kysely";
import { NO_EMAIL_HOLD_NOTE, LEAD_HAS_EMAIL_SQL } from "../src/outreach/mockQaReview.js";
import { isTestLeadName } from "../src/outreach/ownerTestPhone.js";
import { evidenceLeadFromRaw, httpFetcher, normEmail } from "../src/scraper/contactEvidence.js";
import { DISCOVER_RULE, FETCH_RETRY_HOURS, directorySitesOf, discoverContact, type DiscoverResult } from "../src/scraper/contactDiscover.js";

const argv = process.argv.slice(2);
const arg = (k: string): string | undefined => {
  const i = argv.indexOf(k);
  return i >= 0 ? argv[i + 1] : undefined;
};
const fromFile = arg("--from-file");
const dry = argv.includes("--dry") || !!fromFile;
const LIMIT = Number(arg("--limit") ?? process.env.CONTACT_DISCOVER_LIMIT ?? 2000);
/** Time budget: the unit runs the evidence runner first, both within its TimeoutStartSec. */
const SECS = Number(arg("--secs") ?? process.env.CONTACT_DISCOVER_SECS ?? 240);
const PARALLEL = Number(process.env.CONTACT_DISCOVER_PARALLEL ?? 8);
const outFile = arg("--out");

interface Row {
  id: string;
  name: string;
  lat: number | null;
  lng: number | null;
  raw: Record<string, unknown>;
}

/** The handed-back address of a lead (the gate's handback, still the lead's current address), or null. */
function handbackOf(row: Row): string | null {
  const t = row.raw.contactEvidenceTried as { handback?: { email?: string } } | undefined;
  const hb = normEmail(t?.handback?.email);
  return hb && hb === normEmail(row.raw.email as string) ? hb : null;
}

async function main(): Promise<void> {
  const dbm = fromFile ? null : await import("../src/db/client.js");
  const db = dbm?.db ?? null;
  let rows: Row[];
  let websites: { leadName: string; website: string | null }[];
  let taken: Set<string>;
  if (fromFile) {
    const f = JSON.parse(readFileSync(fromFile, "utf8")) as { rows: Row[]; websites: { leadName: string; website: string | null }[]; taken: string[] };
    rows = f.rows;
    websites = f.websites;
    taken = new Set(f.taken.map(normEmail));
  } else {
    rows = (
      await sql<Row>`select l.id, l.name, l.lat, l.lng, l.raw from lead l
         where l.contact_block_at is null
           and l.raw->'contactEvidenceTried'->'handback'->>'email' = lower(btrim(l.raw->>'email'))
           and coalesce(l.raw->'contactDiscoverTried'->>'at', '') < (l.raw->'contactEvidenceTried'->'handback'->>'at')
        union all
        select * from (select distinct on (l.id) l.id, l.name, l.lat, l.lng, l.raw
          from outreach_dispatch d join lead l on l.id = d.lead_id
         where d.status = 'held' and d.note = ${NO_EMAIL_HOLD_NOTE}
           and not ${LEAD_HAS_EMAIL_SQL}
           and (coalesce((l.raw->'contactDiscoverTried'->>'rule')::int, 0) < ${DISCOVER_RULE}
                or (coalesce((l.raw->'contactDiscoverTried'->>'fetchFailures')::int, 0) > 0
                    and (l.raw->'contactDiscoverTried'->>'at')::timestamptz < now() - make_interval(hours => ${FETCH_RETRY_HOURS})))
         order by l.id) t`.execute(db!)
    ).rows;
    // never tried first, then the oldest try
    rows.sort((a, b) => String((a.raw.contactDiscoverTried as { at?: string } | undefined)?.at ?? "").localeCompare(String((b.raw.contactDiscoverTried as { at?: string } | undefined)?.at ?? "")));
    websites = (
      await sql<{ leadName: string; website: string | null }>`select name as "leadName", raw->>'website' as website from lead
        where coalesce(raw->>'website', '') <> ''`.execute(db!)
    ).rows;
    taken = new Set(
      (
        await sql<{ e: string }>`select lower(btrim(raw->>'email')) as e from lead where coalesce(btrim(raw->>'email'), '') <> ''
          union select lower(btrim(oe)) from lead, jsonb_array_elements_text(case when jsonb_typeof(raw->'otherEmails') = 'array' then raw->'otherEmails' else '[]'::jsonb end) oe`.execute(db!)
      ).rows.map((r) => r.e),
    );
  }
  rows = rows.filter((r) => !isTestLeadName(r.name)).slice(0, LIMIT);
  const directorySites = directorySitesOf(websites);
  const fetchPage = httpFetcher();
  const until = Date.now() + SECS * 1000;
  const results: { row: Row; res: DiscoverResult }[] = [];
  let next = 0;
  if (outFile) writeFileSync(outFile, "");
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, rows.length) }, async () => {
      while (next < rows.length && Date.now() < until) {
        const row = rows[next++]!;
        const lead = evidenceLeadFromRaw(row.name, row.lat, row.lng, row.raw);
        let res: DiscoverResult;
        try {
          const hb = handbackOf(row);
          res = await discoverContact({ ...lead, email: null }, fetchPage, directorySites, new Date(), hb ? new Set([hb]) : new Set());
        } catch (e) {
          console.error(`hiba ${row.id.slice(0, 8)}: ${(e as Error).message}`);
          continue;
        }
        results.push({ row, res });
      }
    }),
  );
  // An address proven for two leads of this run, or already another lead's, is no one's own.
  const count = new Map<string, number>();
  for (const { res } of results) if (res.chosen) count.set(res.chosen.email, (count.get(res.chosen.email) ?? 0) + 1);
  let written = 0;
  let shared = 0;
  for (const { row, res } of results) {
    const lead = evidenceLeadFromRaw(row.name, row.lat, row.lng, row.raw);
    const c = res.chosen;
    const isShared = !!c && ((count.get(c.email) ?? 0) > 1 || taken.has(c.email));
    if (isShared) shared++;
    const verdict = !c ? "nincs" : isShared ? "közös" : "igazolt";
    console.log(
      `${verdict === "igazolt" ? "✅ igazolt" : verdict === "közös" ? "⚠ közös cím, nem írom" : "· nincs"} ${row.id.slice(0, 8)} ${lead.name} (${lead.city ?? "-"})` +
        (c ? ` ${c.email} — ${c.evidence.kind} ${c.evidence.url ?? ""} [${c.seen.seenIn}]` : ` — jelölt ${res.candidates.length}, elutasított ${res.refused.length}`),
    );
    if (outFile) {
      appendFileSync(
        outFile,
        JSON.stringify({ id: row.id, name: lead.name, city: lead.city, country: lead.country, website: lead.website, verdict, chosen: c, alsoProven: res.alsoProven, candidates: res.candidates, refused: res.refused }) + "\n",
      );
    }
    if (dry || !db) continue;
    const at = new Date().toISOString();
    if (c && !isShared) {
      written++;
      const entry = { kind: "email", value: c.email, source: c.seen.seenIn.replace(/^contacts:/, ""), ...(c.evidence.url ? { sourceUrl: c.evidence.url } : {}), accepted: true, firstSeen: at.slice(0, 10) };
      const hb = handbackOf(row);
      const entries = hb
        ? [entry, { kind: "email", value: hb, source: "contact_evidence", accepted: false, rejectedReason: `nem igazolt (a kapu visszaküldte), helyette ${c.email}`, firstSeen: at.slice(0, 10) }]
        : [entry];
      await db.transaction().execute(async (trx) => {
        // Only while the lead still has no address — or, handed back, still the handed-back one (a curator or the
        // finder may have written another meanwhile).
        const guard = hb ? sql`lower(btrim(l.raw->>'email')) = ${hb}` : sql`not ${LEAD_HAS_EMAIL_SQL}`;
        const u = await sql`update lead l set raw = jsonb_set(jsonb_set(jsonb_set(raw - 'contactDiscoverTried', '{email}', to_jsonb(${c.email}::text)),
                    '{contactEvidence}', ${JSON.stringify(c.evidence)}::jsonb),
                    '{contacts}', (case when jsonb_typeof(raw->'contacts') = 'array' then raw->'contacts' else '[]'::jsonb end) || ${JSON.stringify(entries)}::jsonb)
              where l.id = ${row.id} and ${guard}`.execute(trx);
        if (!Number(u.numAffectedRows ?? 0)) return;
        await trx
          .insertInto("lead_provenance")
          .values([
            { lead_id: row.id, field: "email", value: c.email, source: "contact_discover", matched_entity: JSON.stringify({ url: c.evidence.url ?? null, seenIn: c.seen.seenIn }), confidence: null },
            { lead_id: row.id, field: "contact_evidence", value: `${c.email} — ${c.evidence.kind}`, source: "contact_evidence", matched_entity: JSON.stringify({ url: c.evidence.url ?? null, kind: c.evidence.kind }), confidence: null },
          ])
          .execute();
      });
    } else {
      const t = { at, rule: DISCOVER_RULE, candidates: res.candidates.length, refused: res.refused.length, fetchFailures: res.fetchFailures, ...(isShared ? { shared: c!.email } : {}) };
      await sql`update lead set raw = jsonb_set(raw, '{contactDiscoverTried}', ${JSON.stringify(t)}::jsonb) where id = ${row.id}`.execute(db);
    }
  }
  const proven = results.filter((r) => r.res.chosen).length;
  console.log(
    `[contact-discover] ${results.length}/${rows.length} e-mail nélküli lead nézve, ${proven} igazolt cím (${shared} közös, nem írva), ${dry ? "dry: írás nélkül" : `${written} beírva`}${results.length < rows.length ? " (időkeret, a következő kör folytatja)" : ""}`,
  );
  if (db) await db.destroy();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
