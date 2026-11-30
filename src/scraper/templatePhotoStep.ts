// THE STORED TEMPLATE PICTURES COME OFF (quality colleague via the coordinator, 2026-11-30 — templatePhotos.ts has the
// rule). The gatherers now drop a portal's offer slider / banner / header frame and a picture repeated over several
// lodgings' pages, but the leads read before that still hold them (measured on prod 11-30: 46 advertising pictures on
// 16 leads, 12 portal slider / header pictures, and template files — flags, placeholders — on 8–43 leads' pages each).
// The chain's timer takes them off, a few leads a firing: the pictures leave every stored profile of the lead, the
// material is recomputed (the own-photo count follows), and the lead's live plans that SHOW one of them are made again
// from the same words (chainSupply.regenerateRow / regenerateLeadPlans — the row goes back to the machine gate; the
// old plans are retired, never deleted). A lead whose link was ever sent is left as it is (§I). One sweep per lead and
// rule version (raw.templatePhotoSweep.v), $0.

import { sql } from "kysely";
import { db } from "../db/client.js";
import { buildMaterial } from "./enrichMaterial.js";
import { photosOnOtherLeads } from "./attachPhotoLinks.js";
import { twinBrands } from "./sources/portalListing.js";
import { AD_IMAGE_SQL, REPEAT_KEY_SQL_OF, REPEAT_LEADS, REPEAT_PAGES, SLIDER_IMAGE_SQL, imagePath, isTemplateImage, repeatKey } from "./templatePhotos.js";
import { leadCountryConfig } from "../country.js";
import { getRegion, loadRegions } from "./regions.js";
import type { PortalProfile, QualifiedLead } from "./types.js";

/** The rule's version: a lead swept under an older one is looked at again. */
export const TEMPLATE_SWEEP_VERSION = 1;
/** Leads looked at per firing at most (each may regenerate two plans). */
export const TEMPLATE_SWEEPS_PER_FIRING = 6;

export interface TemplateSweepResult {
  readonly looked: number;
  readonly cleaned: number;
  readonly removed: number;
  readonly regenerated: number;
  readonly failed: number;
}

/** The photo identity in SQL — the same as portalPhotos.portalPhotoIdentity for a normal URL (lower-case path, no query). */
const IDENT_SQL = sql`lower(regexp_replace(split_part(ph->>'url', '?', 1), '^[a-z]+://[^/]+', '', 'i'))`;
const KEY_SQL = sql.raw(REPEAT_KEY_SQL_OF("ph->>'url'"));
const PHOTOS_OF = sql`lead l
  cross join lateral jsonb_array_elements(case when jsonb_typeof(l.raw->'portalProfiles') = 'array' then l.raw->'portalProfiles' else '[]'::jsonb end) p
  cross join lateral jsonb_array_elements(case when jsonb_typeof(p->'photos') = 'array' then p->'photos' else '[]'::jsonb end) ph`;

/** The pictures repeated over ≥ 2 different leads' different pages (repeatKey → leads, pages), one scan. */
async function repeated(): Promise<Map<string, { leads: number; pages: number }>> {
  const r = await sql<{ ident: string; leads: number; pages: number }>`
    select ${KEY_SQL} as ident, count(distinct l.id)::int as leads, count(distinct p->>'url')::int as pages from ${PHOTOS_OF}
     where ${IDENT_SQL} like '/%'
     group by 1 having count(distinct l.id) >= 2 and count(distinct p->>'url') >= 2`.execute(db);
  return new Map(r.rows.map((x) => [x.ident, { leads: x.leads, pages: x.pages }]));
}

/** Leads holding a picture the rule removes, not yet swept under this version, never contacted. */
async function candidates(limit: number, rep2: readonly string[]): Promise<string[]> {
  const r = await sql<{ id: string }>`
    select distinct l.id from ${PHOTOS_OF}
     where coalesce((l.raw->'templatePhotoSweep'->>'v')::int, 0) < ${TEMPLATE_SWEEP_VERSION}
       and l.lifecycle_status not in ('disqualified', 'terminated')
       and not exists (select 1 from prospect pr where pr.lead_id = l.id
                        and (pr.sent_at is not null or pr.email_sent_at is not null or pr.sms_sent_at is not null or pr.mms_sent_at is not null))
       and (${IDENT_SQL} ~* ${AD_IMAGE_SQL}
            or (coalesce(p->>'portal', '') <> 'own_site' and ${IDENT_SQL} ~* ${SLIDER_IMAGE_SQL})
            or ${KEY_SQL} = any(${rep2 as string[]}))
     limit ${limit}`.execute(db);
  return r.rows.map((x) => x.id);
}

