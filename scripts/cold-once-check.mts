// ONE LEAD, ONE DAY, ONE COLD LETTER; ONE RESEND (coordinator 2026-12-01: „Nyugi-lak, Tiszakécske” got 131
// cold letters from 07:00 UTC, alternating nyugilak@gmail.hu and nyugilak@gmail.com — both bounce 5.1.1, and
// each was the other's „corrected” address). Proved without DB or network:
//   ① the loop, replayed on the decision functions the server runs (coldMailLog.ts + correctedAddress):
//      today's structure (.hu and .com both bounce) ends with 2 letters, on 2 days, the row finally held;
//      .hu bounces / .com delivers → 2 letters on 2 days, the second one stays sent; a sender-side spam
//      rejection gets one resend; a normal lead's resend (a label glued to the address) goes as before;
//   ② the one-letter-a-day guard: a lead and an address get at most one letter within 24 hours;
//   ③ a DSN answers its own letter: by Message-ID, else address + time; an old address's DSN after a later
//      letter does nothing; one DSN counts once; the returned original's Message-ID is read from the DSN;
//   ④ wiring: the guard sits inside the send's atomic claim (before sendMail), alerts the house, the dispatch
//      claim defers, the requeue paths and the queued resend obey the one-resend rule, the ingest carries the
//      Message-ID, the migration exists.
//
//   npx tsx scripts/cold-once-check.mts
import { readFileSync } from "node:fs";
import { recipientKey } from "../src/email/address.js";
import { correctedAddress } from "../src/outreach/bounceResend.js";
import { bounceLetter, COLD_DAY_MS, dayGuardReason, oneResendUsed, SPAM_MAILBOX_STATUS, type ColdLetter } from "../src/outreach/coldMailLog.js";
import { originalMessageId, parseBounce } from "../src/replies/bounce.js";

