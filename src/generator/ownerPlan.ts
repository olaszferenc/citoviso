// A NEW PLAN FROM WHAT THE LEAD ITSELF TOLD US (brief 2026-12-01; owner in the Villamandala answer:
// „Szívesen küldünk Önnek új tervet, amelyben már mind az 5 apartman szerepel. Ezt elkészíthetjük
// mintaképekkel, de ha apartmanonként elküldi a saját képeit, azokkal készítjük el”).
//
// Two facts a lead can give us in its reply, both stored per lead (migration 0171):
//   - its UNIT COUNT (replies/ownerUnits.ts reads it from the reply text, any language) — the plan then
//     shows that many cards („1. apartman” … „5. apartman”), sample pictures where it sent none;
//   - its OWN PHOTOS (the reply's image attachments; the collector posts them) — provenance „owner”,
//     a photo the lead marked for a unit („Apartman 3.jpg”, a mail „3. apartman”) goes on that card,
//     the rest open the page and fill the gallery and the remaining cards.
// The lead's SENT plan (the one its link opens — and its pair) is re-rendered in place, so the link the
// lead already has shows the new plan; the console and Poe's ticket carry that link. Nothing is sent:
// the answer goes out only with the owner's approval (the reply flow).
//
// The re-render runs on the dispatcher's „maintain” clock (scripts/outreach-dispatch.mts), never inside
// the collector's request: a plan is changed_at > rendered_at until it is done; a failure is retried
// up to OWNER_PLAN_MAX_TRIES times and stays visible on the console (render_error).

import path from "node:path";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { sql } from "kysely";
import sharp from "sharp";
import { config } from "../config.js";
import { db } from "../db/client.js";
import type { Photo, SiteData } from "../engine/recipe.js";
import { isStockBytes } from "../engine/stock.js";
import { getAssetStore } from "../tenant/assetStore.js";
import { normalizeUpload } from "../tenant/photoUpload.js";
import { MAX_OWNER_UNITS, ownerUnitsOf, type OwnerUnitKind } from "../replies/ownerUnits.js";
import { ownerSeasonOf } from "../replies/ownerSeason.js";
import { refreshMock } from "./mockRefresh.js";
import { ownLetterImageWhy } from "../replies/ownLetterImage.js";

/** A plan whose re-render failed this many times waits for a person (the console shows the error). */
export const OWNER_PLAN_MAX_TRIES = 5;
/** Smaller than this on its long edge = a signature logo or an icon, not a photo of the place. */
export const OWNER_PHOTO_MIN_EDGE = 500;
/** One photo's bytes at most (decoded) — a phone photo is 2–8 MB. */
export const OWNER_PHOTO_MAX_BYTES = 15_000_000;
/** At most this many photos per lead are kept (a whole gallery, never a mailbox dump). */
export const OWNER_PHOTO_MAX_PER_LEAD = 60;

/** The mock-side shape (SiteData.ownerUnits): the count, the kind, and the lead's photo per card (index = unit − 1). */
export interface OwnerUnitsSite {
  readonly count: number;
  readonly kind: OwnerUnitKind;
  readonly photos?: readonly (Photo | null)[];
}

/** What the console and Poe's ticket say about a lead's owner plan. */
export interface OwnerPlanStatus {
  readonly units: number | null;
  readonly kind: OwnerUnitKind | null;
  readonly evidence: string | null;
  readonly photos: number;
  readonly state: "waiting" | "ready" | "failed";
  readonly renderedAt: Date | null;
  readonly error: string | null;
  /** The link the lead already has (its sent plan), null when it has none yet. */
  readonly link: string | null;
}

/**
 * The reply's unit count → the lead's owner plan (only an outreach reply: the lead speaking of its own
 * place). Idempotent: the same count again changes nothing; a different count marks the plan due.
 */
