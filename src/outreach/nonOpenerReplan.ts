// THE NON-OPENER RE-PLAN (owner 2026-12-08, via the production coordinator: „nem lehet benne régi mock típus. sem olyan amit
// nem hagytam jóvá. Ha van kell jóváhagyom”; 12-08 evening: „igen, építsd meg az újratervezést, az új leadek után”).
//
// The non-opener letter (nonOpenerFollowup.ts) links only a plan the OWNER approved, never a retired template
// (nonOpenerPlanBlocks). A non-opener whose plan is not such gets two NEW plans by today's generator, onto the owner's page;
// the letter goes only after his „Mehet”. A RULE, not hand steps (CLAUDE.md §2c), the correction letter's pattern
// (fixLetter.ts, ADR-0508):
//   ① select   — an eligible non-opener (listNonOpenerCandidates: not excluded, its address its own) that the contact
//                gates let through (nonOpenerContactSkip) and whose live plan the plan gate holds → one `nonopener_replan`
//                row per lead (UNIQUE lead_id: once per lead, ever). Only as many as the owner's page can take: the rows
//                waiting for his decision stay under twice the countries' daily non-opener cap.
//   ② prepare  — both plans by the current engine from the lead's own curated words (generatePlan, no writer call, $0):
//                the Parallax main plan + a second allowed template, both through the machine render gate. Nothing is
//                linked yet — the lead's live link stays the one it holds. A plan that cannot be made → held with the
//                reason, retried once a day (a town's pictures arrive with the chain).
//   ③ decide   — „Mehet” stamps his yes on both files (ownerApproval), then a new prospect (own link) carries the two
//                plans and becomes the lead's live link; „Nem” → rejected: that lead gets no non-opener letter, ever.
//   ④ send     — the non-opener tick as ever: the live prospect's main plan now passes nonOpenerPlanBlocks, and every
//                send-time check (reply, open, unsubscribe, window, cap) is taken again there.
// AFTER THE NEW LEADS (owner): its own timer (citoviso-nonopener-replan) with a lower CPU weight than the chain's supply,
// and it makes nothing while the gate has new-lead work queued or the box is hot; on the page it is its own tab.
import { sql } from "kysely";
import { cpus } from "node:os";
import { db } from "../db/client.js";
import { carryApproval, curatedFieldsOf, generatePlan } from "../generator/chainSupply.js";
import { OWNER_ALLOWED_TEMPLATES } from "../engine/templates.js";
import { allCountriesSync } from "../country.js";
import { renderGateFor, renderGateReason } from "./mockRenderGate.js";
import { listNonOpenerCandidates, nonOpenerContactSkip, nonOpenerDailyCapOf, nonOpenerPlanBlocks } from "./nonOpenerFollowup.js";

/** Most automatic tries of one re-plan in a row (each try = both plans made anew); then held, retried daily. */
export const REPLAN_TRIES = 2;
/** Above this CPU busy share (%) the step makes nothing this firing (the chain's own threshold, chain-supply.mts). */
export const REPLAN_CPU_MAX = 70;
/**
 * Leads selected at once when none waits for its plans. The candidate list reads every mailed lead (production 12-09: 202 s
 * for 3269 leads) and the contact gate takes seconds a lead, so one walk fills a batch for the next firings to make.
 */
export const REPLAN_SELECT_BATCH = 20;
/** How long past its deadline a selection walk that has found nobody yet may go on (inside the unit's TimeoutStartSec=600). */
export const REPLAN_SELECT_GRACE_MS = 120_000;

function templateOf(inputs: unknown): string | null {
  return ((inputs as { recipe?: { template?: unknown } } | null)?.recipe?.template as string | undefined) ?? null;
}

/**
 * How many re-plans may wait for the owner at once: twice what the countries' non-opener letters may send in a day (a
 * day's decisions ahead, never a page of hundreds), at least 10. Pure on the caps given.
 */
export function replanWaitingRoom(caps: readonly number[]): number {
  return Math.max(10, 2 * caps.reduce((a, b) => a + Math.max(0, b), 0));
}

