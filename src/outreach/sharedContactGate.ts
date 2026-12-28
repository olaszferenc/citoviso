// SHARED-CONTACT gate: a cold message must not go to an address or number that
// also belongs to ANOTHER live lead, unless a human ruled that the two share an
// owner.
//
// WHY (owner, 2026-09-28): the worst outcome of a wrong match is not a missed lead
// but a mock for business A landing in the inbox of its competitor next door. The
// dev stock measured the risk as real, not theoretical: eight neighbour pairs where
// the medium-confidence side carries the other's phone/e-mail (Anchor Apartmanház ←
// BL YachtClub, Anita Apartman ← Judit Apartmanház, Naro Camping ← Hotel Jogar, …),
// plus intermediary addresses sitting as the primary contact of several leads
// (a portal's support@ on three, one agency gmail on ten).
//
// A shared contact is AMBIGUOUS on its own — one owner with two houses is legitimate
// (duplicates.ts). So the machine does not decide which lead the contact belongs to;
// it stops the send and names the other leads. The operator's ruling on the
// Duplikátumok page releases it:
//   · same_owner → the contact is legitimately shared → sendable
//   · duplicate  → the loser is disqualified, so it no longer counts here
//   · unrelated  → two different businesses on ONE contact: at least one of them is
//                  wrong, so the block STAYS — the fix is correcting the contact.

import { sql } from "kysely";
import { db } from "../db/client.js";
import { normalizeEmail } from "../email/address.js";
import { ELEK_EMAIL } from "../elek/park.js";
import { phoneKey } from "../scraper/contactLedger.js";
import type { QualifiedLead } from "../scraper/types.js";
import { leadEmails } from "../email/leadEmails.js";
import { countryConfigSync, countryOf } from "../country.js";
import { normalizePhoneIn, type PhoneRules } from "../text/phoneCountry.js";
import { isTestLeadName } from "./ownerTestPhone.js";
import { foreignMailboxReason, isReservedTestMailbox } from "../scraper/foreignMailbox.js";
import { ownSiteSightingIsForeign } from "../scraper/qualify.js";
import { siteTwinKey } from "../scraper/dedupe.js";
import { genericNameWords } from "../scraper/genericWords.js";
import { contradictionHold, foreignCountryDomain } from "../scraper/contactEvidence.js";

/** Leads that no longer receive anything — their contacts cannot collide. */
export const INACTIVE = ["terminated", "disqualified"] as const;

/** Same threshold as the Duplikátumok page: a value on more leads than this is an intermediary's. */
export const INTERMEDIARY_MIN = 7;

export type ContactKind = "email" | "phone";

function keyOf(kind: ContactKind, value: string, rules: PhoneRules | null = null): string | null {
  if (kind === "email") {
    const e = normalizeEmail(value);
    return e.includes("@") ? e : null;
  }
  // ADR-0455 (ország-réteg 3/4): a number of a NON-Hungarian-plan country is first read in its
  // lead's country ("777 123 456" → +420777123456), so the national and the "+CC" spelling of
  // one number get one key. The Hungarian plan (and a lead without a row) keeps phoneKey as is.
  const e164 = rules && rules.phonePlan !== "hu" ? normalizePhoneIn(value, rules) : null;
  const p = phoneKey(e164 ?? value);
  return p.length >= 8 ? p : null;
}

/** The phone rules of the lead a raw record belongs to (its own country; no row → null). */
function rulesOfRaw(raw: { readonly country?: unknown }): PhoneRules | null {
  return countryConfigSync(countryOf(raw));
}

/** Every e-mail/phone this lead is known by: the primaries (all of the lead's e-mail
 *  addresses, ADR-0321) plus the ACCEPTED ledger entries. */
export function contactKeysOf(raw: QualifiedLead, kind: ContactKind): Set<string> {
  const out = new Set<string>();
  const primaries = kind === "email" ? leadEmails(raw) : raw.phone ? [raw.phone] : [];
  const values = [
    ...primaries,
    // A sighting read off an aggregator / portal page stored as the website is a stranger's (ownSiteSightingIsForeign).
    ...(raw.contacts ?? []).filter((c) => c.kind === kind && c.accepted && !ownSiteSightingIsForeign(c)).map((c) => c.value),
  ];
  const rules = kind === "phone" ? rulesOfRaw(raw) : null;
  for (const v of values) {
    const k = keyOf(kind, v, rules);
    if (k) out.add(k);
  }
  return out;
}

/**
 * WRONG RECIPIENT, RULED (owner 2026-11-09, Benó Balatongyörök ↔ BeNo Kőröshegy): a prospect was
 * mailed to an address a curator LATER took off its lead (`raw.emailCuratedAt` after the prospect
 * was made, and the lead no longer carries it). That mail went to the wrong business — the
 * mailbox's real owner never got an outreach for THEIR lodging, so the old prospect neither makes
 * the address a foreign holder's nor a "twin already contacted". Without the curator's later
 * removal nothing changes: a prospect address still counts.
 */
function curatedAwayFrom(
  raw: Pick<QualifiedLead, "email" | "otherEmails" | "contacts"> & { readonly emailCuratedAt?: string | null },
  emailKey: string,
  prospectCreatedAt: unknown,
): boolean {
  if (!raw.emailCuratedAt || !prospectCreatedAt) return false;
  const curated = new Date(raw.emailCuratedAt).getTime();
  const made = new Date(prospectCreatedAt as string | number | Date).getTime();
  if (!Number.isFinite(curated) || !Number.isFinite(made) || curated <= made) return false;
  return !contactKeysOf(raw as QualifiedLead, "email").has(emailKey);
}

/**
 * Other live leads that carry this contact and are NOT released by a same_owner /
 * duplicate ruling. Empty = the contact is this lead's alone (or ruled shared).
 */