export async function noteOwnerUnits(leadId: string, replyId: string, body: string): Promise<boolean> {
  const u = ownerUnitsOf(body);
  if (!u) return false;
  const cur = await db.selectFrom("lead_owner_plan").select(["unit_count", "unit_kind"]).where("lead_id", "=", leadId).executeTakeFirst();
  if (cur && cur.unit_count === u.count && cur.unit_kind === u.kind) return false;
  await db
    .insertInto("lead_owner_plan")
    .values({ lead_id: leadId, unit_count: u.count, unit_kind: u.kind, evidence: u.evidence.slice(0, 300), reply_id: replyId })
    .onConflict((oc) =>
      oc.column("lead_id").doUpdateSet({ unit_count: u.count, unit_kind: u.kind, evidence: u.evidence.slice(0, 300), reply_id: replyId, changed_at: sql`now()`, rendered_at: null, render_error: null, render_tries: 0 }),
    )
    .execute();
  return true;
}

/**
 * 0186 (owner 12-08, Leander): the reply's opening season → the lead's owner plan. Idempotent like the unit count:
 * the same season again changes nothing; a new one marks the plan due.
 */
export async function noteOwnerSeason(leadId: string, replyId: string, body: string): Promise<boolean> {
  const s = ownerSeasonOf(body);
  if (!s) return false;
  const cur = await db.selectFrom("lead_owner_plan").select(["open_from", "open_until"]).where("lead_id", "=", leadId).executeTakeFirst();
  if (cur && cur.open_from === s.from && cur.open_until === s.until) return false;
  const vals = { open_from: s.from, open_until: s.until, season_evidence: s.evidence };
  await db
    .insertInto("lead_owner_plan")
    .values({ lead_id: leadId, reply_id: replyId, ...vals })
    .onConflict((oc) => oc.column("lead_id").doUpdateSet({ ...vals, changed_at: sql`now()`, rendered_at: null, render_error: null, render_tries: 0 }))
    .execute();
  return true;
}

/**
 * Which unit a photo belongs to, from its file name or the mail's subject / text: „Apartman 3.jpg”,
 * „apt_2.jpeg”, „szoba-4.png”, a mail titled „3. apartman képei”. null = not marked (general).
 */
export function unitNoOf(name: string | null, context: string | null): number | null {
  const unitWord = "(?:apartman|apartment|appartement|apartma|apartmán|appartamento|apartament|wohnung|ferienwohnung|apt|app|ap|szoba|room|zimmer|soba|camera|pokoj|pokój|izba|chambre|unit|egység)";
  const pick = (s: string): number | null => {
    const low = s.toLowerCase();
    const after = new RegExp(`(?:^|[^\\p{L}])${unitWord}[\\s._#-]*(?:nr\\.?|no\\.?|n°)?\\s*(\\d{1,2})(?!\\d)`, "u").exec(low);
    const before = new RegExp(`(?:^|[^\\p{L}\\d])(\\d{1,2})\\.?[\\s._-]*${unitWord}`, "u").exec(low);
    const n = Number(after?.[1] ?? before?.[1] ?? NaN);
    return Number.isInteger(n) && n >= 1 && n <= MAX_OWNER_UNITS ? n : null;
  };
  if (name) {
    const n = pick(name.replace(/\.[a-z0-9]{2,5}$/i, ""));
    if (n) return n;
  }
  if (context) {
    // The mail's own words mark ONE unit only when they name exactly one („a 3. apartman képei”).
    // every ordinal that leads to a unit word („az 1. és a 2. apartman” = two units → not one)
    const all = [...context.toLowerCase().matchAll(new RegExp(`(?:^|[^\\p{L}\\d])(\\d{1,2})\\.(?=[^\\n]{0,24}?${unitWord})`, "gu"))].map((m) => Number(m[1]));
    const uniq = [...new Set(all)].filter((n) => n >= 1 && n <= MAX_OWNER_UNITS);
    if (uniq.length === 1) return uniq[0]!;
  }
  return null;
}

/**
 * One photo the lead sent (a reply attachment): checked (an image, big enough, never one of our stock
 * illustrations), normalised (upright, metadata stripped, capped), stored as the lead's own, and the
 * plan marked due. Idempotent on the bytes. Returns what happened, for the collector's log.
 */
