// gate-runner: land-blocking — tartalmi kapu (a hideg levél beágyazott CID-kép nélkül megy; mérve 2026-12-14: a két CID-logóval Gmail-spam)
// HIDEG LEVÉL: NINCS BEÁGYAZOTT KÉP (brief megnyitas-zuhanas-20261214).
//
// MIÉRT. 12-13 óta a Gmail-megnyitás 30% → 1–5%. Két velünk sosem levelező Gmail-fiókban (citoviso.sc1/sc2) ugyanaz a
// levél ugyanarról a postafiókról: a két CID-inline arculati PNG-vel (logó + aláírás-jel) → SPAM (4/4), ugyanaz a HTML
// a két kép nélkül → Beérkezett (4/4), a két kép https://-ről hivatkozva → Beérkezett (2/2).
//
// MIT MÉR.
//   · a HOSTED_BRAND_IMAGES kulcsai = a platformLayout.ts LOGO_CID és a signature.ts SIG_MARK_CID; mindkét PNG ott van a
//     public/ alatt (a nyilvános szerver kiszolgálja), és bájtra azonos a CID-ként csatolt forrással;
//   · hostBrandImages: hideg levélnél a két cid: hivatkozás https-képre cserélődik, a két csatolmány kiesik, ismeretlen
//     csatolmány marad; nem hideg levél, https nélküli alap (dev) → változatlan;
//   · bekötés: az SMTP-adapter (sender.ts SmtpEmailSender.send) a sendMail ELŐTT hívja.
// --self-test: a régi viselkedés (átalakítás nélkül) pirosat ad.
//
// Usage: npx tsx scripts/cold-hosted-images-check.mts [--self-test]

import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

const selfTest = process.argv.includes("--self-test");
const { HOSTED_BRAND_IMAGES, hostBrandImages } = await import("../src/email/hostedBrandImages.js");
const { LOGO_CID, LOGO_PATH } = await import("../src/email/platformLayout.js");
const { SIG_MARK_CID, SIG_MARK_PATH } = await import("../src/email/signature.js");
type Msg = import("../src/email/sender.js").EmailMessage;

let failed = 0;
const check = (ok: boolean, label: string): void => {
  console.log(`${ok ? "✓" : "✗"} ${label}`);
  if (!ok) failed++;
};

const transform: (m: Msg, base: string | undefined) => Msg = selfTest ? (m) => m : hostBrandImages;

// 1) The map covers exactly the two brand CIDs, and the hosted files are the attached ones.
check(Object.keys(HOSTED_BRAND_IMAGES).sort().join(",") === [LOGO_CID, SIG_MARK_CID].sort().join(","), `a térkép kulcsai = ${LOGO_CID}, ${SIG_MARK_CID}`);
const pairs: [string, string][] = [
  [LOGO_CID, LOGO_PATH],
  [SIG_MARK_CID, SIG_MARK_PATH],
];
for (const [cid, src] of pairs) {
  const rel = HOSTED_BRAND_IMAGES[cid];
  const pub = rel ? path.resolve("public", rel.replace(/^\//, "")) : "";
  check(Boolean(rel) && existsSync(pub), `${cid}: a nyilvános fájl megvan (${pub})`);
  if (rel && existsSync(pub) && existsSync(src)) check(readFileSync(pub).equals(readFileSync(src)), `${cid}: a nyilvános PNG bájtra azonos a csatolt forrással`);
}

// 2) Behaviour on a cold letter.
const html = `<img src="cid:${LOGO_CID}"><p>x</p><img src="https://citoviso.com/p/t/kep.jpg"><img src="cid:${SIG_MARK_CID}"><img src="cid:other">`;
const cold: Msg = {
  to: "a@b.hu",
  audience: "platform",
  lane: "cold",
  subject: "s",
  text: "t",
  html,
  attachments: [
    { filename: "citoviso.png", path: LOGO_PATH, cid: LOGO_CID, contentType: "image/png" },
    { filename: "citoviso-jel.png", path: SIG_MARK_PATH, cid: SIG_MARK_CID, contentType: "image/png" },
    { filename: "x.png", path: "/x.png", cid: "other", contentType: "image/png" },
  ],
} as Msg;
const out = transform(cold, "https://citoviso.com/");
check(!out.html!.includes(`cid:${LOGO_CID}`) && !out.html!.includes(`cid:${SIG_MARK_CID}`), "hideg levél: nincs arculati cid: hivatkozás");
check(out.html!.includes(`https://citoviso.com${HOSTED_BRAND_IMAGES[LOGO_CID]}`) && out.html!.includes(`https://citoviso.com${HOSTED_BRAND_IMAGES[SIG_MARK_CID]}`), "hideg levél: a két kép https-ről");
check((out.attachments ?? []).length === 1 && out.attachments![0]!.cid === "other", "hideg levél: a két arculati csatolmány kiesett, az ismeretlen maradt");
check(out.html!.includes("cid:other"), "ismeretlen cid változatlan");

// 3) Untouched where it must be.
const platform = { ...cold, lane: undefined } as Msg;
check(hostBrandImages(platform, "https://citoviso.com") === platform, "platform-levél (nem hideg sáv) változatlan");
check(hostBrandImages(cold, "http://localhost:4600") === cold, "https nélküli alap (dev) → változatlan");
check(hostBrandImages(cold, undefined) === cold, "alap nélkül → változatlan");

// 4) Wiring: the SMTP adapter transforms before sendMail.
const sender = readFileSync("src/email/sender.ts", "utf8");
const smtp = sender.slice(sender.indexOf("class SmtpEmailSender"));
const callAt = smtp.indexOf("hostBrandImages(");
const sendAt = smtp.indexOf(".sendMail(");
check(callAt > 0 && sendAt > callAt, "sender.ts: az SMTP-adapter a sendMail előtt hívja a hostBrandImages-t");

if (selfTest) {
  if (failed) {
    console.log(`\n✅ cold-hosted-images-check --self-test: a régi viselkedés ${failed} ponton piros`);
    process.exit(0);
  }
  console.error("\n❌ cold-hosted-images-check --self-test: a régi viselkedés nem bukott");
  process.exit(1);
}
if (failed) {
  console.error(`\n❌ cold-hosted-images-check: ${failed} hiba — a hideg levél beágyazott képpel menne (Gmail-spam, mérve 2026-12-14)`);
  process.exit(1);
}
console.log("\n✅ cold-hosted-images-check: rendben");
