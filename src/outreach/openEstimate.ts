// EXPECTED OPEN — the warm-up boxes' order (owner via Production 2026-12-16: „a bemelegítő fiókok jelöltjeit ne a
// címforrás-rang + sorrend, hanem a VÁRHATÓ MEGNYITÁS szerint rendezd. A becslés a saját adatunkból jöjjön,
// szegmensenként, kódban NE legyen beégetett szám: címzett-típus (gmail / saját domain / egyéb ingyenes) × címforrás,
// a 12-01..12-12 közötti NEM újraküldött hideg levelek 24 órás valódi megnyitásából (bot/proxy nélkül), kis szegmens a
// szülő átlagára húzva … Kizárva: valaha visszapattant vagy elutasított cím, és aki már kapott tőlünk levelet.”).
//
// Measured on prod the same morning (the base below, read-only): gmail 792 letters 36,0 % · own domain 197 25,9 % ·
// other free 89 21,3 %; own_site 35,3 % · named_mailbox 34,0 % · portal 19,7 %. Those numbers are NOT in the code: the
// table is read from the letters each time (cached an hour).
//
// The base: cold_mail_log rows of the window (app setting OPEN_ESTIMATE_WINDOW_SETTING, default the owner's
// 12-01..12-12), source 'send', not a resend, the address never bounced / refused, and the first letter the address
// and the lead ever got. Opened = an email_open of kind 'open' (no bot, no proxy prefetch), not our own, within 24 h.
//
// The estimate (estimateOpen): the cell recipient type × source, pulled toward its parent by SHRINK_LETTERS
// pseudo-letters; the parent is what the two margins say together (type rate × source rate / overall rate), each
// margin itself pulled toward the overall rate. A big cell speaks for itself, a cell of a few letters says what its
// parent says.

import { sql } from "kysely";
import { db } from "../db/client.js";
import { getSetting } from "../console/appSettings.js";
import { FREEMAIL } from "../scraper/contactLedger.js";
import { parseResendFillWindow } from "./resendFill.js";

export type RecipientType = "gmail" | "own_domain" | "free";

/** How many letters' weight the parent carries against a cell (a method constant, not a rate). */
export const SHRINK_LETTERS = 20;
export const OPEN_ESTIMATE_WINDOW_SETTING = "outreach_open_estimate_window";
/** The owner's window (Production 2026-12-16), unless the setting names another. */
export const OPEN_ESTIMATE_DEFAULT_WINDOW = "2026-12-01..2026-12-12";
const CACHE_MS = 60 * 60_000;

/** gmail / the lead's own (any non-free) domain / another free provider. Pure. */
export function recipientType(address: string | null | undefined): RecipientType {
  const domain = (address ?? "").trim().toLowerCase().split("@")[1] ?? "";
  if (domain === "gmail.com" || domain === "googlemail.com") return "gmail";
  return domain && FREEMAIL.test(`@${domain}`) ? "free" : "own_domain";
}

/** The source key of a lead's contact evidence kind (none = no evidence recorded). Pure. */
export function sourceKey(kind: string | null | undefined): string {
  return (kind ?? "").trim() || "none";
}

export interface OpenCell {
  readonly n: number;
  readonly opens: number;
}
export interface OpenTable {
  readonly all: OpenCell;
  readonly byType: ReadonlyMap<string, OpenCell>;
  readonly bySource: ReadonlyMap<string, OpenCell>;
  readonly byCell: ReadonlyMap<string, OpenCell>;
}

const cellKey = (type: RecipientType, source: string): string => `${type}|${source}`;

/** The table of the base letters (one row a letter). Pure. */
export function buildOpenTable(rows: readonly { address: string; kind: string | null; opened: boolean }[]): OpenTable {
  const add = (m: Map<string, { n: number; opens: number }>, k: string, o: boolean): void => {
    const c = m.get(k) ?? { n: 0, opens: 0 };
    c.n += 1;
    if (o) c.opens += 1;
    m.set(k, c);
  };
  const byType = new Map<string, { n: number; opens: number }>();
  const bySource = new Map<string, { n: number; opens: number }>();
  const byCell = new Map<string, { n: number; opens: number }>();
  let n = 0;
  let opens = 0;
  for (const r of rows) {
    const t = recipientType(r.address);
    const s = sourceKey(r.kind);
    add(byType, t, r.opened);
    add(bySource, s, r.opened);
    add(byCell, cellKey(t, s), r.opened);
    n += 1;
    if (r.opened) opens += 1;
  }
  return { all: { n, opens }, byType, bySource, byCell };
}

const pulled = (c: OpenCell | undefined, prior: number): number => ((c?.opens ?? 0) + SHRINK_LETTERS * prior) / ((c?.n ?? 0) + SHRINK_LETTERS);

/** The expected 24-hour open rate of a letter to `address` whose lead's evidence is `kind`. Pure. */
export function estimateOpen(t: OpenTable, address: string | null | undefined, kind: string | null | undefined): number {
  if (!t.all.n) return 0;
  const pAll = t.all.opens / t.all.n;
  const type = recipientType(address);
  const source = sourceKey(kind);
  const pType = pulled(t.byType.get(type), pAll);
  const pSource = pulled(t.bySource.get(source), pAll);
  const parent = pAll > 0 ? Math.min(1, (pType * pSource) / pAll) : 0;
  return pulled(t.byCell.get(cellKey(type, source)), parent);
}

/** The base letters of the window (see the header). */
export async function loadOpenRows(win: { from: string; to: string }): Promise<{ address: string; kind: string | null; opened: boolean }[]> {
  const r = await sql<{ address: string; kind: string | null; opened: boolean }>`
    select c.address_key as address, ld.raw->'contactEvidence'->>'kind' as kind,
      exists (select 1 from email_open o where o.prospect_id = c.prospect_id and o.kind = 'open' and not o.own
              and o.at >= c.sent_at and o.at < c.sent_at + interval '24 hours') as opened
    from cold_mail_log c join lead ld on ld.id = c.lead_id
    where c.source = 'send' and not c.resend
      and c.sent_at >= ${win.from}::date and c.sent_at < ${win.to}::date + 1
      and not exists (select 1 from cold_mail_log b where b.address_key = c.address_key and (b.bounced_at is not null or b.bounce_status is not null))
      and not exists (select 1 from cold_mail_log e where (e.address_key = c.address_key or e.lead_id = c.lead_id) and e.sent_at < c.sent_at)`.execute(db);
  return r.rows;
}

let cache: { at: number; key: string; table: OpenTable } | null = null;

/** The table of the configured window, read at most once an hour. */
export async function openTable(now: Date = new Date()): Promise<OpenTable> {
  const win = parseResendFillWindow(await getSetting(OPEN_ESTIMATE_WINDOW_SETTING)) ?? parseResendFillWindow(OPEN_ESTIMATE_DEFAULT_WINDOW)!;
  const key = `${win.from}..${win.to}`;
  if (cache && cache.key === key && now.getTime() - cache.at < CACHE_MS) return cache.table;
  const table = buildOpenTable(await loadOpenRows(win));
  cache = { at: now.getTime(), key, table };
  return table;
}

/** Candidate rows in the warm boxes' order: the higher expected open first; equal estimates keep their order. Pure. */
export function byExpectedOpen<T>(rows: readonly T[], estimate: (r: T) => number): T[] {
  return rows
    .map((r, i) => ({ r, i, e: estimate(r) }))
    .sort((a, b) => b.e - a.e || a.i - b.i)
    .map((x) => x.r);
}
