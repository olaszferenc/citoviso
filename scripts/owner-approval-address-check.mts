// gate-runner: land-blocking
// The owner's yes covers the address it was given for (coordinator 2026-12-06: Apartmani Marić — the HR prover cleared a
// wrong address after the owner's Mehet, the row stayed approved). Asserts: the approval stamp records the lead's address,
// the send / dispatch gate refuses a changed or cleared address, the changed one goes back on the owner's page, and the
// dispatch run sweeps queued rows whose address changed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { foldAddress, ownerApprovalOf } from "../src/outreach/mockQaReview.js";

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const qa = src("src/outreach/mockQaReview.ts");
const disp = src("src/outreach/autoDispatch.ts");
const run = src("scripts/outreach-dispatch.mts");

assert.equal(foldAddress("  Info@Villa.HR "), "info@villa.hr");
assert.equal(ownerApprovalOf({ ownerApproval: { by: "o", at: "t", mtime: 1, email: "a@b.hu" } })?.email, "a@b.hu");
assert.equal(ownerApprovalOf({ ownerApproval: { by: "o", at: "t", mtime: 1 } })?.email, undefined, "a pre-12-06 stamp carries no address");
assert.match(qa, /mtime, email: foldAddress\(\(await leadEmailOf\(a\.lead_id\)\) \?\? ""\)/, "the yes stamps the lead's address");
assert.match(qa, /if \(!now\) return NO_EMAIL_HOLD_NOTE;\n\s*if \(now !== ok\.email\) return OWNER_ADDRESS_CHANGED_NOTE;/, "a cleared / changed address blocks the send");
assert.match(disp, /if \(ownerBlock === OWNER_ADDRESS_CHANGED_NOTE\) return \{ status: "held", note: APPROVAL_PENDING_NOTE \};/, "a changed address goes back on the page");
assert.match(disp, /export async function recallAddressChangedApprovals/, "queued rows are swept");
assert.match(run, /recallAddressChangedApprovals\(\)/, "the dispatch run sweeps them");
console.log("owner-approval-address-check: OK");