export async function addOwnerPhoto(a: {
  readonly replyKey: string;
  readonly name: string | null;
  readonly data: Buffer;
}): Promise<{ ok: boolean; reason?: string; unit?: number | null }> {
  const reply = await db
    .selectFrom("outreach_reply")
    .select(["id", "lead_id", "context", "subject", "body"])
    .where("source_key", "=", a.replyKey)
    .executeTakeFirst();
  if (!reply?.lead_id) return { ok: false, reason: "no such reply" };
  if (reply.context !== "outreach") return { ok: false, reason: "not an outreach reply" };
  if (a.data.length > OWNER_PHOTO_MAX_BYTES) return { ok: false, reason: "too big" };
  if (isStockBytes(a.data)) return { ok: false, reason: "our stock illustration" };
  const sha256 = createHash("sha256").update(a.data).digest("hex");
  // OUR OWN LETTER PICTURE quoted back in the reply (brief sajat-kep-visszajon 12-28): never the lead's photo.
  const ours = await ownLetterImageWhy({ leadId: reply.lead_id, name: a.name, data: a.data, sha256 });
  if (ours) return { ok: false, reason: `our own letter picture — ${ours}` };
  const dup = await db.selectFrom("lead_owner_photo").select("id").where("lead_id", "=", reply.lead_id).where("sha256", "=", sha256).executeTakeFirst();
  if (dup) return { ok: true, reason: "already stored" };
  const count = await db.selectFrom("lead_owner_photo").select((eb) => eb.fn.countAll<string>().as("n")).where("lead_id", "=", reply.lead_id).executeTakeFirstOrThrow();
  if (Number(count.n) >= OWNER_PHOTO_MAX_PER_LEAD) return { ok: false, reason: "photo limit" };
  let norm: Awaited<ReturnType<typeof normalizeUpload>>;
  try {
    norm = await normalizeUpload(a.data);
  } catch {
    return { ok: false, reason: "not an image" };
  }
  const meta = await sharp(norm.data).metadata();
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  if (Math.max(w, h) < OWNER_PHOTO_MIN_EDGE) return { ok: false, reason: "too small (logo / icon)" };
  const stored = await getAssetStore().save(reply.lead_id, norm.ext, norm.data);
  const unit = unitNoOf(a.name, [reply.subject, reply.body].filter(Boolean).join("\n"));
  await db
    .insertInto("lead_owner_photo")
    .values({ lead_id: reply.lead_id, reply_id: reply.id, unit_no: unit, file: stored.url, sha256, original_name: a.name?.slice(0, 200) ?? null, width: w, height: h })
    .onConflict((oc) => oc.columns(["lead_id", "sha256"]).doNothing())
    .execute();
  await db
    .insertInto("lead_owner_plan")
    .values({ lead_id: reply.lead_id, reply_id: reply.id })
    .onConflict((oc) => oc.column("lead_id").doUpdateSet({ changed_at: sql`now()`, rendered_at: null, render_error: null, render_tries: 0 }))
    .execute();
  return { ok: true, unit };
}

/** The absolute URL of a stored owner photo (the mock is opened on the lead's preview host, not ours). */
function absolute(url: string): string {
  const base = (config.publicBaseUrl || "").replace(/\/+$/, "");
  return /^https?:/i.test(url) ? url : `${base}${url}`;
}

/** The lead's owner plan as plan data: the unit facts and the photos (owner provenance), or null. */
export async function ownerPlanOf(leadId: string): Promise<OwnerPlanData | null> {
  const plan = await db.selectFrom("lead_owner_plan").selectAll().where("lead_id", "=", leadId).executeTakeFirst();
  if (!plan) return null;
  const rows = await db.selectFrom("lead_owner_photo").selectAll().where("lead_id", "=", leadId).orderBy("created_at").orderBy("original_name").execute();
  const photo = (r: (typeof rows)[number], alt: string): Photo => ({ url: absolute(r.file), alt, provenance: "owner" });
  const photos = rows.map((r) => photo(r, r.original_name?.replace(/\.[a-z0-9]{2,5}$/i, "") ?? ""));
  let units: OwnerUnitsSite | null = null;
  if (plan.unit_count && plan.unit_kind) {
    const n = Math.min(plan.unit_count, MAX_OWNER_UNITS);
    // Marked photos to their unit first; the unmarked ones fill the cards still without one, in order.
    const perUnit: (Photo | null)[] = Array.from({ length: n }, (_, i) => {
      const r = rows.find((x) => x.unit_no === i + 1);
      return r ? photo(r, "") : null;
    });
    const free = rows.filter((x) => x.unit_no === null || x.unit_no > n);
    let k = 0;
    for (let i = 0; i < n && k < free.length; i++) if (!perUnit[i]) perUnit[i] = photo(free[k++]!, "");
    units = { count: n, kind: plan.unit_kind, ...(perUnit.some(Boolean) ? { photos: perUnit } : {}) };
  }
  const season = plan.open_from && plan.open_until ? { from: plan.open_from, until: plan.open_until } : null;
  return { units, photos, season };
}

