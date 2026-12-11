// HTML rendering of the §C-gated outreach draft (PILOT.md §7d ②).
//
// SINGLE SOURCE OF TRUTH: the HTML and the plain-text part render the SAME named
// parts (OutreachParts) — the body is composed from them too — so the letter cannot
// claim anything the gated text does not (§I; §C.4 no-misleading).
//
// Design: ADR-0101 "B: levélpapír + navy ár-kiemelés", approved 2026-09-06. The
// frozen contract is assets/design-refs/console/outreach-mail/ (README = what the
// plan BINDS, mail-markup.mts.txt = this markup, plus the decision-time screenshots).
// This replaces the 2026-08-06 "personal plain note" shape: thin branded header,
// hero, ONE primary button + the bare URL under it, a navy price box, signature and
// a grey footnote block.
//
// ⛔ OUTLOOK-SAFE MARKUP — a guard, not a preference. On 2026-09-06 the letter was
// flawless in the browser AND in Gmail, and fell apart in Outlook: its Word engine
// drops `max-width` on a <div> and does not know `float`, so the dark price box
// stretched across the whole 1900px window and the header label slid into the logo.
// Therefore: every structure is a fixed-width <table>, every horizontal arrangement
// is table cells, and the fixed 600px wrapper is served to Outlook ONLY (MSO ghost
// table) — other clients get the fluid max-width table, because the fixed one CUTS
// text off on a 390px phone. Structural guard: scripts/outlook-lint.mts.

import path from "node:path";
import { T } from "../i18n/mail.js";
import { config } from "../config.js";
import type { OutreachDraft, OutreachParts } from "../outreach/draft.js";
import type { EmailAttachment, EmailMessage } from "./sender.js";
import type { SenderArm } from "../outreach/countrySender.js";
import { bandBrand } from "./platformLayout.js";
import { senderSignature, signatureBlock, type SignatureBlock } from "./signature.js";
import { tagLink, tagLinkInText, type OpenViaTag } from "../outreach/openVia.js";
import { coldHost } from "../outreach/coldLane.js";

/** CID of the embedded hero screenshot (referenced from the HTML). */

/**
 * 3/10 (Elek HR: „12,52 € Ft/mj.” in the price box): a forint amount is a bare number and the
 * sentence names the forint; any other currency's amount already carries its own sign
 * (draft.ts fromPricePair → formatMinor), so the sentence must not add „Ft”.
 */
export function carriesCurrencySign(amount: string): boolean {
  return /[^\d\s\u00a0\u202f.,]/.test(amount);
}
export function perMonth(lang: string | undefined, amount: string): string {
  return carriesCurrencySign(amount) ? T(lang, "{price}/hó", { price: amount }) : T(lang, "{price} Ft/hó", { price: amount });
}
export function perMonthFrom(lang: string | undefined, amount: string): string {
  return carriesCurrencySign(amount) ? T(lang, "{price}/hó-tól", { price: amount }) : T(lang, "{price} Ft/hó-tól", { price: amount });
}

export const HERO_CID = "hero-terv";

// Brand constants COPIED from citui.css — a mail client has no var(), so the design
// core cannot be referenced here. (src/email/ is outside the design-token-lint chain
// for exactly this reason.) Keep in sync with --citui-* by hand.
const NAVY = "#0e2a47";
const NAVY_DEEP = "#0a1f36";
const CYAN = "#1fb6d6";
const INK = "#10243a";
const MUTED = "#60748b";
const FOOT = "#8a97a5";
const LINE = "#e3ecf2";
const PAGE_BG = "#eef2f6";

/** A real, installed font first: Outlook falls over on `-apple-system`. */
const FONT = "'Segoe UI',-apple-system,BlinkMacSystemFont,Roboto,Helvetica,Arial,sans-serif";

const W = 600;
const PAD = 20; // side padding → 560px of content, the same width as the hero image

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function tbl(attrs: string, inner: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" ${attrs}>${inner}</table>`;
}

function p(txt: string, extra = ""): string {
  return `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${INK};font-family:${FONT}${extra}">${esc(txt)}</p>`;
}

interface MailLinks {
  readonly cta: string;
  readonly unsub: string;
  readonly privacy: string;
  /** ADR-0322 ④/B: the reminder's "why" link (only with `parts.why`). */
  readonly why?: string;
}

