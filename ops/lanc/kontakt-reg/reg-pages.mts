// REG-PAGES — the licence number off the lead's own Booking page, read on THIS box for the register step (coordinator 12-18).
//
// Why: in a register country (PT: RNAL) the Booking page prints „License number: 12345/AL” — the tie the register step
// trusts first (lodgingRegister.ts, reg-match „tie”). The live portal-page-read writes it as raw.registerIds, but measured
// 12-18 only 3 of the 603 PT e-mail-less leads with a Booking page had been read (the paging fix c9baede85 waits for a
// deploy), while 1191 of the 1930 untied PT leads carry a descriptive (Airbnb-style) name the name tie can never bind.
// This step reads the same pages HERE, with the same reader and the same identity gate (scripts/portal-page-read.mts
// --from-json: nothing is written to any DB), and keeps what it found in <out>/pages/*.jsonl; reg-match takes the ids of
// the identity-checked pages (pageRegisterIds) like the stored ones. A lead read in the last 30 days is not read again.
//
// Usage (cwd = repo root): npx tsx ops/lanc/kontakt-reg/reg-pages.mts [--cc PT] [--limit 60] [--budget-min 20]
//   CIT_DB=dev → the dev DB; unset → the live DB, READ only.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { leadListingUrl } from "../../../src/scraper/portalPageRead.ts";
import { storedRegisterIds } from "../../../src/scraper/contactEvidence.ts";
import { pageReadLeadIds } from "../../../src/scraper/registerPlaces.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);
const CC = opt("--cc", "PT").toUpperCase();
const LIMIT = Number(opt("--limit", "60"));
const BUDGET = opt("--budget-min", "20");
const DB = process.env.CIT_DB ?? "prod";
if (DB !== "prod" && DB !== "dev") throw new Error(`CIT_DB=${DB}: prod vagy dev`);
const UJ = "/home/citoviso/rc-briefs/uj-lanc";
const OUT = process.env.REG_OUT ?? path.join(UJ, "kontakt-reg", DB === "dev" ? "out-dev" : "out");
const PAGES = path.join(OUT, "pages");
mkdirSync(PAGES, { recursive: true });
const REREAD_MS = 30 * 864e5;

function sql(q: string): string[] {
  const out = DB === "dev"
    ? execFileSync("psql", ["-X", "-A", "-t", "-q", "-f", "-"], { input: q, encoding: "utf8", maxBuffer: 1 << 30, env: { ...process.env, PGHOST: process.env.PGHOST ?? "/tmp", PGPORT: process.env.PGPORT ?? "5433", PGUSER: process.env.PGUSER ?? "postgres", PGDATABASE: "citoviso_dev" } })
    : execFileSync("ssh", ["citoprod", "cd /tmp && sudo -u citoviso psql -d citoviso -X -A -t -q -f -"], { input: q, encoding: "utf8", maxBuffer: 1 << 30 });
  return out.split("\n").filter((l) => l.length);
}
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

// the leads read here in the last 30 days (any outcome — a page without a number is not asked again for a month)
const lines: string[] = [];
for (const f of readdirSync(PAGES)) {
  const fp = path.join(PAGES, f);
  if (f.endsWith(".jsonl") && Date.now() - statSync(fp).mtimeMs < REREAD_MS) lines.push(...readFileSync(fp, "utf8").split("\n"));
}
const seen = pageReadLeadIds(lines);

interface Row { id: string; name: string; lat: number | null; lng: number | null; raw: Record<string, unknown> }
const rows = sql(`select json_build_object('id',l.id,'name',l.name,'lat',l.lat,'lng',l.lng,'raw',l.raw)
    from lead l where upper(coalesce(l.raw->>'country',''))=${lit(CC)} and l.contact_block_at is null
     and l.lifecycle_status not in ('disqualified')
     and btrim(coalesce(l.raw->>'email',''))=''
     and not l.raw ? 'registerIds'
     and (l.raw::text ~ 'booking\\.com/hotel/')
     and not exists (select 1 from prospect p where p.lead_id=l.id and coalesce(p.sent_at,p.email_sent_at,p.sms_sent_at,p.mms_sent_at) is not null)
   order by case l.qualification when 'no_site' then 0 when 'outdated' then 1 else 2 end, l.created_at desc;`)
  .map((l) => JSON.parse(l) as Row)
  .filter((r) => !seen.has(r.id) && storedRegisterIds(r.raw).length === 0 && !!leadListingUrl("booking", r.raw))
  .slice(0, LIMIT);
if (!rows.length) {
  console.log(`${CC}: nincs olvasandó Booking-oldal`); // i18n-exempt: operator log
  process.exit(0);
}
const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
const input = path.join(PAGES, `in-${stamp}.json`);
writeFileSync(input, JSON.stringify(rows));
const out = path.join(PAGES, `${stamp}.jsonl`);
const r = spawnSync("npx", ["tsx", "scripts/portal-page-read.mts", "--from-json", input, "--out", out, "--portal", "booking", "--limit", String(LIMIT), "--budget-min", BUDGET], {
  stdio: ["ignore", "pipe", "pipe"],
  encoding: "utf8",
  // the reader's load brake: this box's background chain keeps the load near 16 (measured 12-18: a 15-minute budget spent
  // waiting at 16.8 > 16) — the register step's own pages wait above REG_PAGES_LOADMAX (default 40) instead
  env: { ...process.env, LOADMAX: process.env.REG_PAGES_LOADMAX ?? "40" },
});
const last = `${r.stdout ?? ""}${r.stderr ?? ""}`.split("\n").filter((l) => /kész:|LEÁLLT/.test(l)).pop() ?? `kód ${r.status}`;
const got = existsSync(out) ? readFileSync(out, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { ok: boolean; registerIds: string[] }) : [];
console.log(`${CC}: ${got.length}/${rows.length} Booking-oldal olvasva · azonosság rendben ${got.filter((x) => x.ok).length} · regiszter-azonosító ${got.filter((x) => x.ok && x.registerIds.length).length} · ${last.trim()}`); // i18n-exempt: operator log
if (existsSync(input)) unlinkSync(input);
