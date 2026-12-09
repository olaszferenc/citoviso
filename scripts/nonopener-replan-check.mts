// THE NON-OPENER RE-PLAN (src/outreach/nonOpenerReplan.ts; owner 2026-12-08 „építsd meg az újratervezést, az új leadek után”).
// What this proves, each leg a way the re-plan could put the wrong lead on the owner's page or let a letter out without his yes:
//   ① select   — a non-opener whose live plan is un-approved or a retired template gets ONE row (once, ever); an owner-approved
//                plan gets none (the tick sends it as it is); a lead the contact gates hold gets none (no letter whatever its
//                plan); a selected lead is not selected twice;
//   ② waiting room — replanWaitingRoom is twice the countries' daily caps, at least 10 (pure);
//   ③ prepare  — a lead without curated words (copyManual) is held with the reason, nothing made (the generator itself is
//                the chain's, proven by chain-supply-check; a fixture lead has no page to generate);
//   ④ decide   — „Nem” → rejected, and the candidate list then excludes the lead as replan_rejected; „Mehet” → both plan
//                files carry the owner's yes, a NEW prospect (own token) carries the two plans and is the lead's live link,
//                its main plan passes the letter's plan gate, the cold letter still counts as reached (the proof is the
//                MAILED prospect's delivery), and the letter goes (dry run, every cheap gate); a second decision is refused.
//
// The dev DB is SHARED: every row is this run's own (stamped names, example.invalid addresses) and deleted in `finally`; the
// sender is never called (dry run). Needs migration 0187 on the dev DB (CREATE TABLE IF NOT EXISTS).
//
// Run: EMAIL_PROVIDER=mock npx tsx scripts/nonopener-replan-check.mts

import { rmSync, statSync, writeFileSync } from "node:fs";
import { config } from "../src/config.js";
import { db } from "../src/db/client.js";
import {
  coldLetterReached,
  listNonOpenerCandidates,
  nonOpenerPlanBlocks,
  sendNonOpenerFollowup,
  type NonOpenerCandidate,
} from "../src/outreach/nonOpenerFollowup.js";
import { decideNonOpenerReplan, listNonOpenerReplans, nonOpenerReplanCounts, prepareNonOpenerReplan, replanWaitingRoom, selectNonOpenerReplans } from "../src/outreach/nonOpenerReplan.js";

if (config.emailProvider !== "mock") {
  console.error(`⛔ nonopener-replan-check: EMAIL_PROVIDER=${config.emailProvider} — az őr csak mock szállítóval fut. Futtasd: EMAIL_PROVIDER=mock npx tsx scripts/nonopener-replan-check.mts`);
  process.exit(1);
}