export async function foreignHoldersOf(
  leadId: string,
  kind: ContactKind,
  value: string,
  /** The query executor — a check passes its rolled-back transaction. */
  q: Pick<typeof db, "selectFrom"> = db,
): Promise<{ id: string; name: string; city?: string }[]> {
  // The asked value is read in the asking lead's own country (ADR-0455) — a national-format
  // number of a Czech lead keys the same as the "+420" spelling another lead holds.
  const own =
    kind === "phone"
      ? await q.selectFrom("lead").select(sql<string | null>`raw->>'country'`.as("country")).where("id", "=", leadId).executeTakeFirst()
      : undefined;
  const target = keyOf(kind, value, own ? rulesOfRaw({ country: own.country }) : null);
  if (!target) return [];

  const rows = await q
    .selectFrom("lead")
    .select(["id", "name", "raw"])
    .where("id", "!=", leadId)
    .where("lifecycle_status", "not in", [...INACTIVE])
    .execute();

  const holders = new Map<string, { id: string; name: string; city?: string }>();
  for (const r of rows) {
    const raw = (typeof r.raw === "string" ? JSON.parse(r.raw) : r.raw) as QualifiedLead;
    if (contactKeysOf(raw, kind).has(target)) {
      holders.set(r.id, { id: r.id, name: r.name, city: raw.city });
    }
  }

  // A prospect row IS the address we would mail — another lead's prospect on the
  // same mailbox is the same collision, even if its lead record says otherwise.
  if (kind === "email") {
    const pros = await q
      .selectFrom("prospect")
      .innerJoin("lead", "lead.id", "prospect.lead_id")
      .select([
        "lead.id as id",
        "lead.name as name",
        "prospect.contact_email as email",
        "prospect.created_at as createdAt",
        sql<QualifiedLead & { emailCuratedAt?: string | null }>`jsonb_build_object('email', lead.raw->'email', 'otherEmails', lead.raw->'otherEmails', 'contacts', lead.raw->'contacts', 'emailCuratedAt', lead.raw->'emailCuratedAt', 'website', lead.raw->'website', 'city', lead.raw->'city', 'country', lead.raw->'country')`.as("raw"),
      ])
      .where("lead.id", "!=", leadId)
      .where("lead.lifecycle_status", "not in", [...INACTIVE])
      .where("prospect.contact_email", "is not", null)
      .execute();
    for (const p of pros) {
      const praw = (typeof p.raw === "string" ? JSON.parse(p.raw) : p.raw) as QualifiedLead & { emailCuratedAt?: string | null };
      if (!holders.has(p.id) && keyOf("email", p.email ?? "") === target && !curatedAwayFrom(praw, target, p.createdAt)) {
        holders.set(p.id, { id: p.id, name: p.name });
      }
    }
  }
  if (!holders.size) return [];

  const released = await q
    .selectFrom("lead_link")
    .select(["lead_a", "lead_b"])
    .where("verdict", "in", ["same_owner", "duplicate"])
    .where((eb) => eb.or([eb("lead_a", "=", leadId), eb("lead_b", "=", leadId)]))
    .execute();
  for (const l of released) holders.delete(l.lead_a === leadId ? l.lead_b : l.lead_a);

  return [...holders.values()];
}

/**
 * The approval page's view of the e-mail gate above, for MANY leads in one pass (owner
 * 2026-11-29: a lead whose letter would go to a portal's address stood on the owner's page).
 * For each asked lead: the reason it is NOT offered, or nothing. One query instead of
 * foreignHoldersOf's whole-table read per lead (the page lists ~500).
 *   · a mailbox that is not the lodging's (foreignMailbox.ts) → never offered;
 *   · an address on INTERMEDIARY_MIN or more active leads → an agency's → none of them offered
 *     (info@prominens.hr on 9);
 *   · a smaller group on one address is ONE owner's several lodgings → ONE outreach (coordinator
 *     2026-10-09, re-stated 2026-11-29 after this filter hid both halves of Apartmani Zora,
 *     Villa Lozica, Škarpa): exactly one member stays — the one already going (a queued or sent
 *     dispatch row), else the first of the page by queue time, then id; the rest wait as twins.
 * A `duplicate` loser is disqualified, so it is no longer an active holder here.
 */
export async function emailHoldsFor(
  leads: readonly {
    readonly leadId: string;
    readonly email: string | null;
    readonly name?: string | null;
    /** The lead's place — a town-named free mailbox of its own village is the town's (publicBodyMailbox ④). */
    readonly city?: string | null;
    readonly country?: string | null;
    readonly lat?: number | null;
    readonly lng?: number | null;
    /** The stored website: an address read off a bot wall's URL is no contact (foreignMailboxReason). */
    readonly website?: string | null;
  }[],
  opts: TwinHoldOpts = {},
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const asked = new Map<string, string>(); // leadId → key
  for (const l of leads) {
    const k = keyOf("email", l.email ?? "");
    // Fixtures on reserved test domains share one address on purpose (approval-chain-e2e …).
    if (!k || k === normalizeEmail(ELEK_EMAIL) || isTestLeadName(l.name ?? "") || isReservedTestMailbox(k)) continue;
    const foreign = foreignMailboxReason(k, l);
    if (foreign) {
      out.set(l.leadId, foreign);
      continue;
    }
    asked.set(l.leadId, k);
  }
  if (!asked.size) return out;
  // The lodging gave this address itself on our request form (contactEvidence kind `requested`, owner 2026-12-07): it
  // is THIS lead's, whoever else carries it — an earlier name-match on another lead (Leander, 12-07: the Keszthely
  // guesthouse's own address mailed as the Sárvár „Leander Apartman”) does not hold the lodging's own outreach.
  const requested = await sql<{ id: string }>`
    select l.id::text as id from lead l
     where l.id::text in (${sql.join([...asked.keys()])})
       and l.raw->'contactEvidence'->>'kind' = 'requested'
       and lower(btrim(l.raw->'contactEvidence'->>'email')) = lower(btrim(l.raw->>'email'))`.execute(db);
  for (const r of requested.rows) asked.delete(r.id);
  if (!asked.size) return out;
  // Another country's domain than the lead's (foreignCountryDomain, QA-1 2026-12-12: „West City Apartman”, Budapest ←
  // info@westcity-apartments.gr): held unless a current evidence ties this very address to the lodging — its own site,
  // portal page or Maps card (the evidence runner hands such an address back at once).
  const foreignIds = leads.filter((l) => asked.has(l.leadId) && foreignCountryDomain(asked.get(l.leadId), l.country, l.website)).map((l) => l.leadId);
  if (foreignIds.length) {
    const proven = new Set(
      (
        await sql<{ id: string }>`
          select l.id::text as id from lead l
           where l.id::text in (${sql.join(foreignIds)})
             and lower(btrim(l.raw->'contactEvidence'->>'email')) = lower(btrim(l.raw->>'email'))`.execute(db)
      ).rows.map((r) => r.id),
    );
    for (const l of leads) {
      if (!foreignIds.includes(l.leadId) || proven.has(l.leadId)) continue;
      out.set(l.leadId, `a cím más ország domainjén van (.${foreignCountryDomain(asked.get(l.leadId), l.country, l.website)}), és semmilyen forrás nem köti a szálláshoz`);
      asked.delete(l.leadId);
    }
    if (!asked.size) return out;
  }
  const keys = [...new Set(asked.values())];
  const holders = await sql<{ key: string; id: string }>`
    select distinct lower(btrim(e.v)) as key, l.id::text as id
      from lead l
      cross join lateral (
        select l.raw->>'email' as v
        union all
        select oe from jsonb_array_elements_text(
          case when jsonb_typeof(l.raw->'otherEmails') = 'array' then l.raw->'otherEmails' else '[]'::jsonb end) oe
      ) e
     where l.lifecycle_status not in (${sql.join([...INACTIVE])})
       and lower(btrim(e.v)) in (${sql.join(keys)})`.execute(db);
  const groupIds = new Map<string, Set<string>>();
  for (const h of holders.rows) (groupIds.get(h.key) ?? groupIds.set(h.key, new Set()).get(h.key)!).add(h.id);
  const shared = [...groupIds.values()].filter((g) => g.size > 1);
  const states = await twinStates([...new Set(shared.flatMap((g) => [...g]))]);
  const byKey = new Map<string, Map<string, TwinState>>();
  for (const [k, g] of groupIds) {
    if (g.size < 2) continue;
    byKey.set(k, new Map([...g].map((id) => [id, states.get(id) ?? { going: false, order: `9999|${id}` }])));
  }
  for (const [id, why] of decideSharedEmailHolds(asked, byKey, opts)) out.set(id, why);
  return out;
}

