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
import { isSenderBlock, parseBounce, senderBlockKind } from "../src/replies/bounce.js";
import { judgeListing, wideFilter } from "../src/outreach/bounceResend.js";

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
  check("eXpurgate spam-ítélet → filter", b?.blockKind === "filter");
  const cbl = parseBounce(dsn("info@x.hu", "5.7.1", "smtp; 554 5.7.1 Service unavailable; Client host [45.13.137.47] blocked using cbl.mailcore.net"), at);
  check("„Client host … blocked using cbl.mailcore.net” (16:48) → listing, nem filter", cbl?.senderBlock === true && cbl.blockKind === "listing", cbl);
  check("Spamhaus-válasz → listing (a „spamhaus” nem spam-ítélet)", senderBlockKind("5.7.1", "550 5.7.1 rejected: listed in zen.spamhaus.org") === "listing");
  // 12-04 08:20 / 08:24: the lane stopped on two answers the old rule read as a listing.
  check("„Spam message rejected … use the inbox listed at abuse.net” → filter, nem listing",
    senderBlockKind("5.7.1", "smtp; 554 5.7.1 Spam message rejected, ID 155859::1796372421 (QID: 6D0D43008AB, From: a@getcitoviso.com, To: info@villa-pavlinka.com) - In case of abuse reports, use the inbox listed at abuse.net. To report false-positives with blocked samples") === "filter");
  check("általános 550 „may not exist, they may be blacklisted, or missing … dns” → a cím hibája, nem feladó-tiltás",
    senderBlockKind("5.0.0", "smtp; 550-The mail server could not deliver mail to info@csokonyathermal.hu. The 550-account or domain may not exist, they may be blacklisted, or missing the 550 proper dns entries.") === null);
  check("egy címzett saját spam-szűrője nem állítja le a sávot azonnal (széles-kör mérésbe megy); az eXpurgate / Gmail-hírnév igen",
    !wideFilter("smtp; 554 5.7.1 Spam message rejected, ID 155859 - In case of abuse reports, use the inbox listed at abuse.net")
      && wideFilter("554 5.7.1 This mail is identified as spam (eXpurgate)") && wideFilter("550 5.7.1 likely unsolicited mail") && wideFilter("421 low reputation of the sending domain"));
  check("feltétel nélküli „your IP is blacklisted” → listing; a mailcore CBL-válasz → listing",
    senderBlockKind("5.7.1", "550 5.7.1 Your IP address is blacklisted") === "listing"
      && senderBlockKind("5.7.1", "smtp; 554 5.7.1 Client host 45.13.137.12 blocked using cbl.mailcore.net") === "listing");
  check("Gmail „unsolicited” → filter", g?.blockKind === "filter");
  const u = parseBounce(dsn("caritasp@dravanet.hu", "5.1.1", "smtp; 550 5.1.1 <caritasp@dravanet.hu>: Recipient address rejected: User unknown"), at);
  check("5.1.1 ismeretlen címzett → a cím hibája", u?.senderBlock === false && u.status === "5.1.1", u);
  check("cím-hiba → nincs blockKind", u?.blockKind === null);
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
  // 2026-12-01: the DSN is paired with its own letter in cold_mail_log (coldMailLog.bounceLetter) — Message-ID, else
  // the address's letter of the last BOUNCE_MATCH_MS — and one DSN counts once (cold-once-check ③).
  const cl = rd("../src/outreach/coldMailLog.ts");
  check("a DSN csak az utóbbi órák levelére illeszt (14 napos újraolvasás nem vesz vissza régi, kézbesült levelet)",
    (br.match(/await claimBouncedLetter\(b[,)]/g) ?? []).length === 2 && /b\.at\.getTime\(\) - l\.sentAt\.getTime\(\) <= BOUNCE_MATCH_MS/.test(cl) && /if \(hit\.bouncedAt\) return \{ kind: "already"/.test(cl));
}

