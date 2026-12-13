// Meglévő domain bekötése — a szál e-mailes oldala (ADR-0608, terv: design-refs/console/meglevo-domain).
//
// Every letter of one connection carries the same subject tag `[DC-xxxxxxxx]` (the connection
// id's first 8 hex), so a reply finds its thread whatever address it comes from (ingestReplies
// routes on the tag). The desk's own sender (config.domains.deskEmail, a Zoho alias) is used
// when set; until then the platform sender carries the letters — never a failing From.
//
// ⛔ No letter ever ASKS for a password: the login is given on the Webcím tab only. The tenant's
// language (§B.18): the caller resolves `lang` (langForTenant + prepareMailLang).

import { config } from "../config.js";
import { T } from "../i18n/mail.js";
import { esc, mailButton, mailDetails, mailNote, mailPara, platformMail } from "./platformLayout.js";
import type { EmailMessage } from "./sender.js";

/** The subject tag of one connection's thread. */
export function deskTag(connectionId: string): string {
  return `[DC-${connectionId.replace(/-/g, "").slice(0, 8).toLowerCase()}]`;
}

/** The tag's 8 hex (lower case) found in a subject, or null. */
export function deskTagOf(subject: string | null | undefined): string | null {
  const m = /\[DC-([0-9a-f]{8})\]/i.exec(String(subject ?? ""));
  return m ? m[1]!.toLowerCase() : null;
}

/** The Webcím tab of the tenant admin. */
export function webcimUrl(): string {
  return `${config.publicSiteUrl.replace(/\/$/, "")}/admin?tab=webcim`;
}

function deskMail(msg: EmailMessage): EmailMessage {
  const desk = config.domains.deskEmail.trim();
  if (!desk) return msg;
  return { ...msg, fromAddress: desk, replyTo: desk };
}

function subjectOf(lang: string | undefined, id: string, s: string): string {
  return `${s} ${deskTag(id)}`;
}

/** ① The order is in: what we found, and the one thing we need (the login, on the Webcím tab). */
export function buildDeskStartEmail(input: {
  to: string;
  connectionId: string;
  domain: string;
  provider: string | null;
  mail: string | null;
  platformHost: string | null;
  lang?: string;
}): EmailMessage {
  const { to, connectionId, domain, provider, mail, platformHost, lang } = input;
  const subject = subjectOf(lang, connectionId, T(lang, "Elkezdtük az átkötést: {domain}", { domain }));
  const found = provider
    ? T(lang, "Megnéztük a címét: a szolgáltatója {provider}.", { provider })
    : T(lang, "Megnéztük a címét, de azt nem láttuk, melyik szolgáltató kezeli — ezt munkatársunk megkérdezi.");
  const mailLine = mail
    ? T(lang, "A levelezéséhez nem nyúlunk, csak a honlap címét állítjuk át az új honlapjára.")
    : T(lang, "Csak a honlap címét állítjuk át az új honlapjára.");
  const ask = T(lang, "Ehhez a szolgáltatói belépésére van szükségünk. Kérjük, ne e-mailben küldje: a Webcím fülön egy biztonságos mezőben adhatja meg.");
  const meanwhile = platformHost
    ? T(lang, "Amíg az átkötés tart, a régi honlapja változatlanul megy, az új pedig már él itt: {host}.", { host: platformHost })
    : "";
  const replyLine = T(lang, "Kérdése van? Válaszoljon erre a levélre, vagy írjon a Webcím fülön.");
  const text = [found, mailLine, ask, webcimUrl(), meanwhile, replyLine].filter(Boolean).join("\n\n") + "\n";
  return deskMail(
    platformMail({
      to,
      subject,
      text,
      lang,
      heading: T(lang, "Elkezdtük az átkötést: {domain}", { domain }),
      blocks: [
        mailPara(esc(found) + " " + esc(mailLine)),
        mailPara(esc(ask)),
        mailButton(webcimUrl(), T(lang, "Belépés megadása")),
        ...(meanwhile ? [mailNote(esc(meanwhile))] : []),
        mailPara(esc(replyLine)),
      ],
    }),
  );
}

