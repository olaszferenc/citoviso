// The machine repairs the addresses a label got glued to (coordinator 11-30: a cold letter went to
// „e-mailaranyoroszlanpanzio@invitel.hu”). The extractors cut the label since then
// (leadEmails.ts stripEmailLabel); this step fixes what was stored before: the lead's addresses
// (raw.email, raw.otherEmails) and the recipient of every prospect not yet mailed. A prospect
// already MAILED to such an address never reached the lead: the same outreach goes again to the
// address without the label (outreach/bounceResend.ts — not a second contact, coordinator 11-30). SQL picks the
// candidates, the ONE TypeScript rule decides (the two patterns below must say the same thing).
import { sql } from "kysely";
import { db } from "../db/client.js";
import { stripEmailLabel } from "../email/leadEmails.js";
import { resendNotDelivered } from "../outreach/bounceResend.js";

/** Postgres twin of leadEmails.ts EMAIL_LABEL_PREFIX (case-insensitive `~*`). */
const LABEL_SQL = "^(e[-‐‑]?mail|e[-‐‑]?po[sš]ta|mailto)[:.[:space:]_-]*[a-z0-9]";
const LABEL_IN_LIST_SQL = '"(e[-‐‑]?mail|e[-‐‑]?po[sš]ta|mailto)[:.[:space:]_-]*[a-z0-9][^"]*@';

export interface LabelRepair {
  readonly leads: number;
  readonly prospects: number;
  /** Mailed to a labelled address → re-queued to the repaired one. */
  readonly resent: number;
}

export async function repairLabelledEmails(): Promise<LabelRepair> {
  const leads = await db
    .selectFrom("lead")
    .select(["id", "raw"])
    .where(sql<boolean>`(raw->>'email' ~* ${LABEL_SQL} or coalesce(raw->'otherEmails', '[]'::jsonb)::text ~* ${LABEL_IN_LIST_SQL})`)
    .execute();
  let fixedLeads = 0;
  for (const l of leads) {
    const raw = (l.raw ?? {}) as { email?: unknown; otherEmails?: unknown };
    const patch: Record<string, unknown> = {};
    if (typeof raw.email === "string") {
      const e = stripEmailLabel(raw.email);
      if (e !== raw.email.trim()) patch.email = e;
    }
    if (Array.isArray(raw.otherEmails)) {
      const before: unknown[] = raw.otherEmails;
      const others = before.map((o) => (typeof o === "string" ? stripEmailLabel(o) : o));
      if (others.some((o, i) => o !== before[i])) patch.otherEmails = others;
    }
    if (!Object.keys(patch).length) continue;
    await db
      .updateTable("lead")
      .set({ raw: sql`coalesce(raw, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb` })
      .where("id", "=", l.id)
      .execute();
    fixedLeads++;
  }
  const prospects = await db
    .selectFrom("prospect")
    .select(["id", "contact_email"])
    .where("email_sent_at", "is", null)
    .where(sql<boolean>`contact_email ~* ${LABEL_SQL}`)
    .execute();
  let fixedProspects = 0;
  for (const p of prospects) {
    const e = p.contact_email ? stripEmailLabel(p.contact_email) : null;
    if (!e || e === p.contact_email) continue;
    await db.updateTable("prospect").set({ contact_email: e }).where("id", "=", p.id).execute();
    fixedProspects++;
  }
  const mailed = await db
    .selectFrom("prospect")
    .select(["id", "contact_email"])
    .where("email_sent_at", "is not", null)
    .where(sql<boolean>`contact_email ~* ${LABEL_SQL}`)
    .execute();
  let resent = 0;
  for (const p of mailed) {
    if (p.contact_email && (await resendNotDelivered(p.id, p.contact_email, "címke a cím elején")) === "resent") resent++;
  }
  return { leads: fixedLeads, prospects: fixedProspects, resent };
}