console.log("③ feladó-tiltás: leállás + riasztás + vissza a sorba");
{
  const br = rd("../src/outreach/bounceResend.ts");
  check("applyBounces a feladó-tiltást külön ágon kezeli, nem javított címre",
    /const blocks = bounces\.filter\(\(b\) => b\.senderBlock\)/.test(br) && /for \(const b of recipientBounces\)/.test(br) && /await applySenderBlocks\(blocks\)/.test(br));
  check("friss tiltás → outreach_auto.enabled = false (DB), napló, ház-riasztás SMS-sel",
    /await setAutoDispatchSettings\(\{ enabled: false \}\)/.test(br) && /\[sender-block\]/.test(br) && /tag: "cold-sender-block"[\s\S]{0,600}sms: true/.test(br));
  check("a régi (12 óránál idősebb) tiltás nem kapcsol le, a visszasorolás korhatár nélküli",
    /SENDER_BLOCK_SWITCH_FRESH_MS = 12 \* 3600_000/.test(br) && /const freshFilters = filters\.filter/.test(br));
  check("az érintett lead requeueResend-del vissza a sorba (queued, ÚJRAKÜLDÉS (nem kézbesült: …)) — mindkét esetben",
    /await requeueResend\(letter\.leadId, "gép", `nem kézbesült: \$\{why\}; \$\{b\.address\}`\)/.test(br) && /for \(const b of blocks\)/.test(br));
  check("a leállás oka: friss spam-ítélet AZONNAL, a feketelista csak a széles mintára",
    /const stopFor = freshFilters\.length \? "filter" : listingVerdict\?\.stop \? "listing" : null/.test(br));
  check("a riasztás megmondja az esetet (spam-ítélet / széles IP-lista / szűk IP-lista, ez utóbbi leállás nélkül, óránként egyszer)",
    /Eset: SPAM-ÍTÉLET/.test(br) && /Eset: IP-FEKETELISTA, széles körben/.test(br) && /Eset: IP-FEKETELISTA, szűk körben/.test(br) && /a kiküldés NEM áll le/.test(br) && /listingAlertDue = !listingVerdict\.stop && \(!log\.alertAt/.test(br));
}

console.log("③b az IP-feketelista szabálya (koordinátor 11-30 16:48: egy CBL-DSN leállította a sávot)");
{
  const now = new Date("2026-11-30T16:00:00Z");
  const h = (min: number, address: string) => ({ at: new Date(now.getTime() - min * 60_000).toISOString(), address, domain: address.split("@")[1]! });
  check("egyetlen listás elutasítás nem állít le", !judgeListing([h(1, "info@a.hu")], 30, now).stop);
  check("két domain egy órán belül, 30 levélből nem állít le", !judgeListing([h(1, "info@a.hu"), h(5, "x@b.hu")], 30, now).stop);
  check("3 különböző domain egy órán belül → leállít", judgeListing([h(1, "info@a.hu"), h(5, "x@b.hu"), h(50, "y@c.hu")], 100, now).stop);
  check("3 domain, de az egyik több mint egy órája → nem állít le", !judgeListing([h(1, "info@a.hu"), h(5, "x@b.hu"), h(61, "y@c.hu")], 100, now).stop);
  check("a levelek ≥10%-a (2/20, két domain) → leállít", judgeListing([h(1, "a@gmail.com"), h(3, "b@freemail.hu")], 20, now).stop);
  check("12-08: 2/9 egy domainen (citromail saját listája) → nem állít le", !judgeListing([h(1, "a@citromail.hu"), h(3, "b@citromail.hu")], 9, now).stop);
  check("egy találat 1 levélből (100%) sem állít le egyedül", !judgeListing([h(1, "a@gmail.com")], 1, now).stop);
  check("9% (2/23) egy domainen → nem állít le", !judgeListing([h(1, "a@gmail.com"), h(3, "b@gmail.com")], 23, now).stop);
}

console.log("④ a gyűjtő és a szerver együtt lép");
{
  const col = rd("./replies-collect.mts");
  const pub = rd("../src/" + "server/public.ts");
  check("a szerver a diagnosztikából maga dönt, és a szabály-verziót minden válaszban visszaadja",
    /const blockKind = senderBlockKind\(status, diagnostic\)/.test(pub) && /senderBlock: blockKind !== null, blockKind/.test(pub) && /bounceRule: BOUNCE_RULE \}\);/.test(pub));
  check("a gyűjtő a diagnosztikát is beküldi, 200-as csomagokban",
    /diagnostic: b\.diagnostic/.test(col) && /i \+= BOUNCE_BATCH/.test(col) && /const BOUNCE_BATCH = 200/.test(col));
  check("régi szerverhez a feladó-tiltást visszatartja; új szabálynál egyszer újraolvassa a 14 napot",
    /b\.senderBlock && serverRule < BOUNCE_RULE\) heldBlocks\+\+/.test(col) && /const reread = serverRule >= BOUNCE_RULE && \(state\.bounceRule \?\? 1\) < BOUNCE_RULE/.test(col) && /bounceRule: ruleNow/.test(col));
  check("a platform-postafiók feladó-tiltását nem küldi be (nem a hideg sáv jele)", /b\.senderBlock && !coldLane\)/.test(col) && /collectEmail\(cold, "citoviso-replies-email-cold\.json", true\)/.test(col));
}

