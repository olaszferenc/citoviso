// GR-ARCH-MATCH — the Greek yellow pages' archived lodging cards (gr-arch-index.mjs → cards.jsonl) against Greek
// e-mail-less leads, judged by the REAL evidence gate (the landed findContactEvidence) before anything is proposed.
//
// Why (GR launch, Ferenc 12-14: the no-site Greek lodgings must be reached by e-mail): Greece has no national host list;
// the yellow pages (vrisko.gr) show each listed lodging's phones and e-mail, but answer 403 to this box and to prod —
// their public Wayback copies do not. Measurement only for now: the leads come from a file (no live GR leads yet).
//
// Rule (no lead-, town- or file-specific step):
//   tie    — a card that carries the lead's phone (its last 8 digits) — the phone is the lodging's, a name alone is no tie
//            (Greek names come in Greek and Latin script, and many are generic: „Studios”, „Rooms”).
//   judge  — each address of a tied card, given to the gate as the lead's address with the archived card page as its
//            curator source: the gate's evidence for THAT address (any kind). Exactly one proven address → proposal.
//   one    — an address proven for two leads of the run goes to neither (the chain's rule).
// Output: $GR_OUT/match-<ts>/result.jsonl (one row per lead: verdict, email, card, kind) + summary line.
//
// Usage (cwd = repo root): npx tsx ops/lanc/kontakt-gr/gr-arch-match.mts --leads <leads.jsonl> [--cards <cards.jsonl>] [--all]
//   --all: every lead of the file (default: websiteStatus no_site only)
import { readFileSync, mkdirSync, appendFileSync } from "node:fs";
import path from "node:path";
import { evidenceLeadFromRaw, findContactEvidence, httpFetcher, normEmail } from "../../../src/scraper/contactEvidence.ts";

const argv = process.argv.slice(2);
const arg = (k: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : undefined);
const OUT = process.env.GR_OUT ?? path.join(process.env.HOME ?? "/home/citoviso", "rc-briefs/gr-inditas/B-out/arch");
const LEADS = arg("--leads");
const CARDS = arg("--cards") ?? path.join(OUT, "cards.jsonl");
const ALL = argv.includes("--all");
if (!LEADS) {
  console.error("usage: gr-arch-match.mts --leads <leads.jsonl> [--cards <cards.jsonl>] [--all]");
  process.exit(1);
}

type Card = { src: string; ts: string; name: string; town: string; addr: string; phones: string[]; emails: string[] };
type Lead = { id: string; name: string; lat: number | null; lng: number | null; raw: Record<string, unknown> };
const cards = readFileSync(CARDS, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Card).filter((c) => c.emails.length);
const byPhone = new Map<string, Card[]>();
for (const c of cards) for (const p of c.phones) byPhone.set(p, [...(byPhone.get(p) ?? []), c]);
const leads = readFileSync(LEADS, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Lead).filter((l) => ALL || l.raw.websiteStatus === "no_site");

const RUN = path.join(OUT, `match-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`);
mkdirSync(RUN, { recursive: true });
const RESULT = path.join(RUN, "result.jsonl");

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

const tally = { leads: leads.length, withPhone: 0, tied: 0, proven: 0, ambiguous: 0, none: 0, shared: 0 };
const rows: { id: string; name: string; city: string; verdict: string; email?: string; card?: Card; kind?: string; cands?: string[] }[] = [];
for (const l of leads) {
  const city = String(l.raw.city ?? "");
  const d = String(l.raw.phone ?? "").replace(/\D/g, "");
  if (d.length < 8) { rows.push({ id: l.id, name: l.name, city, verdict: "nincs-telefon" }); continue; }
  tally.withPhone++;
  const tied = byPhone.get(d.slice(-8)) ?? [];
  if (!tied.length) { rows.push({ id: l.id, name: l.name, city, verdict: "nincs-kartya" }); continue; }
  tally.tied++;
  const ok = new Map<string, { card: Card; kind: string }>();
  for (const c of tied.slice(0, 4))
    for (const e of c.emails) {
      if (ok.has(e)) continue;
      const kind = await proves(l, e, c.src);
      if (kind) ok.set(e, { card: c, kind });
    }
  const cands = [...new Set(tied.flatMap((c) => c.emails))];
  if (ok.size === 0) { tally.none++; rows.push({ id: l.id, name: l.name, city, verdict: "kapu-nem", cands, card: tied[0] }); continue; }
  if (ok.size > 1) { tally.ambiguous++; rows.push({ id: l.id, name: l.name, city, verdict: "ketes", cands: [...ok.keys()] }); continue; }
  const [email, hit] = [...ok][0]!;
  rows.push({ id: l.id, name: l.name, city, verdict: "igazolt", email, card: hit.card, kind: hit.kind, cands });
}
// one address, one lead
const per = new Map<string, number>();
for (const r of rows) if (r.email) per.set(r.email, (per.get(r.email) ?? 0) + 1);
for (const r of rows) {
  if (r.email && (per.get(r.email) ?? 0) > 1) { r.verdict = "kozos-cim"; tally.shared++; }
  if (r.verdict === "igazolt") tally.proven++;
  appendFileSync(RESULT, JSON.stringify(r) + "\n");
}
console.log(`leads ${tally.leads} · phone ${tally.withPhone} · card by phone ${tally.tied} · proven ${tally.proven} · gate-no ${tally.none} · ambiguous ${tally.ambiguous} · shared ${tally.shared}`);
console.log(`result: ${RESULT}`);
