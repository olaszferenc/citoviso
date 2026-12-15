// Shape of the tracked outreach link (/p/…), in one testable place.
//
// Why the slug exists (2026-08-25): the cold mail's only call to action used to be
// a bare random token — https://citoviso.com/p/zk5fv80Z4mMGN6gbQCp45XgU — which,
// arriving from an unknown sender, reads exactly like a phishing link. Putting the
// recipient's own business name in front of it (/p/napfeny-panzio/<token>) turns
// the URL itself into evidence that the mail is about THEM.
//
// The slug is COSMETIC. The unguessable token alone identifies the prospect and
// guards the preview, so a slug can never be used to browse another lead's page
// by typing their name.

/** Token shape embedded in the tracked link (kept in sync with the /p/ routes). */
const TOKEN = "[A-Za-z0-9_-]{16,}";

/**
 * Strip an optional readable slug segment: /p/<slug>/<token>… → /p/<token>…
 *
 * Links ALREADY SENT use the bare /p/<token> shape and must keep working forever,
 * so this is a normalization rather than a replacement. The trailing lookahead
 * means "unsubscribe" / "event" / "request" can never be mistaken for a token:
 * the segment after a slug must itself be 16+ chars to trigger the rewrite.
 */
export function normalizeProspectPath(path: string): string {
  return path.replace(
    new RegExp(`^/p/[a-z0-9][a-z0-9-]*/(${TOKEN})(?=$|/)`),
    "/p/$1",
  );
}

// ── The OWN-VIEW marker (owner's request, 2026-10-05) ─────────────────────────
//
// The owner opens the very links the leads get: the pilot copies (EMAIL_BCC mail,
// OUTREACH_COPY_PHONE SMS), the console's link and the e-mail preview. Measured
// live the same day: one of his opens (the SMS copy, 8 s after the Google Messages
// preview) was counted as the lead's visit and moved the prospect to "opened".
// The copies carry the SAME token as the lead's message, so the server cannot tell
// them apart — the link itself has to say it. A marked link serves the same page
// the lead sees, with no measurement at all (no mock_view, no events, no offer).
//
// The marker is not a secret: a lead who adds it only stops us measuring them.

/** Query parameter that marks an owner/operator open of a tracked link. */
export const OWN_VIEW_PARAM = "sajat";

/**
 * ADR-0330: the lead's preview host link — `https://<label>.citoviso.com`, bare (no path).
 * Recognized by shape: a bare platform-subdomain URL. A tenant's live-site link has the
 * same shape; marking it too is harmless (the tenant host ignores the parameter).
 */