/** The lead's own facts as the plan takes them. */
export interface OwnerPlanData {
  readonly units: OwnerUnitsSite | null;
  readonly photos: Photo[];
  /** 0186: its opening season ('MM-DD'), null when it did not say. */
  readonly season?: { readonly from: string; readonly until: string } | null;
}

/** The lead's plans that carry its link: the sent ones (and their pair), else the newest live one. */
async function plansOf(leadId: string): Promise<{ id: string; lead_id: string; path: string | null; inputs: unknown; generated_at: unknown }[]> {
  const sent = await db
    .selectFrom("prospect")
    .select("mock_artifact_id")
    .where("lead_id", "=", leadId)
    .where("sent_at", "is not", null)
    .where("mock_artifact_id", "is not", null)
    .execute();
  const ids = [...new Set(sent.map((s) => s.mock_artifact_id!).filter(Boolean))];
  const q = db.selectFrom("mock_artifact").select(["id", "lead_id", "path", "inputs", "generated_at"]).where("lead_id", "=", leadId).where("status", "<>", "rejected");
  if (ids.length) return q.where("id", "in", ids).execute();
  return q.orderBy("generated_at", "desc").limit(1).execute();
}

/** The plan data with the lead's own facts in: the unit count + cards, its photos first (they open the page). */
export function withOwnerPlan(
  sd: SiteData,
  owner: { units: OwnerUnitsSite | null; photos: readonly Photo[]; season?: { readonly from: string; readonly until: string } | null },
): SiteData {
  const ownUrls = new Set(owner.photos.map((p) => p.url));
  // …and a lead photo an EARLIER render put in, no longer among the lead's photos (dropOwnLetterPhotos took it off,
  // brief sajat-kep-visszajon 12-28): it leaves the page, it never stays on as a „portal” photo.
  const stale = (p: Photo): boolean => p.provenance === "owner" && /\/uploads\/[0-9a-f-]{36}\//.test(p.url) && !ownUrls.has(p.url);
  const rest = (sd.photos ?? []).filter((p) => !ownUrls.has(p.url) && !stale(p));
  const { rooms: _portalRooms, ...noRooms } = sd as SiteData & { rooms?: unknown };
  const base = (owner.units ? noRooms : sd) as SiteData;
  return {
    ...base,
    photos: [...owner.photos, ...rest],
    ...(owner.units ? { ownerUnits: owner.units } : {}),
    // the season replaces the SAMPLE times of the hours module (a real fact, never mixed with sample times)
    ...(owner.season ? { hours: { ...(sd.hours ?? {}), openFrom: owner.season.from, openUntil: owner.season.until } } : {}),
  } as SiteData;
}

/** Re-render ONE lead's owner plan into its sent plan(s). Throws when nothing could be rendered. */
export async function renderOwnerPlan(leadId: string, refresh: typeof refreshMock = refreshMock): Promise<number> {
  const owner = await ownerPlanOf(leadId);
  if (!owner) return 0;
  const plans = await plansOf(leadId);
  if (!plans.length) throw new Error("a leadnek nincs terve");
  let done = 0;
  for (const p of plans) {
    const inputs = (p.inputs ?? {}) as Record<string, unknown>;
    const sd = inputs.siteData as SiteData | undefined;
    if (!sd) continue;
    const next = withOwnerPlan(sd, owner);
    // A plan left with NO picture (its only „photo” was our own letter picture, taken off — brief sajat-kep-visszajon
    // 12-28: 9 of the 34): re-rendered as the sent plan it is, so the town's judged pictures are offered to it
    // (mockRefresh: a sent plan without any picture) — never an empty opening.
    const sdn = next as SiteData & { townPhoto?: unknown; townGallery?: unknown };
    const noPicture = (next.photos?.length ?? 0) === 0 && !sdn.townPhoto && !sdn.townGallery;
    await refresh({ ...p, inputs: { ...inputs, siteData: next, ownerPlanAt: new Date().toISOString() } }, { backupDir: path.resolve(process.cwd(), "sites/_mock-refresh-backup"), ...(noPicture ? { sentPlan: true } : {}) });
    done++;
  }
  if (!done) throw new Error("a terveknek nincs mentett adata");
  return done;
}