/** ① Select up to `limit` non-openers whose plan the letter may not link (the candidate order: no-site first, oldest touch). */
export async function selectNonOpenerReplans(
  limit: number,
  opts: { readonly onlyLeads?: readonly string[]; /** epoch ms: the walk stops here (the firing's budget) */ readonly deadline?: number } = {},
): Promise<{ selected: number; looked: number }> {
  if (limit <= 0) return { selected: 0, looked: 0 };
  const taken = new Set((await db.selectFrom("nonopener_replan").select("lead_id").execute()).map((r) => r.lead_id));
  const list = (await listNonOpenerCandidates({ onlyLeads: opts.onlyLeads })).filter((c) => !c.excluded && !taken.has(c.leadId) && c.prospectId);
  let selected = 0;
  let looked = 0;
  for (const c of list) {
    // past the deadline the walk ends once it has one lead (a slow list must not leave every firing empty-handed), and
    // REPLAN_SELECT_GRACE_MS after it in any case
    if (selected >= limit) break;
    if (opts.deadline !== undefined && Date.now() > opts.deadline && (selected > 0 || Date.now() > opts.deadline + REPLAN_SELECT_GRACE_MS)) break;
    looked++;
    // a lead the contact gates hold would get no letter whatever its plan — no plan is made for it
    if (await nonOpenerContactSkip(c)) continue;
    const why = await nonOpenerPlanBlocks(c.artifactId);
    if (!why) continue; // its plan may go as it is — the tick sends it
    const r = await db
      .insertInto("nonopener_replan")
      .values({ lead_id: c.leadId, old_prospect_id: c.prospectId!, reason: why.slice(0, 500) })
      .onConflict((oc) => oc.column("lead_id").doNothing())
      .returning("id")
      .executeTakeFirst();
    if (r) selected++;
  }
  return { selected, looked };
}

async function hold(id: string, note: string, tries: number): Promise<void> {
  await db.updateTable("nonopener_replan").set({ status: "held", note: note.slice(0, 500), tries, updated_at: sql`now()` }).where("id", "=", id).execute();
}

/** The live plans of a prospect: its main plan and its first second plan. */
async function plansOf(prospectId: string): Promise<{ mainId: string | null; altId: string | null }> {
  const p = await db.selectFrom("prospect").select("mock_artifact_id").where("id", "=", prospectId).executeTakeFirst();
  const v = await db.selectFrom("prospect_variant").select("mock_artifact_id").where("prospect_id", "=", prospectId).orderBy("position").executeTakeFirst();
  return { mainId: p?.mock_artifact_id ?? null, altId: v?.mock_artifact_id ?? null };
}

/** Was the old plan held only for the owner's yes (the plan gate's reason), and do its plans pass today's checks? */
export function heldOnlyForOwnerYes(reason: string): boolean {
  return /tulaj által jóváhagyott/i.test(reason) && !/régi típusú|kivezetett|retired/i.test(reason);
}

async function oldPlanMayGoAsIs(reason: string, oldIds: readonly string[]): Promise<boolean> {
  if (!heldOnlyForOwnerYes(reason) || !oldIds.length) return false;
  const { artifactBlocks } = await import("./trialCampaign.js");
  for (const a of oldIds) {
    if (await artifactBlocks(a, { ownerApproved: true })) return false;
    if ((await renderGateFor(a)).verdict === "fail") return false;
  }
  return true;
}

