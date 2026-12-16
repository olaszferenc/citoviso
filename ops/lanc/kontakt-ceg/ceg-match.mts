// CEG-MATCH — business records as a contact source (src/scraper/businessRecord.ts: an Airbnb listing's EU-DSA business
// block, a country's company register — GR: ΓΕΜΗ), against the e-mail-less leads of the countries whose lexicon
// switches a source on (`businessRecordSources`), judged by the REAL evidence gate (the landed findContactEvidence)
// before anything is written. GR források 2026-12-16 (brief gr-inditas/C-gorog-forrasok).
//
// Rule (no lead-, town- or file-specific step):
//   find   — Airbnb: the map search around the lead's pin (small boxes split while full, then one wider box), the
//            „Business host” cards within 0.6 km, nearest first, ≤ 8 read (≤ 6 searches); the company register: the lead name's
//            distinctive words (Latin and Greek) → hits whose title / holder carries them → the record (≤ 4); a GEMI
//            number an Airbnb block prints is read too;
//   prove  — a record phone = the lead's phone, or the record names the lodging (exact distinctive words) AND its
//            address is in the lead's town (businessRecordProvesLead); a removed company proves nothing;
//   owner  — only the OWNER's own mailbox (a free provider's, or a domain naming the business / the lodging); an agency
//            mailbox is a management office's: MARKED (out/managed.jsonl), never written;
//   judge  — the address with the record page as its curator source → the gate's evidence (read through the same
//            cached reader, no second request); exactly one proven owner address → op data (source <source>:<record>);
//   one    — an address proven for several leads of the run whose records all name ONE business (one registry number
//            or one business name): ONE lead gets it (no_site first, then the lead id), the others are HELD
//            (tartva.jsonl) — „egy gazda több szállása → egy megkeresés”; any other address proven for two leads, or
//            already carried by another lead, goes to neither;
//   done   — a judged lead is stamped (out/done.tsv) and not judged again for 14 days.
// Reserved leads (../kontakt/foglalas.jsonl, 24 h, another session) are skipped; a written lead is reserved first.
// Health line per run and source → ~/rc-briefs/uj-lanc/forras-egeszseg.jsonl (src airbnb_business / gemi).
//
// Input: the DB (CIT_DB=dev: the dev DB on this box; unset / prod: the live DB, READ only — writes go through apply.mjs),
//        or --jsonl <file> (a measurement: {id,name,city,lat,lon,phone,qualification} per line; nothing is written).
// Usage (cwd = repo root): CIT_DB=dev npx tsx ops/lanc/kontakt-ceg/ceg-match.mts [--cc GR] [--limit N] [--all] [--dry]
//                          npx tsx ops/lanc/kontakt-ceg/ceg-match.mts --cc GR --jsonl leads.jsonl --out DIR [--sources airbnb_business,gemi]
//   → prints "writes: <file>" (the chain's apply.mjs format) as its last line when something was found
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { evidenceLeadFromRaw, findContactEvidence, httpFetcher, normEmail, type Fetcher } from "../../../src/scraper/contactEvidence.ts";
import {
  BusinessRecordFetcher, BusinessSourceBlocked, businessSourcesOf, findBusinessRecords, ownerMailboxes, setBusinessGateFetcher,
  type BusinessLead, type BusinessRecord, type BusinessSourceId,
} from "../../../src/scraper/businessRecord.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);
const CC = opt("--cc", "GR").toUpperCase();
const DRY = argv.includes("--dry");
const ALL = argv.includes("--all");
const JSONL = argv.includes("--jsonl") ? opt("--jsonl", "") : "";
const LIMIT = Number(opt("--limit", "100000"));
const DB = process.env.CIT_DB ?? "prod";
if (DB !== "prod" && DB !== "dev") throw new Error(`CIT_DB=${DB}: prod vagy dev`);
const UJ = "/home/citoviso/rc-briefs/uj-lanc";
const OUT = opt("--out", process.env.CEG_OUT ?? path.join(UJ, "kontakt-ceg", DB === "dev" ? "out-dev" : "out"));
const FOGLALAS = path.join(process.env.KONTAKT_DIR ?? path.join(UJ, "kontakt"), "foglalas.jsonl");
const HEALTH = path.join(UJ, "forras-egeszseg.jsonl");
const SESSION = process.env.SESSION ?? "cit786c2242";
const REJUDGE_MS = 14 * 864e5;

const SOURCES: BusinessSourceId[] = argv.includes("--sources")
  ? (opt("--sources", "").split(",").filter(Boolean) as BusinessSourceId[])
  : businessSourcesOf(CC);
