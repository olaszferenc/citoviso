// GUARD: a mailbox that is not the lodging's never reaches the owner's approval page, the
// curator's save or a send (owner 2026-11-29: „szemre láthatóan nem jó e-mail cím van egy
// kiküldendő mockhoz beállítva” — Négyfenyő panzió, Kaposvár ← info@bedsandhotels.com).
// Run: npx tsx scripts/foreign-mailbox-check.mts
//
// What it asserts:
//   1. every MEASURED foreign address (real prod values, 2026-11-29) is named foreign by
//      foreignMailboxReason — portal domains (bedsandhotels.com on 13 curator-typed leads,
//      vio.com 36, hometogo.de 29, szallas.hu, bluepillow.com …) and role desks (complaint@,
//      abuse@, dpo-…@) and placeholders (pelda@, contact@mysite.com);
//   2. negative controls stay the lodging's: own domains that only CONTAIN a catalogue word
//      (kuckoszallashely.hu — the bare-word entry "szallashely" must not reach e-mail), freemail,
//      a chain's own reservations desk (a town hall's office mailbox — onkormanyzat@fuzer.hu, the
//      control until 2026-12-02 — is refused since then: public-body-mailbox-check.mts);
//   3. the curator's save refuses a foreign address with a reason (checkLeadContact), and keeps
//      accepting an own one;
//   4. a "website" on the portal's own subdomain no longer corroborates the portal's mailbox
//      (pelsowellnesshotel.bedsandhotels.com made info@bedsandhotels.com "match the site");
//   5. WIRING: the send gate (sharedContactBlocks) and the approval page (listPendingApprovals via
//      emailHoldsFor) read the rule — a rule nobody calls is no rule.
//
// Mutation-verified (2026-11-29), each RED, restored → GREEN:
//   · isPortalMailDomain also matching bare-word entries → kuckoszallashely.hu control red;
//   · ROLE_EMAIL_RE dropped → complaint@/abuse@/dpo- fixtures red;
//   · the emailHoldsFor filter removed from approvalQueue.ts → wiring red;
//   · the portal check removed from isCorroboratedEmail → corroboration red;
//   · decideSharedEmailHolds holding every twin (the first version's bug) → twin case red.

import { readFileSync } from "node:fs";
import { foreignMailboxReason } from "../src/scraper/foreignMailbox.js";
import { checkLeadContact } from "../src/console/leadContactRules.js";
import { isCorroboratedEmail } from "../src/scraper/enrichWebSearch.js";
import { decideSharedEmailHolds, pickTwinKeeper, type TwinState } from "../src/outreach/sharedContactGate.js";

const ROOT = new URL("..", import.meta.url).pathname;
const fails: string[] = [];

// Real addresses found on prod leads (read-only measurement, 2026-11-29).
const FOREIGN: readonly string[] = [
  "info@bedsandhotels.com",
  "partners@vio.com",
  "info@hometogo.de",
  "info@hometogo.de\\",
  "info@hometogo.com",
  "info@freecancellations.com",
  "info@bluepillow.com",
  "info@smjestaj.com.hr",
  "info@szallas.hu",
  "complaint@holiday-link.com",
  "abuse@domainradar.hu",
  "dpo-google@google.com",
  "pelda@email.hu",
  "contact@mysite.com",
  "badacsonytomaj@tourinform.hu",
  "noreply@citoviso-mintaszallas.hu",
];
const OWN: readonly string[] = [
  "info@kuckoszallashely.hu",
  "info@kehidaszallashely.hu",
  "negyfenyopanzio@gmail.com",
  "reservations@bluesunhotels.com",
  "info@hotelszarvaskut.hu",
  "tomasek.p@seznam.cz",
  "kuci01@axelero.hu",
];

for (const e of FOREIGN) if (!foreignMailboxReason(e)) fails.push(`idegen cím nem lett idegennek jelölve: ${e}`);
for (const e of OWN) {
  const why = foreignMailboxReason(e);
  if (why) fails.push(`saját cím idegennek jelölve: ${e} — ${why}`);
}

const refused = checkLeadContact({ emails: ["info@bedsandhotels.com"] });
if (refused.ok || !refused.problems.some((p) => p.includes("bedsandhotels.com"))) {
  fails.push("a kurátori mentés elfogadta az info@bedsandhotels.com címet");
}
const kept = checkLeadContact({ emails: ["negyfenyopanzio@gmail.com", "info@kuckoszallashely.hu"] });
if (!kept.ok) fails.push(`a kurátori mentés saját címet utasított el: ${kept.problems.join(" | ")}`);