/**
 * How a twin group's keeper is picked by the many-lead holds below (emailHoldsFor, phoneHoldsFor, lodgingTwinHoldsFor):
 *   · default — among the asked leads (the owner's page: the first offer of the group stays);
 *   · `wholeGroup` — over the whole group, as the send does (the re-judging of held rows);
 *   · `certain` — only the holds that stand WHATEVER else is asked: a member already going, or one the owner ruled on,
 *     takes the place; with neither, the asked lead is its own keeper (not held). The chain's entry (pipeline/sendHolds.ts,
 *     12-09) uses it: a lead held there gets no machine time, so it must be one the page and the send would surely hold —
 *     never the twin of a member that may itself never reach the page.
 */
export type TwinHoldOpts = { readonly wholeGroup?: boolean; readonly certain?: boolean };

/** One holder of a shared address: already contacted / on its way, and its place in the queue. */
export interface TwinState {
  /** A queued or sent dispatch row, or a prospect with a sent mail — this member IS the outreach. */
  readonly going: boolean;
  /** Its earliest (non-cancelled) dispatch queue time, then its id — "9999|id" when it has none. */
  readonly order: string;
  /** The owner said Mehet to one of its plans (inputs.ownerApproval) — preferred when none is going (coordinator 12-04). */
  readonly approved?: boolean;
  /**
   * The owner already RULED on this member on the approval page — Mehet, „Nem mehet ki” or a „Hibás” mark (fix_mark).
   * Owner 12-09 („ezt már egyszer tuti jóváhagytam”, Fülöp Vendégház on two Maps pins): the ruled member is the
   * lodging's one row, its twin never comes to the page; the re-plan of a „Hibás” mark brings back the ruled one.
   */
  readonly ruled?: boolean;
}

/** The dispatch notes the approval page writes on the owner's decision (approvalQueue.decideApproval, `<note> · <by>`). */
export const OWNER_APPROVED_NOTE = "tulaj jóváhagyta (jóváhagyó lap)";
export const OWNER_REJECTED_NOTE = "tulaj: nem mehet ki (jóváhagyó lap)";

const byOrder = (st: ReadonlyMap<string, TwinState>) => (a: string, b: string): number =>
  (st.get(a)?.order ?? `9999|${a}`).localeCompare(st.get(b)?.order ?? `9999|${b}`);

/**
 * ONE OWNER, ONE OUTREACH (coordinator 2026-10-09 / 2026-11-29): of a small group of leads on one
 * address, the member that gets the outreach. The one already going (first by queue order when
 * several), else the first of `candidates` (the page's offer) — or of the whole group when no
 * candidate is named (a send with no page behind it). Pure; the page and the send gate share it.
 */
export function pickTwinKeeper(states: ReadonlyMap<string, TwinState>, candidates?: readonly string[]): string | undefined {
  const ids = [...states.keys()];
  const going = ids.filter((id) => states.get(id)?.going).sort(byOrder(states));
  if (going.length) return going[0];
  // Owner 12-09: a member the owner already ruled on (Mehet / Nem / Hibás) is the lodging's one row — over the WHOLE group,
  // not only the page's offer (the „Hibás” twin is off the page while the fixer works on it; its twin must not take its
  // place). Coordinator 12-04: of those, one the owner said Mehet to goes first.
  const ruled = ids.filter((id) => states.get(id)?.ruled || states.get(id)?.approved);
  if (ruled.length) {
    const approvedFirst = (a: string, b: string): number =>
      Number(!!states.get(b)?.approved) - Number(!!states.get(a)?.approved) || byOrder(states)(a, b);
    return ruled.sort(approvedFirst)[0];
  }
  const pool = candidates?.length ? [...candidates] : ids;
  return pool.sort(byOrder(states))[0];
}

/**
 * The grouping decision of emailHoldsFor, pure (the guard and the prod measurement run it on
 * real rows). `asked`: page lead → its address key; `byKey`: address key → every active holder →
 * its TwinState. A page lead missing from its group's states counts as not going, unqueued.
 */
