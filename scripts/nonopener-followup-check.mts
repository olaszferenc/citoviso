// ADR-0442 — the NON-OPENER FOLLOW-UP letter (src/email/nonOpenerEmail.ts,
// src/outreach/nonOpenerFollowup.ts). What this proves, each leg a way the letter could break the
// owner's approval (assets/design-refs/console/nem-nyito-level/README.md) or a rule:
//   ① the letter: subject "<name> – közvetlen foglalás / érdeklődés"; the visible From and the
//      signature are the configured PERSON, never "Citoviso"; the hidden preview text is EXACTLY
//      the letter's own first lines (salutation + first sentence — no marketing line); the IMAGE
//      comes before the salutation; the link carries `?f`; 1 vs 2 plans and trial / no trial pick
//      the right sentence and button; the §C gate passes the gated (plain-link) letter;
//   ② the target selection: a lead mailed > 14 days ago who never opened is a target; a recent
//      Viber/MMS send (the LAST outreach on any channel) makes it too recent; a human view
//      excludes it, a bot view does not; a reply, a withdrawn dispatch, an unsubscribe, a twin on
//      the same address — each excludes; the trial-campaign letter does NOT (owner 11-12), but a
//      recent one counts as the last touch; a lead never mailed is
//      not listed at all;
//   ③ ONE SHOT + pace: no sender name → nothing sent; outside the weekday window nothing is
//      claimed; inside, the letter goes once (From = the person, `?f` link, the image attached),
//      a second run sends nothing; a failed send releases the claim; daily cap 0 → the tick
//      sends nothing; an open that lands after the list was read stops the send;
//   ④ the measurement: `?f` → open_via 'followup' → the report credits "followup", sure.
//   ⑤ measured apart from the first outreach (owner 2026-11-13): the first round is cut at the
//      letter; the follow-up round („Újrakeresés”) holds only the letter's leads, timed by the
//      letter, with only what came after it; the dashboard tile counts the same.
//   ⑥ the plan and the address (owner 2026-12-08): only a plan the OWNER approved (his yes on this file), never a
//      retired template, a FLAG still holds; an address our cold letter reached is not held for a missing proof (a
//      bounced one is); leads held by a cheap gate do not spend the tick's bounded walk.
//
// The dev DB is SHARED: every row is this run's own (stamped names, example.invalid addresses)
// and deleted in `finally`; nothing leaves the machine — the mailer is an injected recorder, and
// the run REFUSES unless EMAIL_PROVIDER is mock.
//
// --self-test: the pure letter legs are fed SABOTAGED letters (a marketing preheader, "Citoviso"
// as the From, the cold subject, the image after the greeting) and must go red.
//
// Run: EMAIL_PROVIDER=mock npx tsx scripts/nonopener-followup-check.mts

import { rmSync, statSync, writeFileSync } from "node:fs";
import { sql } from "kysely";
import { config } from "../src/config.js";
import { LEAD_COUNTRY_SQL } from "../src/db/leadCountrySql.js";
import { db } from "../src/db/client.js";
import { foldFollowupCell } from "../src/console/openChannels.js";
import { attributeOpen, loadProspectFacts, reportPeriod } from "../src/console/reportData.js";
import { nonOpenerHtmlFor, renderNonOpenerLetter, type NonOpenerLetter, type NonOpenerLetterInput } from "../src/email/nonOpenerEmail.js";
import type { EmailMessage, EmailSender } from "../src/email/sender.js";
import { prepareMailLang } from "../src/i18n/mail.js";
import {
  listNonOpenerCandidates,
  runNonOpenerFollowups,
  sendNonOpenerFollowup,
  walkFromCursor,
  type NonOpenerCandidate,
} from "../src/outreach/nonOpenerFollowup.js";
import { openViaFromTag, tagLink } from "../src/outreach/openVia.js";
import { contradictionHold } from "../src/scraper/contactEvidence.js";
import { checkOutreachDraft } from "../src/outreach/outreachCheck.js";
import { isEmailSuppressed, suppressedEmailKeys } from "../src/outreach/sendBatch.js";
import { isPhoneSuppressed, suppressedPhones } from "../src/outreach/sendOutreachSms.js";
import { leadPhoneE164 } from "../src/outreach/leadClock.js";
import { recipientKey } from "../src/email/address.js";

const SELF_TEST = process.argv.includes("--self-test");
if (config.emailProvider !== "mock") {
  console.error(
    `⛔ nonopener-followup-check: EMAIL_PROVIDER=${config.emailProvider} — az őr csak mock szállítóval fut. ` +
      `Futtasd: EMAIL_PROVIDER=mock npx tsx scripts/nonopener-followup-check.mts`,
  );
  process.exit(1);
}

