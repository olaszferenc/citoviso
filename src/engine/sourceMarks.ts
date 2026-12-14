// The review SOURCE marks on a guest-quote card (owner 12-14, design-refs/console/vendeg-idezetek): a small
// monogram tile in the source's OWN colour — inline SVG, no logo file, no emoji.
//
// ⛔ TOKEN EXCEPTION (owner 12-14, „márkaszínek token-kivétellel”): these are the only raw colours on a generated
// page that do not come from the skin's --cit-* tokens. A source mark that took the page's accent would no longer
// say WHICH source the guest wrote on — the colour is the identification. Registered in
// scripts/design-token-lint.mts (FILES + ALLOW); a new colour here fails the lint until it is listed with a reason.

import type { QuoteSource } from "./guestQuotes.js";

const tile = (bg: string, stroke: string, letter: string, fg: string, dot = ""): string =>
  `<svg class="cit-gq__mark" viewBox="0 0 22 22" aria-hidden="true">` +
  `<rect width="22" height="22" rx="6" fill="${bg}"${stroke ? ` stroke="${stroke}"` : ""}/>` +
  `<text x="${dot ? 10 : 11}" y="15.5" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="13" fill="${fg}">${letter}</text>` +
  dot +
  `</svg>`;

export const SOURCE_MARK: Readonly<Record<QuoteSource, string>> = {
  google: tile("#ffffff", "#dadce0", "G", "#4285f4"),
  booking: tile("#003580", "", "B", "#ffffff", `<circle cx="16.3" cy="14.6" r="1.5" fill="#009fe3"/>`),
  airbnb: tile("#ff5a5f", "", "A", "#ffffff"),
};
