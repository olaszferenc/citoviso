// THE OWNER'S „HIBÁS” MARK (owner 2026-12-02: „Rengeteg hibázási tételt látok a jóváhagyandó kiküldéseknél … a „mehet”-
// meg „nem mehet ki” gomb mellett valami hiba … megjelölést … A rendszerben az erre dedikált javító session: átnézni és
// szabályba rögzíteni … Újra sorba teszi generálásra vagy javításra”; approved plan assets/design-refs/console/hibas-jeloles,
// variant A).
//
// The loop:
//   1. the owner marks a lead of the approval page „Hibás” — categories (FIX_CATEGORIES), where he saw it, the faulty
//      element (a photo, the e-mail address), short notes. The lead's dispatch row is held with FIX_MARK_HOLD_NOTE, so it
//      leaves the page at once (and nothing else picks the row up); the mark waits (status 'waiting').
//   2. the dedicated fixer session reads the open marks as packages (scripts/fix-marks.mts pending) and writes a GENERAL
//      rule (CLAUDE.md §2c: never a lead-specific fix, proven blind on ≥20 unseen samples) — 'rule'.
//   3. the fixer re-queues: the marked lead and every other lead the rule touches get their plans taken back and re-planned
//      by the chain exactly like replanUnfitQueue does (plans 'rejected', lead.raw.replan, the row waits with REPLAN_NOTE)
//      — 'requeued'. When the new plans pass the machine gate, the lead is back on the page with a „Javítva” badge and
//      the rule's text; the owner's next decision closes the mark ('done').
//   4. not a rule fault but an exclusion (not a lodging, a town's name, …): the row is cancelled, optionally the lead is
//      disqualified, and the outcome says where it went — 'excluded'.
// Nothing here sends anything and nothing edits a lead's data by hand.

import { sql } from "kysely";
import { db } from "../db/client.js";
import { CHAIN_WAIT_NOTES, REPLAN_NOTE } from "./mockQaReview.js";
import { secondPlanOf } from "./secondPlan.js";

/** The dispatch note of a lead the owner marked „Hibás” (off the approval page, waiting for the fixer). */
export const FIX_MARK_HOLD_NOTE = "HIBÁSNAK JELÖLVE (jóváhagyó lap) — a javító session szabályt ír, utána újratervezés";
/** How long after the mark the owner can still take it back (the page shows 8 s; the server allows some slack). */
export const FIX_MARK_UNDO_SECONDS = 120;

export type FixCategoryKey = "hero" | "photos" | "match" | "contact" | "data" | "text" | "lang" | "look" | "other";
export type FixSeenIn = "plan1" | "plan2" | "both" | "letter";
export const FIX_SEEN_IN: readonly FixSeenIn[] = ["plan1", "plan2", "both", "letter"];

export interface FixCategoryDef {
  readonly k: FixCategoryKey;
  /** Hungarian source label (the i18n key; the page wraps it in T()). */
  readonly label: string;
  /** One line under the label in the panel (Hungarian source). */
  readonly hint: string;
  /** Quick reasons the owner can click (Hungarian source; stored as is). */
  readonly tags: readonly string[];
  /** The faulty element can be clicked: the hero photo, every photo of the plan, or the e-mail address. */
  readonly items?: "hero" | "photos" | "email";
  /** A note is required (Egyéb). */
  readonly needsNote?: boolean;
}

