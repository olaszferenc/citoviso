// THE SENT PLANS BY TODAY'S CHAIN (owner 2026-12-05, Villa Elisabeth: „ez is nagyon gagyi de a lead nagyon érdeklődő.
// javítsuk ki a régi hibákat tartalmazó fos kinézetet!”).
//
// A plan on a link that already went out (the lead's mailbox holds it) was made by the chain of its day: the old town picker
// (one Wikipedia lookup — a museum entrance with its lettering opened Villa Elisabeth's page), no opening bar, the old rooms.
// The send gates moved on; the sent link never did. This step re-renders every sent plan through TODAY's chain, on the SAME
// link (same mock_artifact, same file): the current town picker and its judged set, the opening bar, the moving hero, the
// rooms rule, the page-text rules — then the machine render gate judges it. The lead, the link and the letter do not change,
// and NOTHING is sent: the dispatch row and the prospect are never touched (no status, no note, no new letter).
//
// A RULE, NOT A HAND FIX (CLAUDE.md §2c) — the ladder, per plan:
//   ① today's re-render (mockRefresh.refreshMock, sentPlan) → the render gate; a plan on a RETIRED template (ADR-0423/0568)
//      is made again by today's generator on an allowed template with its own curated words, in the same place (same file,
//      same artifact — rebuildInAllowedTemplate);
//   ② failed: the pictures the gate named leave the page (own photos, town gallery; a failed town hero gives way to the town's
//      next judged picture that may open a page), a page-text finding gets the text rule's inputs → re-render → gate;
//   ③ still failed on the OPENING PICTURE: the hero fallback — the base hero of the lead's landscape unit (the curated library,
//      region-matched: engine/stock.baseHeroPool) opens the page → re-render → gate.
//   A plan that does not pass after ③ keeps its ③ version (never the old page with the faulty picture) and goes on the
//   coordinator's list (inputs.sentRefresh.verdict = 'fail' + the reasons; listSentRefreshFails).
//
// ORDER (owner 12-05, via the coordinator: „főleg itt a visszatérőknél”): the RETURNING leads first — who opened the plan more
// than once after the letter (SENT_RETURNING_SQL), the ones who came back in the last days (SENT_RECENT_VISITS_SQL) before the
// rest; then the interest measure (SENT_INTEREST_SQL — a reply, an order intent, page visits, clicks, mail opens); the newest
// letters first among equals.
//
// BACKUP: before the FIRST touch the plan's file (gzipped) and its inputs are kept in SENT_REFRESH_BACKUP_DIR; never
// overwritten by a later run, so the pre-refresh version can always be put back (restoreSentPlan).
import { existsSync, mkdirSync, statSync } from "node:fs";
import { readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { sql } from "kysely";
import type { Browser } from "playwright-core";
import { db } from "../db/client.js";
import type { Photo } from "../engine/recipe.js";
import { sizelessPhotoKey } from "../engine/samePicture.js";
import { countryOfLead } from "../country.js";
import { townHeroRefusal } from "../media/townCurated.js";
import { townName } from "../media/townPhotoSet.js";
import { cachedRenderGate, PAGE_TEXT_RULE, pageRecipientOf, renderGateFor, stockOkFor, type RenderGateResult } from "../outreach/mockRenderGate.js";
import { copyHashOf, recordReview, reviewOf, reviewStateOf } from "../outreach/mockVerdictGate.js";
import { OWNER_ALLOWED_TEMPLATES } from "../engine/templates.js";
import { baseHeroPool } from "../engine/stock.js";
import { curatedFieldsOf, generatePlan } from "./chainSupply.js";
import { refreshMock, type RefreshRow } from "./mockRefresh.js";
import { loadLead } from "./persist.js";
import { townPhotosForMock } from "./townHero.js";

/** The rule set a sent plan was refreshed by; a plan with an older (or no) stamp is due. Bump when today's chain changes. */
export const SENT_REFRESH_STAMP = "2026-12-05-sent1";
/** A plan whose render crashed is tried again on the next run, at most this many times. */
export const SENT_REFRESH_MAX_TRIES = 3;
/** How many times the named pictures leave the page before the hero fallback (chainSupply: GATE_RETRY_PHOTO_MAX + 1). */
export const SENT_PICTURE_ROUNDS = 3;
/** Where the pre-refresh version of each plan is kept (relative to the cwd the servers use). */
export const SENT_REFRESH_BACKUP_DIR = "sites/_sent-refresh-backup";

const LIBRARY_LANDSCAPE_RE = /landscape-[a-z]+\/landscape-[a-z]+-[0-9a-f]+\.jpe?g/;
/** The gate's words for a page that opens on no picture at all (mockRenderGate: „nincs nyitókép”, the grey band). */
const NO_OPENING_RE = /nincs nyitókép|szürke sáv/;

/**
 * A prospect whose link went out (alias `pr`): a channel carried it, it was not replaced by a correction letter's new link
 * (archived), the address did not unsubscribe, and it did not become a customer (the tenant site is its page now).
 */
const SENT_PROSPECT_SQL = sql<boolean>`((pr.email_sent_at is not null or pr.sms_sent_at is not null or pr.mms_sent_at is not null or pr.sent_at is not null)
  and pr.archived_at is null and pr.unsubscribed_at is null and pr.status <> 'converted')`;

/**
 * THE LEAD'S INTEREST in its sent link (alias `pr`), from the events the system already records — the bigger, the earlier its
 * plans are refreshed: a reply to our letter 1000, an order intent 500, an engaged prospect 50, every human page visit 20
 * (at most 20 counted), every page event — scroll, click, plan switch — 2 (at most 50), every real mail open 1 (at most 10).
 */
export const SENT_INTEREST_SQL = sql<number>`(
  (case when exists (select 1 from outreach_reply r where r.lead_id = pr.lead_id and r.context = 'outreach') then 1000 else 0 end)
  + (case pr.status when 'order_intent' then 500 when 'engaged' then 50 else 0 end)
  + 20 * least(20, (select count(*) from mock_view v where v.prospect_id = pr.id and coalesce(v.device, '') <> 'bot'))
  + 2 * least(50, (select count(*) from mock_event e join mock_view v on v.id = e.mock_view_id where v.prospect_id = pr.id and coalesce(v.device, '') <> 'bot'))
  + least(10, (select count(*) from email_open o where o.prospect_id = pr.id and o.kind = 'open' and not o.own))
)::int`;

/** Human page visits of the sent link (alias `pr`). */
const SENT_VISITS_SQL = sql<number>`(select count(*) from mock_view v where v.prospect_id = pr.id and coalesce(v.device, '') <> 'bot')`;
/** The days a visit counts as „lately” for the order. */
export const SENT_RECENT_DAYS = 7;
/** 1 = the lead came back: two or more human visits of its sent link (alias `pr`). */
export const SENT_RETURNING_SQL = sql<number>`(case when ${SENT_VISITS_SQL} >= 2 then 1 else 0 end)::int`;
/** Human visits of the sent link in the last SENT_RECENT_DAYS days (alias `pr`). */
export const SENT_RECENT_VISITS_SQL = sql<number>`(select count(*) from mock_view v where v.prospect_id = pr.id and coalesce(v.device, '') <> 'bot'
  and v.started_at > now() - make_interval(days => ${SENT_RECENT_DAYS}))::int`;

export interface SentPlanRow extends RefreshRow {
  readonly prospectId: string;
  readonly interest: number;
  readonly returning: number;
  readonly recent: number;
  readonly country: string | null;
}

/**
 * Every plan on a sent link (plan 1 = the prospect's own mock, then its alternatives — planSet.listProspectPlans' set), ONCE,
 * most interested lead first. `due`: only the plans not yet refreshed by SENT_REFRESH_STAMP (and not out of tries).
 * `leadIds`: these leads' plans only (a run the coordinator puts first).
 */
export async function sentPlans(opts: { readonly due?: boolean; readonly leadIds?: readonly string[]; readonly limit?: number } = {}): Promise<SentPlanRow[]> {
  const leadFilter = opts.leadIds?.length ? sql`and pr.lead_id in (${sql.join(opts.leadIds.map((l) => sql`${l}::uuid`))})` : sql``;
  const dueFilter = opts.due
    ? sql`and coalesce(a.inputs->'sentRefresh'->>'stamp', '') < ${SENT_REFRESH_STAMP}
        and coalesce((a.inputs->'sentRefresh'->>'tries')::int, 0) < ${SENT_REFRESH_MAX_TRIES}`
    : sql``;
  const rows = await sql<SentPlanRow & { sent: Date | null }>`
    with plans as (
      select pr.id as pid, pr.mock_artifact_id as aid, ${SENT_INTEREST_SQL} as interest,
        ${SENT_RETURNING_SQL} as ret, ${SENT_RECENT_VISITS_SQL} as recent,
        coalesce(pr.email_sent_at, pr.sms_sent_at, pr.mms_sent_at, pr.sent_at) as sent
      from prospect pr where ${SENT_PROSPECT_SQL} and pr.mock_artifact_id is not null ${leadFilter}
      union all
      select pr.id, v.mock_artifact_id, ${SENT_INTEREST_SQL}, ${SENT_RETURNING_SQL}, ${SENT_RECENT_VISITS_SQL},
        coalesce(pr.email_sent_at, pr.sms_sent_at, pr.mms_sent_at, pr.sent_at)
      from prospect pr join prospect_variant v on v.prospect_id = pr.id where ${SENT_PROSPECT_SQL} ${leadFilter}
    ), best as (
      select distinct on (aid) aid, pid, interest, ret, recent, sent from plans
      order by aid, ret desc, recent desc, interest desc, sent desc nulls last
    )
    select a.id, a.lead_id, a.path, a.inputs, a.generated_at, b.pid as "prospectId", b.interest, b.ret as "returning", b.recent, b.sent,
      a.inputs->'siteData'->'place'->>'country' as country
    from best b join mock_artifact a on a.id = b.aid
    where a.path is not null ${dueFilter}
    order by b.ret desc, b.recent desc, b.interest desc, b.sent desc nulls last, a.id
    ${opts.limit ? sql`limit ${opts.limit}` : sql``}`.execute(db);
  return rows.rows.map(({ sent: _s, ...r }) => ({ ...r, interest: Number(r.interest), returning: Number(r.returning), recent: Number(r.recent) }));
}

/** The plan's backup files (the pre-refresh version). */
function backupPaths(id: string): { html: string; inputs: string } {
  const dir = path.resolve(process.cwd(), SENT_REFRESH_BACKUP_DIR);
  return { html: path.join(dir, `${id}.html.gz`), inputs: path.join(dir, `${id}.inputs.json`) };
}

/** Keeps the plan's current file and inputs — only the first time (a later run never overwrites the original). */
export async function backupSentPlan(row: RefreshRow): Promise<void> {
  const b = backupPaths(row.id);
  mkdirSync(path.dirname(b.html), { recursive: true });
  if (!existsSync(b.inputs)) {
    if (row.path && existsSync(path.resolve(process.cwd(), row.path))) await writeFile(b.html, gzipSync(await readFile(path.resolve(process.cwd(), row.path))));
    await writeFile(b.inputs, JSON.stringify(row.inputs ?? null), "utf8");
  }
}

/** Puts the pre-refresh version back (file + inputs). False when there is no backup of the plan. */
export async function restoreSentPlan(id: string): Promise<boolean> {
  const b = backupPaths(id);
  if (!existsSync(b.inputs)) return false;
  const a = await db.selectFrom("mock_artifact").select("path").where("id", "=", id).executeTakeFirst();
  if (!a?.path) return false;
  if (existsSync(b.html)) await writeFile(path.resolve(process.cwd(), a.path), gunzipSync(await readFile(b.html)));
  const inputs = JSON.parse(await readFile(b.inputs, "utf8")) as Record<string, unknown> | null;
  // the restored file's mtime as the database knows it (the old verdict / approval no longer match it — judged again when asked)
  const fileMtime = Math.floor(statSync(path.resolve(process.cwd(), a.path)).mtimeMs / 1000);
  await db.updateTable("mock_artifact").set({ inputs: JSON.stringify({ ...(inputs ?? {}), fileMtime }) } as never).where("id", "=", id).execute();
  return true;
}

/** The finding is about the page's OPENING picture (chainSupply.retryFailedPlan's test, the hero key given). */
export function heroFindingOf(gate: Pick<RenderGateResult, "findings">, heroUrl: string | null | undefined): boolean {
  const key = heroUrl ? sizelessPhotoKey(heroUrl) : null;
  return gate.findings.some(
    (f) =>
      f.code === "contrast" ||
      (typeof f.url === "string" && (LIBRARY_LANDSCAPE_RE.test(f.url) || (key != null && sizelessPhotoKey(f.url) === key))) ||
      /nyitókép|nyitóképernyő|szürke sáv/.test(f.detail),
  );
}

type Pic = { url: string };
type SdLike = { photos?: Photo[]; townPhoto?: Pic & Record<string, unknown>; townGallery?: Pic[]; contact?: { email?: string }; ownHeroBelowBar?: boolean; heroAccentTone?: "dark" | "light"; heroVeil?: boolean };

/** The page's opening picture as stored: the town's when it carries one, else the first own photo. */
function storedHeroOf(sd: SdLike | undefined): string | null {
  return sd?.townPhoto?.url ?? sd?.photos?.[0]?.url ?? null;
}

/**
 * The inputs for the ladder's next re-render without the previous rung's verdict: a re-render can finish within the same
 * second as the last one (the cached depth map — blind sample 12-05, Tisza-Tavirózsa), and the gate's cache keys a verdict
 * by the file's mtime in whole seconds, so the old fail would answer for the new file.
 */
function withoutVerdict(inputs: unknown): Record<string, unknown> {
  const { renderGate: _g, ...rest } = (inputs ?? {}) as Record<string, unknown>;
  return rest;
}

async function planRow(id: string): Promise<RefreshRow | undefined> {
  return db.selectFrom("mock_artifact").select(["id", "lead_id", "path", "inputs", "generated_at"]).where("id", "=", id).executeTakeFirst();
}

/**
 * ② The failed plan's inputs without the pictures the gate named: own photos and town gallery filtered; a failed town hero
 * gives way to the town's next judged picture that may open a page (townCurated.townHeroRefusal), else it leaves. A page-text
 * finding gets the text rule (the letter's address in the contact block, chainSupply.retryFailedPlan). Null = nothing to change.
 */
async function withoutFailedPictures(row: RefreshRow, gate: RenderGateResult): Promise<Record<string, unknown> | null> {
  const inputs = structuredClone(withoutVerdict(row.inputs)) as Record<string, unknown> & { siteData?: SdLike };
  const sd = inputs.siteData;
  if (!sd) return null;
  let changed = false;
  const drop = new Set(gate.findings.map((f) => f.url).filter((u): u is string => typeof u === "string" && /^https?:/i.test(u)).map((u) => sizelessPhotoKey(u)));
  const keep = (p: Pic) => !drop.has(sizelessPhotoKey(p.url));
  if (drop.size) {
    const own = (sd.photos ?? []).filter(keep);
    if (own.length !== (sd.photos ?? []).length) (sd.photos = own), (changed = true);
    if (sd.townGallery) {
      const g = sd.townGallery.filter(keep);
      if (g.length !== sd.townGallery.length) (sd.townGallery = g), (changed = true);
    }
    if (sd.townPhoto && !keep(sd.townPhoto)) {
      changed = true;
      const lead = (await loadLead(String(row.lead_id)).catch(() => null))?.lead;
      const town = lead
        ? await townPhotosForMock({ leadId: String(row.lead_id), city: lead.city, country: await countryOfLead(String(row.lead_id)).catch(() => null), lat: lead.lat, lon: lead.lon, email: lead.email, ownPhotos: [] }).catch(() => null)
        : null;
      const city = townName(lead?.city ?? "");
      const next = [...(town?.hero ? [town.hero] : []), ...(town?.gallery ?? [])].find((p) => keep(p) && !townHeroRefusal(p as never, city));
      if (next) sd.townPhoto = next as unknown as SdLike["townPhoto"];
      else delete sd.townPhoto;
    }
  }
  // THE FAINT TITLE LINE (QA-3 12-06, mockRenderGate.heroLineFix): the accent in white / the dark ink, else the stronger
  // veil — each once, in the same render as the picture changes (as chainSupply.retryFailedPlan)
  const tone = gate.findings.map((f) => f.fix).find((x) => x === "hero-accent-dark" || x === "hero-accent-light");
  if (tone && !sd.heroAccentTone) (sd.heroAccentTone = tone === "hero-accent-dark" ? "dark" : "light"), (changed = true);
  if (gate.findings.some((f) => f.fix === "hero-veil") && !sd.heroVeil) (sd.heroVeil = true), (changed = true);
  if (gate.findings.some((f) => f.code === "text") && inputs.pageTextRule !== PAGE_TEXT_RULE) {
    inputs.pageTextRule = PAGE_TEXT_RULE;
    const recipient = await pageRecipientOf(String(row.lead_id)).catch(() => null);
    if (recipient && !sd.contact?.email) sd.contact = { ...(sd.contact ?? {}), email: recipient };
    changed = true;
  }
  return changed ? inputs : null;
}

/** The order an allowed template is taken in for a retired plan (the link's other plans' templates are skipped). */
const REBUILD_ORDER = ["parallax", "gate-opening", "wordmark-grow"] as const;

/**
 * A plan on a retired template, made again by today's generator on an allowed template with its OWN curated words (no
 * copy-writer call — chainSupply.generatePlan), then moved into the old plan's place: the new file is written over the old
 * file (same path, same link) and the old artifact takes the new inputs; the temporary artifact is removed. The link's other
 * plans keep their templates (the new one avoids them). Returns the reason when it cannot be done, else null.
 */
async function rebuildInAllowedTemplate(row: RefreshRow): Promise<string | null> {
  const fields = curatedFieldsOf(row.inputs);
  if (!fields) return "kivezetett sablon, és a tervnek nincs kurátori szövege az újraépítéshez";
  if (!row.path) return "a tervnek nincs fájlja";
  const siblings = await sql<{ t: string | null }>`select a.inputs->'recipe'->>'template' as t from mock_artifact a where a.id <> ${row.id}::uuid and a.id in (
      select pr.mock_artifact_id from prospect pr where pr.mock_artifact_id = ${row.id}::uuid or pr.id in (select v.prospect_id from prospect_variant v where v.mock_artifact_id = ${row.id}::uuid)
      union select v.mock_artifact_id from prospect_variant v where v.prospect_id in (
        select pr.id from prospect pr where pr.mock_artifact_id = ${row.id}::uuid union select v2.prospect_id from prospect_variant v2 where v2.mock_artifact_id = ${row.id}::uuid))`.execute(db);
  const avoid = new Set(siblings.rows.map((r) => r.t).filter((t): t is string => !!t));
  const pick = REBUILD_ORDER.find((t) => !avoid.has(t)) ?? REBUILD_ORDER[0];
  const made = await generatePlan(String(row.lead_id), pick, fields, avoid);
  const fresh = await db.selectFrom("mock_artifact").select(["path", "inputs"]).where("id", "=", made.id).executeTakeFirst();
  if (!fresh?.path) return "az újraépített terv nem készült el";
  const from = path.resolve(process.cwd(), fresh.path);
  const to = path.resolve(process.cwd(), row.path);
  await writeFile(to, await readFile(from));
  const fileMtime = Math.floor(statSync(to).mtimeMs / 1000);
  const old = (row.inputs ?? {}) as Record<string, unknown>;
  const { renderGate: _g, ...inputs } = (fresh.inputs ?? {}) as Record<string, unknown>;
  await db
    .updateTable("mock_artifact")
    .set({ inputs: JSON.stringify({ ...inputs, fileMtime, ...(old.sentRefresh ? { sentRefresh: old.sentRefresh } : {}), rebuiltFrom: { template: old.recipe && (old.recipe as { template?: string }).template, at: new Date().toISOString() } }) } as never)
    .where("id", "=", row.id)
    .execute();
  // THE OLD WORDS' REVIEW (coordinator 12-06, Gilice): Vera's PASS moves to the rebuilt plan ONLY when the words hash the
  // same (the review is bound to the words, copyHashOf — the chainSupply.carryApproval rule); otherwise the rebuilt plan is
  // "pending" and the reviewer step (sentPlansAwaitingReview → scripts/sent-plan-review.mts) asks for a verdict by itself.
  const oldHash = copyHashOf(old);
  if (reviewStateOf(old) === "pass" && oldHash && oldHash === copyHashOf(fresh.inputs)) {
    const r = reviewOf(old);
    await recordReview(String(row.id), { verdict: "pass", by: r?.by ?? "Kiküldött terv frissítése", ref: r?.ref ?? `mock ${String(row.id).slice(0, 8)}`, note: "átvéve a régi sablonú tervről: bájtra azonos szöveg (kiküldött terv frissítése)" });
  }
  // the temporary artifact leaves (a reference to it would keep it as rejected instead)
  await db.deleteFrom("mock_artifact").where("id", "=", made.id).execute().catch(() => db.updateTable("mock_artifact").set({ status: "rejected" }).where("id", "=", made.id).execute());
  await unlink(from).catch(() => undefined);
  return null;
}

export interface SentRefreshOutcome {
  readonly id: string;
  /** pass = today's gate passed · fail = no rung passed (the coordinator's list) · render = the render crashed (tried again). */
  readonly verdict: "pass" | "fail" | "render";
  /** The rungs walked: refresh (or template — a retired plan built anew), pictures, town-hero-out, base, base-undone. */
  readonly steps: readonly string[];
  readonly reasons: readonly string[];
}

async function stamp(id: string, patch: Record<string, unknown>): Promise<void> {
  await db
    .updateTable("mock_artifact")
    .set({ inputs: sql`coalesce(inputs, '{}'::jsonb) || jsonb_build_object('sentRefresh', ${JSON.stringify(patch)}::jsonb)` as never })
    .where("id", "=", id)
    .execute();
}

/**
 * One sent plan through the ladder (①–③ above). Writes the plan's file and inputs only — never the dispatch row, the
 * prospect or a letter. The outcome is stored on the plan (inputs.sentRefresh: stamp, verdict, steps, reasons, tries).
 */
export async function refreshSentPlan(row: SentPlanRow | RefreshRow, opts: { readonly browser?: Browser } = {}): Promise<SentRefreshOutcome> {
  try {
    return await ladder(row, opts);
  } catch (e) {
    // a crash counts as a try (SENT_REFRESH_MAX_TRIES): the plan is not walked again forever
    const tries = Number(((row.inputs ?? {}) as { sentRefresh?: { tries?: number } }).sentRefresh?.tries ?? 0) + 1;
    const reason = `hiba: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300);
    await stamp(String(row.id), { stamp: "", verdict: "render", steps: [], reasons: [reason], tries, at: new Date().toISOString() }).catch(() => undefined);
    return { id: String(row.id), verdict: "render", steps: [], reasons: [reason] };
  }
}

async function ladder(row: SentPlanRow | RefreshRow, opts: { readonly browser?: Browser }): Promise<SentRefreshOutcome> {
  const id = String(row.id);
  const tries = Number(((row.inputs ?? {}) as { sentRefresh?: { tries?: number } }).sentRefresh?.tries ?? 0) + 1;
  await backupSentPlan(row);
  const steps: string[] = [];
  const gateOf = () => renderGateFor(id, opts.browser ? { browser: opts.browser } : {});
  const done = async (verdict: SentRefreshOutcome["verdict"], gate: RenderGateResult | null): Promise<SentRefreshOutcome> => {
    const reasons = gate && gate.verdict === "fail" ? gate.findings.slice(0, 5).map((f) => f.detail) : [];
    await stamp(id, { stamp: verdict === "render" ? "" : SENT_REFRESH_STAMP, verdict, steps, reasons, tries, at: new Date().toISOString() });
    return { id, verdict, steps, reasons };
  };
  // ① today's chain — a plan on a RETIRED template (ADR-0423/0568: horizontal, fullbleed …) is built anew on an allowed one
  const template = ((row.inputs ?? {}) as { recipe?: { template?: string } }).recipe?.template ?? "";
  if (!OWNER_ALLOWED_TEMPLATES.has(template)) {
    const why = await rebuildInAllowedTemplate(row);
    if (why) {
      steps.push("template");
      return done("fail", { version: 0, mtime: 0, at: new Date().toISOString(), verdict: "fail", slots: 0, findings: [{ code: "render", detail: why }] });
    }
    steps.push("template");
  } else {
    await refreshMock(row, { sentPlan: true });
    steps.push("refresh");
  }
  let gate = await gateOf();
  if (gate.verdict === "pass") return done("pass", gate);
  if (gate.findings.some((f) => f.code === "render")) return done("render", gate);
  // ② the named pictures out (and the page-text rule)
  let cur = await planRow(id);
  if (!cur) return done("fail", gate);
  // up to SENT_PICTURE_ROUNDS rounds: each re-allotment can bring a picture forward that the gate names next (blind sample
  // 12-05, Vigadó: a bathroom and a dining table surfaced after the first round)
  for (let round = 0; round < SENT_PICTURE_ROUNDS; round++) {
    const next = await withoutFailedPictures(cur, gate);
    if (!next) break;
    await refreshMock({ ...cur, inputs: next }, { sentPlan: true });
    steps.push("pictures");
    gate = await gateOf();
    if (gate.verdict === "pass") return done("pass", gate);
    if (gate.findings.some((f) => f.code === "render")) return done("render", gate);
    cur = (await planRow(id)) ?? cur;
    // the opening picture failed: the next rung answers it (the fallback) when the unit has a library picture; without one
    // the rounds go on (the town's next judged picture, blind sample 12-05, Levi — Szarvas: a water tower, then another tower)
    const sdr = ((cur.inputs ?? {}) as { siteData?: SdLike }).siteData;
    if (heroFindingOf(gate, storedHeroOf(sdr)) && sdr && baseHeroPool(sdr as never).length > 0) break;
  }
  // A FAILED TOWN HERO NEVER STAYS (brief §3: „a régi akkor se maradjon a hibás képpel”): no library picture to take its
  // place and the rounds ran out → the town picture leaves the opening (the own photos open, or the typographic hero).
  {
    const sdr = ((cur.inputs ?? {}) as { siteData?: SdLike }).siteData;
    const townHero = sdr?.townPhoto?.url;
    if (townHero && gate.verdict === "fail" && heroFindingOf(gate, townHero) && baseHeroPool(sdr as never).length === 0) {
      const next = (await withoutFailedPictures(cur, gate)) ?? withoutVerdict(cur.inputs);
      const sdn = (next as { siteData?: SdLike }).siteData;
      if (sdn?.townPhoto) delete sdn.townPhoto;
      await refreshMock({ ...cur, inputs: next }, { sentPlan: true });
      steps.push("town-hero-out");
      gate = await gateOf();
      if (gate.verdict === "pass") return done("pass", gate);
      if (gate.findings.some((f) => f.code === "render")) return done("render", gate);
      cur = (await planRow(id)) ?? cur;
    }
  }
  // ③ the opening picture still fails → the base hero of the lead's landscape unit (curated library)
  const sd = ((cur.inputs ?? {}) as { siteData?: SdLike }).siteData;
  const libraryOpens = (sd?.photos?.length ?? 0) === 0 || sd?.ownHeroBelowBar === true;
  const alreadyBase = libraryOpens && !sd?.townPhoto;
  // …only when the lead's landscape unit HAS a library picture: without one the fallback opens on nothing (blind sample 12-05,
  // Alsóerdő: a fine own villa photo gave way to an empty opening — worse than the page it replaced)
  const unitPictures = sd ? baseHeroPool(sd as never).length : 0;
  if (heroFindingOf(gate, storedHeroOf(sd)) && !alreadyBase && unitPictures > 0) {
    // the rung before it is kept: a fallback that still opens on no picture is put back
    const before = { html: cur.path ? await readFile(path.resolve(process.cwd(), cur.path)) : null, inputs: cur.inputs, gate };
    // the pictures the gate named stay out of the fallback too
    const base = (await withoutFailedPictures(cur, gate)) ?? withoutVerdict(cur.inputs);
    await refreshMock({ ...cur, inputs: base }, { sentPlan: true, heroFallback: "base" });
    steps.push("base");
    gate = await gateOf();
    if (gate.verdict === "pass") return done("pass", gate);
    if (gate.findings.some((f) => f.code === "render")) return done("render", gate);
    // the base hero opens: gallery pictures the gate still names leave once more
    if (!NO_OPENING_RE.test(gate.findings.map((f) => f.detail).join(" "))) {
      const after = await planRow(id);
      const next = after ? await withoutFailedPictures(after, gate) : null;
      if (after && next) {
        await refreshMock({ ...after, inputs: next }, { sentPlan: true, heroFallback: "base" });
        steps.push("pictures");
        gate = await gateOf();
        if (gate.verdict === "pass") return done("pass", gate);
        if (gate.findings.some((f) => f.code === "render")) return done("render", gate);
      }
    }
    if (NO_OPENING_RE.test(gate.findings.map((f) => f.detail).join(" ")) && before.html && cur.path) {
      const abs = path.resolve(process.cwd(), cur.path);
      await writeFile(abs, before.html);
      const fileMtime = Math.floor(statSync(abs).mtimeMs / 1000);
      await db.updateTable("mock_artifact").set({ inputs: JSON.stringify({ ...((before.inputs ?? {}) as Record<string, unknown>), fileMtime }) } as never).where("id", "=", id).execute();
      steps.push("base-undone");
      gate = before.gate;
    }
  }
  return done("fail", gate);
}

/** The coordinator's list: the sent plans today's gate did not pass after the whole ladder, most interested lead first. */
export async function listSentRefreshFails(): Promise<{ id: string; leadId: string; name: string | null; country: string | null; interest: number; reasons: string[] }[]> {
  const rows = await sentPlans();
  return rows
    .filter((r) => ((r.inputs ?? {}) as { sentRefresh?: { verdict?: string; stamp?: string } }).sentRefresh?.verdict === "fail")
    .map((r) => {
      const inp = (r.inputs ?? {}) as { sentRefresh?: { reasons?: string[] }; siteData?: { name?: string } };
      return { id: String(r.id), leadId: String(r.lead_id), name: inp.siteData?.name ?? null, country: r.country, interest: r.interest, reasons: inp.sentRefresh?.reasons ?? [] };
    });
}

/**
 * THE SENT PLAN IS FRESH (for the behaviour message's call-back, cite84a26a8 — coordinator 12-05: a message may call the lead
 * back only to a plan that passes today's gate): refreshed by today's SENT_REFRESH_STAMP with a pass, and its file is the one
 * the pass was given to (inputs.renderGate.mtime = the file's mtime, cachedRenderGate). Alias `a` = mock_artifact.
 */
export const SENT_PLAN_FRESH_SQL = sql<boolean>`(coalesce(a.inputs->'sentRefresh'->>'stamp', '') >= ${SENT_REFRESH_STAMP}
  and a.inputs->'sentRefresh'->>'verdict' = 'pass' and a.inputs->'renderGate'->>'verdict' = 'pass')`;

/** The same test on one plan, the file's current verdict included (a pass on an older file is no pass). */
export async function sentPlanFresh(artifactId: string): Promise<boolean> {
  const a = await db.selectFrom("mock_artifact").select(["path", "inputs"]).where("id", "=", artifactId).executeTakeFirst();
  const sr = ((a?.inputs ?? {}) as { sentRefresh?: { stamp?: string; verdict?: string } }).sentRefresh;
  if (!a?.path || !sr || (sr.stamp ?? "") < SENT_REFRESH_STAMP || sr.verdict !== "pass") return false;
  const abs = path.resolve(process.cwd(), a.path);
  if (!existsSync(abs)) return false;
  const v = cachedRenderGate(a.inputs, Math.floor(statSync(abs).mtimeMs / 1000), await stockOkFor(artifactId), a.path);
  return v?.verdict === "pass";
}

/** Every plan of the prospect's link is fresh (sentPlanFresh) — the link the behaviour message may call back to. */
export async function sentLinkFresh(prospectId: string): Promise<boolean> {
  const p = await db.selectFrom("prospect").select("mock_artifact_id").where("id", "=", prospectId).executeTakeFirst();
  if (!p?.mock_artifact_id) return false;
  const alts = await db.selectFrom("prospect_variant").select("mock_artifact_id").where("prospect_id", "=", prospectId).execute();
  for (const id of [p.mock_artifact_id, ...alts.map((x) => x.mock_artifact_id)]) if (!(await sentPlanFresh(String(id)))) return false;
  return true;
}

export interface SentReviewPair {
  readonly leadId: string;
  readonly prospectId: string;
  readonly main: string;
  /** The link's second plan; the main plan again when the link carries one plan only. */
  readonly alt: string;
  readonly name: string;
}

/**
 * THE REFRESHED PLANS WAITING FOR A VERDICT (coordinator 12-06, Gilice — a behaviour message held by „AI-őr nem fut →
 * Vera-ítélet kell a küldéshez”): every sent link with a plan refreshed by today's chain (SENT_PLAN_FRESH_SQL) whose CURRENT
 * words carry no review (reviewStateOf "pending": new or changed curator words — a plan rebuilt in an allowed template). One
 * row per link, as the single-pass reviewer judges it: the link's main plan + its second plan. The reviewer step outside the
 * repo (the chain's frissito-atnezo.sh) lists these, judges the pair, and records a MEHET with scripts/sent-plan-review.mts.
 * The sends that waited for it (the behaviour message, any later letter) go on by themselves: they re-check every tick.
 */
export async function sentPlansAwaitingReview(): Promise<SentReviewPair[]> {
  const rows = await sql<{ pid: string; lead_id: string; main: string; name: string | null }>`
    select pr.id as pid, pr.lead_id, pr.mock_artifact_id as main, l.name
      from prospect pr join lead l on l.id = pr.lead_id
     where ${SENT_PROSPECT_SQL} and pr.mock_artifact_id is not null
       and exists (select 1 from mock_artifact a
                    where (a.id = pr.mock_artifact_id or a.id in (select v.mock_artifact_id from prospect_variant v where v.prospect_id = pr.id))
                      and ${SENT_PLAN_FRESH_SQL} and a.inputs ? 'reviewVerdict')`.execute(db);
  const out: SentReviewPair[] = [];
  for (const r of rows.rows) {
    const plans = await linkPlans(r.pid);
    if (!plans.length) continue;
    // a pair with a plan not refreshed yet waits for the refresh (the reviewer must read the page the lead will see)
    if (plans.some((p) => !sentRefreshPassed(p.inputs))) continue;
    if (!plans.some((p) => reviewStateOf(p.inputs) === "pending")) continue;
    // the second plan of the pair: the first alternative whose words wait, else the first alternative (a link of one plan: itself)
    const alt = plans.slice(1).find((p) => reviewStateOf(p.inputs) === "pending") ?? plans[1] ?? plans[0]!;
    out.push({ leadId: String(r.lead_id), prospectId: String(r.pid), main: String(plans[0]!.id), alt: String(alt.id), name: r.name ?? "" });
  }
  return out;
}

function sentRefreshPassed(inputs: unknown): boolean {
  const sr = ((inputs ?? {}) as { sentRefresh?: { stamp?: string; verdict?: string } }).sentRefresh;
  return !!sr && (sr.stamp ?? "") >= SENT_REFRESH_STAMP && sr.verdict === "pass";
}

/** The plans on a prospect's link: its own mock first, then its alternatives (the first one — the reviewer reads two). */
async function linkPlans(prospectId: string): Promise<{ id: string; inputs: unknown }[]> {
  const p = await db.selectFrom("prospect").select("mock_artifact_id").where("id", "=", prospectId).executeTakeFirst();
  if (!p?.mock_artifact_id) return [];
  const alts = await db.selectFrom("prospect_variant").select("mock_artifact_id").where("prospect_id", "=", prospectId).orderBy("mock_artifact_id").execute();
  const ids = [String(p.mock_artifact_id), ...alts.map((a) => String(a.mock_artifact_id))].filter((v, i, a) => a.indexOf(v) === i);
  const arts = await db.selectFrom("mock_artifact").select(["id", "inputs"]).where("id", "in", ids).execute();
  return ids.map((id) => arts.find((a) => String(a.id) === id)).filter((a): a is { id: string; inputs: unknown } => !!a).map((a) => ({ id: String(a.id), inputs: a.inputs }));
}

/**
 * Record the reviewer's MEHET on a sent link's pair (scripts/sent-plan-review.mts): the Vera PASS goes on every plan of the
 * pair whose current words wait for a verdict — and NOTHING else (no re-render, no dispatch row, no letter: the lead was
 * contacted). Refuses a pair that is not the main + second plan of a sent link listed by sentPlansAwaitingReview.
 */
export async function recordSentPlanReview(leadId: string, main: string, alt: string, reason: string, by: string): Promise<string | null> {
  const pair = (await sentPlansAwaitingReview()).find((p) => p.leadId === leadId && p.main === main && p.alt === alt);
  if (!pair) return "nem egy ítéletre váró kiküldött link terv-párja";
  const plans = await linkPlans(pair.prospectId);
  const ref = `kikuldott-frissites/${leadId.slice(0, 8)}`;
  for (const p of plans.filter((x) => x.id === main || x.id === alt)) {
    if (reviewStateOf(p.inputs) !== "pending") continue;
    await recordReview(p.id, { verdict: "pass", by, ref, note: `MEHET (egylépéses, kiküldött terv frissítése): ${reason}`.slice(0, 400) });
  }
  return null;
}
