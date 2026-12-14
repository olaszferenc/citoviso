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

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { sql } from "kysely";
import { db } from "../db/client.js";
import { CHAIN_WAIT_NOTES, GATE_EXHAUSTED_PREFIX, PHOTO_SETASIDE_PREFIX, REPLAN_NOTE } from "./mockQaReview.js";

/** chainSupply's note of a row whose plan would open on no picture (REGEN_NO_HERO_NOTE) — the prefix, without the generator. */
const NO_HERO_HOLD_PREFIX = "lánc-utánpótlás: nyitóképre vár";
/** The retry ladder's rule set a „no new way” look was made under (chainSupply stamps it; settleStuckFixMarks trusts only this one). */
export const LADDER_RULE_STAMP = "2026-12-09-refused-hero";
import { secondPlanOf } from "./secondPlan.js";
import { CROP_TAG, SHARED_HERO_REASONS, isCropOnly, ownerRefusedHeroes, pageOpening, pictureFileKey, planHeroUrl, readPage } from "./refusedHero.js";

export { CROP_TAG, SHARED_HERO_REASONS, isCropOnly, ownerRefusedHeroes, pageOpening, pictureFileKey, planHeroUrl };

/** The dispatch note of a lead the owner marked „Hibás” (off the approval page, waiting for the fixer). */
export const FIX_MARK_HOLD_NOTE = "HIBÁSNAK JELÖLVE (jóváhagyó lap) — a javító session szabályt ír, utána újratervezés";
/** How long after the mark the owner can still take it back (the page shows 8 s; the server allows some slack). */
export const FIX_MARK_UNDO_SECONDS = 120;

export type FixPartKey = "hero" | "photos" | "rooms" | "text" | "contact" | "other";
/** The parts of the mark (FIX_PARTS) and the categories of marks made before 12-03 (shown with their old label). */
export type FixCategoryKey = FixPartKey | "match" | "data" | "lang" | "look";
export type FixSeenIn = "plan1" | "plan2" | "both" | "letter";
export const FIX_SEEN_IN: readonly FixSeenIn[] = ["plan1", "plan2", "both", "letter"];

/** One short reason of a part: its machine code (what the fixer acts on), the owner's words, and where it goes. */
export interface FixReasonDef {
  /** `<part>.<reason>` — the fixer and the routing read this, never the label. */
  readonly code: string;
  /** Hungarian source label (the i18n key). */
  readonly label: string;
  /** The station and the rule type the reason goes to (Hungarian source, shown under a chosen reason). */
  readonly route: string;
}

export interface FixCategoryDef {
  readonly k: FixPartKey;
  /** Hungarian source label (the i18n key; the page wraps it in T()). */
  readonly label: string;
  /** One line under the label in the panel (Hungarian source). */
  readonly hint: string;
  readonly reasons: readonly FixReasonDef[];
  /** The faulty element can be clicked: the hero photo, every photo of the plan, or the e-mail address. */
  readonly items?: "hero" | "photos" | "email";
  /** A line of text is required (Egyéb). */
  readonly needsNote?: boolean;
}

/**
 * THE PARTS OF THE „HIBÁS” MARK (approved plan assets/design-refs/console/hibas-reszek, owner 12-03 „jóváhagyom a tervet”):
 * the owner first picks WHERE the fault is, then a short reason of that part. No word that reads as the template or the
 * colours („Megjelenés”, „stílus”) — 12-03 a „Megjelenés” mark meant an image and was taken for the skin.
 */
