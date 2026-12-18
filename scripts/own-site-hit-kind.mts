// CLI for the own-site gate (ops honlapcheck classify.py / relist.py): what a search hit's host is.
// stdin: JSONL {"id","name","url"} — stdout: JSONL {"id","url","kind","reason"} (src/scraper/ownSiteHit.ts).
import { createInterface } from "node:readline";
import { ownSiteHitKind } from "../src/scraper/ownSiteHit.js";

const rl = createInterface({ input: process.stdin });
for await (const line of rl) {
  if (!line.trim()) continue;
  const x = JSON.parse(line) as { id?: string; name?: string; url?: string };
  const r = x.url ? ownSiteHitKind(x.url, x.name ?? "") : { kind: "own", reason: "" };
  process.stdout.write(JSON.stringify({ id: x.id ?? null, url: x.url ?? null, ...r }) + "\n");
}
