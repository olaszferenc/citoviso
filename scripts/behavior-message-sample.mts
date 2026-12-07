// ADR-0439 — a [TESZT] SAMPLE of the behaviour message, built by TODAY's code from a REAL lead's data, sent
// ONLY to the test recipients (owner 2026-12-05: „Csak kérek három mintát, hogy lássam. Lehet e-mailen nekem.”).
//
// What it does, for one lead and one trigger:
//   · the lead's LIVE link (newest non-archived prospect), the cold draft's facts (buildDraftForProspect, dry:
//     the preview label is only peeked), the trial host — exactly what sendBehaviorMessage reads;
//   · the plan gates the real send runs: artifactBlocks (curator sign-off, verdicts, retired template) and the
//     sent-plan freshness gate (a plan made by the old chain is refreshed first — the message never calls the
//     lead back to an old page);
//   · buildBehaviorMail with the frozen copy (behaviorMessageCopy.ts — NOT rewritten here) and the §C gate on
//     the letter AS THE LEAD WOULD GET IT;
//   · then the sample copy: every tracked page link own-view marked (?sajat=1 — the owner's click measures
//     nothing on the real lead), the opt-out link replaced by an inert test address (a click must never opt
//     the real lead out), no List-Unsubscribe header, platform lane (the cold lane's sender is refused by the
//     citoviso.com mailboxes — the subject says so), the subject prefixed
//     „[TESZT viselkedés-üzenet n/3 — feladó eltér · <trigger>]” (coordinator 2026-12-05).
//
// Recipients come from BEHAVIOR_SAMPLE_TO (comma-separated) — never from the command line, never printed.
// Writes nothing to the database. Dry by default: prints the verdicts and writes the letter preview
// (HTML with the inline images embedded + text) to --out; --go sends one copy per recipient.
//
// Run from the tree the console serves (mock paths are relative to the cwd):
//   BEHAVIOR_SAMPLE_TO=… npx tsx scripts/behavior-message-sample.mts <leadId> <return|price|start> <n> [--out=DIR] [--go]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { db } from "../src/db/client.js";
import { getEmailSender, type EmailMessage } from "../src/email/sender.js";
import { markOwnViewLinks } from "../src/console/prospectPath.js";
import { buildBehaviorMail, type BehaviorTrigger } from "../src/outreach/behaviorMessageCopy.js";
import { advertiserIdentity, buildDraftForProspect, fromPricePair } from "../src/outreach/draft.js";
import { checkOutreachDraft } from "../src/outreach/outreachCheck.js";
import { artifactBlocks, trialCampaignHost } from "../src/outreach/trialCampaign.js";
import { countrySenderName, senderMissingReason } from "../src/outreach/countrySender.js";
import { planRefreshBlocks } from "../src/outreach/behaviorMessage.js";

const TRIGGER_LABEL: Record<BehaviorTrigger, string> = {
  return: "visszatérés", // i18n-exempt: operátori tesztlevél-tárgy
  price: "árnézés", // i18n-exempt: operátori tesztlevél-tárgy
  start: "el nem küldött próba", // i18n-exempt: operátori tesztlevél-tárgy
};
/** The opt-out link of the sample: inert on purpose (the real one would opt the real lead out). */
const INERT_UNSUBSCRIBE = "https://citoviso.com/?teszt-leiratkozas";

const args = process.argv.slice(2);
const [leadId, trig, nArg] = args.filter((a) => !a.startsWith("--"));
const GO = args.includes("--go");
const outDir = args.find((a) => a.startsWith("--out="))?.slice("--out=".length) ?? null;
const n = Number(nArg);
if (!leadId || !/^[0-9a-f-]{36}$/i.test(leadId) || !(trig in TRIGGER_LABEL) || !(n >= 1 && n <= 9)) {
  console.error("használat: behavior-message-sample.mts <leadId> <return|price|start> <n> [--out=DIR] [--go]");
  process.exit(2);
}
const trigger = trig as BehaviorTrigger;
const recipients = (process.env.BEHAVIOR_SAMPLE_TO ?? "").split(/[,;\s]+/).map((a) => a.trim()).filter((a) => a.includes("@"));
if (!recipients.length) {
  console.error("BEHAVIOR_SAMPLE_TO üres — a címzetteket csak env-ből veszem");
  process.exit(2);
}

/** Inline the CID images as data: URIs — the preview file then shows what the mailbox shows. */
async function previewHtml(msg: EmailMessage): Promise<string> {
  let html = msg.html ?? "";
  for (const a of msg.attachments ?? []) {
    if (!a.cid) continue;
    const bytes = a.content ?? (a.path ? await readFile(a.path) : null);
    if (!bytes) continue;
    html = html.split(`cid:${a.cid}`).join(`data:${a.contentType ?? "image/png"};base64,${bytes.toString("base64")}`);
  }
  return html;
}