export const FIX_CATEGORIES: readonly FixCategoryDef[] = [
  { k: "hero", label: "Rossz főkép", hint: "A terv nyitóképe. Mi a baj vele?", tags: ["felirat / tábla", "nem a szállás", "ember / arc", "homályos, sötét", "rossz kivágás"], items: "hero" },
  { k: "photos", label: "Rossz / idegen képek", hint: "Kattints a rossz képekre (nem kötelező).", tags: ["más szállásé", "nem ide való (étel, logó, térkép)", "portál-vízjel", "ismétlődik"], items: "photos" },
  { k: "match", label: "Nem ez a szállás", hint: "A lead nem azonos azzal a szállással, amiről a terv szól.", tags: ["másik szállás", "nem szállás (étterem, hivatal…)", "megszűnt", "csak településnév"] },
  { k: "contact", label: "Rossz e-mail / kontakt", hint: "Kattints a rossz címre.", tags: ["portál / hivatali cím", "másik szállásé", "elírt cím"], items: "email" },
  { k: "data", label: "Hibás név / cím / adat", hint: "Melyik adat hibás?", tags: ["név", "település", "cím", "telefon", "szolgáltatás / jellemző"] },
  { k: "text", label: "Kitalált vagy hibás szöveg", hint: "Másold ide a hibás mondatot (nem kötelező).", tags: ["kitalált tény", "túlzó állítás", "helyesírás / nyelvtan"] },
  { k: "lang", label: "Rossz nyelv / ország", hint: "", tags: ["rossz nyelv", "rossz ország / pénznem"] },
  { k: "look", label: "Megjelenés / elrendezés hibás", hint: "", tags: ["mobilon szétesik", "üres vagy félkész szakasz", "olvashatatlan szöveg", "csúnya / régimódi"] },
  { k: "other", label: "Egyéb", hint: "Írd le röviden, mi a hiba (kötelező).", tags: [], needsNote: true },
];

export function fixCategory(k: string): FixCategoryDef | undefined {
  return FIX_CATEGORIES.find((c) => c.k === k);
}

/** One marked category as stored (fix_mark.categories[]). `items`: photo URLs, or "email". */
export interface FixMarkCategory {
  readonly k: FixCategoryKey;
  readonly tags: readonly string[];
  readonly note: string;
  readonly items: readonly string[];
}

export interface FixMarkInput {
  readonly seenIn: string;
  readonly categories: readonly { readonly k: string; readonly tags: readonly string[]; readonly note: string; readonly items: readonly string[] }[];
  readonly freeText: string;
}

export type FixMarkCheck = { ok: true; seenIn: FixSeenIn; categories: FixMarkCategory[]; freeText: string } | { ok: false; error: "none" | "other" | "bad" };

/** The server's own check of a mark (the page checks the same; this one decides). */
export function checkFixMark(input: FixMarkInput): FixMarkCheck {
  const seenIn = (FIX_SEEN_IN as readonly string[]).includes(input.seenIn) ? (input.seenIn as FixSeenIn) : "plan1";
  const seen = new Set<string>();
  const cats: FixMarkCategory[] = [];
  for (const c of input.categories) {
    const def = fixCategory(c.k);
    if (!def) return { ok: false, error: "bad" };
    if (seen.has(def.k)) continue;
    seen.add(def.k);
    const tags = [...new Set(c.tags)].filter((t) => def.tags.includes(t));
    const note = c.note.replace(/\s+/g, " ").trim().slice(0, 300);
    const items = [...new Set(c.items)]
      .map((s) => s.trim())
      .filter((s) => s && s.length <= 2000)
      .slice(0, 30);
    cats.push({ k: def.k, tags, note, items });
  }
  if (!cats.length) return { ok: false, error: "none" };
  if (cats.some((c) => fixCategory(c.k)?.needsNote && !c.note)) return { ok: false, error: "other" };
  cats.sort((a, b) => FIX_CATEGORIES.findIndex((d) => d.k === a.k) - FIX_CATEGORIES.findIndex((d) => d.k === b.k));
  return { ok: true, seenIn, categories: cats, freeText: input.freeText.trim().slice(0, 2000) };
}

/** The page form → FixMarkInput (cat=<k> repeated; t.<k>=<tag>, n.<k>=<note>, i.<k>=<item> repeated; w=<seenIn>; free). */
export function fixMarkFromForm(form: URLSearchParams): FixMarkInput {
  return {
    seenIn: form.get("w") ?? "plan1",
    categories: form.getAll("cat").map((k) => ({ k, tags: form.getAll(`t.${k}`), note: form.get(`n.${k}`) ?? "", items: form.getAll(`i.${k}`) })),
    freeText: form.get("free") ?? "",
  };
}

