// RETIRED-TEMPLATE SITES — no visible site runs on a retired template (owner, 2026-12-04:
// „nem azzal van a baj, hogy kép nélkül …, hanem az volt a baj, hogy rossz motort használtunk,
// olyat, ami le van már tiltva” → „igen” to the general rule).
//
// ADR-0423 closed the generation door, ADR-0481 the send and the trial-start doors. A site
// that was ALREADY built on a retired template stayed on it: the Freedom 50 trial (11-24,
// horizontal) got a letter offering the two current plans, the owner never switched, and the
// page kept running on the banned engine. This sweep closes that last door: every live or
// provisioned site whose source mock is on a retired template (or is a recipe-less legacy
// copy) is switched to the lowest-numbered AVAILABLE plan of its own link that is on one of
// the owner's templates — the same switchSitePlan the Kinézet tab uses, so everything the
// tenant edited (texts, contact, modules, prices) carries over and the old plan stays one
// „Visszavonás” away in the log. A site with no such plan is left alone and the house hears
// about it (once a day, not every hour).
//
// Suspended / deactivated sites render nothing to anyone — they are not touched.

import { db } from "../db/client.js";
import { alertHouse } from "../console/houseAlert.js";
import { isPickableTemplate } from "../engine/templates.js";
import { artifactTemplateOf } from "../outreach/templateGate.js";
import { switchSitePlan, tenantPlanSet } from "./planSwitch.js";

/** The actor written to site_plan_switch for a switch this sweep made. */
export const RETIRED_TEMPLATE_ACTOR = "system:retired-template";

/** Site statuses a visitor can see — the ones the sweep moves. */
const VISIBLE_STATUSES = ["live", "provisioned"] as const;

/** The UTC hour the „no current plan” alert is sent in — one mail a day, not one an hour. */
export const NO_PLAN_ALERT_UTC_HOUR = 7;

export interface RetiredSiteMove {
  readonly tenantId: string;
  readonly slug: string | null;
  readonly fromTemplate: string | null;
  readonly to: string | null;
  readonly n: number | null;
  /** Why nothing moved, when nothing did. */
  readonly problem: string | null;
}

export interface RetiredSiteDeps {
  switchPlan(tenantId: string, artifactId: string, actor: string): ReturnType<typeof switchSitePlan>;
  planSet: typeof tenantPlanSet;
  alert(subject: string, text: string): Promise<unknown>;
  now(): Date;
}

const realDeps: RetiredSiteDeps = {
  switchPlan: switchSitePlan,
  planSet: tenantPlanSet,
  alert: (subject, text) => alertHouse({ tag: "retired-template-site", subject, text }),
  now: () => new Date(),
};

/** The visible sites whose source mock is NOT on one of the owner's templates. */
export async function sitesOnRetiredTemplates(): Promise<{ tenantId: string; slug: string | null; template: string | null }[]> {
  const rows = await db
    .selectFrom("site")
    .innerJoin("mock_artifact", "mock_artifact.id", "site.source_artifact_id")
    .select(["site.tenant_id as tenantId", "site.slug as slug", "mock_artifact.inputs as inputs"])
    .where("site.status", "in", [...VISIBLE_STATUSES])
    .execute();
  return rows
    .map((r) => ({ tenantId: r.tenantId, slug: r.slug, template: artifactTemplateOf(r.inputs) }))
    .filter((r) => r.template === null || !isPickableTemplate(r.template));
}

/**
 * Move every visible site off a retired template. `dryRun`: report what would move, change
 * nothing (no switch, no alert).
 */
export async function migrateRetiredTemplateSites(
  opts: { dryRun?: boolean } = {},
  deps: RetiredSiteDeps = realDeps,
): Promise<RetiredSiteMove[]> {
  const out: RetiredSiteMove[] = [];
  for (const s of await sitesOnRetiredTemplates()) {
    const set = await deps.planSet(s.tenantId);
    const target = set?.plans
      .filter((p) => p.available && p.artifactId !== set.currentArtifactId && isPickableTemplate(p.template))
      .sort((a, b) => a.n - b.n)[0];
    if (!target) {
      out.push({ tenantId: s.tenantId, slug: s.slug, fromTemplate: s.template, to: null, n: null, problem: "nincs a linkjén elérhető, jóváhagyott sablonú terv" }); // i18n-exempt: operátori napló
      continue;
    }
    if (opts.dryRun) {
      out.push({ tenantId: s.tenantId, slug: s.slug, fromTemplate: s.template, to: target.artifactId, n: target.n, problem: null });
      continue;
    }
    const r = await deps.switchPlan(s.tenantId, target.artifactId, RETIRED_TEMPLATE_ACTOR);
    out.push(
      r.ok
        ? { tenantId: s.tenantId, slug: s.slug, fromTemplate: s.template, to: r.to, n: r.n, problem: null }
        : { tenantId: s.tenantId, slug: s.slug, fromTemplate: s.template, to: null, n: null, problem: `a váltás nem sikerült (${r.error})` }, // i18n-exempt: operátori napló
    );
  }

  const stuck = out.filter((m) => m.problem);
  if (!opts.dryRun && stuck.length && deps.now().getUTCHours() === NO_PLAN_ALERT_UTC_HOUR) {
    await deps.alert(
      `Citoviso: ${stuck.length} élő oldal kivezetett sablonon maradt`, // i18n-exempt: operátori riasztás
      `Ezek az oldalak kivezetett sablonon futnak, és a gép nem tudta átállítani őket:\n\n` + // i18n-exempt: operátori riasztás
        stuck.map((m) => `- ${m.slug ?? m.tenantId} (${m.fromTemplate ?? "régi HTML-másolat"}): ${m.problem}`).join("\n") + // i18n-exempt: operátori riasztás
        `\n\nTeendő: a leadnek friss, jóváhagyott sablonú terv kell a linkjére; a következő órás kör átállítja.`, // i18n-exempt: operátori riasztás
    );
  }
  return out;
}