let failures = 0;
const check = (label: string, pass: boolean, detail?: unknown): void => {
  if (!pass) failures++;
  console.log(`  ${pass ? "✓" : "✗"} ${label}${pass || detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
};
const rd = (u: string): string => readFileSync(new URL(u, import.meta.url), "utf8");

// ── A replay of the server's chain on its own decision functions ─────────────────────────────────────────────
type Fate = "deliver" | "bounce" | "spam";
interface Sim {
  letters: ColdLetter[];
  row: { status: "queued" | "sent" | "held"; resend: boolean; to: string };
  sent: { at: Date; to: string }[];
  guardTrips: number;
}
/**
 * Every 2 minutes for `days` days: the dispatch claim (DISPATCH_DAY_FREE: no letter to the lead / address in
 * 24 h), dispatchOne's one-resend hold, the send claim's day guard, the letter; a DSN 1 minute later
 * (bounceLetter → markLetterBounced → one resend, or final). `extraDsns` replays stray / repeated DSNs.
 */
function simulate(raw: { email: string }, fate: (addr: string) => Fate, days: number, start = new Date("2026-12-01T07:00:00Z")): Sim {
  const leadId = "L";
  const s: Sim = { letters: [], row: { status: "queued", resend: false, to: raw.email }, sent: [], guardTrips: 0 };
  const dsns: { at: Date; address: string; messageId: string; spam: boolean }[] = [];
  const end = start.getTime() + days * 24 * 3600_000;
  for (let t = start.getTime(); t < end; t += 120_000) {
    const now = new Date(t);
    // DSNs that arrived by now (the collector runs every minute or two).
    for (const d of dsns.filter((x) => x.at <= now)) {
      dsns.splice(dsns.indexOf(d), 1);
      const m = bounceLetter(s.letters, d);
      if (m.kind !== "letter") continue;
      s.letters = s.letters.map((l) => (l.id === m.letter.id ? { ...l, bouncedAt: d.at } : l));
      if (s.row.status !== "sent") continue;
      if (oneResendUsed(s.letters, leadId)) {
        s.row = { ...s.row, status: "held" };
        continue;
      }
      const failedEver = new Set(s.letters.filter((l) => l.bouncedAt).map((l) => l.addressKey));
      const to = d.spam ? s.row.to : correctedAddress(d.address, raw, failedEver);
      s.row = to ? { status: "queued", resend: true, to } : { ...s.row, status: "held" };
    }
    if (s.row.status !== "queued") continue;
    const key = recipientKey(s.row.to);
    // dispatch claim: deferred while the day is not over
    if (s.letters.some((l) => now.getTime() - l.sentAt.getTime() < COLD_DAY_MS && (l.leadId === leadId || l.addressKey === key))) continue;
    // dispatchOne: a queued resend whose lead used its resend is final
    if (s.row.resend && oneResendUsed(s.letters, leadId)) {
      s.row = { ...s.row, status: "held" };
      continue;
    }
    // the send claim's hard guard
    if (dayGuardReason(s.letters, leadId, key, now)) {
      s.guardTrips++;
      continue;
    }
    const id = `m${s.letters.length}`;
    s.letters.push({ id, leadId, prospectId: "P", addressKey: key, messageId: `<${id}@getcitoviso.com>`, resend: s.letters.length > 0, sentAt: now, bouncedAt: null });
    s.sent.push({ at: now, to: s.row.to });
    s.row = { ...s.row, status: "sent" };
    const f = fate(s.row.to);
    if (f !== "deliver") dsns.push({ at: new Date(t + 60_000), address: s.row.to, messageId: `<${id}@getcitoviso.com>`, spam: f === "spam" });
  }
  return s;
}
const perDay = (sim: Sim): number => {
  const days = new Map<string, number>();
  for (const x of sim.sent) days.set(x.at.toISOString().slice(0, 10), (days.get(x.at.toISOString().slice(0, 10)) ?? 0) + 1);
  return Math.max(0, ...days.values());
};
const within24 = (sim: Sim): boolean => sim.sent.every((x, i) => sim.sent.every((y, j) => i === j || Math.abs(x.at.getTime() - y.at.getTime()) >= COLD_DAY_MS));

console.log("① a hurok (a 12-01-i szerkezet) és a többi újraküldés");
{
  const today = simulate({ email: "nyugilak@gmail.hu" }, () => "bounce", 5);
  check(".hu és .com is visszapattan (ma): 5 nap alatt összesen 2 levél (nem 131)", today.sent.length === 2, today.sent);
  check("…a két levél két címre ment: előbb .hu, aztán a javított .com", today.sent[0]?.to === "nyugilak@gmail.hu" && today.sent[1]?.to === "nyugilak@gmail.com", today.sent);
  check("…24 órán belül soha nincs két levél", within24(today));
  check("…a sor végül VÉGLEG tartva (held), nem kerül vissza", today.row.status === "held", today.row);
  check("…a küldés előtti őr nem is sült el (a kiküldő claim kivárta a napot)", today.guardTrips === 0, today.guardTrips);
  const fixed = simulate({ email: "nyugilak@gmail.hu" }, (a) => (a.endsWith("@gmail.hu") ? "bounce" : "deliver"), 5);
  check(".hu visszapattan, .com kézbesül: 2 levél, a második a .com-ra, a sor 'sent' marad", fixed.sent.length === 2 && fixed.sent[1]?.to === "nyugilak@gmail.com" && fixed.row.status === "sent", fixed);
  check("…a javított címre menő újraküldés a következő napon megy (24 órán belül nincs második)", within24(fixed) && perDay(fixed) === 1);
  const label = simulate({ email: "e-mailinfo@szucspihenohaz.hu" }, (a) => (a.startsWith("e-mail") ? "bounce" : "deliver"), 3);
  check("címkés cím (e-mailinfo@…): egy újraküldés a levágott címre, kézbesül", label.sent.length === 2 && label.sent[1]?.to === "info@szucspihenohaz.hu" && label.row.status === "sent", label.sent);
  const spam = simulate({ email: "kamavendeghaz@citromail.hu" }, () => "spam", 5);
  check("feladó-oldali spam-elutasítás ugyanarra a címre (Káma, 9 levél): 2 levél, aztán végleg tartva", spam.sent.length === 2 && spam.row.status === "held" && within24(spam), spam.sent);
  const ok = simulate({ email: "info@valipanzio.hu" }, () => "deliver", 3);
  check("kézbesülő levél: 1 levél, újraküldés nincs", ok.sent.length === 1 && ok.row.status === "sent");
  const none = simulate({ email: "pal.varbiro@gmail.comakt" }, () => "bounce", 3);
  check("nincs másik cím: 1 levél, a sor tartva", none.sent.length === 1 && none.row.status === "held", none.sent);
}

console.log("② napi egy levél leadre és címre");
{
  const t0 = new Date("2026-12-01T07:00:00Z");
  const L = (id: string, leadId: string, addr: string, minAgo: number, extra: Partial<ColdLetter> = {}): ColdLetter => ({
    id, leadId, prospectId: `p${id}`, addressKey: recipientKey(addr), messageId: null, resend: false, sentAt: new Date(t0.getTime() - minAgo * 60_000), bouncedAt: null, ...extra,
  });
  check("ugyanaz a lead 2 perce, másik címre → tiltva", dayGuardReason([L("a", "L", "x@gmail.hu", 2)], "L", recipientKey("x@gmail.com"), t0) !== null);
  check("ugyanaz a cím, másik lead 3 órája → tiltva", dayGuardReason([L("a", "M", "x@gmail.com", 180)], "L", recipientKey("x@gmail.com"), t0) !== null);
  check("plusz-címkés változat ugyanaz a cím → tiltva", dayGuardReason([L("a", "M", "X+tag@gmail.com", 10)], "L", recipientKey("x@gmail.com"), t0) !== null);
  check("23 óra 59 perce → még tiltva", dayGuardReason([L("a", "L", "x@gmail.com", 24 * 60 - 1)], "L", recipientKey("x@gmail.com"), t0) !== null);
  check("24 órája → mehet", dayGuardReason([L("a", "L", "x@gmail.com", 24 * 60)], "L", recipientKey("x@gmail.com"), t0) === null);
  check("más lead, más cím → mehet", dayGuardReason([L("a", "M", "y@gmail.com", 5)], "L", recipientKey("x@gmail.com"), t0) === null);
  check("egyszeri újraküldés: egy levél után még van", !oneResendUsed([L("a", "L", "x@a.hu", 60)], "L"));
  check("…két levél után elhasználva", oneResendUsed([L("a", "L", "x@a.hu", 3000), L("b", "L", "x@b.hu", 60)], "L"));
  // ADR-0555 (coordinator 12-03): a letter refused for our provider's IP (listing) spends no resend — the daily retry goes on.
  check("IP-tiltólistás elutasítás nem használja el az újraküldést (napi újrapróba)",
    !oneResendUsed([L("a", "L", "x@citromail.hu", 3000, { bouncedAt: new Date(), bounceStatus: "listing 5.7.1" }), L("b", "L", "x@citromail.hu", 60)], "L")
      && oneResendUsed([L("a", "L", "x@citromail.hu", 3000, { bouncedAt: new Date(), bounceStatus: "5.1.1" }), L("b", "L", "x@citromail.hu", 60)], "L"));
  {
    const br = rd("../src/outreach/bounceResend.ts");
    check("bekötés: listás elutasítás → VÁR (IP-tiltólista), napi újrapróba; késve olvasott spam-ítélet → a tulaj lapjára (TARTVA: újraküldés)",
      /b\.blockKind === "listing"\s*\? await requeueResend\(letter\.leadId, "gép", why, \{ holdNote: listingWaitNote/.test(br)
        && /late\s*\? await requeueResend\(letter\.leadId, "gép", why, \{ holdNote: `TARTVA: újraküldés/.test(br)
        && /export async function releaseListingWaits/.test(br) && /releaseListingWaits\(\)/.test(rd("./outreach-dispatch.mts")));
  }
  // ADR-0604 (owner 12-11): a letter from the fresh country box (Gmail spam) is resent the same day from the lane's box.
  check("friss fiókról ment, spam-jelölt levél: aznap mehet az újraküldés, és nem használja el az egyszerit",
    dayGuardReason([L("a", "L", "x@gmail.com", 30, { bounceStatus: SPAM_MAILBOX_STATUS })], "L", recipientKey("x@gmail.com"), t0) === null
      && !oneResendUsed([L("a", "L", "x@gmail.com", 3000, { bounceStatus: SPAM_MAILBOX_STATUS }), L("b", "L", "x@gmail.com", 60, { resend: false })], "L")
      && dayGuardReason([L("a", "L", "x@gmail.com", 30, { bounceStatus: SPAM_MAILBOX_STATUS }), L("b", "L", "x@gmail.com", 5)], "L", recipientKey("x@gmail.com"), t0) !== null);
  {
    // Owner 12-11: the replacement letter is no new send in the report — the replace path writes no stamp.
    const sb = rd("../src/outreach/sendBatch.ts");
    const path = sb.slice(sb.indexOf("  if (replace) {\n    try {"), sb.indexOf("// First-touch stamp (H1 funnel base)"));
    check("a friss fiókos levél pótlása (replaceSpamLetter) nem ír bélyeget: nincs email_sent_at / sent_at / status / ajánlat / variáns, a kiküldési sor érintetlen",
      path.length > 0 && !/email_sent_at|[^_]sent_at:|[^_]status:|stampOutreachOffer|recordSendVariants|outreach_dispatch/.test(path)
        && /if \(replace\) \{[\s\S]{0,200}bounce_status: SPAM_MAILBOX_REPLACED/.test(sb)
        && /if \(p\.emailSentAt && !replace\)/.test(sb));
    check("…a pótolt levél (spam-mailbox ok) sem tilt napi levelet és nem használja az egyszerit, a pótló resend-sor igen",
      dayGuardReason([L("a", "L", "x@gmail.com", 30, { bounceStatus: "spam-mailbox ok" })], "L", recipientKey("x@gmail.com"), t0) === null
        && oneResendUsed([L("a", "L", "x@gmail.com", 30, { bounceStatus: "spam-mailbox ok" }), L("b", "L", "x@gmail.com", 5, { resend: true })], "L"));
  }
  check("…egy resend-jelű levél után elhasználva", oneResendUsed([L("a", "L", "x@a.hu", 60, { resend: true })], "L"));
}

