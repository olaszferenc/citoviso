// „Ami nem kézbesült, az soha nem számít kiküldöttnek” (owner 2026-11-30) — proved without DB or network:
//   ① a DSN's Diagnostic-Code tells a SENDER-side spam rejection (the provider's eXpurgate filter, 554 5.7.1,
//      10:56–13:04: 64 leads + 65 owner copies) from the address's own failure (5.1.1 unknown user);
//   ② every permanent bounce takes the letter back: the e-mail stamp lifted and the dispatch row out of
//      'sent' (queued for a resend, or held when there is no other address) — so the day's cap, the report
//      and the brake, which count 'sent' / email_sent_at, never count it;
//   ③ a sender block switches the cold sending off (DB switch + log + house alert) and requeues the lead;
//   ④ the collector posts sender blocks only to a server that applies the rule, and re-reads 14 days once.
//
//   npx tsx scripts/bounce-not-delivered-check.mts
import { readFileSync } from "node:fs";
import { isSenderBlock, parseBounce } from "../src/replies/bounce.js";

let failures = 0;
const check = (label: string, pass: boolean, detail?: unknown): void => {
  if (!pass) failures++;
  console.log(`  ${pass ? "✓" : "✗"} ${label}${pass || detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
};
const rd = (u: string): string => readFileSync(new URL(u, import.meta.url), "utf8");
const dsn = (rcpt: string, status: string, diag: string) =>
  `Content-Type: message/delivery-status\r\n\r\nReporting-MTA: dns; m1-u5-ing.websupport.sk\r\n\r\nFinal-Recipient: rfc822; ${rcpt}\r\nOriginal-Recipient: rfc822;${rcpt}\r\nAction: failed\r\nStatus: ${status}\r\nDiagnostic-Code: ${diag}\r\n`;
const at = new Date("2026-11-30T09:56:34Z");

console.log("① feladó-oldali elutasítás ≠ a cím hibája");
{
  const b = parseBounce(dsn("info@villagraciabadacsony.hu", "5.7.1", "smtp; 554 5.7.1 This mail is identified as spam by eXpurgate,\r\n    see https://www.eleven.de"), at);
  check("eXpurgate 554 5.7.1 → senderBlock, a diagnosztika a folytatósorral együtt", b?.senderBlock === true && b.status === "5.7.1" && /eleven\.de/.test(b.diagnostic ?? ""), b);
  const g = parseBounce(dsn("x@gmail.com", "5.7.1", "smtp; 550-5.7.1 Our system has detected that this message is likely unsolicited mail"), at);
  check("Gmail „likely unsolicited mail” → senderBlock", g?.senderBlock === true, g);
  check("blocklist-válasz → senderBlock", isSenderBlock("5.7.1", "550 5.7.1 Service unavailable; client host blocked using Spamhaus"));
  const u = parseBounce(dsn("caritasp@dravanet.hu", "5.1.1", "smtp; 550 5.1.1 <caritasp@dravanet.hu>: Recipient address rejected: User unknown"), at);
  check("5.1.1 ismeretlen címzett → a cím hibája", u?.senderBlock === false && u.status === "5.1.1", u);
  check("5.7.1 Access denied (nem spam) → a cím hibája", !isSenderBlock("5.7.1", "550 5.7.1 Recipient address rejected: Access denied"));
  check("diagnosztika nélkül → a cím hibája", parseBounce(dsn("a@b.hu", "5.0.0", "").replace(/Diagnostic-Code: \r\n/, ""), at)?.senderBlock === false);
  check("4.x.x késleltetés továbbra sem visszapattanás", parseBounce(dsn("a@b.hu", "4.7.28", "smtp; 421 4.7.28 rate limited").replace("Action: failed", "Action: delayed"), at) === null);
}

console.log("② minden végleges visszapattanás visszaveszi a levelet");
{
  const br = rd("../src/outreach/bounceResend.ts");
  const ad = rd("../src/outreach/autoDispatch.ts");
  check("nincs másik cím → requeueResend holdNote-tal (held, a bélyeg lekerül), nem csak jegyzet",
    /requeueResend\(p\.leadId, "gép", why, \{\s*holdNote:/.test(br) && !/\.set\(\{ note: `\$\{BOUNCE_NOTE_PREFIX\}/.test(br));
  check("a korábbi szabály csak-jegyzetelt (VISSZAPATTANT, még 'sent') sora most visszavehető",
    /row\.status !== "sent" \|\| row\.note\?\.startsWith\(RESEND_NOTE_PREFIX\)\) return "refused"/.test(br) && !/row\.note\?\.startsWith\(BOUNCE_NOTE_PREFIX\)\) return "refused"/.test(br));
  check("requeueResend: holdNote → status held, különben queued; a prospect email_sent_at mindkét esetben null",
    /opts\.holdNote\s*\?\s*\{ status: "held", note: opts\.holdNote/.test(ad) && /\.set\(\{ email_sent_at: null, \.\.\.\(onlyTouch \? \{ sent_at: null \} : \{\}\) \}\)/.test(ad));
  check("a napi számláló csak a 'sent' sort számolja (a visszavett nem)", /export async function sentToday\(\)[\s\S]{0,200}\.where\("status", "=", "sent"\)/.test(ad));
  check("a DSN csak az utóbbi órák levelére illeszt (14 napos újraolvasás nem vesz vissza régi, kézbesült levelet)",
    (br.match(/"email_sent_at", ">=", new Date\(b\.at\.getTime\(\) - SENDER_BLOCK_MATCH_MS\)/g) ?? []).length === 2);
}

