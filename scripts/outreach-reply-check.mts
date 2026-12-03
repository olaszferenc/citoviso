// Válaszok a megkeresésekre (ADR-0339) — the reply pipeline's guard.
//
// What it pins down, each a MEASURED way the 2026-10-07 replies could have been lost or
// misattributed (contract: assets/design-refs/console/valaszok/README.md):
//   ① matchReply — only a sender we reached out to counts: a MineREAL number on the shared
//      modem is DROPPED, a message older than our first touch is DROPPED, a number shared by
//      two leads goes to the most recently contacted one; e-mail matches on the bare address.
//   ② assembleInbox — the real gammu shape of inbox ID 10+11: part 1's `TextDecoded` already
//      held the WHOLE message while its `Text` held only part 1, and part 2's `TextDecoded`
//      was EMPTY (the text only in `Text`, UCS-2 hex). Reading `TextDecoded` doubles the
//      message, reading it alone loses part 2 — `Text` first, once per part. The 8bit MMS
//      notification row (ID 9) is not a reply. A part that never arrives holds the message
//      back only for PART_WAIT_SEC, then it goes out `partial`.
//   ③ stripQuoted — the Gmail-HU quote header wraps its date onto the next line
//      („… ezt írta (időpont: 2026. okt. 7., Sze”): our own letter must not become the reply.
//   ④ the IMAP FETCH guard — anything but BODY.PEEK / RFC822.SIZE sets \Seen in the shared
//      mailbox; the reader must refuse it BEFORE a byte is sent.
//   ⑤ auto vs. manual — the Sent-folder automation marks an open reply 'postafiók', but never
//      over a manual „Visszavonás” (answer_undone_at) and never before the reply arrived.
//   ⑥ the dashboard block — under „Megválaszolatlan” an answered reply is hidden, EXCEPT the
//      one being looked at (?reply=<id>), or „Megválaszoltam” would pull the conversation and
//      its „Visszavonás” away under the operator's finger; 0 open → „mind megválaszolva”.
//   ⑦ answering — the pure rules (ADR-0340, src/replies/answerRules.ts): SMS parts at the
//      unicode edges (70 → 1, 71 → 2, 335 → 5, 336 → 6 = refused), and the owner's weekday
//      9–16 window holds for the answer too: Friday 16:30 → next Monday 09:00 Budapest.
//   ⑧ the answer's life — sendAnswer outside the window is only 'scheduled' (nothing goes
//      out); a queued SMS whose outbox row went 'sent' settles to 'sent' and marks the reply
//      answered BY THE OPERATOR and retires the used suggestion (after a „Visszavonás” it must
//      not stand there behind a one-tap „Elküldöm” again); a 'failed' outbox row leaves the
//      reply OPEN (→ „Újraküldés”).
//   ⑨ Poe's samples (owner 2026-11-28, 0162) — the suggestion standing at „Elküldöm” travels
//      onto the send row (the reply's own copy is still retired); the sample file marks a
//      rewritten answer, an unchanged one, and one without a suggestion; the fingerprint
//      round-trips through the file, and an unchanged fingerprint returns no items.
//   ⑩ every mailbox (owner 2026-11-30: a trialist's „töröljön a névsorából” answer to a price-gap
//      notice was dropped as „not a lead”) — classifyReply takes a PLATFORM contact (an address we
//      sent a system mail to) as the lead's reply, context 'platform'; an outreach match still wins
//      for an address we only reached by outreach; the same lead's address answering in the platform
//      mailbox is 'platform', in the cold lane's 'outreach'; a platform contact never matches an SMS
//      or a message older than our first mail. replyFolders reads Junk / filter folders / Trash, never
//      Sent / Drafts / templates; notAReply drops our cold domain and no-reply robots. A „Re:” to our
//      letter from ANOTHER address of the business belongs to the lead our letter went to.
//
//   npx tsx scripts/outreach-reply-check.mts            (the checks)
//   npx tsx scripts/outreach-reply-check.mts --self-test (each check must go RED on a broken input)
//
// ⑤ and ⑧ write own rows (source_key 'selftest:<uuid>', sms_outbox to an invalid number
// with a final status the relay never pulls) and delete them by id in `finally`; ⑧ runs
// on a SATURDAY clock, so neither sendAnswer nor the settle can put anything on the wire.
// Everything else is pure.

import { randomUUID } from "node:crypto";