export const FIX_PARTS: readonly FixCategoryDef[] = [
  {
    k: "hero", label: "Főkép", hint: "A terv nyitóképe — az első kép, amit a vendég lát.", items: "hero",
    reasons: [
      { code: "hero.region", label: "nem ez a hely", route: "Hős-állomás · tájegység / régió-szabály (a kép a lead településéhez, tájához illik-e)" },
      { code: "hero.appeal", label: "gagyi, csúnya kép", route: "Hős-állomás · vonzerő-mérce (a gép rangsora + „gagyi jelenet” címke)" },
      { code: "hero.dark", label: "sötét, szürke, üres", route: "Render-kapu · betöltés- és fényerő-mérce (a kép tényleg megjelenik-e)" },
      { code: "hero.crop", label: "rossz kivágás", route: "Hős-állomás · telefonos kivágás-szabály (a kép mely része látszik mobilon)" },
      { code: "hero.text_person", label: "felirat, tábla vagy ember a képen", route: "Kép-szűrő · felirat- és személy-felismerés" },
      { code: "hero.motion", label: "elmosódik a mozgástól", route: "Render-kapu · mozgás-elmosódás mérce (a térhatású borító szétcsúszik-e)" },
      // ADR-0573 (coordinator 12-05, the quality colleague's frequent finding): the same list serves both judges
      { code: "hero.contrast", label: "olvashatatlan cím a képen", route: "Render-kapu · cím-kontraszt mérce (a nyitókép címe olvasható-e a fotón)" },
    ],
  },
  {
    k: "photos", label: "Többi kép", hint: "Galéria és a széles sávképek. Koppints a rossz képekre (nem kötelező).", items: "photos",
    reasons: [
      { code: "photos.foreign", label: "más szállásé", route: "Kép-állomás · forrás-egyezés (a kép a szállás saját oldaláról / galériájából jön-e)" },
      { code: "photos.offtype", label: "nem ide való (étel, logó, térkép, hirdetés)", route: "Kép-szűrő · képfajta-szabály (mi kerülhet a lapra)" },
      { code: "photos.ugly", label: "csúnya, gagyi, régimódi kép", route: "Kép-szűrő · vonzerő-mérce a galéria- és sávképekre" },
      { code: "photos.watermark", label: "felirat, vízjel a képen", route: "Kép-szűrő · felirat- és vízjel-felismerés" },
      { code: "photos.repeat", label: "ugyanaz a kép többször", route: "Render-kapu · ismétlés-szabály" },
    ],
  },
  {
    k: "rooms", label: "Szállás / szobák", hint: "A szobák, szállás-típusok szekciója.",
    reasons: [
      { code: "rooms.empty", label: "üres vagy félkész („minta”)", route: "Terv-állomás · szakasz-töltés szabály (adat nélkül nem marad üres szekció)" },
      { code: "rooms.data", label: "rossz szoba-adat (férőhely, ár, szobaszám)", route: "Adat-állomás · forrás-szabály (csak forrásolt szám)" },
      { code: "rooms.photo", label: "rossz szobakép", route: "Kép-szűrő · szoba-kép szabály (a szobához illő saját kép)" },
      { code: "rooms.bookable", label: "helyiség foglalható, vagy téves „csak egyben kiadó”", route: "Terv-állomás · kiadó-egység szabály (helyiség-kártyán nincs foglalás-gomb és ár)" },
    ],
  },
  {
    k: "text", label: "Szöveg", hint: "A terv mondatai. Ide másolhatod a hibás mondatot.",
    reasons: [
      { code: "text.invented", label: "kitalált tény", route: "Szöveg-állomás · tényhűség-kapu (minden állításnak forrása kell)" },
      { code: "text.overclaim", label: "túlzó állítás", route: "Szöveg-állomás · tényhűség-kapu (vélemény nem lesz tény)" },
      { code: "text.lang", label: "rossz nyelv vagy ország", route: "Szöveg-állomás · ország- és nyelv-szabály (Bábel)" },
      { code: "text.lead_data", label: "hibás név, cím, telefon", route: "Adat-állomás · lead-adat szabály" },
      { code: "text.spelling", label: "helyesírás, nyelvtan", route: "Szöveg-állomás · nyelvi kapu" },
    ],
  },
  {
    k: "contact", label: "Címzett / e-mail", hint: "Kinek menne a levél.", items: "email",
    reasons: [
      { code: "contact.not_own", label: "nem a szállás címe", route: "Kontakt-állomás · pozitív bizonyíték szabály (a cím a szállás saját forrásából)" },
      { code: "contact.portal", label: "portál vagy hivatali cím", route: "Kontakt-állomás · forrás-kizárás (portál / aggregátor / hivatal)" },
      { code: "contact.typo", label: "elírt cím", route: "Kontakt-állomás · cím-ellenőrzés" },
      { code: "contact.wrong_lead", label: "nem ez a szállás (rossz lead)", route: "Egyezés-kapu · lead–szállás azonosság; ha nem szállás: kizárás" },
      { code: "contact.missing", label: "nincs elérhetőség a lapon", route: "Render-kapu · kontakt-blokk szabály (a lapon ott a levél címe)" },
    ],
  },
  { k: "other", label: "Egyéb", hint: "Írd le röviden, mi a hiba (kötelező).", reasons: [], needsNote: true },
];

/** @deprecated name — the parts are the categories now. */
export const FIX_CATEGORIES = FIX_PARTS;

/** The labels of the categories of marks made before the parts (12-03), for their list rows. */
export const LEGACY_FIX_LABELS: Readonly<Record<string, string>> = {
  hero: "Rossz főkép",
  photos: "Rossz / idegen képek",
  match: "Nem ez a szállás",
  contact: "Rossz e-mail / kontakt",
  data: "Hibás név / cím / adat",
  text: "Kitalált vagy hibás szöveg",
  lang: "Rossz nyelv / ország",
  look: "Megjelenés / elrendezés hibás",
};

/** The route of the „Egyéb” part (no reasons: the fixer files it by its text). */
export const OTHER_ROUTE = "Javító · kézi besorolás (a szöveg alapján egy fenti állomáshoz)";

