// Seed placement test (Production 2026-12-15): the letter of one unmailed lead, rendered by the send path's sample
// branch (own-view links; nothing claimed, stamped or logged), to SEED mailboxes only — named by key from
// src/outreach/seedMailboxes.ts, never a typed address („kézzel beírt cím soha többé”).
// Usage: npx tsx scripts/seed-placement.mts <prospectId> <seed keys: sc1,sc2 | all> [--arm=a|b|d] [--box=<warm-up box>]
import { sendOutreachMail } from "../src/outreach/sendBatch.js";
import { LETTER_1206_EXPERIMENT } from "../src/outreach/letterArm.js";
import { isSeedMailbox, seedTargets } from "../src/outreach/seedMailboxes.js";

const [pid, keys] = process.argv.slice(2);
const arg = (k: string): string | undefined => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const arm = (arg("arm") ?? "a") as "a" | "b" | "d";
const box = arg("box");
if (!pid) {
  console.error("használat: seed-placement.mts <prospectId> <sc1,sc2|all> [--arm=a|b|d] [--box=<bemelegítő fiók>]"); // i18n-exempt: operátori kimenet
  process.exit(2);
}
for (const to of seedTargets(keys)) {
  if (!isSeedMailbox(to)) throw new Error(`nem vetőfiók: ${to}`); // i18n-exempt: operátori hiba
  const r = await sendOutreachMail(pid, { sampleTo: to, letterArm: { experiment: LETTER_1206_EXPERIMENT, arm }, ...(box ? { senderBox: box } : {}) });
  console.log(`${box ?? "sáv"} → ${to}: ${JSON.stringify(r.outcome).slice(0, 160)}`); // i18n-exempt: operátori kimenet
}
process.exit(0);
