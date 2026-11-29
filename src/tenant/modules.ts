// Tenant-facing module management (ADR-0034). The paying owner sees WHAT the subscription
// includes and can switch modules on/off themselves — instead of the pilot's "write us an
// e-mail" card. Entitlements are the billing truth (module_entitlement); the rendered page
// still comes from the site's recipe, so a newly enabled module shows up on the next
// re-render/publish — the UI says so honestly rather than implying instant layout change.

import { regionOfTenant } from "../payment/orderRegion.js";
import { calendarSyncPortals } from "../country.js";
import { countryOfTenant } from "./siteCountry.js";
import { budapestIsoDay } from "../text/budapestTime.js";
import { db } from "../db/client.js";
import { MODULE_CATALOG, PRESETS, renderableModules, supersederOf, type ModuleGroup } from "../modules.js";
import { getDisabledModules } from "../moduleSales.js";
import { getAnnualFreeMonths, getBaseMonthly, getModulePrice, getPackageAssignment, loadPricing } from "../pricing.js";
import { TIERS, tierHasDomain, tierModules, type Tier } from "../packages.js";

export interface TenantModule {
  readonly id: string;
  readonly label: string;
  /** ADR-0089 shop card: what the module DOES, in the owner's words (catalog copy). */
  readonly publicDesc: string;
  readonly group: ModuleGroup;
  /** Included in the base price and not switchable (the enquiry spine). */
  readonly spine: boolean;
  readonly active: boolean;
  readonly priceMonthly: number;
  /**
   * Id of an active module that REPLACES this one, or null. They share a slot, so
   * the superseded one does not render and is not billed — see supersederOf().
   */
  readonly supersededBy: string | null;
  /** ADR-0080 ③: cancelled — active until the period end, then drops off. */
  readonly cancelAtPeriodEnd: boolean;
  /** ADR-0080 ② (B-opció): live now, first fee on the next renewal invoice. */
  readonly awaitingFirstCharge: boolean;
  /**
   * ADR-0354 ⓑ: on only because the free trial grants it (not bought) — free to the trial's
   * end, then switched off. Never a line on an invoice (Elek3 K1: the success page and the
   * Modulok tab quoted 98 900 Ft/év for a 95 000 Ft purchase). Optional for hand-made fixtures.
   */
  readonly trialGrant?: boolean;
  /**
   * 0126 (owner, 2026-11-05, approved plan modul-lathatosag "A"): owned, but the owner
   * switched it OFF THE GUEST PAGE. Billing, settings and admin screens are untouched —
   * only the guest-facing question (isShownModule / siteShowsModule) changes.
   * Optional for hand-made fixtures; absent = shown.
   */
  readonly hidden?: boolean;
  /**
   * ADR-0515 (7 napos modul-kipróbálás): on BY A TRY through this day ('YYYY-MM-DD', Budapest —
   * the try ends at that day's last instant) — not bought,
   * never on an invoice (isBilledModule), switched off by the hourly tick unless kept.
   * Optional for hand-made fixtures; absent = not a try.
   */
  readonly tryUntil?: string | null;
}

export interface TenantModuleView {
  readonly modules: TenantModule[];
  /** ADR-0443: ISO 4217 of every amount here (the tenant's pricing region). Optional so the
   *  hand-made fixtures that predate it keep compiling; absent = the fixture's HUF. */
  readonly currency?: string;
  readonly baseMonthly: number;
  /** base + every active non-spine module. */
  readonly totalMonthly: number;
  /**
   * Catalog modules the tenant does NOT hold and cannot order right now (sales switched
   * off, ADR-0102 — e.g. the custom e-mail address). They are absent from `modules`, so
   * without this list the shop would claim "everything bought" (Elek2 #14). Optional so
   * hand-made fixtures that predate it keep compiling; absent = none.
   */
  readonly notOrderable?: readonly NotOrderableModule[];
  /**
   * Elek P-3 (2026-10-14): the day the trial grants switch off ('YYYY-MM-DD', Budapest), present
   * only while some module is on by the trial — the Modulok tab says it per row.
   */
  readonly trialUntil?: string | null;
  /**
   * HR dev-próba (2026-11-25): the calendar-sync portals the lodging's country may be told about
   * (country.ts calendarSyncPortals) — the shop's booking description names only these. Absent =
   * no country known (a legacy Hungarian tenant): the catalog wording stays as it always was.
   */
  readonly syncPortals?: readonly string[];
  /**
   * ADR-0515: every module this tenant has EVER tried (module_try) — a module is tried once.
   * Optional for hand-made fixtures; absent = none tried.
   */
  readonly triedIds?: readonly string[];
  /**
   * ADR-0515 (Modulok és díjak „B” §1/§3): the three packages as the tenant's region prices them —
   * lowest first. Optional for hand-made fixtures; absent = no package ladder, no package name.
   */
  readonly packages?: readonly PackageTierView[];
  /** The region's annual free months (annual fee = monthly × (12 − this)). Optional for fixtures. */
  readonly annualFreeMonths?: number;
}