/** How far back the backfill reads replies for a unit count (received or first collected). */
export const OWNER_UNITS_BACKFILL_DAYS = 30;

/**
 * The replies stored before this rule (or by an older server) are read for a unit count too — the
 * rule, not a person, brings an old reply's plan up to date (Villamandala 8bd9065b, 11-16, collected
 * 11-30). Only leads with no owner plan yet; a regex pass, no network.
 */
export async function backfillOwnerUnits(limit = 200): Promise<number> {
  const rows = await db
    .selectFrom("outreach_reply as r")
    .select(["r.id", "r.lead_id", "r.body"])
    .where("r.context", "=", "outreach")
    .where("r.lead_id", "is not", null)
    .where(sql<Date>`greatest(r.received_at, r.created_at)`, ">", sql<Date>`now() - make_interval(days => ${OWNER_UNITS_BACKFILL_DAYS})`)
    .where(({ not, exists, selectFrom }) => not(exists(selectFrom("lead_owner_plan as o").select("o.lead_id").whereRef("o.lead_id", "=", "r.lead_id"))))
    .orderBy("r.received_at")
    .limit(limit)
    .execute();
  let n = 0;
  for (const r of rows) {
    if (!r.lead_id) continue;
    const units = await noteOwnerUnits(r.lead_id, r.id, r.body);
    const season = await noteOwnerSeason(r.lead_id, r.id, r.body);
    if (units || season) n++;
  }
  return n;
}

/**
 * THE PICTURES WE SENT, TAKEN OFF (brief sajat-kep-visszajon, owner 12-28 „wtf”): a stored lead photo that is our own
 * letter picture (replies/ownLetterImage.ts — by name, bytes or pixels) is deleted with its file, and the lead's plan
 * is marked due, so the dispatcher re-renders it on the next candidate (removing a lead's not-own picture is a standing
 * permission). Idempotent; the rows the rule clears are counted for the log.
 */
export async function dropOwnLetterPhotos(limit = 500): Promise<{ looked: number; dropped: number; plans: number }> {
  const rows = await db.selectFrom("lead_owner_photo").select(["id", "lead_id", "file", "sha256", "original_name"]).orderBy("created_at", "desc").limit(limit).execute();
  const leads = new Set<string>();
  let dropped = 0;
  for (const r of rows) {
    const local = /^\/uploads\/([0-9a-f-]{36})\/([A-Za-z0-9._-]+)$/.exec(r.file);
    const data = local ? await readFile(path.resolve(process.cwd(), "sites", local[1]!, "uploads", local[2]!)).catch(() => null) : null;
    // the stored file is the normalised copy: the name and the original bytes' sha still prove it, the pixels too
    const why = await ownLetterImageWhy({ leadId: r.lead_id, name: r.original_name, data: data ?? Buffer.alloc(0), sha256: r.sha256 }).catch(() => null);
    if (!why) continue;
    await db.deleteFrom("lead_owner_photo").where("id", "=", r.id).execute();
    await getAssetStore().remove(r.lead_id, r.file).catch(() => {});
    leads.add(r.lead_id);
    dropped++;
  }
  if (leads.size) {
    await db
      .updateTable("lead_owner_plan")
      .set({ changed_at: sql`now()`, rendered_at: null, render_error: null, render_tries: 0 })
      .where("lead_id", "in", [...leads])
      .execute();
  }
  return { looked: rows.length, dropped, plans: leads.size };
}