/** ② Both plans by today's generator for one selected re-plan. Idempotent on the row's status (only `selected` rows). */
export async function prepareNonOpenerReplan(id: string): Promise<{ ok: boolean; note: string }> {
  const f = await db.selectFrom("nonopener_replan").selectAll().where("id", "=", id).executeTakeFirst();
  if (!f || f.status !== "selected") return { ok: false, note: "nem vár előkészítésre" };
  const tries = f.tries + 1;
  const old = await plansOf(f.old_prospect_id);
  const oldIds = [old.mainId, old.altId].filter((x): x is string => Boolean(x));
  const arts = oldIds.length ? await db.selectFrom("mock_artifact").select(["id", "inputs"]).where("id", "in", oldIds).execute() : [];
  const oldMain = arts.find((a) => a.id === old.mainId);
  const oldAlt = arts.find((a) => a.id === old.altId);
  // the lead's NEWEST curated words (a writer may have re-written them since), else the old plans' own
  const newest = await db
    .selectFrom("mock_artifact")
    .select("inputs")
    .where("lead_id", "=", f.lead_id)
    .where("status", "<>", "rejected")
    .where(sql<boolean>`inputs ? 'copyManual'`)
    .orderBy("generated_at", "desc")
    .executeTakeFirst();
  // Owner 2026-12-10 („miért kellett átdolgozni… sokkal gagyibb lett”): an old plan held ONLY for the owner's missing yes
  // (not a retired template, no own finding) that passes today's render gate goes to him as it is — no new plans are made.
  if (old.mainId && (await oldPlanMayGoAsIs(f.reason, oldIds))) {
    await db
      .updateTable("nonopener_replan")
      .set({ status: "ready", main_id: null, alt_id: null, tries, note: "a régi terv a mai kapukon átment — új terv nem készült", updated_at: sql`now()` })
      .where("id", "=", f.id)
      .where("status", "=", "selected")
      .execute();
    return { ok: true, note: "a régi terv mehet a tulaj elé" };
  }
  const fields = curatedFieldsOf(newest?.inputs) ?? curatedFieldsOf(oldMain?.inputs) ?? curatedFieldsOf(oldAlt?.inputs);
  if (!fields) {
    await hold(f.id, "a terven nincs kurátori szöveg (copyManual) — írót kér, nem gépi lépés", tries);
    return { ok: false, note: "nincs kurátori szöveg" };
  }
  const made: string[] = [];
  const reject = async (why: string) => {
    const { curateArtifact } = await import("../console/data.js");
    for (const a of made) await curateArtifact(a, "reject", `nem-nyitó újratervezés: ${why}`.slice(0, 300), "Nem-nyitó újratervezés");
  };
  try {
    const main = await generatePlan(f.lead_id, "parallax", fields, new Set());
    made.push(main.id);
    const oldAltT = templateOf(oldAlt?.inputs);
    const order = [oldAltT, parseInt(f.lead_id.slice(0, 2), 16) % 2 ? "gate-opening" : "wordmark-grow", "wordmark-grow", "gate-opening"];
    const altT = order.find((t): t is string => Boolean(t) && t !== main.template && OWNER_ALLOWED_TEMPLATES.has(t!)) ?? "wordmark-grow";
    const alt = await generatePlan(f.lead_id, altT, fields, new Set([main.template]));
    made.push(alt.id);
    if (alt.template === main.template) {
      await reject("egyforma sablon");
      await hold(f.id, `mindkét terv ${main.template} lett (nincs saját kép, és a település képtárában nincs jó nyitókép) — második terv nem készülhet`, tries);
      return { ok: false, note: "egyforma sablon" };
    }
    for (const a of [main.id, alt.id]) {
      const g = await renderGateFor(a);
      if (g.verdict === "fail") {
        await reject(`render-kapu: ${renderGateReason(g)}`);
        if (tries < REPLAN_TRIES) {
          await db.updateTable("nonopener_replan").set({ tries, note: `render-kapu (${tries}. próba): ${renderGateReason(g)}`.slice(0, 500), updated_at: sql`now()` }).where("id", "=", f.id).execute();
        } else await hold(f.id, `render-kapu: ${renderGateReason(g)}`, tries);
        return { ok: false, note: `render-kapu: ${renderGateReason(g)}` };
      }
    }
    // a byte-equal text keeps its Vera PASS (the chain's rule); the owner's yes is what the letter needs (③)
    if (oldMain) await carryApproval(oldMain.id, main.id);
    if (oldAlt) await carryApproval(oldAlt.id, alt.id);
    // the MAIN plan passes the curator step (the plan gate reads its status; a sent plan is never superseded — §I)
    const { curateArtifact } = await import("../console/data.js");
    await curateArtifact(main.id, "approve", "nem-nyitó újratervezés: a mai generátor, a render-kapun átment", "Nem-nyitó újratervezés");
    await db
      .updateTable("nonopener_replan")
      .set({ status: "ready", main_id: main.id, alt_id: alt.id, tries, note: `${main.template} + ${alt.template}`, updated_at: sql`now()` })
      .where("id", "=", f.id)
      .where("status", "=", "selected")
      .execute();
    return { ok: true, note: `${main.template} + ${alt.template}` };
  } catch (e) {
    await reject((e as Error).message);
    await hold(f.id, `az előkészítés hibára futott — ${(e as Error).message}`, tries);
    return { ok: false, note: (e as Error).message };
  }
}

/** The box's CPU busy share over one second (all cores). */
async function cpuBusyPct(): Promise<number> {
  const snap = () => cpus().reduce((a, c) => { const t = c.times; return { idle: a.idle + t.idle, all: a.all + t.user + t.nice + t.sys + t.idle + t.irq }; }, { idle: 0, all: 0 });
  const a = snap();
  await new Promise((r) => setTimeout(r, 1000));
  const b = snap();
  const all = b.all - a.all;
  return all > 0 ? Math.round((100 * (all - (b.idle - a.idle))) / all) : 0;
}

