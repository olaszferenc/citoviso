// REG-MATCH — the country's lodging register as a contact source (src/scraper/lodgingRegister.ts; PT: RNAL), against
// the e-mail-less leads of the register's country, judged by the REAL evidence gate (the landed findContactEvidence)
// before anything is written. PT alap 2026-12-16 (brief pt-inditas/A-portugal-alap, step 3).
//
// Rule (no lead-, town- or file-specific step):
//   tie    — the record id the lodging prints: on its OWN identity-checked listing page (raw.registerIds, written by
//            scripts/portal-page-read.mts — Booking „License number: 12345/AL”), in its name or text; ONLY as fallback a record of the register's
//            open extract within 1.5 km whose name carries EXACTLY the lead name's distinctive words (matchRegisterRows);
//   read   — the record page (≤ 1 request a second, cached 30 days; a 403 / 429 brakes the source for an hour);
//   prove  — the listing's id AND the record is in the lead's town, or the record names the lodging AND its town, or a
//            holder's phone is the lead's (recordProvesLead);
//   holder — a company holder (a management office: NIPC 5… / 6… / 9…), and a person holder's agency mailbox (a domain
//            naming neither the holder nor the lodging: holderOwnMailbox) are MARKED (out/managed.jsonl), never written
//            as the owner's own address; a person holder's own address goes to the gate;
//   judge  — the address with the record page as its curator source → the gate's evidence (the page served from the
//            fetcher's cache, no second request); exactly one proven person address → op data (source rnal:<record>);
//   owner  — an address proven for several leads of the run, every one of them from a record of the SAME person holder
//            (one NIF — one owner, several lodgings, or two Maps points of one lodging): ONE lead gets it (no_site first,
//            then the lead id), the others are HELD (<run>/tartva.jsonl + <out>/tartva.jsonl), no question asked — the chain's
//            rule „egy gazda több szállása → egy megkeresés” (coordinator 2026-12-16; MEMORY 2026-10-09);
//   one    — any other address proven for two leads of the run, or already carried by another lead, goes to neither; records the
//            name ties held by two different holders (no phone proof) single out no lodging: none is written;
//   done   — a judged lead is stamped (out/done.tsv) and not judged again for 7 days.
// Reserved leads (../kontakt/foglalas.jsonl, 24 h, another session) are skipped; a written lead is reserved first.
// Health line per run → ~/rc-briefs/uj-lanc/forras-egeszseg.jsonl (src <register id>).
//
// Input: the DB (CIT_DB=dev: the dev DB on this box; unset / prod: the live DB, READ only — writes go through apply.mjs),
//        or --jsonl <file> (a measurement: {id,name,city,lat,lon,phone,text} per line; nothing is written).
// Usage (cwd = repo root): CIT_DB=dev npx tsx ops/lanc/kontakt-reg/reg-match.mts [--cc PT] [--limit N] [--reads N] [--dry]
//                          npx tsx ops/lanc/kontakt-reg/reg-match.mts --jsonl leads.jsonl --out DIR   (measurement)
//   → prints "writes: <file>" (the chain's apply.mjs format) as its last line when something was found
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { evidenceLeadFromRaw, findContactEvidence, httpFetcher, normEmail, storedRegisterIds, type Fetcher } from "../../../src/scraper/contactEvidence.ts";
import {
  holderOwnMailbox,
  indexRows, lodgingRegister, matchRegisterRows, recordProvesLead, RegisterBlocked, RegisterFetcher,
  type RegisterLead, type RegisterRecord, type RegisterRow,
} from "../../../src/scraper/lodgingRegister.ts";
import { leadPlaceFtid, pageRegisterIds, placeRegisterIds } from "../../../src/scraper/registerPlaces.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);
const CC = opt("--cc", "PT").toUpperCase();
const DRY = argv.includes("--dry");
const JSONL = argv.includes("--jsonl") ? opt("--jsonl", "") : "";
const LIMIT = Number(opt("--limit", "100000"));
const MAX_READS = Number(opt("--reads", "300"));
const DB = process.env.CIT_DB ?? "prod";
if (DB !== "prod" && DB !== "dev") throw new Error(`CIT_DB=${DB}: prod vagy dev`);
const UJ = "/home/citoviso/rc-briefs/uj-lanc";
const OUT = opt("--out", process.env.REG_OUT ?? path.join(UJ, "kontakt-reg", DB === "dev" ? "out-dev" : "out"));
const FOGLALAS = path.join(process.env.KONTAKT_DIR ?? path.join(UJ, "kontakt"), "foglalas.jsonl");
const HEALTH = path.join(UJ, "forras-egeszseg.jsonl");
const SESSION = process.env.SESSION ?? "cit10b0f46a";
const REJUDGE_MS = 7 * 864e5;