import { businessDomains, classifyReply, matchReply, markAutoAnswered, AUTO_ANSWERER, type SentContact } from "../src/replies/store.js";
import { assembleInbox, PART_WAIT_SEC, type InboxRow } from "../src/replies/gammu.js";
import { stripQuoted } from "../src/replies/mime.js";
import { ImapReader, notAReply, replyFolders } from "../src/replies/imap.js";
import { repliesBlockHtml } from "../src/console/views.js";
import type { ReplyView, RepliesBlock } from "../src/replies/store.js";
import { db } from "../src/db/client.js";
import { answerTextError, nextWindowStart, smsParts, SMS_MAX_PARTS } from "../src/replies/answerRules.js";
import { sendAnswer, settleReplySends } from "../src/replies/answer.js";
import { MOCK_OUTREACH_WINDOW } from "../src/sms/sendWindow.js";
import { countryConfigSync } from "../src/country.js";
import { sentReplySamples, type SentReplySample } from "../src/replies/store.js";
import { renderSampleFile, sampleMarkOf, sampleVerdict } from "../src/replies/sampleFile.js";

const SELF_TEST = process.argv.includes("--self-test");

let failures = 0;
function check(label: string, ok: boolean, detail = ""): boolean {
  console.log(`${ok ? "  ✓" : "  ✗"} ${label}${ok || !detail ? "" : ` — ${detail}`}`);
  if (!ok) failures++;
  return ok;
}

/** UCS-2 BE hex, the way gammu stores `Text`. */
function ucs2(s: string): string {
  const b = Buffer.from(s, "utf16le");
  b.swap16();
  return b.toString("hex").toUpperCase();
}

// ---------- ① matcher ----------
const T0 = new Date("2026-10-06T09:00:00Z");
// ADR-0455: a contact carries its lead's country phone rules (loadSentContacts sets them).
const huRules = countryConfigSync("HU");
const contacts: SentContact[] = [
  { leadId: "L-old", prospectId: "P-old", firstSentAt: new Date("2026-09-01T09:00:00Z"), phone: "+36301112222", emails: [], phoneRules: huRules },
  { leadId: "L-new", prospectId: "P-new", firstSentAt: T0, phone: "+36301112222", emails: ["info@villa.example"], phoneRules: huRules },
  { leadId: "L-late", prospectId: "P-late", firstSentAt: new Date("2026-10-08T09:00:00Z"), phone: "+36309998888", emails: [], phoneRules: huRules },
];
function matcherCases(match: typeof matchReply): boolean[] {
  const at = "2026-10-07T10:00:00Z";
  return [
    check("① közös szám → a legutóbb megkeresett lead", match({ channel: "sms", from: "06 30 111 2222", receivedAt: at }, contacts)?.leadId === "L-new"),
    check("① ismeretlen (MineREAL) szám → eldobva", match({ channel: "sms", from: "+36205550000", receivedAt: at }, contacts) === null),
    check("① az első megkeresésnél korábbi üzenet → eldobva", match({ channel: "sms", from: "+36309998888", receivedAt: at }, contacts) === null),
    check(
      "① e-mail: a puszta cím számít (név + kisbetű)",
      match({ channel: "email", from: "Villa <INFO@villa.example>", receivedAt: at }, contacts)?.leadId === "L-new",
    ),
    check("① ismeretlen e-mail → eldobva", match({ channel: "email", from: "dmarc@google.com", receivedAt: at }, contacts) === null),
  ];
}

// ---------- ② gammu assembly (shape of the real inbox rows 9, 10, 11 — synthetic text) ----------
const P1 = "Üdvözlöm, érdeklődnék, mennyibe kerülne a weboldal, és van-e további ";
const P2 = "költsége az üzemeltetésnek? Köszönöm!";
const AT = 1791369778;
const realShape: InboxRow[] = [
  { id: 9, at: AT - 500000, sender: "+36301200971", udh: "0605040B840000", coding: "8bit", textDecoded: "", textHex: "000607BEAF84" },
  // Part 1: TextDecoded already carries BOTH parts, Text only part 1.
  { id: 10, at: AT, sender: "+36305550000", udh: "050003310201", coding: "Default_No_Compression", textDecoded: P1 + P2, textHex: ucs2(P1) },
  // Part 2: TextDecoded EMPTY, the text only in Text.
  { id: 11, at: AT, sender: "+36305550000", udh: "050003310202", coding: "Default_No_Compression", textDecoded: "", textHex: ucs2(P2) },
];
function assemblyCases(assemble: typeof assembleInbox): boolean[] {
  const out = assemble(realShape, AT + 60);
  const one = out.length === 1 ? out[0]! : null;
  const lost = assemble(realShape.slice(0, 2), AT + 60);
  const late = assemble(realShape.slice(0, 2), AT + PART_WAIT_SEC + 1);
  return [
    check("② a 10+11-es minta EGY üzenet (a 8bit MMS-értesítő nem válasz)", out.length === 1, `kapott: ${out.length} db`),
    check("② a szöveg pontosan a két rész, duplázás nélkül", one?.text === (P1 + P2).trim(), JSON.stringify(one?.text ?? null)),
    check("② a kulcs a legkisebb ID", one?.key === "sms:10", String(one?.key)),
    check("② hiányzó rész: a várakozási ablakon belül visszatartva", lost.length === 0, `kapott: ${lost.length} db`),
    check("② hiányzó rész: az ablak után partial-ként kimegy", late.length === 1 && late[0]!.partial, JSON.stringify(late)),
  ];
}

