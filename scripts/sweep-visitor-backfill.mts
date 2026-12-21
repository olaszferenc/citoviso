// Visszamenőleg: a „sok lead tervét sorban megnyitó” gépi látogatások → device 'bot'.
//
// Az élő szabály (src/analytics/sweepVisitor.ts SweepDetector + a /p/<token>/view út) csak az
// ÚJ látogatásokat jelöli, a kliens címét memóriában tartva. A tárolt sorokban cím nincs, ezért
// itt a szigorúbb tárolt szabály fut (storedSweeps): ugyanaz az eszköz/rendszer/böngésző,
// címke nélküli link, ≥5 különböző lead, egymástól ≤3 percre. Ugyanazt a `markViewAsMachine`-t
// hívja, amit az élő út: device → 'bot', az 'opened' → 'sent', ha nem maradt emberi látogatás,
// és a látogatás által kiadott, fel nem használt eszkalációs ajánlat lejár.
//
// Száraz futás ALAPBÓL (csak listáz). Írás: `--go`.
//
//   npx tsx scripts/sweep-visitor-backfill.mts           # száraz futás
//   npx tsx scripts/sweep-visitor-backfill.mts --go      # végrehajtja

import { db } from "../src/db/client.js";
import { storedSweeps, type StoredView } from "../src/analytics/sweepVisitor.js";
import { markViewAsMachine } from "../src/console/data.js";

const args = process.argv.slice(2);
const unknown = args.filter((a) => a !== "--go");
if (unknown.length) {
  console.error(`ismeretlen kapcsoló: ${unknown.join(" ")} — csak a --go létezik (alapból száraz futás)`);
  process.exit(2);
}
const GO = args.includes("--go");

const rows = await db
  .selectFrom("mock_view")
  .select(["id", "prospect_id", "started_at", "device", "os", "browser", "open_via"])
  .where((eb) => eb.or([eb("device", "is", null), eb("device", "!=", "bot")]))
  .execute();

const views: StoredView[] = rows.map((r) => ({
  viewId: r.id,
  prospectId: r.prospect_id,
  at: new Date(r.started_at as unknown as string).getTime(),
  fingerprint: `${r.device ?? "?"}|${r.os ?? "?"}|${r.browser ?? "?"}`,
  tagged: r.open_via !== null,
}));
const hit = new Set(storedSweeps(views));
const byId = new Map(rows.map((r) => [r.id, r]));

console.log(`${GO ? "VÉGREHAJTVA" : "SZÁRAZ FUTÁS (írás: --go)"} — ${hit.size} gépi sorozat-látogatás (${rows.length} látogatás átnézve)`);
for (const id of hit) {
  const r = byId.get(id)!;
  const startedAt = new Date(r.started_at as unknown as string);
  console.log(`  ${id.slice(0, 8)} · prospect ${r.prospect_id.slice(0, 8)} · ${startedAt.toISOString()} · ${r.device}/${r.os}/${r.browser}`);
  if (GO) await markViewAsMachine(r.prospect_id, id, startedAt);
}
if (GO && hit.size) {
  const left = await db
    .selectFrom("mock_view")
    .select(db.fn.countAll().as("n"))
    .where("id", "in", [...hit])
    .where((eb) => eb.or([eb("device", "is", null), eb("device", "!=", "bot")]))
    .executeTakeFirstOrThrow();
  console.log(`utóellenőrzés: ${left.n} jelöletlen maradt`);
  if (Number(left.n) !== 0) process.exitCode = 1;
}
await db.destroy();