export function decideSharedEmailHolds(
  asked: ReadonlyMap<string, string>,
  byKey: ReadonlyMap<string, ReadonlyMap<string, TwinState>>,
  opts: TwinHoldOpts = {},
): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, members] of byKey) {
    if (members.size < 2) continue;
    const onPage = [...asked].filter(([, kk]) => kk === k).map(([id]) => id);
    if (!onPage.length) continue;
    if (members.size >= INTERMEDIARY_MIN) {
      for (const id of onPage) {
        out.set(id, `ez az e-mail-cím (${k}) további ${members.size - 1} szálláson is szerepel — közvetítő vagy iroda címe`);
      }
      continue;
    }
    const keep = opts.certain ? undefined : pickTwinKeeper(members, onPage);
    for (const id of onPage) {
      if (id !== (keep ?? pickTwinKeeper(members, [id]))) out.set(id, `TARTVA iker: ez az e-mail-cím (${k}) egy gazda több szállásáé — egy megkeresés megy`);
    }
  }
  return out;
}

/** The TwinState of each lead (one query). */
export async function twinStates(
  ids: readonly string[],
  q: Pick<typeof db, "selectFrom"> = db,
): Promise<Map<string, TwinState>> {
  const out = new Map<string, TwinState>();
  if (!ids.length) return out;
  const rows = await q
    .selectFrom("lead as l")
    .select([
      sql<string>`l.id::text`.as("id"),
      sql<boolean>`(exists (select 1 from outreach_dispatch d where d.lead_id = l.id and d.status in ('queued', 'sent'))
                  or exists (select 1 from prospect p where p.lead_id = l.id and (p.sent_at is not null or p.email_sent_at is not null)))`.as("going"),
      sql<string | null>`(select to_char(min(d.queued_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') from outreach_dispatch d
                          where d.lead_id = l.id and d.status <> 'cancelled')`.as("first_q"),
      sql<boolean>`exists (select 1 from outreach_dispatch d join mock_artifact a on a.id = d.artifact_id
                   where d.lead_id = l.id and d.status <> 'cancelled' and a.inputs ? 'ownerApproval')`.as("approved"),
      sql<boolean>`(exists (select 1 from fix_mark f where f.lead_id = l.id)
                  or exists (select 1 from outreach_dispatch d where d.lead_id = l.id
                              and (d.note like ${`${OWNER_APPROVED_NOTE}%`} or d.note like ${`${OWNER_REJECTED_NOTE}%`})))`.as("ruled"),
    ])
    .where(sql<boolean>`l.id::text in (${sql.join([...ids])})`)
    .execute();
  for (const r of rows) out.set(r.id, { going: r.going === true, order: `${r.first_q ?? "9999"}|${r.id}`, approved: r.approved === true, ruled: r.ruled === true });
  return out;
}

/**
 * The gate itself: the operator-facing reason when the send must stop, or null.
 * `exempt` covers the owner's own test identities (Elek's address, allowlisted
 * test numbers) — they sit on several test leads BY DESIGN.
 */
export async function sharedContactBlocks(
  leadId: string,
  kind: ContactKind,
  value: string,
  exempt = false,
  /** A later letter to an address our earlier letter reached (contactEvidence.contradictionHold `deliveredBefore`). */
  opts: { readonly deliveredBefore?: boolean } = {},
): Promise<string | null> {
  if (exempt) return null;
  if (kind === "email" && normalizeEmail(value) === normalizeEmail(ELEK_EMAIL)) return null;
  // Not the lodging's mailbox at all (a portal's, a role desk's — foreignMailbox.ts): held
  // whoever else carries it.
  if (kind === "email") {
    const self = await db
      .selectFrom("lead")
      .select([
        "name",
        "lat",
        "lng",
        sql<string | null>`raw->>'city'`.as("city"),
        sql<string | null>`raw->>'country'`.as("country"),
        sql<string | null>`raw->>'website'`.as("website"),
        sql<string | null>`raw->'contactEvidence'->>'email'`.as("evidence_email"),
        sql<string | null>`raw->'contactEvidence'->>'kind'`.as("evidence_kind"),
        sql<string | null>`raw->'contactEvidence'->>'contraRule'`.as("evidence_contra"),
        sql<string | null>`raw->'contactEvidence'->>'addrRule'`.as("evidence_addr"),
      ])
      .where("id", "=", leadId)
      .executeTakeFirst();
    const foreign = foreignMailboxReason(value, self ?? undefined);
    if (foreign) return `${foreign}. Add meg a lead saját elérhetőségét a Begyűjtött adatok panelen.`;
    // A free mailbox carrying ANOTHER lodging's name, with no source tying it to this lead (ADR-0539,
    // contradictionHold): not sent — also a row the evidence runner never judged (an owner-approved queue row).
    const contra = self ? contradictionHold(value, self, { email: self.evidence_email, kind: self.evidence_kind, contraRule: self.evidence_contra, addrRule: self.evidence_addr }, { deliveredBefore: opts.deliveredBefore }) : null;
    if (contra) return `${contra}.`;
  }

  const what = kind === "email" ? "e-mail-cím" : "telefonszám";
  // ELUTASÍTÓ SOHA TÖBBÉ (owner 10-26; coordinator 12-04): a lodging on this contact refused or was ruled „ne keressük” —
  // nobody on the shared contact gets a letter, whatever the group rule would pick.
  const refused = await refusedHoldersOf(leadId, kind, value);
  if (refused.length) {
    const on = kind === "email" ? "ezen az e-mail-címen" : "ezen a telefonszámon";
    return `TARTVA: ${on} (${value}) egy elutasító szállás is szerepel (${refused[0].name}) — a közös elérhetőségre senki nem kap levelet.`;
  }

  const others = await foreignHoldersOf(leadId, kind, value);
  if (!others.length) return null;

  if (others.length + 1 >= INTERMEDIARY_MIN) {
    return (
      `ez a ${what} (${value}) további ${others.length} szálláson is szerepel — közvetítő vagy iroda címe, ` +
      `nem a szállás saját elérhetősége. Add meg a lead saját elérhetőségét a Begyűjtött adatok panelen.`
    );
  }
  // ONE OWNER, ONE OUTREACH (coordinator 2026-11-29: „a küldés-kapu UGYANAZT a »csoportból egy«
  // döntést használja”): an e-mail address on a small group of leads is one owner's several
  // lodgings — the group's keeper (pickTwinKeeper, the very choice the approval page offers) is
  // sent without a same_owner ruling, every other member never. The agency case is above.
  if (kind === "email") {
    const st = await twinStates([leadId, ...others.map((o) => o.id)]);
    const keeper = pickTwinKeeper(st);
    if (keeper === leadId) return null;
    const k = others.find((o) => o.id === keeper);
    return (
      `TARTVA iker: ez az e-mail-cím (${value}) egy gazda több szállásáé — egy megkeresés megy, ` +
      `azt ${k ? (k.city ? `${k.name} (${k.city})` : k.name) : "egy másik szállás"} kapja.`
    );
  }
  // ONE OWNER, ONE OUTREACH on a shared PHONE too (coordinator 12-04, „csoportból egy”): a small group on one number gets
  // exactly one letter — the member already going, else one the owner said Mehet to, else the first by queue order; the
  // rest are twins. 12-04: 14 owner-approved rows stood on a shared number with no member ever sent (a deadlock).
  // A human ruled a member a DIFFERENT owner (`unrelated`): the number is at least one stranger's — nobody goes on it.
  const unrelated = await db
    .selectFrom("lead_link")
    .select(["lead_a", "lead_b"])
    .where("verdict", "=", "unrelated")
    .where((eb) => eb.or([eb("lead_a", "=", leadId), eb("lead_b", "=", leadId)]))
    .execute();
  const strangers = new Set(unrelated.map((l) => (l.lead_a === leadId ? l.lead_b : l.lead_a)));
  // A [TESZT] lead on the number (the house's own test identity) or a [TESZT] lead asking: no group rule — the owner's
  // test number never makes a real lead the group's one outreach, and a test lead is exempt only by its own allowlist.
  const selfName = (await db.selectFrom("lead").select("name").where("id", "=", leadId).executeTakeFirst())?.name ?? "";
  if (isTestLeadName(selfName) || others.some((o) => isTestLeadName(o.name)) || others.some((o) => strangers.has(o.id))) {
    const names = others.slice(0, 3).map((o) => (o.city ? `${o.name} (${o.city})` : o.name)).join(", ");
    return (
      `ez a ${what} (${value}) egy másik szálláshoz is tartozik: ${names}${others.length > 3 ? " …" : ""} — ` +
      `lehet, hogy a szomszédé, és akkor a mock a konkurenshez menne. Ha azonos a tulaj, jelöld így a Duplikátumok lapon; ` +
      `ha nem, javítsd a lead elérhetőségét.`
    );
  }
  const st = await twinStates([leadId, ...others.map((o) => o.id)]);
  const keeper = pickTwinKeeper(st);
  if (keeper === leadId) return null;
  const k = others.find((o) => o.id === keeper);
  return (
    `TARTVA iker: ez a telefonszám (${value}) egy gazda több szállásáé — egy megkeresés megy, ` +
    `azt ${k ? (k.city ? `${k.name} (${k.city})` : k.name) : "egy másik szállás"} kapja.`
  );
}