export function fixCategory(k: string): FixCategoryDef | undefined {
  return FIX_PARTS.find((c) => c.k === k);
}

/** A reason by its code. */
export function fixReason(code: string): (FixReasonDef & { part: FixPartKey }) | undefined {
  for (const p of FIX_PARTS) for (const r of p.reasons) if (r.code === code) return { ...r, part: p.k };
  return undefined;
}

/** One marked category as stored (fix_mark.categories[]). `items`: photo URLs, or "email". */
export interface FixMarkCategory {
  readonly k: FixCategoryKey;
  /** The chosen reasons' owner words (Hungarian source) — for the list rows; the fixer reads `reasons`. */
  readonly tags: readonly string[];
  /** The chosen reasons' machine codes (FixReasonDef.code); absent on marks made before the parts (12-03). */
  readonly reasons?: readonly string[];
  readonly note: string;
  readonly items: readonly string[];
}

export interface FixMarkInput {
  readonly seenIn: string;
  readonly categories: readonly { readonly k: string; readonly reasons: readonly string[]; readonly note: string; readonly items: readonly string[] }[];
  readonly freeText: string;
}

export type FixMarkCheck = { ok: true; seenIn: FixSeenIn; categories: FixMarkCategory[]; freeText: string } | { ok: false; error: "none" | "other" | "reason" | "bad"; part?: FixPartKey };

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
    const reasons = def.reasons.filter((r) => c.reasons.includes(r.code));
    const note = c.note.replace(/\s+/g, " ").trim().slice(0, 300);
    const items = [...new Set(c.items)]
      .map((s) => s.trim())
      .filter((s) => s && s.length <= 2000)
      .slice(0, 30);
    cats.push({ k: def.k, tags: reasons.map((r) => r.label), reasons: reasons.map((r) => r.code), note, items });
  }
  if (!cats.length) return { ok: false, error: "none" };
  const noNote = cats.find((c) => fixCategory(c.k)?.needsNote && !c.note);
  if (noNote) return { ok: false, error: "other", part: noNote.k as FixPartKey };
  // a part with neither a reason nor a line says nothing the fixer can act on (the page checks the same)
  const empty = cats.find((c) => !(c.reasons ?? []).length && !c.note);
  if (empty) return { ok: false, error: "reason", part: empty.k as FixPartKey };
  cats.sort((a, b) => FIX_PARTS.findIndex((d) => d.k === a.k) - FIX_PARTS.findIndex((d) => d.k === b.k));
  return { ok: true, seenIn, categories: cats, freeText: input.freeText.trim().slice(0, 2000) };
}

/** The page form → FixMarkInput (cat=<part> repeated; r.<part>=<reason code>, n.<part>=<line>, i.<part>=<item> repeated; w=<seenIn>). */
export function fixMarkFromForm(form: URLSearchParams): FixMarkInput {
  return {
    seenIn: form.get("w") ?? "plan1",
    categories: form.getAll("cat").map((k) => ({ k, reasons: form.getAll(`r.${k}`), note: form.get(`n.${k}`) ?? "", items: form.getAll(`i.${k}`) })),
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
    await markSharedHeroFollowers(tx, leadId, ins.id, mark.categories, by);
    return ins.id;
  });
}

// ── One refused picture, every plan that opens on it (owner 12-13, ADR-0609) ──
//
// „ha egy képre (99% nyitókép), amit több helyen is más leadeknél használunk … visszaküldöm javításra, ne kelljen már minden
// egyes leadnél megtenni, hanem az összes többi terv is menjen javításra.” A town picture or a library landscape opens the
// plans of many leads. When the owner marks one plan's opening picture „Hibás” with a reason about the picture itself, every
// other lead still waiting for his decision whose plan opens on the same picture leaves the page with him: it gets its own
// mark (the same „Főkép” part, the same ticked picture), so the standing rule re-plans it (autoRouteFixMarks) and the picture
// never opens that lead again (ownerRefusedHeroes). The followers are undone with the owner's mark. The leads not on the page
// yet meet the same picture in the render gate (refusedHero.ownerRefusedSharedHeroes).

/** The marker of a follower mark in its free text: it names the owner's mark it went with (the undo finds it by this). */
export function followerNote(markId: string, name: string): string {
  return `Közös nyitókép: „${name}” jelölésével együtt ment javításra (jelölés ${markId}).`;
}

/**
 * The reasons a mark carries to the other waiting plans of its picture: the picture reasons, and the crop (owner 12-14: „rákattintottam,
 * hogy rossz kép, és újra jóvá kell egy másikat hagynom ugyanezzel a képpel”). A crop-only follower keeps the picture and gets re-cropped
 * (isCropOnly); only the picture reasons take the picture out of the library (refusedHero.ownerRefusedSharedHeroes).
 */
const FOLLOWER_HERO_REASONS: ReadonlySet<string> = new Set([...SHARED_HERO_REASONS, "hero.crop"]);

