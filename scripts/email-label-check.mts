// Two rules of 2026-11-30 (coordinator), proved without DB or network:
//   ① a label glued in front of an address („e-mailaranyoroszlanpanzio@invitel.hu” went out live)
//      is cut by every extractor and by the stored-address read; the send gate holds what still
//      starts with one; real mailboxes („mail.x@”, „kontakt@”, „emma@”) stay;
//   ② the owner's copy of a letter: every link — the channel-tagged ones too — is own-view marked,
//      and a stored visit of the unmarked window with the owner's profile is uncertain, never an open.
//
//   npx tsx scripts/email-label-check.mts
import { readFileSync } from "node:fs";
import { addressesIn, emailLabelSuspect, leadEmails, mailtoAddress, stripEmailLabel } from "../src/email/leadEmails.js";
import { extractEmails } from "../src/scraper/website.js";
import { domEmail } from "../src/scraper/sources/portals/extract.js";
import { markOwnViewLinks } from "../src/console/prospectPath.js";
import { OWN_COPY_MARKED_FROM, ownCopySuspect } from "../src/outreach/ownCopyViews.js";
import { parseBounce } from "../src/replies/bounce.js";
import { correctedAddress } from "../src/outreach/bounceResend.js";
import { TYPO_DOMAINS, typoFixedAddress, typoFixIfUndeliverable, typoVerdict } from "../src/email/typoDomain.js";

