// TZ-MATCH — the tourist-board / town-portal index (tz-crawl.mjs → out/pages/*.jsonl) against the HR leads of this
// session's slice, judged by the REAL evidence gate (the landed repo's findContactEvidence, main tree) before anything
// is written. HR-B kontakt-kereső 2026-12-05; slice: left(md5(lead id),1) ≥ '8' (HR-A < '8', the finders' common rule).
//
// Two passes, both writing rows for the chain's apply.mjs (dry unless the coordinator runs it with --go):
//   PROOF  — a lead whose current address is unproven (raw.contactEvidence.email ≠ raw.email) and that address is on
//            an index page: the page goes in as the curator source (op "source": same address + emailSource). Only
//            when the gate, given that page as the curator source, returns evidence (address + lodging + town on it).
//   SUPPLY — an e-mail-less lead: an index page of its town that names THIS lodging (its distinctive name words) and
//            shows its street or names it as a lodging; the page's address that is not the board's own (a mailbox on
//            many pages of the host, or on the host's domain) is the candidate. Written (op "data", source tz:<url>)
//            only when exactly one candidate passes the gate with that page as its curator source.
// The gate fetches the page live (from this box); prod reads it again when it judges the curator source.
// Reserved leads (../kontakt/foglalas.jsonl, 24 h, another session) are skipped; written leads are reserved first.
//
// Usage: npx tsx tz-match.mts [--limit N] [--pass proof|supply|both] [--slice B|A] [--session id] [--near-km 12] [--dry] [--exclude ids.txt]
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  evidenceLeadFromRaw,
  findContactEvidence,
  httpFetcher,
  namesTheLodging,
  namesTheTown,
  namedAsLodging,
  memoizePageTexts,
  showsLeadAddress,
  showsLeadPhone,
  distinctiveNameWords,
  normEmail,
} from "../../../src/scraper/contactEvidence.ts";

const D = path.dirname(fileURLToPath(import.meta.url));
// The data (page index, state, run dirs, logs) lives OUTSIDE the repo; TZ_OUT overrides.
const OUT = process.env.TZ_OUT ?? "/home/citoviso/rc-briefs/uj-lanc/kontakt-tz/out";
// the contact chain's shared reservation file (cit97b73b2b; outside the repo until apply.mjs moves)
const FOGLALAS = path.join(process.env.KONTAKT_DIR ?? "/home/citoviso/rc-briefs/uj-lanc/kontakt", "foglalas.jsonl");
const SESSION = process.argv.includes("--session") ? process.argv[process.argv.indexOf("--session") + 1]! : "cita974f8ee";
const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);
const LIMIT = Number(opt("--limit", "100000"));
const PASS = opt("--pass", "both");
// --recheck file: lines "leadId|url" of addresses written earlier; re-judge each page by the CURRENT supply rules
// (no write, no reservation) → RECHECK ok|FAIL lines in the report (coordinator 12-06: every stored pass re-judged).
const RECHECK = argv.includes("--recheck") ? argv[argv.indexOf("--recheck") + 1]! : "";
const recheckUrl = new Map<string, string>(RECHECK ? readFileSync(RECHECK, "utf8").split("\n").filter(Boolean).map((l) => l.split("|") as [string, string]) : []);
const SLICE = opt("--slice", "B");
if (!["A", "B"].includes(SLICE)) { console.error("--slice A|B (a foglalás szeletenként él)"); process.exit(1); }

const fold = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();
const townKey = (s: unknown) => fold(s).replace(/[^a-z0-9]+/g, "");
const siteOf = (host: string) => {
  const l = host.replace(/^www\./, "").split(".");
  return (l.length > 2 && l[l.length - 2]!.length <= 3 ? l.slice(-3) : l.slice(-2)).join(".");
};

function prodQuery(sqlText: string): string[] {
  const out = execFileSync("ssh", ["citoprod", "cd /tmp && sudo -u citoviso psql -d citoviso -X -A -t -q -f -"], { input: sqlText, encoding: "utf8", maxBuffer: 1024 * 1024 * 1024 });
  return out.split("\n").filter((l) => l.length);
}
// The partition every HR finder uses (HR-A citd679e207 + cit97b73b2b, 12-05): left(md5(id),1) < '8' = A, else B.
const sliceSql = SLICE === "B" ? "and left(md5(l.id::text),1) >= '8'" : "and left(md5(l.id::text),1) < '8'";

