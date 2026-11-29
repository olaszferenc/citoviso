// ONE-TIME CLEAN-UP of the mailboxes that are not the lodging's (owner 2026-11-29: „Mehet élesre,
// töröljük ki. Neo kereshet újat.”).
//
// The rule (src/scraper/foreignMailbox.ts) keeps every NEW such address out — the curator's save
// refuses it, the send gate holds it. The ~200 already stored stay on their leads, and a filled
// e-mail field is one the contact search does not touch („kitöltött mezőt nem írok felül”), so the
// lead never gets its real address. This takes them off — the SAME rule, nothing per lead:
//   · every active lead's raw.email + raw.otherEmails is judged by foreignMailboxReason;
//   · a foreign address is removed; when the primary goes, the next own address becomes primary;
//   · contactChannel is re-derived only where no address is left (email → none, others kept);
//   · test leads ([TESZT]) and reserved test domains are left alone (the rule skips those already);
//   · the shared-address case is NOT touched: an address on two leads may be one owner's
//     (Duplikátumok decides), the send gate holds it meanwhile.
// Every changed lead's previous e-mail fields are written to a backup file first, and a
// lead_activity row (data.edit, system) marks the change on the lead's page.
//
// Dry-run by default (lists what it would change); --go performs it and re-reads to verify.
//   npx tsx scripts/foreign-mailbox-purge.mts                (száraz)
//   npx tsx scripts/foreign-mailbox-purge.mts --go           (élesen, tulaj-engedéllyel)
// Backup: $CIT_BACKUP_DIR (default /opt/citoviso/backups when it exists, else _planning/backups)
//         /foreign-mailbox-purge-<ts>/leads.json

import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "kysely";
import { db } from "../src/db/client.js";
import { logLeadActivity, SYSTEM_ACTOR } from "../src/console/leadActivity.js";
import { foreignMailboxReason } from "../src/scraper/foreignMailbox.js";
import { isTestLeadName } from "../src/outreach/ownerTestPhone.js";

const GO = process.argv.includes("--go");
const BASE = process.env.CIT_BACKUP_DIR ?? (existsSync("/opt/citoviso/backups") ? "/opt/citoviso/backups" : "_planning/backups");

interface MailRaw {
  email?: string | null;
  otherEmails?: string[] | null;
  contactChannel?: string | null;
}

const rows = await sql<{ id: string; name: string; mail: MailRaw }>`
  select id, name,
         jsonb_build_object('email', raw->'email', 'otherEmails', raw->'otherEmails', 'contactChannel', raw->'contactChannel') as mail
    from lead
   where lifecycle_status not in ('terminated', 'disqualified')
     and (coalesce(btrim(raw->>'email'), '') <> '' or jsonb_typeof(raw->'otherEmails') = 'array')`.execute(db);

interface Change {
  readonly id: string;
  readonly name: string;
  readonly before: MailRaw;
  readonly removed: { addr: string; why: string }[];
  readonly email: string | null;
  readonly otherEmails: string[];
}

const changes: Change[] = [];
for (const r of rows.rows) {
  if (isTestLeadName(r.name)) continue;
  const all = [r.mail.email ?? "", ...(Array.isArray(r.mail.otherEmails) ? r.mail.otherEmails : [])]
    .map((e) => String(e ?? "").trim())
    .filter(Boolean);
  const removed: { addr: string; why: string }[] = [];
  const kept: string[] = [];
  for (const a of all) {
    const why = foreignMailboxReason(a);
    if (why) removed.push({ addr: a, why });
    else kept.push(a);
  }
  if (!removed.length) continue;
  changes.push({ id: r.id, name: r.name, before: r.mail, removed, email: kept[0] ?? null, otherEmails: kept.slice(1) });
}

const byAddr = new Map<string, number>();
for (const c of changes) for (const r of c.removed) byAddr.set(r.addr.toLowerCase(), (byAddr.get(r.addr.toLowerCase()) ?? 0) + 1);
console.log(`[foreign-mailbox-purge] ${GO ? "ÉLES" : "száraz"} — ${changes.length} lead, ${[...byAddr.values()].reduce((a, b) => a + b, 0)} cím`);
for (const [a, n] of [...byAddr].sort((x, y) => y[1] - x[1])) console.log(`  ${n}× ${a}`);
const leftEmpty = changes.filter((c) => !c.email).length;
console.log(`  utána cím nélkül marad: ${leftEmpty} · saját címe marad: ${changes.length - leftEmpty}`);

if (!GO) {
  await db.destroy();
  process.exit(0);
}

const dir = path.join(BASE, `foreign-mailbox-purge-${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}`);
await mkdir(dir, { recursive: true });
await writeFile(path.join(dir, "leads.json"), JSON.stringify(changes, null, 1));
console.log(`  mentés: ${path.join(dir, "leads.json")}`);

for (const c of changes) {
  await db
    .updateTable("lead")
    .set({
      raw: sql`(raw - 'email' - 'otherEmails')
        || ${c.email ? sql`jsonb_build_object('email', ${c.email}::text)` : sql`'{}'::jsonb`}
        || ${c.otherEmails.length ? sql`jsonb_build_object('otherEmails', ${JSON.stringify(c.otherEmails)}::jsonb)` : sql`'{}'::jsonb`}
        || ${!c.email && c.before.contactChannel === "email" ? sql`jsonb_build_object('contactChannel', 'none')` : sql`'{}'::jsonb`}`,
    } as never)
    .where("id", "=", c.id)
    .execute();
  await logLeadActivity({ leadId: c.id, tab: "ls-data", action: "data.edit", actor: SYSTEM_ACTOR });
}

// Verify: re-read, no foreign address left on the changed leads.
const after = await sql<{ id: string; email: string | null; other: string[] | null }>`
  select id, raw->>'email' as email,
         case when jsonb_typeof(raw->'otherEmails') = 'array' then array(select jsonb_array_elements_text(raw->'otherEmails')) end as other
    from lead where id in (${sql.join(changes.map((c) => c.id))})`.execute(db);
const still = after.rows.filter((r) => [r.email ?? "", ...(r.other ?? [])].some((a) => a && foreignMailboxReason(a)));
console.log(still.length ? `⛔ ${still.length} leaden maradt idegen cím` : `✅ ellenőrizve: ${after.rows.length} leadről lekerült, idegen cím nem maradt`);
await db.destroy();
process.exit(still.length ? 1 : 0);