/**
 * The approved letter's HTML. `heroSrc` is a `cid:` reference when the hero shot is
 * attached; without a shot the hero row is omitted entirely rather than rendering a
 * broken image frame.
 */
function buildMail(
  heroSrc: string | null,
  t: OutreachParts,
  l: MailLinks,
  lang: string | undefined,
  brand: string,
  sig: SignatureBlock,
  // Experiment `price_line`: false = no navy box; the p3 sentence (if any) stands as a paragraph.
  priceBoxOn = true,
  // THE OWNER'S LETTER (owner 2026-11-23, approved sample „a javított szöveg kell a régi kinézettel”):
  // the boxed design with the owner's text — see OwnerLayout.
  owner?: OwnerLayout,
): string {
  // ── header: two cells, NOT float (Outlook drops float) ───────────────────
  // `brand` = the E4 logo from bandBrand() (owner, 2026-09-25).
  const header =
    `<tr><td style="padding:16px ${PAD}px 12px;border-bottom:2px solid ${CYAN}">` +
    tbl(
      `width="100%"`,
      `<tr>` +
        `<td align="left" style="font-family:${FONT};font-size:13px;font-weight:700;letter-spacing:2px;color:${NAVY};text-transform:uppercase">` +
        brand +
        `</td>` +
        `<td align="right" style="font-family:${FONT};font-size:10px;letter-spacing:1.5px;color:${MUTED};text-transform:uppercase"></td>` +
        `</tr>`,
    ) +
    `</td></tr>`;

  const hero = heroSrc
    ? `<tr><td style="padding:0 ${PAD}px">` +
      `<a href="${esc(l.cta)}" style="text-decoration:none">` +
      `<img src="${heroSrc}" alt="${esc(T(lang, "A honlap nyitóképe"))}" width="${W - 2 * PAD}" ` +
      `style="display:block;width:100%;max-width:${W - 2 * PAD}px;height:auto;border:1px solid ${LINE}" border="0"></a>` +
      // Multi-plan link: the letter shows ONE of several plans — and says so (§I).
      (t.planNote && !owner
        ? `<div style="padding:8px 0 0;font-family:${FONT};font-size:13px;line-height:1.5;color:${MUTED}">${esc(t.planNote)}</div>`
        : "") +
      `</td></tr>`
    : "";

  // ── button: bgcolor ON THE TD (Outlook can drop the CSS background) ───────
  // Owner's letter: the openable link right UNDER the picture (owner 2026-11-23), as a real link.
  const linkUnderHero = owner && heroSrc
    ? `<tr><td style="padding:8px ${PAD}px 4px;font-family:${FONT};font-size:13px;line-height:1.5;word-break:break-all">` +
      `<a href="${esc(l.cta)}" style="color:${NAVY};text-decoration:underline">${esc(l.cta)}</a></td></tr>`
    : "";

  const cta =
    `<tr><td style="padding:${owner ? `12px ${PAD}px 18px` : `14px ${PAD}px 6px`}">` +
    tbl(
      `cellpadding="0"`,
      `<tr><td bgcolor="${NAVY}" style="background:${NAVY};border-radius:8px">` +
        `<a href="${esc(l.cta)}" style="display:block;padding:13px 26px;font-family:${FONT};font-size:15px;font-weight:600;color:#ffffff;text-decoration:none">${esc(T(lang, "Megnézem a honlapot"))}</a>` +
        `</td></tr>`,
    ) +
    `</td></tr>`;

  // The bare URL under the button is a TRUST element in a cold letter, not decoration.
  const rawUrl =
    `<tr><td style="padding:0 ${PAD}px 16px;font-family:${FONT};font-size:12px;line-height:1.5;color:${FOOT};word-break:break-all">${esc(l.cta)}</td></tr>`;

  // ── navy price highlight — the letter's single strong visual accent ───────
  const priceBox =
    `<tr><td style="padding:2px ${PAD}px 18px">` +
    tbl(
      `width="100%" bgcolor="${NAVY_DEEP}"`,
      `<tr><td style="background:${NAVY_DEEP};border-radius:10px;padding:16px 18px;font-family:${FONT}">` +
        (owner
          ? `<span style="font-size:15px;color:#ffffff">${esc(T(lang, "Ha tetszik:"))}</span><br>`
          : `<span style="font-size:12px;letter-spacing:1px;color:${CYAN};text-transform:uppercase">${esc(T(lang, "Bemutatkozó ajánlat"))}</span><br>`) +
        `<span style="font-size:15px;color:#a9bdd0;text-decoration:line-through">${esc(perMonth(lang, t.priceList))}</span> ` +
        `<span style="font-size:24px;font-weight:700;color:#ffffff">${esc(perMonthFrom(lang, t.priceOffer))}</span> ` +
        `<span style="font-size:12px;font-weight:700;color:${CYAN}">&nbsp;−${esc(t.percent)}%</span>` +
        (owner?.priceTail ? `<br><span style="font-size:15px;color:#ffffff">${esc(owner.priceTail)}</span>` : "") +
        `</td></tr>`,
    ) +
    `</td></tr>`;

  // ADR-0444: the approved variant-A signature block (src/email/signature.ts).
  const signature =
    `<tr><td style="padding:4px ${PAD}px 0">` +
    `<div style="padding-top:16px;border-top:1px solid ${LINE}">` +
    sig.html +
    `</div></td></tr>`;

  const footer =
    `<tr><td style="padding:18px ${PAD}px 22px">` +
    `<div style="padding-top:14px;border-top:1px solid ${LINE};font-family:${FONT};font-size:12px;line-height:1.6;color:${FOOT}">` +
    (t.fine ? `<p style="margin:0 0 8px">${esc(t.fine)}</p>` : "") +
    (t.why && l.why
      ? `<p style="margin:0 0 8px">${esc(t.why)}<br><a href="${esc(l.why)}" style="color:${FOOT}">${esc(l.why)}</a></p>`
      : "") +
    `<p style="margin:0 0 8px">${esc(t.unsubTxt)}<br><a href="${esc(l.unsub)}" style="color:${FOOT}">${esc(l.unsub)}</a></p>` +
    `<p style="margin:0 0 8px">${esc(t.legal)} <a href="${esc(l.privacy)}" style="color:${FOOT}">${esc(l.privacy)}</a></p>` +
    // §C.2 advertiser identification by REGISTRY DATA — the brand word in the
    // signature is not an identification (Elek FK-004 ⑤).
    `<p style="margin:0">${esc(t.identity)}</p>` +
    `</div></td></tr>`;

  // NOTE: `p3` (the price as a sentence) is intentionally absent from the HTML — the
  // navy box above states the same numbers visually. The plain-text part carries p3,
  // so neither format hides a price the other shows.
  if (owner) {
    // The owner's order: greet · hook · HERO · link · BUTTON · billboard paragraph · PRICE BOX
    // (with „Ha tetszik:” and the domain line — the separate price sentence lives in the plain
    // text only) · „not mine” · signature.
    return frame(
      header +
        `<tr><td style="padding:20px ${PAD}px 0">${p(t.greet, ";font-size:17px;line-height:1.55")}${p(t.hook)}${t.p1 ? p(t.p1) : ""}</td></tr>` +
        hero +
        linkUnderHero +
        cta +
        // The portal letter (owner 2026-12-04) carries several paragraphs in p2, one blank line apart — each its own <p>.
        `<tr><td style="padding:0 ${PAD}px">${t.p2.split(/\n{2,}/).map((x) => researchLinked(p(x), owner)).join("")}</td></tr>` +
        priceBox +
        (t.login ? loginBox(t.login) : "") +
        `<tr><td style="padding:0 ${PAD}px">${p(t.p4)}</td></tr>` +
        signature +
        footer,
    );
  }

  const body =
    header +
    // Salutation FIRST (owner's ruling 2026-09-11, overriding ADR-0101 ①), still its
    // OWN paragraph. It carries the lead's name, so the hook below no longer repeats it.
    `<tr><td style="padding:20px ${PAD}px 0">${p(t.greet, ";font-size:17px;line-height:1.55")}${p(t.hook)}${p(t.p1)}</td></tr>` +
    hero +
    cta +
    rawUrl +
    `<tr><td style="padding:0 ${PAD}px">${p(t.p2)}</td></tr>` +
    (t.trial ? `<tr><td style="padding:0 ${PAD}px">${p(t.trial)}</td></tr>` : "") +
    `<tr><td style="padding:0 ${PAD}px">${p(t.p4)}</td></tr>` +
    // Same place as p3 in the plain text (composeBody): the price closes the offer.
    (priceBoxOn ? priceBox : t.p3 ? `<tr><td style="padding:0 ${PAD}px">${p(t.p3)}</td></tr>` : "") +
    signature +
    footer;

  return frame(body);
}