if (isCorroboratedEmail("info@bedsandhotels.com", { name: "Pelso Wellness Hotel", website: "https://pelsowellnesshotel.bedsandhotels.com/" }, "HU")) {
  fails.push("portál-aldomain „honlap” igazolta a portál postafiókját (isCorroboratedEmail)");
}
if (!isCorroboratedEmail("info@pelsowellness.hu", { name: "Pelso Wellness Hotel", website: "https://pelsowellness.hu/" }, "HU")) {
  fails.push("saját domainű cím nem igazolódott (isCorroboratedEmail kontroll)");
}

// 6. ONE OWNER, ONE OUTREACH (coordinator 2026-11-29: the first version hid BOTH halves of
//    Apartmani Zora / Villa Lozica / Škarpa): a twin pair on the page keeps exactly one (the first
//    by queue order), a pair whose other half is already going keeps none, an agency's address
//    (≥ 7 holders, info@prominens.hr on 9) keeps none — and the send gate picks the SAME keeper.
{
  const st = (going: boolean, order: string): TwinState => ({ going, order });
  const asked = new Map([["zora-a", "z@x.hr"], ["zora-b", "z@x.hr"], ["lozica-a", "l@x.hr"], ["agency-1", "info@prominens.hr"], ["agency-2", "info@prominens.hr"]]);
  const zora = new Map([["zora-a", st(false, "2026-11-28|zora-a")], ["zora-b", st(false, "2026-11-27|zora-b")]]);
  const byKey = new Map<string, Map<string, TwinState>>([
    ["z@x.hr", zora],
    ["l@x.hr", new Map([["lozica-a", st(false, "2026-11-20|lozica-a")], ["lozica-sent", st(true, "2026-11-25|lozica-sent")]])],
    ["info@prominens.hr", new Map(Array.from({ length: 9 }, (_, i) => [`agency-${i + 1}`, st(false, `a${i}`)] as [string, TwinState]))],
  ]);
  const h = decideSharedEmailHolds(asked, byKey);
  if (h.has("zora-b") || !h.has("zora-a")) fails.push("ikerpár: nem pontosan az első (sorba-állítás szerint) maradt a lapon");
  if (!h.has("lozica-a")) fails.push("ikerpár: a már kiment társ mellett a másik is a lapon maradt");
  if (!h.has("agency-1") || !h.has("agency-2")) fails.push("ügynökség-cím (9 lead): a lapon maradt");
  // The send gate after the owner's „Mehet" on the kept one: its row is queued → it is the keeper.
  const afterMehet = new Map([["zora-a", st(false, "2026-11-28|zora-a")], ["zora-b", st(true, "2026-11-27|zora-b")]]);
  if (pickTwinKeeper(afterMehet) !== "zora-b") fails.push("küldés-kapu: a lapon meghagyott tag Mehet után nem mehet ki");
  if (pickTwinKeeper(afterMehet) === "zora-a") fails.push("küldés-kapu: a TARTVA iker is kimehetne");
  if (pickTwinKeeper(zora) !== "zora-b") fails.push("küldés-kapu: lap nélkül sem a sorban első a kiválasztott");
}

const gate = readFileSync(`${ROOT}src/outreach/sharedContactGate.ts`, "utf8");
const gateBody = gate.slice(gate.indexOf("export async function sharedContactBlocks"));
if (!/foreignMailboxReason\(value[,)]/.test(gateBody.slice(0, 1500))) fails.push("a küldés-kapu (sharedContactBlocks) nem olvassa a szabályt");
const queue = readFileSync(`${ROOT}src/console/approvalQueue.ts`, "utf8");
const FILTER_LINE = "if (mailHolds.size) rows.rows.splice(0, rows.rows.length, ...rows.rows.filter((r) => !mailHolds.has(r.lead_id)));";
if (!/const mailHolds = await emailHoldsFor\(/.test(queue) || !queue.includes(FILTER_LINE)) {
  fails.push("a jóváhagyó lap (listPendingApprovals) nem szűri az idegen / megosztott címet");
}

if (fails.length) {
  console.error(`[foreign-mailbox-check] PIROS (${fails.length}):\n  · ${fails.join("\n  · ")}`);
  process.exit(1);
}
console.log(`[foreign-mailbox-check] zöld: ${FOREIGN.length} idegen + ${OWN.length} saját cím, mentés, igazolás, bekötés`);