/** A lead that refused (an unsubscribed prospect) or was ruled „ne keressük” (contact_block_at) — any lifecycle. */
const REFUSED_LEAD_SQL = sql<boolean>`(lead.contact_block_at is not null
  or exists (select 1 from prospect rp where rp.lead_id = lead.id and rp.unsubscribed_at is not null))`;

/** Other leads on this contact that refused or were ruled „ne keressük” (ELUTASÍTÓ SOHA TÖBBÉ). */
export async function refusedHoldersOf(
  leadId: string,
  kind: ContactKind,
  value: string,
  q: Pick<typeof db, "selectFrom"> = db,
): Promise<{ id: string; name: string }[]> {
  const own =
    kind === "phone"
      ? await q.selectFrom("lead").select(sql<string | null>`raw->>'country'`.as("country")).where("id", "=", leadId).executeTakeFirst()
      : undefined;
  const target = keyOf(kind, value, own ? rulesOfRaw({ country: own.country }) : null);
  if (!target) return [];
  const rows = await q.selectFrom("lead").select(["id", "name", "raw"]).where("id", "!=", leadId).where(REFUSED_LEAD_SQL).execute();
  const out: { id: string; name: string }[] = [];
  for (const r of rows) {
    const raw = (typeof r.raw === "string" ? JSON.parse(r.raw) : r.raw) as QualifiedLead;
    if (contactKeysOf(raw, kind).has(target)) out.push({ id: r.id, name: r.name });
  }
  return out;
}

/**
 * The approval page's view of the PHONE gate (coordinator 12-04: „ne kérjünk Mehet-et olyanra, ami úgysem megy”): for each
 * asked lead, the reason the send would hold it on its own phone, or nothing — the same rules as sharedContactBlocks: a
 * refused lodging on the number holds the whole group; INTERMEDIARY_MIN or more lodgings → an agency's number; a smaller
 * group → one member (pickTwinKeeper over the page's offer), the rest twins. A same_owner / duplicate ruling releases
 * the pair. One read of the stock instead of a whole-table scan per lead.
 */
