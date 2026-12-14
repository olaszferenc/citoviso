// THE COLD LETTER CARRIES NO EMBEDDED IMAGE (brief megnyitas-zuhanas-20261214, measured 2026-12-14).
//
// From 2026-12-13 the Gmail opens of the cold letter fell from 30% to 1–5%. Two never-contacted Gmail
// seed boxes (citoviso.sc1 / sc2), the SAME letter from the SAME mailbox (ajanlat@getcitoviso.com), the
// same day, each variant in both boxes:
//   · the letter as sent (HTML + the two CID-inline brand PNGs: the logo and the signature mark) → SPAM (4/4);
//   · the SAME HTML without the two inline images → Inbox (4/4);
//   · the SAME HTML with the two images as hosted https:// pictures → Inbox (2/2);
//   · text only with the links → Inbox; text only without links / a short neutral note → Spam
//     (the sender's standing is borderline: the inline attachments tip it over).
// So on the cold lane the brand pictures travel as hosted images from the public server — the letter
// looks the same, and no image part is attached. Customer (platform) mail keeps its CID images: it goes
// over the platform mailbox, and the console preview reads the CID logo.

import type { EmailMessage } from "./sender.js";

/**
 * CID → path on the public server. Keep in step with platformLayout.ts LOGO_CID and signature.ts
 * SIG_MARK_CID (scripts/cold-hosted-images-check.mts asserts it); both PNGs live in public/assets/brand/.
 */
export const HOSTED_BRAND_IMAGES: Readonly<Record<string, string>> = {
  "citoviso-logo": "/assets/brand/citoviso-logo-email.png",
  "citoviso-jel": "/assets/brand/citoviso-jel-email.png",
};

/**
 * Pure: a cold-lane message with its known CID brand images rewritten to `${base}${path}` and those
 * attachments dropped. Anything else (no HTML, not the cold lane, no https base, an unknown CID) stays
 * as it is — a broken picture is worse than an attached one, so only a real public https origin is used.
 */
export function hostBrandImages(msg: EmailMessage, base: string | undefined): EmailMessage {
  if (msg.lane !== "cold" || !msg.html || !msg.attachments?.length) return msg;
  const origin = (base ?? "").trim().replace(/\/+$/, "");
  if (!/^https:\/\/[^/]+$/i.test(origin)) return msg;
  let html = msg.html;
  const kept = msg.attachments.filter((a) => {
    const p = a.cid ? HOSTED_BRAND_IMAGES[a.cid] : undefined;
    if (!p) return true;
    html = html.split(`cid:${a.cid}`).join(`${origin}${p}`);
    return false;
  });
  if (kept.length === msg.attachments.length) return msg;
  const { attachments: _drop, ...rest } = msg;
  return { ...rest, html, ...(kept.length ? { attachments: kept } : {}) };
}
