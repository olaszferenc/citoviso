// GR-KONTAKT-JUDGE — the contact chain's (kontakt.mjs) e-mail findings for Greek leads, judged by the REAL evidence gate
// (the landed findContactEvidence) — the same test gr-arch-match.mts puts the archived yellow-page cards to.
//
// Why (GR launch, Ferenc 12-14: the no-site Greek lodgings must be reached by e-mail): the chain proposes an address from
// a search result, a Facebook page or a portal; only an address the gate proves for the lead counts as found.
//
// Rule (no lead-, town- or file-specific step):
//   candidates — every e-mail the chain saw for the lead (contact.email.all), each with the pages it was read from.
//   judge      — the address given to the gate as the lead's curator contact with that page as its source; the gate's
//                evidence must name THAT address. Exactly one proven address → igazolt; more → ketes.
//   one        — an address proven for two leads of the run goes to neither.
// Output: <kontakt dir>/judge.jsonl (one row per lead) + a summary line.
//
// Usage (cwd = repo root): npx tsx ops/lanc/kontakt-gr/gr-kontakt-judge.mts --kontakt <dir of kontakt *.json> --leads <leads.jsonl>
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { evidenceLeadFromRaw, findContactEvidence, httpFetcher, normEmail } from "../../../src/scraper/contactEvidence.ts";

const argv = process.argv.slice(2);
const arg = (k: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : undefined);
const DIR = arg("--kontakt");
const LEADS = arg("--leads");
if (!DIR || !LEADS) {
  console.error("usage: gr-kontakt-judge.mts --kontakt <dir> --leads <leads.jsonl>");
  process.exit(1);
}

type Lead = { id: string; name: string; lat: number | null; lng: number | null; raw: Record<string, unknown> };
const leads = new Map(readFileSync(LEADS, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Lead).map((l) => [l.id, l]));

const fetcher = httpFetcher(20000);
async function proves(l: Lead, email: string, url: string): Promise<string | null> {
  const day = new Date().toISOString().slice(0, 10);
  const contacts = [...(Array.isArray(l.raw.contacts) ? (l.raw.contacts as unknown[]) : []), { kind: "email", value: email, source: "curator", sourceUrl: url, accepted: true, firstSeen: day }];
  const lead = evidenceLeadFromRaw(l.name, l.lat, l.lng, { ...l.raw, email, contacts, contactEvidence: undefined });
  try {
    const ev = await findContactEvidence(lead, fetcher, async () => [], new Date());
    return ev && normEmail(ev.email) === email ? ev.kind : null;
  } catch {
    return null;
  }
}

type Src = { url?: string; readUrl?: string; emails?: string[] };
type Row = { id: string; name: string; city: string; verdict: string; email?: string; url?: string; kind?: string; cands?: string[]; chain?: string };
const rows: Row[] = [];
for (const f of readdirSync(DIR).filter((f) => f.endsWith(".json") && f !== "summary.json")) {
  const x = JSON.parse(readFileSync(path.join(DIR, f), "utf8"));
  const l = leads.get(x.lead?.id);
  if (!l) continue;
  const city = String(l.raw.city ?? "");
  const chain = x.contact?.email?.verdict ?? "nincs";
  // address → the pages it was read on (sources[].emails), the chain's own list as the fallback
  const pages = new Map<string, Set<string>>();
  for (const s of (x.sources ?? []) as Src[])
    for (const e of s.emails ?? []) {
      const n = normEmail(e);
      if (!n) continue;
      if (!pages.has(n)) pages.set(n, new Set());
      for (const u of [s.readUrl, s.url]) if (u) pages.get(n)!.add(u);
    }
  for (const a of (x.contact?.email?.all ?? []) as string[]) {
    const n = normEmail(a.replace(/=\d+$/, ""));
    if (n && !pages.has(n)) pages.set(n, new Set());
  }
  const cands = [...pages.keys()];
  if (!cands.length) { rows.push({ id: l.id, name: l.name, city, verdict: x.searchFailed ? "kereses-hiba" : "nincs-jelolt", chain }); continue; }
  const ok = new Map<string, { url: string; kind: string }>();
  for (const [e, us] of pages)
    for (const u of [...us].slice(0, 3)) {
      const kind = await proves(l, e, u);
      if (kind) { ok.set(e, { url: u, kind }); break; }
    }
  if (ok.size === 0) { rows.push({ id: l.id, name: l.name, city, verdict: "kapu-nem", cands, chain }); continue; }
  if (ok.size > 1) { rows.push({ id: l.id, name: l.name, city, verdict: "ketes", cands: [...ok.keys()], chain }); continue; }
  const [email, hit] = [...ok][0]!;
  rows.push({ id: l.id, name: l.name, city, verdict: "igazolt", email, url: hit.url, kind: hit.kind, cands, chain });
}
const per = new Map<string, number>();
for (const r of rows) if (r.email) per.set(r.email, (per.get(r.email) ?? 0) + 1);
for (const r of rows) if (r.email && (per.get(r.email) ?? 0) > 1) r.verdict = "kozos-cim";
writeFileSync(path.join(DIR, "judge.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
const t: Record<string, number> = {};
for (const r of rows) t[r.verdict] = (t[r.verdict] ?? 0) + 1;
console.log(`leads ${rows.length} · ${Object.entries(t).map(([k, v]) => `${k} ${v}`).join(" · ")}`);
console.log(`result: ${path.join(DIR, "judge.jsonl")}`);