/** One package of the ladder (ADR-0360 assignment, this tenant's region prices). */
export interface PackageTierView {
  readonly tier: Tier;
  /** Owner-facing name (Hungarian source, rendered through T()). */
  readonly label: string;
  /** Module ids the package carries (own + inherited), spine included, domain excluded. */
  readonly modules: readonly string[];
  /** The package carries the own domain as package content. */
  readonly domain: boolean;
}

/**
 * The package the tenant's modules make up: the LARGEST package whose every orderable module
 * the tenant owns; whatever it owns beyond that is „külön”. None complete → null (the view
 * says „Egyedi összeállítás”). A module the tenant cannot order (not in `orderable`) never
 * counts against a package — it could not have been bought.
 */
export function packageOf(
  packages: readonly PackageTierView[],
  owned: ReadonlySet<string>,
  orderable: ReadonlySet<string>,
): { readonly tier: PackageTierView | null; readonly extras: readonly string[] } {
  const full = [...packages]
    .reverse()
    .find((p) => p.modules.every((id) => owned.has(id) || !orderable.has(id)));
  const inPkg = new Set(full?.modules ?? []);
  return { tier: full ?? null, extras: [...owned].filter((id) => !inPkg.has(id)) };
}

/** A module the shop cannot offer right now — named, so its absence is explained. */
export interface NotOrderableModule {
  readonly id: string;
  readonly label: string;
  /**
   * The tenant's free trial was continued: a trial grants every non-retired module
   * (trialModuleIds), so this one WAS on during the trial and went off with the payment.
   */
  readonly heldInTrial: boolean;
}

/**
 * Which catalog modules are hidden from this tenant's shop because their sale is
 * switched off — and the tenant does not hold them. Same filter getTenantModules()
 * applies (spine, one-off and retired modules are never shop items, so never listed).
 */
export function notOrderableModules(
  activeIds: Iterable<string>,
  disabledSales: Iterable<string>,
  heldInTrial: boolean,
): NotOrderableModule[] {
  const active = new Set(activeIds);
  const disabled = new Set(disabledSales);
  return MODULE_CATALOG.filter(
    (m) => !m.spine && m.billing !== "once" && !m.retired && disabled.has(m.id) && !active.has(m.id),
  ).map((m) => ({ id: m.id, label: m.publicLabel, heldInTrial }));
}

/**
 * The module counts the admin prints — ONE definition for every place (Elek2 #15).
 *
 * Measured with three copies: the sidebar said „11 modul aktív", the Teendők header
 * „11 modul · 10 számlázott" and the Modulok tab „11 modul él az oldalán" right below
 * „Aktív az oldalán mind a 10 modul". The 11 counted the superseded spine row, which
 * does NOT render (the booking module occupies its slot). „Live" therefore means
 * isRenderedModule(), „billed" means isBilledModule(); `listed` is only the row count of
 * „Az én moduljaim", which also shows the superseded row (greyed, „nem számítjuk").
 */
export interface ModuleCounts {
  /** Rows in „Az én moduljaim" — every active module, a superseded one included. */
  readonly listed: number;
  /** Modules that appear on the guest's page. */
  readonly live: number;
  /** Modules that are a line on the next invoice. */
  readonly billed: number;
}