// ---------- ③ quoted text ----------
const GMAIL_HU =
  "Tisztelt Ferenc!\n\nKöszönjük, de nem kérünk honlapot.\n\nÜdv.\n\n" +
  "Villa Eszter <info@villa.example> ezt írta (időpont: 2026. okt. 7., Sze\n09:27):\n\n" +
  "> Tisztelt Villa Eszter! Átnéztük a nyilvánosan elérhető adatait.\n> https://villa-eszter.citoviso.com\n";
function quoteCases(strip: typeof stripQuoted): boolean[] {
  const s = strip(GMAIL_HU);
  return [
    check("③ Gmail-HU: a válasz saját szövege megmarad", s.startsWith("Tisztelt Ferenc!") && s.endsWith("Üdv."), JSON.stringify(s)),
    check("③ Gmail-HU: a mi levelünk (idézet + fejléc) levágva", !/ezt írta|citoviso\.com|Átnéztük/.test(s), JSON.stringify(s)),
  ];
}

// ---------- ④ FETCH guard ----------
async function rejects(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "";
  } catch (e) {
    return (e as Error).message;
  }
}
async function fetchCases(reader: Pick<ImapReader, "uidFetch">): Promise<boolean[]> {
  const res: boolean[] = [];
  for (const items of ["BODY[]", "BODY[HEADER.FIELDS (FROM)]", "RFC822", "RFC822.TEXT"]) {
    const m = await rejects(reader.uidFetch([1], items));
    res.push(check(`④ FETCH ${items} → a küldés ELŐTT elutasítva`, /BODY\.PEEK/.test(m), m || "nem dobott"));
  }
  // An allowed item gets past the guard and only then fails on the closed socket.
  for (const items of ["BODY.PEEK[]", "(UID RFC822.SIZE INTERNALDATE)"]) {
    const m = await rejects(reader.uidFetch([1], items));
    res.push(check(`④ FETCH ${items} → átengedve`, !/BODY\.PEEK/.test(m), m));
  }
  return res;
}

// ---------- ⑤ auto vs. manual (one own row in the dev DB) ----------
async function autoCases(markAuto: typeof markAutoAnswered): Promise<boolean[]> {
  // gate-subject-allow: any lead is only the FK target — its content is never read, the row is our own (deleted by id)
  const lead = await db.selectFrom("lead").select("id").limit(1).executeTakeFirst();
  if (!lead) return [check("⑤ van lead a dev DB-ben (FK-cél)", false)];
  const key = `selftest:${randomUUID()}`;
  const received = "2026-10-07T12:00:00.000Z";
  const row = await db
    .insertInto("outreach_reply")
    .values({ source_key: key, channel: "email", lead_id: lead.id, sender: "selftest@example.invalid", received_at: received, body: "önteszt" })
    .returning("id")
    .executeTakeFirstOrThrow();
  const state = () =>
    db.selectFrom("outreach_reply").select(["answered_at", "answered_by"]).where("id", "=", row.id).executeTakeFirstOrThrow();
  const res: boolean[] = [];
  try {
    await markAuto([{ key, at: "2026-10-07T11:00:00.000Z" }]);
    res.push(check("⑤ a válasz ELŐTT küldött levél nem jelöl", (await state()).answered_at === null));
    await db.updateTable("outreach_reply").set({ answer_undone_at: new Date() }).where("id", "=", row.id).execute();
    await markAuto([{ key, at: "2026-10-07T13:00:00.000Z" }]);
    res.push(check("⑤ kézi Visszavonás után az automatika NEM jelöl vissza", (await state()).answered_at === null));
    await db.updateTable("outreach_reply").set({ answer_undone_at: null }).where("id", "=", row.id).execute();
    await markAuto([{ key, at: "2026-10-07T13:00:00.000Z" }]);
    const s = await state();
    res.push(check(`⑤ nyitott válasz + utána küldött levél → „${AUTO_ANSWERER}”`, s.answered_at !== null && s.answered_by === AUTO_ANSWERER, JSON.stringify(s)));
  } finally {
    await db.deleteFrom("outreach_reply").where("id", "=", row.id).execute();
  }
  return res;
}