let failures = 0;
const failed: string[] = [];
const check = (label: string, pass: boolean, detail = ""): void => {
  if (pass) console.log(`  ✓ ${label}`);
  else {
    failures++;
    failed.push(label);
    console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`);
  }
};

// ── ② the waiting room (pure) ──────────────────────────────────────────────────
console.log("② a tulajra váró sorok felső határa");
check("② HU 50 → 100", replanWaitingRoom([50]) === 100, String(replanWaitingRoom([50])));
check("② HU 50 + HR 20 → 140", replanWaitingRoom([50, 20]) === 140);
check("② minden keret 0 → legalább 10", replanWaitingRoom([0, 0]) === 10);
check("② negatív keret nem von le", replanWaitingRoom([50, -30]) === 100);

const stamp = Date.now().toString(36);
const leads: string[] = [];
const files: string[] = [];
let defId: string | null = null;
let runId: string | null = null;
const PERSON = "Próba Ferenc";
const HERO = "assets/design-refs/console/outreach-mail/hero.png";
const WEEKDAY = new Date("2026-11-18T10:00:00+01:00");
const daysAgo = (n: number): Date => new Date(WEEKDAY.getTime() - n * 86_400_000);

/** A plan file + artifact; `owner` stamps the owner's yes on the file's mtime. */
async function plan(leadId: string, tag: string, o: { template?: string; owner?: boolean; status?: "approved" | "generated"; noLook?: boolean } = {}): Promise<string> {
  const file = `sites/_replancheck_${stamp}_${tag}.html`;
  writeFileSync(file, "<!DOCTYPE html><title>őr</title>");
  files.push(file);
  const mtime = Math.floor(statSync(file).mtimeMs / 1000);
  const t = o.template ?? "parallax";
  const inputs = { engine: "composition", ...(o.noLook ? {} : { template: t }), recipe: { template: t }, siteData: o.noLook ? {} : { photos: [] }, ...(o.owner ? { ownerApproval: { by: "őr", at: new Date().toISOString(), mtime } } : {}) };
  const art = await db
    .insertInto("mock_artifact")
    .values({ lead_id: leadId, path: file, status: o.status ?? "approved", inputs: JSON.stringify(inputs) })
    .returning("id")
    .executeTakeFirstOrThrow();
  return art.id;
}

async function fixture(tag: string, o: { template?: string; owner?: boolean; name?: string; city?: string; email?: string } = {}): Promise<{ leadId: string; prospectId: string; artifactId: string; email: string }> {
  const lead = await db
    .insertInto("lead")
    .values({ scrape_run_id: runId!, name: o.name ?? `_replancheck_${stamp} ${tag}`, raw: JSON.stringify({ email: o.email ?? `rpc-${stamp}-${tag}@example.invalid`, ...(o.city ? { city: o.city } : {}) }), preview_label: `rpc-${stamp}-${tag}` })
    .returning("id")
    .executeTakeFirstOrThrow();
  leads.push(lead.id);
  const artifactId = await plan(lead.id, `${tag}-old`, { template: o.template, owner: o.owner });
  const email = o.email ?? `rpc-${stamp}-${tag}@example.invalid`;
  const p = await db
    .insertInto("prospect")
    .values({
      lead_id: lead.id,
      token: `rpc${stamp}${tag}xxxxxxxxxxxxxxxx`.replace(/[^A-Za-z0-9_-]/g, ""),
      mock_artifact_id: artifactId,
      status: "sent",
      contact_email: email,
      sent_at: daysAgo(20),
      email_sent_at: daysAgo(20),
      created_at: daysAgo(21),
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  return { leadId: lead.id, prospectId: p.id, artifactId, email };
}

const rowOf = (leadId: string) => db.selectFrom("nonopener_replan").selectAll().where("lead_id", "=", leadId).executeTakeFirst();

const { refreshCountries } = await import("../src/country.js");
const savedHu = await db.selectFrom("country").select(["nonopener_on", "nonopener_days", "nonopener_daily_cap"]).where("iso2", "=", "HU").executeTakeFirst();
const setHu = async (v: { nonopener_on: boolean; nonopener_days: number; nonopener_daily_cap: number }): Promise<void> => {
  await db.updateTable("country").set({ nonopener_on: v.nonopener_on, nonopener_days: v.nonopener_days, nonopener_daily_cap: v.nonopener_daily_cap }).where("iso2", "=", "HU").execute();
  await refreshCountries();
};

try {
  await setHu({ nonopener_on: true, nonopener_days: 14, nonopener_daily_cap: 40 });
  const def = await db
    .insertInto("scraper_definition")
    .values({ label: `_replancheck_${stamp}`, country: "HU", region: "_test", industry: "accommodation", sources: JSON.stringify(["osm"]) })
    .returning("id")
    .executeTakeFirstOrThrow();
  defId = def.id;
  runId = (await db.insertInto("scrape_run").values({ scraper_definition_id: def.id, stats: JSON.stringify({}) }).returning("id").executeTakeFirstOrThrow()).id;

  // ── ① select ────────────────────────────────────────────────────────────────
  console.log("① kiválasztás");
  const unapproved = await fixture("unapproved");
  const retired = await fixture("retired", { template: "chapters", owner: true });
  const approved = await fixture("approved", { owner: true });
  // a name-derived address whose cold letter BOUNCED: the contact gate holds it (nonopener-followup-check ⑥)
  const held = await fixture("held", { name: `Bocceri${stamp} Apartman`, city: "Keszthely", email: `info@bocceri${stamp}apartman.hu` });
  await db.insertInto("outreach_dispatch").values({ lead_id: held.leadId, artifact_id: held.artifactId, prospect_id: held.prospectId, status: "sent", queued_by: "őr", note: "VISSZAPATTANT (őr) 550 5.1.1" } as never).execute();

  const sel = await selectNonOpenerReplans(10, { onlyLeads: leads });
  check("① jóváhagyatlan terv → sor", (await rowOf(unapproved.leadId))?.status === "selected", JSON.stringify(sel));
  const rr = await rowOf(retired.leadId);
  check("① kivezetett sablon (tulaj-jóváhagyással is) → sor, az ok a kivezetett sablon", rr?.status === "selected" && /régi típusú|kivezetett/.test(rr?.reason ?? ""), rr?.reason);
  check("① tulaj-jóváhagyott terv → nincs sor", !(await rowOf(approved.leadId)));
  check("① kontakt-kapu tartja → nincs sor", !(await rowOf(held.leadId)));
  check("① a régi link a sor régi oldala", (await rowOf(unapproved.leadId))?.old_prospect_id === unapproved.prospectId);
  const again = await selectNonOpenerReplans(10, { onlyLeads: leads });
  check("① másodszor senki nem kerül be újra", again.selected === 0, JSON.stringify(again));

  // ── ③ prepare: no curated words → held, nothing made ────────────────────────────
  console.log("③ előkészítés");
  const rRow = (await rowOf(retired.leadId))!;
  const before = (await db.selectFrom("mock_artifact").select("id").where("lead_id", "=", retired.leadId).execute()).length;
  const prep = await prepareNonOpenerReplan(rRow.id);
  const rAfter = await rowOf(retired.leadId);
  const after = (await db.selectFrom("mock_artifact").select("id").where("lead_id", "=", retired.leadId).execute()).length;
  check("③ kurátori szöveg nélkül → tartva, az okkal, terv nem készül", !prep.ok && rAfter?.status === "held" && /copyManual/.test(rAfter?.note ?? "") && after === before, JSON.stringify({ prep, st: rAfter?.status, note: rAfter?.note }));
  check("③ nem-selected sort nem készít újra", !(await prepareNonOpenerReplan(rRow.id)).ok);

  // ── ④ decide ───────────────────────────────────────────────────────────────
  console.log("④ döntés");
  // the prepare's outcome, made by hand (the generator needs a real lead): two new plans, the main one curator-approved
  const ready = async (f: { leadId: string }, tag: string): Promise<{ id: string; mainId: string; altId: string }> => {
    const mainId = await plan(f.leadId, `${tag}-main`, { template: "parallax" });
    const altId = await plan(f.leadId, `${tag}-alt`, { template: "wordmark-grow", status: "generated" });
    const row = (await rowOf(f.leadId))!;
    await db.updateTable("nonopener_replan").set({ status: "ready", main_id: mainId, alt_id: altId }).where("id", "=", row.id).execute();
    return { id: row.id, mainId, altId };
  };
  const counts0 = await nonOpenerReplanCounts();
  check("④ a számláló a sorokat számolja", counts0.total >= 2);

  // „Nem”
  await db.updateTable("nonopener_replan").set({ status: "selected", note: null }).where("lead_id", "=", retired.leadId).execute();
  const no = await ready(retired, "no");
  const dNo = await decideNonOpenerReplan(no.id, false, "őr");
  check("④ Nem → elutasítva", dNo.ok && (await rowOf(retired.leadId))?.status === "rejected", JSON.stringify(dNo));
  const afterNo = (await listNonOpenerCandidates({ onlyLeads: [retired.leadId], now: WEEKDAY }))[0];
  check("④ Nem után a lead replan_rejected — nem-nyitó levelet nem kap", afterNo?.excluded === "replan_rejected", JSON.stringify(afterNo?.excluded));
  check("④ az elutasított sornál új link nincs", (await rowOf(retired.leadId))?.prospect_id === null);

  // „Mehet”
  const go = await ready(unapproved, "go");
  const pre = (await listNonOpenerCandidates({ onlyLeads: [unapproved.leadId], now: WEEKDAY }))[0]!;
  check("④ (Mehet előtt a régi terv a terv-kapun fennakad)", !!(await nonOpenerPlanBlocks(pre.artifactId)));
  const dGo = await decideNonOpenerReplan(go.id, true, "őr");
  const gRow = await rowOf(unapproved.leadId);
  check("④ Mehet → jóváhagyva, új link a soron", dGo.ok && gRow?.status === "approved" && !!gRow.prospect_id && gRow.prospect_id !== unapproved.prospectId, JSON.stringify({ dGo, st: gRow?.status }));
  const arts = await db.selectFrom("mock_artifact").select(["id", "inputs"]).where("id", "in", [go.mainId, go.altId]).execute();
  check("④ mindkét terv fájlján a tulaj igene (ownerApproval)", arts.length === 2 && arts.every((a) => !!(a.inputs as { ownerApproval?: unknown }).ownerApproval));
  const np = gRow?.prospect_id ? await db.selectFrom("prospect").select(["mock_artifact_id", "contact_email", "token"]).where("id", "=", gRow.prospect_id).executeTakeFirst() : null;
  const nv = gRow?.prospect_id ? await db.selectFrom("prospect_variant").select("mock_artifact_id").where("prospect_id", "=", gRow.prospect_id).execute() : [];
  check("④ az új link a főtervet és a 2. tervet viszi, a hideg levél címére", np?.mock_artifact_id === go.mainId && nv.length === 1 && nv[0]!.mock_artifact_id === go.altId && np?.contact_email === unapproved.email, JSON.stringify({ np, nv }));
  const post = (await listNonOpenerCandidates({ onlyLeads: [unapproved.leadId], now: WEEKDAY }))[0]!;
  check("④ az élő link most az új", post.prospectId === gRow?.prospect_id && post.excluded === null && post.mailedProspectId === unapproved.prospectId, JSON.stringify(post));
  check("④ az új főterv átmegy a nem-nyitó terv-kapun", (await nonOpenerPlanBlocks(post.artifactId)) === null, String(await nonOpenerPlanBlocks(post.artifactId)));
  check("④ a hideg levél továbbra is kézbesítettnek számít (a postázott linken mérve)", await coldLetterReached(post));
  // the bounce is read on the MAILED prospect, whichever link is live now
  const bounced: NonOpenerCandidate = { ...post, leadId: held.leadId, mailedProspectId: held.prospectId, prospectId: post.prospectId, addressKey: held.email };
  check("④ a visszapattant hideg levél a postázott linken mérve tart (az élő link más)", !(await coldLetterReached(bounced)));
  const dry = await sendNonOpenerFollowup(post, { dryRun: true, offline: true, heroShot: HERO, onlyLeads: [unapproved.leadId], senderName: PERSON, now: WEEKDAY });
  check("④ Mehet után a nem-nyitó levél mehet (száraz futás, minden olcsó kapun át)", dry.kind === "dry-run", JSON.stringify(dry));
  check("④ második döntés elutasítva", !(await decideNonOpenerReplan(go.id, false, "őr")).ok);

  // a link the 2nd plan cannot join (its look unknown) is not left behind as the lead's live link
  const bad = await fixture("badalt");
  await selectNonOpenerReplans(1, { onlyLeads: [bad.leadId] });
  const badRow = (await rowOf(bad.leadId))!;
  const badMain = await plan(bad.leadId, "badalt-main");
  const badAlt = await plan(bad.leadId, "badalt-alt", { template: "wordmark-grow", status: "generated", noLook: true });
  await db.updateTable("nonopener_replan").set({ status: "ready", main_id: badMain, alt_id: badAlt }).where("id", "=", badRow.id).execute();
  const dBad = await decideNonOpenerReplan(badRow.id, true, "őr");
  const badAfter = await rowOf(bad.leadId);
  const badProspects = await db.selectFrom("prospect").select("id").where("lead_id", "=", bad.leadId).execute();
  check("④ a 2. terv nem köthető → nincs félkész új link, a sor újra döntésre vár, az okkal", !dBad.ok && badProspects.length === 1 && badAfter?.status === "ready" && !badAfter.prospect_id && /2\. terv/.test(badAfter.note ?? ""), JSON.stringify({ dBad, n: badProspects.length, st: badAfter?.status }));

  // the page's list
  const view = await listNonOpenerReplans();
  const vGo = view.find((v) => v.id === go.id);
  check("④ a lap listája: régi és új terv a soron", vGo?.oldPlans[0]?.id === unapproved.artifactId && vGo?.newPlans.map((p) => p.id).join() === [go.mainId, go.altId].join(), JSON.stringify(vGo));
} finally {
  if (savedHu) await setHu(savedHu);
  for (const f of files) rmSync(f, { force: true });
  for (const l of leads) {
    await db.deleteFrom("nonopener_replan").where("lead_id", "=", l).execute();
    await db.deleteFrom("outreach_dispatch").where("lead_id", "=", l).execute();
    await db.deleteFrom("nonopener_followup").where("lead_id", "=", l).execute();
    const ps = (await db.selectFrom("prospect").select("id").where("lead_id", "=", l).execute()).map((p) => p.id);
    if (ps.length) await db.deleteFrom("prospect_variant").where("prospect_id", "in", ps).execute();
    await db.deleteFrom("prospect").where("lead_id", "=", l).execute();
    await db.deleteFrom("mock_artifact").where("lead_id", "=", l).execute();
    await db.deleteFrom("lead").where("id", "=", l).execute();
  }
  if (runId) await db.deleteFrom("scrape_run").where("id", "=", runId).execute();
  if (defId) await db.deleteFrom("scraper_definition").where("id", "=", defId).execute();
}
await db.destroy();

if (failures) {
  console.error(`\n⛔ nonopener-replan-check: ${failures} állítás piros: ${failed.join(" | ")}`);
  process.exit(1);
}
console.log("\n✅ nonopener-replan-check: minden állítás zöld.");
