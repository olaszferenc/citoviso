// The owner's refused opening pictures of a lead (ADR-0561, coordinator 12-03) and the page readings they rest on — kept
// apart from ./fixMark.ts so the render gate can load them without the ADR reading (_planning) the fixer's side does.

import { readFileSync } from "node:fs";
import path from "node:path";
import { sql } from "kysely";
import { db } from "../db/client.js";

/** The stored shape of one marked part (fixMark.FixMarkCategory) — only what this module reads. */
interface MarkedPart {
  readonly k: string;
  readonly tags: readonly string[];
  readonly reasons?: readonly string[];
  readonly items: readonly string[];
}

function parseCats(v: unknown): MarkedPart[] {
  const a = typeof v === "string" ? (JSON.parse(v) as unknown) : v;
  return Array.isArray(a) ? (a as MarkedPart[]).filter((c) => c && typeof c.k === "string") : [];
}

/** The picture that opens a rendered plan and its phone crop, read from the page source (null where the page names none). */
export function pageOpening(html: string): { hero: string | null; fx: string | null; fy: string | null } {
  const depth = /data-cit-depth-img="([^"]+)"/.exec(html)?.[1];
  const img = /<img[^>]*data-cit-hero-img[^>]*>/.exec(html)?.[0];
  const src = depth ?? (img ? /\bsrc="([^"]+)"/.exec(img)?.[1] : undefined) ?? /t-par--hero[^>]*background-image:url\('([^']+)'/.exec(html)?.[1];
  // the file, not the route: a photo proxied per plan (/configure/<plan>/photo/<hash>) is the same picture in a new plan
  const hero = src ? (src.replace(/&amp;/g, "&").split(/[?#]/)[0]!.split("/").pop() ?? null) || null : null;
  return { hero, fx: /--cit-hero-fx:\s*(-?[\d.]+%)/.exec(html)?.[1] ?? null, fy: /--cit-hero-fy:\s*(-?[\d.]+%)/.exec(html)?.[1] ?? null };
}

export function readPage(rel: string | null | undefined): string | null {
  if (!rel) return null;
  try {
    return readFileSync(path.resolve(process.cwd(), rel), "utf8");
  } catch {
    return null;
  }
}

/** The picture a stored plan opens with, by its inputs: the town's picture when it carries one, else the first own
 *  photo (the generator's hero pick — the same reading the chain's retry uses), else null. */
export function planHeroUrl(inputs: unknown): string | null {
  const sd = (inputs as { siteData?: { townPhoto?: { url?: unknown }; photos?: { url?: unknown }[] } } | null)?.siteData;
  const t = sd?.townPhoto?.url;
  if (typeof t === "string" && t) return t;
  const f = sd?.photos?.[0]?.url;
  return typeof f === "string" && f ? f : null;
}

/** A picture's file key: the last path segment without query (a proxied /configure/<plan>/photo/<hash> = its hash). */
export function pictureFileKey(url: string): string {
  // a Google photo's size rides in its last segment („…AF1Qip…=w1600-h1066”): one picture, one key
  return (url.replace(/&amp;/g, "&").split(/[?#]/)[0]!.split("/").pop() ?? url).replace(/=[swh]\d[\w-]*$/, "");
}

/**
 * THE OWNER'S REFUSED OPENING PICTURES OF A LEAD (coordinator 12-03: „a tulaj által „Rossz főkép”-nek jelölt képfájl annál a
 * leadnél többé nem nyithat”). Every „Főkép” mark of the lead (a taken-back mark is deleted) puts on the lead's list the
 * picture the owner kept marked in the panel; a mark with the tick taken off bans nothing; a mark made before the parts
 * (12-03, no picture kept) bans the opening picture of the plan(s) it was seen on.
 * A mark only about the crop (isCropOnly) bans nothing: the picture stays, its crop changes (fixNotMeasuredWhy). The render
 * gate fails a plan of the lead that opens with one (renderGateFor); the chain's retry then puts the next candidate in its place,
 * through the opening bar. The same for every mark — never a hand swap for one lead. Keys: file keys (pictureFileKey).
 */
export async function ownerRefusedHeroes(leadId: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const marks = await db.selectFrom("fix_mark").select(["categories", "artifact_id", "alt_artifact_id", "seen_in", "created_at"]).where("lead_id", "=", leadId).execute();
  const heroOf = (m: (typeof marks)[number]) => parseCats(m.categories).find((c) => c.k === "hero" && !isCropOnly(c));
  const heroMarks = marks.filter((m) => heroOf(m));
  if (!heroMarks.length) return out;
  const ids = [...new Set(heroMarks.flatMap((m) => [m.artifact_id, m.alt_artifact_id]).filter((x): x is string => typeof x === "string"))];
  const plans = ids.length ? await db.selectFrom("mock_artifact").select(["id", "inputs", "path"]).where("id", "in", ids).execute() : [];
  for (const m of heroMarks) {
    const why = `a tulaj „Rossz főkép”-nek jelölte (${new Date(m.created_at as unknown as string).toISOString().slice(0, 10)})`;
    // the picture the owner kept marked in the panel (the plan's own hero URL) is the refused one…
    const picked = heroOf(m)!.items.filter((it) => /^(https?:|\/)/.test(it));
    for (const it of picked) out.set(pictureFileKey(it), why);
    // a mark made with the parts and the tick taken off: the owner said the picture itself is fine — nothing banned
    if (picked.length || heroOf(m)!.reasons) continue;
    // …a mark made before the parts (no picture kept): the opening picture of the plan(s) it was seen on
    const seen = String(m.seen_in ?? "plan1");
    const on = seen === "plan2" ? [m.alt_artifact_id] : seen === "both" ? [m.artifact_id, m.alt_artifact_id] : [m.artifact_id];
    for (const id of on) {
      const pl = plans.find((x) => x.id === id);
      if (!pl) continue;
      const html = readPage(pl.path);
      for (const u of [planHeroUrl(pl.inputs), html ? pageOpening(html).hero : null]) if (u) out.set(pictureFileKey(u), why);
    }
  }
  return out;
}

/**
 * THE OWNER'S REFUSED GALLERY PICTURES OF A LEAD (12-09, „Javítás alatt” stuck: a „Többi kép” mark had no rule, and a re-plan
 * would put the same pictures back): every picture the owner ticked in a „Többi kép” part of the lead's marks leaves the
 * lead's pages — the generator's photo step drops it before any slot is filled (photoCurate). File keys (pictureFileKey).
 */
export async function ownerRefusedPhotos(leadId: string): Promise<Set<string>> {
  const marks = await db.selectFrom("fix_mark").select(["categories"]).where("lead_id", "=", leadId).execute();
  const out = new Set<string>();
  for (const m of marks)
    for (const c of parseCats(m.categories)) if (c.k === "photos") for (const it of c.items) if (/^(https?:|\/)/.test(it)) out.add(pictureFileKey(it));
  return out;
}

/** The tag of a „Rossz főkép” mark that is about the crop, not the picture. */
export const CROP_TAG = "rossz kivágás";

/** A „Főkép” mark that is only about the phone crop (the picture itself is fine): its codes, or the legacy tag. */
export function isCropOnly(c: Pick<MarkedPart, "tags" | "reasons">): boolean {
  if (c.reasons?.length) return c.reasons.every((r) => r === "hero.crop");
  return c.tags.length > 0 && c.tags.every((t) => t === CROP_TAG);
}

/** A library landscape's file (StockEntry.file, „landscape-upland/landscape-upland-<hash>.jpg”) an URL or page names, or null. */
export function libraryFileIn(s: string | null | undefined): string | null {
  return typeof s === "string" ? (/(landscape-[a-z]+\/landscape-[a-z]+-[0-9a-f]+\.jpe?g)/.exec(s)?.[1] ?? null) : null;
}

/**
 * The reasons of a „Főkép” mark that are about the PICTURE ITSELF (owner 12-06 via the coordinator: „hero.appeal, hero.region,
 * hero.dark, hero.motion, hero.crop”; + the caption / person one) — the title's contrast is about the page, not the picture.
 */
export const LIBRARY_REFUSE_REASONS: ReadonlySet<string> = new Set(["hero.appeal", "hero.region", "hero.dark", "hero.motion", "hero.crop", "hero.text_person"]);

/**
 * THE OWNER'S REFUSED LIBRARY PICTURES, FOR EVERY LEAD (owner 12-06, Vitamin K73, Boldogkőváralja: „ez már
 * 10000000000000000000000 jön a kép, majdnem olyan szar mint a balaton”). A library landscape is one picture shown to many
 * leads: when the owner gives „Hibás” with a picture reason (LIBRARY_REFUSE_REASONS) to a plan that opened on it, the picture
 * leaves the library for every lead — not only for that one (ownerRefusedHeroes stays per lead for own and town photos).
 * Which picture: the library file the mark kept ticked (the panel shows the library hero since 12-06, fixMark.planPhotos);
 * a mark with no picture ticked names the library file its plan(s) opened on at the time of the mark (inputs.baseHeroFile of a
 * plan not re-rendered since — inputs.fileMtime / generated_at not after the mark). A mark that ticked an own or town photo
 * refuses that photo, not a library one. Map: library file → why.
 */
export async function ownerRefusedLibraryHeroes(): Promise<Map<string, string>> {
  const marks = await db.selectFrom("fix_mark").select(["categories", "artifact_id", "alt_artifact_id", "seen_in", "created_at"]).execute();
  const ids = [...new Set(marks.flatMap((m) => [m.artifact_id, m.alt_artifact_id]).filter((x): x is string => typeof x === "string"))];
  const plans = ids.length
    ? await db
        .selectFrom("mock_artifact")
        .select(["id", "generated_at", sql<string | null>`inputs->>'baseHeroFile'`.as("file"), sql<string | null>`inputs->>'fileMtime'`.as("mtime")])
        .where("id", "in", ids)
        .execute()
    : [];
  return refusedLibraryFromMarks(marks as unknown as LibraryMarkRow[], plans as unknown as LibraryPlanRow[]);
}

/** One mark as ownerRefusedLibraryHeroes reads it. */
export interface LibraryMarkRow {
  readonly categories: unknown;
  readonly artifact_id: string | null;
  readonly alt_artifact_id: string | null;
  readonly seen_in: string | null;
  readonly created_at: Date | string;
}
/** One marked plan: its library picture stamp and when its file was rendered. */
export interface LibraryPlanRow {
  readonly id: string;
  readonly generated_at: Date | string;
  readonly file: string | null;
  readonly mtime: string | null;
}

/** The pure reading of ownerRefusedLibraryHeroes (the self-test feeds it rows). */
export function refusedLibraryFromMarks(marks: readonly LibraryMarkRow[], plans: readonly LibraryPlanRow[]): Map<string, string> {
  const out = new Map<string, string>();
  const heroOf = (m: LibraryMarkRow) =>
    parseCats(m.categories).find((c) => c.k === "hero" && (c.reasons?.length ? c.reasons.some((r) => LIBRARY_REFUSE_REASONS.has(r)) : c.tags.length > 0));
  for (const m of marks) {
    const c = heroOf(m);
    if (!c) continue;
    const at = new Date(m.created_at);
    const why = `a tulaj „Rossz főkép”-nek jelölte (${at.toISOString().slice(0, 10)}) — könyvtári kép, minden leadnél kiesik`;
    const picked = c.items.filter((it) => /^(https?:|\/)/.test(it));
    for (const f of picked.map(libraryFileIn)) if (f) out.set(f, why);
    // a mark that ticked a picture refuses that picture (an own or town photo is not a library one)
    if (picked.length) continue;
    const seen = String(m.seen_in ?? "plan1");
    const on = seen === "plan2" ? [m.alt_artifact_id] : seen === "both" ? [m.artifact_id, m.alt_artifact_id] : [m.artifact_id];
    for (const id of on) {
      const pl = plans.find((x) => x.id === id);
      if (!pl?.file) continue;
      // the plan's picture as the owner saw it: not re-rendered after the mark (a later render may open on another picture)
      const renderedAt = pl.mtime != null && Number.isFinite(Number(pl.mtime)) ? Number(pl.mtime) * 1000 : new Date(pl.generated_at).getTime();
      if (renderedAt > at.getTime()) continue;
      out.set(pl.file, why);
    }
  }
  return out;
}

/** The „Főkép” reasons about the picture itself (the crop and the title's contrast are about the page, not the picture). */
export const SHARED_HERO_REASONS: ReadonlySet<string> = new Set(["hero.appeal", "hero.region", "hero.dark", "hero.motion", "hero.text_person"]);

/**
 * THE OWNER'S REFUSED OPENING PICTURES, FOR EVERY LEAD (owner 12-13, ADR-XXXX: „az összes többi terv is menjen javításra”).
 * A town picture is shared by the leads of its town like a library landscape by many: a picture the owner ticked in a „Főkép”
 * mark with a reason about the picture itself (SHARED_HERO_REASONS) opens no lead's plan any more — the leads waiting on the
 * page went to the fixer with the mark (fixMark.markSharedHeroFollowers), the others meet it here, in the render gate.
 * An own photo is one lead's: refusing its file everywhere touches only that lead. Map: file key (pictureFileKey) → why.
 */
export async function ownerRefusedSharedHeroes(): Promise<Map<string, string>> {
  const marks = await db.selectFrom("fix_mark").select(["categories", "created_at"]).execute();
  return refusedSharedFromMarks(marks as unknown as { categories: unknown; created_at: Date | string }[]);
}

/** The pure reading of ownerRefusedSharedHeroes (the self-test feeds it rows). */
export function refusedSharedFromMarks(marks: readonly { readonly categories: unknown; readonly created_at: Date | string }[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of marks) {
    const c = parseCats(m.categories).find((x) => x.k === "hero" && (x.reasons ?? []).some((r) => SHARED_HERO_REASONS.has(r)));
    if (!c) continue;
    const why = `a tulaj „Rossz főkép”-nek jelölte (${new Date(m.created_at).toISOString().slice(0, 10)}) — közös kép, minden leadnél kiesik`;
    for (const it of c.items) if (/^(https?:|\/)/.test(it)) out.set(pictureFileKey(it), why);
  }
  return out;
}
