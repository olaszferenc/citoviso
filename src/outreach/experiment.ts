// KÍSÉRLET-MOTOR — the cold letter's variants, chosen by Thompson sampling
// (ADR-0462 kiserlet-motor-hideg-megkereses, brief kiserlet-motor-20261121 ①③).
//
// Every cold letter carries ONE variant of each dimension (subject · first_line · sender ·
// body_style · image), recorded per prospect in `outreach_send_variant`. The catalog is
// `outreach_variant`; the control of each dimension is TODAY'S letter and carries no text, so
// with only the controls enabled (the state this lands in) every letter is byte for byte what
// it was — the engine only starts LABELLING and MEASURING.
//
// The day's cap is split among the ENABLED variants of a dimension once per Budapest day:
//   P(best) under Beta(opens72 + 1, mature − opens72 + 1)  — 72-hour link open (mock_view, no
//   bots, the e-mail's own `?e` letter) is the primary goal; the 24-hour mail open (email_open)
//   is reported apart, it does not steer;
//   floor: every enabled variant gets ≥ floorPct of the cap (exploration never stops);
//   each send then takes the variant furthest below its share of today's cap.
// Guard (once a day, before the split): ≥ minSends letters and an unsubscribe rate above the
// CONTROL's own rate + unsubMargin (coordinator 2026-11-21: relative, because the measured baseline
// is 1.2% — an absolute 0.5% would drop every candidate), or a complaint-worded reply → the variant
// is DISABLED, logged and the house is alerted. Until the control itself has minSends letters the
// unsubscribe rule does not judge (no baseline). The control is never disabled by the machine — it
// is the letter the owner already runs; it alerts only (complaint, or above controlAlertMax).
//
// ⛔ No variant bypasses a gate: the send path judges the FINISHED letter (subject + the visible
// first line + the body) with the §C gate after the variant is applied, and falls back to the
// control on a FLAG (sendBatch.ts). The tényhűség gate (Vera's verdict) is on the mock and the
// body, which no variant changes.
//
// Only Hungarian letters take part: the variant wording lives in the catalog in Hungarian, and a
// foreign letter goes out wholly in its own language (ADR-0456) — it always gets the control and
// is not recorded.

import { variantSendDeliveredSql } from "./delivered.js";
import { sql } from "kysely";
import { db } from "../db/client.js";
import { getSetting, setSetting } from "../console/appSettings.js";
import { alertHouse } from "../console/houseAlert.js";
import { config } from "../config.js";
import { budapestIsoDay, budapestMidnight } from "../text/budapestTime.js";
import type { ExperimentDimension } from "../db/schema.js";
import { personalSenderName, portalLetterTexts, priceSentence, subjectIsThisYours, type PortalLetter } from "./experimentCopy.js";
import { T } from "../i18n/mail.js";
import { isSenderArm, SENDER_ARMS, type SenderArm } from "./countrySender.js";
import { collectFallbacks } from "../i18n/packs.js";

// The „sender” dimension is NOT in the Thompson split. Owner 2026-12-06 retired it (every From = the country's
// person); owner 2026-12-11 („mérjünk: mostantól fele - fele menjen országos egyedi név és citoviso. Hátha van
// eltérés”) brought it back as a FIXED 50/50 measurement of two new arms (countrySender.ts SENDER_ARMS, migration
// 0188): drawn once per lead (leadSenderArm), recorded with the first letter, reported apart (experimentReport.ts).
// The pre-12-06 rows (control, szemelyes, …) stay in the DB for history, nothing assigns or reports them.
export const DIMENSIONS: readonly ExperimentDimension[] = ["subject", "first_line", "body_style", "image", "price_line"];
export const CONTROL_KEY = "control";
/** The order assignVariants decides the dimensions in (body_style first — the others depend on it). */
const ASSIGN_ORDER: readonly ExperimentDimension[] = ["body_style", "subject", "first_line", "image", "price_line"];
export const EXPERIMENT_SETTING_KEY = "outreach_experiment";

export interface ExperimentSettings {
  /** Exploration floor: every enabled variant gets at least this share of the day's cap. */
  readonly floorPct: number;
  /** The guard judges a variant only after this many letters. */
  readonly minSends: number;
  /** A variant is disabled when its unsubscribe rate exceeds the control's by more than this (0.005 = 0.5 point). */
  readonly unsubMargin: number;
  /** The control alerts (never disabled) above this absolute unsubscribe rate (0.02 = 2 %; measured baseline 1.2 %). */
  readonly controlAlertMax: number;
}

export const DEFAULT_EXPERIMENT: ExperimentSettings = { floorPct: 10, minSends: 100, unsubMargin: 0.005, controlAlertMax: 0.02 };

/** The day's split, stored once per Budapest day. */
export interface DailyPlan {
  readonly day: string;
  readonly cap: number;
  readonly shares: Readonly<Record<string, Readonly<Record<string, number>>>>;
}

interface StoredExperiment extends Partial<ExperimentSettings> {
  plan?: DailyPlan;
  /** "dimension:key:day" of control alerts already sent (one per day). */
  alerted?: string[];
}