export function moduleCounts(mv: Pick<TenantModuleView, "modules">): ModuleCounts {
  return {
    listed: mv.modules.filter((m) => m.active).length,
    // „Live" = what the GUEST sees — a module the owner hid is owned, not live.
    live: shownModuleIds(mv).size,
    billed: mv.modules.filter(isBilledModule).length,
  };
}

/**
 * Is this module a line on the NEXT invoice?
 *
 * ⛔ ONE definition, because three places used to answer it and two of them were
 * wrong. "Billed" is not "active": the spine rides in the base fee, a superseded
 * module renders nothing (charging for it would be charging for nothing), a module
 * cancelled for the period end is still live but will not be re-invoiced, and a
 * one-off product is not a recurring line at all.
 *
 * Measured 2026-09-12 with those copies out of sync: the Modulok summary said
 * 60 700 Ft while "Következő számla" said 53 800 Ft on the SAME screen, and the
 * Áttekintés tile counted 6 billed modules against the summary's 5. Anything that
 * needs this answer calls THIS function.
 */
export function isBilledModule(m: TenantModule): boolean {
  return (
    m.active &&
    !m.spine &&
    !m.supersededBy &&
    !m.cancelAtPeriodEnd &&
    !m.trialGrant &&
    !m.tryUntil &&
    MODULE_CATALOG.some((c) => c.id === m.id && c.billing !== "once")
  );
}

/**
 * Which `moduleContentFor()` fields actually got content.
 *
 * ⛔ A SET OF FIELD NAMES, not the ModuleContent object: importing the editor's type
 * here would be circular (the editor imports getTenantModules from this file), and
 * casting the interface to an index signature is the kind of `as unknown as` that
 * hides a real mismatch. Build it with filledContentFields() below.
 */
export type FilledContentFields = ReadonlySet<string>;

/**
 * The fields a `moduleContentFor()` result actually filled.
 *
 * A field is only ever set when the module produced something (`if (items.length)
 * out.poi = items`), so presence IS the renderer's own "will this show up" answer.
 * The undefined-filter is belt-and-braces for anyone who later writes a key
 * unconditionally — an explicitly-undefined key must not read as content.
 */
export function filledContentFields(content: object): FilledContentFields {
  return new Set(
    Object.entries(content)
      .filter(([, v]) => v !== undefined)
      .map(([k]) => k),
  );
}

/**
 * Modules with a REAL empty state, paired with the ModuleContent field that proves it.
 *
 * ⛔ THE PAIR IS EXPLICIT ON PURPOSE. Module id and content field happen to match for
 * all five today, but the mapping is NOT guaranteed: `usp` writes its items into the
 * template's highlights (weave), so an empty `usp` field does not mean the tenant sees
 * nothing — which is exactly why usp is NOT on this list. Deriving the field from the
 * id would have silently added it.
 *
 * ⛔ FOUR MODULES ARE DELIBERATELY ABSENT because they always render something, so
 * "empty" is not a state they can be in and a to-do row would be a false alarm:
 * `booking` (sample calendar fallback), `location` (renders from geo or the address),
 * `reviews` (pending block when there are no reviews yet), `enquiry` (spine).
 * `gallery` is absent too — its content is the photo list, which the Fotók to-do
 * already covers.
 */
const EMPTIABLE_MODULES: ReadonlyArray<readonly [moduleId: string, contentField: string]> = [
  ["pricing", "pricing"],
  ["poi", "poi"],
  ["hours", "hours"],
  ["amenities", "amenities"],
  ["rooms", "rooms"],
];

/**
 * Modules the tenant PAYS for that put nothing on the live page.
 *
 * The measured hole (2026-09-21, on the owner's own tenant): three modules were bought
 * for 14 775 Ft; `booking` had content and rendered, `pricing` and `poi` were empty and
 * therefore absent from the live HTML entirely — "Árak" and "A környéken" each appeared
 * 0 times on the published page. Nothing in the admin said so: the Teendők list only
 * ever spoke about photos, intro text and publication.
 *
 * ⛔ THE EMPTINESS TEST IS THE RENDERER'S OWN: we read the very `moduleContentFor()`
 * output the page is built from, not a second heuristic like "is there a
 * site_module_config row". A config row can exist with an empty items array, and the
 * renderer would still show nothing — a guard asking the other question would have
 * passed while the customer saw a blank.
 */
