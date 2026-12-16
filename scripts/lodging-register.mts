// LODGING REGISTER — the open extract of a country's lodging register (src/scraper/lodgingRegister.ts), on disk.
//
//   npx tsx scripts/lodging-register.mts fetch PT      download the extract (dated copy + the adapter's file, replaced
//                                                    only when the new one parses and is ≥ 90 % of the old row count)
//   npx tsx scripts/lodging-register.mts stats PT      rows, per region, per modality, with a coordinate
//   npx tsx scripts/lodging-register.mts record PT <id>  one record page (polite fetcher, cached) as JSON
//
// Network: the extract's host (one GET) and, for `record`, the register's record page. Writes only under the
// register data dir (REGISTER_DATA_DIR, the HDD).
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { lodgingRegister, parseCsv, RegisterFetcher } from "../src/scraper/lodgingRegister.ts";

const [cmd, cc, arg] = process.argv.slice(2);
const reg = lodgingRegister(cc);
if (!reg || !cmd) {
  console.error("használat: lodging-register.mts fetch|stats|record <ország> [id] — regiszteres ország: PT");
  process.exit(2);
}

if (cmd === "fetch") {
  mkdirSync(path.dirname(reg.extractFile), { recursive: true });
  const r = await fetch(reg.extractUrl, { signal: AbortSignal.timeout(600_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${reg.extractUrl}`);
  const text = await r.text();
  const n = parseCsv(text).length - 1;
  const old = existsSync(reg.extractFile) ? parseCsv(readFileSync(reg.extractFile, "utf8")).length - 1 : 0;
  const dated = reg.extractFile.replace(/\.csv$/, `-${new Date().toISOString().slice(0, 10)}.csv`);
  writeFileSync(dated, text);
  if (n < 0.9 * old) {
    console.error(`⛔ az új kivonat ${n} sor, a régi ${old} — nem cserélem (${dated})`);
    process.exit(1);
  }
  copyFileSync(dated, reg.extractFile + ".new");
  renameSync(reg.extractFile + ".new", reg.extractFile);
  console.log(`✓ ${reg.id}: ${n} sor (${old} volt) → ${reg.extractFile}`);
} else if (cmd === "stats") {
  const rows = reg.rows();
  const by = (k: (r: (typeof rows)[number]) => string) => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(k(r), (m.get(k(r)) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  };
  console.log(`${reg.label}: ${rows.length} sor, koordinátával ${rows.filter((r) => r.lat != null).length}`);
  console.log("régió:", by((r) => r.region).map(([k, v]) => `${k} ${v}`).join(" · "));
  console.log("forma:", by((r) => r.modality).map(([k, v]) => `${k} ${v}`).join(" · "));
  console.log("lefedettség:", reg.coverageNote);
} else if (cmd === "record" && arg) {
  console.log(JSON.stringify(await new RegisterFetcher(reg).record(arg), null, 1));
} else {
  console.error(`ismeretlen parancs: ${cmd}`);
  process.exit(2);
}