try {
  const lead = await db.selectFrom("lead").select(["id", "name"]).where("id", "=", leadId).executeTakeFirstOrThrow();
  const live = await db
    .selectFrom("prospect")
    .select(["id", "mock_artifact_id"])
    .where("lead_id", "=", leadId)
    .where("archived_at", "is", null)
    .orderBy("created_at", "desc")
    .executeTakeFirst();
  if (!live) throw new Error("nincs élő link (archivált)");
  const blocks = (await artifactBlocks(live.mock_artifact_id)) ?? (await planRefreshBlocks(live.id));
  console.log(`lead: ${lead.name} · kiváltó: ${trigger} · terv-kapu: ${blocks ?? "átmegy"}`);
  const d = await buildDraftForProspect(live.id, { reserveLabel: false });
  if (!d) throw new Error("a piszkozat nem állítható elő");
  const real = recipients[0]!;
  // ADR-0521: the lead's country's sender — the cold letter's name (owner 2026-12-06).
  const sender = countrySenderName(d.input.country ?? null);
  if (!sender) throw new Error(senderMissingReason(d.input.country ?? null));
  const build = (to: string, unsubscribeLink: string) =>
    buildBehaviorMail({
      lang: d.lang,
      leadName: lead.name,
      trigger,
      link: d.draft.link,
      priceList: d.input.fromMonthly ? fromPricePair(d.input.fromMonthly, 0, { currency: d.input.currency, lang: d.lang }).priceList : null,
      trialDays: d.input.trialDays ?? null,
      planCount: d.input.planCount,
      to,
      trialHost,
      unsubscribeLink,
      privacyLink: d.draft.privacyLink,
      identity: advertiserIdentity(d.lang),
      helperName: sender,
      fromName: sender,
      country: d.input.country ?? null,
      listUnsubscribe: false,
    });
  const trialHost = await trialCampaignHost(leadId);
  // §C on the letter AS THE LEAD WOULD GET IT (real opt-out link).
  const asLead = build(real, d.draft.unsubscribeLink);
  const gate = checkOutreachDraft(asLead.letter, lead.name, d.lang, d.market);
  console.log(`válaszolt kiváltó: ${asLead.trigger} · §C: ${gate.verdict}${gate.reasons.length ? ` (${gate.reasons.join(" · ")})` : ""}`);
  console.log(`tárgy: ${asLead.letter.subject}`);

  const prefix = `[TESZT viselkedés-üzenet ${n}/3 — feladó eltér · ${TRIGGER_LABEL[asLead.trigger]}] `; // i18n-exempt: operátori tesztlevél-tárgy
  const samples = recipients.map((to) => {
    const m = build(to, INERT_UNSUBSCRIBE).message;
    const { lane: _lane, headers: _headers, country: _country, ...rest } = m;
    // A test copy to US (the owner, Elek): the platform mailbox, never the cold lane (Zoho refuses it) — `party:
    // "house"` keeps the send point from turning it into a lead letter. The From name stays the country's person.
    const msg: EmailMessage = {
      ...rest,
      party: "house",
      subject: prefix + m.subject,
      text: markOwnViewLinks(m.text),
      ...(m.html ? { html: markOwnViewLinks(m.html) } : {}),
    };
    return msg;
  });
  const leaked = samples.some((s) => s.text.includes(d.draft.unsubscribeLink) || /\?b[#&]/.test(s.text) || /\?b[#&]/.test(s.html ?? ""));
  if (leaked) throw new Error("a mintában maradt a lead élő linkje vagy leiratkozó linkje — nem küldöm");

  if (outDir) {
    await mkdir(outDir, { recursive: true });
    const base = path.join(outDir, `viselkedes-${n}-${asLead.trigger}`);
    await writeFile(`${base}.html`, await previewHtml(samples[0]!));
    await writeFile(`${base}.txt`, `${samples[0]!.subject}\n\n${samples[0]!.text}`);
    console.log(`előnézet: ${base}.html / .txt`);
  }
  if (blocks || gate.verdict === "FLAG") {
    console.log("⛔ nem küldhető (terv-kapu vagy §C) — mintát sem küldök róla");
    process.exitCode = 3;
  } else if (GO) {
    const sender = getEmailSender();
    for (const s of samples) {
      const r = await sender.send(s);
      console.log(`elküldve (${recipients.indexOf(s.to) + 1}/${recipients.length}): ${r.provider}`);
    }
  } else {
    console.log(`száraz futás — ${samples.length} címzett, --go küldené (platform-sáv)`);
  }
} catch (e) {
  console.error("HIBA:", (e as Error).message);
  process.exitCode = 1;
} finally {
  await db.destroy();
}