const reg = lodgingRegister(CC);
if (!reg) throw new Error(`${CC}: nincs szállás-regiszter`);
mkdirSync(OUT, { recursive: true });
const RUN = path.join(OUT, `run-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`);
mkdirSync(RUN, { recursive: true });
const WRITES = path.join(RUN, "writes.jsonl");
const report: string[] = [];
const tally = {
  leads: 0, tied_id: 0, tied_name: 0, untied: 0, read: 0, notFound: 0, proven_rule: 0, managed: 0, noMail: 0,
  gate_ok: 0, gate_no: 0, ambiguous: 0, shared: 0, held: 0, written: 0, reserved: 0, recent: 0, braked: 0,
};

function sql(q: string): string[] {
  const out = DB === "dev"
    ? execFileSync("psql", ["-X", "-A", "-t", "-q", "-f", "-"], { input: q, encoding: "utf8", maxBuffer: 1 << 30, env: { ...process.env, PGHOST: process.env.PGHOST ?? "/tmp", PGPORT: process.env.PGPORT ?? "5433", PGUSER: process.env.PGUSER ?? "postgres", PGDATABASE: "citoviso_dev" } })
    : execFileSync("ssh", ["citoprod", "cd /tmp && sudo -u citoviso psql -d citoviso -X -A -t -q -f -"], { input: q, encoding: "utf8", maxBuffer: 1 << 30 });
  return out.split("\n").filter((l) => l.length);
}
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

// the register pass's finds (felderito/<out>/*-reg/reg-places.jsonl): place ftid → the register row it was found for
const PLACE_IDS = (() => {
  const base = path.join(UJ, "felderito", DB === "dev" ? "out-dev" : "out");
  const lines: string[] = [];
  if (existsSync(base))
    for (const d of readdirSync(base)) {
      const f = path.join(base, d, "reg-places.jsonl");
      if (d.endsWith("-reg") && existsSync(f)) lines.push(...readFileSync(f, "utf8").split("\n"));
    }
  return placeRegisterIds(lines);
})();

// the register step's own Booking reads (reg-pages.mts → <out>/pages/*.jsonl): lead id → the ids its identity-checked page
// printed, and when that page was read (a lead judged before its page gave a number is judged again)
const PAGE_IDS = new Map<string, string[]>();
const PAGE_AT = new Map<string, number>();
{
  const dir = path.join(OUT, "pages");
  if (existsSync(dir))
    for (const f of readdirSync(dir).filter((f) => f.endsWith(".jsonl")).sort()) {
      const at = Date.parse(`${f.slice(0, 4)}-${f.slice(4, 6)}-${f.slice(6, 8)}T${f.slice(8, 10)}:${f.slice(10, 12)}:00Z`);
      for (const [id, ids] of pageRegisterIds(readFileSync(path.join(dir, f), "utf8").split("\n"))) {
        PAGE_IDS.set(id, [...new Set([...(PAGE_IDS.get(id) ?? []), ...ids])]);
        if (!Number.isNaN(at)) PAGE_AT.set(id, Math.max(PAGE_AT.get(id) ?? 0, at));
      }
    }
}