/** Mark the lead swept (what came of it), so it is not looked at again under this version. */
async function mark(leadId: string, m: Record<string, unknown>): Promise<void> {
  await db
    .updateTable("lead as l")
    .set({ raw: sql`jsonb_set(coalesce(l.raw, '{}'::jsonb), '{templatePhotoSweep}', ${JSON.stringify({ v: TEMPLATE_SWEEP_VERSION, ...m })}::jsonb)` as never })
    .where("l.id", "=", leadId)
    .execute();
}

/**
 * One firing. `regenerateRow` (a lead with a held / queued row) and `regenerateLead` (a lead whose plans have no row
 * yet) are injected — chainSupply's, so the scraper layer does not import the generator.
 */
export async function templatePhotoStep(
  budgetMs: number,
  regenerateRow: (dispatchId: string) => Promise<{ ok: boolean }>,
  regenerateLead: (leadId: string) => Promise<{ ok: boolean }>,
  limit = TEMPLATE_SWEEPS_PER_FIRING,
): Promise<TemplateSweepResult> {
  const started = Date.now();
  let looked = 0;
  let cleaned = 0;
  let removed = 0;
  let regenerated = 0;
  let failed = 0;
  const rep = await repeated();
  const rep2 = new Set(rep.keys());
  const rep3 = new Set([...rep].filter(([, n]) => n.leads >= REPEAT_LEADS && n.pages >= REPEAT_PAGES).map(([k]) => k));
  const ids = await candidates(limit, [...rep2]);
  if (!ids.length) return { looked, cleaned, removed, regenerated, failed };
  await loadRegions(true);
  for (const leadId of ids) {
    if (Date.now() - started > budgetMs) break;
    looked++;
    const at = new Date().toISOString();
    const row = await db.selectFrom("lead").select(["raw"]).where("id", "=", leadId).executeTakeFirst();
    const raw = (typeof row?.raw === "string" ? JSON.parse(row.raw) : row?.raw) as (QualifiedLead & { portalProfiles?: PortalProfile[] }) | undefined;
    if (!raw || !Array.isArray(raw.portalProfiles)) {
      await mark(leadId, { at, removed: 0, note: "nincs tárolt profil" });
      continue;
    }
    // ③ near: a picture a non-twin neighbour holds too (the same test the link pull uses)
    let iso: string | null = null;
    try {
      iso = leadCountryConfig(raw, getRegion(raw.region))?.iso2 ?? null;
    } catch {
      iso = null;
    }
    const all = raw.portalProfiles.flatMap((p) => (Array.isArray(p.photos) ? p.photos.map((ph) => ph.url) : []));
    const near = (await photosOnOtherLeads(leadId, all, twinBrands(raw.name, raw.city, iso), raw, iso).catch(() => ({ ids: new Set<string>() }))).ids;
    const gone = new Set<string>();
    const profiles = raw.portalProfiles.map((p) => {
      if (!Array.isArray(p.photos)) return p;
      const own = p.portal === "own_site";
      const keep = p.photos.filter((ph) => {
        const id = imagePath(ph.url);
        const key = repeatKey(ph.url);
        const out = isTemplateImage(ph.url, own) || rep3.has(key) || (rep2.has(key) && near.has(id));
        if (out) gone.add(id);
        return !out;
      });
      return keep.length === p.photos.length ? p : { ...p, photos: keep };
    });
    if (!gone.size) {
      await mark(leadId, { at, removed: 0 });
      continue;
    }
    let after = { ...raw, portalProfiles: profiles } as QualifiedLead;
    after = { ...after, material: buildMaterial(after, raw.material?.streetView ?? false) } as QualifiedLead;
    await db
      .updateTable("lead")
      .set({ raw: sql`${JSON.stringify({ ...after, templatePhotoSweep: { v: TEMPLATE_SWEEP_VERSION, at, removed: gone.size } })}::jsonb` as never })
      .where("id", "=", leadId)
      .execute();
    cleaned++;
    removed += gone.size;
    // the live plans that SHOW a removed picture are made again (same words, the photo set as it is now)
    const plans = await db
      .selectFrom("mock_artifact")
      .select(["id", sql<unknown>`inputs->'siteData'->'photos'`.as("photos")])
      .where("lead_id", "=", leadId)
      .where("status", "<>", "rejected")
      .execute();
    const shows = plans.some((m) => Array.isArray(m.photos) && (m.photos as { url?: string }[]).some((ph) => ph?.url && gone.has(imagePath(ph.url))));
    if (!shows) continue;
    const d = await db.selectFrom("outreach_dispatch").select(["id", "status"]).where("lead_id", "=", leadId).executeTakeFirst();
    if (d && d.status !== "held" && d.status !== "queued") continue; // sent / cancelled: left as it is
    const g = await (d ? regenerateRow(d.id) : regenerateLead(leadId)).catch(() => ({ ok: false }));
    if (g.ok) regenerated++;
    else failed++;
  }
  return { looked, cleaned, removed, regenerated, failed };
}