console.log("③ a DSN a saját levelére párosul, egyszer");
{
  const t0 = new Date("2026-12-01T07:00:00Z");
  const hu: ColdLetter = { id: "1", leadId: "L", prospectId: "P", addressKey: "nyugilak@gmail.hu", messageId: "<a1@getcitoviso.com>", resend: false, sentAt: t0, bouncedAt: null };
  const com: ColdLetter = { id: "2", leadId: "L", prospectId: "P", addressKey: "nyugilak@gmail.com", messageId: "<a2@getcitoviso.com>", resend: true, sentAt: new Date(t0.getTime() + 86_400_000), bouncedAt: null };
  check("Message-ID szerint a saját levele (kis-nagybetű mindegy)", bounceLetter([hu, com], { address: "nyugilak@gmail.com", at: new Date(com.sentAt.getTime() + 60_000), messageId: "<A2@getcitoviso.com>" }).kind === "letter");
  check("a régi .hu levél DSN-je a későbbi .com levél után → nem érinti (superseded)",
    bounceLetter([hu, com], { address: "nyugilak@gmail.hu", at: new Date(com.sentAt.getTime() + 60_000), messageId: "<a1@getcitoviso.com>" }).kind === "superseded");
  check("Message-ID nélkül cím + idő; régi cím a későbbi levél után → superseded",
    bounceLetter([{ ...hu, sentAt: new Date(com.sentAt.getTime() - 3600_000) }, com], { address: "nyugilak@gmail.hu", at: new Date(com.sentAt.getTime() + 60_000) }).kind === "superseded");
  check("ugyanaz a DSN másodszor (14 napos újraolvasás) → already", bounceLetter([{ ...hu, bouncedAt: t0 }], { address: "nyugilak@gmail.hu", at: new Date(t0.getTime() + 60_000) }).kind === "already");
  check("6 óránál régebbi levél Message-ID nélkül → nincs párja", bounceLetter([hu], { address: "nyugilak@gmail.hu", at: new Date(t0.getTime() + 7 * 3600_000) }).kind === "none");
  check("idegen Message-ID a cím másik levelére nem illeszt", bounceLetter([hu], { address: "nyugilak@gmail.hu", at: new Date(t0.getTime() + 60_000), messageId: "<zz@x.com>" }).kind === "none");
  const dsn =
    "From: Mail Delivery System <MAILER-DAEMON@x>\r\nMessage-ID: <dsn-own@mx.example>\r\nContent-Type: multipart/report; report-type=delivery-status; boundary=\"b\"\r\n\r\n--b\r\nContent-Type: message/delivery-status\r\n\r\nFinal-Recipient: rfc822; nyugilak@gmail.hu\r\nAction: failed\r\nStatus: 5.1.1\r\nDiagnostic-Code: smtp; 550 5.1.1 user unknown\r\n\r\n--b\r\nContent-Type: text/rfc822-headers\r\n\r\nFrom: Citoviso <x@getcitoviso.com>\r\nMessage-ID:\r\n <4dcb7b2a-d0ac-bf2e-0541-9c58102904dc@getcitoviso.com>\r\nSubject: Ez az Ön szállása?\r\n--b--\r\n";
  const b = parseBounce(dsn, t0);
  check("a DSN-ből a visszaküldött levél Message-ID-je jön (nem a DSN sajátja, a folytatósort is olvassa)", b?.messageId === "<4dcb7b2a-d0ac-bf2e-0541-9c58102904dc@getcitoviso.com>", b);
  check("visszaküldött fejléc nélkül nincs Message-ID", originalMessageId("Message-ID: <own@mx>\r\nStatus: 5.1.1\r\n") === null);
}