/**
 * Records the owner's mark and takes the lead off the approval page: only a row still waiting there (held, a chain
 * note) is touched. Returns the mark's id, or null when the lead no longer waits.
 */
export async function createFixMark(leadId: string, mark: Extract<FixMarkCheck, { ok: true }>, by: string): Promise<string | null> {
  return db.transaction().execute(async (tx) => {
    const row = await tx
      .selectFrom("outreach_dispatch")
      .select(["id", "note", "artifact_id"])
      .where("lead_id", "=", leadId)
      .where("status", "=", "held")
      .where("note", "in", [...CHAIN_WAIT_NOTES])
      .forUpdate()
      .executeTakeFirst();
    if (!row) return null;
    const alt = row.artifact_id ? await secondPlanOf(leadId, row.artifact_id).catch(() => null) : null;
    await tx.updateTable("outreach_dispatch").set({ note: FIX_MARK_HOLD_NOTE }).where("id", "=", row.id).execute();
    const ins = await tx
      .insertInto("fix_mark")
      .values({
        lead_id: leadId,
        artifact_id: row.artifact_id,
        alt_artifact_id: alt?.id ?? null,
        seen_in: mark.seenIn,
        categories: JSON.stringify(mark.categories),
        free_text: mark.freeText,
        marked_by: by,
        prev_note: row.note,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    return ins.id;
  });
}

/** The owner takes a fresh mark back: the row returns to the page with its old note and the mark is gone. */
export async function undoFixMark(id: string): Promise<{ leadId: string } | null> {
  return db.transaction().execute(async (tx) => {
    const m = await tx
      .selectFrom("fix_mark")
      .select(["lead_id", "prev_note"])
      .where("id", "=", id)
      .where("status", "=", "waiting")
      .where(sql<boolean>`created_at > now() - make_interval(secs => ${FIX_MARK_UNDO_SECONDS})`)
      .forUpdate()
      .executeTakeFirst();
    if (!m) return null;
    const u = await tx
      .updateTable("outreach_dispatch")
      .set({ note: m.prev_note ?? CHAIN_WAIT_NOTES[0]! })
      .where("lead_id", "=", m.lead_id)
      .where("status", "=", "held")
      .where("note", "=", FIX_MARK_HOLD_NOTE)
      .executeTakeFirst();
    if (!Number(u.numUpdatedRows ?? 0)) return null;
    await tx.deleteFrom("fix_mark").where("id", "=", id).execute();
    return { leadId: m.lead_id };
  });
}

/** What the page shows of a mark (the „Javítás alatt” list). */
export interface FixMarkView {
  readonly id: string;
  readonly leadId: string;
  readonly name: string;
  readonly city: string;
  readonly status: "waiting" | "rule" | "requeued" | "back" | "excluded" | "done";
  readonly categories: readonly FixMarkCategory[];
  readonly seenIn: FixSeenIn;
  readonly freeText: string;
  readonly rule: string | null;
  readonly outcome: string | null;
  readonly createdAt: Date;
}

function parseCats(v: unknown): FixMarkCategory[] {
  const a = typeof v === "string" ? (JSON.parse(v) as unknown) : v;
  return Array.isArray(a) ? (a as FixMarkCategory[]).filter((c) => c && typeof c.k === "string") : [];
}

/**
 * The marks the page lists: open ones (waiting · rule · requeued), and the excluded / closed ones of the last 3 days.
 * A requeued mark whose lead is on the page again (`onPage`) shows as „újra a lapon”.
 */
export async function listFixMarks(onPage: ReadonlySet<string>): Promise<FixMarkView[]> {
  const rows = await db
    .selectFrom("fix_mark as f")
    .innerJoin("lead as l", "l.id", "f.lead_id")
    .select([
      "f.id",
      "f.lead_id",
      "l.name",
      sql<string | null>`l.raw->>'city'`.as("city"),
      "f.status",
      "f.categories",
      "f.seen_in",
      "f.free_text",
      "f.rule_text",
      "f.outcome",
      "f.created_at",
    ])
    .where((eb) =>
      eb.or([eb("f.status", "in", ["waiting", "rule", "requeued"]), sql<boolean>`(coalesce(f.closed_at, f.created_at) > now() - interval '3 days')`]),
    )
    .orderBy("f.created_at", "desc")
    .limit(60)
    .execute();
  return rows.map((r) => ({
    id: r.id,
    leadId: r.lead_id,
    name: r.name,
    city: r.city ?? "",
    status: r.status === "requeued" && onPage.has(r.lead_id) ? "back" : r.status,
    categories: parseCats(r.categories),
    seenIn: r.seen_in,
    freeText: r.free_text,
    rule: r.rule_text,
    outcome: r.outcome,
    createdAt: new Date(r.created_at as unknown as string),
  }));
}

/** The lead came back after a fix: its newest requeued mark (categories + rule) — the „Javítva” badge and band. */
export async function fixedMarksFor(leadIds: readonly string[]): Promise<Map<string, { categories: FixMarkCategory[]; rule: string | null }>> {
  const out = new Map<string, { categories: FixMarkCategory[]; rule: string | null }>();
  if (!leadIds.length) return out;
  const rows = await db
    .selectFrom("fix_mark")
    .select(["lead_id", "categories", "rule_text"])
    .where("lead_id", "in", [...leadIds])
    .where("status", "=", "requeued")
    .orderBy("requeued_at", "desc")
    .execute();
  for (const r of rows) if (!out.has(r.lead_id)) out.set(r.lead_id, { categories: parseCats(r.categories), rule: r.rule_text });
  return out;
}

/** The owner decided again on a fixed lead (Mehet / Nem mehet ki): its requeued marks are closed. */
export async function closeFixMarks(leadId: string): Promise<void> {
  await db.updateTable("fix_mark").set({ status: "done", closed_at: sql`now()` as never }).where("lead_id", "=", leadId).where("status", "=", "requeued").execute();
}

/** The photos the panel lets the owner click: the hero first (a town photo when the plan opens on one), then the plan's photos. */
export async function planPhotos(artifactId: string): Promise<{ hero: string | null; photos: string[] }> {
  const a = await db
    .selectFrom("mock_artifact")
    .select([sql<string | null>`inputs->'siteData'->'townPhoto'->>'url'`.as("town"), sql<unknown>`inputs->'siteData'->'photos'`.as("photos")])
    .where("id", "=", artifactId)
    .executeTakeFirst();
  const list = Array.isArray(a?.photos) ? (a.photos as { url?: unknown }[]).map((p) => (typeof p?.url === "string" ? p.url : "")).filter(Boolean) : [];
  const hero = a?.town || list[0] || null;
  return { hero, photos: [...new Set(list)].slice(0, 12) };
}

// ── The fixer's side (scripts/fix-marks.mts) ──

export interface FixPackage {
  readonly markId: string;
  readonly status: string;
  readonly markedAt: string;
  readonly markedBy: string;
  readonly seenIn: FixSeenIn;
  readonly categories: readonly (FixMarkCategory & { readonly label: string })[];
  readonly freeText: string;
  readonly rule: string | null;
  readonly lead: { readonly id: string; readonly name: string; readonly city: string; readonly country: string; readonly email: string; readonly qualification: string; readonly website: string };
  readonly plans: readonly { readonly id: string; readonly path: string | null; readonly template: string | null; readonly link: string }[];
}

/** The open marks as packages for the fixer (lead + plans + categories), oldest first. */
export async function fixPackages(statuses: readonly string[] = ["waiting", "rule"]): Promise<FixPackage[]> {
  const rows = await db
    .selectFrom("fix_mark as f")
    .innerJoin("lead as l", "l.id", "f.lead_id")
    .select([
      "f.id",
      "f.status",
      "f.created_at",
      "f.marked_by",
      "f.seen_in",
      "f.categories",
      "f.free_text",
      "f.rule_text",
      "f.artifact_id",
      "f.alt_artifact_id",
      "l.id as lead_id",
      "l.name",
      "l.qualification",
      sql<string>`coalesce(l.raw->>'city', '')`.as("city"),
      sql<string>`coalesce(l.raw->>'country', '')`.as("country"),
      sql<string>`coalesce(l.raw->>'email', '')`.as("email"),
      sql<string>`coalesce(l.raw->>'website', '')`.as("website"),
    ])
    .where("f.status", "in", [...statuses] as ("waiting" | "rule" | "requeued" | "excluded" | "done")[])
    .orderBy("f.created_at")
    .execute();
  const out: FixPackage[] = [];
  for (const r of rows) {
    const ids = [r.artifact_id, r.alt_artifact_id].filter((x): x is string => !!x);
    const plans = ids.length
      ? await db.selectFrom("mock_artifact").select(["id", "path", sql<string | null>`inputs->>'template'`.as("template")]).where("id", "in", ids).execute()
      : [];
    out.push({
      markId: r.id,
      status: r.status,
      markedAt: new Date(r.created_at as unknown as string).toISOString(),
      markedBy: r.marked_by,
      seenIn: r.seen_in,
      categories: parseCats(r.categories).map((c) => ({ ...c, label: fixCategory(c.k)?.label ?? c.k })),
      freeText: r.free_text,
      rule: r.rule_text,
      lead: { id: r.lead_id, name: r.name, city: r.city, country: r.country, email: r.email, qualification: r.qualification ?? "", website: r.website },
      plans: ids.map((id) => {
        const p = plans.find((x) => x.id === id);
        return { id, path: p?.path ?? null, template: p?.template ?? null, link: `/mock/${id}` };
      }),
    });
  }
  return out;
}

/** The fixer takes a mark (vár → szabály készül). */
export async function takeFixMark(id: string, fixer: string): Promise<boolean> {
  const r = await db
    .updateTable("fix_mark")
    .set({ status: "rule", fixer, taken_at: sql`now()` as never })
    .where("id", "=", id)
    .where("status", "=", "waiting")
    .executeTakeFirst();
  return Number(r.numUpdatedRows ?? 0) > 0;
}

/** The general rule the fixer wrote (shown to the owner with the fixed lead). */
export async function setFixRule(id: string, text: string): Promise<boolean> {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length < 10) return false;
  const r = await db.updateTable("fix_mark").set({ rule_text: t.slice(0, 600) }).where("id", "=", id).where("status", "in", ["waiting", "rule", "requeued"]).executeTakeFirst();
  return Number(r.numUpdatedRows ?? 0) > 0;
}

/**
 * Takes a lead's plans back for the chain to plan it again — the same hand-over replanUnfitQueue uses (plans 'rejected',
 * lead.raw.replan without `final`, the row waits with REPLAN_NOTE; the chain's replan.py takes the lead off its tried
 * lists, the main plan re-plans it, the fill step re-points the row). Only a held row that has not been sent.
 * `fromNotes`: which held notes may be taken (the marked lead's FIX_MARK_HOLD_NOTE, or any held note for the leads the
 * rule touches).
 */
async function replanLead(leadId: string, reason: string, markId: string | null, onlyNote: string | null): Promise<boolean> {
  return db.transaction().execute(async (tx) => {
    let q = tx.selectFrom("outreach_dispatch").select(["id", "note"]).where("lead_id", "=", leadId).where("status", "=", "held");
    if (onlyNote) q = q.where("note", "=", onlyNote);
    const row = await q.forUpdate().executeTakeFirst();
    if (!row) return false;
    const live = await tx.selectFrom("mock_artifact").select("id").where("lead_id", "=", leadId).where("status", "<>", "rejected").execute();
    const ids = live.map((m) => m.id);
    const lead = await tx.selectFrom("lead").select(sql<unknown>`raw->'replan'`.as("replan")).where("id", "=", leadId).executeTakeFirst();
    const prev = (lead?.replan ?? null) as { at?: string; routes?: string[]; gallery?: string } | null;
    await tx.updateTable("outreach_dispatch").set({ note: REPLAN_NOTE }).where("id", "=", row.id).execute();
    if (ids.length) await tx.updateTable("mock_artifact").set({ status: "rejected" }).where("id", "in", ids).execute();
    const replan = {
      at: new Date().toISOString(),
      route: "fix",
      routes: [...(prev?.routes ?? []), "fix"],
      reason,
      rejectedMocks: ids,
      note: row.note,
      ...(markId ? { fixMark: markId } : {}),
      ...(prev?.gallery ? { gallery: prev.gallery } : {}),
      ...(prev?.at ? { previous: prev } : {}),
    };
    await tx
      .updateTable("lead")
      .set({ raw: sql`coalesce(raw, '{}'::jsonb) || jsonb_build_object('replan', ${JSON.stringify(replan)}::jsonb)` as never })
      .where("id", "=", leadId)
      .execute();
    return true;
  });
}

/**
 * After the rule: the marked lead and the other leads the rule touches (`also`) are re-planned; the mark becomes
 * 'requeued' (újragenerálva). Requires a rule text. Returns how many leads were re-planned.
 */
export async function requeueFixMark(id: string, also: readonly string[]): Promise<{ ok: true; marked: boolean; others: number } | { ok: false; error: string }> {
  const m = await db.selectFrom("fix_mark").select(["lead_id", "status", "rule_text"]).where("id", "=", id).executeTakeFirst();
  if (!m) return { ok: false, error: "nincs ilyen jelölés" };
  if (m.status !== "waiting" && m.status !== "rule") return { ok: false, error: `a jelölés állapota „${m.status}” — csak nyitott jelölés tehető újra sorba` };
  if (!m.rule_text) return { ok: false, error: "előbb a szabály szövege kell (rule)" };
  const reason = `a tulaj hibásnak jelölte; szabály: ${m.rule_text}`.slice(0, 500);
  const marked = await replanLead(m.lead_id, reason, id, FIX_MARK_HOLD_NOTE);
  let others = 0;
  for (const l of [...new Set(also)].filter((x) => x !== m.lead_id)) {
    // another lead the rule touches: only one still in the chain (held, not on its way out), never one the owner holds
    const held = await db.selectFrom("outreach_dispatch").select("note").where("lead_id", "=", l).where("status", "=", "held").executeTakeFirst();
    if (!held?.note || held.note === FIX_MARK_HOLD_NOTE) continue;
    if (await replanLead(l, `szabály-javítás (jelölés ${id.slice(0, 8)}): ${m.rule_text}`.slice(0, 500), null, held.note)) others++;
  }
  if (!marked) return { ok: false, error: "a jelölt lead sora már nem a jelöléssel tartott (más vette el?) — nem tettem újra sorba" };
  await db.updateTable("fix_mark").set({ status: "requeued", requeued_at: sql`now()` as never }).where("id", "=", id).execute();
  return { ok: true, marked, others };
}

/**
 * Not a rule fault but an exclusion: the row is cancelled with the outcome, the lead optionally disqualified (not a
 * lodging); the mark shows where it went.
 */
export async function excludeFixMark(id: string, outcome: string, disqualify: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const o = outcome.replace(/\s+/g, " ").trim();
  if (o.length < 10) return { ok: false, error: "az indoklás legalább 10 karakter (a tulaj ezt látja)" };
  const m = await db.selectFrom("fix_mark").select(["lead_id", "status"]).where("id", "=", id).executeTakeFirst();
  if (!m) return { ok: false, error: "nincs ilyen jelölés" };
  if (m.status !== "waiting" && m.status !== "rule") return { ok: false, error: `a jelölés állapota „${m.status}”` };
  await db.transaction().execute(async (tx) => {
    await tx
      .updateTable("outreach_dispatch")
      .set({ status: "cancelled", note: `javító: kizárva — ${o}`.slice(0, 1000) })
      .where("lead_id", "=", m.lead_id)
      .where("status", "=", "held")
      .where("note", "=", FIX_MARK_HOLD_NOTE)
      .execute();
    if (disqualify) await tx.updateTable("lead").set({ lifecycle_status: "disqualified" }).where("id", "=", m.lead_id).execute();
    await tx.updateTable("fix_mark").set({ status: "excluded", outcome: o.slice(0, 600), closed_at: sql`now()` as never }).where("id", "=", id).execute();
  });
  return { ok: true };
}
