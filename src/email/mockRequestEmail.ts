// The "your free preview is ready" email (ADR-0022). Honest, customer-facing,
// no fabricated claims — it links to the personalized preview and invites a reply.
//
// ADR-0067: written in the LEAD's language (the one their mock was generated in),
// resolved by the caller via langForLead + prepareMailLang. A preview page in
// Polish announced by a Hungarian mail is the same broken promise the doctrine
// exists to prevent.
//
// Owner 2026-12-07 („jézusom ez micsoda” — the letter left as „Citoviso <info@…>”, signed „A Citoviso csapata”,
// a bare highlighted link, the old look): like every lead letter it now goes in the approved letter frame
// (platformMail: logo + footer), signed by the lead's COUNTRY's person (countrySenderName), from the country's
// mailbox (the message carries the country — email/sender.ts gives the name and the box, and refuses without
// either), and the link is the coded <label>.citoviso.com/<code> preview link the caller builds (previewLink).
// The wording is the letter's own (unchanged).

import { T } from "../i18n/mail.js";
import { config } from "../config.js";
import { coldSenderEmail } from "../outreach/coldLane.js";
import { mailButton, mailGreeting, mailNote, mailPara, platformMail, esc } from "./platformLayout.js";
import type { EmailMessage } from "./sender.js";
import { helperSignature, signatureBlock } from "./signature.js";

export function buildMockReadyEmail(input: {
  businessName: string;
  to: string;
  /** The coded preview link (previewLink: <label>.citoviso.com/<code>, else the /p/ link that carries the code). */
  previewUrl: string;
  /** Reader's language (ADR-0067). Absent → Hungarian. */
  lang?: string;
  /** The lead's country: its person signs, its mailbox sends (ADR-0580). */
  country: string;
  /** The country's person (countrySenderName) — the caller holds the letter when there is none. */
  senderName: string;
}): EmailMessage {
  const { businessName, to, previewUrl, lang, country, senderName } = input;

  const greeting = mailGreeting(lang, businessName, true);
  const intro = T(
    lang,
    "Elkészítettük az ingyenes, személyre szabott előnézetet a vállalkozásáról — íme, hogyan nézhetne ki az online megjelenése:",
  );
  const button = T(lang, "Megnézem az előnézetem");
  const demo = T(
    lang,
    "Ez egy bemutató előnézet, kötelezettség nélkül. Ha tetszik, néhány lépésben élesíthető — csak akkor fizet, ha valóban szeretné.",
  );
  const reply = T(lang, "Ha kérdése van vagy szeretné élesben, egyszerűen válaszoljon erre a levélre.");
  const bye = T(lang, "Üdvözlettel,");
  const replyBox = coldSenderEmail(country) || config.supportEmail;
  const sig = signatureBlock(helperSignature(senderName, lang, replyBox, bye));

  const text =
    `${greeting}\n\n${intro}\n\n${button}: ${previewUrl}\n\n${demo}\n\n${reply}\n\n` +
    `${bye}\n${senderName}\n${T(lang, "Citoviso ügyfélsegítő")}\n`;

  // Someone asked US for a preview of their own business → pilot BCC applies.
  const mail = platformMail({
    to,
    subject: T(lang, "Kész az ingyenes előnézete – {name}", { name: businessName }),
    text,
    lang,
    heading: T(lang, "Kész az ingyenes előnézete"),
    greeting,
    ownerLogin: false,
    blocks: [mailPara(esc(intro)), mailButton(previewUrl, button), mailNote(esc(demo)), mailPara(esc(reply)), sig.html],
    attachments: sig.attachments,
  });
  return { ...mail, fromName: senderName, lane: "cold", country };
}