export async function phoneHoldsFor(
  leads: readonly { readonly leadId: string; readonly name?: string | null }[],
  opts: TwinHoldOpts = {},
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const askedIds = leads.filter((l) => !isTestLeadName(l.name ?? "")).map((l) => l.leadId);
  if (!askedIds.length) return out;
  const stock = await db
    .selectFrom("lead")
    .select([
      "id",
      "name",
      sql<string | null>`raw->>'city'`.as("city"),
      sql<QualifiedLead>`jsonb_build_object('phone', raw->'phone', 'contacts', raw->'contacts', 'country', raw->'country')`.as("raw"),
      sql<boolean>`lifecycle_status not in (${sql.join([...INACTIVE])})`.as("active"),
      sql<boolean>`${REFUSED_LEAD_SQL}`.as("refused"),
    ])
    // The asked leads themselves whatever their lifecycle (a held row of a since-disqualified lead must get an answer here
    // too — 12-04: without it every such row fell back to a whole-table scan and the maintenance unit timed out).
    .where((eb) => eb.or([eb("lifecycle_status", "not in", [...INACTIVE]), REFUSED_LEAD_SQL, eb("id", "in", askedIds)]))
    .where(sql<boolean>`(raw->>'phone' is not null or jsonb_typeof(raw->'contacts') = 'array')`)
    .execute();
  const byKey = new Map<string, { id: string; name: string; city: string | null; active: boolean; refused: boolean }[]>();
  const ownKey = new Map<string, string>();
  const asked = new Set(askedIds);
  for (const r of stock) {
    const raw = (typeof r.raw === "string" ? JSON.parse(r.raw) : r.raw) as QualifiedLead;
    for (const k of contactKeysOf(raw, "phone")) {
      (byKey.get(k) ?? byKey.set(k, []).get(k)!).push({ id: r.id, name: r.name, city: r.city, active: r.active === true, refused: r.refused === true });
    }
    // The send reads the lead's OWN phone (autoDispatch.sharedPhoneHold) — the page asks the same number.
    if (asked.has(r.id) && typeof raw.phone === "string" && raw.phone.trim()) {
      const k = keyOf("phone", raw.phone, rulesOfRaw(raw));
      if (k) ownKey.set(r.id, k);
    }
  }
  const groups = [...ownKey.entries()].filter(([, k]) => (byKey.get(k)?.length ?? 0) > 1);
  if (!groups.length) return out;
  const memberIds = [...new Set(groups.flatMap(([, k]) => byKey.get(k)!.map((m) => m.id)))];
  const links = await db
    .selectFrom("lead_link")
    .select(["lead_a", "lead_b"])
    .select("verdict")
    .where("verdict", "in", ["same_owner", "duplicate", "unrelated"])
    .where((eb) => eb.or([eb("lead_a", "in", memberIds), eb("lead_b", "in", memberIds)]))
    .execute();
  const released = new Set(links.filter((l) => l.verdict !== "unrelated").map((l) => `${l.lead_a}|${l.lead_b}`));
  const ruledApart = new Set(links.filter((l) => l.verdict === "unrelated").map((l) => `${l.lead_a}|${l.lead_b}`));
  const isApart = (a: string, b: string) => ruledApart.has(`${a}|${b}`) || ruledApart.has(`${b}|${a}`);
  const isReleased = (a: string, b: string) => released.has(`${a}|${b}`) || released.has(`${b}|${a}`);
  const states = await twinStates(memberIds);
  for (const [id, k] of groups) {
    const members = byKey.get(k)!.filter((m) => m.id !== id && !isReleased(id, m.id));
    const refused = members.find((m) => m.refused);
    if (refused) {
      out.set(id, `TARTVA: ezen a telefonszámon egy elutasító szállás is szerepel (${refused.name}) — a közös elérhetőségre senki nem kap levelet.`);
      continue;
    }
    const others = members.filter((m) => m.active);
    if (!others.length) continue;
    if (others.length + 1 >= INTERMEDIARY_MIN) {
      out.set(id, `ez a telefonszám további ${others.length} szálláson is szerepel — közvetítő vagy iroda száma`);
      continue;
    }
    if (others.some((o) => isApart(id, o.id) || isTestLeadName(o.name))) {
      out.set(id, "ez a telefonszám egy másik szálláshoz is tartozik (független tulaj vagy teszt-szám) — egyikük sem kap levelet");
      continue;
    }
    const group = new Map([id, ...others.map((o) => o.id)].map((m) => [m, states.get(m) ?? { going: false, order: `9999|${m}` }]));
    // The page picks among what it offers; the re-judging of held rows (wholeGroup) picks as the send does — over the
    // whole group — so a row it releases is one the send lets through.
    const onPage = opts.certain ? [id] : opts.wholeGroup ? undefined : [...group.keys()].filter((m) => asked.has(m));
    const keeper = pickTwinKeeper(group, onPage);
    if (keeper !== id) {
      const kk = others.find((o) => o.id === keeper);
      out.set(id, `TARTVA iker: ez a telefonszám egy gazda több szállásáé — egy megkeresés megy, azt ${kk ? (kk.city ? `${kk.name} (${kk.city})` : kk.name) : "egy másik szállás"} kapja.`);
    }
  }
  return out;
}

/**
 * ONE OWNER, ONE OUTREACH (-bb + coordinator, 2026-10-27): a lead whose e-mail or phone (the same
 * keys as above) also belongs to ANOTHER lead that already got an outreach — a prospect with
 * sent_at or any *_sent_at — is held, whatever the Duplikátumok ruling says (same_owner releases the
 * shared contact for a FIRST outreach, never for a second one). Measured live 2026-10-27: Lakeside
 * 79202242, Balaton Wellness, Gála, Zöldike were queued on a phone/e-mail pair whose other lead
 * had been mailed in an older campaign, outside the dispatch table.
 * Returns the operator-facing reason, or null.
 */
export async function twinAlreadyContacted(
  leadId: string,
  raw: QualifiedLead,
  /** The query executor — a guard passes its rolled-back transaction. */
  q: Pick<typeof db, "selectFrom"> = db,
  /** The contacted leads, loaded once by a caller that measures many leads (contactedLeads()); default: read here. */
  preloaded?: ContactedLead[],
): Promise<string | null> {
  // The lodging's own address from our request form (kind `requested`): an earlier outreach to another lead on it was a
  // wrong match, not this lodging's outreach (owner 2026-12-07; „nem az enyém” ≠ rejection: the right lodging gets its own).
  const ev = (raw as { contactEvidence?: { kind?: unknown; email?: unknown } }).contactEvidence;
  if (ev?.kind === "requested" && typeof ev.email === "string" && ev.email.trim().toLowerCase() === String(raw.email ?? "").trim().toLowerCase()) return null;
  const mine = new Set([...[...contactKeysOf(raw, "email")].map((k) => `e:${k}`), ...[...contactKeysOf(raw, "phone")].map((k) => `p:${k}`)]);
  if (!mine.size) return null;
  const sent = (preloaded ?? (await contactedLeads(q))).filter((s) => s.id !== leadId);
  // ADR-0498: the owner's own test leads all carry HIS address — one earlier "[TESZT]" walk must not hold
  // the next one (the same exemption as ownerTestPhone.ts). A REAL lead on the same contact still holds it.
  const self = await q.selectFrom("lead").select("name").where("id", "=", leadId).executeTakeFirst();
  const selfIsTest = isTestLeadName(self?.name);
  const selfName = selfIsTest ? "" : twinName(self?.name);
  const selfTown = foldTown(raw.city);
  const selfSite = selfIsTest ? null : siteTwinKey(raw.website);
  const selfNameTown = selfIsTest ? null : nameTownTwinKey(self?.name, raw.city, countryOf(raw));
  for (const s of sent) {
    if (selfIsTest && isTestLeadName(s.name)) continue;
    const other = (typeof s.raw === "string" ? JSON.parse(s.raw) : s.raw) as QualifiedLead & { emailCuratedAt?: string | null };
    const sentTo = s.email ? keyOf("email", s.email) : null;
    const theirs = [
      ...[...contactKeysOf(other, "email")].map((k) => `e:${k}`),
      ...[...contactKeysOf(other, "phone")].map((k) => `p:${k}`),
      ...(sentTo && !curatedAwayFrom(other, sentTo, s.createdAt) ? [`e:${sentTo}`] : []),
    ];
    if (theirs.some((k) => mine.has(k))) return `TARTVA iker: a közös kontaktra már ment megkeresés (${s.name})`;
    // Owner 12-09 (one lodging on two Maps pins, no shared contact needed): the same own-site domain is the same lodging.
    if (!isTestLeadName(s.name) && selfSite && selfSite === siteTwinKey(other.website))
      return `TARTVA iker: ugyanerre a honlapra (${selfSite}) már ment megkeresés (${s.name})`;
    // …and so is its name in its town (a name of trade words only names no lodging — nameTownTwinKey).
    if (!s.customer && !isTestLeadName(s.name) && selfNameTown && selfNameTown === nameTownTwinKey(s.name, other.city, countryOf(other)))
      return `TARTVA iker: ugyanez a szállás (név a településen) már kapott megkeresést (${s.name})`;
    // A trial / customer lead's twin without a shared contact (another portal's copy of the same lodging): the same
    // name in the same town. The owner's test clones carry a real lead's name, so they never count here.
    if (s.customer && !isTestLeadName(s.name) && selfName && selfName === twinName(s.name) && selfTown && selfTown === foldTown(other.city))
      return `TARTVA iker: ugyanez a szállás már próbázó / előfizető (${s.name})`;
  }
  return null;
}