console.log("③ feladó-tiltás: leállás + riasztás + vissza a sorba");
{
  const br = rd("../src/outreach/bounceResend.ts");
  check("applyBounces a feladó-tiltást külön ágon kezeli, nem javított címre",
    /const blocks = bounces\.filter\(\(b\) => b\.senderBlock\)/.test(br) && /for \(const b of recipientBounces\)/.test(br) && /await applySenderBlocks\(blocks\)/.test(br));
  check("friss tiltás → outreach_auto.enabled = false (DB), napló, ház-riasztás SMS-sel",
    /await setAutoDispatchSettings\(\{ enabled: false \}\)/.test(br) && /\[sender-block\]/.test(br) && /tag: "cold-sender-block"[\s\S]{0,600}sms: true/.test(br));
  check("a régi (12 óránál idősebb) tiltás nem kapcsol le, a visszasorolás korhatár nélküli",
    /SENDER_BLOCK_SWITCH_FRESH_MS = 12 \* 3600_000/.test(br) && /const fresh = blocks\.filter/.test(br));
  check("az érintett lead requeueResend-del vissza a sorba (queued, ÚJRAKÜLDÉS)", /await requeueResend\(p\.lead_id, "gép", `nem kézbesült: a küldő szolgáltató spamnek minősítette/.test(br));
}

console.log("④ a gyűjtő és a szerver együtt lép");
{
  const col = rd("./replies-collect.mts");
  const pub = rd("../src/" + "server/public.ts");
  check("a szerver a diagnosztikából maga dönt, és a szabály-verziót minden válaszban visszaadja",
    /senderBlock: isSenderBlock\(status, diagnostic\)/.test(pub) && /bounceRule: BOUNCE_RULE \}\);/.test(pub));
  check("a gyűjtő a diagnosztikát is beküldi, 200-as csomagokban",
    /diagnostic: b\.diagnostic/.test(col) && /i \+= BOUNCE_BATCH/.test(col) && /const BOUNCE_BATCH = 200/.test(col));
  check("régi szerverhez a feladó-tiltást visszatartja; új szabálynál egyszer újraolvassa a 14 napot",
    /b\.senderBlock && serverRule < BOUNCE_RULE\) heldBlocks\+\+/.test(col) && /const reread = serverRule >= BOUNCE_RULE && \(state\.bounceRule \?\? 1\) < BOUNCE_RULE/.test(col) && /bounceRule: ruleNow/.test(col));
  check("a platform-postafiók feladó-tiltását nem küldi be (nem a hideg sáv jele)", /b\.senderBlock && !coldLane\)/.test(col) && /collectEmail\(cold, "citoviso-replies-email-cold\.json", true\)/.test(col));
}

if (failures) {
  console.error(`\n⛔ bounce-not-delivered-check: ${failures} bukás.`);
  process.exit(1);
}
console.log("\n✅ bounce-not-delivered-check: a nem kézbesült levél nem számít kiküldöttnek; a feladó-tiltás leállítja a hideg sávot.");