// ---------- ⑥ the dashboard block ----------
function view(id: string, answered: boolean, mins: number): ReplyView {
  return {
    id,
    channel: "sms",
    leadId: `lead-${id}`,
    leadName: `Szállás ${id}`,
    place: "Siófok",
    sender: "+36305550000",
    senderName: null,
    receivedAt: new Date(Date.UTC(2026, 9, 7, 10, mins)),
    subject: null,
    body: `válasz ${id}`,
    oursAt: null,
    oursSubject: null,
    oursText: "a mi üzenetünk",
    sentMms: true,
    sentSms: true,
    answeredAt: answered ? new Date(Date.UTC(2026, 9, 7, 11, 0)) : null,
    answeredBy: answered ? "Teszt Operátor" : null,
    suggestion: null,
    sends: [],
  };
}
const NOW = new Date(Date.UTC(2026, 9, 7, 12, 0));
function blockOf(replies: ReplyView[]): RepliesBlock {
  return { replies, open: replies.filter((r) => !r.answeredAt).length, total: replies.length, checked: { sms: NOW, email: NOW } };
}
const panelShown = (html: string, id: string) => new RegExp(`data-rep-p="${id}"(?! hidden)>`).test(html);
const rowHidden = (html: string, id: string) => new RegExp(`data-rep-id="${id}"[^>]*\\bhidden\\b`).test(html);
function blockCases(render: typeof repliesBlockHtml): boolean[] {
  const b = blockOf([view("a", false, 30), view("b", true, 20)]);
  const open = render(b, { filter: "open", reply: null }, "hu", NOW);
  const openSel = render(b, { filter: "open", reply: "b" }, "hu", NOW);
  const zero = render(blockOf([view("b", true, 20)]), { filter: "open", reply: null }, "hu", NOW);
  return [
    check("⑥ Megválaszolatlan: a nyitott látszik, és az ő beszélgetése nyílik", panelShown(open, "a") && !panelShown(open, "b")),
    check("⑥ Megválaszolatlan: a megválaszolt sor nem listázódik", !open.includes('data-rep-id="b"') || rowHidden(open, "b")),
    check("⑥ ?reply=<megválaszolt> a Megválaszolatlan szűrőn: a beszélgetés LÁTSZIK", panelShown(openSel, "b"), "a Visszavonás eltűnne"),
    check("⑥ a látható megválaszolt panelen ott a Visszavonás", /data-rep-p="b">[\s\S]*?\/replies\/b\/undo/.test(openSel)),
    check("⑥ 0 nyitott → „mind megválaszolva”", zero.includes("mind megválaszolva") && !zero.includes("0 megválaszolatlan")),
  ];
}

// ---------- ⑦ answering rules ----------
// Derived from the window itself: the hard-coded 16:30 / 09:00 went red when the window
// moved to 8–17 (2026-11-10) — 16:30 is now INSIDE it. October 2026 is CEST (UTC+2).
const CEST = 2;
const FRI_1630 = new Date(Date.UTC(2026, 9, 9, MOCK_OUTREACH_WINDOW.toHour - CEST, 30)); // Friday, 30 min after close
const MON_0900 = new Date(Date.UTC(2026, 9, 12, MOCK_OUTREACH_WINDOW.fromHour - CEST, 0)); // Monday, window opens
const TUE_1000 = new Date("2026-10-13T08:00:00Z"); // inside the window
function ruleCases(parts: typeof smsParts, next: typeof nextWindowStart): boolean[] {
  const p = (n: number) => parts("á".repeat(n));
  return [
    check("⑦ SMS 70 karakter → 1 rész", p(70) === 1, String(p(70))),
    check("⑦ SMS 71 karakter → 2 rész (67-es részek)", p(71) === 2, String(p(71))),
    check(`⑦ SMS 335 karakter → ${SMS_MAX_PARTS} rész`, p(335) === SMS_MAX_PARTS, String(p(335))),
    check(`⑦ SMS 336 karakter → ${SMS_MAX_PARTS + 1} rész`, p(336) === SMS_MAX_PARTS + 1, String(p(336))),
    check(`⑦ péntek zárás után → a következő hétfő ${MOCK_OUTREACH_WINDOW.fromHour}:00 (Budapest)`, next(FRI_1630).getTime() === MON_0900.getTime(), next(FRI_1630).toISOString()),
    check("⑦ ablakon belül → most", next(TUE_1000).getTime() === TUE_1000.getTime(), next(TUE_1000).toISOString()),
  ];
}