if (!SOURCES.length) {
  console.log(JSON.stringify({ cc: CC, skip: "nincs üzleti-adatlap forrás (lexikon businessRecordSources)" }));
  process.exit(0);
}
mkdirSync(OUT, { recursive: true });
const RUN = path.join(OUT, `run-${CC.toLowerCase()}-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`);
mkdirSync(RUN, { recursive: true });
const WRITES = path.join(RUN, "writes.jsonl");
const report: string[] = [];
const tally = {
  leads: 0, noPin: 0, cards: 0, hits: 0, read: 0, proven_rule: 0, by_phone: 0, by_name: 0, managed: 0, noMail: 0,
  gate_ok: 0, gate_no: 0, ambiguous: 0, shared: 0, held: 0, written: 0, reserved: 0, recent: 0, braked: 0,
  from: {} as Record<string, number>,
};

function sql(q: string): string[] {
  const out = DB === "dev"
    ? execFileSync("psql", ["-X", "-A", "-t", "-q", "-f", "-"], { input: q, encoding: "utf8", maxBuffer: 1 << 30, env: { ...process.env, PGHOST: process.env.PGHOST ?? "/tmp", PGPORT: process.env.PGPORT ?? "5433", PGUSER: process.env.PGUSER ?? "postgres", PGDATABASE: process.env.PGDATABASE ?? "citoviso_dev" } })
    : execFileSync("ssh", ["citoprod", "cd /tmp && sudo -u citoviso psql -d citoviso -X -A -t -q -f -"], { input: q, encoding: "utf8", maxBuffer: 1 << 30 });
  return out.split("\n").filter((l) => l.length);
}
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

interface Row { id: string; name: string; lat: number | null; lng: number | null; raw: Record<string, unknown>; qualification?: string | null }
const leadOf = (r: Row): BusinessLead => ({ name: r.name, city: String(r.raw.city ?? ""), lat: r.lat, lon: r.lng, phone: String(r.raw.phone ?? "") });

// ---- input -------------------------------------------------------------------------------------------------------
let rows: Row[];
if (JSONL) {
  rows = readFileSync(JSONL, "utf8").split("\n").filter(Boolean).map((l) => {
    const x = JSON.parse(l) as { id: string; name: string; city: string; lat: number | null; lon: number | null; phone?: string; address?: string; qualification?: string };
    return { id: x.id, name: x.name, lat: x.lat, lng: x.lon, qualification: x.qualification ?? "no_site", raw: { city: x.city, phone: x.phone ?? "", address: x.address ?? "", country: CC } };
  });
} else {
  rows = sql(`select json_build_object('id',l.id,'name',l.name,'lat',l.lat,'lng',l.lng,'raw',l.raw,'qualification',l.qualification)
      from lead l where upper(coalesce(l.raw->>'country',''))=${lit(CC)} and l.contact_block_at is null
       and l.lifecycle_status not in ('disqualified')
       ${ALL ? "" : "and l.qualification='no_site'"}
       and btrim(coalesce(l.raw->>'email',''))=''
       and not exists (select 1 from prospect p where p.lead_id=l.id and coalesce(p.sent_at,p.email_sent_at,p.sms_sent_at,p.mms_sent_at) is not null)
     order by case l.qualification when 'no_site' then 0 when 'outdated' then 1 else 2 end, l.created_at desc;`)
    .map((l) => JSON.parse(l) as Row);
}

const reservedByOthers = new Set<string>();
if (!JSONL && existsSync(FOGLALAS))
  for (const l of readFileSync(FOGLALAS, "utf8").split("\n")) {
    try {
      const r = JSON.parse(l) as { lead_id: string; session: string; ts: string };
      if (r.session !== SESSION && Date.now() - Date.parse(r.ts) < 864e5) reservedByOthers.add(r.lead_id);
    } catch {}
  }
const reserve = (id: string) => (DRY || JSONL ? undefined : appendFileSync(FOGLALAS, JSON.stringify({ lead_id: id, session: SESSION, ts: new Date().toISOString() }) + "\n"));
const DONE = path.join(OUT, "done.tsv");
const doneAt = new Map<string, number>();
if (!JSONL && existsSync(DONE)) for (const l of readFileSync(DONE, "utf8").split("\n")) { const [id, at] = l.split("\t"); if (id && at) doneAt.set(id, Date.parse(at)); }
const markDone = (id: string) => (DRY || JSONL ? undefined : appendFileSync(DONE, `${id}\t${new Date().toISOString()}\n`));

