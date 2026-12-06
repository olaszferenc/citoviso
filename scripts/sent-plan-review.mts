// THE REFRESHED SENT PLAN'S REVIEW (Vera) — verdict ONLY (coordinator 12-06, Gilice). A sent plan rebuilt by today's chain
// (sentPlanRefresh.ts — a retired template built anew with its curated words) has new words without a review, and every send
// that calls the lead back to it (the behaviour message, a later letter) waits for „Vera-ítélet kell a küldéshez”. The chain's
// reviewer step (~/rc-briefs/uj-lanc-frissito/frissito-atnezo.sh) lists the waiting pairs, has the single-pass checker judge
// them exactly as it judges any pair, and records its MEHET here as the Vera PASS — and NOTHING else: no re-render, no
// dispatch row, no letter (the lead was contacted; the waiting send goes on by itself on its next tick).
//
//   npx tsx scripts/sent-plan-review.mts --list          → "lead|main|alt|name" per waiting link
//   npx tsx scripts/sent-plan-review.mts <file> [--check] (lead|main|alt|reason per line)
//   → "OK   <lead>" | "NEM  <lead> — <why>"
import { readFileSync } from "node:fs";
import { recordSentPlanReview, sentPlansAwaitingReview } from "../src/generator/sentPlanRefresh.js";

const BY = "Egylépéses átnéző";
const args = process.argv.slice(2);
if (args.includes("--list")) {
  for (const p of await sentPlansAwaitingReview()) console.log(`${p.leadId}|${p.main}|${p.alt}|${p.name.replace(/[|\n]/g, "/")}`);
  process.exit(0);
}
const check = args.includes("--check");
const file = args.find((a) => !a.startsWith("--"));
if (!file) {
  console.error("használat: sent-plan-review.mts --list | <lead|main|alt|reason fájl> [--check]"); // i18n-exempt: operator log
  process.exit(2);
}
const rows = readFileSync(file, "utf8").split("\n").map((l) => l.trim()).filter(Boolean).map((l) => l.split("|"));
const waiting = check ? await sentPlansAwaitingReview() : [];
for (const [leadId = "", main = "", alt = "", ...rest] of rows) {
  if (check) {
    const ok = waiting.some((p) => p.leadId === leadId && p.main === main && p.alt === alt);
    console.log(ok ? `CHK  ${leadId} ok` : `NEM  ${leadId} — nem egy ítéletre váró kiküldött link terv-párja`); // i18n-exempt: operator log
    continue;
  }
  const why = await recordSentPlanReview(leadId, main, alt, rest.join("|"), BY);
  console.log(why ? `NEM  ${leadId} — ${why}` : `OK   ${leadId}`); // i18n-exempt: operator log
}
process.exit(0);