export interface ReplanStepResult {
  readonly selected: number;
  readonly prepared: number;
  readonly failed: number;
  readonly waiting: number;
  readonly yielded?: string;
}

/**
 * ①+② The timer's step. AFTER THE NEW LEADS: nothing is made while the gate has queued work (the new leads' plans), the box
 * is hot or short of memory; then one lead at a time while the budget lasts, while the owner's page has room. `budgetMs` is
 * the last moment a new lead may START (one lead's two plans take ~2–4 minutes under load — the caller keeps that reserve).
 */
export async function nonOpenerReplanStep(budgetMs: number, deps: { readonly force?: boolean } = {}): Promise<ReplanStepResult> {
  const started = Date.now();
  // a held re-plan tries again once a day (a town's pictures arrive with the chain; a newer curated text at once)
  await sql`
    update nonopener_replan f set status = 'selected', tries = 0, note = 'újrapróba: ' || coalesce(f.note, ''), updated_at = now()
     where f.status = 'held'
       and (f.updated_at < now() - interval '1 day'
            or exists (select 1 from mock_artifact a
                        where a.lead_id = f.lead_id and a.status <> 'rejected' and a.inputs ? 'copyManual'
                          and a.generated_at > f.updated_at))`.execute(db);
  const waitingOf = async () =>
    Number((await sql<{ n: number }>`select count(*)::int as n from nonopener_replan where status in ('ready', 'selected')`.execute(db)).rows[0]?.n ?? 0);
  const room = replanWaitingRoom(allCountriesSync().map((c) => nonOpenerDailyCapOf(c.iso2)));
  if (!deps.force) {
    const { gateWorkBacklog, memoryHasRoom, REGEN_MAX_GATE_BACKLOG } = await import("../generator/mockRefresh.js");
    const backlog = await gateWorkBacklog();
    // A busy chain never drains its gate to zero (live 12-09 17:30–17:50: 1, 2, 6 waiting → the replan never ran).
    // New leads still go first: yield only past the regen threshold; Nice 19, CPUWeight 5 and the CPU brake do the rest.
    if (backlog > REGEN_MAX_GATE_BACKLOG) return { selected: 0, prepared: 0, failed: 0, waiting: await waitingOf(), yielded: `a kapunak ${backlog} új munkája vár — az új leadek előbb` };
    if (!memoryHasRoom()) return { selected: 0, prepared: 0, failed: 0, waiting: await waitingOf(), yielded: "kevés a szabad memória" };
    const busy = await cpuBusyPct();
    if (busy >= REPLAN_CPU_MAX) return { selected: 0, prepared: 0, failed: 0, waiting: await waitingOf(), yielded: `CPU ${busy}%` };
  }
  let selected = 0;
  let prepared = 0;
  let failed = 0;
  for (;;) {
    if (Date.now() - started > budgetMs) break;
    let row = await db.selectFrom("nonopener_replan").select("id").where("status", "=", "selected").orderBy("created_at").executeTakeFirst();
    if (!row) {
      const free = room - (await waitingOf());
      if (free <= 0) break;
      selected += (await selectNonOpenerReplans(Math.min(free, REPLAN_SELECT_BATCH), { deadline: started + budgetMs })).selected;
      row = await db.selectFrom("nonopener_replan").select("id").where("status", "=", "selected").orderBy("created_at").executeTakeFirst();
      // the walk may have used the firing: the selected rows wait for the next one
      if (!row || Date.now() - started > budgetMs) break;
    }
    const o = await prepareNonOpenerReplan(row.id);
    if (o.ok) prepared++;
    else failed++;
    console.log(`  ${o.ok ? "✉️" : "⚠️"} nem-nyitó újratervezés ${row.id.slice(0, 8)}: ${o.note}`); // i18n-exempt: operator log
  }
  return { selected, prepared, failed, waiting: await waitingOf() };
}

// ── ③ the owner's decision ─────────────────────────────────────────────────────────────────────────────────────────

/**
 * „Mehet” on a READY re-plan: his yes on both plan files as they are now (ownerApproval), then a new prospect (own token,
 * own link, the address the cold letter reached) carries the two plans — the lead's live link from here, the one the
 * non-opener letter sends. „Nem” → rejected: the lead gets no non-opener letter (listNonOpenerCandidates: replan_rejected).
 */