/** The „Főkép” part a mark carries to the other plans of its picture, or null (no picture/crop reason, no picture ticked). */
export function sharedHeroPart(cats: readonly FixMarkCategory[]): FixMarkCategory | null {
  const h = cats.find((c) => c.k === "hero");
  if (!h?.reasons?.some((r) => FOLLOWER_HERO_REASONS.has(r))) return null;
  const items = h.items.filter((it) => /^(https?:|\/)/.test(it));
  if (!items.length) return null;
  const reasons = h.reasons.filter((r) => FOLLOWER_HERO_REASONS.has(r));
  return { k: "hero", tags: reasons.map((r) => fixReason(r)?.label ?? r), reasons, note: "", items };
}

/** The opening picture of a stored plan as the panel shows it (planPhotos): the town picture, the first photo, the library one. */
export function planOpeningUrl(p: { readonly town: string | null; readonly photo: string | null; readonly baseHero: string | null }): string | null {
  return p.town || p.photo || (p.baseHero ? `/assets/stock/${p.baseHero}` : null);
}

type Tx = Parameters<Parameters<ReturnType<typeof db.transaction>["execute"]>[0]>[0];

/** Gives every other waiting lead whose plan opens on the refused picture its own mark (see above). Returns how many. */
async function markSharedHeroFollowers(tx: Tx, leadId: string, markId: string, cats: readonly FixMarkCategory[], by: string): Promise<number> {
  const part = sharedHeroPart(cats);
  if (!part) return 0;
  const keys = new Set(part.items.map(pictureFileKey));
  const plans = await tx
    .selectFrom("outreach_dispatch as d")
    .innerJoin("mock_artifact as a", "a.lead_id", "d.lead_id")
    .select([
      "d.id as row_id",
      "d.lead_id",
      "d.note",
      "d.artifact_id",
      "a.id as plan_id",
      sql<string | null>`a.inputs->'siteData'->'townPhoto'->>'url'`.as("town"),
      sql<string | null>`a.inputs->'siteData'->'photos'->0->>'url'`.as("photo"),
      sql<string | null>`a.inputs->>'baseHeroFile'`.as("baseHero"),
    ])
    .where("d.status", "=", "held")
    .where("d.note", "in", [...CHAIN_WAIT_NOTES])
    .where("d.lead_id", "<>", leadId)
    .where("a.status", "<>", "rejected")
    .execute();
  const hit = new Map<string, { rowId: string; note: string | null; main: string | null; seen: Set<"plan1" | "plan2">; url: string }>();
  for (const p of plans) {
    const url = planOpeningUrl(p);
    if (!url || !keys.has(pictureFileKey(url))) continue;
    const h = hit.get(p.lead_id) ?? { rowId: p.row_id, note: p.note, main: p.artifact_id, seen: new Set(), url };
    h.seen.add(p.plan_id === p.artifact_id ? "plan1" : "plan2");
    hit.set(p.lead_id, h);
  }
  if (!hit.size) return 0;
  const name = (await tx.selectFrom("lead").select("name").where("id", "=", leadId).executeTakeFirst())?.name ?? "";
  let n = 0;
  for (const [other, h] of hit) {
    // the row is taken only while it still waits on the page (a Mehet / another mark in between keeps it)
    const u = await tx.updateTable("outreach_dispatch").set({ note: FIX_MARK_HOLD_NOTE }).where("id", "=", h.rowId).where("status", "=", "held").where("note", "=", h.note).executeTakeFirst();
    if (!Number(u.numUpdatedRows ?? 0)) continue;
    const alt = h.main ? await secondPlanOf(other, h.main).catch(() => null) : null;
    await tx
      .insertInto("fix_mark")
      .values({
        lead_id: other,
        artifact_id: h.main,
        alt_artifact_id: alt?.id ?? null,
        seen_in: h.seen.size > 1 ? "both" : [...h.seen][0]!,
        categories: JSON.stringify([{ ...part, items: [h.url] }]),
        free_text: followerNote(markId, name),
        marked_by: `${by} · közös kép`,
        prev_note: h.note,
      })
      .execute();
    n++;
  }
  return n;
}