// ---------- ⑧ the answer's life (own rows in the dev DB, Saturday clock) ----------
const SAT_1000 = new Date("2026-10-10T08:00:00Z"); // Saturday 10:00 Budapest — window closed
async function sendCases(send: typeof sendAnswer, settle: typeof settleReplySends): Promise<boolean[]> {
  // gate-subject-allow: any lead is only the FK target — its content is never read, the rows are our own (deleted by id)
  const lead = await db.selectFrom("lead").select("id").limit(1).executeTakeFirst();
  if (!lead) return [check("⑧ van lead a dev DB-ben (FK-cél)", false)];
  const mk = () =>
    db
      .insertInto("outreach_reply")
      .values({ source_key: `selftest:${randomUUID()}`, channel: "sms", lead_id: lead.id, sender: "+3600000000", received_at: "2026-10-07T12:00:00.000Z", body: "önteszt" })
      .returning("id")
      .executeTakeFirstOrThrow();
  const [a, b, c] = [await mk(), await mk(), await mk()];
  const outbox: string[] = [];
  const res: boolean[] = [];
  try {
    await db.updateTable("outreach_reply").set({ suggestion_text: "Poe önteszt-javaslata", suggestion_by: "Poe", suggestion_at: new Date(), suggestion_basis: ["önteszt"] }).where("id", "=", a.id).execute();
    const out = await send(a.id, { text: "Köszönjük a választ! A Citoviso csapata" }, "Teszt Operátor", SAT_1000);
    const row = await db.selectFrom("outreach_reply_send").select(["status", "scheduled_for", "suggestion_text", "suggestion_by", "suggestion_basis"]).where("reply_id", "=", a.id).executeTakeFirst();
    res.push(
      check(
        "⑨ az „Elküldöm” a küldés sorára menti Poe akkori javaslatát (szöveg, szerző, alap)",
        row?.suggestion_text === "Poe önteszt-javaslata" && row?.suggestion_by === "Poe" && JSON.stringify(row?.suggestion_basis) === JSON.stringify(["önteszt"]),
        JSON.stringify(row),
      ),
    );
    res.push(
      check(
        "⑧ ablakon kívül (szombat) az „Elküldöm” csak sorba állít, hétfő ablaknyitásra",
        out.status === "scheduled" && row?.status === "scheduled" && new Date(row.scheduled_for as unknown as Date).getTime() === MON_0900.getTime(),
        JSON.stringify({ out: out.status, row }),
      ),
    );
    const tooLong = await send(c.id, { text: "á".repeat(336) }, "Teszt Operátor", SAT_1000);
    res.push(check(`⑧ ${SMS_MAX_PARTS} résznél hosszabb SMS: elutasítva, sor nélkül`, !tooLong.ok && tooLong.message === answerTextError("sms", "á".repeat(336))));

    // Queued SMS whose outbox row settled: one 'sent', one 'failed'. b carries a suggestion.
    await db.updateTable("outreach_reply").set({ suggestion_text: "önteszt-javaslat", suggestion_by: "Poe", suggestion_at: new Date() }).where("id", "=", b.id).execute();
    for (const [reply, status] of [[b.id, "sent"], [c.id, "failed"]] as const) {
      const o = await db
        .insertInto("sms_outbox")
        .values({ to_phone: "+3600000000", body: "önteszt", status, sent_at: status === "sent" ? new Date() : null, last_error: status === "failed" ? "önteszt-hiba" : null })
        .returning("id")
        .executeTakeFirstOrThrow();
      outbox.push(o.id);
      await db
        .insertInto("outreach_reply_send")
        .values({ reply_id: reply, channel: "sms", to_addr: "+3600000000", body: "önteszt", status: "queued", sent_by: "Teszt Operátor", parts: 1, sms_outbox_id: o.id })
        .execute();
    }
    await settle(SAT_1000);
    const st = (id: string) =>
      Promise.all([
        db.selectFrom("outreach_reply").select(["answered_at", "answered_by"]).where("id", "=", id).executeTakeFirstOrThrow(),
        db.selectFrom("outreach_reply_send").select("status").where("reply_id", "=", id).orderBy("created_at", "desc").executeTakeFirst(),
      ]);
    const [rb, sb] = await st(b.id);
    const [rc, sc] = await st(c.id);
    const [ra, sa] = await st(a.id);
    res.push(check("⑧ queued → az outbox 'sent' → a küldés 'sent', a válasz megválaszolva AZ OPERÁTOR nevével", sb?.status === "sent" && rb.answered_by === "Teszt Operátor", JSON.stringify({ rb, sb })));
    const sugB = await db.selectFrom("outreach_reply").select("suggestion_text").where("id", "=", b.id).executeTakeFirstOrThrow();
    res.push(check("⑧ a kiment válasz javaslata visszavonás után nem küldhető újra egy koppintással (törölve)", sugB.suggestion_text === null, JSON.stringify(sugB)));
    res.push(check("⑧ queued → az outbox 'failed' → a küldés 'failed', a válasz NYITVA marad", sc?.status === "failed" && rc.answered_at === null, JSON.stringify({ rc, sc })));
    res.push(check("⑧ a sorba állított (scheduled) az ablakon kívül nem megy ki", sa?.status === "scheduled" && ra.answered_at === null, JSON.stringify({ ra, sa })));
  } finally {
    await db.deleteFrom("outreach_reply").where("id", "in", [a.id, b.id, c.id]).execute();
    if (outbox.length) await db.deleteFrom("sms_outbox").where("id", "in", outbox).execute();
  }
  return res;
}

