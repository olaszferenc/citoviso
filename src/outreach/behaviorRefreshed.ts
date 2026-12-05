// ADR-0439 + owner 2026-12-05 — the „A TERVED FRISSÜLT” path, PREPARED and OFF.
//
// The owner's idea („minden ilyen régi fost nézzünk már át, főleg itt a visszatérőknél, hogy ha kell, akkor az új
// motorral generáljunk újat, és akár ez is lehetne a kommunikáció első körben”): a returning lead whose sent plan
// was refreshed by today's chain (src/generator/sentPlanRefresh.ts, same link) could get a message that the plan
// got better. The WORDING is the owner's (the coordinator asks him for it) — no text is written here.
//
// What exists today: the trigger (the plan's inputs.sentRefresh.at, verdict pass, every plan on the live link
// fresh) and the list of who WOULD get it (scripts/behavior-message.mts --refreshed). What does not: the copy,
// the send. `refreshedMessageEnabled()` is false while BEHAVIOR_REFRESHED_COPY is null, whatever the stored
// switch says, so nothing can go out before the owner's words are in.
//
// When the words arrive: the copy goes into behaviorMessageCopy.ts as a fourth trigger ('refreshed'), the
// behavior_message.trigger check constraint gets the value (migration), and the candidate list below joins
// listBehaviorCandidates — the one-message-per-person rule and every NEVER stop of ADR-0439 stay.

import { sql } from "kysely";
import { db } from "../db/client.js";
import { getSetting } from "../console/appSettings.js";
import { sentLinkFresh } from "../generator/sentPlanRefresh.js";

/** The owner's wording of the „a terved frissült” message — null until he gives it (no text is invented). */
export const BEHAVIOR_REFRESHED_COPY: null = null;

/** The stored switch of this message (app_setting) — inert while the copy is null. */
export const BEHAVIOR_REFRESHED_SETTING_KEY = "behavior_message_refreshed";

/** On only with the owner's copy in place AND the stored switch on. Today: always false. */
export async function refreshedMessageEnabled(): Promise<boolean> {
  if (BEHAVIOR_REFRESHED_COPY === null) return false;
  const raw = await getSetting(BEHAVIOR_REFRESHED_SETTING_KEY);
  try {
    return raw ? (JSON.parse(raw) as { enabled?: unknown }).enabled === true : false;
  } catch {
    return false;
  }
}

export interface RefreshedCandidate {
  readonly leadId: string;
  readonly leadName: string;
  readonly prospectId: string;
  /** When today's chain finished the refresh of the link's main plan (the trigger's time). */
  readonly refreshedAt: Date;
  /** Human visits on the lead's links after their cold outreach went out. */
  readonly visits: number;
}

/**
 * The returning leads (≥ 2 human visits after the send) whose live link was refreshed by today's chain with a
 * pass on every plan. Read-only. The NEVER stops of the behaviour message are applied when the send is wired.
 */
export async function listRefreshedCandidates(): Promise<RefreshedCandidate[]> {
  const rows = await sql<{ lead_id: string; name: string; prospect_id: string; refreshed_at: string; visits: number }>`
    select l.id as lead_id, l.name, p.id as prospect_id,
           (a.inputs->'sentRefresh'->>'at') as refreshed_at,
           (select count(*)::int from mock_view v join prospect px on px.id = v.prospect_id
             where px.lead_id = l.id and px.sent_at is not null and v.started_at >= px.sent_at
               and coalesce(v.device, '') <> 'bot') as visits
      from lead l
      join lateral (select * from prospect p where p.lead_id = l.id and p.archived_at is null
                     order by p.created_at desc limit 1) p on true
      join mock_artifact a on a.id = p.mock_artifact_id
     where p.sent_at is not null
       and a.inputs->'sentRefresh'->>'verdict' = 'pass'
       and a.inputs->'sentRefresh'->>'at' is not null
  `.execute(db);
  const out: RefreshedCandidate[] = [];
  for (const r of rows.rows) {
    if (r.visits < 2 || Number.isNaN(Date.parse(r.refreshed_at))) continue;
    if (!(await sentLinkFresh(r.prospect_id))) continue;
    out.push({ leadId: r.lead_id, leadName: r.name, prospectId: r.prospect_id, refreshedAt: new Date(r.refreshed_at), visits: r.visits });
  }
  return out.sort((a, b) => b.visits - a.visits || +b.refreshedAt - +a.refreshedAt);
}
