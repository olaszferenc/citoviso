// ONE OWNER, ONE OUTREACH (-bb + coordinator, 2026-10-27; Lakeside 79202242 ↔ Napsugár 6ad0d459).
//
// What this proves, on the real twinAlreadyContacted + the dispatch wiring:
//   ① a lead whose PHONE also belongs to another lead with a SENT prospect → held reason
//      „TARTVA iker: a közös kontaktra már ment megkeresés (<név>)”;
//   ② the same through a shared E-MAIL, and through the other prospect's contact_email;
//   ③ the other lead's prospect only CREATED (nothing sent) → no hold (a first outreach may go);
//   ④ a same_owner ruling does NOT release it (the check never reads lead_link);
//   ⑤ wiring: enqueue refuses, and the tick holds (held, not skipped) a twin;
//   ⑥ a mailed address a curator LATER took off the other lead (wrong recipient) → no hold, on
//      both gates; ⑦ a curator stamp older than the prospect does not release it;
//   ⑧ wiring: a phone shared with another lodging holds the whole dispatch, e-mail included;
//   ⑨ a trial / customer lead counts without a send, with its sign-up phone (free_trial); ⑩ a customer's name in the
//      same town holds a twin without a shared contact, another town does not.
//
// The dev DB is SHARED: ONE transaction, rolled back — the leads' contact edits and the prospect
// rows are never visible to anyone else.
//
// Run: npx tsx scripts/dispatch-twin-check.mts

import { readFileSync } from "node:fs";
import { sql } from "kysely";
import { randomBytes } from "node:crypto";
import { db } from "../src/db/client.js";
import { foreignHoldersOf, twinAlreadyContacted } from "../src/outreach/sharedContactGate.js";
import type { QualifiedLead } from "../src/scraper/types.js";