function sampleCases(render: typeof renderSampleFile): boolean[] {
  const base: SentReplySample = {
    replyId: "00000000-0000-0000-0000-000000000001",
    lead: "Minta Panzió",
    channel: "email",
    lang: "hu",
    incoming: "Érdekelne, csütörtökön hívjanak.",
    receivedAt: "2026-11-28T07:41:00.000Z",
    sentSubject: "Re: Ez az Ön szállása?",
    sentBody: "Tisztelt Úr!\n\nCsütörtökön hívjuk.\n\nÜdvözlettel,\nCitoviso",
    sentAt: "2026-11-28T09:00:00.000Z",
    sentBy: "Teszt Operátor",
    suggestion: { text: "Tisztelt Úr!\n\nCsütörtökön hívjuk, és mindent írásban rögzítünk.\n\nÜdvözlettel,\nCitoviso", subject: "Re: Ez az Ön szállása?", by: "Poe", basis: ["beszélgetés"] },
  };
  const same: SentReplySample = { ...base, replyId: "00000000-0000-0000-0000-000000000002", suggestion: { ...base.suggestion!, text: "Tisztelt Úr!\n\nCsütörtökön   hívjuk.\nÜdvözlettel,\nCitoviso" } };
  const none: SentReplySample = { ...base, replyId: "00000000-0000-0000-0000-000000000003", suggestion: null };
  const md = render("7:2026-11-28 09:00:00+00", [base, same, none]);
  return [
    check("⑨ átírt / változatlan (csak sortörés) / javaslat nélküli", sampleVerdict(base) === "rewritten" && sampleVerdict(same) === "unchanged" && sampleVerdict(none) === "no-suggestion"),
    check("⑨ a fájl az átírtnál mindkét szöveget mutatja, és jelzi az átírást", md.includes("ÁTÍRTA") && md.includes("mindent írásban rögzítünk") && md.includes("> Csütörtökön hívjuk.")),
    check("⑨ az ujjlenyomat a fájl első sorából visszaolvasható", sampleMarkOf(md) === "7:2026-11-28 09:00:00+00"),
    check("⑨ összesítő: 1 átírva · 1 változatlanul · 1 javaslat nélkül", md.includes("átírva 1 · változatlanul 1 · javaslat nélkül 1")),
  ];
}

async function sampleFeedCases(feed: typeof sentReplySamples): Promise<boolean[]> {
  const first = await feed(null, 3);
  const again = await feed(first.mark, 3);
  return [
    check("⑨ jel nélkül tételeket ad (legfeljebb a kért számút)", Array.isArray(first.items) && first.items.length <= 3),
    check("⑨ változatlan ujjlenyomatra nincs tétel (a percenkénti hívás nem viszi a 50 mintát)", again.items === null && again.mark === first.mark),
  ];
}

