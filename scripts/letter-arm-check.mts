// gate-runner: land-blocking — tartalmi kapu (a levél-felezés A-ága pontosan a 12-06-i levél, a B-ág a mai; csak az A-ág kap kód nélküli linket)
// A LEVÉL-FELEZÉS ÁGAI (Production 2026-12-15, Ferenc: „FELEZÉS valódi címzetteken”, src/outreach/letterArm.ts).
//
// MIÉRT. A 12-14-i újraküldés maradéka leadenként váltakozva két ágra megy. Mérve 2026-12-15 (a 12-06-i build 360496b0 és
// a mai ugyanarra a két leadre, nyers MIME): a két levél PONTOSAN két dologban tér el — a link (A: csupasz
// https://<címke>.citoviso.com, B: …/<kód>) és a próba-belépés blokk (csak B). Minden más bájtra azonos.
//
// MIT MÉR (tiszta függvények, DB nélkül):
//   · letterArmAt: váltakozik (0 → a, 1 → b, 2 → a …);
//   · isBareLabelLink: csak a csupasz címke-hoszt (kódos link, /p/ út, www, más domain → nem);
//   · renderDraft: letter1206 → csupasz címke-link, próba-belépés nélkül; nélküle → kódos link (ADR-0578), B változatlan;
//   · §C-kapu: a csupasz link CSAK a letter1206 jelzéssel megy át; jelzés nélkül LINK_NO_CODE (a rendes levél nem lazul);
//   · bekötés: a küldés az ágat csak az újraküldésben fogadja, a levéllel együtt rögzíti (letter_ab_arm), az A-ág feladóneve
//     az országos személynév; a szerver a csupasz címkét csak az A-ágas leadnek nyitja.
// --self-test: a kapu lazítása jelzés nélkül (minden csupasz link átmegy) pirosat ad.
//
// Usage: npx tsx scripts/letter-arm-check.mts [--self-test]

import { readFileSync } from "node:fs";

process.env.PUBLIC_BASE_URL = "https://citoviso.com";
process.env.COLD_OUTREACH_BASE_URL = "https://citoviso.com";
const selfTest = process.argv.includes("--self-test");
const { letterArmAt, letterArm3At } = await import("../src/outreach/letterArm.js");
const { isBareLabelLink, leadLinkHasCode } = await import("../src/console/prospectPath.js");
const { renderDraft } = await import("../src/outreach/draft.js");
const { checkOutreachDraft, LINK_NO_CODE } = await import("../src/outreach/outreachCheck.js");

let failed = 0;
const check = (ok: boolean, label: string): void => {
  console.log(`${ok ? "✓" : "✗"} ${label}`);
  if (!ok) failed++;
};

check(["a", "b", "a", "b"].every((x, i) => letterArmAt(i) === x), "letterArmAt: leadenként váltakozik (a, b, a, b)");
check(["a", "b", "c", "a", "b", "c"].every((x, i) => letterArm3At(i) === x), "letterArm3At: friss leadeken a, b, c váltakozik");

const bare = "https://villa-teszt.citoviso.com";
const token = "abcdefghijklmnopqrstuvwx";
check(isBareLabelLink(bare) && isBareLabelLink(`${bare}/`), "isBareLabelLink: a csupasz címke-hoszt igen");
check(
  ![`${bare}/${token}`, `https://citoviso.com/p/${token}`, "https://www.citoviso.com", "https://villa.example.com", `${bare}/?x=1`].some(isBareLabelLink),
  "isBareLabelLink: kódos link, /p/ út, www, más domain, lekérdezés → nem",
);