/** ② A message of the colleague in the thread (a question, an answer, a status word). */
export function buildDeskMessageEmail(input: {
  to: string;
  connectionId: string;
  domain: string;
  body: string;
  lang?: string;
}): EmailMessage {
  const { to, connectionId, domain, body, lang } = input;
  const subject = subjectOf(lang, connectionId, T(lang, "Üzenet az átkötésről: {domain}", { domain }));
  const replyLine = T(lang, "Válaszoljon erre a levélre, vagy írjon a Webcím fülön.");
  const text = `${body}\n\n${webcimUrl()}\n\n${replyLine}\n`;
  return deskMail(
    platformMail({
      to,
      subject,
      text,
      lang,
      heading: T(lang, "Üzenet az átkötésről: {domain}", { domain }),
      blocks: [
        mailPara(esc(body).replace(/\n/g, "<br>")),
        mailButton(webcimUrl(), T(lang, "Megnyitom a Webcím fület")),
        mailPara(esc(replyLine)),
      ],
    }),
  );
}

/** ③ A password came by e-mail: hidden, not used — the safe field is the way. */
export function buildDeskPasswordRedactedEmail(input: {
  to: string;
  connectionId: string;
  domain: string;
  lang?: string;
}): EmailMessage {
  const { to, connectionId, domain, lang } = input;
  const subject = subjectOf(lang, connectionId, T(lang, "Jelszót küldött e-mailben — nem használjuk", {}));
  const p1 = T(lang, "Köszönjük! Biztonsági okból a levélben küldött jelszót nem használjuk, és a szálból kitakartuk.");
  const p2 = T(lang, "Kérjük, a Webcím fülön adja meg — ott titkosítva marad.");
  const p3 = T(lang, "Javasoljuk, hogy a szolgáltatójánál most cseréljen jelszót, és az újat adja meg a felületen.");
  return deskMail(
    platformMail({
      to,
      subject,
      text: `${p1}\n\n${p2}\n${webcimUrl()}\n\n${p3}\n`,
      lang,
      heading: T(lang, "Jelszót küldött e-mailben — nem használjuk", {}),
      blocks: [
        mailPara(esc(p1)),
        mailPara(esc(p2)),
        mailButton(webcimUrl(), T(lang, "Belépés megadása")),
        mailNote(esc(p3)),
        mailDetails([{ label: T(lang, "Webcím"), value: domain }]),
      ],
    }),
  );
}

/** ④ Done: the site lives on the own domain, the login we held is deleted. */
export function buildDeskLiveEmail(input: {
  to: string;
  connectionId: string;
  domain: string;
  platformHost: string | null;
  hadLogin: boolean;
  lang?: string;
}): EmailMessage {
  const { to, connectionId, domain, platformHost, hadLogin, lang } = input;
  const url = `https://${domain}`;
  const subject = subjectOf(lang, connectionId, T(lang, "Kész: a honlapja él itt: {domain}", { domain }));
  const p1 = T(lang, "A honlapja mostantól itt érhető el, biztonságos (lakatos) kapcsolattal: {domain}.", { domain });
  const p2 = platformHost
    ? T(lang, "A korábbi cím ({host}) is megmarad, és az új címre irányít.", { host: platformHost })
    : "";
  const p3 = hadLogin
    ? T(lang, "A szolgáltatói belépését töröltük. Ha szeretné, most jelszót cserélhet — nekünk már nincs rá szükségünk.")
    : "";
  return deskMail(
    platformMail({
      to,
      subject,
      text: [p1, url, p2, p3].filter(Boolean).join("\n\n") + "\n",
      lang,
      heading: T(lang, "Készen vagyunk"),
      blocks: [
        mailPara(esc(p1)),
        mailDetails([{ label: T(lang, "Webcím"), value: domain, emphasis: true }]),
        mailButton(url, T(lang, "Honlap megnyitása")),
        ...(p2 ? [mailNote(esc(p2))] : []),
        ...(p3 ? [mailPara(esc(p3))] : []),
      ],
    }),
  );
}
