// KÖZVETLEN-VENDÉG GARANCIA — the PURE rules (ADR-XXXX). No database, no I/O: src/guarantee.ts runs them on the
// stored rows, scripts/guarantee-check.mts --self-test checks them.

/**
 * A calendar day + n months, "YYYY-MM-DD" → "YYYY-MM-DD" — the same overflow rule as the subscription's periods
 * (src/payment/subscription.ts addIsoMonths: 01-31 + 1 → 03-03 in a common year), so a guarantee window and a
 * free period end on the day a renewal would.
 */
export function addIsoMonths(day: string, months: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d));
  t.setUTCMonth(t.getUTCMonth() + months);
  return t.toISOString().slice(0, 10);
}

export type GuaranteeStatus = "pending" | "met" | "free";

/** The guarantee a country offers today; null = none (either number 0). */
export function guaranteeTermsOf(cfg: { readonly guaranteeMonths: number; readonly guaranteeFreeMonths: number } | null): {
  readonly windowMonths: number;
  readonly freeMonths: number;
} | null {
  if (!cfg) return null;
  const w = cfg.guaranteeMonths;
  const f = cfg.guaranteeFreeMonths;
  return Number.isInteger(w) && Number.isInteger(f) && w > 0 && f > 0 ? { windowMonths: w, freeMonths: f } : null;
}

/** The window [start, end) from the paid subscription's first day. */
export function guaranteeWindow(anchorDay: string, months: number): { readonly start: string; readonly end: string } {
  return { start: anchorDay, end: addIsoMonths(anchorDay, months) };
}

/** The measured contacts → the outcome. */
export function decideGuarantee(contacts: number): "met" | "free" {
  return contacts > 0 ? "met" : "free";
}

export interface GuaranteeState {
  readonly status: GuaranteeStatus;
  readonly windowEnd: string;
  readonly freeMonths: number;
  /** Set once the free months were applied (so they are given once). */
  readonly appliedAt: Date | string | null;
}

/**
 * What the renewal whose period starts on `periodStartDay` does with the guarantee:
 *   · 'wait'   — the window has not ended for this period (or there is no guarantee): bill normally;
 *   · 'decide' — the window ended: count the contacts, then ask again with the decided status;
 *   · 'none'   — decided 'met', or the free months were already given: bill normally;
 *   · 'free'   — give [periodStartDay, periodStartDay + freeMonths) free, no order.
 */
export function renewalAction(
  g: GuaranteeState | null,
  periodStartDay: string,
): { readonly kind: "wait" | "decide" | "none" } | { readonly kind: "free"; readonly from: string; readonly until: string } {
  if (!g) return { kind: "wait" };
  if (g.status === "pending") return periodStartDay >= g.windowEnd ? { kind: "decide" } : { kind: "wait" };
  if (g.status === "met" || g.appliedAt) return { kind: "none" };
  return { kind: "free", from: periodStartDay, until: addIsoMonths(periodStartDay, g.freeMonths) };
}