console.log("④ bekötés");
{
  const sb = rd("../src/outreach/sendBatch.ts");
  const ad = rd("../src/outreach/autoDispatch.ts");
  const br = rd("../src/outreach/bounceResend.ts");
  const cl = rd("../src/outreach/coldMailLog.ts");
  const claim = sb.slice(sb.indexOf("const claimed = await db.transaction()"), sb.indexOf("getEmailSender().send(msg)", sb.indexOf("const claimed = await db.transaction()")));
  check("a napi őr a küldés atomi claimjében, a bélyeg ELŐTT, lead-zárral", /hashtext\(\$\{`lead:\$\{p\.leadId\}`\}\)/.test(claim) && claim.indexOf("dayGuardReason(") > -1 && claim.indexOf("dayGuardReason(") < claim.indexOf('.set({ email_sent_at: now })'));
  check("a levél a claimben naplózódik (recordColdLetter), a Message-ID a küldés után, hibánál törlődik",
    /recordColdLetter\(trx,/.test(claim) && /setLetterMessageId\(claimed\.letterId, result\.id\)/.test(sb) && /dropColdLetter\(claimed\.letterId\)/.test(sb));
  check("őr-találat → ház-riasztás (SMS is), a levél nem megy", /reason === "day"\) \{\s*await alertDayGuard\(/.test(sb) && /tag: "cold-day-guard"[\s\S]{0,900}sms: true/.test(cl));
  check("a kiküldő claim kivárja a napot (DISPATCH_DAY_FREE_SQL)", /\.where\(DISPATCH_DAY_FREE_SQL\)/.test(ad));
  check("requeueResend: újra-sorolás csak egyszer (a visszavétel holdNote-tal marad)", /if \(!opts\.holdNote && \(await leadResendUsed\(leadId\)\)\) return \{ ok: false/.test(ad));
  check("sorban álló ÚJRAKÜLDÉS elhasznált újraküldésnél végleg tartva", /if \(opts\.resend && \(await leadResendUsed\(leadId\)\)\) \{\s*return \{ status: "held"/.test(ad));
  check("visszapattanás: elhasznált újraküldés → végleges tartás, minden valaha elbukott cím kizárva",
    /if \(await leadResendUsed\(p\.leadId\)\) \{\s*const r = await requeueResend\(p\.leadId, "gép", why, \{ holdNote: finalHoldNote/.test(br) && /bouncedAddressesOf\(p\.leadId\)/.test(br));
  check("cím- és feladó-oldali DSN is a saját levelére párosul (claimBouncedLetter mindkét ágon), a régi prospect-cím illesztés kivezetve",
    (br.match(/await claimBouncedLetter\(b[,)]/g) ?? []).length === 2 && !/recipientKeySql\("contact_email"\)/.test(br));
  check("feladó-oldali tiltás: elhasznált újraküldésnél végleg tartva", /\(await leadResendUsed\(letter\.leadId\)\)\s*\? await requeueResend\(letter\.leadId, "gép", why, \{ holdNote: finalHoldNote/.test(br));
  check("a gyűjtő és az ingest viszi a Message-ID-t", /messageId: b\.messageId \?\? null/.test(rd("../scripts/replies-collect.mts")) && /blockKind, messageId \}/.test(rd("../src/server/public.ts")));
  check("a 0172 migráció: cold_mail_log + visszatöltés", /CREATE TABLE IF NOT EXISTS cold_mail_log/.test(rd("../migrations/0172_cold_mail_log.sql")) && /'backfill'/.test(rd("../migrations/0172_cold_mail_log.sql")));
}

if (failures) {
  console.error(`\n✗ cold-once-check: ${failures} hiba`);
  process.exit(1);
}
console.log("\n✓ cold-once-check: egy lead, egy nap, egy levél; egy újraküldés; a DSN a saját levelére");