// ---- the sources --------------------------------------------------------------------------------------------------
const records = new BusinessRecordFetcher();
setBusinessGateFetcher(records); // the gate reads the same records from the same cache (no second request)
const net = httpFetcher(15000);
const fetcher: Fetcher = (url) => net(url);

async function gate(r: Row, email: string, url: string): Promise<string | null> {
  const day = new Date().toISOString().slice(0, 10);
  const raw = r.raw;
  const contacts = [...(Array.isArray(raw.contacts) ? (raw.contacts as unknown[]) : []), { kind: "email", value: email, source: "curator", sourceUrl: url, accepted: true, firstSeen: day }];
  const lead = evidenceLeadFromRaw(r.name, r.lat, r.lng, { ...raw, email, contacts, contactEvidence: undefined });
  try {
    const ev = await findContactEvidence(lead, fetcher, async () => [], new Date());
    return ev && normEmail(ev.email) === email ? ev.kind : null;
  } catch {
    return null;
  }
}

/** The business behind a record (one owner = one registry number, else one business name). */
const ownerKey = (rec: BusinessRecord): string => (rec.registryNo ? `no:${rec.registryNo}` : `name:${rec.businessName.trim().toLowerCase()}`);

const proven: { r: Row; email: string; rec: BusinessRecord; how: string; kind: string }[] = [];
const managedOut = path.join(RUN, "managed.jsonl");
const detail = path.join(RUN, "detail.jsonl");
let blocked = false;
for (const r of rows) {
  if (tally.leads >= LIMIT || blocked) break;
  if (reservedByOthers.has(r.id)) { tally.reserved++; continue; }
  if (Date.now() - (doneAt.get(r.id) ?? 0) < REJUDGE_MS) { tally.recent++; continue; }
  tally.leads++;
  const lead = leadOf(r);
  if (lead.lat == null || lead.lon == null) tally.noPin++;
  const seen = { read: 0, cards: 0, hits: 0 };
  let found;
  try {
    found = await findBusinessRecords(lead, SOURCES, records, seen);
  } catch (e) {
    if (e instanceof BusinessSourceBlocked) { blocked = true; tally.braked++; report.push(`FÉK ${String(e.message)}`); break; }
    report.push(`HIBA ${r.id.slice(0, 8)}: ${String((e as Error).message)}`);
    continue;
  }
  tally.cards += seen.cards;
  tally.hits += seen.hits;
  tally.read += seen.read;
  const ok = new Map<string, { rec: BusinessRecord; how: string; kind: string }>();
  for (const { rec, how } of found) {
    tally.proven_rule++;
    if (how === "phone") tally.by_phone++;
    else tally.by_name++;
    if (!rec.emails.length) { tally.noMail++; continue; }
    const { own, agency } = ownerMailboxes(rec, r.name);
    if (agency.length) {
      tally.managed++;
      appendFileSync(managedOut, JSON.stringify({ lead: r.id, name: r.name, city: lead.city, record: rec.url, business: rec.businessName, emails: agency }) + "\n");
    }
    for (const email of own.map(normEmail)) {
      if (ok.has(email)) continue;
      const kind = await gate(r, email, rec.url);
      if (kind) { tally.gate_ok++; ok.set(email, { rec, how, kind }); }
      else { tally.gate_no++; report.push(`KAPU-NEM ${r.id.slice(0, 8)} ${r.name} · ${lead.city} · ${email} ← ${rec.url} [${how}]`); }
    }
  }
  appendFileSync(detail, JSON.stringify({ id: r.id, name: r.name, city: lead.city, phone: lead.phone, seen, records: found.map((x) => ({ src: x.rec.source, url: x.rec.url, how: x.how, km: x.km, business: x.rec.businessName, registryNo: x.rec.registryNo, address: x.rec.address, emails: x.rec.emails, phones: x.rec.phones })), proven: [...ok.keys()] }) + "\n");
  markDone(r.id);
  // two different businesses proven for one lead (by name only) = the name does not single out one lodging
  const owners = new Set([...ok.values()].map((v) => ownerKey(v.rec)));
  if (ok.size > 1 && owners.size > 1) { tally.ambiguous++; report.push(`KÉTES ${r.id.slice(0, 8)} ${r.name} · ${lead.city}: ${[...ok.keys()].join(", ")}`); continue; }
  if (ok.size >= 1) {
    // one business, several addresses: the phone-proven record's first, else the company register's, else the first
    const best = [...ok].sort((a, b) => Number(a[1].how !== "phone") - Number(b[1].how !== "phone") || Number(a[1].rec.source !== "gemi") - Number(b[1].rec.source !== "gemi"))[0]!;
    proven.push({ r, email: best[0], ...best[1] });
  }
}