// ---------- ⑩ every mailbox ----------
function mailboxCases(classify: typeof classifyReply, folders: typeof replyFolders, robot: typeof notAReply): boolean[] {
  const at = (iso: string) => new Date(iso);
  const outreach: SentContact[] = [
    { leadId: "L-cold", prospectId: "P-cold", firstSentAt: at("2026-11-01T08:00:00Z"), phone: null, emails: ["cold@example.com"] },
    { leadId: "L-conv", prospectId: "P-conv", firstSentAt: at("2026-10-01T08:00:00Z"), phone: null, emails: ["conv@example.com"] },
  ];
  const platform: SentContact[] = [
    { leadId: "L-trial", prospectId: "P-trial", firstSentAt: at("2026-11-16T09:33:00Z"), phone: null, emails: ["trialist@example.com"], tenantId: "T-trial" },
    { leadId: "L-conv", prospectId: "P-conv", firstSentAt: at("2026-11-10T08:00:00Z"), phone: null, emails: ["conv@example.com"], tenantId: "T-conv" },
  ];
  const r = (from: string, when: string, extra: Partial<{ channel: "email" | "sms"; coldLane: boolean; to: string[] }> = {}) =>
    classify({ channel: extra.channel ?? "email", from, receivedAt: when, coldLane: extra.coldLane, ours: extra.to ? { to: extra.to } : null }, outreach, platform);
  const trial = r("Erika <Trialist@Example.com>", "2026-11-30T11:14:00Z");
  const early = r("trialist@example.com", "2026-11-15T11:14:00Z");
  const sms = r("trialist@example.com", "2026-11-30T11:14:00Z", { channel: "sms" });
  const cold = r("cold@example.com", "2026-11-30T11:14:00Z");
  const convPlat = r("conv@example.com", "2026-11-30T11:14:00Z");
  const convCold = r("conv@example.com", "2026-11-30T11:14:00Z", { coldLane: true });
  const stranger = r("someone@example.com", "2026-11-30T11:14:00Z");
  // The business answering OUR letter from another address: the letter's recipient decides.
  const forwarded = r("colleague@example.org", "2026-11-30T11:14:00Z", { to: ["box@citoviso.com", "cold@example.com"] });
  const ownOnly = r("colleague@example.org", "2026-11-30T11:14:00Z", { to: ["box@citoviso.com"] });
  const list = folders(
    [
      { name: "INBOX", flags: "\\HasNoChildren" },
      { name: "Piszkozat", flags: "\\Noinferiors \\Drafts" },
      { name: "Sablonok", flags: "\\Noinferiors" },
      { name: "Elk&APw-ld&APY-tt", flags: "\\Noinferiors \\Sent" },
      { name: "K&AOk-retlen lev&AOk-l", flags: "\\Noinferiors \\Junk" },
      { name: "Kuka", flags: "\\HasNoChildren \\Trash" },
      { name: "Notification", flags: "\\HasNoChildren" },
      { name: "Newsletter", flags: "\\HasNoChildren" },
      { name: "[Gmail]", flags: "\\Noselect" },
    ],
    "Elk&APw-ld&APY-tt",
  );
  const me = { user: "box@citoviso.com" };
  return [
    check("⑩ a próba címéről jött levél a lead válasza, „platform” jelöléssel", trial?.contact.leadId === "L-trial" && trial.context === "platform" && trial.contact.tenantId === "T-trial"),
    check("⑩ az első rendszerlevelünk előtti levél nem válasz", early === null),
    check("⑩ platform-címre SMS-t nem párosítunk", sms === null),
    check("⑩ csak megkeresett cím: „outreach”, mint eddig", cold?.contact.leadId === "L-cold" && cold.context === "outreach"),
    check("⑩ ugyanaz a lead: platform-postafiókban „platform”, a hideg sávéban „outreach”", convPlat?.context === "platform" && convPlat.contact.leadId === "L-conv" && convCold?.context === "outreach"),
    check("⑩ ismeretlen feladó: nincs találat", stranger === null),
    check("⑩ más címről jött „Re:” a levelünkre: a levelünk címzettje dönt (a saját címünk soha)", forwarded?.contact.leadId === "L-cold" && forwarded.context === "outreach" && ownOnly === null),
    check("⑩ mappák: INBOX elöl, Kéretlen + Kuka + szűrő-mappák igen; Elküldött, Piszkozat, Sablonok, Noselect nem", JSON.stringify(list) === JSON.stringify(["INBOX", "K&AOk-retlen lev&AOk-l", "Kuka", "Notification", "Newsletter"]), JSON.stringify(list)),
    check("⑩ robot és saját hideg domain nem válasz; egy ember igen", robot("noreply@booking.com", "x", false, me) && robot("ajanlat@getcitoviso.com", "x", false, me) && robot("do-not-reply@x.hu", "x", false, me) && !robot("gallyas@gmail.com", "Re: x", false, me)),
  ];
}

// ⑪ ADR-0555 (12-03, Pension Perišić: our letter to kontakt@pension-perisic.de, the answer from @perisic.com — the lead's own
// website — with no In-Reply-To the Sent folder knew): a reply naming one of our cold letters' Message-ID, or sent from one of
// the lead's OWN domains (never a freemail one), is that lead's.
function refDomainCases(classify: typeof classifyReply): boolean[] {
  const at = (iso: string) => new Date(iso);
  const outreach: SentContact[] = [
    { leadId: "L-per", prospectId: "P-per", firstSentAt: at("2026-12-01T08:00:00Z"), phone: null, emails: ["kontakt@pension-perisic.de"], domains: businessDomains(["kontakt@pension-perisic.de"], "http://www.perisic.com/") },
    { leadId: "L-gm", prospectId: "P-gm", firstSentAt: at("2026-12-01T08:00:00Z"), phone: null, emails: ["vila@gmail.com"], domains: businessDomains(["vila@gmail.com"], "https://www.booking.com/hotel/hr/vila.html") },
    { leadId: "L-ref", prospectId: "P-ref", firstSentAt: at("2026-12-01T08:00:00Z"), phone: null, emails: ["info@ref.hr"] },
  ];
  const byRef = new Map([["abc123@getcitoviso.com", "L-ref"]]);
  const r = (from: string, refs: string[] = [], when = "2026-12-02T17:43:00Z") =>
    classify({ channel: "email", from, receivedAt: when, coldLane: true, ours: null, refs }, outreach, [], byRef);
  const per = r("Ana Kovačić <ana.kovacic@perisic.com>");
  const ref = r("someone@elsewhere.hr", ["<ABC123@getcitoviso.com>"]);
  const freemail = r("masik@gmail.com");
  const portal = r("noreply-x@booking.com");
  const early = r("ana@perisic.com", [], "2026-11-30T10:00:00Z");
  return [
    check("⑪ a lead saját honlapjának domainjéről jött válasz a leadé", per?.contact.leadId === "L-per" && per.context === "outreach"),
    check("⑪ a válasz References/In-Reply-To-ja a hideg levelünk Message-ID-je → annak a leadje", ref?.contact.leadId === "L-ref"),
    check("⑪ freemail-domain soha nem domain-egyezés", freemail === null),
    check("⑪ portál-honlap (booking.com) nem a lead domainje", portal === null),
    check("⑪ az első levelünk előtti levél nem válasz", early === null),
  ];
}