export async function decideNonOpenerReplan(id: string, choice: boolean | "old", by: string): Promise<{ ok: boolean; message: string }> {
  const f = await db.selectFrom("nonopener_replan").select(["status", "lead_id", "old_prospect_id", "main_id", "alt_id", "reason"]).where("id", "=", id).executeTakeFirst();
  if (!f || f.status !== "ready") return { ok: false, message: "ez az újratervezés már nem vár döntésre" };
  if (choice === "old") return decideOldPlan(id, f, by);
  const go = choice;
  if (go && (!f.main_id || !f.alt_id)) return { ok: false, message: "hiányzik egy terv" };
  // claim the decision first: a second click (or a second operator) finds the row decided and makes no second link
  const claimed = await db
    .updateTable("nonopener_replan")
    .set({ status: go ? "approved" : "rejected", note: null, decided_by: by, decided_at: sql`now()`, updated_at: sql`now()` })
    .where("id", "=", id)
    .where("status", "=", "ready")
    .executeTakeFirst();
  if (!claimed.numUpdatedRows) return { ok: false, message: "közben más döntött" };
  if (!go) return { ok: true, message: "nem megy ki" };
  const undo = async (message: string, prospectId?: string): Promise<{ ok: false; message: string }> => {
    // a half-made link must never become the lead's live link (the newest prospect is the live one): it goes, unsent
    if (prospectId) {
      await db.deleteFrom("prospect_variant").where("prospect_id", "=", prospectId).execute();
      await db.deleteFrom("prospect").where("id", "=", prospectId).where("sent_at", "is", null).where("email_sent_at", "is", null).execute();
    }
    await db
      .updateTable("nonopener_replan")
      .set({ status: "ready", prospect_id: null, decided_by: null, decided_at: null, note: message.slice(0, 500), updated_at: sql`now()` })
      .where("id", "=", id)
      .execute();
    return { ok: false, message };
  };
  try {
    const { recordOwnerApproval } = await import("./mockQaReview.js");
    for (const a of [f.main_id!, f.alt_id!]) {
      if (!(await recordOwnerApproval(a, by))) return undo("a terv fájlja hiányzik — nem hagyható jóvá");
    }
    const { createProspect, setProspectVariants } = await import("../console/data.js");
    const op = await db.selectFrom("prospect").select(["contact_email", "segment"]).where("id", "=", f.old_prospect_id).executeTakeFirst();
    const pr = await createProspect({
      leadId: f.lead_id,
      artifactId: f.main_id!,
      ...(op?.contact_email ? { contactEmail: op.contact_email } : {}),
      ...(op?.segment ? { segment: op.segment } : {}),
    });
    if (!pr) return undo("az új link nem jött létre");
    const v = await setProspectVariants(pr.id, [f.alt_id!]);
    if (!v.ok) return undo(`a 2. terv nem köthető a linkre: ${v.reason}`, pr.id);
    await db.updateTable("nonopener_replan").set({ prospect_id: pr.id, updated_at: sql`now()` }).where("id", "=", id).execute();
    return { ok: true, message: "mehet" };
  } catch (e) {
    return undo(`a jóváhagyás hibára futott — ${(e as Error).message}`);
  }
}

/**
 * „A régi mehet” (owner 2026-12-10): his yes on the OLD plans as they are; the old link (the lead's live prospect) carries
 * the non-opener letter, no new prospect. Not for a retired template (that one the letter may never link).
 */
async function decideOldPlan(
  id: string,
  f: { readonly old_prospect_id: string; readonly reason: string },
  by: string,
): Promise<{ ok: boolean; message: string }> {
  if (!heldOnlyForOwnerYes(f.reason)) return { ok: false, message: "a régi terv nem mehet (kivezetett sablon vagy saját lelet)" };
  const old = await plansOf(f.old_prospect_id);
  const ids = [old.mainId, old.altId].filter((x): x is string => Boolean(x));
  if (!ids.length) return { ok: false, message: "a régi tervnek nincs fájlja" };
  const claimed = await db
    .updateTable("nonopener_replan")
    .set({ status: "approved", note: "a régi terv mehet", prospect_id: f.old_prospect_id, decided_by: by, decided_at: sql`now()`, updated_at: sql`now()` })
    .where("id", "=", id)
    .where("status", "=", "ready")
    .executeTakeFirst();
  if (!claimed.numUpdatedRows) return { ok: false, message: "közben más döntött" };
  const { recordOwnerApproval } = await import("./mockQaReview.js");
  for (const a of ids) {
    if (!(await recordOwnerApproval(a, by))) {
      await db
        .updateTable("nonopener_replan")
        .set({ status: "ready", prospect_id: null, decided_by: null, decided_at: null, note: "a régi terv fájlja hiányzik — nem hagyható jóvá", updated_at: sql`now()` })
        .where("id", "=", id)
        .execute();
      return { ok: false, message: "a régi terv fájlja hiányzik — nem hagyható jóvá" };
    }
  }
  return { ok: true, message: "a régi mehet" };
}