/**
 * THE SAME LODGING ON TWO LEADS, without a shared contact (owner 12-09: „ezt már egyszer tuti jóváhagytam” — Fülöp
 * Vendégház, Bogács, on two Maps pins): its own website's domain, or its name in its town. The contact twins (a shared
 * e-mail / phone) are emailHoldsFor / phoneHoldsFor; this is the rest of the one-lodging-one-row rule.
 */
/** The lodging's OWN website as a twin key — scraper/dedupe.siteTwinKey (discovery dedups on the same key). */
export { siteTwinKey };

/**
 * The lodging's name in its town as a twin key, or null: the folded name (room / offer suffix dropped) + the folded town.
 * A name made only of trade words („Apartman”, „Vendégház”) names no particular lodging — two of them in one town are
 * two houses, so no key.
 */
export function nameTownTwinKey(name: string | null | undefined, city: string | null | undefined, country?: string | null): string | null {
  const n = twinName(name);
  const t = foldTown(city);
  if (!n || !t) return null;
  const generic = foldedGenericWords(country ?? null);
  const brand = n.split(" ").filter((w) => w.length > 1 && !generic.has(w) && w !== t && !/^\d+$/.test(w));
  return brand.length ? `${n}|${t}` : null;
}

const foldedGeneric = new Map<string, ReadonlySet<string>>();
/** The country's trade words, folded the way twinName folds a name (accents off, lower case). */
function foldedGenericWords(country: string | null): ReadonlySet<string> {
  const k = country ?? "*";
  let set = foldedGeneric.get(k);
  if (!set) {
    set = new Set([...genericNameWords(country)].flatMap((w) => foldTown(w).split(" ")).filter(Boolean));
    foldedGeneric.set(k, set);
  }
  return set;
}

/**
 * The approval page's (and the held rows') view of the same-lodging rule: for each asked lead, the reason it is held as
 * the twin of another active lead with the same own-site domain or the same name in the same town, or nothing. Of a
 * group exactly one member stays — the one already going, else the one the owner ruled on (Mehet / Nem / Hibás), else
 * the first of the page's offer (pickTwinKeeper); `wholeGroup` picks over the whole group as the send does. A pair a
 * human ruled `unrelated` on the Duplikátumok page is two lodgings; a group of INTERMEDIARY_MIN or more on one domain
 * is an agency's / chain's site, not one lodging's — neither holds here.
 */
export async function lodgingTwinHoldsFor(
  leads: readonly {
    readonly leadId: string;
    readonly name?: string | null;
    readonly city?: string | null;
    readonly website?: string | null;
    readonly country?: string | null;
  }[],
  opts: TwinHoldOpts = {},
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const asked = leads.filter((l) => !isTestLeadName(l.name ?? ""));
  if (!asked.length) return out;
  const keysOf = (l: { name?: string | null; city?: string | null; website?: string | null; country?: string | null }): string[] => {
    const site = siteTwinKey(l.website);
    const nt = nameTownTwinKey(l.name, l.city, l.country);
    return [...(site ? [`s:${site}`] : []), ...(nt ? [`n:${nt}`] : [])];
  };
  const askedKeys = new Map(asked.map((l) => [l.leadId, keysOf(l)]));
  const hosts = [...new Set([...askedKeys.values()].flat().filter((k) => k.startsWith("s:")).map((k) => k.slice(2).split("/")[0]!))];
  const towns = [...new Set(asked.map((l) => String(l.city ?? "").trim().toLowerCase()).filter(Boolean))];
  if (!hosts.length && !towns.length) return out;
  // One read: the active leads whose website names one of the asked hosts, or whose town is one of the asked towns.
  const hostSql = sql<string>`lower(regexp_replace(regexp_replace(coalesce(raw->>'website', ''), '^([a-zA-Z]+://)?(www\\.)?', ''), '[/:?#].*$', ''))`;
  const stock = await db
    .selectFrom("lead")
    .select(["id", "name", sql<string | null>`raw->>'city'`.as("city"), sql<string | null>`raw->>'website'`.as("website"), sql<string | null>`raw->>'country'`.as("country")])
    .where("lifecycle_status", "not in", [...INACTIVE])
    .where((eb) =>
      eb.or([
        ...(hosts.length ? [sql<boolean>`${hostSql} in (${sql.join(hosts)})`] : []),
        ...(towns.length ? [sql<boolean>`lower(btrim(raw->>'city')) in (${sql.join(towns)})`] : []),
      ]),
    )
    .execute();
  const byKey = new Map<string, { id: string; name: string; city: string | null }[]>();
  for (const r of stock) {
    if (isTestLeadName(r.name)) continue;
    for (const k of keysOf(r)) (byKey.get(k) ?? byKey.set(k, []).get(k)!).push({ id: r.id, name: r.name, city: r.city });
  }
  const groups = new Map<string, Map<string, { id: string; name: string; city: string | null }>>(); // asked lead → its twins
  for (const [id, keys] of askedKeys) {
    for (const k of keys) {
      const members = byKey.get(k) ?? [];
      if (members.length < 2 || (k.startsWith("s:") && members.length >= INTERMEDIARY_MIN)) continue;
      for (const m of members) if (m.id !== id) (groups.get(id) ?? groups.set(id, new Map()).get(id)!).set(m.id, m);
    }
  }
  if (!groups.size) return out;
  const memberIds = [...new Set([...groups].flatMap(([id, g]) => [id, ...g.keys()]))];
  const apart = await db
    .selectFrom("lead_link")
    .select(["lead_a", "lead_b"])
    .where("verdict", "=", "unrelated")
    .where((eb) => eb.or([eb("lead_a", "in", memberIds), eb("lead_b", "in", memberIds)]))
    .execute();
  const ruledApart = new Set(apart.flatMap((l) => [`${l.lead_a}|${l.lead_b}`, `${l.lead_b}|${l.lead_a}`]));
  const states = await twinStates(memberIds);
  const askedIds = new Set(askedKeys.keys());
  for (const [id, twins] of groups) {
    const others = [...twins.values()].filter((m) => !ruledApart.has(`${id}|${m.id}`));
    if (!others.length) continue;
    const group = new Map([id, ...others.map((o) => o.id)].map((m) => [m, states.get(m) ?? { going: false, order: `9999|${m}` }]));
    const onPage = opts.certain ? [id] : opts.wholeGroup ? undefined : [...group.keys()].filter((m) => askedIds.has(m));
    const keeper = pickTwinKeeper(group, onPage);
    if (keeper === id) continue;
    const k = others.find((o) => o.id === keeper);
    out.set(id, `TARTVA iker: ugyanez a szállás egy másik leaden is szerepel (azonos honlap vagy név a településen) — egy sor megy, azt ${k ? (k.city ? `${k.name} (${k.city})` : k.name) : "egy másik lead"} kapja.`);
  }
  return out;
}

