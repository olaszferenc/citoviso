// A MAILBOX THAT IS NOT THE LODGING'S (owner 2026-11-29: „Többször futottam bele, hogy szemre
// láthatóan nem jó e-mail cím van egy kiküldendő mockhoz beállítva” — Négyfenyő panzió, Kaposvár
// on the approval page with info@bedsandhotels.com, typed in by a colleague on 2026-11-06).
//
// Measured on prod the same day (17 061 leads with an address): the portal's address sat on 13
// leads, all of them curator-typed, so none of the scrape-side filters (isBusinessEmail,
// corroboration) ever looked at it; partners@vio.com on 36, info@hometogo.de on 29,
// complaint@holiday-link.com on 54, abuse@domainradar.hu and dpo-google@google.com on 3 each.
//
// ONE rule, read by every door an address passes:
//   · the curator's save (checkLeadContact) refuses it, with the reason — the colleague keeps
//     searching instead of filing the portal's address;
//   · the send gate (sharedContactBlocks, every e-mail sender) holds it;
//   · the owner's approval page does not offer a lead whose letter would go to it.
// What counts (no legitimate counterexample — a lodging never answers these):
//   ① a mailbox at a catalogued portal domain (qualify.ts, isPortalMailDomain);
//   ② the part of the scrape-time filter that no lodging answers at (isNeverLodgingMailbox):
//     tourist offices, no-reply, placeholders, role desks (abuse@, dpo@, complaint@ …);
//   ③ a town hall's or a state office's mailbox (publicBodyMailbox.ts, coordinator 2026-12-02:
//     jegyzo@kocser.hu on „Kocsér”) — a hostel a town runs keeps its OWN mailbox on the town's
//     domain (kulcsoshaz@morahalom.hu), the clerk's is not its contact. A university is still not
//     refused here (a college hostel answers at its own faculty address).
// A shared intermediary address that no catalogue knows yet is the shared-contact gate's
// (sharedContactGate.ts): an address on another unreleased lead holds the send.

import { normalizeEmail } from "../email/address.js";
import { isNeverLodgingMailbox } from "./enrichWebSearch.js";
import { isBotWallUrl, isPortalMailDomain } from "./qualify.js";
import { otherTownMailboxReason } from "./mailboxTownMismatch.js";
import { publicBodyMailboxReason, type MailboxLead } from "./publicBodyMailbox.js";

const RESERVED_TEST_DOMAIN_RE = /(^|\.)example\.[a-z]+$|\.(invalid|test|example|localhost)$/;
/** The same rule as a pattern for SQL (`domain ~* …`): a reserved test domain has no website to read. */
export const RESERVED_TEST_DOMAIN_SOURCE = RESERVED_TEST_DOMAIN_RE.source;

/** An address on a reserved test domain (RFC 2606 / 6761) — the house's fixtures, see below. */
export function isReservedTestMailbox(email: string | null | undefined): boolean {
  const e = normalizeEmail(email);
  return e.includes("@") && RESERVED_TEST_DOMAIN_RE.test(e.slice(e.lastIndexOf("@") + 1));
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/**
 * Why this address is not the lodging's own mailbox (Hungarian, operator-facing), or null. Pure.
 * `lead.name`: a lodging a town runs keeps its own mailbox on the town's domain (publicBodyMailbox.ts).
 */
export function foreignMailboxReason(
  email: string | null | undefined,
  lead?: MailboxLead,
): string | null {
  const e = normalizeEmail(email);
  if (!e.includes("@")) return null;
  // Stray characters around the host are the scrape's (prod 2026-11-29: "info@hometogo.de\\" on 29 leads).
  const domain = e.slice(e.lastIndexOf("@") + 1).replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
  // The house's own fixtures (≈400 check scripts mail "x@example.invalid" / "@example.com" through
  // these very gates): reserved test domains (RFC 2606 / 6761) are undeliverable by definition and
  // never a scraped or typed lodging address in practice — the scrape filter still rejects them.
  if (RESERVED_TEST_DOMAIN_RE.test(domain)) return null;
  if (isPortalMailDomain(domain)) {
    return `a(z) ${e} egy foglaló- vagy hirdetési portál címe (${domain}), nem a szállásé — a levél a portálhoz menne`;
  }
  // Read off a bot wall: the lead's „website” is a bot-protection page and the address sits in its URL (prod
  // 2026-12-02: validate.perfdrive.com/…&ssk=block@njuskalo.hr on „Vila Agneza”) — the vendor's, no one's contact.
  if (lead?.website && isBotWallUrl(lead.website) && safeDecode(lead.website).toLowerCase().includes(e)) {
    return `a(z) ${e} egy botvédelmi (captcha) oldal címéből származik, nem a szállás postafiókja`;
  }
  if (isNeverLodgingMailbox(e)) {
    return `a(z) ${e} nem a szállás saját postafiókja (tourinform, no-reply, panaszkezelő, adatvédelmi, visszaélés-bejelentő vagy minta-cím)`;
  }
  // A lodging address naming another place far from the lead — a namesake's (mailboxTownMismatch.ts).
  return publicBodyMailboxReason(e, lead) ?? otherTownMailboxReason(e, lead);
}