/** The other leads that went to the fixer with the owner's mark (the page drops them, the toast counts them). */
export async function sharedHeroFollowers(markId: string): Promise<string[]> {
  const r = await db.selectFrom("fix_mark").select("lead_id").where("free_text", "like", `%(jelölés ${markId}).`).execute();
  return r.map((x) => x.lead_id);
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
    // the other plans of the same picture (markSharedHeroFollowers) come back with it — those the machine has not taken yet
    const followers = await tx
      .selectFrom("fix_mark")
      .select(["id", "lead_id", "prev_note"])
      .where("free_text", "like", `%(jelölés ${id}).`)
      .where("status", "=", "waiting")
      .forUpdate()
      .execute();
    for (const f of followers) {
      await tx
        .updateTable("outreach_dispatch")
        .set({ note: f.prev_note ?? CHAIN_WAIT_NOTES[0]! })
        .where("lead_id", "=", f.lead_id)
        .where("status", "=", "held")
        .where("note", "=", FIX_MARK_HOLD_NOTE)
        .execute();
      await tx.deleteFrom("fix_mark").where("id", "=", f.id).execute();
    }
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
    rule: r.rule_text && !ruleTextWhyNot(r.rule_text) ? r.rule_text : null,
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
  // a rule text that names no live ADR (a suspended / withdrawn rule, an old free text) is not shown (ruleTextWhyNot)
  for (const r of rows) if (!out.has(r.lead_id)) out.set(r.lead_id, { categories: parseCats(r.categories), rule: r.rule_text && !ruleTextWhyNot(r.rule_text) ? r.rule_text : null });
  return out;
}

// ── „Javítva” only when the machine measured the fix (coordinator 12-03, the owner's Hajdú ranch find: „Javítva” over the
//    same 35-times-repeated hero, its text citing a suspended rule; measured 12-03 on prod: 20 of 38 requeued marks opened
//    with the very hero file of the mark, 12 of them on the page as „Javítva”). ──

// pageOpening · readPage · planHeroUrl · pictureFileKey · ownerRefusedHeroes · CROP_TAG · isCropOnly live in ./refusedHero.ts:
// the render gate loads them, and this module reads _planning (adrLiveness), which no gate's code may (gate-scope-check).


/**
 * Why a lead with a requeued „Rossz főkép” mark may NOT come back to the page as „Javítva” with this main plan (null = it
 * may): the plan opens with the same picture as the marked plan — unless the mark was only about the crop and the phone
 * crop moved. Nothing to compare (no hero mark, no readable page) → null: the other rules stand.
 */
export async function fixNotMeasuredWhy(leadId: string, mainId: string): Promise<string | null> {
  const m = await db
    .selectFrom("fix_mark")
    .select(["categories", "artifact_id", "alt_artifact_id"])
    .where("lead_id", "=", leadId)
    .where("status", "=", "requeued")
    .orderBy("requeued_at", "desc")
    .executeTakeFirst();
  const hero = m ? parseCats(m.categories).find((c) => c.k === "hero") : undefined;
  if (!m || !hero) return null;
  const ids = [mainId, m.artifact_id, m.alt_artifact_id].filter((x): x is string => typeof x === "string");
  const rows = await db.selectFrom("mock_artifact").select(["id", "path"]).where("id", "in", ids).execute();
  const pathOf = (id: string | null) => rows.find((r) => r.id === id)?.path ?? null;
  const now = readPage(pathOf(mainId));
  if (!now) return null;
  const cur = pageOpening(now);
  if (!cur.hero) return null;
  const cropOnly = isCropOnly(hero);
  for (const was of [m.artifact_id, m.alt_artifact_id]) {
    const html = was && was !== mainId ? readPage(pathOf(was)) : null;
    const old = html ? pageOpening(html) : null;
    if (!old?.hero || old.hero !== cur.hero) continue;
    if (cropOnly && (old.fx !== cur.fx || old.fy !== cur.fy)) continue;
    return cropOnly ? `ugyanaz a nyitókép ugyanazzal a kivágással (${cur.hero})` : `ugyanaz a nyitókép, mint a jelöléskor (${cur.hero})`;
  }
  return null;
}

/**
 * The live ADRs a rule text may name (coordinator 12-03: a suspended / withdrawn rule's text never reaches the owner): every
 * _planning/decisions file, minus those whose own head says it is withdrawn / suspended and those another ADR's title
 * suspends, withdraws or reverts. Memoised for 10 minutes.
 */
let liveMemo: { at: number; live: Set<string>; all: Set<string> } | null = null;
export function adrLiveness(dir = path.resolve(process.cwd(), "_planning/decisions")): { live: Set<string>; all: Set<string> } {
  if (liveMemo && Date.now() - liveMemo.at < 600_000 && dir === path.resolve(process.cwd(), "_planning/decisions")) return liveMemo;
  const all = new Set<string>();
  const dead = new Set<string>();
  const KILL = /(felfüggeszt|visszavon|visszavét|visszavéve|elvetve|kivezetve|revert|érvénytelen)/i;
  if (existsSync(dir)) {
    for (const f of readdirSync(dir)) {
      const num = /^(\d{4})-/.exec(f)?.[1];
      if (!num) continue;
      all.add(num);
      let head = "";
      try {
        head = readFileSync(path.join(dir, f), "utf8").split("\n").slice(0, 4).join("\n");
      } catch {
        continue;
      }
      if (/\*\*Állapot:\*\*\s*(visszavon|felfüggeszt|elvetve)/i.test(head)) dead.add(num);
      const title = head.split("\n")[0] ?? "";
      // „ADR-0544 — Az ADR-0543 ② és ③ felfüggesztve”: the ADRs a title names next to a withdrawal word
      if (KILL.test(title)) for (const r of title.matchAll(/ADR-(\d{4})/g)) if (r[1] !== num) dead.add(r[1]!);
    }
  }
  const live = new Set([...all].filter((n) => !dead.has(n)));
  const out = { at: Date.now(), live, all };
  if (dir === path.resolve(process.cwd(), "_planning/decisions")) liveMemo = out;
  return out;
}