// ---- the index -------------------------------------------------------------------------------------------------
interface Page { url: string; host: string; town: string; emails: string[]; text: string }
const pages: Page[] = [];
const PDIR = path.join(OUT, "pages");
// Only the pages of the hosts the host rule keeps today (out/hosts.json): a host dropped by a later rule leaves the index.
const keptHosts = new Set(Object.values(JSON.parse(readFileSync(path.join(OUT, "hosts.json"), "utf8")) as { host: string }[][]).flat().map((h) => h.host));
for (const f of existsSync(PDIR) ? readdirSync(PDIR).filter((f) => f.endsWith(".jsonl") && keptHosts.has(f.slice(0, -6))) : []) {
  for (const l of readFileSync(path.join(PDIR, f), "utf8").split("\n")) if (l) pages.push(JSON.parse(l));
}
const byEmail = new Map<string, Page[]>();
const byTown = new Map<string, Page[]>();
// The board's own mailboxes: on many pages of a host, or on the host's own domain.
const hostCount = new Map<string, number>();
for (const p of pages) {
  for (const e of p.emails) {
    (byEmail.get(e) ?? byEmail.set(e, []).get(e)!).push(p);
    const k = `${p.host} ${e}`;
    hostCount.set(k, (hostCount.get(k) ?? 0) + 1);
  }
  const t = townKey(p.town);
  (byTown.get(t) ?? byTown.set(t, []).get(t)!).push(p);
}
/** A page's head: its first 300 characters once the words every page of the host starts with (menu, site name) are cut. */
const hostLead = new Map<string, string>();
for (const p of pages) {
  const cur = hostLead.get(p.host);
  if (cur === undefined) hostLead.set(p.host, p.text.slice(0, 400));
  else {
    let i = 0;
    while (i < cur.length && i < p.text.length && cur[i] === p.text[i]) i++;
    hostLead.set(p.host, cur.slice(0, i));
  }
}
const folded = new WeakMap<Page, string>();
const foldedOf = (p: Page) => folded.get(p) ?? (folded.set(p, fold(p.text).replace(/[^a-z0-9]/g, "")), folded.get(p)!);
const hostTail = new Map<string, string>();
for (const p of pages) {
  const cur = hostTail.get(p.host);
  if (cur === undefined) hostTail.set(p.host, p.text.slice(-1500));
  else {
    let i = 0;
    while (i < cur.length && i < p.text.length && cur[cur.length - 1 - i] === p.text[p.text.length - 1 - i]) i++;
    hostTail.set(p.host, cur.slice(cur.length - i));
  }
}
// PAGE-ONLY VALUES ONCE (gyűjtők hatékonysága, 2026-12-08): every value below depends on the page alone, and the SUPPLY
// pass asked for it once per (lead, page) pair — ~16 000 leads against their towns' pages, ~1 015 CPU s a run, ~820 of it
// the gate's street regex over the same page bodies (memoizePageTexts), the rest the same folds / URL parses. Kept per
// page object; measured on one frozen prod snapshot: the candidate list byte-identical, CPU 1 015 → 353 s, peak RAM same.
memoizePageTexts(true);
const once = <T,>(make: (p: Page) => T) => {
  const m = new WeakMap<Page, T>();
  return (p: Page): T => { if (m.has(p)) return m.get(p)!; const v = make(p); m.set(p, v); return v; };
};
/** The page without the frame every page of its host repeats (menu, site name, footer): what the page itself says. */
const bodyOf = once((p: Page) => {
  const a = (hostLead.get(p.host) ?? "").length;
  const b = (hostTail.get(p.host) ?? "").length;
  return p.text.slice(a, Math.max(a, p.text.length - b));
});
const headOf = once((p: Page) => bodyOf(p).slice(0, 300));
const pathOf = once((p: Page) => new URL(p.url).pathname);
const foldedPathOf = once((p: Page) => fold(decodeURIComponent(pathOf(p))));
const headWordsOf = once((p: Page) => new Set(fold(headOf(p)).split(/[^a-z0-9]+/)));
const titleWordsOf = once((p: Page) => new Set(fold(p.text.slice(0, 100)).split(/[^a-z0-9]+/)));
const lodgingHeadOf = once((p: Page) => LODGING_PAGE.test(fold(headOf(p))));
const lodgingBodyOf = once((p: Page) => LODGING_PAGE.test(fold(bodyOf(p))));
/** The host's own contact page (/kontakt, /contact): the board's address, never a lodging's (visitdrasnice.com/kontakt, 12-05). */
const boardContactPage = once((p: Page) => {
  try { return /^\/(kontakt|kontakti|contact|contacts|contact-us|kontaktirajte-nas|impressum|o-nama|about)\/?$/i.test(pathOf(p)); } catch { return false; }
});
const officeBox = (p: Page, e: string) => (hostCount.get(`${p.host} ${e}`) ?? 0) > 4 || siteOf(e.split("@")[1] ?? "") === siteOf(p.host);
console.log(`index: ${pages.length} e-mailes oldal, ${byEmail.size} cím, ${byTown.size} település`);