// ── pure core (scripts/experiment-selftest.mts fixes these) ───────────────────────────────

/** Deterministic 32-bit seed from a string (FNV-1a). */
export function seedOf(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** mulberry32 — a small seeded PRNG in [0, 1). */
export function rngOf(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(rng: () => number): number {
  // Box–Muller; 1 − u keeps log away from 0.
  const u = 1 - rng();
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Gamma(shape, 1) by Marsaglia–Tsang (shape ≥ 1; Beta parameters here are always ≥ 1). */
function gamma(shape: number, rng: () => number): number {
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number;
    let v: number;
    do {
      x = normal(rng);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = rng();
    if (u < 1 - 0.0331 * x ** 4) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

export function sampleBeta(a: number, b: number, rng: () => number): number {
  const x = gamma(a, rng);
  const y = gamma(b, rng);
  return x / (x + y);
}

export interface ArmStat {
  readonly key: string;
  /** Letters old enough to be judged (≥ 72 h). */
  readonly trials: number;
  /** Of those, opened by link within 72 h. */
  readonly successes: number;
}

/** P(best) per arm by Monte-Carlo Thompson draws. */
export function thompsonShares(arms: readonly ArmStat[], rng: () => number, draws = 4000): Record<string, number> {
  const wins: Record<string, number> = Object.fromEntries(arms.map((a) => [a.key, 0]));
  if (arms.length === 0) return wins;
  if (arms.length === 1) return { [arms[0].key]: 1 };
  for (let i = 0; i < draws; i++) {
    let best = "";
    let bestV = -1;
    for (const a of arms) {
      const s = Math.max(0, Math.min(a.successes, a.trials));
      const v = sampleBeta(s + 1, a.trials - s + 1, rng);
      if (v > bestV) {
        bestV = v;
        best = a.key;
      }
    }
    wins[best]++;
  }
  for (const k of Object.keys(wins)) wins[k] /= draws;
  return wins;
}

/**
 * Lift every share to ≥ floor and rescale the rest (water-filling). When n × floor ≥ 1 the
 * floor cannot hold for all → equal split.
 */
export function applyFloor(shares: Readonly<Record<string, number>>, floor: number): Record<string, number> {
  const keys = Object.keys(shares);
  if (keys.length === 0) return {};
  if (keys.length * floor >= 1) return Object.fromEntries(keys.map((k) => [k, 1 / keys.length]));
  const fixed = new Set<string>();
  let out: Record<string, number> = { ...shares };
  for (let guard = 0; guard <= keys.length; guard++) {
    const free = keys.filter((k) => !fixed.has(k));
    const room = 1 - fixed.size * floor;
    const freeSum = free.reduce((s, k) => s + Math.max(0, shares[k]), 0);
    out = Object.fromEntries(
      keys.map((k) => [k, fixed.has(k) ? floor : freeSum > 0 ? (Math.max(0, shares[k]) / freeSum) * room : room / free.length]),
    );
    const low = free.filter((k) => out[k] < floor - 1e-12);
    if (low.length === 0) break;
    for (const k of low) fixed.add(k);
  }
  return out;
}

/** The day's split of ONE dimension: Thompson P(best), then the floor. */
export function allocateDimension(arms: readonly ArmStat[], floorPct: number, seed: string): Record<string, number> {
  return applyFloor(thompsonShares(arms, rngOf(seedOf(seed))), floorPct / 100);
}

/**
 * The variant for the next letter: among the APPLICABLE enabled keys, the one furthest below its
 * share of today's cap. Ties → the larger share, then the key (deterministic).
 */
export function pickVariant(
  shares: Readonly<Record<string, number>>,
  sentToday: Readonly<Record<string, number>>,
  cap: number,
  applicable: readonly string[],
): string | null {
  const keys = applicable.filter((k) => k in shares);
  if (keys.length === 0) return null;
  let best: string | null = null;
  let bestDef = -Infinity;
  for (const k of [...keys].sort()) {
    const def = shares[k] * Math.max(1, cap) - (sentToday[k] ?? 0);
    if (def > bestDef + 1e-9 || (Math.abs(def - bestDef) <= 1e-9 && best !== null && shares[k] > shares[best])) {
      best = k;
      bestDef = def;
    }
  }
  return best;
}

/**
 * THE LEAD'S VARIANT (owner 12-04, „tényleg az látszódjon, ami kimegy”): drawn from the lead's id — a fixed point u in [0, 1)
 * per lead and dimension — against the day's shares of the APPLICABLE keys (renormalised, keys sorted). The approval page's
 * „Levél” tab and the send therefore show and send the same letter; across leads the draw stays random in the day's
 * proportion, so the measurement is unchanged. A day whose shares move can move only the leads near a boundary.
 */
export function pickVariantFor(
  leadId: string,
  dimension: string,
  shares: Readonly<Record<string, number>>,
  applicable: readonly string[],
): string | null {
  const keys = applicable.filter((k) => k in shares && shares[k] > 0).sort();
  if (keys.length === 0) return applicable.filter((k) => k in shares).sort()[0] ?? null;
  const total = keys.reduce((t, k) => t + shares[k], 0);
  const u = rngOf(seedOf(`${leadId}|${dimension}`))() * total;
  let acc = 0;
  for (const k of keys) {
    acc += shares[k];
    if (u < acc) return k;
  }
  return keys[keys.length - 1];
}

/** The fixed 50/50 sender-name draw of a lead (owner 12-11): a point in [0, 1) from the lead's id. */
export function senderArmDraw(leadId: string): SenderArm {
  return rngOf(seedOf(`${leadId}|sender`))() < 0.5 ? "orszag_nev" : "citoviso";
}

/**
 * The sender-name arm of a lead's letter, or null = not measured (the country's person, unrecorded):
 *   · an arm already recorded for the lead → that one (every later letter wears the same name);
 *   · the lead got a labelled letter before the measurement (any outreach_send_variant row) → null: it already
 *     knows the country's person, and a fresh draw would mix a seen name into the comparison;
 *   · else the 50/50 draw among the ENABLED arms (an arm switched off by hand → the other carries every lead).
 */
export function chooseSenderArm(input: {
  readonly leadId: string;
  readonly recorded: string | null;
  readonly earlierLetter: boolean;
  readonly enabled: readonly string[];
}): SenderArm | null {
  if (isSenderArm(input.recorded)) return input.recorded;
  if (input.earlierLetter) return null;
  const on = SENDER_ARMS.filter((k) => input.enabled.includes(k));
  if (on.length === 0) return null;
  if (on.length === 1) return on[0];
  return senderArmDraw(input.leadId);
}

async function leadSenderArm(leadId: string, catalog: readonly CatalogRow[]): Promise<SenderArm | null> {
  const r = await sql<{ recorded: string | null; earlier: boolean }>`
    select
      (select sv.variant_key from outreach_send_variant sv join prospect p on p.id = sv.prospect_id
        where p.lead_id = ${leadId} and sv.dimension = 'sender' and sv.variant_key in ('orszag_nev', 'citoviso')
        order by sv.sent_at desc limit 1) as recorded,
      exists (select 1 from outreach_send_variant sv join prospect p on p.id = sv.prospect_id where p.lead_id = ${leadId}) as earlier
  `.execute(db);
  return chooseSenderArm({
    leadId,
    recorded: r.rows[0]?.recorded ?? null,
    earlierLetter: Boolean(r.rows[0]?.earlier),
    enabled: catalog.filter((v) => v.dimension === "sender" && v.enabled).map((v) => v.key),
  });
}

export interface GuardInput {
  readonly sends: number;
  readonly unsubs: number;
  readonly complaints: number;
}

const pct2 = (x: number): string => `${(x * 100).toFixed(2)}%`;

/**
 * The guard's verdict on one NON-control variant: the reason to disable it, or null.
 * `control` = the same dimension's control numbers (the baseline); without ≥ minSends control
 * letters the unsubscribe rule does not judge.
 */
export function guardVerdict(s: GuardInput, cfg: ExperimentSettings, control: GuardInput | null): string | null {
  if (s.complaints > 0) return `panasz-jel a válaszokban (${s.complaints})`;
  if (s.sends < cfg.minSends || !control || control.sends < cfg.minSends) return null;
  const base = control.unsubs / control.sends;
  const limit = base + cfg.unsubMargin;
  const rate = s.unsubs / s.sends;
  if (rate > limit + 1e-12) {
    return `leiratkozás ${pct2(rate)} > kontroll ${pct2(base)} + ${(cfg.unsubMargin * 100).toFixed(2)} pont (${s.unsubs}/${s.sends})`;
  }
  return null;
}

/** The control's alert (it is never disabled): a complaint, or an absolute rate above controlAlertMax. */
export function controlAlertVerdict(s: GuardInput, cfg: ExperimentSettings): string | null {
  if (s.complaints > 0) return `panasz-jel a válaszokban (${s.complaints})`;
  if (s.sends >= cfg.minSends && s.unsubs / s.sends > cfg.controlAlertMax) {
    return `leiratkozás ${pct2(s.unsubs / s.sends)} > ${pct2(cfg.controlAlertMax)} (${s.unsubs}/${s.sends})`;
  }
  return null;
}

/**
 * A complaint-worded reply (no feedback loop exists; the reply text is the signal we have). A complaint ABOUT US: lodging
 * one („panaszt teszek/nyújtok be”, „panasszal élek”, „bejelentést teszek”), spam, harassment, a report, the data-protection
 * authority, legal steps. The writer's own ailments or troubles („panaszaim”, „panaszom”, „panaszaimmal terheltem” — the
 * 11-26 bereavement reply) and „nem panaszkodhatunk” (= all is well) are not a complaint. Also used as a Postgres regex
 * (the leading \b is stripped there), so no lookaround.
 */
export const COMPLAINT_PATTERN = /\bspam|zaklat|feljelent|panaszt(\s|$|[.,!?;])|panasszal|bejelentést tesz|NAIH|adatvédelmi hatóság|jogi lépés/i;

/** Fill {name} / {city} / {price} / {offerPrice}; null when a placeholder has no value (the variant does not apply to this lead). */
export function renderTemplate(
  template: string,
  vars: { name: string; city?: string | null; price?: string | null; offerPrice?: string | null },
): string | null {
  let missing = false;
  const out = template.replace(/\{(name|city|price|offerPrice)\}/g, (_m, k: "name" | "city" | "price" | "offerPrice") => {
    const v = (k === "name" ? vars.name : vars[k] ?? "").trim();
    if (!v) missing = true;
    return v;
  });
  return missing || /\{[a-z]+\}/.test(out) ? null : out;
}

/** The From display name a sender variant asks for; undefined = the control (no override); null = not applicable. */
export function senderNameOf(key: string, country?: string | null): string | undefined | null {
  // Owner 2026-12-06: no sender variant any more — every key is the country's person (null = none: no letter).
  void key;
  return personalSenderName(country) || null;
}

// ── settings + plan ─────────────────────────────────────────────────────────────────────────

async function readStored(): Promise<StoredExperiment> {
  const raw = await getSetting(EXPERIMENT_SETTING_KEY);
  try {
    return raw ? (JSON.parse(raw) as StoredExperiment) : {};
  } catch {
    return {};
  }
}

export async function getExperimentSettings(): Promise<ExperimentSettings & { plan?: DailyPlan }> {
  const s = await readStored();
  const num = (v: unknown, d: number, ok: (n: number) => boolean): number => (typeof v === "number" && ok(v) ? v : d);
  return {
    floorPct: num(s.floorPct, DEFAULT_EXPERIMENT.floorPct, (n) => n >= 0 && n <= 50),
    minSends: num(s.minSends, DEFAULT_EXPERIMENT.minSends, (n) => Number.isInteger(n) && n >= 1),
    unsubMargin: num(s.unsubMargin, DEFAULT_EXPERIMENT.unsubMargin, (n) => n >= 0 && n < 1),
    controlAlertMax: num(s.controlAlertMax, DEFAULT_EXPERIMENT.controlAlertMax, (n) => n > 0 && n < 1),
    ...(s.plan ? { plan: s.plan } : {}),
  };
}

export interface CatalogRow {
  readonly dimension: ExperimentDimension;
  readonly key: string;
  readonly label: string;
  readonly template: string | null;
  readonly isControl: boolean;
  readonly enabled: boolean;
  readonly disabledReason: string | null;
}

export async function loadCatalog(): Promise<CatalogRow[]> {
  const rows = await db.selectFrom("outreach_variant").selectAll().orderBy("dimension").orderBy("is_control", "desc").orderBy("key").execute();
  return rows.map((r) => ({
    dimension: r.dimension,
    key: r.key,
    label: r.label,
    template: r.template,
    isControl: r.is_control,
    enabled: r.enabled,
    disabledReason: r.disabled_reason,
  }));
}

export interface VariantStats {
  readonly dimension: ExperimentDimension;
  readonly key: string;
  readonly sends: number;
  readonly sentToday: number;
  /** Letters ≥ 72 h old (Thompson's trials). */
  readonly mature72: number;
  /** Of those, link-opened from the letter within 72 h (Thompson's successes). */
  readonly link72: number;
  /** Letters ≥ 24 h old and, of those, link-opened / mail-opened within 24 h. */
  readonly mature24: number;
  readonly link24: number;
  readonly mail24: number;
  /** Letters whose hero only Apple's proxy fetched (no open known). */
  readonly prefetchOnly: number;
  readonly replies: number;
  readonly unsubs: number;
  readonly complaints: number;
}

/** Per variant, every number the allocation, the guard and the report use. One query.
 *  `onlyProspects` narrows to those letters (the report's country strip); absent = every letter. */
export async function loadVariantStats(now = new Date(), onlyProspects?: readonly string[]): Promise<VariantStats[]> {
  const today = budapestMidnight(budapestIsoDay(now));
  const r = await sql<{
    dimension: ExperimentDimension;
    variant_key: string;
    sends: string;
    sent_today: string;
    mature72: string;
    link72: string;
    mature24: string;
    link24: string;
    mail24: string;
    prefetch_only: string;
    replies: string;
    unsubs: string;
    complaints: string;
  }>`
    select sv.dimension, sv.variant_key,
      count(*) as sends,
      count(*) filter (where sv.sent_at >= ${today}) as sent_today,
      count(*) filter (where sv.sent_at <= ${now}::timestamptz - interval '72 hours') as mature72,
      count(*) filter (where sv.sent_at <= ${now}::timestamptz - interval '72 hours' and f.link72) as link72,
      count(*) filter (where sv.sent_at <= ${now}::timestamptz - interval '24 hours') as mature24,
      count(*) filter (where sv.sent_at <= ${now}::timestamptz - interval '24 hours' and f.link24) as link24,
      count(*) filter (where sv.sent_at <= ${now}::timestamptz - interval '24 hours' and f.mail24) as mail24,
      count(*) filter (where f.prefetch and not f.mail_any) as prefetch_only,
      count(*) filter (where f.replied) as replies,
      count(*) filter (where f.unsub) as unsubs,
      count(*) filter (where f.complaint) as complaints
    from outreach_send_variant sv
    join prospect p on p.id = sv.prospect_id
    cross join lateral (
      select
        exists (select 1 from mock_view v where v.prospect_id = sv.prospect_id and coalesce(v.device, '') <> 'bot'
                  and v.open_via = 'email' and v.started_at between sv.sent_at and sv.sent_at + interval '72 hours') as link72,
        exists (select 1 from mock_view v where v.prospect_id = sv.prospect_id and coalesce(v.device, '') <> 'bot'
                  and v.open_via = 'email' and v.started_at between sv.sent_at and sv.sent_at + interval '24 hours') as link24,
        exists (select 1 from email_open o where o.prospect_id = sv.prospect_id and o.kind = 'open' and not o.own
                  and o.at between sv.sent_at and sv.sent_at + interval '24 hours') as mail24,
        exists (select 1 from email_open o where o.prospect_id = sv.prospect_id and o.kind = 'open' and not o.own) as mail_any,
        exists (select 1 from email_open o where o.prospect_id = sv.prospect_id and o.kind = 'proxy_prefetch') as prefetch,
        exists (select 1 from outreach_reply r where r.prospect_id = sv.prospect_id and r.received_at >= sv.sent_at and r.context = 'outreach') as replied,
        p.unsubscribed_at is not null as unsub,
        exists (select 1 from outreach_reply r where r.prospect_id = sv.prospect_id and r.received_at >= sv.sent_at and r.context = 'outreach'
                  and r.body ~* ${COMPLAINT_PATTERN.source.replace("\\b", "")}) as complaint
    ) f
    -- As of the given now (the weekly line reads the stats as they stood at the week's end).
    where sv.sent_at <= ${now}
      -- only a DELIVERED letter is an arm's send (owner 2026-11-30, delivered.ts)
      and ${variantSendDeliveredSql("sv", "p")}
    ${onlyProspects ? sql`and sv.prospect_id = any(${[...onlyProspects]})` : sql``}
    group by sv.dimension, sv.variant_key
  `.execute(db);
  return r.rows.map((x) => ({
    dimension: x.dimension,
    key: x.variant_key,
    sends: Number(x.sends),
    sentToday: Number(x.sent_today),
    mature72: Number(x.mature72),
    link72: Number(x.link72),
    mature24: Number(x.mature24),
    link24: Number(x.link24),
    mail24: Number(x.mail24),
    prefetchOnly: Number(x.prefetch_only),
    replies: Number(x.replies),
    unsubs: Number(x.unsubs),
    complaints: Number(x.complaints),
  }));
}

/** Disable what the guard rejects (non-control only; a control alerts once a day). */
async function runGuard(catalog: readonly CatalogRow[], stats: readonly VariantStats[], cfg: ExperimentSettings, day: string): Promise<Set<string>> {
  const disabled = new Set<string>();
  const stored = await readStored();
  const alerted = new Set(stored.alerted ?? []);
  let alertedChanged = false;
  for (const v of catalog) {
    if (!v.enabled) continue;
    const s = stats.find((x) => x.dimension === v.dimension && x.key === v.key);
    if (!s) continue;
    const ctl = catalog.find((x) => x.dimension === v.dimension && x.isControl);
    const ctlStats = ctl ? stats.find((x) => x.dimension === v.dimension && x.key === ctl.key) ?? null : null;
    // The sender arms are a FIXED 50/50 the owner ordered (12-11): the guard only alerts on them, like on a control.
    const alertOnly = v.isControl || v.dimension === "sender";
    const reason = alertOnly ? controlAlertVerdict(s, cfg) : guardVerdict(s, cfg, ctlStats);
    if (!reason) continue;
    if (alertOnly) {
      const tag = `${v.dimension}:${v.key}:${day}`;
      if (alerted.has(tag)) continue;
      alerted.add(tag);
      alertedChanged = true;
      console.warn(`[experiment] őr: a KONTROLL (${v.dimension}) is átlépte a küszöböt — ${reason}; a kontrollt a gép nem kapcsolja ki`);
      await alertHouse({
        tag: "experiment-guard",
        subject: `Kísérlet-őr: a mai levél (${v.dimension}) átlépte a küszöböt — ${reason}`,
        text: `A kísérlet-motor őre a KONTROLL változatnál (a ma kimenő levél, dimenzió: ${v.dimension}) jelez: ${reason}. A kontrollt a gép nem kapcsolja ki, ez döntés a tulajnak/koordinátornak (küszöb: app_setting outreach_experiment.controlAlertMax).`,
        sms: false,
      });
      continue;
    }
    await db
      .updateTable("outreach_variant")
      .set({ enabled: false, disabled_reason: `őr: ${reason}`.slice(0, 500), disabled_at: new Date() })
      .where("dimension", "=", v.dimension)
      .where("key", "=", v.key)
      .execute();
    disabled.add(`${v.dimension}:${v.key}`);
    console.warn(`[experiment] őr: ${v.dimension}/${v.key} KIKAPCSOLVA — ${reason}`);
    await alertHouse({
      tag: "experiment-guard",
      subject: `Kísérlet-változat kikapcsolva: ${v.dimension}/${v.key} — ${reason}`,
      text: `A kísérlet-motor őre kikapcsolta a(z) „${v.label}” változatot (${v.dimension}/${v.key}): ${reason}. A levelek a többi engedélyezett változattal mennek tovább. Visszakapcsolás csak kézzel (outreach_variant.enabled).`,
      sms: false,
    });
  }
  if (alertedChanged) {
    await setSetting(EXPERIMENT_SETTING_KEY, JSON.stringify({ ...(await readStored()), alerted: [...alerted].slice(-200) }));
  }
  return disabled;
}

/**
 * Today's plan: on the first call of a Budapest day the guard runs and the split is computed and
 * stored; later calls reuse it (only the cap is refreshed when the caller knows a new one).
 * `cap` absent → today's stored cap, else the dispatcher's default.
 */
export async function ensureDailyPlan(now: Date, cap?: number): Promise<DailyPlan> {
  const day = budapestIsoDay(now);
  const cfg = await getExperimentSettings();
  if (cfg.plan?.day === day) {
    if (cap !== undefined && cap !== cfg.plan.cap) {
      const plan = { ...cfg.plan, cap };
      await setSetting(EXPERIMENT_SETTING_KEY, JSON.stringify({ ...(await readStored()), plan }));
      return plan;
    }
    return cfg.plan;
  }
  const [catalog0, stats] = await Promise.all([loadCatalog(), loadVariantStats(now)]);
  const off = await runGuard(catalog0, stats, cfg, day);
  const catalog = catalog0.map((v) => (off.has(`${v.dimension}:${v.key}`) ? { ...v, enabled: false } : v));
  const shares: Record<string, Record<string, number>> = {};
  for (const dim of DIMENSIONS) {
    const arms: ArmStat[] = catalog
      .filter((v) => v.dimension === dim && v.enabled)
      .map((v) => {
        const s = stats.find((x) => x.dimension === dim && x.key === v.key);
        return { key: v.key, trials: s?.mature72 ?? 0, successes: s?.link72 ?? 0 };
      });
    // No enabled row at all (all switched off by hand) → the control carries the dimension.
    shares[dim] = arms.length ? allocateDimension(arms, cfg.floorPct, `${day}:${dim}`) : { [CONTROL_KEY]: 1 };
  }
  const plan: DailyPlan = { day, cap: cap ?? cfg.plan?.cap ?? 40, shares };
  await setSetting(EXPERIMENT_SETTING_KEY, JSON.stringify({ ...(await readStored()), plan }));
  console.log(`[experiment] ${day}: napi osztás (keret ${plan.cap}) ${JSON.stringify(shares)}`);
  return plan;
}

// ── assignment ──────────────────────────────────────────────────────────────────────────────

export interface LetterVariants {
  /** Recorded after the send; empty = not part of the experiment (foreign letter, test lead). */
  readonly keys: Readonly<Partial<Record<ExperimentDimension, string>>>;
  /** Subject text to use; undefined = the draft's own (control). */
  readonly subject?: string;
  /** The visible first line; undefined = the letter's own. */
  readonly firstLine?: string;
  /** From display name; undefined = the lane's own. */
  readonly fromName?: string;
  /** The sender-name arm (owner 12-11, 50/50); undefined = the country's person, not measured. */
  readonly senderArm?: SenderArm;
  /** "personal" = the first-person letter (experimentCopy.ts personalParts). */
  readonly bodyStyle: "boxed" | "plain" | "personal";
  readonly image: boolean;
  /**
   * `price_line` (0144): undefined = today's price (navy box + the p3 sentence); "" = no price in the
   * letter; a string = that plain sentence replaces the box and p3 (no discount, no box).
   */
  readonly priceLine?: string;
  /**
   * body_style `kereses` — THE PORTAL LETTER (owner 2026-12-04, ADR-0566): the owner's dictated text in the boxed
   * owner's letter (experimentCopy.portalParagraphs). Set only then.
   */
  readonly portal?: PortalLetter;
}

export const CONTROL_LETTER: LetterVariants = { keys: {}, bodyStyle: "boxed", image: true };

/**
 * Choose the variants of one cold letter. Read-only (the probe may call it); the choice is
 * written by recordSendVariants only after the letter left. Any failure → the control letter,
 * unrecorded: the experiment must never stop a send.
 */
export async function assignVariants(input: {
  readonly lang: string;
  readonly leadName: string;
  readonly city?: string | null;
  /** The letter's list / offer price as printed (draft parts) — for a `price_line` sentence template. */
  readonly price?: string | null;
  readonly offerPrice?: string | null;
  /** The lead's ISO-2 — the personal price line names the „.hu” domain only for HU. */
  readonly country?: string | null;
  /**
   * The portal letter's inputs (searchProof.portalLetterFor): present only for a lead the switch targets (a portal
   * lead, or every lead with "all"). Such a lead takes the `kereses` letter WITHOUT a draw (owner 12-04: every portal
   * lead gets it); every other lead never takes it.
   */
  readonly portal?: PortalLetter | null;
  readonly participate: boolean;
  /** The lead whose variant this is: the draw is fixed per lead (pickVariantFor) — the preview shows what goes out. */
  readonly leadId?: string | null;
  readonly now?: Date;
}): Promise<LetterVariants> {
  if (!input.participate) return nonParticipantLetter(input);
  // NEMZETKÖZI B (brief 2026-11-22): the experiment runs in EVERY language whose wording of the
  // variant exists. A foreign letter takes a variant only when its text is translated in full
  // (Bábel's pack — no AI, no Hungarian fallback); a missing translation → that dimension's
  // control. The Hungarian letter is untouched (`foreign` false → every text as before).
  const foreign = input.lang !== "hu";
  /** The variant's own text in the letter's language, or null when any part of it is untranslated. */
  const inLang = (fn: () => string): string | null => {
    if (!foreign) return fn();
    const m = collectFallbacks(fn);
    return m.fallbacks.length ? null : m.value;
  };
  /** A catalog template (Hungarian source) in the letter's language, or null when not translated. */
  const templateIn = (t: string | null | undefined): string | null => (t ? inLang(() => (foreign ? T(input.lang, t) : t)) : null);
  try {
    const now = input.now ?? new Date();
    const plan = await ensureDailyPlan(now);
    const [catalog, stats] = await Promise.all([loadCatalog(), loadVariantStats(now)]);
    const keys: Partial<Record<ExperimentDimension, string>> = {};
    let subject: string | undefined;
    let firstLine: string | undefined;
    let fromName: string | undefined;
    let bodyStyle: "boxed" | "plain" | "personal" = "boxed";
    let image = true;
    let priceLine: string | undefined;
    let portal: PortalLetter | undefined;
    const vars = { name: input.leadName, city: input.city, price: input.price, offerPrice: input.offerPrice };
    const pl = input.portal;
    const portalApplies = Boolean(pl) && Boolean(personalSenderName(input.country)) && inLang(() => portalLetterTexts(input.lang, pl!, input.offerPrice ?? "")) !== null;
    // body_style is chosen FIRST: the first line exists only on the boxed letter, and the price
    // sentence only in the personal one (coordinator 2026-11-22).
    for (const dim of ASSIGN_ORDER) {
      // The visible first line belongs to the boxed letter only: the plain letter keeps today's line
      // unexperimented, the personal letter has none (its first text is the greeting). Not recorded.
      if (dim === "first_line" && bodyStyle !== "boxed") continue;
      const rows = catalog.filter((v) => v.dimension === dim && v.enabled);
      const applicable = rows
        .filter((v) => {
          if (v.isControl) return true;
          // Code-defined wording (experimentCopy.ts, T()) — the catalog row carries no template.
          if (dim === "subject" && v.key === "ez_az_on_szallasa") return Boolean(input.leadName.trim()) && inLang(() => subjectIsThisYours(input.lang, input.leadName, input.city)) !== null;
          if (dim === "body_style" && v.key === "szemelyes") return Boolean(personalSenderName(input.country));
          // „kereses” — the portal letter (owner 2026-12-04): ONLY the targeted lead (input.portal), in the owner's
          // letter (its sender), and in full in the letter's language (else today's letter, the inLang rule).
          if (dim === "body_style" && v.key === "kereses") return portalApplies;
          // „mondat” is the base package's from-price: ONLY in the personal letter, never beside the
          // boxed letter's booking/commission promise (coordinator 2026-11-22). body_style is chosen first.
          if (dim === "price_line" && v.key === "mondat") {
            return bodyStyle === "personal" && Boolean((input.offerPrice ?? "").trim()) && inLang(() => priceSentence(input.lang, input.offerPrice ?? "", input.country)) !== null;
          }
          if (dim === "subject" || dim === "first_line") { const t = templateIn(v.template); return t ? renderTemplate(t, vars) !== null : false; }
          if (dim === "sender") return Boolean(senderNameOf(v.key, input.country));
          // price_line: "none" is structural; any other key needs its sentence template to render.
          if (dim === "price_line") { if (v.key === "none") return true; const t = templateIn(v.template); return t ? renderTemplate(t, vars) !== null : false; }
          return true;
        })
        .map((v) => v.key);
      const today = Object.fromEntries(stats.filter((s) => s.dimension === dim).map((s) => [s.key, s.sentToday]));
      // The portal letter is not drawn: every targeted lead takes it (owner 12-04, „kísérleti felosztás nélkül”).
      const forced = dim === "body_style" && portalApplies && applicable.includes("kereses") ? "kereses" : null;
      const key = forced ?? (input.leadId
        ? pickVariantFor(input.leadId, dim, plan.shares[dim] ?? {}, applicable)
        : pickVariant(plan.shares[dim] ?? {}, today, plan.cap, applicable)) ?? CONTROL_KEY;
      keys[dim] = key;
      if (key === CONTROL_KEY) continue;
      const row = rows.find((v) => v.key === key);
      if (dim === "subject" && key === "ez_az_on_szallasa") subject = subjectIsThisYours(input.lang, input.leadName, input.city);
      else if (dim === "subject" && row?.template) subject = renderTemplate(templateIn(row.template) ?? "{missing}", vars) ?? undefined;
      if (dim === "first_line" && row?.template) firstLine = renderTemplate(templateIn(row.template) ?? "{missing}", vars) ?? undefined;
      if (dim === "sender") fromName = senderNameOf(key, input.country) ?? undefined;
      if (dim === "body_style" && key === "plain") bodyStyle = "plain";
      if (dim === "body_style" && key === "szemelyes") bodyStyle = "personal";
      if (dim === "body_style" && key === "kereses" && input.portal) portal = input.portal;
      if (dim === "image" && key === "none") image = false;
      if (dim === "price_line")
        priceLine =
          key === "none" ? "" : key === "mondat" ? priceSentence(input.lang, input.offerPrice ?? "", input.country) : row?.template ? renderTemplate(templateIn(row.template) ?? "{missing}", vars) ?? undefined : undefined;
    }
    // The sender name: a fixed 50/50 per lead (owner 12-11), not the day's split. Only where the country has its
    // person (else no letter goes at all) and only for a known lead (the draw and the record are the lead's).
    const senderArm = input.leadId && personalSenderName(input.country) ? await leadSenderArm(input.leadId, catalog) : null;
    if (senderArm) keys.sender = senderArm;
    return {
      keys,
      ...(senderArm ? { senderArm } : {}),
      ...(subject ? { subject } : {}),
      ...(firstLine ? { firstLine } : {}),
      ...(fromName ? { fromName } : {}),
      bodyStyle,
      image,
      ...(priceLine !== undefined ? { priceLine } : {}),
      ...(portal ? { portal } : {}),
    };
  } catch (e) {
    console.error(`[experiment] hozzárendelés hiba → kontroll-levél, nem rögzítve: ${(e as Error).message}`);
    return CONTROL_LETTER;
  }
}

/**
 * The letter of a NON-participant (the owner's sample, the approval page's preview, the dry-run, a test lead): no draw,
 * nothing recorded (`keys` empty → recordSendVariants writes nothing). The targeted lead (input.portal) still takes the
 * `kereses` portal letter — every targeted lead gets it without a draw (owner 12-04, ADR-0566), so the owner's sample
 * and the preview must show it, not the old control letter (owner 12-05). The same conditions as the send: the portal
 * letter's sender exists, its text is complete in the letter's language, and the catalog row `kereses` is enabled.
 * The caller passes no `portal` where the owner's own wording (copyOverride) or the correction letter goes out.
 */
async function nonParticipantLetter(input: {
  readonly lang: string;
  readonly offerPrice?: string | null;
  readonly country?: string | null;
  readonly portal?: PortalLetter | null;
}): Promise<LetterVariants> {
  const pl = input.portal;
  if (!pl || !personalSenderName(input.country)) return CONTROL_LETTER;
  try {
    const m = collectFallbacks(() => portalLetterTexts(input.lang, pl, input.offerPrice ?? ""));
    // In full in the letter's language (the source language has no fallback): else today's letter, as the send does.
    if (m.fallbacks.length) return CONTROL_LETTER;
    const catalog = await loadCatalog();
    if (!catalog.some((v) => v.dimension === "body_style" && v.key === "kereses" && v.enabled)) return CONTROL_LETTER;
    return { keys: {}, bodyStyle: "boxed", image: true, portal: pl };
  } catch (e) {
    console.error(`[experiment] a portálos levél nem állítható össze (nem résztvevő) → kontroll-levél: ${(e as Error).message}`);
    return CONTROL_LETTER;
  }
}

/** The control letter with the same participation — used when a variant fails the §C gate. */
export function controlOf(v: LetterVariants): LetterVariants {
  if (!Object.keys(v.keys).length) return CONTROL_LETTER;
  // The sender name is not part of the §C text: the lead keeps its arm on the control letter too (owner 12-11).
  const keys: Partial<Record<ExperimentDimension, string>> = Object.fromEntries(DIMENSIONS.map((d) => [d, CONTROL_KEY]));
  if (v.senderArm) keys.sender = v.senderArm;
  return { ...CONTROL_LETTER, keys, ...(v.senderArm ? { senderArm: v.senderArm } : {}) };
}

/** Write the letter's variants once it left. Never throws (the letter is already out). */
export async function recordSendVariants(prospectId: string, v: LetterVariants, at: Date): Promise<void> {
  const rows = Object.entries(v.keys).map(([dimension, variant_key]) => ({
    prospect_id: prospectId,
    dimension: dimension as ExperimentDimension,
    variant_key: variant_key as string,
    sent_at: at,
  }));
  if (!rows.length) return;
  try {
    await db.insertInto("outreach_send_variant").values(rows).onConflict((oc) => oc.columns(["prospect_id", "dimension"]).doNothing()).execute();
  } catch (e) {
    console.error(`[experiment] a változat-címke nem rögzült (${prospectId}): ${(e as Error).message}`);
  }
}