export function paidButEmptyModules(
  mv: TenantModuleView,
  filled: FilledContentFields,
): readonly TenantModule[] {
  return mv.modules.filter((m) => {
    const pair = EMPTIABLE_MODULES.find(([id]) => id === m.id);
    if (!pair) return false;
    // Billed, not merely active: a superseded or cancelled module is not something
    // the tenant is paying for right now, so it must not be dunned about.
    // A trial-granted module is not billed (Elek3 K1), but the trialist HOLDS it and the
    // page shows it — its empty content is still a to-do; only the money flag is ignored.
    return isBilledModule({ ...m, trialGrant: false }) && !filled.has(pair[1]);
  });
}

/** The full catalog with this tenant's active flags + current prices. */
export async function getTenantModules(
  tenantId: string,
  /** A guard's fixture money context; product callers omit it (the tenant's own region). */
  fixtureMoney?: { readonly region: string; readonly currency: string },
): Promise<TenantModuleView> {
  await loadPricing();
  // ADR-0443: the tenant's own pricing region — every price below is in its currency.
  const { region, currency } = fixtureMoney ?? (await regionOfTenant(tenantId));
  const disabledSales = await getDisabledModules();
  const rows = await db
    .selectFrom("module_entitlement")
    .select(["module", "active", "cancel_at_period_end", "awaiting_first_charge", "trial_grant", "hidden_at", "try_until"])
    .where("tenant_id", "=", tenantId)
    .execute();
  // ADR-0515: modules on by a 7-day try — keyed to their last day (Budapest).
  const tryUntilOf = new Map(
    rows
      .filter((r) => r.active && r.try_until)
      .map((r) => [r.module, budapestIsoDay(new Date(r.try_until as unknown as string))] as const),
  );
  const trialGrantIds = new Set(rows.filter((r) => r.active && r.trial_grant).map((r) => r.module));
  const activeIds = new Set(rows.filter((r) => r.active).map((r) => r.module));
  const cancelIds = new Set(
    rows.filter((r) => r.active && r.cancel_at_period_end).map((r) => r.module),
  );
  const awaitingIds = new Set(
    rows.filter((r) => r.active && r.awaiting_first_charge).map((r) => r.module),
  );
  const hiddenIds = new Set(
    rows.filter((r) => r.active && r.hidden_at && isHideableModule(r.module)).map((r) => r.module),
  );

  // Everything currently switched on, spine included — the input for supersession.
  const effectiveIds = new Set<string>(activeIds);
  for (const m of MODULE_CATALOG) if (m.spine) effectiveIds.add(m.id);

  // One-time/tenant-only modules (ADR-0063: multilang) are NOT in this toggle
  // list: toggling here is free, but a 'once' module is activated by a PAID
  // generation on its own dedicated admin surface.
  // Module-sales switch (owner decree 2026-09-06): a disabled module is hidden
  // from the tenant UNLESS they already hold it (existing subscriptions keep
  // running and stay manageable — the decree blocks NEW sales only).
  // A `retired` module (src/modules.ts: taken off the shelf) follows the SAME rule:
  // measured 2026-09-28, the retired newsletter stood in the tenant shop with its own
  // "Hozzáadom" button at 490 Ft/hó — the flag was honoured everywhere except here.
  const modules: TenantModule[] = MODULE_CATALOG.filter(
    (m) =>
      m.billing !== "once" &&
      (m.spine || activeIds.has(m.id) || (!disabledSales.has(m.id) && !m.retired)),
  ).map((m) => ({
    id: m.id,
    label: m.publicLabel,
    publicDesc: m.publicDesc,
    group: m.group,
    spine: Boolean(m.spine),
    // The spine (enquiry) is always on — it is the conversion backbone, in the base
    // price — UNLESS a bought module replaces it (booking takes over its slot).
    active: Boolean(m.spine) || activeIds.has(m.id),
    priceMonthly: getModulePrice(m.id, region),
    supersededBy: supersederOf(m.id, effectiveIds),
    cancelAtPeriodEnd: cancelIds.has(m.id),
    awaitingFirstCharge: awaitingIds.has(m.id),
    trialGrant: trialGrantIds.has(m.id),
    hidden: hiddenIds.has(m.id),
    tryUntil: tryUntilOf.get(m.id) ?? null,
  }));
  const baseMonthly = getBaseMonthly(region);
  // A replaced module is never billed: the page cannot show it, so charging for it
  // would be selling nothing.
  // A trial-granted module is not paid for either (ADR-0354 ⓑ, Elek3 K1).
  const totalMonthly = modules
    .filter((m) => m.active && !m.spine && !m.supersededBy && !m.trialGrant && !m.tryUntil)
    .reduce((sum, m) => sum + m.priceMonthly, baseMonthly);
  // Elek2 #14: an unsellable module the tenant had during a continued trial must not
  // vanish without a word. Only asked when there IS such a module (one cheap read).
  let notOrderable = notOrderableModules(activeIds, disabledSales, false);
  if (notOrderable.length) {
    const trial = await db
      .selectFrom("free_trial")
      .select("status")
      .where("tenant_id", "=", tenantId)
      .where("status", "=", "converted")
      .executeTakeFirst();
    if (trial) notOrderable = notOrderable.map((m) => ({ ...m, heldInTrial: true }));
  }
  // Elek P-3: when the trial's modules stop — read only when there is one to name.
  let trialUntil: string | null = null;
  if (trialGrantIds.size) {
    const t = await db.selectFrom("free_trial").select("trial_until").where("tenant_id", "=", tenantId).executeTakeFirst();
    if (t?.trial_until) trialUntil = budapestIsoDay(new Date(t.trial_until as unknown as string));
  }
  const country = await countryOfTenant(tenantId);
  const triedIds = (
    await db.selectFrom("module_try").select("module").where("tenant_id", "=", tenantId).execute()
  ).map((r) => r.module);
  const assignment = getPackageAssignment();
  const spineIds = MODULE_CATALOG.filter((m) => m.spine).map((m) => m.id);
  const packages: PackageTierView[] = TIERS.map((t) => ({
    tier: t,
    // The catalog's own preset label (harvested for Bábel there) — never a second copy here.
    label: PRESETS.find((p) => p.id === t)?.label ?? t,
    modules: [...new Set([...spineIds, ...tierModules(assignment, t)])],
    domain: tierHasDomain(assignment, t),
  }));
  return {
    modules,
    currency,
    packages,
    annualFreeMonths: getAnnualFreeMonths(region),
    baseMonthly,
    totalMonthly,
    notOrderable,
    trialUntil,
    triedIds,
    ...(country ? { syncPortals: calendarSyncPortals(country.iso2) } : {}),
  };
}

