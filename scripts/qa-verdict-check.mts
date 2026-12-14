// ADR-0573 check: the quality colleagues' blind verdict (src/outreach/qaVerdict.ts, src/console/qaQueue.ts).
//   npx tsx scripts/qa-verdict-check.mts
// Pure part: the verdict check uses the owner's „Hibás” list (same reason codes, same refusals), the switch's cut-off.
// DB part (dev DB, only rows it writes itself, deleted at the end): a lead from the colleagues' queue is judged, it leaves
// the queue, the verdict is fresh on the current plan files and goes stale when a file changes (mtime), two judges never
// get the same lead, and the owner's page asks for the verdict only behind the switch.
import { readFile, stat, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { db } from "../src/db/client.js";
import { FIX_PARTS } from "../src/outreach/fixMark.js";
import { checkQaVerdict, freshQaVerdict, mockFileSha, qaGateApplies, qaVerdictFromForm, recordQaVerdict } from "../src/outreach/qaVerdict.js";

let failed = 0;
const check = (name: string, ok: boolean, info = ""): void => {
  console.log(`${ok ? "✅" : "❌"} ${name}${info ? ` — ${info}` : ""}`);
  if (!ok) failed++;
};

// ── pure ──
const form = (q: string): URLSearchParams => new URLSearchParams(q);
const L = "00000000-0000-4000-8000-000000000001";
check("Mehet: rész nélkül is érvényes", checkQaVerdict(qaVerdictFromForm(form(`lead=${L}&plan1=${L}&plan2=${L}&verdict=go`))).ok);
check("ismeretlen ítélet: elutasítva", !checkQaVerdict(qaVerdictFromForm(form(`verdict=maybe`))).ok);
check("Hibás rész nélkül: elutasítva (none)", (checkQaVerdict(qaVerdictFromForm(form(`verdict=fix`))) as { error?: string }).error === "none");
check("Hibás Egyéb szöveg nélkül: elutasítva (other)", (checkQaVerdict(qaVerdictFromForm(form(`verdict=fix&cat=other`))) as { error?: string }).error === "other");
const fx = checkQaVerdict(qaVerdictFromForm(form(`verdict=fix&w=both&cat=hero&r.hero=hero.contrast&r.hero=hero.nope&cat=contact&r.contact=contact.missing`)));
check(
  "Hibás: a tulaj okkódjai, ismeretlen okkód kiszűrve",
  fx.ok && fx.seenIn === "both" && JSON.stringify(fx.categories.map((c) => c.reasons)) === JSON.stringify([["hero.contrast"], ["contact.missing"]]),
  JSON.stringify(fx.ok ? fx.categories.map((c) => c.reasons) : fx),
);
const codes = FIX_PARTS.flatMap((p) => p.reasons.map((r) => r.code));
check("a 12-05-i új okkódok a közös listán", ["rooms.bookable", "hero.contrast", "contact.missing"].every((c) => codes.includes(c)));
check("okkódok egyediek", new Set(codes).size === codes.length);
const since = new Date("2026-12-05T12:00:00Z");
check("kapcsoló KI: semmit nem kér", !qaGateApplies(null, new Date()));
check("kapcsoló BE: a vágás előtti sor a régi úton", !qaGateApplies(since, new Date("2026-12-05T11:59:59Z")));
check("kapcsoló BE: a vágás utáni sor ítéletet kér", qaGateApplies(since, new Date("2026-12-05T12:00:00Z")));

// the owner's "[TESZT]" leads stay out of the benchmark (queue) and never wait for a verdict (owner's page); claims do
// not extend on re-asking; a multipart POST gets a clear 415 (source checks — the dev DB has no waiting lead to run on)
const { readFileSync } = await import("node:fs");
const { isTestLeadName } = await import("../src/outreach/ownerTestPhone.js");
const qSrc = readFileSync("src/console/qaQueue.ts", "utf8");
const aSrc = readFileSync("src/console/approvalQueue.ts", "utf8");
const routeSrc = readFileSync("src/console/server.ts", "utf8");
check("[TESZT] lead felismerve", isTestLeadName("[TESZT] Tenger-szem Panzió") && !isTestLeadName("Tenger-szem Panzió"));
check("[TESZT] lead nincs a QA-sorban", /!isTestLeadName\(i\.name\)/.test(qSrc));
check("[TESZT] lead a tulaj lapján nem vár ítéletre", /!isTestLeadName\(r\.name\) && qaGateApplies/.test(aSrc));
check("a foglalás újrakérésre nem hosszabbodik", /claims\.get\(i\.leadId\)\?\.by !== by\) claims\.set/.test(qSrc));
check("multipart POST: 415 urlencoded", /error: "urlencoded"/.test(routeSrc));
check("üres válasz: lánc-várakozó + újrakérdezés", /chainHeld,/.test(qSrc) && /hint: pick\.length/.test(qSrc) && /"JÓVÁHAGYÁSRA VÁR%"/.test(qSrc));
check("a sor csak a POST által elfogadott leadet adja ki (held + lánc-várakozó jegyzet + ugyanaz a fő terv), az elakadt pillanatkép-lekérdezés 3 perc után feladva", /const all = listed\.filter\(\(i\) => waitingNow\.has\(i\.leadId\)\)/.test(qSrc) && /\.where\("status", "=", "held"\)\s*\.where\("note", "in", \[\.\.\.CHAIN_WAIT_NOTES\]\)/.test(qSrc) && /SNAP_RUN_MAX_MS = 180_000/.test(qSrc));