// ---- reservations ------------------------------------------------------------------------------------------------
const reservedByOthers = new Set<string>();
if (existsSync(FOGLALAS)) {
  for (const l of readFileSync(FOGLALAS, "utf8").split("\n")) {
    try {
      const r = JSON.parse(l);
      if (r.session !== SESSION && Date.now() - Date.parse(r.ts) < 864e5) reservedByOthers.add(r.lead_id);
    } catch {}
  }
}
// --dry: a measuring run — writes its report and writes.jsonl but reserves nothing (the chain keeps the leads).
const DRY = argv.includes("--dry");
// --exclude f: lead ids / 8-char prefixes already looked at by a person (a blind measure judges only unseen leads, §2c)
const EXCL = argv.includes("--exclude") ? readFileSync(opt("--exclude", ""), "utf8").match(/[0-9a-f]{8}/g) ?? [] : [];
const excluded = (id: string) => EXCL.includes(id.slice(0, 8));
// SUPPLY_AREAS (comma list of lead region ids, tz-run.sh): a new address goes live only for a lead of an area whose
// blind sample passed (coordinator 12-07: per county ≥20 unseen, 0 bad). A gate-passed hit of any other area is only
// collected — out/minta.jsonl + a MINTA report line, no reservation, no write — as the next blind sample. Unset = all.
const SUPPLY_AREAS = (process.env.SUPPLY_AREAS ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const areaLive = (region: string | undefined) => !SUPPLY_AREAS.length || SUPPLY_AREAS.includes(region ?? "");
const MINTA = path.join(OUT, "minta.jsonl");
const reserve = (id: string) => DRY ? undefined : appendFileSync(FOGLALAS, JSON.stringify({ lead_id: id, session: SESSION, ts: new Date().toISOString() }) + "\n");

/** The lead's street word (≥ 4 letters) and its house number both on the page, „Stoja 18-A” = „Stoja 18a” (the board's
 *  „A Fažanska cesta 52” line, which the gate's postal parser does not take as an address). */
function streetOnPage(text: string, address: string | null | undefined): boolean {
  const a = fold(address ?? "");
  const num = a.match(/\b(\d{1,4})/)?.[1];
  const word = a.replace(/\b(ul|ulica|cesta|put|obala|trg|setaliste)\b\.?/g, " ").split(/[^a-z]+/).find((w) => w.length >= 4);
  if (!num || !word) return false;
  const t = fold(text);
  return new RegExp(`\\b${word}[a-z]*\\b[^0-9]{0,30}\\b${num}(?!\\d)`).test(t);
}

// ---- the gate ----------------------------------------------------------------------------------------------------
const fetcher = httpFetcher(15000);
// anySource: SUPPLY (a new address) counts the gate's verdict from ANY evidence it finds for the address (12-06: the gate
// proved 14 of 36 TZ candidates by the lodging's own site or Maps card, while the TZ page alone no longer ties under
// ADDRESS_RULE 6); PROOF (a source for an existing address) keeps to the page we bring.
async function gate(row: { id: string; name: string; lat: number | null; lng: number | null; raw: Record<string, unknown> }, email: string, url: string, anySource = false) {
  const raw = { ...row.raw, email };
  raw.contacts = [...((raw.contacts as unknown[]) ?? []), { kind: "email", value: email, source: "curator", sourceUrl: url, accepted: true }];
  delete raw.contactEvidence;
  const lead = evidenceLeadFromRaw(row.name, row.lat, row.lng, raw);
  let conflict = false;
  const ev = await findContactEvidence(lead, fetcher, null, new Date(), { onAddressConflict: () => (conflict = true), onDomainElsewhere: () => (conflict = true) });
  // Only the page we bring counts here: evidence from elsewhere is the prod runner's to find, not ours to claim.
  return ev && (anySource || ev.url === url) && !conflict ? ev : null;
}
const fullRows = (ids: string[]) => {
  const out = new Map<string, { id: string; name: string; lat: number | null; lng: number | null; raw: Record<string, unknown> }>();
  for (let i = 0; i < ids.length; i += 200) {
    const q = `select json_build_object('id',id,'name',name,'lat',lat,'lng',lng,'raw',raw - 'photos' - 'reviews' - 'images' - 'material' - 'replan') from lead where id in (${ids.slice(i, i + 200).map((x) => `'${x}'`).join(",")});`;
    for (const l of prodQuery(q)) {
      const r = JSON.parse(l);
      out.set(r.id, r);
    }
  }
  return out;
};

const TS = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
const RUN = path.join(OUT, `run-${TS}`);
mkdirSync(RUN, { recursive: true });
const WRITES = path.join(RUN, "writes.jsonl");
writeFileSync(WRITES, "");
const tally = { proofCand: 0, proofOk: 0, supplyCand: 0, supplyOk: 0, supplyAmbiguous: 0, reserved: 0, minta: 0 };
const report: string[] = [];

// ---- PROOF -------------------------------------------------------------------------------------------------------
if (PASS !== "supply") {
  // A finished, approved plan waiting only for the proof first (coordinator 12-05: the owner's page is empty, 271 such).
  const rows = prodQuery(`select l.id || '|' || lower(btrim(l.raw->>'email')) || '|' || coalesce(l.raw->>'city','') || '|' ||
       exists(select 1 from outreach_dispatch d join mock_artifact a on a.id=d.artifact_id
               where d.lead_id=l.id and a.status='approved' and d.status in ('held','queued')) from lead l
     where upper(l.raw->>'country')='HR' ${sliceSql} and coalesce(l.raw->>'email','')<>''
       and lower(btrim(coalesce(l.raw->'contactEvidence'->>'email',''))) <> lower(btrim(l.raw->>'email'))
       -- a source page already on the ledger for this address (ours or anyone's): the prod runner reads it, nothing to add
       and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(l.raw->'contacts')='array' then l.raw->'contacts' else '[]' end) c
                         where c->>'source' = 'curator' and coalesce(c->>'sourceUrl','') <> '' and lower(btrim(c->>'value')) = lower(btrim(l.raw->>'email')))
     order by 1 desc;`).map((l) => l.split("|") as [string, string, string, string]).sort((a, b) => Number(b[3] === "true") - Number(a[3] === "true"));
  console.log(`PROOF: ebből jóváhagyott tervvel vár ${rows.filter((r) => r[3] === "true").length}`);
  // A lead the gate already refused on the same pages is not re-read every half hour (12-06: ~280 empty re-reads a run):
  // again after 24 h, or as soon as the index holds a new page with its address.
  const TRIED = path.join(OUT, "proof-tried.json");
  const tried: Record<string, { ts: number; n: number }> = existsSync(TRIED) ? JSON.parse(readFileSync(TRIED, "utf8")) : {};
  const fresh = (id: string, e: string) => { const t = tried[id]; return !t || Date.now() - t.ts > 24 * 3600e3 || byEmail.get(e)!.length > t.n; };
  const cand = rows.filter(([id, e]) => byEmail.has(e) && !reservedByOthers.has(id) && fresh(id, e)).slice(0, LIMIT);
  tally.proofCand = cand.length;
  tally.reserved += rows.filter(([id, e]) => byEmail.has(e) && reservedByOthers.has(id)).length;
  console.log(`PROOF: ${rows.length} igazolatlan HR-${SLICE} cím, ebből az indexben ${cand.length}`);
  const full = fullRows(cand.map(([id]) => id));
  for (const [id, e] of cand) {
    const row = full.get(id);
    if (!row) continue;
    const city = townKey(row.raw.city);
    // the lead's own town's pages first
    const list = [...byEmail.get(e)!].sort((a, b) => Number(townKey(b.town) === city) - Number(townKey(a.town) === city));
    for (const p of list.slice(0, 4)) {
      const ev = await gate(row, e, p.url);
      if (!ev) continue;
      reserve(id);
      appendFileSync(WRITES, JSON.stringify({ lead: id, op: "source", path: `/lead/${id}/data`, email: e, emailSource: p.url, evidence: ev.kind }) + "\n");
      report.push(`PROOF ${id.slice(0, 8)} ${row.name} · ${row.raw.city} · ${e} ← ${p.url}`);
      tally.proofOk++;
      break;
    }
    tried[id] = { ts: Date.now(), n: byEmail.get(e)!.length };
  }
  if (!DRY) writeFileSync(TRIED, JSON.stringify(tried));
}

// ---- SUPPLY ------------------------------------------------------------------------------------------------------
// The pages of the lead's town AND of the indexed towns within NEAR_KM of it: a village's hosts are listed by its
// municipality's board (Duće → Dugi Rat, Promajna → Baška Voda, Zaostrog → Gradac); the gate still wants the page to
// name the lead's OWN town. Town centres = the mean pin of the town's HR leads (prod).
// Two kinds of lead: an e-mail-less one (fill), and one whose only address the contact gate HANDED BACK
// (raw.contactEvidenceTried.handback; the coordinator's priority list 12-05) — its address is never chosen again, a
// new one replaces it the chain's way (apply.mjs precheck.replaceEmail: only that address, never on a contacted lead).
const NEAR_KM = Number(opt("--near-km", "12"));
let placeWord: (w: string) => boolean = () => false;
/** Lodging-type words in any of the coast's languages, and their stems: „Apart-pansion Promajna” names no one (12-05). */
const LODGING = ["apart", "apartman", "apartmani", "apartmana", "apartment", "apartments", "appartement", "appartamenti", "ferienwohnung",
  "pansion", "pension", "penzion", "rooms", "room", "sobe", "soba", "zimmer", "camere", "villa", "villas", "vila", "vile", "kuca", "kuce", "house",
  "haus", "casa", "holiday", "holidays", "home", "homes", "guest", "guesthouse", "studio", "studios", "residence", "rezidencija", "luxury",
  "lux", "deluxe", "premium", "seaview", "view", "beach", "plaza", "more", "mare", "sunce", "sunny", "sun", "garden", "pool", "bazen", "family",
  "odmor", "odmora", "smjestaj", "hostel", "hotel", "camp", "kamp", "mobile", "boutique", "stone", "kamena", "old", "stara", "nova", "new"];
const LODGING_PAGE = /smjestaj|accommodation|apartman|apartment|appartement|villa|vila\b|kuca|house|haus|rooms|sobe|pension|pansion|penzion|holiday|ferien|unterkunft|guest|studio|objekt|object|hostel|kamp|camp/;
// the eating / producer / product / event / trip sections of a board's site (OPG = family farm)
const NOT_LODGING_PATH = /(^|[\/_-])(gdje-jesti|where-to-eat|wo-essen|gastro\w*|gastronom\w*|hrana|food|vino|vina|wine\w*|vinarij\w*|opg|proizvod\w*|product\w*|restoran\w*|restaurant\w*|konob\w*|caffe\w*|cafe\w*|bar|izlet\w*|excursion\w*|tours?|event\w*|dogad\w*|manifestac\w*|shop|trgovin\w*|open-villages|sto-raditi|what-to-do|aktivnost\w*|activit\w*)([\/_-]|$)/;
// free providers, incl. the Croatian ISPs' private mailboxes (t-com, htnet, inet, net.hr, vip.hr …)
// The address's last label must be a real top-level domain: a stored page from before the crawler's fix may hold
// „…@gmail.combroj” (a TLD run into the next word).
const TLD_OK = /\.(com|net|org|info|biz|eu|hr|si|ba|rs|me|hu|at|de|ch|it|fr|es|nl|be|uk|cz|sk|pl|se|no|dk|fi|ie|pt|ru|ua|co|io|us|ca|au|online|travel|tours|apartments|holiday|house|villas|rentals|hotel)$/;
const FREEMAIL_RE = /^(gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|icloud|me|aol|gmx|web|freenet|t-online|libero|virgilio|alice|tiscali|seznam|centrum|wp|o2|onet|interia|abv|mail|inbox|email|yandex|proton|protonmail|zoho)\.[a-z.]+$|(^|\.)(t-com\.hr|htnet\.hr|inet\.hr|net\.hr|vip\.hr|iskon\.hr|optinet\.hr|globalnet\.hr|hi\.htnet\.hr|post\.t-com\.hr|kabelnet\.hr|amis\.hr|bnet\.hr|ht\.hr)$/;
const lodgingWord = (w: string) => LODGING.includes(w) || LODGING.some((l) => l.length >= 5 && w.startsWith(l));
if (PASS !== "proof") {
  const centre = new Map<string, [number, number]>();
  for (const l of prodQuery(`select raw->>'city', avg(lat), avg(lng) from lead where upper(raw->>'country')='HR' and lat is not null and coalesce(raw->>'city','')<>'' group by 1 having count(*) >= 3;`)) {
    const [c, la, ln] = l.split("|");
    centre.set(townKey(c), [Number(la), Number(ln)]);
  }
  const km = (a: [number, number], b: [number, number]) => {
    const R = 6371, r = Math.PI / 180;
    const x = (b[1] - a[1]) * r * Math.cos(((a[0] + b[0]) / 2) * r), y = (b[0] - a[0]) * r;
    return R * Math.sqrt(x * x + y * y);
  };
  const indexed = [...byTown.keys()].filter((t) => centre.has(t));
  const REGION = ["croatia", "croatian", "hrvatska", "dalmatia", "dalmacija", "dalmatian", "istra", "istria", "istrian", "kvarner", "adriatic", "jadran", "jadranska", "riviera", "rivijera", "island", "islands", "otok", "brac", "hvar", "korcula", "pelješac", "peljesac", "solta", "vis", "lastovo", "mljet", "krk", "cres", "losinj", "rab", "pag", "dugi", "ugljan", "pasman", "murter", "ciovo", "seaside", "coast", "south", "north", "central"];
  const places = new Set([...centre.keys(), ...REGION.map((w) => w.replace(/[^a-z0-9]/g, ""))]);
  // a place's name, its case form (+2 letters), or its first word („Baska” of Baška Voda, 12-05)
  const placeList = [...places]; // spread once, not once per word (gyűjtők hatékonysága 12-08)
  placeWord = (w: string) => places.has(w) || placeList.some((p) => (p.length >= 5 && w.startsWith(p) && w.length - p.length <= 2) || (w.length >= 4 && p.startsWith(w) && p.length > w.length));
  const poolCache = new Map<string, Page[]>();
  const poolOf = (lat: number | null, lng: number | null, city: string) => {
    const own = townKey(city);
    const ck = `${own}|${lat?.toFixed(2)}|${lng?.toFixed(2)}`;
    if (poolCache.has(ck)) return poolCache.get(ck)!;
    const near = lat == null || lng == null ? [] : indexed.filter((t) => t !== own && km([lat, lng], centre.get(t)!) <= NEAR_KM);
    const pool = [own, ...near].flatMap((t) => byTown.get(t) ?? []);
    poolCache.set(ck, pool);
    return pool;
  };
  const rows = prodQuery(`select json_build_object('id',l.id,'name',coalesce(l.raw->>'name',l.name),'city',l.raw->>'city','address',l.raw->>'address',
       'lat',l.lat,'lng',l.lng,'phone',l.raw->>'phone','email',lower(btrim(coalesce(l.raw->>'email',''))),
       'handback', l.raw->'contactEvidenceTried'->>'handback' is not null and l.raw->'contactEvidenceTried'->>'email' = lower(btrim(l.raw->>'email'))
                   and coalesce(jsonb_array_length(case when jsonb_typeof(l.raw->'otherEmails')='array' then l.raw->'otherEmails' else '[]' end),0) = 0)
     from lead l where upper(l.raw->>'country')='HR' ${RECHECK ? `and l.id in (${[...recheckUrl.keys()].map((i) => `'${i.replace(/[^0-9a-f-]/g, "")}'`).join(",") || "null"})` : `${sliceSql} and l.contact_block_at is null
       and (coalesce(l.raw->>'email','')=''
            or (l.raw->'contactEvidenceTried'->>'handback' is not null
                and l.raw->'contactEvidenceTried'->>'email' = lower(btrim(l.raw->>'email'))
                and lower(btrim(coalesce(l.raw->'contactEvidence'->>'email',''))) <> lower(btrim(l.raw->>'email'))))
       and not exists (select 1 from prospect p where p.lead_id=l.id and coalesce(p.sent_at,p.email_sent_at,p.sms_sent_at,p.mms_sent_at) is not null)`};`)
    .map((l) => JSON.parse(l) as { id: string; name: string; city: string; address: string | null; phone: string | null; lat: number | null; lng: number | null; email: string; handback: boolean })
    .filter((r) => RECHECK || !r.email || r.handback);
  console.log(`SUPPLY: ${rows.filter((r) => !r.email).length} e-mail nélküli + ${rows.filter((r) => r.email).length} visszaadott című HR-${SLICE} lead`);
  const hits: { id: string; page: Page; emails: string[]; replace: string }[] = [];
  for (const r of rows) {
    if (!RECHECK && reservedByOthers.has(r.id)) { tally.reserved++; continue; }
    if (excluded(r.id)) continue;
    if (!r.city || !distinctiveNameWords(r.name, r.city).length) { if (RECHECK) report.push(`RECHECK ${r.id} FAIL no-name ${r.email}`); continue; } // „Apartmani” alone names no one
    // ONE lodging's own page (12-05: a taxi firm's hotel list and a gastronomy page gave an agency's / a restaurant's
    // address): the page's head (title, heading — its first 300 characters, after the site's own words) names the
    // lodging, and exactly one address on it is not the board's.
    // The name's distinctive words without place words (12-05 blind sample: „Hotel Croatia”, „Dalmatia luxury villas”,
    // „Apartments Soline”, „Villa Ivy Brac Island”): a name left with none names no one here.
    const words = distinctiveNameWords(r.name, r.city).map((w) => fold(w).replace(/[^a-z0-9]/g, "")).filter((w) => w.length >= 3 && !placeWord(w) && !lodgingWord(w));
    if (!words.length) { if (RECHECK) report.push(`RECHECK ${r.id} FAIL no-name-words ${r.email}`); continue; }
    // Read on the page's OWN text (bodyOf: no menu / footer — brela.hr's „Makarska rivijera” menu named Makarska on every
    // villa page): the lead's town, the lodging named in the head, its street or the lodging as a lodging.
    const pool = RECHECK ? pages.filter((p) => p.url === recheckUrl.get(r.id)) : poolOf(r.lat, r.lng, r.city);
    const named = pool.filter((p) => {
      if (boardContactPage(p) || !words.every((w) => foldedOf(p).includes(w))) return false;
      const body = bodyOf(p);
      // Whole words in the head (blind sample 2, 12-05: „Elin” ← „Čelini”, „Gale” on „Apartmani Amila”), and the page is
      // a LODGING's page: a lodging word in its head or path („Open villages – Šalov olive oil farm”, „Service information”).
      const headWords = headWordsOf(p);
      // Exact word; a case-form prefix („Marić” → „Marica”, „Anic” → „Anica”: a first name, 12-06 blind check) only with
      // the lead's own street + number on the page.
      const addr = showsLeadAddress(body, r);
      if (!words.every((w) => headWords.has(w) || (addr && [...headWords].some((h) => h.startsWith(w) && h.length - w.length <= 2)))) return false;
      // The name in the page's TITLE (the text opens with <title>): a list page („Baška Voda | Kampovi”) names one
      // listing far down, not in its title (12-06: Apartmani Ana Bratuš ← autocamp Krvavica).
      const titleWords = titleWordsOf(p);
      if (!words.every((w) => titleWords.has(w) || (addr && [...titleWords].some((h) => h.startsWith(w) && h.length - w.length <= 2)))) return false;
      if (!lodgingHeadOf(p) && !LODGING_PAGE.test(foldedPathOf(p))) return false;
      // A board's eating / producer / product / event section is another business's page (12-06: Apartman Škor ←
      // tz-komiza.hr/gdje-jesti/caffe-bar-skor, tied by a named mailbox only). It is a source only when its OWN text
      // (bodyOf: the menu's „Smještaj” does not count) speaks of lodging AND shows the lead's phone or street — OPG Rubin,
      // Jelsa (visitjelsa.hr/…/Gastronomija-Vino/opg-rubin: „pružanjem usluga smještaja”, the lead's phone) stays
      // (coordinator 12-06). A named mailbox alone never ties on such a page.
      if (NOT_LODGING_PATH.test(foldedPathOf(p))) {
        if (!lodgingBodyOf(p) || !(addr || showsLeadPhone(body, r.phone))) return false;
      }
      // Another town's page (its host's town ≠ the lead's) only with the lead's own street and number on it: a Brela villa
      // page that mentions Makarska is the Brela villa's (12-05 blind sample: 10 Makarska leads took Brela addresses).
      if (townKey(p.town) !== townKey(r.city) && !showsLeadAddress(body, r)) return false;
      return namesTheTown(body, r.city) && namesTheLodging(headOf(p), r.name, r.city, true) && namesTheLodging(body, r.name, r.city, true) && (showsLeadAddress(body, r) || namedAsLodging(body, r.name, r.city));
    });
    // A business mailbox (not a free provider) only on a domain carrying the lodging's name: emsatours.hr on Ratko
    // Kalajžić's page is a travel agency's (blind sample 2).
    const ownBox = (e: string) => FREEMAIL_RE.test(e.split("@")[1] ?? "") || words.some((w) => fold(e.split("@")[1]).replace(/[^a-z0-9]/g, "").includes(w));
    const own = named
      .map((p) => ({ page: p, emails: p.emails.filter((e) => TLD_OK.test(e) && !officeBox(p, e) && e !== r.email && ownBox(e)) }))
      .filter((x) => x.emails.length === 1);
    if (RECHECK) { report.push(`RECHECK ${r.id} ${named.length ? "ok" : "FAIL"} ${r.email} ${recheckUrl.get(r.id)}`); continue; }
    if (own.length) hits.push({ id: r.id, ...own[0]!, replace: r.email });
  }
  const cand = hits.slice(0, LIMIT);
  tally.supplyCand = cand.length;
  const full = fullRows(cand.map((h) => h.id));
  // SHARED address (minta 12-07, Mošćenička Draga: info.deskovic@gmail.com on „Guest House Dešković”'s page — its
  // phone — went to „Apartments and Rooms Deskovic” too, another street and phone, by the family name in the mailbox):
  // an address that also stands by another lead — another candidate of this run, another HR lead's address on prod,
  // or another lead's collected sample — goes only to a lead the page ties by its phone or street.
  const candOf = new Map<string, Set<string>>();
  for (const h of cand) for (const e of h.emails) candOf.set(e, (candOf.get(e) ?? new Set()).add(h.id));
  const elsewhere = new Map<string, Set<string>>();
  const standsBy = (e: string, id: string) => elsewhere.set(e, (elsewhere.get(e) ?? new Set()).add(id));
  for (const l of prodQuery(`select lower(btrim(raw->>'email')) || '|' || id from lead where upper(raw->>'country')='HR' and coalesce(raw->>'email','') like '%@%';`)) {
    const [e, id] = l.split("|"); if (e && id) standsBy(e, id);
  }
  if (existsSync(MINTA)) for (const l of readFileSync(MINTA, "utf8").split("\n")) { if (!l) continue; try { const m = JSON.parse(l); standsBy(m.email, m.lead); } catch {} }
  const shared = (e: string, id: string) => (candOf.get(e)?.size ?? 0) > 1 || [...(elsewhere.get(e) ?? [])].some((x) => x !== id);
  for (const h of cand) {
    const row = full.get(h.id);
    if (!row || normEmail(row.raw.email as string) !== h.replace) continue; // changed since the select
    const ok: string[] = [];
    const kinds: string[] = [];
    // A "portal" verdict is a name tie on a third party's page: on the board's page it needs the lead's phone or street
    // there too (minta 12-07, Pula: „Apartman Maja” ← „Apartman Margareta / Apartman Maja”, Borik 11 vs the lead's
    // Tršćanska 13, no phone — a given name alone named another house). The other kinds tie the address itself.
    const tiedHere = showsLeadPhone(bodyOf(h.page), row.raw.phone as string) || streetOnPage(bodyOf(h.page), row.raw.address as string);
    for (const e of h.emails) { const ev = await gate(row, e, h.page.url, true); if (ev && (ev.kind !== "portal" || tiedHere) && (tiedHere || !shared(e, h.id))) { ok.push(e); kinds.push(`${ev.kind}${ev.url && ev.url !== h.page.url ? ":" + ev.url : ""}`); } }
    if (ok.length !== 1) {
      if (ok.length > 1) tally.supplyAmbiguous++;
      // why the gate refused (dry only): the third-party name tie needs the lead's street or phone on the page (ADDRESS_RULE 6)
      if (DRY && !ok.length) {
        const raw = row.raw as Record<string, string>;
        const body = bodyOf(h.page);
        report.push(`SUPPLY-NO ${h.id.slice(0, 8)} ${row.name} · ${raw.city} · addr=${raw.address ?? ""} → ${showsLeadAddress(body, { ...raw, name: row.name } as never) ? "LÁTSZIK" : "nincs"} · tel=${raw.phone ?? ""} → ${showsLeadPhone(body, raw.phone) ? "LÁTSZIK" : "nincs"} · ${h.emails.join(",")} ← ${h.page.url}`);
      }
      continue;
    }
    const raw = row.raw as Record<string, string>;
    if (!areaLive(raw.region)) {
      const seen = existsSync(MINTA) && readFileSync(MINTA, "utf8").includes(`"lead":"${h.id}"`);
      if (!seen && !DRY) appendFileSync(MINTA, JSON.stringify({ lead: h.id, region: raw.region ?? "", name: row.name, city: raw.city ?? "", email: ok[0], url: h.page.url, kapu: kinds[0], ts: new Date().toISOString() }) + "\n");
      report.push(`MINTA ${raw.region ?? "-"} ${h.id.slice(0, 8)} ${row.name} · ${raw.city} · ${ok[0]} ← ${h.page.url} [kapu: ${kinds[0]}]`);
      tally.minta++;
      continue;
    }
    reserve(h.id);
    appendFileSync(WRITES, JSON.stringify({
      lead: h.id, op: "data", method: "POST", path: `/lead/${h.id}/data`, contentType: "application/x-www-form-urlencoded",
      form: { name: raw.name ?? row.name, phone: raw.phone ?? "", email: [ok[0]], emailPrimary: "0", website: raw.website ?? "", address: raw.address ?? "", country: raw.country ?? "HR", city: raw.city ?? "", ownerIntro: raw.ownerIntro ?? "" },
      fills: { email: ok[0] }, sources: { email: [`tz:${h.page.url}`] },
      precheck: h.replace ? { replaceEmail: h.replace } : { emptyBefore: ["email"] },
    }) + "\n");
    report.push(`SUPPLY ${h.id.slice(0, 8)} ${row.name} · ${raw.city} · ${h.replace ? h.replace + " → " : ""}${ok[0]} ← ${h.page.url} [kapu: ${kinds[0]}]`);
    tally.supplyOk++;
  }
}

writeFileSync(path.join(RUN, "report.txt"), [JSON.stringify(tally), ...report].join("\n") + "\n");
console.log(JSON.stringify(tally));
console.log(`writes: ${WRITES}`);
process.exit(0);