/**
 * Is this module LIVE on the guest's page — i.e. may its content leave the building?
 *
 * ⛔ ONE definition, for the same reason isBilledModule() above has one. "Rendered" is
 * not "active": a superseded module shares its slot with the module that replaced it,
 * so it shows nothing. A cancelled-for-the-period-end module IS still rendered — the
 * tenant paid for it until the renewal date, and gating it the moment they click
 * "lemondom" would take away what they already bought.
 *
 * Measured 2026-09-21 (ADR-0192 ②) with this question answered in ONE place only (the
 * renderer): `/api/foglaltsag` and createBookingRequest never asked it, so a tenant who
 * cancelled `pricing` had the price vanish from the PAGE while the booking widget kept
 * calculating and the request froze an 84 000 Ft quote into the guest's mail. Anything
 * that needs this answer calls THIS function.
 */
export function isRenderedModule(m: TenantModule): boolean {
  return m.active && !m.supersededBy;
}

/**
 * Can the owner switch this module off the guest page (0126)? Only a module with its own
 * place on the page: not the spine (the enquiry form is the page's way in), not a one-off
 * product, not a module without a page anchor (the e-mail address).
 */
export function isHideableModule(id: string): boolean {
  const m = MODULE_CATALOG.find((x) => x.id === id);
  return Boolean(m && !m.spine && m.billing !== "once" && m.domType);
}

