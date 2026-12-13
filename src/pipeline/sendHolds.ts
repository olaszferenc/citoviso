// THE SEND GATE'S HOLDS AT THE CHAIN'S ENTRY (Production coordinator 2026-12-09: „ne gyártsunk és ne ellenőrizzünk
// küldhetetlen leadnek tervet”). Measured on prod 12-09 21:30 UTC: the owner's page showed 8 offers while 57 rows stood
// „JÓVÁHAGYÁSRA VÁR (egylépéses átnéző: MEHET)” — of the 64 measured at 20:00, 23 were held by the e-mail gate
// (emailHoldsFor: a portal's / role desk's mailbox, a twin of a lodging already mailed), 9 by the phone gate
// (phoneHoldsFor) and 2 by the lodging match (lodgingMatchHold). Each of them had cost two plans, two renders and a
// review on a box whose render gate is the bottleneck (load 10–18 on 8 vCPU).
//
// So the SAME verdicts — the page's and the send gate's own functions, not a copy — run before the machine work: the
// main plan, the second plan and the one-pass review (the dev chain, ~/rc-briefs/uj-lanc/lanc.sh via
// scripts/chain-holds.mts) and the refresh / render gate of the waiting rows (generator/mockRefresh.ts). Nothing is
// written: a held lead is only left out, so when its reason goes (the contact station gives a new address, a twin
// is ruled apart, the agency's address is cleaned off), it comes back on the next read by itself.
//
// Only the holds that stand whatever else is in the queue (TwinHoldOpts.certain): a portal / role / public-body
// mailbox, an agency's address or number, a refused lodging on the number, a twin of a member already going or ruled
// on by the owner, a name that is only a town's, a city far from the pin. A twin group with no member going is NOT
// held here — which member the page offers depends on which plans pass, so each twin gets its plans.
// The contact evidence (ADR-0539) is NOT among them (owner 2026-12-07: „Szarok a kontakt igazolásra”): it is checked
// at the send only.
import { sql } from "kysely";
import { db } from "../db/client.js";
import { countryOf } from "../country.js";
import { emailHoldsFor, lodgingTwinHoldsFor, phoneHoldsFor } from "../outreach/sharedContactGate.js";
import { isTestLeadName } from "../outreach/ownerTestPhone.js";
import { lodgingMatchHold } from "../scraper/lodgingMatch.js";
import { GATE_HOLD_PREFIX, QA_WAIT_NOTE, QA_WAIT_NOTE_LEGACY, SECOND_PLAN_CHAIN_NOTE_HEAD, SEND_HOLD_CHAIN_PREFIX } from "../outreach/mockQaReview.js";

/** Leads read per query (the id list goes into one `in (…)`). */
const CHUNK = 500;

type LeadRow = {
  id: string;
  name: string;
  city: string | null;
  email: string | null;
  website: string | null;
  country: string | null;
  area_country: string | null;
  lat: number | null;
  lng: number | null;
};

/**
 * For each asked lead the reason the send gate would surely hold it (Hungarian, operator-facing), or nothing.
 * Unknown ids are skipped. An error in one gate is not swallowed: the caller decides (the chain's filter fails open).
 */
export async function chainSendHolds(leadIds: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const ids = [...new Set(leadIds.filter((id) => /^[0-9a-f-]{36}$/i.test(id)))];
  if (!ids.length) return out;
  const rows: LeadRow[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK);
    const r = await sql<LeadRow>`
      select l.id::text as id, l.name, l.raw->>'city' as city, l.raw->>'email' as email, l.raw->>'website' as website,
             l.raw->>'country' as country, l.lat, l.lng,
             (select sd.country from scrape_run sr join scraper_definition sd on sd.id = sr.scraper_definition_id
               where sr.id = l.scrape_run_id) as area_country
        from lead l
       where l.id::text in (${sql.join(part)})`.execute(db);
    rows.push(...r.rows);
  }
  const leads = rows
    .filter((r) => !isTestLeadName(r.name))
    .map((r) => ({ ...r, cc: countryOf({ country: r.country }, r.area_country) }));
  if (!leads.length) return out;
  const put = (id: string, why: string): void => {
    if (!out.has(id)) out.set(id, why);
  };
  // the lodging match first: it needs no query (lodgingMatch.ts — the page and the send hold it the same way)
  for (const l of leads) {
    const why = lodgingMatchHold({ name: l.name, city: l.city, country: l.cc, lat: l.lat, lng: l.lng });
    if (why) put(l.id, why);
  }
  const mail = await emailHoldsFor(
    leads.map((l) => ({ leadId: l.id, email: l.email, name: l.name, city: l.city, country: l.cc, lat: l.lat, lng: l.lng, website: l.website })),
    { certain: true },
  );
  for (const [id, why] of mail) put(id, why);
  const phone = await phoneHoldsFor(
    leads.map((l) => ({ leadId: l.id, name: l.name })),
    { certain: true },
  );
  for (const [id, why] of phone) put(id, why);
  const twin = await lodgingTwinHoldsFor(
    leads.map((l) => ({ leadId: l.id, name: l.name, city: l.city, website: l.website, country: l.cc })),
    { certain: true },
  );
  for (const [id, why] of twin) put(id, why);
  return out;
}

