// FT-MATCH — national host directories that show each listed lodging's own e-mail (falusiturizmus.eu, the Hungarian
// rural-tourism association: ~870 lodgings, every card with mailto + phone + street) against the e-mail-less leads of
// the directory's country, judged by the REAL evidence gate (the landed findContactEvidence) before anything is written.
//
// Why (címzett-koordinátor 12-07): the HU no-email queue (1842 held „TARTVA: e-mail-cím nélkül”) is fed only by web
// search, and every engine refuses the dev box most of the day. A directory page needs no search. Blind measurement
// 12-07 (no lead seen before the rule): 36 candidates → the gate proved 25 leads, 0 wrong (17 by the page's phone =
// the lead's, 8 by the lead's street + house number on the page); the rest named another lodging / town. 12-08 with
// the exact-word match: 28 candidates → 24 proven, 0 wrong; 12 of them already carried by another lead (same lodging
// twice in the DB) → 12 written.
//
// Rule (no lead-, town- or file-specific step):
//   index  — the directory's list pages ({page}, until a page brings no new card) → its detail pages (cached 7 days);
//            per card: url, slug words, mailto addresses minus the directory's own (on ≥ 40 % of the cards).
//   match  — an e-mail-less lead of the directory's country (held with the no-e-mail note, not blocked, never
//            contacted): the card's slug carries exactly the name's distinctive words (the gate's
//            distinctiveNameWords, ≥ 3 letters, type words and the lead's town words dropped on both sides), and the
//            card names the lead's town.
//   judge  — each address of the card, given to the gate as the lead's address with the card as its curator source:
//            the gate's evidence for THAT address (any kind: the card, or the own site / Maps card it leads to).
//            Exactly one proven address → op data (source falusiturizmus:<card>), else nothing (two proven = which?).
//   one    — an address proven for two leads of the run, or already carried by another lead, goes to neither (the
//            chain's rule, scripts/contact-discover-run.mts).
//   done   — every judged lead is stamped (out/done.tsv, lead + date) and not judged again for 7 days.
// Reserved leads (../kontakt/foglalas.jsonl, 24 h, another session) are skipped; a written lead is reserved first.
// Health line per run → ~/rc-briefs/uj-lanc/forras-egeszseg.jsonl (src ft, the registry's forrás-napló).
//
// Usage (cwd = repo root): npx tsx ops/lanc/kontakt-ft/ft-match.mts [--limit N] [--dry]
//   → prints "writes: <file>" (the chain's apply.mjs format) as its last line when something was found
import { readFileSync, existsSync, mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import { evidenceLeadFromRaw, findContactEvidence, httpFetcher, normEmail, distinctiveNameWords } from "../../../src/scraper/contactEvidence.ts";

const OUT = process.env.FT_OUT ?? "/home/citoviso/rc-briefs/uj-lanc/kontakt-ft/out";
const FOGLALAS = path.join(process.env.KONTAKT_DIR ?? "/home/citoviso/rc-briefs/uj-lanc/kontakt", "foglalas.jsonl");
const HEALTH = path.join(process.env.HOME ?? "/home/citoviso", "rc-briefs/uj-lanc/forras-egeszseg.jsonl");
const SESSION = process.env.SESSION ?? "cit97b73b2b";
const NO_EMAIL_NOTE = "TARTVA: e-mail-cím nélkül%";
const argv = process.argv.slice(2);
const DRY = argv.includes("--dry");
const LIMIT = argv.includes("--limit") ? Number(argv[argv.indexOf("--limit") + 1]) : 100000;
const GAP_MS = 1500;
const CACHE_MS = 7 * 864e5;
const REJUDGE_MS = 7 * 864e5;

/** The directories: country data of this step (one national list per entry). */
const DIRS = [
  {
    id: "falusiturizmus", cc: "HU",
    list: "https://falusiturizmus.eu/szallashelyek/page/{page}/", first: "https://falusiturizmus.eu/szallashelyek/", maxPages: 120,
    card: /https:\/\/falusiturizmus\.eu\/szallas\/[a-z0-9-]+\//g,
  },
] as const;

mkdirSync(path.join(OUT, "pages"), { recursive: true });
const RUN = path.join(OUT, `run-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`);
mkdirSync(RUN, { recursive: true });
const WRITES = path.join(RUN, "writes.jsonl");
const report: string[] = [];
const tally = { cards: 0, leads: 0, candidates: 0, judged: 0, proven: 0, ambiguous: 0, none: 0, reserved: 0, recent: 0, shared: 0, written: 0 };
const proven: { r: { id: string; name: string; raw: Record<string, unknown> }; city: string; cc: string; dirId: string; email: string; hit: { url: string; kind: string } }[] = [];

const fold = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
let lastFetch = 0;
async function page(url: string): Promise<string> {
  const f = path.join(OUT, "pages", createHash("sha1").update(url).digest("hex") + ".html");
  if (existsSync(f) && Date.now() - Number(execFileSync("stat", ["-c", "%Y", f]).toString()) * 1000 < CACHE_MS) return readFileSync(f, "utf8");
  const wait = lastFetch + GAP_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastFetch = Date.now();
  try {
    const r = await fetch(url, { headers: { "user-agent": UA, "accept-language": "hu,en;q=0.7" }, signal: AbortSignal.timeout(30000) });
    if (!r.ok) return "";
    const h = await r.text();
    writeFileSync(f, h);
    return h;
  } catch {
    return "";
  }
}

function prodQuery(sqlText: string): string[] {
  const out = execFileSync("ssh", ["citoprod", "cd /tmp && sudo -u citoviso psql -d citoviso -X -A -t -q -f -"], { input: sqlText, encoding: "utf8", maxBuffer: 1024 * 1024 * 1024 });
  return out.split("\n").filter((l) => l.length);
}

const health = (cc: string, kind: "ok" | "empty" | "error") =>
  appendFileSync(HEALTH, JSON.stringify({ t: Math.floor(Date.now() / 1000), src: "ft", cc, kind, code: 0 }) + "\n");

// ---- reservations / done ------------------------------------------------------------------------------------------
const reservedByOthers = new Set<string>();
if (existsSync(FOGLALAS))
  for (const l of readFileSync(FOGLALAS, "utf8").split("\n")) {
    try {
      const r = JSON.parse(l) as { lead_id: string; session: string; ts: string };
      if (r.session !== SESSION && Date.now() - Date.parse(r.ts) < 864e5) reservedByOthers.add(r.lead_id);
    } catch {}
  }
const reserve = (id: string) => (DRY ? undefined : appendFileSync(FOGLALAS, JSON.stringify({ lead_id: id, session: SESSION, ts: new Date().toISOString() }) + "\n"));
const DONE = path.join(OUT, "done.tsv");
const doneAt = new Map<string, number>();
if (existsSync(DONE)) for (const l of readFileSync(DONE, "utf8").split("\n")) { const [id, at] = l.split("\t"); if (id && at) doneAt.set(id, Date.parse(at)); }
const markDone = (id: string) => (DRY ? undefined : appendFileSync(DONE, `${id}\t${new Date().toISOString()}\n`));

// ---- the gate ----------------------------------------------------------------------------------------------------
const fetcher = httpFetcher(15000);
async function proves(raw: Record<string, unknown>, name: string, lat: number | null, lng: number | null, email: string, url: string): Promise<string | null> {
  const day = new Date().toISOString().slice(0, 10);
  const contacts = [...(Array.isArray(raw.contacts) ? (raw.contacts as unknown[]) : []), { kind: "email", value: email, source: "curator", sourceUrl: url, accepted: true, firstSeen: day }];
  const lead = evidenceLeadFromRaw(name, lat, lng, { ...raw, email, contacts, contactEvidence: undefined });
  try {
    const ev = await findContactEvidence(lead, fetcher, async () => [], new Date());
    return ev && normEmail(ev.email) === email ? ev.kind : null;
  } catch {
    return null;
  }
}

// ---- per directory -----------------------------------------------------------------------------------------------
for (const dir of DIRS) {
  // index: list pages until one brings no new card
  const cardUrls: string[] = [];
  for (let p = 1; p <= dir.maxPages; p++) {
    const h = await page(p === 1 ? dir.first : dir.list.replace("{page}", String(p)));
    const fresh = [...new Set(h.match(dir.card) ?? [])].filter((u) => !cardUrls.includes(u));
    if (!fresh.length) break;
    cardUrls.push(...fresh);
  }
  if (!cardUrls.length) { health(dir.cc, "error"); report.push(`${dir.id}: a lista nem olvasható`); continue; }
  const cards: { url: string; slugText: string; slugWords: string[]; emails: string[]; text: string }[] = [];
  for (const url of cardUrls) {
    const h = await page(url);
    if (!h) continue;
    const emails = [...new Set([...h.matchAll(/mailto:([^"'?\\\s<>]+)/gi)].map((m) => normEmail(decodeURIComponent(m[1]!))).filter((e): e is string => !!e))];
    cards.push({ url, slugText: fold(url.replace(/\/$/, "").split("/").pop()), slugWords: [], emails, text: ` ${fold(h.replace(/<[^>]+>/g, " "))} ` });
  }
  // the directory's own mailboxes: on ≥ 40 % of its cards
  const share = new Map<string, number>();
  for (const c of cards) for (const e of c.emails) share.set(e, (share.get(e) ?? 0) + 1);
  const own = new Set([...share].filter(([, n]) => n >= 0.4 * cards.length).map(([e]) => e));
  for (const c of cards) {
    c.emails = c.emails.filter((e) => !own.has(e));
    c.slugWords = [...new Set(distinctiveNameWords(c.slugText).map(fold).flatMap((w) => w.split(" ")).filter((w) => w.length >= 3))];
  }
  tally.cards += cards.length;
  health(dir.cc, cards.length ? "ok" : "empty");

  const rows = prodQuery(`select json_build_object('id',l.id,'name',l.name,'lat',l.lat,'lng',l.lng,'raw',l.raw)
      from lead l where upper(coalesce(nullif(l.raw->>'country',''),'${dir.cc}'))='${dir.cc}' and l.contact_block_at is null
       and btrim(coalesce(l.raw->>'email',''))=''
       and exists (select 1 from outreach_dispatch d where d.lead_id=l.id and d.status='held' and d.note like '${NO_EMAIL_NOTE}')
       and not exists (select 1 from prospect p where p.lead_id=l.id and coalesce(p.sent_at,p.email_sent_at,p.sms_sent_at,p.mms_sent_at) is not null);`)
    .map((l) => JSON.parse(l) as { id: string; name: string; lat: number | null; lng: number | null; raw: Record<string, unknown> });
  tally.leads += rows.length;
  for (const r of rows) {
    if (tally.judged >= LIMIT) break;
    if (reservedByOthers.has(r.id)) { tally.reserved++; continue; }
    if (Date.now() - (doneAt.get(r.id) ?? 0) < REJUDGE_MS) { tally.recent++; continue; }
    const city = String(r.raw.city ?? "");
    const townWords = new Set(fold(city).split(" "));
    const words = [...new Set(distinctiveNameWords(r.name, city).map(fold).flatMap((w) => w.split(" ")).filter((w) => w.length >= 3 && !townWords.has(w)))];
    if (!city || !words.length) continue;
    const town = ` ${fold(city)} `;
    // the card names THIS lodging: its slug's distinctive words (type and town words dropped by the same rule) are
    // exactly the name's — one shared word is no tie (dry run 12-07: „Major-Home” ↔ talas-major-vendeghaz,
    // „Vendégház (Éva Háza)” ↔ sara-haza-vendeghaz)
    const same = (c: { slugWords: string[] }) => {
      const sw = c.slugWords.filter((w) => !townWords.has(w));
      return sw.length === words.length && words.every((w) => sw.includes(w));
    };
    const cand = cards.filter((c) => c.emails.length && same(c) && c.text.includes(town));
    if (!cand.length) continue;
    tally.candidates++;
    tally.judged++;
    const ok = new Map<string, { url: string; kind: string }>();
    for (const c of cand.slice(0, 4))
      for (const e of c.emails) {
        if (ok.has(e)) continue;
        const kind = await proves(r.raw, r.name, r.lat, r.lng, e, c.url);
        if (kind) ok.set(e, { url: c.url, kind });
      }
    markDone(r.id);
    if (ok.size === 0) { tally.none++; report.push(`NINCS ${r.id.slice(0, 8)} ${r.name} · ${city} ← ${cand.map((c) => c.url).join(" ")}`); continue; }
    if (ok.size > 1) { tally.ambiguous++; report.push(`KÉTES ${r.id.slice(0, 8)} ${r.name} · ${city}: ${[...ok.keys()].join(", ")}`); continue; }
    const [email, hit] = [...ok][0]!;
    tally.proven++;
    proven.push({ r, city, cc: dir.cc, dirId: dir.id, email, hit });
  }
}

// one address, one lead (the chain's rule, scripts/contact-discover-run.mts): an address proven for two leads of
// this run, or carried by another lead already, is written to neither (dry run 12-08: the same lodging listed twice)
const perEmail = new Map<string, number>();
for (const p of proven) perEmail.set(p.email, (perEmail.get(p.email) ?? 0) + 1);
const quoted = [...perEmail.keys()].map((e) => `'${e.replace(/'/g, "''")}'`).join(",");
const carried = new Set(quoted ? prodQuery(`select distinct lower(btrim(raw->>'email')) from lead where lower(btrim(raw->>'email')) in (${quoted});`) : []);
for (const { r, city, cc, dirId, email, hit } of proven) {
  if ((perEmail.get(email) ?? 0) > 1 || carried.has(email)) {
    tally.shared++;
    report.push(`KÖZÖS ${r.id.slice(0, 8)} ${r.name} · ${city} · ${email} — ${carried.has(email) ? "más lead már viseli" : "több lead kapná"}, egyikhez sem írjuk`);
    continue;
  }
  if (DRY) { report.push(`DRY ${r.id.slice(0, 8)} ${r.name} · ${city} · ${email} ← ${hit.url} [kapu: ${hit.kind}]`); continue; }
  reserve(r.id);
  const raw = r.raw as Record<string, string>;
  appendFileSync(WRITES, JSON.stringify({
    lead: r.id, op: "data", method: "POST", path: `/lead/${r.id}/data`, contentType: "application/x-www-form-urlencoded",
    form: { name: raw.name ?? r.name, phone: raw.phone ?? "", email: [email], emailPrimary: "0", website: raw.website ?? "", address: raw.address ?? "", country: raw.country ?? cc, city, ownerIntro: raw.ownerIntro ?? "" },
    fills: { email }, sources: { email: [`${dirId}:${hit.url}`] },
    precheck: { emptyBefore: ["email"] },
  }) + "\n");
  tally.written++;
  report.push(`ÍR ${r.id.slice(0, 8)} ${r.name} · ${city} · ${email} ← ${hit.url} [kapu: ${hit.kind}]`);
}

writeFileSync(path.join(RUN, "report.txt"), [JSON.stringify(tally), ...report].join("\n") + "\n");
console.log(JSON.stringify(tally));
if (existsSync(WRITES)) console.log(`writes: ${WRITES}`);