/**
 * ADR-0593 (owner 2026-12-08) — the trial login of the owner's letter: its first line (the owner's sentence) as a
 * paragraph, the username / password / login lines in a framed box, the address a real link. Renders exactly the
 * text of `parts.login` (§I: the gated plain text carries the same lines).
 */
function loginBox(login: string): string {
  const [lead, ...lines] = login.split("\n");
  const row = (line: string): string => {
    const m = /^([^:]+:)\s*(.*)$/.exec(line);
    if (!m) return `<div>${esc(line)}</div>`;
    const value = /^https?:\/\//.test(m[2]!)
      ? `<a href="${esc(m[2]!)}" style="color:${NAVY};font-weight:700">${esc(m[2]!)}</a>`
      : `<b style="font-family:Consolas,Menlo,monospace;font-size:16px;color:${NAVY}">${esc(m[2]!)}</b>`;
    return `<div style="margin:2px 0">${esc(m[1]!)} ${value}</div>`;
  };
  return (
    `<tr><td style="padding:0 ${PAD}px">${p(lead ?? "")}</td></tr>` +
    `<tr><td style="padding:0 ${PAD}px 16px">` +
    tbl(
      `width="100%"`,
      `<tr><td style="border:1px solid ${LINE};border-radius:8px;padding:12px 16px;font-family:${FONT};font-size:15px;line-height:1.6;color:${NAVY}">` +
        lines.map(row).join("") +
        `</td></tr>`,
    ) +
    `</td></tr>`
  );
}

