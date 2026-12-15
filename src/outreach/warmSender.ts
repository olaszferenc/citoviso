// WARM-UP SENDER DOMAINS (Ferenc 2026-12-15, via Production): „A citoviso.hu a HU hideg leveleké, a citoviso.eu a HR-é és a
// többi országé, mindkettő bemelegítéssel (napi 10, hetente +10, csak a legjobb címforrás). A getcitoviso.com napi 10-zel
// pihen, a citoviso.com-ról SOHA nem megy hideg levél.”
//
// One app setting holds the plan (missing / malformed / "on": false = OFF — every letter leaves from the lane's box as
// before):
//   outreach_warm = {"on":true,"start":"2026-12-16","base":10,"step":10,"weeks":2,
//                    "boxes":{"HU":"ajanlat@citoviso.hu","*":"ajanlat@citoviso.eu"}}
// A box's day = base + step × (whole weeks since start, at most `weeks`) — 10, 20, then 30 for good. Only the best contact
// sources go from a warm box (autoDispatch DISPATCH_SOURCE_RANK ≤ 0); the box's day is paced through the lead country's
// window like the lane's (pacedAllowance). The rest of the queue goes from the lane's box under its own limit
// (outreach_day_max). A warm box signs with its OWN domain (DKIM d=<box domain>, the lane's selector and key — the
// selector's TXT is on both zones), logs in with the lane's derived password (countryMailbox.mailboxPassword), and the
// reply collector reads it (warmReplyBoxes). ⛔ Never a box on citoviso.com (the platform's own domain) — parse refuses.
import { sql } from "kysely";
import { db } from "../db/client.js";
import { getSetting } from "../console/appSettings.js";
import { bareMailbox } from "./countryMailbox.js";

export const WARM_SETTING = "outreach_warm";

/** The platform's own domain: never a cold sender (Ferenc 2026-12-15). */
export const NEVER_COLD_DOMAIN = "citoviso.com";

export interface WarmPlan {
  readonly start: string;
  readonly base: number;
  readonly step: number;
  readonly weeks: number;
  /** iso2 → box; "*" = every other country. */
  readonly boxes: Readonly<Record<string, string>>;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A stored plan → the plan when switched on and well-formed, else null (OFF). Pure. */
export function parseWarmPlan(raw: string | null | undefined): WarmPlan | null {
  let j: unknown;
  try {
    j = JSON.parse(raw ?? "");
  } catch {
    return null;
  }
  if (!j || typeof j !== "object") return null;
  const r = j as Record<string, unknown>;
  if (r.on !== true) return null;
  const start = typeof r.start === "string" && ISO_DAY.test(r.start) ? r.start : null;
  const base = Number(r.base);
  const step = Number(r.step ?? 0);
  const weeks = Number(r.weeks ?? 0);
  if (!start || !Number.isInteger(base) || base < 0 || !Number.isInteger(step) || step < 0 || !Number.isInteger(weeks) || weeks < 0) return null;
  if (!r.boxes || typeof r.boxes !== "object") return null;
  const boxes: Record<string, string> = {};
  for (const [k, v] of Object.entries(r.boxes as Record<string, unknown>)) {
    const box = bareMailbox(typeof v === "string" ? v : "");
    const domain = box.split("@")[1] ?? "";
    if (!box || !domain) return null;
    if (domain === NEVER_COLD_DOMAIN || domain.endsWith(`.${NEVER_COLD_DOMAIN}`)) return null;
    boxes[k === "*" ? "*" : k.toUpperCase()] = box;
  }
  if (!Object.keys(boxes).length) return null;
  return { start, base, step, weeks, boxes };
}

/** The warm box of a country (its own, else "*"), or null. Pure. */
export function warmBoxFor(plan: WarmPlan | null, iso2: string | null | undefined): string | null {
  if (!plan) return null;
  return plan.boxes[(iso2 ?? "").toUpperCase()] ?? plan.boxes["*"] ?? null;
}

/** Every box of the plan, distinct. Pure. */
export function warmBoxes(plan: WarmPlan | null): string[] {
  return plan ? [...new Set(Object.values(plan.boxes))].sort() : [];
}

/** One box's day on `isoDay` (Budapest calendar): 0 before the start, then base + step per whole week, at most `weeks` steps. Pure. */
export function warmCapOn(plan: WarmPlan, isoDay: string): number {
  if (isoDay < plan.start) return 0;
  const days = Math.round((Date.parse(`${isoDay}T00:00:00Z`) - Date.parse(`${plan.start}T00:00:00Z`)) / 86_400_000);
  return plan.base + plan.step * Math.min(plan.weeks, Math.floor(days / 7));
}

export async function warmPlan(): Promise<WarmPlan | null> {
  return parseWarmPlan(await getSetting(WARM_SETTING));
}

/** The boxes the reply collector must read (the plan's, while it is on). */
export async function warmReplyBoxes(): Promise<string[]> {
  return warmBoxes(await warmPlan());
}

/**
 * Letters each warm box sent today (house day — the box is the domain's reputation, not a market's), first letters and
 * resends together. country-layer-check ALLOW: house (domain) day, not a lead's clock.
 */
export async function warmSentToday(): Promise<Map<string, number>> {
  const r = await sql<{ box: string; n: string }>`
    select c.sender_box as box, count(*) as n from cold_mail_log c
    where c.source = 'send' and c.sender_box is not null and c.bounced_at is null
      and c.sent_at >= (date_trunc('day', now() at time zone 'Europe/Budapest') at time zone 'Europe/Budapest')
    group by 1`.execute(db);
  return new Map(r.rows.map((x) => [x.box, Number(x.n)]));
}

/** Warm-box letters to one country's leads today (that country's day) — they do not count in the lane's share. */
export async function warmSentTodayIn(cfg: { iso2: string; timeZone: string }): Promise<number> {
  const r = await sql<{ n: string }>`
    select count(*) as n from cold_mail_log c
    join outreach_dispatch d on d.lead_id = c.lead_id
    where c.source = 'send' and c.sender_box is not null and c.bounced_at is null and not c.resend
      and d.country = ${cfg.iso2}
      and c.sent_at >= (date_trunc('day', now() at time zone ${cfg.timeZone}) at time zone ${cfg.timeZone})`.execute(db);
  return Number(r.rows[0]?.n ?? 0);
}