const PREVIEW_HOST_LINK = /(https?:\/\/(?!www\.|admin\.)[a-z0-9][a-z0-9-]*\.citoviso\.com)(?:\/\?[esmwfb](?![A-Za-z0-9_=&%-])|\/?(?![A-Za-z0-9_/?#.-]))/g;

/**
 * ADR-0578: the CODED preview-host link — `https://<label>.citoviso.com/<token>`. The prefix of a
 * page-link group (alternative to `/p/(<slug>/)?`), so every own-view rule below marks both shapes.
 */
const PREVIEW_CODE_PREFIX = "https?://(?!www\\.|admin\\.)[a-z0-9][a-z0-9-]*\\.citoviso\\.com/";
const PAGE_LINK = `(?:/p/(?:[a-z0-9][a-z0-9-]*/)?|${PREVIEW_CODE_PREFIX})${TOKEN}`;

/**
 * ⛔ ADR-0578 (owner 2026-12-06): does this lead link carry the unguessable code? True for
 * `…/p/<token>`, `…/p/<slug>/<token>` and `https://<label>.citoviso.com/<token>` (a channel
 * letter / query / anchor may follow). False for the bare `https://<label>.citoviso.com` —
 * guessable from the business name, so no message may carry it. The §C gates refuse such a
 * draft, and scripts/lead-link-code-check.mts keeps every send path on it.
 */
export function leadLinkHasCode(link: string | null | undefined): boolean {
  return new RegExp(`^(?:https?://[^/?#]+)?${PAGE_LINK}(?:[?#].*)?$`).test((link ?? "").trim());
}

/**
 * Production 2026-12-15 — the 12-06 letter's link (the letter split's a arm, outreach/letterArm.ts): exactly a bare
 * `https://<label>.citoviso.com` (outreach/previewLabel.ts bareLabelLink), nothing after the host. Pure.
 */
export function isBareLabelLink(link: string | null | undefined): boolean {
  return /^https:\/\/(?!www\.|admin\.)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.citoviso\.com\/?$/i.test((link ?? "").trim());
}

/** `?sajat=1` appended to one tracked page link (no existing query expected). */
export function ownViewHref(link: string): string {
  return `${link}?${OWN_VIEW_PARAM}=1`;
}

/**
 * The channel letter the transport appends to the sent link (openVia.ts: `?e` mail, `?s` SMS,
 * `?m` messenger, `?w` WhatsApp, `?f` follow-up, `?b` behaviour message). An own-view link
 * carries `?sajat=1` INSTEAD: the owner's open is no channel's open.
 */
const CHANNEL_TAG = "(?:\\?[esmwfb](?![A-Za-z0-9_=&%-]))?";

/**
 * A channel letter followed by an anchor and/or an extra query (the behaviour message's links:
 * `?b#kerdes`, `?b&k=ar#ar`, HTML-escaped `?b&amp;k=ar#ar`). Group 2 = everything after the letter.
 */
const ANCHORED_TAIL =
  "\\?[esmwfb]((?:&(?:amp;)?[A-Za-z0-9_=%-]+)+(?:#[A-Za-z0-9_-]+)?|#[A-Za-z0-9_-]+)(?![A-Za-z0-9_/?#&=%-])";

/**
 * Mark every tracked PAGE link (/p/<token> or /p/<slug>/<token>, the coded preview host
 * `https://<label>.citoviso.com/<token>` (ADR-0578), the bare preview host of older sends) in a
 * message body. Sub-routes (/unsubscribe, /feedback, …) and links that carry any other query are
 * left alone: the lookahead refuses a following path, query or token character.
 *
 * ⛔ The channel letter (ADR-0435, 2026-11-09) is REPLACED, not refused. Until 2026-11-30 a
 * tagged link (`…?e`) failed the lookahead, so the owner's copy of every cold letter carried
 * the lead's own link and his opens from Gmail counted as the lead's visits (coordinator 11-30:
 * 4 of the day's 8 „opens”, every one Android + Chrome from the Gmail app within 20 minutes of
 * the send) — only the letter's image was marked, so the letter-open count stayed 0.
 */
export function markOwnViewLinks(body: string): string {
  return body
    // The behaviour message's anchored links (ADR-0439, behaviorMessageCopy.anchoredLink): `?b#kerdes`,
    // `?b#inditas`, `?b&k=ar#ar` (`&amp;` in the HTML part). The plain rules below refuse a following
    // `#` / `&`, so until 2026-12-05 the owner's copy of every behaviour message carried the lead's own
    // link. The channel letter becomes the own-view marker; the anchor and the extra query stay.
    .replace(
      new RegExp(`(${PAGE_LINK})${ANCHORED_TAIL}`, "g"),
      `$1?${OWN_VIEW_PARAM}=1$2`,
    )
    .replace(
      new RegExp(`(https?://(?!www\\.|admin\\.)[a-z0-9][a-z0-9-]*\\.citoviso\\.com)/${ANCHORED_TAIL}`, "g"),
      `$1/?${OWN_VIEW_PARAM}=1$2`,
    )
    .replace(
      new RegExp(`(${PAGE_LINK})${CHANNEL_TAG}(?![A-Za-z0-9_/?#-])`, "g"),
      `$1?${OWN_VIEW_PARAM}=1`,
    )
    .replace(PREVIEW_HOST_LINK, `$1/?${OWN_VIEW_PARAM}=1`)
    // The cold letter's remote hero (src/outreach/emailOpen.ts): its fetch is the mail open, so
    // the owner's copy must not count either.
    .replace(new RegExp(`(/p/${TOKEN}/kep\\.jpg)(?![?])`, "g"), `$1?${OWN_VIEW_PARAM}=1`);
}

/** True when the message carries at least one tracked page link. */
export function hasTrackedLink(body: string): boolean {
  return markOwnViewLinks(body) !== body;
}
