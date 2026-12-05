// Installs the production line's cron block on the dev machine from ops/lanc/crontab.txt
// (doctrine: ops/lanc/DOKTRINA.md). Only the lane lines are touched: every other line
// of the user's crontab stays as it is, in place.
//   npx tsx ops/lanc/crontab-install.mts           — check only: prints the drift, exit 1 if any
//   npx tsx ops/lanc/crontab-install.mts --go      — backup (~/.cache/crontab-bak-<ts>), then the
//        lane lines (isLaneLine) and any earlier managed block are replaced by ONE managed block.
// ⛔ Run --go only from a tree that is on origin/main (the line changes only after a land).
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { crontabDrift, isLaneLine } from "../../src/pipeline/coverage.js";

const BEGIN = "# >>> futoszalag — ops/lanc/crontab.txt (kézzel ne szerkeszd: npx tsx ops/lanc/crontab-install.mts --go) >>>";
const END = "# <<< futoszalag <<<";
const root = process.cwd();
const current = (() => { try { return execFileSync("crontab", ["-l"], { encoding: "utf8" }); } catch { return ""; } })();
const drift = crontabDrift(root, current);
const say = (s: string): void => console.log(s);
say(`crontab — hiányzó lánc-sor: ${drift.missing.length ? drift.missing.join(", ") : "nincs"} · leíratlan lánc-sor: ${drift.extra.length}`);
for (const l of drift.extra) say(`  + ${l}`);

if (!process.argv.includes("--go")) process.exit(drift.missing.length || drift.extra.length ? 1 : 0);

const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const onMain = (() => { try { execFileSync("git", ["merge-base", "--is-ancestor", head, "origin/main"]); return true; } catch { return false; } })();
if (!onMain) { console.error("⛔ a HEAD nincs az origin/main-en — a lánc csak land után változhat"); process.exit(2); }

const out: string[] = [];
let inBlock = false;
let placed = false;
const block = [BEGIN, ...readFileSync(join(root, "ops/lanc/crontab.txt"), "utf8").replace(/\n+$/, "").split("\n"), END];
for (const line of current.replace(/\n+$/, "").split("\n")) {
  if (line === BEGIN) { inBlock = true; continue; }
  if (line === END) { inBlock = false; if (!placed) { out.push(...block); placed = true; } continue; }
  if (inBlock) continue;
  if (!line.startsWith("#") && isLaneLine(line)) { if (!placed) { out.push(...block); placed = true; } continue; }
  out.push(line);
}
if (!placed) out.push(...block);
const bakDir = join(homedir(), ".cache");
mkdirSync(bakDir, { recursive: true });
const bak = join(bakDir, `crontab-bak-${new Date().toISOString().replace(/[:.]/g, "")}`);
writeFileSync(bak, current);
execFileSync("crontab", ["-"], { input: `${out.join("\n")}\n` });
const after = crontabDrift(root, execFileSync("crontab", ["-l"], { encoding: "utf8" }));
say(`telepítve (mentés: ${bak}); utána — hiányzó: ${after.missing.length}, leíratlan: ${after.extra.length}`);
process.exit(after.missing.length || after.extra.length ? 1 : 0);