/** Why a rule text may not stand (null = it may): it names no ADR, or an ADR that does not exist or is no longer live. */
export function ruleTextWhyNot(text: string): string | null {
  const refs = [...new Set([...text.matchAll(/ADR-(\d{4}|XXXX)/g)].map((m) => m[1]!))];
  if (!refs.length) return "a szabály szövege nevezze meg az élő szabályt (ADR-NNNN)";
  const { live, all } = adrLiveness();
  const bad = refs.filter((r) => !live.has(r));
  if (!bad.length) return null;
  return bad.map((r) => (all.has(r) ? `ADR-${r} már nem érvényes (felfüggesztve / visszavonva)` : `ADR-${r} nem létezik`)).join(" · ");
}

/** The owner decided again on a fixed lead (Mehet / Nem mehet ki): its requeued marks are closed. */
export async function closeFixMarks(leadId: string): Promise<void> {
  await db.updateTable("fix_mark").set({ status: "done", closed_at: sql`now()` as never }).where("lead_id", "=", leadId).where("status", "=", "requeued").execute();
}

/** The photos the panel lets the owner click: the hero first (a town photo when the plan opens on one), then the plan's photos. */
export async function planPhotos(artifactId: string): Promise<{ hero: string | null; photos: string[] }> {
  const a = await db
    .selectFrom("mock_artifact")
    .select([
      sql<string | null>`inputs->'siteData'->'townPhoto'->>'url'`.as("town"),
      sql<unknown>`inputs->'siteData'->'photos'`.as("photos"),
      sql<string | null>`inputs->>'baseHeroFile'`.as("baseHero"),
    ])
    .where("id", "=", artifactId)
    .executeTakeFirst();
  const list = Array.isArray(a?.photos) ? (a.photos as { url?: unknown }[]).map((p) => (typeof p?.url === "string" ? p.url : "")).filter(Boolean) : [];
  // a plan opening on a library landscape (the base hero, inputs.baseHeroFile) shows it in the panel too (12-06): the mark
  // names the picture, and the owner's refusal takes it out of the library for every lead (refusedHero.ownerRefusedLibraryHeroes)
  const hero = a?.town || list[0] || (a?.baseHero ? `/assets/stock/${a.baseHero}` : null) /* engine/stock.STOCK_PREFIX */;
  return { hero, photos: [...new Set(list)].slice(0, 12) };
}

// ── The fixer's side (scripts/fix-marks.mts) ──