/** The owner's letter's extras (buildMail). */
export interface OwnerLayout {
  /** The line under the from-price in the box („saját .hu címmel”). */
  readonly priceTail: string;
  /** The research the billboard paragraph cites: its raw address leaves the visible text and the
   *  words naming the study link to it. */
  readonly researchUrl: string;
  readonly researchWords: string;
}

/** The billboard paragraph with the research named by a link instead of a raw address. When the
 *  words are not in the sentence (an untranslated phrase), the raw address stays — linked. */
function researchLinked(html: string, o: OwnerLayout): string {
  const a = (inner: string) => `<a href="${esc(o.researchUrl)}" style="color:${NAVY};text-decoration:underline">${inner}</a>`;
  const raw = esc(o.researchUrl);
  const words = esc(o.researchWords);
  if (o.researchWords && html.includes(words)) return html.replace(` (${raw})`, "").replace(words, a(words));
  return html.replace(raw, a(raw));
}

function frame(body: string): string {
  // ── GHOST TABLE ──────────────────────────────────────────────────────────
  // The fixed width="600" fixes Outlook but CUTS TEXT OFF on mobile (measured: at
  // 390px the right edge of the line disappeared). So the fixed table goes to Outlook
  // only, inside an MSO conditional comment; every other client gets the fluid
  // max-width:600px table and wraps properly.
  const inner = tbl(
    `width="100%" style="width:100%;max-width:${W}px;background:#ffffff" bgcolor="#ffffff"`,
    body,
  );
  return tbl(
    `width="100%" bgcolor="${PAGE_BG}" style="background:${PAGE_BG}"`,
    `<tr><td align="center" style="padding:0">` +
      `<!--[if mso]><table role="presentation" width="${W}" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->` +
      inner +
      `<!--[if mso]></td></tr></table><![endif]-->` +
      `</td></tr>`,
  );
}

/**
 * The PLAIN layout (experiment dimension `body_style`, variant `plain`): the SAME gated parts as
 * the boxed letter — no new sentence — without the logo band, the button and the navy price
 * box. The price is said as the sentence the plain-text part carries (p3), the link is a plain
 * underlined link, the signature is three text lines. Still tables only (outlook-lint).
 */