// one address, one lead (the chain's rule); one business behind every lead of a shared address: one lead gets it
const perEmail = new Map<string, number>();
for (const p of proven) perEmail.set(p.email, (perEmail.get(p.email) ?? 0) + 1);
const quoted = [...perEmail.keys()].map(lit).join(",");
const carried = new Set(!JSONL && quoted ? sql(`select distinct lower(btrim(raw->>'email')) from lead where lower(btrim(raw->>'email')) in (${quoted});`) : []);
const heldOut = path.join(RUN, "tartva.jsonl");
const heldAll = path.join(OUT, "tartva.jsonl");
const ownerPick = new Map<string, string>();
for (const email of perEmail.keys()) {
  if ((perEmail.get(email) ?? 0) < 2 || carried.has(email)) continue;
  const group = proven.filter((p) => p.email === email);
  if (new Set(group.map((p) => ownerKey(p.rec))).size !== 1) continue;
  const pick = [...group].sort((a, b) => Number(a.r.qualification !== "no_site") - Number(b.r.qualification !== "no_site") || a.r.id.localeCompare(b.r.id))[0]!;
  ownerPick.set(email, pick.r.id);
}
for (const { r, email, rec, how, kind } of proven) {
  const city = String(r.raw.city ?? "");
  const pick = ownerPick.get(email);
  if (pick && pick !== r.id) {
    tally.held++;
    const line = { t: new Date().toISOString(), lead: r.id, name: r.name, city, email, business: rec.businessName, registryNo: rec.registryNo, record: rec.url, outreachLead: pick, why: "egy gazda több szállása (ugyanaz a vállalkozás)" };
    appendFileSync(heldOut, JSON.stringify(line) + "\n");
    if (!DRY && !JSONL) appendFileSync(heldAll, JSON.stringify(line) + "\n");
    report.push(`TARTVA ${r.id.slice(0, 8)} ${r.name} · ${city} · ${email} — ${line.why}, a megkeresést ${pick.slice(0, 8)} kapja`);
    continue;
  }
  if (!pick && ((perEmail.get(email) ?? 0) > 1 || carried.has(email))) {
    tally.shared++;
    report.push(`KÖZÖS ${r.id.slice(0, 8)} ${r.name} · ${city} · ${email} — ${carried.has(email) ? "más lead már viseli" : "több lead kapná"}, egyikhez sem írjuk`);
    continue;
  }
  tally.from[rec.source] = (tally.from[rec.source] ?? 0) + 1;
  if (DRY || JSONL) { tally.written++; report.push(`${JSONL ? "MÉR" : "DRY"} ${r.id.slice(0, 8)} ${r.name} · ${city} · ${email} ← ${rec.url} [${rec.source}, ${how}, kapu: ${kind}]`); continue; }
  reserve(r.id);
  const raw = r.raw as Record<string, string>;
  appendFileSync(WRITES, JSON.stringify({
    lead: r.id, op: "data", method: "POST", path: `/lead/${r.id}/data`, contentType: "application/x-www-form-urlencoded",
    form: { name: raw.name ?? r.name, phone: raw.phone ?? "", email: [email], emailPrimary: "0", website: raw.website ?? "", address: raw.address ?? "", country: raw.country ?? CC, city, ownerIntro: raw.ownerIntro ?? "" },
    fills: { email }, sources: { email: [`${rec.source}:${rec.url}`] },
    precheck: { emptyBefore: ["email"] },
  }) + "\n");
  tally.written++;
  report.push(`ÍR ${r.id.slice(0, 8)} ${r.name} · ${city} · ${email} ← ${rec.url} [${rec.source}, ${how}, kapu: ${kind}]`);
}

if (!JSONL)
  for (const src of SOURCES)
    appendFileSync(HEALTH, JSON.stringify({ t: Math.floor(Date.now() / 1000), src, cc: CC, kind: records.braked(src) ? "error" : tally.read ? "ok" : "empty", code: records.braked(src) ? 429 : 0 }) + "\n");
writeFileSync(path.join(RUN, "report.txt"), [JSON.stringify({ ...tally, fetch: records.stats }), ...report].join("\n") + "\n");
console.log(JSON.stringify({ ...tally, fetch: records.stats, run: RUN }));
if (existsSync(WRITES)) console.log(`writes: ${WRITES}`);