export interface FixPackage {
  readonly markId: string;
  readonly status: string;
  readonly markedAt: string;
  readonly markedBy: string;
  readonly seenIn: FixSeenIn;
  /** `routes`: the station · rule type of every chosen reason code (the fixer acts on the codes, never on the words). */
  readonly categories: readonly (FixMarkCategory & { readonly label: string; readonly routes: readonly string[] })[];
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
      categories: parseCats(r.categories).map((c) => ({
        ...c,
        label: (c.reasons ? fixCategory(c.k)?.label : LEGACY_FIX_LABELS[c.k] ?? fixCategory(c.k)?.label) ?? c.k,
        routes: c.k === "other" && c.reasons ? [OTHER_ROUTE] : (c.reasons ?? []).map((code) => fixReason(code)?.route ?? code),
      })),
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
  if (t.length < 10 || ruleTextWhyNot(t)) return false;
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

// ── The standing rules: a mark the machine routes by itself (coordinator 12-05: 60 marks stood still) ──
//
// The owner's „Hibás” marks waited for the fixer session's hand step (take → rule → requeue), and with no timer on that
// step 115 marks stood for up to three days. Most of them are about the opening picture, and those already have a
// general rule that acts by itself once the lead is planned again: the refused picture never opens the lead's page again
// (ADR-0561 ④, checked before the gate's cache), the next candidate goes through the opening bar, and the reason's own
// measure (region, appeal, load / brightness, motion smear, crop) judges it. So a mark whose every part maps to such a
// standing rule is taken, ruled and re-queued by the chain's tick; a mark with any other part (text, other photos, a
// contact, „Egyéb”, an old „Megjelenés”) waits for the fixer, who writes a new rule for it (CLAUDE.md §2c).

/** The fixer name of a mark the machine routed by a standing rule. */
export const AUTO_FIXER = "gép (álló szabály)";

/** The rule every non-crop „Főkép” mark falls under (the owner reads it with the fixed lead). */
export const HERO_STANDING_RULE = "A tulaj által elutasított nyitókép annál a leadnél többé nem nyit; a lánc a következő jelöltet veszi a nyitókép-mércén át (ADR-0561).";

/** Reason code → the standing rule that measures it (one sentence, a live ADR named). */
export const STANDING_RULES: Readonly<Record<string, string>> = {
  "hero.region": "Könyvtári tájkép csak a lead saját tájegységében nyit (ADR-0558).",
  "hero.appeal": "A legvonzóbb saját fotó nyit, a gagyi jelenet nem (ADR-0548).",
  "hero.dark": "A nem töltődő, sötét vagy üres nyitókép a render-kapu bukása (ADR-0550).",
  "hero.motion": "A térhatású borító mozgás-elmosódását a render-kapu méri, az elmosódó terv bukik (ADR-0472).",
  "hero.crop": "A saját főkép mobil-kivágása középen marad, hacsak a közép nem üres; a kép marad, a kivágás változik (ADR-0542).",
  "rooms.empty": "Külön kiadó egység adata nélkül a helyiségek bemutató kártyák, egy foglalás szól az egészre, üres szakasz nem marad (ADR-0553).",
};

/** The old („Megjelenés”, before 12-03) tag that names the empty rooms section. */
const LEGACY_EMPTY_SECTION_TAG = "üres vagy félkész szakasz";

/** The standing rule text of a mark (null = a part has no standing rule: the fixer writes one). */
export function standingRuleOf(cats: readonly FixMarkCategory[]): string | null {
  const out: string[] = [];
  const add = (t: string | undefined) => {
    if (t && !out.includes(t)) out.push(t);
  };
  if (!cats.length) return null;
  for (const c of cats) {
    const codes = c.reasons ?? [];
    if (c.k === "hero") {
      if (codes.some((r) => !r.startsWith("hero."))) return null;
      const cropOnly = isCropOnly(c);
      if (!cropOnly) add(HERO_STANDING_RULE);
      for (const r of codes) add(STANDING_RULES[r]);
      if (cropOnly && !codes.length) add(STANDING_RULES["hero.crop"]);
      continue;
    }
    if (c.k === "rooms" && codes.length && codes.every((r) => STANDING_RULES[r])) {
      for (const r of codes) add(STANDING_RULES[r]);
      continue;
    }
    if (c.k === "look" && !c.reasons && c.tags.length && c.tags.every((t) => t === LEGACY_EMPTY_SECTION_TAG)) {
      add(STANDING_RULES["rooms.empty"]);
      continue;
    }
    // an old „Megjelenés” part next to a „Főkép” part meant the picture (ADR-0561, its cause): the hero rule covers it
    if (c.k === "look" && !c.reasons && cats.some((h) => h.k === "hero" && !isCropOnly(h))) {
      add(STANDING_RULES["hero.appeal"]);
      continue;
    }
    return null;
  }
  return out.length ? out.join(" ") : null;
}

/**
 * A MARK NO STANDING RULE COVERS DOES NOT WAIT FOR A PERSON (12-09, ADR-0597 — measured on prod: 14 marks „vár” for up to six
 * days, no fixer session took them). After UNRULED_REPLAN_HOURS the chain re-plans the lead in general: new words from the
 * writer, a new photo allotment, with the owner's ticked pictures out of the page (refusedHero.ownerRefusedHeroes /
 * ownerRefusedPhotos, read by the generator's photo step). A „Címzett” part is not answered by a new plan: such a mark waits.
 */
export const UNRULED_REPLAN_HOURS = 24;
export const GENERAL_REPLAN_RULE = "Álló szabály nélküli jelölésnél a lánc újratervez: új szöveg és új képkiosztás, a tulaj által megjelölt képek nélkül (ADR-0597).";

/** The general re-plan answers the mark's parts (everything but the addressee). */
export function generalReplanFits(cats: readonly FixMarkCategory[]): boolean {
  return cats.length > 0 && cats.every((c) => c.k !== "contact");
}

export interface AutoRouteResult {
  readonly requeued: number;
  /** The lead's row had already left the mark's hold (a later mark, the chain) — the mark joins it. */
  readonly joined: number;
  /** The lead's row is no longer held (sent / cancelled): nothing to re-plan, the mark is closed. */
  readonly closed: number;
  /** Marks with a part no standing rule covers: they wait for the fixer. */
  readonly manual: number;
}

/**
 * The chain's step: every open mark (vár · szabály készül) whose parts all fall under a standing rule is taken, gets the
 * rule's text (unless the fixer wrote one) and is re-queued — the same requeueFixMark the fixer runs. Oldest first.
 */
export async function autoRouteFixMarks(limit = 100): Promise<AutoRouteResult> {
  const rows = await db
    .selectFrom("fix_mark")
    .select(["id", "lead_id", "status", "categories", "rule_text", sql<boolean>`created_at < now() - make_interval(hours => ${UNRULED_REPLAN_HOURS})`.as("aged")])
    .where("status", "in", ["waiting", "rule"])
    .orderBy("created_at")
    .limit(limit)
    .execute();
  let requeued = 0;
  let joined = 0;
  let closed = 0;
  let manual = 0;
  for (const m of rows) {
    const cats = parseCats(m.categories);
    const rule = m.rule_text ?? standingRuleOf(cats) ?? (m.aged && generalReplanFits(cats) ? GENERAL_REPLAN_RULE : null);
    if (!rule) {
      manual++;
      continue;
    }
    if (m.status === "waiting") await takeFixMark(m.id, AUTO_FIXER);
    if (!m.rule_text && !(await setFixRule(m.id, rule))) {
      manual++;
      continue;
    }
    const r = await requeueFixMark(m.id, []);
    if (r.ok) {
      requeued++;
      continue;
    }
    // the mark's own hold is gone: a later mark of the same lead took the row first, or the row left the chain
    const held = await db.selectFrom("outreach_dispatch").select("note").where("lead_id", "=", m.lead_id).where("status", "=", "held").executeTakeFirst();
    if (held?.note === FIX_MARK_HOLD_NOTE) continue; // a race with the page — the next firing
    if (held) {
      await db.updateTable("fix_mark").set({ status: "requeued", requeued_at: sql`now()` as never }).where("id", "=", m.id).where("status", "in", ["waiting", "rule"]).execute();
      joined++;
    } else {
      await db
        .updateTable("fix_mark")
        .set({ status: "done", outcome: "a lead sora már nem a láncban (kiküldve vagy törölve) — nincs mit újratervezni", closed_at: sql`now()` as never })
        .where("id", "=", m.id)
        .where("status", "in", ["waiting", "rule"])
        .execute();
      closed++;
    }
  }
  return { requeued, joined, closed, manual };
}

/**
 * A FIX THAT CANNOT LAND LEAVES THE „JAVÍTÁS ALATT” LIST WITH ITS REASON (12-09, ADR-0597). A requeued mark stayed open until
 * the owner decided on the lead again — and a lead whose new plans the chain could not bring to his page (every automatic try
 * used, no opening picture in reach, set aside by the photo rule) stayed „Javítás alatt” for good (prod 12-09: 180 of 233).
 * After SETTLE_AFTER_HOURS, a requeued mark whose lead's row sits in such an end hold — an exhausted row the retry ladder
 * looked at in the last day without a new way — is closed as excluded, the row's own reason as the outcome. The row stays
 * where it is: when a source changes (a new library / town picture, own photos) the chain still brings it back by itself.
 */
export const SETTLE_AFTER_HOURS = 48;

export async function settleStuckFixMarks(): Promise<number> {
  const rows = await db
    .selectFrom("fix_mark as f")
    .innerJoin("outreach_dispatch as d", "d.lead_id", "f.lead_id")
    .select(["f.id as id", "d.note as note"])
    .where("f.status", "=", "requeued")
    .where(sql<boolean>`f.requeued_at < now() - make_interval(hours => ${SETTLE_AFTER_HOURS})`)
    .where("d.status", "=", "held")
    .where((eb) =>
      eb.or([
        eb.and([
          eb("d.note", "like", `${GATE_EXHAUSTED_PREFIX}%`),
          // the ladder of today (its refused-picture step included) looked at a plan of the lead in the last day: no new way
          sql<boolean>`exists (select 1 from mock_artifact p where p.lead_id = d.lead_id and p.status <> 'rejected'
            and p.inputs->>'retryLookedRule' = ${LADDER_RULE_STAMP}
            and coalesce((p.inputs->>'retryLookedAt')::timestamptz, 'epoch'::timestamptz) > now() - interval '24 hours')`,
        ]),
        eb("d.note", "like", `${NO_HERO_HOLD_PREFIX}%`),
        eb("d.note", "like", `${PHOTO_SETASIDE_PREFIX}%`),
      ]),
    )
    .execute();
  let n = 0;
  for (const r of rows) {
    const why = String(r.note ?? "").replace(/\s*\[(kép|gen) [^\]]*\]/g, "").trim();
    const u = await db
      .updateTable("fix_mark")
      .set({ status: "excluded", outcome: `kiesett: a lánc nem tudta a lapra hozni — ${why}`.slice(0, 600), closed_at: sql`now()` as never })
      .where("id", "=", r.id)
      .where("status", "=", "requeued")
      .executeTakeFirst();
    n += Number(u.numUpdatedRows ?? 0);
  }
  return n;
}