function buildPlainMail(heroSrc: string | null, t: OutreachParts, l: MailLinks, lang: string | undefined): string {
  const link = (href: string, txt = href): string =>
    `<a href="${esc(href)}" style="color:${NAVY};word-break:break-all">${esc(txt)}</a>`;
  const row = (inner: string): string => `<tr><td style="padding:0 ${PAD}px">${inner}</td></tr>`;
  const hero = heroSrc
    ? row(
        `<a href="${esc(l.cta)}" style="text-decoration:none">` +
          `<img src="${heroSrc}" alt="${esc(T(lang, "A honlap nyitóképe"))}" width="${W - 2 * PAD}" ` +
          `style="display:block;width:100%;max-width:${W - 2 * PAD}px;height:auto;border:1px solid ${LINE};margin:0 0 14px" border="0"></a>`,
      )
    : "";
  const small = (txt: string, extra = ""): string =>
    `<p style="margin:0 0 8px;font-size:12px;line-height:1.6;color:${FOOT};font-family:${FONT}">${esc(txt)}${extra}</p>`;
  const body =
    `<tr><td style="padding:20px ${PAD}px 0">${p(t.greet)}${p(t.hook)}${p(t.p1)}</td></tr>` +
    row(`<p style="margin:0 0 14px;font-size:15px;line-height:1.6;font-family:${FONT}">${link(l.cta)}</p>`) +
    (t.planNote ? row(p(t.planNote)) : "") +
    hero +
    row(p(t.p2)) +
    (t.trial ? row(p(t.trial)) : "") +
    row(p(t.p4)) +
    (t.p3 ? row(p(t.p3)) : "") +
    row(
      `<p style="margin:0 0 18px;font-size:15px;line-height:1.6;color:${INK};font-family:${FONT}">` +
        `${esc(T(lang, "Üdvözlettel,"))}<br>${esc(t.sigName)}<br>${esc(t.sigCo)}<br>${esc(t.sigMail)}</p>`,
    ) +
    `<tr><td style="padding:0 ${PAD}px 22px"><div style="padding-top:14px;border-top:1px solid ${LINE}">` +
    (t.fine ? small(t.fine) : "") +
    (t.why && l.why ? small(t.why, `<br>${link(l.why)}`) : "") +
    small(t.unsubTxt, `<br>${link(l.unsub)}`) +
    small(`${t.legal} `, link(l.privacy)) +
    `<p style="margin:0;font-size:12px;line-height:1.6;color:${FOOT};font-family:${FONT}">${esc(t.identity)}</p>` +
    `</div></td></tr>`;
  const inner = tbl(`width="100%" style="width:100%;max-width:${W}px;background:#ffffff" bgcolor="#ffffff"`, body);
  return tbl(
    `width="100%" bgcolor="#ffffff" style="background:#ffffff"`,
    `<tr><td align="left" style="padding:0">` +
      `<!--[if mso]><table role="presentation" width="${W}" align="left" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->` +
      inner +
      `<!--[if mso]></td></tr></table><![endif]-->` +
      `</td></tr>`,
  );
}

/**
 * THE CORRECTION LETTER (src/outreach/fixLetterCopy.ts, ADR-0508): the owner's own sentences in the white, logo-less
 * frame — greeting, p1 (parts.hook) with the bare link, p2 (parts.p1), the opt-out sentence with its link, the
 * three-line signature (no closing formula: the owner's text has none), the legal line with the privacy link and the
 * advertiser identity. No hero, no button, no price. Renders exactly the parts composeFixBody puts in the text.
 */
function buildFixMail(t: OutreachParts, l: MailLinks): string {
  const link = (href: string): string => `<a href="${esc(href)}" style="color:${NAVY};word-break:break-all">${esc(href)}</a>`;
  const line = (txt: string, after: string): string =>
    `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${INK};font-family:${FONT}">${esc(txt)}<br>${after}</p>`;
  const small = (txt: string, extra = ""): string =>
    `<p style="margin:0 0 8px;font-size:12px;line-height:1.6;color:${FOOT};font-family:${FONT}">${esc(txt)}${extra}</p>`;
  const body =
    `<tr><td style="padding:20px ${PAD}px 0">${p(t.greet)}${line(t.hook, link(l.cta))}${p(t.p1)}${line(t.unsubTxt, link(l.unsub))}` +
    `<p style="margin:0 0 18px;font-size:15px;line-height:1.6;color:${INK};font-family:${FONT}">${esc(t.sigName)}<br>${esc(t.sigCo)}<br>${esc(t.sigMail)}</p></td></tr>` +
    `<tr><td style="padding:0 ${PAD}px 22px"><div style="padding-top:14px;border-top:1px solid ${LINE}">` +
    small(`${t.legal} `, link(l.privacy)) +
    `<p style="margin:0;font-size:12px;line-height:1.6;color:${FOOT};font-family:${FONT}">${esc(t.identity)}</p>` +
    `</div></td></tr>`;
  const inner = tbl(`width="100%" style="width:100%;max-width:${W}px;background:#ffffff" bgcolor="#ffffff"`, body);
  return tbl(
    `width="100%" bgcolor="#ffffff" style="background:#ffffff"`,
    `<tr><td align="left" style="padding:0">` +
      `<!--[if mso]><table role="presentation" width="${W}" align="left" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->` +
      inner +
      `<!--[if mso]></td></tr></table><![endif]-->` +
      `</td></tr>`,
  );
}