/** A lodging name for the customer-twin test: folded, the room/offer suffix („ - Deluxe Room”, „(…)”) dropped. */
function twinName(name: string | null | undefined): string {
  return foldTown(String(name ?? "").replace(/\s+[-–(].*$/, ""));
}
function foldTown(v: string | null | undefined): string {
  return String(v ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** A lead that already got an outreach, with only its contact fields (twinAlreadyContacted). */
export type ContactedLead = { id: string; name: string; raw: unknown; email: string | null; createdAt: unknown; customer?: boolean };

/** Every lead that already got an outreach (a prospect with any send stamp) — one read for many twin measures. */
export async function contactedLeads(q: Pick<typeof db, "selectFrom"> = db): Promise<ContactedLead[]> {
  // TRIALS AND CUSTOMERS count too, with the contact they gave at sign-up (free_trial), even without a cold send of
  // ours (a lodging that came by itself) — their twin must not get a cold mock (Production coordinator 2026-12-08).
  const customers = (await q
    .selectFrom("lead")
    .leftJoin("free_trial", "free_trial.lead_id", "lead.id")
    .select([
      "lead.id as id",
      "lead.name as name",
      sql<QualifiedLead>`jsonb_build_object('email', lead.raw->'email', 'otherEmails', lead.raw->'otherEmails', 'phone', lead.raw->'phone', 'contacts', lead.raw->'contacts', 'city', lead.raw->'city', 'website', lead.raw->'website')`.as("raw"),
      "free_trial.contact_email as trialEmail",
      "free_trial.contact_phone as trialPhone",
      "lead.created_at as createdAt",
    ])
    .where((eb) =>
      eb.or([
        eb("lead.lifecycle_status", "in", CUSTOMER_STATUSES),
        eb("free_trial.id", "is not", null),
        eb.exists(eb.selectFrom("tenant").select("tenant.id").whereRef("tenant.lead_id", "=", "lead.id")),
      ]),
    )
    .execute()) as { id: string; name: string; raw: unknown; trialEmail: string | null; trialPhone: string | null; createdAt: unknown }[];
  const customerRows: ContactedLead[] = customers.map((c) => {
    const raw = (typeof c.raw === "string" ? JSON.parse(c.raw) : c.raw) as QualifiedLead;
    const given = [
      ...(c.trialEmail ? [{ kind: "email" as const, value: c.trialEmail, source: "free_trial", accepted: true }] : []),
      ...(c.trialPhone ? [{ kind: "phone" as const, value: c.trialPhone, source: "free_trial", accepted: true }] : []),
    ];
    return { id: c.id, name: c.name, raw: { ...raw, contacts: [...(raw.contacts ?? []), ...given] }, email: null, createdAt: c.createdAt, customer: true };
  });
  // a sent outreach first: it is the reason the hold names when both apply
  return [...((await q
    .selectFrom("prospect")
    .innerJoin("lead", "lead.id", "prospect.lead_id")
    // Only the contact fields of raw: the whole raw (portal profiles, photos) of every contacted
    // lead would be tens of MB per claim (prod ran out of memory on 2026-10-27).
    .select([
      "lead.id as id",
      "lead.name as name",
      sql<QualifiedLead>`jsonb_build_object('email', lead.raw->'email', 'otherEmails', lead.raw->'otherEmails', 'phone', lead.raw->'phone', 'contacts', lead.raw->'contacts', 'emailCuratedAt', lead.raw->'emailCuratedAt', 'website', lead.raw->'website', 'city', lead.raw->'city', 'country', lead.raw->'country')`.as("raw"),
      "prospect.contact_email as email",
      "prospect.created_at as createdAt",
    ])
    .where((eb) =>
      eb.or([
        eb("prospect.sent_at", "is not", null),
        eb("prospect.email_sent_at", "is not", null),
        eb("prospect.mms_sent_at", "is not", null),
        eb("prospect.sms_sent_at", "is not", null),
      ]),
    )
    .execute()) as ContactedLead[]), ...customerRows];
}

/** A lead in one of these lifecycle states is a trial / customer (lead_lifecycle_status_check). */
const CUSTOMER_STATUSES = ["conversion", "subscription", "activation", "modification"] as const;