/** The rows of `rows` whose lead the send gate would NOT surely hold (one chainSendHolds read for the batch). */
export async function withoutSendHolds<T>(rows: readonly T[], leadOf: (r: T) => string): Promise<{ kept: T[]; held: number }> {
  if (!rows.length) return { kept: [], held: 0 };
  const holds = await chainSendHolds(rows.map(leadOf));
  if (!holds.size) return { kept: [...rows], held: 0 };
  const kept = rows.filter((r) => !holds.has(leadOf(r)));
  return { kept, held: rows.length - kept.length };
}

/** The note of a chain row held by the send gate (mockQaReview.SEND_HOLD_CHAIN_PREFIX + the hold's reason). */
export function sendHoldChainNote(why: string): string {
  return `${SEND_HOLD_CHAIN_PREFIX} ${why}`.slice(0, 1000);
}

/**
 * THE NOTE FOLLOWS THE SEND HOLD (Production coordinator 12-13, „egyik se ragadjon ott”). The refresh and the render gate leave
 * out a row whose lead the send gate would surely hold (withoutSendHolds above), but nothing told the row so: it kept its
 * waiting note („gépi kapura vár”) and waited for a verdict that never came — measured on prod 12-13 10:30 UTC: 141 of the
 * 157 rows „24 órája nincs ítélet” (twins 105, an agency's number 7, a lead named for its town / a doubtful match 24, …).
 * Every maintenance firing, with the same verdicts (chainSendHolds):
 *   · a held row waiting for the gate (QA_WAIT_NOTE / legacy, a gate hold, the dispatcher's second-plan hold) whose lead is
 *     held → SEND_HOLD_CHAIN_PREFIX + the reason (moves on, with its reason);
 *   · a row under that prefix whose hold is gone → QA_WAIT_NOTE (back to the gate; its verdicts decide the rest);
 *     its reason changed → the note follows.
 * The owner's page rows (APPROVAL_PENDING_NOTE) and the queued rows are not touched: the page and the sender hold them
 * themselves. A gate error writes nothing (fail closed on writes, the chain's filter stays as it was).
 */
export async function syncChainSendHolds(): Promise<{ held: number; released: number; updated: number; error?: string }> {
  const rows = await db
    .selectFrom("outreach_dispatch")
    .select(["id", "lead_id", "note"])
    .where("status", "=", "held")
    .where((eb) =>
      eb.or([
        eb("note", "in", [QA_WAIT_NOTE, QA_WAIT_NOTE_LEGACY]),
        eb("note", "like", `${GATE_HOLD_PREFIX}%`),
        eb("note", "like", `${SECOND_PLAN_CHAIN_NOTE_HEAD}%`),
        eb("note", "like", `${SEND_HOLD_CHAIN_PREFIX}%`),
      ]),
    )
    .execute();
  const out = { held: 0, released: 0, updated: 0 };
  if (!rows.length) return out;
  let holds: Map<string, string>;
  try {
    holds = await chainSendHolds(rows.map((r) => String(r.lead_id)));
  } catch (e) {
    return { ...out, error: (e as Error).message };
  }
  for (const r of rows) {
    const note = r.note ?? "";
    const why = holds.get(String(r.lead_id));
    const parked = note.startsWith(SEND_HOLD_CHAIN_PREFIX);
    let want: string | null = null;
    if (why) want = sendHoldChainNote(why);
    else if (parked) want = QA_WAIT_NOTE;
    if (!want || want === note) continue;
    const u = await db
      .updateTable("outreach_dispatch")
      .set({ note: want })
      .where("id", "=", r.id)
      .where("status", "=", "held")
      .where("note", "=", note)
      .executeTakeFirst();
    const n = Number(u.numUpdatedRows ?? 0);
    if (!why) out.released += n;
    else if (parked) out.updated += n;
    else out.held += n;
  }
  return out;
}
