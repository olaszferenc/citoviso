// gate-runner: land-blocking — tartalmi kapu (küldés előtt kiesik az elutasító fogadóhoz és a halott-postafiókos domainre menő hideg levél; brief megnyitas-zuhanas-20261214)
// FOGADÓ-ELUTASÍTÁS + HALOTT POSTAFIÓKOS DOMAIN ŐR (mérve élesen 2026-12-14).
//
// MIÉRT. 12-13/14 a hideg levelek ~6%-a visszapattant (Gmail-tűrés ~2%). A cold_mail_log szerint: a citromail.hu
// 16 levélből 14-et visszadobott (a relénk IP-je listán, „listing 5.7.1”), és a rendszer másnap ugyanoda újra küldött;
// egy 5.7.x-szel elutasító címre másnap újra ment levél; a régi HU postafiók-szolgáltatóknál a név/portál alapján
// talált cím 27–31%-ban végleg megszűnt, a saját honlapon szereplő 0%. Visszamérve 12-01..12-14 (1586 levél):
// 5,9% → 3,7% (12-13: 5,7 → 3,3; 12-14: 5,0 → 2,3), 24 jó levél esett volna ki.
//
// MIT MÉR (a tiszta receiverVerdict-en, DB nélkül):
//   · a cím 5.7.x / listing elutasítása után 30 napig nem megy rá levél;
//   · egy domain (vagy azonos MX-csoportú társa: citromail ↔ indamail) ≥2 „listing” elutasítása után 14 napig nem;
//     egyetlen elutasítás nem zár (a Gmail egy kósza jelzésre nem áll le két hétre);
//   · a mért halott-postafiókos domainre (≥5 levél, ≥20% végleges visszapattanás) csak saját honlapról/domainről
//     igazolt vagy kért cím mehet;
//   · bekötés: a sendOutreachMail a lead azonosítójával hívja az undeliverableReason-t.
// --self-test: a régi viselkedés (fogadó-ítélet nélkül) pirosat ad.
//
// Usage: npx tsx scripts/receiver-refusal-check.mts [--self-test]

import { readFileSync } from "node:fs";

const selfTest = process.argv.includes("--self-test");
const ad = await import("../src/outreach/addressDeliverable.js");
type Sig = import("../src/outreach/addressDeliverable.js").DeliverySignals;

const verdict: typeof ad.receiverVerdict = selfTest ? async () => null : ad.receiverVerdict;

let failed = 0;
const check = (ok: boolean, label: string): void => {
  console.log(`${ok ? "✓" : "✗"} ${label}`);
  if (!ok) failed++;
};

const at = new Date("2026-12-13T10:00:00Z");
const base: Sig = { addressRefusal: null, refusedDomains: new Map(), domainLetters: 0, domainHardBounces: 0, evidenceKind: "named_mailbox" };
const groups: Record<string, string> = { "citromail.hu": "mailcore.net", "indamail.hu": "mailcore.net", "gmail.com": "google.com", "freemail.hu": "freemail.hu" };
const groupOf = async (d: string) => groups[d] ?? d;

// 1) Address refusal.
check((await verdict("pension-gradina.de", { ...base, addressRefusal: { status: "5.7.1", at } }, groupOf)) !== null, "5.7.1-gyel elutasító cím: nem megy újra");
// 2) Domain / group listing.
const listed = new Map([["citromail.hu", { status: "listing 5.7.1", at, n: 2 }]]);
check((await verdict("citromail.hu", { ...base, refusedDomains: listed }, groupOf)) !== null, "citromail.hu 2× listing → citromail.hu tartva");
check((await verdict("indamail.hu", { ...base, refusedDomains: listed }, groupOf)) !== null, "azonos MX-csoport (mailcore) → indamail.hu is tartva");
check((await ad.receiverVerdict("gmail.com", { ...base, refusedDomains: listed }, groupOf)) === null, "más csoport (gmail.com) érintetlen");
const once = new Map([["gmail.com", { status: "listing 5.7.1", at, n: 1 }]]);
check((await ad.receiverVerdict("gmail.com", { ...base, refusedDomains: once }, groupOf)) === null, "egyetlen listing-jelzés nem zár (DOMAIN_REFUSAL_MIN)");
// 3) Dead-mailbox domain.
const dead: Sig = { ...base, domainLetters: 30, domainHardBounces: 8 };
check((await verdict("freemail.hu", dead, groupOf)) !== null, "halott-postafiókos domain (8/30), névvel talált cím → nem megy");
check((await ad.receiverVerdict("freemail.hu", { ...dead, evidenceKind: "own_site" }, groupOf)) === null, "ugyanott a saját honlapról igazolt cím megy");
check((await ad.receiverVerdict("freemail.hu", { ...dead, domainLetters: 4, domainHardBounces: 2 }, groupOf)) === null, "kevés levél (<5) → nincs ítélet");
check((await ad.receiverVerdict("gmail.com", { ...base, domainLetters: 586, domainHardBounces: 8 }, groupOf)) === null, "Gmail 8/586 → megy");
// 4) Pure helper + wiring.
check(ad.mailGroupOf("x.hu", [{ exchange: "mx2.dka.mailcore.net.", priority: 20 }, { exchange: "mx.dka.mailcore.net", priority: 10 }]) === "mailcore.net", "mailGroupOf: a preferált MX regisztrálható vége");
const send = readFileSync("src/outreach/sendBatch.ts", "utf8");
check(/undeliverableReason\(p\.contactEmail, p\.leadId\)/.test(send), "sendBatch: az undeliverableReason a lead azonosítóját is kapja");

if (selfTest) {
  if (failed) {
    console.log(`\n✅ receiver-refusal-check --self-test: a régi viselkedés ${failed} ponton piros`);
    process.exit(0);
  }
  console.error("\n❌ receiver-refusal-check --self-test: a régi viselkedés nem bukott");
  process.exit(1);
}
if (failed) {
  console.error(`\n❌ receiver-refusal-check: ${failed} hiba — elutasító fogadóhoz / halott postafiókra menne hideg levél`);
  process.exit(1);
}
console.log("\n✅ receiver-refusal-check: rendben");
