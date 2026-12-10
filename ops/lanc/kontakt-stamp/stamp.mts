// KONTAKT-STAMP — leaves the dev-side contact searchers' trace on prod (futószalag 2nd station, cit97b73b2b, 2026-12-10).
//
// The Google e-mail pool (email-google-done.txt) and the mass contact search (tomeges-done.txt, done.txt) keep their
// „looked at” lists on this machine only. The run sheet (scripts/futoszalag.mts) saw just contact-discover-run's stamp,
// so on 12-10 the 1630 e-mail-less held rows — every one already searched by Google, 892 by the mass search too — read
// as „24 órája nem keresett”, and the stall guard (ops/lanc/allasOr.ts) restarted this station every two hours.
//
// For every lead that still waits on the NO_EMAIL hold with no address, each searcher whose list holds it and whose stamp
// the lead does not carry yet becomes one op „searched” {lead, source}; the chain's apply.mjs posts it to the console
// (POST /lead/:id/contact-search-tried → raw.contactSearchTried). Reads prod (psql over ssh), writes nothing itself.
//
// Usage: npx tsx ops/lanc/kontakt-stamp/stamp.mts [--out <dir>]   → prints „writes: <file>” (empty file: nothing to do)
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { NO_EMAIL_HOLD_NOTE } from "../../../src/outreach/mockQaReview.ts";

const KONTAKT_OUT = process.env.KONTAKT_OUT ?? "/home/citoviso/rc-briefs/uj-lanc/kontakt/out";
const argv = process.argv.slice(2);
const outDir = argv.includes("--out") ? argv[argv.indexOf("--out") + 1]! : (process.env.STAMP_OUT ?? "/home/citoviso/rc-briefs/uj-lanc/kontakt-stamp/out");

/** Searcher name (the console's CONTACT_SEARCH_SOURCES) → its „looked at” lists on this machine. */
export const SEARCHER_LISTS: Record<string, readonly string[]> = {
  google: ["email-google-done.txt"],
  tomeges: ["tomeges-done.txt", "done.txt"],
};

function prodQuery(sqlText: string): string[] {
  const out = execFileSync("ssh", ["citoprod", "cd /tmp && sudo -u citoviso psql -d citoviso -X -A -t -q -f -"], { input: sqlText, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return out.split("\n").filter((l) => l.length);
}

const idsOf = (file: string): Set<string> => {
  const f = path.join(KONTAKT_OUT, file);
  if (!existsSync(f)) return new Set();
  return new Set(readFileSync(f, "utf8").split("\n").map((l) => l.trim().split(/\s/)[0]!).filter((x) => /^[0-9a-f-]{36}$/.test(x)));
};

export interface StampOp {
  op: "searched";
  lead: string;
  source: string;
  path: string;
}

/** The ops due (pure): a waiting lead × a searcher that looked at it × not stamped by that searcher yet. */
export function opsDue(waiting: ReadonlyMap<string, readonly string[]>, lists: ReadonlyMap<string, ReadonlySet<string>>): StampOp[] {
  const ops: StampOp[] = [];
  for (const [lead, stamped] of waiting)
    for (const [source, ids] of lists)
      if (ids.has(lead) && !stamped.includes(source)) ops.push({ op: "searched", lead, source, path: `/lead/${lead}/contact-search-tried` });
  return ops;
}

async function main(): Promise<void> {
  const note = NO_EMAIL_HOLD_NOTE.replace(/'/g, "''");
  const rows = prodQuery(`select json_build_object('id', l.id, 'stamped', coalesce((select json_agg(k) from jsonb_object_keys(
        case when jsonb_typeof(l.raw->'contactSearchTried'->'sources') = 'object' then l.raw->'contactSearchTried'->'sources' else '{}'::jsonb end) k), '[]'::json))
      from lead l
     where coalesce(btrim(l.raw->>'email'), '') = ''
       and exists (select 1 from outreach_dispatch d where d.lead_id = l.id and d.status = 'held' and d.note = '${note}');`);
  const waiting = new Map<string, string[]>();
  for (const r of rows) {
    const o = JSON.parse(r) as { id: string; stamped: string[] };
    waiting.set(o.id, o.stamped);
  }
  const lists = new Map<string, Set<string>>();
  for (const [source, files] of Object.entries(SEARCHER_LISTS)) lists.set(source, new Set(files.flatMap((f) => [...idsOf(f)])));
  const ops = opsDue(waiting, lists);
  mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, `writes-${new Date().toISOString().replace(/[:.]/g, "").slice(0, 15)}.jsonl`);
  writeFileSync(file, ops.map((o) => JSON.stringify(o)).join("\n") + (ops.length ? "\n" : ""));
  const bySource = [...lists.keys()].map((s) => `${s} ${ops.filter((o) => o.source === s).length}`).join(" · ");
  console.log(`várakozó e-mail nélküli: ${waiting.size} · új nyom: ${ops.length} (${bySource})`);
  console.log(`writes: ${file}`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