// ── the page ───────────────────────────────────────────────────────────────────────────────────────────────────────

export interface NonOpenerReplanView {
  readonly id: string;
  readonly leadId: string;
  readonly name: string;
  readonly city: string;
  readonly email: string | null;
  readonly sentAt: Date | null;
  readonly reason: string;
  readonly status: "selected" | "ready" | "held" | "approved" | "rejected";
  /** The non-opener letter went out (nonopener_followup). */
  readonly letterSentAt: Date | null;
  readonly note: string | null;
  readonly oldPlans: readonly { readonly id: string; readonly template: string | null }[];
  readonly newPlans: readonly { readonly id: string; readonly template: string | null }[];
}

/** The tab's list: the ones waiting for the owner first. */
export async function listNonOpenerReplans(): Promise<NonOpenerReplanView[]> {
  const rows = await db
    .selectFrom("nonopener_replan as f")
    .innerJoin("lead as l", "l.id", "f.lead_id")
    .innerJoin("prospect as p", "p.id", "f.old_prospect_id")
    .leftJoin("nonopener_followup as n", (j) => j.onRef("n.lead_id", "=", "f.lead_id").on("n.status", "=", "sent"))
    .select([
      "f.id as id",
      "f.lead_id as leadId",
      "l.name as name",
      sql<string>`coalesce(l.raw->>'city', '')`.as("city"),
      "p.contact_email as email",
      sql<Date | null>`(select max(q.email_sent_at) from prospect q where q.lead_id = f.lead_id)`.as("sentAt"),
      "f.reason as reason",
      "f.status as status",
      "n.sent_at as letterSentAt",
      "f.note as note",
      "f.old_prospect_id as oldProspectId",
      "f.main_id as mainId",
      "f.alt_id as altId",
    ])
    .orderBy(sql`case f.status when 'ready' then 0 when 'approved' then 1 when 'held' then 2 when 'selected' then 3 else 4 end`)
    .orderBy("f.created_at")
    .execute();
  const olds = new Map<string, { mainId: string | null; altId: string | null }>();
  for (const r of rows) olds.set(r.id, await plansOf(r.oldProspectId));
  const allIds = [
    ...new Set(
      [...rows.flatMap((r) => [r.mainId, r.altId]), ...[...olds.values()].flatMap((o) => [o.mainId, o.altId])].filter((x): x is string => Boolean(x)),
    ),
  ];
  const tpl = new Map((allIds.length ? await db.selectFrom("mock_artifact").select(["id", "inputs"]).where("id", "in", allIds).execute() : []).map((a) => [a.id, templateOf(a.inputs)]));
  const plans = (xs: (string | null)[]) => xs.filter((x): x is string => Boolean(x)).map((x) => ({ id: x, template: tpl.get(x) ?? null }));
  return rows.map((r) => {
    const o = olds.get(r.id)!;
    return {
      id: r.id,
      leadId: r.leadId,
      name: r.name,
      city: r.city,
      email: r.email,
      sentAt: r.sentAt,
      reason: r.reason,
      status: r.status,
      letterSentAt: r.letterSentAt,
      note: r.note,
      oldPlans: plans([o.mainId, o.altId]),
      newPlans: plans([r.mainId, r.altId]),
    };
  });
}

export interface NonOpenerReplanCounts {
  readonly ready: number;
  readonly total: number;
}

export async function nonOpenerReplanCounts(): Promise<NonOpenerReplanCounts> {
  const r = await sql<{ ready: number; total: number }>`
    select count(*) filter (where status = 'ready')::int as ready, count(*)::int as total from nonopener_replan`.execute(db);
  return r.rows[0] ?? { ready: 0, total: 0 };
}