let failures = 0;
const failed: string[] = [];
const check = (label: string, pass: boolean, detail = ""): void => {
  if (pass) console.log(`  ✓ ${label}`);
  else {
    failures++;
    failed.push(label);
    console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`);
  }
};

const PERSON = "Próba Ferenc";
const lang = "hu";
await prepareMailLang(lang);

// ── ① the letter ──────────────────────────────────────────────────────────────
console.log("① a levél");
// ADR-0578 (owner 2026-12-06): the lead link carries its code — the bare host is refused by the §C gate.
const baseLink = "https://lido-villa.citoviso.com/Xk3mintatokenmintatoken0";
const sample = (o: Partial<NonOpenerLetterInput> = {}): NonOpenerLetterInput => ({
  lang,
  leadName: "Lidó Wellness és Bor Villa",
  planCount: 2,
  trialDays: 14,
  senderName: PERSON,
  cold: {
    priceList: "4 880",
    priceOffer: "3 660",
    percent: "25",
    sigCo: "citoviso.com",
    sigMail: "info@citoviso.com",
    fine: "A kedvezmény az első díjra szól, a hosszabbítás már listaáras.",
    unsubTxt: "Ha nem szeretne több megkeresést kapni tőlünk, egy kattintással leiratkozhat:",
    legal: "Ezt a levelet azért kapta, mert vállalkozása nyilvánosan elérhető adatai alapján úgy láttuk, a szolgáltatásunk hasznos lehet Önnek (jogos érdek — Grt. 6. § / GDPR 6. cikk (1) f)). Adatkezelési tájékoztató:",
    identity: "A megkeresés küldője: Minta Kft. · 1000 Budapest, Minta utca 1. · cégjegyzékszám: 01-09-000000",
  },
  links: { cta: tagLink(baseLink, "f"), unsub: "https://lido-villa.citoviso.com/p/x/tok/unsubscribe", privacy: "https://citoviso.com/privacy" },
  ...o,
});

function letterLegs(l: NonOpenerLetter, html: string, tag: string): void {
  const name = "Lidó Wellness és Bor Villa";
  check(`${tag}: tárgy = „<név> – közvetlen foglalás / érdeklődés”`, l.subject === `${name} – közvetlen foglalás / érdeklődés`, l.subject);
  check(`${tag}: a látható feladó személynév, nem „Citoviso”`, l.fromName === PERSON && !/citoviso/i.test(l.fromName), l.fromName);
  check(`${tag}: az aláírásban ugyanez a név`, l.parts.sigName === PERSON && l.body.includes(`Üdvözlettel,\n${PERSON}`));
  check(
    `${tag}: az előnézet PONTOSAN a levél első sorai (megszólítás + első mondat), reklámsor nincs`,
    l.preheader === `${l.parts.greet} ${l.parts.p1}` && l.body.startsWith(`${l.parts.greet}\n\n${l.parts.p1}`),
    l.preheader.slice(0, 80),
  );
  const img = html.indexOf("<img");
  const greet = html.lastIndexOf(l.parts.greet);
  check(`${tag}: a KÉP a megszólítás ELŐTT áll`, img > 0 && greet > img, `img@${img} greet@${greet}`);
  check(`${tag}: a link ?f jellel megy (gomb + nyers URL + szöveg)`, html.includes(`href="${baseLink}?f"`) && l.body.includes(`${baseLink}?f`));
}

{
  const l = renderNonOpenerLetter(sample());
  const html = nonOpenerHtmlFor(l, "cid:hero-terv", "Citoviso");
  if (SELF_TEST) {
    // Sabotage: what the owner rejected or what the plan forbids.
    const bad: NonOpenerLetter = {
      ...l,
      subject: "Lidó Wellness és Bor Villa – 2 honlap-terv",
      fromName: "Citoviso",
      preheader: "Vendégei közvetlenül Önnél foglalhatnának. Készítettünk Önnek 2 honlaptervet.",
    };
    const badHtml = html.replace(/<tr><td style="padding:16px 20px 0"><a [\s\S]*?<\/td><\/tr>/, "") + `<img src="cid:hero-terv">`;
    letterLegs(bad, badHtml, "① szabotázs");
  } else {
    letterLegs(l, html, "① 2 terv, próbával");
    check("① 2 terv → „2 honlaptervet … 14 napig ingyen” + „Megnézem a terveket” + kép-sor", l.parts.p2.includes("2 honlaptervet, amit 14 napig ingyen") && l.parts.cta === "Megnézem a terveket" && !!l.parts.planNote);
    const one = renderNonOpenerLetter(sample({ planCount: 1, trialDays: null }));
    check("① 1 terv, próba nélkül → „egy honlaptervet.”, a próbáról egy szó sem, „Megnézem a tervet”", one.parts.p2.endsWith("egy honlaptervet.") && !one.body.includes("napig") && one.parts.cta === "Megnézem a tervet" && !one.parts.planNote, one.parts.p2);
    const gateLetter = renderNonOpenerLetter(sample({ links: { ...sample().links, cta: baseLink } }));
    const g = checkOutreachDraft(gateLetter, "Lidó Wellness és Bor Villa", lang, { country: "HU", approved: true });
    check("① a §C kapu átengedi a kapuzott (jel nélküli) levelet", g.verdict === "PASS", g.reasons.join(" · "));
  }
}

// ── ④ measurement (pure) ─────────────────────────────────────────────────────
if (!SELF_TEST) {
  console.log("④ mérés");
  check("④ ?f → open_via 'followup'", openViaFromTag("f") === "followup");
  const a = attributeOpen(new Date(), "followup", null, { email: new Date(Date.now() - 86_400_000 * 20) });
  check("④ a riport a „followup” forrásnak tulajdonítja, biztosként", a.source === "followup" && a.sure);
}

// ── ② ③ DB legs ──────────────────────────────────────────────────────────────
const stamp = Date.now().toString(36);
const leads: string[] = [];
const prospects: string[] = [];
const files: string[] = [];
let defId: string | null = null;
let runId: string | null = null;
const HERO = "assets/design-refs/console/outreach-mail/hero.png";
const WEEKDAY = new Date("2026-11-18T10:00:00+01:00"); // Wednesday 10:00 Budapest
const SATURDAY = new Date("2026-11-21T10:00:00+01:00");
const daysAgo = (n: number): Date => new Date(WEEKDAY.getTime() - n * 86_400_000);

async function fixture(tag: string, o: { email?: string | null; sentAt?: Date; unsubscribed?: boolean; inputs?: Record<string, unknown>; name?: string; city?: string; owner?: boolean } = {}): Promise<{ leadId: string; prospectId: string; artifactId: string }> {
  const lead = await db
    .insertInto("lead")
    .values({ scrape_run_id: runId!, name: o.name ?? `_nonopenercheck_${stamp} ${tag}`, raw: JSON.stringify(o.city ? { city: o.city } : {}), preview_label: `noc-${stamp}-${tag}` })
    .returning("id")
    .executeTakeFirstOrThrow();
  leads.push(lead.id);
  // Owner 2026-12-08: the letter links only a plan the OWNER approved — his yes is stamped on the file's mtime.
  const file = `sites/_nonopenercheck_${stamp}_${tag}.html`;
  writeFileSync(file, "<!DOCTYPE html><title>őr</title>");
  files.push(file);
  const mtime = Math.floor(statSync(file).mtimeMs / 1000);
  const inputs = { ...(o.inputs ?? { engine: "composition", recipe: { template: "parallax" }, siteData: {} }), ...(o.owner === false ? {} : { ownerApproval: { by: "őr", at: new Date().toISOString(), mtime } }) };
  const art = await db
    .insertInto("mock_artifact")
    .values({ lead_id: lead.id, path: file, status: "approved", inputs: JSON.stringify(inputs) })
    .returning("id")
    .executeTakeFirstOrThrow();
  const sentAt = o.sentAt ?? daysAgo(20);
  const email = o.email === undefined ? `noc-${stamp}-${tag}@example.invalid` : o.email;
  const p = await db
    .insertInto("prospect")
    .values({
      lead_id: lead.id,
      token: `noc${stamp}${tag}xxxxxxxxxxxxxxxx`.replace(/[^A-Za-z0-9_-]/g, ""),
      mock_artifact_id: art.id,
      status: "sent",
      contact_email: email,
      sent_at: sentAt,
      email_sent_at: email ? sentAt : null,
      sms_sent_at: email ? null : sentAt,
      unsubscribed_at: o.unsubscribed ? new Date() : null,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  prospects.push(p.id);
  return { leadId: lead.id, prospectId: p.id, artifactId: art.id };
}

class Recorder implements EmailSender {
  readonly sent: EmailMessage[] = [];
  constructor(private readonly fail = false) {}
  async send(msg: EmailMessage): Promise<{ id: string; provider: string }> {
    if (this.fail) throw new Error("szándékos hiba (őr)");
    this.sent.push(msg);
    return { id: `rec-${this.sent.length}`, provider: "recorder" };
  }
}

// 0155: the switch, delay and cap are the HU ROW's (nonopener_on / _days / _daily_cap) — set for the walk, restored after.
const { refreshCountries } = await import("../src/country.js");
const savedHu = SELF_TEST ? null : await db.selectFrom("country").select(["nonopener_on", "nonopener_days", "nonopener_daily_cap"]).where("iso2", "=", "HU").executeTakeFirst();
const setHuNonOpener = async (v: { nonopener_on: boolean; nonopener_days: number; nonopener_daily_cap: number }): Promise<void> => {
  await db.updateTable("country").set({ nonopener_on: v.nonopener_on, nonopener_days: v.nonopener_days, nonopener_daily_cap: v.nonopener_daily_cap }).where("iso2", "=", "HU").execute();
  await refreshCountries();
};
if (!SELF_TEST) {
  try {
    await setHuNonOpener({ nonopener_on: true, nonopener_days: 14, nonopener_daily_cap: 40 });
    const def = await db
      .insertInto("scraper_definition")
      .values({ label: `_nonopenercheck_${stamp}`, country: "HU", region: "_test", industry: "accommodation", sources: JSON.stringify(["osm"]) })
      .returning("id")
      .executeTakeFirstOrThrow();
    defId = def.id;
    runId = (await db.insertInto("scrape_run").values({ scraper_definition_id: def.id, stats: JSON.stringify({}) }).returning("id").executeTakeFirstOrThrow()).id;

    console.log("② célcsoport");
    const elig = await fixture("elig");
    const recent = await fixture("recent");
    await db.insertInto("mms_outbox").values({ prospect_id: recent.prospectId, to_phone: "+36700000000", subject: "x", image: Buffer.from(""), status: "sent", channel: "viber", sent_at: daysAgo(5) } as never).execute();
    const opened = await fixture("opened");
    await db.insertInto("mock_view").values({ prospect_id: opened.prospectId, device: "mobile" } as never).execute();
    const botOnly = await fixture("bot");
    await db.insertInto("mock_view").values({ prospect_id: botOnly.prospectId, device: "bot" } as never).execute();
    const replied = await fixture("replied");
    await db.insertInto("outreach_reply").values({ source_key: `noc-${stamp}`, channel: "email", lead_id: replied.leadId, sender: "x@example.invalid", received_at: new Date(), body: "nem érdekel" } as never).execute();
    const withdrawn = await fixture("withdrawn");
    const wArt = await db.selectFrom("prospect").select("mock_artifact_id").where("id", "=", withdrawn.prospectId).executeTakeFirstOrThrow();
    await db.insertInto("outreach_dispatch").values({ lead_id: withdrawn.leadId, artifact_id: wArt.mock_artifact_id!, status: "cancelled", queued_by: "őr" } as never).execute();
    const unsub = await fixture("unsub", { unsubscribed: true });
    const camp = await fixture("camp");
    await db.insertInto("trial_campaign").values({ lead_id: camp.leadId, prospect_id: camp.prospectId, channel: "email", address_key: `noc-${stamp}-camp@example.invalid`, status: "sent", sent_at: daysAgo(18) } as never).execute();
    const campRecent = await fixture("camprecent");
    await db.insertInto("trial_campaign").values({ lead_id: campRecent.leadId, prospect_id: campRecent.prospectId, channel: "email", address_key: `noc-${stamp}-camprecent@example.invalid`, status: "sent", sent_at: daysAgo(6) } as never).execute();
    const twin = await fixture("twin", { email: `NOC-${stamp}-elig@example.invalid` });
    const smsOnly = await fixture("smsonly", { email: null });
    const fresh = await fixture("fresh", { sentAt: daysAgo(3) });

    const list = await listNonOpenerCandidates({ onlyLeads: leads, now: WEEKDAY });
    const v = (id: string): NonOpenerCandidate | undefined => list.find((c) => c.leadId === id);
    check("② 20 napja levelet kapott, sosem nyitott → célpont", v(elig.leadId)?.excluded === null, JSON.stringify(v(elig.leadId)?.excluded));
    check("② 5 napja Viberen is kapott (UTOLSÓ megkeresés bármely csatornán) → túl friss", v(recent.leadId)?.excluded === "too_recent", JSON.stringify(v(recent.leadId)?.excluded));
    check("② 3 napja kapott levelet → túl friss", v(fresh.leadId)?.excluded === "too_recent");
    check("② emberi megnyitás → kizárva", v(opened.leadId)?.excluded === "opened");
    check("② csak bot-nézés → célpont marad", v(botOnly.leadId)?.excluded === null, JSON.stringify(v(botOnly.leadId)?.excluded));
    check("② válaszolt → kizárva", v(replied.leadId)?.excluded === "replied");
    check("② visszavont kiküldés → kizárva", v(withdrawn.leadId)?.excluded === "withdrawn");
    check("② leiratkozott → kizárva", v(unsub.leadId)?.excluded === "unsubscribed");
    check("② próba-kampány levelet kapott (18 napja) → célpont (tulaj 11-12: „kapják meg”)", v(camp.leadId)?.excluded === null, JSON.stringify(v(camp.leadId)?.excluded));
    check("② 6 napja kapott próba-kampány levelet → túl friss (utolsó megkeresés)", v(campRecent.leadId)?.excluded === "too_recent", JSON.stringify(v(campRecent.leadId)?.excluded));
    const pair = [v(elig.leadId), v(twin.leadId)];
    check("② ugyanaz a cím két leaden → az egyik célpont, a másik „duplikált”", pair.filter((x) => x?.excluded === null).length === 1 && pair.some((x) => x?.excluded === "duplicate_address"));
    check("② csak SMS-t kapott lead nincs a listán", !v(smsOnly.leadId));

    console.log("③ egy lövés, ütem");
    const sendT = await fixture("send");
    const target = (await listNonOpenerCandidates({ onlyLeads: leads, now: WEEKDAY })).find((c) => c.leadId === sendT.leadId)!;
    check("③ (a küldés-teszt leadje célpont)", target?.excluded === null, JSON.stringify(target?.excluded));
    const rec = new Recorder();
    const base = { mailer: rec, offline: true, heroShot: HERO, onlyLeads: leads, senderName: PERSON };
    const noName = await sendNonOpenerFollowup(target, { ...base, now: WEEKDAY, senderName: " " });
    check("③ üres feladó-név → nem megy ki", noName.kind === "skipped" && rec.sent.length === 0, JSON.stringify(noName));
    const sat = await sendNonOpenerFollowup(target, { ...base, now: SATURDAY });
    const claimsOf = async (id: string): Promise<number> => (await db.selectFrom("nonopener_followup").select("id").where("lead_id", "=", id).execute()).length;
    check("③ szombaton nem foglal, nem küld", sat.kind === "skipped" && rec.sent.length === 0 && (await claimsOf(target.leadId)) === 0, JSON.stringify(sat));
    const ok = await sendNonOpenerFollowup(target, { ...base, now: WEEKDAY });
    const m = rec.sent[0];
    check("③ hétköznap kimegy", ok.kind === "sent" && rec.sent.length === 1, JSON.stringify(ok));
    check("③ a levél feladója a személy, a tárgy a jóváhagyott", m?.fromName === PERSON && /– közvetlen foglalás \/ érdeklődés$/.test(m?.subject ?? ""), `${m?.fromName} · ${m?.subject}`);
    check("③ a kép csatolva (cid), a HTML-ben a kép a megszólítás előtt", !!m?.attachments?.some((a) => a.cid === "hero-terv") && (m?.html ?? "").indexOf("cid:hero-terv") > 0 && (m?.html ?? "").indexOf("cid:hero-terv") < (m?.html ?? "").lastIndexOf("Tisztelt "));
    check("③ a link ?f jellel", /\?f["\s]/.test(m?.html ?? "") && /\?f\b/.test(m?.text ?? ""));
    const again = await sendNonOpenerFollowup(target, { ...base, now: WEEKDAY });
    check("③ másodszor nem megy (egy lövés)", again.kind === "skipped" && rec.sent.length === 1, JSON.stringify(again));
    const afterList = await listNonOpenerCandidates({ onlyLeads: leads, now: WEEKDAY });
    check("③ utána a lead „már megkapta”", afterList.find((c) => c.leadId === target.leadId)?.excluded === "already");

    const bot = afterList.find((c) => c.leadId === botOnly.leadId)!;
    const failRun = await sendNonOpenerFollowup(bot, { ...base, mailer: new Recorder(true), now: WEEKDAY });
    check("③ küldési hiba → a foglalás feloldva", failRun.kind === "skipped" && failRun.reason.startsWith("küldési hiba") && (await claimsOf(botOnly.leadId)) === 0, JSON.stringify(failRun));

    await db.insertInto("mock_view").values({ prospect_id: botOnly.prospectId, device: "desktop" } as never).execute();
    const late = await sendNonOpenerFollowup(bot, { ...base, now: WEEKDAY });
    check("③ a lista után érkezett megnyitás megállítja a küldést", late.kind === "skipped" && late.reason.includes("megnyitotta") && (await claimsOf(botOnly.leadId)) === 0, JSON.stringify(late));

    // ⑤ measured apart (owner 2026-11-13; plan design-refs/console/ujrakereses-meres/): the first
    // round is cut at the letter, the follow-up round counts only what came after it.
    console.log("⑤ külön mérés");
    const letterAt = (await db.selectFrom("nonopener_followup").select("sent_at").where("lead_id", "=", target.leadId).executeTakeFirst())?.sent_at;
    check("⑤ (a levél kiküldése rögzítve)", !!letterAt);
    if (letterAt) {
      const at = new Date(letterAt as Date | string);
      await db.insertInto("mock_view").values({ prospect_id: target.prospectId, device: "mobile", open_via: "email", started_at: new Date(at.getTime() - 86_400_000) } as never).execute();
      await db.insertInto("mock_view").values({ prospect_id: target.prospectId, device: "mobile", open_via: "followup", started_at: new Date(at.getTime() + 3_600_000) } as never).execute();
      const first = (await loadProspectFacts("first")).find((p) => p.id === target.prospectId);
      const re = (await loadProspectFacts("re")).find((p) => p.id === target.prospectId);
      check("⑤ első kör: a levél UTÁNI megnyitás nem számít bele", first?.visits.length === 1 && first.visits[0]!.openSource !== "followup", JSON.stringify(first?.visits.map((v) => v.openSource)));
      check("⑤ első kör: nincs „Utánkövető levél” forrás", !first?.visits.some((v) => v.openSource === "followup"));
      check("⑤ újrakeresés: a lead benne van, a küldés ideje a levélé", !!re && re.sentAt.getTime() === at.getTime(), `${re?.sentAt.toISOString()} vs ${at.toISOString()}`);
      check("⑤ újrakeresés: csak a levél utáni megnyitás, „followup” biztos forrással", re?.visits.length === 1 && re.visits[0]!.openSource === "followup" && re.visits[0]!.openSourceSure === true, JSON.stringify(re?.visits.map((v) => v.openSource)));
      // The letter's sent_at is the REAL clock (now()), so the "today" period must be anchored on the
      // real clock too — anchored on WEEKDAY (10:00) the period ended at 10:00 and every run after
      // that hour on 2026-11-18 saw an empty tile (measured: red on origin/main at 16:40).
      const cell = foldFollowupCell(re ? [re] : [], reportPeriod("0", null, null, new Date()));
      check("⑤ irányítópult Újrakeresés csempe: 1 kapta, 1 megnyitotta", cell.got === 1 && cell.opened === 1, JSON.stringify(cell));
      const others = (await loadProspectFacts("re")).filter((p) => prospects.includes(p.id) && p.id !== target.prospectId);
      check("⑤ újrakeresés: levél nélküli lead nincs a körben", others.length === 0, String(others.length));
    }

    // ⑥ the letter goes to the address our cold letter REACHED, on the link it delivered (production coordinator 2026-12-08).
    console.log("⑥ a már kézbesített link újraküldése");
    // A review recorded on OTHER words (the 11-12 cleanup rewrote sent plans after their PASS): the copy hash differs.
    const staleReview = (verdict: "pass" | "flag") => ({
      engine: "composition",
      recipe: { template: "parallax", sections: [] },
      siteData: {},
      reviewVerdict: verdict,
      review: { verdict, by: "Egylépéses átnéző", at: "2026-11-07T12:00:00Z", ref: "x", note: "x", copyHash: "0000stale0000" },
      ...(verdict === "flag" ? { reviewReason: "x (x)" } : {}),
    });
    const relink = await fixture("relink", { inputs: staleReview("pass") });
    const noOwner = await fixture("noowner", { owner: false });
    const retired = await fixture("retired", { inputs: { engine: "composition", recipe: { template: "chapters" }, siteData: {} } });
    // A FLAG on the CURRENT words (no copy hash to go stale): the owner's yes does not lift a standing finding.
    const relinkFlag = await fixture("relinkflag", { inputs: { ...staleReview("flag"), review: { ...staleReview("flag").review, copyHash: null } } });
    const named = await fixture("named", { name: `Ecceri${stamp} Apartman`, city: "Keszthely", email: `info@ecceri${stamp}apartman.hu` });
    const namedBounced = await fixture("namedbounce", { name: `Bocceri${stamp} Apartman`, city: "Keszthely", email: `info@bocceri${stamp}apartman.hu` });
    await db.insertInto("outreach_dispatch").values({ lead_id: namedBounced.leadId, artifact_id: namedBounced.artifactId, prospect_id: namedBounced.prospectId, status: "sent", queued_by: "őr", note: "VISSZAPATTANT (őr) 550 5.1.1" } as never).execute();
    const six = await listNonOpenerCandidates({ onlyLeads: [relink.leadId, noOwner.leadId, retired.leadId, relinkFlag.leadId, named.leadId, namedBounced.leadId], now: WEEKDAY });
    const c6 = (id: string): NonOpenerCandidate => six.find((c) => c.leadId === id)!;
    const dry = { ...base, dryRun: true, now: WEEKDAY };
    const r1 = await sendNonOpenerFollowup(c6(relink.leadId), dry);
    check("⑥ a tulaj jóváhagyta ezt a fájlt → mehet, a PASS után átírt szöveg Vera-állapota nem tartja", r1.kind === "dry-run", JSON.stringify(r1));
    const r2 = await sendNonOpenerFollowup(c6(noOwner.leadId), dry);
    check("⑥ tulaj-jóváhagyás nélküli terv → nem megy (Vera vagy gépi pass nem helyettesíti), olcsó kihagyás", r2.kind === "skipped" && r2.reason.includes("tulaj") && r2.early === true, JSON.stringify(r2));
    const r2b = await sendNonOpenerFollowup(c6(retired.leadId), dry);
    check("⑥ kivezetett sablonú terv → soha (tulaj-jóváhagyással sem)", r2b.kind === "skipped" && r2b.reason.includes("kivezetett"), JSON.stringify(r2b));
    const r3 = await sendNonOpenerFollowup(c6(relinkFlag.leadId), dry);
    check("⑥ a mostani szövegre adott FLAG tulaj-jóváhagyással is → tartva", r3.kind === "skipped" && r3.reason.includes("Vera"), JSON.stringify(r3));
    const r4 = await sendNonOpenerFollowup(c6(named.leadId), dry);
    check("⑥ a szállás nevéből képzett domain, kézbesült hideg levél → a levél mehet", r4.kind === "dry-run", JSON.stringify(r4));
    const r5 = await sendNonOpenerFollowup(c6(namedBounced.leadId), dry);
    check("⑥ ugyanez visszapattant hideg levéllel → kontakt-kapu tartja", r5.kind === "skipped" && r5.reason.includes("a szállás nevéből van képezve"), JSON.stringify(r5));
    const pajta = { name: "Pajta Vendégház", city: "Szigliget" };
    check("⑥ más szállás nevét viselő cím kézbesült levél után is tartva", !!contradictionHold("valyogvendeghaz@gmail.com", pajta, null, { deliveredBefore: true }));
    check("⑥ névből képzett domain: első levélnél tartva, kézbesült után nem", !!contradictionHold("info@eccerapartman.hu", { name: "Eccer Apartman", city: "Keszthely" }, null) && contradictionHold("info@eccerapartman.hu", { name: "Eccer Apartman", city: "Keszthely" }, null, { deliveredBefore: true }) === null);

    // The bounded walk counts only the leads that got as far as a built letter: five held by a cheap gate for good, ahead
    // of a good one, used to spend the whole room × 4 (cap 1 → room 1 → 4 tries) and the good one never went.
    const walk: string[] = [];
    for (let i = 0; i < 5; i++) walk.push((await fixture(`walkhold${i}`, { sentAt: daysAgo(40 + i), owner: false })).leadId);
    const walkGood = await fixture("walkgood", { sentAt: daysAgo(20) });
    walk.push(walkGood.leadId);
    // The cap counts the letters sent since the tick's Budapest day began (the ③ letter above among them, sent on the real
    // clock): room 1 = exactly one more than what HU already used.
    const huUsed = Number(
      (
        await sql<{ n: string }>`select count(*) as n from nonopener_followup f join lead l on l.id = f.lead_id
          where f.status = 'sent' and ${LEAD_COUNTRY_SQL} = 'HU'
            and f.sent_at >= date_trunc('day', ${WEEKDAY}::timestamptz at time zone 'Europe/Budapest') at time zone 'Europe/Budapest'`.execute(db)
      ).rows[0]?.n ?? 0,
    );
    await setHuNonOpener({ nonopener_on: true, nonopener_days: 14, nonopener_daily_cap: huUsed + 1 });
    // 2026-12-30: the step's time budget — spent → the walk stops, nothing goes, the rest waits for the next tick.
    const budgetRec = new Recorder();
    const noTime = await runNonOpenerFollowups(WEEKDAY, { ...base, mailer: budgetRec, onlyLeads: walk, budgetMs: 0 });
    check("⑦ elfogyott időkeret → a séta megáll, levél nem megy, budgetStop jelzi", noTime.sent === 0 && budgetRec.sent.length === 0 && !!noTime.budgetStop, JSON.stringify(noTime));
    const rot = (c: string | null) => walkFromCursor([{ leadId: "a" }, { leadId: "b" }, { leadId: "c" }], c).map((x) => x.leadId).join("");
    check("⑦ a keret-megállás után a séta a kurzortól folytatódik, körbefordul; eltűnt kurzor → elejéről", rot("b") === "bca" && rot("a") === "abc" && rot("zz") === "abc" && rot(null) === "abc");
    const walkRec = new Recorder();
    const walked = await runNonOpenerFollowups(WEEKDAY, { ...base, mailer: walkRec, onlyLeads: walk });
    check("⑥ a sor elején álló 5 végleg tartott lead nem fogyasztja el a kört — a jó lead kimegy", walked.sent === 1 && walkRec.sent.length === 1 && walkRec.sent[0]!.to.includes("walkgood"), JSON.stringify({ walked, cc: (await listNonOpenerCandidates({ onlyLeads: walk, now: WEEKDAY })).map((c) => `${c.country}:${c.excluded}`) }));

    // 2026-12-30: the batch twins the candidate list reads must judge exactly as the per-call checks they replace.
    const stopRows = await db
      .selectFrom("prospect")
      .innerJoin("lead", "lead.id", "prospect.lead_id")
      .select(["prospect.contact_email as email", "lead.raw as raw"])
      .where((eb) => eb.or([eb("prospect.unsubscribed_at", "is not", null), eb("lead.contact_block_at", "is not", null)]))
      .limit(200)
      .execute();
    const [eKeys, pSet] = [await suppressedEmailKeys(), await suppressedPhones()];
    let twinMiss = 0;
    for (const r of stopRows) {
      const e = (r.email ?? "").trim();
      if (e && recipientKey(e) && eKeys.has(recipientKey(e)) !== (await isEmailSuppressed(e))) twinMiss++;
      const ph = leadPhoneE164(r.raw as { phone?: unknown; country?: unknown } | null);
      if (ph && pSet.has(ph) !== (await isPhoneSuppressed(ph))) twinMiss++;
    }
    for (const e of ["nobody-ever@example.invalid"]) if (eKeys.has(recipientKey(e)) !== (await isEmailSuppressed(e))) twinMiss++;
    check("⑦ a kötegelt leiratkozás-halmazok ugyanúgy ítélnek, mint az egyedi ellenőrzés", twinMiss === 0, `eltérés: ${twinMiss} / ${stopRows.length} sor`);

    await setHuNonOpener({ nonopener_on: true, nonopener_days: 14, nonopener_daily_cap: 0 });
    const capped = await runNonOpenerFollowups(WEEKDAY, base);
    // 0155: the cap is the lead's country row's — a HU cap of 0 sends no HU letter (other countries may still have room).
    check("③ napi keret 0 (HU sor) → a tick egy HU levelet sem küld", capped.sent === 0, JSON.stringify(capped));
    const closed = await runNonOpenerFollowups(SATURDAY, base);
    check("③ hétvégén a tick semmit nem kérdez le", closed.sent === 0 && !!closed.deferred);
  } finally {
    if (savedHu) await setHuNonOpener(savedHu);
    for (const f of files) rmSync(f, { force: true });
    for (const p of prospects) {
      await db.deleteFrom("mock_view").where("prospect_id", "=", p).execute();
      await db.deleteFrom("mms_outbox").where("prospect_id", "=", p).execute();
    }
    for (const l of leads) {
      await db.deleteFrom("outreach_reply").where("lead_id", "=", l).execute();
      await db.deleteFrom("outreach_dispatch").where("lead_id", "=", l).execute();
      await db.deleteFrom("trial_campaign").where("lead_id", "=", l).execute();
      await db.deleteFrom("nonopener_followup").where("lead_id", "=", l).execute();
      await db.deleteFrom("prospect").where("lead_id", "=", l).execute();
      await db.deleteFrom("mock_artifact").where("lead_id", "=", l).execute();
      await db.deleteFrom("lead").where("id", "=", l).execute();
    }
    if (runId) await db.deleteFrom("scrape_run").where("id", "=", runId).execute();
    if (defId) await db.deleteFrom("scraper_definition").where("id", "=", defId).execute();
  }
}
await db.destroy();

if (SELF_TEST) {
  if (failures < 4) {
    console.error(`\n⛔ nonopener-followup-check --self-test: csak ${failures} állítás ment pirosra a szabotázson — az őr vak.`);
    process.exit(1);
  }
  console.log(`\n✅ nonopener-followup-check --self-test: a szabotázs ${failures} állítást pirosra vitt.`);
  process.exit(0);
}
if (failures) {
  console.error(`\n⛔ nonopener-followup-check: ${failures} állítás piros: ${failed.join(" | ")}`);
  process.exit(1);
}
console.log("\n✅ nonopener-followup-check: minden állítás zöld.");