/**
 * The PERSONAL letter (experiment `body_style: szemelyes`, src/outreach/experimentCopy.ts): first
 * person singular, no logo, no button, no price box — greeting, the intro with the bare link, the
 * hero (if the image dimension keeps it), the proof, the no-work promise, the price line, the „not
 * mine” line, a three-line signature, the unchanged legal footer. Renders the SAME parts the gated
 * body (composePersonalBody) carries, in the same order. Tables only (outlook-lint).
 */
function buildPersonalMail(heroSrc: string | null, t: OutreachParts, l: MailLinks, lang: string | undefined): string {
  const link = (href: string, txt = href): string =>
    `<a href="${esc(href)}" style="color:${NAVY};word-break:break-all">${esc(txt)}</a>`;
  const row = (inner: string): string => `<tr><td style="padding:0 ${PAD}px">${inner}</td></tr>`;
  const small = (txt: string, extra = ""): string =>
    `<p style="margin:0 0 8px;font-size:12px;line-height:1.6;color:${FOOT};font-family:${FONT}">${esc(txt)}${extra}</p>`;
  const hero = heroSrc
    ? row(
        `<a href="${esc(l.cta)}" style="text-decoration:none">` +
          `<img src="${heroSrc}" alt="${esc(T(lang, "A honlap nyitóképe"))}" width="${W - 2 * PAD}" ` +
          `style="display:block;width:100%;max-width:${W - 2 * PAD}px;height:auto;border:1px solid ${LINE};margin:0 0 14px" border="0"></a>`,
      )
    : "";
  const body =
    `<tr><td style="padding:20px ${PAD}px 0">${p(t.greet)}` +
    `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${INK};font-family:${FONT}">${esc(t.hook)}<br>${link(l.cta)}</p></td></tr>` +
    hero +
    (t.planNote ? row(p(t.planNote)) : "") +
    // p1 may cite a source URL (the billboard study) — it is made clickable, the text stays the gated one.
    row(
      `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${INK};font-family:${FONT}">` +
        esc(t.p1).replace(/https?:\/\/[^\s()<>"]+/g, (u) => `<a href="${u}" style="color:${NAVY};word-break:break-all">${u}</a>`) +
        `</p>`,
    ) +
    (t.p2 ? row(p(t.p2)) : "") +
    (t.p3 ? row(p(t.p3)) : "") +
    row(p(t.p4)) +
    row(
      `<p style="margin:0 0 18px;font-size:15px;line-height:1.6;color:${INK};font-family:${FONT}">` +
        `${esc(T(lang, "Üdvözlettel,"))}<br>${esc(t.sigName)}${t.sigCo ? `<br>${esc(t.sigCo)}` : ""}</p>`,
    ) +
    `<tr><td style="padding:0 ${PAD}px 22px"><div style="padding-top:14px;border-top:1px solid ${LINE}">` +
    (t.fine ? small(t.fine) : "") +
    (t.why && l.why ? small(t.why, `<br>${link(l.why)}`) : "") +
    small(t.unsubTxt, `<br>${link(l.unsub)}`) +
    small(`${t.legal} `, link(l.privacy)) +
    `<p style="margin:0;font-size:12px;line-height:1.6;color:${FOOT};font-family:${FONT}">${esc(t.identity)}</p>` +
    `</div></td></tr>`;
  const inner = tbl(`width="100%" style="width:100%;max-width:${W}px;background:#ffffff" bgcolor="#ffffff"`, body);
  return tbl(
    `width="100%" bgcolor="#ffffff" style="background:#ffffff"`,
    `<tr><td align="left" style="padding:0">` +
      `<!--[if mso]><table role="presentation" width="${W}" align="left" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->` +
      inner +
      `<!--[if mso]></td></tr></table><![endif]-->` +
      `</td></tr>`,
  );
}

/**
 * Build the sendable e-mail from a PASS-gated draft. Call ONLY after
 * checkOutreachDraft returned PASS — this module renders, it does not judge.
 *
 * heroShotPath: PNG of the mock's opening screen, embedded CID-inline above the
 * button — the recipient sees their plan without clicking. The image IS the gated
 * mock (§I).
 */
export function buildOutreachEmail(
  draft: OutreachDraft,
  to: string,
  // ADR-0067: `lang` DECLARES the language of the (already lead-language) body.
  // `openVia`: the REAL send passes "e" — the link then carries the channel letter
  // (openVia.ts). The console preview passes nothing and shows the plain link.
  //
  // Experiment engine (src/outreach/experiment.ts) — every option absent = today's letter:
  // `heroUrl`: the hero loads from the cold host (mail open without a pixel, emailOpen.ts) instead
  //   of riding CID-inline; `firstLine`: the visible inbox line; `fromName`: the From display name
  //   (the address stays the lane's authenticated mailbox); `bodyStyle: "plain"`: the plain layout;
  //   `noImage`: no hero at all.
  opts: {
    heroShotPath?: string | null;
    lang?: string;
    openVia?: OpenViaTag;
    heroUrl?: string;
    firstLine?: string;
    fromName?: string;
    /** The sender-name arm (owner 12-11, 50/50): "citoviso" = the From name is „Citoviso”; else the country's person. */
    senderArm?: SenderArm;
    /** "fix" = the correction letter (fixLetterCopy.ts): the owner's text, no hero / button / price / inbox line. */
    bodyStyle?: "boxed" | "plain" | "personal" | "fix";
    /** THE OWNER'S LETTER (bodyStyle boxed): the boxed design with the owner's text, no inbox line. */
    owner?: OwnerLayout;
    noImage?: boolean;
    /** Experiment `price_line`: the parts carry a plain price sentence (or none) — no navy box. */
    noPriceBox?: boolean;
    /** ADR-0529: the lead's country — the letter leaves from that country's own mailbox (countryMailbox.ts). */
    country?: string | null;
  } = {},
): EmailMessage {
  // ⛔ §I / §C.4 CONSISTENCY GUARD. The HTML renders `parts`, the gate judges `body` —
  // so they must carry the same content. This is not theoretical: the escalation
  // follow-up builds its letter as `{...base.draft, subject, body}`, which overrides the
  // text but LEAVES THE COLD LETTER'S PARTS in place. The compiler accepts that spread,
  // and the result would have shown the recipient one discount in the HTML and a
  // different one in the plain text. Fail loudly instead of sending a lie.
  for (const [field, value] of Object.entries(draft.parts)) {
    if (typeof value !== "string" || value === "") continue;
    if (["priceList", "priceOffer", "percent"].includes(field)) continue; // numbers, shown in the box
    if (!draft.body.includes(value)) {
      throw new Error(
        `outreach-levél: a HTML olyat állítana, ami a kapuzott szövegben NINCS benne ` + // i18n-exempt: fejlesztői kivétel-üzenet, sosem éri el a vevőt
          `(parts.${field}) — a levél nem került elküldésre. A body-t a parts-ból kell ` + // i18n-exempt: fejlesztői kivétel-üzenet, sosem éri el a vevőt
          `összeállítani (composeBody), nem külön írni.`, // i18n-exempt: fejlesztői kivétel-üzenet, sosem éri el a vevőt
      );
    }
  }

  // The hero: none (experiment `image: none`), the remote per-lead URL, or the CID attachment.
  const remoteHero = !opts.noImage && opts.heroUrl ? opts.heroUrl : null;
  const hasShot = !opts.noImage && !remoteHero && Boolean(opts.heroShotPath);
  const heroSrc = remoteHero ?? (hasShot ? `cid:${HERO_CID}` : null);
  // The plain and the personal layouts share the white, logo-less frame.
  const plain = opts.bodyStyle === "plain" || opts.bodyStyle === "personal" || opts.bodyStyle === "fix";
  const brand = bandBrand();
  // The W row names the cold-lane host: a letter from getcitoviso.com mentions ONE domain.
  const sig = signatureBlock(senderSignature(draft.parts, opts.lang, T(opts.lang, "Üdvözlettel,"), config.outreachSender.title, coldHost()));
  const links: MailLinks = {
    cta: opts.openVia ? tagLink(draft.link, opts.openVia) : draft.link,
    unsub: draft.unsubscribeLink,
    privacy: draft.privacyLink,
    ...(draft.whyLink ? { why: draft.whyLink } : {}),
  };
  const inner = opts.bodyStyle === "fix"
    ? buildFixMail(draft.parts, links)
    : opts.bodyStyle === "personal"
    ? buildPersonalMail(heroSrc, draft.parts, links, opts.lang)
    : plain
    ? buildPlainMail(heroSrc, draft.parts, links, opts.lang)
    : buildMail(heroSrc, draft.parts, links, opts.lang, brand.html, sig, !opts.noPriceBox, opts.owner);

  const html =
    `<!DOCTYPE html><html lang="${opts.lang || "hu"}"><body style="margin:0;padding:0;background:${plain ? "#ffffff" : PAGE_BG}">` +
    // Inbox snippet line — VISIBLE, first text of the letter (owner 2026-11-18). The 11-16 hidden preheader
    // (display:none text + 60 invisible filler chars) coincided with opens falling from 17% to 1–3% (Gmail
    // spam placement): hidden text is a classic spam signal, so nothing in this letter may be hidden.
    // The personal letter has no such line: its first visible text is the greeting, so the Gmail
    // preview reads „Tisztelt {név}! Elkészítettem…” (coordinator 2026-11-22).
    // The owner's letter has no such line either (owner 2026-11-23: the preview starts with the greeting).
    (opts.bodyStyle === "personal" || opts.bodyStyle === "fix" || opts.owner
      ? ""
      : `<div style="font-family:${FONT};font-size:13px;line-height:20px;color:${MUTED};text-align:${plain ? "left" : "center"};padding:12px ${plain ? PAD : 16}px 0">` +
        `${esc(opts.firstLine ?? T(opts.lang, "Elkészült a honlapja, nézze meg!"))}</div>`) +
    inner +
    `</body></html>`;

  // The plain layout shows neither the logo band nor the signature images: no attachments for them.
  const list: EmailAttachment[] = [
    ...(plain ? [] : brand.attachments),
    ...(plain ? [] : sig.attachments),
    ...(hasShot
      ? [
          {
            filename: path.basename(opts.heroShotPath as string),
            path: opts.heroShotPath as string,
            cid: HERO_CID,
            contentType: "image/png",
          },
        ]
      : []),
  ];
  const attachments: EmailAttachment[] | undefined = list.length ? list : undefined;

  // RFC 2369 + RFC 8058 one-click unsubscribe. Not a "mild" bulk signal: measured
  // 2026-08-25, it is THE signal that tabs the mail under Gmail's "Frissítések",
  // where cold outreach is never read. Six mails, sender/auth/body constant — header
  // in any form → Frissítések (4/4), no header → Elsődleges (2/2).
  //
  // The switch is config, not code (ADR-0069), and it governs only the HEADER: the
  // in-body opt-out link is rendered regardless and stays gated by §C.1.
  const headers = config.outreachListUnsubscribe
    ? {
        "List-Unsubscribe": `<${draft.unsubscribeLink}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      }
    : undefined;

  return {
    to,
    audience: "platform",
    // The cold-outreach lane: own domain, own SMTP, own DKIM (src/outreach/coldLane.ts).
    lane: "cold",
    ...(opts.country !== undefined ? { country: opts.country } : {}),
    subject: draft.subject,
    ...(opts.fromName ? { fromName: opts.fromName } : {}),
    ...(opts.senderArm ? { senderArm: opts.senderArm } : {}),
    text: opts.openVia ? tagLinkInText(draft.body, draft.link, opts.openVia) : draft.body,
    html,
    ...(headers ? { headers } : {}),
    ...(attachments ? { attachments } : {}),
  };
}