interface Row { id: string; name: string; lat: number | null; lng: number | null; raw: Record<string, unknown>; qualification?: string | null }
const leadOf = (r: Row): RegisterLead => {
  const raw = r.raw;
  const text = [raw.description, JSON.stringify(raw.listings ?? ""), JSON.stringify(raw.portalProfiles ?? "")].map((x) => String(x ?? "")).join("\n");
  return { name: r.name, city: String(raw.city ?? ""), lat: r.lat, lon: r.lng, phone: String(raw.phone ?? ""), text, ids: [...storedRegisterIds(raw), ...(PLACE_IDS.get(leadPlaceFtid(raw) ?? "") ?? []), ...(PAGE_IDS.get(r.id) ?? [])] };
};

// ---- input -------------------------------------------------------------------------------------------------------
let rows: Row[];
if (JSONL) {
  rows = readFileSync(JSONL, "utf8").split("\n").filter(Boolean).map((l) => {
    const x = JSON.parse(l) as { id: string; name: string; city: string; lat: number | null; lon: number | null; phone?: string; text?: string; registerIds?: unknown[] };
    return { id: x.id, name: x.name, lat: x.lat, lng: x.lon, raw: { city: x.city, phone: x.phone ?? "", description: x.text ?? "", country: CC, registerIds: x.registerIds ?? [] } };
  });
} else {
  rows = sql(`select json_build_object('id',l.id,'name',l.name,'lat',l.lat,'lng',l.lng,'raw',l.raw,'qualification',l.qualification)
      from lead l where upper(coalesce(l.raw->>'country',''))=${lit(CC)} and l.contact_block_at is null
       and l.lifecycle_status not in ('disqualified')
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

// ---- the register ---------------------------------------------------------------------------------------------------
const extract = reg.rows();
const byId = new Map<string, RegisterRow>(extract.map((r) => [r.id, r]));
const byName = indexRows(extract);
const pages = new RegisterFetcher(reg);
// the gate reads the record page from the register's cache (no second request); every other page over the network
const net = httpFetcher(15000);
const fetcher: Fetcher = async (url) => pages.cached(url) ?? net(url);

async function gate(r: Row, email: string, url: string): Promise<string | null> {
  const day = new Date().toISOString().slice(0, 10);
  const raw = r.raw;
  const contacts = [...(Array.isArray(raw.contacts) ? (raw.contacts as unknown[]) : []), { kind: "email", value: email, source: "curator", sourceUrl: url, accepted: true, firstSeen: day }];
  // the register pass's find counts as the lead's own printed id (placeRegisterIds): the gate proves it as listing_id
  const placeIds = [
    ...(PLACE_IDS.get(leadPlaceFtid(raw) ?? "") ?? []).map((id) => ({ cc: CC, id, url: "reg-places", at: day })),
    ...(PAGE_IDS.get(r.id) ?? []).map((id) => ({ cc: CC, id, url: "reg-pages", at: day })),
  ];
  const registerIds = [...(Array.isArray(raw.registerIds) ? raw.registerIds : []), ...placeIds];
  const lead = evidenceLeadFromRaw(r.name, r.lat, r.lng, { ...raw, registerIds, email, contacts, contactEvidence: undefined });
  try {
    const ev = await findContactEvidence(lead, fetcher, async () => [], new Date());
    return ev && normEmail(ev.email) === email ? ev.kind : null;
  } catch {
    return null;
  }
}

const proven: { r: Row; email: string; rec: RegisterRecord; how: string; kind: string; nif: string }[] = [];
const managedOut = path.join(RUN, "managed.jsonl");
const detail = path.join(RUN, "detail.jsonl");
let reads = 0;
let blocked = false;
for (const r of rows) {
  if (tally.leads >= LIMIT || blocked) break;
  if (reservedByOthers.has(r.id)) { tally.reserved++; continue; }
  if (Date.now() - (doneAt.get(r.id) ?? 0) < REJUDGE_MS && !((PAGE_AT.get(r.id) ?? 0) > (doneAt.get(r.id) ?? 0))) { tally.recent++; continue; }
  tally.leads++;
  const lead = leadOf(r);
  const cands = matchRegisterRows(lead, reg, byId, byName);
  if (!cands.length) { tally.untied++; appendFileSync(detail, JSON.stringify({ id: r.id, name: r.name, city: lead.city, tie: null }) + "\n"); continue; }
  if (cands[0]!.tie === "id") tally.tied_id++;
  else tally.tied_name++;
  const ok = new Map<string, { rec: RegisterRecord; how: string; kind: string }>();
  const seen: unknown[] = [];
  // the holders of the records the NAME proves: two different holders = the name does not single out one lodging
  const nameHolders = new Set<string>();
  let byPhone = false;
  for (const c of cands.slice(0, 3)) {
    if (reads >= MAX_READS) break;
    let rec: RegisterRecord;
    try {
      rec = await pages.record(c.row.id);
      reads++;
    } catch (e) {
      if (e instanceof RegisterBlocked) { blocked = true; tally.braked++; report.push(`FÉK ${String(e.message)}`); break; }
      report.push(`HIBA ${c.row.id}: ${String((e as Error).message)}`);
      continue;
    }
    tally.read++;
    if (!rec.found) { tally.notFound++; seen.push({ nr: rec.id, found: false }); continue; }
    const how = recordProvesLead(rec, lead);
    seen.push({ nr: rec.id, tie: c.tie, km: c.km, recName: rec.name, recTown: rec.locality, how, holders: rec.holders.map((h) => ({ collective: h.collective, emails: h.emails, phones: h.phones })) });
    if (!how) continue;
    tally.proven_rule++;
    if (how === "phone" || how === "listing_id") byPhone = true;
    else for (const h of rec.holders) nameHolders.add(h.taxId || h.name.toLowerCase());
    for (const h of rec.holders) {
      if (h.collective) {
        tally.managed++;
        appendFileSync(managedOut, JSON.stringify({ lead: r.id, name: r.name, city: lead.city, record: rec.url, holder: h.name, taxId: h.taxId, emails: h.emails }) + "\n");
        continue;
      }
      if (!h.emails.length) { tally.noMail++; continue; }
      // a person holder publishing an agency's mailbox: a management office (holderOwnMailbox), marked, never written
      const agency = h.emails.filter((m) => !holderOwnMailbox(m, h.name, [rec.name, r.name]));
      if (agency.length) {
        tally.managed++;
        appendFileSync(managedOut, JSON.stringify({ lead: r.id, name: r.name, city: lead.city, record: rec.url, holder: "(magánszemély, kezelő-postafiók)", taxId: "", emails: agency }) + "\n");
      }
      for (const e0 of h.emails.filter((m) => holderOwnMailbox(m, h.name, [rec.name, r.name]))) {
        const email = normEmail(e0);
        if (ok.has(email)) continue;
        const kind = await gate(r, email, rec.url);
        if (kind) { tally.gate_ok++; ok.set(email, { rec, how, kind }); }
        else { tally.gate_no++; report.push(`KAPU-NEM ${r.id.slice(0, 8)} ${r.name} · ${lead.city} · ${email} ← ${rec.url} [${how}]`); }
      }
    }
  }
  appendFileSync(detail, JSON.stringify({ id: r.id, name: r.name, city: lead.city, tie: cands[0]!.tie, records: seen, proven: [...ok.keys()] }) + "\n");
  markDone(r.id);
  if (!byPhone && nameHolders.size > 1 && ok.size) {
    tally.ambiguous++;
    report.push(`TÖBB-GAZDA ${r.id.slice(0, 8)} ${r.name} · ${lead.city}: a névvel ${nameHolders.size} gazda adatlapja egyezik`);
    continue;
  }
  if (ok.size > 1) { tally.ambiguous++; report.push(`KÉTES ${r.id.slice(0, 8)} ${r.name} · ${lead.city}: ${[...ok.keys()].join(", ")}`); continue; }
  if (ok.size === 1) {
    const [email, v] = [...ok][0]!;
    // the person holder publishing the address (its tax id: the owner's identity for „one owner, one outreach”)
    const nif = v.rec.holders.find((h) => !h.collective && h.emails.some((m) => normEmail(m) === email))?.taxId ?? "";
    proven.push({ r, email, ...v, nif });
  }
}

// one address, one lead (the chain's rule)
const perEmail = new Map<string, number>();
for (const p of proven) perEmail.set(p.email, (perEmail.get(p.email) ?? 0) + 1);
const quoted = [...perEmail.keys()].map(lit).join(",");
const carried = new Set(!JSONL && quoted ? sql(`select distinct lower(btrim(raw->>'email')) from lead where lower(btrim(raw->>'email')) in (${quoted});`) : []);
// one owner (one NIF) behind every lead of a shared address: one lead gets it, the others are held
const heldOut = path.join(RUN, "tartva.jsonl");
const heldAll = path.join(OUT, "tartva.jsonl");
const ownerPick = new Map<string, string>();
for (const email of perEmail.keys()) {
  if ((perEmail.get(email) ?? 0) < 2 || carried.has(email)) continue;
  const group = proven.filter((p) => p.email === email);
  const nifs = new Set(group.map((p) => p.nif));
  if (nifs.size !== 1 || !/^\d{6,}$/.test([...nifs][0]!)) continue;
  const pick = [...group].sort((a, b) => Number(a.r.qualification !== "no_site") - Number(b.r.qualification !== "no_site") || a.r.id.localeCompare(b.r.id))[0]!;
  ownerPick.set(email, pick.r.id);
}
for (const { r, email, rec, how, kind, nif } of proven) {
  const city = String(r.raw.city ?? "");
  const pick = ownerPick.get(email);
  if (pick && pick !== r.id) {
    tally.held++;
    const twin = proven.find((p) => p.r.id === pick)?.rec.id === rec.id;
    const line = { t: new Date().toISOString(), lead: r.id, name: r.name, city, email, nif, record: rec.url, outreachLead: pick, why: twin ? "ugyanaz a szállás (ugyanaz a regiszter-adatlap)" : "egy gazda több szállása" };
    appendFileSync(heldOut, JSON.stringify(line) + "\n");
    if (!DRY && !JSONL) appendFileSync(heldAll, JSON.stringify(line) + "\n");
    report.push(`TARTVA ${r.id.slice(0, 8)} ${r.name} · ${city} · ${email} — ${line.why} (NIF ${nif}), a megkeresést ${pick.slice(0, 8)} kapja`);
    continue;
  }
  if (!pick && ((perEmail.get(email) ?? 0) > 1 || carried.has(email))) {
    tally.shared++;
    report.push(`KÖZÖS ${r.id.slice(0, 8)} ${r.name} · ${city} · ${email} — ${carried.has(email) ? "más lead már viseli" : "több lead kapná"}, egyikhez sem írjuk`);
    continue;
  }
  if (DRY || JSONL) { tally.written++; report.push(`${JSONL ? "MÉR" : "DRY"} ${r.id.slice(0, 8)} ${r.name} · ${city} · ${email} ← ${rec.url} [${how}, kapu: ${kind}]`); continue; }
  reserve(r.id);
  const raw = r.raw as Record<string, string>;
  appendFileSync(WRITES, JSON.stringify({
    lead: r.id, op: "data", method: "POST", path: `/lead/${r.id}/data`, contentType: "application/x-www-form-urlencoded",
    form: { name: raw.name ?? r.name, phone: raw.phone ?? "", email: [email], emailPrimary: "0", website: raw.website ?? "", address: raw.address ?? "", country: raw.country ?? CC, city, ownerIntro: raw.ownerIntro ?? "" },
    fills: { email }, sources: { email: [`${reg.id}:${rec.url}`] },
    precheck: { emptyBefore: ["email"] },
  }) + "\n");
  tally.written++;
  report.push(`ÍR ${r.id.slice(0, 8)} ${r.name} · ${city} · ${email} ← ${rec.url} [${how}, kapu: ${kind}]`);
}

if (!JSONL) appendFileSync(HEALTH, JSON.stringify({ t: Math.floor(Date.now() / 1000), src: reg.id, cc: CC, kind: blocked ? "error" : tally.read ? "ok" : "empty", code: blocked ? 429 : 0 }) + "\n");
writeFileSync(path.join(RUN, "report.txt"), [JSON.stringify({ ...tally, fetch: pages.stats }), ...report].join("\n") + "\n");
console.log(JSON.stringify({ ...tally, fetch: pages.stats, run: RUN }));
if (existsSync(WRITES)) console.log(`writes: ${WRITES}`);