/** The dispatcher's step: the due owner plans, one by one, inside the budget. */
export async function renderDueOwnerPlans(budgetMs: number, refresh: typeof refreshMock = refreshMock): Promise<{ rendered: number; failed: number }> {
  if (budgetMs <= 0) return { rendered: 0, failed: 0 };
  const due = await db
    .selectFrom("lead_owner_plan")
    .select(["lead_id", "changed_at"])
    .where("rendered_at", "is", null)
    .where("render_tries", "<", OWNER_PLAN_MAX_TRIES)
    .orderBy("changed_at")
    .limit(20)
    .execute();
  const started = Date.now();
  let rendered = 0;
  let failed = 0;
  for (const d of due) {
    if (Date.now() - started > budgetMs) break;
    try {
      await renderOwnerPlan(d.lead_id, refresh);
      // Only when nothing changed meanwhile (a photo that arrived during the render keeps it due).
      // (compared at the millisecond the JS Date carries — the column keeps microseconds)
      await db
        .updateTable("lead_owner_plan")
        .set({ rendered_at: sql`now()`, render_error: null })
        .where("lead_id", "=", d.lead_id)
        .where(sql<boolean>`date_trunc('milliseconds', changed_at) <= ${new Date(d.changed_at as unknown as Date)}`)
        .execute();
      rendered++;
    } catch (e) {
      failed++;
      const msg = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      const row = await db
        .updateTable("lead_owner_plan")
        .set({ render_error: msg, render_tries: sql`render_tries + 1` })
        .where("lead_id", "=", d.lead_id)
        .returning("render_tries")
        .executeTakeFirst();
      // The last try failed: the console says „elakadt”, and the house hears it once (the plan waits for a person).
      if (row && row.render_tries >= OWNER_PLAN_MAX_TRIES) {
        const { alertHouse } = await import("../console/houseAlert.js");
        const lead = await db.selectFrom("lead").select("name").where("id", "=", d.lead_id).executeTakeFirst();
        await alertHouse({
          tag: "owner-plan",
          subject: `Citoviso: a lead saját adataival készülő új terv elakadt — ${lead?.name ?? d.lead_id}`,
          text: `A lead (${lead?.name ?? "?"}, ${d.lead_id}) a válaszában egységszámot vagy saját képeket adott; a terve ${OWNER_PLAN_MAX_TRIES} próba után sem renderelődött újra.\n\nHiba: ${msg}\n\nA konzol válasz-panelje „elakadt”-at mutat; a válaszba addig nem kerül a link.`,
        }).catch(() => false);
      }
    }
  }
  return { rendered, failed };
}

/** The lead's link: the sent prospect's code on its preview host (ADR-0578), else its /p/ link. */
export async function leadPlanLink(leadId: string): Promise<string | null> {
  const { previewLink } = await import("../outreach/previewLabel.js");
  const lead = await db.selectFrom("lead").select(["name", "preview_label"]).where("id", "=", leadId).executeTakeFirst();
  if (!lead) return null;
  const base = (config.publicBaseUrl || "").replace(/\/+$/, "");
  const p = await db
    .selectFrom("prospect")
    .select("token")
    .where("lead_id", "=", leadId)
    .orderBy(sql`sent_at is not null`, "desc")
    .orderBy("created_at", "desc")
    .executeTakeFirst();
  if (!p || !base) return null;
  return previewLink(lead.preview_label, p.token, base) ?? `${base}/p/${p.token}`;
}

/** What the console and Poe's ticket show for a lead (null = the lead gave us nothing of its own). */
export async function ownerPlanStatus(leadId: string): Promise<OwnerPlanStatus | null> {
  const plan = await db.selectFrom("lead_owner_plan").selectAll().where("lead_id", "=", leadId).executeTakeFirst();
  if (!plan) return null;
  const n = await db.selectFrom("lead_owner_photo").select((eb) => eb.fn.countAll<string>().as("n")).where("lead_id", "=", leadId).executeTakeFirstOrThrow();
  const state: OwnerPlanStatus["state"] = plan.rendered_at ? "ready" : plan.render_tries >= OWNER_PLAN_MAX_TRIES ? "failed" : "waiting";
  return {
    units: plan.unit_count,
    kind: plan.unit_kind,
    evidence: plan.evidence,
    photos: Number(n.n),
    state,
    renderedAt: plan.rendered_at ? new Date(plan.rendered_at as unknown as Date) : null,
    error: plan.render_error,
    link: await leadPlanLink(leadId),
  };
}