console.log("⑤ a hideg sáv tulaj-másolata óránkénti összesítő");
{
  const { ownViewLinksOf, digestMessage, ownCopyLine, OWN_COPY_DIGEST_HEADER } = await import("../src/outreach/ownCopyDigest.js");
  const TOK = "zk5fv80Z4mMGN6gbQCp45XgU";
  const text = `Terv: https://citoviso.com/p/tulip/${TOK}?sajat=1 kép: https://citoviso.com/p/${TOK}/kep.jpg?sajat=1 újra: https://citoviso.com/p/tulip/${TOK}?sajat=1 le: https://citoviso.com/p/${TOK}/unsubscribe`;
  check("a sor a saját nézés-linkeket viszi, kép és ismétlés nélkül", JSON.stringify(ownViewLinksOf(text)) === JSON.stringify([`https://citoviso.com/p/tulip/${TOK}?sajat=1`]), ownViewLinksOf(text));
  const lead = { to: "info@hotel.hu", audience: "platform" as const, lane: "cold" as const, subject: "Ez az Ön szállása? (Tulip)", text: "x" };
  const line = ownCopyLine({ ...lead, to: "tulaj@gmail.com", subject: "[Másolat → info@hotel.hu] x", text }, lead, new Date("2026-11-30T10:00:00Z"));
  check("a sor: tárgy, lead-cím, másolat-cím, link", line.subject === lead.subject && line.leadTo === "info@hotel.hu" && line.copyTo === "tulaj@gmail.com" && line.links.length === 1, line);
  const m = digestMessage("tulaj@gmail.com", [line, { ...line, at: "2026-11-30T10:40:00Z", leadTo: "b@x.hu" }]);
  check("az összesítő: platform sáv (nincs lane), egy levél a másolat-címre, jelölő fejléc, mindkét sor benne",
    m.lane === undefined && m.to === "tulaj@gmail.com" && m.headers?.[OWN_COPY_DIGEST_HEADER] === "1" && /2 hideg levél, 11:00–11:40/.test(m.subject) && m.text.includes("info@hotel.hu") && m.text.includes("b@x.hu") && m.text.includes("sajat=1"), m.subject);
  const se = rd("../src/email/sender.ts");
  const od = rd("./outreach-dispatch.mts");
  check("bekötés: a hideg másolat sorba kerül (nem levél), az összesítőről nincs másolat, a tick és a maintain üríti",
    /if \(copy && msg\.lane === "cold"\)[\s\S]{0,400}await queueOwnCopy\(ownCopyLine\(copy, msg\)\)/.test(se) && /isDigest \? null : pilotOwnViewCopy\(msg\)/.test(se)
      && (od.match(/await flushOwnCopyDigest\(\)/g) ?? []).length === 2);
}

if (failures) {
  console.error(`\n⛔ bounce-not-delivered-check: ${failures} bukás.`);
  process.exit(1);
}
console.log("\n✅ bounce-not-delivered-check: a nem kézbesült levél nem számít kiküldöttnek; a feladó-tiltás leállítja a hideg sávot.");
