// The owner's refused opening pictures of a lead (ADR-0561, coordinator 12-03) and the page readings they rest on — kept
// apart from ./fixMark.ts so the render gate can load them without the ADR reading (_planning) the fixer's side does.

import { readFileSync } from "node:fs";
import path from "node:path";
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

/** The tag of a „Rossz főkép” mark that is about the crop, not the picture. */
export const CROP_TAG = "rossz kivágás";

/** A „Főkép” mark that is only about the phone crop (the picture itself is fine): its codes, or the legacy tag. */
export function isCropOnly(c: Pick<MarkedPart, "tags" | "reasons">): boolean {
  if (c.reasons?.length) return c.reasons.every((r) => r === "hero.crop");
  return c.tags.length > 0 && c.tags.every((t) => t === CROP_TAG);
}