let failures = 0;
const check = (label: string, pass: boolean, detail?: unknown): void => {
  if (!pass) failures++;
  console.log(`  ${pass ? "✓" : "✗"} ${label}${pass || detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
};

console.log("① címke a cím elején");
const glued = [
  ["e-mailaranyoroszlanpanzio@invitel.hu", "aranyoroszlanpanzio@invitel.hu"],
  ["E-mailinfo@szucspihenohaz.hu", "info@szucspihenohaz.hu"],
  ["emailfoldesikriszta6@gmail.com", "foldesikriszta6@gmail.com"],
  ["mailtoreichelhausen.vendeghaz@gmail.com", "reichelhausen.vendeghaz@gmail.com"],
  ["e-postainfo@vila.hr", "info@vila.hr"],
  ["e-poštainfo@vila.hr", "info@vila.hr"],
  ["email:info@x.hu", "info@x.hu"],
] as const;
for (const [inp, want] of glued) check(`${inp} → ${want}`, stripEmailLabel(inp) === want, stripEmailLabel(inp));
for (const real of ["mail.kovacskati@gmail.com", "mailbox.mihalik@gmail.com", "kontakt@vila.hr", "emma@panzio.hu", "info@x.hu", "email@x.hu"]) {
  check(`valódi cím marad: ${real}`, stripEmailLabel(real) === real && !emailLabelSuspect(real), stripEmailLabel(real));
}
check("szövegből (portál-adatlap) a címke nélkül", JSON.stringify(addressesIn("Telefon: +36 30 1234567 E-mailaranyoroszlanpanzio@invitel.hu")) === JSON.stringify(["aranyoroszlanpanzio@invitel.hu"]), addressesIn("E-mailaranyoroszlanpanzio@invitel.hu"));
check("honlap-kinyerő (extractEmails) a címke nélkül", extractEmails("<p>E-mailinfo@szucspihenohaz.hu</p>").includes("info@szucspihenohaz.hu") && !extractEmails("<p>E-mailinfo@szucspihenohaz.hu</p>").some((e) => e.startsWith("e-mail")));
check("portál DOM-kinyerő (domEmail) a címke nélkül", domEmail("<div></div>", "E-mailaranyoroszlanpanzio@invitel.hu") === "aranyoroszlanpanzio@invitel.hu", domEmail("", "E-mailaranyoroszlanpanzio@invitel.hu"));
check("mailto-cél a címke nélkül", mailtoAddress("e-mail%3Ainfo%40x.hu") === "info@x.hu", mailtoAddress("e-mail%3Ainfo%40x.hu"));
check("tárolt cím olvasása (leadEmails) a címke nélkül", leadEmails({ email: "e-mailinfo@x.hu", otherEmails: ["emailb@y.hu"] }).join(",") === "info@x.hu,b@y.hu", leadEmails({ email: "e-mailinfo@x.hu" }));
check("a kapu a még címkés címet gyanúsnak jelöli", emailLabelSuspect("e-mailaranyoroszlanpanzio@invitel.hu") && !emailLabelSuspect(null));
{
  const ad = readFileSync(new URL("../src/outreach/autoDispatch.ts", import.meta.url), "utf8");
  const sb = readFileSync(new URL("../src/outreach/sendBatch.ts", import.meta.url), "utf8");
  const od = readFileSync(new URL("./outreach-dispatch.mts", import.meta.url), "utf8");
  check("bekötés: a kiküldő tartja, a levélküldő kihagyja a gyanús címet, a karbantartás javítja a tároltat",
    /if \(emailLabelSuspect\(rcpt\.contactEmail\)\)/.test(ad) && /if \(emailLabelSuspect\(p\.contactEmail\)\)/.test(sb) && /await repairLabelledEmails\(\)/.test(od));
}

console.log("①b nem kézbesült levél → ugyanaz a megkeresés a javított címre");
{
  const dsn = (rcpt: string, action: string, status: string) =>
    `Content-Type: message/delivery-status\r\n\r\nReporting-MTA: dns; mta.example.net\r\n\r\nFinal-Recipient: rfc822; ${rcpt}\r\nOriginal-Recipient: rfc822;${rcpt}\r\nAction: ${action}\r\nStatus: ${status}\r\n`;
  const at = new Date("2026-11-30T07:46:14Z");
  const b = parseBounce(dsn("e-mailaranyoroszlanpanzio@invitel.hu", "failed", "5.0.0"), at);
  check("végleges visszapattanás (5.x.x, failed) → cím + státusz", b?.address === "e-mailaranyoroszlanpanzio@invitel.hu" && b.status === "5.0.0", b);
  check("késleltetés (4.7.1, delayed) nem visszapattanás", parseBounce(dsn("x@y.hu", "delayed", "4.7.1"), at) === null);
  check("nem DSN levél nem visszapattanás", parseBounce("Subject: hello\r\n\r\nszia", at) === null);
  check("javított cím: a címke levágva", correctedAddress("e-mailaranyoroszlanpanzio@invitel.hu", { email: "e-mailaranyoroszlanpanzio@invitel.hu" }) === "aranyoroszlanpanzio@invitel.hu");
  check("javított cím: a lead másik címe", correctedAddress("rossz@freemail.hu", { email: "rossz@freemail.hu", otherEmails: ["jo@panzio.hu"] }) === "jo@panzio.hu");
  check("nincs másik cím → nincs találgatás", correctedAddress("rossz@freemail.hu", { email: "rossz@freemail.hu" }) === null);
  check("szolgáltató-elírás visszapattanás után: gmail.hu → gmail.com", correctedAddress("ligetpanzio@gmail.hu", { email: "ligetpanzio@gmail.hu" }) === "ligetpanzio@gmail.com");
  check("valódi magyar szolgáltató érintetlen (freemail.hu, citromail.hu)", typoFixedAddress("peronpanzio@freemail.hu") === null && typoFixedAddress("x@citromail.hu") === null && correctedAddress("peronpanzio@freemail.hu", { email: "peronpanzio@freemail.hu" }) === null);
  check("hotmial.com → hotmail.com, gmial.com → gmail.com", typoFixedAddress("a@hotmial.com") === "a@hotmail.com" && typoFixedAddress("b@GMIAL.com") === "b@gmail.com");
  {
    // ADR-0555 (coordinator 12-03): a listed typo never gets the letter; the corrected pair only with evidence of the lead.
    for (const d of ["gmail.hu", "gmai.com", "gnail.com", "gmial.com", "hotmial.com", "gmail.co", "freemial.hu"]) {
      const to = `x@${TYPO_DOMAINS[d]!.to}`;
      check(`${d}: igazolás nélkül tartás, a lead másik címe igazolja → javított pár`,
        typoVerdict(`x@${d}`, [`x@${d}`])?.kind === "hold" && typoVerdict(`x@${d}`, [`x@${d}`, to.toUpperCase()])?.kind === "fix"
          && (await typoFixIfUndeliverable(`x@${d}`)) === null && (await typoFixIfUndeliverable(`x@${d}`, [to])) === to);
    }
    check("a lista csak elírásokat tart: minden cél gmail.com / hotmail.com / freemail.hu, valódi szolgáltató nincs benne",
      Object.values(TYPO_DOMAINS).every((v) => ["gmail.com", "hotmail.com", "freemail.hu"].includes(v.to)) && !["freemail.hu", "citromail.hu", "gmail.com", "hotmail.com", "outlook.com", "yahoo.com", "t-online.hu"].some((d) => d in TYPO_DOMAINS));
    const rep2 = readFileSync(new URL("../src/scraper/emailLabelRepair.ts", import.meta.url), "utf8");
    const ad2 = readFileSync(new URL("../src/outreach/autoDispatch.ts", import.meta.url), "utf8");
    check("bekötés: a tárolt elírást a karbantartás (igazolással), a küldendőt a kiküldő ítéli meg (typoVerdict → tartás)",
      (rep2.match(/await typoFixIfUndeliverable\([^)]*knownEmailsOf/g) ?? []).length === 2 && /const typo = typoVerdict\(rcpt\.contactEmail, await knownEmailsOf\(leadId\)\)/.test(ad2) && /typo\?\.kind === "hold"/.test(ad2));
  }
  check("a szintén visszapattant cím nem javítás", correctedAddress("a@x.hu", { email: "a@x.hu", otherEmails: ["b@x.hu"] }, new Set(["b@x.hu"])) === null);
  const rd = (u: string): string => readFileSync(new URL(u, import.meta.url), "utf8");
  const br = rd("../src/outreach/bounceResend.ts");
  const pub = rd("../src/" + "server/public.ts");
  const col = rd("./replies-collect.mts");
  const rep = rd("../src/scraper/emailLabelRepair.ts");
  const ad = rd("../src/outreach/autoDispatch.ts");
  check("bekötés: a gyűjtő a hideg postafiók DSN-jeit beküldi, az ingest újraküldi, a címkés kiküldött is újramegy, a tulaj másolat-nézése nem „célba ért”",
    /parseBounce\(/.test(col) && /bounces: part \}\)/.test(col) && /await applyBounces\(bounceIn\)/.test(pub) && /await requeueResend\(p\.leadId, "gép"/.test(br)
      && /set\(\{ contact_email: to \}\)/.test(br) && /resendNotDelivered\(p\.id, p\.contact_email, "címke a cím elején"\)/.test(rep)
      && /!ownCopySuspect\(\{ \.\.\.v, started_at/.test(ad));
}

console.log("② a tulaj másolata");
const TOK = "zk5fv80Z4mMGN6gbQCp45XgU";
const body = `https://citoviso.com/p/napfeny/${TOK}?e https://napfeny.citoviso.com/?e https://citoviso.com/p/${TOK}?f https://citoviso.com/p/${TOK}/kep.jpg https://citoviso.com/p/${TOK}/unsubscribe`;
const marked = markOwnViewLinks(body);
check("minden csatorna-jeles oldal-link és a kép jelölt, a leiratkozó nem", (marked.match(/\?sajat=1/g) ?? []).length === 4 && !/\?[efsmwb](\s|$)/.test(marked) && marked.includes(`${TOK}/unsubscribe`), marked);
const sent = new Date("2026-11-27T08:00:00Z");
const owner = { os: "Android", browser: "Chrome", referrer_host: "com.google.android.gm", open_via: "email", started_at: new Date("2026-11-27T08:10:00Z") };
check("a javítatlan ablak tulaj-profilú nézése bizonytalan", ownCopySuspect(owner, sent));
check("más eszköz (iOS Safari) nem bizonytalan", !ownCopySuspect({ ...owner, os: "iOS", browser: "Safari", referrer_host: null }, sent));
check("a javítás utáni levél nézése a leadé", !ownCopySuspect(owner, new Date(OWN_COPY_MARKED_FROM.getTime() + 60_000)));
check("SMS-ről jött nézés nem bizonytalan", !ownCopySuspect({ ...owner, open_via: "sms" }, sent));
{
  const cr = readFileSync(new URL("../src/outreach/coldRamp.ts", import.meta.url), "utf8");
  const rd = readFileSync(new URL("../src/console/reportData.ts", import.meta.url), "utf8");
  check("bekötés: a fék nélküle ítél, a riport külön számolja (nem megnyitás)",
    /and not \$\{ownCopySuspectSql\(sql`p\.email_sent_at`\)\}/.test(cr) && /if \(ownCopySuspect\(/.test(rd) && /else if \(\(p\.ownCopyViews \?\? 0\) > 0\) openedUncertain\+\+/.test(rd));
}

if (failures) {
  console.error(`\n⛔ email-label-check: ${failures} bukás.`);
  process.exit(1);
}
console.log("\n✅ email-label-check: a címke lekerül a címről, a gyanús cím nem megy ki; a tulaj másolata nem a lead nézése.");