let failures = 0;
const check = (label: string, pass: boolean, detail?: unknown): void => {
  if (!pass) failures++;
  console.log(`  ${pass ? "✓" : "✗"} ${label}${pass || detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
};
class Rollback extends Error {}

console.log("egy gazda, egy megkeresés: a közös kontaktra már ment megkeresés → TARTVA");
try {
  await db.transaction().execute(async (trx) => {
    const leads = await trx
      .selectFrom("lead")
      .leftJoin("prospect", "prospect.lead_id", "lead.id")
      .where("prospect.id", "is", null)
      .select(["lead.id as id", "lead.name as name", "lead.raw as raw"])
      .limit(4)
      .execute();
    check("van 4 prospect nélküli lead a méréshez", leads.length === 4, leads.length);
    if (leads.length < 4) throw new Rollback();
    const [lakeside, napsugar, mailTwin, fresh] = leads as [typeof leads[number], typeof leads[number], typeof leads[number], typeof leads[number]];
    const setContact = (id: string, phone: string | null, email: string | null) =>
      trx
        .updateTable("lead")
        .set({
          raw: sql`(coalesce(raw, '{}'::jsonb) - 'phone' - 'email' - 'emails' - 'contacts') || ${JSON.stringify({ ...(phone ? { phone } : {}), ...(email ? { email } : {}) })}::jsonb`,
        })
        .where("id", "=", id)
        .execute();
    const tag = randomBytes(4).toString("hex");
    await setContact(lakeside.id, "+36 30 555 0" + "123", null);
    await setContact(napsugar.id, "06305550123", null);
    await setContact(mailTwin.id, null, `twin-${tag}@example.com`);
    await setContact(fresh.id, "+36 70 999 8877", `fresh-${tag}@example.com`);
    const prospect = (leadId: string, sent: boolean, email: string | null = null) =>
      trx
        .insertInto("prospect")
        .values({ lead_id: leadId, token: `twin${tag}${randomBytes(6).toString("hex")}`, contact_email: email, ...(sent ? { sent_at: new Date() } : {}) })
        .execute();
    await prospect(napsugar.id, true);
    const rawOf = async (id: string) => {
      const r = await trx.selectFrom("lead").select("raw").where("id", "=", id).executeTakeFirstOrThrow();
      return (typeof r.raw === "string" ? JSON.parse(r.raw) : r.raw) as QualifiedLead;
    };

    const r1 = await twinAlreadyContacted(lakeside.id, await rawOf(lakeside.id), trx);
    check("① közös TELEFON (+36 30 555 0123 ↔ 06305550123), a másikon SENT prospect → TARTVA iker", r1 === `TARTVA iker: a közös kontaktra már ment megkeresés (${napsugar.name})`, r1);

    // ② e-mail: the other lead's prospect was mailed to this address (prospect.contact_email).
    await prospect(fresh.id, false);
    await trx.updateTable("prospect").set({ email_sent_at: new Date(), contact_email: `twin-${tag}@example.com` }).where("lead_id", "=", fresh.id).execute();
    const r2 = await twinAlreadyContacted(mailTwin.id, await rawOf(mailTwin.id), trx);
    check("② közös E-MAIL (a másik prospect contact_email-je, email_sent_at) → TARTVA iker", r2?.startsWith("TARTVA iker:") === true && r2.includes(fresh.name), r2);

    // ③ only created, nothing sent → a first outreach may go.
    await trx.updateTable("prospect").set({ sent_at: null }).where("lead_id", "=", napsugar.id).execute();
    const r3 = await twinAlreadyContacted(lakeside.id, await rawOf(lakeside.id), trx);
    check("③ a másik prospect csak létrehozva (semmi nem ment ki) → nincs tartás", r3 === null, r3);

    // ⑨ TRIAL / CUSTOMER (Production coordinator 2026-12-08): a lead in a customer state counts without any cold send of
    // ours, and so does the phone it gave at sign-up (free_trial) when the lead itself carries none.
    await trx.updateTable("lead").set({ lifecycle_status: "conversion" }).where("id", "=", napsugar.id).execute();
    const r9 = await twinAlreadyContacted(lakeside.id, await rawOf(lakeside.id), trx);
    check("⑨ a közös telefon gazdája próbázó / vevő (kiküldés nélkül) → TARTVA iker", r9?.startsWith("TARTVA iker:") === true && r9.includes(napsugar.name), r9);
    await setContact(napsugar.id, null, null);
    await trx.insertInto("free_trial").values({
      lead_id: napsugar.id, contact_name: "Ikerpróba", contact_email: `trial-${tag}@example.com`, contact_phone: "06305550123",
      terms_accepted_at: new Date(), terms_text: "teszt", photo_rights_declared_at: new Date(), photo_rights_text: "teszt",
      trial_until: new Date(Date.now() + 14 * 86_400_000),
    }).execute();
    await trx.updateTable("lead").set({ lifecycle_status: "qualified" }).where("id", "=", napsugar.id).execute();
    const r9b = await twinAlreadyContacted(lakeside.id, await rawOf(lakeside.id), trx);
    check("⑨b a próba regisztrációján megadott telefon (free_trial) is számít → TARTVA iker", r9b?.startsWith("TARTVA iker:") === true, r9b);
    await trx.deleteFrom("free_trial").where("lead_id", "=", napsugar.id).execute();

    // ⑩ the same lodging without a shared contact: a customer's name in the same town → held; another town → not.
    await trx.updateTable("lead").set({ lifecycle_status: "conversion", name: `Ikerpróba ${tag} Vendégház`, raw: sql`raw || ${JSON.stringify({ city: "Tihany" })}::jsonb` }).where("id", "=", napsugar.id).execute();
    await setContact(lakeside.id, null, `other-${tag}@example.com`);
    await trx.updateTable("lead").set({ name: `Ikerpróba ${tag} Vendégház - Deluxe Room`, raw: sql`raw || ${JSON.stringify({ city: "Tihany" })}::jsonb` }).where("id", "=", lakeside.id).execute();
    const r10 = await twinAlreadyContacted(lakeside.id, await rawOf(lakeside.id), trx);
    check("⑩ vevő nevével azonos szállás ugyanabban a településben (közös kontakt nélkül) → TARTVA iker", r10 === `TARTVA iker: ugyanez a szállás már próbázó / előfizető (Ikerpróba ${tag} Vendégház)`, r10);
    await trx.updateTable("lead").set({ raw: sql`raw || ${JSON.stringify({ city: "Siófok" })}::jsonb` }).where("id", "=", lakeside.id).execute();
    const r10b = await twinAlreadyContacted(lakeside.id, await rawOf(lakeside.id), trx);
    check("⑩b azonos név, MÁS település → nincs tartás", r10b === null, r10b);
    await trx.updateTable("lead").set({ lifecycle_status: "qualified" }).where("id", "=", napsugar.id).execute();

    // ⑥ wrong recipient, ruled (owner 2026-11-09, Benó ↔ BeNo): the mailed address was taken off
    // the other lead by a curator AFTER the prospect was made → that mail went to the wrong
    // business, the address's real owner may get their first outreach.
    const h5 = await foreignHoldersOf(mailTwin.id, "email", `twin-${tag}@example.com`, trx);
    check("⑥a kontroll: ítélet előtt a régi prospect címe IDEGEN birtokos (a kapu tud pirosra menni)", h5.some((h) => h.id === fresh.id), h5);
    const later = new Date(Date.now() + 60_000).toISOString();
    await trx.updateTable("lead").set({ raw: sql`(raw - 'email' - 'phone') || ${JSON.stringify({ emailCuratedAt: later })}::jsonb` }).where("id", "=", fresh.id).execute();
    const r6 = await twinAlreadyContacted(mailTwin.id, await rawOf(mailTwin.id), trx);
    check("⑥ a kurátor a kiküldés UTÁN levette a címet a másik leadről → nincs tartás (rossz címzett volt)", r6 === null, r6);
    const h6 = await foreignHoldersOf(mailTwin.id, "email", `twin-${tag}@example.com`, trx);
    check("⑥b ugyanez a közös-kontakt kapun: a régi prospect címe nem idegen birtokos", h6.every((h) => h.id !== fresh.id), h6);

    // ⑦ the curator stamp is OLDER than the prospect (no later ruling) → still a twin.
    const earlier = new Date(Date.now() - 86_400_000).toISOString();
    await trx.updateTable("lead").set({ raw: sql`raw || ${JSON.stringify({ emailCuratedAt: earlier })}::jsonb` }).where("id", "=", fresh.id).execute();
    const r7 = await twinAlreadyContacted(mailTwin.id, await rawOf(mailTwin.id), trx);
    check("⑦ kurátori levétel a prospect ELŐTT (nincs későbbi ítélet) → marad a TARTVA iker", r7?.startsWith("TARTVA iker:") === true, r7);
    throw new Rollback();
  });
} catch (e) {
  if (!(e instanceof Rollback)) throw e;
}

const gate = readFileSync(new URL("../src/outreach/sharedContactGate.ts", import.meta.url), "utf8");
const twinFn = gate.slice(gate.indexOf("export async function twinAlreadyContacted"));
check("④ a same_owner ítélet nem oldja fel (a twinAlreadyContacted nem olvas lead_link-et)", !/lead_link|same_owner/.test(twinFn.slice(0, twinFn.indexOf("\n}\n"))));
const disp = readFileSync(new URL("../src/outreach/autoDispatch.ts", import.meta.url), "utf8");
check("⑤ bekötés: az alreadyContacted hívja, a tick held-re teszi (nem skipped), a sorba tétel elutasítja",
  /await twinAlreadyContacted\(leadId, raw\)/.test(disp) &&
    /status: contacted\.twin \? "held" : "skipped"/.test(disp) &&
    /if \(contacted\) return \{ ok: false, reason: contacted\.reason \}/.test(disp));
check("⑧ bekötés: telefon-ütközésnél az e-mail sem megy (a sharedPhoneHold a prepareDispatchProspect ELŐTT fut)",
  /const phoneHold = await sharedPhoneHold\(leadId\);\s*if \(phoneHold\) return \{ status: "held"/.test(disp) &&
    disp.indexOf("await sharedPhoneHold(leadId)") < disp.indexOf("await prepareDispatchProspect("));

await db.destroy();
if (failures) {
  console.error(`\n⛔ dispatch-twin-check: ${failures} bukás — egy gazda második megkeresést kaphatna.`);
  process.exit(1);
}
console.log("\n✅ dispatch-twin-check: a közös telefonra / e-mailre már kiment megkeresés után a sor TARTVA, a same_owner sem engedi.");
