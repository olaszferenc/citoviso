// Weekend send trial (owner 2026-12-05, ADR-0571) — the pure part of the comparison: which kind of day a
// letter went out on, in the lead's country zone, and the fold of the 7-day outcomes per country and kind.
// The report: scripts/weekend-trial-report.mts.

import { isoDayIn } from "../text/zoneTime.js";

export type SendDayKind = "hétvége" | "hétköznap";

/** Saturday or Sunday in `tz` → „hétvége”, any other day → „hétköznap”. */
export function sendDayKind(sentAt: Date, tz: string): SendDayKind {
  const wd = new Date(`${isoDayIn(sentAt, tz)}T12:00:00Z`).getUTCDay();
  return wd === 0 || wd === 6 ? "hétvége" : "hétköznap";
}

export interface WeekendTrialRow {
  readonly country: string;
  readonly kind: SendDayKind;
  /** 7 days have passed since the send (only these count in the rates). */
  readonly mature: boolean;
  readonly mail: boolean;
  readonly link: boolean;
  readonly reply: boolean;
  readonly trial: boolean;
}

export interface WeekendTrialCell {
  sent: number;
  mature: number;
  mail: number;
  link: number;
  reply: number;
  trial: number;
}

const cell = (): WeekendTrialCell => ({ sent: 0, mature: 0, mail: 0, link: 0, reply: 0, trial: 0 });

/** Counts per country („ALL” too) and day kind; the outcomes only over mature letters. */
export function foldWeekendTrial(rows: readonly WeekendTrialRow[]): { byCountry: Record<string, Record<SendDayKind, WeekendTrialCell>> } {
  const byCountry: Record<string, Record<SendDayKind, WeekendTrialCell>> = {};
  for (const r of rows) {
    for (const cc of [r.country, "ALL"]) {
      const g = (byCountry[cc] ??= { hétvége: cell(), hétköznap: cell() });
      const c = g[r.kind];
      c.sent++;
      if (!r.mature) continue;
      c.mature++;
      if (r.mail) c.mail++;
      if (r.link) c.link++;
      if (r.reply) c.reply++;
      if (r.trial) c.trial++;
    }
  }
  return { byCountry };
}