const input = {
  leadName: "Villa Teszt",
  region: "",
  qualification: null,
  segment: "nincs_honlap",
  rating: null,
  token,
  lang: "hu",
  planCount: 1,
  country: "HU",
  previewLabel: "villa-teszt",
} as unknown as Parameters<typeof renderDraft>[0];
const a = renderDraft({ ...input, letter1206: true } as Parameters<typeof renderDraft>[0]);
const b = renderDraft({ ...input, trialDays: 60, trialLogin: { username: "villa-teszt", password: "alma-korte-1234", url: "https://citoviso.com/login" } } as Parameters<typeof renderDraft>[0]);
check(a.link === bare && a.body.includes(bare) && !a.body.includes(`${bare}/${token}`), `A-ág: a levél linkje a csupasz címke (${a.link})`);
check(leadLinkHasCode(b.link) && b.link === `${bare}/${token}`, `B-ág: a levél linkje kódos (${b.link})`);
const draftSrc = readFileSync("src/outreach/draft.ts", "utf8");
check(
  /if \(opts\.letter1206\) input = \{ \.\.\.input, letter1206: true \};\s*\n\s*else if \(input\.trialDays\) input = \{ \.\.\.input, trialLogin:/.test(draftSrc),
  "A-ág: a piszkozat próba-belépést nem kap (buildDraftForProspect)",
);

const gate = (d: typeof a, letter1206: boolean) => checkOutreachDraft(d, "Villa Teszt", "hu", { country: "HU", approved: true } as never, selfTest ? { letter1206: true } : { letter1206 });
const aGate = gate(a, true).reasons.includes(LINK_NO_CODE);
const aNoFlag = gate(a, false).reasons.includes(LINK_NO_CODE);
check(!aGate, "§C-kapu: az A-ág csupasz linkje a letter1206 jelzéssel átmegy a kód-szabályon");
check(aNoFlag, "§C-kapu: jelzés nélkül a csupasz link LINK_NO_CODE (a rendes levél nem lazul)");
check(!gate(b, false).reasons.includes(LINK_NO_CODE), "§C-kapu: a B-ág kódos linkje jelzés nélkül is átmegy");

// Wiring (static): the send path and the server.
const send = readFileSync("src/outreach/sendBatch.ts", "utf8");
const { letterArmProblem } = await import("../src/outreach/letterArm.js");
const E = "level1206-20261215";
check(
  !letterArmProblem({ experiment: E, arm: "c" }, true, false) && !!letterArmProblem({ experiment: E, arm: "c" }, false, false) &&
    !!letterArmProblem({ experiment: E, arm: "a" }, true, false) && !!letterArmProblem(null, true, false) && !letterArmProblem(null, false, false),
  "küldés: a c ág csak saját kézbesítővel, az a/b és az ág nélküli levél soha nem azzal",
);
check(/const armBad = letterArmProblem\(arm, Boolean\(opts\.deliver\), Boolean\(opts\.fixLetter\)\);/.test(send), "küldés: az ág-feltételt a küldés elején ellenőrzi");
check(/const deliverer = opts\.deliver \? \{ send: opts\.deliver \} : getEmailSender\(\);/.test(send) && !/getEmailSender\(\)\.send\(msg\)/.test(send), "küldés: minden levél a választott kézbesítőn megy (c: Gmail, a/b: a sáv)");
check(/participate: [^\n]*!letter1206,/.test(send), "küldés: a 12-06-i levélen (a, c) nincs kísérleti változat");
const disp = readFileSync("src/outreach/autoDispatch.ts", "utf8");
check(/export async function dispatchSplitLetter\(/.test(disp) && /await dispatchOne\(claimed\.lead_id, claimed\.artifact_id, \{ letterArm: choice/.test(disp), "kiküldés: a felezés levele a sor minden kapuján átmegy (dispatchOne)");
check(/recordLetterArm\(trx,/.test(send), "küldés: az ág a levéllel egy tranzakcióban rögzül (letter_ab_arm)");
check(/letter1206 \? \{ \.\.\.msg0, senderArm: "orszag_nev"/.test(send), "küldés: az A-ág feladóneve az országos személynév");
check(/const letter1206 = arm\?\.arm === "a" \|\| arm\?\.arm === "c" \|\| arm\?\.arm === "d";/.test(send) && /buildDraftForProspect\(prospectId, letter1206 \? \{ letter1206: true \}/.test(send), "küldés: az A-, C- és D-ág a 12-06-i piszkozatot kéri");

// The d arm (Production 2026-12-15 afternoon): the a letter, no citoviso.com address in it.
const { dArmText, dArmLeftover, letterArmAdAt, D_ARM_HOST, warmLinkHost, warmLinkLeftover } = await import("../src/outreach/letterArm.js");
const dl = { label: "napfeny-panzio", token: "Ab3dEf6hIj9kLm2nOp5q" };
const dIn = [
  "https://napfeny-panzio.citoviso.com/?e",
  "https://napfeny-panzio.citoviso.com",
  `<a href="https://napfeny-panzio.citoviso.com/?e">x</a> <img src="https://citoviso.com/p/${dl.token}/kep.jpg">`,
  `https://citoviso.com/p/napfeny-panzio/${dl.token}/unsubscribe https://citoviso.com/privacy?l=hr <a href="https://citoviso.com">citoviso.com</a> ajanlat@getcitoviso.com`,
].join("\n");
const dOut = dArmText(dIn, dl);
check(
  dOut.includes(`${D_ARM_HOST}/p/${dl.label}/${dl.token}?e\n`) && dOut.includes(`\n${D_ARM_HOST}/p/${dl.label}/${dl.token}\n`) &&
    dOut.includes(`${D_ARM_HOST}/p/${dl.token}/kep.jpg`) && dOut.includes(`${D_ARM_HOST}/privacy?l=hr`) && dOut.includes(">getcitoviso.com</a>") &&
    dOut.includes("ajanlat@getcitoviso.com") && !dArmLeftover(dOut) && dArmLeftover(dIn) && dArmLeftover("lásd www.citoviso.com"),
  "D-ág: minden citoviso.com-os cím a getcitoviso.com-ra kerül (terv kóddal, pixel, leiratkozás, adatkezelés, felirat), maradék nincs",
);
check(["a", "d", "a", "d"].every((x, i) => letterArmAdAt(i) === x), "letterArmAdAt: friss leadeken a, d váltakozik");
// Production 2026-12-16: a warm-up box's letter (citoviso.hu / .eu) leaves with NO citoviso.com address, whatever its arm —
// the coded plan link `<label>.citoviso.com/<token>?e` moves too; a leftover anywhere (text, HTML, header) holds the letter.
{
  const v = { label: "termal-panzio", token: "keqn6gEE7qvdo94qLdQ8ZInM" };
  const coded = dArmText("https://termal-panzio.citoviso.com/keqn6gEE7qvdo94qLdQ8ZInM?e és https://termal-panzio.citoviso.com/keqn6gEE7qvdo94qLdQ8ZInM", v);
  check(coded === "https://getcitoviso.com/p/termal-panzio/keqn6gEE7qvdo94qLdQ8ZInM?e és https://getcitoviso.com/p/termal-panzio/keqn6gEE7qvdo94qLdQ8ZInM" && !dArmLeftover(coded),
    "bemelegítő/D: a kódos tervlink (<címke>.citoviso.com/<kód>[?e]) is a getcitoviso.com/p/<címke>/<kód> útra kerül");
  check(dArmLeftover(dArmText("https://termal-panzio.citoviso.com/masik", v)), "bemelegítő/D: ismeretlen citoviso.com-os cím maradékként fennakad (a levél nem megy ki)");
  // owner 2026-12-16 evening: the warm-up box's letter links on its OWN domain — 0 citoviso.com, 0 getcitoviso.com
  const own = dArmText("Terv: https://termal-panzio.citoviso.com/keqn6gEE7qvdo94qLdQ8ZInM?e · https://citoviso.com/privacy · <a href=\"https://citoviso.com\">citoviso.com</a>", v, warmLinkHost("ajanlat@citoviso.hu"));
  check(own === "Terv: https://citoviso.hu/p/termal-panzio/keqn6gEE7qvdo94qLdQ8ZInM?e · https://citoviso.hu/privacy · <a href=\"https://citoviso.hu\">citoviso.hu</a>" && !warmLinkLeftover(own),
    "bemelegítő: minden link és a látható cím is a küldő SAJÁT domainjén (citoviso.hu-ról citoviso.hu)");
  check(warmLinkHost("Ajanlat@Citoviso.EU") === "https://citoviso.eu" && warmLinkLeftover("https://getcitoviso.com/p/x/y") && warmLinkLeftover("x.citoviso.com") && !warmLinkLeftover("https://citoviso.eu/p/x/y"),
    "⛔ bemelegítő kapu: getcitoviso.com és citoviso.com is maradék (a levél nem megy ki); citoviso.eu-ról citoviso.eu");
  check(/const noCitovisoCom = arm\?\.arm === "d" \|\| Boolean\(opts\.senderBox\);/.test(send) && /const dMove = noCitovisoCom && d\.input\.previewLabel/.test(send) && /a bemelegítő fiók levelében citoviso\.com \/ getcitoviso\.com cím maradna — nem megy ki/.test(send),
    "⛔ küldés: bemelegítő fiók levele mindig a D ág link-cseréjével megy; citoviso.com-maradéknál (szöveg, HTML, fejléc) nem megy ki");
}
check(!letterArmProblem({ experiment: E, arm: "d" }, false, false) && !!letterArmProblem({ experiment: E, arm: "d" }, true, false), "küldés: a D-ág a sáv kézbesítőjén megy (ajanlat@), saját kézbesítő nélkül");
check(
  /const msg2? = dMove \? hostBrandImages\(\{ \.\.\.msg1, text: dMove\(msg1\.text\)/.test(send) &&
    /if \(!msg\.text\.includes\(dMove \? dMove\(d\.draft\.unsubscribeLink\) : d\.draft\.unsubscribeLink\)\)/.test(send) && /linkHost\) : msg1;/.test(send) && /const linkHost = opts\.senderBox \? warmLinkHost\(opts\.senderBox\) : D_ARM_HOST;/.test(send) &&
    /if \(noCitovisoCom && \(!dMove \|\| leftover\(msg\.text\) \|\| leftover\(msg\.html \?\? ""\) \|\| Object\.values\(msg\.headers \?\? \{\}\)\.some/.test(send) && /const leftover = opts\.senderBox \? warmLinkLeftover : dArmLeftover;/.test(send),
  "küldés: a D-ág szövege, HTML-je és fejlécei átírva, a márkaképek a getcitoviso.com-on, a leiratkozó-kapu az átírt linket keresi; citoviso.com-maradéknál nem megy ki",
);
const label = readFileSync("src/outreach/previewLabel.ts", "utf8");
check(/letter_ab_arm x where x\.prospect_id = prospect\.id and x\.arm in \('a', 'c'\)/.test(label), "szerver: a csupasz címke csak az A- és C-ágas leadnek nyit (legacyProspectTokenForLabel)");

console.log(failed ? `\n✗ ${failed} hiba` : "\n✓ a levél-felezés ágai rendben");
if (selfTest) {
  console.log(failed ? "✓ önteszt: a lazított kapu pirosat ad" : "✗ önteszt: a lazított kapu NEM ad pirosat");
  process.exit(failed ? 0 : 1);
}
process.exit(failed ? 1 : 0);