// ---------- run ----------
async function runAll(): Promise<void> {
  matcherCases(matchReply);
  refDomainCases(classifyReply);
  assemblyCases(assembleInbox);
  quoteCases(stripQuoted);
  await fetchCases(new ImapReader({ host: "imap.invalid", user: "x", pass: "x" } as never));
  await autoCases(markAutoAnswered);
  blockCases(repliesBlockHtml);
  ruleCases(smsParts, nextWindowStart);
  await sendCases(sendAnswer, settleReplySends);
  sampleCases(renderSampleFile);
  await sampleFeedCases(sentReplySamples);
  mailboxCases(classifyReply, replyFolders, notAReply);
}

/** Every family must go RED on a deliberately broken implementation. */
async function selfTest(): Promise<void> {
  const reds: [string, () => Promise<boolean[]> | boolean[]][] = [
    // First-match instead of most-recent, and no first-touch cut-off.
    ["①", () => matcherCases((r, cs) => cs.find((c) => c.phone && c.phone.slice(-7) === r.from.replace(/\D/g, "").slice(-7)) ?? null)],
    // TextDecoded-first reading: the real shape doubles part 2.
    ["②", () => assemblyCases((rows, now) => assembleInbox(rows.map((r) => (r.textDecoded ? { ...r, textHex: "" } : r)), now))],
    ["③", () => quoteCases((t) => t.trim())],
    ["④", () => fetchCases({ uidFetch: async () => [] })],
    ["⑤", () => autoCases(async () => 0)],
    // A filter that hides every answered reply, the selected one too.
    // 70-char parts everywhere, and „tomorrow 9:00” even on a weekend.
    [
      "⑦",
      () =>
        ruleCases(
          (t) => Math.ceil([...t].length / 70),
          (now) => new Date(now.getTime() + 86_400_000 - ((now.getTime() + 2 * 3_600_000) % 86_400_000) + 7 * 3_600_000),
        ),
    ],
    // A send that ignores the window (reports 'sent', stores nothing), and a settle that never runs.
    ["⑧", () => sendCases(async () => ({ ok: true, status: "sent", message: "" }), async () => {})],
    // A renderer that hides the rewrite (never shows Poe's text), and a feed that always resends.
    ["⑨ minta", () => sampleCases((m, items) => renderSampleFile(m, items.map((i) => ({ ...i, suggestion: null }))))],
    ["⑨ jel", () => sampleFeedCases(async (_m, n) => sentReplySamples(null, n))],
    // The old matcher (outreach only, platform dropped), a folder list of INBOX alone, and the old robot rule.
    ["⑩", () => mailboxCases((r, o) => { const c = matchReply(r, o); return c ? { contact: c, context: "outreach" } : null; }, () => ["INBOX"], (a, s, au, c) => au || a.toLowerCase().endsWith("@citoviso.com") || a.toLowerCase() === c.user)],
    // Platform matching kept, but the sender alone decides (no recipient of our letter).
    ["⑩ címzett", () => mailboxCases((r, o, p) => classifyReply({ ...r, ours: null }, o, p), replyFolders, notAReply)],
    // The old classifier: the sender and our letter's recipient only — no Message-ID, no lead domain.
    ["⑪", () => refDomainCases((r, o, p) => classifyReply(r, o.map((c) => ({ ...c, domains: [] })), p))],
    ["⑥", () => blockCases((b, q, lang, now) => repliesBlockHtml({ ...b, replies: q.filter === "open" ? b.replies.filter((r) => !r.answeredAt) : b.replies }, q, lang, now))],
  ];
  for (const [fam, run] of reds) {
    const before = failures;
    console.log(`önteszt ${fam} (rontott változat — PIROS kell):`);
    const results = await run();
    const red = results.some((ok) => !ok);
    failures = before;
    check(`önteszt ${fam}: a rontott változat PIROSRA megy`, red);
  }
  console.log("valódi futás:");
  await runAll();
}

try {
  if (SELF_TEST) await selfTest();
  else await runAll();
} finally {
  await db.destroy();
}
if (failures) {
  console.error(`\n⛔ outreach-reply-check${SELF_TEST ? " --self-test" : ""}: ${failures} bukás`);
  process.exit(1);
}
console.log(`\n✅ outreach-reply-check${SELF_TEST ? " --self-test" : ""}: zöld`);
