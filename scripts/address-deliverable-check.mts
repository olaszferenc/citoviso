// Self-test of the send-time address check (src/outreach/addressDeliverable.ts): the hard-bounce status
// rule and the MX / implicit-MX domain verdict on a fake resolver. No DB, no network.
//
//   npx tsx scripts/address-deliverable-check.mts
import assert from "node:assert/strict";
import { HARD_BOUNCE_RE, mailDomainVerdict } from "../src/outreach/addressDeliverable.js";

// The statuses measured in cold_mail_log (prod 2026-12-09): the address's own → closed; the sender-side ones → not.
for (const st of ["5.1.1", "5.1.10", "5.0.0", "5.4.4", "5.1.2"]) assert.ok(HARD_BOUNCE_RE.test(st), `${st} closes the address`);
for (const st of ["5.7.1", "listing 5.7.1", "listing 5.0.0", "5.2.2", "5.5.0", "4.4.4", ""]) assert.ok(!HARD_BOUNCE_RE.test(st), `${st} does not`);

const err = (code: string) => Object.assign(new Error(code), { code });
type R = Parameters<typeof mailDomainVerdict>[1];
const fake = (mx: () => unknown, a4: () => unknown = () => { throw err("ENODATA"); }, a6: () => unknown = () => { throw err("ENODATA"); }): R =>
  ({ resolveMx: async () => mx(), resolve4: async () => a4(), resolve6: async () => a6() }) as unknown as R;

assert.equal((await mailDomainVerdict("gmail.com", fake(() => [{ exchange: "gmail-smtp-in.l.google.com", priority: 5 }]))).kind, "ok", "MX → ok");
assert.equal((await mailDomainVerdict("nomail.example", fake(() => [{ exchange: ".", priority: 0 }]))).kind, "none", "null MX → none");
assert.equal((await mailDomainVerdict("gone.example", fake(() => { throw err("ENOTFOUND"); }))).kind, "none", "no such domain → none");
assert.equal((await mailDomainVerdict("a-only.example", fake(() => { throw err("ENODATA"); }, () => ["1.2.3.4"]))).kind, "ok", "no MX, an A record → ok (implicit MX)");
assert.equal((await mailDomainVerdict("v6.example", fake(() => { throw err("ENODATA"); }, undefined, () => ["::1"]))).kind, "ok", "no MX, AAAA → ok");
assert.equal((await mailDomainVerdict("bare.example", fake(() => { throw err("ENODATA"); }))).kind, "none", "neither MX nor A → none");
assert.equal((await mailDomainVerdict("slow.example", fake(() => { throw err("ETIMEOUT"); }))).kind, "unknown", "a timeout is no verdict");
assert.equal((await mailDomainVerdict("sf.example", fake(() => { throw err("ESERVFAIL"); }))).kind, "unknown", "SERVFAIL is no verdict");
assert.equal((await mailDomainVerdict("x.example", fake(() => { throw err("ENODATA"); }, () => { throw err("ETIMEOUT"); }))).kind, "unknown", "A lookup timeout → unknown");
assert.equal((await mailDomainVerdict("localhost", fake(() => []))).kind, "none", "no dot → invalid");

console.log("address-deliverable-check: OK");