/**
 * The modules the GUEST sees (0126). ⛔ ONE definition for every guest-facing reader — the
 * renderer, the availability/price JSON, the booking quote — while the ADMIN keeps asking
 * isRenderedModule ("does the owner have it?"), so a hidden module's settings stay open.
 *
 * Supersession is re-derived over the shown set on purpose: a HIDDEN booking module gives
 * its slot back to the enquiry form, exactly as an unbought one does — otherwise the page
 * would lose both and the guest could not reach the owner at all.
 */
export function shownModuleIds(mv: Pick<TenantModuleView, "modules">): Set<string> {
  return new Set(
    renderableModules(mv.modules.filter((m) => m.active && !m.hidden).map((m) => m.id)),
  );
}

/** shownModuleIds() asked by tenant + module id. */
export async function tenantShowsModule(tenantId: string, moduleId: string): Promise<boolean> {
  return shownModuleIds(await getTenantModules(tenantId)).has(moduleId);
}

/**
 * shownModuleIds() asked by site — for the guest-facing readers that only know the site
 * (the availability/price JSON, the booking quote, the price-gap reminder).
 */
export async function siteShowsModule(siteId: string, moduleId: string): Promise<boolean> {
  const row = await db.selectFrom("site").select("tenant_id").where("id", "=", siteId).executeTakeFirst();
  return row ? tenantShowsModule(row.tenant_id, moduleId) : false;
}

/**
 * Show or hide an OWNED module on the guest page (0126). Returns false — and writes
 * nothing — for a module the tenant does not hold or that cannot be hidden. Billing
 * columns are never touched here.
 */
export async function setModuleHidden(
  tenantId: string,
  moduleId: string,
  hidden: boolean,
  by: string,
): Promise<boolean> {
  if (!isHideableModule(moduleId)) return false;
  const r = await db
    .updateTable("module_entitlement")
    .set(hidden ? { hidden_at: new Date().toISOString(), hidden_by: by } : { hidden_at: null, hidden_by: null })
    .where("tenant_id", "=", tenantId)
    .where("module", "=", moduleId)
    .where("active", "=", true)
    .executeTakeFirst();
  return Number(r.numUpdatedRows ?? 0) > 0;
}

/** isRenderedModule() asked by tenant + module id. */
export async function tenantRendersModule(tenantId: string, moduleId: string): Promise<boolean> {
  const mv = await getTenantModules(tenantId);
  const m = mv.modules.find((x) => x.id === moduleId);
  return Boolean(m && isRenderedModule(m));
}

/**
 * The same question asked from a SITE id — the public surfaces (availability endpoint,
 * booking request) only ever know which site they serve, and resolving the tenant at
 * each call site is exactly how the second, divergent copy gets written.
 */
export async function siteRendersModule(siteId: string, moduleId: string): Promise<boolean> {
  const row = await db
    .selectFrom("site")
    .select("tenant_id")
    .where("id", "=", siteId)
    .executeTakeFirst();
  return row ? tenantRendersModule(row.tenant_id, moduleId) : false;
}

/**
 * Apply the tenant's module selection. `wanted` = module ids the owner wants active; every
 * other catalog module is deactivated. The spine is never touched. Unknown ids are ignored
 * (the catalog is the single source of truth). Idempotent.
 */
export async function setTenantModules(tenantId: string, wanted: string[]): Promise<void> {
  const want = new Set(wanted.filter((id) => MODULE_CATALOG.some((m) => m.id === id)));
  for (const m of MODULE_CATALOG) {
    if (m.spine) continue; // always-on, never billed separately
    // ADR-0063: a 'once' module's entitlement is written by the PAID generation
    // flow only — this free toggle path must never grant or revoke it.
    if (m.billing === "once") continue;
    const active = want.has(m.id);
    await db
      .insertInto("module_entitlement")
      .values({ tenant_id: tenantId, module: m.id, active })
      .onConflict((oc) => oc.columns(["tenant_id", "module"]).doUpdateSet({ active }))
      .execute();
  }
}