// ── DB (dev) ──
const { qaQueueFor, qaJudged } = await import("../src/console/qaQueue.js");
const q1 = await qaQueueFor("qa-check-1", 3);
console.log(`   QA-sor a dev DB-n: ${q1.waiting} vár, ${q1.items.length} kiosztva qa-check-1-nek`);
const written: string[] = [];
if (!q1.items.length) {
  console.log("⏭️  a dev DB-n nincs ítéletre váró lead — a sor-rész kimarad; a frissesség egy meglévő tervpáron");
  // freshness on any lead with two plan files (the row is written straight, the waiting check is the sor-rész's)
  const pair = await db
    .selectFrom("mock_artifact as a")
    .innerJoin("mock_artifact as b", (j) => j.onRef("a.lead_id", "=", "b.lead_id").onRef("a.id", "!=", "b.id"))
    .select(["a.lead_id as lead", "a.id as main", "b.id as alt", "b.path as altPath"])
    .where("a.path", "is not", null)
    .where("b.path", "is not", null)
    .orderBy("a.generated_at", "desc")
    .execute();
  const { mockFileMtime } = await import("../src/outreach/mockQaReview.js");
  for (const p of pair) {
    const [m, a] = [await mockFileMtime(p.main), await mockFileMtime(p.alt)];
    if (m == null || a == null) continue;
    const row = await db
      .insertInto("qa_verdict")
      .values({ lead_id: p.lead, artifact_id: p.main, alt_artifact_id: p.alt, main_mtime: m, alt_mtime: a, verdict: "go", judged_by: "qa-check" })
      .returning("id")
      .executeTakeFirstOrThrow();
    written.push(row.id);
    check("friss a jelenlegi fájlokon", (await freshQaVerdict(p.lead, p.main, p.alt))?.id === row.id);
    check("másik tervpárra nem érvényes", (await freshQaVerdict(p.lead, p.main, null)) == null);
    const file = path.resolve(process.cwd(), p.altPath!);
    const st = await stat(file);
    await utimes(file, st.atime, new Date(st.mtimeMs + 5000));
    check("újrarenderelt (mtime) második terv: elévül", (await freshQaVerdict(p.lead, p.main, p.alt)) == null);
    await utimes(file, st.atime, st.mtime);
    check("visszaállított fájlon újra friss", (await freshQaVerdict(p.lead, p.main, p.alt)) != null);
    // 0184: with the content hash, a re-render that writes the SAME bytes keeps the verdict; changed bytes make it stale
    const [ms, as] = [await mockFileSha(p.main), await mockFileSha(p.alt)];
    const row2 = await db
      .insertInto("qa_verdict")
      .values({ lead_id: p.lead, artifact_id: p.main, alt_artifact_id: p.alt, main_mtime: m, alt_mtime: a, main_sha: ms, alt_sha: as, verdict: "go", judged_by: "qa-check" })
      .returning("id")
      .executeTakeFirstOrThrow();
    written.push(row2.id);
    const orig = await readFile(file);
    await writeFile(file, orig);
    await utimes(file, st.atime, new Date(st.mtimeMs + 7000));
    check("tartalmilag azonos újrarender (új mtime, ugyanaz a bájt): az ítélet friss marad", (await freshQaVerdict(p.lead, p.main, p.alt))?.id === row2.id);
    await writeFile(file, Buffer.concat([orig, Buffer.from("\n<!-- qa-verdict-check -->\n")]));
    check("tartalmilag változott terv: elévül", (await freshQaVerdict(p.lead, p.main, p.alt)) == null);
    await writeFile(file, orig);
    await utimes(file, st.atime, st.mtime);
    check("visszaállított tartalmon újra friss", (await freshQaVerdict(p.lead, p.main, p.alt))?.id === row2.id);
    break;
  }
  if (!written.length) check("van két terv-fájlos lead a dev DB-n", false);
} else {
  const q2 = await qaQueueFor("qa-check-2", 50);
  const mine = new Set(q1.items.map((i) => i.leadId));
  check("két ítélő nem kapja ugyanazt a leadet", q2.items.every((i) => !mine.has(i.leadId)));
  const again = await qaQueueFor("qa-check-1", 3);
  check("az ítélő a sajátjait újra megkapja", q1.items.every((i) => again.items.some((x) => x.leadId === i.leadId)));
  check("a tételben ott a két terv útvonala és a címzett", q1.items.every((i) => !!i.plan1.path && !!i.plan2.path && !!i.email));

  const it = q1.items[0]!;
  const bad = await recordQaVerdict({ leadId: it.leadId, mainId: it.plan2.id, altId: it.plan1.id, verdict: "go", mark: { seenIn: "plan1", categories: [], freeText: "" } }, { ok: true, verdict: "go", seenIn: "plan1", categories: [], freeText: "" }, "qa-check-1");
  check("felcserélt tervekre nem rögzít (plan_changed)", !bad.ok && bad.error === "plan_changed", JSON.stringify(bad));

  const input = qaVerdictFromForm(form(`lead=${it.leadId}&plan1=${it.plan1.id}&plan2=${it.plan2.id}&verdict=fix&w=plan1&cat=text&r.text=text.spelling&n.text=qa-verdict-check`));
  const chk = checkQaVerdict(input);
  const r = chk.ok ? await recordQaVerdict(input, chk, "qa-check-1") : null;
  check("ítélet rögzítve", !!r?.ok, JSON.stringify(r));
  if (r?.ok) {
    written.push(r.id);
    qaJudged(it.leadId);
    const v = await freshQaVerdict(it.leadId, it.plan1.id, it.plan2.id);
    check("friss a jelenlegi fájlokon", v?.id === r.id && v.verdict === "fix" && v.categories[0]?.reasons?.[0] === "text.spelling");
    const after = await qaQueueFor("qa-check-1", 50);
    check("az ítélt lead lekerül a QA-sorról", !after.items.some((i) => i.leadId === it.leadId));
    check("másik tervpárra nem érvényes", (await freshQaVerdict(it.leadId, it.plan1.id, null)) == null);
    // a re-render of the second plan (0184 — the verdict is bound to the CONTENT, as in the pair part above): the same
    // bytes with a new mtime keep it; changed bytes make it stale (the original bytes and time restored afterwards).
    // 12-14: this part said „a new mtime alone makes it stale” — true before 0184, red on main whenever the dev QA queue
    // had a lead (the queue part runs only then).
    const a = await db.selectFrom("mock_artifact").select("path").where("id", "=", it.plan2.id).executeTakeFirst();
    const file = path.resolve(process.cwd(), a!.path!);
    const st = await stat(file);
    const orig = await readFile(file);
    await utimes(file, st.atime, new Date(st.mtimeMs + 5000));
    check("újrarenderelt (új mtime, ugyanaz a bájt) második terv: friss marad", (await freshQaVerdict(it.leadId, it.plan1.id, it.plan2.id)) != null);
    await writeFile(file, Buffer.concat([orig, Buffer.from("\n<!-- qa-verdict-check -->\n")]));
    check("tartalmilag változott második terv: elévül", (await freshQaVerdict(it.leadId, it.plan1.id, it.plan2.id)) == null);
    await writeFile(file, orig);
    await utimes(file, st.atime, st.mtime);
    check("visszaállított fájlon újra friss", (await freshQaVerdict(it.leadId, it.plan1.id, it.plan2.id)) != null);
  }
}
if (written.length) await db.deleteFrom("qa_verdict").where("id", "in", written).execute();
await db.destroy();
console.log(failed ? `\n⛔ qa-verdict-check: ${failed} hiba` : "\n✅ qa-verdict-check: zöld");
process.exit(failed ? 1 : 0);
